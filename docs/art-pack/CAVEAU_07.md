# CAVEAU 07 · Tavolo e sala

Questa pagina documenta la prima edizione. Per la versione attuale, le 24 viste e le dimostrazioni nel gioco, apri [Caveau 07 · Atelier](CAVEAU_07_ATELIER.md).

![La consolle completa, con la porta del caveau sul fondo](renders/consolle.webp)

Il quadrante centrale è il punto di partenza del disegno. I quattro indici a punta compaiono anche intorno ai numeri delle sedi. La porta sul fondo riprende la geometria della ghiera, divisa in due ante. I filetti di ottone proseguono dal piano al piede e sul pavimento.

Queste due immagini sono render del gioco in Ultra a 2560 × 1440, con comandi e lastre nascosti. Nel menu orizzontale la seconda inquadratura mostra la struttura completa. [La sequenza](../../src/game/attract.ts) riserva più spazio alla colonna dei comandi sui telefoni. Con il movimento ridotto la camera resta ferma sulla ripresa iniziale.

![La ghiera e i tre emettitori sul disco in acciaio](renders/quadrante.webp)

## Lettura durante la partita

- Il rosso e il blu identificano i due lati. Le cifre avorio restano in ombra nelle sedi inattive. Sotto il puntatore la luce passa attraverso il vetro e illumina il circuito.
- Il bordo luminoso segue il taglio del vetro. Sulle cifre e sulle sigle il trattamento antiriflesso attenua il riflesso del faro. La zona trattata ruota insieme alla stampa quando si gira il telefono.
- In orizzontale, la sigla di ciascuna categoria porta lo stesso simbolo del tasto corrispondente. Sul telefono verticale il numero e la sigla sono affiancati per lasciare più spazio al testo.
- Ogni lente di punteggio ha una sede brunita e un bordo satinato. Il vetro diffonde il riflesso dei due fari laterali per tenere distinti i punti accesi da quelli ancora liberi.

## Costruzione

| Parte | Implementazione |
| --- | --- |
| Piano e targhe | [tableGraphics.ts](../../src/engine/tableGraphics.ts) disegna solchi, stampa e smalti nelle coordinate del tavolo. Le feritoie e la giunzione tra le file delle sedi condividono le misure di [layout.ts](../../src/engine/layout.ts). |
| Sedi | [SceneManager.ts](../../src/engine/SceneManager.ts) raccoglie i sette disegni dei vetri in un atlante e le sette incisioni in un secondo. I due lati condividono gli atlanti. Quattro chiamate di disegno sostituiscono le 28 precedenti. Selezione, evidenziazione della categoria e anteprima del valore si sovrappongono in modo indipendente. |
| Metalli e vetri | [materials.ts](../../src/engine/materials.ts) regola spazzolatura, patina, ombre di contatto, riflessi e trasmissione della luce nei vetri. La scala di lettura viene calcolata nelle coordinate della ghiera mobile. |
| Quadrante | [tableParts.ts](../../src/engine/tableParts.ts) separa il supporto fisso dalla corona dentata e dal pistone. Le bocche della fessura, la ghiera interna e i tre emettitori salgono con il disco. |
| Scocca | [tableWorks.ts](../../src/engine/tableWorks.ts) costruisce il profilo dei bordi, le maniglie, le guance inclinate e la griglia del piede. I pezzi fissi sono raggruppati per finitura. |
| Sala | [vault.ts](../../src/engine/vault.ts) riunisce i profili della porta, i ritorni laterali e i corpi illuminanti. [archive.ts](../../src/engine/archive.ts) usa le dimensioni effettive degli schedari per saltare interi gruppi di cassetti fuori inquadratura. |
| Pavimento | Il materiale calcola le intersezioni del raggio riflesso con i piani della consolle e dei pilastri. La superficie interrompe i riflessi in corrispondenza delle fughe e dei pori. Le luci seguono l'oscuramento della sala senza ulteriori fari dinamici. |

## Verifica in partita

Lo [script di prova](../../scripts/test-table.cjs) richiede Chrome e [Playwright configurato per gli script del progetto](../../README.md). Avvia un'anteprima locale della build, entra in partita, proietta i 14 punti di selezione e controlla aggancio, segnapunti e incisioni. Il profilo telefono simula sia lo schermo verticale sia quello orizzontale. L'opzione `--out` salva le schermate con i comandi di gioco.

```sh
npm run build
node scripts/test-table.cjs --echo
node scripts/test-table.cjs --mobile --webgl
node scripts/test-table.cjs --ultra
node scripts/test-light.mjs
```

## Immagini di studio e materiale

Le immagini sono state create con ImageGen integrato. I due studi restano nell'archivio artistico. Il gioco carica soltanto la [mappa minerale locale](../../public/assets/textures/table/honed_concrete.webp) fra questi tre file. Questa mappa è autonoma e va conservata quando si rigenerano le altre texture del pacchetto.

### Sala e consolle

Il primo studio parte dalla [tavola originale](references/01_console_table_master_no_card.webp).

![Studio della consolle e del caveau](references/06_caveau_light_study.webp)

<details>
<summary>Prompt dello studio d'insieme</summary>

```text
Use case: stylized-concept
Image 1 is the existing master design, a reference for an original 3D game table called VERSUS ARCHIVE. Art-direct a polished AAA rendering of the entire original industrial archival console in its brutalist archive room. Keep this exact thin wide horizontal table shape with the two matte cream inlays, 4+3 smoked red glass wells on the left, 4+3 blue on the right, numbered as in the master, physical turned silver central dial and VERSUS // ARCHIVE brass plate, integral score keys and antique high fidelity metalwork. Pull the camera back a little to show the dark surroundings and sculptural base as well. Landscape wide 16:9 frontal elevated perspective. Aim for tactile Swiss precision lab equipment, machined satin champagne brass edge highlights, blued steel, thin cut lines, grounding ambient occlusion, gentle use patina, smoked dark ruby and midnight sapphire glass, pin-lit indices. Quiet centre. Nothing loose on top. Add considered layered perimeter rails and front machined detail, tasteful red and blue ID accents. Outside the table a collector's vault in shadow, cool graphite large polished stone flags, subtle machined circular brass floor inlay, pooling warm light, Ando concrete, amber recessed luminaires. Sophisticated pools of diffused side light and counterlight, long sculpted reflections, optical realism and subtle haze. Dark yet very legible and crisp. No people, cards, fantasy props, extra words or UI. Preserve this game's disciplined graphic style.
```

</details>

### Quadrante

Il secondo studio parte da una ripresa ravvicinata del modello iniziale nel motore 3D.

![Studio della ghiera, degli indici e della meccanica centrale](references/07_dial_study.webp)

<details>
<summary>Prompt del quadrante</summary>

```text
Use case: stylized-concept. A macro product design study for our original game console. Image 1 is the reference of the current in-engine dial and its exact perspective, geometry, layout and color. Upgrade its construction quality up close, as if a Swiss mechanical instrument maker made it, rendered with beautiful physically accurate micro scale, bright satin steel and deep shadow. Keep the existing central circular adjustment stage with its flat, pristine concentric lathe turned face, black crosshair and narrow horizontal card aperture. The outer geared steel annulus should show a finely machined precision railway minutes scale, bevels picking up the studio lights, alternating matte gunmetal channels and champagne brass turned lands, flush blued screws and milled triangular reference pointers. Three elegant tiny brass-tipped pin emitters stand on its face. A restrained warm light guide within the dial, the halo shrouded and aimed inwards. Make its milled anchor lugs genuinely look bolted down. Plate and red and blue decks recede around the edges like our reference. A sharp shot of an exquisite working object, not a wristwatch, not a clock, no hands or extra dials. Premium industrial precision vault style. Keep quiet space and the original antique materials. No concept sheet labels, no extra props, no watermarks, no people. Landscape 16:9.
```

</details>

### Cemento levigato

La mappa in scala di grigi misura 1024 × 1024 pixel. [tableTextures.ts](../../src/engine/tableTextures.ts) la carica come dati lineari con ripetizione speculare. La stessa trama produce la porosità del calcestruzzo verticale e le variazioni di ruvidità delle lastre a pavimento. Sul profilo grafico leggero viene campionata una sola volta.

<details>
<summary>Prompt del materiale</summary>

```text
Use case: photorealistic-natural
Asset type: square 1:1 seamless grayscale PBR material scan, full frame from edge to edge, to be used as a surface detail map directly in a game shader. Orthographic perfectly straight overhead scan of one uninterrupted expanse of dense architectural honed basalt concrete, cast then cured and diamond polished for a luxurious brutalist vault floor. Medium gray with darker gray fine aggregate flecks, natural sweeping mottling of hydrated cement, delicate silty tonality in veins, scattered tiny shallow darker pinholes and soft mineral bleach clouds, few exceedingly faint fine surface abrasions. Approximately 1.8 metre square physical coverage. Realistic highly detailed organic, sophisticated and understated, broad variation as well as very fine microtexture. Use the full mid-grey value range, average 50% gray. Uniform flat cross polarised scan, no baked directional light, no perspective, no shadows, no highlights, no horizon, no vignette. Seamless tile with matching opposite edges. No tile seams within the image. No shapes, borders, architecture, writing, joints, strong veins or cracks.
```

</details>
