# VERSUS // ARCHIVE — Bibbia di Design, Architettura Tecnica & Piano Operativo

> **Nota per Claude Opus 5.5**: Questo documento definisce le fondamenta tecniche, il perimetro estetico e il piano a fasi del progetto. All'interno di questa cornice hai **ampia libertà creativa**: sentiti libero di proporre e implementare dettagli memorabili, twist di gameplay divertenti, finezze registiche di camera, trovate visive in-engine e chicche da appassionati che rendano il gioco irresistibile da giocare in due. L'obiettivo supremo è il **divertimento puro** unito a una presentazione 3D di altissimo livello.

---

## 0. REGOLE FERREE DI ESECUZIONE (ANTI-LOOP & EFFICIENZA)

Rispetta queste regole per tutta la durata dello sviluppo:
1. **Sviluppo a Fasi Rigide**: Lavora rigorosamente una fase alla volta (`Fase 1` → `Fase 5`). Non anticipare feature di fasi successive.
2. **Niente Micro-Test Compulsivi**: NON lanciare build, server o test dopo ogni singola modifica. Scrivi in modo pulito e organico tutti i moduli della fase corrente prima di verificare.
3. **Un Solo Gate di Verifica per Fase**: Esegui la verifica (typecheck, build e controllo mirato) **esclusivamente al termine di ogni fase**. Se emergono errori, risolvili in massimo 2 iterazioni mirate e prosegui.
4. **Asset Esterni Localizzati (Zero Hotlink a Runtime)**:
   - **Immagini Personaggi**: reperite da internet tramite **Firecrawl** e salvate localmente in `public/assets/portraits/`.
   - **Effetti Sonori (SFX)**: reperiti da internet tramite **Firecrawl** (fonti royalty-free/CC0) e salvati localmente in `public/assets/sfx/`.
   - **Niente Audio Procedurale**: NON usare sintetizzatori Web Audio API per generare suoni finti. Usa audio reale scaricato e riprodotto tramite Web Audio API (`AudioBufferSourceNode` con pitch/gain variation) o `<audio>`/Howler-style manager.
   - **Solo SFX, Zero Musiche**: NON scaricare né inserire colonne sonore, loop musicali o canzoni (verranno aggiunte in seguito dal creatore). Prevedi solo un volume master SFX e un pulsante Mute.
5. **Tutto il Resto è In-Engine**: Tavolo, teche/lastre 3D, shader, illuminazione dinamica, particelle, distorsioni, tagli spaziali, crepe, fumo, scintille e UI sono interamente costruiti in Three.js / WebGPU / CSS. Unica eccezione: le **mappe PBR locali del tavolo** fornite dal creatore (Master Pack CAVEAU 07, `public/assets/textures/table/`), sempre zero hotlink.
6. **Codice Pulito e Modulare**: Mantieni responsabilità ben separate (engine, dati, vfx, audio, stato di gioco, UI).

---

## 1. IDENTITÀ DEL GIOCO, GAMEPLAY LOOP & SPAZIO CREATIVO

**Titolo**: **VERSUS // ARCHIVE** (Draft Comparativo Multiversale 3D)
**Modalità**:
- **2 Giocatori Locale a Turni** (modalità principale): entrambi i giocatori guardano lo stesso schermo, condividono la plancia 3D, vedono le stesse estrazioni e vivono insieme le animazioni e i colpi di scena.
- **1P vs CPU** (modalità secondaria): utile per giocare da soli o testare rapidamente una partita completa.

### Le 7 Categorie di Squadra
Ogni giocatore riempie **7 slot** sul proprio lato del tavolo, uno per ciascuna categoria:
1. **POTENZA (`PWR`)** — Forza fisica, output distruttivo, impatto bruto.
2. **VELOCITÀ (`SPD`)** — Velocità di movimento, blitz, riflessi, iniziativa.
3. **HAX / ABILITÀ (`HAX`)** — Poteri concettuali, manipolazione realtà/tempo, tecniche rotte.
4. **RESISTENZA (`DUR`)** — Tanking, rigenerazione, stamina, immortalità/sopravvivenza.
5. **INTELLIGENZA (`BIQ`)** — Battle IQ, strategia, tattica, genio puro, manipolazione.
6. **MAESTRIA (`SKL`)** — Tecnica marziale, controllo armi, precisione assoluta.
7. **CAPITANO (`CAP`)** — Aura, leadership, carisma e fattore clutch. Oltre allo scontro diretto, il Capitano potenzia la squadra (es. `+5` alla categoria più forte del proprio team o aura passiva) e decide l'eventuale **Sudden Death** in caso di parità finale.

### Flusso di una Partita
1. **Draft a Turni (14 estrazioni alternate, 7 a testa)**:
   - Il sistema genera un pool bilanciato ma imprevedibile (garantendo tensione: un mix di Common/Cult, Rare, Epic e almeno 2-3 potenziali drop Mythic/OP a partita).
   - Al turno del giocatore attivo, il **Piedistallo Centrale** si attiva, la sala reagisce con le luci e il personaggio appare con la sua **micro-animazione d'entrata tematizzata** (o con la sua **cinematica OP** se Mythic).
   - Il giocatore sceglie **immediatamente** in quale slot libero posizionare la lastra. La lastra spicca un breve volo parabolico 3D e si incastra fisicamente nello slot con impatto e SFX dedicati.
2. **Strumenti Tattici (Libertà Creativa Incoraggiata)**:
   - **REROLL (`×1` a testa)**: Scarta il personaggio appena estratto (il piedistallo se la riprende: va in pezzi davanti all'obiettivo e l'iride la beve) e ne estrae un altro.
   - **FINAL SWAP (`×1` a testa)**: Terminato il draft, prima dello scontro, ciascun giocatore ha una finestra tattica in cui può scambiare la posizione di **2 personaggi** già piazzati nel proprio team (o passare). Le due lastre si intrecciano in una doppia elica davanti all'obiettivo e ognuna si versa nella sede dell'altra.
   - **Sinergie d'Archivio**: Piazzare 2 o più personaggi con tag condivisi (es. stessa serie, `Villain`, `Speedster`, `Godslayer`, `Mecha`, `Shonen`, `RPG-Hero`, `Cosmic`, `Anti-Hero`, `Meme-Legend`) accende **filamenti luminosi fisici in 3D** che collegano le rispettive lastre sul tavolo, conferendo bonus numerici trasparenti. Sul tavolo il colore del legame è quello dell'archivio (`archiveTone` in `SynergyEngine.ts`: stessa tinta, saturazione più bassa, un quarto di luce d'ottone; anima bianca calda): una lampada colorata, mai un tubo al neon. Il colore pieno resta al chip dell'HUD.
   - **Spazio Creativo Extra**: Sentiti libero di aggiungere 1 o 2 piccole meccaniche opzionali che aumentino il divertimento e la rigiocabilità (es. un *Modificatore di Match* casuale all'inizio partita tipo "Sudden Overdrive", "Cult Chaos" o "Standard", oppure un badge *MVP / Clutchest Pick* a fine match), purché il core loop resti immediato, leggibile in 3 secondi e mai macchinoso.
3. **Showdown 3D (Scontro Categoria per Categoria)**:
   - La camera scende in inquadratura bassa e cinematografica.
   - Dalla categoria 1 alla 7, le due lastre rivali si sollevano dai rispettivi slot e si fronteggiano al centro sotto i riflettori.
   - Le statistiche (base + bonus Sinergia/Capitano) salgono con animazione scattosa e SFX meccanici.
   - La lastra vincitrice **carica e colpisce fisicamente** quella perdente (scintille, rimbalzo, inclinazione, micro-crepa emissiva temporanea sul vetro, punto illuminato sul segnapunti diegetico del tavolo).
   - Vince chi conquista più categorie (al meglio delle 7). In caso di pareggio punti, **Sudden Death** tra i due Capitani (confronto `OVERALL` + aura finale).

---

## 2. DIREZIONE ARTISTICA & ESTETICA: "ARCHIVIO CINETICO"

**Divieto assoluto di estetica banale "AI cyberpunk viola/ciano", neon gratuiti o glassmorphism generico.**

### Concept Visivo
Immagina un **caveau collezionistico brutalista** ispirato all'architettura di Tadao Ando, al design industriale di Dieter Rams e alla grafica editoriale svizzera/giapponese. Un luogo solenne, tattile e pesante, che però **esplode di energia cinetica e colore** ogni volta che un personaggio viene evocato.

### L'Ambiente 3D (The Monolith Table)
- **La Plancia** (*Master Pack CAVEAU 07*, `docs/art-pack/`): una consolle scultorea "Industrial Precision Vault" con scocca in **gunmetal spazzolato** (`#2B3036`, MAT_01), deck in **composito crema opaco** (`#D8D2C5`, MAT_02), alloggiamenti in **vetro fumé con circuiti emissivi** (vermiglio P1 / cobalto P2, MAT_04/05), quadrante centrale in **acciaio tornito** (MAT_06), targa in **ottone inciso** (MAT_03), fascia frontale con **grip zigrinati e barra LED a 32 segmenti** (MAT_07), retro lastre in **cartoncino antracite e foil oro** (MAT_08), binari/incisioni in **ottone spazzolato** (`#A68B5B`). Le mappe PBR del pack vivono in `public/assets/textures/table/` (generate da `scripts/build-table-textures.mjs`, caricate da `src/engine/tableTextures.ts`); il materiale e i suoi parametri sono in `src/engine/materials.ts`.
- **Scocca spazzolata** (`gunmetalMaterial`): i colpi della spazzolatura sono un rilievo procedurale a sé (`brushStrokes`: tre ottave lunghe e sottilissime lungo la u di `planarUV`, ognuna disegnata solo finché copre qualche pixel); della mappa del pack restano un filo delle sue onde e i graffi profondi (a piena forza le sue onde leggevano ardesia bagnata). Ciò che il pixel non risolve passa al BRDF: anisotropia attraverso i colpi, data nel mondo e non dalle tangenti, su ogni computer (anche WebGL2; il telefono resta isotropo). Solo sulle mesh con tangenti proprie (`TangentAnisotropicMaterial`): con il telaio ricavato dalle uv, che three scala ma non normalizza, il lobo anisotropo perde la caduta e una lampada diventa una barra bianca (era il bagliore sugli anelli del piedistallo). Il colore del pack è a mezzo contrasto e con il croma ridotto: `#2B3036` è un campione, come riflettanza di un metallo in luce lineare il suo blu raddoppierebbe (jeans). Le mappe non si possono rigenerare più fitte senza il pack originale: il dettaglio fine lo fa lo shader.
- **Layout Fisico**:
  - 7 alloggiamenti incassati sul lato sinistro (**P1 — Vermiglio Tipografico `#E83828`**).
  - 7 alloggiamenti incassati sul lato destro (**P2 — Cobalto Elettrico `#1D5BFF`**).
  - **Piedistallo Centrale di Estrazione**: piattaforma rialzata con anello meccanico rotante in metallo fresato che si illumina in base alla rarità e al colore del personaggio in arrivo.
- **Sedi e piedistallo meccanici** (`src/engine/tableParts.ts`, tagliati con l'officina degli strumenti `machining.ts` e rifiniti con `finishes.ts`):
  - **Sede**: collare d'ottone tornito che sporge dal deck (una mesh per sede: scatta sotto il puntatore), anello di luce attorno alla bocca (lo stato della sede, e il filo di luce che incornicia la lastra agganciata), gola sabbiata che scende al vetro, quattro ganasce d'angolo che salgono dal fondo una dopo l'altra quando la lastra è atterrata. Anelli e ganasce di tutte le 14 sedi sono due mesh sole: ogni vertice sa la sua sede (attributo `slot`) e lo shader legge luce e corsa da un array. `SlotAnchor.dock()` le chiude, `release()` le apre (lo fanno `landingFx` e `liftOffFx`).
  - **Sedi spente a riposo** (`CIRCUIT`, `LEGEND` in `SceneManager.ts`): una sede vuota è vetro fumé scuro, i circuiti un riflesso sotto il vetro, la cifra e la categoria una serigrafia avorio che prende la luce della sala come il deck. Si accende solo quando serve: libera e di chi piazza (respira), sotto il puntatore, scelta per lo scambio, vinta nello scontro; la legenda allora si illumina dal vetro nel colore del lato, alone compreso. Le quattordici sedi non devono mai essere la cosa più luminosa del tavolo: le lastre lo sono. La legenda è una texture a maschere (r cifre, g alone, b filetti) che il materiale inchiostra.
  - **Stadio del piedistallo** (`DialStage`): il quadrante sta su un pistone. Sale sotto la lastra che aspetta di essere piazzata (`pedestal.present`), dà il colpo quando parte (`pedestal.launch`) e ricade sul fermo; la camicia che ne esce è illuminata dal colore del canale, e tre emettitori torniti tengono la lastra in aria.
  - **Onda e puntatore** (`TABLE_WAVE`, `TABLE_POINTER` in `materials.ts`; `SceneManager.wave`, `pointAt`): un anello di luce corre nel tavolo da dove atterra una lastra (o da dove si bussa sul piano), i circuiti sotto il vetro si accendono al suo passaggio e sotto il puntatore. Le piste del vetro stanno *sotto* la lastra di vetro (parallasse), non sopra.
  - **Lancio dal piedistallo**: ogni natura di personaggio vola a modo suo (`flyCard`, `docs/VOLI.md`). Dove le lastre non possono andare in pezzi (WebGL2, movimento ridotto) resta `flyToSlot` con `windup`, `flip`, `catch`: la lastra si raccoglie, fa un giro sul suo asse lungo mostrando il retro, i magneti della sede la fermano una spanna sopra e la tirano giù. I ritorni dallo scontro usano il volo semplice.
  - Un clic a vuoto sul piano è un colpo di nocche (onda, le lastre vicine sobbalzano); sul piedistallo fa girare gli anelli.
- **Incisioni e usura del piano**:
  - **Segni** (`src/engine/tableGraphics.ts`, `tableMarks`): una sola mappa su tutto il piano, disegnata all'avvio e letta da scocca e deck alla loro posizione nel mondo. Tre canali, tre mestieri: R solchi fresati (anelli della ghiera, giunti fra le piastre), G incisione laser sul gunmetal e serigrafia grafite sul crema (gradi, righelli, crocini, legende), B smalto (colore del posto sul suo lato, ottone al centro). Tutto ciò che è scritto misura o nomina qualcosa che c'è davvero. Per aggiungere un segno si disegna in unità di mondo con `Pen`; niente testo sotto 0,055 unità.
  - **Usura** (`tableWear`): una piastrella di ciò che l'uso lascia (R unto e impronte, G graffi, B polvere), letta nella ruvidità di gunmetal, crema, ottone e nella lacca del vetro delle sedi.
  - **Viti azzurrate** (`blued` in `finishes.ts`) su deck, scocca, targa e anello di fondazione del piedistallo; **maniglie** zigrinate sui fianchi (`src/engine/tableWorks.ts`).
  - **Niente volumi nuovi sul piano**: piastre d'angolo, dissipatori e un movimento a ingranaggi dietro il piedistallo sono stati provati e tolti (dalla camera di gioco sembravano pezzi appoggiati a caso). Il piano si arricchisce con incisioni e finiture, non con oggetti.
- **Elementi Diegetici sul Tavolo**:
  - Indicatori luminosi fisici di punteggio (7 moduli LED caldi per lato incastonati nel bordo frontale del tavolo).
  - Barra di stato turno integrata nella cornice del tavolo (vira verso Vermiglio o Cobalto).
  - Sfondo architettonico: pilastri brutalisti in penombra, fessure di luce radente e leggera foschia atmosferica che reagisce ai flash delle animazioni OP.
    - **La fessura** dietro il duello è un taglio nel cemento tra due risvolti d'acciaio brunito che sporgono dal muro: accesa solo in basso (la luce muore all'altezza del Tabellone), sopra è una gola scura, morbida ai bordi. Niente laccatura né albedo sul taglio: un filo chiaro alto 22 unità tagliava in due ogni inquadratura dello scontro.
    - **Pavimento** (`floorMaterial`): cemento sigillato scuro, abbastanza chiaro da prendere le pozze delle luci laterali. Tre luci dipinte, niente lampade in più: la luce ambiente cala sotto il tavolo e ai piedi di plinto, dadi e pilastri (`aoNode` analitico: rettangoli e distanze note, `PLINTH` in `layout.ts`); il cove del piede del plinto spande sul pavimento (`TABLE_LIGHT.foot`, cala con la sala); la fascia frontale si specchia nel pavimento (raggio riflesso tracciato fino al piano della fascia, fresnel di Schlick, bordi più morbidi quanto più il raggio viaggia).
    - **Nebbia ad altezza** (`floorMist` in `SceneManager`, come `scene.fogNode`): la foschia della sala (la `FogExp2`, di cui `hazePulse` anima ancora colore e densità: il nodo le legge per riferimento) più uno strato d'aria ferma sul pavimento che si dirada con l'altezza (`FLOOR_MIST`, profondità ottica in forma chiusa). Il pavimento lontano e i piedi dei muri affondano nel buio, il tavolo e l'aria sopra restano limpidi. I materiali con `fog: false` (atmosfera, cinematiche) e la luce nell'aria di `Shafts` non la vedono.
  - *Libertà creativa*: puoi aggiungere dettagli architettonici coerenti (es. incavi numerati 01–07, micro-luci di stato sotto ogni slot, leggera levitazione magnetica delle lastre attive).

### Le Lastre Personaggio (3D Graded Monolith Slabs)
Ogni personaggio è una **lastra collezionistica spessa e fisica** (stile teca PSA/BGS in metallo e acrilico), mai un semplice rettangolo piatto:
- **Struttura**: Cornice smussata 3D con placca superiore incisa (nome, serie, badge rarità), fondo scuro, ritratto ad alta nitidezza incassato e strato frontale di vetro fisico.
- **Vetro** (`SlabFactory`, `setSlabGlass`): una lastra di vetro da museo spessa 1 cm con un bordo lucidato largo e basso (`GLASS_EDGE` in `slabParts.ts`). Tutto ciò che mostra è luce che riceve: lo studio riflesso dalle facce, con il Fresnel di un trattamento antiriflesso (1,3 % di fronte, tutto di taglio, un velo di film sottile violetto-verde), i riflessi delle lampade, polvere e graffi illuminati come ogni superficie, le ditate che allargano il lobo. Niente bande dipinte. Si disegna premoltiplicato (ONE, ONE_MINUS_SRC_ALPHA): sulle facce (alpha 0) il riflesso si somma a ciò che c'è dietro; sul bordo prende il suo posto ciò che il vetro lascia passare. Con `'refract'` (WebGPU sotto TRAA) è il fotogramma dietro, letto dove il raggio va una volta piegato, un indice per canale (dispersione) e verde quanto è lungo il cammino nel vetro: una sola copia del fotogramma per render per tutte le lastre (`viewportSharedTexture`, alla prima lastra disegnata; gli altri canali leggono la stessa copia). Con `'lite'` (WebGL2, MSAA, telefono) il bordo assorbe soltanto. La spazzata (`sweep`) è l'unica luce disegnata: una striscia luminosa passata sul vetro. Restano `crackHole` (il cratere taglia vetro e riflesso) e `renderOrder` 5.
- **Metalli e pietre ricevono luce, non la fingono**: cornici, ornamenti, viti e pietre specchiano lo studio di `studio.ts` (`studioEnv`, un `envNode` che three moltiplica per `scene.environmentIntensity`, così cala con la sala come il resto). L'emissive resta a ciò che emette davvero: le venature kintsugi, il filo di luce del bordo, la guida di luce della teca; la fiammata di un `pulse` è emissione solo sopra il riposo (`surge`). Le pietre: la tavola specchia lo studio, il resto è lo studio visto attraverso la pietra (entra da una faccetta, torna indietro sul padiglione, un indice per canale: il fuoco).
- **Trattamento per Rarità**:
  - `common` (Cult/Standard): Alluminio anodizzato satinato opaco, incisioni pulite.
  - `rare`: Bronzo scuro spazzolato con bordo luminoso sottile.
  - `epic`: Acciaio brunito con riflesso dicroico/iridescente animato via shader.
  - `mythic` (OP): Ossidiana nera lucida con **venature Kintsugi dorate (`#E6B84C`) emissive** pulsanti e particelle ambientali leggere.

### Illuminazione Dinamica & WebGPU
- Usa `three/webgpu` (`WebGPURenderer` con `await renderer.init()`) e fallback trasparente a WebGL2 se il browser non espone `navigator.gpu`.
- **Rig Luci**:
  - **Key Spotlight Centrale**: faretto motorizzato sopra il Piedistallo Centrale. Cambia dinamicamente colore, intensità e apertura in sincronia con il personaggio estratto.
  - **Luce nell'aria** (`src/engine/Shafts.ts`, solo con TRAA; `?shafts=0` la spegne, `?view=shafts` la isola): il fascio del faretto è marciato lungo la linea di vista e interroga la sua mappa d'ombra a ogni passo (una lastra in volo ci taglia dentro la propria ombra); la luce che entra dalla fessura del muro è un foglio analitico che si allarga nella sala. Metà risoluzione, 18+12 passi, dithering diverso a ogni frame che TRAA media; si risale scegliendo i vicini alla stessa distanza. La polvere si dirada verso il piano, così nei duelli il fascio non ingrigisce il tabellone. Con MSAA restano il cono e i fogli di luce come mesh (`SceneManager.setVolumetric`).
  - **Luci Laterali P1 / P2**: luci direzionali/spot con ombre reali morbide proiettate dalle lastre sul basalto. Penombra ferma: una pozza su ogni deck che cala verso i capi del tavolo e il pavimento.
  - **Rapporto key/fill**: la sala è al buio. Emisfero (0,12, cielo freddo contro gli apparecchi caldi) e luce frontale (0,1) sollevano appena ciò che le lampade non vedono e scendono entrambi con `setAmbience`; la luce vera viene dagli apparecchi (faretto, luci laterali, cove, fessura). Per schiarire una zona non si rialza il riempimento: si dà luce a una sorgente motivata, dipinta nel materiale se non deve fare ombra (`frontFill`, `TABLE_LIGHT.foot`).
  - **Ombre** (`src/engine/shadows.ts`, su computer con WebGPU; `?shadows=pcf` torna al filtro di three, che resta su telefono e WebGL2): penombra vera (PCSS) per il faretto e le due luci laterali. Ogni pixel cerca prima cosa gli copre la lampada e filtra la mappa su una larghezza che dipende da quanto è lontano: ombra netta dove la lastra tocca il piano, sempre più larga quanto più è sollevata. Il dithering gira a ogni frame solo con TRAA (`turnShadowDither`), che lo media.
  - **Lampo d'impatto** (`ImpactLight`, `SceneManager.impact`): negli scontri una luce con ombre si accende dietro il punto di contatto, così le lastre stagliano la loro ombra sul piano verso la camera. Tiene mentre il lampo a tutto schermo si spegne, poi cala. Sempre in scena a intensità 0; spenta non cerca ombre e non ridisegna la mappa.
  - **Luce di rimbalzo** (`src/engine/Bounce.ts`, su computer con WebGPU; `?bounce=0` la spegne): ciò che brilla sul tavolo dà il suo colore a ciò che ha intorno. Ogni sorgente è un rettangolo noto alla scena, quindi la luce è una formula calcolata a ogni pixel: niente raggi, niente rumore, e resta anche quando la sorgente esce dall'inquadratura. Sorgenti: fino a 7 lastre alzate (davanti i colori del ritratto, in un atlante di pochi texel; da bordi e retro il colore del personaggio, che in volo corre sul deck e si chiude sotto la lastra quando atterra), le sedi accese del Tabellone, i contatori del duello, i due deck crema verso l'alto. Entra nei materiali come una sola luce della scena (diffuso in `irradiance`, riflesso in `radiance`), così colore, ruvidità e occlusione valgono da sé; i materiali trasparenti la saltano. Non proietta ombre. Un nuovo pannello si aggiunge con `SceneManager.bounce.register`. Gli uniform vanno in `renderGroup`: three non rimanda quelli degli oggetti fermi.
  - **Numero di luci costante**: gli shader illuminati dipendono da quante luci ci sono in scena; una luce accesa dopo l'avvio li ricompila tutti (46 pipeline, 7 s di blocco sul titolo). Chi ne vuole una la prende in prestito da `SceneManager.lensLights` (sempre in scena, a intensità 0) o dal pool VFX. Per lo stesso motivo l'avvio compila anche ciò che la scena tiene nascosto (`unveil` in `ShaderGate.ts`).
  - **Un grafo per tipo d'effetto** (`shared` in `src/vfx/shared.ts`): three (r187) riconosce un programma dall'identità dei nodi di cui è fatto. Due onde d'urto costruite dalle stesse righe sono per lui due programmi: il secondo si rimonta sulla CPU, fuori dal fotogramma, e compare a colpo finito (misurato: gli archi di un volo si vedevano 1–2 s dopo). Perciò il grafo di ogni tipo si costruisce una volta sola; ogni effetto ha il suo materiale, che porta soltanto i valori (`{ value }`, si animano come sempre), e un campione di ogni tipo si disegna all'avvio e si tiene per tutta la sessione (`VFXManager.stageKit`). Così un effetto si vede nel fotogramma in cui lo si chiede. Vale per tutto il kit (`meshFx.ts`, `glowMaterial`, i volumi) e per i materiali dei voli; un effetto nuovo, creato al momento, si scrive allo stesso modo e con il suo campione. Le entrate e le cinematiche si preparano in anticipo e possono avere materiali propri.
  - **Particelle su GPU** (`src/vfx/sim/`, su computer con WebGPU; `?particles=simple` torna ai pool sulla CPU di `particles.ts`, che restano su telefono e WebGL2): le coreografie chiedono sempre e solo un `fx.burst`; chi lo esegue cambia. Ogni particella è un corpo che la GPU muove a ogni frame in una memoria che non torna mai alla CPU (12288 additive, 4096 opache, 4096 frammenti solidi, 2048 di vetro); a tavolo fermo non gira nessuno shader. Il volo libero segue la stessa formula dei pool, così i tempi delle cinematiche valgono per entrambi. In più: scintille, braci e schegge rimbalzano su tavolo, piedistallo e lastre (scatole lette dalla scena, con la loro velocità); fumo, braci e piume seguono l'aria, che le lastre in volo trascinano; `fx.gust` è un colpo (ogni `shockwave` larga sul piano lo dà da sé) e `fx.well` un risucchio che dura.
    - **Frammenti solidi**: prismi scheggiati con facce vere, illuminati e con ombra, che rotolano, si appiattiscono e restano a terra (`linger`). `solid: 'stone' | 'glass' | 'metal' | 'print'`; uno `shard` opaco è pietra da sé, `solid: false` lo lascia sprite (carta, petali). `crowd` dice quanti ne lancia la GPU per ognuno chiesto (3). Il vetro ha la sua riserva, disegnata in trasparenza dopo i solidi: chiaro di fronte, luminoso di taglio, ombra a metà (retinarlo e lasciarlo mediare a TRAA non funziona: la puntinatura resta).
    - **`crumble`** (`src/vfx/crumble.ts`): una lastra va in pezzi nei colori del punto del ritratto da cui vengono (`src/engine/portraitGrid.ts`, la stessa lettura della luce di rimbalzo). Lo usa il REROLL dove non ci sono i doppi.
  - **Volumi** (`src/vfx/volume/`, su computer; il telefono tiene gli sprite di prima): fuoco, fumo e nebbia che hanno un dentro. Ogni volume è una scatola unitaria (scalata dalla sua mesh) in cui ogni pixel cammina lungo il raggio a passi fissi, partendo da una frazione diversa del passo (dithering che gira solo con TRAA, come le ombre: `turnVolumeDither`), e somma la luce con Beer–Lambert; esce premoltiplicato, così un volume insieme illumina e scurisce ciò che ha dietro. Il campo si spegne prima delle facce della scatola: la scatola non si vede mai.
    - **Rumore**: uno solo, 64³ RGBA ripetibile (`noise.ts`: R ondate di Perlin scavate da Worley, G dettaglio, B Worley, A secondo Perlin), cotto all'avvio in un worker (`noise.worker.ts`, ~0,5 s) e letto da tutti con `noiseAt`. `volumeNoiseReady()` dice quando c'è: il FX LAB in passo fisso lo aspetta, senza le prime inquadrature non avrebbero fuoco.
    - **Il campione** (`marchMaterial`, `Sample`): `sigma` è l'estinzione per unità di mondo, `light` la luce diffusa verso l'occhio (il fumo), `emit` quella che il gas dà da sé (il fuoco: brilla senza coprire, solo la fuliggine scurisce).
    - **La lastra dentro**: `VolumeHandle.occludeWith(slab.body, W/2, H/2, slab.group)` ferma il raggio sul rettangolo della lastra: il volume davanti la vela, quello dietro è nascosto da lei (i volumi non scrivono profondità).
    - **Preset** (`index.ts`): `fireVolume` (colonna di gas che sale torcendosi e si strappa in lingue: bianca alla radice, colore del personaggio, fuliggine in punta; cava al centro per leccare la lastra), `smokeVolume` (nuvola a cavolfiore illuminata dall'alto e in ombra sotto di sé, che si gonfia, rotola e si sfilaccia con `thin`), `mistVolume` (guscio di nebbia a vortice con il bordo acceso e il nucleo nero: il dominio di `domain-void`). Li usano `flame`, `stealth`, `shadow` e `domain-void`; si accordano con i loro uniform (`amp`, `fuel`, `grow`, `thin`, …) sulla timeline.
    - **Foschia di calore** (`heatHaze`): un piano che piega ciò che ha dietro leggendo il frame (`viewportSharedTexture`). Solo WebGPU con TRAA su computer (`enableHeatHaze`); altrove restituisce `null` e il fuoco tiene il suo tremolio cromatico.
    - **Regole**: sono draw in blending (niente velocità, TemporalAA tiene il moto di ciò che sta dietro; dichiarano `renews` perché cambiano da fermi); nessuna luce nuova; i pochi programmi sono compilati all'avvio (`warmVolumes` in `VFXManager.stageWarmEffects`). Costano per pixel coperto: passi modesti (22–26), scatole strette attorno a ciò che contengono.
  - **Scritte e stemmi nella stanza** (`src/vfx/plate.ts`): le scritte nette dei kit (`word()`, `sprite()` in blending alpha) e il lettering di `halftone` sono lastrine ritagliate con uno spessore vero: il materiale marcia nell'alfa della texture per trovare la parete, la illumina con la normale presa dal gradiente dell'alfa e tiene la faccia stampata un po' emissiva. Prendono le luci della scena. Uno sprite diventa lastrina quando è netto (`isCrisp`) o quando chiede `depth`; quelli morbidi (aloni, bagliori) restano luce. I cartelli rivolti alla camera la seguono con un ritardo (`BILLBOARD_FOLLOW`), così si vede che stanno in un punto della stanza; con movimento ridotto si girano subito. I timbri del sottotitolo delle cinematiche (`c.stamp`) sono tipografia dello schermo e restano DOM.
  - **Vita delle carte** (`src/vfx/cards/`, su WebGPU; `?gfxdiag=nodoubles` la spegne; tutto in **`docs/VOLI.md`**): *la natura del personaggio decide come si comporta la materia*. Quattro oggetti fissi, costruiti e compilati all'avvio:
    - **Il doppio** (`Double.ts`, `cuts.ts`): una lastra fatta di pezzi veri (fino a 640, una mesh, un draw) che prende il posto di quella vera quando deve scomporsi, con le stesse stampe, la stessa teca, le stesse luci. All'inizio e alla fine coincide con lei pezzo per pezzo. Lo usano i dodici voli (`flights/`, funzioni del solo tempo: `npm run test:cards` controlla che partano e arrivino esatti), i frantumi dello scontro, lo scambio, il reroll, la tabella a palette e i nastri.
    - **Le figure** (`Breakout.ts`, `vfx.figures`): chi è stampato spinge il vetro e si sporge dalla lastra, quanto il suo ritratto gli permette.
    - **Lo stormo** (`Flock.ts`, `formations.ts`, `vfx.flock`, solo computer): tutto l'archivio in volo, una carta per personaggio. Dietro il titolo, giù per il piedistallo a inizio partita, il mazzo fra una pescata e l'altra, il VS dello scontro, il ritratto del campione alla vittoria. Le stampe stanno in un foglio solo: **dopo aver cambiato roster o ritratti si rilancia `node scripts/flock-atlas.mjs`**.
    - **L'ottone delle cicatrici** (`brass.ts`): una lastra battuta porta le cuciture per il resto della partita.
  - **Peso delle lastre** (`src/engine/Physics.ts`, Rapier; `?physics=0` torna alle animazioni a tempo, che restano anche finché il motore non è caricato): una lastra ferma non è simulata; quando prende un colpo diventa un corpo rigido, batte sul tavolo e sui bordi del pozzetto, e i magneti della sede (molle smorzate) la riportano alla posa esatta di prima. Passo fisso di 1/240 s sul tempo della coreografia, così ralenti e hit-stop valgono anche per lei.
    - **Sobbalzi**: chi scrive una cinematica chiede sempre e solo `fx.jolt` (altezza, inclinazione, durata; `from` è il punto da cui arriva il colpo). `physics.hop` sale di quanto chiesto e atterra su uno spigolo; lo stesso vale per l'atterraggio nel draft.
    - **Scontro** (`Showdown.blow`, `shatter.ts`): il perdente va in frantumi nel modo di chi lo colpisce e i pezzi restano sospesi mentre si dice chi ha vinto; poi il tempo torna indietro e la lastra si richiude nella sede. Il vincitore riceve il contraccolpo e i magneti lo fermano alla posa che l'HUD tiene libera. Se la lastra non può rompersi, il vincitore la spinge nel punto di contatto, a un'altezza ogni volta diversa, e i magneti fermano anche lei. Il colpo che decide la partita e la morte improvvisa scagliano il perdente contro il Tabellone, che oscilla e manda un'onda di luce dal punto d'urto (`Backboard.hit`); lì va in pezzi, che piovono sul tavolo (senza doppi resta schiacciata un attimo, `physics.cling`, e scivola ai suoi piedi). Sul telefono, senza Tabellone, i magneti la tengono in scena.
    - **Chi la muove comanda**: se una lastra tenuta dalla fisica viene spostata da altri (un tween, una cinematica), la fisica la lascia. Prima di animarne una: `killSlabTweens` (la lascia dov'è) o `physics.seat` (la rimette in sede).
    - Il WASM (3 MB) è un file a sé, caricato in sottofondo dopo audio e materiali, e nulla lo aspetta; in dev Vite non deve pre-ottimizzarlo (`optimizeDeps.exclude`: ne farebbe due copie).
  - **Ritratti** (`src/engine/portraitImage.ts`): si decodificano una volta sola e fuori dal thread principale (`ImageBitmap`), così la copia sulla GPU costa 0,4 ms e non 6; poi alla pagina resta una copia a un quarto (`dropPixels`), che basta a chi legge proporzioni e colori. La misura vera resta in `userData.pixels` (`portraitPixels`): non contare sui lati dell'immagine. Chi ha bisogno dei pixel interi li prende dalla texture. Restano WebP: in KTX2 i file peserebbero da 1,3 a 6 volte tanto e servirebbero comunque entrambi (le immagini dell'interfaccia sono WebP); il guadagno sarebbe solo memoria video.
    - **I file** (`scripts/portraits/` li fa tutti; percorsi con `portraitUrl`/`portraitSrc` in `src/data/portraitPaths.ts`): 5:6, nel taglio canonico (volto al centro, il suo centro a 0,36 dell'altezza, alto ≈0,19; chi non ha un volto riconosciuto è inquadrato intero). Due modi (`bg` in `portraitFrames.json`): un'illustrazione con un vero fondo dipinto lo tiene (`bg: 1`, opaca, il taglio non esce mai dall'immagine, lo scontorno resta nell'alfa per le cinematiche); le altre sono scontornate e il taglio non passa mai un bordo duro (bordo dell'immagine o busto tagliato dritto): il ritaglio tocca il bordo della finestra, niente sfumature. `<id>.webp` 1040×1248 per la lastra su computer, `sd/` 640×768 per la lastra su telefono e le immagini grandi della pagina, `thumb/` 256×307 per tutte le altre `<img>`, `depth/` 520×624 il rilievo (R, G la normale, x a destra e y in su; B l'altezza: 0 il fondo, ≈0,22 sul contorno, 1 il punto più vicino). Mai `imagePath` in una `<img>`: è il file grande.
    - **La finestra della lastra** (`SlabFactory`, «Portrait Vault Window»): il personaggio sta in rilievo davanti a un fondo stampato più in basso nella teca. Ogni pixel marcia un raggio nel rilievo (parallax occlusion: 18 passi, 12 nel dettaglio ridotto, 6 su telefono, numero fisso e gradienti della stampa piatta, così al contorno non salta di mip) e legge colore e normale dove lo incontra. Il ritratto è un materiale illuminato: normali dalla mappa, faretto e luci laterali lo modellano, emissivo minimo (`PORTRAIT_EMIT`); un filo della luce della teca accende il contorno dove il rilievo gira. `portraitGlow` vale ancora 1 a riposo, meno spegne, più accende. Un ritratto a piena scena (`portraitFill`, da `bg`) copre tutta la finestra, con il rilievo anche sul suo fondo; altrimenti il fondo è per rarità (`BACKDROP`: carta grigia, bronzo, acciaio, ossidiana, tinti dai colori del personaggio), con luce, anelli, aura e lamina centrati sul volto (`face` di `portraitFrames.json`) e l'ombra del personaggio che vi cade dall'alto. Senza mappa il rilievo è piatto (`flatDepthTexture`). Il rilievo si carica, si scarta e si libera con il ritratto.
    - **Cinematiche tarate sui vecchi file** (`src/vfx/cutscene/legacy.ts`): i punti misurati sui vecchi ritratti 640×768 vanno dove `portraitFrames.json` dice (`m`: `nx = fx·sx + ox`). Il cut-in lo fa da sé (fuoco, zoom, `toWindow`, `geom`), i giganti si disegnano dal nuovo file visto nel vecchio taglio (`c.portrait.texture`, ritagliato in sottofondo da `EntranceDirector.load`), i punti sulla faccia della lastra passano da `portraitPoint`/`legacySlab`, le misure d'immagine da `legacyPoint`/`legacySpan`. Una cinematica nuova si misura sul file nuovo e lo dice: `cutscene(ctx, tl, { calibrated: 'canonical' })`.
  - **Luci Dinamiche VFX**: `PointLight` temporanei gestiti in pool per esplosioni, fendenti, fulmini e impatti durante lo Showdown.
  - **Riflessi PBR**: `PMREMGenerator` con `RoomEnvironment` procedurale per riflessi realistici su ottone, ossidiana e vetro. Lastre e strumenti specchiano anche lo studio (`studio.ts`), che segue la sala.
  - **Occlusione di contatto** (tier high, su computer con TRAA; `RendererManager.contactShadow`, `?ao=0` la spegne, `?view=contact` la mostra): GTAO a metà della scena sulla profondità della passata stessa (normali ricostruite, 8 campioni, raggio corto), poi una media 5×5 alla stessa misura che raccoglie solo i texel alla stessa distanza del centro (il disegno di rotazioni di GTAO si ripete ogni 5 texel: sparisce intero). Moltiplica il frame prima di TRAA; ciò che brilla (lampade, emissivi, riflessi, effetti additivi) è risparmiato per luminanza. Non gira nel tier low né sugli ultimi due gradini della scala (`gateContact`). In ULTRA c'è la pre-passata, che dà l'occlusione ai materiali stessi.
  - **Riflessi in ULTRA** (SSR): il riflesso prende il posto della quota di luce che la superficie specchia, non si somma (nei metalli quella quota è già il riflesso dell'environment: sommati, una lampada riflessa contava due volte). La quota è il fresnel di Schlick sulla normale (dal 4 % della pietra alla riflettanza del metallo) per la lucidità; un metallo tinge ciò che specchia; dove il raggio non trova nulla il frame resta com'è.
  - **Grade** (`src/engine/grade/`): la catena finisce in AgX (un colore acceso va verso il bianco lungo la sua tinta: vermiglio e oro non virano più all'arancio) e in una LUT 3D per momento della partita (`Grade`: `set` per il momento di base, `hold`/`release` per la cinematica mythic). Il look di base dà ad AgX la curva tonale ACES su cui la sala è illuminata e restituisce il croma in OKLab dentro il gamut (`looks.ts`); i momenti (titolo, draft, showdown, sudden death, mythic, vittoria) ci lavorano sopra. Le LUT si cuociono in un worker (`bake.worker.ts`); il passaggio tra due momenti è una dissolvenza sulla GPU. L'anello d'urto (`post.shock`) piega l'aria con i tre canali insieme, appena un filo di dispersione sulla cresta: la separazione piena faceva un arcobaleno da glitch sulla stampa del Tabellone.
  - **Antialiasing temporale e motion blur** (`src/engine/Temporal.ts`, su computer con WebGPU; telefono e WebGL2 restano in MSAA; `?aa=msaa|traa` per scegliere): il passo della scena disegna senza MSAA e scrive anche di quanto si è mosso sullo schermo ogni materiale solido (i draw in blending non scrivono: vetro, foschia, coni e particelle tengono il moto di ciò che sta dietro).
    - **Due misure**: l'**immagine** ha sempre i pixel dello schermo (`IMAGE_PIXELS`), la **scena** disegnata a ogni frame può essere più piccola (`SCENE_PIXELS`, `SCENE_PIXELS_ULTRA`). La scala di qualità muove solo la seconda (`SCENE_LADDER`): mai un'immagine stirata dal browser, i bordi tornerebbero a gradini. Niente supersampling: la storia dà già a ogni pixel più campioni.
    - **`TemporalAA`**: la camera si sposta di un sub-pixel a ogni frame, sopra il lens shift del rig; ogni pixel dello schermo pesa i nove campioni vicini secondo la loro distanza vera e li unisce alla propria storia, letta lungo il moto con un filtro Catmull-Rom. La storia tiene il colore ripiegato in 0..1 (un riflesso acceso non fa lampeggiare il pixel né il bloom), l'età del pixel, e media e varianza della luminosità attorno a lui nel tempo: a riposo può variare quanto quella zona ha mostrato di recente, così binari e incisioni più sottili di un pixel non vibrano (conta come tremolio solo una luce che torna indietro: una dissolvenza va in un verso solo, e presa per tremolio lascerebbe la sua impronta); dove qualcosa si muove o cambia luce torna subito il limite stretto del frame, così non restano scie. Riparte a ogni taglio di camera. Le soglie sono un equilibrio misurato tra vibrazione da fermo e scie in movimento: cambiarne una sola sposta il difetto, non lo toglie.
    - **Mai tenere dati nell'alpha di un `colorNode` opaco**: three lo forza a 1 (l'età della storia finiva lì e l'immagine vibrava per sempre). I dati per pixel vanno in attachment propri (MRT).
    - **Superfici che cambiano da ferme**: una scritta che diventa un'altra non ha moto, e la vecchia resterebbe come contorno. Il materiale opaco lo dichiara con `renews(materiale, quanto)` (terzo canale delle velocità): il Tabellone con `BoardWave.renewed`, gli smalti (`Enamel`) mentre cambiano colore, le schegge di vetro in volo per ciò che hanno dietro (un draw in blending lo somma a quello che copre). Un nuovo schermo disegnato in texture deve farlo.
    - **ULTRA**: pre-passata, occlusione e riflessi guardano dalla camera ferma (`TemporalAA.steady`), e i riflessi leggono i colori dal frame precedente già risolto (`TemporalAA.last`): a metà risoluzione, con lo spostamento sub-pixel, un raggio prende e manca a turno le luci sottili e i metalli scintillano. La pre-passata va disegnata prima della scena, mai dentro: le due usano la stessa lista di oggetti di three.
    - **Dettaglio** (`src/engine/detail.ts`): a scena ridotta la GPU leggerebbe mappe più sfocate. Le mappe disegnate (ritratti, targhe, incisioni, tabellone) si leggono con `crisp(texture(…))`, e `pixelFootprint`/`aaLine` contano i pixel dell'immagine.
    - **Niente grana a riposo**: `post.grain` vale 0 e serve solo agli effetti (un segnale rotto, una maledizione); contro le bande c'è un dithering fermo di mezzo livello a 8 bit.
    - Poi un otturatore di 1/120 s (`Shutter`: lo stesso mosso a qualunque frame rate, spento al taglio; `?mblur=0`) sfuma lungo il moto più veloce della zona (`trail`: riquadri di massimo, poi raccolta a coppie pesata per profondità), così la scia esce dal bordo di ciò che si muove: lastre in volo, lo scontro, il dolly, lo shake. `?view=velocity|taa|trail` mostra gli stadi.

### Camera Cinematografica
- **Idle / Draft**: il tavolo visto a 48° sull'orizzonte con un obiettivo un po' largo (fov 40), così fugge in prospettiva: le sedi in fondo sono più piccole di quelle davanti. Più in basso di così le lastre rimpiccioliscono (a legare il quadro sono il Tabellone in alto e la plancia larga quanto il tavolo in basso). Micro-respiro impercettibile.
- **Posa e inquadratura**: il rig ha pose con un nome (`POSES`, una versione per formato di schermo) e sopra la posa un'inquadratura (`rig.frame`, tipo `Framing`): giro, altezza, avvicinamento, punto guardato, spostamento, orizzonte e `lens` (zoom compensato: il soggetto resta grande uguale, il fondo incombe). Una ripresa si scrive come scarto dalla posa, così vale anche su telefono. `rig.cut` è lo stacco netto, `rig.level` riporta alla posa (lo fa già `restoreEnv`), `rig.sway` è l'oscillazione lenta a riposo, `rig.handheld` (0..1) la mano dell'operatore: un tremito lento che sale con la posta (`HANDS` in `duelShots.ts`), nullo con movimento ridotto. Con movimento ridotto le inquadrature sono solo accennate.
- **Fuoco** (`src/engine/Lens.ts`, su computer; `?gfxdiag=nodof` lo spegne, `?view=focus|lens` mostra la mappa di sfocatura e il risultato): profondità di campo economica nel grafo normale (metà risoluzione, 20 campioni su un disco di Vogel ruotato per pixel, il vicino che sborda sopra il nitido), spenta nel livello di qualità basso; ULTRA tiene il `dof` di three. Il fuoco va su ciò che il rig guarda (`focusDistance`); un'inquadratura può spostarlo su un punto (`focus`, per il cambio di fuoco) e aprire il diaframma (`aperture`, 1 = la posa). Ogni posa ha il suo diaframma (`POSE_APERTURE`: chiuso sul tavolo, aperto in rivelazione, scontro e primi piani; `CameraPose.aperture` per le pose calcolate). La stampa in DOM fissata agli strumenti non si sfoca: le riprese la tengono nella fascia a fuoco.
- **Reveal Standard** (`src/vfx/entranceShots.ts`): ogni archetipo ha la sua ripresa, battuta sui tempi della sua coreografia (la lama attraversa il campo, l'impatto si guarda da terra, il glitch salta tra angoli sbagliati, il mech muove un asse alla volta). Tutte finiscono vicino alla posa `reveal`, dove la didascalia si legge, e lì restano sul personaggio (`HOLD`, più a lungo se è raro) prima di tornare al tavolo.
- **Reveal Mythic / OP**: Stacco drammatico con abbassamento dell'angolo, FOV dinamico, camera shake calibrato sugli impatti e ritorno morbido.
- **Showdown** (`src/game/duelShots.ts`): inquadratura bassa sui due contendenti. Ogni round ha la stessa forma vista da un punto diverso: si arriva di lato, alto o basso a turno, mentre le lastre si alzano; quasi frontali (resta un'ombra del lato) e poi una deriva lenta verso l'altro lato mentre l'obiettivo stringe durante il conteggio; bassi dal lato di chi carica con il fuoco su chi sta per prendere il colpo; dentro il colpo; poi intorno ai pezzi sospesi, che da un solo punto si riallineano e rifanno il ritratto, e dietro a loro fino alla sede (senza frantumi: trascinati dal colpo, poi sul vincitore, a fuoco). Mentre i numeri salgono i due si sporgono dal vetro e si fronteggiano (`Showdown.stareDown`). Apre la scena l'archivio in volo, che scrive VS sul muro di fondo (`HALL`; un clic lo manda via). Le riprese alte guardano un po' su, così la parola del round resta nel quadro. Più il distacco è piccolo, più lungo è il fiato prima del colpo. La posa `showdown` compone tre fasce: la parola del round in luce in alto, le due lastre (metà dell'altezza del quadro), i contatori sotto i loro piedi. In un round normale nessuna ripresa può far uscire i contatori dal bordo: per stringere sul conteggio (e sulla carica) si usa `lens`, mai `dolly`. Il round dopo parte mentre la coppia precedente torna alle sedi (`homecoming`).
  - **Colpo che decide**: la carica si guarda da sopra la spalla di chi colpisce (sfocato in un angolo del quadro, il bersaglio nitido oltre il vuoto; qui i contatori possono uscire); il tempo si allunga e l'obiettivo segue la lastra contro il Tabellone, poi torna su chi è rimasto in piedi. **Spareggio**: un primo piano per capitano, a stacco netto.
  - **Vittoria**: stacco sul campione (l'MVP, o il capitano se il migliore era tra gli sconfitti) che si alza dalla sua sede, poi la camera sale finché il lato vincente è tutto in campo e, sull'altra metà, seicento carte compongono il suo ritratto. Un clic taglia il primo piano; con movimento ridotto non c'è. Il colore del vincitore tinge la luce calda, non la sommerge: faretto bianco caldo spinto al 30 % verso il colore del lato, haze e flash appena accennati.
  - **Nessuna anticipazione**: il `GameState` sa il risultato prima che vada in scena. Targhe e Tabellone leggono `HUDController.staged`, che avanza con `duelOutcome`; la verità intera arriva con `verdict`.

### UI: strumentazione del caveau, stampa in DOM
- **Regola**: *la scena fa le superfici, la pagina fa la stampa*. Su schermo da computer l'HUD è hardware 3D del caveau (`src/ui/instruments/`); ciò che ci è scritto sopra è DOM vero, fissato alla superficie con una `matrix3d` calcolata dalla proiezione della camera (`Pin` in `kit.ts`, piazzato da `HUDController.pin()` dopo il rig e prima del render). Testo nitido alla risoluzione dello schermo, e l'elemento stampato è il comando stesso (focus, tastiera, aree cliccabili).
  - **Come sono fatti**: ogni strumento è costruito come un oggetto vero, tutto procedurale. `machining.ts` fa le forme: un contorno fatto scorrere lungo una sezione (`loft`), cornici a mezzo tondo, piani forati, viti a brugola; `Assembly` unisce i pezzi per finitura (una mesh a finitura) e con `fine` infittisce la grana di ciò che la camera guarda da vicino. Ogni sezione dichiara quanto è aperto quel punto (`ao`): gole e incastri si scuriscono da sé. `finishes.ts` fa le finiture: grafite spazzolata, ottone, acciaio tornito, nero sabbiato, gomma, zigrino, guide di luce (`lens`), pozzetti (`well`) e la superficie da stampare (`Enamel`: ceramica, o ottone con `metal: 1`). I loro metalli specchiano uno studio fotografico dedicato (`src/engine/studio.ts`) e non la sala, che li renderebbe neri; lo studio cala con la sala (`setRoom`). I movimenti usano `Spring` (`kit.ts`).
  - **Tabellone** (`Backboard`): dietro il tavolo, vetro incassato in una cornice d'ottone, appeso con tre cerniere a un tubo d'acciaio; una guida di luce per capo. Sedi con le 7 categorie che si accendono, gettoni, contatore delle 14 pesche, parola del momento. Nello scontro parla piano: due pannelli scuri col colore della sede sul bordo esterno (nome e punteggio della partita) e fra loro la striscia dei sette round; il round non lo nomina, solo «Spareggio» e «Fine partita». È una texture (lastre ed effetti ci passano davanti): `displayMaterial` annulla AgX e il look di base con una LUT inversa (`displayScene`) e la vignettatura, così i colori disegnati sono quelli che si vedono nel draft; i look degli altri momenti li tingono come il resto della sala. I cambi arrivano come onde di luce solo dove il quadro cambia (`BoardWave.ts`): anello dal centro al cambio di modalità, passata dal colore di chi ha giocato a quello di chi tocca, increspatura sui piccoli aggiornamenti.
  - **Didascalia** (`Caption`): targa avorio che sale su due colonnine davanti al piedistallo durante l'entrata (rarità, nome, serie, motto); il colore della rarità brucia nelle guide di luce ai lati.
  - **Plancia** (`KeyDeck`): cassetto dalla fascia frontale. Scheda di chi è sul piedistallo, 7 tasti (avorio = liberi e tuoi, scuri = sta scegliendo l'altro, ritratto = occupati, colore della sede = sotto il puntatore), tasto d'ottone «Cambia» o «Scambia»/«Salta». I cambi viaggiano come luce lungo la plancia (`DeckLight.ts`): all'arrivo un fronte nel colore della sede parte dal suo capo e ogni stampa si condensa al suo passaggio; al cambio di turno la luce corre da un capo all'altro (dal colore di chi ha giocato a quello di chi tocca), al cambio di modalità un anello dal centro, altrimenti un lampo sul solo tasto; in uscita la stampa torna nella luce prima che il cassetto rientri. Puntatore e pressione non aspettano mai.
    I tasti sono cappucci scavati che corrono in pozzetti illuminati nel colore della sede; i tasti pieni hanno il ritratto incassato.
  - **Contatori** (`DuelCounters`): contatori a tamburi che salgono dal tavolo sotto le lastre che si sfidano, su una colonna tornita. Piastra di smalto grafite, finestra con cornice d'ottone verso il centro (le due cifre affiancate attraverso il tavolo), tamburi neri con cifre carta che girano quando cambiano (i decimi dello spareggio su un tamburo avorio dopo un punto d'ottone); sul lato esterno la linguetta della sede, il nome e i bonus. Il colore della sede sta nella guida di luce al piede e nella linguetta, non nella piastra: le lastre sono lo spettacolo. Il vincitore ha cifre e lampada d'oro e la corona sulla linguetta, il perdente si spegne.
  - **Targhe del menu** (`TitlePlaques`): un mobile dell'archivio in piedi a sinistra dell'obiettivo. Cinque ante su un montante d'acciaio dentro una cassa di grafite: «Gioca in due» è di ottone, le altre di lacca scura. Le quattro strade verso il gioco hanno una vetrina con un modellino che lavora (`models.ts`): due lastre che si scontrano e cambiano personaggio, l'occhio della CPU che sbatte le palpebre e segue il puntatore, un mappamondo con due giocatori che si scambiano luce, tre schede a ribalta che sfogliano i ritratti.
    - **Luci proprie** (`TitleLights`): non stanno nella scena, sono i materiali del mobile a nominarle (`material.lightsNode`, con `finitura.under(luci)`), così non ricompilano nessun altro shader; posizioni e matrici si scrivono lì a ogni frame. La principale è una lampada d'ottone che si vede: corre su un binario a destra del mobile, ha ombre vere e un cono nella polvere. Poi una luce fredda dal lato opposto, il riverbero della guida accesa sulle ante vicine, le lampadine delle vetrine. Sul mobile brilla solo ciò che è una lampada; la stampa delle targhe (`--lit`) e il logo (`--lamp`) prendono la luce da lì.
    - **Movimento**: all'arrivo scende la cassa e le ante si chiudono una dopo l'altra con la lampada alle calcagna; a riposo la lampada fa il giro delle ante e ciò che illumina si sveglia. Sotto il puntatore un'anta scorre fuori verso l'obiettivo, cede dove la si indica e getta la sua ombra sulle altre; premuta, rientra; all'avvio le altre si aprono e la scelta le segue. Con movimento ridotto il mobile è fermo e si muove solo la luce. Lo stacco a nero delle inquadrature del titolo non lo spegne (`grade` conosce la profondità; non in MSAA).
    - **Costo**: conta il numero di disegni (CPU), non i pixel. Per le ombre ogni `Assembly` dà una sola sagoma (`into(gruppo, CASTS)`: un layer che vede solo la lampada del mobile); quadri che si muovono insieme sono una mesh sola, anche con ritratti diversi (attributo `slot`). Niente dettagli sotto ~.003 unità (un'unità è la larghezza di un'anta): più sottili di un pixel si spezzano.
- **Stampa** (`css/instruments.css`): tavole a misura fissa in px, mostrate a circa ½–⅔: niente da leggere sotto i 21 px di tavola. **Archivo** largo e pesante per nomi e parole, in minuscolo; niente maiuscoletto mono. Superfici opache (`Enamel`): un riflesso sopra la stampa la cancella. Su avorio e ottone il testo è impresso (un filo di luce sotto ogni tratto). Icone con `inkIcon` (maschera bitmap), non SVG a tratto, che in prospettiva Chrome a volte assottiglia.
- **Pannelli 2D rimasti** (archivio, pausa, lobby, squadre, vittoria) e **HUD piatto su telefono**: stile «Placche d'Archivio», avorio e grafite (`tokens.css`, `hud.css`, `css/archivio.css`, `css/phone.css`).
- In più: *tether* dal tasto al suo slot (`src/ui/spatial/Tether.ts`), categoria del round scritta in luce sopra il duello (`src/engine/LightType.ts`: numero e parola, l'unico nome del round), il tavolo che risponde alle voci del menu.
- Il tavolo 3D deve restare protagonista: almeno l'80% dello schermo.

---

## 3. ARCHITETTURA TECNICA & STRUTTURA PROGETTO

- **Stack**: Vite + TypeScript (strict) + Three.js (`three/webgpu`) + Rapier (`@dimforge/rapier3d`) + Tailwind CSS.
- **Codice a pezzi**: all'avvio si scarica solo ciò che serve al titolo e al tavolo; il resto arriva con `Lazy` (`src/data/lazy.ts`: scaricato una volta, poi letto senza attese; se manca la rete riprova alla richiesta dopo).
  - **Cinematiche mythic**: un file e un pezzo per ognuna. La cartella `src/vfx/cinematics/` è il registro: il nome del file è l'id, non c'è un elenco da aggiornare. La partita scarica quelle del suo mazzo appena comincia.
  - **Firme** (`src/vfx/signatures/sets/`): un pezzo unico, appena si apre il sipario. Un nuovo set si registra in `sets/index.ts`.
  - **Temi musicali e fascicoli** (`themes.json`, `bios.json`): alla prima richiesta.
  - Prima di `EntranceDirector.play` si aspetta `EntranceDirector.load(personaggio)`, che non fallisce mai: senza rete un mythic entra con il suo archetipo e gli altri senza firma.
  - Il sipario d'apertura è in `index.html`, così si vede mentre il codice è ancora in viaggio. I pezzi si dichiarano in `vite.config.ts` (`codeSplitting`).
  - Non passare mai lo spazio dei nomi intero di three (`THREE` come valore): tiene nella build anche le parti che nessuno usa. `__VA.THREE` esiste solo nel server di sviluppo.
- **Struttura Cartelle**:
```text
src/
  main.ts
  config/
    categories.ts       # 7 categorie, regole Capitano, pesi e definizioni Sinergie
    sfxManifest.ts      # Mappatura semantica degli SFX locali (ui, card, impact, vfx, mythic)
  data/
    roster.ts           # Tipi TypeScript + loader/helper del roster
    roster.json         # Database 135-150 personaggi con stats, tags, vfx, imagePath
    portraitPaths.ts    # I file di un ritratto (hd, sd, thumb, depth) dal suo imagePath
    portraitFrames.json # Il taglio di ogni ritratto (scritto da scripts/portraits/): dove finisce il vecchio, dov'è il volto
    lazy.ts             # Codice e dati scaricati alla prima richiesta
  engine/
    RendererManager.ts  # WebGPURenderer + fallback WebGL2, toneMapping, resize
    SceneManager.ts     # Tavolo brutalista, 14 slot, piedistallo, luci dinamiche, rig camera
    tableParts.ts       # Sedi meccaniche (collare, anello di luce, gola, ganasce) e stadio del piedistallo
    tableGraphics.ts    # Segni del piano (solchi, incisioni, smalti) e usura, disegnati all'avvio
    tableWorks.ts       # Maniglie sui fianchi
    SlabFactory.ts      # Generatore procedurale Lastre 3D + cache texture + preloader
    Lens.ts             # Profondità di campo economica (metà risoluzione) del grafo normale
    Physics.ts          # Peso delle lastre (Rapier): sobbalzi, urti dello scontro, magneti delle sedi
    AudioManager.ts     # Player SFX reali (AudioBuffer cache, pitch jitter, spatial/gain, mute)
  vfx/
    VFXManager.ts       # Particelle, mesh temporanee, luci dinamiche, camera shake
    shared.ts           # Un grafo di shader per ogni tipo d'effetto, i valori nel materiale
    particles.ts        # BurstOptions, resa degli sprite, pool sulla CPU (telefono, WebGL2)
    sim/                # Particelle simulate sulla GPU: nascite, mondo (urti, aria, colpi), sprite, frammenti solidi
    crumble.ts          # Una lastra che va in pezzi nei colori del suo ritratto
    cards/              # Vita delle carte: il doppio, i dodici voli (flights/), frantumi, figure, stormo, scambio, reroll
    volume/             # Volumi in raymarching: rumore 3D cotto in un worker, marcia, fuoco, fumo, nebbia, foschia di calore
    plate.ts            # Scritte e stemmi ritagliati con spessore e illuminati (estrusione marciata nell'alfa)
    archetypes.ts       # 12+ archetipi parametrici per micro-animazioni d'entrata
    mythicCinematics.ts # Registro delle cinematiche e targa del titolo
    entranceShots.ts    # La ripresa di ogni archetipo e il fermo sul personaggio
    cinematics/         # Una sequenza esclusiva per file (<id>.ts), scaricata quando serve
    signatures/         # Firme: il tocco personale sopra l'archetipo (kit.ts, sets/)
  game/
    GameState.ts        # State machine turn-based completa
    duelShots.ts        # Le inquadrature di scontro, spareggio e vittoria
    SynergyEngine.ts    # Calcolo sinergie e rendering filamenti 3D sul tavolo
    CpuOpponent.ts      # IA leggera per 1P vs CPU
  ui/
    HUDController.ts    # Overlay editoriale, selezione slot, Reroll/Swap, Archive Gallery
scripts/
  fetch-portraits.mjs   # Script Node + Firecrawl per trovare e validare le sorgenti dei ritratti
  portraits/            # Studio dei ritratti: originali, scontorno, inquadratura, ingrandimento, rilievo (README.md)
  fetch-sfx.mjs         # Script Node + Firecrawl per scaricare e validare tutti gli SFX reali
  flock-atlas.mjs       # Il foglio con una stampa per personaggio (lo stormo): si rilancia se cambiano roster o ritratti
  test-cards.mjs        # Le carte che si scompongono, senza GPU: tagli completi, voli esatti e senza memoria
public/
  assets/
    portraits/          # Ritratti dello studio: <id>.webp 1040×1248, sd/, thumb/, depth/ (rilievo)
    sfx/                # File audio reali (.mp3/.ogg/.wav) - SOLO effetti sonori, ZERO musiche
```

---

## 4. MEGA-ROSTER (135–150+ PERSONAGGI) & PIPELINE FIRECRAWL

### Composizione del Roster
Costruisci un roster **enorme, vario e divertentissimo** (target **140–150 personaggi**, minimo assoluto **130**), bilanciato per creare dilemmi reali nel draft (es. personaggi fortissimi in 1-2 stat e debolissimi in altre, glass cannon, geni puri, tank immortali, meme pick a sorpresa):
- **Anime & Manga (~50)**: Goku, Gojo Satoru, Saitama, Luffy, Naruto, Ichigo, Giorno Giovanna, Jotaro Kujo, Dio Brando, Guts, Griffith, Makima, Sukuna, Levi Ackerman, Edward Elric, Spike Spiegel, Mob, Simon the Digger, Killua, Meruem, Madara, Aizen, Frieren, Denji, Eren Yeager, Lelouch, Light Yagami, Alucard, Vash the Stampede, Asuka, Bondrewd, Thorfinn, Musashi Miyamoto, Yujiro Hanma, Baki, Todo Aoi, Joseph Joestar, Reigen Arataka, Mumen Rider, King, Buggy, Anya Forger, Senku, Yusuke Urameshi, Kenshiro, Saber, Gilgamesh, Sung Jin-Woo, Rimuru Tempest, Shinra Kusakabe.
- **Videogiochi (~50)**: Kratos, Doom Slayer, Vergil, Dante, Sephiroth, Cloud Strife, Solid Snake, Big Boss, Master Chief, Kirby, Link, Samus Aran, Bayonetta, Malenia, Radahn, Geralt of Rivia, Arthur Morgan, Sonic, Shadow, Mario, Leon S. Kennedy, Sora, Joker (Persona 5), 2B, Raiden (MGR), Senator Armstrong, GLaDOS, Steve (Minecraft), Asura, V1 (Ultrakill), Zagreus, Hollow Knight, Sans, Peppino Spaghetti, Waluigi, Patches, Kazuma Kiryu, Goro Majima, Sekiro, Commander Shepard, Ezio Auditore, Gordon Freeman, Cuphead, Shovel Knight, Phoenix Wright, Dan Hibiki, Jin Sakai, Sub-Zero, Scorpion, Ryu.
- **Comics & Cult Multiversale (~40)**: Batman, Superman, Spider-Man, Dr. Manhattan, Scarlet Witch, Invincible, Omni-Man, Homelander, Doctor Doom, Thanos, Deadpool, Wolverine, The Flash, Daredevil, Spawn, Hellboy, Sentry, Silver Surfer, Magneto, Nightwing, Green Lantern, Ghost Rider, Thor, Hulk, Iron Man, Joker, Rorschach, John Constantine, Squirrel Girl, Kite Man, Mysterio, Moon Knight, Swamp Thing, Lobo, Plastic Man, Booster Gold, Ben 10 (Alien X), Samurai Jack, Darth Vader, Gandalf.

*(Hai libertà di sostituire/aggiungere chicche cult o anime/giochi amatissimi mantenendo alta la varietà e il bilanciamento).*

### Schema Dati (`CharacterData`)
```ts
export type Rarity = 'common' | 'rare' | 'epic' | 'mythic';
export type Medium = 'anime' | 'game' | 'comic';
export type EntranceArchetype =
  | 'slash' | 'impact' | 'glitch' | 'flame' | 'frost' | 'shadow'
  | 'cosmic' | 'lightning' | 'halftone' | 'aura' | 'stealth' | 'mech';

export interface CharacterData {
  id: string;
  name: string;
  series: string;
  medium: Medium;
  rarity: Rarity;
  tagline: string;
  stats: {
    pwr: number; // 1-100
    spd: number;
    hax: number;
    dur: number;
    biq: number;
    skl: number;
    cap: number;
  };
  tags: string[];
  vfx: {
    archetype: EntranceArchetype;
    mythicCinematicId?: string;
    primaryColor: string;
    secondaryColor: string;
    sfxKey: string; // chiave da sfxManifest.ts (es. "vfx_slash", "mythic_void")
  };
  imagePath: string; // "/assets/portraits/<id>.<ext>"
}
```

### Pipeline Immagini Locali (Firecrawl)
1. Usa **Firecrawl** per individuare URL immagine reali, puliti e centrati sul personaggio per tutto il roster.
2. Esegui `scripts/fetch-portraits.mjs` per trovare e validare le sorgenti (`content-type: image/*`, dimensione minima > 4KB; anteprime in `.cache/`).
3. Per eventuali fallimenti (403/404), genera un elenco compatto dei soli ID mancanti ed esegui **un unico pass mirato di recupero** via Firecrawl fino a raggiungere il **100% di ritratti locali validi** (zero placeholder).
4. **Studio dei ritratti** (`scripts/portraits/`, istruzioni in `scripts/portraits/README.md`): i ritratti che il gioco usa escono tutti dallo stesso studio. `fetch-originals.mjs` riscarica le sorgenti a piena risoluzione; `build.py` (Python, solo CPU, modelli ONNX o pesi letti come pesi) scontorna (BiRefNet), trova volto e testa (deepghs), inquadra tutti allo stesso modo (volto al centro, a 0,36 dell'altezza, grande 0,19; le mascotte intere), ingrandisce dove serve (Real-ESRGAN compatto, mai oltre 4×), ripulisce i bordi, uniforma l'esposizione e calcola il rilievo (Depth Anything V2). Escono quattro tagli: `<id>.webp` 1040×1248 (lastra e cinematiche), `sd/` 640×768 (telefoni), `thumb/` 256×307 (interfaccia), `depth/` 520×624 (normale in R,G, altezza in B), più `src/data/portraitFrames.json`: per ognuno la mappa dal vecchio 640×768 (su cui sono calibrate le cinematiche) al nuovo, il volto, lo stile. Correzioni a mano in `scripts/portraits/frames.json`; `npm run audit` controlla i quattro tagli.

---

## 5. PIPELINE AUDIO REALE (SOLO SFX DA INTERNET — ZERO MUSICA, ZERO SYNTH)

### Regole Audio
- **Niente audio procedurale**: ogni suono del gioco deve essere un vero file audio scaricato da internet (fonti libere/CC0 come Freesound, Pixabay SFX, Mixkit, Kenney/OpenGameArt o equivalenti reperiti via Firecrawl) e salvato in `public/assets/sfx/`.
- **Solo Effetti Sonori**: nessuna musica di sottofondo, nessuna traccia ambient melodica.
- **AudioManager.ts**: carica e decodifica i file locali in `AudioBuffer` (con sblocco automatico al primo click dell'utente), gestisce `play(sfxKey, { volume, pitchJitter, delay })` per evitare ripetitività (piccola variazione di pitch ±4% sui suoni ripetuti) e offre un controllo **Mute / Volume** sempre accessibile.

### Catalogo Minimo SFX da Scaricare (`public/assets/sfx/`)
1. **UI & Tavolo**:
   - `ui_hover.mp3` — micro-click tattile secco.
   - `ui_click.mp3` — click meccanico preciso (stile interruttore analogico).
   - `ui_reroll.mp3` — espulsione meccanica / scarto rapido.
   - `ui_swap.mp3` — scambio magnetico / doppio whoosh.
2. **Estrazione & Lastre**:
   - `card_draw.mp3` — risveglio del piedistallo + scorrimento.
   - `card_place.mp3` — impatto pesante e soddisfacente della lastra sul basalto.
   - `rarity_rare.mp3` — chime metallico pulito.
   - `rarity_epic.mp3` — risonanza profonda + shimmer.
   - `rarity_mythic_alert.mp3` — drop cinematografico / sub-bass impact che annuncia un personaggio OP.
3. **Archetipi VFX (Entrate)**:
   - `vfx_slash.mp3` (lama/katana), `vfx_impact.mp3` (colpo pesante/terremoto), `vfx_glitch.mp3` (distorsione digitale), `vfx_flame.mp3` (fiammata), `vfx_frost.mp3` (cristalli di ghiaccio), `vfx_shadow.mp3` (risucchio oscuro), `vfx_cosmic.mp3` (risonanza spaziale), `vfx_lightning.mp3` (tuono/scarica elettrica), `vfx_halftone.mp3` (pop/whoosh fumettistico), `vfx_aura.mp3` (power-up energetico), `vfx_stealth.mp3` (soffio/fumo rapido), `vfx_mech.mp3` (servo-motore/aggancio meccanico).
4. **Showdown & Vittoria**:
   - `stat_tick.mp3` — tick rapido per conteggio statistiche.
   - `clash_hit.mp3` — scontro violento tra le due lastre.
   - `clash_crack.mp3` — vetro che si incrina sulla lastra sconfitta.
   - `synergy_link.mp3` — aggancio armonico quando si attiva una sinergia.
   - `round_win.mp3` — conferma punto categoria.
   - `match_victory.mp3` — stinger finale breve d'impatto (effetto sonoro, non canzone).

---

## 6. MICRO-ANIMAZIONI D'ENTRATA & SEQUENZE OP (IN-ENGINE)

### Livello 1 — 12 Archetipi Parametrici (Tutti i Personaggi)
(Come vola alla sua sede, come si rompe in uno scontro: `docs/VOLI.md`.) Ogni personaggio che appare nel draft esegue una micro-animazione 3D fluida (~0.8–1.2s) guidata da `archetype`, `primaryColor`, `secondaryColor` e dal relativo `sfxKey`:
- `slash`, `impact`, `glitch`, `flame`, `frost`, `shadow`, `cosmic`, `lightning`, `halftone`, `aura`, `stealth`, `mech`.
Ogni archetipo muove la lastra, cambia il faretto centrale, emette particelle/mesh procedurali e riproduce il proprio SFX reale.

### Livello 2 — 18+ Sequenze Cinematiche Esclusive MYTHIC / OP
Quando esce un personaggio `mythic`, le luci del tavolo si abbassano e parte una **mini-cutscene dedicata al personaggio (~4.6–6.6 s, skippabile con click)**: più inquadrature con tagli netti, bande cinemascope, ralenti, apparizione gigante del personaggio nella foschia, cut-in da picchiaduro, battuta iconica nei sottotitoli e hero frame finale con la targa del titolo, prima che la lastra si stabilizzi. Regia, kit (`src/vfx/cutscene/`) e contratto: **`docs/CUTSCENES.md`**.
Implementa almeno **18 sequenze esclusive** tematizzate (puoi arricchirle o aggiungerne altre a tua discrezione):
1. **Gojo Satoru (`domain-void`)**: Sfera oscura in espansione, inversione cyan/bianco, detriti a gravità zero.
2. **Vergil (`judgment-cut`)**: Freeze breve, 8 piani di taglio blu-ciano che squarciano lo spazio attorno al piedistallo + frammenti.
3. **Saitama (`one-punch`)**: Entrata asciutta e silenziosa seguita da un singolo pugno rosso-oro che fa sobbalzare fisicamente tutte le lastre già sul tavolo.
4. **Goku (`ultra-surge`)**: Pilastro di plasma oro/argento, rocce procedurali levitanti, flash ascendenti.
5. **Doom Slayer (`rip-and-tear`)**: Caduta devastante, crepa lavica luminosa sul piedistallo, luci della sala virate al rosso inferno.
6. **Dr. Manhattan (`atomic-reassemble`)**: Sciame di particelle elettriche in orbita atomica che collassano materializzando la lastra.
7. **Giorno Giovanna (`requiem-loop`)**: 3 copie fantasma dorate in eco temporale che convergono nella lastra originale.
8. **Kirby (`warp-star-singularity`)**: Arrivo rimbalzante su stella pastello seguito da un vortice gravitazionale che risucchia le particelle.
9. **Kratos (`spartan-rage`)**: Due scie infuocate incrociate (Lame del Caos) con cenere e brace.
10. **Sephiroth (`supernova-wing`)**: Piume nere procedurali nella luce verde-argento + fendente diagonale sull'intera plancia.
11. **Scarlet Witch (`chaos-hex`)**: Esagoni cremisi che si tessono a mezz'aria distorcendo le luci del tavolo.
12. **Sonic / The Flash (`speedforce-blitz`)**: La lastra sfreccia 3 volte attorno all'intero tavolo con scia elettrica continua prima di inchiodare al centro.
13. **Simon the Digger (`giga-drill`)**: Spirale energetica verde smeraldo che avvita verso l'alto forando il cono di luce.
14. **V1 (`ultrakill-ricochet`)**: Moneta d'oro 3D lanciata in aria e colpita da un raggio railgun rimbalzante dritto sulla lastra.
15. **Superman (`solar-flare`)**: Discesa dall'alto con raggio solare dorato e onda d'urto blu-rossa.
16. **Sukuna / Aizen (`shrine-slash`)**: Tagli invisibili rossi fulminei a raffica o frantumazione illusoria dello spazio.
17. **Doctor Doom (`latverian-decree`)**: Pilastro smeraldo, fulmini arcani e corona di rune geometriche rotanti.
18. **Sans (`gaster-flash`)**: Buio improvviso sul tavolo, flash singolo di luce ciano e apparizione beffarda.

---

## 7. PIANO OPERATIVO A FASI (CON GATE DI VERIFICA)

### FASE 1 — Engine 3D WebGPU, Tavolo "Archivio Cinetico" & Lastre
- Inizializza Vite + TypeScript + Tailwind + Three.js (`three/webgpu`).
- Implementa `RendererManager.ts` (WebGPU + fallback WebGL2), `SceneManager.ts` (tavolo basalto/travertino/ottone, 14 slot con marcatori diegetici, Piedistallo Centrale, rig luci dinamiche, camera rig), `SlabFactory.ts` (geometria lastra 3D, vetro fisico, 4 materiali rarità incluso Kintsugi) e `AudioManager.ts` (player SFX reali pronto a caricare il manifest).
- **GATE FASE 1**: `npm run typecheck` + `npm run build` puliti (0 errori).

### FASE 2 — Mega-Roster (135-150 Personaggi), Ritratti & SFX Reali via Firecrawl
- Crea `src/config/categories.ts`, `src/config/sfxManifest.ts`, `src/data/roster.ts` e genera `src/data/roster.json` (135–150 personaggi curati, bilanciati e divertenti).
- Usa **Firecrawl** + `scripts/fetch-portraits.mjs` per scaricare e validare localmente il 100% dei ritratti in `public/assets/portraits/`.
- Usa **Firecrawl** + `scripts/fetch-sfx.mjs` per scaricare e validare localmente tutto il catalogo SFX reali in `public/assets/sfx/` (solo effetti sonori, zero musiche).
- **GATE FASE 2**: Script di audit che confermi 100% di ritratti locali validi e 100% di SFX locali validi + `npm run typecheck`.

### FASE 3 — Motore Coreografico: 12 Archetipi VFX & 18+ Cinematiche OP
- Implementa `VFXManager.ts` (particle pool, luci temporanee, camera shake, flash faretto).
- Implementa `src/vfx/archetypes.ts` (tutti i 12 archetipi collegati agli SFX reali).
- Implementa `src/vfx/mythicCinematics.ts` (tutte le 18+ sequenze OP esclusive con SFX reali).
- **GATE FASE 3**: `npm run typecheck` + `npm run build`.

### FASE 4 — Gameplay Loop Completo, Sinergie, Showdown 3D & HUD Editoriale
- Implementa `GameState.ts` (`TITLE` → `DRAFT_DRAW` → `DRAFT_REVEAL` → `DRAFT_PLACE` con Reroll → `FINAL_SWAP` → `SHOWDOWN` 1v1 fisico categoria per categoria + Sudden Death → `VICTORY`).
- Implementa `SynergyEngine.ts` (calcolo bonus + filamenti luminosi 3D tra lastre), `CpuOpponent.ts` (1P vs CPU) e `HUDController.ts` (interfaccia editoriale nitida + **Archive Gallery** per sfogliare tutti i personaggi e testare le loro animazioni d'entrata sul tavolo 3D).
- **GATE FASE 4**: `npm run typecheck` + `npm run build` + verifica del flusso completo di gioco senza errori.

### FASE 5 — Polish Finale, Preloading & Game Feel
- Preloading intelligente delle texture del pool di partita per azzerare qualsiasi micro-stutter durante il draft.
- Rifinitura easing, hover tattile sugli slot 3D, bilanciamento volumi SFX + pulsante Mute, responsività HUD su 1080p/laptop.
- **GATE FASE 5 (FINALE)**: `npm run typecheck` + `npm run build` puliti, audit finale asset, breve riepilogo di avvio.