import * as THREE from 'three/webgpu';
import { float, vec3, uv, uniform, color, abs, floor, fract, hash, length, smoothstep, step, mix } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash, slabPoint, mixHex } from '../choreo';

/**
 * UN PUGNO. BASTA. — Saitama (One-Punch Man). ~2.6 s (+0.45 s director prelude).
 *
 * The director's prelude promises an apocalypse (mythic alarm, the vault goes dark)… and then:
 * 0.00  *click*. Somebody just switches the lights on — a fluorescent stutter, plain white light,
 *       a locked-off static camera. The slab drops 3 cm onto the pedestal like a parcel:
 *       one tiny dust puff, a polite card_place. Nothing else. Silence. Hold. (Awkward.)
 * 1.06  Serious mode: the room snaps dark, a crash zoom onto the portrait, faint manga focus
 *       lines converge on the red glove, the slab leans back a hair, a red-gold knuckle glint.
 * 1.30  ONE PUNCH. Manga impact frame (a few frames of B&W negative ripped by speed lines, then a
 *       gold-white flash) inside a 0.13 s hit-stop under a violent shake; speed lines and stretched
 *       sparks blast straight at the lens. Then the camera is blown back to a wide shot as a single
 *       gigantic red-gold ring sweeps the whole table: every slab on it bounces in the order the
 *       wave reaches it (clatter), dust and grit are blown off the travertine, embers rain down.
 * 1.52  The room quietly returns to plain office lighting.
 * 2.00  Hard cut back to the slab, which has barely moved. Deadpan.
 * 2.20  *ting* — the bald-head shine (a crisp four-point sparkle). Settle by 2.56.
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
const T_WIND = 1.06;
const T_GLINT = 1.16;
const T_PUNCH = 1.3;
/** First instant after the hit-stop (the master timeline crawls at 3 % during the freeze). */
const T_AFTER = 1.302;
const T_PLAIN = 1.52;
const T_CUT = 2.0;
const T_TING = 2.2;
const T_SETTLE = 2.4;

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
    ring.mesh.position.copy(tableC);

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

    // the jab — the slab itself barely moves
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

    /* ── BEAT 4 · deadpan ────────────────────────────────────────────────── */

    tl.call(() => void fx.cameraTo(DEADPAN, { duration: 0.01, ease: 'none' }), [], T_CUT);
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
