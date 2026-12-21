# Sentry · Tra due mondi

**La forza di un milione di soli**

La scena usa l’entrata mitica `golden-void`. Dura 38,46 secondi sulla timeline. Con i 450 ms di preludio la durata dichiarata è 38,91 secondi. Il rallentamento e le sospensioni al contatto e all’arrivo della carta portano la visione a circa 40 secondi. Il laboratorio lascia finire gli effetti residui prima della replica.

## Regia

Le battute e la coreografia sono originali. Sentry rimane nella città. I due orizzonti si incontrano solo nelle riprese orbitali, dove si vedono l’energia e la risposta delle atmosfere. Il controcampo raccorda queste due scale con il riflesso del secondo mondo nell’occhio.

I tempi partono dal primo fotogramma orbitale e seguono [la timeline di regia](../../src/vfx/cinematics/incursion/blocking.ts).

| Secondi | Inquadratura | Azione |
| --- | --- | --- |
| 0–3,70 | Orbita | La rotazione scopre coste illuminate e una tempesta. Il Void domanda «Quale dei due salverai?». |
| 3,70–6,24 | Primo piano | Sentry inspira, riapre gli occhi e solleva il viso. L’ombra delle ciocche attraversa la fronte. |
| 6,24–8,00 | Mano destra | Le dita si chiudono dal mignolo all’indice. Il pollice si appoggia per ultimo. |
| 8,00–10,58 | Camera a pelo d’acqua | L’ombra si stacca dalle suole, l’acqua sale in due corone e il bordo del mantello prende vento. |
| 10,58–13,96 | Controcampo | La destra raggiunge l’orizzonte. La raffica si propaga dalla nuca all’orlo del mantello. |
| 13,96–15,77 | Macrofotografia dell’occhio | Il secondo mondo si riflette sulla cornea. La pupilla si stringe e il paesaggio sonoro si riduce a due battiti. |
| 15,77–18,38 | Ritorno al volto | Sentry risponde «Tutti e due». La luce attraversa le iridi. |
| 18,38–21,16 | Carrello indietro | La camera scopre le gambe, la strada e il semaforo. La seconda mano comincia a salire. |
| 21,16–24,00 | Contatto | Il corpo si tende. A 22,76 s le scariche si agganciano alle dita. Il peso ricade prima sulle spalle, poi sulle gambe. |
| 24,00–25,63 | Stretta | Il campo si allarga sulla fessura luminosa fra le atmosfere. |
| 25,63–27,10 | Palmo in primo piano | Due impulsi fanno tremare il polso. Il bagliore illumina la pelle del viso e il bracciale. |
| 27,10–28,56 | Cedimento | La camera oltrepassa la mano. Le palpebre si stringono, i denti si serrano e il mento scende. |
| 28,56–31,02 | Spinta dal basso | Il busto riparte, il mantello si apre e i due archi si congiungono sopra la testa. |
| 31,02–35,55 | Separazione | La luce attraversa le nubi e si allarga sugli oceani. I due orizzonti si allontanano. |
| 35,55–38,46 | Ritorno al piedistallo | Il sole fra gli orizzonti diventa un’eclissi dietro la carta. A 36,30 s compaiono il titolo e l’onda sul tavolo. |

Nell’Archivio, in partita e nel laboratorio il titolo occupa la fascia nera superiore. Il [titolo condiviso](../../src/ui/hud/letterboxTitle.ts) usa una spaziatura fissa fra i caratteri per evitare di ricalcolare la larghezza della scritta durante l’arrivo della carta. Il salto e il ritorno al tavolo lo rimuovono insieme alla scena.

## Modello, fisica e luce

[La scena](../../src/vfx/cinematics/golden-void.ts) usa le mesh di Three.js, lo scheletro del busto e del collo, la cinematica inversa delle braccia e l’articolazione delle dita. Le maniche si deformano alla flessione del gomito. I polpastrelli trascinano i filamenti e la luce dei palmi si riflette sul viso e sui polsini.

### Testa e sguardo

Le proiezioni del viso si incontrano sulle tempie e sotto la mandibola. Le otto forme del [cranio](../../src/vfx/cinematics/incursion/cranium.ts) agiscono su fronte, palpebre, guance, labbra e mento. I pori, le sopracciglia e la barba seguono la pelle. Le orecchie si raccordano alla superficie delle tempie. La luce radente attraversa le gocce di sudore, con un rivolo che scende sulla guancia.

[Lo sguardo](../../src/vfx/cinematics/incursion/gaze.ts) anticipa il mento. Nel primo piano la cornea riflette il cielo, la rima palpebrale trattiene un velo d’acqua e le ciglia ruotano con la palpebra. Per il dettaglio estremo la regia passa a un secondo occhio, costruito alla scala della macrofotografia.

Le due battute appaiono come sottotitoli. [La risposta](../../src/vfx/cinematics/incursion/diction.ts) scandisce le consonanti con la punta della lingua e arrotonda le labbra sulle due «u». I bordi delle labbra continuano all’interno, dove si vedono la mucosa e le corone dentali. Le due arcate hanno otto denti ciascuna. L’arcata superiore resta fissa, quella inferiore segue il mento.

Il [raccordo fra mandibola e collo](../../src/vfx/cinematics/incursion/neck.ts) usa una mappa di 144 × 144 campioni calcolata dalla geometria della testa in quattro pose. Il materiale interpola la superficie inferiore del mento secondo l’apertura della bocca, il serraggio e lo sforzo. L’ombra sulla gola segue sia la mandibola sia la scollatura.

### Capelli e mantello

Le radici delle ciocche partono dall’interno della [superficie del cranio](../../src/vfx/cinematics/incursion/scalp.ts). Le fibre più corte disegnano l’attaccatura e la nuca. La chioma proietta sia un’ombra larga sia ombre sottili sulla fronte. Per illuminare le ciocche in controluce, [il calcolo delle ombre](../../src/vfx/cinematics/incursion/groom.ts) accumula la densità delle guide lungo i raggi del sole in una texture 3D. La preparazione riempie la mappa delle guide e il volume delle ombre nella posa di riposo. Il primo fotogramma visibile riparte dalla simulazione in corso.

La [simulazione del mantello](../../src/vfx/cinematics/incursion/drape.ts) vincola lunghezza, taglio e flessione. Le pieghe reagiscono al contatto con le braccia, il dorso, la strada e le altre pieghe. Il bordo cucito al collo segue il busto. La raffica si propaga lungo il tessuto fino all’orlo. Su desktop, il [mantello](../../src/vfx/cinematics/incursion/cape.ts) interpola la griglia fisica di 32 × 26 celle su una superficie di 129 × 105 vertici. Una cordonatura a otto lati segue i tre bordi liberi. Su telefono la griglia fisica ha 24 × 20 celle e il bordo si legge nella trama.

La costruzione della chioma e [la simulazione del movimento](../../src/vfx/cinematics/incursion/motion.ts) possono usare due Web Worker distinti. I capelli avanzano a 90 Hz, il mantello a 120 Hz, anche durante gli inserti. Il renderer interpola le pose. Durante una ripresa continua, se il worker si interrompe, il calcolo locale riparte dall’ultima posa disponibile conservando la velocità. Un salto lungo nella timeline reinizializza la simulazione.

### Mani e scariche

Per la stretta, [le dita](../../src/vfx/cinematics/incursion/hand.ts) si piegano in successione. Le articolazioni proiettano sulla stoffa un’ombra che si allarga con la distanza. Le cuciture seguono la curvatura del polsino. Su desktop, [gocce e peluria](../../src/vfx/cinematics/incursion/handRain.ts) condividono i pesi delle ossa e la deformazione della pelle.

Quando la mano si riapre, [le scariche](../../src/vfx/cinematics/incursion/flux.ts) partono dal palmo. Altri archi attraversano i tre spazi tra indice e mignolo. Ogni biforcazione segue un punto dello stesso filamento. Lo stesso impulso illumina la pelle fra le dita. Nella spinta, la quota della volta e la posizione dei due polsi guidano i riflessi su fronte, capelli, tessuto e fibbie. Nelle inquadrature più larghe, lo shader calcola la luce di ogni scarica sulla larghezza di un pixel. Così i filamenti sottili restano leggibili anche in verticale.

### Luce e movimento

Quando l’antialiasing temporale è attivo, capelli, tessuto e forme animate conservano la posa precedente. [Il calcolo delle velocità](../../src/vfx/cinematics/incursion/poseHistory.ts) tiene conto della deformazione della mesh prima del movimento delle ossa. Nei primi piani il [filtro di profondità](../../src/engine/Temporal.ts) limita la sfocatura sul lato in primo piano dei bordi sottili. La scena ripristina l’impostazione iniziale anche in caso di interruzione. Il primo piano del palmo riduce la durata dell’esposizione. Il ripristino rispetta la preferenza di chi disattiva la sfocatura di movimento.

Un [passaggio di rendering separato](../../src/vfx/cinematics/incursion/puddles.ts) riproduce le geometrie specchiate degli stivali e del mantello nel riflesso sull’asfalto. Le due [corone d’acqua](../../src/vfx/cinematics/incursion/crowns.ts) seguono le impronte delle suole. Le gocce si staccano dalle creste e ricadono. Macerie, vetro e polvere si muovono fra la camera e le facciate. La città lontana usa studi di architettura proiettati su superfici con profondità variabile. Le Terre hanno rilievo, oceani, atmosfera, nubi e luci notturne.

## Materiali e provenienza

[Le mappe](../../src/vfx/cinematics/incursion/atlas.ts) si caricano con la cinematica. I telefoni scaricano la serie ridotta da `public/assets/textures/sd/`. Se manca una mappa, il caricatore ridimensiona l’originale. Dopo una modifica alle texture, rigenerare la serie con `node scripts/textures/incursion-sd.mjs`. Gli studi del personaggio, delle espressioni, dei tessuti, delle strade e delle nubi sono stati prodotti con ImageGen. La carta conserva il ritratto di Sentry fornito nell’Archivio.

Le coste, i rilievi e le luci urbane derivano da NASA Earth Observatory, [Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/) e [Black Marble 2016](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/). Per ricostruire `incursion.webp` eseguire `node scripts/textures/incursion.mjs <cartella>` con i due JPEG indicati [nello script](../../scripts/textures/incursion.mjs).

L’entrata di Sentry usa due tracce stereo con lo stesso orologio Web Audio. Il cursore degli effetti regola ambiente, gesti, respiro e impatti. Il cursore della musica regola il montaggio strumentale di “Do I Wanna Know?” degli Arctic Monkeys incluso nella build. Il brano mantiene tempo e intonazione originali alla velocità normale. Se una traccia non si carica o è incompleta, il suo canale usa gli effetti puntuali o il tema abituale del personaggio.

Il mix comprende il preludio e i rallentamenti. I quattro accenti principali cadono a 17,58 s sul risveglio, 23,32 s sul contatto, 31,78 s sulla separazione e 37,07 s sull’arrivo della carta. Il sonoro si chiude a 39,20 s. I master per il video includono anche il silenzio fino a 40 s. Per ricostruire il mix e consultare le fonti, vedere le [note audio](../../scripts/incursion-samples/README.md).

## Prova locale

Aprire `/?lab&id=sentry&clean` dal server del progetto. Il laboratorio prepara materiali, shader e geometrie prima di avviare il cronometro. Un clic nell’immagine abilita l’audio se il browser attende un gesto. **H** mostra e nasconde i comandi e **Esc** salta l’entrata in corso. Per scegliere la qualità massima aggiungere `&q=ultra`. Il percorso `/?lab&id=sentry` conserva il pannello visibile.

Con `/?lab&step&q=ultra` si può ispezionare un istante preciso dalla console del browser. I tempi includono il preludio e i cambi di velocità. Avanzare in ordine crescente e preparare di nuovo il personaggio per tornare indietro.

```js
await __LAB.ready
await __LAB.prepare('sentry')
await __LAB.stepTo(26950)
```

| Millisecondi | Controllo |
| --- | --- |
| 1650 e 3540 | Atmosfere, coste e temporali |
| 4680 e 6260 | Attaccatura, palpebre, goccia sulla guancia |
| 6950 e 8250 | Chiusura delle dita, ombra del pugno e bracciale |
| 8650, 9350 e 10500 | Suole, stacco dall’acqua e orlo del mantello anche in verticale |
| 11800 e 13600 | Nuca, pieghe del mantello e mano contro l’orizzonte |
| 15580 e 16020 | Riflesso sulla cornea e contrazione della pupilla |
| 17090, 17710 e 18030 | Articolazione della risposta e accensione degli occhi |
| 21330 e 24000 | Scala umana, sollevamento delle macerie e impatto |
| 25850, 26760, 26950 e 28900 | Compressione, archi fra le dita, tremito del polso e cedimento |
| 30380, 31160 e 34300 | Volta di energia, reazione del tessuto e separazione dei mondi |
| 37500 e 41500 | Titolo, carta e ripristino del caveau |

Dopo la coda degli effetti, `__LAB.audit().problems` e `__LAB.errors` devono essere vuoti. Per verificare un’interruzione, richiamare `__LAB.skip()` durante una posa e avanzare di altri 2500 ms prima del controllo.

Per verificare le radici, la geometria dei capelli, la proiezione delle ombre, la traiettoria della volta e la continuità del movimento eseguire `node scripts/test-incursion.mjs`. Il test controlla anche che la preparazione dei capelli lasci fermo l’orologio della simulazione. Per misurare la distanza fra l’ombra e la mandibola, proietta raggi dal collo verso il cranio in cinque espressioni. Il 95º percentile dell’errore deve restare sotto un millimetro. L’opzione `--full` estende il confronto delle pose fino all’ultima spinta, inclusi gli inserti con il personaggio fuori campo. Il controllo automatico va accompagnato da una prova visiva su WebGPU e WebGL 2.
