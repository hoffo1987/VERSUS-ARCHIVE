import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  clamp,
  cos,
  float,
  interleavedGradientNoise,
  max,
  min,
  mix,
  rtt,
  screenCoordinate,
  sign,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec4,
} from 'three/tsl';

type Float = THREE.Node<'float'>;
type Uniform = THREE.UniformNode<'float', number>;

/** The band the lens keeps sharp (world units along the view): its middle, half its depth, and the fall-off past it. */
export interface FocusBand {
  focus: Uniform;
  dead: Uniform;
  range: Uniform;
}

/** Samples of the gather: a Vogel disc, turned per pixel so the few of them do not draw a pattern. */
const TAPS = 20;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Depth of field for the standard graph (computers, not ULTRA, which keeps three's `dof`): three passes, two of them at
 * half size, about the cost of one full-screen copy and a blur.
 *
 *  1. half size: the colour, and in its alpha how far out of focus each pixel is (signed: − in front of the band,
 *     + behind it, 0 inside);
 *  2. half size: each pixel gathers the samples of a disc as wide as the strongest blur, and takes one only if that
 *     sample's own blur reaches it (scatter as gather). A sample behind the pixel may spread over it no more than the
 *     pixel's own blur: a sharp slab keeps its edge against the blurred vault behind it, while an out-of-focus
 *     foreground still spreads over what is sharp. The alpha keeps how much of it came from such a foreground;
 *  3. full size: the sharp frame where it is in focus, the blur, read with a tent, where it is not (by the pixel's
 *     own focus, at full resolution: no halo of the background round a sharp silhouette), or where a foreground
 *     spreads over it.
 *
 * `radius` is the blur at full defocus in pixels of the image; 0 skips the gather (the frame passes through).
 */
export class Bokeh {
  readonly radius = uniform(0);
  /** the frame with the lens's blur, a texture of the image's size the grade samples */
  readonly frame: THREE.TextureNode;
  readonly targets: THREE.RenderTarget[];
  readonly views: Record<string, THREE.Node>;

  /**
   * @param source the frame (scene-referred), read at its own uv
   * @param distance per pixel, the distance (world units) to what it shows, read at the current uv
   * @param texel one pixel of the image (uv units)
   */
  constructor(source: THREE.TextureNode, distance: Float, band: FocusBand, texel: THREE.Node<'vec2'>) {
    const defocus = (d: Float): Float => {
      const off = d.sub(band.focus);
      return sign(off).mul(clamp(abs(off).sub(band.dead).div(max(band.range, 0.001)), 0.0, 1.0));
    };

    const pre = rtt(vec4(source.sample(uv()).rgb, defocus(distance)), null, null, { resolutionScale: 0.5, depthBuffer: false });
    pre.name = 'lens-prefilter';

    // in pixels of the half-size frame
    const reach = this.radius.mul(0.5);
    const half = texel.mul(2.0);
    const gather = Fn(() => {
      const c = pre.sample(uv()).toVar();
      const acc = c.rgb.toVar();
      const count = float(1).toVar();
      const front = float(0).toVar();
      If(reach.greaterThan(0.5), () => {
        const own = abs(c.a).mul(reach);
        const spin = interleavedGradientNoise(screenCoordinate.xy).mul(Math.PI * 2);
        for (let i = 0; i < TAPS; i++) {
          const r = reach.mul(Math.sqrt((i + 0.5) / TAPS));
          const a = spin.add(i * GOLDEN);
          const s = pre.sample(uv().add(vec2(cos(a), sin(a)).mul(r).mul(half)));
          // behind the pixel: it may not spread over it further than the pixel's own blur
          const behind = step(c.a.add(0.004), s.a);
          const size = mix(abs(s.a).mul(reach), min(abs(s.a).mul(reach), own.mul(2.0)), behind);
          const takes = smoothstep(r.sub(0.75), r.add(0.75), size);
          acc.addAssign(mix(acc.div(count), s.rgb, takes));
          count.addAssign(1);
          front.addAssign(takes.mul(float(1).sub(behind)).mul(step(s.a, -0.02)));
        }
      });
      return vec4(acc.div(count), clamp(front.mul(2.5 / TAPS), 0.0, 1.0));
    })();
    const blurred = rtt(gather, null, null, { resolutionScale: 0.5, depthBuffer: false });
    blurred.name = 'lens-gather';

    const composite = Fn(() => {
      const sharp = source.sample(uv());
      // a tent over the half-size blur (four bilinear reads a pixel apart): no blocks where it meets the sharp frame
      const t = texel;
      const b = blurred
        .sample(uv().add(vec2(t.x, t.y)))
        .add(blurred.sample(uv().add(vec2(t.x.negate(), t.y))))
        .add(blurred.sample(uv().add(vec2(t.x, t.y.negate()))))
        .add(blurred.sample(uv().sub(t)))
        .mul(0.25);
      const own = abs(defocus(distance)).mul(this.radius);
      const k = max(smoothstep(0.6, 1.8, own), b.a).mul(step(0.5, this.radius));
      return vec4(mix(sharp.rgb, b.rgb, k), sharp.a);
    })();
    const out = rtt(composite, null, null, { depthBuffer: false });
    out.name = 'lens';
    this.frame = out;
    this.targets = [pre.renderTarget!, blurred.renderTarget!, out.renderTarget!];
    this.views = {
      focus: vec4(abs(defocus(distance)), max(defocus(distance), 0.0), max(defocus(distance).negate(), 0.0), 1.0),
      lens: out,
    };
  }
}
