import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, attribute, cameraPosition, dot, float, max, min, mix, normalGeometry, normalWorld, normalize, output, pmremTexture, positionGeometry, positionWorld, pow,
  smoothstep, step, texture, textureBicubicLevel, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { RARITY } from '../../config/rarity';
import { ROSTER } from '../../data/roster';
import { crisp } from '../../engine/detail';
import { DEVICE } from '../../engine/device';
import { PEDESTAL } from '../../engine/layout';
import { aaLine, pixelFootprint } from '../../engine/materials';
import { BACKDROP, REFLECTION_GRID, portraitGrid } from '../../engine/portraitGrid';
import { disposePortrait, dropPixels, loadPortraitImage } from '../../engine/portraitImage';
import { liveSlabs, type Slab } from '../../engine/SlabFactory';
import { ENV_INTENSITY, studioMap } from '../../engine/studio';
import { renews } from '../../engine/Temporal';
import type { FxScope, VFXManager } from '../VFXManager';
import { bump, clamp01, mix as lerp, ramp } from './motion';
import { ARENA, Burst, CARD, Cast, Charge, Dwindle, Funnel, Home, Letters, MOSAIC, Mosaic, Murmuration, Pose, Riffle, drawerOf, smoother, type Easel, type Figure, type Sides, type Sky } from './formations';

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

const TAU = Math.PI * 2;
/** The lamp over the pedestal: what the cards catch the light of, wherever they are in the hall. */
const LAMP = { x: 0, y: 9.4, z: 0.4 } as const;
/** How fast a card left alone comes to rest. */
const DRAG = 1.5;
const WARM = '#FFE2B8';
const GOLD = '#E6B84C';
/** Just over the mouth of the iris. */
const MOUTH = [PEDESTAL.x, PEDESTAL.discTopY + 0.05, PEDESTAL.z] as const;
/** The part of the champion's portrait the big picture shows: head and shoulders, across and up from its corner. */
const CROP = { x: 0.198, y: 0.27, w: 0.604, h: 0.72 } as const;

/** A card: round corners, a hair of thickness, bowed along its height like any card that has been handled. */
function cardGeometry(): THREE.BufferGeometry {
  const { W, H, T } = CARD;
  const R = 0.028;
  const BOW = 0.011;
  const rows: { x: number; y: number; nx: number; ny: number }[] = [];
  for (let k = 0; k <= 3; k++) {
    const a = -Math.PI / 2 + (k / 3) * (Math.PI / 2);
    rows.push({ x: W / 2 - R + R * Math.cos(a), y: -H / 2 + R + R * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
  }
  for (const k of [0.25, 0.5, 0.75]) rows.push({ x: W / 2, y: lerp(-H / 2 + R, H / 2 - R, k), nx: 1, ny: 0 });
  for (let k = 3; k >= 0; k--) rows.push({ ...rows[k]!, y: -rows[k]!.y, ny: -rows[k]!.ny });

  const pos: number[] = [];
  const nor: number[] = [];
  const at: number[] = [];
  const idx: number[] = [];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
    const l = Math.hypot(nx, ny, nz);
    pos.push(x, y, z - BOW * ((2 * y) / H) ** 2);
    nor.push(nx / l, ny / l, nz / l);
    at.push(x / W + 0.5, y / H + 0.5);
    return pos.length / 3 - 1;
  };
  /** Two points a row, and a quad between each row and the one before. */
  const strip = (outwards: boolean, pair: (r: (typeof rows)[number]) => [number, number]): void => {
    let before: [number, number] | null = null;
    for (const r of rows) {
      const [a, b] = pair(r);
      if (before) {
        const [c, d] = before;
        if (outwards) idx.push(c, d, b, c, b, a);
        else idx.push(d, c, a, d, a, b);
      }
      before = [a, b];
    }
  };
  for (const side of [1, -1]) {
    // the print, and the back
    strip(side > 0, (r) => {
      const lean = (side * 8 * BOW * r.y) / (H * H);
      return [put(-r.x, r.y, (side * T) / 2, 0, lean, side), put(r.x, r.y, (side * T) / 2, 0, lean, side)];
    });
    // the edge, up either hand
    strip(side > 0, (r) => [put(side * r.x, r.y, T / 2, side * r.nx, r.ny, 0), put(side * r.x, r.y, -T / 2, side * r.nx, r.ny, 0)]);
    // and across the head or the foot
    const { x, y } = rows[side < 0 ? 0 : rows.length - 1]!;
    const [a, b, c, d] = [put(-x, y, T / 2, 0, side, 0), put(x, y, T / 2, 0, side, 0), put(x, y, -T / 2, 0, side, 0), put(-x, y, -T / 2, 0, side, 0)];
    if (side > 0) idx.push(a, b, c, a, c, d);
    else idx.push(b, a, d, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(at, 2));
  g.setIndex(idx);
  return g;
}

/** A filtering stand-in for a picture still to come: what takes its place must not change the layout of the bindings. */
function blank(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([46, 42, 38, 255]), 1, 1, THREE.RGBAFormat);
  filtered(t);
  t.needsUpdate = true;
  return t;
}

function filtered(t: THREE.Texture): void {
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
}

/** What every card is doing at one moment. */
type State = Record<'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 's' | 'q' | 'tint' | 'look', Float32Array>;

interface Cue {
  at: number;
  run(): void;
}

/** A card away from the others: on its way to where a slab stands, there (and the slab in its place), or on its way back. */
interface Errand {
  i: number;
  /** 1: going, −1: coming back */
  way: 1 | -1;
  since: number;
  seconds: number;
  /** Followed for as long as the card is on its way to it. */
  slab: Slab | null;
  readonly at: THREE.Vector3;
  readonly q: THREE.Quaternion;
  size: number;
  readonly light: THREE.Color;
  done: (() => void) | null;
}

/** How far past the lens's axis a card on an errand comes round: always by the right of the picture. */
const ROUND = 0.6;

const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion();
const tone = new THREE.Color();

/**
 * The flock: the whole archive in the air, one card for each character, with their own faces.
 *
 * One mesh and one draw. What it does is a figure (`formations.ts`): a function that says where every card is at any
 * moment. When the figure changes, each card goes on for a while as it was going, then turns towards its new place in
 * its own time; so the next figure can begin at any moment, in the middle of any other.
 */
export class Flock {
  readonly mesh: THREE.InstancedMesh;
  /** How many cards there are (0 until `load`). */
  private n = 0;
  private cast: Cast;
  private figure: Figure | null = null;
  /** Seconds into the figure… */
  private clock = 0;
  /** …and as the figure itself counts them: hardly any, for those who want nothing to move. */
  private time = 0;
  /** Every card is where the figure wants it: nothing left to blend. */
  private joined = false;
  /** They were elsewhere, or nowhere, a frame ago: the next render only gives them a past. */
  private fresh = true;
  private cues: Cue[] = [];
  private readonly errands: Errand[] = [];
  /** Whose card each is. */
  private readonly who: string[] = [];
  private settle: (() => void) | null = null;
  /** Sounds, lamps and sparks of what it is doing. */
  private fx: FxScope | null = null;

  private readonly now: State;
  /** The same when the figure began. */
  private readonly from: State;
  /** When the figure's wave gets to each card, 0..1. */
  private readonly wave: Float32Array;
  /** How far round the axis of a swirl each card has to go: it must not lose count of the turns. */
  private readonly round: Float32Array;

  private readonly cell: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly sheet = crisp(texture(blank()));
  private readonly cellSize = uniform(new THREE.Vector2(1, 1));
  /** The champion's portrait, what is behind the figure in it, and whether it brings its own scene. */
  private readonly picture = crisp(texture(blank()));
  private readonly noPicture = this.picture.value;
  private readonly pictureTop = uniform(new THREE.Color());
  private readonly pictureFoot = uniform(new THREE.Color());
  private readonly pictureWhole = uniform(0);
  /** How much the prints changed since the last frame, whatever the cards did. */
  private readonly changing = uniform(0);
  private readonly out = new Pose();
  private loading: Promise<void> | null = null;

  constructor(private readonly vfx: VFXManager) {
    const cap = ROSTER.length;
    const row = (k = 1): Float32Array => new Float32Array(cap * k);
    const state = (): State => ({ x: row(), y: row(), z: row(), vx: row(), vy: row(), vz: row(), s: row(), q: row(4), tint: row(4), look: row(4) });
    this.now = state();
    this.from = state();
    this.wave = row();
    this.round = row();
    this.cast = new Cast(cap);
    const g = cardGeometry();
    this.cell = new THREE.InstancedBufferAttribute(row(4), 4);
    this.tint = new THREE.InstancedBufferAttribute(this.now.tint, 4);
    this.look = new THREE.InstancedBufferAttribute(this.now.look, 4);
    g.setAttribute('cell', this.cell);
    g.setAttribute('tint', this.tint);
    g.setAttribute('look', this.look);
    this.mesh = new THREE.InstancedMesh(g, this.build(), cap);
    this.mesh.name = 'flock';
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.raycast = () => {};
    this.mesh.count = 0;
    this.mesh.visible = false;
    vfx.root.add(this.mesh);
  }

  /** The cards have their faces: the flock can fly. */
  get ready(): boolean {
    return this.n > 0;
  }

  /** It is in the air. */
  get active(): boolean {
    return this.figure !== null;
  }

  /** Bring the sheet of prints in, once the title is up. Never fails: without it nothing flies, and one can ask again. */
  load(): Promise<void> {
    if (DEVICE.handheld) return Promise.resolve();
    return (this.loading ??= this.fetch().catch((err: unknown) => {
      this.loading = null;
      console.warn('[Flock] no sheet, nothing flies', err);
    }));
  }

  private async fetch(): Promise<void> {
    const { default: atlas } = await import('../../data/flockAtlas.json');
    const sheet = await loadPortraitImage(atlas.image);
    filtered(sheet);
    this.vfx.rm.renderer.initTexture(sheet);
    const cells = new Map(atlas.ids.map((id, i) => [id, i] as const));
    const a = this.cell.array;
    let n = 0;
    // a character newer than the sheet has no card yet: better one card less than somebody else's face
    for (const c of ROSTER) {
      const k = cells.get(c.id);
      if (k === undefined) continue;
      tone.setHex(parseInt(atlas.tones.slice(k * 6, k * 6 + 6), 16));
      a[n * 4] = (k % atlas.cols) / atlas.cols;
      a[n * 4 + 1] = 1 - (Math.floor(k / atlas.cols) + 1) / atlas.rows;
      a[n * 4 + 2] = tone.r * 0.2126 + tone.g * 0.7152 + tone.b * 0.0722;
      this.who[n++] = c.id;
    }
    this.cell.needsUpdate = true;
    this.cellSize.value.set(1 / atlas.cols, 1 / atlas.rows);
    this.sheet.value.dispose();
    this.sheet.value = sheet;
    this.cast = new Cast(n);
    this.n = n;
    void dropPixels(sheet);
  }

  /* ── what it does ───────────────────────────────────────────── */

  /** Fly about in this part of the hall, for as long as nobody calls. Another sky (a cut): it is there at once. */
  roam(sky: Sky): void {
    if (!this.ready) return;
    const flying = this.figure;
    if (flying instanceof Murmuration) {
      if (flying.sky === sky) return;
      flying.sky = sky;
      // behind the cut, a card that had become a slab is back among the others if its slab is gone
      const live = liveSlabs();
      for (let j = this.errands.length; j--; ) {
        const { slab } = this.errands[j]!;
        if (slab && !live.has(slab)) this.errands.splice(j, 1)[0]!.done?.();
      }
      this.jump();
      return;
    }
    const figure = new Murmuration(this.cast, sky);
    if (this.vfx.sm.rig.calm) {
      // each grows where it will be
      figure.gather = 1;
      figure.spins = 0;
      figure.frame(0);
      this.enter(0, (i, o) => {
        figure.pose(i, 0, o);
        o.s = 0;
      });
    } else if (!flying) {
      // out of the wall, every card from its own drawer
      figure.gather = 3.6;
      this.enter(5, drawerOf);
    }
    void this.begin(figure);
  }

  /**
   * One of them comes down to be a slab: its card leaves the others, goes round the place where the slab stands, faster
   * and faster on itself, and stops there as the slab is turned (edge-on: from there on the slab takes over).
   */
  deliver(slab: Slab, seconds = 1.5): Promise<void> {
    return this.send(slab, seconds, 1);
  }

  /** The other way: where a slab was, its card, which goes back to the others. */
  collect(slab: Slab, seconds = 1.5): Promise<void> {
    return this.send(slab, seconds, -1);
  }

  private send(slab: Slab, seconds: number, way: 1 | -1): Promise<void> {
    const i = this.who.indexOf(slab.spec.id);
    const { errands } = this;
    const last = errands.findIndex((e) => e.i === i);
    if (last >= 0) errands.splice(last, 1)[0]!.done?.();
    if (i < 0 || !this.figure) return Promise.resolve();
    const { position, quaternion, scale } = slab.group;
    return new Promise((done) => {
      errands.push({
        i, way, since: this.clock, seconds, slab: way > 0 ? slab : null, done,
        at: position.clone(), q: quaternion.clone(), size: scale.x / CARD.W, light: new THREE.Color(RARITY[slab.spec.rarity].accent2),
      });
    });
  }

  /** Down the open iris of the pedestal, all of it. */
  pour(o: { seconds?: number } = {}): Promise<void> {
    if (!this.figure || this.vfx.sm.rig.calm) return this.dwindle();
    const { sm } = this.vfx;
    const seconds = o.seconds ?? 1.9;
    const done = this.begin(new Funnel(this.cast, seconds, this.wave));
    const fx = this.stage();
    const shut = this.open(fx);
    fx.pedestalKick(12, seconds * 1.2);
    fx.pedestalGlow(WARM, 4, seconds * 0.5);
    this.takeOff(fx, 1);
    this.cue(Math.max(0, seconds - 1.2), () => fx.sfx('mythic_portal', { volume: 0.5 }));
    this.cue(Math.max(0, seconds - 0.94), () => fx.sfx('vfx_shadow', { volume: 0.45 }));
    this.deal(fx, 16, seconds * 0.5, seconds * 0.92, 0.1, 0.3);
    // a lamp in the eye of it
    this.cue(seconds * 0.4, () => fx.light([MOUTH[0], 2.4, MOUTH[2]], { color: WARM, intensity: 9, duration: seconds * 0.6, distance: 6, attack: 0.3 }));
    this.cue(seconds, () => {
      // the last one is in, and the lid comes down on it
      shut();
      sm.wave(PEDESTAL.x, PEDESTAL.z, GOLD, 1.2, 9);
      fx.sfx('card_place', { volume: 0.55, rate: 0.85 });
      fx.shockwave(MOUTH, { color: GOLD, radius: 2.6, duration: 0.7, facing: 'y', intensity: 1.8, thickness: 0.05 });
      fx.shake(0.22);
      fx.burst({
        count: 46, at: MOUTH, spread: 0.12, velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.5, 5.5] }, life: [0.5, 1.2], size: [0.016, 0.036],
        color: [WARM, GOLD], gravity: 5, drag: 0.7, shape: 'ember', intensity: [2, 3.4],
      });
      this.over();
    });
    return done;
  }

  /** A crown of cards out of the iris, once round and back in. `flash`: the colour of what is about to rise. */
  shuffle(o: { seconds?: number; count?: number; flash?: THREE.ColorRepresentation; sense?: 1 | -1; turn?: number } = {}): Promise<void> {
    if (!this.ready || this.figure || this.vfx.sm.rig.calm) return Promise.resolve();
    const seconds = o.seconds ?? 0.6;
    const flash = o.flash === undefined ? null : new THREE.Color(o.flash);
    const done = this.begin(new Riffle(o.count ?? 20, seconds, o.sense ?? 1, o.turn ?? 0, flash));
    const fx = this.stage();
    fx.pedestalKick(8, seconds * 1.5);
    fx.sfx('ui_title_archive', { volume: 0.4, rate: 1.1, offset: 0.09, duration: 0.42, pitchJitter: 0.05 });
    fx.sfx('foley/gust', { volume: 0.14, rate: 1.3 });
    this.cue(seconds * 0.96, () => {
      fx.sfx('foley/deal', { volume: 0.34, rate: 0.9 });
      if (flash) fx.pedestalGlow(flash, 5, 0.1);
    });
    this.cue(seconds * 1.02, () => this.over());
    return done;
  }

  /** The two sides of the hall charge and meet; what is left in the air reads VS, and goes off in the audience's face. */
  versus(o: { hold?: number; colors?: readonly [THREE.ColorRepresentation, THREE.ColorRepresentation] } = {}): Promise<void> {
    const { sm } = this.vfx;
    if (!this.ready || sm.rig.calm) return Promise.resolve();
    const [left, right] = o.colors ?? ['#E83828', '#1D5BFF'];
    const colors: Sides = [new THREE.Color(left), new THREE.Color(right)];
    const hit = 0.6;
    const done = this.begin(new Charge(this.cast, hit, colors));
    const fx = this.stage();
    const middle = [ARENA.x, ARENA.y, ARENA.z + 1] as const;
    // the lamp goes down for them: its beam stands between the lens and the back of the hall
    fx.key({ intensity: 0.35, duration: 0.35 });
    fx.sfx('mythic_wings', { volume: 0.45, rate: 1.2 });
    fx.sfx('vfx_shadow', { volume: 0.4, offset: 0.94 - hit });
    this.cue(0.12, () => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 0.95, pan: -0.8, panEnd: 0 });
      fx.sfx('card_whoosh', { volume: 0.4, rate: 0.88, pan: 0.8, panEnd: 0 });
    });
    this.cue(hit, () => {
      fx.sfx('clash_hit', { volume: 0.8 });
      fx.flash(WARM, 0.05, 0.16);
      fx.shock(middle, { strength: 0.045, duration: 0.5 });
      fx.light(middle, { color: WARM, intensity: 110, duration: 0.7, distance: 20 });
      fx.shake(0.5);
      fx.burst({
        count: 130, at: middle, spread: [0.2, 2.4, 0.5], velocity: { dir: [0, 0.2, 1], cone: 1.5, speed: [3, 14] }, life: [0.4, 1.1], size: [0.03, 0.07],
        color: [WARM, left, right], gravity: 7, drag: 1.2, shape: 'spark', stretch: 1.5, intensity: [2, 4],
      });
    });
    this.cue(hit + 0.05, () => {
      this.splash();
      void this.begin(new Letters(this.cast, colors), true);
      this.deal(fx, 4, 0.4, 0.46, 0.25, 0.25);
      this.cue(0.44, () => {
        fx.sfx('round_plate', { volume: 0.5 });
        fx.sfx('foley/latch-3', { volume: 0.3 });
      });
      this.cue(0.5 + (o.hold ?? 0.95), () => {
        fx.sfx('foley/gust', { volume: 0.5, rate: 0.9 });
        fx.sfx('mythic_wings', { volume: 0.5, rate: 1.35 });
        fx.sfx('card_whoosh', { volume: 0.55, rate: 0.72 });
        fx.shock(middle, { strength: 0.04, duration: 0.4 });
        fx.key({ intensity: 1.15, duration: 0.5 });
        fx.light(middle, { color: WARM, intensity: 70, duration: 0.4, distance: 20 });
        void this.begin(new Burst(this.cast, this.from, colors, sm.rig.camera.position, 0.8), true);
        // behind the ones that go past the lens the camera may do what it wants
        this.cue(0.36, () => this.arrive());
        this.cue(0.8, () => this.over());
      });
    });
    return done;
  }

  /**
   * Six hundred others make the champion's portrait: from wherever they are, or up out of the pedestal. It stays, and
   * breathes, until told otherwise.
   */
  portrait(champion: Slab, easel: Easel, o: { gather?: number } = {}): Promise<void> {
    if (!this.ready || this.vfx.sm.rig.calm) return Promise.resolve();
    const gather = o.gather ?? 1.8;
    const seat = this.seats(champion);
    for (let i = 0; i < this.n; i++) {
      const cell = Math.max(0, seat[i]!);
      this.now.look[i * 4 + 2] = ((cell % MOSAIC.cols) + 0.5) / MOSAIC.cols;
      this.now.look[i * 4 + 3] = (Math.floor(cell / MOSAIC.cols) + 0.5) / MOSAIC.rows;
    }
    const spring = !this.figure;
    const mosaic = new Mosaic(this.cast, easel, seat, gather, spring);
    const done = this.begin(mosaic);
    void this.paint(champion.spec.imagePath, mosaic);
    const fx = this.stage();
    this.takeOff(fx, 1);
    this.deal(fx, 14, gather * 0.45, gather, 0.1, 0.2);
    if (spring) {
      this.cue(gather * 0.5, this.open(fx));
      fx.pedestalKick(12, gather);
      fx.pedestalGlow(WARM, 5, 0.3);
      fx.light([MOUTH[0], 2.4, MOUTH[2]], { color: WARM, intensity: 9, duration: gather * 0.7, distance: 6, attack: 0.12 });
    }
    this.cue(gather * 1.04, () => {
      fx.sfx('foley/vault', { volume: 0.4 });
      fx.sfx('foley/chime', { volume: 0.4 });
      fx.sfx('round_plate', { volume: 0.35 });
      fx.sfx('ui_title_archive', { volume: 0.4, rate: 0.8, offset: 0.09, duration: 0.6 });
      this.arrive();
    });
    return done;
  }

  /** Back to the archive: every card to its drawer. */
  rest(seconds = 1.6): Promise<void> {
    if (!this.figure || this.vfx.sm.rig.calm) return this.dwindle();
    const done = this.begin(new Home(seconds));
    const fx = this.stage();
    this.takeOff(fx, 0.6);
    // drawers
    for (let k = 0; k < 5; k++) this.cue(seconds * (0.72 + 0.07 * k), () => fx.sfx('foley/latch-3', { volume: 0.08 + 0.03 * k, pitchJitter: 0.08, pan: k % 2 ? 0.5 : -0.5 }));
    this.cue(seconds, () => this.over());
    return done;
  }

  private dwindle(): Promise<void> {
    if (!this.figure || this.figure instanceof Dwindle) return Promise.resolve();
    const figure = new Dwindle(this.from);
    const done = this.begin(figure);
    this.cue(figure.seconds, () => this.over());
    return done;
  }

  /** Gone, now, with everything that came with it. */
  clear(): Promise<void> {
    this.fx?.dispose();
    this.fx = null;
    this.over();
    return Promise.resolve();
  }

  /** Nothing is flying any more. What was lit or ringing may finish. */
  private over(): void {
    this.figure = null;
    this.cues.length = 0;
    this.recall();
    this.mesh.visible = false;
    this.mesh.count = 0;
    this.unpaint();
    this.arrive();
  }

  /** The big picture. A copy of its own: the slab may go, and its portrait with it, while the cards still show it. */
  private async paint(url: string, mosaic: Mosaic): Promise<void> {
    const picture = await loadPortraitImage(url).catch(() => null);
    if (this.figure !== mosaic) {
      if (picture) disposePortrait(picture);
      return;
    }
    if (!picture) return this.rest();
    filtered(picture);
    this.vfx.rm.renderer.initTexture(picture);
    this.unpaint();
    this.picture.value = picture;
    mosaic.painted = this.time;
  }

  /** The big picture is not on show any more. */
  private unpaint(): void {
    const was = this.picture.value;
    if (was === this.noPicture) return;
    this.picture.value = this.noPicture;
    disposePortrait(was);
  }

  /** The iris of the pedestal opens for this act; what comes back closes it, and so does the act if it is cut short. */
  private open(fx: FxScope): () => void {
    const { pedestal } = this.vfx.sm;
    let up = true;
    const shut = (): void => {
      if (up) pedestal.present(false);
      up = false;
    };
    pedestal.present(true);
    fx.onDispose(shut);
    return shut;
  }

  /** A scope for the next act; what is left of the last one's goes. */
  private stage(): FxScope {
    this.fx?.dispose();
    return (this.fx = this.vfx.scope());
  }

  /** Six hundred cards take wing. */
  private takeOff(fx: FxScope, level: number): void {
    fx.sfx('mythic_wings', { volume: 0.5 * level, rate: 1.1 });
    fx.sfx('foley/gust', { volume: 0.3 * level });
    for (let k = 0; k < 6; k++) this.cue(0.05 + 0.12 * k, () => fx.sfx(k % 2 ? 'foley/wing' : 'foley/wing-2', { volume: (0.28 - 0.024 * k) * level, pitchJitter: 0.08, pan: k % 2 ? 0.6 : -0.6 }));
  }

  /** The flick of one card after another, closer and closer together. */
  private deal(fx: FxScope, count: number, from: number, to: number, soft: number, loud: number): void {
    for (let k = 0; k < count; k++) {
      const u = k / Math.max(1, count - 1);
      this.cue(lerp(from, to, u ** 0.6), () => fx.sfx('foley/deal', { volume: lerp(soft, loud, u), rate: 1 + 0.5 * u, pitchJitter: 0.05, pan: 0.5 * (1 - u) * (k % 2 ? 1 : -1) }));
    }
  }

  /** The two sides have met: both are thrown back, up and down the line where they touched. */
  private splash(): void {
    const { now, cast } = this;
    for (let i = 0; i < this.n; i++) {
      now.vx[i] = (i % 2 ? -1 : 1) * (1 + 7 * cast.seed[i]!);
      now.vy[i] = 3 * (now.y[i]! - ARENA.y) + 7 * cast.a[i]!;
      now.vz[i] = 2 + 5 * cast.b[i]!;
    }
  }

  /**
   * Who sits where in the big picture: the lightest faces take the lightest spots, so the picture is already half
   * there in the cards' own lights and darks before any colour is laid over them.
   */
  private seats(champion: Slab): Int16Array {
    this.pictureWhole.value = champion.portraitFill.value;
    const { stock, tint } = BACKDROP[champion.spec.rarity];
    this.pictureTop.value.set(champion.spec.vfx.primaryColor).lerp(tone.set(stock), 1 - tint);
    this.pictureFoot.value.set(champion.spec.vfx.secondaryColor).lerp(tone.set(stock).multiplyScalar(0.4), 1 - tint * 0.3).multiplyScalar(0.5);
    const { reflection } = portraitGrid(champion);
    const cells = Array.from({ length: MOSAIC.cols * MOSAIC.rows }, (_, cell) => {
      const u = CROP.x + (((cell % MOSAIC.cols) + 0.5) / MOSAIC.cols) * CROP.w;
      const v = CROP.y + ((Math.floor(cell / MOSAIC.cols) + 0.5) / MOSAIC.rows) * CROP.h;
      const k = (Math.floor(v * REFLECTION_GRID.h) * REFLECTION_GRID.w + Math.floor(u * REFLECTION_GRID.w)) * 3;
      return { cell, light: reflection[k]! * 0.2126 + reflection[k + 1]! * 0.7152 + reflection[k + 2]! * 0.0722 };
    }).sort((a, b) => a.light - b.light);
    const tones = this.cell.array;
    const cards = Array.from({ length: this.n }, (_, i) => i).sort((a, b) => tones[a * 4 + 2]! - tones[b * 4 + 2]!);
    const seat = new Int16Array(this.n).fill(-1);
    // more cards than spots: those left out are spread over the whole range
    cells.forEach(({ cell }, k) => (seat[cards[Math.floor((k * cards.length) / cells.length)]!] = cell));
    return seat;
  }

  /* ── one figure after another ───────────────────────────────── */

  /** From here on, `figure`. `same`: a part of what was asked for, and whoever waits for it goes on waiting. */
  private begin(figure: Figure, same = false): Promise<void> {
    const { from, now } = this;
    for (const k of Object.keys(now) as (keyof State)[]) from[k].set(now[k]);
    this.round.fill(NaN);
    this.spread(figure.wake);
    this.figure = figure;
    this.clock = this.time = 0;
    this.joined = false;
    this.cues.length = 0;
    this.recall();
    this.mesh.castShadow = !!figure.shadows;
    if (!this.mesh.visible) {
      this.fresh = true;
      this.mesh.visible = true;
    }
    if (same) return Promise.resolve();
    this.arrive();
    return new Promise((done) => (this.settle = done));
  }

  /** The order in which a wave from `wake` gets to the cards, evenly over 0..1 but for a little unruliness. */
  private spread(wake?: readonly [number, number, number]): void {
    const { now, n, wave, cast } = this;
    let [x, y, z] = wake ?? [0, 0, 0];
    if (!wake) {
      for (let i = 0; i < n; i++) {
        x += now.x[i]! / n;
        y += now.y[i]! / n;
        z += now.z[i]! / n;
      }
    }
    let far = 1e-3;
    for (let i = 0; i < n; i++) {
      wave[i] = Math.hypot(now.x[i]! - x, now.y[i]! - y, now.z[i]! - z);
      far = Math.max(far, wave[i]!);
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => wave[a]! / far + 0.3 * cast.seed[a]! - (wave[b]! / far + 0.3 * cast.seed[b]!));
    order.forEach((i, k) => (wave[i] = k / Math.max(1, n - 1)));
  }

  private arrive(): void {
    this.settle?.();
    this.settle = null;
  }

  /** No more errands: whoever was out joins the others from where it is. */
  private recall(): void {
    for (const e of this.errands.splice(0)) e.done?.();
  }

  private cue(at: number, run: () => void): void {
    this.cues.push({ at, run });
  }

  /** Cards that were nowhere are now here, on their way into the room at this speed. */
  private enter(speed: number, place: (i: number, o: Pose) => void): void {
    const { now, out } = this;
    for (let i = 0; i < this.n; i++) {
      out.s = 1;
      out.q.identity();
      place(i, out);
      now.x[i] = out.x;
      now.y[i] = out.y;
      now.z[i] = out.z;
      now.vx[i] = now.vy[i] = 0;
      now.vz[i] = speed;
      now.s[i] = out.s;
      out.q.toArray(now.q, i * 4);
      now.tint[i * 4 + 3] = now.look[i * 4] = now.look[i * 4 + 1] = 0;
    }
  }

  /** Every card in its place at once, whatever it was doing (behind a cut). */
  private jump(): void {
    this.join();
    this.fresh = true;
  }

  private join(): void {
    this.joined = true;
    if (!(this.figure instanceof Mosaic)) this.unpaint();
  }

  /** Once a frame, before the scene is drawn. */
  update(dt: number): void {
    if (!this.figure) return;
    this.clock += dt;
    this.time += this.vfx.sm.rig.calm ? dt * 0.05 : dt;
    for (let k = 0; k < this.cues.length; k++) {
      const cue = this.cues[k]!;
      if (cue.at > this.clock) continue;
      this.cues.splice(k, 1);
      cue.run();
      if (!this.figure) return;
      k = -1;
    }
    this.fly(this.figure, dt);
    // the first render of a flock that was away draws nothing: it only gives the cards the place they come from
    this.mesh.count = this.fresh ? 0 : this.n;
    this.fresh = false;
  }

  private fly(figure: Figure, dt: number): void {
    const { n, clock, time, now, from, out: o, round, wave, joined, fresh, errands } = this;
    figure.frame?.(time);
    const drift = (1 - Math.exp(-DRAG * clock)) / DRAG;
    const { swirl } = figure;
    const spins = (figure.spins ?? 0) * TAU;
    const lean = figure.lean ?? 0;
    const m = this.mesh.instanceMatrix.array;
    const { tint, look } = now;
    let change = 0;
    let coming = false;
    for (let i = 0; i < n; i++) {
      figure.pose(i, time, o);
      const long = joined ? 0 : figure.flight(i);
      const tau = long > 0 ? clamp01((clock - figure.leave(i, wave[i]!)) / long) : 1;
      const k = i * 4;
      if (tau < 1) {
        coming = true;
        const w = smoother(tau);
        const cx = from.x[i]! + from.vx[i]! * drift;
        const cy = from.y[i]! + from.vy[i]! * drift;
        const cz = from.z[i]! + from.vz[i]! * drift;
        if (swirl) {
          const r0 = Math.hypot(cx - swirl.x, cz - swirl.z);
          const r1 = Math.hypot(o.x - swirl.x, o.z - swirl.z);
          const a0 = Math.atan2(swirl.z - cz, cx - swirl.x);
          let turn = Math.atan2(swirl.z - o.z, o.x - swirl.x) - a0;
          const last = round[i]!;
          if (Number.isNaN(last)) turn += TAU * (swirl.turns - Math.floor(turn / TAU));
          else turn += TAU * Math.round((last - turn) / TAU);
          round[i] = turn;
          const r = lerp(r0, r1, w);
          o.x = swirl.x + Math.cos(a0 + turn * w) * r;
          o.z = swirl.z - Math.sin(a0 + turn * w) * r;
        } else {
          o.x = lerp(cx, o.x, w);
          o.z = lerp(cz, o.z, w);
        }
        o.y = lerp(cy, o.y, w);
        q0.fromArray(from.q, k).slerp(o.q, ramp(w, 0.08, 0.92));
        // a whole number of turns on the way, all begun and ended at rest
        if (spins) q0.multiply(q1.set(0, Math.sin((spins * w) / 2), 0, Math.cos((spins * w) / 2)));
        const speed = Math.hypot(now.vx[i]!, now.vy[i]!, now.vz[i]!);
        if (lean && speed > 1e-3) {
          const a = lean * Math.min(1, speed / 9) * 2 * w * (1 - w);
          const f = Math.sin(a) / speed;
          q0.premultiply(q1.set(now.vz[i]! * f, 0, -now.vx[i]! * f, Math.cos(a))).normalize();
        }
        o.q.copy(q0);
        o.s = lerp(from.s[i]!, o.s, w);
        const was = from.tint[k + 3]!;
        // two colours cross; one that comes or goes keeps its hue
        const c = was > 0 && o.tint > 0 ? w : was > 0 ? 0 : 1;
        o.r = lerp(from.tint[k]!, o.r, c);
        o.g = lerp(from.tint[k + 1]!, o.g, c);
        o.b = lerp(from.tint[k + 2]!, o.b, c);
        o.tint = lerp(was, o.tint, w);
        o.glow = lerp(from.look[k]!, o.glow, w);
        o.tile = lerp(from.look[k + 1]!, o.tile, w);
      }
      change = Math.max(change, Math.abs(tint[k + 3]! - o.tint), Math.abs(look[k]! - o.glow), Math.abs(look[k + 1]! - o.tile));
      for (let j = 0; j < errands.length; j++) if (errands[j]!.i === i) this.away(errands[j]!, o);
      if (fresh && joined) now.vx[i] = now.vy[i] = now.vz[i] = 0;
      else if (dt > 0) {
        const f = Math.min(1, dt * 24);
        now.vx[i]! += ((o.x - now.x[i]!) / dt - now.vx[i]!) * f;
        now.vy[i]! += ((o.y - now.y[i]!) / dt - now.vy[i]!) * f;
        now.vz[i]! += ((o.z - now.z[i]!) / dt - now.vz[i]!) * f;
      }
      now.x[i] = o.x;
      now.y[i] = o.y;
      now.z[i] = o.z;
      const s = (now.s[i] = o.s);
      const { x: qx, y: qy, z: qz, w: qw } = o.q;
      now.q[k] = qx;
      now.q[k + 1] = qy;
      now.q[k + 2] = qz;
      now.q[k + 3] = qw;
      const e = i * 16;
      m[e] = (1 - 2 * (qy * qy + qz * qz)) * s;
      m[e + 1] = 2 * (qx * qy + qz * qw) * s;
      m[e + 2] = 2 * (qx * qz - qy * qw) * s;
      m[e + 4] = 2 * (qx * qy - qz * qw) * s;
      m[e + 5] = (1 - 2 * (qx * qx + qz * qz)) * s;
      m[e + 6] = 2 * (qy * qz + qx * qw) * s;
      m[e + 8] = 2 * (qx * qz + qy * qw) * s;
      m[e + 9] = 2 * (qy * qz - qx * qw) * s;
      m[e + 10] = (1 - 2 * (qx * qx + qy * qy)) * s;
      m[e + 12] = o.x;
      m[e + 13] = o.y;
      m[e + 14] = o.z;
      m[e + 15] = 1;
      tint[k] = o.r;
      tint[k + 1] = o.g;
      tint[k + 2] = o.b;
      tint[k + 3] = o.tint;
      look[k] = o.glow;
      look[k + 1] = o.tile;
    }
    for (let j = errands.length - 1; j >= 0; j--) {
      const e = errands[j]!;
      if (clock < e.since + e.seconds) continue;
      if (e.way < 0) errands.splice(j, 1);
      e.done?.();
      e.done = null;
    }
    if (!coming && !joined) this.join();
    this.mesh.instanceMatrix.needsUpdate = true;
    this.tint.needsUpdate = true;
    this.look.needsUpdate = true;
    this.changing.value = Math.min(1, change * 3);
  }

  /** A card on an errand, `o` being its place among the others. */
  private away(e: Errand, o: Pose): void {
    const u = clamp01((this.clock - e.since) / e.seconds);
    if (e.slab) {
      e.at.copy(e.slab.group.position);
      e.q.copy(e.slab.group.quaternion);
    }
    const { at } = e;
    const going = e.way > 0;
    // 0: with the others, 1: there. It comes in faster and faster, and is flicked away
    const v = (going ? u : 1 - u) ** 2.6;
    const eye = this.vfx.sm.rig.camera.position;
    const lens = Math.atan2(eye.x - at.x, eye.z - at.z);
    const from = Math.atan2(o.x - at.x, o.z - at.z) - lens + ROUND;
    const a = lens - ROUND + (from - TAU * Math.floor(from / TAU)) * (1 - v);
    const r = Math.hypot(o.x - at.x, o.z - at.z) * (1 - v);
    o.x = at.x + Math.sin(a) * r;
    o.z = at.z + Math.cos(a) * r;
    // they pass each other, the one that leaves above
    o.y = lerp(o.y, at.y, v) + (going ? 0.6 : 2.6) * v * (1 - v);
    const turn = Math.PI * 2 * (going ? 1 - u ** 1.5 : 1 - (1 - u) ** 1.5);
    o.q.slerp(e.q, v).multiply(q1.set(0, Math.sin(turn), 0, Math.cos(turn)));
    // unseen while the slab is there; and one frame before it leaves, to have come from there
    o.s = (going ? u >= 1 : u <= 0) ? 0 : lerp(o.s, e.size, v);
    o.r = e.light.r;
    o.g = e.light.g;
    o.b = e.light.b;
    // the one that was called lights up among the others
    o.glow = going ? 1.3 * bump(u / 0.6) * (1 - v) : 0;
  }

  /* ── the material ───────────────────────────────────────────── */

  private build(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial();
    m.name = 'flock';
    const { W, H } = CARD;
    const cell = varying(attribute('cell', 'vec4')) as unknown as V4;
    const tint = varying(attribute('tint', 'vec4')) as unknown as V4;
    const look = varying(attribute('look', 'vec4')) as unknown as V4;
    const p = positionGeometry;
    const isFront = step(0.5, normalGeometry.z) as unknown as F;
    const isBack = step(0.5, normalGeometry.z.negate()) as unknown as F;
    const isEdge = float(1).sub(isFront).sub(isBack);
    const fp = pixelFootprint(p).toVar();
    const q = abs(p.xy);
    const inset = min(float(W / 2).sub(q.x), float(H / 2).sub(q.y)).toVar();

    /* the print, in its thin frame of metal; the edge of the card is that metal too */
    const inner = uv().sub(0.5).mul(mix(float(1), float(0.975), isEdge)).add(0.5);
    const at = cell.xy.add(inner.mul(this.cellSize));
    const print = Fn(() => {
      const read = this.sheet.sample(at).rgb.toVar();
      // a card at the lens is several times as large as its print: there it goes soft, like anything too near, not to steps
      const large = smoothstep(0.0034, 0.0017, fp);
      const plain = this.sheet.sample(at);
      plain.biasNode = null;
      If(large.greaterThan(0), () => {
        read.assign(mix(read, textureBicubicLevel(plain, float(0)).rgb, large));
      });
      return read;
    })().toVar() as unknown as V3;
    const frame = smoothstep(float(0.0155).add(fp), float(0.0155), inset).mul(isFront);
    const light = dot(print, vec3(0.2126, 0.7152, 0.0722)).toVar();

    /* the back: black lacquer, a thread of brass, a diamond */
    const thread = aaLine(abs(inset.sub(0.026)) as unknown as F, 0.0032);
    const cut = q.x.div(0.062).add(q.y.div(0.094));
    const gem = max(aaLine(abs(cut.sub(1)).mul(0.05) as unknown as F, 0.0036), smoothstep(0.62, 0.52, cut).mul(0.8));
    const brass = max(thread, gem);
    const back = mix(vec3(0.016, 0.017, 0.021), vec3(0.62, 0.44, 0.2), brass);

    /* laid over the print: a side's colour, in the print's own lights and darks… */
    const ink = tint.rgb.mul(light.mul(1.7).add(0.07)).add(vec3(1, 0.9, 0.8).mul(pow(light, 2.6).mul(0.3)));
    const dyed = mix(print, ink, tint.a);
    /* …or its own spot of the big picture, as light as the print is there */
    const spot = look.zw.add(p.xy.div(vec2(MOSAIC.cols * MOSAIC.dx, MOSAIC.rows * MOSAIC.dy))) as unknown as V2;
    const seen = this.picture.sample(spot.mul(vec2(CROP.w, CROP.h)).add(vec2(CROP.x, CROP.y))).toVar();
    const big = mix(mix(this.pictureFoot, this.pictureTop, spot.y), seen.rgb, max(seen.a, this.pictureWhole));
    const shade = mix(float(1), light.div(cell.z.max(0.02)).clamp(0.12, 2.2), 0.68);
    const face = mix(dyed, big.mul(shade), look.y);
    const skin = mix(face, back, isBack).toVar();

    const metal = max(frame, isEdge).mul(float(1).sub(look.y.mul(0.7)));
    m.colorNode = skin.mul(0.72);
    m.metalnessNode = max(metal.mul(0.85), brass.mul(isBack));
    m.roughnessNode = mix(float(0.44), float(0.3), max(metal, isBack));
    const map = studioMap();
    if (map) m.envNode = (pmremTexture(map) as unknown as V3).mul(0.55 / ENV_INTENSITY);

    /* the lamp reaches them wherever they are in the hall; under its own beam the real one takes over */
    const to = vec3(LAMP.x, LAMP.y, LAMP.z).sub(positionWorld).toVar();
    const far = to.length();
    const l = to.div(far);
    const toEye = cameraPosition.sub(positionWorld).toVar();
    const eye = normalize(toEye);
    const wrapped = pow(dot(normalWorld, l).mul(0.5).add(0.5).clamp(0, 1), 1.7);
    const reach = float(1.7).div(far.div(8.5).pow(2).add(1));
    const beam = smoothstep(2.4, 1.2, positionWorld.xz.sub(vec2(LAMP.x, LAMP.z)).length()).mul(0.75);
    const glint = pow(max(dot(normalWorld, normalize(l.add(eye))), 0), 90).mul(max(isFront.mul(0.9), max(metal.mul(1.4), isBack)));
    // a print that catches the lamp gets brighter, it does not go white
    const sheen = mix(vec3(1, 0.86, 0.66), mix(vec3(0.2, 0.17, 0.13).add(skin.mul(1.6)), skin.mul(0.5).add(vec3(0.5, 0.43, 0.33)), metal), isFront);
    // what comes right up to the lens has the light of our side of the table on it
    const near = smoothstep(4, 1, toEye.length()).mul(max(dot(normalWorld, eye), 0)).mul(0.9);
    const own = skin.mul(wrapped.mul(0.66).mul(reach).add(0.13).add(near))
      .add(sheen.mul(glint).mul(reach).mul(1.1))
      .mul(this.vfx.sm.atmosphere.level).mul(float(1).sub(beam));

    /* light it gives: along its edges, for as long as a blow lasts */
    const rim = max(isEdge, smoothstep(0.05, 0.0, inset)).mul(1.05).add(0.09);
    const given = tint.rgb.mul(look.x).mul(rim).mul(2.2).toVar();
    m.emissiveNode = own.add(given);

    // what it mirrors rolls off like the slabs'; only what it gives may pass white
    const taken = max(output.rgb.sub(given), 0).toVar();
    const most = max(max(taken.r, taken.g), taken.b);
    const over = max(most.sub(0.8), 0);
    const held = min(most, 0.8).add(over.mul(0.5).div(over.add(0.5)));
    m.outputNode = vec4(taken.mul(held.div(most.max(1e-5))).add(given), output.a);
    renews(m, this.changing as unknown as F);
    return m;
  }

  dispose(): void {
    void this.clear();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.sheet.value.dispose();
    this.noPicture.dispose();
  }
}
