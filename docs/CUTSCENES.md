# MITICI — Mini-cutscene d'entrata (playbook)

> Un personaggio **mitico** non "appare": **entra in scena**. Ogni Mitico ha la sua mini-cutscene dedicata,
> 4.6–6.6 secondi di regia vera — inquadrature, tagli, ralenti, il personaggio gigante nella foschia del caveau,
> il cut-in da picchiaduro, la sua battuta nei sottotitoli e il suo colpo iconico — che termina sulla lastra
> ferma sul piedistallo, sotto il faro, con la targa del titolo. È il momento più gasante della partita:
> due giocatori sul divano devono urlare quando esce.

File coinvolti:

| | |
|---|---|
| `src/vfx/cinematics/<id>.ts` | una cutscene per Mitico — il nome del file è il suo id (`mythicCinematicId` nel roster) e basta crearlo per registrarla; è scaricata a parte, quando il personaggio è nel mazzo — `CinematicDef` con `fn`, `title`, `subtitle`, `owner`, `titleAt` |
| `src/vfx/cutscene/` | **il kit di regia** condiviso: `cutscene(ctx, tl)`, `SHOT`, apparizione, cut-in, didascalie, flare |
| `src/vfx/choreo.ts` | mattoncini lastra: `reveal`, `enterFrom`, `settle`, `squash`, `rattle`, `impact`, `slabPoint` |
| `src/vfx/VFXManager.ts` | `FxScope`: particelle, mesh fx, luci, post, `ramp`, `dip`, `letterbox`, `sfx`… |
| `src/vfx/EntranceDirector.ts` | preludio (0.45 s), titolo a `titleAt`, chiusura e ripristino ambiente |

---

## 1. La forma: tre atti

Timeline della cutscene (tempo di timeline: hit-stop e ralenti lo allungano) — **4.6 … 6.6 s** + 0.45 s di preludio.

| Atto | Tempo tipico | Cosa succede |
|---|---|---|
| **I · PRESAGIO** | 0 → ~1.4 s | Il caveau sente arrivare qualcuno. Le bande cinemascope si chiudono, le luci muoiono o virano, **1–2 inquadrature insolite** (dettaglio, campo lungo, dal basso). Un segno *specifico* del personaggio prima di vederlo: un orologio che si ferma, una moneta che gira, un sussurro di piume nere, una foglia nel silenzio. La battuta iconica parte nei sottotitoli. |
| **II · MANIFESTAZIONE** | ~1.4 → ~4.0 s | Il potere in pieno, **2–4 inquadrature** con tagli netti. Il personaggio **appare gigante** nella foschia (apparizione) e/o la sua tecnica firma prende forma in 3D. **Cut-in** da picchiaduro nel momento d'attivazione (occhi, ghigno, pugno). Almeno un **ralenti** (speed ramp) sul picco. La sala reagisce: le lastre sul tavolo sobbalzano, levitano, si inclinano. |
| **III · HERO FRAME** | ultimi ~1.2–1.6 s | Il colpo si chiude sulla lastra che atterra/si forma al centro. **`heroFrame()`**: luce calda stretta, flare anamorfico, anello d'oro, mezzo respiro di freeze. La **targa del titolo** arriva qui (`titleAt`). Ultima inquadratura stabile che finisce su/vicino a `SHOT.mythic()`, poi `settle()`. |

Ritmo: **4–7 inquadrature** in totale, nessuna più lunga di ~1.6 s (tranne l'ultima). Alterna scale (campo
lungo ↔ dettaglio) e altezze (dal basso ↔ dall'alto). Un taglio ogni volta che cambia l'idea.

### Il quoziente "dedicato al personaggio"
Una cutscene è riuscita se, **senza leggere il titolo**, un fan riconosce il personaggio in 2 secondi.
Ogni cutscene deve contenere **almeno 3 citazioni specifiche** dell'opera (oggetti, pose, tecniche, frasi,
inquadrature famose, gag), messe in scena con mezzi in-engine. Evita l'effetto generico "esplosione colorata".
Esempi del livello atteso:
- *Saitama*: silenzio assoluto, una foglia secca che plana, l'inquadratura comica dal basso sulla testa lucida,
  poi un pugno che fa saltare TUTTE le lastre del tavolo e una scritta «OK.» — l'anticlimax è la battuta.
- *Dio*: «ZA WARUDO!» — la sala si inverte in seppia/verde, un orologio 3D si ferma, i coltelli sospesi a
  mezz'aria, ゴゴゴ in sovraimpressione, poi il rullo compressore… il tempo riparte in un colpo solo.
- *Gojo*: la benda che scivola, i Sei Occhi in cut-in, Viola Cava (Blu + Rosso) e l'Espansione del Dominio che
  rovescia il caveau in un vuoto bianco/nero.

**Riferimenti di qualità** (leggili prima di scrivere): `src/vfx/cinematics/domain-void.ts` (Gojo: Blu → Rosso →
Viola Cava → Espansione del Dominio, Sei Occhi sul cut-in) e `src/vfx/cinematics/one-punch.ts` (Saitama: foglia
nel silenzio → luci da ufficio → «SERIE SERIA» → il pugno che squarcia le nuvole → «OK.»).

Conserva i momenti migliori della sequenza attuale del file (sono già specifici e rifiniti): **ri-mettili in
scena** dentro le nuove inquadrature, allungali, aggiungi ciò che mancava. Non buttare via lavoro buono.

---

## 2. Il kit di regia — `src/vfx/cutscene`

```ts
import { cutscene, SHOT, orbit, dollyIn, shift, SLAB_POINT, PEDESTAL_POINT } from '../cutscene';

fn: (ctx, tl) => {
  const c = cutscene(ctx, tl);
  c.begin();                                  // bande cinemascope + camera "ferma" (parallax/breathing bassi)
  c.blackout(0);                              // la sala si spegne
  c.shot(0, SHOT.establishing(), { to: SHOT.establishing({ dist: 9.5 }), hold: 1.0 });
  c.caption(0.25, { speaker: 'Satoru Gojo', line: 'In cielo e in terra, io solo sono il venerato.', original: '天上天下唯我独尊' });
  const a = c.apparition(0.4, { look: 'duotone', colorA: '#0A1430', colorB: '#BFEFFF', in: 0.8, hold: 1.6, out: 0.4 });
  c.shot(1.1, SHOT.sky(), { to: SHOT.sky({ pitch: -40 }), hold: 0.8, roll: 0.1, rollTo: -0.04 });
  c.cutIn(1.9, { focus: [0.5, 0.3], zoom: 0.16, label: 'MURYŌKŪSHO', sublabel: 'espansione del dominio' });
  c.ramp(2.6, 0.25, { in: 0.06, hold: 0.3, out: 0.3 });
  c.shot(3.4, SHOT.hero(), { to: SHOT.mythic(), hold: 1.5, roll: -0.1, rollTo: 0 });
  c.heroFrame(3.9);                           // e nel CinematicDef: titleAt: 3.9
  settle(ctx, tl, 5.2, 0.2);
}
```

### Camera
| | |
|---|---|
| `c.shot(t, from, { to?, hold?, ease?, roll?, rollTo?, dip? })` | **taglio netto** a `from`, poi movimento verso `to` in `hold` s (segue ralenti e hit-stop). `roll` = dutch angle (rad) |
| `c.move(t, to, dur, ease?)` | movimento continuo senza taglio |
| `c.roll(t, rad, dur?)` · `c.dip(t, {close,hold,open})` · `c.wipe(t, {dir,color})` | dutch · blink nero · tendina a pannello (ritorna l'istante di copertura totale: taglia lì) |
| `SHOT.*` | `mythic` (posa finale) · `establishing` · `hero` (dal basso) · `closeUp` · `extreme([x,y])` (punto della lastra) · `profile(±1)` · `worm` · `crane` (dall'alto) · `overTable(±1)` (sopra la fila di P1/P2) · `sky` (verso l'alto) · `reverse` (dietro il piedistallo) |
| `orbit({yaw,pitch,dist,target,fov})` | posa libera attorno a un punto (yaw 0 = lato giocatori +z, +90 = lato P2) · `dollyIn(p, k)` · `shift(p, dx,dy,dz)` · `lerpPose(a,b,t)` |

Geometria: piano del tavolo y≈0, disco del piedistallo y=0.3, lastra a riposo (0, 1.42, −0.55), lastra 1.0×1.6.
Slot P1 a x∈[−7.6,−1.7], P2 a x∈[1.7,7.6]. Non scendere sotto y≈0.25 sopra il tavolo, non uscire dalla stanza
(|x|<12, z<12). L'ultima inquadratura deve finire su `SHOT.mythic()` o vicino: il director poi porta la camera
alla posa di gioco. Non lasciare il roll ≠ 0 alla fine (il director lo azzera comunque).

### Il personaggio in scena
| | |
|---|---|
| `c.apparition(t, { look, at, height, colorA, colorB, from, in, hold, out, rise, scaleFrom, opacity, facing, mirror, feather, cutout })` | **il ritratto gigante nella foschia** (default dietro il piedistallo, alto 5.2). `look`: `'duotone'` (poster editoriale, ombre→A luci→B), `'ink'` (stencil a due toni), `'hologram'` (scanline additive), `'spectral'` (fantasma di luce). Dissolvenza con bordo bruciato in B, `from`: `'up'/'down'/'center'/'noise'`. Il handle espone uniform da animare: `reveal`, `opacity`, `intensity`, `glitch` (strappi), `warp` (increspature), `negative`, `colorA`, `colorB`, e `mesh` (posizione/scala). `cutout` (default true) rispetta l'alfa del ritratto: un ritratto scontornato diventa una silhouette. Profondità sicura `z` ≈ −3.6…−3.9 (oltre −3.9 finisce dietro il muro di fondo). |
| `c.cutIn(t, { focus, zoom, label, sublabel, from, y, height, slant, look, colorA, colorB, labelFont, in, hold, out, seed })` | **cut-in da picchiaduro**: banda inclinata con il crop del ritratto, scie di velocità, scritta enorme. **`focus` = [x, y] frazione dell'immagine da in alto a sinistra** sul punto da inquadrare (tra gli occhi): **aprilo e calibralo** su `public/assets/portraits/<id>.webp` (leggi l'immagine con Read) e dichiaralo con `cutscene(ctx, tl, { calibrated: 'canonical' })`: senza, il kit legge fuoco, zoom, `toWindow` e `geom` nel taglio dei vecchi file 640×768 su cui sono state tarate le cinematiche esistenti (`cutscene/legacy.ts`). `zoom` = frazione dell'altezza immagine visibile (0.12 occhi, 0.3 volto intero). Ritorna la banda con `window`, `art`, `geom` e `toWindow(x, y)` (punto dell'immagine → px nella finestra, prima dello zoom 1.22→1.04 dell'arte attorno al centro) per aggiungere bagliori sugli occhi ecc. |
| `c.caption(t, { line, speaker?, original?, hold?, cps?, bar? })` | **sottotitolo** battuto a macchina nella banda inferiore: la battuta iconica (in italiano; l'originale — kanji, inglese — in `original`). Max ~60 caratteri. Ritorna la durata. |
| `c.stamp(t, { text, x, y, size, rotate, color, hollow, font, enter, hold, out, blend })` | scritta cinetica a tutto schermo («OK.», «ゴゴゴ», «WRYYY», onomatopee). `font`: `'syne' 'display' 'archivo' 'mono' 'cjk' 'serif'` · `enter`: `'slam' 'pop' 'wipe' 'fade'` |
| `c.focusLines(t, { color, inner, density, opacity, in, hold, out, blend })` | linee di concentrazione manga (集中線) che ribollono |
| `c.flare(t, at, { color, width, height, intensity, in, out, peak })` | flare anamorfico orizzontale in un punto 3D |

### Sala, tempo, chiusura
| | |
|---|---|
| `c.begin({ letterbox?, duration? })` | **sempre a t=0** |
| `c.blackout(t, {ambience, exposure, key, duration})` · `c.lightsUp(t, …)` | sala al buio / luci in parte di nuovo su |
| `c.ramp(t, scale, { in, hold, out })` | **ralenti** (0.15–0.4) di coreografia, particelle e camera; `hold` omesso = resta finché non chiami un altro ramp. Ricorda: allunga la durata reale |
| `c.tableQuake(t, { height, tilt, duration, stagger })` | tutte le lastre del tavolo sobbalzano a onda dal piedistallo (anche `fx.jolt` segue ralenti e hit-stop). Le lastre sono corpi con un peso (`src/engine/Physics.ts`): salgono all'altezza chiesta, ricadono su uno spigolo, sbattono e tornano esatte nella sede; `fx.jolt(g, { …, from })` dice da che punto arriva il colpo (senza, dal centro del tavolo) |
| `c.heroFrame(t, { color?, freeze?, flare?, flareAt?, flareColor?, ring?, flash?, sweep? })` | **il frame eroico** (metti `titleAt` qui). `flash` (default 0.1) è un battito, non un lavaggio: alzalo solo su scene buie. Il flare di default corre sul bordo superiore della targa, mai sopra il ritratto |
| `c.letterbox(t, v, dur)` | bande (il director le riapre a fine entrata) |

E tutto l'`FxScope` (`ctx.fx`): `burst`, `stream`, `shockwave`, `slash`, `beam`, `pillar`, `sphere`, `bolt`,
`crack`, `ghost`, `trail`, `light`, `flash`, `post(key,…)` (`bloomStrength saturation vignette grain chroma
exposure invert shock edgeGlow letterbox`), `shake`, `shock` (onda rifrattiva a schermo), `edgeGlow`, `fov`,
`hitStop`, `ambience`, `key`, `haze`, `pedestalGlow`, `pedestalKick`, `jolt`, `sfx`, `add`/`track`/`onUpdate`
per mesh e shader TSL propri. E `src/vfx/signatures/kit.ts` (sprite su canvas, emblemi, parole 3D, prop solidi).

**Frammenti, colpi, risucchi** (simulati sulla GPU su computer; altrove restano sprite):
- uno `shard` con `blend: 'alpha'` è un sasso vero: rimbalza, rotola, resta sul tavolo. `solid: 'glass' | 'metal' |
  'print'` cambia materia, `solid: false` lo lascia uno sprite (petali, carta, piume). `crowd` moltiplica i pezzi
  (3 di base), `linger` dice per quanti secondi restano a terra;
- `gust(at, speed, radius)`: un colpo d'aria su tutto ciò che è sciolto. Una `shockwave` con `facing: 'y'` e raggio
  ≥ 1.4 lo dà da sola;
- `well(at, { radius, pull, swirl })`: un risucchio che dura; anima i suoi campi e chiudilo con `release()`;
- `crumble(fx, slab, …)` (`src/vfx/crumble.ts`): la lastra in pezzi, nei colori del suo ritratto.

### Titolo
Nel `CinematicDef` imposta **`titleAt`** (secondi di timeline) sul momento clou — di solito l'istante di
`heroFrame()`. Prima di allora l'HUD si ritira soltanto (modalità cinema). `title` è il nome della mossa (italiano
o originale, maiuscolo, corto), `subtitle` «Nome — battuta». Rispetta `owner` / `lineFits` già presenti.

---

## 3. Contratto (non negoziabile — l'audit del FX lab lo controlla)

- All'avvio la lastra è a riposo e **invisibile**: mostrala nella timeline (`reveal(ctx, tl, t)` /
  `tl.set(slab.group, { visible: true }, t)`).
- La timeline **finisce** con `slab.group` esattamente a `ctx.rest` (posizione, rotazione, scala 1) e
  `slab.body` all'identità: chiudi con `settle(ctx, tl, T, dur)`.
- Tutto passa dallo scope `fx` (mesh, materiali, luci, suoni, tween, hook per-frame), gli spawn temporizzati
  con `tl.call(() => …, [], t)`. **Mai** luci aggiunte alla scena (usa `fx.light`, max 4 in pool), **mai
  allocazioni negli hook per-frame**. Le lastre del tavolo vanno riportate dove erano (`fx.jolt` lo fa).
- **Ogni cosa esce di scena da sé** entro `T_settle`: 1,6 s dopo la fine lo scope toglie tutto, e ciò che si vede
  ancora sparisce di colpo. L'audit conta gli oggetti, non sa se si vedono: controlla anche dalla camera di gioco
  (`idle`), che guarda più dall'alto e oltre il bordo del tavolo. Un materiale con `depthWrite` a opacità 0 copre
  ancora ciò che ha dietro: spegnilo con `visible: false`.
- **Audio**: solo SFX reali già presenti — chiavi di `src/config/sfxManifest.ts`:
  `vfx_slash vfx_impact vfx_glitch vfx_flame vfx_frost vfx_shadow vfx_cosmic vfx_lightning vfx_halftone vfx_aura
  vfx_stealth vfx_mech · mythic_void mythic_timestop mythic_snap mythic_coin mythic_laser mythic_drill mythic_punch
  mythic_wings mythic_portal mythic_glass mythic_thunder mythic_charge mythic_rumble mythic_sword_draw mythic_star
  mythic_explosion · card_whoosh card_place clash_hit clash_crack clash_standoff stat_tick round_win synergy_link
  sudden_death match_showdown_intro ui_click ui_hover ui_swap ui_reroll rarity_rare rarity_epic` (qualsiasi chiave del
  manifest è valida). Varia `rate` (0.5–1.6), `volume`, `delay`,
  `offset`, `duration` per ricavarne suoni nuovi. Nessun synth, nessuna musica. Il `character.vfx.sfxKey`
  suona nel momento firma. Sotto c'è il tema musicale del personaggio (il director lo abbassa): lascia
  respirare il mix, niente muro di 15 suoni simultanei.
- Durata timeline 4.6–6.6 s (`h.duration` nel lab, senza contare i ralenti). Skippabile in ogni istante:
  l'audit ripete l'entrata e la salta a metà.
- Prestazioni: niente post-process nuovi, niente texture enormi (canvas ≤ 1024 px), ≤ ~2000 particelle per
  burst importante (i pool sulla CPU del telefono ne reggono così; su computer `crowd` ne aggiunge), geometrie leggere (instancing per gli sciami). Lo `ShaderGate` compila i materiali nuovi in
  asincrono (un oggetto nuovo può apparire qualche frame dopo): crea i materiali **in fase di build**, non a metà.
- `prefers-reduced-motion`: flash e shake sono già attenuati dal motore; non serve altro.
- Testi a schermo in **italiano** (la lingua del gioco); i nomi delle tecniche possono restare originali.

---

## 4. Verifica (FX lab headless)

Dev server condiviso già attivo su `http://127.0.0.1:5173` (non avviarne un altro, non fermarlo).

```bash
# typecheck (filtra sul tuo file: altri file possono essere in modifica in parallelo)
npx tsc --noEmit -p tsconfig.json 2>&1 | grep 'cinematics/<id>' || echo OK

# fotogrammi a istanti scelti (ms dall'inizio, preludio incluso) + contact sheet + audit di contratto
node scripts/fx-snap.cjs cine:<id> /tmp/fx/<id> 400,900,1500,2100,2700,3300,3900,4500,5100,5800
#   --no-audit per le iterazioni intermedie (più veloce); l'audit finale deve dare errors: [] e problems: []
#   cine:<id>@<characterId> prova la cutscene con un altro personaggio
```

Guarda il contact sheet (`<outdir>/cine_<id>-sheet.png`, leggilo con Read) e i singoli fotogrammi. Chiediti:
ogni inquadratura è leggibile? il personaggio si riconosce subito? il cut-in inquadra davvero gli occhi? niente
camera dentro il tavolo, niente schermo vuoto o bianco per più di un istante, niente elementi rimasti a fine
corsa? Il rendering headless è WebGL2/SwiftShader: lento ma fedele.

---

## 5. Lezioni dal campo (43 cutscene)

- **Il tempo dei segni di cattura è reale**: ramp e hit-stop allungano la riproduzione (anche +0.5 s a fine
  sequenza). Sposta i segni di conseguenza.
- **Overlay e ramp**: cut-in, didascalie e timbri vivono sulla timeline, quindi un `c.ramp` li rallenta. Falli
  uscire prima del ramp o accorcia gli `hold`.
- **Shader custom**: usa `fx.vfx.simTime` come orologio (rallenta con ramp e hit-stop), non il `time` di TSL.
- **`c.apparition` con `rise`/`scaleFrom`** possiede posizione Y e scala per tutta la vita: per ri-inquadrare la
  figura tra due shot scrivi i tuoi tween e lascia fuori quelle opzioni.
- **Look dell'apparizione**: `'ink'` vuole ritratti ad alto contrasto; `'duotone'` è la scelta sicura per volti a
  mezzi toni; i look additivi su ritratti con sfondo chiaro diventano un alone.
- **Subito dopo `c.shot()`** la camera è ancora quella dello shot precedente fino al frame successivo: orienta le
  mesh verso la camera in un `onUpdate`, non nello stesso `tl.call`.
- **Flare e cut duri**: i flare ignorano la profondità e guardano la camera; un flare che sta ancora sfumando dopo
  un taglio lava lo shot successivo.
- **Prop vicino alla camera** devono partire nascosti: il preludio di 0.45 s porta la camera alla posa mitica.
