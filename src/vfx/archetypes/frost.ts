import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  uniform,
  float,
  vec2,
  vec3,
  uv,
  abs,
  dot,
  length,
  smoothstep,
  atan,
  fract,
  floor,
  mix,
  normalView,
  positionViewDirection,
  positionLocal,
  positionWorld,
  mx_noise_float,
  mx_worley_noise_vec2,
} from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import { reveal, enterFrom, settle, squash, rattle, mixHex } from '../choreo';
import { PEDESTAL, SLAB } from '../../engine/layout';

/**
 * FROST — "Cristallizzazione": the vault holds its breath, the cold rolls in and the slab is
 * born inside a block of ice.
 *
 *  0.00  Cold breath — the key lamp cools to a pale, character-tinted white and narrows, the room
 *        dims a touch and desaturates, the pedestal channel turns icy. Low alpha mist rolls in
 *        over the basalt from every side, swirling toward the pedestal; a cold fill light rises.
 *  0.04  Hoarfrost — a crystalline frost decal (worley plates + radial needle frost, bright
 *        freezing front) creeps across the travertine disc and out over the basalt.
 *  0.04  Spike ring — eleven faceted ice crystals (custom hexagonal prisms, flat-shaded icy
 *        material with fake facet light, fresnel rim and a travelling glint) burst out of the
 *        milled ring with back.out, chaining from the back of the pedestal round to the front;
 *        smaller crystals sprout on the basalt as the frost front passes them.
 *  0.10  Encasing — the slab rises out of the disc, dimmed, while a frosted crystal shell
 *        freezes upward around it (clip front with a glowing freezing line) and the slab glass
 *        fogs over with window-frost.
 *  0.46  Strain — a crack network races across the shell from one point (clash_crack), the slab
 *        trembles inside, the key lamp sinks; the cracked block flares white-hot and the moment
 *        freezes (hit-stop hold just BEFORE the break: anticipation, then release).
 *  0.62  SHATTER — character SFX + glass transient: the shell bursts into 40 real tumbling 3D
 *        ice flakes that glint as they spin and skitter/bounce on the stone, plus glinting shard
 *        particles, secondary-coloured star glints, a frost ring on the disc, a cold backlight
 *        flash and a mist puff. The slab "thaws" (dim → 0, pulse) and its fogged glass clears
 *        from the centre outward with a sparkling melt edge (corners last, like a real window).
 *  0.76  The spikes sink back into the stone one after another, exhaling frost dust; snow motes
 *        drift down; the hoarfrost sublimates slowly; a glint sweeps the clean glass.
 *  0.92  Timing joke: a tiny icicle that formed under the slab's bottom edge lets go, drops onto
 *        the disc and "tinks" into sparkles.
 *  0.98  Settle. ~1.16 s.
 *
 * Every colour derives from ctx.colors: the ice is the primary pushed bright, cores/edges mix it
 * toward white, shadowed facets toward black; the secondary becomes the glint accent when it is
 * bright enough (Frieren's gold, Sub-Zero's pale ice).
 */

const T_COLD = 0.0;
const T_SPIKES = 0.04;
const T_REVEAL = 0.1;
const T_CRACK = 0.46;
const T_SHATTER = 0.62;
const T_SINK = 0.76;
const T_DROP = 0.92;
const T_SETTLE = 0.98;

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
/** Fake key light direction in view space for crystal facets (upper left, toward the viewer). */
const FACET_L = new THREE.Vector3(-0.42, 0.78, 0.46).normalize();

type FUniform = THREE.UniformNode<'float', number>;

/* ── palette ─────────────────────────────────────────────────────────────── */

interface FrostPalette {
  /** Crystal body (primary pushed bright). */
  ice: string;
  /** Near-white edges, cracks, cores. */
  core: string;
  /** Shadowed facets. */
  deep: string;
  /** Pale fog. */
  mist: string;
  /** Darker fog accent. */
  mist2: string;
  /** Glint accent (secondary if bright enough). */
  glint: string;
  /** Hoarfrost on the stone. */
  frost: string;
  /** Cold key-lamp colour. */
  key: string;
}

const _hsl = { h: 0, s: 0, l: 0 };

/** Brighten / saturate a colour so glows read even for very dark or grey palettes. */
function vivid(c: THREE.Color, minL: number, minS: number): string {
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  const s = _hsl.s > 0.1 ? Math.max(_hsl.s, minS) : _hsl.s;
  const out = new THREE.Color().setHSL(_hsl.h, s, Math.max(_hsl.l, minL), THREE.SRGBColorSpace);
  return `#${out.getHexString()}`;
}

/** Same hue, saturation at least `minS` (unless grey), lightness forced to `l`. */
function tone(c: THREE.Color, minS: number, l: number): string {
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  const s = _hsl.s > 0.1 ? Math.max(_hsl.s, minS) : _hsl.s;
  return `#${new THREE.Color().setHSL(_hsl.h, s, l, THREE.SRGBColorSpace).getHexString()}`;
}

function palette(ctx: EntranceContext): FrostPalette {
  const { primary, secondary } = ctx.colors;
  primary.getHSL(_hsl, THREE.SRGBColorSpace);
  // pale primaries (Frieren's mint) still give a coloured crystal; dark ones are lifted
  const ice = tone(primary, 0.58, Math.min(0.62, Math.max(0.5, _hsl.l)));
  const deep = tone(primary, 0.62, 0.17);
  const core = mixHex(ice, '#FFFFFF', 0.74);
  const mist = mixHex(ice, '#FFFFFF', 0.6);
  const mist2 = mixHex(mist, deep, 0.3);
  secondary.getHSL(_hsl, THREE.SRGBColorSpace);
  const glint = _hsl.l > 0.42 ? mixHex(vivid(secondary, 0.55, 0.5), '#FFFFFF', 0.3) : core;
  const frost = mixHex(ice, '#FFFFFF', 0.45);
  const key = mixHex(ice, '#FFFFFF', 0.45);
  return { ice, core, deep, mist, mist2, glint, frost, key };
}

/* ── geometry ────────────────────────────────────────────────────────────── */

const r = (a: number) => (Math.random() * 2 - 1) * a;

/** Push a triangle, flipping it so that it faces away from `inside` (convex shapes). */
function pushTri(out: number[], a: number[], b: number[], c: number[], inside: readonly number[]): void {
  const ux = b[0]! - a[0]!;
  const uy = b[1]! - a[1]!;
  const uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!;
  const vy = c[1]! - a[1]!;
  const vz = c[2]! - a[2]!;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const cx = (a[0]! + b[0]! + c[0]!) / 3 - inside[0]!;
  const cy = (a[1]! + b[1]! + c[1]!) / 3 - inside[1]!;
  const cz = (a[2]! + b[2]! + c[2]!) / 3 - inside[2]!;
  if (nx * cx + ny * cy + nz * cz >= 0) out.push(...a, ...b, ...c);
  else out.push(...a, ...c, ...b);
}

function flatGeometry(pos: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Faceted crystal: a slightly irregular prism (radius 1 at y=0) that tapers to a shoulder and a
 * pointed tip at y=1. Flat normals → every facet catches the light on its own.
 */
function crystalGeometry(sides = 6): THREE.BufferGeometry {
  const a0 = Math.random() * TAU;
  const shoulder = 0.62 + r(0.08);
  const base: number[][] = [];
  const sh: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const a = a0 + (i / sides) * TAU + r(0.18);
    const r0 = 1 + r(0.12);
    const r1 = 0.86 + r(0.08);
    base.push([Math.cos(a) * r0, -0.06, Math.sin(a) * r0]);
    sh.push([Math.cos(a) * r1, shoulder + r(0.07), Math.sin(a) * r1]);
  }
  const tip = [r(0.16), 1, r(0.16)];
  const inside = [0, 0.4, 0];
  const pos: number[] = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushTri(pos, base[i]!, base[j]!, sh[j]!, inside);
    pushTri(pos, base[i]!, sh[j]!, sh[i]!, inside);
    pushTri(pos, sh[i]!, sh[j]!, tip, inside);
  }
  return flatGeometry(pos);
}

/**
 * The encasing gem around the slab, built directly in slab-local metres (no mesh scale, so
 * positionLocal is metric for the freeze front and the crack network): a 7-sided prism stretched
 * across the slab face with pointed ends above and below.
 */
function shellGeometry(): THREE.BufferGeometry {
  const sides = 7;
  const sx = 0.86;
  const sz = 0.36;
  const a0 = Math.PI / 2 + r(0.15);
  const lo: number[][] = [];
  const hi: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const a = a0 + (i / sides) * TAU + r(0.12);
    const k0 = 1 + r(0.07);
    const k1 = 1 + r(0.07);
    lo.push([Math.cos(a) * sx * k0, -0.7 + r(0.06), Math.sin(a) * sz * k0]);
    hi.push([Math.cos(a) * sx * k1, 0.72 + r(0.06), Math.sin(a) * sz * k1]);
  }
  const top = [0.07 + r(0.05), 1.22, r(0.04)];
  const bot = [r(0.06), -1.2, r(0.04)];
  const inside = [0, 0, 0];
  const pos: number[] = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushTri(pos, lo[i]!, lo[j]!, hi[j]!, inside);
    pushTri(pos, lo[i]!, hi[j]!, hi[i]!, inside);
    pushTri(pos, hi[i]!, hi[j]!, top, inside);
    pushTri(pos, lo[i]!, lo[j]!, bot, inside);
  }
  return flatGeometry(pos);
}

/** Small irregular flake (flattened triangular bipyramid), ~1 unit long. */
function shardGeometry(): THREE.BufferGeometry {
  const L = 0.5 + Math.random() * 0.7;
  const flat = 0.3 + Math.random() * 0.25;
  const top = [r(0.1), L, r(0.05) * flat];
  const bot = [r(0.1), -L * 0.7, r(0.05) * flat];
  const e = [
    [0.42 + r(0.12), r(0.15), r(0.1) * flat],
    [-0.3 + r(0.1), r(0.15), 0.4 * flat],
    [-0.25 + r(0.1), r(0.15), -0.42 * flat],
  ];
  const inside = [0, 0, 0];
  const pos: number[] = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    pushTri(pos, top, e[i]!, e[j]!, inside);
    pushTri(pos, bot, e[j]!, e[i]!, inside);
  }
  return flatGeometry(pos);
}

/* ── materials ───────────────────────────────────────────────────────────── */

interface IceMat {
  material: THREE.MeshBasicNodeMaterial;
  /** Global opacity. */
  env: FUniform;
  /** Colour multiplier (HDR). */
  glow: FUniform;
  /** Local-y position of the travelling glint band. */
  glint: FUniform;
}

/** Shared crystal look: tinted body, fake facet light, fresnel rim, facet sparkle, glint band. */
function iceNodes(pal: FrostPalette) {
  const env = uniform(1);
  const glow = uniform(1);
  const glint = uniform(-9);
  const ice = uniform(new THREE.Color(pal.ice));
  const deep = uniform(new THREE.Color(pal.deep));
  const core = uniform(new THREE.Color(pal.core));
  const facing = abs(dot(normalView, positionViewDirection));
  const rim = float(1).sub(facing).pow(2.0);
  const facet = dot(normalView, vec3(FACET_L.x, FACET_L.y, FACET_L.z)).mul(0.5).add(0.5);
  const spark = smoothstep(0.84, 0.97, facet);
  const sweep = smoothstep(0.1, 0.0, abs(positionLocal.y.sub(glint)));
  const body = mix(deep, ice, facet.pow(1.3));
  return { env, glow, glint, core, rim, spark, sweep, body };
}

function iceMaterial(ctx: EntranceContext, pal: FrostPalette): IceMat {
  const n = iceNodes(pal);
  const mat = ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide, blending: THREE.NormalBlending }),
  );
  // hoarfrost at the root of each crystal, clear tinted ice toward the tip
  const rootFrost = smoothstep(0.5, 0.0, positionLocal.y);
  mat.colorNode = n.body
    .mul(1.25)
    .add(n.core.mul(n.rim.mul(1.0).add(n.spark.mul(1.7)).add(n.sweep.mul(3.0)).add(rootFrost.mul(0.55))))
    .mul(n.glow);
  mat.opacityNode = float(0.3)
    .add(n.rim.mul(0.45))
    .add(n.spark.mul(0.3))
    .add(rootFrost.mul(0.3))
    .add(n.sweep.mul(0.5))
    .min(1.0)
    .mul(n.env);
  return { material: mat, env: n.env, glow: n.glow, glint: n.glint };
}

interface ShellMat extends IceMat {
  /** Freeze front (local y): the shell exists below it. */
  front: FUniform;
  /** Radius of the crack network around the impact point. */
  crack: FUniform;
}

const CRACK_ORIGIN = new THREE.Vector3(0.12, 0.34, 0.34);

function shellMaterial(ctx: EntranceContext, pal: FrostPalette): ShellMat {
  const n = iceNodes(pal);
  const front = uniform(-1.4);
  const crack = uniform(0);
  const p = positionLocal;
  const grown = smoothstep(front.add(0.012), front.sub(0.03), p.y);
  const band = smoothstep(0.09, 0.0, abs(p.y.sub(front))).mul(smoothstep(-1.3, -1.0, front)).mul(smoothstep(1.35, 1.1, front));
  const fn = mx_noise_float(p.mul(vec3(4.2, 2.4, 4.2))).mul(0.5).add(0.5);
  const frosty = smoothstep(0.38, 0.85, fn);
  const w = mx_worley_noise_vec2(p.mul(4.6));
  const lines = smoothstep(0.055, 0.0, w.y.sub(w.x));
  const dC = length(p.sub(vec3(CRACK_ORIGIN.x, CRACK_ORIGIN.y, CRACK_ORIGIN.z)));
  const cracked = lines.mul(smoothstep(crack, crack.sub(0.1), dC));
  const mat = ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide, blending: THREE.NormalBlending }),
  );
  mat.colorNode = n.body
    .add(n.core.mul(n.rim.mul(1.1).add(n.spark.mul(1.6)).add(frosty.mul(0.4)).add(band.mul(4.0)).add(cracked.mul(5.0)).add(n.sweep.mul(2.5))))
    .mul(n.glow);
  const solid = float(0.24).add(frosty.mul(0.34)).add(n.rim.mul(0.42)).add(n.spark.mul(0.22)).add(cracked.mul(0.7));
  mat.opacityNode = solid.mul(grown).add(band.mul(0.85)).min(1.0).mul(n.env);
  return { material: mat, env: n.env, glow: n.glow, glint: n.glint, front, crack };
}

interface GlassFrost {
  material: THREE.MeshBasicNodeMaterial;
  /** 0..1 how frosted the glass is. */
  amount: FUniform;
  /** Radius (normalised face units, corners ≈ 1.4) of the cleared hole. */
  clear: FUniform;
}

/** Window-frost on the slab glass that clears from the centre outward with a sparkling melt edge. */
function glassFrostMaterial(ctx: EntranceContext, pal: FrostPalette): GlassFrost {
  const amount = uniform(0);
  const clear = uniform(-0.3);
  const frost = uniform(new THREE.Color(pal.frost));
  const core = uniform(new THREE.Color(pal.core));
  const u = uv();
  const q = u.sub(0.5).mul(2.0);
  const d = length(q);
  const m = u.mul(vec2(SLAB.W, SLAB.H));
  const nz = mx_noise_float(vec3(m.mul(7.0), 0.0));
  const w1 = mx_worley_noise_vec2(m.mul(9.0));
  const ferns = smoothstep(0.07, 0.0, w1.y.sub(w1.x));
  const w2 = mx_worley_noise_vec2(m.mul(23.0));
  const fine = smoothstep(0.06, 0.0, w2.y.sub(w2.x));
  const edge = smoothstep(0.25, 1.25, d);
  const dd = d.add(nz.mul(0.12));
  const keep = smoothstep(clear.sub(0.02), clear.add(0.14), dd);
  const melt = smoothstep(0.08, 0.0, abs(dd.sub(clear)));
  const density = float(0.3).add(nz.mul(0.12)).add(ferns.mul(0.42)).add(fine.mul(0.22)).add(edge.mul(0.3));
  const mat = ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide, blending: THREE.NormalBlending }),
  );
  mat.colorNode = frost.mul(0.62).add(core.mul(ferns.mul(0.35).add(melt.mul(3.0))));
  mat.opacityNode = density.mul(keep).add(melt.mul(0.7)).mul(amount).min(0.78);
  return { material: mat, amount, clear };
}

interface GroundFrost {
  material: THREE.MeshBasicNodeMaterial;
  /** Radius (world units from the pedestal axis) of the freezing front. */
  front: FUniform;
  fade: FUniform;
}

/** Hoarfrost on the stone: crystalline plates + radial needle frost + a bright freezing front. */
function groundFrostMaterial(ctx: EntranceContext, pal: FrostPalette, gain: number, alpha: number, tint: string, front: FUniform, fade: FUniform): GroundFrost {
  const frost = uniform(new THREE.Color(tint));
  const core = uniform(new THREE.Color(pal.core));
  const p = positionWorld.xz.sub(vec2(PEDESTAL.x, PEDESTAL.z));
  const rr = length(p);
  const ang = atan(p.y, p.x);
  const nz = mx_noise_float(vec3(p.mul(2.3), 0.0));
  const w1 = mx_worley_noise_vec2(p.mul(5.5));
  const plates = smoothstep(0.06, 0.0, w1.y.sub(w1.x));
  const w2 = mx_worley_noise_vec2(p.mul(14.0));
  const fine = smoothstep(0.05, 0.0, w2.y.sub(w2.x));
  const N = 72;
  const sa = ang.mul(N / TAU).add(nz.mul(0.6));
  const idx = floor(sa);
  const needleLen = mx_noise_float(vec3(idx.mul(0.73), 3.1, 0.5)).mul(0.5).add(0.5).mul(1.4).add(1.25);
  const needle = smoothstep(0.018, 0.0, abs(fract(sa).sub(0.5)).mul(rr.mul(TAU / N))).mul(smoothstep(needleLen, needleLen.sub(0.45), rr));
  const dens = smoothstep(2.9, 1.0, rr);
  const dd = rr.add(nz.mul(0.12));
  const vis = smoothstep(front, front.sub(0.32), dd);
  const band = smoothstep(0.12, 0.0, abs(dd.sub(front))).mul(smoothstep(0.08, 0.3, front)).mul(smoothstep(2.95, 2.4, front));
  const mottle = smoothstep(0.1, 0.75, nz).mul(0.16);
  const mat = ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide, blending: THREE.NormalBlending }),
  );
  mat.colorNode = frost.mul(gain).add(core.mul(band.mul(1.6).add(needle.mul(0.6 * gain))));
  mat.opacityNode = plates
    .mul(0.5)
    .add(fine.mul(0.28))
    .add(needle.mul(0.55))
    .add(mottle)
    .mul(dens)
    .mul(vis)
    .add(band.mul(0.4).mul(dens))
    .mul(fade)
    .mul(alpha)
    .min(0.9);
  return { material: mat, front, fade };
}

/* ── choreography ────────────────────────────────────────────────────────── */

interface Crystal {
  mesh: THREE.Mesh;
  len: number;
  thick: number;
  t: number;
  base: THREE.Vector3;
  tip: THREE.Vector3;
}

const frost: EntranceFn = (ctx, tl) => {
  const { fx, slab, rest, character, pedestalTop } = ctx;
  const pal = palette(ctx);
  const centre = rest.position.clone();
  const discY = PEDESTAL.discTopY;
  const ped = new THREE.Vector3(PEDESTAL.x, 0.12, PEDESTAL.z);

  /* ── build (all hidden / zero-scale until their beat) ── */

  // hoarfrost decals: disc top + basalt annulus (hidden under the travertine panels by depth)
  const gfFront = uniform(0);
  const gfFade = uniform(1);
  const gfDisc = groundFrostMaterial(ctx, pal, 0.75, 0.55, pal.ice, gfFront, gfFade);
  const gf = groundFrostMaterial(ctx, pal, 1.1, 1, pal.frost, gfFront, gfFade);
  const discFrost = fx.add(new THREE.Mesh(new THREE.CircleGeometry(0.905, 96), gfDisc.material));
  discFrost.rotation.x = -Math.PI / 2;
  discFrost.position.set(PEDESTAL.x, discY + 0.004, PEDESTAL.z);
  discFrost.renderOrder = 3;
  const floorFrost = fx.add(new THREE.Mesh(new THREE.RingGeometry(1.3, 2.95, 128, 1), gf.material));
  floorFrost.rotation.x = -Math.PI / 2;
  // the basalt top sits at y ≈ 0.03 (bevelled extrusion); travertine panels at 0.045 hide it
  floorFrost.position.set(PEDESTAL.x, 0.04, PEDESTAL.z);
  floorFrost.renderOrder = 3;

  // spike ring + outer sprouts
  const spikeMat = iceMaterial(ctx, pal);
  const geos = [crystalGeometry(6), crystalGeometry(6), crystalGeometry(5), crystalGeometry(7)];
  for (const geo of geos) fx.track(geo);
  const crystals: Crystal[] = [];
  const addCrystal = (base: THREE.Vector3, dir: THREE.Vector3, len: number, thick: number, t: number) => {
    const mesh = new THREE.Mesh(geos[crystals.length % geos.length]!, spikeMat.material);
    mesh.userData.sharedGeometry = true;
    mesh.position.copy(base);
    mesh.quaternion.setFromUnitVectors(UP, dir);
    mesh.rotateY(Math.random() * TAU);
    mesh.scale.set(0.0001, 0.0001, 0.0001);
    mesh.renderOrder = 12;
    mesh.frustumCulled = false;
    fx.add(mesh);
    crystals.push({ mesh, len, thick, t, base: base.clone(), tip: base.clone().addScaledVector(dir, len) });
  };
  const RING = 11;
  for (let i = 0; i < RING; i++) {
    const a = (i / RING) * TAU + 0.21 + r(0.1);
    const R = 1.04 + Math.random() * 0.16;
    const lean = 0.42 + Math.random() * 0.4;
    const dir = new THREE.Vector3(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
    const base = new THREE.Vector3(PEDESTAL.x + Math.cos(a) * R, 0.17, PEDESTAL.z + Math.sin(a) * R);
    // chain from the back of the pedestal (a = -π/2) round to the front on both sides
    const fromBack = Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) / Math.PI;
    addCrystal(base, dir, 0.55 + Math.random() * 0.5, 0.075 + Math.random() * 0.04, T_SPIKES + fromBack * 0.17 + r(0.012));
  }
  for (let k = 0, tries = 0; k < 6 && tries < 200; tries++) {
    const a = Math.random() * TAU;
    const R = 1.5 + Math.random() * 0.9;
    const x = PEDESTAL.x + Math.cos(a) * R;
    const z = PEDESTAL.z + Math.sin(a) * R;
    if (Math.abs(x) > 1.5 || z > 2.0) continue;
    k++;
    const t = 0.1 + ((R - 1.3) / 1.6) * 0.3;
    const n = 2 + Math.floor(Math.random() * 2);
    for (let j = 0; j < n; j++) {
      const lean = 0.12 + Math.random() * 0.45;
      const tw = a + r(1.4);
      const dir = new THREE.Vector3(Math.cos(tw) * Math.sin(lean), Math.cos(lean), Math.sin(tw) * Math.sin(lean));
      const len = (j === 0 ? 0.28 : 0.13) + Math.random() * 0.14;
      addCrystal(new THREE.Vector3(x + r(0.07), 0.02, z + r(0.07)), dir, len, 0.04 + Math.random() * 0.025, t + j * 0.025);
    }
  }

  // crystal shell around the slab
  const shellMat = shellMaterial(ctx, pal);
  const shellGeo = shellGeometry();
  const shell = fx.add(new THREE.Mesh(shellGeo, shellMat.material));
  shell.position.copy(rest.position);
  shell.rotation.copy(rest.rotation);
  shell.renderOrder = 14;
  shell.frustumCulled = false;
  shell.updateMatrixWorld(true);

  // window-frost on the slab glass (rides on slab.body)
  const gl = glassFrostMaterial(ctx, pal);
  const glassFrost = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(SLAB.W - 0.02, SLAB.H - 0.02), gl.material), slab.body);
  glassFrost.position.set(0, 0, SLAB.D / 2 + 0.022);
  glassFrost.renderOrder = 7;

  // 3D ice flakes for the shatter (spawn points sampled on the shell surface)
  const SHARDS = 40;
  const shardMat = iceMaterial(ctx, pal);
  const shardGroup = fx.add(new THREE.Group());
  shardGroup.visible = false;
  const shardMeshes: THREE.Mesh[] = [];
  const sv = new Float32Array(SHARDS * 3);
  const sw = new Float32Array(SHARDS * 3);
  const sAge = new Float32Array(SHARDS);
  const sLife = new Float32Array(SHARDS);
  const sScale = new Float32Array(SHARDS);
  const shellPos = shellGeo.attributes.position as THREE.BufferAttribute;
  const triCount = shellPos.count / 3;
  const tmp = new THREE.Vector3();
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  for (let i = 0; i < SHARDS; i++) {
    const m = new THREE.Mesh(shardGeometry(), shardMat.material);
    m.renderOrder = 13;
    m.frustumCulled = false;
    // random point on a random shell facet, in world space
    const t = Math.floor(Math.random() * triCount) * 3;
    va.fromBufferAttribute(shellPos, t);
    vb.fromBufferAttribute(shellPos, t + 1);
    vc.fromBufferAttribute(shellPos, t + 2);
    let u = Math.random();
    let v = Math.random();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    tmp.copy(va).addScaledVector(vb.sub(va), u).addScaledVector(vc.sub(va), v);
    shell.localToWorld(tmp);
    m.position.copy(tmp);
    m.rotation.set(Math.random() * TAU, Math.random() * TAU, Math.random() * TAU);
    // outward from the slab centre, biased up and toward the viewer
    tmp.sub(centre).multiply(new THREE.Vector3(1, 0.75, 1)).normalize().add(new THREE.Vector3(0, 0.35, 0.55)).normalize();
    const speed = 2.2 + Math.random() * 3.8;
    sv[i * 3] = tmp.x * speed;
    sv[i * 3 + 1] = tmp.y * speed;
    sv[i * 3 + 2] = tmp.z * speed;
    sw[i * 3] = r(16);
    sw[i * 3 + 1] = r(16);
    sw[i * 3 + 2] = r(16);
    sLife[i] = 0.45 + Math.random() * 0.4;
    sScale[i] = 0.055 + Math.random() * 0.105;
    m.scale.setScalar(sScale[i]!);
    shardGroup.add(m);
    shardMeshes.push(m);
  }

  // icicle that forms under the slab's bottom edge (rides on slab.body until it lets go)
  const icicleMat = iceMaterial(ctx, pal);
  icicleMat.glow.value = 2.2;
  const icicle = fx.add(new THREE.Mesh(crystalGeometry(5), icicleMat.material), slab.body);
  icicle.position.set(0.27, -SLAB.H / 2 + 0.012, 0.025);
  icicle.rotation.set(Math.PI, Math.random() * TAU, 0);
  icicle.scale.set(0.0001, 0.0001, 0.0001);
  icicle.renderOrder = 13;
  const ICICLE_LEN = 0.23;

  // the slab is frozen (dimmed) until the shell breaks
  let dimDirty = false;
  fx.onDispose(() => {
    if (!dimDirty) return;
    gsap.killTweensOf(slab.dim);
    slab.dim.value = 0;
  });

  /* ── 0.00 cold breath ── */
  tl.call(() => {
    fx.key({ color: pal.key, intensity: 0.5, angle: 0.24, duration: 0.3 });
    fx.ambience(0.7, 0.35);
    fx.post('saturation', 0.82, 0.4);
    fx.haze(pal.mist, 0.8, 1.4);
    fx.pedestalGlow(pal.ice, 2.8, 0.25);
    // low mist rolling in from every side
    const mist = {
      count: 26,
      at: ped.clone().setY(0.3),
      ring: { radius: [1.5, 2.6] as const },
      spread: [0, 0.08, 0] as const,
      velocity: { radial: [-1.1, -0.55] as const, swirl: [0.25, 0.7] as const },
      life: [0.8, 1.25] as const,
      size: [0.6, 1.1] as const,
      endScale: 1.9,
      color: [pal.mist, pal.mist2],
      intensity: [0.3, 0.48] as const,
      gravity: -0.06,
      drag: 0.9,
      shape: 'smoke' as const,
      spin: [-0.6, 0.6] as const,
      blend: 'alpha' as const,
    };
    fx.burst(mist);
    fx.stream({ ...mist, rate: 66, duration: 0.45 });
    // frost dust converging on the pedestal
    fx.burst({
      count: 34,
      at: ped.clone().setY(0.35),
      ring: { radius: [1.4, 2.4] },
      spread: [0, 0.25, 0],
      velocity: { radial: [-2.2, -1.2], swirl: [0.4, 1.0] },
      life: [0.4, 0.6],
      size: [0.02, 0.045],
      color: [pal.core, pal.ice],
      shape: 'star',
      spin: [-3, 3],
      intensity: 2.4,
    });
  }, [], T_COLD);

  /* ── 0.04 hoarfrost creeping out ── */
  tl.fromTo(gfFront, { value: 0.1 }, { value: 2.95, duration: 0.46, ease: 'power1.out', immediateRender: false }, 0.04);

  /* ── spikes pop (chain around the ring) ── */
  for (const c of crystals) {
    tl.fromTo(
      c.mesh.scale,
      { x: c.thick * 0.35, y: 0.0001, z: c.thick * 0.35 },
      { x: c.thick, y: c.len, z: c.thick, duration: 0.2, ease: 'back.out(2.4)', immediateRender: false },
      c.t,
    );
    tl.call(() => {
      fx.burst({
        count: 3,
        at: c.base,
        spread: 0.06,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.2, 0.6] },
        life: [0.5, 0.8],
        size: [0.25, 0.45],
        endScale: 1.8,
        color: [pal.mist, pal.mist2],
        intensity: [0.18, 0.3],
        shape: 'smoke',
        blend: 'alpha',
        drag: 1.5,
      });
      fx.burst({
        count: c.len > 0.5 ? 3 : 1,
        at: c.tip,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.5] },
        life: [0.25, 0.45],
        size: [0.05, 0.11],
        endScale: 0.1,
        color: [pal.core, pal.glint],
        shape: 'star',
        spin: [-2, 2],
        intensity: 3,
      });
    }, [], c.t + 0.12);
  }

  /* ── 0.10 encasing: slab rises inside the freezing shell ── */
  // the shell leads: the slab only appears once the freezing front is above it
  const T_SLAB = T_REVEAL + 0.03;
  tl.fromTo(shellMat.front, { value: -1.3 }, { value: 1.32, duration: 0.3, ease: 'power3.out', immediateRender: false }, T_REVEAL - 0.03);
  tl.call(() => {
    dimDirty = true;
    slab.dim.value = 0.55;
  }, [], T_SLAB);
  reveal(ctx, tl, T_SLAB);
  enterFrom(ctx, tl, T_SLAB, { offset: [0, -0.75, 0], rot: [0, 0.14, 0], scale: 0.8, duration: 0.45, ease: 'power2.out' });
  tl.fromTo(gl.amount, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.out', immediateRender: false }, T_REVEAL + 0.04);
  tl.call(() => {
    fx.fov(-1.5);
    // frost dust rising along the shell as it freezes
    fx.burst({
      count: 26,
      at: centre,
      spread: [0.55, 0.9, 0.25],
      velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.9] },
      life: [0.4, 0.7],
      size: [0.02, 0.05],
      color: [pal.core, pal.ice, pal.glint],
      shape: 'star',
      spin: [-3, 3],
      drag: 1.2,
      intensity: 2.6,
    });
  }, [], T_REVEAL + 0.14);

  /* ── 0.46 strain: the shell cracks ── */
  tl.call(() => {
    fx.sfx('clash_crack', { volume: 0.4, rate: 1.15, duration: 0.3 });
    fx.key({ intensity: 0.55, duration: 0.14 });
    fx.burst({
      count: 8,
      at: shell.localToWorld(tmp.copy(CRACK_ORIGIN)),
      spread: 0.04,
      velocity: { dir: [0, 0.3, 1], cone: 1.2, speed: [0.6, 1.6] },
      life: [0.12, 0.24],
      size: [0.02, 0.04],
      color: [pal.core],
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3,
    });
  }, [], T_CRACK);
  tl.fromTo(shellMat.crack, { value: 0 }, { value: 2.2, duration: T_SHATTER - T_CRACK, ease: 'power2.in', immediateRender: false }, T_CRACK);
  tl.to(shellMat.glow, { value: 1.35, duration: T_SHATTER - T_CRACK - 0.05, ease: 'power2.in' }, T_CRACK);
  // white-hot hold: the cracked block flares and the moment freezes before it bursts
  tl.to(shellMat.glow, { value: 2.6, duration: 0.05, ease: 'power2.in' }, T_SHATTER - 0.05);
  tl.call(() => fx.hitStop(0.07, 0.05), [], T_SHATTER - 0.012);
  rattle(ctx, tl, T_CRACK + 0.02, 0.012, T_SHATTER - T_CRACK - 0.02, 6);

  /* ── 0.62 SHATTER ── */
  let shardsAlive = false;
  let stopShards: (() => void) | null = null;
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_frost', { volume: 1, offset: 0.1 });
    fx.sfx('mythic_glass', { volume: 0.32, rate: 1.12, duration: 0.7 });
    fx.remove(shell);
    shardGroup.visible = true;
    shardsAlive = true;
    fx.shake(0.22);
    fx.fov(3.5);
    fx.flash(pal.core, 0.08, 0.1);
    fx.key({ intensity: 1.2, duration: 0.05 });
    // cold backlight behind the pedestal: flashes the room without burning the portrait
    // (and without mirroring as a hot dot in the slab glass)
    fx.light([centre.x, 1.1, centre.z - 1.5], { color: pal.ice, intensity: 18, duration: 0.42, distance: 7 });
    fx.haze(pal.ice, 0.45, 1.0);
    fx.shockwave(tmp.copy(pedestalTop).setY(discY + 0.02), { color: pal.ice, radius: 2.7, duration: 0.5, facing: 'y', intensity: 1.7, thickness: 0.05 });
    fx.shockwave(centre, { color: pal.core, radius: 1.5, duration: 0.32, facing: 'camera', intensity: 2.2, thickness: 0.035 });
    // glinting shard particles
    fx.burst({
      count: 90,
      at: centre,
      spread: [0.6, 0.9, 0.18],
      velocity: { radial: [2.4, 6], dir: [0, 0.3, 1], cone: Math.PI, speed: [0.3, 1.6] },
      life: [0.3, 0.6],
      size: [0.035, 0.09],
      color: [pal.ice, pal.core, pal.glint],
      gravity: 6,
      drag: 2.2,
      shape: 'shard',
      solid: 'glass',
      spin: [-16, 16],
      hot: 0.5,
      intensity: 3,
    });
    fx.burst({
      count: 26,
      at: centre,
      spread: [0.7, 0.95, 0.2],
      velocity: { radial: [0.8, 2.6] },
      life: [0.22, 0.5],
      size: [0.08, 0.2],
      endScale: 0.1,
      color: [pal.glint, pal.core],
      shape: 'star',
      spin: [-2.5, 2.5],
      drag: 2,
      intensity: 4,
    });
    fx.burst({
      count: 30,
      at: centre,
      spread: [0.5, 0.8, 0.1],
      velocity: { radial: [3, 7] },
      life: [0.15, 0.35],
      size: [0.02, 0.045],
      color: [pal.core, '#FFFFFF'],
      gravity: 4,
      drag: 3,
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3.4,
    });
    // cold puff rolling off the disc
    fx.burst({
      count: 24,
      at: tmp.copy(pedestalTop).setY(discY + 0.12),
      ring: { radius: [0.3, 0.8] },
      velocity: { radial: [1.2, 2.6] },
      life: [0.6, 1.0],
      size: [0.45, 0.85],
      endScale: 2.2,
      color: [pal.mist, pal.mist2],
      intensity: [0.2, 0.34],
      drag: 2.2,
      gravity: -0.1,
      shape: 'smoke',
      spin: [-0.8, 0.8],
      blend: 'alpha',
    });
    // snow motes drifting down over the scene
    fx.stream({
      rate: 46,
      duration: 0.7,
      count: 0,
      at: [PEDESTAL.x, 2.7, PEDESTAL.z + 0.3],
      spread: [2.0, 0.5, 1.1],
      velocity: { dir: [0, -1, 0], cone: 0.5, speed: [0.15, 0.4] },
      life: [1.0, 1.6],
      size: [0.014, 0.032],
      endScale: 0.6,
      color: [pal.core, pal.mist, pal.glint],
      gravity: 0.25,
      drag: 0.6,
      shape: 'dot',
      intensity: [1.5, 2.6],
    });
    // the 3D flakes tumble, fall and skitter on the stone
    const G = 8.5;
    const DRAG = 1.1;
    stopShards = fx.onUpdate((dt) => {
      if (!shardsAlive) return;
      let any = false;
      const k = Math.exp(-DRAG * dt);
      for (let i = 0; i < SHARDS; i++) {
        const m = shardMeshes[i]!;
        const age = (sAge[i] = sAge[i]! + dt);
        const life = sLife[i]!;
        if (age >= life) {
          if (m.visible) m.visible = false;
          continue;
        }
        any = true;
        const o = i * 3;
        let vx = sv[o]! * k;
        let vy = sv[o + 1]! * k - G * dt;
        let vz = sv[o + 2]! * k;
        const p = m.position;
        p.x += vx * dt;
        p.y += vy * dt;
        p.z += vz * dt;
        const dx = p.x - PEDESTAL.x;
        const dz = p.z - PEDESTAL.z;
        const floorY = dx * dx + dz * dz < 0.84 ? discY + 0.015 : 0.015;
        if (p.y < floorY && vy < 0) {
          p.y = floorY;
          vy = -vy * 0.3;
          vx *= 0.55;
          vz *= 0.55;
          sw[o] = sw[o]! * 0.5;
          sw[o + 1] = sw[o + 1]! * 0.5;
          sw[o + 2] = sw[o + 2]! * 0.5;
        }
        sv[o] = vx;
        sv[o + 1] = vy;
        sv[o + 2] = vz;
        m.rotation.x += sw[o]! * dt;
        m.rotation.y += sw[o + 1]! * dt;
        m.rotation.z += sw[o + 2]! * dt;
        const f = age / life;
        m.scale.setScalar(Math.max(0.0001, sScale[i]! * (f < 0.65 ? 1 : 1 - (f - 0.65) / 0.35)));
      }
      if (!any) {
        shardsAlive = false;
        shardGroup.visible = false;
        stopShards?.();
      }
    });
  }, [], T_SHATTER);
  // the slab thaws
  tl.to(slab.dim, { value: 0, duration: 0.16, ease: 'power2.out' }, T_SHATTER);
  tl.call(() => {
    dimDirty = false;
  }, [], T_SHATTER + 0.17);
  tl.call(() => slab.pulse(2.6, 0.6), [], T_SHATTER);
  squash(ctx, tl, T_SHATTER, 0.07, 0.3);
  // the fogged glass clears from the centre outward, corners last
  tl.fromTo(gl.clear, { value: -0.1 }, { value: 1.75, duration: 0.26, ease: 'power1.out', immediateRender: false }, T_SHATTER + 0.02);
  tl.call(() => fx.remove(glassFrost), [], T_SHATTER + 0.3);
  // the ring answers: glint sweep + flare
  tl.fromTo(spikeMat.glint, { value: -0.2 }, { value: 1.3, duration: 0.3, ease: 'power1.inOut', immediateRender: false }, T_SHATTER);
  tl.to(spikeMat.glow, { value: 1.8, duration: 0.05, ease: 'power2.out' }, T_SHATTER);
  tl.to(spikeMat.glow, { value: 1, duration: 0.3, ease: 'power2.out' }, T_SHATTER + 0.05);
  // icicle forms
  tl.fromTo(
    icicle.scale,
    { x: 0.006, y: 0.0001, z: 0.006 },
    { x: 0.04, y: ICICLE_LEN, z: 0.04, duration: 0.2, ease: 'power2.out', immediateRender: false },
    T_SHATTER + 0.06,
  );

  /* ── 0.74 the room warms back ── */
  tl.call(() => {
    fx.ambience(1, 0.45);
    fx.post('saturation', 1, 0.45);
    fx.key({ intensity: 1.05, angle: 0.3, duration: 0.45 });
  }, [], 0.74);

  /* ── 0.76 spikes sink back into the stone, exhaling frost dust ── */
  const order = crystals
    .map((c, i) => ({ c, k: c.base.z + (i % 3) * 0.05 }))
    .sort((a, b) => b.k - a.k)
    .map((o) => o.c);
  order.forEach((c, i) => {
    const t = T_SINK + (i / order.length) * 0.16;
    tl.to(c.mesh.scale, { x: c.thick * 0.4, y: 0.0001, z: c.thick * 0.4, duration: 0.15, ease: 'power2.in' }, t);
    tl.call(() => {
      fx.burst({
        count: 4,
        at: c.base,
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.4, 1.1] },
        life: [0.3, 0.55],
        size: [0.015, 0.035],
        color: [pal.core, pal.ice],
        shape: 'dot',
        drag: 1.5,
        intensity: 2.2,
      });
      if (i % 2 === 0)
        fx.burst({
          count: 2,
          at: c.base,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 1, speed: [0.2, 0.5] },
          life: [0.5, 0.8],
          size: [0.25, 0.4],
          endScale: 1.7,
          color: [pal.mist],
          intensity: [0.14, 0.24],
          shape: 'smoke',
          blend: 'alpha',
          drag: 1.4,
        });
    }, [], t + 0.12);
  });
  tl.call(() => {
    for (const c of crystals) fx.remove(c.mesh);
  }, [], T_SINK + 0.34);
  // hoarfrost sublimates slowly (outlives the timeline; the scope cleans it)
  tl.call(() => {
    fx.tween(gfFade, { value: 0, duration: 0.95, ease: 'sine.inOut' });
  }, [], 0.78);
  tl.call(() => slab.sweep(0.5, 2.0), [], 0.86);

  /* ── 0.92 the icicle glints, lets go and tinks on the disc ── */
  tl.call(() => {
    icicle.updateWorldMatrix(true, false);
    tmp.set(0, 1, 0).applyMatrix4(icicle.matrixWorld);
    fx.burst({ count: 1, at: tmp, life: 0.22, size: 0.2, endScale: 0.3, color: pal.glint, shape: 'star', spin: 3, intensity: 4 });
  }, [], T_DROP - 0.08);
  tl.call(() => {
    fx.root.attach(icicle);
    fx.tween(icicle.rotation, { z: icicle.rotation.z + 0.35, duration: 0.19, ease: 'power1.in' });
    fx.tween(icicle.position, {
      y: discY + ICICLE_LEN + 0.005,
      duration: 0.19,
      ease: 'power2.in',
      onComplete: () => {
        tmp.copy(icicle.position).setY(discY + 0.02);
        fx.remove(icicle);
        fx.sfx('mythic_glass', { volume: 0.12, rate: 2.3, duration: 0.25 });
        fx.burst({
          count: 12,
          at: tmp,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [0.5, 1.4] },
          life: [0.2, 0.4],
          size: [0.015, 0.03],
          color: [pal.core, pal.glint],
          gravity: 5,
          drag: 1,
          shape: 'spark',
          stretch: 0.03,
          hot: 0.8,
          intensity: 3,
        });
        fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.16, endScale: 0.2, color: pal.glint, shape: 'star', spin: 2, intensity: 4 });
      },
    });
  }, [], T_DROP);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.63);
  settle(ctx, tl, T_SETTLE, 0.14);
  // short tail so the icicle lands while the slab is settled
  tl.to({}, { duration: 0.04 }, '>');
};

export default frost;
