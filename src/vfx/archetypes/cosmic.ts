import * as THREE from 'three/webgpu';
import {
  uniform,
  uv,
  float,
  vec2,
  vec3,
  mix,
  sin,
  cos,
  atan,
  abs,
  dot,
  exp,
  floor,
  fract,
  step,
  clamp,
  length,
  smoothstep,
  attribute,
  mx_noise_float,
} from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import { reveal, settle, squash, slabPoint, mixHex } from '../choreo';

/**
 * COSMIC — "Discesa Stellare": the vault ceiling opens onto deep space and the slab descends
 * from it like a newborn star.
 *
 *  0.00  PORTAL — character SFX. A pin-prick of cool light irises open above the pedestal into a
 *        ring portal (TSL: a real hole of tinted deep space with a zooming, rotating star field and
 *        nebula wisps, ringed by a wobbling event-horizon rim with orbiting light spokes). A
 *        camera-facing shockwave and a ring of star particles spin off it; the room dims to night
 *        and the key lamp turns cool.
 *  0.04  GALAXY — under the landing point a mini spiral galaxy fades in around the pedestal axis
 *        (TSL disc: two logarithmic arms + star specks in differential rotation, inner orbits
 *        faster, cool-white core → primary → secondary rim), salted with swirling star particles.
 *  0.12  DESCENT — the slab emerges tiny from the portal's centre and spirals down, slowly turning
 *        a full revolution and banking into its arc, darkened like a silhouette against space;
 *        two ribbon trails from opposite corners draw a double helix of light and stardust sheds
 *        from its lower edge.
 *  0.56  COLLAPSE — the galaxy winds up and contracts into its core, its stars sucked inward; the
 *        portal irises shut behind the slab and winks out with a single star.
 *  0.74  ARRIVAL — the slab touches the galactic core and a star is born: one cross-shaped glint
 *        flares under it, a soft gravitational-wave double ripple runs across the galaxy plane, a
 *        nebula blooms behind it in primary/secondary, the slab "lights up" (dim → 0, emission
 *        pulse, glass sweep), a field of stars twinkles all around and fades.
 *  0.80  CONSTELLATION — catalogued like a star chart: a few stars around the slab are joined by
 *        thin drawn-on lines, then fade; a lone shooting star crosses the top of the frame.
 *  0.92  Settle. ~1.12 s.
 *
 * Every colour derives from ctx.colors (a dull/near-black primary hands the lead to the
 * secondary) plus a deep-space cool white; the void is the hue pushed toward black.
 */

const T_OPEN = 0;
const T_GALAXY = 0.04;
const T_EMERGE = 0.12;
const DESCENT = 0.62;
const T_COLLAPSE = 0.56;
const T_CLOSE = 0.6;
const T_LAND = T_EMERGE + DESCENT; // 0.74
const T_CONST = 0.8;
const T_SETTLE = 0.92;
const T_END = 1.12;

/** Portal: camera-facing quad of half-size PORTAL_HALF, hole radius HOLE (normalised). */
const PORTAL_HALF = 0.95;
const HOLE = 0.6;
/** Galaxy disc (horizontal) — its core sits right under the slab's resting bottom edge. */
const GAL_Y = 0.64;
const GAL_R = 1.85;

const COOL = '#E2EAFF';

type FU = THREE.UniformNode<'float', number>;

interface CosmicPalette {
  hue: string;
  accent: string;
  cool: string;
  core: string;
  dust: string;
  deep: string;
}

const _hsl = { h: 0, s: 0, l: 0 };

function vivid(c: THREE.Color, minL: number, minS: number, maxL = 0.72): string {
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  const s = _hsl.s > 0.14 ? Math.max(_hsl.s, minS) : _hsl.s;
  const l = Math.min(maxL, Math.max(_hsl.l, minL));
  return `#${new THREE.Color().setHSL(_hsl.h, s, l, THREE.SRGBColorSpace).getHexString()}`;
}

function isDull(c: THREE.Color): boolean {
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  return _hsl.s < 0.18 || _hsl.l < 0.09;
}

function palette(ctx: EntranceContext): CosmicPalette {
  const { primary, secondary } = ctx.colors;
  const lead = isDull(primary) && !isDull(secondary) ? secondary : primary;
  const other = lead === primary ? secondary : primary;
  const hue = vivid(lead, 0.46, 0.62);
  const accent = isDull(other) ? mixHex(hue, COOL, 0.55) : vivid(other, 0.5, 0.55);
  const cool = mixHex(COOL, hue, 0.08);
  return {
    hue,
    accent,
    cool,
    core: mixHex(hue, '#FFFFFF', 0.72),
    dust: mixHex(hue, COOL, 0.45),
    deep: mixHex(hue, '#010206', 0.9),
  };
}

/* ── local TSL helpers ───────────────────────────────────────────────────── */

function hash2(p: THREE.Node<'vec2'>): THREE.Node<'float'> {
  return fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
}

/** Procedural star specks on a jittered grid (one candidate star per cell), twinkling. */
function starField(p: THREE.Node<'vec2'>, clock: FU, density: number, size: number): THREE.Node<'float'> {
  const cell = floor(p);
  const f = fract(p).sub(0.5);
  const h1 = hash2(cell);
  const h2 = hash2(cell.add(vec2(19.19, 7.73)));
  const off = vec2(h1, h2).sub(0.5).mul(0.55);
  const d = length(f.sub(off));
  const on = step(density, h2);
  const rad = h1.mul(size).add(size * 0.45);
  const pt = smoothstep(rad, 0.0, d);
  const tw = sin(clock.mul(h1.mul(10.0).add(6.0)).add(h2.mul(60.0))).mul(0.4).add(0.6);
  return pt.mul(pt).mul(on).mul(tw);
}

function material(ctx: EntranceContext, blending: 'add' | 'alpha'): THREE.MeshBasicNodeMaterial {
  return ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: blending === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
  );
}

const col = (hex: string): THREE.Node<'vec3'> => uniform(new THREE.Color(hex)) as unknown as THREE.Node<'vec3'>;

/* ── the portal: a hole of deep space with an event-horizon rim ─────────── */

interface Portal {
  mesh: THREE.Mesh;
  open: FU;
  env: FU;
}

function portal(ctx: EntranceContext, pal: CosmicPalette, clock: FU, at: THREE.Vector3): Portal {
  const open = uniform(0);
  const env = uniform(1);
  const mat = material(ctx, 'alpha');
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const a = atan(q.y, q.x);
  const R = open.mul(HOLE);
  const wob = mx_noise_float(vec3(cos(a).mul(2.2), sin(a).mul(2.2), clock.mul(1.7))).mul(0.03);
  const e = r.sub(R).add(wob);
  const inside = smoothstep(0.012, -0.035, e);
  const rim = smoothstep(0.032, 0.0, abs(e));
  const spokes = sin(a.mul(7.0).sub(clock.mul(9.0))).mul(0.5).add(0.5);
  const halo = exp(abs(e).mul(-11.0)).mul(smoothstep(1.0, 0.7, r)).mul(spokes.mul(0.22).add(0.18));
  // interior: rotating star field that slowly zooms toward the viewer (something is coming)
  const rot = clock.mul(0.9);
  const cr = cos(rot);
  const sr = sin(rot);
  const qs = vec2(q.x.mul(cr).sub(q.y.mul(sr)), q.x.mul(sr).add(q.y.mul(cr))).div(clock.mul(0.5).add(1.0));
  const stars = starField(qs.mul(8.5), clock, 0.5, 0.17).add(starField(qs.mul(17.0).add(vec2(7.3, 2.1)), clock, 0.45, 0.13).mul(0.7));
  const neb = mx_noise_float(vec3(qs.mul(2.4), clock.mul(0.5))).mul(0.5).add(0.5);
  const nebMask = smoothstep(0.5, 0.95, neb).mul(smoothstep(R.mul(0.2), R, r));
  const interior = col(pal.deep)
    .add(col(pal.hue).mul(nebMask).mul(0.55))
    .add(col(pal.accent).mul(smoothstep(0.3, 0.05, neb)).mul(smoothstep(R.mul(0.3), R, r)).mul(0.4))
    .add(col(pal.cool).mul(stars).mul(5.0))
    .add(col(pal.core).mul(exp(r.mul(-14.0))).mul(0.35));
  const rimA = clamp(rim.add(halo), 0.0, 1.0);
  const rimCol = mix(col(pal.hue).mul(2.0), col(pal.cool).mul(3.0), rim.mul(0.8)).mul(spokes.mul(0.6).add(0.8));
  mat.colorNode = mix(interior, rimCol, rimA);
  mat.opacityNode = clamp(inside.mul(0.95).max(rimA), 0.0, 1.0).mul(env).mul(smoothstep(0.0, 0.12, open));
  const mesh = ctx.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(PORTAL_HALF * 2, PORTAL_HALF * 2), mat));
  mesh.position.copy(at);
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;
  return { mesh, open, env };
}

/* ── the mini galaxy (horizontal disc around the pedestal axis) ─────────── */

interface Galaxy {
  mesh: THREE.Mesh;
  env: FU;
  inten: FU;
}

function galaxy(ctx: EntranceContext, pal: CosmicPalette, clock: FU, spin: FU): Galaxy {
  const env = uniform(0);
  const inten = uniform(1);
  const mat = material(ctx, 'alpha');
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const a = atan(q.y, q.x);
  // differential rotation: inner orbits faster, so the arms wind up as `spin` grows
  const w = float(0.55).add(float(0.42).div(r.add(0.28)));
  const theta = a.sub(spin.mul(w));
  const qr = vec2(cos(theta), sin(theta)).mul(r);
  const n = mx_noise_float(vec3(qr.mul(3.4), 0.0)).mul(0.5).add(0.5);
  const arms = cos(theta.mul(2.0).add(r.mul(7.5))).mul(0.5).add(0.5);
  const armMask = smoothstep(0.32, 1.0, arms.mul(n.mul(0.9).add(0.35)));
  const fall = smoothstep(1.0, 0.2, r);
  const edge = smoothstep(1.0, 0.8, r);
  const core = exp(r.mul(r).mul(-120.0));
  const bulge = exp(r.mul(r).mul(-16.0)).mul(0.5);
  const armA = armMask.mul(fall);
  const stars = starField(qr.mul(13.0), clock, 0.55, 0.16)
    .mul(smoothstep(1.0, 0.35, r))
    .add(starField(qr.mul(24.0).add(vec2(3.7, 9.1)), clock, 0.5, 0.13).mul(fall).mul(0.75));
  const cIn = mix(col(pal.core), col(pal.hue), smoothstep(0.05, 0.4, r));
  const cArm = mix(cIn, col(pal.accent), smoothstep(0.35, 0.85, r));
  // a translucent disc of night (darkens the travertine) with HDR arms, bulge and stars on top
  const bright = cArm.mul(armA.mul(1.7).add(bulge)).add(col(pal.cool).mul(stars.mul(3.6).add(core.mul(1.8)))).mul(inten);
  mat.colorNode = col(pal.deep).add(bright);
  mat.opacityNode = clamp(fall.mul(0.55).add(armA.mul(0.6)).add(bulge).add(stars).add(core), 0.0, 1.0).mul(edge).mul(env);
  const mesh = ctx.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(GAL_R * 2, GAL_R * 2), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(ctx.pedestalTop.x, GAL_Y, ctx.pedestalTop.z);
  mesh.scale.setScalar(0.5);
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  return { mesh, env, inten };
}

/* ── nebula bloom behind the slab ───────────────────────────────────────── */

interface Nebula {
  mesh: THREE.Mesh;
  env: FU;
}

function nebula(ctx: EntranceContext, pal: CosmicPalette, clock: FU, at: THREE.Vector3): Nebula {
  const env = uniform(0);
  const mat = material(ctx, 'add');
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q.mul(vec2(1.0, 1.1)));
  const p = q.mul(1.7);
  const n1 = mx_noise_float(vec3(p.mul(1.2), clock.mul(0.3)));
  const n2 = mx_noise_float(vec3(p.mul(3.0).add(vec2(4.2, 1.3)), clock.mul(0.45).add(2.0)));
  const dens = n1.mul(0.65).add(n2.mul(0.35)).mul(0.5).add(0.5);
  const cloud = smoothstep(0.44, 0.88, dens).mul(smoothstep(1.0, 0.25, r));
  const tint = mix(col(pal.hue), col(pal.accent), smoothstep(0.35, 0.75, n2.mul(0.5).add(0.5)));
  const rgb = tint.mul(cloud).add(col(pal.cool).mul(smoothstep(0.78, 0.98, dens)).mul(smoothstep(0.8, 0.2, r)).mul(0.5));
  mat.colorNode = rgb.mul(env);
  mat.opacityNode = float(1);
  const mesh = ctx.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.8), mat));
  mesh.position.copy(at);
  mesh.renderOrder = 16;
  mesh.frustumCulled = false;
  return { mesh, env };
}

/* ── constellation: thin drawn-on lines between catalogued stars ────────── */

/** Star chart around the slab (slab-local units; the slab spans ±0.5 × ±0.8). */
const STARS: readonly (readonly [number, number])[] = [
  [-0.88, -0.38],
  [-0.8, 0.5],
  [-0.36, 1.06],
  [0.16, 0.98],
  [0.7, 1.12],
  [0.86, 0.3],
  [1.0, -0.52],
];

interface Constellation {
  mesh: THREE.Mesh;
  prog: FU;
  env: FU;
  points: THREE.Vector3[];
}

function constellation(ctx: EntranceContext, pal: CosmicPalette): Constellation {
  const { rest } = ctx;
  const prog = uniform(0);
  const env = uniform(1);
  const segs = STARS.length - 1;
  const pos: number[] = [];
  const along: number[] = [];
  const across: number[] = [];
  const seg: number[] = [];
  const idx: number[] = [];
  const W = 0.012;
  const Z = -0.04;
  for (let k = 0; k < segs; k++) {
    const [ax, ay] = STARS[k]!;
    const [bx, by] = STARS[k + 1]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const nx = (-dy / len) * W;
    const ny = (dx / len) * W;
    const base = k * 4;
    pos.push(ax + nx, ay + ny, Z, ax - nx, ay - ny, Z, bx + nx, by + ny, Z, bx - nx, by - ny, Z);
    along.push(0, 0, 1, 1);
    across.push(1, -1, 1, -1);
    seg.push(k, k, k, k);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  geo.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
  geo.setAttribute('seg', new THREE.Float32BufferAttribute(seg, 1));
  geo.setIndex(idx);
  const mat = material(ctx, 'add');
  const aAlong = attribute<'float'>('along', 'float');
  const aAcross = attribute<'float'>('across', 'float');
  const aSeg = attribute<'float'>('seg', 'float');
  const drawn = clamp(prog.sub(aSeg), 0.0, 1.0);
  const head = smoothstep(drawn, drawn.sub(0.08), aAlong);
  const soft = smoothstep(1.0, 0.0, abs(aAcross));
  mat.colorNode = mix(col(pal.cool), col(pal.hue), 0.25).mul(1.8);
  mat.opacityNode = head.mul(soft).mul(env).mul(step(0.001, drawn));
  const mesh = ctx.fx.add(new THREE.Mesh(geo, mat));
  mesh.position.copy(rest.position);
  mesh.rotation.copy(rest.rotation);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  mesh.visible = false;
  const points = STARS.map(([x, y]) => new THREE.Vector3(x, y, Z).applyEuler(rest.rotation).add(rest.position));
  return { mesh, prog, env, points };
}

/* ── choreography ────────────────────────────────────────────────────────── */

const cosmic: EntranceFn = (ctx, tl) => {
  const { fx, slab, rest, character, pedestalTop } = ctx;
  const pal = palette(ctx);
  const cam = fx.camera;

  const portalAt = new THREE.Vector3(rest.position.x, 2.42, rest.position.z - 0.3);
  const galAt = new THREE.Vector3(pedestalTop.x, GAL_Y, pedestalTop.z);
  const nebAt = new THREE.Vector3(rest.position.x, rest.position.y + 0.08, rest.position.z - 0.65);
  const coreAt = new THREE.Vector3(pedestalTop.x, GAL_Y + 0.04, rest.position.z + 0.12);
  const landLight = new THREE.Vector3(rest.position.x, rest.position.y + 0.55, rest.position.z - 0.95);

  // shared clocks (scaled dt → everything freezes with hit-stop)
  const clock = uniform(0);
  const spin = uniform(0);
  const spinRate = { v: 1.6 };
  const P = portal(ctx, pal, clock, portalAt);
  const G = galaxy(ctx, pal, clock, spin);
  const N = nebula(ctx, pal, clock, nebAt);
  const C = constellation(ctx, pal);
  fx.onUpdate((dt) => {
    clock.value += dt;
    spin.value += dt * spinRate.v;
    P.mesh.quaternion.copy(cam.quaternion);
    N.mesh.quaternion.copy(cam.quaternion);
  });
  // a skip mid-way must never leave the slab darkened
  fx.onDispose(() => {
    slab.dim.value = 0;
  });

  /* 0.00 — the portal irises open */
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_cosmic', { volume: 1 });
    fx.ambience(0.3, 0.25);
    fx.key({ color: mixHex(pal.cool, pal.hue, 0.3), intensity: 0.3, angle: 0.24, duration: 0.2 });
    fx.pedestalGlow(pal.hue, 1.2, 0.3);
    fx.haze(pal.hue, 0.45, 1.1);
    fx.light(portalAt, { color: pal.hue, intensity: 10, attack: 0.1, duration: 0.75, distance: 6 });
    fx.shockwave(portalAt, { color: pal.dust, radius: 1.5, duration: 0.5, facing: 'camera', intensity: 2.2, thickness: 0.05 });
    fx.burst({
      count: 46,
      at: portalAt,
      ring: { radius: [0.6, 0.72], axis: 'z' },
      velocity: { swirl: [1.0, 2.0], radial: [0.3, 0.9] },
      life: [0.45, 0.8],
      size: [0.03, 0.07],
      color: [pal.cool, pal.hue, pal.accent],
      drag: 2.2,
      shape: 'star',
      spin: [-3, 3],
      intensity: [2.2, 3.4],
    });
    fx.burst({
      count: 30,
      at: portalAt,
      ring: { radius: [0.66, 0.7], axis: 'z' },
      velocity: { swirl: [2.4, 3.4] },
      life: [0.25, 0.4],
      size: [0.02, 0.035],
      color: [pal.cool, pal.core],
      drag: 3,
      shape: 'spark',
      stretch: 0.05,
      intensity: 3,
    });
  }, [], T_OPEN);
  tl.fromTo(P.open, { value: 0 }, { value: 1, duration: 0.24, ease: 'back.out(1.8)', immediateRender: false }, T_OPEN);

  /* 0.04 — the galaxy fades in under the landing point */
  tl.to(G.env, { value: 1, duration: 0.3, ease: 'power2.out' }, T_GALAXY);
  tl.to(G.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.42, ease: 'power3.out' }, T_GALAXY);
  tl.call(() => {
    fx.burst({
      count: 70,
      at: galAt,
      ring: { radius: [0.25, GAL_R * 0.95] },
      velocity: { swirl: [0.5, 1.3] },
      life: [0.5, 0.95],
      size: [0.018, 0.045],
      color: [pal.cool, pal.dust, pal.hue, pal.accent],
      drag: 1.4,
      shape: 'dot',
      delay: [0, 0.3],
      intensity: [2, 3.2],
    });
    fx.burst({
      count: 22,
      at: galAt,
      ring: { radius: [0.3, GAL_R * 0.85] },
      velocity: { swirl: [0.4, 1.0] },
      life: [0.35, 0.6],
      size: [0.05, 0.1],
      color: [pal.cool, pal.core],
      drag: 1.4,
      shape: 'star',
      spin: [-2, 2],
      delay: [0.05, 0.4],
      intensity: [2.2, 3.5],
    });
  }, [], T_GALAXY);

  /* 0.12 — the slab emerges from the portal and spirals down */
  const start = portalAt.clone();
  start.z += 0.06;
  const SPIN0 = -Math.PI * 2;
  const path = { p: 0 };
  const g = slab.group;
  const applyPath = () => {
    const p = path.p;
    const ePos = -(Math.cos(Math.PI * p) - 1) / 2; // sine.inOut
    const eSpin = 1 - Math.pow(1 - p, 2.4);
    const eScale = 1 - Math.pow(1 - p, 1.7);
    const k = 1 - ePos;
    const swoop = Math.sin(Math.PI * 1.55 * p) * Math.pow(1 - p, 0.7);
    g.position.set(
      rest.position.x + (start.x - rest.position.x) * k + 0.5 * swoop,
      rest.position.y + (start.y - rest.position.y) * k,
      rest.position.z + (start.z - rest.position.z) * k + 0.18 * Math.sin(Math.PI * p),
    );
    g.rotation.set(rest.rotation.x, rest.rotation.y + SPIN0 * (1 - eSpin), rest.rotation.z - 0.28 * swoop);
    const s = 0.26 + 0.74 * eScale;
    g.scale.set(s, s, s);
  };
  reveal(ctx, tl, T_EMERGE);
  tl.fromTo(path, { p: 0 }, { p: 1, duration: DESCENT, ease: 'none', onUpdate: applyPath, immediateRender: false }, T_EMERGE);
  tl.set(slab.dim, { value: 0.45 }, T_EMERGE);

  let stopTrailA: ((fade?: number) => void) | null = null;
  let stopTrailB: ((fade?: number) => void) | null = null;
  tl.call(() => {
    fx.sfx('card_whoosh', { volume: 0.35, rate: 0.72 });
    stopTrailA = fx.trail(slab.group, { offset: [-0.5, 0.8, 0], color: mixHex(pal.hue, pal.cool, 0.25), width: 0.034, length: 34, intensity: 2.4 });
    stopTrailB = fx.trail(slab.group, { offset: [0.5, -0.8, 0], color: mixHex(pal.accent, pal.cool, 0.25), width: 0.034, length: 34, intensity: 2.4 });
    fx.burst({
      count: 24,
      at: start,
      spread: 0.15,
      velocity: { dir: [0, 0, 1], cone: Math.PI, speed: [0.6, 1.6] },
      life: [0.3, 0.55],
      size: [0.025, 0.05],
      color: [pal.cool, pal.core],
      drag: 2,
      shape: 'star',
      intensity: 3,
    });
  }, [], T_EMERGE);

  // stardust shed from the lower edge while descending
  const dustAt = new THREE.Vector3();
  for (let i = 0; i < 14; i++) {
    const t = T_EMERGE + 0.03 + i * 0.042;
    tl.call(() => {
      slabPoint(ctx, (Math.random() * 2 - 1) * 0.45, -0.72 - Math.random() * 0.1, 0, dustAt);
      fx.burst({
        count: 5,
        at: dustAt,
        spread: 0.06,
        velocity: { dir: [0, -1, 0], cone: 1.2, speed: [0.15, 0.6] },
        life: [0.35, 0.75],
        size: [0.02, 0.05],
        color: [pal.cool, pal.dust, pal.hue],
        drag: 1.6,
        gravity: 0.4,
        shape: i % 2 ? 'star' : 'dot',
        spin: [-3, 3],
        intensity: [2, 3.2],
      });
    }, [], t);
  }

  /* 0.56 — the galaxy winds up and collapses into its core; the portal irises shut */
  tl.to(spinRate, { v: 9, duration: 0.18, ease: 'power2.in' }, T_COLLAPSE);
  tl.to(G.mesh.scale, { x: 0.12, y: 0.12, z: 0.12, duration: 0.2, ease: 'expo.in' }, T_COLLAPSE);
  tl.to(G.inten, { value: 2.4, duration: 0.18, ease: 'power2.in' }, T_COLLAPSE);
  tl.call(() => {
    fx.burst({
      count: 50,
      at: galAt,
      ring: { radius: [1.2, GAL_R] },
      velocity: { radial: [-5.5, -4], swirl: [1, 2] },
      life: [0.18, 0.26],
      size: [0.02, 0.04],
      color: [pal.cool, pal.hue],
      shape: 'spark',
      stretch: 0.05,
      intensity: 3,
    });
  }, [], T_COLLAPSE + 0.02);
  tl.to(P.open, { value: 0, duration: 0.16, ease: 'power3.in' }, T_CLOSE);
  tl.call(() => {
    fx.burst({ count: 1, at: portalAt, life: 0.32, size: 0.34, endScale: 0.1, color: pal.cool, shape: 'star', spin: 2.5, intensity: 4 });
  }, [], T_CLOSE + 0.15);
  tl.call(() => fx.remove(P.mesh), [], T_CLOSE + 0.18);

  /* 0.74 — arrival on the galactic core */
  tl.call(() => {
    stopTrailA?.(0.16);
    stopTrailB?.(0.16);
    // star birth: the collapsed galaxy flares once under the slab
    fx.burst({ count: 1, at: coreAt, life: 0.26, size: 1.1, endScale: 0.2, color: pal.core, shape: 'star', spin: 0.8, intensity: 3.2 });
    fx.burst({ count: 1, at: coreAt, life: 0.2, size: 0.55, endScale: 1.6, color: pal.hue, shape: 'ring', intensity: 2.4 });
    // gravitational-wave double ripple across the galaxy plane
    fx.shockwave(galAt, { color: pal.dust, radius: 2.7, duration: 0.65, facing: 'y', intensity: 1.5, thickness: 0.1 });
    fx.shockwave(galAt, { color: pal.accent, radius: 2.0, duration: 0.55, facing: 'y', intensity: 1.2, thickness: 0.06, delay: 0.09 });
    fx.light(landLight, { color: mixHex(pal.hue, pal.cool, 0.3), intensity: 10, duration: 0.5, distance: 7 });
    fx.key({ color: mixHex(pal.cool, pal.hue, 0.18), intensity: 1.25, angle: 0.3, duration: 0.2 });
    fx.ambience(0.85, 0.4);
    fx.pedestalGlow(pal.hue, 2.0, 0.15);
    fx.fov(1.6);
    fx.shake(0.06);
    slab.pulse(1.8, 0.5);
    slab.sweep(0.55, 1.3);
    fx.burst({
      count: 28,
      at: rest.position,
      ring: { radius: [0.98, 1.65], axis: 'z' },
      spread: 0.15,
      life: [0.18, 0.42],
      size: [0.06, 0.14],
      color: [pal.cool, pal.core, pal.accent],
      shape: 'star',
      spin: [-1.5, 1.5],
      delay: [0, 0.3],
      intensity: [2, 3.6],
    });
    fx.burst({
      count: 26,
      at: galAt,
      ring: { radius: [0.1, 0.3] },
      velocity: { radial: [1.5, 3.2], swirl: [0.5, 1.2] },
      life: [0.4, 0.7],
      size: [0.02, 0.045],
      color: [pal.cool, pal.hue, pal.accent],
      drag: 2.2,
      shape: 'dot',
      intensity: [2, 3],
    });
  }, [], T_LAND);
  tl.to(slab.dim, { value: 0, duration: 0.14, ease: 'power2.out' }, T_LAND);
  tl.to(G.env, { value: 0, duration: 0.1, ease: 'power2.in' }, T_LAND);
  tl.call(() => fx.remove(G.mesh), [], T_LAND + 0.12);
  tl.fromTo(N.env, { value: 0 }, { value: 0.95, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_LAND);
  tl.to(N.env, { value: 0, duration: 0.24, ease: 'power2.in' }, T_LAND + 0.11);
  tl.to(N.mesh.scale, { x: 1.18, y: 1.18, z: 1.18, duration: 0.36, ease: 'power1.out' }, T_LAND);
  tl.call(() => fx.remove(N.mesh), [], T_LAND + 0.37);
  squash(ctx, tl, T_LAND, 0.05, 0.28);

  /* 0.80 — constellation + a shooting star */
  tl.set(C.mesh, { visible: true }, T_CONST);
  tl.to(C.prog, { value: STARS.length - 1, duration: 0.14, ease: 'none' }, T_CONST);
  tl.call(() => {
    C.points.forEach((p, i) =>
      fx.burst({ count: 1, at: p, life: 0.3, size: 0.11, endScale: 0.3, color: pal.cool, shape: 'star', spin: 1.2, delay: i * 0.022, intensity: 3.2 }),
    );
    fx.burst({
      count: 1,
      at: [rest.position.x - 3.0, 2.86, rest.position.z - 1.3],
      velocity: { dir: [1, -0.17, 0], cone: 0.01, speed: 9 },
      life: 0.3,
      size: 0.05,
      color: pal.cool,
      shape: 'spark',
      stretch: 0.09,
      hot: 1,
      intensity: 4,
    });
  }, [], T_CONST);
  tl.to(C.env, { value: 0, duration: 0.12, ease: 'power2.in' }, T_CONST + 0.14);
  tl.call(() => fx.remove(C.mesh), [], T_CONST + 0.27);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.76);
  settle(ctx, tl, T_SETTLE, 0.15);
  tl.to({}, { duration: 0.01 }, T_END - 0.01);
};

export default cosmic;
