import * as THREE from 'three/webgpu';
import {
  uniform,
  float,
  vec3,
  uv,
  abs,
  dot,
  min,
  length,
  smoothstep,
  step,
  atan,
  fract,
  mix,
  color,
  texture,
  normalView,
  positionViewDirection,
  positionWorld,
  positionGeometry,
  instancedBufferAttribute,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { Voice } from '../../engine/AudioManager';
import { reveal, enterFrom, settle, rattle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  ZA WARUDO // IL MONDO SI FERMA — Dio Brando (JoJo's Bizarre Adventure, Stardust Crusaders)   ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.95  «ゴゴゴ»  Low over P1's row, looking up across the table at the pedestal, slow push. The vault is
 *                dark; above the disc a gold core throbs like a vampire's heart (lub-dub, lub-dub), ink-and-gold
 *                ゴゴゴ menace glyphs rumble up around it (offset-printed manga lettering, green press shadow).
 *                Caption — the Cairo stair-walk line: «Oh? Mi vieni incontro?» (ほう…向かってくるのか).
 *                SFX: low mythic_rumble, two clash_hit thumps (heartbeat).
 *
 *  II · MANIFESTAZIONE
 *  S2 0.95–1.78  «ZA WARUDO»  Worm's-eye, dutch, under the giant: DIO towers in the haze behind the pedestal
 *                (duotone apparition, bottle-green shadows / vampire-gold light), the core flares, gold aura
 *                motes stream up. Fighting-game CUT-IN on his eyes (calibrated on the portrait's own glare) —
 *                «ZA WARUDO» · ザ・ワールド. Caption: «ZA WARUDO! Tempo, fermati!» (ザ・ワールド！時よ止まれ！).
 *  S3 1.78–2.25  «TOKI YO TOMARE»  Frontal medium, pushing in: the bubble of other-time swells out of the core —
 *                gold leading edge, green wake, the world inside tinted a sickly green-sepia — SPEED RAMP 0.25 as
 *                it sweeps past the lens; one NEGATIVE frame (the giant flips to negative too)…
 *  S4 2.25–3.15  «1 SECONDO»  STOP. Click. Silence (mythic_timestop, the character's sfxKey). Sparks, dust and
 *                pebbles hang in mid-air (particle clock at 0), even the camera's breathing dies. Only Dio moves:
 *                the lens glides around the frozen scene from P2's side while twelve throwing knives appear
 *                clockwise, one per hour of a Roman-numeral watch dial, all pointing at the core. The second
 *                hand ticks in the silence and Dio counts the seconds he owns: «1 SECONDO · 2 SECONDI · 3 SECONDI».
 *  S5 3.15–3.85  «ROAD ROLLER DA!»  High three-quarter: a yellow ROAD ROLLER plummets in from the dark and stops
 *                dead in mid-air the instant it leaves his hands (the only untinted thing in the frozen world:
 *                «ROAD ROLLER DA!» rumbles on real time). Then THE WORLD's rush: a swarm of 16 ghost-gold arms
 *                (instanced, with afterimages) hammers the roller from above — «MUDA MUDA MUDA!» — impact stars
 *                flare on every blow, the roller dents and shudders. SFX: card_whoosh, vfx_mech clunk,
 *                mythic_punch + a rattle of clash_hits.
 *
 *  III · HERO FRAME
 *  S6 3.85–4.45  «SOSHITE TOKI WA UGOKIDASU»  Hard cut, frontal close on the dial, the roller's drum looming at the
 *                top of the frame. Caption: «…e il tempo riprende a scorrere.» (そして時は動き出す). Last tick —
 *                CLICK: the bubble collapses back into the core, colour floods in, every knife flies at once and
 *                the roller drops like an anvil → THUNK: gold flash, hit-stop, SPEED RAMP 0.3, table quake; the
 *                roller crumples and is flung away tumbling, the knives ricochet, the slab bursts out of the
 *                impact under a manga «WRYYYY!».
 *  S7 4.45–6.02  Hard cut, low hero angle with a JoJo-pose dutch (the slab itself strikes a twisted pose):
 *                HERO FRAME + title at 4.62, ゴゴゴ rumbles up beside the slab once more, the camera rises to the
 *                mythic pose; the last tick clicks the slab into place. settle 5.82 → 6.02.
 *
 *  Source nods: «ZA WARUDO! Toki yo tomare!» and the inverted bubble of stopped time · the clock ticking in the
 *  silence and Dio counting the seconds he owns · the ring of throwing knives hanging around Jotaro · «ROAD ROLLER
 *  DA!» · THE WORLD's «MUDA MUDA MUDA» rush on the roller · «WRYYYY!» · ゴゴゴ menace lettering · «Oh? You're
 *  approaching me?» · «And time begins to move again» · the JoJo pose · the vampire's gold-and-green palette.
 */

const GOLD_REF = '#F2D21B';
const GREEN_REF = '#2BAE66';
/** Multiply tint of the stopped world (sickly green-sepia). */
const TINT = '#A6B47C';
const INK = '#14100A';

/* ── timing (seconds, timeline-local) ─────────────────────────────────────────────────────── */
const T_S2 = 0.95;
const T_CUTIN = 1.22;
const T_S3 = 1.78;
const T_BUBBLE = 1.82;
/** One blink of negative right before the stop (inside the 0.25 ramp: 0.018 s of timeline ≈ 70 ms real). */
const T_NEG = 2.232;
const T_STOP = 2.25;
const T_KNIVES = 2.31;
const TICKS = [2.45, 2.65, 2.85] as const;
const T_S5 = 3.15;
const T_ROLLER_STOP = 3.3;
const T_MUDA = 3.38;
const T_MUDA_END = 3.84;
const T_S6 = 3.85;
const T_LAST_TICK = 3.96;
const T_RESUME = 4.05;
const T_HIT = 4.17;
const T_S7 = 4.45;
const T_HERO = 4.62;
const T_SETTLE = 5.82;

/* ── road roller (world offsets from the core; model scale) ── */
const ROLLER_S = 0.95;
const PAINT = '#FFB300';
/** Hangs right above the knife ring, nearly level so its side profile reads. */
const HANG = { x: 0.05, y: 1.12, z: 0.12, rx: 0.06, ry: -0.16, rz: -0.08 };
/** The drum comes down squarely on the core (the slab then bursts out through it). */
const SLAM = { x: -0.1, y: 0.58, z: 0.3, rz: -0.5 };

/* ── knife ring (slab-plane local units) ── */
const N_KNIVES = 12;
const R_TIP = 0.47;
const BLADE_L = 0.34;
const KNIFE_MID = 0.27;
const DIAL_R = 1.06;
const DIAL_HALF = 1.36;

/* ── THE WORLD's rush ── */
const N_ARMS = 16;
const GHOSTS = 2;

/** Dio's eyes in the portrait (640 × 768, fractions from top-left): between the brows, on the glare. */
const EYES_FOCUS: readonly [number, number] = [0.506, 0.236];

type FU = THREE.UniformNode<'float', number>;

/* ── materials & meshes ─────────────────────────────────────────────────────────────────── */

const fresnelNode = (p: number) => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(p);

/** Pure-fresnel additive shell (no flat floor, so the interior stays clean). */
function rimMaterial(fx: FxScope, col: string, intensity: number, power: number): { material: THREE.MeshBasicNodeMaterial; op: FU } {
  const op = uniform(1);
  const material = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  material.colorNode = color(col).mul(intensity);
  material.opacityNode = fresnelNode(power).mul(op);
  return { material, op };
}

interface KnifeKit {
  blade: THREE.BufferGeometry;
  guard: THREE.BufferGeometry;
  grip: THREE.BufferGeometry;
  pommel: THREE.BufferGeometry;
  star: THREE.BufferGeometry;
  bladeMat: THREE.MeshStandardNodeMaterial;
  goldMat: THREE.MeshStandardNodeMaterial;
  gripMat: THREE.MeshStandardNodeMaterial;
  starMat: THREE.MeshBasicNodeMaterial;
  sweepPos: FU;
  sweepI: FU;
}

function makeKnifeKit(fx: FxScope, gold: string, goldHot: string): KnifeKit {
  // blade profile: tip at the origin, spine on top, belly curving up into the point; guard at +X
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.05, 0.027, 0.13, 0.03);
  s.lineTo(BLADE_L, 0.03);
  s.lineTo(BLADE_L, -0.024);
  s.lineTo(0.17, -0.024);
  s.quadraticCurveTo(0.06, -0.022, 0, 0);
  const blade = new THREE.ExtrudeGeometry(s, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.0035,
    bevelSegments: 1,
    curveSegments: 8,
  });
  blade.translate(0, 0, -0.003);
  const guard = new THREE.BoxGeometry(0.018, 0.105, 0.03);
  guard.translate(BLADE_L + 0.009, 0, 0);
  const grip = new THREE.CylinderGeometry(0.016, 0.018, 0.15, 10);
  grip.rotateZ(Math.PI / 2);
  grip.translate(BLADE_L + 0.018 + 0.075, 0, 0);
  const pommel = new THREE.SphereGeometry(0.024, 12, 8);
  pommel.translate(BLADE_L + 0.018 + 0.15 + 0.012, 0, 0);
  const star = new THREE.PlaneGeometry(0.36, 0.36);

  const sweepPos = uniform(-9);
  const sweepI = uniform(0);
  const fres = fresnelNode(2.0);
  const bladeMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#CDD3DA', metalness: 1, roughness: 0.2 }));
  // a world-space glint band that can sweep across every blade at once
  const band = smoothstep(0.16, 0.0, abs(positionWorld.x.mul(0.6).add(positionWorld.y.mul(0.8)).sub(sweepPos)));
  bladeMat.emissiveNode = color('#E4EBF2').mul(fres.mul(0.75).add(0.11)).add(color(goldHot).mul(band.mul(sweepI)));

  const goldMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#C99E33', metalness: 1, roughness: 0.3 }));
  goldMat.emissiveNode = color(gold).mul(fres.mul(0.9).add(0.08));
  const gripMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#2A2019', metalness: 0.15, roughness: 0.55 }));
  gripMat.emissiveNode = color('#7A5A2A').mul(fres.mul(0.5));

  const starMat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  {
    const q = uv().sub(0.5);
    const d = length(q);
    const cross = min(abs(q.x), abs(q.y));
    const rays = smoothstep(0.026, 0.0, cross).mul(smoothstep(0.5, 0.0, d));
    const diag = min(abs(q.x.add(q.y)), abs(q.x.sub(q.y))).mul(0.7071);
    const rays2 = smoothstep(0.018, 0.0, diag).mul(smoothstep(0.22, 0.0, d)).mul(0.55);
    const core = smoothstep(0.09, 0.0, d);
    starMat.colorNode = color(goldHot).mul(3.6);
    starMat.opacityNode = rays.add(rays2).add(core).min(1.0);
  }
  return { blade, guard, grip, pommel, star, bladeMat, goldMat, gripMat, starMat, sweepPos, sweepI };
}

interface Knife {
  /** Rotated to the knife's hour angle. */
  pivot: THREE.Group;
  /** Tip at its origin, +X towards the handle; flies along X. */
  body: THREE.Group;
  /** Pivot at the blade middle (ricochet tumble). */
  spin: THREE.Group;
  star: THREE.Mesh;
}

function makeKnife(kit: KnifeKit, hour: number): Knife {
  const pivot = new THREE.Group();
  pivot.rotation.z = Math.PI / 2 - hour * (Math.PI / 6) + (Math.random() - 0.5) * 0.04;
  const body = new THREE.Group();
  body.position.x = R_TIP;
  body.scale.setScalar(0.001);
  pivot.add(body);
  const spin = new THREE.Group();
  spin.position.x = KNIFE_MID;
  body.add(spin);
  const shape = new THREE.Group();
  shape.position.x = -KNIFE_MID;
  shape.rotation.x = (Math.random() - 0.5) * 0.6; // each blade catches the light a little differently
  spin.add(shape);
  const parts: [THREE.BufferGeometry, THREE.Material][] = [
    [kit.blade, kit.bladeMat],
    [kit.guard, kit.goldMat],
    [kit.grip, kit.gripMat],
    [kit.pommel, kit.goldMat],
  ];
  for (const [g, m] of parts) {
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    shape.add(mesh);
  }
  const star = new THREE.Mesh(kit.star, kit.starMat);
  star.position.set(0.13, 0, 0.03);
  star.scale.setScalar(0.0001);
  star.renderOrder = 34;
  star.frustumCulled = false;
  body.add(star);
  return { pivot, body, spin, star };
}

/** "ゴ" drawn with paths (no font dependency): gold fill, ink outline, green offset-print shadow. */
function makeGoTexture(fx: FxScope, fill: string, offsetInk: string): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.lineJoin = 'miter';
  g.miterLimit = 3;
  g.lineCap = 'butt';
  const body = () => {
    // コ
    g.beginPath();
    g.moveTo(-62, -46);
    g.lineTo(38, -46);
    g.lineTo(38, 58);
    g.lineTo(-66, 58);
  };
  const ticks = () => {
    // ゛ (two separate strokes)
    g.beginPath();
    g.moveTo(48, -92);
    g.lineTo(58, -66);
    g.moveTo(84, -98);
    g.lineTo(94, -72);
  };
  const pass = (ink: string, wBody: number, wTicks: number) => {
    g.strokeStyle = ink;
    body();
    g.lineWidth = wBody;
    g.stroke();
    ticks();
    g.lineWidth = wTicks;
    g.stroke();
  };
  g.translate(S / 2 - 14, S / 2 + 6);
  g.transform(1, 0, -0.2, 1, 0, 0); // manga italic
  g.save();
  g.translate(9, 8);
  pass(offsetInk, 30, 20);
  g.restore();
  pass(INK, 36, 24);
  pass(fill, 21, 12);
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Watch dial: hairline ring, 60 minute ticks, 12 hour ticks and Roman numerals outside (white on transparent). */
function makeDialTexture(fx: FxScope): THREE.CanvasTexture {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const R = S / 2;
  const k = R / DIAL_HALF;
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  g.lineCap = 'butt';
  g.lineWidth = 4.2;
  g.beginPath();
  g.arc(R, R, DIAL_R * k, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 0.45;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(R, R, (DIAL_R - 0.03) * k, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(R, R, (DIAL_R + 0.26) * k, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 1;
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const hour = i % 5 === 0;
    const r0 = DIAL_R * k;
    const r1 = (DIAL_R + (hour ? 0.065 : 0.028)) * k;
    g.lineWidth = hour ? 6 : 2.4;
    g.beginPath();
    g.moveTo(R + Math.sin(a) * r0, R - Math.cos(a) * r0);
    g.lineTo(R + Math.sin(a) * r1, R - Math.cos(a) * r1);
    g.stroke();
  }
  // Roman numerals, upright, like a pocket watch
  const romans = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.font = `600 ${Math.round(0.12 * k)}px Georgia, "Times New Roman", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  romans.forEach((r, i) => {
    const a = (i / 12) * Math.PI * 2;
    const rr = (DIAL_R + 0.155) * k;
    g.fillText(r, R + Math.sin(a) * rr, R - Math.cos(a) * rr);
  });
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Manga shout lettering: gold cel gradient, ink outline, green offset-print shadow (same press as ゴ). */
function makeLetteringTexture(fx: FxScope, str: string, gold: string, goldHot: string, offsetInk: string, w: number, h: number, size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.font = `600 ${size}px Oswald, "Arial Black", Impact, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'miter';
  g.miterLimit = 3;
  const maxW = w * 0.88;
  g.translate(w / 2, h / 2 + size * 0.04);
  g.transform(1, 0, -0.22, 1, 0, 0); // manga italic
  g.save();
  g.translate(size * 0.07, size * 0.06);
  g.strokeStyle = g.fillStyle = offsetInk;
  g.lineWidth = size * 0.15;
  g.strokeText(str, 0, 0, maxW);
  g.fillText(str, 0, 0, maxW);
  g.restore();
  g.strokeStyle = INK;
  g.lineWidth = size * 0.17;
  g.strokeText(str, 0, 0, maxW);
  const grad = g.createLinearGradient(0, -size * 0.45, 0, size * 0.45);
  grad.addColorStop(0, goldHot);
  grad.addColorStop(0.55, gold);
  grad.addColorStop(1, '#8A6410');
  g.fillStyle = grad;
  g.fillText(str, 0, 0, maxW);
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * ロードローラー: a chunky yellow road roller (steel drum in a yoke, engine hood, rear tyres, open cab).
 * Long axis +X (drum end), the side faces ±Z. Returns the outer group (origin at the model's centre) and the
 * inner model (squashed when THE WORLD dents it).
 */
function makeRoadRoller(fx: FxScope): { outer: THREE.Group; model: THREE.Group } {
  const fres = fresnelNode(2.0);
  const paintMat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.35, roughness: 0.42 }));
  const paint = uniform(new THREE.Color(PAINT));
  paintMat.colorNode = paint;
  paintMat.emissiveNode = paint.mul(fres.mul(0.6).add(0.2));
  const steelMat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.95, roughness: 0.3 }));
  const steel = uniform(new THREE.Color('#8C939B'));
  const steelRim = uniform(new THREE.Color('#DDE3EA'));
  steelMat.colorNode = steel;
  steelMat.emissiveNode = steelRim.mul(fres.mul(0.5).add(0.05));
  const darkMat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.72 }));
  const dark = uniform(new THREE.Color('#25201B'));
  darkMat.colorNode = dark;
  darkMat.emissiveNode = uniform(new THREE.Color('#6B5530')).mul(fres.mul(0.45));

  const outer = new THREE.Group();
  const model = new THREE.Group();
  model.position.set(-0.12, -0.18, 0);
  outer.add(model);
  // drawn after the stopped world's multiply tint (transparent pass, late order): the one thing that keeps its paint
  for (const m of [paintMat, steelMat, darkMat]) m.transparent = true;
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.frustumCulled = false;
    m.renderOrder = 32;
    model.add(m);
    return m;
  };
  const alongZ = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2);
  // the drum, its hub caps and the yoke that holds it
  part(alongZ(new THREE.CylinderGeometry(0.27, 0.27, 0.8, 28)), steelMat, 0.5, 0, 0);
  part(alongZ(new THREE.CylinderGeometry(0.1, 0.1, 0.86, 16)), paintMat, 0.5, 0, 0);
  part(new THREE.BoxGeometry(0.64, 0.07, 0.92), paintMat, 0.5, 0.31, 0);
  const yokeSide = new THREE.BoxGeometry(0.5, 0.34, 0.04);
  part(yokeSide, paintMat, 0.5, 0.14, 0.45);
  part(yokeSide, paintMat, 0.5, 0.14, -0.45);
  // engine hood + rear grille
  part(new THREE.BoxGeometry(0.72, 0.4, 0.64), paintMat, -0.2, 0.06, 0);
  part(new THREE.BoxGeometry(0.02, 0.26, 0.5), darkMat, -0.565, 0.06, 0);
  // rear tyres
  const tyre = alongZ(new THREE.CylinderGeometry(0.21, 0.21, 0.13, 20));
  part(tyre, darkMat, -0.36, -0.13, 0.34);
  part(tyre, darkMat, -0.36, -0.13, -0.34);
  // open cab: four posts, roof, seat, steering wheel, exhaust stack
  const post = new THREE.BoxGeometry(0.03, 0.42, 0.03);
  for (const px of [-0.44, -0.04]) for (const pz of [0.27, -0.27]) part(post, darkMat, px, 0.47, pz);
  part(new THREE.BoxGeometry(0.56, 0.04, 0.66), paintMat, -0.24, 0.69, 0);
  part(new THREE.BoxGeometry(0.16, 0.12, 0.3), darkMat, -0.3, 0.32, 0);
  part(new THREE.TorusGeometry(0.07, 0.012, 6, 18), darkMat, -0.1, 0.44, 0).rotation.set(0, Math.PI / 2, 0.6, 'ZYX');
  part(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 8), darkMat, 0.02, 0.38, 0.22);
  return { outer, model };
}

/**
 * THE WORLD's rush (無駄無駄無駄): an instanced swarm of ghost-gold stand arms hammering a target from above, each
 * with two lagging afterimages. Runs on REAL time — a stand moves inside its master's stopped world — and reports
 * every blow that lands (impact stars, the roller shuddering).
 */
interface Rush {
  mesh: THREE.InstancedMesh;
  /** 0..1 presence (scale + fade of the whole swarm). */
  env: { v: number };
  /** Start / stop throwing punches (the arms keep fading with `env`). */
  active: boolean;
  /** Called with the world point of every blow that lands. */
  onHit: (p: THREE.Vector3) => void;
  /** Re-aim: shoulders around `from`, fists on `to` (offsets randomised). */
  aim(from: THREE.Vector3, to: THREE.Vector3): void;
  /** Per-frame, real seconds. */
  step(rdt: number): void;
}

function makeArmGeometry(): THREE.BufferGeometry {
  // +Z = the punch direction, the knuckles' face at z = 0, the forearm trailing back towards the shoulder
  const fist = new THREE.SphereGeometry(0.125, 16, 12);
  fist.scale(1.0, 0.8, 0.92);
  fist.translate(0, 0, -0.1);
  const knuckles = new THREE.CylinderGeometry(0.045, 0.045, 0.23, 12);
  knuckles.rotateZ(Math.PI / 2);
  knuckles.translate(0, 0.03, -0.035);
  const thumb = new THREE.CylinderGeometry(0.032, 0.036, 0.12, 8);
  thumb.rotateZ(Math.PI / 2);
  thumb.translate(0.04, -0.065, -0.06);
  const cuff = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16);
  cuff.rotateX(Math.PI / 2);
  cuff.translate(0, 0, -0.27);
  const forearm = new THREE.CylinderGeometry(0.075, 0.1, 0.7, 12);
  forearm.rotateX(Math.PI / 2);
  forearm.translate(0, 0, -0.64);
  const parts = [fist, knuckles, thumb, cuff, forearm].map((g) => {
    const n = g.toNonIndexed();
    g.dispose();
    n.deleteAttribute('uv');
    return n;
  });
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return merged;
}

function makeRush(fx: FxScope, gold: string, goldHot: string, green: string): Rush {
  const COUNT = N_ARMS * GHOSTS;
  const fadeArr = new Float32Array(COUNT);
  const fadeAttr = new THREE.InstancedBufferAttribute(fadeArr, 1);
  fadeAttr.setUsage(THREE.DynamicDrawUsage);
  const fade = instancedBufferAttribute<'float'>(fadeAttr, 'float');
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.FrontSide,
    }),
  );
  {
    // a solid-looking stand arm (key light from the upper left, a hot rim), so the fists read as fists; the
    // forearm cools into the stand's green and thins out as it trails back towards the shoulder
    const f = fresnelNode(2.2);
    const lam = dot(normalView, vec3(-0.38, 0.78, 0.5).normalize()).mul(0.5).add(0.5);
    const along = smoothstep(-1.0, 0.02, positionGeometry.z);
    const shade = mix(color('#6E4300'), color(gold).mul(1.15), lam.pow(1.3));
    const body = mix(color(green).mul(0.7), shade, along.mul(0.7).add(0.3));
    mat.colorNode = body.mul(1.35).add(color(goldHot).mul(f.mul(1.2)));
    mat.opacityNode = along.mul(0.75).add(0.25).mul(f.mul(0.2).add(0.8)).mul(fade);
  }
  const geo = makeArmGeometry();
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, COUNT)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 33; // after the stopped world's tint: THE WORLD keeps its colours
  mesh.visible = false;

  const S = new Float32Array(N_ARMS * 3);
  const T = new Float32Array(N_ARMS * 3);
  const quat: THREE.Quaternion[] = [];
  const rate = new Float32Array(N_ARMS);
  const phase = new Float32Array(N_ARMS);
  const scl = new Float32Array(N_ARMS);
  const prevP = new Float32Array(N_ARMS);
  for (let i = 0; i < N_ARMS; i++) {
    quat.push(new THREE.Quaternion());
    rate[i] = 6.2 + Math.random() * 3.4;
    phase[i] = Math.random();
    scl[i] = 1.0 + Math.random() * 0.35;
    prevP[i] = phase[i]!;
  }
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const hitP = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let clock = 0;

  /** Extension curve over one punch: a snap out, a hair of hold, a slower pull back. */
  const extend = (ph: number): number => {
    if (ph < 0.26) return Math.sin((ph / 0.26) * Math.PI * 0.5);
    const r = (ph - 0.26) / 0.74;
    return 1 - r * r * (3 - 2 * r);
  };

  const rush: Rush = {
    mesh,
    env: { v: 0 },
    active: false,
    onHit: () => {},
    aim(from, to) {
      for (let i = 0; i < N_ARMS; i++) {
        const j = i * 3;
        const a = (i / N_ARMS) * Math.PI * 2 + Math.random() * 0.3;
        const r = 0.3 + Math.random() * 0.5;
        S[j] = from.x + Math.cos(a) * r * 1.5;
        S[j + 1] = from.y + Math.sin(a) * r * 0.5;
        S[j + 2] = from.z + (Math.random() - 0.5) * 0.4;
        T[j] = to.x + (Math.random() - 0.5) * 0.95;
        T[j + 1] = to.y + (Math.random() - 0.5) * 0.12;
        T[j + 2] = to.z + (Math.random() - 0.5) * 0.6;
        dir.set(T[j]! - S[j]!, T[j + 1]! - S[j + 1]!, T[j + 2]! - S[j + 2]!).normalize();
        quat[i]!.setFromUnitVectors(zAxis, dir);
      }
    },
    step(rdt) {
      const e = rush.env.v;
      if (e <= 0.001) {
        if (mesh.visible) mesh.visible = false;
        return;
      }
      mesh.visible = true;
      if (rush.active) clock += rdt;
      for (let i = 0; i < N_ARMS; i++) {
        const j = i * 3;
        const ph0 = (clock * rate[i]! + phase[i]!) % 1;
        if (rush.active && prevP[i]! < 0.26 && ph0 >= 0.26) {
          hitP.set(T[j]!, T[j + 1]!, T[j + 2]!);
          rush.onHit(hitP);
        }
        prevP[i] = ph0;
        for (let g = 0; g < GHOSTS; g++) {
          const ph = (ph0 - g * 0.07 + 1) % 1;
          const x = extend(ph);
          const reach = 0.22 + 0.78 * x;
          p.set(S[j]! + (T[j]! - S[j]!) * reach, S[j + 1]! + (T[j + 1]! - S[j + 1]!) * reach, S[j + 2]! + (T[j + 2]! - S[j + 2]!) * reach);
          const k = scl[i]! * (0.35 + 0.65 * e) * (1 - g * 0.06);
          s.set(k, k, k);
          const idx = i * GHOSTS + g;
          if (e < 0.02) {
            mesh.setMatrixAt(idx, zero);
            fadeArr[idx] = 0;
            continue;
          }
          m.compose(p, quat[i]!, s);
          mesh.setMatrixAt(idx, m);
          const ghost = g === 0 ? 0.6 + 0.4 * x : 0.28 * (0.3 + 0.7 * x);
          fadeArr[idx] = e * ghost;
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      fadeAttr.needsUpdate = true;
    },
  };
  return rush;
}

/* ── the cinematic ──────────────────────────────────────────────────────────────────────── */

const zaWarudo: CinematicDef = {
  id: 'za-warudo',
  title: 'IL MONDO SI FERMA',
  subtitle: 'Dio Brando — nel suo mondo il tempo tace',
  owner: 'dio-brando',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character, pedestalTop } = ctx;
    const c = cutscene(ctx, tl);
    const rig = vfx.sm.rig;
    const cam = fx.camera;
    const gold = mixHex(GOLD_REF, colors.primary, 0.35);
    const goldHot = mixHex(gold, '#FFFFFF', 0.45);
    const green = mixHex(GREEN_REF, colors.secondary, 0.35);
    const greenHot = mixHex(green, '#FFFFFF', 0.35);
    const core = rest.position.clone();
    const coreA: [number, number, number] = [core.x, core.y, core.z];
    const discTop = pedestalTop.clone().setY(pedestalTop.y + 0.02);
    const voices: (Voice | null)[] = [];
    let frozen = false;
    fx.onDispose(() => {
      if (!frozen) return;
      frozen = false;
      vfx.timeScale = 1;
      rig.breathing = 1;
      rig.parallax = 1;
    });

    /* ── build everything up front (shaders compile during the prelude) ── */
    const ring = fx.add(new THREE.Group());
    ring.position.copy(rest.position);
    ring.rotation.copy(rest.rotation);

    // the vampire's heart: soft hot ball + fresnel shell + a clockwork gyroscope; scale driven per-frame
    const coreState = { s: 0, flare: 1 };
    const coreGroup = new THREE.Group();
    ring.add(coreGroup);
    const ballGeo = new THREE.SphereGeometry(1, 28, 18);
    const ballMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    ballMat.colorNode = color(goldHot).mul(4.2);
    ballMat.opacityNode = abs(dot(normalView, positionViewDirection)).pow(1.6);
    const ball = new THREE.Mesh(ballGeo, ballMat);
    ball.scale.setScalar(0.14);
    ball.renderOrder = 26;
    const shellH = rimMaterial(fx, gold, 3, 2.2);
    shellH.material.depthTest = true;
    const shell = new THREE.Mesh(ballGeo, shellH.material);
    shell.scale.setScalar(0.27);
    shell.renderOrder = 26;
    const gyroA = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.0075, 6, 72), fx.glowMaterial({ color: goldHot, intensity: 2.8 }).material);
    const gyroB = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.005, 6, 80), fx.glowMaterial({ color: green, intensity: 2.4 }).material);
    gyroA.rotation.set(1.1, 0.3, 0);
    gyroB.rotation.set(0.4, 1.2, 0.5);
    for (const m of [ball, shell, gyroA, gyroB]) m.frustumCulled = false;
    gyroA.renderOrder = gyroB.renderOrder = 26;
    coreGroup.add(ball, shell, gyroA, gyroB);
    coreGroup.scale.setScalar(0.0001);

    // knives
    const kit = makeKnifeKit(fx, gold, goldHot);
    const knives: Knife[] = [];
    for (let h = 0; h < N_KNIVES; h++) {
      const k = makeKnife(kit, h);
      ring.add(k.pivot);
      knives.push(k);
    }

    // watch dial + second hand (drawn untinted, over the stopped world)
    const dialTex = makeDialTexture(fx);
    const dialSweep = uniform(0);
    const dialOp = uniform(0);
    const dialMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    {
      const q = uv().sub(0.5);
      const f = fract(atan(q.x, q.y).div(Math.PI * 2).add(1.0));
      const lead = smoothstep(0.08, 0.0, abs(f.sub(dialSweep))).mul(2.5).add(1.0);
      dialMat.colorNode = color(gold).mul(lead.mul(1.7));
      dialMat.opacityNode = texture(dialTex).a.mul(step(f, dialSweep)).mul(dialOp);
    }
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(DIAL_HALF * 2, DIAL_HALF * 2), dialMat);
    dial.position.z = -0.03;
    dial.renderOrder = 33;
    dial.frustumCulled = false;
    ring.add(dial);

    const handH = fx.glowMaterial({ color: goldHot, intensity: 3.2, opacity: 0 });
    handH.material.depthTest = false;
    const handGeo = new THREE.PlaneGeometry(0.014, 0.98);
    handGeo.translate(0, 0.36, 0);
    const hand = new THREE.Mesh(handGeo, handH.material);
    hand.renderOrder = 34;
    hand.frustumCulled = false;
    const handPivot = new THREE.Group();
    handPivot.position.z = 0.04;
    handPivot.add(hand);
    ring.add(handPivot);

    // the bubble: multiply-tint interior (full screen once the lens is inside), gold leading rim, green wake
    const bubble = fx.add(new THREE.Group());
    bubble.position.copy(core);
    bubble.scale.setScalar(0.001);
    bubble.visible = false;
    const tint = uniform(1);
    const tintMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.BackSide,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        fog: false,
      }),
    );
    tintMat.colorNode = mix(vec3(1, 1, 1), color(TINT), tint);
    tintMat.opacityNode = float(1);
    const bubbleGeo = new THREE.SphereGeometry(1, 48, 32);
    const tintMesh = new THREE.Mesh(bubbleGeo, tintMat);
    tintMesh.renderOrder = 30;
    const rimH = rimMaterial(fx, goldHot, 3.2, 3.4);
    const rimMesh = new THREE.Mesh(bubbleGeo, rimH.material);
    rimMesh.renderOrder = 31;
    const wakeH = rimMaterial(fx, green, 1.8, 2.4);
    const wakeMesh = new THREE.Mesh(bubbleGeo, wakeH.material);
    wakeMesh.scale.setScalar(0.86);
    wakeMesh.renderOrder = 31;
    for (const m of [tintMesh, rimMesh, wakeMesh]) m.frustumCulled = false;
    bubble.add(tintMesh, wakeMesh, rimMesh);

    // ゴゴゴ — menace glyphs (billboards): a ring of them in act I, a column beside the hero slab in act III
    const goTex = makeGoTexture(fx, gold, green);
    interface Glyph {
      mesh: THREE.Mesh;
      op: FU;
      x: number;
      y: number;
      size: number;
      phase: number;
      roll: number;
      rise: number;
      pop: { v: number };
    }
    const glyphs: Glyph[] = [];
    const makeGlyph = (x: number, y: number, z: number, size: number, roll: number, rise: number): Glyph => {
      const op = uniform(0);
      const mat = fx.track(
        new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false }),
      );
      const px = texture(goTex);
      mat.colorNode = px.rgb.mul(1.6);
      mat.opacityNode = px.a.mul(op);
      const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat));
      mesh.renderOrder = 29;
      mesh.frustumCulled = false;
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(0.0001);
      const g: Glyph = { mesh, op, x, y, size, phase: Math.random() * 10, roll, rise, pop: { v: 0 } };
      glyphs.push(g);
      return g;
    };
    const menace = (
      [
        [-1.6, 0.95, 0.58, 0.1],
        [-1.9, 1.62, 0.5, -0.06],
        [-1.45, 2.25, 0.42, 0.12],
        [1.7, 1.2, 0.6, -0.1],
        [2.05, 1.95, 0.46, 0.08],
      ] as const
    ).map(([gx, gy, size, roll]) => makeGlyph(core.x + gx, gy, core.z + 0.25, size, roll, 0.22));
    const heroGo = (
      [
        [0.92, 1.0, 0.34, -0.08],
        [1.16, 1.48, 0.3, 0.06],
        [0.98, 1.95, 0.26, -0.04],
      ] as const
    ).map(([gx, gy, size, roll]) => makeGlyph(core.x + gx, gy, core.z + 0.35, size, roll, 0.12));

    // ROAD ROLLER — parked tiny until its beat (built now so its programs compile during the prelude)
    const rollerKit = makeRoadRoller(fx);
    const roller = fx.add(rollerKit.outer);
    const rollerModel = rollerKit.model;
    const hangP = new THREE.Vector3(core.x + HANG.x, core.y + HANG.y, core.z + HANG.z);
    roller.position.set(hangP.x - 0.4, hangP.y + 3.2, hangP.z);
    roller.scale.setScalar(0.0001);
    const rollerJit = { amp: 0, kick: 0 };
    // its shadow spreading over the pedestal disc
    const shadowOp = uniform(0);
    const shadowMat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
    shadowMat.colorNode = uniform(new THREE.Color(INK));
    shadowMat.opacityNode = smoothstep(0.5, 0.12, length(uv().sub(0.5))).mul(shadowOp);
    const shadow = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(core.x + HANG.x, pedestalTop.y + 0.008, core.z + HANG.z);
    shadow.scale.set(0.5, 0.3, 1);
    shadow.renderOrder = 27;
    shadow.frustumCulled = false;

    // THE WORLD's arms + a pool of impact stars for the blows (both on real time)
    const rush = makeRush(fx, gold, goldHot, green);
    const shoulders = new THREE.Vector3(hangP.x - 0.05, hangP.y + 1.5, hangP.z - 0.45);
    const blowAt = new THREE.Vector3(hangP.x, hangP.y + 0.2, hangP.z);
    rush.aim(shoulders, blowAt);
    const N_STARS = 12;
    const stars: { mesh: THREE.Mesh; age: number; size: number }[] = [];
    for (let i = 0; i < N_STARS; i++) {
      const mesh = fx.add(new THREE.Mesh(kit.star, kit.starMat));
      mesh.renderOrder = 36;
      mesh.frustumCulled = false;
      mesh.scale.setScalar(0.0001);
      stars.push({ mesh, age: 9, size: 1 });
    }
    let starNext = 0;
    rush.onHit = (pt) => {
      const st = stars[starNext]!;
      starNext = (starNext + 1) % N_STARS;
      st.mesh.position.copy(pt);
      st.age = 0;
      st.size = 1.1 + Math.random() * 1.2;
      st.mesh.rotation.z = Math.random() * Math.PI;
      rollerJit.kick = Math.min(1, rollerJit.kick + 0.35);
    };

    // shout lettering: «ROAD ROLLER DA!» (frozen world, untinted, rumbles on real time) and «WRYYYY!» (burst)
    interface Shout {
      mesh: THREE.Mesh;
      op: FU;
      x: number;
      y: number;
      w: number;
      h: number;
      roll: number;
      pop: { v: number };
    }
    const makeShout = (str: string, w: number, h: number, size: number, x: number, y: number, z: number, roll: number): Shout => {
      const tex = makeLetteringTexture(fx, str, gold, goldHot, green, 1024, Math.round((1024 * h) / w), size);
      const op = uniform(0);
      const mat = fx.track(
        new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false }),
      );
      const px = texture(tex);
      mat.colorNode = px.rgb.mul(1.5);
      mat.opacityNode = px.a.mul(op);
      const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat));
      mesh.renderOrder = 35;
      mesh.frustumCulled = false;
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(0.0001);
      return { mesh, op, x, y, w, h, roll, pop: { v: 0 } };
    };
    const rollerShout = makeShout('ROAD ROLLER DA!', 1.9, 0.37, 140, hangP.x + 0.95, hangP.y - 0.42, hangP.z + 0.7, 0.07);
    const wry = makeShout('WRYYYY!', 2.35, 0.55, 200, core.x + 0.05, core.y + 0.46, core.z + 0.5, 0.06);
    const shouts: readonly Shout[] = [rollerShout, wry];

    // per-frame: the core's heartbeat and the glyphs' rumble ride the (scaled) particle clock, so they freeze with
    // time; Dio's own shout, THE WORLD's fists and the dented roller keep moving on real time in his stopped world
    let acc = 0;
    let lastT = -1;
    fx.onUpdate((dt, t) => {
      const rdt = lastT < 0 ? 0 : Math.min(0.05, Math.max(0, t - lastT));
      lastT = t;
      acc += dt;
      const throb = 1 + Math.sin(acc * 21) * 0.07 + Math.sin(acc * 47) * 0.035;
      coreGroup.scale.setScalar(Math.max(0.0001, coreState.s * coreState.flare * throb));
      gyroA.rotation.x += dt * 6.5;
      gyroA.rotation.y += dt * 2.2;
      gyroB.rotation.y -= dt * 5.2;
      gyroB.rotation.z += dt * 1.7;
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i]!;
        if (g.pop.v <= 0.0001) {
          g.mesh.scale.setScalar(0.0001);
          continue;
        }
        g.y += dt * g.rise;
        const j = 0.011;
        g.mesh.quaternion.copy(cam.quaternion);
        g.mesh.rotateZ(g.roll);
        g.mesh.position.x = g.x + Math.sin(acc * 61 + g.phase) * j;
        g.mesh.position.y = g.y + Math.sin(acc * 53 + g.phase * 1.7) * j;
        g.mesh.scale.setScalar(Math.max(0.0001, g.size * g.pop.v * (1 + Math.sin(acc * 9 + g.phase) * 0.05)));
      }
      for (let i = 0; i < shouts.length; i++) {
        const sh = shouts[i]!;
        sh.mesh.quaternion.copy(cam.quaternion);
        sh.mesh.rotateZ(sh.roll);
      }
      const r = rollerShout;
      r.mesh.position.x = r.x + Math.sin(t * 71) * 0.009;
      r.mesh.position.y = r.y + Math.sin(t * 59 + 1.3) * 0.009;
      r.mesh.scale.set(Math.max(0.0001, r.w * r.pop.v), Math.max(0.0001, r.h * r.pop.v), 1);
      wry.mesh.position.x = wry.x + Math.sin(acc * 83) * 0.014;
      wry.mesh.position.y = wry.y + Math.sin(acc * 67 + 0.7) * 0.014;
      wry.mesh.scale.set(Math.max(0.0001, wry.w * wry.pop.v), Math.max(0.0001, wry.h * wry.pop.v * (1 + wry.pop.v * 0.04)), 1);
      // the stand's rush and its blows
      rush.step(rdt);
      for (let i = 0; i < N_STARS; i++) {
        const st = stars[i]!;
        if (st.age > 0.16) {
          if (st.age < 9) {
            st.mesh.scale.setScalar(0.0001);
            st.age = 9;
          }
          continue;
        }
        st.age += rdt;
        const k = Math.max(0.0001, st.size * (1 - st.age / 0.16));
        const rz = st.mesh.rotation.z;
        st.mesh.quaternion.copy(cam.quaternion);
        st.mesh.rotateZ(rz);
        st.mesh.scale.setScalar(k);
      }
      // the roller shudders under the blows (on top of its timeline pose)
      if (rollerJit.amp > 0.0001 || rollerJit.kick > 0.0001) {
        rollerJit.kick = Math.max(0, rollerJit.kick - rdt * 6);
        const a = rollerJit.amp * 0.018 + rollerJit.kick * 0.035;
        rollerModel.position.set(-0.12 + Math.sin(t * 89) * a, -0.18 - rollerJit.kick * 0.05 + Math.sin(t * 73 + 0.4) * a, Math.sin(t * 67 + 1.1) * a);
      } else if (rollerModel.position.x !== -0.12) {
        rollerModel.position.set(-0.12, -0.18, 0);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.07, exposure: 0.7, key: 0.3, duration: 0.35 });
    c.caption(0.08, { speaker: 'Dio Brando', line: 'Oh? Mi vieni incontro?', original: 'ほう…向かってくるのか', cps: 44, hold: 0.26 });

    // S1 — low over P1's row, looking up across the table at the throbbing heart
    c.shot(0, orbit({ target: [0, 1.55, -0.55], yaw: -38, pitch: -3, dist: 5.4, fov: 38 }), {
      to: orbit({ target: [0, 1.6, -0.55], yaw: -29, pitch: -2, dist: 4.5, fov: 38 }),
      hold: T_S2,
      roll: -0.04,
      rollTo: -0.015,
    });
    tl.call(() => {
      voices.push(fx.sfx('mythic_rumble', { volume: 0.32, rate: 0.78 }));
      fx.key({ color: gold, intensity: 0.45, angle: 0.15, duration: 0.4 });
      fx.pedestalGlow(gold, 2.2, 0.35);
      fx.light(core, { color: gold, intensity: 9, attack: 0.4, duration: 0.6, distance: 6 });
      fx.stream({
        rate: 90,
        duration: 0.9,
        count: 0,
        at: core,
        ring: { radius: [1.1, 2.0], axis: 'z' },
        velocity: { radial: [-3.2, -2.2], swirl: [0.7, 1.5] },
        life: [0.32, 0.45],
        size: [0.022, 0.05],
        color: [gold, goldHot, green],
        shape: 'spark',
        stretch: 0.08,
        intensity: 3.2,
      });
      fx.stream({
        rate: 34,
        duration: 1.6,
        count: 0,
        at: discTop,
        ring: { radius: [0.4, 0.85] },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.6, 1.4] },
        life: [0.5, 0.8],
        size: [0.02, 0.05],
        color: [green, greenHot, gold],
        gravity: -1.2,
        shape: 'ember',
        intensity: 2.4,
      });
    }, [], 0);
    tl.to(coreState, { s: 0.85, duration: 0.4, ease: 'power2.out' }, 0.02);
    // lub-dub … lub-dub: the vampire's heart
    for (const [tb, amt] of [
      [0.22, 1.4],
      [0.36, 1.22],
      [0.66, 1.45],
      [0.8, 1.25],
    ] as const) {
      tl.to(coreState, { flare: amt, duration: 0.045, ease: 'power2.out' }, tb);
      tl.to(coreState, { flare: 1, duration: 0.16, ease: 'power2.in' }, tb + 0.05);
      tl.call(() => {
        fx.sfx('clash_hit', { volume: amt > 1.3 ? 0.3 : 0.18, rate: 0.48, pitchJitter: 0 });
        fx.pedestalKick(amt > 1.3 ? 4 : 2, 0.4);
        fx.edgeGlow(mixHex(gold, '#5A1A0A', 0.4), amt > 1.3 ? 0.3 : 0.18, 0.05);
      }, [], tb);
      tl.call(() => void fx.post('edgeGlow', 0.08, 0.25), [], tb + 0.08);
    }
    menace.forEach((g, i) => {
      const t = 0.12 + i * 0.11;
      tl.fromTo(g.pop, { v: 1.35 }, { v: 1, duration: 0.22, ease: 'power3.out', immediateRender: false }, t);
      tl.to(g.op, { value: 1, duration: 0.12, ease: 'power1.out' }, t);
    });

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S2 — worm's-eye under the giant: DIO towers in the haze
    c.shot(T_S2, orbit({ target: [0, 2.65, -1.8], yaw: -10, pitch: -13, dist: 6.2, fov: 50 }), {
      to: orbit({ target: [0, 2.8, -1.8], yaw: -4, pitch: -11, dist: 5.3, fov: 50 }),
      hold: T_S3 - T_S2,
      roll: 0.11,
      rollTo: 0.05,
    });
    c.apparition(T_S2 + 0.02, {
      look: 'duotone',
      colorA: '#0A2414',
      colorB: '#FFE89A',
      at: [0, 3.25, -3.9],
      height: 5.8,
      from: 'up',
      in: 0.45,
      hold: T_S3 - T_S2 - 0.02 - 0.45,
      out: 0.16,
      rise: 0.3,
      scaleFrom: 0.9,
      intensity: 1.3,
    });
    tl.to(coreState, { s: 1, duration: 0.25, ease: 'power2.out' }, T_S2);
    tl.call(() => {
      fx.sfx('vfx_aura', { volume: 0.55, rate: 0.82 });
      fx.key({ color: gold, intensity: 0.9, angle: 0.2, duration: 0.3 });
      fx.haze(gold, 1.1, 1.1);
      fx.light([0, 3.2, -3.0], { color: gold, intensity: 10, distance: 9, duration: 0.9, attack: 0.3 });
      fx.edgeGlow(gold, 0.26, 0.3);
      // a gold aura boils up off the pedestal
      fx.stream({
        rate: 140,
        duration: 0.8,
        count: 0,
        at: discTop,
        ring: { radius: [0.3, 1.0] },
        velocity: { dir: [0, 1, 0], cone: 0.2, speed: [1.6, 3.2] },
        life: [0.35, 0.6],
        size: [0.02, 0.05],
        color: [gold, goldHot, green],
        gravity: -1.5,
        shape: 'ember',
        stretch: 0.06,
        intensity: 2.8,
      });
    }, [], T_S2);
    // the eyes: fighting-game cut-in, low band from the right, slanted up
    c.cutIn(T_CUTIN, {
      focus: EYES_FOCUS,
      zoom: 0.15,
      from: 'right',
      y: 0.68,
      height: 0.25,
      slant: 5,
      window: 0.42,
      windowX: 0.62,
      label: 'ZA WARUDO',
      labelFont: 'display',
      sublabel: 'ザ・ワールド · il mondo',
      colorA: '#0F2B17',
      colorB: goldHot,
      in: 0.12,
      hold: 0.34,
      out: 0.12,
      seed: 7,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.5, rate: 0.9 }), [], T_CUTIN);
    tl.call(() => fx.sfx('mythic_snap', { volume: 0.35, rate: 0.8 }), [], T_CUTIN + 0.13);
    c.caption(1.06, { speaker: 'Dio Brando', line: 'ZA WARUDO! Tempo, fermati!', original: 'ザ・ワールド！時よ止まれ！', cps: 40, hold: 0.62 });
    menace.forEach((g) => {
      tl.to(g.pop, { v: 1.6, duration: 0.16, ease: 'power2.out' }, T_S3);
      tl.to(g.op, { value: 0, duration: 0.1, ease: 'power2.out' }, T_S3);
    });

    // S3 — frontal, pushing in: the bubble of other-time swells out of the core
    c.shot(T_S3, orbit({ yaw: 0, pitch: 5, dist: 4.6, fov: 42 }), {
      to: orbit({ yaw: 3, pitch: 3, dist: 3.5, fov: 42 }),
      hold: T_STOP - T_S3,
      ease: 'power1.in',
      roll: -0.05,
      rollTo: 0.02,
    });
    tl.to(coreState, { flare: 0.62, duration: 0.06, ease: 'power2.in' }, T_S3);
    tl.call(() => {
      voices.push(fx.sfx('vfx_shadow', { volume: 0.95 })); // swells and cuts dead at the stop
      voices.push(fx.sfx('mythic_charge', { volume: 0.3, rate: 1.15 }));
    }, [], T_S3);
    tl.set(bubble, { visible: true }, T_BUBBLE);
    tl.fromTo(
      bubble.scale,
      { x: 0.05, y: 0.05, z: 0.05 },
      { x: 9.5, y: 9.5, z: 9.5, duration: 0.42, ease: 'power2.in', immediateRender: false },
      T_BUBBLE,
    );
    tl.to(coreState, { flare: 1.5, duration: 0.06, ease: 'power2.out' }, T_BUBBLE);
    tl.to(coreState, { flare: 1, duration: 0.3, ease: 'power2.inOut' }, T_BUBBLE + 0.06);
    tl.call(() => {
      fx.shockwave(core, { color: goldHot, radius: 2.6, duration: 0.45, facing: 'camera', intensity: 3, thickness: 0.05 });
      fx.fov(6);
      fx.shake(0.16);
      fx.haze(gold, 1.3, 1.4);
      fx.post('chroma', 0.006, 0.25);
      fx.key({ color: mixHex(gold, TINT, 0.5), intensity: 0.9, angle: 0.24, duration: 0.4 });
    }, [], T_BUBBLE);
    // debris thrown by the swell — it will hang mid-flight once time stops
    tl.call(() => {
      fx.burst({
        count: 110,
        at: core,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2.4, 6.2] },
        life: [1.0, 1.3],
        size: [0.04, 0.085],
        color: [gold, goldHot, '#FFF4E0'],
        drag: 2.2,
        gravity: 1.5,
        shape: 'spark',
        stretch: 0.3,
        hot: 0.7,
        intensity: 3.2,
      });
    }, [], T_BUBBLE + 0.06);
    tl.call(() => {
      fx.burst({
        count: 26,
        at: discTop,
        spread: [0.6, 0.02, 0.6],
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.6, 3.4] },
        life: [1.1, 1.4],
        size: [0.045, 0.1],
        color: ['#CFC7B8', '#8E877A', '#5C574F'],
        gravity: 6,
        drag: 0.6,
        shape: 'shard',
        spin: [-9, 9],
        blend: 'alpha',
        intensity: 0.95,
      });
    }, [], T_BUBBLE + 0.12);
    tl.call(() => {
      // big soft motes near the lens: frozen bokeh that gives the stopped world depth
      fx.burst({
        count: 9,
        at: [core.x, core.y + 0.15, core.z + 2.6],
        spread: [2.1, 0.9, 0.55],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.03, 0.1] },
        life: [1.3, 1.6],
        size: [0.05, 0.11],
        endScale: 0.9,
        color: [goldHot, '#FFF1C8'],
        shape: 'dot',
        intensity: 0.55,
      });
      fx.burst({
        count: 110,
        at: core,
        spread: 2.3,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.45] },
        life: [1.2, 1.5],
        size: [0.01, 0.026],
        endScale: 0.8,
        color: [gold, goldHot, green],
        shape: 'dot',
        intensity: 2.6,
      });
    }, [], T_BUBBLE + 0.16);
    // the world decelerates as the bubble sweeps past the lens…
    c.ramp(T_BUBBLE + 0.16, 0.25, { in: 0.1, hold: 0.16, out: 0.05 });
    // …one negative frame (the giant flips to negative with it)
    tl.call(() => fx.post('invert', 1, 0.025, 'none'), [], T_NEG);
    tl.call(() => fx.post('invert', 0, 0.1, 'power2.out'), [], T_STOP);

    /* ── STOP ── */
    tl.call(() => {
      for (const v of voices) v?.stop(0.02);
      voices.length = 0;
      fx.sfx(character.vfx.sfxKey || 'mythic_timestop', { volume: 1, pitchJitter: 0 });
      frozen = true;
      vfx.timeScale = 0;
      rig.breathing = 0;
      rig.parallax = 0;
      fx.shake(-1);
      fx.post('saturation', 0.55, 0.22);
      fx.post('exposure', 0.95, 0.2);
      fx.post('chroma', 0.0025, 0.2);
      fx.post('edgeGlow', 0, 0.2);
      fx.ambience(0.08, 0.15);
      fx.key({ color: '#A9B860', intensity: 0.55, angle: 0.26, duration: 0.2 });
      // the frozen core keeps its warm light on the knives
      fx.light(core, { color: goldHot, intensity: 7, duration: T_HIT - T_STOP + 0.2, ease: 'expo.in', distance: 5 });
    }, [], T_STOP);

    // S4 — STOPPED WORLD: only Dio moves — the lens glides around the frozen scene from P2's side
    c.shot(T_STOP, orbit({ target: coreA, yaw: 44, pitch: 11, dist: 3.4, fov: 42 }), {
      to: orbit({ target: coreA, yaw: 16, pitch: 5, dist: 3.0, fov: 42 }),
      hold: T_S5 - T_STOP + 0.05,
      ease: 'sine.inOut',
      roll: 0.06,
      rollTo: 0.0,
    });
    tl.call(() => fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 1.2 }), [], T_KNIVES);
    knives.forEach((k, i) => {
      const t = T_KNIVES + i * 0.024;
      tl.fromTo(k.body.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: 1, y: 1, z: 1, duration: 0.09, ease: 'back.out(2)', immediateRender: false }, t);
      tl.fromTo(k.body.position, { x: R_TIP + 0.22 }, { x: R_TIP, duration: 0.14, ease: 'power3.out', immediateRender: false }, t);
      tl.fromTo(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 0.8, y: 0.8, z: 0.8, duration: 0.04, ease: 'power2.out', immediateRender: false }, t + 0.02);
      tl.to(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.1, ease: 'power2.in' }, t + 0.06);
    });
    tl.to(dialOp, { value: 1, duration: 0.12 }, T_KNIVES + 0.06);
    tl.to(dialSweep, { value: 1, duration: 0.34, ease: 'power2.out' }, T_KNIVES + 0.06);

    // the second hand walks, Dio counts the seconds he owns
    const counts = ['1 SECONDO', '2 SECONDI', '3 SECONDI'];
    TICKS.forEach((t, i) => {
      tl.call(() => fx.sfx('stat_tick', { volume: 1.6, rate: 0.72, pitchJitter: 0 }), [], t);
      if (i === 0) tl.to(handH.opacity, { value: 1, duration: 0.03 }, t);
      tl.to(handPivot.rotation, { z: -(i + 1) * (Math.PI / 6), duration: 0.08, ease: 'back.out(4)' }, t);
      const k = knives[i + 1]!;
      tl.fromTo(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1.15, y: 1.15, z: 1.15, duration: 0.04, ease: 'power2.out', immediateRender: false }, t);
      tl.to(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.18, ease: 'power2.in' }, t + 0.05);
      c.stamp(t, {
        text: counts[i]!,
        font: 'mono',
        x: 0.17,
        y: 0.27 + i * 0.075,
        size: 0.048,
        color: i === 2 ? goldHot : '#E9E2C8',
        letterSpacing: '0.18em',
        enter: 'wipe',
        hold: Math.max(0.05, T_S5 - 0.08 - (t + 0.2)),
        out: 0.06,
      });
    });

    // S5 — ROAD ROLLER DA!: high three-quarter; it plummets in and stops dead the instant it leaves his hands
    const rollerTarget: [number, number, number] = [hangP.x, hangP.y + 0.38, hangP.z];
    c.shot(T_S5, orbit({ target: rollerTarget, yaw: 10, pitch: 5, dist: 4.7, fov: 46 }), {
      to: orbit({ target: rollerTarget, yaw: 3, pitch: 4, dist: 4.05, fov: 46 }),
      hold: T_S6 - T_S5,
      ease: 'power1.out',
      roll: -0.07,
      rollTo: -0.02,
    });
    const fallS = T_ROLLER_STOP - T_S5;
    tl.set(roller.scale, { x: ROLLER_S, y: ROLLER_S, z: ROLLER_S }, T_S5);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.7, rate: 0.62, pitchJitter: 0 }), [], T_S5);
    tl.fromTo(
      roller.position,
      { x: hangP.x - 0.25, y: hangP.y + 1.45, z: hangP.z },
      { x: hangP.x, y: hangP.y, z: hangP.z, duration: fallS, ease: 'power2.in', immediateRender: false },
      T_S5,
    );
    tl.fromTo(
      roller.rotation,
      { x: HANG.rx - 0.35, y: HANG.ry + 0.25, z: HANG.rz + 0.7 },
      { x: HANG.rx, y: HANG.ry, z: HANG.rz, duration: fallS, ease: 'power1.out', immediateRender: false },
      T_S5,
    );
    tl.fromTo(shadowOp, { value: 0 }, { value: 0.5, duration: fallS, ease: 'power1.in', immediateRender: false }, T_S5);
    tl.fromTo(shadow.scale, { x: 0.5, y: 0.3 }, { x: 1.7, y: 1.0, duration: fallS + 0.04, ease: 'power2.out', immediateRender: false }, T_S5);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.75, rate: 0.6, pitchJitter: 0 }); // the dead-stop clunk
      fx.shake(0.12);
      fx.light([hangP.x + 0.4, hangP.y + 0.9, hangP.z + 1.2], { color: goldHot, intensity: 9, distance: 5, duration: T_S6 - T_ROLLER_STOP + 0.1, ease: 'power1.in' });
    }, [], T_ROLLER_STOP);
    // the dial steps back while the roller has the stage; Dio's own deeds keep their colour in the grey world
    tl.to(dialOp, { value: 0.3, duration: 0.1 }, T_S5);
    tl.call(() => void fx.post('saturation', 0.9, 0.12), [], T_S5);
    tl.call(() => void fx.post('saturation', 0.6, 0.06), [], T_S6);
    tl.to(dialOp, { value: 1, duration: 0.05 }, T_S6);
    tl.fromTo(rollerShout.pop, { v: 1.4 }, { v: 1, duration: 0.14, ease: 'back.out(2.6)', immediateRender: false }, T_ROLLER_STOP + 0.01);
    tl.to(rollerShout.op, { value: 1, duration: 0.05 }, T_ROLLER_STOP + 0.01);

    // MUDA MUDA MUDA: THE WORLD hammers the roller from above (real time, inside the stopped world)
    tl.call(() => {
      rush.active = true;
      rollerJit.amp = 1;
      fx.sfx('mythic_punch', { volume: 0.55, rate: 1.3, pitchJitter: 0 });
      fx.sfx('vfx_impact', { volume: 0.35, rate: 1.5, delay: 0.16 });
      fx.sfx('mythic_punch', { volume: 0.45, rate: 1.45, delay: 0.24, pitchJitter: 0.04 });
      for (let i = 0; i < 7; i++) fx.sfx('clash_hit', { volume: 0.26, rate: 1.35 + (i % 3) * 0.12, delay: 0.04 + i * 0.058, pitchJitter: 0.06 });
    }, [], T_MUDA);
    tl.fromTo(rush.env, { v: 0 }, { v: 1, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_MUDA - 0.02);
    c.focusLines(T_MUDA, { color: '#FFF1C0', inner: 0.36, density: 1.2, opacity: 0.42, in: 0.05, hold: T_MUDA_END - T_MUDA - 0.1, out: 0.06 });
    tl.to(rollerModel.scale, { y: 0.88, x: 1.04, duration: T_MUDA_END - T_MUDA, ease: 'power1.in' }, T_MUDA);
    tl.to(roller.position, { y: hangP.y - 0.1, duration: T_MUDA_END - T_MUDA, ease: 'power1.in' }, T_MUDA);
    tl.call(() => {
      rush.active = false;
      rollerJit.amp = 0;
    }, [], T_MUDA_END);
    tl.to(rush.env, { v: 0, duration: 0.06, ease: 'power2.in' }, T_MUDA_END - 0.04);
    c.stamp(T_MUDA + 0.03, { text: 'MUDA MUDA', font: 'display', x: 0.22, y: 0.3, size: 0.13, rotate: -9, color: goldHot, enter: 'slam', hold: T_S6 - 0.08 - (T_MUDA + 0.17), out: 0.07 });
    c.stamp(T_MUDA + 0.14, { text: 'MUDA MUDA MUDA!', font: 'display', x: 0.27, y: 0.77, size: 0.11, rotate: -5, color: gold, enter: 'slam', hold: T_S6 - 0.08 - (T_MUDA + 0.28), out: 0.07 });
    tl.to(rollerShout.op, { value: 0, duration: 0.08 }, T_MUDA + 0.12);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — «and time begins to move»: frontal close on the dial, the roller's drum looming at the top of frame
    c.shot(T_S6, orbit({ target: coreA, yaw: -7, pitch: 1, dist: 3.15, fov: 40 }), {
      to: orbit({ target: coreA, yaw: -4, pitch: 1, dist: 2.85, fov: 40 }),
      hold: T_HIT - T_S6,
      ease: 'power1.in',
      roll: 0.03,
      rollTo: 0.0,
    });
    c.caption(T_S6 + 0.03, { speaker: 'Dio Brando', line: '…e il tempo riprende a scorrere.', original: 'そして時は動き出す', cps: 46, hold: 0.55 });
    tl.call(() => fx.sfx('stat_tick', { volume: 1.8, rate: 0.6, pitchJitter: 0 }), [], T_LAST_TICK);
    tl.to(handPivot.rotation, { z: -4 * (Math.PI / 6), duration: 0.08, ease: 'back.out(4)' }, T_LAST_TICK);

    /* ── click: time resumes ── */
    tl.call(() => {
      fx.tween(vfx, {
        timeScale: 1,
        duration: 0.08,
        ease: 'power2.in',
        onComplete: () => {
          frozen = false;
        },
      });
      rig.breathing = 0.35;
      rig.parallax = 0.15;
      fx.sfx('card_whoosh', { volume: 0.85, rate: 1.1 });
      fx.post('exposure', 1.05, 0.12);
      fx.key({ color: gold, intensity: 1.6, angle: 0.24, duration: 0.12 });
    }, [], T_RESUME);
    tl.to(handPivot.rotation, { z: -5 * (Math.PI / 6), duration: 0.06, ease: 'back.out(4)' }, T_RESUME);
    tl.to(bubble.scale, { x: 0.001, y: 0.001, z: 0.001, duration: T_HIT - T_RESUME, ease: 'none' }, T_RESUME);
    tl.to(tint, { value: 0, duration: 0.06, ease: 'power1.out' }, T_RESUME);
    tl.call(() => fx.post('saturation', 1.2, 0.1), [], T_RESUME + 0.04);
    tl.set(bubble, { visible: false }, T_HIT);
    tl.to(dialOp, { value: 0, duration: 0.08 }, T_RESUME + 0.02);
    tl.to(handH.opacity, { value: 0, duration: 0.08 }, T_RESUME + 0.04);
    tl.fromTo(kit.sweepPos, { value: 0.4 }, { value: 2.9, duration: 0.12, ease: 'power1.in', immediateRender: false }, T_RESUME);
    tl.fromTo(kit.sweepI, { value: 3.2 }, { value: 0, duration: 0.12, ease: 'power1.in', immediateRender: false }, T_RESUME);
    knives.forEach((k) => {
      tl.to(k.body.position, { x: 0.04, duration: T_HIT - T_RESUME - 0.02, ease: 'power2.in' }, T_RESUME + 0.02);
    });
    tl.to(coreState, { flare: 1.6, duration: T_HIT - T_RESUME, ease: 'power2.in' }, T_RESUME);
    // …and the roller drops like an anvil, its shadow tightening under it
    tl.to(roller.position, { x: core.x + SLAM.x, y: core.y + SLAM.y, z: core.z + SLAM.z, duration: T_HIT - T_RESUME, ease: 'power2.in' }, T_RESUME);
    tl.to(roller.rotation, { z: SLAM.rz, duration: T_HIT - T_RESUME, ease: 'power2.in' }, T_RESUME);
    tl.to(shadow.scale, { x: 1.1, y: 0.7, duration: T_HIT - T_RESUME, ease: 'power2.in' }, T_RESUME);
    tl.to(shadowOp, { value: 0.78, duration: T_HIT - T_RESUME, ease: 'power2.in' }, T_RESUME);

    /* ── THUNK ── */
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 1 });
      fx.sfx('vfx_impact', { volume: 0.8, rate: 0.78, pitchJitter: 0 }); // tons of road roller
      fx.sfx('mythic_glass', { volume: 0.4, rate: 1.3 });
      coreState.s = 0;
      fx.flash(goldHot, 0.16, 0.12);
      fx.hitStop(0.07, 0.05);
      fx.shake(0.5);
      fx.fov(7);
      fx.light(core, { color: gold, intensity: 30, duration: 0.45, distance: 8 });
      fx.light(discTop, { color: green, intensity: 14, duration: 0.5 });
      fx.shockwave(core, { color: goldHot, radius: 3.4, duration: 0.5, facing: 'camera', intensity: 3.4, thickness: 0.06 });
      fx.shockwave(discTop, { color: green, radius: 3, duration: 0.6, facing: 'y', intensity: 3 });
      fx.pedestalKick(10, 1.0);
      fx.pedestalGlow(gold, 3, 0.1);
      fx.ambience(0.42, 0.25);
      fx.post('chroma', 0, 0.3);
      fx.burst({
        count: 80,
        at: core,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [3, 7.5] },
        life: [0.22, 0.45],
        size: [0.03, 0.065],
        color: [gold, goldHot, '#FFF4E0'],
        gravity: 5,
        drag: 2.4,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.4,
      });
      fx.burst({
        count: 36,
        at: core,
        spread: 0.15,
        velocity: { dir: [0, 0.4, 1], cone: 1.4, speed: [1.5, 4] },
        life: [0.35, 0.55],
        size: [0.03, 0.06],
        color: ['#E4EBF2', '#9AA3AE', '#C99E33'],
        gravity: 8,
        drag: 1,
        shape: 'shard',
        solid: 'metal',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 1,
      });
      fx.burst({
        count: 30,
        at: discTop,
        ring: { radius: [0.5, 1.0] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1.2, 2.6] },
        life: [0.3, 0.5],
        size: [0.02, 0.045],
        color: [green, greenHot],
        gravity: -0.6,
        shape: 'ember',
        intensity: 2.6,
      });
      // the roller's paint chips and steel splinters
      fx.burst({
        count: 30,
        at: [core.x - 0.03, core.y + 0.35, core.z + SLAM.z],
        spread: [0.35, 0.08, 0.3],
        velocity: { dir: [-0.3, 1, 0.4], cone: 1.2, speed: [2, 4.6] },
        life: [0.3, 0.5],
        size: [0.035, 0.075],
        color: [PAINT, '#F2C53D', '#8C939B', '#25201B'],
        gravity: 9,
        drag: 0.8,
        shape: 'shard',
        solid: 'metal',
        spin: [-16, 16],
        blend: 'alpha',
        intensity: 1,
      });
    }, [], T_HIT);
    c.tableQuake(T_HIT + 0.02, { height: 0.12, tilt: 0.08, duration: 0.5, stagger: 0.02 });
    c.ramp(T_HIT + 0.03, 0.3, { in: 0.04, hold: 0.22, out: 0.16 });
    c.move(T_HIT + 0.02, orbit({ target: coreA, yaw: -4, pitch: 2, dist: 3.4, fov: 42 }), 0.25, 'expo.out');

    // the roller crumples on the core, then the slab's burst flings it away tumbling
    tl.to(roller.scale, { x: ROLLER_S * 1.14, y: ROLLER_S * 0.72, z: ROLLER_S * 1.06, duration: 0.035, ease: 'power2.out' }, T_HIT);
    tl.to(roller.position, { x: core.x - 2.1, y: core.y + 3.0, z: core.z - 2.4, duration: 0.2, ease: 'power2.out' }, T_HIT + 0.035);
    tl.to(roller.rotation, { x: HANG.rx + 1.9, z: SLAM.rz + 4.4, duration: 0.2, ease: 'power1.out' }, T_HIT + 0.035);
    tl.to(roller.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.2, ease: 'power3.in' }, T_HIT + 0.035);
    tl.to(shadowOp, { value: 0, duration: 0.1, ease: 'power2.out' }, T_HIT);

    // WRYYYY! — erupts over the slab's crown, gone before the hero cut
    tl.fromTo(wry.pop, { v: 0.5 }, { v: 1.06, duration: 0.09, ease: 'back.out(3)', immediateRender: false }, T_HIT + 0.02);
    tl.to(wry.op, { value: 1, duration: 0.03 }, T_HIT + 0.02);
    tl.to(wry.pop, { v: 1.28, duration: 0.13, ease: 'power1.in' }, T_S7 - 0.14);
    tl.to(wry.op, { value: 0, duration: 0.1, ease: 'power2.in' }, T_S7 - 0.12);

    // the knives ricochet off each other and tumble away
    knives.forEach((k) => {
      const dur = 0.34 + Math.random() * 0.08;
      tl.to(k.body.position, { x: 2.5 + Math.random() * 0.9, z: 0.25 + Math.random() * 0.45, duration: dur, ease: 'power2.out' }, T_HIT);
      tl.to(
        k.spin.rotation,
        { z: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 5), y: (Math.random() - 0.5) * 3, duration: dur, ease: 'power1.out' },
        T_HIT,
      );
      tl.to(k.body.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.16, ease: 'power2.in' }, T_HIT + dur - 0.16);
    });

    // the slab bursts out of the impact
    reveal(ctx, tl, T_HIT);
    enterFrom(ctx, tl, T_HIT, { scale: 0.5, rot: [0, 0, -0.22], duration: 0.42, ease: 'back.out(2.2)' });
    rattle(ctx, tl, T_HIT + 0.04, 0.022, 0.2, 6);
    tl.call(() => {
      slab.sweep(0.5, 2);
      slab.pulse(3.2, 0.6);
    }, [], T_HIT + 0.12);

    // S7 — low hero angle, JoJo dutch; the slab strikes a pose
    c.shot(T_S7, SHOT.hero({ yaw: 11, pitch: -12, dist: 3.25, fov: 46 }), {
      to: SHOT.hero({ yaw: 5, pitch: -9, dist: 3.05, fov: 45 }),
      hold: T_HERO - T_S7 + 0.25,
      ease: 'power2.out',
      roll: 0.13,
      rollTo: 0.05,
    });
    c.move(T_HERO + 0.25, SHOT.mythic(), T_SETTLE - T_HERO - 0.2, 'power2.inOut');
    c.roll(T_HERO + 0.25, 0, T_SETTLE - T_HERO - 0.25, 'sine.inOut');
    c.lightsUp(T_S7, { ambience: 0.35, exposure: 1, key: 1.1, duration: 0.2 });
    tl.call(() => {
      fx.post('saturation', 1.08, 0.3);
      fx.key({ color: mixHex(gold, '#FFE9CF', 0.5), intensity: 1.0, angle: 0.28, duration: 0.3 });
      fx.edgeGlow(gold, 0.22, 0.2);
    }, [], T_S7);
    tl.to(slab.body.rotation, { z: 0.13, y: -0.24, duration: 0.2, ease: 'back.out(2.5)' }, T_S7 + 0.01);
    tl.to(slab.body.rotation, { z: 0, y: 0, duration: 0.5, ease: 'power2.inOut' }, T_HERO + 0.55);
    c.heroFrame(T_HERO, { color: '#E6B84C' });
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.45, rate: 0.9 }), [], T_HERO);
    // ゴゴゴ — the menace rises once more beside the posing slab
    heroGo.forEach((g, i) => {
      const t = T_HERO + 0.1 + i * 0.09;
      tl.fromTo(g.pop, { v: 1.4 }, { v: 1, duration: 0.2, ease: 'power3.out', immediateRender: false }, t);
      tl.to(g.op, { value: 1, duration: 0.1, ease: 'power1.out' }, t);
      tl.to(g.op, { value: 0, duration: 0.25, ease: 'power1.in' }, T_SETTLE - 0.45 + i * 0.04);
      tl.to(g.pop, { v: 1.25, duration: 0.25, ease: 'power1.in' }, T_SETTLE - 0.45 + i * 0.04);
    });
    tl.call(() => fx.sfx('mythic_rumble', { volume: 0.22, rate: 1.1, duration: 0.9 }), [], T_HERO + 0.1);

    // the last tick: the slab clicks into place
    tl.call(() => fx.sfx('stat_tick', { volume: 1.3, rate: 0.9, pitchJitter: 0 }), [], T_SETTLE + 0.08);
    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default zaWarudo;
