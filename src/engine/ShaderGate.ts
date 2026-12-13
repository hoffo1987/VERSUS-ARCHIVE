import * as THREE from 'three/webgpu';

/**
 * Stutter guard for effects built on the fly.
 *
 * Every character's entrance (archetype + personal signature) and every mythic cinematic builds its own meshes
 * and node materials when it plays. The first time a shader structure appears, three builds and compiles it
 * synchronously inside the next render: a 100–400 ms freeze in the middle of a reveal, often several in a row.
 *
 * The gate watches the effect roots before every render. A visible object whose shader structure has not been
 * drawn yet this session is parked on a hidden layer (the camera does not see it, its animations keep running)
 * and compiled asynchronously (WebGPU createRenderPipelineAsync / WebGL KHR_parallel_shader_compile); it shows
 * up as soon as its pipeline is ready, usually a few frames later. Shader structures already compiled render at
 * once. A late flash is invisible; a frozen frame is not.
 */

/** Layer the gated objects wait on (the scene camera renders layer 0 only). */
const PARK_LAYER = 31;

type Compile = (object: THREE.Object3D, camera: THREE.Camera) => Promise<void>;

interface Parked {
  object: THREE.Object3D;
  mask: number;
  key: string;
}

export class ShaderGate {
  private readonly roots: THREE.Object3D[];
  private readonly compile: Compile;
  private readonly camera: THREE.Camera;
  /** Objects already handled (rendered as is, or released after their compile). */
  private seen = new WeakSet<THREE.Object3D>();
  /** Shader structures known to be compiled. */
  private readonly ready = new Set<string>();
  /** Waiting for the next compile batch. */
  private queue: Parked[] = [];
  private busy = false;
  private readonly compileCam = new THREE.PerspectiveCamera();
  enabled = true;

  constructor(opts: { roots: THREE.Object3D[]; camera: THREE.Camera; compile: Compile }) {
    this.roots = opts.roots;
    this.camera = opts.camera;
    this.compile = opts.compile;
    this.compileCam.layers.enableAll();
  }

  /** Mark `object` and its subtree as compiled (after a warm-up or a precompile that covered it). */
  prime(object: THREE.Object3D): void {
    object.traverse((o) => {
      this.seen.add(o);
      const key = drawKey(o);
      if (key) this.ready.add(key);
    });
  }

  /**
   * Forget every compiled shader: the scene is about to be drawn into different attachments (render graph
   * switch), where each material needs its own pipelines. Follow with `prime()` on what is already compiled.
   */
  reset(): void {
    this.seen = new WeakSet<THREE.Object3D>();
    this.ready.clear();
  }

  /** Call once per frame, right before rendering. */
  scan(): void {
    if (!this.enabled) return;
    for (const root of this.roots) {
      if (!root.visible) continue;
      root.traverseVisible((o) => {
        if (this.seen.has(o)) return;
        this.seen.add(o);
        const key = drawKey(o);
        if (!key || this.ready.has(key)) return;
        // unknown shader: park it on the hidden layer, compile it off the frame
        this.queue.push({ object: o, mask: o.layers.mask, key });
        o.layers.set(PARK_LAYER);
      });
    }
    if (!this.busy && this.queue.length) void this.flush();
  }

  private async flush(): Promise<void> {
    this.busy = true;
    try {
      while (this.queue.length) {
        const batch = this.queue.splice(0);
        const cam = this.compileCam;
        if (this.camera instanceof THREE.PerspectiveCamera) cam.copy(this.camera, false);
        cam.layers.enableAll();
        cam.updateMatrixWorld();
        const inBatch = new Set(batch.map((b) => b.object));
        for (const b of batch) {
          // a parked ancestor compiles its whole subtree already
          let up = b.object.parent;
          let covered = false;
          while (up) {
            if (inBatch.has(up)) {
              covered = true;
              break;
            }
            up = up.parent;
          }
          if (covered || this.ready.has(b.key)) continue;
          try {
            await this.compile(b.object, cam);
          } catch (err) {
            console.warn('[ShaderGate] async compile failed, drawing anyway', err);
          }
          this.ready.add(b.key);
        }
        for (const b of batch) {
          this.ready.add(b.key);
          b.object.layers.mask = b.mask;
        }
      }
    } finally {
      this.busy = false;
    }
  }
}

/**
 * Shows what `root` keeps hidden until its moment (the instruments, the category written in light, the echo of a
 * slot), so that a boot compile covers it: compiles skip what is not visible. Returns what hides it again.
 * Anything that holds a light stays hidden: every lit shader is built for the number of lights in the scene.
 */
export function unveil(root: THREE.Object3D): () => void {
  const shown: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.visible) return;
    let lit = false;
    o.traverse((c) => {
      lit ||= (c as THREE.Light).isLight === true;
    });
    if (!lit) shown.push(o);
  });
  for (const o of shown) o.visible = true;
  return () => {
    for (const o of shown) o.visible = false;
  };
}

/* ── shader-structure keys ─────────────────────────────────────────────── */

const MAP_SLOTS = ['map', 'alphaMap', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'envMap', 'bumpMap', 'lightMap'] as const;
const materialKeys = new WeakMap<THREE.Material, string>();

function materialKey(m: THREE.Material): string {
  const cached = materialKeys.get(m);
  if (cached) return cached;
  const r = m as unknown as Record<string, unknown>;
  const parts: (string | number)[] = [m.type, m.blending, m.transparent ? 1 : 0, m.side, m.depthWrite ? 1 : 0, m.depthTest ? 1 : 0, m.alphaTest, m.vertexColors ? 1 : 0];
  for (const k in r) {
    if (!k.endsWith('Node')) continue;
    const n = r[k] as { getCacheKey?: () => number | string } | null;
    if (n && typeof n.getCacheKey === 'function') {
      try {
        parts.push(k, n.getCacheKey());
      } catch {
        parts.push(k, (n as unknown as { id?: number }).id ?? Math.random());
      }
    }
  }
  for (const k of MAP_SLOTS) if (r[k]) parts.push(k);
  const key = parts.join('|');
  materialKeys.set(m, key);
  return key;
}

function drawKey(o: THREE.Object3D): string | null {
  const d = o as THREE.Mesh;
  const mat = d.material as THREE.Material | THREE.Material[] | undefined;
  if (!mat || !d.geometry) return null;
  const g = d.geometry as THREE.BufferGeometry;
  const kind = (d as unknown as { isInstancedMesh?: boolean }).isInstancedMesh
    ? 'inst'
    : (d as unknown as { isSprite?: boolean }).isSprite
      ? 'sprite'
      : (d as unknown as { isPoints?: boolean }).isPoints
        ? 'pts'
        : (d as unknown as { isLine?: boolean }).isLine
          ? 'line'
          : (d as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh
            ? 'skin'
            : 'mesh';
  const attrs = Object.keys(g.attributes).sort().join(',') + (g.index ? '+i' : '') + (Object.keys(g.morphAttributes).length ? '+m' : '');
  const mk = Array.isArray(mat) ? mat.map(materialKey).join('/') : materialKey(mat);
  return `${kind}#${attrs}#${o.receiveShadow ? 1 : 0}${o.castShadow ? 1 : 0}#${mk}`;
}
