import * as THREE from 'three/webgpu';

/** Each icon has its own moving parts. One unit is the height of its display case,
 * centred on (0, 0), with glass at z = 0 and a painted backdrop at z = -1. */
export interface ModelFrame {
  dt: number;
  /** 0 dozing … 1 the lamp is on it */
  awake: number;
  /** 0 … 1 the pointer is on its plaque */
  hot: number;
  /** Travel through the glass, 0 at rest, 1 fully in front. Mouse only. */
  pop: number;
  /** Seconds since lift-off. Keeps running on the way back in. */
  age: number;
  press: number;
  /** where the pointer is, from the middle of the window, in window heights (null: nowhere near) */
  look: THREE.Vector2 | null;
}

/** A lamp inside the window: where it is, and how bright (a surface one window height away gets this much). */
export interface Lamp {
  light: THREE.PointLight;
  at: THREE.Vector3;
  power: number;
}

export interface Model {
  readonly group: THREE.Group;
  readonly lamps: Lamp[];
  step(f: ModelFrame): void;
}

/** Small faceted highlights on the gilded edges of the album and the manual. */
export class Glints {
  private readonly mesh: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();

  constructor(parent: THREE.Object3D, private readonly at: [number, number, number][]) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 1);
    for (const [x, y] of [[-0.18, 0.21], [-0.78, 0], [-0.18, -0.21], [0, -1], [0.18, -0.21], [0.78, 0], [0.18, 0.21]]) shape.lineTo(x, y);
    const m = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color('#FFE197').multiplyScalar(5), fog: false, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape), m, at.length);
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }

  step(time: number, hot: number): void {
    this.at.forEach(([x, y, z], i) => {
      const t = (time * 0.52 + i / this.at.length) % 1;
      const r = Math.pow(Math.max(0, Math.sin(Math.PI * 2 * t)), 4) * (0.068 + 0.055 * hot);
      this.matrix.makeScale(r, r, r).setPosition(x, y + 0.1 * (t - 0.25), z);
      this.mesh.setMatrixAt(i, this.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
