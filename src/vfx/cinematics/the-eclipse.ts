import * as THREE from 'three/webgpu';
import { abs, atan, color, length, mix, mx_noise_float, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, radial, glow } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  L'ECLISSI // IO SACRIFICO — Griffith (Berserk)                       ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.98  «BEHELIT»  Extreme close-up in the dark: the Egg of the King hangs before the pedestal, its
 *                features scattered over the shell. With three dry clicks they CRAWL INTO PLACE and form a face;
 *                the eyes open and weep blood, the mouth opens in a silent scream. Void, in the bottom bar:
 *                «Il tempo è giunto. Scegli.»
 *  S2 0.98–1.74  «ECLISSI»  Looking up into the dark above the vault: the sun is swallowed — a black disc slides
 *                over it until only a ring of white fire is left (the eclipse); the room turns crimson-violet,
 *                the slabs on the table shiver.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.74–2.50  «IL MARCHIO»  High over the table: THE BRAND OF SACRIFICE burns onto every slab on the table (the
 *                companions offered), and huge on the floor around the pedestal — 生贄の烙印.
 *  S4 2.50–3.42  «LA MANO DI DIO»  Low wide: GRIFFITH stands in the haze (white / violet duotone), and four tall
 *                shadows with glowing eyes take their places either side of him — the God Hand waiting for the
 *                fifth. CUT-IN on his eyes: 捧げる — and the word, in ralenti: «Io sacrifico.»
 *  S5 3.42–4.12  «FEMTO»  A violet-black flash: the BLACK WINGS unfurl behind the pedestal across the whole vault,
 *                white hawk feathers torn into the air, every slab thrown up. «FEMTO».
 *
 *  III · HERO FRAME
 *  S6 4.12–5.90  The slab forms in front of the wings; low hero angle rising to the mythic pose under the
 *                eclipse; HERO FRAME + title at 4.42; the wings fold away, white feathers fall slowly; his eyes
 *                glint on the slab. settle 5.66 → 5.88.
 *
 *  Source nods: the Behelit (Egg of the King) rearranging its face and weeping blood · the Eclipse with its
 *  black sun and white corona · the Brand of Sacrifice · the God Hand and the empty fifth seat · «I sacrifice»
 *  (捧げる) · the rebirth as Femto with the wings of darkness · the white feathers of the Hawk.
 *  Solemn, terrible — and nothing explicit.
 */

const VIOLET = '#3B1F5C';
const VIOLET_HOT = '#B9A0FF';
const PEARL = '#EDEBF5';
const BRAND = '#FF2A1E';
const BRAND_HOT = '#FFB08A';
const CRIMSON_SKY = '#5A0A18';
const SHELL = '#8E2A2A';

/** Timeline beats (s). */
const T_EGG = 0.04;
const T_ALIGN = 0.34;
const T_OPEN = 0.72;
const T_SCREAM = 0.84;
const T_ECLIPSE = 0.98;
const T_BRAND = 1.74;
const T_GRIFFITH = 2.5;
const T_CUTIN = 2.82;
const T_SACRIFICE = 2.9;
const T_FEMTO = 3.42;
const T_FORM = 3.94;
const T_HERO_CUT = 4.12;
const T_HERO = 4.42;
const T_EYES = 5.0;
const T_SETTLE = 5.66;

/** Portrait calibration (public/assets/portraits/griffith.webp, 640 × 768): eyes ≈ (255,440) and (345,440). */
const IMG_EYE_L: readonly [number, number] = [255 / 640, 440 / 768];
const IMG_EYE_R: readonly [number, number] = [345 / 640, 440 / 768];
const FACE_FOCUS: readonly [number, number] = [0.47, 0.6];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.092, -0.163];
const EYE_R: readonly [number, number] = [0.035, -0.163];

const EGG_AT = new THREE.Vector3(0, 1.42, 0.12);
const SUN_AT = new THREE.Vector3(0, 5.3, -3.7);

type FU = THREE.UniformNode<'float', number>;

function plate(fx: FxScope, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, aspect: number, blend: 'add' | 'alpha', px = 256): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const tex = canvasTex({ fx }, draw, px, aspect);
  const mat = spriteMat({ fx }, tex, { blend, opacity: 1 });
  const mesh = new THREE.Mesh(fx.track(new THREE.PlaneGeometry(w, w * aspect)), mat);
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** The Behelit's shell: a dark-red egg, lumpy and veined, lit from the upper left. */
function drawShell(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.save();
  c.beginPath();
  c.ellipse(w / 2, h * 0.52, w * 0.44, h * 0.46, 0, 0, Math.PI * 2);
  c.clip();
  radial(c, w * 0.38, h * 0.36, w * 0.75, [
    [0, '#C45048'],
    [0.35, SHELL],
    [0.8, '#4A1214'],
    [1, '#2A080A'],
  ]);
  c.strokeStyle = 'rgba(40,6,8,0.55)';
  c.lineWidth = w * 0.012;
  for (let i = 0; i < 7; i++) {
    c.beginPath();
    const x = w * (0.15 + i * 0.12);
    c.moveTo(x, h * 0.1);
    c.bezierCurveTo(x + w * 0.08, h * 0.35, x - w * 0.1, h * 0.6, x + w * 0.04, h * 0.95);
    c.stroke();
  }
  c.restore();
}

function drawEyeFeature(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#3A0A0C';
  c.beginPath();
  c.ellipse(w / 2, h / 2, w * 0.48, h * 0.46, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#F0E2D2';
  c.beginPath();
  c.moveTo(w * 0.08, h / 2);
  c.quadraticCurveTo(w / 2, h * 0.02, w * 0.92, h / 2);
  c.quadraticCurveTo(w / 2, h * 0.98, w * 0.08, h / 2);
  c.fill();
  c.fillStyle = '#2A0A0A';
  c.beginPath();
  c.arc(w / 2, h / 2, h * 0.26, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#000000';
  c.beginPath();
  c.arc(w / 2, h / 2, h * 0.12, 0, Math.PI * 2);
  c.fill();
}

function drawNose(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.strokeStyle = '#3A0A0C';
  c.lineWidth = w * 0.12;
  c.beginPath();
  c.moveTo(w * 0.5, h * 0.05);
  c.lineTo(w * 0.42, h * 0.75);
  c.quadraticCurveTo(w * 0.5, h * 0.92, w * 0.62, h * 0.78);
  c.stroke();
  c.fillStyle = '#1A0406';
  c.beginPath();
  c.ellipse(w * 0.3, h * 0.84, w * 0.12, h * 0.06, 0, 0, Math.PI * 2);
  c.ellipse(w * 0.7, h * 0.84, w * 0.12, h * 0.06, 0, 0, Math.PI * 2);
  c.fill();
}

function drawMouth(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#4A1012';
  c.beginPath();
  c.ellipse(w / 2, h / 2, w * 0.46, h * 0.46, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#080102';
  c.beginPath();
  c.ellipse(w / 2, h / 2, w * 0.34, h * 0.32, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#D8C8B8';
  for (let i = 0; i < 5; i++) c.fillRect(w * (0.26 + i * 0.1), h * 0.2, w * 0.06, h * 0.12);
}

/** The Brand of Sacrifice: a long stroke with a branch reaching up-left, a crossbar and a hooked foot. */
function drawBrand(c: CanvasRenderingContext2D, w: number, h: number, col = BRAND): void {
  radial(c, w / 2, h / 2, w * 0.5, [
    [0, 'rgba(255,40,30,0.35)'],
    [1, 'rgba(255,40,30,0)'],
  ]);
  glow(c, col, w * 0.08, () => {
    c.strokeStyle = col;
    c.lineCap = 'round';
    c.lineWidth = w * 0.075;
    c.beginPath();
    c.moveTo(w * 0.52, h * 0.1);
    c.lineTo(w * 0.5, h * 0.76);
    c.quadraticCurveTo(w * 0.5, h * 0.92, w * 0.66, h * 0.88);
    c.stroke();
    c.beginPath();
    c.moveTo(w * 0.51, h * 0.38);
    c.lineTo(w * 0.24, h * 0.12);
    c.stroke();
    c.beginPath();
    c.moveTo(w * 0.34, h * 0.56);
    c.lineTo(w * 0.68, h * 0.5);
    c.stroke();
  });
  c.strokeStyle = '#FFE6D0';
  c.lineWidth = w * 0.018;
  c.beginPath();
  c.moveTo(w * 0.52, h * 0.12);
  c.lineTo(w * 0.5, h * 0.74);
  c.stroke();
}

/**
 * The God Hand: four tall shadows in an arc (the fifth seat — the middle — is left empty for him). Each one is a
 * robed silhouette with its own head: Void's swollen skull, Slan's long hair, Ubik's small round head and
 * spectacles, Conrad's pointed hood. Only a faint violet rim and the eyes catch the light.
 */
function drawGodHand(c: CanvasRenderingContext2D, w: number, h: number): void {
  const figs: { x: number; top: number; s: number; head: 'void' | 'slan' | 'ubik' | 'conrad' }[] = [
    { x: 0.11, top: 0.2, s: 1.0, head: 'conrad' },
    { x: 0.28, top: 0.04, s: 1.15, head: 'void' },
    { x: 0.72, top: 0.1, s: 1.05, head: 'slan' },
    { x: 0.89, top: 0.32, s: 0.85, head: 'ubik' },
  ];
  for (const f of figs) {
    const cx = f.x * w;
    const top = f.top * h;
    const k = f.s;
    const neck = top + h * 0.16 * k;
    glow(c, 'rgba(150,110,230,0.8)', w * 0.006, () => {
      c.fillStyle = '#050309';
      // long robe flaring to the floor, shoulders squared
      c.beginPath();
      c.moveTo(cx - w * 0.075 * k, h);
      c.lineTo(cx - w * 0.05 * k, neck + h * 0.12);
      c.quadraticCurveTo(cx - w * 0.048 * k, neck + h * 0.02, cx - w * 0.015 * k, neck);
      c.lineTo(cx + w * 0.015 * k, neck);
      c.quadraticCurveTo(cx + w * 0.048 * k, neck + h * 0.02, cx + w * 0.05 * k, neck + h * 0.12);
      c.lineTo(cx + w * 0.075 * k, h);
      c.closePath();
      c.fill();
      c.beginPath();
      if (f.head === 'void') {
        // the swollen, bulging skull
        c.ellipse(cx, top + h * 0.07 * k, w * 0.04 * k, h * 0.1 * k, 0, 0, Math.PI * 2);
      } else if (f.head === 'slan') {
        // a slender head and hair streaming down past the shoulders
        c.ellipse(cx, top + h * 0.1 * k, w * 0.018 * k, h * 0.055 * k, 0, 0, Math.PI * 2);
        c.moveTo(cx - w * 0.016 * k, top + h * 0.08 * k);
        c.quadraticCurveTo(cx - w * 0.05 * k, top + h * 0.2 * k, cx - w * 0.04 * k, top + h * 0.42 * k);
        c.lineTo(cx - w * 0.02 * k, top + h * 0.3 * k);
        c.moveTo(cx + w * 0.016 * k, top + h * 0.08 * k);
        c.quadraticCurveTo(cx + w * 0.05 * k, top + h * 0.2 * k, cx + w * 0.04 * k, top + h * 0.42 * k);
        c.lineTo(cx + w * 0.02 * k, top + h * 0.3 * k);
      } else if (f.head === 'ubik') {
        c.ellipse(cx, top + h * 0.12 * k, w * 0.022 * k, h * 0.05 * k, 0, 0, Math.PI * 2);
      } else {
        // a tall pointed hood
        c.moveTo(cx - w * 0.03 * k, neck + h * 0.02);
        c.quadraticCurveTo(cx - w * 0.02 * k, top, cx + w * 0.004 * k, top - h * 0.04 * k);
        c.quadraticCurveTo(cx + w * 0.02 * k, top + h * 0.06 * k, cx + w * 0.03 * k, neck + h * 0.02);
        c.closePath();
      }
      c.fill();
    });
    // the eyes in the dark (Ubik's are the glint of his spectacles)
    const ey = f.head === 'void' ? top + h * 0.09 * k : f.head === 'conrad' ? top + h * 0.08 * k : top + h * 0.11 * k;
    glow(c, '#FF4030', w * 0.008, () => {
      c.fillStyle = f.head === 'ubik' ? '#FFE0A0' : '#FF5A40';
      const ew = w * (f.head === 'ubik' ? 0.008 : 0.005);
      c.fillRect(cx - w * 0.011 - ew / 2, ey, ew, h * 0.006);
      c.fillRect(cx + w * 0.011 - ew / 2, ey, ew, h * 0.006);
    });
  }
}

/** Femto's wings of darkness: two membranes of black, ribbed and scalloped, rimmed in violet. */
function drawWings(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const root = h * 0.62;
  for (const s of [-1, 1]) {
    glow(c, VIOLET_HOT, w * 0.012, () => {
      c.fillStyle = '#050309';
      c.beginPath();
      c.moveTo(cx + s * w * 0.02, root);
      c.quadraticCurveTo(cx + s * w * 0.2, h * 0.02, cx + s * w * 0.49, h * 0.08);
      // scalloped trailing edge, five fingers
      for (let i = 0; i < 5; i++) {
        const x0 = cx + s * w * (0.49 - i * 0.09);
        const x1 = cx + s * w * (0.49 - (i + 1) * 0.09);
        const tipY = h * (0.38 + i * 0.1);
        c.quadraticCurveTo(x0 - s * w * 0.02, tipY + h * 0.18, x1, tipY + h * 0.06);
      }
      c.lineTo(cx + s * w * 0.02, root + h * 0.08);
      c.closePath();
      c.fill();
    });
    c.strokeStyle = 'rgba(120,90,190,0.6)';
    c.lineWidth = w * 0.004;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.moveTo(cx + s * w * 0.04, root);
      c.quadraticCurveTo(cx + s * w * (0.18 + i * 0.03), h * (0.2 + i * 0.05), cx + s * w * (0.49 - i * 0.09), h * (0.1 + i * 0.1));
      c.stroke();
    }
  }
}

/**
 * The eclipse: the sun's disc with a black moon sliding over it (`cover` 0 → 1), leaving a ring of white fire
 * with ragged streamers (corona) and a deep red halo.
 */
function makeEclipse(fx: FxScope, size: number): { mesh: THREE.Mesh; cover: FU; amp: FU; flow: FU } {
  const cover = uniform(0);
  const amp = uniform(0);
  const flow = uniform(0);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const ang = atan(q.y, q.x);
  const R = 0.36;
  const sun = smoothstep(R + 0.01, R - 0.01, r);
  // the moon slides in from the lower left
  const moonC = vec3(cover.oneMinus().mul(-0.75), cover.oneMinus().mul(-0.5), 0);
  const dm = length(q.sub(moonC.xy));
  const moon = smoothstep(R + 0.012, R - 0.004, dm);
  const streams = mx_noise_float(vec3(ang.cos().mul(3.0), ang.sin().mul(3.0), r.mul(3.0).sub(flow.mul(0.6)))).mul(0.5).add(0.5);
  const corona = smoothstep(R + 0.32, R, r).mul(smoothstep(R - 0.02, R + 0.01, r)).mul(streams.mul(0.9).add(0.2)).mul(cover);
  const ring = smoothstep(0.03, 0.0, abs(r.sub(R + 0.005))).mul(cover);
  const halo = smoothstep(1.0, R, r).mul(0.35);
  const lit = sun.mul(moon.oneMinus());
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  mat.colorNode = mix(color('#FFF6E6'), color('#FFFFFF'), ring)
    .mul(lit.mul(2.4).add(ring.mul(3.2)).add(corona.mul(2.2)))
    .add(color('#B01020').mul(halo.mul(cover).mul(1.5)))
    .add(color('#FFD8A0').mul(halo.mul(cover.oneMinus())));
  // the moon itself is opaque black (it eats the halo behind it)
  mat.opacityNode = lit.add(ring).add(corona).add(halo).add(moon.mul(sun.max(cover))).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(size, size)), mat));
  mesh.renderOrder = -4;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, cover, amp, flow };
}

const theEclipse: CinematicDef = {
  id: 'the-eclipse',
  title: "L'ECLISSI // IO SACRIFICO",
  subtitle: 'Griffith — io sacrifico.',
  owner: 'griffith',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    // the Behelit: shell + features (children of one group facing the players)
    const egg = fx.add(new THREE.Group());
    egg.position.copy(EGG_AT);
    egg.visible = false;
    const shell = plate(fx, (cc, w, h) => drawShell(cc, w, h), 0.56, 1.28, 'alpha');
    egg.add(shell.mesh);
    const eyeL = plate(fx, (cc, w, h) => drawEyeFeature(cc, w, h), 0.13, 0.5, 'alpha', 128);
    const eyeR = plate(fx, (cc, w, h) => drawEyeFeature(cc, w, h), 0.13, 0.5, 'alpha', 128);
    const nose = plate(fx, (cc, w, h) => drawNose(cc, w, h), 0.07, 1.4, 'alpha', 64);
    const mouth = plate(fx, (cc, w, h) => drawMouth(cc, w, h), 0.13, 0.7, 'alpha', 128);
    const tearGeo = fx.track(new THREE.PlaneGeometry(0.014, 0.28));
    tearGeo.translate(0, -0.14, 0); // grows down from the eye
    const tearMat = fx.track(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color('#B0101A'), transparent: true, depthWrite: false, fog: false }));
    const tears = [0, 1].map(() => {
      const t = new THREE.Mesh(tearGeo, tearMat);
      t.renderOrder = 32;
      t.frustumCulled = false;
      t.scale.y = 0.001;
      return t;
    });
    for (const f of [eyeL, eyeR, nose, mouth]) {
      f.mesh.renderOrder = 31;
      egg.add(f.mesh);
    }
    egg.add(tears[0]!, tears[1]!);
    // scattered → aligned (x, y, rotation)
    const features = [
      { m: eyeL.mesh, from: [0.13, 0.21, 1.4], to: [-0.085, 0.08, 0] },
      { m: eyeR.mesh, from: [-0.15, -0.12, -1.1], to: [0.085, 0.08, 0] },
      { m: nose.mesh, from: [0.12, -0.2, 2.2], to: [0, -0.02, 0] },
      { m: mouth.mesh, from: [-0.1, 0.24, -0.6], to: [0, -0.14, 0] },
    ] as const;
    for (const f of features) {
      f.m.position.set(f.from[0], f.from[1], 0.004);
      f.m.rotation.z = f.from[2];
    }
    eyeL.mesh.scale.y = 0.12;
    eyeR.mesh.scale.y = 0.12;
    mouth.mesh.scale.y = 0.25;
    tears[0]!.position.set(-0.085, 0.065, 0.006);
    tears[1]!.position.set(0.085, 0.065, 0.006);

    const eclipse = makeEclipse(fx, 3.2);
    eclipse.mesh.position.copy(SUN_AT);

    // the brand: on every slab on the table, and huge on the floor around the pedestal
    const brandTex = canvasTex({ fx }, (cc, w, h) => drawBrand(cc, w, h), 256, 1);
    const brandMat = spriteMat({ fx }, brandTex, { blend: 'add', opacity: 0 });
    const brandGeo = fx.track(new THREE.PlaneGeometry(0.8, 0.8));
    const brands = ctx.tableSlabs.map((s) => {
      const b = fx.add(new THREE.Mesh(brandGeo, brandMat));
      b.position.copy(s.group.position).setY(s.group.position.y + 0.1);
      b.rotation.set(-Math.PI / 2, 0, s.group.rotation.y);
      b.renderOrder = 6;
      b.frustumCulled = false;
      b.visible = false;
      return b;
    });
    const bigBrandMat = spriteMat({ fx }, brandTex, { blend: 'add', opacity: 0 });
    const bigBrand = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(3.6, 3.6)), bigBrandMat));
    bigBrand.position.set(disc.x, 0.09, disc.z + 1.4);
    bigBrand.rotation.x = -Math.PI / 2;
    bigBrand.renderOrder = 5;
    bigBrand.visible = false;

    const godHand = plate(fx, (cc, w, h) => drawGodHand(cc, w, h), 9.0, 0.5, 'alpha', 1024);
    fx.add(godHand.mesh);
    godHand.mesh.position.set(0, 3.2, -3.86);
    godHand.mesh.renderOrder = -3;
    godHand.mesh.visible = false;

    const wings = plate(fx, (cc, w, h) => drawWings(cc, w, h), 8.6, 0.5, 'alpha', 1024);
    fx.add(wings.mesh);
    wings.mesh.position.set(0, 2.2, -2.3);
    wings.mesh.renderOrder = 8;
    wings.mesh.visible = false;

    fx.onUpdate((dt) => {
      eclipse.flow.value += dt;
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.56, key: 0.08, duration: 0.3 });
    c.caption(0.12, { speaker: 'Void', line: 'Il tempo è giunto. Scegli.', cps: 34, hold: 0.36 });

    // S1 — the Behelit wakes
    const eT: [number, number, number] = [EGG_AT.x, EGG_AT.y, EGG_AT.z];
    c.shot(0, orbit({ target: eT, yaw: 6, pitch: 3, dist: 1.75, fov: 32 }), {
      to: orbit({ target: eT, yaw: 1, pitch: 1, dist: 1.4, fov: 32 }),
      hold: T_ECLIPSE,
      roll: 0.04,
      rollTo: 0,
    });
    tl.set(egg, { visible: true }, T_EGG);
    tl.fromTo([shell.mat, eyeL.mat, eyeR.mat, nose.mat, mouth.mat], { opacity: 0 }, { opacity: 1, duration: 0.22, immediateRender: false }, T_EGG);
    tl.call(() => {
      fx.light([EGG_AT.x - 0.5, EGG_AT.y + 0.6, EGG_AT.z + 0.8], { color: '#FFB8A0', intensity: 4, distance: 3, duration: 1.0, attack: 0.2 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.6 });
    }, [], T_EGG);
    // the features crawl into a face, in three dry clicks
    features.forEach((f, i) => {
      const t = T_ALIGN + Math.min(i, 2) * 0.12;
      tl.to(f.m.position, { x: f.to[0], y: f.to[1], duration: 0.11, ease: 'back.out(2)' }, t);
      tl.to(f.m.rotation, { z: f.to[2], duration: 0.11, ease: 'back.out(2)' }, t);
    });
    for (let i = 0; i < 3; i++) tl.call(() => fx.sfx('ui_click', { volume: 0.5, rate: 0.55 + i * 0.05 }), [], T_ALIGN + i * 0.12);
    // the eyes open… and weep blood
    tl.to([eyeL.mesh.scale, eyeR.mesh.scale], { y: 1, duration: 0.08, ease: 'power3.out' }, T_OPEN);
    tl.to([tears[0]!.scale, tears[1]!.scale], { y: 1, duration: 0.24, ease: 'power1.in' }, T_OPEN + 0.04);
    tl.call(() => fx.sfx('vfx_glitch', { volume: 0.32, rate: 0.6 }), [], T_OPEN);
    // the silent scream
    tl.to(mouth.mesh.scale, { y: 1.15, x: 1.1, duration: 0.07, ease: 'power3.out' }, T_SCREAM);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.55, rate: 0.55 });
      fx.sfx('rarity_mythic_alert', { volume: 0.3, rate: 0.7 });
      fx.shake(0.22);
      fx.shock(EGG_AT, { strength: 0.035, duration: 0.4, radius: 0.6 });
      fx.edgeGlow(CRIMSON_SKY, 0.4, 0.1);
    }, [], T_SCREAM);
    tl.to(egg.position, { x: EGG_AT.x + 0.012, duration: 0.03, yoyo: true, repeat: 3, ease: 'none' }, T_SCREAM);

    // S2 — THE ECLIPSE: looking up into the dark, the black sun
    c.shot(T_ECLIPSE, orbit({ target: [SUN_AT.x, SUN_AT.y - 0.6, SUN_AT.z], yaw: 4, pitch: -24, dist: 6.2, fov: 46 }), {
      to: orbit({ target: [SUN_AT.x, SUN_AT.y - 0.4, SUN_AT.z], yaw: -2, pitch: -20, dist: 5.4, fov: 44 }),
      hold: T_BRAND - T_ECLIPSE,
      roll: -0.05,
      rollTo: 0,
    });
    tl.set(egg, { visible: false }, T_ECLIPSE);
    tl.set(eclipse.mesh, { visible: true }, T_ECLIPSE);
    tl.fromTo(eclipse.amp, { value: 0 }, { value: 1, duration: 0.15, immediateRender: false }, T_ECLIPSE);
    tl.fromTo(eclipse.cover, { value: 0 }, { value: 1, duration: 0.6, ease: 'power2.inOut', immediateRender: false }, T_ECLIPSE + 0.06);
    c.stamp(T_ECLIPSE + 0.12, { text: 'ECLISSI', font: 'mono', x: 0.5, y: 0.82, size: 0.04, color: PEARL, enter: 'wipe', hold: 0.34, out: 0.1, letterSpacing: '0.8em' });
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.45, rate: 0.7 });
      fx.light(SUN_AT, { color: '#FFF0D8', intensity: 14, distance: 12, duration: 0.9, attack: 0.05 });
      fx.haze(CRIMSON_SKY, 1.3, 0.7);
      fx.ambience(0.08, 0.6);
      fx.post('saturation', 0.75, 0.6);
    }, [], T_ECLIPSE);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.55 });
      fx.edgeGlow(VIOLET, 0.35, 0.4);
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.04, tilt: 0.06, duration: 0.5, delay: Math.random() * 0.15 });
    }, [], T_ECLIPSE + 0.62);
    c.flare(T_ECLIPSE + 0.62, SUN_AT, { color: '#FFFFFF', width: 6, height: 0.4, in: 0.04, out: 0.5, peak: 0.9 });

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — THE BRAND: high over the table, the companions are marked
    c.shot(T_BRAND, orbit({ target: [0, 0.2, 0.0], yaw: -14, pitch: 56, dist: 9.4, fov: 46 }), {
      to: orbit({ target: [0, 0.2, 0.0], yaw: -6, pitch: 50, dist: 8.6, fov: 46 }),
      hold: T_GRIFFITH - T_BRAND,
      roll: 0.04,
      rollTo: 0.0,
    });
    tl.set([...brands, bigBrand], { visible: true }, T_BRAND);
    tl.fromTo(bigBrandMat, { opacity: 0 }, { opacity: 0.85, duration: 0.18, immediateRender: false }, T_BRAND + 0.04);
    brands.forEach((b, i) => {
      const t = T_BRAND + 0.12 + i * 0.05;
      tl.fromTo(b.scale, { x: 1.8, y: 1.8, z: 1.8 }, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'power3.out', immediateRender: false }, t);
    });
    tl.fromTo(brandMat, { opacity: 0 }, { opacity: 1, duration: 0.12, immediateRender: false }, T_BRAND + 0.12);
    c.stamp(T_BRAND + 0.16, { text: '生贄の烙印', font: 'cjk', x: 0.5, y: 0.22, size: 0.1, color: BRAND_HOT, enter: 'slam', hold: 0.4, out: 0.14 });
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.45, rate: 0.6 });
      fx.sfx('mythic_portal', { volume: 0.4, rate: 0.75 });
      fx.light([disc.x, 0.8, disc.z + 1.2], { color: BRAND, intensity: 12, distance: 10, duration: 0.8 });
      fx.key({ color: BRAND, intensity: 0.4, duration: 0.3 });
      for (const b of brands) fx.burst({ count: 12, at: b.position, spread: 0.25, velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.9] }, life: [0.4, 0.7], size: [0.015, 0.035], color: [BRAND, BRAND_HOT], shape: 'ember', gravity: -0.6, intensity: 2.6 });
    }, [], T_BRAND + 0.12);
    tl.to(brandMat, { opacity: 0.5, duration: 0.3 }, T_GRIFFITH);

    // S4 — THE GOD HAND: Griffith in the haze, four shadows taking their places; «I sacrifice»
    c.shot(T_GRIFFITH, orbit({ target: [0, 2.9, -2.4], yaw: 4, pitch: -8, dist: 8.2, fov: 48 }), {
      to: orbit({ target: [0, 3.0, -2.4], yaw: -1, pitch: -6, dist: 7.0, fov: 46 }),
      hold: T_FEMTO - T_GRIFFITH,
      roll: 0.03,
      rollTo: 0,
      ease: 'power1.inOut',
    });
    const app = c.apparition(T_GRIFFITH, {
      look: 'duotone',
      colorA: '#120820',
      colorB: '#CFC6EC',
      at: [0, 3.15, -3.66],
      height: 5.0,
      from: 'down',
      in: 0.5,
      hold: 0.42,
      out: 0.14,
      intensity: 0.8,
    });
    tl.set(godHand.mesh, { visible: true }, T_GRIFFITH + 0.1);
    tl.fromTo(godHand.mat, { opacity: 0 }, { opacity: 1, duration: 0.45, ease: 'power1.in', immediateRender: false }, T_GRIFFITH + 0.1);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_shadow', { volume: 0.8 });
      fx.light([0, 3.2, -3.0], { color: VIOLET_HOT, intensity: 8, distance: 9, duration: 1.0, attack: 0.3 });
      fx.haze(VIOLET, 1.2, 0.6);
    }, [], T_GRIFFITH);
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.16,
      from: 'left',
      y: 0.68,
      height: 0.22,
      window: 0.38,
      windowX: 0.4,
      label: '捧げる',
      labelFont: 'cjk',
      sublabel: 'sasageru · io sacrifico',
      colorA: '#140A24',
      colorB: VIOLET_HOT,
      in: 0.1,
      hold: 0.34,
      out: 0.1,
      seed: 17,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '44px',
          height: '18px',
          marginLeft: '-22px',
          marginTop: '-9px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.9) 0%, rgba(200,180,255,0.6) 34%, rgba(120,80,220,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 0.9, scale: 1.1, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0.3, scale: 1, duration: 0.22 }, T_CUTIN + 0.24);
    }
    c.caption(T_SACRIFICE, { speaker: 'Griffith', line: 'Io sacrifico.', original: '捧げる', cps: 20, hold: 0.34 });
    c.ramp(T_SACRIFICE + 0.12, 0.35, { in: 0.05, hold: 0.22, out: 0.14 });
    tl.call(() => {
      fx.sfx('sudden_death', { volume: 0.4, rate: 0.8 });
      fx.post('saturation', 0.4, 0.3);
      for (const b of brands) fx.burst({ count: 1, at: b.position, life: 0.3, size: 0.6, endScale: 2.2, color: BRAND, shape: 'ring', intensity: 2 });
    }, [], T_SACRIFICE + 0.1);

    // S5 — FEMTO: the wings of darkness unfurl, the hawk's white feathers are torn into the air
    c.shot(T_FEMTO, orbit({ target: [0, 2.0, -1.6], yaw: -4, pitch: -4, dist: 8.0, fov: 50 }), {
      to: orbit({ target: [0, 2.0, -1.6], yaw: 2, pitch: -3, dist: 7.2, fov: 50 }),
      hold: T_HERO_CUT - T_FEMTO,
      roll: -0.05,
      rollTo: 0.0,
    });
    // the man is gone: the giant tears apart as the wings open
    tl.to(app.glitch, { value: 0.7, duration: 0.05 }, T_FEMTO);
    tl.to(app.reveal, { value: 0, duration: 0.12, ease: 'power2.in' }, T_FEMTO);
    tl.to(godHand.mat, { opacity: 0, duration: 0.2 }, T_FEMTO);
    tl.set(godHand.mesh, { visible: false }, T_FEMTO + 0.22);
    tl.to(brandMat, { opacity: 0, duration: 0.15 }, T_FEMTO);
    tl.to(bigBrandMat, { opacity: 0, duration: 0.2 }, T_FEMTO);
    tl.set([...brands, bigBrand], { visible: false }, T_FEMTO + 0.22);
    tl.set(wings.mesh, { visible: true }, T_FEMTO + 0.04);
    tl.fromTo(wings.mesh.scale, { x: 0.04, y: 0.55 }, { x: 1, y: 1, duration: 0.5, ease: 'back.out(1.4)', immediateRender: false }, T_FEMTO + 0.04);
    tl.fromTo(wings.mat, { opacity: 0 }, { opacity: 1, duration: 0.12, immediateRender: false }, T_FEMTO + 0.04);
    c.stamp(T_FEMTO + 0.16, { text: 'FEMTO', font: 'syne', x: 0.5, y: 0.8, size: 0.12, color: PEARL, enter: 'slam', hold: 0.34, out: 0.12, letterSpacing: '0.2em' });
    c.tableQuake(T_FEMTO + 0.06, { height: 0.22, tilt: 0.16, duration: 0.6, stagger: 0.02 });
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.7, rate: 0.7 });
      fx.sfx('mythic_explosion', { volume: 0.4, rate: 0.7, delay: 0.04 });
      fx.post('saturation', 1.0, 0.3);
      fx.flash(VIOLET_HOT, 0.3, 0.24);
      fx.edgeGlow(VIOLET_HOT, 0.45, 0.06);
      fx.shockwave([0, 2.0, -2.0], { color: VIOLET_HOT, radius: 6, duration: 0.6, facing: 'camera', intensity: 2.6, thickness: 0.04 });
      fx.shock([0, 2.0, -2.0], { strength: 0.05, duration: 0.5, radius: 1.3 });
      fx.light([0, 2.4, -1.8], { color: VIOLET_HOT, intensity: 26, distance: 12, duration: 0.6 });
      fx.shake(0.4);
      fx.hitStop(0.05, 0.06);
      // the hawk's white feathers torn into the air
      fx.burst({ count: 140, at: [0, 2.0, -1.9], spread: 0.4, velocity: { radial: [2, 6] }, life: [1.2, 1.8], size: [0.07, 0.14], endScale: 1, color: ['#FFFFFF', PEARL, '#DCD6EE'], shape: 'feather', spin: [-5, 5], gravity: 0.6, drag: 1.8, blend: 'alpha', intensity: 1.2 });
      fx.burst({ count: 60, at: [0, 2.0, -1.9], spread: 0.3, velocity: { radial: [1.5, 4] }, life: [0.9, 1.3], size: [0.06, 0.12], endScale: 1, color: ['#0A0610', '#1A1228'], shape: 'feather', spin: [-5, 5], gravity: 0.4, drag: 1.6, blend: 'alpha', intensity: 1 });
    }, [], T_FEMTO + 0.04);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { offset: [0, 0.8, -0.6], scale: 0.5, rot: [-0.3, 0, 0], duration: 0.5, ease: 'power3.out' });
    c.lightsUp(T_FORM, { ambience: 0.26, exposure: 0.92, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 0.75 });
      fx.light(core, { color: PEARL, intensity: 14, duration: 0.5 });
      fx.shockwave([disc.x, disc.y + 0.02, disc.z], { color: VIOLET_HOT, radius: 3.2, duration: 0.6, facing: 'y', intensity: 2.2 });
      fx.key({ color: '#F2EEFF', angle: 0.24, duration: 0.4 });
      fx.post('edgeGlow', 0, 0.5);
    }, [], T_FORM);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.2, pitch: -12, yaw: 10, fov: 48 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -7, yaw: 3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: 0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    c.heroFrame(T_HERO, { color: '#B9A6E6', flareColor: '#F4F0FF', flash: 0.06 });
    // the wings fold away, white feathers fall slowly through the light
    tl.to(wings.mesh.scale, { x: 0.05, y: 0.7, duration: 0.5, ease: 'power2.in' }, T_HERO + 0.3);
    tl.to(wings.mat, { opacity: 0, duration: 0.4, ease: 'power1.in' }, T_HERO + 0.4);
    tl.set(wings.mesh, { visible: false }, T_HERO + 0.82);
    tl.to(eclipse.amp, { value: 0, duration: 0.6 }, T_SETTLE - 0.8);
    tl.set(eclipse.mesh, { visible: false }, T_SETTLE - 0.18);
    tl.call(() => {
      fx.stream({ rate: 26, duration: 1.0, count: 0, at: [0, 3.4, -0.6], spread: [2.6, 0.3, 1.4], velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.2, 0.5] }, life: [1.0, 1.3], size: [0.06, 0.11], endScale: 1, color: ['#FFFFFF', PEARL], shape: 'feather', spin: [-3, 3], gravity: 0.15, drag: 1.2, blend: 'alpha', intensity: 1.1 });
    }, [], T_HERO);

    // his eyes glint on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.28, size: 0.12, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.22, size: 0.05, endScale: 2.2, color: VIOLET_HOT, shape: 'ring', intensity: 2 });
      }
      fx.light(ep, { color: VIOLET_HOT, intensity: 4, distance: 2.5, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.9 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default theEclipse;
