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

/**
 * IL PROIETTILE NON ESISTE // BULLET TIME — Neo (The Matrix). ~2.62 s (+0.45 s director prelude).
 *
 * 0.00  JACK IN. The vault is re-graded Matrix green (a multiply tint around the lens, desaturated, a phosphor
 *       lift) and walls of DIGITAL RAIN pour down from the top of an arc of glass planes behind the pedestal:
 *       mirrored half-width katakana, digits and symbols falling in columns, white-hot heads, green trails.
 * 0.10  On the pedestal Neo exists only as code: a green wireframe of the slab draws itself strut by strut while
 *       its face rains in column by column — the portrait rendered in glyphs («non vedo più il codice…»).
 * 0.50  GUNFIRE. Muzzle flicker from off-screen, a volley of ten brass rounds tears in from every side (one
 *       past the lens), each one shedding a cone of air ripples. Time bends: the world, the rain and the
 *       particles slow down, the bullets brake into a crawl, the camera starts the bullet-time orbit.
 * 1.00  «No.» Everything stops dead. Timestop SFX, a refraction ring and a pulse running through the frozen
 *       walls of code. Ten rounds hang in a loose ring around the silhouette, each in its frozen wake of
 *       ripples; the lens keeps orbiting through the stopped instant. Neo turns the nearest round in mid-air
 *       to look at it (1.30: a glint).
 * 1.58  Time snaps back: the ripples release, the camera swings back and the bullets drop — tumbling flat,
 *       clinking and bouncing on the pedestal disc and its steel ring.
 * 1.80  RESOLVE. A phosphor scanline wipes the code face top to bottom and the real slab is underneath; the
 *       wireframe dissolves, the rain drains away into the table, colour floods back in.
 * 2.02  A code ripple sweeps the whole table: a ring of glyphs racing over the basalt, every slab it passes
 *       hops, each spent round de-rezzes into green bits.
 * 2.14  «Fatti sotto.» Two quick beckoning nods, then the slab settles under clean light (portrait readable
 *       from ~2.3).
 */

type NF = THREE.Node<'float'>;
type V3 = readonly [number, number, number];

const GREEN_REF = '#22F06A';
const PHOSPHOR = '#D9FFE3';
const CODE_BG = '#010805';
/** Multiply grade of the jacked-in world. */
const TINT = '#A8E6B4';
const BRASS = '#C9A24E';
const COPPER = '#B5683C';
const MUZZLE = '#FFE7B0';

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
const T_SIL = 0.1;
const T_FILL = 0.16;
const T_FIRE = 0.5;
const T_SLOW = 0.62;
const T_FREEZE = 1.0;
const T_GLINT = 1.3;
const T_DROP = 1.58;
const T_RES = 1.8;
const T_RIPPLE = 2.02;
const T_NOD = 2.14;
const T_SETTLE = 2.42;
const T_END = 2.62;
/** Particle / rain clock speed while time is stopped (not 0: the world still crawls, imperceptibly). */
const FROZEN_SCALE = 0.015;

/* ── camera ── */
/** Low and wide: the arc of rain behind the pedestal. */
const BT_WIDE: CameraPose = { position: [0, 1.42, 5.15], target: [0, 1.5, -0.8], fov: 46 };
const BT_FIRE: CameraPose = { position: [0, 1.5, 4.7], target: [0, 1.48, -0.6], fov: 43 };
/** Crane up a touch while the orbit carries the lens round the frozen instant. */
const BT_HOLD: CameraPose = { position: [0, 1.85, 4.3], target: [0, 1.45, -0.55], fov: 40 };
/** Look down at the falling rounds. */
const BT_DROP: CameraPose = { position: [0, 2.25, 4.75], target: [0, 1.05, -0.55], fov: 42 };
/** Above the slab, so the glass mirrors the dark floor and the portrait reads clean. */
const PRESENT: CameraPose = { position: [0, 2.62, 4.75], target: [0, 1.46, -0.55], fov: 40 };

/* ── digital rain (instanced vertical planes on an arc round the pedestal) ── */
const N_RAIN = 18;
const RAIN_ARC = 1.95;
const RAIN_W = 0.74;
const RAIN_H = 3.5;
const RAIN_COLS = 6;
const RAIN_ROWS = 25;
const RAIN_BASE_Y = 0.03;

/* ── bullets ── */
const BUL_SCALE = 1.5;
const BUL_R = 0.025;
/** Hidden under the floor until fired (still rendered, so their programs compile in the prelude). */
const PARK_Y = -6;
/** Seconds of the fast leg (start → braking point). */
const D1 = 0.13;
/** Distance before the stop point where the round starts to crawl. */
const SLOW_LEN = 1.15;
const MAX_RINGS = 400;
/** Freeze point (offset from the slab centre) and where each round comes from. */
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

/* ── table code ripple ── */
const RIP_R = 9.5;
const RIP_DUR = 0.8;
/** Seconds for the (power1.out) ripple of radius RIP_R to reach distance d. */
const ripArrival = (d: number): number => RIP_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / RIP_R)));

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** A crisp stop: brakes, but still moving at 40 % of its mean speed when «No.» freezes it. */
const BRAKE = (p: number): number => p * (2 - p) * 0.6 + p * 0.4;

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
  let s = (seed * 7919 + 1047) % 233280;
  const rnd = (): number => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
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

interface Bullet {
  pivot: THREE.Group;
  /** Yaw for the examined round. */
  spin: THREE.Group;
  aim: THREE.Group;
  start: THREE.Vector3;
  mid: THREE.Vector3;
  stop: THREE.Vector3;
  land: THREE.Vector3;
  qFly: THREE.Quaternion;
  qLand: THREE.Quaternion;
  qRing: THREE.Quaternion;
  last: THREE.Vector3;
  acc: number;
  wake: boolean;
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

/* ── the cinematic ──────────────────────────────────────────────────────────────────────── */

const bulletTime: CinematicDef = {
  id: 'bullet-time',
  title: 'IL PROIETTILE NON ESISTE',
  subtitle: 'Neo — «No.» E il piombo resta sospeso nel codice.',
  owner: 'neo',
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const rig = vfx.sm.rig;
    const code = mixHex(GREEN_REF, colors.primary, 0.3);
    const codeHot = mixHex(code, '#FFFFFF', 0.45);
    const core = rest.position.clone();
    const discTop = pedestalTop.clone().setY(pedestalTop.y + 0.02);
    const atlas = makeAtlasTexture(fx);
    const voices: (Voice | null)[] = [];

    /* the world's own clock: slows with vfx.timeScale, so rain, ripples and code glyphs freeze with time */
    const clock = uniform(0);
    let clockS = 0;

    /* everything this sequence bends is put back, even if it is skipped mid-freeze */
    let slowed = false;
    let orbiting = false;
    let stilled = false;
    let dimmed = false;
    const orbit0 = rig.orbitSpeed;
    fx.onDispose(() => {
      if (slowed) vfx.timeScale = 1;
      if (orbiting) {
        gsap.killTweensOf(rig, 'orbitSpeed');
        rig.orbitSpeed = orbit0;
      }
      if (stilled) {
        rig.breathing = 1;
        rig.parallax = 1;
      }
      if (dimmed) {
        gsap.killTweensOf(slab.dim);
        slab.dim.value = 0;
      }
      slowed = orbiting = stilled = dimmed = false;
    });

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

    /* ── digital rain ── */
    const rainArr = new Float32Array(N_RAIN * 4);
    const rainAttr = new THREE.InstancedBufferAttribute(rainArr, 4);
    const rainOp = uniform(0);
    const rainI = uniform(2.1);
    const pour = uniform(0);
    const drain = uniform(-0.1);
    const pulseC = uniform(core.clone());
    const pulseR = uniform(0);
    const pulseI = uniform(0);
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
      // the «No.» pulse running through the frozen code walls (world space, from the slab)
      const wd = length(positionWorld.sub(pulseC));
      const pulse = smoothstep(0.45, 0, abs(wd.sub(pulseR))).mul(pulseI);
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
      for (let i = 0; i < N_RAIN; i++) {
        const a = -RAIN_ARC + (2 * RAIN_ARC * i) / (N_RAIN - 1) + (Math.random() - 0.5) * 0.05;
        const r = (i % 2 === 0 ? 2.5 : 3.25) + Math.random() * 0.2;
        dummy.position.set(PEDESTAL.x + Math.sin(a) * r, RAIN_BASE_Y + RAIN_H / 2, PEDESTAL.z - Math.cos(a) * r);
        dummy.rotation.set(0, -a, 0); // facing the pedestal
        dummy.updateMatrix();
        rain.setMatrixAt(i, dummy.matrix);
        const fade = (Math.abs(a) > 1.45 ? 0.6 : 1) * (0.8 + Math.random() * 0.2);
        rainArr[i * 4] = i * 1.618 + Math.random() * 10;
        rainArr[i * 4 + 1] = fade;
        rainArr[i * 4 + 2] = 0.8 + Math.random() * 0.45;
      }
      rain.instanceMatrix.needsUpdate = true;
      rainAttr.needsUpdate = true;
    }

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

    /* ── Neo as code: glyph-portrait face + wireframe struts, at the rest pose ── */
    const sil = fx.add(new THREE.Group());
    sil.position.copy(rest.position);
    sil.rotation.copy(rest.rotation);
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
    sil.add(face);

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
        sil.add(mesh);
        struts.push({ mesh, axis, len });
      };
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add('y', hh * 2, sx * hw, 0, sz * hd);
      for (const sy of [-1, 1]) for (const sz of [-1, 1]) add('x', hw * 2, 0, sy * hh, sz * hd);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) add('z', hd * 2, sx * hw, sy * hh, 0);
    }

    /* ── bullets ── */
    const bulRim = uniform(0.45);
    const rimCol = uniform(new THREE.Color(codeHot));
    const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
    const brassMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: BRASS, metalness: 1, roughness: 0.26 }));
    brassMat.emissiveNode = rimCol.mul(fres.mul(bulRim));
    const copperMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: COPPER, metalness: 1, roughness: 0.3 }));
    copperMat.emissiveNode = rimCol.mul(fres.mul(bulRim));
    const bgeo = bulletGeometries();
    const bullets: Bullet[] = SHOTS.map((shot, i) => {
      const out = new THREE.Vector3(shot.from[0], shot.from[1], shot.from[2]).normalize();
      const stop = new THREE.Vector3(core.x + shot.at[0], core.y + shot.at[1], core.z + shot.at[2]);
      const start = stop.clone().addScaledVector(out, i === HERO ? 7 : 6.2);
      const mid = stop.clone().addScaledVector(out, SLOW_LEN);
      const dir = out.clone().negate();
      const qFly = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
      const qRing = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, dir);
      const heading = new THREE.Vector3(dir.x, 0, dir.z);
      if (heading.lengthSq() < 0.04) heading.set(1, 0, 0);
      heading.normalize().applyAxisAngle(Y_AXIS, (Math.random() - 0.5) * 1.2);
      const qLand = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, heading);
      const lx = stop.x + out.x * 0.16 + (Math.random() - 0.5) * 0.1;
      const lz = stop.z + out.z * 0.16 + (Math.random() - 0.5) * 0.1;
      const land = new THREE.Vector3(lx, surfaceY(lx, lz) + BUL_R * BUL_SCALE, lz);
      const impact = 0.14 + 0.055 * Math.max(0, stop.y - land.y);

      const pivot = fx.add(new THREE.Group());
      pivot.position.set(start.x, PARK_Y, start.z);
      pivot.scale.setScalar(BUL_SCALE);
      const spin = new THREE.Group();
      const aim = new THREE.Group();
      aim.quaternion.copy(qFly);
      pivot.add(spin);
      spin.add(aim);
      const caseMesh = new THREE.Mesh(bgeo.caseGeo, brassMat);
      const tipMesh = new THREE.Mesh(bgeo.tipGeo, copperMat);
      caseMesh.frustumCulled = tipMesh.frustumCulled = false;
      aim.add(caseMesh, tipMesh);
      const k = ORDER.indexOf(i as (typeof ORDER)[number]);
      return {
        pivot,
        spin,
        aim,
        start,
        mid,
        stop,
        land,
        qFly,
        qLand,
        qRing,
        last: start.clone(),
        acc: 0,
        wake: false,
        tumble: { k: 0 },
        stopTrail: null,
        launch: T_FIRE + Math.max(0, k) * 0.012,
        drop: T_DROP + Math.random() * 0.07,
        fall: impact / 0.3636, // bounce.out lands its first contact at 36.4 % of the tween
        impact,
        pan: THREE.MathUtils.clamp(stop.x / 2, -0.8, 0.8),
      };
    });
    const hero = bullets[HERO]!;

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

    /* ── per frame: world clock, lens-bound grade, wakes, tumbling rounds ── */
    fx.onUpdate((dt) => {
      clockS += dt;
      clock.value = clockS;
      tint.position.copy(fx.camera.position);
      glint.quaternion.copy(fx.camera.quaternion);
      for (const b of bullets) {
        if (b.wake) {
          const pos = b.pivot.position;
          const d = pos.distanceTo(b.last);
          if (d > 1e-5) {
            const fast = d > 0.12;
            const spacing = fast ? 0.24 : 0.13;
            let next = Math.max(0, spacing - b.acc);
            while (next <= d) {
              _p.lerpVectors(b.last, pos, next / d);
              spawnRing(_p, b.qRing, fast ? 0.24 : 0.36, fast ? 0.2 : 0.32, fast ? 0.55 : 1);
              next += spacing;
            }
            b.acc = d - (next - spacing);
            b.last.copy(pos);
          }
        }
        if (b.tumble.k > 0) b.aim.quaternion.slerpQuaternions(b.qFly, b.qLand, b.tumble.k);
      }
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

    /* ── 0.00 — JACK IN ─────────────────────────────────────────────────────────────── */
    tl.call(() => {
      voices.push(fx.sfx('vfx_glitch', { volume: 0.75 }));
      fx.ambience(0.08, 0.4);
      fx.key({ color: codeHot, intensity: 0.7, angle: 0.2, duration: 0.4 });
      fx.pedestalGlow(code, 2.2, 0.4);
      fx.post('saturation', 0.82, 0.45);
      fx.post('chroma', 0.0018, 0.3);
      fx.edgeGlow(code, 0.32, 0.4);
      setTint(0.012, 0.45);
      fx.haze(code, 0.9, 1.2);
      void fx.cameraTo(BT_WIDE, { duration: 0.55, ease: 'power2.inOut' });
    }, [], 0);
    tl.to(tintK, { value: 0.75, duration: 0.42, ease: 'power2.out' }, 0);
    tl.to(rainOp, { value: 1, duration: 0.2, ease: 'power1.out' }, 0);
    tl.fromTo(pour, { value: 0 }, { value: 1.12, duration: 0.42, ease: 'power1.in', immediateRender: false }, 0.02);

    /* ── 0.10 — the code silhouette assembles ── */
    tl.to(strutH.opacity, { value: 1, duration: 0.08 }, T_SIL);
    struts.forEach((st, i) => {
      const t = T_SIL + (i < 4 ? i * 0.03 : 0.1 + (i - 4) * 0.022);
      tl.to(st.mesh.scale, { [st.axis]: st.len, duration: 0.2, ease: 'power3.out' }, t);
    });
    tl.to(fill, { value: 1, duration: 0.34, ease: 'power1.inOut' }, T_FILL);
    [0.13, 0.21, 0.29, 0.37, 0.45].forEach((t, i) => {
      tl.call(() => fx.sfx('stat_tick', { volume: 0.55, rate: 1.4 + i * 0.12 }), [], t);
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

    /* ── 0.50 — GUNFIRE ──────────────────────────────────────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(BT_FIRE, { duration: 0.6, ease: 'power2.out' });
      fx.shake(0.12);
    }, [], T_FIRE);
    const flashes: { t: number; at: V3; key: string; rate: number; pan: number }[] = [
      { t: T_FIRE, at: [-4.2, 1.6, 1.4], key: 'vfx_impact', rate: 1.8, pan: -0.6 },
      { t: T_FIRE + 0.035, at: [4.4, 1.9, 1.0], key: 'vfx_impact', rate: 1.65, pan: 0.6 },
      { t: T_FIRE + 0.07, at: [-3.6, 1.2, -3.0], key: 'clash_hit', rate: 1.9, pan: -0.35 },
      { t: T_FIRE + 0.1, at: [1.6, 1.4, 5.6], key: 'vfx_impact', rate: 1.9, pan: 0.3 },
    ];
    for (const f of flashes) {
      tl.call(() => {
        fx.sfx(f.key, { volume: 0.45, rate: f.rate, pan: f.pan });
        fx.light(f.at, { color: MUZZLE, intensity: 14, duration: 0.09, distance: 7 });
      }, [], f.t);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.8, rate: 0.6 }), [], T_FIRE + 0.1);
    // the swell into the freeze — cut dead by «No.»
    tl.call(() => voices.push(fx.sfx('vfx_shadow', { volume: 0.55, rate: 0.72 })), [], T_SLOW + 0.04);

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
      tl.call(() => b.stopTrail?.(0.22), [], b.launch + D1 + 0.06);
    });

    // time bends: particles, rain and ripples slow down (the choreography itself keeps real time)
    tl.call(() => {
      slowed = true;
      orbiting = true;
      fx.post('saturation', 0.7, 0.35);
      fx.post('chroma', 0.004, 0.3);
      fx.fov(-2);
    }, [], T_SLOW);
    tl.to(vfx, { timeScale: 0.22, duration: 0.2, ease: 'power2.out' }, T_SLOW);
    tl.to(vfx, { timeScale: 0.1, duration: 0.18, ease: 'power1.inOut' }, T_SLOW + 0.2);
    // the bullet-time orbit (about the slab), then back again once time resumes
    tl.to(rig, { orbitSpeed: 1.05, duration: 0.3, ease: 'power1.in' }, T_SLOW);
    tl.to(rig, { orbitSpeed: 0, duration: 0.34, ease: 'power1.out' }, T_DROP - 0.36);
    tl.to(rig, { orbitSpeed: -1.9, duration: 0.24, ease: 'power1.in' }, T_DROP + 0.04);
    tl.to(rig, { orbitSpeed: 0, duration: 0.26, ease: 'power1.out' }, T_DROP + 0.28);
    tl.call(() => {
      orbiting = false;
    }, [], T_DROP + 0.55);
    tl.to(tintK, { value: 0.88, duration: 0.3, ease: 'power1.in' }, T_SLOW + 0.08);

    /* ── 1.00 — «No.» ─────────────────────────────────────────────────────────────────── */
    tl.set(vfx, { timeScale: FROZEN_SCALE }, T_FREEZE);
    tl.call(() => {
      for (const v of voices) v?.stop(0.03);
      voices.length = 0;
      fx.sfx(character.vfx.sfxKey || 'mythic_timestop', { volume: 1, pitchJitter: 0 });
      fx.sfx('mythic_glass', { volume: 0.18, rate: 0.5 });
      stilled = true;
      rig.breathing = 0;
      rig.parallax = 0.3;
      rig.dutch(-0.045, 0.5);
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
      void fx.cameraTo(BT_HOLD, { duration: 0.62, ease: 'sine.inOut' });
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
    tl.call(() => setTint(0.018, 0.35), [], T_FREEZE + 0.06);
    tl.fromTo(pulseR, { value: 0.3 }, { value: 5.2, duration: 0.75, ease: 'power2.out', immediateRender: false }, T_FREEZE);
    tl.fromTo(pulseI, { value: 1.3 }, { value: 0, duration: 0.75, ease: 'power1.in', immediateRender: false }, T_FREEZE);
    tl.to(faceI, { value: 2.1, duration: 0.05, ease: 'power2.out' }, T_FREEZE);
    tl.to(faceI, { value: 1, duration: 0.45, ease: 'power2.inOut' }, T_FREEZE + 0.06);
    tl.to(strutH.intensity, { value: 5, duration: 0.05 }, T_FREEZE);
    tl.to(strutH.intensity, { value: 2.6, duration: 0.45, ease: 'power2.inOut' }, T_FREEZE + 0.06);
    tl.to(bulRim, { value: 1.4, duration: 0.08 }, T_FREEZE);
    tl.to(bulRim, { value: 0.8, duration: 0.4 }, T_FREEZE + 0.1);
    // the «palm»: the silhouette leans into the stop
    tl.to(sil.position, { z: rest.position.z + 0.05, duration: 0.06, ease: 'power2.out' }, T_FREEZE);
    tl.to(sil.position, { z: rest.position.z, duration: 0.35, ease: 'power2.inOut' }, T_FREEZE + 0.06);

    /* ── the held instant: Neo turns the nearest round to look at it ── */
    tl.to(hero.spin.rotation, { y: 0.95, duration: 0.55, ease: 'sine.inOut' }, T_FREEZE + 0.03);
    tl.call(() => {
      glint.position.copy(hero.pivot.position);
      fx.sfx('rarity_rare', { volume: 0.32, rate: 1.8 });
    }, [], T_GLINT);
    tl.set(glintI, { value: 3.6 }, T_GLINT);
    tl.fromTo(glint.scale, { x: 0.0001, y: 0.0001, z: 1 }, { x: 0.3, y: 0.3, z: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_GLINT);
    tl.to(glint.rotation, { z: 0.6, duration: 0.34, ease: 'power1.out' }, T_GLINT);
    tl.to(glint.scale, { x: 0.0001, y: 0.0001, duration: 0.24, ease: 'power2.in' }, T_GLINT + 0.1);
    tl.to(glintI, { value: 0, duration: 0.08 }, T_GLINT + 0.26);

    /* ── 1.58 — time snaps back, the rounds drop ─────────────────────────────────────── */
    tl.to(vfx, { timeScale: 1, duration: 0.12, ease: 'power2.in' }, T_DROP);
    tl.call(() => {
      slowed = false;
    }, [], T_DROP + 0.12);
    tl.call(() => {
      stilled = false;
      rig.breathing = 1;
      rig.parallax = 1;
      rig.dutch(0, 0.35);
      fx.sfx('card_whoosh', { volume: 0.45, rate: 1.25 });
      fx.post('saturation', 0.78, 0.25);
      fx.post('exposure', 1, 0.25);
      fx.post('chroma', 0.0015, 0.25);
      void fx.cameraTo(BT_DROP, { duration: 0.38, ease: 'power2.out' });
    }, [], T_DROP);
    tl.to(bulRim, { value: 0.45, duration: 0.3 }, T_DROP);
    tl.to(tintK, { value: 0.7, duration: 0.3 }, T_DROP);

    const clink = (b: Bullet, first: boolean, idx: number): void => {
      _p.copy(b.land);
      if (first) {
        if (idx % 2 === 0) fx.sfx('mythic_coin', { volume: 0.22, rate: 1.6 + Math.random() * 0.4, pan: b.pan });
        else fx.sfx('stat_tick', { volume: 0.75, rate: 1.9 + Math.random() * 0.3, pan: b.pan });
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
        fx.sfx('stat_tick', { volume: 0.35, rate: 2.3, pan: b.pan });
      }
    };
    bullets.forEach((b, i) => {
      tl.to(b.tumble, { k: 1, duration: b.fall * 0.42, ease: 'power1.in' }, b.drop);
      tl.to(b.pivot.position, { x: b.land.x, z: b.land.z, duration: b.fall * 0.5, ease: 'power1.out' }, b.drop);
      tl.to(b.pivot.position, { y: b.land.y, duration: b.fall, ease: 'bounce.out' }, b.drop);
      tl.call(() => clink(b, true, i), [], b.drop + b.impact);
      if (i % 3 !== 2) tl.call(() => clink(b, false, i), [], b.drop + b.fall * 0.727);
    });

    /* ── 1.80 — RESOLVE: code → slab ─────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.55, rate: 0.8 });
      fx.post('saturation', 1.0, 0.5);
      fx.post('chroma', 0, 0.4);
      fx.edgeGlow(code, 0.08, 0.5);
      fx.post('flash', 0, 0.45);
      fx.ambience(0.4, 0.5);
      fx.key({ color: mixHex('#FFE9CF', code, 0.25), intensity: 1.05, angle: 0.28, duration: 0.5 });
      fx.pedestalGlow(code, 2.4, 0.3);
      void fx.cameraTo(PRESENT, { duration: 0.56, ease: 'power2.inOut' });
    }, [], T_RES);
    tl.to(tintK, { value: 0, duration: 0.5, ease: 'power1.inOut' }, T_RES);
    reveal(ctx, tl, T_RES);
    tl.set(slab.dim, { value: 1 }, T_RES);
    tl.call(() => {
      dimmed = true;
    }, [], T_RES);
    tl.to(slab.dim, { value: 0, duration: 0.38, ease: 'power1.in' }, T_RES + 0.02);
    tl.call(() => {
      dimmed = false;
    }, [], T_RES + 0.42);
    tl.to(wipe, { value: 1.06, duration: 0.34, ease: 'power1.inOut' }, T_RES);
    tl.to(strutH.intensity, { value: 5.5, duration: 0.06 }, T_RES + 0.26);
    tl.to(strutH.opacity, { value: 0, duration: 0.14, ease: 'power1.in' }, T_RES + 0.3);
    tl.to(sil.scale, { x: 1.035, y: 1.035, z: 1.035, duration: 0.14, ease: 'power2.out' }, T_RES + 0.3);
    tl.set(sil, { visible: false }, T_RES + 0.46);
    tl.to(drain, { value: 1.15, duration: 0.45, ease: 'power2.in' }, T_RES);
    tl.call(() => {
      slab.sweep(0.6, 1.8);
      slab.pulse(2.6, 0.6);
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
    }, [], T_RES + 0.3);

    /* ── 2.02 — the code ripple sweeps the table; spent rounds de-rez ───────────────── */
    tl.call(() => {
      ripI.value = 2.4;
      fx.fromTo(ripProg, { value: 0 }, { value: 1, duration: RIP_DUR, ease: 'power1.out' });
      fx.tween(ripI, { value: 0, duration: 0.3, delay: RIP_DUR - 0.3, ease: 'power1.in' });
      fx.shockwave(discTop, { color: codeHot, radius: 1.3, duration: 0.35, facing: 'y', intensity: 2.6, thickness: 0.06 });
      fx.sfx('ui_hover', { volume: 0.5, rate: 1.7 });
      fx.sfx('ui_hover', { volume: 0.4, rate: 1.95, delay: 0.06 });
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

    /* ── 2.14 — «Fatti sotto.» two beckoning nods, then settle ──────────────────────── */
    const body = slab.body;
    tl.to(body.rotation, { x: 0.07, duration: 0.06, ease: 'power2.out' }, T_NOD);
    tl.to(body.rotation, { x: 0, duration: 0.08, ease: 'power2.in' }, T_NOD + 0.06);
    tl.to(body.rotation, { x: 0.045, duration: 0.05, ease: 'power2.out' }, T_NOD + 0.15);
    tl.to(body.rotation, { x: 0, duration: 0.1, ease: 'power2.out' }, T_NOD + 0.2);
    tl.call(() => fx.sfx('card_place', { volume: 0.38 }), [], T_SETTLE - 0.06);
    settle(ctx, tl, T_SETTLE, 0.16);
    tl.to({}, { duration: 0.04 }, T_END - 0.04);
  },
};

export default bulletTime;
