# Playtest HUD · vecchia contro nuova

Il gate automatico dice se l'HUD **rispetta le misure**. Questo protocollo dice se **si gioca meglio**: si capisce di chi è il turno, si decide più in fretta, si legge dal divano.
Servono 45 minuti a coppia, un cronometro (o la registrazione dello schermo) e il foglio in fondo.

## 1. Le due build

Le due build hanno lo stesso roster (332) e le stesse regole, compresa la regola dello swap. Cambia solo l'HUD.

| Build | Commit | Avvio |
| --- | --- | --- |
| **A · vecchia** | `7c4b2b4`, cioè il roster unito e l'HUD di Fase B | `git worktree add ../va-A 7c4b2b4 && cd ../va-A && npm ci && npm run build && npx vite preview --port 4173` |
| **B · nuova** | la punta di `ccr-aff10ef1-8925el` | `npm run build && npx vite preview --port 4174` |

- Ai giocatori non si dice quale build è la nuova: si chiamano **«Archivio 1»** e **«Archivio 2»**.
- **Ordine alternato.** La coppia 1 gioca A poi B, la coppia 2 gioca B poi A. Se c'è una terza persona, gioca da sola contro la CPU, nell'ordine A poi B.
- **Postazioni.** Almeno una partita a **1366×768** (portatile) e, se possibile, una su **tablet in touch**. Il 2P locale si gioca **dal divano**, a circa 1,5–2 m dallo schermo.

## 2. Compiti

Il facilitatore legge il compito ad alta voce e **non aiuta**.
- Se una persona è bloccata da più di **60 s**, le dà un indizio e segna il compito come **assistito**.
- I tempi si prendono dal video quando c'è; altrimenti si usa il cronometro.

| # | Compito (detto al giocatore) | Cosa si cronometra | Cosa si annota |
| --- | --- | --- | --- |
| T1 | «Avviate una partita a due in locale.» | dal titolo alla prima estrazione | esitazioni nel menu, click a vuoto |
| T2 | Nessun compito: si osserva il draft. | per le scelte **1, 7 e 14** di ogni giocatore: dall'arrivo della lastra al click sullo slot | slot sbagliato o click annullato; chi guarda l'HUD e chi il tavolo; domande dette ad alta voce |
| T3 | **Domande lampo.** Il facilitatore mette in pausa (Esc, o il bottone pausa su tablet) dopo la 4ª e la 10ª estrazione e chiede: «Di chi è il turno?» e «In quale categoria questo personaggio batte l'avversario?» | tempo di risposta | risposta giusta o sbagliata |
| T4 | «Se questo personaggio non ti piace, cambialo.» Va detto una sola volta, a metà draft. | dalla frase all'uso del reroll | trova il comando da solo? capisce che ne ha uno solo? |
| T5 | «Trova il tuo totale in INTELLIGENZA.» | tempo fino alla risposta detta | dove lo cerca: tavolo, scheda o tasto S |
| T6 | **Final Swap.** Si osserva senza dire nulla, poi si chiede: «Chi ha l'ultima parola sullo scambio?» | tempo della decisione di ciascuno | risposta giusta (la squadra più debole)? scambio fatto o passato, e perché |
| T7 | Nessun compito: si osserva lo showdown. Alla vittoria si chiede: «Chi ha vinto VELOCITÀ, e perché?» | — | il ricordo è giusto? si citano bonus, sinergie o capitano? |
| T8 | «Togli l'audio, poi rimettilo.» | tempo per farlo | dove cerca il comando |
| T9 | Solo tablet: una partita intera col dito. | — | tocchi mancati su slot e bottoni; la pausa si trova? |
| T10 | Facoltativo, online su due dispositivi: «Create una stanza e giocate.» | dal titolo al primo draft con entrambi dentro | il codice si legge e si detta bene? lo stato della rete si capisce? |

## 3. Cosa annotare sempre

- **Errori:** slot sbagliato, click o tocco a vuoto, azione dell'avversario presa per propria.
- **Esitazioni di più di 3 s** davanti a una decisione, con il momento esatto.
- **Domande ad alta voce:** chi, cosa, perché? Vanno trascritte parola per parola.
- **Sguardo:** quante volte si guarda l'HUD invece del tavolo durante la scelta.
- **Momenti «wow» e momenti noiosi.** Un'animazione che stanca dopo la quinta volta conta.
- **Leggibilità dal divano:** frasi come «non leggo» o gente che si avvicina allo schermo.

## 4. Dopo ogni partita (2 minuti)

Ogni giocatore dà un voto da 1 (per niente) a 5 (del tutto):

1. Ho sempre capito di chi era il turno.
2. Quando dovevo scegliere, le informazioni che mi servivano erano lì.
3. L'interfaccia **non** mi copriva il tavolo.
4. Leggevo tutto senza sforzo dalla mia distanza.
5. Ho capito perché ho vinto o perso ogni categoria.

Dopo **entrambe** le partite si chiede: «Quale archivio preferisci, e perché? Cosa ti è mancato nell'altro?»

## 5. Come leggere i risultati

- Con 3–4 persone non ci sono statistiche: si cercano **differenze coerenti**, che vanno nella stessa direzione per tutti.
- Conta una differenza di **più del 25%** sul tempo mediano di un compito.
- Ogni **risposta sbagliata a T3 o T6** e ogni compito **assistito** è un problema da aprire, anche se capita una volta sola.
- Un voto medio sotto 4 su una domanda indica dove intervenire.
- I problemi si scrivono in una riga ciascuno: compito, build, cosa è successo, citazione. Si ordinano per frequenza e per gravità: un blocco pesa più di un'esitazione.

## Foglio di raccolta

```
Data ____  Postazione: 1366 / 1080p / tablet / altro ____  Distanza ____ m
Coppia ____  Ordine: A→B / B→A        Giocatori: P1 ______  P2 ______

                           Archivio 1 (__)        Archivio 2 (__)
T1 titolo→draft (s)        ______                 ______
T2 scelta 1/7/14 P1 (s)    __ / __ / __           __ / __ / __
T2 scelta 1/7/14 P2 (s)    __ / __ / __           __ / __ / __
T2 errori di slot          ______                 ______
T3 turno: ok?  tempo       __ __ / __ __          __ __ / __ __
T3 categoria: ok? tempo    __ __ / __ __          __ __ / __ __
T4 reroll (s)  trovato?    ______                 ______
T5 INTELLIGENZA (s) dove   ______                 ______
T6 decisione P1/P2 (s)     __ / __                __ / __
T6 «ultima parola» ok?     ______                 ______
T7 ricordo VELOCITÀ ok?    ______                 ______
T8 mute (s)                ______                 ______
Voti 1–5 (P1 | P2)         _ _ _ _ _ | _ _ _ _ _   _ _ _ _ _ | _ _ _ _ _
Preferenza e perché: ______________________________________________
Citazioni: ________________________________________________________
```
