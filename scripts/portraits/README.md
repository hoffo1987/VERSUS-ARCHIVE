# Studio dei ritratti

Tutti i 602 personaggi passano dallo stesso studio, così le lastre sembrano una collezione e non un album di ritagli: ogni ritratto è scontornato, inquadrato allo stesso modo, alla stessa esposizione, e porta con sé il suo rilievo.

## Cosa esce

| file | misura | a cosa serve |
|---|---|---|
| `public/assets/portraits/<id>.webp` | 1040×1248 RGBA | la lastra, le cinematiche |
| `public/assets/portraits/sd/<id>.webp` | 640×768 RGBA | telefoni e tablet |
| `public/assets/portraits/thumb/<id>.webp` | 256×307 RGBA | le immagini dell'interfaccia |
| `public/assets/portraits/depth/<id>.webp` | 520×624 RGB | R,G = normale (x a destra, y in su) ×0,5+0,5; B = altezza (0 il fondo, ~0,22 il contorno, 1 il punto più vicino) |
| `src/data/portraitFrames.json` | | per personaggio: `m` = `[sx, ox, sy, oy]` porta una frazione del vecchio ritratto 640×768 (su cui sono calibrate le cinematiche) in quella nuova (`nx = fx·sx + ox`); `face` = centro e misura del volto; `style` |

L'inquadratura è una sola: volto al centro, a 0,36 dell'altezza, grande 0,19 dell'altezza. Le mascotte senza un volto che i rilevatori conoscano (Kirby, GLaDOS, Steve…) sono inquadrate intere.

Due modi, scelti dalla sorgente (`bg` nel manifesto, `"bg": "keep" | "cut"` in `frames.json` per forzarlo):

- **Scena** (`bg: 1`): un'illustrazione con un vero fondo dipinto lo tiene. Il ritratto è opaco, la finestra della lastra è piena (`SlabFactory.portraitFill`), il rilievo copre anche il fondo (più basso del personaggio, fra 0,02 e 0,2) e lo scontorno resta nei colori sotto l'alfa (WebP `exact`) per chi lo legge. L'inquadratura non esce mai dall'immagine: se non c'entra, il volto si sposta di poco e poi l'inquadratura stringe (fino a 0,55).
- **Ritaglio**: una sorgente già scontornata o su un fondo piatto resta un ritaglio. L'inquadratura non passa mai un taglio duro: il bordo dell'immagine o un taglio dritto del soggetto (un busto). Così il ritaglio tocca il bordo della finestra invece di sfumare. Solo se non c'è altro modo resta una sfumatura breve (la linea si piega lontano dal volto e ondeggia un poco).

## Passi

1. **Originali** (`fetch-originals.mjs`, Node): riscarica ogni sorgente a piena risoluzione in `.cache/portraits/src/`. Dove stava il vecchio ritratto dentro la sorgente è registrato una volta per tutte in `legacy.json` (`--calibrate` lo ricalcola, ma serve avere i vecchi 640×768 in `public/assets/portraits/`). `fallback/` tiene le sorgenti che non esistono più in rete. Una sorgente sostituita non contiene il vecchio ritratto: `match-legacy.py` trova la stessa testa nel vecchio 640×768 (dalla storia git) e nel nuovo taglio, e scrive dove starebbe il vecchio riquadro (`legacy` qui, `m` nel manifesto), così le cinematiche calibrate sul vecchio guardano ancora il volto. Dove il rilevatore non trova una testa (elmi, mascotte) resta l'identità, o una misura a mano.
2. **Studio** (`build.py`, Python, solo CPU):
   - **scontorno**: l'alpha della sorgente se è già un ritaglio pulito, altrimenti BiRefNet;
   - **volto e testa**: rilevatori deepghs (YOLOv8); funzionano su anime, fumetti, render 3D e foto;
   - **inquadratura** (sopra) e **ingrandimento**: Real-ESRGAN compatto ×4 (anime / il resto), vicino più vicino per la pixel art, mai oltre 4×;
   - **bordi**: i colori sotto il contorno ristimati senza il vecchio sfondo (pymatting), e i pixel trasparenti che portano il colore vicino (niente aloni con le mipmap);
   - **grade**: livelli a metà strada e una gamma leggera verso una mediana comune; i colori restano quelli dell'opera;
   - **rilievo**: Depth Anything V2 (Base) sul ritaglio → altezza e normali.

## Come si lancia

```bash
bash scripts/portraits/setup.sh                       # ambiente e modelli (~1,5 GB), una volta
node scripts/portraits/fetch-originals.mjs            # sorgenti in .cache/portraits/src/
PORTRAIT_MODELS=~/.cache/versus-portraits ~/.cache/versus-portraits/bin/python scripts/portraits/build.py
#   --only id1,id2   solo quei personaggi      --force   rifà anche quelli già fatti
#   --preview DIR    una tavola per personaggio: ritaglio, altezza, rilievo illuminato
npm run audit                                          # controlla i quattro tagli e il manifest
```

Su 4 core ci vogliono 10–30 s a personaggio (lo scontorno con BiRefNet è la parte lenta: si fa solo dove la sorgente non è già un ritaglio). Il matte resta in `.cache/portraits/matte/` finché sorgente e regione non cambiano: rifare un ritratto per l'inquadratura o la finitura costa pochi secondi. La memoria arriva a qualche GB: per l'intero roster conviene lanciarlo a blocchi (`--only` con una ventina di id alla volta).

## Correzioni a mano (`frames.json`)

Per id, in pixel della sorgente intera: `face: [x0, y0, x1, y1]` o `head: [...]` (il volto o la testa su cui costruire l'inquadratura), `fit: "whole"` (inquadra tutto il soggetto), `size` (>1 stringe, <1 allarga), `dx`/`dy` (sposta il volto, in misure del volto), `region` (la parte della sorgente da usare), `uncut: ["bottom", …]` (lati da non trattare come tagli), `cut: [...]` (lati tagliati che il test non vede: un soggetto che si assottiglia nel bordo), `bg: "keep" | "cut"` (tiene o toglie il fondo), `style` (`drawn` | `render` | `pixel`), `matte: "model"` (scontorna anche se la sorgente ha già un alpha), `nograde`. Le chiavi che cominciano con `_` sono note.

## Modelli

Tutti grafi ONNX o pesi letti solo come pesi: nulla di scaricato viene eseguito come codice.
- BiRefNet (MIT) — `onnx-community/BiRefNet-ONNX`
- deepghs anime head/face detection — `deepghs/anime_head_detection` (v2.0 L), `deepghs/anime_face_detection` (v1.4 S)
- Depth Anything V2 Base — `depth-anything/Depth-Anything-V2-Base-hf`
- Real-ESRGAN compact (BSD-3) — `realesr-animevideov3`, `realesr-general-x4v3`
