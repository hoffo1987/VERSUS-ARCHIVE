import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { float, fract, smoothstep, uniform, uv, max } from 'three/tsl';
import { slotCenter, SLAB, type PlayerId } from '../engine/layout';
import type { AudioManager } from '../engine/AudioManager';
import type { SynergyLink, TeamSynergy } from './synergy';

export * from './synergy';

const floatUniform = (v: number) => uniform(v);
type FloatU = ReturnType<typeof floatUniform>;

interface Filament {
  key: string;
  player: PlayerId;
  linkId: string;
  slots: [number, number];
  mesh: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicNodeMaterial>;
  progress: FloatU;
  opacity: FloatU;
  emphasis: FloatU;
  /** Position (0..1 along the filament) of a travelling surge of light; parked off the end when idle. */
  surge: FloatU;
  tween: gsap.core.Animation | null;
}

const UP = new THREE.Vector3(0, 1, 0);
const SLAB_TOP = SLAB.D + 0.018;

/** Point on the rim of a flat slab (1 × 1.6 footprint) in direction `dir` (xz) from its centre. */
function rimPoint(center: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const hx = SLAB.W / 2 + 0.03;
  const hz = SLAB.H / 2 + 0.03;
  const tx = Math.abs(dir.x) > 1e-4 ? hx / Math.abs(dir.x) : Infinity;
  const tz = Math.abs(dir.z) > 1e-4 ? hz / Math.abs(dir.z) : Infinity;
  const t = Math.min(tx, tz);
  return out.set(center.x + dir.x * t, SLAB_TOP, center.z + dir.z * t);
}

/** Order the linked slots as a short chain (nearest neighbour from the slot closest to the centre). */
function chain(player: PlayerId, slots: number[]): number[] {
  const pos = new Map(slots.map((s) => [s, slotCenter(player, s)]));
  const left = slots.slice().sort((a, b) => Math.abs(pos.get(a)!.x) - Math.abs(pos.get(b)!.x));
  const out = [left.shift()!];
  while (left.length) {
    const last = pos.get(out[out.length - 1]!)!;
    left.sort((a, b) => pos.get(a)!.distanceToSquared(last) - pos.get(b)!.distanceToSquared(last));
    out.push(left.shift()!);
  }
  return out;
}

/**
 * "Sinergie d'Archivio" on the table: every active synergy becomes a chain of luminous
 * filaments arcing between the linked slabs, drawn on when the link forms, with energy
 * packets travelling along them. Pure team maths lives in ./synergy.
 */
export class SynergyEngine {
  readonly root = new THREE.Group();
  private readonly filaments = new Map<string, Filament>();
  private readonly links: [Map<string, SynergyLink>, Map<string, SynergyLink>] = [new Map(), new Map()];
  private readonly clock = uniform(0);
  private readonly globalLevel = uniform(1);
  private readonly audio: AudioManager | null;
  /** Called when a freshly drawn filament reaches its far end (cosmetic hook: sparks, slab pulse). */
  onLinkUp: ((player: PlayerId, a: number, b: number, color: string) => void) | null = null;

  constructor(parent: THREE.Object3D, audio: AudioManager | null = null) {
    this.root.name = 'synergy-filaments';
    parent.add(this.root);
    this.audio = audio;
    // one filament parked under the floor: its program is compiled with the vault at boot, so the first
    // synergy of a match never hitches (every filament shares that one program)
    const warm = this.build('warm', 0, { id: 'warm', color: '#E6B84C' } as SynergyLink, 0, 1, 0);
    warm.mesh.position.y = -60;
    warm.mesh.frustumCulled = true;
  }

  /** Links currently drawn for a player (as of the last sync). */
  active(player: PlayerId): SynergyLink[] {
    return [...this.links[player].values()];
  }

  /**
   * Bring the filaments of `player` in line with `syn`. New filaments draw on (with SFX when
   * `animate`), vanished ones fade. Returns the links that did not exist before.
   */
  sync(player: PlayerId, syn: TeamSynergy, animate = true): SynergyLink[] {
    const before = this.links[player];
    const fresh: SynergyLink[] = [];
    const next = new Map(syn.links.map((l) => [l.id, l]));
    for (const l of syn.links) {
      const old = before.get(l.id);
      if (!old || old.slots.length < l.slots.length) fresh.push(l);
    }
    this.links[player] = next;

    // wanted filament keys
    const wanted = new Map<string, { link: SynergyLink; a: number; b: number; lane: number }>();
    const laneCount = new Map<string, number>();
    for (const link of syn.links) {
      const order = chain(player, link.slots);
      for (let i = 0; i < order.length - 1; i++) {
        const a = order[i]!;
        const b = order[i + 1]!;
        const pair = a < b ? `${a}-${b}` : `${b}-${a}`;
        const lane = laneCount.get(pair) ?? 0;
        laneCount.set(pair, lane + 1);
        wanted.set(`${player}:${link.id}:${pair}:${lane}`, { link, a, b, lane });
      }
    }
    // remove stale
    for (const [key, f] of this.filaments) {
      if (f.player !== player || wanted.has(key)) continue;
      this.fadeOut(f);
    }
    // add new
    let n = 0;
    for (const [key, w] of wanted) {
      if (this.filaments.has(key)) continue;
      const f = this.build(key, player, w.link, w.a, w.b, w.lane);
      this.filaments.set(key, f);
      const isFresh = fresh.some((l) => l.id === w.link.id);
      if (animate && isFresh) {
        const delay = 0.12 * n++;
        const { link, a, b } = w;
        f.tween = gsap.timeline({ delay })
          .to(f.opacity, { value: 1, duration: 0.15 }, 0)
          .to(f.progress, { value: 1.04, duration: 0.55, ease: 'power2.inOut' }, 0)
          .call(() => this.onLinkUp?.(player, a, b, link.color), [], 0.5)
          .fromTo(f.emphasis, { value: 3.4 }, { value: 1, duration: 1.1, ease: 'power2.out' }, 0.35)
          // the circuit closes: a surge runs back along the filament
          .fromTo(f.surge, { value: 1.15 }, { value: -0.2, duration: 0.5, ease: 'power1.inOut' }, 0.55);
      } else {
        f.progress.value = 1.04;
        f.opacity.value = 1;
      }
    }
    if (animate && fresh.length && this.audio) {
      fresh.slice(0, 3).forEach((_, i) =>
        this.audio!.play('synergy_link', { volume: 0.75 - i * 0.12, delay: 0.18 + i * 0.16, pan: player === 0 ? -0.45 : 0.45 }),
      );
    }
    return fresh;
  }

  private build(key: string, player: PlayerId, link: SynergyLink, a: number, b: number, lane: number): Filament {
    const ca = slotCenter(player, a);
    const cb = slotCenter(player, b);
    const dir = cb.clone().sub(ca).setY(0).normalize();
    const pa = rimPoint(ca, dir, new THREE.Vector3());
    const pb = rimPoint(cb, dir.clone().negate(), new THREE.Vector3());
    const dist = pa.distanceTo(pb);
    const side = new THREE.Vector3().crossVectors(dir, UP).multiplyScalar((lane % 2 === 0 ? 1 : -1) * Math.ceil(lane / 2) * 0.16);
    const h = 0.22 + dist * 0.07 + lane * 0.09;
    const c1 = pa.clone().lerp(pb, 0.28).add(side).addScaledVector(UP, h);
    const c2 = pa.clone().lerp(pb, 0.72).add(side).addScaledVector(UP, h);
    const curve = new THREE.CubicBezierCurve3(pa, c1, c2, pb);
    const geo = new THREE.TubeGeometry(curve, 48, 0.014 + (lane === 0 ? 0.004 : 0), 6, false);

    const progress = floatUniform(0);
    const opacity = floatUniform(0);
    const emphasis = floatUniform(1);
    const surge = floatUniform(-1);
    // per-filament numbers are uniforms (not baked constants): one shader program serves every filament
    const density = floatUniform(Math.max(1.5, dist * 0.9));
    const speed = floatUniform(0.35 + (lane % 3) * 0.07);
    const color = uniform(new THREE.Color(link.color));
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const s = uv().x;
    const draw = smoothstep(progress, progress.sub(0.05), s);
    const head = smoothstep(0.09, 0.0, progress.sub(s).abs()).mul(smoothstep(1.0, 0.96, progress));
    const packets = smoothstep(0.82, 1.0, fract(s.mul(density).sub(this.clock.mul(speed))));
    const ends = smoothstep(0.0, 0.06, s).mul(smoothstep(1.0, 0.94, s));
    const wave = smoothstep(0.14, 0.0, s.sub(surge).abs());
    // a slow breath so idle filaments feel alive rather than drawn on
    const breath = this.clock.mul(1.7).add(s.mul(5)).sin().mul(0.12).add(0.88);
    const glow = float(0.55).mul(breath).add(packets.mul(1.6)).add(head.mul(3.5)).add(wave.mul(4.5));
    mat.colorNode = color.mul(glow).mul(emphasis).mul(1.6);
    mat.opacityNode = max(draw, head)
      .mul(ends)
      .mul(opacity)
      .mul(this.globalLevel)
      .mul(float(0.55).add(packets.mul(0.45)).add(wave.mul(0.6)).clamp(0, 1));

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return { key, player, linkId: link.id, slots: [a, b], mesh, progress, opacity, emphasis, surge, tween: null };
  }

  private fadeOut(f: Filament): void {
    this.filaments.delete(f.key);
    f.tween?.kill();
    gsap.to(f.opacity, {
      value: 0,
      duration: 0.35,
      onComplete: () => {
        f.mesh.removeFromParent();
        f.mesh.geometry.dispose();
        f.mesh.material.dispose();
      },
    });
  }

  /** Brighten every filament touching (player, slot); null resets. */
  highlight(player: PlayerId | null, slot: number | null): void {
    for (const f of this.filaments.values()) {
      const on = player !== null && f.player === player && slot !== null && f.slots.includes(slot);
      gsap.to(f.emphasis, { value: on ? 2.2 : 1, duration: 0.2, overwrite: true });
    }
  }

  /** Global intensity (dimmed during the showdown so the duel reads). */
  setLevel(level: number, duration = 0.5): void {
    gsap.to(this.globalLevel, { value: level, duration, overwrite: true });
  }

  /** Pulse all filaments of a player (e.g. synergy bonus shown in the showdown). */
  flare(player: PlayerId, slot?: number): void {
    for (const f of this.filaments.values()) {
      if (f.player !== player || (slot !== undefined && !f.slots.includes(slot))) continue;
      gsap.fromTo(f.emphasis, { value: 3 }, { value: 1, duration: 0.8, ease: 'power2.out', overwrite: true });
      // energy runs towards the slab that is fighting (or outwards when the whole team flares)
      const towardsB = slot === undefined || f.slots[1] === slot;
      gsap.fromTo(
        f.surge,
        { value: towardsB ? -0.15 : 1.15 },
        { value: towardsB ? 1.15 : -0.15, duration: 0.55, ease: 'power1.inOut', overwrite: true },
      );
    }
  }

  clear(): void {
    // a quit mid-showdown may leave the filaments dimmed: back to full level
    gsap.killTweensOf(this.globalLevel);
    this.globalLevel.value = 1;
    for (const f of [...this.filaments.values()]) this.fadeOut(f);
    this.links[0].clear();
    this.links[1].clear();
  }

  update(_dt: number, t: number): void {
    this.clock.value = t;
  }
}
