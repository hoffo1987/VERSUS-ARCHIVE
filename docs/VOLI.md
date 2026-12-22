# VOLI — Come si muovono le carte

> Una carta non scivola mai da un posto all'altro. **La natura del personaggio decide come si comporta la materia**:
> la carta di uno spadaccino è già tagliata prima che si veda la lama, quella di un piromane brucia e si ricompone
> dalle braci, quella di un hacker arriva a pacchetti. Lo stesso principio vale quando si rompe in uno scontro.

File coinvolti:

| | |
|---|---|
| `src/vfx/cards/cuts.ts` | i tagli: dividono la sagoma della teca in pezzi solidi, senza vuoti né sovrapposizioni |
| `src/vfx/cards/Double.ts` | **il doppio**: una lastra fatta di pezzi sciolti che prende il posto di quella vera (una mesh, un draw) |
| `src/vfx/cards/Doubles.ts` | i due doppi che esistono, costruiti all'avvio con i loro shader |
| `src/vfx/cards/fly.ts` | chi fa volare: `flyCard`, `landCard`, `canFly` |
| `src/vfx/cards/flights/<natura>.ts` | un volo per ogni archetipo; il registro è `flights/index.ts`, il contratto `flights/kit.ts` |
| `src/vfx/cards/motion.ts` | le curve (`ramp`, `backOut`, `bump`, `decay`, `hash`…) |

---

## 1. Il doppio

La lastra vera ha una ventina di draw, vetro, rilievo e inchiostri: non si può spezzare. Quando deve andare in pezzi
il suo corpo si nasconde e al suo posto si muove un **doppio**: legge le stesse stampe (ritratto, rilievo, targa,
piede, retro), ha la stessa teca per rarità, prende le stesse luci. All'inizio e alla fine del volo coincide con la
lastra vera, pezzo per pezzo, quindi il cambio non si vede.

- **Un taglio** (`CutSpec`): `tiles` (griglia di blocchi), `hex` (nido d'ape), `chop` (tagli dritti in ogni direzione),
  `shards` (la ragnatela di un colpo in un punto), `whole` (la lastra intera, in più copie). Al massimo 640 pezzi.
- **I pezzi** si piazzano ogni frame: `sit` (al suo posto in una lastra che sta in un `Frame`), `home`, `put`, `move`,
  `slide`, `spin`, `tumble`, `aim`, `grow`, `draw`, poi `commit` una volta sola. Le matrici stanno in un blocco di
  uniform con il passato di ogni pezzo: antialiasing temporale e motion blur li seguono da sé.
- **Come si mostrano**: `show(i, aperto, calore, lampo, sparito)` e `wear(i, brina, inchiostro)`, più gli uniform comuni
  (`hot`, `glow`, `frost`, `ink`, `thick`, `glowing`). I pezzi sono solidi e opachi: non sfumano, si rimpiccioliscono
  o si consumano con una maschera. Se la lastra si spegne (`setDim`) si spengono con lei.
- `slab.standIn` dice al resto della scena (luce di rimbalzo, occlusione) che la lastra c'è, anche se è nascosta.
- Il doppio appartiene allo scope della coreografia che lo muove. `Doubles.clear()` chiude quegli scope: va chiamato
  **prima** di liberare le lastre.

Dove le lastre non possono andare in pezzi (WebGL2, movimento ridotto, doppi occupati) ogni funzione restituisce `null`
e chi la chiama usa l'animazione di prima: `flyCard(…) ?? flyToSlot(…)`.

## 2. Un volo

```ts
export const slash: Flight = {
  seconds: 1.21,                 // dal clic al contatto: tra 0,9 e 1,35
  launch: 0.02,                  // quando lascia il piedistallo
  cut(c) { … },                  // come viene tagliata
  stage(c, tl) { … },            // ciò che accade una volta: suoni, scintille, luci
  pose(c, t) { … },              // dov'è ogni pezzo al secondo t
};
```

- **`pose` è una funzione del tempo e non ricorda nulla**: hit-stop, ralenti, salti e fotogrammi persi possono chiederle
  qualunque istante, in qualunque ordine. Ciò che accade una volta sta in `stage`.
- A `t = 0` i pezzi sono la carta che il giocatore sta guardando (`c.from`), a `t = seconds` sono tutti a casa (`c.to`).
- **Il palco** (`c.lens`): un punto in aria davanti all'obiettivo, di fronte, dove la carta è grande più di metà quadro.
  Il volo la porta lì d'un balzo (`leap`), la scompone dove tutti la vedono e la versa nella sede. Tre luci prestate
  (`sm.lensLights`) seguono i pezzi e la camera si gira dietro alla carta.
- Con `near: true` il palco è basso, a metà strada: davanti all'obiettivo c'è altro (le modalità, con la mano aperta).
- Uno scope buttato via a metà lascia la carta dove stava andando e non lascia mai un `await` appeso.

### Scriverne uno nuovo

1. Un file in `flights/`, registrato in `flights/index.ts`.
2. `npm run test:cards <nome>`: controlla, senza GPU, che parta e arrivi esattamente, che non ricordi, quanto corre un
   pezzo, quanto costa un frame, e che resti nel quadro: verso ognuna delle 14 sedi, da computer e da telefono in piedi,
   anche piazzata un attimo dopo un'entrata.
3. Si guarda nel laboratorio: `?lab&card=<id>:<sede>` (`src/dev/cardsLab.ts`), a tempo fermo e in ciclo.

### I dodici

| natura | volo | che cosa succede |
|---|---|---|
| `slash` | Iai | è già tagliata quando si vede la lama; le fette partono una dopo l'altra e si impilano nella sede |
| `impact` | Meteora | ti si ferma a un palmo dal viso, poi è scagliata nella sede, scoppia e ricade su se stessa |
| `glitch` | Pacchetti persi | viaggia a blocchi, a scatti, su una griglia che non si vede; qualcuno atterra al posto sbagliato |
| `flame` | Cenere | brucia dal basso, vola come braci e si ricompone nella fucina della sede |
| `frost` | Fiocco di neve | gela, si apre in una stella a sei punte e la stella si richiude, cella per cella |
| `shadow` | Inchiostro | il nero la copre, restano gli occhi; cade, striscia fra le carte e riemerge dalla sede |
| `cosmic` | Fionda | un buco nero la beve davanti all'obiettivo e un altro la restituisce sopra la sede |
| `lightning` | Arco | è una scarica: salta da un punto all'altro e a ogni fermata lascia il negativo di sé |
| `halftone` | Aereo di carta | si piega, fa un giro della morte, si riapre e batte piatta |
| `aura` | Trapano | si avvolge in una punta con il ritratto sopra e si avvita nella sede |
| `stealth` | Kawarimi | cinque uguali si scambiano di posto; erano tutte finte, quella vera è già seduta |
| `mech` | Catena di montaggio | si apre come un disegno esploso, viaggia un asse alla volta, una pressa la richiude |

- **Materiali propri** (l'inchiostro, i fulmini, i bordi del trapano…): i programmi si compilano all'avvio con gli altri.
  Ciò che resta sempre in scena, nascosto, va in `flightProps`. Ciò che si rifà a ogni volo ha un grafo solo per tutti
  (`shared`, `src/vfx/shared.ts`: i valori stanno nel materiale) e un campione tenuto in vita da `warmFlights`
  (`flights/index.ts`): un grafo nuovo a ogni volo si compila di nuovo, e l'effetto compare a volo finito. A tempo fermo
  non si nota: va guardato a velocità vera.
- **La luce della sala** si abbassa solo con `dusk` (o `hush`, `cards/hush.ts`): due carte in aria insieme non se la
  contendono, l'ultima che finisce la rialza. Con `near` non si abbassa: il tavolo va letto mentre si gioca.
- **La camera può essere ancora in viaggio** quando una carta parte (torna al tavolo dopo un'entrata): il palco si
  prende da `rig.ahead(secondi)`, l'obiettivo com'è tra un attimo, non com'è adesso. `rig.hurry(secondi)` le dice di
  arrivare prima, e risponde `true` se era ancora per strada.
- **Tutto nel quadro, anche in piedi sul telefono**: lì il tavolo è girato (la x del mondo sale lungo lo schermo, la z
  va a destra) e il quadro è largo la metà. Un volo che si allarga lo dichiara con `across` (quante carte è largo: il
  palco si allontana quanto basta) o chiede quanto spazio c'è in un punto con `c.room(p)`.

---

## 3. Lo scontro: in frantumi

`src/vfx/cards/shatter.ts`, regia in `Showdown.clash` e `Showdown.hang`, inquadrature in `duelShots.ts`.

- **Decide chi colpisce.** `WAYS` dice come si rompe una lastra per ognuna delle dodici nature: fette nette, cratere,
  blocchi fuori registro, un buco che brucia, inchiostro che scende nello scarico, una piccola galassia…
- **Una rottura è funzione di un solo numero**, l'età: 0 la lastra è intera, 1 i pezzi pendono nell'aria e il tempo è
  quasi fermo. Il ritorno è la stessa funzione percorsa all'indietro mentre lo sciame è portato alla sua sede: ogni
  pezzo arriva esattamente al suo posto.
- **Il quadro che si ricompone** (`inLine`): i pezzi sono sparsi *lungo le linee di vista* da un punto preciso della
  camera. Quando l'obiettivo, girando loro intorno, passa da lì, il ritratto è di nuovo intero per un istante, sospeso
  nell'aria. È il momento in cui si dice chi ha vinto.
- **Le cuciture d'ottone** (`brass.ts`): dove si è rotta corre ottone fuso che si raffredda. La lastra porta la
  cicatrice per il resto della partita. (L'oro è dei mythic.)
- Un round finito così dura un terzo di secondo in più. Se i doppi sono occupati o mancano, resta il colpo di prima.
- Nel laboratorio: `clash.ts` in `src/dev/cards/`.

Prima del colpo i due **escono dal vetro** e si fronteggiano naso a naso mentre salgono i numeri (`Showdown.stareDown`);
chi sta per essere colpito si ritira nella stampa (`flinch`).

## 4. Fuori dal vetro

`src/vfx/cards/Breakout.ts`: `vfx.figures`, tre figure costruite all'avvio.

- Chi è stampato nella lastra spinge il vetro, che cede con un anello, e si sporge. Quello che esce è la stampa stessa:
  un foglio di 97×111 vertici che il rilievo e il contorno del ritratto (`depth/`, l'alfa) alzano in un bassorilievo,
  nello stesso inchiostro e sotto le stesse lampade; la finestra sotto mostra ciò che aveva dietro (`slab.figure`).
- **Quanto esce lo decide il ritratto**: il foglio è tenuto dove l'immagine taglia la figura (il davanzale, una spalla
  tagliata dal bordo) e spinto da dietro. Un busto libero si piega fuori dalla finestra, un primo piano tagliato
  tutt'intorno gonfia appena il vetro.
- `prepare(slab)` la scolpisce in anticipo, un poco a ogni frame; `out` la fa uscire, `back(s)` la rimette dentro (la
  promessa si risolve quando la lastra è intera), `look(x, y)` le fa seguire il puntatore, `lean` la sporge di lato,
  `face(a, b)` mette due rivali naso a naso. Se la lastra è sostituita da un doppio o eliminata, la figura sparisce da sé.
- Dove: sul piedistallo mentre si sceglie la sede, nei duelli, il campione, l'archivio, il titolo, e nella lastra che il
  giocatore prende in mano per guardarla: lì, comunque la giri, chi è dentro tiene gli occhi su di lui.

## 5. Lo stormo

`src/vfx/cards/Flock.ts` (una mesh, un draw), `formations.ts` (le figure). Solo su computer con WebGPU.

- **Tutto l'archivio in volo**: una carta per personaggio, con la sua stampa da un unico foglio,
  `public/assets/textures/flock/archive-<hash>.webp`, fatto da `npm run flock`. **Va rifatto quando cambiano il roster o
  i ritratti**: fino ad allora un personaggio nuovo semplicemente non ha la carta (`npm run audit` lo dice).
- Il foglio si scarica dopo il sipario (`main.ts`): finché non c'è, `flock.ready` è falso e nessuno vola.
- **Le figure**: `roam` (il volo degli storni dietro il titolo, un cielo per ogni inquadratura), `pour` (tutte giù per
  l'iride: da lì in poi sono il mazzo), `shuffle` (una corona di carte attorno al piedistallo fra una pescata e l'altra;
  l'ultima ha la luce della rarità che arriva), `versus` (le due metà dell'archivio si caricano e scrivono VS),
  `portrait` (seicento carte compongono il ritratto del campione, ognuna dove la sua tinta serve), `rest` (ognuna nel suo
  cassetto), `clear`. Nel titolo `deliver` manda giù una carta che diventa la lastra in mostra e `collect` riprende quella
  di prima.
- Si passa da una figura all'altra dal punto in cui ogni carta è, con la sua velocità: nessuna appare o sparisce in vista.

## 6. Scambio e reroll

- **Scambio finale** (`swap.ts`): le due carte si sfilano dalle sedi riga per riga, si intrecciano davanti
  all'obiettivo in una doppia elica con i due volti in piedi, e ognuna si versa nella sede dell'altra.
- **Reroll** (`reroll.ts`): un colpo, la lastra è una ragnatela; balza verso l'obiettivo, va in pezzi, e l'iride del
  piedistallo li beve in un vortice. Gli occhi restano indietro, guardano, e vanno per ultimi.

## 7. Titolo, archivio, modalità

- **Nel titolo** la carta in mostra cambia in due modi, uno sì e uno no: se ne torna fra le altre e ne scende una nuova
  dallo stormo, oppure la **tabella a palette** (`flap.ts`, `turnOver`): cella per cella, come nei tabelloni delle
  stazioni, una diventa l'altra. Sui telefoni, senza stormo, sempre la seconda. Il cambio cade sempre dentro
  un'inquadratura, mai a cavallo di uno stacco (`INTO_SHOT` in `attract.ts`).
- **Nastro** (`tuck.ts`): `tuckAway` arrotola una lastra e la infila giù nell'iride, `windOut` la fa uscire. Le mani
  delle modalità escono dal piedistallo così, e lì tornano le carte non scelte.
- **Le carte piatte dell'archivio** (`src/ui/hud/cardPlay.ts`, `gallery.css`): sono DOM. Si danno come un mazzo, si
  inclinano sotto il puntatore con il personaggio che sporge dalla cornice, si rimescolano quando si filtra.
- **Le modalità** usano gli stessi voli con `near: true` (bassi, sopra il tavolo).

## 8. Regole

- **Movimento ridotto, WebGL2, telefoni senza WebGPU**: `canFly` è falso, tutto torna alle animazioni semplici.
  `?gfxdiag=nodoubles` fa lo stesso ovunque, per confrontare.
- **Niente luci nuove**: si prendono in prestito `sm.lensLights`, `sm.impact` e il pool `vfx.lights`.
- **Tutto si può buttare a metà**: ogni coreografia sta in uno scope; `vfx.clearAll` chiude ciò che resta (doppi, figure).
  Lo stormo no: chi viene dopo lo prende dov'è (il titolo con `roam`, una partita con `pour`) o lo manda a riposo (`rest`),
  così il ritratto del campione si scioglie nel volo del titolo invece di sparire.
- **Nessuna animazione tocca la partita**: `GameState` e il suo generatore casuale non sanno che le carte volano.
