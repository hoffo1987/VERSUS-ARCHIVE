import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { attribute, float, fract, max, mix, sin, smoothstep, step, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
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

/** Tag every vertex of `geo` with a constant `shell` float attribute (0 = core, 1 = sheath, 0.5 = socket). */
function tagShell(geo: THREE.BufferGeometry, shellValue: number, fixedS?: number): THREE.BufferGeometry {
  const count = geo.attributes.position!.count;
  const shell = new Float32Array(count).fill(shellValue);
  geo.setAttribute('shell', new THREE.BufferAttribute(shell, 1));
  if (fixedS !== undefined) {
    const uvs = geo.attributes.uv as THREE.BufferAttribute | undefined;
    if (uvs) {
      for (let i = 0; i < count; i++) uvs.setX(i, fixedS);
    } else {
      const uvArr = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) uvArr[i * 2] = fixedS;
      geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    }
  }
  return geo;
}

/** Build a small 3D faceted terminal socket + collar ring at an endpoint `at` oriented towards `dir`. */
function buildSocketGeometry(at: THREE.Vector3, dir: THREE.Vector3, sValue: number): THREE.BufferGeometry {
  // Indexed 6-faceted bipyramid crystal + flat collar ring
  const gem = new THREE.SphereGeometry(0.032, 6, 2);
  gem.scale(1, 0.55, 1);
  const ring = new THREE.TorusGeometry(0.044, 0.007, 6, 16);
  ring.rotateX(Math.PI / 2);
  const merged = mergeGeometries([gem, ring], false)!;
  gem.dispose();
  ring.dispose();
  const yaw = Math.atan2(dir.x, dir.z);
  merged.rotateY(yaw);
  merged.translate(at.x, at.y, at.z);
  return tagShell(merged, 0.5, sValue);
}

/**
 * "Sinergie d'Archivio" on the table: every active synergy becomes a chain of dual-shell luminous
 * conduits (white-hot inner core + helical energy sheath + 3D faceted rim terminal sockets) arcing
 * between the linked slabs, drawn on when the link forms, with energy packets travelling along them.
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
        f.tween = gsap
          .timeline({ delay })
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
    const h = 0.24 + dist * 0.075 + lane * 0.095;
    const c1 = pa.clone().lerp(pb, 0.28).add(side).addScaledVector(UP, h);
    const c2 = pa.clone().lerp(pb, 0.72).add(side).addScaledVector(UP, h);
    const curve = new THREE.CubicBezierCurve3(pa, c1, c2, pb);

    const coreR = 0.009 + (lane === 0 ? 0.0025 : 0);
    const sheathR = 0.026 + (lane === 0 ? 0.006 : 0);
    const coreGeo = tagShell(new THREE.TubeGeometry(curve, 56, coreR, 6, false), 0);
    const sheathGeo = tagShell(new THREE.TubeGeometry(curve, 56, sheathR, 8, false), 1);
    const sockA = buildSocketGeometry(pa, dir, 0.02);
    const sockB = buildSocketGeometry(pb, dir.clone().negate(), 0.98);
    const geo = mergeGeometries([coreGeo, sheathGeo, sockA, sockB], false)!;
    coreGeo.dispose();
    sheathGeo.dispose();
    sockA.dispose();
    sockB.dispose();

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
    const v = uv().y;
    const sh = attribute<'float'>('shell', 'float');
    const isCore = step(sh, 0.25);
    const isSheath = step(0.75, sh);
    const isSocket = float(1.0).sub(isCore).sub(isSheath).max(0.0);

    const draw = smoothstep(progress, progress.sub(0.05), s);
    const head = smoothstep(0.09, 0.0, progress.sub(s).abs()).mul(smoothstep(1.0, 0.96, progress));
    const packets = smoothstep(0.78, 1.0, fract(s.mul(density).sub(this.clock.mul(speed))));
    const ends = mix(smoothstep(0.0, 0.05, s).mul(smoothstep(1.0, 0.95, s)), float(1.0), isSocket);
    const wave = smoothstep(0.14, 0.0, s.sub(surge).abs());
    // Helical braided energy ribbons spiralling around the outer sheath
    const helix = sin(s.mul(26.0).add(v.mul(Math.PI * 4)).sub(this.clock.mul(3.4))).mul(0.5).add(0.5);
    const sheathMask = helix.pow(2.2).mul(0.55).add(0.16);
    const breath = this.clock.mul(1.7).add(s.mul(5)).sin().mul(0.12).add(0.88);
    const sockPulse = this.clock.mul(2.8).sin().mul(0.2).add(0.95);

    const baseGlow = float(0.6).mul(breath).add(packets.mul(1.75)).add(head.mul(3.8)).add(wave.mul(4.8));
    const hotWhite = vec3(1.0, 0.97, 0.92).mul(isCore.mul(0.55).add(packets.mul(0.45)).add(wave.mul(0.7)).add(isSocket.mul(0.35)));
    const shellGain = isCore.mul(1.25).add(isSheath.mul(sheathMask.mul(0.85))).add(isSocket.mul(sockPulse.mul(1.15)));

    mat.colorNode = color.mul(baseGlow).add(hotWhite).mul(shellGain).mul(emphasis).mul(1.55);
    mat.opacityNode = max(draw, head)
      .mul(ends)
      .mul(opacity)
      .mul(this.globalLevel)
      .mul(isCore.mul(0.92).add(isSheath.mul(0.42)).add(isSocket.mul(0.95)))
      .mul(float(0.58).add(packets.mul(0.42)).add(wave.mul(0.6)).clamp(0, 1));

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
