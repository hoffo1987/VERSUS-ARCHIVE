# VERSUS // ARCHIVE — Progetto HUD definitivo

Base: **proposta C «Sistema»** (griglia svizzera a 12 colonne nel quadro 16:9, unità `--u` e linea di base `--bl`, componenti con DOM persistente, classi `.va-*` riusate, gate misurabili).
Innesti: da **B** il fix della camera, lo ZoneSolver sulla posa di destinazione, il reveal su una riga, lo swap espresso in round, la barra turno asimmetrica, le regole di degrado; da **A** la Targa unica, le parole al posto dei codici, «vs 88 ▲9», i suggerimenti progressivi, il blocco reale dell'input in pausa, la galleria che stacca i nodi.
Tutti i `must_fix` dei tre giudici sono risolti; il §11 ne riporta l'elenco con il punto del documento che li chiude.

**Numeri.** Le coordinate originali del BRIEF sono state misurate con la camera ad aspect 1 (bug P0, §3.0) e **non si usano**. Valgono l'**ERRATA del BRIEF (21:10)** e il baseline completo (`ui-baseline/audit.json`; il 720p si ricava da 1366×768 × 0,9375, come fa l'ERRATA). Le cifre di questo documento sono calcolate proiettando `layout.ts` con le pose di `CameraRig` (stessa formula di `fitFov`, aspect corretto, guard incluso). Coincidono con l'ERRATA entro pochi px in idle, swap, vittoria, 1080p, tablet e 21:9 (i nostri valori sono un po' più larghi perché includono didascalie, levitazione e guard). **Lo showdown no**: la posizione di riposo dopo l'urto è più larga del margine stimato, ed è corretta nel §3.2–§3.3. Le pose showdown (piedistallo, slot), mythic e galleria vengono dal baseline completo. **[DA BASELINE]** resta solo sulle stime dell'HUD (§3.5, §9), che il baseline attuale non può misurare.

---

## 0. Decisioni chiave

1. **Passo 0: fix dell'aspect in `CameraRig`.** È un commit separato, prima di tutto il resto. Poi `ui-audit` verifica `camera.aspect === innerWidth/innerHeight` dopo galleria → partita e si rifà il baseline. Nessuna costante del BRIEF entra nel codice.
2. **Tre gruppi visivi nelle decisioni: Testata, Scheda, tavolo.** Spariscono i ledger, la help line, la corsia dei toast in alto e il banner sopra i ledger.
3. **Una sola Targa** al centro della banda alta, con un occupante alla volta: turno, modificatore, FINAL SWAP, targa del round, sudden death, titolo mythic, testa della vittoria. Ha tre livelli (L1, L2, L3) scelti in base all'altezza libera. Alla fine collassa con un FLIP nel punto della Testata dove il dato resta.
   - **Ogni cambio di modo della Scheda chiude subito la Targa** (`finish()`): i tempi del director non aspettano la Targa (§7.1), quindi l'esclusività si impone qui e non con i timer.
4. **Il turno si legge in quattro modi, nessuno dei quali dipende dal colore**:
   - annuncio centrale di **≤ 600 ms**: «TOCCA A ■ P1», «TOCCA A TE», «TURNO DI ● CPU»;
   - sede attiva invertita (carta su grafite);
   - glifo e posizione;
   - barra turno asimmetrica sul tavolo.
5. **La Scheda ha tre modi.**
   - Reveal: una riga (nome · rarità · OVR · motto).
   - Decisione: identità più 7 colonne, ciascuna con la parola della categoria, il totale in Mono 700 e la riga «vs 88 ▲27» oppure «vs libero». Il «vs» è il valore **di adesso** dell'avversario (aura e sinergie possono cambiare): lo dicono il suggerimento e il testo per gli screen reader.
   - Swap: per colonna «107 → 114» e «vs 104» (valore attuale). **Nessun bilancio aggregato**: lo showdown è deterministico (tranne la moneta), quindi un «round vinti previsti» annuncerebbe il risultato a entrambi i giocatori e farebbe dello swap un risolutore a tentativi.
   Nessun «migliore» suggerito: decide il giocatore.
6. **Zone dalla proiezione della posa di arrivo.** Le calcola `ZoneSolver` con l'hook `onPose` e la funzione pura `poseProjection`, mai per frame.
   - Bande *hard* e *soft*.
   - Un pannello che attraversa più pose usa l'intersezione delle loro bande.
   - Degradi automatici, che tolgono contenuto e non rimpiccioliscono mai il testo.
7. **Testo solo su piastre opache** (grafite 0,92 dai bordi netti, oppure carta invertita). Niente veli radiali e niente `backdrop-filter`.
   - **Nessun testo nel colore del giocatore**: il lato si dice con glifo, posizione, barra di 4 px e inversione su carta. Quattro tinte di rarità distinte, nessuna verso il ciano.
   - Glifi univoci: ■ P1, ● P2, ✓ ▲ ✕ per la rete. Sono disegnati in SVG, non come caratteri.
8. **Tipografia solo con i pesi caricati** (Syne 700/800, Oswald 500/600, JetBrains Mono 400/700).
   - Tutti i numeri di gioco, duello compreso, sono in Mono 700, tabulare per natura.
   - Minimi a 720p: 12 px per la lettura, 11 px per le etichette, 14 px per le frasi in Oswald.
9. **Pausa e avvisi** sono un foglio nella banda bassa (`.va-modal > .va-card`), con il tavolo visibile.
   - Lo scrim blocca davvero l'input (keydown in cattura più puntatori).
   - Invio e Spazio sui bottoni dell'HUD non arrivano più al director, tranne durante un'entrata (vanno sempre al salto).
   - **Niente focus automatico** nel gioco: Invio e Spazio agiscono su una colonna o su «Rivincita» solo se il keydown è nato lì dopo l'apertura della decisione (§8.3).
10. **Copertura: obiettivo 16,5% di inchiostro reale, tetto 18%** negli stati di decisione (run worst, 6 viewport, riga di rete inclusa), con 0 px² sui target P0. L'obiettivo è il budget in px² del ZoneSolver; un gate a parte limita la quota di tavolo coperta (§9).
    - Contratti dei test invariati e API di `HUDController` identica.
    - Nessun pannello misurato annidato in un altro.

---

## 1. Matrice fase × informazione

**Zone** (definite nel §3):

| Codice | Zona | Dove |
|---|---|---|
| **T** | Testata | Sedi P1/P2 più binario centrale; `y ∈ [edge, mast-bot]` = 12–52 a 720p |
| **N** | Riga di rete | Sotto la sede interessata, colonne 1–2 o 11–12 (mai la colonna 3, che è della Targa) |
| **G** | Targa | Banda alta centrale, colonne 3–10, `y ∈ [mast-bot + gut, z-top-end]`; un solo occupante |
| **S** | Banda bassa | Scheda, Squadra (S), foglio di pausa/avviso, ticker, piede della vittoria; un solo occupante; colonne 3–10, ancorata a `H − edge` |
| **A** | Ancore 3D | Numeri del duello e timbro, fuori dai rettangoli P0 |
| **K** | Angoli bassi | K-L «Esc · menu» / «Spazio · salta»; K-R audio |
| **L** | Colonna sinistra | ≤ 44% del quadro: titolo, lobby, galleria. Piastre solo dietro marchio, menu e piede (pannelli misurati), mai a tutta altezza |
| **D** | Tavolo | Diegetico |
| **V** | Regioni `aria-live` | Invisibili |

| Fase | Domanda del giocatore | PRIMARIO | Secondario | Nascosto | Zona |
|---|---|---|---|---|---|
| Titolo | «Come comincio una partita?» | Menu a 4 voci in parole semplici: *Due giocatori · stesso schermo*, *Contro la CPU · allenamento*, *Online con un amico · codice stanza*, *Archivio · tutti i personaggi* | Marchio; una frase di regole («Pescate a turno 7 personaggi, uno per categoria. Nello scontro si gioca categoria per categoria: vince chi fa più punti.», vera anche con OVERDRIVE); riga tasti nel piede; SFX; ticker (a destra della colonna, per «ERRORE · partita interrotta») | Conteggi per rarità (→ testata della galleria); sottotitolo «draft comparativo» | L, K-R |
| Lobby · modulo | «Come entro in partita con il mio amico?» | Campo «Il tuo nome» + **Crea una stanza**; campo «Codice» + **Entra** | Errore sotto il campo che lo genera; nota «Ognuno gioca dal proprio schermo»; ← menu | Regole, marchio intero (ridotto al 60%) | L |
| Lobby · connessione | «Si sta collegando? Posso annullare?» | Testo di stato del director («Connessione in corso…») + **Annulla** (`[data-cancel]`, focus) | — | Modulo | L |
| Lobby · attesa | «Cosa mando al mio amico, e quando parte?» | Codice stanza grande (Mono 700) + **Copia link** (focus iniziale) | «In attesa dell'avversario…»; Copia codice; Chiudi stanza; «valida 6 ore»; link testuale selezionabile | Modulo | L |
| Modificatore | «Questa partita ha una regola speciale?» | Nome del modificatore (L1) + effetto in una frase | «Clic o Invio per iniziare» con barra di 2,8 s che si svuota; piedistallo acceso del colore del modificatore (D) | Seed dell'archivio (→ foglio di pausa) | G (dentro `.va-modal`); P0 = piedistallo; poi FLIP → chip nel binario |
| Inizio turno / estrazione | «Tocca a me?» | Targa per ≤ 600 ms (chiusa prima se la Scheda cambia modo): «TOCCA A ■ P1» / «TOCCA A TE» / «TURNO DI ● CPU» / «TURNO DI ● BETA», con kicker «ESTRAZIONE 03/14» | Dopo il FLIP: sede attiva invertita; tacca corrente; barra turno asimmetrica e LED degli slot liberi (D) | Punteggio (0–0: i LED sono spenti); sinergie | G → T |
| Reveal standard | «Chi è uscito? È forte?» | Riga unica nella banda bassa, che entra quando la Targa del turno lascia la scena: «Satoru Gojo · MYTHIC · OVR 86» + l'entrata 3D | Motto sulla stessa riga (cade se non ci sta); «Spazio · salta» in K-L | Colonne, proiezioni, tasti, Reroll, grado, Nº | S (una riga), K-L; P0 = piedistallo + lastra |
| Reveal mythic (cinematica) | «Che cosa sta succedendo?!» | La cinematica (D) | Targa ridotta: kicker «MYTHIC · OVR 86 · SATORU GOJO» + titolo della sequenza; «Spazio · salta» | **Testata, Scheda, ticker**; la riga di rete resta solo se ▲/✕ | G, K-L (modalità cinema, ≤ 6%) |
| Piazzamento (decisione, con reroll) | «In quale slot lo metto per vincere più categorie? O lo scarto?» | 7 colonne: «[3] HAX» + parola «ABILITÀ», **totale previsto** (Mono 700) con bonus «+15» in oro, **«vs 88 ▲27» / «vs libero»** (valore di adesso dell'avversario); con OVERDRIVE la colonna CAP porta «×2» | Identità (nome, rarità·OVR, sinergie che accende con la label: «CONSIGLIO DEL MALE 2→3», al massimo 2 + «+n»); barra base+bonus; prompt «Dove piazzi Satoru Gojo? · 1–7 o clic sul tavolo» (nelle prime 2 decisioni, il suggerimento lungo); **Reroll [R]**; colonne occupate: totale + «occupato» | Motto, grado, Nº; nome dell'occupante (a richiesta: hover, focus o tocco scrive «03 Abilità · Satoru Gojo · 115» nel prompt); squadre complete (→ **Squadra · S**) | S + T; P0 = slot liberi di chi gioca + piedistallo + lastra; soft = binario LED |
| CPU pensa | «Cosa fa la CPU? Devo fare qualcosa?» | Prompt «● La CPU sta scegliendo…»; la colonna si accende insieme allo sweep 3D (già esistente: `setHover` → `previewSlot`) | Identità e colonne in sola lettura; sede attiva | Tasti, Reroll, suggerimenti | S + T |
| Avversario remoto pensa | «Sta giocando? È connesso?» | Prompt «● Beta sceglie dal suo schermo…»; dopo 10 s compare «· 12 s» | Colonne in sola lettura; riga di rete sotto la sede di Beta se ▲/✕ | Tasti, azioni | S + N |
| Invio online in corso | «La mia scelta è partita?» | Prompt «Inviato · aspetto il tavolo…» (nessuna colonna marcata: `sending(seat)` non dice quale; con l'estensione facoltativa `sending(seat, action)` la colonna si marca) | Oltre 1,5 s il prompt aggiunge il contatore «· 2 s»; la riga di rete resta guidata solo da `netStatus` | Reroll, tasti | S |
| Final swap · scelta 2 slot | «Mi conviene scambiare due lastre? Quali?» | 7 colonne del mio team: parola, nome breve, totale attuale, «vs 104 ▼11» (valore attuale dell'avversario, che può ancora scambiare); scelta a interruttore (bordo di 2 px + «1»/«2») | Nota sul Capitano nei primi 2 swap («Il Capitano (7) dà l'aura alle altre 6: spostarlo cambia tutto»); dopo 2 scelte, nuovo totale delle due colonne («107 → 114»). **Nessun bilancio aggregato** | Sinergie; squadra avversaria per esteso (→ Squadra · S) | S; P0 = i 7 slot di chi scambia; binario rilasciato |
| Final swap · conferma/passa | «Confermo o lascio com'è?» | **Scambia [Invio]**, attivo con 2 scelte; disabilitato: bordo tratteggiato e «Scegli prima 2 slot». **Passa [P]** | «2 ⇄ 5» (quali colonne si scambiano) | — | S (riga d'azione) |
| Final swap · attesa altrui | «Tocca ancora a me?» | Prompt «● La CPU valuta i 21 scambi possibili…» / «● Beta sceglie lo scambio dal suo schermo…» | Colonne dell'altro in sola lettura | Azioni | S |
| Showdown · targa round | «Quale categoria si gioca adesso?» | Targa: «VELOCITÀ» (L1) oppure «ROUND 2/7 · VELOCITÀ» (L2, che è il caso normale a 16:9); con OVERDRIVE «ROUND 7/7 · CAPITANO · ×2» | Cella corrente della striscia nel binario; incisioni della categoria accese (D); descrizione solo in L1 | Scheda | G + T |
| Showdown · conteggio | «Chi ha il numero più alto?» | Due numeri (Mono 700) su targhette ancorate sotto le lastre | Chip «+13 SIN», «+4 CAP», «+2 MOD» in ordine d'arrivo; nome completo | — | A; P0 = lastre del duello espanse |
| Showdown · esito | «Chi ha preso il punto, e come siamo messi?» | Timbro tra i numeri: **«PUNTO A ■ P1»** + «VELOCITÀ · 97–77» | Punteggio nelle sedi «1 — 0»; cella ◀ nella striscia; LED vinto/perso sugli slot (D) | — | A + T |
| Sudden death (+ moneta) | «Parità: chi decide, e come?» | Targa «SUDDEN DEATH · decidono i Capitani», poi i due valori decimali | Formula «OVR + CAP/4 + aura» (L1; in L2 solo nel nome accessibile); timbro «MONETA D'ARCHIVIO» → «● BETA DECIDE» | — | G + A |
| Vittoria (decisione) | «Chi ha vinto, perché, e adesso?» | In alto: «VINCE ■ ALFA» + «4 — 3». In basso: **Rivincita** (prima fermata di Tab, senza focus automatico) / **Titolo** | Come è stata decisa («ai punti» / «in sudden death» / «dalla moneta d'archivio»); striscia delle 7 categorie (parola, ◀/▶, totali); MVP e Clutch su due righe, ricostruiti dall'indice della categoria con la parola («+27 in Intelligenza»). **Niente ritratti**: l'MVP è la lastra che si solleva sul tavolo | Testata; K-L (Titolo è nel piede) | G (testa) + S (piede) |
| Vittoria online · voto rivincita | «Il mio amico vuole la rivincita?» | `[data-rematch-line]`: «Beta vuole la rivincita» / «In attesa di Beta…» / «Beta ha lasciato la stanza», nella riga d'azione | Stato del bottone («Accetta la rivincita», «Rivincita · in attesa…»); in VICTORY la riga di rete non ripete «ha lasciato» (resta solo per ▲/✕ di linea) | Premi, se manca spazio | S |
| Galleria · griglia | «Chi c'è nell'archivio e come lo trovo?» | Ricerca + griglia | Filtri (medium, rarità) e conteggio «42 / 358 schede · 41 cult · 43 rare…» | Dettaglio, finché non si sceglie | L |
| Galleria · dettaglio | «Com'è fatto questo personaggio?» | Nome, rarità·OVR, 7 stat con parola, numero e barra | Serie, entrata (archetipo o nome della cinematica), Nº, **▶ Riproduci entrata [Invio]** | — | L |
| Galleria · entrata in riproduzione | «Guardo la sua entrata.» | Il 3D (piedistallo centrato a destra con il lens shift) | Titolo della sequenza (mythic) nella Targa, spostata a destra del pannello; «Spazio · salta» | — | L + G (dx) |
| Squadra (S, a richiesta) | «Com'è messa la squadra intera, mia e sua?» | Tabella orizzontale a 7 colonne: parola; ■ P1 nome breve + totale; ◀/▶/= (chi è avanti adesso); ● P2 nome breve + totale | Sinergie in conteggio («■ 6 · +41 · aura +5»), dettaglio al focus | Motto, barre | S (al posto della Scheda); a 21:9 persistente nelle corsie esterne |
| Abbandono (Esc) | «Voglio davvero uscire? Il gioco è fermo?» | Locale: foglio «Partita in pausa · Abbandonare?». **Online: «Menu · la partita continua per Beta»** (si ferma solo la timeline locale, l'avversario no). **Continua [Esc]** (focus: il foglio si apre con Esc) / **Sì, torna al titolo** | Online: «Se esci, la partita finisce anche per Beta»; modo · archivio #seed · stanza; riga dei tasti | Scheda (sotto il foglio) | S + scrim che blocca l'input |
| Rete · connessione instabile | «Il gioco è bloccato? È colpa mia o sua?» | Riga sotto la sede interessata: «▲ Beta offline · la partita aspetta» (sotto Beta) / «▲ Linea persa · riconnessione…» (sotto la mia) | La fase in corso resta com'è; i due toast di presenza dell'avversario («si è disconnesso», «è rientrato») vengono sempre assorbiti dalla riga | Riga «✓ online», che si nasconde dopo 3 s | N |
| Rete · avversario uscito / stanza persa | «È finita? Cosa faccio adesso?» | Foglio «PARTITA INTERROTTA» + **Torna al titolo** (`[data-ok]`) | Motivo in una frase | — | S + scrim |

**Regole trasversali**

- **Mai due primari insieme.** Mentre la Targa parla, la Scheda non cambia contenuto, e viceversa (§7). Poiché il director non attende `turn()` e risolve `swapIntro`/`showdownIntro` prima della fine dei banner di oggi, la regola si impone così:
  - ogni cambio di modo della Scheda chiude subito la Targa (`finish()`);
  - la Targa del turno dura ≤ 600 ms; quella di FINAL SWAP 1,2 s e quella di SHOWDOWN 1,3 s, cioè quanto le promesse.
- **Il giro dell'occhio nelle decisioni** è sempre lo stesso: tavolo → Scheda → tavolo. Niente di decisivo sta sopra il tavolo o ai lati.
- **Suggerimenti progressivi.** Valgono per le prime 2 decisioni di ogni tipo, con i flag in `localStorage`: `va.hint.place`, `va.hint.swap`, `va.hint.reroll`.
  - Piazzamento 1: «Metti il numero grande dove supera il "vs" (l'avversario adesso): vinci quella categoria · 1–7».
  - Piazzamento 2: «"vs libero": l'avversario non ha ancora riempito quella categoria · R = reroll».
  - Poi il prompt si accorcia: «Dove piazzi Satoru Gojo?».
  - Swap 1: «Puoi scambiare di posto 2 tue lastre, una volta sola».

---

## 2. Doppioni eliminati

| Informazione | Oggi compare in | Resta in | Sparisce da | Perché |
|---|---|---|---|---|
| Nome dei personaggi piazzati | Ledger ×2 + colonne del dossier + lastra 3D | **Lastra 3D**; a richiesta nel prompt (hover, focus, tocco); nelle colonne dello swap (nome breve); sotto il numero del duello; nella **Squadra · S** | Ledger (aboliti) | Nel draft decide il valore, non il nome; toglierli elimina anche i troncamenti («Satoru G…», «John Cons…») |
| Valore di ogni slot dell'avversario | Ledger | Riga **«vs»** della colonna | Ledger | Il confronto serve dove si decide, non nell'angolo opposto |
| Codici categoria (PWR…CAP) | Ledger ×2 + dossier + incisioni | **Parola** nelle colonne, nella Targa e nell'esito; il codice resta solo come etichetta piccola accanto al tasto («[3] HAX») e nell'incisione | Ledger; Targa ed esito (solo parola) | Chi gioca la prima volta non sa cosa sia BIQ; il codice + cifra è il ponte voluto con il pozzetto |
| Punteggio | Testata + LED | **Draft**: solo LED (0–0, spenti). **Showdown**: cifre nelle sedi (nella posa showdown i LED sono fuori quadro, y ≈ 939 a 720p). **Vittoria**: testa della vittoria | Testata in draft e in vittoria | 0–0 per 14 turni è rumore; in vittoria basta il tabellone |
| «FINAL SWAP» | Testata + banner + titolo del pannello | **Targa** per 1,2 s (la durata della promessa), poi etichetta del binario («SCAMBIO FINALE · ■ P1») | Il binario mentre la Targa parla; il titolo del pannello diventa il compito | Lo stesso dato non è mai visibile in due posti nello stesso istante |
| Turno attivo | Banner + nome in testata + nome nel prompt | Targa (≤ 600 ms) → **sede invertita** + barra turno (D) | Prompt («P1 · scegli lo slot» → «Dove piazzi…?») | La sede dice chi; il prompt dice cosa |
| Nome del giocatore | Testata + intestazione ledger + prompt + banner + toast | **Sede**; nella Targa solo durante l'annuncio | Ledger, prompt, toast | — |
| Avanzamento del draft | «DRAFT · 01/14» + tacche + «ESTRAZIONE 01/14» nel banner | Binario («ESTRAZIONE 03/14» + 14 tacche); kicker della Targa del turno | Doppio testo nello stesso istante: il binario mostra l'etichetta solo dopo il FLIP | — |
| Reroll/Swap disponibili | Spie a 7,8 px (1,9:1 quando spese) + «Reroll ×1» | **Chip di stato nella sede** (entrambi i giocatori); il bottone dice solo «Reroll [R]» | Il conteggio nel bottone | Stato contro comando (doppione ammesso, vedi sotto) |
| Sinergie | Ledger (fino a 6, «+n») + toast + filamenti | **Filamenti 3D** (stato); **ticker** (evento); sinergie dell'estratto con la label «CONSIGLIO DEL MALE 2→3» (al massimo 2 + «+n»: un personaggio può accenderne 5); bonus nel totale; conteggio nella Squadra · S, dettaglio al focus | Ledger | Per decidere serve cosa accende *questo* personaggio. Vocabolario unico: sempre la label, mai l'id del tag |
| Piazzamento / reroll eseguito | Toast + volo/espulsione 3D + prompt | **Volo/espulsione 3D** + `aria-live` | Toast | Il gesto 3D è già la conferma |
| Modificatore | Card modale sul piedistallo + chip | **Targa** d'apertura (2,8 s, saltabile) → **chip nel binario** con la label (FLIP); con STANDARD la chip non compare | La chip mentre la Targa parla; il codice breve «OVR» (si confonde con «OVR 86») | La card copriva il piedistallo al 100% |
| Esito del round | Timbro sopra la lastra P1 (26%) + numero ingrandito + «●» nel ledger | **Timbro tra i numeri** (fuori dai P0) + cella della striscia + punteggio | Timbro sopra le lastre; marcatori del ledger | — |
| Stato di rete | Chip in basso + toast + help line con la stanza | **Riga sotto la sede interessata** | I due toast di presenza dell'avversario (sempre assorbiti, per origine, non per tempo); stanza nella help line (→ foglio di pausa); in VICTORY «ha lasciato» (→ solo `[data-rematch-line]`) | Evento e stato dicevano la stessa cosa insieme. Gli altri toast («ERRORE · partita interrotta», «RIPRESA») passano sempre |
| Modo · archivio # · «esc menu» | Help line | **Foglio di pausa**; K-L solo «Esc · menu» | Help line | Serve a segnalare un bug, non a giocare |
| Tasti | Piede del titolo + help line + kbd nei bottoni | **Kbd nel bottone** a cui si riferiscono; elenco completo nel piede del titolo e nel foglio di pausa | Help line | Il tasto si impara dove si usa |
| Vincitore e punteggio in vittoria | Tabellone + Testata | Tabellone (testa) | Testata (nascosta in VICTORY) | — |

**Doppioni ammessi**, con il motivo:

- Cifra dello slot: incisione «03», fondo del pozzetto «3» e tasto «[3]» nella colonna. È l'indice che lega il comando all'oggetto.
- Chip di stato Reroll nella sede e bottone «Reroll [R]» nella Scheda: uno è lo stato (di entrambi i giocatori), l'altro è il comando (solo per chi decide).
- Etichette P1/P2 e celle della striscia: sono gli assi di lettura della stessa tabella.
- Annunci `aria-live` e testo `.va-sr`: non contano, sono un canale diverso.

Questo elenco è anche la lista `ALLOWED_DUPES` di `ui-audit` (§8.4): G9 conta come doppione solo ciò che ne resta fuori.

---

## 3. Zone riservate e griglia

### 3.0 Prerequisito: fix dell'aspect di `CameraRig` (commit separato)

`PerspectiveCamera.setViewOffset(fullWidth, fullHeight, …)` imposta `aspect = fullWidth / fullHeight`, cioè **1**, e `clearViewOffset()` non lo ripristina. Dopo una visita alla galleria il gioco resta schiacciato fino al resize successivo. `ui-audit` visita la galleria prima della partita, quindi l'intero baseline è stato misurato su quello stato.

```ts
// CameraRig.update(): ramo del lens shift
if (this.shiftCur !== prev || (this.shiftCur !== 0) !== (this.camera.view?.enabled ?? false)) {
  const aspect = this.camera.aspect;
  if (Math.abs(this.shiftCur) < 1e-4) this.camera.clearViewOffset();
  else this.camera.setViewOffset(1, 1, -this.shiftCur, 0, 1, 1);
  this.camera.aspect = aspect;          // setViewOffset lo forza a fullWidth/fullHeight
  this.camera.updateProjectionMatrix();
}
```

L'offset è espresso in frazioni (fullWidth = 1), quindi l'inquadratura della galleria resta la stessa. Da verificare a vista (§11).

**Quanto sbagliava il BRIEF** (1280×720). L'ultima colonna è l'ERRATA delle 21:10 o, dove l'ERRATA tace, il baseline completo (1366×768 × 0,9375):

| Target | BRIEF (aspect 1) | Calcolo del progetto | ERRATA / baseline completo |
|---|---|---|---|
| Slot idle (bordo d'ottone · con didascalie e levitazione) | y 286–411 | y 228–451 · **220–465** | y 229–450 |
| Piedistallo idle | 553,261 – 727,369 | 549,233 – 730,380 | 553,230 – 727,377 |
| Lastra presentata (inclinata −0,8, oscillazione ±0,55) | — | 585,164 – 694,301 | 602,171 – 678,296 (ferma) |
| LED punteggio + barra turno | — | y 526–540 | — |
| Reveal: lastra / piedistallo | 458,235 – 803,432 | 557,188 – 722,434 / 439,388 – 840,**633** | — (posa non catturata) |
| Showdown: lastre del duello | 188–1243 × 227–487 | ferme 306–973 × 189–511; con margine di carica 232–1047 × 136–511 | **dopo l'urto 337–1079 × 188–524** (perdente P2): il margine era stretto, §3.3 |
| Swap: slot | y 286–428 | y 220–496 | y 228–481 |
| Vittoria: slot / piedistallo | y 293–490 / 482,290 – 799,420 | y 261–544 / 522,276 – 757,438 | y 275–522 / 527,269 – 754,434 |

### 3.1 Unità, quadro, griglia (token)

```css
:root {
  /* unità: 1% dell'altezza del quadro 16:9 inscritto (dvh/dvw: niente salto della barra su tablet) */
  --u: min(1dvh, 0.5625dvw);                          /* 7,2 · 7,68 · 10,8 · 14,4 · 14,4 · 6,64 */
  --frame-w: min(100dvw, calc(177.78 * var(--u)));    /* quadro 16:9 centrato */
  --frame-x: calc((100dvw - var(--frame-w)) / 2);     /* 0, tranne 3440×1440 = 440 */
  --bl: max(4px, calc(0.5556 * var(--u)));            /* linea di base 4 · 4,3 · 6 · 8 */
  --hb: calc(var(--bl) / 2);                          /* aggancio delle interlinee */
  --edge: max(12px, calc(1.6667 * var(--u)));         /* 12 · 12,8 · 18 · 24 */
  --edge-b: max(var(--edge), env(safe-area-inset-bottom));
  --gut: calc(2 * var(--bl));                         /* 8 · 8,5 · 12 · 16 */
  --col: calc((var(--frame-w) - 2 * var(--edge) - 11 * var(--gut)) / 12);
  --span-8: calc(8 * var(--col) + 7 * var(--gut));    /* larghezza massima di Targa e Scheda */
  --guard: max(8px, calc(1.2 * var(--u)));            /* distanza minima da un target 3D */
  --hit: 24px;
  --mast-h: max(40px, calc(var(--hit) + 2 * var(--bl)), calc(5.5556 * var(--u)));  /* 40 · 42,7 · 60 · 80 · tablet 52 */
  --mast-bot: calc(var(--edge) + var(--mast-h));      /* 52 · 55,5 · 78 · 104 · tablet 64 */

  /* zone in px, scritte dal ZoneSolver. Qui c'è il ripiego della posa idle:
     esatto a qualunque aspect per idle e swap (fit pieno → la proiezione scala con --u) */
  --z-top-end:  calc(50dvh - 27.2 * var(--u) - var(--guard));  /* 155 a 720p */
  --z-bot-hard: calc(50dvh + 14.6 * var(--u) + var(--guard));  /* 473 */
  --z-bot-soft: calc(50dvh + 25   * var(--u) + var(--guard));  /* 549 */
  --z-bot: var(--z-bot-soft);                                  /* il solver sceglie soft o hard (§3.6) */
  --targa-h: calc(var(--z-top-end) - var(--mast-bot) - var(--gut));
  --band-b-h: calc(100dvh - var(--edge-b) - var(--z-bot));
}
@media (pointer: coarse) { :root { --hit: 44px; } }
```

La classe `.va-row12` (fascia a 12 colonne) usa `left: calc(var(--frame-x) + var(--edge))`, `width: calc(var(--frame-w) - 2 * var(--edge))` e `display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); column-gap: var(--gut)`.

Ogni pannello si posa con `grid-column`:

- sede P1: `1 / 4`; binario: `5 / 9`; sede P2: `10 / 13`;
- Targa e Scheda: `3 / 11` come larghezza massima, centrate e larghe quanto il contenuto.

`--va-s`, oggi calcolato in JS, va in pensione.

| Viewport | u | bl | edge | gut | guard | hit | frame-x / frame-w | col | mast-bot |
|---|---|---|---|---|---|---|---|---|---|
| 1280×720 | 7,20 | 4,0 | 12 | 8 | 8,6 | 24 | 0 / 1280 | 97,3 | 52 |
| 1366×768 | 7,68 | 4,3 | 12,8 | 8,5 | 9,2 | 24 | 0 / 1365 | 103,8 | 55,5 |
| 1920×1080 | 10,8 | 6,0 | 18 | 12 | 13,0 | 24 | 0 / 1920 | 146,0 | 78 |
| 2560×1440 | 14,4 | 8,0 | 24 | 16 | 17,3 | 24 | 0 / 2560 | 194,7 | 104 |
| 3440×1440 | 14,4 | 8,0 | 24 | 16 | 17,3 | 24 | **440** / 2560 | 194,7 | 104 |
| 1180×820 (tablet) | 6,64 | 4,0 | 12 | 8 | 8,0 | **44** | 0 / 1180 | 89,0 | 64 |

### 3.2 Bande libere per posa (px, guard incluso)

Proiezione corretta di `layout.ts`. Il valore a 1280×720 è il riferimento; gli altri sono calcolati allo stesso modo. Idle, swap e vittoria sono **confermati** dall'ERRATA e dal baseline completo entro ±8 px a tutte le risoluzioni (i nostri sono più larghi: didascalie, levitazione, guard). Lo showdown è stato **corretto** con le posizioni misurate dopo l'urto. Le righe mythic e galleria vengono dal baseline completo.

| Posa | Grandezza | 1280×720 | 1366×768 | 1920×1080 | 2560×1440 | 3440×1440 | 1180×820 |
|---|---|---|---|---|---|---|---|
| idle | `z-top-end` (lastra presentata) | **155** | 166 | 233 | 311 | 311 | 221 |
| idle | `z-bot-hard` (slot + didascalie) | **473** | 505 | 710 | 947 | 947 | 514 |
| idle | `z-bot-soft` (binario LED) | **549** | 585 | 823 | 1098 | 1098 | 584 |
| idle | corsie laterali (x) | <133 · >1146 | <142 · >1223 | <200 · >1719 | <267 · >2292 | <707 · >2732 | <123 · >1056 |
| reveal | `z-top-end` / `z-bot` | 179 / **642** | 191 / 684 | 269 / 963 | 359 / 1284 | 359 / 1284 | 223 / 702 |
| swap | `z-top-end` / hard / soft | 211 / 504 / 581 | 226 / 538 / 619 | 317 / 757 / 871 | 423 / 1009 / 1162 | idem | 273 / 543 / 613 |
| showdown | `z-top-end` (margine di carica) / fondo dell'inviluppo pre/post urto | **127** / **533** | 136 / 568 | 191 / 799 | 255 / 1065 | idem | 169 / 589 |
| showdown | inviluppo x delle lastre (perdente da entrambi i lati, guard incluso) | 192–1088 | 206–1160 | 289–1631 | 386–2174 | 826–2614 | 125–1055 |
| showdown | piedistallo (vuoto: fondale, §3.3) | 422,452 – 858,622 | 450,481 – 915,663 | 633,678 – 1287,933 | 844,903 – 1715,1244 | 1284,903 – 2155,1244 | 363,506 – 817,683 |
| showdown | slot visibili (P1 · P2, il resto è fuori quadro) | x 0–381 · 900–1280, y 479–720 | x 0–406 · 960–1366, y 511–768 | x 0–571 · 1349–1920, y 718–1080 | x 0–761 · 1799–2560, y 957–1440 | x 0–1201 · 2239–3440, y 957–1440 | x 0–320 · 860–1180, y 534–820 |
| mythic (cinema) | lastra / piedistallo | 583,196 – 683,368 / 507,360 – 761,455 | 622,209 – 729,393 / 540,383 – 811,484 | 874,295 – 1025,553 / 760,539 – 1141,682 | 1165,393 – 1367,737 / 1013,719 – 1521,908 | 1607,393 – 1808,737 / 1454,719 – 1962,908 | 530,240 – 635,419 / 451,410 – 715,508 |
| mythic (cinema) | P0 = lastra +25% → `z-top-end` | 571–696 × 175–390 → **166** | 609–742 × 186–416 → 177 | 855–1044 × 263–585 → 250 | 1140–1392 × 350–780 → 333 | 1582–1833 × 350–780 → 333 | 517–648 × 218–441 → 210 |
| galleria (lens shift) | lastra / piedistallo | 749,200 – 848,368 / 673,363 – 923,452 | 799,213 – 904,393 / 718,387 – 985,482 | 1123,300 – 1271,553 / 1009,544 – 1386,678 | 1497,400 – 1694,737 / 1345,725 – 1847,903 | 2051,400 – 2249,737 / 1900,725 – 2402,903 | 683,244 – 786,419 / 604,413 – 866,506 |
| victory | `z-top-end` / hard / soft | 252 / 552 / 659 | 269 / 589 / 703 | 379 / 829 | 505 / 1105 | idem | 299 / 609 / 721 |

**Spazi che ne derivano** (px):

| Spazio | 1280×720 | 1366×768 | 1920×1080 | 2560×1440 | 3440×1440 | 1180×820 |
|---|---|---|---|---|---|---|
| Targa del turno (idle ∩ reveal) | **95** | 102 | 143 | 191 | 191 | 149 |
| Targa del modificatore (sotto gli slot, senza lastra) | 151 | 161 | 227 | 303 | 303 | 201 |
| Targa dello showdown | **67** | 72 | 101 | 135 | 135 | 97 |
| Banda sotto le lastre del duello (numeri, timbro) | **175** (533–708) | 187 | 263 | 351 | 351 | 219 |
| Targa mythic (Testata nascosta: da `edge` a `z-top-end`) | **154** | 164 | 232 | 309 | 309 | 198 |
| Banda bassa idle, hard / soft | 235 / **159** | 250 / 170 | 352 / 239 | 469 / 318 | idem | 294 / 224 |
| Banda bassa reveal | **66** | 71 | 99 | 132 | 132 | 106 |
| Banda bassa swap, hard / soft | 204 / 127 | 217 / 136 | 305 / 191 | 407 / 254 | idem | 265 / 195 |
| Banda bassa vittoria, hard / soft | 156 / 49 | 166 / 52 | 233 / 74 | 311 / 98 | idem | 199 / 87 |
| Banda alta vittoria (Testata nascosta) | 240 | 256 | 361 | 481 | 481 | 287 |

**Schema a 1280×720, posa idle, decisione:**

```
y   0 ┌──────────────────────────────────────────────────────────────────────┐
   12 │[■ ALFA     TU]       [03/14 ▮▮▮▯…  OVERDRIVE FINALE  S]       [BETA ●]│ T  12–52
      │[REROLL SWAP  ]                                         [REROLL SWAP]│    (sedi su 2 righe)
   56 │ ▲ rete (col. 1–2)                                    (col. 11–12)    │ N
   60 │                 ┌──── TARGA: un occupante, 60–155 ────┐              │ G
  155 │- - - - - - - - - - - - - - - z-top-end - - - - - - - - - - - - - - - -│
  164 │                     lastra presentata (P0)                           │
  220 │ [slot P1 142–525]      [piedistallo 549–730]      [slot P2 754–1137] │ P0
  473 │- - - - - - - - - - - - - - - z-bot-hard - - - - - - - - - - - - - - - │
  478 │       decal «P1 · ALFA · TU»               decal «P2 · BETA»         │ D
  526 │ ═══ LED P1 ═══════════  barra turno  ═══════════ LED P2 ═══          │ soft
  549 │- - - - - - - - - - - - - - - z-bot-soft - - - - - - - - - - - - - - - │
  568 │        ┌──────── SCHEDA ≈ 240–1040 × 568–708 ────────┐               │ S
  684 │ Esc · menu                                                  SFX ▮▮▮  │ K
  720 └──────────────────────────────────────────────────────────────────────┘
```

### 3.3 Target protetti per fase

- **Hard / P0**: copertura HUD 0 px², a camera ferma. È un criterio del gate.
- **P1 (contesto)**: copertura ≤ 5% di ogni singolo target.
- **Soft**: protetto se l'occupante della banda ci sta (§3.6), altrimenti rilasciato.

| Fase | Hard / P0 | P1 | Soft |
|---|---|---|---|
| Titolo | Lastra del titolo (+0,2 u) | — | — |
| Modificatore | Piedistallo (disco + anello) | Slot | Binario |
| Inizio turno, reveal standard | Piedistallo + lastra (box di riposo con inclinazione −0,12) | Slot del giocatore di turno | — |
| Reveal mythic | Lastra + volume ingrandito del 25% (cinema; rettangoli nel §3.2) | — | — |
| Piazzamento (umano, CPU, remoto, invio) | Slot **liberi** di chi gioca + piedistallo + lastra presentata (inclinazione −0,8, oscillazione ±0,55, +0,045) | Slot occupati di entrambi; decal di lato | Binario LED + barra turno |
| Final swap (tutte le sottofasi) | I 7 slot di chi scambia | I 7 dell'altro, piedistallo | Binario |
| Showdown, sudden death | **Inviluppo delle posizioni di riposo** delle due lastre, prima e dopo l'urto, con il perdente da entrambi i lati (perdente +0,42 u in x e imbardata +0,25; vincitore +0,2 u, Showdown.ts), più il margine di carica in alto: 192–1088 × 127–533 a 720p (§3.2) | Slot visibili | Piedistallo: **fondale non protetto** (in showdown è vuoto, e numeri e timbro gli stanno davanti per costruzione: la banda sotto le lastre è tutta piedistallo) |
| Vittoria | Slot + piedistallo (l'onda di luce) | — | Binario fino alla fine dell'onda LED, poi rilasciato |
| Galleria | Piedistallo + lastra nel quadro spostato dal lens shift | — | — |
| Pausa, avvisi | Nessuno (input bloccato) | Il foglio resta nella banda bassa | — |

**Tolleranze**:

- 0% a camera ferma;
- ≤ 2% del target nei fotogrammi di transizione reveal → idle (la camera viaggia per 0,5–0,9 s);
- ≤ 2% nel **contraccolpo** dello showdown: il perdente esce per 0,24 s fino a 0,9–1,6 u in x (y +0,18, mai più in basso del riposo) e rientra in 0,42 s. Esce solo di lato, dove in showdown non c'è HUD;
- le traiettorie libere delle entrate (archetipi, cinematiche, `cameraTo` di `EntranceDirector`) sono coperte dalla modalità cinema e dal guard, non dalla proiezione.

### 3.4 Come il codice ricava i rettangoli

**Engine.** Aggiunte senza cambi di comportamento:

```ts
// CameraRig.ts
export function fittedFov(fov: number, weight: number, aspect: number): number;   // la formula di fitFov, ora pura; update() la riusa
export function poseProjection(pose: PoseName, aspect: number, out: THREE.PerspectiveCamera,
                               parallax?: { x: number; y: number }): THREE.PerspectiveCamera;
// posizione, target e FOV della posa, senza respiro, scuotimento e lens shift
onPose(cb: (pose: PoseName, duration: number) => void): () => void;
// chiamato da goTo()/snap() con la posa di DESTINAZIONE e la durata
```

`PRESENT_TILT` (oggi in MatchDirector), `REST_TILT` (EntranceDirector) e `FACE_YAW` (Showdown) passano in `layout.ts` come `export`. Stessi valori: cambia solo l'import.

**HUD.** `src/ui/hud/zones.ts`:

```ts
export interface Zones {
  pose: PoseName; topEnd: number; botHard: number; botSoft: number;
  laneL: number; laneR: number; tableL: number; tableR: number;
  p0: Rect[]; p1: Rect[]; soft: Rect[];
}
export class ZoneSolver {
  solve(pose: PoseName, phase: HudPhase, w = innerWidth, h = innerHeight): Zones;
  apply(z: Zones): void;   // setProperty delle variabili CSS su #hud solo se cambiano; data-pose sulla radice
  debug(): Zones;          // esposto come __VA.hud.zones() per l'audit
}
```

- **Target campione**, tutti da `layout.ts`:
  - pozzetti: `slotCenter ± SLOT_WELL/2` più il bordo d'ottone, con la didascalia (+1,10 u in z) a y 0 e y 0,2;
  - piedistallo: 48 punti per anello (poligono circoscritto) sul gradino di basalto (`baseR` + 0,16 a y 0,03 e 0,072), sulle staffe e i bulloni (r 1,44 a y 0,135), sul collare (`baseR` + 0,03 a y 0,166), sui bracci del calibro (r 1,27 a y 0,255) e sulla ghiera del tamburo (r 0,935 a `discTopY` + 0,015);
  - lastra presentata: box `SLAB` in `pedestalAnchor() + 0,18`, inclinazione `PRESENT_TILT`, yaw ±0,55;
  - lastra di reveal: box in `pedestalAnchor()`, inclinazione `REST_TILT`;
  - duello: inviluppo dei box di riposo in `duelAnchor(p)` (yaw ±`FACE_YAW`) e dopo l'urto, per entrambi i perdenti possibili (costanti di riposo del contraccolpo esportate in `layout.ts` insieme a `FACE_YAW`), più il margine di carica in alto;
  - piedistallo e slot in posa showdown e mythic: stessi campioni delle altre pose;
  - binario: le due piastre della console (`scoreLedPosition` da 0 a 6, + 0,41 per lato, profonde 0,26) e la lunetta della barra turno (4,42 × 0,21), alte 0,067 sullo smusso.
- **Geometria unica.** `zones.ts` esporta i campioni (`targetSamples(pose, phase)`), e `ui-audit` li usa al posto dei propri (oggi pozzetto 1,14 × 1,74 a y 0,045, piedistallo r 1,3 tra y 0 e 0,3, riquadro del gruppo lastra con i figli). Così G2 confronta la stessa geometria (§8.4).
- **Parallasse del puntatore** (±0,22 / ±0,11 u): si risolve 3 volte, con la camera centrata, (−0,22, +0,11) e (+0,22, −0,11), e si uniscono i risultati. Il respiro (0,035 u) sta nel guard.
- **Quando gira**:
  - su `onPose`: si usa subito la posa d'arrivo, così la banda bassa entra già al posto giusto mentre la camera viaggia (CLS 0);
  - al resize (debounce 100 ms, dopo `document.fonts.ready`);
  - al cambio di fase dell'HUD.
  - **Mai per frame.** Costo: circa 3 × 400 proiezioni, < 0,3 ms, con cache su `(posa, w, h, lensShift)`.
- **Senza `attach`.** Se `attach()` non è stato chiamato (test, vecchio main), l'HUD deduce la posa dalle proprie chiamate:

  | Chiamata | Posa |
  |---|---|
  | `matchStart`, `showModifier`, `dossier(…)` | idle |
  | `revealStart` | reveal, oppure mythic con cinematica |
  | `swapIntro` | swap |
  | `showdownStart` | showdown |
  | `victory` | victory |
  | `openGallery` | gallery |

  Valgono allora i ripieghi CSS del §3.1. In sviluppo un'asserzione confronta la posa dedotta con `rig.current`.
- **Asserzione di copertura** (in sviluppo, e nel gate tramite `__VA.hud.zones()`): 600 ms dopo ogni cambio di fase si confrontano i rettangoli dei pannelli con i P0 della camera viva. Se si sovrappongono: `console.warn('[hud] copre P0', pannello, target, px²)`.

**Regola d'intersezione.** Un pannello che vive attraverso più pose usa l'intersezione delle loro bande libere.

- La Targa del turno vive in idle → reveal, quindi `topEnd = min(idle, reveal)`.
- La riga di reveal usa la banda reveal.
- La Scheda di decisione usa la banda idle ed **entra all'arrivo**: parte quando il tween d'arrivo in idle ha superato il 60%, con la durata fornita da `onPose`, oppure subito se la camera è ferma.

### 3.5 Rettangoli dei pannelli

Valori a 1280×720 (stime di contenuto, ricalcolate a runtime dai token); tra parentesi il margine verso il target hard più vicino. Le altre risoluzioni scalano con i token: **[DA BASELINE]**.

| Pannello | 1280×720 |
|---|---|
| Testata (sedi + binario, piastre separate) | 12–1268 × 12–52; sedi ≤ 308 px (colonne 1–3) **su 2 righe**; binario 413 px (colonne 5–8). Budget nel §3.5.1 |
| Riga di rete | Colonne 1–2 o 11–12: 12–215 o 1065–1268 × 56–76 (56–92 se va a capo) |
| Targa L1 (turno) | ≤ 834 di larghezza, centrata × 60–140 (15 sopra la lastra presentata). Se la riga di rete è visibile e i due rettangoli si intersecano in x, la Targa parte sotto di essa e il solver ricalcola il livello (a 16:9 le colonne sono disgiunte e non succede) |
| Targa L2 (showdown) | centrata × 60–106 (21 sopra le lastre con margine di carica) |
| Modificatore (Targa L1 con descrizione) | centrato × 60–208 (3 sopra gli slot) |
| Riga di reveal | centrata, ≤ 834 × 652–696 (10 sotto il piedistallo in posa reveal) |
| Scheda · decisione | ≈ 800 × 140 → 240–1040 × 568–708 (95 dagli slot; 19 dal binario soft) |
| Scheda · swap | ≈ 720 × 156 → 280–1000 × 552–708 (48 dagli slot; binario rilasciato). Senza la riga del bilancio |
| Squadra · S (a richiesta) | ≈ 800 × 140 → 240–1040 × 568–708: lo stesso rettangolo della Scheda, che sostituisce (§3.6.4) |
| Numeri del duello | ≈ 186 × 100, centrati sotto gli ancoraggi di `setDuelAnchors` → **y 540–640** (7 sotto l'inviluppo con guard, 533), x ≈ 327–513 e 767–953 |
| Timbro | Centrato in x 640, larghezza ≤ distanza tra i blocchi − 2 guard ≈ 236 px, **y ≈ 540–600**, ruotato −3° |
| Vittoria · testa | ≤ 640 × 88, centrata × 12–100 (152 sopra gli slot) |
| Vittoria · piede | ≈ 620 × **140** → 330–950 × 568–708, nella banda hard (156 a 720p; 152 con i bersagli da 44 px). Entra dopo l'onda LED (§7.2) |
| Foglio di pausa / avviso | ≈ 520 × 120, centrato × 588–708 + scrim α 0,35 a schermo intero |
| Angoli K-L / K-R | «Esc · menu» ≈ 12–99 × 688–708 / audio ≈ 1152–1268 × 684–708 |
| Colonna sinistra (titolo, lobby) | Colonna di composizione ≤ 0,44 × frame-w = 0–563. **Piastre solo dietro marchio (≈ 520 × 150), menu (≈ 420 × 230) e piede (≈ 520 × 40)**, ciascuna un pannello misurato: ≈ 21% a 720p |
| Galleria | 0 – (span-4 + edge) ≈ 0–425 × 0–720; il lens shift centra il piedistallo nel resto |

#### 3.5.1 Budget di larghezza della Testata

Il contenuto peggiore va provato con nomi di 16 «W» e di 16 «M».

| Elemento | 1280×720 | Tablet 1180×820 |
|---|---|---|
| **Sede** (colonne 1–3) | 308 | 283 |
| Riga 1: ■ 12 + nome + tag «TU»/«CPU» ≈ 28 + spazi e padding 32 | nome ≤ 236: 16 «W» a 16 px ≈ 210 | nome ≤ 211: 16 «W» a 16 px ≈ 210 |
| Riga 2: chip REROLL ≈ 55 + chip SWAP ≈ 40 + spazio 8 | ≈ 103 | ≈ 103 |
| Showdown: punteggio Mono 700 a destra, alto 2 righe (2ch ≈ 24 + spazio 8) | il nome scende a ≈ 14 px | ≈ 13 px |
| Adattamento del nome | Una volta, in `matchStart`, con `measureText`: da `--t-name` fino a **12 px**, mai sotto; a 12 px 16 «W» ≈ 158 px entrano sempre | idem |
| Altezza | 20 + 16 + 4 = 40 (`--mast-h`) | 52; le sedi **non contengono bersagli**, quindi due righe di testo bastano |
| **Binario** (colonne 5–8) | 413 | 380 |
| «03/14» in Mono 700 `--t-label` (la parola «ESTRAZIONE» sta nel kicker della Targa e nel nome accessibile) | 40 | 40 |
| 14 tacche da 5 px + 13 spazi da 3 px | 109 | 109 |
| Chip MOD: la **label** in Oswald `--t-word` (la più lunga, «OVERDRIVE FINALE»), mai il codice «OVR»; con STANDARD non c'è | ≤ 104 | ≤ 104, alta 44 |
| Bottone-icona «S» (nome accessibile «Squadra», `aria-keyshortcuts="S"`) | 24 | 44 |
| Spazi (3 × 8) + padding (2 × 8) | 40 | 40 |
| **Totale binario** | ≈ 317 (margine 96) | ≈ 337 (margine 43) |

Sul tablet la Testata ha **una sola riga di bersagli** da 44 px (chip MOD e «S» nel binario), che entra nei 52 px.

### 3.6 Regole di degrado automatiche (misurabili)

1. **Binario soft.** Se l'altezza naturale dell'occupante della banda bassa è ≤ `H − edge-b − z-bot-soft`, il binario è protetto (`--z-bot = soft`). Altrimenti viene rilasciato (`--z-bot = hard`).
   - Decisione e Squadra: protetto a tutte le risoluzioni (140 ≤ 159 a 720p).
   - Swap: rilasciato (lì il prompt dice di chi è lo scambio).
   - Vittoria: rilasciato dopo l'onda LED.
2. **Livelli della Targa.** Il solver confronta `--targa-h` con le altezze naturali di ciascun livello, misurate una volta dopo `fonts.ready` su varianti nascoste, e scrive `data-level`:
   - **L1** (≥ altezza di kicker + titolo-l, ≈ 80 a 720p): due righe; la descrizione si aggiunge solo se ci sta.
   - **L2** (≥ ≈ 46): una riga, «kicker · titolo» in `--t-title-m`.
   - **L3**: la Targa non appare e il testo diventa l'etichetta del binario.
   - Esito: turno e modificatore sono L1 ovunque; lo showdown è L2 a 16:9 (67–135 px) e L1 sul tablet (97).
3. **Densità della Scheda, guidata da un budget in px².** Il solver calcola `budget = 0,165 · W · H − Testata − angoli − riga di rete (se visibile)` sui rettangoli reali, dopo `fonts.ready` e a ogni cambio della riga di rete. Imposta `data-density="compact"` se l'area naturale della Scheda supera il budget **oppure** se `scrollHeight > --band-b-h` (`ResizeObserver`). Si toglie contenuto, in quest'ordine:
   - la barra base+bonus (≈ −10 px di altezza: −0,9 punti a 720p);
   - la riga delle sinergie dell'identità (il bonus resta nel totale);
   - il prompt, che si piega nell'identità.
   - Mai sotto i minimi tipografici; il binario può essere rilasciato, i target hard mai.
4. **Squadra · S (registro a richiesta).** È l'unico sostituto dei ledger, quindi ha forma e tetto propri.
   - **Variante banda** (a richiesta, ovunque): tabella **orizzontale a 7 colonne**, una per categoria, nello stesso rettangolo della Scheda che sostituisce (≈ 800 × 140 a 720p, altezza ≤ banda bassa soft; mai sopra `z-bot-hard`). Ogni colonna ha 6 righe da 16 px a `--t-meta`/`--t-word`, a specchio attorno al confronto: parola · ■ nome breve P1 (`short`, fit fino a 12 px, poi 2 righe al posto della parola) · totale P1 in Mono 700 · ◀/▶/= (chi è avanti **adesso**) · totale P2 · ● nome breve P2. Con i conteggi e il padding: ≈ 136 px. In fondo, una riga di conteggi: «■ 6 · +41 · aura +5   ● 4 · +22»; il dettaglio delle sinergie (label, slot, bonus) compare al focus o al tocco del conteggio, nel prompt della tabella. Slot vuoto: «—» in `--c-ink-3`.
   - **Variante corsie** (persistente): solo se la corsia esterna è ≥ 280 px e H ≥ 900, cioè oggi solo a 3440×1440: due colonne verticali (7 righe parola · nome · totale, più il conteggio delle sinergie), ≈ 400 × 284 ciascuna, in x 24–707 e 2732–3416, y 120–404. È un'**eccezione dichiarata al quadro 16:9** (regola 5): le corsie interne al quadro misurano solo 267 px.
   - Stato `team-open` nel gate con il suo tetto (§9, G5).
   - **Chiusura**: S, Esc (in cattura, senza aprire la pausa), il bottone «×», oppure un tasto di gioco (1–7, R, P), che agisce normalmente. Un clic fuori dalla tabella la chiude ed è **consumato** (`pointerdown` e `click` in cattura su `window`): non piazza la lastra.
   - **Il tasto S** vale solo nelle fasi DRAFT_*, FINAL_SWAP, SHOWDOWN e SUDDEN_DEATH. È ignorato su titolo, lobby, galleria, vittoria, pausa e negli input di testo.
5. **Pannelli a 21:9.** Tutto l'HUD di gioco resta nel quadro 16:9 centrato (x 440–3000), che sta dentro il bordo del tavolo (x 397–3042). Fanno eccezione la galleria, agganciata al bordo sinistro dello schermo, e la Squadra persistente nelle corsie esterne (regola 4).
6. **Tablet / `pointer: coarse`.**
   - Vale solo se il tablet è dichiarato obiettivo (domanda aperta nell'ONE-PAGE); altrimenti la viewport esce dal gate come «non supportata».
   - Bersagli di 44 px; la Testata sale a 52, con una sola riga di bersagli (§3.5.1).
   - Nessuna informazione solo su hover: il tocco (o il clic) su una colonna occupata lo gestisce l'HUD, che scrive l'occupante nel prompt e **non chiama `slotKey`**: niente `nudgeTaken`, niente scuotimento né suono d'errore.
   - Dopo i suggerimenti, il prompt si piega nell'identità e Reroll entra nel blocco identità (§9).
7. **Fuori scopo**: verticale e larghezze sotto 900 px. Il gate li segnala come «non supportati».

---

## 4. Diegetico: cosa va sul tavolo, cosa no

| Elemento | Decisione | Perché | Costo |
|---|---|---|---|
| **LED di punteggio** (esistono) | Unico punteggio del draft (0–0, spenti) e celebrazione in vittoria. In showdown il punteggio è nelle sedi | Nella posa showdown i LED escono di quadro (y ≈ 939 a 720p) | 0 |
| **Barra turno asimmetrica** (D2) | Diventa una mezza barra che scorre verso il lato attivo (`scale.x` 0,5, `position.x` ±1,05, 600 ms); piena e centrata quando è neutra | Segnale di **posizione**: valido in acromatopsia, dove vermiglio e cobalto stanno a 1,26:1 | XS · ≈ 12 righe in `SceneManager.setTurn` |
| **LED degli slot liberi** (esistono) | Pulsano; con `prefers-reduced-motion` diventano fissi | — | XS · ≈ 6 righe |
| **Fondo del pozzetto** | La cifra del tasto è grande («3»), il codice piccolo («HAX»). Sparisce «— SLOT LIBERO —», che proiettato è alto ≈ 3 px | Collega direttamente il tasto [3] della colonna allo slot e risolve l'ordine a specchio di P2 | XS · `wellFloorTexture` ≈ 10 righe, nessun costo a runtime |
| **Decal di lato** «P1 · ALFA · TU» | Si rigenera in `matchStart` tramite `attach` (`setSideLabels(names, localSeat)`); oggi dice «P1 · VERMIGLIO» | Risponde sul tavolo a «qual è il mio lato?» (decisivo online). Conta solo come rinforzo: se l'altezza delle maiuscole proiettate è < 14 px resta decorazione, perché la sede porta già il dato | S · ≈ 20 righe, una `CanvasTexture` 768×128 per lato (l'aspetto del decal 2,6 × 0,43) a partita, disegnata dopo `ensureFonts()` di `textures.ts` (che attende già `document.fonts.ready`), come il fondo del pozzetto |
| **Incisioni della categoria del round** | In showdown si accendono in ottone su entrambi i lati: `highlightCategory(i \| null)`. **All'uscita** (`clearDuel` dell'ultimo round, abbandono a metà showdown, ritorno al titolo) l'HUD chiama `highlightCategory(null)` e ripristina le scritte del tavolo (`setSideLabels(null)`) | Ponte tra la cella della striscia e il tavolo; non è testo nuovo | XS |
| **Anteprima nel pozzetto** (D1 di B / eco di C) | **Spenta per default**, dietro il flag `?diegetic=wells`. Variante da provare per prima: eco solo sullo slot in hover o focus | Ammessa solo se, sul render corretto a 720p, l'altezza delle maiuscole proiettate è ≥ 14 px (B stima ≈ 27) e il contrasto è ≥ 4,5:1 con il bloom. Stile da incisione retroilluminata (ottone/carta), mai da insegna al neon. **È solo ridondanza**: i 7 totali restano nel DOM. Nessun «migliore» | S · 1–2 g: `SlotAnchor.setEcho(text \| null)`, `CanvasTexture` riusata, ridisegno solo al cambio |
| Nomi delle sinergie sui filamenti | **No** | Testi lunghi in prospettiva, illeggibili a 720p, non misurabili | — |
| Prompt, istruzioni, modificatore, rete, menu | **No** | Devono essere accessibili (`aria-live`, focus) e misurabili; in 3D subiscono bloom, scorcio e movimento | — |
| Numeri della decisione come unico portatore | **No** | Il DOM è l'unico posto dove dimensione, contrasto e screen reader si garantiscono | — |
| Gettoni Reroll/Swap, avanzamento del draft sui LED, codice categoria sul piedistallo, numeri del duello in mesh | **No** | Doppioni, doppio significato dei LED, collisione con i numeri del duello, nuova dipendenza (font SDF) | — |

**Collegamento.** `main.ts` aggiunge una riga: `hud.attach({ rig: sm.rig, table: sm })`. L'HUD chiama `table.setSideLabels`, `highlightCategory` e (se il flag è attivo) `setEcho`, e legge `scoreWaveDuration(laps)` per la vittoria (§7.2). Ogni uscita dalla partita passa da `hideMatch`, che azzera tutto ciò che l'HUD ha acceso sul tavolo. **`MatchDirector` non cambia**: il director chiama già `sm.setTurn`.

---

## 5. Scala tipografica

**Famiglie caricate** in `main.ts`: Syne 700/800, Oswald 500/600, JetBrains Mono 400/700. **Nessun altro peso**: un grassetto sintetizzato si vede.

- **Mono 700** per tutti i numeri che contano (totali, duello, punteggi, codice stanza) e per le etichette attive.
- **Mono 400** per le righe di dati.
- **Oswald** per parole e frasi.
- **Syne 800** solo per titoli e nomi.

**Formula**: `--t-x: clamp(MIN, calc(A + B * var(--u)), MAX)`, lineare tra u = 7,2 (720p) e u = 10,8 (1080p), con il tetto a 1440p. Le interlinee si agganciano alla mezza base: `round(nearest, calc(size * R), var(--hb))`.

| Token | Ruolo | Famiglia · peso | 720p | 1080p | 1440p | Clamp | Interlinea | Cassa · spaziatura |
|---|---|---|---|---|---|---|---|---|
| `--t-label` | Etichette brevi, codici, kbd, stati | Mono 400 (700 se attiva) | **11** | 13 | 15 | `clamp(11px, 7px + .5556u, 15px)` | 16 / 18 / 20 | MAIUSCOLO +0,12em, ≤ 24 caratteri |
| `--t-meta` | «vs 104 ▼11», «+15», serie, conteggi | Mono 400 | **12** | 14 | 16 | `clamp(12px, 8px + .5556u, 16px)` | 16 / 18 / 20 | tabulare |
| `--t-word` | Parole delle colonne («INTELLIGENZA»), bottoni, chip | Oswald 500 | **12** | 14 | 16 | `clamp(12px, 8px + .5556u, 16px)` | 16 / 18 / 20 | MAIUSCOLO +0,04em |
| `--t-body` | Frasi: motto, descrizioni, note, avvisi | Oswald 500 | **14** | 17 | 20 | `clamp(14px, 8px + .8333u, 20px)` | 20 / 24 / 28 | tondo · ≤ 52ch |
| `--t-prompt` | Prompt della Scheda | Oswald 500 | **15** | 19 | 23 | `clamp(15px, 7px + 1.1111u, 23px)` | 20 / 24 / 28 | tondo · ≤ 72 caratteri, 1 riga |
| `--t-name` | Nomi dei giocatori nelle sedi | Oswald 600 | 16 | 21 | 26 | `clamp(16px, 6px + 1.3889u, 26px)` | 20 / 24 / 28 | MAIUSCOLO +0,02em |
| `--t-menu` | Voci del titolo | Oswald 600 | 22 | 28 | 34 | `clamp(22px, 10px + 1.6667u, 34px)` | 24 / 30 / 36 | MAIUSCOLO +0,02em |
| `--t-num-m` | Totale della decisione, punteggio nelle sedi | **Mono 700** | 20 | 28 | 36 | `clamp(20px, 4px + 2.2222u, 36px)` | 24 / 32 / 40 | tabulare |
| `--t-title-s` | Nome del personaggio (Scheda, galleria), timbro | Syne 800 | 22 | 30 | 38 | `clamp(22px, 6px + 2.2222u, 38px)` | 24 / 32 / 40 | −0,01em; fit fino a 18, poi 2 righe |
| `--t-title-m` | Targa L2, titolo mythic | Syne 800 | 28 | 41 | 54 | `clamp(28px, 2px + 3.6111u, 54px)` | 30 / 42 / 56 | MAIUSCOLO −0,02em |
| `--t-title-l` | Targa L1 (turno, categoria, modificatore) | Syne 800 | 40 | 58 | 76 | `clamp(40px, 4px + 5u, 76px)` | 40 / 58 / 76 | MAIUSCOLO −0,02em |
| `--t-code` | Codice stanza, punteggio della vittoria | **Mono 700** | 32 | 48 | 64 | `clamp(32px, 4.4444u, 64px)` | 1,0 | tabulare |
| `--t-num-xl` | Numeri del duello | **Mono 700** | 48 | 72 | 96 | `clamp(48px, 6.6667u, 104px)` | 1,0 | tabulare |
| `--t-title-xl` | Nome del vincitore | Syne 800 | 56 | 84 | 112 | `clamp(56px, 7.7778u, 112px)` | 0,92 | MAIUSCOLO −0,02em |
| `--t-brand` | VERSUS // ARCHIVE | Syne 800 | ≈ 74 | ≈ 111 | ≈ 148 | `min(14.4u, larghezza colonna ÷ rapporto «ARCHIVE» misurato)` | 0,88 | −0,02em |

A 1366×768 i valori sono il 3–7% sopra quelli di 720p. Sul tablet (u 6,64) valgono i minimi di 720p.

**Regole**

- **Minimi a 720p**: 11 px solo per le etichette maiuscole di 24 caratteri o meno; 12 px per tutto ciò che si legge; 14 px per le frasi in Oswald (un condensato a 12 px non regge una frase). `ui-audit` oggi classifica «etichetta» ogni testo maiuscolo ≤ 40 caratteri in Mono od Oswald: va allineato a queste regole (§8.4).
  - Il clamp garantisce i minimi per costruzione e il gate li misura.
  - Valgono anche per kbd, chip, sottovoci, disabilitati e placeholder.
- **Numeri tabulari**: `font-variant-numeric: tabular-nums lining-nums` su tutti gli `[data-num]`.
  - I numeri di gioco sono tutti in Mono (monospaziato): ogni cifra ha la stessa larghezza, ma il **numero di cifre** cambia durante il conteggio (0 → 97 → 115). Il box del numero ha quindi larghezza fissa, `inline-size: 3ch` allineato a destra (4ch dove serve il segno), e G13 misura quel box.
  - Syne non porta mai numeri che cambiano.
- **Maiuscolo spaziato** solo per etichette di 24 caratteri o meno (`ROUND 2/7`, `MYTHIC · OVR 86`, codici, stati). Frasi, prompt e avvisi vanno in tondo con la maiuscola iniziale. La spaziatura scende da 0,18em a 0,12em.
- **Misure di riga**: body ≤ 52ch; prompt ≤ 72 caratteri su una riga (a 720p, 15 px Oswald ≈ 100 caratteri disponibili); motto ≤ 72 caratteri, una riga nel reveal (cade se non ci sta).
- **Larghezze critiche verificate** (720p, colonna di 82 px, interno 74):
  - «INTELLIGENZA» in `--t-word` ≈ 68 px;
  - «vs 104 ▼11» in Mono 12 = 10ch = 72 px;
  - «115 +15» ≈ 62 px.
  - Se una parola supera l'interno, scende a 11 px (minimo per un'etichetta) e il gate controlla 0 troncamenti.
- **Nomi**:
  - personaggio nella Scheda: `--t-title-s` con fit fino a 18 px, poi 2 righe con `text-wrap: balance`; mai ellissi;
  - colonne swap e Squadra: campo `short` facoltativo (≤ 14 caratteri); ripiego sul nome intero, su una riga fino a 12 px, poi 2 righe;
  - giocatori (≤ 16 caratteri, `NAME_MAX`): adattati **una volta** in `matchStart` con `measureText`, da `--t-name` fino a 12 px e mai sotto; prova con 16 «W» e 16 «M» (§3.5.1);
  - sinergie nella riga dell'identità: al massimo 2, con la label, poi «+n» (un personaggio può accenderne 5: 4 tag + serie).
- **Contratto dati con la sottosessione roster** (attiva ora, roster verso 300–360 schede; va inviato subito, non a fine lavori):
  - `short?` ≤ 14 caratteri, obbligatorio quando `name` supera 14;
  - `name` ≤ 28, `series` ≤ 28, `tagline` ≤ 90 (il motto nel reveal cade se non entra in una riga);
  - un lint nel build che fallisce oltre i limiti. Il roster espanso (332 schede, branch `claude/roster-expansion`) non rientra: 52 nomi oltre 14 caratteri senza `short`, 2 nomi oltre 28 (fino a 36), 1 serie oltre 28. Il contratto è stato inviato alla sottosessione roster il 6/12.
- **Glifi** (■ ● ▲ ▼ ◀ ▶ ✓ ✕ ⇄): componenti SVG inline (`<i class="va-g" data-g="p1" aria-hidden="true">`, maschera CSS, 0,72em), non caratteri. I subset latin di `@fontsource` non contengono le Geometric Shapes, e il ripiego su un font di sistema cambierebbe larghezza e disegno. Il testo per gli screen reader sta accanto, in `.va-sr`.

---

## 6. Colore e contrasto

**Piastra**: `--c-plate: rgb(14 15 18 / .92)`, con bordi netti e filetto di 1 px `rgb(242 237 228 / .16)`. Niente `backdrop-filter`. Caso peggiore: bianco pieno dietro, che dà **#212225**. Tutti i contrasti sono calcolati su grafite e su quel caso.

| Token | Valore | Uso | Su grafite | Su piastra (peggiore) |
|---|---|---|---|---|
| `--c-ground` | `#0E0F12` | Grafite; testo su carta | — | — |
| `--c-ink-1` | `#F2EDE4` | Testo primario | 16,4 | 13,6 |
| `--c-ink-2` | `#B9B3A8` | Secondario | 9,2 | 7,6 |
| `--c-ink-3` | `#9E988E` | Disabilitati, placeholder, «usato», colonne occupate: **minimo per il testo** | 6,7 | 5,6 |
| `--c-ink-4` | `#8E897F` | **Solo segni** (barre vuote, tacche future) | 5,5 | 4,6 |
| `--c-p1` / `--c-p2` | `#E83828` / `#1D5BFF` | **Solo riempimenti e segni** (barre di lato, tacche, LED, glifi ■/●: segni non testuali ≥ 3:1). Mai testo | 4,6 / 3,6 | 3,8 / 3,0 |
| ~~`--c-p1-ink` / `--c-p2-ink`~~ | **eliminati** | Nessun testo nel colore del giocatore. L'enfasi P1/P2 è l'inversione su carta con la barra del colore (vermiglio 3,6:1, cobalto 4,5:1 sulla carta). Il `#8AA8FF` era un azzurro pastello che scivolava verso il «blu AI» vietato da CLAUDE.md §2 | — | — |
| `--c-accent` | `#E6B84C` | Bonus, mythic, vincitore | 10,3 | 8,6 |
| `--c-r-common` / `rare` / `epic` / `mythic` | `#A3A6AB` / **`#D08A4A`** / **`#8FA6BF`** / `#E6B84C` | Etichetta di rarità, sempre con la parola. Il bronzo resta bronzo: rare e mythic distano 1,53:1 in luminanza, con tinte diverse (arancio e oro). EPIC è un acciaio brunito desaturato (il `#4FA89A` stava vicino al ciano vietato); da common lo separano la tinta più blu e la parola | 7,9 / 6,8 / 7,6 / 10,3 | 6,5 / 5,6 / 6,3 / 8,6 |
| `--c-ok` / `--c-warn` / `--c-bad` | `#6FBF73` / **`#F0A030`** / **`#FF8A7A`** | Rete, solo sul glifo ✓ ▲ ✕ e sulla barra di 2 px della riga; la parola resta in `--c-ink-1`. «warn» è un'**ambra distinta dall'oro**: l'oro (kintsugi) resta esclusivo di bonus, mythic e vincitore. «bad» è distinto dal vermiglio | 8,6 / 8,9 / 8,4 | 7,1 / 7,4 / 6,9 |

**Come si arriva a ≥ 4,5:1 sul render reale**

1. **Ogni testo dell'HUD sta su una piastra opaca** (Scheda, Targa, sedi, numeri del duello, foglio, vittoria, ticker, angoli) **oppure su carta invertita**. Con la piastra al 92% ogni token di testo resta ≥ 5,6:1 anche con il bianco pieno dietro (flash mythic, impatti). Il gate lo misura comunque al p10 del render, anche nei fotogrammi di flash.
2. **Inversione carta** (fondo `--c-ink-1`, testo `--c-ground`, 16,4:1) per i segnali forti: sede attiva, timbro dell'esito, Targa del turno. La barra laterale del colore giocatore su carta regge 3,6 (vermiglio) e 4,5 (cobalto): ≥ 3:1 per i segni non testuali.
3. **Colonna del titolo**: colonna di composizione ≤ 44% del quadro, con **piastre grafite 0,92 solo dietro marchio, menu e piede** (bordo netto e filetto), ciascuna un pannello misurato da `ui-audit`. Niente fondo a tutta altezza: costerebbe il 44% di copertura contro un tetto del 35% e, su `.va-title` (fuori dai PANELS), `ui-audit` non lo vedrebbe. Il marchio non finisce mai sul tavolo illuminato (oggi «ARCHIVE» arriva a x 1090).
4. **Niente opacità sul testo.**
   - I disabilitati usano `--c-ink-3`, bordo tratteggiato, `cursor: not-allowed` e una spiegazione con `aria-describedby` («Scegli prima 2 slot»): «Scambia» passa da 2,08 a 5,6:1, «Entra» da 2,06 a 5,6:1.
   - Le kbd usano fondo `#2A2B2F` e testo `--c-ink-2`.
   - I segmenti base (carta) e bonus (oro) delle barre, che tra loro stanno a 1,59:1, sono separati da 2 px; il «+15» è scritto.
5. **Numeri del duello** in `--c-ink-1`. Il vincitore passa in `--c-accent`, il perdente in `--c-ink-2`; il colore del giocatore è una barra di 4 px in cima alla targhetta. Oggi il «77» cobalto sulla scena è a 1,09:1.
6. `@media (prefers-contrast: more)`: piastre all'1,0, `--c-ink-2` → `--c-ink-1`, filetti al 50%. `forced-colors: active`: bordi in `CanvasText`, focus in `Highlight`, i tratteggi restano.

**P1/P2 senza colore.** In scala di grigi vermiglio e cobalto stanno a 1,26:1 (e non c'è più testo tinto). Ogni elemento con `data-side` porta indizi non cromatici:

| Canale | P1 | P2 |
|---|---|---|
| Posizione | Sempre a sinistra (sede, riga di rete, numero del duello, metà della barra turno) | Sempre a destra |
| Sigillo | **■** quadrato pieno, a sinistra del testo | **●** cerchio pieno, a destra del testo (a specchio) |
| Tacche del draft | Piene | Tratteggiate a 45° (`repeating-linear-gradient` 2 px su 2 px) |
| Esito (striscia, timbro) | **◀** verso P1 | **▶** verso P2; pari `=`; round da 2 punti `◀◀` / `▶▶` |
| Turno | Sede **invertita** (luminanza) + mezza barra a sinistra | idem, a destra |

I glifi sono **univoci**: ■ e ● solo per i giocatori; ✓ ▲ ✕ solo per la rete (niente cerchi, per non richiamare ●). ◆ non si usa. «CPU» e «TU» sono etichette di testo nella sede, senza glifo proprio.

---

## 7. Motion

### 7.1 Token

```css
:root {
  --dur-tap: 90ms;      /* hover, pressione, flash di un valore */
  --dur-state: 160ms;   /* cambio di stato, focus, dissolvenza minima, uscite */
  --dur-swap: 240ms;    /* contenuto che cambia in un pannello, FLIP brevi */
  --dur-panel: 360ms;   /* ingresso/uscita di pannello, FLIP Targa → Testata */
  --dur-stage: 560ms;   /* cambio di modo della Testata (draft → showdown), testa della vittoria */
  --stagger: 30ms;      /* scalino tra le 7 colonne / celle */
  --ease-enter: cubic-bezier(.2, .7, .1, 1);    /* l'attuale --va-ease: decelera e si posa */
  --ease-exit:  cubic-bezier(.4, 0, 1, 1);
  --ease-move:  cubic-bezier(.65, 0, .35, 1);   /* FLIP */
  --ease-snap:  cubic-bezier(.2, 1.4, .4, 1);   /* solo timbro e chip del duello */
  --move-s: var(--bl);                          /* traslazioni d'ingresso 4/6/8 px */
  --move-m: calc(2 * var(--bl));
}
@media (prefers-reduced-motion: reduce) {
  :root { --dur-panel: 160ms; --dur-stage: 160ms; --dur-swap: 0ms; --stagger: 0ms;
          --move-s: 0px; --move-m: 0px; --ease-snap: linear; }
}
```

`src/ui/hud/motion.ts` porta gli stessi valori a GSAP e WAAPI (`DUR.panel = .36` …) e legge `CALM` da `matchMedia` con un listener. È l'unica fonte di verità.

**Durate attese (invariate).** Sono solo quelle delle **promesse** che MatchDirector e Showdown attendono:

- modificatore 2,8 s, o prima con clic, Invio o Spazio;
- `swapIntro` 1,2 s (oggi il banner resta 1,8 s, cioè 0,6 s oltre la promessa: la Targa ora dura 1,2 s);
- `showdownIntro` 1,3 s (oggi banner 1,4 s: la Targa ora dura 1,3 s);
- `roundPlate` 0,45 s;
- conteggio base 620 ms, chip 220 ms con passo 320 ms;
- sudden death 1,1 s, moneta 1,1 s, `suddenDeathIntro` 1,2 s.

**Non è una durata di contratto**: `turn()` non viene atteso (MatchDirector chiama `reveal()` subito dopo, righe 776–779), quindi la Targa del turno ha durata libera e scende a ≤ 600 ms. Lo stesso vale per `victory()`: `Showdown.victory` attende 1,1 s, ma l'onda LED (`scoreWave` con 3 giri) dura ≈ 2,4 s dal suo avvio, cioè finisce ≈ 1,3 s dopo `victory()`.

### 7.2 Coreografia per fase (una cosa alla volta)

| Fase | t (ms) → cosa entra |
|---|---|
| **Inizio turno** | 0: la sede si inverte (`--dur-state`) e la barra 3D scorre (600 ms, director); la Targa del turno entra (`--dur-state`, `--move-s` dall'alto). Resta fino a **600 ms** al massimo. A 600 parte il **FLIP visivo**, che è la sua uscita: la Targa vola verso il rettangolo della sede (scala e traslazione, `--dur-panel · move`), poi `.va-hidden`, e la tacca corrente pulsa. Esce subito (`finish()`) se parte una cinematica mythic o se la Scheda cambia modo (entrata saltata, `autoSkipEntrances`). |
| **Reveal standard** | La riga della banda bassa entra quando la Targa del turno lascia l'hold (≈ +600 ms dall'inizio del turno; subito se la Targa è già chiusa): sale di `--move-s` (`--dur-swap`); K-L passa a «Spazio · salta». |
| **Reveal mythic** | 0: Testata e Scheda escono (`--dur-state`), cinema attivo. `mythicTitle(card)`: il titolo entra (`--dur-stage`). `mythicTitle(null)`: esce (`--dur-state`). A fine cinematica la Testata rientra (`--dur-panel`). |
| **Decisione** | Il cambio di modo chiude la Targa (`finish()`), se ancora presente. La riga di reveal si trasforma nell'identità della Scheda (FLIP del nome, `--dur-panel`). Al 60% del tween verso idle entrano le colonne: la parola, poi totale e «vs» (`--dur-state`, `--stagger`); poi barra, prompt e Reroll (+240). Totale ≤ 450 ms. Hover o focus su una colonna: `--dur-tap`, in sincrono con l'hover 3D. Il focus **non** si sposta. |
| **Piazzato** | La Scheda esce (`--dur-state · exit`). Il volo della lastra è «la cosa»: nessun toast. All'atterraggio la tacca si riempie. |
| **Sinergia** | Dopo l'atterraggio il ticker entra nella banda bassa (`--dur-swap`), resta 1600 ms ed esce. Cede subito il posto alla riga di reveal successiva. |
| **Final swap** | 0: Targa «FINAL SWAP» (`--dur-panel`) per **1,2 s**, la durata della promessa. Poi FLIP verso l'etichetta del binario. `swapPrompt` porta la Scheda in modo swap e, se la Targa è ancora lì, la chiude (`finish()`). Seconda scelta: i nuovi totali delle due colonne compaiono (`--dur-swap`); `swapped()`: le due colonne si scambiano con un FLIP (`--dur-panel`), in sincrono con le lastre. |
| **Draft → Showdown** | Targa «SHOWDOWN» con kicker «7 categorie · {`gs.maxPoints`} punti in palio» (8 con OVERDRIVE), per **1,3 s**. Le 14 tacche si dissolvono nelle 7 celle della striscia (FLIP dell'altezza del binario, `--dur-stage`, celle con `--stagger`; con OVERDRIVE la cella CAPITANO porta «×2»). Le sedi scambiano i chip Reroll/Swap con le cifre del punteggio (`--dur-swap`). `roundPlate` prende la Targa con priorità ≥ e la chiude se serve. |
| **Round** | Targa della categoria (`--dur-panel`) → 450 → numeri ancorati (`--dur-swap`) → conteggio → chip (`--ease-snap`) → timbro (`--dur-state`, scala 1,06 → 1 e rotazione −3°; con moto ridotto né scala né rotazione) → cella della striscia e punteggio (`--dur-state`) → `clearDuel`: escono numeri, timbro (rimosso dal DOM) e Targa (`--dur-state`). |
| **Vittoria** | Una sola timeline, con t = 0 alla chiamata di `victory()`. 0: la Testata esce (`--dur-state`) e la testa del vincitore entra (`--dur-stage`). A t = **fine dell'onda LED** (`scoreWaveDuration(3)` letto tramite `attach`, ≈ +1300 ms; ripiego fisso 1300 ms senza `attach`) entra il piede, che copre il binario LED: striscia (celle con `--stagger`) → +200 premi → +400 azioni. Nessun focus automatico: «Rivincita» è la prima fermata di Tab ed è armata solo per keydown nati dopo la comparsa delle azioni. |
| **Pausa** | Lo scrim sale a 0,35 (`--dur-state`) e il foglio sostituisce l'occupante della banda bassa (`--dur-panel`). Alla chiusura avviene l'inverso e il focus torna dove era. |

### 7.3 Interrompibile, sempre

- **Transizioni CSS per classe e attributo** (`is-on`, `data-mode`, `data-level`): se lo stato si inverte a metà, la transizione riparte dal valore corrente.
- **GSAP**: `overwrite: 'auto'` e un `MotionScope` per componente con `skip()`, cioè `progress(1)`. **WAAPI**: `finishAll()` prima di ogni nuovo stato.
  - Spazio o clic durante un'entrata: il director salta, l'HUD porta a fine i propri tween di reveal.
  - Un tasto 1–7 o un clic durante la cascata delle colonne la chiude e la scelta vale subito.
  - Un nuovo occupante della Targa con priorità ≥ chiude il precedente (`finish()`).
  - Un cambio di modo della Scheda (reveal → place, place → swap, watch → place…) chiude la Targa (`finish()`): è la regola che rende vera «una cosa alla volta» con i tempi reali del director.
- **Attese** con `gsap.delayedCall`: si congelano con la pausa (il director mette `globalTimeline.timeScale(0)`) e si chiudono al cambio di fase.
- **Promesse** (`showModifier`, `swapIntro`, `showdownIntro`, `roundPlate`, `duelCount`, `suddenDeath*`, `confirmQuit`): stesse durate di oggi, e si risolvono subito al salto.

### 7.4 prefers-reduced-motion

- Traslazioni a 0, scale a 1, FLIP istantanei. Le dissolvenze restano (160 ms).
- I conteggi saltano al valore finale nella stessa finestra temporale, con un solo tick SFX: il ritmo dello showdown resta invariato.
- La tacca corrente e i LED degli slot non pulsano (contorno fisso); il timbro non ruota.
- La camera ha già `CALM`.
- Gate: in una run con `reducedMotion: 'reduce'`, `document.getAnimations()` non contiene animazioni con keyframe di `transform` di durata > 0.

### 7.5 Aggiornamenti per parti e FLIP

- **Niente `innerHTML` dopo la costruzione.** Ogni componente costruisce il proprio DOM una volta (`h()`) e tiene i riferimenti.
  - `text(el)` restituisce un setter che scrive `textContent` solo se il valore cambia.
  - `flag(el, cls)` fa toggle solo al cambio; `setVar(el, '--v', x)` solo al cambio.
- **`toast(html, color)` del director** (contiene `<b>`): si analizza con un `<template>` inerte; si copiano solo nodi di testo, e `<b>` diventa `<strong>`. Nessuna stringa diventa markup.
- **`childList` ammessi**:
  - creazione e rimozione di `.va-stamp` (`quit-test` vuole 0 timbri nel DOM);
  - nodi del ticker;
  - stacco e riattacco delle miniature della galleria.
- **FLIP** (`flip(nodes, mutate)` con WAAPI: misura, muta, rimisura, trasformazione inversa in `--dur-panel · --ease-move`; nulla se `CALM`):
  1. Targa → sede, modificatore → chip, FINAL SWAP → etichetta del binario (FLIP *visivo*: si anima la Targa verso il rettangolo di destinazione, nessun nodo cambia genitore);
  2. riga di reveal → identità della Scheda;
  3. binario draft → showdown;
  4. scambio delle due colonne nello swap;
  5. viste della lobby (altezza del pannello).
- **Spazi riservati**: le righe «totale» e «vs» esistono anche in reveal (vuote, `visibility: hidden`), così le colonne non cambiano altezza.
- **Per frame**: `frame(camera)` scrive solo `transform` sulle due targhette del duello, limitate alla finestra. Niente letture di layout; `contain: layout paint` su ogni pannello; `will-change` solo durante la transizione.

---

## 8. Architettura del codice HUD

### 8.1 File

```text
src/ui/
  HUDController.ts      facciata: STESSI membri pubblici di oggi; traduce gs in dati semplici e delega
  OnlineLobby.ts        stessa API (open/busy/waiting/error/close, handlers); 3 viste persistenti
  hud/
    tokens.css          griglia, zone, tipo, colore, motion (§3, §5, §6, §7)
    hud.css             componenti (prefisso va-, BEM); sostituisce l'attuale src/ui/hud.css
    dom.ts              h(), text(), flag(), setVar(), show(el, on) con inert e blur del focus, flip()
    glyphs.ts           <i class="va-g" data-g="p1|p2|up|down|left|right|ok|warn|bad|swap">
    motion.ts           DUR/EASE, CALM, MotionScope (skip), finishAll()
    zones.ts            ZoneSolver (§3.4), __VA.hud.zones()
    live.ts             regioni aria-live polite/assertive con deduplica (1 s) e limite assertive (1 ogni 3 s)
    hints.ts            suggerimenti progressivi (localStorage)
    Masthead.ts         .va-top: sedi ×2, binario (etichetta, tacche | striscia, chip MOD, bottone Squadra · S)
    NetLine.ts          .va-net (fratello di .va-top): riga sotto la sede interessata (colonne 1–2 / 11–12), data-tone, data-side; assorbe i 2 toast di presenza
    Targa.ts            gestore di occupazione della banda alta (priorità, livelli L1/L2/L3, FLIP verso la Testata)
    TurnBanner.ts       .va-banner (occupante della Targa)
    Slate.ts            .va-plate: FINAL SWAP, SHOWDOWN, targa del round, sudden death
    MythicTitle.ts      .va-mythic
    Scheda.ts           .va-dossier: modi reveal | place | watch | sending | swap
    Ticker.ts           .va-toasts: banda bassa, un messaggio per volta, coda ≤ 3, scarto dopo 3 s
    Duel.ts             .va-duel ×2 (ancorati) + Stamp (.va-stamp, nodo fratello, creato e rimosso)
    VictoryBoard.ts     .va-victory: testa (zona G) + piede (zona S), [data-rematch], [data-rematch-line]
    Sheet.ts            .va-modal > .va-card[data-kind=modifier|pause|notice]; trappola del focus; blocco dell'input
    TeamSheet.ts        .va-team: Squadra · S, data-variant=band (tabella orizzontale a richiesta) | lanes (21:9, corsie esterne)
    SystemCorner.ts     .va-help: «Esc · menu» / «Spazio · salta»
    AudioControl.ts     .va-audio: interruttore SFX + volume
    TitleMenu.ts        .va-title (__brand, __menu, __foot); ospita la lobby
    Gallery.ts          .va-gallery: ricerca, filtri, griglia persistente (cache dei nodi), dettaglio
```

**Regola dei pannelli misurati.** Nessun pannello che `ui-audit` misura è annidato in un altro, altrimenti il suo inchiostro conterebbe due volte e nascerebbero false collisioni.

- `.va-net`, `.va-banner`, `.va-plate`, `.va-mythic`, `.va-stamp`, `.va-toasts`, `.va-help`, `.va-audio` e `.va-team` sono fratelli di `.va-top` e `.va-dossier` sotto `#hud`.
- `.va-stamp` non sta dentro `.va-plate` né dentro `.va-duel`.
- La Targa è un **gestore**, non un contenitore: posiziona nodi fratelli nella stessa zona e garantisce che ne sia visibile uno solo.

### 8.2 API dei componenti (estratti)

```ts
// Targa.ts: occupazione esclusiva della banda alta
type TargaKind = 'banner' | 'plate' | 'mythic' | 'modifier' | 'victoryHead';
const PRIORITY: Record<TargaKind, number> = { banner: 1, plate: 2, modifier: 3, victoryHead: 3, mythic: 4 };
class Targa {
  claim(kind: TargaKind, el: HTMLElement, opts?: { hold?: number; collapseTo?: () => DOMRect }): Release;
  // finish() dell'occupante con priorità ≤; data-level da zones; FLIP visivo verso collapseTo
  finish(): void;   // porta l'occupante allo stato finale (collassato) senza animazione; la chiama anche la Scheda a ogni cambio di modo
}
// hold: banner ≤ 0,6 s · FINAL SWAP 1,2 s · SHOWDOWN 1,3 s · targa del round fino a clearDuel · modificatore 2,8 s

// Scheda.ts
class Scheda {
  reveal(id: Identity): void;                                       // riga unica
  place(id: Identity, cols: PlaceCol[], prompt: Prompt, actions: Actions): void;  // decisione / watch / sending
  swap(cols: SwapCol[], head: SwapHead, prompt: Prompt, actions: Actions): void;
  hover(i: number | null): void;     // evidenzia; se la colonna è occupata scrive l'occupante nel prompt
  setPrompt(p: Prompt): void;
  setActions(a: Actions): void;      // bottoni persistenti: cambiano solo stato ed etichetta
}
type PlaceCol = {
  key: number; code: string; word: string;                     // 3, 'HAX', 'ABILITÀ' (label di categories.ts senza prefisso)
  state: 'free' | 'taken' | 'locked' | 'sent';                 // 'sent' solo con l'estensione sending(seat, action)
  x2: boolean;                                                 // CAP con OVERDRIVE: «×2» sulla colonna
  total: number; bonus: number; base: number;                  // proiezione (libera) o valore attuale (occupata)
  vs: number | null;                                           // null → «vs libero», senza ▲▼
  margin: number | null;                                       // total − vs; «vs» = valore di ADESSO dell'avversario
  occupant?: string;
};
type SwapCol = { key: number; code: string; word: string; name: string /* short ?? name */;
                 total: number; next?: number; vs: number | null; picked: 0 | 1 | 2; x2: boolean };
type SwapHead = { picks: [number?, number?] };   // solo «2 ⇄ 5»: nessun bilancio in round (§0.5)

// Sheet.ts
class Sheet {
  modifier(def: ModifierDef): Promise<void>;     // Targa (G), .va-modal a schermo intero trasparente: clic ovunque chiude
  pause(info: PauseInfo): Promise<boolean>;      // foglio in S + scrim 0,35 + blocco dell'input
  notice(n: NoticeInfo): Promise<void>;          // foglio in S, un solo bottone [data-ok]
}
```

**DOM della Scheda.** È costruito una volta: 1 blocco identità, 7 `button.va-stat[data-col]` e la riga prompt/azioni. Ogni bottone ha aree con nome:

| Area | Contenuto |
|---|---|
| `key` | kbd «3» + codice «HAX» in `--t-label` `--c-ink-2` |
| `word` | «ABILITÀ» |
| `num` | totale in Mono 700 + «+15» in oro |
| `bar` | barra base + bonus |
| `vs` | «vs 88 ▲27» / «vs libero» |

- In modo swap, `bar` diventa `name` e `num` mostra «107 → 114».
- Il modo è `data-mode` sulla radice; lo stato è `data-state` più `is-free`, `is-taken`, `is-focus`, `is-hover`, `is-picked`.
- A regime: ≤ 40 mutazioni per decisione e 0 `childList`.

### 8.3 Contratti invariati con MatchDirector, Showdown e main.ts

`HUDController` mantiene **tutti** i membri pubblici con la stessa firma e le stesse promesse: `handlers`, `lobby`, `localSeat`, `showTitle`, `hideTitle`, `matchStart`, `update`, `turn`, `toast`, `showModifier`, `confirmQuit`, `revealStart`, `mythicTitle`, `dossier`, `placePrompt`, `cpuThinking`, `remoteThinking`, `sending`, `previewSlot`, `rerolled`, `placed`, `synergyFormed`, `swapIntro`, `swapPrompt`, `swapPicks`, `swapped`, `swapPassed`, `showdownStart`, `showdownIntro`, `roundPlate`, `setDuelAnchors`, `duelCount`, `duelOutcome`, `clearDuel`, `suddenDeathIntro`, `suddenDeathCount`, `suddenDeathOutcome`, `victory`, `rematchState`, `setOnline`, `netStatus`, `notice`, `galleryShift`, `openGallery`, `closeGallery`, `galleryPlaying`, `frame`.

| Metodo | Nuova implementazione |
|---|---|
| `matchStart(gs)` | `Masthead.setPlayers` (fit dei nomi una volta) + modo draft; `table.setSideLabels` se `attach`; `zones.solve('idle')`; Ticker e NetLine azzerati |
| `update(gs)` | Diff su sedi, chip di stato, tacche, etichetta, chip MOD; punteggio solo da SHOWDOWN. Non tocca la Scheda |
| `turn(p, gs)` | `TurnBanner` nella Targa per ≤ 600 ms («TOCCA A TE» / «TOCCA A ■ P1» / «TURNO DI ● CPU»), poi collasso nella sede + `Masthead.setActive(p)`; `finish()` se la Scheda cambia modo prima; live «Estrazione 3 di 14. Tocca a P1.» |
| `revealStart(c, p, gs)` | Mythic con cinematica: cinema + K-L «Spazio · salta». Altrimenti `Scheda.reveal` + K-L |
| `mythicTitle(card \| null)` | `MythicTitle` nella Targa (priorità 4) |
| `dossier(c, p, previews, gs, revealing?)` | `revealing` → `Scheda.reveal`; altrimenti `Scheda.place` con `PlaceCol` da `previews` (totale, bonus) e da `gs` (avversario per `vs`, con `statLine` di `rules.ts`; occupanti). Entra all'arrivo in idle |
| `placePrompt` / `cpuThinking` / `remoteThinking` / `sending` | Modi place / watch / watch (+ contatore dopo 10 s) / sending: prompt «Inviato · aspetto il tavolo…», «· 2 s» oltre 1,5 s. **Nessuna colonna marcata**: `sending(seat)` passa solo il seggio, e la scelta può venire da 1–7 o dal tavolo, che l'HUD non vede (estensione facoltativa 5) |
| `previewSlot(i)` | `Scheda.hover(i)` (+ eco nel pozzetto se il flag è attivo) |
| `rerolled` / `placed` | Prompt e live; **nessun toast** |
| `synergyFormed(p, links)` | `Ticker.push` + live |
| `toast(html, color)` | `Ticker.push` (contenuto analizzato). Filtro **per origine, non per tempo**: i due toast di presenza dell'avversario («… si è disconnesso · la partita lo aspetta», «… è rientrato», MatchDirector 1268–1271) sono sempre assorbiti da `NetLine`; tutti gli altri passano, compresi «ERRORE · partita interrotta» (mostrato sul titolo: il ticker è attivo anche lì, a destra della colonna) e «RIPRESA» |
| `showModifier(def, seed)` | `Sheet.modifier` (2,8 s, o prima con clic, Invio o Spazio) → FLIP alla chip |
| `confirmQuit()` | `Sheet.pause` → `Promise<boolean>`; focus su «Continua» (il foglio si apre con Esc, quindi è sicuro). Online il titolo è «Menu · la partita continua per Beta», mai «pausa»: si ferma solo la timeline locale |
| `notice(…)` | `Sheet.notice` («PARTITA INTERROTTA», `[data-ok]`) |
| `swapIntro` / `swapPrompt` / `swapPicks` / `swapped` / `swapPassed` | `Slate` nella Targa per 1,2 s (= promessa) → `Scheda.swap` (che chiude la Targa); dopo 2 scelte, i nuovi totali delle due colonne. **Nessun bilancio aggregato** (niente `resolveRound` sulle squadre scambiate); esiti nel ticker e in live |
| `showdownStart` / `showdownIntro` / `roundPlate` | `Masthead.mode('showdown')`; `Slate` per 1,3 s con kicker da `gs.maxPoints`; cella della striscia; `table.highlightCategory(i)`, e `highlightCategory(null)` dopo l'ultimo round |
| `setDuelAnchors` / `duelCount` / `duelOutcome` / `clearDuel` / `suddenDeath*` | `Duel` (stesse timeline); `Stamp` creato e rimosso |
| `victory` / `rematchState` | `VictoryBoard` in una timeline (§7.2): testa subito, piede alla fine dell'onda LED; premi ricostruiti da `slot` e `gs.rounds[slot]` con la parola della categoria (`detail` di `rules.ts` contiene i codici e non si mostra); **niente ritratti**; nessun focus automatico; Testata nascosta |
| `setOnline` / `netStatus(text, tone, side?)` | Tag «TU» nella sede; `NetLine.set`. In VICTORY «ha lasciato la stanza» va solo in `[data-rematch-line]` (niente doppione) |
| `showTitle` / `hideMatch` (interno) | Nasconde duelli, **rimuove** i timbri, chiude Squadra e fogli, `table.highlightCategory(null)` e `setSideLabels(null)`: chi esce a metà showdown non lascia l'incisione accesa |
| `galleryShift` / `openGallery` / `closeGallery` / `galleryPlaying` | `Gallery` (`galleryShift` legge la larghezza reale del pannello) |
| `frame(camera)` | `Duel.frame`: solo scritture di `transform` |
| **nuovo** `attach({ rig, table })` | Facoltativo: `onPose` → `ZoneSolver`; porta verso `setSideLabels`, `highlightCategory`, `setEcho` |
| **nuovo** `zones()` | Solo per l'audit |

**Estensioni facoltative e additive** (nessuna cambia regole o flusso online):

1. `HudHandlers.pause?()`: il bottone «Esc · menu» chiama lo stesso ramo del tasto Esc. Nel director basta estrarre `openPause()` da `onKey` (≈ 6 righe). **Necessaria per il tablet**, che non ha Esc. Senza, l'angolo mostra solo l'etichetta, che non è un bottone ed **esce dall'ordine di Tab**.
2. `netStatus(text, tone, side?: 'me' | 'opp')`. Senza il parametro, `NetLine` deduce il lato dal testo («offline», «ha lasciato» → avversario; «linea persa», «disconnesso», «non allineati» → me), con un test unitario sulle 6 frasi attuali del director.
3. Roster: campo `short?` e limiti di lunghezza (contratto dati del §5), da inviare **subito** alla sottosessione roster, che è attiva.
4. `RendererManager`: canvas con `tabindex="-1"`. I tasti di gioco sono già su `window`, quindi il canvas oggi è una fermata di Tab senza anello.
5. `sending(seat, action?: GameAction)`: con l'azione, la Scheda marca la colonna «inviato». Senza, nessuna marcatura (il prompt basta).
6. `SceneManager.scoreWaveDuration(laps)`: funzione pura dalla stessa formula di `scoreWave` (giri × 0,62 + 6 × 0,06 + 0,3 s), letta dall'HUD tramite `attach` per far entrare il piede della vittoria a fine onda.
7. Sonda della galleria solo con `?audit`: `__VA.hud.galleryProbe(n)` duplica `n` volte i nodi della griglia nella cache, senza toccare i dati, per G15.

**Tastiera senza conflitti.** Un tasto produce una sola azione, e mai un'azione che il giocatore non ha iniziato in quel contesto.

- **Niente focus automatico** nel gioco (piazzamento, swap, vittoria): il focus resta dov'è e la prima pressione di Tab porta al gruppo colonne o a «Rivincita». Chi preme Spazio o Invio per saltare l'entrata non si ritrova una colonna a fuoco.
- **Blur dopo il puntatore.** Dopo un `click` con `pointerType` mouse, penna o tocco, il bottone dell'HUD chiama `blur()`: Chrome mette il focus sul `<button>` cliccato, e «clic, clic, Invio» annullerebbe l'ultima scelta invece di confermare.
- **Armatura.** Invio e Spazio su una colonna, su «Rivincita» e sui bottoni di un foglio appena aperto valgono solo se il `keydown` è nato su quell'elemento **dopo** che è diventato attivo (istante d'apertura della decisione o di comparsa) e non è una ripetizione (`e.repeat`). Lo Spazio, che i bottoni attivano al keyup, viene annullato (`preventDefault` sul keyup) se il suo keydown non era armato: lo Spazio tenuto premuto dopo il salto dell'entrata non piazza nulla.
- **Entrata in corso** (l'HUD lo sa dal proprio modo: Scheda in reveal, cinema, `galleryPlaying`). Spazio e Invio **non vengono trattenuti**: l'HUD chiama solo `preventDefault()` su keydown e keyup, per annullare l'attivazione nativa del bottone a fuoco, e lascia propagare. Il director salta l'entrata.
- **Modo piazzamento.** Fuori dall'entrata, un listener `keydown` su `#hud` (bubble) chiama `stopPropagation()` per Invio e Spazio quando il target è un bottone dell'HUD: agisce solo l'attivazione nativa, armata, di quel bottone. Cifre, R, P, M, S ed Esc continuano a propagarsi.
- **Modo swap.** Invio = **conferma dello scambio** con il focus in qualunque colonna (o fuori dall'HUD): sulle colonne l'HUD annulla l'attivazione nativa e lascia propagare a `onKey`, che chiama `confirmSwap()` una volta. Spazio = scelta o deselezione della colonna a fuoco. Sui bottoni «Scambia» e «Passa» Invio resta all'attivazione nativa e non si propaga (niente doppia azione). Così «1, 3, Invio» scambia, come vuole il contratto del BRIEF e come fa `ui-audit` (righe 974–979).
- **Pausa, avvisi e modificatore.** `Sheet` registra un `keydown` **in cattura su `window`** che chiama `stopPropagation()` e `preventDefault()` su tutto tranne:
  - Tab e Shift+Tab (trappola del focus);
  - Invio e Spazio con il target dentro la carta, armati come sopra;
  - Esc (→ Continua);
  - M.
  - Lo scrim `.va-modal` (a schermo intero, `pointer-events: auto`) intercetta i puntatori. Oggi sotto la pausa passano 1–7, R, P e il clic sul canvas.
- **Squadra · S.** Il tasto S apre e chiude la Squadra (listener dell'HUD, ignorato negli input), solo nelle fasi DRAFT_*, FINAL_SWAP, SHOWDOWN e SUDDEN_DEATH. Esc a Squadra aperta la chiude, in cattura, senza aprire la pausa. Un clic fuori la chiude ed è consumato (§3.6.4).

### 8.4 Selettori e testi usati dai test

| Script | Selettore o testo | Come si preserva |
|---|---|---|
| flow-test | `.va-victory:not(.va-hidden) [data-rematch]`, `.va-victory [data-rematch]` | `VictoryBoard`: radice `.va-victory` (nascosta con `.va-hidden`), bottone `[data-rematch]` |
| flow-test | `[data-gallery]` (primo del DOM = voce del titolo) | Voce del menu; il pannello della galleria non usa l'attributo |
| flow-test | `[data-id]` (tutti, senza filtro) e clic su `[data-id="${ids[0]}"]` | Senza filtro tutte le miniature sono attaccate; `data-id` è **riservato** alle miniature (altrove `data-char`) |
| flow-test | `fill('[data-q]','gojo')`, 300 ms, `click('[data-id]')` | Il filtro **stacca** le non corrispondenti (`grid.replaceChildren(...matches)` dalla cache `Map`), con debounce 80 ms e ≤ 16 ms di lavoro: il primo `[data-id]` del DOM è un risultato visibile |
| flow-test | Esc chiude la galleria | Invariato (director) |
| quit-test | `[data-mode="cpu"]`, `[data-mode]` | Voci del menu |
| quit-test, online-e2e | `.va-modal:not(.va-hidden) [data-yes]`, `.va-modal [data-yes]`, `[data-no]` | Foglio di pausa: `[data-yes]` = «Sì, torna al titolo», `[data-no]` = «Continua» |
| quit-test | 0 `.va-duel` senza `.va-hidden`; **0 `.va-stamp` nel DOM** | `hideMatch` nasconde i duelli e **rimuove** i timbri |
| online-e2e | `.va-title [data-online]` | Voce del menu |
| online-e2e | `.va-lobby [data-name]`, `[data-create]`, `[data-room]` (textContent = solo il codice), `[data-code]` (precompilato dall'invito), `[data-join]` | Lobby a viste persistenti; la sede usa `data-pname` |
| online-e2e | `.va-victory [data-rematch-line]`: /rivincita/i per chi riceve, testo non vuoto per chi aspetta | Testi identici: «Beta vuole la rivincita», «In attesa di Beta…», «Beta ha lasciato la stanza»; il nodo vive dentro `.va-victory` |
| online-e2e | `.va-modal:not(.va-hidden)` con /interrotta/i; `.va-modal [data-ok]` | Avviso «PARTITA INTERROTTA», bottone `[data-ok]`; un solo `.va-modal` visibile alla volta |
| ui-audit | Pannelli: `.va-top`, `.va-dossier`, `.va-banner`, `.va-plate`, `.va-duel`×2, `.va-stamp`, `.va-toasts`, `.va-mythic`, `.va-victory`, `.va-title__brand`, `.va-title__menu`, `.va-lobby`, `.va-title__foot`, `.va-gallery`, `.va-modal .va-card`, `.va-help`, `.va-net`, `.va-audio` | Tutte riusate. `.va-ledger--p1/p2` non esistono più e il ciclo le salta (`if (!el) continue`) |
| ui-audit | Clic su `.va-modal` in MODIFIER (righe 916, 1069, 1152); attesa di `.va-modal:not(.va-hidden) .va-card` | Il modificatore è una `.va-card[data-kind=modifier]` dentro `.va-modal`. Durante il modificatore `.va-modal` è a schermo intero e trasparente: il clic al centro del suo riquadro la chiude |
| ui-audit | `settle()` attende `.va-banner:not(.va-hidden)` = nessuno | La Targa del turno è `.va-banner`; dopo il collasso (≤ 0,6 s + 0,36 s, o subito con `finish()`) prende `.va-hidden` |
| ui-audit | `.va-duel:not(.va-hidden) .va-duel__name` = nome intero | Invariato, senza prefissi |
| ui-audit | `.va-stamp` con /DECIDE\|MONETA/ | «MONETA D'ARCHIVIO», «● BETA DECIDE»: i glifi sono `<i>` senza testo, quindi `textContent` contiene la parola |
| ui-audit | `#hud .va-stat.is-free`, `[data-col]`, `input:not([type=range])`, `[data-back]` (primo = lobby), `.va-lobby__room`, `.va-net[data-tone="warn"]`, `.va-modal button`, `__VA.hud.toast`, `__VA.director.hoverFromHud` | Preservati |

**Modifiche dichiarate a `ui-audit`** (fatte apertamente, con il baseline rifatto):

1. asserzione `camera.aspect === innerWidth/innerHeight` dopo galleria → partita;
2. `.va-team` aggiunto a PANELS (con lo stato `team-open`, catturato con S aperta nella run worst); la coppia ledger tolta da MIRROR;
3. **geometria unica**: i target vengono da `targetSamples()` di `zones.ts` (via `__VA.hud.zones()`), non più dalla geometria propria di `ui-audit` (pozzetto 1,14 × 1,74, piedistallo r 1,3, riquadro del gruppo lastra); controllo P1 ≤ 5%;
4. nuovo script `kbd-flow.cjs`, con le sonde di G7 («Spazio tenuto», «1, 3, Invio», «clic, clic, Invio»);
5. run con moto ridotto e **sonda dei tween GSAP**: con `?audit`, un involucro su `gsap.to/from/fromTo/set` registra i tween su nodi di `#hud` con `x`, `y`, `scale` o `rotation` e durata > 0 (`getAnimations()` vede solo WAAPI e CSS);
6. sonda della galleria a 360 schede tramite `__VA.hud.galleryProbe(n)` (estensione 7);
7. **`.va-sr` escluso** da testi, troncamenti, soglie e doppioni (è testo nascosto da 1 px con `overflow: hidden`: oggi risulterebbe tagliato su ogni colonna);
8. **regole G3 allineate**: «etichetta» = maiuscola ≤ 24 caratteri (soglia 11 px); frase in Oswald = ≥ 4 parole o con punteggiatura di frase (soglia 14 px); resto 12 px. Oggi la regola è maiuscola ≤ 40 caratteri in Mono od Oswald, soglia 11 (riga 455);
9. **`ALLOWED_DUPES`** = l'elenco dei doppioni ammessi del §2; MIRROR diventa `[duel P1, duel P2]` più le due sedi;
10. **catture scriptate**: showdown all'istante dell'impatto (hook su `duelOutcome`) e dopo il rientro; reveal → idle al 50% del tween (hook su `onPose`), per la tolleranza del 2%;
11. **scrim a schermo intero misurato a parte**: oggi `inkOf` esclude ciò che supera l'85% dello schermo e conta gli scrim solo dentro i PANELS, quindi `.va-modal` non viene mai visto. Si aggiunge la voce `scrimFull` (α × opacità dello scrim più alto), soglia ≤ 0,4;
12. **`tableCovered` nel gate** (oggi solo riportato): ≤ 10% in piazzamento e swap (§9);
13. stato `online-warn`: il toast iniettato è un toast di presenza, quindi `NetLine` lo assorbe sempre (filtro per origine, §8.3) e la cattura diventa deterministica.

---

## 9. Limite di copertura HUD nelle fasi di decisione

**Due misure, due limiti.**

1. **Copertura dello schermo** in inchiostro reale: **obiettivo 16,5%**, che è il budget in px² con cui il ZoneSolver sceglie la densità (§3.6.3); **tetto del gate 18%**.
2. **Quota del tavolo coperta** (`tableCovered`, che `ui-audit` misura già sulla sagoma proiettata del tavolo ma oggi solo riporta): **≤ 10%** in piazzamento e swap.

**Come si misura**

- Metro di `ui-audit`: celle da 4 px. Un elemento è inchiostro se α × opacità del suo sfondo è **≥ 0,25** (riga 302); contano anche bordi e riquadri dei glifi. Sotto 0,25 è un velo, contato solo se sta dentro un pannello misurato e copre meno dell'85% dello schermo.
- Vale negli stati ◆ (piazzamento, incluso online-dossier, swap, team-open, vittoria, online-warn), nella run **worst**, su tutte e 6 le viewport.
- In più: **0 px² sui P0**, ≤ 5% su ogni P1, 0 veli negli stati ◆. Lo scrim a schermo intero della pausa si misura con la voce nuova `scrimFull` (§8.4, punto 11): oggi `ui-audit` non lo vede.

**Perché questi numeri**

- CLAUDE.md §2 chiede che il tavolo 3D occupi almeno l'80% dello schermo. Le misure sono due, e le teniamo distinte:
  - **scena 3D visibile** (ciò che l'HUD non copre) ≥ 80%, quindi copertura dello schermo ≤ 20% come tetto assoluto. Il gate sta a 18%. L'obiettivo del solver, 16,5%, lascia 1,5 punti per l'errore di stima e per i transitori (riga di rete, anello di focus);
  - **tavolo**: la sua sagoma non occupa l'80% dello schermo in nessuna posa (in idle va da y 165 a 579 a 720p), quindi conta quanta ne copre l'HUD. Il gate su `tableCovered` ≤ 10% in piazzamento e swap (oggi 0–13,7%) assicura che lo spazio venga tolto alle pareti, non al tavolo.
- Il contenuto minimo di una decisione non si comprime oltre (budget qui sotto). Il 15% di B si raggiunge solo togliendo dal DOM la riga «vs» o le parole delle colonne, cioè affidandole al tavolo, e questo viola accessibilità e misurabilità.
- Oggi siamo al 25–32% dello schermo (pausa 45–51%).

**Budget in px²** (stati ◆, run worst, nomi di 16 «W»). L'anello di focus sta nel padding della Scheda (≥ 4 px), quindi non aggiunge area.

| Elemento | 1280×720 (921 600 px²) | Tablet 1180×820 (967 600 px²) |
|---|---|---|
| Testata: 2 sedi + binario | 2 × 280 × 40 + 317 × 40 = 35 080 (3,81%) | 2 × 283 × 52 + 337 × 52 = 46 956 (4,85%) |
| Scheda · decisione | 800 × 140 = 112 000 (12,15%) | 768 × 132 = 101 376 (10,48%): prompt e Reroll piegati nell'identità |
| Angoli K-L + K-R | 87 × 20 + 116 × 24 = 4 524 (0,49%) | 100 × 44 + 120 × 44 = 9 680 (1,00%), con `handlers.pause` |
| **Piazzamento locale** | **16,45%** | **16,33%** |
| + riga di rete (online-warn) | + 203 × 20 = 4 060 → 16,9% > 16,5 → `compact` toglie la barra (−8 000) → **16,0%** | + 4 060 → 16,75% → `compact` (−7 680) → **15,96%** |
| Swap (Scheda 720 × 156, senza bilancio) | 3,81 + 12,19 + 0,49 = **16,49%** | ≈ 16,7% → `compact` → ≈ 15,9% |
| Squadra aperta (`team-open`: 800 × 140 al posto della Scheda) | **16,45%** | ≈ 16,6% (sotto il tetto; la Squadra non ha densità `compact`) |
| Vittoria (testa 640 × 88 + piede 620 × 140 + K-R; niente Testata né K-L) | 6,11 + 9,42 + 0,30 = **15,8%** | 5,82 + 9,74 (piede alto 152) + 0,55 = **16,1%** |

**Stime alle altre risoluzioni**, **[DA BASELINE]**:

| Stato | 1366×768 | 1920×1080 | 2560×1440 | 3440×1440 |
|---|---|---|---|---|
| Piazzamento | 16,2% | 14,3% | 13,4% | 10,0% (+ Squadra persistente nelle corsie: 14,6%) |
| Swap | 16,2% | 14,3% | 13,3% | 9,9% |
| Vittoria | 15,6% | 13,8% | 13,0% | 9,7% |

Se l'area naturale supera l'obiettivo, il solver applica `compact` (§3.6.3) prima del disegno, nell'ordine fissato: si toglie contenuto, mai dimensione del testo. Il gate fallisce solo oltre il 18%.

**Altri limiti**, verificati nello stesso gate:

| Stato | Limite |
|---|---|
| Reveal standard | ≤ 8% |
| Showdown, sudden death | ≤ 12% |
| Cinematica mythic | ≤ 6% |
| Pausa e avvisi | ≤ 18% di inchiostro + `scrimFull` con α ≤ 0,4 |
| Squadra · S aperta (`team-open`) | ≤ 18%, come una decisione: sotto la decisione resta aperta |
| Galleria | ≤ 35% |
| Titolo | ≤ 35%, con piastre solo dietro marchio, menu e piede (≈ 21% a 720p). Un fondo a tutta altezza (44%) non è ammesso |

---

## 10. Accessibilità

**Ordine di Tab** (ordine del DOM, niente `tabindex > 0`; il canvas esce dall'ordine):

| Stato | Sequenza |
|---|---|
| Titolo | 4 voci di menu → SFX → Volume |
| Lobby · modulo | Nome → Crea una stanza → Codice → Entra → ← menu → SFX → Volume |
| Lobby · connessione | **Annulla** (focus iniziale) → SFX → Volume |
| Lobby · attesa | **Copia link** (focus iniziale) → Copia codice → Chiudi stanza → SFX → Volume |
| Piazzamento | **Gruppo colonne** (una fermata, tabindex mobile: ←/→ su **tutte e 7** le colonne, comprese le occupate, che sono `aria-disabled` e al focus scrivono l'occupante nel prompt; Home/Fine; Invio o Spazio su una colonna libera piazza, solo se armato, §8.3) → Reroll → Squadra (S) → chip MOD (descrizione) → Esc · menu (solo se esiste `handlers.pause`; altrimenti è un'etichetta fuori dall'ordine) → SFX → Volume. **Niente focus automatico**: la prima pressione di Tab porta al gruppo colonne |
| CPU / remoto / invio | Gruppo colonne in sola lettura (`aria-disabled`, leggibili con le frecce) → Squadra (S) → chip MOD → Esc · menu (se esiste `handlers.pause`) → SFX → Volume |
| Final swap | Gruppo colonne (interruttori `aria-pressed`: Spazio sceglie o deseleziona; Invio conferma lo scambio da qualunque colonna) → Scambia → Passa → Squadra (S) → Esc · menu (se esiste `handlers.pause`) → SFX → Volume |
| Vittoria | **Rivincita** (prima fermata di Tab; nessun focus automatico; armata solo per keydown nati dopo la comparsa delle azioni) → Titolo → SFX → Volume |
| Galleria | ← titolo → Ricerca (`<label>` visibile «Cerca nell'archivio») → filtri medium (`aria-pressed`) → filtri rarità → **griglia** (una fermata, frecce 2D, Home/Fine, Invio = riproduci) → ▶ Riproduci entrata → SFX → Volume |
| Pausa / avviso | **Trappola del focus**: Continua (predefinito: il foglio si apre con Esc) ↔ Sì, torna al titolo; Esc = Continua; alla chiusura il focus torna dov'era. Avviso: un solo bottone, che riceve il focus ma è armato solo per keydown nati dopo l'apertura (un Invio già premuto per lo swap non lo attiva) |

Un pannello nascosto è sempre `inert` e il suo focus viene tolto.

**Anello di focus**: `--focus-ring: 0 0 0 2px var(--c-ground), 0 0 0 4px var(--c-ink-1)`, più `outline: 2px solid transparent` per `forced-colors`.

- È doppio, quindi si vede su qualunque fondo.
- Si applica su `:focus-visible` per bottoni, colonne, input, miniature, filtri e slider. Gli input non cambiano più solo il bordo.
- Non usa l'oro, riservato a bonus e mythic.

**Colonne e slot da tastiera**

- Ogni colonna è un `<button class="va-stat" data-col="3">` dentro `role="group" aria-label="Slot di P1"`, con `aria-keyshortcuts="3"`.
- **Nessun `aria-label`**: il nome accessibile è il contenuto, arricchito da parole nascoste (`.va-sr`):
  - libera: «3, Abilità: totale 115, bonus 15. Avversario adesso 88: vinceresti di 27, se non cambia.» / «… Avversario: libero.»;
  - occupata (`aria-disabled`): «4, Resistenza: occupato da Moon Knight, 79.»;
  - swap: «1, Potenza, Satoru Gojo, 107; avversario adesso 104; selezionato.»
  - con OVERDRIVE la colonna CAP aggiunge «vale 2 punti».
- Focus o hover su una colonna chiama `handlers.slotHover(i)`: lo slot 3D si illumina come con il mouse.
- Tocco o clic su una colonna occupata: lo gestisce l'HUD, che scrive l'occupante nel prompt e non chiama `slotKey` (niente `nudgeTaken`, scuotimento o suono d'errore).

**aria-live** (`live.ts`)

- `polite`, con deduplica entro 1 s:
  - «Estrazione 3 di 14. Tocca a P1.» / «Tocca a te.»
  - «Estratto Satoru Gojo, Jujutsu Kaisen, mythic, overall 86.»
  - «P1 mette Satoru Gojo in Abilità: 115.»
  - «Sinergia Consiglio del male per P1, più 5.»
  - «P1 scambia Potenza e Capitano.» / «P1 passa.»
  - «Round 2, Velocità. Zagreus 97, Makima 77. Punto a P1. 1 a 0.»
  - «Vince P2, 4 a 3, ai punti. MVP Scarlet Witch.»
- `assertive`, al massimo 1 ogni 3 s:
  - «Beta è offline: la partita aspetta.»
  - «Linea persa, riconnessione in corso.»
  - «Partita interrotta.»
- I tick del conteggio non si annunciano.

**Fix axe `label-content-name-mismatch` su `button[data-mute]`**: niente `aria-label`.

```html
<button data-mute role="switch" aria-checked="true" aria-keyshortcuts="M" title="Effetti sonori (M)">
  <span>SFX</span> <span aria-hidden="true" data-state>ON</span>
</button>
<input type="range" aria-label="Volume effetti" aria-valuetext="70%">
```

Il nome accessibile è «SFX» e lo stato sta in `aria-checked`, quindi la regola non si applica. Il testo passa a `--t-label`.

**Bersagli**

- ≥ 24 × 24 px con puntatore fine (WCAG 2.5.8); ≥ 44 × 44 con `(pointer: coarse)` per bottoni, chip, filtri, slider, colonne e Squadra.
- Le colonne della Scheda misurano ≈ 82 × 102 px a 720p.
- Kbd e glifi dentro i bottoni non sono bersagli separati.
- Nessuna informazione solo su hover: occupanti, descrizione del modificatore e Squadra hanno sempre un'alternativa con tocco e focus.

**Altro**

- Dialoghi: `role="dialog"`, `aria-modal`, `aria-labelledby` per la pausa; `role="alertdialog"` per l'avviso.
- `role="status"` per il ticker.
- Le miniature hanno `alt=""`, perché il nome è nel testo.
- `<h1>` per il marchio, con nome «Versus Archive».
- `lang="it"` (già presente).

---

## 11. Rischi e verifiche nel gate finale

### 11.1 Rischi

1. **Ledger aboliti.** Due amici in locale perdono il colpo d'occhio sulla squadra intera.
   - Mitigazione: «vs» nelle colonne e **Squadra · S** progettata (§3.6.4): tabella orizzontale a richiesta ovunque, corsie persistenti a 3440×1440, chip «S» sempre in Testata.
   - Prova in corridoio con 2 coppie. Se non basta: Squadra persistente anche da 1920×1080 in su, purché resti nel budget.
2. **Zone sulle pose d'arrivo.** Archetipi, cinematiche, `kick`, scuotimento e lens shift muovono camera e lastre a modo loro.
   - Mitigazione: guard, unione dei 3 punti di parallasse, modalità cinema, asserzione in sviluppo, misura con la camera viva.
3. **Transizione reveal → idle.** La Scheda entra al 60% del tween; ≤ 2% di copertura tollerata nei fotogrammi di passaggio.
4. **Targa a 720p.** Lo spazio è stretto: 95 px per il turno, 67 per lo showdown. Le altezze naturali dei livelli vanno misurate dopo `fonts.ready` e un nome di 16 «W» va provato nella Targa del turno: fit fino a 28 px, poi il nome passa nel kicker. L'annuncio del turno resta **≤ 600 ms** (§7.2): se a quella durata non si legge, si accorcia il testo, non si allunga la tenuta.
5. **Glifi SVG.** Allineamento sulla linea di base e resa in `forced-colors` (maschera → `CanvasText`).
6. **Tablet.** Conta solo se è dichiarato obiettivo (domanda aperta). Copertura stimata 16,3% (§9), con prompt piegato e bersagli da 44 px. Senza l'estensione `pause` la pausa è irraggiungibile al tocco e la viewport esce dal gate.
7. **Roster a 300–360.**
   - Nomi più lunghi: contratto dei dati del §5 (`short` ≤ 14, obbligatorio se il nome supera 14; nome e serie ≤ 28; tagline ≤ 72; lint al build). La sottosessione roster sta già scrivendo i dati: il contratto va mandato **adesso**, non al passo 6 del §12. Ripiego se non arriva: fit fino a 12 px, poi 2 righe.
   - Galleria: 360 nodi con `content-visibility: auto`, `contain-intrinsic-size`, immagini `loading="lazy"` e `decoding="async"`.
8. **Fix P0.** Il render corretto cambia anche la galleria, il titolo e l'attract (prima giravano schiacciati dopo la galleria). Serve un confronto a vista, e tutti i fogli di contatto del baseline vanno rifatti.
9. **Rete.** La deduzione del lato dal testo è fragile: meglio il parametro `side`.
10. **Diegetico D1.** Resta spento finché non passa la soglia di 14 px e 4,5:1 sul render con il bloom.
11. **Estensioni fuori da `src/ui`.** Si elencano nel commit:
    - `CameraRig` (fix, `fittedFov`, `poseProjection`, `onPose`);
    - `layout.ts` (3 costanti);
    - `SceneManager` (D2, fondo del pozzetto, decal, `highlightCategory`);
    - `main.ts` (`attach`);
    - `RendererManager` (`tabindex`);
    - MatchDirector (`pause`, `side`, `sending(seat, action?)`: facoltative);
    - `SceneManager.scoreWaveDuration(laps)`, decal dopo `ensureFonts()`.
12. **Tasti tenuti premuti.** Niente auto-focus e Invio/Spazio armati solo da un keydown nuovo (§8.3). Il rischio residuo è la regressione: le sonde di G7 lo coprono a ogni run.

### 11.2 Gate: ogni criterio con la sua misura

| # | Criterio | Soglia | Come si misura |
|---|---|---|---|
| G0 | Aspect della camera | `camera.aspect === innerWidth/innerHeight` dopo galleria → partita e dopo resize | Asserzione in `ui-audit` |
| G1 | Sovrapposizioni tra pannelli | 0 coppie > 64 px² | `ui-audit` (normal, worst, online × 6 viewport) |
| G2 | Target 3D | P0 = 0 px² a camera ferma negli stati ◆ e nello showdown (inviluppo prima e dopo l'urto, §3.3); P1 ≤ 5%; ≤ 2% nelle transizioni e nel rinculo | `ui-audit` con la geometria unica `targetSamples()` (§3.4; §8.4 punto 3) + catture scriptate all'impatto, dopo il rientro e al 50% del tween reveal → idle (punto 10); scarto proiezione/`zones()` ≤ guard |
| G3 | Testi sotto soglia | 0 sotto 11 px (etichette maiuscole ≤ 24 caratteri), 0 sotto 12 px (lettura), 0 frasi Oswald sotto 14 px a 720p | `ui-audit` con le regole allineate (§8.4 punto 8), `.va-sr` escluso (punto 7) |
| G4 | Contrasto sul render | Ogni testo p10 ≥ 4,5:1, compresi disabilitati e placeholder, **anche nei fotogrammi di flash mythic e d'impatto dello showdown**; segni P1/P2 ≥ 3:1 | `ui-audit` (doppio screenshot) + catture scriptate all'impatto (§8.4 punto 10) |
| G5 | Copertura | **Schermo**: ◆ ≤ 18% (obiettivo del solver 16,5%; worst, 6 viewport), `team-open` ≤ 18%; reveal ≤ 8%; showdown ≤ 12%; mythic ≤ 6%; pausa e avvisi ≤ 18% + `scrimFull` ≤ 0,4; galleria ≤ 35%; titolo ≤ 35% con sole piastre. **Tavolo**: `tableCovered` ≤ 10% in piazzamento e swap | `ui-audit` (griglia d'inchiostro, soglia α × opacità ≥ 0,25; voci `scrimFull` e gate su `tableCovered`, §8.4 punti 11–12) |
| G6 | axe | 0 serious/critical (oggi 1); moderate/minor riportate | `ui-audit --axe` |
| G7 | Solo tastiera | Sequenze del §10; anello su ogni fermata; nessun focus nascosto; canvas fuori sequenza; partita completa (draft, swap, rivincita) solo da tastiera; **nessun auto-focus**; «Spazio tenuto premuto non piazza»; «1, 3, Invio» scambia; «clic, clic, Invio» scambia; Invio dopo un clic del mouse non ripete l'azione | `kbd-flow.cjs` (nuovo, con le sonde) + `keyboardProbe` |
| G8 | Daltonismo | In acromatopsia ogni `[data-side]` ha `[data-g]` e una posizione coerente; frecce della striscia presenti; mezza barra turno visibile | Fogli CVD + controllo del DOM |
| G9 | Troncamenti e doppioni | 0 testi troncati (worst, nomi di 16 «W» e 16 «M», «INTELLIGENZA», «Saber (Artoria Pendragon)»); 0 doppioni fuori da `ALLOWED_DUPES` (= elenco del §2) | `ui-audit`, `.va-sr` escluso (§8.4 punti 7 e 9) |
| G10 | Prestazioni | `hudMsPerFrame` (stile + layout + paint) di `ui-audit --perf` ≤ baseline; 0 letture di layout in `frame()`; niente `backdrop-filter`. **Non** si usa il p95 del frame time sotto swiftshader | `--perf` su `npm run preview` + grep |
| G11 | Aggiornamenti per parti | 0 `childList` in `#hud` durante un `update()` senza cambi; ≤ 40 mutazioni per decisione; 0 `innerHTML` fuori dai costruttori | MutationObserver + contatore su `Element.prototype` con `?audit` + grep |
| G12 | Moto ridotto | Flusso completo; 0 animazioni di `transform` con durata > 0, WAAPI, CSS **e GSAP**; tempi di partita ±5% | `emulateMedia({ reducedMotion: 'reduce' })` + `getAnimations()` + sonda dei tween GSAP (§8.4 punto 5) |
| G13 | Cifre tabulari | Larghezza del **box** del numero del duello (`inline-size: 3ch`, allineato a destra, §5) costante ±0,5 px durante il conteggio | `getBoundingClientRect` del box a ogni tick |
| G14 | Test funzionali | `flow-test`, `quit-test`, `online-e2e` verdi **senza modifiche** | Esecuzione |
| G15 | Galleria a 360 schede | Apertura ≤ 150 ms (lunga attività); filtro ≤ 16 ms di lavoro dopo un debounce ≤ 80 ms; `[data-id]` senza filtro = roster | Traccia + `__VA.hud.galleryProbe(n)` con ×2,5 nodi (estensione 7; §8.4 punto 6) |
| G16 | Touch 1180×820 | **Solo se il tablet è obiettivo**, altrimenti «non supportato». `hasTouch`: bersagli ≥ 44 px; nessuna informazione solo su hover; piazzamento al tocco; tocco su colonna occupata senza `slotKey`; pausa al tocco (richiede `handlers.pause`) | Run dedicata |
| G17 | Font e glifi | Nessun peso sintetizzato (solo pesi caricati in `document.fonts`); glifi resi come SVG | Controllo su `document.fonts` + DOM |

### 11.3 Dove si chiude ogni must_fix

| Must_fix | Dove |
|---|---|
| Fix aspect + rimisura, nessuna costante del BRIEF | §3.0, §3.2, G0 |
| Reveal su una riga, colonne con la posa idle; reveal con nome, rarità e OVR | §1, §3.4, §7.2 |
| Targa e banda alta reali; toast non conviventi | §3.2 (95 / 67 px), §3.6 (L1/L2/L3), ticker in banda bassa |
| Annuncio centrale del turno + FLIP | §1, §7.2 |
| Vocabolario unico (parole) | §1, §2, §5 |
| «vs libero» spiegato | §1 (suggerimenti), §8.2 |
| Squadra · S visibile e progettata | §3.6.4, §9 (`team-open`), §10 |
| Pausa che blocca l'input; niente auto-focus né Invio/Spazio ripetuti | §8.3, G7 |
| Glifi univoci | §6 |
| Solo pesi caricati; Mono 700 per i numeri | §5 |
| Diegetico solo ridondante, spento per default, soglia 14 px | §4 |
| Copertura: obiettivo 16,5%, tetto 18%, `tableCovered` ≤ 10%; P0 0 px²; 3 gruppi visivi | §0, §9, G5 |
| Rarità distinguibili, RARE `#D08A4A` | §6 |
| Testo sul render: piastre opache, niente veli radiali, p10 nei flash | §6, G4 |
| Frasi Oswald ≥ 14 px; etichette ≥ 11 px solo ≤ 24 caratteri | §5, G3 |
| Marchio nella colonna sinistra | §3.5, §6 (≤ 44%) |
| Timbro tra i numeri, fuori dai P0, rimosso dal DOM; numeri a larghezza costante | §3.5, §7.2, G13 |
| Nessun pannello annidato | §8.1 |
| Contratti dell'audit (`.va-modal`, `.va-banner`) e dei test | §8.4 |
| Durate invariate; estensioni del director facoltative | §7.1, §8.3 |
| Un solo metro di copertura; veli contati | §9 |
| Prestazioni su `hudMsPerFrame` | G10 |
| Touch | §3.6, G16 |
| axe 0 serious/critical | G6 |
| Galleria a 300–360 schede; contratto dei dati del roster | §5, §8.3 (estensioni 3 e 7), G15 |

---

## 12. Piano di implementazione

**Subito, in parallelo**: il contratto dei dati del §5 va mandato alla sottosessione roster, che sta già riscrivendo i dati. Non aspetta il passo 6.

**Ordine dei lavori** (stima 9–10,5 giorni-persona):

| # | Passo | File | Stima |
|---|---|---|---|
| 0 | Fix aspect (commit separato) + asserzione G0 in `ui-audit`; si rifà il baseline sulle 6 viewport e si aggiornano i valori [DA BASELINE] di questo documento | `src/engine/CameraRig.ts`, `scripts/ui-audit.cjs` | 0,5 g |
| 1 | Preparazione engine, senza cambi di comportamento: `fittedFov`, `poseProjection`, `onPose`; costanti in `layout.ts`; D2, fondo del pozzetto, decal dopo `ensureFonts()`, `setSideLabels`, `highlightCategory`, `scoreWaveDuration`; `attach` in `main.ts`; `tabindex` del canvas | `CameraRig.ts`, `layout.ts`, `MatchDirector.ts` / `EntranceDirector.ts` / `Showdown.ts` (solo import), `SceneManager.ts`, `main.ts`, `RendererManager.ts` | 1 g |
| 2 | Fondamenta HUD: `tokens.css`, `dom.ts`, `glyphs.ts`, `motion.ts`, `zones.ts` (+ `__VA.hud.zones()`), `live.ts`, `hints.ts` | `src/ui/hud/*` | 1 g |
| 3 | Partita: Masthead + NetLine → Targa (TurnBanner, Slate, MythicTitle) → Scheda (5 modi) → Duel + Stamp → Ticker → Sheet (modificatore, pausa, avviso, blocco dell'input) → VictoryBoard → SystemCorner, AudioControl → TeamSheet | `src/ui/hud/*.ts`, `hud.css` | 3,5 g |
| 4 | Fuori partita: TitleMenu, OnlineLobby a viste persistenti, Gallery (cache dei nodi, filtro per stacco, pronta per 360) | `TitleMenu.ts`, `OnlineLobby.ts`, `Gallery.ts` | 1,5 g |
| 5 | Facciata `HUDController` collegata ai componenti, vecchio `hud.css` rimosso, API pubblica invariata | `HUDController.ts` | 0,5 g |
| 6 | Estensioni facoltative: `handlers.pause` (necessaria per il tablet), `netStatus(…, side)`, `sending(seat, action?)`; lint del contratto dei dati (i dati li scrive la sottosessione roster) | `MatchDirector.ts` (additivo), `scripts/` (lint) | 0,5 g |
| 7 | Audit e gate: modifiche dichiarate (§8.4, punti 1–13), `kbd-flow.cjs` con le sonde di G7, moto ridotto con sonda GSAP, `galleryProbe`, touch (se obiettivo); esecuzione G0–G17 | `scripts/ui-audit.cjs`, `scripts/kbd-flow.cjs` | 2 g |

**Cosa NON si tocca**

- **Regole di gioco**: `GameState`, `rules.ts`, `SynergyEngine`, `CpuOpponent`, punteggi, sudden death, moneta.
- **Protocollo e flusso online**: relay, sessione, lockstep, messaggi, testi che il director passa a `netStatus` e `notice`.
- **Tempi e promesse** di MatchDirector e Showdown (§7.1).
- **VFX, cinematiche, audio**, salvo l'eventuale eco nel pozzetto dietro flag.
- **Dati del roster**: li riscrive la sottosessione roster. Da qui arriva solo il contratto del §5 (`short`, limiti di lunghezza, lint).
- **Test esistenti**: `flow-test.cjs`, `quit-test.cjs`, `online-e2e.cjs` restano **senza modifiche** e devono passare. `ui-audit.cjs` riceve solo le modifiche dichiarate al §8.4.

---

## 13. Telefono

Il progetto sopra è misurato su schermi orizzontali ≥ 1280×720 e sul tablet 1180×820. Sui telefoni valgono le regole di questa sezione; **desktop e tablet restano identici** (nessuna regola qui sotto li tocca).

**Un solo interruttore.** `src/engine/formFactor.ts` scrive `data-form` su `<html>`:

| `data-form` | Media query | Che cosa cambia |
|---|---|---|
| `phone-portrait` | `(orientation: portrait) and (max-width: 600px)` | tavolo **ruotato**, HUD in una colonna |
| `phone-landscape` | `(orientation: landscape) and (max-height: 500px)` | pose desktop, densità compatta |
| (assente) | tutto il resto | niente: desktop e tablet come prima |

Si aggiorna su `change` delle due query, `resize` e `orientationchange`; da JS si legge con `formFactor()` / `onFormFactor()`, e `formFactorFor(w, h)` è la versione pura (stesse soglie) usata dal solver delle zone per una viewport qualunque.

**Camera (verticale).** `CameraRig.resolvePose(nome, form)` è **l'unica** funzione che risolve una posa: la usano il rig e `poseProjection`, quindi le zone dell'HUD proiettano esattamente ciò che la camera mostra. In verticale valgono `PORTRAIT_POSES`, inquadrate per 390×844 (`PORTRAIT_FRAME`, adattamento esatto, peso 1; schermi più stretti allargano il FOV verticale):

- `idle`, `swap`, `victory` guardano dall'alto **dal lato di P1 (−x)**, mai oltre x = −10,75 (più indietro i raggi verso la testata di P1 passano per la trave del soffitto a x = −10,5, y ≈ 18, che taglia il tavolo: scambio e vittoria allargano il FOV invece di arretrare): l'asse lungo del tavolo corre lungo l'altezza dello schermo, P1 in basso, P2 in alto, la console frontale (+z) a destra. `idle` lascia ≈ 64 px alla Testata e ≈ 210 px alla Scheda (pozzetti ≈ 80 × 50 px); `swap` alza il tavolo e lascia ≈ 300 px alla Scheda dello scambio; `victory` lascia spazio a testa e piede.
- `title`, `reveal`, `mythic`, `gallery`, `showdown` restano frontali, reinquadrate per la larghezza stretta: lo showdown arretra finché entrano entrambe le lastre; la galleria abbassa il bersaglio e mette la lastra nella metà alta, sopra il pannello.
- Le pose personalizzate (cinematiche) seguono la regola desktop (`fitWeight` della posa nominata, quadro 16:9).
- Il titolo usa `TITLE_SHOTS_PORTRAIT` (la lastra del piedistallo nella banda centrale).
- Quando l'orientamento cambia a metà partita il rig **reinquadra** la posa corrente (il programma del titolo riparte con le inquadrature della nuova forma); `ZoneSolver` riproietta con la stessa funzione.
- In verticale il corpo del faretto (`KeyLight.housing`) è nascosto: dall'alto coprirebbe i pozzetti di P2. Luce, cono e pozza restano.

**Token.** Sui due telefoni il quadro è lo schermo intero (`--frame-w: 100vw`, `--frame-x: 0`). In verticale `--span-8` e `--span-4` sono l'intera larghezza tra i margini; in orizzontale `--mast-h` è un solo bersaglio (44 px). `gridMetrics()` rispecchia queste tre regole. La scala tipografica non cambia: con `--u` piccolo tutto sta ai minimi (11 px etichette, 12 px lettura, 14 px corpo), mai sotto. Tutte le regole stanno in `css/phone.css`, importato per ultimo, ognuna dietro `:root[data-form=…]`.

**HUD in verticale.**

- *Testata*: una riga (≈ 52 px): sede P1 colonne 1–4, rotaia 5–8 («03/14» e «S»; tacche e MOD fuori), sede P2 9–12. I chip diventano «R ×1» / «S ×1» (la parola resta nel testo per lo screen reader e nel bottone della Scheda). In showdown la striscia tiene solo i segni ◀ ▶ =.
- *Scheda*: foglio in basso a tutta larghezza. Identità a sinistra e Reroll a destra; le 7 colonne in una riga (codice, totale, «vs 88» sopra «▲27»; parola, barra e bonus via; un pozzetto occupato mostra «—»); il prompt sotto. Il piede diventa `display: contents` e i suoi pezzi vanno nelle aree della griglia. Scambio: colonne 4 + 3 con i nomi brevi, poi prompt (non il suggerimento lungo, che coprirebbe la testata di P1 su 360 × 780), poi scelte e i due bottoni. Sui telefoni la densità (§3.6.3) guarda solo l'altezza della banda, non il budget d'inchiostro del 16,5%.
- *Angoli*: in basso come su desktop (showdown, cinema mythic: lastre e targhe stanno al centro, il pavimento è libero). Con la Scheda su (riga della rivelazione, decisione, scambio) o con il foglio di pausa diventano una colonna di due piccole piastre sul bordo destro sotto la Testata (bordo lontano del tavolo ruotato o buio della sala, mai un pozzetto o la lastra); con titolo e vittoria (menu / tabellone in basso) la stessa colonna sta a metà altezza; con la galleria resta solo l'interruttore audio, in alto a destra.
- *Titolo*: colonna a tutta larghezza, marchio in alto, menu in basso, la lastra in mezzo.
- *Galleria*: foglio in basso dal 46% dell'altezza, senza lens shift (`Gallery.panelRight()` = 0); la griglia è alta circa due righe e scorre da sola.
- *Targa, vittoria, foglio di pausa, rete*: larghezze a tutta colonna; la striscia della vittoria va in 4 + 3 celle (ogni parola su una riga, i totali sotto).

**Angoli sui due telefoni.** Parole da touch: niente `kbd`, «Menu» al posto di «Esc · menu» e «Tocca · salta» durante le entrate (un tocco sul tavolo le salta). Il cursore del volume lascia il posto ai tasti del telefono; l'interruttore SFX c'è sempre.

**HUD in orizzontale.** Testata su tutta la larghezza, sedi 1–3 / 10–12 e rotaia 4–9; Scheda in una sola riga (identità · 7 colonne con il codice di tre lettere · prompt corto + bottoni), il suggerimento lungo (`data-tone="hint"`) non compare; mentre la decisione della Scheda occupa la banda bassa da bordo a bordo, i due angoli salgono sotto le sedi della Testata (altrimenti restano in basso come su desktop); titolo senza la frase delle regole, voci compatte; in showdown la rotaia lascia fuori il MOD; galleria compatta accanto al piedistallo (etichetta della ricerca solo per lo screen reader, ogni gruppo di filtri su una riga che scorre di lato, 3 colonne). Su entrambi i telefoni il pannello della galleria scorre come una colonna sola, con la scheda del personaggio scelto subito sotto la testata (`Gallery.select` la riporta in vista). Il foglio di pausa non mostra `kbd` sui due telefoni.

**«Ruota il telefono»** (`RotateHint.ts`, `css/rotate.css`). Solo in verticale: un bottone su piastra grafite con il profilo di un telefono (linea 1 px, auricolare ottone) che ruota di 90° e la riga «Ruota il telefono / per giocare in orizzontale», più un «OK» incorniciato. Nel titolo sta nella colonna tra marchio e menu; all'inizio della partita compare **una volta per sessione** nella banda bassa libera e se ne va alla prima rivelazione (o dopo 6 s). Un tocco lo chiude per il resto della sessione (`sessionStorage`). In orizzontale e su desktop è `display: none`. Con `prefers-reduced-motion` l'icona è ferma, già ruotata, con la freccia.

**Invariati**: API pubblica dell'HUD, attributi `data-*`, selettori e testi dei test (§8.4). Il raycast dei pozzetti funziona con qualunque camera, quindi il tocco su un pozzetto libero posa la lastra anche sul tavolo ruotato.

---

## Note di revisione

Revisione avversariale delle 21:10 (18 punti). Ho verificato ogni punto sul codice, sull'ERRATA e sul baseline completo: **sono fondati tutti e 18, e sono tutti applicati**. Nessun punto è respinto per intero. Sotto, dove sta ogni correzione e poi, una riga ciascuna, le sotto-proposte respinte o sostituite da un'alternativa.

| # | Punto | Dove |
|---|---|---|
| 1 | Focus automatico e Invio/Spazio trattenuti | §0, §8.3 (Tastiera), §10, G7 |
| 2 | Bilancio dello swap che anticipa lo showdown; «vs» come fotografia | §0, §1, §8.2 (`SwapHead`), §10 |
| 3 | Geometria dello showdown e ERRATA | «Numeri», §3.0, §3.2, §3.3, §3.4, §3.5 |
| 4 | Squadra · S | §1, §3.6.4, §8.1, §9, §10 |
| 5 | Copertura: titolo, soglia 0,25, scrim, budget, `tableCovered` | §0, §3.5, §3.6.3, §6, §8.4 (11–12), §9, G5 |
| 6 | «Una cosa alla volta» con i tempi reali | §0, §1, §2, §7.1, §7.2, §7.3, §8.2 |
| 7 | Collisioni della griglia; doppione «ha lasciato» | §1, §3.2, §3.5 |
| 8 | Budget di larghezza della Testata | §3.5.1 |
| 9 | `sending(seat)` senza azione | §1, §8.3 (estensione 5) |
| 10 | Gate non misurabili | §8.4 (modifiche 1–13), §11.2 |
| 11 | Vittoria: timeline, piede, premi, ritratti | §1, §3.5, §7.1, §7.2, §8.3 (estensione 6) |
| 12 | Tastiera e tocco | §3.6.6, §8.3, §10, G16 |
| 13 | `maxPoints`, «×2», chip MOD, label delle sinergie | §1, §2, §5 |
| 14 | Filtro dei toast per origine | §8.3 (`toast`), §8.4 (13) |
| 15 | Pausa online | §1, §8.3 (`confirmQuit`) |
| 16 | Lacune minori | §1 (lobby), §3.2 (mythic, galleria), §3.6.4 (clic fuori, tasto S), §4 |
| 17 | Colori: P2, oro come avviso, EPIC | §6 |
| 18 | Contratto dei dati con la sottosessione roster | §5, §11.1, §12 |

**Sotto-proposte respinte o sostituite**

- **1**, «Invio = `swapConfirm` dovunque sia il focus»: respinta solo su **Scambia** e **Passa**, dove Invio fa ciò che dice il bottone a fuoco (Invio su Passa che scambia annullerebbe la scelta esplicita di passare); su colonne e resto della Scheda vale la proposta.
- **3**, «sostituire i [DA BASELINE] con l'ERRATA»: applicata a tutte le pose; [DA BASELINE] resta solo sulle stime dell'HUD (§3.5, §9), che l'ERRATA non contiene.
- **3**, «circa 750 px²» tra targhette e lastra P2: la cifra non regge (≈ 530 px² sul riquadro, ≈ 1 850 col guard), ma il difetto sì; le targhette scendono a y 540–640.
- **5**, colonna del titolo «≤ 33%» o «tetto del 45%»: scelta la terza via proposta (piastre solo dietro marchio, menu e piede, ≈ 21%) con tetto 35%; un fondo a tutta altezza non serve, il contrasto lo danno le piastre opache.
- **6**, «Targa del turno fusa come kicker nella riga di reveal»: scelta l'altra opzione, Targa ≤ 600 ms, perché l'annuncio centrale del turno è un must_fix del BRIEF e 600 ms finiscono prima che entri il reveal.
- **7**, «riga di rete come seconda riga della sede»: scelte le colonne 1–2 / 11–12, perché la sede è già su due righe (punto 8) e una terza sfonderebbe la Testata a 720p.
- **7**, «Targa sempre sotto la riga di rete quando è visibile»: la Targa scende solo se i loro intervalli in x si intersecano, per non togliere 20 px alla banda alta quando non serve.
- **8**, «chip MOD con codice breve»: respinta a favore del punto 13 (sempre la label, mai «OVR», che si confonde con l'overall); la label più lunga entra nei ≤ 104 px del budget.
- **16**, «texture del tavolo dopo `fonts.ready`»: già fatto da `ensureFonts()` in `textures.ts`; resta solo l'obbligo per il nuovo decal laterale (§4).
- **17**: applicato con token propri (avviso ambra `#F0A030`, EPIC `#8FA6BF`); per simmetria è eliminata anche la tinta del testo P1, non solo quella di P2.
- **18**, «mandare ora i vincoli alla sottosessione roster»: il contratto è scritto (§5) e marcato come urgente (§11.1, §12); da questo compito, che scrive solo nei file di progetto, non si può inviare: lo deve inoltrare chi coordina le sessioni.

**Correzione aggiunta durante la revisione**: con le targhette a y ≥ 540 e il timbro tra i numeri, il piedistallo in posa showdown supererebbe P1 ≤ 5%. In quella posa è dichiarato **fondale non protetto** (§3.3); i suoi P0 restano le lastre del duello.
