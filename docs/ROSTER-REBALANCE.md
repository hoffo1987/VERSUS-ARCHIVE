# VERSUS // ARCHIVE — Espansione e ribilanciamento del roster

> Resoconto storico dell'espansione a 332 schede. Per le 602 schede attuali consulta il [registro del bilanciamento](ROSTER-BALANCE.md).

Branch `claude/roster-expansion`. Metro di riferimento: [`docs/ROSTER-RUBRIC.md`](ROSTER-RUBRIC.md).

**In breve.** Il roster passa da 146 a **332 personaggi**: +186, bilanciati tra anime, game e comic.
Tutti i 146 personaggi esistenti sono stati confrontati con le àncore della rubrica: 82 hanno ricevuto
correzioni, 6 hanno cambiato rarità. Ritratti locali e reali 332/332, SFX 45/45. Gate verde:
validatore, audit, typecheck, build, `test:flow` (partita completa fino a VICTORY), `test:relay`.
In un secondo giro ho corretto i rischi emersi (sezione *Rischi: cosa è stato fatto*):
- il vantaggio del primo giocatore, già fuori tolleranza prima del lavoro, torna in fascia con una
  nuova regola del Final Swap: **49,2%**;
- `PROTOCOL` alzato a 2, così le build vecchie vengono respinte al relay;
- tag mancanti sui nuovi personaggi, per riportare le sinergie al livello di prima;
- tre ritratti migliorati;
- `test:flow` non scambia più la lentezza del rendering software per un blocco.

## Come è stato fatto

1. **Rubrica** (`docs/ROSTER-RUBRIC.md`): definisce cosa valgono 100/90/75/50/25/10 in ogni categoria,
   con 2–4 personaggi àncora per livello, fasce di somma per rarità e archetipi di draft.
2. **Nuovi personaggi**: ogni stat assegnata confrontando il personaggio con le àncore. Per ogni
   categoria ci sono specialisti a ogni rarità, oltre a glass cannon, tank immortali, geni puri, maestri
   d'arme, capitani carismatici e meme pick. Nessun duplicato né variante dello stesso personaggio.
   I 20 nuovi mythic riusano cinematiche esistenti scelte per tema: Barbabianca → `one-punch`,
   Isshin → `judgment-cut`, Jean Grey → `supernova-wing`, Neo → `za-warudo`, Doctor Strange →
   `requiem-loop`, ecc.
3. **Ribilanciamento dei 146 esistenti** in due passaggi:
   - primo passaggio contro le àncore (77 personaggi toccati);
   - **revisione avversariale indipendente**: un secondo agente, nel ruolo del "fan informato che
     protesta", ha riletto tutti i 332 personaggi cercando incoerenze col canone, tra personaggi della
     stessa serie e rispetto alle àncore. Ne sono uscite 28 correzioni, tutte accettate.
4. **Ritratti**: URL individuati con Firecrawl (og:image o immagine d'infobox della pagina wiki),
   scaricati con `fetch-portraits.mjs` (WebP 640×768). I 186 nuovi ritratti sono stati controllati a vista
   su fogli provini. Un solo pass di recupero mirato per i download falliti (503 del CDN) e per le 8
   immagini non adatte: Galactus mostrava un neonato, Papyrus un foglio di sprite, Chara una carta
   generica, Askeladd/Revy/Gael/Groot/Professor X erano illeggibili o ritagliati male.

## Conteggi per provenienza × rarità

| provenienza | common | rare | epic | mythic | totale |
|---|---|---|---|---|---|
| anime | 32 | 32 | 33 | 16 | 113 |
| game | 31 | 35 | 30 | 14 | 110 |
| comic | 33 | 33 | 30 | 13 | 109 |
| **totale** | **96** | **100** | **93** | **43** | **332** |

Prima: 146 personaggi (anime 52, game 51, comic 43; common 41, rare 43, epic 39, mythic 23).
"Comic" resta il contenitore "Comics & Cult Multiversale": film, serie e cartoni cult (Neo, Godzilla,
John Wick, Bill Cipher, Bugs Bunny, SpongeBob, Shrek…).

## Specialisti per categoria

Si conta come specialista un personaggio la cui stat migliore è quella categoria, con valore ≥ 85.

| categoria | common | rare | epic | mythic | totale | esempio per rarità (common / rare / epic / mythic) |
|---|---|---|---|---|---|---|
| PWR | 0 | 2 | 15 | 10 | 27 | — / Donkey Kong / Asura / Escanor |
| SPD | 3 | 4 | 8 | 3 | 18 | Zenitsu / Tracer / Reverse-Flash / Sonic |
| HAX | 3 | 6 | 12 | 19 | 40 | Squirrel Girl / Bugs Bunny / Alien X / Anos Voldigoad |
| DUR | 5 | 15 | 15 | 4 | 39 | Homer Simpson / Lobo / Alucard / Saitama |
| BIQ | 18 | 16 | 13 | 2 | 49 | Bulma / Lelouch / Kisuke Urahara / Aizen |
| SKL | 17 | 32 | 24 | 5 | 78 | Samurai Jack / Levi / Yoriichi / Isshin |
| CAP | 12 | 11 | 16 | 6 | 45 | Mr. Satan / Kamina / All Might / Barbabianca |

Nota: tra i common non c'è uno specialista PWR puro sopra 85. È voluto, perché la forza bruta enorme è
ciò che rende un personaggio raro. I picchi PWR dei common arrivano a 85 (Pyramid Head), 80 (Braccio di
Ferro) e 78 (Heavy), ma in quei profili la stat migliore è quasi sempre DUR.

## I 30 cambi di stat più grossi sui personaggi esistenti

Δ = somma delle differenze assolute sulle 7 stat (ordine: PWR SPD HAX DUR BIQ SKL CAP).
Il motivo riporta i due passaggi, separati da "·" quando entrambi sono intervenuti.

| # | personaggio | prima | dopo | Δ | motivo |
|---|---|---|---|---|---|
| 1 | Goro Majima | 58 72 40 55 40 70 48 | 55 78 20 72 60 88 70 | 106 | Mad Dog, maestro di coltello che regge Kiryu, patriarca della Majima Family; HAX 40 senza poteri era assurdo → rare |
| 2 | Aoi Todo | 58 45 60 45 70 50 55 | 65 68 55 60 75 82 70 | 102 | Boogie Woogie + battle IQ altissimo; deve superare in SKL Yuji, che lui stesso ha addestrato → rare |
| 3 | Kenshiro | 82 50 50 72 55 96 70 | 75 75 55 78 62 96 88 | 68 | Hokuto Hyakuretsu Ken richiede SPD; Messia del dopobomba (CAP); top tier del suo universo → epic |
| 4 | Madara Uchiha | 92 82 88 88 50 90 75 | 90 80 86 86 80 90 52 | 61 | BIQ pari a Naruto era assurdo per chi ha orchestrato l'Occhio della Luna; la vera crepa è il seguito (tradito dal clan) |
| 5 | Joker (Persona 5) | 55 82 82 48 68 64 74 | 45 78 75 45 85 62 85 | 54 | leader e stratega dei Ladri Fantasma: BIQ e CAP erano troppo bassi |
| 6 | Ezio Auditore | 40 68 30 45 58 78 62 | 45 72 30 50 72 85 80 | 53 | Mentore della Confraternita (CAP 80), SKL da maestro assassino → rare |
| 7 | Vergil | 85 96 84 80 58 100 93 | 85 96 84 80 72 100 55 | 52 | calcolatore (BIQ 72); lupo solitario, nessuno lo segue: la debolezza diventa CAP |
| 8 | All Might | 95 82 15 35 60 75 100 | 92 85 15 70 65 80 100 | 51 | era rare mentre All For One, che ha battuto, è epic; DUR 35 ignorava il prime → epic |
| 9 | Saitama | 100 98 62 100 24 74 84 | 100 98 40 100 45 72 80 | 49 | HAX 62 senza alcun potere concettuale; legge Garou e Boros in combattimento (BIQ 45) |
| 10 | Gordon Freeman | 40 45 35 55 88 55 50 | 35 50 25 60 88 60 67 | 47 | il One Free Man, simbolo della Resistenza (CAP); gadget = àncora HAX 25 |
| 11 | Kazuma Kiryu | 80 62 22 86 52 82 88 | 60 65 15 88 60 85 90 | 45 | PWR 80 era scala città per un umano: il Drago di Dojima è DUR, SKL e CAP |
| 12 | Mob | 98 45 95 60 55 40 75 | 85 52 98 65 55 40 60 | 43 | PWR 98 pari a Goku: il ???% è distruzione cittadina, il cuore di Mob è HAX; ragazzo timido, CAP 60 |
| 13 | Arthur Morgan | 52 50 28 40 58 86 66 | 42 50 20 60 62 86 65 | 43 | fuorilegge umano (àncora Batman 38); incassa come un mulo |
| 14 | Hulk | 100 70 48 100 12 40 78 | 97 75 30 100 12 50 81 | 39 | àncora PWR 97; HAX 48 era inventato; SKL/CAP da gladiatore e re di Sakaar |
| 15 | Alucard | 88 80 85 100 78 52 70 | 88 80 85 100 78 75 55 | 38 | tiratore infallibile con la Jackal; servo, non capo |
| 16 | Harley Quinn | 45 60 10 70 55 65 75 | 42 62 10 65 70 68 65 | 38 | è una psichiatra laureata: BIQ 70 |
| 17 | Scarlet Witch | 90 68 100 48 70 76 88 | 92 70 100 58 72 55 88 | 37 | maga del caos, non combattente tecnica: la debolezza è SKL, non DUR |
| 18 | Leon S. Kennedy | 42 55 12 58 62 82 70 | 38 60 8 58 70 85 60 | 34 | àncora PWR 35–40; agente esperto |
| 19 | Spike Spiegel | 45 75 5 35 62 88 75 | 35 75 5 40 65 88 60 | 33 | àncore PWR 35 / CAP 60 |
| 20 | Mario | 68 66 80 66 40 66 88 | 75 72 82 70 50 70 88 | 33 | batte Bowser (epic) in ogni gioco ma era rare → epic |
| 21 | GLaDOS | 40 8 80 72 99 40 78 | 40 8 85 65 97 40 60 | 32 | àncora BIQ 97; controlla una struttura, non un esercito |
| 22 | Senator Armstrong | 90 45 70 96 40 35 97 | 82 45 62 96 55 35 97 | 31 | àncora PWR 82; ha ideato il piano World Marshal (BIQ 55) |
| 23 | Vash the Stampede | 62 82 65 64 55 97 50 | 60 80 60 60 70 95 50 | 30 | molto più furbo di quanto sembri |
| 24 | Commander Shepard | 42 45 40 50 62 52 92 | 40 45 35 50 62 68 85 | 30 | biotica e addestramento N7 (SKL) |
| 25 | Pyramid Head | 85 15 50 90 20 45 70 | 85 15 50 90 20 45 40 | 30 | carnefice, non capo |
| 26 | Solid Snake | 58 64 28 72 90 90 68 | 40 60 28 72 88 92 72 | 30 | PWR 55 da sovrumano per un soldato senza poteri, e sopra Big Boss |
| 27 | Nightwing | 45 76 8 48 65 88 55 | 40 72 5 45 68 88 67 | 30 | guida i Titans |
| 28 | Bondrewd | 68 60 88 82 92 62 20 | 62 60 88 75 92 62 35 | 28 | guida le spedizioni con gli Umbra Hands |
| 29 | Big Boss | 52 52 22 66 80 92 99 | 42 55 20 70 85 96 99 | 28 | il Soldato Leggendario, padre del CQC: SKL sopra Snake |
| 30 | Green Lantern | 70 75 88 55 50 55 80 | 72 78 85 60 55 55 70 | 28 | àncora HAX 85 |

Altri riallineamenti notevoli sotto la soglia dei 30: Batman PWR 58→38 (umano al picco), Goku BIQ
38→55, Killua SPD 98→92, Yujiro PWR 99→85, Guts PWR 92→82, Jotaro HAX 62→75 (The World), Venom PWR
86→75 (sotto Carnage), Captain America PWR 62→50.

## Cambi di rarità

| personaggio | prima → dopo | motivo |
|---|---|---|
| Aoi Todo | common → rare | Boogie Woogie, battle IQ e tecnica da sensei di Yuji |
| Ezio Auditore | common → rare | Mentore della Confraternita, maestro assassino |
| Goro Majima | common → rare | Mad Dog di Shimano, pari di Kiryu |
| All Might | rare → epic | Simbolo della Pace, ha battuto All For One (epic) |
| Mario | rare → epic | batte Bowser (epic) da quarant'anni |
| Kenshiro | rare → epic | top tier del suo universo, Hokuto Shinken |

Nessun mythic declassato; ogni mythic ha una cinematica (`vfx.mythicCinematicId`) dalla lista ammessa.

## sim-balance: prima e dopo

`node scripts/sim-balance.mjs 2000` (stessi seed, CPU vs CPU). Colonne: roster originale; roster nuovo con
le regole originali; versione finale (roster nuovo + tag + regola "squadra più debole scambia per ultima").

| metrica | prima (146) | 332, regole vecchie | **finale** |
|---|---|---|---|
| vittorie del primo giocatore | 45,5% | 45,0% | **49,2%** |
| vittorie P1 (posto 0) | 50,9% | 49,4% | 49,8% |
| sudden death | 9,1% | 8,9% | 10,1% |
| lancio della moneta | 0,0% | 0,1% | 0,0% |
| round pari per partita | 0,19 | 0,18 | 0,18 |
| reroll per partita | 0,40 | 0,47 | 0,45 |
| swap per partita | 1,85 | 1,85 | 1,84 |
| mythic medi per giocatore | 1,22 / 1,22 | 1,23 / 1,22 | 1,23 / 1,22 |
| modificatori (overdrive / cult-chaos / standard / double-synergy) | 391 / 404 / 836 / 369 | uguali | uguali |
| punteggio medio del vincitore | 4,41 | 4,41 | 4,44 |
| violazioni di invarianti | 0 | 0 | 0 |

**Controllo su più seed** (3000 partite ciascuno, con una copia temporanea dello script che cambia solo
il seed base e l'RNG della CPU):

| configurazione | seed 1000 | seed 50000 | seed 90000 |
|---|---|---|---|
| roster vecchio, regole vecchie | 43,9% | 44,4% | — |
| roster nuovo, regole vecchie | 44,7% | 44,8% | 43,7% |
| **finale** | 49,2% (2000 partite) | **50,4%** | **48,4%** |

Sudden death nel finale: 10,1% / 9,4% / 8,7%, contro 9,6% / 10,2% del roster vecchio sugli stessi
seed: è rumore, non peggiora. I modificatori sono identici perché dipendono solo dal seed.

## Rischi: cosa è stato fatto

### 1. Vantaggio del primo giocatore → risolto con una regola (49,2%)
Causa: il secondo giocatore aveva sempre l'ultima parola nel Final Swap. Vede lo swap avversario e
risponde, e da solo questo vale ~5 punti di win rate. Esperimenti fatti prima di scegliere:
- comprimere o accentuare le stat del roster: inutile (41–45%);
- invertire l'ordine (ultima parola al primo giocatore): esagera nell'altro senso (54–56%);
- ultima parola decisa dal seed: 48,5–50,5%, equo ma arbitrario;
- **ultima parola alla squadra più debole** (OVERALL totale più basso; a parità, chi ha pescato per
  secondo): 48,4–50,4%. Scelta questa, perché è anche una meccanica di rimonta che si spiega in una riga.

Implementazione: `GameState.lastSwapper` (`src/game/GameState.ts`), il banner del Final Swap
(`src/ui/HUDController.ts`, una sola riga di testo) e il README. CPU, lockstep e HUD usano già
`gs.swapTurn`, quindi non serve altro. È deterministica, quindi sicura in lockstep.

### 2. Online, build diverse → risolto
`PROTOCOL` passa a 2 (`src/net/protocol.ts`): il relay rifiuta `create`/`join`/`hello` di build vecchie
con `bad_version` prima che entrino nella stanza. Restano attivi anche il content hash al primo punto
di sync (`n = 0`) e i test (`relay-test.mjs`, `ui-audit.cjs`) aggiornati a `v: 2`. `test:relay`: tutto
verde, incluso il rifiuto di una versione sbagliata. Il test end-to-end online con due browser:
**verde, zero problemi**. Due browser in lockstep
attraverso il relay: B ricarica la pagina durante il draft e riprende il suo posto; A perde il socket
proprio nel Final Swap (dove agisce la nuova regola) e si riconnette; la partita finisce con hash
identico su entrambi gli schermi e nessun desync; il rematch parte con il voto di tutti e due; l'uscita
di A viene notificata a B.

### 3. `test:flow` "bloccato" → era il test, non il gioco
Lo stallo era misurato solo su fase, estrazioni e round: i due swap della CPU con le loro animazioni,
sotto rendering software, superano i 60 s e venivano presi per un blocco (identico su HEAD). Ora gli
swap contano come avanzamento e la soglia è 120 s (`--stall` per cambiarla). Risultato: partita
completa fino a VICTORY in 730 s, zero problemi, galleria con 332 personaggi e zero errori di pagina.

### 4. Sinergie → misurate, e corretta una diluizione
Il timore (serie grandi = sinergie "stessa serie" troppo frequenti) non si conferma: su 8000 squadre
simulate con i deck reali, la sinergia di serie scatta nel 12,1% delle squadre contro il 13,1% del
roster vecchio. È emerso invece il problema opposto: i nuovi personaggi avevano in media 1,9 tag
contro 2,64, e il bonus sinergie medio per squadra era sceso da **52,7 a 42,3**. Aggiungendo 78 tag
coerenti col canone (es. Natsu `Demon` per END, Zeus `Godslayer`, Wesker `Speedster`, Rock Lee
`Speedster`) torna a **49,4**.

### 5. Ritratti deboli → migliorati
T-800 ora è Schwarzenegger in T2, lo Xenomorfo una figura intera ben illuminata, Askeladd l'anime.
Papyrus (carta dei tarocchi), Chara (sprite) e Kefka (arte di Amano) restano: sono arte ufficiale e
riconoscibile.

## Rischi ancora aperti

1. **Rematch e regola dello swap.** Nel rematch chi ha vinto pesca per primo. Con la nuova regola
   l'ultima parola va a chi ha la squadra più debole, quindi non c'è un effetto valanga a favore del
   vincitore. Va comunque osservato nelle partite reali.
2. **Copyright dei ritratti.** Sono immagini protette, valide solo per uso locale (vedi `SOURCES.md`).
3. **Il bundle cresce** con il roster (`index-*.js` ~830 kB) e con 186 WebP in più (~12 MB). Il
   preloading carica solo il pool della partita, quindi l'impatto a runtime è basso.
4. **Conflitti di merge.** Ho toccato `src/game/GameState.ts`, `src/net/protocol.ts`, una riga di
   `src/ui/HUDController.ts` e due righe di `scripts/ui-audit.cjs` (`v: 2`). Il branch dell'HUD finora
   ha modificato solo `ui-audit.cjs`, in punti diversi: il merge dovrebbe essere pulito, ma se lì si
   riscrive il banner del Final Swap va mantenuto il testo "l'ultima parola spetta alla squadra più
   debole".

## Contratto dati per l'HUD

Richiesto dalla sessione che riscrive l'HUD e controllato da `scripts/lint-roster.mjs`. Il lint gira
prima di ogni `npm run build` (anche `npm run lint:roster`) e fallisce con l'elenco degli ID fuori
contratto:
- id univoci, stat intere 1–100, `imagePath` esistente su disco;
- `name` ≤ 28 caratteri;
- `short` ≤ 14, obbligatorio quando `name` supera 14 (52 personaggi, es. «Kaguya-sama», «Speedwagon»,
  «Cap. America»). È il nuovo campo opzionale `CharacterData.short`;
- `series` ≤ 28 e `tagline` ≤ 90.

Per rientrare nei limiti: «Artorias l'Esploratore dell'Abisso» → «Artorias», «Lady Maria della Torre
dell'Orologio» → «Lady Maria», serie «The Misfit of Demon King Academy» → «Misfit of Demon King Academy».
Stat, regole e protocollo non sono cambiati (sim-balance identico: 49,2%).
