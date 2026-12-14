import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  dot,
  length,
  smoothstep,
  step,
  mix,
  max,
  atan,
  fract,
  sin,
  cos,
  texture,
  positionLocal,
  positionWorld,
  normalView,
  positionViewDirection,
  time,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { TABLE, SLOT_WELL, slotCenter, panelBounds } from '../../engine/layout';
import { reveal, enterFrom, settle, slabPoint, mixHex } from '../choreo';
import { cutscene, orbit, SHOT, el, portraitPoint } from '../cutscene';

/**
 * MEZZOGIORNO: SOLE CRUDELE — Escanor (The Seven Deadly Sins). Mini-cutscene, ~6.04 s of timeline (+0.45 s
 * director prelude; real time ≈ +0.35 s for the bullet-time dive and the hit-stops).
 *
 * Escanor's whole being is a clock: a timid bartender with round glasses at night, a god at noon. For one minute
 * at exactly midday he is «The One», and nobody stands above him. The cutscene is built as a SUNRISE IN FAST
 * FORWARD — the light climbs, accelerates, peaks, and the Lion's Sin of Pride throws his sun at the table.
 * The grammar is vertical and ascending: ground level → overhead → looking up → the sun comes down.
 *
 *  ACT I · PRESAGIO (night → dawn → noon)
 *  S1  0.00–0.95  EXTREME CLOSE-UP, ground level · THE GLASSES. Deep blue night in the vault. On the pedestal's
 *                 travertine lie a pair of small round glasses — night-time Escanor's (the shy Boar Hat bartender).
 *                 A dawn-red light creeps up their lenses (a glint sweeps the glass); behind them a thin gnomon of
 *                 light rises out of the pedestal with a servo clunk, and the sundial engraving starts to draw
 *                 itself on the table. Narration caption: «Dicono che il sole, prima o poi, tramonti.»
 *  S2  0.95–2.00  OVERHEAD CRANE, slowly turning like a clock hand · THE SUNDIAL. The table is a sundial (Roman
 *                 hours with the clockmaker's IIII, a little sun for XII, «MERIDIES» and the motto «SINE SOLE
 *                 SILEO» — without the sun I am silent). The gnomon's long shadow sweeps VIII → IX → X → XI,
 *                 accelerating and shortening; every hour ticks, glints and steps the room up red → amber → gold.
 *      1.78       NOON: the shadow vanishes (at noon he casts none), a bell strikes, a wave of light runs round
 *                 the dial from XII, an anamorphic flare across the little sun.
 *
 *  ACT II · MANIFESTAZIONE
 *  S3  2.00–2.48  LOW MEDIUM, tilting up · THE ONE. The glasses blaze white and SHATTER in the heat (the timid man
 *                 is gone), the red-hot frame flips up into the air and burns away into embers; the gnomon shoots
 *                 up as Escanor's raised finger and the camera tilts up with it. In the haze behind the pedestal
 *                 Escanor towers — a giant spectral figure of sunlight, Divine Axe Rhitta on his shoulder, rising
 *                 like the sun. Caption: «Chi l'ha deciso?» (誰が決めた？ — his answer to anyone who sets him limits).
 *  S4  2.48–3.46  WORM'S EYE, slow push · CRUEL SUN. Fighting-game cut-in on his eyes and moustache, «THE ONE —
 *                 ザ・ワン», a sun-glint flashing in his eye. On the fingertip a spark swells into his signature
 *                 Cruel Sun (残酷な太陽): boiling granulated photosphere, licking flame corona, slow-turning sunburst
 *                 rays, prominences arcing off the limb, embers sucked in from the air, heat-shimmer ripples; the
 *                 travertine bakes. Kinetic kanji 残酷な太陽. Wind-up: the sun lifts and flares, the giant warps in
 *                 the heat.
 *  S5  3.46–4.16  OVER P2's ROW, low · THE DROP. The finger lets go — BULLET TIME (0.28×): the sun hangs over the
 *                 table, comet trail and sparks shedding… then plunges into the pedestal. IMPACT (signature SFX):
 *                 hit-stop, gold-white fireball, plasma pillar, molten fissures, a white-gold ring sweeps the table
 *                 and every placed slab in the foreground jumps as it passes.
 *
 *  ACT III · HERO FRAME
 *  S6  4.16–6.04  FRONT, low → mythic pose · PRIDE. DIVINE AXE RHITTA — a black silhouette rimmed in sun-gold —
 *                 swings through the glare in one pendulum arc (a sundial hand, one last time); the slab is
 *                 revealed in its wake, dragged in and swinging round to face us. The Lion: a sun-maned lion-head
 *                 emblem burns outward in front of the slab while its mane flares as a slow-turning halo behind it.
 *                 heroFrame + title at 4.58. His sun belt-buckle glints, a proud lean back (he looks down on you),
 *                 settle.
 *
 * References: the noon/The One power curve · night Escanor's round glasses · «Who decided that?» · Cruel Sun on
 * the raised finger · Divine Axe Rhitta (sun disc, crescent blade, spiked pommel) · the Lion's Sin emblem · the
 * sun buckle of his portrait.
 *
 * Sound (sparse: the theme plays underneath): night whoosh · vfx_mech (gnomon) · stat_tick/ui_click hours ·
 * rarity_rare bell + mythic_star (noon) · mythic_glass (lenses) · card_whoosh (finger) · mythic_charge (cut-in) ·
 * vfx_flame + mythic_rumble (the sun) · whoosh dive · mythic_explosion (signature) + vfx_impact + slab clatter ·
 * mythic_sword_draw + vfx_slash (Rhitta) · vfx_aura (the lion) · rarity_rare ting (buckle).
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type FN = THREE.Node<'float'>;

const TAU = Math.PI * 2;

/* ── palette: sun gold (roster primary), noon white (roster secondary), lion orange ───────── */
const SUN = '#F2A81D';
const PALE = '#FFF1C2';
const HOT = '#FFF8E8';
const LION = '#FF7A1F';
const DEEP = '#D9480F';
const DAWN = '#FF6A2E';
const NIGHT = '#4E6496';
const BRASS_HOT = '#F2C77A';
const SHADE = '#070504';
const AXE_DARK = '#0B0806';
const SMOKE = '#3A2A1C';
const SMOKE_DARK = '#1E160F';
const TRAVERTINE = '#CFC7B8';
const FRAME = '#2B2118';

/* ── beats (timeline seconds; the director adds its prelude before 0) ────── */
const T_GNOMON = 0.3;
const T_DRAW = 0.36;
const T_S2 = 0.95;
const D_SWEEP = 0.83;
const T_NOON = T_S2 + D_SWEEP; // 1.78
const T_S3 = 2.0;
const T_SHATTER = 2.08;
const T_FINGER = 2.12;
const T_S4 = 2.48;
const T_CUTIN = 2.52;
const T_IGNITE = 2.66;
const T_KANJI = 2.94;
const T_FULL = 3.34;
const T_WIND = 3.34;
const T_HURL = 3.46;
const T_IMPACT = 3.76;
const T_AXE = 4.16;
const D_AXE = 0.34;
/** The crescent covers the slab ~0.16 s into the (power2.inOut) swing: the slab appears behind it. */
const T_REVEAL = T_AXE + 0.16;
/** The lion emblem burns in front of the slab and is (almost) gone by the hero frame, so the title lands on the slab. */
const T_LION = 4.42;
const T_HERO = 4.58;
const T_GLINT = 5.12;
const T_LEAN = 5.3;
const T_SETTLE = 5.8;

/* ── the sundial (world units, around the pedestal centre) ───────────────── */
const DIAL_Y = 0.075; // above basalt, travertine panels and the centre plaque
const DIAL_HALF = 2.36;
const DIAL_IN = 1.5;
const DIAL_OUT = 2.31;
/** Where the gnomon's shadow leaves the pedestal's stepped foundation. */
const GNOMON_R0 = 1.47;
const SHADOW_LONG = 0.85;
/** Clock angle of VIII (radians, 0 = XII, clockwise seen from above). */
const HAND_START = (8 / 12) * TAU;
const ROMAN = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'] as const;

/* ── the sun ─────────────────────────────────────────────────────────────── */
const SUN_Y = 2.3;
const SUN_R = 0.46;
/** Corona billboard half-size, in sun radii. */
const CORONA = 2.5;
const HALO = 5.0;
const RAYS = 7.0;

/* ── the table-wide ring: expansion law shared by the ring and the slab jolts ── */
const RING_R = 7.5;
const RING_DUR = 0.85;
const ringArrival = (d: number): number => RING_DUR * (1 - Math.sqrt(Math.max(0, 1 - Math.min(0.98, d / RING_R))));
const TOP_BACK_Z = TABLE.minZ + 0.12;
const TOP_FRONT_Z = TABLE.chamferZ;
/** Centre plaque (travertine) on the front of the table. */
const PLAQUE = { hw: 1.34, z0: 1.435, z1: 2.465 } as const;

/* ── Divine Axe Rhitta (shape space: handle along +y from the pommel, crescent edge towards +x) ── */
const AXE_H = 3.25;
const AXE_DZ = 2.05; // swing plane, in front of the slab
const AXE_PIVOT_X = 0.15;
const AXE_PIVOT_Y = 4.6;
const AXE_FROM = (95 * Math.PI) / 180;
const AXE_TO = -AXE_FROM;
const IN_CX = -1.154;
const IN_R = 1.874;
const OUT_CX = 0.2;
const OUT_R = 0.855;

/* Escanor's portrait (escanor.webp, 640×768): image fractions from the top-left for the cut-in… */
const EYES = [0.505, 0.118] as const;
const EYE_GLINT = [0.532, 0.112] as const;
/* …and slab-local coordinates (cover-fit in the portrait window): the sun buckle. */
const BUCKLE = [-0.05, -0.24] as const;

/* ── night Escanor's round glasses, standing on the pedestal disc (world units) ── */
const GLASS_R = 0.085;
const GLASS_GAP = 0.1;
function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/* ── canvas artwork (white on transparent; used as alpha masks) ─────────── */

/** Text set along an arc: `top` reads upright at the back of the dial, otherwise at the front. */
function arcText(g: CanvasRenderingContext2D, C: number, text: string, r: number, top: boolean, spacing: number): void {
  const chars = [...text];
  const adv = chars.map((ch) => g.measureText(ch).width + spacing);
  const total = adv.reduce((s, w) => s + w, 0) - spacing;
  let acc = -total / 2;
  chars.forEach((ch, i) => {
    const w = adv[i] ?? 0;
    const mid = acc + (w - spacing) / 2;
    acc += w;
    const th = top ? -Math.PI / 2 + mid / r : Math.PI / 2 - mid / r;
    g.save();
    g.translate(C + Math.cos(th) * r, C + Math.sin(th) * r);
    g.rotate(top ? th + Math.PI / 2 : th - Math.PI / 2);
    g.fillText(ch, 0, 0);
    g.restore();
  });
}

/** The sundial face. Canvas top = back of the table (XII), right = +x (III). */
function drawDial(): HTMLCanvasElement {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) return c;
  const C = S / 2;
  const px = (r: number): number => (r / DIAL_HALF) * C;
  const dx = (a: number): number => Math.sin(a);
  const dy = (a: number): number => -Math.cos(a);
  g.strokeStyle = '#FFFFFF';
  g.fillStyle = '#FFFFFF';
  g.lineCap = 'round';
  const ring = (r: number, w: number, alpha: number): void => {
    g.globalAlpha = alpha;
    g.lineWidth = w;
    g.beginPath();
    g.arc(C, C, px(r), 0, TAU);
    g.stroke();
  };
  const tick = (a: number, r0: number, r1: number, w: number, alpha: number): void => {
    g.globalAlpha = alpha;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(C + dx(a) * px(r0), C + dy(a) * px(r0));
    g.lineTo(C + dx(a) * px(r1), C + dy(a) * px(r1));
    g.stroke();
  };
  ring(DIAL_OUT, 4, 1);
  ring(DIAL_OUT - 0.045, 1.5, 0.75);
  ring(1.66, 2, 0.85);
  ring(DIAL_IN, 1.5, 0.6);
  for (let i = 0; i < 60; i++) if (i % 5 !== 0) tick((i / 60) * TAU, 2.17, 2.25, 1.6, 0.55);
  for (let h = 1; h < 12; h++) tick((h / 12) * TAU, 2.03, 2.25, 4.5, 1);
  // half-hour lozenges
  g.globalAlpha = 0.8;
  for (let h = 0; h < 12; h++) {
    const a = ((h + 0.5) / 12) * TAU;
    g.save();
    g.translate(C + dx(a) * px(2.1), C + dy(a) * px(2.1));
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, -8);
    g.lineTo(4, 0);
    g.lineTo(0, 8);
    g.lineTo(-4, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  // noon is a sun, not a tick
  g.globalAlpha = 1;
  const sx = C;
  const sy = C - px(2.135);
  g.beginPath();
  g.arc(sx, sy, 11, 0, TAU);
  g.fill();
  g.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    g.beginPath();
    g.moveTo(sx + Math.cos(a) * 16, sy + Math.sin(a) * 16);
    g.lineTo(sx + Math.cos(a) * (i % 2 === 0 ? 26 : 21), sy + Math.sin(a) * (i % 2 === 0 ? 26 : 21));
    g.stroke();
  }
  // radial Roman hours
  g.font = '600 50px Oswald, Syne, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  ROMAN.forEach((s, h) => {
    const a = (h / 12) * TAU;
    g.save();
    g.translate(C + dx(a) * px(1.85), C + dy(a) * px(1.85));
    g.rotate(a);
    g.fillText(s, 0, 0);
    g.restore();
  });
  // mottos in the inner band
  g.font = '500 21px "JetBrains Mono", Oswald, monospace';
  g.globalAlpha = 0.85;
  arcText(g, C, 'MERIDIES', px(1.58), true, 6);
  arcText(g, C, 'SINE SOLE SILEO', px(1.58), false, 4);
  g.globalAlpha = 1;
  return c;
}

/** A lion head with a mane of sixteen sun-flames (the Lion's Sin, made of noon). */
function drawLion(): HTMLCanvasElement {
  const S = 512;
  const C = S / 2;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) return c;
  g.fillStyle = '#FFFFFF';
  g.strokeStyle = '#FFFFFF';
  g.lineJoin = 'round';
  g.lineCap = 'round';
  // 1 · the mane: flame tongues licking clockwise, long and short alternating
  const N = 16;
  const VAL = 150;
  const half = Math.PI / N;
  const P = (a: number, r: number): [number, number] => [C + Math.cos(a) * r, C + Math.sin(a) * r];
  g.beginPath();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU - Math.PI / 2;
    const tipR = i % 2 === 0 ? 248 : 208;
    const [vx, vy] = P(a - half, VAL);
    if (i === 0) g.moveTo(vx, vy);
    const [c1x, c1y] = P(a - half * 0.55, (VAL + tipR) * 0.55);
    const [tx, ty] = P(a + half * 0.35, tipR);
    const [c2x, c2y] = P(a + half * 0.35, (VAL + tipR) * 0.5);
    const [nx, ny] = P(a + half, VAL);
    g.quadraticCurveTo(c1x, c1y, tx, ty);
    g.quadraticCurveTo(c2x, c2y, nx, ny);
  }
  g.closePath();
  g.fill();
  g.beginPath();
  g.arc(C, C, VAL + 4, 0, TAU);
  g.fill();
  // 2 · a hairline gap between mane and face
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.arc(C, C, 146, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'source-over';
  // 3 · the face
  const fx0 = C;
  const fy0 = C + 8;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(fx0 + s * 80, fy0 - 92, 30, 0, TAU);
    g.fill();
  }
  g.beginPath();
  g.moveTo(fx0, fy0 - 116);
  g.bezierCurveTo(fx0 + 72, fy0 - 116, fx0 + 114, fy0 - 72, fx0 + 110, fy0 - 10);
  g.bezierCurveTo(fx0 + 106, fy0 + 48, fx0 + 72, fy0 + 92, fx0 + 40, fy0 + 112);
  g.quadraticCurveTo(fx0, fy0 + 132, fx0 - 40, fy0 + 112);
  g.bezierCurveTo(fx0 - 72, fy0 + 92, fx0 - 106, fy0 + 48, fx0 - 110, fy0 - 10);
  g.bezierCurveTo(fx0 - 114, fy0 - 72, fx0 - 72, fy0 - 116, fx0, fy0 - 116);
  g.fill();
  // 4 · features cut out of the light
  g.globalCompositeOperation = 'destination-out';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(fx0 + s * 78, fy0 - 88, 13, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(fx0 + s * 44, fy0 - 16, 25, 9, s * 0.36, 0, TAU);
    g.fill();
  }
  g.lineWidth = 9;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(fx0 + s * 16, fy0 - 36);
    g.lineTo(fx0 + s * 74, fy0 - 52);
    g.stroke();
  }
  // the forehead lozenge
  g.beginPath();
  g.moveTo(fx0, fy0 - 86);
  g.lineTo(fx0 + 10, fy0 - 70);
  g.lineTo(fx0, fy0 - 54);
  g.lineTo(fx0 - 10, fy0 - 70);
  g.closePath();
  g.fill();
  // nose, muzzle, mouth
  g.beginPath();
  g.moveTo(fx0 - 26, fy0 + 30);
  g.lineTo(fx0 + 26, fy0 + 30);
  g.lineTo(fx0, fy0 + 56);
  g.closePath();
  g.fill();
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(fx0, fy0 + 56);
  g.lineTo(fx0, fy0 + 70);
  g.stroke();
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(fx0, fy0 + 70);
    g.quadraticCurveTo(fx0 + s * 16, fy0 + 84, fx0 + s * 36, fy0 + 74);
    g.stroke();
    for (const [wx, wy] of [
      [24, 62],
      [36, 54],
      [40, 68],
    ] as const) {
      g.beginPath();
      g.arc(fx0 + s * wx, fy0 + wy, 3.5, 0, TAU);
      g.fill();
    }
  }
  // cheek ruff chevrons
  g.lineWidth = 6;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(fx0 + s * 98, fy0 + 14);
    g.lineTo(fx0 + s * 78, fy0 + 30);
    g.lineTo(fx0 + s * 92, fy0 + 48);
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
  return c;
}

/* ── the sundial: engraved glow + the gnomon's shadow (two planes, shared uniforms) ─────── */
interface Dial {
  glow: THREE.Mesh;
  shade: THREE.Mesh;
  inten: FU;
  /** 0 dawn → 1 noon: colour and brightness of the engraving. */
  lit: FU;
  /** Clockwise draw-in of the engraving (0..1.06). */
  draw: FU;
  /** Clock angle of the shadow (radians). */
  hand: FU;
  shadowLen: FU;
  shadowOp: FU;
  /** Noon wave running round the dial from XII (0..1). */
  wave: FU;
}

function makeDial(fx: FxScope, at: THREE.Vector3): Dial {
  const tex = fx.track(new THREE.CanvasTexture(drawDial()));
  tex.anisotropy = 8;
  const inten = uniform(0);
  const lit = uniform(0);
  const draw = uniform(0);
  const hand = uniform(HAND_START);
  const shadowLen = uniform(SHADOW_LONG);
  const shadowOp = uniform(0);
  const wave = uniform(0);
  const dawn: CU = uniform(new THREE.Color(DAWN));
  const noon: CU = uniform(new THREE.Color(PALE));
  const hot: CU = uniform(new THREE.Color(HOT));
  const shadeCol: CU = uniform(new THREE.Color(SHADE));

  // p: world offset from the pedestal centre on the table (x right, y towards the back = XII)
  const p = uv().sub(0.5).mul(DIAL_HALF * 2);
  const rr = length(p);
  const a01 = fract(atan(p.x, p.y).div(TAU));
  const ink = texture(tex, uv()).a;
  const drawn = smoothstep(draw, draw.sub(0.035), a01);
  const pen = smoothstep(0.03, 0.0, abs(a01.sub(draw))).mul(step(0.001, draw)).mul(step(draw, 0.999));
  const fromNoon = abs(fract(a01.add(0.5)).sub(0.5));
  const waveFront = smoothstep(0.05, 0.0, abs(fromNoon.sub(wave.mul(0.5))))
    .mul(step(0.001, wave))
    .mul(float(1).sub(wave));
  const band = smoothstep(DIAL_IN - 0.03, DIAL_IN + 0.06, rr).mul(smoothstep(DIAL_OUT + 0.02, DIAL_OUT - 0.05, rr));
  const amount = ink
    .mul(drawn)
    .mul(lit.mul(0.95).add(0.3))
    .add(band.mul(lit).mul(0.07))
    .add(pen.mul(ink).mul(1.5))
    .add(waveFront.mul(ink.mul(1.6).add(band.mul(0.3))));
  const glowMat = additiveMat(fx);
  glowMat.colorNode = mix(mix(dawn, noon, lit), hot, pen.add(waveFront).min(1.0)).mul(inten);
  glowMat.opacityNode = amount.min(1.0);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(DIAL_HALF * 2, DIAL_HALF * 2), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.copy(at);
  glow.renderOrder = 17;
  glow.frustumCulled = false;
  fx.add(glow);

  // the gnomon's shadow: a tapering wedge with a soft penumbra, shortening as the sun climbs
  const dir = vec2(sin(hand), cos(hand));
  const along = dot(p, dir);
  const perp = abs(p.x.mul(dir.y).sub(p.y.mul(dir.x)));
  const k = along.sub(GNOMON_R0).div(shadowLen.max(0.001)).max(0.0).min(1.0);
  const halfW = mix(float(0.16), float(0.035), k);
  const wedge = smoothstep(halfW, halfW.mul(0.3), perp)
    .mul(smoothstep(GNOMON_R0 - 0.05, GNOMON_R0 + 0.05, along))
    .mul(smoothstep(shadowLen.add(GNOMON_R0), shadowLen.add(GNOMON_R0 - 0.22), along))
    .mul(step(rr, DIAL_HALF));
  const shadeMat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );
  shadeMat.colorNode = shadeCol;
  shadeMat.opacityNode = wedge.mul(shadowOp);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(DIAL_HALF * 2, DIAL_HALF * 2), shadeMat);
  shade.rotation.x = -Math.PI / 2;
  shade.position.set(at.x, at.y + 0.002, at.z);
  shade.renderOrder = 18;
  shade.frustumCulled = false;
  fx.add(shade);
  return { glow, shade, inten, lit, draw, hand, shadowLen, shadowOp, wave };
}

/* ── the travertine bakes in the sun: a heat-shimmer wash masked to the stone inlays ───── */
interface Glow {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeTravertine(fx: FxScope, centreZ: number): Glow {
  const inten = uniform(0);
  const warm: CU = uniform(new THREE.Color(SUN));
  const pale: CU = uniform(new THREE.Color(PALE));
  const pw = positionWorld;
  const ax = abs(pw.x);
  const pb = panelBounds(1);
  const panel = smoothstep(pb.x0 - 0.02, pb.x0 + 0.06, ax)
    .mul(smoothstep(pb.x1 + 0.02, pb.x1 - 0.06, ax))
    .mul(smoothstep(pb.z1 + 0.02, pb.z1 - 0.06, abs(pw.z)));
  const plaque = smoothstep(PLAQUE.hw + 0.02, PLAQUE.hw - 0.05, ax)
    .mul(smoothstep(PLAQUE.z0 - 0.02, PLAQUE.z0 + 0.05, pw.z))
    .mul(smoothstep(PLAQUE.z1 + 0.02, PLAQUE.z1 - 0.05, pw.z));
  // the slot wells stay dark (slabs lying in them hide the wash anyway)
  let wells: FN = float(0);
  for (const pl of [0, 1] as const) {
    for (let i = 0; i < 7; i++) {
      const c = slotCenter(pl, i);
      const wx = smoothstep(SLOT_WELL.W / 2 + 0.03, SLOT_WELL.W / 2 - 0.02, abs(pw.x.sub(c.x)));
      const wz = smoothstep(SLOT_WELL.H / 2 + 0.03, SLOT_WELL.H / 2 - 0.02, abs(pw.z.sub(c.z)));
      wells = max(wells, wx.mul(wz));
    }
  }
  const mask = panel.add(plaque).mul(float(1).sub(wells));
  const d = length(vec2(pw.x, pw.z.sub(centreZ)));
  const near = float(1).div(d.mul(d).mul(0.045).add(1.0));
  const n1 = mx_noise_float(vec3(pw.x.mul(1.4), pw.z.mul(1.4), time.mul(0.55))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(pw.x.mul(5.0), pw.z.mul(5.0), time.mul(1.3).add(4.0))).mul(0.5).add(0.5);
  const shimmer = n1.mul(0.6).add(n2.mul(0.4));
  const mat = additiveMat(fx);
  mat.colorNode = mix(warm, pale, shimmer.mul(near)).mul(inten);
  mat.opacityNode = mask.mul(near).mul(shimmer.mul(0.55).add(0.45)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(15.6, 5.2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.072, 0);
  mesh.renderOrder = 16;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/** Sun-warmed glow on the pedestal's travertine disc. */
function makePool(fx: FxScope, at: THREE.Vector3, radius: number): Glow {
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(SUN));
  const hot: CU = uniform(new THREE.Color(PALE));
  const r = length(uv().sub(0.5)).mul(2.0);
  const n = mx_noise_float(vec3(uv().mul(6.0), time.mul(0.8))).mul(0.5).add(0.5);
  const mat = additiveMat(fx);
  mat.colorNode = mix(col, hot, smoothstep(0.6, 0.0, r)).mul(inten);
  mat.opacityNode = smoothstep(1.0, 0.0, r).pow(1.2).mul(n.mul(0.4).add(0.6)).mul(step(r, 0.98));
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the gnomon / raised finger of light ─────────────────────────────────── */
interface Needle {
  mesh: THREE.Mesh;
  glow: ReturnType<FxScope['glowMaterial']>;
}

function makeNeedle(fx: FxScope, base: THREE.Vector3): Needle {
  const glow = fx.glowMaterial({ color: BRASS_HOT, intensity: 0, opacity: 1 });
  const geo = new THREE.CylinderGeometry(0.011, 0.016, 1, 10, 1, true);
  geo.translate(0, 0.5, 0);
  const mesh = new THREE.Mesh(geo, glow.material);
  mesh.position.copy(base);
  mesh.scale.set(1, 0.001, 1);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, glow };
}

/* ── CRUEL SUN: opaque boiling core + flame corona + soft air glow (group scale = radius) ── */
interface Sun {
  group: THREE.Group;
  corona: THREE.Mesh;
  halo: THREE.Mesh;
  inten: FU;
  coronaI: FU;
  boil: FU;
  haloI: FU;
}

function makeSun(fx: FxScope, at: THREE.Vector3): Sun {
  const inten = uniform(0);
  const coronaI = uniform(0);
  const boil = uniform(0.5);
  const haloI = uniform(0);
  const deep: CU = uniform(new THREE.Color(DEEP));
  const mid: CU = uniform(new THREE.Color(SUN));
  const hot: CU = uniform(new THREE.Color(HOT));
  const lion: CU = uniform(new THREE.Color(LION));
  const pale: CU = uniform(new THREE.Color(PALE));

  // core: two octaves of drifting granulation, limb-darkened towards orange, white-hot at the centre
  const p = positionLocal;
  const n1 = mx_noise_float(p.mul(2.6).add(vec3(time.mul(0.7), time.mul(-0.55), time.mul(0.35))));
  const n2 = mx_noise_float(p.mul(7.5).add(vec3(time.mul(-1.2), time.mul(0.9), time.mul(0.3))));
  const gran = n1.mul(0.62).add(n2.mul(0.38)).mul(0.5).add(0.5);
  const f = abs(dot(normalView, positionViewDirection));
  const body = mix(deep, mid, smoothstep(0.2, 0.7, gran.add(f.mul(0.3))));
  const core = mix(body, hot, smoothstep(0.5, 0.95, gran.mul(0.5).add(f.pow(2.0).mul(0.62))));
  const coreMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  coreMat.colorNode = core.mul(inten);
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), coreMat);
  sphere.renderOrder = 19;
  sphere.frustumCulled = false;

  // corona: flame tongues flowing outwards (angle sampled on a circle in noise space: no seam)
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const dn = q.div(r.max(1e-4));
  const E = 1 / CORONA;
  const t = r.sub(E).div(1 - E).max(0.0);
  const fl1 = mx_noise_float(vec3(dn.mul(2.4), r.mul(2.8).sub(time.mul(1.7))));
  const fl2 = mx_noise_float(vec3(dn.mul(6.5).add(5.0), r.mul(6.0).sub(time.mul(2.6))));
  const flame = fl1.mul(0.65).add(fl2.mul(0.35));
  const plume = float(1).sub(t.mul(1.25).add(flame.mul(boil).mul(0.32)).max(0.0).min(1.0)).pow(2.2);
  const limb = float(1).sub(t).max(0.0).pow(9.0);
  const corMat = additiveMat(fx);
  corMat.colorNode = mix(lion, mid, plume).add(pale.mul(limb)).mul(coronaI);
  corMat.opacityNode = plume.add(limb.mul(0.6)).mul(smoothstep(1.0, 0.8, r)).min(1.0);
  const corona = new THREE.Mesh(new THREE.PlaneGeometry(2 * CORONA, 2 * CORONA), corMat);
  corona.renderOrder = 23;
  corona.frustumCulled = false;

  // the air around it glows
  const hr = length(uv().sub(0.5)).mul(2.0);
  const haloMat = additiveMat(fx);
  haloMat.colorNode = mix(lion, pale, smoothstep(0.6, 0.0, hr)).mul(haloI);
  haloMat.opacityNode = float(1).sub(hr).max(0.0).pow(3.0);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALO, 2 * HALO), haloMat);
  halo.renderOrder = 21;
  halo.frustumCulled = false;

  const group = new THREE.Group();
  group.add(sphere, corona, halo);
  group.position.copy(at);
  group.scale.setScalar(0.0001);
  fx.add(group);
  return { group, corona, halo, inten, coronaI, boil, haloI };
}

/* ── masked table ring: white-gold core, lion-orange halo, stops at the table's edges ───── */
interface TableRing {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

function makeTableRing(fx: FxScope, at: THREE.Vector3, radius: number): TableRing {
  const prog = uniform(0);
  const inten = uniform(0);
  const core: CU = uniform(new THREE.Color(PALE));
  const halo: CU = uniform(new THREE.Color(LION));
  const mat = additiveMat(fx);
  const r = length(uv().sub(0.5)).mul(radius * 2);
  const front = prog.mul(radius);
  const d = abs(r.sub(front));
  const band = smoothstep(0.1, 0.0, d);
  const glow = smoothstep(0.6, 0.0, d).mul(0.26);
  const wake = smoothstep(front.sub(1.4), front, r).mul(step(r, front)).mul(0.12);
  const life = float(1).sub(prog).pow(1.1);
  const onTable = smoothstep(TABLE.maxX, TABLE.maxX - 0.2, abs(positionWorld.x))
    .mul(smoothstep(TOP_BACK_Z - 0.03, TOP_BACK_Z + 0.07, positionWorld.z))
    .mul(smoothstep(TOP_FRONT_Z + 0.03, TOP_FRONT_Z - 0.12, positionWorld.z));
  mat.colorNode = mix(halo, core, band.pow(2.0)).mul(inten);
  mat.opacityNode = band.add(glow).add(wake).mul(life).mul(step(r, radius)).mul(onTable).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, prog, inten };
}

/* ── Divine Axe Rhitta ───────────────────────────────────────────────────── */
function axeShapes(): THREE.Shape[] {
  const H = AXE_H;
  const rect = (x0: number, y0: number, x1: number, y1: number): THREE.Shape => {
    const s = new THREE.Shape();
    s.moveTo(x0, y0);
    s.lineTo(x1, y0);
    s.lineTo(x1, y1);
    s.lineTo(x0, y1);
    s.closePath();
    return s;
  };
  const poly = (pts: readonly (readonly [number, number])[]): THREE.Shape => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const handle = rect(-0.045, 0.28, 0.045, H + 0.34);
  // the grip end: a spiked sun-ring, as in his portrait
  const pommel = new THREE.Shape();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const r = i % 4 === 0 ? 0.34 : 0.21;
    const x = Math.cos(a) * r;
    const y = 0.16 + Math.sin(a) * r;
    if (i === 0) pommel.moveTo(x, y);
    else pommel.lineTo(x, y);
  }
  pommel.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0.16, 0.13, 0, TAU, true);
  pommel.holes.push(hole);
  // the crescent blade and its neck: inner arc (concave, towards the handle) → outer cutting edge
  const A1 = Math.asin(0.22 / IN_R);
  const A2 = Math.atan2(0.78, 0.55 - IN_CX);
  const B = Math.atan2(0.78, 0.55 - OUT_CX);
  const head = new THREE.Shape();
  head.moveTo(0.03, H - 0.13);
  head.lineTo(0.03, H + 0.13);
  head.lineTo(IN_CX + IN_R * Math.cos(A1), H + IN_R * Math.sin(A1));
  head.absarc(IN_CX, H, IN_R, A1, A2, false);
  head.absarc(OUT_CX, H, OUT_R, B, -B, true);
  head.absarc(IN_CX, H, IN_R, -A2, -A1, false);
  head.closePath();
  const disc = new THREE.Shape();
  disc.absarc(0, H, 0.2, 0, TAU, false);
  const spike = poly([
    [-0.03, H + 0.11],
    [-0.68, H + 0.03],
    [-0.03, H - 0.11],
  ]);
  const collar = rect(-0.09, H + 0.26, 0.09, H + 0.36);
  const point = poly([
    [-0.07, H + 0.34],
    [0, H + 0.8],
    [0.07, H + 0.34],
  ]);
  return [handle, pommel, head, disc, spike, collar, point];
}

interface Axe {
  pivot: THREE.Group;
  /** Trail anchors: the middle of the cutting edge, and the crescent's outer tip. */
  edge: THREE.Object3D;
  tip: THREE.Object3D;
  rim: FU;
}

function makeAxe(fx: FxScope, pivotAt: THREE.Vector3): Axe {
  const rim = uniform(0);
  const dark: CU = uniform(new THREE.Color(AXE_DARK));
  const rimCol: CU = uniform(new THREE.Color(PALE));
  const rimHot: CU = uniform(new THREE.Color(SUN));
  const geo = new THREE.ExtrudeGeometry(axeShapes(), {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.034,
    bevelSegments: 2,
    curveSegments: 28,
  });
  geo.translate(0, 0, -0.03);
  // a silhouette against the glare: black faces, the bevels catch the light behind it
  const fr = float(1).sub(abs(dot(normalView, positionViewDirection)));
  const edgeLit = smoothstep(0.18, 0.7, fr);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  mat.colorNode = mix(dark, mix(rimHot, rimCol, edgeLit).mul(rim), edgeLit);
  const body = new THREE.Mesh(geo, mat);
  body.frustumCulled = false;
  // the sun disc at the heart of the head
  const discGlow = fx.glowMaterial({ color: PALE, intensity: 3.2 });
  const torus = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 40), discGlow.material);
  torus.position.set(0, AXE_H, 0.065);
  torus.frustumCulled = false;
  const shape = new THREE.Group();
  shape.rotation.z = Math.PI; // head hangs below the pivot, cutting edge leading towards −x
  shape.add(body, torus);
  const edge = new THREE.Object3D();
  edge.position.set(0.98, AXE_H, 0);
  const tip = new THREE.Object3D();
  tip.position.set(0.56, AXE_H + 0.74, 0);
  shape.add(edge, tip);
  const pivot = new THREE.Group();
  pivot.position.copy(pivotAt);
  pivot.rotation.z = AXE_FROM;
  pivot.scale.setScalar(0.0001);
  pivot.add(shape);
  fx.add(pivot);
  return { pivot, edge, tip, rim };
}

/* ── the lion emblem: the canvas mask burns outward from its centre ──────── */
interface Lion {
  mesh: THREE.Mesh;
  inten: FU;
  prog: FU;
}

function makeLion(fx: FxScope, tex: THREE.Texture, size: number, renderOrder: number, parent?: THREE.Object3D): Lion {
  const inten = uniform(0);
  const prog = uniform(0);
  const lion: CU = uniform(new THREE.Color(LION));
  const gold: CU = uniform(new THREE.Color(SUN));
  const hot: CU = uniform(new THREE.Color(HOT));
  const r = length(uv().sub(0.5)).mul(2.0);
  const mask = texture(tex, uv()).a;
  const burned = smoothstep(prog, prog.sub(0.12), r);
  const front = smoothstep(0.08, 0.0, abs(r.sub(prog))).mul(step(0.001, prog)).mul(smoothstep(1.1, 0.9, prog));
  const col = mix(mix(lion, gold, smoothstep(0.95, 0.35, r)), hot, front.add(smoothstep(0.45, 0.0, r).mul(0.35)).min(1.0));
  const mat = additiveMat(fx);
  mat.colorNode = col.mul(inten);
  mat.opacityNode = mask.mul(burned.add(front.mul(1.4))).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;
  fx.add(mesh, parent);
  return { mesh, inten, prog };
}


/* ── sunburst: slow-turning god rays around Cruel Sun (lives in the sun group: scale = sun radius) ── */
interface Rays {
  mesh: THREE.Mesh;
  inten: FU;
  spin: FU;
}

function makeRays(fx: FxScope): Rays {
  const inten = uniform(0);
  const spin = uniform(0);
  const lion: CU = uniform(new THREE.Color(LION));
  const gold: CU = uniform(new THREE.Color(SUN));
  const pale: CU = uniform(new THREE.Color(PALE));
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const dn = q.div(r.max(1e-4));
  // the angular pattern turns with `spin` (direction rotated, sampled on a circle in noise space: no seam)
  const c0 = cos(spin);
  const s0 = sin(spin);
  const d = vec2(dn.x.mul(c0).sub(dn.y.mul(s0)), dn.x.mul(s0).add(dn.y.mul(c0)));
  const thin = mx_noise_float(vec3(d.mul(11.0), spin.mul(0.7)));
  const wide = mx_noise_float(vec3(d.mul(3.4).add(4.0), spin.mul(0.3).add(2.0)));
  const beams = smoothstep(0.05, 0.8, thin.mul(0.55).add(wide.mul(0.6)).add(0.25));
  const E = 1 / RAYS;
  const t = r.sub(E).div(1 - E).max(0.0);
  const fall = float(1).sub(t).max(0.0).pow(2.6);
  const limb = smoothstep(E * 2.6, E, r).mul(step(E * 0.9, r));
  const mat = additiveMat(fx);
  mat.colorNode = mix(lion, mix(gold, pale, fall.pow(2.0)), fall.pow(0.5)).mul(inten);
  mat.opacityNode = beams.mul(fall).add(limb.mul(0.35)).mul(smoothstep(E * 0.9, E * 1.25, r)).mul(smoothstep(1.0, 0.82, r)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * RAYS, 2 * RAYS), mat);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return { mesh, inten, spin };
}

/* ── night Escanor's round glasses: brass wire frame (heats red-hot) + two lenses that catch the dawn ── */
interface Glasses {
  group: THREE.Group;
  lenses: THREE.Mesh[];
  /** Red-hot glow of the frame (0..3). */
  heat: FU;
  lensI: FU;
  /** Glint band sweeping across the glass (0..1). */
  sweep: FU;
  /** 0 night-blue reflection → 1 dawn → 2 noon white. */
  warm: FU;
}

function makeGlasses(fx: FxScope, at: THREE.Vector3): Glasses {
  const heat = uniform(0);
  const lensI = uniform(0);
  const sweep = uniform(-0.2);
  const warm = uniform(0);
  const hotCol: CU = uniform(new THREE.Color(LION));
  const whiteCol: CU = uniform(new THREE.Color(HOT));
  const night: CU = uniform(new THREE.Color(NIGHT));
  const dawn: CU = uniform(new THREE.Color(DAWN));
  const noon: CU = uniform(new THREE.Color(PALE));

  const frameMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: FRAME, metalness: 0.85, roughness: 0.3 }));
  frameMat.emissiveNode = mix(hotCol, whiteCol, heat.mul(0.33).min(1.0)).mul(heat);
  const group = new THREE.Group();
  const cy = GLASS_R + 0.008;
  const rimGeo = new THREE.TorusGeometry(GLASS_R, 0.0072, 8, 44);
  for (const s of [-1, 1]) {
    const rim = new THREE.Mesh(rimGeo, frameMat);
    rim.position.set(s * GLASS_GAP, cy, 0);
    rim.castShadow = true;
    group.add(rim);
  }
  // the bridge: a little arch between the rims
  const inner = GLASS_GAP - GLASS_R;
  const bridge = new THREE.Mesh(new THREE.TorusGeometry(inner + 0.004, 0.006, 6, 18, Math.PI), frameMat);
  bridge.position.set(0, cy + 0.018, 0);
  group.add(bridge);
  // temples folded behind the rims, crossing
  const templeGeo = new THREE.CylinderGeometry(0.0052, 0.0052, 0.33, 6);
  templeGeo.rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) {
    const tpl = new THREE.Mesh(templeGeo, frameMat);
    tpl.position.set(s * 0.012, cy + s * 0.018 + 0.012, -0.045);
    tpl.rotation.set(0, s * 0.12, s * 0.06);
    group.add(tpl);
    // hinge stubs
    const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 0.03), frameMat);
    hinge.position.set(s * (GLASS_GAP + GLASS_R + 0.004), cy + 0.012, -0.02);
    group.add(hinge);
  }
  // lenses: a faint reflection of the room's colour + a glint band sweeping across
  const lensMat = additiveMat(fx);
  const band = smoothstep(0.09, 0.0, abs(uv().x.mul(0.62).add(uv().y.mul(0.78)).sub(sweep.mul(1.5).sub(0.05))));
  const rr = length(uv().sub(0.5)).mul(2.0);
  const tint = mix(mix(night, dawn, warm.min(1.0)), noon, warm.sub(1.0).max(0.0).min(1.0));
  lensMat.colorNode = mix(tint, whiteCol, band.mul(0.7)).mul(lensI);
  lensMat.opacityNode = band.mul(0.9).add(0.14).add(smoothstep(0.75, 1.0, rr).mul(0.25)).min(1.0);
  const lensGeo = new THREE.CircleGeometry(GLASS_R * 0.96, 36);
  const lenses: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(s * GLASS_GAP, cy, 0.001);
    lens.renderOrder = 25;
    lens.frustumCulled = false;
    lenses.push(lens);
    group.add(lens);
  }
  group.position.copy(at);
  group.rotation.y = 0.28;
  fx.add(group);
  return { group, lenses, heat, lensI, sweep, warm };
}

/* ─────────────────────────────────────────────────────────────────────────── */

const cruelSun: CinematicDef = {
  id: 'cruel-sun',
  title: 'MEZZOGIORNO: SOLE CRUDELE',
  subtitle: "Escanor — «Il sole tramonta»? Chi l'ha deciso?",
  owner: 'escanor',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
    const expo0 = ctx.vfx.baseline.post['exposure'] ?? 1;
    const bloom0 = ctx.vfx.baseline.post['bloomStrength'] ?? 0.62;
    const ground = pedestalTop.clone();
    const centre = new THREE.Vector3(ground.x, DIAL_Y, ground.z);
    const sunAt = new THREE.Vector3(ground.x, SUN_Y, ground.z);
    const glassAt = new THREE.Vector3(ground.x + 0.02, ground.y + 0.002, ground.z + 0.44);
    const xii = new THREE.Vector3(centre.x, DIAL_Y + 0.03, centre.z - 2.135);
    const tmp = new THREE.Vector3();

    /* everything custom is built up front, invisible (intensity 0 / scale ~0), so its pipeline compiles during
       the director's prelude; the big planes are then hidden until needed */
    const dial = makeDial(fx, centre);
    const trav = makeTravertine(fx, ground.z);
    const pool = makePool(fx, new THREE.Vector3(ground.x, ground.y + 0.004, ground.z), 0.9);
    const needle = makeNeedle(fx, ground);
    const sun = makeSun(fx, sunAt);
    const rays = makeRays(fx);
    sun.group.add(rays.mesh);
    const ring = makeTableRing(fx, new THREE.Vector3(ground.x, 0.085, ground.z), RING_R);
    const axe = makeAxe(fx, new THREE.Vector3(AXE_PIVOT_X, AXE_PIVOT_Y, rest.position.z + AXE_DZ));
    const lionTex = fx.track(new THREE.CanvasTexture(drawLion()));
    const stamp = makeLion(fx, lionTex, 2.3, 27);
    const haloRig = fx.add(new THREE.Group());
    haloRig.position.copy(rest.position);
    haloRig.rotation.copy(rest.rotation);
    const halo = makeLion(fx, lionTex, 3.1, 15, haloRig);
    halo.mesh.position.z = -0.34;
    const glasses = makeGlasses(fx, glassAt);
    const plaqueTop = slabPoint(ctx, 0, 0.84, 0.12, new THREE.Vector3());

    // the sun's corona, rays and air glow always face the lens (the group itself never rotates)
    const faceStop = fx.onUpdate(() => {
      const q = fx.camera.quaternion;
      sun.corona.quaternion.copy(q);
      sun.halo.quaternion.copy(q);
      rays.mesh.quaternion.copy(q);
    });
    let followStop: (() => void) | null = null;
    let embersStop: (() => void) | null = null;
    let cometStop: ((fade?: number) => void) | null = null;
    let edgeTrail: ((fade?: number) => void) | null = null;
    let tipTrail: ((fade?: number) => void) | null = null;
    let stampStop: (() => void) | null = null;

    tl.call(
      () => {
        trav.mesh.visible = false;
        pool.mesh.visible = false;
        ring.mesh.visible = false;
        stamp.mesh.visible = false;
        halo.mesh.visible = false;
      },
      [],
      0.02,
    );

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */

    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.74, key: 0.3, duration: 0.3 });
    tl.call(() => {
      rig.breathing = 0.2;
      fx.key({ color: NIGHT, intensity: 0.8, angle: 0.3, duration: 0.3 });
      fx.pedestalGlow(NIGHT, 0.7, 0.3);
      fx.sfx('card_whoosh', { volume: 0.14, rate: 0.5 });
    }, [], 0);
    tl.set(glasses.lensI, { value: 0.8 }, 0);

    /* S1 · the glasses: night-time Escanor's, on the travertine; dawn creeps up the lenses */
    c.shot(
      0,
      orbit({ target: [glassAt.x, glassAt.y + 0.08, glassAt.z], yaw: 32, pitch: 8, dist: 1.3, fov: 32 }),
      { to: orbit({ target: [glassAt.x, glassAt.y + 0.1, glassAt.z], yaw: 18, pitch: 10, dist: 1.02, fov: 32 }), hold: T_S2 + 0.05, ease: 'sine.inOut' },
    );
    c.caption(0.2, { line: 'Dicono che il sole, prima o poi, tramonti.', cps: 50, hold: 0.5 });

    // dawn
    tl.call(() => {
      fx.key({ color: DAWN, intensity: 0.7, angle: 0.32, duration: 0.5 });
      fx.ambience(0.14, 0.5);
      fx.post('exposure', expo0 * 0.84, 0.5);
      fx.pedestalGlow(DAWN, 1.3, 0.4);
      fx.sfx('vfx_mech', { volume: 0.5, rate: 0.85 });
    }, [], T_GNOMON);
    tl.fromTo(glasses.warm, { value: 0 }, { value: 1, duration: 0.6, ease: 'sine.inOut', immediateRender: false }, T_GNOMON);
    tl.fromTo(glasses.sweep, { value: -0.2 }, { value: 1.2, duration: 0.6, ease: 'sine.inOut', immediateRender: false }, T_GNOMON + 0.1);
    tl.to(glasses.lensI, { value: 1.6, duration: 0.4 }, T_GNOMON + 0.1);
    // the gnomon of light rises out of the pedestal behind them
    tl.fromTo(needle.mesh.scale, { y: 0.001 }, { y: 0.85, duration: 0.3, ease: 'power3.out', immediateRender: false }, T_GNOMON);
    tl.fromTo(needle.glow.intensity, { value: 0 }, { value: 2.6, duration: 0.14, immediateRender: false }, T_GNOMON);
    tl.call(() => {
      tmp.set(ground.x, ground.y + 0.02, ground.z);
      fx.burst({
        count: 14,
        at: tmp,
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.6, 1.8] },
        life: [0.3, 0.55],
        size: [0.012, 0.026],
        color: [BRASS_HOT, PALE],
        gravity: 3,
        drag: 1.4,
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.4,
      });
    }, [], T_GNOMON + 0.03);
    // the sundial draws itself; the gnomon's long morning shadow falls on VIII
    tl.set(dial.inten, { value: 2.0 }, T_DRAW);
    tl.fromTo(dial.draw, { value: 0 }, { value: 1.06, duration: 0.5, ease: 'power2.inOut', immediateRender: false }, T_DRAW);
    tl.fromTo(dial.shadowOp, { value: 0 }, { value: 0.82, duration: 0.2, immediateRender: false }, T_DRAW + 0.25);
    tl.set(dial.lit, { value: 0.08 }, T_DRAW);

    /* S2 · overhead, turning like a clock hand: the hour climbs VIII → XII, accelerating */
    c.shot(T_S2, orbit({ target: [0, 0.1, -0.62], yaw: -34, pitch: 77, dist: 7.7, fov: 44 }), {
      to: orbit({ target: [0, 0.1, -0.62], yaw: 4, pitch: 80, dist: 7.1, fov: 44 }),
      hold: T_S3 - T_S2 + 0.1,
      ease: 'sine.in',
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.2, rate: 0.8 }), [], T_S2);
    tl.fromTo(dial.hand, { value: HAND_START }, { value: TAU, duration: D_SWEEP, ease: 'power2.in', immediateRender: false }, T_S2);
    tl.fromTo(dial.shadowLen, { value: SHADOW_LONG }, { value: 0, duration: D_SWEEP, ease: 'power2.in', immediateRender: false }, T_S2);
    tl.fromTo(dial.lit, { value: 0.08 }, { value: 1, duration: D_SWEEP, ease: 'power2.in', immediateRender: false }, T_S2);
    tl.to(glasses.warm, { value: 1.6, duration: D_SWEEP, ease: 'power2.in' }, T_S2);
    // hours crossed by the power2.in sweep: progress (t/D)² = ¼, ½, ¾
    const HOURS = [
      { t: T_S2, hour: 8, amb: 0.22, key: DAWN, ki: 0.75, expo: 0.88, rate: 0 },
      { t: T_S2 + D_SWEEP * 0.5, hour: 9, amb: 0.36, key: mixHex(DAWN, SUN, 0.45), ki: 0.9, expo: 0.93, rate: 0.85 },
      { t: T_S2 + D_SWEEP * Math.SQRT1_2, hour: 10, amb: 0.52, key: mixHex(DAWN, SUN, 0.85), ki: 1.05, expo: 0.99, rate: 1.0 },
      { t: T_S2 + D_SWEEP * Math.sqrt(0.75), hour: 11, amb: 0.7, key: mixHex(SUN, PALE, 0.55), ki: 1.25, expo: 1.05, rate: 1.15 },
    ] as const;
    for (const h of HOURS) {
      tl.call(() => {
        fx.ambience(h.amb, 0.1);
        fx.key({ color: h.key, intensity: h.ki, angle: 0.34, duration: 0.1 });
        fx.post('exposure', expo0 * h.expo, 0.12);
        if (h.rate === 0) return;
        fx.sfx('stat_tick', { volume: 0.8, rate: h.rate });
        fx.sfx('ui_click', { volume: 0.35, rate: h.rate * 0.7 });
        // the hour mark the shadow just crossed glints in the climbing light
        const a = (h.hour / 12) * TAU;
        tmp.set(centre.x + Math.sin(a) * 2.14, DIAL_Y + 0.02, centre.z - Math.cos(a) * 2.14);
        fx.burst({ count: 1, at: tmp, life: 0.26, size: 0.3, endScale: 0.2, color: mixHex(SUN, PALE, h.hour / 11), shape: 'star', spin: 2, intensity: 3 });
        fx.burst({
          count: 6,
          at: tmp,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.3, 0.9] },
          life: [0.25, 0.45],
          size: [0.014, 0.026],
          color: [SUN, PALE],
          gravity: 1.5,
          shape: 'dot',
          intensity: 2.2,
        });
      }, [], h.t);
    }

    /* 1.78 · NOON: no shadow, a bell, blinding light */
    tl.to(dial.shadowOp, { value: 0, duration: 0.08 }, T_NOON - 0.03);
    tl.fromTo(dial.wave, { value: 0 }, { value: 1, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_NOON);
    tl.to(dial.inten, { value: 4.2, duration: 0.04 }, T_NOON);
    tl.to(dial.inten, { value: 2.2, duration: 0.4, ease: 'power2.out' }, T_NOON + 0.05);
    tl.call(() => {
      fx.sfx('rarity_rare', { volume: 0.75, rate: 0.62 });
      fx.sfx('mythic_star', { volume: 0.5, rate: 0.9 });
      fx.sfx('ui_click', { volume: 0.5, rate: 0.55 });
      fx.flash(PALE, 0.12, 0.3);
      fx.post('exposure', expo0 * 1.12, 0.05);
      fx.post('bloomStrength', bloom0 * 1.25, 0.1);
      fx.post('vignette', 0.55, 0.2);
      fx.post('saturation', 1.06, 0.2);
      fx.ambience(0.95, 0.06);
      fx.key({ color: HOT, intensity: 1.7, angle: 0.28, duration: 0.06 });
      fx.pedestalGlow(PALE, 4.5, 0.08);
      fx.haze(PALE, 0.6, 0.6);
      trav.mesh.visible = true;
      pool.mesh.visible = true;
      // the little sun at XII blazes
      fx.burst({ count: 1, at: xii, life: 0.45, size: 0.7, endScale: 0.3, color: HOT, shape: 'star', spin: 1.5, intensity: 4 });
      fx.burst({ count: 1, at: xii, life: 0.4, size: 0.2, endScale: 3, color: SUN, shape: 'ring', intensity: 2.6 });
      fx.light([centre.x, 0.8, centre.z - 1.6], { color: PALE, intensity: 14, duration: 0.6, distance: 7 });
    }, [], T_NOON);
    c.flare(T_NOON, xii, { color: PALE, width: 6, height: 0.5, in: 0.04, out: 0.16, peak: 0.9 });
    tl.fromTo(trav.inten, { value: 0 }, { value: 0.55, duration: 0.6, ease: 'sine.out', immediateRender: false }, T_NOON);
    tl.fromTo(pool.inten, { value: 0 }, { value: 0.35, duration: 0.3, immediateRender: false }, T_NOON);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · THE ONE: the glasses blaze and shatter, the gnomon becomes a raised finger, the camera tilts up */
    const s3 = orbit({ target: [glassAt.x, 0.6, glassAt.z - 0.25], yaw: -18, pitch: 11, dist: 1.95, fov: 40 });
    c.shot(T_S3, s3);
    c.move(T_FINGER, { position: [s3.position[0] * 0.9, s3.position[1] - 0.12, s3.position[2] + 0.1], target: [0, 2.75, -1.3], fov: 50 }, T_S4 - T_FINGER + 0.04, 'power2.inOut');
    tl.call(() => {
      // the light of the whole vault is drawn into the coming sun
      fx.ambience(0.22, 0.12);
      fx.post('exposure', expo0 * 0.92, 0.12);
      fx.post('bloomStrength', bloom0, 0.15);
      fx.key({ color: PALE, intensity: 0.85, angle: 0.24, duration: 0.15 });
      fx.pedestalGlow(SUN, 1.6, 0.15);
      fx.post('vignette', 0.8, 0.3);
      fx.sfx('vfx_flame', { volume: 0.35, rate: 1.3 });
      fx.light([glassAt.x, glassAt.y + 0.25, glassAt.z + 0.3], { color: PALE, intensity: 6, duration: 0.4, distance: 3 });
    }, [], T_S3);
    tl.to(glasses.heat, { value: 2.6, duration: 0.1, ease: 'power2.in' }, T_S3);
    tl.to(glasses.lensI, { value: 5, duration: 0.08, ease: 'power2.in' }, T_S3);
    tl.set(glasses.warm, { value: 2 }, T_S3);
    tl.set(glasses.sweep, { value: 0.5 }, T_S3);
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.7, rate: 1.05 });
      fx.sfx('clash_crack', { volume: 0.3, rate: 1.3 });
      for (const lens of glasses.lenses) {
        lens.visible = false;
        lens.getWorldPosition(tmp);
        fx.burst({
          count: 16,
          at: tmp,
          spread: 0.03,
          velocity: { dir: [0, 0.6, 1], cone: 1.1, speed: [0.8, 2.2] },
          life: [0.35, 0.6],
          size: [0.012, 0.028],
          color: [HOT, PALE],
          gravity: 6,
          drag: 0.8,
          shape: 'shard',
          spin: [-14, 14],
          intensity: 2.6,
        });
        fx.burst({ count: 1, at: tmp, life: 0.2, size: 0.1, endScale: 2.4, color: PALE, shape: 'ring', intensity: 2.4 });
      }
    }, [], T_SHATTER);
    // the red-hot frame flips up and burns away
    tl.to(glasses.group.position, { y: glassAt.y + 0.85, z: glassAt.z - 0.2, duration: 0.34, ease: 'power2.out' }, T_SHATTER);
    tl.to(glasses.group.rotation, { x: -2.8, y: 1.2, z: 0.7, duration: 0.36, ease: 'power1.out' }, T_SHATTER);
    tl.to(glasses.heat, { value: 3.2, duration: 0.2 }, T_SHATTER);
    tl.call(() => {
      glasses.group.getWorldPosition(tmp);
      fx.burst({
        count: 34,
        at: tmp,
        spread: [0.16, 0.05, 0.05],
        velocity: { dir: [0, 1, 0], cone: 1.4, speed: [0.3, 1.1] },
        life: [0.4, 0.8],
        size: [0.012, 0.03],
        color: [LION, SUN, HOT],
        gravity: -0.6,
        drag: 1.2,
        shape: 'ember',
        intensity: [2.2, 3.2],
      });
      glasses.group.visible = false;
    }, [], T_SHATTER + 0.3);

    // the gnomon shoots up: his raised finger
    tl.to(needle.mesh.scale, { y: SUN_Y - ground.y, duration: 0.16, ease: 'expo.out' }, T_FINGER);
    tl.to(needle.glow.intensity, { value: 4.5, duration: 0.1 }, T_FINGER);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 }), [], T_FINGER);
    c.caption(T_FINGER + 0.05, { speaker: 'Escanor', line: "…Chi l'ha deciso?", original: '誰が決めた？', cps: 30, hold: 0.7 });

    // Escanor towers in the haze, a giant made of sunlight, rising like the sun
    const giant = c.apparition(T_S3 + 0.02, {
      look: 'spectral',
      colorA: LION,
      colorB: PALE,
      at: [0, 3.25, -4.6],
      height: 6.0,
      from: 'up',
      in: 0.55,
      hold: 0.98,
      out: 0.42,
      rise: 0.5,
      scaleFrom: 0.92,
      intensity: 1.15,
      feather: 0.55,
    });
    tl.to(giant.warp, { value: 0.3, duration: 0.4 }, T_IGNITE);
    tl.to(giant.warp, { value: 1, duration: 0.12 }, T_WIND);
    tl.to(giant.glitch, { value: 0.35, duration: 0.1 }, T_WIND);

    /* S4 · worm's eye: CRUEL SUN on the fingertip */
    c.shot(T_S4, { position: [0.55, 0.82, 2.7], target: [0, 2.8, -1.4], fov: 54 }, {
      to: { position: [0.18, 0.76, 2.2], target: [0, 2.85, -1.4], fov: 52 },
      hold: T_HURL - T_S4,
      ease: 'sine.inOut',
      roll: 0.05,
      rollTo: -0.03,
    });
    tl.call(() => {
      fx.haze(SUN, 0.7, 1.0);
      fx.edgeGlow(LION, 0.2, 0.2);
    }, [], T_S4);

    // the fighting-game cut-in: his eyes and moustache, a sun glint flashing in the eye
    const band = c.cutIn(T_CUTIN, {
      focus: EYES,
      zoom: 0.155,
      from: 'right',
      y: 0.76,
      height: 0.21,
      slant: 5,
      label: 'THE ONE',
      sublabel: 'ザ・ワン · mezzogiorno',
      labelFont: 'display',
      colorA: '#A63A0B',
      colorB: PALE,
      in: 0.12,
      hold: 0.46,
      out: 0.12,
      seed: 11,
    });
    {
      const p = band.toWindow(EYE_GLINT[0], EYE_GLINT[1]);
      const S = band.geom.height * 0.5;
      const star = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x - S / 2}px`,
          top: `${p.y - S / 2}px`,
          width: `${S}px`,
          height: `${S}px`,
          background:
            'radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,241,194,0.95) 7%, rgba(255,168,40,0.35) 20%, rgba(255,140,20,0) 42%),' +
            'linear-gradient(90deg, rgba(255,240,200,0) 0%, rgba(255,250,235,0.95) 50%, rgba(255,240,200,0) 100%) center / 100% 4% no-repeat,' +
            'linear-gradient(0deg, rgba(255,240,200,0) 10%, rgba(255,250,235,0.9) 50%, rgba(255,240,200,0) 90%) center / 3% 80% no-repeat',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(star, { opacity: 0, scale: 0.2, rotation: -20 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_CUTIN + 0.14);
      tl.to(star, { rotation: 30, duration: 0.3, ease: 'none' }, T_CUTIN + 0.21);
      tl.to(star, { opacity: 0, scale: 0.5, duration: 0.16, ease: 'power2.in' }, T_CUTIN + 0.42);
      tl.call(() => fx.sfx('rarity_rare', { volume: 0.3, rate: 1.9 }), [], T_CUTIN + 0.14);
    }
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.5, rate: 1.05 });
      fx.sfx('card_whoosh', { volume: 0.38, rate: 1.25 });
    }, [], T_CUTIN);

    // ignition
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.85, rate: 0.9 });
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.7 });
      fx.burst({ count: 1, at: sunAt, life: 0.35, size: 0.9, endScale: 0.2, color: HOT, shape: 'star', spin: 2, intensity: 5 });
      fx.burst({ count: 1, at: sunAt, life: 0.3, size: 0.2, endScale: 4, color: SUN, shape: 'ring', intensity: 3 });
      fx.burst({
        count: 26,
        at: sunAt,
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.2, 3.2] },
        life: [0.2, 0.42],
        size: [0.015, 0.035],
        color: [HOT, SUN, LION],
        drag: 2.5,
        gravity: 1,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
      });
      const l = fx.light(sunAt, { color: SUN, intensity: 18, attack: 0.42, duration: 0.85, distance: 10 });
      followStop = fx.onUpdate(() => l.position.copy(sun.group.position));
      // the sun drinks the light out of the air: embers spiral in from all around it
      embersStop = fx.stream({
        rate: 90,
        count: 0,
        at: sunAt,
        ring: { radius: [1.1, 1.6], axis: 'z' },
        velocity: { radial: [-2.3, -1.7], swirl: [0.4, 0.9] },
        life: [0.5, 0.72],
        size: [0.016, 0.036],
        color: [SUN, LION, PALE],
        drag: 0,
        shape: 'ember',
        intensity: [2, 3.2],
      });
      fx.key({ color: PALE, intensity: 1.1, angle: 0.36, duration: 0.3 });
      fx.post('exposure', expo0 * 0.86, 0.3);
      fx.post('saturation', 1.08, 0.3);
      fx.post('chroma', 0.005, 0.3);
    }, [], T_IGNITE);
    tl.fromTo(sun.group.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: 0.1, y: 0.1, z: 0.1, duration: 0.08, ease: 'expo.out', immediateRender: false }, T_IGNITE);
    tl.to(sun.group.scale, { x: SUN_R, y: SUN_R, z: SUN_R, duration: T_FULL - T_IGNITE - 0.08, ease: 'sine.inOut' }, T_IGNITE + 0.08);
    tl.fromTo(sun.inten, { value: 9 }, { value: 4, duration: 0.42, ease: 'power2.out', immediateRender: false }, T_IGNITE);
    tl.fromTo(sun.coronaI, { value: 0 }, { value: 2.2, duration: 0.3, immediateRender: false }, T_IGNITE);
    tl.fromTo(sun.boil, { value: 0.4 }, { value: 1.0, duration: 0.4, immediateRender: false }, T_IGNITE);
    tl.fromTo(sun.haloI, { value: 0 }, { value: 0.3, duration: 0.4, immediateRender: false }, T_IGNITE);
    tl.fromTo(rays.inten, { value: 0 }, { value: 0.6, duration: 0.45, ease: 'power2.out', immediateRender: false }, T_IGNITE + 0.05);
    tl.fromTo(rays.spin, { value: 0 }, { value: 0.9, duration: T_IMPACT - T_IGNITE, ease: 'none', immediateRender: false }, T_IGNITE);
    tl.to(pool.inten, { value: 1.1, duration: 0.5 }, T_IGNITE);
    tl.to(needle.glow.intensity, { value: 3.2, duration: 0.3 }, T_IGNITE);
    // heat shimmer: refraction ripples rolling off the sun
    for (const t of [0.1, 0.25, 0.38, 0.52]) tl.call(() => fx.shock(sun.group.position, { strength: 0.012, radius: 0.45, duration: 0.42 }), [], T_IGNITE + t);
    // prominences arcing off the limb and falling back
    for (const [t, dx, dy] of [
      [0.12, -0.72, 0.7],
      [0.26, 0.8, 0.56],
      [0.4, 0.12, 1.0],
      [0.55, -0.9, 0.2],
    ] as const) {
      tl.call(() => {
        const r = sun.group.scale.x;
        const p = sun.group.position;
        tmp.set(p.x + dx * r, p.y + dy * r, p.z + 0.05);
        fx.burst({
          count: 12,
          at: tmp,
          spread: 0.03,
          velocity: { dir: [dx, dy, 0.2], cone: 0.35, speed: [0.6, 1.4] },
          life: [0.35, 0.6],
          size: [0.02, 0.045],
          color: [HOT, SUN, LION],
          gravity: 3.2,
          drag: 0.6,
          shape: 'ember',
          hot: 0.6,
          intensity: [2.4, 3.6],
        });
      }, [], T_IGNITE + t);
    }
    tl.call(() => fx.sfx('vfx_flame', { volume: 0.35, rate: 1.25 }), [], T_IGNITE + 0.3);
    c.stamp(T_KANJI, { text: '残酷な太陽', font: 'cjk', x: 0.8, y: 0.56, size: 0.075, color: '#FFE3A6', enter: 'wipe', hold: 0.22, out: 0.12 });

    /* 3.34 · wind-up: the sun lifts and flares, the finger lets go */
    tl.to(sun.group.position, { y: SUN_Y + 0.28, duration: 0.1, ease: 'power2.out' }, T_WIND);
    tl.to(sun.group.scale, { x: SUN_R * 0.9, y: SUN_R * 0.9, z: SUN_R * 0.9, duration: 0.1, ease: 'power2.out' }, T_WIND);
    tl.to(sun.boil, { value: 1.5, duration: 0.1 }, T_WIND);
    tl.to(sun.coronaI, { value: 3.0, duration: 0.1 }, T_WIND);
    tl.to(rays.inten, { value: 0.95, duration: 0.1 }, T_WIND);
    tl.to(needle.glow.intensity, { value: 0, duration: 0.1 }, T_WIND);
    tl.call(() => {
      embersStop?.();
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.8 });
      fx.post('exposure', expo0 * 0.98, 0.1);
    }, [], T_WIND);

    /* S5 · over P2's row: the drop, in bullet time, then IMPACT */
    c.shot(T_HURL, SHOT.overTable(1, { yaw: 60, pitch: 11, dist: 7.0, fov: 40, target: [0, 1.3, -0.6] }), {
      to: SHOT.overTable(1, { yaw: 54, pitch: 8, dist: 6.2, fov: 40, target: [0, 1.0, -0.6] }),
      hold: T_AXE - T_HURL,
      ease: 'power1.out',
      roll: -0.04,
      rollTo: 0.02,
    });
    c.ramp(T_HURL + 0.14, 0.28, { in: 0.03, hold: 0.1, out: 0.05 });
    const diveFrom = SUN_Y + 0.28;
    const diveTo = ground.y + 0.12;
    const D_DIVE = T_IMPACT - T_HURL;
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.75, rate: 0.55 });
      cometStop = fx.trail(sun.group, { color: SUN, width: 0.36, length: 16, intensity: 3.2 });
      // the light leaves the sky
      fx.post('exposure', expo0 * 0.92, 0.1);
      fx.ambience(0.45, 0.1);
      fx.edgeGlow(LION, 0.0, 0.2);
    }, [], T_HURL);
    tl.to(sun.group.position, { y: diveTo, duration: D_DIVE, ease: 'power2.in' }, T_HURL);
    tl.to(sun.group.scale, { x: 0.3, y: 0.3, z: 0.3, duration: D_DIVE, ease: 'power2.in' }, T_HURL);
    // sparks shed along the dive (power2.in: height fraction k² at time fraction k)
    for (const k of [0.25, 0.5, 0.72, 0.9]) {
      const y = diveFrom + (diveTo - diveFrom) * k * k;
      tl.call(() => {
        fx.burst({
          count: 10,
          at: [ground.x, y, ground.z],
          spread: 0.12,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.5, 1.6] },
          life: [0.25, 0.45],
          size: [0.015, 0.035],
          color: [HOT, SUN, LION],
          drag: 1.5,
          gravity: 1.5,
          shape: 'ember',
          intensity: 3,
        });
      }, [], T_HURL + D_DIVE * k);
    }

    /* 3.76 · IMPACT: gold-white explosion (signature SFX) */
    tl.set(sun.group, { visible: false }, T_IMPACT);
    tl.set(needle.mesh, { visible: false }, T_IMPACT);
    tl.call(() => {
      followStop?.();
      faceStop();
      cometStop?.(0.15);
      fx.sfx(character.vfx.sfxKey || 'mythic_explosion', { volume: 1 });
      fx.sfx('vfx_impact', { volume: 0.55, rate: 0.75 });
      fx.sfx('card_place', { volume: 0.4, rate: 0.9, delay: 0.25 });
      fx.sfx('card_place', { volume: 0.32, rate: 1.1, delay: 0.42 });
      fx.hitStop(0.1, 0.05);
      fx.shake(0.95);
      fx.fov(7);
      rig.kick(0, -0.1, 0.04);
      fx.flash(HOT, 0.16, 0.24);
      fx.post('exposure', expo0 * 1.14, 0.04);
      fx.post('chroma', 0.012, 0.04);
      fx.post('bloomStrength', bloom0 * 1.25, 0.05);
      fx.shock(ground, { strength: 0.045, radius: 0.95, duration: 0.6 });
      fx.haze(HOT, 0.5, 0.6);
      fx.ambience(0.95, 0.04);
      fx.key({ color: HOT, intensity: 2.4, angle: 0.5, duration: 0.04 });
      fx.pedestalGlow(HOT, 7, 0.04);
      fx.pedestalKick(36, 1.8);
      fx.light([ground.x, ground.y + 0.8, ground.z + 0.4], { color: HOT, intensity: 45, duration: 0.45, distance: 14 });
      fx.light([ground.x, 0.6, ground.z], { color: LION, intensity: 25, duration: 0.6, distance: 18 });
      tmp.set(ground.x, ground.y + 0.2, ground.z);
      fx.sphere(tmp, { mode: 'energy', color: SUN, radius: 1.3, duration: 0.4, grow: 0.08, intensity: 3 });
      fx.sphere(ground, { mode: 'shell', color: SUN, radius: 4.8, duration: 0.4, intensity: 1.2 });
      fx.pillar(ground, { color: SUN, radius: 0.7, height: 7, duration: 0.32, intensity: 3.4, swirl: 1.4 });
      fx.shockwave([ground.x, ground.y + 0.4, ground.z], { color: HOT, radius: 2.4, duration: 0.3, facing: 'camera', intensity: 4 });
      fx.shockwave([ground.x, ground.y + 0.02, ground.z], { color: PALE, radius: 1.6, duration: 0.32, thickness: 0.1, intensity: 4 });
      fx.crack([ground.x, ground.y + 0.006, ground.z], { color: SUN, radius: 0.9, duration: 1.1, intensity: 5, scale: 3.6 });
      ring.mesh.visible = true;
      // white-gold sparks, travertine chips, falling embers, a little warm smoke
      fx.burst({
        count: 90,
        at: tmp,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI * 0.6, speed: [3, 8] },
        life: [0.25, 0.55],
        size: [0.025, 0.06],
        color: [HOT, PALE, SUN],
        drag: 2,
        gravity: 5,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.4,
      });
      fx.burst({
        count: 26,
        at: [ground.x, ground.y + 0.05, ground.z],
        ring: { radius: [0.2, 0.7] },
        velocity: { radial: [1.5, 3.5], dir: [0, 1, 0], cone: 0.6, speed: [1.5, 3.5] },
        life: [0.5, 0.85],
        size: [0.03, 0.06],
        color: [TRAVERTINE, PALE, SUN],
        gravity: 9,
        drag: 0.8,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 50,
        at: tmp,
        spread: 0.2,
        velocity: { dir: [0, 1, 0], cone: 1.3, speed: [1.5, 4] },
        life: [0.5, 0.85],
        size: [0.018, 0.04],
        color: [SUN, LION, HOT],
        drag: 1.4,
        gravity: 2.5,
        shape: 'ember',
        intensity: 3,
      });
      fx.burst({
        count: 14,
        at: [ground.x, ground.y + 0.15, ground.z],
        ring: { radius: [0.3, 0.8] },
        velocity: { radial: [0.6, 1.4], dir: [0, 1, 0], cone: 0.5, speed: [0.2, 0.6] },
        life: [0.6, 1.0],
        size: [0.25, 0.45],
        endScale: 2.2,
        color: [SMOKE, SMOKE_DARK],
        drag: 2,
        gravity: -0.2,
        shape: 'smoke',
        spin: [-1, 1],
        blend: 'alpha',
        intensity: 0.7,
      });
      // every placed slab jumps as the ring reaches it
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - ground.x, p.z - ground.z);
        const delay = ringArrival(d);
        fx.jolt(s.group, { height: 0.42 + Math.random() * 0.22, tilt: 0.32, duration: 0.6, delay });
        fx.burst({
          count: 6,
          at: [p.x, 0.12, p.z],
          ring: { radius: [0.4, 0.7] },
          velocity: { radial: [0.4, 1.2], dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
          life: [0.35, 0.6],
          size: [0.015, 0.03],
          color: [SUN, PALE, LION],
          gravity: 2,
          drag: 1.5,
          shape: 'ember',
          intensity: 2.4,
          delay,
        });
      }
    }, [], T_IMPACT);
    tl.set(ring.inten, { value: 3.2 }, T_IMPACT);
    tl.fromTo(ring.prog, { value: 0 }, { value: 1, duration: RING_DUR, ease: 'power2.out', immediateRender: false }, T_IMPACT);
    tl.to(ring.inten, { value: 0, duration: 0.25, ease: 'power1.in' }, T_IMPACT + RING_DUR - 0.25);
    tl.to(dial.inten, { value: 5.5, duration: 0.03 }, T_IMPACT);
    tl.to(dial.inten, { value: 0, duration: 0.4, ease: 'power2.out' }, T_IMPACT + 0.05);
    tl.to(trav.inten, { value: 1.15, duration: 0.05 }, T_IMPACT);
    tl.to(trav.inten, { value: 0, duration: 0.3, ease: 'power2.out' }, T_IMPACT + 0.08);
    tl.to(pool.inten, { value: 3, duration: 0.04 }, T_IMPACT);
    tl.to(pool.inten, { value: 0, duration: 0.35, ease: 'power2.out' }, T_IMPACT + 0.06);
    // the glare is short: exposure is back at baseline before Rhitta swings, so the axe and the lion read
    tl.call(() => {
      fx.post('exposure', expo0, 0.18);
      fx.post('chroma', 0, 0.3);
      fx.post('bloomStrength', bloom0, 0.3);
      fx.ambience(0.8, 0.25);
      fx.key({ intensity: 1.4, duration: 0.25 });
      fx.pedestalGlow(SUN, 3, 0.25);
    }, [], T_IMPACT + 0.06);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */

    /* S6 · DIVINE AXE RHITTA sweeps through the glare; the slab in its wake */
    c.shot(T_AXE, { position: [0, 2.3, 5.9], target: [0, 1.05, -0.55], fov: 46 }, {
      to: { position: [0, 1.3, 4.7], target: [0, 1.58, -0.55], fov: 44 },
      hold: T_HERO - T_AXE + 0.14,
      ease: 'power2.inOut',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO + 0.06, 'sine.inOut');
    tl.set(axe.pivot.scale, { x: 1, y: 1, z: 1 }, T_AXE);
    tl.set(axe.rim, { value: 3.4 }, T_AXE);
    tl.fromTo(axe.pivot.rotation, { z: AXE_FROM }, { z: AXE_TO, duration: D_AXE, ease: 'power2.inOut', immediateRender: false }, T_AXE);
    tl.call(() => {
      fx.sfx('mythic_sword_draw', { volume: 0.85, rate: 0.7 });
      edgeTrail = fx.trail(axe.edge, { color: SUN, width: 0.34, length: 26, intensity: 3.4 });
      tipTrail = fx.trail(axe.tip, { color: PALE, width: 0.14, length: 22, intensity: 3 });
    }, [], T_AXE);
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.6, rate: 0.62 });
      fx.sfx('card_whoosh', { volume: 0.6, rate: 0.5 });
      fx.slash([rest.position.x, rest.position.y - 0.05, rest.position.z + 0.75], {
        color: PALE,
        length: 6,
        width: 0.14,
        duration: 0.34,
        intensity: 4.2,
        angle: Math.PI,
        curve: 0.55,
      });
      fx.shake(0.3);
      fx.fov(-3);
    }, [], T_REVEAL - 0.03);
    tl.call(() => {
      edgeTrail?.(0.2);
      tipTrail?.(0.2);
    }, [], T_AXE + D_AXE + 0.01);
    tl.set(axe.pivot.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, T_AXE + D_AXE + 0.02);

    // the slab, revealed in the axe's wake: dragged in from the right, swinging round to face us
    reveal(ctx, tl, T_REVEAL);
    enterFrom(ctx, tl, T_REVEAL, { offset: [0.45, 0.06, 0.04], rot: [0.06, -0.5, 0.16], duration: 0.5, ease: 'power3.out' });
    tl.call(() => {
      slab.pulse(2.4, 0.5);
      slab.sweep(0.55, 2.2);
      slabPoint(ctx, 0.5, 0, 0.06, tmp);
      fx.burst({
        count: 22,
        at: tmp,
        spread: [0.04, 0.6, 0.04],
        velocity: { dir: [1, 0.3, 0], cone: 0.5, speed: [1, 2.6] },
        life: [0.25, 0.5],
        size: [0.015, 0.032],
        color: [PALE, SUN],
        drag: 2,
        gravity: 3,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.6,
        intensity: 2.8,
      });
      fx.light([rest.position.x + 1.3, rest.position.y + 0.6, rest.position.z + 1.6], { color: PALE, intensity: 4, duration: 0.6, distance: 6 });
    }, [], T_REVEAL);

    /* THE LION: emblem burned in front, mane as a slow-turning sun halo behind; the hero frame */
    tl.call(() => {
      stamp.mesh.visible = true;
      halo.mesh.visible = true;
      stamp.mesh.position.set(rest.position.x, rest.position.y + 0.03, rest.position.z + 1.05);
      stampStop = fx.onUpdate(() => stamp.mesh.quaternion.copy(fx.camera.quaternion));
      fx.sfx('vfx_aura', { volume: 0.65, rate: 0.88 });
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.6 });
      fx.edgeGlow(LION, 0.38, 0.08);
      fx.ambience(0.45, 0.3);
      fx.pedestalGlow(SUN, 3, 0.3);
      // behind the slab, so it rims the frame instead of glaring on the glass
      fx.light([rest.position.x, rest.position.y + 0.3, rest.position.z - 0.9], { color: LION, intensity: 10, duration: 0.8, distance: 5 });
      fx.burst({
        count: 36,
        at: rest.position,
        ring: { radius: [1.0, 1.4], axis: 'z' },
        velocity: { radial: [0.3, 0.9], swirl: [0.2, 0.6] },
        life: [0.5, 0.9],
        size: [0.016, 0.034],
        color: [LION, SUN, HOT],
        drag: 0.8,
        gravity: -0.4,
        shape: 'ember',
        intensity: [2, 3],
      });
    }, [], T_LION);
    tl.fromTo(stamp.prog, { value: 0 }, { value: 1.08, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_LION);
    tl.fromTo(stamp.inten, { value: 3.0 }, { value: 0, duration: 0.24, ease: 'power1.out', immediateRender: false }, T_LION + 0.04);
    tl.fromTo(stamp.mesh.scale, { x: 1.25, y: 1.25 }, { x: 0.96, y: 0.96, duration: 0.28, ease: 'power2.out', immediateRender: false }, T_LION);
    tl.call(() => {
      stampStop?.();
      stamp.mesh.visible = false;
    }, [], T_LION + 0.3);
    tl.fromTo(halo.prog, { value: 0 }, { value: 1.08, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_LION + 0.03);
    tl.fromTo(halo.inten, { value: 0 }, { value: 2.4, duration: 0.05, immediateRender: false }, T_LION + 0.03);
    tl.to(halo.inten, { value: 0.9, duration: 0.35, ease: 'power2.out' }, T_LION + 0.12);
    tl.to(halo.inten, { value: 0, duration: 0.45, ease: 'power1.in' }, T_SETTLE - 0.4);
    tl.fromTo(halo.mesh.rotation, { z: 0.2 }, { z: -0.55, duration: T_SETTLE - T_LION, ease: 'power1.out', immediateRender: false }, T_LION + 0.03);
    tl.call(() => {
      halo.mesh.visible = false;
      fx.edgeGlow(LION, 0.1, 0.4);
    }, [], T_SETTLE + 0.06);

    c.heroFrame(T_HERO, { color: SUN, flare: false });
    c.flare(T_HERO, plaqueTop, { color: '#FFE2B0', width: 7, height: 0.5, in: 0.05, out: 0.9, peak: 0.9 });
    // heat motes rising off the slab in the hero light
    tl.call(() => {
      fx.burst({
        count: 30,
        at: [rest.position.x, rest.position.y - 0.9, rest.position.z],
        spread: [0.7, 0.1, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.25, 0.6] },
        life: [0.8, 1.2],
        size: [0.012, 0.026],
        color: [SUN, PALE, LION],
        drag: 0.6,
        gravity: -0.3,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_HERO + 0.1);

    /* his sun buckle glints · a proud lean back (he looks down on you) · settle */
    tl.call(() => {
      portraitPoint(ctx, BUCKLE[0], BUCKLE[1], 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.26, endScale: 0.25, color: HOT, shape: 'star', spin: 2.5, intensity: 3.6 });
      fx.burst({ count: 1, at: tmp, life: 0.26, size: 0.1, endScale: 2.4, color: PALE, shape: 'ring', intensity: 2 });
      fx.sfx('rarity_rare', { volume: 0.32, rate: 1.75 });
    }, [], T_GLINT);
    tl.to(slab.body.rotation, { x: -0.06, duration: 0.2, ease: 'power2.out' }, T_LEAN);
    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default cruelSun;
