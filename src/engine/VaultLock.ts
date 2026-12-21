import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, color, dot, exp, float, length, max, mix, normalWorld,
  Fn, positionGeometry, positionPrevious, positionWorld, smoothstep, texture, uniform, varying, vec2, vec3,
} from 'three/tsl';
import { tableTextures } from './tableTextures';
import { VAULT } from './vault';
import { FONT_COND, FONT_MONO } from './textures';
import { screw } from '../ui/instruments/machining';

const PI = Math.PI;
const TAU = 2 * PI;
const GAP = 0.036;
const FACE = VAULT.radius + 0.43;
const HATCH = [PI / 6, 5 * PI / 6, 7 * PI / 6, 11 * PI / 6];
const DUSK = '#1D2127', INK = '#090B10', IRON = '#50565A', SLATE = '#3A4048';
const BRASS = '#AB834E', PALE = '#D5B282', NICKEL = '#CABDA6', BLUE = '#1E3D58';

/**
 * One drawing in the local XY plane of the leaves. Red cuts into metal, green is a gold-filled
 * stamp and blue is ambient occlusion below the slides. Only the faces at the right depth read it.
 */
function engravings(): THREE.CanvasTexture {
  const size = 1536;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, size, size);
  c.translate(size / 2, size / 2);
  const px = size / (2 * FACE);
  c.scale(px, px);
  const stroke = (r: number, w: number, rgb: string): void => {
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.strokeStyle = rgb;
    c.lineWidth = w;
    c.stroke();
  };
  const hair = '#c00000', foil = '#00dc00';
  for (const r of [0.83, 1.12, 1.6, 1.68, 2.71, 2.78, 3.14, 3.51, 3.555, 3.87, 4.12]) stroke(r, 0.015, hair);
  for (const r of [1.71, 2.685, 2.805, 3.165, 3.575, 3.85]) stroke(r, 0.012, '#008600');
  for (let i = 0; i < 180; i++) {
    c.save();
    c.rotate(i * TAU / 180);
    const l = i % 15 === 0;
    const h = l ? 0.293 : i % 5 === 0 ? 0.195 : 0.096;
    const w = l ? 0.038 : i % 5 === 0 ? 0.022 : 0.014;
    c.fillStyle = hair;
    c.fillRect(-w / 2, -3.18 - h, w, h);
    if (l) {
      c.beginPath();
      c.moveTo(-0.049, -3.47);
      c.lineTo(0.049, -3.47);
      c.lineTo(0, -3.38);
      c.fill();
    } else if (i % 5 === 0) {
      c.beginPath();
      c.arc(0, -3.438, 0.022, 0, TAU);
      c.fill();
    }
    if (i % 3 === 0) {
      c.fillRect(-0.018, -4.11, 0.036, l ? 0.13 : 0.07);
      c.fillStyle = '#005600';
      c.fillRect(-0.011, -1.84, 0.022, i % 9 === 0 ? 0.095 : 0.048);
    }
    c.restore();
  }

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // The dozen positions of the outer ring have a numbered witness in the land between
  // each pair of long strokes. Leave the openings for the two tongues unobstructed.
  for (let i = 0; i < 12; i++) {
    c.save();
    c.rotate((i + 0.5) * TAU / 12);
    c.translate(0, -3.417);
    c.scale(1 / 200, 1 / 200);
    c.fillStyle = '#b60000';
    c.font = 'bold 22px ' + FONT_MONO;
    c.fillText(String(i + 1).padStart(2, '0'), 0, 0);
    c.restore();
  }
  // The annular lands under the stud heads, a burnished rim and the scribed centres of
  // the two halves. These shadows should read in the no-AO path as well.
  for (let i = 0; i < 36; i++) {
    c.save();
    c.rotate((i + 0.5) * TAU / 36);
    for (const [at, r] of [[3.93, 0.085], [1.034, 0.138]] as const) {
      if (at < 2 && i % 3 !== 1) continue;
      c.beginPath();
      c.arc(0, -at, r, 0, TAU);
      c.fillStyle = '#000083';
      c.fill();
      c.lineWidth = 0.009;
      c.strokeStyle = '#cb0000';
      c.stroke();
    }
    c.restore();
  }
  stroke(0.73, 0.012, '#720000');
  stroke(0.693, 0.007, '#880000');
  stroke(0.152, 0.009, '#8e0000');
  for (const side of [-1, 1]) {
    c.fillStyle = '#8f0000';
    c.fillRect(side * 0.57, -0.008, side * 0.102, 0.016);
    c.fillRect(side * 0.617, -0.044, side * 0.01, 0.088);
  }
  c.fillStyle = foil;
  // Scale the type separately. Chromium rounds subpixel font sizes.
  c.save();
  c.scale(1 / 200, 1 / 200);
  c.font = '900 128px ' + FONT_COND;
  c.fillText('07', 447, -1, 142);
  c.font = 'bold 19px ' + FONT_MONO;
  c.fillText('C A V E A U', 447, 66, 132);
  c.font = 'bold 24px ' + FONT_MONO;
  c.fillText('ARCHIVE', -449, 52);
  c.restore();
  c.save();
  c.translate(-2.245, -0.07);
  c.transform(1, 0, -0.38, 1, 0, 0);
  for (const x of [-0.168, 0.032]) c.fillRect(x, -0.193, 0.136, 0.386);
  c.restore();

  // Stamped alignment marks either side of the lock. The line-up is vertical when the dogs are home.
  for (const s of [-1, 1]) {
    for (const sign of [-1, 1]) {
      c.save();
      c.scale(sign, s);
      c.fillStyle = '#008700';
      c.fillRect(1.95, 0.464, 0.505, 0.012);
      for (let i = 0; i < 9; i++) c.fillRect(2.093 + i * 0.035, 0.51, 0.019, 0.06);
      c.restore();
    }
  }
  // The rasters on the doors only darken what sits behind a long box section.
  for (const a of [...HATCH, PI / 2, -PI / 2]) {
    c.save();
    c.rotate(a);
    c.fillStyle = '#0000cb';
    c.shadowColor = '#0000ff';
    c.shadowBlur = 0.14 * px;
    c.shadowOffsetY = 0.064 * px;
    c.fillRect(1.29, -0.35, 1.73, 0.7);
    c.shadowBlur = 0;
    c.shadowColor = 'transparent';
    // Tooling on the broad sliding tongues. The metal below this area is permanently
    // covered by the guide. The same coordinates on the nickel face move with the slide.
    if (Math.abs(Math.cos(a)) > 0.1) {
      c.strokeStyle = '#a600cc';
      c.lineWidth = 0.013;
      c.beginPath();
      c.roundRect(1.779, -0.193, 1.178, 0.386, 0.046);
      c.stroke();
      c.fillStyle = '#ae00cc';
      for (let j = 0; j < 17; j++) {
        const h = j % 4 === 0 ? 0.067 : 0.032;
        const x = 1.832 + j * 0.049;
        c.fillRect(x, -0.172, 0.012, h);
        c.fillRect(x, 0.172 - h, 0.012, h);
      }
      c.fillRect(1.84, -0.008, 0.71, 0.016);
      c.beginPath();
      c.arc(2.823, 0, 0.119, 0, TAU);
      c.stroke();
    }
    c.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'vault:graduations';
  map.anisotropy = 4;
  return map;
}

type Band = [radius: number, depth: number];
type Surface = [finish: string, light: number, turned?: number, printed?: number, luminous?: number];

/** Radial section, cut along a plane on either side of the slit. A constant-width cut is
 * important on the front boss, where a simple missing arc would taper down to a point. */
function halves(outer: Band, inner: Band): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], nor: number[] = [];
  const dr = outer[0] - inner[0], dz = inner[1] - outer[1];
  const k = 1 / Math.hypot(dr, dz);
  for (const sign of [-1, 1]) {
    const tri = (a: number, b: number, c: number) => sign > 0 ? idx.push(a, b, c) : idx.push(a, c, b);
    // Each diameter owns its sampling rate. Neighbouring shoulders therefore share the exact
    // same contour even where a broad face runs down to a much smaller inner radius.
    const arc = ([r, z]: Band) => {
      const n = r === GAP ? 0 : Math.max(19, Math.ceil(r * 19));
      const first = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const a = n ? (2 * i / n - 1) * Math.acos(GAP / r) : 0;
        const x = sign * Math.cos(a), y = Math.sin(a);
        pos.push(x * r, y * r, z);
        nor.push(x * dz * k, y * dz * k, dr * k);
      }
      return { n, first };
    };
    const a = arc(outer), b = arc(inner);
    let i = 0, j = 0;
    while (i < a.n || j < b.n) {
      // Walk both arcs in angular order. At the boss the inner arc is a single point.
      if ((i + 1) * b.n <= (j + 1) * a.n && i < a.n) {
        tri(a.first + i, a.first + i + 1, b.first + j);
        i++;
      } else {
        tri(a.first + i, b.first + j + 1, b.first + j);
        j++;
      }
    }
    // Return the edge of each leaf into the depth of the slit. No bridge across the cut.
    if (!dr) continue;
    for (const side of [-1, 1]) {
      const y1 = side * Math.sqrt(outer[0] ** 2 - GAP ** 2);
      const y2 = side * Math.sqrt(inner[0] ** 2 - GAP ** 2);
      const o = pos.length / 3, x = sign * GAP;
      pos.push(x, y1, 0.02, x, y2, 0.02, x, y2, inner[1], x, y1, outer[1]);
      for (let l = 0; l < 4; l++) nor.push(-sign, 0, 0);
      if (side > 0) { tri(o, o + 1, o + 2); tri(o, o + 2, o + 3); }
      else { tri(o, o + 2, o + 1); tri(o, o + 3, o + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** All pieces share a single indexed mesh. Travel is measured in the plane of the door,
 * so the satin metal on a bolt follows it when it retracts into its sleeve. */
class LockParts {
  private positions: number[] = [];
  private normals: number[] = [];
  private palette: number[] = [];
  private finish: number[] = [];
  private travel: number[] = [];
  private indices: number[] = [];
  private col = new THREE.Color();

  put(g: THREE.BufferGeometry, surface: Surface, x = 0, y = 0, z = 0, angle = 0, stroke = 0): void {
    const n = this.positions.length / 3;
    if (angle) g.rotateZ(angle);
    const p = g.getAttribute('position'), v = g.getAttribute('normal');
    const [hex, light, lathe = 0, marks = 0, lamp = 0] = surface;
    const c = this.col.set(hex);
    const dx = stroke * Math.cos(angle), dy = stroke * Math.sin(angle);
    for (let i = 0; i < p.count; i++) {
      this.positions.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z);
      this.normals.push(v.getX(i), v.getY(i), v.getZ(i));
      this.palette.push(c.r, c.g, c.b);
      this.finish.push(light, lathe, marks, lamp);
      this.travel.push(dx, dy);
    }
    const idx = g.getIndex()!;
    for (let i = 0; i < idx.count; i++) this.indices.push(n + idx.getX(i));
    g.dispose();
  }

  turn(a: Band, b: Band, hex: string, wash: number, marks = 0): void {
    this.put(halves(a, b), [hex, wash, 1, marks]);
  }

  bar(a: number, r: number, offset: number, z: number, w: number, h: number, d: number,
      surface: Surface, stroke = 0, bevel = 0): void {
    const c = Math.cos(a), s = Math.sin(a);
    const g = new THREE.BoxGeometry(w, h, d);
    if (bevel > 0) {
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > 0) {
          pos.setX(i, pos.getX(i) * (1 - 2 * bevel / w));
          pos.setY(i, pos.getY(i) * (1 - 2 * bevel / h));
        }
      }
      g.computeVertexNormals();
    }
    this.put(g, surface, r * c - offset * s, r * s + offset * c, z, a, stroke);
  }

  pin(a: number, r: number, z: number, radius: number, drive = 0, dy = 0): void {
    const c = Math.cos(a), s = Math.sin(a);
    const x = r * c - dy * s, y = r * s + dy * c;
    if (radius >= 0.08) {
      // Real recessed sockets on the twelve studs of the boss and the four broad bolts.
      const { seat, head } = screw(radius * 0.87, r + dy + 3 * a, 12);
      this.put(seat, [PALE, 0.92], x, y, z, a, drive);
      this.put(head, [BLUE, 0.61], x, y, z, a, drive);
      return;
    }
    this.put(new THREE.CircleGeometry(radius * 1.22, 10), [INK, 0.24], x, y, z + 0.002, a, drive);
    const head = new THREE.CylinderGeometry(radius * 0.76, radius, radius * 0.44, 8, 1, true);
    this.put(head.rotateX(PI / 2), [PALE, 0.82], x, y, z + radius * 0.22, a, drive);
    this.put(new THREE.CircleGeometry(radius * 0.76, 8), [BRASS, 0.67], x, y, z + radius * 0.44, a, drive);
    this.put(new THREE.CircleGeometry(radius * 0.46, 6), [BLUE, 0.31], x, y, z + radius * 0.44 + 0.002, a, drive);
  }

  bake(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('alloy', new THREE.Float32BufferAttribute(this.palette, 3));
    g.setAttribute('polish', new THREE.Float32BufferAttribute(this.finish, 4));
    g.setAttribute('travel', new THREE.Float32BufferAttribute(this.travel, 2));
    g.setIndex(this.indices);
    return g;
  }
}

/** Deeply stepped door with a shrink-fit outer sleeve, a toothed race and a central split boss.
 * The two vertical bolts have twin, narrower tongues, one on each leaf of the door. */
function works(): THREE.BufferGeometry {
  const b = new LockParts();
  let end: Band = [FACE, 0.02];
  const next = (r: number, z: number, metal: string, light: number, print = 0): void => {
    const from = end;
    end = [r, z];
    b.turn(from, end, metal, light, print);
  };
  next(FACE, 0.45, INK, 0.26);
  next(4.234, 0.54, IRON, 0.48);
  next(4.163, 0.54, SLATE, 0.5);
  next(4.142, 0.502, BRASS, 0.72);
  next(4.08, 0.502, INK, 0.19);
  next(4.025, 0.608, IRON, 0.64);
  next(3.811, 0.608, SLATE, 0.55, 1);
  next(3.782, 0.56, NICKEL, 0.45);
  next(3.706, 0.56, DUSK, 0.3);
  next(3.657, 0.71, SLATE, 0.47);
  next(3.58, 0.71, DUSK, 0.32);
  next(3.546, 0.753, PALE, 0.93);
  next(3.136, 0.753, BRASS, 0.84, 1);
  next(3.1, 0.72, PALE, 0.98);
  next(3.1, 0.5, DUSK, 0.36);
  next(2.78, 0.5, INK, 0.17);
  next(2.765, 0.58, BRASS, 0.65);
  next(2.722, 0.58, IRON, 0.4);
  next(2.69, 0.515, DUSK, 0.29);
  next(1.71, 0.515, IRON, 0.48, 1);
  next(1.67, 0.59, PALE, 0.36);
  next(1.56, 0.59, SLATE, 0.5, 1);
  next(1.53, 0.56, INK, 0.25);
  next(1.45, 0.56, DUSK, 0.26);
  next(1.384, 0.72, IRON, 0.53);
  next(1.26, 0.72, SLATE, 0.5);
  next(1.21, 0.804, INK, 0.37);
  next(1.181, 0.84, PALE, 0.8);
  next(0.907, 0.84, BRASS, 0.66, 1);
  next(0.892, 0.814, DUSK, 0.31);
  next(0.847, 0.814, INK, 0.34);
  next(0.823, 0.89, NICKEL, 0.59);
  next(0.78, 0.919, PALE, 0.9);
  next(GAP, 0.919, NICKEL, 0.81, 1);
  // 36 rollers around the split outer race. No moving part bridges the centre line.
  for (let i = 0; i < 36; i++) {
    const a = TAU * (i + 0.5) / 36;
    b.pin(a, 3.93, 0.608, 0.054);
    if (i % 3 === 1) b.pin(a, 1.034, 0.84, 0.088);
  }
  for (let i = 0; i < 120; i++) {
    const a = TAU * (i + 0.5) / 120;
    const tooth = Math.abs(Math.cos(a)) < 0.044 ? 0.07 : 0.092;
    b.bar(a, 2.946, 0, 0.576, 0.224, tooth, 0.152, [i % 5 === 0 ? PALE : BRASS, 0.59], 0, 0.018);
  }

  for (const a of [...HATCH, PI / 2, -PI / 2]) {
    const split = Math.abs(Math.cos(a)) < 0.1;
    const h = split ? 0.341 : 0.728;
    for (const mid of split ? [-0.217, 0.217] : [0]) {
      // The guide is fixed in the leaf. The tongue and its face are one sliding carriage.
      b.bar(a, 2.314, mid, 0.639, 1.905, h, 0.23, [DUSK, 0.58], 0, 0.035);
      b.bar(a, 2.285, mid, 0.771, 1.804, h - 0.074, 0.055, [INK, 0.21]);
      for (const s of [-1, 1]) {
        b.bar(a, 2.324, mid + s * (h / 2 - 0.047), 0.815, 1.733, 0.04, 0.068, [BRASS, 0.74]);
      }
      const stroke = -0.262, width = h - 0.158;
      b.bar(a, 2.326, mid, 0.857, 1.702, width, 0.098, [SLATE, 0.64], stroke);
      b.bar(a, 2.369, mid, 0.934, 1.384, width, 0.072, [PALE, 0.71], stroke, 0.031);
      b.bar(a, 2.369, mid, 0.975, 1.279, width - 0.079, 0.012, [NICKEL, 0.63, 0, split ? 0 : 2], stroke);
      b.pin(a, 2.823, 0.982, split ? 0.056 : 0.086, stroke, mid);
      // Bridge the channel with a hollow keeper. Its underside clears the moving nickel
      // plate by 0.017, including at the stops. The outer shoulders locate the guide.
      for (const s of [-1, 1]) {
        b.bar(a, 1.494, mid + s * (width / 2 + 0.049), 0.864, 0.292, 0.071, 0.28, [DUSK, 0.63]);
        b.bar(a, 3.212, mid + s * (width / 2 + 0.043), 0.825, 0.142, 0.062, 0.135, [IRON, 0.68], 0, 0.012);
      }
      b.bar(a, 1.494, mid, 1.039, 0.301, h + 0.016, 0.082, [IRON, 0.74], 0, 0.022);
      b.bar(a, 1.561, mid, 1.084, 0.025, h - 0.074, 0.012, [PALE, 0.75]);
      b.bar(a, 1.398, mid, 1.084, 0.014, h - 0.074, 0.012, [DUSK, 0.39]);
      b.bar(a, 3.214, mid, 0.796, 0.066, width, 0.09, ['#A66B29', 0.62, 0, 0, 2]);
      if (!split) {
        b.pin(a, 1.464, 1.081, 0.047, 0, 0.207);
        b.pin(a, 1.464, 1.081, 0.047, 0, -0.207);
      }
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    const r = VAULT.lampRadius;
    b.bar(a, r, 0, 0.714, 0.48, 0.84, 0.279, [DUSK, 0.41], 0, 0.056);
    b.bar(a, r, 0, 0.875, 0.378, 0.736, 0.056, [PALE, 0.86], 0, 0.022);
    b.bar(a, r, 0, 0.909, 0.263, 0.635, 0.026, [INK, 0.32]);
    b.bar(a, r, 0, VAULT.lampDepth - 0.014, 0.161, 0.543, 0.028, ['#FFCA79', 0.67, 0, 0, 1], 0, 0.012);
    for (const s of [-1, 1]) {
      b.bar(a, r, 0.464 * s, 0.659, 0.221, 0.212, 0.209, [DUSK, 0.49], 0, 0.024);
      b.pin(a, r, 0.764, 0.047, 0, s * 0.477);
    }
  }
  return b.bake();
}

/** A single draw confined to the back wall. A short pressure pulse retracts the six bolts;
 * the springs take longer to seat them again. Everything returns to rest even after a cut. */
export class VaultLock {
  readonly mesh: THREE.Mesh;
  readonly lift = uniform(0);
  private readonly previous = uniform(0);
  private pressure = 0;

  constructor(ambience: THREE.UniformNode<'float', number>) {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.79 });
    m.name = 'vault:split-lock';
    const alloy = attribute<'vec3'>('alloy', 'vec3');
    const polish = attribute<'vec4'>('polish', 'vec4');
    const stroke = attribute<'vec2'>('travel', 'vec2');
    // The temporal pass normally only sees rigid body motion. Supply the previous slider
    // extension as well so a stationary, extended bolt has exactly zero local velocity.
    m.positionNode = Fn(() => {
      positionPrevious.assign(positionGeometry.add(vec3(stroke.mul(this.previous), 0)));
      return positionGeometry.add(vec3(stroke.mul(this.lift), 0));
    })();

    const face = varying(positionGeometry.xy);
    const radius = max(length(face), 0.024);
    const dir = face.div(radius);
    const mark = texture(engravings(), face.div(FACE * 2).add(0.5)).rgb.mul(polish.z.min(1));
    const scan = texture(tableTextures().tempered, face.div(2.06)).r.sub(0.382);
    const turning = texture(tableTextures().tempered, vec2(face.x.mul(0.27), radius.mul(1.71))).r.sub(0.382);
    const grain = mix(scan, turning, polish.y);
    const stock = mix(alloy, color('#F6D494'), mark.g);
    const shade = mark.b.mul(smoothstep(1.76, 1.14, polish.z));
    const join = smoothstep(GAP, GAP + 0.051, abs(face.x));
    const returnWall = abs(normalWorld.x).mul(smoothstep(GAP + 0.013, GAP, abs(face.x)));
    const open = float(1).sub(mark.r.mul(0.93)).mul(float(1).sub(shade.mul(0.94)))
      .mul(join.mul(0.21).add(0.79)).mul(float(1).sub(returnWall.mul(0.93)));
    const metal = stock.mul(grain.mul(3.9).add(1).max(0.16)).mul(open);
    const n = normalWorld;
    const eye = cameraPosition.sub(positionWorld).normalize();
    const lathe = abs(dot(dir, vec2(eye.x.mul(0.68).add(0.42), eye.y.mul(0.66).add(0.91)).normalize()));
    const spoke = lathe.pow(10).mul(1.05).add(lathe.pow(69).mul(1.38)).add(0.21);
    // The softbox overhead reflected in the turned stock. Keep the centre below the lamps.
    const turned = mix(float(1), spoke, polish.y.mul(smoothstep(3.94, 0.23, radius).mul(0.75).add(0.16)));
    const skim = max(n.y.mul(0.66).add(n.z.mul(0.49)).add(0.38), 0.12);
    const glow = smoothstep(-3.9, 3.6, face.y).mul(0.95).add(0.45);
    const sweep = eye.x.add(face.x.mul(0.17)).sub(eye.y.mul(0.82));
    const catchLight = exp(sweep.sub(0.178).mul(5.72).pow2().negate()).mul(0.72)
      .add(exp(sweep.add(0.74).mul(2.6).pow2().negate()).mul(0.31));
    const satin = float(0.76).add(catchLight).add(smoothstep(-1.65, 1.8, face.x).mul(0.21));
    const gold = color('#FFE4BE').mul(skim).mul(glow).mul(turned).mul(mix(satin, float(1), polish.y));
    const edge = color('#ABCDFF').mul(n.x.abs().mul(0.84).add(0.14));
    // Fold six sectors onto the nearest fixture for the amber halo in the chase.
    const radial = max(abs(face.x), abs(face.x).mul(0.5).add(abs(face.y).mul(Math.sqrt(3) / 2)));
    const along = face.dot(face).sub(radial.pow2()).max(0).sqrt();
    const d = radial.sub(VAULT.lampRadius).mul(2.45).pow2().add(along.sub(0.2).max(0).mul(1.9).pow2());
    const spot = smoothstep(0, 0.8, polish.w).mul(smoothstep(1.78, 1.24, polish.w));
    const indicator = smoothstep(1.25, 2, polish.w);
    const lamp = exp(d.mul(-1.74)).mul(0.88).add(spot.mul(1.26)).mul(this.lift.mul(1.72).add(1));
    const spill = color('#FFAC4A').mul(lamp).mul(metal.add(spot));
    const report = color('#FFB359').mul(this.lift.pow2()).mul(indicator).mul(3.1);
    m.colorNode = metal;
    m.roughnessNode = float(0.45).sub(polish.y.mul(0.13)).sub(grain.mul(1.25)).add(mark.r.mul(0.27)).clamp(0.22, 0.79);
    m.aoNode = open;
    m.emissiveNode = metal.mul(gold.add(edge)).mul(polish.x).add(spill).add(report).mul(ambience);
    const mesh = new THREE.Mesh(works(), m);
    mesh.name = 'vault-lock';
    mesh.position.set(0, VAULT.doorY, VAULT.back);
    mesh.onAfterRender = () => { this.previous.value = this.lift.value; };
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    this.mesh = mesh;
  }

  update(dt: number, thrust: number, still: boolean): void {
    if (still) this.pressure = this.lift.value = this.previous.value = 0;
    else {
      this.pressure = Math.max(this.pressure - dt * 1.38, Math.min(1, Math.abs(thrust) * 0.57));
      const target = THREE.MathUtils.smoothstep(this.pressure, 0, 0.69);
      this.lift.value = THREE.MathUtils.damp(this.lift.value, target, target < this.lift.value ? 11 : 15, dt);
      if (this.lift.value < 0.0001) this.lift.value = 0;
    }
  }
}
