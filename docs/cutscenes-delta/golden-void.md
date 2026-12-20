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

## Modello, fisica e luce

- Il corpo, il viso, le mani e il costume sono mesh Three.js. La cinematica [coordina la scena](../../src/vfx/cinematics/golden-void.ts) con il direttore delle entrate, lo scheletro del busto, la cinematica inversa delle braccia e l’articolazione delle dita. I punti di emissione seguono i polpastrelli. La luce dei palmi arriva anche sul viso e sui polsini.
- Le due proiezioni del viso si incontrano sulle tempie. Le espressioni deformano il cranio, le palpebre e la mandibola. Nelle riprese di dialogo le labbra si separano lungo una curva modellata sul viso a riposo. L’arcata superiore resta fissa, quella inferiore segue il mento. I denti e la lingua sono superfici interne. Le battute sono sottotitolate.
- Le guide dei capelli rispondono al movimento del capo e al vento. I peli della barba e delle sopracciglia restano ancorati ai triangoli della pelle. La simulazione del mantello a 120 Hz usa vincoli di lunghezza, taglio e flessione, collisioni con il corpo e la strada e contatti fra pieghe. Il tessuto continua a muoversi durante gli inserti.
- Con l’antialiasing temporale attivo, capelli, mantello e forme animate conservano i dati della posa precedente. [Il calcolo delle velocità](../../src/vfx/cinematics/incursion/poseHistory.ts) tiene conto della deformazione della mesh prima del movimento delle ossa. Il primo piano del polso riduce temporaneamente la durata dell’esposizione. Il ripristino rispetta anche la preferenza di chi disattiva la sfocatura di movimento.
- L’asfalto riflette le suole e il tramonto. Le increspature, le superfici d’acqua, i frammenti di vetro e le macerie si muovono nello spazio. La città lontana usa studi di architettura proiettati su superfici con profondità variabile. Le Terre hanno rilievo, oceani, atmosfera, nubi e luci notturne.

## Materiali e provenienza

[Le mappe](../../src/vfx/cinematics/incursion/atlas.ts) si caricano con la cinematica. Sui telefoni il caricatore riduce le dimensioni in memoria delle immagini più grandi. Gli studi del personaggio, delle espressioni, dei tessuti, delle strade e delle nubi sono stati prodotti con ImageGen. La carta conserva il ritratto di Sentry fornito nell’Archivio.

Le coste, i rilievi e le luci urbane derivano da NASA Earth Observatory, [Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/) e [Black Marble 2016](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/). Per ricostruire `incursion.webp` eseguire `node scripts/textures/incursion.mjs <cartella>` con i due JPEG indicati [nello script](../../scripts/textures/incursion.mjs).

Ai suoni dell’Archivio si aggiungono sette effetti caricati alla preparazione dell’entrata. Le registrazioni di vento, battito, pelle, acqua, tessuto, arco elettrico e frana sono elencate nei [crediti audio](../../public/assets/cinematics/golden-void/CREDITS.md). Per rigenerare gli estratti con Node e FFmpeg eseguire `node scripts/incursion-foley.mjs`.

## Prova locale

Aprire `/?lab&id=sentry&clean` dal server del progetto. Un clic nell’immagine abilita l’audio se il browser attende un gesto. **H** mostra e nasconde i comandi e **Esc** salta l’entrata in corso. Per scegliere la qualità massima aggiungere `&q=ultra`. Il percorso `/?lab&id=sentry` conserva il pannello visibile.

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
| 25850, 26950 e 28900 | Compressione, tremito del polso e cedimento |
| 30380, 31160 e 34300 | Volta di energia, reazione del tessuto e separazione dei mondi |
| 37500 e 41500 | Titolo, carta e ripristino del caveau |

Dopo la coda degli effetti, `__LAB.audit().problems` e `__LAB.errors` devono essere vuoti. Per verificare un’interruzione, richiamare `__LAB.skip()` durante una posa e avanzare di altri 2500 ms prima del controllo.
