import React, { useEffect, useRef, useState } from 'react';
import { supabase, configured } from './supabase';
import { rounds } from './game';
import { Copy, Users, Plus, ArrowRight, Lock, CheckCircle2, Trophy, RefreshCw, LogOut, Send, Sparkles } from 'lucide-react';

const initials = n => (n || '?').slice(0, 1).toUpperCase();
const codeFromUrl = () => new URLSearchParams(location.search).get('room');

function App() {
  const [session, setSession] = useState(null);
  const [screen, setScreen] = useState('home');
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [me, setMe] = useState(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState(codeFromUrl() || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [roundRows, setRoundRows] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [selected, setSelected] = useState({});
  const [reason, setReason] = useState('');
  const [scores, setScores] = useState([]);
  const refreshTimer = useRef(null);

  const currentRoundNo = room?.current_round;
  const currentRound = roundRows.find(r => r.round_no === currentRoundNo) || null;
  const myAnswer = answers.find(a => a.player_id === me?.id && a.round_no === currentRoundNo);
  const myPredictions = predictions.filter(p => p.guesser_id === me?.id && p.round_no === currentRoundNo);
  const isFinal = currentRoundNo === 10;
  const protagonist = !room || isFinal
    ? null
    : players.find(p => p.seat === ((currentRoundNo - 1) % 3) + 1) || null;
  const isProtagonist = !!protagonist && protagonist.id === me?.id;
  const allPlayersSubmitted =
    players.length === 3 &&
    players.every(p => answers.some(a => a.player_id === p.id && a.round_no === currentRoundNo));
  const allGuessesIn = isFinal
    ? predictions.filter(p => p.round_no === 10).length === 6
    : predictions.filter(p => p.round_no === currentRoundNo && p.target_player_id === protagonist?.id).length === 2;
  const revealed = currentRound?.status === 'revealed';

  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!room?.id) return;
    refresh();
    const debounced = () => {
      clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(refresh, 150);
    };
    const f = 'room_id=eq.' + room.id;
    const channel = supabase
      .channel('room-' + room.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: f }, debounced)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + room.id }, debounced)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_answers', filter: f }, debounced)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_predictions', filter: f }, debounced)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_rounds', filter: f }, debounced)
      .subscribe();
    return () => {
      clearTimeout(refreshTimer.current);
      supabase.removeChannel(channel);
    };
  }, [room?.id]);

  async function refresh() {
    if (!room?.id) return;
    const [r, p, a, g, s, rr] = await Promise.all([
      supabase.from('game_rooms').select('*').eq('id', room.id).single(),
      supabase.from('room_players').select('*').eq('room_id', room.id).order('seat'),
      supabase.from('game_answers').select('*').eq('room_id', room.id),
      supabase.from('game_predictions').select('*').eq('room_id', room.id),
      supabase.from('player_scores').select('*').eq('room_id', room.id),
      supabase.from('game_rounds').select('*').eq('room_id', room.id).order('round_no'),
    ]);
    if (r.data) setRoom(r.data);
    if (p.data) setPlayers(p.data);
    if (a.data) setAnswers(a.data);
    if (g.data) setPredictions(g.data);
    if (s.data) setScores(s.data);
    if (rr.data) setRoundRows(rr.data);
  }

  async function auth() {
    if (!configured) throw new Error('Configura prima le variabili Supabase nel file .env.');
    if (!session) {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      setSession(data.session);
      return data.session.user.id;
    }
    return session.user.id;
  }

  async function createRoom() {
    setBusy(true); setError('');
    try {
      await auth();
      const { data, error } = await supabase.rpc('create_game_room', { p_nickname: name.trim() });
      if (error) throw error;
      await enterRoom(data.room_id, data.player_id);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function joinRoom() {
    setBusy(true); setError('');
    try {
      await auth();
      const { data, error } = await supabase.rpc('join_game_room', {
        p_code: code.trim().toUpperCase(),
        p_nickname: name.trim(),
      });
      if (error) throw error;
      await enterRoom(data.room_id, data.player_id);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function enterRoom(roomId, playerId) {
    const { data, error } = await supabase.from('game_rooms').select('*').eq('id', roomId).single();
    if (error) throw error;
    setRoom(data);
    setMe({ id: playerId });
    setScreen('room');
  }

  async function submitAnswer() {
    if (!selected.answer) return;
    setBusy(true); setError('');
    try {
      const { error } = await supabase.rpc('submit_game_answer', {
        p_room_id: room.id,
        p_round: room.current_round,
        p_choice: Number(selected.answer),
        p_reason: reason,
      });
      if (error) throw error;
      setReason('');
      setSelected({});
      await refresh();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function submitGuess(targetId, choice, why) {
    setBusy(true); setError('');
    try {
      const { error } = await supabase.rpc('submit_game_prediction', {
        p_room_id: room.id,
        p_round: room.current_round,
        p_target_player: targetId,
        p_choice: Number(choice),
        p_reason: why || '',
      });
      if (error) throw error;
      await refresh();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function reveal() {
    setBusy(true); setError('');
    try {
      const { error } = await supabase.rpc('reveal_game_round', { p_room_id: room.id, p_round: room.current_round });
      if (error) throw error;
      await refresh();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function next() {
    setBusy(true); setError('');
    try {
      const { error } = await supabase.rpc('advance_game_round', { p_room_id: room.id });
      if (error) throw error;
      await refresh();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function copyInvite() {
    try { await navigator.clipboard.writeText(location.origin + '/?room=' + room.invite_code); }
    catch { setError('Impossibile copiare il link, copialo a mano.'); }
  }

  function leave() {
    setRoom(null); setMe(null); setPlayers([]); setAnswers([]); setPredictions([]);
    setRoundRows([]); setScores([]); setSelected({}); setReason(''); setError('');
    setScreen('home');
  }

  if (!configured) return (
    <main className="shell">
      <Brand />
      <section className="panel">
        <h2>Quasi pronti.</h2>
        <p>Per attivare il multiplayer serve collegare il progetto a Supabase.</p>
        <p>Apri il file <code>.env.example</code>, copialo in <code>.env</code> e inserisci URL e chiave anon del tuo progetto. Poi esegui <code>npm install</code> e <code>npm run dev</code>.</p>
        <p>La cartella <code>supabase/schema.sql</code> contiene il database e le policy di sicurezza.</p>
      </section>
    </main>
  );

  return <main className="shell">
    {/* ...il resto del tuo JSX... */}
  </main>;
}

export default App;
