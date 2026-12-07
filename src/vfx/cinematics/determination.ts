import * as THREE from 'three/webgpu';
import { float, vec2, uv, uniform, abs, floor, dot, hash, step, texture, instancedBufferAttribute } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, settle, mixHex } from '../choreo';

/**
 * DETERMINAZIONE — Chara (Undertale), genocide route. ~2.64 s (+0.45 s director prelude).
 *
 * The whole vault is hijacked by a battle screen: pure black, a 24 fps sprite clock, every element
 * built from square pixels on one lattice (the SOUL's), every bitmap hand-painted and nearest-filtered.
 *
 * 0.00  LIGHTS OUT. *clack* — room, key lamp and pedestal die on the same frame and a black void
 *       swallows the frame (a screen-locked plate: the table is still there, unseen). The camera
 *       cuts, hidden, to the end shot.
 * 0.10  The red SOUL blinks in — on, off, on, off, on (encounter ticks) — floating dead centre,
 *       exactly where the slab will stand. It bobs one pixel at a time.
 * 0.32  BA-DUM. It beats (stepped 1.25× pulse, a dotted ring of pixels thrown off, a low thump)...
 * 0.44  ...a white-bordered dialogue box clicks open below it (two-frame unfold)...
 * 0.50  "* Sono io, Chara." types itself in a 5×7 pixel font, one blip per glyph...
 * 0.62  ...BA-DUM, harder (1.375×, a wider ring) while the line is still typing.
 * 1.12  Silence. The SOUL flinches left-right, one pixel.
 * 1.22  SLASH. A huge red pixel knife arc (white-hot core) wipes across the whole frame in six
 *       sprite frames, top-left to bottom-right, straight through the SOUL.
 * 1.27  The cut: the SOUL splits along the slash (the two halves slide one pixel apart — the
 *       broken-heart sprite), crack + hit-stop + red flash. The void itself is cut: a jagged,
 *       stair-stepped seam glows red-hot along the slash path.
 * 1.30  The darkness TEARS. Its two halves are flung apart on the sprite clock (the lower one
 *       carries the dialogue box away) and the vault is revealed, low and dutch-angled, drowned in
 *       red light: table slabs jump, red light pools at the frame edges, the air refracts.
 * 1.40  The SOUL SHATTERS (Chara's glass): its 140 pixels burst out on stepped ballistic arcs.
 * 1.44  Giant red damage digits — 9 9 9 9 9 9 9 — drop in from the top one after another and
 *       bounce; the battle stat line blinks in and LV flicks 1 → 20 (the HP bar grows with it:
 *       20/20 … 99/99, Undertale's own curve) — the counter lands on a red "20".
 * 1.58  The camera glides back to the hero shot while every SOUL pixel (plus slash debris) flies
 *       off the glass into the 3D world and locks into a 10×16 mosaic over the slab, bottom row
 *       first, through a haze of red square dust. The slab is literally rebuilt from your SOUL.
 * 2.04  Mosaic complete: one white frame, a heavy thud, the room lights come up.
 * 2.08  The mosaic dissolves row by row from the top, Undertale-dust style (each row flashes
 *       white, then drifts away as pixel dust), revealing the slab.
 * 2.18  As the face row clears, Chara's eyes blink RED twice. Gone.
 * 2.30  A three-step sprite hop; settle by 2.60. Clean, readable portrait for the last ~0.35 s.
 *
 * The darkness is a plate drawn at renderOrder 20 (above the scene, below the particle pools), so
 * pool particles still read on black; the sprite layers sit above it with depthTest off.
 * Screen-locked layers live in a rig that follows the lens every frame (local units = half screen
 * heights, x ∈ ±aspect); the pixel swarm is simulated in world space so its pixels can fly from the
 * glass onto the slab.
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

/* beats (timeline seconds; the director's 0.45 s prelude comes before 0) */
const T_BLACK = 0;
const T_CUT_IN = 0.034; // the hidden cut to the end shot, once the void is up
const T_HEART = 0.1;
const BLINKS: readonly (readonly [number, number])[] = [
  [0.1, 1],
  [0.135, 0],
  [0.17, 1],
  [0.205, 0],
  [0.24, 1],
];
const T_BEAT1 = 0.32;
const T_BOX = 0.44;
const T_TYPE = 0.5;
const CHAR_DT = 0.034;
const T_BEAT2 = 0.62;
const T_FLINCH = 1.12;
const T_SLASH = 1.22;
const T_SPLIT = 1.27;
const T_TEAR = 1.3;
const T_SHATTER = 1.4;
const T_DIGITS = 1.44;
const T_LV = 1.5;
const T_GATHER = 1.58;
const T_DIG_OUT = 2.0;
const T_STAT_OUT = 2.02;
const T_COMPLETE = 2.04;
const T_DISS = 2.08;
const ROW_DT = 0.012;
const T_EYES = 2.18;
const T_HOP = 2.3;
const T_SETTLE = 2.44;
const T_END = 2.64;

/** The sprite clock every pixel element moves on. */
const FPS = 24;
/** One white frame (mosaic complete / a row about to dissolve). */
const FLASH = 0.034;

/* ── screen space: rig-local units are half screen heights (y ∈ ±1, x ∈ ±aspect) ─────────── */
/** Rig depth in front of the lens (world units): far enough that one frame of camera lag reads as nothing. */
const S = 2.5;
/** One SOUL pixel — the lattice everything on screen snaps to. */
const PX = 0.03;
/** The SOUL / centre of the cut: where the slab stands on screen in the end shot. */
const C0 = { x: 0, y: -0.05 } as const;
/** The cut: top-left → bottom-right, through the SOUL; NRM is its upper normal. */
const DIR = new THREE.Vector2(1, -0.42).normalize();
const NRM = new THREE.Vector2(-DIR.y, DIR.x);
const VOID_W = 8;
const VOID_H = 4.6;
/** How far each half of the darkness is flung (clears the frame up to ~21:9). */
const OPEN = 2.4;
const OPEN_DUR = 0.34;

/* dialogue box & stat line: one text pixel */
const TPX = 0.012;
const LINE = '* Sono io, Chara.';
const BOX_W = 118;
const BOX_H = 21;
const TEXT_X = 8;
const TEXT_Y = 7;
const BOX_Y = -0.7;
const ST_W = 172;
const ST_H = 11;
const STAT_Y = -0.86;
const LV_STEPS: readonly number[] = [1, 2, 4, 6, 9, 12, 15, 17, 19, 20];

/* damage digits */
const DIGITS = 7;
const DPX = 0.03;
const DIG_DX = 0.19;
const DIG_STAGGER = 0.03;
/** Row centre: below the HUD title/subtitle band, over the top of the mosaic (Undertale-style, over the target). */
const Y_BASE = 0.34;
/** Start just off the top edge; gravity is scaled so the longer drop still lands in ~0.22 s. */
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

/* Chara's eyes on the portrait (slab-local, measured on the 640×768 sprite: 1×3 sprite pixels each) */
const EYE_L: readonly [number, number] = [-0.148, 0.047];
const EYE_R: readonly [number, number] = [0.096, 0.047];
const EYE_SIZE: readonly [number, number] = [0.048, 0.146];

/* camera — the end shot frames the slab at C0 and looks down >= 15° so the glass mirrors the dark table */
const CAM_FINAL: CameraPose = { position: [0, 2.95, 4.4], target: [0, 1.5, -0.55], fov: 35 };
const CAM_TEAR: CameraPose = { position: [-0.95, 1.6, 3.55], target: [0.05, 1.38, -0.55], fov: 46 };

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

/** A 5×7 pixel font: only the glyphs the sequence prints. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  a: ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####'],
  h: ['#....', '#....', '#.##.', '##..#', '#...#', '#...#', '#...#'],
  i: ['..#..', '.....', '.##..', '..#..', '..#..', '..#..', '.###.'],
  n: ['.....', '.....', '#.##.', '##..#', '#...#', '#...#', '#...#'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  r: ['.....', '.....', '#.##.', '##..#', '#....', '#....', '#....'],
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
  // plate-local position in screen units, relative to C0 (the cut passes through the origin)
  const p = uv().sub(0.5).mul(vec2(VOID_W, VOID_H));
  const pq = floor(p.div(PX)).add(0.5).mul(PX);
  // a ragged tear: the seam steps up/down every two pixels (identical in both halves: they interlock)
  const along = dot(pq, vec2(DIR.x, DIR.y));
  const jag = hash(floor(along.div(PX * 2)).add(31.0)).sub(0.5).mul(PX * 2.4);
  const d = dot(pq, vec2(NRM.x, NRM.y)).add(jag);
  const ad = abs(d);
  const band = step(ad, PX * 2.6);
  const core = step(ad, PX * 1.1);
  // black everywhere, the cut glows red with a white-hot pixel row while `edge` is up
  mat.colorNode = red.mul(band.mul(2.4)).add(hot.mul(core.mul(1.6))).mul(edge);
  mat.opacityNode = step(0.0, d.mul(sign)).mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(VOID_W, VOID_H), mat);
  mesh.position.set(C0.x, C0.y, -1);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return mesh;
}

/* ── dialogue box: border, black interior and the whole line, revealed glyph by glyph ─────── */
interface Box {
  mesh: THREE.Mesh;
  op: FU;
  cursor: FU;
}

function makeBox(fx: FxScope): Box {
  const { c, g } = pixelCanvas(BOX_W, BOX_H);
  g.fillStyle = '#000000';
  g.fillRect(0, 0, BOX_W, BOX_H);
  g.fillStyle = WHITE;
  g.fillRect(0, 0, BOX_W, 2);
  g.fillRect(0, BOX_H - 2, BOX_W, 2);
  g.fillRect(0, 0, 2, BOX_H);
  g.fillRect(BOX_W - 2, 0, 2, BOX_H);
  paintText(g, LINE, TEXT_X, TEXT_Y, WHITE);
  const px = texture(pixelTexture(fx, c));

  const op = uniform(0);
  const cursor = uniform(TEXT_X / BOX_W);
  const gain = uniform(1.15);
  const mat = spriteMaterial(fx);
  // the text band right of the typewriter cursor is drawn as the (black) interior
  const q = uv();
  const vTop = 1 - TEXT_Y / BOX_H;
  const vBot = 1 - (TEXT_Y + 7) / BOX_H;
  const hidden = step(cursor, q.x).mul(step(vBot, q.y)).mul(step(q.y, vTop));
  mat.colorNode = px.rgb.mul(float(1).sub(hidden)).mul(gain);
  mat.opacityNode = px.a.mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BOX_W * TPX, BOX_H * TPX), mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  return { mesh, op, cursor };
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
    g.fillStyle = RED_DEEP;
    g.fillRect(x, 2, bar, 7);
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
    const yc = 8 - Math.round(3 * Math.sin(Math.PI * t)); // bowed: a crescent, not a bar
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

/* ── the pixel swarm: SOUL + beat rings + slash debris, one instanced quad each ────────────── */
interface Pix {
  /** 0 SOUL, 1 beat ring, 2 slash debris */
  kind: number;
  /** SOUL: lattice offset from C0 in pixels · ring: cos/sin of its angle */
  hx: number;
  hy: number;
  /** side of the cut (+1 upper, -1 lower) */
  side: number;
  /** stepped ballistic flight (screen units) */
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  grav: number;
  drag: number;
  t0: number;
  die: number;
  /** mosaic cell it locks into (-1: none) */
  cell: number;
  cx: number;
  cy: number;
  row: number;
  gT: number;
  /** gather start, captured in world space on its first frame */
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
/** Debris pixels that end up in the mosaic (the cells the SOUL cannot fill). */
const N_DEBRIS_CELLS = 20;
const RINGS: readonly (readonly [t: number, dur: number, r0: number, r1: number])[] = [
  [T_BEAT1, 0.2, 0.3, 0.62],
  [T_BEAT2, 0.26, 0.34, 0.86],
];

/* scratch (no allocation in the frame loop) */
const _p = new THREE.Vector3();
const _w = new THREE.Vector3();
const _c = new THREE.Vector3();
const _sv = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qs = new THREE.Quaternion();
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
  fn: (ctx, tl) => {
    const { fx, slab, character, colors, rest, pedestalTop, tableSlabs } = ctx;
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

    // Chara's eyes, riding the slab (removed as soon as they are done)
    const eyeH = fx.glowMaterial({ color: RED, intensity: 2.6, opacity: 0 });
    const eyes = new THREE.Group();
    for (const e of [EYE_L, EYE_R]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(EYE_SIZE[0], EYE_SIZE[1]), eyeH.material);
      m.position.set(e[0], e[1], 0.1);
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
      const c = idx % COLS;
      const r = Math.floor(idx / COLS);
      p.cell = idx;
      p.cx = (c - (COLS - 1) / 2) * CELL;
      p.cy = ((ROWS - 1) / 2 - r) * CELL;
      p.row = r;
      // the mosaic builds bottom row first
      p.gT = T_GATHER + ((ROWS - 1 - r) / (ROWS - 1)) * 0.16 + Math.random() * 0.03;
    };

    // the SOUL (row-major, so its top pixels feed the top of the mosaic)
    let k = 0;
    for (let r = 0; r < SOUL.length; r++) {
      const line = SOUL[r] ?? '';
      for (let c = 0; c < line.length; c++) {
        if (line.charAt(c) !== '#') continue;
        const p = newPix(0);
        p.hx = c - 7.5;
        p.hy = 6 - r;
        p.side = p.hx * NRM.x + p.hy * NRM.y >= 0 ? 1 : -1;
        // the broken-heart pose: the upper half one pixel up-left, the lower one down-right
        p.x0 = C0.x + (p.hx - p.side) * PX;
        p.y0 = C0.y + (p.hy + p.side) * PX;
        const len = Math.hypot(p.hx, p.hy) || 1;
        const sp = 0.45 + Math.random() * 0.9;
        p.vx = (p.hx / len) * sp + NRM.x * p.side * 0.45 + (Math.random() - 0.5) * 0.3;
        p.vy = (p.hy / len) * sp + NRM.y * p.side * 0.45 + 0.55 + (Math.random() - 0.5) * 0.3;
        p.grav = 3.6;
        p.drag = 1.6;
        p.t0 = T_SHATTER;
        paint(p, RED, 1.7);
        assign(p, cellsFree[k++]);
        pix.push(p);
      }
    }
    // the beat rings (one dotted ring of pixels, reused by both beats)
    for (let n = 0; n < N_RING; n++) {
      const p = newPix(1);
      const a = (n / N_RING) * Math.PI * 2;
      p.hx = Math.cos(a);
      p.hy = Math.sin(a);
      paint(p, RED_DEEP, 1.5);
      pix.push(p);
    }
    // slash debris, spat out along the cut on both sides
    for (let n = 0; n < N_DEBRIS; n++) {
      const p = newPix(2);
      const s = (Math.random() * 2 - 1) * 1.9;
      p.side = n % 2 === 0 ? 1 : -1;
      p.x0 = C0.x + DIR.x * s + NRM.x * p.side * PX;
      p.y0 = C0.y + DIR.y * s + NRM.y * p.side * PX;
      const sp = 0.35 + Math.random() * 0.8;
      const sl0 = (Math.random() - 0.35) * 0.7;
      p.vx = NRM.x * p.side * sp + DIR.x * sl0;
      p.vy = NRM.y * p.side * sp + DIR.y * sl0;
      p.grav = 2.4;
      p.drag = 2.6;
      p.t0 = T_SPLIT;
      if (n < N_DEBRIS_CELLS) {
        paint(p, RED_DEEP, 1.6);
        assign(p, cellsRes[n]);
      } else {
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

    /* ── per-frame: lens-locked rig, the darkness, digits, the swarm ─────────────────────── */
    const clock = { t: 0 };
    const hd = { on: 0, s: 1, dx: 0, split: 0 };
    let world = 1;
    let bx = 0;
    let by = 0;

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
        cData[o + 3] = 2.4;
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

    fx.onUpdate(() => {
      const tanH = Math.tan((cam.fov * Math.PI) / 360);
      world = S * tanH;
      screen.position.copy(cam.position);
      screen.quaternion.copy(cam.quaternion);
      screen.scale.set(world, world, S);
      screen.updateMatrix();
      const t = clock.t;
      const tq = Math.floor(t * FPS + 1e-4) / FPS;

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
      const bob = t < T_SPLIT ? Math.round(Math.sin(t * 4.2) * 0.7) : 0;
      const ringR = ringRadius(tq);
      for (let i = 0; i < N_PIX; i++) {
        const p = pix[i]!;
        if (p.kind === 0 && t < T_SHATTER) {
          if (t < T_HEART || hd.on < 0.5) {
            off(i);
            continue;
          }
          const s = hd.s;
          putScreen(i, C0.x + (p.hx * s + hd.dx - p.side * hd.split) * PX, C0.y + (p.hy * s + p.side * hd.split + bob) * PX, PX * s, p);
          continue;
        }
        if (p.kind === 1) {
          if (ringR < 0) off(i);
          else putScreen(i, snapX(C0.x + p.hx * ringR), snapY(C0.y + p.hy * ringR), PX, p);
          continue;
        }
        if (t < p.t0 || t >= p.die) {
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

    /* the hook reads timeline time from here (hit-stop and skip included) */
    tl.fromTo(clock, { t: 0 }, { t: T_END, duration: T_END, ease: 'none', immediateRender: false }, 0);

    /* ── BEAT 1 · lights out ─────────────────────────────────────────────────────────────── */
    tl.set(voidOp, { value: 1 }, T_BLACK);
    tl.call(() => {
      rig.breathing = 0;
      rig.parallax = 0;
      fx.ambience(0, 0);
      fx.key({ intensity: 0, duration: 0 });
      fx.pedestalGlow('#000000', 0, 0);
      fx.post('edgeGlow', 0, 0.08);
      fx.post('vignette', 0.8, 0.1);
      fx.sfx('ui_click', { volume: 1, rate: 0.6 });
    }, [], T_BLACK);
    tl.call(() => rig.snap(CAM_FINAL), [], T_CUT_IN);

    /* ── BEAT 2 · the SOUL: encounter blinks, two heartbeats ────────────────────────────── */
    for (const [at, on] of BLINKS) {
      tl.set(hd, { on }, at);
      if (on) tl.call(() => fx.sfx('ui_click', { volume: 0.55, rate: 1.55 }), [], at);
    }
    const beat = (at: number, amp: number, vol: number, rate: number): void => {
      tl.set(hd, { s: 1 + amp }, at);
      tl.set(hd, { s: 1 + amp * 0.5 }, at + 0.05);
      tl.set(hd, { s: 1 }, at + 0.1);
      tl.call(() => fx.sfx('card_place', { volume: vol, rate }), [], at);
    };
    beat(T_BEAT1, 0.25, 0.6, 0.56);
    beat(T_BEAT2, 0.375, 0.85, 0.5);

    /* ── BEAT 3 · "* Sono io, Chara." ─────────────────────────────────────────────────────── */
    tl.set(box.op, { value: 1 }, T_BOX);
    tl.set(box.mesh.scale, { y: 0.12 }, T_BOX);
    tl.set(box.mesh.scale, { y: 0.55 }, T_BOX + 0.034);
    tl.set(box.mesh.scale, { y: 1 }, T_BOX + 0.068);
    tl.call(() => fx.sfx('ui_click', { volume: 0.7, rate: 0.9 }), [], T_BOX);
    for (let n = 0; n < LINE.length; n++) {
      const at = T_TYPE + n * CHAR_DT;
      tl.set(box.cursor, { value: (TEXT_X + (n + 1) * 6) / BOX_W }, at);
      if (LINE.charAt(n) !== ' ') tl.call(() => fx.sfx('ui_click', { volume: 0.5, rate: 1.32 }), [], at);
    }
    // silence... the SOUL flinches
    tl.set(hd, { dx: 1 }, T_FLINCH);
    tl.set(hd, { dx: -1 }, T_FLINCH + 0.034);
    tl.set(hd, { dx: 1 }, T_FLINCH + 0.068);
    tl.set(hd, { dx: 0 }, T_FLINCH + 0.1);

    /* ── BEAT 4 · the slash, the cut, the tear ───────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 1, rate: 0.9 });
      fx.post('chroma', 0.008, 0.03);
    }, [], T_SLASH);
    tl.set(sl.gain, { value: 3 }, T_SLASH);
    tl.fromTo(sl.head, { value: 0 }, { value: 1, duration: 0.09, ease: 'steps(6)', immediateRender: false }, T_SLASH);
    tl.set(sl.gain, { value: 1.8 }, T_SLASH + 0.12);
    tl.fromTo(sl.tail, { value: 0 }, { value: 1, duration: 0.1, ease: 'steps(5)', immediateRender: false }, T_SLASH + 0.17);

    tl.set(hd, { split: 1 }, T_SPLIT);
    tl.set(tearEdge, { value: 1 }, T_SPLIT);
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.85, rate: 1.1 });
      fx.hitStop(0.07, 0.05);
      fx.flash(RED, 0.22, 0.18);
    }, [], T_SPLIT);

    // hidden behind the still-whole darkness: cut to a low, dutch-angled shot of the pedestal
    tl.call(() => {
      rig.snap(CAM_TEAR);
      rig.dutch(-0.07, 0);
    }, [], T_TEAR - 0.02);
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
      fx.shock(pedHit, { strength: 0.03, duration: 0.5, radius: 0.9 });
      fx.shockwave(pedHit, { color: RED, radius: 4.5, duration: 0.6, facing: 'y', intensity: 2.6 });
      fx.light([pedHit.x, pedHit.y + 1.1, pedHit.z + 0.6], { color: RED, intensity: 28, duration: 0.6, distance: 10 });
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - rest.position.x, p.z - rest.position.z);
        fx.jolt(s.group, { height: 0.08 + Math.random() * 0.06, tilt: 0.12, duration: 0.45, delay: d * 0.012 });
      }
    }, [], T_TEAR);
    tl.call(() => fx.post('edgeGlow', 0.12, 0.5), [], T_TEAR + 0.1);
    tl.to(tearEdge, { value: 0, duration: 0.2, ease: 'steps(4)' }, T_TEAR + 0.12);
    tl.call(() => {
      void fx.cameraTo(CAM_FINAL, { duration: 0.72, ease: 'power3.inOut' });
      rig.dutch(0, 0.75, 'power2.inOut');
    }, [], T_TEAR + 0.08);

    /* ── BEAT 5 · the SOUL shatters (signature) ──────────────────────────────────────────── */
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

    /* ── BEAT 6 · 9999999, LV 20 ──────────────────────────────────────────────────────────── */
    tl.set(dig.op, { value: 1 }, T_DIGITS);
    tl.set(dig.op, { value: 0 }, T_DIG_OUT);
    tl.set(dig.op, { value: 1 }, T_DIG_OUT + 0.035);
    tl.set(dig.op, { value: 0 }, T_DIG_OUT + 0.07);

    tl.set(stat.op, { value: 1 }, T_LV);
    LV_STEPS.forEach((lv, n) => {
      tl.call(() => {
        stat.draw(lv);
        if (n > 0) fx.sfx('stat_tick', { volume: 0.55, rate: 0.9 + n * 0.07 });
        if (lv >= 20) fx.sfx('rarity_rare', { volume: 0.5, rate: 1.25 });
      }, [], T_LV + n * 0.03);
    });
    tl.set(stat.op, { value: 0 }, T_STAT_OUT);
    tl.set(stat.op, { value: 1 }, T_STAT_OUT + 0.035);
    tl.set(stat.op, { value: 0 }, T_STAT_OUT + 0.07);

    /* ── BEAT 7 · the slab is rebuilt from the SOUL's pixels ─────────────────────────────── */
    tl.call(() => {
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
      fx.pedestalGlow(RED, 3.2, 0.3);
    }, [], T_GATHER);

    reveal(ctx, tl, T_COMPLETE);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.9, rate: 0.85 });
      fx.ambience(0.45, 0.35);
      fx.key({ color: mixHex('#FFE9CF', RED, 0.3), intensity: 0.6, angle: 0.3, duration: 0.3 });
      fx.pedestalGlow(RED, 2.4, 0.2);
      fx.post('saturation', 1.0, 0.4);
      fx.post('vignette', 0.85, 0.4);
      fx.flash(RED_HOT, 0.12, 0.2);
      fx.shockwave(pedHit, { color: RED, radius: 2.6, duration: 0.45, facing: 'y', intensity: 2 });
      fx.light([rest.position.x, rest.position.y, rest.position.z + 0.8], { color: RED_HOT, intensity: 12, duration: 0.4, distance: 6 });
    }, [], T_COMPLETE);

    // the mosaic dissolves row by row from the top, drifting off as pixel dust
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

    /* ── BEAT 8 · red eyes, the hop, settle ──────────────────────────────────────────────── */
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

    settle(ctx, tl, T_SETTLE, 0.16);
  },
};

export default determination;
