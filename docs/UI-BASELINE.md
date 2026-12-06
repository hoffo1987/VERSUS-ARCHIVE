# UI · Baseline misurata (prima del rifacimento)

Misurato il 6 dicembre 2026 sul commit `1c6d380` (HUD di Fase B, senza modifiche).
Si rigenera con lo stesso script, che servirà anche per il confronto prima/dopo:

```bash
npx vite --port 5199 --strictPort --host 127.0.0.1 &          # dev server (lo scenario "caso peggiore" importa moduli di src/)
AXE=…/axe-core/axe.min.js
for r in normal worst online; do
  node scripts/ui-audit.cjs OUT --base http://127.0.0.1:5199 --axe $AXE --runs $r --tag $r --vps all &
done; wait
node scripts/ui-audit.cjs OUT --merge                           # audit.json + report.md + contact sheet
```

Per ripetere solo alcune fasi: `--tag <t> --only swap,showdown,…`.

I file prodotti sono in `docs/ui-audit/baseline/`:
- `report.md` contiene le tabelle complete;
- `summary.json` contiene i numeri di questa pagina;
- `audit.json.gz` contiene tutte le misure;
- `sheet-normal.jpg`, `sheet-worst.jpg` e `sheet-online.jpg` sono i contact sheet di tutte le fasi alle 6 risoluzioni;
- `shots-1280/` contiene le 39 catture a 1280×720.

## Metodo

- **Risoluzioni.** 1280×720, 1366×768, 1920×1080, 2560×1440, 3440×1440 e un tablet 1180×820. Il tocco è simulato solo con la misura dello schermo. Il motore è WebGL2 su SwiftShader.
- **Scenari.**
  - **normal:** partita pvp con seed fisso e un mythic (Gojo) alla prima estrazione.
  - **worst:** nomi giocatore di 16 caratteri (`WWWWWWWWWWWWWWWW` / `MMMMMMMMMMMMMMMM`). Squadra con i nomi e le serie più lunghi del roster: Saber (Artoria Pendragon), Sekiro: Shadows Die Twice e altri. Le 11 sinergie sono attive insieme e il modificatore è `cult-chaos`. Le squadre sono speculari, quindi la partita arriva per forza alla sudden death.
  - **online:** lobby con nome di 16 caratteri e un avversario reale collegato via WebSocket. Si catturano il dossier, la connessione instabile, la mossa dell'avversario remoto e l'avviso "avversario uscito".
- **Catture.** 39 fasi × 6 risoluzioni = 234. Per ogni cattura il gioco viene congelato (`timeScale 0`).
- **Cosa si misura.**
  - **Target 3D.** I rettangoli a schermo di slot, piedistallo, lastra sul piedistallo e lastre del duello, proiettati da `layout.ts` con la camera reale.
  - **Inchiostro dei pannelli.** Una griglia di 4 px con i soli pixel di testo e riempimenti; i gradienti di scrim sono contati a parte.
  - **Sovrapposizioni.** Tra pannelli, e tra pannelli e target attivi.
  - **Dimensione reale dei testi.**
  - **Contrasto.** Colore del testo contro i pixel del render reale dietro di esso, misurati su un secondo screenshot con i testi trasparenti. Il valore riportato è il 10° percentile.
  - **Troncamenti, doppioni, dimensione dei bersagli.**
  - **axe-core.**
  - **Tab ×10.**
  - **4 simulazioni CDP di daltonismo.**
- **Soglie.**
  - Label maiuscole mono/condensed: 11 px.
  - Testo da leggere: 12 px.
  - Contrasto: 4,5:1.
  - Bersagli: 24 px; 44 px su tablet.

## Numeri per risoluzione

Il simbolo ◆ indica le fasi di decisione:
- dossier di piazzamento P1/P2, a inizio e fine draft, e con slot in hover;
- final swap, prima e dopo la scelta;
- vittoria;
- dossier e avviso di rete online.

| | 1280×720 | 1366×768 | 1920×1080 | 2560×1440 | 3440×1440 | tablet |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Copertura HUD ◆, media (% schermo) | 27,7 | 26,1 | 19,3 | 13,9 | 10,6 | 25,4 |
| Copertura HUD ◆, massima | 29,5 | 27,9 | 21,5 | 17,9 | 17,1 | 28,4 |
| Copertura HUD, qualunque fase | 49,6 | 44,8 | 35,6 | 25,2 | 18,8 | 48,3 |
| Sagoma del tavolo coperta ◆, massima (%) | 24,1 | 20,7 | 13,0 | 6,2 | 4,7 | 20,3 |
| Target attivo coperto ◆, massimo (%) | 14,8 | 29,9 | 6,1 | 0 | 0 | 11,7 |
| Fasi con pannelli sovrapposti | 4 | 3 | 3 | 3 | 1 | 3 |
| Testi distinti sotto soglia | 434 | 435 | 298 | 106 | 106 | 438 |
| Corpo minimo misurato (px) | 6,6 | 6,6 | 8,5 | 9,5 | 9,5 | 6,6 |
| Testi distinti sotto 4,5:1 | 132 | 129 | 131 | 129 | 126 | 131 |
| Contrasto minimo | 1,16 | 1,00 | 1,00 | 1,00 | 1,14 | 1,33 |
| Testi troncati (distinti) | 13 | 4 | 4 | 4 | 4 | 13 |
| Informazioni ripetute in più pannelli | 47 | 47 | 47 | 47 | 47 | 47 |
| Bersagli < 24 px / < 44 px | 13 / 29 | 13 / 29 | 13 / 27 | 13 / 27 | 13 / 27 | 13 / 29 |

## Problemi trovati

1. **Testo troppo piccolo.**
   - **Causa.** Tutto il microtesto usa `.va-mono`, cioè 10 px × `--va-s`. Con `--va-s = clamp(innerHeight/1080, 0.78, 1.15)` diventa 7,8 px a 720p.
   - **Effetto.** Sotto soglia ci sono ledger (righe a 7,4 px), dossier (fino a 6,6 px), top bar, galleria, audio, lobby, banner, plate e numeri del duello.
   - **Entità.** Da 44 a 149 testi sotto soglia per fase, e i 9,5 px a 1440p non bastano ancora.
2. **Contrasto insufficiente sul render reale.** I casi peggiori:
   - pannello squadra di P2 sopra la tavola di vittoria: **1,0:1**, testo chiaro su carta (caso peggiore, da 1366 a 2560);
   - riga di aiuto in basso a 3440×1440: 1,14:1;
   - sottotitolo mythic sopra il lampo della cinematica: 1,16:1;
   - targa del round "02 / 07 · SPD" sopra lo spot: 1,25–1,3:1;
   - "— vuoto —": 2,09:1;
   - pip REROLL/SWAP spesi: 1,9:1;
   - chip del modificatore: 1,9–2,9:1;
   - placeholder: 2,1–2,3:1;
   - bottoni "Entra" e "Scambia": circa 2,1:1;
   - tasto ENTER: 1,6:1.
3. **Pannelli che si sovrappongono.** Tutti i valori sono a 720p.
   - **Vittoria (caso peggiore):** la tavola finale finisce sotto entrambi i pannelli squadra, P2 per 20 336 px² e P1 per 17 360 px²; a 2560×1440 si arriva a 80 112 px².
   - **Online, avversario remoto e avviso:** il banner "TURNO MMMM…" taglia entrambi i pannelli squadra, 8 528 px² ciascuno.
   - **Sudden death (caso peggiore):** lo stamp copre i numeri del duello P1, per 2 240 px².
4. **Target 3D coperti.**
   - **Swap ◆:** il pannello squadra di P1 copre lo slot P1·1 per il 29,9% a 1366×768, il 14,8% a 1280×720 e l'11,7% su tablet.
   - **Showdown:** lo stamp dell'esito copre la lastra del duello P1 per il 33,7% a 720p e il 45,5% su tablet.
   - **Sudden death:** lo stamp copre il 26–37% di entrambe le lastre.
   - **Card del modificatore:** copre il piedistallo al 100%.
   - **Dialogo di abbandono:** copre il piedistallo all'82% e 5 slot su 7 a 720p.
5. **Nomi troncati.** I pannelli squadra tagliano nomi comuni: "Satoru G…", "Scarlet W…", "John Cons…", "Moon Kni…", "Sonic the …", "Saber (Art…", "Shadow th…". Il roster passerà a circa 300 nomi, quindi il problema crescerà.
6. **Doppioni (47 voci).**
   - I nomi dei personaggi compaiono insieme nel pannello squadra e nel dossier, e nei pannelli squadra e nel duello.
   - I nomi dei giocatori compaiono in top bar, pannello squadra e dossier.
   - I codici categoria PWR…CAP compaiono in entrambi i pannelli squadra, nel dossier, nella tavola di vittoria e nelle incisioni del tavolo 3D.
   - "FINAL SWAP" compare in top bar e banner.
   - Il punteggio compare in top bar e sui LED del tavolo.
7. **Copertura dello schermo.**
   - Fasi di decisione: 27,7% medio a 720p contro 10,6% a 3440×1440. L'HUD non sfrutta lo spazio libero degli schermi grandi e ingombra quelli piccoli.
   - Altre fasi: il dialogo di abbandono arriva al 42,8–45,4% e l'avviso online al 49,6%.
8. **Accessibilità.**
   - axe segnala in tutte le 39 fasi una violazione grave: `label-content-name-mismatch` su `button[data-mute]`.
   - Il contrasto è tra le verifiche che axe lascia "incomplete".
   - Tastiera:
     - il canvas "VERSUS // ARCHIVE — tavolo 3D" riceve il focus senza anello visibile;
     - il Tab passa più volte da BODY;
     - gli input (codice stanza, nome, ricerca) non hanno anello, solo un cambio di bordo;
     - le colonne del dossier non sono raggiungibili, si usano solo le cifre 1–7;
     - SFX e Volume stanno nell'ordine di Tab durante il draft.
   - Bersagli piccoli: "SFX · ON" (49×12 px), "← menu" (37×12), "← titolo" (73×12), filtri galleria (46–98×22). Su tablet 29 bersagli sono sotto i 44 px.
   - Daltonismo: vermiglio e cobalto hanno luminanza quasi uguale, 1,26:1 in scala di grigi. In acromatopsia P1 e P2 si distinguono solo per la posizione. I contact sheet CVD sono in `shots/`.
9. **Bug del motore trovato con le proiezioni.**
   - **Causa.** `CameraRig` sposta l'obiettivo della Galleria con `camera.setViewOffset(1, 1, …)`, e three.js in quel caso imposta `camera.aspect = 1`. Il valore resta 1 anche dopo `clearViewOffset()`, finché la finestra non viene ridimensionata.
   - **Effetto.** Chi apre l'Archive Gallery e poi gioca vede il tavolo schiacciato in verticale: FOV verticale 62,9° invece di 38° nel draft, 65,8° invece di 40° nello swap.
   - **Dati falsati.** 11 catture a 1280×720 del baseline sono falsate da questo bug (galleria, modificatore, mythic, primo dossier e swap delle run normal e worst). Le altre risoluzioni passano da un ridimensionamento e sono corrette. Le zone del progetto usano quindi le proiezioni corrette (1366×768 riscalato).
   - **Correzione.** Una riga: `fullWidth` = aspect.
10. **Frame time.**
    - **Misure.** Su SwiftShader il frame dura circa 550 ms (p50) ed è dominato dal rendering software, quindi non dice nulla sull'HUD. Il costo dell'HUD sul main thread (style, layout, paint) è 0,50 ms per frame nel draft con hover e 0,26 ms nello showdown.
    - **Confronto prima/dopo.** Per il confronto la misura verrà estesa al tempo JS dei metodi HUD e a una finestra più lunga. La build "prima" è conservata, così la stessa misura si ripete su entrambe.

## Spazio libero dalla proiezione (camera ferma, valori corretti)

| Posa | 1280×720 | 1920×1080 | 3440×1440 | tablet 1180×820 |
| --- | --- | --- | --- | --- |
| Draft (idle) | slot y 229–450, piedistallo 554,171–727,377; banda alta 0–170, bassa 455–720 | slot y 343–675; banda alta 0–257, bassa 675–1080 | slot y 457–901; corsie laterali 0–750 e 2690–3440 | slot y 289–493; banda alta 0–236, bassa 493–820 |
| Swap | slot y 228–481 | slot y 342–721 | slot y 455–962 | slot y 288–522 |
| Showdown | lastre 337–1079 × 189–524; slot da y 479 | lastre 505–1618 × 283–786 | lastre 1113–2597 × 377–1048 | lastre 274–1047 × 231–581 |
| Vittoria | slot y 274–523, piedistallo 526,269–754,435 | slot y 411–784 | slot y 548–1045 | slot y 320–580 |
