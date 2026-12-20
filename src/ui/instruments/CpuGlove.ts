import * as THREE from 'three/webgpu';
import { dot, mix, normalGeometry, normalView, positionGeometry, positionViewDirection, smoothstep as ramp, vec3 } from 'three/tsl';
import { Assembly } from './machining';

const { lerp, smoothstep } = THREE.MathUtils;

// The second pass is a smaller echo of the first.
function amplitude(wave: number, phase: number): number {
  return wave * (1 - 0.245 * smoothstep(phase, 4.7, 7.1));
}

// Four palm sections, each with a front and back point at every finger boundary.
// Extrude the thumb out of the side so the web stays continuous as the hand opens.
const palm = [
  [-0.025, 0.095, 0.067],
  [0.048, 0.15, 0.103],
  [0.146, 0.184, 0.095],
  [0.203, 0.18, 0.063],
];
const pads = [
  // base X/Y, length, radius, splay when open
  [-0.135, 0.191, 0.211, 0.049, -0.29],
  [-0.045, 0.202, 0.25, 0.05, -0.08],
  [0.045, 0.194, 0.219, 0.048, 0.113],
  [0.135, 0.17, 0.168, 0.044, 0.356],
  [-0.145, 0.095, 0.182, 0.065, -1.21],
];
const profile = [[0.21, 0.98], [0.56, 1], [0.8, 1], [0.956, 0.72], [1, 0.26]];
const corners = [[-1, -1], [-1, 1], [1, 1], [1, -1]];

function gloveFaces(): number[][] {
  const faces: number[][] = [];
  const join = (base: number[], tip: number[], openThumb = false): void => {
    for (let i = openThumb ? 1 : 0; i < base.length; i++) {
      const j = (i + 1) % base.length;
      faces.push([base[i], base[j], tip[j], tip[i]]);
    }
  };
  const border = [0, 1, 3, 5, 7, 9, 8, 6, 4, 2];
  const rows = palm.map((_, row) => border.map(i => i + row * border.length));
  for (let i = 1; i < rows.length; i++) join(rows[i - 1], rows[i], i === 2);
  let next = palm.length * border.length;
  const roots: number[][] = [];
  for (let i = 0; i < 8; i += 2) {
    const cap = [i, i + 1, i + 3, i + 2];
    roots.push(cap.map(v => v + next - border.length));
    faces.push(cap.reverse());
  }
  // The missing side face in the second band is the thumb socket.
  roots.push([rows[1][0], rows[1][1], rows[2][1], rows[2][0]]);
  for (let ring of roots) {
    for (let i = 0; i < profile.length; i++) {
      const tip = [next, next + 1, next + 2, next + 3];
      join(ring, tip);
      ring = tip;
      next += 4;
    }
    faces.push(ring);
  }
  return faces;
}

// Compile a Catmull–Clark pass once for both gloves. Only positions change
// during the wave, so no adjacency work or geometry allocation in the frame loop.
function subdivision(faces: number[][]) {
  const count = Math.max(...faces.flat()) + 1;
  const neighbors = Array.from({ length: count }, () => [] as number[]);
  const edgeMap = new Map<number, number>();
  const edges: number[][] = [];
  const quads: number[][] = [];
  faces.forEach((face, f) => {
    const center = count + f;
    const ring = face.map((a, i) => {
      const b = face[(i + 1) % 4];
      neighbors[a].push(b, center);
      const key = Math.min(a, b) * count + Math.max(a, b);
      let id = edgeMap.get(key);
      if (id === undefined) {
        id = edges.length;
        edges.push([a, b]);
        edgeMap.set(key, id);
      }
      edges[id].push(center);
      return count + faces.length + id;
    });
    face.forEach((v, i) => quads.push([v, ring[i], center, ring[(i + 3) % 4]]));
  });

  function centers(indices: number[][], src: Float32Array, dst: Float32Array, offset: number): void {
    let dstIndex = offset * 3;
    for (let i = 0; i < indices.length; i++) {
      const q = indices[i];
      for (let k = 0; k < 3; k++) {
        dst[dstIndex++] = (src[q[0] * 3 + k] + src[q[1] * 3 + k] + src[q[2] * 3 + k] + src[q[3] * 3 + k]) * 0.25;
      }
    }
  }
  function refine(src: Float32Array, dst: Float32Array): void {
    dst.set(src);
    centers(faces, src, dst, count);
    centers(edges, dst, dst, count + faces.length);
    for (let i = 0; i < count; i++) {
      const adjacent = neighbors[i];
      const n = adjacent.length / 2;
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        for (let j = 0; j < adjacent.length; j += 2) {
          sum += src[adjacent[j] * 3 + k] + dst[adjacent[j + 1] * 3 + k];
        }
        dst[i * 3 + k] = src[i * 3 + k] * (1 - 2 / n) + sum / (n * n);
      }
    }
  }
  return { quads, count, size: count + faces.length + edges.length, refine };
}

const coarse = subdivision(gloveFaces());
const fine = subdivision(coarse.quads);
const triangles = fine.quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
const cage = new Float32Array(coarse.count * 3);
const intermediate = new Float32Array(coarse.size * 3);

// The palm stays fixed in wrist space. Only rewrite the five sweeps when posing.
function buildPalm(): number {
  let i = 0;
  for (const [height, width, depth] of palm) {
    for (let col = -2; col <= 2; col++) {
      const x = col / 2;
      const y = height - Math.max(height, 0) * x * x * (x > 0 ? 0.19 : 0.08);
      for (let side = -1; side <= 1; side += 2) {
        cage[i++] = x * width;
        cage[i++] = y;
        cage[i++] = side * depth * (1 - 0.24 * x * x);
      }
    }
  }
  return i;
}
const fingerStart = buildPalm();

class GloveSurface extends THREE.BufferGeometry {
  private readonly points = new Float32Array(fine.size * 3);
  private lastGrip = -1;
  private lastWave = -1;
  private lastPhase = -1;

  constructor() {
    super();
    this.setAttribute('position', new THREE.BufferAttribute(this.points, 3).setUsage(THREE.DynamicDrawUsage));
    this.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.points.length), 3).setUsage(THREE.DynamicDrawUsage));
    this.setIndex(triangles);
    this.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.16, 0.09), 0.46);
  }

  bend(grip: number, wave: number, phase: number): void {
    if (grip === this.lastGrip && wave === this.lastWave && phase === this.lastPhase) return;
    this.lastGrip = grip;
    this.lastWave = wave;
    this.lastPhase = phase;
    const strength = amplitude(wave, phase);
    const lag = 0.047 * strength * Math.sin(phase - 0.7);
    let i = fingerStart;
    // A closing ripple travels from pinky to index. The thumb folds in
    // opposition, a little earlier to clear the visor on the inward stroke.
    for (let finger = 0; finger < pads.length; finger++) {
      const [baseX, baseY, length, radius, angle] = pads[finger];
      const thumb = finger === 4;
      const flex = smoothstep(grip, 0.045 * (4 - finger), 1);
      const beat = phase + (thumb ? 0.98 : (finger - 1.5) * 0.54);
      const fold = strength * smoothstep(-Math.cos(beat), -0.56, 0.99);
      const spread = thumb ? lerp(angle, -1.425, flex) + 0.49 * fold
        : angle * (0.29 + 0.71 * wave - 0.58 * fold) - lag;
      const sx = Math.sin(spread), sy = Math.cos(spread);
      let x = baseX, y = baseY, z = thumb ? 0.028 * flex : 0;
      let t = 0;
      for (const [end, thickness] of profile) {
        const u = (end + t) * 0.5;
        // The middle joint and tip follow the knuckle, even as the hand opens.
        const bend = strength * smoothstep(-Math.cos(beat - 0.48 * u), -0.56, 0.99);
        const curl = thumb ? lerp(0.35 + 0.32 * u, 0.28 + 0.89 * u, flex) + bend * (0.37 + 0.48 * u)
          : 0.028 + 0.14 * u + flex * (0.22 + 1.91 * u) + bend * (0.255 + 1.645 * u);
        const c = Math.cos(curl), s = Math.sin(curl);
        const step = length * (end - t) * (thumb ? 1 - 0.16 * wave : 1);
        t = end;
        x += sx * c * step;
        y += sy * c * step;
        z += s * step;
        for (const [across, deep] of corners) {
          const r = radius * thickness;
          cage[i++] = x + r * (across * sy - deep * sx * s);
          cage[i++] = y - r * (across * sx + deep * sy * s);
          cage[i++] = z + r * deep * c;
        }
      }
    }
    coarse.refine(cage, intermediate);
    fine.refine(intermediate, this.points);
    this.getAttribute('position').needsUpdate = true;
    this.computeVertexNormals();
  }
}

// A cool shadow and a narrow ink-blue rim separate the glove from the ivory headset.
export function gloveMaterials() {
  const ink = new THREE.MeshBasicNodeMaterial({ color: '#0A2046', fog: false, side: THREE.BackSide });
  ink.name = 'title-cpu-gloves-outline';
  ink.positionNode = positionGeometry.add(normalGeometry.mul(0.0065));
  const pearl = new THREE.MeshBasicNodeMaterial({ fog: false });
  pearl.name = 'title-cpu-gloves';
  const light = dot(normalView, vec3(-0.36, 0.54, 0.76));
  const facing = dot(normalView, positionViewDirection).abs();
  const shade = mix(vec3(0.13, 0.28, 0.58), vec3(1.12, 1.04, 0.88), ramp(-0.21, 0.76, light));
  pearl.colorNode = mix(vec3(0.006, 0.025, 0.085), shade, ramp(0.045, 0.38, facing));
  return { pearl, ink };
}

function turned(section: [number, number][]): THREE.LatheGeometry {
  return new THREE.LatheGeometry(section.map(([radius, height]) => new THREE.Vector2(radius, height)), 20);
}

export class CpuGlove {
  readonly group = new THREE.Group();
  private readonly wrist = new THREE.Group();
  private readonly arm = new THREE.Group();
  private readonly forearm = new THREE.Group();
  private readonly shoulder = new THREE.Vector3();
  private readonly elbow = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly axis = new THREE.Vector3();
  private readonly glove = new GloveSurface();

  constructor(
    private readonly side: -1 | 1,
    finish: ReturnType<typeof gloveMaterials>, blue: THREE.Material, rubber: THREE.Material, led: THREE.Material,
  ) {
    this.shoulder.set(side * 0.295, -0.207, -0.44);
    this.group.add(this.arm, this.forearm, this.wrist);
    // Both arm segments run along +Y. The elbow is the pivot of the forearm.
    const upper = turned([[0, 0], [0.07, 0], [0.075, 0.74], [0.066, 0.96], [0, 1]]);
    const lower = turned([[0, -0.22], [0.053, -0.16], [0.074, -0.03], [0.081, 0.26],
      [0.086, 0.79], [0.077, 0.93], [0, 1]]);
    this.arm.add(new THREE.Mesh(upper, blue));
    this.forearm.add(new THREE.Mesh(lower, blue));

    const cuff = new Assembly();
    cuff.add(new THREE.SphereGeometry(0.079, 16, 10), rubber, 0, -0.035);
    cuff.add(turned([[0, -0.073], [0.087, -0.073], [0.11, -0.054], [0.116, -0.018],
      [0.113, 0.006], [0.1, 0.025], [0, 0.025]]), blue);
    cuff.add(new THREE.TorusGeometry(0.112, 0.009, 8, 24).rotateX(Math.PI / 2), led, 0, -0.033);
    cuff.into(this.wrist, false);
    this.wrist.add(new THREE.Mesh(this.glove, finish.ink), new THREE.Mesh(this.glove, finish.pearl));
    this.glove.bend(1, 0, 0);
  }

  private link(part: THREE.Group, from: THREE.Vector3, to: THREE.Vector3, size: number): void {
    this.axis.subVectors(to, from);
    part.position.copy(from);
    part.scale.set(size, this.axis.length(), size);
    part.quaternion.setFromUnitVectors(this.up, this.axis.normalize());
  }

  pose(pop: number, wave: number, phase: number, nod: number): void {
    const { side, wrist } = this;
    const out = smoothstep(pop, side < 0 ? 0 : 0.09, 0.8);
    this.group.visible = out > 0.001;
    if (!this.group.visible) return;
    const grip = smoothstep(pop, 0.19, 0.96) * (1 - wave);
    // The elbow leads the wrist, then the palm rolls forward into the curl.
    const strength = amplitude(wave, phase);
    const swing = strength * Math.sin(phase);
    const lead = strength * Math.sin(phase + 0.64);
    const dip = strength * (0.5 - 0.5 * Math.cos(phase + 0.58));
    this.elbow.set(side * (0.39 + 0.117 * wave - 0.043 * strength * Math.sin(phase + 1.2)),
      -0.32 - 0.032 * wave + 0.017 * lead, -0.34 + 0.14 * wave + 0.042 * dip);
    // Arc out around the visor before rotating the palm towards the player.
    const reach = 0.229 * wave + 0.233 * wave * (1 - wave);
    // Keep the outside stroke tighter so the pinky clears the button label.
    const roll = swing * (0.202 + 0.06 * swing);
    wrist.position.set(
      side * (0.285 + 0.07 * out + reach - 0.011 * lead - 0.021 * swing * swing),
      -0.225 - 0.054 * out + 0.164 * wave - 0.048 * dip - 0.012 * nod,
      -0.377 + 0.207 * out + 0.215 * wave + 0.045 * dip,
    );
    this.link(this.arm, this.shoulder, this.elbow, out);
    this.link(this.forearm, this.elbow, wrist.position, out);
    const size = out * (0.955 - 0.034 * wave);
    wrist.scale.set(side * size, size, size);
    wrist.rotation.set(1.37 - 1.4 * wave + 0.22 * dip, -side * 0.09 + 0.28 * wave + 0.16 * lead,
      side * 0.055 + roll, 'ZYX');
    this.glove.bend(grip, wave, phase);
  }
}
