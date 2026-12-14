import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  floor,
  dot,
  hash,
  step,
  clamp,
  length,
  luminance,
  max,
  mix,
  smoothstep,
  sqrt,
  texture,
  instancedBufferAttribute,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, settle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, dollyIn, el, legacyScale, legacySlab } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  DETERMINAZIONE — Chara (Undertale), the genocide ending                ~6.1 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  The vault is hijacked by the game itself: a 24 fps sprite clock, every 2D element built from square pixels on
 *  one lattice (the SOUL's), every bitmap hand-painted and nearest-filtered. The story is the genocide ending:
 *  «Greetings. I am Chara.» → ERASE / DO NOT → «SINCE WHEN WERE YOU THE ONE IN CONTROL?» → the knife → 9999999.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.80  «I FIORI D'ORO»  High 3/4 close on the pedestal, the vault in darkness: a single shaft of warm
 *                light falls on a bed of golden flowers (pixel buttercups — the flowers of Mt. Ebott where every
 *                fallen child lands, the flowers that killed Chara). Silence, a breath of wind, the flowers sway.
 *                The red SOUL blinks in out of the flowerbed (encounter ticks), rises, the camera tilting up with
 *                it… BA-DUM: one heartbeat, the pedestal throbs red.
 *  S2 0.80–1.82  «* SALVE. SONO CHARA.»  *clack* — the lights die on the same frame and the BATTLE SCREEN eats the
 *                frame (screen-locked void; the camera cuts, unseen, under it). The SOUL floats dead centre and
 *                beats harder (a dotted ring of pixels); a white-bordered dialogue box clicks open and types the
 *                opening line of the ending in a 5×7 pixel font, one blip per glyph.
 *  S3 1.82–3.08  «CANCELLA / NON FARLO»  The box flips to the ending's choice. The SOUL shrinks into the menu
 *                cursor and settles on NON FARLO (you said no)… then it is DRAGGED, struggling pixel by pixel, onto
 *                CANCELLA, which burns red. Caption: «Da quando saresti tu ad avere il controllo?». Cut-in from the
 *                left: Chara's face, eyes gone pitch black with red pupils, the grin widened (the ending's
 *                "creepy face"), «CANCELLA». The SOUL is yanked back to the centre; silence; it flinches.
 *
 *  II · MANIFESTAZIONE
 *  S4 3.00–3.82  «IL COLTELLO»  SLASH — the Real Knife's red crescent wipes the frame in six sprite frames, through
 *                the SOUL: the SOUL splits (broken-heart sprite), hit-stop, the void itself is cut along a stair-
 *                stepped red-hot seam and TEARS — SPEED RAMP 0.3 — its halves flung apart on the sprite clock,
 *                revealing the vault low and dutch, drowned in red: the golden flowers blasted to petals, every
 *                table slab jumping. The SOUL SHATTERS (sfxKey mythic_glass); its 140 pixels hang on the glass.
 *                Giant red damage digits 9 9 9 9 9 9 9 drop and bounce; the battle stat line counts LV 1 → 20.
 *  S5 3.82–4.70  «CANCELLA»  Hard cut to a wide, low shot of the whole vault: CHARA materialises, enormous,
 *                behind the pedestal — a custom pixel-block apparition built on the portrait's own 19-px art grid,
 *                cells popping in from the floor with white sparks, rows tearing sideways. The eyes go black, the
 *                pupils ignite red. Then the world is ERASED: black cells eat the frame from the edges inward
 *                (a red rim of dying cells), the giant last. Only the SOUL's floating pixels remain.
 *
 *  III · HERO FRAME
 *  S6 4.70–6.10  In the void, the SOUL's pixels fly off the glass and lock into a 10×16 mosaic in the slab's place,
 *                bottom row first. One white frame, a thud — HERO FRAME + title at 5.20 — and the world is REBUILT
 *                from the slab outwards ("lo rifai?"), cell by cell, the vault lit again. The mosaic dissolves row
 *                by row as Undertale dust, revealing the slab; Chara's eyes blink red twice; a three-step sprite
 *                hop; the camera drifts down to the mythic pose. settle 5.90 → 6.10.
 *
 *  Source nods: the golden flowers · the red SOUL, encounter blinks and heartbeat · the battle dialogue box and
 *  its typing blips («* Salve. Sono Chara.» — "Greetings. I am Chara.") · ERASE / DO NOT with the SOUL as menu
 *  cursor, taken out of your control · «SINCE WHEN WERE YOU THE ONE IN CONTROL?» and the creepy face · the Real
 *  Knife's red slash and the screen-filling 9999999 damage · LV (LOVE) 20 with Undertale's HP curve · the world
 *  erased and remade · dust.
 *
 *  Sound (sparse; Chara's theme plays underneath): wind breath · encounter ticks · heartbeats (card_place low) ·
 *  clack · typing blips · menu click · glitch drag · whoosh + sting under the cut-in · vfx_slash · clash_crack ·
 *  clash_hit + rumble · mythic_glass (signature) · stat ticks · glitch + rumble (the giant) · mythic_void (erase) ·
 *  card_place thud · dust whisper · eye glint.
 *
 *  Layers: the battle void is a lens-locked plate at renderOrder 20, the erase plate at 21, sprites above with
 *  depthTest off; the pixel swarm is simulated in world space so its pixels can fly from the glass onto the slab.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette: black, red, white, yellow accent */
const RED = '#FF1E1E';
const RED_DEEP = '#B3121B';
const RED_HOT = '#FF6A4D';
const WHITE = '#FFFFFF';
const YELLOW = '#FFF200';
const INK = '#140000';
const GOLD = '#FFD62E';
const SHAFT = '#FFE6A8';

/* ── beats (timeline seconds; the director's 0.45 s prelude comes before 0) ─────────────────── */
// S1 — the golden flowers
const T_SOUL = 0.34;
const BLINKS: readonly (readonly [number, number])[] = [
  [0.34, 1],
  [0.375, 0],
  [0.41, 1],
  [0.445, 0],
  [0.48, 1],
];
const T_BEAT0 = 0.64;
// S2 — the battle screen
const T_BLACK = 0.8;
const T_BEAT1 = 0.9;
const T_BOX = 0.98;
const T_TYPE = 1.04;
const CHAR_DT = 0.032;
// S3 — the choice
const T_MENU = 1.82;
const T_CAPTION = 1.9;
const T_DRAG = 2.08;
const T_YANK = 2.3;
const T_CUTIN = 2.4;
const T_RETURN = 2.52;
const T_FLINCH = 2.9;
// S4 — the knife
const T_SLASH = 3.0;
const T_SPLIT = 3.05;
const T_TEAR = 3.08;
const T_SHATTER = 3.18;
const T_DIGITS = 3.22;
const T_LV = 3.3;
const T_DIG_OUT = 3.68;
const T_STAT_OUT = 3.7;
// S5 — the giant, the erasure
const T_S5 = 3.82;
const T_CREEP = 4.14;
const T_ERASE = 4.26;
const ERASE_DUR = 0.42;
// S6 — rebuilt
const T_S6 = 4.7;
const T_GATHER = 4.72;
const T_COMPLETE = 5.16;
const T_HERO = 5.2;
const T_REBUILD = 5.18;
const T_DISS = 5.22;
const ROW_DT = 0.012;
const T_EYES = 5.48;
const T_HOP = 5.6;
const T_SETTLE = 5.9;
const T_END = 6.1;

/** The sprite clock every pixel element moves on. */
const FPS = 24;
/** One white frame (mosaic complete / a row about to dissolve). */
const FLASH = 0.034;

/* ── screen space: rig-local units are half screen heights (y ∈ ±1, x ∈ ±aspect) ─────────── */
/** Rig depth in front of the lens (world units). */
const S = 2.5;
/** One SOUL pixel — the lattice everything on screen snaps to. */
const PX = 0.03;
/** The SOUL / centre of the cut. */
const C0 = { x: 0, y: -0.05 } as const;
/** The cut: top-left → bottom-right, through the SOUL; NRM is its upper normal. */
const DIR = new THREE.Vector2(1, -0.42).normalize();
const NRM = new THREE.Vector2(-DIR.y, DIR.x);
const VOID_W = 8;
const VOID_H = 4.6;
/** How far each half of the darkness is flung (clears the frame up to ~21:9). */
const OPEN = 2.4;
const OPEN_DUR = 0.34;

/* dialogue box (three pages: the line, the choice, the choice with ERASE burning) — one text pixel = TPX */
const TPX = 0.012;
const LINE = '* Salve. Sono Chara.';
const BOX_W = 150;
const BOX_H = 21;
const TEXT_X = 8;
const TEXT_Y = 7;
/** Above the letterbox bar (which covers y < −0.744). */
const BOX_Y = -0.5;
const OPT_A = 'CANCELLA';
const OPT_B = 'NON FARLO';
const HEART_A = 13;
const HEART_B = 83;
const OPT_A_X = 22;
const OPT_B_X = 92;
/** Screen position of the menu cursor slots (centre of the heart). */
const CUR_A = { x: (HEART_A - BOX_W / 2) * TPX, y: BOX_Y };
const CUR_B = { x: (HEART_B - BOX_W / 2) * TPX, y: BOX_Y };
/** SOUL scale as a menu cursor (16 px heart → ~7 text pixels). */
const CUR_S = 0.22;

/* battle stat line */
const ST_W = 172;
const ST_H = 11;
const STAT_Y = -0.62;
const LV_STEPS: readonly number[] = [1, 2, 4, 6, 9, 12, 15, 17, 19, 20];

/* damage digits */
const DIGITS = 7;
const DPX = 0.03;
const DIG_DX = 0.19;
const DIG_STAGGER = 0.03;
const Y_BASE = 0.36;
const Y_TOP = 1.16;
const DIG_G = 34;
const DIG_E = 0.35;
const DIG_TF = Math.sqrt((2 * (Y_TOP - Y_BASE)) / DIG_G);
const DIG_V1 = DIG_E * DIG_G * DIG_TF;
const DIG_TB = (2 * DIG_V1) / DIG_G;

/* the slash sprite */
const SL_W = 120;
const SL_H = 16;
const SL_LEN = 5.4;

/* the mosaic over the slab (slab-local, in front of the glass) */
const COLS = 10;
const ROWS = 16;
const CELL = 0.1;
const CELL_S = 0.102;
const CZ = 0.085;
const GDUR = 0.22;
/** Arc of a pixel flying onto the slab (world units). */
const LIFT = 0.22;

/* Chara's eyes on the slab portrait (slab-local, measured on the 640×768 sprite: 1×3 sprite pixels each) */
const EYE_L: readonly [number, number] = [-0.148, 0.047];
const EYE_R: readonly [number, number] = [0.096, 0.047];
const EYE_SIZE: readonly [number, number] = [0.048, 0.146];

/*
 * The portrait (public/assets/portraits/chara.webp, 640×768, transparent background) is pixel art on a 19-column
 * grid of 33.68 px cells (22.8 rows). Eyes: column 6 and 11, rows 7–9. Mouth: corners (7,11) (10,11), bar
 * (8–9,12). Between the eyes: (0.474, 0.372) of the image.
 */
const ART_COLS = 19;
const ART_ROWS = 768 / (640 / 19);
const FACE_FOCUS: readonly [number, number] = [0.474, 0.435];

/* the giant: behind the pedestal, in the haze */
const GIANT_AT: readonly [number, number, number] = [0, 2.95, -3.5];
const GIANT_H = 4.9;

/* ── camera ────────────────────────────────────────────────────────────────────────────────── */
const BED: readonly [number, number, number] = [0, 0.42, -0.55];
const CAM_BED_A = orbit({ target: [0, 0.5, -0.55], yaw: 22, pitch: 33, dist: 2.75, fov: 36 });
const CAM_BED_B = orbit({ target: [0, 0.74, -0.55], yaw: 12, pitch: 24, dist: 2.3, fov: 36 });
const CAM_TEAR: CameraPose = { position: [-0.95, 1.6, 3.55], target: [0.05, 1.38, -0.55], fov: 46 };
const CAM_WIDE_A = orbit({ target: [0, 2.5, -3.0], yaw: 5, pitch: -6, dist: 8.4, fov: 50 });
const CAM_WIDE_B = orbit({ target: [0, 2.6, -3.0], yaw: 1, pitch: -5, dist: 7.5, fov: 50 });
const CAM_REBUILD: CameraPose = { position: [0, 2.55, 4.15], target: [0, 1.48, -0.55], fov: 37 };

/* ── the sprite world ──────────────────────────────────────────────────────────────────────── */

/** The SOUL, 16×13, 140 pixels. */
const SOUL: readonly string[] = [
  '..####....####..',
  '.######..######.',
  '################',
  '################',
  '################',
  '################',
  '.##############.',
  '..############..',
  '...##########...',
  '....########....',
  '.....######.....',
  '......####......',
  '.......##.......',
];

/** A golden flower (Mt. Ebott's buttercups), 11×15: Y outline, y petal, O ring, o heart, G stem. */
const FLOWER: readonly string[] = [
  '....YYY....',
  '..YYyyyYY..',
  '.YyyyyyyyY.',
  'YyyyOOOyyyY',
  'YyyOoooOyyY',
  'YyyOoooOyyY',
  '.YyyOOOyyY.',
  '..YYyyyYY..',
  '....YGY....',
  '.....G.....',
  '..GG.G.....',
  '...GGG..GG.',
  '.....G.GG..',
  '.....GG....',
  '.....G.....',
];
const FLOWER_INK: Readonly<Record<string, string>> = { Y: '#C98A0E', y: '#FFD62E', O: '#E8901A', o: '#FFF08A', G: '#3DAA3F' };

/** A 5×7 pixel font: only the glyphs the sequence prints. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  a: ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####'],
  e: ['.....', '.....', '.###.', '#...#', '#####', '#....', '.###.'],
  h: ['#....', '#....', '#.##.', '##..#', '#...#', '#...#', '#...#'],
  l: ['.##..', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  n: ['.....', '.....', '#.##.', '##..#', '#...#', '#...#', '#...#'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  r: ['.....', '.....', '#.##.', '##..#', '#....', '#....', '#....'],
  v: ['.....', '.....', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  '*': ['.....', '..#..', '#.#.#', '.###.', '#.#.#', '..#..', '.....'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '..#..', '.#...'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
};

/** Paint `text` with the pixel font (6 px advance); returns the x after the last glyph. */
function paintText(g: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string): number {
  g.fillStyle = fill;
  let cx = x;
  for (let k = 0; k < text.length; k++) {
    const rows = GLYPHS[text.charAt(k)];
    if (rows)
      for (let r = 0; r < 7; r++) {
        const row = rows[r] ?? '';
        for (let c = 0; c < 5; c++) if (row.charAt(c) === '#') g.fillRect(cx + c, y + r, 1, 1);
      }
    cx += 6;
  }
  return cx;
}

function pixelCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return { c, g };
}

/** Nearest-filtered, unmipped: every canvas pixel stays a hard square however big it is drawn. */
function pixelTexture(fx: FxScope, c: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

function spriteMaterial(fx: FxScope, additive = false): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
  );
}

/* ── the darkness: one half of the void plate, cut along the slash on the pixel lattice ────── */
function makeVoidHalf(fx: FxScope, sign: 1 | -1, op: FU, edge: FU, red: CU, hot: CU): THREE.Mesh {
  const mat = spriteMaterial(fx);
  const p = uv().sub(0.5).mul(vec2(VOID_W, VOID_H));
  const pq = floor(p.div(PX)).add(0.5).mul(PX);
  // a ragged tear: the seam steps up/down every two pixels (identical in both halves: they interlock)
  const along = dot(pq, vec2(DIR.x, DIR.y));
  const jag = hash(floor(along.div(PX * 2)).add(31.0)).sub(0.5).mul(PX * 2.4);
  const d = dot(pq, vec2(NRM.x, NRM.y)).add(jag);
  const ad = abs(d);
  const band = step(ad, PX * 2.6);
  const core = step(ad, PX * 1.1);
  mat.colorNode = red.mul(band.mul(1.5)).add(hot.mul(core.mul(1.1))).mul(edge);
  mat.opacityNode = step(0.0, d.mul(sign)).mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(VOID_W, VOID_H), mat);
  mesh.position.set(C0.x, C0.y, -1);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return mesh;
}

/* ── ERASE: the world eaten by black cells from the edges in; REBUILD: given back from the centre out ── */
interface Erase {
  mesh: THREE.Mesh;
  erase: FU;
  rebuild: FU;
}

function makeErase(fx: FxScope): Erase {
  const erase = uniform(0);
  const rebuild = uniform(0);
  const red = uniform(new THREE.Color(RED));
  const mat = spriteMaterial(fx);
  const CQ = PX * 2;
  const p = uv().sub(0.5).mul(vec2(VOID_W, VOID_H));
  const cell = floor(p.div(CQ));
  const cc = cell.add(0.5).mul(CQ);
  const d = clamp(length(cc.mul(vec2(0.62, 1))).div(1.25), 0, 1);
  const h = hash(cell.x.mul(57.0).add(cell.y.mul(131.0)).add(913.0));
  // erasure: the outside goes first (each cell flares red for a frame before it dies)
  const tE = float(1).sub(d).mul(0.72).add(h.mul(0.28));
  const black = step(tE, erase);
  const rimE = step(tE, erase.add(0.045)).sub(black);
  // rebuild: the centre comes back first (each cell flashes white as it is given back)
  const tR = d.mul(0.72).add(h.mul(0.28));
  const back = step(tR, rebuild);
  const rimR = step(tR, rebuild.add(0.045)).sub(back).mul(black);
  const keep = float(1).sub(back);
  mat.colorNode = red.mul(rimE.mul(1.1)).add(vec3(1.5, 0.32, 0.22).mul(rimR));
  mat.opacityNode = max(black, rimE).mul(keep);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(VOID_W, VOID_H), mat);
  mesh.position.set(C0.x, C0.y, -1.02);
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, erase, rebuild };
}

/* ── dialogue box: three stacked pages, the first revealed glyph by glyph ─────────────────── */
interface Box {
  mesh: THREE.Mesh;
  op: FU;
  cursor: FU;
  page: FU;
}

function paintHeart(g: CanvasRenderingContext2D, x: number, y: number): void {
  // a 7×6 outline slot where the SOUL-cursor lands (drawn dim: the real SOUL sits on top)
  const H = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
  g.fillStyle = '#2A0000';
  for (let r = 0; r < H.length; r++) for (let c = 0; c < 7; c++) if ((H[r] ?? '').charAt(c) === '#') g.fillRect(x + c, y + r, 1, 1);
}

function makeBox(fx: FxScope): Box {
  const { c, g } = pixelCanvas(BOX_W, BOX_H * 3);
  for (let k = 0; k < 3; k++) {
    const y0 = k * BOX_H;
    g.fillStyle = '#000000';
    g.fillRect(0, y0, BOX_W, BOX_H);
    g.fillStyle = WHITE;
    g.fillRect(0, y0, BOX_W, 2);
    g.fillRect(0, y0 + BOX_H - 2, BOX_W, 2);
    g.fillRect(0, y0, 2, BOX_H);
    g.fillRect(BOX_W - 2, y0, 2, BOX_H);
    if (k === 0) paintText(g, LINE, TEXT_X, y0 + TEXT_Y, WHITE);
    else {
      paintHeart(g, HEART_A - 3, y0 + TEXT_Y + 1);
      paintHeart(g, HEART_B - 3, y0 + TEXT_Y + 1);
      paintText(g, OPT_A, OPT_A_X, y0 + TEXT_Y, k === 2 ? RED : WHITE);
      paintText(g, OPT_B, OPT_B_X, y0 + TEXT_Y, k === 2 ? '#7A7A7A' : WHITE);
    }
  }
  const map = pixelTexture(fx, c);
  const op = uniform(0);
  const cursor = uniform(TEXT_X / BOX_W);
  const page = uniform(0);
  const gain = uniform(1.15);
  const mat = spriteMaterial(fx);
  const q = uv();
  const sv = q.y.add(float(2).sub(page)).div(3);
  const tex = texture(map, vec2(q.x, sv));
  // page 0: the text band right of the typewriter cursor is drawn as the (black) interior
  const vTop = 1 - TEXT_Y / BOX_H;
  const vBot = 1 - (TEXT_Y + 7) / BOX_H;
  const hidden = step(cursor, q.x).mul(step(vBot, q.y)).mul(step(q.y, vTop)).mul(step(page, 0.5));
  mat.colorNode = tex.rgb.mul(float(1).sub(hidden)).mul(gain);
  mat.opacityNode = tex.a.mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BOX_W * TPX, BOX_H * TPX), mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  return { mesh, op, cursor, page };
}

/* ── the battle stat line: CHARA  LV n  HP [bar] hp/hp (redrawn on every LV step) ─────────── */
interface Stat {
  mesh: THREE.Mesh;
  op: FU;
  draw: (lv: number) => void;
}

function makeStat(fx: FxScope): Stat {
  const { c, g } = pixelCanvas(ST_W, ST_H);
  const tex = pixelTexture(fx, c);
  const draw = (lv: number): void => {
    g.clearRect(0, 0, ST_W, ST_H);
    g.fillStyle = '#000000';
    g.fillRect(0, 0, ST_W, ST_H);
    let x = paintText(g, 'CHARA', 2, 2, WHITE) + 12;
    x = paintText(g, 'LV', x, 2, WHITE) + 6;
    paintText(g, String(lv), x, 2, lv >= 20 ? RED : lv > 1 ? YELLOW : WHITE);
    x += 24;
    x = paintText(g, 'HP', x, 2, WHITE) + 5;
    // Undertale's curve: max HP 16 + 4·LV, 99 at LV 20 — and the bar grows with it
    const hp = lv >= 20 ? 99 : 16 + 4 * lv;
    const bar = Math.max(6, Math.round(hp * 0.3));
    g.fillStyle = YELLOW;
    g.fillRect(x, 2, bar, 7);
    paintText(g, `${hp}/${hp}`, x + bar + 6, 2, WHITE);
    tex.needsUpdate = true;
  };
  draw(1);
  const px = texture(tex);
  const op = uniform(0);
  const gain = uniform(1.15);
  const mat = spriteMaterial(fx);
  mat.colorNode = px.rgb.mul(gain);
  mat.opacityNode = px.a.mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(ST_W * TPX, ST_H * TPX), mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  return { mesh, op, draw };
}

/* ── giant damage digits: one outlined '9', seven meshes, one material ─────────────────────── */
interface Digits {
  meshes: THREE.Mesh[];
  op: FU;
}

function makeDigits(fx: FxScope): Digits {
  const glyph = GLYPHS['9'] ?? [];
  const on = (x: number, y: number): boolean => (glyph[y] ?? '').charAt(x) === '#';
  const { c, g } = pixelCanvas(7, 9);
  for (let y = 0; y < 9; y++)
    for (let x = 0; x < 7; x++) {
      const gx = x - 1;
      const gy = y - 1;
      if (on(gx, gy)) g.fillStyle = RED;
      else if (on(gx - 1, gy) || on(gx + 1, gy) || on(gx, gy - 1) || on(gx, gy + 1) || on(gx - 1, gy - 1) || on(gx + 1, gy - 1) || on(gx - 1, gy + 1) || on(gx + 1, gy + 1))
        g.fillStyle = INK;
      else continue;
      g.fillRect(x, y, 1, 1);
    }
  const px = texture(pixelTexture(fx, c));
  const op = uniform(0);
  const gain = uniform(1.7);
  const mat = spriteMaterial(fx);
  mat.colorNode = px.rgb.mul(gain);
  mat.opacityNode = px.a.mul(op);
  const geo = new THREE.PlaneGeometry(7 * DPX, 9 * DPX);
  const meshes: THREE.Mesh[] = [];
  for (let j = 0; j < DIGITS; j++) {
    const m = new THREE.Mesh(j === 0 ? geo : geo.clone(), mat);
    m.position.set((j - (DIGITS - 1) / 2) * DIG_DX, Y_TOP, -1);
    m.renderOrder = 27;
    m.frustumCulled = false;
    meshes.push(m);
  }
  return { meshes, op };
}

/* ── the knife: a red pixel crescent with a white-hot core, wiped on in sprite frames ──────── */
interface Slash {
  mesh: THREE.Mesh;
  head: FU;
  tail: FU;
  gain: FU;
}

function makeSlash(fx: FxScope): Slash {
  const { c, g } = pixelCanvas(SL_W, SL_H);
  for (let x = 0; x < SL_W; x++) {
    const t = (x + 0.5) / SL_W;
    const th = Math.round(7.4 * Math.pow(Math.sin(Math.PI * t), 0.9));
    if (th <= 0) continue;
    const yc = 8 - Math.round(3 * Math.sin(Math.PI * t));
    const top = yc - Math.floor(th / 2);
    for (let k = 0; k < th; k++) {
      g.fillStyle = th >= 4 && k >= 1 && k <= th - 2 ? WHITE : RED;
      g.fillRect(x, top + k, 1, 1);
    }
  }
  const px = texture(pixelTexture(fx, c));
  const head = uniform(0);
  const tail = uniform(0);
  const gain = uniform(3);
  const mat = spriteMaterial(fx, true);
  const q = uv();
  mat.colorNode = px.rgb.mul(gain);
  mat.opacityNode = px.a.mul(step(q.x, head)).mul(step(tail, q.x));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SL_LEN, (SL_LEN * SL_H) / SL_W), mat);
  mesh.position.set(C0.x, C0.y, -1);
  mesh.rotation.z = Math.atan2(DIR.y, DIR.x);
  mesh.renderOrder = 28;
  mesh.frustumCulled = false;
  return { mesh, head, tail, gain };
}

/* ── the golden flowers: an instanced bed of cylindrical-billboard pixel sprites ──────────── */
interface Bed {
  mesh: THREE.InstancedMesh;
  gain: FU;
  spots: { x: number; z: number; s: number; flip: number; ph: number }[];
}

function makeFlowerBed(fx: FxScope): Bed {
  const W = FLOWER[0]!.length;
  const H = FLOWER.length;
  const { c, g } = pixelCanvas(W, H);
  for (let r = 0; r < H; r++)
    for (let k = 0; k < W; k++) {
      const ink = FLOWER_INK[(FLOWER[r] ?? '').charAt(k)];
      if (!ink) continue;
      g.fillStyle = ink;
      g.fillRect(k, r, 1, 1);
    }
  const tex = texture(pixelTexture(fx, c));
  // a loose ring of flowers around the shaft, thicker in the middle (deterministic layout)
  const spots: Bed['spots'] = [];
  const N = 26;
  for (let i = 0; i < N; i++) {
    const a = i * 2.39996 + 0.4;
    const r = 0.12 + Math.sqrt((i + 0.5) / N) * 0.56;
    spots.push({ x: Math.cos(a) * r, z: Math.sin(a) * r * 0.85, s: 0.12 + ((i * 37) % 11) * 0.005, flip: i % 3 === 0 ? -1 : 1, ph: i * 1.7 });
  }
  const bright = new Float32Array(N * 4);
  spots.forEach((p, i) => {
    const d = Math.hypot(p.x, p.z);
    bright[i * 4] = Math.max(0.22, 1.2 - d * 1.6);
  });
  const bAttr = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(bright, 4), 'vec4');
  const gain = uniform(1);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
  mat.alphaTest = 0.5;
  mat.colorNode = tex.rgb.mul(bAttr.x).mul(gain);
  mat.opacityNode = tex.a;
  const geo = new THREE.PlaneGeometry(1, H / W);
  geo.translate(0, H / W / 2, 0);
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, gain, spots };
}

/* ── the giant: Chara materialising on the portrait's own pixel grid ──────────────────────── */
interface Giant {
  mesh: THREE.Mesh;
  reveal: FU;
  op: FU;
  glitch: FU;
  creep: FU;
  tint: FU;
}

function makeGiant(fx: FxScope, map: THREE.Texture): Giant {
  const reveal = uniform(0);
  const op = uniform(1);
  const glitch = uniform(0);
  const creep = uniform(0);
  const tint = uniform(0.12);
  const time = fx.vfx.simTime;
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const q = uv();
  const row = floor(float(1).sub(q.y).mul(ART_ROWS));
  // rows of art pixels tear sideways by whole cells
  const tearH = hash(row.mul(13.0).add(floor(time.mul(14.0)).mul(7.0)));
  const shift = floor(tearH.sub(0.5).mul(glitch).mul(7.0).add(0.5)).mul(step(0.55, tearH));
  const col = floor(q.x.mul(ART_COLS)).add(shift);
  const su = col.add(0.5).div(ART_COLS);
  const sv = float(1).sub(row.add(0.5).div(ART_ROWS));
  const px = texture(map, vec2(su, sv));
  const inside = step(0.0, su).mul(step(su, 1.0));
  // cells pop in from the floor up, each with a white spark on its first frames
  const hc = hash(col.mul(31.7).add(row.mul(7.13)).add(3.0));
  const field = hc.mul(0.55).add(q.y.mul(0.45));
  const vis = step(field, reveal);
  const spark = vis.mul(step(reveal.sub(0.09), field));
  // the creepy face: eye sockets pitch black (2 cells wide), pupils burning red, the grin widened
  const isCol = (cx: number) => step(abs(col.sub(cx)), 0.5);
  const inRows = (r0: number, r1: number) => step(r0 - 0.5, row).mul(step(row, r1 + 0.5));
  const socket = isCol(5).add(isCol(6)).add(isCol(12)).add(isCol(11)).mul(inRows(7, 9));
  const pupil = isCol(6).add(isCol(11)).mul(inRows(8, 8));
  // (the art's own mouth cells included, so the grin is one solid black shape, as on the cut-in)
  const grin = isCol(6).add(isCol(7)).add(isCol(10)).add(isCol(11)).mul(inRows(11, 11)).add(step(6.5, col).mul(step(col, 10.5)).mul(inRows(12, 12)));
  const black = clamp(socket.add(grin), 0, 1).mul(creep);
  const lum = luminance(px.rgb);
  const redMap = vec3(lum.mul(1.25).add(0.04), lum.mul(0.16), lum.mul(0.13));
  const lifted = mix(px.rgb, sqrt(px.rgb), 0.45);
  const base = mix(lifted, redMap, tint).mul(1.05);
  const eyed = mix(base, vec3(0, 0, 0), black);
  const burnt = mix(eyed, vec3(4.2, 0.25, 0.15), pupil.mul(creep));
  // a one-cell glowing red outline around the whole sprite (the hair reads against the dark)
  const aAt = (dc: number, dr: number) => texture(map, vec2(col.add(dc + 0.5).div(ART_COLS), float(1).sub(row.add(dr + 0.5).div(ART_ROWS)))).a;
  const nA = max(max(aAt(1, 0), aAt(-1, 0)), max(aAt(0, 1), aAt(0, -1)));
  const solid = step(0.5, px.a);
  const outline = step(0.5, nA).mul(float(1).sub(solid));
  mat.colorNode = mix(burnt, vec3(2.6, 0.12, 0.08), outline).add(vec3(1.6, 1.4, 1.3).mul(spark));
  const foot = smoothstep(0.0, 0.16, q.y);
  mat.opacityNode = max(px.a, outline).mul(vis).mul(inside).mul(foot).mul(op);
  const width = GIANT_H * (640 / 768);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, GIANT_H), mat);
  mesh.position.set(GIANT_AT[0], GIANT_AT[1], GIANT_AT[2]);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, reveal, op, glitch, creep, tint };
}

/* ── the pixel swarm: SOUL + beat ring + slash debris, one instanced quad each ────────────── */
interface Pix {
  /** 0 SOUL, 1 beat ring, 2 slash debris */
  kind: number;
  hx: number;
  hy: number;
  side: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  grav: number;
  drag: number;
  t0: number;
  die: number;
  cell: number;
  cx: number;
  cy: number;
  row: number;
  gT: number;
  cap: boolean;
  wx: number;
  wy: number;
  wz: number;
  ws: number;
  r: number;
  g: number;
  b: number;
  gain: number;
}

const newPix = (kind: number): Pix => ({
  kind,
  hx: 0,
  hy: 0,
  side: 1,
  x0: 0,
  y0: 0,
  vx: 0,
  vy: 0,
  grav: 0,
  drag: 0,
  t0: 0,
  die: Infinity,
  cell: -1,
  cx: 0,
  cy: 0,
  row: 0,
  gT: Infinity,
  cap: false,
  wx: 0,
  wy: 0,
  wz: 0,
  ws: 0,
  r: 1,
  g: 0,
  b: 0,
  gain: 1,
});

const N_RING = 20;
const N_DEBRIS = 48;
const N_DEBRIS_CELLS = 20;
const RINGS: readonly (readonly [t: number, dur: number, r0: number, r1: number])[] = [[T_BEAT1, 0.26, 0.34, 0.86]];
/** World size of one SOUL pixel while the SOUL is a sprite in the 3D world (S1). */
const PXW = 0.019;

/* scratch (no allocation in the frame loop) */
const _p = new THREE.Vector3();
const _w = new THREE.Vector3();
const _c = new THREE.Vector3();
const _sv = new THREE.Vector3();
const _rt = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qs = new THREE.Quaternion();
const _qf = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const snapX = (x: number): number => C0.x + (Math.round((x - C0.x) / PX - 0.5) + 0.5) * PX;
const snapY = (y: number): number => C0.y + Math.round((y - C0.y) / PX) * PX;

/** Damage digit height at age `a` (drop, one bounce, rest). */
function digitY(a: number): number {
  if (a < DIG_TF) return Y_TOP - 0.5 * DIG_G * a * a;
  const b = a - DIG_TF;
  if (b < DIG_TB) return Y_BASE + DIG_V1 * b - 0.5 * DIG_G * b * b;
  return Y_BASE;
}

const determination: CinematicDef = {
  id: 'determination',
  title: 'DETERMINAZIONE',
  subtitle: 'Chara — Cancelliamo questo mondo inutile e passiamo al prossimo.',
  owner: 'chara',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, colors, rest, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
    const cam = fx.camera;
    const sigKey = character.vfx.sfxKey || 'mythic_glass';
    const lamp = mixHex(colors.primaryHex, RED, 0.55);
    const pedHit = pedestalTop.clone().setY(pedestalTop.y + 0.02);

    /* ── build (everything starts invisible, so programs compile during the prelude) ─────── */
    const screen = fx.add(new THREE.Group());
    screen.name = 'determination-screen';

    const voidOp = uniform(0);
    const tearEdge = uniform(0);
    const uRed = uniform(new THREE.Color(RED));
    const uHot = uniform(new THREE.Color(WHITE));
    const upper = makeVoidHalf(fx, 1, voidOp, tearEdge, uRed, uHot);
    const lower = makeVoidHalf(fx, -1, voidOp, tearEdge, uRed, uHot);
    screen.add(upper, lower);

    const er = makeErase(fx);
    screen.add(er.mesh);

    const box = makeBox(fx);
    box.mesh.position.set(0, BOX_Y - C0.y, 0); // rides the lower half of the darkness
    lower.add(box.mesh);

    const stat = makeStat(fx);
    stat.mesh.position.set(0, STAT_Y, -1);
    screen.add(stat.mesh);

    const dig = makeDigits(fx);
    screen.add(...dig.meshes);

    const sl = makeSlash(fx);
    screen.add(sl.mesh);

    const bed = makeFlowerBed(fx);
    fx.add(bed.mesh);
    fx.track(bed.mesh);
    let bedAlive = true;

    const giant = makeGiant(fx, c.portrait.texture);
    fx.add(giant.mesh);

    // Chara's eyes, riding the slab (removed as soon as they are done)
    const eyeH = fx.glowMaterial({ color: RED, intensity: 2.6, opacity: 0 });
    const eyes = new THREE.Group();
    const eyeK = legacyScale(character.id);
    for (const e of [EYE_L, EYE_R]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(EYE_SIZE[0] * eyeK, EYE_SIZE[1] * eyeK), eyeH.material);
      const [ex, ey] = legacySlab(slab, e);
      m.position.set(ex, ey, 0.1);
      m.renderOrder = 29;
      m.frustumCulled = false;
      eyes.add(m);
    }
    fx.add(eyes, slab.body);

    /* pixel swarm */
    const pix: Pix[] = [];
    const cellsFree: number[] = [];
    const cellsRes: number[] = [];
    for (let i = 0; i < COLS * ROWS; i++) (i % 8 === 3 ? cellsRes : cellsFree).push(i);
    const tint = new THREE.Color();
    const paint = (p: Pix, hex: string, gain: number): void => {
      tint.set(hex);
      p.r = tint.r;
      p.g = tint.g;
      p.b = tint.b;
      p.gain = gain;
    };
    const assign = (p: Pix, idx: number | undefined): void => {
      if (idx === undefined) return;
      const cc = idx % COLS;
      const r = Math.floor(idx / COLS);
      p.cell = idx;
      p.cx = (cc - (COLS - 1) / 2) * CELL;
      p.cy = ((ROWS - 1) / 2 - r) * CELL;
      p.row = r;
      // the mosaic builds bottom row first
      p.gT = T_GATHER + ((ROWS - 1 - r) / (ROWS - 1)) * 0.16 + Math.random() * 0.03;
    };

    // the SOUL (row-major, so its top pixels feed the top of the mosaic)
    let k = 0;
    for (let r = 0; r < SOUL.length; r++) {
      const line = SOUL[r] ?? '';
      for (let cc = 0; cc < line.length; cc++) {
        if (line.charAt(cc) !== '#') continue;
        const p = newPix(0);
        p.hx = cc - 7.5;
        p.hy = 6 - r;
        p.side = p.hx * NRM.x + p.hy * NRM.y >= 0 ? 1 : -1;
        // the broken-heart pose: the upper half one pixel up-left, the lower one down-right
        p.x0 = C0.x + (p.hx - p.side) * PX;
        p.y0 = C0.y + (p.hy + p.side) * PX;
        const len = Math.hypot(p.hx, p.hy) || 1;
        const sp = 0.3 + Math.random() * 0.55;
        p.vx = (p.hx / len) * sp + NRM.x * p.side * 0.32 + (Math.random() - 0.5) * 0.25;
        p.vy = (p.hy / len) * sp + NRM.y * p.side * 0.32 + 0.12 + (Math.random() - 0.5) * 0.25;
        // the shards hang in the void, sinking a pixel at a time
        p.grav = 0.1;
        p.drag = 2.1;
        p.t0 = T_SHATTER;
        paint(p, RED, 1.7);
        assign(p, cellsFree[k++]);
        pix.push(p);
      }
    }
    for (let n = 0; n < N_RING; n++) {
      const p = newPix(1);
      const a = (n / N_RING) * Math.PI * 2;
      p.hx = Math.cos(a);
      p.hy = Math.sin(a);
      paint(p, RED_DEEP, 1.5);
      pix.push(p);
    }
    for (let n = 0; n < N_DEBRIS; n++) {
      const p = newPix(2);
      const s = (Math.random() * 2 - 1) * (n < N_DEBRIS_CELLS ? 0.45 : 1.9);
      p.side = n % 2 === 0 ? 1 : -1;
      p.x0 = C0.x + DIR.x * s + NRM.x * p.side * PX;
      p.y0 = C0.y + DIR.y * s + NRM.y * p.side * PX;
      const sp = 0.35 + Math.random() * 0.8;
      const sl0 = (Math.random() - 0.35) * 0.7;
      p.vx = NRM.x * p.side * sp + DIR.x * sl0;
      p.vy = NRM.y * p.side * sp + DIR.y * sl0;
      p.t0 = T_SPLIT;
      if (n < N_DEBRIS_CELLS) {
        p.grav = 0.12;
        p.drag = 2.6;
        paint(p, RED_DEEP, 1.6);
        assign(p, cellsRes[n]);
      } else {
        p.grav = 2.4;
        p.drag = 2.6;
        p.die = T_SPLIT + 0.25 + Math.random() * 0.3;
        if (Math.random() < 0.3) paint(p, WHITE, 2.2);
        else paint(p, RED, 2.0);
      }
      pix.push(p);
    }

    const N_PIX = pix.length;
    const cData = new Float32Array(N_PIX * 4);
    const cAttr = new THREE.InstancedBufferAttribute(cData, 4);
    cAttr.setUsage(THREE.DynamicDrawUsage);
    const CI = instancedBufferAttribute<'vec4'>(cAttr, 'vec4');
    const pixGain = uniform(1);
    const pixMat = spriteMaterial(fx);
    pixMat.colorNode = CI.xyz.mul(CI.w).mul(pixGain);
    const pixMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), pixMat, N_PIX);
    pixMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    pixMesh.frustumCulled = false;
    pixMesh.renderOrder = 26;
    const mArr = pixMesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < N_PIX; i++) ZERO.toArray(mArr, i * 16);
    fx.add(pixMesh);
    fx.track(pixMesh);

    /* ── per-frame: lens-locked rig, the darkness, digits, flowers, the swarm ────────────── */
    const clock = { t: 0 };
    /** SOUL state: on, scale, jitter (px), split (px), screen centre, 3D height (S1) */
    const hd = { on: 0, s: 1, dx: 0, split: 0, x: C0.x, y: C0.y, wy: BED[1] };
    let world = 1;
    let bx = 0;
    let by = 0;
    const bedArr = bed.mesh.instanceMatrix.array as Float32Array;

    const off = (i: number): void => {
      ZERO.toArray(mArr, i * 16);
    };
    const put = (i: number, pos: THREE.Vector3, q: THREE.Quaternion, size: number, p: Pix, white: boolean): void => {
      _m.compose(pos, q, _sv.set(size, size, size)).toArray(mArr, i * 16);
      const o = i * 4;
      if (white) {
        cData[o] = 1;
        cData[o + 1] = 1;
        cData[o + 2] = 1;
        cData[o + 3] = 1.15;
      } else {
        cData[o] = p.r;
        cData[o + 1] = p.g;
        cData[o + 2] = p.b;
        cData[o + 3] = p.gain;
      }
    };
    const putScreen = (i: number, sx: number, sy: number, size: number, p: Pix): void => {
      _p.set(sx, sy, -1).applyMatrix4(screen.matrix);
      put(i, _p, cam.quaternion, size * world, p, false);
    };
    const ballistic = (p: Pix, a: number): void => {
      const age = Math.max(0, a);
      const dmp = (1 - Math.exp(-p.drag * age)) / p.drag;
      bx = snapX(p.x0 + p.vx * dmp);
      by = snapY(p.y0 + p.vy * dmp - 0.5 * p.grav * age * age);
    };
    const ringRadius = (t: number): number => {
      for (let n = 0; n < RINGS.length; n++) {
        const R = RINGS[n]!;
        const a = t - R[0];
        if (a >= 0 && a < R[1]) {
          const kq = Math.floor((a / R[1]) * 4) / 4;
          return R[2] + (R[3] - R[2]) * (1 - (1 - kq) * (1 - kq));
        }
      }
      return -1;
    };

    fx.onUpdate((_dt, now) => {
      // The FX hooks run BEFORE the camera rig applies this frame's pose: on a hard cut (and every cut in S2/S6
      // happens under a lens-locked plate) the plate would sit in front of LAST frame's camera for one frame and
      // the vault would leak through. Pre-apply the rig's pose (dt = 0: no spring/decay side effects; the real
      // update that follows lands on the same pose) so the rig, the SOUL and the plates are locked to this frame.
      rig.update(0, now);
      cam.updateMatrixWorld();
      const tanH = Math.tan((cam.fov * Math.PI) / 360);
      world = S * tanH;
      screen.position.copy(cam.position);
      screen.quaternion.copy(cam.quaternion);
      screen.scale.set(world, world, S);
      screen.updateMatrix();
      const t = clock.t;
      const tq = Math.floor(t * FPS + 1e-4) / FPS;

      // the golden flowers: cylindrical billboards swaying in the draught
      if (bedAlive) {
        for (let i = 0; i < bed.spots.length; i++) {
          const f = bed.spots[i]!;
          const x = BED[0] + f.x;
          const z = BED[2] + f.z;
          const yaw = Math.atan2(cam.position.x - x, cam.position.z - z);
          _e.set(0, yaw, Math.sin(t * 2.3 + f.ph) * 0.09, 'YXZ');
          _qf.setFromEuler(_e);
          _m.compose(_p.set(x, pedestalTop.y + 0.005, z), _qf, _sv.set(f.s * f.flip, f.s, f.s)).toArray(bedArr, i * 16);
        }
        bed.mesh.instanceMatrix.needsUpdate = true;
      }

      // the darkness: flung apart on the sprite clock, accelerating like torn paper
      const kt = tq < T_TEAR ? 0 : Math.min(1, (tq - T_TEAR) / OPEN_DUR);
      const open = kt > 0 ? 0.04 + (OPEN - 0.04) * kt * kt : 0;
      const slide = open * 0.22;
      upper.position.set(C0.x + NRM.x * open - DIR.x * slide, C0.y + NRM.y * open - DIR.y * slide, -1);
      lower.position.set(C0.x - NRM.x * open + DIR.x * slide, C0.y - NRM.y * open + DIR.y * slide, -1);
      upper.rotation.z = 0.12 * kt * kt;
      lower.rotation.z = 0.1 * kt * kt;
      upper.visible = lower.visible = kt < 1;

      // damage digits: drop, bounce, snapped to their own pixel
      for (let j = 0; j < DIGITS; j++) {
        const m = dig.meshes[j]!;
        const a = tq - (T_DIGITS + j * DIG_STAGGER);
        m.position.y = a < 0 ? Y_TOP : Y_BASE + Math.round((digitY(a) - Y_BASE) / DPX) * DPX;
      }

      // the swarm
      slab.body.updateWorldMatrix(true, false);
      slab.body.getWorldQuaternion(_qs);
      _rt.setFromMatrixColumn(cam.matrixWorld, 0);
      _up.setFromMatrixColumn(cam.matrixWorld, 1);
      const bob = t < T_SPLIT ? Math.round(Math.sin(t * 4.2) * 0.7) : 0;
      const ringR = ringRadius(tq);
      for (let i = 0; i < N_PIX; i++) {
        const p = pix[i]!;
        if (p.kind === 0 && t < T_SHATTER) {
          if (t < T_SOUL || hd.on < 0.5) {
            off(i);
            continue;
          }
          const s = hd.s;
          if (t < T_BLACK) {
            // a sprite in the 3D world, rising out of the flowerbed
            const ox = p.hx * s * PXW;
            const oy = (p.hy * s + bob) * PXW;
            _p.set(BED[0], hd.wy, BED[2]).addScaledVector(_rt, ox).addScaledVector(_up, oy);
            put(i, _p, cam.quaternion, PXW * s, p, false);
            continue;
          }
          putScreen(i, hd.x + (p.hx * s + hd.dx - p.side * hd.split) * PX, hd.y + (p.hy * s + p.side * hd.split + bob * s) * PX, PX * s, p);
          continue;
        }
        if (p.kind === 1) {
          if (ringR < 0) off(i);
          else putScreen(i, snapX(C0.x + p.hx * ringR), snapY(C0.y + p.hy * ringR), PX, p);
          continue;
        }
        // the shards live on the glass of S4 and S6; the wide shot of the giant is left clean
        if (t < p.t0 || t >= p.die || (t >= T_S5 && t < T_S6)) {
          off(i);
          continue;
        }
        if (p.cell < 0 || t < p.gT) {
          ballistic(p, tq - p.t0);
          putScreen(i, bx, by, PX, p);
          continue;
        }
        // off the glass, into the world: lock into its mosaic cell
        const dT = T_DISS + p.row * ROW_DT;
        if (t >= dT) {
          off(i);
          continue;
        }
        if (!p.cap) {
          ballistic(p, p.gT - p.t0);
          _w.set(bx, by, -1).applyMatrix4(screen.matrix);
          p.wx = _w.x;
          p.wy = _w.y;
          p.wz = _w.z;
          p.ws = PX * world;
          p.cap = true;
        }
        const kg = Math.min(1, Math.max(0, (tq - p.gT) / GDUR));
        const e = 1 - (1 - kg) * (1 - kg) * (1 - kg);
        _c.set(p.cx, p.cy, CZ).applyMatrix4(slab.body.matrixWorld);
        _p.set(p.wx + (_c.x - p.wx) * e, p.wy + (_c.y - p.wy) * e + LIFT * Math.sin(Math.PI * e), p.wz + (_c.z - p.wz) * e);
        _q.slerpQuaternions(cam.quaternion, _qs, e);
        const white = (t >= T_COMPLETE && t < T_COMPLETE + FLASH) || t >= dT - FLASH;
        put(i, _p, _q, p.ws + (CELL_S - p.ws) * e, p, white);
      }
      pixMesh.instanceMatrix.needsUpdate = true;
      cAttr.needsUpdate = true;
    });

    /* the hook reads timeline time from here (hit-stop, ramps and skip included) */
    tl.fromTo(clock, { t: 0 }, { t: T_END, duration: T_END, ease: 'none', immediateRender: false }, 0);

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    tl.set(bed.mesh, { visible: true }, 0);
    // S1 — the golden flowers in a shaft of light
    c.shot(0, CAM_BED_A, { to: CAM_BED_B, hold: T_BLACK + 0.05, ease: 'sine.inOut', roll: 0.04, rollTo: 0 });
    tl.call(() => {
      fx.ambience(0.04, 0.3);
      fx.post('exposure', 0.8, 0.3);
      fx.post('vignette', 1.0, 0.3);
      fx.key({ color: SHAFT, intensity: 1.6, angle: 0.1, duration: 0.3 });
      fx.pedestalGlow('#000000', 0, 0.3);
      fx.haze(GOLD, 0.35, 1.2);
      fx.sfx('vfx_stealth', { volume: 0.32, rate: 0.62 });
    }, [], 0);
    // the SOUL blinks in out of the flowers and rises
    for (const [at, on] of BLINKS) {
      tl.set(hd, { on }, at);
      if (on) tl.call(() => fx.sfx('ui_click', { volume: 0.5, rate: 1.55 }), [], at);
    }
    tl.fromTo(hd, { wy: BED[1] + 0.12 }, { wy: 1.02, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_SOUL);
    const beat = (at: number, amp: number, vol: number, rate: number): void => {
      tl.set(hd, { s: 1 + amp }, at);
      tl.set(hd, { s: 1 + amp * 0.5 }, at + 0.05);
      tl.set(hd, { s: 1 }, at + 0.1);
      tl.call(() => fx.sfx('card_place', { volume: vol, rate }), [], at);
    };
    beat(T_BEAT0, 0.25, 0.6, 0.56);
    // the beat's ring and motes draw above the battle void: they must be gone by the *clack*
    let beatRing: { dispose(): void } | null = null;
    tl.call(() => {
      _w.set(BED[0], hd.wy, BED[2]);
      beatRing = fx.shockwave(_w, { color: RED, radius: 0.9, duration: 0.35, facing: 'camera', intensity: 1.6, thickness: 0.05 });
      fx.pedestalGlow(RED, 2.2, 0.05);
      fx.key({ color: mixHex(SHAFT, RED, 0.45), duration: 0.1 });
      fx.burst({
        count: 14,
        at: [BED[0], pedestalTop.y + 0.15, BED[2]],
        spread: [0.5, 0.05, 0.4],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.3, 0.7] },
        life: [0.1, 0.15],
        size: [0.012, 0.022],
        color: [GOLD, '#FFF08A'],
        drag: 1.4,
        shape: 'square',
        intensity: 1.6,
      });
    }, [], T_BEAT0);
    tl.call(() => fx.pedestalGlow('#000000', 0, 0.12), [], T_BEAT0 + 0.08);

    // S2 — *clack*: the battle screen
    tl.set(voidOp, { value: 1 }, T_BLACK);
    tl.set(hd, { s: 1 }, T_BLACK);
    tl.call(() => {
      beatRing?.dispose();
      beatRing = null;
      fx.haze('#000000', 0, 0.05);
      rig.breathing = 0;
      rig.parallax = 0;
      fx.ambience(0, 0);
      fx.key({ intensity: 0, duration: 0 });
      fx.pedestalGlow('#000000', 0, 0);
      fx.post('edgeGlow', 0, 0.08);
      fx.post('vignette', 0.8, 0.1);
      fx.sfx('ui_click', { volume: 1, rate: 0.6 });
    }, [], T_BLACK);
    // unseen under the void: the low, dutch shot the tear will reveal (it creeps in until then)
    c.shot(T_BLACK + 0.034, CAM_TEAR, { roll: -0.07 });
    beat(T_BEAT1, 0.375, 0.85, 0.5);

    tl.set(box.op, { value: 1 }, T_BOX);
    tl.set(box.mesh.scale, { y: 0.12 }, T_BOX);
    tl.set(box.mesh.scale, { y: 0.55 }, T_BOX + 0.034);
    tl.set(box.mesh.scale, { y: 1 }, T_BOX + 0.068);
    tl.call(() => fx.sfx('ui_click', { volume: 0.7, rate: 0.9 }), [], T_BOX);
    for (let n = 0; n < LINE.length; n++) {
      const at = T_TYPE + n * CHAR_DT;
      tl.set(box.cursor, { value: (TEXT_X + (n + 1) * 6) / BOX_W }, at);
      if (LINE.charAt(n) !== ' ') tl.call(() => fx.sfx('ui_click', { volume: 0.42, rate: 1.32 }), [], at);
    }

    // S3 — ERASE / DO NOT: the SOUL becomes the menu cursor, and is taken out of your hands
    tl.set(box.page, { value: 1 }, T_MENU);
    tl.set(box.mesh.scale, { y: 0.4 }, T_MENU);
    tl.set(box.mesh.scale, { y: 1 }, T_MENU + 0.034);
    const hop = (at: number, from: { x: number; y: number; s: number }, to: { x: number; y: number; s: number }, steps = 3): void => {
      for (let n = 1; n <= steps; n++) {
        const f = n / steps;
        tl.set(hd, { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, s: from.s + (to.s - from.s) * f }, at + (n - 1) * 0.042);
      }
    };
    hop(T_MENU, { x: C0.x, y: C0.y, s: 1 }, { x: CUR_B.x, y: CUR_B.y, s: CUR_S });
    tl.call(() => fx.sfx('ui_click', { volume: 0.75, rate: 1.1 }), [], T_MENU + 0.084);
    c.caption(T_CAPTION, {
      speaker: 'Chara',
      line: 'Da quando saresti tu ad avere il controllo?',
      original: 'SINCE WHEN WERE YOU THE ONE IN CONTROL?',
      cps: 40,
      hold: 0.6,
    });
    // the drag: the cursor fights its way left, two steps forward, one back
    const DRAG: readonly number[] = [0.12, 0.08, 0.3, 0.24, 0.5, 0.44, 0.72, 0.66, 0.9];
    DRAG.forEach((f, n) => {
      const at = T_DRAG + n * (T_YANK - T_DRAG) / DRAG.length;
      tl.set(hd, { x: CUR_B.x + (CUR_A.x - CUR_B.x) * f, dx: n % 2 === 0 ? 0.6 : -0.6 }, at);
    });
    tl.call(() => fx.sfx('vfx_glitch', { volume: 0.45, rate: 0.75, duration: 0.24 }), [], T_DRAG);
    tl.set(hd, { x: CUR_A.x, dx: 0 }, T_YANK);
    tl.set(box.page, { value: 2 }, T_YANK);
    [0.03, -0.03, 0.02, -0.01, 0].forEach((x, n) => tl.set(box.mesh.position, { x }, T_YANK + n * 0.034));
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.9, rate: 0.72 });
      fx.sfx('clash_standoff', { volume: 0.32, rate: 1.2 });
      fx.post('chroma', 0.006, 0.03);
    }, [], T_YANK);
    tl.call(() => fx.post('chroma', 0, 0.2), [], T_YANK + 0.06);

    // the cut-in: the creepy face (eyes gone black, red pupils, the grin widened)
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.36,
      from: 'left',
      slant: 5,
      y: 0.46,
      height: 0.3,
      window: 0.36,
      look: 'color',
      colorA: '#120000',
      colorB: RED,
      label: 'CANCELLA',
      sublabel: 'erase · questo mondo inutile',
      labelFont: 'display',
      labelColor: '#F2EDE4',
      in: 0.08,
      hold: 0.4,
      out: 0.1,
      seed: 24,
    });
    {
      band.art.style.imageRendering = 'pixelated';
      const cw = 1 / ART_COLS;
      const rh = 1 / ART_ROWS;
      const block = (c0: number, r0: number, c1: number, r1: number, css: Record<string, string>): HTMLDivElement => {
        const a = band.toWindow(c0 * cw, r0 * rh);
        const b = band.toWindow(c1 * cw, r1 * rh);
        return el('div', { position: 'absolute', left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px`, opacity: '0', ...css }, band.art);
      };
      const creepy: HTMLDivElement[] = [];
      // sockets: two cells wide, the full height of the eye
      creepy.push(block(5, 7, 7, 10, { background: '#000' }), block(11, 7, 13, 10, { background: '#000' }));
      // the grin, widened and inked solid (the art's own dark-brown mouth cells covered too, so it reads as one
      // pitch-black shape): corners pulled out to columns 6 / 11, the bottom stretched across 7–10
      creepy.push(block(6, 11, 8, 12, { background: '#000' }), block(10, 11, 12, 12, { background: '#000' }));
      creepy.push(block(7, 12, 11, 13, { background: '#000' }));
      const pupils = [
        block(6, 8, 7, 9, { background: '#FF2A1A', boxShadow: '0 0 14px 4px rgba(255,30,30,0.85)' }),
        block(11, 8, 12, 9, { background: '#FF2A1A', boxShadow: '0 0 14px 4px rgba(255,30,30,0.85)' }),
      ];
      const tOn = T_CUTIN + 0.12;
      tl.set([...creepy, ...pupils], { opacity: 1 }, tOn);
      tl.set(pupils, { opacity: 0 }, tOn + 0.05);
      tl.set(pupils, { opacity: 1 }, tOn + 0.09);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.55, rate: 0.85 }), [], T_CUTIN);
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.5, rate: 0.55 }), [], T_CUTIN + 0.12);
    // under the band: the box is gone, the SOUL yanked back to the centre
    tl.set(box.op, { value: 0 }, T_RETURN);
    hop(T_RETURN, { x: CUR_A.x, y: CUR_A.y, s: CUR_S }, { x: C0.x, y: C0.y, s: 1 }, 2);
    // silence… the SOUL flinches
    tl.set(hd, { dx: 1 }, T_FLINCH);
    tl.set(hd, { dx: -1 }, T_FLINCH + 0.034);
    tl.set(hd, { dx: 1 }, T_FLINCH + 0.068);
    tl.set(hd, { dx: 0 }, T_FLINCH + 0.1);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S4 — the knife, the cut, the tear
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 1, rate: 0.9 });
      fx.post('chroma', 0.008, 0.03);
    }, [], T_SLASH);
    tl.set(sl.gain, { value: 2.2 }, T_SLASH);
    tl.fromTo(sl.head, { value: 0 }, { value: 1, duration: 0.09, ease: 'steps(6)', immediateRender: false }, T_SLASH);
    tl.set(sl.gain, { value: 1.1 }, T_SLASH + 0.1);
    tl.fromTo(sl.tail, { value: 0 }, { value: 1, duration: 0.07, ease: 'steps(4)', immediateRender: false }, T_SLASH + 0.1);

    tl.set(hd, { split: 1 }, T_SPLIT);
    tl.set(tearEdge, { value: 1 }, T_SPLIT);
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.85, rate: 1.1 });
      fx.hitStop(0.07, 0.05);
      fx.flash(RED, 0.22, 0.18);
    }, [], T_SPLIT);

    // hidden behind the still-whole darkness: the low dutch shot starts its creep
    c.shot(T_TEAR - 0.02, CAM_TEAR, { to: dollyIn(CAM_TEAR, 0.16, 42), hold: T_S5 - T_TEAR + 0.02, roll: -0.075, rollTo: -0.035, ease: 'sine.out' });
    c.ramp(T_TEAR + 0.02, 0.3, { in: 0.05, hold: 0.24, out: 0.22 });
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.95, rate: 0.82 });
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.9, duration: 0.9 });
      fx.shake(0.55);
      fx.fov(5);
      // the vault, drowned in red
      fx.ambience(0.1, 0);
      fx.key({ color: lamp, intensity: 1.7, angle: 0.27, duration: 0 });
      fx.pedestalGlow(RED, 5, 0);
      fx.pedestalKick(24, 1.2);
      fx.edgeGlow(RED, 0.55, 0.04);
      fx.haze(RED, 0.9, 1.0);
      fx.post('saturation', 1.12, 0.1);
      fx.post('chroma', 0, 0.4);
      fx.post('exposure', 0.95, 0.1);
      fx.shock(pedHit, { strength: 0.03, duration: 0.5, radius: 0.9 });
      fx.shockwave(pedHit, { color: RED, radius: 4.5, duration: 0.6, facing: 'y', intensity: 2.6 });
      fx.light([pedHit.x, pedHit.y + 1.1, pedHit.z + 0.6], { color: RED, intensity: 28, duration: 0.6, distance: 10 });
      // the golden flowers blasted into petals
      bedAlive = false;
      fx.remove(bed.mesh);
      fx.burst({
        count: 90,
        at: [BED[0], pedestalTop.y + 0.1, BED[2]],
        spread: [0.7, 0.06, 0.55],
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.2, 3.4] },
        life: [0.5, 0.9],
        size: [0.016, 0.034],
        color: [GOLD, '#FFF08A', '#E8901A', '#3DAA3F'],
        gravity: 3.2,
        drag: 1.4,
        shape: 'square',
        spin: [-8, 8],
        blend: 'alpha',
        intensity: 1.4,
      });
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - rest.position.x, p.z - rest.position.z);
        fx.jolt(s.group, { height: 0.08 + Math.random() * 0.06, tilt: 0.12, duration: 0.45, delay: d * 0.012 });
      }
    }, [], T_TEAR);
    tl.call(() => fx.post('edgeGlow', 0.12, 0.5), [], T_TEAR + 0.1);
    tl.to(tearEdge, { value: 0, duration: 0.12, ease: 'steps(3)' }, T_TEAR + 0.05);

    // the SOUL shatters (signature): its pixels hang on the glass
    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      _w.set(C0.x, C0.y, -1).applyMatrix4(screen.matrix);
      fx.burst({
        count: 30,
        at: _w,
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 2.0] },
        life: [0.25, 0.5],
        size: [0.01, 0.022],
        color: [RED, WHITE, RED_HOT],
        gravity: 3,
        drag: 1.6,
        shape: 'square',
        intensity: 2.6,
      });
      fx.light(_w, { color: RED, intensity: 10, duration: 0.3, distance: 5 });
    }, [], T_SHATTER);

    // 9999999, LV 20
    tl.set(dig.op, { value: 1 }, T_DIGITS);
    for (let j = 0; j < DIGITS; j++) tl.call(() => fx.sfx('stat_tick', { volume: 0.35, rate: 0.7 + j * 0.03 }), [], T_DIGITS + j * DIG_STAGGER + DIG_TF);
    tl.set(dig.op, { value: 0 }, T_DIG_OUT);
    tl.set(dig.op, { value: 1 }, T_DIG_OUT + 0.035);
    tl.set(dig.op, { value: 0 }, T_DIG_OUT + 0.07);

    tl.set(stat.op, { value: 1 }, T_LV);
    LV_STEPS.forEach((lv, n) => {
      tl.call(() => {
        stat.draw(lv);
        if (n > 0) fx.sfx('stat_tick', { volume: 0.5, rate: 0.9 + n * 0.07 });
        if (lv >= 20) fx.sfx('rarity_rare', { volume: 0.45, rate: 1.25 });
      }, [], T_LV + n * 0.03);
    });
    tl.set(stat.op, { value: 0 }, T_STAT_OUT);
    tl.set(stat.op, { value: 1 }, T_STAT_OUT + 0.035);
    tl.set(stat.op, { value: 0 }, T_STAT_OUT + 0.07);

    // S5 — wide and low: CHARA, enormous, then the world is erased
    c.shot(T_S5, CAM_WIDE_A, { to: CAM_WIDE_B, hold: T_S6 - T_S5 + 0.05, roll: 0.035, rollTo: 0, ease: 'sine.inOut' });
    tl.set(giant.mesh, { visible: true }, T_S5);
    tl.fromTo(giant.reveal, { value: 0 }, { value: 1.1, duration: 0.28, ease: 'steps(9)', immediateRender: false }, T_S5);
    tl.fromTo(giant.glitch, { value: 1 }, { value: 0, duration: 0.28, ease: 'steps(5)', immediateRender: false }, T_S5);
    tl.call(() => {
      fx.ambience(0.05, 0.05);
      fx.key({ color: RED, intensity: 0.9, angle: 0.24, duration: 0.05 });
      fx.pedestalGlow(RED, 2.4, 0.1);
      fx.haze(RED, 1.1, 1.2);
      fx.post('edgeGlow', 0, 0.2);
      fx.sfx('vfx_glitch', { volume: 0.55, rate: 0.62, duration: 0.4 });
      fx.sfx('mythic_rumble', { volume: 0.42, rate: 0.7, duration: 0.8 });
    }, [], T_S5);
    // the eyes go black, the pupils ignite
    tl.set(giant.creep, { value: 1 }, T_CREEP);
    tl.set(giant.creep, { value: 0 }, T_CREEP + 0.04);
    tl.set(giant.creep, { value: 1 }, T_CREEP + 0.08);
    tl.set(giant.tint, { value: 0.5 }, T_CREEP);
    tl.set(giant.glitch, { value: 0.6 }, T_CREEP);
    tl.set(giant.glitch, { value: 0 }, T_CREEP + 0.12);
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.45, rate: 0.6 });
      fx.light([GIANT_AT[0], GIANT_AT[1] + 0.5, GIANT_AT[2] + 1.2], { color: RED, intensity: 16, duration: 0.4, distance: 9 });
    }, [], T_CREEP);
    // ERASE
    tl.set(er.mesh, { visible: true }, T_ERASE);
    tl.fromTo(er.erase, { value: 0 }, { value: 1.08, duration: ERASE_DUR, ease: 'steps(12)', immediateRender: false }, T_ERASE);
    tl.call(() => fx.sfx('mythic_void', { volume: 0.55, rate: 1.05 }), [], T_ERASE);
    tl.set(giant.mesh, { visible: false }, T_S6);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — in the void, the slab is rebuilt from the SOUL
    c.shot(T_S6, CAM_REBUILD, { to: SHOT.mythic(), hold: T_END - T_S6, ease: 'sine.inOut', roll: 0 });
    tl.call(() => {
      // set the room up for the rebuild while nothing can be seen
      fx.ambience(0.3, 0);
      fx.key({ color: mixHex('#FFE9CF', RED, 0.3), intensity: 0.9, angle: 0.3, duration: 0 });
      fx.pedestalGlow(RED, 2.4, 0);
      fx.post('saturation', 1.0, 0.2);
      fx.burst({
        count: 70,
        at: rest.position,
        spread: [0.8, 1.05, 0.3],
        velocity: { radial: [-0.9, -0.3] },
        life: [0.35, 0.65],
        size: [0.016, 0.034],
        color: [RED, RED_DEEP, RED_HOT],
        drag: 1.2,
        shape: 'square',
        intensity: 2.2,
        delay: [0, 0.2],
      });
      fx.sfx('vfx_glitch', { volume: 0.4, rate: 0.85, duration: 0.45 });
    }, [], T_GATHER);

    reveal(ctx, tl, T_COMPLETE);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.9, rate: 0.85 });
      fx.post('vignette', 0.85, 0.4);
      fx.shockwave(pedHit, { color: RED, radius: 2.6, duration: 0.45, facing: 'y', intensity: 2 });
      fx.light([rest.position.x, rest.position.y, rest.position.z + 0.8], { color: RED_HOT, intensity: 12, duration: 0.4, distance: 6 });
    }, [], T_COMPLETE);
    c.heroFrame(T_HERO, { color: RED_HOT, freeze: 0.06 });
    c.lightsUp(T_REBUILD, { ambience: 0.42, exposure: 0.95, key: 1.15, duration: 0.35 });
    // the world given back, from the slab outwards
    tl.fromTo(er.rebuild, { value: 0 }, { value: 1.08, duration: 0.36, ease: 'steps(10)', immediateRender: false }, T_REBUILD);
    tl.set(er.mesh, { visible: false }, T_REBUILD + 0.4);
    tl.call(() => fx.sfx('vfx_stealth', { volume: 0.4, rate: 1.3 }), [], T_DISS);
    for (let r = 0; r < ROWS; r++) {
      tl.call(() => {
        slab.body.updateWorldMatrix(true, false);
        _w.set(0, ((ROWS - 1) / 2 - r) * CELL, CZ).applyMatrix4(slab.body.matrixWorld);
        fx.burst({
          count: 6,
          at: _w,
          spread: [0.45, 0.03, 0.02],
          velocity: { dir: [0.35, 1, 0], cone: 0.3, speed: [0.25, 0.7] },
          life: [0.35, 0.6],
          size: [0.016, 0.03],
          color: [WHITE, RED_HOT, RED],
          drag: 1,
          gravity: -0.2,
          shape: 'square',
          intensity: 2,
        });
      }, [], T_DISS + r * ROW_DT);
    }

    // red eyes, the hop, settle
    tl.set(eyeH.opacity, { value: 1 }, T_EYES);
    tl.set(eyeH.opacity, { value: 0 }, T_EYES + 0.05);
    tl.set(eyeH.opacity, { value: 1 }, T_EYES + 0.075);
    tl.set(eyeH.opacity, { value: 0 }, T_EYES + 0.115);
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.32, rate: 0.6 }), [], T_EYES);
    tl.call(() => fx.remove(eyes), [], T_EYES + 0.15);

    const b = slab.body;
    tl.set(b.position, { y: 0.045 }, T_HOP);
    tl.set(b.position, { y: 0.02 }, T_HOP + 0.05);
    tl.set(b.position, { y: 0 }, T_HOP + 0.1);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default determination;
