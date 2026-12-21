import * as THREE from 'three/webgpu';
import { RIM_TOP, W, H, slabRimPath } from '../../engine/slabParts';
import { spriteMat } from '../signatures/kit';
import type { EntranceContext } from '../types';
import type { Rim } from './score';
import { palette } from './bake';

type Finish = Rim['finish'];
const { clamp, lerp, euclideanModulo, smoothstep } = THREE.MathUtils;
const TRACK = 384;
const STRIP = 48;
const Z = RIM_TOP + 0.016;

// Sample the actual milled outline once. The artist marks refer to the middle of
// each side and the tips of the four corners, independent of the perimeter length.
function rail(rarity: EntranceContext['rarity']) {
  const edge = slabRimPath(rarity).getSpacedPoints(TRACK);
  edge.pop();
  edge.reverse();
  const stations = [[0, H], [W, H], [W, 0], [W, -H], [0, -H], [-W, -H], [-W, 0], [-W, H]] as const;
  const stops: number[] = [];
  for (const [x, y] of stations) {
    const target = new THREE.Vector2(x / 2, y / 2);
    let at = 0;
    for (let i = 1; i < TRACK; i++) {
      if (edge[i]!.distanceToSquared(target) < edge[at]!.distanceToSquared(target)) at = i;
    }
    if (at < (stops.at(-1) ?? 0)) at += TRACK;
    stops.push(at);
  }
  stops.push(stops[0]! + TRACK);
  const vectors = edge.map((_, i) => {
    const d = edge[(i + 1) % TRACK]!.clone().sub(edge[(i + TRACK - 1) % TRACK]!).normalize();
    return new THREE.Vector2(-d.y, d.x);
  });
  const locate = (mark: number) => {
    const m = euclideanModulo(mark, 8);
    const i = Math.floor(m);
    return lerp(stops[i]!, stops[i + 1]!, m - i) + TRACK * Math.floor(mark / 8);
  };
  return { edge, vectors, locate };
}

const rails = new Map<string, ReturnType<typeof rail>>();
const points = palette((style: Finish) => lens(style, true));
const strips = palette((style: Finish) => lens(style, false));

function rimTrack(rarity: EntranceContext['rarity']) {
  const cached = rails.get(rarity);
  if (cached) return cached;
  const track = rail(rarity);
  rails.set(rarity, track);
  return track;
}

/** Separate idle jobs so one slot never bakes every finish. */
export function* reflectionJobs() {
  for (const tier of ['epic', 'rare', 'common'] as const) {
    rimTrack(tier);
    yield;
  }
  for (const finish of ['spark', 'blade', 'silk', 'star', 'prism', 'ember', 'frost', 'pixel', 'ink'] as const) {
    yield* points.prime(finish);
    yield* strips.prime(finish);
  }
}

/** One shared strip and optical point-spread texture per finish. All colour
 * is supplied by the actual scene light. The black stroke uses alpha ink. */
function* lens(finish: Finish, point: boolean) {
  const w = 128, h = point ? 128 : 64;
  const rgba = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = (i + 0.5) / w;
    const x = u * 2 - 1, y = (j + 0.5) * 2 / h - 1;
    const d = Math.abs(y), r = Math.hypot(x, y);
    const z = 4 * (j * w + i);
    let a: number;
    if (point) {
      const axes = finish === 'frost' ? 3 : finish === 'prism' ? 4 : 2;
      const t = Math.atan2(y, x);
      const weight = finish === 'blade' ? 3 : finish === 'silk' ? 1.8 : 1;
      const cross = Math.abs(Math.sin(t * axes)) * weight;
      const glint = clamp(1 - r * (1 + cross * 19), 0, 1) ** 2;
      const halo = Math.exp(-r * 6.5);
      if (finish === 'pixel') a = Math.max(Math.abs(x), d) < 0.18 ? 1 : glint * 0.67;
      else if (finish === 'ink') a = Math.exp(-r * 9) * (1 + Math.cos(9 * t + 6 * r) * 0.45);
      else if (finish === 'ember') a = halo * 1.3 + glint * 0.19;
      else a = halo * 0.82 + glint * 0.93;
    } else {
      const turbulence = Math.sin(24 * u) * 0.083 + Math.cos(61 * u) * 0.069;
      const centre = finish === 'ember' || finish === 'ink' ? turbulence : 0;
      const thin = Math.abs(y - centre);
      const streak = Math.exp(-thin * 13.5);
      a = 0.4 * (1 - d) ** 2 + 0.74 * streak;
      if (finish === 'pixel') a *= Math.floor(19 * u) % 3 === 0 ? 0.17 : 1;
      if (finish === 'spark') a *= 0.79 + 0.21 * Math.cos(146 * u);
      if (finish === 'silk') a += 0.41 * Math.exp(-Math.abs(y - 2 * turbulence - 0.51) * 23);
      if (finish === 'blade') a = (y > 0 ? 0.3 : 0.81) * (1 - d) ** 4 + 0.63 * streak;
      if (finish === 'frost') a += (0.5 + 0.5 * Math.cos(104 * u)) * Math.exp(-d * 4);
      if (finish === 'ink') a = Math.min(1, a * 2.4);
      a *= u ** 0.92;
    }
    const prism = finish === 'prism';
    rgba[z] = prism ? 255 - 158 * Math.max(0, y * 3) ** 0.42 : 255;
    rgba[z + 1] = prism ? 255 - 103 * d : 255;
    rgba[z + 2] = prism ? 255 - 158 * Math.max(0, -y * 3) ** 0.42 : 255;
    rgba[z + 3] = 255 * clamp(a, 0, 1);
    if (i === w - 1 && (j + 1) % 8 === 0) yield;
  }
  const map = new THREE.DataTexture(rgba, w, h);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Light caught by a moving edge. The case itself never needs a new material or
 * children. Keeping both meshes in the effect scope makes a skip in mid-glint safe. */
export function reflect(ctx: EntranceContext, tl: gsap.core.Timeline, e: Rim, tint: THREE.Color) {
  const { fx, slab, sm, rarity } = ctx;
  const { edge, vectors, locate } = rimTrack(rarity);
  const { finish } = e;
  const ink = finish === 'ink';
  const power = e.power * (sm.rig.calm ? 0.48 : 1);
  const to = locate(e.to), from = sm.rig.calm ? lerp(to, locate(e.from), 0.19) : locate(e.from);
  const trail = Math.max(7, Math.min(117, Math.abs(to - from) * 0.91));
  const color = tint.clone().multiplyScalar(ink ? 0.59 : 2.8);
  const blend = ink ? 'alpha' : 'add';
  const root = fx.add(new THREE.Group());
  const line = spriteMat(ctx, strips.get(finish), { color, blend });
  const face = spriteMat(ctx, points.get(finish), {
    color: ink ? color : tint.clone().lerp(new THREE.Color(1, 1, 1), 0.39).multiplyScalar(4.6), blend,
  });
  line.forceSinglePass = face.forceSinglePass = true;
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, STRIP), line);
  const tip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), face);
  const positions = strip.geometry.getAttribute('position') as THREE.BufferAttribute;
  positions.setUsage(THREE.DynamicDrawUsage);
  strip.renderOrder = 33; tip.renderOrder = 34;
  strip.frustumCulled = false;
  root.add(strip, tip);
  root.visible = false;
  const t = e.at / 100, span = e.span / 100;
  const decay = finish === 'blade' || finish === 'spark' ? 0.16 : 0.26;
  const state = { time: 0 };
  const cw = Math.sign(to - from);
  const width = (finish === 'ink' ? 0.104 : finish === 'blade' ? 0.057 : 0.08) * Math.sqrt(power);
  const update = () => {
    const u = clamp(state.time / span, 0, 1);
    const fade = 1 - smoothstep(state.time, span, span + decay);
    const advance = finish === 'silk' || finish === 'prism' ? smoothstep(u, 0, 1) : u;
    const head = lerp(from, to, advance);
    const length = Math.min(Math.abs(head - from), trail * fade);
    for (let j = 0; j <= STRIP; j++) {
      const a = euclideanModulo(head - cw * length * (1 - j / STRIP), TRACK);
      const k = Math.floor(a), f = a - k, next = (k + 1) % TRACK;
      const x = lerp(edge[k]!.x, edge[next]!.x, f), y = lerp(edge[k]!.y, edge[next]!.y, f);
      const dx = width * lerp(vectors[k]!.x, vectors[next]!.x, f);
      const dy = width * lerp(vectors[k]!.y, vectors[next]!.y, f);
      positions.setXYZ(j, x + dx, y + dy, Z);
      positions.setXYZ(j + STRIP + 1, x - dx, y - dy, Z);
      if (j === STRIP) tip.position.set(x, y, Z + 0.007);
    }
    positions.needsUpdate = true;
    const intensity = power * fade * smoothstep(u, 0, 0.19);
    const catchLight = smoothstep(u, 0.56, 1);
    line.opacity = Math.min(1, intensity * 0.94);
    face.opacity = Math.min(1, intensity * (0.54 + 0.46 * catchLight));
    const radius = (0.44 + 0.43 * catchLight) * Math.sqrt(power) * (0.45 + 0.55 * fade);
    tip.scale.set(radius, radius * (finish === 'blade' ? 0.44 : 1), 1);
    tip.rotation.z = cw * (0.24 + 0.8 * u + 0.42 * (1 - fade));
  };
  // Sample after all pose tweens, including the first frame after a blink.
  const follow = fx.onUpdate(() => {
    root.visible = slab.group.visible && state.time > 0 && state.time < span + decay;
    if (!root.visible) return;
    root.position.copy(slab.group.position);
    root.quaternion.copy(slab.group.quaternion);
    root.scale.copy(slab.group.scale);
  });
  tl.to(state, { time: span + decay, duration: span + decay, ease: 'none', onUpdate: update,
    onComplete: () => { root.visible = false; follow(); } }, t);
}
