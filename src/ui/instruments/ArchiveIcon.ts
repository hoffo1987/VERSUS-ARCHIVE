import * as THREE from 'three/webgpu';
import { attribute, instanceIndex, mix, normalGeometry, smoothstep, texture, uniform, uniformArray, uv, varying, vec2, vec3 } from 'three/tsl';
import { ROSTER } from '../../data/roster';
import { portraitFrame } from '../../data/portraitFrames';
import { portraitSrc } from '../../data/portraitPaths';
import { crisp } from '../../engine/detail';
import { studio, type Finishes } from './finishes';
import { Assembly, clipped, disc, loft, rounded, slab } from './machining';
import { Glints, type Lamp, type Model, type ModelFrame } from './models';
import { CASTS } from './TitleLights';

type V2 = THREE.Node<'vec2'>;
const { clamp, lerp } = THREE.MathUtils;

const SHEET = { cols: 4, rows: 4, w: 224, h: 310 } as const;

/** Sixteen faces of the archive on one sheet, drawn once the title is up (until then the cards are dark). */
class Portraits {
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
      // Centre each head in the exposed part of its card.
      const face = portraitFrame(c.id)?.face;
      const zoom = face ? clamp(0.32 / face[2], 1, 1.68) : 1;
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
      const [sw, sh] = [w / k, h / k];
      const sx = clamp(img.naturalWidth * (face?.[0] ?? 0.5) - sw * 0.5, 0, img.naturalWidth - sw);
      const sy = clamp(img.naturalHeight * (face?.[1] ?? 0.38) - sh * 0.38, 0, img.naturalHeight - sh);
      const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
      const tint = g.createRadialGradient(x + w * 0.5, y + h * 0.35, w * 0.1, x + w * 0.5, y + h * 0.35, h * 0.7);
      tint.addColorStop(0, c.vfx.primaryColor);
      tint.addColorStop(1, '#171922');
      g.fillStyle = tint;
      g.fillRect(x, y, w, h);
      g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
      const shadow = g.createLinearGradient(x, y + h * 0.58, x, y + h);
      shadow.addColorStop(0, '#080B1300');
      shadow.addColorStop(1, '#080B13B0');
      g.fillStyle = shadow;
      g.fillRect(x, y, w, h);
    });
    // the cards the windows open with do not wait for the rest of the sheet
    await Promise.all(cards.slice(0, 3));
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
  print(cell: V2, glow: THREE.UniformNode<'float', number>, foil: THREE.UniformNode<'vec2', THREE.Vector2>, lights: Finishes['inner']): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.57 });
    const at = (uv() as unknown as V2).mul(0.98).add(0.01).mul(vec2(1 / SHEET.cols, 1 / SHEET.rows)).add(cell);
    const art = crisp(texture(this.map, at)).rgb;
    m.colorNode = art.mul(0.34);
    // The thin highlights are on the print itself and follow its rotation.
    const d = uv().x.sub(uv().y.mul(0.52)).sub(foil.x);
    const gleam = smoothstep(0, 0.21, d.abs()).oneMinus().mul(0.34)
      .add(smoothstep(0, 0.037, d.add(0.22).abs()).oneMinus().mul(0.51));
    const spectrum = mix(vec3(0.43, 0.89, 1.32), vec3(1.36, 0.53, 0.85), smoothstep(-0.15, 0.1, d));
    m.emissiveNode = art.mul(glow).add(spectrum.mul(gleam).mul(foil.y));
    m.lightsNode = lights;
    m.name = 'title-portrait';
    return studio(m, 0.5);
  }
}

/** Reverse of the collector's card. The frame, compass rose and cut centre
 * stone are part of the same two metal/enamel batches as the front. */
function reverse(leaves: Assembly, gold: THREE.Material, enamel: THREE.Material): void {
  const rim = clipped(0.512, 0.731, 0.041, 0.012);
  const inset = clipped(0.47, 0.688, 0.039, 0.011);
  leaves.add(slab(rim, 0.012, 0.005, { segs: 2 }).rotateY(Math.PI), gold, 0, 0, -0.051);
  leaves.add(slab(inset, 0.012, 0.005, { segs: 2 }).rotateY(Math.PI), enamel, 0, 0, -0.058);
  leaves.add(new THREE.TorusGeometry(0.141, 0.009, 6, 32), gold, 0, 0, -0.061);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const length = i % 2 ? 0.14 : i % 4 ? 0.203 : 0.258;
    const blade = new THREE.OctahedronGeometry(1).scale(i % 2 ? 0.031 : 0.057, length / 2, 0.021);
    leaves.add(blade.translate(0, length / 2, 0), gold, 0, 0, -0.064, a);
  }
  for (const sign of [-1, 1]) {
    leaves.add(new THREE.OctahedronGeometry(0.028), gold, 0, sign * 0.299, -0.064);
    for (const y of [-0.268, 0.268]) {
      leaves.add(new THREE.OctahedronGeometry(0.041).scale(0.83, 1.28, 0.33), gold, sign * 0.178, y, -0.065);
    }
  }
  leaves.add(new THREE.OctahedronGeometry(0.079).scale(1, 1.17, 0.45), enamel, 0, 0, -0.086);
  leaves.add(new THREE.OctahedronGeometry(0.038).scale(1, 1.13, 0.4), gold, 0, 0, -0.114);
}

/** Four cards circulate through a pocket. The one behind the fan is reprinted
 * below the lip, then lifted to the left as the next portrait takes centre stage. */
export class ArchiveIcon implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly album = new THREE.Group();
  private readonly sleeve = new THREE.Group();
  private readonly clasp = new THREE.Group();
  private readonly portraits = new Portraits();
  private readonly glints: Glints;
  private readonly cards: THREE.InstancedMesh[] = [];
  private readonly cells = Array.from({ length: 4 }, () => new THREE.Vector2());
  private readonly pose = new THREE.Object3D();
  private readonly glow = uniform(0.85);
  private readonly foil = uniform(new THREE.Vector2());
  private elapsed = 0;
  private timer = 0;
  private head = 0;
  private turning = false;
  private hovered = false;

  constructor(f: Finishes, lamp: THREE.PointLight) {
    this.lamps = [{ light: lamp, at: new THREE.Vector3(-0.2, 0.53, -0.02), power: 0.25 }];
    this.group.add(this.album);
    // Both the leaves and their case are trimmed in the same polished gold.
    // The recess between the two beads stays dark even under the desk lamp.
    const relief = attribute<'float'>('ao', 'float').clamp(0, 1);
    const gold = studio(new THREE.MeshStandardNodeMaterial({ metalness: 0.78, roughness: 0.26 }), 1.15);
    gold.colorNode = vec3(1, 0.57, 0.16).mul(relief);
    gold.emissiveNode = vec3(0.19, 0.086, 0.014).mul(relief);
    gold.aoNode = relief;
    gold.lightsNode = f.inner;
    const enamel = studio(new THREE.MeshPhysicalNodeMaterial({
      color: '#5924AC', metalness: 0.21, roughness: 0.27, clearcoat: 0.82, clearcoatRoughness: 0.18,
    }), 0.84);
    enamel.emissiveNode = vec3(0.046, 0.008, 0.158).mul(relief);
    enamel.aoNode = relief;
    enamel.lightsNode = f.inner;

    const leaves = new Assembly();
    const sheet = clipped(0.541, 0.759, 0.039, 0.015);
    leaves.add(slab(sheet, 0.045, 0.009, { segs: 2 }), enamel);
    leaves.add(loft(sheet, [
      [0.002, -0.024, 0.36], [0.002, 0.004], [-0.006, 0.015], [-0.013, 0.015],
      [-0.018, 0.007, 0.11], [-0.023, 0.013], [-0.03, 0.008], [-0.03, 0.002, 0.2],
    ], { segs: 2 }), gold);
    const cell = varying(uniformArray(this.cells, 'vec2').element(instanceIndex)) as unknown as V2;
    leaves.add(new THREE.PlaneGeometry(0.49, 0.702), this.portraits.print(cell, this.glow, this.foil, f.inner), 0, 0, 0.004);
    for (const s of [-1, 1]) {
      const x = s * 0.229;
      leaves.add(slab(rounded(0.057, 0.057, 0.008), 0.019, 0.007, { segs: 1 }), gold, x, 0.336, 0.022, Math.PI / 4);
      leaves.add(slab(rounded(0.029, 0.029, 0.004), 0.009, 0.004, { segs: 1 }), enamel, x, 0.336, 0.026, Math.PI / 4);
    }
    reverse(leaves, gold, enamel);
    for (const { geometry, material } of leaves.into(new THREE.Group(), false)) {
      const row = new THREE.InstancedMesh(geometry, material, 4);
      row.frustumCulled = false;
      row.receiveShadow = true;
      this.cards.push(row);
      this.album.add(row);
    }
    this.cells.forEach((v, i) => this.portraits.cell(i, v));

    // A rolled lip above two convex enamel panels, crimped into the end caps.
    const pocket = new Assembly();
    pocket.add(slab(clipped(1.034, 0.213, 0.052), 0.09, 0.02, { segs: 2 }), enamel, 0, -0.34, -0.095);
    pocket.add(slab(rounded(0.954, 0.037, 0.014), 0.055, 0.012, { segs: 2 }), gold, 0, -0.421, -0.066);
    for (const s of [-1, 1]) {
      pocket.add(loft(rounded(0.401, 0.156, 0.036), [
        [0, -0.025, 0.2], [-0.012, -0.012, 0.55], [-0.037, -0.002], [-0.064, 0],
      ], { cap: true, segs: 3, crease: 42 }), enamel, 0.266 * s, -0.335, -0.073, 0.065 * s);
      pocket.add(slab(rounded(0.539, 0.049, 0.021), 0.067, 0.018, { segs: 2 }), gold, 0.249 * s, -0.238, -0.061, 0.14 * s);
      const guard = clipped(0.126, 0.205, 0.041, 0.014);
      pocket.add(loft(guard, [
        [0, -0.106, 0.32], [0, -0.023, 0.62], [-0.015, 0], [-0.03, 0], [-0.04, -0.01, 0.48],
      ], { cap: true, segs: 2 }), gold, 0.478 * s, -0.327, -0.046, -s * 0.33);
      pocket.add(slab(disc(0.029), 0.022, 0.01, { segs: 3 }), enamel, 0.486 * s, -0.304, -0.039);
      pocket.add(slab(disc(0.014), 0.01, 0.007, { segs: 2 }), gold, 0.486 * s, -0.304, -0.032);
      // Tapered gold wings lock the clasp to the two panels.
      pocket.add(loft([
        { x: -0.145, y: -0.025, r: 0.006 }, { x: 0.14, y: -0.006, r: 0.004 },
        { x: 0.14, y: 0.006, r: 0.004 }, { x: -0.145, y: 0.025, r: 0.006 },
      ], [[0, -0.025, 0.25], [0, -0.008], [-0.005, 0]], { cap: true, segs: 1 }),
      gold, s * 0.216, -0.33, -0.062, s > 0 ? 0.067 : Math.PI - 0.067);
    }

    // Cushion-cut amethyst. Alternate points on the girdle are drawn in to
    // match the diamond setting. Each polished facet has its own normal.
    const lock = new Assembly();
    lock.add(loft(rounded(0.199, 0.199, 0.022), [
      [0, -0.085, 0.26], [0, -0.016], [-0.014, 0], [-0.028, 0], [-0.037, -0.014, 0.2],
    ], { cap: true, segs: 3, capAo: 0.1 }), gold, 0, 0, 0, Math.PI / 4);
    const cut = new THREE.CylinderGeometry(0.041, 0.09, 0.035, 8).rotateX(Math.PI / 2).toNonIndexed();
    const points = cut.getAttribute('position');
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i);
      const y = points.getY(i);
      if (Math.abs(x * y) > 0.0001) points.setXY(i, x * 0.8, y * 0.8);
    }
    cut.computeVertexNormals();
    const gem = studio(new THREE.MeshStandardNodeMaterial({ color: '#A478FF', roughness: 0.12, metalness: 0.34 }), 1.32);
    gem.lightsNode = f.inner;
    const flash = normalGeometry.y.sub(normalGeometry.x).add(normalGeometry.z.mul(0.79)).max(0);
    gem.emissiveNode = vec3(0.082, 0.01, 0.32).add(vec3(0.54, 0.34, 1.15).mul(flash).mul(this.foil.y.mul(0.52).add(0.55)));
    lock.add(cut, gem, 0, 0, 0.004);
    lock.into(this.clasp, false);
    this.sleeve.add(this.clasp);
    pocket.into(this.sleeve, CASTS, 2);
    this.album.add(this.sleeve);
    this.glints = new Glints(this.album, [[-0.533, 0.197, -0.18], [0.232, 0.35, -0.09], [0.45, -0.21, -0.059]]);
  }

  step({ dt, hot, awake, press, pop, age, look }: ModelFrame): void {
    this.elapsed += dt;
    if (hot > 0.35 && !this.hovered && !this.turning) this.timer = pop ? 0 : 1;
    this.hovered = hot > 0.35;
    // Clear an in-flight shuffle before the central card comes out of the pocket.
    const clear = pop * (1 - THREE.MathUtils.smoothstep(age, 0.22, 0.38));
    this.timer += dt * (this.turning ? 1.75 + 0.7 * hot + 9 * clear
      : lerp(0.39 + 0.21 * awake + 1.32 * hot, 0.74, pop));
    if (this.timer >= 1) {
      this.timer = 0;
      if (this.turning) {
        this.head = (this.head + 1) % this.portraits.count;
        this.portraits.cell(this.head + 3, this.cells[(this.head + 3) % 4]);
      }
      this.turning = !this.turning;
    }
    const turn = this.turning ? THREE.MathUtils.smootherstep(this.timer, 0, 1) : 0;
    // Draw the deck together while passing through the rim. The two side
    // cards spring apart first, then the rare card rises above the pocket.
    const unlock = pop * THREE.MathUtils.smootherstep(age, 0.02, 0.32);
    const fan = pop * THREE.MathUtils.smootherstep(age, 0.105, 0.459);
    const draw = pop * THREE.MathUtils.smootherstep(age, 0.105, 0.357);
    const snap = pop * Math.sin(Math.PI * THREE.MathUtils.smoothstep(age, 0.19, 0.67));
    const show = THREE.MathUtils.smootherstep(age, 0.458, 0.856);
    const flip = draw * (1 - show);
    const since = Math.max(0, age - 0.807);
    const rebound = draw * Math.sin(18 * since) * Math.exp(-7 * since);
    this.clasp.position.set(0, -0.319 + 0.014 * snap, -0.03 + 0.053 * snap);
    this.clasp.rotation.z = Math.PI * 0.5 * unlock + 0.16 * snap - 0.17 * rebound;
    const steer = look ? Math.tanh(look.x * 0.82) : 0;
    const pitch = look ? Math.tanh(look.y * 1.1) : 0;
    this.album.rotation.y = Math.sin(this.elapsed * 1.3) * 0.11 + 0.09 * steer * fan;
    // Pivot through the deck rather than the forward lip. The outer card
    // stays in view even with the whole fan turned towards the label.
    this.album.position.x = 0.37 * fan * Math.sin(this.album.rotation.y);
    this.album.rotation.z = (pop - fan) * 0.22 - 0.053 * snap;
    this.album.position.y = -0.04 * press + 0.011 * Math.sin(this.elapsed * 2.2) - 0.083 * fan;
    this.sleeve.position.set(0, -0.031 * fan, 0.075 * fan);
    this.sleeve.rotation.x = 0.23 * fan;
    const sweep = this.turning ? 0 : THREE.MathUtils.smoothstep(this.timer, 0.53, 0.937);
    this.foil.value.set(-0.9 + 2.32 * sweep + 0.13 * steer, draw * show);
    this.glow.value = 0.75 + 0.28 * hot;
    this.lamps[0].power = 0.1 + 0.08 * awake;
    // The four stops describe a continuous loop, with the back slot occluded by the centre card.
    const spread = 0.33 + 0.045 * hot + 0.012 * Math.sin(this.elapsed * 2.3) - 0.265 * (pop - fan) + 0.014 * fan;
    const pose = this.pose;
    for (let slot = 0; slot < 4; slot++) {
      const a = (slot - 1 - turn) * Math.PI / 2;
      const front = Math.cos(a);
      const side = Math.sin(a);
      const lift = Math.max(0, front);
      const crown = lift ** 3;
      const size = lerp(0.82, 1, lift) + (0.091 * draw + 0.057 * rebound) * crown;
      const delay = side > 0 ? 0.082 : 0;
      const toss = pop * Math.sin(Math.PI * THREE.MathUtils.smoothstep(age - delay, 0.13, 0.635));
      pose.scale.setScalar(size);
      pose.position.set(
        side * (spread + 0.022 * toss),
        -0.069 + 0.132 * front + 0.035 * hot * lift + 0.084 * fan
          + (0.012 * draw + 0.055 * snap + 0.041 * rebound) * crown + 0.045 * toss * side * side,
        -0.455 + front * 0.223 + crown * (0.24 * draw + 0.126 * snap + 0.038 * rebound),
      );
      pose.rotation.set(
        -0.095 + (0.18 * snap + 0.16 * draw * pitch) * crown - 0.12 * toss * side * side,
        -side * 0.14 + (Math.PI * flip - 0.29 * rebound + 0.13 * draw * steer) * crown,
        -side * (0.36 + hot * 0.106 + 0.18 * fan - 0.31 * (pop - fan) + 0.15 * toss)
          + (0.145 * snap - 0.066 * rebound) * crown,
      );
      pose.updateMatrix();
      for (const row of this.cards) row.setMatrixAt((this.head + slot) % 4, pose.matrix);
    }
    for (const row of this.cards) row.instanceMatrix.needsUpdate = true;
    this.glints.step(this.elapsed, hot);
  }
}
