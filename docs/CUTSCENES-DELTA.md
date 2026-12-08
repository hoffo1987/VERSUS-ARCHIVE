# Cutscene mitiche del delta 2026-12-08 — brief per i registi

Il delta del roster (`scripts/delta/roster-delta-2026-12-08.json`) porta **24 nuove cutscene mitiche**:
13 per i nuovi Mitici e 11 per personaggi promossi a Mitico. I file esistono già in `src/vfx/cinematics/<id>.ts`
come **segnaposto** (prendono in prestito la sequenza di Beerus) e sono già registrati in
`src/vfx/mythicCinematics.ts` e in `scripts/validate-roster.mjs`. Il tuo lavoro è **sostituire per intero** il
segnaposto con una cutscene dedicata, allo stesso livello delle 43 esistenti.

## Prima di scrivere
1. Leggi **tutto** `docs/CUTSCENES.md` (forma in tre atti, kit di regia, contratto, verifica, lezioni dal campo).
2. Leggi per intero i due riferimenti di qualità: `src/vfx/cinematics/domain-void.ts` (Gojo) e
   `src/vfx/cinematics/one-punch.ts` (Saitama), poi sfoglia il kit `src/vfx/cutscene/` e `src/vfx/choreo.ts`.
3. Guarda la voce del personaggio in `src/data/roster.json` (colori `vfx.primaryColor/secondaryColor`, tagline)
   e il suo ritratto `public/assets/portraits/<owner>.webp` (lo usa `c.apparition`).

## Regole
- Tocca **solo** il file della tua cutscene. Il kit (`src/vfx/cutscene`, `choreo.ts`, `VFXManager.ts`) è condiviso:
  non modificarlo; se ti serve qualcosa in più, scrivilo dentro il tuo file.
- `CinematicDef`: `id` invariato, `owner` = id del personaggio nel roster, `title` = targa editoriale in italiano
  (maiuscolo, con il nome della tecnica), `subtitle` = «Nome — battuta iconica» (italiano, ≤ ~70 caratteri),
  `titleAt` = istante dell'hero frame. Durata 4.6–6.6 s, 4–7 inquadrature, **almeno 3 citazioni specifiche**
  dell'opera, riconoscibile senza leggere il titolo.
- Lingua dei commenti: inglese, come gli altri file.
- Mai `npm run dev/build/preview` nudi. Avvia un dev server isolato (sotto) e lascialo acceso.

## Dev server e verifica
Crea `/tmp/cine/vite.mts`:
```ts
import base from '<REPO>/vite.config.ts';
const REPO = '<REPO>';            // percorso assoluto del clone
const DIR = '/tmp/cine';
export default {
  ...base, root: REPO, cacheDir: `${DIR}/vite-cache`,
  build: { ...base.build, outDir: `${DIR}/dist`, emptyOutDir: true },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, hmr: false, fs: { allow: [REPO] } },
};
```
Avvio (dal clone): `nohup node node_modules/.bin/vite --config /tmp/cine/vite.mts > /tmp/cine/dev.log 2>&1 &`

```bash
npx tsc --noEmit -p tsconfig.json 2>&1 | grep 'cinematics/<id>' || echo OK
node scripts/fx-snap.cjs cine:<id>@<owner> /tmp/fx/<id> 400,900,1500,2100,2700,3300,3900,4500,5100,5800 --no-audit
node scripts/fx-snap.cjs cine:<id>@<owner> /tmp/fx/<id> 400,900,1500,2100,2700,3300,3900,4500,5100,5800   # finale: errors [] e problems []
```
Guarda **sempre** il contact sheet e i fotogrammi chiave con il tool Read e fatti le domande della §4 di
CUTSCENES.md. Fai almeno **due giri di revisione critica** (da regista severo: ritmo, leggibilità, il personaggio
si riconosce in 2 secondi? le 3 citazioni si vedono davvero a schermo?) prima di considerarla finita.
Il rendering headless è lento (SwiftShader): usa `--no-audit` e pochi fotogrammi nelle iterazioni intermedie.

## Consegna
Un commit per cutscene (messaggio in italiano), push sul ramo indicato nel tuo incarico.
Alla fine scrivi in `docs/cutscenes-delta/<id>.md` (breve) le citazioni messe in scena e gli istanti dei
fotogrammi migliori, e committalo con la cutscene.
