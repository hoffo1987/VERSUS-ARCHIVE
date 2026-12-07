# Temi Personalizzati Locali (`custom/`)

Puoi sovrascrivere il tema musicale di qualsiasi personaggio con un tuo file audio locale (`.mp3`, `.m4a`, `.ogg`, `.wav`, `.flac`):

1. Copia il file in questa cartella chiamandolo esattamente come l'`id` del personaggio (es. `sephiroth.mp3`, `gojo-satoru.mp3`, `giorno-giovanna.mp3`).
2. Esegui dalla root del progetto:
   ```bash
   npm run themes:import
   ```
   *(Opzionale: aggiungi `-- --normalize` per normalizzare il volume a -14 LUFS e convertire in MP3 160 kbps).*
3. Il file `manifest.json` verrà aggiornato automaticamente e il gioco userà la tua traccia locale al posto dello stream Apple/iTunes.
