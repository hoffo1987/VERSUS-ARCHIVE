import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, color, dot, exp, float, length, max, min, mix, normalWorld,
  positionGeometry, positionWorld, sin, smoothstep, step, texture, uniform, uv, vec2,
} from 'three/tsl';
import { Assembly, clipped, disc, loft, rounded, screw, slab } from '../ui/instruments/machining';
import { blued, brass, graphite, rubber, studio } from '../ui/instruments/finishes';
import { Spring } from '../ui/instruments/kit';
import { TABLE, PLINTH, PLAYER_COLORS, type PlayerId } from './layout';
import { FONT_COND, FONT_MONO, toTexture } from './textures';
import { TABLE_LIGHT } from './materials';
import { crisp } from './detail';
import type { Casework } from './casework';

/** Rear of the machine. Work on a vertical drawing board facing +z. The assembly is
 * then rotated towards the vault door, so P1 is on the right seen from the back. */
const FACE = TABLE.minZ - 0.03;
const MID = -0.622;
const X = 0.797, W = 1.042, H = 0.557, PIVOT = -0.204;
const SPAN = 1.01, MAX_SCORE = 7;
const KNOB = 2.012, RANGE = 0.805;
const zeroToSeven = (n: number) => SPAN * (2 * n / MAX_SCORE - 1);

/** Both scales are drawn in the same units as the mechanism. A pin at zero and
 * the needle at rest lie on the same ray from the pivot. */
function scaleSheet(): THREE.CanvasTexture {
  const page = document.createElement('canvas');
  const w = 824, h = 448;
  page.width = w;
  page.height = h * 2;
  const c = page.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const id of [0, 1] as const) {
    c.save();
    c.translate(w / 2, h * (id + 0.5));
    c.scale(w / W, h / H);
    c.fillStyle = '#F2E0BE';
    c.fillRect(-W / 2, -H / 2, W, H);
    c.save();
    c.translate(0, -PIVOT);
    const black = '#30241F';
    const accent = PLAYER_COLORS[id];
    c.strokeStyle = black;
    c.lineWidth = 0.003;
    c.beginPath();
    c.arc(0, 0, 0.357, -Math.PI / 2 - SPAN, -Math.PI / 2 + SPAN);
    c.stroke();
    for (let i = 0; i <= 5 * MAX_SCORE; i++) {
      const a = zeroToSeven(i / 5);
      const full = i % 5 === 0;
      const r = full ? 0.309 : 0.334;
      c.save();
      c.rotate(a);
      c.fillStyle = i === MAX_SCORE * 5 ? accent : black;
      const line = full ? 0.007 : 0.003;
      c.fillRect(-line / 2, -0.372, line, 0.372 - r);
      c.restore();
      if (full) {
        c.fillStyle = black;
        // Set the face at a large size first to avoid sub-pixel font rounding.
        c.save();
        c.scale(0.001, 0.001);
        c.font = '710 64px ' + FONT_COND;
        c.fillText(String(i / 5), Math.sin(a) * 411, -Math.cos(a) * 411);
        c.restore();
      }
    }
    c.strokeStyle = accent;
    c.lineWidth = 0.012;
    c.beginPath();
    c.arc(0, 0, 0.463, zeroToSeven(5.78) - Math.PI / 2, SPAN - Math.PI / 2);
    c.stroke();
    c.restore();
    c.scale(0.001, 0.001);
    c.font = '650 44px ' + FONT_MONO;
    c.fillStyle = black;
    c.fillText('P U N T I', 0, -12);
    c.font = '760 64px ' + FONT_COND;
    c.fillStyle = accent;
    c.fillText('P' + (id + 1), -354, 152);
    c.transform(1, 0, -0.32, 1, 0, 0);
    for (const x of [381, 409]) c.fillRect(x, 123, 17, 61);
    c.restore();
  }
  const map = toTexture(page);
  map.name = 'service:scales';
  return map;
}

/** An arc engraved directly into the brushed plate around each trim wheel. */
function trimmerScale(): THREE.MeshStandardNodeMaterial {
  const page = document.createElement('canvas');
  page.width = page.height = 512;
  const c = page.getContext('2d')!;
  c.translate(256, 270);
  c.fillStyle = '#000';
  c.fillRect(-256, -270, 512, 512);
  c.fillStyle = c.strokeStyle = '#FFE0A6';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 0, 182, -Math.PI, 0);
  c.stroke();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '620 33px ' + FONT_MONO;
  for (let i = 0; i <= 50; i++) {
    const a = Math.PI * (i / 50 - 0.5);
    c.save();
    c.rotate(a);
    const big = i % 10 === 0;
    const w = big ? 3.9 : 2;
    c.fillRect(-w / 2, big ? -194 : -184, w, big ? 31 : i % 5 ? 13 : 22);
    c.restore();
    if (big) c.fillText(String(2 * i), Math.sin(a) * 214, -Math.cos(a) * 220);
  }
  const map = toTexture(page, false);
  map.name = 'service:trim';
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.59, roughness: 0.39 });
  m.alphaTest = 0.24;
  m.opacityNode = crisp(texture(map)).r;
  m.colorNode = color('#EEC580');
  m.emissiveNode = color('#EEC580').mul(TABLE_LIGHT.frontFill).mul(0.65);
  m.name = 'service:trim';
  return studio(m, 0.62);
}

/** Slightly bowed cover. The rim and the soft box move across it as the eye passes. */
function cover(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const dir = cameraPosition.sub(positionWorld).normalize();
  const q = uv().sub(0.5);
  const x = q.x.sub(dir.x.mul(1.43)).add(q.y.mul(0.28));
  const shine = exp(x.sub(0.27).mul(5.21).pow2().negate()).mul(0.096)
    .add(exp(x.sub(0.111).mul(48).pow2().negate()).mul(0.041));
  const edge = smoothstep(0.439, 0.498, max(abs(q.x), abs(q.y)));
  const fresnel = float(1).sub(abs(dot(dir, normalWorld))).pow(4);
  m.colorNode = color('#DEE9FA').mul(shine.add(fresnel.mul(0.27)).add(edge.mul(0.092))).mul(TABLE_LIGHT.frontFill);
  m.name = 'service:cover';
  return m;
}

/** Ribbed amber glass, fed by the same pressure signal as the six lock lights. */
function statusJewel(): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.13, roughness: 0.2, clearcoat: 0.91, clearcoatRoughness: 0.093 });
  const q = positionGeometry.xy.div(0.091);
  const eye = cameraPosition.sub(positionWorld).normalize();
  const r = length(q);
  const filament = length(q.sub(vec2(eye.x, eye.y.negate()).mul(0.17)));
  const fleck = exp(length(q.sub(vec2(-0.31, 0.47)).add(eye.xy.mul(0.42))).mul(8.7).pow2().negate());
  const edge = smoothstep(0.991, 0.78, r);
  const ring = exp(r.sub(0.748).mul(19.2).pow2().negate());
  const ribs = sin(filament.mul(33)).mul(0.24).add(0.84);
  const heat = exp(filament.pow2().mul(-3.88)).mul(ribs);
  const ember = mix(color('#550F05'), color('#F67725'), heat);
  const fire = ember.mul(heat.mul(1.46).add(0.44)).add(color('#FFB455').mul(ring.mul(0.29))).mul(edge);
  const active = color('#FFCB7A').mul(heat.mul(3.21).add(0.54)).mul(TABLE_LIGHT.lock).mul(edge);
  m.colorNode = ember.mul(0.48);
  m.emissiveNode = fire.add(active).add(color('#FFEECD').mul(fleck.mul(2.06))).mul(TABLE_LIGHT.frontFill);
  m.name = 'service:pilot';
  return studio(m, 0.95);
}

function wheel(parts: Assembly, scale: THREE.Material, sign: number): void {
  const x = sign * KNOB, y = -0.034;
  parts.add(new THREE.PlaneGeometry(RANGE, RANGE), scale, x, y + RANGE * 14 / 512, 0.034);
  const body = disc(0.213);
  parts.add(loft(body, [
    [0.026, 0.031, 0.06], [0.022, 0.052, 0.57], [0.011, 0.058], [-0.007, 0.06, 0.29],
    [-0.007, 0.171, 0.59], [-0.014, 0.186, 1], [-0.023, 0.193, 0.63],
  ], { segs: 11, cap: true, brush: 'along' }), graphite(), x, y);
  // Lean the flutes about the axis so the edges take the travelling highlight.
  for (let i = 0; i < 44; i++) {
    const a = i * Math.PI / 22;
    const g = new THREE.BoxGeometry(0.018, 0.012, 0.103).rotateZ(0.31).translate(0, 0.206, 0).rotateZ(a);
    parts.add(g, graphite(), x, y, 0.115);
  }
  parts.add(loft(body, [
    [-0.012, 0.185, 0.23], [-0.016, 0.191], [-0.021, 0.193], [-0.023, 0.19, 0.57],
  ], { segs: 9, brush: 'along' }), brass(), x, y);
  const a = -sign * Math.PI / 10;
  parts.add(new THREE.BoxGeometry(0.017, 0.191, 0.007).translate(0, 0.099, 0), brass(), x, y, 0.194, a);
  parts.add(loft(disc(0.049), [[0, 0.193, 0.23], [-0.008, 0.201], [-0.014, 0.201, 0.5]],
    { segs: 5, cap: true }), graphite(), x, y);
}

/** Screens, quarter-turn keyways and the two banks of pressed metal louvres share
 * the fixed finishes and fasteners of the side covers. */
function side(parts: Assembly, stock: Casework, s: number): void {
  const duct = rounded(0.691, 0.598, 0.061);
  const x = 2.92 * s;
  parts.add(loft(duct, [[0.024, 0.03, 0.13], [0.02, 0.048], [0.011, 0.054], [-0.001, 0.041, 0.23]],
    { segs: 4, brush: 'along' }), brass(), x);
  parts.add(slab(duct, 0.017, 0.006, { segs: 3 }), stock.screen, x, 0, 0.042);
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const cap = screw(0.021, i * j, 12);
    parts.add(cap.seat, brass(), x + i * 0.294, j * 0.247, 0.042);
    parts.add(cap.head, blued(), x + i * 0.294, j * 0.247, 0.042);
  }

  const latch = s * 3.71;
  parts.add(loft(disc(0.131), [[0.01, 0.03, 0.09], [0.004, 0.059], [-0.018, 0.066, 0.36]],
    { segs: 7, cap: true }), rubber(), latch);
  parts.add(loft(disc(0.129), [
    [0, 0.048, 0.21], [-0.007, 0.073], [-0.018, 0.079], [-0.026, 0.068, 0.24],
    [-0.029, 0.068, 0.15], [-0.035, 0.078], [-0.052, 0.079, 0.84],
  ], { segs: 7, cap: true, brush: 'along' }), brass(), latch);
  parts.add(new THREE.CircleGeometry(0.023, 16), rubber(), latch, 0.022, 0.0798);
  parts.add(new THREE.PlaneGeometry(0.021, 0.073), rubber(), latch, -0.02, 0.08);

  const bank = rounded(2.454, 0.634, 0.062);
  const at = s * 5.426;
  parts.add(loft(bank, [
    [0.019, 0.03, 0.1], [0.016, 0.051], [0.006, 0.056, 0.68], [0, 0.035, 0.043],
  ], { segs: 4, cap: true, capAo: 0.02 }), graphite(), at);
  for (let i = 0; i < 6; i++) {
    const y = -0.249 + i * 0.099;
    const blade = new THREE.BoxGeometry(2.414, 0.018, 0.089).rotateX(0.65);
    parts.add(blade, graphite(), at, y, 0.07);
    const edge = new THREE.BoxGeometry(2.411, 0.007, 0.012).rotateX(0.65);
    parts.add(edge, brass(), at, y - 0.02, 0.106);
  }
  for (const offset of [2.484, 3.728, 6.834]) {
    for (const y of [-0.361, 0.361]) {
      const pin = screw(0.033, s * offset + y * 4, 12);
      parts.add(pin.seat, brass(), s * offset, y, 0.031);
      parts.add(pin.head, blued(), s * offset, y, 0.031);
    }
  }
  // Seam of the end cap and continuous brass witness at the lower fold.
  parts.add(slab(clipped(1.295, 0.762, 0.075), 0.137, 0.011, { segs: 2 }), graphite(), s * 7.774, 0, 0.025);
  for (const y of [-0.097, 0, 0.097]) {
    parts.add(slab(rounded(0.717, 0.039, 0.017), 0.009, 0.004, { segs: 3 }), rubber(), s * 7.774, y, 0.03);
  }
  parts.screws([[s * 8.263, -0.261], [s * 8.263, 0.261]], 0.038, brass(), blued(), 0.026, 24);
}

function pedestalTrim(parts: Assembly, stock: Casework): void {
  const wall = FACE - (PLINTH.z - PLINTH.d / 2);
  const y = (TABLE.bottomY + TABLE.floorY + PLINTH.footH) / 2 - MID;
  const h = TABLE.bottomY - TABLE.floorY - PLINTH.footH - 0.08;
  parts.add(slab(rounded(4.79, h, 0.052), 0.064, 0.022, { segs: 3 }), graphite(), 0, y, wall + 0.059);
  parts.add(new THREE.PlaneGeometry(4.59, h - 0.197), stock.screen, 0, y, wall + 0.061);
  for (let i = -10; i <= 10; i++) {
    parts.add(new THREE.BoxGeometry(0.086, h - 0.158, 0.127), graphite(), i * 0.216, y, wall + 0.105);
    parts.add(new THREE.BoxGeometry(0.013, h - 0.158, 0.052), brass(), i * 0.216 - 0.033, y, wall + 0.149);
  }
  for (const sign of [-1, 1]) {
    parts.add(slab(clipped(0.564, h, 0.061), 0.102, 0.02, { segs: 3 }), graphite(), sign * 5.74, y, wall + 0.102);
    parts.add(new THREE.BoxGeometry(0.032, h - 0.18, 0.033), brass(), sign * 5.595, y, wall + 0.099);
    parts.screws([[sign * 5.796, y + 0.82], [sign * 5.796, y - 0.82]], 0.05, brass(), blued(), wall + 0.102, 24);
    for (const edge of [-1, 1]) {
      parts.add(new THREE.BoxGeometry(2.966, 0.039, 0.059), brass(), sign * 3.927, y + edge * 0.91, wall + 0.024);
    }
  }
}

/** A mechanical repeater of both score rails. No game state is owned here. The stops,
 * scale printing, velvet shadow and both physical needles all share one angular range. */
export class ServicePanel {
  readonly group = new THREE.Group();
  private readonly pointers: THREE.InstancedMesh;
  private readonly tilt = uniform(new THREE.Vector4());
  private readonly targets = [0, 0];
  private readonly springs = [new Spring(0, 3.64, 0.63), new Spring(0, 3.64, 0.63)];
  private readonly pose = new THREE.Matrix4();

  constructor(stock: Casework) {
    this.group.name = 'service-panel';
    this.group.rotation.y = Math.PI;
    this.group.position.set(0, MID, FACE);
    this.group.updateMatrix();
    this.group.matrixAutoUpdate = false;
    const frame = new Assembly();
    const back = clipped(14.03, 0.882, 0.054, 0.014);
    // The lower edge of the rear casting is raked in by a tenth. Continue the
    // folded returns into the metal even at that edge, leaving no air behind it.
    frame.add(slab(back, 0.149, 0.018, { segs: 2 }), graphite(), 0, 0, 0.032);
    frame.add(loft(back, [
      [-0.008, 0.028, 0.37], [-0.013, 0.036], [-0.023, 0.036], [-0.026, 0.03, 0.3],
    ], { segs: 2, brush: 'along' }), brass());
    const face = this.face();
    const glass = cover(), marks = trimmerScale();
    for (const id of [0, 1] as const) {
      const s = id === 0 ? 1 : -1;
      const x = s * X;
      const profile = rounded(W, H, 0.072);
      frame.add(loft(profile, [
        [0.081, 0.03, 0.21], [0.076, 0.098, 0.61], [0.068, 0.117], [0.059, 0.124],
        [0.024, 0.124, 0.85], [0.017, 0.115, 0.46], [0.012, 0.115, 0.22],
        [0.007, 0.119], [-0.002, 0.115, 0.74], [-0.016, 0.065, 0.14],
      ], { segs: 6, brush: 'along' }), brass(), x);
      const dial = new THREE.PlaneGeometry(W, H);
      const q = dial.getAttribute('uv');
      for (let i = 0; i < q.count; i++) q.setY(i, (q.getY(i) + 1 - id) * 0.5);
      frame.add(dial, face, x, 0, 0.07);
      frame.add(new THREE.PlaneGeometry(W, H), glass, x, 0, 0.112);
      for (const k of [-1, 1]) for (const j of [-1, 1]) {
        const pin = screw(0.026, k * 0.52 + j * 0.97, 12);
        frame.add(pin.seat, brass(), x + 0.521 * k, j * 0.282, 0.124);
        frame.add(pin.head, blued(), x + 0.521 * k, j * 0.282, 0.124);
      }
      frame.add(loft(disc(0.052), [
        [0, 0.071, 0.14], [-0.004, 0.082], [-0.014, 0.1, 0.6], [-0.021, 0.1],
      ], { segs: 7, cap: true }), brass(), x, PIVOT);
      const hub = screw(0.024, s, 24);
      frame.add(hub.seat, brass(), x, PIVOT, 0.1);
      frame.add(hub.head, blued(), x, PIVOT, 0.1);
      wheel(frame, marks, s);
      side(frame, stock, s);
    }
    frame.add(loft(disc(0.128), [
      [0, 0.029, 0.27], [-0.005, 0.085, 0.81], [-0.015, 0.1],
      [-0.034, 0.1, 0.86], [-0.048, 0.083, 0.16],
    ], { segs: 8, brush: 'along' }), brass());
    frame.add(loft(disc(0.091), [
      [0, 0.082, 0.22], [-0.009, 0.107, 0.63], [-0.031, 0.134, 0.86], [-0.067, 0.144],
    ], { segs: 9, cap: true }), statusJewel());
    frame.screws([[0, -0.346], [0, 0.346]], 0.037, brass(), blued(), 0.032, 24);
    pedestalTrim(frame, stock);
    for (const mesh of frame.into(this.group, false)) mesh.matrixAutoUpdate = false;

    const pointer = slab([
      { x: -0.011, y: -0.058, r: 0.004 }, { x: 0.011, y: -0.058, r: 0.004 },
      { x: 0.003, y: 0.385, r: 0.001 }, { x: -0.003, y: 0.385, r: 0.001 },
    ], 0.005, 0.0007, { segs: 2 });
    this.pointers = new THREE.InstancedMesh(pointer, rubber(), 2);
    this.pointers.name = 'service-needles';
    this.pointers.frustumCulled = false;
    this.group.add(this.pointers);
    this.apply();
  }

  private face(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.05, roughness: 0.81 });
    const q = uv();
    const p = vec2(q.x.sub(0.5).mul(W), q.y.mul(2).fract().sub(0.5).mul(H));
    const ink = crisp(texture(scaleSheet())).rgb;
    const edge = min(float(H / 2).sub(abs(p.y)), float(W / 2).sub(abs(p.x)));
    const shadow = smoothstep(0, 0.092, edge).mul(0.47).add(0.52);
    const dir = mix(this.tilt.zw, this.tilt.xy, step(0, positionGeometry.x));
    const d = p.sub(vec2(0.004, PIVOT - 0.011));
    const dist = length(d.sub(dir.mul(dot(dir, d).clamp(0, 0.38))));
    const penumbra = float(1).sub(exp(dist.mul(78).pow2().negate()).mul(0.39));
    const glow = exp(p.y.sub(0.063).mul(4).pow2().negate()).mul(0.63).add(0.78);
    const paper = ink.mul(shadow).mul(penumbra);
    m.colorNode = paper.mul(0.45);
    m.emissiveNode = paper.mul(color('#FFEAC3')).mul(glow).mul(TABLE_LIGHT.frontFill);
    m.name = 'service:ivory';
    return m;
  }

  setScore(player: PlayerId, count: number): void {
    this.targets[player] = THREE.MathUtils.clamp(count, 0, MAX_SCORE);
  }

  private apply(): void {
    for (let i = 0; i < 2; i++) {
      const a = zeroToSeven(THREE.MathUtils.clamp(this.springs[i]!.x, 0, MAX_SCORE));
      this.tilt.value.setComponent(i * 2, Math.sin(a));
      this.tilt.value.setComponent(i * 2 + 1, Math.cos(a));
      this.pointers.setMatrixAt(i, this.pose.makeRotationZ(-a).setPosition(i ? -X : X, PIVOT, 0.089));
    }
    this.pointers.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, eye: THREE.Vector3, still: boolean): void {
    // The line from the top rear arris to the outermost bezel has slope > 0.94.
    // From a steeper overhead view the upper edge can peek over the casting.
    // In front, cull only within the width of the plinth that hides the lower duct.
    const setback = eye.z - (TABLE.minZ + 0.12);
    this.group.visible = eye.z <= PLINTH.z || Math.abs(eye.x) >= PLINTH.w / 2
      || eye.y < TABLE.bottomY || eye.y >= setback * 0.94;
    let dirty = false;
    for (let i = 0; i < 2; i++) {
      const spring = this.springs[i]!, end = this.targets[i]!;
      if (spring.x === end && spring.v === 0) continue;
      if (still || !this.group.visible) spring.set(end);
      else spring.step(end, dt);
      dirty = true;
    }
    if (dirty) this.apply();
  }
}
