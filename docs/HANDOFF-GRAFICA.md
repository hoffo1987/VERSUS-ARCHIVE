# VERSUS // ARCHIVE — Passaggio di consegne: grafica e tecnica

Stato al commit `caa7e4a` su `main`. Il branch `claude/vibrant-franklin-ku7unu` è uguale a main più questo file.
Leggi prima `CLAUDE.md`: le regole del progetto, l'estetica e l'architettura stanno lì.

## Come partire

```bash
git pull origin main
npm install
npx vite --force
```

Avvia il dev server con `--force` almeno la prima volta. Se il server era già acceso quando è arrivato un import nuovo da
`three/addons` (com'è successo con `TRAANode` e `TAAUtils`), Vite ottimizza di nuovo le dipendenze. La pagina può allora
caricare due copie di three, con errori TSL del tipo "No stack defined for assign operation" che non sono bug del codice.
Il sintomo è l'avviso "Multiple instances of Three.js being imported". Si risolve riavviando Vite con `--force`.

Verifica:
- tipi: `npm run typecheck`
- build: `npm run build`
- partita completa: `node scripts/flow-test.cjs <cartellaOutput>`, con il dev server su 5173

## Cosa è stato fatto in questa sessione (tutto su main)

### 1. Grade: AgX + una LUT 3D per momento (`src/engine/grade/`)
- **Catena:** `RendererManager.grade()` finisce in `agxToneMapping`, poi la codifica sRGB, poi `Grade.apply()` (una LUT 3D
  33³ sull'immagine codificata). `RenderPipeline.outputColorTransform = false`: la catena codifica da sola.
- **`looks.ts`:**
  - **Look di base:** sui grigi dà la curva tonale di three ACES all'esposizione 0.8. È la curva su cui la sala è
    illuminata, quindi nessuna luce va ritoccata.
  - **Croma:** torna in OKLab (`BASE_CHROMA` 1.36, `BRIGHT_CHROMA` 0.4) con un ginocchio morbido sul gamut.
  - **Cobalto:** AgX lo gira di qualche grado verso il ciano, il look di base lo riporta al suo posto.
  - **Momenti:** `title`, `draft` (il solo look di base), `showdown`, `sudden`, `mythic`, `victory0`, `victory1`.
- **`Grade.ts`:**
  - `set(moment, durata)` cambia il momento di base, con una dissolvenza GPU tra due texture 3D;
  - `hold`/`release` servono alla cinematica mythic;
  - le LUT si cuociono in `bake.worker.ts`: circa 760 ms in tutto, per questo il worker.
- **Dove viene chiamato:**
  - `MatchDirector`: titolo, galleria, inizio partita, showdown, vittoria;
  - `Showdown.suddenDeath()`;
  - `EntranceDirector`: mythic.
- **Tabellone:** `displayScene()` in `Grade.ts`, usata da `displayColor` in `src/ui/instruments/kit.ts`, è una LUT 3D
  inversa (log2 del colore di scena, HalfFloat). Annulla AgX e il look di base, così nel draft il tabellone mostra
  esattamente i colori disegnati.
- **Correzione a una cosa detta in passato:** ACES non spingeva il cobalto verso il viola. Virava verso l'arancio e il
  giallo il vermiglio e l'oro quando erano accesi.

### 2. TRAA + motion blur (`src/engine/Temporal.ts`, `RendererManager.ts`)
- **Quando è attivo:** solo su computer. Sui dispositivi `handheld` resta MSAA.
- **Parametri URL:**
  - `?aa=msaa` oppure `?aa=traa` per scegliere l'anti-aliasing;
  - `?mblur=0` spegne il motion blur;
  - `?view=velocity`, `?view=taa`, `?view=trail` (anche `color`, e nel grafo ULTRA `ultraview`) mostrano i singoli stadi.
- **Passo della scena:** `samples: 0`, con MRT `{ output, velocity }`. `velocityOut` scrive la velocità solo sui materiali
  solidi: l'attachment è in blending normale e i materiali `transparent` hanno alpha 0. Il renderer ha
  `antialias: !temporal`.
- **`TemporalAA`** estende il `TRAANode` di three con tre modifiche:
  1. la storia si legge con un filtro Catmull-Rom (`catmullRom`) e `useSubpixelCorrection` è spento. La camera respira
     sempre (`CameraRig.breathing`) e il filtro bilineare di three ammorbidiva tutto il quadro;
  2. il jitter si somma al lens shift del rig (`setViewOffset` / `clearViewOffset`). Senza questo, l'Archivio verrebbe
     disegnato senza lo spostamento d'inquadratura;
  3. `restart()` azzera la storia a ogni taglio di camera.
- **`Shutter`:**
  - **Scia:** è il moto di un frame moltiplicato per (1/120 s) / dt, così la lunghezza della scia non dipende dal frame
    rate.
  - **Tagli di camera:** spostamento oltre 1.1 unità, rotazione oltre 14° o FOV che cambia di più di 6°. Al taglio la
    scia si spegne e TRAA riparte.
  - **`trail()`:** 9 campioni sfalsati con dithering, al massimo 40 px. Un salto oltre il 20% del quadro è considerato un
    teletrasporto e non lascia scia.
- **Grafi:**
  - **Standard:** scena, poi TRAA, poi `trail`, poi `grade()`.
  - **ULTRA:** `lit`, poi TRAA, poi `trail`, poi la profondità di campo, poi `grade()`.
  - **Precompile:** `compileFor(SceneGraph)` imposta render target, samples e MRT del passo giusto.
- **Nitidezza:** quando TRAA è attivo lo sharpen del grade sale di +0.14.
- **`src/engine/taa-utils.d.ts`:** tipizza `three/addons/tsl/utils/TAAUtils.js`, che three distribuisce senza tipi.

### Verifiche fatte (solo rendering software: swiftshader, 2–3 fps)
- typecheck e build puliti;
- flow test completo senza errori, sia con il grade sia con TRAA;
- su WebGPU il grafo standard con TRAA gira senza errori;
- ULTRA con TRAA funziona su WebGL;
- l'inquadratura con lens shift è identica a quella con MSAA.

## Da verificare su una GPU vera (prima di tutto il resto)

1. **TRAA a 60 fps rispetto a `?aa=msaa`:**
   - le parti ferme devono restare nitide;
   - le lastre in volo, lo scontro dello showdown e la cinematica speedforce-blitz non devono lasciare immagini fantasma.
   Nei test, a 2–3 fps, le lastre in movimento erano morbide: dovrebbe essere un effetto del frame rate basso.
2. **Punti deboli noti di TRAA:**
   - gli oggetti trasparenti in movimento (particelle, coni, vetro) non scrivono velocità e possono lasciare una scia;
   - gli oggetti animati nello shader (`positionNode`) hanno una velocità sbagliata.
   Rimedi possibili: una velocità propria per quei materiali, una maschera "reactive" in TRAA, oppure scriverli dopo il
   passo della velocità.
3. **ULTRA + TRAA su WebGPU:** in software lo screenshot andava in timeout, quindi non è verificato.
4. **Grade su uno schermo decente:** titolo, showdown, sudden death, mythic, vittoria. Controllare anche che nel draft i
   colori del tabellone siano esatti. Per ritoccare un look, cambia `LOOKS` in `looks.ts`.
5. **Prestazioni:** frame time di TRAA rispetto a MSAA, a 1080p e a 1440p. `trail` costa 9 campioni solo sui pixel che
   si muovono.

## Cosa manca ancora (in ordine di impatto)

1. **Godray volumetrici:** `GodraysNode` di three r187 (`three/addons/tsl/display/GodraysNode.js`), per il cono del
   faretto centrale e le fessure di luce della sala, al posto del cono finto.
2. **Ombre:**
   - oggi il faretto ha una PCF a 2048 con raggio 4 (`SceneManager.ts`, intorno alla riga 887);
   - mancano ombre morbide che si allargano con la distanza (PCSS) o ombre di contatto;
   - manca un "hero flash" negli impatti dello showdown, cioè una luce breve che proietta ombre.
3. **Luce di rimbalzo:** `SSGINode`, oppure luci RectArea per le lastre e i vetri emissivi. Il colore delle sedi e delle
   lastre dovrebbe bagnare il deck crema.
4. **Particelle su GPU:** compute e `instancedArray`. Oggi le particelle sono in pool sulla CPU (`VFXManager`); servono per
   le cinematiche con migliaia di frammenti.
5. **Fisica (Rapier):** rimbalzi dello scontro, detriti, lastre che sobbalzano. Non è in `package.json` e non è usata
   in `src`.
6. **Ritratti:** 602 webp, 36 MB. Converti in KTX2/Basis con mipmap, per occupare meno memoria GPU e non avere scatti al
   caricamento delle texture.
7. **Code splitting:** il chunk `index` pesa 3,66 MB (1,15 MB gzip). Carica le cinematiche mythic con un import
   dinamico, una per personaggio, e separa il roster.
8. **Regia:** rifinire camera e tempi di entrate, showdown e vittoria.

## Note pratiche
- **Catture:** con rendering software sono lente. Mettere in pausa `gsap.globalTimeline` mentre si cambiano i look ha
  bloccato una cattura; su una GPU vera i test visivi vanno fatti dal vivo.
- **Dove sono gli strumenti:**
  - in pagina: `window.__VA` (`rm`, `sm`, `hud`, `director`, `gsap`) e `window.__GAME` (`ready`, `errors`);
  - grade: `__VA.rm.grading.state`;
  - shutter: `__VA.rm.shutter.strength`.
- **Commit:** i messaggi sono in italiano e terminano con le righe `Co-Authored-By` / `Claude-Session`, come da
  istruzioni della sessione.
