import type { SfxKey } from '../../config/sfxManifest';
import type { ParticleShape } from '../particles';
import type { Surface } from './foley';

/**
 * Key sheets for the physical cards. Times in hundredths of a second, measured from the end of
 * the prelude. Distances in hundredths of a card width (100 × 160), relative to the resting
 * centre. +x right, +y up, +z forward. Angles in degrees, scale in percent, always uniform.
 * The signature starts exactly at 'beat'. The player supplies the last ease back to rest.
 */
export type Pose = [x: number, y: number, z?: number, roll?: number, yaw?: number, pitch?: number, scale?: number];
export type Point = [x: number, y: number, z?: number];
export type Tone = 'main' | 'alt' | 'light' | 'gold' | 'ice' | `#${string}`;

interface Key {
  kind: 'pose';
  at: number;
  pose: Pose;
  ease: string;
}

export interface View {
  kind: 'view';
  at: number;
  yaw: number;
  pitch: number;
  dolly: number;
  roll: number;
  x: number;
  y: number;
  lens: number;
}

export interface Stroke {
  kind: 'stroke';
  at: number;
  span: number;
  tone: Tone;
  width: number;
  path: Point[];
  style: 'silk' | 'wire' | 'blade' | 'smoke' | 'flame';
  electric?: 'leader' | 'branch' | 'return';
}

interface Scatter {
  kind: 'scatter';
  at: number;
  shape: ParticleShape;
  point: Point;
  angle: number;
  tone: Tone;
  count: number;
  cone: number;
}

export interface Dial {
  kind: 'dial';
  at: number;
  face: 'clock' | 'sight' | 'eclipse' | 'seal' | 'reactor' | 'stars';
  point: Point;
  diameter: number;
  tone: Tone;
  spin: number;
  pitch: number;
}

export interface Fan {
  kind: 'fan';
  at: number;
  form: 'crystal' | 'steel' | 'petal' | 'stone' | 'pixel' | 'ray' | 'quill';
  point: Point;
  angle: number;
  spread: number;
  reach: number;
  tone: Tone;
  count: number;
}

export interface Setting {
  kind: 'setting';
  at: number;
  sky: 'moon' | 'sun' | 'binary' | 'eclipse' | 'stars' | 'storm' | 'dawn' | 'code' | 'ink' | 'rift';
  moon?: { light: `#${string}`; lit: number; tilt: number; radius: number };
  ground: 'spire' | 'city' | 'works' | 'forest' | 'sea' | 'peaks' | 'shrine' | 'ruins' | 'arena' | 'lava'
    | 'grid' | 'debris' | 'rays' | 'orbit' | 'clouds' | 'hall';
  dusk: `#${string}`;
  glow: `#${string}`;
  x: number;
  y: number;
  drift: number;
}

/** A reflection travelling along the bevel. Marks run clockwise round the face:
 * 0 top, 1 upper right, 2 right, 3 lower right, 4 foot, 5 lower left, 6 left, 7 upper left.
 * Fractions land between marks. The direction is explicit, e.g. 7 → 9 crosses the title. */
export interface Rim {
  kind: 'rim';
  at: number;
  span: number;
  from: number;
  to: number;
  tone: Tone;
  finish: 'star' | 'blade' | 'ember' | 'frost' | 'prism' | 'spark' | 'pixel' | 'ink' | 'silk';
  power: number;
}

/** A mask for the light behind a Cult or Rare. Both paths use the same coordinates
 * as the card. Closed shapes block the light, open lines catch the highlight. */
export interface Gobo {
  kind: 'gobo';
  at: number;
  tint: `#${string}`;
  x: number;
  y: number;
  drift: number;
  shade: string;
  edge: string;
}

type Effect = Stroke | Scatter | Dial | Fan | Setting | Rim | Gobo
  | { kind: 'strike'; at: number; point: Point; power: number; tone: Tone }
  | { kind: 'print'; at: number; line: string; x: number; y: number; width: number; tilt: number }
  | { kind: 'echo'; at: number; life: number; tone: Tone; offset: Point; twist: number }
  | { kind: 'shock'; at: number; power: number; tone: Tone; x: number; z: number }
  | { kind: 'fracture'; at: number; x: number; z: number; radius: number; tone: Tone }
  | { kind: 'pulse'; at: number; point: Point; tone: Tone; size: number }
  | { kind: 'bolt'; at: number; a: Point; b: Point; tone: Tone; power: number }
  | { kind: 'sound'; at: number; id: SfxKey; rate: number; volume: number }
  | { kind: 'foley'; at: number; surface: Surface; rate: number; volume: number; pan: number; panEnd: number }
  | { kind: 'blink'; at: number; span: number };

export interface Take {
  beat: number;
  from: Pose;
  keys: Key[];
  views: View[];
  effects: Effect[];
}

export type Book = Readonly<Record<string, Take>>;

export function take(beat: number, from: Pose, ...events: (Key | View | Effect)[]): Take {
  const keys: Key[] = [], views: View[] = [], effects: Effect[] = [];
  for (const e of events) {
    if (e.kind === 'pose') keys.push(e);
    else if (e.kind === 'view') views.push(e);
    else effects.push(e);
  }
  return { beat, from, keys, views, effects };
}

// Target poses, with the acceleration on the segment arriving at that pose.
const move = (ease: string) => (at: number, ...pose: Pose): Key => ({ kind: 'pose', ease, at, pose });
export const glide = move('sine.inOut');
export const rush = move('power2.in');
export const brake = move('power2.out');
export const snap = move('power4.out');
export const linear = move('none');
export const rise = move('power1.out');
export const fall = move('power1.in');
export const whip = move('power3.inOut');

// Camera marks. The first is the opening composition, later ones are arrival times.
export const view = (at: number, yaw: number, pitch: number, dolly: number, roll = 0, x = 0, y = 0, lens = 0): View =>
  ({ kind: 'view', at, yaw, pitch, dolly, roll, x, y, lens });

// Paths in 3D. A wire keeps hard corners. The other strokes pass smoothly through all knots.
const stroke = (style: Stroke['style']) => (at: number, span: number, tone: Tone, width: number, a: Point, b: Point, ...rest: Point[]): Stroke =>
  ({ kind: 'stroke', style, at, span, tone, width, path: [a, b, ...rest] });
export const silk = stroke('silk');
export const wire = stroke('wire');
export const blade = stroke('blade');
export const vapor = stroke('smoke');
export const fire = stroke('flame');

/** Match the tessellation of a hard corner to the clock that draws it. */
export function wireSteps([ax, ay, az = -32]: Point, [bx, by, bz = -32]: Point): number {
  return Math.max(2, Math.ceil(Math.hypot(ax - bx, ay - by, az - bz) * 0.28));
}

/** A stepped leader searches for contact. Each fork opens when its knot is
 * reached. Only the connected path carries the faster, brighter return stroke. */
export function discharge(at: number, span: number, tone: Tone, power: number, path: [Point, Point, ...Point[]],
  ...branches: [knot: number, tip: Point, ...rest: Point[]][]): Stroke[] {
  const steps = [0];
  for (let i = 1; i < path.length; i++) steps.push(steps[i - 1]! + wireSteps(path[i - 1]!, path[i]!));
  const channel = wire(at, span, tone, 3.5 * power, ...path);
  const back = { ...channel, at: at + span, span: Math.max(4, span * 0.31), path: [...path].reverse() };
  const forks = branches.map(([i, tip, ...rest]): Stroke => {
    const offset = span * steps[i]! / steps[steps.length - 1]!;
    return { ...wire(at + offset, Math.max(5, span - offset + 2), tone, 2.2 * power, path[i]!, tip, ...rest), electric: 'branch' };
  });
  return [
    { ...channel, electric: 'leader' }, ...forks,
    { ...back, electric: 'return', width: 9.5 * power },
    { ...back, electric: 'return', width: 3.2 * power, tone: '#FFF8F2' },
  ];
}

/** An elliptical path, tilted in depth. From and to are angles, so the path can wind either way. */
export function orbit(at: number, span: number, tone: Tone, width: number, radius: number, y: number, lift: number, from: number, to: number, slope = 0, x = 0): Stroke {
  const n = Math.ceil(Math.abs(to - from) / 30);
  const path: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const theta = (from + (to - from) * i / n) * Math.PI / 180;
    const dx = radius * Math.cos(theta);
    path.push([x + dx, y + lift * i / n + slope * Math.cos(theta), radius * Math.sin(theta) * 0.66]);
  }
  return { kind: 'stroke', style: 'silk', at, span, tone, width, path };
}

export const scatter = (at: number, shape: ParticleShape, point: Point, angle: number, tone: Tone, count = 12, cone = 36): Scatter =>
  ({ kind: 'scatter', at, shape, point, angle, tone, count, cone });
export const echo = (at: number, life: number, tone: Tone, offset: Point = [0, 0], twist = 0): Effect =>
  ({ kind: 'echo', at, life, tone, offset, twist });
export const shock = (at: number, power = 1, tone: Tone = 'main', x = 0, z = 0): Effect =>
  ({ kind: 'shock', at, power, tone, x, z });
/** A transient network of fissures on the pedestal, centred under the strike. */
export const fracture = (at: number, [x, z]: [number, number], radius: number, tone: Tone): Effect =>
  ({ kind: 'fracture', at, x, z, radius, tone });
export const pulse = (at: number, point: Point, size: number, tone: Tone): Effect =>
  ({ kind: 'pulse', at, point, tone, size });
export const bolt = (at: number, a: Point, b: Point, tone: Tone, power = 1): Effect =>
  ({ kind: 'bolt', at, a, b, tone, power });
export const sound = (at: number, id: SfxKey, rate = 1, volume = 0.32): Effect =>
  ({ kind: 'sound', at, id, rate, volume });
/** A prop heard at its physical mark. Pitch in semitones, pan follows its motion across the frame. */
export const foley = (at: number, surface: Surface, pitch = 0, volume = 0.32, pan = 0, panEnd = pan): Effect =>
  ({ kind: 'foley', at, surface, rate: 2 ** (pitch / 12), volume, pan, panEnd });
export const blink = (at: number, span: number): Effect => ({ kind: 'blink', at, span });
export const shout = (at: number, line: string, x: number, y: number, width: number, tilt = 8): Effect =>
  ({ kind: 'print', at, line, x, y, width, tilt });

/** A mechanical or magical dial, in a plane tipped back by pitch. Spin is total travel in degrees. */
export const dial = (at: number, face: Dial['face'], point: Point, diameter: number, tone: Tone, spin = 60, pitch = -12): Dial =>
  ({ kind: 'dial', at, face, point, diameter, tone, spin, pitch });
/** A volley. Angles start on the right, counter-clockwise. Spread is the full angle of the fan. */
export const fan = (at: number, form: Fan['form'], point: Point, angle: number, spread: number, reach: number, tone: Tone, count = 9): Fan =>
  ({ kind: 'fan', at, form, point, angle, spread, reach, tone, count });
export const strike = (at: number, point: Point, tone: Tone, power = 1): Effect =>
  ({ kind: 'strike', at, point, tone, power });
export const rim = (at: number, span: number, from: number, to: number, tone: Tone, finish: Rim['finish'], power = 1): Rim =>
  ({ kind: 'rim', at, span, from, to, tone, finish, power });
export const gobo = (tint: Gobo['tint'], x: number, y: number, drift: number, shade: string, edge = ''): Gobo =>
  ({ kind: 'gobo', at: 0, tint, x, y, drift, shade, edge });

/** Brief world behind the action. The distant source of light and near drift are in card units. */
export const scene = (sky: Setting['sky'], ground: Setting['ground'], dusk: Setting['dusk'], glow: Setting['glow'],
  x: number, y: number, drift: number, at = 0): Setting => ({ kind: 'setting', at, sky, ground, dusk, glow, x, y, drift });

/** Lit fraction of the disc and the angle of the illuminated limb in degrees. */
export const moon = (ground: Setting['ground'], dusk: Setting['dusk'], glow: Setting['glow'],
  x: number, y: number, drift: number, light: Setting['glow'], lit: number, tilt: number, radius: number): Setting =>
  ({ ...scene('moon', ground, dusk, glow, x, y, drift), moon: { light, lit, tilt, radius } });
