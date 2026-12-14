import * as THREE from 'three/webgpu';
import { abs, color, dot, float, mix, normalView, positionViewDirection, uniform } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, OVERLAY_FONTS, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  UN MILIONE DI SOLI // IL VOID — Sentry (Marvel)                       ~5.95 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.4 s for the slow-motion and the hit-stops)
 *
 *  Sentry is two characters in one body: the golden hero with «the power of a million exploding suns», and the
 *  Void — the black, tentacled thing that is the same man. And between them a fragile mind that never stops
 *  whispering. The cutscene is built on that duality: gold, then black eating the gold, then gold again… almost.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.10  CLOSE, frontal, slow push on the empty pedestal · THE NERVES. Total dark. Above the pedestal a
 *                single golden spark flickers like an anxious heartbeat (on, off, on). Whispers surface all over
 *                the frame — pale italic fragments that fade in and out («…chi sei, Bob?», «…non sei un eroe…»).
 *                Caption: «Ho la potenza di un milione di soli che esplodono.»
 *  S2 1.10–2.00  LOOKING UP into the vault · A MILLION SUNS. The spark detonates, and then everything does: a
 *                chain of golden suns ignites across the whole space above the table, one after another, faster
 *                and faster, the haze turning to gold. SFX: mythic_explosion, stacked rarity_epic.
 *
 *  II · MANIFESTAZIONE
 *  S3 2.00–2.85  WIDE, LOW, frontal · THE GOLDEN GUARDIAN. Sentry towers in the haze (duotone: cobalt cape-blue
 *                shadows, solar-gold light), a blinding golden pillar on the pedestal, rays fanning out, a blue
 *                cape-coloured flare. CUT-IN on his face «SENTRY» — «la potenza di un milione di soli» (sfxKey).
 *  S4 2.85–3.75  WIDE, frontal, the whole table · THE VOID. A hard cut to black: the giant flips to his negative,
 *                the gold sputters out, and black TENTACLES rise out of the table on P2's side, coiling towards the
 *                light (SPEED RAMP 0.35×); P1's side still burns gold — gold against black on the same table. The
 *                giant becomes the Void (black and blood red, tearing). DOUBLE VOICE: the bottom bar says «Io sono
 *                Sentry.» while the top bar answers in red «Io sono il Void.»; a mono cut-in, «IL VOID».
 *
 *  III · HERO FRAME
 *  S5 3.75–4.35  LOW from P1's side · THE SUN WINS. A white-gold nova bursts from the pedestal, the tentacles burn
 *                to ash and recoil into the table, the slab dives down out of the light trailing a blue streak (the
 *                cape) and stops dead on the pedestal.
 *  S6 4.35–5.95  LOW HERO → mythic pose. HERO FRAME + title at 4.6, golden haze… but one last whisper and a curl of
 *                black smoke slip out from under the slab before it settles. settle 5.72 → 5.95.
 *
 *  Source nods: «the power of a million exploding suns» (caption + the chain of suns) · golden aura and blue cape
 *  · the Void, its black tentacles devouring the light · the same body, two voices (double caption) · Bob
 *  Reynolds' fragile mind (whispers, the anxious flicker) · the Void never really leaves.
 */

const GOLD = '#FFC93C';
const SUN = '#FFE7A0';
const WHITE_GOLD = '#FFF6D8';
const CAPE = '#2A3F9D';
const CAPE_LIGHT = '#6E8BFF';
const VOID_RED = '#B0141E';
const VOID_DEEP = '#16040A';

/** Timeline beats (s). */
const T_FLICKER = 0.15;
const T_SUNS = 1.1;
const T_GOLD = 2.0;
const T_CUTIN = 2.2;
const T_VOID = 2.85;
const T_TENTACLES = 2.95;
const T_VOID_CUT = 3.28;
const T_NOVA = 3.75;
const T_LAND = 4.06;
const T_HERO_CUT = 4.35;
const T_HERO = 4.6;
const T_LAST_WHISPER = 5.05;
const T_SETTLE = 5.72;

/** Portrait calibration (public/assets/portraits/sentry.webp, 640 × 768): the face, the eyes. */
const FACE_FOCUS: readonly [number, number] = [0.633, 0.255];
/** The eyes on the slab face (slab-local units). */
const SLAB_EYES: readonly (readonly [number, number])[] = [
  [0.1, 0.2],
  [0.15, 0.2],
];

/** Whispers of a fragile mind (screen fractions, text). */
const WHISPERS: readonly (readonly [number, number, string])[] = [
  [0.14, 0.3, '…chi sei davvero, Bob?'],
  [0.66, 0.24, '…non sei un eroe…'],
  [0.22, 0.62, '…lui è ancora qui…'],
  [0.7, 0.58, '…ricordati di dimenticare…'],
  [0.43, 0.42, '…spegni la luce…'],
];

type V3 = [number, number, number];

/** The whispers: pale italic fragments scattered over the frame (DOM on the cutscene overlay). */
function whisperLayer(fx: FxScope): HTMLDivElement[] {
  const root = overlayRoot(fx);
  return WHISPERS.map(([x, y, text], i) => {
    const w = el(
      'div',
      {
        position: 'absolute',
        left: `${x * 100}vw`,
        top: `${y * 100}vh`,
        fontFamily: OVERLAY_FONTS.serif,
        fontStyle: 'italic',
        fontSize: `clamp(10px, ${1.2 + (i % 3) * 0.25}vw, 20px)`,
        color: i % 2 ? 'rgba(242,237,228,0.9)' : 'rgba(255,214,140,0.9)',
        letterSpacing: '0.06em',
        whiteSpace: 'nowrap',
        filter: 'blur(0.4px)',
        textShadow: '0 0 8px rgba(0,0,0,0.9)',
        opacity: '0',
      },
      root,
    );
    w.textContent = text;
    return w;
  });
}

/**
 * One Void tentacle: a tube along a coiling curve from the table up towards `to`, tapering to a point, pitch black
 * with a thin blood-red rim. It grows with `grow` (0..1, the draw range along the tube).
 */
function makeTentacle(
  fx: FxScope,
  mat: THREE.Material,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
  seed: number,
): { mesh: THREE.Mesh; grow: { value: number }; perSeg: number; segs: number } {
  const pts: THREE.Vector3[] = [];
  const N = 6;
  const side = new THREE.Vector3().subVectors(to, from).cross(new THREE.Vector3(0, 1, 0)).normalize();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = new THREE.Vector3().lerpVectors(from, to, t);
    // rise first, then reach: an arc, with a coil around the path
    p.y += Math.sin(t * Math.PI) * 1.6;
    const coil = Math.sin(t * Math.PI * 2.2 + seed) * 0.55 * Math.sin(t * Math.PI);
    p.addScaledVector(side, coil);
    p.z += Math.cos(t * Math.PI * 1.7 + seed * 1.3) * 0.3 * t;
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 64;
  const radial = 8;
  const geo = new THREE.TubeGeometry(curve, segs, radius, radial, false);
  // taper to a point: pull every ring towards its centre on the curve
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const k = Math.pow(1 - i / segs, 0.8) * 0.9 + 0.1 * (1 - i / segs);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(k).add(c);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const mesh = fx.add(new THREE.Mesh(geo, mat));
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  const perSeg = radial * 6;
  geo.setDrawRange(0, 0);
  return { mesh, grow: { value: 0 }, perSeg, segs };
}

const goldenVoid: CinematicDef = {
  id: 'golden-void',
  title: 'UN MILIONE DI SOLI // IL VOID',
  subtitle: 'Sentry — La potenza di un milione di soli che esplodono',
  owner: 'sentry',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character, pedestalTop } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const tmp = new THREE.Vector3();
    const coreA: V3 = [core.x, core.y, core.z];

    /* ── build up-front (materials compile during the prelude) ─────────────────────────────────── */
    const whispers = whisperLayer(fx);

    // the Void's tentacles: one shared program (black, a thin blood-red rim)
    const rimAmp = uniform(1);
    const tentMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
    const facing = abs(dot(normalView, positionViewDirection));
    const rim = float(1).sub(facing).pow(3.0);
    tentMat.colorNode = mix(color(VOID_DEEP).mul(0.25), color(VOID_RED).mul(2.2), rim.mul(rimAmp));
    const tentacles: ReturnType<typeof makeTentacle>[] = [];
    const roots: V3[] = [
      [2.2, 0.05, -1.8],
      [3.4, 0.05, 0.2],
      [1.8, 0.05, 1.3],
      [4.6, 0.05, -1.0],
      [0.6, 0.05, -2.6],
      [5.6, 0.05, 1.1],
      [2.9, 0.05, -2.9],
    ];
    roots.forEach((r, i) => {
      const from = new THREE.Vector3(r[0], r[1], r[2]);
      const to = new THREE.Vector3(core.x + 0.3 + (i % 3) * 0.2, core.y + 0.1 + ((i * 37) % 5) * 0.18, core.z + 0.2 - (i % 2) * 0.4);
      tentacles.push(makeTentacle(fx, tentMat, from, to, 0.13 + (i % 3) * 0.04, i * 1.7));
    });
    fx.onUpdate(() => {
      for (const t of tentacles) {
        const n = Math.round(THREE.MathUtils.clamp(t.grow.value, 0, 1) * t.segs) * t.perSeg;
        t.mesh.geometry.setDrawRange(0, n);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.6, key: 0.06, duration: 0.3 });
    c.caption(0.32, {
      speaker: 'Sentry',
      line: 'Ho la potenza di un milione di soli che esplodono.',
      original: 'the power of a million exploding suns',
      cps: 44,
      hold: 0.45,
    });

    // S1 — close, frontal, pushing in on the empty pedestal: an anxious golden heartbeat
    c.shot(0, orbit({ yaw: 6, pitch: 5, dist: 3.4, fov: 38 }), { to: orbit({ yaw: 2, pitch: 3, dist: 2.6, fov: 36 }), hold: T_SUNS, roll: -0.03, rollTo: 0.02 });
    const flick = [0.15, 0.31, 0.38, 0.62, 0.7, 0.92, 0.98];
    flick.forEach((ft, i) => {
      tl.call(
        () => {
          const k = (i + 1) / flick.length;
          fx.burst({ count: 1, at: coreA, life: 0.09 + k * 0.05, size: 0.12 + k * 0.18, endScale: 0.6, color: i % 2 ? SUN : GOLD, shape: 'star', intensity: 3 + k * 3, spin: 2 });
          fx.burst({ count: 1, at: coreA, life: 0.12, size: 0.06, endScale: 4 + k * 4, color: GOLD, shape: 'ring', intensity: 1.2 + k });
          fx.light(coreA, { color: GOLD, intensity: 4 + k * 10, distance: 5, duration: 0.1 });
          if (i % 2 === 0) fx.sfx('stat_tick', { volume: 0.18 + k * 0.1, rate: 0.6 + k * 0.4 });
        },
        [],
        T_FLICKER + ft,
      );
    });
    // whispers surface and sink, overlapping (a mind that never goes quiet)
    whispers.forEach((w, i) => {
      const t0 = 0.12 + i * 0.17;
      tl.fromTo(w, { opacity: 0, x: -6 }, { opacity: 0.55 + (i % 2) * 0.2, x: 6, duration: 0.35, ease: 'sine.out', immediateRender: false }, t0);
      tl.to(w, { opacity: 0, x: 14, duration: 0.3, ease: 'sine.in' }, t0 + 0.42);
    });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.22, rate: 1.4 });
      fx.sfx('vfx_stealth', { volume: 0.2, rate: 0.7, delay: 0.3 });
    }, [], 0.12);

    // S2 — looking up into the vault: A MILLION SUNS
    c.shot(T_SUNS, SHOT.sky({ yaw: -6, pitch: -34, dist: 5.2, fov: 58, target: [0, 4.2, -1.2] }), {
      to: SHOT.sky({ yaw: 4, pitch: -28, dist: 6.6, fov: 60, target: [0, 4.4, -1.2] }),
      hold: T_GOLD - T_SUNS,
      roll: 0.06,
      rollTo: -0.03,
    });
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.55, rate: 1.1 });
      fx.flash(SUN, 0.32, 0.2);
      fx.haze(GOLD, 0.8, 1.2);
      fx.ambience(0.14, 0.5);
      fx.post('exposure', 0.78, 0.5);
      fx.edgeGlow(GOLD, 0.35, 0.3);
    }, [], T_SUNS);
    // the suns: an accelerating chain of detonations filling the space above the table
    const N_SUNS = 26;
    for (let i = 0; i < N_SUNS; i++) {
      const f = i / N_SUNS;
      const ts = T_SUNS + 0.86 * Math.pow(f, 0.7);
      // a golden spiral outwards from the slab point, rising
      const a = i * 2.39996;
      const r = 0.4 + f * 5.2;
      const p: V3 = [Math.cos(a) * r, 2.2 + f * 3.4 + Math.sin(i * 1.3) * 0.6, -1.2 + Math.sin(a) * r * 0.45];
      const big = i % 5 === 0;
      tl.call(
        () => {
          fx.burst({ count: 1, at: p, life: 0.34, size: big ? 1.5 : 0.8, endScale: 1.6, color: i % 3 ? GOLD : WHITE_GOLD, shape: 'dot', intensity: big ? 3.6 : 2.6 });
          fx.burst({ count: 1, at: p, life: 0.3, size: big ? 0.7 : 0.4, endScale: 0.3, color: WHITE_GOLD, shape: 'star', intensity: 4, spin: 3 });
          fx.burst({
            count: big ? 30 : 12,
            at: p,
            spread: 0.05,
            velocity: { radial: [1.5, big ? 5 : 3] },
            life: [0.25, 0.45],
            size: [0.02, 0.045],
            color: [GOLD, SUN, WHITE_GOLD],
            drag: 2.5,
            shape: 'spark',
            stretch: 0.05,
            intensity: 3,
          });
          if (big) {
            fx.light(p, { color: GOLD, intensity: 20, distance: 9, duration: 0.3 });
            fx.sfx('mythic_explosion', { volume: 0.22, rate: 1.3 + Math.random() * 0.25 });
            fx.shake(0.12);
          } else if (i % 2) fx.sfx('rarity_epic', { volume: 0.1, rate: 1.2 + f * 0.4 });
        },
        [],
        ts,
      );
    }

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — wide, low, frontal: the Golden Guardian
    c.shot(T_GOLD, orbit({ target: [0, 3.0, -1.6], yaw: -3, pitch: 1, dist: 9.6, fov: 48 }), {
      to: orbit({ target: [0, 3.2, -1.6], yaw: 2, pitch: -1, dist: 8.4, fov: 48 }),
      hold: T_VOID - T_GOLD,
      roll: -0.02,
      rollTo: 0.02,
    });
    const gold = c.apparition(T_GOLD + 0.02, {
      look: 'duotone',
      colorA: '#141E52',
      colorB: '#FFF1C4',
      at: [0, 3.5, -3.8],
      height: 5.8,
      from: 'center',
      in: 0.32,
      hold: 0.5,
      out: 0.02,
      intensity: 1.25,
    });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_aura', { volume: 1 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 1.3 });
      fx.pillar([pedestalTop.x, pedestalTop.y, pedestalTop.z], { color: GOLD, radius: 0.55, height: 11, duration: 0.8, intensity: 1.3, swirl: 0.9 });
      fx.key({ color: SUN, intensity: 1.6, angle: 0.36, duration: 0.15 });
      fx.ambience(0.3, 0.3);
      fx.post('exposure', 0.95, 0.3);
      fx.edgeGlow(GOLD, 0.55, 0.12);
      fx.light([0, 3.4, -3.0], { color: GOLD, intensity: 12, distance: 12, duration: 0.85 });
      fx.shockwave(coreA, { color: GOLD, radius: 5, duration: 0.5, facing: 'camera', intensity: 1.6, thickness: 0.03 });
      // rays fanning out of the slab point
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.15;
        const to: V3 = [core.x + Math.cos(a) * 6, core.y + Math.sin(a) * 4, core.z - 1];
        fx.beam(coreA, to, { color: i % 2 ? GOLD : WHITE_GOLD, width: 0.016, duration: 0.6, intensity: 1.5, delay: i * 0.02, attack: 0.08 });
      }
      fx.stream({
        rate: 120,
        duration: 0.8,
        count: 0,
        at: [pedestalTop.x, pedestalTop.y + 0.1, pedestalTop.z],
        ring: { radius: [0.5, 1.2], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.2, speed: [1.5, 3.5] },
        life: [0.4, 0.7],
        size: [0.02, 0.05],
        color: [GOLD, SUN, WHITE_GOLD],
        shape: 'dot',
        intensity: 3,
      });
    }, [], T_GOLD);
    // the blue of the cape: a cobalt flare along the horizon under the golden figure
    c.flare(T_GOLD + 0.06, [0, 1.0, -2.4], { color: CAPE_LIGHT, width: 11, height: 0.4, in: 0.08, out: 0.5, peak: 0.6 });
    c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.3,
      height: 0.24,
      window: 0.4,
      windowX: 0.36,
      label: 'SENTRY',
      labelFont: 'syne',
      sublabel: 'la potenza di un milione di soli',
      colorA: CAPE,
      colorB: GOLD,
      in: 0.1,
      hold: 0.38,
      out: 0.1,
      seed: 3,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.9 }), [], T_CUTIN);

    // S4 — THE VOID: hard cut to the whole table; black against gold
    c.shot(T_VOID, orbit({ target: [0, 1.5, -0.8], yaw: -2, pitch: 15, dist: 10.6, fov: 48 }), {
      to: orbit({ target: [0.2, 1.6, -0.8], yaw: 4, pitch: 12, dist: 9.6, fov: 48 }),
      hold: T_VOID_CUT - T_VOID,
      roll: 0.04,
      rollTo: 0.07,
    });
    // the gold giant flips negative for a breath, then the Void stands in its place
    tl.to(gold.negative, { value: 1, duration: 0.02 }, T_VOID - 0.03);
    tl.to(gold.glitch, { value: 0.7, duration: 0.02 }, T_VOID - 0.03);
    const voidApp = c.apparition(T_VOID + 0.02, {
      look: 'duotone',
      colorA: '#000000',
      colorB: '#C0303A',
      at: [0, 3.5, -3.8],
      height: 6.1,
      from: 'noise',
      in: 0.24,
      hold: 0.55,
      out: 0.25,
      intensity: 1.4,
    });
    tl.fromTo(voidApp.negative, { value: 1 }, { value: 0, duration: 0.16, ease: 'power2.in', immediateRender: false }, T_VOID);
    tl.fromTo(voidApp.glitch, { value: 0.5 }, { value: 0.12, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_VOID);
    tl.to(voidApp.glitch, { value: 0.6, duration: 0.06, yoyo: true, repeat: 3 }, T_VOID + 0.55);
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.75, rate: 0.8 });
      fx.sfx('vfx_glitch', { volume: 0.35, rate: 0.7 });
      fx.ambience(0.05, 0.08);
      fx.key({ color: '#3A0A10', intensity: 0.25, angle: 0.4, duration: 0.08 });
      fx.post('exposure', 0.74, 0.1);
      fx.post('saturation', 0.7, 0.2);
      fx.haze(VOID_DEEP, 1.6, 1.2);
      fx.edgeGlow(VOID_RED, 0.3, 0.1);
      fx.shake(0.28);
      fx.shock(coreA, { strength: 0.05, duration: 0.5, radius: 1.2 });
      // gold still burns on P1's side of the table…
      fx.pillar([-4.6, 0, 0], { color: GOLD, radius: 1.5, height: 5, duration: 1.1, intensity: 1.5, swirl: 0.7 });
      fx.light([-4.2, 1.6, 0], { color: GOLD, intensity: 26, distance: 9, duration: 1.0, attack: 0.05 });
      fx.stream({
        rate: 70,
        duration: 0.85,
        count: 0,
        at: [-4.2, 0.2, 0],
        spread: [3, 0.1, 2],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.6, 1.5] },
        life: [0.5, 0.8],
        size: [0.03, 0.06],
        color: [GOLD, SUN],
        shape: 'dot',
        intensity: 2.6,
      });
      // …while P2's side drowns in black smoke
      fx.stream({
        rate: 60,
        duration: 0.85,
        count: 0,
        at: [3.6, 0.2, -0.4],
        spread: [2.6, 0.1, 2],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.8] },
        life: [0.6, 0.9],
        size: [0.5, 0.9],
        endScale: 2,
        color: [VOID_DEEP, '#000000'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.85,
      });
    }, [], T_VOID);
    // the tentacles rise out of the table, coiling towards the light
    tentacles.forEach((t, i) => {
      tl.fromTo(t.grow, { value: 0 }, { value: 1, duration: 0.55 + (i % 3) * 0.1, ease: 'power2.out', immediateRender: false }, T_TENTACLES + i * 0.04);
    });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.55, rate: 0.6 });
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.7 });
      for (const r of roots) fx.burst({ count: 10, at: r, spread: 0.2, velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.5, 1.5] }, life: [0.4, 0.7], size: [0.2, 0.4], endScale: 2, color: ['#000000', VOID_DEEP], shape: 'smoke', blend: 'alpha', intensity: 0.8 });
    }, [], T_TENTACLES);
    c.ramp(T_TENTACLES + 0.12, 0.35, { in: 0.05, hold: 0.25, out: 0.14 });
    // DOUBLE VOICE: the same man, two bars
    c.caption(T_VOID + 0.05, { speaker: 'Sentry', line: 'Io sono Sentry.', cps: 36, hold: 0.55 });
    c.caption(T_VOID + 0.2, { speaker: 'Il Void', line: 'Io sono il Void.', bar: 'top', color: VOID_RED, cps: 30, hold: 0.5 });

    // the Void devours: a mono cut-in (the same face, drained of every colour), the light swallowed
    c.shot(T_VOID_CUT, orbit({ target: [0.4, 1.6, -0.6], yaw: 48, pitch: 6, dist: 4.4, fov: 44 }), {
      to: orbit({ target: [0.3, 1.55, -0.6], yaw: 40, pitch: 4, dist: 3.7, fov: 42 }),
      hold: T_NOVA - T_VOID_CUT,
      roll: -0.08,
      rollTo: -0.03,
    });
    c.cutIn(T_VOID_CUT + 0.04, {
      focus: FACE_FOCUS,
      zoom: 0.15,
      from: 'right',
      y: 0.7,
      height: 0.2,
      window: 0.36,
      windowX: 0.66,
      look: 'mono',
      label: 'IL VOID',
      labelFont: 'display',
      labelColor: '#E8DCDC',
      sublabel: 'la stessa mente · l’altra metà',
      colorA: '#050304',
      colorB: VOID_RED,
      in: 0.08,
      hold: 0.24,
      out: 0.08,
      seed: 13,
    });
    let voidCore: ReturnType<typeof fx.sphere> | null = null;
    tl.call(() => {
      voidCore = fx.sphere(coreA, { mode: 'void', radius: 0.55, color: VOID_RED, intensity: 2, duration: 1, grow: 0.3, hold: true });
      fx.sfx('mythic_portal', { volume: 0.4, rate: 0.6 });
      fx.sphere(coreA, { mode: 'energy', radius: 0.4, color: GOLD, intensity: 3.5, duration: 0.3, grow: 0.02 });
      fx.burst({ count: 60, at: coreA, ring: { radius: [1.2, 2.2], axis: 'z' }, velocity: { radial: [-3.5, -2.2], swirl: [0.8, 1.6] }, life: [0.35, 0.5], size: [0.02, 0.04], color: [GOLD, SUN], shape: 'spark', stretch: 0.05, intensity: 3 });
    }, [], T_VOID_CUT);
    // a whisper slips through the gap
    tl.fromTo(whispers[1]!, { opacity: 0, x: 0 }, { opacity: 0.8, x: 8, duration: 0.18, immediateRender: false }, T_VOID_CUT + 0.1);
    tl.to(whispers[1]!, { opacity: 0, duration: 0.18 }, T_VOID_CUT + 0.34);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S5 — the sun wins: a nova from the pedestal, the tentacles burn away, the slab dives in
    c.shot(T_NOVA, SHOT.overTable(-1, { dist: 7.2, pitch: 10, fov: 40, target: [0, 1.5, -0.6] }), {
      to: SHOT.overTable(-1, { dist: 6.2, pitch: 7, fov: 40, target: [0, 1.45, -0.6] }),
      hold: T_HERO_CUT - T_NOVA,
      roll: -0.04,
      rollTo: 0,
    });
    c.flare(T_NOVA, coreA, { color: WHITE_GOLD, width: 10, in: 0.03, out: 0.45, peak: 1 });
    tl.call(() => {
      if (voidCore) {
        const vc = voidCore;
        fx.tween(vc.object.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'expo.in', onComplete: () => vc.dispose() });
        voidCore = null;
      }
      fx.sfx('mythic_explosion', { volume: 0.7, rate: 0.95 });
      fx.sfx('mythic_star', { volume: 0.4, rate: 0.9, delay: 0.05 });
      fx.flash(WHITE_GOLD, 0.28, 0.2);
      fx.hitStop(0.07, 0.05);
      fx.shake(0.4);
      fx.ambience(0.34, 0.25);
      fx.post('exposure', 1, 0.25);
      fx.post('saturation', 1.1, 0.25);
      fx.key({ color: SUN, intensity: 1.3, angle: 0.3, duration: 0.12 });
      fx.haze(GOLD, 1.2, 1);
      fx.sphere(coreA, { mode: 'energy', radius: 1.0, color: GOLD, intensity: 3.2, duration: 0.4, grow: 0.08 });
      fx.sphere(coreA, { mode: 'shell', radius: 2.6, color: SUN, intensity: 1.6, duration: 0.45 });
      fx.shockwave([pedestalTop.x, pedestalTop.y + 0.03, pedestalTop.z], { color: GOLD, radius: 8.5, duration: 0.7, facing: 'y', intensity: 2.4, thickness: 0.03 });
      fx.light(coreA, { color: GOLD, intensity: 34, distance: 12, duration: 0.6 });
      // the tentacles burn to ash along their length
      for (const r of roots) {
        fx.burst({ count: 22, at: [r[0], 0.6, r[2]], spread: [0.6, 0.6, 0.6], velocity: { dir: [0, 1, 0], cone: 1, speed: [0.5, 2] }, life: [0.4, 0.8], size: [0.02, 0.05], color: [GOLD, '#FF8A3A', VOID_RED], gravity: -0.5, shape: 'ember', intensity: 2.8 });
      }
    }, [], T_NOVA);
    tl.to(rimAmp, { value: 4, duration: 0.06 }, T_NOVA);
    tentacles.forEach((t, i) => {
      tl.to(t.grow, { value: 0, duration: 0.3, ease: 'power2.in' }, T_NOVA + 0.02 + (i % 3) * 0.03);
    });
    reveal(ctx, tl, T_LAND - 0.24);
    enterFrom(ctx, tl, T_LAND - 0.24, { offset: [-1.6, 3.4, 0.6], rot: [0.4, -0.5, 0.25], duration: 0.24, ease: 'power3.in', rotEase: 'power2.out' });
    const capeTarget = ctx.slab.group;
    let capeTrail: ((fade?: number) => void) | null = null;
    tl.call(() => {
      capeTrail = fx.trail(capeTarget, { color: CAPE_LIGHT, width: 0.32, length: 16, intensity: 2.4 });
      fx.sfx('card_whoosh', { volume: 0.55, rate: 0.8 });
    }, [], T_LAND - 0.24);
    tl.call(() => {
      capeTrail?.(0.3);
      const p = pedestalTop;
      fx.sfx('card_place', { volume: 0.6, rate: 0.85 });
      fx.sfx('clash_hit', { volume: 0.35, rate: 0.9 });
      fx.shockwave([p.x, p.y + 0.02, p.z], { color: SUN, radius: 4, duration: 0.5, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.shockwave([p.x, p.y + 0.03, p.z], { color: CAPE_LIGHT, radius: 6, duration: 0.7, facing: 'y', intensity: 1.4, thickness: 0.02, delay: 0.05 });
      fx.light(coreA, { color: SUN, intensity: 20, duration: 0.4 });
      fx.shake(0.3);
      fx.burst({ count: 50, at: [p.x, p.y + 0.06, p.z], ring: { radius: [0.4, 0.9], axis: 'y' }, velocity: { radial: [2, 5] }, life: [0.3, 0.6], size: [0.02, 0.05], color: [GOLD, SUN, WHITE_GOLD], drag: 2, shape: 'spark', stretch: 0.05, intensity: 3 });
    }, [], T_LAND);
    c.tableQuake(T_LAND + 0.02, { height: 0.12, tilt: 0.1, duration: 0.5, stagger: 0.02 });

    // S6 — low hero angle rising to the mythic pose
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 3.9, pitch: -10, yaw: -10, fov: 46 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -6, yaw: -4, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.heroFrame(T_HERO, { color: GOLD });
    tl.call(() => {
      for (const [x, y] of SLAB_EYES) {
        portraitPoint(ctx, x, y, 0.1, tmp);
        fx.burst({ count: 1, at: tmp, life: 0.28, size: 0.12, endScale: 0.2, color: WHITE_GOLD, shape: 'star', intensity: 4, spin: 2 });
      }
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.1 });
      fx.stream({
        rate: 40,
        duration: 0.9,
        count: 0,
        at: coreA,
        spread: [0.7, 0.9, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.2, 0.6] },
        life: [0.5, 0.9],
        size: [0.015, 0.035],
        color: [GOLD, SUN],
        shape: 'dot',
        intensity: 2.6,
      });
      ctx.slab.pulse(3, 0.6);
    }, [], T_HERO + 0.18);
    // …but the Void never really leaves: a last whisper and a curl of black smoke from under the slab
    tl.fromTo(whispers[2]!, { opacity: 0, x: 0 }, { opacity: 0.7, x: 6, duration: 0.25, immediateRender: false }, T_LAST_WHISPER);
    tl.to(whispers[2]!, { opacity: 0, duration: 0.3 }, T_LAST_WHISPER + 0.4);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.18, rate: 1.6 });
      fx.burst({
        count: 8,
        at: [core.x + 0.25, pedestalTop.y + 0.1, core.z + 0.2],
        spread: [0.3, 0.02, 0.2],
        velocity: { dir: [0.4, 1, 0.2], cone: 0.3, speed: [0.3, 0.6] },
        life: [0.6, 0.8],
        size: [0.12, 0.22],
        endScale: 2.2,
        color: ['#000000', VOID_DEEP],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
      fx.edgeGlow(mixHex(VOID_RED, '#000000', 0.4), 0.2, 0.1);
    }, [], T_LAST_WHISPER);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default goldenVoid;
