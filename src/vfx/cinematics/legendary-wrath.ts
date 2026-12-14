import * as THREE from 'three/webgpu';
import { abs, color, dot, float, mix, mx_noise_float, normalView, positionViewDirection, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { solidMat } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  GIGANTIC METEOR // LEGGENDARIO — Broly (Dragon Ball)              ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.80  «IL COLLARE»  Extreme close-up in the dark: the gold control collar with its blue gem hangs over
 *                the pedestal. Three dry cracks, green light leaking through each one. A whisper in the bar:
 *                «Kakarot…» — and a readout: CONTROLLO 100% → 61% → 23%.
 *  S2 0.80–1.50  «IL GHIACCIO»  Low and wide: arctic ice has grown over the pedestal, a thicket of crystal spikes,
 *                and inside it something green beats like a heart — twice. On the third beat the collar SNAPS
 *                (gold shards, the gem flying) and the ice blows apart.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.50–2.30  «KAKAROT!!»  Worm's eye: Broly towers in the haze (green duotone) inside an exploding emerald
 *                aura, green lightning crawling up. CUT-IN on the white, pupil-less eyes; «KAKAROT!!» slammed
 *                across the screen; every slab on the table jumps.
 *  S4 2.30–3.16  «SUPER SAIYAN LEGGENDARIO»  Medium wide: on each heartbeat he GROWS (the giant swells, the aura
 *                rings get wider), the readout climbs — POTENZA 180% → 540% → ∞ — the more he fights, the stronger
 *                he gets. Ralenti on the last beat.
 *  S5 3.16–3.72  «GIGANTIC METEOR»  Over P2's row: a green sphere the size of a car forms above the pedestal…
 *                and is hurled straight down into it.
 *
 *  III · HERO FRAME
 *  S6 3.72–5.86  The blast: the slab rises out of the green crater; low hero angle rising to the mythic pose.
 *                HERO FRAME + title at 4.24; the aura keeps burning round the slab, the eyes glint white.
 *                settle 5.62 → 5.84.
 *
 *  Source nods: the control collar / crown that cannot hold him · the arctic ice of the battle with Goku ·
 *  the Legendary Super Saiyan's emerald aura and white eyes · «KAKAROT!» · the muscle mass that swells · a power
 *  that keeps rising the longer he fights · the Gigantic Meteor / Eraser Cannon in green.
 */

const GREEN = '#39E75F';
const GREEN_HOT = '#C8FFB8';
const GREEN_DEEP = '#0B3A16';
const GOLD = '#F2C230';
const GEM = '#2A5BD8';
const ICE = '#CFEFFF';
const ICE_BLUE = '#8FD4FF';
const WHITE = '#F4FFF0';

/** Timeline beats (s). */
const T_COLLAR = 0.04;
const T_CRACKS = [0.3, 0.48, 0.66] as const;
const T_ICE = 0.8;
const T_BEATS = [0.98, 1.2] as const;
const T_BREAK = 1.4;
const T_KAKAROT = 1.5;
const T_CUTIN = 1.7;
const T_GROW = 2.3;
const T_SWELLS = [2.36, 2.6, 2.84] as const;
const T_METEOR = 3.16;
const T_DROP = 3.5;
const T_IMPACT = 3.66;
const T_HERO_CUT = 3.72;
const T_HERO = 4.24;
const T_SETTLE = 5.62;

/** Portrait calibration (public/assets/portraits/broly.webp, 640 × 768): eyes ≈ (337,248) and (387,247). */
const IMG_EYE_L: readonly [number, number] = [337 / 640, 248 / 768];
const IMG_EYE_R: readonly [number, number] = [387 / 640, 247 / 768];
const FACE_FOCUS: readonly [number, number] = [0.56, 0.33];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [0.024, 0.11];
const EYE_R: readonly [number, number] = [0.095, 0.111];

const COLLAR_AT = new THREE.Vector3(0, 1.52, -0.3);
const METEOR_AT = new THREE.Vector3(0, 4.3, -0.7);
const GIANT_AT = new THREE.Vector3(0, 2.9, -3.7);

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicNodeMaterial {
  return fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }));
}

/** A ball of ki: white-green core, emerald body, boiling surface (fresnel + noise). */
function makeEnergyBall(fx: FxScope, radius: number): { mesh: THREE.Mesh; amp: FU } {
  const amp = uniform(0);
  const t = fx.vfx.simTime;
  const f = abs(dot(normalView, positionViewDirection));
  const boil = mx_noise_float(vec3(uv().x.mul(16.0), uv().y.mul(8.0).sub(t.mul(2.6)), t.mul(0.7))).mul(0.5).add(0.5);
  const core = f.pow(2.6);
  const mat = additiveMat(fx);
  mat.colorNode = mix(color(GREEN), color(GREEN_HOT), core.add(boil.mul(0.3)).min(1.0)).mul(float(1.3).add(core.mul(1.5)));
  mat.opacityNode = core.mul(0.65).add(boil.mul(0.4)).add(0.12).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.SphereGeometry(radius, 36, 22)), mat));
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp };
}

/**
 * The control collar: six gold arcs round a ring (the gaps between them are where it cracks, green light
 * pouring through), and the blue gem at the front. Built so it can be pulled apart piece by piece.
 */
function makeCollar(fx: FxScope): { group: THREE.Group; arcs: THREE.Mesh[]; gem: THREE.Mesh; leaks: THREE.Mesh[]; leakMat: THREE.MeshBasicNodeMaterial; mats: THREE.Material[] } {
  const group = fx.add(new THREE.Group());
  group.position.copy(COLLAR_AT);
  group.rotation.x = -0.35;
  group.visible = false;
  const gold = solidMat({ fx }, '#D9A93A', { metal: 0.9, rough: 0.28, emissive: '#3A2808', emissiveIntensity: 0.6 });
  const gemMat = solidMat({ fx }, GEM, { metal: 0.2, rough: 0.05, emissive: '#2244AA', emissiveIntensity: 1.2 });
  const N = 6;
  const R = 0.34;
  const gap = 0.05;
  const arcGeo = fx.track(new THREE.TorusGeometry(R, 0.05, 10, 24, (Math.PI * 2) / N - gap));
  const arcs: THREE.Mesh[] = [];
  for (let i = 0; i < N; i++) {
    const m = new THREE.Mesh(arcGeo, gold);
    m.rotation.z = (i / N) * Math.PI * 2 + gap / 2 - Math.PI / 2 + Math.PI / N;
    m.scale.z = 1.6; // a flat band
    group.add(m);
    arcs.push(m);
  }
  const gem = new THREE.Mesh(fx.track(new THREE.SphereGeometry(0.07, 18, 12)), gemMat);
  gem.scale.set(1, 1.25, 0.6);
  gem.position.set(0, -R, 0.07);
  group.add(gem);
  // the light leaking through the gaps (one glowing sliver per gap)
  const leakMat = additiveMat(fx, THREE.DoubleSide);
  leakMat.colorNode = color(GREEN_HOT).mul(1.8);
  leakMat.opacityNode = float(1);
  const leakGeo = fx.track(new THREE.PlaneGeometry(0.018, 0.14));
  const leaks: THREE.Mesh[] = [];
  for (let i = 0; i < N; i++) {
    // the gap before arc i
    const a = (i / N) * Math.PI * 2 - Math.PI / 2 + Math.PI / N;
    const m = new THREE.Mesh(leakGeo, leakMat);
    m.position.set(Math.cos(a) * R, Math.sin(a) * R, 0.03);
    m.rotation.z = a - Math.PI / 2;
    m.scale.setScalar(0.001);
    m.renderOrder = 20;
    group.add(m);
    leaks.push(m);
  }
  return { group, arcs, gem, leaks, leakMat, mats: [gold, gemMat] };
}

/** The arctic ice: a thicket of hexagonal crystal spikes round the pedestal, with a green heart beating inside. */
function makeIce(fx: FxScope, disc: THREE.Vector3): { group: THREE.Group; mat: THREE.MeshStandardNodeMaterial; heart: FU } {
  const heart = uniform(0);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(ICE), roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.88 }));
  const p = uv();
  const frost = mx_noise_float(vec3(p.x.mul(6.0), p.y.mul(14.0), 0.3)).mul(0.5).add(0.5);
  mat.colorNode = mix(color(ICE_BLUE), color(ICE), frost);
  mat.emissiveNode = mix(color('#2A6A90').mul(0.5), color(GREEN).mul(1.1), heart).mul(p.y.oneMinus().mul(0.7).add(0.3));
  const N = 46;
  const geo = fx.track(new THREE.ConeGeometry(0.13, 1, 6, 1));
  geo.translate(0, 0.5, 0);
  const inst = new THREE.InstancedMesh(geo, mat, N);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const pos = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
    const ring = i % 3 === 0 ? 0.55 : i % 3 === 1 ? 1.15 : 1.9;
    const r = ring + Math.sin(i * 3.7) * 0.18;
    pos.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    // lean outwards, a little random
    const lean = 0.25 + (Math.sin(i * 5.1) * 0.5 + 0.5) * 0.45;
    e.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean);
    q.setFromEuler(e);
    const h = (ring < 1 ? 1.4 : ring < 1.5 ? 1.0 : 0.62) * (0.7 + (Math.sin(i * 9.1) * 0.5 + 0.5) * 0.6);
    const w = 0.8 + (Math.sin(i * 2.3) * 0.5 + 0.5) * 0.9;
    s.set(w, h, w);
    m.compose(pos, q, s);
    inst.setMatrixAt(i, m);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.frustumCulled = false;
  const group = fx.add(new THREE.Group());
  group.position.set(disc.x, disc.y - 0.02, disc.z);
  group.add(inst);
  group.visible = false;
  return { group, mat, heart };
}

const legendaryWrath: CinematicDef = {
  id: 'legendary-wrath',
  title: 'GIGANTIC METEOR // LEGGENDARIO',
  subtitle: 'Broly — Kakarot… KAKAROT!!',
  owner: 'broly',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const collar = makeCollar(fx);
    const ice = makeIce(fx, disc);
    const meteor = makeEnergyBall(fx, 1.0);
    meteor.mesh.position.copy(METEOR_AT);

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.58, key: 0.06, duration: 0.3 });
    c.caption(0.14, { speaker: 'Broly', line: 'Kakarot…', original: 'カカロット…', cps: 14, hold: 0.3 });

    // S1 — the collar in the dark, cracking
    const cT: [number, number, number] = [COLLAR_AT.x, COLLAR_AT.y - 0.06, COLLAR_AT.z];
    c.shot(0, orbit({ target: cT, yaw: -16, pitch: 8, dist: 1.5, fov: 34 }), {
      to: orbit({ target: cT, yaw: -6, pitch: 4, dist: 1.2, fov: 32 }),
      hold: T_ICE,
      roll: -0.05,
      rollTo: 0.01,
    });
    tl.set(collar.group, { visible: true }, T_COLLAR);
    tl.fromTo(collar.mats, { opacity: 0 }, { opacity: 1, duration: 0.18, immediateRender: false }, T_COLLAR);
    tl.call(() => {
      fx.light([COLLAR_AT.x + 0.6, COLLAR_AT.y + 0.6, COLLAR_AT.z + 0.9], { color: '#FFE2A8', intensity: 3, distance: 3.5, duration: 0.9, attack: 0.2 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.5 });
    }, [], T_COLLAR);
    const readout = c.stamp(0.24, { text: 'CONTROLLO 100%', font: 'mono', x: 0.5, y: 0.2, size: 0.028, color: GOLD, enter: 'fade', hold: 0.46, out: 0.08, letterSpacing: '0.4em' });
    const leakOrder = [1, 4, 2] as const;
    T_CRACKS.forEach((t, i) => {
      const leak = collar.leaks[leakOrder[i]!]!;
      tl.fromTo(leak.scale, { x: 0.001, y: 0.001, z: 1 }, { x: 1, y: 1.3, z: 1, duration: 0.06, ease: 'power3.out', immediateRender: false }, t);
      tl.to(collar.group.position, { x: COLLAR_AT.x + (i % 2 ? 0.012 : -0.012), duration: 0.025, yoyo: true, repeat: 3, ease: 'none' }, t);
      tl.call(() => {
        fx.sfx('clash_crack', { volume: 0.4 + i * 0.1, rate: 0.9 - i * 0.12 });
        leak.updateWorldMatrix(true, false);
        const at = new THREE.Vector3().setFromMatrixPosition(leak.matrixWorld);
        fx.burst({ count: 14, at, spread: 0.02, velocity: { radial: [0.6, 1.6] }, life: [0.25, 0.45], size: [0.012, 0.024], color: [GREEN, GREEN_HOT], shape: 'spark', stretch: 0.03, intensity: 3 });
        fx.light(at, { color: GREEN, intensity: 2 + i, distance: 1.6, duration: 0.3 });
        readout.textContent = ['CONTROLLO 61%', 'CONTROLLO 23%', 'CONTROLLO ERR'][i]!;
      }, [], t);
    });

    // S2 — the arctic ice round the pedestal, a green heart beating inside it
    c.shot(T_ICE, orbit({ target: [0, 0.95, -0.55], yaw: 30, pitch: 4, dist: 4.6, fov: 44 }), {
      to: orbit({ target: [0, 1.0, -0.55], yaw: 22, pitch: 2, dist: 4.0, fov: 44 }),
      hold: T_KAKAROT - T_ICE,
      roll: 0.04,
      rollTo: 0,
    });
    tl.set(ice.group, { visible: true }, T_ICE);
    tl.fromTo(ice.group.scale, { y: 0.6 }, { y: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_ICE);
    tl.call(() => {
      fx.sfx('vfx_frost', { volume: 0.55, rate: 0.8 });
      fx.ambience(0.08, 0.3);
      fx.haze('#16384A', 0.9, 0.6);
      fx.key({ color: '#BFE4FF', intensity: 0.5, duration: 0.3 });
      fx.light([0.8, 2.6, 1.2], { color: '#BFE4FF', intensity: 6, distance: 8, duration: 0.8, attack: 0.1 });
      fx.stream({ rate: 26, duration: 0.6, count: 0, at: [disc.x, 1.2, disc.z], spread: [2.4, 1.0, 2.0], velocity: { dir: [0, -1, 0], cone: 0.5, speed: [0.1, 0.3] }, life: [0.6, 0.9], size: [0.015, 0.03], color: [ICE, '#FFFFFF'], shape: 'star', intensity: 1.4 });
    }, [], T_ICE);
    T_BEATS.forEach((t, i) => {
      tl.fromTo(ice.heart, { value: 0 }, { value: 0.45 + i * 0.25, duration: 0.05, ease: 'power2.out', immediateRender: false }, t);
      tl.to(ice.heart, { value: 0.1, duration: 0.16, ease: 'power2.in' }, t + 0.06);
      tl.call(() => {
        fx.sfx('clash_hit', { volume: 0.4 + i * 0.15, rate: 0.45 });
        fx.light([disc.x, 0.9, disc.z], { color: GREEN, intensity: 4 + i * 3, distance: 4, duration: 0.25 });
        fx.shake(0.1 + i * 0.08);
        fx.edgeGlow(GREEN, 0.18 + i * 0.12, 0.05);
      }, [], t);
    });
    // the collar snaps, the ice blows apart
    collar.arcs.forEach((a, i) => {
      const ang = (i / collar.arcs.length) * Math.PI * 2;
      tl.to(a.position, { x: Math.cos(ang) * 1.6, y: Math.sin(ang) * 1.6 + 0.3, z: 0.4, duration: 0.5, ease: 'power2.out' }, T_BREAK);
      tl.to(a.rotation, { x: 2 + i, y: 1.5 - i * 0.6, duration: 0.5, ease: 'power1.out' }, T_BREAK);
    });
    tl.to(collar.gem.position, { y: -1.2, z: 0.9, duration: 0.5, ease: 'power2.in' }, T_BREAK);
    tl.to(collar.leakMat, { opacity: 0, duration: 0.08 }, T_BREAK);
    tl.set(collar.group, { visible: false }, T_KAKAROT + 0.02);
    tl.set(ice.heart, { value: 1.2 }, T_BREAK);
    tl.to(ice.group.scale, { x: 1.3, y: 0.02, z: 1.3, duration: 0.1, ease: 'power3.in' }, T_BREAK + 0.02);
    tl.set(ice.group, { visible: false }, T_BREAK + 0.12);
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.65, rate: 0.7 });
      fx.sfx('clash_crack', { volume: 0.6, rate: 0.6 });
      fx.flash(GREEN_HOT, 0.14, 0.2);
      fx.shake(0.4);
      fx.hitStop(0.05, 0.05);
      fx.burst({ count: 150, at: [disc.x, 0.8, disc.z], spread: [1.4, 0.5, 1.4], velocity: { radial: [3, 7], dir: [0, 1, 0], cone: 1.0, speed: [1, 3] }, life: [0.6, 1.0], size: [0.04, 0.1], color: [ICE, ICE_BLUE, '#FFFFFF'], shape: 'shard', solid: 'glass', spin: [-12, 12], gravity: 5, drag: 1, blend: 'alpha', intensity: 1.2 });
      fx.burst({ count: 40, at: COLLAR_AT, spread: 0.3, velocity: { radial: [2, 5] }, life: [0.5, 0.8], size: [0.03, 0.06], color: [GOLD, '#D9A93A'], shape: 'shard', solid: 'metal', spin: [-10, 10], gravity: 4, drag: 1, intensity: 2 });
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: GREEN, radius: 5, duration: 0.5, facing: 'y', intensity: 2.4, thickness: 0.05 });
      fx.light([disc.x, 1.0, disc.z], { color: GREEN, intensity: 26, distance: 10, duration: 0.6 });
    }, [], T_BREAK);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — KAKAROT!! The Legendary Super Saiyan in the haze, the emerald aura exploding
    c.shot(T_KAKAROT, orbit({ target: [0, 2.9, -2.6], yaw: 10, pitch: -16, dist: 6.8, fov: 54 }), {
      to: orbit({ target: [0, 3.0, -2.6], yaw: 4, pitch: -13, dist: 6.0, fov: 52 }),
      hold: T_GROW - T_KAKAROT,
      roll: -0.08,
      rollTo: -0.02,
    });
    const app = c.apparition(T_KAKAROT, {
      look: 'duotone',
      colorA: '#04140A',
      colorB: GREEN_HOT,
      at: [GIANT_AT.x, GIANT_AT.y, GIANT_AT.z],
      height: 4.8,
      from: 'center',
      in: 0.24,
      hold: 1.46,
      out: 0.16,
      intensity: 1.0,
    });
    c.stamp(T_KAKAROT + 0.08, { text: 'KAKAROT!!', font: 'display', x: 0.5, y: 0.3, size: 0.2, color: GREEN_HOT, enter: 'slam', hold: 0.34, out: 0.1, letterSpacing: '0.02em' });
    c.caption(T_KAKAROT + 0.04, { speaker: 'Broly', line: 'KAKAROT!!', original: 'カカロットォォッ！！', cps: 30, hold: 0.5 });
    c.tableQuake(T_KAKAROT + 0.04, { height: 0.24, tilt: 0.16, duration: 0.6, stagger: 0.02 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_rumble', { volume: 0.85, rate: 0.8 });
      fx.sfx('vfx_aura', { volume: 0.7, rate: 0.75 });
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.6, delay: 0.04 });
      fx.pillar([GIANT_AT.x, 0, GIANT_AT.z - 0.15], { color: GREEN, radius: 2.6, height: 9, duration: 1.8, intensity: 0.45, swirl: 1.1 });
      fx.flash(GREEN, 0.14, 0.2);
      fx.shake(0.55);
      fx.haze(GREEN_DEEP, 0.8, 0.6);
      fx.ambience(0.16, 0.2);
      fx.post('exposure', 0.82, 0.2);
      fx.key({ color: GREEN, intensity: 0.6, duration: 0.2 });
      fx.shockwave([GIANT_AT.x, 2.6, GIANT_AT.z + 0.6], { color: GREEN, radius: 7, duration: 0.6, facing: 'camera', intensity: 2.4, thickness: 0.04 });
      fx.shock([GIANT_AT.x, 2.6, GIANT_AT.z + 0.6], { strength: 0.06, duration: 0.5, radius: 1.3 });
      fx.light([0, 2.4, -2.4], { color: GREEN, intensity: 12, distance: 12, duration: 1.6, attack: 0.05 });
      for (const side of [-1, 1]) fx.stream({ rate: 70, duration: 1.6, count: 0, at: [GIANT_AT.x + side * 1.7, 0.6, GIANT_AT.z + 0.5], spread: [0.6, 0.4, 0.4], velocity: { dir: [-side * 0.15, 1, 0], cone: 0.2, speed: [3, 6] }, life: [0.5, 0.9], size: [0.04, 0.09], color: [GREEN, GREEN_HOT, '#7BFF8E'], shape: 'ember', drag: 0.4, intensity: 1.8 });
    }, [], T_KAKAROT);
    // green lightning crawling up the aura
    for (let i = 0; i < 5; i++) {
      tl.call(() => {
        const x = (i % 2 ? 1 : -1) * (1.2 + (i % 3) * 0.5);
        fx.bolt([x, 0.8 + i * 0.2, GIANT_AT.z + 0.6], [x * 0.6, 3.6 + (i % 2) * 0.8, GIANT_AT.z + 0.6], { color: GREEN_HOT, segments: 10, jitter: 0.16, branches: 2, duration: 0.18, width: 0.03, intensity: 4 });
        if (i % 2 === 0) fx.sfx('vfx_lightning', { volume: 0.3, rate: 1.1 + i * 0.05 });
      }, [], T_KAKAROT + 0.12 + i * 0.14);
    }
    // the cut-in: the white, pupil-less eyes
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'right',
      y: 0.72,
      height: 0.21,
      window: 0.42,
      windowX: 0.6,
      label: 'カカロット',
      labelFont: 'cjk',
      labelSide: 'left',
      sublabel: 'super saiyan leggendario',
      colorA: '#05180A',
      colorB: GREEN,
      in: 0.1,
      hold: 0.34,
      out: 0.08,
      seed: 41,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '46px',
          height: '20px',
          marginLeft: '-23px',
          marginTop: '-10px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,1) 0%, rgba(220,255,210,0.8) 34%, rgba(80,255,120,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.15, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0.6, scale: 1, duration: 0.2 }, T_CUTIN + 0.2);
    }

    // S4 — LEGENDARY: on every heartbeat he grows; the power keeps climbing
    c.shot(T_GROW, orbit({ target: [0, 2.4, -2.2], yaw: -24, pitch: 2, dist: 8.4, fov: 48 }), {
      to: orbit({ target: [0, 2.6, -2.2], yaw: -16, pitch: 0, dist: 7.6, fov: 48 }),
      hold: T_METEOR - T_GROW,
      roll: 0.05,
      rollTo: 0,
    });
    const power = c.stamp(T_GROW + 0.04, { text: 'POTENZA 180%', font: 'mono', x: 0.5, y: 0.8, size: 0.03, color: GOLD, enter: 'wipe', hold: 0.52, out: 0.08, letterSpacing: '0.4em' });
    c.stamp(T_GROW + 0.06, { text: 'SUPER SAIYAN LEGGENDARIO', font: 'mono', x: 0.5, y: 0.2, size: 0.026, color: GREEN_HOT, enter: 'wipe', hold: 0.48, out: 0.08, letterSpacing: '0.5em' });
    T_SWELLS.forEach((t, i) => {
      const k = 1.08 + i * 0.1;
      tl.to(app.mesh.scale, { x: k, y: k, duration: 0.07, ease: 'power3.out' }, t);
      tl.to(app.warp, { value: 0.5, duration: 0.05 }, t);
      tl.to(app.warp, { value: 0, duration: 0.18 }, t + 0.06);
      tl.call(() => {
        fx.sfx('clash_hit', { volume: 0.5 + i * 0.15, rate: 0.5 - i * 0.05 });
        fx.sfx('mythic_charge', { volume: 0.25 + i * 0.1, rate: 0.7 + i * 0.15 });
        fx.shockwave([GIANT_AT.x, 2.4, GIANT_AT.z + 0.8], { color: i === 2 ? GREEN_HOT : GREEN, radius: 4 + i * 2.5, duration: 0.5, facing: 'camera', intensity: 2 + i * 0.6, thickness: 0.04 });
        fx.shake(0.2 + i * 0.12);
        fx.light([0, 2.4, -2.0], { color: GREEN, intensity: 8 + i * 5, distance: 12, duration: 0.4 });
        fx.burst({ count: 60 + i * 40, at: [GIANT_AT.x, 2.6, GIANT_AT.z + 0.8], spread: 0.8, velocity: { radial: [3 + i * 2, 6 + i * 3] }, life: [0.4, 0.7], size: [0.03, 0.07], color: [GREEN, GREEN_HOT], shape: 'spark', stretch: 0.06, drag: 1.5, intensity: 2.6 });
        power.textContent = ['POTENZA 180%', 'POTENZA 540%', 'POTENZA ∞'][i]!;
        if (i === 2) {
          fx.flash(GREEN_HOT, 0.2, 0.2);
          fx.edgeGlow(GREEN, 0.5, 0.06);
        }
      }, [], t);
    });
    c.ramp(T_SWELLS[2] + 0.03, 0.3, { in: 0.04, hold: 0.14, out: 0.1 });

    // S5 — GIGANTIC METEOR: a green sphere forms above the pedestal… and is hurled down into it
    c.shot(T_METEOR, SHOT.overTable(1, { yaw: 50, pitch: -2, dist: 7.6, fov: 52, target: [0, 3.3, -0.6] }), {
      to: SHOT.overTable(1, { yaw: 44, pitch: 0, dist: 7.0, fov: 52, target: [0, 2.9, -0.6] }),
      hold: T_HERO_CUT - T_METEOR,
      roll: 0.06,
      rollTo: 0.0,
    });
    tl.to(app.reveal, { value: 0, duration: 0.1 }, T_METEOR - 0.08);
    tl.set(meteor.mesh, { visible: true }, T_METEOR);
    tl.fromTo(meteor.amp, { value: 0 }, { value: 1, duration: 0.12, immediateRender: false }, T_METEOR);
    tl.fromTo(meteor.mesh.scale, { x: 0.1, y: 0.1, z: 0.1 }, { x: 1, y: 1, z: 1, duration: T_DROP - T_METEOR, ease: 'power2.out', immediateRender: false }, T_METEOR);
    tl.fromTo(meteor.mesh.position, { y: METEOR_AT.y }, { y: disc.y + 0.6, duration: T_IMPACT - T_DROP, ease: 'power3.in', immediateRender: false }, T_DROP);
    tl.set(meteor.mesh, { visible: false }, T_IMPACT);
    c.stamp(T_METEOR + 0.1, { text: 'GIGANTIC METEOR', font: 'syne', x: 0.5, y: 0.24, size: 0.09, color: GREEN_HOT, enter: 'slam', hold: 0.3, out: 0.08, letterSpacing: '0.02em' });
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.55, rate: 0.6 });
      fx.sfx('vfx_aura', { volume: 0.4, rate: 0.6 });
      fx.light(METEOR_AT, { color: GREEN, intensity: 18, distance: 10, duration: 0.6, attack: 0.25 });
      fx.burst({ count: 120, at: METEOR_AT, ring: { radius: [1.6, 2.6], axis: 'z' }, velocity: { radial: [-5, -3] }, life: [0.3, 0.4], size: [0.03, 0.06], color: [GREEN, GREEN_HOT], shape: 'spark', stretch: 0.05, intensity: 2.4 });
    }, [], T_METEOR);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.6, rate: 0.6 }), [], T_DROP);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // impact: the slab rises out of the green crater
    reveal(ctx, tl, T_IMPACT);
    enterFrom(ctx, tl, T_IMPACT, { offset: [0, -0.7, 0.1], scale: 0.55, rot: [0.25, 0, 0], duration: 0.36, ease: 'back.out(1.6)' });
    squash(ctx, tl, T_IMPACT + 0.34, 0.1, 0.3);
    c.tableQuake(T_IMPACT + 0.02, { height: 0.3, tilt: 0.2, duration: 0.6, stagger: 0.015 });
    c.lightsUp(T_IMPACT, { ambience: 0.26, exposure: 0.92, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.85, rate: 0.75 });
      fx.sfx('mythic_punch', { volume: 0.5, rate: 0.7 });
      fx.flash(GREEN_HOT, 0.28, 0.22);
      fx.shake(0.7);
      fx.hitStop(0.06, 0.05);
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: GREEN, radius: 9, duration: 0.7, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.crack([disc.x, 0.05, disc.z + 0.3], { color: GREEN, radius: 3.0, duration: 1.6, intensity: 3, scale: 3.4 });
      fx.burst({ count: 320, at: [disc.x, disc.y + 0.4, disc.z], spread: 0.3, velocity: { radial: [4, 10] }, life: [0.5, 0.9], size: [0.03, 0.07], color: [GREEN, GREEN_HOT, WHITE], shape: 'spark', stretch: 0.06, drag: 1.6, intensity: 3 });
      fx.burst({ count: 70, at: [disc.x, disc.y + 0.2, disc.z], spread: 0.5, velocity: { dir: [0, 1, 0], cone: 1.1, speed: [2, 5] }, life: [0.7, 1.1], size: [0.05, 0.12], color: ['#2A2622', '#3A4038'], shape: 'shard', spin: [-10, 10], gravity: 6, drag: 1, blend: 'alpha', intensity: 1 });
      fx.light([disc.x, 1.0, disc.z + 0.4], { color: GREEN, intensity: 30, distance: 14, duration: 0.9 });
      fx.key({ color: '#E8FFE0', angle: 0.24, duration: 0.4 });
      fx.post('edgeGlow', 0, 0.5);
    }, [], T_IMPACT);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.0, pitch: -13, yaw: 12, fov: 50 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -8, yaw: 4, fov: 45 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: 0.07,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    c.heroFrame(T_HERO, { color: GREEN, flareColor: '#EFFFE6', flash: 0.06 });
    // the aura keeps burning round the slab
    tl.call(() => {
      fx.stream({ rate: 70, duration: 1.1, count: 0, at: [core.x, core.y - 0.9, core.z], spread: [0.65, 0.05, 0.25], velocity: { dir: [0, 1, 0], cone: 0.15, speed: [1.6, 2.8] }, life: [0.45, 0.7], size: [0.03, 0.07], color: [GREEN, GREEN_HOT], shape: 'ember', drag: 0.5, intensity: 1.8 });
      fx.stream({ rate: 26, duration: 1.0, count: 0, at: [core.x, core.y, core.z], spread: [0.7, 0.9, 0.2], velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.8] }, life: [0.4, 0.6], size: [0.01, 0.02], color: [WHITE, GREEN_HOT], shape: 'spark', stretch: 0.03, intensity: 2.4 });
      fx.pedestalGlow(GREEN, 4, 0.3);
    }, [], T_HERO + 0.06);
    // a last crackle of green lightning over the slab
    tl.call(() => {
      fx.bolt([core.x - 0.6, core.y - 0.6, core.z + 0.1], [core.x + 0.5, core.y + 0.8, core.z + 0.1], { color: GREEN_HOT, segments: 8, jitter: 0.2, branches: 1, duration: 0.16, width: 0.02, intensity: 3.5 });
      fx.sfx('vfx_lightning', { volume: 0.3, rate: 1.3 });
    }, [], T_HERO + 0.5);

    // the white eyes glint on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.3, size: 0.12, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.24, size: 0.05, endScale: 2.2, color: GREEN, shape: 'ring', intensity: 2 });
      }
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.75 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_HERO + 0.78);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default legendaryWrath;
