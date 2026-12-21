import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  abs,
  clamp,
  dot,
  exp,
  float,
  floor,
  getViewPosition,
  int,
  interleavedGradientNoise,
  ivec2,
  length,
  lightShadowMatrix,
  max,
  min,
  mix,
  normalize,
  pow,
  rtt,
  screenCoordinate,
  sin,
  smoothstep,
  sqrt,
  texture,
  time,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { n1 } from './noise';

/**
 * Light in the air of the vault: the key light's beam and the daylight that leaks in through the fissure of the
 * back wall, gathered along each pixel's line of sight (three's `GodraysNode` takes point and directional lights
 * only; the key light is a spot).
 *
 *  - the beam is marched between the two walls of its cone and asks the light's own shadow map at every step: a
 *    slab on the pedestal, a slab in flight, the ring cut their shadow out of the light;
 *  - the fissure is a sheet of light that widens as it crosses the room. It casts no shadow map, so nothing cuts
 *    it, but what stands in front of it hides it.
 *
 * The march runs at half the resolution, with few steps, dithered differently every frame: TRAA, which it goes
 * into, averages the dither away. Coming back up, each pixel takes the neighbours at its own distance, so the light
 * behind a slab does not bleed over its edge. Without TRAA (`RendererManager.temporal`: phones, `?aa=msaa`) the
 * room keeps its light cone and its sheets of light as meshes (`SceneManager.setVolumetric`).
 */
export interface ShaftLights {
  spot: THREE.SpotLight;
  /** the beam's colour and how much of it the air shows */
  beam: { color: THREE.UniformNode<'color', THREE.Color>; gain: THREE.UniformNode<'float', number> };
  fissure: {
    /** foot of the opening */
    x: number;
    z: number;
    floorY: number;
    /** where its light goes (xz, unit) */
    rake: THREE.Vector2;
    light: THREE.Node<'vec3'>;
  };
}

/** Steps along the beam and along the fissure's sheet. */
const BEAM_STEPS = 18;
const FISSURE_STEPS = 12;
/** The beam counts from the lens to below the table (the shadow map ends it on what it lands on). */
const BEAM_NEAR = 0.165; // glass at 0.415 from an axle 0.25 above the source
const BEAM_FAR = 14;
/** Over the last stretch the dust thins out: seen from low (the duels), the beam crosses the whole backboard. */
const THIN = { from: 5, to: 8, left: 0.25 };
/** The fissure's light never adds up to more than this, however long the line of sight stays in its sheet. */
const FISSURE_MAX = 0.16;
/** The fissure's sheet: how far it reaches, how high, its widest half-width, how steeply its light falls. */
const SHEET = { length: 22, height: 22, width: 1.5, slope: 0.5 };

type Float = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

export class Shafts {
  /** 1 = all the steps, 0.5 = half of them (the low tier) */
  readonly quality = uniform(1);
  /** Brightness of the beam and of the fissure's light. */
  readonly beam = uniform(26);
  readonly fissure = uniform(0.03);
  private readonly air: ReturnType<typeof rtt>;
  private readonly lights: ShaftLights;
  private readonly depth: THREE.TextureNode;
  private readonly inverse: THREE.UniformNode<'mat4', THREE.Matrix4>;

  constructor(depth: THREE.TextureNode, camera: THREE.PerspectiveCamera, lights: ShaftLights) {
    this.depth = depth;
    this.lights = lights;
    this.inverse = uniform(camera.projectionMatrixInverse);
    this.air = rtt(this.march(camera), null, null, { resolutionScale: 0.5, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
    this.air.name = 'shafts';
  }

  get targets(): THREE.RenderTarget[] {
    return [this.air.renderTarget!];
  }

  /** Sides of the scene over the image's (`RendererManager`): the march runs at half the scene's size. */
  setScale(scale: number): void {
    this.air.setResolutionScale(0.5 * scale);
  }

  /** Where the solid behind a pixel of the frame is, in view space. */
  private solidAt(at: V2): V3 {
    const texel = ivec2(at.mul(vec2(this.depth.size(int(0)) as THREE.Node<'ivec2'>)));
    return getViewPosition(at, this.depth.load(texel).r, this.inverse) as V3;
  }

  /** r: the beam, g: the fissure, b: the distance to the solid behind. */
  private march(camera: THREE.PerspectiveCamera): THREE.Node<'vec4'> {
    const { spot, fissure } = this.lights;
    const toWorld = uniform(camera.matrixWorld);
    const eye = uniform(new THREE.Vector3());
    eye.onFrameUpdate(() => eye.value.setFromMatrixPosition(camera.matrixWorld) as never);
    const apex = uniform(spot.position);
    const axis = uniform(new THREE.Vector3(0, -1, 0));
    axis.onFrameUpdate(() => axis.value.subVectors(spot.target.position, spot.position).normalize() as never);
    // the same falloff as the light on the table: full inside the penumbra's inner cone, none past the outer one
    const outer = uniform(0);
    outer.onFrameUpdate(() => Math.cos(spot.angle));
    const inner = uniform(0);
    inner.onFrameUpdate(() => Math.cos(spot.angle * (1 - spot.penumbra)));
    const turn = uniform(0);
    turn.onFrameUpdate(() => (turn.value + 5.588238) % 64);
    const toShadow = lightShadowMatrix(spot);
    const foot = vec2(fissure.x, fissure.z);
    const rake = vec2(fissure.rake.x, fissure.rake.y);
    const side = vec2(-fissure.rake.y, fissure.rake.x);

    return Fn(() => {
      const view = this.solidAt(uv()).toVar();
      const solid = length(view).toVar();
      const dir = normalize(toWorld.mul(vec4(view, 0)).xyz).toVar();
      const dither = interleavedGradientNoise(screenCoordinate.xy.add(turn)).toVar();
      const beam = float(0).toVar();
      const sheet = float(0).toVar();
      // dust in the air throws the light forward: it glows more when the line of sight runs towards its source
      const forward = (c: Float): Float => float(0.82).div(pow(float(1.16).sub(c.mul(0.8)), 1.5)) as Float;

      // ── the beam: where the line of sight runs inside the cone
      const from = eye.sub(apex).toVar();
      const along = dot(from, axis).toVar();
      const turnIn = dot(dir, axis).toVar();
      const wall = outer.mul(outer);
      const a = turnIn.mul(turnIn).sub(wall).toVar();
      const b = along.mul(turnIn).sub(wall.mul(dot(from, dir))).toVar();
      const c = along.mul(along).sub(wall.mul(dot(from, from)));
      const disc = b.mul(b).sub(a.mul(c)).toVar();
      If(disc.greaterThan(0), () => {
        const root = sqrt(disc);
        const one = b.negate().sub(root).div(a).toVar();
        const two = b.negate().add(root).div(a).toVar();
        const lo = min(one, two);
        const hi = max(one, two);
        // steeper than the cone's wall the line crosses both walls; flatter, it leaves the cone on one side only
        const across = a.lessThan(0);
        const down = turnIn.greaterThan(0);
        const lens = float(BEAM_NEAR).sub(along).div(turnIn);
        const floorAt = float(BEAM_FAR).sub(along).div(turnIn);
        const start = max(max(across.select(lo, down.select(hi, float(0))), min(lens, floorAt)), float(0)).toVar();
        const end = min(min(across.select(hi, down.select(float(1e3), lo)), max(lens, floorAt)), solid).toVar();
        If(end.greaterThan(start), () => {
          const steps = floor(this.quality.mul(BEAM_STEPS)).toVar();
          const stride = end.sub(start).div(steps).toVar();
          const sum = float(0).toVar();
          Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, ({ i }) => {
            const p = eye.add(dir.mul(start.add(float(i).add(dither).mul(stride)))).toVar();
            const ray = p.sub(apex).toVar();
            const r = length(ray).toVar();
            const reach = dot(ray, axis).toVar();
            const cone = smoothstep(outer, inner, reach.div(r));
            const dust = mix(float(1), float(THIN.left), smoothstep(THIN.from, THIN.to, reach));
            const haze = n1(vec2(p.x.add(p.z.mul(0.6)).mul(0.9).add(time.mul(0.05)), p.y.mul(0.8).add(time.mul(0.1)))).mul(0.35).add(0.9);
            sum.addAssign(cone.mul(haze).mul(dust).mul(this.litAt(toShadow, p)).div(r.mul(r).add(2)));
          });
          beam.assign(sum.mul(stride).mul(this.beam).mul(forward(turnIn.negate())));
        });
      });

      // ── the fissure: where the line of sight runs inside its sheet
      const off = eye.xz.sub(foot).toVar();
      const s0 = dot(off, rake).toVar();
      const w0 = dot(off, side).toVar();
      const ds = dot(dir.xz, rake).toVar();
      const dw = dot(dir.xz, side).toVar();
      const wl = float(-SHEET.width).sub(w0).div(dw);
      const wr = float(SHEET.width).sub(w0).div(dw);
      const sn = s0.negate().div(ds);
      const sf = float(SHEET.length).sub(s0).div(ds);
      const enter = max(max(min(wl, wr), min(sn, sf)), float(0)).toVar();
      const leave = min(min(max(wl, wr), max(sn, sf)), solid).toVar();
      If(leave.greaterThan(enter), () => {
        const steps = floor(this.quality.mul(FISSURE_STEPS)).toVar();
        const stride = leave.sub(enter).div(steps).toVar();
        const sum = float(0).toVar();
        Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, ({ i }) => {
          const t = enter.add(float(i).add(dither).mul(stride)).toVar();
          const s = s0.add(ds.mul(t)).toVar();
          const w = w0.add(dw.mul(t)).toVar();
          const y = eye.y.add(dir.y.mul(t)).sub(fissure.floorY).toVar();
          // the height of the opening this light came through
          const born = y.add(s.mul(SHEET.slope)).toVar();
          const spread = s.mul(0.032).add(0.09).toVar();
          const q = w.div(spread);
          const body = exp(q.mul(q).negate()).mul(float(0.09).div(spread).sqrt());
          const height = smoothstep(float(SHEET.height), float(SHEET.height * 0.6), born).mul(smoothstep(float(0), float(1.2), y));
          const fade = pow(clamp(float(1).sub(s.div(SHEET.length)), 0, 1), 1.5);
          const n = n1(vec2(born.mul(0.35).add(time.mul(0.02)), s.mul(0.12).sub(time.mul(0.03)))).toVar();
          const rays = sin(born.mul(2.3).add(n.mul(2.6))).mul(0.6).add(sin(born.mul(5.3).sub(n.mul(3.4))).mul(0.4)).mul(0.22).add(0.78);
          sum.addAssign(body.mul(height).mul(fade).mul(rays).mul(n.mul(0.3).add(0.85)));
        });
        const seen = sum.mul(stride).mul(this.fissure).mul(forward(ds.negate()));
        sheet.assign(exp(seen.div(-FISSURE_MAX)).oneMinus().mul(FISSURE_MAX));
      });
      return vec4(beam, sheet, solid, 1);
    })() as THREE.Node<'vec4'>;
  }

  /** 1 where the key light reaches a point of the air, 0 in shadow. */
  private litAt(toShadow: THREE.UniformNode<'mat4', THREE.Matrix4>, p: V3): Float {
    const map = this.lights.spot.shadow.map?.depthTexture;
    if (!map) return float(1) as Float;
    const s = toShadow.mul(vec4(p, 1)).toVar();
    const at = s.xyz.div(s.w).toVar();
    return texture(map, vec2(at.x, at.y.oneMinus())).compare(at.z).r as Float;
  }

  /** `scene` with the light in the air over it. */
  over(scene: THREE.Node): THREE.Node<'vec4'> {
    const { beam, fissure } = this.lights;
    return Fn(() => {
      const at = uv();
      const small = vec2(this.air.size(int(0)) as THREE.Node<'ivec2'>).toVar();
      const solid = length(this.solidAt(at)).toVar();
      const g = at.mul(small).sub(0.5).toVar();
      const g0 = floor(g).toVar();
      const f = g.sub(g0).toVar();
      const sum = vec3(0).toVar();
      for (const [x, y] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const s = this.air.load(ivec2(g0.add(vec2(x, y)).clamp(vec2(0), small.sub(1)))).toVar();
        const near = mix(x ? f.x : f.x.oneMinus(), float(0.25), 0.02).mul(mix(y ? f.y : f.y.oneMinus(), float(0.25), 0.02));
        const w = near.div(abs(s.b.sub(solid)).div(solid).add(0.01));
        sum.addAssign(vec3(s.rg.mul(w), w));
      }
      const light = sum.xy.div(sum.z).toVar();
      const air = beam.color.mul(beam.gain).mul(light.x).add(fissure.light.mul(light.y));
      const c = scene as THREE.Node<'vec4'>;
      return vec4(max(c.rgb, vec3(0)).add(air), 1);
    })() as THREE.Node<'vec4'>;
  }
}
