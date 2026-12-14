import * as THREE from 'three/webgpu';
import { abs, color, length, mix, mx_noise_float, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, starPts, poly, radial, glow, FONTS } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  LIVELLO ZERO // SIGILLO DI CROMWELL — Alucard (Hellsing)             ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.96  «ORDINE»  Extreme close-up in the dark: a white glove hangs in front of the pedestal, the
 *                CROMWELL SEAL stitched in its palm. Sir Integra's order types in the top bar: «Cerca e
 *                distruggi!» (Search and Destroy!). The seal's lines kindle one by one, it turns a notch… and
 *                burns away: the restraint is lifted.
 *  S2 0.96–1.58  «LIVELLO ZERO»  Hard cut to a high angle over the pedestal: the seal reappears enormous on the
 *                floor and a SEA OF BLOOD floods out from under the pedestal across the whole table, the slabs
 *                bobbing in it. Alucard in the bottom bar: «Restrizione livello zero: approvata.»
 *
 *  II · MANIFESTAZIONE
 *  S3 1.58–2.50  «NO LIFE KING»  Low wide: Alucard towers in the dark behind the pedestal (crimson duotone),
 *                and the darkness around him OPENS ITS EYES — dozens of slit-pupilled familiar eyes blink open
 *                in the shadows, black smoke crawling up. CUT-IN on the hat, the orange glasses and the grin.
 *  S4 2.50–3.02  «BASKERVILLE»  Low profile: the hellhound bursts out of the dark — a black dog's head full of
 *                red eyes, jaws open — and lunges at the lens; the bite cuts to black.
 *  S5 3.02–3.92  «CASULL · JACKAL»  Front medium, the giant gone: two muzzles flash in the dark either side of
 *                the pedestal — .454 Casull and Jackal 13 mm — the tracers whip past the camera, a ralenti on
 *                the third shot; the blood boils and the slab RISES OUT OF THE SEA OF BLOOD, dripping.
 *
 *  III · HERO FRAME
 *  S6 3.92–5.90  Low hero angle rising to the mythic pose; HERO FRAME + title at 4.24; the blood drains back
 *                under the pedestal; the orange glasses glint on the slab and the bird-of-Hermes line closes
 *                it. settle 5.62 → 5.84.
 *
 *  Source nods: Integra's «Search and Destroy» · «Releasing Control Art Restriction… level zero» with the
 *  Cromwell seal on the gloves · the sea of blood and the familiars full of eyes · the hound Baskerville · the
 *  .454 Casull and the Jackal · the red hat, orange glasses and grin · «The bird of Hermes is my name…».
 */

const BLOOD = '#6A0010';
const BLOOD_HOT = '#E0102F';
const CRIMSON = '#B5001F';
const SEAL_RED = '#FF2A3A';
const AMBER = '#FFB12E';
const GLOVE = '#F2EFEA';
const SMOKE = '#0B0507';

/** Timeline beats (s). */
const T_GLOVE = 0.04;
const T_APPROVE = 0.78;
const T_FLOOD = 0.96;
const T_RISE = 1.58;
const T_EYES_OPEN = 1.7;
const T_CUTIN = 2.0;
const T_HOUND = 2.5;
const T_BITE = 2.98;
const T_GUNS = 3.02;
const T_EMERGE = 3.62;
const T_HERO_CUT = 3.92;
const T_HERO = 4.24;
const T_GLINT = 4.86;
const T_DRAIN = 4.5;
const T_SETTLE = 5.62;

/**
 * Portrait calibration (public/assets/portraits/alucard-hellsing.webp, 640 × 768): the orange glasses at
 * ≈ (280, 285) and (355, 285), the grin at ≈ (320, 380).
 */
const IMG_GLASS_L: readonly [number, number] = [280 / 640, 285 / 768];
const IMG_GLASS_R: readonly [number, number] = [355 / 640, 285 / 768];
const FACE_FOCUS: readonly [number, number] = [0.5, 0.42];
/** The same lenses on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const GLASS_L: readonly [number, number] = [-0.057, 0.058];
const GLASS_R: readonly [number, number] = [0.05, 0.058];

const GLOVE_AT = new THREE.Vector3(0, 1.45, 0.15);
const N_EYES = 44;

type FU = THREE.UniformNode<'float', number>;

function plate(fx: FxScope, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, blend: 'add' | 'alpha', aspect = 1, px = 512): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const tex = canvasTex({ fx }, draw, px, aspect);
  const mat = spriteMat({ fx }, tex, { blend, opacity: 1 });
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(w, w * aspect)), mat));
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, mat };
}

/** The Cromwell seal: double ring with an inscription, a pentagram, an inner ring. */
function drawSeal(c: CanvasRenderingContext2D, w: number, col: string, lw = 1): void {
  const cx = w / 2;
  const R = w * 0.46;
  c.strokeStyle = col;
  c.fillStyle = col;
  c.lineWidth = w * 0.012 * lw;
  for (const r of [R, R * 0.84, R * 0.36]) {
    c.beginPath();
    c.arc(cx, cx, r, 0, Math.PI * 2);
    c.stroke();
  }
  const star = starPts(cx, cx, R * 0.82, R * 0.82, 5, -Math.PI / 2).filter((_, i) => i % 2 === 0);
  c.beginPath();
  for (let i = 0; i <= 5; i++) {
    const p = star[(i * 2) % 5]!;
    if (i === 0) c.moveTo(p[0], p[1]);
    else c.lineTo(p[0], p[1]);
  }
  c.stroke();
  // inscription around the ring
  const words = 'HELLSING · CROMWELL · LIVELLO ZERO · HELLSING · CROMWELL · LIVELLO ZERO · ';
  c.font = `700 ${Math.round(w * 0.042)}px ${FONTS.mono}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let i = 0; i < words.length; i++) {
    const a = (i / words.length) * Math.PI * 2 - Math.PI / 2;
    c.save();
    c.translate(cx + Math.cos(a) * R * 0.92, cx + Math.sin(a) * R * 0.92);
    c.rotate(a + Math.PI / 2);
    c.fillText(words[i]!, 0, 0);
    c.restore();
  }
}

/** A white glove, palm to the camera, the seal stitched in red in its palm. */
function drawGlove(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const palmY = h * 0.6;
  c.fillStyle = GLOVE;
  c.strokeStyle = '#9C958C';
  c.lineWidth = w * 0.01;
  const finger = (x: number, top: number, fw: number) => {
    c.beginPath();
    c.moveTo(x - fw / 2, palmY - h * 0.08);
    c.lineTo(x - fw / 2, top + fw / 2);
    c.arc(x, top + fw / 2, fw / 2, Math.PI, 0);
    c.lineTo(x + fw / 2, palmY - h * 0.08);
    c.closePath();
    c.fill();
    c.stroke();
  };
  finger(cx - w * 0.21, h * 0.2, w * 0.13);
  finger(cx - w * 0.07, h * 0.08, w * 0.135);
  finger(cx + w * 0.07, h * 0.1, w * 0.135);
  finger(cx + w * 0.2, h * 0.22, w * 0.12);
  // thumb
  c.save();
  c.translate(cx - w * 0.3, palmY + h * 0.02);
  c.rotate(-0.75);
  c.beginPath();
  c.roundRect(-w * 0.065, -h * 0.2, w * 0.13, h * 0.24, w * 0.065);
  c.fill();
  c.stroke();
  c.restore();
  // palm + cuff
  c.beginPath();
  c.roundRect(cx - w * 0.28, palmY - h * 0.12, w * 0.56, h * 0.36, w * 0.12);
  c.fill();
  c.stroke();
  c.fillStyle = '#D9D4CC';
  c.fillRect(cx - w * 0.22, palmY + h * 0.22, w * 0.44, h * 0.14);
  // the seal in the palm
  c.save();
  c.translate(cx - w * 0.2, palmY - h * 0.12);
  drawSeal(c, w * 0.4, '#A0101E', 1.2);
  c.restore();
}

/** A familiar's eye: almond, amber sclera fading to red, a black slit pupil. */
function drawEye(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  radial(c, cx, cy, w * 0.5, [
    [0, 'rgba(255,40,40,0.55)'],
    [0.5, 'rgba(180,0,20,0.18)'],
    [1, 'rgba(120,0,10,0)'],
  ]);
  c.save();
  c.beginPath();
  c.moveTo(cx - w * 0.36, cy);
  c.quadraticCurveTo(cx, cy - h * 0.62, cx + w * 0.36, cy);
  c.quadraticCurveTo(cx, cy + h * 0.62, cx - w * 0.36, cy);
  c.closePath();
  c.clip();
  radial(c, cx, cy, w * 0.36, [
    [0, '#FFE070'],
    [0.45, '#FF5A1E'],
    [1, '#B0001A'],
  ]);
  c.fillStyle = '#050002';
  c.beginPath();
  c.ellipse(cx, cy, w * 0.025, h * 0.34, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** BASKERVILLE — the hellhound's head, head-on: black, ears back, jaws wide, red eyes everywhere. */
function drawHound(c: CanvasRenderingContext2D, w: number): void {
  const cx = w / 2;
  const cy = w * 0.5;
  radial(c, cx, cy, w * 0.5, [
    [0, 'rgba(0,0,0,0.9)'],
    [0.7, 'rgba(0,0,0,0.6)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  c.fillStyle = '#030102';
  // ears
  poly(c, [[cx - w * 0.3, cy - w * 0.1], [cx - w * 0.42, cy - w * 0.42], [cx - w * 0.14, cy - w * 0.22]], { fill: '#030102' });
  poly(c, [[cx + w * 0.3, cy - w * 0.1], [cx + w * 0.42, cy - w * 0.42], [cx + w * 0.14, cy - w * 0.22]], { fill: '#030102' });
  // skull + muzzle
  c.beginPath();
  c.ellipse(cx, cy - w * 0.05, w * 0.3, w * 0.24, 0, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.ellipse(cx, cy + w * 0.14, w * 0.2, w * 0.2, 0, 0, Math.PI * 2);
  c.fill();
  // ragged shadow fur
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const r0 = w * 0.27;
    poly(c, [
      [cx + Math.cos(a - 0.08) * r0, cy + Math.sin(a - 0.08) * r0],
      [cx + Math.cos(a) * (r0 + w * (0.08 + (i % 3) * 0.03)), cy + Math.sin(a) * (r0 + w * (0.08 + (i % 3) * 0.03))],
      [cx + Math.cos(a + 0.08) * r0, cy + Math.sin(a + 0.08) * r0],
    ], { fill: '#030102' });
  }
  // jaws: a red maw with fangs
  c.fillStyle = '#4A0008';
  c.beginPath();
  c.ellipse(cx, cy + w * 0.2, w * 0.15, w * 0.12, 0, 0, Math.PI * 2);
  c.fill();
  for (let i = -3; i <= 3; i++) {
    const x = cx + i * w * 0.036;
    poly(c, [[x - w * 0.014, cy + w * 0.1], [x + w * 0.014, cy + w * 0.1], [x, cy + w * 0.17 - Math.abs(i) * w * 0.008]], { fill: '#F4EEE4' });
    poly(c, [[x - w * 0.014, cy + w * 0.31], [x + w * 0.014, cy + w * 0.31], [x, cy + w * 0.25 + Math.abs(i) * w * 0.008]], { fill: '#F4EEE4' });
  }
  // eyes, too many of them
  const eyes: [number, number, number][] = [
    [-0.13, -0.08, 1], [0.13, -0.08, 1], [-0.22, -0.16, 0.7], [0.22, -0.16, 0.7], [0, -0.2, 0.8],
    [-0.08, 0.02, 0.55], [0.08, 0.02, 0.55], [-0.27, -0.02, 0.5], [0.27, -0.02, 0.5],
  ];
  for (const [ex, ey, s] of eyes) {
    glow(c, '#FF2030', w * 0.03, () => {
      c.fillStyle = '#FF3A2A';
      c.beginPath();
      c.ellipse(cx + ex * w, cy + ey * w, w * 0.032 * s, w * 0.014 * s, ex * 0.8, 0, Math.PI * 2);
      c.fill();
    });
    c.fillStyle = '#FFE080';
    c.beginPath();
    c.ellipse(cx + ex * w, cy + ey * w, w * 0.008 * s, w * 0.008 * s, 0, 0, Math.PI * 2);
    c.fill();
  }
}

/** The sea of blood: a dark rippling pool spreading out from the pedestal (radius `reach`). */
function makeBloodSea(fx: FxScope, size: number): { mesh: THREE.Mesh; reach: FU; flow: FU } {
  const reach = uniform(0);
  const flow = uniform(0);
  const q = uv().sub(0.5).mul(size);
  const r = length(q);
  const n1 = mx_noise_float(vec3(q.mul(0.9), flow.mul(0.35))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(q.mul(3.2), flow.mul(0.8).add(4.0))).mul(0.5).add(0.5);
  // the front of the flood is ragged and has a lip
  const edge = reach.add(n1.sub(0.5).mul(0.7));
  const inside = smoothstep(edge, edge.sub(0.25), r);
  const lip = smoothstep(0.22, 0.0, abs(r.sub(edge.sub(0.12)))).mul(inside);
  // concentric ripples from the pedestal + glints on their crests
  const ripple = mx_noise_float(vec3(r.mul(2.4).sub(flow.mul(1.6)), n2.mul(1.5), 0.7)).mul(0.5).add(0.5);
  const glint = smoothstep(0.72, 0.9, ripple.mul(0.6).add(n2.mul(0.4)));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  mat.colorNode = mix(color('#1A0003'), color(BLOOD), n1.mul(0.7).add(ripple.mul(0.3)))
    .add(color(BLOOD_HOT).mul(glint.mul(0.9).add(lip.mul(0.8))))
    .mul(1.1);
  // stay on the table top (local y → world −z: the table spans z −3.6…+2.95 around the pedestal at z −0.55)
  const onTable = smoothstep(8.5, 8.2, abs(q.x)).mul(smoothstep(2.95, 2.75, q.y)).mul(smoothstep(-3.4, -3.2, q.y));
  mat.opacityNode = inside.mul(onTable).mul(0.93);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(size, size)), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, reach, flow };
}

const controlArtZero: CinematicDef = {
  id: 'control-art-zero',
  title: 'LIVELLO ZERO // CROMWELL',
  subtitle: 'Alucard — restrizione livello zero: approvata',
  owner: 'alucard-hellsing',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const cam = fx.camera;
    const disc = ctx.pedestalTop.clone();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const glove = plate(fx, (cc, w, h) => drawGlove(cc, w, h), 0.78, 'alpha', 1.15);
    glove.mesh.position.copy(GLOVE_AT);
    const sealGlow = plate(fx, (cc, w) => drawSeal(cc, w, '#FF5A50', 1.6), 0.312, 'add');
    // the seal sits in the palm of the glove plate (canvas: centre at 0.5−0.2+0.2 = 0.5 → x 0, y offset below)
    sealGlow.mesh.position.copy(GLOVE_AT).add(new THREE.Vector3(0, 0.78 * 1.15 * (0.5 - 0.653), 0.004));
    sealGlow.mesh.renderOrder = 31;

    const floorSeal = plate(fx, (cc, w) => drawSeal(cc, w, SEAL_RED, 1.1), 6.2, 'add', 1, 1024);
    floorSeal.mesh.position.set(disc.x, 0.09, disc.z);
    floorSeal.mesh.rotation.x = -Math.PI / 2;
    floorSeal.mesh.renderOrder = 4;

    const sea = makeBloodSea(fx, 22);
    sea.mesh.position.set(disc.x, 0.075, disc.z);

    const hound = plate(fx, (cc, w) => drawHound(cc, w), 2.6, 'alpha');

    // familiars' eyes: one instanced plane, opened / blinked per instance every frame (no allocations)
    const eyeTex = canvasTex({ fx }, (cc, w, h) => drawEye(cc, w, h), 256, 0.5);
    const eyeMat = spriteMat({ fx }, eyeTex, { blend: 'add', opacity: 1 });
    const eyes = fx.track(fx.add(new THREE.InstancedMesh(fx.track(new THREE.PlaneGeometry(0.42, 0.21)), eyeMat, N_EYES)));
    eyes.frustumCulled = false;
    eyes.renderOrder = 28;
    eyes.visible = false;
    const eyePos: THREE.Vector3[] = [];
    const eyeDelay: number[] = [];
    const eyeSize: number[] = [];
    for (let i = 0; i < N_EYES; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = 0; k < 20; k++) {
        x = (Math.random() * 2 - 1) * 5.4;
        y = 0.7 + Math.random() * 3.6;
        z = -3.5 + Math.random() * 3.3;
        if (!(Math.abs(x) < 1.1 && y < 2.6 && z > -1.6)) break; // keep the slab's space clear
      }
      eyePos.push(new THREE.Vector3(x, y, z));
      eyeDelay.push(Math.random() * 0.42);
      eyeSize.push(0.9 + Math.random() * 1.2);
    }
    const eyeState = { t: -1, close: 0 };
    const m4 = new THREE.Matrix4();
    const sc = new THREE.Vector3();
    fx.onUpdate((dt) => {
      sea.flow.value += dt;
      floorSeal.mesh.rotation.z += dt * 0.35;
      hound.mesh.quaternion.copy(cam.quaternion);
      if (!eyes.visible) return;
      eyeState.t += dt;
      for (let i = 0; i < N_EYES; i++) {
        const k = Math.min(1, Math.max(0, (eyeState.t - eyeDelay[i]!) / 0.09));
        // a lazy blink now and then, all of them shut at the end
        const blink = Math.abs(Math.sin(eyeState.t * 2.1 + i * 1.7)) < 0.06 ? 0.1 : 1;
        const open = k * blink * (1 - eyeState.close);
        const s = eyeSize[i]!;
        sc.set(s, Math.max(0.001, s * open), 1);
        m4.compose(eyePos[i]!, cam.quaternion, sc);
        eyes.setMatrixAt(i, m4);
      }
      eyes.instanceMatrix.needsUpdate = true;
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.58, key: 0.1, duration: 0.3 });
    c.caption(0.1, { speaker: 'Sir Integra Hellsing', line: 'Cerca e distruggi!', original: 'SEARCH AND DESTROY!', bar: 'top', cps: 40, hold: 0.5 });

    // S1 — the glove and its seal
    const gT: [number, number, number] = [GLOVE_AT.x, GLOVE_AT.y - 0.12, GLOVE_AT.z];
    c.shot(0, orbit({ target: gT, yaw: -8, pitch: 4, dist: 1.5, fov: 32 }), {
      to: orbit({ target: gT, yaw: -2, pitch: 2, dist: 1.2, fov: 32 }),
      hold: T_FLOOD,
      roll: -0.07,
      rollTo: -0.02,
    });
    tl.set([glove.mesh, sealGlow.mesh], { visible: true }, T_GLOVE);
    tl.fromTo(glove.mat, { opacity: 0 }, { opacity: 1, duration: 0.25, immediateRender: false }, T_GLOVE);
    tl.fromTo(sealGlow.mat, { opacity: 0 }, { opacity: 0.25, duration: 0.2, immediateRender: false }, T_GLOVE + 0.1);
    // the seal kindles in three pulses, turning a notch each time
    for (let i = 0; i < 3; i++) {
      const t = 0.32 + i * 0.14;
      tl.to(sealGlow.mat, { opacity: 0.5 + i * 0.25, duration: 0.05, ease: 'power2.out' }, t);
      tl.to(sealGlow.mesh.rotation, { z: (i + 1) * 0.42, duration: 0.08, ease: 'back.out(3)' }, t);
      tl.call(() => fx.sfx('ui_click', { volume: 0.45, rate: 0.6 + i * 0.1 }), [], t);
    }
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.25, rate: 0.6, duration: 0.7 });
      fx.light(GLOVE_AT, { color: SEAL_RED, intensity: 6, distance: 3, duration: 0.8, attack: 0.4 });
    }, [], 0.3);
    // APPROVED: the seal burns away with the glove
    tl.to(sealGlow.mesh.scale, { x: 1.7, y: 1.7, duration: 0.16, ease: 'expo.out' }, T_APPROVE);
    tl.to(sealGlow.mat, { opacity: 0, duration: 0.16, ease: 'power2.in' }, T_APPROVE + 0.04);
    tl.to(glove.mat, { opacity: 0, duration: 0.12, ease: 'power2.in' }, T_APPROVE);
    tl.set([glove.mesh, sealGlow.mesh], { visible: false }, T_APPROVE + 0.18);
    c.stamp(T_APPROVE, { text: 'APPROVATO', font: 'display', x: 0.5, y: 0.5, size: 0.11, color: SEAL_RED, hollow: true, enter: 'slam', hold: 0.1, out: 0.08, letterSpacing: '0.1em' });
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.45, rate: 0.8 });
      fx.sfx('vfx_shadow', { volume: 0.55, rate: 0.7 });
      fx.flash(BLOOD_HOT, 0.26, 0.2);
      fx.burst({ count: 70, at: GLOVE_AT, spread: [0.3, 0.35, 0.05], velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 1.2] }, life: [0.3, 0.6], size: [0.012, 0.03], color: [SEAL_RED, AMBER, '#FFE0C0'], shape: 'ember', gravity: -0.8, intensity: 2.8 });
      fx.burst({ count: 24, at: GLOVE_AT, spread: [0.3, 0.35, 0.05], velocity: { speed: [0.1, 0.4], cone: Math.PI }, life: [0.5, 0.8], size: [0.12, 0.3], endScale: 1.6, color: [SMOKE, '#1E0A0C'], shape: 'smoke', blend: 'alpha', intensity: 0.8 });
    }, [], T_APPROVE);

    // S2 — LEVEL ZERO: high over the pedestal, the seal on the floor and the flood of blood
    c.shot(T_FLOOD, orbit({ target: [disc.x, 0.4, disc.z], yaw: 18, pitch: 52, dist: 8.2, fov: 46 }), {
      to: orbit({ target: [disc.x, 0.4, disc.z], yaw: 8, pitch: 46, dist: 7.4, fov: 46 }),
      hold: T_RISE - T_FLOOD,
      roll: 0.06,
      rollTo: 0.02,
    });
    c.caption(T_FLOOD + 0.04, { speaker: 'Alucard', line: 'Restrizione livello zero: approvata.', original: 'RELEASING CONTROL ART RESTRICTION — LEVEL ZERO', cps: 54, hold: 0.24 });
    tl.set([floorSeal.mesh, sea.mesh], { visible: true }, T_FLOOD);
    tl.fromTo(floorSeal.mesh.scale, { x: 0.2, y: 0.2 }, { x: 1, y: 1, duration: 0.3, ease: 'expo.out', immediateRender: false }, T_FLOOD);
    tl.fromTo(floorSeal.mat, { opacity: 0 }, { opacity: 0.9, duration: 0.1, immediateRender: false }, T_FLOOD);
    tl.to(floorSeal.mat, { opacity: 0.35, duration: 0.5 }, T_FLOOD + 0.3);
    tl.fromTo(sea.reach, { value: 0.6 }, { value: 9.5, duration: 0.75, ease: 'power2.out', immediateRender: false }, T_FLOOD + 0.06);
    tl.call(() => {
      fx.sfx('mythic_portal', { volume: 0.45, rate: 0.6 });
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.8 });
      fx.ambience(0.1, 0.3);
      fx.key({ color: BLOOD_HOT, intensity: 0.5, duration: 0.3 });
      fx.light([disc.x, 0.6, disc.z], { color: BLOOD_HOT, intensity: 16, distance: 9, duration: 0.9, attack: 0.15 });
      fx.edgeGlow(CRIMSON, 0.3, 0.3);
      fx.haze(CRIMSON, 1.1, 0.8);
      // blood welling up around the pedestal
      fx.burst({ count: 110, at: [disc.x, 0.12, disc.z], ring: { radius: [1.0, 1.6], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.8, 2.2] }, life: [0.5, 0.8], size: [0.03, 0.07], color: [BLOOD, BLOOD_HOT, '#3A0006'], shape: 'dot', gravity: 6, blend: 'alpha', intensity: 1 });
    }, [], T_FLOOD);
    // the slabs bob in the flood as it reaches them
    tl.call(() => {
      for (const s of ctx.tableSlabs) {
        const d = Math.hypot(s.group.position.x - disc.x, s.group.position.z - disc.z);
        fx.jolt(s.group, { height: 0.07, tilt: 0.1, duration: 0.7, delay: d * 0.06 });
      }
    }, [], T_FLOOD + 0.1);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — NO LIFE KING: low wide, the giant in the dark, the darkness opens its eyes
    c.shot(T_RISE, orbit({ target: [0, 2.5, -1.6], yaw: 8, pitch: -6, dist: 8.4, fov: 46 }), {
      to: orbit({ target: [0, 2.6, -1.6], yaw: 2, pitch: -4, dist: 7.2, fov: 45 }),
      hold: T_HOUND - T_RISE,
      roll: 0.04,
      rollTo: -0.02,
    });
    const app = c.apparition(T_RISE, {
      look: 'duotone',
      colorA: '#2A0006',
      colorB: '#FFC4BC',
      at: [0, 3.4, -3.8],
      height: 5.8,
      from: 'down',
      in: 0.45,
      hold: 0.55,
      out: 0.25,
      rise: 0.25,
      intensity: 1.1,
    });
    tl.to(app.warp, { value: 0.35, duration: 0.3, ease: 'sine.inOut', yoyo: true, repeat: 1 }, T_RISE + 0.2);
    tl.to(floorSeal.mat, { opacity: 0, duration: 0.4 }, T_RISE + 0.3);
    tl.set(floorSeal.mesh, { visible: false }, T_RISE + 0.72);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_shadow', { volume: 0.9 });
      fx.light([0, 3.0, -3.0], { color: SEAL_RED, intensity: 9, distance: 9, duration: 0.9, attack: 0.3 });
      // black smoke crawling up out of the blood
      fx.burst({ count: 70, at: [0, 0.5, -1.6], spread: [5.5, 0.4, 1.8], velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.9] }, life: [0.9, 1.3], size: [0.4, 0.9], endScale: 1.8, color: [SMOKE, '#170608', '#000000'], shape: 'smoke', blend: 'alpha', intensity: 0.85, delay: [0, 0.3] });
    }, [], T_RISE);
    tl.set(eyes, { visible: true }, T_EYES_OPEN);
    tl.set(eyeState, { t: 0 }, T_EYES_OPEN);
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.5, rate: 0.7 });
      fx.sfx('mythic_wings', { volume: 0.25, rate: 0.6, delay: 0.1 });
    }, [], T_EYES_OPEN);
    c.stamp(T_EYES_OPEN + 0.18, { text: 'HAHAHAHA', font: 'display', x: 0.2, y: 0.3, size: 0.065, rotate: -8, color: '#FF5A60', enter: 'pop', hold: 0.3, out: 0.12 });

    // the cut-in: the hat, the orange glasses and the grin
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.3,
      from: 'left',
      y: 0.66,
      height: 0.25,
      window: 0.34,
      windowX: 0.36,
      label: 'NO LIFE KING',
      labelFont: 'syne',
      sublabel: 'alucard · 3.424.867 vite',
      colorA: '#1A0004',
      colorB: SEAL_RED,
      in: 0.1,
      hold: 0.28,
      out: 0.1,
      seed: 13,
    });
    for (const [ix, iy] of [IMG_GLASS_L, IMG_GLASS_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '46px',
          height: '30px',
          marginLeft: '-23px',
          marginTop: '-15px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,235,0.95) 0%, rgba(255,190,60,0.8) 32%, rgba(255,120,0,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.15, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0.35, scale: 1, duration: 0.2 }, T_CUTIN + 0.22);
    }
    tl.call(() => fx.sfx('clash_standoff', { volume: 0.4, rate: 0.85 }), [], T_CUTIN + 0.08);

    // S4 — BASKERVILLE: low profile, the hound lunges at the lens
    const houndShot = orbit({ target: [0, 1.35, -0.9], yaw: -58, pitch: 2, dist: 4.4, fov: 44 });
    c.shot(T_HOUND, houndShot, { to: orbit({ target: [0, 1.35, -0.9], yaw: -62, pitch: 1, dist: 4.0, fov: 44 }), hold: T_BITE - T_HOUND, roll: -0.08, rollTo: -0.12 });
    tl.set(eyeState, { close: 1 }, T_HOUND); // the eyes gather into the hound
    tl.set(eyes, { visible: false }, T_HOUND + 0.02);
    const camP = new THREE.Vector3(...houndShot.position);
    const houndStart = new THREE.Vector3(1.2, 1.5, -2.9);
    const houndEnd = houndStart.clone().lerp(camP, 0.88);
    tl.set(hound.mesh, { visible: true }, T_HOUND + 0.06);
    tl.fromTo(hound.mesh.position, { x: houndStart.x, y: houndStart.y, z: houndStart.z }, { x: houndEnd.x, y: houndEnd.y, z: houndEnd.z, duration: T_BITE - T_HOUND - 0.06, ease: 'power3.in', immediateRender: false }, T_HOUND + 0.06);
    tl.fromTo(hound.mesh.scale, { x: 0.3, y: 0.3 }, { x: 1, y: 1, duration: T_BITE - T_HOUND - 0.06, ease: 'power2.in', immediateRender: false }, T_HOUND + 0.06);
    tl.fromTo(hound.mat, { opacity: 0 }, { opacity: 1, duration: 0.12, immediateRender: false }, T_HOUND + 0.06);
    tl.set(hound.mesh, { visible: false }, T_BITE + 0.02);
    c.stamp(T_HOUND + 0.12, { text: 'BASKERVILLE', font: 'syne', x: 0.7, y: 0.24, size: 0.075, color: '#FF4050', enter: 'wipe', hold: 0.28, out: 0.08 });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 1.3 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.6, delay: 0.18 });
      fx.burst({ count: 40, at: houndStart, spread: 0.6, velocity: { dir: [camP.x - houndStart.x, camP.y - houndStart.y, camP.z - houndStart.z], cone: 0.5, speed: [3, 6] }, life: [0.3, 0.5], size: [0.2, 0.5], endScale: 1.5, color: [SMOKE, '#000000'], shape: 'smoke', blend: 'alpha', intensity: 0.9 });
    }, [], T_HOUND + 0.06);
    // the bite: black
    c.dip(T_BITE - 0.02, { close: 0.02, hold: 0.06, open: 0.08 });
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.55, rate: 0.7 });
      fx.shake(0.4);
    }, [], T_BITE);

    // S5 — CASULL · JACKAL: two muzzles in the dark, tracers past the lens, the slab rises from the blood
    const gunShot = orbit({ target: [0, 1.25, -0.6], yaw: 0, pitch: 3, dist: 5.2, fov: 44 });
    c.shot(T_GUNS, gunShot, { to: orbit({ target: [0, 1.35, -0.6], yaw: 0, pitch: 2, dist: 4.5, fov: 44 }), hold: T_HERO_CUT - T_GUNS });
    const gunCam = new THREE.Vector3(...gunShot.position);
    const MUZZLE_L = new THREE.Vector3(-2.3, 1.9, -2.2);
    const MUZZLE_R = new THREE.Vector3(2.3, 1.75, -2.2);
    const shots: { t: number; m: THREE.Vector3; side: number }[] = [
      { t: T_GUNS + 0.08, m: MUZZLE_L, side: -1 },
      { t: T_GUNS + 0.2, m: MUZZLE_R, side: 1 },
      { t: T_GUNS + 0.32, m: MUZZLE_L, side: -1 },
      { t: T_GUNS + 0.5, m: MUZZLE_R, side: 1 },
    ];
    c.stamp(T_GUNS + 0.08, { text: '.454 CASULL', font: 'mono', x: 0.2, y: 0.22, size: 0.04, color: '#E8E2D8', enter: 'wipe', hold: 0.42, out: 0.1, letterSpacing: '0.18em' });
    c.stamp(T_GUNS + 0.2, { text: 'JACKAL 13 MM', font: 'mono', x: 0.8, y: 0.22, size: 0.04, color: '#E8E2D8', enter: 'wipe', hold: 0.32, out: 0.1, letterSpacing: '0.18em' });
    shots.forEach((s, i) => {
      tl.call(() => {
        const miss: [number, number, number] = [gunCam.x - s.side * (0.55 + i * 0.12), gunCam.y + 0.25 - i * 0.12, gunCam.z - 0.4];
        fx.sfx('clash_hit', { volume: 0.4, rate: 1.55 + i * 0.05 });
        fx.sfx('vfx_impact', { volume: 0.3, rate: 1.7 });
        fx.beam(s.m, miss, { color: '#FFD9A0', width: 0.03, duration: 0.14, intensity: 4.5, attack: 0.02 });
        fx.burst({ count: 1, at: s.m, life: 0.09, size: 0.7, endScale: 0.4, color: '#FFE2A8', shape: 'star', intensity: 5, spin: 1 });
        fx.burst({ count: 24, at: s.m, spread: 0.05, velocity: { dir: [miss[0] - s.m.x, miss[1] - s.m.y, miss[2] - s.m.z], cone: 0.4, speed: [3, 7] }, life: [0.1, 0.2], size: [0.015, 0.03], color: ['#FFE2A8', AMBER], shape: 'spark', stretch: 0.05, intensity: 3.5 });
        fx.light(s.m, { color: AMBER, intensity: 18, distance: 6, duration: 0.12 });
        fx.shake(0.16);
      }, [], s.t);
    });
    // ralenti on the third shot
    c.ramp(T_GUNS + 0.33, 0.25, { in: 0.03, hold: 0.12, out: 0.12 });
    c.flare(T_GUNS + 0.32, MUZZLE_L, { color: '#FFD08A', width: 5, in: 0.02, out: 0.3, peak: 0.8 });

    // the blood boils and the slab rises out of it, dripping
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 1.2 });
      fx.burst({ count: 90, at: [disc.x, 0.35, disc.z], ring: { radius: [0.2, 0.9], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.5, 3.4] }, life: [0.45, 0.7], size: [0.03, 0.07], color: [BLOOD, BLOOD_HOT, '#2A0004'], shape: 'dot', gravity: 7, blend: 'alpha', intensity: 1 });
    }, [], T_EMERGE - 0.12);
    reveal(ctx, tl, T_EMERGE);
    enterFrom(ctx, tl, T_EMERGE, { offset: [0, -1.25, 0], rot: [0.25, 0, -0.08], scale: 0.9, duration: 0.42, ease: 'power3.out' });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 0.75 });
      fx.sfx('vfx_flame', { volume: 0.25, rate: 0.6 });
      fx.light(core, { color: BLOOD_HOT, intensity: 16, duration: 0.5 });
      fx.shockwave([disc.x, 0.36, disc.z], { color: BLOOD_HOT, radius: 3.4, duration: 0.6, facing: 'y', intensity: 2.2 });
      // dripping off the slab
      fx.stream({ rate: 70, duration: 0.9, count: 0, at: core, spread: [0.45, 0.7, 0.05], velocity: { dir: [0, -1, 0], cone: 0.1, speed: [0.1, 0.4] }, life: [0.5, 0.7], size: [0.014, 0.03], color: [BLOOD_HOT, BLOOD], shape: 'dot', gravity: 5, blend: 'alpha', intensity: 1 });
    }, [], T_EMERGE);
    c.lightsUp(T_EMERGE + 0.1, { ambience: 0.28, exposure: 0.95, key: 1.05, duration: 0.4 });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 3.9, pitch: -11, yaw: -12, fov: 46 }), {
      to: SHOT.hero({ dist: 3.4, pitch: -7, yaw: -4, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.12,
      roll: -0.07,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.16, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.heroFrame(T_HERO, { color: SEAL_RED, flareColor: '#FFD0C0' });
    tl.call(() => {
      fx.edgeGlow(CRIMSON, 0.0, 0.8);
      fx.key({ color: '#FFE2D6', angle: 0.24, duration: 0.3 });
    }, [], T_HERO + 0.3);
    c.caption(T_HERO + 0.14, { speaker: 'Alucard', line: "Sono l'uccello di Hermes: divoro le mie ali.", original: 'THE BIRD OF HERMES IS MY NAME', cps: 50, hold: 0.42 });
    // the flood drains back under the pedestal
    tl.to(sea.reach, { value: 0, duration: 0.9, ease: 'power2.in' }, T_DRAIN);
    tl.set(sea.mesh, { visible: false }, T_DRAIN + 0.92);

    // the orange glasses glint on the slab
    const gp = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [GLASS_L, GLASS_R]) {
        portraitPoint(ctx, x, y, 0.1, gp);
        fx.burst({ count: 1, at: gp, life: 0.28, size: 0.15, endScale: 0.2, color: '#FFE0A0', shape: 'star', intensity: 5, spin: 2 });
        fx.burst({ count: 1, at: gp, life: 0.22, size: 0.05, endScale: 2.4, color: AMBER, shape: 'ring', intensity: 2 });
      }
      fx.light(gp, { color: AMBER, intensity: 5, distance: 2.5, duration: 0.3 });
      fx.sfx('mythic_coin', { volume: 0.28, rate: 0.9 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_GLINT);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default controlArtZero;
