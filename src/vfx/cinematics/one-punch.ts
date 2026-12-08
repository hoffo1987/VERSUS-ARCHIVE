import * as THREE from 'three/webgpu';
import {
  float,
  vec3,
  uv,
  uniform,
  color,
  abs,
  cos,
  floor,
  fract,
  hash,
  length,
  max,
  smoothstep,
  step,
  mix,
  sin,
  positionLocal,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash, slabPoint, mixHex } from '../choreo';
import { _internal } from '../meshFx';
import { cutscene, orbit } from '../cutscene';

/**
 * PUGNO SERIO — Saitama (One-Punch Man). Mini-cutscene, ~5.7 s of timeline (+0.45 s director prelude;
 * real time ≈ +0.6 s for the hit-stops and the slow-motion of the table quake).
 *
 * The joke of One-Punch Man is the shape of the whole thing: a build-up worthy of the end of the world, a hero
 * who could not care less, ONE punch that splits the sky, and «OK.». The cutscene is built on that rhythm.
 *
 *  ACT I · PRESAGIO
 *  S1  0.00–1.10  CLOSE, side, level · THE LEAF. The vault is dark and dead silent after the mythic alarm. A single
 *                 dry autumn leaf (TSL leaf: pointed blade, midrib, veins, curled) rocks down through the key cone
 *                 like a pendulum, the camera tilting down with it (the anime's trademark "silence + one leaf"
 *                 before a fight). Only a faint breath of wind.
 *                 Caption: «Sono solo uno che fa l'eroe per hobby.» (趣味でヒーローをやっている者だ).
 *  S2  1.10–2.05  MEDIUM, locked-off, from above · THE PARCEL. *click* — somebody just switches the lights on, a
 *                 fluorescent stutter, plain office light. The slab drops 30 cm onto the pedestal like a parcel,
 *                 its white hero cape unfurling and flopping down: one dust puff, a polite card_place. The leaf
 *                 lands softly on its top edge. Awkward hold… a lone breeze stirs the cape and blows the leaf away.
 *
 *  ACT II · MANIFESTAZIONE
 *  S3  2.05–2.62  WORM'S EYE, dutch · SERIOUS MODE. Snap to dark, red-gold key. Saitama towers in the haze behind
 *                 the pedestal (giant duotone apparition, red ink on gold), the cape whipping up in a rising
 *                 wind, manga focus lines. Double fighting-game cut-in: the EYES (serious face) from the right,
 *                 «SERIE SERIA», then the red GLOVE from the left, «マジ殴り — pugno serio».
 *  S4  2.62–3.10  CRASH ZOOM, frontal, high · WIND-UP. Focus-line cone converging on the glove, the slab leaning
 *                 back, the air dead still, a red-gold knuckle glint.
 *      3.10       ONE PUNCH. The cape whips taut, a B&W negative impact frame (the apparition flips to negative
 *                 too) inside a 0.13 s hit-stop, then gold-white flash; speed lines and sparks blast at the lens.
 *  S5  3.10–3.75  (continuous) BLOWN BACK to a wide shot · THE TABLE. A single colossal red-gold ring sweeps the
 *                 whole table — SPEED RAMP 0.3× as it passes: every slab on the table is flung up and hangs in the
 *                 air (the jolts ride the cutscene timeline, so they slow down too), dust and grit are blown off
 *                 the travertine, embers rain, the giant Saitama tears apart (glitch + ripple) in the blast.
 *  S6  3.75–4.40  LOOKING STRAIGHT UP, dutch · THE SKY. The Serious Punch vs Boros blew away the clouds of the
 *                 whole planet: a deck of storm clouds hangs over the vault (TSL fbm, polar tear streaks), the
 *                 blast column punches through it and a ragged hole rips open in seconds, a gold-burning rim
 *                 racing outwards, clean blue daylight pouring in.
 *
 *  ACT III · HERO FRAME
 *  S7  4.40–5.70  MEDIUM → mythic pose · THE HERO. Daylight falls from the torn sky in a soft shaft behind the slab;
 *                 heroFrame (hot narrow key, flare, kintsugi ring) and the title card at 4.46. The cape flutters
 *                 in the breeze — the classic hero-in-the-wind shot… then a manga balloon pops out of the slab:
 *                 «OK.» (deadpan), and *ting* — the bald-head shine. The cape rolls away, settle by 5.66.
 *
 * Sound (sparse on purpose, the character's theme plays underneath): wind breath · ui_click (the light switch) ·
 * card_place · breeze · clash_standoff (serious mode) · mythic_charge + whooshes under the cut-ins · stat_tick glint ·
 * mythic_punch (the signature) · mythic_rumble + clatter · mythic_thunder (the sky) · ui_click «OK.» · mythic_coin ting.
 */

type FU = THREE.UniformNode<'float', number>;

const GOLD = '#FFD21F';
const RED = '#D7262E';
const HOT = '#FFF4E0';
const PLAIN_LIGHT = '#FFF1DE';
const DULL = '#7E786E';
const DUST = '#B9B09F';
const DUST_DARK = '#7B7468';
const GRIT = '#E4DCCB';
const GLINT = mixHex(RED, GOLD, 0.55);
const CAPE = '#F3EFE6';
const PAPER = '#F7F3EA';
const INK = '#16171A';
const CLOUD_DARK = '#1E1C1B';
const CLOUD_MID = '#3B3734';
const SKY = '#7FB4E6';
const SKY_CORE = '#FFF2D2';
const SUN = '#FFE7B8';

/* Saitama's portrait, slab-local coordinates (x, y on the face) */
const FIST = [-0.2, -0.2] as const;
const KNUCKLE = [-0.15, -0.1] as const;
const HEAD = [0.05, 0.29] as const;

/* the table-wide shockwave: expansion law shared by the ring, the jolts and the dust */
const RING_R = 13;
const RING_DUR = 1.1;
const RING_EASE = 'power1.out';
/** Seconds for the (quadratic ease-out) ring of radius RING_R to reach distance d. */
const ringArrival = (d: number): number => RING_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / RING_R)));
/** "Plain office lighting": room lights on, no drama — low enough that the white portrait never blows out. */
const KEY_PLAIN = 0.5;
const AMB_PLAIN = 0.5;

const UP = new THREE.Vector3(0, 1, 0);

/* ── manga speed lines: an open cone of streaks, apex on the fist, mouth at the lens ─────────
   Each angular cell may hold one line spanning v ∈ [tail, head] (v = 0 apex, 1 mouth), jittered
   per line. Animating `tail` 1→0 draws converging focus lines; 0→1.4 makes them fly past the
   camera. Kept visible (inten 0 = invisible, additive) so its pipeline compiles up front.     */
interface SpeedCone {
  mesh: THREE.Mesh;
  head: FU;
  tail: FU;
  inten: FU;
}

function makeSpeedCone(fx: FxScope, o: { length: number; radius: number; lines: number; seed: number; density: number }): SpeedCone {
  const head = uniform(1.3);
  const tail = uniform(0);
  const inten = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const u = uv().x.mul(o.lines);
  const v = uv().y;
  const cell = floor(u);
  const h1 = hash(cell.add(o.seed));
  const h2 = hash(cell.add(o.seed + 101));
  const h3 = hash(cell.add(o.seed + 257));
  const exists = step(1 - o.density, h1);
  const halfW = h2.mul(0.2).add(0.05);
  const line = smoothstep(halfW, halfW.mul(0.2), abs(fract(u).sub(0.5)));
  const t0 = tail.add(h3.mul(0.3));
  const t1 = head.sub(h2.mul(0.25));
  const along = smoothstep(t0, t0.add(0.05), v).mul(smoothstep(t1, t1.sub(0.1), v));
  const apex = smoothstep(0.02, 0.14, v);
  const tint = mix(color(RED), color(GOLD), h3.mul(1.5).min(1.0));
  mat.colorNode = tint.add(vec3(1, 1, 1).mul(line.pow(4.0).mul(0.6))).mul(inten);
  mat.opacityNode = line.mul(along).mul(exists).mul(apex).min(1.0);
  const geo = new THREE.CylinderGeometry(o.radius, 0.03, o.length, 128, 1, true);
  geo.translate(0, o.length / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, head, tail, inten };
}

const _dir = new THREE.Vector3();
function aimCone(cone: SpeedCone, from: THREE.Vector3, to: THREE.Vector3): void {
  cone.mesh.position.copy(from);
  _dir.subVectors(to, from).normalize();
  cone.mesh.quaternion.setFromUnitVectors(UP, _dir);
}

/**
 * Dust and grit blown off the table top by the ring: points sampled on a band of radius `r`
 * around `c`, clipped to the table, pushed radially just above the surface.
 */
function tableDust(fx: FxScope, c: THREE.Vector3, r: number, n: number, delay: number): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const rr = r + (Math.random() - 0.5) * 1.2;
    const x = c.x + Math.cos(a) * rr;
    const z = c.z + Math.sin(a) * rr;
    if (Math.abs(x) > 8.3 || z < -3.4 || z > 2.85) continue;
    const dir = [Math.cos(a), 0.1, Math.sin(a)] as const;
    const d = delay + Math.random() * 0.04;
    fx.burst({
      count: 3,
      at: [x, 0.09, z],
      spread: [0.25, 0.02, 0.25],
      velocity: { dir, cone: 0.3, speed: [2.5, 6] },
      life: [0.45, 0.85],
      size: [0.2, 0.42],
      endScale: 2.3,
      color: [DUST, DUST_DARK, DUST_DARK],
      drag: 3,
      gravity: 0.25,
      shape: 'smoke',
      blend: 'alpha',
      intensity: 0.62,
      delay: d,
    });
    fx.burst({
      count: 2,
      at: [x, 0.07, z],
      spread: [0.2, 0.01, 0.2],
      velocity: { dir, cone: 0.15, speed: [6, 11] },
      life: [0.25, 0.5],
      size: [0.045, 0.075],
      color: GRIT,
      drag: 2.5,
      gravity: 2,
      shape: 'dot',
      stretch: 0.05,
      blend: 'alpha',
      intensity: 0.85,
      delay: d,
    });
  }
}

/* ── the table-wide ring: a crisp gold core inside a red halo, no interior fill ─────────── */
interface TableRing {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

function makeTableRing(fx: FxScope, radius: number): TableRing {
  const prog = uniform(0);
  const inten = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const r = length(uv().sub(0.5)).mul(2.0);
  const d = r.sub(prog);
  const ad = abs(d);
  const core = smoothstep(0.0055, 0.0, ad);
  const halo = smoothstep(0.035, 0.0, ad).mul(0.55);
  const wake = smoothstep(-0.07, 0.0, d).mul(step(d, 0.0)).mul(0.12);
  const life = float(1).sub(prog).pow(0.7).mul(smoothstep(0.0, 0.03, prog));
  mat.colorNode = color(GOLD)
    .mul(core)
    .add(vec3(1, 1, 1).mul(core.mul(0.6)))
    .add(color(RED).mul(halo.add(wake)))
    .mul(inten);
  mat.opacityNode = core.add(halo).add(wake).mul(life).mul(step(r, 1.0)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, prog, inten };
}

/* ── the bald-head shine: a crisp four-point anime sparkle (plus faint diagonals) ───────── */
interface Glint {
  group: THREE.Group;
  mesh: THREE.Mesh;
  inten: FU;
}

function makeGlint(fx: FxScope): Glint {
  const inten = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const ax = abs(q.x);
  const ay = abs(q.y);
  const r = length(q);
  const rays = smoothstep(0.035, 0.0, ay)
    .mul(float(1).sub(ax).max(0.0).pow(2.4))
    .max(smoothstep(0.035, 0.0, ax).mul(float(1).sub(ay).max(0.0).pow(2.4)));
  const d1 = abs(q.x.sub(q.y)).mul(0.7071);
  const d2 = abs(q.x.add(q.y)).mul(0.7071);
  const diag = smoothstep(0.022, 0.0, d1)
    .max(smoothstep(0.022, 0.0, d2))
    .mul(float(1).sub(r.mul(2.2)).max(0.0).pow(2.0))
    .mul(0.55);
  const core = smoothstep(0.14, 0.0, r);
  mat.colorNode = color('#FFF7E2').mul(inten);
  mat.opacityNode = rays.add(diag).add(core).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  mesh.scale.set(0.01, 0.01, 1);
  const group = new THREE.Group();
  group.add(mesh);
  fx.add(group);
  return { group, mesh, inten };
}

/* ── Saitama's white hero cape, hung behind the slab ───────────────────────────────────────
   A plane displaced in TSL, laid out in slab-BODY space (the mesh copies slab.body's world matrix
   every frame, so it follows drop, squash, wind-up and jab). Its top edge is narrower than the
   slab and sits 0.2 below its top, so the "shoulders" stay hidden and the cloth only shows where
   it flares out at the sides and below. `len` 0 rolls it up to a zero-area line behind the slab:
   that is how it waits (invisible, but drawn, so its lit pipeline compiles during the director's
   prelude instead of hitching at the reveal) and how it leaves before the final beat.          */
interface Cape {
  mesh: THREE.Mesh;
  /** Cloth clock (advanced by scaled dt: it freezes with the hit-stop). */
  time: FU;
  /** Idle flutter 0..1. */
  wind: FU;
  /** Gale streaming it back (and flapping) 0..1. */
  blow: FU;
  /** 0 rolled up behind the slab … 1 hanging full length. */
  len: FU;
}

const CAPE_TOP = 0.6;
const CAPE_Z = -0.085;
/* hem ~ at the slab's bottom edge: the cloth shows as flared, fluttering wings, never as a stand on the pedestal */
const CAPE_LEN = 1.4;
const CAPE_TOP_W = 0.84;
const CAPE_HEM_W = 1.32;

function makeCape(fx: FxScope): Cape {
  const time = uniform(0);
  const wind = uniform(0);
  const blow = uniform(0);
  const len = uniform(0);
  const tint = uniform(new THREE.Color(CAPE));
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.92, metalness: 0 }));
  const s = float(0.5).sub(positionLocal.y); // 0 shoulders … 1 hem
  const xr = positionLocal.x; // -0.5 … 0.5
  const amp = s.pow(1.4);
  const ph = s.mul(6.2).sub(time.mul(5.4)).add(xr.mul(2.6));
  const ripple = sin(ph).mul(0.16).add(sin(s.mul(11.0).sub(time.mul(8.7)).add(xr.mul(5.1))).mul(0.06));
  const flap = sin(s.mul(19.0).sub(time.mul(31.0)).add(xr.mul(3.3)));
  const flutter = wind.add(blow).min(1.0);
  // vertical drape folds fanning out from the shoulders (always there; the breeze slides them sideways)
  const fold = sin(
    xr
      .mul(Math.PI * 11)
      .add(0.7)
      .add(sin(s.mul(4.0).sub(time.mul(3.1))).mul(wind).mul(0.9))
      .add(flap.mul(blow).mul(0.5)),
  );
  const width = mix(float(CAPE_TOP_W), mix(float(CAPE_TOP_W), float(CAPE_HEM_W), s.pow(0.75)), len);
  const sway = sin(s.mul(3.1).sub(time.mul(3.3))).mul(wind).mul(amp).mul(0.18);
  // wavy side edges (the front camera only sees x/y): they breathe in and out, gently even in still air
  const edge = xr
    .mul(2.0)
    .mul(s)
    .mul(sin(s.mul(7.5).add(0.6)).mul(0.025).add(sin(s.mul(8.0).sub(time.mul(4.2)).add(xr.mul(3.0))).mul(flutter).mul(0.05)));
  // scalloped hem: the drape folds plus a wave running along it in the wind
  const hem = s.mul(s).mul(fold.mul(0.035).add(sin(xr.mul(10.0).sub(time.mul(4.0))).mul(flutter.mul(0.05).add(0.012))));
  // every offset from the shoulder line scales with `len`, so len 0 collapses to a line (zero area)
  const dy = s.mul(-CAPE_LEN).add(blow.mul(s.pow(1.2)).mul(CAPE_LEN * 0.85)).add(hem);
  const dz = s
    .mul(-0.05)
    .sub(s.mul(s).mul(0.25)) // bowed backwards, away from the slab
    .add(fold.mul(s).mul(0.012))
    .add(ripple.mul(wind).mul(amp))
    .sub(blow.mul(s).mul(CAPE_LEN * 0.8))
    .add(flap.mul(blow).mul(amp).mul(0.1));
  mat.positionNode = vec3(xr.mul(width).add(sway.add(edge).mul(len)), dy.mul(len).add(CAPE_TOP), dz.mul(len).add(CAPE_Z));
  // fake fold shading riding the same waves (the plane keeps its flat normal)
  const shade = float(0.86)
    .add(fold.mul(s.mul(0.65).add(0.35)).mul(0.13))
    .add(sin(ph.add(1.3)).mul(flutter).mul(0.1))
    .add(flap.mul(blow).mul(amp).mul(0.06))
    .sub(s.mul(0.06));
  mat.colorNode = tint.mul(shade);
  // emissive lift: white cloth, not grey, under the grazing key light of the dim vault
  mat.emissiveNode = tint.mul(shade).mul(0.28);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 12, 24), mat);
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, time, wind, blow, len };
}

/* ── the deadpan «OK.» manga balloon: canvas lettering drawn once, popped from its tail tip ── */
const OK_FONT = (px: number): string => `700 ${px}px Oswald, "Arial Black", Impact, sans-serif`;
if (typeof document !== 'undefined' && document.fonts) void document.fonts.load(OK_FONT(160), 'OK.').catch(() => undefined);
const OK_CW = 512;
const OK_CH = 320;
/** World size of the balloon plane. */
const OK_W = 0.8;
const OK_H = (OK_W * OK_CH) / OK_CW;
/** Tail tip on the canvas (px) and on the plane (world, from its centre). */
const OK_TIP_PX = [30, 300] as const;
const OK_TIP = [(OK_TIP_PX[0] / OK_CW - 0.5) * OK_W, (0.5 - OK_TIP_PX[1] / OK_CH) * OK_H] as const;
/** Where the tail tip lands, camera-right of the bald head: right on the slab's edge. */
const OK_TIP_RIGHT = 0.47;

function drawBalloon(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, OK_CW, OK_CH);
  c.lineJoin = 'round';
  c.lineWidth = 14;
  c.strokeStyle = INK;
  c.fillStyle = PAPER;
  const tail = (): void => {
    c.beginPath();
    c.moveTo(180, 194);
    c.quadraticCurveTo(112, 262, OK_TIP_PX[0], OK_TIP_PX[1]);
    c.quadraticCurveTo(140, 272, 238, 222);
    c.closePath();
  };
  const body = (): void => {
    c.beginPath();
    c.ellipse(306, 142, 184, 112, -0.05, 0, Math.PI * 2);
  };
  // ink both outlines, then paper both fills: one balloon with a single outer keyline
  tail();
  c.stroke();
  body();
  c.stroke();
  tail();
  c.fill();
  body();
  c.fill();
  let size = 170;
  c.font = OK_FONT(size);
  const w = c.measureText('OK.').width;
  if (w > 250) size = Math.floor((size * 250) / w);
  c.font = OK_FONT(size);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = INK;
  c.fillText('OK.', 304, 150);
}

interface Balloon {
  /** Placed + oriented at its line. */
  anchor: THREE.Group;
  /** Scale / wobble around the tail tip. */
  pop: THREE.Group;
}

function makeBalloon(fx: FxScope): Balloon {
  const canvas = document.createElement('canvas');
  canvas.width = OK_CW;
  canvas.height = OK_CH;
  drawBalloon(canvas);
  const tex = fx.track(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (document.fonts && !document.fonts.check(OK_FONT(160), 'OK.')) {
    void document.fonts
      .load(OK_FONT(160), 'OK.')
      .then(() => {
        if (fx.isDisposed) return;
        drawBalloon(canvas);
        tex.needsUpdate = true;
      })
      .catch(() => undefined);
  }
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  mat.map = tex;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(OK_W, OK_H), mat);
  mesh.position.set(-OK_TIP[0], -OK_TIP[1], 0);
  mesh.renderOrder = 38;
  mesh.frustumCulled = false;
  // sub-pixel but drawn from the first frame: the pipeline compiles during the prelude
  const pop = new THREE.Group();
  pop.scale.set(0.001, 0.001, 1);
  pop.add(mesh);
  const anchor = new THREE.Group();
  anchor.add(pop);
  fx.add(anchor);
  return { anchor, pop };
}

/* ── the dry leaf of the silence: a curled autumn leaf drawn in TSL (blade, midrib, veins, stem) ── */
const LEAF_W = 0.26;
const LEAF_H = 0.36;

function makeLeaf(fx: FxScope): THREE.Mesh {
  const mat = fx.track(
    new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.82, metalness: 0, transparent: true, depthWrite: false }),
  );
  // leaf space: x ∈ [-1, 1] across, y ∈ [-1.25, 1] along the blade (the stem sticks out below -1)
  const x = uv().x.sub(0.5).mul(2.0);
  const y = uv().y.mul(2.25).sub(1.25);
  const ax = abs(x);
  const t = y.add(1.0).mul(0.5).clamp(0.0, 1.0); // 0 base … 1 tip
  const w = sin(t.mul(Math.PI)).pow(0.8).mul(float(0.95).sub(t.mul(0.28))).mul(sin(y.mul(24.0)).mul(0.045).add(1.0));
  const blade = smoothstep(w, w.sub(0.07), ax).mul(step(-1.0, y));
  const stem = smoothstep(0.06, 0.025, ax).mul(step(y, -0.9)).mul(step(-1.22, y));
  const midrib = smoothstep(0.04, 0.0, ax);
  const veins = smoothstep(0.09, 0.0, abs(fract(y.sub(ax.mul(0.9)).mul(4.5)).sub(0.5)))
    .mul(smoothstep(0.06, 0.16, ax))
    .mul(0.7);
  const n = mx_noise_float(vec3(x.mul(2.6), y.mul(2.6), 1.7)).mul(0.5).add(0.5);
  const rim = smoothstep(w.mul(0.45), w, ax);
  const base = mix(color('#DCA243'), color('#A9501C'), n.mul(0.8).add(rim.mul(0.45)).clamp(0.0, 1.0));
  const leafCol = base.mul(float(1).sub(midrib.mul(0.28)).sub(veins.mul(0.22)).sub(rim.mul(0.3)));
  const col = mix(leafCol, color('#5E3215'), stem);
  mat.colorNode = col;
  // lift: a crisp dry leaf even in the dark vault
  mat.emissiveNode = col.mul(0.42);
  mat.opacityNode = blade.max(stem);
  // curl: the blade cups along both axes
  const px = positionLocal.x;
  const py = positionLocal.y;
  mat.positionNode = vec3(px, py, px.mul(px).mul(2.6).add(py.mul(py).mul(0.7)));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(LEAF_W, LEAF_H, 6, 8), mat);
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return mesh;
}

/* ── the storm-cloud deck the Serious Punch blows open ─────────────────────────────────────
   One big horizontal plane over the vault. fbm clouds (shoved outwards as the hole grows), a ragged
   hole whose edge is roughened by the cloud noise and by polar tear streaks, a gold-burning rim, the
   clouds next to it lit gold from below, clean blue daylight inside. `op` 0 = not there at all
   (drawn anyway, so its pipeline compiles during the prelude).                                    */
interface CloudDeck {
  mesh: THREE.Mesh;
  hole: FU;
  burn: FU;
  op: FU;
}

function makeCloudDeck(fx: FxScope, radius: number): CloudDeck {
  const hole = uniform(0);
  const burn = uniform(0);
  const op = uniform(0);
  const time = fx.vfx.simTime;
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const d = p.div(r.max(0.0001));
  const q = p.mul(3.4).sub(d.mul(hole.mul(1.5)));
  const n1 = mx_noise_float(vec3(q.x, q.y, time.mul(0.12)));
  const n2 = mx_noise_float(vec3(q.x.mul(2.6).add(3.1), q.y.mul(2.6).sub(1.7), time.mul(0.2)));
  const n = n1.mul(0.65).add(n2.mul(0.35)).mul(0.5).add(0.5);
  // tear streaks: noise sampled on the circle of directions (no seam) and stretched radially
  const tear = mx_noise_float(vec3(d.mul(13.0), r.mul(2.5).sub(hole.mul(4.0)))).mul(0.5).add(0.5);
  const on = step(0.001, hole);
  const rr = r.add(n.sub(0.5).mul(0.06)).add(tear.sub(0.5).mul(0.07));
  const inside = smoothstep(hole.add(0.012), hole.sub(0.03), rr).mul(on);
  const dr = rr.sub(hole);
  const rim = smoothstep(0.045, 0.0, abs(dr)).mul(on);
  const lit = smoothstep(0.13, 0.0, dr).mul(step(0.0, dr)).mul(on);
  const density = smoothstep(0.26, 0.66, n.add(tear.sub(0.5).mul(lit).mul(0.6)));
  const cloud = mix(color(CLOUD_DARK), color(CLOUD_MID), n.mul(n))
    .add(color(GOLD).mul(lit.pow(2.0).mul(0.9)))
    .add(color(RED).mul(lit.mul(0.18)));
  const rays = mx_noise_float(vec3(d.mul(10.0), time.mul(0.4))).mul(0.5).add(0.5);
  const skyK = smoothstep(0.0, hole.max(0.02), r);
  const sky = mix(color(SKY_CORE), color(SKY), skyK.pow(0.4)).mul(rays.mul(0.3).add(0.8));
  mat.colorNode = mix(cloud, sky, inside).add(color(HOT).mul(rim.mul(burn).mul(2.2)));
  const edge = smoothstep(1.0, 0.72, r);
  mat.opacityNode = max(inside, density.mul(0.97)).max(rim.mul(burn)).mul(edge).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, hole, burn, op };
}

/* ── daylight through the torn sky: a soft half-shaft standing BEHIND the slab (never over the portrait) ── */
interface SunShaft {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeSunShaft(fx: FxScope): SunShaft {
  const inten = uniform(0);
  const time = fx.vfx.simTime;
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const v = uv().y;
  const a = uv().x.mul(Math.PI);
  const n = mx_noise_float(vec3(cos(a).mul(2.2), sin(a).mul(2.2), v.mul(2.4).sub(time.mul(0.3)))).mul(0.5).add(0.5);
  const vert = smoothstep(0.0, 0.3, v).mul(smoothstep(1.0, 0.7, v));
  mat.colorNode = color(SUN).mul(inten).mul(1.5);
  mat.opacityNode = _internal.facing().pow(1.8).mul(vert).mul(n.mul(0.55).add(0.45)).mul(inten).min(1.0);
  const h = 6.4;
  const geo = new THREE.CylinderGeometry(1.7, 1.0, h, 40, 1, true, Math.PI / 2, Math.PI);
  geo.translate(0, h / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/**
 * Jolt a table slab ON THE CUTSCENE TIMELINE (fx.jolt runs on its own clock, so the speed ramp would not slow
 * it): lift + tilt, bounce down. The original transform is captured now and restored on dispose (skip).
 */
function tlJolt(fx: FxScope, tl: gsap.core.Timeline, obj: THREE.Object3D, t: number, o: { height: number; tilt: number; duration: number }): void {
  const p0 = obj.position.clone();
  const r0 = obj.rotation.clone();
  const d = o.duration;
  const rx = (Math.random() - 0.5) * o.tilt;
  const rz = (Math.random() - 0.5) * o.tilt;
  tl.to(obj.position, { y: p0.y + o.height, duration: d * 0.24, ease: 'power2.out' }, t);
  tl.to(obj.rotation, { x: r0.x + rx, z: r0.z + rz, duration: d * 0.24, ease: 'power2.out' }, t);
  tl.to(obj.position, { x: p0.x, y: p0.y, z: p0.z, duration: d * 0.5, ease: 'bounce.out' }, t + d * 0.24);
  tl.to(obj.rotation, { x: r0.x, y: r0.y, z: r0.z, duration: d * 0.5, ease: 'elastic.out(1, 0.4)' }, t + d * 0.24);
  fx.onDispose(() => {
    obj.position.copy(p0);
    obj.rotation.copy(r0);
  });
}

/* camera — the frames that hold on the slab look down on it: the tilted-back glass then mirrors the dark table
   instead of the bright room, so the white portrait stays readable. */
const LEAF_A: CameraPose = { position: [-0.75, 5.35, 1.25], target: [0.1, 4.15, -0.55], fov: 34 };
const LEAF_B: CameraPose = { position: [-0.6, 4.6, 1.35], target: [0.1, 3.15, -0.55], fov: 34 };
const PLAIN: CameraPose = { position: [0, 2.95, 4.7], target: [0, 1.5, -0.55], fov: 34 };
const WORM_A = orbit({ yaw: 16, pitch: -20, dist: 2.75, target: [0, 2.3, -0.55], fov: 60 });
const WORM_B = orbit({ yaw: 10, pitch: -25, dist: 2.35, target: [0, 2.45, -0.55], fov: 58 });
const CRASH_A: CameraPose = { position: [0, 3.05, 4.3], target: [-0.04, 1.28, -0.55], fov: 36 };
const CRASH: CameraPose = { position: [0, 2.65, 2.83], target: [-0.04, 1.28, -0.55], fov: 34 };
const BLOWN: CameraPose = { position: [0, 4.5, 9.0], target: [0, 0.65, -0.45], fov: 50 };
const SKY_A: CameraPose = { position: [0.35, 1.05, 3.15], target: [0, 5.6, -0.5], fov: 64 };
const SKY_B: CameraPose = { position: [0.2, 0.95, 3.05], target: [0, 6.0, -0.6], fov: 60 };
const HERO_A: CameraPose = { position: [0, 2.35, 5.7], target: [0, 1.5, -0.55], fov: 38 };
const HERO_B: CameraPose = { position: [0, 1.92, 4.5], target: [0, 1.52, -0.55], fov: 42 };
const CRASH_POS = new THREE.Vector3(...CRASH.position);

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_S2 = 1.1;
const T_DROP = 1.22;
const T_LAND = 1.42;
const T_LEAF_LAND = 1.74;
const T_BREEZE = 1.84;
const T_S3 = 2.05;
const T_CUTIN_A = 2.3;
const T_CUTIN_B = 2.4;
const T_S4 = 2.62;
const T_GLINT = 2.88;
const T_PUNCH = 3.1;
/** First instant after the hit-stop (the master timeline crawls at 3 % during the freeze). */
const T_AFTER = 3.102;
const T_RAMP = 3.2;
const T_S6 = 3.75;
const T_HOLE = 3.79;
const T_S7 = 4.4;
const T_HERO = 4.46;
const T_OK = 4.86;
const T_CAPE_OFF = 5.16;
const T_OK_OUT = 5.2;
const T_TING = 5.24;
const T_SETTLE = 5.46;

/* the leaf's fall: from high in the key cone to the slab's top edge */
const LEAF_Y0 = 4.35;
const LEAF_ON_SLAB = [0.16, 0.9] as const;

const _right = new THREE.Vector3();

const onePunch: CinematicDef = {
  id: 'one-punch',
  title: 'PUGNO SERIO',
  subtitle: 'Saitama — Un pugno. Basta.',
  owner: 'saitama',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs, rest } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
    const punchKey = character.vfx.sfxKey || 'mythic_punch';
    const fist = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const tableC = new THREE.Vector3(pedestalTop.x, 0.07, pedestalTop.z);

    const focus = makeSpeedCone(fx, { length: 3.0, radius: 2.4, lines: 84, seed: 7, density: 0.55 });
    const blast = makeSpeedCone(fx, { length: 3.1, radius: 2.7, lines: 120, seed: 31, density: 0.72 });
    const ring = makeTableRing(fx, RING_R);
    const glint = makeGlint(fx);
    const cape = makeCape(fx);
    const ok = makeBalloon(fx);
    const leaf = makeLeaf(fx);
    const deck = makeCloudDeck(fx, 15);
    const shaft = makeSunShaft(fx);
    ring.mesh.position.copy(tableC);
    ok.anchor.position.copy(pedestalTop);
    deck.mesh.position.set(pedestalTop.x, 6.1, pedestalTop.z);
    shaft.mesh.position.copy(pedestalTop);

    // the cape rides slab.body (zero allocations: one scratch matrix)
    const capeInv = new THREE.Matrix4();
    const followCape = (): void => {
      fx.root.updateWorldMatrix(true, false);
      slab.body.updateWorldMatrix(true, false);
      capeInv.copy(fx.root.matrixWorld).invert();
      cape.mesh.matrix.multiplyMatrices(capeInv, slab.body.matrixWorld);
      cape.mesh.matrixWorldNeedsUpdate = true;
    };
    followCape();

    // the leaf: a pendulum fall onto the slab's top edge (slab at rest: the build happens with it there), then
    // the breeze carries it off
    const leafLand = slabPoint(ctx, LEAF_ON_SLAB[0], LEAF_ON_SLAB[1], 0.03, new THREE.Vector3());
    const leafFall = { p: 0 };
    const leafBlow = { b: 0 };
    const LAND_RX = rest.rotation.x - Math.PI / 2 + 0.42;
    const placeLeaf = (): void => {
      if (!leaf.visible) return;
      const p = leafFall.p;
      const b = leafBlow.b;
      const k = 1 - p;
      const sw = Math.sin(p * Math.PI * 3.4);
      const s = p < 0.84 ? 0 : (p - 0.84) / 0.16;
      const land = s * s * (3 - 2 * s);
      leaf.position.set(
        leafLand.x + 0.34 * sw * Math.pow(k, 0.7) + b * 2.3 + Math.sin(b * 7) * 0.12 * b,
        LEAF_Y0 + (leafLand.y - LEAF_Y0) * p + 0.06 * k * sw * sw + b * 1.0 + b * b * 0.6,
        leafLand.z + 0.22 * k * Math.cos(p * Math.PI * 1.7) + b * 0.55,
      );
      // mostly face-up (the camera looks down on it), rocking like a pendulum, slowly turning
      const fx0 = -1.05 + 0.25 * sw;
      const fz0 = 0.7 * sw * Math.pow(k, 0.5);
      const fy0 = -0.4 + p * 1.6;
      leaf.rotation.set(
        fx0 + (LAND_RX - fx0) * land - b * 7.5,
        fy0 + (0 - fy0) * land + b * 9.0,
        fz0 + (0.5 - fz0) * land + b * 3.0,
      );
    };
    fx.onUpdate((dt) => {
      cape.time.value += dt;
      followCape();
      placeLeaf();
    });

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */

    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.8, key: 0.9, duration: 0.3 });
    tl.call(() => {
      rig.breathing = 0.2;
      fx.key({ color: '#E9E3D6', angle: 0.17, duration: 0.3 });
      fx.pedestalGlow(DULL, 0.4, 0.3);
      fx.sfx('card_whoosh', { volume: 0.13, rate: 0.5 });
    }, [], 0);

    /* S1 · the leaf */
    c.shot(0, LEAF_A, { to: LEAF_B, hold: T_S2, ease: 'sine.inOut' });
    tl.set(leaf, { visible: true }, 0);
    tl.fromTo(leafFall, { p: 0 }, { p: 1, duration: T_LEAF_LAND, ease: 'none', immediateRender: false }, 0);
    c.caption(0.18, {
      speaker: 'Saitama',
      line: "Sono solo uno che fa l'eroe per hobby.",
      original: '趣味でヒーローをやっている者だ',
      hold: 0.95,
    });

    /* S2 · the parcel — *click*, the lights just come on, fluorescent-tube style */
    c.shot(T_S2, PLAIN);
    tl.call(() => {
      rig.breathing = 0;
      rig.parallax = 0;
      fx.sfx('ui_click', { volume: 0.6, rate: 0.9 });
      fx.ambience(AMB_PLAIN, 0.04);
      fx.post('exposure', 0.95, 0.05);
      fx.key({ color: PLAIN_LIGHT, intensity: KEY_PLAIN, angle: 0.3, duration: 0.05 });
      fx.post('vignette', 0.7, 0.06);
      fx.post('saturation', 1.0, 0.06);
      fx.pedestalGlow(DULL, 0.5, 0.15);
    }, [], T_S2);
    tl.call(() => fx.ambience(0.2, 0.02), [], T_S2 + 0.07);
    tl.call(() => fx.ambience(AMB_PLAIN, 0.03), [], T_S2 + 0.11);

    // the slab just… arrives
    reveal(ctx, tl, T_DROP);
    enterFrom(ctx, tl, T_DROP, { offset: [0, 0.3, 0], duration: T_LAND - T_DROP, ease: 'power2.in' });
    squash(ctx, tl, T_LAND, 0.05, 0.26);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.32 });
      tmp.copy(pedestalTop).setY(pedestalTop.y + 0.03);
      fx.burst({
        count: 9,
        at: tmp,
        ring: { radius: [0.15, 0.4] },
        velocity: { radial: [0.4, 0.9], dir: [0, 1, 0], cone: 0.4, speed: [0.05, 0.2] },
        life: [0.7, 1.1],
        size: [0.1, 0.2],
        endScale: 2.4,
        color: [DUST, DUST_DARK],
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.4,
      });
    }, [], T_LAND);

    // the cape unfurls as the parcel drops, trailing up a touch, then flops down on landing
    tl.set(cape.blow, { value: 0.32 }, T_DROP);
    tl.set(cape.wind, { value: 0.45 }, T_DROP);
    tl.fromTo(cape.len, { value: 0 }, { value: 1, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_DROP);
    tl.to(cape.blow, { value: 0, duration: 0.34, ease: 'back.out(2.2)' }, T_LAND);
    tl.to(cape.wind, { value: 0.12, duration: 0.3, ease: 'power2.out' }, T_LAND);

    // the leaf settles on the slab's top edge (a faint tick)… and in the awkward silence a lone breeze stirs the
    // cape and blows the leaf away (classic hero-in-the-wind shot, minus the hero part)
    tl.call(() => fx.sfx('stat_tick', { volume: 0.12, rate: 0.55 }), [], T_LEAF_LAND);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.18, rate: 0.5 }), [], T_BREEZE);
    tl.to(cape.wind, { value: 0.85, duration: 0.24, ease: 'sine.inOut' }, T_BREEZE);
    tl.fromTo(leafBlow, { b: 0 }, { b: 1, duration: T_S3 - T_BREEZE + 0.1, ease: 'power1.in', immediateRender: false }, T_BREEZE + 0.03);
    tl.set(leaf, { visible: false }, T_S3);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · serious mode: snap to dark, Saitama towers in the haze */
    c.shot(T_S3, WORM_A, { to: WORM_B, hold: T_S4 - T_S3 + 0.05, roll: -0.09, rollTo: -0.03 });
    c.blackout(T_S3, { ambience: 0.05, exposure: 0.82, key: 1.1, duration: 0.06 });
    tl.call(() => {
      rig.breathing = 0.35;
      fx.key({ color: mixHex(GOLD, RED, 0.35), angle: 0.2, duration: 0.06 });
      fx.pedestalGlow(RED, 3, 0.1);
      fx.edgeGlow(RED, 0.32, 0.12);
      fx.haze(RED, 0.5, 0.7);
      fx.post('saturation', 1.08, 0.1);
      fx.sfx('clash_standoff', { volume: 0.55 });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 0.65 });
    }, [], T_S3);
    const giant = c.apparition(T_S3, {
      look: 'duotone',
      colorA: '#3A0709',
      colorB: GOLD,
      at: [-0.6, 3.7, -3.9],
      height: 5.8,
      from: 'up',
      in: 0.4,
      hold: 0.95,
      out: 0.38,
      rise: 0.35,
      scaleFrom: 0.9,
      opacity: 0.92,
      intensity: 0.85,
    });
    // the wind rises: the cape whips up
    tl.to(cape.blow, { value: 0.55, duration: 0.2, ease: 'power2.out' }, T_S3);
    tl.to(cape.wind, { value: 0.95, duration: 0.2, ease: 'power2.out' }, T_S3);
    c.focusLines(T_S3 + 0.07, { color: '#FFE3A0', inner: 0.42, opacity: 0.45, in: 0.06, hold: 0.42, out: 0.12 });

    // the double super-art cut-in: the eyes, then the glove
    c.cutIn(T_CUTIN_A, {
      focus: [0.59, 0.305],
      zoom: 0.13,
      from: 'right',
      y: 0.33,
      height: 0.24,
      label: 'SERIE\nSERIA',
      sublabel: 'majime shirīzu',
      labelFont: 'display',
      colorA: RED,
      colorB: GOLD,
      in: 0.12,
      hold: 0.4,
      out: 0.12,
      seed: 4,
    });
    c.cutIn(T_CUTIN_B, {
      focus: [0.27, 0.6],
      zoom: 0.34,
      from: 'left',
      y: 0.67,
      height: 0.24,
      label: 'マジ殴り',
      sublabel: 'pugno serio',
      labelFont: 'cjk',
      colorA: '#1A1512',
      colorB: RED,
      in: 0.12,
      hold: 0.36,
      out: 0.12,
      seed: 9,
    });
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.45, rate: 1.1 });
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 });
    }, [], T_CUTIN_A);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.35, rate: 1.15 }), [], T_CUTIN_B);

    /* S4 · crash zoom on the glove: the air goes dead still, wind-up */
    c.shot(T_S4, CRASH_A, { to: CRASH, hold: 0.26, ease: 'expo.out' });
    tl.call(() => {
      fx.ambience(0.16, 0.14);
      fx.post('vignette', 1.0, 0.14);
      fx.key({ color: mixHex(GOLD, PLAIN_LIGHT, 0.5), intensity: 0.8, angle: 0.2, duration: 0.14 });
      slabPoint(ctx, FIST[0], FIST[1], 0.1, fist);
      aimCone(focus, fist, CRASH_POS);
    }, [], T_S4);
    tl.fromTo(focus.tail, { value: 1.2 }, { value: 0.36, duration: 0.24, ease: 'power3.out', immediateRender: false }, T_S4);
    tl.fromTo(focus.inten, { value: 0 }, { value: 1.7, duration: 0.08, ease: 'none', immediateRender: false }, T_S4);
    tl.to(focus.inten, { value: 0, duration: 0.05, ease: 'none' }, T_PUNCH - 0.05);
    tl.to(cape.blow, { value: 0, duration: 0.14, ease: 'power2.out' }, T_S4);
    tl.to(cape.wind, { value: 0.03, duration: 0.14, ease: 'power2.out' }, T_S4);
    // wind-up: the slab leans back a hair, the glove side twisting away
    tl.to(slab.body.rotation, { x: -0.03, y: -0.07, duration: 0.24, ease: 'power2.out' }, T_S4);
    tl.to(slab.body.position, { z: -0.08, duration: 0.24, ease: 'power2.out' }, T_S4);
    // knuckle glint
    tl.call(() => {
      slabPoint(ctx, KNUCKLE[0], KNUCKLE[1], 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.22, endScale: 0.2, color: GLINT, shape: 'star', intensity: 2.4, spin: 3 });
      fx.sfx('stat_tick', { volume: 0.7, rate: 0.6 });
    }, [], T_GLINT);

    /* ONE PUNCH — the jab: the slab itself barely moves; its own wind whips the cape back (frozen in the hit-stop) */
    tl.to(cape.blow, { value: 1, duration: 0.05, ease: 'expo.out' }, T_PUNCH - 0.03);
    tl.set(cape.wind, { value: 0.6 }, T_PUNCH - 0.03);
    tl.to(slab.body.rotation, { x: 0.05, y: 0.04, duration: 0.035, ease: 'power4.out' }, T_PUNCH - 0.035);
    tl.to(slab.body.position, { z: 0.14, duration: 0.035, ease: 'power4.out' }, T_PUNCH - 0.035);

    tl.call(() => {
      fx.sfx(punchKey, { volume: 1 });
      fx.hitStop(0.13, 0.03);
      // impact frame: B&W negative for two frames (the giant too), then a gold-white flash (real time, not slowed)
      fx.post('invert', 1, 0.001, 'none');
      fx.post('saturation', 0, 0.001, 'none');
      giant.negative.value = 1;
      const rt = fx.timeline();
      rt.call(() => {
        fx.post('invert', 0, 0.001, 'none');
        fx.post('saturation', 1.1, 0.25);
        fx.flash(HOT, 0.22, 0.1);
        giant.negative.value = 0;
        blast.inten.value = 1.5;
      }, [], 0.055);
      fx.shake(1);
      fx.fov(-3);
      fx.post('chroma', 0.016, 0.02);

      slabPoint(ctx, FIST[0], FIST[1], 0.1, fist);
      toCam.copy(fx.camera.position);
      aimCone(blast, fist, toCam);
      blast.tail.value = 0;
      blast.inten.value = 3.4;
      toCam.sub(fist).normalize();

      fx.light(fist, { color: GOLD, intensity: 70, duration: 0.75, distance: 12 });
      fx.light(tableC, { color: RED, intensity: 50, duration: 1.0, distance: 18 });
      fx.ambience(1.15, 0.03);
      fx.key({ color: GOLD, intensity: 2.0, angle: 0.5, duration: 0.03 });
      fx.pedestalGlow(RED, 6, 0.03);
      fx.pedestalKick(40, 2);
      fx.haze(GOLD, 1.3, 0.9);
      slab.pulse(5, 0.7);
      slab.sweep(0.35, 2.4);
      // forward cone of stretched sparks straight at the lens
      fx.burst({
        count: 80,
        at: fist,
        spread: 0.05,
        velocity: { dir: toCam, cone: 0.55, speed: [8, 18] },
        life: [0.14, 0.32],
        size: [0.02, 0.045],
        color: [GOLD, HOT, RED],
        drag: 1.2,
        shape: 'spark',
        stretch: 0.08,
        hot: 1,
        intensity: 3.5,
      });
      fx.burst({
        count: 40,
        at: fist,
        spread: 0.05,
        velocity: { dir: toCam, cone: Math.PI * 0.5, speed: [3, 8] },
        life: [0.2, 0.45],
        size: [0.025, 0.05],
        color: [GOLD, RED],
        drag: 2.5,
        gravity: 3,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.8,
        intensity: 3,
      });
    }, [], T_PUNCH);

    // speed lines: frozen during the hit-stop, then they fly past the camera
    tl.to(blast.tail, { value: 1.45, duration: 0.26, ease: 'power2.in' }, T_AFTER);
    tl.to(blast.inten, { value: 0, duration: 0.1, ease: 'power1.in' }, T_AFTER + 0.12);

    /* S5 · blown back: the ring sweeps the table, every slab on it is flung up — and hangs there in slow motion */
    c.move(T_AFTER, BLOWN, 0.65, 'expo.out');
    tl.call(() => {
      fx.fov(12);
      fx.post('chroma', 0, 0.5);
      fx.shock(fist, { strength: 0.03, duration: 0.5, radius: 0.9 });
      fx.sphere(fist, { mode: 'shell', radius: 3.0, duration: 0.3, color: GOLD, intensity: 0.55 });
      fx.sfx('mythic_rumble', { volume: 0.55 });
      fx.sfx('card_place', { volume: 0.45, rate: 0.9, delay: 0.5 });
      fx.sfx('card_place', { volume: 0.4, rate: 1.05, delay: 0.7 });
      for (const s of tableSlabs) {
        const p = s.group.position;
        const delay = ringArrival(Math.hypot(p.x - tableC.x, p.z - tableC.z));
        fx.burst({
          count: 10,
          at: [p.x, 0.05, p.z],
          ring: { radius: [0.45, 0.8] },
          velocity: { radial: [0.8, 2.0], dir: [0, 1, 0], cone: 0.6, speed: [0.2, 0.6] },
          life: [0.45, 0.8],
          size: [0.12, 0.26],
          endScale: 2.2,
          color: [DUST, DUST_DARK],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.4,
          delay,
        });
      }
      // dust blown off the travertine, band by band behind the ring front
      for (const r of [1.9, 3.0, 4.2, 5.4, 6.6, 7.8]) tableDust(fx, tableC, r, Math.round(5 + r * 2), ringArrival(r));
      // embers raining down
      fx.burst({
        count: 40,
        at: fist,
        spread: 0.3,
        velocity: { dir: [0, 1, 0.3], cone: 1.1, speed: [2, 5] },
        life: [0.7, 1.2],
        size: [0.02, 0.04],
        color: [GOLD, RED, HOT],
        gravity: 4,
        drag: 1.2,
        shape: 'ember',
        intensity: 3,
      });
    }, [], T_AFTER);
    for (const s of tableSlabs) {
      const p = s.group.position;
      const d = Math.hypot(p.x - tableC.x, p.z - tableC.z);
      tlJolt(fx, tl, s.group, T_AFTER + ringArrival(d), { height: 1.0 + Math.random() * 0.4, tilt: 0.7, duration: 0.72 });
    }
    tl.set(ring.inten, { value: 3.2 }, T_AFTER);
    tl.fromTo(ring.prog, { value: 0 }, { value: 1, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER);
    tl.to(ring.inten, { value: 0, duration: 0.2, ease: 'power1.in' }, T_S6 - 0.2);
    tl.to(slab.body.rotation, { x: 0, y: 0, duration: 0.45, ease: 'elastic.out(1, 0.5)' }, T_AFTER + 0.01);
    tl.to(slab.body.position, { z: 0, duration: 0.4, ease: 'power3.out' }, T_AFTER + 0.01);
    c.ramp(T_RAMP, 0.3, { in: 0.08, hold: 0.42, out: 0.3 });
    // the giant tears apart in the blast
    tl.to(giant.glitch, { value: 0.9, duration: 0.25, ease: 'power2.out' }, T_AFTER);
    tl.to(giant.warp, { value: 1, duration: 0.3, ease: 'power2.out' }, T_AFTER);
    // the gale streams the cape, then dies down
    tl.to(cape.blow, { value: 0.35, duration: 0.5, ease: 'power2.inOut' }, T_AFTER + 0.2);
    tl.to(cape.wind, { value: 0.5, duration: 0.5, ease: 'power1.out' }, T_AFTER + 0.2);

    /* S6 · the sky: the blast column punches through the cloud deck and blows it open */
    c.shot(T_S6, SKY_A, { to: SKY_B, hold: T_S7 - T_S6, ease: 'sine.out', roll: 0.07, rollTo: 0.0 });
    tl.set(deck.op, { value: 1 }, T_S6);
    tl.set(deck.burn, { value: 1 }, T_S6);
    tl.fromTo(deck.hole, { value: 0 }, { value: 0.24, duration: 0.42, ease: 'expo.out', immediateRender: false }, T_HOLE);
    tl.to(deck.hole, { value: 0.3, duration: 0.25, ease: 'sine.out' }, T_HOLE + 0.42);
    tl.to(deck.burn, { value: 0.25, duration: 0.5, ease: 'power2.out' }, T_HOLE + 0.1);
    tl.set(deck.op, { value: 0 }, T_S7);
    tl.call(() => {
      fx.ambience(0.25, 0.1);
      fx.post('saturation', 1.05, 0.2);
      fx.edgeGlow(GOLD, 0.08, 0.1);
    }, [], T_S6);
    tl.call(() => {
      const top: [number, number, number] = [pedestalTop.x, 6.0, pedestalTop.z];
      fx.shockwave(top, { color: HOT, radius: 7.5, duration: 0.75, facing: 'y', intensity: 1.1, thickness: 0.04 });
      fx.shake(0.45);
      fx.sfx('mythic_thunder', { volume: 0.5, rate: 0.85 });
      fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.6 });
      // torn cloud puffs flung outwards under the deck, gold sparks of the burning rim
      fx.burst({
        count: 70,
        at: [pedestalTop.x, 5.75, pedestalTop.z],
        ring: { radius: [0.8, 2.6], axis: 'y' },
        velocity: { radial: [4, 10], dir: [0, -0.1, 0], cone: 0.2, speed: [0.1, 0.4] },
        life: [0.5, 0.9],
        size: [0.6, 1.3],
        endScale: 2.0,
        color: [CLOUD_MID, '#6E655D', '#2E2A27'],
        drag: 2.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.75,
      });
      fx.burst({
        count: 90,
        at: [pedestalTop.x, 5.85, pedestalTop.z],
        ring: { radius: [1.0, 2.0], axis: 'y' },
        velocity: { radial: [6, 14], dir: [0, -0.2, 0], cone: 0.3, speed: [0.5, 2] },
        life: [0.3, 0.6],
        size: [0.03, 0.06],
        color: [GOLD, HOT],
        drag: 1.5,
        gravity: 2,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3,
      });
    }, [], T_HOLE);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */

    /* S7 · daylight through the torn sky, the cape in the wind… «OK.» */
    c.shot(T_S7, HERO_A, { to: HERO_B, hold: T_SETTLE - T_S7 + 0.2, ease: 'sine.inOut' });
    c.lightsUp(T_S7, { ambience: 0.42, exposure: 0.95, key: 1.0, duration: 0.05 });
    tl.call(() => {
      rig.breathing = 0.25;
      fx.post('saturation', 1.0, 0.2);
      fx.post('vignette', 0.85, 0.2);
      fx.edgeGlow(GOLD, 0.06, 0.3);
      fx.pedestalGlow(GOLD, 1.4, 0.2);
      // motes floating in the daylight
      fx.burst({
        count: 46,
        at: [pedestalTop.x, 2.9, pedestalTop.z - 0.4],
        spread: [1.0, 1.5, 0.5],
        velocity: { dir: [0, -1, 0], cone: 1.2, speed: [0.03, 0.12] },
        life: [1.0, 1.5],
        size: [0.014, 0.03],
        color: [SUN, HOT],
        drag: 0.5,
        shape: 'dot',
        intensity: 1.3,
      });
    }, [], T_S7);
    tl.fromTo(shaft.inten, { value: 0 }, { value: 0.5, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_S7);
    tl.to(shaft.inten, { value: 0, duration: 0.35, ease: 'power1.in' }, T_SETTLE - 0.3);
    c.heroFrame(T_HERO, { color: GOLD, flare: false });
    // the anamorphic flare catches the plaque's top edge, where the daylight lands (not across the portrait)
    c.flare(T_HERO, slabPoint(ctx, 0, 0.84, 0.12, new THREE.Vector3()), { color: '#FFE2B0', width: 6.5, height: 0.42, in: 0.05, out: 0.8, peak: 0.85 });
    // the hero-in-the-wind shot
    tl.to(cape.blow, { value: 0.2, duration: 0.3, ease: 'power2.out' }, T_S7);
    tl.to(cape.wind, { value: 0.75, duration: 0.3, ease: 'power2.out' }, T_S7);
    tl.to(cape.wind, { value: 0.2, duration: 0.3, ease: 'sine.inOut' }, T_OK);
    tl.to(cape.blow, { value: 0, duration: 0.3, ease: 'sine.inOut' }, T_OK);

    // «OK.» — the balloon pops out of the slab's edge, tail first, with the same click that lit the room
    tl.call(() => {
      const q = fx.camera.quaternion;
      slabPoint(ctx, HEAD[0], HEAD[1], 0.1, tmp);
      _right.set(1, 0, 0).applyQuaternion(q);
      ok.anchor.position.copy(tmp).addScaledVector(_right, OK_TIP_RIGHT);
      ok.anchor.quaternion.copy(q);
      fx.sfx('ui_click', { volume: 0.5, rate: 1.2 });
    }, [], T_OK);
    tl.fromTo(ok.pop.scale, { x: 0.001, y: 0.001 }, { x: 1, y: 1, duration: 0.12, ease: 'back.out(2.6)', immediateRender: false }, T_OK);
    tl.fromTo(ok.pop.rotation, { z: 0.16 }, { z: 0, duration: 0.18, ease: 'back.out(3)', immediateRender: false }, T_OK);
    tl.to(ok.pop.scale, { x: 0.001, y: 0.001, duration: 0.06, ease: 'power2.in' }, T_OK_OUT);
    // the cape rolls away behind the slab while everyone reads the balloon
    tl.to(cape.len, { value: 0, duration: 0.16, ease: 'power2.in' }, T_CAPE_OFF);
    // *ting* — the bald-head shine
    tl.call(() => {
      slabPoint(ctx, HEAD[0], HEAD[1], 0.12, tmp);
      glint.group.position.copy(tmp);
      glint.group.quaternion.copy(fx.camera.quaternion);
      fx.burst({ count: 1, at: tmp, life: 0.32, size: 0.3, endScale: 0.4, color: '#FFF1C8', shape: 'dot', intensity: 1.6 });
      fx.burst({ count: 1, at: tmp, life: 0.28, size: 0.16, endScale: 2.2, color: '#FFF1C8', shape: 'ring', intensity: 2.2 });
      fx.sfx('mythic_coin', { volume: 0.3, rate: 1.45 });
    }, [], T_TING);
    tl.set(glint.inten, { value: 4.4 }, T_TING);
    tl.fromTo(glint.mesh.scale, { x: 0.01, y: 0.01 }, { x: 0.95, y: 0.95, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_TING);
    tl.to(glint.mesh.scale, { x: 0.01, y: 0.01, duration: 0.26, ease: 'power2.in' }, T_TING + 0.1);
    tl.fromTo(glint.mesh.rotation, { z: 0 }, { z: 0.7, duration: 0.36, ease: 'power1.out', immediateRender: false }, T_TING);
    tl.to(glint.inten, { value: 0, duration: 0.08, ease: 'none' }, T_TING + 0.28);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default onePunch;
