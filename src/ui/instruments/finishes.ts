import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, dot, float, fwidth, length, luminance, mix, normalGeometry, normalLocal, normalView, positionGeometry, positionLocal, positionViewDirection, pow, smoothstep, step, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { detailFade, pixelFootprint, proceduralBump } from '../../engine/materials';
import { crisp, pixelScale } from '../../engine/detail';
import { cells, n1, n2 } from '../../engine/noise';
import { studioMap } from '../../engine/studio';
import { tableTextures } from '../../engine/tableTextures';
import { renews } from '../../engine/Temporal';

/**
 * The finishes of the instruments: what a part is made of and how its surface was worked.
 *
 * They differ from the table's materials in two ways. They are mapped on the part (the table's maps are anchored to
 * the world and would swim on something that moves), and they are lit by the studio (`studio.ts`), so a polished
 * edge always has something to reflect. All of them read the `ao` each vertex was cut with (`machining.ts`): the
 * foot of a wall and the bottom of a groove stay dark whatever the lamps do.
 */

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

/** The openness a vertex was cut with (`machining.ts`). */
// (held in 0…1: under MSAA an edge pixel reads it a little outside its triangle)
const open = (): F => clamp(attribute<'float'>('ao', 'float'), 0, 1) as unknown as F;

/** Position on the part, unrolled on the plane each face looks along. */
function partUV(p: V3 = positionLocal, normal: V3 = normalLocal): V2 {
  const n = abs(normal);
  const useX = step(0.6, n.x);
  const useY = step(0.6, n.y);
  return vec2(mix(mix(p.x, p.z, useX), p.x, useY), mix(p.y, p.z, useY)) as unknown as V2;
}

/* ── the studio's light on them ──────────────────────────────────────── */

const lit: { m: THREE.MeshStandardMaterial; k: number }[] = [];
let room = 1;

/** Light `m` with the studio, at `k` of its power. */
export function studio<T extends THREE.MeshStandardNodeMaterial>(m: T, k = 1): T {
  const map = studioMap();
  if (map) {
    m.envMap = map;
    m.envMapIntensity = k * room;
    lit.push({ m: m as unknown as THREE.MeshStandardMaterial, k });
  }
  return m;
}

/** The room's level (1 = full light): the studio dims with it, so the blackouts stay black. */
export function setRoom(level: number): void {
  if (Math.abs(level - room) < 0.002) return;
  room = level;
  for (const s of lit) s.m.envMapIntensity = s.k * level;
}

/* ── metals ──────────────────────────────────────────────────────────── */

/** Lights a material answers to instead of the scene's (`TitleLights`). */
export type Lights = NonNullable<THREE.MeshStandardNodeMaterial['lightsNode']>;

interface Finish<T> {
  /** the one material of every part in this finish */
  (): T;
  /** another one, lit by lights of its own */
  under(lights: Lights): T;
  /** another one, lit by the scene like the first: for a part that needs nodes of its own (it moves in the shader) */
  fresh(): T;
}

/** `make(k)`: `k` scales the depth of the grain (a part seen from nearer, or cut in a smaller unit, needs less). */
function once<T extends THREE.MeshStandardNodeMaterial>(make: (k: number) => T): Finish<T> {
  let made: T | null = null;
  const get = (): T => (made ??= make(1));
  return Object.assign(get, {
    under(lights: Lights): T {
      const m = make(0.2);
      m.lightsNode = lights;
      return m;
    },
    fresh: (): T => make(1),
  });
}

/** An edge, where the surface turns within a few pixels: handled, so it is worn brighter and smoother. */
const worn = (): F => smoothstep(0.1, 0.5, length(fwidth(normalLocal)).mul(pixelScale)) as unknown as F;

/** The housings: graphite aluminium, brushed lengthwise, satin, its edges bright from handling. */
export const graphite = once((k) => {
  const t = tableTextures();
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.94, roughness: 0.4, anisotropy: 0.42, anisotropyRotation: Math.PI / 2 });
  const q = partUV();
  const tone = crisp(texture(t.chassisAlbedo, q.div(2.3))).rgb;
  const ahr = crisp(texture(t.chassisAhr, q.div(1.7)));
  const wear = worn();
  const ao = open();
  m.colorNode = tone.mul(5.0).mul(wear.mul(0.8).add(1)).mul(mix(float(0.2), float(1), ao));
  m.roughnessNode = mix(mix(float(0.34), float(0.54), ahr.b), float(0.26), wear);
  m.normalNode = proceduralBump(ahr.g as unknown as F, 0.0035 * k);
  m.aoNode = ao;
  m.name = 'instrument-graphite';
  return studio(m, 1);
});

/** Trim: solid brass, brushed along its length, lacquered satin. */
function makeBrass(k: number, q = partUV()): THREE.MeshPhysicalNodeMaterial {
  const t = tableTextures();
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.3, anisotropy: 0.3, anisotropyRotation: Math.PI / 2 });
  const tone = crisp(texture(t.brassAlbedo, q.div(vec2(0.9, 0.34)))).rgb;
  const ahr = crisp(texture(t.brassAhr, q.div(vec2(0.9, 0.34))));
  const ao = open();
  m.colorNode = tone.mul(vec3(1.85, 1.86, 2.1)).mul(mix(float(0.22), float(1), ao));
  m.roughnessNode = mix(float(0.24), float(0.42), ahr.b);
  m.normalNode = proceduralBump(ahr.g as unknown as F, 0.0018 * k);
  m.aoNode = ao;
  m.name = 'instrument-brass';
  return studio(m, 1.05);
}

export const brass = once(makeBrass);
// Instance transforms are already in positionLocal. Sample the same cut, even while a collar springs.
export const collarBrass = () => makeBrass(1, partUV(positionGeometry, normalGeometry));

/** Beds and inner decks: bead-blasted, black anodised. It swallows the light the polished parts give back. */
export const blasted = once((k) => {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.72, roughness: 0.6 });
  const q = partUV();
  const foot = pixelFootprint(positionLocal as unknown as V3);
  const grit = cells(q.mul(150)).sub(0.5).mul(detailFade(foot, 150));
  const cloud = n1(q.mul(1.7));
  const ao = open();
  m.colorNode = vec3(0.052, 0.056, 0.064).mul(grit.mul(0.5).add(1)).mul(cloud.mul(0.08).add(1)).mul(mix(float(0.15), float(1), ao));
  m.roughnessNode = float(0.58).add(grit.mul(0.16)).clamp(0.4, 0.8);
  m.normalNode = proceduralBump(grit, 0.0016 * k);
  m.aoNode = ao;
  m.name = 'instrument-blasted';
  return studio(m, 1);
});

/** Hardware: turned steel of the screws, pivots and posts. */
export const steel = once(() => {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.4 });
  const q = partUV();
  const ao = open();
  m.colorNode = vec3(0.34, 0.355, 0.38).mul(n1(q.mul(9)).mul(0.08).add(1)).mul(mix(float(0.12), float(1), ao));
  m.roughnessNode = float(0.4).add(n2(q.mul(40)).mul(0.06)).clamp(0.3, 0.5);
  m.aoNode = ao;
  m.name = 'instrument-steel';
  return studio(m, 1);
});

/**
 * Screw heads as a watchmaker leaves them: steel polished and heated until its oxide turns cornflower blue. The
 * oxide is a thin film, so the blue shifts towards violet as the head turns to the lamp.
 */
export const blued = once(() => {
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.22, iridescence: 0.35, iridescenceIOR: 2.2, iridescenceThicknessMinimum: 240, iridescenceThicknessMaximum: 300 });
  const ao = open();
  m.colorNode = vec3(0.02, 0.045, 0.26).mul(mix(float(0.15), float(1), ao));
  m.aoNode = ao;
  m.name = 'instrument-blued';
  return studio(m, 0.9);
});

/** The joint between two parts: matte black rubber, the line of shadow that separates them. */
export const rubber = once(() => {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 });
  m.colorNode = vec3(0.006, 0.006, 0.007).mul(open());
  m.name = 'instrument-rubber';
  return studio(m, 0.6);
});

/** Grip: diamond knurling cut in the graphite. */
export const knurled = once(() => {
  const t = tableTextures();
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.92, roughness: 0.45 });
  const q = partUV().div(vec2(0.62, 0.223));
  const tone = crisp(texture(t.knurlAlbedo, q)).rgb;
  const ahr = crisp(texture(t.knurlAhr, q));
  const ao = open();
  m.colorNode = tone.mul(4.2).add(0.02).mul(ahr.r).mul(mix(float(0.2), float(1), ao));
  m.roughnessNode = mix(float(0.3), float(0.66), ahr.b);
  m.normalNode = proceduralBump(ahr.g as unknown as F, 0.014);
  m.aoNode = ao;
  m.name = 'instrument-knurl';
  return studio(m, 1.1);
});

/* ── light ───────────────────────────────────────────────────────────── */

export interface Lens {
  material: THREE.MeshStandardNodeMaterial;
  color: THREE.UniformNode<'color', THREE.Color>;
  intensity: THREE.UniformNode<'float', number>;
}

/**
 * A light guide: frosted acrylic over a row of LEDs. The `ao` of its section is how near the surface is to the
 * source: the core burns towards white in its own hue, the flanks fall off through the acrylic. Unlit it is a
 * smoked, satin rod.
 */
export function lens(hex: string, intensity = 1): Lens {
  const color = uniform(new THREE.Color(hex));
  const power = uniform(intensity);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.3 });
  const near = open();
  const core = pow(near, 4);
  const hot = mix(color as unknown as V3, vec3(1, 0.95, 0.88), luminance(color as unknown as V3).mul(0.5).add(0.16).clamp(0, 0.6));
  m.colorNode = (color as unknown as V3).mul(0.1).add(0.012);
  m.emissiveNode = mix((color as unknown as V3).mul(near.mul(0.75).add(0.06)), hot.mul(1.12), core).mul(power);
  m.name = 'instrument-lens';
  return { material: studio(m, 0.8), color, intensity: power };
}

/**
 * The walls of a well lit from its foot: dark metal, and the light climbing it and dying at the rim (the `ao` of
 * the section is how much of that light gets there).
 */
export function well(hex: string, intensity = 1): Lens {
  const color = uniform(new THREE.Color(hex));
  const power = uniform(intensity);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.8, roughness: 0.42 });
  const near = open();
  m.colorNode = vec3(0.05, 0.053, 0.06).mul(near.oneMinus().mul(0.8).add(0.2));
  m.emissiveNode = (color as unknown as V3).mul(near.mul(near).mul(0.94).add(near.mul(0.06))).mul(power);
  m.name = 'instrument-well';
  return { material: studio(m, 0.9), color, intensity: power };
}

/* ── the title's cabinet (`TitlePlaques`): surfaces that only its own lamps light ── */

/** The finishes a piece of the cabinet is made of, and the lights its windows are lit by. */
export interface Finishes {
  graphite: THREE.Material;
  brass: THREE.Material;
  steel: THREE.Material;
  blasted: THREE.Material;
  inner: Lights;
}

/**
 * A name plate: brushed brass, or gunmetal with a coat of dark lacquer. It has no light of its own: what is seen
 * of it is the pool of the lamp, the studio on its edges and what its neighbours give it.
 */
export function nameplate(kind: 'brass' | 'dark', lights: Lights): THREE.MeshPhysicalNodeMaterial {
  const t = tableTextures();
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.4, anisotropy: 0.5, anisotropyRotation: Math.PI / 2 });
  const q = partUV();
  const ao = open();
  const shade = mix(float(0.14), float(1), ao);
  // the brushing is the chassis' (long, even strokes), stretched along the plate
  const ahr = crisp(texture(t.chassisAhr, q.div(vec2(1.9, 1.0))));
  const stroke = crisp(texture(t.chassisAlbedo, q.div(vec2(1.9, 1.0)))).g.div(0.03).sub(1);
  const wear = worn();
  if (kind === 'brass') {
    m.colorNode = vec3(0.8, 0.53, 0.21).mul(stroke.mul(0.4).add(1)).mul(wear.mul(0.25).add(1)).mul(shade);
    m.roughnessNode = mix(float(0.4), float(0.58), ahr.b);
  } else {
    // satin lacquer over the brushing: dark where no lamp is, warm and full in the pool
    m.metalness = 0.25;
    m.clearcoat = 0.35;
    m.clearcoatRoughness = 0.32;
    m.colorNode = vec3(0.105, 0.088, 0.074).mul(stroke.mul(0.5).add(1)).mul(wear.mul(1.4).add(1)).mul(shade);
    m.roughnessNode = mix(float(0.44), float(0.62), ahr.b);
  }
  m.normalNode = proceduralBump(ahr.g as unknown as F, kind === 'brass' ? 0.00035 : 0.0004);
  m.aoNode = ao;
  m.lightsNode = lights;
  m.name = `title-plate-${kind}`;
  return studio(m, kind === 'brass' ? 0.85 : 0.4);
}

export interface Niche {
  material: THREE.MeshStandardNodeMaterial;
  power: THREE.UniformNode<'float', number>;
  /** centre and extent of the backing in the machined part's coordinates */
  box: THREE.UniformNode<'vec4', THREE.Vector4>;
}

const LININGS = {
  duel: ['#C6591F', '#300819'],
  cpu: ['#117DA5', '#041026'],
  online: ['#244686', '#030921'],
  archive: ['#863DB8', '#1B0E30'],
  manual: ['#1D947F', '#031C22'],
};

/** Printed backlights on the rear walls. The side walls stay dark as the keys open. */
function backing(kind: keyof typeof LININGS): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 224;
  const g = canvas.getContext('2d')!;
  const [centre, edge] = LININGS[kind];
  const wash = g.createRadialGradient(183, 118, 22, 183, 118, 205);
  wash.addColorStop(0, centre);
  wash.addColorStop(1, edge);
  g.fillStyle = wash;
  g.fillRect(0, 0, 384, 224);
  if (kind === 'duel') {
    // Radial speed lines split at the point of impact.
    g.translate(192, 106);
    g.fillStyle = '#FFBB5655';
    for (let i = 0; i < 32; i++) {
      g.rotate(Math.PI / 16);
      g.beginPath();
      g.moveTo(48, 0);
      g.lineTo(232, -11);
      g.lineTo(232, 10);
      g.fill();
    }
  } else if (kind === 'cpu') {
    g.fillStyle = '#44CBFC80';
    for (let x = 10; x < 384; x += 22) {
      for (let y = 12; y < 224; y += 18) g.fillRect(x, y, 10, 4);
    }
  } else {
    // Pinpricks in the night sky, gilt lozenges on the album and manual.
    const stars = kind === 'online';
    const count = stars ? 98 : 19;
    g.fillStyle = stars ? '#A3CBFF' : '#FFC671';
    for (let i = 1; i <= count; i++) {
      const size = stars ? 1 + (i % 3) : 3 + (i % 5);
      g.globalAlpha = 0.26 + (i % 6) / 10;
      g.save();
      g.translate((i * 157) % 384, (i * i * 7 + i * 61) % 224);
      g.rotate(Math.PI / 4);
      g.fillRect(-size * 0.5, -size * 0.5, size, size);
      g.restore();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function niche(kind: keyof typeof LININGS, lights: Lights): Niche {
  const power = uniform(1);
  const box = uniform(new THREE.Vector4(0, 0, 1, 1));
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 });
  const q = positionLocal.xy.sub(box.xy).div(box.zw).add(0.5);
  const wall = smoothstep(0.7, 0.95, normalLocal.z);
  const ink = texture(backing(kind), q).rgb;
  m.colorNode = vec3(0.014, 0.012, 0.024).add(ink.mul(0.04));
  m.emissiveNode = ink.mul(wall.mul(0.86).add(0.14)).mul(power);
  m.aoNode = open();
  m.lightsNode = lights;
  m.name = 'title-niche-' + kind;
  return { material: studio(m, 0.22), power, box };
}

export interface Pane {
  material: THREE.MeshBasicNodeMaterial;
  half: THREE.UniformNode<'float', number>;
  /** where the reflection lies, and how strong */
  slide: THREE.UniformNode<'float', number>;
  level: THREE.UniformNode<'float', number>;
}

/** The glass in front of a window: nothing but what it reflects, two slanted bands that slide as the eye moves. */
export function pane(): Pane {
  const half = uniform(1);
  const slide = uniform(0);
  const level = uniform(1);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const q = positionLocal.x.add(positionLocal.y.mul(0.55)).div(half).sub(slide);
  const band = (at: number, w: number): F => smoothstep(w, w * 0.8, q.sub(at).abs()) as unknown as F;
  const top = positionLocal.y.div(half).mul(0.5).add(0.5).clamp(0, 1);
  m.colorNode = vec3(0.55, 0.6, 0.7).mul(band(0.7, 0.34).mul(0.075).add(band(1.28, 0.07).mul(0.06))).mul(top.mul(0.8).add(0.2)).mul(level);
  m.name = 'title-pane';
  return { material: m, half, slide, level };
}

export interface Beam {
  material: THREE.MeshBasicNodeMaterial;
  /** the bloom around the bulb, for a sprite at the lamp's mouth */
  halo: THREE.SpriteNodeMaterial;
  level: THREE.UniformNode<'float', number>;
}

/** The light of a lamp in the dust of the room: a cone, full in its middle, dying as it goes (uv y: 1 at the lamp). */
export function beam(hex: string): Beam {
  const level = uniform(1);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
  const facing = abs(dot(normalView, positionViewDirection)).clamp(0, 1);
  const along = uv().y;
  const color = uniform(new THREE.Color(hex)) as unknown as V3;
  m.colorNode = color.mul(pow(facing, 2.6)).mul(pow(along, 3)).mul(level);
  m.name = 'title-beam';
  const halo = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const out = length(uv().sub(0.5)).mul(2).oneMinus().clamp(0, 1);
  halo.colorNode = color.mul(pow(out, 2.6).mul(1.5).add(pow(out, 9).mul(5))).mul(level);
  halo.name = 'title-halo';
  return { material: m, halo, level };
}

/* ── surfaces to print on ────────────────────────────────────────────── */

/** How a printed surface looks: its colour, how much of its light is its own, ceramic (0) or brushed metal (1). */
export interface Coat {
  color: string;
  glow: number;
  metal?: number;
}

/** A change of an enamel's light that shows, in one frame. */
const CHANGES = 0.004;
const apart = (a: THREE.Color, b: THREE.Color): number => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

/** Eases one surface toward its coat. Both a standalone instrument and
 * one member of a repeated row use precisely the same light response. */
export class EnamelState {
  protected readonly color: THREE.UniformNode<'color', THREE.Color>;
  protected readonly glow: THREE.UniformNode<'float', number>;
  protected readonly metal: THREE.UniformNode<'float', number>;
  /** light passing over the surface (a wave along the deck): added on top, it can bloom */
  protected readonly flareU = uniform(new THREE.Color(0, 0, 0));
  /** the light at the foot of the part (the well a cap stands in) */
  protected readonly footU = uniform(new THREE.Color(0, 0, 0));
  private readonly want = new THREE.Color();
  private wantGlow: number;
  private wantMetal: number;
  /** 1 while its light changes: the temporal antialiasing keeps nothing of how it was */
  protected readonly renewed = uniform(0);
  private readonly was = { color: new THREE.Color(), glow: 0, metal: 0, flare: new THREE.Color(), foot: new THREE.Color() };

  constructor(coat: Coat) {
    this.want.set(coat.color);
    this.wantGlow = coat.glow;
    this.wantMetal = coat.metal ?? 0;
    this.color = uniform(new THREE.Color(coat.color));
    this.glow = uniform(coat.glow);
    this.metal = uniform(this.wantMetal);
  }

  /** One row of the instance palette. The spare channels carry the
   * response of the finish and the amount of fresh light for temporal AA. */
  sample(coat: THREE.Vector4, flare: THREE.Vector4, foot: THREE.Vector4): void {
    const ink = this.color.value, ray = this.flareU.value, lamp = this.footU.value;
    coat.set(ink.r, ink.g, ink.b, this.glow.value);
    flare.set(ray.r, ray.g, ray.b, this.metal.value);
    foot.set(lamp.r, lamp.g, lamp.b, this.renewed.value);
  }

  /** Choose one ink while the enamel cools. Cross-fading the lettering
   * with the coat makes both meet at grey halfway through a press.
   * Work in linear light and include the wave passing over the cap. */
  get whiteInk(): boolean {
    const a = this.color.value, b = this.flareU.value;
    const y = 0.2126 * (a.r + b.r) + 0.7152 * (a.g + b.g) + 0.0722 * (a.b + b.b);
    return y < 0.172;
  }

  paint(coat: Coat): void {
    this.want.set(coat.color);
    this.wantGlow = coat.glow;
    this.wantMetal = coat.metal ?? 0;
  }

  /** Light passing over it: `color` × `k` (0 = none). */
  flare(color: THREE.Color, k: number): void {
    this.flareU.value.copy(color).multiplyScalar(k);
  }

  /** The light its foot stands in. */
  foot(color: THREE.Color, k: number): void {
    this.footU.value.copy(color).multiplyScalar(k);
  }

  step(dt: number, rate = 14): void {
    const k = 1 - Math.exp(-rate * dt);
    this.color.value.lerp(this.want, k);
    this.glow.value += (this.wantGlow - this.glow.value) * k;
    this.metal.value += (this.wantMetal - this.metal.value) * k;
    this.remember(true);
  }

  /** A posed surface is painted only once, so a still exhibit must not
   * leave the history rejection mask on for the entire visit. */
  snap(animate: boolean): void {
    this.color.value.copy(this.want);
    this.glow.value = this.wantGlow;
    this.metal.value = this.wantMetal;
    this.remember(animate);
  }

  private remember(animate: boolean): void {
    const { was } = this;
    const change =
      apart(was.color, this.color.value) +
      Math.abs(was.glow - this.glow.value) +
      Math.abs(was.metal - this.metal.value) +
      apart(was.flare, this.flareU.value) +
      apart(was.foot, this.footU.value);
    this.renewed.value = animate ? Math.min(1, change / CHANGES) : 0;
    was.color.copy(this.color.value);
    was.glow = this.glow.value;
    was.metal = this.metal.value;
    was.flare.copy(this.flareU.value);
    was.foot.copy(this.footU.value);
  }
}

interface EnamelNodes {
  ink: V3;
  glow: F;
  metal: F;
  flare: V3;
  footLight: V3;
  renewed: F;
}

/**
 * A surface to print on: satin ceramic, or (`metal`) brushed brass. Matte on the side that is read (a highlight on
 * it would wash the print out) and carrying most of its light itself there, so the print keeps its contrast
 * wherever the lamps point; the fillets and the flanks are glazed and take the studio in full, which is what gives
 * the part its body. The light on the face is not even: it falls from the top edge to the bottom one and dies
 * into the rim (the section's `ao`), as it would on a real key.
 */
export function enamelSurface(axis: 'y' | 'z', half: number, inputs: EnamelNodes): THREE.MeshPhysicalNodeMaterial {
  const t = tableTextures();
  // Position before instancing keeps the ceramic grain and light falloff
  // attached to the part when a plunger moves up and down the row.
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0, roughness: 0.6 });
  const { ink, glow, metal: k, flare, footLight, renewed } = inputs;
  const up = axis === 'y' ? normalGeometry.y : normalGeometry.z;
  const face = smoothstep(0.55, 0.985, up) as unknown as F;
  const q = partUV(positionGeometry, normalGeometry);
  const foot = pixelFootprint(positionGeometry as unknown as V3);
  const ao = open();
  // ceramic: a breath of speckle and a slow unevenness of the glaze; brass: the plate's brushing
  const speck = n2(q.mul(120)).mul(detailFade(foot, 120));
  const glaze = n1(q.mul(2.1));
  const ahr = crisp(texture(t.chassisAhr, q.div(1.25)));
  const plate = vec3(crisp(texture(t.chassisAlbedo, q.div(1.25))).g.div(0.03).sub(1).mul(0.7).add(1)).mul(vec3(1.02, 0.97, 0.86));
  const body = mix(vec3(speck.mul(0.022).add(glaze.mul(0.018)).add(1)), plate, k);
  const y = (axis === 'y' ? positionGeometry.z.negate() : positionGeometry.y).div(half);
  const fall = y.mul(0.075).add(0.985);
  const shade = fall.mul(mix(float(0.16), float(1), ao));
  const tone = ink.mul(body).mul(shade);
  m.colorNode = tone.mul(mix(float(1), mix(float(0.36), float(0.5), k), face));
  m.emissiveNode = tone
    .mul(glow)
    .mul(mix(float(0.1), mix(float(0.9), float(0.66), k), face))
    .add(flare.mul(face.mul(0.75).add(0.25)))
    // what shines at its foot climbs the skirt
    .add(footLight.mul(ink.mul(0.75).add(0.25)).mul(pow(ao.oneMinus().clamp(0, 1), 1.6)));
  m.metalnessNode = k.mul(0.95);
  m.roughnessNode = mix(mix(float(0.34), float(0.66), face), mix(float(0.3), float(0.46), ahr.b), k);
  m.specularIntensityNode = mix(float(1), float(0.45), face);
  m.normalNode = proceduralBump(mix(speck.mul(0.0006), ahr.g.mul(0.0014), k) as unknown as F, 1);
  m.aoNode = ao;
  m.name = 'instrument-enamel';
  renews(m, renewed);
  return studio(m, 1);
}

export class Enamel extends EnamelState {
  readonly material: THREE.MeshPhysicalNodeMaterial;

  /** `axis`: face normal. `half`: half the height of the printed area. */
  constructor(coat: Coat, axis: 'y' | 'z', half = 0.5) {
    super(coat);
    this.material = enamelSurface(axis, half, {
      ink: this.color as unknown as V3, glow: this.glow, metal: this.metal,
      flare: this.flareU as unknown as V3, footLight: this.footU as unknown as V3, renewed: this.renewed,
    });
  }
}
