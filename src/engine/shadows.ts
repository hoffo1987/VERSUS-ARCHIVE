import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { Fn, If, Loop, float, interleavedGradientNoise, ivec2, max, min, perspectiveDepthToViewZ, reference, renderGroup, screenCoordinate, texture, uniform, vec2 } from 'three/tsl';

/**
 * PCF and our PCSS both sample only the depth attachment. Three r187 still
 * requires a colour target. Use R8 instead of RGBA8 for that unused output,
 * keeping the original depth texture, comparison mode and map resolution.
 * The per-light hook leaves other scenes and transmitted shadows untouched.
 */
export function compactShadow(light: THREE.SpotLight | THREE.DirectionalLight): void {
  const shadow = light.shadow;
  const node = new THREE.ShadowNode(light, shadow) as THREE.ShadowNode & {
    setupRenderTarget(shadow: THREE.LightShadow, builder: THREE.NodeBuilder): {
      shadowMap: THREE.RenderTarget;
      depthTexture: THREE.DepthTexture;
    };
  };
  if (typeof node.setupRenderTarget !== 'function') return;
  const create = node.setupRenderTarget.bind(node);
  node.setupRenderTarget = (settings, builder) => {
    const result = create(settings, builder);
    const config = builder.renderer.shadowMap;
    if (!config.transmitted && config.type === THREE.PCFShadowMap) result.shadowMap.texture.format = THREE.RedFormat;
    return result;
  };
  Object.assign(shadow, { shadowNode: node });
}

/**
 * Shadows with a real penumbra (PCSS): sharp where a slab touches the table, wider the higher it floats.
 *
 * Each pixel first looks for what stands between it and the lamp, over the area from which the lamp can be covered;
 * how far that is from the pixel gives the width of the penumbra there, and the shadow map is then filtered over
 * that width. A pixel that finds nothing in the way is lit, and skips the filter: most of the frame.
 *
 * WebGPU only: the search reads raw depths from a map that the filter reads through a comparison, which WebGL2
 * cannot do with one texture (`SceneManager` keeps three's PCF there, and on phones).
 */
export interface SoftShadowOptions {
  /** Radius of the lamp, world units: the penumbra of something half way is this wide. */
  lamp: number;
  /** How far above a surface something can stand and still blur its shadow there, world units. */
  reach?: number;
  /** Taps of the search and of the filter. */
  search?: number;
  taps?: number;
  /** For a lamp that is mostly out: no lookups at all while it is. */
  idle?: boolean;
}

type Float = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;

const GOLDEN_ANGLE = 2.399963;
/** The narrowest filter, in texels: the edge of a contact shadow is anti-aliased, not blurred. */
const SHARPEST = 1.1;

/** Turns the dither of every soft shadow from frame to frame; TRAA averages it away. */
const turn = uniform(0);
let turning = false;
turn.onFrameUpdate(() => (turning ? (turn.value + 5.588238) % 64 : 0));

/** With TRAA the dither of the soft shadows changes every frame; without it, it stands still. */
export function turnShadowDither(on: boolean): void {
  turning = on;
}

interface FilterInput {
  depthTexture: THREE.DepthTexture;
  shadowCoord: THREE.Node<'vec3'>;
}

/** Gives a spotlight's shadow map the soft filter. Its shadow camera's planes must be final. */
export function softenShadow(light: THREE.SpotLight, { lamp, reach = 3.2, search = 6, taps = 8, idle = false }: SoftShadowOptions): void {
  const shadow = light.shadow;
  const cam = shadow.camera as THREE.PerspectiveCamera;
  // lamp radius over the width of the map one unit away: it follows the aperture (`KeyLight.setAngle`)
  const spread = uniform(0).setGroup(renderGroup) as THREE.UniformNode<'float', number>;
  spread.onRenderUpdate(() => (lamp * cam.projectionMatrix.elements[0]!) / 2);
  const power = uniform(1).setGroup(renderGroup) as THREE.UniformNode<'float', number>;
  if (idle) power.onRenderUpdate(() => light.intensity);
  const size = reference('mapSize', 'vec2', shadow).setGroup(renderGroup) as unknown as V2;
  const distance = (depth: THREE.Node): Float => perspectiveDepthToViewZ(depth, float(cam.near), float(cam.far)).negate() as Float;

  const filter = Fn((input: { readonly [key: string]: unknown }) => {
    const { depthTexture, shadowCoord } = input as unknown as FilterInput;
    const at = shadowCoord.xy.toVar();
    const z = shadowCoord.z.toVar();
    const d = distance(z).toVar();
    const phi = interleavedGradientNoise(screenCoordinate.xy.add(turn)).mul(Math.PI * 2).toVar();
    /** tap `i` of `n` on a Vogel disk of radius 1 */
    const disk = (i: THREE.Node<'int'>, n: number): V2 => {
      const a = phi.add(float(i).mul(GOLDEN_ANGLE));
      return vec2(a.cos(), a.sin()).mul(float(i).add(0.5).div(n).sqrt()) as V2;
    };
    /** width of the penumbra here, in the map, under something at distance `b` from the lamp */
    const penumbra = (b: Float): Float => spread.mul(d.sub(b)).div(b.mul(d)) as Float;

    const widest = penumbra(max(d.sub(reach), float(cam.near)) as Float).toVar();
    const sum = float(0).toVar();
    const found = float(0).toVar();
    // (loops in the shader, not unrolled here: every lit material carries this code once per light, and the
    // start-up waits for all of them to compile)
    const look = (): void => {
      Loop(search, ({ i }) => {
        const texel = ivec2(at.add(disk(i, search).mul(widest)).mul(size).clamp(vec2(0), size.sub(1)));
        const depth = texture(depthTexture).load(texel).r.toVar();
        const blocks = depth.lessThan(z).select(float(1), float(0)).toVar();
        sum.addAssign(distance(depth).mul(blocks));
        found.addAssign(blocks);
      });
    };
    if (idle) If(power.greaterThan(0), look);
    else look();
    const lit = float(1).toVar();
    If(found.greaterThan(0), () => {
      const width = min(max(penumbra(sum.div(found) as Float), float(SHARPEST).div(size.x)), widest).toVar();
      const through = float(0).toVar();
      Loop(taps, ({ i }) => {
        through.addAssign(texture(depthTexture, at.add(disk(i, taps).mul(width))).compare(z).r);
      });
      lit.assign(through.div(taps));
    });
    return lit;
  });
  (shadow as unknown as { filterNode: unknown }).filterNode = filter;
}

const WHITE = new THREE.Color('#FFFFFF');
const luminance = (c: THREE.Color): number => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;

/** How a blow lights the table. */
export interface ImpactOptions {
  color: THREE.ColorRepresentation;
  intensity: number;
  duration?: number;
}

/**
 * The flash of a blow in the showdown, the one light of the effects that casts shadows: it bursts behind the point
 * of contact, so the two slabs stand against it and throw their shadows across the pedestal, towards the camera.
 *
 * Always in the scene, at intensity 0: one more light would rebuild every lit shader. Its shadow map is drawn only
 * while it burns.
 */
export class ImpactLight {
  readonly light = new THREE.SpotLight('#FFFFFF', 0, 0, 1.15, 0.6, 2);
  private tween: gsap.core.Tween | null = null;

  constructor(parent: THREE.Object3D) {
    const l = this.light;
    l.name = 'impact-light';
    l.castShadow = true;
    l.position.set(0, 2, -0.6);
    l.shadow.mapSize.setScalar(1024);
    l.shadow.bias = -0.0008;
    l.shadow.normalBias = 0.015;
    l.shadow.camera.near = 0.15;
    l.shadow.camera.far = 14;
    l.shadow.autoUpdate = false;
    l.shadow.needsUpdate = true;
    compactShadow(l);
    softenShadow(l, { lamp: 0.07, reach: 2, search: 5, taps: 6, idle: true });
    parent.add(l, l.target);
  }

  /** A flash at the point of contact `at`. */
  fire(at: THREE.Vector3, { color, intensity, duration = 0.6 }: ImpactOptions): void {
    const l = this.light;
    l.position.set(at.x, at.y + 1, at.z - 1.3);
    l.target.position.set(at.x, at.y - 1.3, at.z + 1.5);
    // towards white and to the same luminance, or a violet blow would light the table a third of what a gold one does
    l.color.set(color).lerp(WHITE, 0.3);
    l.intensity = intensity * Math.min(1.8, 0.6 / Math.max(luminance(l.color), 0.05));
    this.tween?.kill();
    // it holds while the flash on screen clears, then dies with the slabs already flying apart
    this.tween = gsap.to(l, { intensity: 0, duration, ease: 'sine.in' });
    this.update();
  }

  out(): void {
    this.tween?.kill();
    this.tween = null;
    this.light.intensity = 0;
  }

  /** Once per frame: what moves in the flash moves its shadow. */
  update(): void {
    if (this.light.intensity > 0) this.light.shadow.needsUpdate = true;
  }
}
