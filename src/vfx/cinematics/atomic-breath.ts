import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  attribute,
  clamp,
  cos,
  sin,
  dot,
  length,
  max,
  mix,
  smoothstep,
  step,
  time,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalView,
  positionLocal,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, slabPoint, mixHex } from '../choreo';

/**
 * RESPIRO ATOMICO — Godzilla (Godzilla). ~2.62 s (+0.45 s director prelude).
 *
 * 0.00  KAIJU SCALE. The vault sinks into darkness; only a cold, narrow key cone is left over the pedestal.
 * 0.10  THOOM. Hard cut to a low, wide shot looking past the pedestal into the dark: a footstep somewhere off
 *       stage left. The camera bucks, every slab on the table hops in a wave from the left, the lamp stutters,
 *       dust sifts off the ceiling through the key cone and pours in sheets off the ceiling beam.
 * 0.48  THOOM — closer, heavier: bigger hop (the slabs clatter), concrete grit rains down, dust haze, dutch.
 * 0.60  Behind the table a black hump breaks out of the darkness against a faint blue mist — and with it a
 *       ridge of huge jagged dorsal plates (maple-leaf lobes, serrated edges, three staggered rows), the middle
 *       of the back first, shedding rubble as it surfaces.
 * 0.82  IGNITION. A rising hum: the plates light up atomic blue one by one, tail → neck, each with a crackle
 *       of sparks and arcs jumping between them; a light rides the charge front, the camera pans with it
 *       towards the neck, the mist and the room turn blue.
 * 1.10  The whole back blazes white-hot at the edges; out in the dark, a mouth fills with light, energy is
 *       sucked into it. 1.28: the inhale — the room drops out for a beat.
 * 1.36  THE BREATH (the character's SFX). Hard cut to a wide shot: a massive blue-white beam — turbulent
 *       sheath, white spiralling core, a counter-rotating helix — shoots out of the dark and slams into the far
 *       corner of the table (white flash, shock ring, debris), then SWEEPS across the basalt towards the
 *       pedestal, a splash of blue plasma and a fountain of sparks, chips and smoke at its foot, leaving a
 *       scorched trail that glows white-hot behind the beam and cools to smouldering blue on charred stone.
 *       Every slab near the path is blown off its rest as the beam passes; two blasts erupt along the way.
 * 1.89  The beam climbs the pedestal and focuses on the slab's rest point: a white-hot core blooms there…
 * 1.97  …and the slab MATERIALISES inside it — two glowing outlines collapse onto it while it grows out of the
 *       light with a twist, humming with charge.
 * 2.07  Cut. The beam dies: shock rings on the disc, a blue rim afterglow peels off the case, radioactive
 *       embers drift up from the slab and all along the scorched trail. The plates go dark from the neck back
 *       to the tail (sputtering as they die) and the back sinks into the dark; the camera settles on the hero
 *       framing (looking down on the glass, so the portrait reads), lights back to a cool white.
 * 2.20  Two last sparks of residual charge leap from the case to the pedestal. Settle by 2.58.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette — atomic blue, white-hot, char (Godzilla's own blue is the accent: ctx.colors.secondaryHex) */
const ATOMIC = '#2F8CFF';
const ICE = '#BFE6FF';
const WHITE_HOT = '#EAF7FF';
const DEEP = '#123A7A';
const MIST = '#24548F';
const KEY_COLD = '#9CC8FF';
const WARM = '#FFE9CF';
/** Dorsal plates and hump: dark charcoal (Godzilla's slate, burnt darker). */
const PLATE = '#1A1E23';
const CHAR = '#0B0C0E';
const DUST = ['#5E574D', '#746B5E'] as const;
const DUST_LIT = ['#B8AE9C', '#8F8676'] as const;
const DUST_SMOKE = ['#4A443C', '#3A352F'] as const;
const GRIT = ['#5A5650', '#3C3A36'] as const;
const DEBRIS = ['#CFC7B8', '#8E8778', '#2A2B30', '#16171A'] as const;
const SMOKE = ['#4C5A6C', '#3A4554', '#5E6E82'] as const;

/* camera */
/** Footsteps: low and wide, looking past the pedestal into the dark behind the table. */
const STOMP_A: CameraPose = { position: [1.9, 0.95, 7.9], target: [0.2, 1.65, -3.6], fov: 50 };
const STOMP_B: CameraPose = { position: [1.5, 1.0, 7.3], target: [-0.2, 1.75, -3.6], fov: 49 };
/** Follows the ignition up the spine towards the neck and the mouth. */
const IGNITE: CameraPose = { position: [0.4, 1.2, 6.9], target: [-2.4, 2.0, -4.2], fov: 47 };
/** The breath: the mouth upper left, the whole left half of the table, the pedestal. */
const BREATH_A: CameraPose = { position: [3.6, 3.2, 7.2], target: [-2.8, 1.0, -1.6], fov: 52 };
const BREATH_B: CameraPose = { position: [2.2, 2.7, 6.2], target: [-1.0, 1.0, -0.9], fov: 46 };
/** Looks down on the slab by > 15°: the tilted-back glass mirrors the dark table, the portrait reads. */
const HERO: CameraPose = { position: [0, 2.78, 4.6], target: [0, 1.32, -0.55], fov: 38 };

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_STEP1 = 0.1;
const T_STEP2 = 0.48;
const T_RISE = 0.6;
const RISE_DUR = 0.55;
const T_IGNITE = 0.82;
const IGNITE_DUR = 0.46;
const IGNITE_EASE = 'power1.in';
const IGN_MAX = 1.18;
const T_MOUTH = 1.1;
const T_INHALE = 1.28;
const T_BREATH = 1.36;
const T_HIT = 1.43;
const T_SWEEP = 1.45;
const SWEEP_DUR = 0.44;
const SWEEP_EASE = 'power1.inOut';
const T_LIFT = T_SWEEP + SWEEP_DUR;
const LIFT_DUR = 0.11;
const T_FORM = 1.97;
const T_CUT = 2.07;
const T_DRAIN = 2.08;
const DRAIN_DUR = 0.34;
const T_SINK = 2.12;
const SINK_DUR = 0.42;
const T_HERO = 2.0;
const T_ARC1 = 2.2;
const T_ARC2 = 2.31;
const T_SETTLE = 2.4;

/* the kaiju: a dark hump along SPINE_Z behind the table, three rows of dorsal plates on it */
const SPINE_Z = -6.3;
const HUMP = { x: 1.2, y: -1.1, rx: 9.0, ry: 1.7, rz: 1.9 } as const;
const TAIL_X = 7.0;
const NECK_X = -4.4;
/** Everything sits this far below its pose until it rises (hidden behind the table's back edge). */
const DROP = 4.6;
/** Central row heights, tail → neck (the biggest plates just behind the pedestal). */
const CENTRAL_H = [0.8, 1.15, 1.6, 2.05, 2.45, 2.75, 2.6, 2.1, 1.45] as const;
const PLATE_GLOW = 1.8;
/** Where the breath comes from: the head, out in the dark beyond the neck. */
const MOUTH = new THREE.Vector3(-6.5, 2.25, -5.5);

/* the beam and its scorched trail: a cubic Bézier across the P1 side of the table into the pedestal */
const BEAM_W = 0.42;
const TRAIL_Y = 0.052;
const TRAIL_W = 0.66;
const TRAIL_N = 121;
const P0 = new THREE.Vector3(-7.0, TRAIL_Y, -2.8);
const C1 = new THREE.Vector3(-5.6, TRAIL_Y, 0.2);
const C2 = new THREE.Vector3(-3.0, TRAIL_Y, 0.45);
const P3 = new THREE.Vector3(-1.45, TRAIL_Y, -0.2);

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

function bezierAt(t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return out.set(a * P0.x + b * C1.x + c * C2.x + d * P3.x, TRAIL_Y, a * P0.z + b * C1.z + c * C2.z + d * P3.z);
}

/** Progress p (0..1) at which a monotonic ease reaches `y`. */
function invEase(ease: (p: number) => number, y: number): number {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    if (ease(m) < y) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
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

/* ── the kaiju: hump + dorsal plates, ONE merged mesh, risen and ignited in the shader ─────────────
   Per-vertex aInfo = (ignition order 0 tail → 1 neck, rise stagger, height on the plate 0 → 1,
   flag: -1 hump · 0 plate face · 1 plate edge wall). */

function humpY(x: number, dz: number): number {
  const k = 1 - ((x - HUMP.x) / HUMP.rx) ** 2 - (dz / HUMP.rz) ** 2;
  return HUMP.y + HUMP.ry * Math.sqrt(Math.max(0, k));
}

const riseStagger = (x: number): number => Math.min(1, Math.abs(x - HUMP.x) / 8);

interface PlateSpec {
  x: number;
  z: number;
  base: number;
  h: number;
  tilt: number;
  lean: number;
  order: number;
  central: boolean;
}

function plateSpecs(): PlateSpec[] {
  const out: PlateSpec[] = [];
  const n = CENTRAL_H.length;
  const xAt = (i: number): number => TAIL_X + ((NECK_X - TAIL_X) * i) / (n - 1);
  const orderAt = (x: number): number => Math.min(1, Math.max(0, (TAIL_X - x) / (TAIL_X - NECK_X)));
  for (let i = 0; i < n; i++) {
    const x = xAt(i);
    out.push({ x, z: SPINE_Z, base: humpY(x, 0) - 0.24, h: CENTRAL_H[i]!, tilt: 0, lean: 0.12 + Math.random() * 0.08, order: i / (n - 1), central: true });
  }
  for (let i = 0; i < n - 1; i++) {
    const hc = (CENTRAL_H[i]! + CENTRAL_H[i + 1]!) / 2;
    for (const side of [1, -1] as const) {
      const x = xAt(i + 0.5) + (Math.random() - 0.5) * 0.35;
      const dz = 0.55 * side;
      out.push({
        x,
        z: SPINE_Z + dz,
        base: humpY(x, dz) - 0.2,
        h: hc * (side > 0 ? 0.52 : 0.62),
        tilt: 0.24 * side,
        lean: 0.1 + Math.random() * 0.1,
        order: orderAt(x),
        central: false,
      });
    }
  }
  return out;
}

/** Right half of a unit plate (base y 0 → apex y 1): maple-leaf lobes and notches. */
const OUTLINE: readonly (readonly [number, number])[] = [
  [0.42, 0.0],
  [0.5, 0.1],
  [0.4, 0.17],
  [0.56, 0.31],
  [0.34, 0.36],
  [0.48, 0.53],
  [0.26, 0.57],
  [0.34, 0.72],
  [0.15, 0.75],
  [0.18, 0.88],
  [0.06, 0.89],
];

function plateShape(lean: number): THREE.Shape {
  const jit = (): number => (Math.random() - 0.5) * 0.035;
  const right = OUTLINE.map(([x, y], i): [number, number] => [x + (i ? jit() : 0), y + (i ? jit() : 0)]);
  const left = OUTLINE.map(([x, y], i): [number, number] => [-x + (i ? jit() : 0), y + (i ? jit() : 0)]).reverse();
  const pts: [number, number][] = [...right, [0, 1], ...left];
  // serrated edges: a small outward tooth in the middle of every edge (not along the buried base)
  const teeth: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    teeth.push(a);
    if (i === pts.length - 1) break;
    const b = pts[i + 1]!;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    let nx = b[1] - a[1];
    let ny = -(b[0] - a[0]);
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    if (nx * mx + ny * (my - 0.45) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const amp = 0.02 + Math.random() * 0.02;
    teeth.push([mx + nx * amp, my + ny * amp]);
  }
  const shape = new THREE.Shape();
  teeth.forEach(([x, y], i) => {
    // the tip sweeps back towards the tail (+x), like the real thing
    const lx = x + lean * y * y;
    if (i === 0) shape.moveTo(lx, y);
    else shape.lineTo(lx, y);
  });
  shape.closePath();
  return shape;
}

function plateGeometry(s: PlateSpec): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(plateShape(s.lean), {
    depth: 1,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.016,
    bevelSegments: 1,
    curveSegments: 1,
  });
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const lids = geo.groups[0];
  const lidEnd = lids ? lids.start + lids.count : 0;
  const info = new Float32Array(pos.count * 4);
  const rs = riseStagger(s.x);
  for (let i = 0; i < pos.count; i++) {
    info[i * 4] = s.order;
    info[i * 4 + 1] = rs;
    info[i * 4 + 2] = Math.min(1, Math.max(0, pos.getY(i)));
    info[i * 4 + 3] = i >= lidEnd ? 1 : 0;
  }
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  geo.clearGroups();
  geo.translate(0, 0, -0.5);
  geo.scale(s.h * 0.72, s.h, 0.1 + s.h * 0.035);
  if (s.tilt) geo.rotateX(s.tilt);
  geo.translate(s.x, s.base, s.z);
  return geo;
}

function humpGeometry(): THREE.BufferGeometry {
  const sphere = new THREE.SphereGeometry(1, 72, 24);
  const geo = sphere.toNonIndexed();
  sphere.dispose();
  geo.scale(HUMP.rx, HUMP.ry, HUMP.rz);
  geo.translate(HUMP.x, HUMP.y, SPINE_Z);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const info = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    info[i * 4] = 0.5;
    info[i * 4 + 1] = riseStagger(pos.getX(i));
    info[i * 4 + 2] = 0;
    info[i * 4 + 3] = -1;
  }
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  return geo;
}

interface Kaiju {
  mesh: THREE.Mesh;
  /** 0 = sunk out of sight, 1 = fully surfaced. */
  rise: FU;
  /** Ignition front along the spine (0 tail → 1 neck; > 1.17 all lit; lowering it drains the plates neck-first). */
  ignite: FU;
  /** Extra all-over glow while the breath charges. */
  blaze: FU;
  /** Push towards white-hot. */
  heat: FU;
  /** Central-row plate tips (world, surfaced), tail → neck. */
  tips: THREE.Vector3[];
  heights: number[];
}

function makeKaiju(fx: FxScope, cBlue: CU, cHot: CU): Kaiju {
  const specs = plateSpecs();
  const parts = specs.map(plateGeometry);
  parts.push(humpGeometry());
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('atomic-breath: could not merge the dorsal plates');

  const rise = uniform(0);
  const ignite = uniform(0);
  const blaze = uniform(0);
  const heat = uniform(0);
  const cPlate = uniform(new THREE.Color(PLATE));
  const info = attribute<'vec4'>('aInfo', 'vec4');
  const order = info.x;
  const flag = info.w;
  const hgt = info.z;

  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.05 }));
  // staggered surfacing (the middle of the back first), cubic ease-out per vertex
  const p = clamp(rise.mul(1.5).sub(info.y.mul(0.5)), 0.0, 1.0);
  const e = float(1).sub(float(1).sub(p).pow(3.0));
  mat.positionNode = positionLocal.sub(vec3(0.0, float(1).sub(e).mul(DROP), 0.0));
  mat.colorNode = cPlate.mul(mx_noise_float(positionLocal.mul(7.0)).mul(0.22).add(0.85));

  const isPlate = step(0.0, flag);
  const edge = flag.max(0.0);
  const charge = clamp(ignite.sub(order).mul(6.0), 0.0, 1.0);
  // a flare as each plate catches (and a sputter as it dies)
  const pop = charge.mul(float(1).sub(charge)).mul(4.0);
  const n = mx_noise_float(vec3(positionLocal.x.mul(2.4), positionLocal.y.mul(2.4).sub(time.mul(5.5)), positionLocal.z.mul(2.4).add(order.mul(9.0))));
  const veins = smoothstep(0.14, 0.0, abs(n));
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const grad = hgt.pow(1.4).mul(0.8).add(0.2);
  const flick = mx_noise_float(vec3(time.mul(17.0), order.mul(23.0), 0.5)).mul(0.3).add(0.9);
  const lvl = charge.add(pop.mul(0.9)).mul(flick).add(blaze.mul(grad).mul(0.7));
  const body = grad.mul(0.55).add(edge.mul(1.5)).add(veins.mul(hgt.add(0.35))).add(fres.mul(0.7));
  const hot = clamp(heat.mul(grad).add(pop.mul(0.55)).add(edge.mul(heat).mul(0.4)), 0.0, 1.0);
  mat.emissiveNode = mix(cBlue, cHot, hot).mul(lvl).mul(body).mul(isPlate).mul(PLATE_GLOW);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  fx.add(mesh);

  const central = specs.filter((s) => s.central);
  const tips = central.map((s) => new THREE.Vector3(s.x + s.lean * s.h * 0.72, s.base + s.h * 0.97, s.z));
  return { mesh, rise, ignite, blaze, heat, tips, heights: central.map((s) => s.h) };
}

/* ── backlit mist far behind the kaiju: the plates rise as black silhouettes against it ───────── */
interface Mist {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeMist(fx: FxScope): Mist {
  const inten = uniform(0);
  const col = uniform(new THREE.Color(MIST));
  const mat = additiveMat(fx);
  const u = uv().x;
  const v = uv().y;
  const n1 = mx_noise_float(vec3(u.mul(5.0).add(time.mul(0.05)), v.mul(2.5).sub(time.mul(0.12)), 0.3)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(u.mul(13.0).sub(time.mul(0.1)), v.mul(6.0), 2.7)).mul(0.5).add(0.5);
  const band = smoothstep(0.24, 0.42, v).mul(smoothstep(0.86, 0.5, v));
  const side = smoothstep(0.0, 0.25, u).mul(smoothstep(1.0, 0.78, u));
  mat.colorNode = col.mul(inten);
  mat.opacityNode = band.mul(side).mul(n1.mul(0.75).add(n2.mul(0.35))).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(22, 12), mat);
  mesh.position.set(2.5, 2.0, -10.5);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the atomic breath: turbulent sheath + white spiralling core + counter-rotating helix ─────── */
interface Beam {
  group: THREE.Group;
  sheath: THREE.Mesh;
  core: THREE.Mesh;
  helix: THREE.Mesh;
  lenU: FU;
  sheathI: FU;
  coreI: FU;
  helixI: FU;
}

function makeBeam(fx: FxScope, cBlue: CU, cHot: CU): Beam {
  const lenU = uniform(8);
  const sheathI = uniform(0);
  const coreI = uniform(0);
  const helixI = uniform(0);
  const geo = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true);
  geo.translate(0, 0.5, 0);
  // the angle is sampled on a circle in noise space: no seam at u = 0/1
  const a = uv().x.mul(TAU);
  const ring = vec2(cos(a), sin(a));
  const along = uv().y.mul(lenU);
  const f = abs(dot(normalView, positionViewDirection));

  const sheathMat = additiveMat(fx, THREE.FrontSide);
  const t1 = mx_noise_float(vec3(ring.mul(1.4), along.mul(0.8).sub(time.mul(14.0)))).mul(0.5).add(0.5);
  const t2 = mx_noise_float(vec3(ring.mul(2.8).add(7.0), along.mul(2.1).sub(time.mul(26.0)))).mul(0.5).add(0.5);
  const turb = t1.mul(0.65).add(t2.mul(0.35));
  sheathMat.colorNode = cBlue.mul(sheathI).mul(turb.mul(0.7).add(0.55)).add(cHot.mul(f.pow(5.0)).mul(sheathI.mul(0.45)));
  sheathMat.opacityNode = f.pow(1.5).mul(turb.mul(0.8).add(0.3)).min(1.0);

  const coreMat = additiveMat(fx, THREE.FrontSide);
  const spiral = sin(a.mul(3.0).add(along.mul(2.6)).sub(time.mul(46.0))).mul(0.5).add(0.5);
  const strand = smoothstep(0.55, 0.95, spiral);
  const spine = f.pow(2.2);
  coreMat.colorNode = mix(cBlue, cHot, spine.mul(0.7).add(strand.mul(0.5)).min(1.0)).mul(coreI);
  coreMat.opacityNode = spine.mul(0.85).add(strand.mul(f.pow(0.6)).mul(0.6)).min(1.0);

  const helixMat = additiveMat(fx, THREE.DoubleSide);
  const hel = sin(a.mul(2.0).sub(along.mul(1.5)).add(time.mul(30.0))).mul(0.5).add(0.5);
  const band = smoothstep(0.82, 0.97, hel);
  const hn = mx_noise_float(vec3(ring.mul(1.1), along.mul(1.3).sub(time.mul(18.0)))).mul(0.4).add(0.8);
  helixMat.colorNode = cBlue.mul(helixI).add(cHot.mul(band).mul(helixI.mul(0.4)));
  helixMat.opacityNode = band.mul(hn).mul(f.pow(0.4)).mul(0.9).min(1.0);

  const mk = (m: THREE.Material, order: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    mesh.scale.set(1e-4, 1, 1e-4);
    return mesh;
  };
  const sheath = mk(sheathMat, 25);
  const core = mk(coreMat, 26);
  const helix = mk(helixMat, 24);
  const group = new THREE.Group();
  group.add(sheath, core, helix);
  group.position.copy(MOUTH);
  fx.add(group);
  return { group, sheath, core, helix, lenU, sheathI, coreI, helixI };
}

/* ── plasma splash where the beam meets the stone (flat, rides the hit point) ───────────────── */
interface Splash {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeSplash(fx: FxScope, cBlue: CU, cHot: CU): Splash {
  const inten = uniform(0);
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const core = smoothstep(0.32, 0.0, r);
  const halo = smoothstep(1.0, 0.05, r).pow(2.2);
  const rip = sin(r.mul(24.0).sub(time.mul(36.0))).mul(0.5).add(0.5);
  const n = mx_noise_float(vec3(q.mul(3.0), time.mul(4.0))).mul(0.3).add(0.85);
  mat.colorNode = mix(cBlue, cHot, core).mul(inten);
  mat.opacityNode = core.add(halo.mul(rip.mul(0.45).add(0.35)).mul(n)).mul(step(r, 1.0)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(P0);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the scorched trail: charred stone (normal blend) with a white-hot → blue smouldering core ── */
interface Trail {
  mesh: THREE.Mesh;
  /** Path parameter scorched so far (same law as the beam's hit point). */
  burn: FU;
  cool: FU;
  charAmt: FU;
}

function makeTrail(fx: FxScope, path: readonly THREE.Vector3[], cBlue: CU, cHot: CU): Trail {
  const n = path.length;
  const pos = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  const tan = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const p = path[i]!;
    tan.subVectors(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!).normalize();
    const half = (TRAIL_W / 2) * (0.85 + (0.3 * i) / (n - 1));
    const sx = -tan.z * half;
    const sz = tan.x * half;
    pos.set([p.x + sx, TRAIL_Y, p.z + sz, p.x - sx, TRAIL_Y, p.z - sz], i * 6);
    const u = i / (n - 1);
    uvs.set([u, 0, u, 1], i * 4);
    if (i < n - 1) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);

  const burn = uniform(0);
  const cool = uniform(0);
  const charAmt = uniform(1);
  const cChar = uniform(new THREE.Color(CHAR));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.NormalBlending }),
  );
  const u = uv().x;
  const v = uv().y;
  const across = abs(v.sub(0.5)).mul(2.0);
  const rag = mx_noise_float(vec3(u.mul(34.0), 0.5, 1.3)).mul(0.2).add(mx_noise_float(vec3(u.mul(97.0), 2.0, 4.1)).mul(0.08));
  const edge = rag.add(0.8);
  const charMask = smoothstep(edge, edge.sub(0.25), across);
  const coreW = rag.mul(0.6).add(0.3);
  const coreMask = smoothstep(coreW, coreW.mul(0.2), across);
  const w = mx_worley_noise_vec2(vec2(u.mul(70.0), v.mul(3.2)));
  const cracks = smoothstep(0.09, 0.0, w.y.sub(w.x)).mul(charMask);
  const age = burn.sub(u);
  const shown = smoothstep(-0.002, 0.004, age);
  const fresh = clamp(float(1).sub(age.mul(4.5)), 0.0, 1.0).pow(2.0);
  const heat = fresh.mul(0.85).add(0.3).mul(float(1).sub(cool));
  const flick = mx_noise_float(vec3(u.mul(20.0), time.mul(6.0), 0.0)).mul(0.25).add(0.85);
  const glow = coreMask.add(cracks.mul(0.65)).mul(heat).mul(flick);
  const hotCol = mix(cBlue, cHot, fresh.mul(coreMask)).mul(3.0);
  mat.colorNode = mix(cChar, hotCol, glow.min(1.0));
  mat.opacityNode = max(charMask.mul(0.88).mul(charAmt), glow).mul(shown).min(1.0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, burn, cool, charAmt };
}

/* ── glowing orbs (mouth, impact dome, focus core): additive spheres scaled from the hook ─────── */
interface Orb {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeOrb(fx: FxScope, col: string, fresnelPower: number): Orb {
  const h = fx.glowMaterial({ color: col, intensity: 0, fresnelPower, side: THREE.FrontSide });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), h.material);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(1e-4);
  fx.add(mesh);
  return { mesh, inten: h.intensity };
}

const atomicBreath: CinematicDef = {
  id: 'atomic-breath',
  title: 'RESPIRO ATOMICO',
  subtitle: 'Godzilla — Tokyo era solo il riscaldamento.',
  owner: 'godzilla',
  fn: (ctx, tl) => {
    const { fx, slab, character, rest, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const breathKey = character.vfx.sfxKey || 'mythic_explosion';
    const ACCENT = ctx.colors.secondaryHex;
    const C = rest.position.clone();
    const disc = pedestalTop.clone();
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();

    const cBlue = uniform(new THREE.Color(ATOMIC));
    const cHot = uniform(new THREE.Color(WHITE_HOT));

    const path: THREE.Vector3[] = [];
    for (let i = 0; i < TRAIL_N; i++) path.push(bezierAt(i / (TRAIL_N - 1), new THREE.Vector3()));

    const kaiju = makeKaiju(fx, cBlue, cHot);
    const mist = makeMist(fx);
    const trail = makeTrail(fx, path, cBlue, cHot);
    const beam = makeBeam(fx, cBlue, cHot);
    const splash = makeSplash(fx, cBlue, cHot);
    const mouthCore = makeOrb(fx, WHITE_HOT, 0);
    const mouthHalo = makeOrb(fx, ATOMIC, 1.4);
    const dome = makeOrb(fx, ICE, 1.1);
    const focusCore = makeOrb(fx, WHITE_HOT, 0);
    const focusHalo = makeOrb(fx, ACCENT, 1.6);
    mouthCore.mesh.position.copy(MOUTH);
    mouthHalo.mesh.position.copy(MOUTH);
    focusCore.mesh.position.copy(C);
    focusHalo.mesh.position.copy(C);
    const tips = kaiju.tips;

    /* per-frame driver: the timeline tweens these numbers, the hook turns them into meshes and lights */
    const drive = { mouth: 0, reach: 0, w: 0, s: 0, lift: 0, splash: 0, dome: 0, focus: 0 };
    const hit = bezierAt(0, new THREE.Vector3());
    const end = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const front = tips[0]!.clone();
    let beamLight: THREE.PointLight | null = null;
    let frontLight: THREE.PointLight | null = null;
    const frontAt = (k: number, out: THREE.Vector3): void => {
      const f = Math.min(1, Math.max(0, k)) * (tips.length - 1);
      const i = Math.min(tips.length - 2, Math.floor(f));
      out.lerpVectors(tips[i]!, tips[i + 1]!, f - i);
    };

    fx.onUpdate((_dt, t) => {
      bezierAt(drive.s, hit);
      if (drive.lift > 0) hit.lerp(C, drive.lift);
      // the beam: from the mouth to the (travelling) hit point, a little into the stone
      end.copy(MOUTH).lerp(hit, drive.reach);
      dir.subVectors(end, MOUTH);
      let len = dir.length();
      if (len > 1e-3) {
        dir.divideScalar(len);
        beam.group.quaternion.setFromUnitVectors(UP, dir);
      } else len = 1e-3;
      if (drive.reach >= 1) len += 0.15;
      const w = Math.max(1e-4, drive.w * (1 + 0.07 * Math.sin(t * 71) + 0.05 * Math.sin(t * 43 + 1.7)));
      beam.sheath.scale.set(w, len, w);
      beam.core.scale.set(w * 0.4, len, w * 0.4);
      beam.helix.scale.set(w * 1.32, len, w * 1.32);
      beam.lenU.value = len;
      // the mouth fills with light
      const m = drive.mouth * (1 + 0.12 * Math.sin(t * 38));
      mouthCore.mesh.scale.setScalar(Math.max(1e-4, 0.26 * m));
      mouthHalo.mesh.scale.setScalar(Math.max(1e-4, 0.72 * m));
      // the foot of the beam
      splash.mesh.position.set(hit.x, TRAIL_Y + 0.012, hit.z);
      splash.inten.value = 4 * drive.splash * (0.85 + 0.15 * Math.sin(t * 53));
      dome.mesh.position.copy(hit);
      dome.mesh.scale.setScalar(Math.max(1e-4, 0.55 * drive.dome * (1 + 0.15 * Math.sin(t * 61))));
      const fc = drive.focus * (1 + 0.1 * Math.sin(t * 47));
      focusCore.mesh.scale.setScalar(Math.max(1e-4, 0.42 * fc));
      focusHalo.mesh.scale.setScalar(Math.max(1e-4, 0.95 * fc));
      if (beamLight) beamLight.position.set(hit.x, hit.y + 0.7, hit.z + 0.3);
      // the ignition front rides up the spine
      frontAt(kaiju.ignite.value - 0.06, front);
      if (frontLight) frontLight.position.set(front.x, front.y + 0.3, front.z + 1.4);
    });

    /* ── BEAT 1 · kaiju scale: two footsteps in the dark ─────────────────────────────────── */

    tl.call(() => {
      rig.breathing = 0;
      rig.parallax = 0;
      fx.ambience(0.04, 0.3);
      fx.key({ color: KEY_COLD, intensity: 0.2, angle: 0.15, duration: 0.3 });
      fx.pedestalGlow(DEEP, 0.5, 0.3);
      fx.post('saturation', 0.75, 0.3);
      fx.post('vignette', 1, 0.3);
      fx.edgeGlow(DEEP, 0.08, 0.3);
    }, [], 0);

    const ceilingDust = (k: number): void => {
      fx.burst({
        count: Math.round(70 * k),
        at: [-0.5, 6.8, -1.6],
        spread: [7.5, 0.4, 2.4],
        velocity: { dir: [0, -1, 0], cone: 0.2, speed: [0.1, 0.6] },
        life: [1.3, 1.8],
        size: [0.012, 0.028],
        color: DUST,
        gravity: 3,
        drag: 0.5,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.65,
        delay: [0.05, 0.25],
      });
      // through the key cone: these catch the light
      fx.burst({
        count: Math.round(40 * k),
        at: [0, 6.4, -0.55],
        spread: [0.9, 0.5, 0.9],
        velocity: { dir: [0, -1, 0], cone: 0.25, speed: [0.1, 0.5] },
        life: [1.4, 1.9],
        size: [0.012, 0.026],
        color: DUST_LIT,
        gravity: 2.6,
        drag: 0.6,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.85,
        delay: [0.02, 0.2],
      });
      // sheets of dust pouring off the ceiling beam
      fx.burst({
        count: Math.round(14 * k),
        at: [0, 6.6, -2.0],
        spread: [6.0, 0.2, 0.25],
        velocity: { dir: [0, -1, 0], cone: 0.08, speed: [0.5, 1.1] },
        life: [1.2, 1.6],
        size: [0.22, 0.45],
        endScale: 2.6,
        color: DUST_SMOKE,
        gravity: 1,
        drag: 0.9,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.22,
        delay: [0, 0.2],
      });
    };

    const footstep = (big: boolean): void => {
      fx.sfx('mythic_punch', { volume: 1, rate: big ? 0.36 : 0.42 });
      fx.sfx('mythic_rumble', { volume: big ? 0.75 : 0.55, rate: big ? 0.7 : 0.82, duration: big ? 1.1 : 0.8 });
      fx.shake(big ? 0.62 : 0.42);
      rig.kick(0, big ? -0.11 : -0.07, 0);
      fx.fov(big ? -2 : -1.2);
      fx.shock([-5, 0.2, -6], { strength: big ? 0.02 : 0.012, duration: 0.55, radius: 1.1 });
      fx.pedestalKick(big ? 10 : 6, 0.8);
      // the lamp stutters
      fx.key({ intensity: 0.04, duration: 0.02 });
      // every slab hops, a wave from the left (the foot came down off stage left); the hops never overlap
      for (const s of tableSlabs) {
        const delay = ((s.group.position.x + 8.6) / 17.2) * 0.035;
        fx.jolt(s.group, { height: big ? 0.13 : 0.07, tilt: big ? 0.09 : 0.05, duration: big ? 0.46 : 0.4, delay });
      }
      ceilingDust(big ? 1 : 0.55);
      if (!big) return;
      rig.dutch(-0.03, 0.3);
      fx.haze('#3A3530', 0.5, 0.9);
      for (let i = 0; i < 3; i++) fx.sfx('card_place', { volume: 0.22, rate: 0.8 + i * 0.12, delay: 0.04 + i * 0.05 });
      // concrete grit off the ceiling
      fx.burst({
        count: 16,
        at: [0.5, 6.9, -1.4],
        spread: [6, 0.3, 2],
        velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.5, 1.5] },
        life: [0.85, 1.05],
        size: [0.03, 0.06],
        color: GRIT,
        gravity: 9.5,
        drag: 0.1,
        shape: 'shard',
        spin: [4, 9],
        blend: 'alpha',
        intensity: 0.95,
        delay: [0.05, 0.3],
      });
      for (const s of tableSlabs) {
        const p = s.group.position;
        fx.burst({
          count: 5,
          at: [p.x, 0.05, p.z],
          ring: { radius: [0.5, 0.8] },
          velocity: { radial: [0.4, 1.0], dir: [0, 1, 0], cone: 0.5, speed: [0.1, 0.3] },
          life: [0.5, 0.8],
          size: [0.12, 0.22],
          endScale: 2,
          color: DUST_SMOKE,
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.32,
          delay: 0.06,
        });
      }
    };

    tl.call(() => {
      rig.snap(STOMP_A);
      void fx.cameraTo(STOMP_B, { duration: T_IGNITE - T_STEP1, ease: 'sine.inOut' });
      footstep(false);
    }, [], T_STEP1);
    tl.call(() => fx.key({ intensity: 0.2, duration: 0.15 }), [], T_STEP1 + 0.07);
    tl.call(() => footstep(true), [], T_STEP2);
    tl.call(() => fx.key({ intensity: 0.22, duration: 0.18 }), [], T_STEP2 + 0.08);

    /* ── BEAT 2 · the back surfaces out of the dark ─────────────────────────────────────── */

    tl.to(kaiju.rise, { value: 1, duration: RISE_DUR, ease: 'power1.out' }, T_RISE);
    tl.to(mist.inten, { value: 0.55, duration: 0.5, ease: 'power2.out' }, T_RISE - 0.04);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.56, offset: 0.15, duration: 0.8 });
      fx.haze(DEEP, 0.55, 1.0);
      rig.dutch(0, 0.5);
    }, [], T_RISE);
    // rubble sliding off the plates as they break the surface
    tl.call(() => {
      tips.forEach((tip, i) => {
        const h = kaiju.heights[i]!;
        fx.burst({
          count: 4 + Math.round(h * 3),
          at: [tip.x, tip.y - h * 0.45, tip.z + 0.1],
          spread: [h * 0.3, h * 0.4, 0.08],
          velocity: { dir: [0, -1, 0], cone: 0.5, speed: [0.2, 1.0] },
          life: [0.5, 0.8],
          size: [0.03, 0.07],
          color: GRIT,
          gravity: 8,
          drag: 0.2,
          shape: 'shard',
          spin: [3, 8],
          blend: 'alpha',
          intensity: 0.9,
        });
      });
    }, [], T_RISE + 0.34);

    /* ── BEAT 3 · ignition, tail → neck ─────────────────────────────────────────────────── */

    let stopFront: (() => void) | null = null;
    let stopBack: (() => void) | null = null;
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.95, rate: 0.9, duration: T_BREATH - T_IGNITE + 0.05 });
      frontLight = fx.light(front, { color: ATOMIC, intensity: 14, attack: 0.12, duration: IGNITE_DUR + 0.25, ease: 'power2.in', distance: 9 });
      void fx.cameraTo(IGNITE, { duration: T_BREATH - T_IGNITE, ease: 'power1.inOut' });
      fx.key({ color: ATOMIC, intensity: 0.45, angle: 0.18, duration: 0.5 });
      fx.pedestalGlow(ATOMIC, 1.4, 0.5);
      fx.edgeGlow(ATOMIC, 0.2, 0.5);
      fx.haze(ATOMIC, 0.6, 0.9);
      // crackling charge riding the front
      stopFront = fx.stream({
        count: 0,
        rate: 110,
        at: front,
        spread: [0.35, 0.6, 0.1],
        velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.6, 2.2] },
        life: [0.12, 0.3],
        size: [0.015, 0.03],
        color: [WHITE_HOT, ACCENT],
        gravity: 1,
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 3,
      });
    }, [], T_IGNITE);
    tl.to(kaiju.ignite, { value: IGN_MAX, duration: IGNITE_DUR, ease: IGNITE_EASE }, T_IGNITE);
    tl.to(mist.inten, { value: 0.85, duration: IGNITE_DUR, ease: 'power1.in' }, T_IGNITE);
    tl.call(() => {
      stopFront?.();
      stopFront = null;
    }, [], T_IGNITE + IGNITE_DUR + 0.05);
    tl.call(() => {
      frontLight = null;
    }, [], T_IGNITE + IGNITE_DUR + 0.38);

    // each central plate catches with a crackle; arcs jump between neighbours
    const igniteEase = gsap.parseEase(IGNITE_EASE);
    tips.forEach((tip, i) => {
      const at = T_IGNITE + invEase(igniteEase, Math.min(1, (i / (tips.length - 1) + 0.1) / IGN_MAX)) * IGNITE_DUR;
      const h = kaiju.heights[i]!;
      tl.call(() => {
        fx.burst({
          count: 10 + i * 2,
          at: tip,
          spread: [0.1 * h, 0.15 * h, 0.05],
          velocity: { dir: [0, 1, 0], cone: 1.4, speed: [1, 3.5] },
          life: [0.15, 0.35],
          size: [0.02, 0.04],
          color: [WHITE_HOT, ACCENT, ATOMIC],
          gravity: 2,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.burst({ count: 1, at: tip, life: 0.2, size: 0.35 + h * 0.15, endScale: 1.8, color: ACCENT, shape: 'ring', intensity: 1.8 });
        if (i > 0 && i % 2 === 0) {
          fx.bolt(tips[i - 1]!, tip, { color: ICE, segments: 8, jitter: 0.16, branches: 1, duration: 0.16, width: 0.014, intensity: 5 });
        }
        if (i % 3 === 1) fx.sfx('vfx_lightning', { volume: 0.22, rate: 1.3 + i * 0.03 });
        fx.shake(0.05);
      }, [], at);
    });

    /* ── BEAT 4 · the mouth fills with light · the inhale ───────────────────────────────── */

    const CHARGE = T_BREATH - T_MOUTH;
    tl.to(drive, { mouth: 1, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(mouthCore.inten, { value: 7, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(mouthHalo.inten, { value: 3, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(kaiju.blaze, { value: 1, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(kaiju.heat, { value: 0.7, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.call(() => {
      fx.light(MOUTH, { color: ATOMIC, intensity: 26, attack: CHARGE, duration: 0.5, distance: 8 });
      // energy sucked into the mouth
      fx.burst({
        count: 70,
        at: MOUTH,
        spread: 1.5,
        velocity: { radial: [-5.5, -3.5] },
        life: [0.26, 0.34],
        size: [0.02, 0.04],
        color: [ACCENT, WHITE_HOT, ATOMIC],
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
        delay: [0, 0.12],
      });
      // the whole back crackles
      stopBack = fx.stream({
        count: 0,
        rate: 70,
        at: [1.0, 1.7, SPINE_Z],
        spread: [5.6, 1.1, 0.3],
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.5, 2] },
        life: [0.1, 0.25],
        size: [0.015, 0.03],
        color: [WHITE_HOT, ACCENT],
        gravity: 1,
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 3,
      });
    }, [], T_MOUTH);
    tl.call(() => {
      fx.key({ intensity: 0.12, duration: 0.06 });
      fx.ambience(0.02, 0.06);
      rig.push(0.07, 0.08, 'power2.in');
    }, [], T_INHALE);

    /* ── BEAT 5 · THE BREATH ─────────────────────────────────────────────────────────────── */

    tl.call(() => {
      rig.snap(BREATH_A);
      rig.push(0, 0.05);
      rig.dutch(0.045, 0.25);
      fx.sfx(breathKey, { volume: 1 });
      fx.sfx('mythic_laser', { volume: 0.85, rate: 0.72, duration: T_CUT - T_BREATH + 0.1 });
      fx.sfx('mythic_rumble', { volume: 0.6, rate: 0.9 });
      fx.flash(ICE, 0.32, 0.2);
      fx.shake(0.7);
      fx.fov(5);
      fx.hitStop(0.05, 0.1);
      fx.post('chroma', 0.014, 0.03);
      fx.post('saturation', 0.95, 0.2);
      fx.ambience(0.2, 0.1);
      fx.key({ color: ICE, intensity: 1.5, angle: 0.4, duration: 0.08 });
      fx.haze(ATOMIC, 1.4, 1.1);
      fx.edgeGlow(ATOMIC, 0.4, 0.08);
      beamLight = fx.light(P0, { color: ATOMIC, intensity: 46, attack: 0.06, duration: T_CUT - T_BREATH + 0.05, ease: 'power4.in', distance: 11 });
      // sparks thrown forward out of the mouth along the beam
      dir.subVectors(P0, MOUTH).normalize();
      fx.burst({
        count: 40,
        at: MOUTH,
        spread: 0.2,
        velocity: { dir, cone: 0.45, speed: [6, 12] },
        life: [0.2, 0.4],
        size: [0.02, 0.045],
        color: [WHITE_HOT, ACCENT],
        drag: 1.5,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.5,
      });
    }, [], T_BREATH);
    tl.call(() => fx.post('chroma', 0.003, 0.4), [], T_BREATH + 0.06);
    tl.to(drive, { mouth: 1.35, duration: 0.08, ease: 'power2.out' }, T_BREATH);
    tl.to(drive, { reach: 1, duration: T_HIT - T_BREATH, ease: 'power2.in' }, T_BREATH);
    tl.fromTo(drive, { w: 0.05 }, { w: BEAM_W, duration: 0.09, ease: 'expo.out', immediateRender: false }, T_BREATH);
    tl.to(drive, { w: BEAM_W * 1.12, duration: T_LIFT - T_BREATH - 0.09, ease: 'sine.inOut' }, T_BREATH + 0.09);
    tl.set(beam.sheathI, { value: 2.2 }, T_BREATH);
    tl.set(beam.coreI, { value: 5 }, T_BREATH);
    tl.set(beam.helixI, { value: 2.6 }, T_BREATH);
    tl.to(mist.inten, { value: 1.15, duration: 0.1 }, T_BREATH);
    tl.to(kaiju.heat, { value: 1, duration: 0.08 }, T_BREATH);

    // the beam lands on the far corner of the table
    let stopSparks: (() => void) | null = null;
    let stopChips: (() => void) | null = null;
    let stopSmoke: (() => void) | null = null;
    tl.call(() => {
      fx.shockwave([P0.x, TRAIL_Y + 0.02, P0.z], { color: ACCENT, radius: 2.4, duration: 0.5, facing: 'y', intensity: 2.6, thickness: 0.07 });
      fx.shock(P0, { strength: 0.022, duration: 0.5, radius: 0.9 });
      fx.shake(0.35);
      fx.burst({
        count: 30,
        at: P0,
        spread: [0.3, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [3, 7] },
        life: [0.5, 0.9],
        size: [0.03, 0.07],
        color: DEBRIS,
        gravity: 9,
        drag: 0.6,
        shape: 'shard',
        spin: [3, 9],
        blend: 'alpha',
        intensity: 1,
      });
      stopSparks = fx.stream({
        count: 0,
        rate: 260,
        at: hit,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [3, 8] },
        life: [0.25, 0.6],
        size: [0.025, 0.05],
        color: [WHITE_HOT, ACCENT, ATOMIC],
        gravity: 7,
        drag: 1.6,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.2,
      });
      stopChips = fx.stream({
        count: 0,
        rate: 50,
        at: hit,
        spread: [0.25, 0.02, 0.25],
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [2, 5] },
        life: [0.4, 0.7],
        size: [0.025, 0.055],
        color: DEBRIS,
        gravity: 9,
        drag: 0.5,
        shape: 'shard',
        spin: [3, 9],
        blend: 'alpha',
        intensity: 1,
      });
      stopSmoke = fx.stream({
        count: 0,
        rate: 36,
        at: hit,
        spread: [0.3, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.6, 1.4] },
        life: [0.7, 1.1],
        size: [0.25, 0.45],
        endScale: 2.6,
        color: SMOKE,
        gravity: -0.5,
        drag: 1.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.45,
      });
    }, [], T_HIT);
    tl.set(trail.burn, { value: 0.004 }, T_HIT);
    tl.to(drive, { splash: 1, duration: 0.05 }, T_HIT);
    tl.to(drive, { dome: 1, duration: 0.06 }, T_HIT);
    tl.to(dome.inten, { value: 3.5, duration: 0.06 }, T_HIT);

    // …and sweeps across the basalt towards the pedestal, scorching it
    tl.to(drive, { s: 1, duration: SWEEP_DUR, ease: SWEEP_EASE }, T_SWEEP);
    tl.to(trail.burn, { value: 1, duration: SWEEP_DUR, ease: SWEEP_EASE }, T_SWEEP);
    tl.call(() => void fx.cameraTo(BREATH_B, { duration: 0.6, ease: 'power2.inOut' }), [], T_SWEEP + 0.03);

    const sweepEase = gsap.parseEase(SWEEP_EASE);
    const sweepTime = (u: number): number => T_SWEEP + invEase(sweepEase, u) * SWEEP_DUR;
    // every slab near the path is blown off its rest as the beam passes
    for (const s of tableSlabs) {
      const p = s.group.position;
      let best = Infinity;
      let bu = 0;
      for (let k = 0; k < path.length; k++) {
        const q = path[k]!;
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < best) {
          best = d;
          bu = k / (path.length - 1);
        }
      }
      if (best > 1.7) continue;
      const k = 1 - best / 1.7;
      tl.call(() => {
        fx.jolt(s.group, { height: 0.08 + 0.22 * k, tilt: 0.06 + 0.18 * k, duration: 0.5 });
        fx.burst({
          count: 8 + Math.round(k * 12),
          at: [p.x, 0.14, p.z],
          spread: [0.45, 0.05, 0.7],
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.5, 4] },
          life: [0.2, 0.45],
          size: [0.02, 0.04],
          color: [WHITE_HOT, ACCENT],
          gravity: 6,
          drag: 1.5,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.sfx('card_place', { volume: 0.25 + 0.2 * k, rate: 0.85 + Math.random() * 0.2 });
      }, [], sweepTime(bu));
    }
    // two blasts erupt along the way
    [0.36, 0.7].forEach((u, i) => {
      tl.call(() => {
        bezierAt(u, tmp);
        fx.shockwave([tmp.x, TRAIL_Y + 0.02, tmp.z], { color: ACCENT, radius: 1.8, duration: 0.42, facing: 'y', intensity: 2.2, thickness: 0.08 });
        fx.burst({
          count: 26,
          at: tmp,
          spread: [0.25, 0.05, 0.25],
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [3, 7] },
          life: [0.5, 0.9],
          size: [0.03, 0.07],
          color: DEBRIS,
          gravity: 9,
          drag: 0.6,
          shape: 'shard',
          spin: [3, 9],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: 10,
          at: tmp,
          spread: 0.2,
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1, 2.5] },
          life: [0.35, 0.6],
          size: [0.25, 0.45],
          endScale: 1.8,
          color: [ATOMIC, ACCENT],
          gravity: -1,
          drag: 2,
          shape: 'smoke',
          intensity: 1.6,
        });
        fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.2 + i * 0.1 });
        fx.shake(0.22);
      }, [], sweepTime(u));
    });

    /* ── BEAT 6 · focus on the rest point · the slab materialises in the core ───────────── */

    tl.to(drive, { lift: 1, duration: LIFT_DUR, ease: 'power2.inOut' }, T_LIFT);
    tl.to(drive, { splash: 0, duration: LIFT_DUR, ease: 'power1.in' }, T_LIFT);
    tl.to(drive, { w: BEAM_W * 0.55, duration: LIFT_DUR, ease: 'power2.inOut' }, T_LIFT);
    tl.to(drive, { focus: 1, duration: 0.1, ease: 'expo.out' }, T_LIFT + 0.05);
    tl.to(focusCore.inten, { value: 6, duration: 0.1 }, T_LIFT + 0.05);
    tl.to(focusHalo.inten, { value: 2.6, duration: 0.1 }, T_LIFT + 0.05);
    tl.call(() => {
      stopSparks?.();
      stopChips?.();
      stopSmoke?.();
      fx.pedestalGlow(ICE, 7, 0.08);
      fx.pedestalKick(30, 1.6);
      fx.burst({
        count: 30,
        at: disc,
        ring: { radius: [0.6, 1.1] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1.5, 3.5], swirl: [0.5, 1.5] },
        life: [0.3, 0.6],
        size: [0.02, 0.04],
        color: [WHITE_HOT, ACCENT],
        gravity: 2,
        drag: 1.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_LIFT);

    // two glowing outlines collapse onto the slab as it forms (taken while it is still at rest, unscaled)
    tl.call(() => {
      for (const [s0, d, op] of [
        [2.2, 0.16, 0.9],
        [1.6, 0.11, 0.7],
      ] as const) {
        const g = fx.ghost(slab, { color: ACCENT, opacity: op, intensity: 2.6, portrait: 0, duration: d + 0.02 });
        g.object.scale.multiplyScalar(s0);
        fx.tween(g.object.scale, { x: 1, y: 1, z: 1, duration: d, ease: 'power2.in' });
      }
      fx.sfx('mythic_charge', { volume: 0.4, rate: 1.4, offset: 0.3, duration: 0.25 });
    }, [], T_FORM - 0.002);
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { scale: 0.3, rot: [0, -0.4, 0], duration: 0.3, ease: 'back.out(1.5)' });
    rattle(ctx, tl, T_FORM + 0.02, 0.022, 0.14, 6);
    tl.call(() => void fx.cameraTo(HERO, { duration: 0.52, ease: 'power2.inOut' }), [], T_HERO);

    /* ── BEAT 7 · cut · afterglow · the plates go dark and the kaiju sinks ──────────────── */

    tl.call(() => {
      stopBack?.();
      stopBack = null;
      rig.dutch(0, 0.5);
      fx.sfx('rarity_epic', { volume: 0.45, rate: 0.82 });
      fx.sfx('mythic_punch', { volume: 0.35, rate: 0.6 });
      fx.flash(ACCENT, 0.18, 0.25);
      fx.shake(0.3);
      tmp.copy(disc).setY(disc.y + 0.02);
      fx.shockwave(tmp, { color: ACCENT, radius: 2.8, duration: 0.55, facing: 'y', intensity: 2.4, thickness: 0.06 });
      fx.shockwave(C, { color: WHITE_HOT, radius: 1.6, duration: 0.35, facing: 'camera', intensity: 1.6, thickness: 0.05 });
      fx.light([C.x, C.y + 0.3, C.z + 0.8], { color: ACCENT, intensity: 18, duration: 0.6, distance: 7 });
      slab.pulse(4.2, 0.8);
      slab.sweep(0.6, 2.4);
      const g = fx.ghost(slab, { color: ACCENT, opacity: 0.8, intensity: 2.4, portrait: 0, duration: 0.5 });
      fx.tween(g.object.scale, { x: 1.14, y: 1.1, z: 1, duration: 0.45, ease: 'power2.out' });
      fx.tween(g.opacity, { value: 0, duration: 0.45, ease: 'power2.in' });
      // radioactive embers drift up from the slab…
      fx.burst({
        count: 40,
        at: C,
        spread: [0.55, 0.85, 0.1],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9], swirl: [0.2, 0.6] },
        life: [0.9, 1.4],
        size: [0.015, 0.035],
        color: [ACCENT, ATOMIC, WHITE_HOT],
        gravity: -0.4,
        drag: 0.9,
        shape: 'ember',
        hot: 0.6,
        intensity: 2.6,
      });
      // …and all along the scorched trail
      for (let k = 6; k < path.length; k += 12) {
        const q = path[k]!;
        fx.burst({
          count: 4,
          at: [q.x, TRAIL_Y + 0.04, q.z],
          spread: [0.2, 0.02, 0.2],
          velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.8] },
          life: [0.8, 1.3],
          size: [0.015, 0.03],
          color: [ACCENT, ATOMIC],
          gravity: -0.35,
          drag: 0.8,
          shape: 'ember',
          hot: 0.5,
          intensity: 2.4,
          delay: [0, 0.35],
        });
        fx.burst({
          count: 2,
          at: [q.x, TRAIL_Y + 0.05, q.z],
          spread: [0.2, 0.02, 0.2],
          velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.6] },
          life: [0.8, 1.2],
          size: [0.2, 0.35],
          endScale: 2.4,
          color: SMOKE,
          gravity: -0.4,
          drag: 1,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.3,
          delay: [0, 0.25],
        });
      }
    }, [], T_CUT);
    tl.to(drive, { w: 0, duration: 0.07, ease: 'power2.in' }, T_CUT);
    tl.to([beam.sheathI, beam.coreI, beam.helixI], { value: 0, duration: 0.08 }, T_CUT);
    tl.to(drive, { focus: 0, duration: 0.1, ease: 'power2.in' }, T_CUT);
    tl.to(drive, { dome: 0, duration: 0.08 }, T_CUT);
    tl.to(drive, { mouth: 0, duration: 0.2, ease: 'power2.in' }, T_CUT);
    tl.to(trail.cool, { value: 0.6, duration: 0.5, ease: 'power1.out' }, T_CUT);
    tl.call(() => {
      beamLight = null;
    }, [], T_CUT + 0.12);
    tl.call(() => {
      fx.key({ color: mixHex(WARM, ICE, 0.55), intensity: 1.1, angle: 0.27, duration: 0.4 });
      fx.ambience(0.3, 0.5);
      fx.post('saturation', 1, 0.4);
      fx.post('vignette', 0.9, 0.4);
      fx.post('chroma', 0, 0.3);
      fx.edgeGlow(ACCENT, 0.12, 0.4);
      fx.pedestalGlow(ACCENT, 2.2, 0.4);
    }, [], T_CUT + 0.04);

    // the plates drain from the neck back to the tail, sputtering as they die; the back sinks into the dark
    tl.to(kaiju.ignite, { value: -0.2, duration: DRAIN_DUR, ease: 'power1.in' }, T_DRAIN);
    tl.to([kaiju.blaze, kaiju.heat], { value: 0, duration: 0.25, ease: 'power1.out' }, T_DRAIN);
    tl.to(mist.inten, { value: 0, duration: 0.45, ease: 'power1.in' }, T_DRAIN);
    tl.to(kaiju.rise, { value: 0, duration: SINK_DUR, ease: 'power2.in' }, T_SINK);

    // residual charge: two last sparks leap from the case to the pedestal
    [
      [T_ARC1, 0.47, -0.74],
      [T_ARC2, -0.47, -0.7],
    ].forEach(([t, sx, sy]) => {
      tl.call(() => {
        slabPoint(ctx, sx!, sy!, 0, tmp);
        tmp2.set(disc.x + sx! * 1.6, disc.y + 0.02, disc.z + 0.45);
        fx.bolt(tmp, tmp2, { color: ACCENT, segments: 7, jitter: 0.16, branches: 0, duration: 0.14, width: 0.009, intensity: 4 });
        fx.sfx('vfx_lightning', { volume: 0.14, rate: 1.7 });
        fx.burst({
          count: 6,
          at: tmp2,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.8, 2] },
          life: [0.15, 0.3],
          size: [0.015, 0.03],
          color: [WHITE_HOT, ACCENT],
          gravity: 4,
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          hot: 1,
          intensity: 3,
        });
      }, [], t!);
    });

    // the scorch keeps smouldering after the cut, then cools to bare stone (the scope lives 1.6 s more)
    tl.call(() => {
      fx.tween(trail.cool, { value: 1, duration: 1.0, ease: 'power1.in' });
      fx.tween(trail.charAmt, { value: 0, duration: 1.3, ease: 'power2.in' });
    }, [], T_SETTLE);

    settle(ctx, tl, T_SETTLE, 0.18);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default atomicBreath;
