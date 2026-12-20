import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { attribute, float, fract, max, mix, normalWorld, sin, smoothstep, step, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { slotCenter, SLAB, tablePan, type PlayerId } from '../engine/layout';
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
  /** Rim points its two sockets occupy (see `RimSeat`), kept so later filaments never stack onto them. */
  seats: [RimSeat, RimSeat];
}

/**
 * Where a socket sits on a slab rim: `key` names the rim point a straight link would leave from (slot, edge
 * and position along it), `idx` the seat taken there (0 = that point, then ±1, ±2… spaced along the edge).
 */
interface RimSeat {
  key: string;
  idx: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const SLAB_TOP = SLAB.D + 0.018;

/**
 * Point on the rim of a flat slab (1 × 1.6 footprint) in direction `dir` (xz) from its centre, or from
 * `centre + off` when `off` (xz, inside the footprint) is given: parallel lanes leave the rim side by side.
 */
function rimPoint(center: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3, off?: THREE.Vector3): THREE.Vector3 {
  const hx = SLAB.W / 2 + 0.03;
  const hz = SLAB.H / 2 + 0.03;
  const ox = off?.x ?? 0;
  const oz = off?.z ?? 0;
  const tx = Math.abs(dir.x) > 1e-4 ? (Math.sign(dir.x) * hx - ox) / dir.x : Infinity;
  const tz = Math.abs(dir.z) > 1e-4 ? (Math.sign(dir.z) * hz - oz) / dir.z : Infinity;
  const t = Math.min(tx, tz);
  return out.set(center.x + ox + dir.x * t, SLAB_TOP, center.z + oz + dir.z * t);
}

const ALONG_X = new THREE.Vector3(1, 0, 0);
const ALONG_Z = new THREE.Vector3(0, 0, 1);
/** Spacing between sockets sharing one rim point. */
const SEAT_GAP = 0.095;
/** Seat index → signed step along the edge: 0, +1, −1, +2, −2… */
const seatStep = (idx: number): number => (idx % 2 === 1 ? 1 : -1) * Math.ceil(idx / 2);

/** The rim point a link from `slot` along `dir` leaves from (as a key) and the direction of that rim edge. */
function rimSeatBase(player: PlayerId, slot: number, dir: THREE.Vector3): { key: string; along: THREE.Vector3 } {
  const hx = SLAB.W / 2 + 0.03;
  const hz = SLAB.H / 2 + 0.03;
  const tx = Math.abs(dir.x) > 1e-4 ? hx / Math.abs(dir.x) : Infinity;
  const tz = Math.abs(dir.z) > 1e-4 ? hz / Math.abs(dir.z) : Infinity;
  const onX = tx <= tz; // leaves through a side edge (running along z)
  const t = Math.min(tx, tz);
  const pos = onX ? dir.z * t : dir.x * t;
  const edge = onX ? (dir.x > 0 ? 'x+' : 'x-') : dir.z > 0 ? 'z+' : 'z-';
  return { key: `${player}:${slot}:${edge}:${Math.round(pos * 20)}`, along: onX ? ALONG_Z : ALONG_X };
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
 * Tag every vertex of `geo` with a constant `shell` float attribute (0 = core, 1 = sheath, 0.5 = socket);
 * `fixedS` pins uv.x (the draw-on coordinate) so a socket lights up with its end of the filament.
 */
function tagShell(geo: THREE.BufferGeometry, shellValue: number, fixedS?: number): THREE.BufferGeometry {
  const count = geo.attributes.position!.count;
  geo.setAttribute('shell', new THREE.BufferAttribute(new Float32Array(count).fill(shellValue), 1));
  if (fixedS !== undefined) {
    const uvs = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) uvs.setX(i, fixedS);
  }
  return geo;
}

const _q = new THREE.Quaternion();

/**
 * Terminal socket where a conduit leaves a slab: a flattened hex stud seated on the rim (one facet turned
 * towards the link, `outward`) and a collar ring square to the conduit (`tangent`, pointing into the tube),
 * slid a little way up it.
 */
function buildSocketGeometry(at: THREE.Vector3, tangent: THREE.Vector3, outward: THREE.Vector3, sValue: number, scale: number): THREE.BufferGeometry {
  const gem = new THREE.SphereGeometry(0.032 * scale, 6, 2);
  gem.scale(1, 0.55, 1);
  gem.rotateY(Math.atan2(outward.x, outward.z));
  const ring = new THREE.TorusGeometry(0.044 * scale, 0.007 * scale, 6, 16);
  ring.rotateX(Math.PI / 2); // ring axis → +Y
  ring.applyQuaternion(_q.setFromUnitVectors(UP, tangent));
  const lift = 0.03 * scale;
  ring.translate(tangent.x * lift, tangent.y * lift, tangent.z * lift);
  const merged = mergeGeometries([gem, ring], false)!;
  gem.dispose();
  ring.dispose();
  merged.translate(at.x, at.y, at.z);
  return tagShell(merged, 0.5, sValue);
}

/** Helix pitch of the sheath, in radians per world unit of filament (same spacing on short and long links). */
const HELIX_RAD_PER_UNIT = 12;
/**
 * The core and sockets lean this far towards warm archive white (#FFF4E4): a filament glows like a lamp's wire, the
 * link colour lives in the sheath around it.
 */
const CORE_WARMTH = 0.42;
const WARM_WHITE = new THREE.Color('#FFF4E4');
/** Brass light the link colours are drawn towards (see archiveTone). */
const BRASS_LIGHT = new THREE.Color('#E8C893');

/**
 * A link's colour as the table shows it: its hue kept (the synergy stays recognisable, and the HUD's chip keeps the
 * full colour), its saturation taken down and a share of brass light mixed in, so a green or a pink glows as a
 * coloured lamp of the archive and not as a neon tube against vermilion, cobalt and brass.
 */
function archiveTone(hex: string): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, hsl.s * 0.58, THREE.MathUtils.clamp(hsl.l, 0.48, 0.6), THREE.SRGBColorSpace);
  return c.lerp(BRASS_LIGHT, 0.26);
}

/**
 * "Sinergie d'Archivio" on the table: every active synergy becomes a chain of dual-shell luminous
 * conduits (a hot inner core + a softly braided sheath in the link colour + a terminal socket where each
 * conduit leaves a slab) arcing between the linked slabs, drawn on when the link forms, with energy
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
    // rim seats already taken by the filaments that stay: a new socket never lands on one of them
    const taken = new Map<string, Set<number>>();
    const take = (key: string): number => {
      let used = taken.get(key);
      if (!used) taken.set(key, (used = new Set()));
      let idx = 0;
      while (used.has(idx)) idx++;
      used.add(idx);
      return idx;
    };
    for (const f of this.filaments.values()) {
      if (f.player !== player) continue;
      for (const seat of f.seats) {
        if (!taken.has(seat.key)) taken.set(seat.key, new Set());
        taken.get(seat.key)!.add(seat.idx);
      }
    }
    // add new
    let n = 0;
    const sounded = new Set<string>();
    for (const [key, w] of wanted) {
      if (this.filaments.has(key)) continue;
      const f = this.build(key, player, w.link, w.a, w.b, w.lane, take);
      this.filaments.set(key, f);
      const isFresh = fresh.some((l) => l.id === w.link.id);
      if (animate && isFresh) {
        const delay = 0.12 * n++;
        const { link, a, b } = w;
        // Follow the first filament of each new link. The glass note in the
        // recording lands at 710 ms, just as the far socket lights up at 500 ms.
        if (this.audio && !sounded.has(link.id) && sounded.size < 3) {
          const i = sounded.size;
          const rate = [1, 1.122, 1.335][i]!;
          sounded.add(link.id);
          this.audio.play('synergy_link', {
            volume: 0.72 - i * 0.12, rate, pitchJitter: 0.008, delay, offset: 0.71 - rate * 0.5,
            pan: tablePan(slotCenter(player, a).x), panEnd: tablePan(slotCenter(player, b).x),
          });
        }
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
    return fresh;
  }

  /** `seat` hands out a free seat index for a rim point (no seating: every socket on the plain rim point). */
  private build(
    key: string,
    player: PlayerId,
    link: SynergyLink,
    a: number,
    b: number,
    lane: number,
    seat: (key: string) => number = () => 0,
  ): Filament {
    const ca = slotCenter(player, a);
    const cb = slotCenter(player, b);
    const dir = cb.clone().sub(ca).setY(0).normalize();
    const back = dir.clone().negate();
    // links leaving a slab from the same rim point (parallel synergies on one pair, or links that run the
    // same way down a row) take side-by-side seats along the edge: additive sockets would stack otherwise
    const baseA = rimSeatBase(player, a, dir);
    const baseB = rimSeatBase(player, b, back);
    const seats: [RimSeat, RimSeat] = [
      { key: baseA.key, idx: seat(baseA.key) },
      { key: baseB.key, idx: seat(baseB.key) },
    ];
    const offA = baseA.along.clone().multiplyScalar(seatStep(seats[0].idx) * SEAT_GAP);
    const offB = baseB.along.clone().multiplyScalar(seatStep(seats[1].idx) * SEAT_GAP);
    const pa = rimPoint(ca, dir, new THREE.Vector3(), offA);
    const pb = rimPoint(cb, back, new THREE.Vector3(), offB);
    // the arc bows out further on the side it was seated (parallel lanes separate over their span)
    const side = offA.clone().add(offB).multiplyScalar(0.35);
    const dist = pa.distanceTo(pb);
    const h = 0.24 + dist * 0.075 + lane * 0.095;
    const c1 = pa.clone().lerp(pb, 0.28).add(side).addScaledVector(UP, h);
    const c2 = pa.clone().lerp(pb, 0.72).add(side).addScaledVector(UP, h);
    const curve = new THREE.CubicBezierCurve3(pa, c1, c2, pb);
    const len = curve.getLength();

    const main = lane === 0;
    const coreR = 0.009 + (main ? 0.0025 : 0);
    const sheathR = 0.026 + (main ? 0.006 : 0);
    const coreGeo = tagShell(new THREE.TubeGeometry(curve, 56, coreR, 6, false), 0);
    const sheathGeo = tagShell(new THREE.TubeGeometry(curve, 56, sheathR, 8, false), 1);
    // collars follow the conduit where it leaves each rim (tangents pointing into the tube)
    const sockA = buildSocketGeometry(pa, curve.getTangent(0, new THREE.Vector3()), dir, 0.02, main ? 1 : 0.82);
    const sockB = buildSocketGeometry(pb, curve.getTangent(1, new THREE.Vector3()).negate(), back, 0.98, main ? 1 : 0.82);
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
    const arcLen = floatUniform(len);
    const color = uniform(archiveTone(link.color));
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const s = uv().x;
    const v = uv().y;
    /** Distance along the filament in world units: the helix and the breath keep one spacing on every link. */
    const arc = s.mul(arcLen);
    const sh = attribute<'float'>('shell', 'float');
    const isCore = step(sh, 0.25);
    const isSheath = step(0.75, sh);
    const isSocket = float(1.0).sub(isCore).sub(isSheath).max(0.0);
    const warm = vec3(WARM_WHITE.r, WARM_WHITE.g, WARM_WHITE.b);

    const draw = smoothstep(progress, progress.sub(0.05), s);
    const head = smoothstep(0.09, 0.0, progress.sub(s).abs()).mul(smoothstep(1.0, 0.96, progress));
    const packets = smoothstep(0.78, 1.0, fract(s.mul(density).sub(this.clock.mul(speed))));
    const ends = mix(smoothstep(0.0, 0.05, s).mul(smoothstep(1.0, 0.95, s)), float(1.0), isSocket);
    const wave = smoothstep(0.14, 0.0, s.sub(surge).abs());
    // two strands braided around the sheath, a gentle modulation of the link colour (not a plasma spiral)
    const helix = sin(arc.mul(HELIX_RAD_PER_UNIT).add(v.mul(Math.PI * 4)).sub(this.clock.mul(3.4))).mul(0.5).add(0.5);
    const sheathMask = helix.pow(1.8).mul(0.45).add(0.55);
    // a slow breath so idle filaments feel alive rather than drawn on
    const breath = this.clock.mul(1.7).add(arc.mul(3.0)).sin().mul(0.12).add(0.88);
    const sockPulse = this.clock.mul(2.8).sin().mul(0.2).add(0.95);
    // the sockets are unlit: a fixed top-front light on their facets keeps them reading as solid studs
    const facet = normalWorld.dot(vec3(0.33, 0.85, 0.41)).mul(0.5).add(0.5);

    const baseGlow = float(0.6).mul(breath).add(packets.mul(1.6)).add(head.mul(3.6)).add(wave.mul(4.6));
    // the link colour carries every shell; only the core and sockets lean slightly warm. White heat is kept
    // for what moves (packets in the core, the draw-on head, the surge) so idle links stay colour-coded
    const tint = mix(color, warm, isCore.add(isSocket).mul(CORE_WARMTH));
    const hot = warm.mul(isCore.mul(packets).mul(0.4).add(head.mul(0.5)).add(wave.mul(0.55)));
    const shellGain = isCore
      .mul(1.1)
      .add(isSheath.mul(sheathMask))
      .add(isSocket.mul(sockPulse).mul(facet.mul(0.7).add(0.55)));

    mat.colorNode = tint.mul(baseGlow).add(hot).mul(shellGain).mul(emphasis).mul(1.15);
    mat.opacityNode = max(draw, head)
      .mul(ends)
      .mul(opacity)
      .mul(this.globalLevel)
      .mul(isCore.mul(0.9).add(isSheath.mul(0.48)).add(isSocket.mul(0.95)))
      .mul(float(0.6).add(packets.mul(0.4)).add(wave.mul(0.6)).clamp(0, 1));

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return { key, player, linkId: link.id, slots: [a, b], mesh, progress, opacity, emphasis, surge, tween: null, seats };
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
