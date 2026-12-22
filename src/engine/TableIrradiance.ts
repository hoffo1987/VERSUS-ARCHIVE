import * as THREE from 'three/webgpu';
import { BOARD, PANEL_TOP, PEDESTAL, PLAYER_COLORS, SLAB, TABLE, panelBounds } from './layout';
import type { Slab } from './SlabFactory';

/** The outermost samples sit on these bounds. X runs fastest, then increasing Z. */
export const FIELD = {
  w: 30, h: 15,
  x0: TABLE.minX - 0.8, x1: TABLE.maxX + 0.8,
  z0: TABLE.minZ - 0.8, z1: TABLE.maxZ + 0.8,
} as const;

const { w, h, x0, x1, z0, z1 } = FIELD;
const dx = (x1 - x0) / (w - 1);
const dz = (z1 - z0) / (h - 1);
const { smoothstep } = THREE.MathUtils;

/** Soft area falloff from the closest point of a strip or rim. */
function spill(x: number, z: number, width: number): number {
  return 1 / (1 + (x * x + z * z) / (width * width));
}

class Source {
  x = 0;
  y = 0;
  z = 0;
  r = 0;
  g = 0;
  b = 0;
  radius2 = 0;
  range = 0;
  kind: 'card' | 'lamp' | 'spot' = 'card';
  hex = '';
  readonly color = new THREE.Color();
}

/** Low-frequency linear radiance leaving the top of the table, shared by all receivers. */
export class TableIrradiance {
  readonly rgb = new Float32Array(w * h * 3);
  private readonly base = new Float32Array(w * h * 3);
  private readonly fade = new Float32Array(w * h);
  // Two teams, a pedestal card, the four pooled flashes and the impact spot in normal play.
  private readonly sources = Array.from({ length: 20 }, () => new Source());
  private readonly position = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private outer = 0;
  private inner = 0;
  private room = -1;
  private count = 0;
  private dirty = false;

  constructor() {
    const panels = [panelBounds(0), panelBounds(1)];
    const colors = [new THREE.Color(PLAYER_COLORS[0]), new THREE.Color(PLAYER_COLORS[1])];
    for (let j = 0; j < h; j++) {
      const z = z0 + j * dz;
      for (let i = 0; i < w; i++) {
        const x = x0 + i * dx;
        const k = j * w + i;
        this.fade[k] = smoothstep(Math.min(x - x0, x1 - x, z - z0, z1 - z), 0, 0.8);
        const side = x < 0 ? 0 : 1;
        const p = panels[side]!;
        const c = colors[side]!;
        const stripX = side === 0 ? p.x0 - 0.17 : p.x1 + 0.17;
        const enamel = 0.14 * spill(x - stripX, Math.max(p.z0 + 0.11 - z, z - p.z1 + 0.11, 0), 0.65);
        const ex = Math.max(p.x0 - x, x - p.x1);
        const ez = Math.max(p.z0 - z, z - p.z1);
        const rim = ex < 0 && ez < 0 ? spill(Math.max(ex, ez), 0, 0.35) : spill(Math.max(ex, 0), Math.max(ez, 0), 0.35);
        const pedestal = Math.hypot(x - PEDESTAL.x, z - PEDESTAL.z) - PEDESTAL.baseR;
        const brass = 0.02 * rim + 0.025 * spill(pedestal, 0, 0.36);
        const warm = 0.034 * spill(0, z - TABLE.chamferZ, 0.48)
          + 0.045 * spill(Math.max(0, Math.abs(x) - BOARD.W / 2), z - BOARD.z, 0.75);
        this.base[3 * k] = 0.012 + enamel * c.r + brass + warm;
        this.base[3 * k + 1] = 0.012 + enamel * c.g + brass * 0.56 + warm * 0.74;
        this.base[3 * k + 2] = 0.013 + enamel * c.b + brass * 0.2 + warm * 0.48;
      }
    }
  }

  /** Compare with the last rendered values so small changes can accumulate. */
  private add(kind: Source['kind'], pos: THREE.Vector3, color: THREE.Color, power: number, radius2: number, range: number): void {
    const s = this.sources[this.count++]!;
    const r = color.r * power, g = color.g * power, b = color.b * power;
    if (kind === s.kind && Math.abs(pos.x - s.x) < 0.02 && Math.abs(pos.z - s.z) < 0.02 && Math.abs(pos.y - s.y) < 0.03 &&
        Math.abs(r - s.r) < 0.001 && Math.abs(g - s.g) < 0.001 && Math.abs(b - s.b) < 0.001 &&
        Math.abs(radius2 - s.radius2) < 0.02 && range === s.range) return;
    s.kind = kind;
    s.x = pos.x; s.y = pos.y; s.z = pos.z;
    s.r = r; s.g = g; s.b = b;
    s.radius2 = radius2;
    s.range = range;
    this.dirty = true;
  }

  private readonly card = (slab: Slab): void => {
    const { group, body } = slab;
    if (group.parent?.name !== 'slabs' || !group.parent.visible || !group.visible || !(body.visible || slab.standIn)) return;
    const p = this.position.copy(body.position).multiply(group.scale).applyQuaternion(group.quaternion).add(group.position);
    if (p.y < -0.3 || p.y >= 3 || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) return;
    const area = Math.abs(group.scale.x * group.scale.y * body.scale.x * body.scale.y);
    if (area < 0.01) return;
    const s = this.sources[this.count]!;
    const hex = slab.spec.vfx.primaryColor;
    if (s.hex !== hex) s.color.set(s.hex = hex);
    const glow = 1 + 0.35 * THREE.MathUtils.clamp(slab.boost.value - 1, 0, 3);
    const power = 0.065 * (1 - 0.75 * slab.dim.value) * glow * (1 - smoothstep(p.y, 1.8, 3));
    this.add('card', p, s.color, power, 0.44 * SLAB.W * SLAB.H * area, 0);
  };

  private lamp(l: THREE.PointLight | THREE.SpotLight, spot = false): void {
    if (l.intensity <= 0.01 || !l.visible || !l.parent || !(l.parent as THREE.Scene).isScene) return;
    const power = 0.06 * l.intensity * smoothstep(l.position.y, -0.45, PANEL_TOP);
    if (power > 0) this.add(spot ? 'spot' : 'lamp', l.position, l.color, power, 0.64, l.distance);
  }

  /** Returns true only when the caller needs to upload the grid again. */
  update(slabs: ReadonlySet<Slab>, lamps: readonly THREE.PointLight[], impact: THREE.SpotLight | null, room: number): boolean {
    // Transitions can overlap two sets of cards. Grow before visiting them, leaving room for every lamp.
    const needed = slabs.size + lamps.length + (impact ? 1 : 0);
    if (needed > this.sources.length) {
      const capacity = Math.max(needed, this.sources.length * 2);
      while (this.sources.length < capacity) this.sources.push(new Source());
    }
    room = THREE.MathUtils.clamp(room, 0, 1);
    const previous = this.count;
    this.count = 0;
    this.dirty = Math.abs(this.room - room) > 0.004 || (this.room !== room && (room === 0 || room === 1));
    if (this.dirty) this.room = room;
    slabs.forEach(this.card);
    for (let i = 0; i < lamps.length; i++) this.lamp(lamps[i]!);
    if (impact && impact.intensity > 0.01) {
      const axis = this.position.subVectors(impact.target.position, impact.position).normalize();
      const outer = Math.cos(impact.angle);
      const inner = Math.cos(impact.angle * (1 - impact.penumbra));
      if (this.axis.distanceToSquared(axis) > 1e-5 || outer !== this.outer || inner !== this.inner) {
        this.axis.copy(axis);
        this.outer = outer;
        this.inner = inner;
        this.dirty = true;
      }
      this.lamp(impact, true);
    }
    if (!this.dirty && this.count === previous) return false;
    for (let i = 0; i < this.rgb.length; i++) this.rgb[i] = this.base[i]! * this.room;
    for (let i = 0; i < this.count; i++) this.splat(this.sources[i]!);
    for (let k = 0; k < w * h; k++) {
      const i = 3 * k;
      const peak = Math.max(this.rgb[i]!, this.rgb[i + 1]!, this.rgb[i + 2]!);
      // One soft shoulder for all three channels keeps the hue of a strong flash.
      const gain = this.fade[k]! / Math.sqrt(1 + 4 * peak * peak);
      this.rgb[i]! *= gain;
      this.rgb[i + 1]! *= gain;
      this.rgb[i + 2]! *= gain;
    }
    return true;
  }

  private splat(s: Source): void {
    const height = Math.max(0, s.y - PANEL_TOP);
    const h2 = height * height + s.radius2;
    const softHeight = Math.sqrt(h2);
    const card = s.kind === 'card';
    const reach = card ? 3 * softHeight : s.range || Infinity;
    const firstX = Math.max(1, Math.ceil((s.x - reach - x0) / dx));
    const lastX = Math.min(w - 2, Math.floor((s.x + reach - x0) / dx));
    const firstZ = Math.max(1, Math.ceil((s.z - reach - z0) / dz));
    const lastZ = Math.min(h - 2, Math.floor((s.z + reach - z0) / dz));
    const axis = this.axis;
    for (let j = firstZ; j <= lastZ; j++) {
      const z = z0 + j * dz - s.z;
      for (let i = firstX; i <= lastX; i++) {
        const x = x0 + i * dx - s.x;
        const d2 = x * x + z * z + h2;
        // A broad patch under the card, or inverse-square falloff with the table's cosine response.
        let weight = card ? this.room * s.radius2 * h2 / (d2 * d2) : softHeight / (d2 * Math.sqrt(d2));
        if (s.range > 0) {
          const ratio = (d2 - s.radius2) / (s.range * s.range);
          if (ratio >= 1) continue;
          weight *= (1 - ratio * ratio) ** 2;
        }
        if (s.kind === 'spot') {
          const cosine = (x * axis.x - height * axis.y + z * axis.z) / Math.sqrt(Math.max(1e-6, d2 - s.radius2));
          weight *= smoothstep(cosine, this.outer, this.inner);
        }
        const k = (j * w + i) * 3;
        this.rgb[k]! += s.r * weight;
        this.rgb[k + 1]! += s.g * weight;
        this.rgb[k + 2]! += s.b * weight;
      }
    }
  }
}
