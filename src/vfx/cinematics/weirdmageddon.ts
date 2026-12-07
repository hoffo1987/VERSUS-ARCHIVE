import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  max,
  min,
  fract,
  smoothstep,
  step,
  mix,
  length,
  atan,
  sin,
  dot,
  positionLocal,
  normalLocal,
  normalView,
  texture,
  time,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, mixHex } from '../choreo';

/**
 * LA REALTÀ È UN TRUCCO — Bill Cipher (Gravity Falls). 2.5 s (+0.45 s director prelude).
 *
 * The presence is drawn as an ORIGINAL archive sigil — a golden one-eyed pyramid in the old
 * "all-seeing eye" iconography, engraved with concentric triangles and three edge seams —
 * plus a ring of ten original geometric glyphs. Palette: Bill yellow, ink black, pink-magenta weirdness.
 *
 * 0.00  The vault drops to near-black. From the pedestal a golden pyramid sigil corkscrews up
 *       (two full turns, decelerating) with a radiant glory of yellow rays behind it; its eye is shut.
 * 0.50  The eye SNAPS open — the whole room INVERTS (post invert) for a beat, with a one-frame
 *       stutter at 0.66; a ripple of refracted air leaves the eye.
 * 0.58  A wheel of ten glyphs burns itself onto the table around the pedestal (angular wipe with a
 *       white-hot head), then starts to spin, slowly at first.
 * 0.72  Weirdness: lights go pink-magenta, the image wobbles (live chroma), pink pixels fizz upward,
 *       floating eyeballs (all staring at YOU) and little gold pyramids pop into orbit around the
 *       sigil, every slab on the table hiccups off its slot as if gravity forgot itself.
 * 0.98  Blink. 1.08 the pupil darts to P1's side, 1.20 to P2's (a pink arc zaps the wheel each time),
 *       1.32 back at the lens and narrows to a slit. 1.42 a quick double blink.
 * 1.50  Crescendo: the room strobes yellow/black, the wheel and the orbit race, the glory spins,
 *       the sigil swells and the camera pushes onto the eye.
 * 1.74  Wind-up: everything freezes, the sigil leans back and squints…
 * 1.82  SNAP (mythic_snap + the character's glass SFX, hit-stop): the sigil flips edge-on and
 *       collapses into a point, the orbiters and the wheel are sucked into it, a one-frame negative,
 *       yellow shock rings, the table slabs clatter back into place.
 * 1.85  The slab spins in out of the vanishing point under a yellow/black hazard strobe
 *       (visible / dark / visible…), the room returns at 2.02.
 * 2.04  One little pyramid missed the memo: parked by the slab's corner it looks left, right…
 * 2.20  …and pops with a tiny chime. 2.30 settle; the portrait reads clean from ~2.1.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V2U = THREE.UniformNode<'vec2', THREE.Vector2>;

/* ── palette ─────────────────────────────────────────────────────────────── */
const YELLOW = '#FBC02D';
const GOLD = '#F2B728';
const GOLD_DEEP = '#7A5410';
const GOLD_HOT = '#FFE36A';
const INK = '#141210';
const CREAM = '#FFF6DC';
const PINK = '#FF3FA4';
const MAGENTA = '#D41B8C';
const HOT = '#FFF8E6';
const PINK_C = new THREE.Color(PINK);

/* ── beats (timeline seconds; the director adds its prelude before 0) ───── */
const T_RISE = 0.0;
const T_OPEN = 0.5;
const T_WHEEL = 0.58;
const T_STUTTER = 0.66;
const T_ORBIT = 0.72;
const T_UNINVERT = 0.84;
const T_BLINK1 = 0.98;
const T_LOOK_L = 1.08;
const T_LOOK_R = 1.2;
const T_LOOK_C = 1.32;
const T_BLINK2 = 1.42;
const T_CRESC = 1.5;
const T_WIND = 1.74;
const T_SNAP = 1.82;
const T_REVEAL = 1.85;
const T_ROOM = 2.02;
const T_PEEK = 2.04;
const T_POP = 2.2;
const T_SETTLE = 2.3;
const END = 2.5;

/** Yellow/black hazard strobe after the snap: [time, slab visible, flash strength]. */
const STROBE: readonly (readonly [number, boolean, number])[] = [
  [T_REVEAL, true, 0.5],
  [1.885, false, 0],
  [1.92, true, 0.36],
  [1.95, false, 0],
  [1.985, true, 0.22],
];
/** Crescendo room strobe: [time, ambience]. */
const CRESC_FLICK: readonly (readonly [number, number])[] = [
  [1.52, 0.34],
  [1.56, 0.03],
  [1.6, 0.3],
  [1.64, 0.02],
  [1.68, 0.28],
  [1.71, 0.02],
];

/* ── sigil geometry ──────────────────────────────────────────────────────── */
const SIDE = 1.5;
const TRI_H = (SIDE * Math.sqrt(3)) / 2;
const IN_R = SIDE / (2 * Math.sqrt(3));
const DEPTH = 0.16;
const BEVEL = 0.035;
const FRONT_Z = DEPTH / 2 + BEVEL;
/** The sigil floats this far above the slab's rest centre. */
const SIG_LIFT = 0.2;

/* ── glyph wheel ─────────────────────────────────────────────────────────── */
const WHEEL_R = 2.35;
const WHEEL_Y = 0.07;
const TAU = Math.PI * 2;

/* ── orbiters ────────────────────────────────────────────────────────────── */
const N_EYE = 8;
const N_PYR = 10;
const POP = 0.22;

/* ── camera (slab-framing poses look down on it by ≥ 15°: the glass mirrors the dark table) ── */
const RISE: CameraPose = { position: [0, 2.35, 5.1], target: [0, 1.6, -0.55], fov: 44 };
const WHEEL: CameraPose = { position: [0.85, 3.55, 5.15], target: [0, 1.0, -0.55], fov: 46 };
const CRESC: CameraPose = { position: [0, 2.5, 4.05], target: [0, 1.62, -0.55], fov: 40 };
const FINAL: CameraPose = { position: [0, 2.72, 4.45], target: [0, 1.36, -0.55], fov: 38 };

const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);

/* ── tiny maths (allocation-free) ────────────────────────────────────────── */
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutBack = (t: number, s: number): number => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   The sigil: extruded gold pyramid face + a living eye + a radiant glory
   ══════════════════════════════════════════════════════════════════════════ */
interface Sigil {
  root: THREE.Group;
  bob: THREE.Group;
  glow: FU;
  lines: FU;
  weird: FU;
  lid: FU;
  look: V2U;
  slit: FU;
  charge: FU;
  iris: CU;
  rays: FU;
  spin: FU;
}

function makeSigil(fx: FxScope): Sigil {
  const root = fx.add(new THREE.Group());
  const bob = new THREE.Group();
  root.add(bob);

  /* gold body — engraved with concentric triangles and three seams running to the corners */
  const glow = uniform(0);
  const lines = uniform(0);
  const weird = uniform(0);
  const uGold = uniform(new THREE.Color(GOLD));
  const uDeep = uniform(new THREE.Color(GOLD_DEEP));
  const uHot = uniform(new THREE.Color(GOLD_HOT));
  const uPink = uniform(new THREE.Color(PINK));
  const bodyMat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.3 }));
  {
    const p = positionLocal.xy;
    const d = max(max(p.y.negate(), dot(p, vec2(0.866, 0.5))), dot(p, vec2(-0.866, 0.5))).div(IN_R);
    const f = fract(d.mul(5.0));
    const groove = smoothstep(0.11, 0.0, min(f, float(1).sub(f))).mul(step(0.5, d));
    const seamA = smoothstep(0.014, 0.0, abs(p.x)).mul(step(0.0, p.y));
    const seamB = smoothstep(0.014, 0.0, abs(p.x.mul(-0.5).sub(p.y.mul(-0.866)))).mul(step(0.0, p.x.negate()));
    const seamC = smoothstep(0.014, 0.0, abs(p.x.mul(-0.5).sub(p.y.mul(0.866)))).mul(step(0.0, p.x));
    const seam = max(max(seamA, seamB), seamC).mul(step(0.45, d));
    const cut = max(groove, seam);
    bodyMat.colorNode = mix(uGold, uDeep, cut.mul(0.8));
    bodyMat.emissiveNode = uGold.mul(glow).add(mix(uHot, uPink, weird).mul(cut.mul(lines)));
  }
  const shape = new THREE.Shape();
  shape.moveTo(0, (TRI_H * 2) / 3);
  shape.lineTo(-SIDE / 2, -TRI_H / 3);
  shape.lineTo(SIDE / 2, -TRI_H / 3);
  shape.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 2,
    curveSegments: 1,
    steps: 1,
  });
  bodyGeo.translate(0, 0, -DEPTH / 2);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.frustumCulled = false;
  bob.add(body);

  /* the eye — almond lids, a slit pupil that wanders, a golden iris, a wet glint */
  const lid = uniform(0);
  const look = uniform(new THREE.Vector2(0, 0));
  const slit = uniform(1);
  const charge = uniform(0);
  const iris = uniform(new THREE.Color(GOLD_HOT));
  const uCream = uniform(new THREE.Color(CREAM));
  const uInk = uniform(new THREE.Color(INK));
  const uWhite = uniform(new THREE.Color(HOT));
  const eyeMat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide }),
  );
  {
    const q = uv().sub(0.5).mul(2.0);
    const x2 = q.x.mul(q.x);
    const prof = float(1).sub(x2).max(0.0);
    const hh = lid.mul(0.5).mul(prof);
    const ay = abs(q.y);
    const inside = smoothstep(0.02, -0.02, ay.sub(hh)).mul(step(x2, 1.0));
    const rimW = prof.mul(0.07).add(0.012);
    const rim = smoothstep(rimW, rimW.mul(0.35), abs(ay.sub(hh))).mul(smoothstep(1.0, 0.86, abs(q.x)));
    const pq = q.sub(look);
    const px = pq.x.div(slit.mul(0.13));
    const py = pq.y.div(0.46);
    const pr = px.mul(px).add(py.mul(py));
    const pupil = smoothstep(1.0, 0.8, pr).mul(inside);
    const irisM = smoothstep(2.7, 2.1, pr).mul(inside);
    const gl = smoothstep(0.075, 0.035, length(pq.sub(vec2(-0.11, 0.17)))).mul(inside);
    const c1 = mix(uCream, iris, irisM.mul(0.85));
    const c2 = mix(c1, uInk, pupil);
    const c3 = mix(c2, uInk, rim);
    const boost = float(1).add(charge.mul(float(1).sub(pupil)).mul(float(1).sub(rim)).mul(2.2));
    eyeMat.colorNode = c3.mul(boost).add(uWhite.mul(gl.mul(1.6)));
    eyeMat.opacityNode = max(inside, rim).min(1.0);
  }
  const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), eyeMat);
  eye.position.set(0, -0.01, FRONT_Z + 0.006);
  eye.renderOrder = 23;
  eye.frustumCulled = false;
  bob.add(eye);

  /* radiant glory behind the pyramid */
  const rays = uniform(0);
  const spin = uniform(0);
  const uRay = uniform(new THREE.Color(YELLOW));
  const rayMat = additiveMat(fx);
  {
    const q = uv().sub(0.5).mul(2.0);
    const r = length(q);
    const a = atan(q.y, q.x);
    const big = smoothstep(0.35, 0.95, sin(a.mul(9.0).add(spin)).mul(0.5).add(0.5));
    const fine = smoothstep(0.62, 1.0, sin(a.mul(23.0).sub(spin.mul(1.7))).mul(0.5).add(0.5)).mul(0.4);
    const fall = float(1).sub(r).max(0.0);
    const core = smoothstep(0.55, 0.0, r).mul(0.5);
    rayMat.colorNode = uRay.mul(rays);
    rayMat.opacityNode = big.add(fine).mul(fall.mul(fall)).add(core.mul(fall)).min(1.0);
  }
  const glory = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), rayMat);
  glory.position.set(0, 0.05, -0.22);
  glory.renderOrder = 20;
  glory.frustumCulled = false;
  bob.add(glory);

  return { root, bob, glow, lines, weird, lid, look, slit, charge, iris, rays, spin };
}

/* ══════════════════════════════════════════════════════════════════════════
   The glyph wheel: ten original symbols burnt into a ring on the table
   ══════════════════════════════════════════════════════════════════════════ */
function drawGlyph(g: CanvasRenderingContext2D, k: number, u: number): void {
  const P = (x: number, y: number): [number, number] => [x * u, y * u];
  const dot = (x: number, y: number, r: number): void => {
    g.beginPath();
    g.arc(...P(x, y), r * u, 0, TAU);
    g.fill();
  };
  g.beginPath();
  switch (k) {
    case 0: // sun
      g.arc(0, 0, 0.55 * u, 0, TAU);
      g.stroke();
      dot(0, 0, 0.13);
      return;
    case 1: // twin waves
      for (const yy of [-0.25, 0.25]) {
        g.moveTo(...P(-0.7, yy));
        for (let i = 1; i <= 16; i++) {
          const x = -0.7 + (1.4 * i) / 16;
          g.lineTo(...P(x, yy + Math.sin(x * 6.5) * 0.12));
        }
      }
      break;
    case 2: // diamond with cross
      g.moveTo(...P(0, -0.75));
      g.lineTo(...P(0.6, 0));
      g.lineTo(...P(0, 0.75));
      g.lineTo(...P(-0.6, 0));
      g.closePath();
      g.moveTo(...P(0, -0.4));
      g.lineTo(...P(0, 0.4));
      g.moveTo(...P(-0.3, 0));
      g.lineTo(...P(0.3, 0));
      break;
    case 3: // open crescent
      g.arc(0, 0, 0.6 * u, Math.PI * 0.25, Math.PI * 1.75);
      g.stroke();
      dot(0.12, 0, 0.12);
      return;
    case 4: // spiral
      g.moveTo(...P(0.08, 0));
      for (let i = 1; i <= 44; i++) {
        const t = i / 44;
        const a = t * Math.PI * 3.4;
        const r = 0.08 + t * 0.58;
        g.lineTo(...P(Math.cos(a) * r, Math.sin(a) * r));
      }
      break;
    case 5: // three dots in a ring
      g.arc(0, 0, 0.7 * u, 0, TAU);
      g.stroke();
      dot(0, -0.36, 0.13);
      dot(-0.32, 0.22, 0.13);
      dot(0.32, 0.22, 0.13);
      return;
    case 6: // hourglass
      g.moveTo(...P(-0.5, -0.62));
      g.lineTo(...P(0.5, -0.62));
      g.lineTo(...P(-0.5, 0.62));
      g.lineTo(...P(0.5, 0.62));
      g.closePath();
      break;
    case 7: // five-point star
      for (let i = 0; i <= 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 0.68 : 0.28;
        if (i === 0) g.moveTo(...P(Math.cos(a) * r, Math.sin(a) * r));
        else g.lineTo(...P(Math.cos(a) * r, Math.sin(a) * r));
      }
      break;
    case 8: // square with diagonal
      g.rect(-0.5 * u, -0.5 * u, u, u);
      g.moveTo(...P(-0.5, 0.5));
      g.lineTo(...P(0.5, -0.5));
      break;
    default: // little almond eye
      g.moveTo(...P(-0.72, 0));
      g.quadraticCurveTo(...P(0, -0.62), ...P(0.72, 0));
      g.quadraticCurveTo(...P(0, 0.62), ...P(-0.72, 0));
      g.stroke();
      dot(0, 0, 0.16);
      return;
  }
  g.stroke();
}

/** Red channel = ring linework (Bill yellow), green channel = glyphs (weirdness pink). */
function drawWheel(g: CanvasRenderingContext2D, S: number): void {
  const c = S / 2;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // ring linework
  g.strokeStyle = 'rgb(255,0,0)';
  g.lineWidth = S * 0.0065;
  for (const r of [0.985, 0.952, 0.64, 0.608]) {
    g.beginPath();
    g.arc(c, c, r * c, 0, TAU);
    g.stroke();
  }
  g.lineWidth = S * 0.005;
  for (let k = 0; k < 10; k++) {
    const a = ((k + 0.5) / 10) * TAU;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * 0.64 * c, c + Math.sin(a) * 0.64 * c);
    g.lineTo(c + Math.cos(a) * 0.952 * c, c + Math.sin(a) * 0.952 * c);
    g.stroke();
  }
  g.lineWidth = S * 0.003;
  for (let k = 0; k < 60; k++) {
    const a = (k / 60) * TAU;
    const r0 = k % 6 === 0 ? 0.952 : 0.966;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * r0 * c, c + Math.sin(a) * r0 * c);
    g.lineTo(c + Math.cos(a) * 0.985 * c, c + Math.sin(a) * 0.985 * c);
    g.stroke();
  }
  // glyphs, their tops pointing outwards
  g.strokeStyle = 'rgb(0,255,0)';
  g.fillStyle = 'rgb(0,255,0)';
  g.lineWidth = S * 0.011;
  const u = 0.105 * c;
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU;
    g.save();
    g.translate(c + Math.cos(a) * 0.796 * c, c + Math.sin(a) * 0.796 * c);
    g.rotate(a + Math.PI / 2);
    drawGlyph(g, k, u);
    g.restore();
  }
}

interface Wheel {
  mesh: THREE.Mesh;
  inten: FU;
  sweep: FU;
  head: FU;
  pulse: FU;
}

function makeWheel(fx: FxScope): Wheel {
  const S = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  if (g) drawWheel(g, S);
  const tex = fx.track(new THREE.CanvasTexture(canvas));
  tex.anisotropy = 4;
  const inten = uniform(0);
  const sweep = uniform(0);
  const head = uniform(0);
  const pulse = uniform(1);
  const uYel = uniform(new THREE.Color(YELLOW));
  const uPink = uniform(new THREE.Color(PINK));
  const uWhite = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx);
  const tx = texture(tex, uv());
  const q = uv().sub(0.5).mul(2.0);
  const a01 = atan(q.y, q.x).div(TAU).add(0.5);
  const shown = smoothstep(sweep, sweep.sub(0.015), a01);
  const front = smoothstep(0.07, 0.0, sweep.sub(a01)).mul(shown).mul(head);
  const flick = sin(time.mul(21.0).add(a01.mul(62.83))).mul(0.25).add(0.8);
  const ink = tx.r.add(tx.g);
  mat.colorNode = uYel
    .mul(tx.r)
    .add(uPink.mul(tx.g.mul(flick).mul(pulse)))
    .mul(shown)
    .add(uWhite.mul(front.mul(ink).mul(1.4)))
    .mul(inten);
  mat.opacityNode = ink.min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WHEEL_R * 2, WHEEL_R * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten, sweep, head, pulse };
}

/* ══════════════════════════════════════════════════════════════════════════
   Orbiters: floating eyeballs and little gold pyramids (instanced)
   ══════════════════════════════════════════════════════════════════════════ */
interface OrbitParams {
  rad: number;
  h: number;
  ph: number;
  w: number;
  size: number;
  at: number;
  bob: number;
  spin: number;
  tilt: number;
}

function orbitParams(n: number, size: [number, number]): OrbitParams[] {
  const out: OrbitParams[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      rad: rand(1.3, 2.2),
      h: rand(0.75, 2.55),
      ph: (i / n) * TAU + rand(-0.25, 0.25),
      w: rand(0.8, 1.5) * (i % 3 === 2 ? -1 : 1),
      size: rand(size[0], size[1]),
      at: rand(0, 0.36),
      bob: rand(0, TAU),
      spin: rand(1.5, 3.5) * (i % 2 ? 1 : -1),
      tilt: rand(-0.6, 0.6),
    });
  }
  return out;
}

function makeEyeballMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  const uCream = uniform(new THREE.Color(CREAM));
  const uIris = uniform(new THREE.Color(PINK));
  const uInk = uniform(new THREE.Color(INK));
  const uRim = uniform(new THREE.Color(MAGENTA));
  const uWhite = uniform(new THREE.Color(HOT));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const n = normalLocal;
  const irisM = smoothstep(0.7, 0.74, n.z);
  const limbus = smoothstep(0.68, 0.71, n.z).sub(smoothstep(0.72, 0.76, n.z)).max(0.0);
  const pupil = smoothstep(0.88, 0.9, n.z);
  const shade = dot(normalView, vec3(0.3, 0.55, 0.78)).mul(0.45).add(0.6).max(0.2);
  const fres = float(1).sub(abs(normalView.z)).pow(2.5);
  const glint = smoothstep(0.965, 0.99, dot(normalView, vec3(-0.3, 0.4, 0.866)));
  const c1 = mix(uCream.mul(shade), uIris.mul(shade.mul(1.4)), irisM);
  const c2 = mix(c1, uInk, max(pupil, limbus.mul(0.8)));
  mat.colorNode = c2.add(uRim.mul(fres.mul(0.9))).add(uWhite.mul(glint.mul(1.5)));
  return mat;
}

function makePyramidMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  const uGold = uniform(new THREE.Color(GOLD));
  const uRim = uniform(new THREE.Color(PINK));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const shade = dot(normalView, vec3(0.25, 0.7, 0.67)).mul(0.5).add(0.5);
  const fres = float(1).sub(abs(normalView.z)).pow(2.0);
  mat.colorNode = uGold.mul(shade.mul(1.3).add(0.25)).add(uRim.mul(fres.mul(0.8)));
  return mat;
}

function pyramidGeometry(): THREE.BufferGeometry {
  const base = new THREE.ConeGeometry(1, 1.5, 3, 1);
  const geo = base.toNonIndexed();
  base.dispose();
  geo.computeVertexNormals();
  return geo;
}

/* ══════════════════════════════════════════════════════════════════════════ */

const weirdmageddon: CinematicDef = {
  id: 'weirdmageddon',
  title: 'LA REALTÀ È UN TRUCCO',
  subtitle: "Bill Cipher — Ologrammi ovunque. Fidatevi solo dell'oro. Ciao!",
  owner: 'bill-cipher',
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs, rest } = ctx;
    const rig = ctx.sm.rig;
    const post = ctx.vfx.rm.post;
    const sigKey = character.vfx.sfxKey || 'mythic_glass';
    const SIG = rest.position.clone().add(new THREE.Vector3(0, SIG_LIFT, 0));
    const base = new THREE.Vector3(pedestalTop.x, WHEEL_Y, pedestalTop.z);
    const wheelLight = new THREE.Vector3(base.x, 0.45, base.z + 0.4);
    const tmp = new THREE.Vector3();

    /* ── build (everything parked invisible: programs compile during the prelude) ── */
    const sig = makeSigil(fx);
    sig.root.position.set(SIG.x, pedestalTop.y + 0.05, SIG.z);
    sig.root.scale.setScalar(1e-4);
    const bobAmt = { v: 0 };
    fx.onUpdate((_dt, t) => {
      sig.bob.position.y = Math.sin(t * 2.4) * 0.035 * bobAmt.v;
      sig.bob.rotation.z = Math.sin(t * 1.6) * 0.05 * bobAmt.v;
    });

    const wheel = makeWheel(fx);
    wheel.mesh.position.copy(base);

    const eyeMat = makeEyeballMat(fx);
    const pyrMat = makePyramidMat(fx);
    const eyes = fx.track(fx.add(new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), eyeMat, N_EYE)));
    const pyrs = fx.track(fx.add(new THREE.InstancedMesh(pyramidGeometry(), pyrMat, N_PYR)));
    for (const m of [eyes, pyrs]) {
      m.frustumCulled = false;
      for (let i = 0; i < m.count; i++) m.setMatrixAt(i, ZERO_M);
      m.instanceMatrix.needsUpdate = true;
    }
    const EYE_P = orbitParams(N_EYE, [0.075, 0.13]);
    const PYR_P = orbitParams(N_PYR, [0.06, 0.11]);

    // the straggler: one little pyramid that misses the snap
    const straggler = fx.add(new THREE.Mesh(pyramidGeometry(), pyrMat));
    straggler.frustumCulled = false;
    straggler.position.copy(SIG);
    straggler.scale.setScalar(1e-4);
    const peekAt = new THREE.Vector3(0.7, 0.74, 0.16).applyEuler(rest.rotation).add(rest.position);

    /* orbit driver (timeline-driven: skippable and slowed by hit-stop like everything else) */
    const orb = { t: 0, gather: 0, speed: 0 };
    let orbAng = 0;
    let orbDone = false;
    const dummy = new THREE.Object3D();
    const camPos = new THREE.Vector3();
    const lookT = new THREE.Vector3();
    fx.onUpdate((dt) => {
      if (orb.t <= 0 || orbDone) return;
      if (orb.gather >= 1) {
        for (let i = 0; i < N_EYE; i++) eyes.setMatrixAt(i, ZERO_M);
        for (let i = 0; i < N_PYR; i++) pyrs.setMatrixAt(i, ZERO_M);
        eyes.instanceMatrix.needsUpdate = true;
        pyrs.instanceMatrix.needsUpdate = true;
        orbDone = true;
        return;
      }
      orbAng += dt * orb.speed;
      fx.camera.getWorldPosition(camPos);
      const ge = orb.gather * orb.gather;
      for (let i = 0; i < N_EYE + N_PYR; i++) {
        const isEye = i < N_EYE;
        const o = isEye ? EYE_P[i]! : PYR_P[i - N_EYE]!;
        const mesh = isEye ? eyes : pyrs;
        const idx = isEye ? i : i - N_EYE;
        const k = clamp01((orb.t - o.at) / POP);
        const s = o.size * (k > 0 ? easeOutBack(k, 2.2) : 0) * (1 - ge);
        if (s <= 1e-4) {
          mesh.setMatrixAt(idx, ZERO_M);
          continue;
        }
        const a = o.ph + orbAng * o.w;
        const y = o.h + Math.sin(orbAng * 1.7 + o.bob) * 0.12;
        dummy.position.set(
          lerp(base.x + Math.cos(a) * o.rad, SIG.x, ge),
          lerp(y, SIG.y, ge),
          lerp(base.z + Math.sin(a) * o.rad, SIG.z, ge),
        );
        if (isEye) {
          // every eyeball stares at the lens, with a little nervous saccade
          lookT.set(
            camPos.x + Math.sin(i * 1.7 + orbAng * 2.1) * 0.5,
            camPos.y + Math.cos(i * 2.3 + orbAng * 1.6) * 0.35,
            camPos.z,
          );
          dummy.lookAt(lookT);
        } else {
          dummy.rotation.set(o.tilt + orbAng * o.spin * 0.4, orbAng * o.spin, Math.sin(orbAng + o.bob) * 0.45);
        }
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      }
      eyes.instanceMatrix.needsUpdate = true;
      pyrs.instanceMatrix.needsUpdate = true;
    });

    /* weirdness wobble: live chromatic aberration while the room is "wrong" */
    const weird = { v: 0 };
    fx.onUpdate((_dt, t) => {
      if (weird.v <= 0) return;
      post.chroma.value = weird.v * (0.0045 + 0.0035 * Math.sin(t * 19.0) + 0.002 * Math.sin(t * 47.0));
    });

    /* ══ BEAT 1 · the sigil rises (0.00) ═══════════════════════════════════ */
    tl.call(() => {
      rig.breathing = 0;
      fx.ambience(0.05, 0.25);
      fx.key({ color: YELLOW, intensity: 1.15, angle: 0.26, duration: 0.25 });
      fx.post('vignette', 1.1, 0.3);
      fx.post('saturation', 1.1, 0.3);
      fx.pedestalGlow(YELLOW, 4.2, 0.2);
      fx.pedestalKick(18, 1.4);
      void fx.cameraTo(RISE, { duration: 0.6, ease: 'power3.out' });
      fx.light([pedestalTop.x, pedestalTop.y + 0.7, pedestalTop.z + 0.5], { color: YELLOW, intensity: 18, attack: 0.25, duration: 0.6, distance: 7 });
      fx.sfx('mythic_portal', { volume: 0.55, rate: 1.15 });
      fx.sfx('vfx_glitch', { volume: 0.45, rate: 0.8 });
      tmp.copy(pedestalTop).setY(pedestalTop.y + 0.06);
      fx.burst({
        count: 34,
        at: tmp,
        ring: { radius: [0.3, 0.9] },
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.2, 3.2], swirl: [1.5, 3] },
        life: [0.4, 0.8],
        size: [0.025, 0.05],
        color: [YELLOW, GOLD_HOT, HOT],
        gravity: -0.5,
        drag: 1.6,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_RISE);
    tl.fromTo(sig.root.position, { y: pedestalTop.y + 0.05 }, { y: SIG.y, duration: 0.56, ease: 'power3.out', immediateRender: false }, T_RISE);
    tl.fromTo(sig.root.scale, { x: 0.15, y: 0.15, z: 0.15 }, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'back.out(1.6)', immediateRender: false }, T_RISE);
    tl.fromTo(sig.root.rotation, { y: -Math.PI * 4 }, { y: 0, duration: 0.62, ease: 'power3.out', immediateRender: false }, T_RISE);
    tl.fromTo(sig.rays, { value: 0 }, { value: 1.4, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_RISE + 0.08);
    tl.fromTo(sig.glow, { value: 0 }, { value: 0.35, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_RISE);
    tl.fromTo(sig.lines, { value: 0 }, { value: 1.2, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_RISE + 0.1);
    tl.fromTo(sig.spin, { value: 0 }, { value: 11, duration: T_SNAP, ease: 'power1.in', immediateRender: false }, T_RISE);
    tl.to(bobAmt, { v: 1, duration: 0.3, ease: 'power1.out' }, 0.5);

    /* ══ BEAT 2 · the eye opens — the room inverts (0.50) ═══════════════════ */
    tl.to(sig.lid, { value: 1, duration: 0.09, ease: 'back.out(3)' }, T_OPEN);
    tl.call(() => {
      fx.post('invert', 1, 0.02, 'none');
      fx.post('saturation', 1.3, 0.05);
      fx.sfx('mythic_timestop', { volume: 0.6, rate: 1.3 });
      fx.shock(SIG, { strength: 0.03, duration: 0.5, radius: 0.9 });
      fx.light(tmp.copy(SIG).setZ(SIG.z + 0.6), { color: GOLD_HOT, intensity: 28, duration: 0.5, distance: 8 });
      fx.fov(3);
      fx.shake(0.18);
      fx.burst({ count: 1, at: tmp.copy(SIG).setZ(SIG.z + FRONT_Z + 0.05), life: 0.3, size: 0.9, endScale: 2.4, color: GOLD_HOT, shape: 'ring', intensity: 2.2 });
    }, [], T_OPEN);
    tl.call(() => fx.post('invert', 0, 0.001, 'none'), [], T_STUTTER);
    tl.call(() => fx.post('invert', 1, 0.001, 'none'), [], T_STUTTER + 0.035);
    tl.call(() => fx.post('invert', 0, 0.07, 'power1.in'), [], T_UNINVERT);

    /* ══ BEAT 3 · the glyph wheel burns itself onto the table (0.58) ═══════ */
    tl.call(() => {
      void fx.cameraTo(WHEEL, { duration: 0.75, ease: 'power2.inOut' });
      rig.dutch(0.07, 0.6);
      fx.sfx('vfx_mech', { volume: 0.55, rate: 1.25 });
      fx.sfx('synergy_link', { volume: 0.45, rate: 0.7, delay: 0.12 });
      fx.light(wheelLight, { color: YELLOW, intensity: 14, attack: 0.15, duration: 0.9, distance: 6 });
      fx.burst({
        count: 44,
        at: base,
        ring: { radius: [1.5, 2.3] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.8, 2.4] },
        life: [0.35, 0.7],
        size: [0.02, 0.045],
        color: [YELLOW, PINK, HOT],
        gravity: 1.2,
        drag: 1.4,
        shape: 'spark',
        stretch: 0.04,
        hot: 0.6,
        intensity: [2, 3],
        delay: [0, 0.3],
      });
    }, [], T_WHEEL);
    tl.fromTo(wheel.inten, { value: 0 }, { value: 2.2, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_WHEEL);
    tl.set(wheel.head, { value: 1 }, T_WHEEL);
    tl.fromTo(wheel.sweep, { value: 0 }, { value: 1.02, duration: 0.34, ease: 'power2.inOut', immediateRender: false }, T_WHEEL);
    tl.to(wheel.head, { value: 0, duration: 0.15, ease: 'power1.in' }, T_WHEEL + 0.3);
    tl.fromTo(wheel.mesh.scale, { x: 0.7, y: 0.7 }, { x: 1, y: 1, duration: 0.4, ease: 'back.out(1.8)', immediateRender: false }, T_WHEEL);
    tl.fromTo(wheel.mesh.rotation, { z: 0 }, { z: Math.PI * 2.3, duration: T_SNAP - T_WHEEL, ease: 'power2.in', immediateRender: false }, T_WHEEL);

    /* ══ BEAT 4 · weirdness: orbiters, pink rifts, gravity hiccups (0.72) ══ */
    tl.call(() => {
      fx.key({ color: MAGENTA, intensity: 1.0, angle: 0.3, duration: 0.25 });
      fx.edgeGlow(MAGENTA, 0.42, 0.3);
      fx.haze(PINK, 0.9, 1.1);
      fx.pedestalGlow(MAGENTA, 3.4, 0.3);
      fx.ambience(0.1, 0.3);
      fx.sfx('vfx_glitch', { volume: 0.55, rate: 1.1 });
      fx.sfx('mythic_void', { volume: 0.4, rate: 1.5 });
      fx.sphere(SIG, { mode: 'shell', color: MAGENTA, radius: 3.4, duration: 0.8, intensity: 0.45 });
      fx.light(tmp.copy(SIG).setY(SIG.y + 0.8), { color: PINK, intensity: 12, attack: 0.2, duration: 1.0, distance: 9 });
      fx.stream({
        rate: 70,
        duration: 1.05,
        count: 0,
        at: [base.x, 1.3, base.z],
        spread: [2.3, 1.1, 1.5],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.2, 0.9] },
        life: [0.25, 0.6],
        size: [0.03, 0.07],
        color: [PINK, MAGENTA, YELLOW],
        gravity: -0.4,
        drag: 0.6,
        shape: 'square',
        spin: [-4, 4],
        intensity: [1.4, 2.4],
      });
      // gravity forgets itself for a moment: every slab on the table hiccups off its slot
      for (const s of tableSlabs) fx.jolt(s.group, { height: rand(0.22, 0.42), tilt: 0.45, duration: 0.7, delay: rand(0, 0.15) });
    }, [], T_ORBIT);
    tl.fromTo(weird, { v: 0 }, { v: 1, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_ORBIT);
    tl.fromTo(sig.weird, { value: 0 }, { value: 1, duration: 0.3, immediateRender: false }, T_ORBIT);
    tl.to(sig.lines, { value: 1.8, duration: 0.3 }, T_ORBIT);
    tl.to(sig.iris.value, { r: PINK_C.r, g: PINK_C.g, b: PINK_C.b, duration: 0.3 }, T_ORBIT);
    tl.fromTo(orb, { t: 1e-4 }, { t: T_SNAP + 0.3 - T_ORBIT, duration: T_SNAP + 0.3 - T_ORBIT, ease: 'none', immediateRender: false }, T_ORBIT);
    tl.fromTo(orb, { speed: 0.4 }, { speed: 1.3, duration: 0.3, ease: 'power1.out', immediateRender: false }, T_ORBIT);
    tl.call(() => fx.shock(SIG, { strength: 0.014, duration: 0.6, radius: 0.8 }), [], 0.9);
    tl.call(() => fx.shock(SIG, { strength: 0.014, duration: 0.6, radius: 0.8 }), [], 1.22);

    /* ── the eye: blink, dart P1 / P2, slit, double blink ─────────────────── */
    const blink = (t: number, shut = 0.045, open = 0.07): void => {
      tl.to(sig.lid, { value: 0, duration: shut, ease: 'power2.in' }, t);
      tl.to(sig.lid, { value: 1, duration: open, ease: 'back.out(2.5)' }, t + shut + 0.02);
      tl.call(() => fx.sfx('ui_hover', { volume: 0.7, rate: 0.55 }), [], t + shut);
      tl.fromTo(wheel.pulse, { value: 2.2 }, { value: 1, duration: 0.25, immediateRender: false }, t + shut);
    };
    blink(T_BLINK1);
    const zap = (t: number, side: number): void => {
      tl.call(() => {
        const a = side < 0 ? Math.PI + rand(-0.35, 0.35) : side > 0 ? rand(-0.35, 0.35) : Math.PI / 2 + rand(-0.3, 0.3);
        const to: [number, number, number] = [base.x + Math.cos(a) * 1.85, WHEEL_Y + 0.02, base.z + Math.sin(a) * 1.85];
        tmp.copy(SIG).setZ(SIG.z + FRONT_Z + 0.04);
        fx.bolt(tmp, to, { color: PINK, duration: 0.2, intensity: 3, branches: 2, jitter: 0.22 });
        fx.light(to, { color: PINK, intensity: 10, duration: 0.25, distance: 4 });
        fx.burst({
          count: 14,
          at: to,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1, 3] },
          life: [0.2, 0.4],
          size: [0.02, 0.04],
          color: [PINK, HOT],
          gravity: 4,
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          intensity: 2.6,
        });
        fx.sfx('vfx_lightning', { volume: 0.32, rate: 1.4 });
      }, [], t);
    };
    tl.to(sig.look.value, { x: -0.32, y: -0.04, duration: 0.06, ease: 'power3.out' }, T_LOOK_L);
    zap(T_LOOK_L + 0.03, -1);
    tl.call(() => rig.dutch(-0.06, 0.25), [], T_LOOK_L);
    tl.to(sig.look.value, { x: 0.32, y: -0.04, duration: 0.07, ease: 'power3.out' }, T_LOOK_R);
    zap(T_LOOK_R + 0.03, 1);
    tl.call(() => rig.dutch(0.08, 0.25), [], T_LOOK_R);
    tl.to(sig.look.value, { x: 0, y: 0, duration: 0.07, ease: 'power3.out' }, T_LOOK_C);
    tl.to(sig.slit, { value: 0.5, duration: 0.12, ease: 'power2.out' }, T_LOOK_C);
    zap(T_LOOK_C + 0.04, 0);
    blink(T_BLINK2, 0.03, 0.04);
    blink(T_BLINK2 + 0.1, 0.03, 0.05);

    /* ══ BEAT 5 · crescendo (1.50) ══════════════════════════════════════════ */
    tl.call(() => {
      void fx.cameraTo(CRESC, { duration: 0.3, ease: 'power2.in' });
      rig.dutch(-0.05, 0.3);
      fx.key({ color: YELLOW, intensity: 1.9, angle: 0.22, duration: 0.15 });
      fx.edgeGlow(YELLOW, 0.36, 0.2);
      fx.pedestalGlow(YELLOW, 5, 0.2);
      fx.sfx('mythic_charge', { volume: 0.6, rate: 1.2 });
      fx.light(tmp.copy(SIG).setZ(SIG.z + 0.7), { color: YELLOW, intensity: 22, attack: 0.25, duration: 0.3, distance: 8 });
    }, [], T_CRESC);
    for (const [t, amb] of CRESC_FLICK) tl.call(() => fx.ambience(amb, 0.015), [], t);
    tl.to(sig.root.scale, { x: 1.2, y: 1.2, z: 1.2, duration: 0.24, ease: 'power2.out' }, T_CRESC);
    tl.to(sig.root.position, { y: SIG.y + 0.08, duration: 0.24, ease: 'power2.out' }, T_CRESC);
    tl.to(sig.rays, { value: 2.5, duration: 0.24 }, T_CRESC);
    tl.to(sig.glow, { value: 0.9, duration: 0.24 }, T_CRESC);
    tl.to(sig.charge, { value: 1.4, duration: 0.24 }, T_CRESC);
    tl.to(sig.slit, { value: 0.32, duration: 0.2 }, T_CRESC);
    tl.to(orb, { speed: 3.2, duration: 0.24, ease: 'power2.in' }, T_CRESC);
    tl.to(weird, { v: 1.7, duration: 0.24, ease: 'power2.in' }, T_CRESC);

    /* wind-up: everything holds its breath, the sigil leans back and squints (1.74) */
    tl.set(orb, { speed: 0.12 }, T_WIND);
    tl.to(sig.root.rotation, { x: -0.26, duration: 0.07, ease: 'power2.out' }, T_WIND);
    tl.to(sig.root.scale, { x: 1.28, y: 1.28, z: 1.28, duration: 0.07, ease: 'power2.out' }, T_WIND);
    tl.to(sig.lid, { value: 0.38, duration: 0.05, ease: 'power2.out' }, T_WIND);
    tl.call(() => {
      fx.ambience(0.0, 0.04);
      fx.post('saturation', 0.6, 0.06);
      fx.sfx('card_whoosh', { volume: 0.3, rate: 0.7 });
    }, [], T_WIND);

    /* ══ BEAT 6 · SNAP (1.82) ════════════════════════════════════════════════ */
    tl.set(weird, { v: 0 }, T_SNAP);
    tl.call(() => fx.sfx('mythic_snap', { volume: 1 }), [], T_SNAP - 0.015);
    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      fx.sfx('vfx_impact', { volume: 0.4, rate: 1.35 });
      fx.hitStop(0.07, 0.05);
      // one frame of negative, then a yellow flash (real time, not slowed by the hit-stop)
      fx.post('invert', 1, 0.001, 'none');
      fx.post('saturation', 0, 0.001, 'none');
      const rt = fx.timeline();
      rt.call(() => {
        fx.post('invert', 0, 0.001, 'none');
        fx.post('saturation', 1.15, 0.25);
        fx.flash(GOLD_HOT, 0.6, 0.2);
      }, [], 0.045);
      fx.edgeGlow(YELLOW, 0, 0.2);
      rig.dutch(0, 0.25);
      fx.shake(0.65);
      fx.fov(7);
      fx.shock(SIG, { strength: 0.045, duration: 0.55, radius: 1.1 });
      void fx.cameraTo(FINAL, { duration: 0.5, ease: 'expo.out' });
      fx.ambience(0.0, 0.01);
      fx.key({ intensity: 0.15, duration: 0.02 });
      fx.pedestalKick(30, 1.6);
      fx.shockwave(SIG, { color: YELLOW, radius: 3.2, duration: 0.42, facing: 'camera', intensity: 3.2, thickness: 0.05 });
      fx.shockwave(SIG, { color: PINK, radius: 4.6, duration: 0.55, facing: 'camera', intensity: 1.8, thickness: 0.03, delay: 0.05 });
      fx.shockwave(base, { color: YELLOW, radius: 3.4, duration: 0.5, facing: 'y', intensity: 2.2, thickness: 0.04 });
      fx.light(SIG, { color: GOLD_HOT, intensity: 45, duration: 0.5, distance: 10 });
      fx.burst({
        count: 46,
        at: SIG,
        spread: 0.06,
        velocity: { dir: [0, 0, 1], cone: Math.PI, speed: [3, 8] },
        life: [0.25, 0.55],
        size: [0.03, 0.065],
        color: [YELLOW, GOLD_HOT, HOT],
        drag: 2.4,
        gravity: 2,
        shape: 'shard',
        spin: [-8, 8],
        intensity: [2.4, 3.4],
      });
      fx.burst({
        count: 30,
        at: SIG,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 4.5] },
        life: [0.3, 0.6],
        size: [0.035, 0.07],
        color: [PINK, MAGENTA],
        drag: 2.2,
        shape: 'square',
        spin: [-6, 6],
        intensity: [1.8, 2.6],
      });
      // the table snaps back: everything clatters into its slot
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - base.x, p.z - base.z);
        fx.jolt(s.group, { height: 0.1, tilt: 0.12, duration: 0.38, delay: d * 0.025 });
      }
      fx.sfx('card_place', { volume: 0.35, rate: 1.1, delay: 0.12 });
    }, [], T_SNAP);
    // chroma kick lives on the timeline only (an fx.post here would kill the fade-out below)
    tl.set(post.chroma, { value: 0.02 }, T_SNAP);
    tl.to(post.chroma, { value: 0, duration: 0.3, ease: 'power2.out' }, T_SNAP + 0.02);
    // the sigil flips edge-on and collapses into a point
    tl.to(sig.root.rotation, { y: Math.PI / 2, x: 0.1, duration: 0.05, ease: 'power2.in' }, T_SNAP - 0.04);
    tl.to(sig.root.scale, { x: 1e-4, y: 1e-4, z: 1e-4, duration: 0.07, ease: 'power3.in' }, T_SNAP);
    tl.set(sig.rays, { value: 0 }, T_SNAP);
    tl.set(sig.charge, { value: 0 }, T_SNAP);
    // the orbit and the wheel are sucked into the vanishing point
    tl.set(orb, { speed: 7 }, T_SNAP);
    tl.fromTo(orb, { gather: 0 }, { gather: 1, duration: 0.14, ease: 'power2.in', immediateRender: false }, T_SNAP);
    tl.to(wheel.mesh.scale, { x: 0.02, y: 0.02, duration: 0.16, ease: 'power3.in' }, T_SNAP);
    tl.to(wheel.mesh.rotation, { z: Math.PI * 2.3 + 1.4, duration: 0.16, ease: 'power2.out' }, T_SNAP);
    tl.to(wheel.inten, { value: 0, duration: 0.16, ease: 'power2.in' }, T_SNAP);

    /* ══ BEAT 7 · the slab, under a yellow/black hazard strobe (1.85) ═══════ */
    reveal(ctx, tl, T_REVEAL);
    enterFrom(ctx, tl, T_REVEAL, { offset: [0, 0.22, 0.1], rot: [0, -Math.PI * 2, 0], scale: 0.35, duration: 0.38, ease: 'expo.out' });
    for (const [t, on, flash] of STROBE) {
      tl.set(slab.group, { visible: on }, t);
      tl.call(() => {
        if (on) {
          fx.flash(YELLOW, flash, 0.06);
          fx.ambience(0.45, 0.01);
          fx.key({ color: YELLOW, intensity: 1.5, duration: 0.01 });
          slab.pulse(3.6, 0.2);
        } else {
          fx.ambience(0.0, 0.01);
          fx.key({ intensity: 0.05, duration: 0.01 });
        }
      }, [], t);
    }
    tl.call(() => fx.sfx('vfx_glitch', { volume: 0.4, rate: 1.6 }), [], T_REVEAL + 0.01);
    // the room returns, warm and gold
    tl.call(() => {
      fx.ambience(0.34, 0.35);
      fx.key({ color: mixHex(YELLOW, '#FFE9CF', 0.6), intensity: 1.1, angle: 0.3, duration: 0.3 });
      fx.post('vignette', 0.95, 0.4);
      fx.post('saturation', 1.05, 0.4);
      fx.pedestalGlow(YELLOW, 2.6, 0.3);
      fx.edgeGlow(YELLOW, 0.16, 0.15);
      slab.sweep(0.6, 1.8);
      tmp.copy(rest.position);
      fx.burst({
        count: 18,
        at: tmp,
        spread: [0.6, 0.85, 0.1],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.2, 0.7] },
        life: [0.5, 0.9],
        size: [0.03, 0.055],
        color: [YELLOW, GOLD_HOT],
        gravity: -0.2,
        drag: 1.2,
        shape: 'shard',
        spin: [-3, 3],
        intensity: [1.2, 2],
      });
    }, [], T_ROOM);
    tl.call(() => fx.edgeGlow(YELLOW, 0, 0.3), [], T_ROOM + 0.18);

    /* ══ BEAT 8 · the straggler (2.04 → 2.20) ═══════════════════════════════ */
    tl.fromTo(straggler.position, { x: SIG.x, y: SIG.y, z: SIG.z }, { x: peekAt.x, y: peekAt.y, z: peekAt.z, duration: 0.2, ease: 'back.out(2)', immediateRender: false }, T_SNAP + 0.03);
    tl.fromTo(straggler.scale, { x: 1e-4, y: 1e-4, z: 1e-4 }, { x: 0.1, y: 0.1, z: 0.1, duration: 0.12, ease: 'back.out(2.5)', immediateRender: false }, T_SNAP + 0.03);
    tl.fromTo(straggler.rotation, { y: 0, z: 0 }, { y: Math.PI * 3, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_SNAP + 0.03);
    tl.to(straggler.rotation, { z: 0.45, duration: 0.05, ease: 'power2.out' }, T_PEEK);
    tl.to(straggler.rotation, { z: -0.45, duration: 0.06, ease: 'power2.inOut' }, T_PEEK + 0.07);
    tl.to(straggler.rotation, { z: 0, duration: 0.04, ease: 'power2.in' }, T_PEEK + 0.13);
    tl.to(straggler.scale, { x: 0.13, y: 0.07, z: 0.13, duration: 0.03, ease: 'power2.out' }, T_POP - 0.03);
    tl.to(straggler.scale, { x: 1e-4, y: 1e-4, z: 1e-4, duration: 0.05, ease: 'power2.in' }, T_POP);
    tl.call(() => {
      fx.burst({ count: 1, at: peekAt, life: 0.3, size: 0.26, endScale: 0.3, color: GOLD_HOT, shape: 'star', intensity: 2.4, spin: 4 });
      fx.burst({
        count: 10,
        at: peekAt,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.6] },
        life: [0.2, 0.4],
        size: [0.015, 0.03],
        color: [YELLOW, PINK],
        drag: 2,
        shape: 'star',
        intensity: 2.2,
      });
      fx.sfx('rarity_rare', { volume: 0.35, rate: 1.8 });
    }, [], T_POP);

    settle(ctx, tl, T_SETTLE, 0.18);
    tl.to({}, { duration: Math.max(0.001, END - (T_SETTLE + 0.18)) }, '>');
  },
};

export default weirdmageddon;
