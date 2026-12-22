# VERSUS // ARCHIVE

Draft comparativo multiversale in 3D per 1–10 giocatori. Nella classica due avversari pescano a turno 14 personaggi da un archivio di 602 schede tra anime, videogiochi e fumetti, li piazzano nei 7 slot di categoria sul Monolith Table e poi li fanno scontrare lastra contro lastra.

Scegli **Online con amici** o **In locale**. I cinque cassetti del titolo mostrano le partite della famiglia selezionata. **Base e co-op** comprende Classica, Raid Boss, Sette su sette, Multiverse Survival e una scelta a sorpresa. **Versus** e **Party** raccolgono gli altri [formati](docs/MODALITA.md). **Contro la CPU** avvia direttamente la Classica.

Il [registro del bilanciamento](docs/ROSTER-BALANCE.md) raccoglie i sette voti, le motivazioni e le fonti per ogni personaggio, insieme ai risultati delle simulazioni.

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

## Come si gioca alla classica

1. **Modificatore di match**: all'inizio esce a sorte uno tra Standard, Overdrive Finale, Cult Chaos e Sinergia Doppia.
2. Nel **draft** si alternano 14 estrazioni. Ogni carta ha un ingresso personale sul piedistallo. Le 165 Cult si presentano con un gesto breve, le 206 Rare aggiungono una seconda azione e le 164 Epic si aprono con un prologo in 3D. Le 67 Mythic hanno una cinematica dedicata. Si può saltare l'ingresso con un clic o con Spazio. Il giocatore di turno sceglie uno slot libero consultando il fascicolo del personaggio.
   - **Reroll ×1**: scarta la lastra estratta e ne pesca un'altra.
   - **Sinergie**: due o più personaggi con un tag in comune sono collegati da filamenti luminosi e ricevono un bonus.
3. Nel **Final Swap** ciascun giocatore può scambiare due dei suoi slot una volta, oppure passare. Chi ha pescato per primo decide per ultimo e vede la mossa avversaria. Le statistiche restano nascoste fino allo scontro.
4. **Showdown**: le categorie PWR, SPD, HAX, DUR, BIQ, SKL e CAP si giocano una per volta. Vince chi conquista più categorie. In caso di parità si va al **Sudden Death** tra i due Capitani. A fine partita vengono assegnati i badge MVP e Clutch Pick.

### Comandi

| azione | mouse / touch | tastiera |
|---|---|---|
| piazza la lastra | clic sullo slot 3D o sulla colonna del dossier | `1`–`7` |
| reroll | pulsante REROLL | `R` |
| salta l'entrata o la cinematica | clic | `Spazio` / `Invio` |
| final swap: scegli / conferma / passa | clic su due slot, poi i pulsanti | `1`–`7`, `Invio`, `P` |
| impostazioni | ingranaggio in alto a destra o menu di pausa | `Tab` sposta il cursore, le frecce cambiano scheda o valore, `Esc` chiude il pannello |
| audio generale, effetti e musica | Impostazioni → Audio | `M` silenzia o riattiva tutto |
| menu (pausa + abbandona) / chiudi galleria | — | `Esc` |

### Impostazioni

L’ingranaggio apre le impostazioni anche durante un duello e mette in pausa la partita. Se entri dal menu di pausa, torni allo stesso menu quando chiudi il pannello. Il browser salva le modifiche sul dispositivo. **Ripristina** e poi **Conferma** riportano ai valori iniziali la sola scheda aperta.

- **Grafica** mostra risoluzione della scena e FPS misurati. Auto regola la qualità in base alla fluidità. Bassa, Media e Alta mantengono il livello scelto. Ultra aggiunge riflessi e occlusione ambientale e può adattare la risoluzione. La scala di rendering (60–100%) e la densità delle particelle (25–100%) sono relative al profilo. Puoi regolare separatamente le ombre e il limite FPS, che parte da 60 su telefono e tablet. La sfocatura di movimento è disponibile con antialiasing temporale. Lo schermo intero dipende dal browser.
- **Audio** regola separatamente volume generale, effetti e musica. Puoi provare un effetto e nascondere il titolo del brano.
- **Accessibilità** regola le scosse della camera e i lampi a schermo intero. Puoi ridurre il movimento e aumentare il contrasto dell’interfaccia. Le preferenze di accessibilità già attive sul dispositivo restano valide.

### Parametri URL

| parametro | effetto |
|---|---|
| `?webgl` | forza il backend WebGL2 |
| `?q=low`, `medium`, `high`, `ultra` | imposta il profilo grafico all’avvio senza sovrascrivere quello salvato |
| `?autoplay&speed=4&skip&seed=7` | partita dimostrativa CPU vs CPU (velocità 0.25–8, salto delle entrate, mazzo riproducibile) |
| `?seed=1234` | mazzo riproducibile |
| `?flow=0` | disattiva il campo locale di velocità e calore su WebGPU desktop mantenendo la simulazione delle particelle |
| `?lab` | Nel laboratorio `&id=barbanera` ripete l'ingresso di Barbanera. Usa `&arch=<archetipo>` per il movimento di base, `&cine=<cinematica>` per una cinematica, `&clean` per nascondere i comandi, `&nomusic` per isolare gli effetti sonori o `&step` per la cattura fotogramma per fotogramma |

L'**Archive Gallery**, dal menu del titolo, permette di sfogliare tutto il roster e riprodurre l'entrata di ogni personaggio sul tavolo.

Le 165 Cult, 206 Rare e 164 Epiche hanno ciascuna una coreografia in [entrances](src/vfx/entrances) e una mossa caratteristica in [signatures](src/vfx/signatures/sets). Le prime due rarità proiettano una sagoma di luce sullo sfondo. Le Epiche aprono con un oggetto animato in 3D e uno scenario a più piani. Le Mitiche seguono la propria regia separata.

La [guida agli ingressi](docs/INGRESSI.md) spiega come sincronizzare un gesto, un oggetto e il suo suono, con esempi di Izuku Midoriya e The Boss e i comandi per provarli su entrambi i renderer.

Per ritoccare una carta, cerca il suo ID in `cult.ts`, `rare.ts` o `epic.ts`. I tempi nella coreografia sono in centesimi di secondo. `reveal` segna la comparsa della lastra e `sig` l'inizio della mossa caratteristica. Il prologo di un'Epica sposta entrambi i punti di sincronizzazione. Sagome e sorgenti luminose si disegnano in [scenery.ts](src/vfx/entrances/epic/scenery.ts) e [stage.ts](src/vfx/entrances/stage.ts). Per rivedere il risultato usa per esempio `?lab&id=ellie-williams&nomusic`, `?lab&id=giyu-tomioka&nomusic` o `?lab&id=barbanera&nomusic`.

Il primo tocco, clic o comando da tastiera attiva l'audio. Effetti e musica hanno interruttori e volumi indipendenti, salvati nel browser. Il silenzio generale resta attivo mentre regoli effetti e musica. Riattivando un canale portato a zero, il volume riparte dal 50%.

Per verificare la simulazione su Chrome desktop con WebGPU e Playwright, esegui `npm run build` e poi `node scripts/test-duel-air.cjs`. Il test usa il laboratorio in Ultra e legge i risultati dalla GPU solo durante la verifica.

## Online a distanza (beta)

Apri **Online con amici**, scegli le regole, indica il numero di posti e premi **Crea stanza**. Manda agli amici il codice di cinque caratteri o il link `?room=ABCDE`. Chi entra con il codice trova già la partita giusta. Se la connessione cade, la stessa scheda riprende il posto e le mosse già confermate.

Dal verdetto, votate **Rivincita** per rigiocare o **Cambia modalità** per conservare la stanza e scegliere un’altra partita. Serve l’accordo di tutti. Chi ha creato la stanza sceglie tra le modalità compatibili con il gruppo. Gli altri vedono in diretta il cassetto e le regole selezionate.

Il relay WebSocket (`api/relay.ts`) usa Redis per lo stato condiviso. I browser ricostruiscono la stessa partita dal seed e dal registro di mosse. In `npm run dev` e `npm run preview` il relay è già attivo con uno store in memoria, quindi si può giocare anche tra dispositivi della stessa rete. Client e relay devono usare il protocollo 4.

Architettura, protocollo, modello dati Redis, costi e passi di deploy sono in [`docs/ONLINE.md`](docs/ONLINE.md).

## Script

| script | cosa fa |
|---|---|
| `test:modes` / `sim:modes` | verifica delle regole dei nuovi tavoli e simulazione del bilanciamento |
| `test:modes:online` | tutte le modalità alla capienza massima, cambio di regole, riconnessione e rivincita |
| `test:modes:ui` / `test:modes:3d` | Chrome PC WebGPU e Playwright. Aggiungi `-- --rooms` per l’online, `-- --series --formats market,pairs` per cambiare gioco nella stessa stanza |
| `typecheck` | `tsc --noEmit` (strict) del client e del lato Node (`api/tsconfig.json`) |
| `validate:roster` | schema, bilanciamento e tag di `src/data/roster.json` |
| `audit` | verifica che ritratti e SFX siano locali al 100% e decodificabili. Controlla anche che ogni chiave SFX usata nel codice esista nel manifest, che ogni clip abbia i crediti e che ogni ritratto abbia la sua fonte |
| `fetch:portraits` / `fetch:sfx` | scaricano e validano gli asset dalle fonti già scoperte con Firecrawl (`scripts/*-sources.json`). Con `FIRECRAWL_API_KEY` impostata, `fetch:portraits` risolve anche le voci che hanno solo la pagina wiki. I ritratti che il gioco usa li fa lo studio (`scripts/portraits/README.md`) |
| `fx:snap` / `fx:audit` | cattura headless e audit di contratto delle entrate, dal FX Lab |
| `test:entrances` | controlla copertura, sequenze di movimento e suono, inquadrature, prologhi, firme, maschere di luce, fondali, registrazioni e crediti senza avviare il browser |
| `fx:audit:roster` | verifica il ripristino del tavolo a fine ingresso e dopo il salto. `--personal` prova le 535 carte da Cult a Epica e controlla ogni evento degli oggetti. `--audio` verifica anche le voci e `--hz 30` cambia il passo della simulazione. `--skip-at 0.16,0.72` prova due interruzioni, `--shots 0.2,0.6` salva due fotogrammi. Sono disponibili anche `--phone`, `--calm`, `--gpu` per WebGPU e `--native-gl` per WebGL2 col driver del browser |
| `test:flow` / `test:quit` | test end-to-end headless della partita completa e dell'abbandono durante lo showdown |
| `test:audio` | verifica nel browser la decodifica dei campioni, il mixer, la pausa, le transizioni e i temi locali con le anteprime esterne bloccate. Usa il dev server e accetta `--base` |
| `test:settings` | verifica il pannello su desktop e telefono, la tastiera, il salvataggio e il ripristino per scheda. Usa il dev server e accetta `--base` |
| `test:perf` | misura FPS, tempi dei fotogrammi, memoria del renderer e chiamate di disegno per fase sulla build locale |
| `test:pacing` | verifica i limiti FPS, le frequenze frazionarie del monitor e il recupero della risoluzione adattiva con un orologio simulato |
| `test:portraits` | controlla su WebGPU il caricamento dei ritratti, la condivisione delle texture e il rilascio dopo l’ultima carta |
| `test:relay` / `test:relay:redis` | test di protocollo del relay online: store in memoria, oppure `redis-server` locale con due istanze relay |
| `test:relay:client` | `RelayClient` in Chromium contro il relay del dev server: riconnessione, coda offline, resume |
| `test:online` | due browser giocano una partita online completa: lobby, link d'invito, reload a metà, socket caduto, stato identico a fine match, rivincita, abbandono |

Gli script browser usano Playwright, installato a parte (`npm i -g playwright && npx playwright install chromium`). In Bash si lanciano con `NODE_PATH=$(npm root -g)`, in PowerShell si imposta prima `$env:NODE_PATH = npm root -g`. Gli script `fx:*` e i test di flusso usano il dev server (`--base http://127.0.0.1:5173`).

### Confrontare le prestazioni

Dopo `npm run build`, `npm run test:perf` serve `dist` in locale, apre Chrome headless e gioca una partita con seed 7. Per confrontare due build su PC con WebGPU puoi usare questi comandi.

```sh
npm run test:perf -- --webgpu --profile ultra --size 1920x1080 --speed 1 --system --heap --queue --shaders --json ultra.json
npm run test:perf -- --webgpu --profile high --size 1920x1080 --short --cycle
```

Con `--webgpu` il test fallisce se il browser usa un altro backend. `--profile` accetta `ultra`, `high`, `medium`, `low` e `auto`. `--ultra` resta un alias. Per misurare Ultra con la stessa risoluzione adattiva delle impostazioni aggiungi `--stored`. Di norma il test blocca la scala di Ultra. `--fps 0` lascia la frequenza libera. I limiti sono 30, 60, 90 e 120. Puoi anche impostare `--scale 60` fino a `100` a passi di 5, `--shadows auto|low|medium|high`, `--no-blur` per disattivare la sfocatura di movimento e `--aa traa|msaa`.

Usa `--dist` per scegliere la build e `--seed` per ripetere una partita. `--short` si ferma dopo la prima ispezione. `--speed 2` accelera la partita, mantenendo le soste sulla prima e sulla dodicesima carta a velocità normale. Sono disponibili anche `--channel chromium`, `--webgl` e `--mobile` (emulazione).

Confronta esecuzioni sullo stesso PC con uguali backend, dimensioni del canvas, seed e velocità. `game` riunisce le fasi della partita. `all` include anche il titolo, l’archivio e gli eventuali cambi di profilo. Gli intervalli sono misurati tra gli inizi di due fotogrammi consecutivi. `cpuMs` copre l’aggiornamento e l’invio dei comandi di disegno, escluso il completamento asincrono sulla GPU.

- `p95ms`, `p99ms` e `p999ms` riportano rispettivamente i percentili 95, 99 e 99,9. `over33ms` conta gli intervalli più lunghi di un trentesimo di secondo.
- `low1` e `low01` riportano 1.000 diviso la durata media in millisecondi dell’1% e dello 0,1% dei fotogrammi più lenti. Il campione viene arrotondato per eccesso. Servono almeno 100 e 1.000 intervalli rispettivamente, altrimenti il valore è nullo.
- `peakMiB` indica il picco di risorse conteggiate da Three.js durante i fotogrammi misurati. La VRAM totale del processo può essere superiore. `--heap` campiona una volta al secondo la memoria JavaScript esposta da Chrome. `--system` registra ogni mezzo secondo l’uso della CPU e la RAM libera dell’intero PC. `--json` salva anche i singoli intervalli, il profilo e la scala della scena.

Con `--short --switch` il test passa da High a Ultra e torna a High dopo la prima ispezione. `--cycle` prova tutti i profili e ripristina quello iniziale. `syncMs` misura il lavoro iniziale che blocca la pagina, `elapsedMs` arriva al cambio di modalità e `firstFrameMs` include il primo rendering con la nuova modalità, senza attendere la presentazione a schermo. Le righe come `toUltra` e `toHigh` includono i primi 1,8 secondi di rendering dopo ciascun cambio.

Su WebGPU, `npm run test:perf -- --ultra --shaders` conta per fase le richieste di creazione delle pipeline di rendering e di calcolo. Controlla in particolare `syncRender` durante gli ingressi (`start` e `picks`). Una richiesta sincrona può riusare codice già compilato dal driver. Confronta anche i tempi dei fotogrammi a parità di dispositivo e impostazioni.

Per ripetere soltanto l'avvio della partita e i primi sette ingressi usa `npm run test:perf -- --ultra --transitions --speed 2 --queue --shaders`. Le colonne `over100ms` e `over250ms` contano le pause più lunghe. Su WebGPU `--queue` campiona ogni sei fotogrammi il ritardo fino alla notifica di completamento dei comandi inviati. Le colonne `queue95ms` e `queueMaxMs` includono anche l'attesa del thread JavaScript. La misura avviene in modo asincrono.

Con `--transitions --repeat` la partita riparte con lo stesso seed nella stessa scheda. Confronta `start`, `keys` e `picks` con `restart`, `rekeys` e `repicks` per distinguere le pause al primo utilizzo da quelle ricorrenti. La riga `keys` misura i primi 1,9 secondi dopo la comparsa dei comandi di scelta.

Su PC WebGPU ripeti `--transitions --repeat` con `--no-print-warm` per isolare il costo della prima composizione del menu, dei tasti e delle miniature. Confronta anche `bootMs` e alterna l’ordine delle prove. Il campione viene rimosso prima di mostrare il titolo. La preparazione è attiva anche in Low su PC WebGPU e viene saltata con movimento ridotto.

## Struttura

```text
src/
  main.ts            boot, sipario di caricamento, loop di frame
  config/            categorie, sinergie, rarità, manifest SFX
  data/              roster.json (602 schede) + tipi e helper
  engine/            renderer WebGPU/WebGL2 e post, scena e tavolo, rig camera, lastre, audio
  vfx/               particelle, luci, 12 archetipi di riserva e cinematiche mythic
    entrances/       movimenti di carta e camera, scenari, effetti e suoni personali
      foley.ts       suoni degli oggetti, dal fruscio della carta agli zoccoli
      instruments.ts pianoforte, arpa, carillon, campanella, chitarra e flauto
      recordings.ts  campioni locali, varianti e livelli del mix
      epic/          prologhi 3D, meccanismi articolati e tessuti
    signatures/      oggetti di scena ed effetti che accompagnano la carta
  game/              state machine, regole, sinergie, CPU, showdown, regia del match, lockstep online
  ui/                HUD editoriale, galleria e lobby online
  net/               protocollo online condiviso, RelayClient (browser), OnlineSession (stanza vista dal gioco)
  dev/fxLab.ts       laboratorio delle coreografie
public/assets/
  portraits/         602 ritratti WebP locali + SOURCES.md
  sfx/               75 file audio, comprese le varianti + CREDITS.md
  cinematics/        registrazioni dedicate alle sequenze
  music/             sottofondi delle fasi e finale
  themes/            temi locali e personalizzati
api/relay.ts         Vercel Function del relay WebSocket (+ tsconfig del lato Node)
server/relay/        relay: sessioni, validazione, store Redis / memoria, plugin Vite
docs/ONLINE.md       architettura online e deploy
scripts/             pipeline asset, audit, test headless e test del relay
```

## Asset e crediti

- Le 535 entrate personali usano [121 campioni CC0 e i relativi crediti](docs/INGRESSI.md#suono-e-fonti). I WAV sono in `public/assets/entrances`.
- Gli [effetti sonori](public/assets/sfx/CREDITS.md) usano campioni di Mixkit, Freesound, Kenney e altre raccolte. Le [sette registrazioni di Tra due mondi](public/assets/cinematics/golden-void/CREDITS.md) si caricano solo per la sequenza dedicata.
- La [musica locale](public/assets/music/CREDITS.md) comprende cinque tracce per le fasi di gioco e quattordici temi di riserva. Per ogni personaggio il gioco cerca prima un brano personalizzato, poi l'anteprima iTunes indicata in `src/data/themes.json`. Se manca o tarda ad arrivare, usa il tema locale associato.
- **Ritratti**: immagini di personaggi protetti da copyright, © dei rispettivi titolari, prese da wiki pubbliche. La fonte di ogni ritratto è in [`public/assets/portraits/SOURCES.md`](public/assets/portraits/SOURCES.md). Questo è un progetto di fan, non commerciale: sostituisci i ritratti con immagini licenziate prima di qualsiasi distribuzione pubblica.
- **Font**: Syne, Oswald e JetBrains Mono, tutti con licenza SIL OFL, inclusi tramite `@fontsource`.
- **Tutto il resto è generato in-engine**: tavolo, lastre, luci, particelle e shader.

## Debug

Nella build sono esposti `window.__VA` (renderer, scena, VFX, factory, audio, director, HUD, `THREE`, `gsap`) e `window.__GAME`, che registra stato `ready`, fasi ed errori di console. I test headless li usano.
