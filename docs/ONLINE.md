# Online a distanza — architettura del relay

> Il relay WebSocket supporta il [duello classico](#nel-gioco-classico) e i [tavoli da 2 a 10 posti](#tavoli-da-2-a-10-posti). Consente di invitare gli amici con un codice o un link, rientrare dopo una disconnessione e votare la rivincita. Vedi i [test di protocollo e in browser](#test).

## Idea in una riga

Ogni browser esegue le stesse regole deterministiche partendo dal seed della stanza. Il relay tiene e distribuisce il **registro ordinato delle mosse**.

```
stato della partita = f(seed della stanza, registro delle mosse)
```

Chi si riconnette chiede il registro dal punto in cui era rimasto. Chi ricarica la pagina ricostruisce la partita dal primo turno. Ognuno può saltare le animazioni o rivedere uno scontro sul proprio schermo senza cambiare il risultato comune.

Il [protocollo 4](../src/net/protocol.ts) aggiunge i tavoli fino a dieci posti. Client e relay devono essere aggiornati insieme. Una stanza precedente all’aggiornamento richiede una nuova partita.

## Tavoli da 2 a 10 posti

Il titolo usa **Online con amici** per tutte le partite. Il link è `?room=ABCDE` e resta valido anche `?table=ABCDE`. [OnlineSession](../src/net/OnlineSession.ts) possiede il socket, il posto, le code di mosse e il controllo di sincronizzazione. La modalità si ricava dalla stanza. I vecchi client che richiedono esplicitamente un tipo di stanza incompatibile ricevono `wrong_table`.

- [tableProtocol.ts](../src/net/tableProtocol.ts) definisce posti, regole opzionali, giorno del rompicapo e mosse ammesse. Il relay controlla configurazione, dimensioni e forma dei messaggi. A ogni ingresso assegna atomicamente il primo posto disponibile.
- [TableRoom.ts](../src/net/TableRoom.ts) ricrea il tavolo quando sono occupati tutti i posti. Un messaggio `turn` specifica partita nella stanza, fase di decisione e mossa. Nei voti simultanei il numero di decisione avanza quando tutti hanno risposto. Se due invii competono, il client reinvia soltanto una scelta ancora valida.
- Il posto si recupera da `sessionStorage` con `va.online.ticket`. Al primo rientro si può recuperare anche `va.table.ticket`. Tutti i client confrontano il roster all’avvio e il riepilogo al termine della partita. La rivincita richiede tutti i voti. Un’uscita esplicita termina la stanza.
- [RoomSeries](../src/net/RoomSeries.ts) applica le stesse regole nel client e nel relay. Al verdetto ogni posto può scegliere la rivincita (`rematch` o `again`) o il cambio di modalità (`lobby`). Il comando `withdraw` ritira la richiesta di rivincita. Con `lobby` e `yes: false` si ritira il voto per il cambio. Ogni posto ha una sola scelta attiva e può cambiarla dopo il ritiro. I voti indicano l’ultima mossa, quindi i messaggi di sincronizzazione e i voti simultanei li lasciano validi. Una nuova mossa li azzera. Dopo l’unanimità il posto 0 può iniziare con `start` mantenendo il numero dei giocatori. Il nuovo seed deriva dal precedente e dalla posizione nel registro. Al rientro si applica al gioco attivo soltanto il segmento successivo all’ultimo cambio di regole.
- Il relay annuncia la funzione in `welcome.reselect`. Finché il gruppo è nel menu, `preview` condivide il cassetto e le opzioni selezionate dal posto 0. Il messaggio passa nel canale della stanza e viene riproposto agli ospiti che rientrano. Il registro, il seed e il contatore delle mosse rimangono invariati.
- Le carte e le votazioni riservate sono coperte nell’interfaccia. Le stanze sono pensate per amici. Un client modificato può ricostruire le carte o leggere i voti dal registro.

## Determinismo del duello classico

La classica usa `GameState` per ricostruire la partita.
- `newMatch` crea `rng = mulberry32(seed ^ 0x9e3779b9)` e `deck = buildDeck(seed)`;
- il modificatore e il Sudden Death usano quello stesso `rng`;
- l'unico uso di `Math.random` è cosmetico (animazioni, attract del titolo) o riguarda l'IA della CPU.

## Perché Vercel + Redis

Dal 2026 le Vercel Functions accettano WebSocket (beta pubblica, tutti i piani, Fluid compute, runtime Node.js). Una funzione esporta un `http.Server` con `ws` agganciato. Questo comporta tre vincoli, e ciascuno ha una risposta nel progetto:

| vincolo Vercel | conseguenza | risposta nel progetto |
|---|---|---|
| ogni connessione resta su **un'istanza**, ma ogni nuova connessione può finire su un'istanza diversa | i giocatori possono stare su istanze diverse e la memoria non è condivisa | stato e fan-out vivono in **Redis** (LIST + Lua atomici + pub/sub) |
| la connessione si chiude alla **max duration** della funzione (300 s su Hobby; su Pro di più) | i socket cadono durante la partita, di proposito | il client si **riconnette da solo** e riprende dal cursore con il token del posto |
| le istanze nascono e muoiono | non c'è un processo "sempre acceso" | il relay è **stateless**: sull'istanza restano solo i socket aperti |

```
 Browser P1 ──wss──▶ Vercel Function (istanza A) ─┐
                                                  ├──▶ Redis  (stanza, log, presenza, canale pub/sub)
 Browser P2 ──wss──▶ Vercel Function (istanza B) ─┘
```

## File

| file | ruolo |
|---|---|
| `src/net/protocol.ts` | tipi e costanti condivisi da client e server, senza import; `matchSeed()` per le rivincite |
| `src/net/RelayClient.ts` | client browser: create/join/resume, outbox, riconnessione con backoff, ping e watchdog, eventi |
| `src/net/OnlineSession.ts` | la stanza vista dal gioco: coda ordinata delle mosse, presenza e nomi, `sync` e rilevamento desync, ticket in `sessionStorage` |
| `src/game/lockstep.ts` | regole del lockstep: fasi di decisione, `isLegal`, replay silenzioso, voti di rivincita, hash dello stato e del contenuto |
| `src/game/MatchDirector.ts` | modalità `online`: decisioni dal registro, ripresa da qualsiasi fase, rivincita, avvisi di rete |
| `src/ui/OnlineLobby.ts` | lobby al posto del menu del titolo: nome, crea stanza, entra con codice, sala d'attesa con link |
| `server/relay/relay.ts` | `attachRelay(server, store)`: sessioni WebSocket, handshake, append, presenza, catch-up |
| `server/relay/validate.ts` | validazione di ogni frame (il relay non si fida di nulla), token e codici stanza |
| `server/relay/store.ts` | interfaccia `RelayStore` (ogni metodo è atomico da solo) |
| `server/relay/redisStore.ts` | produzione: ioredis, 4 script Lua, chiavi con hash-tag, un subscriber condiviso per istanza |
| `server/relay/memoryStore.ts` | sviluppo e test: stessa semantica in un solo processo |
| `server/relay/createStore.ts` | `REDIS_URL`/`KV_URL` → Redis; altrimenti memoria (su Vercel senza Redis il relay non parte) |
| `server/relay/vitePlugin.ts` | monta il relay su `npm run dev` e `npm run preview`, allo stesso percorso usato su Vercel |
| `api/relay.ts` | la Vercel Function (`/api/relay`); `api/tsconfig.json` è il tsconfig del lato Node |
| `vercel.json` | preset Vite, output `dist`, `maxDuration` del relay |

## Protocollo (v4)

Ogni frame è JSON di testo, al massimo 2 KB.

**Client → relay**

| messaggio | quando |
|---|---|
| `create {v, name, table?}` | apre una stanza e prende il posto 0. Il relay estrae il seed. Il campo facoltativo `table` contiene le opzioni del tavolo |
| `join {v, room, name, table?}` | prende il primo posto libero. `table: "auto"` accetta sia Classica sia gli altri formati |
| `hello {v, room, token, since}` | riprende un posto con il suo token; il relay rimanda il log da `since` |
| `append {cid, expect?, body}` | aggiunge al registro `act`, `turn`, `lobby`, `start`, `sync` o `bye` |
| `preview {after, table?}` | invia agli ospiti l’anteprima delle regole. Solo per il posto 0 durante la scelta di gruppo |
| `ping` | ogni 15 s: tiene viva la presenza e ripara eventuali messaggi persi |

**Relay → client** · `welcome {seat, token, meta, peers, acts, length, reselect?}`, `entries {from, entries[]}`, `ack {cid, seq}`, `nack {cid, reason, acts}`, `presence {peers, names}`, `preview {after, table?}`, `error {code, message}`, `pong`.

**Codici di chiusura**:
- `4001`: handshake mancato entro 10 s;
- `4002`: rifiuto, preceduto da un `error`;
- `4003`: il posto è stato aperto da un altro socket, cioè un'altra scheda o un altro dispositivo. Vince sempre il socket più recente.

### Garanzie

- **Ordine totale**: ogni voce ha un `seq` progressivo senza buchi, uguale per entrambi i giocatori.
- **Nessuna mossa doppia o fuori tempo**: un `act` porta `expect`, cioè quante mosse il suo autore aveva visto. Lo script Lua lo confronta con il contatore della stanza e lo aggiunge solo se combacia, altrimenti risponde `nack stale`. Esempio: due "rivincita" premute nello stesso istante, un solo `ack`.
- **Exactly-once lato client**: ogni append ha un `cid`. Se il socket cade prima dell'`ack`, al rientro il client guarda il catch-up. Se il `cid` è già nel log non lo rimanda; se non c'è, lo rimanda, e il compare-and-append scarta comunque i duplicati.
- **Nessun buco nel fan-out**: il relay si iscrive al canale *prima* di leggere il log, quindi una voce è o nella lettura o nel canale. Se un messaggio pub/sub va perso, il `ping` successivo confronta la lunghezza del log e recupera.
- **Tutti i client applicano le stesse regole** al registro. Una mossa del giocatore sbagliato o su uno slot occupato viene ignorata ovunque. Le voci `sync` permettono di rilevare un’eventuale divergenza.

## Modello dati Redis

Il tag `{CODE}` tiene tutte le chiavi di una stanza nello stesso slot, quindi gli script funzionano anche su Redis Cluster.

| chiave | tipo | contenuto | TTL |
|---|---|---|---|
| `va:{CODE}` | HASH | `v`, `seed`, `created`, `size`, `table`, `n0`…`n9` (nomi), `h0`…`h9` (sha256 dei token), `acts` | 6 h dall'ultima scrittura |
| `va:{CODE}:log` | LIST | voci JSON; l'indice è `seq` | 6 h |
| `va:{CODE}:on0` … `on9` | STRING | id della connessione che detiene il posto | 75 s, rinnovato dal ping |
| `va:{CODE}:ch` | canale | eventi `entry` / `presence` / `claim` tra istanze | — |

Script Lua:
- `CREATE`: crea solo se il codice è libero.
- `CLAIM` assegna il primo posto libero tra 1 e il numero di partecipanti meno uno.
- `APPEND`: compare-and-append, poi `RPUSH`, `HINCRBY`, rinnovo dei TTL e `PUBLISH`, tutto in un solo passo atomico.
- `HEARTBEAT` rinnova la presenza se il posto è ancora tuo e restituisce la lunghezza del log e la presenza di ogni partecipante.

Infine un compare-and-delete libera la presenza alla chiusura. I token non sono mai salvati in chiaro.

## Costi (ordine di grandezza)

Stima per una partita di circa 15 minuti:
- circa 40 mosse;
- 2 ping al minuto per giocatore;
- 3-4 riconnessioni per giocatore dovute alla max duration;
- piccoli costi di presenza.

In totale fanno **qualche centinaio di comandi Redis**. Il piano gratuito di Upstash (500K comandi al mese) copre quindi più di mille partite al mese.

Lato Vercel, un WebSocket aperto tiene viva un'istanza della funzione, quindi conta nell'uso delle Functions del piano: controlla i limiti del tuo piano nella dashboard. Per una partita tra amici resta ampiamente nel gratuito.

## Deploy su Vercel

1. **Importa il repository** su Vercel. Il preset Vite e la funzione `api/relay.ts` vengono rilevati da soli, e `vercel.json` è già incluso.
2. **Collega Redis**: *Storage → Marketplace* → **Upstash Redis** (oppure Redis Cloud) → *Connect to project*. La variabile `REDIS_URL` (o `KV_URL`) viene iniettata in automatico. Non metterla mai nel repository.
3. **Fluid compute** deve essere attivo. È il default per i progetti nuovi; altrimenti lo trovi in *Settings → Functions*.
4. **Deploy**. Per verificare, `https://<progetto>.vercel.app/api/relay` aperto nel browser risponde `426 WebSocket only`. Dalla console del browser:
   ```js
   const ws = new WebSocket(`wss://${location.host}/api/relay`);
   ws.onmessage = (e) => console.log(e.data);
   ws.onopen = () => ws.send(JSON.stringify({ type: 'create', v: 3, name: 'Test' }));
   // → {"type":"welcome","seat":0,"token":"…","meta":{"code":"K7Q2M",…}}
   ```
5. *(opzionale)* Su Pro puoi alzare `maxDuration` in `vercel.json` per avere meno riconnessioni. Il client funziona con qualunque valore.

Il relay può anche stare su un dominio diverso dal gioco: in quel caso imposta `VITE_RELAY_URL=wss://…/api/relay` al momento della build del client.

## In locale

- `npm run dev` e `npm run preview` servono già il relay (store in memoria) su `/api/relay`. Due schede, o due PC della stessa rete tramite `http://<IP>:5173`, possono giocare senza Vercel.
- `REDIS_URL=redis://127.0.0.1:6379 npm run dev` prova il relay contro un Redis vero.

## Test

| script | cosa verifica |
|---|---|
| `npm run test:relay` | protocollo completo contro `api/relay.ts` compilato come lo compila Vercel (store in memoria) |
| `npm run test:modes:online` | Tutte le modalità di rete al massimo dei posti, tentativo di ingresso a stanza piena, voti simultanei, riconnessione, punteggi e rivincita. I client si alternano fra due relay con un registro condiviso in memoria. Con `VA_TEST_REDIS_PORT` usano la porta Redis di prova indicata su localhost. |
| `npm run test:modes:ui -- --rooms --invite --reload` | Due finestre di Chrome PC in WebGPU, client reali per gli altri posti, invito, ricaricamento e rivincita in ciascuna modalità. Con `--series --formats market,pairs` verifica anche il cambio di modalità nella stessa stanza. |
| `npm run test:relay:redis` | lo stesso con `redis-server` locale e **due processi relay**: i giocatori stanno su istanze diverse. In più verifica la riparazione di un pub/sub perso, i TTL e gli hash dei token |
| `npm run test:relay:client` | `RelayClient` in Chromium contro il dev server: stanza, ordine, socket caduto con mossa in coda, caduta subito dopo l'invio (nessun duplicato), resume da reload (la vecchia scheda riceve `replaced`), nack stale, uscita |
| `npm run test:online` | **end-to-end con due browser** sul dev server: A crea la stanza dalla lobby, B entra dal link d'invito, giocano (bot `?netbot`). B ricarica a metà draft e riprende, ad A cade il socket nel final swap. A fine partita lo stato deve essere identico sui due schermi (hash). Poi rivincita a due voti, partita 2, A esce e B riceve l'avviso. Zero errori in entrambe le pagine |

## Limiti noti

- **Il seed è noto a ogni client**, perché serve a ricostruire la partita. Un client modificato potrebbe calcolare le estrazioni future.
- **Il codice stanza** permette di occupare un posto libero. Il token permette di riprendere quel posto. Le stanze scadono dopo 6 ore dall’ultima scrittura.
- **WebSocket su Vercel è in beta**: la semantica può cambiare. Il relay dipende solo da `http.Server` + `ws`, quindi gira identico anche su Fly.io, Railway, un VPS o PartyKit, ovunque ci sia Node e Redis.
- Il relay limita ogni socket a 120 messaggi ogni 10 s e a frame di 2 KB, e chiude i socket muti da 90 s.

## Nel gioco classico

**Ingresso** dal titolo con **Online con amici → Classica**. Inserisci il nome, crea la stanza e manda il codice o il link `?room=ABCDE`. In alternativa inserisci il codice ricevuto. Un link d’invito apre la stessa schermata con il codice già compilato. La partita parte quando entrambi sono nella stanza.

**Lockstep** (`src/game/lockstep.ts`):
- lo stato si valuta solo nelle **fasi di decisione**: `DRAFT_PLACE`, `FINAL_SWAP`, `VICTORY`;
- ogni schermo decide per il proprio posto (puntatore, tasti) e **invia**; niente si applica in locale;
- entrambi gli schermi prendono dal registro la prossima mossa **legale** in quel punto, con la stessa regola (`isLegal`). Le mosse illegali (fuori turno, doppie, forgiate) vengono contate e scartate da entrambi allo stesso modo;
- una mossa che arriva durante un'animazione aspetta in coda la fase giusta;
- se il relay rifiuta la nostra mossa come `stale` (un'altra è arrivata prima), viene reinviata da sola.

**Reload e riconnessioni**:
- il ticket del posto sta in `sessionStorage`. Un reload della scheda rientra nella stanza, rigioca in silenzio il registro (`advanceToDecision` + `replay`) e ricostruisce il tavolo con le lastre già piazzate. La partita riprende dalla fase in cui era, anche a vittoria già decisa;
- un socket caduto si riconnette da solo; le mosse in volo vengono reinviate una sola volta;
- l'HUD mostra un chip di rete in basso a sinistra: online, riconnessione, avversario offline ("la partita aspetta"), avversario uscito. Quando l'avversario cade o rientra compare un toast.

**Controllo di coerenza**:
- all'ingresso ogni schermo pubblica l'hash del contenuto del gioco (`sync` con `n = 0`). Due versioni diverse del roster vengono fermate subito, con un messaggio chiaro;
- a fine draft e a fine partita ciascuno pubblica `sync(n, hash dello stato)`, dove `n` è il numero di mosse consumate. Un hash diverso allo stesso `n` segnala tavoli non allineati.

**Rivincita**: dal tabellone di vittoria servono **entrambi i voti**. Chi vota per primo vede "in attesa di…", l'altro vede "vuole la rivincita" e il pulsante diventa *Accetta la rivincita*. Prima che l’altro accetti, *Annulla voto* consente di ritirare la richiesta. La nuova partita usa `matchSeed(seed, k)` e inizia il vincitore precedente.

**Uscire**: *Titolo* o `esc` → *Sì* lascia la stanza (`bye`). L'altro schermo mostra "partita interrotta" (o, a fine partita, che la rivincita non è più possibile). Il ticket viene dimenticato.

**Parametri di test**: `?netbot` fa giocare alla CPU il posto di questo schermo (con `&speed=N&skip`), così due browser headless giocano tra loro attraverso il relay.
