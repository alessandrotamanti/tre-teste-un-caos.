
import React,{useEffect,useMemo,useState} from 'react';
import {supabase,configured} from './supabase';
import {rounds} from './game';
import {Copy,Users,Plus,ArrowRight,Lock,CheckCircle2, Trophy, RefreshCw, LogOut, Send, Sparkles} from 'lucide-react';

const initials = n => (n||'?').slice(0,1).toUpperCase();
const codeFromUrl = () => new URLSearchParams(location.search).get('room');
function App(){
 const [session,setSession]=useState(null),[screen,setScreen]=useState('home'),[room,setRoom]=useState(null),[players,setPlayers]=useState([]),[me,setMe]=useState(null);
 const [name,setName]=useState(''),[code,setCode]=useState(codeFromUrl()||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [roundRows,setRoundRows]=useState([]),[answers,setAnswers]=useState([]),[predictions,setPredictions]=useState([]),[selected,setSelected]=useState({}),[reason,setReason]=useState('');
 const [scores,setScores]=useState([]);
 const currentRound=roundRows.find(r=>r.round_no===room?.current_round)||null;
 const myAnswer=answers.find(a=>a.player_id===me?.id && a.round_no===room?.current_round);
 const myPredictions=predictions.filter(p=>p.guesser_id===me?.id && p.round_no===room?.current_round);
 const isFinal=room?.current_round===10;
 const protagonist=isFinal?null:players.find(p=>p.seat===((room.current_round-1)%3)+1);
 const isProtagonist=protagonist?.id===me?.id;
 const allPlayersSubmitted=players.length===3 && players.every(p=>answers.some(a=>a.player_id===p.id&&a.round_no===room.current_round));
 const allGuessesIn= isFinal ? predictions.filter(p=>p.round_no===10).length===6 : predictions.filter(p=>p.round_no===room?.current_round && p.target_player_id===protagonist?.id).length===2;
 const revealed=currentRound?.status==='revealed';
 useEffect(()=>{if(!configured)return;supabase.auth.getSession().then(({data})=>setSession(data.session));const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s));return()=>subscription.unsubscribe()},[]);
 useEffect(()=>{if(!room?.id)return;refresh();const channel=supabase.channel('room-'+room.id).on('postgres_changes',{event:'*',schema:'public',table:'room_players',filter:'room_id=eq.'+room.id},refresh).on('postgres_changes',{event:'*',schema:'public',table:'game_rooms',filter:'id=eq.'+room.id},refresh).on('postgres_changes',{event:'*',schema:'public',table:'game_answers',filter:'room_id=eq.'+room.id},refresh).on('postgres_changes',{event:'*',schema:'public',table:'game_predictions',filter:'room_id=eq.'+room.id},refresh).on('postgres_changes',{event:'*',schema:'public',table:'game_rounds',filter:'room_id=eq.'+room.id},refresh).subscribe();
  // Fallback: riallinea i dati anche se una notifica Realtime viene persa.
  const poll=setInterval(refresh,3000);
  return()=>{clearInterval(poll);supabase.removeChannel(channel)}},[room?.id]);
 async function refresh(){if(!room?.id)return;const [r,p,a,g,s]=await Promise.all([supabase.from('game_rooms').select('*').eq('id',room.id).single(),supabase.from('room_players').select('*').eq('room_id',room.id).order('seat'),supabase.from('game_answers').select('*').eq('room_id',room.id),supabase.from('game_predictions').select('*').eq('room_id',room.id),supabase.from('player_scores').select('*').eq('room_id',room.id)]);if(r.data)setRoom(r.data);if(p.data)setPlayers(p.data);if(a.data)setAnswers(a.data);if(g.data)setPredictions(g.data);if(s.data)setScores(s.data);}
 async function auth(){if(!configured)throw new Error('Configura prima le variabili Supabase nel file .env.');if(!session){const {data,error}=await supabase.auth.signInAnonymously();if(error)throw error;setSession(data.session);return data.session.user.id;}return session.user.id;}
 async function createRoom(){setBusy(true);setError('');try{const uid=await auth();const {data,error}=await supabase.rpc('create_game_room',{p_nickname:name.trim()});if(error)throw error;await enterRoom(data.room_id,data.player_id);}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function joinRoom(){setBusy(true);setError('');try{await auth();const {data,error}=await supabase.rpc('join_game_room',{p_code:code.trim().toUpperCase(),p_nickname:name.trim()});if(error)throw error;await enterRoom(data.room_id,data.player_id)}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function enterRoom(roomId,playerId){const {data,error}=await supabase.from('game_rooms').select('*').eq('id',roomId).single();if(error)throw error;setRoom(data);setMe({id:playerId});setScreen('room');}
 async function submitAnswer(){if(!selected.answer)return;setBusy(true);try{const {error}=await supabase.rpc('submit_game_answer',{p_room_id:room.id,p_round:room.current_round,p_choice:Number(selected.answer),p_reason:reason});if(error)throw error;setReason('');await refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function submitGuess(targetId,choice,why){setBusy(true);try{const {error}=await supabase.rpc('submit_game_prediction',{p_room_id:room.id,p_round:room.current_round,p_target_player:targetId,p_choice:Number(choice),p_reason:why||''});if(error)throw error;await refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function reveal(){setBusy(true);try{const {error}=await supabase.rpc('reveal_game_round',{p_room_id:room.id,p_round:room.current_round});if(error)throw error;await refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function next(){setBusy(true);try{const {error}=await supabase.rpc('advance_game_round',{p_room_id:room.id});if(error)throw error;await refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function copyInvite(){await navigator.clipboard.writeText(location.origin+'/?room='+room.invite_code)}
 async function leave(){setRoom(null);setMe(null);setScreen('home');}
 if(!configured)return <main className="shell"><Brand/><section className="panel"><h2>Quasi pronti.</h2><p>Per attivare il multiplayer serve collegare il progetto a Supabase.</p><p>Apri il file <code>.env.example</code>, copialo in <code>.env</code> e inserisci URL e chiave anon del tuo progetto. Poi esegui <code>npm install</code> e <code>npm run dev</code>.</p><p>La cartella <code>supabase/schema.sql</code> contiene il database e le policy di sicurezza.</p></section></main>;
 return <main className="shell">
  <header className="top"><Brand/>{room&&<button className="iconbtn" onClick={leave} aria-label="Esci"><LogOut size={18}/></button>}</header>
  {error&&<div className="error">{error}<button onClick={()=>setError('')}>×</button></div>}
  {screen==='home'&&<section className="hero">
   <div className="eyebrow"><Sparkles size={14}/> PARTY GAME ASINCRONO · 3 GIOCATRICI</div>
   <h1>Tre teste.<br/><em>Un caos.</em></h1><p className="lead">Quanto conosci davvero le tue amiche? Dieci turni, zero timer e nessuna scusa per non rispondere.</p>
   <div className="home-card"><label>IL TUO NOME</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Come ti chiami?" maxLength={24}/><button className="primary" disabled={!name.trim()||busy} onClick={createRoom}><Plus size={18}/> Crea una stanza</button></div>
   <div className="join-card"><label>HAI GIÀ UN CODICE?</label><div className="joinrow"><input value={code} onChange={e=>setCode(e.target.value.toUpperCase())} placeholder="CODICE STANZA" maxLength={6}/><button className="secondary" disabled={!name.trim()||code.length!==6||busy} onClick={joinRoom}>Entra <ArrowRight size={16}/></button></div></div>
   <div className="how"><span>01 · Crea o entra</span><span>02 · Rispondi quando vuoi</span><span>03 · Scopri chi ti conosce</span></div>
  </section>}
  {screen==='room'&&room&&<section className="room">
   <div className="roomhead"><div><div className="eyebrow">STANZA PRIVATA</div><h2>{room.name||'La vostra partita'}</h2><p>Codice <b>{room.invite_code}</b> · <button className="textbtn" onClick={copyInvite}><Copy size={13}/> Copia invito</button></p></div><div className="roundpill">{room.current_round}/10</div></div>
   <div className="players">{players.map((p,i)=><div className="player" key={p.id}><div className={'avatar a'+i}>{initials(p.nickname)}</div><b>{p.nickname}</b><small>{p.id===me?.id?'TU':p.is_host?'HOST':'IN PARTITA'}</small></div>)}
    {players.length<3&&<div className="waiting"><Users size={20}/><b>{3-players.length} posti liberi</b><small>Condividi il codice</small></div>}</div>
   {players.length<3?<div className="panel waitingpanel"><h3>La stanza è aperta</h3><p>Quando anche le altre due amiche saranno entrate, la partita potrà iniziare.</p><button className="secondary" onClick={copyInvite}><Copy size={16}/> Copia link d'invito</button></div>:
   <>
    <div className="progress"><div style={{width:(room.current_round*10)+'%'}}/></div>
    {room.status==='finished'?<div className="panel"><Trophy size={34}/><h2>Partita conclusa!</h2><Scoreboard scores={scores} players={players}/><button className="primary" onClick={leave}>Torna alla home</button></div>:
    <RoundView round={rounds[room.current_round-1]} roundNo={room.current_round} players={players} me={me} answers={answers} predictions={predictions} revealed={revealed} isProtagonist={isProtagonist} myAnswer={myAnswer} myPredictions={myPredictions} submitAnswer={submitAnswer} submitGuess={submitGuess} selected={selected} setSelected={setSelected} reason={reason} setReason={setReason} busy={busy} reveal={reveal} allPlayersSubmitted={allPlayersSubmitted} allGuessesIn={allGuessesIn} next={next} scores={scores}/>
    </>
   }
  </section>}
  <footer>UN GIOCO TRA AMICHE · NESSUN TIMER, NESSUNA FRETTA</footer>
 </main>
}
function Brand(){return <a className="brand" href="/"><span className="brandmark">3</span><span>TRE TESTE,<br/><b>UN CAOS.</b></span></a>}
function RoundView({round,roundNo,players,me,answers,predictions,revealed,isProtagonist,myAnswer,myPredictions,submitAnswer,submitGuess,selected,setSelected,reason,setReason,busy,reveal,allPlayersSubmitted,allGuessesIn,next,scores}){
 const [guessChoice,setGuessChoice]=useState({}),[guessWhy,setGuessWhy]=useState({});
 React.useEffect(()=>{setSelected({});setReason('');setGuessChoice({});setGuessWhy({})},[roundNo]);
 const final=roundNo===10;
 const protagonist=final?null:players.find(p=>p.seat===((roundNo-1)%3)+1);
 const myOwn=answers.find(a=>a.player_id===me.id&&a.round_no===roundNo);
 const answerFor=id=>answers.find(a=>a.player_id===id&&a.round_no===roundNo);
 const guessFor=(target)=>predictions.find(p=>p.guesser_id===me.id&&p.target_player_id===target&&p.round_no===roundNo);
 const targets=final?players.filter(p=>p.id!==me.id):isProtagonist?[]:[protagonist];
 const alreadyGuessed=targets.every(t=>guessFor(t.id));
 return <div className="game">
  <div className="turnmeta"><span>{round.emoji} TURNO {String(roundNo).padStart(2,'0')}</span><span>{final?'TUTTE PROTAGONISTE':isProtagonist?'SEI TU LA PROTAGONISTA':'INDOVINA LA PROTAGONISTA'}</span></div>
  <h2>{round.title}</h2><p className="scenario">{round.scenario}</p>
  {!final&&<div className="callout">{isProtagonist?'Scegli senza farti influenzare. Le altre proveranno a leggerti nel pensiero.':'La protagonista è '+(protagonist?.nickname||'…')+'. Quale opzione sceglierà?'}</div>}
  {final&&<div className="callout">Scegli la tua risposta e prova a prevedere quella delle altre due.</div>}
  {final||isProtagonist?<div className="answerbox"><h3>{final?'La tua risposta':'La tua scelta segreta'}</h3>{round.options.map((o,i)=><button key={i} className={'option '+(selected.answer===String(i+1)?'chosen':'')} onClick={()=>setSelected(s=>({...s,answer:String(i+1)}))}><span>{'ABCD'[i]}</span>{o}</button>)}<textarea value={reason} onChange={e=>setReason(e.target.value)} placeholder="Perché? (facoltativo, una frase)" maxLength={180}/><button className="primary" disabled={!selected.answer||busy||myOwn} onClick={submitAnswer}>{myOwn?<><CheckCircle2 size={17}/> Risposta inviata</>:<>Conferma risposta <ArrowRight size={17}/></>}</button></div>:null}
  {!isProtagonist&&(!final||myOwn)&&<div className="answerbox"><h3>{final?'Prevedi le altre':'La tua previsione'}</h3>{targets.map(t=>{const existing=guessFor(t.id);return <div className="guessTarget" key={t.id}><b>{t.nickname}</b>{existing?<div className="submitted"><CheckCircle2 size={15}/> Previsione inviata</div>:<><div className="guessOptions">{round.options.map((o,i)=><button type="button" key={i} className={'option '+(guessChoice[t.id]===String(i+1)?'chosen':'')} onClick={()=>setGuessChoice(s=>({...s,[t.id]:String(i+1)}))}><span>{'ABCD'[i]}</span>{o}</button>)}</div><input value={guessWhy[t.id]||''} onChange={e=>setGuessWhy(s=>({...s,[t.id]:e.target.value}))} placeholder="Motivazione (facoltativa)" maxLength={180}/><button className="secondary small" disabled={!guessChoice[t.id]||busy} onClick={()=>submitGuess(t.id,guessChoice[t.id],guessWhy[t.id])}>Invia previsione <Send size={14}/></button></>}</div>})}</div>}
  <div className="statusbox"><h3>Stato del turno</h3>{!final?(isProtagonist?<><div className="statusline"><span>La tua risposta</span><span>{myOwn?<><CheckCircle2 size={14}/> Inviata</>:'In attesa'}</span></div><div className="statusline"><span>Previsioni ricevute</span><span>{predictions.filter(x=>x.round_no===roundNo&&x.target_player_id===me.id).length}/2</span></div></>:<><div className="statusline"><span>{protagonist?.nickname||'Protagonista'}</span><span>{answerFor(protagonist?.id)?.id?<><CheckCircle2 size={14}/> Ha risposto</>:'In attesa'}</span></div><div className="statusline"><span>La tua previsione</span><span>{guessFor(protagonist?.id)?.id?<><CheckCircle2 size={14}/> Inviata</>:'In attesa'}</span></div></>):<><div className="statusline"><span>La tua risposta</span><span>{myOwn?<><CheckCircle2 size={14}/> Inviata</>:'In attesa'}</span></div><div className="statusline"><span>Le tue previsioni</span><span>{myPredictions.length}/2</span></div></>}</div>
  {revealed?<div className="reveal"><div className="eyebrow">RIVELAZIONE</div><h3>Le carte sono scoperte.</h3>{players.map(p=>{const a=answerFor(p.id);return <div className="revealrow" key={p.id}><b>{p.nickname}</b><p>{a?'Risposta '+ 'ABCD'[a.choice-1]+': '+round.options[a.choice-1]:'Nessuna risposta'}</p>{a?.reason&&<small>«{a.reason}»</small>}</div>})}<Scoreboard scores={scores} players={players} compact/><button className="primary" disabled={busy} onClick={next}>{roundNo===10?'Vedi classifica finale':'Prossimo turno'} <ArrowRight size={17}/></button></div>:
  <div className="waitingnote"><Lock size={15}/> Le risposte e i risultati restano nascosti fino alla rivelazione.</div>}
  {!revealed&&isProtagonist&&allGuessesIn&&myOwn&&<button className="primary" disabled={busy} onClick={reveal}>Rivela le risposte <Sparkles size={16}/></button>}
  {!revealed&&final&&myOwn&&myPredictions.length===2&&<button className="primary" disabled={busy} onClick={reveal}>Rivela tutte le risposte <Sparkles size={16}/></button>}
  {!revealed&&!final&&isProtagonist&&<p className="subtle">Le previsioni arriveranno qui in forma anonima. Potrai rivelare quando entrambe avranno risposto.</p>}
 </div>
}
function Scoreboard({scores,players,compact=false}){return <div className={'scoreboard '+(compact?'compact':'')}><h3>Classifica</h3>{players.map(p=>{const s=scores.find(x=>x.player_id===p.id);return <div className="scoreline" key={p.id}><span>{p.nickname}</span><b>{s?.points||0} pt</b></div>})}</div>}
export default App;
