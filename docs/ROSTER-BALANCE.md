# Bilanciamento delle 602 schede

| Archivio | Schede | Voti modificati | Almeno una statistica ≥ 85, prima → dopo |
|---|---:|---:|---:|
| [Anime e manga](balance/anime.md) | 226 | 1.454 | 179 → 210 |
| [Videogiochi](balance/game.md) | 201 | 1.280 | 159 → 188 |
| [Fumetti, cinema e serie](balance/comic.md) | 175 | 1.125 | 134 → 165 |
| **Totale** | **602** | **3.859** | **472 → 563** |

Ogni tabella riporta i sette voti, l’overall, la sua variazione e il motivo della scelta. Il nome apre la fonte associata alla scheda. Le note possono contenere **spoiler**.

## Criterio

La [rubrica](ROSTER-RUBRIC.md) valuta la versione riconoscibile di ciascun personaggio con il suo equipaggiamento abituale. Per delimitare le capacità sono stati incrociati i fascicoli del gioco, i profili ufficiali, le guide degli editori e, dove utile, enciclopedie e repertori delle opere. I 497 collegamenti distinti comprendono anche pagine di gruppo e riepiloghi di episodi che coprono più personaggi. Le fonti documentano i profili e le imprese. I voti e i confronti tra universi sono interpretazioni per il draft.

Il confronto usa il roster del commit `3635004` come base e [roster.json](../src/data/roster.json) come fonte dei punteggi aggiornati. Restano invariati ID, ordine, rarità, tag, sinergie, modificatori e calcolo dell’overall. In alcuni casi il limite di rarità impone un compromesso. Iroh, per esempio, è valutato come maestro in esilio senza il potenziamento della cometa. La sua specialità rimane la tecnica.

La media degli overall passa da **63,8 a 65,5**. Sale per 428 schede, scende per 55 e resta uguale per 119. La revisione ha alzato soprattutto le valutazioni basse di riflessi, tattica e abilità speciali. I personaggi senza un singolo valore di almeno 75 passano da 32 a uno. James Sunderland rimane un civile la cui risorsa migliore è la tenacia.

## Come cambiano le scelte

| Personaggio | Esempio di correzione | Motivo |
|---|---|---|
| [Rock Lee](https://naruto-official.com/en/news/01_1652) | SPD 78 → 85, SKL 86 → 91, DUR 58 → 51 | L’apertura delle Porte accelera la sequenza di attacchi, ma mette sotto sforzo il corpo. |
| [Gaara](https://naruto-official.com/en/news/01_1688) | DUR 75 → 84, SPD 45 → 47 | La sabbia intercetta i colpi anche quando il Kazekage resta fermo. |
| [Faye Valentine](https://en.wikipedia.org/wiki/List_of_Cowboy_Bebop_characters) | SKL 65 → 89, BIQ 55 → 78 | Può affrontare Spike in volo. Il pilotaggio e il bluff contano più della forza. |
| [Ratchet](https://www.playstation.com/en-us/games/ratchet-and-clank-rift-apart/) | SKL 72 → 87, HAX 35 → 47 | Alterna armi convenzionali e dispositivi dimensionali. |
| [Senator Armstrong](https://en.wikipedia.org/wiki/Senator_Armstrong_%28Metal_Gear%29) | DUR 98 → 92, CAP 95 → 83 | Le nanomacchine offrono una difesa aggirabile. La capacità di reggere i colpi rimane il suo vantaggio principale. |
| [Hulk](https://en.wikipedia.org/wiki/Hulk) | PWR 96 → 98, HAX 35 → 24, DUR 100 | La forma furiosa punta sulla forza crescente e sulla rigenerazione. |

## Risultati delle simulazioni

Confronto fra 20.000 partite iniziali e 20.000 con le schede definitive. In ciascuna serie si giocano 140.000 duelli con due CPU di abilità 0,82, semi di partita da 1.000 a 20.999, primo giocatore alternato e generatore delle decisioni inizializzato a 7. A parità di seme possono cambiare l’ordine delle carte, le scelte e il consumo di casualità. L’overall influenza l’ordine delle carte nel [mazzo](../src/game/pool.ts). L’ultimo scambio spetta sempre a chi ha pescato per primo, come stabilisce [GameState](../src/game/GameState.ts).

| Indicatore | Prima | Dopo |
|---|---:|---:|
| Vittorie di chi pesca per primo | 51,1% | 50,8% |
| Partite decise allo spareggio | 8,0% | 8,2% |
| Duelli pari per partita | 0,17 | 0,20 |
| Reroll per partita | 0,46 | 0,35 |
| Personaggi sotto il 20% di duelli vinti | 69 | 11 |
| Personaggi sopra il 75% di duelli vinti | 42 | 31 |
| Partite con carte duplicate o slot vuoti | 0 | 0 |

I dati sui duelli contano le vittorie divise per le presenze a fine draft, pareggi inclusi nel denominatore. Un capitano in Overdrive conta una volta come ogni altra carta. Le carte scartate con il reroll non entrano nel conteggio. Nel campione finale ogni personaggio compare tra 308 e 778 volte.

| Rarità | Prima | Dopo | Standard | Overdrive | Cult Chaos | Sinergia doppia |
|---|---:|---:|---:|---:|---:|---:|
| Cult | 36,34% | 38,56% | 35,48% | 35,11% | 50,71% | 35,35% |
| Rare | 39,13% | 40,19% | 40,90% | 41,99% | 35,16% | 42,11% |
| Epic | 56,91% | 54,79% | 55,76% | 55,60% | 50,75% | 56,15% |
| Mythic | 72,35% | 69,57% | 70,99% | 69,62% | 67,02% | 69,29% |

Le ultime quattro colonne isolano i modificatori della versione finale. In Standard il margine delle Rare sulle Cult è di 5,42 punti percentuali. In Cult Chaos il bonus di 8 punti porta le Cult quasi alla pari con le Epic.

### Cosa resta da osservare

- **Differenze tra archivi.** Le schede anime vincono il 51,27% dei duelli, quelle dei fumetti e del cinema il 48,98%, quelle dei videogiochi il 45,21%. Incidono anche la distribuzione delle rarità, i tag disponibili e le scelte della CPU. Il divario tra anime e videogiochi scende da 6,59 a 6,06 punti percentuali.
- **Scelte individuali.** Faye passa dal 3,86% al 19,14%, Ratchet dal 6,14% al 22,47% e Armstrong dall’81,00% al 55,18%. Restano specialisti difficili da giocare come Gray (17,40%) e Isshin (47,88% malgrado SKL 100). Queste percentuali dipendono anche dallo slot in cui finisce ciascuna carta.
- **Limiti della misura.** Le simulazioni hanno guidato la revisione sugli stessi semi. Non costituiscono un test indipendente su giocatori umani. Piccoli scarti, come quello nelle vittorie di chi apre il draft, vanno letti con cautela.

## Ripetere i controlli

```sh
npm run verify
npm run test:relay
node scripts/sim-balance.mjs 20000 --details
```

Il campo `duels` contiene presenze, vittorie e pareggi per personaggio, provenienza, rarità e combinazione di rarità e modificatore. Per riprodurre il confronto iniziale, usa lo stesso simulatore in una copia del progetto con il solo `src/data/roster.json` del commit `3635004`.

Il [protocollo online](ONLINE.md) passa a 3 perché client con punteggi diversi possono generare mazzi diversi. Client e relay devono essere aggiornati insieme.
