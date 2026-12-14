import * as THREE from 'three/webgpu';
import { abs, atan, color, float, length, mix, mx_noise_float, positionLocal, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, radial, glow } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  IL SOLE NEL PALMO // 神 — Father (Fullmetal Alchemist: Brotherhood)          ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.04  «LA FIASCA»  Extreme close-up in the dark: a glass flask hangs before the pedestal. Inside, a
 *                ball of black smoke — the Dwarf in the Flask. Its single eye OPENS, the grin splits under it, the
 *                glass rattles: «Ehi, tu. Schiavo numero 23.»
 *  S2 1.04–1.86  «IL CERCHIO NAZIONALE»  Crane high over the whole table: a transmutation circle as wide as the
 *                vault (the nationwide circle of Amestris, the ouroboros and the Flamel cross at its heart) is
 *                DRAWN in red light around the pedestal, stroke by stroke; red alchemic sparks crawl up every slab.
 *                «IL GIORNO DELLA PROMESSA».
 *
 *  II · MANIFESTAZIONE
 *  S3 1.86–2.62  «ECLISSI»  Looking up into the dark: the moon slides over the sun — the Promised Day — and the
 *                black wall of the vault wakes: EYES open everywhere in the shadow, grinning mouths full of teeth.
 *  S4 2.62–3.44  «FATHER»  Father towers in the red haze (black / bone duotone). CUT-IN on his red eyes: お父様.
 *                «Conoscete il vostro posto, esseri umani.» — ralenti.
 *  S5 3.44–4.16  «IL SOLE NEL PALMO»  Low on the pedestal: God is swallowed — a shaft of gold falls from the eclipse,
 *                the light of the whole vault spirals in, and a MINIATURE SUN is born over the pedestal (神). He
 *                closes his hand on it: it implodes, and detonates.
 *
 *  III · HERO FRAME
 *  S6 4.16–5.90  The slab forms out of the dying sun; low hero angle rising to the mythic pose, the circle's
 *                ember on the floor; HERO FRAME + title at 4.44; the red eyes glint on the slab. settle 5.66 → 5.88.
 *
 *  Source nods: the Homunculus in the flask (one eye, one grin) and «Slave 23» · the nationwide transmutation
 *  circle with the ouroboros / Flamel cross · the eclipse of the Promised Day · Pride's shadow full of eyes and
 *  mouths · «Know your place, humans» · the sun Father made in his palm after absorbing God.
 */

const RED = '#C1121F';
const RED_HOT = '#FF4A3A';
const GOLD = '#F5D27A';
const GOLD_HOT = '#FFF1C8';
const BONE = '#F2E6CF';
const INK = '#050304';
const BLOOD_SKY = '#3A0508';

/** Timeline beats (s). */
const T_FLASK = 0.04;
const T_EYE = 0.42;
const T_GRIN = 0.62;
const T_RATTLE = 0.66;
const T_CIRCLE = 1.04;
const T_CIRCLE_LIT = 1.58;
const T_ECLIPSE = 1.86;
const T_EYES_WAKE = 2.12;
const T_FATHER = 2.62;
const T_CUTIN = 2.86;
const T_PLACE = 2.74;
const T_SUN = 3.44;
const T_SUN_BORN = 3.66;
const T_CLOSE = 3.96;
const T_FORM = 4.06;
const T_HERO_CUT = 4.16;
const T_HERO = 4.44;
const T_EYES = 5.02;
const T_SETTLE = 5.66;

/** Portrait calibration (public/assets/portraits/father.webp, 640 × 768): the red eyes ≈ (265,265) and (382,268). */
const IMG_EYE_L: readonly [number, number] = [265 / 640, 265 / 768];
const IMG_EYE_R: readonly [number, number] = [382 / 640, 268 / 768];
const FACE_FOCUS: readonly [number, number] = [0.5, 0.37];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.078, 0.086];
const EYE_R: readonly [number, number] = [0.088, 0.082];

const FLASK_AT = new THREE.Vector3(0, 1.46, 0.14);
const SUN_AT = new THREE.Vector3(0, 5.5, -3.66);

type FU = THREE.UniformNode<'float', number>;

function plate(fx: FxScope, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, aspect: number, blend: 'add' | 'alpha', px = 256): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const tex = canvasTex({ fx }, draw, px, aspect);
  const mat = spriteMat({ fx }, tex, { blend, opacity: 1 });
  const mesh = new THREE.Mesh(fx.track(new THREE.PlaneGeometry(w, w * aspect)), mat);
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/* ── drawings ─────────────────────────────────────────────────────────────────────────── */

/** The flask: a round-bottomed glass bulb with a long neck and a cork, thin glass with hard highlights. */
function drawFlask(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const bulbY = h * 0.66;
  const R = w * 0.4;
  const neckW = w * 0.13;
  const neckTop = h * 0.12;
  const outline = (): void => {
    c.beginPath();
    const a = Math.asin(neckW / R);
    c.moveTo(cx - neckW, neckTop);
    c.lineTo(cx - neckW, bulbY - Math.cos(a) * R);
    c.arc(cx, bulbY, R, -Math.PI / 2 - a, -Math.PI / 2 + a, true);
    c.lineTo(cx + neckW, neckTop);
  };
  // cold backlight behind the glass, so the black Homunculus reads as a silhouette
  radial(c, cx, bulbY, R * 1.25, [
    [0, 'rgba(150,170,200,0.45)'],
    [0.7, 'rgba(90,110,140,0.22)'],
    [1, 'rgba(60,80,110,0)'],
  ]);
  // faint glass body
  c.save();
  outline();
  c.closePath();
  c.clip();
  radial(c, cx - R * 0.3, bulbY - R * 0.35, R * 1.4, [
    [0, 'rgba(210,225,235,0.16)'],
    [0.6, 'rgba(120,140,160,0.08)'],
    [1, 'rgba(200,215,230,0.22)'],
  ]);
  c.restore();
  // the glass wall
  glow(c, 'rgba(220,235,255,0.7)', w * 0.012, () => {
    c.strokeStyle = 'rgba(225,235,245,0.85)';
    c.lineWidth = w * 0.012;
    outline();
    c.stroke();
  });
  // lip and cork
  c.fillStyle = 'rgba(230,240,250,0.9)';
  c.fillRect(cx - neckW * 1.25, neckTop - h * 0.012, neckW * 2.5, h * 0.018);
  c.fillStyle = '#6A4A2C';
  c.fillRect(cx - neckW * 0.9, neckTop - h * 0.07, neckW * 1.8, h * 0.06);
  c.fillStyle = 'rgba(255,220,170,0.35)';
  c.fillRect(cx - neckW * 0.9, neckTop - h * 0.07, neckW * 0.4, h * 0.06);
  // hard highlights: a long curved glint on the left of the bulb, a dot on the right, one down the neck
  c.strokeStyle = 'rgba(255,255,255,0.9)';
  c.lineWidth = w * 0.02;
  c.beginPath();
  c.arc(cx, bulbY, R * 0.82, Math.PI * 1.02, Math.PI * 1.32);
  c.stroke();
  c.lineWidth = w * 0.012;
  c.beginPath();
  c.moveTo(cx - neckW * 0.55, neckTop + h * 0.04);
  c.lineTo(cx - neckW * 0.55, neckTop + h * 0.2);
  c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.beginPath();
  c.arc(cx + R * 0.56, bulbY - R * 0.42, w * 0.018, 0, Math.PI * 2);
  c.fill();
}

/** The Homunculus: a ball of black smoke with ragged wisps. */
function drawDwarf(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  radial(c, cx, cy, w * 0.5, [
    [0, 'rgba(5,3,4,1)'],
    [0.62, 'rgba(8,4,6,1)'],
    [0.8, 'rgba(20,6,8,0.6)'],
    [1, 'rgba(20,6,8,0)'],
  ]);
  c.fillStyle = INK;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const r = w * (0.3 + (i % 3) * 0.04);
    c.beginPath();
    c.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, w * 0.09, w * 0.05, a, 0, Math.PI * 2);
    c.fill();
  }
}

/** One eye: a white almond with a red iris and a black pupil (`slit` for the shadow's cat-like eyes). */
function drawEye(c: CanvasRenderingContext2D, w: number, h: number, slit = false): void {
  const cx = w / 2;
  const cy = h / 2;
  glow(c, RED_HOT, w * 0.08, () => {
    c.fillStyle = '#FFF6EC';
    c.beginPath();
    c.moveTo(w * 0.04, cy);
    c.quadraticCurveTo(cx, h * (slit ? 0.0 : -0.12), w * 0.96, cy);
    c.quadraticCurveTo(cx, h * (slit ? 1.0 : 1.12), w * 0.04, cy);
    c.fill();
  });
  c.save();
  c.beginPath();
  c.moveTo(w * 0.04, cy);
  c.quadraticCurveTo(cx, h * (slit ? 0.0 : -0.12), w * 0.96, cy);
  c.quadraticCurveTo(cx, h * (slit ? 1.0 : 1.12), w * 0.04, cy);
  c.clip();
  radial(c, cx, cy, h * 0.42, [
    [0, '#FF6A50'],
    [0.6, RED],
    [1, '#5A0408'],
  ]);
  c.fillStyle = '#000000';
  c.beginPath();
  if (slit) c.ellipse(cx, cy, w * 0.035, h * 0.36, 0, 0, Math.PI * 2);
  else c.arc(cx, cy, h * 0.17, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.9)';
  c.beginPath();
  c.arc(cx - h * 0.12, cy - h * 0.12, h * 0.06, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** A grin: a black crescent with a row of white teeth, wide and pleased. */
function drawGrin(c: CanvasRenderingContext2D, w: number, h: number): void {
  const mouth = (): void => {
    c.beginPath();
    c.moveTo(w * 0.03, h * 0.18);
    c.quadraticCurveTo(w * 0.5, h * 0.48, w * 0.97, h * 0.18);
    c.quadraticCurveTo(w * 0.5, h * 1.08, w * 0.03, h * 0.18);
  };
  glow(c, 'rgba(255,60,40,0.8)', w * 0.03, () => {
    c.fillStyle = '#1A0204';
    mouth();
    c.fill();
  });
  c.save();
  mouth();
  c.clip();
  c.fillStyle = '#F6EEE2';
  const n = 9;
  for (let i = 0; i < n; i++) {
    const x0 = w * (0.06 + (i / n) * 0.88);
    const x1 = w * (0.06 + ((i + 1) / n) * 0.88);
    const top = h * (0.18 + 0.28 * Math.sin((i + 0.5) / n * Math.PI) * 0.7);
    c.beginPath();
    c.moveTo(x0 + w * 0.006, top);
    c.lineTo(x1 - w * 0.006, top);
    c.lineTo((x0 + x1) / 2, top + h * 0.22);
    c.closePath();
    c.fill();
    c.beginPath();
    const bot = h * (0.58 + 0.25 * Math.sin((i + 0.5) / n * Math.PI));
    c.moveTo(x0 + w * 0.006, bot + h * 0.2);
    c.lineTo(x1 - w * 0.006, bot + h * 0.2);
    c.lineTo((x0 + x1) / 2, bot);
    c.closePath();
    c.fill();
  }
  c.restore();
  c.strokeStyle = '#FFE8D8';
  c.lineWidth = w * 0.01;
  mouth();
  c.stroke();
}

/**
 * The nationwide transmutation circle: a double ring of runes, the seven-pointed web joining the blood crests on
 * the rim, a hexagram, and at its heart the ouroboros (the snake biting its tail) around the Flamel cross with its
 * wings — the mark of the homunculi. Drawn white: the shader tints it and draws it on, stroke by stroke.
 */
function drawCircle(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  const R = w * 0.48;
  c.strokeStyle = '#FFFFFF';
  c.fillStyle = '#FFFFFF';
  const ring = (r: number, lw: number): void => {
    c.lineWidth = lw;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.stroke();
  };
  ring(R, w * 0.006);
  ring(R * 0.94, w * 0.003);
  ring(R * 0.86, w * 0.004);
  // the rune band: little geometric glyphs between the two rims
  for (let i = 0; i < 56; i++) {
    const a = (i / 56) * Math.PI * 2;
    const r = R * 0.9;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    c.save();
    c.translate(x, y);
    c.rotate(a + Math.PI / 2);
    c.lineWidth = w * 0.0025;
    const s = w * 0.011;
    c.beginPath();
    switch (i % 5) {
      case 0:
        c.moveTo(-s, s);
        c.lineTo(0, -s);
        c.lineTo(s, s);
        c.closePath();
        break;
      case 1:
        c.arc(0, 0, s * 0.8, 0, Math.PI * 2);
        c.moveTo(-s, 0);
        c.lineTo(s, 0);
        break;
      case 2:
        c.moveTo(0, -s);
        c.lineTo(0, s);
        c.moveTo(-s * 0.7, -s * 0.3);
        c.lineTo(s * 0.7, -s * 0.3);
        break;
      case 3:
        c.arc(0, 0, s * 0.7, Math.PI, 0);
        c.moveTo(0, -s * 0.2);
        c.lineTo(0, s);
        break;
      default:
        c.rect(-s * 0.6, -s * 0.6, s * 1.2, s * 1.2);
    }
    c.stroke();
    c.restore();
  }
  // the blood crests on the rim, joined in a seven-pointed web
  const pts: [number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI / 2 + (i / 7) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * R * 0.86, cy + Math.sin(a) * R * 0.86]);
  }
  c.lineWidth = w * 0.004;
  c.beginPath();
  for (let i = 0; i <= 7; i++) {
    const p = pts[(i * 3) % 7]!;
    if (i === 0) c.moveTo(p[0], p[1]);
    else c.lineTo(p[0], p[1]);
  }
  c.stroke();
  for (const [x, y] of pts) {
    c.beginPath();
    c.arc(x, y, w * 0.022, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.lineWidth = w * 0.003;
    c.arc(x, y, w * 0.036, 0, Math.PI * 2);
    c.stroke();
  }
  ring(R * 0.42, w * 0.005);
  // hexagram
  c.lineWidth = w * 0.004;
  for (const off of [0, Math.PI]) {
    c.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = -Math.PI / 2 + off + (i / 3) * Math.PI * 2;
      const x = cx + Math.cos(a) * R * 0.42;
      const y = cy + Math.sin(a) * R * 0.42;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }
  // the ouroboros: a thick ring of a body with a head biting the tail
  const oR = R * 0.24;
  c.lineWidth = w * 0.02;
  c.beginPath();
  c.arc(cx, cy, oR, -Math.PI / 2 + 0.28, -Math.PI / 2 + Math.PI * 2 - 0.1);
  c.stroke();
  c.beginPath();
  c.ellipse(cx + Math.cos(-Math.PI / 2 + 0.12) * oR, cy + Math.sin(-Math.PI / 2 + 0.12) * oR, w * 0.022, w * 0.014, 0.2, 0, Math.PI * 2);
  c.fill();
  // the Flamel cross: a staff with a snake, a crown bar, and two wings
  c.lineWidth = w * 0.007;
  c.beginPath();
  c.moveTo(cx, cy - oR * 0.7);
  c.lineTo(cx, cy + oR * 0.7);
  c.moveTo(cx - oR * 0.28, cy - oR * 0.42);
  c.lineTo(cx + oR * 0.28, cy - oR * 0.42);
  c.stroke();
  c.beginPath();
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const y = cy - oR * 0.5 + t * oR * 1.1;
    const x = cx + Math.sin(t * Math.PI * 3) * oR * 0.16;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.stroke();
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(cx, cy - oR * 0.52);
    c.quadraticCurveTo(cx + s * oR * 0.5, cy - oR * 0.95, cx + s * oR * 0.62, cy - oR * 0.5);
    c.quadraticCurveTo(cx + s * oR * 0.35, cy - oR * 0.55, cx, cy - oR * 0.34);
    c.fill();
  }
}

/** The shadow on the back wall: an ink mass with tendrils reaching up and out (the eyes and mouths go on it). */
function drawShadow(c: CanvasRenderingContext2D, w: number, h: number): void {
  radial(c, w / 2, h * 0.9, w * 0.55, [
    [0, 'rgba(4,2,3,0.96)'],
    [0.7, 'rgba(6,2,3,0.85)'],
    [1, 'rgba(6,2,3,0)'],
  ]);
  c.fillStyle = 'rgba(4,2,3,0.95)';
  for (let i = 0; i < 13; i++) {
    const x0 = w * (0.06 + i * 0.07);
    const lean = (i - 6) * 0.03;
    c.beginPath();
    c.moveTo(x0 - w * 0.03, h);
    c.bezierCurveTo(x0 - w * 0.02, h * 0.6, x0 + w * (lean + 0.05), h * (0.35 - (i % 3) * 0.08), x0 + w * lean * 2, h * (0.08 + (i % 4) * 0.06));
    c.bezierCurveTo(x0 + w * (lean + 0.02), h * 0.4, x0 + w * 0.03, h * 0.7, x0 + w * 0.04, h);
    c.fill();
  }
  // a faint red rim under it all
  c.globalCompositeOperation = 'source-atop';
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(120,10,16,0.25)');
  g.addColorStop(0.5, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'source-over';
}

/** A miniature sun's corona (additive): a white-gold core bleeding into red flares. */
function drawCorona(c: CanvasRenderingContext2D, w: number, h: number): void {
  radial(c, w / 2, h / 2, w * 0.5, [
    [0, 'rgba(255,250,235,1)'],
    [0.18, 'rgba(255,230,160,0.95)'],
    [0.34, 'rgba(255,150,60,0.5)'],
    [0.6, 'rgba(200,30,20,0.18)'],
    [1, 'rgba(120,0,0,0)'],
  ]);
  c.strokeStyle = 'rgba(255,200,120,0.5)';
  c.lineWidth = w * 0.006;
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r0 = w * 0.16;
    const r1 = w * (0.3 + (i % 4) * 0.05);
    c.beginPath();
    c.moveTo(w / 2 + Math.cos(a) * r0, h / 2 + Math.sin(a) * r0);
    c.lineTo(w / 2 + Math.cos(a + 0.05) * r1, h / 2 + Math.sin(a + 0.05) * r1);
    c.stroke();
  }
}

/* ── shader meshes ────────────────────────────────────────────────────────────────────── */

/** The circle on the floor: drawn on by an angular sweep (`draw` 0 → 1), tinted, pulsing with `amp`. */
function makeCircle(fx: FxScope, size: number): { mesh: THREE.Mesh; draw: FU; amp: FU; heat: FU } {
  const tex = canvasTex({ fx }, (cc, w, h) => drawCircle(cc, w, h), 1024, 1);
  const draw = uniform(0);
  const amp = uniform(0);
  const heat = uniform(0);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const a = atan(q.y, q.x).div(Math.PI * 2).add(0.5);
  // the stroke runs around the rim and inwards at the same time, like a pen spiralling to the centre
  const front = draw.mul(1.35).sub(r.oneMinus().mul(0.35));
  const drawn = smoothstep(front.add(0.02), front.sub(0.02), a);
  const pen = smoothstep(0.05, 0.0, abs(a.sub(front))).mul(draw.lessThan(0.999).select(1.0, 0.0));
  const t = texture(tex);
  const ink = t.a;
  const shimmer = mx_noise_float(vec3(q.mul(6.0), fx.vfx.simTime.mul(1.4))).mul(0.25).add(0.85);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  mat.colorNode = mix(color(RED), color(GOLD_HOT), heat.add(pen.mul(0.8)).min(1.0)).mul(float(2.2).add(heat.mul(2.0)).add(pen.mul(4.0))).mul(shimmer);
  mat.opacityNode = ink.mul(drawn.add(pen.mul(0.6)).min(1.0)).mul(amp).add(smoothstep(1.0, 0.0, r).mul(heat).mul(0.12).mul(amp)).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(size, size)), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, draw, amp, heat };
}

/** The eclipse of the Promised Day: the sun's disc, the black moon sliding over it, a white ring and a red halo. */
function makeEclipse(fx: FxScope, size: number): { mesh: THREE.Mesh; cover: FU; amp: FU } {
  const cover = uniform(0);
  const amp = uniform(0);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const ang = atan(q.y, q.x);
  const R = 0.34;
  const sun = smoothstep(R + 0.01, R - 0.01, r);
  const moonC = vec3(cover.oneMinus().mul(0.8), cover.oneMinus().mul(0.35), 0);
  const moon = smoothstep(R + 0.012, R - 0.004, length(q.sub(moonC.xy)));
  const streams = mx_noise_float(vec3(ang.cos().mul(2.6), ang.sin().mul(2.6), r.mul(2.5).sub(fx.vfx.simTime.mul(0.5)))).mul(0.5).add(0.5);
  const corona = smoothstep(R + 0.36, R, r).mul(smoothstep(R - 0.02, R + 0.01, r)).mul(streams.mul(0.9).add(0.15)).mul(cover);
  const ring = smoothstep(0.035, 0.0, abs(r.sub(R + 0.004))).mul(cover);
  const halo = smoothstep(1.0, R, r).mul(0.4);
  const lit = sun.mul(moon.oneMinus());
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  mat.colorNode = color(GOLD_HOT)
    .mul(lit.mul(2.4).add(ring.mul(3.0)).add(corona.mul(2.0)))
    .add(color('#B0101C').mul(halo.mul(cover).mul(1.6)))
    .add(color('#FFD8A0').mul(halo.mul(cover.oneMinus())));
  mat.opacityNode = lit.add(ring).add(corona).add(halo).add(moon.mul(sun.max(cover))).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(size, size)), mat));
  mesh.renderOrder = -4;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, cover, amp };
}

/** The miniature sun: a boiling sphere of white-gold plasma (granulation by noise, a red limb). */
function makeSun(fx: FxScope): { mesh: THREE.Mesh; inten: FU } {
  const inten = uniform(0);
  const p = positionLocal.normalize();
  const t = fx.vfx.simTime;
  const n1 = mx_noise_float(p.mul(4.0).add(vec3(t.mul(0.9), t.mul(-0.6), t.mul(0.4))));
  const n2 = mx_noise_float(p.mul(11.0).add(vec3(t.mul(-1.6), t.mul(1.1), 0)));
  const gran = n1.mul(0.6).add(n2.mul(0.4)).mul(0.5).add(0.5);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  mat.colorNode = mix(color('#FF5A20'), color(GOLD_HOT), smoothstep(0.35, 0.8, gran)).mul(inten);
  mat.opacityNode = float(1);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.SphereGeometry(0.5, 40, 28)), mat));
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, inten };
}

const godInTheFlask: CinematicDef = {
  id: 'god-in-the-flask',
  title: 'IL SOLE NEL PALMO // 神',
  subtitle: 'Father — conoscete il vostro posto, esseri umani.',
  owner: 'father',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();
    const sunAt = new THREE.Vector3(core.x, core.y + 0.1, core.z + 0.2);

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    // S1: the flask and the Homunculus inside it
    const flask = fx.add(new THREE.Group());
    flask.position.copy(FLASK_AT);
    flask.visible = false;
    const dwarf = plate(fx, (cc, w, h) => drawDwarf(cc, w, h), 0.4, 1, 'alpha', 256);
    dwarf.mesh.position.set(0, -0.11, -0.004);
    flask.add(dwarf.mesh);
    const bigEye = plate(fx, (cc, w, h) => drawEye(cc, w, h), 0.17, 0.55, 'alpha', 256);
    bigEye.mesh.position.set(0, -0.07, 0.002);
    bigEye.mesh.scale.y = 0.05;
    bigEye.mesh.renderOrder = 31;
    flask.add(bigEye.mesh);
    const grin = plate(fx, (cc, w, h) => drawGrin(cc, w, h), 0.2, 0.42, 'alpha', 256);
    grin.mesh.position.set(0, -0.19, 0.002);
    grin.mesh.scale.set(0.3, 0.05, 1);
    grin.mesh.renderOrder = 31;
    flask.add(grin.mesh);
    const glass = plate(fx, (cc, w, h) => drawFlask(cc, w, h), 0.62, 1.3, 'alpha', 512);
    glass.mesh.position.set(0, 0.0, 0.006);
    glass.mesh.renderOrder = 32;
    flask.add(glass.mesh);

    // S2: the nationwide circle on the floor around the pedestal
    const circle = makeCircle(fx, 9.6);
    circle.mesh.position.set(disc.x, 0.06, disc.z + 0.3);

    // S3: the eclipse and the shadow full of eyes on the back wall
    const eclipse = makeEclipse(fx, 3.4);
    eclipse.mesh.position.copy(SUN_AT);
    const shadow = plate(fx, (cc, w, h) => drawShadow(cc, w, h), 11, 0.5, 'alpha', 1024);
    fx.add(shadow.mesh);
    shadow.mesh.position.set(0, 3.0, -3.8);
    shadow.mesh.renderOrder = -3;
    shadow.mesh.visible = false;
    const eyeTex = canvasTex({ fx }, (cc, w, h) => drawEye(cc, w, h, true), 256, 0.5);
    const eyeMat = spriteMat({ fx }, eyeTex, { blend: 'alpha', opacity: 1 });
    const eyeGeo = fx.track(new THREE.PlaneGeometry(0.62, 0.31));
    const grinTex = canvasTex({ fx }, (cc, w, h) => drawGrin(cc, w, h), 256, 0.42);
    const grinMat = spriteMat({ fx }, grinTex, { blend: 'alpha', opacity: 1 });
    const grinGeo = fx.track(new THREE.PlaneGeometry(1.1, 0.46));
    // pairs of eyes, single eyes and grins scattered over the shadow, each with its own wake-up time
    const EYES: readonly (readonly [number, number, number, number])[] = [
      // x, y, scale, rotation
      [-3.4, 3.4, 1.0, 0.1],
      [-2.75, 3.45, 1.0, -0.06],
      [2.5, 3.0, 1.2, -0.12],
      [3.2, 3.1, 1.2, 0.08],
      [-1.4, 4.7, 0.7, 0.2],
      [-0.9, 4.75, 0.7, -0.1],
      [1.2, 4.4, 0.8, -0.15],
      [1.75, 4.48, 0.8, 0.12],
      [-4.4, 2.2, 0.9, 0],
      [4.5, 4.4, 0.7, 0.3],
      [0.1, 2.25, 1.5, 0],
      [-2.2, 1.9, 0.75, 0.2],
    ];
    const eyes = EYES.map(([x, y, s, r], i) => {
      const m = fx.add(new THREE.Mesh(eyeGeo, eyeMat));
      m.position.set(x, y, -3.74 + (i % 3) * 0.01);
      m.rotation.z = r;
      m.scale.set(s, 0.001, 1);
      m.userData.s = s;
      m.renderOrder = -2;
      m.frustumCulled = false;
      m.visible = false;
      return m;
    });
    const GRINS: readonly (readonly [number, number, number])[] = [
      [-3.05, 2.75, 1.0],
      [2.85, 2.35, 1.1],
      [-1.15, 4.15, 0.6],
      [1.5, 3.85, 0.65],
    ];
    const grins = GRINS.map(([x, y, s]) => {
      const m = fx.add(new THREE.Mesh(grinGeo, grinMat));
      m.position.set(x, y, -3.72);
      m.scale.set(s * 0.3, 0.001, 1);
      m.userData.s = s;
      m.renderOrder = -2;
      m.frustumCulled = false;
      m.visible = false;
      return m;
    });

    // S5: the miniature sun and its corona
    const sun = makeSun(fx);
    sun.mesh.position.copy(sunAt);
    const corona = plate(fx, (cc, w, h) => drawCorona(cc, w, h), 2.2, 1, 'add', 512);
    fx.add(corona.mesh);
    corona.mesh.position.copy(sunAt);
    corona.mesh.renderOrder = 25;
    corona.mesh.visible = false;
    const camPos = new THREE.Vector3();
    fx.onUpdate((dt) => {
      // the corona always faces the camera and turns slowly
      fx.camera.getWorldPosition(camPos);
      corona.mesh.lookAt(camPos);
      corona.mesh.rotateZ(dt * 0.6);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.56, key: 0.08, duration: 0.3 });
    c.caption(0.14, { speaker: 'Il Nano nella Fiasca', line: 'Ehi, tu. Schiavo numero 23.', cps: 34, hold: 0.34 });

    // S1 — the flask in the dark: one eye opens, the grin splits, the glass rattles
    const fT: [number, number, number] = [FLASK_AT.x, FLASK_AT.y + 0.02, FLASK_AT.z];
    c.shot(0, orbit({ target: fT, yaw: -8, pitch: 4, dist: 2.05, fov: 34 }), {
      to: orbit({ target: fT, yaw: -2, pitch: 1, dist: 1.7, fov: 34 }),
      hold: T_CIRCLE,
      roll: -0.04,
      rollTo: 0.01,
    });
    tl.set(flask, { visible: true }, T_FLASK);
    tl.fromTo([glass.mat, dwarf.mat], { opacity: 0 }, { opacity: 1, duration: 0.24, immediateRender: false }, T_FLASK);
    tl.call(() => {
      fx.light([FLASK_AT.x - 0.5, FLASK_AT.y + 0.7, FLASK_AT.z + 0.9], { color: '#E8EEF8', intensity: 4, distance: 3, duration: 1.0, attack: 0.2 });
      fx.sfx('mythic_rumble', { volume: 0.25, rate: 0.6 });
      fx.sfx('mythic_glass', { volume: 0.18, rate: 1.4 });
    }, [], T_FLASK);
    // the eye: snaps open, looks left, looks at us
    tl.to(bigEye.mesh.scale, { y: 1, duration: 0.07, ease: 'power3.out' }, T_EYE);
    tl.to(bigEye.mesh.position, { x: -0.03, duration: 0.08, ease: 'power2.out' }, T_EYE + 0.1);
    tl.to(bigEye.mesh.position, { x: 0, duration: 0.06, ease: 'power2.out' }, T_EYE + 0.24);
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.3, rate: 0.55 });
      fx.light([FLASK_AT.x, FLASK_AT.y - 0.05, FLASK_AT.z + 0.25], { color: RED_HOT, intensity: 3, distance: 1.6, duration: 0.6 });
    }, [], T_EYE);
    // the grin splits wide
    tl.to(grin.mesh.scale, { x: 1, y: 1, duration: 0.1, ease: 'back.out(2)' }, T_GRIN);
    // it rattles the glass
    tl.to(flask.rotation, { z: 0.05, duration: 0.035, yoyo: true, repeat: 5, ease: 'none' }, T_RATTLE);
    tl.to(flask.position, { x: FLASK_AT.x + 0.012, duration: 0.03, yoyo: true, repeat: 5, ease: 'none' }, T_RATTLE);
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.35, rate: 1.1 });
      fx.sfx('ui_click', { volume: 0.4, rate: 0.6, delay: 0.07 });
      fx.sfx('ui_click', { volume: 0.35, rate: 0.66, delay: 0.14 });
      fx.shake(0.12);
    }, [], T_RATTLE);

    // S2 — THE NATIONWIDE CIRCLE: crane over the vault, drawn on in red light
    c.shot(T_CIRCLE, orbit({ target: [0, 0.2, disc.z + 0.3], yaw: -18, pitch: 66, dist: 10.6, fov: 48 }), {
      to: orbit({ target: [0, 0.2, disc.z + 0.3], yaw: -4, pitch: 60, dist: 9.6, fov: 48 }),
      hold: T_ECLIPSE - T_CIRCLE,
      roll: 0.05,
      rollTo: 0,
    });
    tl.set(flask, { visible: false }, T_CIRCLE);
    tl.set(circle.mesh, { visible: true }, T_CIRCLE);
    tl.set(circle.amp, { value: 1 }, T_CIRCLE);
    tl.fromTo(circle.draw, { value: 0 }, { value: 1, duration: T_CIRCLE_LIT - T_CIRCLE - 0.04, ease: 'power1.inOut', immediateRender: false }, T_CIRCLE + 0.02);
    tl.call(() => {
      fx.sfx('mythic_portal', { volume: 0.4, rate: 0.7 });
      fx.sfx('vfx_lightning', { volume: 0.22, rate: 0.7, delay: 0.12 });
      fx.light([disc.x, 1.2, disc.z + 0.3], { color: RED, intensity: 10, distance: 11, duration: 0.8, attack: 0.3 });
    }, [], T_CIRCLE);
    // ACTIVATION: the circle blazes, alchemic lightning crawls up the slabs on the table
    tl.fromTo(circle.heat, { value: 0 }, { value: 1, duration: 0.08, immediateRender: false }, T_CIRCLE_LIT);
    tl.to(circle.heat, { value: 0.25, duration: 0.4, ease: 'power2.out' }, T_CIRCLE_LIT + 0.1);
    c.stamp(T_CIRCLE + 0.16, { text: 'IL GIORNO DELLA PROMESSA', font: 'mono', x: 0.5, y: 0.83, size: 0.032, color: BONE, enter: 'wipe', hold: 0.5, out: 0.1, letterSpacing: '0.5em' });
    tl.call(() => {
      fx.sfx('mythic_thunder', { volume: 0.4, rate: 1.1 });
      fx.sfx('synergy_link', { volume: 0.3, rate: 0.6 });
      fx.flash(RED_HOT, 0.18, 0.2);
      fx.edgeGlow(RED, 0.45, 0.08);
      fx.shockwave([disc.x, 0.08, disc.z + 0.3], { color: RED_HOT, radius: 5, duration: 0.5, facing: 'y', intensity: 2.4, thickness: 0.05 });
      fx.light([disc.x, 1.6, disc.z + 0.3], { color: RED_HOT, intensity: 22, distance: 13, duration: 0.6 });
      for (const s of ctx.tableSlabs) {
        const p = s.group.position;
        fx.bolt([p.x, 0.08, p.z + 0.4], [p.x + (Math.random() - 0.5) * 0.4, p.y + 0.9, p.z], { color: RED_HOT, segments: 6, jitter: 0.12, branches: 1, duration: 0.22, width: 0.02, intensity: 3, delay: Math.random() * 0.12 });
        fx.jolt(s.group, { height: 0.05, tilt: 0.06, duration: 0.4, delay: Math.random() * 0.12 });
      }
      fx.burst({ count: 160, at: [disc.x, 0.1, disc.z + 0.3], ring: { radius: [3.9, 4.5], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.6, 1.8] }, life: [0.5, 0.9], size: [0.02, 0.05], color: [RED_HOT, '#FF8A60'], shape: 'spark', stretch: 2.5, intensity: 3 });
    }, [], T_CIRCLE_LIT);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — THE ECLIPSE: looking up, the moon slides over the sun; the shadow wakes, full of eyes
    c.shot(T_ECLIPSE, orbit({ target: [0, 4.0, -3.6], yaw: 5, pitch: -14, dist: 8.2, fov: 54 }), {
      to: orbit({ target: [0, 4.1, -3.6], yaw: -2, pitch: -12, dist: 7.4, fov: 52 }),
      hold: T_FATHER - T_ECLIPSE,
      roll: -0.05,
      rollTo: 0,
    });
    tl.to(circle.amp, { value: 0.35, duration: 0.3 }, T_ECLIPSE);
    tl.set(eclipse.mesh, { visible: true }, T_ECLIPSE);
    tl.fromTo(eclipse.amp, { value: 0 }, { value: 1, duration: 0.14, immediateRender: false }, T_ECLIPSE);
    tl.fromTo(eclipse.cover, { value: 0 }, { value: 1, duration: 0.42, ease: 'power2.inOut', immediateRender: false }, T_ECLIPSE + 0.04);
    tl.set(shadow.mesh, { visible: true }, T_ECLIPSE);
    tl.fromTo(shadow.mat, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_ECLIPSE + 0.06);
    tl.fromTo(shadow.mesh.scale, { y: 0.4 }, { y: 1, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_ECLIPSE + 0.06);
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.45, rate: 0.65 });
      fx.light(SUN_AT, { color: '#FFF0D8', intensity: 12, distance: 12, duration: 0.8, attack: 0.05 });
      fx.haze(BLOOD_SKY, 1.3, 0.6);
      fx.ambience(0.06, 0.5);
      fx.post('saturation', 0.8, 0.5);
    }, [], T_ECLIPSE);
    c.flare(T_ECLIPSE + 0.46, SUN_AT, { color: '#FFFFFF', width: 5, height: 0.35, in: 0.04, out: 0.24, peak: 0.8 });
    // the eyes snap open, one after another; the grins split
    tl.set([...eyes, ...grins], { visible: true }, T_EYES_WAKE);
    const wake = [10, 2, 3, 0, 1, 6, 7, 4, 5, 8, 9, 11];
    wake.forEach((idx, k) => {
      const m = eyes[idx]!;
      tl.to(m.scale, { y: m.userData.s as number, duration: 0.06, ease: 'power3.out' }, T_EYES_WAKE + k * 0.03);
    });
    grins.forEach((m, k) => {
      const s = m.userData.s as number;
      tl.to(m.scale, { x: s, y: s, duration: 0.1, ease: 'back.out(2)' }, T_EYES_WAKE + 0.16 + k * 0.04);
    });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.55, rate: 0.6 });
      fx.sfx('vfx_glitch', { volume: 0.25, rate: 0.5, delay: 0.1 });
      fx.edgeGlow(RED, 0.35, 0.2);
      fx.shake(0.15);
    }, [], T_EYES_WAKE);

    // S4 — FATHER: in the red haze; cut-in on his eyes; «Know your place, humans»
    c.shot(T_FATHER, orbit({ target: [0, 3.0, -2.6], yaw: -4, pitch: -6, dist: 7.6, fov: 46 }), {
      to: orbit({ target: [0, 3.15, -2.6], yaw: 2, pitch: -4, dist: 6.6, fov: 44 }),
      hold: T_SUN - T_FATHER,
      roll: 0.03,
      rollTo: 0,
      ease: 'power1.inOut',
    });
    // the shadow sinks back behind him (a few eyes stay open)
    tl.to(shadow.mat, { opacity: 0.55, duration: 0.2 }, T_FATHER);
    tl.to(eyeMat, { opacity: 0.6, duration: 0.2 }, T_FATHER);
    tl.to(grinMat, { opacity: 0, duration: 0.14 }, T_FATHER);
    tl.to(eclipse.amp, { value: 0.55, duration: 0.2 }, T_FATHER);
    const app = c.apparition(T_FATHER, {
      look: 'duotone',
      colorA: '#140204',
      colorB: BONE,
      at: [0, 3.1, -3.62],
      height: 5.0,
      from: 'down',
      in: 0.42,
      hold: 0.5,
      out: 0.14,
      intensity: 1.25,
    });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_star', { volume: 0.55, rate: 0.7 });
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.5 });
      fx.light([0, 3.2, -2.8], { color: RED, intensity: 9, distance: 9, duration: 1.0, attack: 0.25 });
      fx.haze(RED, 1.1, 0.5);
    }, [], T_FATHER);
    c.caption(T_PLACE, { speaker: 'Father', line: 'Conoscete il vostro posto, esseri umani.', cps: 40, hold: 0.3 });
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'right',
      y: 0.66,
      height: 0.22,
      window: 0.4,
      windowX: 0.58,
      label: 'お父様',
      labelFont: 'cjk',
      sublabel: 'otōsama · il padre',
      colorA: '#1A0306',
      colorB: GOLD,
      in: 0.1,
      hold: 0.34,
      out: 0.1,
      seed: 23,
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
          height: '30px',
          marginLeft: '-23px',
          marginTop: '-15px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.95) 0%, rgba(255,70,60,0.75) 30%, rgba(200,0,20,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.2, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0.45, scale: 1, duration: 0.22 }, T_CUTIN + 0.22);
    }
    c.ramp(T_CUTIN + 0.16, 0.35, { in: 0.05, hold: 0.2, out: 0.12 });
    tl.call(() => {
      fx.sfx('sudden_death', { volume: 0.35, rate: 0.75 });
      fx.post('saturation', 0.5, 0.3);
      fx.edgeGlow(RED_HOT, 0.4, 0.06);
    }, [], T_CUTIN + 0.12);

    // S5 — THE SUN IN HIS PALM: God is swallowed; a star is born over the pedestal, crushed, and detonates
    c.shot(T_SUN, orbit({ target: [sunAt.x, sunAt.y + 0.1, sunAt.z], yaw: 16, pitch: -9, dist: 3.6, fov: 50 }), {
      to: orbit({ target: [sunAt.x, sunAt.y + 0.05, sunAt.z], yaw: 8, pitch: -6, dist: 2.9, fov: 48 }),
      hold: T_HERO_CUT - T_SUN,
      roll: -0.06,
      rollTo: 0.02,
    });
    tl.to(app.reveal, { value: 0, duration: 0.12, ease: 'power2.in' }, T_SUN);
    tl.to([shadow.mat, eyeMat], { opacity: 0, duration: 0.2 }, T_SUN);
    tl.set([shadow.mesh, ...eyes, ...grins], { visible: false }, T_SUN + 0.22);
    tl.to(eclipse.amp, { value: 0, duration: 0.3 }, T_SUN);
    tl.set(eclipse.mesh, { visible: false }, T_SUN + 0.32);
    tl.call(() => {
      // God descends: a shaft of gold from above, the vault's light spiralling into one point
      fx.beam([sunAt.x, sunAt.y + 4.5, sunAt.z - 1.2], sunAt, { color: GOLD, width: 0.12, duration: 0.5, intensity: 4, attack: 0.08 });
      fx.burst({ count: 220, at: sunAt, ring: { radius: [1.4, 2.2], axis: 'z' }, velocity: { radial: [-3.4, -2.4], swirl: [2, 3] }, life: [0.42, 0.55], size: [0.02, 0.05], color: [GOLD, GOLD_HOT, '#FF8A50'], shape: 'spark', stretch: 2, intensity: 3, drag: 0.4 });
      fx.sfx('mythic_charge', { volume: 0.5, rate: 0.85 });
      fx.sfx('vfx_cosmic', { volume: 0.35, rate: 0.7 });
      fx.light(sunAt, { color: GOLD, intensity: 6, distance: 6, duration: 0.5, attack: 0.2 });
    }, [], T_SUN);
    // the star is born
    tl.set([sun.mesh, corona.mesh], { visible: true }, T_SUN_BORN);
    tl.fromTo(sun.mesh.scale, { x: 0.02, y: 0.02, z: 0.02 }, { x: 0.62, y: 0.62, z: 0.62, duration: 0.22, ease: 'back.out(1.6)', immediateRender: false }, T_SUN_BORN);
    tl.fromTo(sun.inten, { value: 0 }, { value: 2.6, duration: 0.12, immediateRender: false }, T_SUN_BORN);
    tl.fromTo(corona.mesh.scale, { x: 0.05, y: 0.05 }, { x: 1, y: 1, duration: 0.24, ease: 'power3.out', immediateRender: false }, T_SUN_BORN);
    tl.fromTo(corona.mat, { opacity: 0 }, { opacity: 0.9, duration: 0.12, immediateRender: false }, T_SUN_BORN);
    c.stamp(T_SUN_BORN + 0.04, { text: '神', font: 'cjk', x: 0.22, y: 0.42, size: 0.3, color: GOLD_HOT, enter: 'slam', hold: 0.28, out: 0.1 });
    tl.call(() => {
      fx.sfx('mythic_star', { volume: 0.7, rate: 0.8 });
      fx.sfx('mythic_explosion', { volume: 0.3, rate: 1.3 });
      fx.flash(GOLD_HOT, 0.22, 0.2);
      fx.light(sunAt, { color: GOLD_HOT, intensity: 26, distance: 10, duration: 0.5 });
      fx.post('saturation', 1.05, 0.3);
      fx.shock(sunAt, { strength: 0.04, duration: 0.4, radius: 0.8 });
      fx.burst({ count: 90, at: sunAt, spread: 0.2, velocity: { radial: [1.5, 3.4] }, life: [0.3, 0.6], size: [0.02, 0.05], color: [GOLD_HOT, '#FF9A50'], shape: 'ember', intensity: 3, drag: 1.5 });
    }, [], T_SUN_BORN);
    // he closes his hand: it implodes…
    tl.to(sun.mesh.scale, { x: 0.12, y: 0.12, z: 0.12, duration: 0.1, ease: 'power3.in' }, T_CLOSE);
    tl.to(corona.mesh.scale, { x: 0.25, y: 0.25, duration: 0.1, ease: 'power3.in' }, T_CLOSE);
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.4, rate: 1.4 });
    }, [], T_CLOSE);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // …and detonates: the slab is forged out of the dying star
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { offset: [0, 0.1, 0.25], scale: 0.2, rot: [0, 0.6, 0], duration: 0.42, ease: 'back.out(1.4)' });
    tl.to(sun.mesh.scale, { x: 1.4, y: 1.4, z: 1.4, duration: 0.18, ease: 'power2.out' }, T_FORM);
    tl.to(sun.inten, { value: 0, duration: 0.24, ease: 'power2.in' }, T_FORM);
    tl.to(corona.mesh.scale, { x: 2.4, y: 2.4, duration: 0.3, ease: 'power2.out' }, T_FORM);
    tl.to(corona.mat, { opacity: 0, duration: 0.3, ease: 'power1.in' }, T_FORM);
    tl.set([sun.mesh, corona.mesh], { visible: false }, T_FORM + 0.34);
    c.lightsUp(T_FORM, { ambience: 0.18, exposure: 0.86, key: 1.05, duration: 0.4 });
    c.tableQuake(T_FORM + 0.02, { height: 0.18, tilt: 0.14, duration: 0.55, stagger: 0.02 });
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.55, rate: 0.8 });
      fx.sfx('card_place', { volume: 0.5, rate: 0.75, delay: 0.1 });
      fx.flash(GOLD_HOT, 0.28, 0.24);
      fx.hitStop(0.05, 0.06);
      fx.shake(0.4);
      fx.shockwave([disc.x, disc.y + 0.02, disc.z], { color: GOLD, radius: 4, duration: 0.6, facing: 'y', intensity: 2.4 });
      fx.shockwave(sunAt, { color: RED_HOT, radius: 3, duration: 0.45, facing: 'camera', intensity: 2, thickness: 0.05 });
      fx.light(core, { color: GOLD_HOT, intensity: 14, duration: 0.5 });
      fx.burst({ count: 160, at: sunAt, spread: 0.15, velocity: { radial: [2.5, 6] }, life: [0.4, 0.8], size: [0.02, 0.05], color: [GOLD_HOT, GOLD, RED_HOT], shape: 'spark', stretch: 3, intensity: 3, drag: 1.2 });
      fx.key({ color: '#FFE8C8', angle: 0.24, duration: 0.4 });
      fx.haze('#2A0608', 0.7, 0.6);
      fx.post('saturation', 1.0, 0.4);
    }, [], T_FORM);
    tl.to(circle.heat, { value: 0.8, duration: 0.06 }, T_FORM);
    tl.to(circle.heat, { value: 0, duration: 0.6 }, T_FORM + 0.1);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.2, pitch: -12, yaw: -10, fov: 48 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -7, yaw: -3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    c.heroFrame(T_HERO, { color: '#E89060', flareColor: '#FFE4C0', flash: 0.05 });
    // the circle's ember dies on the floor; red-gold sparks drift up through the light
    tl.to(circle.amp, { value: 0, duration: 0.8 }, T_HERO + 0.3);
    tl.set(circle.mesh, { visible: false }, T_HERO + 1.12);
    tl.call(() => {
      fx.stream({ rate: 30, duration: 0.9, count: 0, at: [disc.x, 0.4, disc.z + 0.4], spread: [2.4, 0.2, 1.4], velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.8] }, life: [0.8, 1.2], size: [0.015, 0.03], color: [RED_HOT, GOLD], shape: 'ember', gravity: -0.2, intensity: 2.2 });
    }, [], T_HERO);

    // the red eyes glint on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.28, size: 0.12, endScale: 0.2, color: '#FFD0C8', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.22, size: 0.05, endScale: 2.2, color: RED_HOT, shape: 'ring', intensity: 2 });
      }
      fx.light(ep, { color: RED_HOT, intensity: 4, distance: 2.5, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.8 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default godInTheFlask;
