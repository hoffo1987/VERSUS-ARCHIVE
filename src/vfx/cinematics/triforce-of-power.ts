import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  max,
  dot,
  length,
  smoothstep,
  step,
  atan,
  sin,
  cos,
  mix,
  texture,
  time,
  mx_noise_float,
  positionLocal,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { SLAB } from '../../engine/layout';
import { reveal, settle, rattle, slabPoint, mixHex } from '../choreo';

/**
 * TRIFORZA DEL POTERE — Ganondorf (The Legend of Zelda). ~2.6 s (+0.45 s director prelude).
 * Gerudo sorcery, a stolen relic, and a punch that ends kingdoms.
 *
 * 0.00  Gerudo dusk. The vault drops to violet-black; a vortex of dark Gerudo magic churns open on the
 *       pedestal while a red-and-gold Gerudo crest (crescent, star, zigzag band) burns itself around the
 *       disc and a funnel of violet wisps spins up out of it.
 * 0.08  The Triforce descends: three beveled golden triangles spin down out of the dark, trailing gold,
 *       slow to a hover in a loose formation as the camera sinks to a reverent low angle…
 * 0.72  …and SNAP together into the sacred triangle-of-triangles: one metallic clang, a shimmer sweeps
 *       across the gold, a gold ring, the key light swings up onto the relic.
 * 0.92  Power is claimed. The top triangle blazes white-gold; Wisdom and Courage go cold and ashen —
 *       then flee into the dark, one to each side of the frame (and of the speakers).
 * 1.06  The vortex is sucked upward and condenses into the fist: the slab rises out of it small and dark,
 *       turned away, pulled back into a wind-up. Behind it, filling the back of the vault, the shadow of
 *       GANON looms up — boar head, horns, tusks, a Gerudo-red rim — framing the slab.
 * 1.14  The Triforce of Power dives into the slab and brands itself on the glass (the full Triforce
 *       outline, only the top piece lit — the mark on the back of his hand).
 * 1.30  Warlock Punch wind-up: the beast's eyes ignite gold, space warps inward (imploding violet rings,
 *       motes sucked in, violet edge-glow, the lens creeps in), dark flame and crackling violet bolts
 *       wrap the coiling fist.
 * 1.57  WARLOCK PUNCH. The slab drives at the lens and detonates: hit-stop, a dark-violet blast sphere
 *       that tears itself apart, a Mach train of shockwave rings racing at the camera, violet lightning,
 *       Gerudo-red edge flare, the mark white-hot, Ganon lunges and every card on the table jumps.
 * 1.57+ Blown back to a wide shot; the slab recoils to its rest pose, the shadow dissolves into embers,
 *       the crest burns out, the mark cools from white to gold and fades.
 * 1.82  Calm: a high throne frame looking down on the slab (the glass mirrors the dark table, so the
 *       portrait reads), warm gold key. Settle 2.20 → 2.38, clean portrait until 2.60.
 * (Real time runs ~0.12 s longer than the timeline because of the hit-stop.)
 */

type FU = THREE.UniformNode<'float', number>;

/* ── palette: dark violet, gold, Gerudo red ──────────────────────────────── */
const VOID = '#0D0612';
const DEEP = '#2B0D48';
const VIOLET = '#6A2CD8';
const VIOLET_KEY = '#5A2D9C';
const LILAC = '#B98CFF';
const BOLT = '#A46BFF';
const GOLD = '#FBC02D';
const GOLD_EMIS = '#FFB21E';
const GOLD_HI = '#FFE6A0';
const HOT = '#FFF6E2';
const GERUDO = '#C8261E';
const EMBER = '#FF6A24';
const ASH = '#3B3540';
const BONE = '#D9C79A';
const SMOKE = '#1A0C22';

/* ── beats (timeline seconds; the director's prelude runs before 0) ──────── */
const T_DESC = [0.08, 0.14, 0.2] as const; // power, wisdom, courage start falling
const T_NEAR = 0.6;
const T_LOCK = 0.72;
const T_CLAIM = 0.92;
const T_FLEE = 1.0;
const T_RISE = 1.06;
const T_SLAB = 1.1;
const T_COIL = 1.38;
const T_ABS0 = 1.14;
const T_ABS1 = 1.3;
const T_CHARGE = 1.3;
const T_THRUST = 1.5;
const T_PUNCH = 1.57;
/** First instant after the hit-stop (the master timeline crawls at 4 % during the freeze). */
const T_AFTER = 1.572;
const T_COOL = 1.72;
const T_CALM = 1.82;
const T_SETTLE = 2.2;
const T_END = 2.6;
const CRACKLE = [1.33, 1.375, 1.415, 1.45, 1.48] as const;

/* ── camera ──────────────────────────────────────────────────────────────── */
const OPEN: CameraPose = { position: [0, 2.35, 4.7], target: [0, 1.3, -0.9], fov: 44 };
const LOW: CameraPose = { position: [0, 1.05, 4.5], target: [0, 1.95, -1.0], fov: 45 };
const WIND: CameraPose = { position: [1.05, 1.5, 3.85], target: [-0.05, 1.62, -0.9], fov: 41 };
const BLOWN: CameraPose = { position: [-0.2, 1.85, 5.3], target: [0, 1.6, -0.6], fov: 47 };
/** Looks down on the slab by ~16°: the tilted glass mirrors the dark table, the portrait stays readable. */
const THRONE: CameraPose = { position: [0, 2.75, 4.25], target: [0, 1.38, -0.55], fov: 38 };

/* ── the Triforce ────────────────────────────────────────────────────────── */
const TRI_S = 0.76;
const TRI_H = (TRI_S * Math.sqrt(3)) / 2;
const GAP = 1.06;
const FORM_C = new THREE.Vector3(0, 2.12, -1.15);
/** Formation pitch: square to the low camera. */
const FORM_TILT = 0.18;

/* ── the brand on the glass (slab-local) ─────────────────────────────────── */
const MARK_S = 0.44;
const MARK_H = (MARK_S * Math.sqrt(3)) / 2;
const MARK_PLANE = 0.66;
const MARK_Y = 0.02;
const MARK_Z = SLAB.D / 2 + 0.014;
/** Centroid of the top (Power) piece relative to the brand centre. */
const MARK_TOP_DY = MARK_H / 3;
/** Scale at which a flying triangle matches the brand's top piece. */
const POWER_END_SCALE = MARK_S / 2 / TRI_S;

/* ── the slab's punch path (offsets from rest) ───────────────────────────── */
const RISE_OFF = [0, -0.95, -0.25] as const;
const RISE_ROT = [0.4, -0.2, 0] as const;
const WIND_OFF = [0.32, 0.1, -1.0] as const;
const WIND_ROT = [0.05, -0.55, 0.14] as const;
const COIL_OFF = [0.44, 0.15, -1.2] as const;
const COIL_ROT = [0.1, -0.74, 0.22] as const;
const PEAK_OFF = [-0.04, 0.03, 0.72] as const;
const PEAK_ROT = [-0.06, 0.18, -0.07] as const;

/* ── Ganon's shadow (design units → world plane far behind the table) ────── */
const GW_D = 7.4;
const GH_D = 5.6;
const G_W = 10;
const G_H = (G_W * GH_D) / GW_D;
const G_Y = 2.25;
const G_Z = -6.5;

/* ── pedestal dressing ───────────────────────────────────────────────────── */
const SWIRL_R = 1.05;
const SIGIL_R = 0.9;
const FUNNEL_H = 2.3;

const TAU = Math.PI * 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/* ────────────────────────────────────────────────────────────────────────── */
/*  materials & meshes                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

function alphaMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side }));
}

/* ── a beveled golden triangle (physical gold, engraved inner line, shimmer sweep) ── */
interface Tri {
  mesh: THREE.Mesh;
  glow: FU;
  hot: FU;
  dim: FU;
  op: FU;
  sweep: FU;
  final: THREE.Vector3;
}

function triangleGeometry(side: number): THREE.ExtrudeGeometry {
  const h = (side * Math.sqrt(3)) / 2;
  const shape = new THREE.Shape([new THREE.Vector2(0, (2 * h) / 3), new THREE.Vector2(-side / 2, -h / 3), new THREE.Vector2(side / 2, -h / 3)]);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.016,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.translate(0, 0, -0.03);
  return geo;
}

function makeTriangle(fx: FxScope, geo: THREE.BufferGeometry, parent: THREE.Object3D, final: THREE.Vector3): Tri {
  const glow = uniform(0.7);
  const hot = uniform(0);
  const dim = uniform(0);
  const op = uniform(1);
  const sweep = uniform(-1.5);
  const goldC = uniform(new THREE.Color(GOLD));
  const ashC = uniform(new THREE.Color(ASH));
  const emC = uniform(new THREE.Color(GOLD_EMIS));
  const hotC = uniform(new THREE.Color(HOT));
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.3, transparent: true }));
  const p = vec2(positionLocal.x, positionLocal.y);
  // exact inside distance to the triangle's edges (inradius = h / 3)
  const sd = max(max(p.y.negate(), dot(p, vec2(0.866, 0.5))), dot(p, vec2(-0.866, 0.5))).sub(TRI_H / 3);
  const engrave = smoothstep(0.013, 0.0, abs(sd.add(0.075)));
  const edge = smoothstep(-0.05, 0.0, sd);
  const band = smoothstep(0.1, 0.0, abs(p.x.mul(0.55).add(p.y).sub(sweep)));
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
  const pattern = engrave.mul(1.6).add(edge.mul(0.7)).add(fres.mul(0.8)).add(0.22);
  mat.colorNode = mix(goldC, ashC, dim);
  mat.roughnessNode = mix(float(0.28), float(0.62), dim);
  mat.emissiveNode = mix(emC, hotC, hot)
    .mul(glow)
    .mul(pattern)
    .mul(float(1).sub(dim.mul(0.92)))
    .add(hotC.mul(band).mul(2.2));
  mat.opacityNode = op;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 19;
  mesh.visible = false;
  parent.add(mesh);
  return { mesh, glow, hot, dim, op, sweep, final };
}

/* ── the brand: full Triforce outline, only the top (Power) piece lit ─────── */
interface Mark {
  mesh: THREE.Mesh;
  glow: FU;
  hot: FU;
  op: FU;
}

function makeMark(fx: FxScope, parent: THREE.Object3D): Mark {
  const glow = uniform(0);
  const hot = uniform(0);
  const op = uniform(0);
  const goldC = uniform(new THREE.Color(GOLD));
  const hotC = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx, THREE.FrontSide);
  const p = uv().sub(0.5).mul(MARK_PLANE);
  const sdBig = max(max(p.y.negate(), dot(p, vec2(0.866, 0.5))), dot(p, vec2(-0.866, 0.5))).sub(MARK_H / 3);
  const sdMid = max(max(p.y, dot(p, vec2(0.866, -0.5))), dot(p, vec2(-0.866, -0.5))).sub(MARK_H / 6);
  const inBig = step(sdBig, 0.0);
  const lines = smoothstep(0.009, 0.0, abs(sdBig)).add(smoothstep(0.007, 0.0, abs(sdMid)).mul(inBig));
  const top = inBig.mul(step(MARK_H / 6 + 0.006, p.y));
  const bottoms = inBig.mul(step(p.y, MARK_H / 6)).mul(step(0.006, sdMid));
  const halo = smoothstep(0.075, 0.0, sdBig).mul(step(0.0, sdBig)).mul(0.3);
  mat.colorNode = mix(goldC, hotC, hot).mul(glow);
  mat.opacityNode = lines.mul(0.9).add(top.mul(0.78)).add(bottoms.mul(0.1)).add(halo).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(MARK_PLANE, MARK_PLANE), mat);
  mesh.position.set(0, MARK_Y, MARK_Z);
  mesh.renderOrder = 28;
  mesh.frustumCulled = false;
  fx.add(mesh, parent);
  return { mesh, glow, hot, op };
}

/* ── the Gerudo vortex on the pedestal (normal blend: it darkens AND glows) ── */
interface Swirl {
  mesh: THREE.Mesh;
  op: FU;
  phase: FU;
}

function makeSwirl(fx: FxScope): Swirl {
  const op = uniform(0);
  const phase = uniform(0);
  const voidC = uniform(new THREE.Color(VOID));
  const violetC = uniform(new THREE.Color(VIOLET));
  const redC = uniform(new THREE.Color(GERUDO));
  const goldC = uniform(new THREE.Color(GOLD));
  const mat = alphaMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const a = atan(q.y, q.x);
  // noise sampled in a frame that turns with the arms (no seam: the arms use 3·θ, periodic)
  const ca = cos(phase.mul(0.667));
  const sa = sin(phase.mul(0.667));
  const qr = vec2(q.x.mul(ca).sub(q.y.mul(sa)), q.x.mul(sa).add(q.y.mul(ca)));
  const n = mx_noise_float(vec3(qr.mul(3.2), time.mul(0.5))).mul(0.5).add(0.5);
  const arms = sin(a.mul(3.0).sub(r.mul(8.0)).add(phase.mul(2.0))).mul(0.5).add(0.5);
  const m = smoothstep(0.35, 0.95, arms.mul(0.7).add(n.mul(0.5)));
  const fringe = m.mul(float(1).sub(m)).mul(4.0);
  const outer = smoothstep(1.0, 0.62, r);
  const eye = smoothstep(0.0, 0.22, r);
  mat.colorNode = mix(voidC, violetC.mul(1.7), m.pow(2.0))
    .mul(eye.mul(0.75).add(0.25))
    .add(redC.mul(fringe).mul(0.9))
    .add(goldC.mul(smoothstep(0.9, 1.0, m)).mul(0.35));
  mat.opacityNode = m.mul(0.45).add(0.5).mul(outer).mul(op);
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(SWIRL_R, 72), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 16;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, op, phase };
}

/* ── a funnel of violet wisps spinning up out of the vortex ──────────────── */
interface Funnel {
  mesh: THREE.Mesh;
  op: FU;
  phase: FU;
}

function makeFunnel(fx: FxScope): Funnel {
  const op = uniform(0);
  const phase = uniform(0);
  const violetC = uniform(new THREE.Color(VIOLET));
  const lilacC = uniform(new THREE.Color(LILAC));
  const mat = additiveMat(fx);
  const u = uv().x;
  const v = uv().y;
  const ang = u.mul(TAU);
  // 6 whole turns around the seam + noise sampled on a circle: no seam on the camera side
  const streak = sin(ang.mul(6.0).add(v.mul(7.0)).sub(phase.mul(3.0))).mul(0.5).add(0.5);
  const nn = mx_noise_float(vec3(cos(ang).mul(1.6), sin(ang).mul(1.6), v.mul(3.0).sub(phase.mul(0.8)))).mul(0.5).add(0.5);
  const m = smoothstep(0.55, 1.0, streak.mul(0.65).add(nn.mul(0.5)));
  const face = abs(dot(normalView, positionViewDirection)).pow(0.8);
  mat.colorNode = violetC.mul(1.3).add(lilacC.mul(m.pow(4.0)).mul(0.8));
  mat.opacityNode = m.mul(float(1).sub(v).pow(1.3)).mul(smoothstep(0.0, 0.12, v)).mul(face).mul(op).mul(0.8);
  const geo = new THREE.CylinderGeometry(1.25, 0.42, FUNNEL_H, 48, 1, true);
  geo.translate(0, FUNNEL_H / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, op, phase };
}

/* ── the Gerudo crest burned around the pedestal disc ────────────────────── */
function sigilTexture(fx: FxScope): THREE.CanvasTexture {
  const N = 1024;
  const S = N / 2;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const px = (x: number): number => S + x * S;
  const py = (y: number): number => S - y * S;
  g.strokeStyle = '#FFFFFF';
  g.fillStyle = '#FFFFFF';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const ring = (r: number, w: number): void => {
    g.lineWidth = w * S;
    g.beginPath();
    g.arc(S, S, r * S, 0, TAU);
    g.stroke();
  };
  const poly = (pts: readonly (readonly [number, number])[]): void => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(px(x), py(y)) : g.lineTo(px(x), py(y))));
    g.closePath();
    g.fill();
  };
  ring(0.955, 0.03);
  ring(0.875, 0.012);
  ring(0.66, 0.008);
  // diamonds between the outer rings
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r = 0.915;
    poly([
      [ca * (r + 0.026), sa * (r + 0.026)],
      [ca * r - sa * 0.014, sa * r + ca * 0.014],
      [ca * (r - 0.026), sa * (r - 0.026)],
      [ca * r + sa * 0.014, sa * r - ca * 0.014],
    ]);
  }
  // Gerudo zigzag band
  g.lineWidth = 0.014 * S;
  g.beginPath();
  for (let k = 0; k <= 48; k++) {
    const a = (k / 48) * TAU;
    const r = k % 2 ? 0.735 : 0.825;
    const x = px(Math.cos(a) * r);
    const y = py(Math.sin(a) * r);
    if (k === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.stroke();
  // crest: crescent bowl + four-point star
  g.beginPath();
  g.arc(px(0), py(-0.07), 0.34 * S, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.arc(px(0), py(0.05), 0.33 * S, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'source-over';
  poly([
    [0, 0.44],
    [0.06, 0.17],
    [0.18, 0.11],
    [0.06, 0.05],
    [0, -0.16],
    [-0.06, 0.05],
    [-0.18, 0.11],
    [-0.06, 0.17],
  ]);
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

interface Sigil {
  mesh: THREE.Mesh;
  op: FU;
  trace: FU;
  inten: FU;
}

function makeSigil(fx: FxScope): Sigil {
  const tex = sigilTexture(fx);
  const op = uniform(0);
  const trace = uniform(0);
  const inten = uniform(2.2);
  const redC = uniform(new THREE.Color(GERUDO));
  const goldC = uniform(new THREE.Color(GOLD));
  const hotC = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const angN = atan(q.y, q.x).div(TAU).add(0.5);
  const shapeA = texture(tex, uv()).a;
  const drawn = smoothstep(trace, trace.sub(0.03), angN);
  const front = smoothstep(0.035, 0.0, abs(angN.sub(trace))).mul(step(trace, 1.0));
  mat.colorNode = mix(goldC, redC, smoothstep(0.45, 0.7, r)).mul(inten).add(hotC.mul(front).mul(inten).mul(1.5));
  mat.opacityNode = shapeA.mul(drawn.add(front)).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIGIL_R * 2, SIGIL_R * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, op, trace, inten };
}

/* ── imploding ring: space folding in on the fist ────────────────────────── */
interface Implode {
  mesh: THREE.Mesh;
  prog: FU;
  op: FU;
}

function makeImplode(fx: FxScope): Implode {
  const prog = uniform(1);
  const op = uniform(0);
  const violetC = uniform(new THREE.Color(VIOLET));
  const lilacC = uniform(new THREE.Color(LILAC));
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const d = abs(r.sub(prog));
  const band = smoothstep(0.07, 0.0, d);
  const core = smoothstep(0.018, 0.0, d);
  const spokes = mx_noise_float(vec3(q.div(r.max(1e-4)).mul(4.0), r.mul(3.0).add(time.mul(2.0)))).mul(0.4).add(0.75);
  mat.colorNode = violetC.mul(2.2).add(lilacC.mul(core).mul(1.8));
  mat.opacityNode = band.mul(spokes).add(core.mul(0.5)).mul(smoothstep(0.0, 0.15, prog)).mul(step(r, 1.0)).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, prog, op };
}

/* ── the Warlock Punch blast: a dark-violet sphere that burns itself open ── */
interface Blast {
  mesh: THREE.Mesh;
  thr: FU;
  op: FU;
}

function makeBlast(fx: FxScope): Blast {
  const thr = uniform(-0.4);
  const op = uniform(1);
  const voidC = uniform(new THREE.Color(VOID));
  const violetC = uniform(new THREE.Color(VIOLET));
  const emberC = uniform(new THREE.Color(EMBER));
  const goldC = uniform(new THREE.Color(GOLD));
  const mat = alphaMat(fx, THREE.FrontSide);
  const n1 = mx_noise_float(positionLocal.mul(2.6).add(vec3(0, time.mul(-1.6), 0))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(positionLocal.mul(6.5).add(3.1)).mul(0.5).add(0.5);
  const nn = n1.mul(0.7).add(n2.mul(0.3));
  const alive = smoothstep(thr, thr.add(0.06), nn);
  const burn = smoothstep(thr.add(0.24), thr, nn);
  const rim = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const lit = burn.add(rim.mul(0.55)).min(1.0);
  mat.colorNode = mix(voidC, violetC.mul(3.0), lit)
    .add(emberC.mul(burn.pow(4.0)).mul(2.2))
    .add(goldC.mul(burn.pow(10.0)).mul(2.0));
  mat.opacityNode = alive.mul(rim.mul(0.15).add(0.85)).mul(op);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, thr, op };
}

/* ── Ganon's shadow: boar head, horns, tusks, burning eyes ─────────────────
   Opaque canvas, one mask per channel: R = silhouette, G = tusks, B = eyes (+ glow). */
function ganonTexture(fx: FxScope): THREE.CanvasTexture {
  const cw = 1024;
  const ch = Math.round((cw * GH_D) / GW_D);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d')!;
  const X = (x: number): number => ((x + GW_D / 2) / GW_D) * cw;
  const Y = (y: number): number => ((GH_D / 2 - y) / GH_D) * ch;
  type Pt = readonly number[];
  /** Path from [x, y] points; a 4-tuple [cx, cy, x, y] is a quadratic curve. */
  const shape = (pts: readonly Pt[]): void => {
    g.beginPath();
    pts.forEach((p, i) => {
      if (p.length === 4) g.quadraticCurveTo(X(p[0]!), Y(p[1]!), X(p[2]!), Y(p[3]!));
      else if (i === 0) g.moveTo(X(p[0]!), Y(p[1]!));
      else g.lineTo(X(p[0]!), Y(p[1]!));
    });
    g.closePath();
    g.fill();
  };
  const mirror = (pts: readonly Pt[]): Pt[] => pts.map((p) => (p.length === 4 ? [-p[0]!, p[1]!, -p[2]!, p[3]!] : [-p[0]!, p[1]!]));
  const both = (pts: readonly Pt[]): void => {
    shape(pts);
    shape(mirror(pts));
  };
  const ellipse = (cx: number, cy: number, rx: number, ry: number): void => {
    g.beginPath();
    g.ellipse(X(cx), Y(cy), (rx / GW_D) * cw, (ry / GH_D) * ch, 0, 0, TAU);
    g.fill();
  };
  const shoulderY = (x: number): number =>
    x <= 1.25 ? -0.25 : x <= 2.1 ? -0.25 - ((x - 1.25) / 0.85) * 0.35 : -0.6 - Math.pow((x - 2.1) / 1.6, 1.3) * 1.1;
  const TUSK: Pt[] = [
    [-0.62, -1.05],
    [-1.75, -1.3, -1.95, -0.05],
    [-1.55, -0.85, -0.7, -0.68],
  ];

  g.fillStyle = '#000000';
  g.fillRect(0, 0, cw, ch);

  // R — the beast
  g.fillStyle = '#FF0000';
  // shoulders
  shape([
    [-3.7, -2.8],
    [3.7, -2.8],
    [3.7, -1.7],
    [3.05, -0.95, 2.1, -0.6],
    [1.25, -0.25],
    [-1.25, -0.25],
    [-2.1, -0.6],
    [-3.05, -0.95, -3.7, -1.7],
  ]);
  // bristling mane over the shoulders, leaning outwards
  for (let i = 0; i < 6; i++) {
    const x = 0.95 + i * 0.42;
    const y = shoulderY(x);
    both([
      [-(x - 0.2), y - 0.12],
      [-(x + 0.32 + i * 0.04), y + 0.62 - i * 0.05],
      [-(x + 0.2), y - 0.14],
    ]);
  }
  // skull
  shape([
    [0, 2.0],
    [0.95, 1.98, 1.32, 1.45],
    [1.52, 0.7],
    [1.38, -0.22],
    [0.92, -0.82],
    [-0.92, -0.82],
    [-1.38, -0.22],
    [-1.52, 0.7],
    [-1.32, 1.45],
    [-0.95, 1.98, 0, 2.0],
  ]);
  // crest of bristles
  shape([
    [-0.62, 1.88],
    [-0.5, 2.42],
    [-0.24, 1.99],
    [0, 2.6],
    [0.24, 1.99],
    [0.5, 2.42],
    [0.62, 1.88],
  ]);
  // ears, flared sideways
  both([
    [-1.4, 1.05],
    [-2.55, 1.35],
    [-2.0, 0.95, -1.45, 0.55],
  ]);
  // horns sweeping out and up
  both([
    [-1.1, 1.45],
    [-2.05, 1.5, -2.2, 2.85],
    [-1.7, 1.95, -0.7, 1.85],
  ]);
  // snout bridge, nose plate, jaw, tusks
  shape([
    [-0.42, 0.6],
    [-0.6, -0.5],
    [0.6, -0.5],
    [0.42, 0.6],
  ]);
  ellipse(0, -0.68, 0.56, 0.36);
  shape([
    [-0.95, -0.5],
    [-0.72, -1.25],
    [0.72, -1.25],
    [0.95, -0.5],
  ]);
  both(TUSK);
  // nostrils: the backlight shows through
  g.fillStyle = '#000000';
  ellipse(-0.19, -0.72, 0.075, 0.11);
  ellipse(0.19, -0.72, 0.075, 0.11);

  // G — tusks (pale bone), B — eyes with their glow
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = '#00FF00';
  both(TUSK);
  g.fillStyle = '#0000FF';
  g.shadowColor = '#0000FF';
  g.shadowBlur = 26;
  both([
    [-0.98, 1.02],
    [-0.3, 0.8],
    [-0.34, 0.66],
    [-0.92, 0.86],
  ]);
  g.shadowBlur = 0;
  g.globalCompositeOperation = 'source-over';

  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

interface Ganon {
  mesh: THREE.Mesh;
  op: FU;
  glow: FU;
  rim: FU;
  eyes: FU;
  diss: FU;
}

function makeGanon(fx: FxScope): Ganon {
  const tex = ganonTexture(fx);
  const op = uniform(0);
  const glow = uniform(0);
  const rim = uniform(0);
  const eyes = uniform(0);
  const diss = uniform(-0.25);
  const voidC = uniform(new THREE.Color(VOID));
  const deepC = uniform(new THREE.Color(DEEP));
  const violetC = uniform(new THREE.Color(VIOLET));
  const redC = uniform(new THREE.Color(GERUDO));
  const goldC = uniform(new THREE.Color(GOLD));
  const boneC = uniform(new THREE.Color(BONE));
  const mat = alphaMat(fx);
  const tUv = uv();
  const c = texture(tex, tUv);
  const s = c.r;
  const tusk = c.g;
  const eye = c.b;
  // 8-tap neighbourhood of the silhouette → inner rim + outer halo
  const dx = 0.006;
  const dy = (dx * GW_D) / GH_D;
  const tap = (ox: number, oy: number) => texture(tex, tUv.add(vec2(ox, oy))).r;
  const dd = 0.7;
  const avg = tap(dx, 0)
    .add(tap(-dx, 0))
    .add(tap(0, dy))
    .add(tap(0, -dy))
    .add(tap(dx * dd, dy * dd))
    .add(tap(-dx * dd, dy * dd))
    .add(tap(dx * dd, -dy * dd))
    .add(tap(-dx * dd, -dy * dd))
    .mul(1 / 8);
  const rimIn = s.mul(float(1).sub(avg)).mul(2.0).min(1.0);
  const halo = float(1).sub(s).mul(avg);
  // churning violet backlight (dark flames rising), faded to nothing at the plane's edges
  const p = tUv.sub(0.5).mul(vec2(GW_D, GH_D));
  const q = p.sub(vec2(0, 0.9)).mul(vec2(0.78, 1.0));
  const gl = float(1).sub(smoothstep(0.0, 3.2, length(q))).pow(1.5);
  const churn = mx_noise_float(vec3(p.x.mul(0.9), p.y.mul(0.6).sub(time.mul(0.9)), time.mul(0.3))).mul(0.5).add(0.5);
  const streak = mx_noise_float(vec3(p.x.mul(3.2), p.y.mul(0.45).sub(time.mul(1.5)), 2.0)).mul(0.5).add(0.5);
  const edgeFade = smoothstep(0.0, 0.12, tUv.x)
    .mul(smoothstep(1.0, 0.88, tUv.x))
    .mul(smoothstep(0.0, 0.14, tUv.y))
    .mul(smoothstep(1.0, 0.86, tUv.y));
  const field = gl.mul(churn.mul(0.7).add(0.35)).mul(streak.mul(0.55).add(0.65)).mul(edgeFade);
  const back = mix(deepC, violetC, gl.pow(0.8))
    .mul(field)
    .mul(glow)
    .add(redC.mul(field.mul(gl.pow(3.0))).mul(glow).mul(0.5));
  const body = voidC.mul(churn.mul(0.25).add(0.15));
  // dissolve into embers
  const dn = mx_noise_float(vec3(p.mul(1.3), time.mul(0.6))).mul(0.5).add(0.5);
  const keep = smoothstep(diss, diss.add(0.18), dn);
  const burnFront = keep.mul(float(1).sub(keep)).mul(4.0);
  const sideFade = smoothstep(0.0, 0.1, tUv.x).mul(smoothstep(1.0, 0.9, tUv.x)).mul(smoothstep(0.0, 0.12, tUv.y));
  mat.colorNode = mix(back.add(redC.mul(halo).mul(rim).mul(1.4)), body, s)
    .add(redC.mul(rimIn).mul(rim).mul(1.6))
    .add(boneC.mul(tusk).mul(s).mul(rim).mul(0.35))
    .add(goldC.mul(eye).mul(eyes))
    .add(violetC.mul(burnFront).mul(s).mul(2.4));
  mat.opacityNode = max(max(field.mul(glow).min(1.0), s.mul(sideFade)), eye.mul(eyes).min(1.0)).mul(keep).mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(G_W, G_H), mat);
  mesh.position.set(0, G_Y, G_Z);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, op, glow, rim, eyes, diss };
}

/* ────────────────────────────────────────────────────────────────────────── */

const triforceOfPower: CinematicDef = {
  id: 'triforce-of-power',
  title: 'TRIFORZA DEL POTERE',
  subtitle: 'Ganondorf — Il potere non si chiede: si prende.',
  owner: 'ganondorf',
  fn: (ctx, tl) => {
    const { fx, slab, rest, pedestalTop, tableSlabs, character } = ctx;
    const rig = ctx.sm.rig;
    const sig = character.vfx.sfxKey || 'mythic_thunder';
    const smokeTint = mixHex(ctx.colors.primaryHex, VOID, 0.45);
    const R = rest.position;
    const RR = rest.rotation;

    /* scratch (no allocation in per-frame hooks) */
    const fist = new THREE.Vector3().copy(R);
    const markL = new THREE.Vector3();
    const absStart = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const pedC = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.012, pedestalTop.z);
    const hit = new THREE.Vector3(R.x + PEAK_OFF[0], R.y + PEAK_OFF[1], R.z + PEAK_OFF[2] + 0.3);
    const windAim = new THREE.Vector3(R.x + WIND_OFF[0], R.y + WIND_OFF[1], R.z + WIND_OFF[2]);

    /* ── build ─────────────────────────────────────────────────────────── */
    const swirl = makeSwirl(fx);
    swirl.mesh.position.copy(pedC);
    const funnel = makeFunnel(fx);
    funnel.mesh.position.set(pedC.x, pedC.y, pedC.z);
    const sigil = makeSigil(fx);
    sigil.mesh.position.set(pedC.x, pedC.y + 0.006, pedC.z);
    const ganon = makeGanon(fx);
    const blast = makeBlast(fx);
    blast.mesh.position.copy(hit);
    const implodes = [makeImplode(fx), makeImplode(fx), makeImplode(fx)];
    const mark = makeMark(fx, slab.body);

    const formation = fx.add(new THREE.Group());
    formation.position.copy(FORM_C);
    formation.rotation.x = FORM_TILT;
    formation.updateWorldMatrix(true, false);
    const triGeo = triangleGeometry(TRI_S);
    const power = makeTriangle(fx, triGeo, formation, new THREE.Vector3(0, ((2 * TRI_H) / 3) * GAP, 0));
    const wisdom = makeTriangle(fx, triGeo, formation, new THREE.Vector3((-TRI_S / 2) * GAP, (-TRI_H / 3) * GAP, 0));
    const courage = makeTriangle(fx, triGeo, formation, new THREE.Vector3((TRI_S / 2) * GAP, (-TRI_H / 3) * GAP, 0));
    const tris = [power, wisdom, courage] as const;
    const STARTS = [
      [0, 4.6, -0.6],
      [-2.4, 3.6, 0.6],
      [2.4, 3.9, 0.6],
    ] as const;
    const SPINS = [5 * Math.PI, -4 * Math.PI, 4 * Math.PI] as const;
    const PANS = [0, -0.5, 0.5] as const;

    const st = { spin: 1.6, absorb: 0 };
    let stopAura: (() => void) | null = null;
    let stopFlame: (() => void) | null = null;
    let stopPowerTrail: ((fade?: number) => void) | null = null;
    let stopPunchTrail: ((fade?: number) => void) | null = null;
    const descentTrails: ((fade?: number) => void)[] = [];

    fx.onUpdate((dt) => {
      const ph = swirl.phase.value + dt * st.spin;
      swirl.phase.value = ph;
      funnel.phase.value = ph;
      if (slab.group.visible) slabPoint(ctx, 0, 0, 0.08, fist);
      const a = st.absorb;
      if (a > 0 && a < 1) {
        // the Triforce of Power dives into the slab, homing on the brand's top piece
        slabPoint(ctx, 0, MARK_Y + MARK_TOP_DY, MARK_Z, markL);
        formation.worldToLocal(markL);
        const m = power.mesh;
        m.position.lerpVectors(absStart, markL, a);
        m.position.y += Math.sin(Math.PI * a) * 0.35;
        m.scale.setScalar(1 + (POWER_END_SCALE - 1) * a);
        m.rotation.set(0, 0, a * TAU);
      }
    });

    /* ── BEAT 1 · Gerudo dusk ──────────────────────────────────────────── */
    tl.call(() => {
      rig.breathing = 0.4;
      fx.ambience(0.07, 0.35);
      fx.key({ color: VIOLET_KEY, intensity: 0.5, angle: 0.24, duration: 0.35, aim: pedC });
      fx.post('saturation', 0.9, 0.4);
      fx.post('vignette', 1.15, 0.4);
      fx.pedestalGlow(VIOLET, 2.2, 0.3);
      fx.haze(VIOLET, 0.6, 1.2);
      void fx.cameraTo(OPEN, { duration: 0.5, ease: 'power2.out' });
      fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.7 });
      fx.sfx('vfx_shadow', { volume: 0.7, rate: 0.75 });
      // dark smoke spiralling in over the pedestal
      fx.burst({
        count: 26,
        at: [pedC.x, pedC.y + 0.1, pedC.z],
        ring: { radius: [0.9, 1.4] },
        velocity: { radial: [-0.6, -1.0], swirl: [1.2, 2.0], dir: [0, 1, 0], cone: 0.3, speed: [0.1, 0.4] },
        life: [0.9, 1.4],
        size: [0.25, 0.5],
        endScale: 1.8,
        color: [smokeTint, SMOKE, DEEP],
        drag: 1.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
      // violet and Gerudo-red embers drawn up the funnel
      fx.stream({
        count: 0,
        rate: 40,
        duration: 1.05,
        at: pedC,
        ring: { radius: [0.4, 0.9] },
        velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.8, 1.6], swirl: [1.0, 1.8] },
        life: [0.6, 1.0],
        size: [0.015, 0.03],
        color: [VIOLET, LILAC, GERUDO],
        drag: 0.6,
        shape: 'ember',
        intensity: [1.5, 2.6],
      });
    }, [], 0);
    tl.to(swirl.op, { value: 1, duration: 0.3, ease: 'power2.out' }, 0);
    tl.to(funnel.op, { value: 1, duration: 0.35, ease: 'power1.out' }, 0.05);
    tl.set(sigil.op, { value: 1 }, 0.04);
    tl.fromTo(sigil.trace, { value: 0 }, { value: 1.04, duration: 0.5, ease: 'power2.inOut', immediateRender: false }, 0.04);

    /* ── BEAT 2 · the Triforce descends ────────────────────────────────── */
    tris.forEach((tri, i) => {
      const t0 = T_DESC[i]!;
      const s0 = STARTS[i]!;
      const f = tri.final;
      const sign = i === 1 ? -1 : 1;
      tl.set(tri.mesh, { visible: true }, t0);
      tl.fromTo(
        tri.mesh.position,
        { x: s0[0], y: s0[1], z: s0[2] },
        { x: f.x * 1.35, y: f.y * 1.35 + 0.08, z: 0.25, duration: T_NEAR - t0, ease: 'power3.out', immediateRender: false },
        t0,
      );
      tl.fromTo(
        tri.mesh.rotation,
        { x: 0.9, y: SPINS[i]!, z: 0 },
        { x: 0.12, y: 0.4 * sign, z: 0, duration: T_NEAR - t0, ease: 'power3.out', immediateRender: false },
        t0,
      );
      // the magnetic snap into formation
      tl.to(tri.mesh.position, { x: f.x, y: f.y, z: f.z, duration: T_LOCK - T_NEAR, ease: 'power3.in' }, T_NEAR);
      tl.to(tri.mesh.rotation, { x: 0, y: 0, duration: T_LOCK - T_NEAR, ease: 'power3.in' }, T_NEAR);
      tl.call(() => {
        descentTrails.push(fx.trail(tri.mesh, { color: GOLD, width: 0.12, length: 24, intensity: 2.2 }));
        fx.sfx('card_whoosh', { volume: 0.38, rate: 0.6 + i * 0.07, pan: PANS[i]!, delay: 0.01 });
      }, [], t0);
    });
    tl.call(() => void fx.cameraTo(LOW, { duration: 0.62, ease: 'power2.inOut' }), [], 0.38);

    // LOCK — one clang, a shimmer across the gold
    tl.call(() => {
      for (const stop of descentTrails) stop(0.25);
      fx.sfx('rarity_rare', { volume: 0.85, rate: 0.72 });
      fx.sfx('card_place', { volume: 0.6, rate: 0.62 });
      fx.flash(GOLD_HI, 0.22, 0.3);
      fx.shockwave(FORM_C, { color: GOLD, radius: 2.4, duration: 0.6, facing: 'camera', intensity: 2.2, thickness: 0.05 });
      tmp.copy(FORM_C).setZ(FORM_C.z + 0.8);
      fx.light(tmp, { color: GOLD, intensity: 28, duration: 0.9, distance: 9 });
      fx.burst({
        count: 36,
        at: FORM_C,
        spread: [0.7, 0.6, 0.05],
        velocity: { radial: [0.5, 1.6] },
        life: [0.5, 1.0],
        size: [0.03, 0.07],
        color: [GOLD, GOLD_HI, HOT],
        drag: 1.5,
        gravity: 0.6,
        shape: 'star',
        spin: [-4, 4],
        intensity: [2, 3.2],
      });
      fx.key({ color: GOLD, intensity: 0.9, angle: 0.3, duration: 0.2, aim: FORM_C });
      fx.haze(GOLD, 0.8, 1.0);
      fx.shake(0.18);
    }, [], T_LOCK);
    for (const tri of tris) {
      tl.fromTo(tri.sweep, { value: -0.8 }, { value: 1.0, duration: 0.42, ease: 'power1.inOut', immediateRender: false }, T_LOCK);
      tl.to(tri.glow, { value: 2.6, duration: 0.05, ease: 'none' }, T_LOCK);
      tl.to(tri.glow, { value: 1.3, duration: 0.3, ease: 'power2.out' }, T_LOCK + 0.05);
    }

    /* ── BEAT 3 · Power is claimed; Wisdom and Courage flee ────────────── */
    tl.to(power.glow, { value: 6.5, duration: 0.12, ease: 'power2.in' }, T_CLAIM);
    tl.to(power.hot, { value: 0.65, duration: 0.12, ease: 'power2.in' }, T_CLAIM);
    tl.to([wisdom.glow, courage.glow], { value: 0.05, duration: 0.14, ease: 'power2.out' }, T_CLAIM);
    tl.to([wisdom.dim, courage.dim], { value: 1, duration: 0.18, ease: 'power2.out' }, T_CLAIM);
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.85, rate: 0.8 });
      power.mesh.getWorldPosition(tmp);
      fx.light(tmp, { color: GOLD_HI, intensity: 40, attack: 0.08, duration: 0.6, distance: 8 });
      fx.burst({
        count: 28,
        at: tmp,
        spread: 0.25,
        velocity: { radial: [1.5, 3.2] },
        life: [0.3, 0.6],
        size: [0.025, 0.05],
        color: [GOLD_HI, HOT, GOLD],
        drag: 2,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
      fx.sphere(tmp, { mode: 'shell', radius: 0.9, duration: 0.4, color: GOLD, intensity: 1.2 });
      fx.key({ color: GOLD_HI, intensity: 1.1, duration: 0.12 });
      fx.pedestalGlow(GOLD, 3.2, 0.15);
    }, [], T_CLAIM + 0.08);

    for (const [tri, side] of [
      [wisdom, -1],
      [courage, 1],
    ] as const) {
      tl.to(tri.mesh.position, { x: tri.final.x + side * 2.6, y: tri.final.y - 1.5, z: -1.4, duration: 0.32, ease: 'power2.in' }, T_FLEE);
      tl.to(tri.mesh.rotation, { y: side * Math.PI * 2.2, z: -side * 0.8, duration: 0.32, ease: 'power2.in' }, T_FLEE);
      tl.to(tri.op, { value: 0, duration: 0.18, ease: 'power1.in' }, T_FLEE + 0.14);
      tl.set(tri.mesh, { visible: false }, T_FLEE + 0.33);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.85, pan: -0.65, delay: 0.01 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.95, pan: 0.65, delay: 0.04 });
    }, [], T_FLEE);

    /* ── BEAT 4 · the fist forms; Ganon looms ──────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(WIND, { duration: 0.46, ease: 'power3.inOut' });
      rig.dutch(-0.1, 0.5);
      fx.sfx('vfx_shadow', { volume: 0.9, rate: 0.55 });
      fx.sfx('mythic_rumble', { volume: 0.75, rate: 0.5 });
      fx.key({ color: VIOLET_KEY, intensity: 0.6, angle: 0.2, duration: 0.3, aim: windAim });
      fx.ambience(0.05, 0.3);
      fx.post('saturation', 0.8, 0.4);
      fx.edgeGlow(VIOLET, 0.35, 0.4);
      fx.burst({
        count: 30,
        at: [pedC.x, pedC.y + 0.2, pedC.z],
        spread: [0.4, 0.1, 0.4],
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.2, 2.6], swirl: [0.8, 1.6] },
        life: [0.6, 1.0],
        size: [0.3, 0.6],
        endScale: 2,
        color: [smokeTint, SMOKE],
        drag: 1.8,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.75,
      });
    }, [], T_RISE);
    // the vortex is sucked up into the fist
    tl.to(st, { spin: 9, duration: 0.3, ease: 'power2.in' }, T_RISE);
    tl.to(funnel.mesh.scale, { x: 0.15, z: 0.15, duration: 0.3, ease: 'power3.in' }, T_RISE);
    tl.to(funnel.op, { value: 0, duration: 0.2, ease: 'power1.in' }, T_RISE + 0.14);
    tl.to(swirl.mesh.scale, { x: 0.25, y: 0.25, duration: 0.42, ease: 'power3.in' }, T_RISE);
    tl.to(swirl.op, { value: 0, duration: 0.2, ease: 'power1.in' }, T_RISE + 0.26);
    tl.to(sigil.inten, { value: 1.1, duration: 0.3, ease: 'power1.out' }, T_RISE);

    // Ganon's shadow rises behind the table
    tl.set(ganon.mesh, { visible: true }, T_RISE);
    tl.fromTo(ganon.mesh.position, { y: G_Y - 2.4 }, { y: G_Y, duration: 0.42, ease: 'power3.out', immediateRender: false }, T_RISE);
    tl.fromTo(ganon.op, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.out', immediateRender: false }, T_RISE);
    tl.fromTo(ganon.glow, { value: 0 }, { value: 1, duration: 0.4, ease: 'power1.out', immediateRender: false }, T_RISE);
    tl.to(ganon.rim, { value: 1.4, duration: 0.25, ease: 'power1.out' }, T_RISE + 0.1);
    tl.to(ganon.mesh.scale, { x: 1.04, y: 1.04, duration: 0.27, ease: 'sine.inOut' }, T_CHARGE);

    // the slab rises out of the vortex, small and dark, turned away into the wind-up
    reveal(ctx, tl, T_SLAB);
    tl.fromTo(
      slab.group.position,
      { x: R.x + RISE_OFF[0], y: R.y + RISE_OFF[1], z: R.z + RISE_OFF[2] },
      { x: R.x + WIND_OFF[0], y: R.y + WIND_OFF[1], z: R.z + WIND_OFF[2], duration: T_COIL - T_SLAB, ease: 'power3.out', immediateRender: false },
      T_SLAB,
    );
    tl.fromTo(
      slab.group.rotation,
      { x: RR.x + RISE_ROT[0], y: RR.y + RISE_ROT[1], z: RR.z + RISE_ROT[2] },
      { x: RR.x + WIND_ROT[0], y: RR.y + WIND_ROT[1], z: RR.z + WIND_ROT[2], duration: T_COIL - T_SLAB, ease: 'power2.out', immediateRender: false },
      T_SLAB,
    );
    tl.fromTo(slab.group.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1, y: 1, z: 1, duration: T_COIL - T_SLAB, ease: 'power3.out', immediateRender: false }, T_SLAB);
    // coil: pulled further back, twisting away
    tl.to(slab.group.position, { x: R.x + COIL_OFF[0], y: R.y + COIL_OFF[1], z: R.z + COIL_OFF[2], duration: T_THRUST - T_COIL, ease: 'sine.inOut' }, T_COIL);
    tl.to(slab.group.rotation, { x: RR.x + COIL_ROT[0], y: RR.y + COIL_ROT[1], z: RR.z + COIL_ROT[2], duration: T_THRUST - T_COIL, ease: 'sine.inOut' }, T_COIL);

    // the Triforce of Power dives into the slab and brands the glass
    tl.call(() => {
      absStart.copy(power.mesh.position);
      stopPowerTrail = fx.trail(power.mesh, { color: GOLD, width: 0.09, length: 20, intensity: 2.6 });
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.25, delay: 0.01 });
    }, [], T_ABS0);
    tl.to(st, { absorb: 1, duration: T_ABS1 - T_ABS0, ease: 'power2.in' }, T_ABS0);
    tl.set(power.mesh, { visible: false }, T_ABS1);
    tl.call(() => {
      stopPowerTrail?.(0.15);
      fx.sfx('rarity_rare', { volume: 0.6, rate: 1.35 });
      fx.flash(GOLD, 0.12, 0.2);
      slabPoint(ctx, 0, MARK_Y + MARK_TOP_DY, MARK_Z + 0.02, tmp);
      fx.light(tmp, { color: GOLD, intensity: 18, duration: 0.4, distance: 5 });
      fx.burst({
        count: 22,
        at: tmp,
        spread: 0.04,
        velocity: { radial: [1.2, 2.6] },
        life: [0.2, 0.42],
        size: [0.02, 0.04],
        color: [GOLD_HI, GOLD, HOT],
        drag: 2.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_ABS1);
    tl.fromTo(mark.op, { value: 0 }, { value: 1, duration: 0.04, ease: 'none', immediateRender: false }, T_ABS1);
    tl.fromTo(mark.glow, { value: 9 }, { value: 3, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_ABS1);
    tl.fromTo(mark.hot, { value: 1 }, { value: 0.15, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_ABS1);

    /* ── BEAT 5 · Warlock Punch wind-up: the eyes, the warp, the crackle ─ */
    tl.to(ganon.eyes, { value: 3.4, duration: 0.06, ease: 'power2.in' }, T_CHARGE);
    tl.to(ganon.eyes, { value: 2.2, duration: 0.2, ease: 'power1.out' }, T_CHARGE + 0.06);
    tl.to(mark.glow, { value: 4.5, duration: 0.2, ease: 'power1.in' }, T_CHARGE + 0.25);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.9, rate: 0.85 });
      fx.sfx('vfx_aura', { volume: 0.5, rate: 0.6 });
      rig.push(0.08, 0.25, 'power2.in');
      fx.post('chroma', 0.008, 0.2);
      fx.edgeGlow(VIOLET, 0.6, 0.2);
      fx.key({ color: VIOLET_KEY, intensity: 0.75, angle: 0.16, duration: 0.2 });
      for (const ring of implodes) {
        ring.mesh.position.copy(fist);
        ring.mesh.quaternion.copy(fx.camera.quaternion);
      }
      // dark flame wrapping the fist
      stopAura = fx.stream({
        count: 0,
        rate: 70,
        at: fist,
        spread: [0.45, 0.7, 0.08],
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.6, 1.4] },
        life: [0.35, 0.6],
        size: [0.14, 0.3],
        endScale: 1.8,
        color: [SMOKE, smokeTint, DEEP],
        drag: 1.0,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.8,
      });
      stopFlame = fx.stream({
        count: 0,
        rate: 90,
        at: fist,
        spread: [0.5, 0.8, 0.06],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.8, 1.8] },
        life: [0.25, 0.45],
        size: [0.03, 0.07],
        color: [VIOLET, LILAC, GERUDO],
        drag: 0.8,
        shape: 'ember',
        hot: 0.3,
        intensity: [1.8, 3],
      });
      // motes sucked into the fist
      for (let k = 0; k < 3; k++)
        fx.burst({
          count: 22,
          at: fist,
          ring: { radius: [1.3, 1.6], axis: 'z' },
          velocity: { radial: [-3.6, -4.4], swirl: [1.5, 2.5] },
          life: [0.3, 0.36],
          size: [0.02, 0.045],
          color: [LILAC, VIOLET, GOLD],
          shape: 'spark',
          stretch: 0.05,
          intensity: 2.6,
          delay: k * 0.06,
        });
    }, [], T_CHARGE);
    implodes.forEach((ring, k) => {
      const t = T_CHARGE + k * 0.065;
      tl.fromTo(ring.prog, { value: 1 }, { value: 0.04, duration: 0.2, ease: 'power2.in', immediateRender: false }, t);
      tl.fromTo(ring.op, { value: 0 }, { value: 1, duration: 0.05, ease: 'none', immediateRender: false }, t);
      tl.to(ring.op, { value: 0, duration: 0.03, ease: 'none' }, t + 0.18);
    });
    rattle(ctx, tl, T_CHARGE + 0.03, 0.012, 0.15, 6);
    CRACKLE.forEach((t, k) => {
      tl.call(() => {
        for (let j = 0; j < 2; j++) {
          dir.set(rand(-1, 1), rand(-0.6, 1), rand(-0.3, 0.6)).normalize();
          tmp.copy(fist).addScaledVector(dir, rand(0.9, 1.4));
          fx.bolt(tmp, fist, { color: BOLT, segments: 9, jitter: 0.14, branches: 1, duration: 0.12, width: 0.014, intensity: 5 });
        }
        if (k % 2 === 0) fx.sfx('vfx_lightning', { volume: 0.35, rate: rand(1.1, 1.4), delay: 0.005 });
      }, [], t);
    });

    /* ── BEAT 6 · WARLOCK PUNCH ────────────────────────────────────────── */
    tl.call(() => {
      stopAura?.();
      stopFlame?.();
      rig.push(0, 0.1);
      fx.sfx('card_whoosh', { volume: 0.7, rate: 0.7 });
      stopPunchTrail = fx.trail(slab.group, { color: VIOLET, width: 0.5, length: 10, intensity: 1.8 });
    }, [], T_THRUST);
    tl.to(slab.group.position, { x: R.x + PEAK_OFF[0], y: R.y + PEAK_OFF[1], z: R.z + PEAK_OFF[2], duration: T_PUNCH - T_THRUST, ease: 'power4.in' }, T_THRUST);
    tl.to(slab.group.rotation, { x: RR.x + PEAK_ROT[0], y: RR.y + PEAK_ROT[1], z: RR.z + PEAK_ROT[2], duration: T_PUNCH - T_THRUST, ease: 'power3.in' }, T_THRUST);

    tl.call(() => {
      fx.sfx(sig, { volume: 1 });
      fx.sfx('mythic_punch', { volume: 0.9, rate: 0.85 });
      fx.sfx('mythic_explosion', { volume: 0.75, rate: 0.8, delay: 0.03 });
      fx.hitStop(0.12, 0.04);
      // violet frame, then gold (real time: not slowed by the hit-stop)
      fx.flash(VIOLET, 0.55, 0.16);
      fx.timeline().call(() => fx.flash(GOLD_HI, 0.25, 0.35), [], 0.07);
      fx.shake(1.0);
      fx.fov(-4);
      fx.post('chroma', 0.022, 0.03);
      fx.post('saturation', 1.15, 0.05);
      fx.edgeGlow(GERUDO, 0.75, 0.04);
      fx.shock(hit, { strength: 0.05, duration: 0.6, radius: 1.0 });
      fx.light(hit, { color: VIOLET, intensity: 70, duration: 0.8, distance: 12 });
      fx.light(pedC, { color: GERUDO, intensity: 40, duration: 0.9, distance: 14 });
      fx.ambience(0.6, 0.03);
      fx.key({ color: LILAC, intensity: 1.8, angle: 0.45, duration: 0.03, aim: R });
      fx.pedestalGlow(VIOLET, 6, 0.03);
      fx.pedestalKick(36, 2.0);
      fx.haze(VIOLET, 1.4, 1.0);
      slab.pulse(5, 0.8);
      slab.sweep(0.4, 2.2);
      // the fist's shockwave: a Mach train of rings racing at the lens
      dir.copy(fx.camera.position).sub(hit).normalize();
      for (let k = 0; k < 3; k++) {
        tmp.copy(hit).addScaledVector(dir, k * 0.55);
        fx.shockwave(tmp, {
          color: k === 1 ? GOLD : VIOLET,
          radius: 1.3 + k * 0.7,
          duration: 0.42,
          facing: 'camera',
          intensity: 3 - k * 0.6,
          thickness: 0.06,
          delay: k * 0.035,
        });
      }
      fx.shockwave(hit, { color: GERUDO, radius: 3.6, duration: 0.7, facing: 'camera', intensity: 2.0, thickness: 0.04, delay: 0.02 });
      fx.sphere(hit, { mode: 'shell', radius: 2.2, duration: 0.45, color: VIOLET, intensity: 1.0 });
      // violet lightning torn out of the blast
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + rand(-0.3, 0.3);
        tmp2.set(Math.cos(a), Math.sin(a) * 0.8, rand(-0.2, 0.5)).normalize();
        tmp.copy(hit).addScaledVector(tmp2, rand(1.5, 2.5));
        fx.bolt(hit, tmp, { color: BOLT, segments: 12, jitter: 0.16, branches: 2, duration: 0.3, width: 0.02, intensity: 6 });
      }
      // sparks at the lens, embers, dark smoke
      fx.burst({
        count: 70,
        at: hit,
        spread: 0.1,
        velocity: { dir, cone: 0.7, speed: [6, 14] },
        life: [0.16, 0.36],
        size: [0.02, 0.045],
        color: [LILAC, VIOLET, GOLD_HI],
        drag: 1.4,
        shape: 'spark',
        stretch: 0.08,
        hot: 1,
        intensity: 3.4,
      });
      fx.burst({
        count: 46,
        at: hit,
        spread: 0.2,
        velocity: { radial: [2.5, 6] },
        life: [0.5, 1.0],
        size: [0.02, 0.045],
        color: [GERUDO, EMBER, GOLD],
        drag: 1.6,
        gravity: 2.5,
        shape: 'ember',
        hot: 0.6,
        intensity: [2.2, 3.4],
      });
      fx.burst({
        count: 24,
        at: hit,
        spread: 0.3,
        velocity: { radial: [1.6, 3.2] },
        life: [0.6, 0.95],
        size: [0.35, 0.7],
        endScale: 2.2,
        color: [SMOKE, smokeTint, DEEP],
        drag: 2.6,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
    }, [], T_PUNCH);

    // the blast: a dark sphere that burns itself open
    tl.set(blast.mesh, { visible: true }, T_PUNCH);
    tl.fromTo(blast.mesh.scale, { x: 0.25, y: 0.25, z: 0.25 }, { x: 1.35, y: 1.35, z: 1.35, duration: 0.42, ease: 'expo.out', immediateRender: false }, T_PUNCH);
    tl.fromTo(blast.thr, { value: -0.35 }, { value: 0.95, duration: 0.5, ease: 'power1.in', immediateRender: false }, T_PUNCH + 0.01);
    tl.to(blast.op, { value: 0, duration: 0.15, ease: 'power1.in' }, T_PUNCH + 0.38);
    tl.set(blast.mesh, { visible: false }, T_PUNCH + 0.55);

    // the brand goes white-hot, then cools and fades
    tl.to(mark.glow, { value: 10, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(mark.hot, { value: 1, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(mark.hot, { value: 0, duration: 0.3, ease: 'power2.out' }, T_AFTER + 0.05);
    tl.to(mark.glow, { value: 2.2, duration: 0.3, ease: 'power2.out' }, T_AFTER + 0.05);
    tl.to(mark.op, { value: 0, duration: 0.35, ease: 'power2.in' }, T_COOL + 0.05);

    // Ganon lunges, then dissolves into embers
    tl.to(ganon.mesh.scale, { x: 1.12, y: 1.12, duration: 0.1, ease: 'power2.out' }, T_PUNCH);
    tl.to(ganon.mesh.position, { z: G_Z + 1.0, duration: 0.12, ease: 'power2.out' }, T_PUNCH);
    tl.to(ganon.eyes, { value: 6, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(ganon.diss, { value: 1.05, duration: 0.5, ease: 'power1.in' }, T_AFTER + 0.12);
    tl.to(ganon.eyes, { value: 0, duration: 0.3, ease: 'power1.in' }, T_AFTER + 0.2);
    tl.to(ganon.glow, { value: 0, duration: 0.45, ease: 'power1.in' }, T_AFTER + 0.1);
    tl.set(ganon.mesh, { visible: false }, T_AFTER + 0.7);

    // the crest flares and burns out
    tl.to(sigil.inten, { value: 4, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(sigil.op, { value: 0, duration: 0.45, ease: 'power2.in' }, T_AFTER + 0.08);

    // after the freeze: blown back, the table jumps, the slab recoils to its rest pose
    tl.call(() => {
      stopPunchTrail?.(0.2);
      void fx.cameraTo(BLOWN, { duration: 0.45, ease: 'expo.out' });
      rig.dutch(0.04, 0.3);
      fx.fov(9);
      fx.post('chroma', 0, 0.45);
      fx.edgeGlow(GERUDO, 0.2, 0.6);
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - pedC.x, p.z - pedC.z);
        fx.jolt(s.group, { height: 0.3 + 0.5 * Math.max(0, 1 - d / 10), tilt: 0.35, duration: 0.6, delay: d * 0.035 });
      }
      if (tableSlabs.length) {
        fx.sfx('card_place', { volume: 0.4, rate: 0.85, delay: 0.18 });
        fx.sfx('card_place', { volume: 0.35, rate: 1.0, delay: 0.3 });
      }
    }, [], T_AFTER);
    tl.to(slab.group.position, { x: R.x, y: R.y, z: R.z, duration: 0.5, ease: 'expo.out' }, T_AFTER);
    tl.to(slab.group.rotation, { x: RR.x, y: RR.y, z: RR.z, duration: 0.6, ease: 'back.out(1.7)' }, T_AFTER);
    tl.to(slab.body.rotation, { x: -0.12, duration: 0.05, ease: 'power2.out' }, T_AFTER);
    tl.to(slab.body.rotation, { x: 0, duration: 0.5, ease: 'elastic.out(1, 0.45)' }, T_AFTER + 0.05);
    rattle(ctx, tl, T_AFTER + 0.02, 0.02, 0.3, 8);
    // residual crackle across the glass
    for (const t of [T_COOL - 0.04, T_COOL + 0.1]) {
      tl.call(() => {
        slabPoint(ctx, -0.45, rand(-0.6, 0.6), 0.1, tmp);
        slabPoint(ctx, 0.45, rand(-0.6, 0.6), 0.1, tmp2);
        fx.bolt(tmp, tmp2, { color: BOLT, segments: 8, jitter: 0.12, branches: 1, duration: 0.1, width: 0.01, intensity: 4 });
      }, [], t);
    }

    /* ── BEAT 7 · calm: the throne frame ───────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(THRONE, { duration: 0.55, ease: 'power2.inOut' });
      rig.dutch(0, 0.5);
      fx.ambience(0.32, 0.6);
      fx.key({ color: mixHex(GOLD, '#FFE9CF', 0.6), intensity: 1.0, angle: 0.28, duration: 0.6, aim: R });
      fx.post('saturation', 1.0, 0.6);
      fx.post('vignette', 1.0, 0.6);
      fx.edgeGlow(GOLD, 0, 0.6);
      fx.pedestalGlow(GOLD, 2.4, 0.5);
      fx.burst({
        count: 18,
        at: pedC,
        ring: { radius: [0.95, 1.3] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.4, 0.9] },
        life: [0.5, 0.8],
        size: [0.012, 0.024],
        color: [GOLD, GERUDO, EMBER],
        drag: 1.2,
        shape: 'ember',
        intensity: [1.4, 2.2],
      });
    }, [], T_CALM);

    settle(ctx, tl, T_SETTLE, 0.18);
    tl.to({}, { duration: T_END - (T_SETTLE + 0.18) }, '>');
  },
};

export default triforceOfPower;
