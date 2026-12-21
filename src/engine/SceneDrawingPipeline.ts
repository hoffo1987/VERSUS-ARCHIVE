import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Every slab of a given rarity/detail has the same rigid parts. Their first geometry
// identifies the set and changes when the player switches tessellation.
const joined = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
const normalBatches = new WeakMap<THREE.Object3D, SolidBatch>();
const shadowBatches = new WeakMap<THREE.Object3D, SolidBatch>();
const slabBacks = new WeakMap<THREE.Object3D, THREE.Mesh>();
const toSlab = new THREE.Matrix4();
const eye = new THREE.Vector3();

/** The reverse has a dense relief. Keep it separate from the front's normal proxy. */
export function batchSlab(children: THREE.Object3D[], shell: THREE.Mesh, back: THREE.Mesh): void {
  slabBacks.set(back, shell);
  batchSolids(children.filter(part => part !== back), 'shadowsAndNormals');
}

/**
 * The flat border faces away. The only facets that could face forward are
 * inside the die (|x| < .21, |y| < .4), at most .031 behind the solid core.
 * Seen within this cone, even the most oblique ray crosses the core well
 * inside its rim. Test in local space so a squash or flip can't fool it.
 */
function hiddenReverse(shell: THREE.Mesh, camera: THREE.Camera): boolean {
  const material = shell.material as THREE.MeshStandardNodeMaterial;
  if (!shell.visible || !shell.layers.test(camera.layers) || !material.visible || !material.depthWrite ||
      material.transparent || material.wireframe || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return false;
  toSlab.copy(shell.matrixWorld).invert();
  eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toSlab);
  return eye.z > 1 && Math.max(Math.abs(eye.x), Math.abs(eye.y)) < 3 * eye.z;
}

function join(parts: THREE.Mesh[], sameTransform: boolean): THREE.BufferGeometry {
  const key = parts[0].geometry;
  const hit = joined.get(key);
  if (hit) return hit;
  // The shadow pass builds the first material's colour node for its alpha. Machined
  // pieces read the opening of the profile there, including on the joined proxy.
  const needsAo = key.hasAttribute('ao');
  const geometry = mergeGeometries(parts.map(part => {
    const src = part.geometry;
    const copy = new THREE.BufferGeometry();
    const position = src.getAttribute('position');
    const normal = src.getAttribute('normal');
    copy.setAttribute('position', sameTransform ? position : position.clone());
    copy.setAttribute('normal', sameTransform ? normal : normal.clone());
    if (needsAo) {
      const ao = src.getAttribute('ao') ?? new THREE.BufferAttribute(new Float32Array(position.count).fill(1), 1);
      copy.setAttribute('ao', ao);
    }
    if (src.index) copy.setIndex(src.index);
    else copy.setIndex(Array.from({ length: src.getAttribute('position').count }, (_, i) => i));
    return sameTransform ? copy : copy.applyMatrix4(part.matrix);
  }), false);
  geometry.computeBoundingSphere();
  joined.set(key, geometry);
  return geometry;
}

class SolidBatch {
  readonly first: THREE.Mesh;
  private proxy?: THREE.Mesh;
  private key?: THREE.BufferGeometry;
  private sameTransform = false;
  active = false;

  constructor(private readonly parts: THREE.Mesh[], shadowOnly: boolean) {
    this.first = parts[0];
    for (const part of parts) {
      if (part.castShadow) shadowBatches.set(part, this);
      if (!shadowOnly) normalBatches.set(part, this);
    }
  }

  project(camera: THREE.Camera, shadow: boolean): THREE.Mesh | null {
    // Keep individual draws if the shader gate, inspection or a camera layer separates the parts.
    for (const part of this.parts) {
      if (!part.visible || part.children.length || !part.layers.test(camera.layers) || !(part.material as THREE.Material).visible) return null;
      if (shadow && !part.castShadow) return null;
    }
    if (!this.proxy || this.key !== this.first.geometry) {
      // Keep the original world matrix for common transforms. Baking a uniform scale
      // into the vertices instead would round the edges twice before rasterization.
      this.sameTransform = this.parts.every(part => part.matrix.equals(this.first.matrix));
      const geometry = join(this.parts, this.sameTransform);
      this.key = this.first.geometry;
      if (this.proxy) this.proxy.geometry = geometry;
      else {
        this.proxy = new THREE.Mesh(geometry, this.first.material);
        // The proxy never enters the scene tree. Give its render bindings the
        // lifetime of its owner while keeping the merged geometry shared.
        this.first.addEventListener('dispose', () => this.proxy?.dispose());
      }
    }
    this.proxy.castShadow = this.first.castShadow;
    this.proxy.matrixWorld.copy(this.sameTransform ? this.first.matrixWorld : this.first.parent!.matrixWorld);
    this.proxy.frustumCulled = this.first.frustumCulled;
    return this.proxy;
  }
}

/** Register rigid siblings in insertion order. Their materials are still drawn individually
 * in colour. Only passes using the same override on all of them may submit a single mesh. */
export function batchSolids(children: THREE.Object3D[], scope: 'shadows' | 'shadowsAndNormals'): void {
  const solid: THREE.Mesh[] = [], casters: THREE.Mesh[] = [];
  for (const child of children) {
    if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh || Array.isArray(child.material)) continue;
    const m = child.material;
    if (m.transparent || m.transmission || m.transmissionNode || m.backdropNode || m.side !== THREE.FrontSide ||
        m.alphaTest || m.alphaMap || m.positionNode || m.displacementMap || m.shadowSide != null) continue;
    (child.castShadow ? casters : solid).push(child);
  }
  if (scope === 'shadowsAndNormals' && solid.length > 1) new SolidBatch(solid, false);
  if (casters.length > 1) new SolidBatch(casters, scope === 'shadows');
}

/** Reject irrelevant meshes before Three computes their bounds, depth sort keys and render items.
 * The standard projector still visits their children and applies each camera's own layer mask. */
export class SceneDrawingPipeline extends THREE.StandardDrawingPipeline {
  normals?: THREE.Material;
  includeOffscreen = false;

  constructor(private readonly scene: THREE.Scene) {
    super();
  }

  override isCulled(object: THREE.Object3D, camera: THREE.Camera): boolean {
    if (this.includeOffscreen) return false;
    if (super.isCulled(object, camera)) return true;
    const shell = object.frustumCulled && slabBacks.get(object);
    return !!shell && hiddenReverse(shell, camera);
  }

  override project(object: THREE.Object3D, camera: THREE.Camera, order: number, list: unknown, clipping: Parameters<THREE.StandardDrawingPipeline['project']>[4]): void {
    const override = this.scene.overrideMaterial as (THREE.Material & { isShadowPassMaterial?: boolean }) | null;
    if (override && (object as THREE.Mesh).material) {
      const shadow = override.isShadowPassMaterial && this.renderer!.shadowMap.type !== THREE.VSMShadowMap;
      if (shadow || override === this.normals) {
        const batch = (shadow ? shadowBatches : normalBatches).get(object);
        if (batch) {
          if (batch.first === object) {
            const proxy = batch.project(camera, !!shadow);
            batch.active = proxy !== null;
            if (proxy) object = proxy;
          } else if (batch.active) return;
        } else if (!object.children.length) {
          if (shadow && !object.castShadow) return;
          if (!shadow && ((object as THREE.Mesh).material as THREE.Material | undefined)?.transparent) return;
        }
      }
    }
    super.project(object, camera, order, list, clipping);
  }
}
