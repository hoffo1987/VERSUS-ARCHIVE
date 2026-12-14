import * as THREE from 'three/webgpu';
import { abs, atan, color, exp, float, length, mix, mx_noise_float, sin, smoothstep, uniform, uv, vec3, cos } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, portraitPoint } from '../cutscene';
import type { CameraPose } from '../../engine/CameraRig';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  I CIELI DISCENDONO // FORGIASTELLE — Aurelion Sol (League of Legends) ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «IL FIRMAMENTO»  Looking up into the dark above the vault: the room dies to a deep navy, a field
 *                of stars pricks out of the black and, line by line, a CONSTELLATION draws itself — a coiled
 *                cosmic dragon (his own sign in the sky). Caption: «Ogni stella che guardate l'ho forgiata io.»
 *  S2 1.00–1.72  «LE CATENE DEL TARGON»  Close on the CELESTIAL CROWN floating over the pedestal, held by four
 *                gold chains of the Aspects (two to the dark above, two to the pedestal). The chains strain and
 *                rattle, the crown shudders… and they SNAP: 146 instanced links whip away, gold sparks, the crown
 *                flares and is flung up into the dark. «LIBERO.»
 *
 *  II · MANIFESTAZIONE
 *  S3 1.72–2.55  «IL FORGIASTELLE»  Wide and low: AURELION SOL coils enormous in the haze behind the pedestal
 *                (navy/starlight duotone); three stars orbit the pedestal on a tilted ellipse, trailing light (the
 *                orbiting stars of his kit). CUT-IN on his eye: «FORGIASTELLE».
 *  S4 2.55–3.38  «LUCE DELLE STELLE»  Low under the forge point, dutch: the three stars spiral into one; the
 *                STELLAR BREATH pours from the giant's jaws onto it; three hammer-blows of the forge (flash, sparks,
 *                an anvil ring rising in pitch) — SPEED RAMP on the IGNITION: a new star is born (corona, flare,
 *                mythic_star). It is flung up into the sky.
 *  S5 3.38–3.78  «I CIELI DISCENDONO»  From the table edge looking up: the forged star comes back down as a
 *                METEOR, trail of fire and stardust, straight past the lens. Caption: «I cieli discendono.»
 *  S6 3.78–4.28  Hard cut to the wide high shot on the impact: a gold ring sweeps the whole table, every slab
 *                jumps, a crater of starlight cracks open on the pedestal, embers and star shards rain.
 *
 *  III · HERO FRAME
 *  S7 4.28–5.94  The slab rises out of the crater; low hero angle → mythic pose; HERO FRAME + title at 4.55;
 *                the three stars orbit the slab one last time; the eye glints. Divine vanity in the bar:
 *                «Prego. Potete applaudire.» — and a light rain of golden stars, his applause. settle 5.72.
 *
 *  Source nods: the Star Forger who made the stars · his constellation · the Celestial Crown and the chains of
 *  the Targon Aspects, broken · the orbiting stars · the stellar breath (Light of the Stars) · «The Skies
 *  Descend» (the meteor ult) · his cosmic vanity.
 */

const NAVY = '#0A1238';
const STAR_BLUE = '#8FB4FF';
const STARLIGHT = '#EAF0FF';
const GOLD = '#F2C94C';
const GOLD_HOT = '#FFE9A8';
const CHAIN_GOLD = '#C9A24A';
const EMBER = '#FF9A3C';

/** Timeline beats (s). */
const T_STARS = 0.08;
const T_CROWN = 1.0;
const T_STRAIN = 1.06;
const T_SNAP = 1.44;
const T_WIDE = 1.72;
const T_ORBIT = 1.82;
const T_EYE_CUT = 2.1;
const T_FORGE = 2.55;
const T_BREATH = 2.62;
const T_STRIKES = [2.78, 2.9, 3.0] as const;
const T_IGNITE = 3.08;
const T_LAUNCH = 3.3;
const T_FALL = 3.38;
const T_IMPACT = 3.78;
const T_HERO_CUT = 4.28;
const T_LAND = 4.3;
const T_HERO = 4.55;
const T_VANITY = 4.78;
const T_EYE = 5.12;
const T_SETTLE = 5.72;

/** Portrait calibration (public/assets/portraits/aurelion-sol.webp, 640 × 768): the eye ≈ (340, 135). */
const FACE_FOCUS: readonly [number, number] = [0.53, 0.2];
/** Slab-local eye (x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE: readonly [number, number] = [0.036, 0.27];

/** The crown floats here before the slab exists; the forged star is born at FORGE. */
const CROWN_AT = new THREE.Vector3(0, 2.25, -0.75);
const FORGE = new THREE.Vector3(0, 3.0, -1.0);
/** The giant's jaws (apparition at [0, 3.6, −3.85], height 5.8: the head sits high and a touch right). */
const JAWS = new THREE.Vector3(0.28, 4.2, -3.6);
/** The meteor's path. */
const SKY_FROM = new THREE.Vector3(-7.6, 8.6, -2.6);

/** The constellation of the coiled dragon (sky-plane units, centred at CONST_AT). */
const CONST_AT = new THREE.Vector3(0, 4.55, -3.15);
const CONST_PTS: readonly (readonly [number, number])[] = [
  [-2.5, -0.95],
  [-1.85, -0.35],
  [-1.05, -0.7],
  [-0.35, -0.2],
  [0.05, 0.45],
  [-0.45, 0.95],
  [0.35, 1.3],
  [1.15, 1.05],
  [1.5, 0.45],
  [2.15, 0.7],
  [2.55, 1.2],
];
/** Extra strokes: horns and jaw of the head, a claw. */
const CONST_EXTRA: readonly (readonly [number, number, number, number])[] = [
  [2.55, 1.2, 2.95, 1.55],
  [2.55, 1.2, 2.85, 0.85],
  [-0.35, -0.2, -0.15, -0.75],
];

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
}

/**
 * A star billboard: white-hot core, soft halo, four long diffraction spikes + two faint diagonals, twinkle, and
 * a boiling corona (noise on the circle of directions, so it has no seam) driven by `corona`. One program for
 * every star of the sequence (colour, amp and corona are uniforms).
 */
function makeStar(fx: FxScope, hex: string, size: number, seed: number): { mesh: THREE.Mesh; amp: FU; corona: FU } {
  const amp = uniform(0);
  const corona = uniform(0);
  const col = uniform(new THREE.Color(hex));
  const sd = uniform(seed);
  const t = fx.vfx.simTime;
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const ax = abs(q.x);
  const ay = abs(q.y);
  const core = smoothstep(0.16, 0.0, r);
  const halo = exp(r.mul(-5.0)).mul(0.9);
  const spikes = smoothstep(0.022, 0.0, ay)
    .mul(float(1).sub(ax).max(0.0).pow(3.0))
    .max(smoothstep(0.022, 0.0, ax).mul(float(1).sub(ay).max(0.0).pow(3.0)));
  const d1 = abs(q.x.sub(q.y)).mul(0.7071);
  const d2 = abs(q.x.add(q.y)).mul(0.7071);
  const diag = smoothstep(0.016, 0.0, d1.min(d2)).mul(float(1).sub(r.mul(1.7)).max(0.0).pow(2.0)).mul(0.5);
  const ang = atan(q.y, q.x);
  const n = mx_noise_float(vec3(cos(ang).mul(3.0), sin(ang).mul(3.0), r.mul(3.0).sub(t.mul(1.6)).add(sd))).mul(0.5).add(0.5);
  const flame = smoothstep(0.62, 0.15, r).mul(smoothstep(0.08, 0.3, r)).mul(n.pow(1.6)).mul(corona).mul(1.6);
  const twinkle = sin(t.mul(11.0).add(sd.mul(7.0))).mul(0.12).add(0.88);
  const white = vec3(1, 1, 1);
  const mat = additiveMat(fx);
  mat.colorNode = mix(col.mul(2.2), white.mul(3.4), core.add(spikes.mul(0.35)).min(1.0)).add(color(GOLD_HOT).mul(flame.mul(1.4)));
  mat.opacityNode = core
    .add(halo)
    .add(spikes.mul(0.9))
    .add(diag)
    .add(flame)
    .mul(twinkle)
    .mul(smoothstep(1.0, 0.82, r))
    .mul(amp)
    .min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat));
  mesh.renderOrder = 28;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(0.0001);
  return { mesh, amp, corona };
}

/**
 * The Celestial Crown: a gold circlet with seven star-points and a white star gem in front. Lit metal (it catches
 * the room's gold lights), built small and grown on its cut so the program compiles in the prelude.
 */
function makeCrown(fx: FxScope): { group: THREE.Group; gem: THREE.Mesh } {
  const gold = fx.track(
    new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#E2B54E'), metalness: 0.95, roughness: 0.28, emissive: new THREE.Color('#5A3A08'), emissiveIntensity: 1 }),
  );
  const group = fx.add(new THREE.Group());
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.04, 10, 48), gold);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.335, 0.08, 48, 1, true), gold);
  band.position.y = 0.04;
  group.add(band);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.PI / 2;
    const h = i % 2 === 0 ? 0.34 : 0.22;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, h, 6), gold);
    spike.position.set(Math.cos(a) * 0.34, 0.08 + h / 2, Math.sin(a) * 0.34);
    spike.rotation.z = -Math.cos(a) * 0.22;
    spike.rotation.x = Math.sin(a) * 0.22;
    group.add(spike);
  }
  const gemMat = fx.track(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color('#DDE8FF'), fog: false }));
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), gemMat);
  gem.position.set(0, 0.06, 0.36);
  gem.scale.set(1, 1.4, 0.6);
  group.add(gem);
  group.position.copy(CROWN_AT);
  group.rotation.set(0.32, 0, 0);
  group.scale.setScalar(0.0001);
  group.traverse((o) => (o.frustumCulled = false));
  return { group, gem };
}

/**
 * The chains of the Targon: four chains of interlocked gold links (one InstancedMesh), each from a point of the
 * crown's ring to an anchor (two in the dark above, two on the pedestal). `strain` makes them shiver; `snap()`
 * breaks each one at a random link and both halves whip away under a little gravity, every link spinning.
 * Zero allocations per frame (scratch objects + typed arrays).
 */
function makeChains(fx: FxScope): { mesh: THREE.InstancedMesh; state: { strain: number; live: boolean; broken: boolean }; snap: () => void; update: (dt: number) => void } {
  const anchors = [
    { from: new THREE.Vector3(-0.34, 0.0, 0.0), to: new THREE.Vector3(-3.4, 5.2, -3.3) },
    { from: new THREE.Vector3(0.34, 0.0, 0.0), to: new THREE.Vector3(3.4, 5.2, -3.3) },
    { from: new THREE.Vector3(-0.24, 0.0, 0.24), to: new THREE.Vector3(-1.5, 0.34, 0.25) },
    { from: new THREE.Vector3(0.24, 0.0, 0.24), to: new THREE.Vector3(1.5, 0.34, 0.25) },
  ];
  const SPACING = 0.105;
  const chains = anchors.map((a) => {
    const start = a.from.clone().add(CROWN_AT);
    const dir = new THREE.Vector3().subVectors(a.to, start);
    const len = dir.length();
    dir.normalize();
    const n = Math.ceil(len / SPACING);
    return { start, end: a.to.clone(), dir, len, n, breakAt: 0 };
  });
  const N = chains.reduce((s, c) => s + c.n, 0);
  const geo = new THREE.TorusGeometry(0.05, 0.014, 6, 14);
  const mat = fx.track(
    new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(CHAIN_GOLD), metalness: 0.9, roughness: 0.32, emissive: new THREE.Color('#2E1E06'), emissiveIntensity: 1 }),
  );
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, N)));
  mesh.frustumCulled = false;

  const base = new Float32Array(N * 3);
  const quat = new Float32Array(N * 4);
  const vel = new Float32Array(N * 3);
  const off = new Float32Array(N * 3);
  const spinAx = new Float32Array(N * 3);
  const spin = new Float32Array(N);
  const chainOf = new Uint8Array(N);
  const X = new THREE.Vector3(1, 0, 0);
  const q = new THREE.Quaternion();
  const qa = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const s = new THREE.Vector3(1.4, 1, 1);
  const ax = new THREE.Vector3();
  let i = 0;
  chains.forEach((c, ci) => {
    q.setFromUnitVectors(X, c.dir);
    for (let k = 0; k < c.n; k++, i++) {
      const t = (k + 0.5) / c.n;
      p.copy(c.start).addScaledVector(c.dir, c.len * t);
      p.y -= Math.sin(Math.PI * t) * c.len * 0.035; // a slight catenary
      base[i * 3] = p.x;
      base[i * 3 + 1] = p.y;
      base[i * 3 + 2] = p.z;
      qa.setFromAxisAngle(c.dir, k % 2 ? Math.PI / 2 : 0).multiply(q);
      quat[i * 4] = qa.x;
      quat[i * 4 + 1] = qa.y;
      quat[i * 4 + 2] = qa.z;
      quat[i * 4 + 3] = qa.w;
      chainOf[i] = ci;
    }
  });
  const state = { strain: 0, live: false, broken: false };
  let clock = 0;

  const write = () => {
    for (let j = 0; j < N; j++) {
      p.set(base[j * 3] + off[j * 3], base[j * 3 + 1] + off[j * 3 + 1], base[j * 3 + 2] + off[j * 3 + 2]);
      q.set(quat[j * 4], quat[j * 4 + 1], quat[j * 4 + 2], quat[j * 4 + 3]);
      if (state.broken && spin[j] !== 0) {
        ax.set(spinAx[j * 3], spinAx[j * 3 + 1], spinAx[j * 3 + 2]);
        q.premultiply(qa.setFromAxisAngle(ax, spin[j] * clock));
      }
      m.compose(p, q, s);
      mesh.setMatrixAt(j, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  write();

  const snap = () => {
    state.broken = true;
    clock = 0;
    let j = 0;
    chains.forEach((c) => {
      c.breakAt = Math.floor(c.n * (0.3 + Math.random() * 0.35));
      for (let k = 0; k < c.n; k++, j++) {
        // crown side recoils towards the crown, the far side whips back to its anchor
        const side = k < c.breakAt ? -1 : 1;
        const near = 1 - Math.min(1, Math.abs(k - c.breakAt) / (c.n * 0.5));
        const sp = (1.2 + near * 4.5) * (0.7 + Math.random() * 0.6);
        vel[j * 3] = c.dir.x * side * sp + (Math.random() - 0.5) * 1.6;
        vel[j * 3 + 1] = c.dir.y * side * sp + Math.random() * 1.8;
        vel[j * 3 + 2] = c.dir.z * side * sp + (Math.random() - 0.5) * 1.6;
        ax.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
        spinAx[j * 3] = ax.x;
        spinAx[j * 3 + 1] = ax.y;
        spinAx[j * 3 + 2] = ax.z;
        spin[j] = (Math.random() - 0.5) * 22 * (0.3 + near);
      }
    });
  };

  const update = (dt: number) => {
    if (!state.live) return;
    clock += dt;
    if (state.broken) {
      for (let j = 0; j < N; j++) {
        vel[j * 3 + 1] -= 5.5 * dt;
        off[j * 3] += vel[j * 3] * dt;
        off[j * 3 + 1] += vel[j * 3 + 1] * dt;
        off[j * 3 + 2] += vel[j * 3 + 2] * dt;
      }
    } else if (state.strain > 0) {
      for (let j = 0; j < N; j++) {
        const a = state.strain * 0.012;
        off[j * 3] = (Math.random() - 0.5) * a;
        off[j * 3 + 1] = (Math.random() - 0.5) * a;
        off[j * 3 + 2] = (Math.random() - 0.5) * a;
      }
    }
    write();
    void chainOf;
  };
  return { mesh, state, snap, update };
}

const P_CONST_A: CameraPose = orbit({ target: [0, 4.4, -3.0], yaw: -6, pitch: -20, dist: 6.4, fov: 52 });
const P_CONST_B: CameraPose = orbit({ target: [0, 4.5, -3.0], yaw: 4, pitch: -17, dist: 5.6, fov: 50 });
const P_METEOR_A: CameraPose = { position: [0.6, 1.9, 6.4], target: [-1.6, 4.1, -1.4], fov: 56 };
const P_METEOR_B: CameraPose = { position: [0.4, 1.8, 6.0], target: [-1.0, 3.2, -1.2], fov: 54 };

const starForger: CinematicDef = {
  id: 'star-forger',
  title: 'I CIELI DISCENDONO',
  subtitle: "Aurelion Sol — ogni stella che guardi l'ho forgiata io",
  owner: 'aurelion-sol',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character, pedestalTop } = ctx;
    const c = cutscene(ctx, tl);
    const tmp = new THREE.Vector3();
    const cam = fx.camera;

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const crown = makeCrown(fx);
    const chains = makeChains(fx);
    chains.mesh.scale.setScalar(0.0001);
    const orbiters = [0, 1, 2].map((i) => makeStar(fx, i === 1 ? GOLD : STAR_BLUE, 0.9, i * 1.7));
    const anchors = orbiters.map(() => fx.add(new THREE.Object3D()));
    const forged = makeStar(fx, GOLD, 1.5, 4.2);
    const meteorAnchor = fx.add(new THREE.Object3D());
    const orb = { cx: rest.position.x, cy: rest.position.y + 0.1, cz: rest.position.z, r: 2.3, a: 0, spd: 2.6, tilt: 0.28, flat: 0.55 };
    let forgedFollow = false;
    let trails: ((fade?: number) => void)[] = [];
    let meteorTrail: ((fade?: number) => void) | null = null;
    let meteorEmbers: (() => void) | null = null;

    fx.onUpdate((dt) => {
      chains.update(dt);
      orb.a += dt * orb.spd;
      for (let i = 0; i < 3; i++) {
        const a = orb.a + (i * Math.PI * 2) / 3;
        anchors[i].position.set(orb.cx + Math.cos(a) * orb.r, orb.cy + Math.sin(a) * orb.r * orb.tilt, orb.cz + Math.sin(a) * orb.r * orb.flat);
        orbiters[i].mesh.position.copy(anchors[i].position);
        orbiters[i].mesh.quaternion.copy(cam.quaternion);
      }
      if (forgedFollow) forged.mesh.position.copy(meteorAnchor.position);
      forged.mesh.quaternion.copy(cam.quaternion);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.7, key: 0.1, duration: 0.4 });
    tl.call(() => {
      fx.haze(NAVY, 1.1, 0.8);
      fx.pedestalGlow(NAVY, 0.6, 0.4);
      fx.edgeGlow('#1B2A6B', 0.25, 0.5);
      fx.sfx('vfx_cosmic', { volume: 0.55, rate: 0.8 });
    }, [], 0);

    // S1 — the firmament: stars prick out of the black, the dragon's constellation draws itself
    c.shot(0, P_CONST_A, { to: P_CONST_B, hold: T_CROWN, ease: 'sine.inOut', roll: 0.04, rollTo: -0.02 });
    c.caption(0.2, { speaker: 'Aurelion Sol', line: "Ogni stella che guardate l'ho forgiata io.", cps: 42, hold: 0.5 });
    tl.call(() => {
      fx.burst({
        count: 240,
        at: [CONST_AT.x, CONST_AT.y, CONST_AT.z - 0.1],
        spread: [6.2, 2.4, 0.35],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.0, 0.04] },
        life: [1.0, 1.25],
        size: [0.012, 0.034],
        endScale: 1,
        color: [STARLIGHT, STAR_BLUE, '#FFFFFF', GOLD_HOT],
        shape: 'dot',
        intensity: [1.6, 3.2],
        delay: [0, 0.35],
      });
      fx.burst({
        count: 30,
        at: [CONST_AT.x, CONST_AT.y, CONST_AT.z - 0.2],
        spread: [6.0, 2.3, 0.3],
        life: [0.9, 1.1],
        size: [0.06, 0.12],
        color: [STARLIGHT, STAR_BLUE],
        shape: 'star',
        spin: [-0.5, 0.5],
        intensity: 2.4,
        delay: [0.05, 0.4],
      });
    }, [], T_STARS);
    // the constellation: stroke by stroke, a node star at each joint
    {
      const P = CONST_PTS.map(([x, y]) => new THREE.Vector3(CONST_AT.x + x, CONST_AT.y + y * 0.95, CONST_AT.z + 0.05));
      tl.call(() => {
        for (let i = 0; i < P.length; i++) {
          const d = 0.12 + i * 0.055;
          fx.burst({ count: 1, at: P[i], life: 0.95 - d * 0.6, size: i === P.length - 1 ? 0.3 : 0.2, endScale: 0.8, color: STARLIGHT, shape: 'star', spin: 0.6, intensity: 4, delay: d });
          if (i < P.length - 1) fx.beam(P[i], P[i + 1], { color: i % 3 === 2 ? GOLD : STAR_BLUE, width: 0.02, duration: 0.95 - d * 0.7, intensity: 3, attack: 0.07, delay: d });
        }
        for (let e = 0; e < CONST_EXTRA.length; e++) {
          const [x0, y0, x1, y1] = CONST_EXTRA[e];
          const a = new THREE.Vector3(CONST_AT.x + x0, CONST_AT.y + y0 * 0.95, CONST_AT.z + 0.05);
          const b = new THREE.Vector3(CONST_AT.x + x1, CONST_AT.y + y1 * 0.95, CONST_AT.z + 0.05);
          fx.beam(a, b, { color: GOLD, width: 0.018, duration: 0.45, intensity: 3, attack: 0.06, delay: 0.62 + e * 0.05 });
          fx.burst({ count: 1, at: b, life: 0.38, size: 0.16, endScale: 0.8, color: GOLD_HOT, shape: 'star', intensity: 3.5, delay: 0.66 + e * 0.05 });
        }
        fx.sfx('rarity_rare', { volume: 0.4, rate: 0.8, delay: 0.15 });
        fx.sfx('rarity_rare', { volume: 0.3, rate: 1.06, delay: 0.66 });
        fx.light(CONST_AT, { color: STAR_BLUE, intensity: 8, distance: 9, duration: 1.0, attack: 0.5 });
      }, [], T_STARS);
    }

    // S2 — the crown and the chains of the Targon
    c.shot(T_CROWN, orbit({ target: [CROWN_AT.x, CROWN_AT.y + 0.06, CROWN_AT.z], yaw: -24, pitch: 7, dist: 2.7, fov: 40 }), {
      to: orbit({ target: [CROWN_AT.x, CROWN_AT.y + 0.06, CROWN_AT.z], yaw: -14, pitch: 4, dist: 2.05, fov: 38 }),
      hold: T_WIDE - T_CROWN,
      roll: -0.06,
      rollTo: 0.03,
      ease: 'power1.in',
    });
    tl.set(crown.group.scale, { x: 1, y: 1, z: 1 }, T_CROWN);
    tl.set(chains.mesh.scale, { x: 1, y: 1, z: 1 }, T_CROWN);
    tl.set(chains.state, { live: true }, T_CROWN);
    tl.call(() => {
      fx.key({ color: STARLIGHT, intensity: 0.7, angle: 0.3, duration: 0.15 });
      fx.haze(NAVY, 1.2, 0.2);
      fx.light([CROWN_AT.x + 0.4, CROWN_AT.y + 0.9, CROWN_AT.z + 1.1], { color: GOLD_HOT, intensity: 6, distance: 3.2, duration: 0.75, attack: 0.1 });
      fx.sfx('vfx_mech', { volume: 0.4, rate: 0.62 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.8 });
    }, [], T_CROWN);
    // the crown slowly turning, then shuddering against the chains
    tl.fromTo(crown.group.rotation, { y: -0.3 }, { y: 0.15, duration: T_SNAP - T_CROWN, ease: 'sine.inOut', immediateRender: false }, T_CROWN);
    tl.to(chains.state, { strain: 1, duration: T_SNAP - T_STRAIN, ease: 'power2.in' }, T_STRAIN);
    for (let k = 0; k < 7; k++) {
      const t = T_STRAIN + 0.06 + k * 0.045;
      const a = 0.01 + k * 0.004;
      tl.to(crown.group.position, { x: CROWN_AT.x + (k % 2 ? a : -a), y: CROWN_AT.y + (k % 3 === 0 ? a : -a * 0.5), duration: 0.045, ease: 'none' }, t);
    }
    tl.call(() => fx.sfx('vfx_mech', { volume: 0.35, rate: 0.85 }), [], T_STRAIN + 0.18);
    // SNAP
    tl.call(() => {
      chains.snap();
      fx.sfx('mythic_glass', { volume: 0.5, rate: 0.7 });
      fx.sfx('clash_crack', { volume: 0.5, rate: 0.9 });
      fx.flash(GOLD_HOT, 0.25, 0.18);
      fx.shake(0.32);
      fx.hitStop(0.06, 0.06);
      fx.light(CROWN_AT, { color: GOLD, intensity: 26, distance: 7, duration: 0.5 });
      fx.shockwave(CROWN_AT, { color: GOLD, radius: 2.2, duration: 0.4, facing: 'camera', intensity: 3, thickness: 0.05 });
      fx.burst({
        count: 90,
        at: CROWN_AT,
        spread: 0.3,
        velocity: { radial: [3, 8] },
        life: [0.25, 0.5],
        size: [0.018, 0.04],
        color: [GOLD, GOLD_HOT, '#FFFFFF'],
        drag: 2.2,
        gravity: 3,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3.2,
      });
    }, [], T_SNAP);
    c.stamp(T_SNAP + 0.03, { text: 'LIBERO.', font: 'display', x: 0.72, y: 0.34, size: 0.13, rotate: -5, color: GOLD_HOT, enter: 'slam', hold: 0.16, out: 0.08 });
    // the crown flares and is flung up into the dark
    tl.to(crown.group.position, { y: CROWN_AT.y + 3.2, duration: 0.3, ease: 'power3.in' }, T_SNAP + 0.04);
    tl.to(crown.group.rotation, { y: 6, x: 0.8, duration: 0.3, ease: 'power2.in' }, T_SNAP + 0.04);
    tl.set(crown.group.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, T_WIDE);
    tl.set(chains.mesh, { visible: false }, T_WIDE);
    tl.set(chains.state, { live: false }, T_WIDE);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — the Star Forger towers in the haze, three stars orbit the pedestal
    c.shot(T_WIDE, orbit({ target: [0, 2.75, -1.4], yaw: -7, pitch: 2, dist: 10.4, fov: 44 }), {
      to: orbit({ target: [0, 2.85, -1.4], yaw: 3, pitch: 1, dist: 8.8, fov: 44 }),
      hold: T_FORGE - T_WIDE,
      roll: 0.03,
      rollTo: -0.01,
    });
    const app = c.apparition(T_WIDE, {
      look: 'duotone',
      colorA: '#2C4BC4',
      colorB: '#FFF3D2',
      at: [0, 3.25, -3.85],
      height: 5.8,
      from: 'up',
      in: 0.55,
      hold: 1.05,
      out: 0.45,
      rise: 0.3,
      scaleFrom: 0.93,
      intensity: 1.35,
    });
    tl.call(() => {
      fx.haze('#1B2A6B', 1.3, 0.6);
      fx.post('exposure', 0.9, 0.3);
      fx.edgeGlow(STAR_BLUE, 0.3, 0.4);
      fx.pedestalGlow(STAR_BLUE, 1.4, 0.3);
      fx.light([0, 4.4, -3.2], { color: STAR_BLUE, intensity: 10, distance: 9, duration: 1.1, attack: 0.3 });
      fx.sfx('vfx_aura', { volume: 0.45, rate: 0.7 });
    }, [], T_WIDE);
    // the orbiting stars
    for (let i = 0; i < 3; i++) {
      tl.fromTo(orbiters[i].mesh.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'back.out(2)', immediateRender: false }, T_ORBIT + i * 0.06);
      tl.fromTo(orbiters[i].amp, { value: 0 }, { value: 1, duration: 0.15, immediateRender: false }, T_ORBIT + i * 0.06);
    }
    tl.call(() => {
      trails = anchors.map((a, i) => fx.trail(a, { color: i === 1 ? GOLD : STAR_BLUE, width: 0.1, length: 22, intensity: 3 }));
      fx.sfx('mythic_star', { volume: 0.35, rate: 1.3 });
    }, [], T_ORBIT);
    // the cut-in on the eye
    c.cutIn(T_EYE_CUT, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.7,
      height: 0.22,
      window: 0.36,
      windowX: 0.3,
      label: 'FORGIASTELLE',
      labelFont: 'display',
      sublabel: 'aurelion sol · star forger',
      colorA: '#0B1446',
      colorB: GOLD,
      in: 0.12,
      hold: 0.28,
      out: 0.1,
      seed: 3,
    });
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.1 });
      fx.sfx('mythic_charge', { volume: 0.32, rate: 0.85 });
    }, [], T_EYE_CUT);

    // S4 — the forge: three stars become one, the breath, the hammer, the ignition
    c.shot(T_FORGE, orbit({ target: [FORGE.x, FORGE.y - 0.1, FORGE.z], yaw: -12, pitch: -9, dist: 3.9, fov: 48 }), {
      to: orbit({ target: [FORGE.x, FORGE.y - 0.05, FORGE.z], yaw: -4, pitch: -6, dist: 3.1, fov: 46 }),
      hold: T_FALL - T_FORGE,
      roll: 0.08,
      rollTo: -0.04,
    });
    tl.to(orb, { cx: FORGE.x, cy: FORGE.y, cz: FORGE.z, r: 0, spd: 9, duration: T_IGNITE - T_FORGE - 0.06, ease: 'power2.in' }, T_FORGE);
    tl.to(orb, { tilt: 0.6, flat: 0.6, duration: 0.3 }, T_FORGE);
    tl.call(() => {
      for (const t of trails) t(0.12);
      trails = [];
    }, [], T_IGNITE - 0.08);
    for (const o of orbiters) tl.to(o.amp, { value: 0, duration: 0.06 }, T_IGNITE - 0.06);
    // the proto-star grows as the three fall in
    tl.call(() => forged.mesh.position.copy(FORGE), [], T_FORGE);
    tl.fromTo(forged.mesh.scale, { x: 0.1, y: 0.1, z: 0.1 }, { x: 0.38, y: 0.38, z: 0.38, duration: T_IGNITE - T_FORGE, ease: 'power1.in', immediateRender: false }, T_FORGE);
    tl.fromTo(forged.amp, { value: 0 }, { value: 0.9, duration: 0.2, immediateRender: false }, T_FORGE);
    tl.fromTo(forged.corona, { value: 0 }, { value: 0.5, duration: T_IGNITE - T_FORGE, immediateRender: false }, T_FORGE);
    // LIGHT OF THE STARS — the stellar breath from the giant's jaws
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.45, rate: 0.72 });
      fx.beam(JAWS, FORGE, { color: STAR_BLUE, width: 0.34, duration: 0.5, intensity: 2.6, attack: 0.07 });
      fx.beam(JAWS, FORGE, { color: STARLIGHT, width: 0.1, duration: 0.46, intensity: 3.6, attack: 0.05 });
      tmp.subVectors(FORGE, JAWS).normalize();
      fx.stream({
        rate: 220,
        duration: 0.42,
        count: 0,
        at: JAWS,
        spread: 0.12,
        velocity: { dir: [tmp.x, tmp.y, tmp.z], cone: 0.09, speed: [9, 13] },
        life: [0.3, 0.42],
        size: [0.02, 0.05],
        color: [STARLIGHT, STAR_BLUE, GOLD_HOT],
        shape: 'star',
        spin: [-4, 4],
        intensity: 3,
      });
      fx.stream({
        rate: 120,
        duration: 0.5,
        count: 0,
        at: FORGE,
        ring: { radius: [0.9, 1.6], axis: 'z' },
        velocity: { radial: [-3.4, -2.2], swirl: [1.4, 2.6] },
        life: [0.3, 0.45],
        size: [0.014, 0.03],
        color: [GOLD, STAR_BLUE, STARLIGHT],
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
    }, [], T_BREATH);
    // three hammer-blows of the forge (the anvil rings higher each time)
    T_STRIKES.forEach((t, i) => {
      tl.call(() => {
        fx.sfx('clash_hit', { volume: 0.32 + i * 0.06, rate: 1.05 + i * 0.16 });
        fx.sfx('stat_tick', { volume: 0.4, rate: 0.7 + i * 0.15 });
        fx.sphere(FORGE, { mode: 'energy', radius: 0.32 + i * 0.07, color: GOLD, intensity: 4.5, duration: 0.16, grow: 0.05 });
        fx.shockwave(FORGE, { color: GOLD_HOT, radius: 1.0 + i * 0.4, duration: 0.22, facing: 'camera', intensity: 2.6, thickness: 0.05 });
        fx.burst({
          count: 36,
          at: FORGE,
          spread: 0.1,
          velocity: { radial: [3, 7] },
          life: [0.16, 0.32],
          size: [0.016, 0.032],
          color: [GOLD, EMBER, GOLD_HOT],
          drag: 2.5,
          gravity: 4,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3.2,
        });
        fx.light(FORGE, { color: STARLIGHT, intensity: 10 + i * 4, distance: 3.5, duration: 0.18 });
        fx.shake(0.12 + i * 0.05);
      }, [], t);
      tl.to(forged.mesh.scale, { x: 0.46 + i * 0.06, y: 0.46 + i * 0.06, z: 0.46 + i * 0.06, duration: 0.05, ease: 'power3.out', yoyo: true, repeat: 1 }, t);
    });
    // IGNITION — a new star
    c.ramp(T_IGNITE - 0.02, 0.3, { in: 0.04, hold: 0.14, out: 0.1 });
    c.flare(T_IGNITE, FORGE, { color: GOLD_HOT, width: 8, in: 0.03, out: 0.3, peak: 0.75 });
    c.focusLines(T_IGNITE, { color: GOLD_HOT, inner: 0.34, density: 1.1, opacity: 0.45, in: 0.04, hold: 0.18, out: 0.1 });
    tl.to(forged.mesh.scale, { x: 0.5, y: 0.5, z: 0.5, duration: 0.1, ease: 'expo.out' }, T_IGNITE);
    tl.to(forged.amp, { value: 0.7, duration: 0.12, ease: 'power1.out' }, T_IGNITE + 0.08);
    tl.to(forged.amp, { value: 1, duration: 0.05 }, T_IGNITE);
    tl.to(forged.corona, { value: 1, duration: 0.08 }, T_IGNITE);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_star', { volume: 1 });
      fx.flash(GOLD_HOT, 0.1, 0.18);
      fx.shockwave(FORGE, { color: STAR_BLUE, radius: 3.4, duration: 0.45, facing: 'camera', intensity: 3, thickness: 0.04 });
      fx.shock(FORGE, { strength: 0.035, duration: 0.5, radius: 0.9 });
      fx.light(FORGE, { color: STARLIGHT, intensity: 22, distance: 5, duration: 0.45 });
      fx.edgeGlow(GOLD, 0.5, 0.08);
      fx.burst({ count: 140, at: FORGE, spread: 0.2, velocity: { radial: [2, 6] }, life: [0.3, 0.6], size: [0.016, 0.036], color: [STARLIGHT, GOLD_HOT, STAR_BLUE], drag: 2, shape: 'star', intensity: 3.2 });
    }, [], T_IGNITE);
    // and it is flung up into the sky
    tl.to(forged.mesh.position, { y: FORGE.y + 6.5, duration: 0.1, ease: 'power3.in' }, T_LAUNCH - 0.02);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.45, rate: 0.75 }), [], T_LAUNCH - 0.02);

    // S5 — THE SKIES DESCEND: the meteor comes back down, straight past the lens
    c.shot(T_FALL, P_METEOR_A, { to: P_METEOR_B, hold: T_IMPACT - T_FALL, ease: 'power1.in', roll: -0.1, rollTo: -0.04 });
    c.caption(T_FALL, { speaker: 'Aurelion Sol', line: 'I cieli discendono.', original: 'The Skies Descend.', cps: 46, hold: 0.55 });
    tl.call(() => {
      meteorAnchor.position.copy(SKY_FROM);
      forged.mesh.position.copy(SKY_FROM);
      forged.mesh.scale.setScalar(1.1);
      forgedFollow = true;
      fx.post('chroma', 0.008, 0.2);
      meteorTrail = fx.trail(meteorAnchor, { color: EMBER, width: 0.3, length: 30, intensity: 3.4 });
      meteorEmbers = fx.stream({
        rate: 260,
        duration: T_IMPACT - T_FALL,
        count: 0,
        at: meteorAnchor.position,
        spread: 0.25,
        velocity: { dir: [-0.6, 0.8, -0.1], cone: 0.5, speed: [0.5, 2.2] },
        life: [0.25, 0.5],
        size: [0.03, 0.07],
        color: [EMBER, GOLD, GOLD_HOT, STARLIGHT],
        shape: 'ember',
        intensity: 3,
      });
      fx.sfx('card_whoosh', { volume: 0.55, rate: 0.55 });
      fx.sfx('mythic_charge', { volume: 0.4, rate: 1.25 });
      fx.light([-3.0, 4.6, -1.6], { color: EMBER, intensity: 14, distance: 12, duration: 0.45, attack: 0.3 });
    }, [], T_FALL);
    tl.fromTo(
      meteorAnchor.position,
      { x: SKY_FROM.x, y: SKY_FROM.y, z: SKY_FROM.z },
      { x: pedestalTop.x, y: pedestalTop.y + 0.2, z: pedestalTop.z, duration: T_IMPACT - T_FALL, ease: 'power2.in', immediateRender: false },
      T_FALL,
    );

    // S6 — impact, seen wide and high: the whole table jumps
    c.shot(T_IMPACT, SHOT.establishing({ dist: 10.6, pitch: 27, yaw: -4 }), {
      to: SHOT.establishing({ dist: 9.4, pitch: 25, yaw: 2 }),
      hold: T_HERO_CUT - T_IMPACT,
      roll: -0.03,
      rollTo: 0.01,
      dip: true,
    });
    c.tableQuake(T_IMPACT + 0.02, { height: 0.34, tilt: 0.22, duration: 0.62, stagger: 0.03 });
    tl.call(() => {
      forgedFollow = false;
      forged.amp.value = 0;
      forged.mesh.scale.setScalar(0.0001);
      meteorTrail?.(0.1);
      meteorEmbers?.();
      const p = pedestalTop;
      const at: [number, number, number] = [p.x, p.y + 0.03, p.z];
      fx.sfx('mythic_explosion', { volume: 0.7, rate: 0.85 });
      fx.sfx('mythic_rumble', { volume: 0.55 });
      fx.flash(GOLD_HOT, 0.2, 0.25);
      fx.shake(0.75);
      fx.hitStop(0.07, 0.05);
      fx.post('chroma', 0, 0.4);
      fx.ambience(0.3, 0.05);
      fx.haze(EMBER, 1.0, 0.6);
      fx.pedestalKick(30, 1.6);
      fx.pedestalGlow(GOLD, 6, 0.05);
      fx.crack(at, { color: GOLD, radius: 1.5, duration: 1.4, intensity: 3 });
      fx.shockwave(at, { color: GOLD, radius: 9, duration: 0.8, facing: 'y', intensity: 3.2, thickness: 0.035 });
      fx.shockwave(at, { color: STAR_BLUE, radius: 5, duration: 0.55, facing: 'y', intensity: 2.2, thickness: 0.05, delay: 0.05 });
      fx.pillar(at, { color: GOLD, radius: 0.42, height: 7, duration: 0.34, intensity: 1.8, swirl: 1.5 });
      fx.light(at, { color: EMBER, intensity: 40, distance: 16, duration: 0.8 });
      fx.burst({
        count: 160,
        at,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [3, 9] },
        life: [0.5, 1.0],
        size: [0.02, 0.05],
        color: [EMBER, GOLD, GOLD_HOT],
        gravity: 7,
        drag: 0.8,
        shape: 'ember',
        intensity: 3,
      });
      fx.burst({
        count: 40,
        at,
        spread: 0.25,
        velocity: { dir: [0, 1, 0], cone: 1.0, speed: [2.5, 6] },
        life: [0.6, 1.0],
        size: [0.05, 0.1],
        color: [STARLIGHT, STAR_BLUE],
        gravity: 6,
        drag: 0.6,
        shape: 'star',
        spin: [-8, 8],
        intensity: 3.4,
      });
      fx.burst({
        count: 26,
        at,
        ring: { radius: [0.6, 1.2] },
        velocity: { radial: [1.5, 3], dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.8] },
        life: [0.7, 1.1],
        size: [0.25, 0.5],
        endScale: 2.2,
        color: ['#4A3A5A', '#2A2340', '#6B5A4A'],
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.5,
      });
    }, [], T_IMPACT);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.2, pitch: -11, yaw: 9, fov: 46 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -6, yaw: 2, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: 0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_HERO_CUT, { ambience: 0.3, exposure: 0.95, key: 1.1, duration: 0.4 });
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { offset: [0, -0.95, 0], scale: 0.4, rot: [0, Math.PI * 0.5, 0], duration: 0.5, ease: 'back.out(1.5)', rotEase: 'expo.out' });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.4, rate: 0.85 });
      fx.key({ color: '#FFE9CF', angle: 0.28, duration: 0.4 });
      fx.haze('#1B2A6B', 0.7, 0.6);
      fx.burst({
        count: 60,
        at: [pedestalTop.x, pedestalTop.y + 0.1, pedestalTop.z],
        ring: { radius: [0.3, 0.7] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [1.5, 3.5] },
        life: [0.4, 0.7],
        size: [0.02, 0.045],
        color: [GOLD, STARLIGHT],
        shape: 'star',
        drag: 1.4,
        intensity: 3,
      });
    }, [], T_LAND);
    // the three stars orbit the slab one last time, small and close
    tl.call(() => {
      orb.cx = rest.position.x;
      orb.cy = rest.position.y;
      orb.cz = rest.position.z;
      orb.r = 0.95;
      orb.spd = 3.2;
      orb.tilt = 0.32;
      orb.flat = 0.5;
      trails = anchors.map((a, i) => fx.trail(a, { color: i === 1 ? GOLD : STAR_BLUE, width: 0.05, length: 16, intensity: 2.6 }));
    }, [], T_LAND + 0.1);
    for (let i = 0; i < 3; i++) {
      tl.fromTo(orbiters[i].mesh.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 0.45, y: 0.45, z: 0.45, duration: 0.25, ease: 'back.out(2)', immediateRender: false }, T_LAND + 0.1);
      tl.to(orbiters[i].amp, { value: 0.9, duration: 0.1 }, T_LAND + 0.1);
      tl.to(orbiters[i].amp, { value: 0, duration: 0.3, ease: 'power1.in' }, T_SETTLE - 0.36);
    }
    tl.to(orb, { r: 1.25, duration: 0.8, ease: 'sine.out' }, T_HERO);
    tl.call(() => {
      for (const t of trails) t(0.25);
      trails = [];
    }, [], T_SETTLE - 0.3);

    c.heroFrame(T_HERO, { color: GOLD, flash: 0.14 });

    // divine vanity: «you may applaud» — and a light rain of golden stars
    c.caption(T_VANITY, { speaker: 'Aurelion Sol', line: 'Prego. Potete applaudire.', cps: 50, hold: 0.3 });
    tl.call(() => {
      fx.sfx('round_win', { volume: 0.35, rate: 1.15 });
      fx.burst({
        count: 70,
        at: [rest.position.x, rest.position.y + 1.6, rest.position.z + 0.3],
        spread: [1.6, 0.3, 0.6],
        velocity: { dir: [0, -1, 0], cone: 0.35, speed: [0.5, 1.2] },
        life: [0.7, 0.9],
        size: [0.035, 0.07],
        color: [GOLD, GOLD_HOT],
        gravity: 0.6,
        shape: 'star',
        spin: [-5, 5],
        intensity: 2.6,
      });
    }, [], T_VANITY);
    tl.call(() => {
      portraitPoint(ctx, EYE[0], EYE[1], 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.2, endScale: 0.2, color: STARLIGHT, shape: 'star', intensity: 5, spin: 2 });
      fx.burst({ count: 1, at: tmp, life: 0.24, size: 0.07, endScale: 2.4, color: STAR_BLUE, shape: 'ring', intensity: 2 });
      fx.sfx('rarity_rare', { volume: 0.35, rate: 1.4 });
      ctx.slab.pulse(3.2, 0.6);
    }, [], T_EYE);
    void app;
    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default starForger;
