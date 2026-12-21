import * as THREE from 'three/webgpu';
import { castingPart } from './casting';
import {
  abs, attribute, cameraPosition, color, dot, float, fract, length, max, mix,
  normalWorld, positionGeometry, positionWorld, reflect, smoothstep, texture, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clipped, slab } from '../ui/instruments/machining';
import { aaLine, emissiveMaterial, proceduralBump, TABLE_LIGHT } from './materials';
import { crisp } from './detail';
import { tableTextures } from './tableTextures';

const coal = '#181A1D', iron = '#3A3D42', gold = '#C79A62', edge = '#EDCF98';
const tau = Math.PI * 2;
const pivotHeight = 0.25;

/** A hanging Fresnel. The hanger turns about the cable, the lamp tilts about
 * the axle through the two brass trunnions. Each rigid body has a single draw. */
export function projector(origin: THREE.Vector3) {
  const lens = emissiveMaterial('#FFE9CF', 6);
  const hanger = new THREE.Group();
  const lamp = new THREE.Group();
  hanger.name = 'projector';
  lamp.name = 'lantern';
  hanger.position.set(origin.x, origin.y + pivotHeight, origin.z);
  hanger.add(lamp);

  const blanks: THREE.BufferGeometry[] = [];
  const cut = (g: THREE.BufferGeometry, x: number, y: number, z: number, hex: string, value: number) => {
    blanks.push(castingPart(g, hex, value).translate(x, y, z));
  };
  const shell = new THREE.MeshStandardNodeMaterial({ metalness: 0.78 });
  shell.name = 'lamp:baked-enamel';
  const base = attribute<'vec4'>('stock', 'vec4');
  const p = positionGeometry;
  const grain = crisp(texture(tableTextures().tempered,
    vec2(p.x.add(p.z.mul(0.54)), p.y.sub(p.z.mul(1.71))).mul(2.27))).r.sub(0.38);
  const albedo = base.xyz.mul(grain.mul(3.47).add(1).clamp(0.53, 1.41));
  const eye = cameraPosition.sub(positionWorld).normalize();
  const soft = max(dot(normalWorld, vec3(0.45, 0.53, 0.71)), 0);
  const reflection = reflect(eye.negate(), normalWorld);
  const strip = abs(reflection.x.sub(0.34));
  const edgeLight = smoothstep(0.0, 0.19, strip).oneMinus().mul(abs(reflection.z));
  const brass = smoothstep(0.21, 0.49, base.x);
  const shade = mix(float(1), float(0.57), brass);
  const fill = color('#FFF1DF').mul(soft.mul(0.89).add(0.33).mul(shade).add(edgeLight.mul(1.51))).mul(TABLE_LIGHT.foot);
  const light = lens.color.mul(lens.intensity).mul(normalWorld.y.negate().max(0).mul(0.067).add(0.024));
  shell.colorNode = albedo;
  shell.emissiveNode = albedo.mul(fill.add(light)).mul(base.w);
  shell.roughnessNode = float(0.43).sub(grain.mul(1.4)).clamp(0.23, 0.67);
  shell.normalNode = proceduralBump(grain.mul(0.0041));

  const batch = (parent: THREE.Object3D, name: string) => {
    const mesh = new THREE.Mesh(mergeGeometries(blanks)!, shell);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);
    for (const b of blanks) b.dispose();
    blanks.length = 0;
  };
  // Stress relief and stepped coupling under the ceiling rose.
  const cord = 17.24 - hanger.position.y - 0.91;
  cut(new THREE.CylinderGeometry(0.039, 0.039, cord, 12), 0, 0.91 + cord / 2, 0, iron, 0.51);
  for (const [bottom, top, y, h, tone, e] of [
    [0.154, 0.196, 0.771, 0.089, iron, 0.81], [0.202, 0.196, 0.833, 0.038, gold, 0.84],
    [0.156, 0.089, 0.898, 0.113, iron, 0.92], [0.098, 0.073, 1.008, 0.148, gold, 0.87],
    [0.065, 0.055, 1.104, 0.061, coal, 0.85],
  ] as const) cut(new THREE.CylinderGeometry(top, bottom, h, 32), 0, y, 0, tone, e);
  for (let k = 0; k < 5; k++) {
    cut(new THREE.CylinderGeometry(0.06, 0.06, 0.022, 16), 0, 1.135 + k * 0.04, 0, k ? iron : gold, 0.85);
  }
  // U-shaped yoke, circular bends tangent to the crossbar and both uprights.
  cut(new THREE.BoxGeometry(0.793, 0.047, 0.116), 0, 0.738, 0, gold, 0.86);
  for (const s of [-1, 1]) {
    const elbow = new THREE.TorusGeometry(0.207, 0.0235, 8, 12, Math.PI * 0.5);
    cut(elbow.scale(1, 1, 2.45).rotateZ(s > 0 ? 0 : Math.PI / 2), 0.396 * s, 0.531, 0, gold, 0.89);
    cut(new THREE.BoxGeometry(0.047, 0.568, 0.116), 0.603 * s, 0.248, 0, gold, 0.72);
    cut(new THREE.BoxGeometry(0.01, 0.349, 0.063), 0.625 * s, 0.33, 0, coal, 0.63);
    for (const [x, r, depth, tone, gain] of [
      [0.52, 0.067, 0.211, iron, 0.69], [0.583, 0.106, 0.043, coal, 0.68],
      [0.633, 0.098, 0.054, gold, 0.76], [0.681, 0.124, 0.053, iron, 0.74],
      [0.715, 0.118, 0.021, gold, 0.89], [0.734, 0.065, 0.024, coal, 0.91],
    ] as const) {
      cut(new THREE.CylinderGeometry(r, r, depth, 24).rotateZ(Math.PI / 2), x * s, 0, 0, tone, gain);
    }
    cut(new THREE.CylinderGeometry(0.04, 0.04, 0.027, 6).rotateZ(Math.PI / 2), 0.746 * s, 0, 0, gold, 0.78);
  }
  batch(hanger, 'yoke');

  // Axial profile in the lantern's local space. The open face looks along +Z.
  const turn = (points: [number, number][], tone: string, gain: number) =>
    cut(new THREE.LatheGeometry(points.map(([r, z]) => new THREE.Vector2(r, z)), 48)
      .rotateX(Math.PI / 2), 0, 0, 0, tone, gain);
  cut(new THREE.CylinderGeometry(0.384, 0.341, 0.695, 48).rotateX(Math.PI / 2), 0, 0, -0.07, coal, 0.63);
  turn([[0.209, -0.504], [0.319, -0.498], [0.344, -0.46], [0.349, -0.393], [0.394, -0.38],
    [0.412, -0.359], [0.412, -0.334], [0.361, -0.32]], iron, 0.83);
  cut(new THREE.CylinderGeometry(0.25, 0.208, 0.104, 32).rotateX(Math.PI / 2), 0, 0, -0.475, iron, 0.81);
  turn([[0.322, -0.463], [0.353, -0.452], [0.353, -0.431], [0.338, -0.422]], gold, 0.75);
  for (let j = 0; j < 32; j++) {
    const angle = j * tau / 32;
    const x = Math.sin(angle), y = Math.cos(angle);
    const g = new THREE.BoxGeometry(0.035, 0.103, 0.57).rotateZ(-angle);
    cut(g, x * 0.392, y * 0.392, -0.055, iron, 0.91);
    cut(new THREE.BoxGeometry(0.014, 0.012, 0.476).rotateZ(-angle),
      x * 0.442, y * 0.442, -0.033, '#9A8B70', 0.59);
  }
  turn([[0.375, 0.166], [0.454, 0.19], [0.467, 0.224], [0.466, 0.264],
    [0.416, 0.276], [0.412, 0.371], [0.462, 0.385], [0.47, 0.404],
    [0.46, 0.444], [0.387, 0.451], [0.359, 0.43], [0.358, 0.363]], iron, 0.89);
  turn([[0.449, 0.195], [0.475, 0.208], [0.476, 0.234], [0.459, 0.24]], gold, 0.81);
  turn([[0.383, 0.441], [0.387, 0.455], [0.371, 0.468], [0.346, 0.454], [0.345, 0.405]], edge, 0.68);
  for (let i = 0; i < 12; i++) {
    const angle = (i + 0.5) * tau / 12;
    cut(new THREE.CylinderGeometry(0.018, 0.021, 0.017, 8).rotateX(Math.PI / 2),
      0.424 * Math.sin(angle), 0.424 * Math.cos(angle), 0.45, gold, 0.89);
  }
  for (let i = 0; i < 4; i++) {
    const angle = (0.25 + i * 0.5) * Math.PI;
    const x = Math.sin(angle), y = Math.cos(angle);
    // Both sides are exposed as the lamp pans. Fold the two lips to meet
    // along the silhouette, rather than leaving the reverse face open.
    for (const sign of [-1, 1]) {
      const blind = slab(clipped(0.456, 0.259, 0.041, 0.008), 0.009, 0.004, { segs: 1 });
      blind.translate(0, 0, 0.009);
      if (sign < 0) blind.rotateY(Math.PI);
      cut(blind.rotateX(0.926).rotateZ(-angle), 0.523 * x, 0.523 * y, 0.551, iron, 0.64);
    }
    cut(new THREE.CylinderGeometry(0.024, 0.024, 0.322, 12).rotateZ(Math.PI / 2 - angle),
      x * 0.453, y * 0.453, 0.447, gold, 0.83);
  }
  batch(lamp, 'barrel');
  // The lens itself carries a stepped pattern. Dark gaps between the annular
  // prisms survive bloom at close range and fade in the wide shots.
  const r = length(positionGeometry.xy);
  const rings = aaLine(abs(fract(r.mul(18.5).sub(0.47)).sub(0.5)), 0.176);
  const centre = smoothstep(0.053, 0.354, r);
  const transmission = mix(float(0.871), float(0.087), centre)
    .mul(float(1).sub(rings.mul(0.98).mul(smoothstep(0.04, 0.104, r))));
  lens.material.colorNode = lens.color.mul(transmission).mul(0.12);
  lens.material.emissiveNode = (lens.material.emissiveNode as THREE.Node<'vec3'>).mul(transmission);
  const optic = new THREE.Mesh(new THREE.CircleGeometry(0.356, 72), lens.material);
  optic.name = 'condenser';
  optic.position.z = 0.415;
  lamp.add(optic);
  return { hanger, lens, lamp };
}
