# Caveau 07 · Atelier

![Consolle allestita per la prima scelta, pulsantiera aperta e tabellone in posizione](renders/atelier-postazione.webp)

Nel menu di **VERSUS ARCHIVE** scegli **Esplora il caveau**. Per vedere come funziona il tavolo, apri l’indice con **I**, seleziona **20 · Postazione** e premi **Aziona**. Le ante si richiudono e si riaprono. La pulsantiera scorre verso di te, il tasto **Abilità** si abbassa e il turno passa da P1 a P2. In partita il movimento segue le scelte dei giocatori.

Le riprese di questa pagina provengono dal motore di gioco con il profilo Ultra. Per confrontare la lavorazione vedi anche la [prima edizione del tavolo](CAVEAU_07.md).

## Comandi della visita

| Azione | Come si usa |
| --- | --- |
| Visita guidata | **G** percorre le 24 inquadrature in un minuto. **Esplora qui** o **Esc** lascia la camera sul soggetto corrente. |
| Muoversi nella sala | **I** apre l’indice. Le frecce destra e sinistra cambiano vista. Nella **02 · Consolle a 360°** si può girare intorno a tutto il tavolo. |
| Cambiare angolo | Trascina o usa **Maiusc** con le frecce. Con due dita, la rotellina, **+** o **−** regoli lo zoom. **0** ripristina la ripresa. |
| Provare i meccanismi | **Aziona** o la barra spaziatrice con la scena attiva. **Ferma** riporta gli strumenti allo stato iniziale. |
| Osservare senza comandi | **H** nasconde o mostra i controlli. Su uno schermo tattile, tocca la scena per richiamarli. |
| Uscire | **Menu** o **Esc** dalla vista libera. |

Con il movimento ridotto la visita resta manuale e la dimostrazione è statica. I valori mostrati sono esempi isolati dalla partita. Sul telefono si possono osservare le parti in 3D anche quando la modalità di gioco usa i comandi tattili in sovrimpressione.

## Dal piano agli strumenti

| 04 · Intarsi | 06 · Diaframma |
| --- | --- |
| ![Sede numero sei della plancia vermiglia, con rosetta, contatti e piste](renders/atelier-intarsio.webp) | ![Otto lamelle in acciaio brunito e obiettivo sotto il disco](renders/atelier-diaframma.webp) |
| Dietro il vetro si distinguono due piani di piste, i terminali e sette [rosette incise](../../src/engine/intaglio.ts), una per categoria. I LED sul bordo rispondono alla scelta della sede. | Il disco ha 144 divisioni, una corona dentata e indici fissi. Le [otto lamelle](../../src/engine/Iris.ts) ruotano sovrapponendosi. Dietro di loro la luce attraversa un’ottica simulata a più profondità. |

| 09 · Targa in ottone | 13 · Contatori |
| --- | --- |
| ![Cartiglio avorio sul secondo lato della targa, con le viti nel vano](renders/atelier-cartiglio.webp) | ![Coppia di lancette sul lato di servizio](renders/atelier-lancette.webp) |
| L’apertura nel piano permette alla [targa](../../src/engine/NameDrum.ts) di ruotare sui perni. Nella posizione di taglio si possono vedere due viti a elica opposta. Sulla faccia smaltata si legge il nome della carta in gioco. | Sul [pannello posteriore](../../src/engine/ServicePanel.ts) si vedono P2 a sinistra e P1 a destra. Le lancette seguono il punteggio. Il [tamburo dei posti](../../src/engine/VacancyRegister.ts) sulla plancia segue invece l’occupazione delle sette sedi. |

| 10 · Segnapunti | 11 · Il telaio |
| --- | --- |
| ![Il vano della pulsantiera chiuso sotto il segnapunti a due colori](renders/atelier-cassetto.webp) | ![Lato corto con impugnatura zigrinata, griglia e alette del basamento](renders/atelier-telaio.webp) |
| Dietro la fascia luminosa c’è una tasca per le due ante. Quando si alzano, il [carrello](../../src/ui/instruments/drawerSlide.ts) avanza su guide telescopiche. I tasti restano premuti finché passano sotto il bordo. Poi il vassoio si inclina verso il giocatore. | Sui lati il [telaio](../../src/engine/tableWorks.ts) porta due impugnature incassate. Le nervature riprendono il ritmo delle griglie dei pilastri. Il filetto rosso sul fianco diventa blu sul lato opposto. |

| 21 · Pulsantiera | 23 · Contatti |
| --- | --- |
| ![Tasto Abilità sollevato sopra la spia rossa](renders/atelier-pulsantiera.webp) | ![Presa, feritoie e targa sul retro del tabellone](renders/atelier-contatti.webp) |
| Il [cappuccio in smalto](../../src/ui/instruments/keycaps.ts) si solleva al passaggio del puntatore. Il filetto e il numero lo seguono durante la corsa. Il corpo in vetro della spia rimane nel suo pozzetto. | Tre [cerniere zigrinate](../../src/ui/instruments/boardMount.ts) collegano il tabellone a un albero fissato alla consolle. Le lampade anteriori e gli anelli delle due prese a cinque contatti rispondono allo stesso cambio di turno. |

## Dall’ingresso alla serratura

![La sala in asse con il proiettore, le due ali dello schedario e la consolle](renders/atelier-sala.webp)

Le ante del [montacarichi](../../src/engine/vestibule.ts) scorrono nelle pareti laterali e scoprono la cabina. I riflessi sul pavimento seguono l’apertura. Le [quattordici campate](../../src/engine/sideBays.ts) hanno un numero proprio. Ai piedi dei pilastri, la luce radente riprende la scansione delle sei [griglie in bronzo](../../src/engine/aisleLamps.ts). In alto, il [proiettore](../../src/engine/projector.ts) si orienta su due assi e dirige la luce verso il tavolo.

| 14 · Serratura | 15 · Schedario |
| --- | --- |
| ![Sei chiavistelli disposti attorno alla giunzione del portale](renders/atelier-serratura.webp) | ![Frontalino B02·10 estratto e divisori delle sette categorie](renders/atelier-schedario.webp) |
| I sei [chiavistelli](../../src/engine/VaultLock.ts) arretrano lungo i raggi del portale. La giunzione delle due ante prosegue attraverso tutti gli anelli. Le ante del portale rimangono chiuse. | I [640 cassetti](../../src/engine/archive.ts) hanno indirizzi distinti. Si può azionare l’esemplare [B02·10](../../src/engine/archiveCase.ts). Il frontalino, l’etichetta e la maniglia escono dalla fila insieme al vassoio e alle sette linguette. |

## Sulla pulsantiera

Per distinguere un tasto attivo da uno già assegnato, guarda insieme il colore della ceramica e la spia. Il testo passa dall’inchiostro scuro al bianco in base alla luminosità dello smalto. I sette tasti condividono la geometria, ma ciascuno ha una corsa e una luce proprie. Segui il cambio di turno dalle spie sulla plancia fino alla [stampigliatura sul vetro del tabellone](../../src/ui/instruments/boardInk.ts).

Durante la partita su telefono le stesse scelte si trovano nella fascia tattile in basso. Nelle finestre orizzontali più strette il nome sale accanto alla richiesta di scelta, lasciando ai sette tasti e al comando di cambio tutta la larghezza utile. In fase di scambio la coppia di numeri indica l’ordine di selezione. La camera tiene conto dello spazio occupato dalla fascia.

## Galleria e film

Estrai la cartella **Caveau-07-Atelier** e apri **Atelier.html** nel browser. L’album funziona offline. Tieni **Atelier.mp4** e le sottocartelle accanto alla pagina per vedere il film e scaricare i singoli file.

- **Confronta** o **C** sovrappone le due versioni. Trascina il divisore. **Prima** mostra l’edizione precedente di Caveau 07 dalla stessa posizione. **Ora** mostra Atelier. Lo stato di luci e meccanismi può cambiare.
- **I** apre l’indice delle 24 tavole. **Z** ingrandisce il particolare e **F** allarga la vista. Le riprese in **Ultra** sono PNG da 2560 × 1440 pixel.
- In **Studi**, alterna **ImageGen** e **Nel gioco** per confrontare uno studio con il dettaglio realizzato. I 17 [studi visivi](references/) e il materiale sono accompagnati dai [prompt integrali](references/atelier-imagegen.json). I percorsi di partenza nel file JSON indicano catture di lavoro locali.
- La mappa in scala di grigi [tempered_steel.webp](../../public/assets/textures/table/tempered_steel.webp) controlla le variazioni di riflessione e di rugosità dell’acciaio. Il motore la legge in spazio lineare e la ripete a specchio. Le architetture e i meccanismi visibili sono geometrie della scena.
- **Film** apre il percorso in 24 capitoli. La [regia](../../src/game/VaultSequence.ts) è la stessa della visita. I 3.600 fotogrammi a 1920 × 1080 sono stati renderizzati a tempo controllato, con i comandi nascosti. Il film è a 60 fotogrammi al secondo. La fluidità della partita dipende dal dispositivo.
- La [visita nel gioco](../../src/game/VaultFoley.ts) usa i suoni locali. Per il film ho montato i 68 interventi sonori sullo stesso tracciato e aggiunto un fondo sintetizzato. Si possono attivare i sottotitoli italiani dei suoni.

## Ripetere i controlli

Dopo la build, con Playwright e Chrome disponibili, esegui le tre prove dalla radice del progetto.

```sh
npm run build
node scripts/test-table.cjs --guide --swap
node scripts/test-table.cjs --guide --ultra
node scripts/test-table.cjs --guide --mobile --webgl --swap
```

La [prova](../../scripts/test-table.cjs) percorre la visita, aziona gli strumenti, controlla il ritorno al menu e verifica la posizione delle 14 sedi durante la scelta. Su desktop controlla anche la corrispondenza tra i bersagli cliccabili e i tasti fisici. Con `--swap` il test riempie le due plance, scambia due carte e verifica che **Salta** rimanga utilizzabile al turno successivo anche quando lo scambio dei tasti su telefono dura 1,8 secondi. Il profilo mobile simula le dimensioni, la rotazione e i comandi tattili in Chromium. Per misurare la fluidità su un telefono specifico occorre provarla su quel dispositivo.
