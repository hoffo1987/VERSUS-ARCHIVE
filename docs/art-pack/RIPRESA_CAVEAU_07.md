# Caveau 07 · Ripresa del 21 dicembre 2026

**Lavoro ripreso e completato.** Le istruzioni per la visita, le riprese definitive e i comandi di verifica sono nella [guida di Atelier](CAVEAU_07_ATELIER.md). Dal menu del gioco apri **Esplora il caveau**, poi **20 · Postazione** e **Aziona**.

| Punto della pausa | Esito |
| --- | --- |
| Pulsantiera e tabellone | Smalti, spie, cerniere e prese reagiscono ai comandi e al cambio di turno. Il cassetto scorre su guide telescopiche e rientra dietro due ante. |
| Partita e leggibilità | Verificati i bersagli delle sette scelte, l’allineamento della targa, i due canali del segnapunti e la fascia tattile in verticale e in orizzontale. |
| Costo grafico | Due chiamate di disegno bastano per i sette cappucci e i sette pozzetti grazie a `InstancedMesh`. La maschera del tabellone resta nella memoria della CPU durante la lettura delle incisioni. |
| Visita e collaudo | Provate le 24 viste su WebGPU High e Ultra e su WebGL 2 Low con schermo mobile simulato. Il percorso a movimento ridotto permette di azionare gli strumenti in posa statica. |
| Consegna | Quattro nuove viste dedicate alla postazione portano la visita a 60 secondi e il film a 3.600 fotogrammi. La galleria include i confronti con la prima edizione, 17 studi, un materiale e 18 dettagli del modello. |

La prima edizione è conservata separatamente. Il film e l’album offline sono nella cartella locale **Caveau-07-Atelier** e nello ZIP omonimo. Per i sorgenti visivi vedi i [prompt e i nomi dei file](references/atelier-imagegen.json).

## Controlli dopo la ripresa

La corsa del cassetto è stata campionata in 4.001 posizioni, all’andata e al ritorno. Il perno resta sull’asse della guida, le ante conservano due percorsi separati e i tasti superano il bordo prima di sollevarsi.

Nelle prove della targa con i semi 7 e 351 sono stati misurati 5.208 fotogrammi con il cartiglio visibile, di cui 3.070 a 1440 × 810 e 2.138 a 1320 × 900. Il cartiglio è rimasto nei limiti dello schermo. Nei 36 stati della pulsantiera il centro dei 206 comandi abilitati ha sempre intercettato il pulsante previsto.

La chiusura del pannello dipende ora dal passaggio di fase. In precedenza l’animazione del primo scambio poteva terminare in ritardo e nascondere la scelta dell’avversario. La prova `--swap` prolunga l’animazione dei tasti sul telefono, controlla il bersaglio del secondo giocatore e arriva al duello premendo **Salta**. Su desktop verifica anche che lo scambio lasci il posizionamento dei tasti al sistema di proiezione 3D.

Nell’album sono stati verificati i 24 passaggi dalla tavola al capitolo e ritorno, le 48 immagini di confronto, le 18 coppie tra studi e dettagli e i 60 collegamenti ai file. Lo ZIP contiene 66 file. La decodifica del film ha restituito tutte le 3.600 immagini, i 24 capitoli e i 24 sottotitoli.

### Fluidità della versione conclusiva

Due prove consecutive nello stesso Chrome senza finestra, su WebGPU High a 1366 × 768, scala 1, velocità normale e seme 7. La seconda ripete lo stesso ordine di pesca. La misura del tavolo pieno copre 3,4 secondi di riposo con 14 carte durante lo scambio.

| Fase | Prima prova | Seconda prova |
| --- | ---: | ---: |
| 14 scelte, fotogrammi al secondo in media | 67 | 79 |
| 14 carte in sede, fotogrammi al secondo in media | 64 | 70 |
| Fotogrammi oltre 100 ms durante le scelte | 6 | 0 |
| Fotogramma più lento durante le scelte | 263,6 ms | 70,3 ms |

Al primo passaggio si vedono ancora scatti durante la pesca, la rivelazione e il piazzamento. Il carico della macchina e gli effetti presenti nella partita incidono sui tempi. Questi dati riguardano il motore in esecuzione locale. Il video è stato renderizzato a passo fisso.

<details>
<summary>Appunti originali della pausa, superati dalla versione finale</summary>

**Pausa richiesta dopo la rifinitura del cartiglio e dei basamenti. La prossima lavorazione è la pulsantiera anteriore, poi il tabellone.** La seconda passata sul tavolo e sulla sala è nel progetto, ancora da finalizzare. Le modifiche sono nella cartella di lavoro su `main` (HEAD `6f436d0` al momento della pausa). Ci sono altri lavori in corso, anche in `Backboard.ts`. Verificare le differenze prima di modificare file condivisi.

## Da dove ripartire

1. Riprendere la visuale reale di scelta, con i comandi e il tabellone montati. La vecchia cattura `.cache/atelier/guideDesk/score.png` serve per la composizione. Acquisirne una aggiornata. Leggere `src/ui/instruments/KeyDeck.ts`, `DeckLight.ts`, `Backboard.ts` e `finishes.ts`. Lavorare su spessori, incassi, cerniere, attacchi, riflessi e feedback di pressione. Conservare tipografia, contrasto, movimenti, accessibilità, zone cliccabili e allineamento al piano. Verificare in partita prima di estendere il lavoro.
2. Confrontare con le riprese attuali, soprattutto durante pesca, pressione, scambio e duello. Conservare lo stile di precisione meccanica, il cemento a vista e i due colori dei giocatori. Generare nuovi studi mirati con ImageGen se servono. Mantenere in 3D i meccanismi visibili.
3. Controllare il costo della maggiore complessità. Il profilo intermedio WebGPU High a 1366 × 768 in `.cache/atelier/stat5` misura 130 chiamate e 214.866 triangoli in vista di riposo. Verificare anche la partita a velocità normale, i picchi all'ingresso delle carte e la compilazione dei materiali. Confrontare i risultati a parità di macchina e preset.
4. Rifare la verifica completa dopo le ultime modifiche. Usare `npm run typecheck`, `npm run audit`, `npm run validate:roster`, `node scripts/test-light.mjs`, la build locale e `scripts/test-table.cjs --guide` su High, Ultra e telefono WebGL nelle due rotazioni. Ricontrollare il cartiglio con i semi 7 e 351.
5. Concludere la galleria prima/dopo e il filmato di questa seconda passata. Conservare separatamente la prima edizione di Caveau 07. Restano da rivedere la ripresa 9 del cartiglio in orizzontale e verticale, la cattura precedente nella stessa posa e le venti viste definitive. Preparare il film in presa diretta dal motore a tempo controllato, 50 secondi, 3.000 fotogrammi a 1080p60, con i 20 capitoli e il mix sincronizzato. Verificare riproduzione, audio, confronti e archivio offline. Aggiornare le note d'arte con le immagini definitive.

## Stato già integrato

- Ghiera e quadrante, diaframma a otto lamelle, ottica a più profondità, sedi rosse e blu con intarsi sotto vetro, illuminazione e serraggi. Contatori meccanici dei posti liberi, fascia segnapunti e lancette sul retro.
- Targa reversibile con vano realmente aperto, perni, viti contrapposte, pattini e cartiglio leggibile. La camera compensa i tagli nelle riprese ravvicinate e il supporto si inclina nei passaggi bassi.
- Porta con sei chiavistelli mobili, archivio di 640 cassetti con un esemplare apribile, pareti laterali, illuminazione a pavimento, vestibolo e montacarichi, proiettore orientabile, soffitto e sei basamenti numerati.
- Dal menu si entra in **Esplora il caveau**. Ci sono 20 viste, rotazione completa nella vista 2, indice con I, comandi nascondibili con H, **Aziona** e **Visita guidata** con G. Il movimento ridotto ha una dimostrazione statica. La visita usa registrazioni locali tramite `VaultFoley.ts`.
- I [15 studi e il materiale ImageGen](references/atelier-imagegen.json) sono corredati dai prompt. I file 08–22 sono in `docs/art-pack/references`. La texture effettivamente usata è `public/assets/textures/table/tempered_steel.webp`.

## Ultime verifiche e copie locali

La build di controllo è in `.cache/atelier/dist`. Il controllo geometrico `control6` ha verificato la correzione degli smussi su cartiglio e lampada. Non risultano anomalie sui solidi del tavolo e della sala. Tre gruppi di effetti visivi esterni al tavolo sono esclusi da questo giudizio. Il campionamento delle camere ha coperto 473.850 pose. Nel secondo giro di 14 scelte a 1320 × 900 con seme 351, `survey7` ha misurato 2.474 fotogrammi utili, zero tagli e un margine minimo di 12 pixel fra carta e cornice.

Le riprese dei basamenti sono in `.cache/atelier/pier2`, quelle della targa in `latch3`. I confronti provvisori sono in `beforeBook` e `book1`. I file in `.cache` sono locali, esclusi da Git. In `.cache/atelier` restano gli strumenti di prova, `stage.cjs` per le riprese, `parts.mjs` per i 53 eventi audio, `sonata.cjs` per il mix e `continuazione.json` per i percorsi e i comandi. I vecchi modelli di montaggio e confezionamento vanno adattati alla durata, ai tagli e al nome della nuova edizione. Il film e il pacchetto della seconda edizione sono ancora da produrre.

</details>
