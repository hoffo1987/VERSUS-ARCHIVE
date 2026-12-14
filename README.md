# VERSUS // ARCHIVE

Draft comparativo multiversale in 3D. Due giocatori allo stesso schermo (o 1P contro la CPU) pescano a turno 14 personaggi da un archivio di 332 schede tra anime, videogiochi e fumetti, li incastrano nei 7 slot di categoria sul Monolith Table e poi li fanno scontrare lastra contro lastra.

Stack: Vite, TypeScript strict, three.js r187 (`three/webgpu` + TSL, fallback automatico a WebGL2), gsap e Tailwind CSS 4.

## Avvio

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # build di produzione in dist/
npm run preview    # serve dist/ su http://localhost:4173
npm run verify     # gate finale: typecheck + roster + audit asset + build
```

Requisiti:
- Node `^20.19` o `>=22.12`, cioè quanto richiede Vite 8.
- Un browser con WebGPU (Chrome/Edge recenti). Senza WebGPU il renderer passa da solo a WebGL2; per forzarlo aggiungi `?webgl`.
- Su un portatile collegalo alla corrente: il tavolo usa ombre, MSAA e bloom.

## Come si gioca

1. **Modificatore di match**: all'inizio esce a sorte uno tra Standard, Overdrive Finale, Cult Chaos e Sinergia Doppia.
2. **Draft (14 estrazioni alternate)**: il piedistallo rivela il personaggio con la sua entrata. Ci sono 12 archetipi, e ognuno dei 289 personaggi non mythic aggiunge la sua **firma d'archivio**, un dettaglio fatto apposta per lui (il cappello di paglia di Luffy, la scatola di Snake, il bastone di Gandalf...). Ognuno dei 43 mythic ha una cinematica OP esclusiva, che si salta con un clic o Spazio. Il giocatore di turno lo mette in uno slot libero. Il dossier in basso mostra quanto varrebbe in ciascuno slot, sinergie e capitano compresi.
   - **Reroll ×1**: scarta la lastra estratta e ne pesca un'altra.
   - **Sinergie**: due o più personaggi con un tag in comune sono collegati da filamenti luminosi e ricevono un bonus.
3. **Final Swap ×1**: dopo il draft ciascun giocatore può scambiare due dei suoi slot, oppure passare. Scambia per ultima (e quindi vede la mossa avversaria) la squadra più debole per OVERALL totale; a parità, chi ha pescato per secondo.
4. **Showdown**: le categorie PWR, SPD, HAX, DUR, BIQ, SKL e CAP si giocano una per volta. Vince chi conquista più categorie. In caso di parità si va al **Sudden Death** tra i due Capitani. A fine partita vengono assegnati i badge MVP e Clutch Pick.

### Comandi

| azione | mouse / touch | tastiera |
|---|---|---|
| piazza la lastra | clic sullo slot 3D o sulla colonna del dossier | `1`–`7` |
| reroll | pulsante REROLL | `R` |
| salta l'entrata o la cinematica | clic | `Spazio` / `Invio` |
| final swap: scegli / conferma / passa | clic su due slot, poi i pulsanti | `1`–`7`, `Invio`, `P` |
| SFX on/off · volume | angolo SFX | `M` |
| menu (pausa + abbandona) / chiudi galleria | — | `Esc` |

### Parametri URL

| parametro | effetto |
|---|---|
| `?webgl` | forza il backend WebGL2 |
| `?autoplay&speed=4&skip&seed=7` | partita dimostrativa CPU vs CPU (velocità 0.25–8, salto delle entrate, mazzo riproducibile) |
| `?seed=1234` | mazzo riproducibile |
| `?lab` | FX Lab: `&id=<personaggio>`, `&arch=<archetipo>`, `&cine=<cinematica>`, `&step` per la cattura headless |

L'**Archive Gallery**, dal menu del titolo, permette di sfogliare tutto il roster e riprodurre l'entrata di ogni personaggio sul tavolo.

## Online a distanza (beta)

Dal titolo, *03 Online · con un amico*: scegli un nome e crea una stanza, poi manda all'amico il codice o il link `?room=CODE`. Ognuno gioca dal proprio schermo, con lo stesso tavolo e le stesse estrazioni. Se cade la linea o si ricarica la pagina si rientra da soli nella partita. A fine match la rivincita parte quando la vogliono tutti e due.

Sotto c'è un relay WebSocket ospitato come Vercel Function (`api/relay.ts`) con Redis per lo stato condiviso. La partita non viaggia in rete: i due browser applicano lo stesso registro di mosse allo stesso seed (lockstep) e confrontano un hash dello stato a fine draft e a fine partita. In `npm run dev` e `npm run preview` il relay è già attivo con uno store in memoria, quindi si può giocare anche tra due PC della stessa rete.

Architettura, protocollo, modello dati Redis, costi e passi di deploy sono in [`docs/ONLINE.md`](docs/ONLINE.md).

## Script

| script | cosa fa |
|---|---|
| `typecheck` | `tsc --noEmit` (strict) del client e del lato Node (`api/tsconfig.json`) |
| `validate:roster` | schema, bilanciamento e tag di `src/data/roster.json` |
| `audit` | verifica che ritratti e SFX siano locali al 100% e decodificabili. Controlla anche che ogni chiave SFX usata nel codice esista nel manifest, che ogni clip abbia i crediti e che ogni ritratto abbia la sua fonte |
| `fetch:portraits` / `fetch:sfx` | scaricano e validano gli asset dalle fonti già scoperte con Firecrawl (`scripts/*-sources.json`). Con `FIRECRAWL_API_KEY` impostata, `fetch:portraits` risolve anche le voci che hanno solo la pagina wiki. I ritratti che il gioco usa li fa lo studio (`scripts/portraits/README.md`) |
| `fx:snap` / `fx:audit` | cattura headless e audit di contratto delle entrate, dal FX Lab |
| `fx:audit:roster` | gioca l'entrata di tutti i personaggi (archetipo + firma, o cinematica) e controlla il contratto a fine animazione e dopo uno skip; `--shots 0.7` salva un fotogramma per entrata |
| `test:flow` / `test:quit` | test end-to-end headless della partita completa e dell'abbandono durante lo showdown |
| `test:relay` / `test:relay:redis` | test di protocollo del relay online: store in memoria, oppure `redis-server` locale con due istanze relay |
| `test:relay:client` | `RelayClient` in Chromium contro il relay del dev server: riconnessione, coda offline, resume |
| `test:online` | due browser giocano una partita online completa: lobby, link d'invito, reload a metà, socket caduto, stato identico a fine match, rivincita, abbandono |

Gli script `fx:*` e `test:*` girano sul dev server (`--base http://127.0.0.1:5173`). Usano Playwright, che non è tra le dipendenze del progetto: installalo a parte (`npm i -g playwright && npx playwright install chromium`) e lancia gli script con `NODE_PATH=$(npm root -g)`.

## Struttura

```text
src/
  main.ts            boot, sipario di caricamento, loop di frame
  config/            categorie, sinergie, rarità, manifest SFX
  data/              roster.json (332 schede) + tipi e helper
  engine/            renderer WebGPU/WebGL2 e post, scena e tavolo, rig camera, lastre, audio
  vfx/               particelle, luci e shake; 12 archetipi; firme per personaggio (`vfx/signatures`); 43 cinematiche mythic
  game/              state machine, regole, sinergie, CPU, showdown, regia del match, lockstep online
  ui/                HUD editoriale, galleria e lobby online
  net/               protocollo online condiviso, RelayClient (browser), OnlineSession (stanza vista dal gioco)
  dev/fxLab.ts       laboratorio delle coreografie
public/assets/
  portraits/         332 ritratti WebP locali + SOURCES.md
  sfx/               45 effetti sonori reali + CREDITS.md
api/relay.ts         Vercel Function del relay WebSocket (+ tsconfig del lato Node)
server/relay/        relay: sessioni, validazione, store Redis / memoria, plugin Vite
docs/ONLINE.md       architettura online e deploy
scripts/             pipeline asset, audit, test headless e test del relay
```

## Asset e crediti

- **Effetti sonori**: 45 registrazioni reali in CC0, quasi tutte da Freesound più una da BigSoundBank. Autore e link di ogni file sono in [`public/assets/sfx/CREDITS.md`](public/assets/sfx/CREDITS.md). Nessun suono è sintetizzato.
- **Musica**: assente di proposito; verrà aggiunta dal creatore. L'audio ha solo il volume master degli SFX e il mute.
- **Ritratti**: immagini di personaggi protetti da copyright, © dei rispettivi titolari, prese da wiki pubbliche. La fonte di ogni ritratto è in [`public/assets/portraits/SOURCES.md`](public/assets/portraits/SOURCES.md). Questo è un progetto di fan, non commerciale: sostituisci i ritratti con immagini licenziate prima di qualsiasi distribuzione pubblica.
- **Font**: Syne, Oswald e JetBrains Mono, tutti con licenza SIL OFL, inclusi tramite `@fontsource`.
- **Tutto il resto è generato in-engine**: tavolo, lastre, luci, particelle e shader.

## Debug

Nella build sono esposti `window.__VA` (renderer, scena, VFX, factory, audio, director, HUD, `THREE`, `gsap`) e `window.__GAME`, che registra stato `ready`, fasi ed errori di console. I test headless li usano.
