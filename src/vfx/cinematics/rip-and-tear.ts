import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  atan,
  clamp,
  dot,
  floor,
  fract,
  hash,
  length,
  max,
  min,
  mix,
  smoothstep,
  step,
  time,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalView,
  positionLocal,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope, LightOptions } from '../VFXManager';
import type { BurstOptions } from '../particles';
import { reveal, settle, rattle, mixHex } from '../choreo';

/**
 * STRAPPA E LACERA — Doom Slayer (DOOM). ~2.59 s (+0.45 s director prelude).
 *
 * 0.00  HELL ARRIVES. The vault drops into darkness, the key spot narrows to a blood-red cone and
 *       the quake rumble starts. Hell's heartbeat (lub · dub · DUB) throbs through the room: red
 *       haze, a red under-glow washing over the travertine, dust sifting down from the ceiling,
 *       embers floating up off the basalt. A pentagram sigil burns itself into the pedestal, ring
 *       by ring, its band filling with demonic runes, and spins up: a target designator.
 *       Something is coming HERE.
 * 0.28  "What's that?" — the camera tilts up towards the haze. On the big DUB (0.50) a glint
 *       blooms high on the right of the frame…
 * 0.58  …and ignites: the slab falls out of the dark like a meteor (power3.in), wrapped in a
 *       ragged, flickering shell of re-entry fire, a streaming flame plume and a burning wake of
 *       fire puffs, molten sparks and smoke behind it, its own orange light sweeping the room.
 * 0.90  The camera drops with it (whip-tilt down into a low shot).
 * 1.00  THE HUSH: rumble cut, room lights out, only the incoming fireball and its whoosh.
 * 1.12  IMPACT — hero landing. A clean cut: the streak is gone, a sub-0.1 s white-orange flash,
 *       then a hit-stop freeze-frame on the slab crouched on the pedestal under a violent shake
 *       and FOV punch, backlit by the blast. The sigil flares white-hot and burns out as a lava
 *       crack rips across the pedestal and on through the stone of the table (charred edges,
 *       kinked fissures), hellfire licks up around the slab, debris (travertine, basalt, brass),
 *       molten slag and sparks fly, a blast ring sweeps the whole table and every slab already on
 *       it jumps and coughs dust as the wave reaches it.
 * 1.46  The slab rises from the crouch (it stands up) while the camera cranes up. The crack
 *       pulses three times like a heartbeat, under-lighting it; heat embers and smoke rise.
 * 1.52  THE CRUCIBLE. Standing up, the Slayer draws it: a crimson energy blade ignites out of its
 *       hilt at the slab's right flank (sword-draw shing, red rim light on the case), hums, winds
 *       back, and on the second lava heartbeat (1.76) whips over the top of the slab in one
 *       155° cut — a crimson crescent smear behind the case, the point striking sparks off the
 *       pedestal on the far side — then the blade snaps back into the hilt (1.96).
 * 2.04  It locks at rest: an armour-green aura echo peels off the case (the only green note).
 * 2.34  Settle on a clean slab: the late embers rise behind the case, never across the portrait.
 *       The key light stays red; the crack cools after the end.
 */

type FU = THREE.UniformNode<'float', number>;
type FN = THREE.Node<'float'>;

/* palette — hell orange carries the scene, armour green is a single accent.
   Bright fire keeps its blue channel near zero: the neutral tone mapper desaturates hot colours
   towards white, so a red with any blue in it turns salmon-pink once it blooms. */
const HELL = '#FF4A1C';
const MOLTEN = '#FF7A22';
const FLAME = '#FF8A14';
const GOLD_FIRE = '#FFB43C';
const WHITE_HOT = '#FFD9A0';
const BLOOD = '#C0140A';
const KEY_RED = '#FF3A1A';
/** The Crucible's blade: deep crimson energy (blue at zero, so it stays red under bloom). */
const CRUCIBLE = '#FF1C06';
const ARMOUR = '#4E6B2F';
const ARMOUR_GLOW = mixHex(ARMOUR, '#E4FFB0', 0.42);
/**
 * Smoke, under-lit by the lava. After the impact the red haze and the strong bloom fill in anything
 * darker than the backdrop (dark smoke simply vanishes), and a mid warm grey matches the haze's
 * luminance: so the aftermath smoke is a pale, desaturated warm grey that reads as billows against the
 * saturated red and lifts off the dark basalt. The meteor's wake crosses the darkened vault.
 */
const SMOKE = ['#9A7C66', '#866A56', '#A88C74'] as const;
const SMOKE_LIT = ['#7A5E4C', '#8A6450', '#6A5040'] as const;
const DEBRIS = ['#CFC7B8', '#8E8778', '#2A2B30', '#A68B5B'] as const;
const DUST = ['#9A8A78', '#6E6254'] as const;
/** Real height of the basalt top surface (TABLE y = 0 plus the extrusion bevel). */
const TABLE_TOP = 0.03;
/** Top of the raised travertine inlays: the table fissure rides just above it so it rips through them too. */
const INLAY_TOP = 0.045;

/* camera */
/** Beat 1: the pedestal and its sigil, table slabs on both sides. */
const DREAD_A: CameraPose = { position: [0, 2.45, 6.2], target: [0, 1.15, -0.55], fov: 46 };
/** "What's that?" — tilted up into the haze: the sigil sits low in frame, the glint high on the right. */
const LOOK_UP: CameraPose = { position: [-0.5, 2.1, 6.8], target: [0.4, 2.7, -0.55], fov: 50 };
const SLAM: CameraPose = { position: [0, 1.3, 3.95], target: [0, 0.98, -0.55], fov: 46 };
/** Looks down on the slab by > 15°: the tilted-back glass then mirrors the dark table, not the red-lit room. */
const STAND: CameraPose = { position: [0, 2.78, 4.55], target: [0, 1.3, -0.55], fov: 39 };

/* beats (timeline seconds) */
const T_DUB = 0.24;
const T_LOOK_UP = 0.28;
const LOOK_UP_DUR = 0.3;
/** The big DUB and the glint: the camera is ~85 % into LOOK_UP. */
const T_DUB2 = 0.5;
const T_GLINT = 0.5;
const T_DROP = 0.58;
const T_CAM_DROP = 0.9;
const T_WHOOSH = 0.9;
const T_HUSH = 1.0;
const T_IMPACT = 1.12;
/** First instant after the hit-stop (the master timeline crawls at 3 % during the 0.1 s freeze). */
const T_BLAST = 1.124;
const T_RISE = 1.46;
const T_STAND = 2.04;
const T_FADE = 2.34;
const T_SETTLE = 2.34;
const T_END = T_SETTLE + 0.25;
const LAVA_BEATS = [1.34, 1.74, 2.14];
/** The Crucible: ignite, the cut (on the second lava heartbeat), the blade snapping back into the hilt. */
const T_CRUCIBLE = 1.52;
const T_SWING = 1.76;
const SWING_DUR = 0.15;
const T_RETRACT = 1.96;

const FALL = T_IMPACT - T_DROP;
/** Where the meteor starts, relative to the rest pose: high on the right, deep behind the table (in the LOOK_UP frame). */
const START_OFF = new THREE.Vector3(6.0, 5.18, -3.45);
const START_ROT = new THREE.Vector3(-0.6, 1.9, 0.5);
/** Hero-landing crouch, relative to rest: the bottom edge touches the pedestal disc. */
const CROUCH_OFF = new THREE.Vector3(0, -0.3, 0.05);
const CROUCH_ROT_X = 0.14;

/* meteor envelope */
const SHELL_R = 1.15;
const SHELL_LEN = 1.9;
/** Shell centre sits this far behind the slab, so the bow wraps the front and the body trails. */
const SHELL_BACK = 0.75;
const PLUME_W = 1.9;
const PLUME_MIN = 1.3;
const PLUME_MAX = 5.2;
/** The plume's head starts just behind the slab centre (the slab hides it; flames lick round its edges). */
const PLUME_LEAD = -0.2;

/* the table-wide blast ring: expansion law shared by the ring, the jolts and the dust */
const RING_R = 8.5;
const RING_DUR = 0.85;
/** Seconds for a power2.out ring of radius RING_R to reach distance d. */
const ringArrival = (d: number): number => RING_DUR * (1 - Math.sqrt(Math.max(0, 1 - Math.min(d, RING_R) / RING_R)));

/* the Crucible rig: camera-facing, pivoting on the hilt (behind the case's right flank, so the slab occludes the blade) */
/** Hilt, relative to the slab centre (world axes): low on the right, behind the case. */
const HILT_OFF = new THREE.Vector3(0.66, -0.5, -0.3);
const BLADE_LEN = 1.95;
const BLADE_W = 0.36;
/** Blade angles around the hilt (0 = straight up, + = counter-clockwise on screen). */
const A_DRAW = -0.3;
const A_WIND = -0.5;
/** End of the cut: pointing down-left, the point just above the pedestal disc on the far side. */
const A_CUT = 1.85;
const A_MID = (A_WIND + A_CUT) / 2;
/** Inner radius of the swing smear and how far (radians) it trails the blade. */
const SMEAR_IN = 0.75;
const SMEAR_WAKE = 1.5;
/** Sigil rune band: glyph cells around the circle. */
const RUNES = 28;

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

/** Black-body-ish fire ramp in linear RGB (deep red → orange → yellow → white-hot), blue kept near zero. */
function fireRamp(T: FN): THREE.Node<'vec3'> {
  const a = mix(vec3(0.4, 0.028, 0.003), vec3(1.0, 0.2, 0.01), smoothstep(0.0, 0.38, T));
  const b = mix(a, vec3(1.0, 0.46, 0.045), smoothstep(0.38, 0.72, T));
  return mix(b, vec3(1.0, 0.8, 0.42), smoothstep(0.72, 1.0, T));
}

/** Flat disc mesh lying on a horizontal surface. Starts collapsed (still rendered, so its pipeline compiles up front). */
function groundPlane(fx: FxScope, mat: THREE.Material, at: THREE.Vector3, radius: number, order: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(0.0001);
  fx.add(mesh);
  return mesh;
}

/* ── pentagram sigil: rings + runic ticks draw in by angle, the star fades in, heat drives colour ── */
interface Sigil {
  mesh: THREE.Mesh;
  draw: FU;
  inten: FU;
  heat: FU;
}

function makeSigil(fx: FxScope, at: THREE.Vector3, radius: number): Sigil {
  const draw = uniform(0);
  const inten = uniform(0);
  const heat = uniform(0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const a01 = atan(p.y, p.x).div(Math.PI * 2).add(0.5);
  const ringO = smoothstep(0.032, 0.0, abs(r.sub(0.94)));
  const ringI = smoothstep(0.02, 0.0, abs(r.sub(0.79)));
  // demonic runes in the band between the rings: one procedural glyph per cell (a stem + hashed bars,
  // diagonals and hooks), so the circle reads as a hell sigil, not a dial
  const ru = a01.mul(RUNES);
  const cell = floor(ru);
  const gu = fract(ru).sub(0.5).mul(2.0);
  const gw = r.sub(0.822).div(0.078);
  const hA = hash(cell.add(11.3));
  const hB = hash(cell.add(23.9));
  const hC = hash(cell.add(37.1));
  const hD = hash(cell.add(51.7));
  const stroke = (dist: FN, w: number): FN => smoothstep(w, w * 0.35, dist);
  const slope = step(0.5, hB).mul(2.0).sub(1.0);
  const stem = stroke(abs(gu.sub(hA.sub(0.5).mul(0.5))), 0.14);
  const bar = stroke(abs(gw.sub(hB.mul(0.5).add(0.25))), 0.13).mul(step(abs(gu), 0.5)).mul(step(0.35, hC));
  const diag = stroke(abs(gu.sub(gw.sub(0.5).mul(slope).mul(0.9))), 0.14).mul(step(0.4, hD));
  const hook = stroke(abs(gu.add(slope.mul(0.42))), 0.12).mul(step(0.5, gw)).mul(step(hD, 0.4));
  const runes = max(max(stem, bar), max(diag, hook)).mul(step(abs(gu), 0.62)).mul(step(0.0, gw)).mul(step(gw, 1.0));
  const R = 0.79;
  const V = [0, 1, 2, 3, 4].map((k) => {
    const t = Math.PI / 2 + (k * Math.PI * 2) / 5;
    return [Math.cos(t) * R, Math.sin(t) * R] as const;
  });
  const seg = (i: number, j: number) => {
    const a = V[i]!;
    const b = V[j]!;
    const bx = b[0] - a[0];
    const by = b[1] - a[1];
    const pa = p.sub(vec2(a[0], a[1]));
    const h = clamp(dot(pa, vec2(bx, by)).mul(1 / (bx * bx + by * by)), 0.0, 1.0);
    return length(pa.sub(vec2(bx, by).mul(h)));
  };
  const d = min(min(min(min(seg(0, 2), seg(2, 4)), seg(4, 1)), seg(1, 3)), seg(3, 0));
  const star = smoothstep(0.024, 0.005, d);
  const swept = step(a01, draw);
  const starOn = smoothstep(0.45, 1.0, draw);
  const flick = mx_noise_float(vec3(r.mul(5.0), time.mul(11.0), 0.0)).mul(0.22).add(0.88);
  const lines = max(max(ringO, ringI).mul(swept), max(runes.mul(swept).mul(0.8), star.mul(starOn)));
  const col = mix(vec3(0.55, 0.035, 0.01), vec3(1.0, 0.3, 0.07), clamp(heat, 0.0, 1.0)).add(
    vec3(1.0, 0.82, 0.55).mul(clamp(heat.sub(1.0), 0.0, 2.0)),
  );
  mat.colorNode = col.mul(inten);
  mat.opacityNode = lines.mul(flick).min(1.0);
  const mesh = groundPlane(fx, mat, at, radius, 18);
  mesh.scale.setScalar(1);
  return { mesh, draw, inten, heat };
}

/* ── lava fissures: jagged radial rays (+ branches, + cell network near the centre) ─────────── */
interface Fissure {
  mesh: THREE.Mesh;
  grow: FU;
}

interface FissureOptions {
  radius: number;
  rays: number;
  width: number;
  seed: number;
  intensity: number;
  cellR?: number;
  cellScale?: number;
  pool?: number;
  /** Fine wobble: amplitude (in ray cells) and frequency of the high-frequency term. */
  jag?: number;
  jagFreq?: number;
  /** Angular zigzag: each ray is a polyline with a random sideways offset (in ray cells, peak to peak) at every knot. */
  kink?: number;
  /** Polyline knots along the radius. */
  knots?: number;
  /**
   * Cut into the stone: normal blending with a charred rim (dark → ember) around every fissure, which
   * stays as a scar once the lava cools. `char` drives the rim's opacity.
   */
  char?: FU;
}

function makeFissure(fx: FxScope, at: THREE.Vector3, heat: FU, pulse: FU, o: FissureOptions): Fissure {
  const grow = uniform(0);
  const charred = o.char !== undefined;
  const mat = charred
    ? fx.track(
        new THREE.MeshBasicNodeMaterial({
          transparent: true,
          depthWrite: false,
          fog: false,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
        }),
      )
    : additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const a01 = atan(p.y, p.x).div(Math.PI * 2).add(0.5);
  const wob = mx_noise_float(p.mul(2.2).add(vec2(o.seed, o.seed * 1.7)))
    .mul(0.22)
    .add(mx_noise_float(p.mul(o.jagFreq ?? 8.0).add(vec2(o.seed * 2.3, 0.5))).mul(o.jag ?? 0.06));
  const wUv = o.width / o.radius;
  const rayField = (count: number, seed: number, lenMin: number, lenSpan: number, wMul: number) => {
    const ru = a01.mul(count).add(wob.mul(count / o.rays));
    const id = floor(ru);
    const idw = id.sub(floor(id.div(count)).mul(count));
    const len = hash(idw.add(seed)).mul(lenSpan).add(lenMin);
    let off: FN = float(0);
    if (o.kink) {
      // piecewise-linear in r: straight segments meeting at sharp knots, like stone splitting
      const rk = r.mul(o.knots ?? 7);
      const knot = floor(rk);
      const h0 = hash(idw.mul(13.7).add(knot.mul(1.31)).add(seed + 3.1)).sub(0.5);
      const h1 = hash(idw.mul(13.7).add(knot.add(1).mul(1.31)).add(seed + 3.1)).sub(0.5);
      off = mix(h0, h1, fract(rk)).mul(o.kink);
    }
    const taper = clamp(float(1).sub(r.div(len)), 0.0, 1.0).pow(0.55);
    const halfW = taper.mul(wUv * wMul).add(wUv * 0.1);
    const dist = abs(fract(ru).sub(0.5).sub(off)).mul(r).mul((Math.PI * 2) / count);
    const inLen = step(r, len);
    return {
      core: smoothstep(halfW, halfW.mul(0.2), dist).mul(inLen),
      rim: smoothstep(halfW.mul(3.2).add(wUv * 0.35), halfW.mul(0.8), dist).mul(step(r, len.mul(1.04))),
    };
  };
  const main = rayField(o.rays, o.seed, 0.5, 0.5, 1);
  const branches = rayField(Math.round(o.rays * 1.7), o.seed + 17.3, 0.22, 0.35, 0.6);
  let lines: FN = max(main.core, branches.core.mul(0.75));
  if (o.cellR) {
    const w = mx_worley_noise_vec2(p.mul(o.cellScale ?? 3.4).add(vec2(o.seed * 0.37, o.seed * 0.71)));
    const cells = smoothstep(0.075, 0.0, w.y.sub(w.x)).mul(smoothstep(o.cellR, o.cellR * 0.45, r));
    lines = max(lines, cells);
  }
  const pool = o.pool ? smoothstep(o.pool, 0.0, r).mul(0.55) : float(0);
  const front = smoothstep(grow, grow.sub(0.12), r);
  const flow = mx_noise_float(vec3(p.mul(o.radius * 1.3), time.mul(1.6))).mul(0.5).add(0.5);
  const H = heat.add(pulse).mul(flow.mul(0.55).add(0.6));
  const col = mix(vec3(0.5, 0.03, 0.0), vec3(1.0, 0.33, 0.07), clamp(H, 0.0, 1.0)).add(
    vec3(1.0, 0.84, 0.58).mul(clamp(H.sub(0.85), 0.0, 2.0).mul(1.4)),
  );
  const glow = clamp(heat.add(pulse), 0.0, 1.0);
  const disc = step(r, 1.0);
  if (o.char) {
    // charred rim: dark burnt stone fading to a dull ember right at the lip of the fissure
    const rim = max(main.rim, branches.rim.mul(0.8));
    const lip = smoothstep(0.35, 0.95, rim);
    const charCol = mix(vec3(0.012, 0.008, 0.006), vec3(0.32, 0.04, 0.004).mul(glow), lip);
    const lit = lines.mul(glow);
    mat.colorNode = mix(charCol, col.mul(o.intensity), lit.min(1.0));
    mat.opacityNode = max(rim.mul(0.86).mul(o.char), lit).mul(front).mul(disc).min(1.0);
  } else {
    mat.colorNode = col.mul(o.intensity);
    mat.opacityNode = lines.add(pool).mul(front).mul(disc).mul(glow).min(1.0);
  }
  return { mesh: groundPlane(fx, mat, at, o.radius, 17), grow };
}

/* ── re-entry fire: a ragged, flickering flame shell around the meteor (+y = direction of travel) ── */
function makeFireShell(fx: FxScope): { material: THREE.MeshBasicNodeMaterial; opacity: FU } {
  const opacity = uniform(0);
  const mat = additiveMat(fx);
  mat.side = THREE.FrontSide;
  const pl = positionLocal;
  // lumpy, boiling silhouette: displace the unit sphere along its normal with streaming noise
  const nd = mx_noise_float(vec3(pl.x.mul(2.4), pl.y.mul(1.6).add(time.mul(5.0)), pl.z.mul(2.4))).mul(0.5).add(0.5);
  mat.positionNode = pl.mul(nd.sub(0.5).mul(0.55).add(1.0));
  const rim = float(1).sub(abs(dot(normalView, positionViewDirection)));
  // tongues stretched along the travel axis, streaming backwards
  const n1 = mx_noise_float(vec3(pl.x.mul(3.0), pl.y.mul(1.3).add(time.mul(6.5)), pl.z.mul(3.0))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(pl.x.mul(7.5), pl.y.mul(3.2).add(time.mul(12.0)), pl.z.mul(7.5))).mul(0.5).add(0.5);
  const n = n1.mul(0.65).add(n2.mul(0.35));
  const bow = smoothstep(-0.3, 0.85, pl.y);
  // the bow burns almost solid, the rear tears into separate tongues
  const thr = mix(float(0.6), float(0.42), bow);
  const flame = smoothstep(thr, thr.add(0.2), n.add(rim.mul(0.12)));
  const tail = smoothstep(-0.95, -0.15, pl.y);
  const T = clamp(bow.mul(0.5).add(flame.mul(0.3)).add(n.sub(0.5).mul(0.5)), 0.0, 1.0);
  mat.colorNode = fireRamp(T).mul(T.mul(0.7).add(1.5));
  mat.opacityNode = rim.pow(2.6).mul(flame).mul(tail).mul(opacity).min(1.0);
  return { material: mat, opacity };
}

/* ── flame plume: an axial billboard of streaming fire behind the meteor (uv.y 0 = head, 1 = tail) ── */
function makePlume(fx: FxScope): { mesh: THREE.Mesh; opacity: FU } {
  const opacity = uniform(0);
  const mat = additiveMat(fx);
  const x = uv().x.sub(0.5).mul(2.0);
  const v = uv().y;
  const n1 = mx_noise_float(vec3(x.mul(1.7), v.mul(3.4).sub(time.mul(6.0)), 0.3)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(x.mul(4.6), v.mul(9.0).sub(time.mul(13.0)), 1.7)).mul(0.5).add(0.5);
  const n = n1.mul(0.62).add(n2.mul(0.38));
  // envelope: wide hot head tapering into a ragged tail
  const w = float(1).sub(v).pow(0.62).mul(0.84).add(0.08);
  const d = abs(x).div(w);
  const edge = d.add(n.sub(0.5).mul(0.95));
  const body = smoothstep(1.0, 0.42, edge);
  const tongues = smoothstep(0.45, 0.72, n).mul(smoothstep(1.3, 0.65, d)).mul(0.55);
  const mask = max(body, tongues);
  const T = clamp(float(1.05).sub(v.mul(1.25)).sub(d.mul(0.5)).add(n.sub(0.5).mul(0.55)), 0.0, 1.0);
  mat.colorNode = fireRamp(T).mul(T.mul(1.1).add(0.9));
  const ends = smoothstep(0.0, 0.07, v).mul(float(1).sub(v).pow(1.25));
  mat.opacityNode = mask.mul(ends).mul(opacity).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  return { mesh, opacity };
}

/* ── the glint: a 4-point star flare in the haze (a mesh, so it never depends on particle timing) ── */
function makeGlint(fx: FxScope): { mesh: THREE.Mesh; opacity: FU } {
  const opacity = uniform(0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ax = abs(p.x);
  const ay = abs(p.y);
  const streakH = smoothstep(1.0, 0.0, ax).pow(2.2).mul(smoothstep(0.045, 0.0, ay));
  const streakV = smoothstep(0.62, 0.0, ay).pow(2.2).mul(smoothstep(0.04, 0.0, ax));
  const core = smoothstep(0.3, 0.0, r).pow(1.4);
  const halo = smoothstep(1.0, 0.0, r).pow(3.0).mul(0.3);
  const lum = max(max(streakH, streakV), core).add(halo);
  mat.colorNode = mix(vec3(1.0, 0.42, 0.06), vec3(1.0, 0.86, 0.6), core).mul(4.0);
  mat.opacityNode = lum.mul(opacity).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  return { mesh, opacity };
}

/* ── scorch decal: dark burn under the cracks (normal blending) ─────────────────────────────── */
function makeScorch(fx: FxScope, at: THREE.Vector3, radius: number, amount: FU, seed: number): THREE.Mesh {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.NormalBlending }),
  );
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const n = mx_noise_float(p.mul(3.2).add(vec2(seed, seed * 0.6))).mul(0.5).add(0.5);
  mat.colorNode = vec3(0.03, 0.018, 0.012);
  mat.opacityNode = smoothstep(1.0, 0.2, r.add(n.mul(0.4)).sub(0.15)).mul(amount).mul(0.82);
  return groundPlane(fx, mat, at, radius, 15);
}

/* ── the Crucible: crimson energy blade on a hilt pivot + the crescent smear of its swing ───── */
interface Crucible {
  /** Camera-facing frame at the hilt. */
  rig: THREE.Group;
  /** Rotates the blade around the hilt (rotation.z = blade angle). */
  arm: THREE.Group;
  /** Blade extension, 0 (inside the hilt) → 1 (full blade). */
  ext: FU;
  on: FU;
  /** Brightness boost (ignition, the cut). */
  flare: FU;
  /** Current blade angle minus A_MID: the smear's leading edge. */
  head: FU;
  smear: FU;
}

function makeCrucible(fx: FxScope): Crucible {
  const ext = uniform(0);
  const on = uniform(0);
  const flare = uniform(1);
  const head = uniform(A_WIND - A_MID);
  const smear = uniform(0);
  const crimson = uniform(new THREE.Color(CRUCIBLE));
  const deep = uniform(new THREE.Color(BLOOD));
  const core = uniform(new THREE.Color(WHITE_HOT));

  // blade: uv.x across, uv.y from the hilt (0) to the point (1); full width, then a sharp point
  const bMat = additiveMat(fx);
  const x = abs(uv().x.sub(0.5).mul(2.0));
  const v = uv().y;
  const w = min(float(0.3), float(1).sub(v).mul(1.7)).add(0.012);
  const crawl = mx_noise_float(vec3(x.mul(3.0), v.mul(16.0).sub(time.mul(20.0)), 0.4)).mul(0.5).add(0.5);
  const spine = smoothstep(w.mul(0.42), 0.0, x);
  const body = smoothstep(w, w.mul(0.55), x);
  const halo = smoothstep(w.mul(2.9).add(0.12), w, x).mul(crawl.mul(0.5).add(0.25));
  // a short glowing crossguard at the hilt, and a white-hot front racing up the blade as it ignites
  const guard = smoothstep(0.022, 0.0, abs(v.sub(0.035))).mul(step(x, 0.95)).mul(0.9);
  const front = smoothstep(0.06, 0.0, abs(v.sub(ext))).mul(step(ext, 0.985)).mul(smoothstep(0.6, 0.0, x));
  bMat.colorNode = mix(deep, crimson, max(body, guard))
    .mul(flare.mul(2.2))
    .add(core.mul(spine.add(front)).mul(flare.mul(1.8)));
  bMat.opacityNode = max(max(body, halo), max(spine, guard)).add(front).mul(step(v, ext)).mul(on).min(1.0);
  const blade = new THREE.Mesh(new THREE.PlaneGeometry(BLADE_W, BLADE_LEN).translate(0, BLADE_LEN / 2, 0), bMat);
  blade.renderOrder = 24;
  blade.frustumCulled = false;

  // smear: the crescent the blade sweeps (rig space), hot right behind the blade, fading back along the arc
  const sMat = additiveMat(fx);
  const p = positionLocal;
  const c = Math.cos(-(A_MID + Math.PI / 2));
  const s = Math.sin(-(A_MID + Math.PI / 2));
  // polar angle relative to the swing's mid angle: the whole swing stays inside (-π, π]
  const rel = atan(p.x.mul(s).add(p.y.mul(c)), p.x.mul(c).sub(p.y.mul(s)));
  const rr = length(vec2(p.x, p.y));
  const behind = head.sub(rel);
  const inArc = step(A_WIND - A_MID, rel).mul(step(0.0, behind));
  const wake = clamp(float(1).sub(behind.div(SMEAR_WAKE)), 0.0, 1.0);
  const band = smoothstep(SMEAR_IN, SMEAR_IN + 0.55, rr).mul(smoothstep(BLADE_LEN * 1.03, BLADE_LEN * 0.93, rr));
  const edge = smoothstep(0.07, 0.0, abs(rr.sub(BLADE_LEN * 0.9)));
  const sn = mx_noise_float(vec3(rr.mul(6.0), rel.mul(4.0), time.mul(3.0))).mul(0.3).add(0.85);
  sMat.colorNode = mix(deep, crimson, wake).mul(2.4).add(core.mul(edge.mul(wake.pow(3.0))).mul(1.6));
  sMat.opacityNode = band.mul(0.62).add(edge.mul(0.8)).mul(wake.pow(1.7)).mul(sn).mul(inArc).mul(smear).min(1.0);
  const sweep = new THREE.Mesh(new THREE.RingGeometry(SMEAR_IN * 0.9, BLADE_LEN * 1.06, 96, 2), sMat);
  sweep.position.z = -0.01;
  sweep.renderOrder = 23;
  sweep.frustumCulled = false;

  const rig = new THREE.Group();
  const arm = new THREE.Group();
  arm.add(blade);
  rig.add(sweep, arm);
  fx.add(rig);
  return { rig, arm, ext, on, flare, head, smear };
}

const ripAndTear: CinematicDef = {
  id: 'rip-and-tear',
  title: 'STRAPPA E LACERA',
  subtitle: "Doom Slayer — l'inferno ha bussato",
  owner: 'doom-slayer',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, pedestalTop, tableSlabs } = ctx;
    const sfxKey = character.vfx.sfxKey || 'mythic_rumble';

    const start = rest.position.clone().add(START_OFF);
    const crouch = rest.position.clone().add(CROUCH_OFF);
    const disc = pedestalTop.clone().setY(pedestalTop.y + 0.0045);
    const discLow = pedestalTop.clone().setY(pedestalTop.y + 0.0025);
    // the table top is a bevelled extrusion (basalt at y ≈ 0.03) with travertine inlays on top
    const ground = new THREE.Vector3(pedestalTop.x, TABLE_TOP + 0.006, pedestalTop.z);
    const cutLevel = new THREE.Vector3(pedestalTop.x, INLAY_TOP + 0.007, pedestalTop.z);
    const scorchLevel = new THREE.Vector3(pedestalTop.x, INLAY_TOP + 0.004, pedestalTop.z);
    const contact = pedestalTop.clone().setY(pedestalTop.y + 0.08);
    const lavaLight = new THREE.Vector3(pedestalTop.x, 0.45, pedestalTop.z + 0.5);
    const hellLight = new THREE.Vector3(pedestalTop.x, 0.5, pedestalTop.z + 1.1);
    // behind the slab: a hot backlight that carves its silhouette and floods the table, without burning the portrait
    const blastLight = new THREE.Vector3(pedestalTop.x, 0.8, pedestalTop.z - 1.2);
    /** Late embers spawn here: on the disc, behind the slab's plane. */
    const emberBack = new THREE.Vector3(pedestalTop.x, disc.y + 0.04, pedestalTop.z - 0.36);

    /* ── pool lights: a skip must never leave one of ours ramping (the pool runs on the global clock) ── */
    const borrowed = new Set<THREE.PointLight>();
    let ended = false;
    const light = (at: THREE.Vector3, o: LightOptions): THREE.PointLight => {
      const l = fx.light(at, o);
      borrowed.add(l);
      return l;
    };
    fx.onDispose(() => {
      if (ended) return; // natural end: everything decayed long ago, and the pool may belong to someone else now
      for (const l of borrowed) {
        gsap.killTweensOf(l);
        l.intensity = 0;
      }
    });

    /* ── persistent custom meshes (built now so their pipelines compile before the show) ── */
    const sigil = makeSigil(fx, disc.clone().setY(disc.y + 0.001), 0.88);
    const heat = uniform(0);
    const pulse = uniform(0);
    const scorchAmt = uniform(0);
    const scorchPed = makeScorch(fx, discLow, 0.9, scorchAmt, 3.1);
    const scorchTable = makeScorch(fx, scorchLevel, 2.6, scorchAmt, 7.7);
    const crackPed = makeFissure(fx, disc, heat, pulse, {
      radius: 0.9,
      rays: 8,
      width: 0.04,
      seed: 4.2,
      intensity: 3.2,
      cellR: 0.85,
      cellScale: 3.4,
      pool: 0.32,
    });
    const crackTable = makeFissure(fx, cutLevel, heat, pulse, {
      radius: 4.2,
      rays: 10,
      width: 0.08,
      seed: 9.6,
      intensity: 3.2,
      jag: 0.05,
      jagFreq: 12,
      kink: 0.5,
      knots: 7,
      char: scorchAmt,
    });

    // re-entry fire wrapped around the falling slab
    const shellMat = makeFireShell(fx);
    const shell = fx.add(new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), shellMat.material));
    shell.scale.set(SHELL_R, SHELL_LEN, SHELL_R);
    const plume = makePlume(fx);
    fx.add(plume.mesh);
    const glint = makeGlint(fx);
    fx.add(glint.mesh);
    glint.mesh.position.copy(start);
    glint.mesh.scale.setScalar(0.0001);
    const glintSpin = { a: 0 };
    for (const m of [shell, plume.mesh]) {
      m.position.copy(start);
      m.renderOrder = 22;
      m.frustumCulled = false;
    }
    // the Crucible, parked at its hilt (invisible until drawn, but rendered so its pipelines compile now)
    const crucible = makeCrucible(fx);
    crucible.rig.position.copy(rest.position).add(HILT_OFF);
    crucible.rig.quaternion.copy(fx.camera.quaternion);
    const swing = { a: A_DRAW };
    let crucibleLight: THREE.PointLight | null = null;
    const _hilt = new THREE.Vector3();
    /** The hilt follows the rising slab; the rig faces the camera; the blade turns to `swing.a`. */
    const placeCrucible = (): void => {
      slab.group.updateWorldMatrix(true, false);
      _hilt.setFromMatrixPosition(slab.group.matrixWorld).add(HILT_OFF);
      crucible.rig.position.copy(_hilt);
      crucible.rig.quaternion.copy(fx.camera.quaternion);
      crucible.arm.rotation.z = swing.a;
      crucible.head.value = swing.a - A_MID;
      if (crucibleLight) crucibleLight.position.copy(_hilt);
    };

    /* ── per-frame: the fire envelope, the plume, the burning wake and the light follow the slab ── */
    const meteorPos = start.clone();
    const _q = new THREE.Quaternion();
    const _s = new THREE.Vector3();
    const _prev = new THREE.Vector3();
    const _vel = new THREE.Vector3();
    const _ax = new THREE.Vector3();
    const _ay = new THREE.Vector3();
    const _az = new THREE.Vector3();
    const _toCam = new THREE.Vector3();
    const _basis = new THREE.Matrix4();
    const UP = new THREE.Vector3(0, 1, 0);
    /** Last travel direction: the comet head is stretched along it, its tail streaming behind. */
    const travel = crouch.clone().sub(start).normalize();
    let speed = 0;
    let following = false;
    let followLight: THREE.PointLight | null = null;

    // the burning wake: fire puffs and smoke laid down continuously along the path behind the slab
    const wake = new THREE.Vector3();
    const wakePrev = new THREE.Vector3();
    const smokeAt = new THREE.Vector3();
    const smokePrev = new THREE.Vector3();
    const puffAt = new THREE.Vector3();
    const puffOpts: BurstOptions = {
      count: 2,
      at: puffAt,
      spread: 0.2,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.5] },
      life: [0.35, 0.6],
      size: [0.5, 1.0],
      endScale: 0.3,
      color: [FLAME, '#FF9A24', GOLD_FIRE, '#FF6A0C'],
      drag: 2,
      shape: 'smoke',
      intensity: [0.55, 0.95],
      spin: [-3, 3],
    };
    const smokeOpts: BurstOptions = {
      count: 1,
      at: puffAt,
      spread: 0.25,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.3] },
      life: [0.8, 1.25],
      size: [0.45, 0.8],
      endScale: 2.8,
      color: SMOKE_LIT,
      gravity: -0.3,
      drag: 1,
      shape: 'smoke',
      blend: 'alpha',
      intensity: 0.68,
      spin: [-1, 1],
    };
    const layWake = (from: THREE.Vector3, to: THREE.Vector3, spacing: number, cap: number, o: BurstOptions): void => {
      const n = Math.min(cap, Math.max(1, Math.ceil(from.distanceTo(to) / spacing)));
      for (let i = 0; i < n; i++) {
        puffAt.lerpVectors(from, to, (i + Math.random()) / n);
        fx.burst(o);
      }
    };

    const syncMeteor = (dt: number, emit: boolean): void => {
      _prev.copy(meteorPos);
      slab.group.updateWorldMatrix(true, false);
      slab.group.matrixWorld.decompose(meteorPos, _q, _s);
      _vel.subVectors(meteorPos, _prev);
      const l = _vel.length();
      if (l > 1e-4) travel.copy(_vel).multiplyScalar(1 / l);
      if (dt > 1e-5) speed += (l / dt - speed) * Math.min(1, dt * 18);
      // bow shock: stretched along the travel axis, its front just ahead of the slab
      shell.quaternion.setFromUnitVectors(UP, travel);
      shell.position.copy(meteorPos).addScaledVector(travel, -SHELL_BACK);
      // plume: axial billboard (long axis = -travel, face turned to the camera), longer the faster it falls
      const len = Math.min(PLUME_MAX, PLUME_MIN + speed * 0.085);
      plume.mesh.position.copy(meteorPos).addScaledVector(travel, PLUME_LEAD - len * 0.5);
      _ay.copy(travel).negate();
      _toCam.subVectors(fx.camera.position, plume.mesh.position);
      _ax.crossVectors(_ay, _toCam);
      if (_ax.lengthSq() > 1e-8) {
        _ax.normalize();
        _az.crossVectors(_ax, _ay);
        _basis.makeBasis(_ax, _ay, _az);
        plume.mesh.quaternion.setFromRotationMatrix(_basis);
      }
      plume.mesh.scale.set(PLUME_W, len, 1);
      if (followLight) followLight.position.copy(meteorPos);
      // burning wake behind the slab, smoke further back
      wakePrev.copy(wake);
      wake.copy(meteorPos).addScaledVector(travel, -0.6);
      smokePrev.copy(smokeAt);
      smokeAt.copy(meteorPos).addScaledVector(travel, -1.7);
      if (emit) {
        layWake(wakePrev, wake, 0.28, 6, puffOpts);
        layWake(smokePrev, smokeAt, 0.6, 3, smokeOpts);
      }
    };
    fx.onUpdate((dt) => {
      if (following) syncMeteor(dt, true);
      if (glint.opacity.value > 0) {
        glint.mesh.quaternion.copy(fx.camera.quaternion);
        glint.mesh.rotateZ(glintSpin.a);
      }
      if (crucible.on.value > 0 || crucible.smear.value > 0) placeCrucible();
    });
    let stopTrailA: ((fade?: number) => void) | null = null;
    let stopTrailB: ((fade?: number) => void) | null = null;
    let stopSparks: (() => void) | null = null;
    let stopEmbers: (() => void) | null = null;
    let rumble: ReturnType<typeof fx.sfx> = null;

    /* ═════ BEAT 1 — hell arrives ═════ */
    tl.call(() => {
      rumble = fx.sfx(sfxKey, { volume: 0.95 });
      fx.ambience(0.06, 0.5);
      fx.key({ color: BLOOD, intensity: 0.34, angle: 0.16, duration: 0.5 });
      fx.haze(BLOOD, 0.6, 0.55);
      fx.post('saturation', 1.05, 0.5);
      fx.pedestalGlow('#B3200C', 1.6, 0.5);
      void fx.cameraTo(DREAD_A, { duration: 0.32, ease: 'power2.out' });
      stopEmbers = fx.stream({
        rate: 46,
        duration: 1.05,
        count: 0,
        at: [pedestalTop.x, TABLE_TOP + 0.2, pedestalTop.z + 0.3],
        spread: [3.4, 0.12, 2.0],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.2, 0.7] },
        life: [1.2, 2.0],
        size: [0.018, 0.04],
        color: [HELL, MOLTEN, '#FFB347', '#C2260C'],
        intensity: [2, 3.2],
        gravity: -0.5,
        drag: 0.6,
        shape: 'ember',
        hot: 0.4,
      });
    }, [], 0);

    // the sigil burns itself in and spins up like a target lock
    sigil.heat.value = 0.5;
    tl.to(sigil.draw, { value: 1, duration: 0.4, ease: 'power1.inOut' }, 0.04);
    tl.to(sigil.inten, { value: 3, duration: 0.28, ease: 'power2.out' }, 0.04);
    tl.to(sigil.inten, { value: 3.6, duration: 0.6, ease: 'power2.in' }, 0.5);
    tl.to(sigil.heat, { value: 1.0, duration: 1.0, ease: 'power1.in' }, 0.08);
    tl.to(sigil.mesh.rotation, { z: 2.6, duration: 1.04, ease: 'power2.in' }, 0.08);

    // heartbeat: lub · dub · DUB — haze, key, red under-glow on the stone, a little shake, dust off the ceiling
    const dust = (count: number): void =>
      fx.burst({
        count,
        at: [0, 4.4, -0.9],
        spread: [3.2, 0.4, 1.6],
        velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.1, 0.4] },
        life: [1.0, 1.4],
        size: [0.012, 0.028],
        color: DUST,
        gravity: 2.4,
        drag: 0.4,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.75,
      });
    tl.call(() => {
      fx.haze(BLOOD, 0.85, 0.6);
      fx.key({ intensity: 0.56, duration: 0.06 });
      fx.shake(0.12);
      fx.pedestalGlow(HELL, 2.4, 0.08);
      light(hellLight, { color: '#FF2A08', intensity: 20, attack: 0.07, duration: 0.45, distance: 9 });
      dust(36);
    }, [], T_DUB);
    tl.call(() => {
      fx.key({ intensity: 0.38, duration: 0.25 });
      fx.pedestalGlow('#B3200C', 1.6, 0.25);
    }, [], T_DUB + 0.1);
    tl.call(() => {
      fx.haze('#D8200E', 0.95, 0.8);
      fx.key({ intensity: 0.56, duration: 0.06 });
      fx.shake(0.18);
      fx.pedestalGlow(HELL, 3, 0.08);
      light(hellLight, { color: '#FF2A08', intensity: 32, attack: 0.06, duration: 0.5, distance: 10 });
      dust(48);
    }, [], T_DUB2);
    tl.call(() => fx.key({ intensity: 0.42, duration: 0.2 }), [], T_DUB2 + 0.1);

    /* ═════ BEAT 2 — the meteor ═════ */
    tl.call(() => void fx.cameraTo(LOOK_UP, { duration: LOOK_UP_DUR, ease: 'power2.inOut' }), [], T_LOOK_UP);
    // "what's that?" — a star blooms in the haze, then ignites into the meteor
    tl.to(glint.opacity, { value: 1, duration: 0.05, ease: 'power2.out' }, T_GLINT);
    tl.fromTo(glint.mesh.scale, { x: 0.3, y: 0.3, z: 1 }, { x: 2.9, y: 2.9, z: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, T_GLINT);
    tl.to(glint.mesh.scale, { x: 1.6, y: 1.6, z: 1, duration: 0.1, ease: 'power2.in' }, T_GLINT + 0.12);
    tl.to(glintSpin, { a: 0.9, duration: T_DROP + 0.1 - T_GLINT, ease: 'power1.out' }, T_GLINT);
    // it flares once more as the meteor ignites out of it, then is swallowed by the fire
    tl.to(glint.mesh.scale, { x: 3.2, y: 3.2, z: 1, duration: 0.06, ease: 'power2.out' }, T_DROP);
    tl.to(glint.opacity, { value: 0, duration: 0.14, ease: 'power2.in' }, T_DROP + 0.02);
    tl.call(() => {
      fx.burst({
        count: 14,
        at: start,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.8] },
        life: [0.2, 0.4],
        size: [0.03, 0.06],
        color: [GOLD_FIRE, WHITE_HOT],
        drag: 3,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_GLINT);

    tl.set(slab.group.position, { x: start.x, y: start.y, z: start.z }, T_DROP - 0.01);
    tl.set(
      slab.group.rotation,
      { x: rest.rotation.x + START_ROT.x, y: rest.rotation.y + START_ROT.y, z: rest.rotation.z + START_ROT.z },
      T_DROP - 0.01,
    );
    reveal(ctx, tl, T_DROP);
    tl.call(() => {
      following = true;
      speed = 0;
      syncMeteor(0, false);
      followLight = light(meteorPos, { color: FLAME, intensity: 30, attack: FALL - 0.03, duration: 0.25, distance: 10 });
      fx.burst({ count: 1, at: meteorPos, life: 0.25, size: 1.4, endScale: 1.8, color: GOLD_FIRE, shape: 'dot', intensity: 2.4 });
      // streaks start behind the case (local -z), so their hot heads never paint over the portrait
      stopTrailA = fx.trail(slab.group, { color: FLAME, width: 0.35, length: 16, intensity: 1.6, offset: [0, 0, -0.15] });
      stopTrailB = fx.trail(slab.group, { color: '#FFC060', width: 0.12, length: 14, intensity: 2.4, offset: [0, 0, -0.15] });
      stopSparks = fx.stream({
        rate: 150,
        count: 0,
        at: meteorPos,
        spread: 0.35,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.4, 2.2] },
        life: [0.25, 0.6],
        size: [0.022, 0.045],
        color: [FLAME, GOLD_FIRE, WHITE_HOT],
        gravity: 3,
        drag: 2,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.9,
        intensity: 3,
      });
    }, [], T_DROP);
    tl.to(shellMat.opacity, { value: 1, duration: 0.12, ease: 'power2.out' }, T_DROP);
    tl.to(plume.opacity, { value: 1, duration: 0.16, ease: 'power2.out' }, T_DROP);
    tl.to(slab.group.position, { x: crouch.x, y: crouch.y, z: crouch.z, duration: FALL, ease: 'power3.in' }, T_DROP);
    tl.to(
      slab.group.rotation,
      { x: rest.rotation.x + CROUCH_ROT_X, y: rest.rotation.y, z: rest.rotation.z, duration: FALL, ease: 'power2.out' },
      T_DROP,
    );

    // the camera drops with it; the whoosh comes in
    tl.call(() => void fx.cameraTo(SLAM, { duration: T_IMPACT - T_CAM_DROP, ease: 'power2.in' }), [], T_CAM_DROP);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.85, rate: 0.6 }), [], T_WHOOSH);

    // the hush: everything goes quiet and dark except the fireball
    tl.call(() => {
      rumble?.stop(0.08);
      rumble = null;
      fx.ambience(0, 0.08);
      fx.key({ intensity: 0.05, duration: 0.08 });
      fx.post('exposure', 0.82, 0.08);
      stopEmbers?.();
    }, [], T_HUSH);

    /* ═════ BEAT 3 — impact ═════ */
    tl.call(() => {
      following = false;
      // the meteor light is still at its peak: park it behind the slab so it backlights instead of burning the face
      followLight?.position.copy(blastLight).setY(blastLight.y + 0.6);
      followLight = null;
      stopSparks?.();
      // a clean cut: the streak is gone before the freeze-frame
      stopTrailA?.(0.04);
      stopTrailB?.(0.03);
      shellMat.opacity.value = 0;
      plume.opacity.value = 0;
      shell.visible = false;
      plume.mesh.visible = false;

      fx.hitStop(0.1, 0.03);
      fx.flash(WHITE_HOT, 0.5, 0.1);
      fx.shake(0.85);
      fx.fov(9);
      fx.sfx('vfx_impact', { volume: 1, rate: 0.85 });
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.9 });
      fx.sfx(sfxKey, { volume: 0.7, offset: 0.9 });
      fx.key({ color: KEY_RED, intensity: 1.5, angle: 0.36, duration: 0.04 });
      fx.post('exposure', 1.15, 0.03);
      fx.post('chroma', 0.012, 0.03);
      fx.post('saturation', 1.25, 0.05);
      light(blastLight, { color: '#FF7A30', intensity: 42, duration: 0.9, distance: 11 });
      sigil.heat.value = 2.4;
      sigil.inten.value = 4.5;
    }, [], T_IMPACT);

    // the freeze is over: the blast
    tl.call(() => {
      fx.post('exposure', 1.0, 0.45);
      fx.post('chroma', 0, 0.4);
      fx.ambience(0.12, 0.15);
      fx.haze('#B81E0A', 1.0, 1.6);
      fx.pedestalKick(22, 1.6);
      fx.pedestalGlow(HELL, 4, 0.06);
      fx.pillar(pedestalTop, { color: HELL, radius: 0.66, height: 4, duration: 0.45, intensity: 0.4, swirl: 1.4 });
      fx.shockwave(ground, { color: HELL, radius: RING_R, duration: RING_DUR, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.shockwave(disc.clone().setY(disc.y + 0.01), { color: WHITE_HOT, radius: 2.4, duration: 0.4, facing: 'y', intensity: 4, thickness: 0.12 });
      fx.shockwave(contact.clone().setY(0.75), { color: MOLTEN, radius: 3.2, duration: 0.5, facing: 'camera', intensity: 3, thickness: 0.04 });
      // molten sparks
      fx.burst({
        count: 160,
        at: contact,
        spread: [0.5, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: Math.PI * 0.55, speed: [4, 10] },
        life: [0.3, 0.7],
        size: [0.025, 0.05],
        color: [HELL, MOLTEN, '#FFD080'],
        gravity: 9,
        drag: 1.8,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.5,
      });
      // molten slag blobs arcing out
      fx.burst({
        count: 36,
        at: contact,
        spread: [0.4, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.95, speed: [3, 6] },
        life: [0.6, 1.0],
        size: [0.05, 0.09],
        color: [MOLTEN, FLAME],
        gravity: 11,
        drag: 0.6,
        shape: 'ember',
        hot: 1,
        intensity: 3.5,
      });
      // debris: travertine, basalt, brass
      fx.burst({
        count: 64,
        at: contact,
        spread: [0.6, 0.05, 0.4],
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [2.5, 6] },
        life: [0.7, 1.1],
        size: [0.05, 0.11],
        color: DEBRIS,
        gravity: 12,
        drag: 0.5,
        shape: 'shard',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 1,
      });
      // fire tongues licking up out of the crack
      fx.burst({
        count: 30,
        at: disc,
        ring: { radius: [0.15, 0.85] },
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.5, 3.5] },
        life: [0.35, 0.7],
        size: [0.25, 0.5],
        endScale: 0.3,
        color: [FLAME, MOLTEN, '#C2260C'],
        gravity: -2,
        drag: 1.5,
        shape: 'smoke',
        intensity: 1.1,
        spin: [-2, 2],
      });
      // dust ring blown off the pedestal
      fx.burst({
        count: 28,
        at: disc,
        ring: { radius: [0.9, 1.3] },
        velocity: { radial: [2, 4], dir: [0, 1, 0], cone: 0.3, speed: [0.1, 0.4] },
        life: [0.8, 1.4],
        size: [0.3, 0.6],
        endScale: 2.4,
        color: ['#7A6A5C', '#5A4A3E'],
        drag: 3,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.6,
        spin: [-1, 1],
      });
      // smoke: a few big, slow puffs billowing up on both flanks of the slab and behind it (never in front of
      // the portrait); they read against the red haze
      for (const side of [-1, 1]) {
        fx.burst({
          count: 6,
          at: [pedestalTop.x + side * 1.15, pedestalTop.y + 0.2, pedestalTop.z - 0.55],
          spread: [0.35, 0.1, 0.45],
          velocity: { dir: [side * 0.35, 1, 0], cone: 0.3, speed: [0.9, 1.7] },
          life: [1.5, 2.2],
          size: [0.9, 1.4],
          endScale: 2.4,
          color: SMOKE,
          gravity: -0.4,
          drag: 0.9,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.8,
          spin: [-0.6, 0.6],
        });
      }
      fx.burst({
        count: 5,
        at: [pedestalTop.x, pedestalTop.y + 0.3, pedestalTop.z - 1.3],
        spread: [0.7, 0.1, 0.25],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [1.4, 2.2] },
        life: [1.6, 2.2],
        size: [1.0, 1.5],
        endScale: 2.6,
        color: SMOKE,
        gravity: -0.3,
        drag: 0.9,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.78,
        spin: [-0.5, 0.5],
      });
      // every slab already on the table jumps as the blast ring reaches it, and coughs dust
      for (const s of tableSlabs) {
        const sp = s.group.position;
        const d = Math.hypot(sp.x - pedestalTop.x, sp.z - pedestalTop.z);
        const k = Math.max(0, 1 - d / 10);
        const delay = ringArrival(d);
        fx.jolt(s.group, { height: 0.12 + 0.22 * k, tilt: 0.16, duration: 0.55, delay });
        fx.burst({
          count: 10,
          at: [sp.x, TABLE_TOP + 0.1, sp.z],
          spread: [0.45, 0.02, 0.7],
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.3, 1.0] },
          life: [0.6, 1.0],
          size: [0.15, 0.32],
          endScale: 2,
          color: ['#7A6C5E', '#5A4E44'],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.45,
          delay,
        });
        fx.burst({
          count: 6,
          at: [sp.x, TABLE_TOP + 0.08, sp.z],
          spread: [0.4, 0.02, 0.6],
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1, 2.4] },
          life: [0.3, 0.55],
          size: [0.02, 0.04],
          color: [FLAME, MOLTEN],
          gravity: 6,
          drag: 1.5,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.8,
          intensity: 3,
          delay,
        });
      }
      // heat embers + slow smoke for the aftermath: the embers well up from the crack BEHIND the case (the
      // slab occludes them), so they rise past its edges and over its top but never drift across the portrait
      fx.stream({
        rate: 80,
        duration: 1.25,
        count: 0,
        at: emberBack,
        spread: [0.95, 0.03, 0.24],
        velocity: { dir: [0, 1, 0], cone: 0.26, speed: [0.4, 1.2] },
        life: [0.8, 1.5],
        size: [0.02, 0.045],
        color: [HELL, MOLTEN, '#FFB347'],
        gravity: -1,
        drag: 0.8,
        shape: 'ember',
        hot: 0.5,
        intensity: [2.2, 3.2],
      });
      for (const side of [-1, 1])
        fx.stream({
          rate: 4,
          duration: 1.1,
          count: 0,
          at: [pedestalTop.x + side * 1.05, pedestalTop.y + 0.05, pedestalTop.z - 0.6],
          spread: [0.3, 0.05, 0.4],
          velocity: { dir: [side * 0.25, 1, 0], cone: 0.25, speed: [0.45, 0.8] },
          life: [1.4, 2.0],
          size: [0.8, 1.2],
          endScale: 2.4,
          color: SMOKE,
          gravity: -0.3,
          drag: 0.8,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.75,
          spin: [-0.5, 0.5],
        });
    }, [], T_BLAST);

    // sigil burns out, cracks rip open, scorch darkens
    tl.to(sigil.inten, { value: 0, duration: 0.5, ease: 'power2.in' }, T_BLAST + 0.04);
    tl.to(sigil.heat, { value: 0.6, duration: 0.5, ease: 'power2.out' }, T_BLAST + 0.04);
    for (const m of [crackPed.mesh, crackTable.mesh, scorchPed, scorchTable]) tl.set(m.scale, { x: 1, y: 1, z: 1 }, T_BLAST);
    tl.to(crackPed.grow, { value: 1.15, duration: 0.16, ease: 'power3.out' }, T_BLAST);
    tl.to(crackTable.grow, { value: 1.12, duration: 0.5, ease: 'power2.out' }, T_BLAST + 0.03);
    tl.to(heat, { value: 1.7, duration: 0.04, ease: 'power2.out' }, T_BLAST);
    tl.to(heat, { value: 0.5, duration: T_FADE - (T_BLAST + 0.14), ease: 'power2.out' }, T_BLAST + 0.14);
    tl.to(scorchAmt, { value: 1, duration: 0.3, ease: 'power2.out' }, T_BLAST);

    // hero landing: freeze on contact, squash into the crouch, heavy rattle
    tl.to(slab.group.position, { y: crouch.y - 0.12, duration: 0.05, ease: 'power2.out' }, T_IMPACT + 0.004);
    tl.to(slab.body.scale, { x: 1.12, y: 0.85, z: 1, duration: 0.05, ease: 'power2.out' }, T_IMPACT + 0.004);
    tl.to(slab.group.position, { y: crouch.y, duration: 0.3, ease: 'power2.out' }, T_IMPACT + 0.06);
    tl.to(slab.body.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'power2.out' }, T_IMPACT + 0.06);
    rattle(ctx, tl, T_IMPACT + 0.06, 0.035, 0.3, 9);

    /* ═════ BEAT 4 — it stands up in the lava light ═════ */
    tl.call(() => {
      fx.key({ intensity: 0.72, duration: 0.8 });
      fx.ambience(0.14, 0.9);
      void fx.cameraTo(STAND, { duration: 1.05, ease: 'power2.inOut' });
    }, [], T_RISE - 0.1);
    tl.to(slab.group.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: 0.58, ease: 'power3.inOut' }, T_RISE);
    tl.to(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: 0.58, ease: 'power3.inOut' }, T_RISE);

    // the crack breathes: three heartbeats of lava light
    LAVA_BEATS.forEach((t, i) => {
      const k = 1 - i * 0.18;
      tl.to(pulse, { value: 0.75 * k, duration: 0.12, ease: 'power2.out' }, t);
      tl.to(pulse, { value: 0, duration: 0.28, ease: 'power2.in' }, t + 0.12);
      tl.call(() => {
        light(lavaLight, { color: HELL, intensity: 14 * k, attack: 0.12, duration: 0.3, distance: 5 });
        fx.haze(HELL, 0.9 * k, 0.5);
        fx.pedestalGlow(HELL, 3.4 * k, 0.12);
        const lavaEmbers: BurstOptions = {
          count: 18,
          at: disc,
          ring: { radius: [0.1, 0.8] },
          velocity: { dir: [0, 1, 0], cone: 0.3, speed: [1.2, 2.6] },
          // the second beat's embers burn out before the final read of the portrait
          life: i === 1 ? [0.3, 0.5] : [0.4, 0.8],
          size: [0.025, 0.05],
          color: [MOLTEN, WHITE_HOT],
          gravity: -0.6,
          drag: 1.2,
          shape: 'ember',
          hot: 0.8,
          intensity: 3,
        };
        // the last heartbeat lands in the final read: its embers well up behind the case, along its flanks
        if (i === 2)
          fx.burst({ ...lavaEmbers, at: emberBack, ring: undefined, spread: [0.9, 0.03, 0.2], velocity: { dir: [0, 1, 0], cone: 0.2, speed: [1.2, 2.6] } });
        else fx.burst(lavaEmbers);
      }, [], t);
      tl.call(() => fx.pedestalGlow('#B3200C', 2, 0.28), [], t + 0.12);
    });

    /* ═════ BEAT 4b — the Crucible: drawn while standing, one cut over the top, snapped back ═════ */
    tl.call(() => {
      placeCrucible();
      fx.sfx('mythic_sword_draw', { volume: 0.8, rate: 0.72 });
      crucibleLight = light(_hilt, { color: CRUCIBLE, intensity: 16, attack: 0.08, duration: 0.5, distance: 5 });
      fx.burst({
        count: 22,
        at: _hilt,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.5, 3.5] },
        life: [0.2, 0.4],
        size: [0.02, 0.04],
        color: [CRUCIBLE, WHITE_HOT],
        drag: 2.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_CRUCIBLE);
    tl.set(crucible.on, { value: 1 }, T_CRUCIBLE);
    tl.fromTo(crucible.ext, { value: 0 }, { value: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, T_CRUCIBLE);
    tl.fromTo(crucible.flare, { value: 2.2 }, { value: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_CRUCIBLE);
    // wind back, then the cut: a whip over the top of the case (it passes behind it), right to left
    tl.to(swing, { a: A_WIND, duration: 0.12, ease: 'power2.inOut' }, T_SWING - 0.12);
    tl.set(crucible.smear, { value: 1 }, T_SWING);
    tl.to(swing, { a: A_CUT, duration: SWING_DUR, ease: 'power3.out' }, T_SWING);
    tl.to(crucible.flare, { value: 1.7, duration: 0.05, ease: 'power2.out' }, T_SWING);
    tl.to(crucible.flare, { value: 1, duration: 0.2, ease: 'power2.in' }, T_SWING + 0.06);
    tl.to(crucible.smear, { value: 0, duration: 0.22, ease: 'power2.in' }, T_SWING + SWING_DUR * 0.6);
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.85, rate: 0.78 });
      fx.shake(0.1);
    }, [], T_SWING);
    // the point bites the pedestal on the far side: a spray of crimson and molten sparks
    tl.call(() => {
      placeCrucible();
      crucible.arm.updateWorldMatrix(true, false);
      const tip = new THREE.Vector3(0, BLADE_LEN * 0.94, 0).applyMatrix4(crucible.arm.matrixWorld);
      light(tip, { color: CRUCIBLE, intensity: 14, duration: 0.3, distance: 4 });
      fx.shake(0.14);
      fx.burst({
        count: 40,
        at: tip,
        spread: 0.06,
        velocity: { dir: [-0.6, 1, 0.2], cone: 0.9, speed: [2, 5] },
        life: [0.25, 0.5],
        size: [0.02, 0.045],
        color: [CRUCIBLE, MOLTEN, WHITE_HOT],
        gravity: 8,
        drag: 1.8,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.2,
      });
    }, [], T_SWING + SWING_DUR * 0.7);
    // the blade snaps back into the hilt
    tl.to(crucible.ext, { value: 0, duration: 0.1, ease: 'power2.in' }, T_RETRACT);
    tl.set(crucible.on, { value: 0 }, T_RETRACT + 0.1);
    tl.call(() => {
      crucibleLight = null;
      fx.burst({
        count: 10,
        at: _hilt,
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.6, 1.6] },
        life: [0.15, 0.3],
        size: [0.02, 0.035],
        color: [CRUCIBLE, WHITE_HOT],
        drag: 3,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 2.6,
      });
    }, [], T_RETRACT + 0.1);

    // locked at rest: the armour-green aura peels off the case (gone before the final read)
    tl.call(() => {
      ctx.slab.pulse(3.6, 0.8);
      const g = fx.ghost(slab, { color: ARMOUR_GLOW, opacity: 0.85, intensity: 2.2, portrait: 0, duration: 0.4 });
      fx.tween(g.object.scale, { x: 1.2, y: 1.13, z: 1, duration: 0.34, ease: 'power2.out' });
      fx.tween(g.opacity, { value: 0, duration: 0.3, ease: 'power2.in' });
      fx.shockwave(disc.clone().setY(disc.y + 0.01), { color: ARMOUR_GLOW, radius: 1.5, duration: 0.4, facing: 'y', intensity: 1.6, thickness: 0.06 });
    }, [], T_STAND);

    // the lava cools after the cut (the director disposes the scope 1.6 s after the end)
    tl.call(() => {
      fx.tween(heat, { value: 0, duration: 1.1, ease: 'power2.in' });
      fx.tween(scorchAmt, { value: 0, duration: 1.2, ease: 'power2.in' });
    }, [], T_FADE);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.call(() => {
      ended = true;
    }, [], T_END);
  },
};

export default ripAndTear;
