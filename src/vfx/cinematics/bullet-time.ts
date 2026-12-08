import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  dot,
  floor,
  fract,
  hash,
  length,
  luminance,
  mix,
  smoothstep,
  step,
  texture,
  instancedBufferAttribute,
  normalView,
  positionViewDirection,
  positionWorld,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { Voice } from '../../engine/AudioManager';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB, PEDESTAL, PANEL_TOP } from '../../engine/layout';
import { reveal, settle, mixHex } from '../choreo';
import { cutscene, orbit, SHOT, overlayRoot, el, OVERLAY_FONTS, type Cut } from '../cutscene';

/**
 * IL PROIETTILE NON ESISTE // BULLET TIME — Neo (The Matrix). Mini-cutscene, ~5.95 s of timeline
 * (+0.45 s director prelude; real time ≈ +0.3 s for the overcrank ramp and the hero-frame freeze).
 *
 * The grammar of this one is TIME itself, in four gears: real time → overcrank (everything slows) → BULLET TIME
 * (the world crawls while the lens keeps moving at full speed round it) → STOP («No.»: the world is frozen and
 * only the camera and Neo move) → time snaps back. Neo's colour is code: everything is phosphor green on black
 * until the very end, when the code resolves into the real slab under warm light.
 *
 *  ACT I · PRESAGIO
 *  S1  0.00–1.00  MACRO on the digital rain, tilting down · WAKE UP. The vault is black. Walls of code pour down
 *                 an arc of glass planes behind the pedestal (mirrored half-width katakana, digits, white-hot
 *                 heads: the film's opening titles), the lens right up against them. Over it, a green CRT
 *                 terminal types — the first thing Neo ever reads on screen:
 *                 «Svegliati, Neo…»  «Segui il coniglio bianco.»  (keyboard ticks, the cursor blinks).
 *  S2  1.00–1.82  WIDE, low, slow push · THE CONSTRUCT. Hard cut: the whole arc of rain round the pedestal and,
 *                 behind it, NEO AS CODE — a giant portrait written in falling glyphs (custom TSL: the portrait
 *                 sampled per glyph cell, the white backdrop keyed out, rain heads running down through his
 *                 face; the sunglasses read as two dark voids). Each column writes him in top → bottom like an
 *                 upload. On the pedestal a green wireframe of the slab draws itself strut by strut while its
 *                 face rains in glyph by glyph. Caption: «Conosco il kung fu.» (I know kung fu.)
 *
 *  ACT II · MANIFESTAZIONE
 *  S3  1.82–2.30  AGENT'S POV, low behind the guns · GUNFIRE. Muzzle flashes light the vault from behind the lens,
 *                 four rounds tear away from the camera towards the code silhouette, each shedding a cone of
 *                 air ripples. SPEED RAMP 0.22× (overcrank): the volley, the rain and the sparks all crawl…
 *  S4  2.30–3.22  ORBIT, close, 75° round the subject at FULL speed · BULLET TIME. …and the camera breaks free of
 *                 the slow-down while the world stays slow: the rooftop dodge. The code silhouette bends back
 *                 (the "Matrix lean", ~63°), the rounds crawl over it in their frozen wakes of ripples, the lens
 *                 sweeping from behind-left round to the front. He straightens up as they pass.
 *  S5  3.22–4.02  FRONTAL, medium, creeping in · «NO.» Real time again: a second volley from both sides. Neo
 *                 raises the palm (the silhouette leans into it) — and ten rounds stop dead in mid-air in a loose
 *                 ring round him. Timestop SFX (the character's sfxKey), a refraction ring, a pulse through every
 *                 wall of code and through the giant. CUT-IN on the sunglasses, green duotone, the rain
 *                 reflected and sliding down both lenses: «NO.»
 *  S6  4.02–4.84  MACRO on the nearest round, then tilt down · THE HELD INSTANT. The round hangs in its frozen
 *                 ripples; Neo turns it in the air to look at it (a glint runs along the brass). Time snaps back:
 *                 every round drops, tumbling flat, clinking and bouncing on the pedestal disc and steel ring.
 *
 *  ACT III · HERO FRAME
 *  S7  4.84–5.96  LOW HERO → mythic pose · VEDO IL CODICE. A phosphor scanline wipes the code face and the real
 *                 slab is under it; the struts flare and go, the giant de-rezzes column by column, the rain drains
 *                 into the table and colour floods back. heroFrame + title at 5.18. A ring of glyphs races over the
 *                 whole table (every slab it passes hops), the spent rounds de-rez into green bits, then the two
 *                 beckoning nods — «fatti sotto» — and the settle.
 *
 * References: the opening digital rain; «Wake up, Neo… Follow the white rabbit»; «I know kung fu» (the upload);
 * the rooftop bullet-time dodge with its orbiting camera and air ripples; the hallway «No.» — rounds frozen in the
 * air, one plucked and examined, then dropped clinking; Neo finally SEEING the code (the world in green glyphs);
 * the code reflected in his sunglasses; the beckoning "come on".
 *
 * Sound (the character's theme plays underneath, so it stays sparse): vfx_glitch jack-in · keyboard ticks ·
 * stat_tick upload · gunfire (vfx_impact / clash_hit pitched up) · slowed card_whoosh under the ramp ·
 * vfx_shadow swell cut dead by mythic_timestop · rarity_rare glint · coin/tick clinks · vfx_glitch resolve ·
 * synergy_link · ui_hover ripple · card_place.
 */

type NF = THREE.Node<'float'>;
type V3 = readonly [number, number, number];

const GREEN_REF = '#22F06A';
const PHOSPHOR = '#D9FFE3';
const TERM = '#8CFFA8';
const CODE_BG = '#010805';
/** Multiply grade of the jacked-in world. */
const TINT = '#A8E6B4';
const BRASS = '#C9A24E';
const COPPER = '#B5683C';
const MUZZLE = '#FFE7B0';
const GOLD = '#E6B84C';

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
const T_TYPE1 = 0.08;
const T_TYPE2 = 0.52;
const T_S2 = 1.0;
const T_SIL = 1.05;
const T_FILL = 1.1;
const T_GIANT = 1.01;
const T_KUNGFU = 1.14;
const T_S3 = 1.82;
const T_VOLLEY = 1.86;
const T_RAMP = 2.0;
const T_WORLD_SLOW = 2.2;
const T_S4 = 2.3;
const T_LEAN = 2.36;
const T_UP = 2.98;
const T_S5 = 3.22;
const T_FIRE = 3.24;
const T_FREEZE = 3.56;
const T_CUTIN = 3.58;
const T_S6 = 4.02;
const T_GLINT = 4.2;
const T_DROP = 4.42;
const T_S7 = 4.84;
const T_RES = 4.86;
const T_HERO = 5.18;
const T_RIPPLE = 5.2;
const T_NOD = 5.46;
const T_SETTLE = 5.74;
const T_END = 5.96;
/** World clock speed in bullet time, and while time is stopped (not 0: the world still crawls, imperceptibly). */
const SLOW_SCALE = 0.12;
const FROZEN_SCALE = 0.015;

/* ── camera ── */
/** S1: the lens against the back wall of rain, tilting down with the falling code. */
const WAKE_A: CameraPose = { position: [0.08, 2.3, -2.05], target: [0, 2.55, -3.9], fov: 34 };
const WAKE_B: CameraPose = { position: [0.02, 2.15, -2.2], target: [0, 1.75, -3.9], fov: 32 };
/** S2: low and wide, the arc of rain and the giant behind the pedestal. */
const CONSTRUCT_A: CameraPose = { position: [0, 1.05, 6.3], target: [0, 2.5, -1.6], fov: 52 };
const CONSTRUCT_B: CameraPose = { position: [0, 1.15, 5.4], target: [0, 2.4, -1.4], fov: 50 };
/** S3: behind the agents' guns, low at the table edge. */
const AGENT_A: CameraPose = { position: [2.25, 1.72, 3.85], target: [0.05, 1.52, -0.55], fov: 33 };
const AGENT_B: CameraPose = { position: [1.95, 1.74, 3.4], target: [0.0, 1.5, -0.55], fov: 32 };
/** S4: the bullet-time orbit (inside the inner ring of rain), round a point low over the leaning silhouette. */
const ORBIT_T: V3 = [0, 1.42, -0.95];
const ORBIT = { yaw0: -104, yaw1: -30, pitch0: 15, pitch1: 8, dist0: 2.3, dist1: 2.3, fov: 54, segs: 6 };
/** S5: frontal, the palm. */
const NO_A: CameraPose = { position: [0.32, 1.5, 3.4], target: [0.02, 1.47, -0.5], fov: 44 };
const NO_B: CameraPose = { position: [0.2, 1.55, 2.75], target: [0.02, 1.48, -0.5], fov: 43 };
/** S6: macro on the examined round, then the tilt down to the disc. */
const MACRO_A: CameraPose = { position: [1.3, 1.36, 1.02], target: [0.28, 1.2, 0.72], fov: 30 };
const MACRO_B: CameraPose = { position: [1.2, 1.33, 1.06], target: [0.29, 1.21, 0.74], fov: 29 };
const DROP_POSE: CameraPose = { position: [0.85, 1.25, 2.15], target: [0.18, 0.42, 0.25], fov: 40 };

/* ── digital rain (instanced vertical planes on an arc round the pedestal) ── */
const N_RAIN = 19;
const RAIN_ARC = 1.95;
const RAIN_W = 0.74;
const RAIN_H = 3.5;
const RAIN_COLS = 6;
const RAIN_ROWS = 25;
const RAIN_BASE_Y = 0.03;

/* ── the giant: Neo written in code ── */
const GIANT_AT: V3 = [0, 2.85, -4.2];
const GIANT_H = 5.3;
const G_COLS = 62;
const G_ROWS = 74;

/* ── rounds ── */
const BUL_SCALE = 1.5;
const BUL_R = 0.025;
/** Hidden under the floor until fired (still rendered, so their programs compile in the prelude). */
const PARK_Y = -6;
/** Seconds of the fast leg of the stopped volley (start → braking point). */
const D1 = 0.11;
/** Distance before the stop point where a round starts to crawl. */
const SLOW_LEN = 1.15;
const MAX_RINGS = 480;
/** The «No.» volley: freeze point (offset from the slab centre) and where each round comes from. */
const SHOTS: readonly { at: V3; from: V3 }[] = [
  { at: [-0.98, 0.42, 0.18], from: [-1, 0.22, 0.35] },
  { at: [0.95, 0.56, 0.06], from: [1, 0.3, 0.12] },
  { at: [-0.74, -0.6, 0.3], from: [-0.8, -0.04, 0.7] },
  { at: [1.02, -0.4, 0.3], from: [0.9, 0.02, 0.55] },
  { at: [-0.36, 0.98, 0.24], from: [-0.35, 0.5, 0.8] },
  { at: [0.52, 1.0, -0.2], from: [0.42, 0.6, -0.7] },
  { at: [-1.12, -0.06, -0.26], from: [-0.72, 0.05, -0.72] },
  { at: [1.14, 0.12, -0.3], from: [0.76, 0.1, -0.68] },
  { at: [0.1, -0.92, 0.46], from: [0.32, 0.02, 1] },
  // the hero round: fired past the lens, it hangs right in front of the silhouette and gets examined
  { at: [0.33, -0.2, 1.32], from: [0.24, 0.05, 1] },
];
const HERO = 9;
/** Firing order (alternating sides, the hero last). */
const ORDER = [0, 1, 6, 7, 2, 3, 5, 4, 8, 9] as const;
/** The dodged volley (S3–S4): start and lateral offset; they fly from behind the agents' lens to −z, over him. */
const DODGE: readonly { x0: number; x1: number; y: number; delay: number }[] = [
  { x0: 0.62, x1: 0.02, y: 1.62, delay: 0 },
  { x0: 0.95, x1: 0.3, y: 1.44, delay: 0.035 },
  { x0: 0.3, x1: -0.24, y: 1.8, delay: 0.07 },
  { x0: 1.2, x1: 0.52, y: 1.56, delay: 0.1 },
];
const DODGE_Z0 = 2.8;
const DODGE_ZMID = 0.9;
const DODGE_Z1 = -2.3;
const DODGE_Z2 = -5.2;
/** The Matrix lean (radians, backwards about the slab's bottom edge). */
const LEAN = -1.1;

/* ── table code ripple ── */
const RIP_R = 9.5;
const RIP_DUR = 0.8;
/** Seconds for the (power1.out) ripple of radius RIP_R to reach distance d. */
const ripArrival = (d: number): number => RIP_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / RIP_R)));

/* ── Neo's portrait (fractions of the image from the top-left), measured on public/assets/portraits/neo.webp ── */
const FACE_FOCUS = [0.4, 0.19] as const;
const LENS_L = [0.336, 0.167] as const;
const LENS_R = [0.461, 0.165] as const;
const LENS_SIZE = [0.1, 0.05] as const;

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** A crisp stop: brakes, but still moving at 40 % of its mean speed when «No.» freezes it. */
const BRAKE = (p: number): number => p * (2 - p) * 0.6 + p * 0.4;

/** Deterministic pseudo-random sequence (framings depend on the rain layout, so it never changes). */
function seeded(seed: number): () => number {
  let s = seed % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

/* ── glyph atlas: 8 × 8 white glyphs on black (built once per session, uploaded per cinematic) ─────────── */
const ATLAS_N = 8;
const MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
const KANA_FONT =
  '"MS Gothic", "Osaka-Mono", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans Mono CJK JP", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
const DIGITS = '0123456789';
const SYMBOLS = 'Z:."=*+-<>|¦';
const KANA = 'ｦｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜﾝ';
let atlasCanvas: HTMLCanvasElement | null = null;

/** True when the font stack really draws half-width katakana (two different kana must not render alike). */
function kanaAvailable(): boolean {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return false;
  const shot = (ch: string): Uint8ClampedArray => {
    g.clearRect(0, 0, 48, 48);
    g.fillStyle = '#ffffff';
    g.font = `700 36px ${KANA_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ch, 24, 24);
    return g.getImageData(0, 0, 48, 48).data;
  };
  const a = shot('ｱ');
  const b = shot('ﾈ');
  let ink = 0;
  let diff = 0;
  for (let i = 3; i < a.length; i += 4) {
    const va = a[i] ?? 0;
    ink += va;
    diff += Math.abs(va - (b[i] ?? 0));
  }
  return ink > 2000 && diff > ink * 0.2;
}

/** Font-free pseudo-katakana: two to four strokes on a 3 × 4 grid, mostly hung from a top bar. */
function strokeGlyph(g: CanvasRenderingContext2D, seed: number): void {
  const rnd = seeded(seed * 7919 + 1047);
  const X = [-14, 0, 14];
  const Y = [-21, -7, 7, 21];
  g.lineWidth = 6.5;
  g.lineCap = 'square';
  g.lineJoin = 'miter';
  g.beginPath();
  if (rnd() < 0.6) {
    g.moveTo(-14, -21);
    g.lineTo(14, -21);
  }
  const n = 2 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const x0 = X[Math.floor(rnd() * 3)] ?? 0;
    const y0 = Y[Math.floor(rnd() * 4)] ?? 0;
    const x1 = X[Math.floor(rnd() * 3)] ?? 0;
    const y1 = Y[Math.floor(rnd() * 4)] ?? 0;
    if (x0 === x1 && y0 === y1) continue;
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
  }
  g.stroke();
}

function glyphAtlas(): HTMLCanvasElement {
  if (atlasCanvas) return atlasCanvas;
  const S = 512;
  const C = S / ATLAS_N;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000000';
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const kana = kanaAvailable();
  for (let i = 0; i < ATLAS_N * ATLAS_N; i++) {
    g.save();
    g.translate((i % ATLAS_N) * C + C / 2, Math.floor(i / ATLAS_N) * C + C / 2);
    if (i < DIGITS.length) {
      g.font = `700 44px ${MONO}`;
      g.fillText(DIGITS.charAt(i), 0, 2);
    } else {
      g.scale(-1, 1); // the film's code is mirrored
      const j = i - DIGITS.length;
      if (j < SYMBOLS.length) {
        g.font = `700 44px ${MONO}`;
        g.fillText(SYMBOLS.charAt(j), 0, 2);
      } else if (kana) {
        g.font = `700 46px ${KANA_FONT}`;
        g.fillText(KANA.charAt((j - SYMBOLS.length) % KANA.length), 0, 2);
      } else {
        strokeGlyph(g, i);
      }
    }
    g.restore();
  }
  atlasCanvas = c;
  return c;
}

function makeAtlasTexture(fx: FxScope): THREE.CanvasTexture {
  const tex = fx.track(new THREE.CanvasTexture(glyphAtlas()));
  // glyph cells are addressed with floor(): no mipmaps, so cell borders never pick a blurry level
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Coverage of glyph `gi` (0..63) at cell-local (fu → right, fv ↓ down). */
function glyphMask(atlas: THREE.Texture, gi: NF, fu: NF, fv: NF): NF {
  const gy = floor(gi.mul(1 / ATLAS_N));
  const gx = gi.sub(gy.mul(ATLAS_N));
  const au = gx.add(fu).mul(1 / ATLAS_N);
  const av = float(1).sub(gy.add(fv).mul(1 / ATLAS_N));
  return texture(atlas, vec2(au, av)).r;
}

/* ── surfaces the spent rounds land on (pedestal disc, gear ring, base, step, table) ── */
function surfaceY(x: number, z: number): number {
  const r = Math.hypot(x - PEDESTAL.x, z - PEDESTAL.z);
  if (r < 0.92) return PEDESTAL.discTopY;
  if (r < 1.0) return 0.145;
  if (r < 1.17) return 0.235;
  if (r < PEDESTAL.baseR) return 0.145;
  if (r < PEDESTAL.baseR + 0.1) return 0.072;
  if (Math.abs(x) > 1.72 && Math.abs(z) < 2.42) return PANEL_TOP;
  return 0.03;
}

/** Pistol round along +Y, centred: brass case + copper ogive. */
function bulletGeometries(): { caseGeo: THREE.LatheGeometry; tipGeo: THREE.LatheGeometry } {
  const v = (x: number, y: number): THREE.Vector2 => new THREE.Vector2(x, y);
  const caseGeo = new THREE.LatheGeometry(
    [v(0, 0), v(BUL_R, 0), v(0.026, 0.004), v(0.022, 0.009), v(BUL_R, 0.013), v(BUL_R, 0.074), v(0.0238, 0.079)],
    18,
  );
  const tipGeo = new THREE.LatheGeometry(
    [v(0, 0.075), v(0.0236, 0.075), v(0.0236, 0.09), v(0.0218, 0.103), v(0.017, 0.116), v(0.0095, 0.127), v(0.003, 0.1335), v(0, 0.134)],
    18,
  );
  caseGeo.translate(0, -0.067, 0);
  tipGeo.translate(0, -0.067, 0);
  return { caseGeo, tipGeo };
}

/** A round in flight: pivot (position) → spin (examining yaw) → aim (flight / tumble orientation). */
interface Round {
  pivot: THREE.Group;
  spin: THREE.Group;
  aim: THREE.Group;
  qFly: THREE.Quaternion;
  qRing: THREE.Quaternion;
  last: THREE.Vector3;
  acc: number;
  wake: boolean;
}

interface Stopped extends Round {
  start: THREE.Vector3;
  mid: THREE.Vector3;
  stop: THREE.Vector3;
  land: THREE.Vector3;
  qLand: THREE.Quaternion;
  tumble: { k: number };
  stopTrail: ((fade?: number) => void) | null;
  launch: number;
  drop: number;
  fall: number;
  impact: number;
  pan: number;
}

interface Strut {
  mesh: THREE.Mesh;
  axis: 'x' | 'y' | 'z';
  len: number;
}

/**
 * The CRT terminal of S1 (DOM, on the cutscene overlay): two lines typed with a block cursor, driven by tweens on
 * the cutscene timeline so it follows skip / step like the rest.
 */
function terminal(c: Cut, fx: FxScope, lines: readonly { text: string; t: number; cps: number }[], hideAt: number): void {
  const { tl } = c;
  const box = el(
    'div',
    {
      position: 'absolute',
      left: '8vw',
      top: '36vh',
      fontFamily: OVERLAY_FONTS.mono,
      fontWeight: '500',
      fontSize: 'clamp(15px, 2.7vw, 38px)',
      lineHeight: '1.55',
      letterSpacing: '0.02em',
      color: TERM,
      textShadow: '0 0 6px rgba(70,255,130,0.9), 0 0 22px rgba(34,240,106,0.45)',
      whiteSpace: 'pre',
      opacity: '0',
    },
    overlayRoot(fx),
  );
  const rows = lines.map(() => {
    const row = el('div', { height: '1.55em' }, box);
    const txt = el('span', {}, row);
    const cur = el(
      'span',
      {
        display: 'inline-block',
        width: '0.58em',
        height: '1.02em',
        marginLeft: '0.06em',
        verticalAlign: '-0.14em',
        background: TERM,
        boxShadow: '0 0 10px rgba(60,255,120,0.9)',
        opacity: '0',
      },
      row,
    );
    return { txt, cur };
  });
  tl.set(box, { opacity: 1 }, Math.max(0, lines[0]!.t - 0.04));
  lines.forEach((ln, i) => {
    const r = rows[i]!;
    const dur = ln.text.length / ln.cps;
    const prog = { n: 0 };
    r.txt.textContent = '';
    if (i > 0) tl.set(rows[i - 1]!.cur, { opacity: 0 }, ln.t);
    tl.set(r.cur, { opacity: 1 }, ln.t);
    tl.fromTo(
      prog,
      { n: 0 },
      {
        n: ln.text.length,
        duration: dur,
        ease: 'none',
        immediateRender: false,
        onUpdate: () => {
          r.txt.textContent = ln.text.slice(0, Math.round(prog.n));
        },
      },
      ln.t,
    );
    // keyboard: a soft tick every few characters, the enter key at the end of the line
    for (let k = 0; k * 4 < ln.text.length; k++) {
      tl.call(() => fx.sfx('ui_hover', { volume: 0.16, rate: 2.0 + ((k * 7) % 5) * 0.08 }), [], ln.t + (k * 4) / ln.cps);
    }
    tl.call(() => fx.sfx('ui_click', { volume: 0.22, rate: 1.5 }), [], ln.t + dur + 0.02);
  });
  // the last cursor blinks until the cut, then the screen glitches out
  const last = rows[rows.length - 1]!;
  const tEnd = lines[lines.length - 1]!.t + lines[lines.length - 1]!.text.length / lines[lines.length - 1]!.cps;
  for (let t = tEnd + 0.09, on = false; t < hideAt - 0.02; t += 0.09, on = !on) tl.set(last.cur, { opacity: on ? 1 : 0 }, t);
  tl.set(box, { opacity: 0.35, x: -6 }, hideAt - 0.06);
  tl.set(box, { opacity: 0.9, x: 4 }, hideAt - 0.03);
  tl.set(box, { opacity: 0, x: 0 }, hideAt);
}

/* ── the cinematic ──────────────────────────────────────────────────────────────────────── */

const bulletTime: CinematicDef = {
  id: 'bullet-time',
  title: 'IL PROIETTILE NON ESISTE',
  subtitle: 'Neo — «No.» E il piombo resta sospeso nel codice.',
  owner: 'neo',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const rig = vfx.sm.rig;
    const code = mixHex(GREEN_REF, colors.primary, 0.3);
    const codeHot = mixHex(code, '#FFFFFF', 0.45);
    const core = rest.position.clone();
    const discTop = pedestalTop.clone().setY(pedestalTop.y + 0.02);
    const atlas = makeAtlasTexture(fx);
    const voices: (Voice | null)[] = [];
    const rnd = seeded(4242);

    /* the world's own clock: slows with vfx.timeScale, so rain, ripples and code glyphs freeze with time */
    const clock = uniform(0);
    let clockS = 0;

    /* everything this sequence bends is put back, even if it is skipped mid-freeze */
    let slowed = false;
    let stilled = false;
    let dimmed = false;
    fx.onDispose(() => {
      if (slowed) vfx.timeScale = 1;
      if (stilled) {
        rig.breathing = 1;
        rig.parallax = 1;
      }
      if (dimmed) {
        gsap.killTweensOf(slab.dim);
        slab.dim.value = 0;
      }
      slowed = stilled = dimmed = false;
    });
    const setWorld = (scale: number, t: number, dur = 0): void => {
      tl.call(() => {
        slowed = true;
      }, [], t);
      if (dur > 0) tl.to(vfx, { timeScale: scale, duration: dur, ease: 'power2.out' }, t);
      else tl.set(vfx, { timeScale: scale }, t);
    };

    /* ── colour uniforms (shared by every material below) ── */
    const codeCol = uniform(new THREE.Color(code));
    const headCol = uniform(new THREE.Color(PHOSPHOR));
    const bgCol = uniform(new THREE.Color(CODE_BG));

    /* ── world grade: multiply sphere around the lens ── */
    const tintK = uniform(0);
    const tintCol = uniform(new THREE.Color(TINT));
    const tintMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.BackSide,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        fog: false,
      }),
    );
    tintMat.colorNode = mix(vec3(1, 1, 1), tintCol, tintK);
    tintMat.opacityNode = float(1);
    const tint = fx.add(new THREE.Mesh(new THREE.SphereGeometry(3, 24, 16), tintMat));
    tint.renderOrder = 30;
    tint.frustumCulled = false;
    tint.position.copy(fx.camera.position);

    /* ── the «No.» pulse running through every wall of code (world space, from the slab) ── */
    const pulseC = uniform(core.clone());
    const pulseR = uniform(0);
    const pulseI = uniform(0);
    const pulseAt = (): NF => smoothstep(0.5, 0, abs(length(positionWorld.sub(pulseC)).sub(pulseR))).mul(pulseI);

    /* ── digital rain ── */
    const rainArr = new Float32Array(N_RAIN * 4);
    const rainAttr = new THREE.InstancedBufferAttribute(rainArr, 4);
    const rainOp = uniform(0);
    const rainI = uniform(2.1);
    const pour = uniform(0);
    const drain = uniform(-0.1);
    const rainMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    {
      const aR = instancedBufferAttribute<'vec4'>(rainAttr, 'vec4'); // seed, depth fade, speed, —
      const u = uv();
      const colF = u.x.mul(RAIN_COLS);
      const col = floor(colF);
      const fu = fract(colF);
      const yd = float(1).sub(u.y); // 0 top → 1 bottom
      const rowF = yd.mul(RAIN_ROWS);
      const row = floor(rowF);
      const fv = fract(rowF);
      const cs = hash(col.mul(13.17).add(aR.x.mul(71.3)));
      const speed = cs.mul(10).add(8).mul(aR.z); // rows per second
      const len = hash(cs.mul(37.1).add(2.3)).mul(11).add(6); // trail length in rows
      const period = len.add(RAIN_ROWS + 2);
      const head = fract(clock.mul(speed).div(period).add(hash(cs.add(9.1)))).mul(period).sub(1);
      const d = head.sub(row);
      const trail = float(1).sub(d.div(len)).clamp(0, 1).pow(1.7).mul(step(0, d));
      const lead = step(0, d).mul(step(d, 1));
      const gs = hash(col.mul(7.31).add(row.mul(113.7)).add(aR.x.mul(19.3)));
      const flick = floor(clock.mul(gs.mul(5).add(1.5)).add(gs.mul(13)));
      const gi = floor(hash(gs.mul(43.7).add(flick.mul(0.917))).mul(ATLAS_N * ATLAS_N));
      const g = glyphMask(atlas, gi, fu, fv);
      const pulse = pulseAt();
      // pour in from the top, drain away from the top
      const pourFront = smoothstep(0.07, 0, abs(yd.sub(pour))).mul(step(pour, 1.02));
      const shown = smoothstep(pour, pour.sub(0.08), yd).mul(smoothstep(drain.sub(0.08), drain, yd));
      const edge = smoothstep(0, 0.1, u.x).mul(smoothstep(1, 0.9, u.x)).mul(smoothstep(0, 0.05, u.y)).mul(smoothstep(1, 0.82, u.y));
      const bright = trail.add(lead.mul(1.6)).add(0.07).add(pulse.mul(1.4)).add(pourFront.mul(1.8));
      const hot = lead.add(pulse.mul(0.8)).add(pourFront).clamp(0, 1);
      rainMat.colorNode = mix(codeCol, headCol, hot).mul(bright).mul(rainI);
      rainMat.opacityNode = g.mul(edge).mul(shown).mul(aR.y).mul(rainOp);
    }
    const rain = fx.add(new THREE.InstancedMesh(new THREE.PlaneGeometry(RAIN_W, RAIN_H), rainMat, N_RAIN));
    rain.frustumCulled = false;
    rain.renderOrder = 32;
    {
      const dummy = new THREE.Object3D();
      const mid = (N_RAIN - 1) / 2;
      for (let i = 0; i < N_RAIN; i++) {
        const a = -RAIN_ARC + (2 * RAIN_ARC * i) / (N_RAIN - 1) + (i === mid ? 0 : (rnd() - 0.5) * 0.05);
        // the centre plane is the S1 macro's subject: exactly behind the pedestal, on the outer ring
        const r = i === mid ? 3.3 : (i % 2 === 0 ? 2.55 : 3.28) + rnd() * 0.18;
        dummy.position.set(PEDESTAL.x + Math.sin(a) * r, RAIN_BASE_Y + RAIN_H / 2, PEDESTAL.z - Math.cos(a) * r);
        dummy.rotation.set(0, -a, 0); // facing the pedestal
        dummy.updateMatrix();
        rain.setMatrixAt(i, dummy.matrix);
        const fade = (Math.abs(a) > 1.45 ? 0.6 : 1) * (0.8 + rnd() * 0.2);
        rainArr[i * 4] = i * 1.618 + rnd() * 10;
        rainArr[i * 4 + 1] = i === mid ? 1 : fade;
        rainArr[i * 4 + 2] = 0.8 + rnd() * 0.45;
      }
      rain.instanceMatrix.needsUpdate = true;
      rainAttr.needsUpdate = true;
    }

    /* ── NEO AS CODE: the giant, his portrait written in falling glyphs ── */
    const gReveal = uniform(0);
    const gOut = uniform(0);
    const gI = uniform(2.3);
    const giantMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const pTexFull = c.portrait.texture;
    const pAspect = c.portrait.w / Math.max(1, c.portrait.h);
    {
      const u = uv();
      const yd = float(1).sub(u.y); // 0 top → 1 bottom
      const cx = u.x.mul(G_COLS);
      const cy = yd.mul(G_ROWS);
      const ci = floor(cx);
      const cj = floor(cy);
      const fu = fract(cx);
      const fv = fract(cy);
      // the portrait sampled once per glyph cell (texture v runs bottom → top)
      const cu = ci.add(0.5).div(G_COLS);
      const cvb = float(1).sub(cj.add(0.5).div(G_ROWS));
      const lumAt = (du: number, dv: number): NF => luminance(texture(pTexFull, vec2(cu.add(du), cvb.add(dv))).rgb);
      // the backdrop of this portrait is pure white: key it out (the face peaks at ~0.97)
      const figOf = (l: NF): NF => smoothstep(0.996, 0.982, l);
      const lum = lumAt(0, 0);
      const fig = figOf(lum);
      const ex = 1 / G_COLS;
      const ey = 1 / G_ROWS;
      const figN = figOf(lumAt(ex, 0)).min(figOf(lumAt(-ex, 0))).min(figOf(lumAt(0, ey))).min(figOf(lumAt(0, -ey)));
      const rim = fig.mul(float(1).sub(figN));
      // rain heads running down through him
      const cs = hash(ci.mul(13.17).add(5.3));
      const speed = cs.mul(9).add(7);
      const len = hash(cs.mul(37.1).add(2.3)).mul(16).add(10);
      const period = len.add(G_ROWS + 4);
      const head = fract(clock.mul(speed).div(period).add(hash(cs.add(9.1)))).mul(period).sub(2);
      const d = head.sub(cj);
      const trail = float(1).sub(d.div(len)).clamp(0, 1).pow(1.5).mul(step(0, d));
      const lead = step(0, d).mul(step(d, 1));
      const gs = hash(ci.mul(7.31).add(cj.mul(113.7)).add(3.1));
      const flick = floor(clock.mul(gs.mul(5).add(1.5)).add(gs.mul(13)));
      const gi = floor(hash(gs.mul(43.7).add(flick.mul(0.917))).mul(ATLAS_N * ATLAS_N));
      const g = glyphMask(atlas, gi, fu, fv);
      // upload: each column writes him in top → bottom, behind a white-hot write head
      const delayIn = hash(ci.mul(3.37).add(17)).mul(0.38);
      const wf = gReveal.mul(1.42).sub(delayIn);
      const written = step(yd, wf);
      const writing = smoothstep(0.045, 0, abs(yd.sub(wf))).mul(step(gReveal, 0.999)).mul(step(0.001, gReveal));
      // de-rez: the columns drain out from the top
      const delayOut = hash(ci.mul(5.91).add(3)).mul(0.36);
      const of = gOut.mul(1.42).sub(delayOut);
      const kept = step(of, yd);
      const draining = smoothstep(0.04, 0, abs(yd.sub(of))).mul(step(0.001, gOut)).mul(step(gOut, 0.999));
      // frame: dissolves into the haze at the feet, soft at the sides
      const frame = smoothstep(0.0, 0.2, u.y).mul(smoothstep(0, 0.05, u.x)).mul(smoothstep(1, 0.95, u.x));
      const pulse = pulseAt();
      // a soft glowing block under every glyph: from far the portrait reads as a code mosaic, up close as glyphs
      const block = smoothstep(0.5, 0.36, abs(fu.sub(0.5)).max(abs(fv.sub(0.5))));
      const tone = lum.pow(1.35);
      const level = fig.mul(tone.mul(1.45).add(0.12)).add(rim.mul(0.85));
      const heads = writing.add(draining).mul(fig.max(rim));
      const lit = level.mul(trail.mul(0.9).add(lead.mul(1.5)).add(0.75)).add(pulse.mul(fig).mul(1.3)).add(heads.mul(2.2));
      const hot = lead.mul(fig).add(pulse.mul(0.6)).add(heads).add(tone.pow(3).mul(fig).mul(0.55)).clamp(0, 1);
      const ink = g.max(block.mul(0.42));
      giantMat.colorNode = mix(codeCol, headCol, hot).mul(lit).mul(gI).mul(g.mul(0.9).add(0.55));
      giantMat.opacityNode = ink.mul(written.max(writing)).mul(kept.max(draining)).mul(frame).mul(fig.max(rim)).min(1);
    }
    const giant = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(GIANT_H * pAspect, GIANT_H), giantMat));
    giant.position.set(GIANT_AT[0], GIANT_AT[1], GIANT_AT[2]);
    giant.renderOrder = 31;
    giant.frustumCulled = false;

    /* ── bullet wakes: instanced ripple rings (perpendicular to the flight, aged by the world clock) ── */
    const ringArr = new Float32Array(MAX_RINGS * 4);
    for (let i = 0; i < MAX_RINGS; i++) {
      ringArr[i * 4] = -1e5;
      ringArr[i * 4 + 1] = 1;
    }
    const ringAttr = new THREE.InstancedBufferAttribute(ringArr, 4);
    ringAttr.setUsage(THREE.DynamicDrawUsage);
    const ringCol = uniform(new THREE.Color(mixHex(PHOSPHOR, code, 0.35)));
    const ringI = uniform(1.5);
    const ringMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    {
      const aW = instancedBufferAttribute<'vec4'>(ringAttr, 'vec4'); // birth, life, intensity, seed
      const r = length(uv().sub(0.5).mul(2));
      const age = clock.sub(aW.x);
      const p = age.div(aW.y).clamp(0, 1);
      const alive = step(0, age).mul(step(age, aW.y));
      const rad = float(1).sub(float(1).sub(p).pow(2)).mul(0.82).add(0.14);
      const w = p.mul(0.09).add(0.035);
      const band = smoothstep(w, 0, abs(r.sub(rad)));
      const echo = smoothstep(w.mul(0.4), 0, abs(r.sub(rad.mul(0.78)))).mul(0.35);
      const fade = float(1).sub(p).pow(1.4);
      ringMat.colorNode = ringCol.mul(aW.z).mul(ringI);
      ringMat.opacityNode = band.add(echo).mul(fade).mul(alive).mul(step(r, 1));
    }
    const rings = fx.add(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), ringMat, MAX_RINGS));
    rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    {
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < MAX_RINGS; i++) rings.setMatrixAt(i, zero);
      rings.instanceMatrix.needsUpdate = true;
    }
    rings.frustumCulled = false;
    rings.renderOrder = 33;
    let ringCursor = 0;
    let ringDirty = false;
    const _m = new THREE.Matrix4();
    const _s = new THREE.Vector3();
    const _p = new THREE.Vector3();
    const spawnRing = (p: THREE.Vector3, q: THREE.Quaternion, size: number, life: number, inten: number): void => {
      const i = ringCursor;
      ringCursor = (ringCursor + 1) % MAX_RINGS;
      _s.setScalar(size);
      _m.compose(p, q, _s);
      rings.setMatrixAt(i, _m);
      ringArr[i * 4] = clockS;
      ringArr[i * 4 + 1] = life;
      ringArr[i * 4 + 2] = inten;
      ringArr[i * 4 + 3] = Math.random();
      ringDirty = true;
    };

    /* ── Neo as code on the pedestal: glyph-portrait face + wireframe struts. silRoot (rest pose) → lean (pivot on
          the slab's bottom edge, for the Matrix dodge) → silBody (the slab volume). ── */
    const silRoot = fx.add(new THREE.Group());
    silRoot.position.copy(rest.position);
    silRoot.rotation.copy(rest.rotation);
    const lean = new THREE.Group();
    lean.position.y = -SLAB.H / 2;
    silRoot.add(lean);
    const silBody = new THREE.Group();
    silBody.position.y = SLAB.H / 2;
    lean.add(silBody);
    const fill = uniform(0);
    const wipe = uniform(0);
    const faceI = uniform(1);
    const faceMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide }),
    );
    {
      const FC = 11;
      const FR = 18;
      const u = uv();
      const yd = float(1).sub(u.y);
      const cx = u.x.mul(FC);
      const cy = yd.mul(FR);
      const ci = floor(cx);
      const cj = floor(cy);
      const fu = fract(cx);
      const fv = fract(cy);
      // portrait luminance sampled once per cell: Neo's face, drawn in code
      const cu = ci.add(0.5).div(FC);
      const cv = float(1).sub(cj.add(0.5).div(FR));
      const wu = cu.sub(0.06).div(0.88);
      const wv = cv.sub(0.12).div(0.64);
      const inWin = step(0, wu).mul(step(wu, 1)).mul(step(0, wv)).mul(step(wv, 1));
      const pTex = slab.portraitNode.value as THREE.Texture;
      const pix = texture(pTex, vec2(wu, wv).mul(slab.portraitRepeat).add(slab.portraitOffset));
      const lum = dot(pix.rgb, vec3(0.3, 0.59, 0.11)).mul(inWin);
      const frameLvl = float(1).sub(inWin).mul(0.32);
      const gs = hash(ci.mul(7.7).add(cj.mul(131.9)).add(4.2));
      const flick = floor(clock.mul(gs.mul(4).add(1.2)).add(gs.mul(11)));
      const gi = floor(hash(gs.mul(29.3).add(flick.mul(0.613))).mul(ATLAS_N * ATLAS_N));
      const g = glyphMask(atlas, gi, fu, fv);
      // the face rains in: each column fills top → bottom, with its own delay
      const colDelay = hash(ci.mul(3.37).add(17)).mul(0.4);
      const fillRow = fill.mul(1.4).sub(colDelay).mul(FR);
      const filled = step(cj, fillRow);
      const fillHead = filled.mul(step(fillRow.sub(1.5), cj)).mul(step(fill, 0.999));
      // a slow highlight running down every column
      const hdd = fract(clock.mul(0.55).add(hash(ci.add(0.7)))).mul(FR * 1.7).sub(cj);
      const run = step(0, hdd).mul(smoothstep(5, 0, hdd));
      // blueprint of the slab front: outline, portrait window, plaque, footer
      const q = u.sub(0.5).mul(vec2(SLAB.W, SLAB.H));
      const rect = (cy0: number, hw: number, hh: number): NF => abs(q.x).sub(hw).max(abs(q.y.sub(cy0)).sub(hh));
      const lineAt = (sd: NF): NF => smoothstep(0.007, 0, abs(sd));
      const lines = lineAt(rect(0, 0.482, 0.782))
        .max(lineAt(rect(-0.085, 0.44, 0.515)))
        .max(lineAt(rect(0.592, 0.44, 0.129)))
        .max(lineAt(rect(-0.672, 0.44, 0.052)));
      const level = lum.mul(1.7).add(frameLvl).add(0.06).add(run.mul(0.6)).add(fillHead.mul(1.4));
      const hot = fillHead.add(run.mul(0.3)).add(lum.pow(3).mul(0.6)).clamp(0, 1);
      const glyphs = mix(codeCol, headCol, hot).mul(g.mul(level).mul(faceI).mul(1.6));
      const body = bgCol.mul(1).add(glyphs).add(codeCol.mul(lines.mul(1.8).mul(faceI)));
      // the resolve: a phosphor scanline, real slab above it, code below
      const unresolved = step(wipe, yd);
      const scan = smoothstep(0.03, 0, abs(yd.sub(wipe))).mul(step(0.0001, wipe)).mul(step(wipe, 1));
      faceMat.colorNode = mix(body, headCol.mul(4.5), scan);
      faceMat.opacityNode = filled.mul(unresolved).mul(0.92).max(scan);
    }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(SLAB.W, SLAB.H), faceMat);
    face.position.z = SLAB.D / 2 + 0.016;
    face.renderOrder = 31;
    face.frustumCulled = false;
    silBody.add(face);

    const strutH = fx.glowMaterial({ color: codeHot, intensity: 2.6, opacity: 0 });
    const strutGeo = new THREE.BoxGeometry(1, 1, 1);
    const struts: Strut[] = [];
    {
      const T = 0.011;
      const hw = SLAB.W / 2 + 0.006;
      const hh = SLAB.H / 2 + 0.006;
      const hd = SLAB.D / 2 + 0.006;
      const add = (axis: 'x' | 'y' | 'z', len: number, x: number, y: number, z: number): void => {
        const mesh = new THREE.Mesh(strutGeo, strutH.material);
        mesh.position.set(x, y, z);
        mesh.scale.set(axis === 'x' ? 0.0001 : T, axis === 'y' ? 0.0001 : T, axis === 'z' ? 0.0001 : T);
        mesh.renderOrder = 31;
        mesh.frustumCulled = false;
        silBody.add(mesh);
        struts.push({ mesh, axis, len });
      };
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add('y', hh * 2, sx * hw, 0, sz * hd);
      for (const sy of [-1, 1]) for (const sz of [-1, 1]) add('x', hw * 2, 0, sy * hh, sz * hd);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) add('z', hd * 2, sx * hw, sy * hh, 0);
    }

    /* ── rounds ── */
    const bulRim = uniform(0.45);
    const rimCol = uniform(new THREE.Color(codeHot));
    const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
    const brassMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: BRASS, metalness: 1, roughness: 0.26 }));
    brassMat.emissiveNode = rimCol.mul(fres.mul(bulRim));
    const copperMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: COPPER, metalness: 1, roughness: 0.3 }));
    copperMat.emissiveNode = rimCol.mul(fres.mul(bulRim));
    const bgeo = bulletGeometries();
    const makeRound = (park: THREE.Vector3, dir: THREE.Vector3): Round => {
      const pivot = fx.add(new THREE.Group());
      pivot.position.set(park.x, PARK_Y, park.z);
      pivot.scale.setScalar(BUL_SCALE);
      const spin = new THREE.Group();
      const aim = new THREE.Group();
      const qFly = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
      aim.quaternion.copy(qFly);
      pivot.add(spin);
      spin.add(aim);
      const caseMesh = new THREE.Mesh(bgeo.caseGeo, brassMat);
      const tipMesh = new THREE.Mesh(bgeo.tipGeo, copperMat);
      caseMesh.frustumCulled = tipMesh.frustumCulled = false;
      aim.add(caseMesh, tipMesh);
      return {
        pivot,
        spin,
        aim,
        qFly,
        qRing: new THREE.Quaternion().setFromUnitVectors(Z_AXIS, dir),
        last: park.clone(),
        acc: 0,
        wake: false,
      };
    };

    // the «No.» volley
    const bullets: Stopped[] = SHOTS.map((shot, i) => {
      const out = new THREE.Vector3(shot.from[0], shot.from[1], shot.from[2]).normalize();
      const stop = new THREE.Vector3(core.x + shot.at[0], core.y + shot.at[1], core.z + shot.at[2]);
      const start = stop.clone().addScaledVector(out, i === HERO ? 7 : 6.2);
      const mid = stop.clone().addScaledVector(out, SLOW_LEN);
      const dir = out.clone().negate();
      const heading = new THREE.Vector3(dir.x, 0, dir.z);
      if (heading.lengthSq() < 0.04) heading.set(1, 0, 0);
      heading.normalize().applyAxisAngle(Y_AXIS, (rnd() - 0.5) * 1.2);
      const qLand = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, heading);
      const lx = stop.x + out.x * 0.16 + (rnd() - 0.5) * 0.1;
      const lz = stop.z + out.z * 0.16 + (rnd() - 0.5) * 0.1;
      const land = new THREE.Vector3(lx, surfaceY(lx, lz) + BUL_R * BUL_SCALE, lz);
      const impact = 0.14 + 0.055 * Math.max(0, stop.y - land.y);
      const k = ORDER.indexOf(i as (typeof ORDER)[number]);
      return {
        ...makeRound(start, dir),
        start,
        mid,
        stop,
        land,
        qLand,
        tumble: { k: 0 },
        stopTrail: null,
        launch: T_FIRE + Math.max(0, k) * 0.011,
        drop: T_DROP + rnd() * 0.07,
        fall: impact / 0.3636, // bounce.out lands its first contact at 36.4 % of the tween
        impact,
        pan: THREE.MathUtils.clamp(stop.x / 2, -0.8, 0.8),
      };
    });
    const hero = bullets[HERO]!;

    // the dodged volley
    const dodgers = DODGE.map((d) => {
      const a = new THREE.Vector3(d.x0, d.y, DODGE_Z0);
      const b = new THREE.Vector3(d.x1, d.y - 0.05, DODGE_Z2);
      const dir = b.clone().sub(a).normalize();
      const at = (z: number): THREE.Vector3 => a.clone().lerp(b, (DODGE_Z0 - z) / (DODGE_Z0 - DODGE_Z2));
      return { r: makeRound(a, dir), p0: a, p1: at(DODGE_ZMID), p2: at(DODGE_Z1), p3: b, launch: T_VOLLEY + d.delay };
    });
    const allRounds: Round[] = [...bullets, ...dodgers.map((d) => d.r)];

    /* ── the glint on the examined round ── */
    const glintI = uniform(0);
    const glintCol = uniform(new THREE.Color('#F4FFF0'));
    const glintMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    {
      const q = uv().sub(0.5).mul(2);
      const ax = abs(q.x);
      const ay = abs(q.y);
      const r = length(q);
      const rays = smoothstep(0.035, 0, ay)
        .mul(float(1).sub(ax).max(0).pow(2.4))
        .max(smoothstep(0.035, 0, ax).mul(float(1).sub(ay).max(0).pow(2.4)));
      const core0 = smoothstep(0.16, 0, r);
      glintMat.colorNode = glintCol.mul(glintI);
      glintMat.opacityNode = rays.add(core0).min(1);
    }
    const glint = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glintMat));
    glint.renderOrder = 34;
    glint.frustumCulled = false;
    glint.scale.setScalar(0.0001);

    /* ── the final code ripple over the table ── */
    const ripProg = uniform(0);
    const ripI = uniform(0);
    const ripMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    {
      const pp = uv().sub(0.5).mul(RIP_R * 2);
      const r = length(pp);
      const d = ripProg.mul(RIP_R).sub(r); // > 0 behind the front
      const band = smoothstep(0, 0.06, d).mul(smoothstep(1.3, 0.25, d));
      const front = smoothstep(0.05, 0, abs(d));
      const cf = pp.div(0.17);
      const ci = floor(cf);
      const f = fract(cf);
      const gs = hash(ci.x.mul(17.3).add(ci.y.mul(91.1)));
      const gi = floor(hash(gs.mul(13.1).add(floor(clock.mul(6).add(gs.mul(7))).mul(0.37))).mul(ATLAS_N * ATLAS_N));
      const g = glyphMask(atlas, gi, f.x, f.y).mul(step(0.35, gs));
      const life = float(1).sub(ripProg).pow(0.8);
      ripMat.colorNode = mix(codeCol, headCol, front).mul(ripI).mul(g.mul(band).mul(1.4).add(front.mul(2.2)));
      ripMat.opacityNode = g.mul(band).add(front).mul(life).mul(step(r, RIP_R)).min(1);
    }
    const ripple = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(RIP_R * 2, RIP_R * 2), ripMat));
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.set(PEDESTAL.x, PANEL_TOP + 0.006, PEDESTAL.z);
    ripple.renderOrder = 25;
    ripple.frustumCulled = false;

    /* ── per frame: world clock, lens-bound grade, billboards, wakes, tumbling rounds ── */
    fx.onUpdate((dt) => {
      clockS += dt;
      clock.value = clockS;
      tint.position.copy(fx.camera.position);
      glint.quaternion.copy(fx.camera.quaternion);
      giant.quaternion.copy(fx.camera.quaternion);
      for (const b of allRounds) {
        if (!b.wake) continue;
        const pos = b.pivot.position;
        const d = pos.distanceTo(b.last);
        if (d > 1e-5) {
          const fast = d > 0.12;
          const spacing = fast ? 0.24 : 0.13;
          let next = Math.max(0, spacing - b.acc);
          while (next <= d) {
            _p.lerpVectors(b.last, pos, next / d);
            spawnRing(_p, b.qRing, fast ? 0.22 : 0.36, fast ? 0.16 : 0.32, fast ? 0.32 : 1);
            next += spacing;
          }
          b.acc = d - (next - spacing);
          b.last.copy(pos);
        }
      }
      for (const b of bullets) if (b.tumble.k > 0) b.aim.quaternion.slerpQuaternions(b.qFly, b.qLand, b.tumble.k);
      if (ringDirty) {
        rings.instanceMatrix.needsUpdate = true;
        ringAttr.needsUpdate = true;
        ringDirty = false;
      }
    });

    /* small helpers */
    const setTint = (lift: number, duration: number): void => {
      vfx.rm.post.flashColor.value.set(code);
      fx.post('flash', lift, duration);
    };
    const muzzle = (t: number, at: V3, key: string, rate: number, pan: number): void => {
      tl.call(() => {
        fx.sfx(key, { volume: 0.42, rate, pan });
        fx.light(at, { color: MUZZLE, intensity: 14, duration: 0.09, distance: 7 });
      }, [], t);
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.8, key: 0.02, duration: 0.3 });

    // S1 — WAKE UP: the lens against the wall of rain, the terminal types
    c.shot(0, WAKE_A, { to: WAKE_B, hold: T_S2, ease: 'sine.inOut' });
    tl.call(() => {
      voices.push(fx.sfx('vfx_glitch', { volume: 0.55, rate: 0.72 }));
      fx.post('saturation', 0.8, 0.4);
      fx.post('chroma', 0.0016, 0.3);
      fx.edgeGlow(code, 0.12, 0.4);
    }, [], 0);
    tl.to(tintK, { value: 0.62, duration: 0.42, ease: 'power2.out' }, 0);
    tl.to(rainOp, { value: 1, duration: 0.2, ease: 'power1.out' }, 0);
    tl.fromTo(pour, { value: 0 }, { value: 1.12, duration: 0.5, ease: 'power1.in', immediateRender: false }, 0.02);
    terminal(
      c,
      fx,
      [
        { text: 'Svegliati, Neo…', t: T_TYPE1, cps: 38 },
        { text: 'Segui il coniglio bianco.', t: T_TYPE2, cps: 72 },
      ],
      T_S2,
    );

    // S2 — THE CONSTRUCT: wide and low, the giant written in code, the wireframe slab on the pedestal
    c.shot(T_S2, CONSTRUCT_A, { to: CONSTRUCT_B, hold: T_S3 - T_S2 + 0.05, ease: 'sine.out' });
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.5, rate: 1.05 });
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.55 });
      fx.key({ color: codeHot, intensity: 0.4, angle: 0.24, duration: 0.3 });
      fx.pedestalGlow(code, 2.2, 0.3);
      fx.haze(code, 0.5, 1.0);
      fx.light([0, 3.0, -3.4], { color: code, intensity: 6, distance: 8, duration: 0.9, attack: 0.4 });
    }, [], T_S2);
    tl.fromTo(gReveal, { value: 0 }, { value: 1, duration: 0.78, ease: 'power1.inOut', immediateRender: false }, T_GIANT);
    tl.to(strutH.opacity, { value: 1, duration: 0.08 }, T_SIL);
    struts.forEach((st, i) => {
      const t = T_SIL + (i < 4 ? i * 0.03 : 0.1 + (i - 4) * 0.022);
      tl.to(st.mesh.scale, { [st.axis]: st.len, duration: 0.2, ease: 'power3.out' }, t);
    });
    tl.to(fill, { value: 1, duration: 0.38, ease: 'power1.inOut' }, T_FILL);
    [0.0, 0.09, 0.18, 0.27, 0.36].forEach((dt, i) => {
      tl.call(() => fx.sfx('stat_tick', { volume: 0.5, rate: 1.4 + i * 0.12 }), [], T_FILL + dt);
    });
    tl.call(() => {
      fx.shockwave(discTop, { color: code, radius: 1.1, duration: 0.4, facing: 'y', intensity: 2.2, thickness: 0.05 });
      fx.burst({
        count: 28,
        at: discTop,
        ring: { radius: [0.3, 0.85] },
        velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.5, 1.4] },
        life: [0.4, 0.7],
        size: [0.012, 0.026],
        color: [code, codeHot],
        drag: 1.2,
        gravity: -0.3,
        shape: 'square',
        intensity: 2.4,
      });
    }, [], T_SIL + 0.04);
    tl.call(() => fx.sfx('synergy_link', { volume: 0.32, rate: 0.9 }), [], T_GIANT + 0.72);
    c.caption(T_KUNGFU, { speaker: 'Neo', line: 'Conosco il kung fu.', original: 'I know kung fu.', cps: 34, hold: 0.62 });

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — GUNFIRE: behind the agents' guns, the volley tears away towards him; overcrank
    c.shot(T_S3, AGENT_A, { to: AGENT_B, hold: T_S4 - T_S3 + 0.1, ease: 'power2.out' });
    muzzle(T_VOLLEY - 0.01, [1.9, 1.8, 4.9], 'vfx_impact', 1.8, 0.5);
    muzzle(T_VOLLEY + 0.04, [0.6, 1.6, 5.1], 'vfx_impact', 1.65, 0.2);
    muzzle(T_VOLLEY + 0.075, [2.4, 1.5, 4.4], 'clash_hit', 1.9, 0.65);
    muzzle(T_VOLLEY + 0.105, [1.2, 2.0, 5.0], 'vfx_impact', 1.9, 0.35);
    tl.call(() => {
      fx.shake(0.14);
      fx.post('saturation', 0.72, 0.3);
    }, [], T_VOLLEY);
    for (const d of dodgers) {
      const r = d.r;
      const tA = 0.38;
      tl.call(() => {
        // the first wake ring only once the round is clear of the lens
        r.last.copy(d.p0);
        r.acc = -0.8;
        r.wake = true;
      }, [], d.launch);
      tl.fromTo(r.pivot.position, { x: d.p0.x, y: d.p0.y, z: d.p0.z }, { x: d.p1.x, y: d.p1.y, z: d.p1.z, duration: tA, ease: 'power1.out', immediateRender: false }, d.launch);
      tl.to(r.pivot.position, { x: d.p2.x, y: d.p2.y, z: d.p2.z, duration: T_UP + 0.06 - (d.launch + tA), ease: 'none' }, d.launch + tA);
      tl.to(r.pivot.position, { x: d.p3.x, y: d.p3.y, z: d.p3.z, duration: T_S5 - (T_UP + 0.06), ease: 'power2.in' }, T_UP + 0.06);
      tl.call(() => {
        r.wake = false;
      }, [], T_S5 - 0.01);
      tl.set(r.pivot.position, { y: PARK_Y }, T_S5);
    }
    // overcrank: everything slows (choreography, rain, sparks)…
    c.ramp(T_RAMP, 0.22, { in: 0.05, hold: 0.16, out: 0.1 });
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.7, rate: 0.5 });
      voices.push(fx.sfx('vfx_shadow', { volume: 0.5, rate: 0.7 }));
      fx.post('chroma', 0.004, 0.25);
      fx.fov(-2);
    }, [], T_RAMP);
    tl.to(tintK, { value: 0.78, duration: 0.3, ease: 'power1.in' }, T_RAMP);
    // …then the camera breaks free while the world stays slow: bullet time
    setWorld(SLOW_SCALE, T_WORLD_SLOW, 0.12);

    // S4 — BULLET TIME: the orbit, the Matrix lean
    {
      const pose = (k: number): CameraPose =>
        orbit({
          target: ORBIT_T,
          yaw: ORBIT.yaw0 + (ORBIT.yaw1 - ORBIT.yaw0) * k,
          pitch: ORBIT.pitch0 + (ORBIT.pitch1 - ORBIT.pitch0) * k,
          dist: ORBIT.dist0 + (ORBIT.dist1 - ORBIT.dist0) * k,
          fov: ORBIT.fov,
        });
      const dur = T_S5 - T_S4;
      const seg = dur / ORBIT.segs;
      c.shot(T_S4, pose(0), { roll: 0.06 });
      for (let i = 0; i < ORBIT.segs; i++) {
        const ease = i === 0 ? 'power1.in' : i === ORBIT.segs - 1 ? 'power1.out' : 'none';
        // ease-in/out segments are a touch shorter in angle so the speed stays continuous at the joins
        const k = (i + 1) / ORBIT.segs;
        c.move(T_S4 + i * seg, pose(k), seg, ease);
      }
      c.roll(T_S4 + 0.05, -0.04, dur - 0.1, 'sine.inOut');
    }
    tl.call(() => {
      stilled = true;
      rig.breathing = 0;
      fx.sfx('card_whoosh', { volume: 0.55, rate: 0.42 });
      fx.post('saturation', 0.66, 0.3);
    }, [], T_S4);
    tl.to(gI, { value: 0.7, duration: 0.15 }, T_S4);
    tl.to(gI, { value: 2.3, duration: 0.2 }, T_S5);
    tl.to(lean.rotation, { x: LEAN, duration: 0.3, ease: 'power3.out' }, T_LEAN);
    tl.to(lean.rotation, { x: LEAN * 0.93, duration: (T_UP - T_LEAN - 0.3) / 2, ease: 'sine.inOut', yoyo: true, repeat: 1 }, T_LEAN + 0.3);
    tl.to(lean.rotation, { x: 0, duration: 0.22, ease: 'power2.inOut' }, T_UP);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.62, pan: -0.3 }), [], T_LEAN + 0.32);
    tl.to(faceI, { value: 1.5, duration: 0.2 }, T_LEAN);
    tl.to(faceI, { value: 1, duration: 0.3 }, T_UP);

    // S5 — «NO.»: frontal, real time again, the second volley stops dead
    c.shot(T_S5, NO_A, { to: NO_B, hold: T_S6 - T_S5 + 0.05, roll: 0, rollTo: -0.04, ease: 'sine.out' });
    setWorld(1, T_S5);
    tl.call(() => {
      fx.post('saturation', 0.78, 0.2);
      fx.post('chroma', 0.002, 0.2);
      fx.shake(0.1);
    }, [], T_S5);
    muzzle(T_FIRE - 0.01, [-4.2, 1.6, 1.4], 'vfx_impact', 1.8, -0.6);
    muzzle(T_FIRE + 0.03, [4.4, 1.9, 1.0], 'vfx_impact', 1.65, 0.6);
    muzzle(T_FIRE + 0.065, [-3.6, 1.2, -3.0], 'clash_hit', 1.9, -0.35);
    muzzle(T_FIRE + 0.095, [1.6, 1.4, 5.6], 'vfx_impact', 1.9, 0.3);
    tl.call(() => voices.push(fx.sfx('vfx_shadow', { volume: 0.45, rate: 0.85 })), [], T_FIRE + 0.08);
    bullets.forEach((b) => {
      tl.fromTo(
        b.pivot.position,
        { x: b.start.x, y: b.start.y, z: b.start.z },
        { x: b.mid.x, y: b.mid.y, z: b.mid.z, duration: D1, ease: 'none', immediateRender: false },
        b.launch,
      );
      tl.to(b.pivot.position, { x: b.stop.x, y: b.stop.y, z: b.stop.z, duration: T_FREEZE - b.launch - D1, ease: BRAKE }, b.launch + D1);
      tl.call(() => {
        b.last.copy(b.start);
        b.acc = 0;
        b.wake = true;
        b.stopTrail = fx.trail(b.pivot, { color: PHOSPHOR, width: 0.02, length: 12, intensity: 2.2 });
      }, [], b.launch);
      tl.call(() => b.stopTrail?.(0.22), [], b.launch + D1 + 0.05);
    });
    setWorld(0.3, T_FREEZE - 0.18, 0.15);

    // the stop
    setWorld(FROZEN_SCALE, T_FREEZE);
    tl.call(() => {
      for (const v of voices) v?.stop(0.03);
      voices.length = 0;
      fx.sfx(character.vfx.sfxKey || 'mythic_timestop', { volume: 1, pitchJitter: 0 });
      fx.sfx('mythic_glass', { volume: 0.18, rate: 0.5 });
      rig.parallax = 0.1;
      for (const b of bullets) {
        b.wake = false;
        // the air round every round holds its breath
        spawnRing(b.stop, b.qRing, 0.5, 0.42, 1.3);
        _p.set(0, 0, 1).applyQuaternion(b.qRing); // flight direction
        _p.multiplyScalar(-0.1).add(b.stop);
        spawnRing(_p, b.qRing, 0.62, 0.5, 0.8);
      }
      fx.shock(core, { strength: 0.022, duration: 0.55, radius: 0.75 });
      fx.shockwave(core, { color: codeHot, radius: 2.4, duration: 0.5, facing: 'camera', intensity: 2.6, thickness: 0.04 });
      vfx.rm.post.flashColor.value.set(codeHot);
      fx.post('flash', 0.05, 0.001, 'none');
      fx.post('saturation', 0.62, 0.2);
      fx.post('exposure', 0.95, 0.2);
      fx.post('chroma', 0.0022, 0.25);
      fx.fov(-2.5);
      fx.light([core.x, core.y + 0.2, core.z + 0.9], { color: codeHot, intensity: 7, attack: 0.08, duration: 1.0, distance: 5 });
      fx.pedestalGlow(codeHot, 3, 0.1);
      // code dust that hangs in the stopped air
      fx.burst({
        count: 70,
        at: core,
        spread: [1.5, 1.25, 0.8],
        velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.25, 0.7] },
        life: [0.45, 0.85],
        size: [0.01, 0.024],
        color: [code, codeHot, PHOSPHOR],
        drag: 0.6,
        shape: 'square',
        intensity: 2.2,
      });
    }, [], T_FREEZE);
    tl.call(() => setTint(0.008, 0.3), [], T_FREEZE + 0.06);
    tl.fromTo(pulseR, { value: 0.3 }, { value: 6.5, duration: 0.8, ease: 'power2.out', immediateRender: false }, T_FREEZE);
    tl.fromTo(pulseI, { value: 1.3 }, { value: 0, duration: 0.8, ease: 'power1.in', immediateRender: false }, T_FREEZE);
    tl.to(faceI, { value: 2.1, duration: 0.05, ease: 'power2.out' }, T_FREEZE);
    tl.to(faceI, { value: 1, duration: 0.45, ease: 'power2.inOut' }, T_FREEZE + 0.06);
    tl.to(strutH.intensity, { value: 5, duration: 0.05 }, T_FREEZE);
    tl.to(strutH.intensity, { value: 2.6, duration: 0.45, ease: 'power2.inOut' }, T_FREEZE + 0.06);
    tl.to(gI, { value: 3.4, duration: 0.05 }, T_FREEZE);
    tl.to(gI, { value: 2.3, duration: 0.5, ease: 'power2.inOut' }, T_FREEZE + 0.06);
    tl.to(bulRim, { value: 1.4, duration: 0.08 }, T_FREEZE);
    tl.to(bulRim, { value: 0.8, duration: 0.4 }, T_FREEZE + 0.1);
    // the palm: the silhouette leans into the stop
    tl.to(silRoot.position, { z: rest.position.z + 0.06, duration: 0.06, ease: 'power2.out' }, T_FREEZE - 0.02);
    tl.to(silRoot.position, { z: rest.position.z, duration: 0.4, ease: 'power2.inOut' }, T_FREEZE + 0.06);

    // the cut-in: the sunglasses, the code sliding down both lenses — «NO.»
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.31,
      height: 0.27,
      slant: -4,
      window: 0.3,
      look: 'duotone',
      colorA: '#03130A',
      colorB: '#B8FFCB',
      label: 'NO.',
      labelFont: 'mono',
      labelColor: '#E9FFF0',
      sublabel: 'bullet time · il proiettile non esiste',
      // gone by the S6 cut, so the band never hides the macro's subject
      in: 0.1,
      hold: 0.26,
      out: 0.1,
      seed: 7,
    });
    {
      // the rain reflected in each lens (inside the art layer, so it follows its zoom)
      const lw = band.geom.imgW * LENS_SIZE[0];
      const lh = band.geom.imgH * LENS_SIZE[1];
      const glare: HTMLDivElement[] = [];
      for (const [lx, ly] of [LENS_L, LENS_R]) {
        const p = band.toWindow(lx, ly);
        glare.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - lw / 2}px`,
              top: `${p.y - lh / 2}px`,
              width: `${lw}px`,
              height: `${lh}px`,
              borderRadius: '42% 42% 48% 48%',
              backgroundImage:
                'repeating-linear-gradient(90deg, rgba(140,255,170,0) 0px, rgba(140,255,170,0) 3px, rgba(150,255,180,0.95) 3px, rgba(150,255,180,0.95) 4px, rgba(140,255,170,0) 4px, rgba(140,255,170,0) 7px), linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(230,255,236,0.9) 38%, rgba(0,0,0,0) 40%, rgba(0,0,0,0) 62%, rgba(200,255,214,0.7) 64%, rgba(0,0,0,0) 66%)',
              backgroundSize: '100% 100%, 100% 260%',
              mixBlendMode: 'screen',
              opacity: '0',
              filter: 'blur(0.4px)',
            },
            band.art,
          ),
        );
      }
      tl.fromTo(glare, { opacity: 0 }, { opacity: 0.85, duration: 0.08, immediateRender: false }, T_CUTIN + 0.08);
      tl.fromTo(
        glare,
        { backgroundPosition: '0px 0%, 0px 0%' },
        { backgroundPosition: '0px 0%, 0px 100%', duration: 0.38, ease: 'none', immediateRender: false },
        T_CUTIN + 0.08,
      );
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 }), [], T_CUTIN);

    // S6 — THE HELD INSTANT: macro on the nearest round, Neo turns it to look at it
    c.shot(T_S6, MACRO_A, { to: MACRO_B, hold: T_DROP - T_S6, roll: 0.03, rollTo: 0, ease: 'sine.inOut' });
    tl.call(() => {
      rig.breathing = 0;
      fx.post('exposure', 1.0, 0.2);
    }, [], T_S6);
    tl.to(hero.spin.rotation, { y: -0.62, duration: 0.42, ease: 'sine.inOut' }, T_S6 + 0.02);
    tl.to(hero.spin.rotation, { z: 0.12, duration: 0.42, ease: 'sine.inOut' }, T_S6 + 0.02);
    tl.call(() => {
      glint.position.copy(hero.pivot.position).add(_p.set(0.02, 0.05, 0.03));
      fx.sfx('rarity_rare', { volume: 0.32, rate: 1.8 });
    }, [], T_GLINT);
    tl.set(glintI, { value: 3.2 }, T_GLINT);
    tl.fromTo(glint.scale, { x: 0.0001, y: 0.0001, z: 1 }, { x: 0.14, y: 0.14, z: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_GLINT);
    tl.to(glint.rotation, { z: 0.6, duration: 0.3, ease: 'power1.out' }, T_GLINT);
    tl.to(glint.scale, { x: 0.0001, y: 0.0001, duration: 0.2, ease: 'power2.in' }, T_GLINT + 0.09);
    tl.to(glintI, { value: 0, duration: 0.06 }, T_GLINT + 0.24);

    // time snaps back: the rounds drop (the camera tilts down with them)
    setWorld(1, T_DROP, 0.1);
    tl.call(() => {
      slowed = false;
    }, [], T_DROP + 0.12);
    c.move(T_DROP + 0.02, DROP_POSE, 0.4, 'power2.inOut');
    tl.call(() => {
      stilled = false;
      rig.breathing = 0.35;
      rig.parallax = 0.15;
      fx.sfx('card_whoosh', { volume: 0.45, rate: 1.25 });
      fx.post('saturation', 0.78, 0.25);
      fx.post('chroma', 0.0015, 0.25);
    }, [], T_DROP);
    tl.to(bulRim, { value: 0.45, duration: 0.3 }, T_DROP);
    tl.to(tintK, { value: 0.6, duration: 0.3 }, T_DROP);

    const clink = (b: Stopped, first: boolean, idx: number): void => {
      _p.copy(b.land);
      if (first) {
        if (idx % 2 === 0) fx.sfx('mythic_coin', { volume: 0.2, rate: 1.6 + (idx % 3) * 0.15, pan: b.pan });
        else fx.sfx('stat_tick', { volume: 0.7, rate: 1.9 + (idx % 4) * 0.08, pan: b.pan });
        fx.burst({
          count: 5,
          at: _p,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.8, 1.8] },
          life: [0.15, 0.3],
          size: [0.012, 0.022],
          color: [BRASS, '#FFF1C8', codeHot],
          gravity: 6,
          drag: 1.5,
          shape: 'spark',
          stretch: 0.03,
          intensity: 2,
        });
        fx.burst({ count: 1, at: _p, life: 0.3, size: 0.07, endScale: 2.6, color: code, shape: 'ring', intensity: 1.6 });
      } else {
        fx.sfx('stat_tick', { volume: 0.32, rate: 2.3, pan: b.pan });
      }
    };
    bullets.forEach((b, i) => {
      tl.to(b.tumble, { k: 1, duration: b.fall * 0.42, ease: 'power1.in' }, b.drop);
      tl.to(b.pivot.position, { x: b.land.x, z: b.land.z, duration: b.fall * 0.5, ease: 'power1.out' }, b.drop);
      tl.to(b.pivot.position, { y: b.land.y, duration: b.fall, ease: 'bounce.out' }, b.drop);
      tl.call(() => clink(b, true, i), [], b.drop + b.impact);
      if (i % 3 !== 2) tl.call(() => clink(b, false, i), [], b.drop + b.fall * 0.727);
    });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S7 — VEDO IL CODICE: low hero angle, the code resolves into the slab, rising to the mythic pose
    c.shot(T_S7, SHOT.hero({ yaw: -7, pitch: -9, dist: 3.9, fov: 46 }), {
      to: SHOT.hero({ yaw: -3, pitch: -6, dist: 3.5, fov: 45 }),
      hold: T_HERO - T_S7 + 0.12,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO + 0.02, 'power2.inOut');
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.5, rate: 0.8 });
      fx.post('saturation', 1.0, 0.5);
      fx.post('chroma', 0, 0.4);
      fx.edgeGlow(code, 0.08, 0.5);
      fx.post('flash', 0, 0.45);
      fx.key({ color: mixHex('#FFE9CF', code, 0.25), intensity: 1.05, angle: 0.28, duration: 0.45 });
      fx.pedestalGlow(code, 2.4, 0.3);
    }, [], T_RES);
    c.lightsUp(T_RES, { ambience: 0.38, exposure: 0.98, key: 1.05, duration: 0.5 });
    tl.to(tintK, { value: 0, duration: 0.5, ease: 'power1.inOut' }, T_RES);
    reveal(ctx, tl, T_RES);
    tl.set(slab.dim, { value: 1 }, T_RES);
    tl.call(() => {
      dimmed = true;
    }, [], T_RES);
    tl.to(slab.dim, { value: 0, duration: 0.36, ease: 'power1.in' }, T_RES + 0.02);
    tl.call(() => {
      dimmed = false;
    }, [], T_RES + 0.4);
    tl.to(wipe, { value: 1.06, duration: 0.3, ease: 'power1.inOut' }, T_RES);
    tl.to(strutH.intensity, { value: 3.6, duration: 0.06 }, T_RES + 0.2);
    tl.to(strutH.opacity, { value: 0, duration: 0.12, ease: 'power1.in' }, T_RES + 0.24);
    tl.to(silBody.scale, { x: 1.035, y: 1.035, z: 1.035, duration: 0.14, ease: 'power2.out' }, T_RES + 0.26);
    tl.set(silRoot, { visible: false }, T_RES + 0.42);
    tl.to(drain, { value: 1.15, duration: 0.5, ease: 'power2.in' }, T_RES);
    tl.to(gOut, { value: 1, duration: 0.62, ease: 'power1.in' }, T_RES);
    tl.set(giant, { visible: false }, T_RES + 0.64);
    tl.call(() => {
      slab.sweep(0.6, 1.8);
      slab.pulse(1.5, 0.5);
      fx.sfx('synergy_link', { volume: 0.45, rate: 1.15 });
      fx.burst({
        count: 40,
        at: core,
        spread: [0.5, 0.8, 0.06],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 1.0] },
        life: [0.35, 0.6],
        size: [0.012, 0.026],
        color: [code, codeHot, PHOSPHOR],
        drag: 1.4,
        gravity: -0.3,
        shape: 'square',
        intensity: 2.6,
      });
    }, [], T_RES + 0.26);

    // the anamorphic streak along the plaque's top edge (shorter tail than the kit's, so it is gone by the settle)
    c.heroFrame(T_HERO, { color: GOLD, flare: false });
    c.flare(T_HERO, [core.x, core.y + 0.86, core.z + 0.12], { color: mixHex('#FFE2B0', PHOSPHOR, 0.4), width: 8, height: 0.6, in: 0.05, out: 0.6, peak: 0.85 });

    // the code ripple sweeps the table; the spent rounds de-rez
    tl.call(() => {
      ripI.value = 2.4;
      fx.fromTo(ripProg, { value: 0 }, { value: 1, duration: RIP_DUR, ease: 'power1.out' });
      fx.tween(ripI, { value: 0, duration: 0.3, delay: RIP_DUR - 0.3, ease: 'power1.in' });
      fx.shockwave(discTop, { color: codeHot, radius: 1.3, duration: 0.35, facing: 'y', intensity: 2.6, thickness: 0.06 });
      fx.sfx('ui_hover', { volume: 0.45, rate: 1.7 });
      fx.sfx('ui_hover', { volume: 0.35, rate: 1.95, delay: 0.06 });
      for (const s of tableSlabs) {
        const sp = s.group.position;
        const d = Math.hypot(sp.x - PEDESTAL.x, sp.z - PEDESTAL.z);
        if (d >= RIP_R * 0.98) continue;
        const delay = ripArrival(d);
        fx.jolt(s.group, { height: 0.06, tilt: 0.04, duration: 0.4, delay });
        fx.burst({
          count: 8,
          at: [sp.x, 0.14, sp.z],
          spread: [0.4, 0.02, 0.6],
          velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.4, 1.2] },
          life: [0.4, 0.7],
          size: [0.014, 0.03],
          color: [code, codeHot],
          gravity: -0.4,
          drag: 1.2,
          shape: 'square',
          intensity: 2.2,
          delay,
        });
      }
    }, [], T_RIPPLE);
    bullets.forEach((b, i) => {
      const t = T_RIPPLE + 0.02 + (i % 5) * 0.018;
      tl.call(() => {
        _p.copy(b.pivot.position);
        fx.burst({
          count: 14,
          at: _p,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [0.3, 1.1] },
          life: [0.35, 0.6],
          size: [0.012, 0.026],
          color: [code, codeHot, PHOSPHOR],
          gravity: -0.6,
          drag: 1.5,
          shape: 'square',
          intensity: 2.6,
        });
      }, [], t);
      tl.to(b.pivot.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.12, ease: 'power2.in' }, t);
    });

    // «fatti sotto»: two beckoning nods, then settle
    const body = slab.body;
    tl.to(body.rotation, { x: 0.07, duration: 0.06, ease: 'power2.out' }, T_NOD);
    tl.to(body.rotation, { x: 0, duration: 0.08, ease: 'power2.in' }, T_NOD + 0.06);
    tl.to(body.rotation, { x: 0.045, duration: 0.05, ease: 'power2.out' }, T_NOD + 0.17);
    tl.to(body.rotation, { x: 0, duration: 0.1, ease: 'power2.out' }, T_NOD + 0.22);
    tl.call(() => fx.sfx('ui_click', { volume: 0.3, rate: 0.9 }), [], T_NOD);
    tl.call(() => fx.sfx('card_place', { volume: 0.36 }), [], T_SETTLE - 0.06);
    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.04 }, T_END - 0.04);
  },
};

export default bulletTime;
