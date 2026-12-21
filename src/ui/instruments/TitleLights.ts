import * as THREE from 'three/webgpu';
import { lights } from 'three/tsl';
import { compactShadow, softenShadow } from '../../engine/shadows';
import type { Lights } from './finishes';
import type { Lamp } from './models';

/** The layer of what the title's lamp draws into its shadow map: the cabinet, and nothing of the vault. */
export const CASTS = 6;

const _m = new THREE.Vector3();

/**
 * The lights of the title's cabinet (`TitlePlaques`). They are not in the scene: the cabinet's materials name them
 * one by one (`material.lightsNode`), so they reach nothing else, no other shader is rebuilt for them, and the
 * cabinet is spared the vault's own lamps. Their places are therefore written here, every frame the title is up.
 *
 *  - `key`    the brass lamp that runs on the cabinet's rail, with a soft edge and true shadows;
 *  - `rim`    faint cool light from the other side: what the lamp leaves still has a shape;
 *  - `spill`  what the burning light guide of a plaque gives to its neighbours;
 *  - `lamps`  the small ones inside the windows (`models.ts`).
 */
export class TitleLights {
  private readonly key = new THREE.SpotLight('#FFDDAE', 0, 0, 0.33, 1, 2);
  private readonly rim = new THREE.DirectionalLight('#C2D2F4', 0);
  private readonly spill = new THREE.PointLight('#FFB45C', 0, 0, 2);
  readonly lamps: THREE.PointLight[];
  /** what lights the fronts, and what lights the inside of the windows */
  readonly shell: Lights;
  readonly inner: Lights;
  /** what is left for the lamp itself: its own light starts behind it (`THROW` in `TitlePlaques`) */
  readonly around: Lights;

  /** `soft`: shadows with a true penumbra (`softenShadow`, WebGPU); otherwise three's own filter. */
  constructor(windows: number, soft: boolean) {
    const { key } = this;
    key.name = 'title-lamp';
    key.castShadow = true;
    key.shadow.mapSize.setScalar(1536);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.0016;
    key.shadow.camera.near = 0.12;
    key.shadow.camera.far = 2.6;
    key.shadow.camera.layers.set(CASTS);
    compactShadow(key);
    if (soft) softenShadow(key, { lamp: 0.014, reach: 0.12, search: 6, taps: 10 });
    else key.shadow.radius = 3;
    this.lamps = Array.from({ length: windows }, () => new THREE.PointLight('#FFE6C4', 0, 0, 2));
    this.shell = lights([key, this.rim, this.spill]) as unknown as Lights;
    this.inner = lights([key, ...this.lamps]) as unknown as Lights;
    this.around = lights([this.rim, this.spill]) as unknown as Lights;
  }

  /** The phone shows just the miniature lights, without the overhead lamp or its shadow pass. */
  cabinet(visible: boolean): void {
    this.key.shadow.autoUpdate = visible;
    if (!visible) this.key.intensity = 0;
  }

  /**
   * The lamp at `from` pointing to `at`, both in the cabinet's own space, whose unit is `s` in the world (lights
   * fall off with the true distance: their power goes with its square).
   */
  aim(cabinet: THREE.Object3D, s: number, from: THREE.Vector3, at: THREE.Vector3, level: number): void {
    const { key, rim } = this;
    key.position.copy(from).applyMatrix4(cabinet.matrixWorld);
    key.target.position.copy(at).applyMatrix4(cabinet.matrixWorld);
    key.intensity = 19 * s * s * level;
    rim.position.set(-1.1, 1.3, 0.5).applyMatrix4(cabinet.matrixWorld);
    rim.target.position.set(0.5, 0, 0).applyMatrix4(cabinet.matrixWorld);
    rim.intensity = 0.55 * level;
    for (const l of [key, key.target, rim, rim.target]) l.updateMatrixWorld();
  }

  /** The light of a guide, at `at` in the cabinet's space. */
  glow(cabinet: THREE.Object3D, s: number, at: THREE.Vector3, level: number): void {
    this.spill.position.copy(at).applyMatrix4(cabinet.matrixWorld);
    this.spill.intensity = 0.05 * s * s * level;
    this.spill.updateMatrixWorld();
  }

  /** The lamps of a window whose model is `model`, its unit `s` in the world. */
  window(model: THREE.Object3D, lamps: readonly Lamp[], s: number, level: number): void {
    for (const l of lamps) {
      l.light.position.copy(_m.copy(l.at).applyMatrix4(model.matrixWorld));
      l.light.intensity = 2.6 * s * s * l.power * level;
      l.light.updateMatrixWorld();
    }
  }
}
