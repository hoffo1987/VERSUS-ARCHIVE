import * as THREE from 'three/webgpu';
import { attribute, float, vec3, mix, smoothstep, uniform, abs, mx_noise_float } from 'three/tsl';
import type { CinematicDef, EntranceContext } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import { PANEL_TOP, panelBounds } from '../../engine/layout';
import type { GlowMaterialHandle } from '../meshFx';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash, rattle } from '../choreo';

/**
 * IRA SPARTANA — Kratos (God of War). ~2.68 s (+0.45 s director prelude).
 *
 * 0.00  Ghost of Sparta: the vault sinks into deep ember red, Kratos' own white ash drifts down,
 *       embers breathe up around the pedestal; the camera crouches low, looking up.
 * 0.46  Blades of Chaos: two hooked, white-hot blades on glowing chains whip in from off-screen
 *       hands — left swing, right swing (panned whooshes). Swept fire trails carve a giant X in
 *       front of the pedestal; each blade drags its own light and bites the stone where it lands.
 * 1.18  Clash: both blades whip back and meet in the heart of the X — hit-stop, hot flash, the two
 *       swing arcs ignite from the crossing outwards and burn into the air; the chains yank back.
 * 1.30  Silence: the burning X cools and crumbles into embers, the pedestal throbs like a heartbeat.
 * 1.60  RAGE: the room floods red, the camera is blown back and the slab hammers down trailing fire —
 *       fiery ground ring, lava cracks on the pedestal, ash + embers blast outward, the table
 *       flinches in a ripple, flames flare up on both sides of the slab.
 * 1.92  Aftermath: the room comes back and the fire dies down.
 * 1.95  Norse coda (Greek fire → Norse frost: "ora fa il papà"): the Leviathan Axe whirls in from
 *       off-screen right on a frost trail and THUNKS into the pedestal rim — travertine chips, ice
 *       shards, frost crack, a cold breath through the red room; the slab flinches, the axe quivers.
 * 2.17  Recall: the axe tugs, rips free and spins back to the unseen hand — off-screen catch THUD.
 *       Nothing is left over the slab for the last ~0.3 s; a glint leads the eye back to the glass.
 */

type FUniform = THREE.UniformNode<'float', number>;

const RED = '#B3121B';
/** Crimson for additive glows: a touch of green over blue so hot overlaps burn orange, never pink. */
const GLOW_RED = '#B4180A';
const ASH = '#E9E2D3';
const FIRE = '#FF4A12';
const BURN = '#E8380A';
const ORANGE = '#FF7A22';
const EMBER = '#FF9A3A';
const HOT = '#FFE0B0';
const CHAIN = '#C02A12';
const ASH_TONES = ['#9A938A', '#C9C2B6', ASH, '#6E6862'] as const;
const FLAME_TONES = [GLOW_RED, FIRE, ORANGE] as const;
/** Leviathan frost. */
const ICE = '#9FD8FF';
const FROST = '#E2F5FF';
const ICE_TONES = [FROST, ICE, '#6FB2EE'] as const;
const TAU = Math.PI * 2;

const BLADE_SCALE = 1.3;
const LINK_PITCH = 0.1;
const MAX_LINKS = 80;
/** Swept-fire history is sampled at a fixed rate (frame-rate independent trail length). */
const TRAIL_STEP = 1 / 60;
const TRAIL_SAMPLES = 26;

/** Low, looking-up framing while the blades swing. */
const DREAD: CameraPose = { position: [0.35, 1.22, 5.3], target: [0, 1.62, -0.55], fov: 44 };
/** Push into the clash. */
const CLASH: CameraPose = { position: [0, 1.45, 4.6], target: [0, 1.52, -0.2], fov: 40 };
/** Creeping in during the silence. */
const HUSH: CameraPose = { position: [0, 1.5, 4.3], target: [0, 1.5, -0.5], fov: 38 };
/** Blown back by the rage. */
const BLOWN: CameraPose = { position: [0, 1.9, 5.05], target: [0, 1.48, -0.55], fov: 45 };

/** Crossing point of the X (in front of the pedestal). */
const CROSS = new THREE.Vector3(0, 1.5, 0.2);

/**
 * Pendulum swings: each blade circles its (off-screen, high) hand on a taut chain, so it always
 * cuts across its own arc. th = 0 is the crossing; TH_START is above the frame, TH_BITE is where
 * the blade bites the stone.
 */
const TH_START = -0.62;
const TH_BITE = 0.38;
const TH_CLASH = 0.05;
/** Extent of the burning X along each arc. */
const BURN_TH0 = -0.5;
const BURN_TH1 = 0.42;

/*
 * Leviathan Axe. The axe tumbles in its own plane (local XY, yawed a little towards the camera so the
 * silhouette reads); it spins around a pivot near the head (≈ its centre of mass). The landing spin puts
 * the handle 32° up and to the right (away from the slab) with the toe of the blade buried in the
 * pedestal's travertine rim, front-right of the slab and below its bottom edge.
 */
const AXE_YAW = -0.35;
/** Spin pivot in model space (the model is offset by -pivot). */
const AXE_PIVOT = new THREE.Vector3(-0.1, 0.2, 0);
const AXE_SPIN_END = 2.13;
const AXE_SPIN_IN = AXE_SPIN_END - 2.25 * TAU;
/** Under the floor until thrown (drawn there from the start, so its pipelines are warm when it flies). */
const AXE_PARK = new THREE.Vector3(0, -30, 0);
/** Throw: off-screen right → slight arc → embedded pose. */
const AXE_P0 = new THREE.Vector3(4.3, 2.5, 1.4);
const AXE_C1 = new THREE.Vector3(2.5, 1.9, 0.75);
const AXE_LAND = new THREE.Vector3(0.7, 0.51, -0.18);
/** Recall: rips up out of the stone and curves back past the camera's right to the unseen hand. */
const AXE_C2 = new THREE.Vector3(1.9, 1.45, 1.5);
const AXE_P2 = new THREE.Vector3(4.6, 1.75, 3.4);
/** Where the blade enters the pedestal top. */
const AXE_BITE = new THREE.Vector3(0.65, 0.31, -0.2);
const AXE_BITE_FLAT = new THREE.Vector3(0.65, 0.302, -0.2);

/** Height of the table surface (travertine inlays are raised) at x, z. */
function surfaceY(x: number, z: number): number {
  const p = panelBounds(x < 0 ? 0 : 1);
  return x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 ? PANEL_TOP : 0;
}

/* ── swept fire trail: the band swept by the blade (base → tip), flame-textured ─────────── */

class SweptFire {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly opacity = uniform(1);
  /** Only active trails sample history (and upload their buffer). */
  active = false;
  private readonly tips: THREE.Vector3[];
  private readonly bases: THREE.Vector3[];
  private readonly positions: Float32Array;
  private readonly attr: THREE.BufferAttribute;
  private readonly target: THREE.Object3D;
  private readonly tipLocal: THREE.Vector3;
  private readonly baseLocal: THREE.Vector3;
  private readonly tmpTip = new THREE.Vector3();
  private readonly tmpBase = new THREE.Vector3();
  private readonly prevTip = new THREE.Vector3();
  private readonly prevBase = new THREE.Vector3();
  private acc = 0;
  private primed = false;

  constructor(
    target: THREE.Object3D,
    o: { n: number; tip: THREE.Vector3; base: THREE.Vector3; intensity: number; seed: number; clock: FUniform },
  ) {
    const n = o.n;
    this.target = target;
    this.tipLocal = o.tip;
    this.baseLocal = o.base;
    this.tips = Array.from({ length: n }, () => new THREE.Vector3());
    this.bases = Array.from({ length: n }, () => new THREE.Vector3());
    this.positions = new Float32Array(n * 2 * 3);
    const along = new Float32Array(n * 2);
    const across = new Float32Array(n * 2);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      along[i * 2] = along[i * 2 + 1] = i / (n - 1);
      across[i * 2] = 0;
      across[i * 2 + 1] = 1;
      if (i < n - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.positions, 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.attr);
    geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geo.setIndex(indices);

    const a = attribute<'float'>('along', 'float');
    const c = attribute<'float'>('across', 'float');
    const t = o.clock;
    const seed = float(o.seed);
    const head = float(1).sub(a);
    // two octaves of flame noise licking backwards along the swing (driven by the scaled clock,
    // so the fire freezes with the hit-stop)
    const n1 = mx_noise_float(vec3(a.mul(12.0).sub(t.mul(6.0)), c.mul(4.0), seed));
    const n2 = mx_noise_float(vec3(a.mul(29.0).sub(t.mul(11.0)), c.mul(9.0).add(t.mul(2.0)), seed.add(5.3)));
    const nz = n1.mul(0.65).add(n2.mul(0.35)).mul(0.5).add(0.5);
    // fire tongues: solid near the blade tip, tearing apart towards the old end of the swing
    const body = c.pow(1.2);
    const tongue = smoothstep(0.3, 0.55, body.add(nz.sub(0.5).mul(1.25)).sub(a.mul(0.55)));
    // white-hot cutting edge right behind the blade
    const edge = smoothstep(0.82, 1.0, c).mul(head.pow(5.0));
    // sparse hot flecks inside the flame
    const nf = mx_noise_float(vec3(a.mul(46.0).sub(t.mul(9.0)), c.mul(15.0), seed.add(11.0))).mul(0.5).add(0.5);
    const fleck = smoothstep(0.76, 0.9, nf).mul(tongue).mul(head.pow(0.7));
    const heat = smoothstep(0.32, 0.8, nz.mul(c).mul(1.1).add(head.mul(0.25)));
    const flicker = nz.mul(0.9).add(0.55);
    const deep = uniform(new THREE.Color(GLOW_RED));
    const mid = uniform(new THREE.Color(FIRE));
    const hot = uniform(new THREE.Color(HOT));
    const inten = float(o.intensity);
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    mat.colorNode = mix(deep, mid, heat)
      .mul(inten.mul(flicker))
      .add(hot.mul(edge.add(fleck)).mul(inten.mul(1.3)));
    mat.opacityNode = tongue.mul(head.pow(1.1)).add(edge).add(fleck.mul(0.6)).min(1.0).mul(this.opacity);
    this.material = mat;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 24;
    this.mesh.visible = false;
  }

  start(): void {
    this.active = true;
    this.primed = false;
    this.acc = 0;
    this.mesh.visible = true;
  }

  /** Zero-allocation per-frame update (dt = scaled seconds). */
  update(dt: number): void {
    this.target.updateWorldMatrix(true, false);
    this.tmpTip.copy(this.tipLocal).applyMatrix4(this.target.matrixWorld);
    this.tmpBase.copy(this.baseLocal).applyMatrix4(this.target.matrixWorld);
    const n = this.tips.length;
    if (!this.primed) {
      for (let i = 0; i < n; i++) {
        this.tips[i]!.copy(this.tmpTip);
        this.bases[i]!.copy(this.tmpBase);
      }
      this.primed = true;
    } else {
      this.acc += dt;
      let steps = Math.floor(this.acc / TRAIL_STEP + 1e-4);
      if (steps > 0) {
        this.acc = Math.max(0, this.acc - steps * TRAIL_STEP);
        if (steps > n - 1) steps = n - 1;
        this.prevTip.copy(this.tips[0]!);
        this.prevBase.copy(this.bases[0]!);
        for (let s = 0; s < steps; s++) {
          for (let i = n - 1; i > 1; i--) {
            this.tips[i]!.copy(this.tips[i - 1]!);
            this.bases[i]!.copy(this.bases[i - 1]!);
          }
          // sub-steps interpolate between last frame's head and this frame's
          const f = s / steps;
          this.tips[1]!.lerpVectors(this.prevTip, this.tmpTip, f);
          this.bases[1]!.lerpVectors(this.prevBase, this.tmpBase, f);
        }
      }
    }
    this.tips[0]!.copy(this.tmpTip);
    this.bases[0]!.copy(this.tmpBase);
    for (let i = 0; i < n; i++) {
      const b = this.bases[i]!;
      const t = this.tips[i]!;
      const o = i * 6;
      this.positions[o] = b.x;
      this.positions[o + 1] = b.y;
      this.positions[o + 2] = b.z;
      this.positions[o + 3] = t.x;
      this.positions[o + 4] = t.y;
      this.positions[o + 5] = t.z;
    }
    this.attr.needsUpdate = true;
  }
}

/* ── Blades of Chaos ──────────────────────────────────────────────────────────────────── */

interface BladeState {
  /** Swing angle around the hand (0 = the crossing). */
  th: number;
  /** 0 = on the path, 1 = pulled back into the hand. */
  retract: number;
  vis: number;
  /** Extra roll around the blade normal (radians). */
  lean: number;
}

interface Layer {
  h: GlowMaterialHandle;
  base: number;
  baseOpacity: number;
}

interface Blade {
  group: THREE.Group;
  layers: Layer[];
  chain: THREE.InstancedMesh;
  chainMat: GlowMaterialHandle;
  hand: THREE.Vector3;
  /** Unit vector hand → crossing, and the swing tangent at the crossing. */
  e1: THREE.Vector3;
  e2: THREE.Vector3;
  radius: number;
  st: BladeState;
  /** Live blade centre (read by streams and the follow light). */
  pos: THREE.Vector3;
  light: THREE.PointLight | null;
  trail: SweptFire;
  burn: ArcBurn;
  phase: number;
  side: -1 | 1;
}

/** Hooked Blade-of-Chaos silhouette, centred on the origin, length 1 along +Y (handle at -Y). */
function bladeShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.025, -0.5);
  s.lineTo(0.025, -0.5);
  s.lineTo(0.025, -0.36);
  s.lineTo(0.095, -0.37);
  s.lineTo(0.08, -0.3);
  s.quadraticCurveTo(0.21, 0.02, 0.06, 0.5);
  s.quadraticCurveTo(0.075, 0.05, -0.045, -0.15);
  s.lineTo(-0.13, -0.25);
  s.lineTo(-0.06, -0.3);
  s.lineTo(-0.095, -0.37);
  s.lineTo(-0.025, -0.36);
  s.lineTo(-0.025, -0.5);
  return s;
}

/** Point on a blade's swing arc (zero allocation). */
function arcPoint(b: { hand: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; radius: number }, th: number, out: THREE.Vector3): THREE.Vector3 {
  return out
    .copy(b.hand)
    .addScaledVector(b.e1, b.radius * Math.cos(th))
    .addScaledVector(b.e2, b.radius * Math.sin(th));
}

/* ── the burning X: a static band along a blade's swing arc that ignites from the crossing ── */

class ArcBurn {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicNodeMaterial;
  /** Ignition front, 0 → 1 from the crossing to both ends. */
  readonly reach = uniform(0);
  /** 0 = white-hot, 1 = burnt out (crumbled away). */
  readonly cool = uniform(0);

  constructor(
    arc: { hand: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; radius: number },
    o: { width: number; seed: number; intensity: number; clock: FUniform },
  ) {
    const N = 120;
    const pos = new Float32Array((N + 1) * 6);
    const along = new Float32Array((N + 1) * 2);
    const across = new Float32Array((N + 1) * 2);
    const dist = new Float32Array((N + 1) * 2);
    const indices: number[] = [];
    const d = new THREE.Vector3();
    for (let i = 0; i <= N; i++) {
      const th = BURN_TH0 + ((BURN_TH1 - BURN_TH0) * i) / N;
      d.copy(arc.e1).multiplyScalar(Math.cos(th)).addScaledVector(arc.e2, Math.sin(th));
      for (let k = 0; k < 2; k++) {
        const r = arc.radius + (k === 0 ? -o.width : o.width);
        const j = i * 2 + k;
        pos[j * 3] = arc.hand.x + d.x * r;
        pos[j * 3 + 1] = arc.hand.y + d.y * r;
        pos[j * 3 + 2] = arc.hand.z + d.z * r;
        along[j] = i / N;
        across[j] = k;
        dist[j] = th < 0 ? th / BURN_TH0 : th / BURN_TH1;
      }
      if (i < N) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geo.setAttribute('dist', new THREE.BufferAttribute(dist, 1));
    geo.setIndex(indices);

    const al = attribute<'float'>('along', 'float');
    const c = attribute<'float'>('across', 'float');
    const u = attribute<'float'>('dist', 'float');
    const t = o.clock;
    const seed = float(o.seed);
    const midLine = float(1).sub(abs(c.mul(2.0).sub(1.0)));
    const n1 = mx_noise_float(vec3(al.mul(18.0).sub(t.mul(2.5)), c.mul(2.5), seed));
    const n2 = mx_noise_float(vec3(al.mul(47.0).add(t.mul(1.5)), c.mul(6.0).sub(t.mul(1.2)), seed.add(7.1)));
    const nz = n1.mul(0.6).add(n2.mul(0.4)).mul(0.5).add(0.5);
    const heat = float(1).sub(this.cool);
    // ignited behind the front, a white-hot flare riding the front itself
    const lit = smoothstep(this.reach, this.reach.sub(0.06), u);
    const front = smoothstep(0.1, 0.0, abs(u.sub(this.reach))).mul(heat).mul(midLine).mul(smoothstep(0.995, 0.9, this.reach));
    // stroke: fat at the crossing, tapering towards the ends; ragged flame edges
    const taper = float(1).sub(u.pow(2.2));
    const prof = midLine.mul(taper);
    const core = smoothstep(0.62, 0.92, prof.add(nz.sub(0.5).mul(0.3)));
    const body = smoothstep(0.05, 0.65, prof.add(nz.sub(0.5).mul(0.8)));
    // cooling: the stroke crumbles cell by cell
    const alive = smoothstep(this.cool.mul(1.3).sub(0.25), this.cool.mul(1.3).sub(0.08), nz);
    const deep = uniform(new THREE.Color(GLOW_RED));
    const mid = uniform(new THREE.Color(BURN));
    const hot = uniform(new THREE.Color(HOT));
    const inten = float(o.intensity);
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    // crimson body with fire-orange licks; the white-hot core dies fast as it cools
    mat.colorNode = mix(deep, mid, smoothstep(0.4, 0.85, nz.mul(heat).add(core.mul(0.3))))
      .mul(inten.mul(heat.mul(0.5).add(0.5)).mul(nz.mul(0.8).add(0.6)))
      .add(hot.mul(core.mul(heat.pow(4.0)).add(front)).mul(inten.mul(1.5)));
    mat.opacityNode = body.mul(0.8).add(core.mul(0.5)).mul(lit).mul(alive).add(front).min(1.0);
    this.material = mat;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
    this.mesh.visible = false;
  }
}

function makeBlade(fx: FxScope, side: -1 | 1, hand: THREE.Vector3, travel: THREE.Vector3, clock: FUniform): Blade {
  const shape = bladeShape();
  const group = new THREE.Group();
  group.visible = false;
  group.scale.setScalar(BLADE_SCALE);
  const layers: Layer[] = [];
  // crimson halo → fire body → white-hot core (only the core is white)
  const specs = [
    { sx: 1.65, sy: 1.07, color: GLOW_RED, intensity: 1.9, opacity: 0.5, order: 27 },
    { sx: 1.2, sy: 1, color: FIRE, intensity: 1.8, opacity: 1, order: 28 },
    { sx: 0.5, sy: 0.86, color: HOT, intensity: 2.4, opacity: 1, order: 29 },
  ];
  for (const sp of specs) {
    const geo = new THREE.ShapeGeometry(shape, 10);
    // cutting edge leads the swing
    geo.scale(sp.sx * side, sp.sy, 1);
    const h = fx.glowMaterial({ color: sp.color, intensity: sp.intensity, opacity: sp.opacity });
    const mesh = new THREE.Mesh(geo, h.material);
    mesh.renderOrder = sp.order;
    mesh.frustumCulled = false;
    group.add(mesh);
    layers.push({ h, base: sp.intensity, baseOpacity: sp.opacity });
  }
  fx.add(group);

  const linkGeo = new THREE.TorusGeometry(0.04, 0.011, 4, 10);
  linkGeo.scale(1, 1.65, 1);
  const chainMat = fx.glowMaterial({ color: CHAIN, intensity: 0.9, opacity: 0.95 });
  const chain = new THREE.InstancedMesh(linkGeo, chainMat.material, MAX_LINKS);
  chain.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  chain.frustumCulled = false;
  chain.renderOrder = 26;
  chain.count = 0;
  chain.visible = false;
  fx.add(chain);
  fx.track({ dispose: () => chain.dispose() });

  const r = new THREE.Vector3().subVectors(CROSS, hand);
  const radius = r.length();
  const e1 = r.divideScalar(radius);
  const e2 = travel.clone().addScaledVector(e1, -travel.dot(e1)).normalize();

  const trail = new SweptFire(group, {
    n: TRAIL_SAMPLES,
    tip: new THREE.Vector3(0, 0.55, 0),
    base: new THREE.Vector3(0, -0.1, 0),
    intensity: 1.7,
    seed: side * 3.7,
    clock,
  });
  fx.add(trail.mesh);
  fx.track(trail.material);

  const burn = new ArcBurn({ hand, e1, e2, radius }, { width: 0.2, seed: side * 5.1 + 2, intensity: 1.7, clock });
  fx.add(burn.mesh);
  fx.track(burn.material);

  const blade: Blade = {
    group,
    layers,
    chain,
    chainMat,
    hand,
    e1,
    e2,
    radius,
    st: { th: TH_START, retract: 0, vis: 0, lean: 0 },
    pos: new THREE.Vector3(),
    light: null,
    trail,
    burn,
    phase: Math.random() * 10,
    side,
  };
  arcPoint(blade, TH_START, blade.pos);
  return blade;
}

/* ── Leviathan Axe ───────────────────────────────────────────────────────────────────── */

/** Quadratic Bézier point (zero allocation). */
function bezier(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const it = 1 - t;
  const w0 = it * it;
  const w1 = 2 * it * t;
  const w2 = t * t;
  return out.set(a.x * w0 + c.x * w1 + b.x * w2, a.y * w0 + c.y * w1 + b.y * w2, a.z * w0 + c.z * w1 + b.z * w2);
}

/** Bearded axe-head silhouette: blade towards -X, socket on the handle axis (x = 0), hammer poll at +X. */
function axeHeadShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.045, 0.4);
  s.lineTo(-0.06, 0.4);
  s.quadraticCurveTo(-0.16, 0.42, -0.26, 0.48); // toe
  s.quadraticCurveTo(-0.37, 0.28, -0.31, 0.05); // long curved cutting edge
  s.quadraticCurveTo(-0.27, -0.07, -0.19, -0.13); // heel of the beard
  s.quadraticCurveTo(-0.15, 0.04, -0.05, 0.17); // the beard's hooked inner curve, back to the neck
  s.lineTo(-0.045, 0.24);
  s.lineTo(0.045, 0.24);
  s.lineTo(0.08, 0.265);
  s.lineTo(0.08, 0.375);
  s.lineTo(0.045, 0.4);
  return s;
}

interface Leviathan {
  group: THREE.Group;
  /** Frost aura around the head. */
  halo: GlowMaterialHandle;
}

/** Solid steel head, leather-wrapped haft with brass bands (the vault's own brass), a cold rim of frost. */
function makeLeviathan(fx: FxScope): Leviathan {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  group.rotation.set(0, AXE_YAW, AXE_SPIN_IN);
  group.position.copy(AXE_PARK);
  const model = new THREE.Group();
  model.position.set(-AXE_PIVOT.x, -AXE_PIVOT.y, 0);
  group.add(model);

  const steel = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#C3CDD4', metalness: 0.9, roughness: 0.26, emissive: '#0C1822' }));
  const leather = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#3B2617', metalness: 0, roughness: 0.82 }));
  const brass = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#A68B5B', metalness: 0.9, roughness: 0.34 }));

  const headGeo = new THREE.ExtrudeGeometry(axeHeadShape(), {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.007,
    bevelSegments: 1,
    curveSegments: 10,
  });
  headGeo.translate(0, 0, -0.012);
  const parts: THREE.Mesh[] = [new THREE.Mesh(headGeo, steel)];
  // haft: pommel end at y = -0.57, top inside the socket
  const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.023, 0.94, 10), leather);
  haft.position.y = -0.1;
  parts.push(haft);
  const bandGeo = new THREE.CylinderGeometry(0.027, 0.027, 0.03, 12);
  for (const y of [0.215, -0.08, -0.5]) {
    const band = new THREE.Mesh(bandGeo, brass);
    band.position.y = y;
    parts.push(band);
  }
  const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.05, 10), brass);
  pommel.position.y = -0.585;
  parts.push(pommel);
  // frost aura: a slightly larger head silhouette just behind the steel, so only a cold rim shows
  const halo = fx.glowMaterial({ color: ICE, intensity: 1.7, opacity: 0 });
  const haloGeo = new THREE.ShapeGeometry(axeHeadShape(), 10);
  haloGeo.translate(0.13, -0.2, 0);
  haloGeo.scale(1.16, 1.16, 1);
  haloGeo.translate(-0.13, 0.2, 0);
  const haloMesh = new THREE.Mesh(haloGeo, halo.material);
  haloMesh.position.z = -0.03;
  haloMesh.renderOrder = 23;
  parts.push(haloMesh);
  for (const p of parts) {
    p.frustumCulled = false;
    model.add(p);
  }
  fx.add(group);
  return { group, halo };
}

const spartanRage: CinematicDef = {
  id: 'spartan-rage',
  title: 'IRA SPARTANA',
  subtitle: 'Kratos — catene, cenere, vendetta',
  owner: 'kratos',
  fn: (ctx: EntranceContext, tl) => {
    const { fx, rest, character, slab } = ctx;
    const core = rest.position.clone();
    const ground = ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02);
    const fireClock = uniform(0);

    // ── blades + chains (built hidden, driven every frame from timeline-tweened state) ──
    // A: hand high on the right, cuts "\" ; B: hand high on the left, cuts "/"
    const bladeA = makeBlade(fx, -1, new THREE.Vector3(4.3, 5.7, 0.9), new THREE.Vector3(0.7, -0.7, 0), fireClock);
    const bladeB = makeBlade(fx, 1, new THREE.Vector3(-4.3, 5.7, 0.9), new THREE.Vector3(-0.7, -0.7, 0), fireClock);
    const blades = [bladeA, bladeB];

    // ── Leviathan Axe (parked under the floor until the Norse coda) ──
    const leviathan = makeLeviathan(fx);
    const axe = leviathan.group;
    /** phase 0 = parked, 1 = in play, 2 = caught (gone); u = throw path, r = recall path. */
    const axeSt = { phase: 0, u: 0, r: 0, spin: AXE_SPIN_IN, quiver: 0 };
    let axeLight: THREE.PointLight | null = null;
    let stopAxeTrail: ((fade?: number) => void) | null = null;

    const UP = new THREE.Vector3(0, 1, 0);
    const ONE = new THREE.Vector3(1, 1, 1);
    const qTwist = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2);
    const _dir = new THREE.Vector3();
    const _toCam = new THREE.Vector3();
    const _x = new THREE.Vector3();
    const _z = new THREE.Vector3();
    const _m = new THREE.Matrix4();
    const _lm = new THREE.Matrix4();
    const _q = new THREE.Quaternion();
    const _handle = new THREE.Vector3();
    const _mid = new THREE.Vector3();
    const _p = new THREE.Vector3();
    const _t = new THREE.Vector3();
    const _a = new THREE.Vector3();
    const _b = new THREE.Vector3();
    /** Just behind the falling slab (fire wake emitter: the slab itself hides what is behind its face). */
    const _wakeAt = new THREE.Vector3();
    let clock = 0;

    const updateBlade = (b: Blade, dt: number): void => {
      const st = b.st;
      if (st.vis <= 0.002) {
        b.group.visible = false;
        b.chain.visible = false;
        if (b.trail.active) b.trail.update(dt);
        return;
      }
      b.group.visible = true;
      arcPoint(b, st.th, b.pos);
      if (st.retract > 0) b.pos.lerp(b.hand, st.retract);
      // blade points away from the hand (taut chain), broad face turned to the camera
      _dir.subVectors(b.pos, b.hand).normalize();
      _toCam.subVectors(fx.camera.position, b.pos).normalize();
      _z.copy(_toCam).addScaledVector(_dir, -_toCam.dot(_dir));
      if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1);
      _z.normalize();
      _x.crossVectors(_dir, _z);
      _m.makeBasis(_x, _dir, _z);
      b.group.position.copy(b.pos);
      b.group.quaternion.setFromRotationMatrix(_m);
      b.group.rotateZ(st.lean + Math.sin(clock * 9 + b.phase) * 0.1 * b.side);
      // fire flicker
      for (let k = 0; k < b.layers.length; k++) {
        const l = b.layers[k]!;
        l.h.intensity.value = l.base * (0.84 + 0.16 * Math.sin(clock * 31 + b.phase + k * 1.7));
        l.h.opacity.value = l.baseOpacity * st.vis;
      }
      if (b.light) b.light.position.copy(b.pos);
      if (b.trail.active) b.trail.update(dt);
      // chain: hand → handle, slight sag, alternating links
      b.group.updateMatrix();
      _handle.set(0, -0.5, 0).applyMatrix4(b.group.matrix);
      const len = _handle.distanceTo(b.hand);
      const n = Math.min(MAX_LINKS, Math.floor(len / LINK_PITCH));
      if (n < 1) {
        b.chain.visible = false;
        return;
      }
      b.chain.visible = true;
      _mid.addVectors(b.hand, _handle).multiplyScalar(0.5);
      _mid.y -= len * 0.05;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const iu = 1 - u;
        _p.copy(b.hand).multiplyScalar(iu * iu).addScaledVector(_mid, 2 * u * iu).addScaledVector(_handle, u * u);
        _a.subVectors(_mid, b.hand).multiplyScalar(iu);
        _b.subVectors(_handle, _mid).multiplyScalar(u);
        _t.addVectors(_a, _b).normalize();
        _q.setFromUnitVectors(UP, _t);
        if (i % 2 === 1) _q.multiply(qTwist);
        _lm.compose(_p, _q, ONE);
        b.chain.setMatrixAt(i, _lm);
      }
      b.chain.count = n;
      b.chain.instanceMatrix.needsUpdate = true;
      b.chainMat.opacity.value = 0.95 * st.vis;
    };

    const updateAxe = (): void => {
      if (axeSt.phase < 0.5) return;
      if (axeSt.phase > 1.5) {
        axe.visible = false;
        return;
      }
      if (axeSt.r > 0) bezier(AXE_LAND, AXE_C2, AXE_P2, axeSt.r, axe.position);
      else bezier(AXE_P0, AXE_C1, AXE_LAND, axeSt.u, axe.position);
      axe.rotation.z = axeSt.spin + axeSt.quiver * Math.sin(clock * 85);
      if (axeLight) axeLight.position.copy(axe.position);
    };

    fx.onUpdate((dt) => {
      clock += dt;
      fireClock.value = clock;
      updateBlade(bladeA, dt);
      updateBlade(bladeB, dt);
      updateAxe();
      const sp = slab.group.position;
      _wakeAt.set(sp.x, sp.y + 0.2, sp.z - 0.2);
    });

    // blade bursts into flame: follow light, swept fire trail, flame licks + embers off the blade
    const ignite = (b: Blade, duration: number, follow: number): void => {
      b.st.vis = 1;
      b.light = fx.light(b.pos, { color: FIRE, intensity: 12, attack: 0.05, duration: follow, distance: 6 });
      b.trail.start();
      fx.burst({
        count: 30,
        at: b.pos,
        spread: 0.2,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1, 3] },
        life: [0.15, 0.3],
        size: [0.12, 0.22],
        endScale: 0.3,
        color: FLAME_TONES,
        drag: 3,
        shape: 'smoke',
        intensity: 1.6,
      });
      fx.stream({
        rate: 150,
        duration,
        count: 0,
        at: b.pos,
        spread: 0.18,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 1.1] },
        life: [0.18, 0.32],
        size: [0.12, 0.22],
        endScale: 0.3,
        color: FLAME_TONES,
        gravity: -2.5,
        drag: 2,
        shape: 'smoke',
        intensity: [1.4, 2.0],
      });
      fx.stream({
        rate: 80,
        duration,
        count: 0,
        at: b.pos,
        spread: 0.15,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 2.4] },
        life: [0.5, 1.0],
        size: [0.025, 0.045],
        color: [EMBER, ORANGE, HOT],
        gravity: -0.9,
        drag: 1.6,
        shape: 'ember',
        hot: 0.9,
        intensity: 3,
      });
    };

    // ── 0.00  Ghost of Sparta: ember-red dark, falling ash ──
    tl.call(() => {
      fx.ambience(0.07, 0.5);
      fx.key({ color: '#7A140C', intensity: 0.65, angle: 0.46, duration: 0.5 });
      fx.pedestalGlow(RED, 1.4, 0.5);
      fx.haze('#8A100C', 1.25, 3.6);
      // low ember glow washing the basalt from the front edge of the table
      fx.light([0, 0.55, 1.7], { color: '#FF2A0E', intensity: 9, attack: 0.45, duration: 1.3, distance: 8 });
      void fx.cameraTo(DREAD, { duration: 1.0, ease: 'power2.inOut' });
      // ash already in the air…
      fx.burst({
        count: 420,
        at: [0, 1.9, 0.6],
        spread: [3.9, 2.0, 1.9],
        velocity: { dir: [0.15, -1, 0], cone: 0.5, speed: [0.12, 0.4] },
        life: [1.9, 2.6],
        size: [0.035, 0.08],
        endScale: 0.8,
        color: ASH_TONES,
        gravity: 0.12,
        drag: 0.6,
        shape: 'shard',
        spin: [-3, 3],
        blend: 'alpha',
        intensity: [0.55, 0.95],
      });
      // …and still falling
      fx.stream({
        rate: 115,
        duration: 1.7,
        count: 0,
        at: [0, 3.8, 0.6],
        spread: [3.9, 0.25, 1.9],
        velocity: { dir: [0.15, -1, 0], cone: 0.5, speed: [0.3, 0.6] },
        life: [1.8, 2.6],
        size: [0.035, 0.08],
        endScale: 0.8,
        color: ASH_TONES,
        gravity: 0.15,
        drag: 0.5,
        shape: 'shard',
        spin: [-3, 3],
        blend: 'alpha',
        intensity: [0.55, 0.95],
      });
      // embers breathing up around the pedestal
      fx.stream({
        rate: 40,
        duration: 1.3,
        count: 0,
        at: ctx.pedestalTop,
        ring: { radius: [0.5, 1.4], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.4, 1.0] },
        life: [0.8, 1.4],
        size: [0.02, 0.035],
        color: [EMBER, FIRE, RED],
        gravity: -0.6,
        drag: 0.8,
        shape: 'ember',
        hot: 0.6,
        intensity: 2.6,
      });
    }, [], 0);

    // The blade bites the stone at the bottom of its swing. The contact point is computed from the
    // swing itself (not from the blade transform, which lags one frame behind the timeline).
    const _bp = new THREE.Vector3();
    const _bd = new THREE.Vector3();
    const _bt = new THREE.Vector3();
    const _bc = new THREE.Vector3();
    const bite = (b: Blade, pan: number): void => {
      arcPoint(b, TH_BITE, _bp);
      _bd.subVectors(_bp, b.hand).normalize();
      // where the blade axis crosses the table top
      const k = _bd.y < -0.05 ? _bp.y / -_bd.y : 0;
      _bc.copy(_bp).addScaledVector(_bd, k);
      const y = surfaceY(_bc.x, _bc.z);
      // direction of travel at the bite, flattened onto the table
      _bt.copy(b.e1).multiplyScalar(-Math.sin(TH_BITE)).addScaledVector(b.e2, Math.cos(TH_BITE));
      _bt.y = 0;
      _bt.normalize();
      const at: [number, number, number] = [_bc.x, y + 0.03, _bc.z];
      // sparks thrown up and onwards along the swing
      fx.burst({
        count: 36,
        at,
        spread: 0.05,
        velocity: { dir: [_bt.x * 0.75, 1, _bt.z * 0.75], cone: 0.55, speed: [2, 5.5] },
        life: [0.2, 0.45],
        size: [0.02, 0.045],
        color: [HOT, EMBER, '#FFF4E0'],
        gravity: 7,
        drag: 2.5,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3,
      });
      // …and a few skidding low across the stone
      fx.burst({
        count: 14,
        at,
        spread: 0.04,
        velocity: { dir: [_bt.x, 0.25, _bt.z], cone: 0.35, speed: [3, 6] },
        life: [0.18, 0.35],
        size: [0.018, 0.035],
        color: [HOT, EMBER],
        gravity: 4,
        drag: 3,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3,
      });
      fx.burst({
        count: 5,
        at,
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.3, 0.7] },
        life: [0.5, 0.8],
        size: [0.2, 0.32],
        endScale: 2,
        color: ['#2A2422', '#3A302C'],
        drag: 1.5,
        gravity: -0.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.5,
      });
      fx.crack([_bc.x, y + 0.012, _bc.z], { color: FIRE, radius: 0.45, duration: 0.7, intensity: 3, scale: 2.6 });
      fx.shake(0.12);
      fx.sfx('clash_crack', { volume: 0.3, pan, rate: 0.85 });
    };

    // ── 0.46  Blade A (hand high right): overhead "\\" swing that bites the table ──
    tl.call(() => ignite(bladeA, 0.95, 0.55), [], 0.46);
    tl.fromTo(bladeA.st, { th: TH_START }, { th: TH_BITE, duration: 0.3, ease: 'power2.in', immediateRender: false }, 0.5);
    tl.call(() => fx.sfx('vfx_slash', { volume: 0.9, pan: 0.35 }), [], 0.7);
    tl.call(() => bite(bladeA, 0.4), [], 0.8);

    // ── 0.66  Blade B (hand high left): "/" swing ──
    tl.call(() => ignite(bladeB, 0.8, 0.5), [], 0.66);
    tl.fromTo(bladeB.st, { th: TH_START }, { th: TH_BITE, duration: 0.28, ease: 'power2.in', immediateRender: false }, 0.7);
    tl.call(() => fx.sfx('vfx_slash', { volume: 0.9, pan: -0.35, rate: 0.92 }), [], 0.88);
    tl.call(() => bite(bladeB, -0.4), [], 0.98);
    tl.call(() => (bladeA.light = null), [], 0.98);

    // ── 1.00  both rip free and whip back into the heart of the X ──
    tl.call(() => void fx.cameraTo(CLASH, { duration: 0.22, ease: 'power3.in' }), [], 1.0);
    tl.to(bladeA.st, { th: TH_CLASH, lean: 0.3, duration: 0.18, ease: 'power2.in' }, 1.0);
    tl.to(bladeB.st, { th: TH_CLASH, lean: -0.3, duration: 0.18, ease: 'power2.in' }, 1.0);
    tl.call(() => (bladeB.light = null), [], 1.14);

    // ── 1.18  CLASH: the X ignites ──
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 1 });
      fx.hitStop(0.1, 0.05);
      fx.flash('#FFB27A', 0.1, 0.08);
      fx.shake(0.32);
      fx.fov(-3);
      fx.light(CROSS, { color: ORANGE, intensity: 14, duration: 0.35 });
      // metal-on-metal glint
      fx.burst({ count: 1, at: CROSS, life: 0.2, size: 1.5, endScale: 0.25, color: HOT, shape: 'star', intensity: 4.5, spin: 1.2 });
      fx.burst({ count: 1, at: CROSS, life: 0.26, size: 0.8, endScale: 0.2, color: ORANGE, shape: 'star', intensity: 3, spin: -2 });
      const at = new THREE.Vector3();
      for (const b of blades) {
        // the swing arcs catch fire from the crossing outwards (real-time: it rips open during the freeze)…
        b.burn.mesh.visible = true;
        fx.fromTo(b.burn.reach, { value: 0 }, { value: 1, duration: 0.16, ease: 'power3.out' });
        // …and later crumble into embers
        for (let k = 0; k <= 14; k++) {
          arcPoint(b, -0.42 + k * 0.055, at);
          fx.burst({
            count: 4,
            at,
            spread: 0.08,
            velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.5] },
            life: [0.6, 1.1],
            size: [0.025, 0.05],
            color: [EMBER, FIRE, HOT],
            gravity: 1.1,
            drag: 1.4,
            shape: 'ember',
            hot: 0.7,
            intensity: 2.8,
            delay: [0.06, 0.34],
          });
        }
      }
      // sparks fan out in the camera plane (never towards the lens)
      fx.burst({
        count: 90,
        at: CROSS,
        ring: { radius: [0.02, 0.08], axis: 'z' },
        velocity: { radial: [3, 7.5], dir: [0, 1, -0.3], cone: 0.9, speed: [0, 1] },
        life: [0.2, 0.45],
        size: [0.025, 0.055],
        color: [HOT, EMBER, '#FFF4E0'],
        gravity: 5,
        drag: 3,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.2,
      });
    }, [], 1.18);

    // recoil, then the chains yank the blades back up into the dark
    tl.to(bladeA.st, { th: 0.2, lean: -0.5, duration: 0.12, ease: 'power2.out' }, 1.19);
    tl.to(bladeB.st, { th: 0.2, lean: 0.5, duration: 0.12, ease: 'power2.out' }, 1.19);
    tl.to([bladeA.st, bladeB.st], { retract: 1, duration: 0.18, ease: 'power3.in' }, 1.24);
    tl.to([bladeA.st, bladeB.st], { vis: 0, duration: 0.09, ease: 'power1.in' }, 1.29);
    // the swept fire freezes where it was (no streak along the yank) and dies out
    tl.call(
      () => {
        for (const b of blades) b.trail.active = false;
      },
      [],
      1.24,
    );
    tl.to([bladeA.trail.opacity, bladeB.trail.opacity], { value: 0, duration: 0.14, ease: 'power1.in' }, 1.24);
    tl.call(
      () => {
        for (const b of blades) fx.remove(b.trail.mesh);
      },
      [],
      1.44,
    );
    // the burning X cools to crimson and crumbles away
    tl.to([bladeA.burn.cool, bladeB.burn.cool], { value: 1, duration: 0.36, ease: 'none' }, 1.22);
    tl.call(
      () => {
        for (const b of blades) fx.remove(b.burn.mesh);
      },
      [],
      1.6,
    );

    // ── 1.30  silence: heartbeat ──
    tl.call(() => {
      fx.ambience(0.02, 0.2);
      fx.key({ intensity: 0.12, duration: 0.2 });
      fx.post('exposure', 0.75, 0.25);
      void fx.cameraTo(HUSH, { duration: 0.32, ease: 'sine.inOut' });
    }, [], 1.3);
    tl.call(() => fx.pedestalGlow(RED, 4.5, 0.05), [], 1.36);
    tl.call(() => fx.pedestalGlow(RED, 0.5, 0.1), [], 1.42);
    tl.call(() => fx.pedestalGlow(RED, 6, 0.04), [], 1.5);
    tl.call(() => fx.pedestalGlow('#2A0403', 0.1, 0.06), [], 1.55);

    // ── 1.60  RAGE ──
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_flame', { volume: 1 });
      // the colour comes from the room (key, haze, light); the flash is only a short red kick
      fx.flash(RED, 0.14, 0.12);
      fx.haze(RED, 0.75, 1.3);
      fx.post('exposure', 1.05, 0.08);
      fx.post('saturation', 1.25, 0.1);
      fx.post('chroma', 0.01, 0.05);
      fx.key({ color: '#FF3A1E', intensity: 1.4, angle: 0.34, duration: 0.08 });
      fx.ambience(0.2, 0.15);
      void fx.cameraTo(BLOWN, { duration: 0.3, ease: 'expo.out' });
      fx.fov(5);
      fx.shake(0.3);
      fx.light(core, { color: '#FF2A12', intensity: 10, duration: 0.45 });
      // rage streaks tearing out of the dark
      fx.burst({
        count: 120,
        at: core,
        ring: { radius: [0.4, 0.9], axis: 'z' },
        velocity: { radial: [7, 13] },
        life: [0.2, 0.4],
        size: [0.04, 0.08],
        color: [RED, '#FF3A2A', '#FF8A5A'],
        drag: 2,
        shape: 'spark',
        stretch: 0.12,
        hot: 0.4,
        intensity: 3,
      });
      // the falling slab is wreathed in fire: flames spawn just behind it, so they lick around its
      // silhouette and stream off above it as a broad wake (a comet, not cables)
      fx.stream({
        rate: 520,
        duration: 0.15,
        count: 0,
        at: _wakeAt,
        spread: [0.75, 0.9, 0.08],
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.4, 1.6] },
        life: [0.12, 0.24],
        size: [0.3, 0.5],
        endScale: 0.35,
        color: FLAME_TONES,
        gravity: -3,
        drag: 2,
        shape: 'smoke',
        stretch: 0.08,
        intensity: [1.3, 1.9],
      });
    }, [], 1.6);
    reveal(ctx, tl, 1.6);
    enterFrom(ctx, tl, 1.6, { offset: [0, 2.3, 0.3], rot: [-0.4, 0, 0.1], duration: 0.15, ease: 'power4.in' });

    // ── 1.75  SLAM ──
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.8 });
      fx.hitStop(0.08, 0.04);
      fx.shake(0.6);
      fx.fov(6);
      fx.flash('#FFC9A0', 0.15, 0.1);
      fx.post('chroma', 0, 0.4);
      fx.shockwave(ground, { color: FIRE, radius: 4.2, duration: 0.6, facing: 'y', intensity: 3.2 });
      fx.crack(ground, { color: '#FF3A12', radius: 1.25, duration: 1.0, intensity: 3.6, scale: 3.4 });
      fx.light(core, { color: FIRE, intensity: 14, duration: 0.5, distance: 6 });
      slab.pulse(3, 0.6);
      // fire ring along the basalt
      fx.burst({
        count: 60,
        at: ground,
        ring: { radius: [0.8, 1.2], axis: 'y' },
        velocity: { radial: [3, 6], dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.9] },
        life: [0.3, 0.5],
        size: [0.14, 0.24],
        endScale: 1.5,
        color: FLAME_TONES,
        gravity: -1.5,
        drag: 3,
        shape: 'smoke',
        intensity: 1.3,
      });
      // embers + ash blast outward
      fx.burst({
        count: 140,
        at: core,
        spread: 0.5,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 7] },
        life: [0.6, 1.1],
        size: [0.02, 0.045],
        color: [EMBER, FIRE, HOT],
        gravity: -0.8,
        drag: 2.2,
        shape: 'ember',
        hot: 0.8,
        intensity: 3,
      });
      fx.burst({
        count: 180,
        at: core,
        spread: 0.6,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 6] },
        life: [0.7, 1.15],
        size: [0.035, 0.075],
        color: ASH_TONES,
        gravity: 0.6,
        drag: 2.5,
        shape: 'shard',
        spin: [-8, 8],
        blend: 'alpha',
        intensity: [0.55, 0.95],
      });
      fx.burst({
        count: 28,
        at: ground,
        ring: { radius: [0.7, 1.1], axis: 'y' },
        velocity: { radial: [1.5, 3] },
        life: [0.8, 1.2],
        size: [0.3, 0.5],
        endScale: 3,
        color: ['#2A2422', '#4A403A'],
        drag: 2.5,
        gravity: -0.3,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.55,
      });
      // the whole table flinches, rippling out from the pedestal
      for (const s of ctx.tableSlabs) {
        const d = s.group.position.distanceTo(ground);
        fx.jolt(s.group, { height: 0.3, tilt: 0.12, duration: 0.55, delay: d * 0.03 });
      }
    }, [], 1.75);
    squash(ctx, tl, 1.75, 0.15, 0.34);

    // flames flare up on both flanks of the slab (never behind it, so the slab never hides them)
    tl.call(() => {
      for (const sx of [-1, 1]) {
        fx.burst({
          count: 26,
          at: [sx * 1.0, 0.4, -0.85],
          spread: [0.42, 0.06, 0.3],
          velocity: { dir: [sx * 0.18, 1, 0], cone: 0.22, speed: [3, 5.5] },
          life: [0.32, 0.55],
          size: [0.4, 0.66],
          endScale: 0.3,
          color: [FIRE, ORANGE, '#FFB347'],
          gravity: -2,
          drag: 1.6,
          shape: 'smoke',
          stretch: 0.1,
          intensity: [1.6, 2.2],
        });
        fx.stream({
          rate: 130,
          duration: 0.26,
          count: 0,
          at: [sx * 1.05, 0.38, -0.85],
          spread: [0.42, 0.06, 0.32],
          velocity: { dir: [sx * 0.15, 1, 0], cone: 0.2, speed: [2.5, 4.8] },
          life: [0.3, 0.55],
          size: [0.32, 0.55],
          endScale: 0.3,
          color: FLAME_TONES,
          gravity: -2.2,
          drag: 1.5,
          shape: 'smoke',
          stretch: 0.1,
          intensity: [1.4, 2.0],
        });
      }
      fx.stream({
        rate: 50,
        duration: 0.4,
        count: 0,
        at: ground,
        spread: [1.8, 0.2, 0.8],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.5, 1.4] },
        life: [0.6, 0.95],
        size: [0.02, 0.035],
        color: [EMBER, FIRE],
        gravity: -0.6,
        drag: 0.8,
        shape: 'ember',
        hot: 0.6,
        intensity: 2.6,
      });
      fx.post('exposure', 1, 0.3);
    }, [], 1.8);
    rattle(ctx, tl, 1.9, 0.015, 0.22, 6);

    // ── 1.92  aftermath: the room comes back ──
    tl.call(() => {
      fx.key({ color: '#FFD8B8', intensity: 0.7, angle: 0.28, duration: 0.4 });
      fx.ambience(0.22, 0.5);
      fx.post('saturation', 1.0, 0.4);
      void fx.cameraTo('mythic', { duration: 0.55, ease: 'power2.inOut' });
    }, [], 1.92);

    // frost shed off the axe in flight
    const frostWake = (duration: number): void => {
      fx.stream({
        rate: 150,
        duration,
        count: 0,
        at: axe.position,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.6] },
        life: [0.2, 0.4],
        size: [0.015, 0.035],
        color: ICE_TONES,
        gravity: 1.5,
        drag: 2,
        shape: 'shard',
        spin: [-8, 8],
        intensity: 2.2,
      });
    };

    // ── 1.95  NORSE CODA: the Leviathan Axe whirls in from off-screen right ──
    tl.call(() => {
      axeSt.phase = 1;
      // placed before the trail exists, so the ribbon never streaks up from the parking spot
      axe.position.copy(AXE_P0);
      axe.rotation.z = AXE_SPIN_IN;
      axe.visible = true;
      stopAxeTrail = fx.trail(axe, { color: ICE, width: 0.12, length: 14, intensity: 1.6 });
      axeLight = fx.light(AXE_P0, { color: ICE, intensity: 6, attack: 0.04, duration: 0.3, distance: 4 });
      frostWake(0.15);
      fx.sfx('card_whoosh', { volume: 0.8, pan: 0.6, rate: 0.9 });
    }, [], 1.95);
    tl.fromTo(
      axeSt,
      { u: 0, spin: AXE_SPIN_IN },
      { u: 1, spin: AXE_SPIN_END, duration: 0.15, ease: 'none', immediateRender: false },
      1.95,
    );
    tl.to(leviathan.halo.opacity, { value: 0.55, duration: 0.06 }, 1.95);

    // ── 2.10  THUNK: the blade bites the pedestal rim; frost blooms through the red room ──
    tl.call(() => {
      stopAxeTrail?.(0.12);
      stopAxeTrail = null;
      axeLight = null;
      fx.sfx('clash_crack', { volume: 0.55, pan: 0.3, rate: 0.7 });
      fx.sfx('vfx_frost', { volume: 0.9, pan: 0.3 });
      fx.shake(0.16);
      fx.light(AXE_BITE, { color: ICE, intensity: 9, duration: 0.45, distance: 4 });
      fx.crack(AXE_BITE_FLAT, { color: '#7CC4FF', radius: 0.42, duration: 0.55, intensity: 2.4, scale: 2.2 });
      fx.shockwave(AXE_BITE_FLAT, { color: ICE, radius: 0.85, duration: 0.3, facing: 'y', intensity: 1.5 });
      fx.key({ color: '#CFE4FF', intensity: 0.85, duration: 0.06 });
      fx.pedestalGlow(ICE, 1.6, 0.06);
      fx.haze('#7DB4E0', 0.4, 0.55);
      // travertine chips
      fx.burst({
        count: 12,
        at: AXE_BITE,
        spread: 0.04,
        velocity: { dir: [0.5, 1, 0.3], cone: 0.6, speed: [1.2, 2.8] },
        life: [0.3, 0.5],
        size: [0.02, 0.04],
        color: ['#CFC7B8', '#9C9488'],
        gravity: 9,
        drag: 1,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.9,
      });
      // ice shards
      fx.burst({
        count: 30,
        at: AXE_BITE,
        spread: 0.06,
        velocity: { dir: [0.35, 1, 0.25], cone: 0.75, speed: [1.4, 3.6] },
        life: [0.3, 0.6],
        size: [0.03, 0.07],
        color: ICE_TONES,
        gravity: 6.5,
        drag: 1.8,
        shape: 'shard',
        spin: [-10, 10],
        intensity: 2.2,
      });
      // frost glints
      fx.burst({
        count: 7,
        at: AXE_BITE,
        spread: 0.22,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.2, 0.7] },
        life: [0.25, 0.45],
        size: [0.06, 0.12],
        endScale: 0.2,
        color: [FROST, '#FFFFFF'],
        shape: 'star',
        spin: [-3, 3],
        intensity: 3,
      });
      // cold breath, low and to the side (never over the glass)
      fx.burst({
        count: 10,
        at: AXE_BITE,
        spread: 0.1,
        velocity: { dir: [0.3, 1, 0.2], cone: 0.9, speed: [0.15, 0.5] },
        life: [0.55, 0.9],
        size: [0.18, 0.32],
        endScale: 2.2,
        color: ['#CFE6F2', '#A9CCE0'],
        drag: 1.5,
        gravity: -0.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.42,
      });
    }, [], 2.1);
    // the axe quivers in the stone; the hovering slab flinches
    tl.fromTo(axeSt, { quiver: 0.07 }, { quiver: 0, duration: 0.14, ease: 'power2.out', immediateRender: false }, 2.1);
    tl.fromTo(leviathan.halo.opacity, { value: 1 }, { value: 0.2, duration: 0.25, ease: 'power2.out', immediateRender: false }, 2.1);
    tl.to(slab.body.rotation, { z: -0.016, duration: 0.035, ease: 'power2.out' }, 2.1);
    tl.to(slab.body.rotation, { z: 0, duration: 0.26, ease: 'elastic.out(1, 0.35)' }, 2.135);

    // ── 2.17  the call: the axe tugs in the stone, frost flaring… ──
    tl.to(axeSt, { quiver: 0.1, duration: 0.04, ease: 'power2.out' }, 2.17);
    tl.to(leviathan.halo.opacity, { value: 0.75, duration: 0.05 }, 2.17);

    // ── 2.22  …RECALL: it rips free and spins back to the unseen hand ──
    tl.call(() => {
      stopAxeTrail = fx.trail(axe, { color: ICE, width: 0.13, length: 12, intensity: 1.7 });
      axeLight = fx.light(AXE_LAND, { color: ICE, intensity: 5, attack: 0.03, duration: 0.25, distance: 4 });
      frostWake(0.18);
      fx.sfx('card_whoosh', { volume: 0.7, pan: 0.55, rate: 1.12 });
      fx.burst({
        count: 8,
        at: AXE_BITE,
        spread: 0.05,
        velocity: { dir: [0.4, 1, 0.4], cone: 0.5, speed: [0.8, 2] },
        life: [0.25, 0.45],
        size: [0.018, 0.035],
        color: ['#CFC7B8', FROST],
        gravity: 8,
        drag: 1,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.9,
      });
      fx.pedestalGlow(RED, 1.0, 0.35);
      fx.key({ color: '#FFD8B8', intensity: 0.7, duration: 0.3 });
    }, [], 2.22);
    tl.to(axeSt, { quiver: 0, duration: 0.05 }, 2.22);
    tl.fromTo(
      axeSt,
      { r: 0, spin: AXE_SPIN_END },
      { r: 1, spin: AXE_SPIN_END - 2 * TAU, duration: 0.18, ease: 'power2.in', immediateRender: false },
      2.22,
    );
    // the eye comes back to the glass while the axe leaves the frame
    tl.call(() => slab.sweep(0.42, 1.5), [], 2.26);

    // ── 2.40  off-screen catch: THUD ──
    tl.call(() => {
      axeSt.phase = 2;
      axe.visible = false;
      stopAxeTrail?.(0.1);
      stopAxeTrail = null;
      axeLight = null;
      fx.sfx('card_place', { volume: 0.75, pan: 0.85, rate: 0.82 });
      fx.shake(0.1);
      fx.fov(-1.2);
    }, [], 2.4);

    settle(ctx, tl, 2.4, 0.2);
    // short tail so the last frost settles while the slab is at rest
    tl.to({}, { duration: 0.08 }, '>');
  },
};

export default spartanRage;
