import * as THREE from 'three/webgpu';
import {
  uniform,
  uv,
  float,
  vec2,
  vec3,
  mix,
  abs,
  max,
  min,
  sin,
  atan,
  length,
  smoothstep,
  attribute,
  mx_noise_float,
  time,
} from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import { reveal, enterFrom, settle, rattle, slabPoint, mixHex } from '../choreo';
import { SLAB } from '../../engine/layout';
import { POSES } from '../../engine/CameraRig';
import { DEVICE } from '../../engine/device';
import { smokeVolume } from '../volume';

/**
 * SHADOW — "Fuori dal Buio": the vault is swallowed by ink and the slab is pulled out of it.
 *
 *  0.00  GATHERING — the room lights sink and the key lamp narrows to a thin, cold shaft. An ink
 *        pool spreads over the travertine disc (ragged noise edge, slow three-armed swirl), and
 *        seven ink tendrils (alpha-blended, near-black tinted with the primary, with a thin ragged
 *        fringe so they read on the dark basalt) slither in from the table and wind up into a
 *        twisting vortex whose throat stays open below the slab's place. Smoke puffs and embers
 *        ride their heads; wisps of ink are drawn up out of the throat. Character SFX here.
 *  0.22  ECLIPSE — above the throat a void opens: a perfectly black disc with a razor-thin ring
 *        of light and a faint corona (a black sun, not a lit sphere); light motes are sucked in.
 *  0.25  Something in there looks back: two thin slit eyes open in the black, narrow (0.33),
 *        shut — and the void plunges down into the vortex, collapsing to a pin-point (0.40)...
 *  0.42  RISE — the slab is pulled up out of the ink pool, twisting, still a black silhouette
 *        (slab.dim + an ink veil over its face); ink splashes up its faces and drips off it.
 *  0.62  EMERGENCE — the shadows flinch, a thin rim of light runs round the slab from the bottom
 *        to the top and the ink veil is wiped off its face right behind it (lights on). Its
 *        shadow self — two dark slab-shaped echoes with a fine outline — is torn off and thrown
 *        up and out to both sides, dark and solid for a beat before it erodes; the tendrils
 *        slither back outward and dissolve, the pool opens from the centre into a ring and dark
 *        smoke rolls off the disc. The room comes back up.
 *  0.68  Two glints (top-left / bottom-right corners) + glass sweep.
 *  0.86  Settle. ~1.06 s.
 *
 * Every colour comes from ctx.colors. Vivid sources get a saturated light colour; pale / grey
 * sources (Venom, Griffith, The Knight, Rorschach...) keep their own faint hue and go
 * silver-white instead, so no character ever gets a light colour that is not in its palette.
 * The ink is the primary pushed to near-black (neutral when the primary is pale).
 */

const T_VOID = 0.22;
const T_EYES = 0.25;
const T_SQUINT = 0.33;
const T_EYES_OFF = 0.395;
const T_PLUNGE = 0.4;
const T_RISE = 0.42;
const RISE_D = 0.42;
const T_EMERGE = 0.62;
/** Rim run bottom → top (the veil is wiped right behind it). */
const ZIP_D = 0.16;
const T_GLINT = 0.68;
const T_SETTLE = 0.86;
const SETTLE_D = 0.18;
const T_END = 1.06;

/** Gathering: tendril heads travel the whole spiral in this time. */
const GATHER_D = 0.34;
/** Tendrils already enter the frame from the table at t = 0. */
const HI0 = 0.12;
const N_TENDRILS = 7;
const SEG = 72;
/** Radius of the vortex throat (the tendrils never converge to a point). */
const THROAT_R = 0.17;
/** Void (eclipse) radius, and the open gap between the throat and its lower edge. */
const VOID_R = 0.3;
const THROAT_GAP = 0.3;
/** Start offset of the slab (below the disc: it is pulled out of the pool). */
const RISE_FROM_Y = -1.85;
const RISE_ROT = [0.26, -0.55, 0.04] as const;

type FUniform = THREE.UniformNode<'float', number>;

interface ShadowPalette {
  /** Near-black, tinted with the primary. */
  ink: string;
  /** Darker-than-mid tint for the transition into the fringe. */
  inkEdge: string;
  smoke: string;
  smoke2: string;
  /** Light colour (primary, or secondary when the primary is too dark). */
  rim: string;
  rimCore: string;
  eye: string;
  /** Deep coloured light. */
  deep: string;
}

interface Hsl {
  h: number;
  s: number;
  l: number;
}

function hslOf(c: THREE.Color): Hsl {
  const o = { h: 0, s: 0, l: 0 };
  c.getHSL(o, THREE.SRGBColorSpace);
  return o;
}

function hsl(h: number, s: number, l: number): string {
  return `#${new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace).getHexString()}`;
}

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

function palette(ctx: EntranceContext): ShadowPalette {
  const { primary, secondary } = ctx.colors;
  const P = hslOf(primary);
  const src = P.l < 0.18 || (P.s < 0.2 && P.l < 0.36) ? secondary : primary;
  const S = hslOf(src);
  // Only push saturation on sources that already have some; pale / grey sources keep their own
  // faint hue and become a silver-white light instead of an invented neon.
  const vivid = S.s >= 0.4;
  const rim = vivid ? hsl(S.h, Math.max(0.72, S.s), clamp(S.l, 0.5, 0.68)) : hsl(S.h, Math.min(0.36, S.s * 1.05), clamp(S.l, 0.74, 0.82));
  const inkS = P.s >= 0.4 ? Math.min(0.7, P.s) : P.s * 0.5;
  return {
    ink: hsl(P.h, inkS, 0.035),
    inkEdge: vivid ? hsl(S.h, Math.max(0.5, S.s), 0.11) : hsl(S.h, S.s * 0.6, 0.1),
    smoke: hsl(P.h, Math.min(0.5, inkS), 0.06),
    smoke2: hsl(P.h, Math.min(0.3, inkS), 0.15),
    rim,
    rimCore: mixHex(rim, '#FFFFFF', 0.55),
    eye: mixHex(rim, '#FFFFFF', 0.3),
    deep: vivid ? hsl(S.h, Math.max(0.6, S.s), 0.3) : hsl(S.h, S.s * 0.8, 0.32),
  };
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function mat(ctx: EntranceContext, blending: THREE.Blending, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return ctx.fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending }));
}

/** Signed distance to a rounded rectangle the size of the slab face (q in world units). */
function slabSd(q: THREE.Node<'vec2'>, rad: number): THREE.Node<'float'> {
  const dd = vec2(abs(q.x).sub(SLAB.W / 2 - rad), abs(q.y).sub(SLAB.H / 2 - rad));
  return length(max(dd, vec2(0.0, 0.0))).add(min(max(dd.x, dd.y), 0.0)).sub(rad);
}

/* ── ink pool on the pedestal disc ──────────────────────────────────────── */

interface InkPool {
  mesh: THREE.Mesh;
  spread: FUniform;
  hole: FUniform;
  amp: FUniform;
}

function inkPool(ctx: EntranceContext, pal: ShadowPalette): InkPool {
  const { fx, pedestalTop } = ctx;
  const spread = uniform(0);
  const hole = uniform(-0.4);
  const amp = uniform(1);
  const m = mat(ctx, THREE.NormalBlending, THREE.FrontSide);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const dir = p.div(max(r, 0.001));
  const n = mx_noise_float(vec3(dir.mul(2.4), time.mul(0.8))).mul(0.5).add(0.5);
  const edge = r.add(n.mul(0.16));
  const body = smoothstep(spread, spread.sub(0.1), edge);
  const inner = r.sub(n.mul(0.2));
  const holeM = smoothstep(hole.sub(0.16), hole, inner);
  // three slow spiral arms (sin of 3·angle is seamless across the atan cut)
  const arms = sin(atan(p.y, p.x).mul(3.0).add(r.mul(11.0)).sub(time.mul(6.0))).mul(0.5).add(0.5);
  const rimBand = max(smoothstep(spread.sub(0.2), spread, edge), smoothstep(hole.add(0.18), hole, inner).mul(smoothstep(0.02, 0.1, hole)));
  const cInk = uniform(new THREE.Color(pal.ink));
  const cEdge = uniform(new THREE.Color(pal.inkEdge));
  const cRim = uniform(new THREE.Color(pal.rim));
  m.colorNode = mix(cInk, cEdge, arms.mul(0.45)).add(cRim.mul(rimBand.pow(3.0)).mul(0.32));
  m.opacityNode = body
    .mul(holeM)
    .mul(arms.mul(0.05).add(0.95))
    .mul(smoothstep(1.0, 0.95, r))
    .mul(amp)
    .min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.CircleGeometry(0.9, 96), m));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pedestalTop.x, pedestalTop.y + 0.006, pedestalTop.z);
  mesh.renderOrder = 16;
  return { mesh, spread, hole, amp };
}

/* ── ink tendrils winding up into an open vortex ────────────────────────── */

interface Tendrils {
  mesh: THREE.Mesh;
  /** Visible window along the spiral [lo, hi] (0 = outer start, 1 = throat). */
  lo: FUniform;
  hi: FUniform;
  dissolve: FUniform;
  amp: FUniform;
  /** World-space samples (per tendril) for smoke / embers + head arrival times. */
  samples: { p: THREE.Vector3; t: number }[];
}

function tendrils(ctx: EntranceContext, pal: ShadowPalette, axis: THREE.Vector3, throatY: number): Tendrils {
  const { fx, pedestalTop } = ctx;
  const cx = pedestalTop.x;
  const cz = pedestalTop.z;
  // the vortex leans toward the slab axis even if the rest pose is not centred on the pedestal
  const ox = axis.x - cx;
  const oz = axis.z - cz;
  const cam = new THREE.Vector3(...POSES.reveal.position);
  const nv = N_TENDRILS * (SEG + 1) * 2;
  const pos = new Float32Array(nv * 3);
  const along = new Float32Array(nv);
  const across = new Float32Array(nv);
  const seed = new Float32Array(nv);
  const offs = new Float32Array(nv);
  const index: number[] = [];
  const samples: { p: THREE.Vector3; t: number }[] = [];
  const P = new THREE.Vector3();
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const T = new THREE.Vector3();
  const flat = new THREE.Vector3();
  const bb = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const S = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  for (let k = 0; k < N_TENDRILS; k++) {
    const R0 = 2.1 + Math.random() * 0.6;
    const a0 = (k / N_TENDRILS) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const turns = 0.6 + Math.random() * 0.25;
    const W = 0.11 + Math.random() * 0.06;
    const sd = Math.random();
    const off = -Math.random() * 0.16;
    // each tendril tops out at its own height: a ragged open throat, never a single point
    const yTop = throatY - Math.random() * 0.16;
    const point = (s: number, out: THREE.Vector3): THREE.Vector3 => {
      const r = THROAT_R + (R0 - THROAT_R) * Math.pow(1 - s, 1.2);
      const a = a0 - turns * Math.PI * 2 * s;
      const ex = 0.66 + 0.34 * (1 - Math.min(1, r / 2.0));
      const x = r * Math.cos(a) * ex;
      const z = r * Math.sin(a);
      const d = Math.hypot(x, z);
      const up = Math.pow(smooth(0.95, THROAT_R, d), 1.5);
      const y = 0.08 + 0.34 * smooth(1.75, 1.05, d) + (yTop - 0.42) * up;
      return out.set(x + ox * up, y, z + oz * up);
    };
    const base = k * (SEG + 1) * 2;
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG;
      point(s, P);
      point(Math.min(1, s + 0.01), A);
      point(Math.max(0, s - 0.01), B);
      T.subVectors(A, B).normalize();
      flat.crossVectors(T, UP);
      if (flat.lengthSq() < 1e-6) flat.set(1, 0, 0);
      flat.normalize();
      toCam.set(cam.x - (P.x + cx), cam.y - P.y, cam.z - (P.z + cz));
      bb.crossVectors(T, toCam).normalize();
      if (bb.dot(flat) < 0) bb.negate();
      const lift = smooth(0.12, 0.5, P.y - 0.08);
      S.copy(flat).lerp(bb, lift).normalize();
      // thick and inky on the table, thinning to wisps as they wind up the vortex
      const w = W * smooth(0, 0.22, s) * (1 - 0.84 * Math.pow(s, 1.25)) * (1.25 - 0.25 * lift) + 0.004;
      for (let j = 0; j < 2; j++) {
        const v = base + i * 2 + j;
        const sg = j === 0 ? 1 : -1;
        pos[v * 3] = P.x + S.x * w * sg;
        pos[v * 3 + 1] = P.y + S.y * w * sg;
        pos[v * 3 + 2] = P.z + S.z * w * sg;
        along[v] = s;
        across[v] = sg;
        seed[v] = sd;
        offs[v] = off;
      }
      if (i < SEG) {
        const a = base + i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      if (i > 0 && i % 12 === 0 && i < SEG) {
        // head reaches s when hi + off = s, with hi = HI0 + (1.18 - HI0)·(t/GATHER_D)²
        const t = GATHER_D * Math.sqrt(Math.min(1, Math.max(0, (s - off - HI0) / (1.18 - HI0))));
        samples.push({ p: new THREE.Vector3(P.x + cx, P.y, P.z + cz), t });
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
  geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('offs', new THREE.BufferAttribute(offs, 1));
  geo.setIndex(index);

  const lo = uniform(0);
  const hi = uniform(0);
  const dissolve = uniform(0);
  const amp = uniform(1);
  const m = mat(ctx, THREE.NormalBlending);
  const sAl = attribute<'float'>('along', 'float');
  const sAc = attribute<'float'>('across', 'float');
  const sSeed = attribute<'float'>('seed', 'float');
  const sOff = attribute<'float'>('offs', 'float');
  const lead = hi.add(sOff);
  const tail = lo.add(sOff);
  const win = smoothstep(lead, lead.sub(0.07), sAl).mul(smoothstep(tail, tail.add(0.24), sAl));
  const n1 = mx_noise_float(vec3(sAl.mul(9.0).sub(time.mul(1.9)), sAc.mul(0.9), sSeed.mul(13.0)));
  const n2 = mx_noise_float(vec3(sAl.mul(26.0).sub(time.mul(3.3)), sAc.mul(2.1), sSeed.mul(7.0).add(4.0)));
  const n = n1.mul(0.6).add(n2.mul(0.4));
  const core = float(1).sub(abs(sAc));
  // raggeder toward the throat: smoke, not tentacles
  const ragged = core.add(n.mul(sAl.mul(0.22).add(0.38))).sub(0.04);
  const body = smoothstep(0.0, 0.2, ragged);
  const evap = smoothstep(dissolve, dissolve.add(0.3), n.mul(0.5).add(0.5).add(core.mul(0.25)));
  const cInk = uniform(new THREE.Color(pal.ink));
  const cEdge = uniform(new THREE.Color(pal.inkEdge));
  const cRim = uniform(new THREE.Color(pal.rim));
  const fringe = smoothstep(0.14, 0.0, ragged);
  m.colorNode = mix(mix(cInk, cEdge, smoothstep(0.42, 0.1, ragged)), cRim.mul(0.6), fringe.mul(0.6));
  m.opacityNode = body.mul(win).mul(evap).mul(amp).mul(0.96).min(1.0);
  const mesh = fx.add(new THREE.Mesh(geo, m));
  mesh.position.set(cx, 0, cz);
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;
  return { mesh, lo, hi, dissolve, amp, samples };
}

/* ── the void: a black sun (opaque black disc, razor-thin ring, faint corona) ── */

interface Eclipse {
  mesh: THREE.Mesh;
  radius: FUniform;
  amp: FUniform;
}

function eclipse(ctx: EntranceContext, pal: ShadowPalette, at: THREE.Vector3, cam: THREE.Vector3): Eclipse {
  const radius = uniform(0);
  const amp = uniform(0);
  const SIZE = VOID_R * 4.4;
  const m = mat(ctx, THREE.NormalBlending, THREE.FrontSide);
  const q = uv().sub(0.5).mul(SIZE);
  const r = length(q);
  const dir = q.div(max(r, 0.0001));
  // a barely-alive edge (the void breathes), scaled down while it is tiny
  const wob = mx_noise_float(vec3(dir.mul(2.2), time.mul(1.7))).mul(0.008).mul(min(radius.mul(6.0), 1.0));
  const R = radius.add(wob);
  const core = smoothstep(R.add(0.003), R.sub(0.007), r);
  const line = smoothstep(0.016, 0.0, abs(r.sub(R)));
  const beads = mx_noise_float(vec3(dir.mul(3.3), time.mul(2.6).add(7.0))).mul(0.5).add(0.5);
  const outside = smoothstep(R.sub(0.002), R.add(0.012), r);
  const corona = smoothstep(R.add(0.17), R, r).pow(2.8).mul(outside);
  const cRim = uniform(new THREE.Color(pal.rim));
  const cCore = uniform(new THREE.Color(pal.rimCore));
  m.colorNode = cRim
    .mul(line.mul(beads.mul(1.5).add(1.1)).add(corona.mul(1.1)))
    .add(cCore.mul(line.pow(4.0).mul(beads).mul(1.3)));
  m.opacityNode = max(core, max(line, corona.mul(0.32))).mul(amp).min(1.0);
  const mesh = ctx.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), m));
  mesh.position.copy(at);
  mesh.lookAt(cam);
  // drawn over the particles: whatever falls in disappears
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  return { mesh, radius, amp };
}

/* ── thin slit eyes in the void ─────────────────────────────────────────── */

function voidEyes(ctx: EntranceContext, pal: ShadowPalette, at: THREE.Vector3, cam: THREE.Vector3): THREE.Group {
  const { fx } = ctx;
  const m = mat(ctx, THREE.AdditiveBlending);
  const q = uv().sub(0.5).mul(2.0);
  const d = length(q.mul(vec2(1.0, 5.6)));
  const core = smoothstep(0.72, 0.22, d);
  const hot = smoothstep(0.36, 0.0, d);
  const halo = smoothstep(1.0, 0.0, length(q.mul(vec2(1.0, 2.4)))).pow(3.0).mul(0.05);
  const cEye = uniform(new THREE.Color(pal.eye));
  m.colorNode = cEye.mul(2.0).add(vec3(1, 1, 1).mul(hot).mul(1.5));
  m.opacityNode = core.add(halo).min(1.0);
  const geo = new THREE.PlaneGeometry(0.32, 0.32);
  const group = new THREE.Group();
  group.position.copy(at);
  group.lookAt(cam);
  for (const side of [-1, 1]) {
    const e = new THREE.Mesh(geo, m);
    e.position.x = side * 0.115;
    e.rotation.z = side * 0.18;
    e.renderOrder = 27;
    e.frustumCulled = false;
    group.add(e);
  }
  group.scale.set(1, 0.001, 1);
  return fx.add(group);
}

/* ── the shadow self: dark slab-shaped echo (built up front, so it compiles at t = 0) ── */

interface DarkGhost {
  mesh: THREE.Mesh;
  opacity: FUniform;
  erode: FUniform;
}

function darkGhost(ctx: EntranceContext, pal: ShadowPalette, phase: number): DarkGhost {
  const { fx, rest } = ctx;
  const op = uniform(0);
  const erode = uniform(0);
  // per-echo noise phase as a uniform: both echoes share one shader program
  const ph = uniform(phase);
  const m = mat(ctx, THREE.NormalBlending);
  const GW = SLAB.W * 1.12;
  const GH = SLAB.H * 1.08;
  const q = uv().sub(0.5).mul(vec2(GW, GH));
  const n = mx_noise_float(vec3(q.mul(3.2), time.mul(1.4).add(ph))).mul(0.5).add(0.5);
  // the outline goes smoky as it erodes
  const sd = slabSd(q, 0.05).add(n.sub(0.5).mul(erode.mul(0.14).add(0.02)));
  const body = smoothstep(0.03, -0.05, sd).mul(n.mul(0.2).add(0.8));
  const line = smoothstep(0.018, 0.0, abs(sd.add(0.004)));
  const keep = smoothstep(erode, erode.add(0.25), n);
  const cInk = uniform(new THREE.Color(pal.ink));
  const cRim = uniform(new THREE.Color(pal.rim));
  // the outline is broken up by the smoke: a shadow's edge, not a frame
  const lineK = line.mul(smoothstep(0.18, 0.62, n));
  m.colorNode = mix(cInk, cRim.mul(1.2), lineK);
  m.opacityNode = max(body, lineK.mul(0.9)).mul(keep).mul(op).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(GW, GH), m));
  mesh.position.copy(rest.position);
  mesh.rotation.copy(rest.rotation);
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  return { mesh, opacity: op, erode };
}

/* ── ink veil over the slab face: wiped off right behind the rim of light ── */

interface Veil {
  mesh: THREE.Mesh;
  amt: FUniform;
}

/** Angle from the bottom centre of the face: 0 at the bottom, π at the top (both sides). */
function bottomAngle(q: THREE.Node<'vec2'>): THREE.Node<'float'> {
  return abs(atan(q.x, q.y.negate()));
}

function inkVeil(ctx: EntranceContext, pal: ShadowPalette, prog: FUniform): Veil {
  const { fx, slab } = ctx;
  const amt = uniform(0);
  const m = mat(ctx, THREE.NormalBlending, THREE.FrontSide);
  const VW = SLAB.W + 0.02;
  const VH = SLAB.H + 0.02;
  const q = uv().sub(0.5).mul(vec2(VW, VH));
  const inside = smoothstep(0.008, -0.004, slabSd(q, 0.05));
  const front = prog.mul(Math.PI * 1.08);
  const cleared = smoothstep(front.sub(0.04), front.sub(0.3), bottomAngle(q));
  const n = mx_noise_float(vec3(q.mul(4.0), time.mul(1.2))).mul(0.5).add(0.5);
  const cInk = uniform(new THREE.Color(pal.ink));
  m.colorNode = cInk;
  m.opacityNode = inside.mul(float(1).sub(cleared)).mul(n.mul(0.22).add(0.78)).mul(amt).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(VW, VH), m), slab.body);
  mesh.position.z = SLAB.D / 2 + 0.016;
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  return { mesh, amt };
}

/* ── thin rim of light running round the slab ───────────────────────────── */

interface RimZip {
  mesh: THREE.Mesh;
  prog: FUniform;
  amp: FUniform;
  grow: FUniform;
  heat: FUniform;
}

function rimZip(ctx: EntranceContext, pal: ShadowPalette): RimZip {
  const { fx, slab } = ctx;
  const prog = uniform(0);
  const amp = uniform(0);
  const grow = uniform(0);
  const heat = uniform(3);
  const m = mat(ctx, THREE.AdditiveBlending);
  const PAD = 0.24;
  const RW = SLAB.W + PAD * 2;
  const RH = SLAB.H + PAD * 2;
  const q = uv().sub(0.5).mul(vec2(RW, RH));
  const off = slabSd(q, 0.045).sub(grow);
  const line = smoothstep(0.013, 0.0, abs(off));
  const outer = smoothstep(0.16, 0.0, off).mul(smoothstep(-0.01, 0.01, off)).mul(0.18);
  const ang = bottomAngle(q);
  const front = prog.mul(Math.PI * 1.08);
  const shown = smoothstep(front, front.sub(0.12), ang);
  const head = smoothstep(0.5, 0.0, abs(ang.sub(front))).mul(smoothstep(0.98, 0.7, prog));
  const cRim = uniform(new THREE.Color(pal.rim));
  const cCore = uniform(new THREE.Color(pal.rimCore));
  m.colorNode = cRim.mul(2.4).add(cCore.mul(head).mul(heat)).mul(amp);
  m.opacityNode = line.add(outer).mul(shown.add(head.mul(0.6))).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(RW, RH), m), slab.body);
  mesh.position.z = SLAB.D / 2 + 0.022;
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  return { mesh, prog, amp, grow, heat };
}

/* ── choreography ───────────────────────────────────────────────────────── */

const shadow: EntranceFn = (ctx, tl) => {
  const { fx, slab, rest, character, pedestalTop } = ctx;
  const pal = palette(ctx);
  const voidPos = rest.position.clone();
  const throatY = voidPos.y - VOID_R - THROAT_GAP;
  const throat = new THREE.Vector3(voidPos.x, throatY, voidPos.z);
  const cam = new THREE.Vector3(...POSES.reveal.position);
  const toCam = cam.clone().sub(voidPos).normalize();
  const eyesAt = voidPos.clone().addScaledVector(toCam, 0.06);
  const disc = pedestalTop.clone().setY(pedestalTop.y + 0.03);
  const warmKey = mixHex('#FFE9CF', pal.rim, 0.2);

  // ink mist (computers): a low, dark cloud with an inside gathers on the disc round the throat, wraps the slab's
  // foot as it is pulled up, and rolls outward and thins when it emerges
  const mist = DEVICE.handheld
    ? null
    : smokeVolume(fx, {
        lit: pal.smoke2,
        shade: pal.ink,
        size: { x: 1.35, y: 0.55, z: 1.15 },
        drift: { x: 0, y: 0.18, z: 0 },
        lump: 0.8,
      });
  if (mist) {
    mist.obj.position.set(pedestalTop.x, pedestalTop.y + 0.3, pedestalTop.z);
    mist.volume.occludeWith(slab.body, SLAB.W / 2, SLAB.H / 2, slab.group);
    mist.grow.value = 0.3;
    mist.thick.value = 9;
    tl.to(mist.amp, { value: 0.9, duration: 0.25, ease: 'power1.out' }, 0.02);
    tl.to(mist.grow, { value: 1, duration: 0.38, ease: 'power2.out' }, 0.02);
    tl.to(mist.obj.scale, { x: 1.55, z: 1.55, y: 0.75, duration: 0.4, ease: 'power2.out' }, T_EMERGE);
    tl.to(mist.thin, { value: 1.2, duration: 0.42, ease: 'power1.in' }, T_EMERGE);
    tl.to(mist.amp, { value: 0, duration: 0.2, ease: 'power1.in' }, T_EMERGE + 0.3);
    tl.call(() => fx.remove(mist.obj), [], T_EMERGE + 0.52);
  }

  // every mesh and material is built here, so all shaders compile on the first frame
  const pool = inkPool(ctx, pal);
  const ink = tendrils(ctx, pal, voidPos, throatY);
  const sun = eclipse(ctx, pal, voidPos, cam);
  const eyes = voidEyes(ctx, pal, eyesAt, cam);
  const rim = rimZip(ctx, pal);
  const veil = inkVeil(ctx, pal, rim.prog);
  const peels = [darkGhost(ctx, pal, 0), darkGhost(ctx, pal, 9)];

  // ── 0.00 gathering: the room sinks, ink creeps in ──
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_shadow', { volume: 1 });
    fx.ambience(0.2, 0.3);
    fx.key({ color: mixHex(pal.deep, '#FFE9CF', 0.35), intensity: 0.42, angle: 0.13, duration: 0.3 });
    fx.post('vignette', 1.12, 0.35);
    fx.post('saturation', 0.9, 0.35);
    fx.pedestalGlow(pal.deep, 0.9, 0.3);
    fx.haze(pal.ink, 0.6, 1.0);
    // smoke dragged across the table toward the pedestal
    fx.stream({
      rate: 110,
      duration: 0.3,
      count: 0,
      at: [pedestalTop.x, 0.2, pedestalTop.z],
      ring: { radius: [1.5, 2.5], axis: 'y' },
      velocity: { radial: [-3.2, -2.2], swirl: [1.2, 2.0] },
      life: [0.4, 0.6],
      size: [0.22, 0.4],
      endScale: 0.5,
      color: [pal.smoke, pal.smoke2],
      drag: 1.4,
      gravity: -0.6,
      shape: 'smoke',
      spin: [-2, 2],
      blend: 'alpha',
      intensity: [0.45, 0.7],
    });
  }, [], 0);

  // smoke puffs + leading embers riding the tendril heads, emitted on the timeline as each head
  // arrives (a skip stops them with everything else)
  const buckets = new Map<number, THREE.Vector3[]>();
  for (const sm of ink.samples) {
    const key = Math.round(sm.t / 0.025);
    const list = buckets.get(key);
    if (list) list.push(sm.p);
    else buckets.set(key, [sm.p]);
  }
  for (const [key, pts] of buckets) {
    tl.call(() => {
      for (const p of pts) {
        fx.burst({
          count: 1,
          at: p,
          spread: 0.06,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.35] },
          life: [0.35, 0.55],
          size: [0.2, 0.34],
          endScale: 1.4,
          color: [pal.smoke, pal.smoke2],
          drag: 1,
          gravity: -0.4,
          shape: 'smoke',
          spin: [-2, 2],
          blend: 'alpha',
          intensity: [0.35, 0.55],
        });
        fx.burst({
          count: 1,
          at: p,
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.4] },
          life: [0.16, 0.26],
          size: [0.03, 0.05],
          color: pal.rim,
          shape: 'ember',
          intensity: 2.2,
        });
      }
    }, [], key * 0.025);
  }
  tl.to(pool.spread, { value: 1.05, duration: 0.42, ease: 'power2.out' }, 0.04);
  tl.fromTo(ink.hi, { value: HI0 }, { value: 1.18, duration: GATHER_D, ease: 'power1.in', immediateRender: false }, 0);
  tl.to(ink.lo, { value: 0.42, duration: 0.34, ease: 'power1.in' }, 0.12);

  // ── 0.18 the vortex starts feeding something above it ──
  tl.call(() => {
    // wisps of ink drawn up out of the throat
    fx.stream({
      rate: 70,
      duration: 0.2,
      count: 0,
      at: throat,
      ring: { radius: [0.04, 0.14], axis: 'y' },
      velocity: { dir: [0, 1, 0], cone: 0.18, speed: [2.0, 2.8], swirl: [1.5, 3] },
      life: [0.13, 0.19],
      size: [0.07, 0.12],
      endScale: 0.35,
      color: [pal.ink, pal.smoke],
      drag: 0.4,
      gravity: -1,
      shape: 'smoke',
      spin: [-3, 3],
      blend: 'alpha',
      intensity: [0.6, 0.85],
    });
    // light motes sucked in from all around (they vanish into the black)
    fx.stream({
      rate: 80,
      duration: 0.22,
      count: 0,
      at: voidPos,
      ring: { radius: [1.0, 1.8], axis: 'z' },
      velocity: { radial: [-5.0, -3.6], swirl: [0.6, 1.4] },
      life: [0.24, 0.34],
      size: [0.018, 0.032],
      color: [pal.rim, pal.rimCore],
      shape: 'spark',
      stretch: 0.04,
      intensity: 1.8,
    });
  }, [], T_VOID - 0.04);

  // ── 0.22 the void opens: a black sun ──
  tl.set(sun.amp, { value: 1 }, T_VOID);
  tl.fromTo(sun.radius, { value: 0.02 }, { value: VOID_R, duration: 0.1, ease: 'expo.out', immediateRender: false }, T_VOID);
  tl.call(() => {
    fx.light(throat, { color: pal.deep, intensity: 4, duration: 0.45, attack: 0.08, distance: 4 });
    fx.burst({
      count: 24,
      at: voidPos,
      ring: { radius: [0.75, 1.0], axis: 'z' },
      velocity: { radial: [-2.8, -2.0] },
      life: [0.2, 0.3],
      size: [0.02, 0.035],
      color: [pal.rim, pal.rimCore],
      shape: 'spark',
      stretch: 0.04,
      intensity: 2.2,
    });
  }, [], T_VOID);
  // the void throbs once, in time with the squint
  tl.to(sun.radius, { value: VOID_R * 1.1, duration: 0.045, ease: 'sine.inOut', yoyo: true, repeat: 1 }, T_SQUINT);

  // ── 0.25 ...something looks back ──
  tl.to(eyes.scale, { y: 1, duration: 0.045, ease: 'power2.out' }, T_EYES);
  tl.to(eyes.scale, { y: 0.42, x: 1.06, duration: 0.05, ease: 'power2.inOut' }, T_SQUINT);
  tl.to(eyes.scale, { y: 0.001, x: 1.2, duration: 0.03, ease: 'power2.in' }, T_EYES_OFF);
  // ...and the void plunges into the vortex, collapsing to a pin-point
  tl.to(sun.radius, { value: 0.0, duration: 0.05, ease: 'power2.in' }, T_PLUNGE);
  tl.to(sun.mesh.position, { y: throatY, duration: 0.05, ease: 'power2.in' }, T_PLUNGE);
  tl.to(sun.amp, { value: 0, duration: 0.015 }, T_PLUNGE + 0.045);
  tl.call(() => {
    fx.burst({
      count: 16,
      at: voidPos,
      spread: 0.05,
      velocity: { dir: [0, -1, 0], cone: 0.3, speed: [2.5, 4.5] },
      life: [0.18, 0.3],
      size: [0.02, 0.035],
      color: [pal.rim, pal.rimCore],
      drag: 3,
      shape: 'spark',
      stretch: 0.05,
      intensity: 2,
    });
  }, [], T_PLUNGE);

  // ── 0.42 the slab is pulled out of the ink, a black silhouette ──
  tl.set(slab.dim, { value: 1 }, T_RISE);
  tl.set(veil.amt, { value: 0.92 }, T_RISE);
  reveal(ctx, tl, T_RISE);
  enterFrom(ctx, tl, T_RISE, { offset: [0, RISE_FROM_Y, 0], rot: RISE_ROT, scale: 0.94, duration: RISE_D, ease: 'power3.out' });
  tl.call(() => {
    fx.sfx('card_whoosh', { volume: 0.4, rate: 0.72 });
    fx.key({ intensity: 0.26, duration: 0.15 });
    // the pool heaves as the slab breaks the surface
    fx.burst({
      count: 22,
      at: disc,
      ring: { radius: [0.15, 0.5], axis: 'y' },
      velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.2, 2.6], radial: [0.4, 1.2] },
      life: [0.3, 0.5],
      size: [0.14, 0.26],
      endScale: 1.3,
      color: [pal.ink, pal.smoke],
      gravity: 2.5,
      drag: 2,
      shape: 'smoke',
      blend: 'alpha',
      intensity: [0.6, 0.85],
    });
  }, [], T_RISE);

  // ink clings to the slab as it breaks the surface: splashes up its faces, drips off its edge
  for (const [t, bottom] of [
    [T_RISE + 0.03, false],
    [T_RISE + 0.07, false],
    [T_RISE + 0.11, false],
    [T_RISE + 0.16, true],
    [T_RISE + 0.21, true],
  ] as const) {
    tl.call(() => {
      const at = bottom ? slabPoint(ctx, 0, -0.78, 0, new THREE.Vector3()) : disc.clone().setY(disc.y + 0.03);
      fx.burst({
        count: bottom ? 7 : 10,
        at,
        spread: bottom ? [0.42, 0.02, 0.05] : [0.46, 0.01, 0.1],
        velocity: bottom ? { dir: [0, -1, 0], cone: 0.25, speed: [0.2, 0.8] } : { dir: [0, 1, 0], cone: 0.35, speed: [1.4, 3.0] },
        life: [0.28, 0.42],
        size: [0.035, 0.075],
        endScale: 0.6,
        color: [pal.ink, pal.smoke],
        gravity: 9,
        drag: 0.6,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.95,
      });
    }, [], t);
  }

  // ── 0.62 emergence: a rim of light, lights on, the shadow self is torn off ──
  const back = new THREE.Vector3();
  tl.call(() => {
    fx.hitStop(0.05, 0.12);
    fx.fov(-1.4);
    fx.light(slabPoint(ctx, 0, 0.9, 1.6, new THREE.Vector3()), { color: pal.rim, intensity: 4, duration: 0.35, distance: 5 });
    // the shadow self: thrown up and out to both sides, solid black for a beat, then eroding
    slab.group.updateWorldMatrix(true, false);
    peels.forEach((g, i) => {
      const side = i === 0 ? -1 : 1;
      const big = i === 0;
      const delay = big ? 0 : 0.03;
      const dur = big ? 0.4 : 0.34;
      const mesh = g.mesh;
      slab.group.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
      back.set(0, 0, -1).applyQuaternion(mesh.quaternion);
      mesh.position.addScaledVector(back, 0.09);
      const p = mesh.position;
      fx.tween(p, {
        x: p.x + side * (big ? 0.36 : 0.27),
        y: p.y + (big ? 0.32 : 0.22),
        z: p.z - (big ? 0.22 : 0.15),
        duration: dur,
        delay,
        ease: 'power3.out',
      });
      fx.tween(mesh.rotation, { z: mesh.rotation.z + side * 0.14, y: mesh.rotation.y - side * 0.24, duration: dur, delay, ease: 'power2.out' });
      fx.tween(mesh.scale, { x: big ? 1.34 : 1.24, y: big ? 1.26 : 1.18, duration: dur, delay, ease: 'power2.out' });
      const gt = fx.timeline({ delay });
      gt.set(g.opacity, { value: big ? 0.96 : 0.88 }, 0);
      gt.to(g.erode, { value: 1, duration: dur - 0.06, ease: 'power1.in' }, 0.07);
      gt.to(g.opacity, { value: 0, duration: dur - 0.08, ease: 'power1.in' }, 0.09);
      gt.call(() => fx.remove(mesh), [], dur + 0.01);
    });
    fx.ambience(1, 0.3);
    fx.key({ color: warmKey, intensity: 1.1, angle: 0.3, duration: 0.2 });
    fx.post('vignette', 0.82, 0.35);
    fx.post('saturation', 1.04, 0.35);
    fx.pedestalGlow(pal.rim, 1.2, 0.3);
    slab.pulse(2.6, 0.6);
    // dark smoke rolls off the disc, outward
    fx.burst({
      count: 34,
      at: disc,
      ring: { radius: [0.5, 0.85], axis: 'y' },
      velocity: { radial: [1.6, 3.0], swirl: [0.6, 1.2], dir: [0, 1, 0], speed: [0.2, 0.6] },
      life: [0.45, 0.75],
      size: [0.24, 0.42],
      endScale: 1.7,
      color: [pal.smoke, pal.smoke2, pal.ink],
      drag: 2.6,
      gravity: -0.5,
      shape: 'smoke',
      spin: [-1.5, 1.5],
      blend: 'alpha',
      intensity: [0.45, 0.7],
    });
    fx.burst({
      count: 30,
      at: disc,
      ring: { radius: [0.6, 0.9], axis: 'y' },
      velocity: { radial: [2.5, 4.5], dir: [0, 1, 0], speed: [0.3, 1.0] },
      life: [0.25, 0.45],
      size: [0.02, 0.035],
      color: [pal.rim, pal.rimCore],
      drag: 2.5,
      shape: 'spark',
      stretch: 0.05,
      intensity: 2.4,
    });
  }, [], T_EMERGE);
  // the rim runs bottom → top with a white-hot head; the ink veil is wiped right behind it
  tl.to(rim.amp, { value: 1, duration: 0.02 }, T_EMERGE);
  tl.set(rim.heat, { value: 4.6 }, T_EMERGE);
  tl.to(rim.heat, { value: 2.6, duration: 0.1, ease: 'power1.out' }, T_EMERGE + 0.05);
  tl.to(rim.prog, { value: 1, duration: ZIP_D, ease: 'power1.inOut' }, T_EMERGE);
  tl.to(rim.grow, { value: 0.07, duration: 0.3, ease: 'power2.out' }, T_EMERGE + ZIP_D - 0.02);
  tl.to(rim.amp, { value: 0, duration: 0.24, ease: 'power2.out' }, T_EMERGE + ZIP_D);
  tl.to(slab.dim, { value: 0, duration: 0.06, ease: 'power1.out' }, T_EMERGE + 0.02);
  // the last wedge at the top fades as the rim reaches it
  tl.to(veil.amt, { value: 0, duration: 0.05 }, T_EMERGE + ZIP_D - 0.04);
  // released by the shadows: a tiny shiver
  rattle(ctx, tl, T_EMERGE + 0.03, 0.012, 0.14, 5);
  // shadows recoil outward and evaporate (they flinch a beat before the light hits)
  tl.to(ink.hi, { value: -0.05, duration: 0.34, ease: 'power2.out' }, T_EMERGE - 0.045);
  tl.to(ink.lo, { value: -0.3, duration: 0.32, ease: 'power2.out' }, T_EMERGE - 0.03);
  tl.to(ink.dissolve, { value: 1, duration: 0.36, ease: 'power1.in' }, T_EMERGE - 0.02);
  tl.to(ink.mesh.scale, { x: 1.25, z: 1.25, duration: 0.36, ease: 'power2.out' }, T_EMERGE - 0.045);
  tl.to(pool.hole, { value: 1.2, duration: 0.36, ease: 'power2.out' }, T_EMERGE);
  tl.to(pool.amp, { value: 0, duration: 0.2, ease: 'power1.in' }, T_EMERGE + 0.22);

  // tidy up as soon as each layer has played out (the scope would do it later anyway)
  tl.call(() => fx.remove(eyes), [], T_EYES_OFF + 0.05);
  tl.call(() => fx.remove(sun.mesh), [], T_PLUNGE + 0.07);
  tl.call(() => fx.remove(veil.mesh), [], T_EMERGE + ZIP_D + 0.05);
  tl.call(() => fx.remove(ink.mesh), [], T_EMERGE + 0.37);
  tl.call(() => fx.remove(rim.mesh), [], T_EMERGE + 0.42);
  tl.call(() => fx.remove(pool.mesh), [], T_EMERGE + 0.44);

  // ── 0.68 two glints ──
  tl.call(() => {
    fx.burst({ count: 1, at: slabPoint(ctx, -0.47, 0.77, 0.09, new THREE.Vector3()), life: 0.4, size: 0.34, endScale: 0.2, color: pal.rimCore, shape: 'star', intensity: 4.2, spin: 2 });
    slab.sweep(0.38, 1.25);
    fx.sfx('mythic_glass', { volume: 0.16, rate: 1.7 });
  }, [], T_GLINT);
  tl.call(() => {
    fx.burst({ count: 1, at: slabPoint(ctx, 0.47, -0.77, 0.09, new THREE.Vector3()), life: 0.34, size: 0.26, endScale: 0.2, color: pal.rimCore, shape: 'star', intensity: 3.8, spin: -2 });
  }, [], T_GLINT + 0.06);

  // never leave the slab dimmed (skip at any time)
  let dimRestored = false;
  tl.call(() => {
    dimRestored = true;
  }, [], T_EMERGE + 0.1);
  fx.onDispose(() => {
    if (!dimRestored) slab.dim.value = 0;
  });

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.63);
  settle(ctx, tl, T_SETTLE, SETTLE_D);
  tl.to({}, { duration: Math.max(0.01, T_END - T_SETTLE - SETTLE_D) }, '>');
};

export default shadow;
