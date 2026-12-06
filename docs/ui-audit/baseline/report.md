# UI audit — 2026-12-06T21:15:24.869Z

Base: `http://127.0.0.1:5199` · viewport: 1280x720, 1366x768, 1920x1080, 2560x1440, 3440x1440, tablet-1180x820 · run: normal, worst, online · ◆ = fase di decisione

Contenuto caso peggiore: nomi giocatore `WWWWWWWWWWWWWWWW` / `MMMMMMMMMMMMMMMM`; squadra Sonic the Hedgehog · Sonic the Hedgehog (mythic); Saber (Artoria Pendragon) · Fate (rare); Sekiro · Sekiro: Shadows Die Twice (epic); Shadow the Hedgehog · Sonic the Hedgehog (epic); Squirrel Girl · Squirrel Girl (common); Scarlet Witch · Avengers (mythic); Thanos · Avengers (mythic); sinergie (11): ASCENSIONE MEME, DEICIDI, AVENGERS, SONIC THE HEDGEHOG, PARADOSSO, UNIVERSO MARVEL, ALLINEAMENTO COSMICO, SCIA CINETICA, ZONA GRIGIA, ETERNI, SCUOLA DELLA LAMA; modificatore `cult-chaos`.

### Copertura HUD (% schermo, inchiostro reale)

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 32.2 | 28.2 | 22.9 | 16.9 | 12.6 | 30.7 |
| normal / lobby-form | 32.5 | 28.5 | 23 | 17.1 | 12.7 | 31.5 |
| normal / gallery-grid | 29.4 | 27.4 | 24.9 | 21.4 | 15.9 | 31.8 |
| normal / gallery-detail | 29.4 | 27.4 | 24.9 | 21.4 | 15.9 | 31.8 |
| normal / modifier | 31.8 | 29 | 19.3 | 12.8 | 9.5 | 29.8 |
| normal / turn-banner | 30.5 | 28.2 | 21.9 | 16 | 11.9 | 28.3 |
| normal / mythic | 31.5 | 29.5 | 22.1 | 16 | 12.2 | 28.3 |
| normal / dossier-p1-early ◆ | 25.6 | 24 | 17.5 | 12.4 | 9.3 | 22.6 |
| normal / dossier-hover ◆ | 25.6 | 24 | 17.5 | 12.4 | 9.3 | 22.6 |
| normal / dossier-p2-early ◆ | 25.7 | 24 | 18.3 | 13.2 | 9.8 | 24 |
| normal / quit | 42.8 | 39.1 | 26.1 | 17.9 | 13.3 | 39.9 |
| normal / dossier-late ◆ | 27.6 | 25.8 | 18.5 | 13.2 | 9.8 | 24.5 |
| normal / dossier-p2-late ◆ | 29.5 | 25.9 | 18.7 | 13.3 | 9.9 | 26.1 |
| normal / swap ◆ | 27.6 | 26.3 | 18.4 | 13.3 | 9.9 | 24.6 |
| normal / swap-picks ◆ | 27.6 | 26.3 | 18.4 | 13.3 | 9.9 | 24.6 |
| normal / showdown | 25 | 23.4 | 18.3 | 13.3 | 9.9 | 26.9 |
| normal / victory ◆ | 26.5 | 24.6 | 18.4 | 13.3 | 9.9 | 25.3 |
| worst / title | 32.2 | 28.2 | 22.9 | 16.9 | 12.6 | 30.7 |
| worst / lobby-form | 32.5 | 28.5 | 23 | 17.1 | 12.7 | 31.5 |
| worst / gallery-detail | 29.4 | 27.4 | 24.9 | 21.4 | 15.9 | 31.8 |
| worst / modifier | 24.7 | 22.8 | 19.9 | 13.4 | 10 | 23.2 |
| worst / turn-banner | 34.6 | 32.5 | 23.9 | 17.4 | 12.9 | 32.4 |
| worst / mythic | 34.6 | 32.5 | 23.9 | 17.4 | 12.9 | 32.4 |
| worst / dossier-p1-early ◆ | 28.2 | 26.7 | 19 | 13.7 | 10.2 | 26.3 |
| worst / dossier-hover ◆ | 28.2 | 26.7 | 19 | 13.7 | 10.2 | 26.3 |
| worst / dossier-p2-early ◆ | 28.2 | 26.7 | 19 | 13.7 | 10.2 | 26.3 |
| worst / quit | 45.4 | 41.7 | 29.6 | 19.7 | 14.7 | 40.9 |
| worst / dossier-late ◆ | 29.5 | 27.9 | 21.3 | 15.5 | 11.5 | 27.6 |
| worst / dossier-p2-late ◆ | 29.5 | 27.9 | 21.3 | 15.5 | 11.5 | 27.6 |
| worst / swap ◆ | 28.7 | 27.7 | 21.5 | 14.1 | 10.5 | 25.6 |
| worst / swap-picks ◆ | 28.7 | 27.7 | 21.5 | 14.1 | 10.5 | 25.6 |
| worst / showdown | 21.8 | 20.9 | 16.1 | 11.7 | 8.7 | 20.9 |
| worst / sudden | 33.3 | 32.8 | 27.1 | 21.4 | 14.9 | 31.3 |
| worst / victory ◆ | 25.1 | 24.1 | 20.6 | 17.9 | 17.1 | 22.6 |
| online / lobby-waiting | 39 | 34.2 | 27.4 | 20.3 | 15.1 | 36.8 |
| online / online-dossier ◆ | 29.4 | 27.1 | 19.7 | 14.1 | 10.8 | 28.4 |
| online / online-warn ◆ | 27.9 | 25.8 | 18.5 | 13.2 | 9.8 | 26.1 |
| online / online-remote | 32.5 | 29.8 | 23.6 | 17.7 | 13.2 | 31.6 |
| online / online-notice | 49.6 | 44.8 | 35.6 | 25.2 | 18.8 | 48.3 |

### Tavolo coperto dall’HUD (% della sagoma proiettata del tavolo)

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 11 | 9.5 | 7.2 | 4.9 | 3.7 | 10.5 |
| normal / lobby-form | 12.3 | 10.5 | 7.8 | 5.3 | 3.1 | 12.7 |
| normal / gallery-grid | 31.3 | 24.5 | 22.2 | 19 | 12.6 | 30.3 |
| normal / gallery-detail | 29.6 | 23.2 | 21.1 | 18 | 10.8 | 28.9 |
| normal / modifier | 30.6 | 25.8 | 16.2 | 10.5 | 8.6 | 27.5 |
| normal / turn-banner | 9.8 | 7.6 | 5.1 | 0.1 | 0 | 0.1 |
| normal / mythic | 27.8 | 29.5 | 21.7 | 15.4 | 13.1 | 25.9 |
| normal / dossier-p1-early ◆ | 0 | 8.5 | 4.2 | 0.1 | 0 | 0.1 |
| normal / dossier-hover ◆ | 10.2 | 8.5 | 4.2 | 0.1 | 0 | 0.1 |
| normal / dossier-p2-early ◆ | 10.2 | 8.5 | 5.8 | 1 | 0.9 | 0.1 |
| normal / quit | 42.8 | 37.1 | 20.6 | 10.9 | 10.8 | 37.3 |
| normal / dossier-late ◆ | 12 | 10.1 | 4.6 | 0.5 | 0 | 1.7 |
| normal / dossier-p2-late ◆ | 15.4 | 10.3 | 4.8 | 0.5 | 0 | 2 |
| normal / swap ◆ | 4 | 13.1 | 6 | 1.4 | 0 | 3.7 |
| normal / swap-picks ◆ | 14.1 | 13.1 | 6 | 1.4 | 0 | 3.7 |
| normal / showdown | 18.7 | 16 | 12 | 8.4 | 6.2 | 22.1 |
| normal / victory ◆ | 24.1 | 20.7 | 13 | 6.2 | 4.7 | 20.3 |
| worst / title | 11 | 9.5 | 7.2 | 4.9 | 3.7 | 10.5 |
| worst / lobby-form | 12.3 | 10.5 | 7.8 | 5.3 | 3.1 | 12.7 |
| worst / gallery-detail | 30.2 | 23.6 | 21.4 | 18.3 | 10.5 | 29.3 |
| worst / modifier | 21.4 | 18.1 | 16.7 | 10.8 | 9 | 19.3 |
| worst / turn-banner | 16.1 | 11.1 | 5 | 0.1 | 0 | 1 |
| worst / mythic | 30.6 | 33.1 | 23.6 | 16.6 | 14.1 | 31.4 |
| worst / dossier-p1-early ◆ | 0 | 11.8 | 5.7 | 0.9 | 0.9 | 2.2 |
| worst / dossier-hover ◆ | 13.3 | 11.8 | 5.7 | 0.9 | 0.9 | 2.2 |
| worst / dossier-p2-early ◆ | 13.1 | 11.8 | 5.9 | 1 | 0.9 | 2.4 |
| worst / quit | 45.9 | 40.4 | 25.9 | 12.3 | 12.2 | 37.3 |
| worst / dossier-late ◆ | 12.9 | 11.5 | 7.7 | 1.8 | 0.9 | 2.6 |
| worst / dossier-p2-late ◆ | 13.1 | 11.5 | 7.7 | 1.8 | 0.9 | 2.7 |
| worst / swap ◆ | 4.2 | 13.7 | 10 | 1.6 | 0 | 4 |
| worst / swap-picks ◆ | 14.2 | 13.7 | 10 | 1.6 | 0 | 4 |
| worst / showdown | 14.4 | 12.5 | 8.7 | 5.9 | 4.4 | 13.8 |
| worst / sudden | 28.2 | 25.3 | 20.5 | 16.2 | 10.6 | 25.7 |
| worst / victory ◆ | 6.7 | 6.3 | 3.9 | 1.6 | 0.8 | 3.5 |
| online / lobby-waiting | 24.8 | 21.3 | 16.2 | 11.2 | 6.3 | 24.1 |
| online / online-dossier ◆ | 10.4 | 8.5 | 3.5 | 0.1 | 0 | 1.7 |
| online / online-warn ◆ | 12.2 | 10 | 4.6 | 0.8 | 0 | 1.7 |
| online / online-remote | 10.7 | 8.7 | 5.8 | 0.8 | 0 | 3.1 |
| online / online-notice | 43.2 | 37.3 | 28.6 | 15 | 14.2 | 42.5 |

### Target 3D attivi coperti (max % su un target)

Target: slot liberi del giocatore di turno + piedistallo + lastra (draft); i 7 slot di chi scambia (swap); le due lastre (duello).

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 0 | 0 | 0 | 0 | 0 | 0.3 |
| normal / lobby-form | · | · | · | · | · | · |
| normal / gallery-grid | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / gallery-detail | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / modifier | 100 | 100 | 100 | 98 | 98 | 100 |
| normal / turn-banner | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / mythic | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-p1-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-hover ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-p2-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / quit | 100 | 100 | 84.1 | 55.6 | 55.6 | 100 |
| normal / dossier-late ◆ | 3.1 | 9.1 | 0 | 0 | 0 | 0 |
| normal / dossier-p2-late ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / swap ◆ | 8.5 | 29.9 | 6.1 | 0 | 0 | 11.7 |
| normal / swap-picks ◆ | 14.8 | 29.8 | 6.1 | 0 | 0 | 11.5 |
| normal / showdown | 33.7 | 30.1 | 22.3 | 14.5 | 14.5 | 45.5 |
| normal / victory ◆ | · | · | · | · | · | · |
| worst / title | 0 | 0 | 0 | 0 | 0 | 0.3 |
| worst / lobby-form | · | · | · | · | · | · |
| worst / gallery-detail | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / modifier | 100 | 100 | 100 | 100 | 100 | 100 |
| worst / turn-banner | 34.8 | 0 | 0 | 0 | 0 | 0 |
| worst / mythic | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p1-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-hover ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p2-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / quit | 100 | 100 | 84.1 | 55.6 | 55.6 | 100 |
| worst / dossier-late ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p2-late ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / swap ◆ | 5.4 | 29 | 5.9 | 0 | 0 | 8.9 |
| worst / swap-picks ◆ | 12.7 | 29 | 6.1 | 0 | 0 | 8.9 |
| worst / showdown | 1.9 | 1 | 0 | 0 | 0 | 1.4 |
| worst / sudden | 29.6 | 37.4 | 33.6 | 29.9 | 26.8 | 30.9 |
| worst / victory ◆ | · | · | · | · | · | · |
| online / lobby-waiting | · | · | · | · | · | · |
| online / online-dossier ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-warn ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-remote | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-notice | · | · | · | · | · | · |

### Collisioni tra pannelli (coppie con > 64 px²)

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / lobby-form | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / gallery-grid | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / gallery-detail | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / modifier | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / turn-banner | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / mythic | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-p1-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-hover ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-p2-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / quit | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-late ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-p2-late ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / swap ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / swap-picks ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / showdown | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / victory ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / title | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / lobby-form | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / gallery-detail | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / modifier | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / turn-banner | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / mythic | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p1-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-hover ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p2-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / quit | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-late ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p2-late ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / swap ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / swap-picks ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / showdown | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / sudden | 2 (2240 px²) | 0 | 0 | 0 | 0 | 0 |
| worst / victory ◆ | 2 (20336 px²) | 2 (28832 px²) | 3 (59584 px²) | 2 (80112 px²) | 2 (52560 px²) | 2 (20336 px²) |
| online / lobby-waiting | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-dossier ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-warn ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-remote | 2 (8528 px²) | 2 (10192 px²) | 2 (10880 px²) | 2 (640 px²) | 0 | 3 (8528 px²) |
| online / online-notice | 2 (8528 px²) | 2 (10192 px²) | 2 (10880 px²) | 2 (640 px²) | 0 | 3 (8528 px²) |

### Testi sotto soglia (n · px minimo)

Soglie: label maiuscole mono/condensed 11 px, testo da leggere 12 px.

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 13 · 7.8 | 13 · 7.8 | 13 · 10 | 4 · 11.5 | 4 · 11.5 | 13 · 7.8 |
| normal / lobby-form | 13 · 7.8 | 13 · 7.8 | 12 · 10 | 5 · 11.5 | 5 · 11.5 | 13 · 7.8 |
| normal / gallery-grid | 30 · 7.8 | 30 · 7.8 | 26 · 9.5 | 10 · 9.5 | 10 · 9.5 | 34 · 7.8 |
| normal / gallery-detail | 38 · 7.8 | 46 · 7.8 | 37 · 9.5 | 9 · 9.5 | 9 · 9.5 | 46 · 7.8 |
| normal / modifier | 57 · 7.8 | 57 · 7.8 | 15 · 10 | 0 · 11.5 | 0 · 11.5 | 57 · 7.8 |
| normal / turn-banner | 70 · 6.6 | 70 · 6.6 | 26 · 8.5 | 3 · 9.8 | 3 · 9.8 | 70 · 6.6 |
| normal / mythic | 69 · 6.6 | 69 · 6.6 | 26 · 8.5 | 4 · 9.8 | 4 · 9.8 | 69 · 6.6 |
| normal / dossier-p1-early ◆ | 84 · 6.6 | 84 · 6.6 | 40 · 8.5 | 12 · 9.8 | 12 · 9.8 | 84 · 6.6 |
| normal / dossier-hover ◆ | 84 · 6.6 | 84 · 6.6 | 40 · 8.5 | 12 · 9.8 | 12 · 9.8 | 84 · 6.6 |
| normal / dossier-p2-early ◆ | 85 · 6.6 | 85 · 6.6 | 40 · 8.5 | 12 · 9.8 | 12 · 9.8 | 85 · 6.6 |
| normal / quit | 96 · 6.6 | 96 · 6.6 | 48 · 8.5 | 14 · 9.8 | 14 · 9.8 | 96 · 6.6 |
| normal / dossier-late ◆ | 116 · 6.6 | 116 · 6.6 | 62 · 8.5 | 27 · 9.8 | 27 · 9.8 | 116 · 6.6 |
| normal / dossier-p2-late ◆ | 121 · 6.6 | 121 · 6.6 | 66 · 8.5 | 30 · 9.8 | 30 · 9.8 | 121 · 6.6 |
| normal / swap ◆ | 144 · 7 | 144 · 7 | 85 · 9 | 42 · 10.4 | 42 · 10.4 | 144 · 7 |
| normal / swap-picks ◆ | 146 · 7 | 146 · 7 | 87 · 9 | 42 · 10.4 | 42 · 10.4 | 146 · 7 |
| normal / showdown | 116 · 7.4 | 116 · 7.4 | 59 · 9.5 | 26 · 10.9 | 26 · 10.9 | 116 · 7.4 |
| normal / victory ◆ | 137 · 7.4 | 137 · 7.4 | 72 · 9.5 | 26 · 10.9 | 26 · 10.9 | 137 · 7.4 |
| worst / title | 13 · 7.8 | 13 · 7.8 | 13 · 10 | 4 · 11.5 | 4 · 11.5 | 13 · 7.8 |
| worst / lobby-form | 13 · 7.8 | 13 · 7.8 | 12 · 10 | 5 · 11.5 | 5 · 11.5 | 13 · 7.8 |
| worst / gallery-detail | 46 · 7.8 | 46 · 7.8 | 41 · 9.5 | 9 · 9.5 | 9 · 9.5 | 46 · 7.8 |
| worst / modifier | 57 · 7.8 | 57 · 7.8 | 15 · 10 | 0 · 11.5 | 0 · 11.5 | 57 · 7.8 |
| worst / turn-banner | 70 · 6.6 | 70 · 6.6 | 26 · 8.5 | 5 · 9.8 | 5 · 9.8 | 70 · 6.6 |
| worst / mythic | 69 · 6.6 | 69 · 6.6 | 26 · 8.5 | 5 · 9.8 | 5 · 9.8 | 69 · 6.6 |
| worst / dossier-p1-early ◆ | 84 · 6.6 | 84 · 6.6 | 40 · 8.5 | 12 · 9.8 | 12 · 9.8 | 84 · 6.6 |
| worst / dossier-hover ◆ | 84 · 6.6 | 84 · 6.6 | 40 · 8.5 | 12 · 9.8 | 12 · 9.8 | 84 · 6.6 |
| worst / dossier-p2-early ◆ | 85 · 6.6 | 85 · 6.6 | 40 · 8.5 | 12 · 9.8 | 12 · 9.8 | 85 · 6.6 |
| worst / quit | 88 · 6.6 | 88 · 6.6 | 40 · 8.5 | 12 · 9.8 | 12 · 9.8 | 88 · 6.6 |
| worst / dossier-late ◆ | 127 · 6.6 | 127 · 6.6 | 73 · 8.5 | 36 · 9.8 | 36 · 9.8 | 127 · 6.6 |
| worst / dossier-p2-late ◆ | 129 · 6.6 | 129 · 6.6 | 74 · 8.5 | 36 · 9.8 | 36 · 9.8 | 129 · 6.6 |
| worst / swap ◆ | 147 · 7 | 147 · 7 | 88 · 9 | 44 · 10.4 | 44 · 10.4 | 147 · 7 |
| worst / swap-picks ◆ | 149 · 7 | 149 · 7 | 90 · 9 | 44 · 10.4 | 44 · 10.4 | 149 · 7 |
| worst / showdown | 120 · 7.4 | 120 · 7.4 | 62 · 9.5 | 28 · 10.9 | 28 · 10.9 | 120 · 7.4 |
| worst / sudden | 130 · 7.4 | 130 · 7.4 | 60 · 9.5 | 29 · 10.9 | 29 · 10.9 | 130 · 7.4 |
| worst / victory ◆ | 126 · 7.4 | 128 · 7.4 | 63 · 9.5 | 28 · 10.9 | 28 · 10.9 | 126 · 7.4 |
| online / lobby-waiting | 12 · 7.8 | 12 · 7.8 | 9 · 10 | 6 · 11.5 | 6 · 11.5 | 12 · 7.8 |
| online / online-dossier ◆ | 85 · 6.6 | 85 · 6.6 | 41 · 8.5 | 12 · 9.8 | 13 · 9.8 | 86 · 6.6 |
| online / online-warn ◆ | 85 · 6.6 | 85 · 6.6 | 41 · 8.5 | 13 · 9.8 | 13 · 9.8 | 85 · 6.6 |
| online / online-remote | 79 · 6.6 | 79 · 6.6 | 35 · 8.5 | 5 · 9.8 | 5 · 9.8 | 79 · 6.6 |
| online / online-notice | 81 · 6.6 | 81 · 6.6 | 36 · 8.5 | 4 · 9.8 | 4 · 9.8 | 81 · 6.6 |

### Contrasto < 4,5:1 sul render (n · p10 minimo)

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 4 · 3.4 | 2 · 3.79 | 1 · 4.4 | 0 · 4.83 | 0 · 5.63 | 2 · 2.8 |
| normal / lobby-form | 3 · 2.06 | 5 · 2.06 | 4 · 2.05 | 4 · 1.76 | 4 · 2.05 | 4 · 1.61 |
| normal / gallery-grid | 1 · 2.33 | 1 · 2.33 | 1 · 2.35 | 0 · 4.69 | 0 · 4.75 | 1 · 2.33 |
| normal / gallery-detail | 1 · 2.33 | 1 · 2.35 | 1 · 2.35 | 0 · 4.65 | 0 · 4.5 | 1 · 2.33 |
| normal / modifier | 14 · 2.14 | 14 · 2.15 | 14 · 2.15 | 14 · 2.14 | 15 · 2.13 | 15 · 2.15 |
| normal / turn-banner | 15 · 2.08 | 15 · 2.08 | 17 · 2.08 | 15 · 2.08 | 15 · 2.08 | 16 · 2.08 |
| normal / mythic | 16 · 2.17 | 16 · 2.17 | 17 · 2.17 | 19 · 2.18 | 19 · 2.18 | 16 · 1.79 |
| normal / dossier-p1-early ◆ | 16 · 2.08 | 14 · 2.08 | 15 · 2.09 | 14 · 2.08 | 14 · 2.12 | 14 · 2.08 |
| normal / dossier-hover ◆ | 15 · 2.08 | 16 · 2.08 | 15 · 2.08 | 15 · 2.09 | 15 · 2.08 | 15 · 2.08 |
| normal / dossier-p2-early ◆ | 16 · 2.09 | 16 · 2.09 | 16 · 2.09 | 15 · 2.09 | 16 · 2.09 | 16 · 2.09 |
| normal / quit | 19 · 2.1 | 18 · 2.1 | 18 · 2.1 | 18 · 2.1 | 18 · 2.1 | 18 · 2.1 |
| normal / dossier-late ◆ | 21 · 2.09 | 21 · 2.09 | 20 · 2.08 | 21 · 2.08 | 20 · 2.08 | 20 · 2.08 |
| normal / dossier-p2-late ◆ | 23 · 2.08 | 21 · 2.09 | 22 · 2.08 | 21 · 2.11 | 21 · 2.08 | 21 · 2.08 |
| normal / swap ◆ | 8 · 1.55 | 7 · 1.6 | 9 · 1.63 | 8 · 1.62 | 8 · 1.57 | 7 · 1.63 |
| normal / swap-picks ◆ | 8 · 2.65 | 7 · 2.92 | 9 · 2.61 | 8 · 2.87 | 8 · 2.92 | 7 · 2.65 |
| normal / showdown | 18 · 1.45 | 18 · 1.43 | 18 · 1.42 | 18 · 1.42 | 17 · 1.39 | 18 · 1.45 |
| normal / victory ◆ | 43 · 1.82 | 43 · 1.85 | 43 · 1.84 | 42 · 1.84 | 42 · 1.87 | 44 · 1.85 |
| worst / title | 4 · 3.4 | 2 · 3.8 | 1 · 4.4 | 0 · 4.83 | 0 · 5.63 | 2 · 2.82 |
| worst / lobby-form | 2 · 2.06 | 4 · 2.06 | 3 · 2.06 | 3 · 1.76 | 3 · 2.05 | 3 · 1.61 |
| worst / gallery-detail | 1 · 2.33 | 1 · 2.33 | 1 · 2.35 | 0 · 4.74 | 0 · 4.75 | 1 · 2.33 |
| worst / modifier | 14 · 2.12 | 14 · 2.12 | 14 · 2.11 | 14 · 2.11 | 15 · 2.11 | 15 · 2.11 |
| worst / turn-banner | 14 · 1.16 | 13 · 2.08 | 13 · 2.08 | 13 · 2.08 | 13 · 2.08 | 14 · 2.08 |
| worst / mythic | 16 · 2.16 | 16 · 2.16 | 18 · 2.16 | 18 · 2.17 | 18 · 2.18 | 18 · 1.84 |
| worst / dossier-p1-early ◆ | 17 · 1.57 | 17 · 2.08 | 14 · 2.08 | 14 · 2.08 | 14 · 2.08 | 15 · 2.08 |
| worst / dossier-hover ◆ | 18 · 2.08 | 17 · 2.08 | 15 · 2.08 | 15 · 2.09 | 16 · 2.08 | 15 · 2.08 |
| worst / dossier-p2-early ◆ | 17 · 2.09 | 17 · 2.08 | 14 · 2.08 | 14 · 2.08 | 14 · 2.08 | 14 · 2.08 |
| worst / quit | 16 · 2.1 | 16 · 2.1 | 16 · 2.1 | 16 · 2.1 | 17 · 2.1 | 16 · 2.1 |
| worst / dossier-late ◆ | 23 · 2.09 | 22 · 2.09 | 23 · 2.09 | 22 · 2.09 | 23 · 2.09 | 24 · 2.09 |
| worst / dossier-p2-late ◆ | 24 · 2.09 | 24 · 2.09 | 24 · 2.09 | 24 · 2.09 | 24 · 2.09 | 24 · 2.09 |
| worst / swap ◆ | 7 · 1.58 | 8 · 1.58 | 8 · 1.61 | 8 · 1.61 | 7 · 1.58 | 8 · 1.59 |
| worst / swap-picks ◆ | 7 · 2.68 | 8 · 2.9 | 8 · 2.79 | 8 · 4.31 | 8 · 4.18 | 8 · 2.92 |
| worst / showdown | 14 · 1.36 | 14 · 1.3 | 13 · 1.27 | 13 · 1.25 | 13 · 1.14 | 14 · 1.33 |
| worst / sudden | 14 · 1.23 | 12 · 1.25 | 12 · 1.2 | 12 · 1.17 | 12 · 1.37 | 13 · 1.54 |
| worst / victory ◆ | 7 · 1.83 | 9 · 1 | 12 · 1 | 12 · 1 | 7 · 1.82 | 7 · 1.89 |
| online / lobby-waiting | 1 · 3.21 | 1 · 3.58 | 0 · 5.01 | 0 · 5.03 | 1 · 4.27 | 1 · 2.45 |
| online / online-dossier ◆ | 16 · 1.63 | 16 · 1.82 | 15 · 2.08 | 16 · 2.08 | 15 · 1.97 | 16 · 1.83 |
| online / online-warn ◆ | 14 · 2.08 | 14 · 2.08 | 15 · 2.08 | 14 · 2.08 | 14 · 2.08 | 14 · 2.09 |
| online / online-remote | 17 · 1.92 | 17 · 1.9 | 18 · 1.82 | 17 · 2.08 | 18 · 1.51 | 18 · 1.92 |
| online / online-notice | 18 · 2.1 | 18 · 2.1 | 18 · 2.1 | 18 · 2.1 | 18 · 2.1 | 18 · 2.1 |

### Testi troncati / tagliati

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / lobby-form | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / gallery-grid | 0 | 0 | 0 | 0 | 0 | 4 |
| normal / gallery-detail | 0 | 0 | 0 | 4 | 4 | 0 |
| normal / modifier | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / turn-banner | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / mythic | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-p1-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-hover ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-p2-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / quit | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / dossier-late ◆ | 6 | 0 | 0 | 0 | 0 | 6 |
| normal / dossier-p2-late ◆ | 8 | 0 | 0 | 0 | 0 | 8 |
| normal / swap ◆ | 8 | 0 | 0 | 0 | 0 | 8 |
| normal / swap-picks ◆ | 8 | 0 | 0 | 0 | 0 | 8 |
| normal / showdown | 8 | 0 | 0 | 0 | 0 | 8 |
| normal / victory ◆ | 8 | 0 | 0 | 0 | 0 | 8 |
| worst / title | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / lobby-form | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / gallery-detail | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / modifier | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / turn-banner | 2 | 0 | 0 | 0 | 0 | 2 |
| worst / mythic | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p1-early ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-hover ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / dossier-p2-early ◆ | 2 | 0 | 0 | 0 | 0 | 2 |
| worst / quit | 4 | 0 | 0 | 0 | 0 | 4 |
| worst / dossier-late ◆ | 16 | 8 | 8 | 8 | 8 | 16 |
| worst / dossier-p2-late ◆ | 18 | 8 | 8 | 8 | 8 | 18 |
| worst / swap ◆ | 20 | 8 | 8 | 8 | 8 | 20 |
| worst / swap-picks ◆ | 20 | 8 | 8 | 8 | 8 | 20 |
| worst / showdown | 20 | 8 | 8 | 8 | 8 | 20 |
| worst / sudden | 20 | 8 | 8 | 8 | 8 | 20 |
| worst / victory ◆ | 21 | 9 | 12 | 9 | 9 | 21 |
| online / lobby-waiting | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-dossier ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-warn ◆ | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-remote | 1 | 0 | 0 | 0 | 0 | 1 |
| online / online-notice | 1 | 0 | 0 | 0 | 0 | 1 |

### Informazioni duplicate tra pannelli

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / lobby-form | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / gallery-grid | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / gallery-detail | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / modifier | 0 | 0 | 0 | 0 | 0 | 0 |
| normal / turn-banner | 7 | 7 | 7 | 7 | 7 | 7 |
| normal / mythic | 7 | 7 | 7 | 7 | 7 | 7 |
| normal / dossier-p1-early ◆ | 7 | 7 | 7 | 7 | 7 | 7 |
| normal / dossier-hover ◆ | 7 | 7 | 7 | 7 | 7 | 7 |
| normal / dossier-p2-early ◆ | 7 | 7 | 7 | 7 | 7 | 7 |
| normal / quit | 8 | 8 | 8 | 8 | 8 | 8 |
| normal / dossier-late ◆ | 12 | 12 | 12 | 12 | 12 | 12 |
| normal / dossier-p2-late ◆ | 12 | 12 | 12 | 12 | 12 | 12 |
| normal / swap ◆ | 14 | 14 | 14 | 14 | 14 | 14 |
| normal / swap-picks ◆ | 14 | 14 | 14 | 14 | 14 | 14 |
| normal / showdown | 2 | 2 | 2 | 2 | 2 | 2 |
| normal / victory ◆ | 9 | 9 | 9 | 9 | 9 | 9 |
| worst / title | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / lobby-form | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / gallery-detail | 0 | 0 | 0 | 0 | 0 | 0 |
| worst / modifier | 2 | 2 | 2 | 2 | 2 | 2 |
| worst / turn-banner | 10 | 10 | 10 | 10 | 10 | 10 |
| worst / mythic | 9 | 9 | 9 | 9 | 9 | 9 |
| worst / dossier-p1-early ◆ | 9 | 9 | 9 | 9 | 9 | 9 |
| worst / dossier-hover ◆ | 9 | 9 | 9 | 9 | 9 | 9 |
| worst / dossier-p2-early ◆ | 10 | 10 | 10 | 10 | 10 | 10 |
| worst / quit | 10 | 10 | 10 | 10 | 10 | 10 |
| worst / dossier-late ◆ | 14 | 14 | 14 | 14 | 14 | 14 |
| worst / dossier-p2-late ◆ | 15 | 15 | 15 | 15 | 15 | 15 |
| worst / swap ◆ | 16 | 16 | 16 | 16 | 16 | 16 |
| worst / swap-picks ◆ | 16 | 16 | 16 | 16 | 16 | 16 |
| worst / showdown | 3 | 3 | 3 | 3 | 3 | 3 |
| worst / sudden | 3 | 3 | 3 | 3 | 3 | 3 |
| worst / victory ◆ | 2 | 3 | 5 | 9 | 9 | 2 |
| online / lobby-waiting | 0 | 0 | 0 | 0 | 0 | 0 |
| online / online-dossier ◆ | 9 | 9 | 9 | 9 | 9 | 9 |
| online / online-warn ◆ | 9 | 9 | 9 | 9 | 9 | 9 |
| online / online-remote | 8 | 8 | 8 | 8 | 8 | 8 |
| online / online-notice | 8 | 8 | 8 | 8 | 8 | 8 |

### Bersagli interattivi < 24 px (< 44 px)

| run / stato | 1280x720 | 1366x768 | 1920x1080 | 2560x1440 | 3440x1440 | tablet-1180x820 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal / title | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| normal / lobby-form | 3 (6) | 3 (6) | 3 (4) | 3 (4) | 3 (4) | 3 (6) |
| normal / gallery-grid | 12 (13) | 12 (13) | 12 (13) | 12 (13) | 12 (13) | 12 (13) |
| normal / gallery-detail | 12 (14) | 12 (14) | 12 (14) | 12 (14) | 12 (14) | 12 (14) |
| normal / modifier | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| normal / turn-banner | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| normal / mythic | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| normal / dossier-p1-early ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| normal / dossier-hover ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| normal / dossier-p2-early ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| normal / quit | 2 (5) | 2 (5) | 2 (5) | 2 (5) | 2 (5) | 2 (5) |
| normal / dossier-late ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| normal / dossier-p2-late ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| normal / swap ◆ | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) |
| normal / swap-picks ◆ | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) |
| normal / showdown | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| normal / victory ◆ | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) |
| worst / title | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| worst / lobby-form | 3 (6) | 3 (6) | 3 (4) | 3 (4) | 3 (4) | 3 (6) |
| worst / gallery-detail | 12 (14) | 12 (14) | 12 (14) | 12 (14) | 12 (14) | 12 (14) |
| worst / modifier | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| worst / turn-banner | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| worst / mythic | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| worst / dossier-p1-early ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| worst / dossier-hover ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| worst / dossier-p2-early ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| worst / quit | 2 (5) | 2 (5) | 2 (5) | 2 (5) | 2 (5) | 2 (5) |
| worst / dossier-late ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| worst / dossier-p2-late ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| worst / swap ◆ | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) |
| worst / swap-picks ◆ | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) | 2 (4) |
| worst / showdown | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| worst / sudden | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| worst / victory ◆ | 2 (2) | 2 (2) | 2 (3) | 2 (4) | 2 (4) | 2 (2) |
| online / lobby-waiting | 2 (5) | 2 (5) | 2 (5) | 2 (5) | 2 (5) | 2 (5) |
| online / online-dossier ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| online / online-warn ◆ | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |
| online / online-remote | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) | 2 (2) |
| online / online-notice | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) | 2 (3) |

### axe-core (1280×720)

- **normal/title**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/lobby-form**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/gallery-grid**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/gallery-detail**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/modifier**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/turn-banner**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/mythic**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/dossier-p1-early**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/dossier-hover**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/dossier-p2-early**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/quit**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/dossier-late**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/dossier-p2-late**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/swap**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/swap-picks**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/showdown**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **normal/victory**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/title**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/lobby-form**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/gallery-detail**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/modifier**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/turn-banner**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/mythic**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/dossier-p1-early**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/dossier-hover**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/dossier-p2-early**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/quit**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/dossier-late**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/dossier-p2-late**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/swap**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/swap-picks**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/showdown**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/sudden**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **worst/victory**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **online/lobby-waiting**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **online/online-dossier**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **online/online-warn**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **online/online-remote**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast
- **online/online-notice**: `label-content-name-mismatch` (serious, 1) · da verificare: color-contrast

### Tastiera (Tab ×10, 1280×720)

- **normal/title**: VERSUS // ARCHIVE — tavolo 3D (senza anello) → 012 giocatori · localestesso schermo → 021P vs CPUallenamento → 03Online · con un amicocodice stanza → 04Archive Gallerytutte le entrate → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → 012 giocatori · localestesso schermo
- **normal/lobby-form**: 01Crea una stanzaricevi un codice → Codice stanza (senza anello) → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → ← menu → ARCHIVISTA (senza anello) → 01Crea una stanzaricevi un codice → Codice stanza (senza anello)
- **normal/gallery-grid**: ← titolo esc → cerca nome, serie, tag… (senza anello) → Tutti → Anime → Game → Comic → Ogni rarità → CULT → RARE → EPIC
- **normal/dossier-p1-early**: ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Reroll ×1 R → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Reroll ×1 R → SFX · ON → Volume SFX
- **normal/quit**: Sì, torna al titolo → Continua ESC → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Reroll ×1 R → SFX · ON → Volume SFX → Sì, torna al titolo → Continua ESC → ∅
- **normal/swap**: ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Passa P → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Passa P → SFX · ON → Volume SFX
- **normal/victory**: ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Rivincita → Titolo → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Rivincita → Titolo
- **worst/title**: VERSUS // ARCHIVE — tavolo 3D (senza anello) → 012 giocatori · localestesso schermo → 021P vs CPUallenamento → 03Online · con un amicocodice stanza → 04Archive Gallerytutte le entrate → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → 012 giocatori · localestesso schermo
- **worst/lobby-form**: 01Crea una stanzaricevi un codice → Codice stanza (senza anello) → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → ← menu → ARCHIVISTA (senza anello) → 01Crea una stanzaricevi un codice → Codice stanza (senza anello)
- **worst/dossier-p1-early**: ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Reroll ×1 R → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Reroll ×1 R → SFX · ON → Volume SFX
- **worst/quit**: Sì, torna al titolo → Continua ESC → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Reroll ×1 R → SFX · ON → Volume SFX → Sì, torna al titolo → Continua ESC → ∅
- **worst/swap**: ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Passa P → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Passa P → SFX · ON → Volume SFX
- **worst/victory**: ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Rivincita → Titolo → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Rivincita → Titolo
- **online/lobby-waiting**: Copia link → Copia codice → Chiudi stanza → SFX · ON → Volume SFX → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → Copia link → Copia codice → Chiudi stanza
- **online/online-notice**: Torna al titolo → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → SFX · ON → Volume SFX → Torna al titolo → ∅ → VERSUS // ARCHIVE — tavolo 3D (senza anello) → SFX · ON → Volume SFX

## Dettagli (1280×720 e 3440×1440)

#### normal/title @ 1280x720 — copertura 32.2% · tavolo 11% · --va-s 0.780
- sotto soglia: title brand: “Draft comparativo multiv” 7.8px; title brand: “146 schede d'archivio — ” 7.8px; title menu: “01” 7.8px; title menu: “stesso schermo” 7.8px; title menu: “02” 7.8px; title menu: “allenamento” 7.8px; title menu: “03” 7.8px; title menu: “codice stanza” 7.8px; title menu: “04” 7.8px; title menu: “tutte le entrate” 7.8px; title foot: “7 categorie · 14 estrazi” 7.8px; title foot: “tastiera: 1–7 slot · R r” 7.8px; audio: “SFX · ON” 7.8px
- contrasto: title menu: “stesso schermo” 4.2:1; title menu: “allenamento” 3.4:1; title menu: “codice stanza” 4.12:1; title menu: “tutte le entrate” 3.73:1

#### normal/title @ 3440x1440 — copertura 12.6% · tavolo 3.7% · --va-s 1.150
- sotto soglia: title brand: “Draft comparativo multiv” 11.5px; title brand: “146 schede d'archivio — ” 11.5px; title foot: “7 categorie · 14 estrazi” 11.5px; title foot: “tastiera: 1–7 slot · R r” 11.5px

#### normal/lobby-form @ 1280x720 — copertura 32.5% · tavolo 12.3% · --va-s 0.780
- sotto soglia: title brand: “Draft comparativo multiv” 7.8px; title brand: “146 schede d'archivio — ” 7.8px; lobby: “Online · a distanza” 7.8px; lobby: “← menu” 7.8px; lobby: “Il tuo nome” 7.8px; lobby: “01” 7.8px; lobby: “ricevi un codice” 7.8px; lobby: “02” 7.8px; lobby: “Entra” 8.6px; lobby: “Ognuno gioca dal proprio” 7.8px; title foot: “7 categorie · 14 estrazi” 7.8px; title foot: “tastiera: 1–7 slot · R r” 7.8px; audio: “SFX · ON” 7.8px
- contrasto: lobby: “Entra” 2.06:1; lobby: “[placeholder] ARCHIVISTA” 2.12:1; lobby: “[placeholder] CODICE” 2.25:1

#### normal/lobby-form @ 3440x1440 — copertura 12.7% · tavolo 3.1% · --va-s 1.150
- sotto soglia: title brand: “Draft comparativo multiv” 11.5px; title brand: “146 schede d'archivio — ” 11.5px; lobby: “Ognuno gioca dal proprio” 11.5px; title foot: “7 categorie · 14 estrazi” 11.5px; title foot: “tastiera: 1–7 slot · R r” 11.5px
- contrasto: lobby: “Entra” 2.05:1; title foot: “tastiera: 1–7 slot · R r” 4.15:1; lobby: “[placeholder] ARCHIVISTA” 2.29:1; lobby: “[placeholder] CODICE” 2.26:1

#### normal/gallery-grid @ 1280x720 — copertura 29.4% · tavolo 31.3% · --va-s 0.780
- sotto soglia: gallery: “Archive Gallery” 7.8px; gallery: “← titolo” 7.8px; gallery: “esc” 7.8px; gallery: “Tutti” 9.5px; gallery: “Anime” 9.5px; gallery: “Game” 9.5px; gallery: “Comic” 9.5px; gallery: “Ogni rarità” 9.5px; gallery: “CULT” 9.5px; gallery: “RARE” 9.5px; gallery: “EPIC” 9.5px; gallery: “MYTHIC” 9.5px; gallery: “All Might” 10.5px; gallery: “RARE” 7.8px … (+16)
- contrasto: gallery: “[placeholder] cerca nome” 2.33:1

#### normal/gallery-grid @ 3440x1440 — copertura 15.9% · tavolo 12.6% · --va-s 1.150
- sotto soglia: gallery: “Tutti” 9.5px; gallery: “Anime” 9.5px; gallery: “Game” 9.5px; gallery: “Comic” 9.5px; gallery: “Ogni rarità” 9.5px; gallery: “CULT” 9.5px; gallery: “RARE” 9.5px; gallery: “EPIC” 9.5px; gallery: “MYTHIC” 9.5px; gallery: “Seleziona una scheda per” 11.5px

#### normal/gallery-detail @ 1280x720 — copertura 29.4% · tavolo 29.6% · --va-s 0.780
- sotto soglia: gallery: “Archive Gallery” 7.8px; gallery: “← titolo” 7.8px; gallery: “esc” 7.8px; gallery: “Tutti” 9.5px; gallery: “Anime” 9.5px; gallery: “Game” 9.5px; gallery: “Comic” 9.5px; gallery: “Ogni rarità” 9.5px; gallery: “CULT” 9.5px; gallery: “RARE” 9.5px; gallery: “EPIC” 9.5px; gallery: “MYTHIC” 9.5px; gallery: “All Might” 10.5px; gallery: “RARE” 7.8px … (+24)
- contrasto: gallery: “[placeholder] cerca nome” 2.33:1

#### normal/gallery-detail @ 3440x1440 — copertura 15.9% · tavolo 10.8% · --va-s 1.150
- sotto soglia: gallery: “Tutti” 9.5px; gallery: “Anime” 9.5px; gallery: “Game” 9.5px; gallery: “Comic” 9.5px; gallery: “Ogni rarità” 9.5px; gallery: “CULT” 9.5px; gallery: “RARE” 9.5px; gallery: “EPIC” 9.5px; gallery: “MYTHIC” 9.5px
- troncati: gallery: “RARE” (tagliato); gallery: “MYTHIC” (tagliato)

#### normal/modifier @ 1280x720 — copertura 31.8% · tavolo 30.6% · --va-s 0.780
- target coperti: pedestal 100% (modal 20528px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+43)
- contrasto: ledger P1: “— vuoto —” 2.14:1; ledger P1: “— vuoto —” 2.15:1; ledger P2: “— vuoto —” 2.15:1 … (+2)

#### normal/modifier @ 3440x1440 — copertura 9.5% · tavolo 8.6% · --va-s 1.150
- target coperti: pedestal 98% (modal 76368px²)
- contrasto: ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.14:1; ledger P2: “— vuoto —” 2.13:1; ledger P2: “— vuoto —” 2.14:1; ledger P2: “— vuoto —” 2.15:1; help: “2 GIOCATORI · archivio #” 3.85:1 … (+3)

#### normal/turn-banner @ 1280x720 — copertura 30.5% · tavolo 9.8% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 02/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “Satoru Gojo” 10.1px … (+56)
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.09:1; dossier: “Marvel” 4.11:1; dossier: “Anti-Hero” 3.84:1 … (+3)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/turn-banner @ 3440x1440 — copertura 11.9% · tavolo 0% · --va-s 1.150
- sotto soglia: dossier: “Marvel” 9.8px; dossier: “Anti-Hero” 9.8px; dossier: “Cosmic” 9.8px
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.13:1; dossier: “Marvel” 4.48:1; dossier: “Anti-Hero” 4.23:1 … (+3)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/mythic @ 1280x720 — copertura 31.5% · tavolo 27.8% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+55)
- contrasto: ledger P1: “— vuoto —” 2.19:1; ledger P1: “— vuoto —” 2.18:1; ledger P2: “— vuoto —” 2.18:1; ledger P2: “— vuoto —” 2.17:1; dossier: “Cosmic” 4.49:1; mythic: “Gojo Satoru — l'infinito” 3.82:1 … (+4)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier
- testi su 3+ righe: mythic: “DOMINIO // VUOTO INFINIT” 3

#### normal/mythic @ 3440x1440 — copertura 12.2% · tavolo 13.1% · --va-s 1.150
- sotto soglia: dossier: “Shonen” 9.8px; dossier: “Cosmic” 9.8px; dossier: “Genius” 9.8px; dossier: “DOMINIO // VUOTO INFINIT” 11.5px
- contrasto: ledger P1: “— vuoto —” 2.19:1; ledger P2: “— vuoto —” 2.19:1; ledger P2: “— vuoto —” 2.18:1; dossier: “Nah, vincerei io. Il cap” 4.38:1; dossier: “Cosmic” 4.04:1; dossier: “Genius” 4.21:1; dossier: “DUR” 3.97:1; mythic: “Gojo Satoru — l'infinito” 3.77:1 … (+7)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/dossier-p1-early @ 1280x720 — copertura 25.6% · tavolo 0% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+70)
- contrasto: top: “DRAFT · 01/14” 4.48:1; top: “MOD · SINERGIA DOPPIA” 3.22:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.09:1; ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.08:1 … (+4)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/dossier-p1-early @ 3440x1440 — copertura 9.3% · tavolo 0% · --va-s 1.150
- sotto soglia: dossier: “Shonen” 9.8px; dossier: “Cosmic” 9.8px; dossier: “Genius” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.14:1; ledger P1: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.13:1; ledger P2: “— vuoto —” 2.12:1 … (+2)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/dossier-hover @ 1280x720 — copertura 25.6% · tavolo 10.2% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+70)
- contrasto: ledger P1: “— vuoto —” 2.12:1; ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.08:1; dossier: “3” 4.43:1 … (+3)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/dossier-hover @ 3440x1440 — copertura 9.3% · tavolo 0% · --va-s 1.150
- sotto soglia: dossier: “Shonen” 9.8px; dossier: “Cosmic” 9.8px; dossier: “Genius” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.13:1; ledger P2: “— vuoto —” 2.14:1; dossier: “3” 4.45:1 … (+3)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/dossier-p2-early @ 1280x720 — copertura 25.7% · tavolo 10.2% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 02/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “Satoru Gojo” 10.1px … (+71)
- contrasto: ledger P1: “— vuoto —” 2.14:1; ledger P1: “— vuoto —” 2.15:1; ledger P1: “— vuoto —” 2.12:1; ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.09:1; dossier: “Marvel” 4.21:1; dossier: “Anti-Hero” 3.98:1; dossier: “P2” 3.55:1 … (+4)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/dossier-p2-early @ 3440x1440 — copertura 9.8% · tavolo 0.9% · --va-s 1.150
- sotto soglia: dossier: “Marvel” 9.8px; dossier: “Anti-Hero” 9.8px; dossier: “Cosmic” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.13:1; dossier: “Marvel” 4.05:1; dossier: “Anti-Hero” 3.8:1; dossier: “P2” 3.39:1 … (+4)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/quit @ 1280x720 — copertura 42.8% · tavolo 42.8% · --va-s 0.780
- target coperti: slot P1·1 7.1% (modal 448px²); slot P1·2 60% (modal 3888px²); slot P1·4 59.7% (modal 3856px²); slot P1·5 34.3% (modal 2752px²); slot P1·6 100% (modal 8032px²); slot P1·7 100% (modal 8048px²); pedestal 82% (modal 16640px²); pedestal slab 25.5% (modal 2304px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 03/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “Satoru Gojo” 10.1px … (+82)
- contrasto: ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.13:1; ledger P2: “— vuoto —” 2.14:1; ledger P2: “— vuoto —” 2.15:1; ledger P2: “— vuoto —” 2.1:1; dossier: “DC” 4.15:1; dossier: “Villain” 2.84:1; dossier: “HAX” 2.28:1; dossier: “45” 3.2:1; dossier: “Satoru Gojo” 2.3:1 … (+7)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/quit @ 3440x1440 — copertura 13.3% · tavolo 10.8% · --va-s 1.150
- target coperti: slot P1·4 23.8% (modal 6016px²); slot P1·7 21.7% (modal 7136px²); pedestal 55.6% (modal 45008px²)
- sotto soglia: dossier: “DC” 9.8px; dossier: “Villain” 9.8px; dossier: “Genius” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “Satoru Gojo” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px; modal: “ESC” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.1:1; dossier: “DC” 4.31:1; dossier: “Villain” 2.97:1; dossier: “HAX” 2.27:1; dossier: “45” 3.2:1; dossier: “Satoru Gojo” 2.27:1; modal: “ABBANDONARE LA PARTITA?” 4.21:1 … (+6)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### normal/dossier-late @ 1280x720 — copertura 27.6% · tavolo 12% · --va-s 0.780
- target coperti: slot P1·1 3.1% (ledger P1 192px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 11/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “Satoru Gojo” 10.1px … (+102)
- contrasto: ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.1:1; ledger P1: “+6” 3.93:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “+8” 4.24:1; dossier: “HAX” 2.27:1; dossier: “72” 3.19:1; dossier: “Satoru Gojo” 2.3:1; dossier: “DUR” 2.27:1; dossier: “88” 2.4:1; dossier: “Moon Knight” 2.29:1; dossier: “BIQ” 2.28:1 … (+9)
- troncati: ledger P1: “Satoru Gojo”; ledger P2: “Scarlet Witch”; ledger P2: “John Constantine”; ledger P1: “Satoru Gojo” (tagliato); ledger P2: “Scarlet Witch” (tagliato); ledger P2: “John Constantine” (tagliato)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “MOON KNIGHT” in ledger P1 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “JOKER” in ledger P1 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “MARIO” in ledger P1 + dossier

#### normal/dossier-late @ 3440x1440 — copertura 9.8% · tavolo 0% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ALLINEAMENTO COSMICO ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “CONSIGLIO DEI GENI ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “ETERNI ×2” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+1” 10.9px; ledger P2: “ZONA GRIGIA ×3” 10.9px; ledger P2: “+8” 10.9px; ledger P2: “ALLINEAMENTO COSMICO ×2” 10.9px; ledger P2: “+6” 10.9px; ledger P2: “RISSA TOTALE ×2” 10.9px … (+13)
- contrasto: ledger P1: “— vuoto —” 2.09:1; ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “+8” 4.21:1; dossier: “HAX” 2.26:1; dossier: “72” 3.19:1; dossier: “Satoru Gojo” 2.29:1; dossier: “DUR” 2.27:1; dossier: “88” 2.43:1; dossier: “Moon Knight” 2.3:1; dossier: “BIQ” 2.3:1; dossier: “45” 3.24:1 … (+8)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “MOON KNIGHT” in ledger P1 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “JOKER” in ledger P1 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “MARIO” in ledger P1 + dossier

#### normal/dossier-p2-late @ 1280x720 — copertura 29.5% · tavolo 15.4% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 12/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Zagreus” 10.1px; ledger P1: “97” 10.1px; ledger P1: “+17” 8.1px … (+107)
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P1: “+6” 3.93:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “+8” 4.18:1; dossier: “Villain” 2.97:1; dossier: “PWR” 2.27:1; dossier: “68” 3.19:1; dossier: “Omni-Man” 2.26:1; dossier: “2” 4.46:1; dossier: “HAX” 2.27:1; dossier: “88” 3.19:1 … (+11)
- troncati: ledger P1: “Satoru Gojo”; ledger P1: “Moon Knight”; ledger P2: “Scarlet Witch”; ledger P2: “John Constantine”; ledger P1: “Satoru Gojo” (tagliato); ledger P1: “Moon Knight” (tagliato); ledger P2: “Scarlet Witch” (tagliato); ledger P2: “John Constantine” (tagliato)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “OMNI MAN” in ledger P2 + dossier; “SCARLET WITCH” in ledger P2 + dossier; “GUTS” in ledger P2 + dossier; “JOHN CONSTANTINE” in ledger P2 + dossier; “AOI TODO” in ledger P2 + dossier

#### normal/dossier-p2-late @ 3440x1440 — copertura 9.9% · tavolo 0% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ETERNI ×3” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “ALLINEAMENTO COSMICO ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “CONSIGLIO DEI GENI ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “SCUOLA DELLA LAMA ×2” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+1” 10.9px; ledger P2: “ZONA GRIGIA ×3” 10.9px; ledger P2: “+8” 10.9px; ledger P2: “ALLINEAMENTO COSMICO ×2” 10.9px … (+16)
- contrasto: ledger P1: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “+8” 4.24:1; dossier: “Villain” 2.99:1; dossier: “PWR” 2.26:1; dossier: “68” 3.18:1; dossier: “Omni-Man” 2.26:1; dossier: “HAX” 2.26:1; dossier: “88” 3.19:1; dossier: “Scarlet Witch” 2.26:1; dossier: “DUR” 2.26:1 … (+9)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “OMNI MAN” in ledger P2 + dossier; “SCARLET WITCH” in ledger P2 + dossier; “GUTS” in ledger P2 + dossier; “JOHN CONSTANTINE” in ledger P2 + dossier; “AOI TODO” in ledger P2 + dossier

#### normal/swap @ 1280x720 — copertura 27.6% · tavolo 4% · --va-s 0.780
- target coperti: slot P1·1 8.5% (ledger P1 352px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “FINAL SWAP” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Kratos” 10.1px; ledger P1: “118” 10.1px; ledger P1: “+20” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Zagreus” 10.1px … (+130)
- contrasto: ledger P1: “+6” 4.19:1; ledger P1: “+5” 2.62:1; ledger P1: “+5” 3.41:1; ledger P2: “+8” 4.02:1; ledger P2: “+8” 2.86:1; dossier: “FINAL SWAP · P1” 4.43:1; dossier: “Scambia” 2.03:1; dossier: “ENTER” 1.55:1
- troncati: ledger P1: “Satoru Gojo”; ledger P1: “Moon Knight”; ledger P2: “Scarlet Witch”; ledger P2: “John Constantine”; ledger P1: “Satoru Gojo” (tagliato); ledger P1: “Moon Knight” (tagliato); ledger P2: “Scarlet Witch” (tagliato); ledger P2: “John Constantine” (tagliato)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “KRATOS” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “ZAGREUS” in ledger P1 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “MOON KNIGHT” in ledger P1 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “JOKER” in ledger P1 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “MARIO” in ledger P1 + dossier

#### normal/swap @ 3440x1440 — copertura 9.9% · tavolo 0% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ETERNI ×3” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “ALLINEAMENTO COSMICO ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “DEICIDI ×2” 10.9px; ledger P1: “ZONA GRIGIA ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “RISSA TOTALE ×2” 10.9px; ledger P1: “CONSIGLIO DEI GENI ×2” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+1” 10.9px; ledger P2: “ZONA GRIGIA ×3” 10.9px … (+28)
- contrasto: ledger P1: “+6” 4.09:1; ledger P1: “+5” 3.93:1; ledger P2: “+8” 3.99:1; ledger P2: “+8” 2.84:1; dossier: “FINAL SWAP · P1” 4.37:1; dossier: “P1” 4.24:1; dossier: “Scambia” 2.04:1; dossier: “ENTER” 1.57:1
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “KRATOS” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “ZAGREUS” in ledger P1 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “MOON KNIGHT” in ledger P1 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “JOKER” in ledger P1 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “MARIO” in ledger P1 + dossier

#### normal/swap-picks @ 1280x720 — copertura 27.6% · tavolo 14.1% · --va-s 0.780
- target coperti: slot P1·1 14.8% (ledger P1 1104px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “FINAL SWAP” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Kratos” 10.1px; ledger P1: “118” 10.1px; ledger P1: “+20” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Zagreus” 10.1px … (+132)
- contrasto: ledger P1: “+6” 3.81:1; ledger P1: “+6” 2.68:1; ledger P1: “+5” 2.65:1; ledger P1: “+5” 3.51:1; ledger P2: “+8” 4.16:1; ledger P2: “+8” 2.99:1; dossier: “1” 4.3:1; dossier: “3” 4.38:1
- troncati: ledger P1: “Satoru Gojo”; ledger P1: “Moon Knight”; ledger P2: “Scarlet Witch”; ledger P2: “John Constantine”; ledger P1: “Satoru Gojo” (tagliato); ledger P1: “Moon Knight” (tagliato); ledger P2: “Scarlet Witch” (tagliato); ledger P2: “John Constantine” (tagliato)
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “KRATOS” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “ZAGREUS” in ledger P1 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “MOON KNIGHT” in ledger P1 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “JOKER” in ledger P1 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “MARIO” in ledger P1 + dossier

#### normal/swap-picks @ 3440x1440 — copertura 9.9% · tavolo 0% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ETERNI ×3” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “ALLINEAMENTO COSMICO ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “DEICIDI ×2” 10.9px; ledger P1: “ZONA GRIGIA ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “RISSA TOTALE ×2” 10.9px; ledger P1: “CONSIGLIO DEI GENI ×2” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+1” 10.9px; ledger P2: “ZONA GRIGIA ×3” 10.9px … (+28)
- contrasto: ledger P1: “+6” 4.39:1; ledger P1: “+5” 4.21:1; ledger P2: “+8” 4.11:1; ledger P2: “+8” 2.92:1; dossier: “FINAL SWAP · P1” 4.24:1; dossier: “1” 4.39:1; dossier: “3” 4.41:1; dossier: “P1” 4.36:1
- duplicati: “PWR” in ledger P1 + ledger P2 + dossier; “KRATOS” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “ZAGREUS” in ledger P1 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SATORU GOJO” in ledger P1 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “MOON KNIGHT” in ledger P1 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “JOKER” in ledger P1 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “MARIO” in ledger P1 + dossier

#### normal/showdown @ 1280x720 — copertura 25% · tavolo 18.7% · --va-s 0.780
- target coperti: duel slab P1 33.7% (stamp 23184px²); duel slab P2 16.6% (stamp 13808px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “SHOWDOWN · 1/7 · AL MEGL” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Satoru Gojo” 10.1px; ledger P1: “107” 10.1px; ledger P1: “+15” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Zagreus” 10.1px … (+102)
- contrasto: top: “SWAP” 1.85:1; top: “MOD · SINERGIA DOPPIA” 3.27:1; ledger P1: “01” 2.54:1; ledger P1: “PWR” 2.54:1; ledger P1: “Satoru Gojo” 3.68:1; ledger P1: “107” 3.68:1; ledger P1: “+15” 2.73:1; ledger P1: “+6” 4.11:1; ledger P1: “+5” 3.94:1; ledger P2: “+8” 4.04:1; ledger P2: “+8” 2.87:1; plate: “02 / 07 · SPD” 1.6:1 … (+6)
- troncati: ledger P1: “Satoru Gojo”; ledger P1: “Moon Knight”; ledger P2: “Scarlet Witch”; ledger P2: “John Constantine”; ledger P1: “Satoru Gojo” (tagliato); ledger P1: “Moon Knight” (tagliato); ledger P2: “Scarlet Witch” (tagliato); ledger P2: “John Constantine” (tagliato)
- duplicati: “ZAGREUS” in ledger P1 + duel P1; “MAKIMA” in ledger P2 + duel P2

#### normal/showdown @ 3440x1440 — copertura 9.9% · tavolo 6.2% · --va-s 1.150
- target coperti: duel slab P1 14.5% (stamp 40064px²); duel slab P2 3.4% (stamp 11168px²)
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ETERNI ×3” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “ALLINEAMENTO COSMICO ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “DEICIDI ×2” 10.9px; ledger P1: “ZONA GRIGIA ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “RISSA TOTALE ×2” 10.9px; ledger P1: “CONSIGLIO DEI GENI ×2” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+1” 10.9px; ledger P2: “ZONA GRIGIA ×3” 10.9px … (+12)
- contrasto: top: “SWAP” 1.89:1; top: “MOD · SINERGIA DOPPIA” 2.86:1; top: “SWAP” 1.85:1; ledger P1: “01” 2.55:1; ledger P1: “PWR” 2.55:1; ledger P1: “Satoru Gojo” 3.68:1; ledger P1: “107” 3.68:1; ledger P1: “+15” 2.73:1; ledger P1: “+6” 3.97:1; ledger P1: “+5” 3.81:1; ledger P2: “+8” 4.08:1; ledger P2: “+8” 2.9:1 … (+5)
- duplicati: “ZAGREUS” in ledger P1 + duel P1; “MAKIMA” in ledger P2 + duel P2

#### normal/victory @ 1280x720 — copertura 26.5% · tavolo 24.1% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “FINE PARTITA” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “P1” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Satoru Gojo” 10.1px; ledger P1: “107” 10.1px; ledger P1: “+15” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Zagreus” 10.1px … (+123)
- contrasto: top: “SWAP” 1.83:1; top: “SWAP” 1.82:1; ledger P1: “01” 2.52:1; ledger P1: “PWR” 2.52:1; ledger P1: “Satoru Gojo” 3.67:1; ledger P1: “107” 3.67:1; ledger P1: “+15” 2.7:1; ledger P1: “03” 2.54:1; ledger P1: “HAX” 2.53:1; ledger P1: “Kratos” 3.67:1; ledger P1: “78” 3.66:1; ledger P1: “+20” 2.7:1 … (+31)
- troncati: ledger P1: “Satoru Gojo”; ledger P1: “Moon Knight”; ledger P2: “Scarlet Witch”; ledger P2: “John Constantine”; ledger P1: “Satoru Gojo” (tagliato); ledger P1: “Moon Knight” (tagliato); ledger P2: “Scarlet Witch” (tagliato); ledger P2: “John Constantine” (tagliato)
- duplicati: “PWR” in ledger P1 + ledger P2 + victory; “SPD” in ledger P1 + ledger P2 + victory; “HAX” in ledger P1 + ledger P2 + victory; “DUR” in ledger P1 + ledger P2 + victory; “BIQ” in ledger P1 + ledger P2 + victory; “SKL” in ledger P1 + ledger P2 + victory; “CAP” in ledger P1 + ledger P2 + victory; “SCARLET WITCH” in ledger P2 + victory; “JOHN CONSTANTINE” in ledger P2 + victory

#### normal/victory @ 3440x1440 — copertura 9.9% · tavolo 4.7% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ETERNI ×3” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “ALLINEAMENTO COSMICO ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “DEICIDI ×2” 10.9px; ledger P1: “ZONA GRIGIA ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “RISSA TOTALE ×2” 10.9px; ledger P1: “CONSIGLIO DEI GENI ×2” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+1” 10.9px; ledger P2: “ZONA GRIGIA ×3” 10.9px … (+12)
- contrasto: top: “SWAP” 1.87:1; ledger P1: “01” 2.52:1; ledger P1: “PWR” 2.52:1; ledger P1: “Satoru Gojo” 3.68:1; ledger P1: “107” 3.66:1; ledger P1: “+15” 2.69:1; ledger P1: “03” 2.52:1; ledger P1: “HAX” 2.52:1; ledger P1: “Kratos” 3.67:1; ledger P1: “78” 3.66:1; ledger P1: “+20” 2.69:1; ledger P1: “04” 2.52:1 … (+30)
- duplicati: “PWR” in ledger P1 + ledger P2 + victory; “SPD” in ledger P1 + ledger P2 + victory; “HAX” in ledger P1 + ledger P2 + victory; “DUR” in ledger P1 + ledger P2 + victory; “BIQ” in ledger P1 + ledger P2 + victory; “SKL” in ledger P1 + ledger P2 + victory; “CAP” in ledger P1 + ledger P2 + victory; “SCARLET WITCH” in ledger P2 + victory; “JOHN CONSTANTINE” in ledger P2 + victory

#### worst/title @ 1280x720 — copertura 32.2% · tavolo 11% · --va-s 0.780
- sotto soglia: title brand: “Draft comparativo multiv” 7.8px; title brand: “146 schede d'archivio — ” 7.8px; title menu: “01” 7.8px; title menu: “stesso schermo” 7.8px; title menu: “02” 7.8px; title menu: “allenamento” 7.8px; title menu: “03” 7.8px; title menu: “codice stanza” 7.8px; title menu: “04” 7.8px; title menu: “tutte le entrate” 7.8px; title foot: “7 categorie · 14 estrazi” 7.8px; title foot: “tastiera: 1–7 slot · R r” 7.8px; audio: “SFX · ON” 7.8px
- contrasto: title menu: “stesso schermo” 4.19:1; title menu: “allenamento” 3.4:1; title menu: “codice stanza” 4.18:1; title menu: “tutte le entrate” 3.73:1

#### worst/title @ 3440x1440 — copertura 12.6% · tavolo 3.7% · --va-s 1.150
- sotto soglia: title brand: “Draft comparativo multiv” 11.5px; title brand: “146 schede d'archivio — ” 11.5px; title foot: “7 categorie · 14 estrazi” 11.5px; title foot: “tastiera: 1–7 slot · R r” 11.5px

#### worst/lobby-form @ 1280x720 — copertura 32.5% · tavolo 12.3% · --va-s 0.780
- sotto soglia: title brand: “Draft comparativo multiv” 7.8px; title brand: “146 schede d'archivio — ” 7.8px; lobby: “Online · a distanza” 7.8px; lobby: “← menu” 7.8px; lobby: “Il tuo nome” 7.8px; lobby: “01” 7.8px; lobby: “ricevi un codice” 7.8px; lobby: “02” 7.8px; lobby: “Entra” 8.6px; lobby: “Ognuno gioca dal proprio” 7.8px; title foot: “7 categorie · 14 estrazi” 7.8px; title foot: “tastiera: 1–7 slot · R r” 7.8px; audio: “SFX · ON” 7.8px
- contrasto: lobby: “Entra” 2.06:1; lobby: “[placeholder] CODICE” 2.25:1

#### worst/lobby-form @ 3440x1440 — copertura 12.7% · tavolo 3.1% · --va-s 1.150
- sotto soglia: title brand: “Draft comparativo multiv” 11.5px; title brand: “146 schede d'archivio — ” 11.5px; lobby: “Ognuno gioca dal proprio” 11.5px; title foot: “7 categorie · 14 estrazi” 11.5px; title foot: “tastiera: 1–7 slot · R r” 11.5px
- contrasto: lobby: “Entra” 2.05:1; title foot: “tastiera: 1–7 slot · R r” 3.9:1; lobby: “[placeholder] CODICE” 2.26:1

#### worst/gallery-detail @ 1280x720 — copertura 29.4% · tavolo 30.2% · --va-s 0.780
- sotto soglia: gallery: “Archive Gallery” 7.8px; gallery: “← titolo” 7.8px; gallery: “esc” 7.8px; gallery: “Tutti” 9.5px; gallery: “Anime” 9.5px; gallery: “Game” 9.5px; gallery: “Comic” 9.5px; gallery: “Ogni rarità” 9.5px; gallery: “CULT” 9.5px; gallery: “RARE” 9.5px; gallery: “EPIC” 9.5px; gallery: “MYTHIC” 9.5px; gallery: “Monkey D. Luffy” 10.5px; gallery: “EPIC” 7.8px … (+32)
- contrasto: gallery: “[placeholder] cerca nome” 2.33:1

#### worst/gallery-detail @ 3440x1440 — copertura 15.9% · tavolo 10.5% · --va-s 1.150
- sotto soglia: gallery: “Tutti” 9.5px; gallery: “Anime” 9.5px; gallery: “Game” 9.5px; gallery: “Comic” 9.5px; gallery: “Ogni rarità” 9.5px; gallery: “CULT” 9.5px; gallery: “RARE” 9.5px; gallery: “EPIC” 9.5px; gallery: “MYTHIC” 9.5px

#### worst/modifier @ 1280x720 — copertura 24.7% · tavolo 21.4% · --va-s 0.780
- target coperti: pedestal 100% (modal 19520px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+43)
- contrasto: ledger P1: “— vuoto —” 2.12:1; ledger P1: “— vuoto —” 2.13:1; ledger P2: “— vuoto —” 2.12:1 … (+2)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2

#### worst/modifier @ 3440x1440 — copertura 10% · tavolo 9% · --va-s 1.150
- target coperti: pedestal 100% (modal 74208px²)
- contrasto: ledger P1: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.11:1; help: “2 GIOCATORI · archivio #” 3.85:1 … (+3)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2

#### worst/turn-banner @ 1280x720 — copertura 34.6% · tavolo 16.1% · --va-s 0.780
- target coperti: pedestal slab 34.8% (mythic 2304px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 02/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “82” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “03” 8.6px … (+56)
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P1: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.08:1; mythic: “Tre giri di tavolo prima” 1.16:1 … (+2)
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Sonic the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier
- testi su 3+ righe: mythic: “BLITZ DELLA FORZA VELOCE” 3

#### worst/turn-banner @ 3440x1440 — copertura 12.9% · tavolo 0% · --va-s 1.150
- sotto soglia: dossier: “Speedster” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “Time-Bender” 9.8px; dossier: “BLITZ DELLA FORZA VELOCE” 11.5px; mythic: “Tre giri di tavolo prima” 11.5px
- contrasto: ledger P1: “— vuoto —” 2.09:1; ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.08:1 … (+1)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/mythic @ 1280x720 — copertura 34.6% · tavolo 30.6% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+55)
- contrasto: ledger P1: “— vuoto —” 2.19:1; ledger P1: “— vuoto —” 2.18:1; ledger P2: “— vuoto —” 2.18:1; ledger P2: “— vuoto —” 2.17:1; ledger P2: “— vuoto —” 2.16:1; dossier: “Gotta go fast. Senza ane” 4.18:1; mythic: “Tre giri di tavolo prima” 4.04:1 … (+4)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier
- testi su 3+ righe: mythic: “BLITZ DELLA FORZA VELOCE” 3

#### worst/mythic @ 3440x1440 — copertura 12.9% · tavolo 14.1% · --va-s 1.150
- sotto soglia: dossier: “Speedster” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “Time-Bender” 9.8px; dossier: “BLITZ DELLA FORZA VELOCE” 11.5px; mythic: “Tre giri di tavolo prima” 11.5px
- contrasto: ledger P1: “— vuoto —” 2.19:1; ledger P2: “— vuoto —” 2.19:1; ledger P2: “— vuoto —” 2.18:1; dossier: “Gotta go fast. Senza ane” 3.82:1; dossier: “Meme-Legend” 2.7:1; dossier: “DUR” 4.18:1; mythic: “Tre giri di tavolo prima” 3.9:1 … (+6)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-p1-early @ 1280x720 — copertura 28.2% · tavolo 0% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+70)
- contrasto: top: “MOD · CULT CHAOS” 3.44:1; top: “SWAP” 1.57:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.09:1; ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.13:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.08:1; dossier: “WWWWWWWWWWWWWWWW” 4.48:1 … (+5)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-p1-early @ 3440x1440 — copertura 10.2% · tavolo 0.9% · --va-s 1.150
- sotto soglia: dossier: “Speedster” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “Time-Bender” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.1:1 … (+2)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-hover @ 1280x720 — copertura 28.2% · tavolo 13.3% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+70)
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.12:1; ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.14:1; ledger P1: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.12:1; dossier: “1” 4.38:1; dossier: “2” 4.39:1; dossier: “3” 3.9:1 … (+6)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-hover @ 3440x1440 — copertura 10.2% · tavolo 0.9% · --va-s 1.150
- sotto soglia: dossier: “Speedster” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “Time-Bender” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P1: “— vuoto —” 2.14:1; ledger P2: “— vuoto —” 2.08:1; dossier: “3” 4.36:1; dossier: “WWWWWWWWWWWWWWWW” 4.47:1 … (+4)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-p2-early @ 1280x720 — copertura 28.2% · tavolo 13.1% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 02/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “82” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “03” 8.6px … (+71)
- contrasto: ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.12:1; ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.14:1; ledger P2: “— vuoto —” 2.15:1; ledger P2: “— vuoto —” 2.16:1; ledger P2: “— vuoto —” 2.09:1; dossier: “1” 4.45:1; dossier: “2” 4.45:1; dossier: “3” 4.45:1; dossier: “MMMMMMMMMMMMMMMM” 3.74:1 … (+5)
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Sonic the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-p2-early @ 3440x1440 — copertura 10.2% · tavolo 0.9% · --va-s 1.150
- sotto soglia: dossier: “Speedster” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “Time-Bender” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P1: “— vuoto —” 2.09:1; ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.14:1; ledger P2: “— vuoto —” 2.15:1; dossier: “MMMMMMMMMMMMMMMM” 3.72:1 … (+2)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/quit @ 1280x720 — copertura 45.4% · tavolo 45.9% · --va-s 0.780
- target coperti: slot P1·2 62.8% (modal 3888px²); slot P1·3 59.8% (modal 3872px²); slot P1·4 59.6% (modal 3872px²); slot P1·5 33.6% (modal 2816px²); slot P1·6 100% (modal 8160px²); slot P1·7 100% (modal 8048px²); pedestal 82% (modal 16640px²); pedestal slab 25.5% (modal 2304px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 03/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “82” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “03” 8.6px … (+74)
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.1:1; dossier: “PWR” 2.28:1; dossier: “75” 3.2:1; dossier: “Sonic the Hedgehog” 2.27:1; modal: “ABBANDONARE LA PARTITA?” 4.21:1 … (+4)
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P2: “Sonic the Hedgehog”; ledger P1: “Sonic the Hedgehog” (tagliato); ledger P2: “Sonic the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/quit @ 3440x1440 — copertura 14.7% · tavolo 12.2% · --va-s 1.150
- target coperti: slot P1·4 23.7% (modal 6016px²); slot P1·7 21.8% (modal 7152px²); pedestal 55.6% (modal 45040px²)
- sotto soglia: dossier: “Swordmaster” 9.8px; dossier: “Immortal” 9.8px; dossier: “Sonic the Hedgehog” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px; modal: “ESC” 10.8px
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.12:1; dossier: “PWR” 2.29:1; dossier: “75” 3.23:1; dossier: “Sonic the Hedgehog” 2.29:1; dossier: “WWWWWWWWWWWWWWWW” 4.45:1; modal: “ABBANDONARE LA PARTITA?” 4.21:1 … (+5)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier
- testi su 3+ righe: dossier: “Saber (Artoria Pendragon” 3

#### worst/dossier-late @ 1280x720 — copertura 29.5% · tavolo 12.9% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 11/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “94” 10.1px; ledger P1: “+12” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Saber (Artoria Pendragon” 10.1px … (+113)
- contrasto: ledger P1: “— vuoto —” 2.09:1; ledger P1: “+4” 2.77:1; ledger P2: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “+4” 4.15:1; dossier: “Marvel” 4.47:1; dossier: “Anti-Hero” 4.22:1; dossier: “PWR” 2.28:1; dossier: “90” 3.19:1; dossier: “Sonic the Hedgehog” 2.26:1; dossier: “SPD” 2.28:1; dossier: “68” 3.19:1 … (+11)
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P1: “Squirrel Girl”; ledger P2: “Sonic the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P2: “Squirrel Girl”; ledger P1: “Sonic the Hedgehog” (tagliato); ledger P1: “Saber (Artoria Pendragon)” (tagliato) …
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-late @ 3440x1440 — copertura 11.5% · tavolo 0.9% · --va-s 1.150
- sotto soglia: ledger P1: “ASCENSIONE MEME ×2” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “SONIC THE HEDGEHOG ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “PARADOSSO ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “DEICIDI ×2” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “SCIA CINETICA ×2” 10.9px; ledger P1: “ETERNI ×2” 10.9px; ledger P1: “+3” 10.9px; ledger P2: “ASCENSIONE MEME ×2” 10.9px; ledger P2: “+8” 10.9px; ledger P2: “SONIC THE HEDGEHOG ×2” 10.9px … (+22)
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “+4” 4.15:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “+4” 4.31:1; dossier: “Marvel” 4.48:1; dossier: “Anti-Hero” 4.2:1; dossier: “PWR” 2.3:1; dossier: “90” 3.23:1; dossier: “Sonic the Hedgehog” 2.29:1; dossier: “SPD” 2.29:1 … (+11)
- troncati: ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)” (tagliato); ledger P1: “Shadow the Hedgehog” (tagliato); ledger P2: “Saber (Artoria Pendragon)” (tagliato); ledger P2: “Shadow the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-p2-late @ 1280x720 — copertura 29.5% · tavolo 13.1% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 12/14” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “94” 10.1px; ledger P1: “+12” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Saber (Artoria Pendragon” 10.1px … (+115)
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P1: “+4” 2.81:1; ledger P1: “+3” 2.66:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “+4” 4.34:1; dossier: “Marvel” 4.41:1; dossier: “Anti-Hero” 4.11:1; dossier: “PWR” 2.28:1; dossier: “90” 3.19:1; dossier: “Sonic the Hedgehog” 2.27:1; dossier: “SPD” 2.28:1; dossier: “68” 3.19:1 … (+12)
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P1: “Squirrel Girl”; ledger P1: “Scarlet Witch”; ledger P2: “Sonic the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P2: “Squirrel Girl”; ledger P1: “Sonic the Hedgehog” (tagliato) …
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SCARLET WITCH” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/dossier-p2-late @ 3440x1440 — copertura 11.5% · tavolo 0.9% · --va-s 1.150
- sotto soglia: ledger P1: “ASCENSIONE MEME ×2” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “SONIC THE HEDGEHOG ×2” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “PARADOSSO ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “DEICIDI ×2” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “SCIA CINETICA ×2” 10.9px; ledger P1: “ZONA GRIGIA ×2” 10.9px; ledger P1: “+3” 10.9px; ledger P2: “ASCENSIONE MEME ×2” 10.9px; ledger P2: “+8” 10.9px; ledger P2: “SONIC THE HEDGEHOG ×2” 10.9px … (+22)
- contrasto: ledger P1: “— vuoto —” 2.09:1; ledger P1: “+4” 4.37:1; ledger P1: “+3” 4.21:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “+4” 4.31:1; dossier: “Marvel” 4.07:1; dossier: “Anti-Hero” 3.83:1; dossier: “PWR” 2.3:1; dossier: “90” 3.23:1; dossier: “Sonic the Hedgehog” 2.31:1; dossier: “SPD” 2.3:1; dossier: “68” 3.23:1 … (+12)
- troncati: ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)” (tagliato); ledger P1: “Shadow the Hedgehog” (tagliato); ledger P2: “Saber (Artoria Pendragon)” (tagliato); ledger P2: “Shadow the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SCARLET WITCH” in ledger P1 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### worst/swap @ 1280x720 — copertura 28.7% · tavolo 4.2% · --va-s 0.780
- target coperti: slot P1·1 5.4% (ledger P1 224px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “FINAL SWAP” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “98” 10.1px; ledger P1: “+16” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Saber (Artoria Pendragon” 10.1px … (+133)
- contrasto: ledger P1: “+6” 4.35:1; ledger P1: “+4” 2.74:1; ledger P2: “+6” 4.26:1; ledger P2: “+4” 4.26:1; dossier: “FINAL SWAP · WWWWWWWWWWW” 4.32:1; dossier: “Scambia” 2.02:1; dossier: “ENTER” 1.58:1
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P1: “Squirrel Girl”; ledger P1: “Scarlet Witch”; ledger P2: “Sonic the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P2: “Squirrel Girl”; ledger P2: “Scarlet Witch” …
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SCARLET WITCH” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “THANOS” in ledger P1 + ledger P2 + dossier

#### worst/swap @ 3440x1440 — copertura 10.5% · tavolo 0% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ASCENSIONE MEME ×2” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “DEICIDI ×3” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “AVENGERS ×2” 10.9px; ledger P1: “SONIC THE HEDGEHOG ×2” 10.9px; ledger P1: “PARADOSSO ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “UNIVERSO MARVEL ×3” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+4” 10.9px; ledger P2: “ASCENSIONE MEME ×2” 10.9px … (+30)
- contrasto: ledger P1: “+6” 4.2:1; ledger P1: “+4” 4.28:1; ledger P2: “+6” 4.2:1; ledger P2: “+4” 4.25:1; dossier: “WWWWWWWWWWWWWWWW” 4.47:1; dossier: “Scambia” 2.08:1; dossier: “ENTER” 1.58:1
- troncati: ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)” (tagliato); ledger P1: “Shadow the Hedgehog” (tagliato); ledger P2: “Saber (Artoria Pendragon)” (tagliato); ledger P2: “Shadow the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SCARLET WITCH” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “THANOS” in ledger P1 + ledger P2 + dossier

#### worst/swap-picks @ 1280x720 — copertura 28.7% · tavolo 14.2% · --va-s 0.780
- target coperti: slot P1·1 12.7% (ledger P1 944px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “FINAL SWAP” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “98” 10.1px; ledger P1: “+16” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “Saber (Artoria Pendragon” 10.1px … (+135)
- contrasto: ledger P1: “+8” 3.94:1; ledger P1: “+6” 2.68:1; ledger P1: “+4” 2.86:1; ledger P2: “+6” 4.3:1; ledger P2: “+4” 4.48:1; dossier: “1” 4.3:1; dossier: “3” 4.34:1
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P1: “Squirrel Girl”; ledger P1: “Scarlet Witch”; ledger P2: “Sonic the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P2: “Squirrel Girl”; ledger P2: “Scarlet Witch” …
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SCARLET WITCH” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “THANOS” in ledger P1 + ledger P2 + dossier

#### worst/swap-picks @ 3440x1440 — copertura 10.5% · tavolo 0% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ASCENSIONE MEME ×2” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “DEICIDI ×3” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “AVENGERS ×2” 10.9px; ledger P1: “SONIC THE HEDGEHOG ×2” 10.9px; ledger P1: “PARADOSSO ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “UNIVERSO MARVEL ×3” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+4” 10.9px; ledger P2: “ASCENSIONE MEME ×2” 10.9px … (+30)
- contrasto: ledger P1: “+6” 4.23:1; ledger P1: “+4” 4.39:1; ledger P2: “+6” 4.35:1; ledger P2: “+4” 4.48:1; dossier: “FINAL SWAP · WWWWWWWWWWW” 4.19:1; dossier: “1” 4.18:1; dossier: “3” 4.21:1; dossier: “WWWWWWWWWWWWWWWW” 4.36:1
- troncati: ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)” (tagliato); ledger P1: “Shadow the Hedgehog” (tagliato); ledger P2: “Saber (Artoria Pendragon)” (tagliato); ledger P2: “Shadow the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SONIC THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “SEKIRO” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “SHADOW THE HEDGEHOG” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SQUIRREL GIRL” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “SCARLET WITCH” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier; “THANOS” in ledger P1 + ledger P2 + dossier

#### worst/showdown @ 1280x720 — copertura 21.8% · tavolo 14.4% · --va-s 0.780
- target coperti: duel slab P1 1.9% (stamp 1280px²); duel slab P2 1.9% (stamp 1312px²)
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “SHOWDOWN · 1/7 · AL MEGL” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “=” 10.1px; ledger P1: “98” 10.1px; ledger P1: “+16” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px … (+106)
- contrasto: top: “SWAP” 1.85:1; top: “MOD · CULT CHAOS” 2.76:1; top: “SWAP” 1.87:1; ledger P1: “+6” 4.09:1; ledger P1: “+4” 4.22:1; ledger P2: “+6” 4.2:1; ledger P2: “+4” 4.23:1; plate: “02 / 07 · SPD” 1.36:1; plate: “VELOCITÀ” 3.75:1; plate: “Movimento, blitz, rifles” 1.87:1; duel P1: “80” 2.55:1; duel P2: “80” 2.05:1 … (+2)
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P1: “Squirrel Girl”; ledger P1: “Scarlet Witch”; ledger P2: “Sonic the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P2: “Squirrel Girl”; ledger P2: “Scarlet Witch” …
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + duel P1 + duel P2

#### worst/showdown @ 3440x1440 — copertura 8.7% · tavolo 4.4% · --va-s 1.150
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ASCENSIONE MEME ×2” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “DEICIDI ×3” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “AVENGERS ×2” 10.9px; ledger P1: “SONIC THE HEDGEHOG ×2” 10.9px; ledger P1: “PARADOSSO ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “UNIVERSO MARVEL ×3” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+4” 10.9px; ledger P2: “ASCENSIONE MEME ×2” 10.9px … (+14)
- contrasto: top: “SWAP” 1.89:1; top: “MOD · CULT CHAOS” 2.46:1; top: “SWAP” 1.86:1; ledger P1: “+6” 4.01:1; ledger P1: “+4” 4.1:1; ledger P2: “+6” 4.3:1; ledger P2: “+4” 4.36:1; plate: “02 / 07 · SPD” 1.34:1; plate: “VELOCITÀ” 3.49:1; plate: “Movimento, blitz, rifles” 1.74:1; duel P1: “80” 2.62:1; duel P2: “80” 2.27:1 … (+1)
- troncati: ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)” (tagliato); ledger P1: “Shadow the Hedgehog” (tagliato); ledger P2: “Saber (Artoria Pendragon)” (tagliato); ledger P2: “Shadow the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “SABER (ARTORIA PENDRAGON)” in ledger P1 + ledger P2 + duel P1 + duel P2

#### worst/sudden @ 1280x720 — copertura 33.3% · tavolo 28.2% · --va-s 0.780
- target coperti: duel slab P1 25.2% (ledger P1 3712px², stamp 17600px²); duel slab P2 29.6% (ledger P2 4240px², stamp 20784px²)
- collisioni: duel P1 × stamp 2240px²; duel P2 × stamp 544px²
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “SHOWDOWN · 7/7 · AL MEGL” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “=” 10.1px; ledger P1: “98” 10.1px; ledger P1: “+16” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px … (+116)
- contrasto: top: “SWAP” 1.9:1; top: “MOD · CULT CHAOS” 2.96:1; top: “SWAP” 1.89:1; ledger P1: “+8” 3.74:1; ledger P1: “+6” 2.59:1; ledger P1: “+4” 2.98:1; ledger P2: “+6” 4.16:1; ledger P2: “+4” 4.29:1; plate: “parità · decidono i capi” 2.32:1; plate: “Parità finale? SUDDEN DE” 3.49:1; duel P1: “109.7” 2.51:1; duel P2: “109.7” 2.11:1 … (+2)
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P1: “Squirrel Girl”; ledger P1: “Scarlet Witch”; ledger P2: “Sonic the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P2: “Squirrel Girl”; ledger P2: “Scarlet Witch” …
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “THANOS” in ledger P1 + ledger P2 + duel P1 + duel P2

#### worst/sudden @ 3440x1440 — copertura 14.9% · tavolo 10.6% · --va-s 1.150
- target coperti: duel slab P1 26% (stamp 83184px²); duel slab P2 26.8% (stamp 85536px²)
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ASCENSIONE MEME ×2” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “DEICIDI ×3” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “AVENGERS ×2” 10.9px; ledger P1: “SONIC THE HEDGEHOG ×2” 10.9px; ledger P1: “PARADOSSO ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “UNIVERSO MARVEL ×3” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+4” 10.9px; ledger P2: “ASCENSIONE MEME ×2” 10.9px … (+15)
- contrasto: top: “SWAP” 1.86:1; top: “MOD · CULT CHAOS” 4.01:1; top: “SWAP” 1.85:1; ledger P1: “+6” 4.19:1; ledger P1: “+4” 4.29:1; ledger P2: “+6” 4.3:1; ledger P2: “+4” 4.39:1; plate: “parità · decidono i capi” 3.4:1; plate: “Parità finale? SUDDEN DE” 3.33:1; duel P1: “109.7” 2.05:1; duel P2: “109.7” 1.74:1; stamp: “MONETA D’ARCHIVIO” 1.37:1
- troncati: ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)” (tagliato); ledger P1: “Shadow the Hedgehog” (tagliato); ledger P2: “Saber (Artoria Pendragon)” (tagliato); ledger P2: “Shadow the Hedgehog” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1; “MMMMMMMMMMMMMMMM” in top + ledger P2; “THANOS” in ledger P1 + ledger P2 + duel P1 + duel P2

#### worst/victory @ 1280x720 — copertura 25.1% · tavolo 6.7% · --va-s 0.780
- collisioni: ledger P2 × victory 20336px²; ledger P1 × victory 17360px²
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “FINE PARTITA” 7.8px; top: “MOD · CULT CHAOS” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Sonic the Hedgehog” 10.1px; ledger P1: “=” 10.1px; ledger P1: “98” 10.1px; ledger P1: “+16” 8.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px … (+112)
- contrasto: top: “SWAP” 1.83:1; top: “SWAP” 1.85:1; ledger P1: “+6” 3.74:1; ledger P1: “+4” 4.09:1; ledger P2: “+6” 4.35:1; ledger P2: “+4” 4.11:1; victory: “WWWWWWWWWWWWWWWW” 3.06:1
- troncati: ledger P1: “Sonic the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P1: “Squirrel Girl”; ledger P1: “Scarlet Witch”; ledger P2: “Sonic the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P2: “Squirrel Girl”; ledger P2: “Scarlet Witch” …
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + victory; “MMMMMMMMMMMMMMMM” in top + ledger P2

#### worst/victory @ 3440x1440 — copertura 17.1% · tavolo 0.8% · --va-s 1.150
- collisioni: ledger P2 × victory 52560px²; ledger P1 × victory 46800px²
- sotto soglia: ledger P1: “AURA CAPITANO” 10.9px; ledger P1: “+4” 10.9px; ledger P1: “ASCENSIONE MEME ×2” 10.9px; ledger P1: “+8” 10.9px; ledger P1: “DEICIDI ×3” 10.9px; ledger P1: “+6” 10.9px; ledger P1: “AVENGERS ×2” 10.9px; ledger P1: “SONIC THE HEDGEHOG ×2” 10.9px; ledger P1: “PARADOSSO ×2” 10.9px; ledger P1: “+5” 10.9px; ledger P1: “UNIVERSO MARVEL ×3” 10.9px; ledger P2: “AURA CAPITANO” 10.9px; ledger P2: “+4” 10.9px; ledger P2: “ASCENSIONE MEME ×2” 10.9px … (+14)
- contrasto: top: “SWAP” 1.88:1; top: “SWAP” 1.82:1; ledger P1: “+6” 4.23:1; ledger P1: “+4” 4.25:1; ledger P2: “+6” 4.34:1; ledger P2: “+4” 4.44:1; victory: “WWWWWWWWWWWWWWWW” 2.98:1
- troncati: ledger P1: “Saber (Artoria Pendragon)”; ledger P1: “Shadow the Hedgehog”; ledger P2: “Saber (Artoria Pendragon)”; ledger P2: “Shadow the Hedgehog”; ledger P1: “Saber (Artoria Pendragon)” (tagliato); ledger P1: “Shadow the Hedgehog” (tagliato); ledger P2: “Saber (Artoria Pendragon)” (tagliato); ledger P2: “Shadow the Hedgehog” (tagliato); victory: “WWWWWWWWWWWWWWWW” (tagliato)
- duplicati: “WWWWWWWWWWWWWWWW” in top + ledger P1 + victory; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + victory; “SPD” in ledger P1 + ledger P2 + victory; “HAX” in ledger P1 + ledger P2 + victory; “DUR” in ledger P1 + ledger P2 + victory; “BIQ” in ledger P1 + ledger P2 + victory; “SKL” in ledger P1 + ledger P2 + victory; “CAP” in ledger P1 + ledger P2 + victory

#### online/lobby-waiting @ 1280x720 — copertura 39% · tavolo 24.8% · --va-s 0.780
- sotto soglia: title brand: “Draft comparativo multiv” 7.8px; title brand: “146 schede d'archivio — ” 7.8px; lobby: “Stanza aperta” 7.8px; lobby: “valida 6 ore” 7.8px; lobby: “http://127.0.0.1:5199/?r” 7.8px; lobby: “Copia link” 8.6px; lobby: “Copia codice” 8.6px; lobby: “Chiudi stanza” 8.6px; lobby: “Manda il link (o il codi” 7.8px; title foot: “7 categorie · 14 estrazi” 7.8px; title foot: “tastiera: 1–7 slot · R r” 7.8px; audio: “SFX · ON” 7.8px
- contrasto: lobby: “AN8ZN” 3.21:1

#### online/lobby-waiting @ 3440x1440 — copertura 15.1% · tavolo 6.3% · --va-s 1.150
- sotto soglia: title brand: “Draft comparativo multiv” 11.5px; title brand: “146 schede d'archivio — ” 11.5px; lobby: “http://127.0.0.1:5199/?r” 11.5px; lobby: “Manda il link (o il codi” 11.5px; title foot: “7 categorie · 14 estrazi” 11.5px; title foot: “tastiera: 1–7 slot · R r” 11.5px
- contrasto: title foot: “tastiera: 1–7 slot · R r” 4.27:1

#### online/online-dossier @ 1280x720 — copertura 29.4% · tavolo 10.4% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW · TU” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+71)
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.12:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.1:1; banner: “ESTRAZIONE 01 / 14” 3.17:1; banner: “TOCCA A TE” 1.63:1 … (+4)
- duplicati: “WWWWWWWWWWWWWWWW” in top + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### online/online-dossier @ 3440x1440 — copertura 10.8% · tavolo 0% · --va-s 1.150
- sotto soglia: dossier: “Mecha” 9.8px; dossier: “Swordmaster” 9.8px; dossier: “Speedster” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px; net: “MMMMMMMMMMMMMMMM offline” 11.5px
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.09:1; banner: “TOCCA A TE” 1.97:1 … (+3)
- duplicati: “WWWWWWWWWWWWWWWW” in top + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### online/online-warn @ 1280x720 — copertura 27.9% · tavolo 12.2% · --va-s 0.780
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 01/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW · TU” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “03” 8.6px; ledger P1: “HAX” 8.6px; ledger P1: “04” 8.6px … (+71)
- contrasto: ledger P1: “— vuoto —” 2.12:1; ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.08:1 … (+2)
- duplicati: “WWWWWWWWWWWWWWWW” in top + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### online/online-warn @ 3440x1440 — copertura 9.8% · tavolo 0% · --va-s 1.150
- sotto soglia: dossier: “Mecha” 9.8px; dossier: “Swordmaster” 9.8px; dossier: “Speedster” 9.8px; dossier: “1” 10.4px; dossier: “2” 10.4px; dossier: “3” 10.4px; dossier: “4” 10.4px; dossier: “5” 10.4px; dossier: “6” 10.4px; dossier: “7” 10.4px; dossier: “· scegli lo slot: clic s” 11.5px; dossier: “R” 10.8px; net: “MMMMMMMMMMMMMMMM offline” 11.5px
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P1: “— vuoto —” 2.09:1; ledger P1: “— vuoto —” 2.11:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.11:1 … (+2)
- duplicati: “WWWWWWWWWWWWWWWW” in top + dossier; “MMMMMMMMMMMMMMMM” in top + ledger P2; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### online/online-remote @ 1280x720 — copertura 32.5% · tavolo 10.7% · --va-s 0.780
- collisioni: ledger P1 × banner 8528px²; ledger P2 × banner 8528px²
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 02/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW · TU” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Raiden” 10.1px; ledger P1: “84” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “03” 8.6px … (+65)
- contrasto: ledger P1: “— vuoto —” 2.13:1; ledger P1: “— vuoto —” 2.12:1; ledger P1: “— vuoto —” 2.09:1; ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.1:1; dossier: “Marvel” 4.48:1; dossier: “Anti-Hero” 4.21:1; dossier: “MMMMMMMMMMMMMMMM” 3.72:1; banner: “TURNO MMMMMMMMMMMMMMMM” 1.92:1 … (+5)
- troncati: banner: “TURNO MMMMMMMMMMMMMMMM” (tagliato)
- duplicati: “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### online/online-remote @ 3440x1440 — copertura 13.2% · tavolo 0% · --va-s 1.150
- sotto soglia: dossier: “Marvel” 9.8px; dossier: “Anti-Hero” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “Swordmaster” 9.8px; net: “MMMMMMMMMMMMMMMM offline” 11.5px
- contrasto: ledger P1: “— vuoto —” 2.08:1; ledger P2: “— vuoto —” 2.09:1; ledger P2: “— vuoto —” 2.08:1; dossier: “Marvel” 4.48:1; dossier: “Anti-Hero” 4.23:1; dossier: “MMMMMMMMMMMMMMMM” 3.72:1; banner: “ESTRAZIONE 02 / 14” 3.4:1; banner: “TURNO MMMMMMMMMMMMMMMM” 1.51:1 … (+6)
- duplicati: “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### online/online-notice @ 1280x720 — copertura 49.6% · tavolo 43.2% · --va-s 0.780
- collisioni: ledger P1 × banner 8528px²; ledger P2 × banner 8528px²
- sotto soglia: top: “REROLL” 7.8px; top: “SWAP” 7.8px; top: “DRAFT · 02/14” 7.8px; top: “MOD · SINERGIA DOPPIA” 7.8px; ledger P1: “WWWWWWWWWWWWWWWW · TU” 7.8px; ledger P1: “SQUADRA” 7.8px; ledger P1: “01” 8.6px; ledger P1: “PWR” 8.6px; ledger P1: “Raiden” 10.1px; ledger P1: “84” 10.1px; ledger P1: “02” 8.6px; ledger P1: “SPD” 8.6px; ledger P1: “— vuoto —” 10.1px; ledger P1: “03” 8.6px … (+67)
- contrasto: ledger P1: “— vuoto —” 2.11:1; ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.11:1; dossier: “Marvel” 4.36:1; dossier: “Anti-Hero” 4.03:1; dossier: “MMMMMMMMMMMMMMMM” 3.57:1; banner: “TURNO MMMMMMMMMMMMMMMM” 2.91:1; modal: “PARTITA INTERROTTA” 4.21:1 … (+6)
- troncati: banner: “TURNO MMMMMMMMMMMMMMMM” (tagliato)
- duplicati: “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

#### online/online-notice @ 3440x1440 — copertura 18.8% · tavolo 14.2% · --va-s 1.150
- sotto soglia: dossier: “Marvel” 9.8px; dossier: “Anti-Hero” 9.8px; dossier: “Meme-Legend” 9.8px; dossier: “Swordmaster” 9.8px
- contrasto: ledger P1: “— vuoto —” 2.1:1; ledger P2: “— vuoto —” 2.11:1; dossier: “Marvel” 4.3:1; dossier: “Anti-Hero” 4.04:1; dossier: “MMMMMMMMMMMMMMMM” 3.59:1; banner: “TURNO MMMMMMMMMMMMMMMM” 2.93:1; modal: “PARTITA INTERROTTA” 4.2:1 … (+6)
- duplicati: “MMMMMMMMMMMMMMMM” in top + ledger P2 + dossier; “PWR” in ledger P1 + ledger P2 + dossier; “SPD” in ledger P1 + ledger P2 + dossier; “HAX” in ledger P1 + ledger P2 + dossier; “DUR” in ledger P1 + ledger P2 + dossier; “BIQ” in ledger P1 + ledger P2 + dossier; “SKL” in ledger P1 + ledger P2 + dossier; “CAP” in ledger P1 + ledger P2 + dossier

## Errori di pagina

- normal: match timeout
- worst: match timeout
