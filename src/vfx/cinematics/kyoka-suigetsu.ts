import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  color,
  uniform,
  attribute,
  texture,
  step,
  smoothstep,
  length,
  abs,
  max,
  mix,
  dot,
  select,
  frontFacing,
  normalView,
  positionViewDirection,
  normalize,
  mx_noise_float,
  uv,
  sin,
  atan,
  clamp,
  time,
  positionLocal,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import { reveal, settle } from '../choreo';

/**
 * SPECCHIO E LUNA NELL'ACQUA — Sōsuke Aizen (Bleach). Kyōka Suigetsu, perfect hypnosis.
 * ~2.45 s (+0.45 s director prelude).
 *
 * 0.00  The lie. A slab glides down OFF-CENTRE, to the left of the pedestal: it looks exactly
 *       like the real one (it is a perfect replica) wrapped in a faint lavender sheen. The
 *       motorised key light swings over to it, the camera drifts to frame it — even the
 *       spotlight and the camera are hypnotised. It lands with an ordinary "thunk"; a slow
 *       lavender ripple (the moon in the water) spreads beneath it. Calm.
 * 0.62  Rewatch detail: for a heartbeat an ivory outline glints in the EMPTY centre — and a faint
 *       violet bead throbs once where a chest would be: the Hōgyoku, already there.
 * 0.80  "Tink." A hairline star crack blooms on the decoy's glass.
 * 0.92  The scene itself cracks like glass: a spider-web of fractures races across a pane
 *       that stands between us and the vault, centred on the decoy. Colour drains, the image
 *       inverts for a blink, a hit-stop holds the broken frame while a reflection slides over
 *       the cracked glass.
 * 1.05  Shatter (mythic_glass): the decoy bursts into mirror shards (portrait fragments in
 *       front, silvered backs, ivory edges) that fall and spin in slow motion, while the pane
 *       drops away in big glittering pieces. The camera whips to the centre and the light
 *       follows — the REAL slab has been hovering on the pedestal all along, perfectly still.
 * 1.17  Truth, calmly: ivory key light, a violet rim halo, an ivory ripple on the disc, glass
 *       motes drifting down. Behind the slab, ghostly butterfly wings unfurl (his last evolution,
 *       mythic_wings) — only their margins peek out past the frame, so the portrait stays clear.
 * 1.20  The Hōgyoku materialises in front of the glass at chest height and beats twice
 *       (lub 1.34 · dub 1.48: deep thumps, violet rings, a gem glint), a cold glint crosses the glass.
 * 1.70  It sinks into the slab (the kintsugi answers with a pulse); the wings beat once and
 *       crumble into lavender dust. Slow push-in; from ~2.08 only the slab itself. Settle at rest.
 */

type FU = THREE.UniformNode<'float', number>;
type P2 = [number, number];
type R2 = readonly [number, number];

const VIOLET = '#5E2B97';
const VIOLET_HOT = '#8C57DA';
const LAVENDER = '#B9A8E6';
const IVORY = '#F4F1EA';
const SILVER = '#D8D5E2';
/** Calm white with a breath of violet for the truth. */
const TRUTH_WHITE = '#ECE6F4';

const T_HAIRLINE = 0.8;
const T_CRACK = 0.92;
const T_SHATTER = 1.05;
/** Hōgyoku heartbeat (lub · dub) and the moment it sinks into the glass. */
const T_LUB = 1.34;
const T_DUB = 1.48;
const T_ABSORB = 1.7;

/** Hōgyoku: slab-local chest point in front of the glass, and its radius. */
const HOG_Y = -0.2;
const HOG_Z = SLAB.D / 2 + 0.07;
const HOG_R = 0.058;

/** Butterfly wings (slab-local, behind the slab): tip direction in the unit quadrant, fold/open angles. */
const WING_A = 0.7;
const WING_FOLD = 1.5;
const WING_OPEN = 0.32;

/** Decoy pose relative to the rest pose (left of the pedestal, turned slightly to the camera). */
const DECOY_DX = -1.36;
const DECOY_RY = 0.13;
/** Crack origin on the decoy face (slab-local units). */
const CRACK_O: P2 = [0.07, 0.17];
/** Distance of the illusion pane in front of the camera. */
const PANE_D = 1.6;

/** The camera, hypnotised, drifts to frame the decoy. */
const FOOLED: CameraPose = { position: [-0.74, 2.15, 3.95], target: [-0.98, 1.45, -0.55], fov: 39 };
/** The truth: centred on the pedestal. */
const TRUTH: CameraPose = { position: [0, 2.15, 4.15], target: [0, 1.45, -0.55], fov: 40 };
/** Slow final push-in. */
const DRIFT: CameraPose = { position: [0, 2.45, 3.88], target: [0, 1.42, -0.55], fov: 38 };

const rr = (r: R2): number => r[0] + Math.random() * (r[1] - r[0]);

/* ── glass fracture layout: radial cracks + jittered concentric rings, clipped to a rect ── */

function clipRect(poly: P2[], hw: number, hh: number): P2[] {
  let out = poly;
  const planes: readonly (readonly [number, number, number])[] = [
    [1, 0, hw],
    [-1, 0, hw],
    [0, 1, hh],
    [0, -1, hh],
  ];
  for (const [nx, ny, c] of planes) {
    const inp = out;
    out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i]!;
      const b = inp[(i + 1) % inp.length]!;
      const da = nx * a[0] + ny * a[1] - c;
      const db = nx * b[0] + ny * b[1] - c;
      if (da <= 0) out.push(a);
      if (da <= 0 !== db <= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (out.length < 3) return [];
  }
  return out;
}

function polyArea(p: P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

interface Layout {
  polys: { pts: P2[]; seed: number }[];
  ox: number;
  oy: number;
  /** Farthest rect corner from the origin. */
  maxR: number;
}

function crackLayout(w: number, h: number, ox: number, oy: number, rays: number, rings: readonly number[]): Layout {
  const hw = w / 2;
  const hh = h / 2;
  const base = Math.random() * Math.PI * 2;
  const angles: number[] = [];
  for (let i = 0; i < rays; i++) angles.push(base + ((i + (Math.random() - 0.5) * 0.55) * Math.PI * 2) / rays);
  const far = Math.hypot(w, h) * 2;
  const ringPts: P2[][] = rings.map((r) =>
    angles.map((a): P2 => {
      const rad = r * (0.8 + Math.random() * 0.4);
      return [ox + Math.cos(a) * rad, oy + Math.sin(a) * rad];
    }),
  );
  const farPts = angles.map((a): P2 => [ox + Math.cos(a) * far, oy + Math.sin(a) * far]);
  const last = rings.length - 1;
  const polys: Layout['polys'] = [];
  const minArea = w * h * 0.00015;
  for (let i = 0; i < rays; i++) {
    const j = (i + 1) % rays;
    const cells: P2[][] = [[[ox, oy], ringPts[0]![i]!, ringPts[0]![j]!]];
    for (let k = 0; k < last; k++) cells.push([ringPts[k]![i]!, ringPts[k + 1]![i]!, ringPts[k + 1]![j]!, ringPts[k]![j]!]);
    cells.push([ringPts[last]![i]!, farPts[i]!, farPts[j]!, ringPts[last]![j]!]);
    for (const c of cells) {
      const pts = clipRect(c, hw, hh);
      if (pts.length >= 3 && polyArea(pts) > minArea) polys.push({ pts, seed: Math.random() });
    }
  }
  const maxR = Math.max(Math.hypot(hw - ox, hh - oy), Math.hypot(hw + ox, hh - oy), Math.hypot(hw - ox, hh + oy), Math.hypot(hw + ox, hh + oy));
  return { polys, ox, oy, maxR };
}

/**
 * One shard = a fan of triangles around its centroid. Attributes:
 *  lp   rect-space position (constant under motion: drives texture lookup + crack front)
 *  edge 0 at the centroid, 1 on the outline;  eh  centroid→edge height of that triangle,
 *  so (1 - edge) * eh is the world distance to the shard outline (uniform-width crack lines).
 */
function shardGeometry(pts: P2[], seed: number): { geo: THREE.BufferGeometry; cx: number; cy: number } {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p[0];
    cy += p[1];
  }
  cx /= pts.length;
  cy /= pts.length;
  const n = pts.length;
  const pos = new Float32Array(n * 9);
  const nrm = new Float32Array(n * 9);
  const lp = new Float32Array(n * 6);
  const edge = new Float32Array(n * 3);
  const eh = new Float32Array(n * 3);
  const sd = new Float32Array(n * 3).fill(seed);
  for (let k = 0; k < n; k++) {
    const a = pts[k]!;
    const b = pts[(k + 1) % n]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const el = Math.hypot(ex, ey) || 1e-6;
    const hgt = Math.max(1e-4, Math.abs(ex * (cy - a[1]) - ey * (cx - a[0])) / el);
    const verts: readonly (readonly [number, number, number])[] = [
      [cx, cy, 0],
      [a[0], a[1], 1],
      [b[0], b[1], 1],
    ];
    for (let m = 0; m < 3; m++) {
      const v = k * 3 + m;
      const [x, y, e] = verts[m]!;
      pos[v * 3] = x - cx;
      pos[v * 3 + 1] = y - cy;
      nrm[v * 3 + 2] = 1;
      lp[v * 2] = x;
      lp[v * 2 + 1] = y;
      edge[v] = e;
      eh[v] = hgt;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('lp', new THREE.BufferAttribute(lp, 2));
  geo.setAttribute('edge', new THREE.BufferAttribute(edge, 1));
  geo.setAttribute('eh', new THREE.BufferAttribute(eh, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
  return { geo, cx, cy };
}

interface LaunchOptions {
  /** In-plane speed away from the crack origin. */
  out: R2;
  /** Speed along the local +Z (towards the viewer). */
  toward: R2;
  /** Extra local +Y speed. */
  lift: R2;
  /** Radians per second. */
  spin: R2;
  /** World-down acceleration. */
  gravity: number;
  drag: number;
  /** Seconds of delay at the far edge (shards near the impact leave first). */
  stagger: number;
}

/** A set of glass shards that sit assembled until launched, then fall and tumble (allocation-free update). */
class ShardSet {
  readonly group = new THREE.Group();
  readonly meshes: THREE.Mesh[] = [];
  private readonly cx: number[] = [];
  private readonly cy: number[] = [];
  private readonly layout: Layout;
  private vel = new Float32Array(0);
  private spin = new Float32Array(0);
  private delay = new Float32Array(0);
  private axes: THREE.Vector3[] = [];
  private readonly g = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private drag = 0;
  private clock = 0;
  private active = false;

  constructor(layout: Layout, material: THREE.Material, renderOrder: number) {
    this.layout = layout;
    for (const p of layout.polys) {
      const { geo, cx, cy } = shardGeometry(p.pts, p.seed);
      const m = new THREE.Mesh(geo, material);
      m.position.set(cx, cy, 0);
      m.frustumCulled = false;
      m.renderOrder = renderOrder;
      this.group.add(m);
      this.meshes.push(m);
      this.cx.push(cx);
      this.cy.push(cy);
    }
  }

  launch(o: LaunchOptions): void {
    const n = this.meshes.length;
    this.vel = new Float32Array(n * 3);
    this.spin = new Float32Array(n);
    this.delay = new Float32Array(n);
    this.axes = [];
    const qi = new THREE.Quaternion();
    this.group.updateWorldMatrix(true, false);
    this.group.getWorldQuaternion(qi).invert();
    this.g.set(0, -o.gravity, 0).applyQuaternion(qi);
    this.drag = o.drag;
    const { ox, oy, maxR } = this.layout;
    for (let i = 0; i < n; i++) {
      const dx = this.cx[i]! - ox;
      const dy = this.cy[i]! - oy;
      const d = Math.hypot(dx, dy) || 1e-4;
      const s = rr(o.out);
      this.vel[i * 3] = (dx / d) * s;
      this.vel[i * 3 + 1] = (dy / d) * s + rr(o.lift);
      this.vel[i * 3 + 2] = rr(o.toward);
      this.spin[i] = rr(o.spin) * (Math.random() < 0.5 ? -1 : 1);
      this.delay[i] = (d / maxR) * o.stagger;
      this.axes.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.6).normalize());
    }
    this.clock = 0;
    this.active = true;
  }

  update(dt: number): void {
    if (!this.active || dt <= 0) return;
    this.clock += dt;
    const k = Math.max(0, 1 - this.drag * dt);
    const v = this.vel;
    for (let i = 0; i < this.meshes.length; i++) {
      if (this.clock < this.delay[i]!) continue;
      const m = this.meshes[i]!;
      const j = i * 3;
      v[j] = (v[j]! + this.g.x * dt) * k;
      v[j + 1] = (v[j + 1]! + this.g.y * dt) * k;
      v[j + 2] = (v[j + 2]! + this.g.z * dt) * k;
      m.position.x += v[j]! * dt;
      m.position.y += v[j + 1]! * dt;
      m.position.z += v[j + 2]! * dt;
      this.q.setFromAxisAngle(this.axes[i]!, this.spin[i]! * dt);
      m.quaternion.multiply(this.q);
    }
  }
}

/* ── materials ──────────────────────────────────────────────────────────── */

interface ShardUniforms {
  /** Crack front (fraction of maxR). */
  grow: FU;
  fade: FU;
}

function shardAttrs() {
  const lp = attribute<'vec2'>('lp', 'vec2');
  const e = attribute<'float'>('edge', 'float');
  const eh = attribute<'float'>('eh', 'float');
  const seed = attribute<'float'>('seed', 'float');
  return { lp, dEdge: float(1).sub(e).mul(eh), seed };
}

/**
 * Mirror shards of the decoy: portrait fragment + obsidian/kintsugi frame on the front, silvered
 * back, ivory fracture lines. With face = 0 only the cracks draw (overlay on the intact decoy).
 */
function decoyMaterial(fx: FxScope, slab: Slab, L: Layout, u: ShardUniforms & { face: FU; glint: FU }): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const { lp, dEdge, seed } = shardAttrs();
  const line = smoothstep(0.01, 0.0, dEdge);
  const halo = smoothstep(0.035, 0.0, dEdge).mul(0.2);
  const front = smoothstep(u.grow, u.grow.sub(0.05), length(lp.sub(vec2(L.ox, L.oy))).div(L.maxR));
  const suv = lp.add(vec2(SLAB.W / 2, SLAB.H / 2)).div(vec2(SLAB.W, SLAB.H));
  const win = suv.sub(vec2(0.06, 0.12)).div(vec2(0.88, 0.64));
  const inWin = step(0.0, win.x).mul(step(win.x, 1.0)).mul(step(0.0, win.y)).mul(step(win.y, 1.0));
  const pTex = slab.portraitNode.value as THREE.Texture;
  const pix = texture(pTex, win.mul(slab.portraitRepeat).add(slab.portraitOffset));
  const vein = smoothstep(0.035, 0.0, abs(mx_noise_float(vec3(suv.x.mul(4.0), suv.y.mul(6.5), 1.7)))).mul(float(1).sub(inWin));
  const frameCol = mix(color('#0F0D14'), color('#2B2538'), suv.y).add(color('#E6B84C').mul(vein).mul(1.3));
  const faceCol = mix(frameCol, pix.rgb.mul(0.72), inWin.mul(pix.a)).mul(color('#D9D2EA'));
  const facing = abs(dot(normalView, positionViewDirection));
  const backCol = mix(color('#6A6680'), color(SILVER), facing.pow(2.0)).mul(seed.mul(0.35).add(0.75));
  const base = select(frontFacing, faceCol, backCol);
  // mirror glint: Blinn half-vector towards a virtual light above-right of the camera
  const half = normalize(vec3(0.35, 0.8, 0.45).add(positionViewDirection));
  const glint = abs(dot(normalView, half)).pow(60.0).mul(u.glint).mul(seed.mul(0.8).add(0.5));
  const cracks = line.mul(1.5).add(halo.mul(0.6)).mul(front);
  mat.colorNode = base.mul(u.face).add(color(IVORY).mul(cracks)).add(color(IVORY).mul(glint.mul(1.8)));
  mat.opacityNode = max(u.face, line.add(halo).mul(front)).mul(u.fade).min(1.0);
  return mat;
}

/** The illusion pane in front of the camera: additive ivory fractures + faint faceted glass. */
function paneMaterial(fx: FxScope, L: Layout, u: ShardUniforms & { fill: FU; sheen: FU }): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const { lp, dEdge, seed } = shardAttrs();
  const line = smoothstep(0.0027, 0.0, dEdge);
  const halo = smoothstep(0.015, 0.0, dEdge).mul(0.18);
  const dist = length(lp.sub(vec2(L.ox, L.oy))).div(L.maxR);
  const front = smoothstep(u.grow, u.grow.sub(0.04), dist);
  // bright near the impact, delicate towards the frame edges; each shard edge catches light differently
  const falloff = float(1).sub(dist.mul(0.6)).mul(seed.mul(0.5).add(0.6));
  const facet = u.fill.mul(seed.mul(0.75).add(0.25)).mul(0.036);
  const band = smoothstep(0.1, 0.0, abs(lp.x.mul(0.55).add(lp.y).sub(u.sheen))).mul(u.fill).mul(0.16);
  mat.colorNode = color(IVORY)
    .mul(line.mul(2.4).add(halo).mul(front).mul(falloff))
    .add(color(LAVENDER).mul(facet))
    .add(color(IVORY).mul(band));
  mat.opacityNode = u.fade;
  return mat;
}

/** The Hōgyoku: a near-black violet orb with a slow swirl inside, a hot violet rim and a lavender heart. */
function hogyokuMaterial(fx: FxScope) {
  const u = {
    op: uniform(0) as FU,
    heart: uniform(0.4) as FU,
    deep: uniform(new THREE.Color('#12081F')),
    rim: uniform(new THREE.Color(VIOLET_HOT)),
    core: uniform(new THREE.Color(LAVENDER)),
  };
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const face = abs(dot(normalView, positionViewDirection));
  const swirl = mx_noise_float(positionLocal.mul(30.0).add(vec3(0.0, time.mul(1.4), time.mul(0.6)))).mul(0.5).add(0.5);
  const glow = u.rim.mul(swirl.mul(0.35).add(float(1).sub(face).pow(2.0).mul(1.8)));
  mat.colorNode = glow.add(u.core.mul(face.pow(8.0).mul(u.heart).mul(2.6))).add(u.deep.mul(1.0));
  mat.opacityNode = u.op;
  return { mat, u };
}

/**
 * One butterfly wing, drawn in the unit quadrant with the hinge at the origin (uv == local xy): an egg-shaped
 * lobe pointing up-out, ivory veins radiating from the hinge, a glowing margin with eye spots between the
 * veins. `grow` unfurls it from the hinge, `dis` crumbles it into noise. One graph shared by all four wings.
 */
function wingMaterial(fx: FxScope) {
  const u = {
    op: uniform(0) as FU,
    grow: uniform(0) as FU,
    dis: uniform(0) as FU,
    fill: uniform(new THREE.Color(VIOLET)),
    edge: uniform(new THREE.Color(LAVENDER)),
    vein: uniform(new THREE.Color(IVORY)),
  };
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const p = uv();
  const ca = Math.cos(WING_A);
  const sa = Math.sin(WING_A);
  const qx = p.x.mul(ca).add(p.y.mul(sa));
  const qy = p.y.mul(ca).sub(p.x.mul(sa));
  const ry = clamp(qx, 0.0, 1.0).mul(0.17).add(0.13);
  const d = length(vec2(qx.sub(0.5).div(0.5), qy.div(ry)));
  const r = length(p);
  const ang = atan(p.y, p.x);
  const sv = abs(sin(ang.mul(13.0)));
  const inside = smoothstep(1.0, 0.96, d);
  const margin = smoothstep(0.8, 0.97, d);
  const veins = smoothstep(0.2, 0.0, sv).mul(smoothstep(0.08, 0.3, r)).mul(float(1).sub(margin));
  const band = smoothstep(0.035, 0.0, abs(d.sub(0.64)));
  const eyes = smoothstep(0.6, 1.0, sv).mul(smoothstep(0.06, 0.0, abs(d.sub(0.86))));
  const front = smoothstep(u.grow, u.grow.sub(0.18), r);
  const crumble = smoothstep(u.dis.sub(0.12), u.dis, mx_noise_float(vec3(p.x.mul(7.0), p.y.mul(7.0), 3.1)).mul(0.5).add(0.5));
  const lines = veins.mul(0.55).add(margin.mul(0.9)).add(band.mul(0.4)).add(eyes.mul(0.9));
  mat.colorNode = mix(u.fill, u.edge, clamp(d, 0.0, 1.0)).mul(0.9).add(u.vein.mul(lines));
  mat.opacityNode = inside.mul(front).mul(crumble).mul(lines.add(0.15)).mul(u.op).min(1.0);
  return { mat, u };
}

/* ── tiny helpers ───────────────────────────────────────────────────────── */

/** Instant post-uniform pop that releases on the global clock (unaffected by hit-stop). */
function postPop(fx: FxScope, key: 'invert' | 'chroma', peak: number, hold: number, release: number, rest = 0): void {
  const u = fx.vfx.rm.post[key] as THREE.UniformNode<'float', number>;
  gsap.killTweensOf(u);
  u.value = peak;
  fx.tween(u, { value: rest, duration: release, delay: hold, ease: 'power2.out' });
}

const kyokaSuigetsu: CinematicDef = {
  id: 'kyoka-suigetsu',
  title: "SPECCHIO E LUNA NELL'ACQUA",
  subtitle: "Aizen — da quando ti sei illuso che fosse lì?",
  owner: 'sosuke-aizen',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const camera = fx.camera;

    /* ── the decoy: a perfect replica of the slab (shares geometry/materials, never disposed) ── */
    const decoy = new THREE.Group();
    decoy.name = 'kyoka-decoy';
    const replica = slab.body.clone(true);
    replica.position.set(0, 0, 0);
    replica.rotation.set(0, 0, 0);
    replica.scale.set(1, 1, 1);
    decoy.add(replica);
    const dPos = rest.position.clone().add(new THREE.Vector3(DECOY_DX, 0, 0));
    const dRot = new THREE.Euler(rest.rotation.x, rest.rotation.y + DECOY_RY, rest.rotation.z);
    decoy.position.set(dPos.x, dPos.y + 1.3, dPos.z);
    decoy.rotation.set(dRot.x + 0.22, dRot.y + 0.4, 0.06);
    decoy.scale.setScalar(0.9);
    fx.onDispose(() => decoy.removeFromParent());

    // crack origin on the decoy face, in world space (decoy final pose)
    const dQuat = new THREE.Quaternion().setFromEuler(dRot);
    const crackWorld = new THREE.Vector3(CRACK_O[0], CRACK_O[1], SLAB.D / 2 + 0.02).applyQuaternion(dQuat).add(dPos);
    const crackLamp = new THREE.Vector3(0, 0, 0.7).applyQuaternion(dQuat).add(crackWorld);

    /* ── decoy shards (assembled on the decoy face, invisible until the cracks run) ── */
    const dU = { grow: uniform(0) as FU, fade: uniform(1) as FU, face: uniform(0) as FU, glint: uniform(0) as FU };
    const dLayout = crackLayout(SLAB.W, SLAB.H, CRACK_O[0], CRACK_O[1], 9, [0.09, 0.24, 0.52]);
    const dShards = new ShardSet(dLayout, decoyMaterial(fx, slab, dLayout, dU), 22);
    dShards.group.position.set(0, 0, SLAB.D / 2 + 0.024);
    decoy.add(dShards.group);

    /* ── the illusion pane, placed for the FOOLED camera (re-aligned to the live camera at the crack) ── */
    const camPos = new THREE.Vector3(...FOOLED.position);
    const camTgt = new THREE.Vector3(...FOOLED.target);
    const camQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(camPos, camTgt, new THREE.Vector3(0, 1, 0)));
    const fwd = new THREE.Vector3().subVectors(camTgt, camPos).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
    const paneC = camPos.clone().addScaledVector(fwd, PANE_D);
    const halfH = PANE_D * Math.tan(THREE.MathUtils.degToRad(FOOLED.fov / 2)) * 1.3;
    const halfW = halfH * Math.max(1.4, camera.aspect);
    const toCrack = new THREE.Vector3().subVectors(crackWorld, camPos);
    const hit = camPos.clone().addScaledVector(toCrack, PANE_D / toCrack.dot(fwd)).sub(paneC);
    const pU = { grow: uniform(0) as FU, fade: uniform(1) as FU, fill: uniform(0) as FU, sheen: uniform(-2) as FU };
    const pLayout = crackLayout(halfW * 2, halfH * 2, hit.dot(right), hit.dot(up), 11, [0.085, 0.2, 0.42, 0.8, 1.5]);
    const pShards = new ShardSet(pLayout, paneMaterial(fx, pLayout, pU), 30);
    pShards.group.position.copy(paneC);
    pShards.group.quaternion.copy(camQ);

    const paneTimeScale = (): number => Math.max(0.05, fx.vfx.timeScale);
    let stopShards: (() => void) | null = null;
    const restAim = ctx.pedestalTop.clone();
    fx.onDispose(() => ctx.sm.key.aimAt(restAim));

    /** Slab-local point (rest pose) → world. */
    const local = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyEuler(rest.rotation).add(rest.position);

    /* ── the Hōgyoku: core orb + fresnel halo, parked at the (still empty) chest point ── */
    const hog = hogyokuMaterial(fx);
    const hogHalo = fx.glowMaterial({ color: VIOLET_HOT, intensity: 2.2, opacity: 0, fresnelPower: 2.2 });
    const slabFrame = new THREE.Group();
    slabFrame.position.copy(rest.position);
    slabFrame.rotation.copy(rest.rotation);
    const orb = new THREE.Group();
    orb.position.set(0, HOG_Y, HOG_Z);
    const orbCore = new THREE.Mesh(new THREE.SphereGeometry(HOG_R, 28, 20), hog.mat);
    const orbHalo = new THREE.Mesh(new THREE.SphereGeometry(HOG_R * 1.8, 24, 16), hogHalo.material);
    orbCore.renderOrder = 25;
    orbHalo.renderOrder = 26;
    orb.add(orbCore, orbHalo);
    orb.visible = false;
    slabFrame.add(orb);
    const orbWorld = local(0, HOG_Y, HOG_Z);
    const glassWorld = local(0, HOG_Y, SLAB.D / 2 + 0.01);

    /* ── butterfly wings behind the slab (4 meshes, one material), folded edge-on at first ── */
    const wing = wingMaterial(fx);
    const wingGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
    const wings: { m: THREE.Mesh; side: number }[] = [];
    for (const side of [1, -1]) {
      for (const lower of [false, true]) {
        const m = new THREE.Mesh(wingGeo, wing.mat);
        const s = lower ? 1.12 : 1.36;
        m.position.set(0, lower ? 0.04 : 0.12, -(SLAB.D / 2 + 0.05));
        m.scale.set(side * s, lower ? -s * 0.9 : s, 1);
        m.rotation.y = side * WING_FOLD;
        m.renderOrder = 18;
        m.frustumCulled = false;
        slabFrame.add(m);
        wings.push({ m, side });
      }
    }
    /** Tween all four wings to `angle` (mirrored per side; lower wings trail by `lag`). */
    const wingsTo = (angle: number, t: number, duration: number, ease: string, lag = 0.04): void => {
      wings.forEach(({ m, side }, i) => tl.to(m.rotation, { y: side * angle, duration, ease }, t + (i % 2) * lag));
    };

    /** One heartbeat of the Hōgyoku: scale throb, halo spike, ring, gem glint, deep thump. */
    const beat = (t: number, k: number): void => {
      tl.to(orb.scale, { x: 1 + 0.32 * k, y: 1 + 0.32 * k, z: 1 + 0.32 * k, duration: 0.05, ease: 'power2.out' }, t);
      tl.to(orb.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'sine.out' }, t + 0.05);
      tl.call(() => {
        fx.sfx('card_place', { volume: 0.34 * k, rate: 0.5 + (1 - k) * 0.12 });
        fx.fromTo(hogHalo.intensity, { value: 2.2 + 3.4 * k }, { value: 2.2, duration: 0.24, ease: 'power2.out' });
        fx.fromTo(hog.u.heart, { value: 0.4 + 0.9 * k }, { value: 0.55, duration: 0.24, ease: 'power2.out' });
        fx.shockwave(orbWorld, { color: VIOLET_HOT, radius: 0.42 * k + 0.12, duration: 0.32, thickness: 0.06, intensity: 1.6 * k, facing: 'camera' });
        fx.light(orbWorld, { color: VIOLET_HOT, intensity: 5 * k, duration: 0.28 });
        fx.burst({ count: 1, at: orbWorld, life: 0.22, size: 0.16 * k + 0.06, endScale: 0.2, color: LAVENDER, shape: 'star', spin: 1.5, intensity: 2.6 });
      }, [], t);
    };

    /* ─────────────── 0.00 — the lie arrives, off-centre ─────────────── */
    tl.call(() => {
      fx.root.add(decoy);
      fx.add(dShards.group, decoy);
      fx.add(pShards.group);
      fx.add(slabFrame);
      stopShards = fx.onUpdate((dt) => {
        dShards.update(dt);
        pShards.update(dt / paneTimeScale());
      });
      void fx.cameraTo(FOOLED, { duration: 0.95, ease: 'power2.inOut' });
      fx.key({ color: LAVENDER, intensity: 0.45, angle: 0.17, duration: 0.5, aim: [dPos.x, ctx.pedestalTop.y, dPos.z] });
      fx.pedestalGlow(LAVENDER, 1.3, 0.5);
      fx.post('saturation', 0.78, 0.5);
      fx.post('exposure', 0.9, 0.5);
      // the replica fades in through a lavender sheen (the only tell: it glows a little)
      const sheen = fx.ghost(slab, { color: LAVENDER, opacity: 0.95, intensity: 1.8, portrait: 0.55 });
      decoy.add(sheen.object);
      sheen.object.position.set(0, 0, SLAB.D / 2 + 0.012);
      sheen.object.quaternion.identity();
      sheen.object.scale.setScalar(1);
      fx.tween(sheen.opacity, { value: 0.14, duration: 0.55, ease: 'power2.out' });
    }, [], 0);

    tl.fromTo(decoy.position, { y: dPos.y + 1.3 }, { y: dPos.y, duration: 0.48, ease: 'power3.out', immediateRender: false }, 0);
    tl.fromTo(
      decoy.rotation,
      { x: dRot.x + 0.22, y: dRot.y + 0.4, z: 0.06 },
      { x: dRot.x, y: dRot.y, z: 0, duration: 0.52, ease: 'power3.out', immediateRender: false },
      0,
    );
    tl.fromTo(decoy.scale, { x: 0.9, y: 0.9, z: 0.9 }, { x: 1, y: 1, z: 1, duration: 0.48, ease: 'power2.out', immediateRender: false }, 0);
    // ordinary landing (fooling the ear too)
    tl.to(replica.scale, { x: 1.04, y: 0.95, duration: 0.06, ease: 'power2.out' }, 0.46);
    tl.to(replica.scale, { x: 1, y: 1, duration: 0.3, ease: 'elastic.out(1.1, 0.45)' }, '>');
    tl.to(decoy.position, { y: dPos.y + 0.028, duration: 0.24, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 0.56);

    tl.call(() => {
      fx.sfx('card_place', { volume: 0.4 });
      fx.light([dPos.x + 0.3, dPos.y + 0.3, dPos.z + 1.7], { color: LAVENDER, intensity: 3.2, duration: 0.6, attack: 0.22 });
      // the moon in the water
      fx.shockwave([dPos.x, ctx.pedestalTop.y + 0.012, dPos.z], { color: LAVENDER, radius: 1.5, duration: 1.1, thickness: 0.05, intensity: 1.6, facing: 'y', ease: 'sine.out' });
      fx.stream({
        rate: 26,
        duration: 0.45,
        count: 0,
        at: dPos,
        spread: [0.75, 1.0, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.05, 0.2] },
        life: [0.7, 1.1],
        size: [0.012, 0.026],
        color: [LAVENDER, IVORY],
        shape: 'dot',
        intensity: 2,
      });
    }, [], 0.46);

    /* ─────────────── 0.62 — rewatch detail: the empty centre glints ─────────────── */
    tl.call(() => {
      const hint = fx.ghost(slab, { color: IVORY, opacity: 0, intensity: 1.1, portrait: 0, duration: 0.42 });
      fx.tween(hint.opacity, { value: 0.1, duration: 0.09, ease: 'power2.out', yoyo: true, repeat: 1, repeatDelay: 0.05 });
      // ...and the Hōgyoku throbs once, faintly, in the empty chest
      orb.visible = true;
      orb.scale.setScalar(0.8);
      fx.tween(hog.u.op, { value: 0.32, duration: 0.09, ease: 'power2.out', yoyo: true, repeat: 1, repeatDelay: 0.05 });
      fx.tween(hogHalo.opacity, { value: 0.3, duration: 0.09, ease: 'power2.out', yoyo: true, repeat: 1, repeatDelay: 0.05 });
    }, [], 0.62);

    /* ─────────────── 0.80 — tink ─────────────── */
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.45, rate: 1.35, duration: 0.16 });
      fx.tween(dU.grow, { value: 0.3, duration: 0.07, ease: 'power3.out' });
      fx.burst({ count: 1, at: crackWorld, life: 0.32, size: 0.3, endScale: 0.15, color: IVORY, shape: 'star', spin: 2, intensity: 3.5 });
      fx.burst({
        count: 10,
        at: crackWorld,
        spread: 0.02,
        velocity: { dir: [0.2, 0.3, 1], cone: 1.1, speed: [0.6, 1.8] },
        life: [0.15, 0.3],
        size: [0.012, 0.025],
        color: [IVORY, '#FFFFFF'],
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_HAIRLINE);
    tl.to(replica.position, { x: 0.012, duration: 0.03, ease: 'none', yoyo: true, repeat: 3 }, T_HAIRLINE);

    /* ─────────────── 0.92 — the scene cracks like glass ─────────────── */
    tl.call(() => {
      // align the pane to the live camera (it has just arrived at FOOLED)
      camera.getWorldPosition(pShards.group.position);
      camera.getWorldQuaternion(pShards.group.quaternion);
      camera.getWorldDirection(fwd);
      pShards.group.position.addScaledVector(fwd, PANE_D);
      fx.sfx('clash_crack', { volume: 0.95, offset: 0.38 });
      fx.tween(dU.grow, { value: 1.06, duration: 0.1, ease: 'power2.out' });
      fx.tween(pU.grow, { value: 1.04, duration: 0.17, ease: 'power2.out' });
      fx.tween(pU.fill, { value: 1, duration: 0.05 });
      fx.fromTo(pU.sheen, { value: -1.6 }, { value: 1.8, duration: 0.42, ease: 'sine.inOut', delay: 0.04 });
      postPop(fx, 'invert', 1, 0.035, 0.05);
      fx.post('chroma', 0.011, 0.05);
      fx.post('saturation', 0.4, 0.08);
      fx.light(crackLamp, { color: IVORY, intensity: 3, duration: 0.14 });
      fx.shake(0.22);
      fx.fov(-2.5);
      fx.hitStop(0.1, 0.05);
      fx.burst({
        count: 14,
        at: crackWorld,
        spread: 0.03,
        velocity: { dir: [0, 0, 1], cone: 1.3, speed: [1, 3] },
        life: [0.2, 0.4],
        size: [0.012, 0.026],
        color: [IVORY, SILVER],
        drag: 2,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.6,
        intensity: 2.4,
      });
    }, [], T_CRACK);

    /* ─────────────── 1.05 — shatter: the truth was in the centre all along ─────────────── */
    reveal(ctx, tl, T_SHATTER);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_glass', { volume: 1 });
      // the decoy becomes its own shards
      fx.root.attach(dShards.group);
      decoy.removeFromParent();
      dU.face.value = 1;
      fx.tween(dU.glint, { value: 1, duration: 0.12 });
      dShards.launch({ out: [0.35, 1.25], toward: [0.25, 1.1], lift: [0.1, 0.7], spin: [2, 7], gravity: 3.2, drag: 0.5, stagger: 0.06 });
      pShards.launch({ out: [0.9, 2.4], toward: [0.05, 0.5], lift: [-0.2, 0.3], spin: [0.8, 3], gravity: 8, drag: 0.2, stagger: 0.07 });
      fx.vfx.timeScale = 0.32;
      fx.tween(fx.vfx, { timeScale: 1, duration: 0.6, delay: 0.22, ease: 'power1.in' });
      fx.flash(IVORY, 0.1, 0.1);
      fx.post('saturation', 1.02, 0.25);
      fx.post('exposure', 0.93, 0.3);
      fx.post('chroma', 0, 0.45);
      fx.shake(0.3);
      fx.fov(4);
      void fx.cameraTo(TRUTH, { duration: 0.55, ease: 'expo.out' });
      // the light follows the truth
      fx.key({ color: TRUTH_WHITE, intensity: 0.48, angle: 0.24, duration: 0.45, aim: restAim });
      fx.ambience(0.26, 0.6);
      fx.pedestalGlow(VIOLET_HOT, 2.2, 0.5);
      fx.light(crackLamp, { color: '#FFFFFF', intensity: 5, duration: 0.35 });
      fx.shockwave(crackWorld, { color: LAVENDER, radius: 1.9, duration: 0.55, thickness: 0.035, intensity: 1.8, facing: 'camera' });
      // glass dust + glints from the broken decoy
      fx.burst({
        count: 70,
        at: dPos,
        spread: [0.45, 0.72, 0.05],
        velocity: { dir: [0, 0.6, 1], cone: 1.4, speed: [0.4, 2.2] },
        life: [0.8, 1.4],
        size: [0.018, 0.045],
        color: ['#ECEAF2', '#BDB8CC', '#8E89A2'],
        gravity: 3.5,
        drag: 0.8,
        shape: 'shard',
        spin: [-9, 9],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 36,
        at: crackWorld,
        spread: 0.06,
        velocity: { dir: [0, 0.3, 1], cone: Math.PI * 0.6, speed: [1.5, 4.5] },
        life: [0.25, 0.55],
        size: [0.018, 0.04],
        color: [IVORY, LAVENDER, '#FFFFFF'],
        drag: 2.2,
        gravity: 2,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.2,
      });
      fx.burst({
        count: 16,
        at: dPos,
        spread: [0.6, 0.8, 0.2],
        life: [0.4, 0.8],
        size: [0.05, 0.11],
        endScale: 0.2,
        color: [IVORY, '#FFFFFF'],
        shape: 'star',
        spin: [-2, 2],
        intensity: 3.5,
        delay: [0, 0.25],
      });
      // the real slab comes into focus under the swinging light
      fx.fromTo(slab.dim, { value: 0.4 }, { value: 0, duration: 0.55, ease: 'power2.out' });
    }, [], T_SHATTER);
    fx.onDispose(() => {
      slab.dim.value = 0;
    });

    /* violet rim halo behind the real slab */
    tl.call(() => {
      const rim = fx.ghost(slab, { color: VIOLET_HOT, opacity: 0, intensity: 2.6, portrait: 0 });
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(rim.object.quaternion);
      rim.object.position.addScaledVector(n, -(SLAB.D + 0.1));
      rim.object.scale.set(1.13, 1.085, 1);
      const r = fx.timeline();
      r.to(rim.opacity, { value: 0.9, duration: 0.4, ease: 'power2.out' });
      r.to(rim.opacity, { value: 0.55, duration: 0.32, ease: 'sine.inOut' });
      r.to(rim.opacity, { value: 0, duration: 0.3, ease: 'power2.in' });
      fx.light([rest.position.x - 0.5, rest.position.y + 0.55, rest.position.z - 1.3], { color: VIOLET, intensity: 16, duration: 1.2, attack: 0.3 });
    }, [], T_SHATTER + 0.04);

    tl.call(() => fx.sfx('rarity_epic', { volume: 0.42, rate: 0.92 }), [], T_SHATTER + 0.07);

    /* ─────────────── 1.15 → truth, calmly ─────────────── */
    tl.call(() => {
      fx.shockwave([rest.position.x, ctx.pedestalTop.y + 0.012, rest.position.z], { color: IVORY, radius: 1.5, duration: 0.95, thickness: 0.045, intensity: 1.8, facing: 'y', ease: 'sine.out' });
      fx.shockwave([rest.position.x, ctx.pedestalTop.y + 0.012, rest.position.z], { color: VIOLET_HOT, radius: 1.15, duration: 0.85, thickness: 0.05, intensity: 1.6, facing: 'y', delay: 0.18, ease: 'sine.out' });
      // glass motes drifting through the light, above the portrait window (gone before the final beat)
      fx.stream({
        rate: 34,
        duration: 0.6,
        count: 0,
        at: [rest.position.x - 0.3, rest.position.y + 1.0, rest.position.z + 0.2],
        spread: [1.6, 0.25, 0.7],
        velocity: { dir: [0.15, -1, 0], cone: 0.4, speed: [0.2, 0.45] },
        life: [0.55, 0.8],
        size: [0.012, 0.03],
        endScale: 0.6,
        color: ['#F2F0F6', '#CFCADB', '#A8A2BA'],
        drag: 0.3,
        shape: 'shard',
        spin: [-5, 5],
        blend: 'alpha',
        intensity: 0.9,
      });
    }, [], T_SHATTER + 0.1);

    /* ─────────────── 1.17 — the butterfly: his last evolution unfurls behind the truth ─────────────── */
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.42, rate: 1.06 });
      fx.tween(wing.u.op, { value: 0.95, duration: 0.25, ease: 'power2.out' });
      fx.tween(wing.u.grow, { value: 1.25, duration: 0.55, ease: 'power2.out' });
    }, [], T_SHATTER + 0.12);
    wingsTo(WING_OPEN, T_SHATTER + 0.12, 0.5, 'power3.out', 0.06);
    // one slow beat that sheds them: the wings crumble into lavender dust mid-stroke
    wingsTo(0.95, 1.74, 0.16, 'sine.in');
    wingsTo(WING_OPEN + 0.08, 1.9, 0.22, 'sine.out');
    tl.call(() => {
      fx.tween(wing.u.dis, { value: 1.15, duration: 0.28, ease: 'power1.in' });
      fx.tween(wing.u.op, { value: 0, duration: 0.24, delay: 0.06, ease: 'power2.in' });
      for (const side of [1, -1]) {
        fx.burst({
          count: 16,
          at: local(side * 0.82, 0.62, -0.25),
          spread: [0.32, 0.36, 0.12],
          velocity: { dir: [side * 0.4, 1, -0.3], cone: 0.7, speed: [0.15, 0.5] },
          life: [0.3, 0.5],
          size: [0.012, 0.028],
          endScale: 0.3,
          color: [LAVENDER, IVORY, VIOLET_HOT],
          drag: 1.2,
          shape: 'dot',
          intensity: 1.8,
        });
      }
    }, [], 1.8);

    /* ─────────────── 1.20 — the Hōgyoku beats in his chest, then sinks into the glass ─────────────── */
    tl.call(() => {
      orb.visible = true;
      fx.tween(hog.u.op, { value: 1, duration: 0.12, ease: 'power2.out' });
      fx.tween(hogHalo.opacity, { value: 0.85, duration: 0.14, ease: 'power2.out' });
      fx.light(orbWorld, { color: VIOLET, intensity: 3, duration: 0.5, attack: 0.1 });
    }, [], T_SHATTER + 0.15);
    tl.fromTo(orb.scale, { x: 0.55, y: 0.55, z: 0.55 }, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2)', immediateRender: false }, T_SHATTER + 0.15);
    beat(T_LUB, 1);
    beat(T_DUB, 0.65);
    tl.to(orb.position, { z: SLAB.D / 2 - 0.02, duration: 0.18, ease: 'power3.in' }, T_ABSORB);
    tl.to(orb.scale, { x: 0.08, y: 0.08, z: 0.08, duration: 0.18, ease: 'power3.in' }, T_ABSORB);
    tl.call(() => {
      orb.visible = false;
      hog.u.op.value = 0;
      hogHalo.opacity.value = 0;
      slab.pulse(2.6, 0.6);
      fx.sfx('synergy_link', { volume: 0.4, rate: 0.78 });
      fx.light(glassWorld, { color: VIOLET_HOT, intensity: 6, duration: 0.4 });
      fx.shockwave(glassWorld, { color: LAVENDER, radius: 0.55, duration: 0.3, thickness: 0.04, intensity: 1.4, facing: 'camera' });
    }, [], T_ABSORB + 0.18);

    tl.call(() => slab.sweep(0.75, 1.3), [], 1.42);
    tl.to(pU.fade, { value: 0, duration: 0.25, ease: 'power2.in' }, 1.32);
    tl.call(() => void fx.cameraTo(DRIFT, { duration: 0.9, ease: 'sine.inOut' }), [], 1.6);
    tl.to(dU.fade, { value: 0, duration: 0.35, ease: 'power2.in' }, 1.62);
    tl.call(() => {
      stopShards?.();
      fx.remove(pShards.group);
      fx.remove(dShards.group);
    }, [], 2.0);
    tl.call(() => fx.remove(slabFrame), [], 2.14);

    settle(ctx, tl, 2.22, 0.2);
    tl.to({}, { duration: 0.03 }, '>');
  },
};

export default kyokaSuigetsu;
