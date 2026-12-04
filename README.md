# Tre Teste, Un Caos

Web app multiplayer asincrona per tre giocatrici. Stack: React + Vite, Supabase (Auth anonima, Postgres, RPC e Realtime), Vercel.

## Funzioni incluse
- Creazione stanza con codice invito a 6 caratteri e link condivisibile.
- Ingresso tramite nickname; massimo tre partecipanti.
- 10 turni: turni 1–9 con protagonista a rotazione, turno 10 con tutte protagoniste.
- Risposte e previsioni non leggibili prima della rivelazione (RLS).
- Risposte definitive, punteggi automatici per previsioni corrette, classifica.
- UI responsive per smartphone.

## 1. Crea Supabase
1. Crea un progetto su https://supabase.com/.
2. In Authentication > Sign In / Providers, abilita **Anonymous Sign-Ins**.
3. Apri SQL Editor e incolla/esegui `supabase/schema.sql`.
4. In Project Settings > API copia Project URL e anon/public key.

## 2. Avvia in locale
```bash
cp .env.example .env
# completa VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```

## 3. Pubblica su Vercel
1. Crea un repository GitHub e carica il contenuto di questa cartella.
2. In Vercel importa il repository.
3. Framework preset: Vite; build command `npm run build`; output directory `dist`.
4. In Vercel > Settings > Environment Variables aggiungi:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Deploy. Vercel userà `vercel.json` per il fallback SPA.

## Note sul punteggio
Le previsioni esatte vengono conteggiate automaticamente (2 punti ciascuna), anche nel turno 10. Il bonus motivazione (+1) non è automatizzato: richiede un giudizio soggettivo. Il punto bonus della protagonista quando entrambe indovinano viene assegnato automaticamente nei turni 1–9. Il punto della protagonista (quando entrambe indovinano) e i punti del round 10 vengono assegnati automaticamente.

## Limiti MVP da conoscere
- Il punteggio bonus motivazione non è valutato automaticamente.
- Qualsiasi partecipante può avanzare dopo la rivelazione; se due cliccano insieme, il server verifica il turno corrente.
- Per riprendere la partita, usare lo stesso browser/dispositivo con la sessione anonima persistente.
- Per un uso pubblico su larga scala, aggiungere rate limiting e un flusso di recupero account; le sessioni anonime sono legate al browser.
