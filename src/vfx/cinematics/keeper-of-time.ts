import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  color,
  cos,
  dot,
  float,
  fract,
  hash,
  floor,
  length,
  mix,
  mx_noise_float,
  normalLocal,
  normalView,
  positionLocal,
  positionViewDirection,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat } from '../signatures/kit';
import type { CameraPose } from '../../engine/CameraRig';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  IL DRAGO DEL TEMPO — Liu Kang (Mortal Kombat)                       ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «LA CLESSIDRA»  The vault goes amber-dark. Close on the HOURGLASS OF TIME hanging over the pedestal,
 *                sand pouring through its neck, a gold clock-ring of ticks turning slowly behind it. The Keeper turns
 *                it over — and time runs BACKWARDS: the sand flows UP, the ring spins in reverse, the world drains to
 *                sepia. (sfxKey: mythic_timestop.) Caption: «Sono il Custode del Tempo.»
 *  S2 1.00–1.62  «LA STORIA RISCRITTA»  Crane from above: the hourglass shatters, its sand spirals down onto a giant
 *                clock-ring that wheels backwards around the pedestal; every slab on the table shudders in a
 *                REVERSED wave (outside → in). Caption: «La storia la scrivo io.»
 *
 *  II · MANIFESTAZIONE
 *  S3 1.62–2.42  «DIO DEL FUOCO»  Colour slams back in fire: two pillars of flame either side of the pedestal, LIU KANG
 *                towers in the haze (ember/gold duotone, his cut-out silhouette). CUT-IN on his white-hot eyes:
 *                «DIO DEL FUOCO».
 *  S4 2.42–3.34  «HYAAA!»  Three-quarter on the pedestal: the BICYCLE KICK — six flaming crescent kicks marching across
 *                the frame, a red headband ribbon whipping behind them, «HYAAA!» — then his DRAGON FIREBALL (a little
 *                fire-dragon head) streaks across. The world freezes grey: «FINISH HIM!»
 *  S5 3.34–4.16  «LA FATALITY DEL DRAGO»  Worm's eye: a serpent DRAGON OF FIRE (TSL flame tube + head) erupts from
 *                the table, coils up around the pedestal and rears over the camera — 龍 — RALENTI as the jaws open —
 *                then dives and BITES the pedestal: a column of fire, every slab jumps.
 *
 *  III · HERO FRAME
 *  S6 4.16–6.00  The slab rises out of the fire while golden sand streams into it from all around — a new era,
 *                written from zero; the clock-ring behind it starts turning FORWARD again. HERO FRAME + title at 4.42,
 *                «FLAWLESS VICTORY», his eyes flare white. settle 5.78.
 *
 *  Source nods: Liu Kang as Fire God and Keeper of Time (MK11 / MK1) · the hourglass and the rewriting of history ·
 *  the new era made from zero · the bicycle kick and its «HYAAA!» · the dragon fireball · the red headband · the
 *  announcer's «FINISH HIM!» / «FLAWLESS VICTORY» · the dragon fatality.
 */

const AMBER = '#3A1A06';
const ORANGE = '#E8501C';
const FIRE = '#FF7A1A';
const GOLD = '#F5C542';
const HOT = '#FFF1C8';
const SAND = '#E2B465';
const BLOOD_RED = '#D4161C';
const DEEP_RED = '#7A0E06';

/** Timeline beats (s). */
const T_GLASS = 0.04;
const T_FLIP = 0.5;
const T_REWIND = 0.66;
const T_CRANE = 1.0;
const T_SHATTER = 1.05;
const T_FIRE = 1.62;
const T_EYES = 1.86;
const T_KICK = 2.42;
const T_FIREBALL = 2.9;
const T_FINISH = 3.12;
const T_DRAGON = 3.34;
const T_ROAR = 3.78;
const T_DIVE = 3.92;
const T_BITE = 4.02;
const T_HERO_CUT = 4.16;
const T_LAND = 4.18;
const T_HERO = 4.42;
const T_FLAWLESS = 4.86;
const T_EYE = 5.2;
const T_SETTLE = 5.78;

/** Portrait calibration (public/assets/portraits/liu-kang.webp, 640 × 768): glowing eyes ≈ (262,175) and (328,175). */
const IMG_EYE_L: readonly [number, number] = [262 / 640, 175 / 768];
const IMG_EYE_R: readonly [number, number] = [328 / 640, 175 / 768];
const FACE_FOCUS: readonly [number, number] = [0.46, 0.235];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.082, 0.214];
const EYE_R: readonly [number, number] = [0.012, 0.214];

const GLASS_AT = new THREE.Vector3(0, 2.0, -0.6);
/** The kicks march across the front of the pedestal (screen left → right). */
const KICK_X0 = -2.0;
const KICK_X1 = 1.2;
const KICK_Y = 1.95;
const KICK_Z = -0.25;

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
}

/**
 * A gold clock-ring of time: two rim lines, 60 minor and 12 major ticks, a band of flickering glyph-blocks, all
 * turning by `spin` (radians; the glyph band counter-rotates). Plane geometry, one program for both rings.
 */
function makeClockRing(fx: FxScope, size: number): { mesh: THREE.Mesh; amp: FU; spin: FU } {
  const amp = uniform(0);
  const spin = uniform(0);
  const TAU = Math.PI * 2;
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const ang = atan(q.y, q.x);
  const a = ang.add(spin).div(TAU).add(1.0);
  const px = 0.006;
  const rimA = smoothstep(px * 2.5, 0.0, abs(r.sub(0.95)));
  const rimB = smoothstep(px * 2.0, 0.0, abs(r.sub(0.79)));
  const rimC = smoothstep(px * 1.6, 0.0, abs(r.sub(0.56)));
  const minor = smoothstep(0.1, 0.03, abs(fract(a.mul(60.0).add(0.5)).sub(0.5)))
    .mul(step(0.86, r))
    .mul(step(r, 0.93));
  const major = smoothstep(0.03, 0.008, abs(fract(a.mul(12.0).add(0.5)).sub(0.5)))
    .mul(step(0.8, r))
    .mul(step(r, 0.95));
  const g = ang.sub(spin.mul(2.0)).div(TAU).add(1.0).mul(36.0);
  const cell = floor(g);
  const on = step(0.45, hash(cell.add(3.0)));
  const block = smoothstep(0.5, 0.36, abs(fract(g).sub(0.5))).mul(step(0.62, r)).mul(step(r, 0.72)).mul(on);
  const lines = rimA.add(rimB).add(rimC.mul(0.7)).add(minor.mul(0.6)).add(major).add(block.mul(0.55)).min(1.0);
  const glowR = smoothstep(0.2, 0.0, abs(r.sub(0.86))).mul(0.18);
  const mat = additiveMat(fx);
  mat.colorNode = mix(color(GOLD).mul(2.2), color(HOT).mul(2.6), rimA.add(major).min(1.0));
  mat.opacityNode = lines.add(glowR).mul(smoothstep(1.0, 0.97, r)).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat));
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return { mesh, amp, spin };
}

/** The Hourglass of Time: lathe glass (fresnel), gold caps and posts, two sand piles. */
function makeHourglass(fx: FxScope): THREE.Group {
  const group = fx.add(new THREE.Group());
  const prof = [
    [0.25, -0.5],
    [0.3, -0.42],
    [0.31, -0.3],
    [0.24, -0.16],
    [0.1, -0.06],
    [0.045, 0],
    [0.1, 0.06],
    [0.24, 0.16],
    [0.31, 0.3],
    [0.3, 0.42],
    [0.25, 0.5],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const glassMat = additiveMat(fx);
  const facing = abs(dot(normalView, positionViewDirection));
  glassMat.colorNode = color('#FFE2B8').mul(1.6);
  glassMat.opacityNode = float(1).sub(facing).pow(2.2).mul(0.9).add(0.04);
  group.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 36), glassMat));
  const gold = fx.track(
    new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#D9A845'), metalness: 0.95, roughness: 0.3, emissive: new THREE.Color('#4A2A06'), emissiveIntensity: 1 }),
  );
  for (const y of [-0.54, 0.54]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.07, 36), gold);
    cap.position.y = y;
    group.add(cap);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 8, 36), gold);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = y + (y > 0 ? 0.04 : -0.04);
    group.add(lip);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.08, 10), gold);
    post.position.set(Math.cos(a) * 0.37, 0, Math.sin(a) * 0.37);
    group.add(post);
  }
  const sandMat = fx.track(
    new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(SAND), metalness: 0.1, roughness: 0.8, emissive: new THREE.Color('#6A4210'), emissiveIntensity: 1 }),
  );
  const low = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.2, 28), sandMat);
  low.position.y = -0.4;
  group.add(low);
  const high = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 28), sandMat);
  high.rotation.x = Math.PI;
  high.position.y = 0.3;
  group.add(high);
  group.position.copy(GLASS_AT);
  group.scale.setScalar(0.0001);
  group.traverse((o) => (o.frustumCulled = false));
  return group;
}

/** A Chinese fire-dragon head, facing +x on the canvas (open jaws, horns swept back, whiskers, flame mane). */
function drawDragonHead(c: CanvasRenderingContext2D, w: number, h: number): void {
  const sx = w / 512;
  const sy = h / 256;
  c.save();
  c.scale(sx, sy);
  const body = c.createLinearGradient(40, 0, 480, 0);
  body.addColorStop(0, '#7A0E06');
  body.addColorStop(0.45, '#E8501C');
  body.addColorStop(1, '#FFD27A');
  // flame mane
  c.shadowColor = '#FF6A1A';
  c.shadowBlur = 28;
  c.fillStyle = '#C42A0A';
  for (let i = 0; i < 7; i++) {
    const y0 = 60 + i * 22;
    c.beginPath();
    c.moveTo(150, y0);
    c.quadraticCurveTo(90 - i * 4, y0 - 26, 20 + (i % 2) * 18, y0 - 6 + i * 3);
    c.quadraticCurveTo(80, y0 + 14, 150, y0 + 22);
    c.closePath();
    c.fill();
  }
  // horns
  c.strokeStyle = '#FFE3A0';
  c.lineWidth = 9;
  c.beginPath();
  c.moveTo(205, 74);
  c.quadraticCurveTo(140, 30, 60, 18);
  c.stroke();
  c.beginPath();
  c.moveTo(226, 80);
  c.quadraticCurveTo(170, 52, 92, 52);
  c.stroke();
  // upper head + snout
  c.fillStyle = body;
  c.beginPath();
  c.moveTo(120, 128);
  c.quadraticCurveTo(150, 70, 230, 70);
  c.quadraticCurveTo(300, 66, 360, 90);
  c.quadraticCurveTo(430, 92, 478, 108);
  c.quadraticCurveTo(486, 122, 462, 130);
  c.lineTo(262, 132);
  c.quadraticCurveTo(190, 140, 120, 128);
  c.closePath();
  c.fill();
  // lower jaw (open)
  c.beginPath();
  c.moveTo(130, 140);
  c.quadraticCurveTo(200, 150, 262, 146);
  c.lineTo(420, 182);
  c.quadraticCurveTo(428, 200, 396, 202);
  c.quadraticCurveTo(250, 196, 150, 172);
  c.closePath();
  c.fill();
  c.shadowBlur = 0;
  // teeth
  c.fillStyle = '#FFF4D8';
  for (let i = 0; i < 7; i++) {
    const x = 280 + i * 24;
    c.beginPath();
    c.moveTo(x, 131);
    c.lineTo(x + 8, 150);
    c.lineTo(x + 16, 131);
    c.fill();
    c.beginPath();
    c.moveTo(x - 6, 150 + i * 4.5);
    c.lineTo(x + 2, 134 + i * 4.5);
    c.lineTo(x + 10, 152 + i * 4.5);
    c.fill();
  }
  // eye
  c.shadowColor = '#FFFFFF';
  c.shadowBlur = 16;
  c.fillStyle = '#FFF8E0';
  c.beginPath();
  c.ellipse(250, 92, 16, 8, -0.2, 0, Math.PI * 2);
  c.fill();
  c.shadowBlur = 0;
  // brow ridge + nostril
  c.strokeStyle = '#FFE3A0';
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(220, 78);
  c.quadraticCurveTo(255, 66, 290, 80);
  c.stroke();
  c.beginPath();
  c.arc(452, 106, 6, 0, Math.PI * 2);
  c.stroke();
  // whiskers
  c.lineWidth = 4;
  c.strokeStyle = '#FFC36A';
  c.beginPath();
  c.moveTo(440, 120);
  c.bezierCurveTo(380, 210, 260, 250, 120, 236);
  c.stroke();
  c.beginPath();
  c.moveTo(430, 96);
  c.bezierCurveTo(380, 20, 270, 6, 150, 12);
  c.stroke();
  c.restore();
}

/**
 * The fire dragon's body: a tube along a coiling curve, drawn only between `tail` and `head` (arc-length 0..1),
 * tapering to a point at the tail (vertices pulled in along the normal). Flowing flame noise (periodic around the
 * tube), scale bands, a hot core where the tube faces the camera and smouldering edges.
 */
function makeDragonBody(fx: FxScope, curve: THREE.Curve<THREE.Vector3>, radius: number): { mesh: THREE.Mesh; head: FU; tail: FU; amp: FU } {
  const head = uniform(0);
  const tail = uniform(0);
  const amp = uniform(0);
  const t = fx.vfx.simTime;
  const u = uv().x;
  const v = uv().y.mul(Math.PI * 2);
  const k = smoothstep(tail, tail.add(0.28), u);
  const headTaper = smoothstep(head.add(0.004), head.sub(0.035), u).mul(0.35).add(0.65);
  const mat = additiveMat(fx);
  mat.positionNode = positionLocal.sub(normalLocal.mul(float(radius).mul(float(1).sub(k.mul(headTaper)))));
  const n = mx_noise_float(vec3(u.mul(34.0).sub(t.mul(7.0)), cos(v).mul(1.4), sin(v).mul(1.4))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(u.mul(90.0).sub(t.mul(13.0)), cos(v).mul(3.0), sin(v).mul(3.0))).mul(0.5).add(0.5);
  const scales = smoothstep(0.32, 0.5, abs(fract(u.mul(140.0).add(sin(v.mul(3.0)).mul(0.25))).sub(0.5))).mul(0.35);
  const facing = abs(dot(normalView, positionViewDirection));
  const heat = facing.pow(1.5).mul(n.mul(0.6).add(0.4)).add(n2.mul(0.25));
  const visible = smoothstep(tail, tail.add(0.03), u).mul(step(u, head));
  mat.colorNode = mix(color(DEEP_RED), color(FIRE), heat.min(1.0))
    .add(color(HOT).mul(heat.sub(0.62).max(0.0).mul(3.2)))
    .mul(float(1).sub(scales))
    .mul(2.2);
  mat.opacityNode = facing.pow(0.8).mul(n.mul(0.5).add(0.6)).mul(visible).mul(amp).min(1.0);
  const geo = new THREE.TubeGeometry(curve, 260, radius, 12, false);
  const mesh = fx.add(new THREE.Mesh(geo, mat));
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return { mesh, head, tail, amp };
}

/** Orientation of a screen-aligned sprite along its motion (zero allocations). */
class Heading {
  private readonly prev = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly qz = new THREE.Quaternion();
  private readonly z = new THREE.Vector3(0, 0, 1);
  private angle = 0;
  private primed = false;
  constructor(private readonly cam: THREE.Camera) {}
  reset(): void {
    this.primed = false;
  }
  /** Turn `mesh` to face the camera, its +x along the projected motion since the last call. */
  apply(mesh: THREE.Object3D): void {
    const p = mesh.position;
    if (this.primed && p.distanceToSquared(this.prev) > 1e-7) {
      this.a.copy(this.prev).project(this.cam);
      this.b.copy(p).project(this.cam);
      const aspect = (this.cam as THREE.PerspectiveCamera).aspect || 1.78;
      const target = Math.atan2(this.b.y - this.a.y, (this.b.x - this.a.x) * aspect);
      let d = target - this.angle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.angle += d * 0.5;
    }
    this.prev.copy(p);
    this.primed = true;
    mesh.quaternion.copy(this.cam.quaternion).multiply(this.qz.setFromAxisAngle(this.z, this.angle));
  }
}

const P_GLASS_A: CameraPose = orbit({ target: [GLASS_AT.x, GLASS_AT.y, GLASS_AT.z], yaw: 16, pitch: 5, dist: 2.6, fov: 38 });
const P_GLASS_B: CameraPose = orbit({ target: [GLASS_AT.x, GLASS_AT.y + 0.02, GLASS_AT.z], yaw: 8, pitch: 3, dist: 2.05, fov: 38 });

const keeperOfTime: CinematicDef = {
  id: 'keeper-of-time',
  title: 'IL DRAGO DEL TEMPO',
  subtitle: 'Liu Kang — la storia la scrivo io',
  owner: 'liu-kang',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const cam = fx.camera;
    const tmp = new THREE.Vector3();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const glass = makeHourglass(fx);
    const ringBack = makeClockRing(fx, 3.4);
    const ringHalo = makeClockRing(fx, 2.5);
    ringBack.mesh.position.set(GLASS_AT.x, GLASS_AT.y, GLASS_AT.z - 0.9);
    const ringFloor = makeClockRing(fx, 7.4);
    ringFloor.mesh.rotation.x = -Math.PI / 2;
    ringFloor.mesh.position.set(pedestalTop.x, pedestalTop.y + 0.03, pedestalTop.z);

    // the dragon's coil: out of the table front-left, round the pedestal, up over the camera, down onto the pedestal
    const curve = new THREE.CatmullRomCurve3(
      [
        [-3.4, -0.3, 1.0],
        [-2.5, 1.1, 0.1],
        [-1.3, 2.1, -1.9],
        [1.3, 2.7, -2.3],
        [2.5, 3.5, -0.7],
        [1.4, 4.5, 0.7],
        [-0.8, 5.0, 0.4],
        [-1.7, 4.5, -0.9],
        [-0.9, 2.9, -0.9],
        [0, 0.55, -0.55],
      ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      false,
      'centripetal',
    );
    const dragon = makeDragonBody(fx, curve, 0.3);
    const ROAR_U = 0.8;
    const headTex = canvasTex({ fx }, drawDragonHead, 512, 0.5);
    const headMat = spriteMat({ fx }, headTex, { blend: 'add', opacity: 1 });
    const dragonHead = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(2.7, 1.35), headMat));
    dragonHead.renderOrder = 30;
    dragonHead.frustumCulled = false;
    dragonHead.scale.setScalar(0.0001);
    const fireHead = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), headMat));
    fireHead.renderOrder = 30;
    fireHead.frustumCulled = false;
    fireHead.scale.setScalar(0.0001);
    const headTurn = new Heading(cam);
    const fireTurn = new Heading(cam);
    const headAnchor = fx.add(new THREE.Object3D());
    const kickAnchor = fx.add(new THREE.Object3D());
    const fireAnchor = fx.add(new THREE.Object3D());
    let dragonLive = false;
    let fireLive = false;
    let kickLive = false;
    let ribbon: ((fade?: number) => void) | null = null;
    let fireTrail: ((fade?: number) => void) | null = null;
    let dragonEmbers: (() => void) | null = null;
    const spin = { back: 0.6, floor: 0 };

    fx.onUpdate((dt) => {
      ringBack.spin.value += dt * spin.back;
      ringHalo.spin.value += dt * 0.9;
      ringHalo.mesh.quaternion.copy(cam.quaternion);
      ringFloor.spin.value += dt * spin.floor;
      ringBack.mesh.quaternion.copy(cam.quaternion);
      if (kickLive) kickAnchor.position.y = KICK_Y + Math.sin(kickAnchor.position.x * 7.0) * 0.2;
      if (dragonLive) {
        const h = Math.min(1, Math.max(0.0005, dragon.head.value));
        curve.getPointAt(h, headAnchor.position);
        dragonHead.position.copy(headAnchor.position);
        headTurn.apply(dragonHead);
      }
      if (fireLive) {
        fireHead.position.copy(fireAnchor.position);
        fireTurn.apply(fireHead);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.72, key: 0.2, duration: 0.35 });
    tl.call(() => {
      fx.haze(AMBER, 1.1, 0.6);
      fx.key({ color: '#FFD9A0', intensity: 0.6, angle: 0.24, duration: 0.3 });
      fx.pedestalGlow(GOLD, 0.8, 0.4);
      fx.sfx('vfx_mech', { volume: 0.3, rate: 0.55 });
      fx.sfx('stat_tick', { volume: 0.3, rate: 0.5, delay: 0.1 });
      fx.sfx('stat_tick', { volume: 0.3, rate: 0.5, delay: 0.36 });
    }, [], 0);

    // S1 — the hourglass of time
    c.shot(0, P_GLASS_A, { to: P_GLASS_B, hold: T_CRANE, ease: 'sine.inOut', roll: -0.05, rollTo: 0.02 });
    tl.set(glass.scale, { x: 1.35, y: 1.35, z: 1.35 }, T_GLASS);
    tl.fromTo(ringBack.amp, { value: 0 }, { value: 0.7, duration: 0.35, immediateRender: false }, T_GLASS);
    c.caption(0.16, { speaker: 'Liu Kang', line: 'Sono il Custode del Tempo.', original: 'I am the Keeper of Time.', cps: 40, hold: 0.4 });
    let sand: (() => void) | null = null;
    tl.call(() => {
      fx.light([GLASS_AT.x + 0.6, GLASS_AT.y + 0.8, GLASS_AT.z + 1.0], { color: '#FFD9A0', intensity: 8, distance: 4, duration: 1.0, attack: 0.15 });
      sand = fx.stream({
        rate: 150,
        duration: T_FLIP - T_GLASS,
        count: 0,
        at: [GLASS_AT.x, GLASS_AT.y + 0.02, GLASS_AT.z],
        spread: 0.012,
        velocity: { dir: [0, -1, 0], cone: 0.05, speed: [1.0, 1.4] },
        life: [0.22, 0.3],
        size: [0.01, 0.018],
        color: [SAND, GOLD, '#FFE2A0'],
        shape: 'dot',
        intensity: 1.8,
      });
    }, [], T_GLASS);
    // the Keeper turns it over…
    tl.to(glass.rotation, { z: Math.PI, duration: 0.3, ease: 'back.inOut(1.6)' }, T_FLIP);
    tl.to(glass.position, { y: GLASS_AT.y + 0.12, duration: 0.15, ease: 'power2.out', yoyo: true, repeat: 1 }, T_FLIP);
    tl.call(() => {
      sand?.();
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.8 });
    }, [], T_FLIP);
    // …and time runs backwards: the sand flows UP, the ring reverses, the world drains to sepia
    tl.to(spin, { back: -5.5, duration: 0.25, ease: 'power2.in' }, T_REWIND - 0.1);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_timestop', { volume: 0.9 });
      fx.post('saturation', 0.28, 0.2);
      fx.post('chroma', 0.006, 0.15);
      fx.edgeGlow(GOLD, 0.3, 0.2);
      fx.shock(GLASS_AT, { strength: 0.03, duration: 0.5, radius: 0.8 });
      fx.shockwave(GLASS_AT, { color: GOLD, radius: 2.6, duration: 0.5, facing: 'camera', intensity: 2.4, thickness: 0.03, ease: 'expo.in' });
      fx.stream({
        rate: 170,
        duration: T_SHATTER - T_REWIND,
        count: 0,
        at: [GLASS_AT.x, GLASS_AT.y - 0.04, GLASS_AT.z],
        spread: 0.012,
        velocity: { dir: [0, 1, 0], cone: 0.05, speed: [1.2, 1.6] },
        life: [0.2, 0.26],
        size: [0.01, 0.018],
        color: [SAND, GOLD, '#FFE2A0'],
        shape: 'dot',
        intensity: 2,
      });
      // the dust of the vault drifts backwards too: motes converging instead of scattering
      fx.burst({
        count: 60,
        at: GLASS_AT,
        ring: { radius: [0.9, 1.6], axis: 'z' },
        velocity: { radial: [-2.2, -1.4], swirl: [-1.5, -0.6] },
        life: [0.5, 0.65],
        size: [0.012, 0.026],
        color: [GOLD, HOT],
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.4,
      });
    }, [], T_REWIND);
    c.stamp(T_REWIND + 0.04, { text: '◀◀', font: 'display', x: 0.83, y: 0.3, size: 0.09, color: '#F2E3C4', enter: 'fade', hold: 0.24, out: 0.08 });

    // S2 — history rewritten: crane from above, the hourglass shatters onto a clock-ring that wheels backwards
    c.shot(T_CRANE, SHOT.crane({ pitch: 68, dist: 8.6, yaw: -12, fov: 48 }), {
      to: SHOT.crane({ pitch: 74, dist: 7.4, yaw: 6, fov: 48 }),
      hold: T_FIRE - T_CRANE,
      roll: 0.05,
      rollTo: -0.03,
    });
    tl.set(ringBack.amp, { value: 0 }, T_CRANE);
    tl.set(spin, { floor: -7 }, T_CRANE);
    tl.to(spin, { floor: -0.8, duration: T_FIRE - T_CRANE, ease: 'power2.out' }, T_CRANE + 0.05);
    tl.fromTo(ringFloor.amp, { value: 0 }, { value: 0.9, duration: 0.2, immediateRender: false }, T_CRANE + 0.05);
    tl.to(ringFloor.amp, { value: 0, duration: 0.2 }, T_FIRE - 0.05);
    c.caption(T_CRANE + 0.08, { speaker: 'Liu Kang', line: 'La storia la scrivo io.', cps: 42, hold: 0.3 });
    tl.call(() => {
      glass.scale.setScalar(0.0001);
      fx.sfx('mythic_glass', { volume: 0.5, rate: 0.9 });
      fx.sfx('vfx_glitch', { volume: 0.3, rate: 0.7 });
      fx.flash(HOT, 0.1, 0.15);
      fx.burst({
        count: 36,
        at: GLASS_AT,
        spread: 0.3,
        velocity: { radial: [1.5, 3.5] },
        life: [0.45, 0.7],
        size: [0.05, 0.11],
        color: ['#FFF1DA', '#E8D6B8', '#FFFFFF'],
        gravity: 6,
        drag: 0.8,
        shape: 'shard',
        solid: 'glass',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 1.3,
      });
      // the sand pours down and spirals onto the ring
      fx.stream({
        rate: 420,
        duration: 0.45,
        count: 0,
        at: [pedestalTop.x, pedestalTop.y + 0.1, pedestalTop.z],
        ring: { radius: [0.6, 3.4], axis: 'y' },
        velocity: { radial: [-1.4, -0.6], swirl: [-4.5, -2.5] },
        life: [0.35, 0.55],
        size: [0.014, 0.03],
        color: [SAND, GOLD, '#FFE2A0'],
        shape: 'dot',
        intensity: 2.2,
      });
      // every slab shudders in a REVERSED wave: from the far ends in towards the pedestal
      let maxD = 0;
      for (const s of tableSlabs) maxD = Math.max(maxD, s.group.position.distanceTo(pedestalTop));
      for (const s of tableSlabs) {
        const d = s.group.position.distanceTo(pedestalTop);
        fx.jolt(s.group, { height: 0.12, tilt: 0.12, duration: 0.4, delay: (maxD - d) * 0.045 });
      }
    }, [], T_SHATTER);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — FIRE GOD: colour slams back in flame, Liu Kang towers between two pillars of fire
    c.shot(T_FIRE, orbit({ target: [0, 2.7, -1.4], yaw: 7, pitch: 2, dist: 10.4, fov: 44 }), {
      to: orbit({ target: [0, 2.8, -1.4], yaw: -2, pitch: 1, dist: 8.8, fov: 44 }),
      hold: T_KICK - T_FIRE,
      roll: -0.03,
      rollTo: 0.01,
    });
    const app = c.apparition(T_FIRE, {
      look: 'duotone',
      colorA: '#2A0602',
      colorB: '#FFD9A0',
      at: [0, 3.2, -3.85],
      height: 5.8,
      from: 'up',
      in: 0.5,
      hold: 0.95,
      out: 0.4,
      rise: 0.3,
      scaleFrom: 0.93,
      intensity: 1.15,
    });
    tl.to(app.warp, { value: 0.35, duration: 0.4 }, T_FIRE);
    tl.call(() => {
      fx.post('saturation', 1.12, 0.12);
      fx.post('chroma', 0, 0.2);
      fx.haze(FIRE, 1.2, 0.5);
      fx.ambience(0.12, 0.2);
      fx.key({ color: FIRE, intensity: 1.0, angle: 0.3, duration: 0.2 });
      fx.pedestalGlow(ORANGE, 3, 0.2);
      fx.edgeGlow(ORANGE, 0.35, 0.2);
      fx.sfx('vfx_flame', { volume: 0.6, rate: 0.75 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 1.1 });
      for (const sx of [-1, 1]) {
        const at: [number, number, number] = [sx * 2.3, 0.3, -1.7];
        fx.pillar(at, { color: FIRE, radius: 0.42, height: 6.5, duration: 0.85, intensity: 2.6, swirl: 2.5 });
        fx.light([sx * 2.3, 1.6, -1.4], { color: FIRE, intensity: 16, distance: 8, duration: 0.9, attack: 0.1 });
        fx.stream({
          rate: 90,
          duration: 0.7,
          count: 0,
          at,
          spread: [0.3, 0.1, 0.3],
          velocity: { dir: [0, 1, 0], cone: 0.25, speed: [2.5, 5] },
          life: [0.4, 0.8],
          size: [0.03, 0.06],
          color: [FIRE, GOLD, HOT],
          shape: 'ember',
          intensity: 2.8,
        });
      }
    }, [], T_FIRE);
    // the cut-in on his white-hot eyes
    const eyesBand = c.cutIn(T_EYES, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'right',
      y: 0.32,
      height: 0.24,
      window: 0.4,
      windowX: 0.64,
      label: 'DIO DEL FUOCO',
      labelFont: 'display',
      sublabel: 'liu kang · custode del tempo',
      colorA: '#3A0A02',
      colorB: GOLD,
      in: 0.12,
      hold: 0.34,
      out: 0.1,
      seed: 6,
    });
    {
      const art = Array.from(eyesBand.querySelectorAll<HTMLDivElement>('div')).find((d) => d.style.backgroundImage.includes(c.portrait.url));
      if (art) {
        const bandPx = 0.24 * window.innerHeight;
        const winPx = 0.4 * window.innerWidth;
        const imgH = bandPx / 0.2;
        const imgW = imgH * (c.portrait.w / Math.max(1, c.portrait.h));
        const glows: HTMLDivElement[] = [];
        for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
          const x = winPx / 2 + (ex - FACE_FOCUS[0]) * imgW;
          const y = bandPx / 2 + (ey - FACE_FOCUS[1]) * imgH;
          const w = imgW * 0.09;
          const h = imgH * 0.035;
          glows.push(
            el(
              'div',
              {
                position: 'absolute',
                left: `${x - w / 2}px`,
                top: `${y - h / 2}px`,
                width: `${w}px`,
                height: `${h}px`,
                borderRadius: '50%',
                background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #FFF1C8 25%, rgba(255,150,40,0.85) 50%, rgba(232,80,28,0) 74%)',
                mixBlendMode: 'screen',
                opacity: '0',
              },
              art,
            ),
          );
        }
        const tOn = T_EYES + 0.15;
        tl.fromTo(glows, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn);
        tl.to(glows, { scale: 1.3, duration: 0.15, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.08);
      }
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.15 });
      fx.sfx('vfx_flame', { volume: 0.35, rate: 1.3 });
    }, [], T_EYES);

    // S4 — HYAAA!: the bicycle kick, six flaming crescents marching across, the red headband ribbon behind them
    c.shot(T_KICK, orbit({ target: [-0.3, KICK_Y - 0.1, KICK_Z - 0.2], yaw: 26, pitch: 4, dist: 4.6, fov: 44 }), {
      to: orbit({ target: [0.1, KICK_Y - 0.1, KICK_Z - 0.2], yaw: 18, pitch: 2, dist: 4.0, fov: 42 }),
      hold: T_DRAGON - T_KICK,
      roll: 0.06,
      rollTo: -0.02,
    });
    tl.call(() => {
      fx.ambience(0.1, 0.1);
      fx.key({ color: '#FFD9A0', intensity: 0.9, angle: 0.3, duration: 0.1 });
      kickAnchor.position.set(KICK_X0, KICK_Y, KICK_Z);
      kickLive = true;
      ribbon = fx.trail(kickAnchor, { color: BLOOD_RED, width: 0.11, length: 30, intensity: 2.8 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 1.4 });
    }, [], T_KICK);
    tl.fromTo(kickAnchor.position, { x: KICK_X0 }, { x: KICK_X1, duration: 0.5, ease: 'none', immediateRender: false }, T_KICK + 0.02);
    for (let i = 0; i < 6; i++) {
      const t = T_KICK + 0.06 + i * 0.075;
      const x = KICK_X0 + 0.25 + i * 0.52;
      const y = KICK_Y + (i % 2 ? 0.14 : -0.08);
      tl.call(() => {
        const at: [number, number, number] = [x, y, KICK_Z];
        fx.slash(at, { color: i % 2 ? GOLD : FIRE, angle: i % 2 ? 0.95 : -0.75, length: 1.7, width: 0.2, duration: 0.28, intensity: 4.2, facing: 'camera', curve: 0.8 });
        fx.slash(at, { color: HOT, angle: i % 2 ? 0.95 : -0.75, length: 1.3, width: 0.06, duration: 0.2, intensity: 4, facing: 'camera', curve: 0.8 });
        fx.sphere(at, { mode: 'energy', radius: 0.22, color: FIRE, intensity: 4.5, duration: 0.14, grow: 0.04 });
        fx.burst({
          count: 22,
          at,
          spread: 0.08,
          velocity: { dir: [1, 0.2, 0.3], cone: 0.9, speed: [2, 5] },
          life: [0.18, 0.34],
          size: [0.02, 0.04],
          color: [FIRE, GOLD, HOT],
          drag: 2,
          gravity: 3,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.sfx('clash_hit', { volume: 0.26, rate: 1.0 + i * 0.08 });
        if (i % 2 === 0) fx.light(at, { color: FIRE, intensity: 12, distance: 4, duration: 0.18 });
        fx.shake(0.08);
      }, [], t);
    }
    c.stamp(T_KICK + 0.1, { text: 'HYAAA!', font: 'display', x: 0.3, y: 0.34, size: 0.2, rotate: -7, color: '#FFD27A', enter: 'slam', hold: 0.34, out: 0.1 });
    tl.call(() => {
      kickLive = false;
      ribbon?.(0.2);
    }, [], T_KICK + 0.54);
    // the dragon fireball
    tl.call(() => {
      fireAnchor.position.set(-1.9, KICK_Y + 0.05, 0.1);
      fireTurn.reset();
      fireLive = true;
      fireHead.scale.setScalar(0.62);
      fireTrail = fx.trail(fireAnchor, { color: FIRE, width: 0.2, length: 18, intensity: 3.2 });
      fx.sfx('vfx_flame', { volume: 0.55, rate: 1.2 });
      fx.sfx('card_whoosh', { volume: 0.35, rate: 1.4 });
      fx.stream({
        rate: 160,
        duration: 0.28,
        count: 0,
        at: fireAnchor.position,
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 1.2] },
        life: [0.2, 0.35],
        size: [0.03, 0.06],
        color: [FIRE, GOLD, HOT],
        shape: 'ember',
        intensity: 3,
      });
    }, [], T_FIREBALL);
    tl.fromTo(fireAnchor.position, { x: -1.9, z: 0.1 }, { x: 3.2, z: -1.2, duration: 0.26, ease: 'none', immediateRender: false }, T_FIREBALL);
    tl.call(() => {
      fireLive = false;
      fireHead.scale.setScalar(0.0001);
      fireTrail?.(0.1);
    }, [], T_FIREBALL + 0.26);
    // «FINISH HIM!» — the world freezes grey
    tl.call(() => {
      fx.sfx('sudden_death', { volume: 0.7 });
      fx.post('saturation', 0.12, 0.05);
      fx.post('vignette', 1.25, 0.08);
      fx.fov(-4);
      fx.shake(0.18);
    }, [], T_FINISH);
    c.stamp(T_FINISH + 0.02, { text: 'FINISH HIM!', font: 'display', x: 0.5, y: 0.48, size: 0.2, color: '#FF3B1F', enter: 'slam', hold: 0.16, out: 0.06, letterSpacing: '0.02em' });

    // S5 — THE DRAGON: worm's eye, the fire dragon coils up around the pedestal, rears, dives and bites
    c.shot(T_DRAGON, orbit({ target: [0, 3.0, -0.8], yaw: -12, pitch: -20, dist: 6.2, fov: 60 }), {
      to: orbit({ target: [0, 3.3, -0.8], yaw: -4, pitch: -24, dist: 5.4, fov: 60 }),
      hold: T_HERO_CUT - T_DRAGON,
      roll: -0.08,
      rollTo: 0.03,
    });
    tl.call(() => {
      fx.post('saturation', 1.15, 0.08);
      fx.post('vignette', 1.05, 0.2);
      fx.haze(FIRE, 1.4, 0.3);
      fx.ambience(0.08, 0.1);
      dragonLive = true;
      headTurn.reset();
      dragonHead.scale.setScalar(1);
      fx.sfx('vfx_flame', { volume: 0.7, rate: 0.6 });
      fx.sfx('mythic_rumble', { volume: 0.5 });
      dragonEmbers = fx.stream({
        rate: 200,
        duration: T_BITE - T_DRAGON,
        count: 0,
        at: headAnchor.position,
        spread: 0.22,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 1.6] },
        life: [0.25, 0.5],
        size: [0.03, 0.07],
        color: [FIRE, GOLD, HOT],
        shape: 'ember',
        intensity: 3,
      });
      fx.light([0, 3.2, -0.4], { color: FIRE, intensity: 22, distance: 10, duration: 0.9, attack: 0.25 });
    }, [], T_DRAGON);
    tl.set(dragon.amp, { value: 1 }, T_DRAGON);
    tl.fromTo(dragon.head, { value: 0.001 }, { value: ROAR_U, duration: T_ROAR - T_DRAGON, ease: 'power1.inOut', immediateRender: false }, T_DRAGON);
    tl.fromTo(dragon.tail, { value: 0 }, { value: ROAR_U - 0.62, duration: T_ROAR - T_DRAGON, ease: 'power1.in', immediateRender: false }, T_DRAGON);
    // it rears over the camera: 龍, and the jaws open in slow motion
    c.stamp(T_ROAR - 0.02, { text: '龍', font: 'cjk', x: 0.78, y: 0.42, size: 0.34, color: '#FFB25A', enter: 'slam', hold: 0.14, out: 0.08, blend: 'screen' });
    c.ramp(T_ROAR, 0.3, { in: 0.04, hold: 0.1, out: 0.06 });
    tl.to(dragonHead.scale, { x: 1.35, y: 1.35, z: 1.35, duration: 0.12, ease: 'back.out(2)' }, T_ROAR);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.5, rate: 0.6 });
      fx.sfx('vfx_flame', { volume: 0.5, rate: 0.5 });
      fx.shake(0.3);
      fx.post('chroma', 0.008, 0.1);
    }, [], T_ROAR);
    // …the dive and the bite
    tl.to(dragon.head, { value: 1, duration: T_BITE - T_DIVE, ease: 'power3.in' }, T_DIVE);
    tl.to(dragon.tail, { value: 0.55, duration: T_BITE - T_DIVE, ease: 'power2.in' }, T_DIVE);
    tl.to(dragon.tail, { value: 1, duration: 0.18, ease: 'power2.in' }, T_BITE);
    c.tableQuake(T_BITE + 0.02, { height: 0.3, tilt: 0.2, duration: 0.6, stagger: 0.025 });
    tl.call(() => {
      dragonEmbers?.();
      dragonHead.scale.setScalar(0.0001);
      const at: [number, number, number] = [pedestalTop.x, pedestalTop.y + 0.03, pedestalTop.z];
      fx.sfx('mythic_explosion', { volume: 0.7, rate: 0.9 });
      fx.sfx('clash_hit', { volume: 0.5, rate: 0.7 });
      fx.flash(FIRE, 0.28, 0.25);
      fx.shake(0.7);
      fx.hitStop(0.07, 0.05);
      fx.post('chroma', 0, 0.3);
      fx.pedestalKick(30, 1.4);
      fx.pedestalGlow(FIRE, 6, 0.05);
      fx.pillar(at, { color: FIRE, radius: 0.5, height: 7, duration: 0.3, intensity: 2.2, swirl: 3 });
      fx.shockwave(at, { color: FIRE, radius: 7.5, duration: 0.7, facing: 'y', intensity: 3, thickness: 0.04 });
      fx.shockwave(at, { color: GOLD, radius: 3.6, duration: 0.5, facing: 'y', intensity: 2.4, thickness: 0.06, delay: 0.04 });
      fx.light(at, { color: FIRE, intensity: 40, distance: 14, duration: 0.7 });
      fx.burst({
        count: 160,
        at,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [3, 8] },
        life: [0.45, 0.9],
        size: [0.025, 0.055],
        color: [FIRE, GOLD, HOT, ORANGE],
        gravity: 6,
        drag: 0.9,
        shape: 'ember',
        intensity: 3.2,
      });
    }, [], T_BITE);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — a new era from zero: the slab rises from the fire while golden sand streams into it
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.2, pitch: -11, yaw: -9, fov: 46 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -6, yaw: -2, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_HERO_CUT, { ambience: 0.3, exposure: 0.95, key: 1.1, duration: 0.4 });
    tl.call(() => {
      dragonLive = false;
      fx.remove(dragon.mesh);
      fx.haze(AMBER, 0.35, 0.4);
      fx.key({ color: '#FFE9CF', angle: 0.28, duration: 0.4 });
      fx.sfx('card_place', { volume: 0.4, rate: 0.9 });
      fx.stream({
        rate: 360,
        duration: 0.3,
        count: 0,
        at: rest.position,
        ring: { radius: [1.4, 2.6], axis: 'z' },
        velocity: { radial: [-6, -4], swirl: [1.5, 3] },
        life: [0.26, 0.36],
        size: [0.014, 0.028],
        color: [SAND, GOLD, HOT],
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.6,
      });
    }, [], T_HERO_CUT);
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { offset: [0, -0.8, 0], scale: 0.45, rot: [0, -Math.PI * 0.6, 0], duration: 0.5, ease: 'back.out(1.5)', rotEase: 'expo.out' });
    // the clock-ring behind the slab turns FORWARD again: time restarts
    tl.call(() => {
      ringHalo.mesh.position.set(rest.position.x, rest.position.y, rest.position.z - 0.45);
      fx.sfx('stat_tick', { volume: 0.35, rate: 0.9 });
      fx.sfx('stat_tick', { volume: 0.3, rate: 0.9, delay: 0.25 });
    }, [], T_HERO);
    tl.fromTo(ringHalo.amp, { value: 0 }, { value: 0.32, duration: 0.2, immediateRender: false }, T_HERO);
    tl.to(ringHalo.amp, { value: 0, duration: 0.4, ease: 'power1.in' }, T_SETTLE - 0.42);
    c.heroFrame(T_HERO, { color: GOLD });
    c.stamp(T_FLAWLESS, { text: 'FLAWLESS VICTORY', font: 'display', x: 0.5, y: 0.815, size: 0.062, color: '#FFE2A0', enter: 'wipe', hold: 0.55, out: 0.14, letterSpacing: '0.06em' });
    tl.call(() => fx.sfx('round_win', { volume: 0.4, rate: 0.95 }), [], T_FLAWLESS);
    // his eyes flare white
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, tmp);
        fx.burst({ count: 1, at: tmp, life: 0.28, size: 0.16, endScale: 0.2, color: HOT, shape: 'star', intensity: 5, spin: 2 });
        fx.burst({ count: 1, at: tmp, life: 0.22, size: 0.06, endScale: 2.4, color: FIRE, shape: 'ring', intensity: 2 });
      }
      fx.sfx('rarity_rare', { volume: 0.35, rate: 1.2 });
      ctx.slab.pulse(3.2, 0.6);
    }, [], T_EYE);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default keeperOfTime;
