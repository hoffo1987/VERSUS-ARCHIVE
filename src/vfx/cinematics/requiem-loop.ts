import * as THREE from 'three/webgpu';
import {
  uniform,
  uv,
  length,
  smoothstep,
  abs,
  step,
  texture,
  color,
  float,
  vec2,
  vec3,
  vec4,
  fract,
  cos,
  sin,
  atan,
  mix,
  max,
  dot,
  instancedBufferAttribute,
  modelViewMatrix,
  positionLocal,
  normalLocal,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB } from '../../engine/layout';
import { reveal, settle, squash, rattle } from '../choreo';

/**
 * ECO DEL REQUIEM — Giorno Giovanna (JoJo, Gold Experience Requiem). "Return to zero."
 * ~2.56 s (+0.45 s director prelude).
 *
 * 0.00  Golden dawn. Warm gold floods the vault; a field of time-reversed gold dust (pre-warmed, so
 *       it is there from the first frame) fades in far out and spirals INWARD counter-clockwise,
 *       brightening and stretching as it accelerates — a dissipating spark played backwards.
 * 0.16  The gag: the slab simply drops in like any other card… sparks converge onto it (an impact
 *       played in reverse) and 0.38 — a hair above the pedestal — "TIK": a crisp freeze-frame
 *       (hit-stop, colour drained, no wash), the dust hangs mid-air and a golden clock dial with
 *       counter-clockwise numerals slams in behind it.
 * 0.47  RETURN TO ZERO. The arrival is rewound: the slab zips back up the way it came (VHS jitter,
 *       chromatic smear, upward speed lines) while it turns to gold, the dust streams back OUT and
 *       the clock hands start rewinding.
 * 0.66  It splits into THREE golden echoes (left, right, above), each trailed by a lagging
 *       ladybug-pink afterimage. The camera drifts to give them depth.
 * 1.00  The loop: each echo re-lives the failed arrival — a real drop, a squashed tilted stop, a
 *       rewind — one after another (temporal echo, 0.1 s apart). Every stop is a clock tick (panned
 *       to its echo): a ring snaps shut on it, the dust holds its breath, the dial rings jump
 *       counter-clockwise and a GOLDEN LADYBUG hatches from the pink glint — Gold Experience's
 *       emblem, given life. Time still runs backwards, so it flies TAIL-FIRST, wings buzzing, to
 *       circle the spot where the slab will land. Gold Experience's charge-up builds.
 * 1.42  The rings contract and spin ever faster while the echoes converge into the rest pose one
 *       by one (1.62, 1.80): each merge a LOCAL golden bloom (no full-frame flash), a bell and two
 *       more ladybugs; the swarm's orbit tightens and whirls with the dial (bells climb a triad).
 * 1.68  THE ARROW. The Stand Arrow (gilded spade head, beetle ornament) streaks in from the upper
 *       left, decelerates as if time thickened and hangs trembling a hand from the core — one last
 *       tick.
 * 1.98  Final merge — "TAK". The Arrow pierces the golden silhouette as the last echo merges and the
 *       clock collapses with its hands at zero: REQUIEM. The arrow sinks into the slab, the
 *       ladybugs turn round (time flows forward again) and scatter, the REAL slab is finally allowed
 *       to arrive: golden flash, rings, petals of Gold Experience's life; the table feels the wave.
 * 2.12  One ladybug lands on the slab's top-right corner and becomes Giorno's brooch: a pink glint.
 * 2.32  Settle, the slab clean and readable under a warm gold key light.
 */

type FU = THREE.UniformNode<'float', number>;
type Ghost = ReturnType<FxScope['ghost']>;

const GOLD = '#F2C14E';
const GOLD_HOT = '#FFE6A3';
const GOLD_DEEP = '#C98A1E';
const PINK = '#D94C8A';
const PINK_SOFT = '#F39AC0';
const CREAM = '#FFF4DE';
const TAU = Math.PI * 2;

/* beats (timeline seconds; the director adds its 0.45 s prelude before 0) */
const T_DROP = 0.16;
const T_FREEZE = 0.38;
const T_REWIND = 0.47;
const T_SPLIT = 0.66;
const T_LOOP = 1.0;
const LOOP_STAGGER = 0.1;
const LOOP_DROP = 0.18;
/** How far (× echo scale) each echo falls when it re-lives the arrival. */
const LOOP_DIP = 0.52;
const LOOP_HOLD = 0.06;
const LOOP_UP = 0.13;
const T_CONTRACT = 1.42;
const T_MERGE = [1.62, 1.8, 1.98] as const;
const T_FINAL = 1.98;
const T_SETTLE = 2.32;
const FLY = 0.16;
const ANTICIPATE = 0.08;
/* the Requiem Arrow: launch, hang (time thickens), pierce at T_FINAL */
const T_ARROW = 1.68;
const T_HANG = 1.86;
const T_PIERCE = 1.95;
const T_BROOCH = 2.12;
/** Flight direction of the Arrow: from the upper left, slightly towards the lens, into the slab. */
const ARROW_IN = new THREE.Vector3(0.82, -0.36, -0.44).normalize();

/* golden ladybugs: shell units → world (the shell is 2 long), orbit half-axes around the core */
const BUG = 0.072;
const ORB_X = 0.95;
const ORB_Y = 1.15;
/** Hatch angles of the merge-born bugs, relative to the first bug (fills the gaps of the swarm). */
const MERGE_BUGS = [
  [1.45, 5.2],
  [3.55, 0.7],
] as const;
/** Seven-spot elytra: x, y, radius (shell-local, head towards +y). */
const SPOTS = [
  [0, 0.43, 0.11],
  [-0.4, 0.16, 0.15],
  [0.4, 0.16, 0.15],
  [-0.34, -0.38, 0.14],
  [0.34, -0.38, 0.14],
  [-0.15, -0.78, 0.1],
  [0.15, -0.78, 0.1],
] as const;
const SHELL_KEY = new THREE.Vector3(-0.35, 0.42, 0.84).normalize();

/* camera: the final framings look down on the slab by ~15°, so its tilted glass mirrors the dark
   table instead of the bright room and the portrait stays readable. */
const OPEN: CameraPose = { position: [0, 2.35, 5.3], target: [0, 1.75, -0.55], fov: 44 };
const DRIFT: CameraPose = { position: [0.62, 2.2, 4.9], target: [0.02, 1.92, -0.55], fov: 43 };
const PUSH: CameraPose = { position: [0.1, 2.5, 4.05], target: [0, 1.72, -0.55], fov: 40 };
const FINAL: CameraPose = { position: [0, 2.75, 4.35], target: [0, 1.4, -0.55], fov: 40 };

/* the clock dial behind the pedestal */
const DIAL_R = 1.8;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/** Echo anchors relative to the rest pose; `ant` = anticipation offset before the rush to the core
    (the top echo pulls BACK, not up, so it never rises under the HUD title). `tilt` = z-roll at the
    bottom of its loop. */
const ECHOES = [
  { off: [-1.95, 0.05, 0.3], rot: [0.02, 0.46, 0.1], scale: 0.92, pan: -0.6, ant: [-0.15, 0.03, 0], tilt: 0.09 },
  { off: [1.95, 0.05, 0.3], rot: [0.02, -0.42, -0.1], scale: 0.92, pan: 0.6, ant: [0.15, 0.03, 0], tilt: -0.09 },
  { off: [0, 0.7, -0.6], rot: [0.24, 0, 0], scale: 0.66, pan: 0, ant: [0, 0.02, -0.3], tilt: 0.06 },
] as const;

/* ── procedural clock dial: gold strokes in the red channel, ladybug pink in the green one ──
   Rastered once per session (module cache); each play only wraps it in a tracked CanvasTexture. */
let dialCache: HTMLCanvasElement | null = null;

function dialCanvas(): HTMLCanvasElement {
  if (dialCache) return dialCache;
  dialCache = drawDial();
  return dialCache;
}

function drawDial(): HTMLCanvasElement {
  const S = 1024;
  const R = S / 2;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.translate(R, R);
  g.globalCompositeOperation = 'lighter';
  const G = '#FF0000';
  const P = '#00FF00';
  const circle = (r: number, w: number, col: string, dash: number[] = []): void => {
    g.beginPath();
    g.setLineDash(dash);
    g.lineWidth = w;
    g.strokeStyle = col;
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
    g.setLineDash([]);
  };
  const radial = (a: number, r0: number, r1: number, w: number, col: string): void => {
    const s = Math.sin(a);
    const c = -Math.cos(a);
    g.beginPath();
    g.lineWidth = w;
    g.strokeStyle = col;
    g.lineCap = 'round';
    g.moveTo(s * r0, c * r0);
    g.lineTo(s * r1, c * r1);
    g.stroke();
  };
  // bezel (outer ring mesh: r 0.83 → 1)
  circle(R * 0.972, 6, G);
  circle(R * 0.944, 2, G);
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    radial((i / 60) * TAU, R * (major ? 0.855 : 0.895), R * 0.928, major ? 8 : 2.5, G);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + TAU / 24;
    g.beginPath();
    g.fillStyle = P;
    g.arc(Math.sin(a) * R * 0.912, -Math.cos(a) * R * 0.912, 4.5, 0, TAU);
    g.fill();
  }
  // numerals (middle ring mesh: r 0.705 → 0.83) — numbered COUNTER-clockwise: time runs backwards
  g.fillStyle = G;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 ${Math.round(R * 0.088)}px Georgia, "Times New Roman", serif`;
  for (let k = 1; k <= 12; k++) {
    g.save();
    g.rotate(-(k / 12) * TAU);
    g.translate(0, -R * 0.768);
    g.fillText(ROMAN[k - 1]!, 0, 0);
    g.restore();
  }
  // inner ring mesh (r < 0.705): pink dashed ring, Gold Experience ladybugs, pearl dots
  circle(R * 0.69, 2.5, G);
  circle(R * 0.655, 5, P, [R * 0.05, R * 0.034]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + TAU / 8;
    g.save();
    g.rotate(a);
    g.translate(0, -R * 0.598);
    const r = R * 0.034;
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = P;
    g.beginPath();
    g.ellipse(0, 0, r, r * 1.15, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(0, -r * 1.2, r * 0.5, 0, TAU);
    g.fill();
    // carve the wing split and the spots
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    g.fillRect(-1.2, -r * 0.9, 2.4, r * 2.2);
    for (const [sx, sy] of [
      [-0.45, -0.35],
      [0.45, -0.35],
      [-0.5, 0.35],
      [0.5, 0.35],
    ] as const) {
      g.beginPath();
      g.arc(sx * r, sy * r, r * 0.2, 0, TAU);
      g.fill();
    }
    g.restore();
  }
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 24; i++) {
    if (i % 6 === 3) continue;
    const a = (i / 24) * TAU;
    g.beginPath();
    g.fillStyle = G;
    g.arc(Math.sin(a) * R * 0.535, -Math.cos(a) * R * 0.535, 3.2, 0, TAU);
    g.fill();
  }
  circle(R * 0.5, 1.5, G);
  for (let i = 0; i < 12; i++) radial((i / 12) * TAU, R * 0.41, R * 0.465, 3, G);
  return cv;
}

function dialMaterial(fx: FxScope, tex: THREE.Texture, r0: number, r1: number, op: FU, inten: FU): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const tx = texture(tex, uv());
  const r = length(uv().sub(0.5)).mul(2.0);
  const band = smoothstep(r0 - 0.008, r0 + 0.004, r).mul(smoothstep(r1 + 0.008, r1 - 0.004, r));
  m.colorNode = color(GOLD).mul(tx.r).add(color(PINK).mul(tx.g).mul(1.4)).mul(inten);
  m.opacityNode = band.mul(op);
  return fx.track(m);
}

/** Tapered clock hand, pivot at the origin, pointing +Y. */
function handGeometry(len: number, w: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -len * 0.14);
  s.lineTo(w * 0.5, 0);
  s.lineTo(w * 0.2, len * 0.84);
  s.lineTo(0, len);
  s.lineTo(-w * 0.2, len * 0.84);
  s.lineTo(-w * 0.5, 0);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

/**
 * A shockwave played backwards: a ring that starts wide and faint and contracts to its centre,
 * getting brighter. Built up front (invisible, additive) so its pipeline compiles in the prelude.
 */
interface Implode {
  mesh: THREE.Mesh;
  rad: FU;
  env: FU;
}

function makeImplode(fx: FxScope, col: string, intensity: number, thickness: number): Implode {
  const rad = uniform(1) as FU;
  const env = uniform(0) as FU;
  const m = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const r = length(uv().sub(0.5)).mul(2.0);
  const band = smoothstep(thickness, 0.0, abs(r.sub(rad)));
  const wake = smoothstep(rad.add(0.4), rad, r).mul(step(rad, r)).mul(0.2);
  m.colorNode = color(col).mul(intensity);
  m.opacityNode = band.add(wake).mul(env).mul(step(r, 1.0));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  mesh.position.set(0, -20, 0);
  fx.add(mesh);
  return { mesh, rad, env };
}

function fireImplode(
  fx: FxScope,
  im: Implode,
  at: THREE.Vector3,
  o: { radius: number; duration: number; facing: 'camera' | 'y' },
): void {
  im.mesh.position.copy(at);
  im.mesh.scale.setScalar(o.radius);
  if (o.facing === 'y') im.mesh.rotation.set(-Math.PI / 2, 0, 0);
  else im.mesh.quaternion.copy(fx.camera.quaternion);
  const t = fx.timeline();
  t.fromTo(im.rad, { value: 1 }, { value: 0.03, duration: o.duration, ease: 'power2.in' }, 0);
  t.fromTo(im.env, { value: 0 }, { value: 1, duration: o.duration * 0.85, ease: 'power1.in' }, 0);
  t.to(im.env, { value: 0, duration: 0.07, ease: 'power1.out' }, o.duration - 0.02);
}

/**
 * TIME-REVERSED DUST — one sprite batch, fully analytic. Each mote lives on a loop driven by its
 * own clock `u = fract(phase + time / period)` and plays a dissipating spark BACKWARDS: it fades in
 * far out (beyond the frame), drifts slowly, then accelerates inward along a counter-clockwise
 * spiral, getting brighter and longer, and vanishes into the slab's face. `time` is advanced by the
 * cinematic at a controllable rate, so the dust can freeze (TIK) and rewind outward with the slab.
 * Pre-warmed: random phases mean the field is already full on the first frame.
 */
interface Tempus {
  sprite: THREE.Sprite;
  time: FU;
  amount: FU;
}

function makeTempus(fx: FxScope, centre: THREE.Vector3): Tempus {
  const N = 250;
  const RINGS = 20;
  const A = new Float32Array(N * 4); // start offset xyz (from centre), phase
  const B = new Float32Array(N * 4); // rgb, size
  const C = new Float32Array(N * 4); // end offset x/y on the slab face, period, kind (1 = bokeh ring)
  const col = new THREE.Color();
  const palette = [GOLD, GOLD_HOT, GOLD, GOLD_HOT, CREAM, PINK_SOFT];
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    const ring = i < RINGS;
    // start on a wide camera-facing shell, kept above the table top and below the HUD title band
    let x = 0;
    let y = 0;
    for (let k = 0; k < 24; k++) {
      const th = Math.random() * TAU;
      const r = ring ? 1.5 + Math.random() * 1.5 : 1.9 + Math.random() * 1.8;
      x = Math.cos(th) * r * 1.35;
      y = Math.sin(th) * r * 0.8;
      if (centre.y + y > 0.45 && centre.y + y < 3.25) break;
    }
    A[o] = x;
    A[o + 1] = y;
    A[o + 2] = (Math.random() - 0.4) * (ring ? 1.6 : 1.2);
    A[o + 3] = Math.random();
    const pick = Math.random();
    col.set(ring ? (pick < 0.3 ? PINK : pick < 0.55 ? GOLD_DEEP : GOLD) : palette[(Math.random() * palette.length) | 0]!);
    B[o] = col.r;
    B[o + 1] = col.g;
    B[o + 2] = col.b;
    B[o + 3] = ring ? 0.13 + Math.random() * 0.12 : 0.028 + Math.random() * 0.03;
    C[o] = (Math.random() - 0.5) * 0.85;
    C[o + 1] = (Math.random() - 0.5) * 1.3;
    C[o + 2] = ring ? 1.7 + Math.random() * 0.6 : 1.05 + Math.random() * 0.55;
    C[o + 3] = ring ? 1 : 0;
  }
  const mk = (arr: Float32Array) => instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(arr, 4), 'vec4');
  const a = mk(A);
  const b = mk(B);
  const c = mk(C);
  const time = uniform(0) as FU;
  const amount = uniform(0) as FU;
  const SW = 0.85; // counter-clockwise twist (radians) over the whole inward path

  const u = fract(a.w.add(time.div(c.z)));
  const u18 = u.pow(1.8);
  const f = float(1).sub(u18); // fraction of the path still to travel: slow far out, fast near the end
  const th = u18.mul(SW);
  const ct = cos(th);
  const st = sin(th);
  const J = vec3(c.x, c.y, float(0.06));
  const D = a.xyz.sub(J);
  const rd = vec3(D.x.mul(ct).sub(D.y.mul(st)), D.x.mul(st).add(D.y.mul(ct)), D.z);
  const pos = J.add(rd.mul(f));
  // direction of motion (d pos / du, positive factor dropped)
  const vel = rd.negate().add(vec3(rd.y.negate(), rd.x, float(0)).mul(f.mul(SW)));
  const vView = modelViewMatrix.mul(vec4(vel, float(0))).xy;
  const isRing = c.w;
  const pace = u.pow(0.8);
  const stretch = mix(float(1).add(pace.mul(2.6)), float(1), isRing);
  const size = b.w.mul(mix(float(0.7).add(u.mul(0.6)), float(1.3).sub(u.mul(0.5)), isRing));

  const mat = fx.track(
    new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  mat.positionNode = pos;
  mat.rotationNode = atan(vView.y, vView.x);
  mat.scaleNode = vec2(size.mul(stretch), size);
  const q = uv().sub(0.5);
  const dl = length(q);
  const dotM = smoothstep(0.5, 0.0, dl).pow(1.5).add(smoothstep(0.14, 0.0, dl).mul(0.6));
  const ringM = smoothstep(0.06, 0.0, abs(dl.sub(0.38))).mul(smoothstep(0.5, 0.44, dl)).add(smoothstep(0.42, 0.0, dl).mul(0.14));
  const mask = mix(dotM, ringM, isRing);
  // reversed dissipation: faint far out, brighter as it converges, swallowed at the very end
  const fade = smoothstep(0.0, 0.28, u).mul(float(1).sub(smoothstep(0.74, 0.94, u)));
  const bright = u.pow(1.5).mul(1.1).add(0.4);
  mat.colorNode = b.xyz.mul(bright).mul(mix(float(2.6), float(0.6), isRing));
  mat.opacityNode = mask.mul(fade).mul(amount);

  const sprite = new THREE.Sprite(mat);
  // Sprites share one global quad: use a private copy so fx.add/remove can dispose it safely.
  sprite.geometry = fx.track(sprite.geometry.clone());
  sprite.count = N;
  sprite.frustumCulled = false;
  sprite.renderOrder = 23;
  sprite.position.copy(centre);
  fx.add(sprite);
  return { sprite, time, amount };
}

/* ── golden ladybugs (Gold Experience's emblem) and the Stand Arrow ── */
type CU = THREE.UniformNode<'color', THREE.Color>;

/** Unit ladybug shell: a dome 1.6 wide, 2 long (head towards +y), 0.66 high (towards +z). */
function shellGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 20, 10, 0, TAU, 0, Math.PI / 2);
  g.rotateX(Math.PI / 2);
  g.scale(0.8, 1, 0.66);
  return g;
}

/** Unlit golden elytra with seven dark spots and the seam, a black pronotum with cream patches, a lacquer glint. */
function shellMaterial(fx: FxScope, gold: CU, dark: CU, cream: CU, inten: FU): THREE.MeshBasicNodeMaterial {
  const m = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const p = positionLocal;
  const n = normalLocal;
  const pron = smoothstep(0.5, 0.54, p.y.add(p.x.mul(p.x).mul(0.4)));
  let ink: THREE.Node<'float'> = smoothstep(0.045, 0.022, abs(p.x)).mul(float(1).sub(pron));
  for (const [sx, sy, sr] of SPOTS) ink = max(ink, smoothstep(sr, sr - 0.035, length(p.xy.sub(vec2(sx, sy)))));
  const patch = smoothstep(0.15, 0.11, length(vec2(abs(p.x).sub(0.38), p.y.sub(0.72)))).mul(pron);
  const shade = n.z.max(0).mul(0.62).add(0.38);
  const spec = smoothstep(0.88, 0.98, dot(n, vec3(SHELL_KEY.x, SHELL_KEY.y, SHELL_KEY.z)));
  const base = mix(gold.mul(inten), dark, max(ink, pron));
  m.colorNode = mix(base, cream, patch).mul(shade).add(cream.mul(spec.mul(0.9)));
  return m;
}

/** Membranous hind wing, pivot at the origin, swept back towards −y. */
function wingGeometry(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.absellipse(0.64, 0, 0.64, 0.22, 0, TAU, false, 0);
  const g = new THREE.ShapeGeometry(s, 10);
  g.rotateZ(-0.6);
  return g;
}

/** The Stand Arrow, tip at the origin pointing +y: gilded spade head with barbs, collar, shaft, fletching. */
function arrowGeometries(): THREE.BufferGeometry[] {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.075, -0.07, 0.088, -0.165);
  s.lineTo(0.135, -0.275);
  s.lineTo(0.055, -0.225);
  s.lineTo(0.024, -0.3);
  s.lineTo(-0.024, -0.3);
  s.lineTo(-0.055, -0.225);
  s.lineTo(-0.135, -0.275);
  s.lineTo(-0.088, -0.165);
  s.quadraticCurveTo(-0.075, -0.07, 0, 0);
  const head = new THREE.ExtrudeGeometry(s, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.007,
    bevelSegments: 2,
    curveSegments: 8,
  });
  head.translate(0, 0, -0.012);
  const shaft = new THREE.CylinderGeometry(0.012, 0.014, 1.0, 8);
  shaft.translate(0, -0.8, 0);
  const collar = new THREE.TorusGeometry(0.028, 0.009, 6, 16);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, -0.305, 0);
  const v = new THREE.Shape();
  v.moveTo(0, -1.08);
  v.lineTo(0.075, -1.2);
  v.lineTo(0.075, -1.32);
  v.lineTo(0, -1.24);
  v.lineTo(-0.075, -1.32);
  v.lineTo(-0.075, -1.2);
  v.closePath();
  const vaneA = new THREE.ShapeGeometry(v);
  const vaneB = vaneA.clone().rotateY(Math.PI / 2);
  return [head, shaft, collar, vaneA, vaneB];
}

interface Bug {
  root: THREE.Group;
  wingR: THREE.Mesh;
  wingL: THREE.Mesh;
  born: boolean;
  age: number;
  /** Orbit angle (counter-clockwise, like the dial) and normalised radius, easing to `radT`. */
  theta: number;
  rad: number;
  radT: number;
  z: number;
  heading: number;
  px: number;
  py: number;
  ph: number;
  /** The one that lands on the frame and becomes the brooch glint. */
  lander: boolean;
}

interface Echo {
  gold: Ghost;
  pink: Ghost;
  anchor: THREE.Vector3;
  rot: THREE.Euler;
  scale: number;
  pan: number;
  ant: THREE.Vector3;
  tilt: number;
  /** True while it rushes into the core: the pink afterimage then rides along instead of lagging. */
  flying: boolean;
  /** Centre of the echo at the bottom of its loop (for the converging sparks). */
  low: THREE.Vector3;
  alive: boolean;
}

const requiemLoop: CinematicDef = {
  id: 'requiem-loop',
  title: 'ECO DEL REQUIEM',
  subtitle: 'Giorno Giovanna — non arriverai mai alla verità',
  owner: 'giorno-giovanna',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const R = rest.position;
    const RR = rest.rotation;
    const restQ = new THREE.Quaternion().setFromEuler(RR);
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(restQ);
    const corePos = R.clone().addScaledVector(normal, SLAB.D / 2 + 0.012);
    const glowAt = R.clone().addScaledVector(normal, 1.5).add(new THREE.Vector3(0, 0.55, 0));
    const discTop = ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.015);
    const freezeAt = R.clone().add(new THREE.Vector3(0, 0.26, 0));
    const top = R.clone().add(new THREE.Vector3(0, 0.98, -0.3));
    const topRot = new THREE.Euler(RR.x + 0.22, RR.y - 0.38, RR.z + 0.07);
    const dustCentre = R.clone().add(new THREE.Vector3(0, 0.22, 0.02));

    /* ── built up front, invisible (opacity 0) so every pipeline compiles during the prelude ── */
    const tex = fx.track(new THREE.CanvasTexture(dialCanvas()));
    const dialOp = uniform(0) as FU;
    const dialInt = uniform(1.3) as FU;
    const ringA = new THREE.Mesh(new THREE.PlaneGeometry(DIAL_R * 2, DIAL_R * 2), dialMaterial(fx, tex, 0.83, 1.0, dialOp, dialInt));
    const ringB = new THREE.Mesh(new THREE.PlaneGeometry(DIAL_R * 2, DIAL_R * 2), dialMaterial(fx, tex, 0.705, 0.83, dialOp, dialInt));
    const ringC = new THREE.Mesh(new THREE.PlaneGeometry(DIAL_R * 2, DIAL_R * 2), dialMaterial(fx, tex, -0.02, 0.705, dialOp, dialInt));
    const handMat = fx.glowMaterial({ color: GOLD, intensity: 1.6, opacity: 0 });
    const minute = new THREE.Mesh(handGeometry(DIAL_R * 0.81, 0.085), handMat.material);
    const hour = new THREE.Mesh(handGeometry(DIAL_R * 0.55, 0.13), handMat.material);
    minute.rotation.z = -(TAU * 3 + 2.05);
    hour.rotation.z = -(TAU + 1.3);
    const hands = new THREE.Group();
    hands.add(hour, minute);
    hands.position.z = 0.02;
    const clock = new THREE.Group();
    clock.add(ringC, ringB, ringA, hands);
    for (const m of [ringA, ringB, ringC, minute, hour]) {
      m.renderOrder = 16;
      m.frustumCulled = false;
    }
    clock.position.set(R.x, R.y - 0.04, R.z - 1.05);
    fx.add(clock);
    const clk = { speed: 1, tickA: 0, tickB: 0, tickC: 0, accA: 0, accB: 0, accC: 0 };

    // time-reversed dust: `dust.rate` drives its clock (1 = converge, 0 = frozen, < 0 = rewinding)
    const tempus = makeTempus(fx, dustCentre);
    const dust = { rate: 1 };

    const implodeDisc = makeImplode(fx, GOLD, 2.4, 0.05);
    const implodeCore = [0, 1, 2].map(() => makeImplode(fx, GOLD_HOT, 1.4, 0.035));

    // golden skin that turns the real slab into an echo while it rewinds (re-parented at the drop)
    const skin = fx.ghost(slab, { color: GOLD, opacity: 0, intensity: 2.0, portrait: 0.75 });
    // golden silhouette at the rest pose that brightens with every merge
    const core = fx.ghost(slab, { color: GOLD, opacity: 0, intensity: 1.9, portrait: 0.7 });

    const echoes: Echo[] = ECHOES.map((d) => {
      const anchor = R.clone().add(new THREE.Vector3(d.off[0], d.off[1], d.off[2]));
      return {
        gold: fx.ghost(slab, { color: GOLD, opacity: 0, intensity: 1.85, portrait: 0.85 }),
        pink: fx.ghost(slab, { color: PINK, opacity: 0, intensity: 1.7, portrait: 0.05 }),
        anchor,
        rot: new THREE.Euler(RR.x + d.rot[0], RR.y + d.rot[1], RR.z + d.rot[2]),
        scale: d.scale,
        pan: d.pan,
        ant: new THREE.Vector3(d.ant[0], d.ant[1], d.ant[2]),
        tilt: d.tilt,
        flying: false,
        low: anchor.clone().add(new THREE.Vector3(0, -LOOP_DIP * d.scale, 0)),
        alive: false,
      };
    });
    fx.onDispose(() => {
      slab.dim.value = 0;
    });

    // golden ladybugs: a camera-facing swarm frame centred on the core; unborn bugs sit at scale ~0
    // (still drawn, so their pipelines compile in the prelude)
    const shellGeo = fx.track(shellGeometry());
    const shellMat = shellMaterial(
      fx,
      uniform(new THREE.Color(GOLD)) as CU,
      uniform(new THREE.Color('#23130A')) as CU,
      uniform(new THREE.Color(CREAM)) as CU,
      uniform(1.15) as FU,
    );
    const wingGeo = fx.track(wingGeometry());
    const wingMat = fx.glowMaterial({ color: CREAM, intensity: 1.15, opacity: 0.42 });
    const swarm = new THREE.Group();
    swarm.position.copy(corePos);
    fx.add(swarm);
    const bugs: Bug[] = [];
    for (let i = 0; i < 7; i++) {
      const root = new THREE.Group();
      root.rotation.order = 'ZXY'; // bank/pitch in the bug's own frame, then its heading
      const shell = new THREE.Mesh(shellGeo, shellMat);
      const wingR = new THREE.Mesh(wingGeo, wingMat.material);
      const wingL = new THREE.Mesh(wingGeo, wingMat.material);
      wingR.position.set(0.14, 0.28, 0.34);
      wingL.position.set(-0.14, 0.28, 0.34);
      wingL.scale.x = -1;
      wingR.renderOrder = wingL.renderOrder = 25;
      root.add(wingR, wingL, shell);
      root.traverse((o) => void (o.frustumCulled = false));
      root.scale.setScalar(1e-4);
      swarm.add(root);
      bugs.push({
        root,
        wingR,
        wingL,
        born: false,
        age: 0,
        theta: 0,
        rad: 1,
        radT: 0.92 + Math.random() * 0.16,
        z: 0.06 + Math.random() * 0.24,
        heading: 0,
        px: 0,
        py: 0,
        ph: Math.random() * TAU,
        lander: i === 0,
      });
    }
    /** `rev`: time runs backwards (they fly tail-first); `land`/`landScale` drive the brooch bug. */
    const sw = { on: false, rev: true, t: 0, shrink: 1, scatter: 0, land: 0, landScale: 1 };
    const brooch = R.clone().add(new THREE.Vector3(0.42, 0.7, SLAB.D / 2 + 0.035).applyQuaternion(restQ));
    const broochL = new THREE.Vector3();
    const hatchV = new THREE.Vector3();
    const hatch = (b: Bug, from: THREE.Vector3 | null, theta: number): void => {
      sw.on = true;
      b.born = true;
      b.age = 0;
      if (from) {
        swarm.quaternion.copy(fx.camera.quaternion);
        swarm.updateMatrixWorld();
        swarm.worldToLocal(hatchV.copy(from));
        b.theta = Math.atan2(hatchV.y / ORB_Y, hatchV.x / ORB_X);
        b.rad = Math.hypot(hatchV.x / ORB_X, hatchV.y / ORB_Y) / sw.shrink;
      } else {
        b.theta = theta;
        b.rad = 0.12;
      }
      b.px = Math.cos(b.theta) * ORB_X * b.rad * sw.shrink;
      b.py = Math.sin(b.theta) * ORB_Y * b.rad * sw.shrink;
      b.heading = b.theta + Math.PI / 2 + (sw.rev ? Math.PI : 0);
    };

    // the Stand Arrow: real gilded metal (lit, env reflections), a beetle ornament on its head
    const arrowGlow = uniform(0.25) as FU;
    const arrowMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: GOLD_DEEP, metalness: 1, roughness: 0.26, side: THREE.DoubleSide }));
    arrowMat.emissiveNode = (uniform(new THREE.Color(GOLD)) as CU).mul(arrowGlow);
    const arrow = new THREE.Group();
    const jig = new THREE.Group();
    arrow.add(jig);
    for (const g of arrowGeometries()) jig.add(new THREE.Mesh(g, arrowMat));
    const beetle = new THREE.Mesh(shellGeo, shellMat);
    beetle.position.set(0, -0.15, 0.02);
    beetle.scale.setScalar(0.042);
    jig.add(beetle);
    jig.traverse((o) => void (o.frustumCulled = false));
    {
      // flat face towards the push-in camera, tip along the flight direction
      const toCam = new THREE.Vector3(...PUSH.position).sub(corePos);
      toCam.addScaledVector(ARROW_IN, -toCam.dot(ARROW_IN)).normalize();
      const side = new THREE.Vector3().crossVectors(ARROW_IN, toCam);
      arrow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, ARROW_IN, toCam));
    }
    arrow.scale.setScalar(1.25);
    arrow.position.set(0, -20, 0);
    fx.add(arrow);
    const aStart = corePos.clone().addScaledVector(ARROW_IN, -3.0);
    const aHang = corePos.clone().addScaledVector(ARROW_IN, -0.5);
    const aPierce = corePos.clone().addScaledVector(ARROW_IN, 0.03);
    const aSink = corePos.clone().addScaledVector(ARROW_IN, 0.3);

    /* per-frame: the swarm circles the core counter-clockwise, whirling faster with the dial */
    fx.onUpdate((dt) => {
      swarm.quaternion.copy(fx.camera.quaternion);
      if (!sw.on) return;
      sw.t += dt;
      swarm.updateMatrixWorld();
      swarm.worldToLocal(broochL.copy(brooch));
      const om = dt * (1.7 + clk.speed * 0.8);
      const kR = 1 - Math.exp(-dt * 6.5);
      const kH = 1 - Math.exp(-dt * 16);
      const fling = 1 + sw.scatter * 2.4;
      const vt = Math.min(1, Math.max(0, (sw.scatter - 0.6) / 0.4));
      const vanish = 1 - vt * vt * (3 - 2 * vt);
      for (let i = 0; i < bugs.length; i++) {
        const b = bugs[i]!;
        if (!b.born) continue;
        b.age += dt;
        b.theta += om;
        b.rad += (b.radT - b.rad) * kR;
        const r = b.rad * sw.shrink * (b.lander ? 1 : fling);
        let x = Math.cos(b.theta) * ORB_X * r;
        let y = Math.sin(b.theta) * ORB_Y * r + Math.sin(sw.t * 6.5 + b.ph) * 0.045 + (b.lander ? 0 : sw.scatter * 0.45);
        let z = b.z + Math.sin(sw.t * 4.3 + b.ph) * 0.05;
        const a = Math.min(1, b.age / 0.16) - 1; // back-out pop as it hatches
        let size = BUG * (1 + 2.70158 * a * a * a + 1.70158 * a * a);
        if (b.lander) {
          x += (broochL.x - x) * sw.land;
          y += (broochL.y - y) * sw.land;
          z += (broochL.z - z) * sw.land;
          size *= sw.landScale;
        } else size *= vanish;
        const dx = x - b.px;
        const dy = y - b.py;
        if (dx * dx + dy * dy > 1e-8) {
          const d = Math.atan2(dy, dx) + (sw.rev ? Math.PI : 0) - b.heading;
          b.heading += (d - TAU * Math.round(d / TAU)) * kH;
        }
        b.px = x;
        b.py = y;
        b.root.position.set(x, y, z);
        b.root.scale.setScalar(Math.max(size, 1e-4));
        const air = Math.max(1 - (b.lander ? sw.land : 0), 1e-4);
        b.root.rotation.set(0.3 * Math.sin(sw.t * 8.5 + b.ph) * air, 0.4 * Math.sin(sw.t * 5.5 + b.ph * 1.7) * air, b.heading - Math.PI / 2);
        const flap = 0.3 + 0.75 * Math.abs(Math.sin(sw.t * 46 + b.ph));
        b.wingR.rotation.y = -flap;
        b.wingL.rotation.y = flap;
        b.wingR.scale.set(air, air, air); // wings fold away once it has landed
        b.wingL.scale.set(-air, air, air);
      }
    });

    /* per-frame: dust clock; the clock faces the lens and turns counter-clockwise; pink afterimages lag */
    fx.onUpdate((dt) => {
      tempus.time.value += dt * dust.rate;
      clock.quaternion.copy(fx.camera.quaternion);
      const w = dt * clk.speed;
      clk.accA += w * 0.22;
      clk.accB += w * 0.1;
      clk.accC += w * 0.42;
      ringA.rotation.z = clk.accA + clk.tickA;
      ringB.rotation.z = clk.accB + clk.tickB;
      ringC.rotation.z = clk.accC + clk.tickC;
      const kLag = 1 - Math.exp(-dt * 12);
      const kFly = 1 - Math.exp(-dt * 38);
      const ko = 1 - Math.exp(-dt * 9);
      for (let i = 0; i < echoes.length; i++) {
        const e = echoes[i]!;
        const g = e.gold.object;
        const p = e.pink.object;
        const k = e.flying ? kFly : kLag;
        p.position.lerp(g.position, k);
        p.quaternion.slerp(g.quaternion, k);
        p.scale.x += (g.scale.x * 1.04 - p.scale.x) * k;
        p.scale.y += (g.scale.y * 1.03 - p.scale.y) * k;
        const target = e.alive ? e.gold.opacity.value * 0.62 : 0;
        e.pink.opacity.value += (target - e.pink.opacity.value) * ko;
      }
    });

    /* ─────────────── 0.00 — golden dawn, time flowing backwards ─────────────── */
    tl.call(() => {
      void fx.cameraTo(OPEN, { duration: 0.62, ease: 'power2.out' });
      fx.key({ color: GOLD_HOT, intensity: 0.72, angle: 0.27, duration: 0.2 });
      fx.pedestalGlow(GOLD, 3.0, 0.25);
      fx.haze(GOLD, 0.3, 1.2);
      fx.post('saturation', 0.86, 0.3);
      fx.light(glowAt.clone().add(new THREE.Vector3(-1.1, 0.4, 0)), { color: GOLD, intensity: 7, attack: 0.12, duration: 0.6 });
    }, [], 0);
    // the reversed dust is pre-warmed: the field is already full as it fades in
    tl.fromTo(tempus.amount, { value: 0 }, { value: 1, duration: 0.12, ease: 'power1.out', immediateRender: false }, 0);

    /* ─────────────── 0.16 — the gag: an ordinary arrival… ─────────────── */
    let stopTrail: ((fade?: number) => void) | null = null;
    reveal(ctx, tl, T_DROP);
    tl.call(() => {
      slab.body.add(skin.object);
      skin.object.position.set(0, 0, SLAB.D / 2 + 0.012);
      skin.object.quaternion.identity();
      skin.object.scale.setScalar(1);
      stopTrail = fx.trail(slab.group, { color: GOLD, width: 0.1, length: 16, intensity: 1.1 });
      // the landing impact, played in reverse: sparks converge onto the slab
      fx.burst({
        count: 48,
        at: freezeAt,
        ring: { radius: [1.5, 2.1], axis: 'z' },
        spread: 0.25,
        velocity: { radial: [-8.8, -7.4] },
        life: [0.21, 0.24],
        size: [0.025, 0.05],
        color: [GOLD_HOT, GOLD, CREAM],
        shape: 'spark',
        stretch: 0.06,
        hot: 0.6,
        intensity: 3,
      });
    }, [], T_DROP + 0.01);
    tl.fromTo(
      slab.group.position,
      { x: R.x, y: R.y + 2.15, z: R.z + 0.2 },
      { x: freezeAt.x, y: freezeAt.y, z: freezeAt.z, duration: T_FREEZE - T_DROP, ease: 'power2.in', immediateRender: false },
      T_DROP,
    );
    tl.fromTo(
      slab.group.rotation,
      { x: RR.x + 0.3, y: RR.y + 0.55, z: RR.z - 0.08 },
      { x: RR.x + 0.04, y: RR.y + 0.06, z: RR.z - 0.01, duration: T_FREEZE - T_DROP, ease: 'power1.in', immediateRender: false },
      T_DROP,
    );
    tl.call(() => fireImplode(fx, implodeDisc, discTop, { radius: 2.2, duration: 0.22, facing: 'y' }), [], T_FREEZE - 0.22);

    /* ─────────────── 0.38 — TIK. Time stops a hair above the pedestal ─────────────── */
    // a crisp freeze-frame: colour drained + a touch of chroma, no wash; the dust hangs mid-air
    tl.set(dust, { rate: 0 }, T_FREEZE);
    tl.call(() => {
      fx.sfx('mythic_timestop', { volume: 1, duration: 0.24, pitchJitter: 0 });
      fx.hitStop(0.1, 0.03);
      fx.post('saturation', 0.45, 0.04);
      fx.post('chroma', 0.007, 0.05);
      fx.post('exposure', 0.9, 0.06);
      fx.key({ intensity: 0.34, duration: 0.06 });
      fx.light(freezeAt.clone().add(new THREE.Vector3(1.3, 0.7, 2.6)), { color: GOLD_HOT, intensity: 4, duration: 0.3 });
      fx.shake(0.12);
      fx.fov(-2);
    }, [], T_FREEZE);
    tl.fromTo(clock.scale, { x: 1.15, y: 1.15, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'expo.out', immediateRender: false }, T_FREEZE);
    tl.fromTo(dialOp, { value: 0 }, { value: 1, duration: 0.05, immediateRender: false }, T_FREEZE);
    tl.fromTo(dialInt, { value: 2.3 }, { value: 1.3, duration: 0.45, ease: 'power2.out', immediateRender: false }, T_FREEZE);
    tl.fromTo(handMat.opacity, { value: 0 }, { value: 0.9, duration: 0.05, immediateRender: false }, T_FREEZE);
    rattle(ctx, tl, T_FREEZE, 0.012, 0.08, 4);

    /* ─────────────── 0.47 — RETURN TO ZERO: the arrival is rewound ─────────────── */
    // the dust rewinds too: it streams back OUT the way it came
    tl.fromTo(dust, { rate: 0 }, { rate: -2.6, duration: 0.05, ease: 'power1.in', immediateRender: false }, T_REWIND);
    tl.to(slab.group.position, { x: top.x, y: top.y, z: top.z, duration: T_SPLIT - T_REWIND, ease: 'power2.out' }, T_REWIND);
    tl.to(slab.group.rotation, { x: topRot.x, y: topRot.y, z: topRot.z, duration: T_SPLIT - T_REWIND, ease: 'power2.out' }, T_REWIND);
    tl.to(slab.dim, { value: 0.55, duration: 0.17, ease: 'power1.in' }, T_REWIND);
    tl.fromTo(skin.opacity, { value: 0 }, { value: 0.9, duration: 0.17, ease: 'power1.in', immediateRender: false }, T_REWIND);
    rattle(ctx, tl, T_REWIND, 0.02, 0.18, 6);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.5, rate: 1.3 });
      fx.post('chroma', 0.012, 0.06);
      fx.burst({
        count: 28,
        at: freezeAt,
        spread: [0.55, 0.6, 0.15],
        velocity: { dir: [0, 1, 0], cone: 0.05, speed: [7, 11] },
        life: [0.12, 0.22],
        size: [0.012, 0.026],
        color: [GOLD_HOT, GOLD],
        shape: 'spark',
        stretch: 0.08,
        intensity: 2.5,
      });
    }, [], T_REWIND);
    // the hands start rewinding and will hit zero exactly at the final merge
    tl.to(minute.rotation, { z: 0, duration: T_FINAL - 0.05 - T_REWIND, ease: 'power2.in' }, T_REWIND);
    tl.to(hour.rotation, { z: 0, duration: T_FINAL - 0.05 - T_REWIND, ease: 'power2.in' }, T_REWIND);

    /* ─────────────── 0.66 — three echoes split off ─────────────── */
    tl.to(dust, { rate: 1, duration: 0.24, ease: 'power1.inOut' }, T_SPLIT - 0.02);
    tl.to(tempus.amount, { value: 0.38, duration: 0.3, ease: 'power1.out' }, T_SPLIT);
    tl.to(tempus.amount, { value: 0, duration: 0.3, ease: 'power1.in' }, T_LOOP + 0.2);
    tl.set(slab.group, { visible: false }, T_SPLIT);
    tl.set(slab.dim, { value: 0 }, T_SPLIT);
    tl.set(slab.group.position, { x: R.x, y: R.y, z: R.z }, T_SPLIT + 0.005);
    tl.set(slab.group.rotation, { x: RR.x, y: RR.y, z: RR.z }, T_SPLIT + 0.005);
    tl.call(() => {
      stopTrail?.(0.2);
      skin.dispose();
      for (const e of echoes) {
        const g = e.gold.object;
        g.position.copy(top);
        g.rotation.copy(topRot);
        g.scale.setScalar(1);
        e.gold.opacity.value = 0.55;
        e.pink.object.position.copy(top);
        e.pink.object.quaternion.copy(g.quaternion);
        e.pink.object.scale.setScalar(1);
        e.pink.opacity.value = 0;
        e.alive = true;
      }
      void fx.cameraTo(DRIFT, { duration: 1.0, ease: 'sine.inOut' });
      fx.post('saturation', 0.74, 0.35);
      fx.post('chroma', 0.002, 0.3);
      fx.post('exposure', 0.95, 0.3);
      fx.key({ color: GOLD, intensity: 0.55, duration: 0.3 });
      fx.light(top, { color: GOLD, intensity: 10, duration: 0.45 });
      fx.burst({
        count: 22,
        at: top,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.8] },
        life: [0.4, 0.7],
        size: [0.03, 0.07],
        endScale: 0.2,
        color: [PINK_SOFT, GOLD_HOT, PINK],
        drag: 2,
        shape: 'star',
        spin: [-3, 3],
        intensity: 2.4,
      });
    }, [], T_SPLIT);

    echoes.forEach((e, i) => {
      const g = e.gold.object;
      const a = e.anchor;
      const ar = e.rot;
      const s = e.scale;
      const ts = T_SPLIT + i * 0.07;
      const spinY = i === 2 ? -TAU : 0;
      tl.fromTo(g.position, { x: top.x, y: top.y, z: top.z }, { x: a.x, y: a.y, z: a.z, duration: 0.3, ease: 'power3.out', immediateRender: false }, ts);
      tl.fromTo(
        g.rotation,
        { x: topRot.x, y: topRot.y + spinY, z: topRot.z },
        { x: ar.x, y: ar.y, z: ar.z, duration: 0.33, ease: 'power3.out', immediateRender: false },
        ts,
      );
      tl.fromTo(g.scale, { x: 1, y: 1, z: 1 }, { x: s, y: s, z: s, duration: 0.3, ease: 'power3.out', immediateRender: false }, ts);
      tl.fromTo(e.gold.opacity, { value: 0.55 }, { value: 0.72, duration: 0.3, immediateRender: false }, ts);

      /* ── 1.00 — the loop: the same failed arrival, re-lived 0.1 s apart ── */
      const t0 = T_LOOP + i * LOOP_STAGGER;
      const tTick = t0 + LOOP_DROP;
      tl.to(g.position, { y: e.low.y, duration: LOOP_DROP, ease: 'power2.in' }, t0);
      tl.to(g.rotation, { x: ar.x + 0.07, z: ar.z + e.tilt, duration: LOOP_DROP, ease: 'power2.in' }, t0);
      // TIK: the echo slams to a stop (squash), a ring snaps shut on it and the dust holds its breath
      tl.to(g.scale, { x: s * 1.08, y: s * 0.9, duration: 0.035, ease: 'power2.out' }, tTick);
      tl.to(g.scale, { x: s, y: s, duration: 0.12, ease: 'power2.out' }, tTick + LOOP_HOLD);
      tl.call(() => fireImplode(fx, implodeCore[i]!, e.low, { radius: 1.05 * s, duration: 0.15, facing: 'camera' }), [], tTick - 0.15);
      tl.set(dust, { rate: 0 }, tTick);
      tl.set(dust, { rate: 1 }, tTick + LOOP_HOLD);
      tl.call(() => {
        fx.burst({
          count: 12,
          at: e.low,
          ring: { radius: [0.62, 0.8], axis: 'z' },
          velocity: { radial: [-5.6, -4.6] },
          life: [0.13, 0.15],
          size: [0.014, 0.028],
          color: [GOLD_HOT, PINK_SOFT],
          shape: 'spark',
          stretch: 0.05,
          intensity: 2.6,
        });
      }, [], tTick - 0.13);
      tl.call(() => {
        fx.sfx('stat_tick', { volume: 0.9, rate: 0.92 + i * 0.08, pan: e.pan, pitchJitter: 0 });
        fx.burst({ count: 1, at: e.low, life: 0.24, size: 0.46 * s, endScale: 0.2, color: PINK_SOFT, shape: 'star', intensity: 2.6, spin: -3 });
        // …and a golden ladybug hatches from the glint, flying off tail-first (time still runs backwards)
        hatch(bugs[i]!, e.low, 0);
      }, [], tTick);
      // the dial jumps one notch counter-clockwise with every frozen echo
      tl.to(clk, { tickB: ((i + 1) * TAU) / 12, tickA: ((i + 1) * TAU) / 30, duration: 0.14, ease: 'back.out(3)' }, tTick);
      tl.fromTo(dialInt, { value: 2.3 }, { value: 1.3, duration: 0.22, ease: 'power2.out', immediateRender: false }, tTick);
      tl.to(g.position, { y: a.y, duration: LOOP_UP, ease: 'power2.out' }, tTick + LOOP_HOLD);
      tl.to(g.rotation, { x: ar.x, z: ar.z, duration: LOOP_UP, ease: 'power2.out' }, tTick + LOOP_HOLD);
      tl.to(e.gold.opacity, { value: 0.36, duration: 0.035, ease: 'none', yoyo: true, repeat: 3 }, tTick + LOOP_HOLD);

      /* ── convergence: anticipation, then a rush into the rest pose ── */
      const tm = T_MERGE[i]!;
      tl.to(g.position, { x: a.x + e.ant.x, y: a.y + e.ant.y, z: a.z + e.ant.z, duration: ANTICIPATE, ease: 'power2.out' }, tm - FLY - ANTICIPATE);
      tl.call(() => void (e.flying = true), [], tm - FLY);
      tl.to(g.position, { x: corePos.x, y: corePos.y, z: corePos.z, duration: FLY, ease: 'power3.in' }, tm - FLY);
      tl.to(g.rotation, { x: RR.x, y: RR.y, z: RR.z, duration: FLY, ease: 'power2.in' }, tm - FLY);
      tl.to(g.scale, { x: 1, y: 1, z: 1, duration: FLY, ease: 'power2.in' }, tm - FLY);
      tl.to(e.gold.opacity, { value: 1, duration: FLY, ease: 'power1.in' }, tm - FLY);
      tl.call(() => fireImplode(fx, implodeCore[i]!, corePos, { radius: 1.3, duration: FLY, facing: 'camera' }), [], tm - FLY);
      tl.call(() => {
        e.alive = false;
        e.flying = false;
        e.gold.opacity.value = 0;
        e.pink.opacity.value = 0;
        if (i === 2) return; // the final merge is handled by the climax below
        // a LOCAL golden bloom (the silhouette flares, a lamp in front): no full-frame wash
        fx.post('saturation', 0.95, 0.06);
        fx.light(glowAt, { color: GOLD, intensity: 7, duration: 0.3 });
        fx.shockwave(corePos, { color: GOLD, radius: 1.25, duration: 0.34, facing: 'camera', thickness: 0.035, intensity: 1.5 });
        fx.sfx('rarity_rare', { volume: 0.45, rate: i === 0 ? 1 : 1.26, pitchJitter: 0 });
        fx.burst({
          count: 18,
          at: corePos,
          spread: [0.4, 0.7, 0.05],
          velocity: { dir: [0, 0, 1], cone: Math.PI * 0.55, speed: [1.2, 3] },
          life: [0.25, 0.45],
          size: [0.02, 0.04],
          color: [GOLD_HOT, GOLD, PINK_SOFT],
          drag: 2.5,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.6,
          intensity: 2.6,
        });
      }, [], tm);
      if (i < 2) {
        tl.fromTo(core.opacity, { value: 1 }, { value: 0.36 + i * 0.28, duration: 0.15, ease: 'power2.out', immediateRender: false }, tm);
        tl.call(() => void fx.post('saturation', 0.76, 0.22), [], tm + 0.1);
        // every merge gives life: two more ladybugs pop out of the bloom and join the swarm
        tl.call(() => {
          const base = bugs[0]!.theta;
          hatch(bugs[3 + i * 2]!, null, base + MERGE_BUGS[i]![0]);
          hatch(bugs[4 + i * 2]!, null, base + MERGE_BUGS[i]![1]);
        }, [], tm + 0.01);
      }
    });

    /* Gold Experience Requiem's charge-up: its abrupt end lands on the final merge */
    tl.call(() => fx.sfx(character.vfx.sfxKey || 'vfx_aura', { volume: 0.95 }), [], T_FINAL - 1.1);

    /* ─────────────── 1.42 — the rings contract and spin ever faster ─────────────── */
    const contract = T_FINAL - T_CONTRACT;
    tl.to(ringA.scale, { x: 0.42, y: 0.42, duration: contract, ease: 'power2.in' }, T_CONTRACT);
    tl.to(ringB.scale, { x: 0.5, y: 0.5, duration: contract, ease: 'power2.in' }, T_CONTRACT);
    tl.to(ringC.scale, { x: 0.62, y: 0.62, duration: contract, ease: 'power2.in' }, T_CONTRACT);
    tl.to(hands.scale, { x: 0.6, y: 0.6, duration: contract, ease: 'power2.in' }, T_CONTRACT);
    tl.to(clk, { speed: 7, duration: contract, ease: 'power2.in' }, T_CONTRACT);
    tl.to(sw, { shrink: 0.84, duration: contract, ease: 'power2.in' }, T_CONTRACT);
    tl.to(dialInt, { value: 1.45, duration: contract, ease: 'power1.in' }, T_CONTRACT + 0.25);
    tl.call(() => void fx.cameraTo(PUSH, { duration: 0.5, ease: 'power2.inOut' }), [], T_FINAL - 0.5);
    // collapse into the slab at the final merge
    tl.to(clock.scale, { x: 0.04, y: 0.04, duration: 0.14, ease: 'power3.in' }, T_FINAL - 0.12);
    tl.to(dialOp, { value: 0, duration: 0.08 }, T_FINAL - 0.05);
    tl.to(handMat.opacity, { value: 0, duration: 0.08 }, T_FINAL - 0.05);

    /* ─────────────── 1.68 — the Requiem Arrow: it streaks in, time thickens, it hangs ─────────────── */
    let stopArrowTrail: ((fade?: number) => void) | null = null;
    tl.call(() => {
      arrow.position.copy(aStart); // before the ribbon primes, so it does not streak up from below the table
      stopArrowTrail = fx.trail(arrow, { color: GOLD_HOT, width: 0.07, length: 14, intensity: 1.3, offset: [0, -0.12, 0] });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 1.7 });
    }, [], T_ARROW);
    tl.fromTo(
      arrow.position,
      { x: aStart.x, y: aStart.y, z: aStart.z },
      { x: aHang.x, y: aHang.y, z: aHang.z, duration: T_HANG - T_ARROW, ease: 'power4.out', immediateRender: false },
      T_ARROW,
    );
    // a hand from the core it stalls, trembling against the returning-to-zero — the last tick
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.85, rate: 0.72, pitchJitter: 0 });
      fx.light(aHang.clone().add(new THREE.Vector3(-0.3, 0.45, 0.7)), { color: GOLD_HOT, intensity: 6, duration: 0.3 });
    }, [], T_HANG);
    tl.to(jig.rotation, { z: 0.035, duration: 0.014, ease: 'none', yoyo: true, repeat: 5 }, T_HANG);
    tl.to(jig.position, { x: 0.01, duration: 0.011, ease: 'none', yoyo: true, repeat: 7 }, T_HANG);
    tl.to(arrow.position, { x: aPierce.x, y: aPierce.y, z: aPierce.z, duration: T_FINAL - T_PIERCE, ease: 'power3.in' }, T_PIERCE);
    // TAK: it pierces the golden silhouette and sinks into the slab
    tl.call(() => stopArrowTrail?.(0.12), [], T_FINAL);
    tl.fromTo(arrowGlow, { value: 1.6 }, { value: 0.25, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_FINAL);
    tl.to(arrow.position, { x: aSink.x, y: aSink.y, z: aSink.z, duration: 0.11, ease: 'power1.out' }, T_FINAL);
    tl.to(arrow.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.11, ease: 'power2.in' }, T_FINAL);
    tl.set(arrow, { visible: false }, T_FINAL + 0.12);

    /* the swarm: time flows forward again — they turn round and scatter; one flies to the brooch spot */
    tl.call(() => void (sw.rev = false), [], T_FINAL);
    tl.to(sw, { scatter: 1, duration: 0.24, ease: 'power1.out' }, T_FINAL);
    tl.to(sw, { land: 1, duration: 0.11, ease: 'power2.inOut' }, T_FINAL + 0.01);
    tl.call(() => {
      fx.burst({ count: 1, at: brooch, life: 0.16, size: 0.34, endScale: 0, color: PINK_SOFT, shape: 'star', intensity: 3, spin: 2.5 });
      fx.burst({ count: 1, at: brooch, life: 0.12, size: 0.16, endScale: 0, color: GOLD_HOT, shape: 'star', intensity: 3.4, spin: -4 });
      fx.burst({
        count: 8,
        at: brooch,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.4] },
        life: [0.1, 0.17],
        size: [0.012, 0.022],
        color: [GOLD_HOT, PINK_SOFT],
        drag: 4,
        shape: 'spark',
        stretch: 0.03,
        intensity: 2.4,
      });
      fx.sfx('rarity_rare', { volume: 0.22, rate: 2, pitchJitter: 0 });
    }, [], T_BROOCH);
    tl.to(sw, { landScale: 0, duration: 0.07, ease: 'power2.in' }, T_BROOCH);
    tl.set(swarm, { visible: false }, T_BROOCH + 0.1);

    /* ─────────────── 1.98 — TAK. The real slab is finally allowed to arrive ─────────────── */
    reveal(ctx, tl, T_FINAL);
    tl.call(() => {
      fx.sfx('mythic_timestop', { volume: 1, offset: 0.96, duration: 0.16, pitchJitter: 0 });
      fx.sfx('rarity_rare', { volume: 0.55, rate: 1.5, pitchJitter: 0 });
      fx.hitStop(0.07, 0.05);
      fx.flash(GOLD_HOT, 0.16, 0.18);
      fx.shake(0.26);
      fx.fov(3.5);
      fx.light(glowAt, { color: GOLD, intensity: 16, duration: 0.55 });
      fx.shockwave(corePos, { color: GOLD, radius: 2.7, duration: 0.5, facing: 'camera', thickness: 0.035, intensity: 2.0 });
      fx.shockwave(discTop, { color: PINK, radius: 2.4, duration: 0.7, facing: 'y', thickness: 0.06, intensity: 2.2 });
      fx.post('saturation', 1.12, 0.25);
      fx.post('chroma', 0, 0.3);
      fx.post('exposure', 1, 0.3);
      fx.key({ color: '#FFE2A6', intensity: 0.62, angle: 0.26, duration: 0.3 });
      fx.ambience(0.34, 0.6);
      fx.pedestalGlow(GOLD, 3.2, 0.2);
      fx.pedestalKick(8, 1.0);
      slab.pulse(3.4, 0.9);
      // the last echo leaves the slab as an expanding golden afterimage
      core.opacity.value = 1;
      fx.tween(core.opacity, { value: 0, duration: 0.32, ease: 'power2.out' });
      fx.tween(core.object.scale, { x: 1.2, y: 1.2, duration: 0.4, ease: 'power2.out' });
      fx.burst({
        count: 54,
        at: corePos,
        spread: 0.15,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2.5, 6] },
        life: [0.3, 0.6],
        size: [0.025, 0.055],
        color: [GOLD_HOT, GOLD, CREAM],
        gravity: 3,
        drag: 2.5,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.8,
        intensity: 3,
      });
      // Gold Experience gives life: petals bloom outwards from the slab's edges
      fx.burst({
        count: 40,
        at: R,
        ring: { radius: [0.75, 1.0], axis: 'z' },
        spread: [0.05, 0.25, 0.2],
        velocity: { radial: [0.8, 2.2], dir: [0, 1, 0], cone: 0.8, speed: [0.3, 0.9] },
        life: [0.85, 1.15],
        size: [0.05, 0.1],
        endScale: 0.5,
        color: [GOLD, PINK, PINK_SOFT, GOLD_HOT],
        gravity: 0.9,
        drag: 1.4,
        shape: 'feather',
        spin: [-6, 6],
        intensity: [1.4, 2.1],
      });
      // time resumes: the slabs already on the table feel the wave
      for (const s of ctx.tableSlabs) {
        const d = s.group.position.distanceTo(R);
        fx.jolt(s.group, { height: 0.05, tilt: 0.04, duration: 0.45, delay: 0.04 + d * 0.025 });
      }
    }, [], T_FINAL);
    tl.set(clock, { visible: false }, T_FINAL + 0.06);
    tl.fromTo(slab.body.position, { y: 0.08 }, { y: 0, duration: 0.1, ease: 'power2.in', immediateRender: false }, T_FINAL);
    squash(ctx, tl, T_FINAL + 0.1, 0.06, 0.3);
    tl.call(() => void fx.cameraTo(FINAL, { duration: 0.55, ease: 'power2.out' }), [], T_FINAL + 0.06);
    // the glass sheen passes early, so the last beats leave the portrait clean
    tl.call(() => slab.sweep(0.42, 1.4), [], T_FINAL + 0.08);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default requiemLoop;
