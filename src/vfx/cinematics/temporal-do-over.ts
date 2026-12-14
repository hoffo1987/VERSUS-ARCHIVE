import * as THREE from 'three/webgpu';
import { abs, color, dot, float, mix, mx_noise_float, normalView, positionViewDirection, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, glow, solidMat } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  RIAVVOLGIMENTO // TRE MINUTI — Whis (Dragon Ball Super)     ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.86  «IL BUDINO»  Close-up in the dark: an Earth pudding with its caramel top sits on a saucer at the
 *                edge of the pedestal and wobbles. «Ohoho… questi budini terrestri sono squisiti.»
 *  S2 0.86–1.56  «LO SCETTRO»  From below: the angel's staff drops into the vault and plants itself beside the
 *                pedestal, its orb floating above the tip, the halo ring round the neck. Whis in the haze, polite
 *                smile (navy / ice duotone). CUT-IN on the eyes: 天使 — whis · angelo.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.56–2.24  «CATASTROFE»  High wide: a blazing ki sphere tears in from P1's side and hits the centre of the
 *                table — the explosion swallows the vault, every slab is thrown into the air, the pudding is
 *                splattered. And time… slows… almost… to a stop.
 *  S4 2.24–2.60  «TOC»  Close on the orb: the staff taps once. A clock dial blooms round the sphere, its hands
 *                start to run BACKWARDS. «Riavvolgimento temporale. Tre minuti bastano.»
 *  S5 2.60–3.50  «◀◀ −3:00»  The same high wide, playing backwards (VHS rewind: scanlines, tracking bar, a counter
 *                running 00:00 → −3:00): the explosion collapses into the point, the slabs float back down
 *                into their slots, the pudding re-forms, the ki sphere flies backwards out of the frame.
 *  S6 3.50–4.06  «UN DITO»  Front, eye level: the same sphere comes again — and stops dead on ONE FINGER (pale
 *                blue, maroon cuff). Silver ripples, the sphere crumples into sparks. 身勝手の極意.
 *
 *  III · HERO FRAME
 *  S7 4.06–5.90  The interstellar beam: a column of white-blue light drops on the pedestal and the slab rides
 *                down inside it; low hero angle rising to the mythic pose. HERO FRAME + title at 4.42. The
 *                pudding is back, intact, at the slab's foot: «Ohoho… e adesso, il dessert.» settle 5.68 → 5.90.
 *
 *  Source nods: the angel's staff with its floating orb (and its tap) · the polite smile and the «Ohoho» · the
 *  Temporal Do-Over, three minutes back, to undo a destroyed world · the love of Earth food (pudding, dessert) ·
 *  Ultra Instinct mastered, stopping a blow with one finger · the column of light angels travel in.
 */

const ICE = '#DDEBFF';
const BLUE = '#8FB8E8';
const NAVY = '#0E1830';
const MAROON = '#7A1F3D';
const CUSTARD = '#F2D27A';
const CARAMEL = '#6E3410';
const KI = '#FFB347';
const KI_HOT = '#FFF1C8';
const SKIN = '#BCD6F2';
const SILVER = '#E8F0FF';

/** Timeline beats (s). */
const T_PUD = 0.04;
const T_STAFF = 0.86;
const T_PLANT = 1.06;
const T_CUTIN = 1.14;
const T_BLAST = 1.56;
const T_IMPACT = 1.8;
const T_SLOW = 2.02;
const T_TAP = 2.24;
const T_REWIND = 2.6;
const T_FINGER = 3.5;
const T_STOP = 3.66;
const T_FORM = 4.02;
const T_HERO_CUT = 4.06;
const T_HERO = 4.42;
const T_DESSERT = 4.62;
const T_SETTLE = 5.68;

/** Portrait calibration (public/assets/portraits/whis.webp, 640 × 768): eyes ≈ (267,349) and (332,347). */
const IMG_EYE_L: readonly [number, number] = [267 / 640, 349 / 768];
const IMG_EYE_R: readonly [number, number] = [332 / 640, 347 / 768];
const FACE_FOCUS: readonly [number, number] = [0.47, 0.47];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.075, -0.033];
const EYE_R: readonly [number, number] = [0.017, -0.03];

const PUD_AT = new THREE.Vector3(0.7, 0.305, -0.22);
const STAFF_AT = new THREE.Vector3(-0.98, 0.3, -0.78);
const STAFF_H = 2.62;
const ORB_AT = new THREE.Vector3(STAFF_AT.x, STAFF_AT.y + STAFF_H + 0.2, STAFF_AT.z);
const BOOM_AT = new THREE.Vector3(0, 0.7, -0.5);
const KI_FROM = new THREE.Vector3(-7.4, 3.4, 1.6);
const KI2_FROM = new THREE.Vector3(-5.6, 1.62, -0.4);
const KI2_STOP = new THREE.Vector3(-0.36, 1.58, -0.5);

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicNodeMaterial {
  return fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }));
}

/** A ball of energy: white-hot core, coloured body, boiling surface (fresnel + noise). */
function makeEnergyBall(fx: FxScope, radius: number, body: string, hot: string): { mesh: THREE.Mesh; amp: FU } {
  const amp = uniform(0);
  const t = fx.vfx.simTime;
  const f = abs(dot(normalView, positionViewDirection));
  const boil = mx_noise_float(vec3(uv().x.mul(18.0), uv().y.mul(9.0).sub(t.mul(3.0)), t.mul(0.8))).mul(0.5).add(0.5);
  const core = f.pow(3.0);
  const mat = additiveMat(fx);
  mat.colorNode = mix(color(body), color(hot), core.add(boil.mul(0.25)).min(1.0)).mul(float(1.6).add(core.mul(1.6)));
  mat.opacityNode = core.mul(0.7).add(boil.mul(0.35)).add(0.15).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.SphereGeometry(radius, 32, 20)), mat));
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp };
}

/** The Earth pudding: custard cone, caramel cap and drip, white saucer. Lit, so it reads as food. */
function makePudding(fx: FxScope): { group: THREE.Group; body: THREE.Group; mats: THREE.MeshStandardNodeMaterial[] } {
  const group = fx.add(new THREE.Group());
  group.position.copy(PUD_AT);
  group.visible = false;
  const custard = solidMat({ fx }, CUSTARD, { metal: 0, rough: 0.32, emissive: '#3A2808', emissiveIntensity: 0.6 });
  const caramel = solidMat({ fx }, CARAMEL, { metal: 0, rough: 0.12, emissive: '#2A1004', emissiveIntensity: 0.5 });
  const plate = solidMat({ fx }, '#F4F1EA', { metal: 0, rough: 0.25 });
  const saucer = new THREE.Mesh(fx.track(new THREE.CylinderGeometry(0.22, 0.16, 0.022, 32)), plate);
  saucer.position.y = 0.011;
  const body = new THREE.Group();
  body.position.y = 0.022;
  const cone = new THREE.Mesh(fx.track(new THREE.CylinderGeometry(0.095, 0.13, 0.14, 32)), custard);
  cone.position.y = 0.07;
  const cap = new THREE.Mesh(fx.track(new THREE.CylinderGeometry(0.097, 0.1, 0.028, 32)), caramel);
  cap.position.y = 0.152;
  const drip = new THREE.Mesh(fx.track(new THREE.SphereGeometry(0.03, 12, 8)), caramel);
  drip.scale.set(0.7, 1.6, 0.5);
  drip.position.set(0.02, 0.12, 0.1);
  body.add(cone, cap, drip);
  group.add(saucer, body);
  return { group, body, mats: [custard, caramel, plate] };
}

/** The angel's staff: a slender silver rod, a ring round its neck and a dark glass orb floating over the tip. */
function makeStaff(fx: FxScope): { group: THREE.Group; orb: THREE.Mesh; mats: THREE.MeshStandardNodeMaterial[] } {
  const group = fx.add(new THREE.Group());
  group.position.copy(STAFF_AT);
  group.visible = false;
  const silver = solidMat({ fx }, '#C9D3E2', { metal: 0.85, rough: 0.25 });
  const glass = solidMat({ fx }, '#16243F', { metal: 0.3, rough: 0.06, emissive: '#3A64B0', emissiveIntensity: 0.9 });
  const rod = new THREE.Mesh(fx.track(new THREE.CylinderGeometry(0.02, 0.026, STAFF_H, 12)), silver);
  rod.position.y = STAFF_H / 2;
  const foot = new THREE.Mesh(fx.track(new THREE.SphereGeometry(0.035, 12, 8)), silver);
  foot.position.y = 0.02;
  const collar = new THREE.Mesh(fx.track(new THREE.TorusGeometry(0.06, 0.012, 8, 28)), silver);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = STAFF_H - 0.02;
  const orb = new THREE.Mesh(fx.track(new THREE.SphereGeometry(0.15, 28, 18)), glass);
  orb.position.y = STAFF_H + 0.2;
  group.add(rod, foot, collar, orb);
  return { group, orb, mats: [silver, glass] };
}

/** The clock face that blooms round the orb: 60 fine ticks, 12 bold ones, a thin double ring. */
function drawDial(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  const R = w * 0.46;
  glow(c, BLUE, w * 0.02, () => {
    c.strokeStyle = ICE;
    c.lineWidth = w * 0.006;
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = w * 0.003;
    c.beginPath();
    c.arc(cx, cy, R * 0.9, 0, Math.PI * 2);
    c.stroke();
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const big = i % 5 === 0;
      const r0 = big ? R * 0.74 : R * 0.82;
      c.lineWidth = big ? w * 0.012 : w * 0.004;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      c.lineTo(cx + Math.cos(a) * R * 0.88, cy + Math.sin(a) * R * 0.88);
      c.stroke();
    }
  });
}

/** One finger: index raised out of a pale blue fist, the maroon sleeve with its white cuff (fingertip at left). */
function drawFinger(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cy = h * 0.5;
  // sleeve
  c.fillStyle = MAROON;
  c.fillRect(w * 0.78, cy - h * 0.3, w * 0.22, h * 0.6);
  c.fillStyle = '#F4F1EA';
  c.fillRect(w * 0.74, cy - h * 0.32, w * 0.06, h * 0.64);
  glow(c, 'rgba(140,190,255,0.9)', w * 0.02, () => {
    c.fillStyle = SKIN;
    // fist
    c.beginPath();
    c.ellipse(w * 0.62, cy + h * 0.04, w * 0.13, h * 0.26, 0, 0, Math.PI * 2);
    c.fill();
    // index finger, pointing left, rounded tip
    c.beginPath();
    c.moveTo(w * 0.56, cy - h * 0.18);
    c.lineTo(w * 0.08, cy - h * 0.12);
    c.arc(w * 0.08, cy - h * 0.03, h * 0.09, -Math.PI / 2, Math.PI / 2, true);
    c.lineTo(w * 0.56, cy + h * 0.04);
    c.closePath();
    c.fill();
  });
  c.strokeStyle = 'rgba(40,60,100,0.65)';
  c.lineWidth = w * 0.006;
  for (const x of [0.36, 0.22]) {
    c.beginPath();
    c.moveTo(w * x, cy - h * 0.1);
    c.quadraticCurveTo(w * (x - 0.01), cy - h * 0.03, w * x, cy + h * 0.04);
    c.stroke();
  }
  // curled fingers on the fist
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.arc(w * 0.55, cy + h * (0.1 + i * 0.07), h * 0.04, Math.PI * 0.5, Math.PI * 1.5);
    c.stroke();
  }
}

const temporalDoOver: CinematicDef = {
  id: 'temporal-do-over',
  title: 'RIAVVOLGIMENTO // TRE MINUTI',
  subtitle: 'Whis — ohoho… e adesso, il dessert.',
  owner: 'whis',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const pud = makePudding(fx);
    const staff = makeStaff(fx);
    const ki = makeEnergyBall(fx, 0.3, KI, KI_HOT);
    const boom = makeEnergyBall(fx, 1.0, '#FF4A12', '#FFE6B0');
    boom.mesh.position.copy(BOOM_AT);

    // the clock dial and its two hands, turned to the camera every frame
    const dial = fx.add(new THREE.Group());
    dial.position.copy(ORB_AT);
    dial.visible = false;
    const dialTex = canvasTex({ fx }, (cc, w, h) => drawDial(cc, w, h), 512, 1);
    const dialMat = spriteMat({ fx }, dialTex, { blend: 'add', color: '#B8CCE8', opacity: 0 });
    const dialMesh = new THREE.Mesh(fx.track(new THREE.PlaneGeometry(1.2, 1.2)), dialMat);
    dialMesh.renderOrder = 22;
    const handMat = spriteMat({ fx }, null, { blend: 'add', color: ICE, opacity: 0 });
    const longGeo = fx.track(new THREE.PlaneGeometry(0.018, 0.46));
    longGeo.translate(0, 0.21, 0);
    const shortGeo = fx.track(new THREE.PlaneGeometry(0.028, 0.3));
    shortGeo.translate(0, 0.13, 0);
    const minute = new THREE.Mesh(longGeo, handMat);
    const hour = new THREE.Mesh(shortGeo, handMat);
    minute.renderOrder = hour.renderOrder = 23;
    hour.rotation.z = -1.2;
    dial.add(dialMesh, minute, hour);

    const fingerTex = canvasTex({ fx }, (cc, w, h) => drawFinger(cc, w, h), 512, 0.42);
    const fingerMat = spriteMat({ fx }, fingerTex, { blend: 'alpha', opacity: 0 });
    const finger = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(1.3, 0.55)), fingerMat));
    // fingertip (left edge, 8 % in) right where the sphere stops
    finger.position.set(KI2_STOP.x + 0.3 + 0.65 - 0.08 * 1.3, KI2_STOP.y + 0.02, KI2_STOP.z + 0.02);
    finger.renderOrder = 24;
    finger.visible = false;

    // the table slabs: thrown into the air by the blast, floated back by the rewind (restored exactly at the end)
    const saved = ctx.tableSlabs.map((s, i) => {
      const g = s.group;
      const rnd = (k: number) => Math.sin((i + 1) * 12.9898 * k) * 0.5 + 0.5;
      return {
        g,
        p: g.position.clone(),
        r: g.rotation.clone(),
        lift: 0.7 + rnd(1) * 1.3,
        push: 1.06 + rnd(2) * 0.08,
        rx: (rnd(3) - 0.5) * 1.6,
        rz: (rnd(4) - 0.5) * 1.6,
        ry: (rnd(5) - 0.5) * 1.2,
        delay: g.position.distanceTo(disc) * 0.02,
      };
    });
    fx.onDispose(() => {
      for (const s of saved) {
        s.g.position.copy(s.p);
        s.g.rotation.copy(s.r);
      }
    });

    // VHS rewind overlay: scanlines, a tracking bar and the on-screen counter
    const root = overlayRoot(fx);
    const vhs = el('div', { position: 'absolute', inset: '0', opacity: '0', mixBlendMode: 'screen', background: 'repeating-linear-gradient(0deg, rgba(190,215,255,0.08) 0px, rgba(190,215,255,0.08) 2px, rgba(0,0,0,0) 2px, rgba(0,0,0,0) 5px)' }, root);
    const tracking = el('div', { position: 'absolute', left: '0', right: '0', top: '0', height: '7vh', background: 'linear-gradient(180deg, rgba(220,235,255,0) 0%, rgba(220,235,255,0.22) 45%, rgba(255,255,255,0.4) 50%, rgba(220,235,255,0.22) 55%, rgba(220,235,255,0) 100%)' }, vhs);

    fx.onUpdate(() => {
      dial.quaternion.copy(fx.camera.quaternion);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.62, key: 0.1, duration: 0.3 });
    c.caption(0.1, { speaker: 'Whis', line: 'Ohoho… questi budini terrestri sono squisiti.', original: 'おほほ… 地球のプリンは絶品ですねぇ', cps: 40, hold: 0.24 });

    // S1 — the pudding, wobbling on its saucer in the dark
    const pT: [number, number, number] = [PUD_AT.x, PUD_AT.y + 0.1, PUD_AT.z];
    c.shot(0, orbit({ target: pT, yaw: 18, pitch: 16, dist: 0.95, fov: 34 }), {
      to: orbit({ target: pT, yaw: 8, pitch: 12, dist: 0.78, fov: 34 }),
      hold: T_STAFF,
      roll: 0.04,
      rollTo: 0,
    });
    tl.set(pud.group, { visible: true }, T_PUD);
    tl.fromTo(pud.mats, { opacity: 0 }, { opacity: 1, duration: 0.18, immediateRender: false }, T_PUD);
    tl.call(() => {
      fx.light([PUD_AT.x + 0.4, PUD_AT.y + 0.7, PUD_AT.z + 0.6], { color: '#FFE8C0', intensity: 4, distance: 3, duration: 1.0, attack: 0.2 });
      fx.sfx('rarity_rare', { volume: 0.22, rate: 1.3 });
    }, [], T_PUD);
    for (const t of [0.3, 0.58]) {
      tl.to(pud.body.scale, { x: 1.12, y: 0.86, z: 1.12, duration: 0.05, ease: 'power2.out' }, t);
      tl.to(pud.body.scale, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'elastic.out(1.4, 0.3)' }, t + 0.05);
      tl.call(() => fx.sfx('ui_hover', { volume: 0.4, rate: 0.7 }), [], t);
    }

    // S2 — the staff drops in and plants itself; Whis smiles in the haze
    c.shot(T_STAFF, orbit({ target: [ORB_AT.x + 0.5, 2.3, ORB_AT.z], yaw: 22, pitch: -20, dist: 4.6, fov: 52 }), {
      to: orbit({ target: [ORB_AT.x + 0.5, 2.45, ORB_AT.z], yaw: 14, pitch: -17, dist: 4.1, fov: 50 }),
      hold: T_BLAST - T_STAFF,
      roll: -0.05,
      rollTo: 0,
      ease: 'power1.inOut',
    });
    const app = c.apparition(T_STAFF + 0.04, {
      look: 'duotone',
      colorA: NAVY,
      colorB: ICE,
      at: [0.3, 3.1, -3.7],
      height: 5.2,
      from: 'up',
      in: 0.4,
      hold: 0.5,
      out: 0.14,
      intensity: 0.85,
    });
    tl.set(staff.group, { visible: true }, T_STAFF);
    tl.fromTo(staff.group.position, { y: STAFF_AT.y + 3.2 }, { y: STAFF_AT.y, duration: T_PLANT - T_STAFF, ease: 'power3.in', immediateRender: false }, T_STAFF);
    tl.fromTo(staff.orb.position, { y: STAFF_H + 0.05 }, { y: STAFF_H + 0.2, duration: 0.3, ease: 'back.out(3)', immediateRender: false }, T_PLANT);
    tl.call(() => {
      fx.sfx('mythic_portal', { volume: 0.35, rate: 0.9 });
      fx.haze('#1A2A50', 1.0, 0.6);
      fx.light([0.3, 3.2, -2.6], { color: ICE, intensity: 7, distance: 9, duration: 0.8, attack: 0.3 });
    }, [], T_STAFF);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.6, rate: 0.6 });
      fx.sfx('rarity_epic', { volume: 0.35, rate: 1.1 });
      fx.shockwave([STAFF_AT.x, 0.32, STAFF_AT.z], { color: BLUE, radius: 1.4, duration: 0.5, facing: 'y', intensity: 2.2, thickness: 0.06 });
      fx.burst({ count: 30, at: [ORB_AT.x, ORB_AT.y, ORB_AT.z], spread: 0.1, velocity: { radial: [0.4, 1.0] }, life: [0.5, 0.8], size: [0.02, 0.04], color: [ICE, BLUE], shape: 'star', intensity: 2.2 });
      fx.light([ORB_AT.x, ORB_AT.y, ORB_AT.z + 0.3], { color: BLUE, intensity: 6, distance: 3, duration: 0.6 });
    }, [], T_PLANT);
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.7,
      height: 0.21,
      window: 0.4,
      windowX: 0.4,
      label: '天使',
      labelFont: 'cjk',
      sublabel: 'whis · angelo',
      colorA: NAVY,
      colorB: BLUE,
      in: 0.1,
      hold: 0.24,
      out: 0.07,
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
          width: '30px',
          height: '30px',
          marginLeft: '-15px',
          marginTop: '-15px',
          borderRadius: '50%',
          background: 'radial-gradient(circle at center, rgba(255,255,255,0.95) 0%, rgba(180,210,255,0.5) 30%, rgba(140,180,255,0) 70%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 0.85, scale: 1, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0, duration: 0.14 }, T_CUTIN + 0.28);
    }

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — CATASTROPHE: a ki sphere hits the table, the vault explodes, everything is thrown up… and slows down
    const wideA = SHOT.establishing({ yaw: 16, pitch: 30, dist: 11.2, fov: 46, target: [0, 0.8, -0.6] });
    const wideB = SHOT.establishing({ yaw: 8, pitch: 27, dist: 10.0, fov: 46, target: [0, 0.9, -0.6] });
    c.shot(T_BLAST, wideA, { to: wideB, hold: T_TAP - T_BLAST, roll: 0.03, rollTo: -0.02 });
    tl.to(app.reveal, { value: 0, duration: 0.08 }, T_BLAST - 0.06);
    tl.set(ki.mesh, { visible: true }, T_BLAST);
    tl.set(ki.amp, { value: 1 }, T_BLAST);
    tl.fromTo(ki.mesh.position, { x: KI_FROM.x, y: KI_FROM.y, z: KI_FROM.z }, { x: BOOM_AT.x, y: BOOM_AT.y, z: BOOM_AT.z, duration: T_IMPACT - T_BLAST, ease: 'power1.in', immediateRender: false }, T_BLAST);
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.5, rate: 0.7 });
      fx.light(KI_FROM, { color: KI, intensity: 10, distance: 6, duration: 0.3 });
    }, [], T_BLAST);
    tl.set(ki.mesh, { visible: false }, T_IMPACT);
    tl.set(boom.mesh, { visible: true }, T_IMPACT);
    tl.fromTo(boom.amp, { value: 1 }, { value: 0.55, duration: 0.4, immediateRender: false }, T_IMPACT);
    tl.fromTo(boom.mesh.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 2.5, y: 2.5, z: 2.5, duration: 0.34, ease: 'power3.out', immediateRender: false }, T_IMPACT);
    for (const s of saved) {
      tl.to(s.g.position, { x: s.p.x * s.push, y: s.p.y + s.lift, z: s.p.z * s.push, duration: 0.46, ease: 'power3.out' }, T_IMPACT + s.delay);
      tl.to(s.g.rotation, { x: s.r.x + s.rx, y: s.r.y + s.ry, z: s.r.z + s.rz, duration: 0.46, ease: 'power2.out' }, T_IMPACT + s.delay);
    }
    tl.to(pud.body.scale, { x: 1.7, y: 0.12, z: 1.7, duration: 0.08, ease: 'power3.out' }, T_IMPACT + 0.02);
    c.stamp(T_IMPACT + 0.06, { text: 'FINE DEL MONDO', font: 'mono', x: 0.5, y: 0.2, size: 0.03, color: KI_HOT, enter: 'wipe', hold: 0.36, out: 0.1, letterSpacing: '0.6em' });
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.75, rate: 0.85 });
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.7 });
      fx.flash('#FFD9A0', 0.3, 0.25);
      fx.shake(0.55);
      fx.hitStop(0.05, 0.05);
      fx.shockwave([BOOM_AT.x, 0.08, BOOM_AT.z], { color: KI, radius: 9, duration: 0.6, facing: 'y', intensity: 2.4, thickness: 0.05 });
      fx.light(BOOM_AT, { color: '#FF7A30', intensity: 32, distance: 16, duration: 1.2 });
      fx.burst({ count: 260, at: BOOM_AT, spread: 0.4, velocity: { radial: [5, 11] }, life: [0.5, 0.9], size: [0.03, 0.07], color: [KI, KI_HOT, '#FF5A1F'], shape: 'spark', stretch: 0.07, drag: 1.6, intensity: 3 });
      fx.burst({ count: 60, at: BOOM_AT, spread: 0.4, velocity: { radial: [3, 7], dir: [0, 1, 0], cone: 1.2, speed: [1, 3] }, life: [0.7, 1.1], size: [0.05, 0.12], color: ['#2A2622', '#4A403A'], shape: 'shard', spin: [-10, 10], gravity: 3, drag: 1.2, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 40, at: [PUD_AT.x, PUD_AT.y + 0.08, PUD_AT.z], spread: 0.05, velocity: { radial: [1, 2.5], dir: [0, 1, 0], cone: 1.0, speed: [0.5, 1.5] }, life: [0.5, 0.8], size: [0.02, 0.045], color: [CUSTARD, CARAMEL], shape: 'dot', gravity: 4, drag: 1, blend: 'alpha', intensity: 1 });
      fx.ambience(0.3, 0.2);
      fx.post('exposure', 0.95, 0.2);
      fx.haze('#5A2008', 1.4, 0.5);
    }, [], T_IMPACT);
    // time slows… almost to a stop
    c.ramp(T_SLOW, 0.1, { in: 0.14, hold: 0.1, out: 0.04 });

    // S4 — TOC. The staff taps; a clock dial blooms round the orb and runs backwards
    c.shot(T_TAP, orbit({ target: [ORB_AT.x, ORB_AT.y - 0.1, ORB_AT.z], yaw: 14, pitch: -10, dist: 1.7, fov: 42 }), {
      to: orbit({ target: [ORB_AT.x, ORB_AT.y - 0.05, ORB_AT.z], yaw: 8, pitch: -8, dist: 1.45, fov: 40 }),
      hold: T_REWIND - T_TAP,
      roll: 0.06,
      rollTo: 0.02,
    });
    c.caption(T_TAP + 0.02, { speaker: 'Whis', line: 'Riavvolgimento temporale. Tre minuti bastano.', original: '時間を3分戻しましょう', cps: 44, hold: 0.3 });
    tl.fromTo(staff.group.position, { y: STAFF_AT.y + 0.06 }, { y: STAFF_AT.y, duration: 0.06, ease: 'power3.in', immediateRender: false }, T_TAP + 0.02);
    tl.set(dial, { visible: true }, T_TAP + 0.08);
    tl.fromTo(dial.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 0.78, y: 0.78, z: 0.78, duration: 0.2, ease: 'back.out(2)', immediateRender: false }, T_TAP + 0.08);
    tl.fromTo([dialMat, handMat], { opacity: 0 }, { opacity: 1, duration: 0.12, immediateRender: false }, T_TAP + 0.08);
    // the hands run backwards (and keep running through the rewind)
    tl.fromTo(minute.rotation, { z: 0 }, { z: Math.PI * 2 * 3, duration: T_FINGER - T_TAP - 0.1, ease: 'power1.inOut', immediateRender: false }, T_TAP + 0.12);
    tl.fromTo(hour.rotation, { z: -1.2 }, { z: -1.2 + Math.PI * 0.5, duration: T_FINGER - T_TAP - 0.1, ease: 'power1.inOut', immediateRender: false }, T_TAP + 0.12);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_timestop', { volume: 0.75 });
      fx.sfx('mythic_coin', { volume: 0.4, rate: 1.3 });
      fx.burst({ count: 1, at: ORB_AT, life: 0.4, size: 0.4, endScale: 3, color: ICE, shape: 'ring', intensity: 2.4 });
      fx.burst({ count: 1, at: ORB_AT, life: 0.3, size: 0.5, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4, spin: 3 });
      fx.light([ORB_AT.x, ORB_AT.y, ORB_AT.z + 0.4], { color: ICE, intensity: 10, distance: 4, duration: 0.6 });
      fx.post('saturation', 0.55, 0.2);
      fx.post('chroma', 0, 0.1);
      fx.edgeGlow(BLUE, 0.35, 0.1);
    }, [], T_TAP + 0.04);

    // S5 — ◀◀ the same wide shot, playing backwards
    c.shot(T_REWIND, wideB, { to: wideA, hold: T_FINGER - T_REWIND, roll: -0.02, rollTo: 0.03, ease: 'power1.inOut' });
    tl.set(dial, { visible: false }, T_REWIND);
    tl.fromTo(vhs, { opacity: 0 }, { opacity: 1, duration: 0.05, immediateRender: false }, T_REWIND);
    tl.fromTo(tracking, { top: '-8vh' }, { top: '100vh', duration: 0.3, ease: 'none', repeat: 2, immediateRender: false }, T_REWIND);
    tl.to(vhs, { opacity: 0, duration: 0.08 }, T_FINGER - 0.1);
    const rew = c.stamp(T_REWIND + 0.02, { text: '◀◀  00:00', font: 'mono', x: 0.16, y: 0.2, size: 0.04, color: ICE, enter: 'fade', hold: 0.66, out: 0.08, letterSpacing: '0.12em' });
    [
      [0.2, '◀◀ −0:45'],
      [0.36, '◀◀ −1:30'],
      [0.52, '◀◀ −2:15'],
      [0.7, '◀◀ −3:00'],
    ].forEach(([dt, s]) => tl.call(() => void (rew.textContent = s as string), [], T_REWIND + (dt as number)));
    c.stamp(T_REWIND + 0.06, { text: 'RIAVVOLGIMENTO', font: 'mono', x: 0.82, y: 0.2, size: 0.026, color: ICE, enter: 'fade', hold: 0.62, out: 0.08, letterSpacing: '0.4em' });
    // the blast collapses back into its point and the sphere flies backwards out of the frame
    tl.to(boom.mesh.scale, { x: 0.06, y: 0.06, z: 0.06, duration: 0.42, ease: 'power2.in' }, T_REWIND + 0.04);
    tl.to(boom.amp, { value: 1, duration: 0.42 }, T_REWIND + 0.04);
    tl.set(boom.mesh, { visible: false }, T_REWIND + 0.46);
    tl.set(ki.mesh, { visible: true }, T_REWIND + 0.46);
    tl.fromTo(ki.mesh.position, { x: BOOM_AT.x, y: BOOM_AT.y, z: BOOM_AT.z }, { x: KI_FROM.x, y: KI_FROM.y, z: KI_FROM.z, duration: 0.3, ease: 'power1.out', immediateRender: false }, T_REWIND + 0.46);
    tl.set(ki.mesh, { visible: false }, T_REWIND + 0.76);
    // the slabs float back down into their slots, the pudding re-forms
    for (const s of saved) {
      const t0 = T_REWIND + 0.2 + (0.4 - s.delay);
      tl.to(s.g.position, { x: s.p.x, y: s.p.y, z: s.p.z, duration: 0.34, ease: 'power2.in' }, t0);
      tl.to(s.g.rotation, { x: s.r.x, y: s.r.y, z: s.r.z, duration: 0.34, ease: 'power2.in' }, t0);
    }
    tl.to(pud.body.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'power2.in' }, T_REWIND + 0.5);
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.4, rate: 0.6 });
      fx.sfx('mythic_charge', { volume: 0.35, rate: 1.45 });
      fx.post('chroma', 0.12, 0.2);
      fx.ambience(0.12, 0.3);
      fx.post('exposure', 0.75, 0.3);
      // the sparks and the debris fly back in
      fx.burst({ count: 240, at: BOOM_AT, ring: { radius: [3, 7] }, spread: [0, 1.4, 0], velocity: { radial: [-12, -7] }, life: [0.42, 0.58], size: [0.03, 0.06], endScale: 0.2, color: [KI, KI_HOT], shape: 'spark', stretch: 0.06, intensity: 2.4 });
      fx.burst({ count: 50, at: BOOM_AT, ring: { radius: [2.5, 5] }, spread: [0, 1.2, 0], velocity: { radial: [-8, -5] }, life: [0.5, 0.62], size: [0.05, 0.1], color: ['#2A2622', '#4A403A'], shape: 'shard', spin: [-8, 8], blend: 'alpha', intensity: 1 });
    }, [], T_REWIND + 0.04);
    tl.call(() => {
      fx.burst({ count: 30, at: [PUD_AT.x, PUD_AT.y + 0.08, PUD_AT.z], ring: { radius: [0.4, 0.7] }, velocity: { radial: [-2.6, -1.8] }, life: [0.2, 0.26], size: [0.02, 0.04], color: [CUSTARD, CARAMEL], shape: 'dot', blend: 'alpha', intensity: 1 });
    }, [], T_REWIND + 0.42);

    // S6 — UN DITO: the same sphere comes again… and stops dead on one finger
    c.shot(T_FINGER, orbit({ target: [KI2_STOP.x - 0.4, KI2_STOP.y, KI2_STOP.z], yaw: 6, pitch: 3, dist: 3.1, fov: 40 }), {
      to: orbit({ target: [KI2_STOP.x - 0.2, KI2_STOP.y, KI2_STOP.z], yaw: 2, pitch: 2, dist: 2.6, fov: 40 }),
      hold: T_HERO_CUT - T_FINGER,
      roll: 0,
      rollTo: 0.03,
    });
    tl.call(() => {
      fx.post('saturation', 1.0, 0.15);
      fx.post('chroma', 0, 0.15);
      fx.ambience(0.1, 0.2);
    }, [], T_FINGER);
    tl.set(finger, { visible: true }, T_FINGER);
    tl.fromTo(fingerMat, { opacity: 0 }, { opacity: 1, duration: 0.08, immediateRender: false }, T_FINGER + 0.02);
    tl.fromTo(finger.position, { x: finger.position.x + 0.25 }, { x: finger.position.x, duration: 0.12, ease: 'power3.out', immediateRender: false }, T_FINGER + 0.02);
    tl.set(ki.mesh, { visible: true }, T_FINGER);
    tl.set(ki.mesh.scale, { x: 1, y: 1, z: 1 }, T_FINGER);
    tl.fromTo(ki.mesh.position, { x: KI2_FROM.x, y: KI2_FROM.y, z: KI2_FROM.z }, { x: KI2_STOP.x, y: KI2_STOP.y, z: KI2_STOP.z, duration: T_STOP - T_FINGER, ease: 'none', immediateRender: false }, T_FINGER);
    tl.call(() => fx.sfx('mythic_laser', { volume: 0.45, rate: 0.85 }), [], T_FINGER);
    // … *tic*
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.5, rate: 1.55 });
      fx.sfx('mythic_glass', { volume: 0.35, rate: 1.4 });
      const tip: [number, number, number] = [KI2_STOP.x + 0.3, KI2_STOP.y, KI2_STOP.z + 0.04];
      fx.hitStop(0.12, 0.03);
      fx.burst({ count: 1, at: tip, life: 0.35, size: 0.2, endScale: 0.3, color: '#FFFFFF', shape: 'star', intensity: 5, spin: 2 });
      for (let i = 0; i < 3; i++) fx.burst({ count: 1, at: tip, life: 0.4, size: 0.1, endScale: 6 + i * 3, color: SILVER, shape: 'ring', intensity: 2.2 - i * 0.5, delay: i * 0.06 });
      fx.light(tip, { color: SILVER, intensity: 10, distance: 4, duration: 0.5 });
      fx.shock(tip, { strength: 0.04, duration: 0.4, radius: 0.6 });
      fx.edgeGlow(SILVER, 0.3, 0.05);
    }, [], T_STOP);
    c.stamp(T_STOP + 0.02, { text: '身勝手の極意', font: 'cjk', x: 0.5, y: 0.26, size: 0.09, color: SILVER, enter: 'slam', hold: 0.24, out: 0.08 });
    c.stamp(T_STOP + 0.06, { text: 'ULTRA ISTINTO · UN DITO', font: 'mono', x: 0.5, y: 0.8, size: 0.026, color: ICE, enter: 'wipe', hold: 0.2, out: 0.08, letterSpacing: '0.4em' });
    // the sphere crumples into sparks
    tl.to(ki.mesh.scale, { x: 0.02, y: 0.02, z: 0.02, duration: 0.2, ease: 'power3.in' }, T_STOP + 0.08);
    tl.call(() => {
      fx.burst({ count: 90, at: KI2_STOP, spread: 0.12, velocity: { radial: [1, 3.5] }, life: [0.3, 0.6], size: [0.02, 0.04], color: [KI, KI_HOT], shape: 'spark', stretch: 0.04, drag: 2, intensity: 2.6 });
      fx.sfx('vfx_stealth', { volume: 0.4, rate: 1.2 });
    }, [], T_STOP + 0.26);
    tl.set(ki.mesh, { visible: false }, T_STOP + 0.3);
    tl.to(fingerMat, { opacity: 0, duration: 0.1 }, T_FORM - 0.06);
    tl.set(finger, { visible: false }, T_FORM + 0.06);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // the angels' beam: a column of light drops on the pedestal and the slab rides down inside it
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { offset: [0, 2.6, 0], rot: [0, Math.PI * 2, 0], duration: 0.42, ease: 'power3.out' });
    c.lightsUp(T_FORM, { ambience: 0.28, exposure: 0.94, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.pillar([disc.x, disc.y, disc.z], { color: '#9EC2F0', radius: 0.62, height: 9, duration: 0.55, intensity: 0.5, swirl: 0.3 });
      fx.sfx('mythic_star', { volume: 0.5, rate: 0.9 });
      fx.sfx('card_place', { volume: 0.45, rate: 0.9, delay: 0.38 });
      fx.light(core, { color: ICE, intensity: 8, duration: 0.6 });
      fx.key({ color: '#EEF4FF', angle: 0.24, duration: 0.4 });
      fx.post('edgeGlow', 0, 0.5);
      fx.burst({ count: 60, at: [disc.x, 2.6, disc.z], spread: [0.5, 1.6, 0.5], velocity: { dir: [0, -1, 0], cone: 0.2, speed: [2, 4] }, life: [0.4, 0.7], size: [0.02, 0.04], color: [ICE, '#FFFFFF'], shape: 'star', intensity: 2.4 });
    }, [], T_FORM);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.0, pitch: -12, yaw: 12, fov: 48 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -8, yaw: 4, fov: 45 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: 0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.5, SHOT.mythic(), T_SETTLE - T_HERO - 0.44, 'power2.inOut');
    c.heroFrame(T_HERO, { color: BLUE, flareColor: '#EAF2FF', flash: 0.04 });
    // dessert time
    c.caption(T_DESSERT, { speaker: 'Whis', line: 'Ohoho… e adesso, il dessert.', original: 'さて、デザートにしましょうか', cps: 34, hold: 0.42 });
    // the dessert floats up to the slab's side (an angel does not bend down for a pudding)
    tl.to(pud.group.position, { x: 0.86, y: 0.84, z: -0.32, duration: 0.42, ease: 'sine.inOut' }, T_DESSERT - 0.06);
    tl.to(pud.group.rotation, { y: 0.6, duration: 0.42, ease: 'sine.inOut' }, T_DESSERT - 0.06);
    tl.to(pud.body.scale, { x: 1.1, y: 0.88, z: 1.1, duration: 0.05, ease: 'power2.out' }, T_DESSERT + 0.4);
    tl.to(pud.body.scale, { x: 1, y: 1, z: 1, duration: 0.26, ease: 'elastic.out(1.4, 0.3)' }, T_DESSERT + 0.45);
    tl.call(() => {
      fx.burst({ count: 1, at: [PUD_AT.x, PUD_AT.y + 0.2, PUD_AT.z + 0.05], life: 0.3, size: 0.1, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 3, spin: 2 });
      fx.sfx('mythic_coin', { volume: 0.25, rate: 1.6 });
    }, [], T_DESSERT + 0.4);
    // the staff and the saucer are taken away before the slab settles
    tl.to([...staff.mats, ...pud.mats], { opacity: 0, duration: 0.3 }, T_SETTLE - 0.36);
    tl.set([staff.group, pud.group], { visible: false }, T_SETTLE - 0.04);

    // his eyes glint on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.28, size: 0.1, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4.5, spin: 2 });
      }
      fx.sfx('rarity_rare', { volume: 0.28, rate: 1.1 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_HERO + 0.62);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default temporalDoOver;
