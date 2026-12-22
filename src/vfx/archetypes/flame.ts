import * as THREE from 'three/webgpu';
import {
  uniform,
  uv,
  float,
  vec3,
  mix,
  sin,
  cos,
  abs,
  dot,
  length,
  smoothstep,
  mx_noise_float,
  positionLocal,
  normalLocal,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import { reveal, enterFrom, settle, slabPoint, mixHex } from '../choreo';
import { DEVICE } from '../../engine/device';
import { W as SLAB_W, H as SLAB_H } from '../../engine/slabParts';
import type { Knob } from '../shared';
import { fireVolume, heatHaze } from '../volume';

/**
 * FLAME — "Rogo d'Archivio": the pedestal turns into a burner and the slab is born from the fire.
 *
 *  0.00  Primer — the vault dims and the key lamp sinks to a low ember glow. The brass bezel of
 *        the pedestal catches like a gas ring: two little flame fronts chase each other around
 *        the rim from the front to the back, while a ring of hot motes is sucked inward (the fire
 *        "inhales" its oxygen before the blast).
 *  0.14  IGNITION ("whoomp") — character SFX, a short hit-stop and FOV kick, a sheet of fire
 *        rolls over the disc, a fireball dome puffs up and a shower of embers is thrown up.
 *        A custom fire column (TSL: twisted, upward-scrolling 3D noise, a noisy wobbling outline,
 *        licking vertex sway, hollow sheath so the slab reads through it, colour ramp deep →
 *        character hue → hot → white-hot core; it freezes with hit-stop) roars out of the disc
 *        around an inner fx.pillar core; the disc becomes a bed of glowing coals; hot sparks,
 *        flame licks, a streaking ember stream curling upward, and dark soot curling off the
 *        flame tips just above the slab (drawn over the fire, so it silhouettes against it).
 *        Heat shimmer via chroma; the fire's light lives inside the column and flickers
 *        (fx.light + key pulses).
 *  0.20  The slab rises out of the pedestal, through the fire, turning to face the vault — a
 *        darkened silhouette inside the flames (slab.dim), lifted by the heat.
 *  0.62  PARTING — the flames are pushed aside: the column widens and recedes into the disc,
 *        an outward ring of fire licks, sparks and embers races across the disc, a hot ring rolls
 *        over the pedestal, the slab "un-chars" (dim → 0) with an emission pulse.
 *  0.74  Afterglow — the coals cool from hot to deep red, a few last licks die on the rim,
 *        a thin snuffed-wick wisp of smoke rises beside the slab.
 *  0.86  Timing joke: one stray ember lands on the slab's top corner and pops (tiny flare, a
 *        crackle sliced from the flame SFX).
 *  0.92  Settle (the heat-bob returns to rest); the coal bed is gone at 1.10. ~1.10 s.
 *
 * Every colour is derived from ctx.colors: warm hues are pushed toward orange/yellow-white,
 * cold hues (e.g. a blue primary) keep their hue and burn toward white (gently, so blue fire
 * never turns into ice); a dark secondary tints the smoke, a bright one becomes the spark /
 * ember colour (and, for cold fire, warms the coals).
 */

const T_IGNITE = 0.14;
const T_RISE = 0.2;
const RISE_D = 0.52;
const T_PART = 0.62;
const T_DIE = 0.74;
const T_WISP = 0.8;
const T_POP = 0.86;
const T_SETTLE = 0.92;
const T_END = 1.1;

/** Fire column geometry (world units, from the disc top). */
const COL_H = 3.0;
const COL_R0 = 0.74;
const COL_R1 = 0.3;
/** Brass bezel radius on the pedestal disc. */
const RIM_R = 0.9;
/** Height of the flame tips at full burn (just above the slab top, y ≈ 2.22). */
const TIPS_Y = 2.42;
/**
 * Offset of the stray-ember flare light from the slab corner: outward, up and BEHIND the face, so
 * it lights the frame edge and the air around the corner but never washes the glass / portrait.
 */
const POP_LIGHT_OFF = new THREE.Vector3(0.22, 0.14, -0.26);

type FUniform = THREE.UniformNode<'float', number>;

interface FlamePalette {
  /** Dark base of the flame (character hue, darkened). */
  deep: string;
  /** Character hue, vivid. */
  ember: string;
  /** Hot flame body. */
  hot: string;
  /** White-hot core. */
  core: string;
  /** Spark accent (secondary if bright enough). */
  spark: string;
  /** Glowing coals on the disc: dim cracks, hot cracks, cooled. */
  coalLo: string;
  coalHi: string;
  coalCool: string;
  /** Smoke tint (dark). */
  smoke: string;
  /** Smoke underside lit by the fire. */
  smoke2: string;
}

const _hsl = { h: 0, s: 0, l: 0 };

/** Brighten / saturate a colour so glows read even for very dark or desaturated palettes. */
function vivid(c: THREE.Color, minL: number, minS: number): string {
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  const s = _hsl.s > 0.12 ? Math.max(_hsl.s, minS) : _hsl.s;
  const out = new THREE.Color().setHSL(_hsl.h, s, Math.max(_hsl.l, minL), THREE.SRGBColorSpace);
  return `#${out.getHexString()}`;
}

function palette(ctx: EntranceContext): FlamePalette {
  const { primary, secondary } = ctx.colors;
  primary.getHSL(_hsl, THREE.SRGBColorSpace);
  const warm = _hsl.s < 0.12 || _hsl.h < 0.17 || _hsl.h > 0.9;
  const ember = vivid(primary, 0.42, 0.72);
  const hot = warm ? mixHex(ember, '#FFB04A', 0.5) : mixHex(ember, '#FFFFFF', 0.2);
  // cold fire keeps its hue: only a light push toward white, or it reads as frost
  const core = warm ? mixHex(hot, '#FFE9A6', 0.6) : mixHex(hot, '#FFFFFF', 0.35);
  const deep = mixHex(ember, '#000000', 0.5);
  secondary.getHSL(_hsl, THREE.SRGBColorSpace);
  const brightSecondary = _hsl.l > 0.3 && _hsl.s > 0.25;
  const spark = brightSecondary ? vivid(secondary, 0.5, 0.6) : hot;
  // cold fire burns on golden coals when the secondary allows it (Homelander: blue over gold);
  // never a blend of the two, which greys out into icy patches
  const goldCoals = !warm && brightSecondary;
  const coalLo = goldCoals ? mixHex(spark, '#000000', 0.45) : ember;
  const coalHi = goldCoals ? spark : hot;
  const coalCool = goldCoals ? mixHex(spark, '#000000', 0.62) : deep;
  const darkSecondary = _hsl.l < 0.22;
  const smoke = darkSecondary ? mixHex(secondary, '#000000', 0.25) : mixHex(primary, '#0A0908', 0.88);
  // underside lit by the fire, so it reads against the dark vault
  const smoke2 = mixHex(mixHex(smoke, '#4A3C33', 0.5), hot, 0.1);
  return { deep, ember, hot, core, spark, coalLo, coalHi, coalCool, smoke, smoke2 };
}

/* ── local TSL helpers ───────────────────────────────────────────────────── */

const facing = () => abs(dot(normalView, positionViewDirection));

function additiveMat(ctx: EntranceContext, side: THREE.Side): THREE.MeshBasicNodeMaterial {
  return ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

interface FireColumn {
  /** the column's root: its origin is the base on the disc, the timeline scales it */
  mesh: THREE.Object3D;
  /** 0..~1.3: how much of the column burns (lower = only the base, tongues retreat downward). */
  fuel: Knob;
  /** Global envelope 0..1. */
  amp: Knob;
}

/**
 * The hero flame: an open tapered cylinder whose surface is a twisted, upward-scrolling 3D
 * noise field (seamless — no UV seam facing the camera), thresholded by height so the base is
 * solid and the top breaks into tongues. A low-frequency radial wobble and a noisy silhouette
 * keep the outline broken all the way down; vertex sway makes the tips lick sideways.
 */
function fireColumn(ctx: EntranceContext, pal: FlamePalette, flow: FUniform): FireColumn {
  const { fx, pedestalTop } = ctx;
  const fuel = uniform(0);
  const amp = uniform(0);
  const mat = additiveMat(ctx, THREE.DoubleSide);
  const v = uv().y;
  const p0 = positionLocal;
  // upward-scrolling radial wobble (3D noise of the local position: seamless around the column)
  const wob = mx_noise_float(vec3(p0.x.mul(2.4), p0.y.mul(1.15).sub(flow.mul(3.4)), p0.z.mul(2.4)));
  mat.positionNode = p0
    .add(normalLocal.mul(wob.mul(v.mul(0.08).add(0.06))))
    .add(
      vec3(
        sin(v.mul(5.5).sub(flow.mul(6.0))).mul(v).mul(0.1),
        0,
        cos(v.mul(4.2).sub(flow.mul(4.6))).mul(v).mul(0.07),
      ),
    );
  const p = positionLocal;
  const a = flow.mul(0.9).add(p.y.mul(0.55));
  const ca = cos(a);
  const sa = sin(a);
  const rx = p.x.mul(ca).sub(p.z.mul(sa));
  const rz = p.x.mul(sa).add(p.z.mul(ca));
  // vertically stretched cells → flame-like streaks
  const q = vec3(rx.mul(3.8), p.y.mul(1.7).sub(flow.mul(4.2)), rz.mul(3.8));
  const n1 = mx_noise_float(q).mul(0.5).add(0.5);
  const n2 = mx_noise_float(q.mul(2.4).add(vec3(3.1, flow.mul(-2.2), 1.7))).mul(0.5).add(0.5);
  const dens = n1.mul(0.62).add(n2.mul(0.38));
  // base fill: solid at the root, but low enough that tongues start below mid-height and the
  // root is not a flat white-hot block
  const f = dens.add(float(1).sub(v).pow(0.85).mul(fuel).mul(0.66)).sub(0.85);
  const mask = smoothstep(0.0, 0.14, f);
  const heat = smoothstep(0.0, 0.75, f);
  const cDeep = uniform(new THREE.Color(pal.deep));
  const cEmber = uniform(new THREE.Color(pal.ember));
  const cHot = uniform(new THREE.Color(pal.hot));
  const cCore = uniform(new THREE.Color(pal.core));
  const c1 = mix(cDeep, cEmber, smoothstep(0.0, 0.3, heat));
  const c2 = mix(c1, cHot, smoothstep(0.3, 0.7, heat));
  const c3 = mix(c2, cCore, smoothstep(0.8, 1.0, heat));
  mat.colorNode = c3.mul(heat.mul(0.6).add(0.42)).mul(n2.mul(0.5).add(0.75)).mul(amp);
  // hollow sheath: thin where it faces the camera (the slab reads through it), dense at the
  // silhouette, soft at the very rim so the cylinder outline never shows
  const fc = facing();
  const sheath = mix(float(0.38), float(1.0), float(1).sub(fc).pow(0.55)).mul(smoothstep(0.0, 0.22, fc));
  // the dense silhouette is torn into fast vertical licks (no straight lampshade edge)
  const ne = mx_noise_float(vec3(rx.mul(7.0), p.y.mul(2.8).sub(flow.mul(5.6)), rz.mul(7.0))).mul(0.5).add(0.5);
  const edgeBreak = mix(float(1), smoothstep(0.3, 0.62, ne), float(1).sub(fc).pow(1.4));
  mat.opacityNode = mask
    .mul(sheath)
    .mul(edgeBreak)
    .mul(smoothstep(0.0, 0.1, v))
    .mul(amp)
    .min(1.0);
  const geo = new THREE.CylinderGeometry(COL_R1, COL_R0, COL_H, 64, 24, true);
  geo.translate(0, COL_H / 2, 0);
  const mesh = fx.add(new THREE.Mesh(geo, mat));
  mesh.position.set(pedestalTop.x, pedestalTop.y + 0.004, pedestalTop.z);
  mesh.scale.set(0.7, 0.04, 0.7);
  // drawn before the particle sprites (alpha 21 / additive 22): the soot is composited OVER the
  // fire and silhouettes against it instead of being washed out by it
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return { mesh, fuel, amp };
}

/**
 * The hero flame as a body of burning gas (computers): a raymarched column, hollow in the middle so the flames
 * lick round the slab instead of hiding it, white-hot at the root and sooty at the tips; the ray stops on the
 * slab, so the fire in front of it veils it and the fire behind it is hidden by it. Phones keep the sheath above.
 */
function fireBody(ctx: EntranceContext, pal: FlamePalette): FireColumn {
  const { fx, pedestalTop, slab } = ctx;
  const v = fireVolume(fx, {
    ramp: { deep: pal.deep, ember: pal.ember, hot: pal.hot, core: pal.core },
    radius: COL_R0,
    top: COL_R1,
    height: COL_H,
  });
  v.glow.value = 0.5;
  v.hollow.value = 0.7;
  v.fuel.value = 0;
  v.obj.position.set(pedestalTop.x, pedestalTop.y + 0.004, pedestalTop.z);
  v.obj.scale.set(0.7, 0.04, 0.7);
  v.volume.occludeWith(slab.body, SLAB_W / 2, SLAB_H / 2, slab.group);
  return { mesh: v.obj, fuel: v.fuel, amp: v.amp };
}

interface CoalBed {
  mesh: THREE.Mesh;
  amp: FUniform;
  /** 0 = hot, 1 = cooled to the deep tone. */
  cool: FUniform;
}

/**
 * The disc top turns into a scorched bed of glowing coals that slowly cools down: alpha-blended,
 * so the charred crust darkens the pale travertine disc (texture and contrast under the slab)
 * while the cracks glow in HDR.
 */
function coalBed(ctx: EntranceContext, pal: FlamePalette, flow: FUniform): CoalBed {
  const { fx, pedestalTop } = ctx;
  const amp = uniform(0);
  const cool = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const c = uv().sub(0.5).mul(2.0);
  const r = length(c);
  const n = mx_noise_float(vec3(c.mul(5.5), flow.mul(0.7))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(c.mul(14.0), flow.mul(1.3).add(5.0))).mul(0.5).add(0.5);
  const e = n.mul(0.7).add(n2.mul(0.3));
  const glow = smoothstep(0.48, 0.74, e);
  const hotCol = mix(uniform(new THREE.Color(pal.coalLo)), uniform(new THREE.Color(pal.coalHi)), glow);
  const lit = mix(hotCol, uniform(new THREE.Color(pal.coalCool)), cool).mul(glow.mul(1.7).add(0.15));
  const crust = uniform(new THREE.Color(pal.deep).multiplyScalar(0.14));
  mat.colorNode = mix(crust, lit, smoothstep(0.05, 0.6, glow));
  mat.opacityNode = mix(float(0.7), float(1.0), glow).mul(smoothstep(1.0, 0.86, r)).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.CircleGeometry(RIM_R, 64), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pedestalTop.x, pedestalTop.y + 0.0035, pedestalTop.z);
  mesh.renderOrder = 17;
  return { mesh, amp, cool };
}

/* ── choreography ────────────────────────────────────────────────────────── */

const flame: EntranceFn = (ctx, tl) => {
  const { fx, slab, character, pedestalTop } = ctx;
  const pal = palette(ctx);
  const base = pedestalTop.clone();
  // the fire's light lives inside the column, just behind the slab face: it pools warm light on
  // the table all around and rim-lights the slab without a specular hotspot on its glass
  // (high enough that the pale disc right below is not the brightest thing in the frame)
  const lightPos = base.clone().add(new THREE.Vector3(0, 1.85, -0.2));
  const puffAt = base.clone().add(new THREE.Vector3(0, 0.3, 0));
  // soot leaves the flame tips just above the slab top and curls inside the frame
  const smokeAt = new THREE.Vector3(base.x, TIPS_Y + 0.08, base.z - 0.12);
  const emberColors = [pal.spark, pal.core, pal.hot, pal.spark] as const;
  const popLight = new THREE.Vector3();
  const smokeColors = [pal.smoke2, pal.smoke2, pal.smoke] as const;

  // shared flame clock (scaled dt → the fire freezes during hit-stop)
  const flow = uniform(0);
  fx.onUpdate((dt) => {
    flow.value += dt;
  });
  const col = DEVICE.handheld ? fireColumn(ctx, pal, flow) : fireBody(ctx, pal);
  const bed = coalBed(ctx, pal, flow);
  // hot air over the fire bends what is behind it (where a copy of the frame is cheap: WebGPU under TRAA)
  const haze = heatHaze(fx, { w: 2.6, h: 3.8 });
  haze?.obj.position.set(base.x, base.y + 0.1, base.z - 0.15);
  // whatever happens (skip mid-way), the slab is never left charred
  fx.onDispose(() => {
    slab.dim.value = 0;
  });

  /* 0.00 — primer: the vault dims, the burner ring catches, the fire inhales */
  tl.call(() => {
    fx.ambience(0.35, 0.25);
    fx.key({ color: pal.deep, intensity: 0.4, duration: 0.09 });
    fx.pedestalGlow(pal.ember, 1.6, 0.12);
    fx.light(lightPos, { color: pal.ember, intensity: 5, attack: 0.12, duration: 0.12, distance: 6 });
  }, [], 0);
  const RIM_N = 7;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < RIM_N; i++) {
      const ang = Math.PI / 2 + side * (i / (RIM_N - 1)) * Math.PI;
      const at = new THREE.Vector3(base.x + Math.cos(ang) * RIM_R, base.y + 0.03, base.z + Math.sin(ang) * RIM_R);
      tl.call(() => {
        fx.burst({
          count: 3,
          at,
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.9, 1.6] },
          life: [0.26, 0.38],
          size: [0.2, 0.3],
          endScale: 0.25,
          color: [pal.hot, pal.ember],
          gravity: -3,
          drag: 1.5,
          shape: 'smoke',
          stretch: 0.5,
          intensity: [1.6, 2.2],
        });
        fx.burst({
          count: 1,
          at,
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1, 2] },
          life: [0.3, 0.5],
          size: [0.03, 0.05],
          color: pal.core,
          gravity: -1,
          shape: 'ember',
          hot: 0.8,
          intensity: 3,
        });
      }, [], 0.005 + i * 0.016);
    }
  }
  tl.call(() => {
    fx.burst({
      count: 44,
      at: base.clone().setY(base.y + 0.18),
      ring: { radius: [1.3, 2.0] },
      velocity: { radial: [-7, -5] },
      life: [0.16, 0.22],
      size: [0.02, 0.035],
      color: [pal.hot, pal.core],
      shape: 'spark',
      stretch: 0.045,
      intensity: 2,
    });
  }, [], 0.04);

  /* 0.14 — IGNITION */
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_flame', { volume: 1 });
    fx.pillar(base, { color: pal.ember, radius: 0.22, height: 2.1, duration: 0.6, intensity: 1.0, swirl: 2.6 });
    fx.shake(0.14);
    fx.fov(2.5);
    fx.hitStop(0.045, 0.12);
    fx.light(lightPos, { color: pal.hot, intensity: 16, duration: 0.4, distance: 7 });
    fx.key({ color: pal.hot, intensity: 1.1, angle: 0.34, duration: 0.12 });
    fx.pedestalGlow(pal.hot, 2, 0.08);
    fx.haze(pal.hot, 0.25, 0.9);
    fx.post('chroma', 0.0045, 0.12);
    // whoomp: a sheet of fire rolls over the disc, a fireball puffs up
    fx.shockwave(base.clone().setY(base.y + 0.03), { color: pal.ember, radius: 1.5, duration: 0.32, facing: 'y', intensity: 2.2, thickness: 0.2 });
    fx.burst({
      count: 16,
      at: puffAt,
      spread: 0.3,
      velocity: { dir: [0, 1, 0], cone: 0.9, speed: [2, 4] },
      life: [0.3, 0.45],
      size: [0.45, 0.75],
      endScale: 0.3,
      color: [pal.hot, pal.ember],
      gravity: -3,
      drag: 3,
      shape: 'smoke',
      intensity: [0.7, 1.0],
    });
    // hot sparks
    fx.burst({
      count: 30,
      at: puffAt,
      spread: 0.2,
      velocity: { dir: [0, 1, 0], cone: 0.6, speed: [3, 7] },
      life: [0.3, 0.6],
      size: [0.025, 0.05],
      color: [pal.core, pal.spark, pal.hot],
      gravity: 2,
      drag: 1.5,
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3,
    });
    // the eruption throws a shower of embers
    fx.burst({
      count: 32,
      at: puffAt,
      spread: 0.25,
      velocity: { dir: [0, 1, 0], cone: 0.5, speed: [3, 6], swirl: [0.3, 1.0] },
      life: [0.55, 0.95],
      size: [0.06, 0.11],
      endScale: 0.35,
      color: emberColors,
      gravity: 1.2,
      drag: 1.6,
      shape: 'ember',
      stretch: 0.1,
      hot: 0.7,
      intensity: [2.6, 3.6],
    });
    // flame licks hugging the column
    fx.stream({
      rate: 70,
      duration: 0.5,
      count: 0,
      at: base.clone().setY(base.y + 0.05),
      ring: { radius: [0.1, 0.6] },
      velocity: { dir: [0, 1, 0], cone: 0.15, speed: [1.2, 2.4], swirl: [0.3, 0.8] },
      life: [0.3, 0.5],
      size: [0.22, 0.42],
      endScale: 0.15,
      color: [pal.hot, pal.ember, pal.ember],
      gravity: -5,
      drag: 1.5,
      shape: 'smoke',
      stretch: 0.35,
      intensity: [0.5, 0.9],
    });
    // embers streaming upward, streaked by their own speed
    fx.stream({
      rate: 120,
      duration: 0.8,
      count: 0,
      at: base.clone().setY(base.y + 0.2),
      ring: { radius: [0.05, 0.8] },
      velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.4, 3.2], radial: [0.1, 0.6], swirl: [0.4, 1.4] },
      life: [0.6, 1.1],
      size: [0.05, 0.1],
      endScale: 0.35,
      color: emberColors,
      gravity: -1.2,
      drag: 1.1,
      shape: 'ember',
      stretch: 0.12,
      hot: 0.6,
      intensity: [2.5, 4],
    });
  }, [], T_IGNITE);

  // column: erupt, roar, (parted later)
  tl.to(col.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'expo.out' }, T_IGNITE);
  tl.to(col.amp, { value: 1, duration: 0.08, ease: 'power2.out' }, T_IGNITE);
  tl.to(col.fuel, { value: 1.3, duration: 0.12, ease: 'power2.out' }, T_IGNITE);
  tl.to(col.fuel, { value: 1.0, duration: 0.3, ease: 'sine.inOut' }, T_IGNITE + 0.12);
  tl.to(bed.amp, { value: 0.9, duration: 0.12, ease: 'power2.out' }, T_IGNITE);
  if (haze) tl.to(haze.amp, { value: 1, duration: 0.2, ease: 'power2.out' }, T_IGNITE);

  // dark soot curling off the flame tips, just above the slab (in frame, over the bright fire)
  tl.call(() => {
    fx.stream({
      rate: 46,
      duration: 0.5,
      count: 0,
      at: smokeAt,
      ring: { radius: [0.1, 0.45] },
      spread: [0.16, 0.08, 0.06],
      velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.22, 0.48], swirl: [0.7, 1.3] },
      life: [0.8, 1.1],
      size: [0.24, 0.42],
      endScale: 2.6,
      color: smokeColors,
      gravity: -0.35,
      drag: 1.0,
      shape: 'smoke',
      blend: 'alpha',
      spin: [-1.6, 1.6],
      intensity: [0.55, 0.72],
    });
  }, [], T_IGNITE + 0.1);
  // two thicker puffs while the fire peaks
  for (const t of [0.3, 0.45]) {
    tl.call(() => {
      fx.burst({
        count: 8,
        at: smokeAt,
        spread: [0.4, 0.08, 0.14],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.3, 0.6], swirl: [0.6, 1.2] },
        life: [0.7, 1.0],
        size: [0.3, 0.5],
        endScale: 2.2,
        color: smokeColors,
        gravity: -0.35,
        drag: 1.0,
        shape: 'smoke',
        blend: 'alpha',
        spin: [-1.8, 1.8],
        intensity: [0.6, 0.75],
      });
    }, [], t);
  }

  // flickering light + heat shimmer
  const flick: readonly [number, number, number][] = [
    [0.3, 16, 0.06],
    [0.4, 22, -0.08],
    [0.5, 14, 0.04],
  ];
  for (const [t, inten, dx] of flick) {
    const at = lightPos.clone().add(new THREE.Vector3(dx, (inten - 16) * 0.01, 0));
    tl.call(() => {
      fx.light(at, { color: inten > 18 ? pal.hot : pal.ember, intensity: inten * 0.7, attack: 0.03, duration: 0.13, distance: 7 });
      fx.key({ intensity: 0.8 + (inten - 14) * 0.05, duration: 0.05 });
    }, [], t);
  }
  tl.call(() => fx.post('chroma', 0.002, 0.08), [], 0.34);
  tl.call(() => fx.post('chroma', 0.005, 0.08), [], 0.44);

  /* 0.20 — the slab rises out of the pedestal, through the fire */
  reveal(ctx, tl, T_RISE);
  tl.set(slab.dim, { value: 0.7 }, T_RISE);
  enterFrom(ctx, tl, T_RISE, { offset: [0, -1.15, 0], rot: [0.22, -0.55, 0], scale: 0.84, duration: RISE_D, ease: 'power2.out', rotEase: 'power3.out' });

  /* 0.62 — PARTING */
  tl.call(() => {
    // the flames are pushed aside: a ring of licks starts at the column wall and races outward
    // (not from the centre, so the disc under the slab is not washed into a flat plate)
    fx.burst({
      count: 42,
      at: base.clone().setY(base.y + 0.06),
      ring: { radius: [0.45, 0.7] },
      velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.4, 1.0], radial: [3.2, 5.2] },
      life: [0.26, 0.42],
      size: [0.22, 0.36],
      endScale: 0.35,
      color: [pal.ember, pal.hot, pal.ember],
      gravity: -1.5,
      drag: 3.2,
      shape: 'smoke',
      stretch: 0.35,
      intensity: [0.85, 1.2],
    });
    fx.burst({
      count: 34,
      at: base.clone().setY(base.y + 0.08),
      ring: { radius: 0.4 },
      velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1, 2.5], radial: [4, 8] },
      life: [0.25, 0.5],
      size: [0.022, 0.045],
      color: [pal.core, pal.spark],
      gravity: 6,
      drag: 2,
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3,
    });
    // the parted fire throws its last embers outward and up
    fx.burst({
      count: 22,
      at: base.clone().setY(base.y + 0.1),
      ring: { radius: [0.35, 0.6] },
      velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.6, 3.2], radial: [1.2, 2.6] },
      life: [0.5, 0.85],
      size: [0.055, 0.1],
      endScale: 0.35,
      color: emberColors,
      gravity: 0.6,
      drag: 1.4,
      shape: 'ember',
      stretch: 0.1,
      hot: 0.7,
      intensity: [2.4, 3.4],
    });
    fx.shockwave(base.clone().setY(base.y + 0.02), { color: pal.hot, radius: 2.3, duration: 0.42, facing: 'y', intensity: 2.6, thickness: 0.1 });
    fx.light(lightPos, { color: pal.hot, intensity: 11, duration: 0.45, distance: 7 });
    fx.shake(0.1);
    fx.key({ color: mixHex(pal.hot, '#FFE9CF', 0.35), intensity: 1.05, duration: 0.4 });
    fx.post('chroma', 0, 0.3);
    fx.pedestalGlow(pal.ember, 1.6, 0.5);
    slab.pulse(3, 0.6);
  }, [], T_PART);
  tl.to(col.mesh.scale, { x: 1.9, z: 1.9, y: 0.45, duration: 0.34, ease: 'power2.out' }, T_PART);
  // the fuel drops at once, so the widened bowl is torn into tongues instead of a solid plate
  tl.to(col.fuel, { value: -0.1, duration: 0.3, ease: 'power1.out' }, T_PART);
  tl.to(col.amp, { value: 0, duration: 0.22, ease: 'power1.in' }, T_PART + 0.08);
  tl.call(() => fx.remove(col.mesh), [], T_PART + 0.36);
  if (haze) {
    tl.to(haze.amp, { value: 0, duration: 0.4, ease: 'power1.in' }, T_PART);
    tl.call(() => fx.remove(haze.obj), [], T_PART + 0.42);
  }
  tl.to(slab.dim, { value: 0, duration: 0.28, ease: 'power2.out' }, T_PART);
  tl.to(bed.amp, { value: 0.95, duration: 0.06 }, T_PART);
  tl.to(bed.cool, { value: 1, duration: 0.3, ease: 'power1.out' }, T_PART + 0.06);
  tl.to(bed.amp, { value: 0, duration: 0.36, ease: 'power2.in' }, T_PART + 0.1);
  // heat-bob: the slab is lifted a hair by the updraft, then settles
  tl.to(slab.body.position, { y: 0.035, duration: 0.1, ease: 'sine.out' }, T_RISE + RISE_D - 0.02);
  tl.to(slab.body.position, { y: 0, duration: 0.12, ease: 'sine.inOut' }, T_RISE + RISE_D + 0.08);

  /* 0.74 — afterglow: last licks die on the rim, a snuffed-wick wisp */
  tl.call(() => {
    fx.burst({
      count: 10,
      at: base.clone().setY(base.y + 0.03),
      ring: { radius: [0.5, 0.85] },
      velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.4, 0.8] },
      life: [0.18, 0.3],
      size: [0.08, 0.14],
      endScale: 0.3,
      color: [pal.ember, pal.hot],
      gravity: -1.5,
      drag: 2,
      shape: 'smoke',
      intensity: 1,
    });
  }, [], T_DIE);
  tl.call(() => {
    fx.stream({
      rate: 18,
      duration: 0.2,
      count: 0,
      at: [base.x + 0.64, base.y + 0.06, base.z + 0.42],
      spread: 0.02,
      velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.3, 0.5] },
      life: [0.6, 0.9],
      size: [0.06, 0.12],
      endScale: 3,
      color: [pal.smoke2, '#6B6460'],
      gravity: -0.4,
      drag: 0.8,
      shape: 'smoke',
      blend: 'alpha',
      spin: [-1, 1],
      intensity: 0.3,
    });
  }, [], T_WISP);

  /* 0.86 — a stray ember lands on the slab's top corner and pops */
  tl.call(() => {
    const at = slabPoint(ctx, 0.46, 0.76, 0.08, new THREE.Vector3());
    fx.burst({
      count: 1,
      at,
      velocity: { dir: [0.3, 1, 0], cone: 0.2, speed: 0.6 },
      life: 0.7,
      size: 0.16,
      endScale: 0.3,
      color: pal.core,
      gravity: -0.8,
      drag: 1,
      shape: 'ember',
      hot: 1,
      intensity: 4,
    });
    // a tiny flare: three little flame licks
    fx.burst({
      count: 3,
      at,
      spread: 0.03,
      velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.5, 1.0] },
      life: [0.18, 0.28],
      size: [0.08, 0.12],
      endScale: 0.3,
      color: [pal.hot, pal.ember],
      gravity: -2,
      drag: 1.5,
      shape: 'smoke',
      stretch: 0.3,
      intensity: [1.4, 1.9],
    });
    fx.burst({
      count: 12,
      at,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 3] },
      life: [0.18, 0.34],
      size: [0.022, 0.04],
      color: [pal.core, pal.spark],
      gravity: 5,
      drag: 2,
      shape: 'spark',
      stretch: 0.04,
      hot: 1,
      intensity: 3,
    });
    fx.light(popLight.copy(at).add(POP_LIGHT_OFF), { color: pal.hot, intensity: 8, duration: 0.18, distance: 2.5 });
    // crackle: a short, faster slice of the flame's own attack (diegetic, not a UI tick)
    fx.sfx('vfx_flame', { offset: 0.02, duration: 0.1, volume: 0.3, rate: 1.25, pitchJitter: 0.08 });
  }, [], T_POP);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.62);
  settle(ctx, tl, T_SETTLE, 0.14);
  // the coal bed is gone at the very end (this call also marks the timeline's end)
  tl.call(() => fx.remove(bed.mesh), [], T_END);
};

export default flame;
