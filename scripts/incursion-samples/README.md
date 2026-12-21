# Tra due mondi · Montaggio sonoro

Il mix usa 144 interventi ricavati da 57 campioni. I tempi sono misurati dal primo fotogramma, compresi il preludio e le sospensioni. Il sequencer della grafica resta indipendente. In riproduzione dal vivo, i cambi di velocità della demo, la pausa, il ritorno alla scheda e l’attivazione tardiva dell’audio agiscono sulle due tracce insieme.

## Rigenerare le tracce

Servono Python 3 con NumPy e SoundFile e il comando `ffmpeg` nel PATH. Dalla radice del progetto, per ricostruire i soli effetti eseguire

```sh
python scripts/incursion-mix.py
```

Il comando scrive `public/assets/cinematics/golden-void/scape.mp3` e, in `.cache/sentry-sound/`, il master `effects.wav` e la lista `cues.json`. Ogni riga riporta in ordine il tempo iniziale in secondi, il campione, il livello, la velocità e la posizione stereo. Una coppia di posizioni indica un movimento.

Per riprodurre anche il montaggio musicale, passare il percorso della copia locale di “Do I Wanna Know?” degli Arctic Monkeys. I tagli sono specifici per l’MP3 da 4 minuti e 36 secondi usato per questa versione.

```sh
python scripts/incursion-mix.py "Arctic Monkeys - Do I Wanna Know (Lyrics).mp3"
```

Vengono creati anche `music.wav` e `mix.wav` nella stessa cache, e `src/vfx/cinematics/incursion/local/sentry-score.mp3` per il sito. Il montaggio passa dall’introduzione al finale strumentale subito prima del contatto. La chitarra chiude sull’arrivo della carta. I WAV stereo a 48 kHz e 24 bit durano 40 s e partono dal fotogramma zero. I due MP3 per il sito hanno guadagni compensati per i rispettivi controlli di volume e durano 39,20 s.

Il repository contiene le due tracce da 39,20 s pronte per il sito. Vite include il montaggio strumentale nella build. Il file musicale integrale e i WAV di lavorazione restano sul computer di chi esegue il montaggio. La generazione dei soli effetti lascia intatta la traccia musicale.

## Registrazioni

- [Sette registrazioni di scena](../../public/assets/cinematics/golden-void/CREDITS.md) per vento, tessuto, pelle, battito, acqua, scarica e frana. Per rigenerare questi estratti usare `node scripts/incursion-foley.mjs`.
- [Effetti dell’Archivio](../../public/assets/sfx/CREDITS.md) e librerie di [oggetti](../../public/assets/entrances/objects/credits.json), [elementi](../../public/assets/entrances/elements/credits.json) e [azioni](../../public/assets/entrances/action/credits.json).
- Le tre prese vocali senza parole qui incluse derivano dalle due registrazioni Freesound sotto licenza [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) indicate nella tabella. Gli estratti sono mono a 48 kHz, in formato FLAC a 16 bit.

| Estratto | Registrazione | Inizio | Durata | Trattamento |
| --- | --- | ---: | ---: | --- |
| inhale.flac | [Male Breathing Exhale Grunts.wav · gtrempe](https://freesound.org/people/gtrempe/sounds/444726/) | 29,282 s | 1,124 s | Passa-alto a 102 Hz, +26 dB |
| exhale.flac | [01 - Exhale male - effort.wav · 14GPanskaMuzatko_Matej](https://freesound.org/people/14GPanskaMuzatko_Matej/sounds/419779/) | 0,638 s | 1,017 s | Passa-alto a 84 Hz |
| strain.flac | [01 - Exhale male - effort.wav · 14GPanskaMuzatko_Matej](https://freesound.org/people/14GPanskaMuzatko_Matej/sounds/419779/) | 3,430 s | 1,430 s | Passa-alto a 84 Hz |
