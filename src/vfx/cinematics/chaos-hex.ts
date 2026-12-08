import * as THREE from 'three/webgpu';
import { float, vec2, vec3, uv, uniform, color, abs, exp, fract, length, mix, smoothstep, step, attribute, mx_noise_float } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  ESAGONO DEL CAOS — Scarlet Witch (Wanda Maximoff, Marvel)            ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Wanda rewrites reality, so the cutscene starts inside a reality she wrote: a black-and-white 1950s sitcom.
 *  Her red is the first colour in the world (WandaVision), the broadcast tears, the frame widens to cinema,
 *  and the Scarlet Witch shows what she really is.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.05  «WESTVIEW» — LOCKED-OFF, frontal, eye level, a multi-cam sitcom set. The TV switches on
 *                (CRT power-on slit), the vault is flat-lit, black and white, grainy, framed 4:3 with rounded
 *                CRT corners, scanlines and a rolling hum bar; «Westview» fades in like a 50s title card.
 *                Then something RED: a single crimson wisp curls up round the empty pedestal — the only
 *                colour in the frame, and colour leaks out of it. The signal tears (horizontal tear bars,
 *                chroma split, jitter), colour FLOODS the picture and the 4:3 frame bursts open into
 *                cinemascope: the Hex is breaking. SFX: ui_click (the TV knob) · vfx_stealth · vfx_glitch.
 *  S2 1.05–1.85  «DARKHOLD» — TOP-DOWN CRANE turning over the pedestal. The vault's lights stutter crimson; a
 *                double hex sigil and the Darkhold's rune circle burn themselves into the disc (a white-hot
 *                pen brands 26 runes one by one), six more wisps coil up round the pedestal in helices.
 *                SFX: mythic_rumble (low) · vfx_shadow.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.85–2.86  «LA STREGA» — WIDE, LOW, frontal, pushing in. WANDA towers in the haze behind the pedestal
 *                (giant comic-ink apparition, black-crimson on rose, tuning in through broadcast tears).
 *                The weave (signature SFX mythic_portal): each wisp whips out and BECOMES a hexagon, twenty
 *                hexagons trace themselves, tumble and snap edge-to-edge into a hex-lattice shell round the
 *                still-dark slab; three giant sigils turn behind; the cards on the table twitch.
 *  S4 2.86–3.48  «MAGIA DEL CAOS» — LOW HERO ANGLE, dutch, pushing in. Sealed (harmonic latch). Fighting-game
 *                cut-in on her face, tiara to lips, on a hex-patterned band — her EYES IGNITE SCARLET
 *                (the WandaVision transformation). The shell inhales… SPEED RAMP 0.3× as it CLAMPS onto the
 *                slab: every hexagon flattens into a honeycomb seal over the glass.
 *  S5 3.48–4.08  «NIENTE PIÙ» — LOW, looking up past the sealed card into the dark: the room is black, only the
 *                glowing honeycomb seal leaks sparks… and high above it the giant Wanda, now a shadow, opens
 *                two blazing scarlet eyes. Caption: «Niente più mutanti.» (House of M). Reality leans.
 *
 *  III · HERO FRAME
 *  S6 4.08–6.00  HARD CUT to the low hero angle, blown back by the blast, as reality SNAPS back: the seal bursts into hexagon
 *                shrapnel, hex shockwaves, a refraction tear, the runes blow out, the giant flips to her own
 *                negative and is torn away, every card on the table jumps; a breath of SLOW MOTION on the
 *                shrapnel. Two pens trace WANDA'S CROWN above the card and the apex ignites: HERO FRAME +
 *                title (4.30). The camera rises to the mythic pose while the crown dissolves upwards; one
 *                hexagon changes its mind (blinks, creeps back, hesitates, pops). settle 5.72 → 5.94.
 *
 *  Source nods: WandaVision's black-and-white sitcom, 4:3 frame and widening aspect ratio, the first colour
 *  being her red, the Hex broadcast tearing · her eyes glowing scarlet · the Darkhold rune circle · chaos-magic
 *  hexes · the Scarlet Witch's tiara · «No more mutants.» (House of M #7) · reality changing its mind.
 */

type FU = THREE.UniformNode<'float', number>;

/* ── palette (crimson / pink only) ───────────────────────────────────────── */
const CRIMSON = '#C8102E';
const ROSE = '#FF2E5C';
const PINK = '#FF6FA3';
const HOT = '#FFD2DF';
const KEY_RED = '#E8264A';
const WISP_COLS = [CRIMSON, ROSE, CRIMSON, PINK, CRIMSON, ROSE, CRIMSON] as const;
const N_WISP = WISP_COLS.length;
/** Samples per wisp filament; its history is a pure function of time (frame-rate independent). */
const WISP_PTS = 40;
/** Seconds of history drawn behind each wisp head. */
const WISP_SEC = 0.3;
/** Filament quad half-width (the glowing core is ~1/3 of it, the rest is a soft halo). */
const WISP_HW = 0.1;
/** Seconds a wisp spends whipping from its helix into its hexagon's first vertex. */
const STEER = 0.3;
/** Seconds the filament takes to drain into the hexagon once it has struck it. */
const ABSORB = 0.24;

/* ── beats (timeline seconds) ────────────────────────────────────────────── */
/** S1 — the sitcom: the first wisp (the first colour), the broadcast tears, colour floods, the frame opens. */
const T_WISP0 = 0.3;
const T_LEAK = 0.42;
const T_BREAK = 0.86;
const T_FLOOD = 0.96;
const T_S2 = 1.05;
/** S2 — Darkhold: the sigil, the rune circle and the other six wisps. */
const T_SIGIL = 1.08;
const T_COIL = 1.07;
/** S3 — the witch and the weave. */
const T_S3 = 1.85;
const T_APP = 1.88;
const T_WEAVE = 1.95;
const STAGGER = 0.34;
const TRACE = 0.2;
const HOVER = 0.22;
const FLY = 0.32;
const T_BIG = 2.05;
const T_SLAB = 2.45;
/** S4 — sealed, the eyes, the clamp. */
const T_SEALED = 2.86;
const T_CUTIN = 2.9;
const T_BREATH = 3.2;
const T_IMPLODE = 3.34;
const T_CLAMP = 3.48;
/** S5 — the hush. */
const T_EYES = 3.62;
/** S6 — reality snaps back. */
const T_BURST = 4.08;
const BURST_LIFE = 0.55;
/** Stray hexagon: blinks, creeps back, hesitates, recoils, pops. */
const T_BLINK1 = 4.52;
const T_CREEP = 4.58;
const T_HESIT = 4.72;
const T_BLINK2 = 4.84;
const T_RECOIL = 4.87;
const T_POP = 4.96;
const POP_DUR = 0.1;
const T_HOME = 4.62;
const T_SETTLE = 5.72;
const END = 6.0;
/** Darkhold circle: etched from T_RUNE over RUNE_DRAW, blown out over RUNE_OUT after the burst. */
const T_RUNE = 1.1;
const RUNE_DRAW = 0.55;
const RUNE_OUT = 0.42;
/** The crown: traced from T_CROWN, apex ignites at T_CROWN_LIT (hero frame), dissolves T_CROWN_FADE → T_CROWN_END. */
const T_CROWN = 4.14;
const T_CROWN_LIT = 4.3;
const T_CROWN_FADE = 4.66;
const T_CROWN_END = 4.86;

/* ── lattice layout ──────────────────────────────────────────────────────── */
const N_SHELL = 20;
const I_FLOOR = 20;
const I_BIG = 22;
const N_HEX = 25;
/** Distance of the lattice faces from the slab centre. */
const SHELL_D = 1.12;
/** Visual shrink of each lattice hexagon (leaves a hairline gap between neighbours). */
const GAP = 0.9;
/** Honeycomb seal: circumradius of a cell on the card face. */
const SEAL_R = 0.175;
const SEAL_SIZE = SEAL_R * 0.92;
/** Ring quad half-width as a fraction of the circumradius (core + halo live inside it). */
const HALO = 0.2;

const BIG_SIZE = [1.6, 2.05, 2.5] as const;
const BIG_CLAMP = [0.66, 0.78, 0.9] as const;
const BIG_TX = [0.2, -0.24, 0.32] as const;
const BIG_TY = [0.45, -0.38, 0.12] as const;
const BIG_TH0 = [0.2, 0.9, 0.5] as const;
const BIG_W = [0.55, -0.8, 0.35] as const;
/** Post-burst hex shockwaves: final circumradius and life. */
const BIG_OUT = [1.35, 1.55, 1.75] as const;
const BIG_LIFE = 0.42;

/* ── Darkhold rune circle (flat, round the floor sigil; world units at scale 1) ── */
const N_RUNE = 26;
/** Centre radius of the glyph band (just outside the outer sigil's vertices at 1.5). */
const RUNE_R = 1.74;
/** Radial height / tangential width of one glyph. */
const RUNE_H = 0.22;
const RUNE_W = 0.16;
/** Stroke quad half-widths (core ≈ 0.35 of it, the rest is halo): glyph strokes, bounding rims. */
const RUNE_HW = 0.045;
const RIM_HW = 0.03;
const RUNE_RIMS = [1.58, 1.9] as const;
/** Glyph vocabulary in cell space (x across the band, y outwards, both −0.5..0.5): angular, futhark-like. */
const RUNE_STROKES: readonly (readonly [number, number, number, number])[] = [
  [0, -0.5, 0, 0.5],
  [-0.4, -0.5, 0.4, 0.5],
  [0.4, -0.5, -0.4, 0.5],
  [0, 0.15, 0.42, 0.5],
  [0, 0.15, -0.42, 0.5],
  [0, -0.15, 0.42, -0.5],
  [0, -0.15, -0.42, -0.5],
  [-0.4, 0.5, 0.4, 0.5],
  [-0.4, -0.5, 0.4, -0.5],
  [0, 0.5, 0.42, 0.2],
  [0.42, 0.2, 0, -0.1],
  [-0.35, 0, 0.35, 0],
];

/* ── the crown (Wanda's tiara), in crown units: base centre at the origin, apex at y 0.74 ── */
/** Right half of the outline, base centre → band → swept horn (tip at index 6) → valley → central spire → apex. */
const CROWN_HALF: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.22, 0.015],
  [0.4, 0.05],
  [0.51, 0.11],
  [0.61, 0.21],
  [0.67, 0.35],
  [0.655, 0.52],
  [0.575, 0.38],
  [0.47, 0.29],
  [0.33, 0.245],
  [0.2, 0.3],
  [0.11, 0.42],
  [0.05, 0.57],
  [0, 0.74],
];
const CROWN_HORN = 6;
/** World units per crown unit (horn tips ≈ the card's width), outline quad half-width, veil depth across the line profile. */
const CROWN_S = 0.7;
const CROWN_HW = 0.065;
const CROWN_FILL_D = 0.42;
/** Base centre of the crown in the slab's frame (the card's top edge is at y 0.8). */
const CROWN_Y = 0.86;
const CROWN_Z = 0.07;

/** Stuttering vault lights through the Darkhold and the weave: [time, ambience, key intensity]. */
const FLICKER: readonly (readonly [number, number, number])[] = [
  [1.05, 0.3, 0.95],
  [1.11, 0.05, 0.2],
  [1.16, 0.26, 1.0],
  [1.24, 0.03, 0.15],
  [1.3, 0.2, 0.85],
  [1.45, 0.1, 0.7],
  [1.72, 0.02, 0.15],
  [1.77, 0.12, 0.75],
  [2.16, 0.03, 0.2],
  [2.2, 0.1, 0.7],
  [2.58, 0.02, 0.18],
  [2.62, 0.09, 0.62],
];

/* ── the portrait (public/assets/portraits/scarlet-witch.webp, 640 × 768; fractions from top-left) ── */
/** Her eyes (green in the art: they will burn scarlet). */
const IMG_EYE_L: readonly [number, number] = [0.483, 0.441];
const IMG_EYE_R: readonly [number, number] = [0.561, 0.441];
/** Cut-in: tiara tips (y 0.29) to lips (y 0.5), centred between the eyes. */
const FACE_FOCUS: readonly [number, number] = [0.522, 0.395];
const FACE_ZOOM = 0.22;

/** The giant Wanda in the haze (apparition centre / height). */
const APP_AT: readonly [number, number, number] = [0.1, 3.55, -3.7];
const APP_H = 5.9;

/* ── camera ──────────────────────────────────────────────────────────────── */
/** S1: a locked-off multi-cam sitcom camera, frontal, eye level. */
const SITCOM: CameraPose = orbit({ target: [0, 0.98, -0.6], yaw: 0, pitch: 8, dist: 4.9, fov: 36 });
/** S5: low, looking up past the sealed card at the giant's eyes in the dark. */
const HUSH_A: CameraPose = { position: [0.45, 1.62, 4.3], target: [0.05, 2.1, -1.7], fov: 46 };
const HUSH_B: CameraPose = { position: [0.32, 1.66, 3.9], target: [0.05, 2.16, -1.7], fov: 45 };

const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
const FLOOR_Q = new THREE.Quaternion().setFromAxisAngle(AX_X, -Math.PI / 2);
/** The crown leans a touch towards the (lower) camera. */
const CROWN_TILT = new THREE.Quaternion().setFromAxisAngle(AX_X, 0.1);

/* ── tiny maths (allocation-free) ────────────────────────────────────────── */
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutBack = (t: number, s: number): number => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Shell "inhale" before the clamp. */
const breath = (T: number): number => (T <= T_BREATH ? 1 : 1 + 0.07 * easeOutCubic(clamp01((T - T_BREATH) / (T_IMPLODE - T_BREATH))));

/** Key-light level of the stuttering vault at time T (step lookup in FLICKER). */
const flickerKey = (T: number): number => {
  let k = FLICKER[0]![2];
  for (let i = 1; i < FLICKER.length; i++) {
    const f = FLICKER[i]!;
    if (f[0] > T) break;
    k = f[2];
  }
  return k;
};

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
/** Orientation of the lattice frame: a tilted, spinning globe that whips round before the clamp. */
function shellQuat(T: number, out: THREE.Quaternion): THREE.Quaternion {
  const spin = 0.85 * T + (T > T_BREATH ? 5 * (T - T_BREATH) ** 2 : 0);
  _qa.setFromAxisAngle(AX_X, 0.3 + 0.07 * Math.sin(1.9 * T));
  _qb.setFromAxisAngle(AX_Y, spin);
  return out.multiplyQuaternions(_qa, _qb);
}

/**
 * Hexagon outline as a flat ring of 6 mitred quads (circumradius 1 at the line centre).
 * uv.x = position along the perimeter (0..1), uv.y = across the line (0 inner, 1 outer).
 */
function hexRingGeometry(halfWidth: number): THREE.BufferGeometry {
  const k = halfWidth / Math.cos(Math.PI / 6);
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s < 6; s++) {
    const a0 = (s / 6) * Math.PI * 2;
    const a1 = ((s + 1) / 6) * Math.PI * 2;
    const c0x = Math.cos(a0);
    const c0y = Math.sin(a0);
    const c1x = Math.cos(a1);
    const c1y = Math.sin(a1);
    const b = s * 4;
    pos.push(c0x * (1 - k), c0y * (1 - k), 0, c0x * (1 + k), c0y * (1 + k), 0, c1x * (1 - k), c1y * (1 - k), 0, c1x * (1 + k), c1y * (1 + k), 0);
    uvs.push(s / 6, 0, s / 6, 1, (s + 1) / 6, 0, (s + 1) / 6, 1);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

/** Additive, unlit, double-sided, tracked. */
function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/**
 * Instanced chaos-hex material. Per-instance data lives in two InstancedBufferAttributes
 * attached to the geometry (so geometry.dispose() frees them):
 * hexA = (draw 0..1, intensity, seed, heat) · hexB = (core half-width in across-units, spark density, flicker, —)
 * Draw-on with a white-hot pen tip, crimson core + halo, pink-white comets racing the edges.
 */
function hexMaterial(fx: FxScope, clock: FU, runAmt: FU): THREE.MeshBasicNodeMaterial {
  const mat = additiveMat(fx);
  const A = attribute<'vec4'>('hexA', 'vec4');
  const B = attribute<'vec4'>('hexB', 'vec4');
  const along = uv().x;
  const d = abs(uv().y.sub(0.5)).mul(2.0);
  const cw = B.x;
  const core = smoothstep(cw, cw.mul(0.3), d);
  const halo = exp(d.div(cw.mul(2.6)).negate()).mul(float(1).sub(d)).mul(0.6);
  const a = fract(along.sub(A.z));
  const behind = A.x.sub(a);
  const drawn = smoothstep(-0.002, 0.006, behind);
  const tip = smoothstep(0.08, 0.0, behind).mul(drawn).mul(step(A.x, 0.995));
  const p1 = fract(along.mul(B.y).sub(clock.mul(1.8)).add(A.z.mul(7.0))).pow(14.0);
  const p2 = fract(along.mul(B.y.mul(0.5)).negate().sub(clock.mul(1.2)).add(A.z.mul(3.0))).pow(16.0);
  const sparks = p1.add(p2).mul(runAmt);
  const flick = mx_noise_float(vec3(along.mul(22.0), clock.mul(9.0), A.z.mul(17.0))).mul(B.z).add(1.0);
  const glow = color(ROSE).mul(core.mul(1.25)).add(color(CRIMSON).mul(halo));
  const hot = color(HOT)
    .mul(core.mul(0.9).add(halo.mul(0.35)))
    .mul(sparks.mul(1.8).add(tip.mul(2.2)).add(A.w));
  mat.colorNode = glow.mul(flick).add(hot).mul(A.y);
  mat.opacityNode = core.add(halo).min(1.0).mul(drawn);
  return mat;
}

/**
 * Wisp filament material: thin glowing core with a soft exponential halo across the width
 * (uv.y), a white-hot head (uv.x = 0) and a per-vertex colour / alpha.
 */
function wispMaterial(fx: FxScope): THREE.MeshBasicNodeMaterial {
  const mat = additiveMat(fx);
  const wc = attribute<'vec3'>('wcol', 'vec3');
  const wa = attribute<'float'>('walpha', 'float');
  const d = abs(uv().y.sub(0.5)).mul(2.0);
  const core = smoothstep(0.36, 0.06, d);
  const halo = exp(d.mul(-2.6)).mul(float(1).sub(d)).mul(0.55);
  const head = float(1).sub(uv().x).pow(7.0);
  mat.colorNode = wc.mul(2.5).add(color(HOT).mul(core.mul(float(0.25).add(head.mul(1.8)))));
  mat.opacityNode = core.add(halo).min(1.0).mul(wa);
  return mat;
}

/** Ribbon geometry for `n` filaments of `pts` samples: 2 vertices per sample, uv = (along, across). */
function wispGeometry(n: number, pts: number, cols: readonly string[]): THREE.BufferGeometry {
  const nv = n * pts * 2;
  const pos = new Float32Array(nv * 3);
  const uvs = new Float32Array(nv * 2);
  const col = new Float32Array(nv * 3);
  const alpha = new Float32Array(nv);
  const idx: number[] = [];
  const c = new THREE.Color();
  for (let k = 0; k < n; k++) {
    c.set(cols[k % cols.length]!);
    for (let i = 0; i < pts; i++) {
      const v = (k * pts + i) * 2;
      for (let s = 0; s < 2; s++) {
        uvs[(v + s) * 2] = i / (pts - 1);
        uvs[(v + s) * 2 + 1] = s;
        col[(v + s) * 3] = c.r;
        col[(v + s) * 3 + 1] = c.g;
        col[(v + s) * 3 + 2] = c.b;
      }
      if (i < pts - 1) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  const pa = new THREE.BufferAttribute(pos, 3);
  pa.setUsage(THREE.DynamicDrawUsage);
  const aa = new THREE.BufferAttribute(alpha, 1);
  aa.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pa);
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('wcol', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('walpha', aa);
  geo.setIndex(idx);
  return geo;
}

/** Straight stroke quad (ends extended by half its half-width so strokes join), uv = (u0..u1, across). */
function pushStroke(pos: number[], uvs: number[], idx: number[], x0: number, y0: number, x1: number, y1: number, hw: number, u0: number, u1: number): void {
  const l = Math.hypot(x1 - x0, y1 - y0) || 1;
  const dx = (x1 - x0) / l;
  const dy = (y1 - y0) / l;
  const ax = x0 - dx * hw * 0.5;
  const ay = y0 - dy * hw * 0.5;
  const bx = x1 + dx * hw * 0.5;
  const by = y1 + dy * hw * 0.5;
  const nx = -dy * hw;
  const ny = dx * hw;
  const b = pos.length / 3;
  pos.push(ax - nx, ay - ny, 0, ax + nx, ay + ny, 0, bx - nx, by - ny, 0, bx + nx, by + ny, 0);
  uvs.push(u0, 0, u0, 1, u1, 0, u1, 1);
  idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
}

/**
 * Darkhold rune circle, flat in XY: two bounding rims (uv.x = angle, so the pen traces them) and N_RUNE random
 * angular glyphs whose strokes all carry their glyph's angle as uv.x (each rune is branded whole as the pen passes).
 */
function runeCircleGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const SEG = 72;
  for (const r of RUNE_RIMS) {
    const b = pos.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const th = (s / SEG) * Math.PI * 2;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      pos.push(c * (r - RIM_HW), sn * (r - RIM_HW), 0, c * (r + RIM_HW), sn * (r + RIM_HW), 0);
      const u = (s / SEG) * 0.998;
      uvs.push(u, 0, u, 1);
      if (s < SEG) idx.push(b + s * 2, b + s * 2 + 1, b + s * 2 + 2, b + s * 2 + 1, b + s * 2 + 3, b + s * 2 + 2);
    }
  }
  const px = (x: number, y: number, thc: number): number => (RUNE_R + y * RUNE_H) * Math.cos(thc + (x * RUNE_W) / RUNE_R);
  const py = (x: number, y: number, thc: number): number => (RUNE_R + y * RUNE_H) * Math.sin(thc + (x * RUNE_W) / RUNE_R);
  for (let g = 0; g < N_RUNE; g++) {
    const f = (g + 0.5) / N_RUNE;
    const thc = f * Math.PI * 2;
    // a stem (or a crossed pair) plus two or three random strokes: a new alphabet every time chaos is cast
    const picks = Math.random() < 0.7 ? [0] : [1, 2];
    const want = picks.length + 2 + (Math.random() < 0.35 ? 1 : 0);
    while (picks.length < want) {
      const s = 3 + Math.floor(Math.random() * (RUNE_STROKES.length - 3));
      if (!picks.includes(s)) picks.push(s);
    }
    for (const s of picks) {
      const st = RUNE_STROKES[s]!;
      pushStroke(pos, uvs, idx, px(st[0], st[1], thc), py(st[0], st[1], thc), px(st[2], st[3], thc), py(st[2], st[3], thc), RUNE_HW, f * 0.998, f * 0.998);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Wanda's crown, flat in XY (crown units): two mitred outline strips mirrored about x = 0, uv.x running from the
 * base centre (0) to the apex (~1) on both, so two pen tips trace it and meet at the top; plus a veil fill whose
 * uv.y sits in the line's halo (dim, no core) and whose uv.x is its height (it fills bottom-up as it draws).
 */
function crownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const n = CROWN_HALF.length;
  const len = [0];
  for (let i = 1; i < n; i++) {
    const p = CROWN_HALF[i]!;
    const q = CROWN_HALF[i - 1]!;
    len.push(len[i - 1]! + Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  const total = len[n - 1]!;
  for (const side of [1, -1]) {
    const b = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const p = CROWN_HALF[i]!;
      const pp = CROWN_HALF[Math.max(0, i - 1)]!;
      const pn = CROWN_HALF[Math.min(n - 1, i + 1)]!;
      // incoming / outgoing segment normals, mitre along their bisector (clamped at the sharp horn tip)
      let ix = (p[0] - pp[0]) * side;
      let iy = p[1] - pp[1];
      let ox = (pn[0] - p[0]) * side;
      let oy = pn[1] - p[1];
      if (i === 0) {
        ix = ox;
        iy = oy;
      }
      if (i === n - 1) {
        ox = ix;
        oy = iy;
      }
      const il = Math.hypot(ix, iy) || 1;
      const ol = Math.hypot(ox, oy) || 1;
      const n0x = -iy / il;
      const n0y = ix / il;
      const n1x = -oy / ol;
      const n1y = ox / ol;
      const ml = Math.hypot(n0x + n1x, n0y + n1y) || 1;
      const mx = (n0x + n1x) / ml;
      const my = (n0y + n1y) / ml;
      const k = CROWN_HW / Math.max(0.35, mx * n1x + my * n1y);
      const x = p[0] * side;
      pos.push(x - mx * k, p[1] - my * k, 0, x + mx * k, p[1] + my * k, 0);
      const u = (len[i]! / total) * 0.998;
      uvs.push(u, 0, u, 1);
      if (i < n - 1) idx.push(b + i * 2, b + i * 2 + 1, b + i * 2 + 2, b + i * 2 + 1, b + i * 2 + 3, b + i * 2 + 2);
    }
  }
  const contour: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(CROWN_HALF[i]![0], CROWN_HALF[i]![1]));
  for (let i = n - 2; i > 0; i--) contour.push(new THREE.Vector2(-CROWN_HALF[i]![0], CROWN_HALF[i]![1]));
  const fb = pos.length / 3;
  const top = CROWN_HALF[n - 1]![1];
  for (const c of contour) {
    pos.push(c.x, c.y, -0.004);
    uvs.push((c.y / top) * 0.998, 0.5 - 0.5 * CROWN_FILL_D);
  }
  for (const t of THREE.ShapeUtils.triangulateShape(contour, [])) idx.push(fb + t[0]!, fb + t[1]!, fb + t[2]!);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

/** A one-instance mesh drawn with the shared chaos-hex material; its hexA / hexB live on its own geometry. */
function soloHex(
  fx: FxScope,
  geo: THREE.BufferGeometry,
  mat: THREE.MeshBasicNodeMaterial,
  b: readonly [number, number, number],
  seedV: number,
  order: number,
): { mesh: THREE.InstancedMesh; a: Float32Array; aAttr: THREE.InstancedBufferAttribute } {
  const a = new Float32Array([0, 0, seedV, 0]);
  const aAttr = new THREE.InstancedBufferAttribute(a, 4);
  aAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('hexA', aAttr);
  geo.setAttribute('hexB', new THREE.InstancedBufferAttribute(new Float32Array([b[0], b[1], b[2], 0]), 4));
  const mesh = new THREE.InstancedMesh(geo, mat, 1);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = order;
  fx.add(mesh);
  fx.track(mesh);
  return { mesh, a, aAttr };
}

/**
 * Scarlet eye glow (additive billboard quad in the apparition's plane): a hot oval core, a soft halo and a thin
 * horizontal glint streak. One material for both eyes, driven by `amt`.
 */
function eyeGlowMaterial(fx: FxScope, amt: FU): THREE.MeshBasicNodeMaterial {
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q.mul(vec2(1.0, 1.9)));
  const core = exp(r.mul(-5.5));
  const halo = exp(r.mul(-2.2)).mul(0.32);
  const streak = exp(abs(q.y).mul(-18.0)).mul(float(1).sub(abs(q.x)).max(0.0).pow(3.0)).mul(0.5);
  const shape = core.add(halo).add(streak);
  mat.colorNode = mix(color(ROSE), color(HOT), core).mul(shape).mul(amt).mul(2.6);
  mat.opacityNode = shape.min(1.0).mul(amt);
  return mat;
}

/** Honeycomb tile (flat-top hexagons, circumradius r) as an SVG data URL, for the cut-in band. */
function hexPatternUrl(stroke: string, r: number): { url: string; w: number; h: number } {
  const h = Math.sqrt(3) * r;
  const w = 3 * r;
  const p = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`;
  const d = `M${p(0, h / 2)} L${p(r / 2, 0)} L${p(1.5 * r, 0)} L${p(2 * r, h / 2)} L${p(1.5 * r, h)} L${p(r / 2, h)} Z M${p(2 * r, h / 2)} L${p(w, h / 2)}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h.toFixed(2)}"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.2"/></svg>`;
  return { url: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, w, h };
}

/**
 * S1's television: a 4:3 CRT frame with rounded corners over a black surround (the letterbox is open), scanlines,
 * a rolling hum bar and a power-on slit; at T_BREAK the signal tears, at T_FLOOD the 4:3 world bursts open into
 * the full frame. Built hidden, animated on the cutscene timeline, removed with the scope.
 */
function sitcomFrame(fx: FxScope, tl: gsap.core.Timeline): void {
  const root = overlayRoot(fx);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const sw = Math.min(vw, (vh * 4) / 3);
  const left = (vw - sw) / 2;
  const frame = el(
    'div',
    {
      position: 'absolute',
      top: '0',
      left: `${left}px`,
      width: `${sw}px`,
      height: `${vh}px`,
      borderRadius: `${vh * 0.045}px`,
      boxShadow: `0 0 0 ${Math.max(vw, vh)}px #060607, inset 0 0 ${vh * 0.16}px ${vh * 0.025}px rgba(0,0,0,0.82)`,
      overflow: 'hidden',
      visibility: 'hidden',
    },
    root,
  );
  const scan = el(
    'div',
    {
      position: 'absolute',
      inset: '0',
      backgroundImage: 'repeating-linear-gradient(180deg, rgba(0,0,0,0.3) 0px, rgba(0,0,0,0.3) 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 3px)',
    },
    frame,
  );
  const hum = el(
    'div',
    {
      position: 'absolute',
      left: '0',
      right: '0',
      top: '0',
      height: `${vh * 0.22}px`,
      background: 'linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.07) 50%, rgba(255,255,255,0) 100%)',
    },
    frame,
  );
  const top = el('div', { position: 'absolute', left: '0', right: '0', top: '0', height: '50%', background: '#060607', transformOrigin: '50% 0%' }, frame);
  const bot = el('div', { position: 'absolute', left: '0', right: '0', bottom: '0', height: '50%', background: '#060607', transformOrigin: '50% 100%' }, frame);
  const line = el(
    'div',
    {
      position: 'absolute',
      left: '6%',
      right: '6%',
      top: `${vh / 2 - 1}px`,
      height: '2px',
      background: '#F4F1EA',
      boxShadow: '0 0 16px 4px rgba(244,241,234,0.85)',
      opacity: '0',
    },
    frame,
  );
  const tears = [0, 1, 2].map(() =>
    el('div', { position: 'absolute', left: '0', right: '0', top: '0', height: '4px', background: 'rgba(240,236,228,0.9)', mixBlendMode: 'difference', opacity: '0' }, frame),
  );

  tl.set(frame, { visibility: 'visible' }, 0);
  // the TV switches on: a white slit opens into the picture
  tl.fromTo(line, { opacity: 1, scaleX: 0.12 }, { scaleX: 1, duration: 0.07, ease: 'power2.out', immediateRender: false }, 0);
  tl.to(line, { opacity: 0, duration: 0.12, ease: 'power1.in' }, 0.1);
  tl.fromTo([top, bot], { scaleY: 1 }, { scaleY: 0, duration: 0.15, ease: 'power3.in', immediateRender: false }, 0.03);
  tl.fromTo(hum, { y: -vh * 0.22 }, { y: vh, duration: 1.15, ease: 'none', immediateRender: false }, 0);
  // the signal tears
  const rows = [0.24, 0.63, 0.4, 0.82, 0.5, 0.16, 0.7, 0.33];
  for (let i = 0; i < rows.length; i++) {
    const tr = tears[i % 3]!;
    const t = T_BREAK + i * 0.014;
    tl.set(tr, { y: rows[i]! * vh, height: 2 + (i % 3) * 6, opacity: i % 2 ? 0.55 : 0.95 }, t);
    tl.set(tr, { opacity: 0 }, t + 0.012);
  }
  tl.to(frame, { x: 8, duration: 0.018, repeat: 5, yoyo: true, ease: 'none' }, T_BREAK);
  tl.fromTo(scan, { backgroundPositionY: '0px' }, { backgroundPositionY: `${Math.round(vh * 0.5)}px`, duration: T_FLOOD - T_BREAK, ease: 'power2.in', immediateRender: false }, T_BREAK);
  // …and the 4:3 world bursts open into cinema
  tl.to(frame, { left: -vh * 0.2, width: vw + vh * 0.4, borderRadius: 0, duration: 0.08, ease: 'power3.in' }, T_FLOOD);
  tl.to([scan, hum], { opacity: 0, duration: 0.08 }, T_FLOOD);
  tl.set(frame, { visibility: 'hidden' }, T_S2);
}

const chaosHex: CinematicDef = {
  id: 'chaos-hex',
  title: 'ESAGONO DEL CAOS',
  subtitle: 'Scarlet Witch — la realtà cambia idea',
  owner: 'scarlet-witch',
  titleAt: T_CROWN_LIT,
  fn: (ctx, tl) => {
    const { fx, rest, slab, character } = ctx;
    const c = cutscene(ctx, tl);
    const C = rest.position.clone();
    const restQ = new THREE.Quaternion().setFromEuler(rest.rotation);
    const restQInv = restQ.clone().invert();
    const post = ctx.vfx.rm.post;

    /* ── lattice slots: hexagonal faces of a truncated icosahedron ─────────── */
    const slotDir: THREE.Vector3[] = [];
    const slotQ: THREE.Quaternion[] = [];
    const slotAz: number[] = [];
    const slotEl: number[] = [];
    let slotSize = 0.44;
    {
      const ico = new THREE.IcosahedronGeometry(1, 0);
      const ip = ico.getAttribute('position');
      const va = new THREE.Vector3();
      const vb = new THREE.Vector3();
      const vc = new THREE.Vector3();
      const m = new THREE.Matrix4();
      for (let f = 0; f < N_SHELL; f++) {
        va.fromBufferAttribute(ip, f * 3);
        vb.fromBufferAttribute(ip, f * 3 + 1);
        vc.fromBufferAttribute(ip, f * 3 + 2);
        const cc = va.clone().add(vb).add(vc).divideScalar(3);
        const v0 = va.clone().lerp(vb, 1 / 3);
        const x = v0.clone().sub(cc).normalize();
        const z = cc.clone().normalize();
        const y = new THREE.Vector3().crossVectors(z, x);
        slotQ.push(new THREE.Quaternion().setFromRotationMatrix(m.makeBasis(x, y, z)));
        slotDir.push(z);
        slotAz.push(Math.atan2(z.x, z.z));
        slotEl.push(Math.asin(THREE.MathUtils.clamp(z.y, -1, 1)));
        if (f === 0) slotSize = (v0.distanceTo(cc) / cc.length()) * SHELL_D * GAP;
      }
      ico.dispose();
    }

    /* ── per-hexagon choreography data ───────────────────────────────────── */
    const qMid = shellQuat(T_WEAVE + 0.6, new THREE.Quaternion());
    const worldY = slotDir.map((d) => d.clone().applyQuaternion(qMid).y);
    const order = worldY.map((y, i) => ({ y, i })).sort((p, q) => p.y - q.y);
    const tA = new Array<number>(N_SHELL).fill(0);
    order.forEach((o, rank) => (tA[o.i] = T_WEAVE + (STAGGER * rank) / (N_SHELL - 1) + rand(0, 0.025)));
    const r0 = slotDir.map(() => rand(2.0, 2.55));
    const dAz = slotDir.map(() => rand(0.9, 1.5));
    const el0 = slotEl.map((e) => e * 0.55 + rand(-0.22, 0.22));
    const s0 = slotDir.map(() => rand(0.55, 1.6));
    const tumbleAxis = slotDir.map(() => new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize());
    const tumbleA = slotDir.map(() => rand(2.4, 4.6) * (Math.random() < 0.5 ? -1 : 1));
    const seed = Array.from({ length: N_HEX }, () => Math.random());

    // honeycomb seal: project the clamp-time lattice onto the card and deal rows of 4, bottom-up
    const qClamp = shellQuat(T_IMPLODE, new THREE.Quaternion());
    const proj = slotDir.map((d, i) => {
      const l = d.clone().applyQuaternion(qClamp).applyQuaternion(restQInv);
      return { i, x: l.x, y: l.y };
    });
    proj.sort((p, q) => p.y - q.y);
    const sealLocal: THREE.Vector3[] = new Array<THREE.Vector3>(N_SHELL);
    const sq3 = Math.sqrt(3) * SEAL_R;
    let stray = 0;
    for (let row = 0; row < 5; row++) {
      const group = proj.slice(row * 4, row * 4 + 4).sort((p, q) => p.x - q.x);
      group.forEach((g, col) => {
        const x = (col - 1.5) * 1.5 * SEAL_R;
        const y = (row - 2) * sq3 + (col % 2 === 1 ? sq3 / 2 : 0) - sq3 / 4;
        sealLocal[g.i] = new THREE.Vector3(x, y, 0.085);
        if (row === 4 && col === 3) stray = g.i;
      });
    }
    const sealPos = sealLocal.map((l) => l.clone().applyQuaternion(restQ).add(C));
    const burstDir = sealLocal.map((l) =>
      new THREE.Vector3(l.x * 1.6 + rand(-0.25, 0.25), l.y * 1.2 + rand(-0.25, 0.25), rand(0.15, 1.0)).normalize().applyQuaternion(restQ),
    );
    const burstDist = slotDir.map(() => rand(2.6, 4.0));
    const burstAxis = slotDir.map(() => new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize());
    const burstSpin = slotDir.map(() => rand(5, 10) * (Math.random() < 0.5 ? -1 : 1));
    // the stray: parks beside the card's top-right corner, creeps back to the frame's edge (never over the portrait), recoils
    const strayHome = new THREE.Vector3(0.9, 0.5, 0.3).applyQuaternion(restQ).add(C);
    const strayNear = new THREE.Vector3(0.66, 0.42, 0.17).applyQuaternion(restQ).add(C);
    const strayFar = new THREE.Vector3(1.05, 0.6, 0.36).applyQuaternion(restQ).add(C);

    /* ── the instanced hexagons ──────────────────────────────────────────── */
    const aArr = new Float32Array(N_HEX * 4);
    const bArr = new Float32Array(N_HEX * 4);
    for (let i = 0; i < N_HEX; i++) {
      aArr[i * 4 + 2] = seed[i]!;
      bArr[i * 4] = 0.1;
      bArr[i * 4 + 1] = i < N_SHELL ? 3 : i < I_BIG ? 5 : 6;
      bArr[i * 4 + 2] = i < N_SHELL ? 0.3 : 0.4;
    }
    const aAttr = new THREE.InstancedBufferAttribute(aArr, 4);
    const bAttr = new THREE.InstancedBufferAttribute(bArr, 4);
    aAttr.setUsage(THREE.DynamicDrawUsage);
    bAttr.setUsage(THREE.DynamicDrawUsage);
    const hexGeo = hexRingGeometry(HALO);
    // per-instance data on the geometry itself: freed by geometry.dispose() on fx.remove / scope dispose
    hexGeo.setAttribute('hexA', aAttr);
    hexGeo.setAttribute('hexB', bAttr);
    const clock = uniform(0);
    const runAmt = uniform(0.3);
    // one material graph for everything drawn in chaos magic: lattice, rune circle and crown
    const hexMat = hexMaterial(fx, clock, runAmt);
    const mesh = new THREE.InstancedMesh(hexGeo, hexMat, N_HEX);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N_HEX; i++) mesh.setMatrixAt(i, ZERO_M);
    mesh.frustumCulled = false;
    mesh.renderOrder = 24;
    fx.add(mesh);
    fx.track(mesh);
    // Darkhold circle (pen starts at the back of the ring) and the crown (pens start at its base centre)
    const runes = soloHex(fx, runeCircleGeometry(), hexMat, [0.35, 3, 0.45], 0.25, 22);
    const crown = soloHex(fx, crownGeometry(), hexMat, [0.3, 2, 0.35], 0, 25);

    /* ── evaluation (pure function of timeline time, allocation-free) ────── */
    const out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), size: 0, draw: 0, inten: 0, heat: 0, width: 0.016 };
    const _v = new THREE.Vector3();
    const _qs = new THREE.Quaternion();
    const _q2 = new THREE.Quaternion();
    const _qt = new THREE.Quaternion();
    const _e = new THREE.Euler();

    /** Hexagons fed by a wisp flare white-hot when it strikes them. */
    const fed = new Array<boolean>(N_SHELL).fill(false);

    const evalStray = (i: number, T: number): void => {
      if (T >= T_POP + POP_DUR) {
        out.size = 0;
        return;
      }
      // fly out and park → creep back towards the glass → hesitate → recoil
      const creep = easeInOutSine(clamp01((T - T_CREEP) / (T_HESIT - T_CREEP)));
      const recoil = easeOutCubic(clamp01((T - T_RECOIL) / (T_POP - T_RECOIL)));
      _v.copy(strayHome).lerp(strayNear, creep).lerp(strayFar, recoil);
      const q = clamp01((T - T_BURST) / 0.3);
      out.pos.copy(sealPos[i]!).lerp(_v, easeOutBack(q, 1.6));
      const hes = T > T_HESIT && T < T_RECOIL ? 1 : 0;
      out.pos.x += 0.012 * Math.sin(T * 75) * hes;
      // it "looks" at the card while creeping, then spins away in a huff
      _e.set(0.3 * Math.sin(T * 2.3), 0.45 * Math.sin(T * 1.7 + 1) + 0.55 * creep * (1 - recoil), 0.8 * T + 2.4 * recoil);
      out.quat.copy(restQ).multiply(_qt.setFromEuler(_e));
      const pop = clamp01((T - T_POP) / POP_DUR);
      out.size = SEAL_SIZE * 1.15 * (1 + 0.06 * Math.sin(T * 9)) * (1 - 0.1 * hes) * (1 + 1.1 * easeOutCubic(pop));
      out.draw = 1 - pop;
      const blink = Math.max(0, 1 - Math.abs(T - T_BLINK1) / 0.05) + Math.max(0, 1 - Math.abs(T - T_BLINK2) / 0.05);
      out.inten = 2.1 + 1.9 * blink + 2 * pop;
      out.heat = Math.max(blink, pop, 0.25);
      out.width = 0.016;
    };

    const evalShell = (i: number, T: number): void => {
      const ta = tA[i]!;
      const tf = ta + HOVER;
      const tLock = tf + FLY;
      out.width = 0.016;
      if (T < ta) {
        out.size = 0;
        return;
      }
      if (T < T_IMPLODE) {
        // tracing → tumbling → spiralling into its lattice slot
        const q = clamp01((T - tf) / FLY);
        const eA = easeOutCubic(q);
        const b = breath(T);
        const rad = lerp(r0[i]!, SHELL_D, easeOutBack(q, 1.25)) * b;
        const az = slotAz[i]! + (dAz[i]! + 0.7 * (T - ta)) * (1 - eA);
        const elv = lerp(el0[i]!, slotEl[i]!, eA);
        const ce = Math.cos(elv);
        _v.set(ce * Math.sin(az) * rad, Math.sin(elv) * rad, ce * Math.cos(az) * rad * lerp(0.72, 1, eA));
        shellQuat(T, _qs);
        out.pos.copy(_v).applyQuaternion(_qs).add(C);
        const life = clamp01((T - ta) / (tLock - ta));
        _qt.setFromAxisAngle(tumbleAxis[i]!, tumbleA[i]! * (1 - easeInOutSine(life)));
        out.quat.copy(_qs).multiply(slotQ[i]!).multiply(_qt);
        const lockAge = T - tLock;
        const bump = lockAge >= 0 ? Math.max(0, 1 - lockAge / 0.14) : 0;
        out.size = lerp(s0[i]! * slotSize, slotSize, eA) * b * (1 + 0.2 * bump);
        out.draw = clamp01((T - ta) / TRACE);
        const wave = Math.max(0, 1 - Math.abs(T - (T_SEALED + 0.05 * (worldY[i]! + 1))) / 0.07);
        const ign = fed[i] ? Math.max(0, 1 - (T - ta) / 0.16) : 0;
        out.heat = Math.max(bump, wave * 0.9, ign * 0.9);
        out.inten = 1.6 + 0.5 * clamp01((T - T_BREATH) / (T_IMPLODE - T_BREATH)) + 0.9 * ign;
        return;
      }
      if (T < T_BURST) {
        // clamp: the lattice flattens into a honeycomb seal over the card
        const p = clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        const e = p * p * p;
        const b = breath(T);
        shellQuat(T, _qs);
        _v.copy(slotDir[i]!).multiplyScalar(SHELL_D * b).applyQuaternion(_qs).add(C);
        out.pos.copy(_v).lerp(sealPos[i]!, e);
        _q2.copy(_qs).multiply(slotQ[i]!);
        out.quat.copy(_q2).slerp(restQ, e);
        const hit = T >= T_CLAMP ? Math.max(0, 1 - (T - T_CLAMP) / 0.07) : 0;
        out.size = lerp(slotSize * b, SEAL_SIZE, e) * (1 + 0.16 * hit);
        out.draw = 1;
        const shimmer = 0.5 + 0.5 * Math.sin(T * 97 + seed[i]! * 40);
        // the seal strains harder the longer the hush lasts
        const strain = clamp01((T - T_CLAMP) / (T_BURST - T_CLAMP));
        out.inten = T < T_CLAMP ? lerp(2.1, 2.8, p) : 1.25 + 0.45 * shimmer + 0.9 * strain * strain;
        out.heat = T < T_CLAMP ? 0.6 * p : 0.12 + 0.5 * hit + 0.12 * shimmer + 0.4 * strain * strain;
        out.width = lerp(0.016, 0.012, e);
        return;
      }
      if (i === stray) {
        evalStray(i, T);
        return;
      }
      // burst: hexagon shrapnel
      const q = (T - T_BURST) / BURST_LIFE;
      if (q >= 1) {
        out.size = 0;
        return;
      }
      out.pos.copy(sealPos[i]!).addScaledVector(burstDir[i]!, burstDist[i]! * easeOutExpo(q));
      _qt.setFromAxisAngle(burstAxis[i]!, burstSpin[i]! * easeOutCubic(q));
      out.quat.copy(restQ).multiply(_qt);
      out.size = SEAL_SIZE * (1 + 1.3 * easeOutCubic(q));
      out.draw = 1;
      out.inten = 2.0 * (1 - q) ** 2;
      out.heat = 0.5 * (1 - q) ** 5;
    };

    const evalFloor = (k: number, T: number): void => {
      const ta = T_SIGIL + 0.1 * k;
      out.width = 0.016;
      if (T < ta) {
        out.size = 0;
        return;
      }
      const base = k === 0 ? 1.5 : 1.2;
      const dir = k === 0 ? 1 : -1;
      const ang = (k === 0 ? 0 : Math.PI / 6) + dir * (0.45 * T + (T > T_BREATH ? 3 * (T - T_BREATH) ** 2 : 0));
      out.quat.copy(FLOOR_Q).multiply(_qt.setFromAxisAngle(AX_Z, ang));
      out.pos.set(C.x, ctx.pedestalTop.y + 0.035 + 0.012 * k, C.z);
      if (T < T_BURST) {
        const p = clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        out.size = base * breath(T) * lerp(1, 0.72, p * p * p);
        out.draw = clamp01((T - ta) / 0.42);
        out.inten = (k === 0 ? 1.1 : 0.8) * (1 + 0.8 * p) * (T >= T_CLAMP ? 0.35 : 1);
        out.heat = 0.15 * p;
        return;
      }
      const q = (T - T_BURST) / 0.45;
      if (q >= 1) {
        out.size = 0;
        return;
      }
      out.size = base * 0.72 * (1 + 1.15 * easeOutExpo(q));
      out.draw = 1;
      out.inten = 2.6 * (1 - q) ** 2;
      out.heat = (1 - q) ** 2.5;
      out.width = 0.022;
    };

    const evalBig = (k: number, T: number): void => {
      const ta = T_BIG + 0.13 * k;
      out.width = 0.018;
      if (T < ta) {
        out.size = 0;
        return;
      }
      const w = BIG_W[k]!;
      const ang = BIG_TH0[k]! + w * T + (T > T_BREATH ? w * 6 * (T - T_BREATH) ** 2 : 0);
      _e.set(BIG_TX[k]!, BIG_TY[k]!, 0);
      _q2.setFromEuler(_e);
      const zBack = C.z - 0.4 - 0.15 * k;
      if (T < T_BURST) {
        const p = clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        const e = p * p * p;
        _q2.slerp(restQ, e);
        out.quat.copy(_q2).multiply(_qt.setFromAxisAngle(AX_Z, ang));
        out.pos.set(C.x, C.y + 0.02, lerp(zBack, C.z - 0.03, e));
        out.size = lerp(BIG_SIZE[k]! * breath(T), BIG_CLAMP[k]!, e);
        out.draw = clamp01((T - ta) / 0.38);
        out.inten = T < T_CLAMP ? lerp(0.6, 2.0, e) : 0.9 + 0.35 * Math.sin(T * 83 + k);
        out.heat = 0.5 * e;
        return;
      }
      // hex-shaped shockwave
      const q = (T - T_BURST - 0.05 * k) / BIG_LIFE;
      if (q >= 1) {
        out.size = 0;
        return;
      }
      const qq = Math.max(0, q);
      const e = easeOutExpo(qq);
      out.quat.copy(restQ).multiply(_qt.setFromAxisAngle(AX_Z, ang));
      out.pos.set(C.x, C.y + 0.02, C.z - 0.03);
      out.size = lerp(BIG_CLAMP[k]!, BIG_OUT[k]!, e);
      out.draw = 1;
      out.inten = 2.8 * (1 - qq) ** 3;
      out.heat = (1 - qq) ** 4;
      out.width = 0.026;
    };

    const evalHex = (i: number, T: number): void => {
      if (i < N_SHELL) evalShell(i, T);
      else if (i < I_BIG) evalFloor(i - I_FLOOR, T);
      else evalBig(i - I_BIG, T);
    };

    /* ── Darkhold circle + crown (pure functions of timeline time, allocation-free) ── */
    const _qr = new THREE.Quaternion();
    const runeY = ctx.pedestalTop.y + 0.03;
    const updateRunes = (T: number): void => {
      const q = (T - T_BURST) / RUNE_OUT;
      if (T < T_RUNE || q >= 1) {
        runes.mesh.visible = false;
        return;
      }
      const spin = -(0.22 * T + (T > T_BREATH ? 2.2 * (T - T_BREATH) ** 2 : 0));
      runes.mesh.quaternion.copy(FLOOR_Q).multiply(_qr.setFromAxisAngle(AX_Z, spin));
      runes.mesh.position.set(C.x, runeY, C.z);
      const a = runes.a;
      if (T < T_BURST) {
        const p = clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        runes.mesh.scale.setScalar(breath(T) * lerp(1, 0.76, p * p * p));
        // the Darkhold drinks the dark: the runes flare whenever the failing lights die, smoulder in the hush
        a[1] = (0.5 + 0.75 * (1 - flickerKey(T))) * (1 + 0.9 * p) * (T >= T_CLAMP ? 0.3 : 1);
        a[3] = 0.1 * p;
      } else {
        runes.mesh.scale.setScalar(0.76 * (1 + 0.55 * easeOutExpo(q)));
        a[1] = 2.4 * (1 - q) ** 2;
        a[3] = (1 - q) ** 3;
      }
      a[0] = easeInOutSine(clamp01((T - T_RUNE) / RUNE_DRAW));
      runes.aAttr.needsUpdate = true;
      runes.mesh.visible = true;
    };

    /** Places the crown mesh for time T (it rises a little as it forms and as it dissolves). */
    const crownXform = (T: number): void => {
      const f = clamp01((T - T_CROWN_FADE) / (T_CROWN_END - T_CROWN_FADE));
      const rise = 0.035 * clamp01((T - T_CROWN) / 0.25) + 0.1 * f * f;
      crown.mesh.position.set(0, CROWN_Y + rise, CROWN_Z).applyQuaternion(restQ).add(C);
      crown.mesh.quaternion.copy(restQ).multiply(CROWN_TILT);
      crown.mesh.scale.setScalar(CROWN_S * (0.92 + 0.08 * easeOutBack(clamp01((T - T_CROWN) / 0.2), 2)) * (1 + 0.07 * f));
    };
    /** World position of outline point i (side ±1) under the crown's current transform. */
    const crownWorld = (i: number, side: number): THREE.Vector3 => {
      const p = CROWN_HALF[i]!;
      return new THREE.Vector3(p[0] * side, p[1], 0).multiply(crown.mesh.scale).applyQuaternion(crown.mesh.quaternion).add(crown.mesh.position);
    };
    const updateCrown = (T: number): void => {
      if (T < T_CROWN || T >= T_CROWN_END) {
        crown.mesh.visible = false;
        return;
      }
      crownXform(T);
      const f = clamp01((T - T_CROWN_FADE) / (T_CROWN_END - T_CROWN_FADE));
      const lit = T >= T_CROWN_LIT ? Math.max(0, 1 - (T - T_CROWN_LIT) / 0.12) : 0;
      const a = crown.a;
      a[0] = easeInOutSine(clamp01((T - T_CROWN) / (T_CROWN_LIT - T_CROWN)));
      a[1] = (2.4 + 1.8 * lit + 0.25 * Math.sin(T * 61)) * (1 - f) ** 2;
      a[3] = Math.max(lit, 0.15);
      crown.aAttr.needsUpdate = true;
      crown.mesh.visible = true;
    };

    /* ── wisps: each one coils up the pedestal, then whips out and becomes a hexagon ── */
    /** Point on hexagon i's perimeter under its pen tip at time s (the first vertex at s = tA). */
    const penPoint = (i: number, s: number, o: THREE.Vector3): THREE.Vector3 => {
      evalShell(i, s);
      const e6 = ((seed[i]! + out.draw) % 1) * 6;
      const side = Math.floor(e6);
      const f = e6 - side;
      const a0 = (side * Math.PI) / 3;
      const a1 = ((side + 1) * Math.PI) / 3;
      return o
        .set(Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * f, Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * f, 0)
        .multiplyScalar(out.size)
        .applyQuaternion(out.quat)
        .add(out.pos);
    };

    // pick seven well-framed hexagons (above the table, inside the frame) to be fed by the wisps
    const ignAt = Array.from({ length: N_SHELL }, (_, i) => penPoint(i, tA[i]!, new THREE.Vector3()));
    const penalty = (p: THREE.Vector3): number => Math.max(0, 0.55 - p.y) + Math.max(0, p.y - 2.4) + Math.max(0, Math.abs(p.x - C.x) - 2.3) + Math.max(0, p.z - 1.3);
    const picks = ignAt
      .map((p, i) => ({ i, pen: penalty(p) + Math.random() * 0.05 }))
      .sort((a, b) => a.pen - b.pen)
      .slice(0, N_WISP)
      .sort((a, b) => tA[a.i]! - tA[b.i]!);
    const wHex = picks.map((p) => p.i);
    for (const i of wHex) fed[i] = true;
    const wTe = wHex.map((i) => tA[i]!);
    const wTarget = wHex.map((i) => ignAt[i]!);
    // wisp 0 is the first colour of the sitcom (S1): it rises slowly and alone; the other six join in the Darkhold (S2)
    const wTb = wHex.map((_, k) => (k === 0 ? T_WISP0 : T_COIL + 0.035 * (k - 1)));
    const wDir = wHex.map((_, k) => (k % 3 === 1 ? -1 : 1));
    const wOm = wHex.map((_, k) => (k === 0 ? 4.6 : rand(3.0, 4.2)));
    const wR = wHex.map((_, k) => (k === 0 ? 1.22 : rand(1.05, 1.3)));
    const wRise = wHex.map((_, k) => (k === 0 ? 0.4 : rand(0.4, 0.6) + (4.2 - wOm[k]!) * 0.3));
    const wShrink = wHex.map((_, k) => (k === 0 ? 0.1 : 0.15));
    const wFade = wHex.map((_, k) => (k === 0 ? 0.3 : 0.12));
    const wWide = wHex.map((_, k) => (k === 0 ? 1.2 : 1));
    // the thread winds tighter while it is alone in the sitcom (extra turn rate, capped at the cut to the Darkhold)
    const wXtra = wHex.map((_, k) => (k === 0 ? 4.5 : 0));
    const X_CAP = T_S2 - T_WISP0;
    const wFy = wHex.map(() => rand(5.2, 7.6));
    const wPhy = wHex.map(() => rand(0, Math.PI * 2));
    // start angle solved so the helix comes round to its hexagon's side right as it whips out
    const wTh0 = wHex.map((_, k) => {
      const tgt = wTarget[k]!;
      const az = Math.atan2(tgt.x - C.x, tgt.z - C.z);
      const uE = Math.max(0, wTe[k]! - wTb[k]! - STEER * 0.6);
      return az - wDir[k]! * 0.7 - wDir[k]! * (wOm[k]! * uE + 0.35 * Math.sin(3.1 * uE + k) + wXtra[k]! * Math.min(uE, X_CAP));
    });

    /** Wisp k's head at time s: a rising helix round the pedestal, steered into its hexagon, then riding the pen tip. */
    const wispPath = (k: number, s: number, o: THREE.Vector3): THREE.Vector3 => {
      const te = wTe[k]!;
      if (s >= te) return penPoint(wHex[k]!, s, o);
      const u = Math.max(0, s - wTb[k]!);
      const th = wTh0[k]! + wDir[k]! * (wOm[k]! * u + 0.35 * Math.sin(3.1 * u + k) + wXtra[k]! * Math.min(u, X_CAP));
      let r = wR[k]! + 0.2 * Math.sin(5.3 * u + 1.7 * k) - wShrink[k]! * u;
      let y = Math.max(0.36, 0.4 + wRise[k]! * u + 0.34 * Math.sin(wFy[k]! * u + wPhy[k]!) * Math.min(1, u * 3.5));
      if (k === 0) {
        // the first colour: a thin red thread spirals straight up out of the pedestal's heart, then joins the coil
        const m = easeInOutSine(clamp01((s - (T_S2 - 0.15)) / 0.6));
        const yt = 0.42 + 1.05 * easeOutCubic(clamp01(u / 0.75)) + 0.06 * Math.sin(9 * u);
        r = lerp(0.24 + 0.16 * clamp01(u / 0.6) + 0.05 * Math.sin(7 * u), r, m);
        y = lerp(yt, y, m);
      }
      o.set(C.x + r * Math.sin(th), y, C.z + r * Math.cos(th));
      const b = clamp01((s - (te - STEER)) / STEER);
      if (b > 0) o.lerp(wTarget[k]!, b * b);
      return o;
    };

    const wGeo = wispGeometry(N_WISP, WISP_PTS, WISP_COLS);
    const wPos = (wGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const wAlpha = (wGeo.getAttribute('walpha') as THREE.BufferAttribute).array as Float32Array;
    const wispMesh = new THREE.Mesh(wGeo, wispMaterial(fx));
    wispMesh.frustumCulled = false;
    wispMesh.renderOrder = 23;
    fx.add(wispMesh);
    const wHead = wHex.map(() => new THREE.Vector3());
    const WISP_END = Math.max(...wTe) + ABSORB + 0.02;
    let wispsLive = true;
    const wPts = Array.from({ length: WISP_PTS }, () => new THREE.Vector3());
    const wAge = new Float32Array(WISP_PTS);
    const _tan = new THREE.Vector3();
    const _toCam = new THREE.Vector3();
    const _side = new THREE.Vector3();
    const _lastSide = new THREE.Vector3();
    const updateWisps = (T: number): void => {
      const cam = fx.camera.position;
      for (let k = 0; k < N_WISP; k++) {
        // the sitcom's red thread drags a long tail; every wisp keeps WISP_SEC once the Darkhold opens
        const sec = k === 0 ? lerp(0.8, WISP_SEC, clamp01((T - (T_S2 - 0.1)) / 0.5)) : WISP_SEC;
        const dt = sec / (WISP_PTS - 1);
        const tb = wTb[k]!;
        const te = wTe[k]!;
        const fadeIn = clamp01((T - tb) / wFade[k]!);
        const absorb = T > te ? (1 - clamp01((T - te) / ABSORB)) ** 1.5 : 1;
        const g = fadeIn * absorb;
        // once it rides the pen tip it thins down to the hexagon's own line weight
        // (the sitcom's red thread is drawn fat, then slims to the coil's weight in the Darkhold)
        const fat = k === 0 ? 1 + 1.1 * (1 - clamp01((T - (T_S2 - 0.1)) / 0.4)) : 1;
        const wMul = (T > te ? lerp(1, 0.3, clamp01((T - te) / 0.1)) : 1) * wWide[k]! * fat;
        const base = k * WISP_PTS * 2;
        if (g <= 1e-3) {
          for (let v = 0; v < WISP_PTS * 2; v++) wAlpha[base + v] = 0;
          continue;
        }
        for (let i = 0; i < WISP_PTS; i++) {
          const s = Math.max(tb, T - i * dt);
          wAge[i] = (T - s) / sec;
          wispPath(k, s, wPts[i]!);
        }
        wHead[k]!.copy(wPts[0]!);
        _lastSide.set(0, 1, 0);
        for (let i = 0; i < WISP_PTS; i++) {
          const p = wPts[i]!;
          _tan.subVectors(wPts[Math.max(0, i - 1)]!, wPts[Math.min(WISP_PTS - 1, i + 1)]!);
          _toCam.subVectors(cam, p);
          _side.crossVectors(_tan, _toCam);
          const len = _side.length();
          if (len > 1e-6) _lastSide.copy(_side.divideScalar(len));
          const a = 1 - wAge[i]!;
          const hw = WISP_HW * wMul * (0.35 + 0.65 * a);
          const v = base + i * 2;
          wPos[v * 3] = p.x + _lastSide.x * hw;
          wPos[v * 3 + 1] = p.y + _lastSide.y * hw;
          wPos[v * 3 + 2] = p.z + _lastSide.z * hw;
          wPos[v * 3 + 3] = p.x - _lastSide.x * hw;
          wPos[v * 3 + 4] = p.y - _lastSide.y * hw;
          wPos[v * 3 + 5] = p.z - _lastSide.z * hw;
          const al = g * a ** 1.3;
          wAlpha[v] = al;
          wAlpha[v + 1] = al;
        }
      }
      wGeo.getAttribute('position').needsUpdate = true;
      wGeo.getAttribute('walpha').needsUpdate = true;
    };
    updateWisps(0);

    /* ── the giant Wanda in the haze (S3–S5) and her scarlet eyes ─────────── */
    const app = c.apparition(T_APP, {
      look: 'duotone',
      at: APP_AT,
      height: APP_H,
      colorA: '#3A000C',
      colorB: '#FFA3BD',
      intensity: 1.15,
      from: 'noise',
      in: 0.5,
      hold: T_BURST - T_APP - 0.5,
      out: 0.2,
      rise: 0.25,
      scaleFrom: 0.94,
      feather: 1,
    });
    const eyeAmt = uniform(0);
    const eyeMat = eyeGlowMaterial(fx, eyeAmt);
    const eyeGeo = new THREE.PlaneGeometry(0.8, 0.4);
    for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
      const m = new THREE.Mesh(eyeGeo, eyeMat);
      m.position.set((ex - 0.5) * app.width, (0.5 - ey) * app.height, 0.03);
      m.renderOrder = -1;
      m.frustumCulled = false;
      fx.add(m, app.mesh);
    }

    /* ── per-frame driver ────────────────────────────────────────────────── */
    const _m = new THREE.Matrix4();
    const _s = new THREE.Vector3();
    const unHook = fx.onUpdate(() => {
      const T = tl.time();
      clock.value = T;
      if (wispsLive) {
        if (T < WISP_END) updateWisps(T);
        else {
          wispsLive = false;
          fx.remove(wispMesh);
        }
      }
      for (let i = 0; i < N_HEX; i++) {
        evalHex(i, T);
        if (out.size <= 1e-4 || out.inten <= 1e-3) {
          mesh.setMatrixAt(i, ZERO_M);
          continue;
        }
        _s.setScalar(out.size);
        _m.compose(out.pos, out.quat, _s);
        mesh.setMatrixAt(i, _m);
        aArr[i * 4] = out.draw;
        aArr[i * 4 + 1] = out.inten;
        aArr[i * 4 + 3] = out.heat;
        bArr[i * 4] = Math.min(0.7, Math.max(0.02, out.width / (HALO * out.size)));
      }
      mesh.instanceMatrix.needsUpdate = true;
      aAttr.needsUpdate = true;
      bAttr.needsUpdate = true;
      updateRunes(T);
      updateCrown(T);
      // reality wobbles (live, subtle chromatic aberration) from the Darkhold until the burst snaps it straight
      if (T > T_S2 && T < T_BURST) {
        let ch = 0.001 + 0.0015 * (0.5 + 0.5 * Math.sin(T * 17.3)) * (0.6 + 0.4 * Math.sin(T * 5.1));
        if (T > T_IMPLODE) ch += 0.003 * clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        if (T > T_CLAMP) ch = 0.0015 + 0.001 * Math.sin(T * 60);
        post.chroma.value = ch;
      }
    });

    /** Sparks shed along the six edges of a lattice hexagon (event-time only). */
    const edgeSparks = (i: number, T: number, perVertex: number, speed: readonly [number, number]): void => {
      evalShell(i, T);
      if (out.size <= 1e-4) return;
      const p0 = new THREE.Vector3();
      const p1 = new THREE.Vector3();
      for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI * 2;
        const a1 = ((k + 1) / 6) * Math.PI * 2;
        p0.set(Math.cos(a0), Math.sin(a0), 0).multiplyScalar(out.size).applyQuaternion(out.quat).add(out.pos);
        p1.set(Math.cos(a1), Math.sin(a1), 0).multiplyScalar(out.size).applyQuaternion(out.quat).add(out.pos);
        fx.burst({
          count: perVertex,
          at: p0.clone(),
          velocity: { dir: p1.clone().sub(p0).normalize(), cone: 0.18, speed },
          life: [0.12, 0.28],
          size: [0.016, 0.03],
          color: [HOT, PINK, ROSE],
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          drag: 2.5,
          intensity: 3,
        });
      }
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    // S1 — WESTVIEW: a black-and-white 4:3 sitcom; her red is the first colour in the world
    c.begin({ letterbox: 0, duration: 0.05 });
    sitcomFrame(fx, tl);
    c.shot(0, SITCOM);
    c.stamp(0.2, { text: 'Westview', font: 'serif', size: 0.085, x: 0.5, y: 0.8, enter: 'fade', hold: 0.5, out: 0.2, color: '#EFE9DD', letterSpacing: '0.12em' });
    tl.call(() => {
      fx.post('saturation', 0, 0.04);
      fx.post('grain', 0.17, 0.05);
      fx.post('chroma', 0.0012, 0.05);
      fx.post('vignette', 0.7, 0.05);
      fx.post('exposure', 1.0, 0.05);
      fx.ambience(0.62, 0.05);
      fx.key({ color: '#FFFFFF', intensity: 1.05, angle: 0.36, duration: 0.05 });
      fx.pedestalGlow('#FFFFFF', 0.5, 0.05);
      fx.sfx('ui_click', { volume: 0.75, rate: 0.78 });
      fx.sfx('vfx_glitch', { volume: 0.16, rate: 0.5, duration: 0.3 });
    }, [], 0);
    // the thread is born red: a little chroma comes back at once, enough for the vivid crimson to read while the
    // low-chroma vault stays grey (a global saturation of 0 would print the "first colour" in grey)
    tl.call(() => fx.post('saturation', 0.34, 0.12, 'power2.out'), [], T_WISP0);
    // the first red: colour leaks out of the wisp into the grey world
    tl.call(() => {
      fx.post('saturation', 0.72, 0.4, 'power1.in');
      fx.sfx('vfx_stealth', { volume: 0.5, rate: 0.78 });
      fx.light([C.x, 0.9, C.z + 0.6], { color: CRIMSON, intensity: 5, attack: 0.3, duration: 0.7 });
    }, [], T_LEAK);
    // the signal tears…
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.75, rate: 1.0 });
      fx.post('chroma', 0.009, 0.03);
      fx.shake(0.1);
    }, [], T_BREAK);
    // …colour floods the picture and the 4:3 bursts open into cinemascope
    c.letterbox(T_FLOOD, 1, 0.12);
    tl.call(() => {
      fx.post('saturation', 1.12, 0.07);
      fx.post('grain', 0.05, 0.1);
      fx.post('chroma', 0.002, 0.1);
      fx.flash(CRIMSON, 0.22, 0.2);
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.75 });
    }, [], T_FLOOD);

    // S2 — DARKHOLD: top-down crane turning over the pedestal, the rune circle burns in, the wisps coil
    c.shot(T_S2, SHOT.crane({ yaw: -26, pitch: 70, dist: 6.3 }), { to: SHOT.crane({ yaw: 16, pitch: 63, dist: 5.4 }), hold: T_S3 - T_S2 + 0.05 });
    tl.call(() => {
      fx.key({ color: KEY_RED, angle: 0.24, duration: 0.05 });
      fx.post('vignette', 1, 0.2);
      fx.haze(CRIMSON, 0.85, 1.6);
      fx.light([C.x, 1.25, C.z + 0.3], { color: CRIMSON, intensity: 6, attack: 0.3, duration: 1.5 });
      fx.sfx('mythic_rumble', { volume: 0.38, rate: 0.85 });
      fx.sfx('vfx_shadow', { volume: 0.6, rate: 0.85, delay: 0.05 });
      // swirling crimson motes at the pedestal's foot
      fx.stream({
        rate: 60,
        duration: 1.7,
        count: 0,
        at: [C.x, 0.36, C.z],
        ring: { radius: [0.8, 1.4], axis: 'y' },
        velocity: { swirl: [1.4, 2.4], dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.9] },
        life: [0.5, 0.9],
        size: [0.03, 0.055],
        endScale: 0.3,
        color: [CRIMSON, ROSE, PINK],
        shape: 'dot',
        intensity: [2.2, 3.2],
        drag: 0.6,
        gravity: -0.4,
      });
    }, [], T_S2);
    // each wisp sheds embers from its head until it strikes its hexagon, which sparks as it ignites
    for (let k = 0; k < N_WISP; k++) {
      let stopEmbers: (() => void) | null = null;
      tl.call(() => {
        stopEmbers = fx.stream({
          rate: k === 0 ? 55 : 40,
          count: 0,
          at: wHead[k]!,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.45] },
          life: [0.25, 0.5],
          size: [0.05, 0.08],
          endScale: 0.2,
          color: [PINK, CRIMSON, HOT],
          gravity: -0.6,
          drag: 1.2,
          shape: 'ember',
          intensity: [2.6, 3.6],
        });
      }, [], wTb[k]! + 0.05);
      tl.call(() => {
        stopEmbers?.();
        fx.burst({
          count: 12,
          at: wTarget[k]!,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 2.4] },
          life: [0.12, 0.3],
          size: [0.02, 0.04],
          color: [HOT, PINK, ROSE],
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          drag: 2.5,
          intensity: 3.2,
        });
      }, [], wTe[k]!);
    }
    for (const [t, amb, key] of FLICKER) {
      tl.call(() => {
        fx.ambience(amb, 0.03);
        // under the crane the disc would drown the wisps: the key stays low until the witch appears
        const k = t < T_S3 ? key * 0.5 : key;
        fx.key({ intensity: k, duration: 0.03 });
        fx.pedestalGlow(CRIMSON, 0.25 + k * 0.9, 0.03);
      }, [], t);
    }

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — LA STREGA: wide and low, Wanda towers in the haze while the wisps weave the lattice
    c.shot(T_S3, orbit({ target: [0, 2.05, -1.3], yaw: -12, pitch: -3, dist: 8.6, fov: 46 }), {
      to: orbit({ target: [0, 1.95, -1.1], yaw: 5, pitch: -1, dist: 6.8, fov: 44 }),
      hold: T_SEALED - T_S3 + 0.04,
      roll: 0.025,
      rollTo: -0.01,
    });
    // she tunes in like a broadcast: tearing bands that settle
    tl.fromTo(app.glitch, { value: 0.85 }, { value: 0, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_APP);
    tl.call(() => {
      fx.light([APP_AT[0], APP_AT[1] - 0.6, APP_AT[2] + 1.2], { color: ROSE, intensity: 9, distance: 9, attack: 0.3, duration: 1.0 });
      fx.sfx('vfx_glitch', { volume: 0.3, rate: 0.7 });
    }, [], T_APP);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_portal', { volume: 1 });
      fx.light(C, { color: ROSE, intensity: 9, attack: 0.3, duration: 0.7 });
    }, [], T_WEAVE);
    for (let i = 0; i < N_SHELL; i++) {
      const tLock = tA[i]! + HOVER + FLY;
      tl.call(() => edgeSparks(i, tLock, 1, [1.2, 2.6]), [], tLock);
    }
    // chaos tugs at the cards already on the table
    tl.call(() => {
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.06 + Math.random() * 0.05, tilt: 0.1, duration: 0.48, delay: Math.random() * 0.12 });
    }, [], T_SLAB - 0.05);
    // the slab condenses, still unlit, inside the forming lattice
    tl.call(() => {
      slab.dim.value = 1;
      slab.portraitGlow.value = 0.1;
    }, [], T_SLAB - 0.01);
    fx.onDispose(() => {
      slab.dim.value = 0;
      slab.portraitGlow.value = 1;
    });
    reveal(ctx, tl, T_SLAB);
    enterFrom(ctx, tl, T_SLAB, { scale: 0.4, rot: [0, 1.5, 0], offset: [0, 0.15, 0], duration: 0.55, ease: 'power2.out' });

    // S4 — MAGIA DEL CAOS: low hero angle; sealed, the eyes ignite, the shell clamps in slow motion
    c.shot(T_SEALED, SHOT.hero({ dist: 4.0, pitch: -12, yaw: 16, fov: 48 }), {
      to: SHOT.hero({ dist: 3.15, pitch: -7, yaw: 5, fov: 46 }),
      hold: T_CLAMP - T_SEALED,
      roll: -0.08,
      rollTo: 0.02,
      ease: 'power1.in',
    });
    tl.to(app.opacity, { value: 0.55, duration: 0.1 }, T_SEALED);
    tl.call(() => {
      fx.sfx('synergy_link', { volume: 0.55, rate: 0.9 });
      fx.light(C, { color: PINK, intensity: 16, duration: 0.28 });
      fx.shockwave(C, { color: ROSE, radius: 2.1, duration: 0.4, facing: 'camera', thickness: 0.04, intensity: 2.2 });
      fx.pedestalGlow(CRIMSON, 4.5, 0.08);
      fx.tween(runAmt, { value: 1.3, duration: 0.1 });
    }, [], T_SEALED);
    for (const t of [T_SEALED + 0.03, T_SEALED + 0.09, T_SEALED + 0.16]) {
      tl.call(() => {
        for (let n = 0; n < 4; n++) edgeSparks(Math.floor(Math.random() * N_SHELL), t, 1, [1.8, 3.4]);
      }, [], t);
    }

    // the fighting-game cut-in: tiara to lips on a honeycomb band, and her eyes burn scarlet
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: FACE_ZOOM,
      from: 'left',
      y: 0.31,
      height: 0.26,
      slant: 5,
      label: 'MAGIA DEL CAOS',
      labelFont: 'display',
      sublabel: 'wanda maximoff · essere nexus',
      colorA: '#3A0612',
      colorB: '#FF4F7B',
      in: 0.12,
      hold: 0.3,
      out: 0.1,
      seed: 7,
    });
    {
      const pat = hexPatternUrl('#FF6F96', 13);
      const comb = el('div', {
        position: 'absolute',
        inset: '0',
        backgroundImage: pat.url,
        backgroundSize: `${pat.w}px ${pat.h.toFixed(2)}px`,
        mixBlendMode: 'screen',
        opacity: '0.2',
      });
      band.insertBefore(comb, band.window);
      tl.fromTo(comb, { backgroundPositionX: '0px' }, { backgroundPositionX: `${Math.round(pat.w * 6)}px`, duration: 0.52, ease: 'none', immediateRender: false }, T_CUTIN);
      const glows: HTMLDivElement[] = [];
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ex, ey);
        const w = band.geom.imgW * 0.07;
        const h = band.geom.imgH * 0.032;
        glows.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - w / 2}px`,
              top: `${p.y - h / 2}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #FFC4D3 16%, rgba(255,46,92,0.92) 44%, rgba(200,16,46,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            band.art,
          ),
        );
      }
      const yMid = band.toWindow(0.5, IMG_EYE_L[1]).y;
      const streak = el(
        'div',
        {
          position: 'absolute',
          left: '-10%',
          width: '120%',
          top: `${yMid - 1.5}px`,
          height: '3px',
          background: 'linear-gradient(90deg, rgba(255,46,92,0) 0%, #FF8FAE 35%, #FFFFFF 50%, #FF8FAE 65%, rgba(255,46,92,0) 100%)',
          mixBlendMode: 'screen',
          boxShadow: '0 0 12px #FF2E5C',
          opacity: '0',
        },
        band.art,
      );
      const tOn = T_CUTIN + 0.13;
      tl.fromTo(glows, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glows, { scale: 1.3, duration: 0.14, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.07);
      tl.fromTo(streak, { opacity: 0, scaleX: 0.1 }, { opacity: 1, scaleX: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn + 0.02);
      tl.to(streak, { opacity: 0, duration: 0.18, ease: 'power1.in' }, tOn + 0.14);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 1.2 }), [], T_CUTIN);
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.42, rate: 1.15 }), [], T_CUTIN + 0.13);

    // inhale…
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.8, rate: 1.1 });
      fx.ambience(0.05, 0.2);
      fx.key({ intensity: 0.3, duration: 0.2 });
      fx.burst({
        count: 70,
        at: C,
        ring: { radius: [2.2, 2.8], axis: 'z' },
        velocity: { radial: [-6.5, -4.5] },
        life: [0.28, 0.36],
        size: [0.02, 0.045],
        color: [CRIMSON, ROSE, PINK],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_BREATH);
    // …and the CLAMP in slow motion
    c.ramp(T_IMPLODE - 0.02, 0.3, { in: 0.04, hold: 0.13, out: 0.1 });
    c.roll(T_IMPLODE, 0.06, 0.14, 'power2.in');

    // S5 — NIENTE PIÙ: the room is black; the seal strains; high above, two scarlet eyes open in the dark
    c.shot(T_CLAMP, HUSH_A, { to: HUSH_B, hold: T_BURST - T_CLAMP, roll: 0.07, rollTo: 0.095 });
    tl.call(() => {
      fx.shake(0.22);
      fx.sfx('clash_hit', { volume: 0.5, rate: 0.7 });
      fx.ambience(0, 0.06);
      fx.key({ intensity: 0.05, duration: 0.06 });
      fx.pedestalGlow(CRIMSON, 0.3, 0.06);
      fx.post('exposure', 0.55, 0.06);
      fx.tween(runAmt, { value: 0.7, duration: 0.05 });
      fx.light(C, { color: CRIMSON, intensity: 6, duration: 0.08 });
      fx.burst({
        count: 30,
        at: C,
        spread: [0.55, 0.85, 0.05],
        velocity: { radial: [1.5, 3.5] },
        life: [0.12, 0.25],
        size: [0.016, 0.03],
        color: [HOT, PINK],
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        drag: 3,
        intensity: 3,
      });
    }, [], T_CLAMP);
    // the giant becomes a shadow, then her eyes ignite
    tl.to(app.opacity, { value: 1, duration: 0.08 }, T_CLAMP);
    tl.to(app.intensity, { value: 0.24, duration: 0.08 }, T_CLAMP);
    tl.to(app.warp, { value: 0.22, duration: 0.3 }, T_CLAMP);
    tl.fromTo(eyeAmt, { value: 0 }, { value: 1.25, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_EYES);
    tl.to(eyeAmt, { value: 0.85, duration: 0.18, ease: 'power2.out' }, T_EYES + 0.07);
    tl.to(eyeAmt, { value: 1.15, duration: T_BURST - T_EYES - 0.25, ease: 'power1.in' }, T_EYES + 0.25);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.32, rate: 0.82 });
      fx.sfx('vfx_aura', { volume: 0.22, rate: 0.7 });
    }, [], T_EYES);
    // starts on the clamp's slow motion so the whole line is on screen through the hush, and clears as the title lands
    c.caption(T_CLAMP - 0.06, { speaker: 'Wanda Maximoff', line: 'Niente più mutanti.', original: 'No more mutants.', cps: 52, hold: 0.48 });
    // the seal leaks
    for (const t of [T_CLAMP + 0.1, T_CLAMP + 0.26, T_CLAMP + 0.4, T_CLAMP + 0.5]) {
      tl.call(() => {
        for (let n = 0; n < 3; n++) {
          const i = Math.floor(Math.random() * N_SHELL);
          fx.burst({
            count: 5,
            at: sealPos[i]!,
            velocity: { dir: burstDir[i]!, cone: 0.4, speed: [2, 4] },
            life: [0.1, 0.22],
            size: [0.014, 0.026],
            color: [HOT, PINK],
            shape: 'spark',
            stretch: 0.05,
            hot: 1,
            drag: 2,
            intensity: 3,
          });
        }
      }, [], t);
    }

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — reality snaps back: hard cut to the low hero angle
    c.shot(T_BURST, SHOT.hero({ dist: 3.9, pitch: -10, yaw: -9, fov: 48, target: [0, 1.95, -0.55] }), {
      to: SHOT.hero({ dist: 4.75, pitch: -6, yaw: -3, fov: 46, target: [0, 2.0, -0.55] }),
      hold: T_HOME - T_BURST,
      roll: -0.05,
      rollTo: 0,
      ease: 'expo.out',
    });
    c.move(T_HOME, SHOT.mythic(), T_SETTLE - T_HOME + 0.04, 'power2.inOut');
    // the giant blinks to her own negative for a frame and is torn away
    tl.set(app.negative, { value: 1 }, T_BURST);
    tl.set(app.negative, { value: 0 }, T_BURST + 0.05);
    tl.to(app.glitch, { value: 1, duration: 0.05 }, T_BURST);
    tl.to(app.intensity, { value: 0.8, duration: 0.05 }, T_BURST);
    tl.to(eyeAmt, { value: 0, duration: 0.2, ease: 'power2.in' }, T_BURST + 0.02);
    c.tableQuake(T_BURST, { height: 0.18, tilt: 0.12, duration: 0.6, stagger: 0.02 });
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.85 });
      fx.sfx('vfx_impact', { volume: 0.6, rate: 0.92 });
      fx.shock(C, { strength: 0.045, radius: 1.05, duration: 0.5 });
      fx.tween(slab.dim, { value: 0, duration: 0.06 });
      fx.tween(slab.portraitGlow, { value: 1, duration: 0.06 });
      slab.pulse(4.5, 1.0);
      fx.flash(PINK, 0.3, 0.09);
      // chroma spike then clean (real-time tweens, so the hit-stop freeze does not hold it)
      fx.post('chroma', 0.009, 0.015);
      fx.tween(post.chroma, { value: 0, duration: 0.1, delay: 0.02, ease: 'power2.out' });
      fx.post('exposure', 1.04, 0.06);
      fx.post('saturation', 1.2, 0.1);
      fx.ambience(0.55, 0.12);
      fx.key({ color: '#FFD5DE', intensity: 0.85, angle: 0.3, duration: 0.15 });
      fx.pedestalGlow(CRIMSON, 3.5, 0.06);
      fx.pedestalKick(12, 1.1);
      fx.haze(ROSE, 0.35, 0.8);
      fx.shockwave(C, { color: ROSE, radius: 3.0, duration: 0.55, facing: 'camera', thickness: 0.06, intensity: 2.2 });
      fx.shockwave([C.x, ctx.pedestalTop.y + 0.02, C.z], { color: CRIMSON, radius: 3.4, duration: 0.6, facing: 'y', intensity: 3 });
      fx.light(C, { color: CRIMSON, intensity: 20, duration: 0.5 });
      fx.shake(0.5);
      fx.fov(7);
      fx.hitStop(0.08, 0.05);
    }, [], T_BURST);
    // a breath of slow motion on the shrapnel
    c.ramp(T_BURST + 0.03, 0.35, { in: 0.04, hold: 0.14, out: 0.2 });
    // red motes: a card-shaped cloud that blows out and hangs in the air, cleared off the card face before the end
    tl.call(() => {
      fx.burst({
        count: 190,
        at: C,
        spread: [0.5, 0.8, 0.08],
        velocity: { radial: [2, 5.5], dir: [0, 0, 1], cone: Math.PI, speed: [0.2, 0.8] },
        life: [0.45, 0.85],
        size: [0.025, 0.06],
        endScale: 0.3,
        color: [CRIMSON, ROSE, PINK],
        intensity: [1.3, 2.3],
        drag: 2.8,
        gravity: -0.25,
        shape: 'dot',
      });
      fx.burst({
        count: 70,
        at: C,
        spread: 0.3,
        velocity: { dir: [0, 0, 1], cone: Math.PI, speed: [4, 10] },
        life: [0.2, 0.45],
        size: [0.025, 0.05],
        color: [HOT, PINK, ROSE],
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        drag: 3,
        gravity: 4,
        intensity: 3.2,
      });
    }, [], T_BURST + 0.006);
    tl.fromTo(slab.body.scale, { x: 1.14, y: 1.14, z: 1.14 }, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'elastic.out(1.1, 0.4)', immediateRender: false }, T_BURST);
    tl.fromTo(slab.body.rotation, { z: 0.06 }, { z: 0, duration: 0.5, ease: 'elastic.out(1, 0.35)', immediateRender: false }, T_BURST);
    tl.call(() => {
      fx.post('saturation', 1.04, 0.4);
      fx.post('exposure', 1, 0.35);
    }, [], T_BURST + 0.1);

    // the crown: two pens trace the tiara from the burst; the apex ignites — HERO FRAME
    c.heroFrame(T_CROWN_LIT, { flareColor: '#FFD3DE' });
    tl.call(() => {
      crownXform(T_CROWN_LIT);
      const apex = crownWorld(CROWN_HALF.length - 1, 1);
      fx.sfx('rarity_rare', { volume: 0.5, rate: 0.82 });
      fx.light(apex, { color: ROSE, intensity: 7, duration: 0.3 });
      fx.burst({
        count: 18,
        at: apex,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.8] },
        life: [0.15, 0.34],
        size: [0.02, 0.04],
        color: [HOT, PINK, ROSE],
        shape: 'star',
        drag: 2.5,
        intensity: 3.2,
      });
      for (const side of [1, -1]) {
        fx.burst({
          count: 6,
          at: crownWorld(CROWN_HORN, side),
          spread: 0.015,
          velocity: { dir: [0.4 * side, 1, 0], cone: 0.6, speed: [0.5, 1.4] },
          life: [0.12, 0.26],
          size: [0.016, 0.03],
          color: [HOT, PINK],
          shape: 'spark',
          stretch: 0.04,
          hot: 1,
          drag: 2.5,
          intensity: 3,
        });
      }
    }, [], T_CROWN_LIT);
    // …it hangs over the card, then dissolves upwards into embers
    tl.call(() => {
      crownXform(T_CROWN_FADE);
      for (let i = 1; i < CROWN_HALF.length; i += 2) {
        for (const side of [1, -1]) {
          fx.burst({
            count: 3,
            at: crownWorld(i, side),
            spread: 0.02,
            velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.8] },
            life: [0.2, 0.38],
            size: [0.02, 0.04],
            endScale: 0.2,
            color: [CRIMSON, ROSE, PINK],
            shape: 'ember',
            gravity: -0.5,
            drag: 1.2,
            intensity: [2, 3],
          });
        }
      }
    }, [], T_CROWN_FADE);

    // the hexagon that changed its mind: a nervous tick as it hesitates at the glass, then it pops
    tl.call(() => {
      fx.sfx('ui_hover', { volume: 0.55, rate: 1.25 });
    }, [], T_BLINK2 - 0.01);
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.7, rate: 1.35 });
      fx.burst({
        count: 18,
        at: strayFar,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.3] },
        life: [0.2, 0.38],
        size: [0.02, 0.04],
        color: [PINK, HOT, CRIMSON],
        drag: 2.5,
        gravity: -0.4,
        shape: 'star',
        intensity: 3,
      });
    }, [], T_POP + 0.02);

    settle(ctx, tl, T_SETTLE, 0.22);
    tl.call(() => {
      unHook();
      fx.remove(mesh);
      fx.remove(runes.mesh);
      fx.remove(crown.mesh);
      slab.dim.value = 0;
      slab.portraitGlow.value = 1;
    }, [], END - 0.01);
  },
};

export default chaosHex;
