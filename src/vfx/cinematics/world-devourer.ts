import * as THREE from 'three/webgpu';
import {
  abs,
  dot,
  float,
  floor,
  fract,
  hash,
  length,
  max,
  mix,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalView,
  normalWorld,
  positionLocal,
  positionViewDirection,
  positionWorld,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import { TABLE } from '../../engine/layout';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, mixHex } from '../choreo';
import { cutscene, SHOT, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  IL DIVORATORE DI MONDI — Galactus (Fantastic Four)                  ~6.1 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Grammar: SCALE. The vault is a toy on his dinner table — the camera never manages to fit him in the frame.
 *  No manga lettering, no focus lines: a cosmic god is staged with silence, eclipses, a herald and a meal.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.05  «IL CIELO IN FIAMME»  Worm's eye from the table edge, straight up: the ceiling of the vault
 *                is a SKY ON FIRE (the Watcher's burning shroud over the Earth — Fantastic Four #48, "The Coming
 *                of Galactus"); burning debris rains down. 0.40 a silver glint: THE SILVER SURFER carves across
 *                the burning sky on his board (chrome rider + board, silver wake) and dives into the dark at the
 *                back of the vault. 0.80 the fire PARTS from the middle like a curtain. SFX: vfx_flame, distant
 *                mythic_thunder, card_whoosh + a glint of mythic_star.
 *  S2 1.05–2.05  «L'ECLISSI»  Hard cut, wide and low across the whole table: the back of the vault is deep space
 *                (nebula, stars, a violet corona) and against it the colossal horned helmet RISES like a moon —
 *                purple plate, magenta horn-fins, the face in shadow, as wide as the table, horns leaving the
 *                frame. The table trembles. 1.45 THE EYES IGNITE (cyan-white slits, flare, the room flinches).
 *                Caption in the dark: «Io sono Galactus. E ho fame.» (I am Galactus! I hunger!).
 *
 *  II · MANIFESTAZIONE
 *  S3 2.05–2.75  «IL MONDO SERVITO»  Cut to P1's side across the table, the colossus looming top of frame: the
 *                Herald dives past the pedestal and where his wake passes A WORLD blooms over it (a fresh planet
 *                painted at every draw: continents, ice caps, clouds, atmosphere) — the Surfer serving his master
 *                his meal. CUT-IN on the portrait's own burning eyes (glows composited on the art): «POTERE
 *                COSMICO».
 *  S4 2.75–3.78  «IL BANCHETTO»  Low from P2's row looking up the siphon: Galactus' own SFX; six streams of life
 *                energy rise from the planet into the brow of the colossus, which leans in to feed. Oceans and
 *                forests fade to ash, the clouds die, the colour drains out of the whole frame, P2's slabs float
 *                up towards the dying world. SPEED RAMP (0.32) on the last, heaviest gulp.
 *  S5 3.78–4.28  «LA BUCCIA»  Hard cut close on the ashen husk: hit-stop, violet fissures race over it (crack),
 *                then it SHATTERS (4.0): 42 crust fragments spiral down into the pedestal like water down a
 *                drain; a short ramp holds the burst; the bare core blazes.
 *  S6 4.28–4.72  «IL POTERE COSMICO»  Crane, high over the table: the Power Cosmic floods out of the pedestal
 *                across the basalt (crawling filaments, cyan front), arcs crawl to the slabs, every slab leaps as
 *                the wave passes under it.
 *
 *  III · HERO FRAME
 *  S7 4.72–6.12  Low hero angle, the colossus' eyes still burning above: the core collapses and the slab is
 *                FORGED out of it, spinning to a stop. HERO FRAME + title at 5.12. Sated, Galactus closes his
 *                eyes and withdraws into the dark; space closes behind him; the camera rises to the mythic pose;
 *                lock-in pulse, settle 5.92 → 6.12.
 *
 *  Source nods: the Silver Surfer as Herald, finding worlds for his master · the Watcher's sky on fire before
 *  the Coming · the horned purple helmet and burning eyes · draining a living world into a husk · the Power
 *  Cosmic · «I am Galactus! I hunger!» · the tagline's "il tuo pianeta è stagionato bene".
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type P2 = readonly [number, number];

/* palette (the violet / blue pair is derived from the roster colours at run time) */
const CYAN = '#7FE9FF';
const ICE_WHITE = '#E9F6FF';
const SILVER = '#E4ECF7';
const LIFE = '#74F0C4';
const ATMO = '#5FB4FF';
const ASH = '#8C8392';
const ASH_DARK = '#3A3440';
const WARM = '#FFE9CF';
const FIRE_DEEP = '#4A0A05';
const FIRE = '#FF5A16';
const FIRE_HOT = '#FFD27A';
/* the helmet's own colours, picked on the portrait: violet plate, pink-magenta horn fins, a slate face */
const HELM_PLATE = '#4B2178';
const HELM_FIN = '#B24ACB';
const HELM_FACE = '#47414F';

/* camera */
const SKY_A: CameraPose = { position: [0.9, 0.95, 3.6], target: [-0.3, 7.6, -2.6], fov: 62 };
const SKY_B: CameraPose = { position: [0.75, 0.9, 3.45], target: [-0.6, 7.2, -4.0], fov: 60 };
const LOOM_A: CameraPose = { position: [0, 1.1, 7.6], target: [0, 3.9, -3.0], fov: 54 };
const LOOM_B: CameraPose = { position: [0, 1.2, 6.5], target: [0, 4.1, -3.0], fov: 52 };
const SERVE_A: CameraPose = { position: [-4.4, 1.35, 3.1], target: [0.1, 2.75, -2.1], fov: 46 };
const SERVE_B: CameraPose = { position: [-3.9, 1.3, 2.8], target: [0.1, 2.85, -2.1], fov: 45 };
const FEAST_A: CameraPose = { position: [2.7, 0.78, 3.05], target: [-0.35, 3.3, -3.4], fov: 52 };
const FEAST_B: CameraPose = { position: [2.25, 0.85, 2.55], target: [-0.3, 3.2, -3.4], fov: 50 };
const HUSK_A: CameraPose = { position: [0.35, 1.7, 2.75], target: [0, 1.5, -0.55], fov: 34 };
const HUSK_B: CameraPose = { position: [0.25, 1.62, 2.3], target: [0, 1.46, -0.55], fov: 33 };
const CRANE_A = SHOT.crane({ yaw: 12, pitch: 58, dist: 10.2, fov: 50, target: [0, 0.3, -0.3] });
const CRANE_B = SHOT.crane({ yaw: 4, pitch: 62, dist: 9.4, fov: 50, target: [0, 0.3, -0.3] });
const HERO_A = SHOT.hero({ yaw: 9, pitch: -11, dist: 4.0, fov: 46 });
const HERO_B = SHOT.hero({ yaw: 3, pitch: -7, dist: 3.6, fov: 45 });

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_SURF1 = 0.4;
const SURF1_DUR = 0.58;
const T_PART = 0.78;
const T_S2 = 1.05;
const T_EYES = 1.45;
const T_S3 = 2.05;
const T_SURF2 = 2.08;
const SURF2_DUR = 0.42;
const T_WORLD = 2.27;
const T_CUTIN = 2.42;
const T_FEAST = 2.78;
const T_GULP = 3.3;
const T_CRACK = 3.78;
const T_CRUMBLE = 3.99;
const T_S6 = 4.28;
const T_FLOOD = 4.31;
const T_HERO = 4.72;
const T_FORM = 4.72;
const FORM_DUR = 0.48;
const T_TITLE = 5.12;
const T_LEAVE = 5.22;
const T_LOCK = 5.62;
const T_SETTLE = 5.92;
const T_END = 6.14;

/* the colossus (helmet units → world: ×HELM_S) */
const HELM_S = 1.45;
const HELM_Y = 6.1;
const HELM_Z = -10.6;
const HELM_RISE = 5.2;
const HELM_LEAN = 0.05;

/* the world */
const WORLD_R = 0.6;
const WORLD_LIFT = 0.06;
const SHRINK = 0.84;
const TEX_W = 256;
const TEX_H = 128;

/* the crust fragments */
const N_CHUNK = 42;
const CHUNK_MAX = 0.5;
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);

/* the Power Cosmic flood: expansion law shared by the shader, the slab levitation and the motes */
const FLOOD_R = 10;
const FLOOD_DUR = 0.8;
const floodArrival = (d: number): number => FLOOD_DUR * (1 - Math.sqrt(Math.max(0, 1 - Math.min(0.98, d / FLOOD_R))));
const TOP_BACK_Z = TABLE.minZ + 0.12;
const TOP_FRONT_Z = TABLE.chamferZ;

const KEY_DIR = new THREE.Vector3(-0.55, 0.62, 0.56).normalize();

/* Galactus' eyes on public/assets/portraits/galactus.webp (640 × 768, fractions from top-left): the glowing
   pupils sit at (343, 187) and (388, 196); the brow between them at (365, 191). */
const IMG_EYE_L: P2 = [343 / 640, 187 / 768];
const IMG_EYE_R: P2 = [388 / 640, 196 / 768];
const EYES_FOCUS: P2 = [0.584, 0.262];
const EYES_ZOOM = 0.17;

/* ── the helmet, drawn in helmet units: eye line at y = 0, face plane at z ≈ 0.22 ──────────────
   Right halves of symmetric outlines run from the bottom centre (x = 0) up to the top centre.   */
const HELM_R: readonly P2[] = [
  [0, -7.0],
  [2.6, -6.4],
  [3.9, -4.6],
  [4.4, -2.0],
  [4.45, -0.4],
  [4.75, 0.9],
  [5.1, 1.6],
  [5.35, 4.5],
  [5.75, 8.5],
  [6.2, 12.0],
  [5.9, 12.9],
  [5.25, 13.0],
  [4.85, 12.2],
  [4.5, 8.4],
  [4.15, 4.6],
  [3.7, 3.9],
  [2.9, 4.9],
  [1.7, 5.6],
  [0.8, 5.5],
  [0.35, 6.6],
  [0, 7.2],
];
/** The brow plate: a heavy chevron whose nose guard drops between the eyes (symmetric, bottom → top). */
const BROW_R: readonly P2[] = [
  [0, -0.95],
  [0.42, -0.05],
  [1.15, 0.55],
  [2.4, 0.78],
  [3.55, 0.55],
  [4.15, 0.7],
  [4.2, 1.45],
  [3.1, 1.95],
  [1.7, 2.15],
  [0.75, 1.8],
  [0, 2.65],
];
const CHEEK_R: readonly P2[] = [
  [3.15, -0.35],
  [3.8, -0.2],
  [4.1, -2.2],
  [3.6, -4.7],
  [2.6, -6.0],
  [2.15, -5.65],
  [2.95, -4.45],
  [3.4, -2.2],
];
/** A raised spine up the middle of each horn (catches the rim light). */
const FIN_R: readonly P2[] = [
  [4.72, 2.3],
  [4.98, 2.3],
  [5.3, 8.4],
  [5.65, 11.6],
  [5.4, 11.8],
  [5.05, 8.4],
];
const EYE_R: readonly P2[] = [
  [0.82, -0.02],
  [1.5, 0.27],
  [2.45, 0.4],
  [3.25, 0.28],
  [2.6, 0.0],
  [1.55, -0.13],
];
const EYE_C: P2 = [2.0, 0.13];

const v2 = ([x, y]: P2): THREE.Vector2 => new THREE.Vector2(x, y);
const mirrorX = (pts: readonly P2[]): P2[] => pts.map(([x, y]): P2 => [-x, y]).reverse();
const shapeOf = (pts: readonly P2[]): THREE.Shape => new THREE.Shape(pts.map(v2));
function symShape(right: readonly P2[]): THREE.Shape {
  return new THREE.Shape([...right.map(v2), ...right.slice(1, -1).reverse().map(([x, y]) => new THREE.Vector2(-x, y))]);
}
function extrude(shapes: THREE.Shape | THREE.Shape[], depth: number, bevel: number, z: number): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(shapes, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 2,
    curveSegments: 4,
    steps: 1,
  });
  g.translate(0, 0, z);
  return g;
}

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/* ── the world map: value-noise continents sampled on the sphere itself (seamless, no pole pinch) ── */
function valueNoise(seed: number): (x: number, y: number, z: number) => number {
  let s = seed | 0 || 0x2f6b9e1;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const perm = new Uint8Array(256);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    vals[i] = rand() * 2 - 1;
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = perm[i]!;
    perm[i] = perm[j]!;
    perm[j] = t;
  }
  const h = (x: number, y: number, z: number): number => vals[perm[(perm[(perm[x & 255]! + y) & 255]! + z) & 255]!]!;
  const ease = (t: number): number => t * t * (3 - 2 * t);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  return (x, y, z) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const u = ease(x - xi);
    const v = ease(y - yi);
    const w = ease(z - zi);
    const a = lerp(lerp(h(xi, yi, zi), h(xi + 1, yi, zi), u), lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v);
    const b = lerp(lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v);
    return lerp(a, b, w);
  };
}

type RGB = readonly [number, number, number];
const OCEAN_DEEP: RGB = [10, 34, 88];
const OCEAN: RGB = [22, 80, 152];
const SHALLOW: RGB = [44, 148, 188];
const SAND: RGB = [198, 186, 140];
const GRASS: RGB = [64, 136, 62];
const FOREST: RGB = [28, 88, 46];
const DRY: RGB = [168, 144, 88];
const ROCK: RGB = [116, 104, 94];
const SNOW: RGB = [236, 242, 248];
const SEA = 0.06;

/** Paints a fresh equirectangular world (a different one at every draw). Mapping = SphereGeometry's. */
function paintWorld(fx: FxScope): THREE.CanvasTexture {
  const noise = valueNoise((Math.random() * 0xffffffff) >>> 0);
  const fbm = (x: number, y: number, z: number, oct: number): number => {
    let amp = 0.5;
    let f = 1;
    let sum = 0;
    let norm = 0;
    for (let k = 0; k < oct; k++) {
      sum += amp * noise(x * f, y * f, z * f);
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  };
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(TEX_W, TEX_H);
  const px = img.data;
  let r = 0;
  let gr = 0;
  let b = 0;
  const set = (col: RGB): void => {
    r = col[0];
    gr = col[1];
    b = col[2];
  };
  const toward = (col: RGB, t: number): void => {
    const k = Math.min(1, Math.max(0, t));
    r += (col[0] - r) * k;
    gr += (col[1] - gr) * k;
    b += (col[2] - b) * k;
  };
  for (let j = 0; j < TEX_H; j++) {
    const theta = ((j + 0.5) / TEX_H) * Math.PI;
    const st = Math.sin(theta);
    const dy = Math.cos(theta);
    for (let i = 0; i < TEX_W; i++) {
      const phi = ((i + 0.5) / TEX_W) * Math.PI * 2;
      const dx = -Math.cos(phi) * st;
      const dz = Math.sin(phi) * st;
      const hgt = fbm(dx * 1.8 + 3.7, dy * 1.8 - 1.3, dz * 1.8 + 8.1, 5) * 1.6;
      if (hgt < SEA) {
        const depth = (SEA - hgt) / 0.35;
        set(SHALLOW);
        toward(OCEAN, depth * 3.2);
        toward(OCEAN_DEEP, (depth - 0.3) / 0.7);
      } else {
        const e = (hgt - SEA) / 0.4;
        const moist = noise(dx * 2.7 + 21, dy * 2.7 + 4, dz * 2.7 - 7) * 0.6 + 0.5 + (1 - Math.abs(dy)) * 0.12;
        set(DRY);
        toward(GRASS, (moist - 0.25) / 0.35);
        toward(FOREST, (moist - 0.62) / 0.3);
        if (e < 0.07) toward(SAND, 1 - e / 0.07);
        toward(ROCK, (e - 0.5) / 0.3);
        toward(SNOW, (e - 0.84) / 0.16);
      }
      const ice = 0.84 + noise(dx * 4.2, dy * 4.2, dz * 4.2) * 0.07;
      toward(SNOW, (Math.abs(dy) - ice) / 0.04);
      const o = (j * TEX_W + i) * 4;
      px[o] = r;
      px[o + 1] = gr;
      px[o + 2] = b;
      px[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/* ── the sky on fire: a burning shroud spread over the ceiling of the vault (seen from below), domain-warped
   flame tongues drifting, and a `part` uniform that tears it open from the middle with a white-hot edge ───── */
interface FireSky {
  mesh: THREE.Mesh;
  inten: FU;
  part: FU;
}

function makeFireSky(fx: FxScope): FireSky {
  const W = 36;
  const H = 26;
  const inten = uniform(0);
  const part = uniform(0);
  const T = fx.vfx.simTime;
  const cDeep: CU = uniform(new THREE.Color(FIRE_DEEP));
  const cFire: CU = uniform(new THREE.Color(FIRE));
  const cHot: CU = uniform(new THREE.Color(FIRE_HOT));
  const mat = additiveMat(fx);
  const p = uv().mul(vec2(W, H)).mul(0.13);
  const w = mx_noise_float(vec3(p.mul(0.9), T.mul(0.35)));
  const q = p.add(vec2(w.mul(1.6), T.mul(0.55)));
  const n1 = mx_noise_float(vec3(q, T.mul(0.3)));
  const n2 = mx_noise_float(vec3(q.mul(2.6).add(vec2(T.mul(0.9), w)), T.mul(0.6)));
  // ridged noise: thin, bright flame tongues over a smouldering bed
  const ridge = float(1).sub(abs(n1)).mul(0.68).add(float(1).sub(abs(n2)).mul(0.36));
  const tongues = smoothstep(0.68, 1.02, ridge);
  const bed = smoothstep(-0.5, 0.9, n1.add(n2.mul(0.5))).mul(0.45);
  const fire = tongues.add(bed).min(1.0);
  const core = tongues.mul(tongues).mul(tongues);
  const vign = smoothstep(1.0, 0.35, length(uv().sub(0.5).mul(vec2(1.9, 2.0))));
  // the shroud tears open along the middle (x = 0.5 of the plane, along the table's depth)
  const tear = abs(uv().x.sub(0.5)).add(mx_noise_float(vec3(uv().mul(vec2(3, 9)), 4.1)).mul(0.04));
  const open = part.mul(0.62);
  const kept = smoothstep(open, open.add(0.05), tear);
  const lip = smoothstep(0.045, 0.0, abs(tear.sub(open).sub(0.012))).mul(step(0.001, part));
  mat.colorNode = mix(cDeep, cFire, fire)
    .add(cHot.mul(core.mul(1.4)))
    .mul(kept)
    .add(cHot.mul(lip.mul(2.6)))
    .mul(inten);
  mat.opacityNode = vign.mul(fire.mul(0.85).add(0.15).mul(kept).add(lip)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  mesh.rotation.x = Math.PI / 2; // faces down, into the vault
  mesh.position.set(0, 10.2, -2.4);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, inten, part };
}

/* ── the Herald: a chrome rider on his board (one material, a handful of primitives), oriented along its
   flight path every frame without allocating ─────────────────────────────────────────────────────────── */
interface Surfer {
  group: THREE.Group;
  /** sets position + attitude from a path point and its tangent (bank in radians) */
  place(p: THREE.Vector3, tangent: THREE.Vector3, bank: number): void;
}

function makeSurfer(fx: FxScope): Surfer {
  const glowCol: CU = uniform(new THREE.Color('#BFE6FF'));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  // chrome: a mirrored horizon (dark ground / bright sky) in view space, plus a cold fresnel rim
  const env = normalView.y.mul(0.5).add(0.5);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const sky = smoothstep(0.42, 0.78, env);
  const horizon = smoothstep(0.06, 0.0, abs(env.sub(0.5))).mul(0.8);
  mat.colorNode = mix(vec3(0.07, 0.08, 0.11), vec3(0.96, 0.98, 1.0), sky)
    .add(vec3(1, 1, 1).mul(horizon))
    .add(glowCol.mul(fres.mul(1.6)));

  const group = fx.add(new THREE.Group());
  const body = new THREE.Group();
  group.add(body);
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rz = 0, rx = 0): void => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    m.frustumCulled = false;
    m.renderOrder = 6;
    body.add(m);
  };
  // the board: a long, pointed, thin lens along +x
  const board = new THREE.SphereGeometry(1, 22, 10);
  board.scale(0.62, 0.03, 0.18);
  add(board, 0, 0, 0);
  // the rider, standing across the board, leaning into the dive
  const leg = new THREE.CapsuleGeometry(0.036, 0.24, 3, 8);
  add(leg, -0.1, 0.17, 0.02, -0.38);
  add(leg, 0.1, 0.17, -0.02, 0.38);
  add(new THREE.CapsuleGeometry(0.056, 0.22, 3, 10), 0.03, 0.47, 0, -0.32);
  add(new THREE.SphereGeometry(0.056, 12, 10), 0.11, 0.68, 0);
  const arm = new THREE.CapsuleGeometry(0.024, 0.28, 3, 6);
  add(arm, 0.24, 0.5, 0.04, -1.05);
  add(arm, -0.17, 0.48, -0.04, 1.2);
  group.visible = false;

  const bx = new THREE.Vector3();
  const by = new THREE.Vector3();
  const bz = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const basis = new THREE.Matrix4();
  return {
    group,
    place(p, tangent, bank) {
      group.position.copy(p);
      bx.copy(tangent).normalize();
      bz.crossVectors(bx, up);
      if (bz.lengthSq() < 1e-6) bz.set(0, 0, 1);
      bz.normalize();
      by.crossVectors(bz, bx).normalize();
      basis.makeBasis(bx, by, bz);
      group.quaternion.setFromRotationMatrix(basis);
      body.rotation.x = bank;
    },
  };
}

/* ── deep space behind the colossus: nebula, stars and a corona that silhouettes the helmet ──── */
interface Nebula {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeNebula(fx: FxScope, pal: { deep: string; violet: string; star: string }): Nebula {
  const W = 46;
  const H = 26;
  const inten = uniform(0);
  const T = fx.vfx.simTime;
  const cDeep: CU = uniform(new THREE.Color(pal.deep));
  const cViolet: CU = uniform(new THREE.Color(pal.violet));
  const cStar: CU = uniform(new THREE.Color(pal.star));
  const mat = additiveMat(fx, THREE.FrontSide);
  const p = uv().mul(vec2(W, H));
  const n1 = mx_noise_float(vec3(p.mul(0.085), T.mul(0.04)));
  const n2 = mx_noise_float(vec3(p.mul(0.2).add(vec2(3.1, 7.7)), T.mul(0.07)));
  const cloud = smoothstep(-0.25, 0.85, n1.mul(0.7).add(n2.mul(0.35)));
  const mask = smoothstep(1.0, 0.35, length(uv().sub(vec2(0.5, 0.42)).mul(vec2(2.0, 2.2))));
  const corona = smoothstep(0.62, 0.0, length(uv().sub(vec2(0.5, 0.55)).mul(vec2(1.7, 1.25))));
  const sp = p.mul(1.6);
  const cell = floor(sp);
  const h1 = hash(cell.x.add(cell.y.mul(157.0)));
  const h2 = hash(cell.x.mul(3.1).add(cell.y.mul(41.0)).add(9.0));
  const off = fract(sp).sub(vec2(h2.mul(0.6).add(0.2), h1.mul(0.6).add(0.2)));
  const star = step(0.955, h1)
    .mul(smoothstep(0.09, 0.0, length(off)))
    .mul(sin(T.mul(3.0).add(h2.mul(40.0))).mul(0.35).add(0.75));
  mat.colorNode = mix(cDeep, cViolet, smoothstep(-0.3, 0.5, n2))
    .mul(cloud.mul(0.5))
    .add(cViolet.mul(corona.mul(0.55)))
    .add(cStar.mul(star.mul(2.2)))
    .mul(inten);
  mat.opacityNode = mask.max(corona).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  mesh.position.set(0, 7, -13.6);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the colossus: extruded metal in Galactus' own colours (violet plate, magenta horn fins, the face in
   slate shadow), sculpted by a fixed key, lit from below by whatever burns over the pedestal and rimmed by the
   cosmos behind it; eye slits + halos glow on top ─────────────────────────────────────────────────────────── */
interface Helm {
  group: THREE.Group;
  eyes: THREE.Mesh;
  lit: FU;
  rim: FU;
  fade: FU;
  eyeI: FU;
  form: FU;
  under: CU;
}

function makeHelm(fx: FxScope, focus: THREE.Vector3, pal: { under: string; rim: string; eye: string }): Helm {
  const lit = uniform(0);
  const rim = uniform(0);
  const fade = uniform(1);
  const eyeI = uniform(0);
  const form = uniform(0);
  const plate: CU = uniform(new THREE.Color(HELM_PLATE));
  const fin: CU = uniform(new THREE.Color(HELM_FIN));
  const face: CU = uniform(new THREE.Color(HELM_FACE));
  const under: CU = uniform(new THREE.Color(pal.under));
  const rimCol: CU = uniform(new THREE.Color(pal.rim));
  const eyeCol: CU = uniform(new THREE.Color(pal.eye));

  const shell = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, fog: false }));
  const toFocus = vec3(focus.x, focus.y, focus.z).sub(positionWorld);
  const dist = length(toFocus);
  const lam = dot(normalWorld, toFocus.div(dist)).max(0.0);
  const fall = smoothstep(15.0, 6.5, dist);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.5);
  const lp = positionLocal.xy;
  const ax = abs(lp.x);
  // material zones in helmet units: horn fins out wide and high, the face opening between the cheek guards
  const hornZ = smoothstep(4.25, 4.6, ax).mul(smoothstep(1.3, 2.1, lp.y));
  const faceZ = smoothstep(3.05, 2.75, ax).mul(smoothstep(0.35, -0.15, lp.y)).mul(smoothstep(-6.9, -6.3, lp.y));
  // the stern face inside the helmet, carved in light and shadow: nose ridge, nostril shade, the hard mouth,
  // the deep lines from the nose to the jaw (the face plane is flat: the relief is painted)
  const fy = lp.y;
  const nose = smoothstep(0.42, 0.08, ax).mul(smoothstep(-2.9, -2.3, fy)).mul(smoothstep(0.1, -0.5, fy));
  const nostril = smoothstep(0.95, 0.5, ax).mul(smoothstep(0.22, 0.0, abs(fy.add(3.05))));
  const mouth = smoothstep(1.45, 1.05, ax).mul(smoothstep(0.11, 0.0, abs(fy.add(4.35))));
  const fold = smoothstep(0.12, 0.0, abs(ax.sub(float(0.95).add(fy.add(2.6).mul(-0.32))))).mul(smoothstep(-2.6, -3.0, fy)).mul(smoothstep(-5.0, -4.4, fy));
  const sockets = smoothstep(1.3, 0.2, length(lp.sub(vec2(EYE_C[0], EYE_C[1] - 0.15)).mul(vec2(0.55, 1.2))))
    .add(smoothstep(1.3, 0.2, length(lp.sub(vec2(-EYE_C[0], EYE_C[1] - 0.15)).mul(vec2(0.55, 1.2)))));
  const carve = float(1).add(nose.mul(0.7)).sub(nostril.mul(0.6)).sub(mouth.mul(0.8)).sub(fold.mul(0.55)).sub(sockets.mul(0.5)).max(0.15);
  const albedo = mix(mix(plate, fin, hornZ), face.mul(carve), faceZ);
  const keyL = dot(normalWorld, vec3(KEY_DIR.x, KEY_DIR.y, KEY_DIR.z)).max(0.0);
  const spill = smoothstep(2.6, 0.3, length(lp.sub(vec2(EYE_C[0], EYE_C[1]))))
    .add(smoothstep(2.6, 0.3, length(lp.sub(vec2(-EYE_C[0], EYE_C[1])))))
    .pow(2.0);
  const crown = smoothstep(1.5, 9.0, lp.y).mul(0.65).add(0.35);
  shell.colorNode = albedo
    .mul(keyL.mul(1.3).add(0.2).mul(form))
    .add(albedo.mul(under).mul(lam.pow(1.6).mul(fall).mul(lit).mul(2.2)))
    .add(rimCol.mul(fres.mul(crown).mul(rim)))
    .add(eyeCol.mul(spill.mul(eyeI).mul(0.06)))
    .add(vec3(0.012, 0.008, 0.02));
  shell.opacityNode = fade;

  const group = fx.add(new THREE.Group());
  const head = new THREE.Mesh(extrude(symShape(HELM_R), 0.55, 0.22, -0.55), shell);
  const relief = new THREE.Mesh(
    extrude([symShape(BROW_R), shapeOf(CHEEK_R), shapeOf(mirrorX(CHEEK_R)), shapeOf(FIN_R), shapeOf(mirrorX(FIN_R))], 0.18, 0.1, 0.17),
    shell,
  );
  for (const m of [head, relief]) {
    m.renderOrder = 2;
    m.frustumCulled = false;
    group.add(m);
  }

  const slitMat = additiveMat(fx);
  slitMat.colorNode = eyeCol.mul(eyeI).add(vec3(1, 1, 1).mul(eyeI.mul(0.3)));
  slitMat.opacityNode = eyeI.min(1.0);
  const eyeGeo = new THREE.ShapeGeometry([shapeOf(EYE_R), shapeOf(mirrorX(EYE_R))]);
  eyeGeo.translate(0, 0, 0.24);
  const eyes = new THREE.Mesh(eyeGeo, slitMat);
  eyes.renderOrder = 3;
  eyes.frustumCulled = false;
  group.add(eyes);

  const haloMat = additiveMat(fx);
  haloMat.colorNode = eyeCol.mul(eyeI.mul(0.3));
  haloMat.opacityNode = smoothstep(1.0, 0.0, length(uv().sub(0.5).mul(2.0))).pow(2.2);
  for (const sx of [-1, 1]) {
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 1.8), haloMat);
    halo.position.set(sx * EYE_C[0], EYE_C[1], 0.32);
    halo.renderOrder = 3;
    halo.frustumCulled = false;
    group.add(halo);
  }

  group.position.set(0, HELM_Y - HELM_RISE, HELM_Z);
  group.rotation.x = -0.08;
  group.scale.setScalar(HELM_S);
  group.visible = false;
  return { group, eyes, lit, rim, fade, eyeI, form, under };
}

/* ── the world: painted continents, wrap lighting, clouds, a thin atmosphere; drains to ash,
   glows where it is being siphoned, and cracks with Power-Cosmic fissures ─────────────────── */
interface World {
  group: THREE.Group;
  body: THREE.Mesh;
  drain: FU;
  siphon: FU;
  crack: FU;
  crackI: FU;
  atmoI: FU;
  cosmic: FU;
  atmoCol: CU;
}

function makeWorld(
  fx: FxScope,
  at: THREE.Vector3,
  tex: THREE.Texture,
  feedDir: THREE.Vector3,
  pal: { night: string; life: string; crack: string; atmo: string; ash: string },
): World {
  const drain = uniform(0);
  const siphon = uniform(0);
  const crack = uniform(0);
  const crackI = uniform(0);
  const atmoI = uniform(1);
  const cosmic = uniform(0.5);
  const T = fx.vfx.simTime;
  const nightCol: CU = uniform(new THREE.Color(pal.night));
  const lifeCol: CU = uniform(new THREE.Color(pal.life));
  const crackCol: CU = uniform(new THREE.Color(pal.crack));
  const atmoCol: CU = uniform(new THREE.Color(pal.atmo));
  const ashCol: CU = uniform(new THREE.Color(pal.ash));
  const keyV = vec3(KEY_DIR.x, KEY_DIR.y, KEY_DIR.z);
  const feedV = vec3(feedDir.x, feedDir.y, feedDir.z);

  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const pl = positionLocal.div(WORLD_R);
  const albedo = texture(tex).rgb;
  const lum = dot(albedo, vec3(0.3, 0.59, 0.11));
  const clouds = smoothstep(0.2, 0.62, mx_noise_float(pl.mul(2.7).add(vec3(T.mul(0.06), 0.0, T.mul(0.025))))).mul(float(1).sub(drain));
  const living = mix(albedo, vec3(0.93, 0.96, 1.0), clouds.mul(0.75));
  const surface = mix(living, ashCol.mul(lum.mul(1.4).add(0.16)), drain);
  const day = smoothstep(-0.28, 0.8, dot(normalWorld, keyV));
  const toFeed = dot(normalWorld, feedV).max(0.0);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.6);
  const w1 = mx_worley_noise_vec2(pl.mul(3.3));
  const w2 = mx_worley_noise_vec2(pl.mul(7.4).add(vec3(2.1, 0.7, 4.4)));
  const lines = smoothstep(0.1, 0.0, w1.y.sub(w1.x)).max(smoothstep(0.045, 0.0, w2.y.sub(w2.x)).mul(0.55));
  // the fissures race out from the side that faced the colossus
  const spread = float(1).sub(dot(pl, vec3(0.0, 0.6, -0.8)));
  const front = crack.mul(2.4);
  const cracked = smoothstep(front, front.sub(0.35), spread);
  const fissure = lines.mul(cracked);
  const pulse = sin(T.mul(15.0).sub(pl.y.mul(9.0))).mul(0.3).add(0.7);
  mat.colorNode = surface
    .mul(day.mul(1.05).add(0.06))
    .mul(float(1).sub(cracked.mul(0.4)))
    .add(nightCol.mul(toFeed.pow(2.0).mul(0.45).add(fres.mul(0.3)).mul(cosmic)))
    .add(lifeCol.mul(toFeed.pow(1.4).mul(siphon).mul(pulse).mul(1.3)))
    .add(atmoCol.mul(fres.mul(atmoI).mul(0.5)))
    .add(crackCol.mul(fissure.mul(crackI)))
    .add(vec3(1, 1, 1).mul(fissure.pow(3.0).mul(crackI).mul(0.3)));

  const atmoMat = additiveMat(fx, THREE.FrontSide);
  const af = abs(dot(normalView, positionViewDirection));
  atmoMat.colorNode = atmoCol.mul(atmoI.mul(1.5)).mul(dot(normalWorld, keyV).mul(0.45).add(0.6));
  atmoMat.opacityNode = float(1).sub(af).pow(2.2).mul(smoothstep(0.0, 0.3, af));

  const group = fx.add(new THREE.Group());
  group.position.copy(at);
  group.rotation.z = 0.41; // a little axial tilt
  group.scale.setScalar(0.0001);
  const body = new THREE.Mesh(new THREE.SphereGeometry(WORLD_R, 64, 40), mat);
  body.renderOrder = 4;
  body.frustumCulled = false;
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(WORLD_R * 1.14, 48, 32), atmoMat);
  atmo.renderOrder = 19;
  atmo.frustumCulled = false;
  group.add(body, atmo);
  return { group, body, drain, siphon, crack, crackI, atmoI, cosmic, atmoCol };
}

/* ── the siphon: curving tubes from the planet to the brow, energy packets flowing up them,
   sea-green at the world turning violet at the colossus ─────────────────────────────────────── */
interface Streams {
  reach: FU;
  tail: FU;
  inten: FU;
}

function makeStreams(fx: FxScope, from: THREE.Vector3, to: THREE.Vector3, feedDir: THREE.Vector3, pal: { life: string; violet: string }): Streams {
  const reach = uniform(0);
  const tail = uniform(0);
  const inten = uniform(0);
  const T = fx.vfx.simTime;
  const cA: CU = uniform(new THREE.Color(pal.life));
  const cB: CU = uniform(new THREE.Color(pal.violet));
  const mat = additiveMat(fx, THREE.FrontSide);
  const along = uv().x;
  const head = smoothstep(reach, reach.sub(0.07), along);
  const tailM = smoothstep(tail, tail.add(0.12), along);
  const f = abs(dot(normalView, positionViewDirection));
  const packets = fract(along.mul(6.0).sub(T.mul(3.4))).pow(3.0);
  const flick = mx_noise_float(positionWorld.mul(1.7).add(vec3(0.0, T.mul(-5.0), 0.0))).mul(0.3).add(0.85);
  mat.colorNode = mix(cA, cB, smoothstep(0.1, 0.85, along))
    .mul(inten)
    .mul(packets.mul(1.5).add(0.6))
    .add(vec3(1, 1, 1).mul(f.pow(6.0).mul(inten).mul(0.3)));
  mat.opacityNode = f.pow(1.2).mul(head).mul(tailM).mul(flick).min(1.0);

  const e1 = new THREE.Vector3(1, 0, 0);
  const e2 = new THREE.Vector3().crossVectors(feedDir, e1).normalize();
  const N = 6;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const d = feedDir.clone().multiplyScalar(0.55).addScaledVector(e1, ca * 0.75).addScaledVector(e2, sa * 0.75).normalize();
    const p0 = from.clone().addScaledVector(d, WORLD_R * 0.95);
    const p1 = p0.clone().addScaledVector(d, 1.4).add(new THREE.Vector3(0, 0.6, 0));
    const p2 = to.clone().add(new THREE.Vector3(ca * 1.8, -2.6 + sa * 0.8, 2.4));
    const p3 = to.clone().add(new THREE.Vector3(ca * 0.15, sa * 0.15, 0));
    const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.03 + Math.random() * 0.024, 6, false), mat);
    tube.renderOrder = 23;
    tube.frustumCulled = false;
    fx.add(tube);
  }
  return { reach, tail, inten };
}

/* ── crust fragments (one instanced draw): ash rock with a Power-Cosmic glow on the edges ─────── */
interface Chunks {
  mesh: THREE.InstancedMesh;
  heat: FU;
}

function makeChunks(fx: FxScope, pal: { dark: string; light: string; hot: string }): Chunks {
  const heat = uniform(1);
  const dark: CU = uniform(new THREE.Color(pal.dark));
  const light: CU = uniform(new THREE.Color(pal.light));
  const hot: CU = uniform(new THREE.Color(pal.hot));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const lam = dot(normalWorld, vec3(KEY_DIR.x, KEY_DIR.y, KEY_DIR.z)).mul(0.5).add(0.5);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  mat.colorNode = mix(dark, light, lam.pow(1.4)).add(hot.mul(fres.mul(heat).mul(1.8)));
  const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat, N_CHUNK);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < N_CHUNK; i++) mesh.setMatrixAt(i, ZERO_M);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  fx.add(mesh);
  fx.track(mesh);
  return { mesh, heat };
}

/* ── the Power Cosmic flooding the table: crawling filaments behind a cyan front, masked to the
   flat top of the table (the back edge drops into the void) ──────────────────────────────────── */
interface Flood {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

function makeFlood(fx: FxScope, at: THREE.Vector3, pal: { inner: string; outer: string; front: string }): Flood {
  const prog = uniform(0);
  const inten = uniform(0);
  const T = fx.vfx.simTime;
  const cIn: CU = uniform(new THREE.Color(pal.inner));
  const cOut: CU = uniform(new THREE.Color(pal.outer));
  const cFront: CU = uniform(new THREE.Color(pal.front));
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(FLOOD_R * 2);
  const r = length(p);
  const front = prog.mul(FLOOD_R);
  const d = r.sub(front);
  const band = smoothstep(0.45, 0.0, abs(d));
  const hot = smoothstep(0.07, 0.0, abs(d));
  const inside = step(r, front);
  const n1 = mx_noise_float(vec3(p.mul(0.8), T.mul(1.4)));
  const n2 = mx_noise_float(vec3(p.mul(2.2).add(vec2(5.3, 1.7)), T.mul(2.3)));
  const fil = smoothstep(0.075, 0.0, abs(n1)).add(smoothstep(0.05, 0.0, abs(n2)).mul(0.5));
  const wake = smoothstep(front.sub(5.0), front, r);
  const fill = inside.mul(fil.mul(wake.mul(0.75).add(0.25)).add(wake.mul(0.08)));
  const onTable = smoothstep(TABLE.maxX, TABLE.maxX - 0.2, abs(positionWorld.x))
    .mul(smoothstep(TOP_BACK_Z - 0.03, TOP_BACK_Z + 0.07, positionWorld.z))
    .mul(smoothstep(TOP_FRONT_Z + 0.03, TOP_FRONT_Z - 0.12, positionWorld.z));
  mat.colorNode = mix(mix(cIn, cOut, smoothstep(0.0, 7.0, r)), cFront, band.add(hot).min(1.0))
    .mul(inten)
    .add(vec3(1, 1, 1).mul(hot.mul(inten).mul(0.5)));
  mat.opacityNode = max(fill.add(band.mul(0.7)).add(hot).mul(onTable).mul(step(r, FLOOD_R)), 0.0).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(FLOOD_R * 2, FLOOD_R * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, prog, inten };
}

const worldDevourer: CinematicDef = {
  id: 'world-devourer',
  title: 'IL DIVORATORE DI MONDI',
  subtitle: 'Galactus — Non è odio, è fame. E il tuo mondo è in tavola.',
  owner: 'galactus',
  titleAt: T_TITLE,
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const sig = character.vfx.sfxKey || 'mythic_rumble';

    // Galactus' purple and blue, lifted into a glowing Power Cosmic (never periwinkle)
    const VIOLET = mixHex(colors.primary, '#C59BFF', 0.5);
    const VIOLET_HOT = mixHex(VIOLET, '#FFFFFF', 0.45);
    const VIOLET_DIM = mixHex(colors.primary, '#120820', 0.35);
    const BLUE = mixHex(colors.secondary, '#7DB4FF', 0.35);
    const DEEP = mixHex(colors.secondary, '#050818', 0.55);

    const center = rest.position.clone().add(new THREE.Vector3(0, WORLD_LIFT, 0));
    const sink = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.01, pedestalTop.z);
    const tableC = new THREE.Vector3(pedestalTop.x, 0.07, pedestalTop.z);
    // where the Power Cosmic enters the colossus: his brow, with the head leaned in to feed
    const feedPoint = new THREE.Vector3(0, 1.2 * HELM_S, 0.5 * HELM_S)
      .applyEuler(new THREE.Euler(HELM_LEAN, 0, 0))
      .add(new THREE.Vector3(0, HELM_Y, HELM_Z));
    const feedDir = feedPoint.clone().sub(center).normalize();
    const tmp = new THREE.Vector3();
    const eyeMid = new THREE.Vector3();

    /* everything custom is built up front (dark / hidden / zero-sized) so its pipelines compile in the prelude */
    const sky = makeFireSky(fx);
    const surfer = makeSurfer(fx);
    const nebula = makeNebula(fx, { deep: DEEP, violet: VIOLET, star: ICE_WHITE });
    const helm = makeHelm(fx, center, { under: VIOLET, rim: mixHex(CYAN, VIOLET, 0.35), eye: CYAN });
    const world = makeWorld(fx, center, paintWorld(fx), feedDir, { night: VIOLET, life: LIFE, crack: VIOLET_HOT, atmo: ATMO, ash: ASH });
    const streams = makeStreams(fx, center, feedPoint, feedDir, { life: LIFE, violet: VIOLET });
    const chunks = makeChunks(fx, { dark: ASH_DARK, light: ASH, hot: VIOLET });
    const flood = makeFlood(fx, tableC, { inner: VIOLET, outer: BLUE, front: CYAN });

    // the slabs already on the table, with the exact pose they return to (they float up during the feast)
    const adrift = tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const a of adrift) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    const toColor = (u: CU, hex: string, t: number, d: number, ease = 'power2.out'): void => {
      const col = new THREE.Color(hex);
      tl.to(u.value, { r: col.r, g: col.g, b: col.b, duration: d, ease }, t);
    };
    /** world position of the point between the colossus' eyes (call-time pose) */
    const eyesWorld = (out: THREE.Vector3, z = 0.4): THREE.Vector3 => {
      helm.group.updateWorldMatrix(true, false);
      return helm.group.localToWorld(out.set(0, EYE_C[1], z));
    };

    /* ── the Herald's flights: a pure function of timeline time (so ramps / hit-stop / the lab's stepping
       all agree), oriented along the curve, banking into the turn ─────────────────────────────────────── */
    const path1 = new THREE.CubicBezierCurve3(
      new THREE.Vector3(7.2, 7.6, 1.2),
      new THREE.Vector3(3.0, 6.2, -0.4),
      new THREE.Vector3(-1.0, 5.5, -2.6),
      new THREE.Vector3(-4.4, 3.4, -10.4),
    );
    const path2 = new THREE.CubicBezierCurve3(
      new THREE.Vector3(-6.6, 7.0, -5.6),
      new THREE.Vector3(-2.6, 2.0, -2.0),
      new THREE.Vector3(1.6, 0.9, 0.4),
      new THREE.Vector3(7.6, 3.4, 2.4),
    );
    const sp = new THREE.Vector3();
    const st = new THREE.Vector3();
    const flight = { p: 0 };
    let path: THREE.CubicBezierCurve3 = path1;
    let bank0 = -0.55;
    let bank1 = 0.35;
    const fly = (): void => {
      const u = Math.min(1, Math.max(0, flight.p));
      path.getPoint(u, sp);
      path.getTangent(u, st);
      surfer.place(sp, st, bank0 + (bank1 - bank0) * u);
    };
    let stopWake: ((fade?: number) => void) | null = null;

    /* ── crust fragments: a drain-shaped funnel into the pedestal, a pure function of timeline time ── */
    const cd = {
      rho: new Float32Array(N_CHUNK),
      th: new Float32Array(N_CHUNK),
      y: new Float32Array(N_CHUNK),
      dur: new Float32Array(N_CHUNK),
      swirl: new Float32Array(N_CHUNK),
      burst: new Float32Array(N_CHUNK),
      hop: new Float32Array(N_CHUNK),
      size: new Float32Array(N_CHUNK),
      rot: new Float32Array(N_CHUNK * 3),
      spin: new Float32Array(N_CHUNK * 3),
    };
    for (let i = 0; i < N_CHUNK; i++) {
      tmp.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      if (tmp.lengthSq() < 1e-4) tmp.set(0, 1, 0);
      tmp.normalize().multiplyScalar(WORLD_R * SHRINK * 0.92).add(center);
      cd.rho[i] = Math.hypot(tmp.x - sink.x, tmp.z - sink.z);
      cd.th[i] = Math.atan2(tmp.z - sink.z, tmp.x - sink.x);
      cd.y[i] = tmp.y;
      cd.dur[i] = 0.26 + Math.random() * 0.24;
      cd.swirl[i] = 2.2 + Math.random() * 2.4;
      cd.burst[i] = 0.35 + Math.random() * 0.9;
      cd.hop[i] = 0.1 + Math.random() * 0.35;
      cd.size[i] = 0.045 + Math.random() * 0.085;
      for (let k = 0; k < 3; k++) {
        cd.rot[i * 3 + k] = Math.random() * Math.PI * 2;
        cd.spin[i * 3 + k] = (Math.random() - 0.5) * 18;
      }
    }
    const _m = new THREE.Matrix4();
    const _p = new THREE.Vector3();
    const _q = new THREE.Quaternion();
    const _e = new THREE.Euler();
    const _s = new THREE.Vector3();
    let chunksDone = false;
    let eyeFlare: ReturnType<typeof c.flare> | null = null;
    fx.onUpdate(() => {
      // the eye flare rides the rising colossus
      if (eyeFlare && helm.group.visible) eyesWorld(eyeFlare.mesh.position, 0.9);
      if (chunksDone) return;
      const t = tl.time() - T_CRUMBLE;
      if (t <= 0) return;
      const mesh = chunks.mesh;
      for (let i = 0; i < N_CHUNK; i++) {
        const u = t / cd.dur[i]!;
        if (u >= 1) {
          mesh.setMatrixAt(i, ZERO_M);
          continue;
        }
        const k = Math.min(1, u * 1.5);
        const rho = cd.rho[i]! * (1 + cd.burst[i]! * Math.sin(Math.PI * k)) * (1 - Math.pow(u, 1.7));
        const th = cd.th[i]! + cd.swirl[i]! * Math.pow(u, 1.3);
        const y0 = cd.y[i]!;
        _p.set(sink.x + rho * Math.cos(th), y0 + (sink.y - y0) * u * u + cd.hop[i]! * Math.sin(Math.PI * u) * (1 - u), sink.z + rho * Math.sin(th));
        const sc = cd.size[i]! * Math.min(1, t / 0.035) * (u < 0.72 ? 1 : (1 - u) / 0.28);
        _e.set(cd.rot[i * 3]! + cd.spin[i * 3]! * t, cd.rot[i * 3 + 1]! + cd.spin[i * 3 + 1]! * t, cd.rot[i * 3 + 2]! + cd.spin[i * 3 + 2]! * t);
        _q.setFromEuler(_e);
        _s.set(sc, sc * 0.75, sc);
        _m.compose(_p, _q, _s);
        mesh.setMatrixAt(i, _m);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (t > CHUNK_MAX) chunksDone = true;
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.74, key: 0.08, duration: 0.35 });

    // S1 — THE SKY ON FIRE: worm's eye, straight up into a burning shroud
    c.shot(0, SKY_A, { to: SKY_B, hold: T_S2, roll: 0.06, rollTo: -0.02, ease: 'sine.inOut' });
    tl.set(sky.mesh, { visible: true }, 0);
    tl.fromTo(sky.inten, { value: 0 }, { value: 1.1, duration: 0.4, ease: 'power1.inOut', immediateRender: false }, 0.02);
    tl.call(() => {
      fx.post('vignette', 1.15, 0.5);
      fx.key({ color: VIOLET_DIM, intensity: 0.1, angle: 0.16, duration: 0.3 });
      fx.pedestalGlow(VIOLET_DIM, 0.6, 0.4);
      fx.light([0, 8.6, -1.6], { color: FIRE, intensity: 26, distance: 18, duration: 1.0, attack: 0.25 });
      fx.haze(FIRE, 0.45, 1.1);
      fx.sfx('vfx_flame', { volume: 0.4, rate: 0.55 });
      fx.sfx('mythic_thunder', { volume: 0.26, rate: 0.55, delay: 0.12 });
      // burning debris rains out of the shroud
      fx.stream({
        rate: 46,
        duration: 0.9,
        count: 1,
        at: [0, 9.6, -2.2],
        spread: [9, 0.2, 7],
        velocity: { dir: [0.35, -1, 0.25], cone: 0.25, speed: [5.5, 9] },
        gravity: 4,
        life: [0.55, 0.9],
        size: [0.05, 0.1],
        color: [FIRE_HOT, FIRE, '#FFB25C'],
        shape: 'spark',
        stretch: 0.12,
        hot: 0.8,
        intensity: 3.2,
      });
      fx.stream({
        rate: 30,
        duration: 0.9,
        count: 1,
        at: [0, 8.8, -2.2],
        spread: [8, 0.6, 6],
        velocity: { dir: [0, -1, 0], cone: 0.8, speed: [0.4, 1.2] },
        gravity: 0.6,
        life: [0.6, 1.0],
        size: [0.03, 0.06],
        color: [FIRE, FIRE_HOT],
        shape: 'ember',
        intensity: 2.4,
      });
    }, [], 0);

    // the Herald: a silver glint high in the fire, then he carves across the burning sky and dives into the dark
    tl.call(() => {
      path = path1;
      bank0 = -0.55;
      bank1 = 0.4;
      flight.p = 0;
      surfer.group.scale.setScalar(1.25);
      fly();
      surfer.group.visible = true;
      stopWake = fx.trail(surfer.group, { color: SILVER, width: 0.12, length: 30, intensity: 3.6 });
      fx.burst({ count: 1, at: path1.v0, life: 0.3, size: 1.6, endScale: 0.2, color: ICE_WHITE, shape: 'star', intensity: 3, spin: 2 });
      fx.sfx('mythic_star', { volume: 0.26, rate: 1.45 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.9, delay: 0.12 });
    }, [], T_SURF1);
    tl.fromTo(flight, { p: 0 }, { p: 1, duration: SURF1_DUR, ease: 'power1.in', immediateRender: false, onUpdate: fly }, T_SURF1);
    // (a short fade: the wake must not survive the cut into S2, where it would streak across the helmet)
    tl.call(() => {
      stopWake?.(0.05);
      stopWake = null;
      surfer.group.visible = false;
    }, [], T_SURF1 + SURF1_DUR);

    // the shroud tears open from the middle: something is coming through
    tl.to(sky.part, { value: 1, duration: 0.3, ease: 'power2.in' }, T_PART);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.45, rate: 0.55 });
      fx.shake(0.1);
    }, [], T_PART);
    tl.to(sky.inten, { value: 0, duration: 0.1, ease: 'power1.in' }, T_S2 - 0.1);
    tl.call(() => fx.remove(sky.mesh), [], T_S2 + 0.02);

    // S2 — THE ECLIPSE: wide and low, the colossus rises behind the table like a moon (it starts moving unseen)
    tl.to(helm.group.position, { y: HELM_Y, duration: 1.1, ease: 'power2.out' }, 0.85);
    tl.to(helm.group.rotation, { x: HELM_LEAN, duration: 1.6, ease: 'sine.inOut' }, 1.0);
    c.shot(T_S2, LOOM_A, { to: LOOM_B, hold: T_S3 - T_S2, ease: 'power1.out' });
    tl.set(helm.group, { visible: true }, T_S2);
    tl.fromTo(nebula.inten, { value: 0 }, { value: 1, duration: 0.5, ease: 'power1.inOut', immediateRender: false }, T_S2);
    tl.fromTo(helm.rim, { value: 0.6 }, { value: 1.4, duration: 0.5, ease: 'power1.in', immediateRender: false }, T_S2);
    tl.fromTo(helm.form, { value: 0.5 }, { value: 0.95, duration: 0.5, ease: 'power1.inOut', immediateRender: false }, T_S2);
    tl.fromTo(helm.lit, { value: 0.1 }, { value: 0.45, duration: 0.5, ease: 'power1.inOut', immediateRender: false }, T_S2);
    tl.call(() => {
      fx.ambience(0.05, 0.2);
      fx.post('exposure', 0.8, 0.3);
      fx.key({ color: VIOLET_DIM, intensity: 0.22, angle: 0.16, duration: 0.4, aim: center });
      fx.sfx('mythic_portal', { volume: 0.55, rate: 0.55 });
      fx.sfx('vfx_cosmic', { volume: 0.38, rate: 0.6, delay: 0.1 });
      fx.shake(0.14);
    }, [], T_S2);
    // (one quake only, at the eyes: two overlapping jolts would capture a slab mid-air as its rest pose)
    c.caption(T_S2 + 0.08, { speaker: 'Galactus', line: 'Io sono Galactus. E ho fame.', original: 'I am Galactus! I hunger!', cps: 26, hold: 1.05 });

    // the eyes ignite
    eyeFlare = c.flare(T_EYES, [0, HELM_Y, HELM_Z + 1], { color: CYAN, width: 16, height: 1.1, intensity: 2.2, in: 0.05, out: 0.75, peak: 0.95 });
    tl.call(() => {
      eyesWorld(eyeMid);
      for (const sx of [-1, 1]) {
        helm.group.localToWorld(tmp.set(sx * EYE_C[0], EYE_C[1], 0.4));
        fx.burst({ count: 1, at: tmp, life: 0.4, size: 2.6, endScale: 0.3, color: CYAN, shape: 'star', intensity: 2.2, spin: sx * 1.5 });
        fx.burst({ count: 1, at: tmp, life: 0.5, size: 2.2, endScale: 1.6, color: CYAN, shape: 'dot', intensity: 1.2 });
      }
      fx.light(eyeMid, { color: CYAN, intensity: 18, distance: 14, duration: 0.9, attack: 0.05 });
      fx.flash(CYAN, 0.08, 0.3);
      fx.shake(0.16);
      fx.haze(CYAN, 0.5, 1.0);
      fx.sfx('mythic_charge', { volume: 0.45, rate: 0.5 });
    }, [], T_EYES);
    tl.fromTo(helm.eyeI, { value: 0 }, { value: 5, duration: 0.07, ease: 'power2.out', immediateRender: false }, T_EYES);
    tl.to(helm.eyeI, { value: 2.6, duration: 0.35, ease: 'power2.out' }, T_EYES + 0.08);
    c.tableQuake(T_EYES + 0.02, { height: 0.07, tilt: 0.06, duration: 0.5, stagger: 0.02 });

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════════ */
    // S3 — THE WORLD IS SERVED: from P1's side, the Herald dives past the pedestal and a planet blooms in his wake
    c.shot(T_S3, SERVE_A, { to: SERVE_B, hold: T_FEAST - T_S3, roll: -0.045, rollTo: -0.01 });
    tl.call(() => {
      path = path2;
      bank0 = 0.7;
      bank1 = -0.5;
      flight.p = 0;
      surfer.group.scale.setScalar(1.05);
      fly();
      surfer.group.visible = true;
      stopWake = fx.trail(surfer.group, { color: SILVER, width: 0.085, length: 26, intensity: 3.4 });
      fx.sfx('card_whoosh', { volume: 0.46, rate: 1.4 });
    }, [], T_SURF2);
    tl.fromTo(flight, { p: 0 }, { p: 1, duration: SURF2_DUR, ease: 'none', immediateRender: false, onUpdate: fly }, T_SURF2);
    tl.call(() => {
      stopWake?.(0.25);
      stopWake = null;
      surfer.group.visible = false;
    }, [], T_SURF2 + SURF2_DUR);
    tl.call(() => fx.remove(surfer.group), [], T_SURF2 + SURF2_DUR + 0.3);

    tl.call(() => {
      fx.burst({ count: 1, at: center, life: 0.35, size: 0.9, endScale: 0.2, color: SILVER, shape: 'star', intensity: 2.6, spin: 2 });
      fx.burst({
        count: 24,
        at: center,
        spread: WORLD_R,
        velocity: { radial: [0.3, 0.9] },
        life: [0.4, 0.8],
        size: [0.015, 0.035],
        color: [SILVER, ATMO, LIFE],
        drag: 1.5,
        shape: 'dot',
        intensity: 2.2,
      });
      fx.light(center, { color: ATMO, intensity: 10, distance: 5, duration: 0.9, attack: 0.08 });
      fx.key({ color: mixHex(ATMO, WARM, 0.35), intensity: 0.75, angle: 0.2, duration: 0.35, aim: center });
      fx.pedestalGlow(ATMO, 2.0, 0.3);
      fx.post('saturation', 1.05, 0.4);
      fx.sfx('mythic_star', { volume: 0.5, rate: 0.8 });
    }, [], T_WORLD);
    tl.fromTo(world.group.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.38, ease: 'back.out(1.6)', immediateRender: false }, T_WORLD);
    tl.fromTo(world.body.rotation, { y: 0 }, { y: 2.3, duration: T_CRUMBLE - T_WORLD, ease: 'power1.in', immediateRender: false }, T_WORLD);
    toColor(helm.under, ATMO, T_WORLD, 0.3);
    tl.to(helm.lit, { value: 0.55, duration: 0.3, ease: 'power2.out' }, T_WORLD);

    // CUT-IN: the portrait's own burning eyes — the Power Cosmic wakes
    const band = c.cutIn(T_CUTIN, {
      focus: EYES_FOCUS,
      zoom: EYES_ZOOM,
      from: 'left',
      y: 0.26,
      height: 0.25,
      slant: 5,
      window: 0.42,
      look: 'color',
      label: 'POTERE\nCOSMICO',
      labelFont: 'display',
      sublabel: 'il divoratore di mondi',
      colorA: '#1C0934',
      colorB: CYAN,
      in: 0.12,
      hold: 0.54,
      out: 0.12,
      seed: 9,
    });
    {
      const g = band.geom;
      const glows: HTMLDivElement[] = [];
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ex, ey);
        const w = g.imgW * 0.07;
        const h = g.imgH * 0.034;
        glows.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - w / 2}px`,
              top: `${p.y - h / 2}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #D8FBFF 20%, rgba(127,233,255,0.85) 46%, rgba(80,120,255,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            band.art,
          ),
        );
      }
      const tOn = T_CUTIN + 0.13;
      tl.fromTo(glows, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glows, { scale: 1.35, duration: 0.24, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.07);
    }
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.42, rate: 0.72 }), [], T_CUTIN + 0.1);

    // S4 — THE FEAST: low from P2's row, looking up the siphon to the colossus (Galactus' own SFX)
    c.shot(T_CUTIN + 0.33, FEAST_A, { to: FEAST_B, hold: T_CRACK - T_CUTIN - 0.33, roll: 0.07, rollTo: 0.025, ease: 'power1.in' });
    let stopMotes: (() => void) | null = null;
    tl.call(() => {
      fx.sfx(sig, { volume: 1, rate: 0.85 });
      fx.sfx('vfx_aura', { volume: 0.4, rate: 0.55 });
      fx.key({ color: VIOLET, intensity: 0.9, angle: 0.24, duration: 0.3 });
      fx.pedestalGlow(VIOLET, 2.5, 0.3);
      fx.haze(VIOLET, 1.0, 1.3);
      fx.edgeGlow(VIOLET, 0.3, 0.3);
      fx.post('saturation', 0.5, 0.9, 'power1.in');
      fx.light(center, { color: VIOLET, intensity: 14, distance: 7, duration: 0.8, attack: 0.1 });
      fx.sphere(feedPoint, { mode: 'energy', radius: 0.55, duration: 0.9, grow: 0.12, color: VIOLET, intensity: 2.6 });
      fx.shake(0.1);
      stopMotes = fx.stream({
        rate: 110,
        duration: T_CRACK - T_FEAST - 0.05,
        count: 1,
        at: center,
        spread: WORLD_R * 0.9,
        velocity: { dir: feedDir, cone: 0.55, speed: [1.8, 3.6] },
        gravity: -1.2,
        drag: 0.35,
        life: [0.45, 0.85],
        size: [0.02, 0.045],
        color: [LIFE, '#BFFBEA', ATMO],
        shape: 'dot',
        intensity: [2, 3.2],
      });
    }, [], T_FEAST);
    tl.fromTo(streams.reach, { value: 0 }, { value: 1.1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_FEAST);
    tl.fromTo(streams.inten, { value: 0 }, { value: 2.6, duration: 0.12, ease: 'power1.out', immediateRender: false }, T_FEAST);
    tl.fromTo(world.siphon, { value: 0 }, { value: 1, duration: 0.15, ease: 'power1.out', immediateRender: false }, T_FEAST);
    tl.to(world.drain, { value: 1, duration: T_CRACK - T_FEAST, ease: 'power1.inOut' }, T_FEAST);
    tl.to(world.atmoI, { value: 0.15, duration: T_CRACK - T_FEAST, ease: 'power1.in' }, T_FEAST);
    tl.to(world.cosmic, { value: 1.2, duration: T_CRACK - T_FEAST, ease: 'power1.in' }, T_FEAST);
    toColor(world.atmoCol, VIOLET, T_FEAST, T_CRACK - T_FEAST, 'power1.in');
    tl.to(world.group.scale, { x: SHRINK, y: SHRINK, z: SHRINK, duration: T_CRACK - T_FEAST, ease: 'power1.in' }, T_FEAST + 0.05);
    toColor(helm.under, VIOLET, T_FEAST, 0.25);
    tl.to(helm.lit, { value: 1.15, duration: 0.3, ease: 'power2.out' }, T_FEAST);
    tl.to(helm.eyeI, { value: 3.3, duration: 0.5, ease: 'power1.in' }, T_FEAST);
    tl.to(helm.form, { value: 0.55, duration: 0.6, ease: 'power1.inOut' }, T_FEAST);
    // the slabs on the table float up towards the dying world (closer ones higher), pulled by the siphon
    for (const a of adrift) {
      const dx = center.x - a.p0.x;
      const d = Math.hypot(dx, center.z - a.p0.z);
      const k = 1 / Math.max(1, d * 0.32);
      const delay = Math.min(0.3, d * 0.035);
      tl.to(a.g.position, { y: a.p0.y + 0.12 + 0.3 * k, x: a.p0.x + Math.sign(dx) * 0.12 * k, duration: 0.85, ease: 'sine.inOut' }, T_FEAST + 0.08 + delay);
      tl.to(a.g.rotation, { z: a.r0.z - Math.sign(dx) * 0.22 * k, x: a.r0.x + (Math.random() - 0.5) * 0.2, duration: 0.85, ease: 'sine.inOut' }, T_FEAST + 0.08 + delay);
    }
    // the colossus gulps: pulses of light up the streams, the room breathes violet
    for (const [i, t] of [T_FEAST + 0.2, T_FEAST + 0.38, T_GULP].entries()) {
      const big = i === 2;
      tl.call(() => {
        fx.shake(big ? 0.2 : 0.06 + i * 0.02);
        fx.ambience(big ? 0.2 : 0.12, 0.05);
        fx.burst({ count: big ? 26 : 10, at: feedPoint, spread: 0.3, velocity: { radial: [0.6, big ? 2.6 : 1.6] }, life: [0.25, 0.45], size: [0.06, 0.12], color: [VIOLET_HOT, CYAN], drag: 2, shape: 'spark', stretch: 0.05, intensity: 3 });
        if (big) {
          fx.sfx('vfx_impact', { volume: 0.36, rate: 0.5 });
          fx.edgeGlow(VIOLET, 0.45, 0.08);
          fx.light(feedPoint, { color: VIOLET_HOT, intensity: 30, distance: 16, duration: 0.6 });
        }
      }, [], t);
      tl.call(() => fx.ambience(0.05, 0.12), [], t + 0.06);
      tl.to(streams.inten, { value: big ? 5 : 3.6, duration: 0.04, ease: 'power2.out' }, t);
      tl.to(streams.inten, { value: 2.6, duration: big ? 0.3 : 0.1, ease: 'power1.in' }, t + 0.04);
    }
    // the last, heaviest gulp in slow motion: the colossus leans down into his meal
    c.ramp(T_GULP - 0.04, 0.32, { in: 0.08, hold: 0.3, out: 0.24 });
    tl.to(helm.group.rotation, { x: HELM_LEAN + 0.035, duration: 0.25, ease: 'power2.out' }, T_GULP - 0.05);
    tl.to(helm.group.rotation, { x: HELM_LEAN, duration: 0.3, ease: 'sine.inOut' }, T_GULP + 0.22);
    tl.to(helm.eyeI, { value: 5.5, duration: 0.06, ease: 'power2.out' }, T_GULP);
    tl.to(helm.eyeI, { value: 3.3, duration: 0.3, ease: 'power2.out' }, T_GULP + 0.08);

    // S5 — THE HUSK: hard cut close on the ashen world; it splits
    c.shot(T_CRACK, HUSK_A, { to: HUSK_B, hold: T_S6 - T_CRACK, ease: 'expo.out', roll: -0.035, rollTo: 0 });
    tl.call(() => {
      stopMotes?.();
      fx.hitStop(0.07, 0.05);
      fx.sfx('clash_crack', { volume: 0.85, rate: 0.7 });
      fx.sfx('mythic_glass', { volume: 0.4, rate: 0.55 });
      fx.shake(0.3);
      fx.fov(-3);
      fx.flash(VIOLET_HOT, 0.12, 0.25);
      fx.post('chroma', 0.009, 0.03);
      fx.light(center, { color: VIOLET_HOT, intensity: 26, distance: 8, duration: 0.4 });
      fx.key({ color: VIOLET_HOT, intensity: 1.2, angle: 0.22, duration: 0.05 });
      fx.burst({ count: 26, at: center, spread: WORLD_R * 0.8, velocity: { radial: [1.5, 3.5] }, life: [0.2, 0.4], size: [0.015, 0.035], color: [VIOLET_HOT, '#FFFFFF'], drag: 2, shape: 'spark', stretch: 0.05, hot: 1, intensity: 3.2 });
    }, [], T_CRACK);
    // gravity returns: the floating slabs drop back into their wells
    for (const a of adrift) {
      const delay = Math.random() * 0.08;
      tl.to(a.g.position, { x: a.p0.x, y: a.p0.y, z: a.p0.z, duration: 0.36, ease: 'bounce.out' }, T_CRACK + 0.02 + delay);
      tl.to(a.g.rotation, { x: a.r0.x, y: a.r0.y, z: a.r0.z, duration: 0.3, ease: 'power2.out' }, T_CRACK + 0.02 + delay);
    }
    tl.to(streams.tail, { value: 1.15, duration: 0.16, ease: 'power2.in' }, T_CRACK + 0.002);
    tl.to(streams.inten, { value: 0, duration: 0.1, ease: 'power1.in' }, T_CRACK + 0.1);
    tl.to(world.siphon, { value: 0, duration: 0.1 }, T_CRACK);
    tl.to(helm.eyeI, { value: 6, duration: 0.05, ease: 'power2.out' }, T_CRACK);
    tl.to(helm.eyeI, { value: 3.2, duration: 0.3, ease: 'power2.out' }, T_CRACK + 0.08);
    tl.to(world.crack, { value: 1, duration: 0.15, ease: 'power2.out' }, T_CRACK + 0.002);
    tl.fromTo(world.crackI, { value: 0 }, { value: 3.2, duration: 0.06, ease: 'power2.out', immediateRender: false }, T_CRACK + 0.002);
    tl.to(world.crackI, { value: 5.5, duration: 0.1, ease: 'power2.in' }, T_CRUMBLE - 0.1);
    tl.call(() => fx.post('chroma', 0, 0.4), [], T_CRACK + 0.06);
    // the husk shudders before it goes
    for (let i = 0; i < 7; i++) {
      const k = 0.012 + i * 0.006;
      tl.to(
        world.group.position,
        { x: center.x + (Math.random() * 2 - 1) * k, y: center.y + (Math.random() * 2 - 1) * k, z: center.z + (Math.random() * 2 - 1) * k, duration: 0.024, ease: 'none' },
        T_CRACK + 0.012 + i * 0.026,
      );
    }
    tl.call(() => fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.62 }), [], T_CRACK + 0.08);

    // CRUMBLE — the crust falls into the pedestal, the core blazes
    let core: ReturnType<FxScope['sphere']> | null = null;
    tl.set(world.group, { visible: false }, T_CRUMBLE);
    c.ramp(T_CRUMBLE + 0.01, 0.4, { in: 0.04, hold: 0.16, out: 0.2 });
    tl.call(() => {
      core = fx.sphere(center, { mode: 'energy', radius: 0.26, grow: 0.06, hold: true, color: VIOLET_HOT, intensity: 2.6 });
      fx.flash(VIOLET_HOT, 0.06, 0.2);
      fx.shake(0.45);
      fx.hitStop(0.05, 0.06);
      fx.sfx('mythic_explosion', { volume: 0.55, rate: 0.72 });
      fx.sfx('vfx_impact', { volume: 0.5, rate: 0.65 });
      fx.light(center, { color: VIOLET, intensity: 40, distance: 10, duration: 0.9 });
      fx.key({ color: VIOLET_HOT, intensity: 1.6, angle: 0.32, duration: 0.05 });
      fx.pedestalGlow(VIOLET, 6, 0.05);
      fx.pedestalKick(30, 1.6);
      fx.haze(VIOLET, 0.3, 0.8);
      fx.ambience(0.14, 0.04);
      fx.post('saturation', 1.12, 0.2);
      // crust flakes, ash and violet sparks
      fx.burst({
        count: 70,
        at: center,
        spread: WORLD_R * 0.8,
        velocity: { radial: [0.8, 2.6], dir: [0, 1, 0], cone: Math.PI, speed: [0, 0.6] },
        life: [0.5, 0.9],
        size: [0.03, 0.07],
        color: [ASH, '#5E7A8C', '#7C6A52'],
        gravity: 5,
        drag: 1.2,
        shape: 'shard',
        blend: 'alpha',
        intensity: 0.95,
        spin: [-12, 12],
      });
      fx.burst({
        count: 18,
        at: center,
        spread: 0.4,
        velocity: { radial: [0.3, 0.9] },
        life: [0.6, 1.0],
        size: [0.25, 0.5],
        endScale: 2.2,
        color: [ASH_DARK, '#57505C'],
        drag: 2,
        gravity: -0.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.5,
      });
      fx.burst({
        count: 60,
        at: center,
        spread: 0.2,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2.5, 6] },
        life: [0.25, 0.55],
        size: [0.02, 0.05],
        color: [VIOLET_HOT, CYAN, VIOLET],
        gravity: 2,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.9,
        intensity: 3,
      });
    }, [], T_CRUMBLE);
    tl.call(() => fx.ambience(0.08, 0.3), [], T_CRUMBLE + 0.06);
    tl.fromTo(chunks.heat, { value: 1.2 }, { value: 0.25, duration: CHUNK_MAX, ease: 'power1.in', immediateRender: false }, T_CRUMBLE);
    // (a moderate spike: in the husk close-up the helmet's face fills the background, and a hot under-light
    //  slowed by the crumble ramp turns the whole frame into a flat lavender wall)
    tl.to(helm.lit, { value: 1.4, duration: 0.04, ease: 'power2.out' }, T_CRUMBLE);
    tl.to(helm.lit, { value: 1.0, duration: 0.4, ease: 'power2.out' }, T_CRUMBLE + 0.05);
    toColor(helm.under, VIOLET_HOT, T_CRUMBLE, 0.04);
    // the pedestal swallows the fragments: a spit of violet each time a handful goes in
    for (const t of [T_CRUMBLE + 0.26, T_CRUMBLE + 0.33, T_CRUMBLE + 0.4, T_CRUMBLE + 0.47]) {
      tl.call(() => {
        fx.burst({ count: 8, at: sink, ring: { radius: [0.05, 0.25] }, velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1, 2.6] }, life: [0.25, 0.45], size: [0.02, 0.04], color: [VIOLET_HOT, VIOLET], gravity: 3, drag: 1.5, shape: 'ember', intensity: 2.8 });
        fx.pedestalKick(5, 0.6);
      }, [], t);
    }
    tl.call(() => {
      chunks.mesh.visible = false;
    }, [], T_CRUMBLE + CHUNK_MAX + 0.04);

    // S6 — THE POWER COSMIC: crane over the table, it floods out of the pedestal
    c.shot(T_S6, CRANE_A, { to: CRANE_B, hold: T_HERO - T_S6, ease: 'sine.out', roll: 0.04, rollTo: 0 });
    tl.call(() => {
      fx.sfx('mythic_thunder', { volume: 0.5, rate: 0.9 });
      fx.edgeGlow(VIOLET, 0.45, 0.08);
      fx.light([tableC.x, 0.6, tableC.z], { color: BLUE, intensity: 30, distance: 14, duration: 0.8 });
      fx.ambience(0.4, 0.1);
      fx.pedestalGlow(CYAN, 4, 0.1);
      fx.shake(0.25);
      fx.shockwave([tableC.x, 0.32, tableC.z], { color: CYAN, radius: 2.2, duration: 0.45, facing: 'y', intensity: 2.4, thickness: 0.06 });
      for (const s of tableSlabs) {
        const p = s.group.position;
        const delay = floodArrival(Math.hypot(p.x - tableC.x, p.z - tableC.z));
        fx.jolt(s.group, { height: 0.3 + Math.random() * 0.15, tilt: 0.28, duration: 0.75, delay });
        fx.burst({ count: 8, at: [p.x, 0.08, p.z], ring: { radius: [0.4, 0.7] }, velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.6, 1.6] }, life: [0.4, 0.8], size: [0.02, 0.04], color: [VIOLET_HOT, CYAN], gravity: -0.6, drag: 1.2, shape: 'ember', intensity: 2.4, delay });
      }
      // Power Cosmic motes rising behind the front, band by band (on the table only)
      for (const r of [1.6, 2.8, 4.0, 5.2, 6.4, 7.6]) {
        const delay = floodArrival(r);
        const n = Math.round(4 + r * 1.5);
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const x = tableC.x + Math.cos(a) * r;
          const z = tableC.z + Math.sin(a) * r;
          if (Math.abs(x) > 8.3 || z < TOP_BACK_Z + 0.1 || z > TOP_FRONT_Z - 0.1) continue;
          fx.burst({ count: 2, at: [x, 0.09, z], spread: [0.25, 0.01, 0.25], velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.4, 1.3] }, life: [0.4, 0.8], size: [0.018, 0.034], color: [VIOLET_HOT, BLUE, CYAN], gravity: -0.5, drag: 1, shape: 'ember', intensity: 2.4, delay });
        }
      }
    }, [], T_FLOOD);
    tl.fromTo(flood.prog, { value: 0 }, { value: 1, duration: FLOOD_DUR, ease: 'power2.out', immediateRender: false }, T_FLOOD);
    tl.fromTo(flood.inten, { value: 0 }, { value: 2.2, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_FLOOD);
    tl.to(flood.inten, { value: 0, duration: 0.34, ease: 'power1.inOut' }, T_FLOOD + 0.42);
    tl.call(() => fx.edgeGlow(VIOLET, 0.12, 0.5), [], T_FLOOD + 0.12);
    // arcs of Power Cosmic crawl out of the pedestal to the table (to placed slabs when there are some)
    for (const [i, t] of [T_FLOOD + 0.02, T_FLOOD + 0.11, T_FLOOD + 0.21, T_FLOOD + 0.3].entries()) {
      tl.call(() => {
        const a = Math.random() * Math.PI * 2;
        const from: [number, number, number] = [tableC.x + Math.cos(a) * 1.15, 0.34, tableC.z + Math.sin(a) * 1.15];
        const target = tableSlabs[Math.floor(Math.random() * tableSlabs.length)];
        if (target) tmp.copy(target.group.position).setY(0.14);
        else tmp.set((Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 4), 0.08, TOP_BACK_Z + 0.6 + Math.random() * 4.5);
        fx.bolt(from, tmp, { color: i % 2 ? CYAN : VIOLET_HOT, segments: 14, jitter: 0.09, branches: 2, duration: 0.3, width: 0.022, intensity: 5 });
      }, [], t);
    }
    tl.call(() => fx.remove(flood.mesh), [], T_FLOOD + FLOOD_DUR + 0.1);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════════ */
    // S7 — low hero angle under the colossus' burning eyes: the slab is forged out of the dying core
    c.shot(T_HERO, HERO_A, { to: HERO_B, hold: T_TITLE - T_HERO + 0.05, roll: -0.05, rollTo: 0, ease: 'power2.out' });
    c.move(T_TITLE + 0.06, SHOT.mythic(), T_SETTLE - T_TITLE - 0.02, 'power2.inOut');
    c.lightsUp(T_HERO, { ambience: 0.3, exposure: 0.95, key: 1.1, duration: 0.4 });
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.5, rate: 1.2 });
      fx.key({ color: mixHex(CYAN, '#FFFFFF', 0.4), intensity: 1.1, angle: 0.26, duration: 0.2, aim: rest.position });
      fx.light(tmp.copy(center).setZ(center.z + 0.8), { color: CYAN, intensity: 20, distance: 6, duration: 0.5 });
      fx.burst({
        count: 60,
        at: center,
        ring: { radius: [1.3, 2.0], axis: 'z' },
        velocity: { radial: [-4.2, -3.0] },
        life: [0.32, 0.45],
        size: [0.02, 0.045],
        color: [CYAN, VIOLET_HOT, ICE_WHITE],
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
      if (core) fx.tween(core.object.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.2, ease: 'power3.in' });
    }, [], T_FORM);
    tl.call(() => {
      core?.dispose();
      core = null;
      fx.burst({ count: 1, at: center, life: 0.3, size: 1.4, endScale: 0.2, color: ICE_WHITE, shape: 'star', intensity: 2.4, spin: 1.5 });
      fx.shake(0.15);
    }, [], T_FORM + 0.22);
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { scale: 0.05, rot: [0.1, Math.PI * 2.5, 0], duration: FORM_DUR, ease: 'expo.out' });

    c.heroFrame(T_TITLE);
    // the kit's hero flash, tempered: the scene is already lit hot by the forge, a full flash would wash it out
    tl.call(() => {
      fx.flash('#FFF4E0', 0.09, 0.3);
      fx.sfx('clash_hit', { volume: 0.32, rate: 0.6 });
    }, [], T_TITLE + 0.001);

    // FAREWELL — sated, the colossus closes his eyes and withdraws into the dark; space closes behind him
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.35, rate: 0.6 });
      fx.post('saturation', 1.0, 0.5);
      fx.post('vignette', 0.95, 0.5);
      fx.key({ color: mixHex(WARM, VIOLET, 0.2), intensity: 1.0, angle: 0.3, duration: 0.5 });
      fx.pedestalGlow(VIOLET, 2.2, 0.5);
    }, [], T_LEAVE);
    tl.to(helm.eyes.scale, { y: 0.04, duration: 0.12, ease: 'power2.in' }, T_LEAVE);
    tl.to(helm.eyeI, { value: 0, duration: 0.25, ease: 'power1.in' }, T_LEAVE + 0.06);
    tl.to(helm.group.position, { y: HELM_Y + 12, z: HELM_Z - 2, duration: 0.55, ease: 'power2.in' }, T_LEAVE + 0.06);
    tl.to(helm.rim, { value: 0, duration: 0.35, ease: 'power1.in' }, T_LEAVE);
    tl.to(helm.lit, { value: 0, duration: 0.35, ease: 'power1.in' }, T_LEAVE);
    tl.to(helm.form, { value: 0, duration: 0.35, ease: 'power1.in' }, T_LEAVE);
    tl.to(helm.fade, { value: 0, duration: 0.3, ease: 'power1.in' }, T_LEAVE + 0.2);
    tl.to(nebula.inten, { value: 0, duration: 0.45, ease: 'power1.in' }, T_LEAVE + 0.05);
    tl.call(() => {
      eyeFlare = null;
      fx.remove(helm.group);
      fx.remove(nebula.mesh);
    }, [], T_LEAVE + 0.62);

    // LOCK-IN — the slab takes its place
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 0.7 });
      const g = fx.ghost(slab, { color: CYAN, opacity: 0.85, intensity: 2.2, portrait: 0.2 });
      fx.tween(g.object.scale, { x: g.object.scale.x * 1.32, y: g.object.scale.y * 1.32, duration: 0.26, ease: 'power2.out' });
      fx.tween(g.opacity, { value: 0, duration: 0.26, ease: 'power1.out', onComplete: () => g.dispose() });
      slab.sweep(0.6, 2.2);
      slab.pulse(4, 0.6);
      fx.shake(0.08);
    }, [], T_LOCK);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: T_END - (T_SETTLE + 0.2) }, '>');
  },
};

export default worldDevourer;
