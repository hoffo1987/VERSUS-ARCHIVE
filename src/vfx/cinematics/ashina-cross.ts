import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  sin,
  cos,
  exp,
  atan,
  clamp,
  fract,
  mix,
  length,
  smoothstep,
  step,
  time,
  attribute,
  positionLocal,
  vertexStage,
  mx_noise_float,
  texture,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { Slab } from '../../engine/SlabFactory';
import type { FxScope } from '../VFXManager';
import { PEDESTAL } from '../../engine/layout';
import { reveal, enterFrom, settle, rattle, slabPoint, mixHex } from '../choreo';

/**
 * CROCE DI ASHINA — Isshin, il Santo della Spada (Sekiro: Shadows Die Twice).
 * ~2.63 s timeline (+0.45 s director prelude, + ~0.18 s of hit-stop).
 *
 * The vault becomes the susuki field below Ashina Castle at dusk: a low sun behind the pedestal, a sky of
 * amber, crimson and indigo, and ~2 000 instanced pampas blades (tussocks of arching leaves + feathery plumes
 * that catch the backlight) grown out of the basalt in a wave from the pedestal. Isshin is a dark silhouette
 * standing waist-deep in the grass until the very end.
 *
 *  0.00  DUSK. The sky fades in, the field grows outward, a gust runs across it left to right (bending band),
 *        pampas fluff and sun motes drift downwind. Low camera in the grass. The slab stands up out of it,
 *        dimmed to a silhouette against the setting sun.
 *  0.30  Koiguchi: a thumb pushes the tsuba (click + glint at the hip). The wind dies. Silence.
 *  0.44  The draw (Isshin's sword-draw SFX) — the camera creeps in to chest height.
 *  0.50  BEAT 1 · ASHINA CROSS. Two instantaneous cuts, 60 ms apart, write a huge calligraphic X of red-white
 *        light (dry-brush strokes: pressed at the start, frayed at the flick), sparks spat sideways, dutch snaps,
 *        a micro hit-stop. The X hangs, cooling from white to blood red; the field holds perfectly still.
 *  0.76  The cut lands late: the X flares and blows apart into a pressure wave that runs through the grass to
 *        the edges of the table (blades whip outward as the front passes, fluff and straw are torn off band by
 *        band, the placed slabs tick as it reaches them).
 *  0.92  危 — Sekiro's perilous-attack kanji flashes red over his head (edge glow, ominous chime).
 *  1.04  BEAT 2 · Jumonji spear sweep: a 250° crescent of steel and amber skims the field at hip height around
 *        the pedestal, the grass is combed tangentially and mown (straw, plumes, sparks along the arc), the
 *        silhouette whirls once with it; whip-pan to a lateral wide.
 *  1.31  Three matchlock shots (right into the grass, one whizzing past the lens, left into the grass): muzzle
 *        stars, sparks, tracer streaks, smoke puffs hanging in the dusk light, the grass flaring around the
 *        muzzle, impact sprays of straw and dust, recoil on every shot.
 *  1.54  BEAT 3 · The storm: the sky turns violet-black, rain, the wind rises the other way. Low heroic angle.
 *  1.61  The blade is raised overhead; violet arcs start crawling on it.
 *  1.78  Lightning strikes the blade (double bolt from the sky, sky + field flicker violet, hit-stop, thunder).
 *  1.93  The charged blade is swung down (red-violet arc): the strike hits the ground and the grass flattens in an
 *        expanding ring, violet fissures on the pedestal, ground lightning runs out through the field, crane up
 *        to a high reveal — and the slab is finally lit, crackling with red-violet lightning around its frame.
 *  2.08  The storm passes: lights return, a last glimpse of dusk, the wind comes back.
 *  2.16  The field sinks back into the basalt, the sky fades; the portrait reads clean from 2.28.
 *  2.42  Settle at rest (timeline ends at 2.63).
 */

type FU = THREE.UniformNode<'float', number>;

const TAU = Math.PI * 2;
const PX = PEDESTAL.x;
const PZ = PEDESTAL.z;

/* ── palette: dusk amber, blood red, steel (roster), violet lightning ─────── */
const AMBER = '#EE9440';
const AMBER_HOT = '#FFC680';
const DUSK_RED = '#8C2A1E';
const DUSK_HAZE = '#5C2C22';
const BLOOD = '#B5121E';
const BLOOD_HOT = '#FF4B3E';
const CROSS_HOT = '#FFF1E6';
const PERIL_RED = '#E0141E';
const VIOLET = '#8C58FF';
const VIOLET_HOT = '#DCCDFF';
const STORM_HAZE = '#1D1630';
const STRAW = '#B39463';
const STRAW_DARK = '#6E5A3A';
const FLUFF = '#EADBC0';
const FLUFF_DIM = '#C7B08C';
const SMOKE = '#6E655B';
const DUST = '#8C8173';
const RAIN = '#B8AEDC';
const RAIN_DIM = '#857CA8';

/* ── camera ──────────────────────────────────────────────────────────────── */
/** Lying in the grass, the slab against the low sun. */
const FIELD: CameraPose = { position: [-1.35, 0.9, 4.35], target: [0.05, 1.15, -0.55], fov: 40 };
/** Creeping in for the draw, chest height. */
const DRAW: CameraPose = { position: [-0.3, 1.22, 3.5], target: [0, 1.4, -0.55], fov: 38 };
/** Lateral wide for the spear sweep. */
const SPEAR: CameraPose = { position: [2.8, 1.6, 3.45], target: [-0.15, 1.0, -0.55], fov: 46 };
/** Down the barrel (looking down a little so the impacts in the grass stay in frame). */
const GUNS: CameraPose = { position: [0.55, 1.75, 3.9], target: [0.2, 1.12, -0.55], fov: 42 };
/** Low heroic angle on the raised blade and the storm. */
const STORM: CameraPose = { position: [-0.25, 0.95, 4.0], target: [0.05, 2.15, -0.55], fov: 48 };
/** High reveal: looks down on the slab by ~16°, so the glass mirrors the dark table and the portrait reads. */
const REVEAL: CameraPose = { position: [0, 2.7, 4.35], target: [0, 1.32, -0.55], fov: 37 };
const DRAW_POS = new THREE.Vector3(...DRAW.position);

/* ── beats (timeline seconds; the director's prelude comes before 0) ─────── */
const T_STAND = 0.06;
const T_KOI = 0.3;
const T_DRAW = 0.44;
const T_CUT1 = 0.5;
const T_CUT2 = 0.56;
const T_WAVE = 0.76;
const T_PERIL = 0.92;
const T_SPEAR = 1.04;
const SPEAR_DUR = 0.24;
const T_STORM = 1.54;
const T_RAISE = 1.61;
const T_STRIKE = 1.78;
const T_SWING = 1.93;
const T_CALM = 2.08;
const T_SINK = 2.16;
const T_CLEAN = 2.56;
const T_SETTLE = 2.42;

/* ── the delayed slash wave (expansion law shared by the grass, the ring, the torn fluff and the jolts) ── */
const WAVE_R0 = 1.5;
const WAVE_R1 = 10;
const WAVE_DUR = 0.72;
/** Seconds for the (quadratic ease-out) wave front to reach radius r. */
const waveArrival = (r: number): number => WAVE_DUR * (1 - Math.sqrt(Math.max(0, 1 - (r - WAVE_R0) / (WAVE_R1 - WAVE_R0))));
/* ── the final flatten ring (expo ease-out) ── */
const FLAT_R0 = 1.3;
const FLAT_R1 = 11;
const FLAT_DUR = 0.6;
const flatArrival = (r: number): number => (FLAT_DUR * -Math.log2(Math.max(1e-3, 1 - (r - FLAT_R0) / (FLAT_R1 - FLAT_R0)))) / 10;

/* ── the spear sweep: angle φ maps to world (cos φ, −sin φ) around the pedestal ── */
const ARC_R = 2.35;
const ARC_Y = 0.82;
const ARC_TRAIL = 2.3;
const PHI0 = 2.6;
const PHI1 = PHI0 + 4.4;
const quadInOut = (k: number): number => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

/* ── the X ── */
const CROSS_SIZE = 4.6;
const CROSS_HALF = 2.0;
const CROSS_W = 0.12;
const CROSS_ANG = 0.72;
const CX = Math.cos(CROSS_ANG);
const CY = Math.sin(CROSS_ANG);

/* ── the raised blade ── */
const BLADE_LEN = 1.6;

/* ── matchlock ── */
const MUZZLE = [0.6, 0.1] as const;
const TRACER_SPEED = 38;
interface ShotSpec {
  t: number;
  /** Impact in the grass (world), or null: whizzes past the lens. */
  ground: readonly [number, number, number] | null;
  rate: number;
}
const SHOTS: readonly ShotSpec[] = [
  { t: 1.31, ground: [1.6, 0.06, 0.55], rate: 1.9 },
  { t: 1.41, ground: null, rate: 1.78 },
  { t: 1.51, ground: [-1.35, 0.06, 0.35], rate: 1.86 },
];

/** Sky + field flicker after the strike: [dt, level]. */
const FLICKER: readonly (readonly [number, number])[] = [
  [0, 1.6],
  [0.04, 0.35],
  [0.07, 1.2],
  [0.11, 0.25],
  [0.16, 0.6],
  [0.24, 0],
];
const SPARK_T = [1.96, 2.02, 2.08, 2.15, 2.22, 2.3] as const;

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

/* ══════════════════════════════════════════════════════════════════════════
   The susuki field — one merged mesh of bent ribbons, all motion in the vertex stage.
   Each blade is a strip (rows along its height) whose shape is an arc: a root tilt α plus a
   uniform curvature κ (α + κ = the total bend β), so a gentle sway is a curve and a blast lays
   it flat. The bend vector sums: rest lean, wind + gust band, the radial slash wave, the
   tangential spear comb and the final flatten ring.
   ══════════════════════════════════════════════════════════════════════════ */
const ROWS = [0, 0.17, 0.33, 0.48, 0.6, 0.71, 0.81, 0.9, 1] as const;
const WIND_X = 0.94;
const WIND_Z = 0.34;
const CLUMPS_CORE = 165;
const CLUMPS_WIDE = 45;

interface BladeSpec {
  x: number;
  z: number;
  h: number;
  w: number;
  yaw: number;
  phase: number;
  lean: number;
  plume: number;
  ldx: number;
  ldz: number;
  seed: number;
}

function layoutField(tableSlabs: readonly Slab[]): BladeSpec[] {
  const out: BladeSpec[] = [];
  const blocked = (x: number, z: number): boolean => {
    if (Math.hypot(x - PX, z - PZ) < 1.72) return true;
    for (const s of tableSlabs) {
      const p = s.group.position;
      if (Math.abs(x - p.x) < 0.72 && Math.abs(z - p.z) < 0.98) return true;
    }
    return false;
  };
  const total = CLUMPS_CORE + CLUMPS_WIDE;
  let made = 0;
  let guard = 0;
  while (made < total && guard++ < total * 8) {
    const wide = made >= CLUMPS_CORE;
    const cx = (Math.random() * 2 - 1) * (wide ? 8.2 : 5.4);
    const cz = -3.3 + Math.random() * 6.1;
    if (blocked(cx, cz)) continue;
    made++;
    // the sight line in front of the pedestal stays low (the silhouette reads over it); far clumps a touch taller
    const corridor = Math.abs(cx) < 1.25 && cz > 0.6 ? 0.55 : 1;
    const tall = (cz < -1.6 ? 1.12 : 1) * corridor;
    const leaves = 6 + Math.floor(Math.random() * 5);
    const plumes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < leaves + plumes; i++) {
      const isPlume = i >= leaves;
      const a = Math.random() * TAU;
      const rr = Math.random() * (isPlume ? 0.06 : 0.1);
      const x = cx + Math.cos(a) * rr;
      const z = cz + Math.sin(a) * rr;
      if (isPlume) {
        // plumes lean downwind, a little each their own way
        const la = Math.atan2(WIND_Z, WIND_X) + (Math.random() - 0.5) * 1.3;
        out.push({
          x,
          z,
          h: (0.72 + Math.random() * 0.4) * tall,
          w: 0.04 + Math.random() * 0.012,
          yaw: Math.random() * TAU,
          phase: Math.random() * TAU,
          lean: 0.08 + Math.random() * 0.24,
          plume: 1,
          ldx: Math.cos(la),
          ldz: Math.sin(la),
          seed: Math.random(),
        });
      } else {
        // leaves arch outward from the tussock, bending across their flat side
        out.push({
          x,
          z,
          h: (0.28 + Math.random() * 0.32) * tall,
          w: 0.03 + Math.random() * 0.015,
          yaw: a + Math.PI / 2,
          phase: Math.random() * TAU,
          lean: 0.5 + Math.random() * 0.7,
          plume: 0,
          ldx: Math.cos(a),
          ldz: Math.sin(a),
          seed: Math.random(),
        });
      }
    }
  }
  return out;
}

function makeGrass(fx: FxScope, tableSlabs: readonly Slab[]) {
  const blades = layoutField(tableSlabs);
  const nb = blades.length;
  const rows = ROWS.length;
  const nv = nb * rows * 2;
  const pos = new Float32Array(nv * 3);
  const uvs = new Float32Array(nv * 2);
  const aRoot = new Float32Array(nv * 4);
  const aDyn = new Float32Array(nv * 4);
  const aDir = new Float32Array(nv * 4);
  const idx = new Uint32Array(nb * (rows - 1) * 6);
  let v = 0;
  let k = 0;
  for (const b of blades) {
    const base = v;
    const dist = Math.hypot(b.x - PX, b.z - PZ);
    for (let r = 0; r < rows; r++) {
      const s = ROWS[r]!;
      for (let side = 0; side < 2; side++) {
        pos[v * 3] = side - 0.5;
        pos[v * 3 + 1] = s;
        pos[v * 3 + 2] = 0;
        uvs[v * 2] = side;
        uvs[v * 2 + 1] = s;
        const o = v * 4;
        aRoot[o] = b.x;
        aRoot[o + 1] = b.z;
        aRoot[o + 2] = b.h;
        aRoot[o + 3] = b.w;
        aDyn[o] = b.yaw;
        aDyn[o + 1] = b.phase;
        aDyn[o + 2] = b.lean;
        aDyn[o + 3] = b.plume;
        aDir[o] = b.ldx;
        aDir[o + 1] = b.ldz;
        aDir[o + 2] = dist;
        aDir[o + 3] = b.seed;
        v++;
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      const a0 = base + r * 2;
      idx[k++] = a0;
      idx[k++] = a0 + 1;
      idx[k++] = a0 + 2;
      idx[k++] = a0 + 1;
      idx[k++] = a0 + 3;
      idx[k++] = a0 + 2;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aRoot', new THREE.BufferAttribute(aRoot, 4));
  geo.setAttribute('aDyn', new THREE.BufferAttribute(aDyn, 4));
  geo.setAttribute('aDir', new THREE.BufferAttribute(aDir, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));

  /* ── controls ── */
  const clock = uniform(0);
  const grow = uniform(0);
  const sink = uniform(0);
  const wind = uniform(0.2);
  const gustX = uniform(-14);
  const gustAmp = uniform(0);
  const waveR = uniform(0);
  const waveAmp = uniform(0);
  const spearAng = uniform(PHI0);
  const spearAmp = uniform(0);
  const flatR = uniform(0);
  const flatAmt = uniform(0);
  const light = uniform(0.55);
  const rim = uniform(0.75);
  const flash = uniform(0);
  const hotAmt = uniform(0);
  const hotPos = uniform(new THREE.Vector3(0, -50, 0));
  const rootC = uniform(new THREE.Color('#17130C'));
  const midC = uniform(new THREE.Color('#4B3F26'));
  const tipC = uniform(new THREE.Color('#8E7546'));
  const plumeC = uniform(new THREE.Color('#D0AE8C'));
  const rimC = uniform(new THREE.Color(AMBER));
  const hazeC = uniform(new THREE.Color(DUSK_HAZE));
  const flashC = uniform(new THREE.Color(VIOLET_HOT));
  const hotC = uniform(new THREE.Color(AMBER_HOT));

  /* ── vertex stage: build the bent ribbon in world space ── */
  const R = attribute<'vec4'>('aRoot', 'vec4'); // root x, root z, height, width
  const D = attribute<'vec4'>('aDyn', 'vec4'); // strip yaw, sway phase, rest lean, plume
  const E = attribute<'vec4'>('aDir', 'vec4'); // lean dir x, lean dir z, distance to pedestal, seed
  const across = positionLocal.x;
  const s = positionLocal.y;
  const dist = E.z;
  const plume = D.w;

  // grows out of the basalt as the front (distance from the pedestal, jittered) passes; sinks back at the end
  const gl = clamp(grow.sub(dist).sub(E.w.mul(0.6)).mul(1.15), 0.0, 1.0);
  const g = gl.mul(gl).mul(float(3).sub(gl.mul(2)));
  const h = R.z.mul(g).mul(float(1).sub(sink));
  const radial = vec2(R.x.sub(PX), R.y.sub(PZ)).div(dist.max(0.001));

  const sway = sin(clock.mul(2.3).add(D.y).add(R.x.mul(0.75)).add(R.y.mul(0.4))).mul(0.5).add(0.5);
  const gd = R.x.sub(gustX);
  const windK = wind.mul(sway).mul(plume.mul(0.8).add(0.55)).add(exp(gd.mul(gd).mul(-0.6)).mul(gustAmp));
  // the delayed slash wave: a hard outward whip at the front, a slowly recovering wake behind it
  const dw = dist.sub(waveR);
  const waveK = exp(dw.mul(dw).mul(-2.4))
    .mul(1.3)
    .add(clamp(dw.div(2.6).add(1.0), 0.0, 1.0).mul(step(dw, 0.0)).mul(0.3))
    .mul(waveAmp);
  // the spear combs the grass along its sweep (tangent of increasing φ = (radial.z, −radial.x))
  const ang = atan(radial.y.negate(), radial.x);
  const dA = fract(ang.sub(spearAng).div(TAU).add(0.5)).sub(0.5).mul(TAU);
  const spearK = exp(dA.mul(dA).mul(-4.0)).mul(smoothstep(4.2, 2.0, dist)).mul(spearAmp);
  // the lightning strike lays everything inside the ring flat
  const flatK = smoothstep(flatR.add(0.15), flatR.sub(0.7), dist).mul(flatAmt).mul(1.62);

  const V = vec2(E.x, E.y)
    .mul(D.z)
    .add(vec2(WIND_X, WIND_Z).mul(windK))
    .add(radial.mul(waveK.add(flatK)))
    .add(vec2(radial.y, radial.x.negate()).mul(spearK));
  const vl = length(V);
  const beta = vl.min(1.6);
  const bdir = V.div(vl.max(0.0001));
  // small bends curve the blade, big ones tilt it at the root (so a blast lays it down instead of curling it)
  const alpha0 = beta.mul(smoothstep(0.5, 1.5, beta).mul(0.58).add(0.12));
  const kap = beta.sub(alpha0).max(0.001);
  const a1 = alpha0.add(kap.mul(s));
  const horiz = h.mul(cos(alpha0).sub(cos(a1))).div(kap);
  const vert = h.mul(sin(a1).sub(sin(alpha0))).div(kap);

  // leaf: tapering ribbon · plume: thin stem, then a feathery panicle
  const leafProfile = float(1).sub(s).max(0.0).pow(0.7).mul(0.95).add(0.05);
  const pS = clamp(s.sub(0.55).div(0.45), 0.0, 1.0);
  const plumeProfile = mix(float(0.3), sin(pS.mul(Math.PI)).max(0.0).pow(0.65).mul(2.3).add(0.1), step(0.55, s));
  const wS = R.w.mul(mix(leafProfile, plumeProfile, plume)).mul(g.mul(4.0).min(1.0));
  const side = vec2(cos(D.x), sin(D.x));
  const wp = vec3(
    R.x.add(bdir.x.mul(horiz)).add(side.x.mul(across).mul(wS)),
    vert.add(0.004),
    R.y.add(bdir.y.mul(horiz)).add(side.y.mul(across).mul(wS)),
  );

  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false, transparent: false, depthWrite: true }));
  mat.alphaTest = 0.4;
  mat.positionNode = wp;

  /* ── fragment: backlit dusk grass, frayed plumes, lightning flashes, local muzzle glow ── */
  const fu = uv();
  const ax = abs(fu.x.sub(0.5)).mul(2.0);
  const sv = fu.y;
  const plumeMask = step(0.56, sv).mul(plume);
  const fil = mx_noise_float(vec3(fu.x.mul(6.0), sv.mul(38.0), E.w.mul(13.0)));
  const leafA = smoothstep(1.0, 0.72, ax);
  const plumeA = smoothstep(0.95, 0.35, ax.add(fil.mul(0.5)));
  mat.opacityNode = mix(leafA, plumeA, plumeMask);
  const leafCol = mix(mix(rootC, midC, smoothstep(0.0, 0.45, sv)), tipC, smoothstep(0.45, 1.0, sv));
  const baseCol = mix(leafCol, plumeC, plumeMask);
  const rimTerm = sv.pow(1.7).mul(plume.mul(0.55).add(0.35)).add(plumeMask.mul(0.55));
  const wpv = vertexStage(wp);
  const hd = length(wpv.sub(hotPos));
  const hot = exp(hd.mul(hd).mul(-1.1)).mul(hotAmt);
  const haze = smoothstep(-0.8, -3.4, wpv.z).mul(0.5);
  const lit = baseCol
    .mul(light)
    .add(rimC.mul(rim).mul(rimTerm))
    .add(flashC.mul(flash).mul(sv.mul(0.75).add(0.25)))
    .add(hotC.mul(hot).mul(sv.mul(0.8).add(0.3)));
  mat.colorNode = mix(lit, hazeC, haze);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  fx.add(mesh);
  return { mesh, clock, grow, sink, wind, gustX, gustAmp, waveR, waveAmp, spearAng, spearAmp, flatR, flatAmt, light, rim, flash, hotAmt, hotPos, rimC, hazeC, hotC };
}

/* ── the dusk sky: a far backdrop plane (amber horizon, crimson, indigo; a low sun; cloud streaks; storm) ── */
const SKY_Z = -8;
const SKY_W = 44;
const SKY_H = 20;
const SKY_Y = 3.5;
const HORIZON_V = (0 - (SKY_Y - SKY_H / 2)) / SKY_H;
const SUN_U = (3.4 + SKY_W / 2) / SKY_W;
const SUN_V = (0.85 - (SKY_Y - SKY_H / 2)) / SKY_H;

function makeSky(fx: FxScope, clock: FU) {
  const opacity = uniform(0);
  const storm = uniform(0);
  const flash = uniform(0);
  const horizonC = uniform(new THREE.Color('#F0A050'));
  const midC = uniform(new THREE.Color('#8E2A1C'));
  const topC = uniform(new THREE.Color('#1C1330'));
  const sunC = uniform(new THREE.Color('#FFD7A0'));
  const stormC = uniform(new THREE.Color('#120D1F'));
  const boltC = uniform(new THREE.Color(VIOLET_HOT));
  const landC = uniform(new THREE.Color('#0A0809'));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const q = uv();
  const hy = q.y.sub(HORIZON_V);
  const grad = mix(mix(horizonC, midC, smoothstep(0.0, 0.09, hy)), topC, smoothstep(0.05, 0.36, hy));
  const sr = length(q.sub(vec2(SUN_U, SUN_V)).mul(vec2(SKY_W, SKY_H)));
  const disc = smoothstep(0.95, 0.86, sr);
  const glow = exp(sr.mul(-0.42)).mul(0.85);
  const n = mx_noise_float(vec3(q.x.mul(5.5).add(clock.mul(0.05)), q.y.mul(24.0), 2.7)).mul(0.5).add(0.5);
  const cloud = smoothstep(0.5, 0.8, n).mul(smoothstep(0.015, 0.08, hy)).mul(smoothstep(0.4, 0.14, hy));
  const dusk = grad.add(sunC.mul(disc.mul(2.4).add(glow))).mul(float(1).sub(cloud.mul(0.7)));
  const stormy = stormC.mul(1.0).add(boltC.mul(flash).mul(n.mul(0.9).add(0.3)));
  mat.colorNode = mix(mix(dusk, stormy, storm), landC, smoothstep(0.0, -0.035, hy));
  const edge = smoothstep(0.0, 0.12, q.x).mul(smoothstep(1.0, 0.88, q.x)).mul(smoothstep(1.0, 0.8, q.y));
  mat.opacityNode = opacity.mul(edge);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SKY_W, SKY_H), mat);
  mesh.position.set(0, SKY_Y, SKY_Z);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, opacity, storm, flash };
}

/* ── ASHINA CROSS: two calligraphic dry-brush strokes of red-white light in one shader ─────── */
function makeCross(fx: FxScope) {
  const d1 = uniform(0);
  const d2 = uniform(0);
  const inten = uniform(0);
  const heat = uniform(1);
  const spread = uniform(1);
  const redC = uniform(new THREE.Color(BLOOD));
  const hotC = uniform(new THREE.Color(CROSS_HOT));
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(CROSS_SIZE);
  const stroke = (cx: number, cy: number, draw: FU, seed: number) => {
    const along = p.x.mul(cx).add(p.y.mul(cy)).div(CROSS_HALF);
    const acr = p.x.mul(-cy).add(p.y.mul(cx));
    const k = along.mul(0.5).add(0.5);
    const env = clamp(float(1).sub(along.mul(along)), 0.0, 1.0).pow(0.5);
    // pressed hard at the start, a thin frayed flick at the end
    const w = env.mul(float(1.2).sub(k.mul(0.85))).mul(CROSS_W).mul(spread).max(0.0006);
    const a = abs(acr).div(w);
    const bristle = mx_noise_float(vec3(along.mul(2.0), a.mul(3.2), seed)).mul(0.5).add(0.5);
    const dryEdge = k.mul(0.7).sub(0.25);
    const dry = smoothstep(dryEdge, dryEdge.add(0.3), bristle);
    const body = smoothstep(1.0, 0.6, a).mul(dry);
    const head = smoothstep(0.06, 0.0, abs(k.sub(draw))).mul(smoothstep(2.0, 0.0, a));
    const core = smoothstep(0.4, 0.0, a).mul(heat).add(head);
    const halo = exp(a.mul(-1.3)).mul(0.3);
    const drawn = smoothstep(draw, draw.sub(0.05), k).mul(step(abs(along), 1.0));
    return { body: body.mul(drawn), core: core.mul(drawn), halo: halo.mul(drawn) };
  };
  // stroke 1: upper-left → lower-right · stroke 2: upper-right → lower-left
  const s1 = stroke(CX, -CY, d1, 1.7);
  const s2 = stroke(-CX, -CY, d2, 5.3);
  const body = s1.body.add(s2.body);
  const core = s1.core.add(s2.core);
  const halo = s1.halo.add(s2.halo);
  mat.colorNode = redC.mul(body.mul(1.5).add(halo)).add(hotC.mul(core.mul(1.6))).mul(inten);
  mat.opacityNode = body.add(core).add(halo).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CROSS_SIZE, CROSS_SIZE), mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, d1, d2, inten, heat, spread };
}

/* ── the jumonji spear sweep: a horizontal crescent around the pedestal, drawn up to `head` ─── */
function makeSweep(fx: FxScope, pale: string) {
  const head = uniform(PHI0);
  const start = uniform(PHI0);
  const inten = uniform(0);
  const coreC = uniform(new THREE.Color(pale));
  const edgeC = uniform(new THREE.Color(AMBER));
  const deepC = uniform(new THREE.Color(BLOOD));
  const size = (ARC_R + 0.6) * 2;
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(size);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const behind = fract(head.sub(ang).div(TAU)).mul(TAU);
  const span = head.sub(start).max(0.0).min(ARC_TRAIL);
  const k = clamp(behind.div(span.max(0.001)), 0.0, 1.0);
  const vis = step(behind, span);
  const wB = float(1).sub(k).pow(0.6).mul(0.3).add(0.02);
  const d = r.sub(ARC_R);
  const body = smoothstep(wB, 0.0, abs(d));
  // the cutting edge rides the outer rim of the crescent
  const edge = smoothstep(wB.mul(0.22), 0.0, abs(d.sub(wB.mul(0.55))));
  const fall = float(1).sub(k).pow(1.4);
  const headFlare = smoothstep(0.1, 0.0, behind).mul(smoothstep(0.45, 0.0, abs(d))).mul(1.4);
  mat.colorNode = edgeC
    .mul(body.mul(fall))
    .add(deepC.mul(body.mul(k).mul(fall).mul(0.8)))
    .add(coreC.mul(edge.mul(fall).add(headFlare)))
    .mul(inten);
  mat.opacityNode = body.mul(fall).mul(0.8).add(edge.mul(fall)).add(headFlare).mul(vis).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(PX, ARC_Y, PZ);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, head, start, inten };
}

/* ── the raised blade: a cylindrically billboarded steel streak that takes the lightning ────── */
function makeBlade(fx: FxScope, pale: string) {
  const inten = uniform(0);
  const charge = uniform(0);
  const steelC = uniform(new THREE.Color(pale));
  const voltC = uniform(new THREE.Color(VIOLET));
  const hotC = uniform(new THREE.Color(VIOLET_HOT));
  const mat = additiveMat(fx);
  const u = uv().x;
  const v = uv().y;
  const prof = mix(float(1), float(0.05), smoothstep(0.8, 1.0, v));
  const a = abs(u.sub(0.5)).mul(2.0).div(prof);
  const core = smoothstep(0.16, 0.0, a);
  const glow = exp(a.mul(-3.0)).mul(0.45);
  const n = mx_noise_float(vec3(v.mul(14.0), u.mul(3.0), time.mul(26.0)));
  const arcs = smoothstep(0.35, 0.75, n).mul(smoothstep(1.0, 0.15, a)).mul(charge);
  mat.colorNode = steelC
    .mul(core.mul(1.4).add(glow.mul(float(1).sub(charge))))
    .add(voltC.mul(glow.mul(charge).mul(2.2).add(arcs.mul(2.4))))
    .add(hotC.mul(core.mul(charge)))
    .mul(inten);
  mat.opacityNode = core.add(glow).add(arcs).min(1.0);
  const geo = new THREE.PlaneGeometry(0.36, BLADE_LEN);
  geo.translate(0, BLADE_LEN / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  const pivot = new THREE.Group();
  pivot.add(mesh);
  fx.add(pivot);
  return { pivot, mesh, inten, charge };
}

/* ── 危: the perilous-attack kanji, brushed onto a canvas once (no font dependency) ───────── */
function drawKiken(g: CanvasRenderingContext2D, S: number): void {
  const X = (x: number): number => (0.1 + 0.8 * x) * S;
  const Y = (y: number): number => (0.08 + 0.84 * y) * S;
  g.clearRect(0, 0, S, S);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#FFFFFF';
  g.lineWidth = S * 0.062;
  g.shadowColor = 'rgba(255,255,255,0.85)';
  g.shadowBlur = S * 0.07;
  g.beginPath();
  // ⺈ — a short falling stroke and a hooked horizontal
  g.moveTo(X(0.41), Y(0.04));
  g.quadraticCurveTo(X(0.37), Y(0.15), X(0.24), Y(0.25));
  g.moveTo(X(0.34), Y(0.14));
  g.lineTo(X(0.68), Y(0.14));
  g.quadraticCurveTo(X(0.64), Y(0.22), X(0.55), Y(0.29));
  // 厂
  g.moveTo(X(0.17), Y(0.37));
  g.lineTo(X(0.9), Y(0.37));
  g.moveTo(X(0.25), Y(0.37));
  g.lineTo(X(0.25), Y(0.6));
  g.quadraticCurveTo(X(0.24), Y(0.84), X(0.05), Y(0.97));
  // 㔾
  g.moveTo(X(0.43), Y(0.52));
  g.lineTo(X(0.79), Y(0.52));
  g.lineTo(X(0.79), Y(0.7));
  g.lineTo(X(0.73), Y(0.67));
  g.moveTo(X(0.44), Y(0.52));
  g.lineTo(X(0.44), Y(0.84));
  g.quadraticCurveTo(X(0.45), Y(0.91), X(0.55), Y(0.91));
  g.lineTo(X(0.85), Y(0.91));
  g.quadraticCurveTo(X(0.92), Y(0.91), X(0.92), Y(0.8));
  g.stroke();
}

function makePeril(fx: FxScope) {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g2 = canvas.getContext('2d');
  if (g2) drawKiken(g2, S);
  const tex = fx.track(new THREE.CanvasTexture(canvas));
  const inten = uniform(0);
  const col = uniform(new THREE.Color(PERIL_RED));
  const hotC = uniform(new THREE.Color('#FFD6CF'));
  const mat = additiveMat(fx);
  const m = texture(tex, uv()).a;
  const core = smoothstep(0.82, 1.0, m);
  mat.colorNode = col.mul(m.mul(1.2)).add(hotC.mul(core.mul(0.6))).mul(inten);
  mat.opacityNode = m;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), mat);
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/** Pampas fluff and straw torn off a band of radius `r` by the slash wave (clipped to the table). */
function tearBand(fx: FxScope, r: number, n: number, delay: number): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const rr = r + (Math.random() - 0.5) * 0.9;
    const x = PX + Math.cos(a) * rr;
    const z = PZ - Math.sin(a) * rr;
    if (Math.abs(x) > 8.2 || z < -3.3 || z > 2.85) continue;
    const dir = [Math.cos(a), 0.55, -Math.sin(a)] as const;
    const d = delay + Math.random() * 0.05;
    fx.burst({
      count: 3,
      at: [x, 0.75, z],
      spread: [0.2, 0.25, 0.2],
      velocity: { dir, cone: 0.5, speed: [1.2, 3.2] },
      life: [0.9, 1.5],
      size: [0.05, 0.09],
      color: [FLUFF, FLUFF_DIM],
      drag: 1.8,
      gravity: 0.35,
      shape: 'feather',
      blend: 'alpha',
      spin: [-5, 5],
      intensity: [0.7, 0.9],
      delay: d,
    });
    fx.burst({
      count: 2,
      at: [x, 0.35, z],
      spread: [0.2, 0.15, 0.2],
      velocity: { dir, cone: 0.4, speed: [2, 4.5] },
      life: [0.4, 0.7],
      size: [0.03, 0.06],
      color: [STRAW, STRAW_DARK],
      drag: 2.2,
      gravity: 4,
      shape: 'shard',
      blend: 'alpha',
      spin: [-12, 12],
      intensity: 0.85,
      delay: d,
    });
  }
}

const ashinaCross: CinematicDef = {
  id: 'ashina-cross',
  title: 'CROCE DI ASHINA',
  subtitle: 'Isshin, il Santo della Spada — L’esitazione è sconfitta.',
  owner: 'isshin-sword-saint',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const cam = fx.camera;
    const PALE = colors.secondaryHex; // #E3F2FD
    const STEEL = colors.primaryHex; // #455A64
    const drawKey = character.vfx.sfxKey || 'mythic_sword_draw';
    const C = rest.position.clone();
    const dim0 = slab.dim.value;

    /* ── build everything up-front (pipelines compile during the prelude) ── */
    const grass = makeGrass(fx, tableSlabs);
    const sky = makeSky(fx, grass.clock);
    const cross = makeCross(fx);
    const sweep = makeSweep(fx, PALE);
    const blade = makeBlade(fx, PALE);
    const peril = makePeril(fx);
    cross.mesh.position.set(C.x, C.y + 0.02, C.z + 0.42);
    cross.mesh.lookAt(DRAW_POS);
    // over the head in the portrait, below the HUD title band (above the slab top it hid behind the title)
    peril.mesh.position.set(C.x, C.y + 0.36, C.z + 0.3);
    peril.mesh.lookAt(DRAW_POS);
    blade.pivot.position.set(C.x + 0.2, C.y + 0.78, C.z + 0.04);
    const crossRight = new THREE.Vector3(1, 0, 0).applyQuaternion(cross.mesh.quaternion);
    const crossUp = new THREE.Vector3(0, 1, 0).applyQuaternion(cross.mesh.quaternion);
    const crossFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(cross.mesh.quaternion);
    const amberLin = new THREE.Color(AMBER);
    const violetLin = new THREE.Color(VIOLET);
    const stormHazeLin = new THREE.Color(STORM_HAZE);

    const unHook = fx.onUpdate((dt) => {
      grass.clock.value += dt;
      const bp = blade.pivot.position;
      blade.pivot.rotation.y = Math.atan2(cam.position.x - bp.x, cam.position.z - bp.z);
    });

    // the slab silhouette: dimmed until the lightning lights it (restored on skip)
    let dimDone = false;
    fx.onDispose(() => {
      if (dimDone) return;
      gsap.killTweensOf(slab.dim);
      slab.dim.value = dim0;
    });

    // scratch (only used inside tl.call spawns)
    const tmp = new THREE.Vector3();
    const pt = new THREE.Vector3();
    const vel = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    const muzzle = new THREE.Vector3();
    const target = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const end = new THREE.Vector3();
    const camR = new THREE.Vector3();
    const camU = new THREE.Vector3();
    const tip = new THREE.Vector3();
    const skyAt = new THREE.Vector3();
    let stopFluff: (() => void) | null = null;

    /* ── 0.00 DUSK: the field grows, the sun sets behind him ──────────────── */
    tl.call(() => {
      fx.ambience(0.1, 0.5);
      fx.key({ color: mixHex(AMBER, '#FFE9CF', 0.3), intensity: 0.55, angle: 0.36, duration: 0.5 });
      fx.pedestalGlow(AMBER, 0.7, 0.5);
      fx.haze(AMBER, 0.7, 1.6);
      fx.post('saturation', 1.1, 0.5);
      fx.edgeGlow(DUSK_RED, 0.18, 0.5);
      void fx.cameraTo(FIELD, { duration: 0.85, ease: 'power2.inOut' });
      fx.sfx('vfx_stealth', { volume: 0.5, rate: 0.62 });
      stopFluff = fx.stream({
        count: 0,
        rate: 26,
        duration: 1.45,
        at: [0.4, 0.95, -0.4],
        spread: [5.6, 0.45, 2.8],
        velocity: { dir: [WIND_X, 0.22, WIND_Z], cone: 0.5, speed: [0.3, 0.8] },
        life: [1.3, 2.0],
        size: [0.035, 0.07],
        color: [FLUFF, FLUFF_DIM],
        shape: 'feather',
        blend: 'alpha',
        intensity: [0.55, 0.8],
        gravity: -0.05,
        drag: 0.4,
        spin: [-2.5, 2.5],
      });
      // motes glittering in the low sun
      fx.burst({
        count: 36,
        at: [0.6, 1.4, -1.4],
        spread: [5, 1.1, 1.8],
        velocity: { dir: [WIND_X, 0.1, WIND_Z], cone: 0.6, speed: [0.05, 0.25] },
        life: [1.6, 2.4],
        size: [0.012, 0.022],
        color: [AMBER_HOT, '#FFE2B0'],
        shape: 'dot',
        intensity: [1.2, 2.0],
        drag: 0.3,
      });
    }, [], 0);
    tl.fromTo(sky.opacity, { value: 0 }, { value: 1, duration: 0.42, ease: 'power2.out', immediateRender: false }, 0);
    tl.fromTo(grass.grow, { value: 0.8 }, { value: 11, duration: 0.6, ease: 'power1.out', immediateRender: false }, 0);
    // a gust runs across the field, left to right
    tl.fromTo(grass.gustX, { value: -11 }, { value: 11, duration: 1.0, ease: 'none', immediateRender: false }, 0.02);
    tl.fromTo(grass.gustAmp, { value: 0.55 }, { value: 0, duration: 0.6, ease: 'power1.in', immediateRender: false }, 0.3);

    // he stands up out of the grass, a dark silhouette
    tl.set(slab.dim, { value: 1 }, 0);
    reveal(ctx, tl, T_STAND);
    enterFrom(ctx, tl, T_STAND, { offset: [0, -0.55, 0.05], rot: [0.08, 0.3, 0], duration: 0.6, ease: 'power2.out' });

    /* ── 0.30 koiguchi: the thumb frees the blade, the wind dies ──────────── */
    tl.call(() => {
      slabPoint(ctx, -0.36, -0.12, 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.22, size: 0.2, endScale: 0.3, color: PALE, shape: 'star', intensity: 2.6, spin: 3 });
      fx.sfx('ui_click', { volume: 0.85, rate: 0.72, pitchJitter: 0 });
      fx.post('vignette', 1.15, 0.3);
    }, [], T_KOI);
    tl.to(grass.wind, { value: 0.025, duration: 0.18, ease: 'power2.out' }, T_KOI);
    tl.to(slab.body.rotation, { y: -0.12, duration: 0.14, ease: 'power2.out' }, T_KOI);

    /* ── 0.44 the draw ─────────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx(drawKey, { volume: 1 });
      void fx.cameraTo(DRAW, { duration: 0.42, ease: 'power3.inOut' });
      fx.key({ intensity: 0.3, duration: 0.12 });
      slabPoint(ctx, 0.1, -0.12, 0.12, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.14, size: 0.36, endScale: 0.2, color: CROSS_HOT, shape: 'star', intensity: 3.2, spin: 5 });
    }, [], T_DRAW);

    /* ── 0.50 BEAT 1 · ASHINA CROSS ────────────────────────────────────────── */
    const cutAt = (i: number): void => {
      const sx = i === 0 ? CX : -CX;
      const sy = -CY;
      for (let k = 0; k < 6; k++) {
        const u = ((k + 0.5) / 6) * 2 - 1;
        pt.copy(cross.mesh.position)
          .addScaledVector(crossRight, sx * u * CROSS_HALF)
          .addScaledVector(crossUp, sy * u * CROSS_HALF);
        const side = k % 2 === 0 ? 1 : -1;
        vel
          .copy(crossRight)
          .multiplyScalar(-sy * side)
          .addScaledVector(crossUp, sx * side)
          .addScaledVector(crossFwd, 0.4);
        fx.burst({
          count: 7,
          at: pt,
          spread: 0.04,
          velocity: { dir: vel, cone: 0.5, speed: [1.5, 5] },
          life: [0.15, 0.4],
          size: [0.02, 0.045],
          color: [BLOOD_HOT, CROSS_HOT, BLOOD],
          drag: 3,
          gravity: 2.5,
          shape: 'spark',
          stretch: 0.06,
          hot: 1,
          intensity: 3,
          delay: (u * 0.5 + 0.5) * 0.05,
        });
      }
      // a hairline flick on top of the brush stroke
      fx.slash(cross.mesh.position, { angle: i === 0 ? -CROSS_ANG : -(Math.PI - CROSS_ANG), length: 4.3, width: 0.02, color: CROSS_HOT, intensity: 2.4, duration: 0.18 });
      fx.flash(i === 0 ? CROSS_HOT : BLOOD_HOT, 0.22, 0.12);
      fx.shake(0.3);
      fx.fov(i === 0 ? -2 : 1.5);
      fx.post('chroma', 0.014, 0.02, 'none');
      fx.light(cross.mesh.position, { color: BLOOD_HOT, intensity: 16, duration: 0.22 });
      fx.sfx('vfx_slash', { volume: 0.8, rate: i === 0 ? 1.15 : 0.92, pan: i === 0 ? -0.2 : 0.2 });
      rig.dutch(i === 0 ? 0.06 : -0.045, 0.05);
      if (i === 0) fx.key({ color: CROSS_HOT, intensity: 1.4, angle: 0.3, duration: 0.03 });
    };
    tl.call(() => cutAt(0), [], T_CUT1);
    tl.call(() => cutAt(1), [], T_CUT2);
    tl.set(cross.inten, { value: 2.6 }, T_CUT1);
    tl.fromTo(cross.d1, { value: 0 }, { value: 1.06, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_CUT1);
    tl.fromTo(cross.d2, { value: 0 }, { value: 1.06, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_CUT2);
    tl.call(() => fx.hitStop(0.06, 0.05), [], T_CUT2 + 0.015);
    // the X hangs, cooling from white to blood red
    tl.to(cross.heat, { value: 0.3, duration: 0.2, ease: 'power2.out' }, T_CUT2 + 0.08);
    tl.to(cross.inten, { value: 1.5, duration: 0.18, ease: 'power2.out' }, T_CUT2 + 0.08);
    // the body follows the draw: a snap one way, then the other
    tl.to(slab.body.rotation, { y: 0.17, z: -0.04, duration: 0.05, ease: 'power4.out' }, T_CUT1);
    tl.to(slab.body.position, { x: 0.06, duration: 0.05, ease: 'power4.out' }, T_CUT1);
    tl.to(slab.body.rotation, { y: -0.06, duration: 0.05, ease: 'power4.out' }, T_CUT2);
    tl.to(slab.body.position, { x: 0, duration: 0.16, ease: 'power2.out' }, T_CUT2 + 0.04);
    tl.to(slab.body.rotation, { y: 0, z: 0, duration: 0.32, ease: 'power2.inOut' }, T_CUT2 + 0.12);
    tl.call(() => {
      rig.dutch(0.02, 0.3);
      rig.push(0.05, 0.3);
      fx.post('chroma', 0.003, 0.15);
      fx.post('saturation', 0.85, 0.15);
      fx.key({ color: BLOOD, intensity: 0.4, angle: 0.3, duration: 0.15 });
    }, [], 0.62);

    /* ── 0.76 the cut lands late: the wave runs through the field ─────────── */
    tl.call(() => {
      fx.sfx('vfx_impact', { volume: 0.6, rate: 0.78 });
      fx.sfx('card_whoosh', { volume: 0.55, rate: 0.58 });
      fx.sfx('vfx_stealth', { volume: 0.4, rate: 0.9, delay: 0.05 });
      fx.flash(AMBER_HOT, 0.16, 0.2);
      fx.shake(0.35);
      fx.fov(5);
      rig.dutch(0, 0.4);
      rig.push(0, 0.5);
      fx.post('saturation', 1.1, 0.3);
      fx.post('chroma', 0, 0.3);
      fx.shock(cross.mesh.position, { strength: 0.028, duration: 0.5, radius: 0.9 });
      fx.shockwave([PX, 0.06, PZ], { color: mixHex(AMBER, BLOOD, 0.4), radius: WAVE_R1, duration: WAVE_DUR, facing: 'y', intensity: 1.5, thickness: 0.018 });
      fx.light([C.x, 0.8, C.z + 0.8], { color: AMBER, intensity: 14, duration: 0.4, distance: 10 });
      fx.key({ color: mixHex(AMBER, '#FFE9CF', 0.3), intensity: 0.6, duration: 0.3 });
      fx.burst({
        count: 40,
        at: cross.mesh.position,
        spread: 0.6,
        velocity: { radial: [2, 6] },
        life: [0.25, 0.55],
        size: [0.02, 0.05],
        color: [BLOOD_HOT, CROSS_HOT, BLOOD],
        drag: 2.6,
        gravity: 2,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.8,
        intensity: 3,
      });
      for (const r of [2.2, 3.1, 4.1, 5.2, 6.4, 7.6]) tearBand(fx, r, Math.round(4 + r * 1.6), waveArrival(r));
      for (const s of tableSlabs) {
        const p = s.group.position;
        fx.jolt(s.group, { height: 0.05 + Math.random() * 0.04, tilt: 0.05, duration: 0.45, delay: waveArrival(Math.hypot(p.x - PX, p.z - PZ)) });
      }
    }, [], T_WAVE);
    tl.to(cross.inten, { value: 3.4, duration: 0.03 }, T_WAVE);
    tl.to(cross.heat, { value: 1, duration: 0.03 }, T_WAVE);
    tl.to(cross.spread, { value: 2.6, duration: 0.2, ease: 'expo.out' }, T_WAVE);
    tl.to(cross.inten, { value: 0, duration: 0.18, ease: 'power2.in' }, T_WAVE + 0.04);
    tl.fromTo(grass.waveR, { value: WAVE_R0 }, { value: WAVE_R1, duration: WAVE_DUR, ease: 'power2.out', immediateRender: false }, T_WAVE);
    tl.set(grass.waveAmp, { value: 1.3 }, T_WAVE);
    tl.to(grass.waveAmp, { value: 0, duration: 0.75, ease: 'power1.in' }, T_WAVE + 0.15);
    rattle(ctx, tl, T_WAVE, 0.016, 0.16, 5);

    /* ── 0.92 危 — perilous attack ─────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('rarity_rare', { volume: 0.55, rate: 0.6, pitchJitter: 0 });
      fx.edgeGlow(PERIL_RED, 0.5, 0.05);
      fx.burst({ count: 1, at: peril.mesh.position, life: 0.22, size: 0.9, endScale: 1.7, color: PERIL_RED, shape: 'ring', intensity: 2 });
      fx.key({ color: PERIL_RED, intensity: 0.7, duration: 0.05 });
    }, [], T_PERIL);
    tl.set(peril.inten, { value: 3.2 }, T_PERIL);
    tl.fromTo(peril.mesh.scale, { x: 1.45, y: 1.45 }, { x: 1, y: 1, duration: 0.09, ease: 'power3.out', immediateRender: false }, T_PERIL);
    tl.to(peril.inten, { value: 2.2, duration: 0.1 }, T_PERIL + 0.09);
    tl.to(peril.inten, { value: 0, duration: 0.08, ease: 'power2.in' }, T_SPEAR + 0.02);
    tl.call(() => fx.edgeGlow(DUSK_RED, 0.18, 0.25), [], T_SPEAR + 0.05);

    /* ── 1.04 BEAT 2 · the spear sweep ─────────────────────────────────────── */
    const spearStep = (phi: number, i: number): void => {
      tmp.set(PX + Math.cos(phi) * ARC_R, ARC_Y, PZ - Math.sin(phi) * ARC_R);
      vel.set(-Math.sin(phi), 0.15, -Math.cos(phi));
      fx.burst({ count: 1, at: tmp, life: 0.12, size: 0.32, endScale: 0.4, color: PALE, shape: 'star', intensity: 3, spin: 8 });
      fx.burst({
        count: 10,
        at: tmp,
        spread: 0.1,
        velocity: { dir: vel, cone: 0.5, speed: [2, 5] },
        life: [0.2, 0.4],
        size: [0.02, 0.04],
        color: [AMBER_HOT, PALE],
        drag: 3,
        gravity: 3,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 2.6,
      });
      // mown: blade tips and plumes flung along the sweep
      tmp.y = 0.5;
      fx.burst({
        count: 6,
        at: tmp,
        spread: [0.35, 0.25, 0.35],
        velocity: { dir: vel, cone: 0.6, speed: [2, 4.5] },
        life: [0.5, 0.9],
        size: [0.035, 0.07],
        color: [STRAW, STRAW_DARK, FLUFF],
        drag: 2,
        gravity: 3.5,
        shape: 'shard',
        blend: 'alpha',
        spin: [-14, 14],
        intensity: 0.9,
      });
      fx.burst({
        count: 3,
        at: tmp,
        spread: [0.3, 0.3, 0.3],
        velocity: { dir: vel, cone: 0.8, speed: [1, 2.5] },
        life: [0.8, 1.3],
        size: [0.05, 0.09],
        color: [FLUFF, FLUFF_DIM],
        drag: 1.6,
        gravity: 0.3,
        shape: 'feather',
        blend: 'alpha',
        spin: [-5, 5],
        intensity: 0.8,
      });
      if (i === 4) fx.light(tmp, { color: AMBER, intensity: 10, duration: 0.2 });
    };
    tl.call(() => {
      void fx.cameraTo(SPEAR, { duration: 0.32, ease: 'power3.out' });
      fx.sfx('card_whoosh', { volume: 0.75, rate: 0.7 });
      fx.sfx('vfx_slash', { volume: 0.5, rate: 0.62, delay: 0.06 });
      fx.shake(0.18);
      fx.key({ color: mixHex(PALE, AMBER, 0.4), intensity: 0.7, duration: 0.1 });
    }, [], T_SPEAR - 0.02);
    tl.set(sweep.inten, { value: 2.6 }, T_SPEAR);
    tl.fromTo([sweep.head, grass.spearAng], { value: PHI0 }, { value: PHI1, duration: SPEAR_DUR, ease: 'power2.inOut', immediateRender: false }, T_SPEAR);
    tl.set(grass.spearAmp, { value: 1.25 }, T_SPEAR);
    tl.to(grass.spearAmp, { value: 0, duration: 0.4, ease: 'power1.in' }, T_SPEAR + SPEAR_DUR - 0.05);
    tl.to(sweep.inten, { value: 0, duration: 0.14, ease: 'power2.in' }, T_SPEAR + SPEAR_DUR - 0.02);
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      tl.call(() => spearStep(PHI0 + (PHI1 - PHI0) * quadInOut(k), i), [], T_SPEAR + k * SPEAR_DUR);
    }
    // the silhouette whirls once with the spear
    tl.fromTo(slab.body.rotation, { y: 0 }, { y: TAU, duration: SPEAR_DUR, ease: 'power2.inOut', immediateRender: false }, T_SPEAR);
    tl.set(slab.body.rotation, { y: 0 }, T_SPEAR + SPEAR_DUR + 0.005);
    tl.to(slab.body.position, { y: 0.07, duration: SPEAR_DUR * 0.5, ease: 'power2.out' }, T_SPEAR);
    tl.to(slab.body.position, { y: 0, duration: SPEAR_DUR * 0.5, ease: 'power2.in' }, T_SPEAR + SPEAR_DUR * 0.5);

    /* ── 1.31 three matchlock shots ────────────────────────────────────────── */
    const shoot = (sh: ShotSpec): void => {
      slabPoint(ctx, MUZZLE[0], MUZZLE[1], 0.16, muzzle);
      let reach = 1;
      if (sh.ground) target.set(sh.ground[0], sh.ground[1], sh.ground[2]);
      else {
        camR.set(1, 0, 0).applyQuaternion(cam.quaternion);
        camU.set(0, 1, 0).applyQuaternion(cam.quaternion);
        target.copy(cam.position).addScaledVector(camR, -0.62).addScaledVector(camU, 0.14);
        reach = 0.72;
      }
      dir.subVectors(target, muzzle);
      const len = dir.length() || 1;
      dir.divideScalar(len);
      end.copy(muzzle).addScaledVector(dir, len * reach);
      fx.sfx('mythic_explosion', { volume: 0.38, rate: sh.rate });
      fx.sfx('clash_hit', { volume: 0.26, rate: sh.rate * 0.85 });
      if (!sh.ground) fx.sfx('card_whoosh', { volume: 0.4, rate: 2.0, delay: 0.04, pan: -0.5 });
      fx.shake(0.2);
      fx.fov(-1.2);
      fx.flash(AMBER_HOT, 0.12, 0.08);
      fx.light(muzzle, { color: AMBER, intensity: 24, duration: 0.12, distance: 7 });
      grass.hotPos.value.copy(muzzle);
      grass.hotC.value.set(AMBER_HOT);
      grass.hotAmt.value = 1.6;
      fx.tween(grass.hotAmt, { value: 0, duration: 0.16, ease: 'power2.out', overwrite: true });
      // muzzle star + spark cone
      fx.burst({ count: 1, at: muzzle, life: 0.07, size: 0.55, endScale: 0.3, color: AMBER_HOT, shape: 'star', intensity: 4, spin: 6 });
      fx.burst({
        count: 18,
        at: muzzle,
        spread: 0.03,
        velocity: { dir, cone: 0.32, speed: [3, 8] },
        life: [0.06, 0.16],
        size: [0.02, 0.05],
        color: [AMBER_HOT, '#FFF2D6', BLOOD_HOT],
        drag: 4,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.5,
      });
      // the smoke puff hangs in the dusk light
      fx.burst({
        count: 9,
        at: muzzle,
        spread: 0.06,
        velocity: { dir, cone: 0.6, speed: [0.4, 1.4] },
        life: [0.9, 1.4],
        size: [0.16, 0.32],
        endScale: 3.2,
        color: [SMOKE, '#8A8075'],
        drag: 2.6,
        gravity: -0.25,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.45, 0.65],
        spin: [-0.8, 0.8],
      });
      // tracer: a hot streak along the line of fire + a faint line
      fx.burst({ count: 1, at: muzzle, velocity: { dir, cone: 0, speed: TRACER_SPEED }, life: Math.min(0.16, (len + 0.6) / TRACER_SPEED), size: 0.045, color: AMBER_HOT, shape: 'spark', stretch: 0.3, hot: 1, intensity: 4 });
      fx.beam(muzzle, end, { color: AMBER, width: 0.01, duration: 0.07, intensity: 3, attack: 0.01 });
      if (sh.ground) {
        const d = len / TRACER_SPEED;
        fx.burst({
          count: 14,
          at: target,
          spread: [0.1, 0.02, 0.1],
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1.5, 3.5] },
          life: [0.4, 0.7],
          size: [0.03, 0.06],
          color: [STRAW, STRAW_DARK, '#3A2F22'],
          drag: 1.5,
          gravity: 7,
          shape: 'shard',
          blend: 'alpha',
          spin: [-12, 12],
          intensity: 0.9,
          delay: d,
        });
        fx.burst({
          count: 5,
          at: target,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.4, 1.2] },
          life: [0.6, 1.0],
          size: [0.14, 0.28],
          endScale: 2.4,
          color: [DUST, '#5E554A'],
          drag: 2,
          gravity: -0.1,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.5,
          delay: d,
        });
        fx.burst({
          count: 8,
          at: target,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [2, 4] },
          life: [0.1, 0.22],
          size: [0.015, 0.03],
          color: [AMBER_HOT, '#FFF2D6'],
          drag: 3,
          gravity: 6,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
          delay: d,
        });
      }
    };
    tl.call(() => void fx.cameraTo(GUNS, { duration: 0.22, ease: 'expo.out' }), [], 1.2);
    for (const sh of SHOTS) {
      tl.call(() => shoot(sh), [], sh.t);
      // recoil
      tl.to(slab.body.position, { z: -0.07, duration: 0.025, ease: 'power3.out' }, sh.t);
      tl.to(slab.body.position, { z: 0, duration: 0.07, ease: 'power2.out' }, sh.t + 0.025);
      tl.to(slab.body.rotation, { x: -0.05, duration: 0.025, ease: 'power3.out' }, sh.t);
      tl.to(slab.body.rotation, { x: 0, duration: 0.07, ease: 'power2.out' }, sh.t + 0.025);
    }

    /* ── 1.54 BEAT 3 · the storm ───────────────────────────────────────────── */
    tl.call(() => {
      stopFluff?.();
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.8 });
      fx.ambience(0.04, 0.3);
      fx.key({ color: VIOLET, intensity: 0.22, angle: 0.28, duration: 0.3 });
      fx.pedestalGlow(VIOLET, 0.9, 0.3);
      fx.post('saturation', 0.78, 0.3);
      fx.post('exposure', 0.88, 0.3);
      fx.edgeGlow(VIOLET, 0.22, 0.3);
      fx.haze(VIOLET, 0.6, 1.2);
      void fx.cameraTo(STORM, { duration: 0.36, ease: 'power2.inOut' });
      fx.stream({
        count: 0,
        rate: 420,
        duration: 0.95,
        at: [0.3, 5.2, -0.3],
        spread: [6.5, 0.4, 3.4],
        velocity: { dir: [0.2, -1, 0.08], cone: 0.03, speed: [10, 13] },
        life: [0.34, 0.46],
        size: [0.011, 0.018],
        color: [RAIN, RAIN_DIM],
        shape: 'spark',
        stretch: 0.14,
        intensity: [0.45, 0.8],
      });
    }, [], T_STORM);
    tl.to(sky.storm, { value: 1, duration: 0.3, ease: 'power2.inOut' }, T_STORM);
    tl.to(grass.light, { value: 0.22, duration: 0.3 }, T_STORM);
    tl.to(grass.rim, { value: 0.4, duration: 0.3 }, T_STORM);
    tl.to(grass.rimC.value, { r: violetLin.r, g: violetLin.g, b: violetLin.b, duration: 0.3 }, T_STORM);
    tl.to(grass.hazeC.value, { r: stormHazeLin.r, g: stormHazeLin.g, b: stormHazeLin.b, duration: 0.3 }, T_STORM);
    // the wind rises the other way
    tl.to(grass.wind, { value: 0.22, duration: 0.3 }, T_STORM);
    tl.fromTo(grass.gustX, { value: 11 }, { value: -11, duration: 0.8, ease: 'none', immediateRender: false }, T_STORM);
    tl.fromTo(grass.gustAmp, { value: 0 }, { value: 0.4, duration: 0.2, immediateRender: false }, T_STORM);

    /* ── 1.61 the blade is raised; arcs start crawling on it ──────────────── */
    const bladePt = (k: number, out: THREE.Vector3): THREE.Vector3 => {
      out.copy(blade.pivot.position);
      out.y += k * BLADE_LEN * blade.mesh.scale.y;
      return out;
    };
    tl.fromTo(blade.mesh.scale, { y: 0.05 }, { y: 1, duration: 0.2, ease: 'power3.out', immediateRender: false }, T_RAISE);
    tl.to(blade.inten, { value: 1.5, duration: 0.12 }, T_RAISE);
    tl.to(blade.charge, { value: 0.45, duration: 0.15 }, T_RAISE + 0.02);
    tl.to(slab.body.rotation, { x: -0.06, duration: 0.2, ease: 'power2.out' }, T_RAISE);
    tl.call(() => {
      fx.sfx('vfx_lightning', { volume: 0.32, rate: 0.75 });
      fx.burst({ count: 1, at: bladePt(1, tmp), life: 0.2, size: 0.3, endScale: 0.3, color: PALE, shape: 'star', intensity: 3, spin: 4 });
    }, [], T_RAISE + 0.03);
    for (const [t, a, b] of [
      [1.67, 0.2, 0.65],
      [1.72, 0.45, 0.95],
    ] as const) {
      tl.call(() => {
        fx.bolt(bladePt(a, p1), bladePt(b, p2), { color: VIOLET, width: 0.008, segments: 7, jitter: 0.25, branches: 1, duration: 0.1, intensity: 5 });
      }, [], t);
    }

    /* ── 1.78 lightning strikes the blade ─────────────────────────────────── */
    tl.call(() => {
      bladePt(1, tip);
      skyAt.set(tip.x + 0.9, 8.6, tip.z - 1.4);
      fx.bolt(skyAt, tip, { color: VIOLET_HOT, width: 0.05, segments: 18, jitter: 0.09, branches: 4, duration: 0.32, intensity: 8 });
      fx.bolt(skyAt, tip, { color: VIOLET, width: 0.032, segments: 14, jitter: 0.12, branches: 2, duration: 0.26, intensity: 6, delay: 0.06 });
      fx.sfx('mythic_thunder', { volume: 1 });
      fx.sfx('vfx_lightning', { volume: 0.6, rate: 1.05 });
      fx.flash(VIOLET_HOT, 0.5, 0.22);
      fx.hitStop(0.07, 0.04);
      fx.shake(0.55);
      fx.fov(-3);
      fx.post('chroma', 0.012, 0.02, 'none');
      fx.light(tip, { color: VIOLET, intensity: 45, duration: 0.45, distance: 14 });
      fx.key({ color: VIOLET_HOT, intensity: 2.2, angle: 0.34, duration: 0.03 });
      fx.pedestalGlow(VIOLET, 4.5, 0.05);
      fx.haze(VIOLET_HOT, 1.5, 1.0);
      grass.hotPos.value.set(tip.x, 0.6, tip.z);
      grass.hotC.value.set(VIOLET_HOT);
      grass.hotAmt.value = 2.2;
      fx.tween(grass.hotAmt, { value: 0, duration: 0.5, ease: 'power2.out', overwrite: true });
      fx.burst({
        count: 50,
        at: tip,
        spread: 0.05,
        velocity: { cone: Math.PI, speed: [2, 6] },
        life: [0.2, 0.45],
        size: [0.02, 0.045],
        color: [VIOLET_HOT, VIOLET, PALE],
        drag: 2.5,
        gravity: 3,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.4,
      });
    }, [], T_STRIKE);
    for (const [dt, v] of FLICKER) {
      tl.set(sky.flash, { value: v }, T_STRIKE + dt);
      tl.set(grass.flash, { value: v * 1.2 }, T_STRIKE + dt);
    }
    tl.to(blade.charge, { value: 1, duration: 0.03 }, T_STRIKE);
    tl.to(blade.inten, { value: 2.6, duration: 0.03 }, T_STRIKE);
    rattle(ctx, tl, T_STRIKE, 0.018, 0.12, 4);
    tl.call(() => fx.key({ color: VIOLET, intensity: 0.5, duration: 0.25 }), [], T_STRIKE + 0.06);

    /* ── 1.93 the charged blade comes down: the field is laid flat, he is lit ── */
    tl.to(blade.mesh.rotation, { z: -2.7, duration: 0.1, ease: 'power3.in' }, T_SWING - 0.07);
    tl.to(blade.inten, { value: 0, duration: 0.08, ease: 'power2.in' }, T_SWING + 0.02);
    tl.to(slab.body.rotation, { x: 0.12, duration: 0.07, ease: 'power4.out' }, T_SWING - 0.05);
    tl.to(slab.body.rotation, { x: 0, duration: 0.45, ease: 'elastic.out(1, 0.5)' }, T_SWING + 0.03);
    tl.to(slab.body.position, { y: -0.05, duration: 0.06, ease: 'power3.out' }, T_SWING + 0.01);
    tl.to(slab.body.position, { y: 0, duration: 0.3, ease: 'power2.out' }, T_SWING + 0.07);
    tl.call(() => {
      tmp.set(C.x + 0.35, C.y + 0.35, C.z + 0.45);
      fx.slash(tmp, { angle: -1.05, length: 4.2, width: 0.22, curve: 0.45, color: VIOLET, intensity: 3, duration: 0.34 });
      fx.slash(tmp, { angle: -1.05, length: 4.0, width: 0.05, curve: 0.45, color: BLOOD_HOT, intensity: 3.6, duration: 0.28 });
      fx.sfx('vfx_slash', { volume: 0.85, rate: 0.74 });
    }, [], T_SWING - 0.04);
    tl.call(() => {
      void fx.cameraTo(REVEAL, { duration: 0.55, ease: 'expo.out' });
      fx.fov(7);
      fx.shake(0.7);
      fx.hitStop(0.05, 0.06);
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.82 });
      fx.sfx('vfx_lightning', { volume: 0.5, rate: 1.2 });
      fx.flash(VIOLET_HOT, 0.35, 0.25);
      fx.shock(pedestalTop, { strength: 0.03, duration: 0.6, radius: 1.0 });
      fx.shockwave([PX, 0.07, PZ], { color: VIOLET, radius: 9.5, duration: FLAT_DUR, facing: 'y', intensity: 2.2, thickness: 0.02 });
      fx.shockwave([PX, 0.08, PZ], { color: BLOOD, radius: 6, duration: 0.5, facing: 'y', intensity: 1.6, thickness: 0.03, delay: 0.05 });
      fx.crack([pedestalTop.x, pedestalTop.y + 0.012, pedestalTop.z], { color: VIOLET, radius: 1.2, duration: 1.0, intensity: 4, scale: 2.6 });
      fx.light([PX, 0.9, PZ + 0.6], { color: VIOLET, intensity: 30, duration: 0.6, distance: 12 });
      fx.key({ color: mixHex(VIOLET_HOT, '#FFE9CF', 0.5), intensity: 1.4, angle: 0.32, duration: 0.05 });
      fx.post('saturation', 1.05, 0.2);
      fx.post('exposure', 1.04, 0.15);
      fx.ambience(0.3, 0.2);
      grass.hotPos.value.set(PX, 0.4, PZ);
      grass.hotAmt.value = 1.8;
      fx.tween(grass.hotAmt, { value: 0, duration: 0.5, ease: 'power2.out', overwrite: true });
      // ground lightning runs out through the flattened field
      for (let k = 0; k < 6; k++) {
        const phi = (k / 6) * TAU + Math.random() * 0.5;
        const r1 = 3.8 + Math.random() * 2.4;
        p1.set(PX + Math.cos(phi) * 1.4, 0.1, PZ - Math.sin(phi) * 1.4);
        p2.set(PX + Math.cos(phi) * r1, 0.05, PZ - Math.sin(phi) * r1);
        fx.bolt(p1, p2, { color: k % 2 ? BLOOD_HOT : VIOLET, width: 0.016, segments: 12, jitter: 0.07, branches: 2, duration: 0.3, intensity: 5, delay: Math.random() * 0.06 });
      }
      // sparks kicked up off the ring, red and violet
      fx.burst({
        count: 60,
        at: [PX, 0.12, PZ],
        ring: { radius: [1.4, 1.9] },
        velocity: { radial: [2, 5], dir: [0, 1, 0], cone: 0.5, speed: [1, 3] },
        life: [0.3, 0.7],
        size: [0.02, 0.045],
        color: [VIOLET_HOT, VIOLET, BLOOD_HOT],
        drag: 2,
        gravity: 3,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
      });
      for (const s of tableSlabs) {
        const p = s.group.position;
        fx.jolt(s.group, { height: 0.08 + Math.random() * 0.05, tilt: 0.07, duration: 0.5, delay: flatArrival(Math.hypot(p.x - PX, p.z - PZ)) });
      }
    }, [], T_SWING);
    tl.set(grass.flatAmt, { value: 1 }, T_SWING);
    tl.fromTo(grass.flatR, { value: FLAT_R0 }, { value: FLAT_R1, duration: FLAT_DUR, ease: 'expo.out', immediateRender: false }, T_SWING);
    // the slab is lit at last
    tl.to(slab.dim, { value: dim0, duration: 0.14, ease: 'power2.out' }, T_SWING);
    tl.call(() => {
      slab.pulse(4.6, 1.0);
      slab.sweep(0.6, 2.2);
    }, [], T_SWING + 0.02);
    tl.call(() => {
      dimDone = true;
    }, [], T_SWING + 0.15);

    // red-violet lightning crawls around his frame
    const perim = (u: number, out: THREE.Vector3): THREE.Vector3 => {
      const w = ((u % 4) + 4) % 4;
      const sIdx = Math.floor(w);
      const f = w - sIdx;
      const x = sIdx === 0 ? -0.5 + f : sIdx === 1 ? 0.5 : sIdx === 2 ? 0.5 - f : -0.5;
      const y = sIdx === 0 ? 0.8 : sIdx === 1 ? 0.8 - f * 1.6 : sIdx === 2 ? -0.8 : -0.8 + f * 1.6;
      return slabPoint(ctx, x * 1.04, y * 1.03, 0.09, out);
    };
    SPARK_T.forEach((t, i) => {
      tl.call(() => {
        const u = Math.random() * 4;
        perim(u, p1);
        perim(u + 0.4 + Math.random() * 0.7, p2);
        const col = i % 2 === 0 ? VIOLET_HOT : BLOOD_HOT;
        fx.bolt(p1, p2, { color: col, width: 0.012, segments: 8, jitter: 0.18, branches: 1, duration: 0.12 + Math.random() * 0.06, intensity: 5 });
        for (const p of [p1, p2]) {
          fx.burst({
            count: 6,
            at: p,
            spread: 0.03,
            velocity: { cone: Math.PI, speed: [0.8, 2.4] },
            life: [0.12, 0.3],
            size: [0.014, 0.03],
            color: [col, i % 2 === 0 ? VIOLET : BLOOD],
            drag: 3,
            gravity: 2,
            shape: 'spark',
            stretch: 0.05,
            hot: 1,
            intensity: 3,
          });
        }
        if (i === 2 || i === 4) fx.sfx('vfx_lightning', { volume: 0.22, rate: 1.6 });
      }, [], t);
    });

    /* ── 2.08 the storm passes: lights return, a last glimpse of dusk ─────── */
    tl.call(() => {
      fx.ambience(0.45, 0.5);
      fx.key({ color: '#FFE4C8', intensity: 1.0, angle: 0.3, duration: 0.45 });
      fx.pedestalGlow(mixHex(VIOLET, AMBER, 0.5), 1.6, 0.4);
      fx.post('saturation', 1.0, 0.45);
      fx.post('exposure', 1.0, 0.4);
      fx.post('chroma', 0, 0.3);
      fx.edgeGlow(mixHex(AMBER, STEEL, 0.3), 0.08, 0.5);
      fx.sfx('vfx_stealth', { volume: 0.22, rate: 0.58 });
      // embers and lightning motes drift up off the scorched ring
      fx.burst({
        count: 30,
        at: [PX, 0.2, PZ],
        ring: { radius: [1.5, 3.2] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.9] },
        life: [0.6, 1.0],
        size: [0.014, 0.028],
        color: [VIOLET_HOT, AMBER_HOT, BLOOD_HOT],
        gravity: -0.4,
        drag: 0.8,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_CALM);
    tl.to(sky.storm, { value: 0.25, duration: 0.3 }, T_CALM - 0.1);
    tl.to(grass.light, { value: 0.45, duration: 0.3 }, T_CALM);
    tl.to(grass.rimC.value, { r: amberLin.r, g: amberLin.g, b: amberLin.b, duration: 0.3 }, T_CALM);
    tl.to(grass.wind, { value: 0.1, duration: 0.3 }, T_CALM);
    tl.to(grass.gustAmp, { value: 0, duration: 0.3 }, T_CALM);
    // the field sinks back into the basalt, the sky fades
    tl.to(sky.opacity, { value: 0, duration: 0.4, ease: 'power2.in' }, T_SINK - 0.04);
    tl.to(grass.sink, { value: 1, duration: 0.34, ease: 'power2.in' }, T_SINK);
    tl.call(() => {
      unHook();
      fx.remove(grass.mesh);
      fx.remove(sky.mesh);
      fx.remove(cross.mesh);
      fx.remove(sweep.mesh);
      fx.remove(blade.pivot);
      fx.remove(peril.mesh);
    }, [], T_CLEAN);

    settle(ctx, tl, T_SETTLE, 0.18);
    tl.to({}, { duration: 0.03 }, '>');
  },
};

export default ashinaCross;
