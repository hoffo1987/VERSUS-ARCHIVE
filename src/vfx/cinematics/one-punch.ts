import * as THREE from 'three/webgpu';
import { float, vec3, uv, uniform, color, abs, floor, fract, hash, length, smoothstep, step, mix, sin, positionLocal } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash, slabPoint, mixHex } from '../choreo';

/**
 * UN PUGNO. BASTA. — Saitama (One-Punch Man). ~2.66 s (+0.45 s director prelude).
 *
 * The director's prelude promises an apocalypse (mythic alarm, the vault goes dark)… and then:
 * 0.00  *click*. Somebody just switches the lights on — a fluorescent stutter, plain white light,
 *       a locked-off static camera. The slab drops 3 cm onto the pedestal like a parcel, its white
 *       hero cape unfurling behind it and flopping down on landing: one tiny dust puff, a polite
 *       card_place. Nothing else.
 * 0.60  A lone breeze stirs the cape in the silence (the faintest whoosh). Hold. (Awkward.)
 * 1.06  Serious mode: the air goes dead still, the room snaps dark, a crash zoom onto the portrait,
 *       faint manga focus lines converge on the red glove, the slab leans back a hair, a red-gold
 *       knuckle glint.
 * 1.30  ONE PUNCH. The cape whips back taut (frozen mid-snap in the impact frame: a few frames of B&W
 *       negative ripped by speed lines, then a gold-white flash) inside a 0.13 s hit-stop under a
 *       violent shake; speed lines and stretched sparks blast straight at the lens. Then the camera is
 *       blown back to a wide shot as a single gigantic red-gold ring sweeps the whole table: every slab
 *       on it bounces in the order the wave reaches it (clatter), dust and grit are blown off the
 *       travertine, embers rain down, the cape flaps in the gale.
 * 1.52  The room quietly returns to plain office lighting; the gale dies, the cape sinks back.
 * 1.94  Hard cut back to the slab, which has barely moved, cape hanging limp. Deadpan.
 * 2.03  A manga balloon pops out of it: «OK.» (meanwhile the cape rolls away behind the slab).
 * 2.28  *ting* — the bald-head shine (a crisp four-point sparkle) as the balloon vanishes.
 *       Settle by 2.62: from 2.31 on, nothing but the slab (and that sparkle on the head).
 * (Real time runs ~0.13 s longer than the timeline because of the hit-stop.)
 */

type FU = THREE.UniformNode<'float', number>;

const GOLD = '#FFD21F';
const RED = '#D7262E';
const HOT = '#FFF4E0';
const PLAIN_LIGHT = '#FFF1DE';
const DULL = '#7E786E';
const DUST = '#B9B09F';
const DUST_DARK = '#7B7468';
const GRIT = '#E4DCCB';
const GLINT = mixHex(RED, GOLD, 0.55);
const CAPE = '#F3EFE6';
const PAPER = '#F7F3EA';
const INK = '#16171A';

/* camera — every pose that frames the slab looks down on it by >= 15°: the tilted-back glass
   then mirrors the dark table instead of the bright room, so the white portrait stays readable. */
const PLAIN: CameraPose = { position: [0, 3.15, 5.5], target: [0, 1.22, -0.55], fov: 35 };
const CRASH: CameraPose = { position: [0, 2.65, 2.83], target: [-0.04, 1.28, -0.55], fov: 34 };
const BLOWN: CameraPose = { position: [0, 4.5, 9.0], target: [0, 0.65, -0.45], fov: 50 };
const DEADPAN: CameraPose = { position: [0, 2.85, 4.3], target: [0, 1.3, -0.55], fov: 35 };
const CRASH_POS = new THREE.Vector3(...CRASH.position);

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_DROP = 0.22;
const T_LAND = 0.42;
/** The lone breeze of the awkward silence. */
const T_BREEZE = 0.6;
const T_WIND = 1.06;
const T_GLINT = 1.16;
const T_PUNCH = 1.3;
/** First instant after the hit-stop (the master timeline crawls at 3 % during the freeze). */
const T_AFTER = 1.302;
const T_PLAIN = 1.52;
const T_CUT = 1.94;
const T_OK = 2.03;
const T_CAPE_OFF = 2.1;
const T_OK_OUT = 2.25;
const T_TING = 2.28;
const T_SETTLE = 2.46;

/* Saitama's portrait, slab-local coordinates (x, y on the face) */
const FIST = [-0.2, -0.2] as const;
const KNUCKLE = [-0.15, -0.1] as const;
const HEAD = [0.05, 0.29] as const;

/* the table-wide shockwave: expansion law shared by the ring, the jolts and the dust */
const RING_R = 13;
const RING_DUR = 1.1;
const RING_EASE = 'power1.out';
/** Seconds for the (quadratic ease-out) ring of radius RING_R to reach distance d. */
const ringArrival = (d: number): number => RING_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / RING_R)));
/** "Plain office lighting": room lights on, no drama — low enough that the white portrait never blows out. */
const KEY_PLAIN = 0.5;
const AMB_PLAIN = 0.5;

const UP = new THREE.Vector3(0, 1, 0);
/** Orientation of the DEADPAN camera: the «OK.» balloon faces it exactly, whatever shake is left. */
const DEADPAN_Q = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().lookAt(new THREE.Vector3(...DEADPAN.position), new THREE.Vector3(...DEADPAN.target), UP),
);

/* ── manga speed lines: an open cone of streaks, apex on the fist, mouth at the lens ─────────
   Each angular cell may hold one line spanning v ∈ [tail, head] (v = 0 apex, 1 mouth), jittered
   per line. Animating `tail` 1→0 draws converging focus lines; 0→1.4 makes them fly past the
   camera. Kept visible (inten 0 = invisible, additive) so its pipeline compiles up front.     */
interface SpeedCone {
  mesh: THREE.Mesh;
  head: FU;
  tail: FU;
  inten: FU;
}

function makeSpeedCone(fx: FxScope, o: { length: number; radius: number; lines: number; seed: number; density: number }): SpeedCone {
  const head = uniform(1.3);
  const tail = uniform(0);
  const inten = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const u = uv().x.mul(o.lines);
  const v = uv().y;
  const cell = floor(u);
  const h1 = hash(cell.add(o.seed));
  const h2 = hash(cell.add(o.seed + 101));
  const h3 = hash(cell.add(o.seed + 257));
  const exists = step(1 - o.density, h1);
  const halfW = h2.mul(0.2).add(0.05);
  const line = smoothstep(halfW, halfW.mul(0.2), abs(fract(u).sub(0.5)));
  const t0 = tail.add(h3.mul(0.3));
  const t1 = head.sub(h2.mul(0.25));
  const along = smoothstep(t0, t0.add(0.05), v).mul(smoothstep(t1, t1.sub(0.1), v));
  const apex = smoothstep(0.02, 0.14, v);
  const tint = mix(color(RED), color(GOLD), h3.mul(1.5).min(1.0));
  mat.colorNode = tint.add(vec3(1, 1, 1).mul(line.pow(4.0).mul(0.6))).mul(inten);
  mat.opacityNode = line.mul(along).mul(exists).mul(apex).min(1.0);
  const geo = new THREE.CylinderGeometry(o.radius, 0.03, o.length, 128, 1, true);
  geo.translate(0, o.length / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, head, tail, inten };
}

const _dir = new THREE.Vector3();
function aimCone(cone: SpeedCone, from: THREE.Vector3, to: THREE.Vector3): void {
  cone.mesh.position.copy(from);
  _dir.subVectors(to, from).normalize();
  cone.mesh.quaternion.setFromUnitVectors(UP, _dir);
}

/**
 * Dust and grit blown off the table top by the ring: points sampled on a band of radius `r`
 * around `c`, clipped to the table, pushed radially just above the surface.
 */
function tableDust(fx: FxScope, c: THREE.Vector3, r: number, n: number, delay: number): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const rr = r + (Math.random() - 0.5) * 1.2;
    const x = c.x + Math.cos(a) * rr;
    const z = c.z + Math.sin(a) * rr;
    if (Math.abs(x) > 8.3 || z < -3.4 || z > 2.85) continue;
    const dir = [Math.cos(a), 0.1, Math.sin(a)] as const;
    const d = delay + Math.random() * 0.04;
    fx.burst({
      count: 3,
      at: [x, 0.09, z],
      spread: [0.25, 0.02, 0.25],
      velocity: { dir, cone: 0.3, speed: [2.5, 6] },
      life: [0.45, 0.85],
      size: [0.2, 0.42],
      endScale: 2.3,
      color: [DUST, DUST_DARK, DUST_DARK],
      drag: 3,
      gravity: 0.25,
      shape: 'smoke',
      blend: 'alpha',
      intensity: 0.62,
      delay: d,
    });
    fx.burst({
      count: 2,
      at: [x, 0.07, z],
      spread: [0.2, 0.01, 0.2],
      velocity: { dir, cone: 0.15, speed: [6, 11] },
      life: [0.25, 0.5],
      size: [0.045, 0.075],
      color: GRIT,
      drag: 2.5,
      gravity: 2,
      shape: 'dot',
      stretch: 0.05,
      blend: 'alpha',
      intensity: 0.85,
      delay: d,
    });
  }
}

/* ── the table-wide ring: a crisp gold core inside a red halo, no interior fill ─────────── */
interface TableRing {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

function makeTableRing(fx: FxScope, radius: number): TableRing {
  const prog = uniform(0);
  const inten = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const r = length(uv().sub(0.5)).mul(2.0);
  const d = r.sub(prog);
  const ad = abs(d);
  const core = smoothstep(0.0055, 0.0, ad);
  const halo = smoothstep(0.035, 0.0, ad).mul(0.55);
  const wake = smoothstep(-0.07, 0.0, d).mul(step(d, 0.0)).mul(0.12);
  const life = float(1).sub(prog).pow(0.7).mul(smoothstep(0.0, 0.03, prog));
  mat.colorNode = color(GOLD)
    .mul(core)
    .add(vec3(1, 1, 1).mul(core.mul(0.6)))
    .add(color(RED).mul(halo.add(wake)))
    .mul(inten);
  mat.opacityNode = core.add(halo).add(wake).mul(life).mul(step(r, 1.0)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, prog, inten };
}

/* ── the bald-head shine: a crisp four-point anime sparkle (plus faint diagonals) ───────── */
interface Glint {
  group: THREE.Group;
  mesh: THREE.Mesh;
  inten: FU;
}

function makeGlint(fx: FxScope): Glint {
  const inten = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const ax = abs(q.x);
  const ay = abs(q.y);
  const r = length(q);
  const rays = smoothstep(0.035, 0.0, ay)
    .mul(float(1).sub(ax).max(0.0).pow(2.4))
    .max(smoothstep(0.035, 0.0, ax).mul(float(1).sub(ay).max(0.0).pow(2.4)));
  const d1 = abs(q.x.sub(q.y)).mul(0.7071);
  const d2 = abs(q.x.add(q.y)).mul(0.7071);
  const diag = smoothstep(0.022, 0.0, d1)
    .max(smoothstep(0.022, 0.0, d2))
    .mul(float(1).sub(r.mul(2.2)).max(0.0).pow(2.0))
    .mul(0.55);
  const core = smoothstep(0.14, 0.0, r);
  mat.colorNode = color('#FFF7E2').mul(inten);
  mat.opacityNode = rays.add(diag).add(core).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  mesh.scale.set(0.01, 0.01, 1);
  const group = new THREE.Group();
  group.add(mesh);
  fx.add(group);
  return { group, mesh, inten };
}

/* ── Saitama's white hero cape, hung behind the slab ───────────────────────────────────────
   A plane displaced in TSL, laid out in slab-BODY space (the mesh copies slab.body's world matrix
   every frame, so it follows drop, squash, wind-up and jab). Its top edge is narrower than the
   slab and sits 0.2 below its top, so the "shoulders" stay hidden and the cloth only shows where
   it flares out at the sides and below. `len` 0 rolls it up to a zero-area line behind the slab:
   that is how it waits (invisible, but drawn, so its lit pipeline compiles during the director's
   prelude instead of hitching at the reveal) and how it leaves before the final beat.          */
interface Cape {
  mesh: THREE.Mesh;
  /** Cloth clock (advanced by scaled dt: it freezes with the hit-stop). */
  time: FU;
  /** Idle flutter 0..1. */
  wind: FU;
  /** Gale streaming it back (and flapping) 0..1. */
  blow: FU;
  /** 0 rolled up behind the slab … 1 hanging full length. */
  len: FU;
}

const CAPE_TOP = 0.6;
const CAPE_Z = -0.085;
/* hem ~ at the slab's bottom edge: the cloth shows as flared, fluttering wings, never as a stand on the pedestal */
const CAPE_LEN = 1.4;
const CAPE_TOP_W = 0.84;
const CAPE_HEM_W = 1.32;

function makeCape(fx: FxScope): Cape {
  const time = uniform(0);
  const wind = uniform(0);
  const blow = uniform(0);
  const len = uniform(0);
  const tint = uniform(new THREE.Color(CAPE));
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.92, metalness: 0 }));
  const s = float(0.5).sub(positionLocal.y); // 0 shoulders … 1 hem
  const xr = positionLocal.x; // -0.5 … 0.5
  const amp = s.pow(1.4);
  const ph = s.mul(6.2).sub(time.mul(5.4)).add(xr.mul(2.6));
  const ripple = sin(ph).mul(0.16).add(sin(s.mul(11.0).sub(time.mul(8.7)).add(xr.mul(5.1))).mul(0.06));
  const flap = sin(s.mul(19.0).sub(time.mul(31.0)).add(xr.mul(3.3)));
  const flutter = wind.add(blow).min(1.0);
  // vertical drape folds fanning out from the shoulders (always there; the breeze slides them sideways)
  const fold = sin(
    xr
      .mul(Math.PI * 11)
      .add(0.7)
      .add(sin(s.mul(4.0).sub(time.mul(3.1))).mul(wind).mul(0.9))
      .add(flap.mul(blow).mul(0.5)),
  );
  const width = mix(float(CAPE_TOP_W), mix(float(CAPE_TOP_W), float(CAPE_HEM_W), s.pow(0.75)), len);
  const sway = sin(s.mul(3.1).sub(time.mul(3.3))).mul(wind).mul(amp).mul(0.18);
  // wavy side edges (the front camera only sees x/y): they breathe in and out, gently even in still air
  const edge = xr
    .mul(2.0)
    .mul(s)
    .mul(sin(s.mul(7.5).add(0.6)).mul(0.025).add(sin(s.mul(8.0).sub(time.mul(4.2)).add(xr.mul(3.0))).mul(flutter).mul(0.05)));
  // scalloped hem: the drape folds plus a wave running along it in the wind
  const hem = s.mul(s).mul(fold.mul(0.035).add(sin(xr.mul(10.0).sub(time.mul(4.0))).mul(flutter.mul(0.05).add(0.012))));
  // every offset from the shoulder line scales with `len`, so len 0 collapses to a line (zero area)
  const dy = s.mul(-CAPE_LEN).add(blow.mul(s.pow(1.2)).mul(CAPE_LEN * 0.85)).add(hem);
  const dz = s
    .mul(-0.05)
    .sub(s.mul(s).mul(0.25)) // bowed backwards, away from the slab
    .add(fold.mul(s).mul(0.012))
    .add(ripple.mul(wind).mul(amp))
    .sub(blow.mul(s).mul(CAPE_LEN * 0.8))
    .add(flap.mul(blow).mul(amp).mul(0.1));
  mat.positionNode = vec3(xr.mul(width).add(sway.add(edge).mul(len)), dy.mul(len).add(CAPE_TOP), dz.mul(len).add(CAPE_Z));
  // fake fold shading riding the same waves (the plane keeps its flat normal)
  const shade = float(0.86)
    .add(fold.mul(s.mul(0.65).add(0.35)).mul(0.13))
    .add(sin(ph.add(1.3)).mul(flutter).mul(0.1))
    .add(flap.mul(blow).mul(amp).mul(0.06))
    .sub(s.mul(0.06));
  mat.colorNode = tint.mul(shade);
  // emissive lift: white cloth, not grey, under the grazing key light of the dim vault
  mat.emissiveNode = tint.mul(shade).mul(0.28);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 12, 24), mat);
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, time, wind, blow, len };
}

/* ── the deadpan «OK.» manga balloon: canvas lettering drawn once, popped from its tail tip ── */
const OK_FONT = (px: number): string => `700 ${px}px Oswald, "Arial Black", Impact, sans-serif`;
if (typeof document !== 'undefined' && document.fonts) void document.fonts.load(OK_FONT(160), 'OK.').catch(() => undefined);
const OK_CW = 512;
const OK_CH = 320;
/** World size of the balloon plane. */
const OK_W = 0.8;
const OK_H = (OK_W * OK_CH) / OK_CW;
/** Tail tip on the canvas (px) and on the plane (world, from its centre). */
const OK_TIP_PX = [30, 300] as const;
const OK_TIP = [(OK_TIP_PX[0] / OK_CW - 0.5) * OK_W, (0.5 - OK_TIP_PX[1] / OK_CH) * OK_H] as const;
/** Where the tail tip lands, camera-right of the bald head: right on the slab's edge. */
const OK_TIP_RIGHT = 0.47;

function drawBalloon(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, OK_CW, OK_CH);
  c.lineJoin = 'round';
  c.lineWidth = 14;
  c.strokeStyle = INK;
  c.fillStyle = PAPER;
  const tail = (): void => {
    c.beginPath();
    c.moveTo(180, 194);
    c.quadraticCurveTo(112, 262, OK_TIP_PX[0], OK_TIP_PX[1]);
    c.quadraticCurveTo(140, 272, 238, 222);
    c.closePath();
  };
  const body = (): void => {
    c.beginPath();
    c.ellipse(306, 142, 184, 112, -0.05, 0, Math.PI * 2);
  };
  // ink both outlines, then paper both fills: one balloon with a single outer keyline
  tail();
  c.stroke();
  body();
  c.stroke();
  tail();
  c.fill();
  body();
  c.fill();
  let size = 170;
  c.font = OK_FONT(size);
  const w = c.measureText('OK.').width;
  if (w > 250) size = Math.floor((size * 250) / w);
  c.font = OK_FONT(size);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = INK;
  c.fillText('OK.', 304, 150);
}

interface Balloon {
  /** Placed + oriented at its line. */
  anchor: THREE.Group;
  /** Scale / wobble around the tail tip. */
  pop: THREE.Group;
}

function makeBalloon(fx: FxScope): Balloon {
  const canvas = document.createElement('canvas');
  canvas.width = OK_CW;
  canvas.height = OK_CH;
  drawBalloon(canvas);
  const tex = fx.track(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (document.fonts && !document.fonts.check(OK_FONT(160), 'OK.')) {
    void document.fonts
      .load(OK_FONT(160), 'OK.')
      .then(() => {
        if (fx.isDisposed) return;
        drawBalloon(canvas);
        tex.needsUpdate = true;
      })
      .catch(() => undefined);
  }
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  mat.map = tex;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(OK_W, OK_H), mat);
  mesh.position.set(-OK_TIP[0], -OK_TIP[1], 0);
  mesh.renderOrder = 38;
  mesh.frustumCulled = false;
  // sub-pixel but drawn from the first frame: the pipeline compiles during the prelude
  const pop = new THREE.Group();
  pop.scale.set(0.001, 0.001, 1);
  pop.add(mesh);
  const anchor = new THREE.Group();
  anchor.add(pop);
  fx.add(anchor);
  return { anchor, pop };
}

const _right = new THREE.Vector3();
const _fwd = new THREE.Vector3();

const onePunch: CinematicDef = {
  id: 'one-punch',
  title: 'UN PUGNO. BASTA.',
  subtitle: 'Saitama — Pugno Normale. Niente di speciale.',
  owner: 'saitama',
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const punchKey = character.vfx.sfxKey || 'mythic_punch';
    const fist = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const tableC = new THREE.Vector3(pedestalTop.x, 0.07, pedestalTop.z);

    const focus = makeSpeedCone(fx, { length: 3.0, radius: 2.4, lines: 84, seed: 7, density: 0.55 });
    const blast = makeSpeedCone(fx, { length: 3.1, radius: 2.7, lines: 120, seed: 31, density: 0.72 });
    const ring = makeTableRing(fx, RING_R);
    const glint = makeGlint(fx);
    const cape = makeCape(fx);
    const ok = makeBalloon(fx);
    ring.mesh.position.copy(tableC);
    ok.anchor.position.copy(pedestalTop);

    // the cape rides slab.body (zero allocations: one scratch matrix)
    const capeInv = new THREE.Matrix4();
    const followCape = (): void => {
      fx.root.updateWorldMatrix(true, false);
      slab.body.updateWorldMatrix(true, false);
      capeInv.copy(fx.root.matrixWorld).invert();
      cape.mesh.matrix.multiplyMatrices(capeInv, slab.body.matrixWorld);
      cape.mesh.matrixWorldNeedsUpdate = true;
    };
    followCape();
    fx.onUpdate((dt) => {
      cape.time.value += dt;
      followCape();
    });

    /* ── BEAT 1 · anticlimax ─────────────────────────────────────────────── */

    // *click* — the lights just come on, fluorescent-tube style
    tl.call(() => {
      rig.breathing = 0;
      rig.parallax = 0;
      fx.sfx('ui_click', { volume: 0.6, rate: 0.9 });
      fx.ambience(AMB_PLAIN, 0.04);
      fx.key({ color: PLAIN_LIGHT, intensity: KEY_PLAIN, angle: 0.3, duration: 0.05 });
      fx.post('vignette', 0.7, 0.06);
      fx.post('saturation', 1.0, 0.06);
      fx.pedestalGlow(DULL, 0.5, 0.15);
      void fx.cameraTo(PLAIN, { duration: 0.6, ease: 'power2.out' });
    }, [], 0);
    tl.call(() => fx.ambience(0.2, 0.02), [], 0.07);
    tl.call(() => fx.ambience(AMB_PLAIN, 0.03), [], 0.11);

    // the slab just… arrives
    reveal(ctx, tl, T_DROP);
    enterFrom(ctx, tl, T_DROP, { offset: [0, 0.3, 0], duration: T_LAND - T_DROP, ease: 'power2.in' });
    squash(ctx, tl, T_LAND, 0.05, 0.26);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.32 });
      tmp.copy(pedestalTop).setY(pedestalTop.y + 0.03);
      fx.burst({
        count: 9,
        at: tmp,
        ring: { radius: [0.15, 0.4] },
        velocity: { radial: [0.4, 0.9], dir: [0, 1, 0], cone: 0.4, speed: [0.05, 0.2] },
        life: [0.7, 1.1],
        size: [0.1, 0.2],
        endScale: 2.4,
        color: [DUST, DUST_DARK],
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.4,
      });
    }, [], T_LAND);

    // the cape unfurls as the parcel drops, trailing up a touch, then flops down on landing
    tl.set(cape.blow, { value: 0.32 }, T_DROP);
    tl.set(cape.wind, { value: 0.45 }, T_DROP);
    tl.fromTo(cape.len, { value: 0 }, { value: 1, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_DROP);
    tl.to(cape.blow, { value: 0, duration: 0.34, ease: 'back.out(2.2)' }, T_LAND);
    tl.to(cape.wind, { value: 0.12, duration: 0.3, ease: 'power2.out' }, T_LAND);

    // …and in the awkward silence, a lone breeze stirs it (classic hero-in-the-wind shot, minus the hero part)
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.16, rate: 0.5 }), [], T_BREEZE);
    tl.to(cape.wind, { value: 0.85, duration: 0.24, ease: 'sine.inOut' }, T_BREEZE);
    tl.to(cape.wind, { value: 0.25, duration: 0.22, ease: 'sine.inOut' }, T_BREEZE + 0.24);

    /* ── BEAT 2 · serious mode ───────────────────────────────────────────── */

    tl.call(() => {
      fx.ambience(0.16, 0.14);
      fx.post('vignette', 1.0, 0.14);
      fx.key({ color: mixHex(GOLD, PLAIN_LIGHT, 0.5), intensity: 0.8, angle: 0.2, duration: 0.14 });
      void fx.cameraTo(CRASH, { duration: 0.2, ease: 'expo.out' });
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.75 });
      slabPoint(ctx, FIST[0], FIST[1], 0.1, fist);
      aimCone(focus, fist, CRASH_POS);
    }, [], T_WIND);
    tl.fromTo(focus.tail, { value: 1.2 }, { value: 0.36, duration: 0.2, ease: 'power3.out', immediateRender: false }, T_WIND);
    tl.fromTo(focus.inten, { value: 0 }, { value: 1.7, duration: 0.08, ease: 'none', immediateRender: false }, T_WIND);
    tl.to(focus.inten, { value: 0, duration: 0.05, ease: 'none' }, T_PUNCH - 0.05);
    // serious mode: the air goes dead still
    tl.to(cape.wind, { value: 0.03, duration: 0.12, ease: 'power2.out' }, T_WIND);
    // wind-up: the slab leans back a hair, the glove side twisting away
    tl.to(slab.body.rotation, { x: -0.03, y: -0.07, duration: 0.2, ease: 'power2.out' }, T_WIND);
    tl.to(slab.body.position, { z: -0.08, duration: 0.2, ease: 'power2.out' }, T_WIND);
    // knuckle glint
    tl.call(() => {
      slabPoint(ctx, KNUCKLE[0], KNUCKLE[1], 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.22, endScale: 0.2, color: GLINT, shape: 'star', intensity: 2.4, spin: 3 });
      fx.sfx('ui_hover', { volume: 0.9, rate: 0.6 });
    }, [], T_GLINT);

    /* ── BEAT 3 · ONE PUNCH ──────────────────────────────────────────────── */

    // the jab — the slab itself barely moves; its own wind whips the cape back (frozen by the hit-stop at ~98 %)
    tl.to(cape.blow, { value: 1, duration: 0.05, ease: 'expo.out' }, T_PUNCH - 0.03);
    tl.set(cape.wind, { value: 0.6 }, T_PUNCH - 0.03);
    tl.to(slab.body.rotation, { x: 0.05, y: 0.04, duration: 0.035, ease: 'power4.out' }, T_PUNCH - 0.035);
    tl.to(slab.body.position, { z: 0.14, duration: 0.035, ease: 'power4.out' }, T_PUNCH - 0.035);

    tl.call(() => {
      fx.sfx(punchKey, { volume: 1 });
      fx.hitStop(0.13, 0.03);
      // impact frame: B&W negative for two frames, then a gold-white flash (real time, not slowed)
      fx.post('invert', 1, 0.001, 'none');
      fx.post('saturation', 0, 0.001, 'none');
      const rt = fx.timeline();
      rt.call(() => {
        fx.post('invert', 0, 0.001, 'none');
        fx.post('saturation', 1.1, 0.25);
        fx.flash(HOT, 0.22, 0.1);
        blast.inten.value = 1.5;
      }, [], 0.055);
      fx.shake(1);
      fx.fov(-3);
      fx.post('chroma', 0.016, 0.02);

      slabPoint(ctx, FIST[0], FIST[1], 0.1, fist);
      toCam.copy(fx.camera.position);
      aimCone(blast, fist, toCam);
      blast.tail.value = 0;
      blast.inten.value = 3.4;
      toCam.sub(fist).normalize();

      fx.light(fist, { color: GOLD, intensity: 70, duration: 0.75, distance: 12 });
      fx.light(tableC, { color: RED, intensity: 50, duration: 1.0, distance: 18 });
      fx.ambience(1.15, 0.03);
      fx.key({ color: GOLD, intensity: 2.0, angle: 0.5, duration: 0.03 });
      fx.pedestalGlow(RED, 6, 0.03);
      fx.pedestalKick(40, 2);
      fx.haze(GOLD, 1.3, 0.9);
      slab.pulse(5, 0.7);
      slab.sweep(0.35, 2.4);
      // forward cone of stretched sparks straight at the lens
      fx.burst({
        count: 80,
        at: fist,
        spread: 0.05,
        velocity: { dir: toCam, cone: 0.55, speed: [8, 18] },
        life: [0.14, 0.32],
        size: [0.02, 0.045],
        color: [GOLD, HOT, RED],
        drag: 1.2,
        shape: 'spark',
        stretch: 0.08,
        hot: 1,
        intensity: 3.5,
      });
      fx.burst({
        count: 40,
        at: fist,
        spread: 0.05,
        velocity: { dir: toCam, cone: Math.PI * 0.5, speed: [3, 8] },
        life: [0.2, 0.45],
        size: [0.025, 0.05],
        color: [GOLD, RED],
        drag: 2.5,
        gravity: 3,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.8,
        intensity: 3,
      });
    }, [], T_PUNCH);

    // speed lines: frozen during the hit-stop, then they fly past the camera
    tl.to(blast.tail, { value: 1.45, duration: 0.26, ease: 'power2.in' }, T_AFTER);
    tl.to(blast.inten, { value: 0, duration: 0.1, ease: 'power1.in' }, T_AFTER + 0.12);

    // after the freeze: blown back, the ring sweeps the table, everything on it bounces
    tl.call(() => {
      void fx.cameraTo(BLOWN, { duration: 0.65, ease: 'expo.out' });
      fx.fov(12);
      fx.post('chroma', 0, 0.5);
      fx.sphere(fist, { mode: 'shell', radius: 3.0, duration: 0.3, color: GOLD, intensity: 0.55 });
      fx.sfx('mythic_rumble', { volume: 0.55 });
      fx.sfx('card_place', { volume: 0.45, rate: 0.9, delay: 0.4 });
      fx.sfx('card_place', { volume: 0.4, rate: 1.05, delay: 0.55 });

      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - tableC.x, p.z - tableC.z);
        const delay = ringArrival(d);
        fx.jolt(s.group, { height: 0.95 + Math.random() * 0.35, tilt: 0.6, duration: 0.7, delay });
        fx.burst({
          count: 10,
          at: [p.x, 0.05, p.z],
          ring: { radius: [0.45, 0.8] },
          velocity: { radial: [0.8, 2.0], dir: [0, 1, 0], cone: 0.6, speed: [0.2, 0.6] },
          life: [0.45, 0.8],
          size: [0.12, 0.26],
          endScale: 2.2,
          color: [DUST, DUST_DARK],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.4,
          delay,
        });
      }
      // dust blown off the travertine, band by band behind the ring front
      for (const r of [1.9, 3.0, 4.2, 5.4, 6.6, 7.8]) tableDust(fx, tableC, r, Math.round(5 + r * 2), ringArrival(r));
      // embers raining down
      fx.burst({
        count: 40,
        at: fist,
        spread: 0.3,
        velocity: { dir: [0, 1, 0.3], cone: 1.1, speed: [2, 5] },
        life: [0.7, 1.2],
        size: [0.02, 0.04],
        color: [GOLD, RED, HOT],
        gravity: 4,
        drag: 1.2,
        shape: 'ember',
        intensity: 3,
      });
    }, [], T_AFTER);
    tl.set(ring.inten, { value: 3.2 }, T_AFTER);
    tl.fromTo(ring.prog, { value: 0 }, { value: 1, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER);
    tl.to(ring.inten, { value: 0, duration: 0.3, ease: 'power1.in' }, T_CUT - 0.3);
    tl.to(slab.body.rotation, { x: 0, y: 0, duration: 0.45, ease: 'elastic.out(1, 0.5)' }, T_AFTER + 0.01);
    tl.to(slab.body.position, { z: 0, duration: 0.4, ease: 'power3.out' }, T_AFTER + 0.01);

    // the room goes back to plain office lighting, as if nothing happened
    tl.call(() => {
      fx.ambience(AMB_PLAIN, 0.9);
      fx.key({ color: PLAIN_LIGHT, intensity: KEY_PLAIN, angle: 0.3, duration: 0.9 });
      fx.pedestalGlow(DULL, 0.6, 0.9);
      fx.post('saturation', 1.0, 0.8);
      fx.post('vignette', 0.75, 0.8);
    }, [], T_PLAIN);
    // the gale dies, the cape sinks back and hangs limp by the cut
    tl.to(cape.blow, { value: 0, duration: 0.42, ease: 'power2.inOut' }, T_PLAIN);
    tl.to(cape.wind, { value: 0.05, duration: 0.42, ease: 'power1.out' }, T_PLAIN);

    /* ── BEAT 4 · deadpan ────────────────────────────────────────────────── */

    tl.call(() => void fx.cameraTo(DEADPAN, { duration: 0.01, ease: 'none' }), [], T_CUT);

    // «OK.» — the balloon pops out of the slab's edge, tail first, with the same click that lit the room
    tl.call(() => {
      slabPoint(ctx, HEAD[0], HEAD[1], 0.1, tmp);
      _right.set(1, 0, 0).applyQuaternion(DEADPAN_Q);
      _fwd.set(0, 0, -1).applyQuaternion(DEADPAN_Q);
      ok.anchor.position.copy(tmp).addScaledVector(_right, OK_TIP_RIGHT).addScaledVector(_fwd, -0.12);
      ok.anchor.quaternion.copy(DEADPAN_Q);
      fx.sfx('ui_click', { volume: 0.5, rate: 1.2 });
    }, [], T_OK);
    tl.fromTo(ok.pop.scale, { x: 0.001, y: 0.001 }, { x: 1, y: 1, duration: 0.12, ease: 'back.out(2.6)', immediateRender: false }, T_OK);
    tl.fromTo(ok.pop.rotation, { z: 0.16 }, { z: 0, duration: 0.18, ease: 'back.out(3)', immediateRender: false }, T_OK);
    tl.to(ok.pop.scale, { x: 0.001, y: 0.001, duration: 0.06, ease: 'power2.in' }, T_OK_OUT);
    // the cape rolls away behind the slab while everyone reads the balloon
    tl.to(cape.len, { value: 0, duration: 0.16, ease: 'power2.in' }, T_CAPE_OFF);
    tl.call(() => {
      slabPoint(ctx, HEAD[0], HEAD[1], 0.12, tmp);
      glint.group.position.copy(tmp);
      glint.group.quaternion.copy(fx.camera.quaternion);
      fx.burst({ count: 1, at: tmp, life: 0.32, size: 0.3, endScale: 0.4, color: '#FFF1C8', shape: 'dot', intensity: 1.6 });
      fx.burst({ count: 1, at: tmp, life: 0.28, size: 0.16, endScale: 2.2, color: '#FFF1C8', shape: 'ring', intensity: 2.2 });
      fx.sfx('rarity_rare', { volume: 0.4, rate: 1.6 });
    }, [], T_TING);
    tl.set(glint.inten, { value: 4.4 }, T_TING);
    tl.fromTo(glint.mesh.scale, { x: 0.01, y: 0.01 }, { x: 0.95, y: 0.95, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_TING);
    tl.to(glint.mesh.scale, { x: 0.01, y: 0.01, duration: 0.26, ease: 'power2.in' }, T_TING + 0.1);
    tl.fromTo(glint.mesh.rotation, { z: 0 }, { z: 0.7, duration: 0.36, ease: 'power1.out', immediateRender: false }, T_TING);
    tl.to(glint.inten, { value: 0, duration: 0.08, ease: 'none' }, T_TING + 0.28);

    settle(ctx, tl, T_SETTLE, 0.16);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default onePunch;
