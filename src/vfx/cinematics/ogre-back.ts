import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash } from '../choreo';
import { canvasTex, spriteMat } from '../signatures/kit';
import { cutscene, SHOT, orbit, el, overlayRoot, BAR, OVERLAY_FONTS, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  LA SCHIENA DELL'ORCO // 地上最強 — Yujiro Hanma (Baki)                ~5.95 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.35 s for the slow-motion and the hit-stops)
 *
 *  Yujiro is not a man, he is a natural disaster with a smirk: earthquakes, lightning and superpowers are
 *  inconveniences to him. The cutscene treats the vault like the world treats Yujiro — it shakes, it strikes, it
 *  signs treaties — and he answers every catastrophe with the same predator's grin.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.10  WIDE, low, handheld · THE EARTHQUAKE. The vault is shaking: every slab on the table rattles,
 *                grit sifts down from the ceiling, a deep rumble. A SEISMOGRAPH (top-right HUD) scrawls a wild
 *                trace and its magnitude keeps climbing. Caption: «Sono la creatura più forte della Terra.»
 *                (地上最強の生物).
 *  S2 1.10–1.95  LOOKING UP into a storm · THE LIGHTNING. The haze turns to storm clouds' blue; Yujiro's face
 *                looms in the dark (duotone), grinning, and two bolts strike him square on the head — flash, white
 *                frame… and a fighting-game damage number pops off him: «0». Nothing. He keeps grinning.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.95–2.95  LOW, frontal, pushing up · THE OGRE'S BACK. He turns: a gigantic back towers behind the pedestal,
 *                every muscle carved, and the muscles ARE a face — the brow, the eyes on the shoulder blades, the
 *                fangs of the lats: the Oni. It flexes (the face snarls), its eyes ignite red, «鬼» slams in, manga
 *                focus lines. CUT-IN on the smirk: «鬼の背中» — la schiena dell'Orco.
 *  S4 2.95–3.65  LOW over the table · THE PUNCH. A single punch into the floor (fist-impact on the pedestal, crater,
 *                shockwave, SPEED RAMP 0.3×)… and the earthquake STOPS: the table freezes dead, the seismograph
 *                flatlines «0,0 · FERMATO», sudden silence. «地上最強» stamped across the frame.
 *
 *  III · HERO FRAME
 *  S5 3.65–4.15  TOP-DOWN crane · THE TREATY. A document slides onto the table in front of the pedestal: «TRATTATO
 *                DI AMICIZIA — Gli Stati Uniti d'America e Yujiro Hanma», signed; a red seal slams on it: «RATIFICATO».
 *  S6 4.15–5.95  LOW HERO → mythic pose. The slab drops onto the pedestal like a body slam, HERO FRAME + title at
 *                4.55; on the slab the predator's eyes catch a red glint. settle 5.72 → 5.95.
 *
 *  Source nods: the Ogre's back (鬼の背中, the demon face in the back muscles) · «the strongest creature on Earth»
 *  (地上最強の生物) · the earthquake he stopped with one punch to the ground · the lightning that hit him for no
 *  effect · the friendship treaty the USA signed with one man · the predator's grin.
 */

const BLOOD = '#C62828';
const RED_HOT = '#FF4A3A';
const SKIN = '#C98A62';
const STORM = '#8FB4FF';
const BOLT = '#E6F0FF';
const DUST = '#A8988A';
const DUST_DARK = '#6E6258';
const PAPER = '#EFE6D2';
const SEAL = '#B3121C';

/** Timeline beats (s). */
const T_STORM = 1.1;
const T_BOLT1 = 1.3;
const T_BOLT2 = 1.58;
const T_OGRE = 1.95;
const T_FLEX = 2.22;
const T_GRIN = 2.42;
const T_PUNCH_CUT = 2.95;
const T_PUNCH = 3.1;
const T_TREATY = 3.6;
const T_SEAL = 3.84;
const T_HERO_CUT = 4.18;
const T_LAND = 4.3;
const T_HERO = 4.55;
const T_SETTLE = 5.72;

/** Portrait calibration (public/assets/portraits/yujiro-hanma.webp, 640 × 768, a close-up of the face). */
const GRIN_FOCUS: readonly [number, number] = [0.42, 0.6];
/** The eyes on the slab face (slab-local units). */
const SLAB_EYES: readonly (readonly [number, number])[] = [
  [-0.3, -0.06],
  [0.05, 0.02],
];

/** The Ogre's back: centre and height in the haze behind the pedestal. */
const BACK_AT: readonly [number, number, number] = [0, 3.3, -3.5];
const BACK_H = 5.6;
/** The Oni's eyes on the back canvas (fractions from the top-left). */
const ONI_EYES: readonly (readonly [number, number])[] = [
  [0.36, 0.42],
  [0.64, 0.42],
];


/* ── the Ogre's back, painted on a canvas: the muscles of the back draw a demon's face ─────────────── */
function drawOgreBack(c: CanvasRenderingContext2D, w: number, h: number): void {
  const X = (f: number) => f * w;
  const Y = (f: number) => f * h;
  // the arms hanging at his sides (behind the torso, a dark gap between them and the lats)
  for (const sd of [-1, 1]) {
    const arm = new Path2D();
    const x0 = 0.5 + sd * 0.4;
    arm.moveTo(X(x0 - sd * 0.06), Y(0.3));
    arm.bezierCurveTo(X(x0 + sd * 0.1), Y(0.32), X(x0 + sd * 0.09), Y(0.6), X(x0 + sd * 0.05), Y(0.86));
    arm.lineTo(X(x0 - sd * 0.06), Y(0.88));
    arm.bezierCurveTo(X(x0 - sd * 0.08), Y(0.66), X(x0 - sd * 0.1), Y(0.45), X(x0 - sd * 0.06), Y(0.3));
    arm.closePath();
    const ga = c.createLinearGradient(X(x0 - 0.1), 0, X(x0 + 0.1), 0);
    ga.addColorStop(0, sd < 0 ? '#9A5E40' : '#4A2618');
    ga.addColorStop(1, sd < 0 ? '#4A2618' : '#9A5E40');
    c.fillStyle = ga;
    c.fill(arm);
  }
  // silhouette: neck, trapezius sloping to the deltoids, lats flaring, then the waist
  const body = new Path2D();
  body.moveTo(X(0.43), Y(0.15));
  body.lineTo(X(0.57), Y(0.15));
  body.bezierCurveTo(X(0.6), Y(0.21), X(0.72), Y(0.22), X(0.84), Y(0.25));
  body.bezierCurveTo(X(0.97), Y(0.28), X(0.98), Y(0.4), X(0.86), Y(0.43));
  body.bezierCurveTo(X(0.86), Y(0.52), X(0.8), Y(0.64), X(0.74), Y(0.76));
  body.bezierCurveTo(X(0.7), Y(0.86), X(0.69), Y(0.94), X(0.69), Y(1.0));
  body.lineTo(X(0.31), Y(1.0));
  body.bezierCurveTo(X(0.31), Y(0.94), X(0.3), Y(0.86), X(0.26), Y(0.76));
  body.bezierCurveTo(X(0.2), Y(0.64), X(0.14), Y(0.52), X(0.14), Y(0.43));
  body.bezierCurveTo(X(0.02), Y(0.4), X(0.03), Y(0.28), X(0.16), Y(0.25));
  body.bezierCurveTo(X(0.28), Y(0.22), X(0.4), Y(0.21), X(0.43), Y(0.15));
  body.closePath();
  const skin = c.createRadialGradient(X(0.42), Y(0.38), X(0.05), X(0.5), Y(0.5), X(0.6));
  skin.addColorStop(0, '#E2A47C');
  skin.addColorStop(0.55, SKIN);
  skin.addColorStop(1, '#5A2E1C');
  c.fillStyle = skin;
  c.fill(body);
  // the back of his head and the wild red mane (it reads as a man seen from behind at a glance)
  const hair = c.createRadialGradient(X(0.48), Y(0.07), X(0.01), X(0.5), Y(0.1), X(0.14));
  hair.addColorStop(0, '#C0463A');
  hair.addColorStop(0.6, '#8A1E1A');
  hair.addColorStop(1, '#3A0A08');
  c.fillStyle = hair;
  c.beginPath();
  c.ellipse(X(0.5), Y(0.085), X(0.11), Y(0.085), 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#8A1E1A';
  c.lineWidth = X(0.012);
  // the mane: spiky locks fanning out and falling onto the trapezius
  for (let i = 0; i < 13; i++) {
    const x = 0.4 + i * (0.2 / 12);
    c.lineWidth = X(0.01 + (i % 3) * 0.004);
    c.strokeStyle = i % 2 ? '#8A1E1A' : '#B03A2E';
    c.beginPath();
    c.moveTo(X(x), Y(0.08));
    c.quadraticCurveTo(X(x + (i - 6) * 0.016), Y(0.16), X(x + (i - 6) * 0.03), Y(0.22 + (i % 4) * 0.015));
    c.stroke();
  }
  c.save();
  c.clip(body);

  // muscle masses: soft highlights (traps, deltoids, shoulder blades, lats, erectors)
  const hl = (x: number, y: number, r: number, a: number) => {
    const g = c.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), X(r));
    g.addColorStop(0, `rgba(255,214,176,${a})`);
    g.addColorStop(1, 'rgba(255,214,176,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  };
  for (const [x, y, r, a] of [
    [0.3, 0.2, 0.16, 0.45],
    [0.7, 0.2, 0.16, 0.45],
    [0.1, 0.3, 0.1, 0.4],
    [0.9, 0.3, 0.1, 0.4],
    [0.36, 0.43, 0.12, 0.55],
    [0.64, 0.43, 0.12, 0.55],
    [0.24, 0.62, 0.14, 0.35],
    [0.76, 0.62, 0.14, 0.35],
    [0.45, 0.66, 0.06, 0.4],
    [0.55, 0.66, 0.06, 0.4],
  ] as const)
    hl(x, y, r, a);

  // deep ink shadows between the masses
  c.strokeStyle = 'rgba(40,14,8,0.9)';
  c.fillStyle = 'rgba(30,10,6,0.92)';
  c.lineCap = 'round';
  c.lineJoin = 'round';
  // the brow: two heavy angled ridges meeting in a furious V over the spine
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(X(0.5 + s * 0.02), Y(0.36));
    c.quadraticCurveTo(X(0.5 + s * 0.14), Y(0.27), X(0.5 + s * 0.3), Y(0.3));
    c.quadraticCurveTo(X(0.5 + s * 0.17), Y(0.31), X(0.5 + s * 0.03), Y(0.4));
    c.closePath();
    c.fill();
  }
  // the eyes: the shoulder blades, almond shapes under the brow with a dark ring
  for (const s of [-1, 1]) {
    const cx = X(0.5 + s * 0.14);
    const cy = Y(0.42);
    c.lineWidth = X(0.014);
    c.beginPath();
    c.moveTo(cx - s * X(0.1), cy + Y(0.005));
    c.quadraticCurveTo(cx, cy - Y(0.07), cx + s * X(0.09), cy - Y(0.02));
    c.quadraticCurveTo(cx + s * X(0.02), cy + Y(0.06), cx - s * X(0.1), cy + Y(0.005));
    c.stroke();
    c.beginPath();
    c.arc(cx + s * X(0.01), cy - Y(0.005), X(0.025), 0, Math.PI * 2);
    c.fill();
  }
  // the nose: the spinal erectors, two ridges flaring into nostrils
  c.lineWidth = X(0.012);
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(X(0.5 + s * 0.015), Y(0.4));
    c.bezierCurveTo(X(0.5 + s * 0.025), Y(0.48), X(0.5 + s * 0.02), Y(0.53), X(0.5 + s * 0.07), Y(0.57));
    c.stroke();
    c.beginPath();
    c.ellipse(X(0.5 + s * 0.045), Y(0.575), X(0.022), Y(0.012), s * 0.4, 0, Math.PI * 2);
    c.fill();
  }
  // the mouth: a snarl across the lower back, fangs pointing up and down
  const mouth = new Path2D();
  mouth.moveTo(X(0.22), Y(0.66));
  mouth.quadraticCurveTo(X(0.5), Y(0.6), X(0.78), Y(0.66));
  mouth.quadraticCurveTo(X(0.5), Y(0.82), X(0.22), Y(0.66));
  mouth.closePath();
  c.fill(mouth);
  c.fillStyle = '#F0D2B6';
  for (const [x, top, len] of [
    [0.3, true, 0.07],
    [0.38, true, 0.045],
    [0.62, true, 0.045],
    [0.7, true, 0.07],
    [0.35, false, 0.05],
    [0.5, false, 0.035],
    [0.65, false, 0.05],
  ] as const) {
    const yBase = top ? 0.635 + Math.abs(x - 0.5) * 0.08 : 0.735 - Math.abs(x - 0.5) * 0.25;
    c.beginPath();
    c.moveTo(X(x - 0.022), Y(yBase));
    c.lineTo(X(x + 0.022), Y(yBase));
    c.lineTo(X(x), Y(yBase + (top ? len : -len)));
    c.closePath();
    c.fill();
  }
  // muscle striations
  c.strokeStyle = 'rgba(60,22,12,0.55)';
  c.lineWidth = X(0.004);
  for (let i = 0; i < 26; i++) {
    const s = i % 2 ? 1 : -1;
    const k = (i >> 1) / 13;
    c.beginPath();
    c.moveTo(X(0.5 + s * (0.06 + k * 0.3)), Y(0.12 + k * 0.05));
    c.quadraticCurveTo(X(0.5 + s * (0.18 + k * 0.28)), Y(0.24 + k * 0.1), X(0.5 + s * (0.12 + k * 0.32)), Y(0.48 + k * 0.32));
    c.stroke();
  }
  // the spine groove under the mouth
  c.strokeStyle = 'rgba(30,10,6,0.8)';
  c.lineWidth = X(0.01);
  c.beginPath();
  c.moveTo(X(0.5), Y(0.76));
  c.lineTo(X(0.5), Y(1.0));
  c.stroke();
  c.restore();
  // rim of the silhouette
  c.strokeStyle = 'rgba(255,120,80,0.55)';
  c.lineWidth = X(0.006);
  c.stroke(body);
}

/* ── the seismograph, top-right under the letterbox ─────────────────────────────────────────────── */
interface Seismo {
  box: HTMLDivElement;
  trace: SVGPolylineElement;
  len: number;
  value: HTMLDivElement;
  state: HTMLDivElement;
}

function seismograph(fx: FxScope, quakeFrac: number): Seismo {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      right: '4.5vw',
      top: `calc(${BAR * 100}vh + 2.6vh)`,
      width: '24vw',
      opacity: '0',
      padding: '0.8vh 0.8vw',
      background: 'rgba(14,15,18,0.7)',
      border: '1px solid rgba(242,237,228,0.35)',
      fontFamily: OVERLAY_FONTS.mono,
      color: '#F2EDE4',
    },
    root,
  );
  const head = el('div', { display: 'flex', justifyContent: 'space-between', fontSize: 'clamp(7px, 0.8vw, 12px)', letterSpacing: '0.16em', marginBottom: '0.5vh' }, box);
  const l = el('div', {}, head);
  l.textContent = 'SISMOGRAFO · CAVEAU';
  const state = el('div', { color: RED_HOT }, head);
  state.textContent = '● REC';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 40');
  svg.setAttribute('preserveAspectRatio', 'none');
  Object.assign(svg.style, { width: '100%', height: '5.5vh', display: 'block' });
  box.appendChild(svg);
  const mid = document.createElementNS(NS, 'line');
  mid.setAttribute('x1', '0');
  mid.setAttribute('x2', '200');
  mid.setAttribute('y1', '20');
  mid.setAttribute('y2', '20');
  mid.setAttribute('stroke', 'rgba(242,237,228,0.18)');
  mid.setAttribute('stroke-width', '0.5');
  svg.appendChild(mid);
  // the trace: growing chaos up to the punch, then a dead flat line
  const pts: string[] = [];
  let len = 0;
  let px = 0;
  let py = 20;
  const xq = 200 * quakeFrac;
  for (let x = 0; x <= 200; x += 1.5) {
    const k = x < xq ? Math.pow(x / xq, 1.3) : 0;
    const y = 20 + (x < xq ? (Math.random() * 2 - 1) * 18 * k * (0.4 + Math.random() * 0.6) : 0);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  const trace = document.createElementNS(NS, 'polyline');
  trace.setAttribute('points', pts.join(' '));
  trace.setAttribute('fill', 'none');
  trace.setAttribute('stroke', RED_HOT);
  trace.setAttribute('stroke-width', '0.9');
  trace.setAttribute('vector-effect', 'non-scaling-stroke');
  trace.style.strokeDasharray = `${len}`;
  trace.style.strokeDashoffset = `${len}`;
  svg.appendChild(trace);
  const value = el('div', { fontSize: 'clamp(9px, 1.15vw, 17px)', letterSpacing: '0.08em', marginTop: '0.4vh' }, box);
  value.textContent = 'MAGNITUDO 0,0';
  return { box, trace, len, value, state };
}

const ogreBack: CinematicDef = {
  id: 'ogre-back',
  title: "LA SCHIENA DELL'ORCO // 地上最強",
  subtitle: 'Yujiro Hanma — La creatura più forte della Terra',
  owner: 'yujiro-hanma',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character, pedestalTop } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const tmp = new THREE.Vector3();
    const sfx = { fx };

    // Slabs on the table, with the exact pose they must return to (the quake rattles them by hand)
    const table = ctx.tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const a of table) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    /* ── build up-front (materials compile during the prelude) ─────────────────────────────────── */
    const seismo = seismograph(fx, T_PUNCH / 3.6);
    const quake = { amp: 0, mag: 0 };
    let quakeOn = true;
    // the earthquake: every table slab rattles with the quake amplitude (no allocation per frame)
    let phase = 0;
    fx.onUpdate((dt) => {
      if (!quakeOn) return;
      phase += dt * 38;
      const a = quake.amp;
      for (let i = 0; i < table.length; i++) {
        const s = table[i]!;
        const n = Math.sin(phase + i * 1.7) * Math.sin(phase * 0.63 + i * 2.9);
        s.g.position.y = s.p0.y + Math.abs(n) * 0.05 * a;
        s.g.position.x = s.p0.x + Math.sin(phase * 1.3 + i) * 0.012 * a;
        s.g.rotation.z = s.r0.z + n * 0.03 * a;
      }
    });

    // the Ogre's back (alpha sprite in the haze, facing the camera), and the Oni's eyes (additive glows)
    const backTex = canvasTex(sfx, drawOgreBack, 1024, 1);
    const backMat = spriteMat(sfx, backTex, { blend: 'alpha', opacity: 0 });
    backMat.fog = false;
    const backPivot = fx.add(new THREE.Group());
    backPivot.position.set(BACK_AT[0], BACK_AT[1], BACK_AT[2]);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(BACK_H, BACK_H), backMat);
    back.renderOrder = -2;
    back.frustumCulled = false;
    backPivot.add(back);
    const eyeTex = canvasTex(
      sfx,
      (g, w, h) => {
        const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        r.addColorStop(0, '#FFFFFF');
        r.addColorStop(0.2, '#FFD0C0');
        r.addColorStop(0.45, 'rgba(255,60,40,0.75)');
        r.addColorStop(1, 'rgba(200,20,20,0)');
        g.fillStyle = r;
        g.fillRect(0, 0, w, h);
      },
      128,
      0.5,
    );
    const eyeMat = spriteMat(sfx, eyeTex, { blend: 'add', opacity: 0 });
    for (const [ex, ey] of ONI_EYES) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), eyeMat);
      m.position.set((ex - 0.5) * BACK_H, (0.5 - ey) * BACK_H, 0.02);
      m.renderOrder = -1;
      m.frustumCulled = false;
      backPivot.add(m);
    }
    const cam = fx.camera;
    fx.onUpdate(() => backPivot.quaternion.copy(cam.quaternion));

    // the treaty, lying on the table in front of the pedestal
    const treatyTex = canvasTex(
      sfx,
      (g, w, h) => {
        g.fillStyle = PAPER;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(60,40,20,0.5)';
        g.lineWidth = 3;
        g.strokeRect(14, 14, w - 28, h - 28);
        g.fillStyle = '#2A2016';
        g.textAlign = 'center';
        g.font = `700 ${w * 0.058}px Georgia, serif`;
        g.fillText("TRATTATO D'AMICIZIA", w / 2, h * 0.16);
        g.font = `${w * 0.03}px Georgia, serif`;
        g.fillText("tra gli Stati Uniti d'America", w / 2, h * 0.25);
        g.fillText('e il Sig. Yujiro Hanma', w / 2, h * 0.31);
        g.fillStyle = 'rgba(42,32,22,0.45)';
        for (let i = 0; i < 9; i++) {
          const y = h * (0.4 + i * 0.045);
          g.fillRect(w * 0.12, y, w * (0.76 - (i % 3) * 0.08), 4);
        }
        g.font = `${w * 0.022}px Georgia, serif`;
        g.fillStyle = '#2A2016';
        g.textAlign = 'left';
        g.fillText('Il Presidente', w * 0.12, h * 0.86);
        g.fillText('Y. Hanma', w * 0.64, h * 0.86);
        // two signatures (scribbles)
        g.strokeStyle = '#1A2A6A';
        g.lineWidth = 3;
        for (const x0 of [0.12, 0.64]) {
          g.beginPath();
          g.moveTo(w * x0, h * 0.82);
          for (let k = 0; k < 9; k++) g.lineTo(w * (x0 + 0.025 * k), h * (0.8 + (k % 2 ? -0.03 : 0.02)));
          g.stroke();
        }
      },
      512,
      0.72,
    );
    const treatyMat = spriteMat(sfx, treatyTex, { blend: 'alpha', opacity: 1 });
    const treaty = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.86), treatyMat));
    treaty.rotation.set(-Math.PI / 2, 0, 0.12);
    treaty.position.set(0.15, -20, 3.2); // parked under the floor until it slides in
    treaty.renderOrder = 4;
    treaty.frustumCulled = false;
    const sealTex = canvasTex(
      sfx,
      (g, w, h) => {
        g.strokeStyle = SEAL;
        g.fillStyle = SEAL;
        g.lineWidth = w * 0.035;
        g.strokeRect(w * 0.05, h * 0.12, w * 0.9, h * 0.76);
        g.font = `900 ${w * 0.15}px "Arial Black", Impact, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('RATIFICATO', w / 2, h / 2);
        // worn ink
        g.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 160; i++) {
          g.beginPath();
          g.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 0, Math.PI * 2);
          g.fill();
        }
      },
      256,
      0.4,
    );
    const sealMat = spriteMat(sfx, sealTex, { blend: 'alpha', opacity: 0 });
    const seal = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.26), sealMat));
    seal.rotation.set(-Math.PI / 2, 0, -0.22);
    seal.position.set(1.02, 0.06, 1.12);
    seal.renderOrder = 5;
    seal.frustumCulled = false;

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.14, exposure: 0.7, key: 0.25, duration: 0.3 });
    c.caption(0.25, {
      speaker: 'Yujiro Hanma',
      line: 'Sono la creatura più forte della Terra.',
      original: '地上最強の生物',
      cps: 36,
      hold: 0.5,
    });

    // S1 — wide, low, the vault is shaking
    c.shot(0, SHOT.overTable(1, { dist: 7.4, pitch: 7, fov: 42, target: [0, 1.0, -0.6] }), {
      to: SHOT.overTable(1, { dist: 6.6, pitch: 6, fov: 42, target: [0, 1.0, -0.6] }),
      hold: T_STORM,
      roll: -0.03,
      rollTo: 0.04,
    });
    tl.fromTo(quake, { amp: 0, mag: 0 }, { amp: 1, mag: 7.9, duration: T_PUNCH, ease: 'power1.in', immediateRender: false }, 0);
    tl.fromTo(seismo.box, { opacity: 0, x: 14 }, { opacity: 1, x: 0, duration: 0.18, ease: 'power2.out', immediateRender: false }, 0.12);
    tl.fromTo(seismo.trace, { strokeDashoffset: seismo.len }, { strokeDashoffset: 0, duration: 3.6, ease: 'none', immediateRender: false }, 0.05);
    tl.to({}, {
      duration: T_PUNCH,
      onUpdate: () => {
        seismo.value.textContent = `MAGNITUDO ${quake.mag.toFixed(1).replace('.', ',')}`;
      },
    }, 0);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.55, rate: 0.7 });
      fx.stream({
        rate: 50,
        duration: 2.9,
        count: 0,
        at: [0, 7, -0.8],
        spread: [7, 0.3, 3],
        velocity: { dir: [0, -1, 0], cone: 0.2, speed: [1, 2] },
        life: [0.8, 1.2],
        size: [0.02, 0.05],
        color: [DUST, DUST_DARK],
        gravity: 3,
        shape: 'shard',
        spin: [-6, 6],
        blend: 'alpha',
        intensity: 0.8,
      });
    }, [], 0.05);
    for (const ts of [0.3, 0.6, 0.9, 1.5, 2.0, 2.5]) tl.call(() => fx.shake(0.08 + ts * 0.05), [], ts);
    tl.call(() => fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.85 }), [], 1.6);

    // S2 — looking up into a storm: the lightning strikes him, for nothing
    c.shot(T_STORM, orbit({ target: [0, 4.4, -2.4], yaw: 6, pitch: -14, dist: 7.4, fov: 48 }), {
      to: orbit({ target: [0, 4.3, -2.4], yaw: -2, pitch: -12, dist: 6.6, fov: 48 }),
      hold: T_OGRE - T_STORM,
      roll: 0.05,
      rollTo: 0.02,
    });
    const face = c.apparition(T_STORM + 0.02, {
      look: 'duotone',
      colorA: '#05060C',
      colorB: '#BFA88E',
      at: [0, 3.9, -3.8],
      height: 5.4,
      from: 'center',
      in: 0.25,
      hold: 0.5,
      out: 0.12,
      intensity: 1.1,
      feather: 1,
    });
    tl.call(() => {
      fx.haze(STORM, 0.6, 1);
      fx.ambience(0.08, 0.2);
      fx.key({ color: STORM, intensity: 0.4, duration: 0.2 });
    }, [], T_STORM);
    for (const [tb, x] of [
      [T_BOLT1, -0.4],
      [T_BOLT2, 0.5],
    ] as const) {
      tl.call(() => {
        fx.bolt([x * 4, 16, -3.6], [x * 0.4, 5.6, -3.7], { color: BOLT, segments: 14, jitter: 0.12, branches: 3, duration: 0.22, width: 0.07, intensity: 6 });
        fx.sfx('mythic_thunder', { volume: 0.6, rate: 0.95 + x * 0.1 });
        fx.sfx('vfx_lightning', { volume: 0.4, rate: 1 });
        fx.flash(BOLT, 0.16, 0.1);
        fx.light([0, 6, -3.2], { color: BOLT, intensity: 18, distance: 12, duration: 0.16 });
        fx.shake(0.25);
        fx.burst({ count: 40, at: [x * 0.4, 5.6, -3.6], spread: 0.2, velocity: { radial: [2, 6] }, life: [0.2, 0.4], size: [0.02, 0.05], color: [BOLT, STORM, '#FFFFFF'], drag: 2, shape: 'spark', stretch: 0.05, intensity: 3.6 });
      }, [], tb);
      tl.to(face.negative, { value: 1, duration: 0.01 }, tb);
      tl.to(face.negative, { value: 0, duration: 0.05 }, tb + 0.03);
    }
    // a fighting-game damage number pops off him: zero
    c.stamp(T_BOLT1 + 0.08, { text: '0', font: 'display', x: 0.62, y: 0.36, size: 0.16, color: '#FFFFFF', enter: 'pop', hold: 0.3, out: 0.12 });
    c.stamp(T_BOLT2 + 0.08, { text: '0', font: 'display', x: 0.4, y: 0.3, size: 0.13, color: '#FFFFFF', enter: 'pop', hold: 0.18, out: 0.1 });
    c.stamp(T_BOLT2 + 0.12, { text: 'nessun effetto', font: 'mono', x: 0.62, y: 0.47, size: 0.03, color: STORM, enter: 'fade', hold: 0.18, out: 0.08 });

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — low, frontal, pushing up: the Ogre's back
    c.shot(T_OGRE, orbit({ target: [0, 3.1, -2.0], yaw: 0, pitch: -6, dist: 8.2, fov: 50 }), {
      to: orbit({ target: [0, 3.3, -2.0], yaw: 0, pitch: -9, dist: 7.2, fov: 50 }),
      hold: T_PUNCH_CUT - T_OGRE,
      roll: -0.02,
      rollTo: 0.03,
    });
    tl.fromTo(backMat, { opacity: 0 }, { opacity: 1, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_OGRE);
    tl.fromTo(backPivot.scale, { x: 0.92, y: 0.92, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_OGRE);
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.6 });
      fx.key({ color: BLOOD, intensity: 0.9, angle: 0.5, duration: 0.15 });
      fx.haze(BLOOD, 1.1, 1);
      fx.ambience(0.12, 0.2);
      fx.light([0, 3.6, -1.8], { color: '#FF8A60', intensity: 18, distance: 9, duration: 1.0, attack: 0.15 });
    }, [], T_OGRE);
    // THE FLEX: the back swells, the demon snarls, its eyes ignite
    tl.to(backPivot.scale, { x: 1.07, y: 1.04, duration: 0.08, ease: 'power3.out' }, T_FLEX);
    tl.to(backPivot.scale, { x: 1.03, y: 1.02, duration: 0.3, ease: 'power2.out' }, T_FLEX + 0.08);
    tl.fromTo(eyeMat, { opacity: 0 }, { opacity: 1, duration: 0.05, immediateRender: false }, T_FLEX);
    tl.to(eyeMat, { opacity: 0.75, duration: 0.15, yoyo: true, repeat: 3, ease: 'sine.inOut' }, T_FLEX + 0.06);
    c.stamp(T_FLEX + 0.02, { text: '鬼', font: 'cjk', x: 0.78, y: 0.4, size: 0.34, color: RED_HOT, enter: 'slam', hold: 0.34, out: 0.12 });
    c.focusLines(T_FLEX, { color: '#FFD9CC', inner: 0.38, density: 1, opacity: 0.45, in: 0.04, hold: 0.5, out: 0.15 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_impact', { volume: 0.9, rate: 0.85 });
      fx.sfx('vfx_aura', { volume: 0.4, rate: 0.6 });
      fx.edgeGlow(BLOOD, 0.5, 0.1);
      fx.shake(0.3);
      fx.fov(4);
      for (const [ex, ey] of ONI_EYES) {
        tmp.set((ex - 0.5) * BACK_H, (0.5 - ey) * BACK_H, 0.1).applyMatrix4(backPivot.matrixWorld);
        fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.9, endScale: 0.4, color: RED_HOT, shape: 'star', intensity: 4, spin: 2 });
      }
      fx.burst({ count: 60, at: [0, 3.0, -3.3], spread: [2.4, 2.2, 0.3], velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.5, 1.5] }, life: [0.5, 0.8], size: [0.25, 0.5], endScale: 2, color: ['#5A1A14', '#2A0C0A'], shape: 'smoke', blend: 'alpha', intensity: 0.5 });
    }, [], T_FLEX);
    const grin = c.cutIn(T_GRIN, {
      focus: GRIN_FOCUS,
      zoom: 0.4,
      from: 'right',
      y: 0.74,
      height: 0.22,
      window: 0.42,
      windowX: 0.62,
      label: '鬼の背中',
      labelFont: 'cjk',
      sublabel: "oni no senaka · la schiena dell'orco",
      colorA: '#2A0808',
      colorB: BLOOD,
      in: 0.1,
      hold: 0.3,
      out: 0.1,
      seed: 9,
    });
    grin.art.style.filter = 'contrast(1.15) saturate(1.1)';
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.75 }), [], T_GRIN);
    tl.to(backMat, { opacity: 0, duration: 0.14, ease: 'power2.in' }, T_PUNCH_CUT - 0.06);
    tl.to(eyeMat, { opacity: 0, duration: 0.1 }, T_PUNCH_CUT - 0.06);

    // S4 — low over the table: ONE punch into the floor, and the quake stops
    c.shot(T_PUNCH_CUT, orbit({ target: [pedestalTop.x, 0.5, pedestalTop.z], yaw: -30, pitch: 10, dist: 4.6, fov: 44 }), {
      to: orbit({ target: [pedestalTop.x, 0.55, pedestalTop.z], yaw: -24, pitch: 8, dist: 4.0, fov: 44 }),
      hold: T_TREATY - T_PUNCH_CUT,
      roll: 0.06,
      rollTo: 0.02,
    });
    c.ramp(T_PUNCH, 0.3, { in: 0.03, hold: 0.18, out: 0.14 });
    tl.call(() => {
      const p = pedestalTop;
      quakeOn = false;
      for (const a of table) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
      fx.sfx('mythic_punch', { volume: 0.85, rate: 0.75 });
      fx.sfx('clash_hit', { volume: 0.5, rate: 0.6, delay: 0.02 });
      fx.flash('#FFF1E6', 0.3, 0.16);
      fx.hitStop(0.1, 0.04);
      fx.shake(0.55);
      fx.shock([p.x, p.y + 0.1, p.z], { strength: 0.05, duration: 0.5, radius: 1 });
      fx.crack([p.x, p.y + 0.015, p.z], { color: BLOOD, radius: 2.0, duration: 0.85, intensity: 3.5, scale: 2.6 });
      fx.shockwave([p.x, p.y + 0.02, p.z], { color: '#FFE2D2', radius: 5.5, duration: 0.5, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.shockwave([p.x, 0.04, p.z], { color: BLOOD, radius: 10, duration: 0.8, facing: 'y', intensity: 1.4, thickness: 0.02, delay: 0.04 });
      fx.light([p.x, p.y + 0.4, p.z], { color: '#FFD0B8', intensity: 26, distance: 8, duration: 0.4 });
      fx.burst({ count: 90, at: [p.x, p.y + 0.05, p.z], ring: { radius: [0.2, 0.7], axis: 'y' }, velocity: { radial: [3, 7], dir: [0, 1, 0], cone: 0.8, speed: [1, 3] }, life: [0.4, 0.8], size: [0.04, 0.1], color: [DUST, DUST_DARK, '#C9B8A6'], gravity: 6, shape: 'shard', spin: [-10, 10], blend: 'alpha', intensity: 1 });
      fx.burst({ count: 18, at: [p.x, p.y + 0.1, p.z], ring: { radius: [0.5, 1.2], axis: 'y' }, velocity: { radial: [2, 4] }, life: [0.6, 1.0], size: [0.5, 0.9], endScale: 2.2, color: [DUST, DUST_DARK], shape: 'smoke', blend: 'alpha', intensity: 0.55 });
    }, [], T_PUNCH);
    // the seismograph flatlines
    tl.call(() => {
      seismo.value.textContent = 'MAGNITUDO 0,0 · FERMATO';
      seismo.value.style.color = RED_HOT;
      seismo.state.textContent = '■ STOP';
    }, [], T_PUNCH + 0.01);
    tl.to(seismo.box, { opacity: 0, x: 10, duration: 0.2, ease: 'power1.in' }, T_TREATY + 0.15);
    c.stamp(T_PUNCH + 0.08, { text: '地上最強', font: 'cjk', x: 0.5, y: 0.42, size: 0.2, color: '#F2EDE4', enter: 'slam', hold: 0.2, out: 0.1 });
    c.stamp(T_PUNCH + 0.14, { text: 'la creatura più forte della Terra', font: 'mono', x: 0.5, y: 0.58, size: 0.028, color: RED_HOT, enter: 'fade', hold: 0.14, out: 0.08 });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S5 — top-down crane: the friendship treaty
    c.shot(T_TREATY, SHOT.crane({ pitch: 62, dist: 3.4, fov: 40, target: [0.9, 0.06, 1.0], yaw: 6 }), {
      to: SHOT.crane({ pitch: 68, dist: 2.9, fov: 40, target: [0.9, 0.06, 1.08], yaw: 2 }),
      hold: T_HERO_CUT - T_TREATY,
    });
    c.lightsUp(T_TREATY, { ambience: 0.36, exposure: 0.96, key: 1.0, duration: 0.25 });
    tl.set(treaty.position, { y: 0.055 }, T_TREATY);
    tl.fromTo(treaty.position, { z: 3.0, x: 1.4 }, { z: 1.05, x: 0.9, duration: 0.2, ease: 'power3.out', immediateRender: false }, T_TREATY);
    tl.fromTo(treaty.rotation, { z: 0.6 }, { z: 0.12, duration: 0.22, ease: 'power3.out', immediateRender: false }, T_TREATY);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 }), [], T_TREATY);
    c.caption(T_TREATY + 0.04, { speaker: 'Washington', line: "Trattato d'amicizia con Yujiro Hanma: ratificato.", cps: 60, hold: 0.32, color: '#8FB4FF' });
    tl.fromTo(sealMat, { opacity: 0 }, { opacity: 0.95, duration: 0.03, immediateRender: false }, T_SEAL);
    tl.fromTo(seal.scale, { x: 1.8, y: 1.8, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.07, ease: 'power3.in', immediateRender: false }, T_SEAL - 0.04);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 1.25 });
      fx.sfx('ui_click', { volume: 0.4, rate: 0.6 });
      fx.shake(0.12);
    }, [], T_SEAL + 0.03);
    

    // S6 — low hero angle: the body slam, then the mythic pose
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.0, pitch: -12, yaw: 14, fov: 46 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -7, yaw: 5, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: 0.07,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    reveal(ctx, tl, T_LAND - 0.12);
    enterFrom(ctx, tl, T_LAND - 0.12, { offset: [0, 2.6, 0.2], rot: [0.25, 0, 0.12], duration: 0.12, ease: 'power3.in' });
    squash(ctx, tl, T_LAND, 0.14, 0.34);
    tl.call(() => {
      const p = pedestalTop;
      fx.sfx('card_place', { volume: 0.7, rate: 0.7 });
      fx.sfx('vfx_impact', { volume: 0.5, rate: 0.8 });
      fx.shockwave([p.x, p.y + 0.02, p.z], { color: BLOOD, radius: 4, duration: 0.5, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.light(core, { color: '#FFD0B8', intensity: 20, duration: 0.4 });
      fx.shake(0.35);
      fx.burst({ count: 12, at: [p.x, p.y + 0.1, p.z], ring: { radius: [0.5, 1.0], axis: 'y' }, velocity: { radial: [1.5, 3] }, life: [0.5, 0.8], size: [0.4, 0.7], endScale: 2, color: [DUST, DUST_DARK], shape: 'smoke', blend: 'alpha', intensity: 0.5 });
    }, [], T_LAND);
    c.tableQuake(T_LAND + 0.02, { height: 0.12, tilt: 0.1, duration: 0.45, stagger: 0.02 });
    // the blast takes the treaty with it
    tl.to([treaty.position, seal.position], { x: '+=1.1', z: '+=0.75', duration: 0.45, ease: 'power2.out' }, T_LAND + 0.03);
    tl.to([treatyMat, sealMat], { opacity: 0, duration: 0.35, ease: 'power1.in' }, T_LAND + 0.13);
    tl.set([treaty, seal], { visible: false }, T_LAND + 0.5);
    c.heroFrame(T_HERO, { color: BLOOD, flareColor: '#FFD9C8' });
    // the predator's eyes catch a red glint
    tl.call(() => {
      for (const [x, y] of SLAB_EYES) {
        portraitPoint(ctx, x, y, 0.1, tmp);
        fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.13, endScale: 0.2, color: '#FFE0D8', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: tmp, life: 0.24, size: 0.05, endScale: 2.6, color: RED_HOT, shape: 'ring', intensity: 2 });
      }
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.8 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_HERO + 0.3);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default ogreBack;
