import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  abs,
  cameraPosition,
  float,
  materialColor,
  materialOpacity,
  max,
  mix,
  modelWorldMatrixInverse,
  normalize,
  positionLocal,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

/**
 * A cut-out with a body: the graphics the entrances draw on canvases (words, kanji, emblems, silhouettes) stand
 * in the room as thick cards instead of stickers on the lens. The plane is flat; its depth is found per pixel:
 * the eye's ray is followed back through a slab of `depth` behind the plane and the first point inside the cut-out
 * is where it meets the card's side wall. So the edge of a word seen off-axis shows its thickness, and it shifts
 * with the camera as a thing in the room would.
 *
 * It is a lit material: the key lamp, the side lights and the effects' own lights fall on the face and the walls
 * (the walls take their normal from the cut-out's outline), with a little light of its own on the face so it still
 * reads in a darkened vault. Fades with `.opacity`, like the flat sprites it replaces.
 */

export interface PlateOptions {
  /** plane size, local units (the PlaneGeometry's) */
  w: number;
  h: number;
  /** thickness of the card, local units */
  depth: number;
  /** colour of the walls; omitted: the face's own colour, darkened */
  side?: THREE.ColorRepresentation;
  /** light of its own on the face (0..1) */
  glow?: number;
  opacity?: number;
}

const STEPS = 10;

export function plateMaterial(map: THREE.Texture, o: PlateOptions): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true, // the entire relief lives in the shader on a flat quad
    roughness: 0.62,
    metalness: 0,
    opacity: o.opacity ?? 1,
  });
  m.name = 'vfx-plate';
  const size = uniform(new THREE.Vector2(o.w, o.h));
  const depth = uniform(o.depth);
  const sideCol = uniform(new THREE.Color(o.side ?? '#000000'));
  const sideMix = uniform(o.side === undefined ? 0 : 1);
  const glow = uniform(o.glow ?? 0.45);

  // every read of the canvas goes through these nodes: assigning `.map` later (a repainted counter, a swapped
  // face) moves all of them, as it would on a flat sprite
  const reads: THREE.TextureNode[] = [];
  // Keep the material compiled at boot usable for every canvas size. A literal
  // texel step would generate a new fragment program for each aspect ratio.
  const pixels = uniform(new THREE.Vector2());
  const resize = (t: THREE.Texture) => {
    const img = t.image as { width?: number; height?: number } | null;
    pixels.value.set(img?.width ?? 256, img?.height ?? 256);
  };
  resize(map);
  const read = (at: THREE.Node<'vec2'>): THREE.TextureNode => {
    const n = texture(map, at) as unknown as THREE.TextureNode;
    reads.push(n);
    return n;
  };
  let current = map;
  Object.defineProperty(m, 'map', {
    configurable: true,
    get: () => current,
    set: (t: THREE.Texture | null) => {
      if (!t) return;
      current = t;
      resize(t);
      for (const n of reads) n.value = t;
    },
  });

  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz;
  const dir = normalize(positionLocal.sub(eye));
  // seen from behind the card the walls grow toward the eye instead: the same march, mirrored
  const away = abs(dir.z).max(0.2);
  const stepUv = dir.xy.div(away).div(size);
  const u0 = uv();

  const front = read(u0);
  // the march: (found, uv of the hit). Everything below reads its result, so the loop runs before any of it.
  const hit = Fn(() => {
    const found = float(0).toVar();
    const hitUv = vec2(u0).toVar();
    Loop({ start: 1, end: STEPS + 1, type: 'int', condition: '<' }, ({ i }) => {
      const t = depth.mul(float(i).div(STEPS));
      const at = u0.add(stepUv.mul(t));
      const a = read(at).a;
      const inside = a.greaterThan(0.5).and(at.x.greaterThan(0)).and(at.x.lessThan(1)).and(at.y.greaterThan(0)).and(at.y.lessThan(1));
      If(found.equal(0).and(inside), () => {
        found.assign(1);
        hitUv.assign(at);
      });
    });
    return vec3(found, hitUv);
  })().toVar();
  const march = hit.x;
  const hitUv = hit.yz;

  // the wall's normal: across the outline, away from the inside of the cut-out
  const e = vec2(1.5).div(pixels);
  const gx = read(hitUv.add(vec2(e.x, 0))).a.sub(read(hitUv.sub(vec2(e.x, 0))).a);
  const gy = read(hitUv.add(vec2(0, e.y))).a.sub(read(hitUv.sub(vec2(0, e.y))).a);
  const wallN = normalize(vec3(gx.negate(), gy.negate(), 0.15));

  const faceness = smoothstep(0.35, 0.65, front.a);
  const wallTex = read(hitUv);
  const wallCol = mix(wallTex.rgb.mul(0.42), sideCol, sideMix);
  const albedo = mix(wallCol, front.rgb, faceness);
  const alpha = max(front.a, march);

  // `.color` tints it, as it does a flat sprite
  m.colorNode = albedo.mul(materialColor);
  m.normalNode = transformNormalToView(normalize(mix(wallN, vec3(0, 0, 1), faceness)));
  m.emissiveNode = front.rgb.mul(materialColor).mul(glow).mul(faceness);
  m.opacityNode = alpha.mul(materialOpacity);
  return m;
}

/**
 * Whether a canvas holds a crisp cut-out (lettering, a silhouette, a hard-edged emblem): little of its coverage
 * is half-transparent. Soft things (smoke, glows, haloes) stay flat sprites: a wall at their 50 % line would be
 * a hard edge they do not have.
 */
export function isCrisp(canvas: HTMLCanvasElement | OffscreenCanvas): boolean {
  const c = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!c || canvas.width === 0 || canvas.height === 0) return false;
  let data: Uint8ClampedArray;
  try {
    data = c.getImageData(0, 0, canvas.width, canvas.height).data;
  } catch {
    return false;
  }
  let covered = 0;
  let soft = 0;
  // every 3rd pixel is plenty
  for (let i = 3; i < data.length; i += 12) {
    const a = data[i]!;
    if (a > 15) {
      covered++;
      if (a < 240) soft++;
    }
  }
  const total = data.length / 12;
  return covered > total * 0.02 && soft < covered * 0.2;
}
