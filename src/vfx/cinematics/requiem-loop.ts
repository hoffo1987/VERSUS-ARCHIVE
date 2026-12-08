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
  normalize,
  instancedBufferAttribute,
  modelViewMatrix,
  positionLocal,
  positionGeometry,
  normalLocal,
  normalGeometry,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB } from '../../engine/layout';
import { reveal, settle, squash, rattle, slabPoint } from '../choreo';
import { cutscene, SHOT, orbit } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  GOLD EXPERIENCE REQUIEM — Giorno Giovanna (JoJo's Bizarre Adventure: Vento Aureo)   ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  "Return to zero": whoever stands against Requiem never reaches the truth of their own action. The arrival
 *  of the slab is the action — it is rewound, looped, and only Giorno decides when it is finally allowed.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.95  «UN SOGNO»  CLOSE, low and to the side, on the pedestal disc in the dark. Gold dust drifts
 *                the wrong way (a dissipating spark played backwards). A single GOLDEN LADYBUG — the brooch on
 *                Giorno's collar, Gold Experience's emblem — sits on the travertine. ゴゴゴゴ (the JoJo
 *                "menacing" lettering) creeps in at the frame edges. The ladybug opens its elytra, unfolds its
 *                wings and takes off; the camera tilts up after it into the empty air above the pedestal.
 *                Caption: «Io, Giorno Giovanna, ho un sogno.» (このジョルノ・ジョバァーナには夢がある).
 *                SFX: mythic_rumble (menace, low) · stat_tick clock · a soft whoosh on take-off.
 *  S2 0.95–1.48  «RITORNO A ZERO»  Hard cut, MEDIUM frontal. The gag: the slab simply drops in like any other
 *                card… and a hair above the pedestal — TIK — time stops (hit-stop, colour drained), a golden
 *                clock dial with COUNTER-clockwise numerals slams in behind it. Then the arrival is REWOUND:
 *                the slab zips back up the way it came (VHS jitter, chroma smear), turning to gold.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.48–2.42  «IL LOOP»  Cut on the split to a LOW 3/4 dutch: the slab splits into THREE golden echoes that
 *                re-live the failed arrival one after another — Diavolo's endless death, never reaching the
 *                end. Each frozen stop is a clock tick: a ring snaps shut, the dial jumps counter-clockwise and
 *                a golden ladybug hatches from the pink glint, flying TAIL-FIRST (time still runs backwards).
 *  S4 2.42–2.98  «REQUIEM»  Hard cut WIDE and low: GIORNO towers in the haze behind the clock (duotone
 *                apparition, night-violet shadows / gold light). Cut-in on his eyes, low band — «REQUIEM». The STAND
 *                ARROW (gilded spade head, beetle ornament) streaks in from the upper left.
 *  S5 2.98–3.26  «LA FRECCIA»  CLOSE, perpendicular to its flight: SPEED RAMP 0.25 — time thickens, the arrow
 *                hangs trembling a hand from the golden core while the echoes rush in and merge; then it
 *                PIERCES the silhouette: Gold Experience becomes Requiem (sfxKey vfx_aura).
 *  S6 3.26–4.10  «MUDA MUDA MUDA»  Hard cut, FRONTAL close, dutch: the viewer is the enemy. A barrage of 3D
 *                golden fists (instanced, analytic TSL punches with pink ladybug cuffs and a ghosting afterimage
 *                layer) explodes out of the core straight at the lens, 無駄 slammed across the frame, manga focus
 *                lines, the clock spinning ever faster behind, the giant palette-swapped to a violet silhouette. One last
 *                huge fist winds up and hits the lens: «無駄ァ!», a two-frame negative impact panel, hit-stop.
 *
 *  III · HERO FRAME
 *  S7 4.10–5.89  Hard cut to the LOW hero angle: the clock collapses with its hands at zero, the
 *                REAL slab is finally allowed to arrive — golden burst, petals of Gold Experience's life, the
 *                table feels the wave, the ladybugs turn round (time flows forward) and scatter; one lands on
 *                the slab's corner and becomes Giorno's brooch. HERO FRAME + title at 4.22, rising to the
 *                mythic pose; settle 5.65 → 5.85.
 *
 *  Source nods: the ladybug brooch & Gold Experience giving life · «このジョルノ・ジョバァーナには夢がある» ·
 *  ゴゴゴゴ · the Stand Arrow piercing the Stand (Requiem) · "return to zero" and Diavolo's endless death loop ·
 *  the MUDA MUDA rush and the final «無駄ァ!» · Il Vento d'Oro's golden petals.
 */

type FU = THREE.UniformNode<'float', number>;
type Ghost = ReturnType<FxScope['ghost']>;

const GOLD = '#F2C14E';
const GOLD_HOT = '#FFE6A3';
const GOLD_DEEP = '#C98A1E';
const PINK = '#D94C8A';
const PINK_SOFT = '#F39AC0';
const CREAM = '#FFF4DE';
const VIOLET = '#9B5BD9';
const TAU = Math.PI * 2;

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
const T_OPEN = 0.42;
const T_TAKEOFF = 0.56;
const T_S2 = 0.95;
const T_DROP = 0.98;
const T_FREEZE = 1.2;
const T_REWIND = 1.29;
const T_SPLIT = 1.48;
const T_LOOP = 1.8;
const LOOP_STAGGER = 0.1;
const LOOP_DROP = 0.18;
/** How far (× echo scale) each echo falls when it re-lives the arrival. */
const LOOP_DIP = 0.52;
const LOOP_HOLD = 0.06;
const LOOP_UP = 0.13;
const T_S4 = 2.42;
const T_CUTIN = 2.47;
const T_ARROW = 2.64;
const T_S5 = 2.98;
const T_HANG = 3.0;
const T_PIERCE = 3.17;
const T_MERGE = [3.07, 3.15, 3.22] as const;
const T_REQ = 3.22;
const T_S6 = 3.26;
const T_RUSH_END = 3.94;
const T_BIG = 3.86;
const T_FINAL = 4.1;
const T_HERO = 4.22;
const T_BROOCH = 4.28;
const T_SETTLE = 5.65;
const FLY = 0.16;
const ANTICIPATE = 0.08;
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

/* ── MUDA MUDA MUDA: Gold Experience Requiem's rush, as instanced 3D fists ── */

const FIST_N = 20;

/** A clenched fist, knuckles towards +z, forearm trailing back along −z (≈0.42 wide, ≈1.5 long). */
function fistGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hand = new THREE.SphereGeometry(1, 16, 12);
  hand.scale(0.2, 0.155, 0.17);
  parts.push(hand);
  // four knuckles in a slightly arched row, then the folded fingers as one rounded bar beneath them
  for (let i = 0; i < 4; i++) {
    const x = -0.126 + i * 0.084;
    const curve = Math.abs(x) * 0.25;
    const knuckle = new THREE.SphereGeometry(0.06, 12, 9);
    knuckle.scale(1, 0.9, 0.95);
    knuckle.translate(x, 0.052, 0.128 - curve);
    parts.push(knuckle);
  }
  const fingers = new THREE.CapsuleGeometry(0.056, 0.2, 6, 12);
  fingers.rotateZ(Math.PI / 2);
  fingers.scale(1, 1, 0.95);
  fingers.translate(0, -0.035, 0.13);
  parts.push(fingers);
  const thumb = new THREE.CapsuleGeometry(0.046, 0.14, 4, 10);
  thumb.rotateZ(Math.PI / 2);
  thumb.translate(-0.03, -0.112, 0.12);
  parts.push(thumb);
  const cuff = new THREE.CylinderGeometry(0.152, 0.158, 0.11, 18);
  cuff.rotateX(Math.PI / 2);
  cuff.translate(0, 0, -0.19);
  parts.push(cuff);
  const arm = new THREE.CylinderGeometry(0.118, 0.145, 1.1, 16, 1, true);
  arm.rotateX(Math.PI / 2);
  arm.translate(0, 0, -0.79);
  parts.push(arm);
  const flat = parts.map((p) => {
    p.deleteAttribute('uv');
    const n = p.index ? p.toNonIndexed() : p;
    if (n !== p) p.dispose();
    return n;
  });
  const g = mergeGeometries(flat, false)!;
  for (const p of flat) p.dispose();
  return g;
}

/**
 * Shading of Gold Experience Requiem's fists (unlit, the group always faces the lens: +z is towards the camera):
 * burnished gold with a hot specular, a pink ladybug cuff with gold trims, a pink rim. `n` / `gp` in fist space.
 */
function fistShade(n: THREE.Node<'vec3'>, gp: THREE.Node<'vec3'>, heat: THREE.Node<'float'>): THREE.Node<'vec3'> {
  // cel-shaded like a manga panel: two tones, a hard highlight and an ink outline at grazing angles
  const L = normalize(vec3(-0.45, 0.62, 0.64));
  const diff = max(dot(n, L), 0.0);
  const H = normalize(L.add(vec3(0, 0, 1)));
  const spec = smoothstep(0.9, 0.94, max(dot(n, H), 0.0));
  const facing = max(n.z, 0.0);
  const ink = smoothstep(0.34, 0.2, facing);
  const radial = length(gp.xy);
  const onCuff = smoothstep(0.135, 0.145, radial);
  const band = smoothstep(-0.252, -0.244, gp.z).mul(smoothstep(-0.128, -0.136, gp.z)).mul(onCuff);
  const trim = smoothstep(0.012, 0.0, abs(gp.z.add(0.19)).sub(0.044)).mul(onCuff);
  const cuff = band.mul(float(1).sub(trim));
  const light = mix(color('#E7AE3A'), color('#E0457F'), cuff);
  const shade = mix(color('#6A3A0C'), color('#5E1233'), cuff);
  const tone = mix(shade, light, smoothstep(0.18, 0.32, diff).mul(0.75).add(smoothstep(0.55, 0.7, diff).mul(0.25)));
  const lit = tone.add(color(CREAM).mul(spec.mul(0.55)));
  return mix(lit.mul(heat), color('#170902'), ink);
}

interface FistData {
  /** base x, base y (at the hit plane), phase, period */
  A: Float32Array;
  /** roll, scale, hit-plane distance, spare */
  B: Float32Array;
}

function fistData(): FistData {
  let s = 1234567;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const A = new Float32Array(FIST_N * 4);
  const B = new Float32Array(FIST_N * 4);
  for (let i = 0; i < FIST_N; i++) {
    const a = i * 2.39996 + r() * 0.4;
    const rr = 0.28 + 0.72 * Math.sqrt((i + 0.5) / FIST_N);
    A[i * 4] = Math.cos(a) * rr * 1.15;
    A[i * 4 + 1] = Math.sin(a) * rr * 0.6 + 0.03;
    A[i * 4 + 2] = r();
    A[i * 4 + 3] = 0.16 + r() * 0.07;
    B[i * 4] = (r() - 0.5) * 0.9;
    B[i * 4 + 1] = 0.7 + r() * 0.2;
    B[i * 4 + 2] = 1.22 + r() * 0.32;
  }
  return { A, B };
}

/**
 * The barrage: FIST_N fists, each on its own punch loop `u = fract((time − lag) / period + phase)` — a snapping
 * thrust out of the core towards the lens (stretched by its speed), a beat on the hit plane, a retract — fully
 * analytic in the vertex stage. `ghost` = the additive afterimage layer, lagging a few frames behind.
 */
function makeFists(fx: FxScope, geo: THREE.BufferGeometry, data: FistData, time: FU, amount: FU, ghost: boolean): THREE.InstancedMesh {
  const a = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(data.A, 4), 'vec4');
  const b = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(data.B, 4), 'vec4');
  const lag = ghost ? 0.03 : 0;
  const u = fract(time.sub(lag).div(a.w).add(a.z));
  const thrust = float(1).sub(float(1).sub(smoothstep(0.0, 0.3, u)).pow(3.0));
  const back = smoothstep(0.5, 0.94, u);
  const ext = thrust.mul(float(1).sub(back));
  const vis = smoothstep(0.0, 0.05, u).mul(float(1).sub(smoothstep(0.84, 1.0, u)));
  const speed = smoothstep(0.0, 0.04, u).mul(float(1).sub(smoothstep(0.06, 0.28, u)));
  const s = b.y.mul(amount).mul(vis);
  const spread = mix(float(0.28), float(1.0), ext);
  const cr = cos(b.x);
  const sr = sin(b.x);
  const p = positionGeometry;
  const px = p.x.mul(cr).sub(p.y.mul(sr));
  const py = p.x.mul(sr).add(p.y.mul(cr));
  const pz = p.z.mul(float(1).add(speed.mul(1.6)));
  // shear so every forearm points back into the core it bursts out of
  const kx = a.x.mul(0.72).div(b.z);
  const ky = a.y.mul(0.72).div(b.z);
  const local = vec3(px.add(pz.mul(kx)), py.add(pz.mul(ky)), pz).mul(s);
  const mat = fx.track(
    ghost
      ? new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })
      : new THREE.MeshBasicNodeMaterial({ fog: false }),
  );
  mat.positionNode = local.add(vec3(a.x.mul(spread), a.y.mul(spread), mix(float(0.15), b.z, ext)));
  const ng = normalGeometry;
  const n = vec3(ng.x.mul(cr).sub(ng.y.mul(sr)), ng.x.mul(sr).add(ng.y.mul(cr)), ng.z);
  const heat = smoothstep(0.82, 1.0, ext).mul(0.18).add(1.0);
  if (ghost) {
    const rim = float(1).sub(max(n.z, 0.0)).pow(1.6);
    mat.colorNode = mix(color(GOLD), color(PINK_SOFT), rim).mul(0.7);
    mat.opacityNode = rim.mul(0.16).add(0.05).mul(amount);
  } else {
    mat.colorNode = fistShade(n, positionGeometry, heat);
  }
  const mesh = new THREE.InstancedMesh(geo, mat, FIST_N);
  mesh.frustumCulled = false;
  mesh.renderOrder = ghost ? 27 : 26;
  return mesh;
}

/* ── the herald: one golden ladybug with real opening elytra ── */

/** Half of the ladybug dome (right: x ≥ 0), hinged on the seam. */
function halfShellGeometry(right: boolean): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 14, 10, right ? Math.PI / 2 : Math.PI * 1.5, Math.PI, 0, Math.PI / 2);
  g.rotateX(Math.PI / 2);
  g.scale(0.8, 1, 0.66);
  return g;
}

const requiemLoop: CinematicDef = {
  id: 'requiem-loop',
  title: 'GOLD EXPERIENCE REQUIEM',
  subtitle: 'Giorno Giovanna — non arriverai mai alla verità',
  owner: 'giorno-giovanna',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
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
    const P = ctx.pedestalTop;
    const v3 = (v: THREE.Vector3): [number, number, number] => [v.x, v.y, v.z];

    /* ── framings ── */
    const heraldAt = new THREE.Vector3(P.x + 0.3, P.y + 0.004, P.z + 0.46);
    const HERALD_A = orbit({ target: [heraldAt.x, heraldAt.y + 0.1, heraldAt.z], yaw: -32, pitch: 11, dist: 1.5, fov: 34 });
    const HERALD_B = orbit({ target: [heraldAt.x, heraldAt.y + 0.12, heraldAt.z], yaw: -25, pitch: 8, dist: 1.3, fov: 34 });
    const TILT = orbit({ target: [heraldAt.x - 0.1, 0.98, heraldAt.z - 0.2], yaw: -22, pitch: -12, dist: 1.7, fov: 40 });
    const FRONT_A: CameraPose = { position: [R.x, 2.3, R.z + 5.8], target: [R.x, 1.72, R.z], fov: 44 };
    const FRONT_B: CameraPose = { position: [R.x + 0.18, 2.24, R.z + 5.4], target: [R.x, 1.78, R.z], fov: 43 };
    const LOOP_A = orbit({ target: [R.x, 1.62, R.z], yaw: 26, pitch: -3, dist: 5.5, fov: 46 });
    const LOOP_B = orbit({ target: [R.x, 1.66, R.z], yaw: 15, pitch: -1, dist: 5.0, fov: 45 });
    const WIDE_A = orbit({ target: [R.x - 0.2, 2.95, R.z - 1.7], yaw: -10, pitch: 3, dist: 11.2, fov: 46 });
    const WIDE_B = orbit({ target: [R.x - 0.2, 3.0, R.z - 1.7], yaw: -3, pitch: 2, dist: 10.2, fov: 46 });
    const arrowMid = corePos.clone().addScaledVector(ARROW_IN, -0.32);
    const ARROW_A = orbit({ target: v3(arrowMid), yaw: 40, pitch: 15, dist: 2.15, fov: 36 });
    const ARROW_B = orbit({ target: v3(arrowMid), yaw: 33, pitch: 12, dist: 1.85, fov: 36 });
    const RUSH_A = orbit({ target: [R.x, R.y + 0.04, R.z], yaw: 0, pitch: 3, dist: 3.45, fov: 48 });
    const RUSH_B = orbit({ target: [R.x, R.y + 0.04, R.z], yaw: -3, pitch: 2, dist: 3.1, fov: 48 });
    const HERO_A = SHOT.hero({ dist: 3.9, pitch: -9, yaw: 14, fov: 46 });
    const HERO_B = SHOT.hero({ dist: 3.6, pitch: -6, yaw: 6, fov: 44 });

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
    // golden silhouette at the rest pose that brightens with every merge: Gold Experience, then Requiem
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

    // the herald ladybug of act I: two hinged elytra, a dark body, membranous wings
    const herald = new THREE.Group();
    const heraldBody = new THREE.Group();
    herald.add(heraldBody);
    const elyR = new THREE.Mesh(fx.track(halfShellGeometry(true)), shellMat);
    const elyL = new THREE.Mesh(fx.track(halfShellGeometry(false)), shellMat);
    const bellyMat = fx.track(new THREE.MeshBasicNodeMaterial({ color: '#1A0E07', fog: false }));
    const belly = new THREE.Mesh(fx.track(new THREE.SphereGeometry(1, 14, 10)), bellyMat);
    belly.scale.set(0.7, 0.95, 0.4);
    belly.position.z = 0.08;
    const head = new THREE.Mesh(belly.geometry, bellyMat);
    head.scale.set(0.34, 0.24, 0.26);
    head.position.set(0, 1.0, 0.12);
    const hWingR = new THREE.Mesh(wingGeo, wingMat.material);
    const hWingL = new THREE.Mesh(wingGeo, wingMat.material);
    hWingR.position.set(0.1, 0.4, 0.3);
    hWingL.position.set(-0.1, 0.4, 0.3);
    hWingR.scale.setScalar(1e-4);
    hWingL.scale.set(-1e-4, 1e-4, 1e-4);
    hWingR.renderOrder = hWingL.renderOrder = 25;
    heraldBody.add(belly, head, hWingR, hWingL, elyR, elyL);
    heraldBody.rotation.x = -Math.PI / 2; // resting flat: dome up…
    herald.rotation.y = -0.75; // …turned three-quarters away, so it climbs showing its back
    herald.scale.setScalar(0.095);
    herald.position.copy(heraldAt);
    herald.traverse((o) => void (o.frustumCulled = false));
    fx.add(herald);
    const hf = { on: false, t: 0, spread: 0 };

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
      // flat face towards the close-up camera, tip along the flight direction
      const toCam = new THREE.Vector3(...ARROW_B.position).sub(corePos);
      toCam.addScaledVector(ARROW_IN, -toCam.dot(ARROW_IN)).normalize();
      const side = new THREE.Vector3().crossVectors(ARROW_IN, toCam);
      arrow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, ARROW_IN, toCam));
    }
    arrow.scale.setScalar(1.25);
    arrow.position.set(0, -20, 0);
    fx.add(arrow);
    const aStart = corePos.clone().addScaledVector(ARROW_IN, -5.2);
    const aHang = corePos.clone().addScaledVector(ARROW_IN, -0.5);
    const aPierce = corePos.clone().addScaledVector(ARROW_IN, 0.03);
    const aSink = corePos.clone().addScaledVector(ARROW_IN, 0.3);

    // MUDA: the fist barrage + its afterimage + the last huge fist, in a group that always faces the lens
    const fistGeo = fx.track(fistGeometry());
    const rushTime = uniform(0) as FU;
    const rushAmt = uniform(0) as FU;
    const data = fistData();
    const rush = new THREE.Group();
    rush.position.copy(corePos);
    const fists = makeFists(fx, fistGeo, data, rushTime, rushAmt, false);
    const fistGhosts = makeFists(fx, fistGeo, data, rushTime, rushAmt, true);
    const bigHeat = uniform(1) as FU;
    const bigMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
    bigMat.colorNode = fistShade(normalGeometry, positionGeometry, bigHeat);
    const bigFist = new THREE.Mesh(fistGeo, bigMat);
    bigFist.renderOrder = 28;
    bigFist.frustumCulled = false;
    bigFist.scale.setScalar(1e-4);
    bigFist.position.set(0.05, -0.04, 0.2);
    rush.add(fists, fistGhosts, bigFist);
    fx.add(rush);
    const rushOn = { v: false };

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

    /* per-frame: the herald's wings buzz; the rush faces the lens and runs its punch clock */
    fx.onUpdate((dt) => {
      rush.quaternion.copy(fx.camera.quaternion);
      if (rushOn.v) rushTime.value += dt;
      if (!hf.on) return;
      hf.t += dt;
      const flap = 0.25 + 0.8 * Math.abs(Math.sin(hf.t * 44));
      const s = Math.max(hf.spread, 1e-4);
      hWingR.rotation.y = -flap * hf.spread;
      hWingL.rotation.y = flap * hf.spread;
      hWingR.scale.setScalar(s);
      hWingL.scale.set(-s, s, s);
    });

    /* ═════════ I · PRESAGIO ═══════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.74, key: 0.3, duration: 0.35 });
    tl.call(() => {
      rig.breathing = 0.2;
      fx.key({ color: GOLD_HOT, intensity: 0.42, angle: 0.25, duration: 0.3, aim: heraldAt });
      fx.pedestalGlow(GOLD, 2.4, 0.3);
      fx.haze(GOLD, 0.25, 1.2);
      fx.post('saturation', 0.9, 0.3);
      fx.light(heraldAt.clone().add(new THREE.Vector3(-0.35, 0.45, 0.55)), { color: GOLD_HOT, intensity: 2.2, distance: 2.4, attack: 0.25, duration: 0.9 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.78, duration: 1.3 });
    }, [], 0);
    // the reversed dust is pre-warmed: the field is already full as it fades in
    tl.fromTo(tempus.amount, { value: 0 }, { value: 1, duration: 0.25, ease: 'power1.out', immediateRender: false }, 0);

    // S1 — the herald on the pedestal
    c.shot(0, HERALD_A, { to: HERALD_B, hold: T_TAKEOFF + 0.08, roll: 0.04, rollTo: 0.015 });
    c.move(T_TAKEOFF + 0.06, TILT, T_S2 - T_TAKEOFF - 0.06, 'power2.inOut');
    c.caption(0.12, {
      speaker: 'Giorno Giovanna',
      line: 'Io, Giorno Giovanna, ho un sogno.',
      original: 'このジョルノ・ジョバァーナには夢がある',
      cps: 40,
      hold: 0.95,
    });
    // ゴゴゴゴ — the menace creeps in at the edges of the frame
    const GO = [
      [0.2, 0.83, 0.22, -14, 0.12],
      [0.29, 0.88, 0.4, -9, 0.105],
      [0.38, 0.84, 0.57, -15, 0.095],
      [0.5, 0.13, 0.3, 12, 0.1],
      [0.6, 0.09, 0.48, 7, 0.085],
    ] as const;
    for (const [t, x, y, rot, size] of GO) {
      c.stamp(t, { text: 'ゴ', font: 'cjk', x, y, size, rotate: rot, color: VIOLET, enter: 'pop', hold: T_S2 - t - 0.22, out: 0.12 });
    }
    for (const t of [0.18, 0.46, 0.74]) tl.call(() => void fx.sfx('stat_tick', { volume: 0.4, rate: 0.66, pitchJitter: 0 }), [], t);

    // the elytra part, the wings unfold, it takes off — up into the air where the slab will be
    tl.to(elyR.rotation, { y: -1.0, z: -0.25, duration: 0.14, ease: 'back.out(2)' }, T_OPEN);
    tl.to(elyL.rotation, { y: 1.0, z: 0.25, duration: 0.14, ease: 'back.out(2)' }, T_OPEN);
    tl.set(hf, { on: true }, T_OPEN + 0.04);
    tl.to(hf, { spread: 1, duration: 0.1, ease: 'power2.out' }, T_OPEN + 0.05);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.22, rate: 1.7 });
      fx.sfx('rarity_rare', { volume: 0.16, rate: 1.9, pitchJitter: 0 });
      fx.burst({
        count: 14,
        at: heraldAt,
        spread: [0.05, 0.01, 0.05],
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [0.3, 0.9] },
        life: [0.4, 0.7],
        size: [0.012, 0.024],
        color: [GOLD_HOT, PINK_SOFT, GOLD],
        drag: 1.5,
        shape: 'star',
        spin: [-3, 3],
        intensity: 2.4,
      });
    }, [], T_TAKEOFF);
    tl.to(heraldBody.rotation, { x: -0.3, duration: 0.24, ease: 'power2.inOut' }, T_TAKEOFF);
    tl.to(herald.rotation, { y: -0.45, duration: 0.3, ease: 'power1.inOut' }, T_TAKEOFF);
    tl.to(herald.position, { x: heraldAt.x - 0.14, y: 1.18, z: heraldAt.z - 0.26, duration: T_S2 - T_TAKEOFF, ease: 'power2.in' }, T_TAKEOFF);
    tl.set(herald, { visible: false }, T_S2);

    /* S2 — RETURN TO ZERO: an ordinary arrival… rewound */
    c.shot(T_S2, FRONT_A, { to: FRONT_B, hold: T_SPLIT - T_S2 });
    tl.call(() => {
      hf.on = false;
      fx.key({ color: GOLD_HOT, intensity: 0.72, angle: 0.27, duration: 0.12, aim: P });
      fx.pedestalGlow(GOLD, 3.0, 0.2);
      fx.light(glowAt.clone().add(new THREE.Vector3(-1.1, 0.4, 0)), { color: GOLD, intensity: 7, attack: 0.08, duration: 0.6 });
    }, [], T_S2);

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

    // TIK. Time stops a hair above the pedestal: colour drained, the dust hangs, the dial slams in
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

    // the arrival is rewound: the dust streams back OUT the way it came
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
    // the hands start rewinding and will hit zero exactly at the final punch
    tl.to(minute.rotation, { z: 0, duration: T_FINAL - 0.05 - T_REWIND, ease: 'power2.in' }, T_REWIND);
    tl.to(hour.rotation, { z: 0, duration: T_FINAL - 0.05 - T_REWIND, ease: 'power2.in' }, T_REWIND);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — the loop: three echoes split off and re-live the failed arrival
    c.shot(T_SPLIT, LOOP_A, { to: LOOP_B, hold: T_S4 - T_SPLIT, roll: 0.08, rollTo: 0.03 });
    tl.to(dust, { rate: 1, duration: 0.24, ease: 'power1.inOut' }, T_SPLIT - 0.02);
    tl.to(tempus.amount, { value: 0.38, duration: 0.3, ease: 'power1.out' }, T_SPLIT);
    tl.to(tempus.amount, { value: 0, duration: 0.3, ease: 'power1.in' }, T_LOOP + 0.3);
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

      /* the loop: the same failed arrival, re-lived 0.1 s apart */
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

      /* convergence (in the arrow's slow motion): anticipation, then a rush into the rest pose */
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
        if (i === 2) return; // the last merge is the Requiem itself (below)
        fx.post('saturation', 0.95, 0.06);
        fx.light(glowAt, { color: GOLD, intensity: 7, duration: 0.3 });
        fx.shockwave(corePos, { color: GOLD, radius: 1.25, duration: 0.34, facing: 'camera', thickness: 0.035, intensity: 1.5 });
        fx.sfx('rarity_rare', { volume: 0.4, rate: i === 0 ? 1 : 1.26, pitchJitter: 0 });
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

    // S4 — REQUIEM: wide and low, Giorno towers in the haze behind the clock
    c.shot(T_S4, WIDE_A, { to: WIDE_B, hold: T_S5 - T_S4, roll: -0.025, rollTo: 0 });
    const giant = c.apparition(T_S4, {
      look: 'duotone',
      colorA: '#2A0E48',
      colorB: '#E9B452',
      at: [R.x - 0.35, 3.75, R.z - 3.35],
      height: 5.9,
      from: 'center',
      in: 0.4,
      hold: T_FINAL - T_S4 - 0.67,
      out: 0.25,
      scaleFrom: 0.9,
      opacity: 0.94,
      intensity: 0.92,
      feather: 1,
    });
    tl.call(() => {
      fx.haze(VIOLET, 0.8, 1.0);
      fx.post('saturation', 1.02, 0.2);
      fx.edgeGlow(GOLD, 0.22, 0.3);
      fx.key({ color: GOLD, intensity: 0.5, duration: 0.2 });
      fx.sfx('clash_standoff', { volume: 0.45, rate: 0.9 });
      fx.light([R.x - 0.4, 3.4, R.z - 2.6], { color: GOLD_HOT, intensity: 9, distance: 8, attack: 0.3, duration: 0.9 });
    }, [], T_S4);
    tl.fromTo(giant.glitch, { value: 0.35 }, { value: 0, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_S4);

    // the fighting-game cut-in on his eyes: the Stand awakens
    c.cutIn(T_CUTIN, {
      focus: [0.598, 0.318],
      zoom: 0.15,
      from: 'left',
      y: 0.71,
      height: 0.22,
      slant: 5,
      window: 0.42,
      windowX: 0.33,
      label: 'REQUIEM',
      sublabel: 'gold experience requiem',
      labelFont: 'display',
      colorA: '#2A0E48',
      colorB: GOLD,
      in: 0.1,
      hold: 0.32,
      out: 0.09,
      seed: 7,
    });
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.2 });
      fx.sfx('mythic_charge', { volume: 0.32, rate: 1.15, duration: 0.9 });
    }, [], T_CUTIN);

    // the Stand Arrow streaks in from the upper left
    let stopArrowTrail: ((fade?: number) => void) | null = null;
    tl.call(() => {
      arrow.position.copy(aStart); // before the ribbon primes, so it does not streak up from below the table
      stopArrowTrail = fx.trail(arrow, { color: GOLD_HOT, width: 0.08, length: 16, intensity: 1.4, offset: [0, -0.12, 0] });
      fx.sfx('card_whoosh', { volume: 0.55, rate: 1.7, delay: 0.05 });
    }, [], T_ARROW);
    tl.fromTo(
      arrow.position,
      { x: aStart.x, y: aStart.y, z: aStart.z },
      { x: aHang.x, y: aHang.y, z: aHang.z, duration: T_HANG - T_ARROW, ease: 'power4.out', immediateRender: false },
      T_ARROW,
    );

    // S5 — the arrow hangs, time thickens… then it pierces the golden silhouette
    c.shot(T_S5, ARROW_A, { to: ARROW_B, hold: T_S6 - T_S5 + 0.1, ease: 'sine.out' });
    c.ramp(T_HANG, 0.25, { in: 0.05, hold: 0.2, out: 0.12 });
    tl.fromTo(core.opacity, { value: 0 }, { value: 0.3, duration: 0.15, ease: 'power1.out', immediateRender: false }, T_S5);
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.85, rate: 0.72, pitchJitter: 0 });
      fx.light(aHang.clone().add(new THREE.Vector3(-0.3, 0.45, 0.7)), { color: GOLD_HOT, intensity: 6, duration: 0.3 });
      fx.post('chroma', 0.004, 0.1);
    }, [], T_HANG);
    tl.to(jig.rotation, { z: 0.035, duration: 0.014, ease: 'none', yoyo: true, repeat: 7 }, T_HANG);
    tl.to(jig.position, { x: 0.01, duration: 0.011, ease: 'none', yoyo: true, repeat: 9 }, T_HANG);
    tl.to(arrow.position, { x: aPierce.x, y: aPierce.y, z: aPierce.z, duration: T_REQ - T_PIERCE, ease: 'power3.in' }, T_PIERCE);
    tl.call(() => stopArrowTrail?.(0.12), [], T_REQ);
    tl.fromTo(arrowGlow, { value: 1.6 }, { value: 0.25, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_REQ);
    tl.to(arrow.position, { x: aSink.x, y: aSink.y, z: aSink.z, duration: 0.1, ease: 'power1.out' }, T_REQ);
    tl.to(arrow.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.1, ease: 'power2.in' }, T_REQ);
    tl.set(arrow, { visible: false }, T_REQ + 0.11);

    // REQUIEM: the arrow is in, the last echo is in — the golden silhouette blazes
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_aura', { volume: 0.95 });
      fx.sfx('clash_crack', { volume: 0.35, rate: 1.4 });
      fx.flash(GOLD_HOT, 0.16, 0.14);
      fx.light(glowAt, { color: GOLD, intensity: 10, duration: 0.5 });
      fx.shockwave(corePos, { color: GOLD_HOT, radius: 2.2, duration: 0.36, facing: 'camera', thickness: 0.04, intensity: 2.4 });
      fx.post('saturation', 1.05, 0.12);
      fx.post('chroma', 0, 0.2);
    }, [], T_REQ);
    tl.fromTo(core.opacity, { value: 1 }, { value: 0.55, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_REQ);

    // S6 — MUDA MUDA MUDA: the viewer is the enemy
    c.shot(T_S6, RUSH_A, { to: RUSH_B, hold: T_FINAL - T_S6, roll: -0.07, rollTo: 0.05, ease: 'power1.in' });
    // JoJo palette swap: behind the barrage the giant turns to a night-violet silhouette
    tl.set(giant.mesh.position, { x: R.x + 0.1, y: 2.15, z: R.z - 4.0 }, T_S6);
    tl.set(giant.colorB.value, { r: 0.34, g: 0.17, b: 0.62 }, T_S6);
    tl.set(giant.colorA.value, { r: 0.02, g: 0.0, b: 0.05 }, T_S6);
    tl.set(giant.intensity, { value: 0.8 }, T_S6);
    tl.to(giant.warp, { value: 0.45, duration: 0.2, ease: 'power2.out' }, T_S6);
    tl.set(rushOn, { v: true }, T_S6);
    tl.fromTo(rushAmt, { value: 0 }, { value: 1, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_S6);
    tl.to(rushAmt, { value: 0, duration: 0.1, ease: 'power2.in' }, T_RUSH_END);
    c.focusLines(T_S6 + 0.02, { color: GOLD_HOT, inner: 0.3, density: 1.15, opacity: 0.55, in: 0.05, hold: 0.7, out: 0.12 });
    c.letterbox(T_S6, 0.75, 0.12);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.25, rate: 1.4, duration: 0.8 });
      fx.edgeGlow(GOLD, 0.35, 0.1);
      fx.pedestalGlow(GOLD, 3.4, 0.1);
      fx.key({ color: GOLD_HOT, intensity: 1.0, duration: 0.1 });
    }, [], T_S6);
    // the clock behind whirls ever faster and contracts towards zero
    const contract = T_FINAL - T_S6;
    tl.to(ringA.scale, { x: 0.42, y: 0.42, duration: contract, ease: 'power2.in' }, T_S6);
    tl.to(ringB.scale, { x: 0.5, y: 0.5, duration: contract, ease: 'power2.in' }, T_S6);
    tl.to(ringC.scale, { x: 0.62, y: 0.62, duration: contract, ease: 'power2.in' }, T_S6);
    tl.to(hands.scale, { x: 0.6, y: 0.6, duration: contract, ease: 'power2.in' }, T_S6);
    tl.to(clk, { speed: 7, duration: contract, ease: 'power2.in' }, T_S6);
    tl.to(sw, { shrink: 0.84, duration: contract, ease: 'power2.in' }, T_S6);
    tl.to(dialInt, { value: 1.6, duration: contract, ease: 'power1.in' }, T_S6);

    // 無駄 slammed across the frame, one per beat of the barrage
    const MUDA = [
      [0.03, 0.2, 0.3, -12, 0.15, false],
      [0.14, 0.8, 0.27, 9, 0.17, true],
      [0.25, 0.27, 0.7, -5, 0.16, false],
      [0.36, 0.77, 0.69, 11, 0.18, true],
      [0.46, 0.5, 0.24, -3, 0.19, false],
    ] as const;
    for (const [dt, x, y, rot, size, pink] of MUDA) {
      c.stamp(T_S6 + dt, { text: '無駄', font: 'cjk', x, y, size, rotate: rot, color: pink ? PINK_SOFT : GOLD_HOT, enter: 'slam', hold: 0.15, out: 0.07 });
    }
    // every hit lands on the lens: a crack of light on the hit plane, a dull blow, a jolt of the frame
    const hitP = new THREE.Vector3();
    for (let k = 0; k < 11; k++) {
      const t = T_S6 + 0.03 + k * 0.062;
      tl.call(() => {
        const j = (k * 7 + 3) % FIST_N;
        rush.updateMatrixWorld();
        hitP.set(data.A[j * 4]!, data.A[j * 4 + 1]!, data.B[j * 4 + 2]! + 0.22).applyMatrix4(rush.matrixWorld);
        fx.burst({ count: 1, at: hitP, life: 0.12, size: 0.34, endScale: 0.1, color: GOLD_HOT, shape: 'star', intensity: 3, spin: 3 });
        fx.burst({
          count: 7,
          at: hitP,
          spread: 0.04,
          velocity: { radial: [1.5, 3.2] },
          life: [0.1, 0.18],
          size: [0.01, 0.02],
          color: [GOLD_HOT, PINK_SOFT],
          shape: 'spark',
          stretch: 0.04,
          intensity: 2.6,
        });
        fx.sfx('clash_hit', { volume: 0.26, rate: 1.15 + (k % 4) * 0.11, pan: k % 2 ? 0.35 : -0.35, duration: 0.14, pitchJitter: 0.04 });
        fx.shake(0.06);
      }, [], t);
    }
    tl.call(() => fx.light(corePos.clone().addScaledVector(normal, 1.2), { color: GOLD, intensity: 10, duration: 0.7, attack: 0.05 }), [], T_S6 + 0.02);

    // the last, huge fist winds up… «無駄ァ!»
    tl.fromTo(bigFist.scale, { x: 1e-4, y: 1e-4, z: 1e-4 }, { x: 1.9, y: 1.9, z: 1.9, duration: 0.08, ease: 'back.out(2)', immediateRender: false }, T_BIG);
    tl.fromTo(bigFist.position, { z: 0.2 }, { z: -0.05, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_BIG);
    tl.fromTo(bigFist.rotation, { z: 0.25 }, { z: -0.08, duration: 0.18, ease: 'power2.inOut', immediateRender: false }, T_BIG);
    tl.to(bigFist.position, { z: 1.78, duration: T_FINAL - T_BIG - 0.13, ease: 'power3.in' }, T_BIG + 0.1);
    tl.to(bigFist.scale, { z: 2.4, duration: T_FINAL - T_BIG - 0.13, ease: 'power3.in' }, T_BIG + 0.1);
    tl.fromTo(bigHeat, { value: 0.95 }, { value: 1.12, duration: T_FINAL - T_BIG, ease: 'power2.in', immediateRender: false }, T_BIG);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.6, rate: 0.85 }), [], T_BIG + 0.06);
    // slam lands at T_FINAL − 0.08, holds through the impact freeze, gone by the cut (never over the hero shot)
    const mudaFinal = c.stamp(T_FINAL - 0.22, { text: '無駄ァ!', font: 'cjk', x: 0.5, y: 0.52, size: 0.3, rotate: -6, color: '#FFF1C8', enter: 'slam', hold: 0.06, out: 0.03 });
    // the impact frame: a negative flash on the fist that hits the lens
    tl.call(() => {
      fx.sfx('mythic_punch', { volume: 0.9 });
      fx.hitStop(0.11, 0.04);
      fx.shake(0.4);
      // a two-frame negative (the manga impact panel), in real time so the hit-stop cannot stretch it
      const inv = fx.vfx.rm.post.invert;
      fx.timeline().to(inv, { value: 0.85, duration: 0.015, ease: 'none' }).to(inv, { value: 0, duration: 0.05, ease: 'power2.out' }, 0.05);
      // on the negative the lettering turns to black ink (cream on near-white was unreadable)
      fx.timeline()
        .set(mudaFinal, { color: '#1A0E07', textShadow: 'none' }, 0)
        .set(mudaFinal, { color: '#FFF1C8', textShadow: '0 0 30px rgba(0,0,0,0.5)' }, 0.1);
    }, [], T_FINAL - 0.025);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S7 — the real slab is finally allowed to arrive
    c.shot(T_FINAL, HERO_A, { to: HERO_B, hold: T_HERO - T_FINAL + 0.25, roll: 0.05, rollTo: 0, ease: 'power2.out' });
    c.move(T_HERO + 0.25, SHOT.mythic(), T_SETTLE - T_HERO - 0.2, 'power2.inOut');
    c.letterbox(T_FINAL, 1, 0.2);
    tl.set(rush, { visible: false }, T_FINAL);
    tl.set(rushOn, { v: false }, T_FINAL);

    // collapse of the clock into the slab, hands at zero
    tl.to(clock.scale, { x: 0.04, y: 0.04, duration: 0.14, ease: 'power3.in' }, T_FINAL - 0.12);
    tl.to(dialOp, { value: 0, duration: 0.08 }, T_FINAL - 0.05);
    tl.to(handMat.opacity, { value: 0, duration: 0.08 }, T_FINAL - 0.05);
    tl.set(clock, { visible: false }, T_FINAL + 0.06);

    // the swarm: time flows forward again — they turn round and scatter; one flies to the brooch spot
    tl.call(() => void (sw.rev = false), [], T_FINAL);
    tl.to(sw, { scatter: 1, duration: 0.24, ease: 'power1.out' }, T_FINAL);
    tl.to(sw, { land: 1, duration: 0.13, ease: 'power2.inOut' }, T_FINAL + 0.02);
    tl.call(() => {
      fx.burst({ count: 1, at: brooch, life: 0.18, size: 0.34, endScale: 0, color: PINK_SOFT, shape: 'star', intensity: 3, spin: 2.5 });
      fx.burst({ count: 1, at: brooch, life: 0.14, size: 0.16, endScale: 0, color: GOLD_HOT, shape: 'star', intensity: 3.4, spin: -4 });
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

    reveal(ctx, tl, T_FINAL);
    c.lightsUp(T_FINAL, { ambience: 0.26, exposure: 0.94, key: 0.95, duration: 0.3 });
    tl.call(() => {
      fx.sfx('mythic_timestop', { volume: 0.9, offset: 0.96, duration: 0.16, pitchJitter: 0 });
      fx.sfx('rarity_rare', { volume: 0.5, rate: 1.5, pitchJitter: 0 });
      fx.fov(3.5);
      fx.light(glowAt, { color: GOLD, intensity: 7, duration: 0.5 });
      fx.shockwave(corePos, { color: GOLD, radius: 2.7, duration: 0.45, facing: 'camera', thickness: 0.03, intensity: 1.4 });
      fx.shockwave(discTop, { color: PINK, radius: 2.4, duration: 0.6, facing: 'y', thickness: 0.05, intensity: 1.6 });
      fx.post('saturation', 1.12, 0.25);
      fx.post('chroma', 0, 0.3);
      fx.post('edgeGlow', 0.1, 0.3);
      fx.key({ color: '#FFE2A6', intensity: 0.95, angle: 0.26, duration: 0.3, aim: P });
      fx.pedestalGlow(GOLD, 3.2, 0.2);
      fx.pedestalKick(8, 1.0);
      slab.pulse(3.4, 0.9);
      // the golden silhouette leaves the slab as an expanding afterimage
      core.opacity.value = 0.7;
      fx.tween(core.opacity, { value: 0, duration: 0.26, ease: 'power2.out' });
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
      // Gold Experience gives life: petals bloom outwards from the slab's edges (il vento d'oro)
      fx.burst({
        count: 46,
        at: R,
        ring: { radius: [0.75, 1.0], axis: 'z' },
        spread: [0.05, 0.25, 0.2],
        velocity: { radial: [0.8, 2.2], dir: [0.4, 1, 0], cone: 0.8, speed: [0.3, 0.9] },
        life: [0.9, 1.25],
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
        fx.jolt(s.group, { height: 0.06, tilt: 0.05, duration: 0.45, delay: 0.04 + d * 0.025 });
      }
    }, [], T_FINAL);
    tl.fromTo(slab.body.position, { y: 0.1 }, { y: 0, duration: 0.1, ease: 'power2.in', immediateRender: false }, T_FINAL);
    squash(ctx, tl, T_FINAL + 0.1, 0.06, 0.3);

    c.heroFrame(T_HERO, { color: GOLD, flare: false });
    // heroFrame's stock screen flash (0.22 × gain 3) on top of the landing burst 0.12 s earlier washed the whole
    // frame milky for ~0.3 s: keep the beat, at under half the strength (same instant, scheduled after → overrides)
    // same for its 0.75 edge-glow peak (the rim of the frame went grey-gold): a softer peak, the stock decay to 0.18
    // (fx.post kills heroFrame's own edge-glow tweens before starting its own)
    tl.call(() => {
      fx.flash('#FFF4E0', 0.09, 0.22);
      fx.post('edgeGlow', 0.4, 0.08);
    }, [], T_HERO);
    tl.call(() => void fx.post('edgeGlow', 0.18, 0.9), [], T_HERO + 0.12);
    c.flare(T_HERO, slabPoint(ctx, 0, 0.84, 0.12, new THREE.Vector3()), { color: '#FFE2B0', width: 7, height: 0.45, in: 0.05, out: 0.85, peak: 0.85 });

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default requiemLoop;
