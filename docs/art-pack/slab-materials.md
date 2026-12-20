# Materiali delle carte

Le due mappe di produzione sono state generate con ImageGen integrato. Sono comuni alle 602 carte. Il progetto le carica insieme ai materiali del tavolo.

| Mappa | Dati | Impiego |
| --- | --- | --- |
| [metalli.webp](../../public/assets/textures/slabs/metalli.webp) | sRGB, 1254 × 1254 | Grana delle quattro leghe, con proiezione continua fra bordo e fianco |
| [sculpt.webp](../../public/assets/textures/slabs/sculpt.webp) | Altezza lineare, WebP senza perdita, 1254 × 1254 | Spostamento dei vertici, normali di dettaglio e ombre nella sede del sigillo |

Il foglio delle effigi a colori è servito da riferimento per generare la mappa di altezza. In gioco la superficie prende il colore della lega e riflette la luce della scena. Le quattro matrici, lette da sinistra a destra e dall'alto in basso, sono gufo, volpe, falena e leone.

## Registrazione e controlli

Il file [slabMaterials.ts](../../src/engine/slabMaterials.ts) definisce centro e raggio in pixel di ogni matrice. Se si cambia la mappa, verificare questi valori e la costante `SIZE`. [slabDesign.ts](../../src/engine/slabDesign.ts) raccoglie le misure di stampa condivise con la geometria. Un'unità della scena corrisponde a circa 100 mm. Il rilievo si sviluppa principalmente dentro la cassa.

Il modello di diffusione in tempo reale in [slabScattering.ts](../../src/engine/slabScattering.ts) usa spessore locale, cammino ottico e attenuazione separata per i tre canali. I parametri sono artistici. Su una lega metallica la diffusione appartiene alla vernice protettiva. Sul vetro il contributo è concentrato nelle sfaccettature. Il profilo leggero usa una sola scala di diffusione.

- `node scripts/test-slab.mjs` controlla per tutte le rarità e per i due livelli geometrici le aperture, lo spessore del vetro, gli incastri e le coordinate di stampa.
- `node scripts/test-slab-print.cjs` richiede Playwright e un browser Chromium. Verifica la profondità effettiva dei rilievi, l'impaginazione del roster, le stampe in background e la riservatezza delle statistiche sigillate. Per Chrome installato impostare `CHROME_CHANNEL=chrome`.

## Prompt originali di ImageGen

### Leghe

```text
Use case: photorealistic-natural. A single square PBR material texture atlas for an original high end 3D collectible series. Exact 2 by 2 square grid. Four flat full bleed physical material scans all the way to the edges, no margins whatsoever, no gaps, no dividing lines, no borders. Perfectly orthographic and uniformly lit cross-polarized macro material reference, consistent color from corner to corner of each swatch. Diffuse soft even lighting. No reflections of objects, no bright streaks of light, NO shadows, no gradients of illumination. Full resolution, fine details, crisp, elegant, immaculate, visually very quiet. No objects, graphics, text, patterns in relief or symbols.
TOP LEFT: pure cool satin silver with an extremely fine uniform horizontal watchmaker's hairline brush, restrained silky lustrous anisotropy.
TOP RIGHT: fine warm red bronze with very subtle natural forged flowing copper layers, mostly horizontal organic wood-grain ribbons in a LOW CONTRAST, almost tone-on-tone mokume-gane, faint fine directional brushed metal finish.
BOTTOM LEFT: rich deep peacock petrol and ink blue anodized titanium with subtle undulating streaks of peacock teal and violet in the crystal grain, bands of forged Damascus titanium which read like a very fine flowing contour map. Strongly cool, near black in places, smooth satin polish. No pink or gold.
BOTTOM RIGHT: polished almost black obsidian stone with elegant very low contrast soft graphite swirls and only TWO or THREE delicate incredibly fine branching threads of natural gold in the black stone, like precious metal inlaid in fault lines. 97 percent black, a rare fine gold detail, no chunks.
These four material swatches only. Exactly equal size, perfectly aligned. No chamfers or rounded block edges, no gaps between materials. Premium photoreal texture library scans of real 8 cm by 8 cm surfaces under even diffuse light.
```

### Riferimento per le effigi

```text
Use case: stylized-concept. A production-ready orthographic texture atlas for four small reliefs in a contemporary Italian collector's archive. Square 2 by 2 matrix, four precisely equally sized square tiles. Very high resolution. A pure black field throughout. Exactly FOUR isolated metal animal emblems. Each figure is centered on its own quadrant at coordinates (25%,25%), (75%,25%), (25%,75%), (75%,75%). Each fits completely inside an imaginary circular disc of radius 21% of the whole canvas. Leave pure black space around each animal silhouette. Do not draw the circles. Absolutely no frames, no lines separating tiles, no patterns, no borders, no text of any kind.
These are real numismatic sculptures, ultra crisp artisan low relief struck from single pieces of metal, viewed at perfect perpendicular incidence, no perspective. Understated and brilliantly crafted, the feel of the engraved animal on an expensive mechanical watch or a rare mint proof. Strong bold graphic gesture in each of four silhouettes, larger clean facets with exquisitely resolved engraved lines only within the fur or feathers. Satin planes, very fine directional burnishing and polished light-catching edges; shadows in the incised cuts, soft neutral even raking light from the upper left. Realistic material, beautiful dark negative space. No glow, no scenery, no cast shadows outside the objects.
Upper left: watchful great horned owl's FACE seen straight ahead, in clean satin silver and oxidized blue steel shadows. Beautiful arc of silver eyebrows, pale polished eyes, two tufted ears, compact pointed neck.
Upper right: alert elegant red FOX HEAD seen straight ahead, tall pointed ears, narrow snout, swept cheek fur, all wrought in deep warm rose copper with pale copper highlights and dark brown patina in the cuts, sculpted warm eyes.
Lower left: nocturnal MOTH seen from above with both wings fully spread, two antennae and separated engraved radiating wing venation. Sculpted in deep peacock turquoise and violet titanium with polished silver edges, lustrous champlevé enamel touches. Compact silhouette with large forewings.
Lower right: mighty regal LION HEAD in satin antique yellow GOLD with a chiseled flowing mane, closed mouth, powerful and composed expression, front facing, rich dark patina in the cuts.
Extreme precision. Identical scale, all four serene iconic works of the same engraver, each reflecting its own metal. The metal itself is the art. No crowns, no trinkets, no gems, no embellishments, no filigree. No additional objects. Pure black background, opaque.
```

### Conversione del riferimento in altezze

```text
Use case: precise-object-edit. Technical conversion of the four supplied reliefs into a sculpting DISPLACEMENT HEIGHT MAP for milling bas-relief dies in 3D. Input Image 1 supplies the silhouettes and details of the four animals. Output a single filled square monochrome height atlas, same bounds, same 2 x 2 grid, same animals and relative size. Make this look like a high-quality sculptor's CNC router grayscale depth alpha for a ZBrush bas-relief brush. Orthographic, signed distance to the underlying BLACK plane. NO SURFACE COLOR INFORMATION. No lighting, no specular reflections, no visible material, no shadows in any direction, no directional highlights, no depth of field. No borders, circles, captions or annotations.
Encode ONLY surface elevation. Black = flat base, dark gray = lower planes, gray = middle, soft near-white = highest parts closest to the camera. All four reliefs have continuous rounded volumes, no 2D black linework. Brightest white peaks correspond to owl beak and projecting forehead tufts, fox muzzle and nose, moth thorax, and lion muzzle and nose. The fox nose and lion nose MUST BE WHITE as they project farthest forward, never black. The ridges of the mane and the overlapping owl feathers are each sculpted in rounded relief, large sculptural volumes with crisply cut engraved planes between them, no individual hair drawn. Wing veins are fine raised lines on sweeping curved planes. Keep the whole animal above the base plane. All the empty background must be pure black. Output pure neutral grayscale in a square. Maintain sharp silhouettes, smooth gradients on bulges, four symmetrical 3D sculpts. This is data for a 3D model, not an illustration.
```
