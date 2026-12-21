import * as THREE from 'three/webgpu';
import { BORE, Iris } from './Iris';
import { boundDraw, instanceBoxes } from './drawBounds';
import { Fn, attribute, clamp, luminance, mix, positionGeometry, positionPrevious, pow, renderGroup, uniformArray, varying, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PANEL_TOP, PEDESTAL, SLAB, SLOT_WELL, registerPosition } from './layout';
import { blasted, blued, brass, collarBrass, graphite, studio, well, type Lens } from '../ui/instruments/finishes';
import { Assembly, arc, clipped, disc, finish, lieDown, loft, rounded, screw, type Section } from '../ui/instruments/machining';

/**
 * The table's moving hardware, cut with the instruments' workshop (`ui/instruments/machining.ts`) and finished like
 * them (`finishes.ts`): the docks the slabs lie in, and the stage of the pedestal.
 *
 * A dock, from the deck inwards:
 *  - the **collar**: a turned brass frame standing proud of the cream deck, one spring-loaded instance per well;
 *  - the **ring**: a light guide all round the mouth, the state of the slot at a glance and the seam of light a
 *    docked slab is framed by;
 *  - the **throat**: the blasted wall that steps down to the circuit glass;
 *  - four **jaws**: corner brackets that rise out of the floor and hold the slab's corners once it has landed.
 *
 * The rings of all the wells are one mesh and the jaws another: each vertex knows its well (`slot`), and what
 * differs from well to well (the ring's light, how far the jaws are up) is read from an array in the shader.
 */

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

// one copy of the numbers for the whole frame: the uniforms of an object that stands still are not sent again
const numbers = (a: THREE.Vector4[]): { element(i: THREE.Node): V4 } =>
  (uniformArray(a, 'vec4') as unknown as { setGroup(g: unknown): { element(i: THREE.Node): V4 } }).setGroup(renderGroup);

/** Marks every vertex of `g` with `value` under `name` (which well it belongs to, which jaw of the four it is). */
function tag(g: THREE.BufferGeometry, name: string, value: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  g.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(n).fill(value), 1));
  return g;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('tableParts: parts of one mesh must share their attributes');
  return g;
}

/* ── the docks ───────────────────────────────────────────────────────── */

/** World height of the collar's origin (the deck's top, a hair over it). */
export const COLLAR_Y = PANEL_TOP + 0.002;

/**
 * The collar's section, from its foot on the deck: a low step, a cove, the raised ring with its rounded shoulder,
 * the bevel into the mouth and the wall that goes down into the well.
 */
const COLLAR: Section = [
  [0.058, -0.004, 0.35],
  [0.058, 0.003, 0.7],
  ...arc(0.053, 0.003, 0.005, 0, 90, 3),
  [0.042, 0.008, 0.75],
  [0.039, 0.011, 0.55],
  [0.037, 0.019, 0.9],
  ...arc(0.033, 0.019, 0.004, 0, 90, 3),
  [0.012, 0.023, 1],
  [0.003, 0.016, 0.85],
  [0.003, -0.009, 0.3],
];
/** The light guide round the mouth: a low dome, brightest along its crown (world heights). */
const RING: Section = [
  [0.002, 0.043, 0.12],
  [0, 0.0475, 0.45],
  [-0.003, 0.0496, 0.85],
  [-0.008, 0.0504, 1],
  [-0.013, 0.0496, 0.85],
  [-0.016, 0.0475, 0.45],
  [-0.017, 0.043, 0.12],
];
/** The throat: a narrow land beside the ring, the bevel, the wall, the foot that meets the glass. */
const THROAT: Section = [
  [-0.0155, 0.0478, 0.75],
  [-0.021, 0.0478, 0.8],
  [-0.025, 0.043, 0.55],
  [-0.025, 0.036, 0.3],
  [-0.031, 0.0335, 0.12],
];

/** A jaw: the two arms of a corner bracket, this long and this thick, a hair clear of the slab. */
const JAW = { arm: 0.125, thick: 0.026, clear: 0.004, foot: 0.02, top: 0.104 } as const;
/** How far a jaw sinks when it lets go: its top ends under the chassis' face. */
const JAW_TRAVEL = 0.08;
/** One jaw after the other: each starts this much of the way later, and takes this much of it. */
const JAW_STAGGER = 0.14;
const JAW_SPAN = 1 - 3 * JAW_STAGGER;
/** Seconds for the four to come up, and to go down. */
const JAW_UP = 0.3;
const JAW_DOWN = 0.22;
const MOUTH_R = SLOT_WELL.R;

/** Four captive screws and their bosses share the spring travel of the collar. The centres
 * lie on the middle land, clear of the jaws even at their highest point. */
function collarParts(w: number, h: number): { frame: THREE.BufferGeometry; pins: THREE.BufferGeometry } {
  const castings = [lieDown(loft(rounded(w, h, MOUTH_R), COLLAR, { segs: 7 }))];
  const pins: THREE.BufferGeometry[] = [];
  const offset = MOUTH_R - (MOUTH_R + 0.023) * Math.SQRT1_2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (w / 2 - offset);
      const z = sz * (h / 2 - offset);
      const { head, seat } = screw(0.026, sx * 0.32 + sz * 0.53, 12);
      const boss = loft(disc(0.049), [[0.003, 0.008, 0.44], [0, 0.025, 0.97], [-0.007, 0.027, 1], [-0.024, 0.027, 0.52]],
        { segs: 3, brush: 'along' });
      castings.push(lieDown(boss).translate(x, 0, z), lieDown(seat).translate(x, 0.026, z));
      pins.push(lieDown(head).translate(x, 0.026, z));
    }
  }
  return { frame: merged(castings), pins: merged(pins) };
}

interface RingState {
  color: THREE.Color;
  want: THREE.Color;
  level: number;
  base: number;
  pulse: number;
}

interface JawState {
  want: number;
  at: number;
  wait: number;
}

export class WellHardware {
  readonly group = new THREE.Group();
  readonly lips: THREE.Object3D[];
  private readonly collars: THREE.InstancedMesh;
  /** The room's accent level: the rings dim with it. */
  ambient = 1;
  private readonly light: THREE.Vector4[];
  private readonly rise: THREE.Vector4[];
  private readonly rings: RingState[];
  private readonly jaws: JawState[];
  private readonly jawMesh: THREE.Mesh;

  /** `centres`: the middle of every well, in the order their numbers are given in. */
  constructor(centres: readonly THREE.Vector3[]) {
    const W = SLOT_WELL.W;
    const H = SLOT_WELL.H;
    this.group.name = 'wells';
    this.group.matrixAutoUpdate = false;
    this.light = centres.map(() => new THREE.Vector4());
    this.rise = centres.map(() => new THREE.Vector4());
    this.rings = centres.map(() => ({ color: new THREE.Color('#6B5A44'), want: new THREE.Color('#6B5A44'), level: 0.1, base: 0.1, pulse: 0 }));
    this.jaws = centres.map(() => ({ want: 0, at: 0, wait: 0 }));

    const { frame, pins } = collarParts(W, H);
    this.collars = new THREE.InstancedMesh(frame, collarBrass(), centres.length);
    this.collars.name = 'well-collars';
    this.collars.matrixAutoUpdate = false;
    this.collars.receiveShadow = true;
    this.lips = centres.map(({ x, z }, i) => {
      const lip = new THREE.Object3D();
      lip.position.set(x, COLLAR_Y, z);
      lip.updateMatrix();
      this.collars.setMatrixAt(i, lip.matrix);
      return lip;
    });
    this.collars.computeBoundingSphere();
    this.collars.boundingSphere!.radius += 0.1; // allow for hover overshoot and impact
    const heads = new THREE.InstancedMesh(pins, blued(), centres.length);
    heads.instanceMatrix = this.collars.instanceMatrix;
    heads.boundingSphere = this.collars.boundingSphere;
    heads.receiveShadow = true;
    heads.matrixAutoUpdate = false;
    heads.name = 'well-pins';
    // A close view of the iris fits inside the gap between the two panels.
    // Leave room for the collar's hover stretch and the lip's landing bounce.
    const banks = instanceBoxes(this.collars, centres.length / 2);
    for (const box of banks) box.expandByScalar(0.12);
    boundDraw(this.collars, banks);
    boundDraw(heads, banks);
    this.group.add(this.collars, heads);

    const mouth = rounded(W - 0.002, H - 0.002, MOUTH_R - 0.001);
    const throats: THREE.BufferGeometry[] = [];
    const rings: THREE.BufferGeometry[] = [];
    const jaws: THREE.BufferGeometry[] = [];
    const { arm, thick, clear, foot, top } = JAW;
    const bar: Section = [
      [0, foot, 0.2],
      [0, top - 0.009, 0.92],
      [-0.0045, top - 0.0015, 1],
      [-0.0075, top, 1],
    ];
    centres.forEach((c, i) => {
      throats.push(lieDown(loft(mouth, THROAT, { segs: 6 })).translate(c.x, 0, c.z));
      rings.push(tag(lieDown(loft(mouth, RING, { segs: 6 })), 'slot', i).translate(c.x, 0, c.z));
      // The index on the inner shoulder repeats the state of this exact light guide.
      // Share its shader and uniform so the two cannot disagree during a rapid change.
      const rx = registerPosition(c.x < 0 ? 0 : 1, i % 7);
      const cup = loft(disc(0.031), [[0, 0, 0.3], [0, 0.004], [-0.005, 0.008], [-0.012, 0.005, 0.2]], { segs: 2 });
      const lens = loft(disc(0.021), [[0, 0.004, 0.18], [-0.003, 0.009, 0.88], [-0.01, 0.011, 1]],
        { segs: 2, cap: true });
      throats.push(lieDown(cup).translate(rx.x, PANEL_TOP, rx.z));
      rings.push(tag(lieDown(lens), 'slot', i).translate(rx.x, PANEL_TOP, rx.z));
      // round the slab: back left, back right, front right, front left
      const corners: [number, number][] = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      corners.forEach(([sx, sz], order) => {
        // the bracket's outer corner, and its two arms along the slab's edges
        const ox = SLAB.W / 2 + clear + thick;
        const oz = SLAB.H / 2 + clear + thick;
        const heel = 0.016; // the bracket follows the rounded inside of the new seat
        const along = lieDown(loft(rounded(arm - heel, thick, 0.007), bar, { cap: true, segs: 2 })).translate(c.x + sx * (ox - (arm + heel) / 2), 0, c.z + sz * (oz - thick / 2));
        const across = lieDown(loft(rounded(thick, arm - heel, 0.007), bar, { cap: true, segs: 2 })).translate(c.x + sx * (ox - thick / 2), 0, c.z + sz * (oz - (arm + heel) / 2));
        for (const g of [along, across]) jaws.push(tag(tag(g, 'slot', i), 'order', order));
      });
    });

    const throat = new THREE.Mesh(merged(throats), blasted());
    throat.receiveShadow = true;
    throat.matrixAutoUpdate = false;
    throat.name = 'well-throats';

    const ring = new THREE.Mesh(merged(rings), this.ringMaterial());
    ring.matrixAutoUpdate = false;
    ring.name = 'well-rings';

    const jaw = new THREE.Mesh(merged(jaws), this.jawMaterial());
    jaw.receiveShadow = true;
    jaw.matrixAutoUpdate = false;
    // The full stroke in the shader is shorter than the above allowance.
    // The register lenses also fall inside the envelope of their own bank.
    boundDraw(jaw, banks);
    boundDraw(ring, banks);
    boundDraw(throat, banks);
    jaw.name = 'well-jaws';
    this.jawMesh = jaw;

    this.group.add(throat, ring, jaw);
  }

  /** Frosted acrylic over the LEDs of each well: unlit, a smoked rod; lit, its crown burns towards white. */
  private ringMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.3 });
    const light = varying(numbers(this.light).element(attribute('slot', 'float').toInt())).xyz as unknown as V3;
    const near = clamp(attribute<'float'>('ao', 'float'), 0, 1) as unknown as F;
    const core = pow(near, 4);
    const hot = mix(light, vec3(luminance(light)).mul(vec3(1, 0.95, 0.88)), 0.34);
    m.colorNode = vec3(0.016, 0.015, 0.014).add(light.mul(0.03));
    m.emissiveNode = mix(light.mul(near.mul(0.75).add(0.06)), hot.mul(1.15), core);
    m.name = 'well-ring';
    return studio(m, 0.7);
  }

  /** The jaws' brass: each jaw stands as far out of the floor as its well's grip says, one after the other. */
  private jawMaterial(): THREE.MeshStandardNodeMaterial {
    const m = brass.fresh();
    const grip = numbers(this.rise).element(attribute('slot', 'float').toInt());
    const order = attribute<'float'>('order', 'float') as unknown as F;
    const surface = (at: F) => {
      const q = clamp(at.sub(order.mul(JAW_STAGGER)).div(JAW_SPAN), 0, 1).sub(1);
      // The jaw overshoots, then settles on its mark.
      const offset = q.mul(q).mul(q.mul(2.6).add(1.6)).mul(JAW_TRAVEL);
      return positionGeometry.add(vec3(0, offset, 0));
    };
    m.positionNode = Fn(() => {
      positionPrevious.assign(surface(grip.y));
      return surface(grip.x);
    })();
    m.name = 'well-jaw';
    return m;
  }

  /** The resting light of well `i`'s ring; `pulse` (rad/s) makes it breathe. */
  ring(i: number, hex: string, level: number, pulse = 0): void {
    const r = this.rings[i];
    if (!r) return;
    r.want.set(hex);
    r.base = level;
    r.pulse = pulse;
  }

  /** A flash of well `i`'s ring (in `hex`, if given) that decays back to its resting light. */
  flash(i: number, peak: number, hex?: string): void {
    const r = this.rings[i];
    if (!r) return;
    if (hex) r.color.set(hex);
    r.level = Math.max(r.level, peak);
  }

  /** The jaws of well `i` come up and hold (after `delay` seconds), or let go. */
  grip(i: number, on: boolean, delay = 0): void {
    const j = this.jaws[i];
    if (!j) return;
    j.want = on ? 1 : 0;
    j.wait = on ? delay : 0;
  }

  /** True while the jaws of well `i` are asked to hold. */
  holds(i: number): boolean {
    return this.jaws[i]?.want === 1;
  }

  update(dt: number, t: number, calm: boolean): void {
    const follow = 1 - Math.exp(-10 * dt);
    const decay = 1 - Math.exp(-4.2 * dt);
    const tint = 1 - Math.exp(-14 * dt);
    let frequency = 0;
    let wave = 1;
    let raised = false;
    for (let i = 0; i < this.rings.length; i++) {
      const lip = this.lips[i]!;
      const elements = lip.matrix.elements;
      if (lip.position.y !== elements[13] || lip.scale.x !== elements[0] || lip.scale.z !== elements[10]) {
        lip.updateMatrix();
        this.collars.setMatrixAt(i, lip.matrix);
        this.collars.instanceMatrix.needsUpdate = true;
      }
      const r = this.rings[i]!;
      r.color.lerp(r.want, tint);
      r.level += (r.base - r.level) * (r.level > r.base ? decay : follow);
      const pulse = r.pulse > 0 && !calm;
      if (pulse && frequency !== r.pulse) {
        frequency = r.pulse;
        wave = 0.72 + 0.28 * Math.sin(t * frequency);
      }
      const v = r.level * (pulse ? wave : 1) * this.ambient;
      this.light[i]!.set(r.color.r * v, r.color.g * v, r.color.b * v, 0);

      const j = this.jaws[i]!;
      const previous = j.at;
      if (j.wait > 0) j.wait -= dt;
      else if (j.at !== j.want) {
        const step = j.want > j.at ? dt / JAW_UP : -dt / JAW_DOWN;
        j.at = THREE.MathUtils.clamp(j.at + step, 0, 1);
        if (calm) j.at = j.want;
      }
      this.rise[i]!.set(j.at, calm ? j.at : previous, 0, 0);
      if (j.at > 0) raised = true;
    }
    // At rest even the crown (0.024) is below the chassis (0.03). Keep the mesh in
    // the initial shader warm-up, then skip the 56 concealed brackets until a landing.
    this.jawMesh.visible = raised;
  }
}

/* ── the pedestal's stage ────────────────────────────────────────────── */

/** Eight open, stationary brass pointers on saddle clamps cantilever over the
 * rotating scale (teeth at 0.235). All measurements are relative to the centre of the pedestal. */
export function dialMounts(parent: THREE.Object3D): void {
  const parts = new Assembly(true);
  const turned = { segs: 28, brush: 'along' } as const;
  parts.add(loft(disc(1.405), [
    [0, 0.054, 0.25], [-0.003, 0.074, 0.86], [-0.012, 0.081], [-0.02, 0.081], [-0.025, 0.073, 0.4],
  ], turned), brass());
  parts.add(loft(disc(1.296), [
    [0, 0.142, 0.2], [-0.009, 0.155, 0.82], [-0.024, 0.156], [-0.04, 0.156, 0.76],
    [-0.082, 0.156, 0.53], [-0.104, 0.156, 0.2], [-0.112, 0.146, 0.1],
  ], turned), graphite());
  const bolts: [number, number][] = [];
  const pins: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const b = a + Math.PI / 8;
    const x = Math.cos(a) * 1.362, y = Math.sin(a) * 1.362;
    // The leg stands outside the moving teeth. A short lower land carries the tip
    // of the bridge, with 0.012 of air under it for the highest part of the gear.
    parts.add(loft(clipped(0.17, 0.151, 0.017, 0.005), [
      [0, 0.04, 0.28], [0, 0.149, 0.8], [-0.008, 0.163], [-0.012, 0.169, 0.58],
      [-0.012, 0.233, 0.7], [-0.004, 0.244], [-0.004, 0.265], [-0.011, 0.273],
    ], { cap: true, segs: 2 }), brass(), x, y, 0, a);
    bolts.push([x, y]);
    pins.push([Math.cos(b) * 1.362, Math.sin(b) * 1.362]);
    const px = Math.cos(a) * 1.252, py = Math.sin(a) * 1.252;
    parts.add(loft(clipped(0.098, 0.075, 0.016, 0.003), [
      [0, 0.154, 0.23], [-0.009, 0.178, 0.75], [-0.009, 0.219, 0.59], [0, 0.247, 0.31],
    ], { cap: true, segs: 1 }), graphite(), px, py, 0, a);
    const needle = loft([
      { x: -0.281, y: 0, r: 0.0035 }, { x: -0.06, y: -0.06, r: 0.008 }, { x: -0.06, y: 0.06, r: 0.008 },
    ], [
      [0, 0.247, 0.32], [0, 0.265, 0.8], [-0.006, 0.272], [-0.015, 0.272],
      [-0.019, 0.268, 0.91], [-0.019, 0.248, 0.31],
    ], { segs: 3, brush: 'along' });
    parts.add(needle, brass(), x, y, 0, a);
    // An enamel witness line on the stationary foot midway between successive pointers.
    parts.add(loft(rounded(0.052, 0.013, 0.005), [[0, 0.155], [-0.003, 0.16]],
      { segs: 2, cap: true }), brass(), Math.cos(b) * 1.235, Math.sin(b) * 1.235, 0, b);
  }
  parts.screws(bolts, 0.033, graphite(), blued(), 0.273, 24);
  parts.screws(pins, 0.014, brass(), blued(), 0.081, 24);
  for (const mesh of parts.into(parent, false)) mesh.matrixAutoUpdate = false;
}

/** Radius of the stage: it comes up through the drum's bezel. */
const STAGE_R = 0.9;
/** How far it stands out of the drum while a slab is offered on it. */
const STAGE_UP = 0.085;

/**
 * The top of the pedestal's drum is a stage on a piston: it rises while a slab floats over it waiting to be placed,
 * kicks when the slab is sent to its slot (or thrown away), and drops back on its stop. What shows of its sleeve
 * when it is up is lit from inside the drum, in the colour of the pedestal's channel. Three turned emitters stand on
 * it round the slab, their tips burning in the same light: what holds the slab in the air.
 */
export class DialStage {
  readonly group = new THREE.Group();
  private readonly sleeve: Lens;
  private readonly iris: Iris;
  private y = 0;
  private v = 0;
  private target = 0;

  /** `face`: the dial's face (it rides the stage); `tips`: the light the emitters' tips are made of. */
  constructor(face: THREE.Mesh, tips: THREE.Material) {
    this.group.name = 'pedestal-stage';
    this.group.position.y = PEDESTAL.discTopY;
    face.position.y = 0.0018;
    this.group.add(face);
    this.iris = new Iris(this.group);

    this.sleeve = well('#8C8F94', 1);
    const sleeve = new THREE.Mesh(
      lieDown(
        loft(
          disc(STAGE_R),
          [
            [0, -0.24, 1],
            [0, -0.12, 0.78],
            [0, -0.05, 0.4],
            [0, -0.012, 0.1],
            [0, -0.002, 0.02],
          ],
          { segs: 24 },
        ),
      ),
      this.sleeve.material,
    );
    this.group.add(sleeve);

    // a half-round of brass round the face, and the three emitters
    const r = 0.017;
    const rim = arc(-r, 0, r, 0, 180, 8, 1, 0.012 / r);
    rim[0]![2] = 0.45;
    rim[8]![2] = 0.45;
    const brassParts: THREE.BufferGeometry[] = [lieDown(loft(disc(STAGE_R), rim, { segs: 24, brush: 'along' }))];
    // Machine the two mouths in register with the slot on the dial print. At macro distance
    // the bevels catch the sweep of the lamp while the occluded floor remains dark.
    const pockets = [lieDown(loft(disc(BORE + 0.008), [
      [0, 0.011, 0.36], [-0.012, 0.009, 0.51], [-0.013, -0.009, 0.04],
    ], { segs: 22, brush: 'along' }))];
    for (const sign of [-1, 1]) {
      const x = sign * 0.422;
      const opening = rounded(0.354, 0.078, 0.013);
      const lip = loft(opening, [
        [0, 0.0015, 0.18], [-0.003, 0.0048, 0.68], [-0.006, 0.0048, 0.55], [-0.011, 0.0025, 0.16],
      ], { segs: 4, brush: 'along' });
      brassParts.push(lieDown(lip).translate(x, 0, 0));
      const inner = loft(opening, [
        [-0.01, 0.0032, 0.36], [-0.014, 0.0029, 0.12], [-0.02, 0.0028, 0.03],
      ], { segs: 4, cap: true });
      pockets.push(lieDown(inner).translate(x, 0, 0));
      brassParts.push(lieDown(loft(disc(0.009), [
        [0, 0.0027, 0.18], [-0.002, 0.0048, 0.58], [-0.004, 0.0048, 0.38],
      ], { segs: 3, cap: true })).translate(sign * 0.57, 0, 0));
    }
    // The brass collar hides the pivots of the eight blades. A blackened groove between the
    // shoulders separates the fixed wheel from the glass beneath.
    const irisRing = loft(disc(0.258), [
      [0, 0.001, 0.24], [-0.001, 0.011, 0.58], [-0.004, 0.018, 0.93], [-0.009, 0.021],
      [-0.013, 0.021, 0.62], [-0.015, 0.018, 0.3], [-0.019, 0.021, 0.77], [-0.043, 0.021],
      [-0.048, 0.016, 0.85], [-0.05, 0.009, 0.31],
    ], { segs: 22, brush: 'along' });
    brassParts.push(lieDown(irisRing));
    const heads: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const x = Math.cos(a) * 0.227, z = Math.sin(a) * 0.227;
      const { seat, head } = screw(0.0086, i * 0.39, 12);
      pockets.push(lieDown(seat).translate(x, 0.021, z));
      heads.push(lieDown(head).translate(x, 0.021, z));
    }
    this.group.add(new THREE.Mesh(merged(pockets), blasted()), new THREE.Mesh(merged(heads), blued()));
    const tipParts: THREE.BufferGeometry[] = [];
    const turned = [
      [0.041, 0],
      [0.041, 0.006],
      [0.035, 0.01],
      [0.031, 0.01],
      [0.031, 0.021],
      [0.024, 0.028],
      [0.024, 0.038],
      [0.029, 0.042],
      [0.029, 0.05],
      [0.021, 0.055],
      // Finish on the inner lip, just inside the bulb. Closing a lathe on
      // the axis would collapse one triangle in every radial segment.
      [0.015, 0.055],
    ].map(([u, v]) => new THREE.Vector2(u, v));
    for (let i = 0; i < 3; i++) {
      // one behind the slab, two in front of it at its sides
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      const x = Math.cos(a) * 0.64;
      const z = Math.sin(a) * 0.64;
      brassParts.push(finish(new THREE.LatheGeometry(turned, 20)).translate(x, 0.001, z));
      tipParts.push(new THREE.SphereGeometry(0.017, 16, 10).scale(1, 1.48, 1).translate(x, 0.061, z));
    }
    const hardware = new THREE.Mesh(merged(brassParts), brass());
    hardware.castShadow = hardware.receiveShadow = true;
    this.group.add(hardware, new THREE.Mesh(merged(tipParts), tips));
    // The piston moves the whole stage, never the individual pieces.
    for (const piece of this.group.children) {
      piece.updateMatrix();
      piece.matrixAutoUpdate = false;
    }
  }

  /** Stand out of the drum (a slab waits over it), or rest. */
  present(on: boolean): void {
    this.target = on ? STAGE_UP : 0;
  }

  /** The kick that sends the slab off: the stage jumps and falls back on its stop. */
  launch(power = 1): void {
    this.target = 0;
    this.v = Math.max(this.v, 1.5 * power);
  }

  /** `color`, `intensity`: the pedestal's channel, which lights the sleeve. */
  update(dt: number, color: THREE.Color, intensity: number, spin: number, still: boolean): void {
    if (still) {
      this.v = 0;
      this.y = this.target;
      this.group.position.y = PEDESTAL.discTopY + this.y;
    } else if (this.y !== this.target || this.v !== 0) {
      const w = 3.4 * Math.PI * 2;
      const n = Math.max(1, Math.ceil(dt / 0.004));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.v += (w * w * (this.target - this.y) - 2 * 0.42 * w * this.v) * h;
        this.y += this.v * h;
        // the stop: it cannot go into the drum
        if (this.y < 0) {
          this.y = 0;
          this.v = Math.abs(this.v) * 0.3;
        }
      }
      if (Math.abs(this.y - this.target) < 2e-4 && Math.abs(this.v) < 2e-3) {
        this.y = this.target;
        this.v = 0;
      }
      this.group.position.y = PEDESTAL.discTopY + this.y;
    }
    this.iris.update(dt, this.y, spin, still, color, intensity);
    this.sleeve.color.value.copy(color);
    this.sleeve.intensity.value = intensity * 1.5 * THREE.MathUtils.smoothstep(this.y, 0, 0.03);
  }
}
