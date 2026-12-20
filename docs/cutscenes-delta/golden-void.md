# Sentry · Tra due mondi

**Sentry — La forza di un milione di soli**

La versione estesa di `golden-void` dura 34,18 s sulla timeline. Il titolo entra a 32,07 s. Il laboratorio include 450 ms di preludio nella durata dichiarata di 34,63 s. Con il rallentamento e le sospensioni la visione dura circa 35 s. Il comando per saltare la sequenza resta disponibile.

## Regia

| Secondi sulla timeline | Inquadratura | Azione |
| --- | --- | --- |
| 0–4,20 | Avvicinamento in orbita | Le città sono ancora accese. Le atmosfere si avvicinano mentre il Void domanda «Quale dei due salverai?». |
| 4,20–6,95 | Primo piano di tre quarti | Sentry si volta controvento. Una ciocca passa sulla fronte mentre rialza gli occhi. |
| 6,95–9,02 | Mano destra | La camera segue il polso. Il gomito si piega e le dita si chiudono. |
| 9,02–11,84 | Camera a pelo d’acqua | L’ombra resta sulla strada. Le gocce, i sassi e infine gli stivali si staccano dal suolo. |
| 11,84–14,68 | Dettaglio del volto | La luce delle iridi invade le orbite. Sentry risponde «Tutti e due». |
| 14,68–20,86 | Carrello indietro e avanzamento | Il semaforo e la segnaletica danno la misura del corpo. Le dita si aprono e le scariche partono dai palmi. Al contatto, le spalle cedono. |
| 20,86–22,54 | Inserto orbitale | Resta una fessura luminosa fra le due atmosfere. |
| 22,54–24,44 | Ritorno al volto | Sentry perde quota, il mento scende e le braccia tremano. |
| 24,44–26,55 | Ripresa dal basso | Il busto risale e i gomiti si distendono. La raffica solleva il mantello. |
| 26,55–31,32 | Campo lunghissimo | Fra gli orizzonti resta solo un punto di luce. Le onde attraversano le nubi e i mondi si separano. |
| 31,32–34,18 | Rientro nel caveau | Il nucleo solare riappare dietro la lastra. Dal piedistallo parte un’onda che scuote le altre carte. |

## Animazione e materiali

- Le battute e la regia sono originali. Due gruppi 3D separano le scale urbana e orbitale. La figura è presente soltanto in strada. `incursion/blocking.ts` coordina le pose, i tagli e le variazioni di velocità.
- La testa scolpita e la mandibola usano il ritratto di studio `incursion-face.webp`. Le ciocche seguono guide tridimensionali. Il riflesso si orienta lungo le fibre. Spalla e clavicola deformano le maniche con uno scheletro. Le dita si avvolgono sul palmo e le sorgenti luminose seguono le mani.
- Il mantello è fissato al collo e alle spalle. La simulazione a 120 Hz usa vincoli di lunghezza, taglio e flessione, pressione del vento, attrito e collisioni approssimate con il corpo e la strada. Durante l’inserto orbitale continua a integrare la posa. I fotogrammi precedenti di capelli e mantello alimentano i vettori di moto WebGPU.
- Il tessuto a spina di pesce usa `incursion-twill.webp`. Le facciate campionano la tavola `solstice.webp`. Le tre immagini sono studi originali generati con ImageGen. La fibbia e la lastra utilizzano il ritratto di Sentry fornito nell’Archivio. Gli effetti sonori provengono dal catalogo locale del sito.
- Le coste, i rilievi e le luci urbane derivano da NASA Earth Observatory, [Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/) e [Black Marble 2016](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/). Le nubi, i vortici, le scariche e la diffusione luminosa sono simulati. `node scripts/textures/incursion.mjs <cartella>` ricostruisce `incursion.webp` dai due JPEG indicati nello script.

## Controllo nel laboratorio

Aprire `/?lab&id=sentry` per il loop. Per esaminare le pose aprire `/?lab&step`, preparare `sentry` e avanzare con `__LAB.stepTo(ms)` in ordine crescente. Per la dinamica del mantello usare passi regolari. I tempi sotto includono il preludio e il rallentamento.

| ms | Controllo |
| --- | --- |
| 1350 | Profili atmosferici e luci urbane |
| 5200 e 6900 | Attaccatura, controluce sulle ciocche e collo della tuta |
| 7650 e 9150 | Apertura delle dita, pugno e finiture del bracciale |
| 9700 e 11000 | Orlo, contatto delle suole, onde nell’acqua |
| 13500 e 14550 | Accensione degli occhi |
| 17800 e 21000 | Scala umana, sollevamento delle macerie e impatto |
| 22200 e 24700 | Compressione delle atmosfere e cedimento delle spalle |
| 26800 e 29500 | Estensione, pieghe del mantello e separazione dei mondi |
| 33500 e 39000 | Titolo, lastra e ripristino del caveau |
