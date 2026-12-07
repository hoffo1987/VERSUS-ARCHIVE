import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  color,
  abs,
  dot,
  max,
  min,
  clamp,
  floor,
  fract,
  length,
  mod,
  hash,
  mix,
  select,
  smoothstep,
  step,
  time,
  texture,
  normalView,
  normalWorld,
  positionViewDirection,
  positionWorld,
  positionLocal,
  mx_noise_float,
  mx_worley_noise_vec2,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { SLAB, PEDESTAL, SLOT_WELL, slotCenter } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import { reveal, enterFrom, settle, mixHex } from '../choreo';

/**
 * SOGLIA ULTRA — Goku (Dragon Ball). Mythic cinematic "ultra-surge", ~2.5 s (+0.45 s director prelude).
 *
 * Ascension, in three movements:
 * 0.00  TREMOR. A low rumble; the vault sinks under a narrow silver pin-spot while the camera drops to a
 *       heroic low angle. Chunky rocks tear out of the table around the pedestal (dust, pebbles, faint gold
 *       fissures) and float up on slow negative gravity, tumbling. Silver-white sparks crawl upward, the
 *       table slabs chatter, and a diegetic archive plate ("LIVELLO DI POTENZA") starts counting.
 * 0.22  KA-ME-HA-ME. A cyan ki orb is cupped at Goku's hip (left of the axis) and swells in four beats,
 *       electric veins crawling over it, sparks sucked into it; it is drawn back towards the hip.
 * 0.56  INHALE. The key light dies and the orb compresses to a white-hot pearl: the only light in the vault.
 * 0.64  The hands thrust: the orb snaps into the axis. 0.70 "HA!": it is fired straight up as a cyan beam.
 * 0.70  ERUPTION. The beam is swallowed by a silver-white plasma column with gold edges that blasts out of
 *       the pedestal into the key light (white-out < 0.12 s, hit-stop, the table slabs jump, a debris ring and
 *       dust are blown off the table); ascending flashes race up the column and the camera tilts up with it.
 * 0.95 / 1.17 / 1.37  The aura BREATHES three times: the column swells, ground shockwaves roll out, the
 *       rocks bob higher, blue crackles lick the column. Right before pulse 1 the plate hits 08001, turns
 *       orange and reads "PIÙ DI 8000!" (the Italian dub's line); it glitches, cracks and pulse 2 SHATTERS it.
 * 1.45  A held breath, then ULTRA INSTINCT (1.55): the slab rises out of the pedestal inside the quieted,
 *       translucent column under a cool silver key, wrapped in a calm silver flame aura (tongues licking up
 *       over the top edge, the outline wavering like heat haze, silver motes drifting up), while the camera
 *       cranes up to look down on it.
 * 1.92  The column collapses to a hairline and releases a vertical silver flash (beams + a hairline cut
 *       through the axis, the aura flares once and is gone by 2.30); the levitating rocks drop and crumble on
 *       the table, embers drift down behind the slab. Settled by 2.50.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette: silver-white core, gold edges, Goku's orange as the accent, a touch of blue */
const SILVER = '#E6ECFF';
const SILVER_BODY = '#D6E0FF';
const WHITE = '#FFFFFF';
const GOLD = '#FFC24A';
const GOLD_PALE = '#FFDFA0';
const FISSURE = '#FFD08A';
const ROCK_A = '#6E6357';
const ROCK_B = '#5B5D61';
const ROCK_C = '#7E7366';
const ROCK_DARK = '#3F3A35';
const DUST = '#9A9083';
const DUST_DARK = '#6B645B';
/* Kamehameha cyan + Ultra Instinct silver */
const KAME = '#6FC8FF';
const KAME_CORE = '#E8F8FF';
const UI_SILVER = '#E2E9FF';
const UI_TIP = '#AFC4FF';

/* beats (timeline seconds; the director adds a 0.45 s prelude before 0) */
const T_PLATE = 0.1;
const T_CHARGE = 0.1;
const T_CONVERGE = 0.4;
const T_INHALE = 0.56;
const T_ERUPT = 0.7;
/** Ka-me-ha-me: four swells of the orb cupped at the hip; the hands thrust it into the axis right before "HA!". */
const T_KA = [0.22, 0.32, 0.42, 0.52] as const;
const T_THRUST = T_ERUPT - 0.06;
const PULSES = [0.95, 1.17, 1.37] as const;
/** 08001: "è più di ottomila!" lands just before pulse 1, the readout breaks on pulse 2. */
const T_OVER = 0.9;
const T_GLITCH = 1.07;
const T_SHATTER = PULSES[1];
const T_REVEAL = 1.55;
const T_CALM = 1.57;
const T_COLLAPSE = 1.92;
const T_FLASH = 2.0;
const T_SETTLE = 2.3;

/* camera: low heroic angle → tilt up with the column → crane up and look down on the slab */
const LOW: CameraPose = { position: [0, 0.95, 4.7], target: [0, 1.5, PEDESTAL.z], fov: 46 };
const RISE: CameraPose = { position: [0, 0.85, 4.75], target: [0, 1.95, PEDESTAL.z], fov: 47 };
const CROWN: CameraPose = { position: [0, 2.55, 4.35], target: [0, 1.4, PEDESTAL.z], fov: 38 };

const PED_X = PEDESTAL.x;
const PED_Z = PEDESTAL.z;
const COL_H = 9.2;
/** Stylised gravity for the falling rocks (units/s²). */
const G = 26;
/* the ki orb: cupped at the hip (camera-left of the axis), drawn back, then thrust into the axis */
const ORB_HIP = new THREE.Vector3(PED_X - 0.42, 0.95, PED_Z + 0.2);
const ORB_BACK = new THREE.Vector3(PED_X - 0.56, 0.9, PED_Z + 0.06);
const ORB_FIRE = new THREE.Vector3(PED_X, 0.82, PED_Z);

/* ── plasma column: silver-white core, gold fresnel edges, streaky noise racing upward ───────── */
interface Column {
  mesh: THREE.Mesh;
  env: FU;
  inten: FU;
  rise: FU;
  breathe: FU;
}

function makeColumn(
  fx: FxScope,
  o: {
    radius: number;
    core: string;
    /** Body colour higher up the visible column (silver at the base → gold above). */
    coreTop: string;
    edge: string;
    /** Accent colour carried by the brightest streak heads on the rim. */
    accent: string;
    edgeBoost: number;
    swirl: number;
    speed: number;
    intensity: number;
    hot: number;
    centre: number;
    order: number;
  },
): Column {
  const centre = o.centre;
  const env = uniform(0);
  const inten = uniform(o.intensity);
  const rise = uniform(0);
  const breathe = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const u = uv().x;
  const v = uv().y;
  const f = abs(dot(normalView, positionViewDirection));
  const rim = float(1).sub(f);
  const n1 = mx_noise_float(vec3(u.mul(8.0).add(time.mul(o.swirl)), v.mul(COL_H * 0.9).sub(time.mul(o.speed)), 0.0)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(u.mul(21.0).sub(time.mul(o.swirl * 1.6)), v.mul(COL_H * 2.2).sub(time.mul(o.speed * 1.7)), 4.2))
    .mul(0.5)
    .add(0.5);
  // contrasty streaks: most of the body is dim plasma, bright tongues race upward
  const streaks = smoothstep(0.55, 0.95, n1).mul(0.95).add(smoothstep(0.45, 1.0, n2).mul(0.35));
  // silver-white at the base → pale gold higher up (the visible part of the column is v ≈ 0 … 0.35)
  const body = mix(color(o.core), color(o.coreTop), smoothstep(0.03, 0.3, v));
  // gold fresnel rim; the hottest streak heads on the rim flick to the character's orange
  const edge = mix(color(o.edge), color(o.accent), smoothstep(0.62, 0.95, n2).mul(0.7)).mul(o.edgeBoost);
  const tint = mix(body, edge, smoothstep(0.1, 0.6, rim));
  const hot = f.pow(6.0).mul(o.hot);
  mat.colorNode = tint
    .mul(inten)
    .mul(streaks.mul(0.75).add(0.25).add(breathe.mul(0.6)))
    .add(vec3(1, 1, 1).mul(hot).mul(inten.mul(0.45)));
  const heightFade = float(1).sub(v).pow(0.7).mul(0.85).add(0.15);
  const base = smoothstep(0.04, 0.0, v).mul(0.4);
  const front = smoothstep(rise, rise.sub(0.06), v);
  // body opacity follows the streaks; the fresnel rim stays continuous so the gold edge always reads
  const shell = f.pow(1.2).mul(centre).mul(streaks.mul(0.85).add(0.15)).add(rim.pow(1.8).mul(0.95).mul(streaks.mul(0.45).add(0.55)));
  mat.opacityNode = shell.mul(heightFade).add(base).mul(front).mul(env).min(1.0);
  const geo = new THREE.CylinderGeometry(o.radius, o.radius * 1.12, COL_H, 64, 1, true);
  geo.translate(0, COL_H / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = o.order;
  mesh.frustumCulled = false;
  mesh.position.set(PED_X, PEDESTAL.discTopY, PED_Z);
  mesh.scale.set(0.35, 1, 0.35);
  fx.add(mesh);
  return { mesh, env, inten, rise, breathe };
}

/* ── ascending flashes: vertical streaks racing up a cylinder, fired in pulses ───────────────── */
interface Streaks {
  mesh: THREE.Mesh;
  env: FU;
  burst: FU;
  seed: FU;
}

function makeStreaks(fx: FxScope, radius: number, accent: string): Streaks {
  const env = uniform(0);
  const burst = uniform(0);
  const seed = uniform(1);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const LINES = 46;
  const uu = uv().x.mul(LINES);
  const v = uv().y;
  const cell = floor(uu);
  const h1 = hash(cell.add(seed));
  const h2 = hash(cell.add(seed.add(17.0)));
  const h3 = hash(cell.add(seed.add(43.0)));
  const exists = step(0.42, h1);
  const halfW = h2.mul(0.16).add(0.07);
  const line = smoothstep(halfW, halfW.mul(0.2), abs(fract(uu).sub(0.5)));
  const head = burst.mul(0.9).sub(h3.mul(0.28));
  const len = h2.mul(0.05).add(0.035);
  const along = smoothstep(head.sub(len), head, v).mul(step(v, head));
  // gold flashes racing up the outside of the column, a few orange ones; only the line cores go white
  const tint = mix(color(GOLD), color(accent), smoothstep(0.55, 0.95, h3).mul(0.85));
  mat.colorNode = tint.mul(4.0).add(vec3(1, 1, 1).mul(line.pow(4.0)).mul(0.9));
  mat.opacityNode = line.mul(along).mul(exists).mul(env).min(1.0);
  const geo = new THREE.CylinderGeometry(radius, radius, COL_H, 64, 1, true);
  geo.translate(0, COL_H / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  mesh.position.set(PED_X, PEDESTAL.discTopY, PED_Z);
  fx.add(mesh);
  return { mesh, env, burst, seed };
}

/* ── the archive power-level plate (diegetic readout; digits drawn in-shader from a glyph atlas) ─ */
const PLATE_W = 1.0;
const PLATE_H = 0.5;
const PLATE_X = 1.95;
const PLATE_Y = 2.0;

/**
 * Atlas (1024 × 384, flipY): digits band y 0–160 (v 0.5833–1), label band A y 160–256 (v 0.3333–0.5833),
 * label band B y 256–352 (v 0.0833–0.3333) — the same label row with the overload call-out.
 */
const ATLAS_H = 384;
const V_DIGITS = 1 - 160 / ATLAS_H;
const V_LABEL_A = 1 - 256 / ATLAS_H;
const V_LABEL_B = 1 - 352 / ATLAS_H;
const V_LABEL_SPAN = 96 / ATLAS_H;

function plateAtlas(fx: FxScope): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = ATLAS_H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFFFFF';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.font = '700 136px "JetBrains Mono", ui-monospace, Menlo, monospace';
  for (let d = 0; d < 10; d++) g.fillText(String(d), (d + 0.5) * 102.4, 86);
  g.font = '600 46px "JetBrains Mono", ui-monospace, Menlo, monospace';
  g.textAlign = 'left';
  g.fillText('LIVELLO DI POTENZA', 14, 210);
  g.fillText('LIVELLO DI POTENZA', 14, 306);
  g.textAlign = 'right';
  g.fillText('SCAN // KI', 1010, 210);
  g.font = '800 46px "JetBrains Mono", ui-monospace, Menlo, monospace';
  g.fillText('PIÙ DI 8000!', 1010, 306);
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return fx.track(t);
}

interface Plate {
  group: THREE.Group;
  mesh: THREE.Mesh;
  env: FU;
  wipe: FU;
  value: FU;
  glitch: FU;
  crack: FU;
  flare: FU;
}

function makePlate(fx: FxScope, orange: string): Plate {
  const tex = plateAtlas(fx);
  const env = uniform(0);
  const wipe = uniform(0);
  const value = uniform(0);
  const glitch = uniform(0);
  const crack = uniform(0);
  const flare = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const u = uv();
  // 1px-style brass frame + separator
  const ex = min(u.x, float(1).sub(u.x)).mul(PLATE_W);
  const ey = min(u.y, float(1).sub(u.y)).mul(PLATE_H);
  const frame = smoothstep(0.006, 0.0015, abs(min(ex, ey).sub(0.016)));
  const inRow = step(0.05, u.x).mul(step(u.x, 0.95));
  const sep = smoothstep(0.0045, 0.0012, abs(u.y.sub(0.655)).mul(PLATE_H)).mul(inRow);
  // label row (band A, or band B with "PIÙ DI 8000!" once the reading is over eight thousand)
  const vi = floor(value);
  const over = step(8000.0, vi);
  const inLabel = inRow.mul(step(0.7, u.y)).mul(step(u.y, 0.92));
  const lu = u.x.sub(0.05).div(0.9);
  const lv = u.y.sub(0.7).div(0.22).mul(V_LABEL_SPAN);
  const labelA = mix(texture(tex, vec2(lu, lv.add(V_LABEL_A))).a, texture(tex, vec2(lu, lv.add(V_LABEL_B))).a, over).mul(inLabel);
  // five digits (atlas v 0.375..1), leading zeros dimmed
  const du = clamp(u.x.sub(0.06).div(0.88), 0.0, 0.9999).mul(5.0);
  const cell = floor(du);
  const local = fract(du);
  const place = select(
    cell.lessThan(0.5),
    float(10000),
    select(cell.lessThan(1.5), float(1000), select(cell.lessThan(2.5), float(100), select(cell.lessThan(3.5), float(10), float(1)))),
  );
  const dTrue = mod(floor(vi.add(0.5).div(place)), 10.0);
  const dRand = floor(hash(cell.mul(13.0).add(floor(time.mul(26.0)))).mul(9.99));
  const d = mix(dTrue, dRand, step(0.5, glitch));
  const leadZero = step(vi.add(0.5), place).mul(step(cell, 3.5)).mul(float(1).sub(step(0.5, glitch)));
  const inDigits = step(0.06, u.x).mul(step(u.x, 0.94)).mul(step(0.08, u.y)).mul(step(u.y, 0.6));
  const digitA = texture(tex, vec2(d.add(local).div(10.0), mix(float(V_DIGITS), float(1.0), u.y.sub(0.08).div(0.52)))).a.mul(inDigits);
  const hotCol = mix(color('#FFE7AE').mul(2.3), color(orange).mul(3.4), max(over.mul(0.9), glitch));
  const digitCol = mix(hotCol.add(vec3(1, 1, 1).mul(flare)), color('#F2EDE4').mul(0.3), leadZero);
  // wipe-in scan line, overload cracks
  const scan = smoothstep(0.025, 0.0, abs(u.x.sub(wipe))).mul(step(wipe, 0.995));
  const w = mx_worley_noise_vec2(u.mul(vec2(6.0, 3.0)).add(vec2(2.3, 7.1)));
  const crackM = smoothstep(0.06, 0.0, w.y.sub(w.x)).mul(crack);
  const c0 = mix(color('#0E0F12'), color('#C9A86A').mul(1.5), max(frame, sep));
  const labelCol = mix(color('#F2EDE4').mul(0.95), color(orange).mul(2.6), over.mul(step(0.55, u.x)));
  const c1 = mix(c0, labelCol, labelA);
  const c2 = mix(c1, digitCol, digitA);
  const c3 = mix(c2, color('#FFE2B0').mul(4.0), crackM);
  mat.colorNode = c3.add(color(GOLD).mul(scan.mul(4.0)));
  const vis = smoothstep(wipe, wipe.sub(0.035), u.x);
  mat.opacityNode = max(max(float(0.8), frame), max(labelA, max(digitA, crackM)))
    .mul(vis)
    .add(scan)
    .mul(env)
    .min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PLATE_W, PLATE_H), mat);
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  mesh.rotation.z = 0.035;
  mesh.scale.set(1, 0.001, 1);
  const group = new THREE.Group();
  group.position.set(PLATE_X, PLATE_Y, 0.05);
  group.scale.setScalar(1.3);
  group.add(mesh);
  fx.add(group);
  return { group, mesh, env, wipe, value, glitch, crack, flare };
}

/* ── rocks torn out of the table: faceted, grain-shaded, rim-lit by the column ───────────────── */
interface Rock {
  outer: THREE.Group;
  inner: THREE.Mesh;
  axis: THREE.Vector3;
  spin: number;
  w: number;
  ph: number;
  k: number;
  r: number;
  x: number;
  z: number;
  /** distance from the pedestal axis */
  d: number;
  restY: number;
  startY: number;
  h: number;
  ts: number;
  col: string;
}

/** a: angle around the pedestal (deg, 90 = towards the camera), d: distance, h: hover height, r: size. */
const ROCK_LAYOUT: readonly { a: number; d: number; h: number; r: number }[] = [
  { a: -8, d: 1.8, h: 1.0, r: 0.15 },
  { a: 18, d: 2.35, h: 0.55, r: 0.2 },
  { a: 42, d: 1.7, h: 0.42, r: 0.1 },
  { a: 138, d: 1.75, h: 0.48, r: 0.11 },
  { a: 162, d: 2.3, h: 0.85, r: 0.19 },
  { a: 188, d: 1.6, h: 1.55, r: 0.12 },
  { a: 210, d: 2.1, h: 1.2, r: 0.16 },
  { a: 234, d: 1.55, h: 1.9, r: 0.09 },
  { a: 250, d: 2.25, h: 1.4, r: 0.14 },
  { a: 292, d: 1.65, h: 2.05, r: 0.1 },
  { a: 318, d: 2.05, h: 1.6, r: 0.13 },
  { a: 342, d: 2.5, h: 0.8, r: 0.17 },
  { a: -28, d: 1.4, h: 0.72, r: 0.08 },
  { a: 62, d: 2.75, h: 0.62, r: 0.24 },
  { a: 121, d: 2.6, h: 0.9, r: 0.22 },
  { a: 100, d: 3.3, h: 0.3, r: 0.12 },
  { a: 200, d: 2.9, h: 1.75, r: 0.11 },
];

/**
 * Keep the rocks out of the slot wells (all 14, placed or not) and away from any slab on the table:
 * a candidate that overlaps one is pulled radially in towards the pedestal (never inside its drum).
 */
function placeRock(angle: number, dist: number, r: number, tableSlabs: readonly Slab[]): { x: number; z: number; d: number } {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const hw = SLOT_WELL.W / 2 + r * 0.9;
  const hh = SLOT_WELL.H / 2 + r * 0.9;
  const p = new THREE.Vector3();
  const blocked = (x: number, z: number): boolean => {
    for (let pl = 0; pl < 2; pl++)
      for (let i = 0; i < 7; i++) {
        slotCenter(pl as 0 | 1, i, p);
        if (Math.abs(x - p.x) < hw && Math.abs(z - p.z) < hh) return true;
      }
    for (const s of tableSlabs) {
      const q = s.group.position;
      if (Math.abs(x - q.x) < hw && Math.abs(z - q.z) < hh) return true;
    }
    return false;
  };
  let d = dist;
  while (d > PEDESTAL.baseR + 0.12 + r && blocked(PED_X + ca * d, PED_Z + sa * d)) d -= 0.05;
  return { x: PED_X + ca * d, z: PED_Z + sa * d, d };
}

function rockGeometry(r: number, kind: number): THREE.BufferGeometry {
  const g = kind === 0 ? new THREE.DodecahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, kind === 1 ? 0 : 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const jit = new Map<string, number>();
  const sx = 0.85 + Math.random() * 0.35;
  const sy = 0.62 + Math.random() * 0.28;
  const sz = 0.85 + Math.random() * 0.3;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let s = jit.get(key);
    if (s === undefined) {
      s = 0.72 + Math.random() * 0.45;
      jit.set(key, s);
    }
    pos.setXYZ(i, x * s * sx * r, y * s * sy * r, z * s * sz * r);
  }
  g.computeVertexNormals();
  return g;
}

function rockMaterial(fx: FxScope, base: string, glow: FU, glowCol: CU): THREE.MeshStandardNodeMaterial {
  const m = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0 }));
  const grain = mx_noise_float(positionLocal.mul(16.0)).mul(0.5).add(0.5);
  m.colorNode = color(base).mul(grain.mul(0.45).add(0.7));
  const toAxis = vec3(PED_X, positionWorld.y, PED_Z).sub(positionWorld).normalize();
  const lit = max(dot(normalWorld, toAxis), 0.0);
  m.emissiveNode = glowCol.mul(lit.pow(1.6)).mul(glow).add(color(base).mul(0.05));
  return m;
}

/* ── Ultra Instinct aura: calm silver flame tongues licking up from the slab outline, the outline itself
      wavering like heat haze. Rim only (nothing inside the silhouette), so the portrait stays crisp. ── */
interface Aura {
  mesh: THREE.Mesh;
  opacity: FU;
  /** Flame reach multiplier (1 = calm; > 1 flares the tongues). */
  lick: FU;
}

function makeUltraAura(fx: FxScope, intensity: number): Aura {
  const opacity = uniform(0);
  const lick = uniform(1);
  const inten = uniform(intensity);
  const cCore = uniform(new THREE.Color(UI_SILVER));
  const cTip = uniform(new THREE.Color(UI_TIP));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  const PW = SLAB.W + 0.8;
  const PH = SLAB.H + 1.0;
  const p = uv().sub(0.5).mul(vec2(PW, PH));
  // heat haze: the outline wavers like air above a flame
  const shimmer = mx_noise_float(vec3(p.y.mul(7.0).sub(time.mul(6.0)), p.x.mul(3.0), 1.7)).mul(0.012);
  const sd = max(abs(p.x).sub(SLAB.W / 2 + 0.012), abs(p.y).sub(SLAB.H / 2 + 0.012)).add(shimmer);
  const outside = step(0.0, sd);
  const line = smoothstep(0.02, 0.0, abs(sd));
  // flame field scrolling upward; tongues are short at the sides and bottom, tall over the top edge
  const field = mx_noise_float(vec3(p.x.mul(6.5), p.y.mul(2.4).sub(time.mul(2.8)), 0.0))
    .mul(0.35)
    .add(0.5)
    .add(mx_noise_float(vec3(p.x.mul(14.0), p.y.mul(5.0).sub(time.mul(4.4)), 5.3)).mul(0.15));
  const reach = mix(float(0.06), float(0.44), smoothstep(-0.2, SLAB.H / 2, p.y)).mul(lick);
  const k = clamp(sd.div(reach), 0.0, 1.0);
  const tongue = smoothstep(k.mul(0.8), k.mul(0.8).add(0.18), field).mul(float(1).sub(k)).mul(outside);
  // silver at the root → cool blue-silver tips; the outline itself runs white
  mat.colorNode = mix(cCore, cTip, k).mul(inten).add(vec3(1, 1, 1).mul(line.mul(0.8)));
  mat.opacityNode = line.add(tongue.mul(0.7)).mul(opacity).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, opacity, lick };
}

/* ── the Kamehameha orb: white core, cyan fresnel shell, electric veins + a camera-facing glow card ── */
interface KiOrb {
  group: THREE.Group;
  halo: THREE.Mesh;
  env: FU;
  /** 0 = cyan ball → 1 = compressed white-hot pearl. */
  heat: FU;
}

function makeKiOrb(fx: FxScope): KiOrb {
  const env = uniform(0);
  const heat = uniform(0);
  const cBlue = uniform(new THREE.Color(KAME));
  const cCore = uniform(new THREE.Color(KAME_CORE));
  const additive = (side: THREE.Side): THREE.MeshBasicNodeMaterial =>
    fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }));

  const ballMat = additive(THREE.FrontSide);
  const f = abs(dot(normalView, positionViewDirection));
  const rim = float(1).sub(f);
  const n = mx_noise_float(positionLocal.mul(3.2).add(vec3(time.mul(2.1), time.mul(-3.4), time.mul(1.3))));
  const veins = smoothstep(0.09, 0.0, abs(n));
  const coreAmt = f.pow(mix(float(3.0), float(1.1), heat));
  ballMat.colorNode = mix(cBlue.mul(2.2), cCore.mul(3.2), coreAmt).add(cCore.mul(veins.mul(2.5)));
  ballMat.opacityNode = rim.pow(1.4).mul(0.85).add(coreAmt.mul(0.9)).add(veins.mul(0.5)).mul(env).min(1.0);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), ballMat);
  ball.renderOrder = 28;
  ball.frustumCulled = false;

  const haloMat = additive(THREE.DoubleSide);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const dir = q.div(max(r, 0.001));
  const glowR = smoothstep(1.0, 0.0, r).pow(3.0);
  const rays = smoothstep(0.62, 1.0, mx_noise_float(vec3(dir.mul(2.6), time.mul(5.0))).mul(0.5).add(0.5)).mul(smoothstep(1.0, 0.15, r));
  haloMat.colorNode = mix(cBlue, cCore, glowR.mul(heat.mul(0.6).add(0.3))).mul(2.0);
  haloMat.opacityNode = glowR.mul(0.75).add(rays.mul(0.5)).mul(env).min(1.0);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
  halo.scale.setScalar(5.2);
  halo.renderOrder = 27;
  halo.frustumCulled = false;

  const group = new THREE.Group();
  group.add(halo, ball);
  group.position.copy(ORB_HIP);
  group.scale.setScalar(0.0001);
  fx.add(group);
  return { group, halo, env, heat };
}

const _fwd = new THREE.Vector3();

const ultraSurge: CinematicDef = {
  id: 'ultra-surge',
  title: 'SOGLIA ULTRA',
  subtitle: 'Goku — il pilastro che buca il soffitto',
  owner: 'goku',
  fn: (ctx, tl) => {
    const { fx, slab, character, colors, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const ORANGE = colors.primaryHex;
    // Goku's blue as an electric accent (barely whitened, so it stays blue and never goes lavender)
    const BLUE = mixHex(colors.secondaryHex, '#FFFFFF', 0.18);
    const BLUE_HOT = mixHex(colors.secondaryHex, '#FFFFFF', 0.4);
    const top = pedestalTop.clone().setY(pedestalTop.y + 0.004);
    const core = ctx.rest.position.clone();

    /* everything persistent is built up front (invisible) so pipelines compile before the drop */
    const column = makeColumn(fx, {
      radius: 0.84,
      core: '#C9D5F5',
      coreTop: '#F2D29A',
      edge: GOLD,
      accent: ORANGE,
      edgeBoost: 1.8,
      swirl: 1.3,
      speed: 5.5,
      intensity: 0.85,
      hot: 0.2,
      centre: 0.14,
      order: 23,
    });
    const inner = makeColumn(fx, {
      radius: 0.15,
      core: WHITE,
      coreTop: WHITE,
      edge: SILVER,
      accent: SILVER,
      edgeBoost: 1,
      swirl: -2.2,
      speed: 9,
      intensity: 1.7,
      hot: 1.0,
      centre: 0.25,
      order: 24,
    });
    const streaks = makeStreaks(fx, 1.05, ORANGE);
    const plate = makePlate(fx, ORANGE);
    const orb = makeKiOrb(fx);

    // rocks start brown-grey with a faint warm rim; they only catch real gold light at the eruption
    const glow = uniform(0.25);
    const glowCol = uniform(new THREE.Color(GOLD_PALE));
    const goldLin = new THREE.Color(GOLD);
    const rockMats = [ROCK_A, ROCK_B, ROCK_C].map((c) => rockMaterial(fx, c, glow, glowCol));
    const rocks: Rock[] = ROCK_LAYOUT.map((l, i) => {
      const a = (l.a * Math.PI) / 180;
      const { x, z, d } = placeRock(a, l.d, l.r, tableSlabs);
      const surface = Math.abs(x) > 1.72 ? 0.045 : 0;
      const ci = i % 3;
      const mesh = new THREE.Mesh(rockGeometry(l.r, i % 3 === 2 ? 2 : i % 2), rockMats[ci]!);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      const outer = new THREE.Group();
      outer.add(mesh);
      const startY = surface - l.r * 1.25;
      outer.position.set(x, startY, z);
      fx.add(outer);
      return {
        outer,
        inner: mesh,
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: (0.6 + Math.random() * 1.2) * (Math.random() < 0.5 ? -1 : 1),
        w: 2.2 + Math.random() * 1.6,
        ph: Math.random() * 6.28,
        k: 0.08 + Math.random() * 0.1,
        r: l.r,
        x,
        z,
        d,
        restY: surface + l.r * 0.5,
        startY,
        h: l.h,
        ts: 0.03 + i * 0.026 + Math.random() * 0.06,
        col: [ROCK_A, ROCK_B, ROCK_C][ci]!,
      };
    });

    /* per-frame: rock bob/spin, plate billboard, aura outline follows the slab (zero allocations) */
    const lift = { v: 0 };
    const bob = { v: 1 };
    const spinBoost = { v: 0 };
    const aura = { s: 1.02 };
    const auraFx = makeUltraAura(fx, 2.4);
    let auraMesh: THREE.Object3D | null = null;
    let clock = 0;
    fx.onUpdate((dt) => {
      clock += dt;
      for (let i = 0; i < rocks.length; i++) {
        const rk = rocks[i]!;
        rk.inner.position.y = Math.sin(clock * rk.w + rk.ph) * 0.035 * bob.v + lift.v * rk.k;
        rk.inner.rotateOnAxis(rk.axis, rk.spin * dt * (1 + spinBoost.v * 2.5));
      }
      plate.group.quaternion.copy(fx.camera.quaternion);
      orb.halo.quaternion.copy(fx.camera.quaternion);
      if (auraMesh) {
        slab.group.updateWorldMatrix(true, false);
        slab.group.matrixWorld.decompose(auraMesh.position, auraMesh.quaternion, auraMesh.scale);
        _fwd.set(0, 0, 1).applyQuaternion(auraMesh.quaternion);
        auraMesh.position.addScaledVector(_fwd, SLAB.D / 2 + 0.014);
        auraMesh.scale.multiplyScalar(aura.s);
      }
    });

    /* ── BEAT 1 · tremor ─────────────────────────────────────────────── */
    tl.call(() => {
      rig.breathing = 0.3;
      fx.sfx('mythic_rumble', { volume: 0.75 });
      fx.ambience(0.08, 0.5);
      // a wider, dimmer pin-spot that reads as a shaft of light (it flickers with the tremor below)
      fx.key({ color: '#D8E1FF', intensity: 0.3, angle: 0.22, duration: 0.45 });
      fx.pedestalGlow(SILVER, 2.2, 0.4);
      fx.shake(0.24);
      fx.light([PED_X, 1.5, PED_Z + 1.4], { color: SILVER, intensity: 7, attack: 0.5, duration: 0.35, distance: 8 });
      void fx.cameraTo(LOW, { duration: 0.85, ease: 'power2.inOut' });
      // silver sparks crawling up the drum and out of the table seams, hugging the pedestal
      fx.stream({
        rate: 180,
        duration: 0.66,
        count: 0,
        at: [PED_X, 0.05, PED_Z],
        ring: { radius: [0.9, 1.8] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.7, 1.7] },
        life: [0.55, 0.95],
        size: [0.04, 0.072],
        endScale: 0.55,
        color: [SILVER, WHITE, '#CBD6FF', GOLD_PALE],
        gravity: -2.6,
        drag: 0.6,
        shape: 'spark',
        stretch: 0.26,
        hot: 0.6,
        intensity: 4,
      });
      fx.stream({
        rate: 100,
        duration: 0.66,
        count: 0,
        at: [PED_X, 0.2, PED_Z],
        ring: { radius: [0.93, 0.97] },
        spread: [0.02, 0.09, 0.02],
        velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.35, 0.9] },
        life: [0.4, 0.7],
        size: [0.03, 0.05],
        endScale: 0.5,
        color: [WHITE, SILVER],
        gravity: -1.8,
        shape: 'spark',
        stretch: 0.22,
        intensity: 3.8,
      });
      // pebbles lifting with the rocks
      fx.stream({
        rate: 46,
        duration: 0.6,
        count: 0,
        at: [PED_X, 0.05, PED_Z],
        ring: { radius: [1.3, 2.6] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.25, 0.7] },
        life: [1.5, 2.0],
        size: [0.025, 0.06],
        endScale: 0.8,
        color: [ROCK_A, ROCK_B, ROCK_C, ROCK_DARK],
        gravity: -0.45,
        drag: 0.9,
        shape: 'shard',
        spin: [-5, 5],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 18,
        at: [PED_X, 0.08, PED_Z],
        ring: { radius: [1.32, 1.6] },
        velocity: { radial: [0.3, 0.9], dir: [0, 1, 0], cone: 0.5, speed: [0.05, 0.25] },
        life: [0.8, 1.2],
        size: [0.22, 0.42],
        endScale: 2.0,
        color: [DUST, DUST_DARK],
        drag: 1.8,
        gravity: -0.1,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.38,
      });
    }, [], 0);
    tl.call(() => fx.sfx(character.vfx.sfxKey || 'mythic_charge', { volume: 1 }), [], T_CHARGE);
    for (const [t, s] of [
      [0.17, 0.17],
      [0.33, 0.17],
      [0.47, 0.19],
    ] as const)
      tl.call(() => fx.shake(s), [], t);
    tl.call(() => fx.pedestalKick(10, 1.0), [], 0.28);
    // the pin-spot stutters with the tremor (power surging through the vault's circuits)
    for (const [t, k] of [
      [0.16, 0.12],
      [0.2, 0.36],
      [0.31, 0.16],
      [0.34, 0.42],
      [0.46, 0.2],
      [0.49, 0.34],
    ] as const)
      tl.call(() => fx.key({ intensity: k, duration: 0.03 }), [], t);

    // the table slabs chatter (tiny jolts, all finished before the eruption)
    tableSlabs.forEach((s, i) => {
      tl.call(() => fx.jolt(s.group, { height: 0.022, tilt: 0.035, duration: 0.3 }), [], 0.05 + ((i * 0.37) % 1) * 0.28);
    });

    // rocks tear out of the table, then float up and tumble
    for (const rk of rocks) {
      tl.call(() => {
        fx.burst({
          count: 6,
          at: [rk.x, rk.restY, rk.z],
          spread: [rk.r, 0.02, rk.r],
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.6, 1.8] },
          life: [0.4, 0.7],
          size: [0.02, 0.05],
          color: [rk.col, ROCK_DARK],
          gravity: 6,
          drag: 1,
          shape: 'shard',
          spin: [-9, 9],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: 3,
          at: [rk.x, rk.restY + 0.02, rk.z],
          spread: [rk.r * 0.8, 0.02, rk.r * 0.8],
          velocity: { dir: [0, 1, 0], cone: 1.3, speed: [0.15, 0.5] },
          life: [0.6, 1.0],
          size: [rk.r * 1.6, rk.r * 2.8],
          endScale: 1.8,
          color: [DUST, DUST_DARK],
          drag: 2,
          gravity: -0.15,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.45,
        });
        // faint stone fissures, clustered round the pedestal only
        if (rk.r >= 0.12 && rk.d < 2.2)
          fx.crack([rk.x, rk.restY - rk.r * 0.5 + 0.004, rk.z], { radius: rk.r * 1.8, color: FISSURE, intensity: 0.6, duration: 0.9, scale: 3.5 });
      }, [], rk.ts);
      tl.fromTo(
        rk.outer.position,
        { y: rk.startY },
        { y: rk.restY + rk.r * 0.9, duration: 0.14, ease: 'power2.out', immediateRender: false },
        rk.ts,
      );
      tl.to(rk.outer.position, { y: rk.restY + rk.h, duration: 0.95 + rk.r, ease: 'sine.inOut' }, rk.ts + 0.14);
      // blown outward a touch by the eruption
      tl.to(
        rk.outer.position,
        { x: PED_X + (rk.x - PED_X) * 1.08, z: PED_Z + (rk.z - PED_Z) * 1.08, duration: 0.6, ease: 'power2.out' },
        T_ERUPT,
      );
    }

    // the plate wakes up and starts counting
    tl.to(plate.env, { value: 1, duration: 0.06 }, T_PLATE);
    tl.to(plate.mesh.scale, { y: 1, duration: 0.14, ease: 'back.out(2.2)' }, T_PLATE);
    tl.to(plate.wipe, { value: 1, duration: 0.24, ease: 'power2.out' }, T_PLATE + 0.04);
    tl.to(plate.value, { value: 2480, duration: 0.5, ease: 'power2.in' }, T_PLATE + 0.12);

    /* ── ka-me-ha-me: the ki orb cupped at the hip swells in four beats and is drawn back ─────── */
    tl.to(orb.env, { value: 1, duration: 0.06 }, T_KA[0]);
    tl.to(orb.group.position, { x: ORB_BACK.x, y: ORB_BACK.y, z: ORB_BACK.z, duration: T_THRUST - T_KA[0], ease: 'sine.inOut' }, T_KA[0]);
    T_KA.forEach((t, i) => {
      const s = 0.07 + i * 0.045;
      tl.to(orb.group.scale, { x: s, y: s, z: s, duration: 0.09, ease: 'back.out(3)' }, t);
      tl.call(() => {
        const at = orb.group.position.clone();
        // a ring of cyan sparks sucked into the cupped hands
        fx.burst({
          count: 12 + i * 3,
          at,
          ring: { radius: [0.3, 0.5], axis: 'z' },
          velocity: { radial: [-2.6, -1.8] },
          life: [0.13, 0.18],
          size: [0.014, 0.026],
          color: [KAME, KAME_CORE, WHITE],
          shape: 'spark',
          stretch: 0.04,
          intensity: 3.2,
        });
        fx.light(at, { color: KAME, intensity: 3 + i * 2.2, duration: 0.16, distance: 4 });
      }, [], t);
    });

    /* ── inhale ──────────────────────────────────────────────────────── */
    tl.call(() => {
      // the vault's energy is sucked into the orb (a camera-facing ring converging on the hands)
      fx.burst({
        count: 90,
        at: orb.group.position.clone(),
        ring: { radius: [1.3, 1.9], axis: 'z' },
        spread: [0.05, 0.05, 0.25],
        velocity: { radial: [-5.6, -4.4] },
        life: [0.26, 0.32],
        size: [0.018, 0.036],
        color: [SILVER, WHITE, KAME, GOLD_PALE],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_CONVERGE);
    tl.call(() => {
      fx.key({ intensity: 0.12, duration: 0.12 });
      fx.post('exposure', 0.82, 0.12);
      fx.fov(-3);
      fx.pedestalGlow(WHITE, 3.5, 0.12);
      fx.crack(top, { radius: 0.9, color: SILVER, intensity: 1.8, duration: 0.5, scale: 4.2 });
      // the compressed orb is the only light left in the vault
      fx.light(ORB_BACK, { color: KAME, intensity: 9, attack: 0.1, duration: 0.08, distance: 5 });
    }, [], T_INHALE);
    // the orb compresses to a white-hot pearl…
    tl.to(orb.group.scale, { x: 0.12, y: 0.12, z: 0.12, duration: 0.08, ease: 'power3.in' }, T_INHALE);
    tl.to(orb.heat, { value: 1, duration: 0.08 }, T_INHALE);
    // …the hands thrust it into the axis (a cyan smear behind it)…
    tl.to(orb.group.position, { x: ORB_FIRE.x, y: ORB_FIRE.y, z: ORB_FIRE.z, duration: 0.05, ease: 'power3.in' }, T_THRUST);
    tl.call(() => {
      fx.slash([(ORB_BACK.x + ORB_FIRE.x) / 2, (ORB_BACK.y + ORB_FIRE.y) / 2, (ORB_BACK.z + ORB_FIRE.z) / 2], {
        angle: Math.atan2(ORB_FIRE.y - ORB_BACK.y, ORB_FIRE.x - ORB_BACK.x),
        length: 0.75,
        width: 0.1,
        color: KAME,
        duration: 0.14,
        intensity: 3,
        facing: 'camera',
      });
    }, [], T_THRUST);
    // …and "HA!": the orb bursts and fires straight up (the column swallows the beam a beat later)
    tl.to(orb.group.scale, { x: 0.42, y: 0.42, z: 0.42, duration: 0.06, ease: 'power2.out' }, T_ERUPT);
    tl.to(orb.env, { value: 0, duration: 0.09 }, T_ERUPT + 0.02);
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.45, rate: 0.8 });
      fx.beam(ORB_FIRE, [PED_X, COL_H, PED_Z], { color: KAME, width: 0.55, duration: 0.26, attack: 0.03, intensity: 6 });
      fx.sphere(ORB_FIRE, { mode: 'shell', radius: 1.3, duration: 0.28, color: KAME, intensity: 1.2 });
    }, [], T_ERUPT);
    tl.call(() => fx.remove(orb.group), [], T_ERUPT + 0.12);

    /* ── BEAT 2 · eruption ───────────────────────────────────────────── */
    let sheath: ReturnType<typeof fx.pillar> | null = null;
    tl.call(() => {
      fx.sfx('vfx_impact', { volume: 0.9, rate: 0.85 });
      fx.flash('#EAF6FF', 0.34, 0.12);
      fx.hitStop(0.06, 0.05);
      fx.shake(0.55);
      fx.fov(8);
      fx.post('exposure', 1, 0.2);
      // the vault stays dark: the column must pop against black walls, not a beige fog
      fx.ambience(0.1, 0.12);
      fx.haze(GOLD, 0.28, 0.9);
      fx.key({ color: '#FFF7EA', intensity: 1.2, angle: 0.34, duration: 0.08 });
      fx.pedestalGlow(GOLD, 5, 0.1);
      fx.pedestalKick(18, 1.4);
      fx.light([PED_X, 1.3, PED_Z + 0.3], { color: '#FFE0A8', intensity: 18, duration: 0.9, distance: 7, ease: 'power2.in' });
      void fx.cameraTo(RISE, { duration: 0.85, ease: 'power2.out' });
      sheath = fx.pillar(top, { color: SILVER_BODY, radius: 1.15, height: COL_H, duration: 0.95, intensity: 0.3, swirl: 1.5 });
      fx.crack(top, { radius: 1.2, color: GOLD, intensity: 2.2, duration: 1.4, scale: 3.6 });
      fx.shockwave([PED_X, 0.31, PED_Z], { color: SILVER, radius: 5.2, duration: 0.6, thickness: 0.05, intensity: 2.5 });
      fx.shockwave([PED_X, 0.02, PED_Z], { color: GOLD, radius: 7, duration: 0.8, thickness: 0.04, intensity: 2.2 });
      // base blast + geyser
      fx.burst({
        count: 90,
        at: top,
        ring: { radius: [0.7, 0.9] },
        velocity: { radial: [3, 7], dir: [0, 1, 0], cone: 0.4, speed: [0.5, 2] },
        life: [0.3, 0.6],
        size: [0.03, 0.06],
        color: [SILVER, GOLD, WHITE],
        drag: 2.5,
        gravity: 4,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.9,
        intensity: 3,
      });
      fx.burst({
        count: 80,
        at: top,
        spread: [0.6, 0.05, 0.6],
        velocity: { dir: [0, 1, 0], cone: 0.1, speed: [6, 13] },
        life: [0.35, 0.7],
        size: [0.025, 0.05],
        color: [WHITE, SILVER, GOLD],
        drag: 1.2,
        gravity: -2,
        shape: 'spark',
        stretch: 0.12,
        hot: 1,
        intensity: 3.5,
      });
      // debris + dust blown off the table
      fx.burst({
        count: 34,
        at: [PED_X, 0.15, PED_Z],
        ring: { radius: [1.0, 1.4] },
        velocity: { radial: [2, 4.5], dir: [0, 1, 0], cone: 0.6, speed: [1.5, 3.5] },
        life: [0.5, 0.9],
        size: [0.03, 0.07],
        color: [ROCK_A, ROCK_B, ROCK_DARK],
        gravity: 7,
        drag: 1,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 1,
      });
      fx.burst({
        count: 26,
        at: [PED_X, 0.08, PED_Z],
        ring: { radius: [1.3, 1.6] },
        velocity: { radial: [1.5, 3.5] },
        life: [0.6, 1.0],
        size: [0.3, 0.6],
        endScale: 2.2,
        color: [DUST, DUST_DARK],
        drag: 2.5,
        gravity: -0.1,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.42,
      });
      // sustained: sparks racing up inside the column + embers spiralling round it
      fx.stream({
        rate: 90,
        duration: T_COLLAPSE - T_ERUPT,
        count: 0,
        at: top,
        ring: { radius: [0.15, 0.85] },
        velocity: { dir: [0, 1, 0], cone: 0.08, speed: [3, 7] },
        life: [0.4, 0.8],
        size: [0.02, 0.04],
        color: [SILVER, WHITE, GOLD, GOLD, ORANGE],
        gravity: -3,
        shape: 'spark',
        stretch: 0.1,
        hot: 0.7,
        intensity: 3,
      });
      fx.stream({
        rate: 48,
        duration: T_COLLAPSE - T_ERUPT,
        count: 0,
        at: [PED_X, 1.2, PED_Z],
        ring: { radius: [1.05, 1.45] },
        spread: [0.02, 0.9, 0.02],
        velocity: { swirl: [1.2, 2.2], dir: [0, 1, 0], cone: 0.2, speed: [0.4, 0.9] },
        life: [0.5, 0.9],
        size: [0.016, 0.03],
        color: [GOLD, ORANGE, GOLD_PALE],
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_ERUPT);
    // the table slabs jump with the eruption (closer ones first, harder)
    tableSlabs.forEach((s) => {
      const dist = Math.hypot(s.group.position.x - PED_X, s.group.position.z - PED_Z);
      tl.call(
        () => fx.jolt(s.group, { height: Math.max(0.06, 0.17 - dist * 0.012), tilt: 0.1, duration: 0.55 }),
        [],
        T_ERUPT + Math.min(0.1, dist * 0.012),
      );
    });
    // the column shoots up
    tl.to(column.env, { value: 1, duration: 0.04 }, T_ERUPT);
    tl.to(inner.env, { value: 1, duration: 0.04 }, T_ERUPT);
    tl.to(column.rise, { value: 1.15, duration: 0.22, ease: 'expo.out' }, T_ERUPT);
    tl.to(inner.rise, { value: 1.15, duration: 0.16, ease: 'expo.out' }, T_ERUPT);
    tl.to(column.mesh.scale, { x: 1, z: 1, duration: 0.18, ease: 'back.out(2)' }, T_ERUPT);
    tl.to(inner.mesh.scale, { x: 1, z: 1, duration: 0.14, ease: 'back.out(2)' }, T_ERUPT);
    tl.set(streaks.env, { value: 1 }, T_ERUPT);
    tl.set(streaks.seed, { value: 2.3 }, T_ERUPT);
    tl.fromTo(streaks.burst, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_ERUPT);
    tl.to(glow, { value: 0.75, duration: 0.1 }, T_ERUPT);
    tl.to(glowCol.value, { r: goldLin.r, g: goldLin.g, b: goldLin.b, duration: 0.25 }, T_ERUPT);
    tl.to(lift, { v: 1.3, duration: 0.1, ease: 'power2.out' }, T_ERUPT);
    tl.to(lift, { v: 0, duration: 0.4, ease: 'sine.inOut' }, T_ERUPT + 0.1);
    tl.to(spinBoost, { v: 1, duration: 0.1 }, T_ERUPT);
    tl.to(spinBoost, { v: 0.3, duration: 0.5 }, T_ERUPT + 0.1);
    tl.to(plate.value, { value: 5250, duration: 0.12, ease: 'power3.out' }, T_ERUPT);
    tl.to(plate.value, { value: 8001, duration: 0.08, ease: 'power2.in' }, T_OVER - 0.08);

    /* ── the aura breathes three times ───────────────────────────────── */
    PULSES.forEach((tp, i) => {
      const last = i === PULSES.length - 1;
      tl.call(() => {
        fx.shockwave([PED_X, 0.31, PED_Z], {
          color: i === 1 ? SILVER : GOLD,
          radius: 3 + i * 0.7,
          duration: 0.5,
          thickness: 0.06,
          intensity: 3,
        });
        fx.shockwave([PED_X, 0.02, PED_Z], { color: i === 1 ? GOLD : SILVER, radius: 4.5 + i, duration: 0.65, thickness: 0.04, intensity: 2 });
        // the last breath pushes a (small) ring out of the core; it is gone before the held breath
        if (last) fx.shockwave(core, { color: GOLD_PALE, radius: 2.2, duration: 0.24, thickness: 0.035, facing: 'camera', intensity: 1.6 });
        fx.light([PED_X, 0.9, PED_Z + 1.1], { color: i === 1 ? SILVER : GOLD, intensity: 12 + i * 4, duration: 0.3 });
        fx.shake(0.18 + i * 0.05);
        fx.fov(2.5);
        fx.pedestalKick(8, 0.8);
        fx.key({ intensity: 1.4, duration: 0.05 });
        fx.haze(i === 1 ? SILVER : GOLD, 0.12, 0.5);
        fx.burst({
          count: 22,
          at: [PED_X, 0.08, PED_Z],
          ring: { radius: [1.3, 1.6] },
          velocity: { radial: [1.8, 3.6] },
          life: [0.5, 0.8],
          size: [0.25, 0.45],
          endScale: 2,
          color: [DUST, DUST_DARK],
          drag: 2.6,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.36,
        });
        fx.burst({
          count: 30,
          at: top,
          spread: [0.7, 0.05, 0.7],
          velocity: { dir: [0, 1, 0], cone: 0.06, speed: [9, 15] },
          life: [0.3, 0.5],
          size: [0.025, 0.045],
          color: [WHITE, SILVER, GOLD, GOLD],
          shape: 'spark',
          stretch: 0.2,
          hot: 1,
          intensity: 3.5,
        });
        // ~10 % electric-blue sparks: Goku's blue as an accent, not a wash
        fx.burst({
          count: 5,
          at: top,
          spread: [0.8, 0.05, 0.8],
          velocity: { dir: [0, 1, 0], cone: 0.08, speed: [7, 12] },
          life: [0.25, 0.45],
          size: [0.025, 0.04],
          color: [BLUE, BLUE_HOT],
          shape: 'spark',
          stretch: 0.2,
          hot: 0.4,
          intensity: 4.5,
        });
        // blue crackles licking the column (camera side)
        for (let k = 0; k < 3; k++) {
          const a = Math.PI / 2 + (k - 1) * 0.75 + (Math.random() - 0.5) * 0.5;
          const y0 = 0.55 + Math.random() * 1.4;
          const a2 = a + (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.3);
          fx.bolt(
            [PED_X + Math.cos(a) * 0.95, y0, PED_Z + Math.sin(a) * 0.95],
            [PED_X + Math.cos(a2) * 1.12, y0 + 0.45 + Math.random() * 0.5, PED_Z + Math.sin(a2) * 1.12],
            { color: BLUE, segments: 8, jitter: 0.2, branches: 1, duration: 0.2, width: 0.022, intensity: 5 },
          );
        }
      }, [], tp);
      tl.call(() => fx.key({ intensity: 1.1, duration: 0.2 }), [], tp + 0.07);
      tl.to(column.breathe, { value: 0.35, duration: 0.06, ease: 'power2.out' }, tp);
      tl.to(column.breathe, { value: 0.06, duration: 0.3, ease: 'sine.inOut' }, tp + 0.06);
      tl.to(column.mesh.scale, { x: 1.13, z: 1.13, duration: 0.07, ease: 'power2.out' }, tp);
      tl.to(column.mesh.scale, { x: 1, z: 1, duration: 0.3, ease: 'sine.inOut' }, tp + 0.07);
      tl.to(lift, { v: 1, duration: 0.08, ease: 'power2.out' }, tp);
      tl.to(lift, { v: 0, duration: 0.32, ease: 'sine.inOut' }, tp + 0.08);
      tl.set(streaks.seed, { value: 5.7 + i * 11.3 }, tp);
      tl.fromTo(streaks.burst, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, tp);
    });

    // è più di ottomila! (08001, orange, label call-out) — then the readout overloads and breaks on pulse 2
    tl.to(plate.flare, { value: 2.5, duration: 0.04 }, T_OVER);
    tl.to(plate.flare, { value: 0, duration: 0.2 }, T_OVER + 0.04);
    tl.to(plate.mesh.scale, { x: 1.1, y: 1.1, duration: 0.05, ease: 'power2.out' }, T_OVER);
    tl.to(plate.mesh.scale, { x: 1, y: 1, duration: 0.18, ease: 'power2.out' }, T_OVER + 0.05);
    tl.set(plate.glitch, { value: 1 }, T_GLITCH);
    tl.to(plate.crack, { value: 1, duration: 0.06 }, T_GLITCH + 0.02);
    for (let k = 0; k < 5; k++)
      tl.to(plate.group.position, { x: PLATE_X + (k % 2 ? -0.03 : 0.03), y: PLATE_Y + (k % 2 ? 0.014 : -0.014), duration: 0.016, ease: 'none' }, T_GLITCH + 0.02 + k * 0.016);
    tl.call(() => {
      const at = plate.group.position.clone();
      fx.remove(plate.group);
      fx.sfx('mythic_glass', { volume: 0.42, rate: 1.1 });
      fx.shockwave(at, { color: ORANGE, radius: 1.2, duration: 0.24, thickness: 0.05, facing: 'camera', intensity: 3 });
      // short-lived debris thrown away from the column (out of frame well before the reveal)
      fx.burst({
        count: 40,
        at,
        spread: [0.6, 0.28, 0.03],
        velocity: { dir: [1, 0.25, 0.25], cone: 0.8, speed: [2.5, 5.5] },
        life: [0.35, 0.55],
        size: [0.05, 0.11],
        color: ['#2A2C31', '#4A4D55', '#8A8E98'],
        gravity: 9,
        drag: 0.6,
        shape: 'shard',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 1,
      });
      fx.burst({
        count: 30,
        at,
        spread: [0.6, 0.28, 0.03],
        velocity: { dir: [1, 0.3, 0.3], cone: 0.9, speed: [2, 5.5] },
        life: [0.2, 0.4],
        size: [0.025, 0.055],
        color: [ORANGE, GOLD_PALE, WHITE],
        gravity: 6,
        drag: 1.5,
        shape: 'square',
        spin: [-10, 10],
        hot: 0.6,
        intensity: 3,
      });
    }, [], T_SHATTER);

    /* ── held breath (pulse 3 dies away) → BEAT 3 · calm control ─────────── */
    tl.to(column.env, { value: 0.7, duration: 0.12, ease: 'sine.inOut' }, PULSES[2] + 0.1);
    tl.call(() => fx.key({ intensity: 0.8, duration: 0.15 }), [], PULSES[2] + 0.1);
    reveal(ctx, tl, T_REVEAL);
    // rises face-tipped towards the lens and levels out (keeps the glass from mirroring the bright vault ceiling
    // while the camera is still low), slow and steady
    enterFrom(ctx, tl, T_REVEAL, { offset: [0, -0.95, 0], rot: [0.2, 0, 0], scale: 0.9, duration: T_SETTLE - T_REVEAL, ease: 'power2.out' });
    tl.call(() => {
      // crane up early so the slab is seen from above while it rises (crisp portrait, no ceiling glare on the glass)
      void fx.cameraTo(CROWN, { duration: 0.7, ease: 'power2.inOut' });
      fx.post('saturation', 1, 0.3);
      slab.pulse(1.8, 0.7);
      auraFx.mesh.visible = true;
      auraMesh = auraFx.mesh;
    }, [], T_REVEAL);
    // Ultra Instinct: a calm silver flame aura hugging the slab (rim only); it flares once with the silver flash
    // and is gone by 2.30, so the last beat leaves the portrait clean
    tl.to(auraFx.opacity, { value: 0.6, duration: 0.25, ease: 'power2.out' }, T_REVEAL);
    tl.fromTo(auraFx.lick, { value: 0.4 }, { value: 1, duration: 0.35, ease: 'sine.out', immediateRender: false }, T_REVEAL);
    tl.to(auraFx.opacity, { value: 1, duration: 0.05 }, T_FLASH);
    tl.to(auraFx.lick, { value: 1.6, duration: 0.08, ease: 'power2.out' }, T_FLASH);
    tl.to(aura, { s: 1.1, duration: 0.4, ease: 'power2.out' }, T_FLASH);
    tl.to(auraFx.opacity, { value: 0, duration: 0.24, ease: 'power2.out' }, T_FLASH + 0.05);
    tl.call(() => {
      auraMesh = null;
      fx.remove(auraFx.mesh);
    }, [], T_FLASH + 0.32);
    // the column quiets to a translucent veil so Goku reads crisply inside it; the key turns a cool, calm silver
    tl.to(column.env, { value: 0.22, duration: 0.2, ease: 'sine.inOut' }, T_CALM);
    tl.to(inner.env, { value: 0.1, duration: 0.2, ease: 'sine.inOut' }, T_CALM);
    tl.call(() => {
      fx.key({ color: '#E6ECFF', intensity: 1.0, duration: 0.3 });
      fx.haze(SILVER, 0.08, 0.5);
      // heat-haze motes drifting up round the silhouette (spawned just behind the slab plane: only the ones
      // outside the silhouette show)
      fx.stream({
        rate: 46,
        duration: T_COLLAPSE - T_CALM,
        count: 0,
        at: [core.x, core.y, core.z - 0.12],
        ring: { radius: [0.62, 0.98], axis: 'z' },
        velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.25, 0.6] },
        life: [0.4, 0.7],
        size: [0.012, 0.022],
        endScale: 0.4,
        color: [UI_SILVER, WHITE, UI_TIP],
        drag: 0.5,
        gravity: -0.4,
        shape: 'spark',
        stretch: 0.12,
        intensity: 2.2,
      });
    }, [], T_CALM);
    tl.to(spinBoost, { v: 0, duration: 0.3 }, T_CALM);

    // collapse: a short brighten, pinch to a hairline…
    tl.to(column.breathe, { value: 0.6, duration: 0.08 }, T_COLLAPSE - 0.08);
    tl.to(column.env, { value: 0.65, duration: 0.08 }, T_COLLAPSE - 0.08);
    tl.to(column.mesh.scale, { x: 0.025, z: 0.025, duration: 0.09, ease: 'expo.in' }, T_COLLAPSE);
    tl.to(inner.mesh.scale, { x: 0.03, z: 0.03, duration: 0.08, ease: 'expo.in' }, T_COLLAPSE);
    tl.set(streaks.env, { value: 0 }, T_COLLAPSE);
    tl.call(() => {
      if (sheath) {
        const h = sheath;
        fx.tween(h.object.scale, { x: 0.02, z: 0.02, duration: 0.09, ease: 'expo.in', overwrite: 'auto', onComplete: () => h.dispose() });
      }
      fx.burst({
        count: 90,
        at: [PED_X, 1.3, PED_Z],
        ring: { radius: [1.3, 1.8] },
        spread: [0.05, 0.9, 0.05],
        velocity: { radial: [-9, -6] },
        life: [0.16, 0.22],
        size: [0.02, 0.04],
        color: [SILVER, WHITE, GOLD],
        shape: 'spark',
        stretch: 0.06,
        intensity: 3.2,
      });
      fx.key({ intensity: 0.5, duration: 0.08 });
    }, [], T_COLLAPSE);
    // …and release a VERTICAL silver flash: fat beams above and below the slab + a hairline cut through the axis
    tl.to(column.env, { value: 0, duration: 0.1 }, T_FLASH);
    tl.to(inner.env, { value: 0, duration: 0.08 }, T_FLASH);
    tl.call(() => {
      fx.hitStop(0.05, 0.06);
      fx.flash(SILVER, 0.13, 0.1);
      fx.beam([PED_X, core.y + SLAB.H / 2 + 0.04, PED_Z], [PED_X, COL_H + 0.3, PED_Z], { color: SILVER, width: 0.24, duration: 0.3, attack: 0.02, intensity: 8.5 });
      fx.beam([PED_X, PEDESTAL.discTopY, PED_Z], [PED_X, core.y - SLAB.H / 2 - 0.02, PED_Z], { color: SILVER, width: 0.18, duration: 0.24, attack: 0.02, intensity: 8 });
      // camera-facing hairline behind the slab, running the full height of the frame
      fx.slash([PED_X, core.y + 0.4, PED_Z - 0.32], { angle: Math.PI / 2, length: 6, width: 0.05, color: SILVER, duration: 0.34, intensity: 4, facing: 'camera' });
      fx.shockwave([PED_X, 0.31, PED_Z], { color: GOLD_PALE, radius: 3.4, duration: 0.45, thickness: 0.05, intensity: 2 });
      fx.light(core, { color: SILVER, intensity: 14, duration: 0.4 });
      fx.shake(0.32);
      fx.fov(4);
      fx.haze(SILVER, 0.18, 0.7);
      fx.ambience(0.26, 0.5);
      fx.key({ color: '#FFF1DC', intensity: 0.95, angle: 0.25, duration: 0.35 });
      fx.pedestalGlow(GOLD, 2.6, 0.4);
      slab.pulse(2.6, 1.0);
      // embers drifting down through the dissolving light (behind the slab, never across the portrait)
      fx.burst({
        count: 32,
        at: [PED_X, 2.7, PED_Z - 0.45],
        spread: [1.6, 0.6, 0.25],
        velocity: { dir: [0, -1, 0], cone: 0.6, speed: [0.1, 0.4] },
        life: [0.8, 1.3],
        size: [0.015, 0.03],
        color: [GOLD, ORANGE, SILVER, BLUE],
        gravity: 1.2,
        drag: 1.5,
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_FLASH);
    tl.call(() => slab.sweep(0.75, 2.0), [], T_FLASH + 0.1);
    tl.to(glow, { value: 0.25, duration: 0.3 }, T_FLASH);
    tl.to(bob, { v: 0, duration: 0.1 }, T_FLASH);
    tl.call(() => {
      fx.remove(column.mesh);
      fx.remove(inner.mesh);
      fx.remove(streaks.mesh);
    }, [], T_FLASH + 0.14);

    // the rocks drop and crumble on the table
    let landed = false;
    for (const rk of rocks) {
      const tDrop = T_FLASH + Math.random() * 0.07;
      const fall = Math.sqrt((2 * (rk.h + rk.r * 0.4)) / G);
      tl.to(rk.outer.position, { y: rk.restY, duration: fall, ease: 'power2.in' }, tDrop);
      tl.call(() => {
        fx.remove(rk.outer);
        if (!landed) {
          landed = true;
          fx.sfx('vfx_impact', { volume: 0.32, rate: 1.25 });
        }
        fx.burst({
          count: 12,
          at: [rk.x, rk.restY, rk.z],
          spread: rk.r * 0.6,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.8, 2.2] },
          life: [0.4, 0.7],
          size: [rk.r * 0.25, rk.r * 0.5],
          color: [rk.col, ROCK_DARK],
          gravity: 9,
          drag: 1,
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: 4,
          at: [rk.x, rk.restY, rk.z],
          spread: rk.r * 0.5,
          velocity: { dir: [0, 1, 0], cone: 1.4, speed: [0.3, 0.8] },
          life: [0.5, 0.9],
          size: [rk.r * 1.6, rk.r * 3],
          endScale: 2,
          color: [DUST, DUST_DARK],
          gravity: -0.2,
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.5,
        });
      }, [], tDrop + fall);
    }

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default ultraSurge;
