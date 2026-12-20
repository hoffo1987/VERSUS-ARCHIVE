import * as THREE from 'three/webgpu';
import {
  uniform,
  vec2,
  vec3,
  abs,
  max,
  min,
  dot,
  float,
  step,
  uv,
  length,
  smoothstep,
  mix,
  mx_noise_float,
  positionLocal,
  positionViewDirection,
  normalView,
  normalWorld,
} from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import { reveal, settle, mixHex } from '../choreo';
import { SLAB, PANEL_TOP } from '../../engine/layout';

/**
 * AURA — "Risveglio": a power-up. The slab is lifted out of the pedestal by its own energy.
 *
 *  0.00  CHARGE — character SFX. The vault dims, the key lamp takes the character hue. The slab
 *        appears low over the disc and rises slowly, trembling harder and harder (growing
 *        body jitter). Hero element: a silhouette aura (custom TSL plane riding slab.body): a
 *        crisp light line hugging the slab outline with pointed flame tongues licking upward
 *        out of it (vertically elongated, upward-scrolling noise, taller above the slab,
 *        white-hot at the edge → character hue → secondary-leaning tips; its clock advances with
 *        scaled dt so it freezes on hit-stop). Around it: a soft swirling fx.pillar *behind* the
 *        slab, rising ember / ki-streak / orbiting-mote streams, dark aura smoke billowing behind
 *        the slab (contrast backdrop) and ribbon wisps corkscrewing up. A sustained camera
 *        push-in (tiny negative FOV punches every frame) starts.
 *        Ground pulse #1: crisp concentric light rings born at the pedestal edge roll out over
 *        the basalt and the travertine inlays at constant speed + a pale stone-dust ring.
 *        All particle streams spawn at the slab's sides / back, never between camera and glass.
 *  0.06  Chunks of the vault tear loose: instanced 3D basalt / travertine rocks pop out of the
 *        table (dust puff + chips each), then float up with negative gravity while slowly
 *        orbiting the pedestal; their undersides catch the aura colour.
 *  0.40  Ground pulse #2 (bigger) — the aura throbs with it.
 *  0.62  CLENCH — the aura is sucked tight against the slab outline and burns hotter, sparks are
 *        inhaled from a ring around it, the lamp narrows, the room darkens, the slab clenches.
 *  0.80  FLARE — hit-stop, a very short flash (0.045 s), shake + FOV kick. Everything bursts from
 *        BEHIND the silhouette (the opaque slab masks the middle, the portrait stays readable):
 *        an aura-coloured column erupts upward, an aura-shaped echo blows outward, a camera-facing
 *        ring; a ground wave rolls out and every slab on the table jolts exactly when the ring
 *        reaches it. Spark rings, stone dust, the floating rocks are blasted away.
 *        Second SFX layer: vfx_impact, low. (No glint of our own: the director glints at the end.)
 *  0.84  The slab drops the last few cm to rest with a squash; motes drift; clean from ~0.9.
 *  0.99  Timing joke: one big pale travertine chip floating lazily low in front of the pedestal
 *        ignores the blast — it drops back, bounces once with a tiny tick, a puff and a mini ring,
 *        and the basalt swallows it again (in the director's linger window). ~1.14 s.
 *
 * Colours come only from ctx.colors: dark primaries are lifted, a dark / grey secondary turns
 * into the smoke colour (heavy dark aura). Flame tips / ribbons / motes use the secondary only when
 * its hue is within 60° of the body, otherwise a lighter hue-preserving body (no lavender/magenta
 * from additive mixes); a distant secondary appears only as discrete accents (one ribbon, embers).
 */

const T_ROCKS = 0.06;
const T_PULSE2 = 0.4;
const T_CLENCH = 0.62;
const T_FLARE = 0.8;
const T_DROP = 0.84;
const T_SETTLE = 1.02;
const T_END = 1.14;

/** Slab offset below rest at the start of the charge, and overshoot above rest at the flare. */
const START_DROP = 0.44;
const PEAK_LIFT = 0.08;

type FUniform = THREE.UniformNode<'float', number>;

interface AuraPalette {
  /** Aura body: character hue, lifted if too dark. */
  body: string;
  /**
   * Flame tips, ribbons, motes: the secondary only when its hue sits close to the body (≤ 60°),
   * otherwise a lighter, hue-preserving body (additive mixes of distant hues turn lavender / magenta).
   */
  tip: string;
  /** Tip colour used inside the silhouette shell. */
  shellTip: string;
  /** Secondary at its own lightness, saturated: discrete accents only (one ribbon, a few embers). */
  accent: string;
  /** White-hot core near the slab edge. */
  core: string;
  /** Dark aura smoke (alpha). */
  shadow: string;
  /** Stone dust kicked off the table (alpha): pale enough to read over the dark basalt. */
  dust: string;
}

const _hsl = { h: 0, s: 0, l: 0 };

const hslHex = (h: number, s: number, l: number): string =>
  `#${new THREE.Color().setHSL(((h % 1) + 1) % 1, Math.min(1, Math.max(0, s)), Math.min(1, Math.max(0, l)), THREE.SRGBColorSpace).getHexString()}`;

function lifted(c: THREE.Color, minL: number, maxL: number, minS = 0): string {
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  const s = _hsl.s > 0.12 ? Math.max(_hsl.s, minS) : _hsl.s;
  return hslHex(_hsl.h, s, Math.min(maxL, Math.max(minL, _hsl.l)));
}

/** Circular hue distance in degrees. */
function hueDist(a: number, b: number): number {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d) * 360;
}

function palette(ctx: EntranceContext): AuraPalette {
  const { primary, secondary } = ctx.colors;
  const body = lifted(primary, 0.46, 0.92, 0.55);
  new THREE.Color(body).getHSL(_hsl, THREE.SRGBColorSpace);
  const bh = _hsl.h;
  const bs = _hsl.s;
  const bl = _hsl.l;
  // lighter, hue-preserving body: flame tips that never drift into another hue
  const light = hslHex(bh, bs, Math.min(0.84, Math.max(0.68, bl + 0.14)));
  secondary.getHSL(_hsl, THREE.SRGBColorSpace);
  const sh = _hsl.h;
  const ss = _hsl.s;
  const sl = _hsl.l;
  const sUsable = ss > 0.25 && sl > 0.18;
  const near = sUsable && bs > 0.12 && hueDist(sh, bh) <= 60;
  const tip = near ? lifted(secondary, 0.55, 0.78, 0.6) : light;
  const shellTip = near ? mixHex(tip, body, 0.5) : light;
  const accent = sUsable ? hslHex(sh, Math.max(ss, 0.7), Math.min(0.55, Math.max(0.32, sl))) : tip;
  const core = mixHex(body, '#FFFFFF', 0.62);
  const shadow = sl < 0.3 ? mixHex(secondary, '#000000', 0.2) : mixHex(secondary, '#0E0F12', 0.7);
  const dust = mixHex('#BDB3A3', body, 0.16);
  return { body, tip, shellTip, accent, core, shadow, dust };
}

/* ── silhouette aura (hero element) ─────────────────────────────────────── */

interface AuraShell {
  mesh: THREE.Mesh;
  /** Flame time (advanced with scaled dt → freezes with hit-stop). */
  time: FUniform;
  /** How far the tongues reach from the slab outline (world units, ~0.1..1.5). */
  reach: FUniform;
  env: FUniform;
  intensity: FUniform;
  rim: FUniform;
}

const SHELL_W = 2.5;
const SHELL_H = 3.5;
const SHELL_CY = 0.66;

function auraShell(ctx: EntranceContext, pal: AuraPalette): AuraShell {
  const { fx } = ctx;
  const time = uniform(0);
  const reach = uniform(0.08);
  const env = uniform(0);
  const intensity = uniform(1.0);
  const rim = uniform(0);
  const cBody = uniform(new THREE.Color(pal.body));
  // tips stay in the body's hue family (see palette(): additive orange + blue would turn lavender)
  const cTip = uniform(new THREE.Color(pal.shellTip));
  const cCore = uniform(new THREE.Color(pal.core));

  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  // slab-local coordinates (the geometry is translated so the slab centre is the origin)
  const p = positionLocal.xy;
  const cr = 0.07;
  const q = abs(p).sub(vec2(SLAB.W / 2 - cr, SLAB.H / 2 - cr));
  const d = length(max(q, vec2(0.0, 0.0))).add(min(max(q.x, q.y), 0.0)).sub(cr);
  // tongues reach farther up than sideways / down
  const hf = smoothstep(-0.9, 1.4, p.y);
  // vertically elongated noise → pointed tongues scrolling upward
  const nA = mx_noise_float(vec3(p.x.mul(3.4), p.y.mul(0.95).sub(time.mul(2.8)), 0.37)).mul(0.5).add(0.5);
  const nB = mx_noise_float(vec3(p.x.mul(7.0), p.y.mul(2.1).sub(time.mul(4.6)), 4.1)).mul(0.5).add(0.5);
  const tongue = nA.mul(0.65).add(nB.mul(0.35)).pow(1.7);
  const R = reach.mul(tongue.mul(2.2).add(0.14)).mul(hf.mul(1.9).add(1.0)).max(0.002);
  const flame = smoothstep(R, R.mul(0.45), d);
  const halo = smoothstep(R.mul(1.5).add(0.05), 0.0, d).mul(0.14);
  const wisp = smoothstep(0.3, 0.7, mx_noise_float(vec3(p.x.mul(9.0), p.y.mul(0.8).sub(time.mul(4.0)), 8.3)).mul(0.5).add(0.5))
    .mul(0.75)
    .add(0.25);
  const hot = smoothstep(R.mul(0.4).add(0.02), 0.0, d);
  const line = smoothstep(0.035, 0.0, abs(d.sub(0.01))).mul(rim);
  const bodyMix = smoothstep(R, R.mul(0.35), d);
  const border = smoothstep(SHELL_W / 2, SHELL_W / 2 - 0.35, abs(p.x))
    .mul(smoothstep(SHELL_CY + SHELL_H / 2, SHELL_CY + SHELL_H / 2 - 0.8, p.y))
    .mul(smoothstep(SHELL_CY - SHELL_H / 2, SHELL_CY - SHELL_H / 2 + 0.3, p.y));
  mat.colorNode = mix(cTip, cBody, bodyMix)
    .add(cCore.mul(hot.mul(0.6).add(line.mul(1.2))))
    .mul(intensity);
  mat.opacityNode = flame.mul(wisp).mul(0.55).add(halo).add(line).min(1.0).mul(border).mul(env);

  const geo = new THREE.PlaneGeometry(SHELL_W, SHELL_H, 1, 1);
  geo.translate(0, SHELL_CY, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = -(SLAB.D / 2 + 0.015);
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;
  fx.add(mesh, ctx.slab.body);
  return { mesh, time, reach, env, intensity, rim };
}

/* ── crisp ground ring (no inner fill; starts at the pedestal edge) ────────── */

interface GroundRingOptions {
  color: string;
  /** World radius where the ring is born (the pedestal base edge, so it is bright when seen). */
  from: number;
  /** World radius it reaches at the end. */
  to: number;
  duration: number;
  /** Line half-width in world units (constant while it grows). */
  width: number;
  intensity: number;
  delay?: number;
  /** Fade ease (default 'power1.in': stays bright, then fades). */
  fade?: string;
}

/**
 * A thin engraved-light ring rolling over the table at constant speed. Every parameter is a
 * uniform, so all rings share one shader / pipeline (no compile per ring).
 */
function groundRing(ctx: EntranceContext, at: THREE.Vector3, o: GroundRingOptions): void {
  const { fx } = ctx;
  const rad = uniform(o.from);
  const op = uniform(0);
  const size = uniform(o.to + 0.4);
  const wid = uniform(o.width);
  const col = uniform(new THREE.Color(o.color));
  const inten = uniform(o.intensity);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const r = length(uv().sub(0.5)).mul(size.mul(2.0));
  const dr = abs(r.sub(rad));
  const line = smoothstep(wid, wid.mul(0.2), dr);
  const glow = smoothstep(wid.mul(6.0), 0.0, dr).mul(0.22);
  // a faint wake just inside the line (direction of travel)
  const wake = smoothstep(rad.sub(0.45), rad, r).mul(step(r, rad)).mul(0.07);
  mat.colorNode = col.mul(inten);
  mat.opacityNode = line.add(glow).add(wake).mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.scale.setScalar((o.to + 0.4) * 2);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  const tl = fx.timeline({ delay: o.delay ?? 0 });
  tl.set(mesh, { visible: true }, 0);
  tl.to(rad, { value: o.to, duration: o.duration, ease: 'none' }, 0);
  tl.fromTo(op, { value: 1 }, { value: 0, duration: o.duration, ease: o.fade ?? 'power1.in' }, 0);
  tl.call(() => fx.remove(mesh), [], o.duration);
}

/* ── levitating rocks (instanced, CPU-driven, zero allocations per frame) ── */

interface Rocks {
  mesh: THREE.InstancedMesh;
  glow: FUniform;
  /** Write every instance for clock `c` (seconds since the charge started). */
  write(c: number): void;
  flare(c: number): void;
}

const ROCKS = 16;

function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  // jitter shared corners consistently (non-indexed geometry: hash by position)
  const key = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
  const offs = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const k = key(pos.getX(i), pos.getY(i), pos.getZ(i));
    let s = offs.get(k);
    if (s === undefined) {
      s = 0.72 + Math.random() * 0.45;
      offs.set(k, s);
    }
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.8, pos.getZ(i) * s);
  }
  g.computeVertexNormals();
  return g;
}

interface RockData {
  a0: Float32Array;
  r0: Float32Array;
  sz: Float32Array;
  ax: Float32Array;
  asp: Float32Array;
  td: Float32Array;
  acc: Float32Array;
  orb: Float32Array;
  spin: Float32Array;
  vOut: Float32Array;
  vUp: Float32Array;
  trav: Uint8Array;
  /** The one pebble that ignores the blast (falls back, bounces, sinks into the table). */
  straggler: number;
}

/** Random rock layout around the pedestal (generated at build time so puffs can be scheduled). */
function rockData(): RockData {
  const d: RockData = {
    a0: new Float32Array(ROCKS),
    r0: new Float32Array(ROCKS),
    sz: new Float32Array(ROCKS),
    ax: new Float32Array(ROCKS * 3),
    asp: new Float32Array(ROCKS * 3),
    td: new Float32Array(ROCKS),
    acc: new Float32Array(ROCKS),
    orb: new Float32Array(ROCKS),
    spin: new Float32Array(ROCKS),
    vOut: new Float32Array(ROCKS),
    vUp: new Float32Array(ROCKS),
    trav: new Uint8Array(ROCKS),
    straggler: 0,
  };
  const BACK = -Math.PI / 2;
  for (let i = 0; i < ROCKS; i++) {
    // spread around the pedestal, skipping the sector hidden behind the slab
    let a = BACK + 0.5 + ((i + 0.5) / ROCKS) * (Math.PI * 2 - 1.0) + (Math.random() - 0.5) * 0.22;
    if (a > Math.PI) a -= Math.PI * 2;
    d.a0[i] = a;
    d.r0[i] = 1.45 + Math.random() * 0.8;
    d.sz[i] = 0.05 + Math.pow(Math.random(), 1.6) * 0.11;
    const vx = Math.random() * 2 - 1;
    const vy = Math.random() * 2 - 1;
    const vz = Math.random() * 2 - 1;
    const vl = Math.hypot(vx, vy, vz) || 1;
    d.ax[i * 3] = vx / vl;
    d.ax[i * 3 + 1] = vy / vl;
    d.ax[i * 3 + 2] = vz / vl;
    d.asp[i * 3] = 0.75 + Math.random() * 0.5;
    d.asp[i * 3 + 1] = 0.6 + Math.random() * 0.45;
    d.asp[i * 3 + 2] = 0.75 + Math.random() * 0.5;
    d.td[i] = (i % 2 === 0 ? 0 : 0.16) + Math.random() * 0.16;
    d.acc[i] = 1.5 + Math.random() * 1.7;
    d.orb[i] = 0.35 + Math.random() * 0.45;
    d.spin[i] = 1.4 + Math.random() * 3.2;
    d.vOut[i] = 2.8 + Math.random() * 2.2;
    d.vUp[i] = 0.8 + Math.random() * 1.8;
    d.trav[i] = Math.random() < 0.3 ? 1 : 0;
  }
  // straggler: the rock nearest the front-centre (clear basalt in front of the pedestal, well in
  // frame and below the slab), a big pale travertine chip, early riser but a lazy floater, so it
  // hovers low and can drop back, bounce and be swallowed before the entrance ends.
  const STRAG_A = Math.PI / 2 - 0.3;
  let best = 0;
  let bestErr = Infinity;
  for (let i = 0; i < ROCKS; i++) {
    const e = Math.abs(d.a0[i]! - STRAG_A);
    if (e < bestErr) {
      bestErr = e;
      best = i;
    }
  }
  d.straggler = best;
  d.a0[best] = STRAG_A;
  d.r0[best] = 1.58;
  d.sz[best] = 0.19;
  d.td[best] = 0.02;
  d.acc[best] = 0.55;
  d.orb[best] = 0.1;
  d.trav[best] = 1;
  d.asp[best * 3] = 1.1;
  d.asp[best * 3 + 1] = 0.85;
  d.asp[best * 3 + 2] = 1.0;
  return d;
}

const STRAG_G = 18;
const STRAG_VUP = 0.6;
const STRAG_VOUT = 0.45;
const STRAG_BOUNCE = 0.7;
/** Seconds the basalt takes to swallow the straggler after its bounce. */
const STRAG_SINK = 0.1;

/** Table surface height under (x, z) (travertine panels are slightly raised). */
const surfaceY = (x: number): number => (Math.abs(x) > 1.72 ? PANEL_TOP : 0);

/** Pose of a floating rock before the flare (deterministic); writes `out`, returns its float time. */
function floatPose(d: RockData, i: number, c: number, cx: number, cz: number, out: THREE.Vector3): number {
  const s = d.sz[i]!;
  const tau = Math.max(0, c - T_ROCKS - d.td[i]!);
  const pop = 1 - Math.exp(-tau * 15);
  const y = -1.5 * s + pop * (1.5 * s + 0.05 + s * 0.6) + 0.5 * d.acc[i]! * tau * tau;
  const ang = d.a0[i]! + 0.5 * d.orb[i]! * tau * tau;
  const rr = d.r0[i]! - 0.14 * tau;
  out.set(cx + Math.cos(ang) * rr, y, cz + Math.sin(ang) * rr);
  return tau;
}

/** Seconds after the flare until the straggler touches the table (and where). */
function stragglerLanding(d: RockData, cx: number, cz: number): { t: number; at: THREE.Vector3 } {
  const i = d.straggler;
  const p = new THREE.Vector3();
  floatPose(d, i, T_FLARE, cx, cz, p);
  const dx = p.x - cx;
  const dz = p.z - cz;
  const dl = Math.hypot(dx, dz) || 1;
  // iterate once on the landing x (panel height depends on x)
  let t = 0.3;
  for (let k = 0; k < 2; k++) {
    const x = p.x + (dx / dl) * STRAG_VOUT * t;
    const yg = surfaceY(x) + d.sz[i]! * 0.5;
    const h = Math.max(0, p.y - yg);
    t = (STRAG_VUP + Math.sqrt(STRAG_VUP * STRAG_VUP + 2 * STRAG_G * h)) / STRAG_G;
  }
  const at = new THREE.Vector3(p.x + (dx / dl) * STRAG_VOUT * t, 0, p.z + (dz / dl) * STRAG_VOUT * t);
  at.y = surfaceY(at.x) + 0.02;
  return { t, at };
}

function rockMesh(fx: EntranceContext['fx'], body: string, glow: FUniform, geometry: THREE.BufferGeometry): THREE.InstancedMesh {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0.04 }));
  // undersides catch the aura from below + a thin aura rim on the silhouette (reads on dark basalt)
  const under = smoothstep(0.35, -0.85, normalWorld.y).mul(0.85).add(0.15);
  const rimF = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
  mat.emissiveNode = uniform(new THREE.Color(body)).mul(glow).mul(under.add(rimF.mul(0.9)));
  const mesh = new THREE.InstancedMesh(geometry, mat, ROCKS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  // real contact cue: the floating rocks drop shadows on the table (vertical separation reads)
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  return fx.track(mesh);
}

/** The lit, shadow and Ultra normals passes all need the per-instance color and transform layout. */
export function warmAuraRocks(fx: EntranceContext['fx'], park: THREE.Object3D): void {
  const mesh = rockMesh(fx, '#FFFFFF', uniform(0), new THREE.IcosahedronGeometry(1, 0));
  mesh.setColorAt(0, new THREE.Color());
  mesh.count = 1;
  fx.add(mesh, park);
}

function rocks(ctx: EntranceContext, pal: AuraPalette, d: RockData): Rocks {
  const { fx, pedestalTop } = ctx;
  const cx = pedestalTop.x;
  const cz = pedestalTop.z;
  const { sz, ax, asp, spin, vOut, vUp } = d;
  const glow = uniform(0);
  const mesh = rockMesh(fx, pal.body, glow, rockGeometry());
  const basalt = new THREE.Color('#34353A');
  const trav = new THREE.Color('#B9B1A3');
  const tint = new THREE.Color();
  for (let i = 0; i < ROCKS; i++) {
    tint.copy(d.trav[i] ? trav : basalt).multiplyScalar(0.85 + Math.random() * 0.3);
    if (i === d.straggler) tint.set('#D3CBBC');
    mesh.setColorAt(i, tint);
  }

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _ax = new THREE.Vector3();
  let flareAt = -1;

  const strag = d.straggler;
  const land = stragglerLanding(d, cx, cz);
  const bounceT = (2 * STRAG_BOUNCE) / STRAG_G;

  const write = (c: number) => {
    for (let i = 0; i < ROCKS; i++) {
      const s = sz[i]!;
      let scale = s;
      let rot: number;
      if (flareAt >= 0 && c >= flareAt) {
        const tau0 = floatPose(d, i, flareAt, cx, cz, _p);
        const tf = c - flareAt;
        const dx = _p.x - cx;
        const dz = _p.z - cz;
        const dl = Math.hypot(dx, dz) || 1;
        if (i === strag) {
          // ignores the blast: drops back, one small bounce, then sinks into the basalt
          const tAir = Math.min(tf, land.t);
          _p.x += (dx / dl) * STRAG_VOUT * tAir;
          _p.z += (dz / dl) * STRAG_VOUT * tAir;
          const yg = surfaceY(_p.x) + s * 0.5;
          if (tf < land.t) {
            _p.y += STRAG_VUP * tf - 0.5 * STRAG_G * tf * tf;
            rot = spin[i]! * (tau0 + tf);
          } else {
            const tb = tf - land.t;
            rot = spin[i]! * (tau0 + land.t);
            if (tb < bounceT) _p.y = yg + STRAG_BOUNCE * tb - 0.5 * STRAG_G * tb * tb;
            else {
              const k = Math.min(1, Math.max(0, (tb - bounceT - 0.01) / STRAG_SINK));
              _p.y = yg - k * k * (3 - 2 * k) * s * 2.1;
            }
          }
        } else {
          _p.x += (dx / dl) * vOut[i]! * tf;
          _p.z += (dz / dl) * vOut[i]! * tf;
          _p.y += vUp[i]! * tf - 3.5 * tf * tf;
          rot = spin[i]! * tau0 + spin[i]! * 4 * tf;
          const k = Math.min(1, Math.max(0, (tf - 0.1) / 0.34));
          scale = s * (1 - k * k * (3 - 2 * k));
        }
      } else {
        rot = spin[i]! * floatPose(d, i, c, cx, cz, _p);
      }
      _ax.set(ax[i * 3]!, ax[i * 3 + 1]!, ax[i * 3 + 2]!);
      _q.setFromAxisAngle(_ax, rot);
      _s.set(asp[i * 3]! * scale, asp[i * 3 + 1]! * scale, asp[i * 3 + 2]! * scale);
      if (scale < 1e-4) _s.setScalar(1e-4);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  write(0);
  fx.add(mesh);

  return {
    mesh,
    glow,
    write,
    flare: (c: number) => {
      flareAt = c;
    },
  };
}

/** Dust puff + stone chips where each rock tears out of the table. */
function scheduleRockPuffs(ctx: EntranceContext, tl: gsap.core.Timeline, pal: AuraPalette, d: RockData): void {
  const { fx, pedestalTop } = ctx;
  for (let i = 0; i < ROCKS; i++) {
    const bx = pedestalTop.x + Math.cos(d.a0[i]!) * d.r0[i]!;
    const bz = pedestalTop.z + Math.sin(d.a0[i]!) * d.r0[i]!;
    const s = d.sz[i]!;
    const stone = d.trav[i] ? '#B9B1A3' : '#4A4B50';
    tl.call(
      () => {
        fx.burst({
          count: 3,
          at: [bx, 0.05, bz],
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [0.3, 0.8] },
          life: [0.4, 0.7],
          size: [0.08 + s, 0.14 + s * 1.5],
          endScale: 1.7,
          color: [pal.dust],
          gravity: -0.2,
          drag: 2.2,
          shape: 'smoke',
          spin: [-1, 1],
          blend: 'alpha',
          intensity: 0.42,
        });
        fx.burst({
          count: 3,
          at: [bx, 0.04, bz],
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.8, 1.8] },
          life: [0.3, 0.5],
          size: [0.02, 0.035],
          color: [stone, '#6B655C'],
          gravity: 7,
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 0.95,
        });
      },
      [],
      T_ROCKS + d.td[i]!,
    );
  }
}

/* ── body tremble with growing amplitude (returns to identity) ──────────── */

function tremble(ctx: EntranceContext, tl: gsap.core.Timeline, t0: number, dur: number, a0: number, a1: number, steps: number): void {
  const b = ctx.slab.body;
  const dt = dur / steps;
  for (let i = 0; i < steps; i++) {
    const k = i / (steps - 1);
    const a = a0 + (a1 - a0) * k * k;
    tl.to(b.position, { x: (Math.random() * 2 - 1) * a, y: (Math.random() * 2 - 1) * a * 0.55, duration: dt, ease: 'none' }, t0 + i * dt);
    tl.to(b.rotation, { z: (Math.random() * 2 - 1) * a * 0.8, duration: dt, ease: 'none' }, t0 + i * dt);
  }
  tl.to(b.position, { x: 0, y: 0, z: 0, duration: 0.04, ease: 'power1.out' }, t0 + dur);
  tl.to(b.rotation, { z: 0, duration: 0.04, ease: 'power1.out' }, t0 + dur);
}

/* ── the archetype ──────────────────────────────────────────────────────── */

const aura: EntranceFn = (ctx, tl) => {
  const { fx, rest, slab, character, pedestalTop } = ctx;
  const pal = palette(ctx);
  const cx = rest.position.x;
  const cz = rest.position.z;
  const center = rest.position.clone();
  // ground rings ride just above the raised travertine inlays (else the panels hide them)
  const ground = new THREE.Vector3(pedestalTop.x, PANEL_TOP + 0.012, pedestalTop.z);
  const rd = rockData();
  const shell = auraShell(ctx, pal);
  const rk = rocks(ctx, pal, rd);
  shell.mesh.visible = rk.mesh.visible = false;
  let clock = 0;
  let charging = true;

  /**
   * Concentric ground pulse. Linear growth + big radius so each ring clears the pedestal base
   * (r = 1.3) while still bright, then rolls out over the basalt and the travertine inlays.
   */
  const groundPulse = (big: boolean) => {
    const k = big ? 1.15 : 1;
    groundRing(ctx, ground, { color: pal.body, from: 1.3, to: 4.4 * k, duration: 0.62 * k, width: 0.035, intensity: big ? 3.6 : 3 });
    groundRing(ctx, ground, { color: pal.tip, from: 1.3, to: 3.6 * k, duration: 0.6 * k, width: 0.026, intensity: big ? 3 : 2.4, delay: 0.09 });
    if (big) groundRing(ctx, ground, { color: pal.body, from: 1.3, to: 3.0, duration: 0.55, width: 0.022, intensity: 2.2, delay: 0.18 });
    fx.burst({
      count: big ? 30 : 20,
      at: [ground.x, 0.08, ground.z],
      ring: { radius: [1.3, 1.45] },
      velocity: { radial: [1.4, 2.8] },
      life: [0.55, 0.85],
      size: [0.16, 0.3],
      endScale: 2.1,
      color: [pal.dust, pal.dust, pal.shadow],
      gravity: -0.25,
      drag: 2.2,
      shape: 'smoke',
      spin: [-1.2, 1.2],
      blend: 'alpha',
      intensity: 0.6,
    });
    fx.pedestalKick(big ? 7 : 4, 0.8);
  };

  /* 0.00 — CHARGE */
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_aura', { volume: 1 });
    fx.ambience(0.55, 0.3);
    fx.key({ color: pal.body, intensity: 1.05, angle: 0.27, duration: 0.25 });
    fx.pedestalGlow(pal.body, 1.5, 0.3);
    fx.light([cx, 2.3, cz + 0.35], { color: pal.body, intensity: 10, attack: 0.55, duration: 0.45, distance: 7 });

    shell.mesh.visible = rk.mesh.visible = true;
    fx.tween(shell.env, { value: 1, duration: 0.16, ease: 'power2.out' });
    fx.tween(shell.rim, { value: 1, duration: 0.2, ease: 'power2.out' });
    fx.tween(shell.reach, { value: 0.3, duration: 0.36, ease: 'power2.out' });

    fx.tween(rk.glow, { value: 0.6, duration: 0.7, ease: 'power1.in' });

    fx.onUpdate((dt) => {
      clock += dt;
      shell.time.value += dt;
      rk.write(clock);
      if (charging) fx.fov(-dt * 9);
    });

    fx.pillar([cx, pedestalTop.y, cz - 0.62], { color: pal.body, radius: 0.5, height: 3.0, duration: 0.86, intensity: 0.45, swirl: 2.8 });
    groundPulse(false);

    // Particle streams spawn at the SIDES and BEHIND the slab only: nothing additive crosses
    // the portrait (the front arc of a full ring sat between the camera and the glass).
    for (const side of [-1, 1] as const) {
      // rising embers hugging the slab flanks
      fx.stream({
        rate: 28,
        duration: 0.76,
        count: 0,
        at: [cx + side * 0.68, pedestalTop.y + 0.12, cz - 0.14],
        spread: [0.16, 0.04, 0.26],
        velocity: { dir: [side * 0.12, 1, 0], cone: 0.25, speed: [0.9, 2.0] },
        life: [0.45, 0.85],
        size: [0.035, 0.07],
        endScale: 0.3,
        color: [pal.body, pal.tip, pal.core],
        gravity: -1.8,
        drag: 0.8,
        shape: 'ember',
        hot: 0.25,
        intensity: 2.1,
      });
      // bigger embers licking up from the disc edge, where they read against the dark room
      fx.stream({
        rate: 9,
        duration: 0.7,
        count: 0,
        at: [cx + side * 1.02, pedestalTop.y + 0.04, cz - 0.1],
        spread: [0.12, 0.02, 0.32],
        velocity: { dir: [side * 0.2, 1, 0], cone: 0.2, speed: [1.2, 2.2] },
        life: [0.55, 0.85],
        size: [0.07, 0.11],
        endScale: 0.25,
        color: [pal.body, pal.tip, pal.accent],
        gravity: -1.4,
        drag: 0.9,
        shape: 'ember',
        hot: 0.35,
        intensity: 2.4,
      });
      // ki streaks shooting up past the slab edges
      fx.stream({
        rate: 22,
        duration: 0.74,
        count: 0,
        at: [cx + side * 0.66, 0.8, cz - 0.1],
        spread: [0.1, 0.45, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.05, speed: [3.5, 6] },
        life: [0.16, 0.3],
        size: [0.018, 0.03],
        endScale: 0.6,
        color: [pal.core, pal.body],
        gravity: -3,
        shape: 'spark',
        stretch: 0.07,
        intensity: 2.4,
      });
    }
    // dark aura smoke billowing BEHIND the slab (contrast backdrop for the flames)
    fx.stream({
      rate: 30,
      duration: 0.7,
      count: 0,
      at: [cx, pedestalTop.y + 0.15, cz - 0.42],
      spread: [0.85, 0.08, 0.22],
      velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.5, 1.1] },
      life: [0.6, 0.95],
      size: [0.28, 0.5],
      endScale: 1.8,
      color: [pal.shadow],
      gravity: -0.7,
      drag: 1,
      shape: 'smoke',
      spin: [-1.5, 1.5],
      blend: 'alpha',
      intensity: 0.4,
    });
  }, [], 0);

  // spiral wisps (ribbon trails corkscrewing up around the slab)
  const wisp = (phase: number, dir: 1 | -1, col: string, dur: number) => {
    const dummy = fx.add(new THREE.Object3D());
    const proxy = { k: 0 };
    const apply = () => {
      const k = proxy.k;
      const a = phase + dir * k * Math.PI * 2.2;
      const rr = 0.8 - 0.28 * k;
      dummy.position.set(cx + Math.cos(a) * rr, pedestalTop.y + 0.15 + k * 2.5, cz + Math.sin(a) * rr * 0.7);
    };
    apply();
    const stop = fx.trail(dummy, { color: col, width: 0.03, length: 20, intensity: 2.0 });
    fx.tween(proxy, { k: 1, duration: dur, ease: 'power1.in', onUpdate: apply, onComplete: () => stop(0.12) });
  };
  tl.call(() => wisp(0.2, 1, pal.body, 0.5), [], 0.05);
  tl.call(() => wisp(Math.PI + 0.4, 1, pal.accent, 0.46), [], 0.22);
  tl.call(() => wisp(1.9, -1, pal.body, 0.4), [], 0.4);

  scheduleRockPuffs(ctx, tl, pal, rd);
  // the straggler lands (timing joke): tick + puff + a tiny ring, then the basalt swallows it
  // (the sink finishes in the director's linger window, while the scope is still alive)
  const landing = stragglerLanding(rd, pedestalTop.x, pedestalTop.z);
  tl.call(
    () => {
      fx.sfx('ui_hover', { volume: 0.9, rate: 0.8 });
      groundRing(ctx, landing.at, { color: pal.body, from: 0.08, to: 0.42, duration: 0.28, width: 0.018, intensity: 2.4 });
      fx.burst({
        count: 5,
        at: landing.at,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: 1.3, speed: [0.2, 0.6] },
        life: [0.4, 0.6],
        size: [0.1, 0.18],
        endScale: 1.6,
        color: [pal.dust],
        drag: 2.5,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.65,
      });
      fx.burst({
        count: 4,
        at: landing.at,
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.6, 1.3] },
        life: [0.25, 0.4],
        size: [0.018, 0.03],
        color: ['#D3CBBC', '#8E877C'],
        gravity: 7,
        shape: 'shard',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 0.95,
      });
    },
    [],
    Math.min(T_END - 0.02, T_FLARE + landing.t),
  );

  /* slab: slow rise with a growing tremble */
  reveal(ctx, tl, 0);
  tl.fromTo(
    slab.group.position,
    { x: cx, y: rest.position.y - START_DROP, z: cz },
    { x: cx, y: rest.position.y + PEAK_LIFT, z: cz, duration: 0.78, ease: 'sine.inOut', immediateRender: false },
    0,
  );
  tl.fromTo(slab.group.scale, { x: 0.9, y: 0.9, z: 0.9 }, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'power2.out', immediateRender: false }, 0);
  tremble(ctx, tl, 0.02, T_FLARE - 0.04, 0.004, 0.03, 22);

  /* 0.40 — ground pulse #2, the aura throbs */
  tl.call(() => {
    groundPulse(true);
    // behind the slab (out of the glass mirror path): back-lights the smoke and the rocks
    fx.light([cx, 0.55, cz - 1.0], { color: pal.body, intensity: 9, duration: 0.3, distance: 6 });
    fx.shake(0.08);
    fx.timeline().to(shell.reach, { value: 0.44, duration: 0.07, ease: 'power2.out' }).to(shell.reach, { value: 0.34, duration: 0.16, ease: 'power2.inOut' });
  }, [], T_PULSE2);

  /* 0.62 — CLENCH: the aura is sucked in, burns hotter */
  tl.call(() => {
    fx.ambience(0.32, 0.14);
    fx.key({ intensity: 1.6, angle: 0.2, duration: 0.14 });
    fx.tween(shell.reach, { value: 0.12, duration: 0.17, ease: 'power2.in' });
    fx.tween(shell.intensity, { value: 1.7, duration: 0.17, ease: 'power2.in' });
    fx.burst({
      count: 56,
      at: [cx, center.y - 0.05, cz - 0.12],
      ring: { radius: [1.3, 1.9], axis: 'z' },
      velocity: { radial: [-6.5, -5] },
      life: [0.16, 0.22],
      size: [0.02, 0.035],
      color: [pal.core, pal.tip],
      shape: 'spark',
      stretch: 0.05,
      intensity: 3,
    });
  }, [], T_CLENCH);
  tl.to(slab.body.scale, { x: 0.955, y: 0.955, z: 1, duration: T_FLARE - T_CLENCH - 0.02, ease: 'power2.in' }, T_CLENCH);

  /* 0.80 — FLARE */
  tl.call(() => {
    charging = false;
    const at = new THREE.Vector3(cx, rest.position.y + PEAK_LIFT - 0.05, cz + 0.06);
    // flare elements centred BEHIND the glass: the opaque slab masks their middle, so the burst
    // blows out around the silhouette instead of washing the portrait
    const behind = new THREE.Vector3(cx, at.y, cz - 0.3);
    fx.sfx('vfx_impact', { volume: 0.42, rate: 1.12 });
    fx.hitStop(0.06, 0.06);
    fx.flash(pal.core, 0.22, 0.045);
    fx.shake(0.32);
    fx.fov(5);
    fx.ambience(0.72, 0.3);
    fx.key({ intensity: 1.0, angle: 0.32, duration: 0.3 });
    fx.haze(pal.body, 0.3, 0.6);
    fx.pedestalKick(10, 1.0);
    fx.light([cx, 1.8, cz - 1.1], { color: pal.core, intensity: 16, duration: 0.38, distance: 8 });
    fx.tween(shell.reach, { value: 0.55, duration: 0.16, ease: 'expo.out' });
    fx.tween(shell.rim, { value: 0, duration: 0.12, ease: 'power2.out' });
    fx.tween(shell.env, { value: 0, duration: 0.16, ease: 'power1.out' });
    rk.flare(clock);
    // rocks flare, then keep a faint aura rim (the straggler still glows when it lands)
    fx.timeline()
      .to(rk.glow, { value: 1.3, duration: 0.04 })
      .to(rk.glow, { value: 0.45, duration: 0.26, ease: 'power2.out' })
      .to(rk.glow, { value: 0, duration: 0.5, ease: 'power1.in' }, '+=0.3');
    // the aura erupts upward: a short column of the character hue behind the slab
    fx.pillar([cx, pedestalTop.y, cz - 0.95], { color: pal.body, radius: 0.62, height: 5.0, duration: 0.3, intensity: 1.0, swirl: 5 });
    // aura-shaped echo of the slab blown outward from behind the silhouette
    const echo = fx.ghost(slab, { color: pal.body, opacity: 0.8, intensity: 2.2, portrait: 0, duration: 0.3 });
    echo.object.translateZ(-(SLAB.D + 0.03));
    fx.tween(echo.object.scale, { x: 1.7, y: 1.7, z: 1, duration: 0.26, ease: 'expo.out' });
    fx.tween(echo.opacity, { value: 0, duration: 0.26, ease: 'power1.out' });
    fx.shockwave(behind, { color: pal.core, radius: 2.5, duration: 0.38, facing: 'camera', intensity: 3, thickness: 0.05 });
    // the ground wave: linear, so the table slabs can jolt exactly when it reaches them
    const WAVE_R = 7.5;
    const WAVE_T = 0.62;
    groundRing(ctx, ground, { color: pal.core, from: 1.3, to: WAVE_R, duration: WAVE_T, width: 0.045, intensity: 3.6, fade: 'sine.out' });
    groundRing(ctx, ground, { color: pal.body, from: 1.3, to: 4.6, duration: 0.5, width: 0.03, intensity: 2.6, delay: 0.07 });
    // horizontal ring of sparks sprayed over the disc, under the slab
    fx.burst({
      count: 90,
      at: [cx, pedestalTop.y + 0.24, cz],
      ring: { radius: [0.35, 0.55] },
      velocity: { radial: [6, 10], dir: [0, 1, 0], speed: [0, 1.2], cone: 0.4 },
      life: [0.3, 0.5],
      size: [0.025, 0.05],
      color: [pal.core, pal.body, pal.tip],
      drag: 3.2,
      gravity: 2,
      shape: 'spark',
      stretch: 0.05,
      hot: 0.6,
      intensity: 3,
    });
    // vertical (camera-plane) ring burst around the silhouette
    fx.burst({
      count: 70,
      at: [cx, at.y, cz - 0.12],
      ring: { radius: [0.8, 0.95], axis: 'z' },
      velocity: { radial: [3.5, 6.5] },
      life: [0.25, 0.42],
      size: [0.02, 0.04],
      color: [pal.core, pal.tip],
      drag: 2.6,
      shape: 'spark',
      stretch: 0.045,
      intensity: 3,
    });
    // stone dust rolling over the table
    fx.burst({
      count: 30,
      at: [ground.x, 0.08, ground.z],
      ring: { radius: [1.35, 1.5] },
      velocity: { radial: [2.6, 4.2] },
      life: [0.6, 0.95],
      size: [0.2, 0.36],
      endScale: 2.2,
      color: [pal.dust, pal.dust, pal.shadow],
      gravity: -0.3,
      drag: 2.4,
      shape: 'smoke',
      spin: [-1.2, 1.2],
      blend: 'alpha',
      intensity: 0.6,
    });
    // afterglow motes drifting around (and behind) the silhouette
    fx.burst({
      count: 36,
      at: behind,
      spread: [1.1, 0.9, 0.15],
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 1.0] },
      life: [0.6, 1.0],
      size: [0.02, 0.04],
      color: [pal.core, pal.tip, pal.tip, pal.accent],
      gravity: -0.6,
      drag: 1.5,
      shape: 'ember',
      intensity: 2.4,
    });
    // the wave travels through the table: each slab jolts when the ground ring reaches it
    for (const s of ctx.tableSlabs) {
      const dist = Math.hypot(s.group.position.x - ground.x, s.group.position.z - ground.z);
      fx.jolt(s.group, { height: 0.07, tilt: 0.05, duration: 0.45, delay: Math.min(0.7, Math.max(0, (dist - 1.3) / (WAVE_R - 1.3)) * WAVE_T) });
    }
    slab.pulse(3.2, 0.6);
  }, [], T_FLARE);
  tl.to(slab.body.scale, { x: 1.06, y: 1.06, z: 1, duration: 0.05, ease: 'power3.out' }, T_FLARE);
  tl.to(slab.body.scale, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'elastic.out(1.1, 0.5)' }, T_FLARE + 0.05);
  // (no glint of our own here: the director glints the glass when the entrance ends)

  /* 0.84 — drop to rest with a squash */
  tl.to(slab.group.position, { y: rest.position.y, duration: T_SETTLE - T_DROP, ease: 'power2.inOut' }, T_DROP);
  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.81);
  settle(ctx, tl, T_SETTLE, 0.1);
  tl.to({}, { duration: 0.01 }, T_END - 0.01);
};

export default aura;
