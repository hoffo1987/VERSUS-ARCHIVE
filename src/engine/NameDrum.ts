import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Assembly, arc, clipped, disc, finish, grow, loft, moulding, rounded, slab } from '../ui/instruments/machining';
import { Enamel, blued, brass, graphite, lens, rubber, steel, studio } from '../ui/instruments/finishes';
import { IVORY } from '../ui/instruments/kit';
import { boundDraw } from './drawBounds';
import { WORKS } from './layout';
import { brassPlaqueMaterial } from './materials';
import { FONT_DISPLAY, FONT_MONO, plaqueOverlayTexture, toTexture } from './textures';

const Q = WORKS.plaque;
const CUT_W = 3.04, CUT_D = 1.575;
const AXLE = 1.424, REST = WORKS.top - 0.078;
const WIDTH = 2.71, HEIGHT = 1.46;
export const LABEL = { w: 2.52, h: 0.733 } as const;
const LIP = 0.046, PRINT_Y = -0.052, PRINT_Z = 0.112;

/** Replace just the flat top of the extruded chassis. The y coordinates and the
 * four corners come from the bevelled casting, so no additional edge is left
 * along the bevel. Leave a real opening for the reversible nameplate. */
export function cutNameplateSeat(shell: THREE.ExtrudeGeometry): THREE.BufferGeometry {
  const pos = shell.getAttribute('position');
  const top = new THREE.Box3();
  const rest: number[] = [];
  const flat = (i: number) => Math.abs(pos.getY(i) - WORKS.top) < 1e-5;
  const point = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    if (flat(i) && flat(i + 1) && flat(i + 2)) {
      for (let j = 0; j < 3; j++) top.expandByPoint(point.fromBufferAttribute(pos, i + j));
    } else rest.push(i, i + 1, i + 2);
  }
  const rectangle = (x0: number, x1: number, z0: number, z1: number) => [
    new THREE.Vector2(x0, -z0), new THREE.Vector2(x1, -z0),
    new THREE.Vector2(x1, -z1), new THREE.Vector2(x0, -z1),
  ];
  const sheet = new THREE.Shape(rectangle(top.min.x, top.max.x, top.min.z, top.max.z));
  sheet.holes.push(new THREE.Path(rectangle(-CUT_W / 2, CUT_W / 2, Q.z - CUT_D / 2, Q.z + CUT_D / 2).reverse()));
  const deck = new THREE.ShapeGeometry(sheet).rotateX(-Math.PI / 2).translate(0, WORKS.top, 0);
  shell.setIndex(rest);
  const a = shell.toNonIndexed(), b = deck.toNonIndexed();
  const body = mergeGeometries([a, b], false)!;
  for (const piece of [shell, deck, a, b]) piece.dispose();
  return body;
}

/** Two cut racks, seen end-on as the plate turns. Only their two sloping faces
 * and inside walls are exposed above the black liner. */
function rack(): THREE.BufferGeometry {
  const xyz: number[] = [];
  for (let i = 0; i < 80; i++) {
    const x = (i - 40) * 0.033;
    const a = [x, 0, 0], b = [x + 0.033, 0, 0], c = [x + 0.0165, 0.023, 0];
    const d = [x, 0, 0.02], e = [x + 0.033, 0, 0.02], f = [x + 0.0165, 0.023, 0.02];
    xyz.push(...d, ...e, ...f, ...c, ...f, ...e, ...c, ...e, ...b, ...a, ...d, ...f, ...a, ...f, ...c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Integral trim, batched with the table's screws and louvers. All heights are
 * from the chassis datum. The widest corner of the rotating assembly sweeps a
 * radius below 0.745. The first fixed tooth is at 0.754. */
function socket(parts: Assembly): void {
  const rim = rounded(CUT_W + 0.102, CUT_D + 0.102, 0.064);
  parts.add(loft(rim, [
    [0, 0.028, 0.32], [0, 0.037, 0.63], [-0.008, 0.045, 1],
    [-0.023, 0.045, 0.84], [-0.025, 0.04, 0.45], [-0.044, 0.04, 0.58],
    [-0.054, 0.043, 0.87], [-0.061, 0.036, 0.42], [-0.061, 0.002, 0.22],
  ], { segs: 4 }), graphite(), 0, -Q.z);
  parts.add(moulding(grow(rim, -0.023), 0.012, 0.006, 5), brass(), 0, -Q.z, 0.041);
  parts.add(loft(grow(rim, -0.06), [
    [0, 0.008, 0.35], [0, -0.886, 0.045], [-0.06, -0.922, 0.013],
  ], { cap: true, segs: 3 }), rubber(), 0, -Q.z);
  for (const side of [-1, 1]) {
    parts.add(rack(), brass(), 0, -Q.z - side * 0.777, 0.012, side > 0 ? 0 : Math.PI);
    for (const s of [-1, 1]) {
      const rail = loft(rounded(0.135, 0.631, 0.008), [[0, -0.092, 0.22], [0, 0.021, 0.49],
        [-0.009, 0.036, 0.8], [-0.022, 0.036, 1], [-0.028, 0.03, 0.4]], { cap: true, segs: 2 });
      const y = -Q.z + s * 0.446;
      parts.add(rail, graphite(), side * AXLE, y);
      parts.add(slab(rounded(0.014, 0.342, 0.006), 0.005, 0.002, { segs: 2 }),
        brass(), side * AXLE, y, 0.034);
      parts.screws([[side * AXLE, y - s * 0.23]], 0.038, brass(), blued(), 0.031, 24);
    }
  }
}

/** Real turnings on the carriage. Model in the x/y plane, the print facing +z. */
function adjuster(parts: Assembly, s: number): void {
  const x = s * 1.128, y = 0.519;
  parts.add(loft(disc(0.118), [[0, 0.094, 0.09], [-0.003, 0.103, 0.76],
    [-0.01, 0.106, 1], [-0.026, 0.106, 0.69], [-0.04, 0.103, 0.1]], { cap: true }), graphite(), x, y);
  const wheel = new THREE.CylinderGeometry(0.075, 0.075, 0.054, 56, 1, true);
  const pos = wheel.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    if ((i % 57) % 2) pos.setXYZ(i, pos.getX(i) * 0.9, pos.getY(i), pos.getZ(i) * 0.9);
  }
  const ribs = wheel.toNonIndexed().rotateX(Math.PI / 2);
  ribs.computeVertexNormals();
  parts.add(ribs, brass(), x, y, 0.141);
  parts.add(loft(disc(0.085), [[0, 0.104, 0.39], [0, 0.112, 1], [-0.004, 0.116, 0.88],
    [-0.02, 0.116, 0.41], [-0.02, 0.166, 0.62], [-0.009, 0.166, 0.79],
    [-0.009, 0.17, 1], [-0.015, 0.175, 0.92]], { cap: true, segs: 7 }), brass(), x, y);
  // One fixed witness and six fine graduations around the adjuster.
  for (let k = -3; k <= 3; k++) {
    const a = k * 0.19;
    parts.add(new THREE.PlaneGeometry(k ? 0.004 : 0.009, k ? 0.014 : 0.021), brass(),
      x + Math.sin(a) * 0.099, y - Math.cos(a) * 0.099, 0.107, a);
  }
}

/** A pair of rams flanks the rotating leaf. Their feet remain inside the two
 * guide channels even when the caption stands fully upright. */
function carriage(hub: THREE.Group): THREE.Group {
  const parts = new Assembly();
  const tubes = new Assembly();
  for (const s of [-1, 1]) {
    const x = s * AXLE;
    const tube = (r: number, len: number, y: number, mat: THREE.Material) =>
      parts.add(new THREE.CylinderGeometry(r, r, len, 16, 1, true), mat, x, y);
    tubes.add(new THREE.CylinderGeometry(0.048, 0.048, 1, 16, 1, true), steel(), x, -0.5);
    tube(0.057, 0.044, -0.148, brass());
    tube(0.062, 0.068, -0.094, graphite());
    // Turn the bearing towards the end of the chassis. A blued witness ring
    // separates the bush from its retaining collar.
    const bearing = (r: number, dx: number, len: number, mat: THREE.Material) =>
      parts.add(slab(disc(r), len, 0.006, { segs: 5 }).rotateY(s * Math.PI / 2), mat, s * dx);
    bearing(0.077, 1.41, 0.081, brass());
    bearing(0.106, 1.464, 0.092, graphite());
    bearing(0.109, 1.451, 0.051, blued());
    bearing(0.096, 1.474, 0.013, brass());
  }
  parts.into(hub, false, 1.4);
  const rams = new THREE.Group();
  tubes.into(rams, false);
  rams.position.y = -0.091;
  rams.scale.y = REST + 0.47;
  hub.add(rams);
  return rams;
}

function back(hub: THREE.Group): void {
  const rear = new THREE.Group();
  rear.rotation.x = Math.PI;
  const parts = new Assembly();
  parts.add(loft(clipped(WIDTH, HEIGHT, 0.082, 0.024), [
    [-0.025, -0.095, 0.67], [0, -0.071, 0.95], [0, 0.05, 0.81],
    ...arc(-0.02, 0.05, 0.02, 0, 90, 4), [-0.032, 0.07, 0.33],
  ], { cap: true }), graphite());
  parts.add(slab(rounded(Q.w + 0.06, Q.d + 0.05, 0.026), 0.052, 0.013), brass(), 0, 0, 0.115);
  const corners: [number, number][] = [];
  for (const s of [-1, 1]) for (const v of [-1, 1]) {
    corners.push([s * (Q.w / 2 - 0.168), v * (Q.d / 2 - 0.168)]);
  }
  parts.screws(corners, 0.046, brass(), blued(), 0.115, 24);
  parts.into(rear, true);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(Q.w, Q.d), studio(brassPlaqueMaterial(plaqueOverlayTexture()), 0.86));
  face.position.z = 0.116;
  face.receiveShadow = true;
  rear.add(face);
  hub.add(rear);
}

/** A test print for the guided visit only. The live names still use the
 * screen-resolution DOM projection, centred on this exact same face. */
function specimen(): THREE.Mesh {
  const sheet = document.createElement('canvas');
  sheet.width = 1200;
  sheet.height = 312;
  const c = sheet.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#171719';
  c.font = '800 147px ' + FONT_DISPLAY;
  c.fillText('Caveau 07', 600, 108, 1080);
  c.font = '600 52px ' + FONT_MONO;
  c.letterSpacing = '6px';
  c.fillText('ARCHIVIO CINETICO', 600, 238);
  const m = new THREE.MeshBasicNodeMaterial({ map: toTexture(sheet), transparent: true, depthWrite: false });
  const piece = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.624), m);
  piece.position.z = 0.0007;
  piece.visible = false;
  return piece;
}

// Two opposed threads on each cross-shaft. Rotating a shaft by one revolution
// carries its left and right nuts in opposite directions by exactly one lead.
const LEAD = 0.156, SHAFT = -0.782, OFFSET = 0.477;
const TAU = Math.PI * 2;

function threads(): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of [-1, 1]) {
    const start = pos.length / 3;
    for (let i = 0; i <= 8 * 18; i++) {
      const t = i / 18;
      const x = 0.05 + t * LEAD, a = TAU * t;
      for (const [d, r] of [[-0.032, 0.058], [-0.013, 0.089], [0.013, 0.089], [0.032, 0.058]] as const) {
        pos.push(s * (x + d), Math.cos(a) * r, Math.sin(a) * r);
      }
      if (!i) continue;
      for (let j = 0; j < 3; j++) {
        const k = start + (i - 1) * 4 + j;
        if (s > 0) idx.push(k, k + 4, k + 1, k + 1, k + 4, k + 5);
        else idx.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const hard = geo.toNonIndexed();
  hard.computeVertexNormals();
  // Leave the three flanks faceted, so the crests stay crisp under grazing light.
  return hard;
}

/** A bored collar and its anti-rotation shoe. The shoe slides on the straight
 * guide outside the thread, keeping the nut from spinning with the screw. */
function follower(): THREE.BufferGeometry {
  const section = [
    [0.09, -0.115], [0.104, -0.115], [0.112, -0.107], [0.112, -0.092],
    [0.105, -0.087], [0.105, -0.077], [0.122, -0.069], [0.122, 0.069],
    [0.105, 0.077], [0.105, 0.087], [0.112, 0.092], [0.112, 0.107],
    [0.104, 0.115], [0.09, 0.115], [0.09, -0.115],
  ] as const;
  const collar = new THREE.LatheGeometry(section.map(([r, x]) => new THREE.Vector2(r, x)), 16)
    .rotateZ(-Math.PI / 2);
  const shoe = slab(rounded(0.126, 0.158, 0.023), 0.052, 0.012, { segs: 2 })
    .rotateX(-Math.PI / 2).translate(0, 0.079, 0.169);
  const stud = new THREE.CylinderGeometry(0.027, 0.032, 0.012, 8).translate(0, 0.084, 0.189);
  return mergeGeometries([finish(collar), finish(shoe), finish(stud)], false)!;
}

class LeadScrews {
  readonly group = new THREE.Group();
  private readonly shafts: THREE.InstancedMesh;
  private readonly nuts: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private last = 0;

  constructor() {
    const group = this.group;
    group.name = 'nameplate-drive';
    const supports = new Assembly(true);
    const cores = new THREE.CylinderGeometry(0.062, 0.062, 2.71, 22, 1, true).rotateZ(Math.PI / 2);
    const shaft: THREE.BufferGeometry[] = [cores.toNonIndexed(), threads()];
    for (const s of [-1, 1]) {
      supports.add(slab(rounded(0.117, 1.414, 0.041), 0.19, 0.017, { segs: 3 }), graphite(), s * AXLE, 0, -0.727);
      supports.add(slab(rounded(0.116, 0.235, 0.032), 0.379, 0.015, { segs: 3 }), brass(), s * AXLE, 0, -0.546);
      shaft.push(new THREE.CylinderGeometry(0.096, 0.096, 0.04, 18).rotateZ(Math.PI / 2).translate(s * 1.305, 0, 0).toNonIndexed());
    }
    for (let j = -10; j <= 10; j++) {
      supports.add(new THREE.BoxGeometry(0.036, 0.51, 0.042), graphite(), j * 0.124, 0, -0.836);
    }
    for (const s of [-1, 1]) {
      supports.add(new THREE.BoxGeometry(2.64, 0.022, 0.023), brass(), 0, s * 0.248, -0.827);
      const lane = s * (OFFSET + 0.19);
      supports.add(slab(rounded(2.72, 0.145, 0.029), 0.138, 0.015, { segs: 2 }), graphite(), 0, lane, -0.773);
      supports.add(slab(rounded(2.61, 0.062, 0.02), 0.027, 0.009, { segs: 2 }), brass(), 0, lane, -0.755);
      for (const end of [-1, 1]) {
        supports.add(slab(rounded(0.079, 0.102, 0.012), 0.069, 0.009, { segs: 2 }),
          graphite(), end * 1.231, lane, -0.716);
        supports.screws([[end * 1.231, lane]], 0.026, brass(), graphite(), -0.716, 24);
      }
    }
    supports.into(group, false);
    // Shared bronze threads and polished shaft in one vertex-coloured draw.
    for (const [j, g] of shaft.entries()) {
      g.deleteAttribute('uv');
      const n = g.getAttribute('position').count;
      const tint = new THREE.Color(j ? '#C79446' : '#667683');
      const colors = new Float32Array(3 * n);
      for (let i = 0; i < n; i++) tint.toArray(colors, 3 * i);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const m = studio(new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.79, roughness: 0.32 }), 0.81);
    const shafts = this.shafts = new THREE.InstancedMesh(mergeGeometries(shaft, false)!, m, 2);
    const nuts = this.nuts = new THREE.InstancedMesh(follower(), steel(), 4);
    // The entire stroke is contained by the same conservative box.
    for (const o of [shafts, nuts]) {
      boundDraw(o, [new THREE.Box3(new THREE.Vector3(-1.37, -0.91, -0.73), new THREE.Vector3(1.37, -0.65, 0.73))]);
    }
    group.add(shafts, nuts);
    group.position.z = Q.z;
    group.visible = false;
  }

  update(rise: number): void {
    if (rise === this.last) return;
    this.last = rise;
    this.group.visible = rise > 0.001;
    if (!this.group.visible) return;
    const turns = rise * 2, m = this.matrix;
    for (let j = 0; j < 2; j++) {
      const z = j ? OFFSET : -OFFSET;
      this.shafts.setMatrixAt(j, m.makeRotationX(turns * TAU).setPosition(0, SHAFT, z));
      for (let i = 0; i < 2; i++) {
        this.nuts.setMatrixAt(2 * j + i, m.makeRotationY(j ? 0 : Math.PI)
          .setPosition((2 * i - 1) * (1.042 - turns * LEAD), SHAFT, z));
      }
    }
    this.shafts.instanceMatrix.needsUpdate = this.nuts.instanceMatrix.needsUpdate = true;
  }
}

export class NameDrum {
  /** The pin is a child of the rotating leaf, so the print cannot lag behind the motor. */
  readonly label = new THREE.Group();
  private readonly hub = new THREE.Group();
  private readonly leaf = new THREE.Group();
  private readonly front = new THREE.Group();
  private readonly rams: THREE.Group;
  private readonly drive = new LeadScrews();
  private readonly lamp = lens('#FFC16C', 1.6);
  private readonly sample = specimen();
  private readonly tint = new THREE.Color('#B5B0A6');
  private active = false;
  private showing = false;
  private lean = 0;
  /** Lower corners of the open frame. The camera can fit the print before
   * it lights up, independently of the overshoot of the opening spring. */
  readonly guard = { halfWidth: WIDTH * 0.5, y: 0, z: 0, weight: 0 };

  constructor(scene: THREE.Scene, trim: Assembly) {
    socket(trim);
    const hub = this.hub;
    hub.name = 'nameplate-carriage';
    hub.position.set(0, REST, Q.z);
    hub.add(this.leaf);
    const columns = new THREE.Group();
    this.rams = carriage(columns);
    hub.add(columns);
    back(this.leaf);

    const g = this.front;
    g.name = 'Caption';
    this.leaf.add(g);
    const parts = new Assembly();
    const cut = clipped(LABEL.w + 2 * LIP, LABEL.h + 2 * LIP, 0.068, 0.022);
    parts.add(slab(clipped(WIDTH - 0.026, HEIGHT - 0.027, 0.082, 0.026), 0.057, 0.021),
      graphite(), 0, 0, 0.099);
    parts.add(moulding(cut, 0.037, 0.023, 8), brass(), 0, PRINT_Y, 0.099);
    parts.add(slab(grow(cut, -0.022), 0.005, 0.002), rubber(), 0, PRINT_Y, 0.103);
    // Lamp in a two-step channel, fed by the same rarity enamel as the side guides.
    parts.add(slab(rounded(1.163, 0.155, 0.077), 0.01, 0.005), graphite(), 0, 0.533, 0.107);
    parts.add(slab(rounded(1.14, 0.135, 0.067), 0.012, 0.005), rubber(), 0, 0.533, 0.109);
    parts.add(loft(rounded(1.065, 0.076, 0.036), [[0, 0.105, 0.13], [-0.005, 0.113, 0.51],
      [-0.017, 0.117, 0.88], [-0.028, 0.118, 1]], { cap: true }), this.lamp.material, 0, 0.533);
    for (const s of [-1, 1]) {
      adjuster(parts, s);
      const x = 1.321 * s;
      parts.add(slab(rounded(0.018, 0.406, 0.008), 0.012, 0.005, { segs: 3 }), this.lamp.material, x, PRINT_Y, 0.107);
      for (let i = 0; i < 10; i++) {
        const d = i % 3 === 0;
        parts.add(new THREE.PlaneGeometry(d ? 0.009 : 0.005, d ? 0.098 : 0.056), brass(),
          s * (0.636 + i * 0.037), 0.531, 0.1);
      }
      parts.screws([[s * 1.192, -0.573]], 0.052, brass(), blued(), 0.099, 24);
    }
    parts.add(slab(rounded(2.024, 0.07, 0.03), 0.011, 0.005), rubber(), 0, -0.571, 0.103);
    for (let i = -10; i <= 10; i++) {
      parts.add(new THREE.PlaneGeometry(0.056, 0.018), brass(), i * 0.092, -0.571, 0.104);
    }
    parts.into(g, true, 2.4);

    const face = new Enamel({ color: IVORY, glow: 0.8 }, 'z', LABEL.h / 2);
    const panel = new THREE.Mesh(loft(grow(cut, -LIP), [
      [0, -0.01, 0.3], ...arc(-0.009, -0.009, 0.009, 0, 90, 4, 0.92), [-0.03, 0, 0.97], [-0.048, 0, 1],
    ], { cap: true }), face.material);
    panel.receiveShadow = true;
    this.label.position.set(0, PRINT_Y, PRINT_Z);
    this.label.add(panel, this.sample);
    g.add(this.label);
    hub.traverse(o => { if (o instanceof THREE.Mesh) boundDraw(o); });
    this.leaf.rotation.x = Math.PI / 2;
    g.visible = false;
    scene.add(hub, this.drive.group);
  }

  color(hex: string): void {
    this.tint.set(hex);
    if (!this.showing) this.lamp.color.value.copy(this.tint);
  }

  /** Clear the line of sight to the slab on low, sweeping entrances. The
   * carriage retracts quickly but takes its time coming off the lower stop. */
  track(eye: THREE.Vector3, dt: number, still: boolean): void {
    if (!this.active || this.showing || still) {
      this.lean = 0;
      return;
    }
    const slope = (eye.y - 0.69) / Math.max(0.1, Math.hypot(eye.x, eye.z - Q.z));
    const lean = 1 - THREE.MathUtils.smoothstep(slope, 0.46, 0.76);
    this.lean = THREE.MathUtils.damp(this.lean, lean, lean > this.lean ? 28 : 8, dt);
  }

  /** The live drives and the exhibition motor cannot fight over an axle. */
  set(rise: number, fold: number, swing: number): void {
    if (!this.showing) this.pose(rise, fold + (1 - fold) * this.lean, swing);
  }

  exhibit(rise: number | null): void {
    const on = rise !== null;
    if (!on && !this.showing) return;
    if (this.showing !== on) {
      this.showing = on;
      this.sample.visible = on;
      if (on) this.lamp.color.value.set('#FFC16C');
      else this.lamp.color.value.copy(this.tint);
    }
    this.pose(rise ?? 0, 1, 0);
  }

  private pose(k: number, fold: number, swing: number): void {
    const active = k > 0.001;
    if (!active && !this.active) return;
    this.active = this.front.visible = active;
    const rise = active ? k : 0;
    const tilt = -0.54 - 0.52 * fold;
    const angle = tilt - 0.49 * swing * (1 - fold);
    const height = 0.58 - 0.268 * fold;
    const lower = PRINT_Y - LABEL.h / 2 - 0.15;
    this.guard.y = height + Math.cos(tilt) * lower - Math.sin(tilt) * PRINT_Z;
    this.guard.z = Q.z + Math.sin(tilt) * lower + Math.cos(tilt) * PRINT_Z;
    this.guard.weight = this.showing ? 0 : THREE.MathUtils.smoothstep(rise, 0.12, 0.84);
    this.hub.position.y = REST + rise * (height - REST);
    this.rams.scale.y = this.hub.position.y + 0.47;
    this.drive.update(rise);
    this.leaf.rotation.x = THREE.MathUtils.lerp(Math.PI / 2, angle, THREE.MathUtils.smoothstep(rise, 0.02, 0.98));
    this.lamp.intensity.value = 0.15 + 2.1 * THREE.MathUtils.smoothstep(rise, 0.53, 1);
  }
}
