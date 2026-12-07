import * as THREE from 'three/webgpu';
import {
  float,
  vec3,
  uv,
  uniform,
  color,
  abs,
  length,
  atan,
  sin,
  fract,
  smoothstep,
  step,
  dot,
  instancedBufferAttribute,
  attribute,
  positionWorld,
  positionLocal,
  normalView,
  positionViewDirection,
  time,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { SLAB, panelBounds } from '../../engine/layout';
import { reveal, enterFrom, settle, mixHex } from '../choreo';

/**
 * PORTA DEL TESORO // GATE OF BABYLON — Gilgamesh (Fate). ~2.61 s (+0.45 s director prelude).
 *
 * 0.00  The vault is the lock. A small golden key (crimson gem in the bow) drops out of the dark
 *       and plunges into the centre of the pedestal; the camera cranes back and tilts up towards
 *       the empty air above the table.
 * 0.19  The key turns a quarter (the bow swings edge-on) — servo clunk, sparks, a ring on the disc.
 * 0.30  UNLOCK: a thread of gold shoots from the keyhole and the King's own gate (the largest)
 *       ripples open at its end; then ten more golden portals bloom in a fast cascade across the
 *       vault, each one opening like a disturbed pool of liquid gold — a hot ripple racing to the
 *       rim, a warped surface settling into slow crimson-troughed waves and a turning vault-dial.
 *       Every gate pushes a weapon out tip-first (swords, spears, greatswords: faceted gold-steel,
 *       crimson fullers, a hot collar of light where the metal crosses the portal surface).
 * 0.72  THE VOLLEY: one after another, accelerating, each blade twitches back and is fired into
 *       the table around the pedestal — motion streak, a gold ripple on the stone, a flare ring,
 *       sparks, glowing chips, dust, crimson embers; the blade stands quivering and the nearest
 *       table slab hops. Two gates reload and fire again.
 * 0.90  A last, high gate opens off to the right; a GREAT blade slides out, slowly, insolently…
 * 1.50  …and is dropped beside the throne: hit-stop, crimson-gold fissures, the whole wall of
 *       gates shivers, every slab on the table jumps. The giant blade stands leaning at the King's
 *       right hand, the others in a crown around the pedestal.
 * 1.56  ENKIDU: four Chains of Heaven lance out of the King's gate, spearheads first, and bite into
 *       the stone around the pedestal (gold ripples, chips, a taut twang): a dais of chains.
 * 1.68  EA: the King's gate swells and winds into the crimson spiral of Enuma Elish — three
 *       counter-rotating drums of red glyph-lines, spiral arms and a crimson wind sucked into a dark
 *       eye; the key light turns to gold; the camera drops to a low worshipping angle. The slab
 *       descends out of the eye, between the chains, in a following gold ghost.
 * 1.90  The crown of blades BOWS to its king; the chains tear out of the stone and reel back into the
 *       spiral; the treasury takes the blades back: each sinks into the table through a gold ripple,
 *       the giant one last. The gates fold shut, outermost first; the King's gate snaps shut last
 *       (a finger snap); the camera rises to present the King.
 * 2.30  The slab touches its rest: gold ring on the pedestal, crimson embers drifting up at its
 *       flanks only (nothing crosses the portrait in the last beat). Settle.
 */

type V3 = readonly [number, number, number];
type Kind = 'sword' | 'spear' | 'great';

/* ── camera ─────────────────────────────────────────────────────────────── */
/** Crane back / tilt up: the air above the table fills with gates (top row kept under the title card). */
const WIDE: CameraPose = { position: [0, 2.3, 5.7], target: [0, 1.95, -1.1], fov: 48 };
/** Slow push during the second half of the volley. */
const PUSH: CameraPose = { position: [0, 2.15, 5.3], target: [0, 1.9, -1.1], fov: 46 };
/** Low, worshipping angle for the descent. */
const REGAL: CameraPose = { position: [0, 1.32, 4.9], target: [0, 2.14, -1.0], fov: 45 };
/**
 * Presentation pose for the touchdown: above the slab, so the clearcoat glass reflects the dark
 * floor of the room instead of the bright ceiling (from the low 'mythic' pose that reflection lays a
 * milky veil over a bright gold portrait).
 */
const PRESENT: CameraPose = { position: [0, 2.62, 4.75], target: [0, 1.46, -0.55], fov: 40 };

/* ── gates (offsets from the slab rest centre (0, 1.42, -0.55)) ─────────── */
const C = 0; // the King's own gate (the slab comes out of it) — the largest
const T = 1; // the high gate of the great blade, off-axis so its fall never crosses gate C
const GATES: readonly { off: V3; r: number; open: number }[] = [
  { off: [0, 0.88, -0.95], r: 0.6, open: 0.31 },
  { off: [3.1, 2.43, -2.75], r: 0.5, open: 0.9 },
  { off: [-1.5, 0.66, -1.07], r: 0.44, open: 0.35 },
  { off: [1.42, 0.74, -1.15], r: 0.4, open: 0.372 },
  { off: [-2.65, 1.2, -1.5], r: 0.47, open: 0.394 },
  { off: [3.0, 0.08, -0.9], r: 0.36, open: 0.416 },
  { off: [-1.3, 1.43, -1.75], r: 0.34, open: 0.438 },
  { off: [1.2, 1.48, -1.8], r: 0.42, open: 0.46 },
  { off: [-3.75, 0.56, -1.25], r: 0.4, open: 0.482 },
  { off: [4.15, 0.93, -1.5], r: 0.46, open: 0.504 },
  { off: [-3.35, 1.78, -2.15], r: 0.32, open: 0.526 },
  { off: [3.55, 1.63, -2.05], r: 0.3, open: 0.548 },
];

/** The volley: gate, weapon, impact point (x, z offsets from the pedestal centre), launch time. */
const VOLLEY: readonly { gate: number; kind: Kind; hit: readonly [number, number]; launch: number; scale?: number }[] = [
  { gate: 2, kind: 'sword', hit: [-1.55, -0.7], launch: 0.72 },
  { gate: 3, kind: 'spear', hit: [1.6, -0.45], launch: 0.78 },
  { gate: 4, kind: 'great', hit: [-1.9, 0.25], launch: 0.84 },
  { gate: 5, kind: 'sword', hit: [1.8, -0.05], launch: 0.895 },
  { gate: 6, kind: 'spear', hit: [-0.9, -1.75], launch: 0.945 },
  { gate: 7, kind: 'sword', hit: [0.6, -1.8], launch: 0.995 },
  { gate: 8, kind: 'spear', hit: [-2.25, 0.62], launch: 1.04 },
  { gate: 9, kind: 'great', hit: [2.2, 0.6], launch: 1.085 },
  { gate: 10, kind: 'sword', hit: [-1.45, -1.5], launch: 1.13 },
  { gate: 11, kind: 'sword', hit: [1.2, -1.05], launch: 1.175 },
  { gate: 2, kind: 'spear', hit: [-1.75, -0.18], launch: 1.255 },
  { gate: 3, kind: 'great', hit: [-0.3, -1.95], launch: 1.325 },
  { gate: T, kind: 'great', hit: [1.6, -1.6], launch: 1.38, scale: 2.0 },
];
const BIG = VOLLEY.length - 1;

/**
 * Enkidu, the Chains of Heaven: anchor on the King's gate (world x/y offset from its centre, inside
 * its rim) → stake in the stone (x/z offset from the pedestal centre). The two front chains frame the
 * descending slab without ever crossing it; the back ones run down behind it.
 */
const CHAINS: readonly { a: readonly [number, number]; stake: readonly [number, number] }[] = [
  { a: [-0.4, -0.26], stake: [-1.38, 0.7] },
  { a: [0.4, -0.26], stake: [1.4, 0.66] },
  { a: [-0.38, 0.28], stake: [-1.22, -0.95] },
  { a: [0.38, 0.28], stake: [1.45, -0.85] },
];
const T_CHAIN = 1.56;
const CHAIN_FLIGHT = 0.09;
const T_UNCHAIN = 1.94;
/** Link pitch, links per chain, spearhead length. */
const LINK = 0.082;
const MAXL = 36;
const HEAD_LEN = 0.24;

const T_UNLOCK = 0.3;
const T_SWELL = 1.68;
const T_DESCEND = 1.74;
const T_LAND = 2.3;
const T_CLEAR = 2.4;

/**
 * Height of the visible table surface at (x, z): the bevelled basalt top sits at ~0.03-0.037,
 * the travertine panels and the centre plaque are raised above it. Ground-level effects must sit
 * on top of it or the depth test swallows them.
 */
function surfaceY(x: number, z: number): number {
  if (Math.abs(x) <= 1.36 && Math.abs(z - 1.95) <= 0.53) return 0.045;
  for (const p of [0, 1] as const) {
    const b = panelBounds(p);
    if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return 0.054;
  }
  return 0.037;
}

/* ── scratch (module level, allocation-free per-frame code) ─────────────── */
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _cd = new THREE.Vector3();
const _ct = new THREE.Vector3();
const _cs = new THREE.Vector3();
const _cf = new THREE.Vector3();
const _cp = new THREE.Vector3();
const _qc = new THREE.Quaternion();
const Q_QUARTER = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.PI / 2);
const ONE = new THREE.Vector3(1, 1, 1);
const TINY = new THREE.Vector3(1e-5, 1e-5, 1e-5);

/* ── geometry helpers (tip at the origin, weapon along +Y) ──────────────── */
function facet(g: THREE.BufferGeometry, partId: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  n.deleteAttribute('uv');
  n.deleteAttribute('normal');
  n.computeVertexNormals();
  n.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n.attributes.position!.count).fill(partId), 1));
  return n;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  for (const p of parts) count += p.attributes.position!.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const prt = new Float32Array(count);
  let o = 0;
  for (const p of parts) {
    const c = p.attributes.position!.count;
    pos.set(p.attributes.position!.array as Float32Array, o * 3);
    nor.set(p.attributes.normal!.array as Float32Array, o * 3);
    prt.set(p.attributes.part!.array as Float32Array, o);
    o += c;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('part', new THREE.BufferAttribute(prt, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Cylinder/cone segment centred at y; flatZ < 1 squashes a 4-sided one into a blade diamond. */
function cyl(rTop: number, rBottom: number, h: number, seg: number, y: number, flatZ: number, partId: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, true);
  g.scale(1, 1, flatZ);
  g.translate(0, y, 0);
  return facet(g, partId);
}

function box(w: number, h: number, d: number, x: number, y: number, partId: number, rotZ = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, 0);
  return facet(g, partId);
}

function oct(r: number, x: number, y: number, partId: number, sy = 1): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.scale(1, sy, 1);
  g.translate(x, y, 0);
  return facet(g, partId);
}

/** part ids: 0 blade (gold-steel), 1 gold fittings, 2 crimson (fullers, grips, gems). */
function weaponGeometry(kind: Kind): THREE.BufferGeometry {
  if (kind === 'sword')
    return merge([
      cyl(0.062, 0.0, 0.27, 4, 0.135, 0.26, 0),
      cyl(0.057, 0.062, 0.86, 4, 0.7, 0.26, 0),
      box(0.016, 0.76, 0.042, 0, 0.68, 2),
      box(0.36, 0.05, 0.075, 0, 1.155, 1),
      oct(0.042, -0.19, 1.155, 1),
      oct(0.042, 0.19, 1.155, 1),
      cyl(0.022, 0.024, 0.22, 8, 1.29, 1, 2),
      oct(0.05, 0, 1.45, 1, 1.2),
    ]);
  if (kind === 'spear')
    return merge([
      cyl(0.078, 0.0, 0.32, 4, 0.16, 0.34, 0),
      cyl(0.022, 0.078, 0.16, 4, 0.4, 0.34, 0),
      cyl(0.034, 0.03, 0.06, 8, 0.5, 1, 1),
      cyl(0.027, 0.027, 0.035, 8, 0.56, 1, 2),
      cyl(0.018, 0.018, 1.25, 6, 1.2, 1, 1),
      cyl(0.024, 0.024, 0.16, 8, 1.3, 1, 2),
      cyl(0.0, 0.026, 0.1, 6, 1.87, 1, 1),
    ]);
  return merge([
    cyl(0.095, 0.0, 0.3, 4, 0.15, 0.22, 0),
    cyl(0.087, 0.095, 1.06, 4, 0.83, 0.22, 0),
    box(0.022, 0.94, 0.05, 0, 0.8, 2),
    box(0.52, 0.065, 0.085, 0, 1.395, 1),
    box(0.2, 0.05, 0.07, -0.31, 1.45, 1, -0.6),
    box(0.2, 0.05, 0.07, 0.31, 1.45, 1, 0.6),
    oct(0.058, 0, 1.395, 2, 1.3),
    cyl(0.028, 0.03, 0.28, 8, 1.57, 1, 2),
    oct(0.062, 0, 1.77, 1, 1.25),
  ]);
}

/** The key of the treasury: tip (bit end) at the origin, bow on top, bow plane facing +Z. */
function keyGeometry(): THREE.BufferGeometry {
  const bow = new THREE.TorusGeometry(0.12, 0.026, 6, 28);
  bow.translate(0, 0.68, 0);
  const collar = new THREE.TorusGeometry(0.036, 0.013, 6, 16);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0.53, 0);
  return merge([
    cyl(0.022, 0.022, 0.52, 8, 0.26, 1, 1),
    box(0.12, 0.05, 0.03, 0.06, 0.06, 1),
    box(0.085, 0.04, 0.03, 0.045, 0.16, 1),
    facet(collar, 1),
    facet(bow, 1),
    oct(0.05, 0, 0.68, 2, 1.3),
  ]);
}

/** Three crossed quads along +Y (0..1): an additive motion streak behind a flying blade. */
function streakGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const w = 0.085;
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const cx = Math.cos(a) * w;
    const cz = Math.sin(a) * w;
    // two triangles: (-w,0) (w,0) (w,1) / (-w,0) (w,1) (-w,1)
    pos.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 0, -cz, cx, 1, cz, -cx, 1, -cz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/* ── materials ──────────────────────────────────────────────────────────── */

/**
 * One lit gold-steel material for every weapon (and the key). Per-object values come from
 * `userData` through object-level uniforms:
 *   userData.clip = (n.xyz, d)  — fragments behind the gate plane (n·p < d) are discarded,
 *   userData.fx   = (heat, emerge, glow, 0).
 */
function weaponMaterial(fx: FxScope, gold: string, crimson: string, hot: string): THREE.MeshStandardNodeMaterial {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.25 }));
  const uClip = uniform(new THREE.Vector4(0, 1, 0, -100)).onObjectUpdate(
    (frame) => frame.object?.userData.clip as THREE.Vector4 | undefined,
  );
  const uFx = uniform(new THREE.Vector4(0, 0, 1, 0)).onObjectUpdate((frame) => frame.object?.userData.fx as THREE.Vector4 | undefined);
  const part = attribute<'float'>('part', 'float');
  const isBlade = step(part, 0.5);
  const isGold = step(0.5, part).mul(step(part, 1.5));
  const isCrim = step(1.5, part);
  const G = color(gold);
  const R = color(crimson);
  const H = color(hot);
  mat.colorNode = color('#D6C38C').mul(isBlade).add(color('#D6A140').mul(isGold)).add(color('#7C0E14').mul(isCrim));
  mat.metalnessNode = isBlade.add(isGold).add(isCrim.mul(0.35));
  mat.roughnessNode = isBlade.mul(0.16).add(isGold.mul(0.3)).add(isCrim.mul(0.45));
  const heat = uFx.x;
  const emerge = uFx.y;
  const glow = uFx.z;
  const pd = dot(positionWorld, uClip.xyz).sub(uClip.w);
  const ring = smoothstep(0.1, 0.0, pd).mul(emerge);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const tipHot = smoothstep(0.55, 0.0, positionLocal.y);
  mat.emissiveNode = G.mul(fres.mul(glow.mul(0.9).add(heat.mul(2.2))))
    .add(G.mul(glow.mul(0.1)))
    .add(R.mul(isCrim.mul(glow.mul(1.1).add(heat.mul(1.4)))))
    .add(H.mul(tipHot.mul(heat).mul(2.6)))
    .add(H.mul(ring.mul(5.0)));
  mat.maskNode = pd.greaterThan(0.0);
  return mat;
}

function streakMaterial(fx: FxScope, gold: string, hot: string): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const v = uv().y;
  const across = abs(uv().x.sub(0.5)).mul(2.0);
  const core = float(1).sub(across).pow(5.0);
  mat.colorNode = color(gold).mul(1.8).add(color(hot).mul(core.mul(2.4)));
  mat.opacityNode = float(1).sub(v).pow(1.5).mul(float(1).sub(across).pow(1.6)).mul(0.9);
  return mat;
}

/* ── the gates: one camera-facing instanced field ───────────────────────── */
interface GateState {
  /** world radius */
  s: number;
  /** intensity */
  i: number;
  /** rim flare */
  f: number;
  /** opening ripple: 0 → 1 a hot ring races from the centre to the rim (0 and 1 = invisible) */
  rip: number;
  /** liquid warp of the surface and rim (0 = calm) */
  warp: number;
  /** Ea: the crimson spiral of Enuma Elish winding inside the gate (0 = plain gold) */
  ea: number;
}

class GateField {
  readonly mesh: THREE.InstancedMesh;
  readonly st: GateState[];
  readonly pos: THREE.Vector3[];
  private readonly arr: Float32Array;
  private readonly arr2: Float32Array;
  private readonly attr: THREE.InstancedBufferAttribute;
  private readonly attr2: THREE.InstancedBufferAttribute;

  constructor(fx: FxScope, centres: THREE.Vector3[], gold: string, crimson: string, hot: string) {
    const n = centres.length;
    this.pos = centres;
    this.st = centres.map(() => ({ s: 0, i: 1.3, f: 0, rip: 0, warp: 0, ea: 0 }));
    this.arr = new Float32Array(n * 4);
    this.arr2 = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      this.arr[i * 4 + 1] = Math.random();
      this.arr[i * 4 + 3] = i % 2 === 0 ? 1 : -1;
    }
    this.attr = new THREE.InstancedBufferAttribute(this.arr, 4);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    this.attr2 = new THREE.InstancedBufferAttribute(this.arr2, 4);
    this.attr2.setUsage(THREE.DynamicDrawUsage);
    const A = instancedBufferAttribute<'vec4'>(this.attr, 'vec4');
    const B = instancedBufferAttribute<'vec4'>(this.attr2, 'vec4');
    const mat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const p = uv().sub(0.5).mul(2.0);
    const r0 = length(p);
    const ang = atan(p.y, p.x);
    // the surface is liquid: a calm wobble, violently warped while the gate tears open
    const warpAmt = B.y.mul(0.15).add(0.045);
    const wob = mx_noise_float(vec3(p.mul(2.6), time.mul(0.7).add(A.y.mul(13.0)))).mul(warpAmt);
    const r = r0.add(wob);
    const rim = smoothstep(0.05, 0.0, abs(r.sub(0.88)));
    const rimHalo = smoothstep(0.24, 0.0, abs(r.sub(0.88))).mul(0.34);
    const ring2 = smoothstep(0.03, 0.0, abs(r.sub(0.72))).mul(0.42);
    const band = smoothstep(0.745, 0.765, r).mul(smoothstep(0.86, 0.84, r));
    const tick = step(0.6, fract(ang.mul(28.0 / (Math.PI * 2)).add(time.mul(0.35).mul(A.w)).add(A.y)));
    const dial = band.mul(tick);
    // liquid gold rather than a bullseye: noise-warped ripples with a slow swirl
    const liq = mx_noise_float(vec3(p.mul(3.4), time.mul(1.2).add(A.y.mul(7.0)))).mul(B.y.mul(0.12).add(0.08));
    const swirl = sin(ang.mul(3.0).add(time.mul(1.3)).add(A.y.mul(9.0))).mul(0.035);
    const freq = A.y.mul(12.0).add(24.0);
    const wave = sin(r.add(liq).add(swirl).mul(freq).sub(time.mul(9.0)).add(A.y.mul(40.0))).mul(0.5).add(0.5);
    const inner = smoothstep(0.72, 0.1, r);
    const ripple = wave.pow(2.5).mul(inner).mul(smoothstep(0.0, 0.22, r));
    const trough = float(1).sub(wave).mul(inner).mul(0.55);
    const core = smoothstep(0.3, 0.0, r);
    const fill = smoothstep(0.9, 0.82, r).mul(0.06);
    const openRing = smoothstep(0.1, 0.0, abs(r.sub(B.x.mul(0.92))))
      .mul(float(1).sub(B.x))
      .mul(step(0.001, B.x));
    const G = color(gold);
    const H = color(hot);
    const CR = color(crimson);
    // Ea: the King's own gate winds into the crimson spiral of Enuma Elish — three counter-rotating
    // drums of red glyph-lines, spiral arms flowing inwards and a dark eye that swallows the gold (B.z)
    const ea = B.z;
    const TAU = Math.PI * 2;
    const eaArms = sin(ang.mul(3.0).sub(r.mul(13.0)).sub(time.mul(15.0)))
      .mul(0.5)
      .add(0.5)
      .pow(3.0)
      .mul(smoothstep(0.84, 0.32, r))
      .mul(smoothstep(0.03, 0.16, r));
    const drum = (r0d: number, r1d: number, n: number, speed: number) =>
      smoothstep(r0d, r0d + 0.02, r)
        .mul(smoothstep(r1d, r1d - 0.02, r))
        .mul(step(0.64, fract(ang.mul(n / TAU).add(time.mul(speed)))));
    const eaDrums = drum(0.16, 0.33, 7, 1.3).add(drum(0.39, 0.55, 11, -1.7)).add(drum(0.6, 0.72, 15, 2.1));
    const eaSeams = smoothstep(0.012, 0.0, abs(r.sub(0.36))).add(smoothstep(0.012, 0.0, abs(r.sub(0.575))));
    const eaDim = float(1).sub(ea.mul(smoothstep(0.84, 0.3, r)).mul(0.78));
    const liquid = G.mul(ripple.mul(0.9).add(ring2).add(fill))
      .add(CR.mul(trough.mul(0.8).add(dial.mul(1.2))))
      .add(H.mul(core.pow(2.0).mul(0.35).add(ripple.mul(core).mul(0.35))));
    const eaGlow = CR.mul(eaArms.mul(2.4).add(eaDrums.mul(1.9)).add(eaSeams.mul(1.5)))
      .add(H.mul(eaArms.mul(smoothstep(0.5, 0.12, r)).mul(0.35)))
      .mul(ea);
    const emission = liquid
      .mul(eaDim)
      .add(G.mul(rimHalo))
      .add(H.mul(rim.mul(1.3).add(openRing.mul(2.6))))
      .add(H.mul(rim.add(rimHalo).mul(A.z)))
      .add(eaGlow);
    mat.colorNode = emission.mul(A.x);
    mat.opacityNode = smoothstep(1.0, 0.93, r0);
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
  }

  update(cam: THREE.Camera): void {
    for (let i = 0; i < this.pos.length; i++) {
      const st = this.st[i]!;
      const s = Math.max(st.s, 0.0001);
      _s.set(s, s, s);
      _m.compose(this.pos[i]!, cam.quaternion, _s);
      this.mesh.setMatrixAt(i, _m);
      this.arr[i * 4] = st.i;
      this.arr[i * 4 + 2] = st.f;
      this.arr2[i * 4] = st.rip;
      this.arr2[i * 4 + 1] = st.warp;
      this.arr2[i * 4 + 2] = st.ea;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.attr.needsUpdate = true;
    this.attr2.needsUpdate = true;
  }
}

/* ── a weapon of the treasury ───────────────────────────────────────────── */
class Weapon {
  readonly mesh: THREE.Mesh;
  readonly streak: THREE.Mesh;
  /** Gate centre and flight direction (unit). */
  readonly P: THREE.Vector3;
  readonly d: THREE.Vector3;
  readonly ground: THREE.Vector3;
  /** Height of the visible table surface at the impact point. */
  readonly surf: number;
  readonly tipRest = new THREE.Vector3();
  readonly base = new THREE.Quaternion();
  readonly bowAxis = new THREE.Vector3(1, 0, 0);
  readonly clip = new THREE.Vector4();
  /** heat, emerge, glow, — */
  readonly fxv = new THREE.Vector4(0, 0, 0.9, 0);
  readonly st = { u: 0, q: 0, bow: 0, sink: 0, flying: 0 };
  readonly len: number;
  readonly scale: number;
  readonly uEnd: number;
  private phase = Math.random() * 6;

  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    streakGeo: THREE.BufferGeometry,
    streakMat: THREE.Material,
    P: THREE.Vector3,
    ground: THREE.Vector3,
    scale: number,
    embed: number,
    camApprox: THREE.Vector3,
    centre: THREE.Vector3,
    twist: number,
  ) {
    this.P = P;
    this.ground = ground;
    this.surf = surfaceY(ground.x, ground.z);
    this.scale = scale;
    this.len = (geo.boundingBox?.max.y ?? 1.5) * scale;
    this.d = new THREE.Vector3().subVectors(ground, P);
    const dist = this.d.length();
    this.d.normalize();
    this.uEnd = dist + embed;
    this.tipRest.copy(P).addScaledVector(this.d, this.uEnd);
    // basis: weapon +Y points back along the flight (hilt up), blade face towards the camera
    const yAx = this.d.clone().negate();
    const zAx = camApprox.clone().sub(P);
    zAx.addScaledVector(yAx, -zAx.dot(yAx)).normalize();
    const xAx = new THREE.Vector3().crossVectors(yAx, zAx);
    this.base.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, yAx, zAx));
    this.base.multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, twist));
    // bow: rotate the hilt towards the pedestal
    const toC = new THREE.Vector3(centre.x - ground.x, 0, centre.z - ground.z).normalize();
    this.bowAxis.crossVectors(yAx, toC);
    if (this.bowAxis.lengthSq() < 1e-6) this.bowAxis.set(1, 0, 0);
    this.bowAxis.normalize();
    this.clip.set(this.d.x, this.d.y, this.d.z, this.d.dot(P));

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.scale.setScalar(scale);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    this.mesh.userData.clip = this.clip;
    this.mesh.userData.fx = this.fxv;
    this.streak = new THREE.Mesh(streakGeo, streakMat);
    this.streak.frustumCulled = false;
    this.streak.renderOrder = 24;
    this.streak.visible = false;
    this.mesh.add(this.streak);
    this.mesh.position.copy(P);
    this.mesh.quaternion.copy(this.base);
  }

  /** Per-frame (allocation-free). */
  update(dt: number): void {
    if (!this.mesh.visible) return;
    const st = this.st;
    this.phase += dt * 52;
    _qa.setFromAxisAngle(Z_AXIS, st.q * Math.sin(this.phase));
    _qb.setFromAxisAngle(this.bowAxis, st.bow);
    this.mesh.quaternion.copy(_qb).multiply(this.base).multiply(_qa);
    if (st.sink > 0) {
      _v.set(0, -1, 0).applyQuaternion(this.mesh.quaternion);
      this.mesh.position.copy(this.tipRest).addScaledVector(_v, st.sink);
    } else {
      this.mesh.position.copy(this.P).addScaledVector(this.d, st.u);
    }
    const fly = st.flying > 0.01;
    this.streak.visible = fly;
    if (fly) this.streak.scale.set(1, Math.max(0.01, Math.min(st.u, 2.4)) / this.scale, 1);
  }
}

/* ── Enkidu: the Chains of Heaven ───────────────────────────────────────── */
class Chains {
  readonly links: THREE.InstancedMesh;
  readonly heads: THREE.InstancedMesh;
  /** heat, emerge, glow, — (weapon material) */
  readonly fxv = new THREE.Vector4(1, 0, 1.1, 0);
  /** ext: 0 → 1 the spearheads fly from the gate to the stakes (and back); amp: taut twang; whip: lash on release. */
  readonly st = { ext: 0, amp: 0, whip: 0 };
  private readonly A: readonly THREE.Vector3[];
  private readonly B: readonly THREE.Vector3[];
  private phase = 0;

  constructor(mat: THREE.Material, anchors: readonly THREE.Vector3[], stakes: readonly THREE.Vector3[]) {
    this.A = anchors;
    this.B = stakes;
    const link = new THREE.TorusGeometry(0.03, 0.0095, 5, 12);
    link.scale(1, 1.55, 1);
    this.links = new THREE.InstancedMesh(facet(link, 1), mat, anchors.length * MAXL);
    // spearhead: tip at the origin, body along +Y (back up the chain)
    this.heads = new THREE.InstancedMesh(oct(0.052, 0, HEAD_LEN / 2, 1, HEAD_LEN / 2 / 0.052), mat, anchors.length);
    const clip = new THREE.Vector4(0, 1, 0, -100);
    for (const m of [this.links, this.heads]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.visible = false;
      m.userData.clip = clip;
      m.userData.fx = this.fxv;
    }
  }

  /** Per-frame (allocation-free): links hang back from the flying head, so the chain pours out of the gate. */
  update(dt: number, cam: THREE.Camera): void {
    const st = this.st;
    const on = st.ext > 0.002;
    this.links.visible = on;
    this.heads.visible = on;
    if (!on) return;
    this.phase += dt * 44;
    _cf.set(0, 0, -1).applyQuaternion(cam.quaternion);
    for (let c = 0; c < this.A.length; c++) {
      const A = this.A[c]!;
      _cd.subVectors(this.B[c]!, A);
      const full = _cd.length();
      _cd.divideScalar(full);
      const len = full * st.ext;
      const ph = this.phase + c * 1.9;
      _cs.crossVectors(_cd, _cf).normalize();
      _ct.copy(A).addScaledVector(_cd, len);
      _cp.copy(_ct).addScaledVector(_cs, st.whip * Math.sin(6 - ph * 0.5));
      _qc.setFromUnitVectors(Y_AXIS, _v.copy(_cd).negate());
      _m.compose(_cp, _qc, ONE);
      this.heads.setMatrixAt(c, _m);
      _qa.setFromUnitVectors(Y_AXIS, _cd);
      _qb.copy(_qa).multiply(Q_QUARTER);
      for (let k = 0; k < MAXL; k++) {
        const d = HEAD_LEN + 0.03 + k * LINK;
        const idx = c * MAXL + k;
        if (d > len) {
          _m.compose(A, _qa, TINY);
          this.links.setMatrixAt(idx, _m);
          continue;
        }
        const f = (len - d) / len; // 0 at the gate, 1 at the head
        const off = st.amp * Math.sin(Math.PI * f) * Math.sin(ph) + st.whip * f * Math.sin(f * 6 - ph * 0.5);
        _cp.copy(_ct).addScaledVector(_cd, -d).addScaledVector(_cs, off);
        _m.compose(_cp, k % 2 === 0 ? _qa : _qb, ONE);
        this.links.setMatrixAt(idx, _m);
      }
    }
    this.links.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
  }
}

/* ── the cinematic ──────────────────────────────────────────────────────── */
const gateOfBabylon: CinematicDef = {
  id: 'gate-of-babylon',
  title: 'PORTA DEL TESORO',
  subtitle: 'Gilgamesh — mille armi, un solo re',
  owner: 'gilgamesh',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const GOLD = colors.primaryHex;
    const CRIMSON = colors.secondaryHex;
    const HOT = mixHex(GOLD, '#FFFFFF', 0.62);
    const PALE = mixHex(GOLD, '#FFF4E0', 0.4);
    const WARM_KEY = mixHex(GOLD, '#FFE9CF', 0.35);
    const EMBERS = [CRIMSON, mixHex(CRIMSON, '#FF5A2A', 0.45), mixHex(CRIMSON, GOLD, 0.35)];
    const BLOOD = [CRIMSON, mixHex(CRIMSON, '#FF2A1A', 0.3)];
    /** Stone chips: travertine, worn basalt and brass — light enough to read against the table. */
    const CHIPS = ['#8A8275', '#CFC7B8', '#A68B5B', '#6A655E'];
    const DUST = ['#7A6E60', '#9A8B76'];
    const R = rest.position;
    const ped = ctx.pedestalTop;
    const centre = new THREE.Vector3(ped.x, 0, ped.z);

    /* ── build: gates ───────────────────────────────────────────────── */
    const gatePos = GATES.map((g) => new THREE.Vector3(R.x + g.off[0], R.y + g.off[1], R.z + g.off[2]));
    const gates = new GateField(fx, gatePos, GOLD, CRIMSON, HOT);
    fx.add(gates.mesh);
    gates.update(fx.camera);

    /* ── build: weapons ─────────────────────────────────────────────── */
    const wMat = weaponMaterial(fx, GOLD, CRIMSON, HOT);
    const sGeo = streakGeometry();
    const sMat = streakMaterial(fx, GOLD, HOT);
    const geos: Record<Kind, THREE.BufferGeometry> = {
      sword: weaponGeometry('sword'),
      spear: weaponGeometry('spear'),
      great: weaponGeometry('great'),
    };
    const armoury = fx.add(new THREE.Group());
    const camApprox = new THREE.Vector3(0, 2.2, 5.3);
    const weapons = VOLLEY.map((v, i) => {
      const ground = new THREE.Vector3(ped.x + v.hit[0], 0, ped.z + v.hit[1]);
      const big = i === BIG;
      const w = new Weapon(
        geos[v.kind],
        wMat,
        sGeo,
        sMat,
        gatePos[v.gate]!,
        ground,
        v.scale ?? 1,
        big ? 0.25 : 0.22,
        camApprox,
        centre,
        big ? 0.05 : (Math.random() - 0.5) * 0.7,
      );
      armoury.add(w.mesh);
      return w;
    });

    /* ── build: the key ─────────────────────────────────────────────── */
    const key = new THREE.Mesh(keyGeometry(), wMat);
    key.userData.clip = new THREE.Vector4(0, 1, 0, -100);
    key.userData.fx = new THREE.Vector4(0.6, 0, 1.2, 0);
    key.scale.setScalar(0);
    key.frustumCulled = false;
    key.position.set(ped.x, ped.y + 0.68, ped.z);
    fx.add(key);

    /* ── build: Enkidu, the Chains of Heaven ────────────────────────── */
    const gC = gatePos[C]!;
    const chainA = CHAINS.map((c) => new THREE.Vector3(gC.x + c.a[0], gC.y + c.a[1], gC.z + 0.03));
    const chainB = CHAINS.map((c) => {
      const x = ped.x + c.stake[0];
      const z = ped.z + c.stake[1];
      return new THREE.Vector3(x, surfaceY(x, z) - 0.05, z);
    });
    const chains = new Chains(wMat, chainA, chainB);
    armoury.add(chains.links, chains.heads);

    /* ── per-frame: gates face the camera, weapons fly, the gold ghost follows the slab ── */
    let ghost: ReturnType<FxScope['ghost']> | null = null;
    const gN = new THREE.Vector3();
    const unUpdate = fx.onUpdate((dt) => {
      gates.update(fx.camera);
      for (const w of weapons) w.update(dt);
      chains.update(dt, fx.camera);
      if (ghost) {
        const m = ghost.object;
        slab.group.updateWorldMatrix(true, false);
        slab.group.matrixWorld.decompose(m.position, m.quaternion, m.scale);
        gN.set(0, 0, 1).applyQuaternion(m.quaternion);
        m.position.addScaledVector(gN, (SLAB.D / 2 + 0.012) * m.scale.z);
      }
    });

    /* ── jolt planner (never overlap two jolts on one table slab) ───── */
    const joltFree = ctx.tableSlabs.map(() => -1);
    const joltNearest = (t: number, at: THREE.Vector3): void => {
      let best = -1;
      let bestD = 4.2;
      ctx.tableSlabs.forEach((s, i) => {
        const dd = s.group.position.distanceTo(at);
        if (dd < bestD && joltFree[i]! <= t) {
          best = i;
          bestD = dd;
        }
      });
      if (best < 0) return;
      joltFree[best] = t + 0.42;
      const s = ctx.tableSlabs[best]!;
      tl.call(() => fx.jolt(s.group, { height: 0.03 + Math.random() * 0.02, tilt: 0.04, duration: 0.32 }), [], t);
    };

    /* ═════ 0.00 — the key ══════════════════════════════════════════════ */
    tl.call(() => {
      void fx.cameraTo(WIDE, { duration: 1.0, ease: 'power2.out' });
      fx.key({ color: PALE, intensity: 0.5, angle: 0.17, duration: 0.25 });
      fx.burst({ count: 1, at: [ped.x, ped.y + 1.0, ped.z + 0.05], life: 0.26, size: 0.5, endScale: 0.2, color: HOT, shape: 'star', intensity: 4, spin: 3 });
      fx.burst({
        count: 14,
        at: [ped.x, ped.y + 0.95, ped.z],
        spread: 0.12,
        velocity: { dir: [0, -1, 0], cone: 0.6, speed: [0.3, 0.9] },
        life: [0.3, 0.5],
        size: [0.012, 0.024],
        color: [HOT, GOLD],
        shape: 'dot',
        intensity: 3,
      });
    }, [], 0);
    tl.to(key.scale, { x: 1.3, y: 1.3, z: 1.3, duration: 0.08, ease: 'back.out(2)' }, 0.02);
    tl.to(key.position, { y: ped.y - 0.2, duration: 0.09, ease: 'power3.in' }, 0.08);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.65, rate: 0.9 });
      fx.burst({
        count: 18,
        at: [ped.x, ped.y + 0.02, ped.z],
        ring: { radius: [0.05, 0.1], axis: 'y' },
        velocity: { radial: [1.2, 2.6], dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
        life: [0.2, 0.4],
        size: [0.015, 0.03],
        color: [HOT, GOLD],
        drag: 3,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.shockwave([ped.x, ped.y + 0.012, ped.z], { color: GOLD, radius: 0.7, duration: 0.3, facing: 'y', intensity: 2.6, thickness: 0.14 });
    }, [], 0.17);
    // the quarter turn
    tl.to(key.rotation, { y: Math.PI / 2, duration: 0.11, ease: 'back.out(2.4)' }, 0.19);

    /* ═════ 0.30 — UNLOCK: the gates open ══════════════════════════════ */
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_portal', { volume: 1 });
      fx.pedestalKick(16, 1.4);
      fx.pedestalGlow(GOLD, 4, 0.12);
      fx.light([ped.x, ped.y + 0.5, ped.z + 0.3], { color: GOLD, intensity: 16, duration: 0.35 });
      fx.flash(GOLD, 0.08, 0.1);
      fx.shake(0.12);
      fx.post('saturation', 1.08, 0.35);
      fx.beam([ped.x, ped.y + 0.1, ped.z], gatePos[C]!, { color: GOLD, width: 0.05, duration: 0.32, intensity: 4.5, attack: 0.04 });
      fx.shockwave([ped.x, ped.y + 0.012, ped.z], { color: GOLD, radius: 1.5, duration: 0.45, facing: 'y', intensity: 3, thickness: 0.08 });
      // the key melts into light
      fx.burst({
        count: 30,
        at: [ped.x, ped.y + 0.55, ped.z],
        spread: 0.18,
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1, 3.2] },
        life: [0.3, 0.6],
        size: [0.015, 0.035],
        color: [HOT, GOLD],
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
      fx.key({ intensity: 0.25, duration: 0.3 });
      fx.haze(GOLD, 0.5, 1.2);
    }, [], T_UNLOCK);
    tl.to(key.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'power2.in' }, T_UNLOCK + 0.02);
    tl.call(() => fx.remove(key), [], T_UNLOCK + 0.16);
    // the room's gold: light from the gates spills on the table in short re-triggered swells
    // (short decays: a skip never leaves the table lit for long)
    const roomGlow: readonly [number, number, number][] = [
      [T_UNLOCK + 0.02, 13, 0.22],
      [0.74, 9, 0.06],
      [1.1, 9, 0.06],
    ];
    for (const [t, peak, attack] of roomGlow)
      tl.call(() => fx.light([R.x, R.y + 1.5, R.z - 1.3], { color: GOLD, intensity: peak, attack, duration: 0.45, distance: 12, ease: 'sine.in' }), [], t);

    // gates bloom: each one tears open like a disturbed pool of liquid gold
    GATES.forEach((g, i) => {
      const st = gates.st[i]!;
      const at = gatePos[i]!;
      const major = i === C || i === T;
      tl.call(() => {
        fx.burst({
          count: major ? 36 : 18,
          at,
          ring: { radius: g.r * 0.5, axis: 'z' },
          velocity: { radial: [1.4, 3.2] },
          life: [0.25, 0.45],
          size: [0.015, 0.032],
          color: [HOT, GOLD],
          drag: 3,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
        if (major) fx.shockwave(at, { color: GOLD, radius: g.r * (i === C ? 2.6 : 3.2), duration: 0.45, facing: 'camera', intensity: 2.8, thickness: 0.06 });
        if (i === T) {
          fx.sfx(character.vfx.sfxKey || 'mythic_portal', { volume: 0.55, rate: 0.78 });
          fx.haze(GOLD, 0.45, 1);
        }
      }, [], g.open);
      tl.fromTo(st, { s: 0, i: 3.2, f: 1.4 }, { s: g.r, duration: major ? 0.32 : 0.26, ease: 'back.out(2.2)', immediateRender: false }, g.open);
      tl.to(st, { i: 1.3, f: 0, duration: 0.4, ease: 'power2.out' }, g.open + 0.05);
      tl.fromTo(st, { rip: 0.02, warp: 1 }, { rip: 1, warp: 0, duration: major ? 0.55 : 0.42, ease: 'power2.out', immediateRender: false }, g.open);
    });

    /* ═════ the volley ═════════════════════════════════════════════════ */
    let reloads = 0;
    VOLLEY.forEach((v, i) => {
      const w = weapons[i]!;
      const big = i === BIG;
      const gate = GATES[v.gate]!;
      const firstOfGate = VOLLEY.findIndex((o) => o.gate === v.gate) === i;
      const tE = big ? 0.97 : firstOfGate ? gate.open + 0.06 : v.launch - 0.27 - 0.02 * reloads++;
      const twitch = big ? 0.1 : 0.06;
      const eDur = Math.min(big ? 0.34 : 0.28, v.launch - twitch - 0.012 - tE);
      const uPoised = w.len * 0.5;
      const flight = THREE.MathUtils.clamp((w.uEnd - uPoised) / 24, 0.085, 0.15);
      const tHit = v.launch + flight;
      const gst = gates.st[v.gate]!;
      const tip = new THREE.Vector3().copy(w.P).addScaledVector(w.d, uPoised);

      // emerge, tip first, with a hot collar where the metal crosses the gate
      tl.set(w.mesh, { visible: true }, tE);
      tl.set(w.fxv, { y: 1, z: big ? 0.6 : 0.9 }, tE);
      tl.fromTo(w.st, { u: 0 }, { u: uPoised, duration: eDur, ease: big ? 'sine.out' : 'power2.out', immediateRender: false }, tE);
      tl.call(() => {
        fx.burst({ count: 1, at: tip, life: big ? 0.34 : 0.22, size: big ? 0.7 : 0.34, endScale: 0.1, color: HOT, shape: 'star', intensity: 4, spin: 3 });
        if (big) fx.sfx('mythic_sword_draw', { volume: 0.55, rate: 0.82 });
      }, [], tE + eDur * 0.75);
      // twitch back, then fire
      tl.to(w.st, { u: uPoised - (big ? 0.16 : 0.06), duration: twitch, ease: 'power1.out' }, v.launch - twitch);
      tl.set(w.st, { flying: 1 }, v.launch);
      tl.to(w.st, { u: w.uEnd, duration: flight, ease: 'power2.in' }, v.launch);
      tl.to(gst, { f: big ? 2 : 1.2, duration: 0.03 }, v.launch);
      tl.to(gst, { f: 0, duration: 0.25, ease: 'power2.out' }, v.launch + 0.03);
      // the surface of the gate is disturbed by the shot
      tl.fromTo(gst, { rip: 0.12, warp: big ? 1 : 0.6 }, { rip: 1, warp: 0, duration: 0.32, ease: 'power2.out', immediateRender: false }, v.launch);
      tl.call(() => {
        fx.burst({
          count: big ? 30 : 12,
          at: w.P,
          ring: { radius: gate.r * 0.6, axis: 'z' },
          velocity: { radial: [0.8, 2.2] },
          life: [0.2, 0.35],
          size: [0.012, 0.026],
          color: [HOT, GOLD],
          drag: 3,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
      }, [], v.launch);

      // impact
      tl.set(w.st, { flying: 0 }, tHit);
      tl.set(w.fxv, { x: big ? 0.5 : 1, y: 0 }, tHit);
      tl.to(w.fxv, { x: 0, duration: big ? 0.6 : 0.5, ease: 'power2.out' }, tHit + 0.02);
      tl.set(w.st, { q: big ? 0.05 : 0.08 }, tHit);
      tl.to(w.st, { q: 0, duration: big ? 0.7 : 0.5, ease: 'power2.out' }, tHit + 0.01);
      tl.call(() => {
        const g = w.ground;
        const sy = w.surf;
        const y0 = sy + 0.03;
        const bx = w.d.x * 0.7;
        const bz = w.d.z * 0.7;
        const sp = big ? 1 : 0;
        // sparks thrown back off the stone
        fx.burst({
          count: big ? 150 : 34,
          at: [g.x, y0, g.z],
          spread: 0.05,
          velocity: { dir: [bx, -w.d.y, bz], cone: big ? 1.1 : 0.85, speed: big ? [4, 11] : [2.4, 6.4] },
          life: [0.25, big ? 0.8 : 0.55],
          size: [0.03, 0.06],
          color: [HOT, GOLD, '#FFFFFF'],
          gravity: 6,
          drag: 1.6,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3.2,
        });
        fx.burst({ count: 1, at: [g.x, sy + 0.1, g.z], life: big ? 0.24 : 0.16, size: big ? 1.3 : 0.55, endScale: 0.3, color: HOT, shape: 'star', intensity: 4, spin: 2 });
        // a camera-facing flare ring, so the hit reads from the wide camera
        fx.burst({ count: 1, at: [g.x, sy + 0.2, g.z], life: big ? 0.26 : 0.17, size: big ? 0.7 : 0.36, endScale: 4, color: GOLD, shape: 'ring', intensity: 2.6 });
        // the gold ripple on the stone
        fx.shockwave([g.x, sy + 0.006, g.z], {
          color: GOLD,
          radius: big ? 2.7 : 0.95,
          duration: big ? 0.6 : 0.36,
          facing: 'y',
          intensity: big ? 3.4 : 2.8,
          thickness: big ? 0.08 : 0.15,
        });
        // glowing chips (read on dark basalt) + stone chips (read on travertine)
        fx.burst({
          count: big ? 16 : 6,
          at: [g.x, y0, g.z],
          spread: 0.06,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: big ? [2.4, 6] : [1.6, 3.6] },
          life: [0.35, 0.7],
          size: [0.025, 0.05],
          color: [HOT, GOLD],
          gravity: 9,
          drag: 0.8,
          shape: 'shard',
          spin: [-16, 16],
          hot: 0.6,
          intensity: 2.4,
        });
        fx.burst({
          count: big ? 30 : 9,
          at: [g.x, y0, g.z],
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: big ? [2, 5.5] : [1.2, 3.2] },
          life: [0.45, 0.85],
          size: [0.03, 0.075],
          color: CHIPS,
          gravity: 9,
          drag: 1,
          shape: 'shard',
          spin: [-14, 14],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: big ? 10 : 3,
          at: [g.x, sy + 0.06, g.z],
          spread: 0.12 + sp * 0.3,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 0.9] },
          life: [0.6, 1.0],
          size: big ? [0.4, 0.7] : [0.24, 0.42],
          endScale: 2.4,
          color: DUST,
          gravity: -0.4,
          drag: 2.5,
          shape: 'smoke',
          spin: [-1, 1],
          blend: 'alpha',
          intensity: 0.5,
        });
        fx.burst({
          count: big ? 24 : 6,
          at: [g.x, sy + 0.06, g.z],
          spread: 0.1 + sp * 0.4,
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.6, 1.8] },
          life: [0.5, 1.0],
          size: [0.02, 0.038],
          color: EMBERS,
          gravity: -0.8,
          drag: 1.5,
          shape: 'ember',
          intensity: 2.6,
        });
        if (big) {
          fx.crack([g.x, sy + 0.006, g.z], { color: mixHex(CRIMSON, GOLD, 0.35), radius: 1.3, duration: 1.0, intensity: 4.5, scale: 2.6 });
          fx.shockwave([g.x, 0.9, g.z], { color: CRIMSON, radius: 2.1, duration: 0.45, facing: 'camera', intensity: 2.4, thickness: 0.05 });
          fx.shockwave([g.x, 0.5, g.z + 0.4], { color: GOLD, radius: 3.2, duration: 0.38, facing: 'camera', intensity: 2.6, thickness: 0.035 });
          // a fountain of molten gold thrown towards the throne
          fx.burst({
            count: 46,
            at: [g.x, sy + 0.25, g.z],
            spread: [0.3, 0.1, 0.1],
            velocity: { dir: [-0.35, 1, 0.3], cone: 0.42, speed: [5, 10] },
            life: [0.35, 0.7],
            size: [0.03, 0.06],
            color: [HOT, GOLD, '#FFFFFF'],
            gravity: 10,
            drag: 1.2,
            shape: 'spark',
            stretch: 0.07,
            hot: 1,
            intensity: 3.4,
          });
          fx.light([g.x - 0.3, 0.7, g.z + 0.6], { color: GOLD, intensity: 24, duration: 0.4 });
          fx.flash(PALE, 0.26, 0.1);
          fx.shake(0.5);
          fx.fov(5);
          fx.hitStop(0.08, 0.05);
          fx.haze(GOLD, 0.6, 1.0);
          fx.pedestalKick(10, 1);
          fx.post('chroma', 0.003, 0.03, 'none');
          fx.sfx('mythic_explosion', { volume: 0.85 });
          // the crown shivers with the shock
          for (let k = 0; k < BIG; k++) {
            const o = weapons[k]!;
            o.st.q = Math.max(o.st.q, 0.045);
            fx.tween(o.st, { q: 0, duration: 0.55, ease: 'power2.out', delay: 0.02 });
          }
        } else {
          fx.shake(0.055);
          fx.fov(0.5);
          if (i % 3 === 0) fx.light([g.x, 0.5, g.z + 0.3], { color: GOLD, intensity: 10, duration: 0.18 });
        }
      }, [], tHit);
      if (big) {
        tl.call(() => fx.post('chroma', 0, 0.15), [], tHit + 0.05);
        // …and so does the whole wall of gates
        gates.st.forEach((gs, k) => {
          if (k === T) return;
          tl.to(gs, { f: 1.1, warp: 0.8, duration: 0.04 }, tHit + 0.01 + k * 0.006);
          tl.to(gs, { f: 0, warp: 0, duration: 0.35, ease: 'power2.out' }, tHit + 0.05 + k * 0.006);
        });
        ctx.tableSlabs.forEach((s, k) => {
          if (joltFree[k]! > tHit) return;
          joltFree[k] = tHit + 0.7;
          const dd = s.group.position.distanceTo(w.ground);
          tl.call(() => fx.jolt(s.group, { height: 0.09 + Math.random() * 0.05, tilt: 0.08, duration: 0.5, delay: dd * 0.025 }), [], tHit);
        });
      } else joltNearest(tHit, w.ground);
    });
    // a couple of voices for the hail of steel
    tl.call(() => fx.sfx('mythic_sword_draw', { volume: 0.6, rate: 1.05 }), [], 0.44);
    tl.call(() => fx.sfx('vfx_impact', { volume: 0.6, rate: 1.05 }), [], 0.82);
    tl.call(() => fx.sfx('vfx_impact', { volume: 0.5, rate: 1.22, pan: 0.2 }), [], 1.12);
    tl.call(() => {
      void fx.cameraTo(PUSH, { duration: 0.5, ease: 'sine.inOut' });
    }, [], 1.05);

    const cst = gates.st[C]!;

    /* ═════ 1.56 — Enkidu: the Chains of Heaven stake out the King's dais ═ */
    const tBite = T_CHAIN + CHAIN_FLIGHT;
    tl.set(chains.fxv, { x: 1, z: 1.1 }, T_CHAIN);
    tl.fromTo(chains.st, { ext: 0 }, { ext: 1, duration: CHAIN_FLIGHT, ease: 'power1.in', immediateRender: false }, T_CHAIN);
    tl.fromTo(cst, { rip: 0.1, warp: 0.7 }, { rip: 1, warp: 0, duration: 0.11, ease: 'power2.out', immediateRender: false }, T_CHAIN);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.5, rate: 1.35 });
      for (const a of chainA) fx.burst({ count: 1, at: a, life: 0.16, size: 0.3, endScale: 0.1, color: HOT, shape: 'star', intensity: 3.6, spin: 4 });
    }, [], T_CHAIN);
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.42, rate: 1.3 });
      fx.shake(0.1);
      fx.light([ped.x, 0.5, ped.z + 0.4], { color: GOLD, intensity: 9, duration: 0.25 });
      for (const b of chainB) {
        const sy = surfaceY(b.x, b.z);
        fx.shockwave([b.x, sy + 0.006, b.z], { color: GOLD, radius: 0.6, duration: 0.32, facing: 'y', intensity: 2.8, thickness: 0.14 });
        fx.burst({
          count: 16,
          at: [b.x, sy + 0.03, b.z],
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1.6, 4] },
          life: [0.2, 0.4],
          size: [0.02, 0.04],
          color: [HOT, GOLD],
          gravity: 6,
          drag: 1.8,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.burst({
          count: 5,
          at: [b.x, sy + 0.03, b.z],
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1, 2.6] },
          life: [0.35, 0.6],
          size: [0.025, 0.05],
          color: CHIPS,
          gravity: 9,
          drag: 1,
          shape: 'shard',
          spin: [-14, 14],
          blend: 'alpha',
          intensity: 1,
        });
      }
    }, [], tBite);
    // pulled taut: a twang down the links, and the white heat of the shot cools to gold
    tl.set(chains.st, { amp: 0.07 }, tBite);
    tl.to(chains.st, { amp: 0, duration: 0.4, ease: 'power2.out' }, tBite + 0.01);
    tl.to(chains.fxv, { x: 0.12, duration: 0.3, ease: 'power2.out' }, tBite);
    // released: the chains tear out of the stone and reel back into the King's gate before it shuts
    tl.call(() => {
      fx.sfx('ui_swap', { volume: 0.4, rate: 0.82 });
      for (const b of chainB) {
        const sy = surfaceY(b.x, b.z);
        fx.burst({
          count: 8,
          at: [b.x, sy + 0.03, b.z],
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1, 2.4] },
          life: [0.18, 0.32],
          size: [0.016, 0.03],
          color: [HOT, GOLD],
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
        fx.burst({
          count: 2,
          at: [b.x, sy + 0.05, b.z],
          spread: 0.06,
          velocity: { dir: [0, 1, 0], cone: 1, speed: [0.2, 0.6] },
          life: [0.45, 0.7],
          size: [0.18, 0.3],
          endScale: 2,
          color: DUST,
          gravity: -0.4,
          drag: 2.5,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.45,
        });
      }
    }, [], T_UNCHAIN);
    tl.set(chains.fxv, { x: 0.7 }, T_UNCHAIN);
    tl.fromTo(chains.st, { whip: 0.16 }, { whip: 0, duration: 0.12, ease: 'power1.out', immediateRender: false }, T_UNCHAIN);
    tl.to(chains.st, { ext: 0, duration: 0.11, ease: 'power2.in' }, T_UNCHAIN + 0.01);

    /* ═════ 1.68 — Ea: the King descends out of the spiral ══════════════ */
    tl.call(() => {
      void fx.cameraTo(REGAL, { duration: 0.4, ease: 'power2.inOut' });
      fx.sfx('rarity_epic', { volume: 0.7 });
      // Ea's three drums spin up
      fx.sfx('mythic_drill', { volume: 0.42, rate: 0.72 });
      // the crimson wind of Enuma Elish is drawn into the eye
      fx.stream({
        rate: 150,
        duration: 0.32,
        count: 0,
        at: gC,
        ring: { radius: [0.85, 1.25], axis: 'z' },
        velocity: { radial: [-2.4, -1.5], swirl: [2.6, 4] },
        life: [0.26, 0.4],
        size: [0.014, 0.03],
        color: [CRIMSON, mixHex(CRIMSON, '#FF3A2A', 0.4), GOLD],
        drag: 1.4,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.key({ color: PALE, intensity: 0.95, angle: 0.28, duration: 0.3 });
      fx.post('exposure', 0.76, 0.5);
      fx.shockwave(gatePos[C]!, { color: GOLD, radius: 2.8, duration: 0.5, facing: 'camera', intensity: 2.4, thickness: 0.05 });
      fx.light(gatePos[C]!, { color: GOLD, intensity: 14, attack: 0.2, duration: 0.45, distance: 9 });
      fx.stream({
        rate: 130,
        duration: 0.4,
        count: 0,
        at: gatePos[C]!,
        spread: [0.9, 0.25, 0.4],
        velocity: { dir: [0, -1, 0], cone: 0.35, speed: [0.4, 1.1] },
        life: [0.45, 0.68],
        size: [0.012, 0.028],
        color: [HOT, GOLD, PALE],
        gravity: 1.2,
        drag: 0.6,
        shape: 'star',
        spin: [-3, 3],
        intensity: 3,
      });
    }, [], T_SWELL);
    tl.to(cst, { s: 1.05, i: 1.6, f: 1, duration: 0.3, ease: 'back.out(1.4)' }, T_SWELL);
    tl.fromTo(cst, { ea: 0 }, { ea: 1, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_SWELL);
    tl.fromTo(cst, { rip: 0.02, warp: 0.8 }, { rip: 1, warp: 0, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_SWELL);
    tl.to(cst, { f: 0.2, duration: 0.4, ease: 'power2.out' }, T_SWELL + 0.3);

    reveal(ctx, tl, T_DESCEND);
    enterFrom(ctx, tl, T_DESCEND, {
      offset: [GATES[C]!.off[0], GATES[C]!.off[1], GATES[C]!.off[2]],
      rot: [0.28, 0, 0],
      scale: 0.66,
      duration: T_LAND - T_DESCEND,
      ease: 'power2.inOut',
    });
    tl.call(() => {
      ghost = fx.ghost(slab, { color: mixHex(GOLD, HOT, 0.25), opacity: 0.95, intensity: 1.9, portrait: 0.9 });
      fx.tween(ghost.opacity, { value: 0, duration: 0.4, delay: 0.02, ease: 'power1.in' });
    }, [], T_DESCEND);

    // the crown bows to its king…
    weapons.forEach((w, k) => {
      const tb = 1.9 + (k === BIG ? 0.1 : k * 0.011);
      tl.to(w.st, { bow: k === BIG ? 0.12 : 0.3, duration: 0.14, ease: 'power2.out' }, tb);
    });
    // …and the treasury takes its weapons back
    const sinkOrder = [6, 7, 2, 9, 0, 1, 10, 3, 8, 11, 4, 5];
    sinkOrder.forEach((k, n) => {
      const w = weapons[k]!;
      const ts = 2.02 + n * 0.013;
      tl.call(() => {
        const g = w.ground;
        const y0 = w.surf + 0.03;
        fx.burst({
          count: 20,
          at: [g.x, y0, g.z],
          ring: { radius: [0.06, 0.12], axis: 'y' },
          velocity: { radial: [1.2, 2.4] },
          life: [0.25, 0.45],
          size: [0.016, 0.03],
          color: [HOT, GOLD],
          drag: 3.5,
          shape: 'dot',
          intensity: 3,
        });
        fx.burst({
          count: 5,
          at: [g.x, y0 + 0.02, g.z],
          spread: 0.12,
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.4, 1.2] },
          life: [0.5, 0.9],
          size: [0.016, 0.03],
          color: EMBERS,
          gravity: -1,
          drag: 1.2,
          shape: 'ember',
          intensity: 2.6,
        });
      }, [], ts);
      tl.set(w.fxv, { x: 0.8 }, ts);
      tl.to(w.st, { sink: w.len + 0.35, duration: 0.2, ease: 'power2.in' }, ts);
    });
    {
      // the giant blade stands at the King's right hand until he has nearly landed
      const w = weapons[BIG]!;
      const ts = 2.14;
      tl.call(() => {
        fx.shockwave([w.ground.x, w.surf + 0.006, w.ground.z], { color: GOLD, radius: 1.3, duration: 0.4, facing: 'y', intensity: 2.8, thickness: 0.1 });
        fx.burst({
          count: 14,
          at: [w.ground.x, w.surf + 0.05, w.ground.z],
          spread: 0.2,
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.5, 1.4] },
          life: [0.5, 0.9],
          size: [0.02, 0.036],
          color: BLOOD,
          gravity: -1,
          drag: 1.2,
          shape: 'ember',
          intensity: 2.4,
        });
      }, [], ts);
      tl.set(w.fxv, { x: 0.6 }, ts);
      tl.to(w.st, { sink: w.len + 0.45, duration: 0.24, ease: 'power2.in' }, ts);
    }

    // the gates fold shut, outermost first; the high gate first of all
    const closeOrder = [T, 10, 9, 8, 11, 4, 5, 6, 7, 2, 3];
    closeOrder.forEach((gi, n) => {
      const st = gates.st[gi]!;
      const tc = 1.7 + n * 0.016;
      const g = GATES[gi]!;
      tl.to(st, { f: 0.8, i: 1.8, warp: 0.6, duration: 0.05 }, tc);
      tl.to(st, { s: 0, duration: 0.14, ease: 'power2.in' }, tc + 0.03);
      tl.call(() => {
        fx.burst({
          count: 12,
          at: gatePos[gi]!,
          ring: { radius: g.r, axis: 'z' },
          velocity: { radial: [-3, -2] },
          life: [0.16, 0.24],
          size: [0.012, 0.024],
          color: [HOT, GOLD],
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
      }, [], tc + 0.03);
      tl.call(() => {
        fx.burst({ count: 1, at: gatePos[gi]!, life: 0.14, size: 0.26, endScale: 0.1, color: HOT, shape: 'star', intensity: 3.2, spin: 4 });
      }, [], tc + 0.17);
    });
    // the camera rises to present the King (and to keep the glass from mirroring the bright ceiling)
    tl.call(() => void fx.cameraTo(PRESENT, { duration: 0.5, ease: 'power2.out' }), [], 2.0);
    // the King's gate closes behind him — dismissed with a snap of the fingers as it shuts
    tl.to(cst, { s: 0, i: 2.2, warp: 0.5, duration: 0.17, ease: 'power3.in' }, 2.05);
    tl.call(() => fx.sfx('mythic_snap', { volume: 0.5, rate: 0.95 }), [], 2.2);
    tl.call(() => {
      fx.burst({
        count: 26,
        at: gatePos[C]!,
        ring: { radius: 0.95, axis: 'z' },
        velocity: { radial: [-4.4, -3] },
        life: [0.18, 0.26],
        size: [0.014, 0.028],
        color: [HOT, GOLD],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], 2.05);

    /* ═════ 2.30 — touchdown ═══════════════════════════════════════════ */
    tl.call(() => {
      fx.key({ color: WARM_KEY, intensity: 0.5, angle: 0.22, duration: 0.3 });
    }, [], T_LAND - 0.2);
    tl.call(() => {
      fx.post('exposure', 0.8, 0.35);
      fx.post('bloomStrength', 0.48, 0.35);
    }, [], T_LAND - 0.16);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.55, rate: 0.9 });
      fx.shockwave([ped.x, ped.y + 0.015, ped.z], { color: GOLD, radius: 2.3, duration: 0.55, facing: 'y', intensity: 3, thickness: 0.07 });
      fx.shockwave([ped.x, ped.y + 0.02, ped.z], { color: CRIMSON, radius: 1.7, duration: 0.5, facing: 'y', intensity: 3.2, thickness: 0.06, delay: 0.06 });
      fx.light([R.x, 0.45, R.z - 1.1], { color: GOLD, intensity: 8, duration: 0.35 });
      fx.flash(PALE, 0.06, 0.1);
      fx.shake(0.1);
      fx.pedestalGlow(GOLD, 3.5, 0.15);
      fx.ambience(0.3, 0.4);
      fx.post('chroma', 0, 0.2);
      slab.pulse(1.6, 0.3);
      ghost?.dispose();
      ghost = null;
      // crimson embers rise at the King's flanks only, drifting outwards: the portrait stays clear
      for (const sx of [-1, 1] as const)
        fx.stream({
          rate: 62,
          duration: 0.3,
          count: 0,
          at: [ped.x + sx * 0.98, ped.y + 0.05, ped.z - 0.12],
          spread: [0.24, 0.02, 0.36],
          velocity: { dir: [sx * 0.3, 1, 0], cone: 0.3, speed: [0.5, 1.3] },
          life: [0.55, 0.95],
          size: [0.03, 0.055],
          color: BLOOD,
          gravity: -1.1,
          drag: 1.1,
          shape: 'ember',
          intensity: 3,
        });
    }, [], T_LAND);
    tl.call(() => {
      unUpdate();
      fx.remove(armoury);
      fx.remove(gates.mesh);
    }, [], T_CLEAR);

    settle(ctx, tl, T_CLEAR - 0.02, 0.2);
    tl.to({}, { duration: 0.03 }, '>');
  },
};

export default gateOfBabylon;
