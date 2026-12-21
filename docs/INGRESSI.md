# Ingressi delle carte

Per rivedere una carta, avvia `npm run dev` e aggiungi `?lab&id=the-boss&nomusic` all'indirizzo locale. La scena si ripete con gli effetti sonori. Premi **H** per nascondere i controlli ed **Esc** per provare il salto. Per la verifica finale usa anche l'Archivio e una pescata in partita. In queste due viste la scheda del personaggio e la targhetta del tavolo occupano parte dell'inquadratura.

## Dove intervenire

Cerca l'ID del personaggio in [entrances](../src/vfx/entrances) e [signatures/sets](../src/vfx/signatures/sets). La regia di [EntranceDirector](../src/vfx/EntranceDirector.ts) seleziona l'ingresso personale in modalità automatica. Le Mitiche hanno una regia separata.

| Intervento | File e coordinate |
| --- | --- |
| Movimento della carta, transizioni di camera, tempi dei suoni | [cult.ts](../src/vfx/entrances/cult.ts), [rare.ts](../src/vfx/entrances/rare.ts), [epic.ts](../src/vfx/entrances/epic.ts). In `take` i tempi sono in centesimi di secondo. La carta misura 100 × 160. L'origine è il centro della carta a riposo, con X verso destra, Y verso l'alto e Z verso l'osservatore. |
| Luce sullo sfondo di Cult e Rare | `gobo` nella coreografia. Il tracciato SVG chiuso ritaglia l'ombra, quello aperto disegna i riflessi. Lascia leggibile la sagoma ai lati della carta. |
| Riflesso sulla cornice | `rim` segue lo smusso mentre la carta ruota. Le posizioni crescono in senso orario. La sommità è 0, il lato destro 2, la base 4, il lato sinistro 6. Passare da 7 a 9 attraversa il bordo superiore. |
| Apertura delle Epiche | [epic/index.ts](../src/vfx/entrances/epic/index.ts) raccoglie i prologhi `act`. Usano le stesse unità di `take`. Il fondale combina `setting` con i profili in [scenery.ts](../src/vfx/entrances/epic/scenery.ts). |
| Oggetti e azione principale | [sets/index.ts](../src/vfx/signatures/sets/index.ts) raccoglie le firme. Qui GSAP usa **secondi**, le rotazioni di Three.js sono in **radianti** e una carta è larga **1**. |

## Sincronizzare un contatto

La sequenza personale parte dopo il preludio di 0,14 s. Il tempo `reveal` segna la comparsa della carta. Per Cult e Rare vale zero. Per le Epiche corrisponde alla durata del prologo. Il primo argomento di `take` indica quanto aspettare da `reveal` a `sig`, l'avvio dell'azione principale. [sequence](../src/vfx/entrances/epic/rig.ts) applica lo spostamento una volta sola.

- Per [Izuku Midoriya](../src/vfx/signatures/sets/lightning.ts), `take(51, …)` e il rilascio del dito a 0,28 s portano il colpo al centesimo 79. Il guanto fornisce la posizione dell'indice nel momento in cui partono le onde.
- Per [The Boss](../src/vfx/entrances/epic/shadows.ts), `act(104, …)` e `take(92, …)` portano la firma a 1,96 s. I nove colpi in [delta-stealth.ts](../src/vfx/signatures/sets/delta-stealth.ts) partono dalla volata ogni 45 ms. Solo il primo e l'ultimo hanno una coda lunga. In questo modo resta udibile anche il colpo che accompagna il petalo rosso.

Usa `foley` per un segnale a tempo fisso. Per un oggetto in movimento, richiama `propSound` nello stesso evento che genera il contatto. La posizione proiettata determina il bilanciamento stereo. Nei filmati gli arresti d'impatto possono spostare il fotogramma rispetto al tempo nominale della coreografia.

## Suono e fonti

Il banco degli ingressi contiene 121 WAV mono PCM16 a 44,1 kHz. [recordings.ts](../src/vfx/entrances/recordings.ts) li carica con le firme e li condivide tra le pescate. Le sorgenti sono locali. I suoni di scena si sommano agli [accenti di repertorio](../public/assets/sfx/CREDITS.md) già usati dal tavolo. La posizione degli oggetti e la traiettoria della carta determinano il panorama stereo.

| Raccolta e crediti | Esempi |
| --- | --- |
| [Azioni](../public/assets/entrances/action/credits.json) | Carte da gioco, serrature, scariche di bobina, molle riprese a contatto, tuoni e animali. La motosega di Denji e la moto di Ghost Rider hanno registrazioni distinte. |
| [Oggetti](../public/assets/entrances/objects/credits.json) | Carta, tessuti, arco, catene e lame. Il contatto tra due lame, il suono della spada percossa e lo sfregamento hanno tre attacchi diversi. |
| [Ambiente](../public/assets/entrances/elements/credits.json) | Passi, vento, ghiaccio, motori e acqua. |
| [Strumenti e voci](../public/assets/entrances/instrument/credits.json) | Pianoforte, arpa, carillon, campanella, chitarra acustica, flauto traverso e coro. |

Ogni voce dei crediti indica file, autore, sorgente, licenza CC0 e lavorazione. Più voci per lo stesso WAV indicano un montaggio di più sorgenti. Per aggiungere una registrazione, taglia il silenzio iniziale, sfuma i bordi e aggiungi le sue fonti al file `credits.json` del gruppo.

Per un gesto più pesante o più leggero, associa le riprese in `low` e `high`. Le riprese equivalenti in `variants` si alternano senza ripetizioni consecutive. La partitura controlla l'intonazione. Per una raffica imposta la durata massima in secondi come quarto argomento della funzione restituita da `propSound`. Lascia decadere l'ultimo colpo. Jeanne e Reaper usano questa tecnica.

Per gli effetti che devono scattare una volta sola usa `s.at`. La timeline della firma si registra con `preserveCues`. Se la carta avvia un rallentamento nello stesso fotogramma di un contatto, [VFXManager](../src/vfx/VFXManager.ts) lascia eseguire il gesto e il suono. Lascia anche terminare gli oggetti già al loro ultimo fotogramma. All Might e Bane sono esempi del primo caso, Zeus e Ultron del secondo.

## Verifiche

1. Esegui `npm run typecheck` e `npm run test:entrances`. Il secondo comando confronta registri e roster e controlla pose, tracciati delle luci, prologhi, formato e livelli dei WAV, duplicati e copertura dei crediti.
2. Con il server locale avviato e Playwright disponibile, riproduci una selezione. Cambia `--base` se la porta è diversa. Rimuovi `--only` per provare tutte le carte da Cult a Epica.

```sh
npm run fx:audit:roster -- .cache/ingressi --base http://127.0.0.1:5173 --only ellie-williams,izuku-midoriya,the-boss --channel chrome --workers 1 --audio --native-gl --phone --skip-at 0.16,0.72
```

3. Ripeti con `--gpu` al posto di `--native-gl` per WebGPU. Usa `--calm` per il movimento ridotto. `--shots 0.2,0.6,0.8` salva fotogrammi. Il file `roster-audit.json` riporta il renderer, il tipo di ingresso, i salti e gli errori. Con `--personal` il test controlla che ciascun evento programmato per gli oggetti venga eseguito una sola volta nella riproduzione completa. Il campo `propCues` ne riporta il numero. `--audio` include questa prova, verifica l'assegnazione delle voci con l'orologio della scena e segnala le voci ancora attive dopo il salto. Per valutare il volume e il timbro ascolta la scena nel gioco.
4. Per verificare gli impatti a velocità diverse ripeti il test con `--hz 30` e `--hz 120`. Il valore predefinito è 60. Il parametro cambia il passo della simulazione e lascia invariata la durata nominale. Per due colpi ravvicinati dello stesso campione usa il ritardo audio `delay` per il secondo, come per il morso di Jack Hanma. Così un singolo fotogramma può contenere due attacchi distinti. Per riprovare questi casi usa `--only jack-hanma,sub-zero,miyuki-shirogane,all-might,zeus-gow,ultron`.
5. Controlla che l'oggetto sia visibile durante il gesto, che il ritratto sia leggibile all'arrivo e che nessun materiale resti sul tavolo. Per i formati verticali, `s.fit` adatta distanze e dimensioni. Se un oggetto si dissolve prima degli altri, dagli materiali propri. Gli oggetti di [miniature](../src/vfx/signatures/sets/miniature.ts) condividono i materiali all'interno dello stesso modello.
