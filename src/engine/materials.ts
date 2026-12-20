import * as THREE from 'three/webgpu';
import {
  color,
  float,
  vec2,
  vec3,
  mix,
  smoothstep,
  step,
  abs,
  atan,
  cos,
  fract,
  sin,
  max,
  min,
  length,
  uniform,
  uniformArray,
  varying,
  instanceIndex,
  uv,
  positionWorld,
  positionGeometry,
  positionView,
  normalWorld,
  normalView,
  positionViewDirection,
  faceDirection,
  dot,
  luminance,
  Fn,
  If,
  time,
  texture,
  normalMap,
  fwidth,
  exp,
  cameraPosition,
  cameraViewMatrix,
  renderGroup,
  vec4,
  mx_noise_float,
  normalWorldGeometry,
  normalViewGeometry,
  tangentView,
  bitangentView,
  clamp,
} from 'three/tsl';
import { n1, n2, fbm, planarUV, shift } from './noise';
import { VAULT } from './vault';
import { tableTextures } from './tableTextures';
import { crisp, pixelScale } from './detail';
import { MARKS_AREA, WEAR_TILE, tableMarks, tableWear } from './tableGraphics';
import { PEDESTAL, PLAYER_COLORS, PLINTH, SLOT_WELL, TABLE, WORKS, panelBounds, slotCenter } from './layout';
import { DEVICE } from './device';

/**
 * TSL material library for the "Archivio Cinetico" vault.
 *
 * The console table follows the CAVEAU 07 master pack (docs/art-pack/): brushed gunmetal chassis, warm cream
 * composite decks, smoked circuit glass in the wells, a lathe-turned steel dial, an etched brass plaque, knurled
 * grips. Those surfaces read the pack's PBR maps (see tableTextures.ts). Everything else is procedural: directional
 * brushed brass, CNC-milled steel, Tadao-Ando form-tie concrete, the joint-inlaid vault floor — with real
 * screen-space Mikkelsen surface-gradient normal relief, band-limited to what the pixel grid can resolve.
 */

export const PALETTE = {
  gunmetal: '#2B3036',
  cream: '#D8D2C5',
  brass: '#A68B5B',
  paper: '#F2EDE4',
  graphite: '#0E0F12',
  vermilion: '#E83828',
  cobalt: '#1D5BFF',
  kintsugi: '#E6B84C',
} as const;

/** Circuit light of the two decks' glass (the pack's emissive hues: a touch hotter than the UI player colours). */
export const CIRCUIT_COLORS = ['#FF2E24', '#2E8BFF'] as const;

type FloatNode = THREE.Node<'float'>;
type Vec2Node = THREE.Node<'vec2'>;
type Vec3Node = THREE.Node<'vec3'>;
type Vec4Node = THREE.Node<'vec4'>;

/* ── surface detail tier ─────────────────────────────────────────────────── */
/**
 * Shader detail of the procedural surfaces. 'lite' drops the layers that cost the most per fragment
 * for the least on screen (worley micro-pits / micro-pores, the animated portrait wisps) and the
 * clearcoat lobe of the floor, and reads the table's tiled maps once instead of twice. Pick it once at boot, before
 * SceneManager / SlabFactory build their materials: the boot (main.ts, dev/fxLab.ts) picks 'lite' when the
 * tier is pinned `?q=low`, or on the WebGL2 backend unless pinned `?q=high`.
 * Every builder also takes an explicit `detail` argument that overrides this default.
 */
export type SurfaceDetail = 'full' | 'lite';
let surfaceDetail: SurfaceDetail = 'full';

export function setSurfaceDetail(detail: SurfaceDetail): void {
  surfaceDetail = detail;
}

export function getSurfaceDetail(): SurfaceDetail {
  return surfaceDetail;
}

/* ── band-limiting helpers ───────────────────────────────────────────────── */
/** Size of one pixel of the image at the fragment, in the units of `p` (world or object space). */
export function pixelFootprint(p: Vec3Node = positionWorld): FloatNode {
  return max(length(p.dFdx()), length(p.dFdy())).mul(pixelScale);
}

/**
 * Band limit for procedural detail of `freq` cycles per unit: 1 while a cycle spans 5+ pixels,
 * 0 by the pixel Nyquist limit (2 px per cycle), where the detail could only sparkle and crawl.
 */
export function detailFade(footprint: FloatNode, freq: number): FloatNode {
  return float(1).sub(smoothstep(0.2, 0.5, footprint.mul(freq)));
}

/**
 * Pre-filtered soft line on a distance-like field `d` (0 on the line, profile `smoothstep(width, 0, d)`):
 * widened to about a pixel when it gets thinner and dimmed by the same ratio, so sub-pixel lines fade
 * evenly instead of breaking into dotted glitter. Identical to the plain profile up close.
 */
export function aaLine(d: FloatNode, width: number): FloatNode {
  const w = length(vec2(d.dFdx(), d.dFdy())).mul(pixelScale).mul(0.75).add(width);
  return smoothstep(w, 0.0, d).mul(float(width).div(w));
}

/**
 * Evaluates `build()` only where `weight` > 0 (a dynamic branch, coherent across the screen because
 * the weight follows the pixel footprint): sub-pixel layers cost nothing at gameplay distance.
 * The result is not faded; multiply it by `weight` where it is used.
 */
export function whenVisible(weight: FloatNode, build: () => FloatNode): FloatNode {
  return Fn(() => {
    const out = float(0).toVar();
    If(weight.greaterThan(0.001), () => {
      out.assign(build());
    });
    return out;
  })() as unknown as FloatNode;
}

/**
 * Unparametrized screen-space surface-gradient bump mapping (Morten S. Mikkelsen).
 * Works directly on procedural world/local TSL height fields (unlike Three's `bumpMap`,
 * which only perturbs `TextureNode` UVs) and guards `fDet` against zero so grazing
 * silhouettes can never emit `NaN` into the HDR bloom chain. Feed it band-limited heights
 * (`detailFade` / `aaLine`): a height that varies within a pixel turns into specular glitter.
 */
export function proceduralBump(height: FloatNode, scale: number | FloatNode = 1): Vec3Node {
  const s = typeof scale === 'number' ? float(scale) : scale;
  const vSigmaX = positionView.dFdx();
  const vSigmaY = positionView.dFdy();
  const vN = normalView;
  const R1 = vSigmaY.cross(vN);
  const R2 = vN.cross(vSigmaX);
  const fDet = vSigmaX.dot(R1).mul(faceDirection);
  const dBs = height.dFdx().mul(s);
  const dBt = height.dFdy().mul(s);
  const vGrad = fDet.sign().mul(R1.mul(dBs).add(R2.mul(dBt)));
  return max(fDet.abs(), float(1e-7)).mul(vN).sub(vGrad).normalize();
}

/**
 * Hot-core tint for a lit colour: the colour itself, bleached toward warm white only as far as its own
 * luminance allows — warm-white lenses go white-hot, vermilion / cobalt stay saturated.
 */
function hotTint(c: THREE.Node<'color'>) {
  return mix(c, vec3(1.0, 0.96, 0.9), luminance(c).mul(0.6).clamp(0.0, 0.6));
}

/**
 * Builds a tailored procedural studio scene for `PMREMGenerator.fromScene(...)` matching the
 * Archivio Cinetico vault: soft overhead gallery louvers, brass rim reflectors, restrained
 * vermilion/cobalt lateral accents, a stone floor bounce, and a controlled dark zone along the
 * overhead-front mirror angle so slab glass never whites out while metals gleam. The louvers and
 * the bounce stay close to neutral: the warmth of the vault comes from its lights and its stone,
 * a strongly tinted environment would cast sepia over every metal and the grey concrete.
 */
export function buildVaultEnvironment(): { scene: THREE.Scene; dispose(): void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#090A0C');
  const disposables: { dispose(): void }[] = [];

  const panel = (
    w: number,
    h: number,
    hex: string,
    intensity: number,
    pos: [number, number, number],
    look: [number, number, number] = [0, 0, 0],
  ): void => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.lookAt(look[0], look[1], look[2]);
    scene.add(m);
    disposables.push(geo, mat);
  };

  // Overhead gallery louvers (split behind & to the sides of zenith so the -0.8 slab pitch stays clean)
  panel(14, 3.2, '#FFF3E6', 3.4, [0, 11.5, -5.2], [0, 0, 0]);
  panel(12, 2.4, '#FFF7EE', 2.4, [0, 12.0, -1.2], [0, 0, 0]);
  panel(3.0, 11, '#FFF0DE', 2.6, [-7.5, 9.5, -1.0], [0, 0, 0]);
  panel(3.0, 11, '#FFF0DE', 2.6, [7.5, 9.5, -1.0], [0, 0, 0]);

  // Brass horizon rim strips — give chamfered brass, bronze, milled steel & obsidian crisp specular edges
  panel(18, 1.4, '#E6CDA2', 2.2, [0, 2.6, -12], [0, 1.2, 0]);
  panel(14, 1.1, '#DCC59F', 1.5, [-12, 3.2, 1.5], [0, 1.0, 0]);
  panel(14, 1.1, '#DCC59F', 1.5, [12, 3.2, 1.5], [0, 1.0, 0]);

  // Subtle player-side atmospheric rim whispers (vermilion left, cobalt right — restrained, editorial)
  panel(8, 3.5, PALETTE.vermilion, 0.65, [-13, 5.5, 3.5], [0, 0.5, 0]);
  panel(8, 3.5, PALETTE.cobalt, 0.65, [13, 5.5, 3.5], [0, 0.5, 0]);

  // Soft low front fill (kept dim so glass stays transparent, just enough for front bevels)
  panel(14, 1.8, '#F2ECE4', 0.75, [0, 2.0, 13.5], [0, 0.5, 0]);

  // Bounce from below (dark floor under a cream deck, barely warm)
  panel(22, 22, '#34322E', 0.85, [0, -8, 0], [0, 0, 0]);

  return {
    scene,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/* ── console table surfaces (CAVEAU 07 master pack) ──────────────────────── */
/** World size of one repeat of the tiled maps. */
const CHASSIS_TILE: readonly [number, number] = [2.6, 2.6];
const CREAM_TILE: readonly [number, number] = [2.7, 2.7];
/** The brass crop is 992 × 372 px. */
const BRASS_TILE: readonly [number, number] = [1.2, 0.45];
/** The knurl crop is 1024 × 368 px (mirror-tiled): square diamonds, about 38 to the unit. */
const KNURL_TILE: readonly [number, number] = [0.8, 0.2875];
/**
 * Lift on the gunmetal's albedo. The pack's base (#2B3036) is the colour the chassis shows in its render; as the
 * reflectance of a 0.88 metal under this vault's dim environment it would read as black plastic.
 */
const CHASSIS_GAIN = 2.95;
const KNURL_GAIN = 2.0;

/**
 * Light of the table's own fixtures that no scene light carries (set by SceneManager, dimmed with the room).
 * `frontFill`: the cove strip under the front lip, washing the fascia below it (and mirrored in the floor).
 * `foot`: the cove strip round the plinth's foot, spilling on the floor round it.
 */
export const TABLE_LIGHT = { frontFill: uniform(1), foot: uniform(1) };
/** World y of the cove strip under the front lip (the fascia it lights hangs below it). */
export const FRONT_COVE_Y = -0.44;

/**
 * A ring of light that runs through the table from a point of its top (a slab docks, a knuckle raps it): the
 * circuits under the glass surge as it passes, the decks and the chassis carry a breath of its colour.
 * One at a time; driven by `SceneManager.wave`. Kept in the render group: a table that stands still is not sent
 * its uniforms again.
 */
export const TABLE_WAVE = {
  center: uniform(new THREE.Vector2(0, 0)).setGroup(renderGroup),
  radius: uniform(0).setGroup(renderGroup),
  strength: uniform(0).setGroup(renderGroup),
  color: uniform(new THREE.Color('#FFE9CF')).setGroup(renderGroup),
};
/** Where the pointer is on the table's top (world x, z) and how much it counts (0 away … 1): the glass answers it. */
export const TABLE_POINTER = {
  at: uniform(new THREE.Vector2(99, 99)).setGroup(renderGroup),
  level: uniform(0).setGroup(renderGroup),
};

/** What is cut, etched and enamelled on the table's top at world position `p` (R, G, B: see `tableGraphics`). */
function marksAt(p: Vec3Node): Vec3Node {
  const q = vec2(p.x.sub(MARKS_AREA.x0).div(MARKS_AREA.w), float(1).sub(p.z.sub(MARKS_AREA.z0).div(MARKS_AREA.d)));
  return crisp(texture(tableMarks(), q)).rgb as unknown as Vec3Node;
}

/** The wear of use at `q` (world units on the face): R grease and fingerprints, G hairline scratches, B dust. */
function wearAt(q: Vec2Node): Vec3Node {
  return crisp(texture(tableWear(), q.div(WEAR_TILE))).rgb as unknown as Vec3Node;
}

/** The enamel let into the top at `p`: brass between the decks, the seat's colour on its own side. */
function enamelAt(p: Vec3Node): Vec3Node {
  const seat = mix(color(PALETTE.vermilion), color(PALETTE.cobalt), step(0.0, p.x));
  return mix(color('#C9A45C'), seat, step(1.7, abs(p.x))) as unknown as Vec3Node;
}

/** How much of the table's wave is passing at world position `p` (0..strength): a soft front, a longer wake behind. */
function waveAt(p: Vec3Node): FloatNode {
  const d = length(p.xz.sub(TABLE_WAVE.center)).sub(TABLE_WAVE.radius);
  const front = smoothstep(0.34, 0.0, d).mul(smoothstep(-1.1, 0.0, d));
  return front.mul(TABLE_WAVE.strength) as unknown as FloatNode;
}

/**
 * The cove strip's wash on a surface of colour `albedo`: front-facing fragments only, brightest right under the
 * strip and dying down the fascia. A painted light (emissive), so the vertical front reads without one more
 * shadow-casting lamp in every fragment's lighting loop.
 */
function frontFill(albedo: Vec3Node, gain: number): Vec3Node {
  const facing = smoothstep(0.55, 0.92, normalWorld.z);
  const below = positionWorld.y.sub(FRONT_COVE_Y);
  const fall = exp(below.mul(2.6)).min(1.0).mul(smoothstep(0.02, -0.03, below));
  return albedo.mul(facing.mul(fall).mul(TABLE_LIGHT.frontFill).mul(gain)) as unknown as Vec3Node;
}

/**
 * Reads a seamless map at `q` (world units), one repeat every `size` units. With 'full' detail a second, larger,
 * offset read is blended in, so no scratch is seen repeating along the table.
 */
function tiled(tex: THREE.Texture, q: Vec2Node, size: readonly [number, number], detail: SurfaceDetail): Vec4Node {
  const a = crisp(texture(tex, q.div(vec2(size[0], size[1]))));
  if (detail !== 'full') return a as unknown as Vec4Node;
  const b = crisp(texture(tex, q.div(vec2(size[0] * 1.63, size[1] * 1.63)).add(vec2(0.37, 0.19))));
  return mix(a, b, 0.5) as unknown as Vec4Node;
}

/**
 * A physical material that is anisotropic only on meshes whose geometry carries its own tangents. Elsewhere three
 * builds the frame from the uv derivatives, scaled but not unit (on a stretched uv one axis all but vanishes): its
 * anisotropic lobe then loses its falloff and a lamp spreads over the whole face (white-hot bars on the pedestal's
 * turned rings). Every geometry layout is a build of its own, so the choice is made mesh by mesh.
 */
class TangentAnisotropicMaterial extends THREE.MeshPhysicalNodeMaterial {
  private tangents = true;

  override setup(builder: THREE.NodeBuilder): void {
    this.tangents = builder.geometry?.hasAttribute('tangent') === true;
    super.setup(builder);
  }

  override get useAnisotropy(): boolean {
    return this.tangents && super.useAnisotropy;
  }
}

/**
 * The strokes of a brushed finish on a face mapped with `q` (planarUV: they run along u). Three octaves, about 1/60,
 * 1/140 and 1/320 of a unit apart (a pixel at gameplay distance is about 1/180), long and hairline-thin, each drawn
 * only while it spans a few pixels. `lost` (0..1) is how much of the brushing the pixel cannot resolve: the BRDF
 * takes it over (anisotropy, roughness), so the finish reads the same from the table and from a close-up.
 */
function brushStrokes(q: Vec2Node, fp: FloatNode): { height: FloatNode; lost: FloatNode } {
  const f1 = detailFade(fp, 60.0);
  const f2 = detailFade(fp, 140.0);
  const f3 = detailFade(fp, 320.0);
  const s1 = mx_noise_float(vec3(q.x.mul(0.8), q.y.mul(60.0), 0.5)).mul(f1);
  const s2 = whenVisible(f2, () => mx_noise_float(vec3(q.x.mul(1.5), q.y.mul(140.0), 3.7))).mul(f2);
  const s3 = whenVisible(f3, () => mx_noise_float(vec3(q.x.mul(3.0), q.y.mul(320.0), 7.1))).mul(f3);
  const height = s1.mul(0.0006).add(s2.mul(0.00026)).add(s3.mul(0.0001));
  const lost = float(3.0).sub(f1).sub(f2).sub(f3).div(3.0);
  return { height: height as unknown as FloatNode, lost: lost as unknown as FloatNode };
}

/**
 * MAT_01: satin brushed gunmetal of the console chassis (table body, pedestal base, plinth foot). Mapped in world
 * space, so the brushing runs along x on the top and the front, along z on the flanks.
 *
 * Brushed, not stone: the strokes are a relief of their own (`brushStrokes`), straight and fine; the pack's relief
 * keeps only a whisper of its waves and its few deep scratches. Anisotropic on every desktop (WebGPU and WebGL2;
 * phones keep the isotropic lobe), on the table body, which carries tangents (`TangentAnisotropicMaterial`): a
 * lamp's highlight stretches across the strokes, which is what tells brushed metal from grey paint. The stretch is
 * set in the world (across the strokes, in the face's plane), whatever way the tangents run. Every arris is worn a
 * shade lighter and smoother.
 */
export function gunmetalMaterial(detail: SurfaceDetail = surfaceDetail): THREE.MeshStandardNodeMaterial {
  const t = tableTextures();
  const brushed = detail === 'full' || !DEVICE.handheld;
  const m = brushed
    ? new TangentAnisotropicMaterial({ metalness: 0.88, roughness: 0.42 })
    : new THREE.MeshStandardNodeMaterial({ metalness: 0.88, roughness: 0.42 });
  const p = positionWorld;
  const q = planarUV();
  const albedo = tiled(t.chassisAlbedo, q, CHASSIS_TILE, detail);
  const ahr = tiled(t.chassisAhr, q, CHASSIS_TILE, detail);
  // edge wear: where the surface turns within a few pixels (bevels, chamfer ridges)
  const wear = smoothstep(0.08, 0.4, length(fwidth(normalWorld)));
  // the table's top (and its sloping front): what the workshop cut, etched and enamelled on it
  const top = smoothstep(0.35, 0.6, normalWorld.y).mul(step(-0.46, p.y)).mul(step(p.y, WORKS.top + 0.017));
  const marks = marksAt(p).mul(top);
  const groove = marks.r;
  const etch = marks.g;
  const enamel = marks.b;
  // round the pedestal, between the two milled rings, the top was faced on the lathe: a band of fine turning
  const fp = pixelFootprint(p);
  const r = length(vec2(p.x.sub(PEDESTAL.x), p.z.sub(PEDESTAL.z)));
  const faced = smoothstep(1.47, 1.5, r).mul(smoothstep(1.645, 1.62, r)).mul(top);
  const turning = sin(r.mul(560.0)).mul(detailFade(fp, 90.0)).mul(faced);
  // the strokes, except where the lathe faced the top
  const strokes = brushed ? brushStrokes(q, fp) : { height: float(0), lost: float(1) };
  const stroked = float(1).sub(faced);
  // what use leaves: grease dulls the brushing, a scratch bares bright metal
  const used = wearAt(q);
  // The pack's colour, its streaks at half contrast (at full they cross the strokes like a weave) and its chroma
  // trimmed: #2B3036 is a swatch, and as a metal's reflectance in linear light its blue would double, every lamp
  // mirrored in it would come back denim.
  const swatch = mix(color(PALETTE.gunmetal), albedo.rgb, 0.55);
  const steel = mix(vec3(luminance(swatch)), swatch, 0.6);
  const bare = steel.mul(CHASSIS_GAIN).mul(wear.mul(0.9).add(1.0)).mul(faced.mul(0.16).add(1.0)).mul(used.g.mul(0.22).add(1.0));
  // a milled groove is dark, a laser's mark frosted and pale, enamel its own colour
  const cut = bare.mul(float(1.0).sub(groove.mul(0.66)));
  const frosted = mix(cut, cut.mul(2.5).add(0.07), etch);
  const col = mix(frosted, enamelAt(p).mul(0.85), enamel.mul(0.92));
  // Contact on the fixed chassis. The ring and the step below the plate occlude the light even in MSAA,
  // where there is no screen-space AO. Keep their penumbra out of the dial itself.
  const plate = WORKS.plaque;
  const dPlate = boxDistance(p.xz, 0, plate.z, plate.w * 0.5 + 0.1, plate.d * 0.5 + 0.1);
  const foot = smoothstep(0.13, -0.035, dPlate).mul(0.52).add(smoothstep(1.63, 1.4, r).mul(0.64));
  const open = float(1).sub(foot.mul(top));
  m.colorNode = col.mul(open);
  m.aoNode = open;
  // satin: the map's roughness streaks at a third of their swing, the unresolved strokes a little rougher
  const rough = mix(mix(float(0.29), float(0.45), ahr.b), float(0.21), wear)
    .add(strokes.lost.mul(stroked).mul(0.05))
    .add(used.r.mul(0.2))
    .sub(used.g.mul(0.12))
    .add(groove.mul(0.2));
  // Bead blasted slope: it faces the two side spots squarely in the low shots.
  const apron = smoothstep(2.94, 3.03, p.z).mul(top);
  m.roughnessNode = mix(mix(rough, float(0.7), etch.mul(0.9)), float(0.34), enamel).add(apron.mul(0.16)).clamp(0.16, 0.9);
  m.metalnessNode = mix(float(0.88), float(0.15), enamel);
  // the relief: the strokes, a whisper of the map's waves and scratches, the grooves cut in them
  m.normalNode = proceduralBump(
    strokes.height.mul(stroked).add(ahr.g.mul(0.0012)).sub(groove.mul(0.0032)).add(turning.mul(0.00013)).add(etch.mul(0.0003)),
    1.0,
  );
  if (brushed) {
    // across the strokes, in the face's plane, in the tangent frame three lights with; stronger the less of the
    // brushing the pixel resolves; none on the lathe's band, the enamel and the frosted etching. It fades out on
    // faces seen edge-on: there three's bent normal for the environment swings to the horizon and the stretched
    // lobe of a lamp turns a millimetre arris into a white-hot bar
    const along = mix(vec3(1, 0, 0), vec3(0, 0, 1), step(0.5, abs(normalWorldGeometry.x)));
    const across = normalViewGeometry.cross(cameraViewMatrix.mul(vec4(along, 0.0)).xyz) as unknown as Vec3Node;
    const dir = vec2(dot(across, tangentView as unknown as Vec3Node), dot(across, bitangentView as unknown as Vec3Node));
    const facing = smoothstep(0.1, 0.45, abs(dot(normalViewGeometry, positionViewDirection)));
    const strength = strokes.lost.mul(0.3).add(0.45).mul(stroked).mul(float(1).sub(max(enamel, etch))).mul(facing).mul(float(1).sub(apron.mul(0.7)));
    // (meshes without their own tangents stay isotropic: see TangentAnisotropicMaterial)
    (m as THREE.MeshPhysicalNodeMaterial).anisotropyNode = dir.div(max(length(dir), 1e-4)).mul(strength);
  }
  // the table's wave passes through the chassis as a breath of its colour on the brushing
  const wave = (TABLE_WAVE.color as unknown as Vec3Node).mul(waveAt(positionWorld).mul(ahr.g.mul(0.5).add(0.5)).mul(0.05));
  m.emissiveNode = frontFill(col, 0.9).add(wave);
  m.name = 'gunmetal';
  return m;
}

/** Fold the mirrored decks and find the nearest collar in each row. Limit the repeat at the outermost
 * centre so the empty shoulders take no phantom shadow. Distances include the collar's rounded shoulder. */
function collarDistance(p: Vec3Node, first: number, last: number): FloatNode {
  const a = slotCenter(1, first);
  const b = slotCenter(1, last);
  const pitch = (a.x - b.x) / (last - first);
  const x = abs(p.x);
  const i = x.sub(b.x).div(pitch).round().clamp(0, last - first);
  const q = vec2(x.sub(i.mul(pitch)), p.z);
  const radius = 0.096;
  return boxDistance(q, b.x, b.z, SLOT_WELL.W * 0.5 - 0.038, SLOT_WELL.H * 0.5 - 0.038).sub(radius);
}

/**
 * MAT_02: warm cream matte composite of the two deck plates. `seamZ` is the world z of the recessed joint between
 * the upper plate (slots 1-4) and the lower one (slots 5-7), cut into the top face only.
 */
export function creamCompositeMaterial(seamZ: number, detail: SurfaceDetail = surfaceDetail): THREE.MeshStandardNodeMaterial {
  const t = tableTextures();
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.02, roughness: 0.75 });
  const p = positionWorld;
  const q = planarUV(p);
  const albedo = tiled(t.creamAlbedo, q, CREAM_TILE, detail);
  const ahr = tiled(t.creamAhr, q, CREAM_TILE, detail);
  const face = step(0.5, normalWorld.y);
  const seam = aaLine(abs(p.z.sub(seamZ)), 0.012).mul(face);
  const b = panelBounds(1);
  const deckEdge = min(min(abs(p.x).sub(b.x0), float(b.x1).sub(abs(p.x))), float(b.z1).sub(abs(p.z)));
  const d = min(collarDistance(p, 0, 3), collarDistance(p, 4, 6));
  const shadow = exp(d.max(0).mul(-19)).mul(0.36).add(smoothstep(0.018, 0.0, d).mul(0.27));
  const gasket = smoothstep(0.06, 0.0, deckEdge).mul(0.23);
  const open = float(1).sub(shadow.add(gasket).mul(face));
  // the arrises of the plates and of the wells cut in them are handled smooth: a shade lighter, a little glossier
  const wear = smoothstep(0.08, 0.4, length(fwidth(normalWorld)));
  // silk-screened on the plates: graphite ink for the measures and the legends, the seat's colour for its marks;
  // engraved lines where the workshop cut them
  const marks = marksAt(p).mul(face);
  const used = wearAt(q);
  const plain = albedo.rgb.mul(ahr.r).mul(float(1).sub(seam.mul(0.62))).mul(wear.mul(0.16).add(1.0)).mul(float(1.0).sub(used.b.mul(0.05)));
  const printed = mix(plain, vec3(0.043, 0.038, 0.035), marks.g);
  const col = mix(printed, enamelAt(p).mul(0.9), marks.b.mul(0.92)).mul(float(1.0).sub(marks.r.mul(0.5)));
  const inked = max(marks.g, marks.b);
  m.colorNode = col.mul(open);
  m.aoNode = open;
  // matte composite; the ink is a shade glossier, and so is wherever a hand has been
  m.roughnessNode = mix(float(0.68), float(0.82), ahr.b).add(seam.mul(0.1)).sub(wear.mul(0.22)).sub(inked.mul(0.16)).sub(used.r.mul(0.14)).clamp(0.3, 0.95);
  m.normalNode = proceduralBump(ahr.g.mul(0.006).sub(seam.mul(0.004)).sub(marks.r.mul(0.003)).add(inked.mul(0.0004)), 1.0);
  // the table's wave: the composite takes the light that runs under it (top face only)
  m.emissiveNode = col.mul(TABLE_WAVE.color as unknown as Vec3Node).mul(waveAt(p).mul(face).mul(0.42));
  m.name = 'cream-composite';
  return m;
}

/** MAT_07A: dark diamond-knurled steel of the grip strips along the front and the flanks. */
export function knurlMaterial(): THREE.MeshStandardNodeMaterial {
  const t = tableTextures();
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.86, roughness: 0.5 });
  const q = planarUV().div(vec2(KNURL_TILE[0], KNURL_TILE[1]));
  const albedo = crisp(texture(t.knurlAlbedo, q));
  const ahr = crisp(texture(t.knurlAhr, q));
  const col = albedo.rgb.mul(ahr.r).mul(KNURL_GAIN);
  m.colorNode = col;
  m.roughnessNode = mix(float(0.32), float(0.72), ahr.b);
  m.normalNode = proceduralBump(ahr.g, 0.02);
  // the diamond tips catch the cove strip: lit by height, so the knurl reads even where no lamp reaches
  m.emissiveNode = frontFill(col.mul(ahr.g.mul(1.6).add(0.2)), 2.4);
  m.name = 'knurl';
  return m;
}

/**
 * Blackened, bead-blasted steel of the table's hardware: bolts, bezels, frames, the throats of the wells, the
 * backing plates of the front console. No tool marks (the milled steel's lathe rings belong to the pedestal).
 */
export function darkSteelMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.42 });
  const p = positionWorld;
  const q = planarUV(p);
  const grain = n2(q.mul(90.0)).mul(detailFade(pixelFootprint(p), 90.0));
  const cloud = n1(q.mul(2.6));
  const col = color('#565A62').mul(float(1.0).add(grain.mul(0.05)).add(cloud.mul(0.06)));
  const apron = smoothstep(TABLE.chamferZ, TABLE.chamferZ + 0.08, p.z).mul(smoothstep(-0.49, -0.37, p.y));
  m.colorNode = col.mul(float(1).sub(apron.mul(0.53)));
  m.roughnessNode = float(0.42).add(grain.mul(0.05)).add(cloud.mul(0.05)).add(apron.mul(0.21)).clamp(0.3, 0.7);
  m.emissiveNode = frontFill(col, 0.7);
  m.name = 'dark-steel';
  return m;
}

/**
 * MAT_03: aged etched brass of the centre plaque (a 16:9 plane, uv 0..1). `overlay` is a transparent canvas with the
 * engine's own engraving (border, caption): its ink turns the brass dark, rough and less metallic, like the patina
 * in the etched letters of the map.
 */
export function brassPlaqueMaterial(overlay: THREE.Texture): THREE.MeshPhysicalNodeMaterial {
  const t = tableTextures();
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.9, roughness: 0.4, clearcoat: 0.18, clearcoatRoughness: 0.3 });
  const albedo = crisp(texture(t.plaqueAlbedo));
  const orm = crisp(texture(t.plaqueOrm));
  const ink = crisp(texture(overlay));
  const field = smoothstep(0.38, 0.82, orm.b);
  const brush = brushStrokes(positionWorld.xz, pixelFootprint());
  m.colorNode = mix(albedo.rgb.mul(orm.r).mul(vec3(1.26, 1.32, 1.48)), ink.rgb, ink.a);
  m.roughnessNode = mix(mix(float(0.24), float(0.55), orm.g), float(0.72), ink.a);
  m.metalnessNode = mix(orm.b.mul(0.95), float(0.45), ink.a);
  // The deep cut belongs to the lettering. The same normal strength on the surrounding brass made every
  // hairline scratch a gouge. Let the brushed field catch the box as a single satin reflection.
  const strength = mix(float(0.6), float(0.16), field);
  const struck = normalMap(crisp(texture(t.plaqueNormal)), vec2(strength));
  m.normalNode = struck.add(proceduralBump(brush.height.mul(field).sub(ink.a.mul(0.0009))).sub(normalView)).normalize();
  m.name = 'brass-plaque';
  return m;
}

/**
 * MAT_06: lathe-turned steel face of the central dial (a disc, uv centred). The map's inner disc ends at
 * `DIAL_DISC` of the uv radius; `legend` is the engine's engraved legend, drawn in the ring the map leaves blank.
 * Anisotropic along the geometry's tangent (the pack's radial 0.65): on a disc whose tangents point outwards, a
 * lamp draws the two bright sectors of turned steel, and they swing as the camera moves.
 */
const DIAL_DISC = 0.4966 / 0.5;

export function dialDiscMaterial(legend: THREE.Texture): THREE.MeshPhysicalNodeMaterial {
  const t = tableTextures();
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.92, roughness: 0.32, anisotropy: 0.65 });
  const q = uv().sub(0.5).mul(DIAL_DISC).add(0.5);
  const albedo = crisp(texture(t.dialAlbedo, q));
  const orm = crisp(texture(t.dialOrm, q));
  const ink = crisp(texture(legend));
  // the key spot sits right above the disc: its albedo is held under paper white so the steel never clips
  m.colorNode = mix(albedo.rgb.mul(orm.r).mul(0.94), ink.rgb, ink.a);
  m.roughnessNode = mix(orm.g.clamp(0.29, 0.53), float(0.68), ink.a);
  m.metalnessNode = mix(orm.b.mul(0.92), float(0.5), ink.a);
  const steel = smoothstep(0.5, 0.9, orm.b);
  const strength = mix(float(0.46), float(0.065), steel);
  m.normalNode = normalMap(crisp(texture(t.dialNormal, q)), vec2(strength));
  m.name = 'dial-disc';
  return m;
}

/** How far under the pane its traces lie (world units), and the pitch of the vias below them (per unit). */
const GLASS_DEPTH = 0.05;
const GLASS_VIAS = 16;

/** Region of a well's pane kept clear for its legend, in world units from the pane's centre (z < 0 = back). */
export interface GlassQuietZone {
  /** Dial centre z and radius, in the coordinates of the pane. */
  ring: Vec2Node;
  /** Category plate centre z, half width, half height. */
  plate: Vec3Node;
}

/**
 * MAT_04 / MAT_05: smoked glass floor of a card well, laminated over glowing PCB traces (vermilion for P1, cobalt
 * for P2). `size` is the plane's world size: the square map keeps its aspect and is cropped at the sides, so the
 * traces run in from the edges. `ambient` dims every well with the room.
 *
 * Read in three seconds: the traces are a frame, not a background. They glow in a band along the pane's edge and
 * fall to a whisper towards the middle and inside `quiet` (the legend's dial ring and code plate), which sits on a
 * calm, slightly darker field. A double hairline runs along the rim, brighter at the four corners.
 * The pane is edge-lit: the glass itself carries a little of the circuit's hue, gathering towards its rim, so it
 * reads as crimson / navy glass and never as a black screen.
 * Saturated light does not reach the bloom threshold by itself: past level 2.2 the frame gains a white-hot core,
 * so only an active slot blooms.
 */
export function circuitGlassMaterial(
  player: 0 | 1,
  size: { w: number; h: number },
  ambient: THREE.UniformNode<'float', number>,
  quiet: GlassQuietZone,
  drive: Vec2Node,
): THREE.MeshPhysicalNodeMaterial {
  const t = tableTextures();
  const maps =
    player === 0
      ? { albedo: t.glassP1Albedo, normal: t.glassP1Normal, orm: t.glassP1Orm, emissive: t.glassP1Emissive }
      : { albedo: t.glassP2Albedo, normal: t.glassP2Normal, orm: t.glassP2Orm, emissive: t.glassP2Emissive };
  const level = drive.x;
  const pulse = drive.y;
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.08,
    roughness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    ior: 1.52,
  });
  const u = uv();
  const q = vec2(u.x.sub(0.5).mul(size.w / size.h).add(0.5), u.y);
  const albedo = crisp(texture(maps.albedo, q));
  const orm = crisp(texture(maps.orm, q));
  // the traces lie under the pane, not on it: they are read where the line of sight meets their layer, so they
  // slide behind the legend as the camera moves, and a grid of vias deeper still slides twice as far
  const sight = cameraPosition.sub(positionWorld);
  const lean = sight.xz.div(sight.y.max(0.6)).mul(GLASS_DEPTH);
  const under = vec2(lean.x.negate(), lean.y).div(size.h);
  const traces = crisp(texture(maps.emissive, q.add(under)));
  const hue = color(CIRCUIT_COLORS[player]);
  const deep = positionWorld.xz.sub(lean.mul(2.4)).mul(GLASS_VIAS);
  const via = smoothstep(0.2, 0.08, length(fract(deep).sub(0.5))).mul(detailFade(pixelFootprint(positionWorld), GLASS_VIAS * 2.2));
  // pane coordinates in world units from its centre: x to the right, z towards the front (uv.y runs to the back)
  const px = u.x.sub(0.5).mul(size.w);
  const pz = float(0.5).sub(u.y).mul(size.h);
  const e = abs(u.sub(0.5)).mul(2.0);
  const toEdge = min(float(1).sub(e.x).mul(size.w / 2), float(1).sub(e.y).mul(size.h / 2));
  // the legend's quiet zone: a disc for the dial ring, a rounded box for the code plate
  const ringD = length(vec2(px, pz.sub(quiet.ring.x))).sub(quiet.ring.y);
  const plateQ = abs(vec2(px, pz.sub(quiet.plate.x))).sub(quiet.plate.yz);
  const plateD = length(max(plateQ, 0.0)).add(min(max(plateQ.x, plateQ.y), 0.0));
  const clear = smoothstep(0.0, 0.07, min(ringD, plateD));
  // traces: full in a band along the rim, a whisper in the field, almost nothing behind the legend
  const band = smoothstep(0.34, 0.1, toEdge);
  const traceGain = band.mul(0.92).add(0.08).mul(clear.mul(0.98).add(0.02));
  // double hairline along the rim, with the corners picked out
  const outer = aaLine(abs(toEdge.sub(0.04)), 0.014);
  const inner = aaLine(abs(toEdge.sub(0.085)), 0.006).mul(0.45);
  const cornerX = smoothstep(0.26, 0.2, float(1).sub(e.x).mul(size.w / 2));
  const cornerZ = smoothstep(0.26, 0.2, float(1).sub(e.y).mul(size.h / 2));
  const corners = cornerX.mul(cornerZ);
  const rim = outer.mul(corners.mul(1.1).add(0.88)).add(inner);
  // Light through a ground edge: a bright narrow bevel, then a soft coloured pool in the glass.
  // A second falloff at the very lip puts it under the steel throat.
  const bevel = smoothstep(0.022, 0.041, toEdge).mul(smoothstep(0.095, 0.04, toEdge));
  const body = exp(toEdge.mul(-10.0)).mul(0.36).add(0.049).add(bevel.mul(0.19));
  const breath = mix(float(1.0), sin(time.mul(pulse)).mul(0.3).add(0.7), step(0.001, pulse));
  const lvl = level.mul(breath);
  const frame = traces.rgb.mul(traceGain);
  const glow = frame.mul(0.87).add(hue.mul(rim.add(body))).add(hue.mul(via).mul(clear).mul(0.065));
  const hot = vec3(1.0, 0.93, 0.86).mul(luminance(frame).add(rim.mul(0.25))).mul(lvl.sub(2.2).max(0.0).mul(0.3));
  // the pointer over the table: the circuit wakes in a pool under it, traces first
  const reach = positionWorld.xz.sub(TABLE_POINTER.at);
  const touch = exp(dot(reach, reach).mul(-1.5)).mul(TABLE_POINTER.level);
  const woken = traces.rgb.mul(clear.mul(0.75).add(0.25)).mul(2.6).add(hue.mul(rim.mul(1.4).add(via.mul(0.5)).add(0.05))).mul(touch);
  // the table's wave: every trace and the rim flare as the front passes, towards white at its crest
  const pass = waveAt(positionWorld);
  const surge = traces.rgb.mul(3.2).add(hue.mul(rim.mul(2.0).add(0.16))).add(vec3(1.0, 0.93, 0.86).mul(luminance(traces.rgb)).mul(pass).mul(1.2)).mul(pass);
  // the field under the legend is a shade darker and calmer than the map (its baked streak would cross the digit)
  const field = mix(float(0.55), float(0.9), clear.mul(band.mul(0.6).add(0.4)));
  // the pack's albedo draws the circuit already lit: under the smoked pane a trace is plated metal, dark and nearly
  // grey. Its light is the emissive's alone, and follows the slot's state (a free well at rest stays dark)
  const raw = albedo.rgb.mul(orm.r).mul(field);
  const tint = color(player === 0 ? '#491311' : '#102A4F');
  m.colorNode = mix(vec3(luminance(raw)), raw, 0.38).mul(0.35).add(tint.mul(band.mul(0.5).add(0.26)));
  m.roughnessNode = orm.g.clamp(0.13, 0.28).add(bevel.mul(0.16));
  m.aoNode = smoothstep(0.012, 0.052, toEdge).mul(0.76).add(0.24);
  m.emissiveNode = glow.mul(lvl).add(hot).add(woken).add(surge).mul(ambient);
  m.normalNode = normalMap(crisp(texture(maps.normal, q)), vec2(0.23, 0.23));
  // the pane has been touched: smears and a fingerprint or two dull its polish, hairlines catch the lamp
  const used = wearAt(positionWorld.xz.mul(1.35));
  m.clearcoatRoughnessNode = float(0.085).add(used.r.mul(0.42)).add(used.g.mul(0.16)).clamp(0.04, 0.5);
  m.clearcoatNormalNode = proceduralBump(bevel.mul(0.0024));
  m.name = 'circuit-glass';
  return m;
}

/**
 * The circuit light of a well bouncing on the cream deck around it: an additive halo outside the well's footprint
 * (`half` its half-size, `margin` how far the plane reaches past it), following the well's own `level`.
 */
export function slotSpillMaterial(
  player: 0 | 1,
  half: { x: number; z: number },
  margin: number,
  level: FloatNode,
  ambient: THREE.UniformNode<'float', number>,
): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const p = uv().sub(0.5).mul(vec2((half.x + margin) * 2, (half.z + margin) * 2));
  const d = abs(p).sub(vec2(half.x, half.z));
  const outside = length(max(d, 0.0));
  const inWell = step(max(d.x, d.y), 0.0);
  const fall = smoothstep(margin, 0.0, outside).pow(2.2).mul(float(1).sub(inWell));
  m.colorNode = color(CIRCUIT_COLORS[player]).mul(fall).mul(level).mul(ambient).mul(0.085);
  m.name = 'slot-spill';
  return m;
}

export interface MeterHandle {
  material: THREE.MeshPhysicalNodeMaterial;
  /** Segments lit from each player's outer end towards the centre (0..segments / 2, fractional while it fills). */
  p1: THREE.UniformNode<'float', number>;
  p2: THREE.UniformNode<'float', number>;
  level: THREE.UniformNode<'float', number>;
}

/**
 * MAT_07B: the front fascia's segmented LED meter under a smoked glass cover (a plane, uv.x along the bar). P1 fills
 * it from the left in vermilion turning amber, P2 from the right in cobalt turning ice; the two meet in the middle.
 * Unlit segments keep a faint standby ember, so the bar reads as an instrument before the first point.
 */
export function balanceMeterMaterial(segments = 32): MeterHandle {
  const p1 = uniform(0);
  const p2 = uniform(0);
  const level = uniform(3.2);
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.1, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.12 });
  const u = uv();
  const x = u.x.mul(segments);
  const i = x.floor();
  const f = fract(x);
  const half = segments / 2;
  const lens = smoothstep(0.1, 0.18, f).mul(smoothstep(0.9, 0.82, f)).mul(smoothstep(0.12, 0.22, u.y)).mul(smoothstep(0.88, 0.78, u.y));
  const fromRight = float(segments - 1).sub(i);
  const left = step(i, half - 0.5);
  const lit1 = p1.sub(i).clamp(0.0, 1.0).mul(left);
  const lit2 = p2.sub(fromRight).clamp(0.0, 1.0).mul(float(1).sub(left));
  const c1 = mix(color('#FF2E22'), color('#FFB838'), i.div(half - 1).clamp(0.0, 1.0).pow(1.3));
  const c2 = mix(color('#2E8BFF'), color('#BFE6FF'), fromRight.div(half - 1).clamp(0.0, 1.0).pow(1.3));
  const own = mix(c1, c2, float(1).sub(left));
  const lit = lit1.add(lit2);
  m.colorNode = mix(color('#0B0C0E'), color('#181514'), lens);
  m.emissiveNode = own.mul(lens).mul(lit.mul(level).add(float(1).sub(lit).mul(0.035).mul(TABLE_LIGHT.frontFill)));
  m.name = 'balance-meter';
  return { material: m, p1, p2, level };
}

/**
 * Brushed horological brass. `axis` selects the brushing direction in world space. Over the procedural brushing
 * it wears the pack's aged brass (MAT_03's plain field, tiled): real scratches, patina clouds and their relief.
 */
export function brassMaterial(
  axis: 'x' | 'z' | 'radial' = 'x',
  tint: string = PALETTE.brass,
): THREE.MeshPhysicalNodeMaterial {
  const t = tableTextures();
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 1,
    roughness: 0.26,
    clearcoat: 0.32,
    clearcoatRoughness: 0.24,
  });
  const p = positionWorld;
  const fp = pixelFootprint(p);
  // brushing: slow along the stroke, fast across it (anisotropic filtering keeps the streaks clean at grazing angles)
  let streakCoord: THREE.Node<'vec2'>;
  if (axis === 'x') streakCoord = vec2(p.x.mul(1.4), p.y.add(p.z).mul(185.0));
  else if (axis === 'z') streakCoord = vec2(p.z.mul(1.4), p.y.add(p.x).mul(185.0));
  else streakCoord = vec2(length(vec2(p.x.sub(PEDESTAL.x), p.z.sub(PEDESTAL.z))).mul(230.0), p.y.mul(45.0));
  // band-limited: resolved, the strokes are hairlines; unresolved they would beat into coarse zebra bands
  const streak = n2(streakCoord).mul(detailFade(fp, 185.0));
  const fineStreak = n2(shift(streakCoord, 0.41, 0.17).mul(2.3)).mul(detailFade(fp, 420.0));
  const q = planarUV(p).div(vec2(BRASS_TILE[0], BRASS_TILE[1]));
  const aged = crisp(texture(t.brassAlbedo, q));
  const agedAhr = crisp(texture(t.brassAhr, q));
  const patina = smoothstep(0.45, 0.92, n1(planarUV(p).mul(3.2))).mul(0.13);
  const fres = float(1.0).sub(abs(dot(normalView, positionViewDirection))).pow(3.2);
  // the aged map is centred on the palette brass: divided by it, it is the wear alone, for any `tint`
  const ref = new THREE.Color(PALETTE.brass);
  const own = new THREE.Color(tint);
  // at half strength: most brass parts are a few centimetres wide, where a full-depth scratch reads as a crack
  const wearTone = mix(vec3(1.0, 1.0, 1.0), aged.rgb.mul(vec3(1 / ref.r, 1 / ref.g, 1 / ref.b)), 0.5);
  const baseCol = wearTone.mul(vec3(own.r, own.g, own.b));
  const warmEdge = color('#DEC089').mul(fres.mul(0.16));
  m.colorNode = baseCol.mul(vec3(1.32, 1.36, 1.48)).mul(float(1.04).add(streak.mul(0.04)).add(fineStreak.mul(0.02)).sub(patina)).add(warmEdge);
  // handled brass: grease where it was touched, hairlines where something slid over it
  const used = wearAt(planarUV(p));
  const splay = smoothstep(TABLE.chamferZ, TABLE.chamferZ + 0.08, p.z).mul(smoothstep(-0.49, -0.37, p.y));
  m.colorNode = m.colorNode.mul(float(1).sub(splay.mul(0.44)));
  m.roughnessNode = float(0.2).add(agedAhr.b.mul(0.14)).add(streak.mul(0.03)).add(patina).add(used.r.mul(0.16)).sub(used.g.mul(0.06)).add(splay.mul(0.31)).clamp(0.12, 0.7);
  m.clearcoatRoughnessNode = float(0.24).add(splay.mul(0.37));
  m.normalNode = proceduralBump(streak.mul(0.0004).add(fineStreak.mul(0.00012)).add(agedAhr.g.mul(0.0014)), 1.0);
  m.name = 'brass';
  return m;
}

/**
 * CNC-milled steel with concentric lathe tool marks and radial micro-grooves (pedestal gear ring). `center` is the
 * world (x, z) the tool marks turn around.
 */
export function milledSteelMaterial(center: readonly [number, number] = [0, 0]): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 1,
    roughness: 0.2,
    clearcoat: 0.45,
    clearcoatRoughness: 0.14,
  });
  const p = positionWorld;
  const fp = pixelFootprint(p);
  const r = length(vec2(p.x.sub(center[0]), p.z.sub(center[1])));
  // lathe rings at 420 / 1100 rad per unit = 67 / 175 cycles per unit: resolved only in close-ups,
  // otherwise they settle to their mean (no moiré, no speckle) and widen the highlight a touch
  const ringFade = detailFade(fp, 67.0);
  const fineFade = detailFade(fp, 175.0);
  const rings = mix(float(0.5), sin(r.mul(420.0)).mul(0.5).add(0.5), ringFade);
  const fineRings = mix(float(0.5), sin(r.mul(1100.0)).mul(0.5).add(0.5), fineFade);
  const n = n1(planarUV(p).mul(32.0));
  const fres = float(1.0).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
  // Only the moving land between the tooth roots and the light guide is graduated. The angle belongs
  // to the stock itself, so the scale and the teeth can never slide out of register. A cosine repeats
  // across the atan seam. Fade the two scales independently once their pitch becomes sub-pixel.
  const phi = atan(positionGeometry.z, positionGeometry.x);
  const land = smoothstep(1.02, 1.032, r).mul(smoothstep(1.109, 1.1, r)).mul(smoothstep(0.91, 1, normalWorld.y));
  const small = smoothstep(0.69, 0.96, cos(phi.mul(144))).mul(smoothstep(1.065, 1.075, r)).mul(detailFade(fp, 22));
  const major = smoothstep(0.944, 0.995, cos(phi.mul(36))).mul(detailFade(fp, 5.5));
  const line = max(small, major).mul(land);
  const ink = max(line, aaLine(abs(r.sub(1.104)), 0.0068));
  m.colorNode = color('#9498A0')
    .mul(float(0.92).add(rings.mul(0.08)).add(fineRings.mul(0.03)).add(n.mul(0.03)))
    .add(color('#C8D0DC').mul(fres.mul(0.1))).mul(float(1).sub(ink.mul(0.97)));
  m.roughnessNode = float(0.16)
    .add(rings.mul(0.09))
    .add(n.mul(0.03))
    .add(float(1.0).sub(ringFade).mul(0.05))
    .add(ink.mul(0.45)).clamp(0.09, 0.8);
  m.clearcoatNode = float(0.23).mul(float(1).sub(ink));
  m.normalNode = proceduralBump(rings.mul(0.00027).add(fineRings.mul(0.00009)).add(n.mul(0.00038)).sub(ink.mul(0.001)), 1.0);
  m.name = 'milled-steel';
  return m;
}

/**
 * Mineral variation shared by the slab floor, wall and plinth. The scan is linear data with its mean removed.
 * The second read is rotated and at a different scale, so a dark pore never repeats in adjacent panels.
 */
function aggregate(q: Vec2Node, detail: SurfaceDetail): FloatNode {
  const map = tableTextures().concrete;
  const coarse = texture(map, q.mul(0.135)).r.sub(0.476);
  if (detail === 'lite') return coarse;
  return coarse.add(texture(map, vec2(q.y, q.x.negate()).mul(0.39).add(0.36)).r.sub(0.476).mul(0.65));
}

/**
 * Tadao-Ando architectural concrete: recessed formwork panel V-seams, 6 conical
 * form-tie holes with mortar collars per panel, and board-grain / aggregate relief.
 */
export function andoConcreteMaterial(tint = '#5C5A55'): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.88 });
  const p = positionWorld;
  const useX = step(0.5, abs(normalWorld.x));
  const useY = step(0.5, abs(normalWorld.y));
  const pu = mix(mix(p.x, p.z, useX), p.x, useY);
  const pv = mix(p.y, p.z, useY);
  const panelW = 1.8;
  const panelH = 0.9;
  const f = fract(vec2(pu.div(panelW), pv.div(panelH)));
  // formwork seams as pre-filtered lines: crisp up close, an even hairline at the far wall (no crawl)
  const seamX = aaLine(min(f.x, float(1.0).sub(f.x)), 0.007);
  const seamY = aaLine(min(f.y, float(1.0).sub(f.y)), 0.014);
  const seam = max(seamX, seamY);
  const hu = fract(f.x.mul(3.0)).sub(0.5).mul(panelW / 3);
  const hv = fract(f.y.mul(2.0)).sub(0.5).mul(panelH / 2);
  const hd = length(vec2(hu, hv));
  const hole = smoothstep(0.035, 0.02, hd);
  const holeRim = smoothstep(0.052, 0.035, hd).sub(hole).mul(0.55);
  const q = vec2(pu, pv);
  const blotch = n1(q.mul(0.64));
  const grain = aggregate(q, surfaceDetail);
  const pores = smoothstep(-0.06, -0.18, grain);
  const base = color(tint);
  const shade = float(1.0)
    .add(blotch.mul(0.25))
    .add(grain.mul(3.2))
    .sub(seam.mul(0.38))
    .sub(hole.mul(0.78))
    .add(holeRim.mul(0.09))
    .sub(pores.mul(0.18)).max(0.04);
  m.colorNode = base.mul(shade);
  m.roughnessNode = float(0.87).add(pores.mul(0.1)).sub(holeRim.mul(0.28)).clamp(0.45, 0.98);
  const height = blotch
    .mul(0.018)
    .add(grain.mul(0.014))
    .sub(seam.mul(0.0042))
    .sub(hole.mul(0.006))
    .add(holeRim.mul(0.0018))
    .sub(pores.mul(0.005));
  m.normalNode = proceduralBump(height, 1.0);
  // The foot strip faces the plinth. Light gathers in the two free lengths between the sloping stays
  // and the return grille, then falls off under the overhang.
  const y = max(p.y.sub(TABLE.floorY + PLINTH.footH), 0);
  const plinth = smoothstep(PLINTH.w / 2 + 0.1, PLINTH.w / 2, abs(p.x))
    .mul(smoothstep(PLINTH.d / 2 + 0.1, PLINTH.d / 2, abs(p.z.sub(PLINTH.z))));
  const pool = exp(abs(p.x).sub(2.83).div(y.mul(0.9).add(0.71)).pow2().negate());
  const rise = exp(y.mul(-2.75)).mul(pool.mul(10.6).add(1.42)).mul(plinth);
  m.emissiveNode = base.mul(shade).mul(color('#FFBC72')).mul(rise).mul(TABLE_LIGHT.foot);
  m.name = 'ando-concrete';
  return m;
}

/** Signed distance (world units, on the floor's plane) from `q` to a rectangle centred on (cx, cz), half-sides hx, hz. */
function boxDistance(q: Vec2Node, cx: number, cz: number, hx: number, hz: number): FloatNode {
  const d = abs(q.sub(vec2(cx, cz))).sub(vec2(hx, hz));
  return length(max(d, vec2(0.0))).add(min(max(d.x, d.y), 0.0)) as unknown as FloatNode;
}

/**
 * How much of the room's ambient light reaches the floor at `q` (its `aoNode`: only the hemisphere, the environment
 * and the bounce dim, the lamps' own light and shadows stay as they are). Under the table the floor sees a sliver of
 * the room; the plinth's foot, the walls' dados and the pillars' bases stand on it with a contact shadow. Without it
 * the table's foot met an evenly lit floor, and the monolith read as floating over it.
 */
function floorOcclusion(q: Vec2Node): FloatNode {
  const under = boxDistance(q, 0, (TABLE.minZ + TABLE.maxZ) / 2, TABLE.maxX, (TABLE.maxZ - TABLE.minZ) / 2);
  const table = mix(float(0.38), float(1.0), smoothstep(-2.0, 2.4, under));
  const foot = float(1).sub(exp(max(boxDistance(q, 0, PLINTH.z, PLINTH.footW / 2, PLINTH.footD / 2), 0.0).div(-0.3)).mul(0.6));
  const ax = abs(q.x);
  // the dados at the foot of the back and side walls, the pillars' bases (back row and the pair by the camera)
  const walls = float(1)
    .sub(exp(max(q.y.add(16.64), 0.0).div(-0.6)).mul(0.45))
    .mul(float(1).sub(exp(max(float(25.14).sub(ax), 0.0).div(-0.6)).mul(0.45)));
  const back = min(boxDistance(vec2(ax, q.y), VAULT.pierX[0], VAULT.pierZ, 0.87, 0.87), boxDistance(vec2(ax, q.y), VAULT.pierX[1], VAULT.pierZ, 0.87, 0.87));
  const pillars = float(1)
    .sub(exp(max(back, 0.0).div(-0.45)).mul(0.5))
    .mul(float(1).sub(exp(max(boxDistance(vec2(ax, q.y), 19, 1.5, 0.75, 0.75), 0.0).div(-0.45)).mul(0.5)));
  return table.mul(foot).mul(walls).mul(pillars) as unknown as FloatNode;
}

/**
 * The plinth's cove strip on the floor: it runs round the plinth's body on the foot (front and sides, not the back),
 * so its light clears the foot's edge and lands just beyond it, warm, gone within a couple of units.
 */
function footSpill(q: Vec2Node): FloatNode {
  const d = max(boxDistance(q, 0, PLINTH.z, PLINTH.footW / 2, PLINTH.footD / 2), 0.0);
  const backEdge = PLINTH.z - PLINTH.d / 2;
  const lit = smoothstep(backEdge - 0.3, backEdge + 0.6, q.y);
  const pools = exp(abs(q.x).sub(2.83).div(d.mul(0.48).add(0.65)).pow2().negate());
  return smoothstep(0.0, 0.21, d).mul(exp(d.div(-0.77))).mul(lit).mul(pools.mul(1.9).add(1)).mul(TABLE_LIGHT.foot) as unknown as FloatNode;
}

/**
 * The table's front mirrored in the sealed floor, traced: the line of sight reflected by the floor climbs back to the
 * plane of the fascia, and where it lands on the band the cove strip washes (FRONT_COVE_Y down to the table's
 * bottom, brightest under the strip, see frontFill) the floor shows that light, by Schlick's fresnel. The farther the
 * reflected ray travels, the softer the band's edges (the floor is not a mirror). One light, no second view of the
 * scene: a warm smear under the table's edge at low angles, a breath of it from above.
 */
function fasciaMirror(rough: FloatNode): Vec3Node {
  const p = positionWorld;
  const ray = p.sub(cameraPosition);
  const v = ray.div(max(length(ray), 1e-3));
  const face = TABLE.maxZ + 0.03;
  // reflected direction (v.x, −v.y, v.z): from the floor in front of the table, heading back to it when v.z < 0
  const rz = min(v.z, -0.001);
  const t = max(p.z.sub(face), 0.0).div(rz.negate());
  const hx = p.x.add(v.x.mul(t));
  const hy = p.y.sub(v.y.mul(t));
  const blur = t.mul(0.07).add(0.03);
  const below = hy.sub(FRONT_COVE_Y);
  const wash = exp(min(below, 0.0).mul(2.6))
    .mul(smoothstep(blur, blur.negate(), below))
    .mul(smoothstep(TABLE.bottomY - 0.5, TABLE.bottomY, hy.sub(blur)));
  const span = smoothstep(blur.mul(2).add(TABLE.maxX - 0.2), float(TABLE.maxX - 0.6), abs(hx));
  const heading = smoothstep(-0.02, -0.12, v.z).mul(step(face, p.z));
  const cos = clamp(v.y.negate(), 0.0, 1.0);
  const fresnel = float(1).sub(cos).pow(5.0).mul(0.96).add(0.04);
  const glossy = smoothstep(0.75, 0.3, rough);
  const cove = color('#FFD4A0').mul(wash.mul(span).mul(heading).mul(fresnel).mul(1.25));
  // The brass feet and the two coloured nameplates reflected in the sealant. Intersect the ray
  // with their horizontal planes. In plan the blur grows along the viewer's line of sight.
  const toEye = max(cameraPosition.y.sub(TABLE.floorY), 0.15);
  const slope = ray.xz.div(toEye);
  const foot = p.xz.add(slope.mul(PLINTH.footH + 0.12));
  const along = foot.y.sub(PLINTH.z + PLINTH.footD / 2);
  const reach = smoothstep(0.31, 0, cos).mul(1.1).add(1.75);
  const taper = exp(max(along, 0).div(reach).negate()).mul(smoothstep(-0.65, 0.38, along));
  const width = max(along, 0).mul(0.075).add(rough.mul(0.78)).add(0.055);
  const dx = abs(foot.x);
  const streak = min(dx, min(abs(dx.sub(5.18)), abs(dx.sub(PLINTH.footW / 2 - 0.12))));
  const gold = color('#FFB35F').mul(taper).mul(exp(streak.div(width).pow2().negate())).mul(0.34);
  const rail = p.xz.add(slope.mul(WORKS.top - TABLE.floorY));
  const spot = vec2(abs(rail.x).sub(4.76).div(1.1), rail.y.sub(2.7).div(2.35));
  const tint = mix(color(PLAYER_COLORS[0]), color(PLAYER_COLORS[1]), step(0, rail.x));
  const enamel = tint.mul(exp(dot(spot, spot).negate())).mul(smoothstep(0.87, 0.25, cos)).mul(0.145);
  return cove.add(gold).add(enamel).mul(glossy).mul(TABLE_LIGHT.frontFill) as unknown as Vec3Node;
}

/** Footlights on the aisle grates and stone piers, and the light of the piers reflected in the floor.
 * The reflected ray meets the vertical plane of the pier faces. The long streaks follow the viewer,
 * broken by the roughness of the stone, even with no SSR or when the lamps are out of frame. */
function floorLamps(q: Vec2Node, grain: FloatNode, rough: FloatNode): Vec3Node {
  const ax = abs(q.x);
  const pierX = (x: FloatNode) => min(abs(x.sub(VAULT.pierX[0])), abs(x.sub(VAULT.pierX[1])));
  const dx = pierX(ax);
  const dz = q.y.sub(VAULT.pierLightZ);
  const d2 = dx.mul(dx).add(dz.mul(dz));
  const pier = float(0.23).div(d2.mul(2.4).add(0.32));
  const aisle = vec2(ax.sub(VAULT.aisleX), q.y.sub(q.y.div(6).round().clamp(-1, 1).mul(6)).mul(0.66));
  const side = float(0.28).div(dot(aisle, aisle).add(0.45));
  const v = positionWorld.sub(cameraPosition).normalize();
  const z = VAULT.pierZ + 0.75;
  const t = max(q.y.sub(z), 0).div(max(v.z.negate(), 0.001));
  const x = abs(q.x.add(v.x.mul(t)));
  const h = t.mul(v.y.negate());
  const spread = h.mul(0.16).add(rough.mul(0.85));
  const cone = exp(pierX(x).div(spread).pow2().negate()).mul(exp(h.mul(-0.57)))
    .mul(smoothstep(0.2, 1.0, h)).mul(smoothstep(-0.08, -0.3, v.z));
  const strip = smoothstep(0.26, 0.82, h).mul(exp(h.mul(-0.4))).mul(exp(pierX(x).div(spread.mul(0.43)).pow2().negate()));
  const reflected = cone.mul(1.08).add(strip.mul(0.83).mul(smoothstep(-0.08, -0.3, v.z)));
  const lit = pier.add(side).add(reflected).mul(grain.mul(4.3).add(1).clamp(0.28, 1.6));
  return color('#FFC181').mul(lit).mul(TABLE_LIGHT.foot) as unknown as Vec3Node;
}

/**
 * Sealed dark concrete floor of the vault (Ando's grey, darkened and polished): architectural tiles, brass/graphite
 * joints, a sheen that catches the table's lights. Dark enough to keep the vault's mood, light enough that the side
 * lights leave their pools on it and the table stands on it: the ambient light sinks under the table and at the foot
 * of what stands on it (floorOcclusion), the plinth's cove spills round its foot (footSpill), and the front of the
 * table is mirrored in it (fasciaMirror).
 */
export function floorMaterial(detail: SurfaceDetail = surfaceDetail): THREE.MeshStandardNodeMaterial {
  const m =
    detail === 'full'
      ? new THREE.MeshPhysicalNodeMaterial({
          metalness: 0.05,
          roughness: 0.42,
          clearcoat: 0.2,
          clearcoatRoughness: 0.34,
        })
      : new THREE.MeshStandardNodeMaterial({ metalness: 0.05, roughness: 0.42 });
  const p = positionWorld;
  const tile = fract(vec2(p.x.div(3.6), p.z.div(3.6)));
  const jx = min(tile.x, float(1.0).sub(tile.x));
  const jz = min(tile.y, float(1.0).sub(tile.y));
  const jd = min(jx, jz);
  // 1-2 cm joints seen at grazing distance: pre-filtered so they read as steady hairlines, not dashes
  const joint = aaLine(jd, 0.006);
  const q = vec2(p.x, p.z);
  // Two flush elliptical cuts around the table. Divide by the local slope so the inlay is as wide on
  // the shoulders as at the ends. Pre-filtering keeps the far arc intact on a phone.
  const axes = vec2(11.45, 6.85);
  const v = q.div(axes);
  const r = length(v).max(0.0001);
  const dist = r.sub(1).mul(r).div(length(v.div(axes)).max(0.001));
  const band = aaLine(abs(dist), 0.058);
  const pin = aaLine(abs(dist.sub(0.155)), 0.014);
  const edge = aaLine(abs(abs(dist).sub(0.052)), 0.02);
  const cross = aaLine(min(abs(q.x), abs(q.y)), 0.044).mul(smoothstep(0.34, 0.32, abs(dist)));
  const brassInlay = max(max(band, pin), cross);
  const blotch = fbm(q.mul(0.35));
  const grain = aggregate(q, detail);
  const mottling = grain.mul(3.1).add(blotch.mul(0.42)).add(1).clamp(0.33, 1.65);
  const stoneCol = color('#44464A').mul(mottling).mul(float(1.0).sub(joint.mul(0.57)).sub(edge.mul(0.35)));
  const brass = color('#AA8150');
  m.colorNode = mix(stoneCol, brass, brassInlay);
  const rough = mix(float(0.335).add(blotch.mul(0.18)).sub(grain.mul(1.05)).add(joint.mul(0.4)), float(0.24), brassInlay).clamp(0.19, 0.74);
  m.roughnessNode = rough;
  m.metalnessNode = mix(float(0.06), float(0.85), brassInlay);
  const height = blotch.mul(0.018).add(grain.mul(0.009)).sub(joint.mul(0.004)).sub(edge.mul(0.003));
  m.normalNode = proceduralBump(height, 1.0);
  const open = floorOcclusion(q);
  m.aoNode = open;
  const foot = stoneCol.mul(color('#FFC682')).mul(footSpill(q).mul(1.94));
  const mirror = fasciaMirror(rough as unknown as FloatNode).mul(mottling);
  const bounce = stoneCol.mul(color('#ADC5E3')).mul(0.48).add(brass.mul(brassInlay).mul(0.57)).mul(TABLE_LIGHT.foot);
  m.emissiveNode = foot.add(mirror).add(bounce.add(floorLamps(q, grain, rough)).mul(open));
  m.name = 'floor';
  return m;
}

export interface EmissiveHandle {
  material: THREE.MeshPhysicalNodeMaterial;
  color: THREE.UniformNode<'color', THREE.Color>;
  intensity: THREE.UniformNode<'float', number>;
  pulse: THREE.UniformNode<'float', number>;
}

/** A bank of identical lamps has one shader. Their independent animation targets remain stable for GSAP. */
export class Lamp {
  readonly color: THREE.Color;
  constructor(hex: string, public level: number, public pulse = 0) {
    this.color = new THREE.Color(hex);
  }
}

/** Read the animation targets directly when three updates the uniform buffer, once per draw. */
export function lampDrive(lamps: readonly Lamp[]): Vec2Node {
  const values = lamps.map((lamp) => ({
    get x() { return lamp.level; },
    get y() { return lamp.pulse; },
  }));
  return varying(uniformArray<'vec2'>(values, 'vec2').element(instanceIndex));
}

function lampColor(lamps: readonly Lamp[]): THREE.Node<'color'> {
  return varying(uniformArray<'color'>(lamps.map((lamp) => lamp.color), 'color').element(instanceIndex));
}

export function ledBankMaterial(lamps: readonly Lamp[]): THREE.MeshPhysicalNodeMaterial {
  const drive = lampDrive(lamps);
  return opticalLens(lampColor(lamps), drive.x, drive.y);
}

/**
 * Diffused optical LED / indicator lens material driven by uniforms (colour, intensity, pulse speed).
 * Unlit modules look like smoked acrylic/glass jewels with specular clearcoat; lit modules gain a hot,
 * view-facing core in their own hue (warm-white lenses go white-hot, player LEDs stay vermilion/cobalt).
 */
export function emissiveMaterial(hex: string, intensity = 1, pulseSpeed = 0): EmissiveHandle {
  const cU = uniform(new THREE.Color(hex));
  const iU = uniform(intensity);
  const pU = uniform(pulseSpeed);
  return { material: opticalLens(cU, iU, pU), color: cU, intensity: iU, pulse: pU };
}

function opticalLens(cU: THREE.Node<'color'>, iU: FloatNode, pU: FloatNode): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.05,
    roughness: 0.22,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const pulse = sin(time.mul(pU)).mul(0.35).add(0.65);
  const pulseMix = mix(float(1.0), pulse, step(0.001, pU));
  const facing = abs(dot(normalView, positionViewDirection));
  const core = facing.pow(2.2);
  const active = smoothstep(0.7, 2.2, iU);
  m.colorNode = cU.mul(0.24);
  m.emissiveNode = cU
    .mul(iU)
    .mul(pulseMix)
    .mul(core.mul(0.32).add(0.82))
    .add(hotTint(cU).mul(core.pow(3.0)).mul(iU.mul(0.14)).mul(active).mul(pulseMix));
  m.name = 'emissive';
  return m;
}

/** Additive frame glow drawn as a precision rectangular ring + corner brackets (uv-space) — slot highlights. */
export function slotGlowMaterial(lamps: readonly Lamp[]): THREE.MeshBasicNodeMaterial {
  const cU = lampColor(lamps);
  const drive = lampDrive(lamps);
  const oU = drive.x;
  const pU = drive.y;
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const q = abs(uv().sub(0.5)).mul(2.0);
  const edge = max(q.x, q.y);
  const ring = smoothstep(0.72, 0.965, edge).mul(smoothstep(1.0, 0.965, edge));
  const hairline = smoothstep(0.94, 0.972, edge).mul(smoothstep(0.992, 0.972, edge)).mul(0.85);
  // Crisp Swiss corner registration accents inside the well rim
  const inCorner = step(0.72, q.x).mul(step(0.78, q.y)).add(step(0.78, q.x).mul(step(0.72, q.y))).min(1.0);
  const cornerLine = smoothstep(0.9, 0.955, edge).mul(smoothstep(0.985, 0.955, edge)).mul(inCorner).mul(0.9);
  const inner = smoothstep(0.98, 0.18, edge).mul(0.13);
  const pulse = sin(time.mul(pU)).mul(0.3).add(0.7);
  const pulseMix = mix(float(1.0), pulse, step(0.001, pU));
  const total = ring.add(hairline).add(cornerLine).add(inner);
  const hotCore = hairline.add(cornerLine).mul(0.35);
  m.colorNode = cU.mul(total).add(hotTint(cU).mul(hotCore)).mul(oU).mul(pulseMix).mul(2.2);
  m.name = 'slot-glow';
  return m;
}
