import * as T from 'three/webgpu';
import {
  Fn, agxToneMapping, clamp, float, interleavedGradientNoise, length, max, mix,
  screenCoordinate, screenUV, smoothstep, sRGBTransferOETF, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { AGX_EXPOSURE } from '../../../engine/grade/looks';
import { VAULT } from '../../../engine/vault';
import { preferences } from '../../../engine/preferences';
import type { RendererManager } from '../../../engine/RendererManager';
import type { Framing } from './Cabinet';

// Keep the engraving in the centre of a square sensor. Even on an ultrawide panel we
// light only the visible alcove. Its position on the page is applied at composition.
const FIELD = 1.52;
const cap = { low: 704, medium: 960, high: 1216, ultra: 1600 } as const;

export class Lens {
  private readonly plate = new T.RenderTarget(1, 1, {
    type: T.HalfFloatType,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    generateMipmaps: false,
  });
  private readonly offset = uniform(new T.Vector4());
  private readonly pan = uniform(new T.Vector4());
  private readonly texel = uniform(1);
  private readonly finish: T.RenderPipeline;
  private readonly recess?: T.RenderTarget;
  private exposed = false;

  constructor(private readonly rm: RendererManager, private readonly vault?: T.Scene) {
    this.plate.texture.name = 'Vetrina · HDR';
    if (vault) {
      // One out-of-focus layer for the room, sampled behind every exhibit. The
      // low resolution keeps the relief visible without sharp edges behind type.
      this.recess = new T.RenderTarget(960, 480, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
      this.recess.texture.name = 'Archivio · fondale';
    }
    // The title's actual colour transform and a local highlight roll-off. Keeping this
    // path separate avoids feeding a second camera into the table's temporal buffers.
    const composite = Fn(() => {
      const uv = screenUV.mul(this.offset.xy).add(this.offset.zw).toVar();
      const image = texture(this.plate.texture);
      const sample = (x: number, y: number) => image.sample(uv.add(this.texel.mul(vec2(x, y)))).rgb;
      const c = clamp(image.sample(uv).rgb, vec3(0), vec3(48)).toVar();
      const adjacent = sample(1, 0).add(sample(-1, 0)).add(sample(0, 1)).add(sample(0, -1)).mul(.25);
      const edge = clamp(c.sub(adjacent).mul(.22), vec3(-.024), vec3(.054));
      const bloom = sample(3, 3).add(sample(-3, 3)).add(sample(3, -3)).add(sample(-3, -3));
      const light = clamp(bloom.mul(.25).sub(.79), vec3(0), vec3(4)).mul(.056);
      const framed = max(c.add(edge).add(light), vec3(0));
      const rim = smoothstep(.343, .496, length(uv.sub(.5)));
      const room = this.recess
        ? texture(this.recess.texture, screenUV.mul(this.pan.xy).add(this.pan.zw)).level(float(1.47)).rgb.mul(.45)
        : vec3(.005);
      const enc = sRGBTransferOETF(agxToneMapping(mix(framed, room, rim), float(AGX_EXPOSURE)));
      const graded = rm.grading.apply(enc as T.Node<'vec3'>);
      const noise = interleavedGradientNoise(screenCoordinate.xy).sub(.5).div(255);
      return vec4(graded.add(noise), 1);
    })();
    this.finish = new T.RenderPipeline(rm.renderer, composite);
    this.finish.outputColorTransform = false;
  }

  draw(scene: T.Scene, camera: T.PerspectiveCamera, f: Framing) {
    const { width, height, span, x, y } = f;
    const r = this.rm.renderer;
    const q = this.rm.quality;
    const scale = preferences.graphics.scale / 100;
    // Allocate on a viewport or profile change only, never on a scroll, hover or
    // change of specimen. Phone lenses get their full device density first.
    const side = Math.min(width, height);
    const density = Math.max(q === 'low' ? 1 : 1.26, Math.min(2, window.devicePixelRatio || 1));
    const pixels = T.MathUtils.clamp(Math.ceil(Math.min(cap[q], side * FIELD * density) * scale / 64) * 64, 256, 1664);
    const samples = q === 'low' ? 0 : 4;
    if (this.plate.samples !== samples) {
      this.plate.dispose();
      this.plate.samples = samples;
    }
    this.plate.setSize(pixels, pixels);
    this.texel.value = 1 / pixels;
    const diameter = span * FIELD;
    this.offset.value.set(width / diameter, height / diameter, .5 - x / diameter, .5 - y / diameter);
    const aspect = width / Math.max(1, height) / 2;
    const u = Math.min(1, aspect) * .914, v = Math.min(1, 1 / aspect) * .917;
    this.pan.value.set(u, v, .5 - u * .5 + camera.position.x * .054,
      .5 - v * .5 + (camera.position.y - 1.96) * .039);
    // Keep the lens' animated focal length while recentering the view.
    const zoom = camera.view!.fullWidth / span;
    camera.setViewOffset(zoom, zoom, (zoom - FIELD) / 2, (zoom - FIELD) / 2, FIELD, FIELD);
    const tone = r.toneMapping, colour = r.outputColorSpace;
    this.rm.cleanFrame(() => {
      try {
        if (this.vault && this.recess && !this.exposed) {
          // Place the near plane *behind* the game table. Only architecture
          // can appear in the negative, never a slab or another seat's hand.
          const wall = new T.PerspectiveCamera(42, 2, 4, 19);
          wall.position.set(6.6, .35, VAULT.back + 13.2);
          wall.lookAt(5.2, 1.35, VAULT.back);
          r.setRenderTarget(this.recess);
          r.render(this.vault, wall);
          this.exposed = true;
        }
        r.setRenderTarget(this.plate);
        r.render(scene, camera);
        r.setRenderTarget(null);
        this.finish.render();
      } finally {
        // A failed driver compilation must not disable the table's colour transform.
        r.setRenderTarget(null);
        r.toneMapping = tone;
        r.outputColorSpace = colour;
      }
    });
  }

  dispose() {
    this.finish.dispose();
    this.plate.dispose();
    this.recess?.dispose();
  }
}
