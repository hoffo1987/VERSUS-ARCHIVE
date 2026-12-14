import * as THREE from 'three/webgpu';
import { acos, atan, attribute, float, floor, fract, hash, mix, normalize, positionLocal, smoothstep, step, texture, uniform, uniformArray, uv, varying, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROSTER } from '../../data/roster';
import { crisp } from '../../engine/detail';
import { n2 } from '../../engine/noise';
import { lens, studio, type Finishes, type Lens } from './finishes';
import { SEAT_LIGHT, Spring } from './kit';
import { Assembly, arc, clipped, disc, finish, loft, rounded, slab } from './machining';
import { CASTS } from './TitleLights';
import { portraitSrc } from '../../data/portraitPaths';

/**
 * What stands in the windows of the title's cabinet (`TitlePlaques`): one working model for each way into the game.
 *
 *  - `Duel`   two slabs with real portraits that charge and strike each other, and change fighter after the blow;
 *  - `Eye`    the CPU: a ceramic eye on gimbals that looks about, blinks, and follows the pointer;
 *  - `Globe`  a globe on its axis and two players, red and blue, with light running from one to the other;
 *  - `Flaps`  three split-flap cards that leaf through the archive's portraits.
 *
 * A model is measured in heights of its window: it stands on y = −0.5, the glass is at z = 0, the back wall about
 * 0.7 behind it. It is always moving a little; `awake` (the lamp is on it) and `hot` (the pointer is) set it going.
 */
export interface ModelFrame {
  dt: number;
  /** 0 dozing … 1 the lamp is on it */
  awake: number;
  /** 0 … 1 the pointer is on its plaque */
  hot: number;
  press: number;
  /** where the pointer is, from the middle of the window, in window heights (null: nowhere near) */
  look: THREE.Vector2 | null;
}

/** A lamp inside the window: where it is, and how bright (a surface one window height away gets this much). */
export interface Lamp {
  light: THREE.PointLight;
  at: THREE.Vector3;
  power: number;
}

export interface Model {
  readonly group: THREE.Group;
  readonly lamps: Lamp[];
  step(f: ModelFrame): void;
}

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

const { clamp, lerp, smootherstep } = THREE.MathUtils;
const part = (x: number, a: number, b: number): number => clamp((x - a) / (b - a), 0, 1);
/** lands past its mark and comes back */
const back = (x: number, k = 1.9): number => 1 + (k + 1) * (x - 1) ** 3 + k * (x - 1) ** 2;
const RED = SEAT_LIGHT[0];
const BLUE = SEAT_LIGHT[1];

/* ── portraits ───────────────────────────────────────────────────────── */

const SHEET = { cols: 4, rows: 4, w: 224, h: 350 } as const;

/** Sixteen faces of the archive on one sheet, drawn once the title is up (until then the cards are dark). */
export class Portraits {
  private readonly canvas = document.createElement('canvas');
  private readonly map: THREE.CanvasTexture;
  readonly count = SHEET.cols * SHEET.rows;

  constructor() {
    const { cols, rows, w, h } = SHEET;
    this.canvas.width = cols * w;
    this.canvas.height = rows * h;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#15171B';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 8;
    this.map.generateMipmaps = true;
    void this.load();
  }

  /** Asked for at boot, so the windows are never empty when the menu comes in. */
  private async load(): Promise<void> {
    const pool = ROSTER.filter((c) => c.rarity === 'mythic');
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    const g = this.canvas.getContext('2d')!;
    const { cols, w, h } = SHEET;
    const cards = pool.slice(0, this.count).map(async (c, i) => {
      const img = new Image();
      img.decoding = 'async';
      // the cells are taller than a thumbnail: the medium file
      img.src = portraitSrc(c, true);
      try {
        await img.decode();
      } catch {
        return;
      }
      // cover the cell, the crop high up (as the slabs do): faces are near the top
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const [sw, sh] = [w / k, h / k];
      const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
      const tint = g.createLinearGradient(0, y, 0, y + h);
      tint.addColorStop(0, '#2B2E35');
      tint.addColorStop(1, c.vfx.primaryColor);
      g.fillStyle = tint;
      g.fillRect(x, y, w, h);
      g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * 0.12, sw, sh, x, y, w, h);
    });
    // the cards the windows open with do not wait for the rest of the sheet
    await Promise.all(cards.slice(0, 6));
    this.map.needsUpdate = true;
    await Promise.all(cards);
    this.map.needsUpdate = true;
  }

  /** Where card `i` is on the sheet. */
  cell(i: number, out: THREE.Vector2): void {
    const { cols, rows } = SHEET;
    const n = ((i % this.count) + this.count) % this.count;
    out.set((n % cols) / cols, 1 - (Math.floor(n / cols) + 1) / rows);
  }

  /** A glossy print of the card at `cell` (a node: a mesh may carry several), with a little light of its own. */
  print(cell: V2, glow: THREE.UniformNode<'float', number>, lights: Finishes['inner']): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.4 });
    const at = (uv() as unknown as V2).mul(0.96).add(0.02).mul(vec2(1 / SHEET.cols, 1 / SHEET.rows)).add(cell);
    const art = crisp(texture(this.map, at)).rgb;
    m.colorNode = art.mul(0.8);
    m.emissiveNode = art.mul(glow);
    m.lightsNode = lights;
    m.name = 'title-portrait';
    return studio(m, 0.5);
  }
}

/* ── the duel ────────────────────────────────────────────────────────── */

interface Fighter {
  group: THREE.Group;
  cell: THREE.UniformNode<'vec2', THREE.Vector2>;
  edge: Lens;
  card: number;
  side: -1 | 1;
}

/** seconds between one blow and the next, at rest and under the pointer */
const BLOW = [4.6, 2.3] as const;
/** the moment of the blow in the cycle */
const HIT = 0.6;

export class Duel implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly glow = uniform(0.4);
  private readonly fighters: [Fighter, Fighter];
  private readonly sparks: Sparks;
  private readonly table: THREE.Group;
  private readonly tints: [THREE.Color, THREE.Color];
  private phase = 0.1;
  private turn = 0;
  private struck = 9;
  /** the beaten one has already become somebody else */
  private changed = true;

  constructor(f: Finishes, private readonly portraits: Portraits, lamps: [THREE.PointLight, THREE.PointLight]) {
    this.tints = [new THREE.Color(RED), new THREE.Color(BLUE)];
    this.lamps = lamps.map((light, i) => ({ light, at: new THREE.Vector3(i ? 0.48 : -0.48, 0.2, -0.16), power: 1 }));
    // the ring they fight on: turned steel with a brass lip
    const base = new Assembly();
    base.add(loft(disc(0.46), [[0, 0, 0.3], [0, 0.03, 0.8], [-0.01, 0.04, 1], [-0.05, 0.04, 1], [-0.055, 0.03, 0.4], [-0.09, 0.03, 0.6]], { cap: true, segs: 10, brush: 'along' }), f.steel);
    base.add(loft(disc(0.475), arc(-0.008, 0.012, 0.012, 0, 180, 6), { segs: 10, brush: 'along' }), f.brass);
    this.table = new THREE.Group();
    this.table.position.set(0, -0.5, -0.36);
    this.table.rotation.x = -Math.PI / 2;
    base.into(this.table, CASTS, 3);
    this.group.add(this.table);
    this.fighters = [this.fighter(f, -1, 0), this.fighter(f, 1, 1)];
    this.sparks = new Sparks(26);
    this.sparks.mesh.position.set(0, 0.02, -0.28);
    this.group.add(this.sparks.mesh);
  }

  private fighter(f: Finishes, side: -1 | 1, card: number): Fighter {
    const group = new THREE.Group();
    const parts = new Assembly();
    const plan = clipped(0.42, 0.68, 0.05, 0.008);
    parts.add(loft(plan, [[-0.012, -0.036, 0.4], [0, -0.026, 0.8], [0, -0.008, 1], [-0.008, -0.009, 0.2], [-0.008, 0.009, 0.2], [0, 0.011, 1], [0, 0.026, 1], [-0.012, 0.036, 1], [-0.03, 0.036, 1], [-0.036, 0.026, 0.35]], { cap: true }), f.graphite);
    parts.add(slab(clipped(0.4, 0.66, 0.05, 0.008), 0.004).rotateY(Math.PI), f.graphite, 0, 0, -0.034);
    const edge = lens(side < 0 ? RED : BLUE, 2);
    edge.material.lightsNode = f.inner;
    parts.add(loft(plan, [[-0.008, -0.01, 0.7], [0.006, -0.008, 1], [0.006, 0.008, 1], [-0.008, 0.01, 0.7]], { brush: 'along' }), edge.material);
    parts.into(group, CASTS, 2);
    const cell = uniform(new THREE.Vector2());
    this.portraits.cell(card, cell.value);
    const art = new THREE.Mesh(finish(new THREE.PlaneGeometry(0.356, 0.616)), this.portraits.print(cell as unknown as V2, this.glow, f.inner));
    art.position.z = 0.0275;
    art.receiveShadow = true;
    group.add(art);
    this.group.add(group);
    return { group, cell, edge, card, side };
  }

  step({ dt, awake, hot }: ModelFrame): void {
    const before = this.phase;
    const every = lerp(BLOW[0], BLOW[1], hot) / lerp(0.55, 1, Math.max(awake, hot));
    this.phase = (this.phase + dt / every) % 1;
    const p = this.phase;
    if (before < HIT && p >= HIT) {
      this.struck = 0;
      this.turn ^= 1;
      this.changed = false;
      this.sparks.burst();
    }
    this.struck += dt;
    const wind = smootherstep(p, 0.4, 0.535);
    const rush = part(p, 0.535, HIT) ** 2;
    const home = back(part(p, HIT, 0.8));
    for (const f of this.fighters) {
      const s = f.side;
      const beaten = (f.side < 0 ? 0 : 1) === this.turn;
      let x = 0.275;
      let yaw = 0.46;
      let roll = 0;
      let lift = 0;
      if (p < HIT) {
        x = lerp(x + 0.05 * wind, 0.196, rush);
        yaw = lerp(yaw + 0.2 * wind, 0.2, rush);
        roll = lerp(-0.15 * wind, 0.16, rush);
        lift = 0.03 * wind * (1 - rush);
      } else {
        x = lerp(0.196, x, home);
        yaw = lerp(0.2, yaw, home);
        roll = lerp(0.16, 0, home);
        // the one that took the blow is turned right round, and comes back as somebody else
        if (beaten) {
          const spin = smootherstep(p, HIT + 0.02, 0.93);
          if (spin > 0.5 && !this.changed) {
            this.changed = true;
            f.card += 2;
            this.portraits.cell(f.card, f.cell.value);
          }
          yaw += spin * Math.PI * 2;
          lift = 0.045 * Math.sin(Math.PI * spin);
        }
      }
      const bob = Math.sin(p * Math.PI * 4 + s) * 0.008;
      f.group.position.set(s * x, -0.065 + lift + bob, -0.33);
      f.group.rotation.set(0, -s * yaw, s * roll);
      f.edge.intensity.value = 0.7 + 2.2 * Math.max(awake, hot) + 3 * Math.exp(-this.struck * 6);
    }
    this.table.rotation.z += dt * (0.25 + 0.9 * hot);
    this.sparks.step(dt);
    const flash = Math.exp(-this.struck * 9);
    this.glow.value = 0.3 + 0.3 * Math.max(awake, hot) + 0.5 * flash;
    this.lamps.forEach((l, i) => {
      l.power = 0.16 + 0.62 * Math.max(awake, hot) + 3.4 * flash;
      l.light.color.copy(this.tints[i]!).lerp(WARM, 0.12 + 0.75 * flash);
    });
  }
}
const WARM = new THREE.Color('#FFF1DC');

/** Sparks of a blow: streaks thrown out of one point, falling and cooling. Flat, facing out of the window. */
class Sparks {
  readonly mesh: THREE.Mesh;
  private readonly age = uniform(9);

  constructor(n: number) {
    const dir: number[] = [];
    const corner: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = ((i + Math.random() * 0.8) / n) * Math.PI * 2;
      const v = 0.7 + Math.random() * 1.5;
      for (const [u, w] of [[0, -1], [1, -1], [1, 1], [0, 1]] as const) {
        dir.push(Math.cos(a) * v, Math.sin(a) * v + 0.25, (Math.random() - 0.3) * 0.2);
        corner.push(u, w);
      }
      index.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 12), 3));
    g.setAttribute('dir', new THREE.Float32BufferAttribute(dir, 3));
    g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
    g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
    const d = attribute('dir', 'vec3') as unknown as V3;
    const c = attribute('corner', 'vec2') as unknown as V2;
    const t = this.age as unknown as F;
    // where the streak's head is at `t` (air slows it, weight pulls it down), and its tail a moment earlier
    const at = (q: F): V3 => d.mul(q.mul(-5).exp().oneMinus().mul(0.2)).add(vec3(0, q.mul(q).mul(-0.9), 0)) as V3;
    const head = at(t);
    const tail = at(t.sub(0.035).max(0) as F);
    const along = normalize(head.sub(tail).add(vec3(1e-4, 0, 0)));
    m.positionNode = mix(tail, head, c.x).add(vec3(along.y.negate(), along.x, 0).mul(c.y.mul(0.0055)));
    const life = t.div(0.42).oneMinus().clamp(0, 1);
    m.colorNode = mix(vec3(1.6, 0.5, 0.12), vec3(5, 3.6, 1.9), life).mul(life).mul(c.x.mul(0.8).add(0.2));
    m.name = 'title-sparks';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  burst(): void {
    this.age.value = 0;
  }

  step(dt: number): void {
    this.age.value += dt;
    this.mesh.visible = this.age.value < 0.45;
  }
}

/* ── the CPU's eye ───────────────────────────────────────────────────── */

export class Eye implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly ball: THREE.Mesh;
  private readonly lids: [THREE.Group, THREE.Group];
  private readonly wide = uniform(0.2);
  private readonly power = uniform(1);
  private readonly time = uniform(0);
  private readonly busy = uniform(0.4);
  private readonly yaw = new Spring(0, 4.2, 0.7);
  private readonly pitch = new Spring(0, 4.2, 0.7);
  private readonly open = new Spring(0.3, 3.4, 0.75);
  private readonly pupil = new Spring(0.2, 2.6, 0.6);
  private readonly aim = new THREE.Vector2();
  private glance = 0.5;
  private blink = 9;
  private next = 2.2;

  constructor(f: Finishes, lamp: THREE.PointLight) {
    this.lamps = [{ light: lamp, at: new THREE.Vector3(0.1, 0.42, -0.06), power: 1 }];
    const R = 0.37;
    const at = new THREE.Group();
    at.position.set(0, -0.005, -0.4);
    this.group.add(at);

    /* the ball: glazed ceramic, a machined iris set in it */
    const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.06 });
    const d = normalize(positionLocal);
    const a = acos(d.z.clamp(-1, 1));
    const phi = atan(d.y, d.x);
    const rim = 0.6;
    const edge = (x: number, w = 0.014): F => smoothstep(x - w, x + w, a) as unknown as F;
    const inIris = smoothstep(this.wide.sub(0.012), this.wide.add(0.012), a).mul(edge(rim - 0.1).oneMinus());
    const fibre = n2(vec2(phi.mul(2.2), a.mul(0.5))).mul(0.65).add(n2(vec2(phi.mul(7), a.mul(0.9))).mul(0.35));
    const deep = a.sub(this.wide).div(float(rim - 0.1).sub(this.wide)).clamp(0, 1);
    // a ring of marks around the iris, turning
    const tick = step(0.55, fract(phi.div(Math.PI * 2).mul(36).add(this.time.mul(0.9))));
    const marks = edge(rim - 0.07, 0.008).mul(edge(rim - 0.025, 0.008).oneMinus()).mul(tick);
    const black = edge(rim).oneMinus();
    const seam = smoothstep(0.014, 0.004, a.sub(1.02).abs()).mul(0.7);
    m.colorNode = mix(vec3(0.78, 0.74, 0.67).mul(seam.oneMinus()), vec3(0.012, 0.013, 0.016), black);
    const blue = vec3(0.07, 0.3, 1.0);
    m.emissiveNode = blue
      .mul(fibre.mul(1.5).add(0.12))
      .add(vec3(0.5, 0.75, 1.0).mul(deep.oneMinus().pow(5)).mul(0.8))
      .mul(deep.mul(0.75).oneMinus())
      .mul(inIris)
      .add(blue.mul(marks).mul(0.9))
      .mul(this.power);
    m.roughnessNode = mix(float(0.36), float(0.22), black);
    m.lightsNode = f.inner;
    m.name = 'title-eye';
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R, 56, 40), studio(m, 0.9));
    this.ball.castShadow = this.ball.receiveShadow = true;
    this.ball.layers.enable(CASTS);
    at.add(this.ball);

    /* the lids: two half shells on the same axis, a brass lip on each */
    const lid = (up: boolean): THREE.Group => {
      const g = new THREE.Group();
      const r = up ? 0.4 : 0.392;
      const parts = new Assembly();
      parts.add(finish(new THREE.SphereGeometry(r, 48, 16, 0, Math.PI * 2, up ? 0 : Math.PI / 2, Math.PI / 2)), f.graphite);
      parts.add(finish(new THREE.TorusGeometry(r - 0.002, 0.011, 8, 56).rotateX(Math.PI / 2)), f.brass);
      parts.into(g, CASTS, 2.2);
      at.add(g);
      return g;
    };
    this.lids = [lid(true), lid(false)];

    /* what it hangs in: pivots and uprights; a bank of lamps on either side, its thoughts */
    const yoke = new Assembly();
    const think = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.35 });
    const cellAt = (uv() as unknown as V2).mul(vec2(2, 6));
    const id = floor(cellAt);
    const q = fract(cellAt).sub(0.5).abs();
    const led = smoothstep(0.42, 0.3, q.x).mul(smoothstep(0.4, 0.26, q.y));
    const beat = floor(this.time.mul(5).add(hash(id.y.mul(7).add(id.x)).mul(5)));
    const lit = step(hash(id.x.mul(13).add(id.y.mul(31)).add(beat.mul(3.7))), this.busy);
    think.colorNode = vec3(0.02, 0.022, 0.028);
    think.emissiveNode = mix(vec3(0.02, 0.06, 0.2), vec3(0.3, 0.7, 2.6), lit).mul(led).mul(this.power);
    think.lightsNode = f.inner;
    think.name = 'title-thought';
    studio(think, 0.5);
    const banks: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      yoke.add(loft(rounded(0.1, 0.98, 0.02), [[0, -0.06, 0.4], [0, 0.03, 1], [-0.008, 0.038, 1]], { cap: true }), f.graphite, s * 0.475, 0, -0.06);
      yoke.add(finish(new THREE.CylinderGeometry(0.06, 0.068, 0.07, 28).rotateZ(Math.PI / 2)), f.brass, s * 0.43, 0, 0);
      yoke.add(loft(rounded(0.2, 0.74, 0.02), [[0, -0.03, 0.4], [0, 0.016, 1], [-0.006, 0.022, 1], [-0.014, 0.022, 1], [-0.018, 0.012, 0.3]], { cap: true }), f.graphite, s * 0.685, 0, 0.02);
      banks.push(finish(new THREE.PlaneGeometry(0.15, 0.69)).translate(s * 0.685, 0, 0.034));
    }
    const bank = new THREE.Mesh(mergeGeometries(banks)!, think);
    bank.receiveShadow = true;
    at.add(bank);
    yoke.into(at, CASTS, 2.2);
  }

  step({ dt, awake, hot, press, look }: ModelFrame): void {
    const up = Math.max(awake, hot);
    this.time.value += dt;
    this.busy.value = 0.2 + 0.3 * up + 0.3 * hot;
    this.power.value = 0.45 + 0.75 * up + 0.35 * hot;
    /* where it looks */
    this.glance -= dt;
    if (look && up > 0.15) this.aim.set(clamp(look.x * 0.2, -0.62, 0.62), clamp(look.y * 0.22, -0.4, 0.4));
    else if (this.glance < 0) {
      this.glance = 0.7 + Math.random() * 1.9;
      this.aim.set((Math.random() - 0.4) * 0.95, (Math.random() - 0.5) * 0.4);
    }
    this.ball.rotation.set(-this.pitch.step(this.aim.y, dt), this.yaw.step(this.aim.x, dt), 0, 'YXZ');
    /* blinking, and how far it opens */
    this.next -= dt;
    this.blink += dt;
    if (this.next < 0) {
      this.next = 1.8 + Math.random() * 3.6;
      this.blink = 0;
    }
    const shut = this.blink < 0.2 ? Math.sin((this.blink / 0.2) * Math.PI) : 0;
    const open = this.open.step(0.46 + 0.26 * awake + 0.14 * hot - 0.4 * press, dt) * (1 - 0.94 * shut);
    const lean = this.ball.rotation.x * 0.45;
    this.lids[0].rotation.x = -open + lean;
    this.lids[1].rotation.x = open * 0.92 + lean;
    this.wide.value = clamp(this.pupil.step(0.24 - 0.07 * hot + 0.04 * Math.sin(this.time.value * 0.9), dt), 0.1, 0.34);
    this.lamps[0]!.power = 0.22 + 0.85 * up;
  }
}

/* ── the globe ───────────────────────────────────────────────────────── */

/** The continents, roughly (longitude, latitude): enough to tell a globe from a ball at the size of a stamp. */
const LAND: [number, number][][] = [
  [[-168, 66], [-156, 71], [-125, 70], [-95, 73], [-82, 68], [-94, 59], [-80, 52], [-78, 62], [-64, 60], [-56, 52], [-66, 45], [-76, 37], [-81, 26], [-84, 30], [-97, 26], [-97, 19], [-88, 21], [-83, 10], [-79, 8], [-92, 14], [-105, 20], [-113, 31], [-124, 42], [-131, 55], [-152, 60], [-164, 55]],
  [[-79, 8], [-62, 11], [-50, 1], [-35, -7], [-39, -17], [-48, -27], [-57, -37], [-66, -47], [-68, -55], [-75, -50], [-72, -32], [-70, -18], [-81, -5]],
  [[-17, 15], [-16, 28], [-6, 36], [10, 37], [20, 32], [33, 31], [43, 12], [51, 12], [40, -4], [40, -16], [32, -29], [19, -35], [12, -18], [9, 3], [-8, 5]],
  [[-9, 37], [-9, 44], [-1, 47], [5, 53], [9, 57], [6, 62], [20, 70], [40, 67], [68, 73], [104, 78], [140, 73], [180, 69], [162, 60], [156, 52], [140, 54], [135, 44], [127, 36], [121, 30], [110, 20], [106, 10], [103, 2], [98, 15], [88, 22], [80, 8], [72, 21], [60, 25], [56, 17], [44, 12], [35, 29], [36, 36], [27, 37], [22, 37], [14, 45], [16, 39], [8, 44]],
  [[114, -22], [122, -18], [131, -11], [137, -16], [142, -11], [153, -26], [150, -38], [140, -38], [130, -32], [115, -35]],
  [[-54, 60], [-44, 60], [-20, 70], [-22, 81], [-50, 82], [-70, 77]],
  [[95, 5], [106, -6], [120, -9], [118, 4], [109, 2]],
  [[131, 31], [141, 36], [144, 44], [140, 41], [136, 35]],
  [[-6, 50], [1, 52], [-3, 59], [-6, 56]],
  [[44, -16], [50, -15], [47, -25]],
  [[131, -2], [150, -9], [143, -8], [135, -5]],
  [[-180, -78], [-120, -73], [-60, -66], [0, -70], [70, -67], [140, -67], [180, -78], [180, -90], [-180, -90]],
];

function worldMap(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 512);
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineJoin = 'round';
  g.lineWidth = 9;
  const px = ([lon, lat]: [number, number]): [number, number] => [((lon + 180) / 360) * 1024, ((90 - lat) / 180) * 512];
  for (const shape of LAND) {
    g.beginPath();
    shape.forEach((p, i) => {
      const [x, y] = px(p);
      const [u, v] = px(shape[(i + 1) % shape.length]!);
      if (!i) g.moveTo((x + u) / 2, (y + v) / 2);
      else g.quadraticCurveTo(x, y, (x + u) / 2, (y + v) / 2);
    });
    g.closePath();
    g.fill();
    g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

export class Globe implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly ball: THREE.Mesh;
  private readonly time = uniform(0);
  private readonly power = uniform(1);
  private readonly ends: [Lens, Lens];
  private speed = 0.3;

  constructor(f: Finishes, lamp: THREE.PointLight) {
    this.lamps = [{ light: lamp, at: new THREE.Vector3(-0.2, 0.42, -0.04), power: 1 }];
    const at = new THREE.Group();
    at.position.set(0, 0.0, -0.4);
    this.group.add(at);

    /* the globe: a lacquered sea, the lands in brass leaf */
    const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
    const q = uv() as unknown as V2;
    const land = smoothstep(0.4, 0.62, crisp(texture(worldMap(), q)).r);
    const lon = fract(q.x.mul(24)).sub(0.5).abs();
    const lat = fract(q.y.mul(12)).sub(0.5).abs();
    const grid = smoothstep(0.46, 0.5, lon).max(smoothstep(0.46, 0.5, lat)).mul(0.35);
    m.colorNode = mix(vec3(0.02, 0.07, 0.14).add(vec3(0.25, 0.2, 0.12).mul(grid)), vec3(0.9, 0.64, 0.3), land);
    m.metalnessNode = land.mul(0.55);
    m.roughnessNode = mix(float(0.3), float(0.42), land);
    m.emissiveNode = vec3(0.9, 0.56, 0.2).mul(land.mul(0.24).add(grid.mul(0.2))).add(vec3(0.01, 0.045, 0.1).mul(land.oneMinus())).mul(this.power);
    m.lightsNode = f.inner;
    m.name = 'title-globe';
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.335, 56, 36), studio(m, 1));
    this.ball.castShadow = this.ball.receiveShadow = true;
    this.ball.layers.enable(CASTS);
    const axis = new THREE.Group();
    axis.rotation.z = -0.41;
    axis.add(this.ball);

    /* its meridian ring and foot */
    const ring = new Assembly();
    const band = new THREE.LatheGeometry([[0.375, -0.018], [0.405, -0.018], [0.41, -0.012], [0.41, 0.012], [0.405, 0.018], [0.375, 0.018], [0.375, -0.018]].map(([x, y]) => new THREE.Vector2(x, y)), 72).rotateX(Math.PI / 2);
    ring.add(finish(band), f.brass);
    for (const s of [-1, 1]) ring.add(finish(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 16)), f.steel, 0, s * 0.37, 0);
    ring.into(axis, CASTS, 2.4);
    at.add(axis);
    const foot = new Assembly();
    foot.add(finish(new THREE.CylinderGeometry(0.03, 0.04, 0.1, 20)), f.steel, 0, -0.44, 0);
    foot.add(finish(new THREE.CylinderGeometry(0.17, 0.2, 0.035, 36)), f.graphite, 0, -0.4825, 0);
    foot.add(finish(new THREE.CylinderGeometry(0.172, 0.172, 0.01, 36)), f.brass, 0, -0.463, 0);

    /* two players, and the line between them */
    const tips = [new THREE.Vector3(-0.66, -0.1, 0.14), new THREE.Vector3(0.66, -0.1, 0.14)] as const;
    this.ends = [RED, BLUE].map((hex, i) => {
      const l = lens(hex, 2);
      l.material.lightsNode = f.inner;
      const p = tips[i as 0 | 1];
      foot.add(finish(new THREE.CylinderGeometry(0.022, 0.03, 0.34, 18)), f.steel, p.x, -0.32, p.z);
      foot.add(finish(new THREE.CylinderGeometry(0.085, 0.1, 0.03, 28)), f.graphite, p.x, -0.485, p.z);
      foot.add(finish(new THREE.CylinderGeometry(0.05, 0.038, 0.04, 24)), f.brass, p.x, -0.15, p.z);
      const bulb = new THREE.Mesh(finish(new THREE.SphereGeometry(0.062, 24, 18)), l.material);
      bulb.position.copy(p);
      at.add(bulb);
      return l;
    }) as [Lens, Lens];
    foot.into(at, CASTS, 2.4);
    const arch = new THREE.CubicBezierCurve3(tips[0], new THREE.Vector3(-0.42, 0.52, 0.36), new THREE.Vector3(0.42, 0.52, 0.36), tips[1]);
    const line = new THREE.MeshBasicNodeMaterial({ fog: false });
    const u = q.x;
    const bead = (from: F, w: number): F => {
      const x = from.sub(u).div(w);
      return x.mul(x).negate().exp().mul(smoothstep(-0.12, 0.02, x.negate()).mul(0.2).add(0.8)) as unknown as F;
    };
    const run = this.time as unknown as F;
    const hue = mix(vec3(1.0, 0.07, 0.04), vec3(0.05, 0.24, 1.0), smoothstep(0.2, 0.8, u));
    const out = bead(fract(run.mul(0.55)).mul(1.3).sub(0.15) as unknown as F, 0.05);
    const ret = bead(fract(run.mul(0.55).add(0.5)).oneMinus().mul(1.3).sub(0.15) as unknown as F, 0.05);
    line.colorNode = hue.mul(0.55).add(vec3(3.4, 0.9, 0.6).mul(out)).add(vec3(0.6, 1.4, 4.2).mul(ret)).mul(this.power);
    line.name = 'title-link';
    at.add(new THREE.Mesh(new THREE.TubeGeometry(arch, 64, 0.0115, 8), line));
  }

  step({ dt, awake, hot }: ModelFrame): void {
    const up = Math.max(awake, hot);
    this.speed += (0.22 + 0.4 * up + 1.2 * hot - this.speed) * (1 - Math.exp(-3 * dt));
    this.ball.rotation.y += this.speed * dt;
    this.time.value += dt * (0.5 + 0.6 * up + 0.6 * hot);
    this.power.value = 0.4 + 0.7 * up;
    // a bead arrives, the player it reaches lights up
    const t = this.time.value * 0.55;
    const near = (x: number): number => Math.exp(-(((((x % 1) + 1) % 1) / 0.12) ** 2));
    this.ends[1].intensity.value = (0.9 + 2.6 * near(t - 0.88)) * (0.4 + 0.6 * up);
    this.ends[0].intensity.value = (0.9 + 2.6 * near(t + 0.5 - 0.88)) * (0.4 + 0.6 * up);
    this.lamps[0]!.power = 0.24 + 0.95 * up;
  }
}

/* ── the archive's cards ─────────────────────────────────────────────── */

interface Card {
  /** where on the sheet the picture it shows is, and the one that comes after */
  now: THREE.Vector2;
  next: THREE.Vector2;
  flap: THREE.Group;
  card: number;
  /** 0…1 while it falls, −1 at rest */
  fall: number;
  wait: number;
}

const CARD = { w: 0.49, h: 0.86, gap: 0.545, n: 3 } as const;

/**
 * Half a card: the upper or the lower half of its picture; `behind`: on the back of the flap, upside down. `slot` is
 * which of the pictures it has (every half is of one material, so those that move together are one mesh).
 */
function half(slot: number, top: boolean, behind = false): THREE.BufferGeometry {
  const { w, h } = CARD;
  const y0 = 0.008;
  const y1 = h / 2;
  const s = top || behind ? 1 : -1;
  const [a, b] = s > 0 ? [y0, y1] : [-y1, -y0];
  const v = (y: number): number => (behind ? 0.5 - y / h : 0.5 + y / h);
  const g = new THREE.BufferGeometry();
  const n = behind ? -1 : 1;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w / 2, a, 0, w / 2, a, 0, w / 2, b, 0, -w / 2, b, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, n, 0, 0, n, 0, 0, n, 0, 0, n], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, v(a), 1, v(a), 1, v(b), 0, v(b)], 2));
  g.setAttribute('slot', new THREE.Float32BufferAttribute([slot, slot, slot, slot], 1));
  g.setIndex(behind ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
  return finish(g);
}

export class Flaps implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly glow = uniform(0.4);
  private readonly cards: Card[] = [];

  constructor(f: Finishes, private readonly portraits: Portraits, lamp: THREE.PointLight) {
    this.lamps = [{ light: lamp, at: new THREE.Vector3(0.15, 0.44, 0.02), power: 1 }];
    const at = new THREE.Group();
    at.position.z = -0.2;
    this.group.add(at);
    const works = new Assembly();
    const cells = Array.from({ length: CARD.n * 2 }, () => new THREE.Vector2());
    const cell = varying(uniformArray(cells, 'vec2').element(attribute('slot', 'float').toInt())) as unknown as V2;
    const print = portraits.print(cell, this.glow, f.inner);
    const still: THREE.BufferGeometry[] = [];
    for (let i = 0; i < CARD.n; i++) {
      const x = (i - (CARD.n - 1) / 2) * CARD.gap;
      const [a, b] = [2 * i, 2 * i + 1];
      const now = cells[a]!;
      const next = cells[b]!;
      still.push(half(b, true).translate(x, 0, 0), half(a, false).translate(x, 0, 0));
      const flap = new THREE.Group();
      flap.position.x = x;
      const leaf = new THREE.Mesh(mergeGeometries([half(a, true).translate(0, 0, 0.007), half(b, true, true).translate(0, 0, 0.005)])!, print);
      leaf.castShadow = leaf.receiveShadow = true;
      leaf.layers.enable(CASTS);
      at.add(flap.add(leaf));
      // the stack of cards behind, the hinge pins at its sides
      works.add(loft(rounded(CARD.w + 0.018, CARD.h + 0.018, 0.012), [[0, -0.16, 0.3], [0, -0.012, 0.9], [-0.004, -0.006, 1]], { cap: true }), f.graphite, x, 0, 0);
      for (const s of [-1, 1]) works.add(finish(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 18).rotateZ(Math.PI / 2)), f.brass, x + s * (CARD.w / 2 + 0.004), 0, 0.008);
      const c: Card = { now, next, flap, card: i, fall: -1, wait: 1.2 + i * 0.55 };
      this.cards.push(c);
      portraits.cell(c.card, now);
      portraits.cell(c.card + CARD.n, next);
    }
    const faces = new THREE.Mesh(mergeGeometries(still)!, print);
    faces.receiveShadow = true;
    at.add(faces);
    works.into(at, CASTS, 2.4);
  }

  step({ dt, awake, hot }: ModelFrame): void {
    const up = Math.max(awake, hot);
    this.glow.value = 0.2 + 0.34 * up;
    this.lamps[0]!.power = 0.2 + 0.8 * up;
    for (const c of this.cards) {
      if (c.fall < 0) {
        c.wait -= dt * (0.4 + 0.6 * up + 3.2 * hot);
        if (c.wait <= 0) {
          c.fall = 0;
          c.wait = 1.7 + Math.random() * 1.5;
        }
      } else {
        c.fall += dt / (0.36 - 0.14 * hot);
        if (c.fall >= 1) {
          c.fall = -1;
          c.card += CARD.n;
          this.portraits.cell(c.card, c.now);
          this.portraits.cell(c.card + CARD.n, c.next);
        }
      }
      // it falls like something with weight, and knocks once where it lands
      const x = Math.max(0, c.fall);
      const k = x < 0.8 ? (x / 0.8) ** 2 : 1 - 0.06 * Math.sin(((x - 0.8) / 0.2) * Math.PI);
      c.flap.rotation.x = k * Math.PI;
    }
  }
}
