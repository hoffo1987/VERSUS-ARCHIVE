import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  max,
  dot,
  length,
  smoothstep,
  step,
  atan,
  sin,
  cos,
  mix,
  clamp,
  fract,
  pow,
  texture,
  mx_noise_float,
  positionLocal,
  normalView,
  positionViewDirection,
  instancedBufferAttribute,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { SLAB } from '../../engine/layout';
import { reveal, settle, rattle, slabPoint, mixHex } from '../choreo';
import { cutscene, orbit, dollyIn, SHOT, el, createApparition, portraitTexture } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  TRIFORZA DEL POTERE — Ganondorf (The Legend of Zelda)                ~6.15 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.55 s for the hit-stops and the Smash slow-motion.)
 *
 *  The grammar of a Ganondorf entrance is the grammar of every Zelda finale: a sacred relic in the dark, a man
 *  who reaches for it, the Demon King behind the man, and the beast behind the king. Gold first, then gloom,
 *  then one punch. No focus lines on the build-up, no chatter: he is patient, he is heavy, he is inevitable.
 *
 *  I · PRESAGIO (gold on black)
 *  S1 0.00–0.92  WORM'S EYE, looking up into the void over the pedestal, tilting down · LA DISCESA.
 *                The vault dies to black. Three beveled golden triangles spin down out of nothing, trailing gold,
 *                each with its own whoosh across the speakers — the Triforce, before anyone is on screen.
 *  S2 0.92–1.62  CLOSE, frontal, slow push · IL PATTO. The three pieces SNAP into the triangle-of-triangles
 *                (one clang, a shimmer sweeps the gold, a gold ring). Then the split from Ocarina of Time:
 *                Power blazes white-gold and stays, Wisdom and Courage go cold and ashen and flee the frame —
 *                one to each side, as they fled to Zelda and Link.
 *
 *  II · MANIFESTAZIONE (gloom on red)
 *  S3 1.62–2.66  WIDE, low, across the table from P1's row, dolly-in · IL RE DEMONE. Hard cut: the vault floods
 *                with Tears of the Kingdom GLOOM — a red-black pool opens on the pedestal, the Gerudo crest
 *                (crescent, star, zigzag band) burns itself around the disc, and ~30 writhing gloom tendrils
 *                (instanced, vertex-animated in TSL, red veins pulsing up their length) burst out of the table
 *                while every card on it shivers. GANONDORF towers in the haze behind (a spectral apparition,
 *                gloom-red light, gold burn edge). He speaks — the caption types his Twilight Princess line:
 *                «La storia della luce e dell'ombra sarà scritta col sangue!». The slab rises dark and small out
 *                of the pool; the Triforce of Power dives into it and brands the glass (the full Triforce
 *                outline, only the top piece lit — the mark on the back of his hand).
 *  S4 2.66–3.12  3/4 MEDIUM from P2's side, dutch, creeping in · MAŌ. The slab coils back, turned away: the
 *                Warlock Punch wind-up (Smash Bros.' most infamous charge). Super-art CUT-IN from the left on
 *                his face, the Secret Stone on his brow igniting gold-red: «魔王 — il re dei demoni». Behind
 *                the band, the man in the haze burns away and the gloom tendrils start to bow in to the fist.
 *  S4b 3.12–3.44 OVER THE FIST'S SHOULDER, looking up, dutch · LA BESTIA. In the man's place THE BEAST has
 *                risen — Ganon's boar head (horns, mane, tusks, Gerudo-red rim) cut out of a surging violet
 *                backlight — and its eyes ignite gold. Space implodes on the fist (violet rings), motes are
 *                sucked in, violet lightning crackles round it, dark flame licks up.
 *  S5 3.44–4.18  FRONTAL, at the lens · WARLOCK PUNCH. Hard cut as the fist leaves: the slab drives straight at
 *                the camera and detonates — impact freeze, violet frame then gold, a dark sphere burning itself
 *                open, a Mach train of rings, violet bolts — then the Smash "finishing blow" SPEED RAMP (0.2×):
 *                the lens creeps in on the frozen blast through pale speed lines… time snaps back, the camera is
 *                blown away, every card on the table jumps, the beast lunges and dissolves into embers.
 *
 *  III · HERO FRAME
 *  S6 4.18–6.15  LOW hero angle → the mythic pose · TRIFORZA DEL POTERE. The gloom sinks back into the stone,
 *                the crest burns out. Hero frame at 4.32 (title card): a giant golden Triforce halo flares out
 *                from behind the slab and keeps a faint standing outline while the brand on the glass cools
 *                from white to gold and fades. Gerudo embers rise. Settle 5.82 → 6.02.
 *
 *  Source nods: the Triforce (and its split: Power / Wisdom / Courage) · the mark of the Triforce of Power on the
 *  back of his hand · the Gerudo crest · TotK's gloom and the Secret Stone on his brow (the portrait is the TotK
 *  Demon King) · the man → the beast (Ganondorf → Ganon, every Zelda finale) · Smash's Warlock Punch, turned-away
 *  wind-up and finishing-blow slow-mo · «The history of light and shadow will be written in blood!» (TP).
 *
 *  Sound (sparse; his theme plays underneath): rumble + low shimmer · panned whooshes · the clang (rarity_rare +
 *  card_place) · rarity_epic on the claim · vfx_shadow / vfx_flame / rumble for the gloom · brand chime ·
 *  cut-in whoosh + mythic_charge · lightning crackle · whoosh → mythic_thunder (signature) + mythic_punch +
 *  explosion · clatter of the table · a low gold shimmer on the hero frame.
 */

type FU = THREE.UniformNode<'float', number>;

/* ── palette: gold relic, gloom crimson, Warlock violet, Gerudo red ──────── */
const VOID = '#0D0612';
const DEEP = '#2B0D48';
const VIOLET = '#6A2CD8';
const VIOLET_KEY = '#5A2D9C';
const LILAC = '#B98CFF';
const BOLT = '#A46BFF';
const GOLD = '#FBC02D';
const GOLD_EMIS = '#FFB21E';
const GOLD_HI = '#FFE6A0';
const HOT = '#FFF6E2';
const GERUDO = '#C8261E';
const EMBER = '#FF6A24';
const ASH = '#3B3540';
const BONE = '#D9C79A';
const SMOKE = '#1A0C22';
const GLOOM = '#E0141E';
const GLOOM_DARK = '#0A0204';
const GLOOM_HOT = '#FF6A3A';
const GLOOM_KEY = '#B3141C';
const BLOOD = '#4A0609';

/* ── beats (timeline seconds; the director's prelude runs before 0) ──────── */
const T_DESC = [0.06, 0.13, 0.2] as const; // power, wisdom, courage start falling
const T_NEAR = 0.9;
const T_S2 = 0.92;
const T_LOCK = 1.02;
const T_CLAIM = 1.24;
const T_FLEE = 1.34;
const T_S3 = 1.62;
const T_GLOOM = 1.64;
const T_CAPTION = 1.74;
const T_SLAB = 2.18;
const T_ABS0 = 2.3;
const T_ABS1 = 2.48;
const T_S4 = 2.66;
const T_CUTIN = 2.68;
const T_BEAST = 2.72;
const T_S4B = 3.12;
const T_CHARGE = 3.14;
const T_THRUST = 3.44; // = S5
const T_PUNCH = 3.56;
/** Time snaps back after the Smash slow-mo: blown back. */
const T_BLOWN = 3.72;
const T_S6 = 4.18;
const T_HERO = 4.32;
const T_SETTLE = 5.82;
const T_END = 6.15;
const CRACKLE = [3.19, 3.25, 3.31, 3.36, 3.41] as const;

/* ── camera ──────────────────────────────────────────────────────────────── */
const SKY_A: CameraPose = orbit({ target: [0, 3.3, -1.0], yaw: 0, pitch: -28, dist: 4.6, fov: 50 });
const SKY_B: CameraPose = orbit({ target: [0, 2.3, -1.1], yaw: 0, pitch: -9, dist: 4.4, fov: 46 });
/* framed on the formation's bounding box (its centroid FORM_C sits 1/6 of the height below the box centre), so the
   Power piece clears the top letterbox bar */
const PACT_A: CameraPose = orbit({ target: [0, 2.34, -1.15], yaw: 0, pitch: 2, dist: 3.9, fov: 40 });
const PACT_B: CameraPose = orbit({ target: [0, 2.38, -1.15], yaw: 0, pitch: 1, dist: 3.35, fov: 40 });
const GLOOM_A: CameraPose = { position: [-4.9, 1.35, 3.3], target: [0.4, 2.2, -1.7], fov: 50 };
const GLOOM_B: CameraPose = { position: [-4.25, 1.3, 2.85], target: [0.4, 2.25, -1.7], fov: 48 };
const WIND_A: CameraPose = { position: [1.25, 1.42, 3.95], target: [0.05, 1.66, -1.0], fov: 41 };
const WIND_B: CameraPose = { position: [1.05, 1.47, 3.68], target: [0.1, 1.64, -1.1], fov: 40 };
/** Over the shoulder of the coiled fist (foreground right), up into the beast's eyes. */
const BEAST_A: CameraPose = { position: [-0.6, 2.0, 0.95], target: [0.0, 3.35, -6.5], fov: 58 };
const BEAST_B: CameraPose = { position: [-0.5, 1.96, 0.72], target: [0.0, 3.4, -6.5], fov: 55 };
const FRONT: CameraPose = { position: [-0.22, 1.36, 3.6], target: [0.12, 1.58, -1.2], fov: 42 };
const SMASH: CameraPose = dollyIn(FRONT, 0.2, 37);
const BLOWN: CameraPose = { position: [-0.2, 1.9, 5.4], target: [0, 1.6, -0.6], fov: 47 };
const HERO_A: CameraPose = orbit({ target: [0, 1.6, -0.55], yaw: -12, pitch: -14, dist: 3.3, fov: 44 });

/* ── the Triforce ────────────────────────────────────────────────────────── */
const TRI_S = 0.76;
const TRI_H = (TRI_S * Math.sqrt(3)) / 2;
const GAP = 1.06;
const FORM_C = new THREE.Vector3(0, 2.12, -1.15);

/* ── the brand on the glass (slab-local) ─────────────────────────────────── */
const MARK_S = 0.44;
const MARK_H = (MARK_S * Math.sqrt(3)) / 2;
const MARK_PLANE = 0.66;
const MARK_Y = 0.02;
const MARK_Z = SLAB.D / 2 + 0.014;
/** Centroid of the top (Power) piece relative to the brand centre. */
const MARK_TOP_DY = MARK_H / 3;
/** Scale at which a flying triangle matches the brand's top piece. */
const POWER_END_SCALE = MARK_S / 2 / TRI_S;

/* ── the slab's punch path (offsets from rest) ───────────────────────────── */
const RISE_OFF = [0, -1.05, -0.3] as const;
const RISE_ROT = [0.45, -0.25, 0] as const;
const WIND_OFF = [0.32, 0.1, -1.0] as const;
const WIND_ROT = [0.05, -0.55, 0.14] as const;
const COIL_OFF = [0.46, 0.16, -1.25] as const;
const COIL_ROT = [0.1, -0.8, 0.22] as const;
const PEAK_OFF = [-0.04, 0.03, 0.72] as const;
const PEAK_ROT = [-0.06, 0.18, -0.07] as const;

/* ── Ganon's shadow (design units → world plane far behind the table) ────── */
const GW_D = 7.4;
const GH_D = 5.6;
const G_W = 10;
const G_H = (G_W * GH_D) / GW_D;
const G_Y = 2.25;
const G_Z = -6.5;

/* ── pedestal dressing ───────────────────────────────────────────────────── */
const SWIRL_R = 1.1;
const SIGIL_R = 0.9;

/* ── the cut-in (calibrated on public/assets/portraits/ganondorf.webp, 640×768, TotK key art) ──
   The front figure's face: brow stone at (342, 235) px, eyes at y ≈ 250 px, mouth ≈ 285 px. */
const CUT_FOCUS = [0.535, 0.318] as const;
const STONE = [0.534, 0.306] as const;

const TAU = Math.PI * 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/* ────────────────────────────────────────────────────────────────────────── */
/*  materials & meshes                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

function alphaMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side }));
}

/* ── a beveled golden triangle (physical gold, engraved inner line, shimmer sweep) ── */
interface Tri {
  mesh: THREE.Mesh;
  glow: FU;
  hot: FU;
  dim: FU;
  op: FU;
  sweep: FU;
  final: THREE.Vector3;
}

function triangleGeometry(side: number): THREE.ExtrudeGeometry {
  const h = (side * Math.sqrt(3)) / 2;
  const shape = new THREE.Shape([new THREE.Vector2(0, (2 * h) / 3), new THREE.Vector2(-side / 2, -h / 3), new THREE.Vector2(side / 2, -h / 3)]);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.016,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.translate(0, 0, -0.03);
  return geo;
}

function makeTriangle(fx: FxScope, geo: THREE.BufferGeometry, parent: THREE.Object3D, final: THREE.Vector3): Tri {
  const glow = uniform(0.7);
  const hot = uniform(0);
  const dim = uniform(0);
  const op = uniform(1);
  const sweep = uniform(-1.5);
  const goldC = uniform(new THREE.Color(GOLD));
  const ashC = uniform(new THREE.Color(ASH));
  const emC = uniform(new THREE.Color(GOLD_EMIS));
  const hotC = uniform(new THREE.Color(HOT));
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.3, transparent: true }));
  const p = vec2(positionLocal.x, positionLocal.y);
  // exact inside distance to the triangle's edges (inradius = h / 3)
  const sd = max(max(p.y.negate(), dot(p, vec2(0.866, 0.5))), dot(p, vec2(-0.866, 0.5))).sub(TRI_H / 3);
  const engrave = smoothstep(0.013, 0.0, abs(sd.add(0.075)));
  const edge = smoothstep(-0.05, 0.0, sd);
  const band = smoothstep(0.1, 0.0, abs(p.x.mul(0.55).add(p.y).sub(sweep)));
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
  const pattern = engrave.mul(1.6).add(edge.mul(0.7)).add(fres.mul(0.8)).add(0.22);
  mat.colorNode = mix(goldC, ashC, dim);
  mat.roughnessNode = mix(float(0.28), float(0.62), dim);
  mat.emissiveNode = mix(emC, hotC, hot)
    .mul(glow)
    .mul(pattern)
    .mul(float(1).sub(dim.mul(0.92)))
    .add(hotC.mul(band).mul(2.2));
  mat.opacityNode = op;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 19;
  mesh.visible = false;
  parent.add(mesh);
  return { mesh, glow, hot, dim, op, sweep, final };
}

/* ── the brand: full Triforce outline, only the top (Power) piece lit ─────── */
interface Mark {
  mesh: THREE.Mesh;
  glow: FU;
  hot: FU;
  op: FU;
}

function makeMark(fx: FxScope, parent: THREE.Object3D): Mark {
  const glow = uniform(0);
  const hot = uniform(0);
  const op = uniform(0);
  const goldC = uniform(new THREE.Color(GOLD));
  const hotC = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx, THREE.FrontSide);
  const p = uv().sub(0.5).mul(MARK_PLANE);
  const sdBig = max(max(p.y.negate(), dot(p, vec2(0.866, 0.5))), dot(p, vec2(-0.866, 0.5))).sub(MARK_H / 3);
  const sdMid = max(max(p.y, dot(p, vec2(0.866, -0.5))), dot(p, vec2(-0.866, -0.5))).sub(MARK_H / 6);
  const inBig = step(sdBig, 0.0);
  const lines = smoothstep(0.009, 0.0, abs(sdBig)).add(smoothstep(0.007, 0.0, abs(sdMid)).mul(inBig));
  const top = inBig.mul(step(MARK_H / 6 + 0.006, p.y));
  const bottoms = inBig.mul(step(p.y, MARK_H / 6)).mul(step(0.006, sdMid)); // faint: only Power is lit
  const halo = smoothstep(0.075, 0.0, sdBig).mul(step(0.0, sdBig)).mul(0.3);
  mat.colorNode = mix(goldC, hotC, hot).mul(glow);
  mat.opacityNode = lines.mul(0.9).add(top.mul(0.78)).add(bottoms.mul(0.04)).add(halo).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(MARK_PLANE, MARK_PLANE), mat);
  mesh.position.set(0, MARK_Y, MARK_Z);
  mesh.renderOrder = 28;
  mesh.frustumCulled = false;
  fx.add(mesh, parent);
  return { mesh, glow, hot, op };
}

/* ── the Gerudo crest burned around the pedestal disc ────────────────────── */
function sigilTexture(fx: FxScope): THREE.CanvasTexture {
  const N = 1024;
  const S = N / 2;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const px = (x: number): number => S + x * S;
  const py = (y: number): number => S - y * S;
  g.strokeStyle = '#FFFFFF';
  g.fillStyle = '#FFFFFF';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const ring = (r: number, w: number): void => {
    g.lineWidth = w * S;
    g.beginPath();
    g.arc(S, S, r * S, 0, TAU);
    g.stroke();
  };
  const poly = (pts: readonly (readonly [number, number])[]): void => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(px(x), py(y)) : g.lineTo(px(x), py(y))));
    g.closePath();
    g.fill();
  };
  ring(0.955, 0.03);
  ring(0.875, 0.012);
  ring(0.66, 0.008);
  // diamonds between the outer rings
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r = 0.915;
    poly([
      [ca * (r + 0.026), sa * (r + 0.026)],
      [ca * r - sa * 0.014, sa * r + ca * 0.014],
      [ca * (r - 0.026), sa * (r - 0.026)],
      [ca * r + sa * 0.014, sa * r - ca * 0.014],
    ]);
  }
  // Gerudo zigzag band
  g.lineWidth = 0.014 * S;
  g.beginPath();
  for (let k = 0; k <= 48; k++) {
    const a = (k / 48) * TAU;
    const r = k % 2 ? 0.735 : 0.825;
    const x = px(Math.cos(a) * r);
    const y = py(Math.sin(a) * r);
    if (k === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.stroke();
  // crest: crescent bowl + four-point star
  g.beginPath();
  g.arc(px(0), py(-0.07), 0.34 * S, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.arc(px(0), py(0.05), 0.33 * S, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'source-over';
  poly([
    [0, 0.44],
    [0.06, 0.17],
    [0.18, 0.11],
    [0.06, 0.05],
    [0, -0.16],
    [-0.06, 0.05],
    [-0.18, 0.11],
    [-0.06, 0.17],
  ]);
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

interface Sigil {
  mesh: THREE.Mesh;
  op: FU;
  trace: FU;
  inten: FU;
}

function makeSigil(fx: FxScope): Sigil {
  const tex = sigilTexture(fx);
  const op = uniform(0);
  const trace = uniform(0);
  const inten = uniform(2.2);
  const redC = uniform(new THREE.Color(GERUDO));
  const goldC = uniform(new THREE.Color(GOLD));
  const hotC = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const angN = atan(q.y, q.x).div(TAU).add(0.5);
  const shapeA = texture(tex, uv()).a;
  const drawn = smoothstep(trace, trace.sub(0.03), angN);
  const front = smoothstep(0.035, 0.0, abs(angN.sub(trace))).mul(step(trace, 1.0));
  mat.colorNode = mix(goldC, redC, smoothstep(0.45, 0.7, r)).mul(inten).add(hotC.mul(front).mul(inten).mul(1.5));
  mat.opacityNode = shapeA.mul(drawn.add(front)).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIGIL_R * 2, SIGIL_R * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, op, trace, inten };
}

/* ── imploding ring: space folding in on the fist ────────────────────────── */
interface Implode {
  mesh: THREE.Mesh;
  prog: FU;
  op: FU;
}

function makeImplode(fx: FxScope): Implode {
  const time = fx.vfx.simTime;
  const prog = uniform(1);
  const op = uniform(0);
  const violetC = uniform(new THREE.Color(VIOLET));
  const lilacC = uniform(new THREE.Color(LILAC));
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const d = abs(r.sub(prog));
  const band = smoothstep(0.07, 0.0, d);
  const core = smoothstep(0.018, 0.0, d);
  const spokes = mx_noise_float(vec3(q.div(r.max(1e-4)).mul(4.0), r.mul(3.0).add(time.mul(2.0)))).mul(0.4).add(0.75);
  mat.colorNode = violetC.mul(2.2).add(lilacC.mul(core).mul(1.8));
  mat.opacityNode = band.mul(spokes).add(core.mul(0.5)).mul(smoothstep(0.0, 0.15, prog)).mul(step(r, 1.0)).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, prog, op };
}

/* ── the Warlock Punch blast: a dark-violet sphere that burns itself open ── */
interface Blast {
  mesh: THREE.Mesh;
  thr: FU;
  op: FU;
}

function makeBlast(fx: FxScope): Blast {
  const time = fx.vfx.simTime;
  const thr = uniform(-0.4);
  const op = uniform(1);
  const voidC = uniform(new THREE.Color(VOID));
  const violetC = uniform(new THREE.Color(VIOLET));
  const emberC = uniform(new THREE.Color(EMBER));
  const goldC = uniform(new THREE.Color(GOLD));
  const mat = alphaMat(fx, THREE.FrontSide);
  const n1 = mx_noise_float(positionLocal.mul(2.6).add(vec3(0, time.mul(-1.6), 0))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(positionLocal.mul(6.5).add(3.1)).mul(0.5).add(0.5);
  const nn = n1.mul(0.7).add(n2.mul(0.3));
  const alive = smoothstep(thr, thr.add(0.06), nn);
  const burn = smoothstep(thr.add(0.24), thr, nn);
  const rim = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const lit = burn.add(rim.mul(0.55)).min(1.0);
  mat.colorNode = mix(voidC, violetC.mul(3.0), lit)
    .add(emberC.mul(burn.pow(4.0)).mul(2.2))
    .add(goldC.mul(burn.pow(10.0)).mul(2.0));
  mat.opacityNode = alive.mul(rim.mul(0.15).add(0.85)).mul(op);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, thr, op };
}

/* ── Ganon's shadow: boar head, horns, tusks, burning eyes ─────────────────
   Opaque canvas, one mask per channel: R = silhouette, G = tusks, B = eyes (+ glow). */
function ganonTexture(fx: FxScope): THREE.CanvasTexture {
  const cw = 1024;
  const ch = Math.round((cw * GH_D) / GW_D);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d')!;
  const X = (x: number): number => ((x + GW_D / 2) / GW_D) * cw;
  const Y = (y: number): number => ((GH_D / 2 - y) / GH_D) * ch;
  type Pt = readonly number[];
  /** Path from [x, y] points; a 4-tuple [cx, cy, x, y] is a quadratic curve. */
  const shape = (pts: readonly Pt[]): void => {
    g.beginPath();
    pts.forEach((p, i) => {
      if (p.length === 4) g.quadraticCurveTo(X(p[0]!), Y(p[1]!), X(p[2]!), Y(p[3]!));
      else if (i === 0) g.moveTo(X(p[0]!), Y(p[1]!));
      else g.lineTo(X(p[0]!), Y(p[1]!));
    });
    g.closePath();
    g.fill();
  };
  const mirror = (pts: readonly Pt[]): Pt[] => pts.map((p) => (p.length === 4 ? [-p[0]!, p[1]!, -p[2]!, p[3]!] : [-p[0]!, p[1]!]));
  const both = (pts: readonly Pt[]): void => {
    shape(pts);
    shape(mirror(pts));
  };
  const ellipse = (cx: number, cy: number, rx: number, ry: number): void => {
    g.beginPath();
    g.ellipse(X(cx), Y(cy), (rx / GW_D) * cw, (ry / GH_D) * ch, 0, 0, TAU);
    g.fill();
  };
  const shoulderY = (x: number): number =>
    x <= 1.25 ? -0.25 : x <= 2.1 ? -0.25 - ((x - 1.25) / 0.85) * 0.35 : -0.6 - Math.pow((x - 2.1) / 1.6, 1.3) * 1.1;
  const TUSK: Pt[] = [
    [-0.62, -1.05],
    [-1.75, -1.3, -1.95, -0.05],
    [-1.55, -0.85, -0.7, -0.68],
  ];

  g.fillStyle = '#000000';
  g.fillRect(0, 0, cw, ch);

  // R — the beast
  g.fillStyle = '#FF0000';
  // shoulders
  shape([
    [-3.7, -2.8],
    [3.7, -2.8],
    [3.7, -1.7],
    [3.05, -0.95, 2.1, -0.6],
    [1.25, -0.25],
    [-1.25, -0.25],
    [-2.1, -0.6],
    [-3.05, -0.95, -3.7, -1.7],
  ]);
  // bristling mane over the shoulders, leaning outwards
  for (let i = 0; i < 6; i++) {
    const x = 0.95 + i * 0.42;
    const y = shoulderY(x);
    both([
      [-(x - 0.2), y - 0.12],
      [-(x + 0.32 + i * 0.04), y + 0.62 - i * 0.05],
      [-(x + 0.2), y - 0.14],
    ]);
  }
  // skull
  shape([
    [0, 2.0],
    [0.95, 1.98, 1.32, 1.45],
    [1.52, 0.7],
    [1.38, -0.22],
    [0.92, -0.82],
    [-0.92, -0.82],
    [-1.38, -0.22],
    [-1.52, 0.7],
    [-1.32, 1.45],
    [-0.95, 1.98, 0, 2.0],
  ]);
  // crest of bristles
  shape([
    [-0.62, 1.88],
    [-0.5, 2.42],
    [-0.24, 1.99],
    [0, 2.6],
    [0.24, 1.99],
    [0.5, 2.42],
    [0.62, 1.88],
  ]);
  // ears, flared sideways
  both([
    [-1.4, 1.05],
    [-2.55, 1.35],
    [-2.0, 0.95, -1.45, 0.55],
  ]);
  // horns sweeping out and up
  both([
    [-1.1, 1.45],
    [-2.05, 1.5, -2.2, 2.85],
    [-1.7, 1.95, -0.7, 1.85],
  ]);
  // snout bridge, nose plate, jaw, tusks
  shape([
    [-0.42, 0.6],
    [-0.6, -0.5],
    [0.6, -0.5],
    [0.42, 0.6],
  ]);
  ellipse(0, -0.68, 0.56, 0.36);
  shape([
    [-0.95, -0.5],
    [-0.72, -1.25],
    [0.72, -1.25],
    [0.95, -0.5],
  ]);
  both(TUSK);
  // nostrils: the backlight shows through
  g.fillStyle = '#000000';
  ellipse(-0.19, -0.72, 0.075, 0.11);
  ellipse(0.19, -0.72, 0.075, 0.11);

  // G — tusks (pale bone), B — eyes with their glow
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = '#00FF00';
  both(TUSK);
  g.fillStyle = '#0000FF';
  g.shadowColor = '#0000FF';
  g.shadowBlur = 26;
  both([
    [-0.98, 1.02],
    [-0.3, 0.8],
    [-0.34, 0.66],
    [-0.92, 0.86],
  ]);
  g.shadowBlur = 0;
  g.globalCompositeOperation = 'source-over';

  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

interface Ganon {
  mesh: THREE.Mesh;
  op: FU;
  glow: FU;
  rim: FU;
  eyes: FU;
  diss: FU;
}

function makeGanon(fx: FxScope): Ganon {
  const time = fx.vfx.simTime;
  const tex = ganonTexture(fx);
  const op = uniform(0);
  const glow = uniform(0);
  const rim = uniform(0);
  const eyes = uniform(0);
  const diss = uniform(-0.25);
  const voidC = uniform(new THREE.Color(VOID));
  const deepC = uniform(new THREE.Color(DEEP));
  const violetC = uniform(new THREE.Color(VIOLET));
  const redC = uniform(new THREE.Color(GERUDO));
  const goldC = uniform(new THREE.Color(GOLD));
  const boneC = uniform(new THREE.Color(BONE));
  const mat = alphaMat(fx);
  const tUv = uv();
  const c = texture(tex, tUv);
  const s = c.r;
  const tusk = c.g;
  const eye = c.b;
  // 8-tap neighbourhood of the silhouette → inner rim + outer halo
  const dx = 0.006;
  const dy = (dx * GW_D) / GH_D;
  const tap = (ox: number, oy: number) => texture(tex, tUv.add(vec2(ox, oy))).r;
  const dd = 0.7;
  const avg = tap(dx, 0)
    .add(tap(-dx, 0))
    .add(tap(0, dy))
    .add(tap(0, -dy))
    .add(tap(dx * dd, dy * dd))
    .add(tap(-dx * dd, dy * dd))
    .add(tap(dx * dd, -dy * dd))
    .add(tap(-dx * dd, -dy * dd))
    .mul(1 / 8);
  const rimIn = s.mul(float(1).sub(avg)).mul(2.0).min(1.0);
  const halo = float(1).sub(s).mul(avg);
  // churning violet backlight (dark flames rising), faded to nothing at the plane's edges
  const p = tUv.sub(0.5).mul(vec2(GW_D, GH_D));
  const q = p.sub(vec2(0, 0.9)).mul(vec2(0.78, 1.0));
  const gl = float(1).sub(smoothstep(0.0, 4.4, length(q))).pow(1.3);
  const churn = mx_noise_float(vec3(p.x.mul(0.9), p.y.mul(0.6).sub(time.mul(0.9)), time.mul(0.3))).mul(0.5).add(0.5);
  const streak = mx_noise_float(vec3(p.x.mul(3.2), p.y.mul(0.45).sub(time.mul(1.5)), 2.0)).mul(0.5).add(0.5);
  const edgeFade = smoothstep(0.0, 0.12, tUv.x)
    .mul(smoothstep(1.0, 0.88, tUv.x))
    .mul(smoothstep(0.0, 0.14, tUv.y))
    .mul(smoothstep(1.0, 0.86, tUv.y));
  const field = gl.mul(churn.mul(0.7).add(0.35)).mul(streak.mul(0.55).add(0.65)).mul(edgeFade);
  const back = mix(deepC, violetC, gl.pow(0.8))
    .mul(field)
    .mul(glow)
    .add(redC.mul(field.mul(gl.pow(3.0))).mul(glow).mul(0.5));
  const body = voidC.mul(churn.mul(0.25).add(0.15));
  // dissolve into embers
  const dn = mx_noise_float(vec3(p.mul(1.3), time.mul(0.6))).mul(0.5).add(0.5);
  const keep = smoothstep(diss, diss.add(0.18), dn);
  const burnFront = keep.mul(float(1).sub(keep)).mul(4.0);
  const sideFade = smoothstep(0.0, 0.1, tUv.x).mul(smoothstep(1.0, 0.9, tUv.x)).mul(smoothstep(0.0, 0.12, tUv.y));
  mat.colorNode = mix(back.add(redC.mul(halo).mul(rim).mul(1.4)), body, s)
    .add(redC.mul(rimIn).mul(rim).mul(1.6))
    .add(boneC.mul(tusk).mul(s).mul(rim).mul(0.35))
    .add(goldC.mul(eye).mul(eyes))
    .add(violetC.mul(burnFront).mul(s).mul(2.4));
  mat.opacityNode = max(max(field.mul(glow).min(1.0), s.mul(sideFade)), eye.mul(eyes).min(1.0)).mul(keep).mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(G_W, G_H), mat);
  mesh.position.set(0, G_Y, G_Z);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, op, glow, rim, eyes, diss };
}

/* ── the gloom pool on the pedestal (normal blend: it darkens AND glows) ─── */
interface Pool {
  mesh: THREE.Mesh;
  op: FU;
  phase: FU;
}

function makePool(fx: FxScope): Pool {
  const time = fx.vfx.simTime;
  const op = uniform(0);
  const phase = uniform(0);
  const voidC = uniform(new THREE.Color(GLOOM_DARK));
  const redC = uniform(new THREE.Color(GLOOM));
  const hotC = uniform(new THREE.Color(GLOOM_HOT));
  const goldC = uniform(new THREE.Color(GOLD));
  const mat = alphaMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const a = atan(q.y, q.x);
  // noise sampled in a frame that turns with the arms (no seam: the arms use 3·θ, periodic)
  const ca = cos(phase.mul(0.667));
  const sa = sin(phase.mul(0.667));
  const qr = vec2(q.x.mul(ca).sub(q.y.mul(sa)), q.x.mul(sa).add(q.y.mul(ca)));
  const n = mx_noise_float(vec3(qr.mul(3.2), time.mul(0.5))).mul(0.5).add(0.5);
  const arms = sin(a.mul(3.0).sub(r.mul(8.0)).add(phase.mul(2.0))).mul(0.5).add(0.5);
  const m = smoothstep(0.35, 0.95, arms.mul(0.7).add(n.mul(0.5)));
  const fringe = m.mul(float(1).sub(m)).mul(4.0);
  const outer = smoothstep(1.0, 0.62, r);
  const eye = smoothstep(0.0, 0.22, r);
  mat.colorNode = mix(voidC, redC.mul(1.5), m.pow(2.0))
    .mul(eye.mul(0.75).add(0.25))
    .add(hotC.mul(fringe).mul(0.8))
    .add(goldC.mul(smoothstep(0.92, 1.0, m)).mul(0.3));
  mat.opacityNode = m.mul(0.4).add(0.58).mul(outer).mul(op);
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(SWIRL_R, 72), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 16;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, op, phase };
}

/* ── GLOOM (Tears of the Kingdom): writhing red-black tendrils bursting out of the table ─────────
   One instanced open cylinder (unit radius, y 0..1); every instance is bent in the vertex stage from a
   per-instance vec4 (angle around the pedestal, ring radius, height, seed). `grow` raises them out of the
   stone (staggered by seed) and sinks them back, `suck` bows the tips in towards the fist, `heat` drives the
   veins. Instance matrices stay identity (three applies them before positionNode), so the bend is world-true. */
interface Gloom {
  mesh: THREE.InstancedMesh;
  grow: FU;
  suck: FU;
  heat: FU;
}

const GLOOM_N = 30;

function makeGloom(fx: FxScope): Gloom {
  const time = fx.vfx.simTime;
  const grow = uniform(0);
  const suck = uniform(0);
  const heat = uniform(1);
  const data = new Float32Array(GLOOM_N * 4);
  for (let i = 0; i < GLOOM_N; i++) {
    const f = (i * 0.618034) % 1;
    // a 240° arc round the sides and back of the disc: the front (+z, the players' side) stays open for the
    // camera and the slab
    const a = (150 / 180) * Math.PI + ((i + 0.5) / GLOOM_N) * (240 / 180) * Math.PI + (f - 0.5) * 0.12;
    const r = 1.0 + f * 1.25 + (i % 3) * 0.1;
    data[i * 4] = a;
    data[i * 4 + 1] = r;
    data[i * 4 + 2] = 0.9 + (((i * 7) % 11) / 11) * 1.5 + (r < 1.5 ? 0.3 : 0);
    data[i * 4 + 3] = ((i * 37) % 29) / 29;
  }
  const td = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(data, 4), 'vec4');
  const ang = td.x;
  const rad = td.y;
  const H = td.z;
  const sd = td.w;

  const P = positionLocal;
  const v = clamp(P.y, 0, 1);
  // per-tendril growth: staggered starts, so the burst ripples
  const g = clamp(grow.mul(1.7).sub(sd.mul(0.7)), 0, 1);
  const w = v.mul(g);
  const outD = vec2(cos(ang), sin(ang));
  const sideD = vec2(sin(ang).negate(), cos(ang));
  const t = time;
  const wig = sin(w.mul(6.5).sub(t.mul(sd.mul(2.5).add(3.2))).add(sd.mul(40.0))).mul(0.2).mul(w);
  const wig2 = cos(w.mul(4.6).sub(t.mul(2.6)).add(sd.mul(17.0))).mul(0.14).mul(w);
  // lean out and curl, or (suck) bow the tips in towards the pedestal and up
  const lean = w.mul(w).mul(0.55).mul(float(1).sub(suck)).sub(w.mul(w).mul(rad.mul(0.75)).mul(suck));
  const radial = rad.add(lean).add(wig2);
  const thick = float(0.062)
    .mul(pow(float(1).sub(v), 0.85))
    .add(0.004)
    .mul(sd.mul(0.6).add(0.7))
    .mul(smoothstep(0.0, 0.12, g));
  const sx = outD.x.mul(radial).add(sideD.x.mul(wig)).add(P.x.mul(thick));
  const sz = outD.y.mul(radial).add(sideD.y.mul(wig)).add(P.z.mul(thick));
  const sy = w.mul(H).mul(suck.mul(0.25).add(1)).sub(float(1).sub(g).mul(0.02));

  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
  mat.positionNode = vec3(sx, sy, sz);
  const darkC = uniform(new THREE.Color(GLOOM_DARK));
  const redC = uniform(new THREE.Color(GLOOM));
  const hotC = uniform(new THREE.Color(GLOOM_HOT));
  // veins (3D noise on the unbent cylinder: no seam), pulses climbing the tendril, a burning tip
  const nv = mx_noise_float(vec3(P.x.mul(1.6), v.mul(7.0).sub(t.mul(1.5)), P.z.mul(1.6).add(sd.mul(13.0)))).mul(0.5).add(0.5);
  const vein = smoothstep(0.03, 0.0, abs(nv.sub(0.55))); // thin glowing filaments, not bands
  const pulse = smoothstep(0.86, 1.0, fract(v.mul(1.6).sub(t.mul(1.7)).add(sd.mul(3.1)))).mul(smoothstep(0.1, 0.4, v));
  const tip = smoothstep(0.8, 1.0, v);
  const glow = vein.mul(0.9).add(pulse.mul(0.55)).add(tip.mul(0.5)).mul(heat);
  const hotK = pulse.mul(tip.add(0.25)).mul(heat).mul(0.9);
  mat.colorNode = mix(darkC, redC.mul(2.6), clamp(glow.mul(0.6), 0, 1)).add(hotC.mul(hotK));

  const geo = new THREE.CylinderGeometry(1, 1, 1, 7, 22, true);
  geo.translate(0, 0.5, 0);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, GLOOM_N)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 15;
  mesh.visible = false;
  return { mesh, grow, suck, heat };
}

/* ── the Triforce halo: a camera-facing golden triangle-of-triangles behind the slab (hero frame) ── */
interface Halo {
  mesh: THREE.Mesh;
  op: FU;
  line: FU;
}

function makeHalo(fx: FxScope): Halo {
  const op = uniform(0);
  const line = uniform(0.012);
  const goldC = uniform(new THREE.Color(GOLD));
  const hotC = uniform(new THREE.Color(GOLD_HI));
  const mat = additiveMat(fx);
  const h = 0.8;
  const p = uv().sub(vec2(0.5, 0.45));
  const sdBig = max(max(p.y.negate(), dot(p, vec2(0.866, 0.5))), dot(p, vec2(-0.866, 0.5))).sub(h / 3);
  const sdMid = max(max(p.y, dot(p, vec2(0.866, -0.5))), dot(p, vec2(-0.866, -0.5))).sub(h / 6);
  const inBig = step(sdBig, 0.0);
  const lines = smoothstep(line, 0.0, abs(sdBig)).add(smoothstep(line.mul(0.8), 0.0, abs(sdMid)).mul(inBig));
  const top = inBig.mul(step(h / 6, p.y)).mul(0.16);
  const halo = smoothstep(0.06, 0.0, abs(sdBig)).mul(0.25);
  mat.colorNode = mix(goldC, hotC, lines.min(1.0)).mul(2.0);
  mat.opacityNode = lines.add(top).add(halo).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, op, line };
}

/* ── the portrait matted on black, for the apparition ──────────────────────
   The kit's apparition reads RGB only, and this TotK key art is a transparent webp whose empty pixels still carry
   red colour bleed (alpha 0): the spectral ghost lit them as a red slab with hard rectangular edges. A one-off
   canvas (≤ 1024 px, built at build time) with the image composited on black keeps the ghost to the figure. */
function mattedPortrait(fx: FxScope, src: THREE.Texture): THREE.Texture {
  const img = src.image as (CanvasImageSource & { width?: number; height?: number }) | undefined;
  if (!img?.width || !img.height) return src;
  const k = Math.min(1, 1024 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const g = c.getContext('2d');
  if (!g) return src;
  try {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
  } catch {
    return src;
  }
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/* ────────────────────────────────────────────────────────────────────────── */

const triforceOfPower: CinematicDef = {
  id: 'triforce-of-power',
  title: 'TRIFORZA DEL POTERE',
  subtitle: 'Ganondorf — Il potere non si chiede: si prende.',
  owner: 'ganondorf',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, pedestalTop, tableSlabs, character } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
    const sig = character.vfx.sfxKey || 'mythic_thunder';
    const smokeTint = mixHex(ctx.colors.primaryHex, VOID, 0.45);
    const R = rest.position;
    const RR = rest.rotation;

    /* scratch (no allocation in per-frame hooks) */
    const fist = new THREE.Vector3().copy(R);
    const markL = new THREE.Vector3();
    const absStart = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const pedC = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.012, pedestalTop.z);
    const tableC = new THREE.Vector3(pedestalTop.x, 0.02, pedestalTop.z);
    const hit = new THREE.Vector3(R.x + PEAK_OFF[0], R.y + PEAK_OFF[1], R.z + PEAK_OFF[2] + 0.3);
    const windAim = new THREE.Vector3(R.x + WIND_OFF[0], R.y + WIND_OFF[1], R.z + WIND_OFF[2]);
    const haloAt = new THREE.Vector3(R.x, R.y + 0.12, R.z - 0.75);

    /* ── build everything up-front (materials compile during the prelude) ── */
    const pool = makePool(fx);
    pool.mesh.position.copy(pedC);
    const sigil = makeSigil(fx);
    sigil.mesh.position.set(pedC.x, pedC.y + 0.006, pedC.z);
    const gloom = makeGloom(fx);
    gloom.mesh.position.copy(tableC);
    const ganon = makeGanon(fx);
    const blast = makeBlast(fx);
    blast.mesh.position.copy(hit);
    const implodes = [makeImplode(fx), makeImplode(fx), makeImplode(fx)];
    const mark = makeMark(fx, slab.body);
    const haloBurst = makeHalo(fx);
    const haloStand = makeHalo(fx);
    haloBurst.mesh.position.copy(haloAt);
    haloStand.mesh.position.copy(haloAt);

    const formation = fx.add(new THREE.Group());
    formation.position.copy(FORM_C);
    formation.updateWorldMatrix(true, false);
    const triGeo = triangleGeometry(TRI_S);
    const power = makeTriangle(fx, triGeo, formation, new THREE.Vector3(0, ((2 * TRI_H) / 3) * GAP, 0));
    const wisdom = makeTriangle(fx, triGeo, formation, new THREE.Vector3((-TRI_S / 2) * GAP, (-TRI_H / 3) * GAP, 0));
    const courage = makeTriangle(fx, triGeo, formation, new THREE.Vector3((TRI_S / 2) * GAP, (-TRI_H / 3) * GAP, 0));
    const tris = [power, wisdom, courage] as const;
    // out of the void high above, each on its own spiral
    const STARTS = [
      [0.2, 6.3, -1.6],
      [-2.1, 5.6, -0.5],
      [2.3, 5.9, -0.7],
    ] as const;
    const SPINS = [6 * Math.PI, -5 * Math.PI, 5 * Math.PI] as const;
    const PANS = [0, -0.55, 0.55] as const;

    const st = { spin: 1.6, absorb: 0 };
    let stopAura: (() => void) | null = null;
    let stopFlame: (() => void) | null = null;
    let stopPowerTrail: ((fade?: number) => void) | null = null;
    let stopPunchTrail: ((fade?: number) => void) | null = null;
    let stopGloomEmbers: (() => void) | null = null;
    const descentTrails: ((fade?: number) => void)[] = [];

    const cam = fx.camera;
    fx.onUpdate((dt) => {
      pool.phase.value += dt * st.spin;
      haloBurst.mesh.quaternion.copy(cam.quaternion);
      haloStand.mesh.quaternion.copy(cam.quaternion);
      if (slab.group.visible) slabPoint(ctx, 0, 0, 0.08, fist);
      const a = st.absorb;
      if (a > 0 && a < 1) {
        // the Triforce of Power dives into the slab, homing on the brand's top piece
        slabPoint(ctx, 0, MARK_Y + MARK_TOP_DY, MARK_Z, markL);
        formation.worldToLocal(markL);
        const m = power.mesh;
        m.position.lerpVectors(absStart, markL, a);
        m.position.y += Math.sin(Math.PI * a) * 0.45;
        m.scale.setScalar(1 + (POWER_END_SCALE - 1) * a);
        m.rotation.set(0, 0, a * TAU);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.035, exposure: 0.72, key: 0.2, duration: 0.35 });

    /* S1 — LA DISCESA: looking up into the void, the three pieces spin down out of nothing */
    c.shot(0, SKY_A, { to: SKY_B, hold: T_S2, ease: 'sine.inOut' });
    tl.call(() => {
      rig.breathing = 0.25;
      fx.key({ color: mixHex(GOLD, '#FFE9CF', 0.4), intensity: 0.55, angle: 0.22, duration: 0.4, aim: FORM_C });
      fx.post('saturation', 0.92, 0.4);
      fx.pedestalGlow(GOLD, 0.6, 0.4);
      fx.haze(GOLD, 0.15, 1.2);
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.6 });
      fx.sfx('rarity_epic', { volume: 0.3, rate: 0.55, delay: 0.08 });
      // a fine gold dust falling through the key cone
      fx.burst({
        count: 40,
        at: [0, 3.6, -1.1],
        spread: [1.6, 1.4, 0.8],
        velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.1, 0.35] },
        life: [1.2, 1.7],
        size: [0.01, 0.022],
        color: [GOLD, GOLD_HI],
        drag: 0.4,
        shape: 'dot',
        intensity: [1.2, 2.0],
      });
    }, [], 0);

    tris.forEach((tri, i) => {
      const t0 = T_DESC[i]!;
      const s0 = STARTS[i]!;
      const f = tri.final;
      const sign = i === 1 ? -1 : 1;
      tl.set(tri.mesh, { visible: true }, t0);
      tl.fromTo(
        tri.mesh.position,
        { x: s0[0], y: s0[1], z: s0[2] },
        { x: f.x * 1.4, y: f.y * 1.4 + 0.1, z: 0.3, duration: T_NEAR - t0, ease: 'power3.out', immediateRender: false },
        t0,
      );
      tl.fromTo(
        tri.mesh.rotation,
        { x: 1.1, y: SPINS[i]!, z: sign * 0.6 },
        { x: 0.12, y: 0.4 * sign, z: 0, duration: T_NEAR - t0, ease: 'power3.out', immediateRender: false },
        t0,
      );
      // the magnetic snap into formation
      tl.to(tri.mesh.position, { x: f.x, y: f.y, z: f.z, duration: T_LOCK - T_NEAR, ease: 'power3.in' }, T_NEAR);
      tl.to(tri.mesh.rotation, { x: 0, y: 0, z: 0, duration: T_LOCK - T_NEAR, ease: 'power3.in' }, T_NEAR);
      tl.call(() => {
        descentTrails.push(fx.trail(tri.mesh, { color: GOLD, width: 0.12, length: 26, intensity: 2.2 }));
        fx.sfx('card_whoosh', { volume: 0.34, rate: 0.55 + i * 0.07, pan: PANS[i]!, delay: 0.01 });
      }, [], t0);
    });

    /* S2 — IL PATTO: the snap, the claim, the flight of Wisdom and Courage */
    c.shot(T_S2, PACT_A, { to: PACT_B, hold: T_S3 - T_S2, ease: 'sine.out' });
    tl.call(() => {
      for (const stop of descentTrails) stop(0.25);
      fx.sfx('rarity_rare', { volume: 0.85, rate: 0.72 });
      fx.sfx('card_place', { volume: 0.6, rate: 0.62 });
      fx.flash(GOLD_HI, 0.08, 0.2);
      fx.shockwave(FORM_C, { color: GOLD, radius: 2.4, duration: 0.6, facing: 'camera', intensity: 1.6, thickness: 0.04 });
      tmp.copy(FORM_C).setZ(FORM_C.z + 0.8);
      fx.light(tmp, { color: GOLD, intensity: 12, duration: 0.8, distance: 7 });
      fx.burst({
        count: 36,
        at: FORM_C,
        spread: [0.7, 0.6, 0.05],
        velocity: { radial: [0.5, 1.6] },
        life: [0.5, 1.0],
        size: [0.03, 0.07],
        color: [GOLD, GOLD_HI, HOT],
        drag: 1.5,
        gravity: 0.6,
        shape: 'star',
        spin: [-4, 4],
        intensity: [2, 3.2],
      });
      fx.key({ color: GOLD, intensity: 0.7, angle: 0.26, duration: 0.2, aim: FORM_C });
      fx.haze(GOLD, 0.22, 1.0);
      fx.shake(0.16);
    }, [], T_LOCK);
    for (const tri of tris) {
      tl.fromTo(tri.sweep, { value: -0.8 }, { value: 1.0, duration: 0.42, ease: 'power1.inOut', immediateRender: false }, T_LOCK);
      tl.to(tri.glow, { value: 2.0, duration: 0.05, ease: 'none' }, T_LOCK);
      tl.to(tri.glow, { value: 1.3, duration: 0.2, ease: 'power2.out' }, T_LOCK + 0.05);
    }
    // Power is claimed; Wisdom and Courage go cold
    tl.to(power.glow, { value: 4.2, duration: 0.1, ease: 'power2.in' }, T_CLAIM);
    tl.to(power.hot, { value: 0.5, duration: 0.1, ease: 'power2.in' }, T_CLAIM);
    tl.to([wisdom.glow, courage.glow], { value: 0.05, duration: 0.12, ease: 'power2.out' }, T_CLAIM);
    tl.to([wisdom.dim, courage.dim], { value: 1, duration: 0.14, ease: 'power2.out' }, T_CLAIM);
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.8, rate: 0.8 });
      power.mesh.getWorldPosition(tmp);
      fx.light(tmp, { color: GOLD_HI, intensity: 22, attack: 0.06, duration: 0.6, distance: 7 });
      fx.burst({
        count: 28,
        at: tmp,
        spread: 0.25,
        velocity: { radial: [1.5, 3.2] },
        life: [0.3, 0.6],
        size: [0.025, 0.05],
        color: [GOLD_HI, HOT, GOLD],
        drag: 2,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
      fx.shockwave(tmp, { color: GOLD_HI, radius: 1.1, duration: 0.35, facing: 'camera', intensity: 1.6, thickness: 0.05 });
    }, [], T_CLAIM + 0.06);
    for (const [tri, side] of [
      [wisdom, -1],
      [courage, 1],
    ] as const) {
      tl.to(tri.mesh.position, { x: tri.final.x + side * 2.4, y: tri.final.y - 1.2, z: -0.6, duration: 0.26, ease: 'power2.in' }, T_FLEE);
      tl.to(tri.mesh.rotation, { y: side * Math.PI * 2.2, z: -side * 0.8, duration: 0.26, ease: 'power2.in' }, T_FLEE);
      tl.to(tri.op, { value: 0, duration: 0.12, ease: 'power1.in' }, T_FLEE + 0.14);
      tl.set(tri.mesh, { visible: false }, T_FLEE + 0.27);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.85, pan: -0.7, delay: 0.01 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.95, pan: 0.7, delay: 0.04 });
    }, [], T_FLEE);
    // the claimed piece settles into a slow, heavy hover
    tl.to(power.glow, { value: 3.2, duration: 0.4, ease: 'power2.out' }, T_CLAIM + 0.14);
    tl.to(power.hot, { value: 0.25, duration: 0.4, ease: 'power2.out' }, T_CLAIM + 0.14);
    tl.to(power.mesh.rotation, { y: Math.PI * 2, duration: T_ABS0 - T_FLEE, ease: 'sine.inOut' }, T_FLEE);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */

    /* S3 — IL RE DEMONE: the gloom floods the vault, Ganondorf towers behind it */
    c.shot(T_S3, GLOOM_A, { to: GLOOM_B, hold: T_S4 - T_S3, ease: 'sine.inOut', roll: -0.04, rollTo: -0.015 });
    tl.call(() => {
      rig.breathing = 0.4;
      fx.ambience(0.06, 0.08);
      fx.key({ color: GLOOM_KEY, intensity: 0.85, angle: 0.3, duration: 0.1, aim: pedC });
      fx.post('saturation', 1.05, 0.2);
      fx.post('vignette', 1.15, 0.2);
      fx.edgeGlow(GLOOM, 0.22, 0.25);
      fx.pedestalGlow(GLOOM, 2.6, 0.12);
      fx.haze(GLOOM, 0.5, 1.4);
      fx.sfx('vfx_shadow', { volume: 0.85, rate: 0.55 });
      fx.sfx('mythic_rumble', { volume: 0.7, rate: 0.5 });
      fx.sfx('vfx_flame', { volume: 0.45, rate: 0.55, delay: 0.06 });
      fx.light(pedC, { color: GLOOM, intensity: 24, attack: 0.1, duration: 1.0, distance: 10 });
      // ash and dark smoke heaving out of the pool
      fx.burst({
        count: 26,
        at: [pedC.x, pedC.y + 0.1, pedC.z],
        ring: { radius: [0.6, 1.4] },
        velocity: { radial: [0.3, 0.8], swirl: [1.0, 1.8], dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.8] },
        life: [0.9, 1.4],
        size: [0.3, 0.6],
        endScale: 2,
        color: [BLOOD, GLOOM_DARK, SMOKE],
        drag: 1.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.75,
      });
      stopGloomEmbers = fx.stream({
        count: 0,
        rate: 36,
        duration: 2.2,
        at: tableC,
        ring: { radius: [0.9, 2.3], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.5, 1.3], swirl: [0.4, 0.9] },
        life: [0.7, 1.1],
        size: [0.015, 0.032],
        color: [GLOOM, GLOOM_HOT, EMBER],
        drag: 0.6,
        shape: 'ember',
        intensity: [1.6, 2.8],
      });
    }, [], T_S3);
    tl.to(pool.op, { value: 1, duration: 0.18, ease: 'power2.out' }, T_GLOOM);
    tl.fromTo(pool.mesh.scale, { x: 0.2, y: 0.2 }, { x: 1, y: 1, duration: 0.4, ease: 'expo.out', immediateRender: false }, T_GLOOM);
    tl.set(sigil.op, { value: 1 }, T_GLOOM + 0.04);
    tl.fromTo(sigil.trace, { value: 0 }, { value: 1.04, duration: 0.5, ease: 'power2.inOut', immediateRender: false }, T_GLOOM + 0.04);
    tl.set(gloom.mesh, { visible: true }, T_GLOOM);
    tl.fromTo(gloom.grow, { value: 0 }, { value: 1, duration: 0.7, ease: 'power3.out', immediateRender: false }, T_GLOOM + 0.02);
    tl.fromTo(gloom.heat, { value: 2.2 }, { value: 1, duration: 0.6, ease: 'power2.out', immediateRender: false }, T_GLOOM + 0.02);
    c.tableQuake(T_GLOOM + 0.05, { height: 0.07, tilt: 0.06, duration: 0.45, stagger: 0.02 });

    // the Demon King in the haze (c.apparition's timing, on the matted portrait — see mattedPortrait)
    const king = createApparition(fx, mattedPortrait(fx, portraitTexture(slab)), {
      look: 'spectral',
      colorA: '#FF5230',
      colorB: GOLD,
      at: [4.95, 3.0, -3.05],
      height: 6.0,
      from: 'up',
      feather: 1,
      intensity: 2.1,
      primary: character.vfx.primaryColor,
      secondary: character.vfx.secondaryColor,
    });
    {
      const t0 = T_S3 + 0.06;
      const tin = 0.5;
      const hold = 0.58;
      const out = 0.36;
      const rise = 0.45;
      const y0 = king.mesh.position.y;
      king.mesh.visible = false;
      tl.set(king.mesh, { visible: true }, t0);
      tl.fromTo(king.reveal, { value: 0 }, { value: 1, duration: tin, ease: 'power2.out', immediateRender: false }, t0);
      tl.to(king.reveal, { value: 0, duration: out, ease: 'power2.in' }, t0 + tin + hold);
      tl.set(king.mesh, { visible: false }, t0 + tin + hold + out);
      tl.fromTo(king.mesh.position, { y: y0 - rise / 2 }, { y: y0 + rise / 2, duration: tin + hold + out, ease: 'sine.inOut', immediateRender: false }, t0);
      tl.fromTo(king.mesh.scale, { x: 0.92, y: 0.92 }, { x: 1, y: 1, duration: tin + hold, ease: 'power2.out', immediateRender: false }, t0);
    }
    c.caption(T_CAPTION, {
      speaker: 'Ganondorf',
      line: "La storia della luce e dell'ombra sarà scritta col sangue!",
      original: 'The history of light and shadow will be written in blood!',
      cps: 42,
      hold: 0.55,
    });

    // the slab rises out of the pool, small and dark, turned away into the wind-up
    reveal(ctx, tl, T_SLAB);
    tl.fromTo(
      slab.group.position,
      { x: R.x + RISE_OFF[0], y: R.y + RISE_OFF[1], z: R.z + RISE_OFF[2] },
      { x: R.x + WIND_OFF[0], y: R.y + WIND_OFF[1], z: R.z + WIND_OFF[2], duration: T_S4 - T_SLAB, ease: 'power3.out', immediateRender: false },
      T_SLAB,
    );
    tl.fromTo(
      slab.group.rotation,
      { x: RR.x + RISE_ROT[0], y: RR.y + RISE_ROT[1], z: RR.z + RISE_ROT[2] },
      { x: RR.x + WIND_ROT[0], y: RR.y + WIND_ROT[1], z: RR.z + WIND_ROT[2], duration: T_S4 - T_SLAB, ease: 'power2.out', immediateRender: false },
      T_SLAB,
    );
    tl.fromTo(slab.group.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1, y: 1, z: 1, duration: T_S4 - T_SLAB, ease: 'power3.out', immediateRender: false }, T_SLAB);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 0.8 });
      fx.burst({
        count: 18,
        at: [pedC.x, pedC.y + 0.15, pedC.z],
        spread: [0.35, 0.1, 0.35],
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.2, 2.4], swirl: [0.8, 1.6] },
        life: [0.5, 0.9],
        size: [0.3, 0.55],
        endScale: 2,
        color: [smokeTint, SMOKE, BLOOD],
        drag: 1.8,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.75,
      });
    }, [], T_SLAB);

    // the Triforce of Power dives into the slab and brands the glass
    tl.call(() => {
      absStart.copy(power.mesh.position);
      stopPowerTrail = fx.trail(power.mesh, { color: GOLD, width: 0.09, length: 20, intensity: 2.6 });
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.25, delay: 0.01 });
    }, [], T_ABS0);
    tl.to(st, { absorb: 1, duration: T_ABS1 - T_ABS0, ease: 'power2.in' }, T_ABS0);
    tl.set(power.mesh, { visible: false }, T_ABS1);
    tl.call(() => {
      stopPowerTrail?.(0.15);
      fx.sfx('rarity_rare', { volume: 0.6, rate: 1.35 });
      slabPoint(ctx, 0, MARK_Y + MARK_TOP_DY, MARK_Z + 0.02, tmp);
      fx.light(tmp, { color: GOLD, intensity: 18, duration: 0.4, distance: 5 });
      fx.burst({
        count: 22,
        at: tmp,
        spread: 0.04,
        velocity: { radial: [1.2, 2.6] },
        life: [0.2, 0.42],
        size: [0.02, 0.04],
        color: [GOLD_HI, GOLD, HOT],
        drag: 2.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_ABS1);
    tl.fromTo(mark.op, { value: 0 }, { value: 1, duration: 0.04, ease: 'none', immediateRender: false }, T_ABS1);
    tl.fromTo(mark.glow, { value: 6 }, { value: 3, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_ABS1);
    tl.fromTo(mark.hot, { value: 1 }, { value: 0.15, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_ABS1);

    /* S4 — MAŌ: the wind-up, the face, the man becomes the beast */
    c.shot(T_S4, WIND_A, { to: WIND_B, hold: T_THRUST - T_S4, ease: 'sine.in', roll: -0.1, rollTo: -0.06 });
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.7, rate: 0.45 });
      fx.key({ color: VIOLET_KEY, intensity: 0.65, angle: 0.2, duration: 0.25, aim: windAim });
      fx.ambience(0.05, 0.25);
      fx.post('saturation', 0.88, 0.3);
      fx.edgeGlow(VIOLET, 0.32, 0.35);
      fx.haze(VIOLET, 0.8, 1.0);
    }, [], T_S4);
    // coil: pulled further back, twisting away (the Warlock Punch never faces you until it lands)
    tl.to(slab.group.position, { x: R.x + COIL_OFF[0], y: R.y + COIL_OFF[1], z: R.z + COIL_OFF[2], duration: T_THRUST - T_S4, ease: 'sine.inOut' }, T_S4);
    tl.to(slab.group.rotation, { x: RR.x + COIL_ROT[0], y: RR.y + COIL_ROT[1], z: RR.z + COIL_ROT[2], duration: T_THRUST - T_S4, ease: 'sine.inOut' }, T_S4);

    // the super-art cut-in: his face, the Secret Stone igniting on his brow
    const ci = c.cutIn(T_CUTIN, {
      focus: CUT_FOCUS,
      zoom: 0.15,
      from: 'left',
      y: 0.32,
      height: 0.24,
      slant: 5,
      label: '魔王',
      sublabel: 'maō · il re dei demoni',
      labelFont: 'cjk',
      colorA: '#1C0407',
      colorB: GOLD,
      in: 0.12,
      hold: 0.34,
      out: 0.1,
      seed: 11,
    });
    {
      const s = ci.toWindow(STONE[0], STONE[1]);
      const r = ci.geom.imgH * 0.042;
      const glowEl = el(
        'div',
        {
          position: 'absolute',
          left: `${s.x - r}px`,
          top: `${s.y - r}px`,
          width: `${2 * r}px`,
          height: `${2 * r}px`,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(255,250,225,1) 0%, rgba(255,196,70,0.85) 18%, rgba(232,44,30,0.4) 45%, rgba(0,0,0,0) 70%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        ci.art,
      );
      const streakEl = el(
        'div',
        {
          position: 'absolute',
          left: `${s.x - r * 4}px`,
          top: `${s.y - 1.5}px`,
          width: `${r * 8}px`,
          height: '3px',
          background: 'linear-gradient(90deg, rgba(255,200,80,0) 0%, rgba(255,236,170,0.95) 50%, rgba(255,200,80,0) 100%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        ci.art,
      );
      tl.fromTo(glowEl, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.2, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.15);
      tl.to(glowEl, { opacity: 0.7, scale: 0.85, duration: 0.3, ease: 'sine.inOut' }, T_CUTIN + 0.25);
      tl.fromTo(streakEl, { opacity: 0, scaleX: 0.2 }, { opacity: 1, scaleX: 1, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.15);
      tl.to(streakEl, { opacity: 0, scaleX: 1.4, duration: 0.3, ease: 'power1.in' }, T_CUTIN + 0.27);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.45, rate: 1.2 });
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.85, delay: 0.1 });
    }, [], T_CUTIN);
    tl.call(() => fx.sfx('stat_tick', { volume: 0.5, rate: 0.55 }), [], T_CUTIN + 0.15);

    // the man burns away in the haze… and the beast rises in his place
    tl.to(king.warp, { value: 1, duration: 0.3, ease: 'power1.in' }, T_BEAST - 0.1);
    tl.to(king.glitch, { value: 0.35, duration: 0.3, ease: 'power1.in' }, T_BEAST);
    tl.set(ganon.mesh, { visible: true }, T_BEAST);
    tl.fromTo(ganon.mesh.position, { y: G_Y - 2.6 }, { y: G_Y, duration: 0.45, ease: 'power3.out', immediateRender: false }, T_BEAST);
    tl.fromTo(ganon.op, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.out', immediateRender: false }, T_BEAST);
    tl.fromTo(ganon.glow, { value: 0 }, { value: 1, duration: 0.4, ease: 'power1.out', immediateRender: false }, T_BEAST);
    tl.to(ganon.rim, { value: 1.4, duration: 0.25, ease: 'power1.out' }, T_BEAST + 0.1);
    // the beast's own shot: the backlight surges so the silhouette cuts out of the dark
    tl.to(ganon.glow, { value: 1.7, duration: 0.12, ease: 'power2.out' }, T_S4B);
    tl.to(ganon.rim, { value: 2.2, duration: 0.12, ease: 'power2.out' }, T_S4B);
    tl.to(ganon.mesh.scale, { x: 1.04, y: 1.04, duration: T_PUNCH - T_CHARGE, ease: 'sine.inOut' }, T_CHARGE);
    tl.call(() => fx.sfx('vfx_shadow', { volume: 0.9, rate: 0.5 }), [], T_BEAST);

    // the gloom bows in towards the fist
    tl.to(gloom.suck, { value: 0.6, duration: T_THRUST - T_BEAST, ease: 'power2.in' }, T_BEAST);
    tl.to(gloom.heat, { value: 1.6, duration: T_THRUST - T_BEAST, ease: 'power1.in' }, T_BEAST);
    tl.to(st, { spin: 9, duration: 0.4, ease: 'power2.in' }, T_BEAST);
    tl.to(pool.mesh.scale, { x: 0.35, y: 0.35, duration: T_THRUST - T_BEAST, ease: 'power3.in' }, T_BEAST);
    tl.to(sigil.inten, { value: 1.1, duration: 0.3, ease: 'power1.out' }, T_BEAST);

    /* S4b — LA BESTIA: low, past the coiled fist, up into the beast's burning eyes */
    c.shot(T_S4B, BEAST_A, { to: BEAST_B, hold: T_THRUST - T_S4B, ease: 'sine.in', roll: 0.06, rollTo: 0.09 });

    // Warlock Punch charge: the eyes, the warp, the crackle
    tl.to(ganon.eyes, { value: 3.4, duration: 0.06, ease: 'power2.in' }, T_CHARGE);
    tl.to(ganon.eyes, { value: 2.2, duration: 0.2, ease: 'power1.out' }, T_CHARGE + 0.06);
    tl.to(mark.glow, { value: 4.5, duration: 0.2, ease: 'power1.in' }, T_CHARGE + 0.05);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.85, rate: 0.85 });
      fx.sfx('vfx_aura', { volume: 0.45, rate: 0.6 });
      fx.post('chroma', 0.008, 0.2);
      fx.edgeGlow(VIOLET, 0.55, 0.2);
      fx.key({ color: VIOLET_KEY, intensity: 0.75, angle: 0.16, duration: 0.2 });
      for (const ring of implodes) {
        ring.mesh.position.copy(fist);
        ring.mesh.quaternion.copy(fx.camera.quaternion);
      }
      // dark flame wrapping the fist
      stopAura = fx.stream({
        count: 0,
        rate: 70,
        at: fist,
        spread: [0.45, 0.7, 0.08],
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.6, 1.4] },
        life: [0.35, 0.6],
        size: [0.14, 0.3],
        endScale: 1.8,
        color: [SMOKE, smokeTint, DEEP],
        drag: 1.0,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.8,
      });
      stopFlame = fx.stream({
        count: 0,
        rate: 90,
        at: fist,
        spread: [0.5, 0.8, 0.06],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.8, 1.8] },
        life: [0.25, 0.45],
        size: [0.03, 0.07],
        color: [VIOLET, LILAC, GERUDO],
        drag: 0.8,
        shape: 'ember',
        hot: 0.3,
        intensity: [1.8, 3],
      });
      // motes sucked into the fist
      for (let k = 0; k < 3; k++)
        fx.burst({
          count: 22,
          at: fist,
          ring: { radius: [1.3, 1.6], axis: 'z' },
          velocity: { radial: [-3.6, -4.4], swirl: [1.5, 2.5] },
          life: [0.3, 0.36],
          size: [0.02, 0.045],
          color: [LILAC, VIOLET, GOLD],
          shape: 'spark',
          stretch: 0.05,
          intensity: 2.6,
          delay: k * 0.06,
        });
    }, [], T_CHARGE);
    implodes.forEach((ring, k) => {
      const t = T_CHARGE + k * 0.07;
      tl.fromTo(ring.prog, { value: 1 }, { value: 0.04, duration: 0.2, ease: 'power2.in', immediateRender: false }, t);
      tl.fromTo(ring.op, { value: 0 }, { value: 1, duration: 0.05, ease: 'none', immediateRender: false }, t);
      tl.to(ring.op, { value: 0, duration: 0.03, ease: 'none' }, t + 0.18);
    });
    rattle(ctx, tl, T_CHARGE + 0.03, 0.012, 0.15, 6);
    CRACKLE.forEach((t, k) => {
      tl.call(() => {
        for (let j = 0; j < 2; j++) {
          dir.set(rand(-1, 1), rand(-0.6, 1), rand(-0.3, 0.6)).normalize();
          tmp.copy(fist).addScaledVector(dir, rand(0.9, 1.4));
          fx.bolt(tmp, fist, { color: BOLT, segments: 9, jitter: 0.14, branches: 1, duration: 0.12, width: 0.014, intensity: 5 });
        }
        if (k % 2 === 0) fx.sfx('vfx_lightning', { volume: 0.32, rate: rand(1.1, 1.4), delay: 0.005 });
      }, [], t);
    });

    /* S5 — WARLOCK PUNCH: at the lens */
    c.shot(T_THRUST, FRONT, { roll: 0.03, rollTo: 0 });
    tl.call(() => {
      stopAura?.();
      stopFlame?.();
      fx.sfx('card_whoosh', { volume: 0.7, rate: 0.7 });
      stopPunchTrail = fx.trail(slab.group, { color: VIOLET, width: 0.5, length: 10, intensity: 1.8 });
    }, [], T_THRUST);
    tl.to(slab.group.position, { x: R.x + PEAK_OFF[0], y: R.y + PEAK_OFF[1], z: R.z + PEAK_OFF[2], duration: T_PUNCH - T_THRUST, ease: 'power4.in' }, T_THRUST);
    tl.to(slab.group.rotation, { x: RR.x + PEAK_ROT[0], y: RR.y + PEAK_ROT[1], z: RR.z + PEAK_ROT[2], duration: T_PUNCH - T_THRUST, ease: 'power3.in' }, T_THRUST);
    tl.to(gloom.heat, { value: 3, duration: 0.08, ease: 'power2.in' }, T_PUNCH - 0.08);

    tl.call(() => {
      fx.sfx(sig, { volume: 1 });
      fx.sfx('mythic_punch', { volume: 0.9, rate: 0.85 });
      fx.sfx('mythic_explosion', { volume: 0.7, rate: 0.8, delay: 0.05 });
      fx.hitStop(0.12, 0.04);
      // violet frame, then gold (real time: not slowed by the hit-stop)
      fx.flash(VIOLET, 0.35, 0.14);
      fx.timeline().call(() => fx.flash(GOLD_HI, 0.25, 0.35), [], 0.07);
      fx.shake(1.0);
      fx.fov(-4);
      fx.post('chroma', 0.014, 0.03);
      fx.post('saturation', 1.15, 0.05);
      fx.edgeGlow(GERUDO, 0.75, 0.04);
      fx.shock(hit, { strength: 0.05, duration: 0.6, radius: 1.0 });
      fx.light(hit, { color: VIOLET, intensity: 45, duration: 0.8, distance: 12 });
      fx.light(pedC, { color: GERUDO, intensity: 40, duration: 0.9, distance: 14 });
      fx.ambience(0.6, 0.03);
      fx.key({ color: LILAC, intensity: 1.8, angle: 0.45, duration: 0.03, aim: R });
      fx.pedestalGlow(VIOLET, 6, 0.03);
      fx.pedestalKick(36, 2.0);
      fx.haze(VIOLET, 1.4, 1.0);
      slab.pulse(5, 0.8);
      slab.sweep(0.4, 2.2);
      // the fist's shockwave: a Mach train of rings racing at the lens
      dir.copy(fx.camera.position).sub(hit).normalize();
      for (let k = 0; k < 3; k++) {
        tmp.copy(hit).addScaledVector(dir, k * 0.55);
        fx.shockwave(tmp, {
          color: k === 1 ? GOLD : VIOLET,
          radius: 1.3 + k * 0.7,
          duration: 0.42,
          facing: 'camera',
          intensity: 3 - k * 0.6,
          thickness: 0.06,
          delay: k * 0.035,
        });
      }
      fx.shockwave(hit, { color: GERUDO, radius: 3.6, duration: 0.7, facing: 'camera', intensity: 2.0, thickness: 0.04, delay: 0.02 });
      fx.sphere(hit, { mode: 'shell', radius: 2.2, duration: 0.45, color: VIOLET, intensity: 0.6 });
      // violet lightning torn out of the blast
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + rand(-0.4, 0.4) + 0.4;
        tmp2.set(Math.cos(a), Math.sin(a) * 0.8, rand(-0.2, 0.3)).normalize();
        tmp.copy(hit).addScaledVector(tmp2, rand(1.0, 1.7));
        fx.bolt(hit, tmp, { color: BOLT, segments: 12, jitter: 0.14, branches: 1, duration: 0.2, width: 0.014, intensity: 3.5 });
      }
      // sparks at the lens, embers, dark smoke
      fx.burst({
        count: 70,
        at: hit,
        spread: 0.1,
        velocity: { dir, cone: 0.7, speed: [6, 14] },
        life: [0.16, 0.36],
        size: [0.02, 0.045],
        color: [LILAC, VIOLET, GOLD_HI],
        drag: 1.4,
        shape: 'spark',
        stretch: 0.08,
        hot: 1,
        intensity: 3.4,
      });
      fx.burst({
        count: 46,
        at: hit,
        spread: 0.2,
        velocity: { radial: [2.5, 6] },
        life: [0.5, 1.0],
        size: [0.02, 0.045],
        color: [GERUDO, EMBER, GOLD],
        drag: 1.6,
        gravity: 2.5,
        shape: 'ember',
        hot: 0.6,
        intensity: [2.2, 3.4],
      });
      fx.burst({
        count: 24,
        at: hit,
        spread: 0.3,
        velocity: { radial: [1.6, 3.2] },
        life: [0.6, 0.95],
        size: [0.35, 0.7],
        endScale: 2.2,
        color: [SMOKE, smokeTint, DEEP],
        drag: 2.6,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
    }, [], T_PUNCH);

    // the Smash "finishing blow": the frozen blast in slow motion, the lens creeping in through speed lines
    c.ramp(T_PUNCH + 0.004, 0.2, { in: 0.03, hold: 0.3, out: 0.22 });
    c.move(T_PUNCH + 0.006, SMASH, 0.12, 'power2.out');
    c.focusLines(T_PUNCH + 0.006, { color: '#F4E9FF', inner: 0.4, density: 1.1, opacity: 0.55, in: 0.03, hold: 0.07, out: 0.06, blend: 'screen' });

    // the blast: a dark sphere that burns itself open
    tl.set(blast.mesh, { visible: true }, T_PUNCH);
    tl.fromTo(blast.mesh.scale, { x: 0.25, y: 0.25, z: 0.25 }, { x: 1.35, y: 1.35, z: 1.35, duration: 0.42, ease: 'expo.out', immediateRender: false }, T_PUNCH);
    tl.fromTo(blast.thr, { value: -0.35 }, { value: 0.95, duration: 0.5, ease: 'power1.in', immediateRender: false }, T_PUNCH + 0.01);
    tl.to(blast.op, { value: 0, duration: 0.15, ease: 'power1.in' }, T_PUNCH + 0.38);
    tl.set(blast.mesh, { visible: false }, T_PUNCH + 0.55);

    // the brand goes white-hot
    tl.to(mark.glow, { value: 5.5, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(mark.hot, { value: 0.85, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(mark.hot, { value: 0.3, duration: 0.3, ease: 'power2.out' }, T_BLOWN);
    tl.to(mark.glow, { value: 2.6, duration: 0.3, ease: 'power2.out' }, T_BLOWN);

    // the beast lunges, then dissolves into embers
    tl.to(ganon.mesh.scale, { x: 1.12, y: 1.12, duration: 0.1, ease: 'power2.out' }, T_PUNCH);
    tl.to(ganon.mesh.position, { z: G_Z + 1.0, duration: 0.12, ease: 'power2.out' }, T_PUNCH);
    tl.to(ganon.eyes, { value: 6, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(ganon.diss, { value: 1.05, duration: 0.45, ease: 'power1.in' }, T_BLOWN);
    tl.to(ganon.eyes, { value: 0, duration: 0.3, ease: 'power1.in' }, T_BLOWN + 0.08);
    tl.to(ganon.glow, { value: 0, duration: 0.4, ease: 'power1.in' }, T_BLOWN);
    tl.set(ganon.mesh, { visible: false }, T_BLOWN + 0.5);

    // the crest flares
    tl.to(sigil.inten, { value: 4, duration: 0.03, ease: 'none' }, T_PUNCH);
    tl.to(sigil.inten, { value: 1.6, duration: 0.4, ease: 'power2.out' }, T_BLOWN);

    // time snaps back: blown back, the table jumps, the slab recoils to its rest pose
    c.move(T_BLOWN, BLOWN, 0.46, 'expo.out');
    tl.call(() => {
      stopPunchTrail?.(0.2);
      rig.dutch(0.04, 0.3);
      fx.fov(9);
      fx.post('chroma', 0, 0.45);
      fx.edgeGlow(GERUDO, 0.2, 0.6);
      fx.shake(0.45);
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - pedC.x, p.z - pedC.z);
        fx.jolt(s.group, { height: 0.3 + 0.5 * Math.max(0, 1 - d / 10), tilt: 0.35, duration: 0.6, delay: d * 0.035 });
      }
      if (tableSlabs.length) {
        fx.sfx('card_place', { volume: 0.4, rate: 0.85, delay: 0.18 });
        fx.sfx('card_place', { volume: 0.35, rate: 1.0, delay: 0.3 });
      }
    }, [], T_BLOWN);
    tl.to(slab.group.position, { x: R.x, y: R.y, z: R.z, duration: 0.42, ease: 'expo.out' }, T_BLOWN);
    tl.to(slab.group.rotation, { x: RR.x, y: RR.y, z: RR.z, duration: 0.44, ease: 'back.out(1.7)' }, T_BLOWN);
    tl.to(slab.body.rotation, { x: -0.12, duration: 0.05, ease: 'power2.out' }, T_BLOWN);
    tl.to(slab.body.rotation, { x: 0, duration: 0.4, ease: 'elastic.out(1, 0.45)' }, T_BLOWN + 0.05);
    rattle(ctx, tl, T_BLOWN + 0.02, 0.02, 0.3, 8);
    // residual crackle across the glass
    for (const t of [T_BLOWN + 0.12, T_BLOWN + 0.3]) {
      tl.call(() => {
        slabPoint(ctx, -0.45, rand(-0.6, 0.6), 0.1, tmp);
        slabPoint(ctx, 0.45, rand(-0.6, 0.6), 0.1, tmp2);
        fx.bolt(tmp, tmp2, { color: BOLT, segments: 8, jitter: 0.12, branches: 1, duration: 0.1, width: 0.01, intensity: 4 });
      }, [], t);
    }

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */

    /* S6 — TRIFORZA DEL POTERE: the king, framed by the relic */
    c.shot(T_S6, HERO_A, { to: SHOT.mythic(), hold: T_SETTLE + 0.2 - T_S6, ease: 'sine.inOut', roll: -0.05, rollTo: 0 });
    tl.call(() => {
      stopGloomEmbers?.();
      rig.breathing = 0.3;
      fx.ambience(0.3, 0.3);
      fx.post('exposure', 0.9, 0.3);
      fx.post('saturation', 1.02, 0.4);
      fx.post('vignette', 1.0, 0.4);
      fx.edgeGlow(GOLD, 0.08, 0.4);
      fx.haze(GOLD, 0.3, 1.2);
      fx.pedestalGlow(GOLD, 2.4, 0.3);
      fx.sfx('vfx_shadow', { volume: 0.35, rate: 1.1 });
    }, [], T_S6);
    // the gloom sinks back into the stone, the pool and crest burn out
    tl.to(gloom.suck, { value: 0, duration: 0.3, ease: 'power2.out' }, T_S6);
    tl.to(gloom.grow, { value: 0, duration: 0.34, ease: 'power2.in' }, T_S6);
    tl.to(gloom.heat, { value: 0.6, duration: 0.3, ease: 'power1.out' }, T_S6);
    tl.set(gloom.mesh, { visible: false }, T_S6 + 0.36);
    tl.to(pool.op, { value: 0, duration: 0.35, ease: 'power1.in' }, T_S6);
    tl.to(sigil.op, { value: 0, duration: 0.6, ease: 'power2.in' }, T_S6 + 0.1);

    c.heroFrame(T_HERO, { color: GOLD, ring: false });
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.5, rate: 0.9 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.7 });
      fx.shockwave([pedC.x, pedC.y + 0.02, pedC.z], { color: GOLD, radius: 3.0, duration: 0.8, facing: 'y', intensity: 1.4, thickness: 0.03 });
      fx.burst({
        count: 22,
        at: pedC,
        ring: { radius: [0.95, 1.3] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.4, 0.9] },
        life: [0.6, 1.0],
        size: [0.012, 0.024],
        color: [GOLD, GERUDO, EMBER],
        drag: 1.2,
        shape: 'ember',
        intensity: [1.4, 2.2],
      });
    }, [], T_HERO);
    // the Triforce halo: one flaring out past the frame, one left standing faintly behind the slab
    tl.set([haloBurst.mesh, haloStand.mesh], { visible: true }, T_HERO);
    tl.fromTo(haloBurst.mesh.scale, { x: 2.2, y: 2.2, z: 1 }, { x: 10, y: 10, z: 1, duration: 0.75, ease: 'expo.out', immediateRender: false }, T_HERO);
    tl.fromTo(haloBurst.op, { value: 0.55 }, { value: 0, duration: 0.7, ease: 'power2.in', immediateRender: false }, T_HERO);
    tl.fromTo(haloBurst.line, { value: 0.01 }, { value: 0.0025, duration: 0.75, ease: 'expo.out', immediateRender: false }, T_HERO);
    tl.set(haloStand.mesh.scale, { x: 2.9, y: 2.9, z: 1 }, T_HERO);
    tl.fromTo(haloStand.op, { value: 0 }, { value: 0.55, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_HERO + 0.05);
    tl.to(haloStand.op, { value: 0, duration: 0.8, ease: 'power1.in' }, T_HERO + 0.75);
    tl.set([haloBurst.mesh, haloStand.mesh], { visible: false }, T_HERO + 1.6);
    // the brand flares one last time, then cools from white to gold and sinks into the glass
    tl.to(mark.glow, { value: 6, duration: 0.05, ease: 'none' }, T_HERO);
    tl.to(mark.hot, { value: 0.7, duration: 0.05, ease: 'none' }, T_HERO);
    tl.to(mark.hot, { value: 0, duration: 0.5, ease: 'power2.out' }, T_HERO + 0.08);
    tl.to(mark.glow, { value: 2, duration: 0.5, ease: 'power2.out' }, T_HERO + 0.08);
    tl.to(mark.op, { value: 0, duration: 0.5, ease: 'power2.in' }, T_HERO + 0.7);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: T_END - (T_SETTLE + 0.2) }, '>');
  },
};

export default triforceOfPower;
