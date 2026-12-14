import * as THREE from 'three/webgpu';
import { abs, atan, color, exp, length, log, mix, mx_noise_float, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, starPts, poly, radial, glow, FONTS } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  VOTO CELESTIALE // BIG BANG — Alien X (Ben 10: Alien Force)          ~5.7 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.98  «HERO TIME»  Extreme close-up in the dark: the OMNITRIX dial floats in front of the pedestal,
 *                pops up and turns — click, click, click — the green hourglass cycling through the playlist;
 *                Ben types in the subtitles: «È ora di diventare eroi!» (It's Hero Time!). The palm slams the
 *                core: the iconic GREEN TRANSFORMATION FLASH swallows the frame.
 *  S2 0.98–1.74  «CELESTIALSAPIEN»  Hard cut on the flash to a low wide: the vault has become deep space (a
 *                motionless starfield fills the room), and ALIEN X towers in it — a body of night sky outlined
 *                in pale blue (duotone apparition). Fighting-game CUT-IN on the three-pointed horns and the
 *                green eyes: «ALIEN X» · celestialsapien.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.74–2.30  «BELLICUS»  Time stops (colour drains, every slab on the table hangs mid-air, a clock tick and
 *                silence): the omnipotent being cannot move until his personalities agree. Inside his head, two
 *                masks argue — BELLICUS, the fiery maned voice of Rage, roars in the top bar: «Distruggiamoli!»
 *  S4 2.30–3.06  «SERENA»  Reverse on SERENA, the serene voice of Compassion, in the bottom bar: «No. Li
 *                proteggeremo.» Pull back to the two-shot: the motion goes to the vote — «SÌ» «SÌ» «SÌ»
 *                (Bellicus, Serena… and Ben, the tie-breaker) — «UNANIMITÀ».
 *  S5 3.06–3.78  «BIG BANG»  Low wide: the masks and the giant are inhaled into a single point of light, a
 *                beat of nothing — then the universe is recreated from scratch: a white-green Big Bang, a
 *                thousand stars hurled outward (ralenti on the peak), a newborn spiral galaxy wheeling around
 *                the pedestal, every slab on the table thrown up by the first wave. Colour floods back.
 *
 *  III · HERO FRAME
 *  S6 3.78–5.70  From above, the galaxy's core condenses into the slab; cut to the low hero angle rising to the
 *                mythic pose. HERO FRAME + title at 4.36; the green eyes glint on the slab; Alien X closes the
 *                session: «Mozione approvata.» settle 5.46 → 5.68.
 *
 *  Source nods: the Omnitrix dial and its green flash · «It's Hero Time!» · the starfield body with the
 *  three-pointed horns and green eyes · Bellicus (rage) vs Serena (compassion), who must agree before he moves
 *  · Ben as the deciding third vote · frozen time · recreating the universe from scratch (Alien Force «X = Ben + 2»).
 */

const NIGHT = '#05061A';
const SKY = '#0B1240';
const OUTLINE = '#BFD8FF';
const OMNI = '#A6FF3D';
const OMNI_HOT = '#E6FFC2';
const RAGE = '#FF4A2E';
const RAGE_HOT = '#FFB07A';
const MERCY = '#9DFFD9';
const MERCY_HOT = '#EFFFF8';
const STARLIGHT = '#F4F8FF';

/** Timeline beats (s). */
const T_DIAL = 0.06;
const T_SLAM = 0.86;
const T_SPACE = 0.98;
const T_CUTIN = 1.24;
const T_FREEZE = 1.74;
const T_SERENA = 2.3;
const T_VOTE = 2.62;
const T_UNANIMOUS = 2.96;
const T_COLLAPSE = 3.06;
const T_BANG = 3.3;
const T_GALAXY = 3.78;
const T_FORM = 3.92;
const T_HERO_CUT = 4.14;
const T_HERO = 4.36;
const T_EYES = 4.8;
const T_SETTLE = 5.46;

/**
 * Portrait calibration (public/assets/portraits/alien-x.webp, 640 × 768): the green eyes sit high on the left
 * of the frame (≈ 105,240 and 170,212), the Omnitrix on the left shoulder (≈ 115,495).
 */
const IMG_EYE_L: readonly [number, number] = [105 / 640, 240 / 768];
const IMG_EYE_R: readonly [number, number] = [170 / 640, 212 / 768];
const FACE_FOCUS: readonly [number, number] = [0.235, 0.27];
/** The same points on the slab face (slab-local units: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.305, 0.121];
const EYE_R: readonly [number, number] = [-0.212, 0.161];

/** Where the Omnitrix floats in S1 (in front of the slab's hover point, towards the players). */
const DIAL_AT = new THREE.Vector3(0, 1.42, 0.2);
/** The two voices inside his head, either side of the apparition. */
const BELLICUS_AT = new THREE.Vector3(-1.3, 2.35, -1.5);
const SERENA_AT = new THREE.Vector3(1.3, 2.35, -1.5);

type FU = THREE.UniformNode<'float', number>;

/** A canvas-drawn billboard (alpha or additive), hidden until shown. */
function plate(fx: FxScope, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, blend: 'add' | 'alpha', px = 512): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const tex = canvasTex({ fx }, draw, px, 1);
  const mat = spriteMat({ fx }, tex, { blend, opacity: 1 });
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(w, w)), mat));
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, mat };
}

/** Omnitrix bezel: grey ring with four notches around a black face (the hourglass is a separate layer). */
function drawBezel(c: CanvasRenderingContext2D, w: number): void {
  const cx = w / 2;
  radial(c, cx, cx, w * 0.5, [
    [0, 'rgba(166,255,61,0.0)'],
    [0.82, 'rgba(166,255,61,0.0)'],
    [0.9, 'rgba(166,255,61,0.25)'],
    [1, 'rgba(166,255,61,0)'],
  ]);
  c.fillStyle = '#3A3F46';
  c.beginPath();
  c.arc(cx, cx, w * 0.42, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#8E98A4';
  c.lineWidth = w * 0.018;
  c.beginPath();
  c.arc(cx, cx, w * 0.405, 0, Math.PI * 2);
  c.stroke();
  // four notches on the turning ring
  c.fillStyle = '#1A1D22';
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    c.save();
    c.translate(cx + Math.cos(a) * w * 0.37, cx + Math.sin(a) * w * 0.37);
    c.rotate(a);
    c.fillRect(-w * 0.03, -w * 0.018, w * 0.06, w * 0.036);
    c.restore();
  }
  c.fillStyle = '#0C0E12';
  c.beginPath();
  c.arc(cx, cx, w * 0.31, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#5E6670';
  c.lineWidth = w * 0.01;
  c.stroke();
}

/** The green hourglass of the Omnitrix core (additive layer: it is light). */
function drawHourglass(c: CanvasRenderingContext2D, w: number): void {
  const cx = w / 2;
  const r = w * 0.29;
  const waist = w * 0.035;
  glow(c, OMNI, w * 0.06, () => {
    poly(c, [
      [cx - r * 0.78, cx - r * 0.98],
      [cx + r * 0.78, cx - r * 0.98],
      [cx + waist, cx],
      [cx + r * 0.78, cx + r * 0.98],
      [cx - r * 0.78, cx + r * 0.98],
      [cx - waist, cx],
    ], { fill: OMNI });
  });
  poly(c, [
    [cx - r * 0.5, cx - r * 0.78],
    [cx + r * 0.5, cx - r * 0.78],
    [cx + waist * 0.5, cx - r * 0.05],
    [cx - waist * 0.5, cx - r * 0.05],
  ], { fill: 'rgba(230,255,194,0.55)' });
}

/** BELLICUS — the maned mask of Rage: jagged flame mane, slit eyes under a crushed brow, a roaring mouth. */
function drawBellicus(c: CanvasRenderingContext2D, w: number): void {
  const cx = w / 2;
  const cy = w * 0.46;
  radial(c, cx, cy, w * 0.5, [
    [0, 'rgba(255,90,40,0.55)'],
    [0.55, 'rgba(255,60,30,0.22)'],
    [1, 'rgba(255,40,20,0)'],
  ]);
  glow(c, RAGE, w * 0.05, () => poly(c, starPts(cx, cy, w * 0.4, w * 0.27, 19, -Math.PI / 2), { fill: '#C2241A' }));
  poly(c, starPts(cx, cy, w * 0.33, w * 0.24, 15, -Math.PI / 2 + 0.1), { fill: '#FF6A34' });
  c.fillStyle = '#3A0806';
  c.beginPath();
  c.ellipse(cx, cy + w * 0.02, w * 0.19, w * 0.23, 0, 0, Math.PI * 2);
  c.fill();
  // crushed brow + slit eyes
  poly(c, [
    [cx - w * 0.17, cy - w * 0.1],
    [cx - w * 0.02, cy - w * 0.035],
    [cx + w * 0.02, cy - w * 0.035],
    [cx + w * 0.17, cy - w * 0.1],
    [cx + w * 0.15, cy - w * 0.06],
    [cx, cy - w * 0.005],
    [cx - w * 0.15, cy - w * 0.06],
  ], { fill: '#FF8A4A' });
  glow(c, '#FFFFFF', w * 0.03, () => {
    poly(c, [[cx - w * 0.14, cy - w * 0.045], [cx - w * 0.04, cy - w * 0.01], [cx - w * 0.12, cy - w * 0.005]], { fill: '#FFF2C8' });
    poly(c, [[cx + w * 0.14, cy - w * 0.045], [cx + w * 0.04, cy - w * 0.01], [cx + w * 0.12, cy - w * 0.005]], { fill: '#FFF2C8' });
  });
  // the roar, fangs top and bottom
  c.fillStyle = '#120202';
  c.beginPath();
  c.ellipse(cx, cy + w * 0.12, w * 0.085, w * 0.065, 0, 0, Math.PI * 2);
  c.fill();
  for (let i = -2; i <= 2; i++) {
    const x = cx + i * w * 0.03;
    poly(c, [[x - w * 0.012, cy + w * 0.07], [x + w * 0.012, cy + w * 0.07], [x, cy + w * 0.105]], { fill: '#FFE9D0' });
    poly(c, [[x - w * 0.012, cy + w * 0.17], [x + w * 0.012, cy + w * 0.17], [x, cy + w * 0.14]], { fill: '#FFE9D0' });
  }
  c.font = `700 ${Math.round(w * 0.075)}px ${FONTS.display}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = RAGE_HOT;
  c.fillText('BELLICUS', cx, w * 0.93);
}

/** SERENA — the serene mask of Compassion: a halo, closed eyes, a faint smile, long flowing hair. */
function drawSerena(c: CanvasRenderingContext2D, w: number): void {
  const cx = w / 2;
  const cy = w * 0.45;
  radial(c, cx, cy, w * 0.5, [
    [0, 'rgba(157,255,217,0.5)'],
    [0.6, 'rgba(157,255,217,0.18)'],
    [1, 'rgba(157,255,217,0)'],
  ]);
  glow(c, MERCY, w * 0.05, () => {
    c.strokeStyle = MERCY_HOT;
    c.lineWidth = w * 0.014;
    c.beginPath();
    c.arc(cx, cy - w * 0.02, w * 0.3, 0, Math.PI * 2);
    c.stroke();
  });
  // hair: long strands falling either side
  c.strokeStyle = 'rgba(190,255,232,0.85)';
  c.lineWidth = w * 0.012;
  for (let i = 0; i < 7; i++) {
    for (const s of [-1, 1]) {
      const x0 = cx + s * (w * 0.1 + i * w * 0.018);
      c.beginPath();
      c.moveTo(x0, cy - w * 0.2);
      c.bezierCurveTo(cx + s * (w * 0.26 + i * 0.012 * w), cy - w * 0.05, cx + s * (w * 0.16 + i * 0.02 * w), cy + w * 0.2, cx + s * (w * 0.24 + i * 0.022 * w), cy + w * 0.36);
      c.stroke();
    }
  }
  c.fillStyle = '#DDFBF0';
  c.beginPath();
  c.ellipse(cx, cy + w * 0.01, w * 0.14, w * 0.19, 0, 0, Math.PI * 2);
  c.fill();
  // closed eyes, calm brows, the faintest smile
  c.strokeStyle = '#2C6B5A';
  c.lineWidth = w * 0.011;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.arc(cx + s * w * 0.055, cy - w * 0.015, w * 0.035, 0.15 * Math.PI, 0.85 * Math.PI);
    c.stroke();
    c.beginPath();
    c.arc(cx + s * w * 0.055, cy - w * 0.035, w * 0.045, 1.2 * Math.PI, 1.8 * Math.PI);
    c.stroke();
  }
  c.beginPath();
  c.arc(cx, cy + w * 0.07, w * 0.04, 0.2 * Math.PI, 0.8 * Math.PI);
  c.stroke();
  c.font = `700 ${Math.round(w * 0.075)}px ${FONTS.display}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = MERCY_HOT;
  c.fillText('SERENA', cx, w * 0.93);
}

/**
 * The newborn universe's spiral galaxy: two logarithmic arms of green and blue star-dust around a white-hot
 * core, dust lanes from noise, flowing with `flow` (simTime-driven so it follows the ralenti).
 */
function makeGalaxy(fx: FxScope, size: number): { mesh: THREE.Mesh; amp: FU; flow: FU } {
  const amp = uniform(0);
  const flow = uniform(0);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q).max(0.015);
  const ang = atan(q.y, q.x);
  const arms = sin(ang.mul(2.0).sub(log(r).mul(4.2)).add(flow.mul(1.6))).mul(0.5).add(0.5).pow(3.0);
  const dust = mx_noise_float(vec3(q.mul(5.0), flow.mul(0.4))).mul(0.5).add(0.5);
  const grain = mx_noise_float(vec3(q.mul(26.0), 3.1)).mul(0.5).add(0.5);
  const sparkle = smoothstep(0.78, 0.95, grain).mul(1.6);
  const disk = smoothstep(1.0, 0.12, r);
  const core = exp(r.mul(-9.0));
  const lane = smoothstep(0.0, 0.08, abs(arms.sub(0.45)));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  mat.colorNode = mix(color(OMNI), color('#5C8BFF'), smoothstep(0.15, 0.85, r))
    .mul(arms.mul(dust).mul(2.2).add(0.25))
    .add(vec3(1, 1, 1).mul(core.mul(3.4).add(sparkle.mul(arms))))
    .mul(1.6);
  mat.opacityNode = arms.mul(dust).mul(disk).mul(lane.mul(0.4).add(0.6)).mul(0.95).add(core.mul(1.4)).add(disk.mul(0.08)).add(sparkle.mul(arms).mul(disk)).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(size, size)), mat));
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp, flow };
}

const celestialVote: CinematicDef = {
  id: 'celestial-vote',
  title: 'VOTO CELESTIALE // BIG BANG',
  subtitle: "Alien X — mozione approvata: l'universo riparte da zero",
  owner: 'alien-x',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const cam = fx.camera;

    // Slabs on the table, with the exact pose they must return to (time stop hangs them in the air)
    const frozen = ctx.tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const a of frozen) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const bezel = plate(fx, (cc, w) => drawBezel(cc, w), 0.62, 'alpha');
    const hourglass = plate(fx, (cc, w) => drawHourglass(cc, w), 0.62, 'add');
    bezel.mesh.position.copy(DIAL_AT);
    hourglass.mesh.position.copy(DIAL_AT).add(new THREE.Vector3(0, 0, 0.004));
    hourglass.mesh.renderOrder = 31;

    const bellicus = plate(fx, (cc, w) => drawBellicus(cc, w), 1.55, 'add');
    const serena = plate(fx, (cc, w) => drawSerena(cc, w), 1.55, 'add');
    bellicus.mesh.position.copy(BELLICUS_AT);
    serena.mesh.position.copy(SERENA_AT);

    const galaxy = makeGalaxy(fx, 5.2);
    galaxy.mesh.position.copy(core).add(new THREE.Vector3(0, -0.05, -0.15));
    galaxy.mesh.rotation.set(-Math.PI * 0.36, 0, 0.3);
    galaxy.mesh.scale.setScalar(0.01);

    // the masks always face the camera of the moment; the galaxy wheels
    fx.onUpdate((dt) => {
      bellicus.mesh.quaternion.copy(cam.quaternion);
      serena.mesh.quaternion.copy(cam.quaternion);
      galaxy.flow.value += dt;
      galaxy.mesh.rotation.z -= dt * 0.6;
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.6, key: 0.08, duration: 0.3 });
    c.caption(0.14, { speaker: 'Ben Tennyson', line: 'È ora di diventare eroi!', original: "IT'S HERO TIME!", cps: 44, hold: 0.42 });

    // S1 — HERO TIME: extreme close on the Omnitrix in the dark
    const dialT: [number, number, number] = [DIAL_AT.x, DIAL_AT.y, DIAL_AT.z];
    c.shot(0, orbit({ target: dialT, yaw: 10, pitch: 8, dist: 1.45, fov: 30 }), {
      to: orbit({ target: dialT, yaw: 4, pitch: 4, dist: 1.12, fov: 30 }),
      hold: T_SPACE,
      roll: 0.06,
      rollTo: 0.01,
    });
    tl.set([bezel.mesh, hourglass.mesh], { visible: true }, T_DIAL);
    tl.fromTo([bezel.mesh.scale, hourglass.mesh.scale], { x: 0.2, y: 0.2 }, { x: 1, y: 1, duration: 0.22, ease: 'back.out(2.6)', immediateRender: false }, T_DIAL);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.5, rate: 1.2 });
      fx.light(DIAL_AT, { color: OMNI, intensity: 5, distance: 3, duration: 0.85, attack: 0.1 });
    }, [], T_DIAL);
    // the dial turns through the playlist: click, click, click
    for (let i = 0; i < 3; i++) {
      const t = 0.32 + i * 0.16;
      tl.to(hourglass.mesh.rotation, { z: -(i + 1) * (Math.PI / 3), duration: 0.07, ease: 'back.out(3)' }, t);
      tl.to(bezel.mesh.rotation, { z: -(i + 1) * (Math.PI / 6), duration: 0.07, ease: 'back.out(3)' }, t);
      tl.call(() => {
        fx.sfx('ui_click', { volume: 0.55, rate: 0.82 + i * 0.08 });
        fx.burst({ count: 6, at: DIAL_AT, ring: { radius: 0.3, axis: 'z' }, velocity: { radial: [0.4, 0.9] }, life: 0.2, size: 0.012, color: OMNI, shape: 'spark', stretch: 0.03, intensity: 2.6 });
      }, [], t);
    }
    // the slam: the dial squashes and the green flash swallows everything
    tl.to([bezel.mesh.scale, hourglass.mesh.scale], { x: 1.12, y: 0.86, duration: 0.05, ease: 'power3.in' }, T_SLAM - 0.05);
    tl.to([bezel.mesh.scale, hourglass.mesh.scale], { x: 1.6, y: 1.6, duration: 0.12, ease: 'power2.out' }, T_SLAM);
    tl.to([bezel.mat, hourglass.mat], { opacity: 0, duration: 0.1, ease: 'power2.in' }, T_SLAM + 0.02);
    tl.set([bezel.mesh, hourglass.mesh], { visible: false }, T_SLAM + 0.14);
    tl.call(() => {
      fx.sfx('mythic_snap', { volume: 0.5, rate: 0.9 });
      fx.sfx('mythic_charge', { volume: 0.4, rate: 1.4, duration: 0.6 });
      fx.flash(OMNI, 0.75, 0.32);
      fx.light(DIAL_AT, { color: OMNI, intensity: 40, distance: 8, duration: 0.5 });
      fx.burst({ count: 90, at: DIAL_AT, spread: 0.05, velocity: { radial: [3, 7] }, life: [0.15, 0.3], size: [0.02, 0.04], color: [OMNI, OMNI_HOT, '#FFFFFF'], shape: 'spark', stretch: 0.05, drag: 2, intensity: 3.4 });
      fx.edgeGlow(OMNI, 0.6, 0.06);
      fx.shake(0.22);
    }, [], T_SLAM);

    // S2 — CELESTIALSAPIEN: the vault has become deep space, and he stands in it
    c.shot(T_SPACE, orbit({ target: [0, 2.6, -1.6], yaw: -10, pitch: -7, dist: 8.6, fov: 46 }), {
      to: orbit({ target: [0, 2.7, -1.6], yaw: -3, pitch: -5, dist: 7.6, fov: 45 }),
      hold: T_FREEZE - T_SPACE,
      roll: -0.04,
      rollTo: 0.01,
    });
    const app = c.apparition(T_SPACE, {
      look: 'duotone',
      colorA: NIGHT,
      colorB: OUTLINE,
      at: [0, 3.35, -3.8],
      height: 5.6,
      from: 'center',
      in: 0.5,
      hold: 1.62,
      out: 0.32,
      intensity: 1.1,
    });
    tl.call(() => {
      fx.edgeGlow(OMNI, 0, 0.4);
      fx.haze(SKY, 1.3, 0.8);
      fx.post('exposure', 0.78, 0.3);
      fx.sfx(character.vfx.sfxKey || 'vfx_cosmic', { volume: 0.85 });
      // the room is space now: a motionless field of stars, near and far
      fx.burst({
        count: 520,
        at: [0, 2.6, -2.2],
        spread: [10.5, 3.4, 5.2],
        velocity: { speed: [0, 0.03], cone: Math.PI },
        life: [2.0, 2.3],
        size: [0.022, 0.075],
        endScale: 1,
        color: [STARLIGHT, '#CFE0FF', '#FFFFFF', OMNI_HOT],
        shape: 'star',
        intensity: [1.2, 3.6],
        delay: [0, 0.25],
      });
      fx.light([0, 3.2, -3.0], { color: OUTLINE, intensity: 9, distance: 9, duration: 1.4, attack: 0.3 });
    }, [], T_SPACE);

    // the fighting-game cut-in: the three-pointed horns and the green eyes
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.22,
      from: 'right',
      y: 0.34,
      height: 0.24,
      window: 0.36,
      windowX: 0.62,
      label: 'ALIEN X',
      labelFont: 'syne',
      sublabel: 'celestialsapien · forma suprema',
      colorA: SKY,
      colorB: OMNI,
      in: 0.1,
      hold: 0.3,
      out: 0.1,
      seed: 7,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '54px',
          height: '22px',
          marginLeft: '-27px',
          marginTop: '-11px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.95) 0%, rgba(214,255,160,0.75) 30%, rgba(166,255,61,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.2, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0.5, scale: 1, duration: 0.2, ease: 'power1.inOut' }, T_CUTIN + 0.24);
    }
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.45, rate: 1.2 }), [], T_CUTIN + 0.1);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // TIME STOPS: colour drains, the table hangs mid-air, a tick — then nothing moves until they agree
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.6, rate: 0.6 });
      fx.sfx('mythic_timestop', { volume: 0.32, rate: 1.25 });
      fx.post('saturation', 0.4, 0.12);
      fx.post('grain', 0.12, 0.2);
      for (const a of frozen) {
        const lift = 0.1 + Math.random() * 0.14;
        fx.tween(a.g.position, { y: a.p0.y + lift, duration: 0.22, ease: 'power3.out' });
        fx.tween(a.g.rotation, { x: a.r0.x + (Math.random() - 0.5) * 0.26, z: a.r0.z + (Math.random() - 0.5) * 0.22, duration: 0.22, ease: 'power3.out' });
      }
    }, [], T_FREEZE);
    c.stamp(T_FREEZE + 0.04, { text: 'IL TEMPO È FERMO', font: 'mono', x: 0.5, y: 0.19, size: 0.034, color: OUTLINE, enter: 'wipe', hold: T_VOTE - T_FREEZE - 0.14, out: 0.12, letterSpacing: '0.4em' });
    tl.to(app.intensity, { value: 0.55, duration: 0.2 }, T_FREEZE);

    // S3 — BELLICUS roars (top bar)
    const bT: [number, number, number] = [BELLICUS_AT.x + 0.35, BELLICUS_AT.y, BELLICUS_AT.z];
    c.shot(T_FREEZE, orbit({ target: bT, yaw: -16, pitch: 3, dist: 3.5, fov: 40 }), {
      to: orbit({ target: bT, yaw: -10, pitch: 1, dist: 3.05, fov: 40 }),
      hold: T_SERENA - T_FREEZE,
      roll: -0.05,
      rollTo: -0.08,
    });
    tl.set(bellicus.mesh, { visible: true }, T_FREEZE + 0.02);
    tl.fromTo(bellicus.mesh.scale, { x: 0.5, y: 0.5 }, { x: 1, y: 1, duration: 0.18, ease: 'back.out(2.4)', immediateRender: false }, T_FREEZE + 0.02);
    tl.fromTo(bellicus.mat, { opacity: 0 }, { opacity: 1, duration: 0.1, immediateRender: false }, T_FREEZE + 0.02);
    // the roar shakes the mask
    tl.to(bellicus.mesh.position, { x: BELLICUS_AT.x + 0.05, duration: 0.04, ease: 'none', yoyo: true, repeat: 5 }, T_FREEZE + 0.22);
    c.caption(T_FREEZE + 0.06, { speaker: 'Bellicus', line: 'Distruggiamoli tutti!', bar: 'top', cps: 52, hold: 0.12, color: RAGE_HOT });
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.42, rate: 0.75 });
      fx.sfx('clash_standoff', { volume: 0.3, rate: 1.3 });
      fx.light(BELLICUS_AT, { color: RAGE, intensity: 12, distance: 5, duration: 0.6 });
      fx.burst({ count: 50, at: BELLICUS_AT, spread: 0.5, velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.4, 1.2] }, life: [0.4, 0.7], size: [0.02, 0.05], color: [RAGE, RAGE_HOT, '#FFE0A0'], shape: 'ember', gravity: -0.6, intensity: 2.6 });
      fx.shake(0.12);
    }, [], T_FREEZE + 0.2);

    // S4 — SERENA answers (bottom bar), then the two-shot and the vote
    const sT: [number, number, number] = [SERENA_AT.x - 0.35, SERENA_AT.y, SERENA_AT.z];
    c.shot(T_SERENA, orbit({ target: sT, yaw: 16, pitch: 3, dist: 3.5, fov: 40 }), {
      to: orbit({ target: sT, yaw: 11, pitch: 2, dist: 3.15, fov: 40 }),
      hold: T_VOTE - T_SERENA,
      roll: 0.05,
      rollTo: 0.07,
    });
    tl.set(serena.mesh, { visible: true }, T_SERENA + 0.02);
    tl.fromTo(serena.mesh.scale, { x: 0.6, y: 0.6 }, { x: 1, y: 1, duration: 0.3, ease: 'sine.out', immediateRender: false }, T_SERENA + 0.02);
    tl.fromTo(serena.mat, { opacity: 0 }, { opacity: 1, duration: 0.2, immediateRender: false }, T_SERENA + 0.02);
    c.caption(T_SERENA + 0.04, { speaker: 'Serena', line: 'No. Li proteggeremo.', cps: 48, hold: 0.36, color: MERCY_HOT });
    tl.call(() => {
      fx.sfx('rarity_rare', { volume: 0.4, rate: 0.85 });
      fx.light(SERENA_AT, { color: MERCY, intensity: 10, distance: 5, duration: 0.7, attack: 0.15 });
      fx.burst({ count: 36, at: SERENA_AT, ring: { radius: [0.6, 0.8], axis: 'z' }, velocity: { swirl: [0.4, 0.8] }, life: [0.5, 0.8], size: [0.015, 0.035], color: [MERCY, MERCY_HOT], shape: 'star', intensity: 2.4 });
    }, [], T_SERENA + 0.06);

    // the vote: wide two-shot, three «SÌ» — Bellicus, Serena… and Ben breaks the tie
    c.shot(T_VOTE, orbit({ target: [0, 2.45, -1.6], yaw: 0, pitch: 2, dist: 5.6, fov: 46 }), {
      to: orbit({ target: [0, 2.45, -1.6], yaw: 0, pitch: 1, dist: 5.0, fov: 46 }),
      hold: T_COLLAPSE - T_VOTE,
    });
    const votes: { x: number; y: number; col: string; who?: string }[] = [
      { x: 0.3, y: 0.3, col: RAGE_HOT },
      { x: 0.7, y: 0.3, col: MERCY_HOT },
      { x: 0.5, y: 0.5, col: OMNI, who: 'BEN' },
    ];
    votes.forEach((v, i) => {
      const t = T_VOTE + 0.04 + i * 0.1;
      c.stamp(t, { text: 'SÌ', font: 'display', x: v.x, y: v.y, size: 0.13, color: v.col, enter: 'pop', hold: T_UNANIMOUS + 0.06 - t, out: 0.1 });
      if (v.who) c.stamp(t + 0.02, { text: v.who, font: 'mono', x: v.x, y: v.y + 0.11, size: 0.03, color: v.col, enter: 'fade', hold: T_UNANIMOUS + 0.04 - t, out: 0.1, letterSpacing: '0.4em' });
      tl.call(() => fx.sfx('stat_tick', { volume: 0.55, rate: 1 + i * 0.12 }), [], t);
    });
    c.stamp(T_UNANIMOUS, { text: 'UNANIMITÀ', font: 'syne', x: 0.5, y: 0.42, size: 0.14, color: OMNI_HOT, enter: 'slam', hold: 0.14, out: 0.1 });
    tl.call(() => {
      fx.sfx('round_win', { volume: 0.5, rate: 1.1 });
      fx.flash(OMNI, 0.16, 0.12);
    }, [], T_UNANIMOUS);

    // S5 — BIG BANG: everything is inhaled into one point… then the universe starts again
    c.shot(T_COLLAPSE, orbit({ target: [0, 1.75, -0.8], yaw: 4, pitch: -8, dist: 7.4, fov: 48 }), {
      to: orbit({ target: [0, 1.75, -0.8], yaw: -2, pitch: -6, dist: 6.2, fov: 47 }),
      hold: T_GALAXY - T_COLLAPSE,
      ease: 'power1.out',
    });
    tl.to(bellicus.mesh.position, { x: core.x, y: core.y, z: core.z, duration: T_BANG - T_COLLAPSE - 0.06, ease: 'power3.in' }, T_COLLAPSE);
    tl.to(serena.mesh.position, { x: core.x, y: core.y, z: core.z, duration: T_BANG - T_COLLAPSE - 0.06, ease: 'power3.in' }, T_COLLAPSE);
    tl.to([bellicus.mesh.scale, serena.mesh.scale], { x: 0.02, y: 0.02, duration: T_BANG - T_COLLAPSE - 0.06, ease: 'power3.in' }, T_COLLAPSE);
    tl.set([bellicus.mesh, serena.mesh], { visible: false }, T_BANG - 0.04);
    tl.to(app.reveal, { value: 0, duration: 0.2, ease: 'power2.in' }, T_COLLAPSE);
    tl.to(app.mesh.scale, { x: 0.3, y: 0.3, duration: 0.2, ease: 'power3.in' }, T_COLLAPSE);
    // the inhale drags the frozen slabs back down into their wells (the Big Bang's wave then throws them up)
    for (const a of frozen) {
      tl.to(a.g.position, { x: a.p0.x, y: a.p0.y, z: a.p0.z, duration: T_BANG - T_COLLAPSE - 0.04, ease: 'power3.in' }, T_COLLAPSE);
      tl.to(a.g.rotation, { x: a.r0.x, y: a.r0.y, z: a.r0.z, duration: T_BANG - T_COLLAPSE - 0.04, ease: 'power2.inOut' }, T_COLLAPSE);
    }
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 1.35 });
      fx.post('exposure', 0.45, 0.2);
      fx.burst({ count: 160, at: core, ring: { radius: [2.2, 4.4], axis: 'z' }, velocity: { radial: [-12, -8] }, life: [0.2, 0.26], size: [0.02, 0.04], color: [STARLIGHT, OUTLINE], shape: 'spark', stretch: 0.06, intensity: 3 });
    }, [], T_COLLAPSE);
    // the single point of light, a beat of silence
    tl.call(() => {
      fx.burst({ count: 1, at: core, life: 0.12, size: 0.22, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 6, spin: 3 });
    }, [], T_BANG - 0.1);

    c.ramp(T_BANG + 0.02, 0.3, { in: 0.04, hold: 0.22, out: 0.22 });
    c.flare(T_BANG, core, { color: OMNI_HOT, width: 10, in: 0.03, out: 0.55, peak: 1 });
    c.focusLines(T_BANG + 0.02, { color: STARLIGHT, inner: 0.34, density: 1, opacity: 0.45, in: 0.04, hold: 0.24, out: 0.16 });
    c.tableQuake(T_BANG + 0.02, { height: 0.24, tilt: 0.16, duration: 0.6, stagger: 0.02 });
    tl.set(galaxy.mesh, { visible: true }, T_BANG);
    tl.to(galaxy.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.7, ease: 'expo.out' }, T_BANG);
    tl.to(galaxy.amp, { value: 1, duration: 0.2, ease: 'power2.out' }, T_BANG);
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.6, rate: 0.85 });
      fx.sfx('vfx_cosmic', { volume: 0.5, rate: 1.25, delay: 0.05 });
      fx.post('saturation', 1.25, 0.25);
      fx.post('grain', 0, 0.3);
      fx.post('exposure', 0.92, 0.3);
      fx.flash('#FFFFFF', 0.32, 0.26);
      fx.haze(OMNI, 0.6, 0.8);
      fx.sphere(core, { mode: 'energy', radius: 1.2, color: OMNI, intensity: 5, duration: 0.45, grow: 0.08 });
      fx.sphere(core, { mode: 'shell', radius: 3.4, color: STARLIGHT, intensity: 2, duration: 0.55 });
      fx.shockwave(core, { color: OMNI_HOT, radius: 6.5, duration: 0.7, facing: 'camera', intensity: 3, thickness: 0.04 });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: OMNI, radius: 7, duration: 0.8, facing: 'y', intensity: 2.2, thickness: 0.03 });
      fx.shock(core, { strength: 0.05, duration: 0.6, radius: 1.3 });
      fx.light(core, { color: OMNI_HOT, intensity: 46, distance: 14, duration: 0.8 });
      fx.shake(0.5);
      fx.fov(8);
      fx.hitStop(0.05, 0.06);
      // a thousand stars hurled out of the point
      fx.burst({ count: 700, at: core, spread: 0.06, velocity: { radial: [2.5, 11] }, life: [0.7, 1.3], size: [0.015, 0.05], endScale: 0.6, color: [STARLIGHT, '#FFFFFF', OMNI_HOT, '#9DB8FF', OMNI], shape: 'star', drag: 1.6, intensity: [2, 4.5] });
      fx.burst({ count: 120, at: core, spread: 0.05, velocity: { radial: [6, 14] }, life: [0.25, 0.45], size: [0.02, 0.04], color: ['#FFFFFF', OMNI_HOT], shape: 'spark', stretch: 0.08, drag: 2.2, intensity: 4 });
    }, [], T_BANG);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — from above, the galaxy's core condenses into the slab
    c.shot(T_GALAXY, orbit({ target: [core.x, core.y - 0.1, core.z], yaw: 12, pitch: 46, dist: 5.4, fov: 46 }), {
      to: orbit({ target: [core.x, core.y, core.z], yaw: 4, pitch: 34, dist: 4.6, fov: 45 }),
      hold: T_HERO_CUT - T_GALAXY,
      roll: 0.05,
      rollTo: 0,
    });
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { scale: 0.12, rot: [0, Math.PI * 2, 0], duration: 0.5, ease: 'expo.out', rotEase: 'power3.out' });
    c.lightsUp(T_FORM, { ambience: 0.3, exposure: 1, key: 1.1, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 0.8 });
      fx.sfx('rarity_rare', { volume: 0.35, rate: 1.4 });
      fx.burst({ count: 120, at: core, ring: { radius: [1.4, 2.4], axis: 'z' }, velocity: { radial: [-6, -4], swirl: [1, 2] }, life: [0.3, 0.4], size: [0.015, 0.035], color: [OMNI_HOT, STARLIGHT], shape: 'star', intensity: 3 });
      fx.light(core, { color: OMNI, intensity: 20, duration: 0.5 });
      fx.pedestalGlow(OMNI, 3, 0.3);
      fx.key({ color: '#E9F6FF', angle: 0.26, duration: 0.4 });
    }, [], T_FORM);
    tl.to(galaxy.amp, { value: 0, duration: 0.42, ease: 'power2.in' }, T_HERO_CUT);
    tl.to(galaxy.mesh.scale, { x: 1.5, y: 1.5, z: 1.5, duration: 0.45, ease: 'power1.out' }, T_HERO_CUT);
    tl.set(galaxy.mesh, { visible: false }, T_HERO_CUT + 0.46);

    // the low hero angle rising to the mythic pose
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 3.9, pitch: -9, yaw: 8, fov: 46 }), {
      to: SHOT.hero({ dist: 3.4, pitch: -6, yaw: 3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.12,
      roll: 0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.16, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.heroFrame(T_HERO, { color: '#C8FF7A', flareColor: '#EAFFD0' });
    c.caption(T_HERO + 0.12, { speaker: 'Alien X', line: 'Mozione approvata.', original: 'MOTION CARRIED.', cps: 40, hold: 0.5 });

    // the green eyes glint on the slab, three-pointed stars
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, eyeP);
        fx.burst({ count: 1, at: eyeP, life: 0.3, size: 0.16, endScale: 0.2, color: OMNI_HOT, shape: 'star', intensity: 5, spin: 2 });
        fx.burst({ count: 1, at: eyeP, life: 0.24, size: 0.06, endScale: 2.2, color: OMNI, shape: 'ring', intensity: 2.2 });
      }
      fx.light(eyeP, { color: OMNI, intensity: 5, duration: 0.3, distance: 2.5 });
      fx.sfx('mythic_star', { volume: 0.3, rate: 1.3 });
      ctx.slab.pulse(3.2, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default celestialVote;
