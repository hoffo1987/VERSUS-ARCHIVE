# VERSUS ARCHIVE // CAVEAU 07 — MASTER TECHNICAL & ART SPECIFICATION (EXTERNAL AI HANDOFF)

Questo documento è progettato per essere fornito direttamente come contesto tecnico a un'AI esterna (motore 3D, Three.js / WebGL, Unreal Engine 5, Unity, Blender Python, Godot, o shader/scene generator) per ricostruire con fedeltà massima il tavolo **VERSUS // ARCHIVE (Caveau 07 — Draft Comparativo Multiversale)**.

---

## 1. VISIONE VISIVA & DIREZIONE ARTISTICA
* **Stile**: *Industrial Precision Vault / Retro-Tactile Cyber-Archive*. Un incrocio tra una consolle di comando analogico-digitale ad alta ingegneria, orologeria meccanica in ottone/acciaio e vetro traslucido retroilluminato con circuiti stampati emissivi.
* **Divieto di stile**: NON trasformarlo in sci-fi futuristico generico pieno di ologrammi casuali o plastica lucida. I materiali devono restare pesanti, tattili, industriali e precisi: metallo scuro spazzolato, pannelli compositi crema opachi, ottone inciso patinato, acciaio radiale tornito e vetro fumé con tracce PCB pulite.
* **Reference Master Principale**: `references/01_console_table_master_no_card.png` (tavolo completo pulito senza carta al centro).
* **Mappa Zone & Materiali Annotata**: `references/00_TABLE_ZONE_AND_MATERIAL_MAP.png` (usa questa immagine come guida visiva primaria per sapere esattamente dove applicare ogni `MAT_01`..`MAT_08`).

---

## 2. DIMENSIONI FISICHE & GERARCHIA MESH (UNITÀ: METRI)
Sistema di coordinate consigliato: origine `(0, 0, 0)` al centro del piano superiore del tavolo (`+X` destra verso P2, `+Y` alto, `+Z` fronte verso la barra LED).

* **Ingombro tavolo**: `2.40 m (X) × 0.92 m (Z) × 0.14 m (Y)` con smussi perimetrali (`bevel`) da `12 mm`.
* **Gerarchia Oggetti Consigliata**:
  1. `SM_Table_Chassis_OuterFrame` -> **MAT_01** (scocca esterna, cornice perimetrale rialzata di `8 mm`, fessure di ventilazione in alto a sinistra e destra, divisorio centrale, viti esagonali agli angoli).
  2. `SM_DeckPanel_P1_UpperPlate` & `SM_DeckPanel_P1_LowerPlate` -> **MAT_02** (pannelli compositi crema a sinistra, separati da una fuga orizzontale di `2 mm` tra la fila 1-4 e la fila 5-7, con micro-rivetti metallici agli angoli).
  3. `SM_DeckPanel_P2_UpperPlate` & `SM_DeckPanel_P2_LowerPlate` -> **MAT_02** (pannelli compositi crema a destra, esattamente simmetrici a P1).
  4. `SM_CardSlot_P1_01..07` -> **MAT_04** (7 alloggiamenti incassati di `4 mm`, dimensione `0.165 m × 0.220 m`, rapporto `3:4`).
  5. `SM_CardSlot_P2_01..07` -> **MAT_05** (7 alloggiamenti incassati di `4 mm`, dimensione `0.165 m × 0.220 m`, rapporto `3:4`).
  6. `SM_CentralDial_Assembly` -> **MAT_06** (diametro `0.35 m`, posizionato a `u=0.50, v=0.37`; preferibilmente separato in 3 anelli concentrici — ghiera dentata esterna, anello graduato in ottone, disco interno in acciaio spazzolato radiale — per permettere rotazioni indipendenti).
  7. `SM_CentralPlaque_Brass` -> **MAT_03** (targa rettangolare `0.36 m × 0.20 m`, rapporto `16:9`, centrata sotto il disco a `u=0.50, v=0.77`, leggermente rialzata di `3 mm` con 4 viti a testa esagonale).
  8. `SM_FrontFascia_Assembly` -> **MAT_07A** (inserti zigrinati) + **MAT_07B** (fascia frontale su faccia `+Z`: barra LED centrale incassata a 32 segmenti + 7 pulsanti meccanici a sinistra + 7 a destra).
  9. `SM_SideStrip_P1_Red` & `SM_SideStrip_P2_Blue` -> sottili barre LED lineari incassate sui bordi laterali esterni dei deck (`#FF2A2A` a sinistra, `#2A8CFF` a destra).
  10. `SM_Card_Mesh` -> **MAT_08** (retro carta / supporto template, `0.155 m × 0.210 m`, spessore `2 mm`, posizionabile sul supporto verticale al centro del disco `SM_CentralDial_Assembly` oppure piatto dentro gli slot).

---

## 3. DISPOSIZIONE ESATTA DEGLI SLOT (ATTENZIONE ALLA SIMMETRIA SPECULARE!)
Ogni lato ha **7 slot** disposti su **2 file**: **4 slot nella fila superiore** e **3 slot centrati nella fila inferiore**.
**CRITICO**: Il lato Giocatore 2 (`P2 · COBALTO`) è **SPECCHIATO ORIZZONTALMENTE** rispetto a `P1 · VERMIGLIO` (lo slot `1 PWR` è sempre quello più esterno!).

### Lato Sinistro — `P1 · VERMIGLIO` (Colore `#FF2E24`, Materiale `MAT_04`)
| Fila | Posizione (Sx -> Dx) | Numero | Codice | Micro-etichetta incisa sul pannello crema |
| :--- | :--- | :---: | :---: | :--- |
| Fila 1 (Alta) | Colonna 1 (Esterno Sx) | **1** | `PWR` | `01  PWR / POTENZA` + LED circolare rosso |
| Fila 1 (Alta) | Colonna 2 | **2** | `SPD` | `02  SPD / VELOCITÀ` + LED circolare rosso |
| Fila 1 (Alta) | Colonna 3 | **3** | `HAX` | `03  HAX / ABILITÀ` + LED circolare rosso |
| Fila 1 (Alta) | Colonna 4 (Verso centro) | **4** | `DUR` | `04  DUR / RESISTENZA` + LED circolare rosso |
| Fila 2 (Bassa) | Colonna 1 (Centrata) | **5** | `BIQ` | `05  BIQ / INTELLIGENZA` + LED circolare rosso |
| Fila 2 (Bassa) | Colonna 2 (Centrata) | **6** | `SKL` | `06  SKL / MAESTRIA` + LED circolare rosso |
| Fila 2 (Bassa) | Colonna 3 (Centrata) | **7** | `CAP` | `07  CAP / CAPITANO` + LED circolare rosso |

### Lato Destro — `P2 · COBALTO` (Colore `#2E8BFF`, Materiale `MAT_05`)
| Fila | Posizione (Sx -> Dx) | Numero | Codice | Micro-etichetta incisa sul pannello crema |
| :--- | :--- | :---: | :---: | :--- |
| Fila 1 (Alta) | Colonna 1 (Verso centro) | **4** | `DUR` | `04  DUR / RESISTENZA` + LED circolare blu |
| Fila 1 (Alta) | Colonna 2 | **3** | `HAX` | `03  HAX / ABILITÀ` + LED circolare blu |
| Fila 1 (Alta) | Colonna 3 | **2** | `SPD` | `02  SPD / VELOCITÀ` + LED circolare blu |
| Fila 1 (Alta) | Colonna 4 (Esterno Dx) | **1** | `PWR` | `01  PWR / POTENZA` + LED circolare blu |
| Fila 2 (Bassa) | Colonna 1 (Centrata) | **7** | `CAP` | `07  CAP / CAPITANO` + LED circolare blu |
| Fila 2 (Bassa) | Colonna 2 (Centrata) | **6** | `SKL` | `06  SKL / MAESTRIA` + LED circolare blu |
| Fila 2 (Bassa) | Colonna 3 (Centrata) | **5** | `BIQ` | `05  BIQ / INTELLIGENZA` + LED circolare blu |

*Nota UI*: Mantenere i numeri cerchiati (`1..7`) e le sigle (`PWR..CAP`) come **overlay UI/decal trasparente separato** sopra la texture vetro-circuito (`MAT_04`/`MAT_05`), così la carta piazzata o lo stato "Attivo" (es. Slot 1 acceso più intensamente con bloom) può essere controllato via codice/shader.

---

## 4. SPECIFICHE MATERIALI PBR (WORKFLOW METALLIC / ROUGHNESS)
* **Spazio Colore**: `albedo` ed `emissive` in **sRGB**; `normal`, `roughness`, `metallic`, `ao`, `height` in **Linear / Non-Color**.
* **Normal Map**: Tangent Space **OpenGL (`+Y` verso l'alto)**. Se importi in Unreal Engine / DirectX / 3ds Max, attiva **Flip Green Channel**.

| ID | Materiale | Modalità UV | Base Hex | Metallic | Roughness | Extra Shader / Note |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| **MAT_01** | Gunmetal Spazzolato | Seamless 1:1 (Tile `4×2`) | `#2B3036` | `0.88` | `0.34–0.56` | Anisotropia orizzontale `0.35`, leggero edge-wear sugli smussi |
| **MAT_02** | Composito Crema Opaco | Seamless 1:1 (Tile `2×2`) | `#D8D2C5` | `0.02` | `0.68–0.82` | Riceve il rimbalzo cromatico (GI/point light) rosso/blu degli slot |
| **MAT_03** | Targa Ottone Inciso | Unique 16:9 (`UV 0..1`) | `#9E8452` | `0.90` | `0.24–0.68` | Incisioni scure opache (`#231E17`, rough `0.70`, met `0.45`) |
| **MAT_04** | Vetro Circuiti P1 Rosso | Unique 3:4 (`UV 0..1`) | `#240808` | `0.08` | `0.10–0.28` | **Clearcoat `1.0`** (rough `0.06`), Emissive `#FF2E24` (`1.6` idle / `4.2` attivo) |
| **MAT_05** | Vetro Circuiti P2 Blu | Unique 3:4 (`UV 0..1`) | `#071426` | `0.08` | `0.10–0.28` | **Clearcoat `1.0`** (rough `0.06`), Emissive `#2E8BFF` (`1.6` idle / `4.2` attivo) |
| **MAT_06** | Quadrante Acciaio/Ottone | Unique 1:1 (`UV 0..1`) | `#A9AEB3` | `0.92` | `0.20–0.55` | Speculare radiale anisotropo sul disco centrale; 3 anelli separabili |
| **MAT_07A** | Metallo Zigrinato Scuro | Seamless 1:1 (Tile `6×1`) | `#22262B` | `0.86` | `0.32–0.72` | Normal forte (`1.4`) + height/parallax sulle punte a diamante |
| **MAT_07B** | Fascia Frontale + LED | Unique 21:9 (`UV 0..1`) | `#292D33` | `0.85` | `0.15–0.55` | Barra LED 32 segmenti: `#FF2E22 -> #FFB838` (emissive `3.2`), vetri spenti `#181514` |
| **MAT_08** | Retro Carta + Oro Foil | Unique 3:4 (`UV 0..1`) | `#1B1C1E` | `0.0 / 0.94` | `0.86 / 0.22` | Cartoncino fibra ultra-opaco + cornice foil oro `#C8A458` lucida metallica |

---

## 5. ILLUMINAZIONE, CAMERA & POST-PROCESSING
* **Ambiente / Pavimento**: Pavimento architettonico scuro in piastrelle opache antracite (`#0E0F11`, roughness `0.62`, leggera specularità radente per raccogliere il riflesso della barra LED frontale).
* **Key Light Principale**: Spotlight morbido dall'alto-centro leggermente arretrato (temperatura calda `3800K–4200K`, morbido falloff radiale) puntato sul quadrante centrale `MAT_06` e sulla targa in ottone `MAT_03`, così il metallo centrale brilla mentre gli angoli restano drammatici.
* **Luci Locali / Emissive**:
  * Area/Rect light deboli rosse (`#FF2E24`) sopra il deck P1 e blu (`#2E8BFF`) sopra il deck P2 per simulare il rimbalzo dei circuiti sui pannelli crema `MAT_02`.
* **Tone Mapping & Post-FX**:
  * **ACES Filmic Tone Mapping** (fondamentale per non bruciare il rosso/ambra dei LED e mantenere l'oro/ottone realistico).
  * **Bloom**: selettivo (threshold `1.0`, intensity `0.30–0.40`, radius medio) che si attiva solo sullo slot selezionato, sulle barre laterali e sulla barra LED frontale.
  * **SSR / Riflessi Planari**: leggeri sui vetri fumé degli slot (`MAT_04`, `MAT_05`) e sul metallo spazzolato.
* **Camera Reference**: Posizione frontale sopraelevata a circa `42°–48°` di inclinazione, FOV `32°–38°` (teleobiettivo moderato per ridurre la distorsione prospettica del tavolo).
