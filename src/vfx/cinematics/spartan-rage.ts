import * as THREE from 'three/webgpu';
import {
  attribute,
  float,
  vec2,
  vec3,
  mix,
  smoothstep,
  uniform,
  abs,
  atan,
  exp,
  length,
  step,
  texture,
  uv,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef, EntranceContext } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import { PANEL_TOP, panelBounds } from '../../engine/layout';
import type { GlowMaterialHandle } from '../meshFx';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash, rattle } from '../choreo';
import { cutscene, SHOT, orbit, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  IRA SPARTANA — Kratos (God of War)                 ~5.9 s (+0.45 s prelude)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  The whole saga in one entrance: the Ghost of Sparta's Greek fire (Blades of Chaos, Spartan Rage, the Ω)
 *  doused by the Norse frost of the Leviathan Axe — the god-killer who became a father. «BOY.»
 *
 *  I · PRESAGIO
 *  S1 0.00–1.10  FLOOR LEVEL, front, tracking left · THE DRAG. The vault sinks into ember-red dark, white ash
 *                (his family's ashes, the Ghost of Sparta's skin) drifts down. Nobody is there — yet a white-hot
 *                Blade of Chaos is DRAGGED across the basalt on its chain by an unseen hand: sparks skid off the
 *                tip, a molten groove cools behind it (the famous blade-drag walk). The blade stops; the chain
 *                snaps taut and YANKS it up into the dark. Caption (GoW II/III): «ZEUS! Tuo figlio è tornato.
 *                Ti porto la fine dell'Olimpo!». SFX: wind, mythic_sword_draw scrape (slowed), chain whoosh.
 *  S2 1.10–1.96  LOW FRONTAL, looking up, pushing in · BLADES OF CHAOS. Two hooked blades on burning chains whip
 *                in from off-screen hands: "\" bites the stone, "/" bites the stone, both rip free and whip back
 *                into the heart of the X — CLASH (hit-stop, metal glint): the swing arcs ignite into a burning X
 *                hanging in front of the pedestal. SFX: vfx_slash ×2, clash_crack ×2, clash_hit.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.96–2.80  WIDE, low, far · GHOST OF SPARTA. Hard cut: the X still burns in the foreground and behind
 *                the empty pedestal Kratos HIMSELF rises out of the haze, enormous, a spectral projection of ash
 *                light. A heartbeat thumps through the pedestal (ba-dum… ba-dum) as the X cools and crumbles.
 *  S4 2.80–3.30  WORM'S EYE up at the giant, dutch · THE RAGE BUILDS. Fighting-game CUT-IN on the eyes (red
 *                tattoo, scowl) sliding in from the left, «IRA SPARTANA»: his eyes catch fire (embers composited
 *                on the exact eyes of the art). The heartbeat quickens, the room holds its breath.
 *  S5 3.30–4.20  LOW 3/4 → CRANE · SPARTAN RAGE. The room floods red, the giant turns blood-red in heat haze,
 *                the slab HAMMERS down from the dark wrapped in fire (sfxKey vfx_flame). SLAM (3.45): hit-stop,
 *                lava cracks, fire ring, every slab on the table flinches — SPEED RAMP 0.3× while the camera
 *                cranes up and over to a top-down view: the impact has BRANDED the God of War Ω into the basalt
 *                around the pedestal, fire running up both legs of the glyph and meeting at the top.
 *
 *  III · HERO FRAME
 *  S6 4.20–4.71  MEDIUM, front-left · THE LEVIATHAN. The Leviathan Axe whirls in from off-screen right on a frost
 *                trail and THUNKS into the pedestal rim — frost races across the burning Ω and puts it out
 *                (Greek fire → Norse ice, steam hisses off the glyph). The axe quivers, tugs… and is RECALLED,
 *                spinning back past the camera to the unseen hand.
 *  S7 4.71–5.88  LOW HERO → mythic pose · *THUD* — the catch, off-screen. HERO FRAME + title at 4.74 (hot
 *                narrow key, kintsugi ring, flare on the plaque), frost motes and the last embers drifting
 *                together; the frozen Ω fades. Caption: «Ragazzo.» (BOY.). settle 5.62 → 5.82.
 *
 *  Source nods: the blade-drag walk on chains · Blades of Chaos swings and their burning arcs · Spartan Rage
 *  (red flood, burning eyes) · the Ω of the God of War logo · white ash of the Ghost of Sparta · «ZEUS! Your son
 *  has returned! I bring the destruction of Olympus!» · the Leviathan throw, thunk and recall · «BOY.».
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
  /** 1 = dragged along the floor (tip on `dragFrom → dragTo` at `drag`), 0 = swinging on its arc. */
  free: number;
  drag: number;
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
  /** Live chain origin (the hand while swinging, a walking hand while dragged). */
  anchor: THREE.Vector3;
  /** Live tip position while dragged (spark emitter). */
  tipPos: THREE.Vector3;
  dragFrom: THREE.Vector3;
  dragTo: THREE.Vector3;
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
    anchor: hand.clone(),
    tipPos: new THREE.Vector3(),
    dragFrom: new THREE.Vector3(),
    dragTo: new THREE.Vector3(),
    e1,
    e2,
    radius,
    st: { th: TH_START, retract: 0, vis: 0, lean: 0, free: 0, drag: 0 },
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

/* ── the blade-drag groove: a molten line scored into the basalt, hot at the tip, cooling behind ─────────── */

interface Groove {
  mesh: THREE.Mesh;
  /** 0..1 along the drag (follows the blade tip). */
  head: FUniform;
  /** 0 = molten, 1 = gone. */
  fade: FUniform;
}

function makeGroove(fx: FxScope, from: THREE.Vector3, to: THREE.Vector3, clock: FUniform): Groove {
  const len = from.distanceTo(to);
  const geo = new THREE.PlaneGeometry(len, 0.11, 64, 1);
  geo.rotateX(-Math.PI / 2);
  const head = uniform(0);
  const fade = uniform(0);
  // plane +x runs from `to` (left) to `from` (right): along = 0 at `from`, 1 at `to`
  const along = float(1).sub(uv().x);
  const v = uv().y;
  const behind = head.sub(along);
  const lit = smoothstep(-0.004, 0.012, behind);
  const nz = mx_noise_float(vec3(along.mul(70.0), v.mul(3.0), 1.7)).mul(0.5).add(0.5);
  const flick = mx_noise_float(vec3(along.mul(18.0), clock.mul(3.0), 4.2)).mul(0.25).add(0.85);
  const prof = smoothstep(0.5, 0.06, abs(v.sub(0.5)).add(nz.sub(0.5).mul(0.22)));
  const heat = exp(behind.mul(-3.2)).mul(float(1).sub(fade));
  const core = smoothstep(0.45, 0.95, prof).mul(heat.pow(2.0));
  const m = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  m.colorNode = mix(uniform(new THREE.Color(GLOW_RED)), uniform(new THREE.Color(FIRE)), heat)
    .mul(float(1.6).mul(flick))
    .add(uniform(new THREE.Color(HOT)).mul(core).mul(2.2));
  m.opacityNode = prof.mul(lit).mul(heat.mul(0.85).add(0.15)).mul(float(1).sub(fade)).min(1.0);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set((from.x + to.x) / 2, from.y, (from.z + to.z) / 2);
  mesh.rotation.y = Math.atan2(to.z - from.z, from.x - to.x);
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, head, fade };
}

/* ── the Ω branded into the basalt (the God of War glyph), fire → frost ─────────────────────────────── */

/** World size of the Ω decal (square), centred on the pedestal. */
const OMEGA_SIZE = 4.8;
/** Ω arc radius / stroke (world): clears the pedestal step (r 1.46) and stays off the travertine panels (|x| 1.72). */
const OMEGA_R = 1.6;
const OMEGA_W = 0.22;

interface Omega {
  mesh: THREE.Mesh;
  /** Ignition 0 → 1: fire runs from the feet up both legs and meets at the top. */
  reveal: FUniform;
  /** 1 = white-hot, 0 = dull crimson. */
  heat: FUniform;
  /** Frost front radius (decal uv units) from the axe bite. */
  frost: FUniform;
  opacity: FUniform;
}

function omegaTexture(fx: FxScope): THREE.CanvasTexture {
  const px = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d')!;
  const k = px / OMEGA_SIZE;
  const cx = px / 2;
  const cy = px / 2;
  const r = OMEGA_R * k;
  const lw = OMEGA_W * k;
  const DEG = Math.PI / 180;
  const a0 = 122 * DEG;
  const a1 = 58 * DEG;
  const glyph = (color: string, blur: number): void => {
    g.save();
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (blur > 0) {
      g.shadowColor = color;
      g.shadowBlur = blur;
    }
    // the bowl, over the top (the gap faces the players)
    g.lineWidth = lw;
    g.beginPath();
    g.arc(cx, cy, r, a0, a1, false);
    g.stroke();
    // legs pinch in a touch, then the feet flare outwards
    for (const sx of [-1, 1]) {
      const ex = cx + sx * Math.cos(a1) * r;
      const ey = cy + Math.sin(a1) * r;
      g.lineWidth = lw * 0.92;
      g.beginPath();
      g.moveTo(ex, ey);
      g.lineTo(cx + sx * r * 0.44, cy + r * 0.99);
      g.stroke();
      g.lineWidth = lw * 0.72;
      g.beginPath();
      g.moveTo(cx + sx * r * 0.34, cy + r * 1.02);
      g.lineTo(cx + sx * r * 0.93, cy + r * 1.02);
      g.stroke();
      // serif notch at the outer end of each foot
      g.beginPath();
      g.moveTo(cx + sx * r * 0.93, cy + r * 0.94);
      g.lineTo(cx + sx * r * 0.93, cy + r * 1.1);
      g.lineWidth = lw * 0.5;
      g.stroke();
    }
    g.restore();
  };
  g.globalCompositeOperation = 'lighter';
  glyph('rgb(0,255,0)', 30); // G: soft halo
  glyph('rgb(255,0,0)', 0); // R: crisp glyph
  const tex = fx.track(new THREE.CanvasTexture(cv));
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function makeOmega(fx: FxScope, centre: THREE.Vector3, bite: THREE.Vector3, clock: FUniform): Omega {
  const tex = omegaTexture(fx);
  const reveal = uniform(0);
  const heat = uniform(1);
  const frost = uniform(0);
  const opacity = uniform(1);
  const q = uv().sub(0.5);
  const px = texture(tex, uv());
  const crisp = px.r;
  const halo = px.g;
  // 0 at the feet (front), 1 at the top of the bowl
  const s = atan(abs(q.x), q.y.negate()).div(Math.PI);
  const n = mx_noise_float(vec3(q.x.mul(17.0), q.y.mul(17.0), clock.mul(0.9))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(q.x.mul(44.0), q.y.mul(44.0).add(clock.mul(1.7)), 3.1)).mul(0.5).add(0.5);
  const front = reveal.mul(1.25).sub(0.1);
  const sj = s.add(n.sub(0.5).mul(0.08));
  const lit = smoothstep(front, front.sub(0.1), sj);
  const runner = smoothstep(0.07, 0.0, abs(sj.sub(front))).mul(step(reveal, 0.98)).mul(step(0.001, reveal));
  // frost from the axe bite (decal uv: +x = world +x, +v = world −z)
  const bq = vec2((bite.x - centre.x) / OMEGA_SIZE, -(bite.z - centre.z) / OMEGA_SIZE);
  const dB = length(q.sub(bq)).add(n2.sub(0.5).mul(0.06));
  const frozen = smoothstep(frost, frost.sub(0.05), dB);
  const rim = smoothstep(0.035, 0.0, abs(dB.sub(frost))).mul(step(0.001, frost)).mul(step(frost, 0.7));
  const deep = uniform(new THREE.Color(GLOW_RED));
  const mid = uniform(new THREE.Color(BURN));
  const hot = uniform(new THREE.Color(HOT));
  const iceDeep = uniform(new THREE.Color('#2C6FB8'));
  const iceHi = uniform(new THREE.Color(FROST));
  const lava = mix(deep, mid, smoothstep(0.3, 0.85, n.mul(heat.mul(0.6).add(0.4)))).mul(n2.mul(0.7).add(0.65)).mul(heat.mul(0.9).add(0.6));
  const core = hot.mul(crisp.mul(heat.pow(2.0)).mul(smoothstep(0.5, 0.9, n.mul(0.5).add(n2.mul(0.5)))));
  const fire = lava.mul(1.7).add(core.mul(2.0)).add(hot.mul(runner).mul(2.6));
  const ice = mix(iceDeep, iceHi, crisp.mul(smoothstep(0.35, 0.8, n2))).mul(1.25);
  const m = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  m.colorNode = mix(fire, ice, frozen).add(iceHi.mul(rim).mul(2.0));
  const body = crisp.mul(0.95).add(halo.mul(0.42));
  m.opacityNode = body.mul(lit).mul(mix(float(1), n2.mul(0.5).add(0.55), frozen)).add(runner.mul(crisp)).add(rim.mul(crisp)).mul(opacity).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(OMEGA_SIZE, OMEGA_SIZE), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(centre.x, 0.037, centre.z);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, reveal, heat, frost, opacity };
}

/* ── shots ─────────────────────────────────────────────────────────────────────────────────────────── */

/** S1: floor level, down the basalt corridor between the pedestal and the VERSUS plaque; the blade comes at us. */
const DRAG_A: CameraPose = { position: [2.1, 1.0, 3.15], target: [-0.5, 0.15, 1.0], fov: 41 };
const DRAG_B: CameraPose = { position: [1.95, 0.9, 3.0], target: [-0.28, 0.2, 1.02], fov: 40 };
/** S2: low, looking up while the blades swing; then the push into the clash. */
const DREAD: CameraPose = { position: [0.35, 1.22, 5.3], target: [0, 1.62, -0.55], fov: 44 };
const DREAD_B: CameraPose = { position: [0.25, 1.28, 5.0], target: [0, 1.6, -0.45], fov: 43 };
const CLASH: CameraPose = { position: [0, 1.45, 4.6], target: [0, 1.52, -0.2], fov: 40 };
/** S3: wide and low — the burning X in front, the giant in the haze behind the empty pedestal. */
const GHOST_A: CameraPose = { position: [0.4, 1.3, 7.7], target: [0, 2.7, -1.8], fov: 50 };
const GHOST_B: CameraPose = { position: [0.15, 1.25, 7.0], target: [0, 2.8, -1.8], fov: 50 };
/** S4: worm's eye up at the giant. */
const WORM_A: CameraPose = { position: [0.55, 0.62, 2.1], target: [0.05, 4.5, -3.9], fov: 52 };
const WORM_B: CameraPose = { position: [0.45, 0.6, 1.75], target: [0.05, 4.7, -3.9], fov: 50 };

/* ── the drag (S1) ── */
const DRAG_FROM = new THREE.Vector3(-1.62, 0.04, 1.12);
const DRAG_TO = new THREE.Vector3(0.02, 0.04, 1.12);
/** The unseen walking hand, relative to the dragged tip (ahead and above: the blade trails behind). */
const DRAG_HAND = new THREE.Vector3(1.4, 1.0, -0.12);
/** Tip is at local +0.5 of the (scaled) blade. */
const TIP_OFF = 0.5 * BLADE_SCALE;

/* ── timeline ── */
const T_DRAG = 0.1;
const T_DRAG_END = 0.88;
const T_YANK = 0.98;
const T_S2 = 1.1;
const T_CLASH = 1.82;
const T_S3 = 1.96;
const T_S4 = 2.8;
const T_S5 = 3.3;
const T_SLAM = 3.45;
const T_CRANE = 3.56;
const T_S6 = 4.2;
const T_THUNK = 4.4;
const T_RECALL = 4.53;
const T_CATCH = 4.71;
const T_HERO = 4.74;
const T_SETTLE = 5.62;

/* Kratos' portrait (640×768, transparent background): between the eyes, and each eye */
const FACE_FOCUS = [0.643, 0.08] as const;
const IMG_EYE_L = [0.609, 0.075] as const;
const IMG_EYE_R = [0.676, 0.075] as const;

const spartanRage: CinematicDef = {
  id: 'spartan-rage',
  title: 'IRA SPARTANA',
  subtitle: 'Kratos — catene, cenere, vendetta',
  owner: 'kratos',
  titleAt: T_HERO,
  fn: (ctx: EntranceContext, tl) => {
    const { fx, rest, character, slab } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
    const core = rest.position.clone();
    const ground = ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02);
    const floorC = new THREE.Vector3(ctx.pedestalTop.x, 0.04, ctx.pedestalTop.z);
    const fireClock = uniform(0);

    // ── blades + chains (built hidden, driven every frame from timeline-tweened state) ──
    // A: hand high on the right, cuts "\" ; B: hand high on the left, cuts "/"
    const bladeA = makeBlade(fx, -1, new THREE.Vector3(4.3, 5.7, 0.9), new THREE.Vector3(0.7, -0.7, 0), fireClock);
    const bladeB = makeBlade(fx, 1, new THREE.Vector3(-4.3, 5.7, 0.9), new THREE.Vector3(-0.7, -0.7, 0), fireClock);
    const blades = [bladeA, bladeB];
    bladeA.dragFrom.copy(DRAG_FROM);
    bladeA.dragTo.copy(DRAG_TO);

    const groove = makeGroove(fx, DRAG_FROM.clone().setY(0.036), DRAG_TO.clone().setY(0.036), fireClock);
    const omega = makeOmega(fx, floorC, AXE_BITE, fireClock);

    // ── Leviathan Axe (parked under the floor until the Norse turn) ──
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
      if (st.free > 0.5) {
        // dragged: the tip scrapes the floor, the blade hangs back from a walking hand
        b.tipPos.lerpVectors(b.dragFrom, b.dragTo, st.drag);
        b.tipPos.y = surfaceY(b.tipPos.x, b.tipPos.z) + 0.04;
        b.anchor.copy(b.tipPos).add(DRAG_HAND);
        _dir.subVectors(b.tipPos, b.anchor).normalize();
        b.pos.copy(b.tipPos).addScaledVector(_dir, -TIP_OFF * 0.96);
      } else {
        b.anchor.copy(b.hand);
        arcPoint(b, st.th, b.pos);
      }
      if (st.retract > 0) b.pos.lerp(b.anchor, st.retract);
      // blade points away from the hand (taut chain), broad face turned to the camera
      _dir.subVectors(b.pos, b.anchor).normalize();
      _toCam.subVectors(fx.camera.position, b.pos).normalize();
      _z.copy(_toCam).addScaledVector(_dir, -_toCam.dot(_dir));
      if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1);
      _z.normalize();
      _x.crossVectors(_dir, _z);
      _m.makeBasis(_x, _dir, _z);
      b.group.position.copy(b.pos);
      b.group.quaternion.setFromRotationMatrix(_m);
      b.group.rotateZ(st.lean + Math.sin(clock * 9 + b.phase) * (st.free > 0.5 ? 0.03 : 0.1) * b.side);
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
      const len = _handle.distanceTo(b.anchor);
      const n = Math.min(MAX_LINKS, Math.floor(len / LINK_PITCH));
      if (n < 1) {
        b.chain.visible = false;
        return;
      }
      b.chain.visible = true;
      _mid.addVectors(b.anchor, _handle).multiplyScalar(0.5);
      _mid.y -= len * 0.05;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const iu = 1 - u;
        _p.copy(b.anchor).multiplyScalar(iu * iu).addScaledVector(_mid, 2 * u * iu).addScaledVector(_handle, u * u);
        _a.subVectors(_mid, b.anchor).multiplyScalar(iu);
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
      groove.head.value = bladeA.st.drag;
      updateAxe();
      const sp = slab.group.position;
      _wakeAt.set(sp.x, sp.y + 0.2, sp.z - 0.2);
    });

    // blade bursts into flame: follow light, swept fire trail, flame licks + embers off the blade
    const ignite = (b: Blade, duration: number, follow: number): void => {
      b.st.vis = 1;
      // the blade was hidden (its live position is stale): put it on its swing before anything follows it
      arcPoint(b, b.st.th, b.pos);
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

    /* ════ I · PRESAGIO ═════════════════════════════════════════════════════════════════════════════ */

    c.begin();
    tl.call(() => {
      rig.breathing = 0.2;
      fx.ambience(0.06, 0.25);
      fx.post('exposure', 0.85, 0.25);
      fx.key({ color: '#7A140C', intensity: 0.4, angle: 0.46, duration: 0.25 });
      fx.pedestalGlow(RED, 1.0, 0.5);
      fx.haze('#8A100C', 1.1, 3.0);
      fx.sfx('card_whoosh', { volume: 0.14, rate: 0.5 });
      // ash already in the air…
      fx.burst({
        count: 360,
        at: [0.6, 1.5, 0.9],
        spread: [3.6, 1.6, 2.0],
        velocity: { dir: [0.15, -1, 0], cone: 0.5, speed: [0.12, 0.4] },
        life: [2.0, 2.8],
        size: [0.03, 0.07],
        endScale: 0.8,
        color: ASH_TONES,
        gravity: 0.12,
        drag: 0.6,
        shape: 'shard',
        solid: false,
        spin: [-3, 3],
        blend: 'alpha',
        intensity: [0.55, 0.95],
      });
      // …and still falling, all through the presage
      fx.stream({
        rate: 95,
        duration: 3.0,
        count: 0,
        at: [0.3, 3.8, 0.4],
        spread: [4.2, 0.25, 2.2],
        velocity: { dir: [0.15, -1, 0], cone: 0.5, speed: [0.3, 0.6] },
        life: [1.8, 2.6],
        size: [0.035, 0.08],
        endScale: 0.8,
        color: ASH_TONES,
        gravity: 0.15,
        drag: 0.5,
        shape: 'shard',
        solid: false,
        spin: [-3, 3],
        blend: 'alpha',
        intensity: [0.55, 0.95],
      });
    }, [], 0);

    c.caption(0.24, {
      speaker: 'Kratos',
      line: "ZEUS! Tuo figlio è tornato. Ti porto la fine dell'Olimpo!",
      original: 'Zeus! Your son has returned! I bring the destruction of Olympus!',
      cps: 48,
      hold: 0.75,
    });

    /* S1 · the drag: an unseen hand drags a white-hot blade across the basalt */
    c.shot(0, DRAG_A, { to: DRAG_B, hold: T_S2, ease: 'sine.inOut', roll: -0.035, rollTo: -0.01 });
    tl.call(() => {
      const b = bladeA;
      b.st.free = 1;
      b.st.drag = 0;
      b.st.vis = 1;
      groove.mesh.visible = true;
      b.light = fx.light(b.tipPos, { color: FIRE, intensity: 5, attack: 0.12, duration: 1.0, distance: 3 });
      fx.sfx('mythic_sword_draw', { volume: 0.42, rate: 0.55 });
      // sparks skidding off the scraping tip, thrown back along the drag
      fx.stream({
        rate: 210,
        duration: T_DRAG_END - T_DRAG,
        count: 0,
        at: b.tipPos,
        spread: 0.02,
        velocity: { dir: [-1, 0.55, -0.1], cone: 0.55, speed: [1.2, 3.8] },
        life: [0.14, 0.34],
        size: [0.012, 0.028],
        color: [HOT, EMBER, '#FFF4E0'],
        gravity: 7,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
      // a thin smoke of scorched stone
      fx.stream({
        rate: 18,
        duration: T_DRAG_END - T_DRAG,
        count: 0,
        at: b.tipPos,
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.1, 0.35] },
        life: [0.6, 1.0],
        size: [0.1, 0.18],
        endScale: 2.2,
        color: ['#2A2422', '#3A302C'],
        drag: 1.2,
        gravity: -0.3,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.45,
      });
    }, [], T_DRAG);
    tl.fromTo(bladeA.st, { drag: 0 }, { drag: 1, duration: T_DRAG_END - T_DRAG, ease: 'sine.out', immediateRender: false }, T_DRAG);
    tl.call(() => fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 0.48, offset: 0.1 }), [], 0.5);
    tl.to(groove.fade, { value: 0.55, duration: 0.5, ease: 'power1.in' }, T_DRAG_END);

    // the chain snaps taut: the blade is yanked up into the dark
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.55, rate: 1.25 });
      fx.sfx('clash_crack', { volume: 0.18, rate: 1.4 });
      fx.burst({
        count: 26,
        at: bladeA.tipPos,
        spread: 0.04,
        velocity: { dir: [0.4, 1, 0.1], cone: 0.6, speed: [1.5, 4.5] },
        life: [0.18, 0.4],
        size: [0.014, 0.03],
        color: [HOT, EMBER],
        gravity: 6,
        drag: 2,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3,
      });
    }, [], T_YANK);
    tl.fromTo(bladeA.st, { retract: 0 }, { retract: 1, duration: 0.12, ease: 'power3.in', immediateRender: false }, T_YANK);
    tl.to(bladeA.st, { vis: 0, duration: 0.04 }, T_YANK + 0.06);
    tl.call(() => (bladeA.light = null), [], T_YANK + 0.12);

    /* S2 · Blades of Chaos: two swings bite the stone, whip back, clash in the heart of the X */
    c.shot(T_S2, DREAD, { to: DREAD_B, hold: 0.55 });
    tl.set(groove.mesh, { visible: false }, T_S2);
    tl.set(bladeA.st, { free: 0, retract: 0, th: TH_START, lean: 0 }, T_S2);
    tl.call(() => {
      fx.key({ color: '#7A140C', intensity: 0.65, angle: 0.46, duration: 0.2 });
      fx.pedestalGlow(RED, 1.4, 0.3);
    }, [], T_S2);

    // The blade bites the stone at the bottom of its swing. The contact point is computed from the
    // swing itself (not from the blade transform, which lags one frame behind the timeline).
    const _bp = new THREE.Vector3();
    const _bd = new THREE.Vector3();
    const _bt = new THREE.Vector3();
    const _bc = new THREE.Vector3();
    const bite = (b: Blade, pan: number): void => {
      arcPoint(b, TH_BITE, _bp);
      _bd.subVectors(_bp, b.hand).normalize();
      const k = _bd.y < -0.05 ? _bp.y / -_bd.y : 0;
      _bc.copy(_bp).addScaledVector(_bd, k);
      const y = surfaceY(_bc.x, _bc.z);
      _bt.copy(b.e1).multiplyScalar(-Math.sin(TH_BITE)).addScaledVector(b.e2, Math.cos(TH_BITE));
      _bt.y = 0;
      _bt.normalize();
      const at: [number, number, number] = [_bc.x, y + 0.03, _bc.z];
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

    // Blade A (hand high right): overhead "\" swing that bites the table
    tl.call(() => ignite(bladeA, T_CLASH - T_S2 - 0.01, 0.55), [], T_S2 + 0.01);
    tl.fromTo(bladeA.st, { th: TH_START }, { th: TH_BITE, duration: 0.3, ease: 'power2.in', immediateRender: false }, T_S2 + 0.05);
    tl.call(() => fx.sfx('vfx_slash', { volume: 0.9, pan: 0.35 }), [], T_S2 + 0.25);
    tl.call(() => bite(bladeA, 0.4), [], T_S2 + 0.35);
    // Blade B (hand high left): "/" swing
    tl.call(() => ignite(bladeB, T_CLASH - T_S2 - 0.2, 0.5), [], T_S2 + 0.2);
    tl.fromTo(bladeB.st, { th: TH_START }, { th: TH_BITE, duration: 0.28, ease: 'power2.in', immediateRender: false }, T_S2 + 0.24);
    tl.call(() => fx.sfx('vfx_slash', { volume: 0.9, pan: -0.35, rate: 0.92 }), [], T_S2 + 0.42);
    tl.call(() => bite(bladeB, -0.4), [], T_S2 + 0.52);
    tl.call(() => (bladeA.light = null), [], T_S2 + 0.52);
    // both rip free and whip back into the heart of the X
    c.move(T_CLASH - 0.18, CLASH, 0.22, 'power3.in');
    tl.to(bladeA.st, { th: TH_CLASH, lean: 0.3, duration: 0.18, ease: 'power2.in' }, T_CLASH - 0.18);
    tl.to(bladeB.st, { th: TH_CLASH, lean: -0.3, duration: 0.18, ease: 'power2.in' }, T_CLASH - 0.18);
    tl.call(() => (bladeB.light = null), [], T_CLASH - 0.04);

    // CLASH: the X ignites
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 1 });
      fx.hitStop(0.1, 0.05);
      fx.flash('#FFB27A', 0.1, 0.08);
      fx.shake(0.32);
      fx.fov(-3);
      fx.light(CROSS, { color: ORANGE, intensity: 14, duration: 0.6 });
      fx.burst({ count: 1, at: CROSS, life: 0.2, size: 1.5, endScale: 0.25, color: HOT, shape: 'star', intensity: 4.5, spin: 1.2 });
      fx.burst({ count: 1, at: CROSS, life: 0.26, size: 0.8, endScale: 0.2, color: ORANGE, shape: 'star', intensity: 3, spin: -2 });
      const at = new THREE.Vector3();
      for (const b of blades) {
        b.burn.mesh.visible = true;
        fx.fromTo(b.burn.reach, { value: 0 }, { value: 1, duration: 0.16, ease: 'power3.out' });
        // the X crumbles into embers while the giant rises behind it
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
            gravity: 0.6,
            drag: 1.4,
            shape: 'ember',
            hot: 0.7,
            intensity: 2.8,
            delay: [0.3, 0.85],
          });
        }
      }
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
    }, [], T_CLASH);
    // recoil, then the chains yank the blades back up into the dark
    tl.to(bladeA.st, { th: 0.2, lean: -0.5, duration: 0.12, ease: 'power2.out' }, T_CLASH + 0.01);
    tl.to(bladeB.st, { th: 0.2, lean: 0.5, duration: 0.12, ease: 'power2.out' }, T_CLASH + 0.01);
    tl.to([bladeA.st, bladeB.st], { retract: 1, duration: 0.18, ease: 'power3.in' }, T_CLASH + 0.06);
    tl.to([bladeA.st, bladeB.st], { vis: 0, duration: 0.09, ease: 'power1.in' }, T_CLASH + 0.11);
    tl.call(() => {
      for (const b of blades) b.trail.active = false;
    }, [], T_CLASH + 0.06);
    tl.to([bladeA.trail.opacity, bladeB.trail.opacity], { value: 0, duration: 0.14, ease: 'power1.in' }, T_CLASH + 0.06);
    tl.call(() => {
      for (const b of blades) fx.remove(b.trail.mesh);
    }, [], T_CLASH + 0.26);

    /* ════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════════════════════ */

    /* S3 · Ghost of Sparta: the burning X in front, Kratos rising in the haze behind the empty pedestal */
    c.shot(T_S3, GHOST_A, { to: GHOST_B, hold: T_S4 - T_S3, ease: 'sine.inOut', roll: 0.02, rollTo: -0.01 });
    // the X burns on, cools to crimson and crumbles away
    tl.to([bladeA.burn.cool, bladeB.burn.cool], { value: 0.45, duration: 0.4, ease: 'power1.out' }, T_CLASH + 0.04);
    tl.to([bladeA.burn.cool, bladeB.burn.cool], { value: 1, duration: 0.5, ease: 'power1.in' }, T_S3 + 0.3);
    tl.call(() => {
      for (const b of blades) fx.remove(b.burn.mesh);
    }, [], T_S3 + 0.85);
    tl.call(() => {
      fx.ambience(0.04, 0.3);
      fx.key({ intensity: 0.12, duration: 0.3 });
      fx.post('exposure', 0.8, 0.3);
      fx.haze('#5A0A08', 1.4, 0.8);
      fx.pedestalGlow('#2A0403', 0.3, 0.2);
      fx.sfx('vfx_shadow', { volume: 0.4, rate: 0.7 });
      // a cold light from the haze picks out the figure's ash
      fx.light([0, 4.2, -2.6], { color: '#FFD9C0', intensity: 6, attack: 0.5, duration: 1.4, distance: 8 });
      // embers breathing up around the pedestal
      fx.stream({
        rate: 40,
        duration: 1.2,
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
    }, [], T_S3);
    const giant = c.apparition(T_S3 + 0.04, {
      look: 'spectral',
      colorA: '#D8BBA6',
      colorB: EMBER,
      at: [-0.6, 3.25, -3.9],
      height: 6.2,
      from: 'up',
      feather: 0.3,
      in: 0.62,
      hold: T_SLAM - T_S3 - 0.62,
      out: 0.32,
      rise: 0.3,
      scaleFrom: 0.94,
      intensity: 1.85,
    });
    // ba-dum… ba-dum — the heart of a god, through the pedestal (quickening into the rage)
    const beat = (t: number, strong: number): void => {
      tl.call(() => {
        fx.pedestalGlow(RED, 3 * strong, 0.04);
        fx.sfx('vfx_impact', { volume: 0.32 * strong, rate: 0.5 });
        fx.edgeGlow(RED, 0.12 * strong, 0.05);
      }, [], t);
      tl.call(() => {
        fx.pedestalGlow('#2A0403', 0.3, 0.12);
        fx.edgeGlow(RED, 0, 0.2);
      }, [], t + 0.08);
      tl.to(giant.intensity, { value: 1.85 + 0.5 * strong, duration: 0.04, ease: 'power2.out' }, t);
      tl.to(giant.intensity, { value: 1.85, duration: 0.18, ease: 'power2.in' }, t + 0.05);
    };
    beat(2.3, 0.8);
    beat(2.44, 0.6);
    beat(2.86, 1.0);
    beat(2.98, 0.8);
    beat(3.16, 1.2);

    /* S4 · worm's eye: the rage builds; super-art cut-in on the eyes, which catch fire */
    c.shot(T_S4, WORM_A, { to: WORM_B, hold: T_S5 - T_S4, ease: 'sine.out', roll: 0.07, rollTo: 0.03 });
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.9 });
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.75 });
      fx.post('saturation', 1.1, 0.2);
    }, [], T_S4 + 0.03);
    const band = c.cutIn(T_S4 + 0.03, {
      focus: FACE_FOCUS,
      zoom: 0.15,
      from: 'left',
      y: 0.64,
      height: 0.25,
      slant: 7,
      window: 0.36,
      windowX: 0.36,
      look: 'color',
      label: 'IRA\nSPARTANA',
      sublabel: 'spartan rage',
      labelFont: 'display',
      colorA: '#4A0507',
      colorB: '#E9E2D3',
      in: 0.12,
      hold: 0.25,
      out: 0.1,
      seed: 6,
    });
    {
      // the eyes catch fire: embers composited on the exact eyes of the art (they ride its zoom)
      const glows: HTMLDivElement[] = [];
      const h = band.geom.imgH * 0.034;
      const w = band.geom.imgW * 0.06;
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ex, ey);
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
              background: 'radial-gradient(ellipse at center, #FFF3D6 0%, #FFB36A 20%, rgba(255,72,20,0.9) 45%, rgba(179,18,27,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            band.art,
          ),
        );
      }
      const tOn = T_S4 + 0.2;
      tl.fromTo(glows, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glows, { scale: 1.35, duration: 0.14, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.08);
      tl.call(() => fx.sfx('vfx_flame', { volume: 0.35, rate: 1.3 }), [], tOn);
    }
    // the giant starts to smoulder red
    tl.to(giant.warp, { value: 0.25, duration: 0.4, ease: 'power1.in' }, T_S4);

    /* S5 · SPARTAN RAGE: the room floods red, the slab hammers down, the Ω is branded into the vault */
    c.shot(T_S5, orbit({ target: [0, 1.15, -0.55], yaw: 33, pitch: -5, dist: 3.7, fov: 50 }), { roll: -0.06 });
    const RAGE_RED = new THREE.Color('#FF2A12');
    tl.to(giant.colorA.value, { r: RAGE_RED.r, g: RAGE_RED.g, b: RAGE_RED.b, duration: 0.08, ease: 'power2.out' }, T_S5);
    tl.to(giant.intensity, { value: 2.4, duration: 0.08, ease: 'power2.out' }, T_S5);
    tl.to(giant.warp, { value: 0.7, duration: 0.1, ease: 'power2.out' }, T_S5);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_flame', { volume: 1 });
      fx.flash(RED, 0.14, 0.12);
      fx.haze(RED, 0.8, 1.3);
      fx.post('exposure', 1.05, 0.08);
      fx.post('saturation', 1.25, 0.1);
      fx.post('chroma', 0.01, 0.05);
      fx.key({ color: '#FF3A1E', intensity: 1.4, angle: 0.34, duration: 0.08 });
      fx.ambience(0.2, 0.15);
      fx.fov(5);
      fx.shake(0.3);
      fx.light(core, { color: '#FF2A12', intensity: 10, duration: 0.45 });
      // rage streaks tearing out of the dark
      fx.burst({
        count: 110,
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
      // the falling slab is wreathed in fire: a broad comet wake streaming off above it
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
    }, [], T_S5);
    reveal(ctx, tl, T_S5);
    enterFrom(ctx, tl, T_S5, { offset: [0, 2.6, 0.3], rot: [-0.4, 0, 0.1], duration: T_SLAM - T_S5, ease: 'power4.in' });

    // SLAM
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.8 });
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.8, delay: 0.05 });
      fx.hitStop(0.08, 0.04);
      fx.shake(0.65);
      fx.fov(6);
      fx.flash('#FFC9A0', 0.15, 0.1);
      fx.post('chroma', 0, 0.4);
      fx.shockwave(ground, { color: FIRE, radius: 4.2, duration: 0.6, facing: 'y', intensity: 3.2 });
      fx.crack(ground, { color: '#FF3A12', radius: 1.25, duration: 1.4, intensity: 3.6, scale: 3.4 });
      fx.light(core, { color: FIRE, intensity: 14, duration: 0.7, distance: 6 });
      fx.light(floorC, { color: '#FF3A12', intensity: 9, duration: 1.0, distance: 7 });
      slab.pulse(3, 0.6);
      omega.mesh.visible = true;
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
        count: 160,
        at: core,
        spread: 0.6,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 6] },
        life: [0.7, 1.15],
        size: [0.035, 0.075],
        color: ASH_TONES,
        gravity: 0.6,
        drag: 2.5,
        shape: 'shard',
        solid: false,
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
      // flames lick up off the branded glyph as the fire runs along it
      fx.burst({
        count: 70,
        at: floorC,
        ring: { radius: [OMEGA_R - 0.08, OMEGA_R + 0.08], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.8, 2.0] },
        life: [0.35, 0.65],
        size: [0.16, 0.3],
        endScale: 0.3,
        color: FLAME_TONES,
        gravity: -1.5,
        drag: 1.6,
        shape: 'smoke',
        intensity: [1.3, 1.8],
        delay: [0.04, 0.4],
      });
      fx.stream({
        rate: 70,
        duration: 0.75,
        count: 0,
        at: floorC,
        ring: { radius: [OMEGA_R - 0.1, OMEGA_R + 0.1], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.6, 1.6] },
        life: [0.6, 1.1],
        size: [0.02, 0.04],
        color: [EMBER, FIRE, HOT],
        gravity: -0.7,
        drag: 0.9,
        shape: 'ember',
        hot: 0.7,
        intensity: 2.8,
      });
    }, [], T_SLAM);
    squash(ctx, tl, T_SLAM, 0.15, 0.34);
    c.tableQuake(T_SLAM, { height: 0.3, tilt: 0.13, duration: 0.6, stagger: 0.03 });
    tl.fromTo(omega.reveal, { value: 0 }, { value: 1, duration: 0.42, ease: 'power2.out', immediateRender: false }, T_SLAM);
    tl.to(omega.heat, { value: 0.55, duration: 0.6, ease: 'power1.in' }, T_SLAM + 0.4);
    // the giant burns away in the blast
    tl.to(giant.glitch, { value: 0.8, duration: 0.12, ease: 'power2.out' }, T_SLAM);
    c.ramp(T_SLAM + 0.03, 0.3, { in: 0.05, hold: 0.3, out: 0.25 });
    // flames flare up on both flanks of the slab (never behind it, so the slab never hides them)
    tl.call(() => {
      for (const sx of [-1, 1]) {
        fx.burst({
          count: 22,
          at: [sx * 1.05, 0.4, -0.85],
          spread: [0.4, 0.06, 0.3],
          velocity: { dir: [sx * 0.18, 1, 0], cone: 0.22, speed: [3, 5.5] },
          life: [0.28, 0.48],
          size: [0.2, 0.36],
          endScale: 0.3,
          color: [GLOW_RED, FIRE, ORANGE],
          gravity: -2,
          drag: 1.6,
          shape: 'smoke',
          stretch: 0.12,
          intensity: [1.2, 1.6],
        });
      }
      fx.post('exposure', 1, 0.3);
    }, [], T_SLAM + 0.05);
    rattle(ctx, tl, T_SLAM + 0.15, 0.015, 0.22, 6);
    // the camera cranes up and over: the Ω around the pedestal
    c.move(T_CRANE, SHOT.crane({ yaw: 14, pitch: 70, dist: 6.6, fov: 46 }), T_S6 - T_CRANE, 'power2.inOut');
    c.roll(T_CRANE, 0, 0.4);
    tl.call(() => {
      fx.key({ color: '#FFB08A', intensity: 0.8, angle: 0.3, duration: 0.4 });
      fx.ambience(0.16, 0.4);
      fx.post('saturation', 1.08, 0.4);
    }, [], T_CRANE + 0.1);

    /* ════ III · HERO FRAME ═════════════════════════════════════════════════════════════════════════ */

    /* S6 · the Leviathan: thrown in, it bites the rim and frost puts out the Greek fire */
    c.shot(T_S6, orbit({ target: [0.2, 0.92, -0.45], yaw: -24, pitch: 11, dist: 4.5, fov: 44 }), {
      to: orbit({ target: [0.25, 0.95, -0.45], yaw: -20, pitch: 10, dist: 4.2, fov: 43 }),
      hold: T_CATCH - T_S6,
    });
    tl.call(() => {
      fx.key({ color: '#FFD8B8', intensity: 0.75, angle: 0.28, duration: 0.2 });
      fx.ambience(0.2, 0.3);
      fx.haze('#3A1612', 0.45, 0.4);
      fx.post('saturation', 1.0, 0.3);
    }, [], T_S6);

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
        solid: 'glass',
        spin: [-8, 8],
        intensity: 2.2,
      });
    };
    const T_THROW = T_THUNK - 0.17;
    tl.call(() => {
      axeSt.phase = 1;
      axe.position.copy(AXE_P0);
      axe.rotation.z = AXE_SPIN_IN;
      axe.visible = true;
      stopAxeTrail = fx.trail(axe, { color: ICE, width: 0.12, length: 14, intensity: 1.6 });
      axeLight = fx.light(AXE_P0, { color: ICE, intensity: 6, attack: 0.04, duration: 0.3, distance: 4 });
      frostWake(0.17);
      fx.sfx('card_whoosh', { volume: 0.8, pan: 0.6, rate: 0.9 });
    }, [], T_THROW);
    tl.fromTo(axeSt, { u: 0, spin: AXE_SPIN_IN }, { u: 1, spin: AXE_SPIN_END, duration: 0.17, ease: 'none', immediateRender: false }, T_THROW);
    tl.to(leviathan.halo.opacity, { value: 0.55, duration: 0.06 }, T_THROW);

    // THUNK: the blade bites the pedestal rim; frost races across the burning Ω
    tl.call(() => {
      stopAxeTrail?.(0.12);
      stopAxeTrail = null;
      axeLight = null;
      fx.sfx('clash_crack', { volume: 0.55, pan: 0.3, rate: 0.7 });
      fx.sfx('vfx_frost', { volume: 0.9, pan: 0.3 });
      fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.7, delay: 0.08 });
      fx.shake(0.18);
      fx.light(AXE_BITE, { color: ICE, intensity: 9, duration: 0.6, distance: 5 });
      fx.crack(AXE_BITE_FLAT, { color: '#7CC4FF', radius: 0.42, duration: 0.8, intensity: 2.4, scale: 2.2 });
      fx.shockwave(AXE_BITE_FLAT, { color: ICE, radius: 0.85, duration: 0.3, facing: 'y', intensity: 1.5 });
      fx.shockwave(floorC, { color: ICE, radius: 2.4, duration: 0.5, facing: 'y', intensity: 1.0, thickness: 0.03 });
      fx.key({ color: '#CFE4FF', intensity: 0.85, duration: 0.06 });
      fx.pedestalGlow(ICE, 1.6, 0.06);
      fx.haze('#5A86A8', 0.35, 0.5);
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
        solid: 'glass',
        spin: [-10, 10],
        intensity: 2.2,
      });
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
      // steam hissing off the glyph where the frost puts the fire out (front-right first, then all round)
      const at = new THREE.Vector3();
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU;
        at.set(floorC.x + Math.cos(a) * OMEGA_R, 0.08, floorC.z + Math.sin(a) * OMEGA_R);
        const d = Math.hypot(at.x - AXE_BITE.x, at.z - AXE_BITE.z);
        fx.burst({
          count: 3,
          at,
          spread: 0.12,
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.25, 0.6] },
          life: [0.6, 0.95],
          size: [0.18, 0.32],
          endScale: 2.4,
          color: ['#D8E6EE', '#B3C9D6'],
          drag: 1.4,
          gravity: -0.3,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.4,
          delay: d * 0.14,
        });
      }
    }, [], T_THUNK);
    tl.fromTo(omega.frost, { value: 0 }, { value: 0.62, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_THUNK);
    tl.fromTo(axeSt, { quiver: 0.07 }, { quiver: 0, duration: 0.07, ease: 'power2.out', immediateRender: false }, T_THUNK);
    tl.fromTo(leviathan.halo.opacity, { value: 1 }, { value: 0.3, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_THUNK);
    tl.to(slab.body.rotation, { z: -0.016, duration: 0.035, ease: 'power2.out' }, T_THUNK);
    tl.to(slab.body.rotation, { z: 0, duration: 0.26, ease: 'elastic.out(1, 0.35)' }, T_THUNK + 0.035);
    // the call: the axe tugs in the stone, frost flaring…
    tl.to(axeSt, { quiver: 0.1, duration: 0.04, ease: 'power2.out' }, T_RECALL - 0.05);
    tl.to(leviathan.halo.opacity, { value: 0.75, duration: 0.05 }, T_RECALL - 0.05);
    // …RECALL: it rips free and spins back to the unseen hand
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
    }, [], T_RECALL);
    tl.to(axeSt, { quiver: 0, duration: 0.05 }, T_RECALL);
    tl.fromTo(
      axeSt,
      { r: 0, spin: AXE_SPIN_END },
      { r: 1, spin: AXE_SPIN_END - 2 * TAU, duration: T_CATCH - T_RECALL, ease: 'power2.in', immediateRender: false },
      T_RECALL,
    );

    /* S7 · *THUD* — the catch; the hero frame */
    c.shot(T_CATCH, SHOT.hero({ yaw: 7, pitch: -9, dist: 3.9, fov: 46 }), { to: SHOT.mythic(), hold: T_SETTLE - T_CATCH + 0.15, ease: 'power2.inOut' });
    tl.call(() => {
      axeSt.phase = 2;
      axe.visible = false;
      stopAxeTrail?.(0.1);
      stopAxeTrail = null;
      axeLight = null;
      fx.sfx('card_place', { volume: 0.8, pan: 0.85, rate: 0.78 });
      fx.shake(0.1);
      fx.pedestalGlow(RED, 1.2, 0.3);
      // the last embers and the first frost drift up together
      fx.burst({
        count: 40,
        at: [ctx.pedestalTop.x, 0.9, ctx.pedestalTop.z + 0.2],
        spread: [1.6, 0.6, 0.8],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.15, 0.5] },
        life: [1.0, 1.4],
        size: [0.018, 0.035],
        color: [EMBER, FIRE],
        gravity: -0.3,
        drag: 0.8,
        shape: 'ember',
        hot: 0.6,
        intensity: 2.4,
      });
      fx.burst({
        count: 36,
        at: [ctx.pedestalTop.x, 1.4, ctx.pedestalTop.z + 0.2],
        spread: [1.8, 0.9, 0.8],
        velocity: { dir: [0, -1, 0], cone: 0.8, speed: [0.05, 0.2] },
        life: [1.0, 1.4],
        size: [0.014, 0.03],
        color: ICE_TONES,
        drag: 0.6,
        shape: 'star',
        spin: [-2, 2],
        intensity: 1.8,
      });
    }, [], T_CATCH);
    c.lightsUp(T_CATCH, { ambience: 0.26, exposure: 0.95, key: 1.0, duration: 0.15 });
    tl.call(() => fx.haze('#2A1A18', 0.3, 0.5), [], T_CATCH);
    c.heroFrame(T_HERO);
    tl.to(omega.opacity, { value: 0, duration: 0.5, ease: 'power1.in' }, T_HERO + 0.25);
    tl.set(omega.mesh, { visible: false }, T_HERO + 0.76);
    c.caption(T_HERO + 0.2, { speaker: 'Kratos', line: 'Ragazzo.', original: 'BOY.', cps: 30, hold: 0.55 });

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.06 }, '>');
  },
};

export default spartanRage;
