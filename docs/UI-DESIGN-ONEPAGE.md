# HUD VERSUS // ARCHIVE — riepilogo di una pagina

Progetto completo: `DESIGN.md`, con le «Note di revisione» in fondo. Base: proposta C (griglia a 12 colonne, componenti persistenti, gate misurabili), con innesti da B (fix camera, zone sulla posa d'arrivo, swap in round) e da A (Targa unica, parole al posto dei codici, «vs 88 ▲27», pausa che blocca l'input).

**Premessa.** Il primo baseline è stato misurato con la camera ad aspect 1: `setViewOffset` lo forza e `clearViewOffset` non lo ripristina, quindi dopo la galleria il tavolo resta schiacciato. Passo 0: fix in `CameraRig`. Valgono l'ERRATA del BRIEF (21:10) e il baseline completo, che coincidono con le nostre proiezioni tranne nello showdown: dopo l'urto la lastra perdente esce dal margine stimato. Lì il target protetto diventa l'inviluppo prima e dopo l'urto, e i numeri del duello scendono a y 540–640.

## Matrice compressa

| Fase | Domanda → primario · secondario · nascosto |
|---|---|
| Titolo | Come comincio? → 4 voci in parole · marchio, una frase di regole (vera anche con OVERDRIVE) · conteggi per rarità |
| Lobby | Cosa mando all'amico? → codice + Copia link · attesa o «connessione in corso…», Annulla/Chiudi · modulo |
| Modificatore | Regola speciale? → nome + effetto (Targa) · barra 2,8 s · seed |
| Turno | Tocca a me? → «TOCCA A ■ P1» per ≤ 0,6 s · sede invertita, barra 3D · punteggio |
| Reveal | Chi è uscito? → nome · rarità · OVR su una riga, dopo la Targa · motto · colonne, tasti |
| Mythic | Che succede?! → la cinematica · titolo nella Targa · Testata, Scheda |
| Piazzamento | Dove lo metto? → 7 colonne: totale + «vs 88 ▲27» (l'avversario adesso) / «vs libero» · identità, sinergie col nome (max 2 + «+n»), Reroll [R] · occupanti (focus, hover o tocco) |
| CPU / remoto / invio | Devo fare qualcosa? → «● La CPU sta scegliendo…», colonne accese dallo sweep · attesa lunga nel prompt · tasti |
| Final swap | Conviene scambiare? → colonne «107 → 114» e «vs 104» (adesso), scelta di 2 · Scambia/Passa · sinergie. Nessun bilancio dei round: anticiperebbe lo showdown |
| Showdown | Chi vince il round? → «ROUND 2/7 · VELOCITÀ» (×2 sul Capitano con OVERDRIVE) + due numeri Mono · chip bonus · Scheda |
| Esito | Come siamo messi? → timbro «PUNTO A ■ P1» tra i numeri · striscia, punteggio nelle sedi · — |
| Sudden death | Chi decide? → due valori Capitani, moneta · formula · — |
| Vittoria | Chi ha vinto, e adesso? → «VINCE ■ ALFA 4—3» + Rivincita · come è stata decisa, striscia, MVP e Clutch in parole (niente ritratti) · Testata |
| Squadra (S) | Com'è messa la squadra intera? → tabella a 7 colonne al posto della Scheda: nomi brevi, totali, ◀/▶ · sinergie in conteggio · motti |
| Galleria | Come trovo X? → ricerca + griglia · filtri, dettaglio, ▶ entrata · — |
| Pausa (Esc) | Esco davvero? → Continua / Sì · online «Menu · la partita continua per Beta», seed · Scheda (input bloccato) |
| Rete | È bloccato? → riga nelle colonne 1–2 o 11–12, dal lato interessato (▲/✕) · — · «✓ online» dopo 3 s |

## Schermo, 1280×720, decisione

```
  0 ┌─────────────────────────────────────────────────────────────┐
 12 │ [■ ALFA   TU] [03/14 ▮▮▯… OVERDRIVE FINALE S] [BETA      ●] │ TESTATA
    │ [REROLL SWAP]                                 [REROLL SWAP] │ sedi su 2 righe
 56 │ ▲ rete (col. 1–2)                            (col. 11–12) ▲ │
 60 │              ┌──── TARGA · 1 occupante ────┐                │ banda alta
155 │· · · · · · · · · · ·  limite alto  · · · · · · · · · · · ·  │
    │                   lastra presentata                         │
220 │ slot P1           piedistallo            slot P2            │ TAVOLO
    │                                                             │ (≥ 82%)
473 │· · · · · · · · · ·  limite hard (slot) · · · · · · · · · · ·│
526 │ ══ LED P1 ══════════ barra turno ═════════ LED P2 ══        │ soft
549 │· · · · · · · · · ·  limite soft (LED)  · · · · · · · · · · ·│
568 │      ┌──────── SCHEDA 800×140 · 1 occupante ────────┐       │ banda bassa
688 │ Esc · menu                                       SFX ▮▮▮    │
720 └─────────────────────────────────────────────────────────────┘
```

Il ZoneSolver ricava le bande proiettando `layout.ts` con la posa di arrivo della camera (hook `onPose`), mai per frame. Lo spazio libero cambia con la posa: banda alta di 95 px nel turno e 67 nello showdown; banda bassa di 66 px nel reveal e 159 nella decisione.

## Cambiamenti più visibili

1. **Spariscono i ledger.** Il confronto passa nelle colonne: «vs 88 ▲27», valore di adesso dell'avversario. La squadra intera si apre con **S**, al posto della Scheda.
2. **Una cosa alla volta, davvero.** Una sola Targa in alto; ogni cambio di modo della Scheda la chiude subito. Il turno dura ≤ 0,6 s, poi collassa nella sede, che resta invertita.
3. **Il reveal è una riga sola.** Le 7 colonne arrivano quando la camera torna in idle, così non coprono più piedistallo e lastra.
4. **Parole al posto dei codici.** «ABILITÀ» anziché HAX; sinergie e modificatore col loro nome, mai «OVR», che si confonde con l'overall. Numeri in Mono 700 in box a larghezza fissa.
5. **Showdown pulito.** Il timbro sta tra i due numeri, sotto le lastre e fuori dalla loro traiettoria. Numeri in carta su targhette opache.
6. **Pausa e avvisi in basso.** Il tavolo resta visibile e l'input sotto è davvero bloccato (oggi 1–7, R, P e i clic passano). Online il menu dice che la partita continua.
7. **Tastiera senza sorprese.** Niente focus automatico; Invio e Spazio agiscono solo con una pressione nuova (tenerli premuti non piazza); nello swap «1, 3, Invio» scambia.
8. **P1/P2 si distinguono senza colore:** posizione, ■/●, tacche piene o tratteggiate, frecce ◀/▶, mezza barra turno. Nessun testo nel colore del giocatore: solo barre e inversione su carta.

## Limite di copertura

**Obiettivo 16,5%, tetto 18% di inchiostro** negli stati di decisione (piazzamento, swap, Squadra aperta, vittoria), nella run peggiore, su 6 risoluzioni, riga di rete inclusa, con **0 px² sui target 3D primari**. In più l'HUD copre **≤ 10% della sagoma del tavolo** in piazzamento e swap. Oggi: 25–32% dello schermo (pausa 45–51%) e fino al 13,7% del tavolo.

- **Perché 18.** CLAUDE.md chiede almeno l'80% di scena 3D visibile: il tetto assoluto è 20%, il gate 18%, e l'obiettivo del solver lascia margine a stime e transitori. Il tavolo da solo non riempie mai l'80% dello schermo, quindi lo protegge il secondo limite: lo spazio si toglie alle pareti, non al tavolo.
- **Perché non meno.** A 720p Testata 3,8% + Scheda 12,2% + angoli 0,5% fanno 16,45%. Scendere al 15% vuol dire togliere dal DOM «vs» o le parole delle colonne, perdendo accessibilità e misurabilità. Se l'area supera il budget, la Scheda passa a `compact`: toglie contenuto, mai dimensione del testo.

Altri tetti: reveal 8%, showdown 12%, mythic 6%, pausa e avvisi 18% (scrim α ≤ 0,4), galleria 35%, titolo 35% con piastre solo dietro marchio, menu e piede (≈ 21%).

## Domande aperte

1. **Ledger aboliti.** Due amici sullo stesso schermo vedono la squadra intera solo con **S** (persistente solo a 21:9, nelle corsie esterne). Va bene così, o la volete sempre visibile da 1920×1080 in su, al costo di circa 3 punti di copertura?
2. **Numeri sul tavolo.** Proviamo, dietro flag e spenta per default, l'anteprima del totale incisa nel pozzetto dello slot in hover? È solo ridondanza ed entra solo se supera 14 px e un contrasto di 4,5:1 sul render reale.
3. **Tablet.** Il tablet (1180×820, tocco) è un obiettivo? Se sì, serve `handlers.pause` nel director (senza Esc la pausa è irraggiungibile), la copertura stimata è ≈ 16,3% e il gate touch entra. Se no, lo dichiariamo non supportato e lo togliamo dal gate.

**Già inoltrato alla sottosessione roster:** campo `short` ≤ 14 caratteri (obbligatorio se il nome supera 14), nome e serie ≤ 28, motto ≤ 90, con un lint al build. Il roster espanso ha 332 schede: oggi 52 nomi superano i 14 caratteri e 2 superano i 28.
