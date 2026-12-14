import * as THREE from 'three/webgpu';
import { abs, color, float, max, mix, mx_noise_float, positionLocal, smoothstep, uniform, uv, dot, normalView, positionViewDirection } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat } from '../signatures/kit';
import type { CameraPose } from '../../engine/CameraRig';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  GIUDIZIO DELL'ALFA — Arceus (Pokémon)                                ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «L'UOVO NEL CAOS»  Before anything, the void of chaos: dark matter swirling in the dark of the vault
 *                and, alone in it, an EGG. Gold cracks spread across its shell, light leaks out… it HATCHES in a flash.
 *                Caption: «In principio c'era solo il caos.»
 *  S2 1.00–1.78  «LE MILLE BRACCIA»  Out of the light burst a thousand golden arms, reaching in every direction —
 *                the universe being shaped — then they draw back into one point. Caption (the Pokédex, n. 493):
 *                «Plasmò l'universo con le sue mille braccia.»
 *
 *  II · MANIFESTAZIONE
 *  S3 1.78–2.60  «L'ALFA»  Wide and low: the GOLDEN CROSS-WHEEL forms, huge, behind the pedestal (torus, four spikes,
 *                four green gems) and ARCEUS towers in the haze (ivory/gold duotone silhouette). The CUT-IN on its
 *                green eye with its cry: «ARCEUUUS!».
 *  S4 2.60–3.30  «LE LASTRE»  Medium, circling the wheel: the sixteen PLATES fly in from the dark and lock into orbit
 *                around it, one colour per type; the wheel's gems, the haze and the key light cycle through the types
 *                (Multitipo) faster and faster.
 *  S5 3.30–4.12  «GIUDIZIO»  Looking straight up: a golden halo opens in the sky and the lights of JUDGMENT rain down,
 *                each one a type colour (sfxKey mythic_star); whip down to the wide high shot as they strike the
 *                whole table — RALENTI on the first wave, every slab jumps. Caption: «Giudizio.»
 *
 *  III · HERO FRAME
 *  S6 4.12–5.95  THE HALL OF ORIGIN: a STAIRWAY OF LIGHT rises step by step behind the pedestal into the sky; the slab
 *                glides down it to the pedestal, the gold wheel framing it like the ring round Arceus's body. HERO
 *                FRAME + title at 4.55; its green eye glints. settle 5.74.
 *
 *  Source nods: the Original One hatched from an egg in the chaos · the thousand arms that shaped the universe · the
 *  golden cruciform wheel with its gems · the Plates and Multitype · Judgment (lights from the sky) · the stairway
 *  to the Hall of Origin · the Pokédex entry (n. 493) · the cut-in cry. All in-engine, no official artwork.
 */

const IVORY = '#F2EFE4';
const GOLD = '#D9B23C';
const GOLD_HOT = '#FFE9A8';
const JADE = '#2FD27A';
const CHAOS = '#1A1030';

/** The plates' / Judgment's type colours (16 plates). */
const TYPES = [
  '#EE8130', // fire
  '#6390F0', // water
  '#F7D02C', // electric
  '#7AC74C', // grass
  '#96D9D6', // ice
  '#C22E28', // fighting
  '#A33EA1', // poison
  '#E2BF65', // ground
  '#A98FF3', // flying
  '#F95587', // psychic
  '#A6B91A', // bug
  '#B6A136', // rock
  '#735797', // ghost
  '#6F35FC', // dragon
  '#705746', // dark
  '#B7B7CE', // steel
] as const;

/** Timeline beats (s). */
const T_EGG = 0.05;
const T_CRACK = 0.3;
const T_HATCH = 0.94;
const T_ARMS = 1.0;
const T_RETRACT = 1.52;
const T_WHEEL = 1.78;
const T_CRY = 2.04;
const T_PLATES = 2.6;
const T_CYCLE = 2.86;
const T_JUDGE = 3.3;
const T_WHIP = 3.6;
const T_STRIKE = 3.7;
const T_HERO_CUT = 4.12;
const T_STAIRS = 4.14;
const T_LAND = 4.16;
const T_HERO = 4.55;
const T_EYE = 5.08;
const T_SETTLE = 5.74;

/** Portrait calibration (public/assets/portraits/arceus.webp, 640 × 768): the green eye ≈ (205, 250). */
const FACE_FOCUS: readonly [number, number] = [0.34, 0.33];
/** Slab-local eye (x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE: readonly [number, number] = [-0.163, 0.107];

const EGG_AT = new THREE.Vector3(0, 2.15, -0.7);
const WHEEL_AT = new THREE.Vector3(0, 2.75, -2.7);
const SKY_Y = 7.2;

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
}

/**
 * The egg in the chaos: an ivory shell (fake key light from the upper left), crack ridges of a 3D noise that widen
 * with `crack` and burn gold, a light breathing through the thinnest shell.
 */
function makeEgg(fx: FxScope): { mesh: THREE.Mesh; crack: FU } {
  const crack = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const p = positionLocal;
  const ridge = float(1).sub(abs(mx_noise_float(p.mul(5.2))));
  const ridge2 = float(1).sub(abs(mx_noise_float(p.mul(11.0).add(3.1))));
  const lines = smoothstep(float(1).sub(crack.mul(0.035)), float(1).sub(crack.mul(0.012)), ridge).max(
    smoothstep(float(1).sub(crack.mul(0.02)), float(1).sub(crack.mul(0.006)), ridge2).mul(crack),
  );
  const facing = abs(dot(normalView, positionViewDirection));
  const shade = facing.pow(0.8).mul(0.5).add(p.y.mul(0.5)).add(p.x.mul(-0.4)).add(0.2).clamp(0.08, 0.95);
  const glow = smoothstep(0.8, 1.0, ridge).mul(crack).mul(0.4);
  mat.colorNode = mix(color(IVORY).mul(shade), color(GOLD_HOT).mul(5.0), lines.min(1.0)).add(color(GOLD).mul(glow));
  const mesh = fx.add(new THREE.Mesh(new THREE.SphereGeometry(0.34, 48, 32), mat));
  mesh.scale.set(0.0001, 0.0001, 0.0001);
  mesh.position.copy(EGG_AT);
  mesh.frustumCulled = false;
  return { mesh, crack };
}

/**
 * The thousand arms: 140 instanced golden rays out of one point (flattened Fibonacci sphere), each with its own
 * length and delay. `grow` 0..1 extends them, `retract` 0..1 draws them back. Matrices rewritten only while live.
 */
function makeArms(fx: FxScope, center: THREE.Vector3): { mesh: THREE.InstancedMesh; st: { grow: number; retract: number; live: boolean }; tips: THREE.Vector3[]; update: () => void } {
  const N = 140;
  const geo = new THREE.CylinderGeometry(0.016, 0.005, 1, 5, 1, true);
  geo.translate(0, 0.5, 0);
  const amp = uniform(1);
  const mat = additiveMat(fx);
  const v = uv().y;
  mat.colorNode = mix(color(GOLD).mul(2.2), color(GOLD_HOT).mul(3.4), v.pow(3.0));
  mat.opacityNode = v.mul(0.6).add(0.4).mul(amp).min(1.0);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, N)));
  mesh.frustumCulled = false;
  const dirs: THREE.Vector3[] = [];
  const lens = new Float32Array(N);
  const dels = new Float32Array(N);
  const tips: THREE.Vector3[] = [];
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N;
    const phi = i * 2.39996;
    const y = u * 2 - 1;
    const rh = Math.sqrt(Math.max(0, 1 - y * y));
    const d = new THREE.Vector3(Math.cos(phi) * rh, y, Math.sin(phi) * rh * 0.45).normalize();
    dirs.push(d);
    lens[i] = 2.2 + Math.random() * 4.2;
    dels[i] = Math.random() * 0.35;
    tips.push(center.clone().addScaledVector(d, lens[i]));
  }
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const Y = new THREE.Vector3(0, 1, 0);
  const st = { grow: 0, retract: 0, live: false };
  const update = () => {
    for (let i = 0; i < N; i++) {
      const k = Math.min(1, Math.max(0, (st.grow * 1.35 - dels[i]) / 0.65));
      const e = 1 - Math.pow(1 - k, 3);
      const len = Math.max(0.0001, lens[i] * e * (1 - st.retract));
      q.setFromUnitVectors(Y, dirs[i]);
      s.set(1, len, 1);
      m.compose(center, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update();
  return { mesh, st, tips, update };
}

/**
 * Arceus's golden cross-wheel: a torus with four pointed spikes on the diagonals and four gems on the ring. The gems'
 * colour (and a tint of the gold's glow) is a uniform, cycled through the types.
 */
function makeWheel(fx: FxScope): { group: THREE.Group; gem: THREE.UniformNode<'color', THREE.Color>; glow: FU } {
  const gem = uniform(new THREE.Color(JADE));
  const glow = uniform(0.4);
  const gold = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.92, roughness: 0.3 }));
  gold.colorNode = color('#E2BE55');
  gold.emissiveNode = mix(color('#5A3E08'), gem, 0.25).mul(glow);
  const group = fx.add(new THREE.Group());
  group.add(new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.075, 14, 112), gold));
  const shape = new THREE.Shape();
  shape.moveTo(0.78, -0.11);
  shape.lineTo(1.12, -0.16);
  shape.lineTo(1.24, -0.08);
  shape.lineTo(1.62, 0);
  shape.lineTo(1.24, 0.08);
  shape.lineTo(1.12, 0.16);
  shape.lineTo(0.78, 0.11);
  shape.closePath();
  const spikeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1 });
  spikeGeo.translate(0, 0, -0.04);
  const gemMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  gemMat.colorNode = gem.mul(1.1);
  const gemGeo = new THREE.SphereGeometry(0.085, 20, 14);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const spike = new THREE.Mesh(spikeGeo, gold);
    spike.rotation.z = a;
    group.add(spike);
    const g = new THREE.Mesh(gemGeo, gemMat);
    g.position.set(Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0.08);
    g.scale.set(1, 1.35, 0.6);
    g.rotation.z = a;
    group.add(g);
  }
  group.position.copy(WHEEL_AT);
  group.scale.setScalar(0.0001);
  group.traverse((o) => (o.frustumCulled = false));
  return { group, gem, glow };
}

/** A Plate: a pale stone tablet with an engraved rim and a generic sigil (tinted per type by the material colour). */
function drawPlate(c: CanvasRenderingContext2D, w: number, h: number): void {
  const r = w * 0.12;
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.moveTo(r, 0);
  c.lineTo(w - r, 0);
  c.quadraticCurveTo(w, 0, w, r);
  c.lineTo(w, h - r);
  c.quadraticCurveTo(w, h, w - r, h);
  c.lineTo(r, h);
  c.quadraticCurveTo(0, h, 0, h - r);
  c.lineTo(0, r);
  c.quadraticCurveTo(0, 0, r, 0);
  c.fill();
  c.strokeStyle = 'rgba(40,30,20,0.55)';
  c.lineWidth = w * 0.045;
  c.strokeRect(w * 0.12, h * 0.09, w * 0.76, h * 0.82);
  c.lineWidth = w * 0.05;
  c.beginPath();
  c.arc(w / 2, h / 2, w * 0.2, 0, Math.PI * 2);
  c.moveTo(w / 2, h * 0.22);
  c.lineTo(w / 2, h * 0.78);
  c.moveTo(w * 0.3, h / 2);
  c.lineTo(w * 0.7, h / 2);
  c.stroke();
}

/** One step of the stairway of light: bright edges, a faint body (uv of every box face). */
function makeStepMat(fx: FxScope): { mat: THREE.MeshBasicNodeMaterial; amp: FU } {
  const amp = uniform(0);
  const mat = additiveMat(fx);
  const e = max(smoothstep(0.1, 0.0, uv().x).max(smoothstep(0.9, 1.0, uv().x)), smoothstep(0.14, 0.0, uv().y).max(smoothstep(0.86, 1.0, uv().y)));
  mat.colorNode = mix(color(IVORY).mul(1.4), color(GOLD_HOT).mul(3.0), e);
  mat.opacityNode = e.mul(0.85).add(0.18).mul(amp).min(1.0);
  return { mat, amp };
}

const P_EGG_A: CameraPose = orbit({ target: [EGG_AT.x, EGG_AT.y, EGG_AT.z], yaw: -14, pitch: 4, dist: 2.6, fov: 36 });
const P_EGG_B: CameraPose = orbit({ target: [EGG_AT.x, EGG_AT.y, EGG_AT.z], yaw: -6, pitch: 2, dist: 2.0, fov: 36 });
const P_SKY_A: CameraPose = { position: [0.3, 1.05, 3.3], target: [0, 6.2, -1.3], fov: 64 };
const P_SKY_B: CameraPose = { position: [0.2, 1.0, 3.1], target: [0, 6.6, -1.4], fov: 62 };

const alphaJudgment: CinematicDef = {
  id: 'alpha-judgment',
  title: "GIUDIZIO DELL'ALFA",
  subtitle: "Arceus — plasmò l'universo con mille braccia",
  owner: 'arceus',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const cam = fx.camera;
    const tmp = new THREE.Vector3();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const egg = makeEgg(fx);
    const arms = makeArms(fx, EGG_AT);
    arms.mesh.visible = true;
    const wheel = makeWheel(fx);
    const plateTex = canvasTex({ fx }, drawPlate, 128, 1.4);
    const plateGeo = fx.track(new THREE.PlaneGeometry(0.3, 0.42));
    const plates = TYPES.map((hex) => {
      const m = fx.add(new THREE.Mesh(plateGeo, spriteMat({ fx }, plateTex, { blend: 'alpha', color: hex, opacity: 1 })));
      m.userData.sharedGeometry = true;
      m.renderOrder = 26;
      m.frustumCulled = false;
      m.scale.setScalar(0.0001);
      return m;
    });
    const plateFrom = plates.map((_, i) => {
      const a = (i / plates.length) * Math.PI * 2 + 0.3;
      return new THREE.Vector3(Math.cos(a) * 7.5, WHEEL_AT.y + Math.sin(a) * 4.0, WHEEL_AT.z + 3.5);
    });
    const plateK = plates.map(() => ({ p: 0 }));
    const step = makeStepMat(fx);
    const stepGeo = fx.track(new THREE.BoxGeometry(1, 1, 1));
    const STEPS = 11;
    const steps = Array.from({ length: STEPS }, (_, i) => {
      const m = fx.add(new THREE.Mesh(stepGeo, step.mat));
      m.userData.sharedGeometry = true;
      m.position.set(0, 0.42 + i * 0.44, -1.45 - i * 0.22);
      m.scale.set(0.0001, 0.05, 0.34);
      m.frustumCulled = false;
      m.renderOrder = 4;
      return m;
    });
    const cyc = { k: 0, speed: 0, on: false };
    const typeCol = new THREE.Color();
    let plateSpin = 0;
    let platesLive = false;

    fx.onUpdate((dt) => {
      if (arms.st.live) arms.update();
      egg.mesh.rotation.y += dt * 0.6;
      wheel.group.rotation.z -= dt * 0.35;
      if (cyc.on) {
        cyc.k += dt * cyc.speed;
        const i = Math.floor(cyc.k) % TYPES.length;
        typeCol.set(TYPES[i]);
        wheel.gem.value.copy(typeCol);
      }
      if (platesLive) {
        plateSpin += dt * 0.9;
        for (let i = 0; i < plates.length; i++) {
          const a = plateSpin + (i / plates.length) * Math.PI * 2;
          const k = plateK[i].p;
          const e = 1 - Math.pow(1 - k, 3);
          const ox = WHEEL_AT.x + Math.cos(a) * 2.25;
          const oy = WHEEL_AT.y + Math.sin(a) * 2.25;
          const oz = WHEEL_AT.z + 0.35;
          const f = plateFrom[i];
          plates[i].position.set(f.x + (ox - f.x) * e, f.y + (oy - f.y) * e, f.z + (oz - f.z) * e);
          plates[i].rotation.set(0, Math.sin(a * 2) * 0.25 * (1 - e) + (1 - e) * 3, a - Math.PI / 2);
        }
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.7, key: 0.12, duration: 0.35 });
    tl.call(() => {
      fx.haze(CHAOS, 1.3, 0.5);
      fx.pedestalGlow(CHAOS, 0.4, 0.4);
      fx.edgeGlow('#3A2A5A', 0.25, 0.4);
      fx.sfx('vfx_cosmic', { volume: 0.5, rate: 0.62 });
      fx.sfx('vfx_shadow', { volume: 0.3, rate: 0.55 });
      // the chaos: dark matter churning around the egg
      fx.stream({
        rate: 90,
        duration: T_HATCH - T_EGG,
        count: 0,
        at: EGG_AT,
        ring: { radius: [0.7, 1.6], axis: 'z' },
        velocity: { radial: [-0.4, 0.4], swirl: [-1.6, 1.6] },
        life: [0.6, 0.9],
        size: [0.25, 0.5],
        endScale: 1.8,
        color: ['#2A1A48', '#160E28', '#3A2050'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
      fx.stream({
        rate: 60,
        duration: T_HATCH - T_EGG,
        count: 0,
        at: EGG_AT,
        ring: { radius: [0.5, 1.3], axis: 'z' },
        velocity: { swirl: [1.2, 2.4] },
        life: [0.4, 0.6],
        size: [0.01, 0.022],
        color: ['#9C7CFF', '#D9C9FF', GOLD_HOT],
        shape: 'dot',
        intensity: 2.2,
      });
    }, [], 0);

    // S1 — the egg in the chaos
    c.shot(0, P_EGG_A, { to: P_EGG_B, hold: T_ARMS, ease: 'sine.inOut', roll: -0.04, rollTo: 0.02 });
    c.caption(0.14, { speaker: 'Arceus', line: "In principio c'era solo il caos.", cps: 54, hold: 0.14 });
    tl.fromTo(egg.mesh.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1.3, z: 1, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_EGG);
    tl.call(() => fx.light([EGG_AT.x - 0.8, EGG_AT.y + 0.7, EGG_AT.z + 1.0], { color: IVORY, intensity: 6, distance: 4, duration: 1.0, attack: 0.2 }), [], T_EGG);
    tl.fromTo(egg.crack, { value: 0 }, { value: 1, duration: T_HATCH - T_CRACK, ease: 'power2.in', immediateRender: false }, T_CRACK);
    for (let k = 0; k < 3; k++) {
      const t = T_CRACK + 0.12 + k * 0.17;
      tl.call(() => {
        fx.sfx('clash_crack', { volume: 0.22 + k * 0.08, rate: 1.25 - k * 0.1 });
        fx.light(EGG_AT, { color: GOLD_HOT, intensity: 4 + k * 4, distance: 3, duration: 0.15 });
      }, [], t);
      tl.to(egg.mesh.rotation, { z: (k % 2 ? 1 : -1) * 0.06, duration: 0.05, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
    }
    // HATCH
    tl.call(() => {
      egg.mesh.scale.setScalar(0.0001);
      fx.sfx('mythic_glass', { volume: 0.45, rate: 1.1 });
      fx.sfx('rarity_epic', { volume: 0.45, rate: 1.0 });
      fx.flash(GOLD_HOT, 0.3, 0.2);
      fx.light(EGG_AT, { color: GOLD_HOT, intensity: 30, distance: 8, duration: 0.6 });
      fx.burst({
        count: 34,
        at: EGG_AT,
        spread: 0.25,
        velocity: { radial: [1.5, 4] },
        life: [0.4, 0.7],
        size: [0.04, 0.09],
        color: [IVORY, '#E8E0CC', '#FFFFFF'],
        gravity: 4,
        drag: 1,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 1.3,
      });
    }, [], T_HATCH);

    // S2 — the thousand arms
    c.shot(T_ARMS, orbit({ target: [EGG_AT.x, EGG_AT.y + 0.2, EGG_AT.z], yaw: 4, pitch: 3, dist: 7.0, fov: 52 }), {
      to: orbit({ target: [EGG_AT.x, EGG_AT.y + 0.2, EGG_AT.z], yaw: -3, pitch: 2, dist: 5.8, fov: 50 }),
      hold: T_WHEEL - T_ARMS,
      roll: 0.05,
      rollTo: -0.02,
    });
    c.caption(T_ARMS + 0.12, { speaker: 'Pokédex n. 493', line: "Plasmò l'universo con le sue mille braccia.", cps: 46, hold: 0.2 });
    tl.set(arms.st, { live: true }, T_ARMS);
    tl.fromTo(arms.st, { grow: 0 }, { grow: 1, duration: 0.45, ease: 'power1.out', immediateRender: false }, T_ARMS);
    tl.to(arms.st, { retract: 1, duration: T_WHEEL - T_RETRACT - 0.02, ease: 'power3.in' }, T_RETRACT);
    tl.set(arms.st, { live: false }, T_WHEEL);
    tl.set(arms.mesh, { visible: false }, T_WHEEL);
    tl.call(() => {
      fx.sfx('vfx_aura', { volume: 0.5, rate: 0.85 });
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.7 });
      fx.haze(GOLD, 1.0, 0.5);
      fx.edgeGlow(GOLD, 0.35, 0.2);
      fx.sphere(EGG_AT, { mode: 'energy', radius: 0.45, color: GOLD_HOT, intensity: 4.5, duration: 0.7, grow: 0.08 });
      fx.light(EGG_AT, { color: GOLD, intensity: 20, distance: 9, duration: 0.75, attack: 0.1 });
      // the tips of the longest arms flare as they reach out
      for (let i = 0; i < arms.tips.length; i += 3) {
        fx.burst({ count: 1, at: arms.tips[i], life: 0.3, size: 0.14, endScale: 0.4, color: GOLD_HOT, shape: 'star', intensity: 3.2, delay: 0.3 + Math.random() * 0.2 });
      }
    }, [], T_ARMS);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.1 });
      fx.burst({
        count: 90,
        at: EGG_AT,
        ring: { radius: [1.5, 3.0], axis: 'z' },
        velocity: { radial: [-7, -5] },
        life: [0.25, 0.3],
        size: [0.02, 0.04],
        color: [GOLD, GOLD_HOT],
        shape: 'spark',
        stretch: 0.06,
        intensity: 3,
      });
    }, [], T_RETRACT);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — the wheel and the Alpha in the haze
    c.shot(T_WHEEL, orbit({ target: [0, 2.75, -1.4], yaw: -6, pitch: 2, dist: 10.4, fov: 44 }), {
      to: orbit({ target: [0, 2.85, -1.4], yaw: 2, pitch: 1, dist: 8.8, fov: 44 }),
      hold: T_PLATES - T_WHEEL,
      roll: 0.03,
      rollTo: -0.01,
    });
    const app = c.apparition(T_WHEEL, {
      look: 'duotone',
      colorA: '#2A1E06',
      colorB: '#FFF8E6',
      at: [0, 3.25, -3.85],
      height: 5.8,
      from: 'up',
      in: 0.55,
      hold: 1.1,
      out: 0.4,
      rise: 0.3,
      scaleFrom: 0.93,
      intensity: 1.05,
    });
    tl.fromTo(wheel.group.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1.55, y: 1.55, z: 1.55, duration: 0.45, ease: 'back.out(1.6)', immediateRender: false }, T_WHEEL);
    tl.fromTo(wheel.group.rotation, { z: 2.4 }, { z: 0, duration: 0.6, ease: 'expo.out', immediateRender: false }, T_WHEEL);
    tl.call(() => {
      fx.haze(GOLD, 1.1, 0.5);
      fx.ambience(0.1, 0.3);
      fx.key({ color: GOLD_HOT, intensity: 0.9, angle: 0.3, duration: 0.3 });
      fx.pedestalGlow(GOLD, 2.4, 0.3);
      fx.light([WHEEL_AT.x, WHEEL_AT.y + 0.5, WHEEL_AT.z + 1.6], { color: GOLD_HOT, intensity: 16, distance: 7, duration: 1.0, attack: 0.15 });
      fx.sfx('vfx_mech', { volume: 0.4, rate: 0.6 });
      fx.sfx('synergy_link', { volume: 0.45, rate: 0.8 });
      fx.shockwave(WHEEL_AT, { color: GOLD, radius: 4.2, duration: 0.6, facing: 'z', intensity: 2.2, thickness: 0.03 });
    }, [], T_WHEEL);
    // the cut-in on its green eye, with its cry
    c.cutIn(T_CRY, {
      focus: FACE_FOCUS,
      zoom: 0.24,
      from: 'left',
      y: 0.7,
      height: 0.23,
      window: 0.38,
      windowX: 0.32,
      label: 'ARCEUUUS!',
      labelFont: 'display',
      sublabel: 'arceus · il pokémon alfa',
      colorA: '#2A1E06',
      colorB: GOLD,
      in: 0.12,
      hold: 0.32,
      out: 0.1,
      seed: 8,
    });
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.85 });
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 1.2 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 0.7 });
      fx.shake(0.22);
    }, [], T_CRY);
    tl.to(app.warp, { value: 0.4, duration: 0.08 }, T_CRY + 0.08);
    tl.to(app.warp, { value: 0, duration: 0.3 }, T_CRY + 0.2);

    // S4 — the Plates fly in and orbit the wheel; Multitype
    c.shot(T_PLATES, orbit({ target: [WHEEL_AT.x, WHEEL_AT.y, WHEEL_AT.z], yaw: -26, pitch: 6, dist: 6.4, fov: 46 }), {
      to: orbit({ target: [WHEEL_AT.x, WHEEL_AT.y, WHEEL_AT.z], yaw: 16, pitch: 3, dist: 5.6, fov: 46 }),
      hold: T_JUDGE - T_PLATES,
      roll: -0.05,
      rollTo: 0.03,
      ease: 'sine.inOut',
    });
    tl.call(() => {
      platesLive = true;
      for (const p of plates) p.scale.setScalar(1.25);
      fx.sfx('card_whoosh', { volume: 0.4, rate: 0.9 });
    }, [], T_PLATES);
    plates.forEach((_, i) => {
      const t = T_PLATES + 0.02 + i * 0.018;
      tl.fromTo(plateK[i], { p: 0 }, { p: 1, duration: 0.28, ease: 'none', immediateRender: false }, t);
      if (i % 4 === 3) tl.call(() => fx.sfx('stat_tick', { volume: 0.35, rate: 0.9 + i * 0.04 }), [], t + 0.28);
    });
    tl.call(() => {
      cyc.on = true;
      fx.sfx('synergy_link', { volume: 0.45, rate: 1.2 });
      fx.sfx('vfx_aura', { volume: 0.35, rate: 1.3 });
      fx.shockwave(WHEEL_AT, { color: IVORY, radius: 3.4, duration: 0.4, facing: 'z', intensity: 2, thickness: 0.03 });
    }, [], T_CYCLE);
    tl.fromTo(cyc, { speed: 6 }, { speed: 34, duration: T_JUDGE - T_CYCLE, ease: 'power2.in', immediateRender: false }, T_CYCLE);
    tl.to(wheel.glow, { value: 1.6, duration: T_JUDGE - T_CYCLE, ease: 'power2.in' }, T_CYCLE);
    // the room itself takes each type in turn
    for (let k = 0; k < 6; k++) {
      const t = T_CYCLE + k * 0.07;
      const hex = TYPES[(k * 5 + 1) % TYPES.length];
      tl.call(() => {
        fx.haze(hex, 1.0, 0.05);
        fx.edgeGlow(hex, 0.3, 0.05);
      }, [], t);
    }

    // S5 — JUDGMENT: looking up, the halo opens, the lights rain down — whip down to the table as they strike
    c.shot(T_JUDGE, P_SKY_A, { to: P_SKY_B, hold: T_WHIP - T_JUDGE, ease: 'sine.out', roll: 0.06, rollTo: 0.02 });
    c.move(T_WHIP, SHOT.establishing({ dist: 10.2, pitch: 28, yaw: 3 }), 0.24, 'power3.inOut');
    c.caption(T_JUDGE + 0.02, { speaker: 'Arceus', line: 'Giudizio.', original: 'Judgment', cps: 30, hold: 0.5 });
    tl.call(() => {
      cyc.on = false;
      platesLive = false;
      for (const p of plates) p.scale.setScalar(0.0001);
      wheel.group.scale.setScalar(0.0001);
      fx.haze(GOLD, 0.9, 0.2);
      fx.edgeGlow(GOLD, 0.3, 0.2);
      fx.sfx(character.vfx.sfxKey || 'mythic_star', { volume: 1 });
      fx.sfx('mythic_thunder', { volume: 0.4, rate: 1.2, delay: 0.15 });
      const top: [number, number, number] = [0, SKY_Y, -1.3];
      fx.shockwave(top, { color: GOLD_HOT, radius: 6, duration: 0.7, facing: 'y', intensity: 2.6, thickness: 0.05 });
      fx.shockwave(top, { color: IVORY, radius: 3.2, duration: 0.55, facing: 'y', intensity: 2.2, thickness: 0.08, delay: 0.08 });
      fx.light([0, 5.5, -1.3], { color: GOLD_HOT, intensity: 22, distance: 12, duration: 0.8, attack: 0.1 });
      // the lights of Judgment: streaks of every type falling from the halo onto the whole table
      const N = 40;
      for (let i = 0; i < N; i++) {
        const hex = TYPES[i % TYPES.length];
        const x = (Math.random() * 2 - 1) * 7.2;
        const z = -2.2 + Math.random() * 3.8;
        const sp = 15 + Math.random() * 4;
        const d = 0.04 + (i / N) * 0.36 + Math.random() * 0.05;
        const at: [number, number, number] = [x * 0.35, SKY_Y, -1.3 + (z + 1.3) * 0.35];
        // aim from a point under the halo towards the target on the table
        const dx = x - at[0];
        const dz = z - at[2];
        const dy = 0.1 - SKY_Y;
        const len = Math.hypot(dx, dy, dz);
        const t = len / sp;
        fx.burst({ count: 1, at, velocity: { dir: [dx, dy, dz], cone: 0, speed: sp }, life: t, size: 0.13, color: hex, shape: 'spark', stretch: 0.3, hot: 1, intensity: 4.5, delay: d });
        fx.burst({ count: 1, at, velocity: { dir: [dx, dy, dz], cone: 0, speed: sp }, life: t, size: 0.36, color: hex, shape: 'dot', intensity: 4, delay: d });
        const hit: [number, number, number] = [x, 0.12, z];
        if (i % 3 === 0) fx.beam(at, hit, { color: hex, width: 0.05, duration: 0.22, intensity: 3.4, attack: 0.03, delay: d + t * 0.6 });
        fx.burst({ count: 1, at: hit, life: 0.38, size: 0.5, endScale: 5, color: hex, shape: 'ring', intensity: 3.2, delay: d + t });
        fx.burst({ count: 1, at: [x, 0.3, z], life: 0.22, size: 0.6, endScale: 0.4, color: '#FFFFFF', shape: 'dot', intensity: 3, delay: d + t });
        fx.burst({
          count: 8,
          at: hit,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 1.0, speed: [1.5, 4] },
          life: [0.2, 0.4],
          size: [0.02, 0.04],
          color: [hex, '#FFFFFF'],
          gravity: 6,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
          delay: d + t,
        });
      }
    }, [], T_JUDGE);
    c.ramp(T_STRIKE, 0.35, { in: 0.04, hold: 0.16, out: 0.12 });
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 1.25 });
      fx.sfx('clash_hit', { volume: 0.4, rate: 0.85, delay: 0.08 });
      fx.shake(0.45);
      fx.flash(GOLD_HOT, 0.14, 0.2);
      fx.light([0, 1.5, 0.3], { color: GOLD_HOT, intensity: 26, distance: 16, duration: 0.6 });
      for (const s of tableSlabs) fx.jolt(s.group, { height: 0.2 + Math.random() * 0.14, tilt: 0.2, duration: 0.55, delay: Math.random() * 0.3 });
    }, [], T_STRIKE);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — the stairway to the Hall of Origin; the slab glides down it
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.4, pitch: -12, yaw: 10, fov: 48 }), {
      to: SHOT.hero({ dist: 3.6, pitch: -7, yaw: 3, fov: 45 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: 0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_HERO_CUT, { ambience: 0.3, exposure: 0.95, key: 1.1, duration: 0.4 });
    tl.call(() => {
      fx.haze(IVORY, 0.7, 0.4);
      fx.key({ color: '#FFF1DA', angle: 0.28, duration: 0.4 });
      fx.edgeGlow(GOLD, 0.15, 0.4);
      fx.sfx('rarity_rare', { volume: 0.35, rate: 0.8 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.0, delay: 0.12 });
      fx.sfx('rarity_rare', { volume: 0.28, rate: 1.2, delay: 0.24 });
    }, [], T_HERO_CUT);
    tl.set(step.amp, { value: 0.9 }, T_STAIRS);
    steps.forEach((m, i) => {
      tl.fromTo(m.scale, { x: 0.0001 }, { x: 1.6 - i * 0.05, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_STAIRS + i * 0.025);
    });
    tl.to(step.amp, { value: 0, duration: 0.45, ease: 'power1.in' }, T_SETTLE - 0.5);
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { offset: [0, 2.6, -1.3], scale: 0.7, rot: [-0.3, 0, 0], duration: 0.42, ease: 'power2.out' });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.4, rate: 0.9 });
      fx.burst({
        count: 40,
        at: [pedestalTop.x, pedestalTop.y + 0.1, pedestalTop.z],
        ring: { radius: [0.3, 0.7] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [1.2, 2.8] },
        life: [0.4, 0.7],
        size: [0.02, 0.04],
        color: [GOLD, IVORY],
        shape: 'star',
        drag: 1.4,
        intensity: 2.8,
      });
    }, [], T_LAND + 0.4);
    // the wheel frames the slab like the ring round Arceus's body
    tl.call(() => {
      wheel.group.position.set(rest.position.x, rest.position.y, rest.position.z - 0.32);
      wheel.gem.value.set(JADE);
      wheel.glow.value = 0.5;
    }, [], T_HERO - 0.02);
    tl.fromTo(wheel.group.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 0.98, y: 0.98, z: 0.98, duration: 0.3, ease: 'back.out(1.8)', immediateRender: false }, T_HERO - 0.02);
    tl.to(wheel.group.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.3, ease: 'power2.in' }, T_SETTLE - 0.32);
    c.heroFrame(T_HERO, { color: GOLD });
    // its green eye glints
    tl.call(() => {
      portraitPoint(ctx, EYE[0], EYE[1], 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.18, endScale: 0.2, color: '#C8FFE0', shape: 'star', intensity: 5, spin: 2 });
      fx.burst({ count: 1, at: tmp, life: 0.24, size: 0.07, endScale: 2.4, color: JADE, shape: 'ring', intensity: 2.2 });
      fx.sfx('rarity_rare', { volume: 0.35, rate: 1.35 });
      ctx.slab.pulse(3.2, 0.6);
    }, [], T_EYE);

    void cam;
    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default alphaJudgment;
