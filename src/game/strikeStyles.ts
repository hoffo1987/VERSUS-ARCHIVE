import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { Slab, SlabSpec } from '../engine/SlabFactory';
import { SLAB, slotCenter, type PlayerId } from '../engine/layout';
import type { FxScope, VFXManager } from '../vfx/VFXManager';
import type { GlowMaterialHandle } from '../vfx/meshFx';
import { mixHex } from '../vfx/choreo';
import { canvasTex, glow, glowMat, ngonPts, poly, radial, solidMat, spriteMat, starPts, text, type Draw } from '../vfx/signatures/kit';
import { ARCHETYPES, getCharacter, type EntranceArchetype } from '../data/roster';
import { accentOffset } from '../config/sfxManifest';

/**
 * TABLE ACCENTS — the character's own flavour on the two table moments that used to look the same for everyone:
 *
 *  - `strikeAccent`: layered on the showdown blow (Showdown.clash, impact beat), styled by the WINNER's entrance
 *    archetype and colours; a mythic winner adds a kintsugi-gold layer and a second shockwave. Scales with the
 *    clash level (0 ordinary · 1 deciding blow · 2 sudden death).
 *  - `landingAccent`: a small flourish when a drafted slab lands in its slot (MatchDirector.placeCurrent).
 *
 * Visual only: no state, no awaits, no timing changes. Everything goes through an FxScope (meshes, materials,
 * textures, tweens, per-frame hooks are dropped with it); lights only through the pool (`fx.light`, self-decaying).
 * Materials come from the signature kit (shared programs warmed at boot), so nothing compiles mid-match.
 */

const TAU = Math.PI * 2;
const GOLD = '#E6B84C';
const RGB = ['#FF2A4F', '#2BFF88', '#2F7BFF'] as const;
const STEEL = ['#FFFFFF', '#E4ECF4', '#A9B7C6'] as const;
const ROCK = ['#2A2724', '#4A4540', '#6E675D', '#8B8275'] as const;
const DUST = ['#8E877B', '#6E675D', '#A39A8C'] as const;
const SERVO = ['#FFFFFF', '#FFD27A', '#FF9A3A'] as const;
const UP = new THREE.Vector3(0, 1, 0);
/** Strike scale per clash level: an ordinary category, the deciding blow, the sudden death. */
const LK = [1, 1.3, 1.65] as const;

const rr = (a: number, b: number): number => a + Math.random() * (b - a);
function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)] as T;
}

/* ── character lookups ────────────────────────────────────────────────── */

/** Entrance archetype of the character on a slab (the spec usually carries it; else the roster). */
export function archetypeOf(slab: Slab): EntranceArchetype {
  const own = (slab.spec.vfx as SlabSpec['vfx'] & { archetype?: string }).archetype;
  if (own && (ARCHETYPES as readonly string[]).includes(own)) return own as EntranceArchetype;
  return getCharacter(slab.spec.id)?.vfx.archetype ?? 'impact';
}

interface Pal {
  p: string;
  s: string;
  /** primary lifted toward white. */
  light: string;
  /** primary pushed near white. */
  hot: string;
  /** primary pushed toward black (inks, smoke). */
  dark: string;
}

function paletteOf(slab: Slab): Pal {
  const p = slab.spec.vfx.primaryColor;
  const s = slab.spec.vfx.secondaryColor;
  return { p, s, light: mixHex(p, '#FFFFFF', 0.45), hot: mixHex(p, '#FFFFFF', 0.78), dark: mixHex(p, '#05040A', 0.72) };
}

/* ── camera-plane helpers ─────────────────────────────────────────────── */

interface Basis {
  right: THREE.Vector3;
  up: THREE.Vector3;
  cam: THREE.Vector3;
}

function basisOf(fx: FxScope): Basis {
  const cam = fx.camera;
  cam.updateMatrixWorld();
  return {
    right: new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize(),
    up: new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize(),
    cam: new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld),
  };
}

/** `v` moved `d` toward the camera (drawn in front of the slab faces instead of being cut by them). */
function pull(b: Basis, v: THREE.Vector3, d: number): THREE.Vector3 {
  return v.clone().add(b.cam.clone().sub(v).normalize().multiplyScalar(d));
}

/** Unit vector in the screen plane at `angle` (0 = screen right, counter-clockwise). */
function sdir(b: Basis, angle: number): THREE.Vector3 {
  return b.right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(b.up, Math.sin(angle));
}

/* ── tiny scene helpers (all owned by the scope) ──────────────────────── */

interface Card {
  obj: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicNodeMaterial;
}

/** Keep `obj` square to the camera every frame until it leaves the scene. */
function face(fx: FxScope, obj: THREE.Object3D): void {
  obj.quaternion.copy(fx.camera.quaternion);
  const un = fx.onUpdate(() => {
    if (!obj.parent) return un();
    obj.quaternion.copy(fx.camera.quaternion);
  });
}

/** A canvas-drawn plane: billboarded (tilted by `angle` in the screen plane) or laid flat on the table. */
function card(
  fx: FxScope,
  src: Draw | THREE.Texture,
  o: {
    w: number;
    at: THREE.Vector3;
    aspect?: number;
    px?: number;
    blend?: 'add' | 'alpha';
    color?: THREE.ColorRepresentation;
    opacity?: number;
    angle?: number;
    floor?: boolean;
    order?: number;
  },
): Card {
  const aspect = o.aspect ?? 1;
  const tex = typeof src === 'function' ? canvasTex({ fx }, src, o.px ?? 256, aspect) : src;
  const mat = spriteMat({ fx }, tex, { blend: o.blend, color: o.color, opacity: o.opacity ?? 1 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.w * aspect), mat);
  mesh.renderOrder = o.order ?? 30;
  mesh.frustumCulled = false;
  mesh.rotation.z = o.angle ?? 0;
  const obj = fx.add(new THREE.Group());
  obj.add(mesh);
  obj.position.copy(o.at);
  if (o.floor) obj.rotation.set(-Math.PI / 2, 0, 0);
  else face(fx, obj);
  return { obj, mesh, mat };
}

/** A mesh with an emissive kit material (rings, orbs, spikes, bars). */
function glowMesh(
  fx: FxScope,
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  o: { at: THREE.Vector3; intensity?: number; opacity?: number; fresnel?: boolean; order?: number },
): { mesh: THREE.Mesh; h: GlowMaterialHandle } {
  const h = glowMat({ fx }, color, { intensity: o.intensity, opacity: o.opacity, fresnel: o.fresnel });
  const mesh = fx.add(new THREE.Mesh(geo, h.material));
  mesh.position.copy(o.at);
  mesh.renderOrder = o.order ?? 27;
  mesh.frustumCulled = false;
  return { mesh, h };
}

/** Fade `fades` to zero from `t` over `dur`, then take `obj` out of the scene. */
function vanish(
  fx: FxScope,
  tl: gsap.core.Timeline,
  obj: THREE.Object3D,
  t: number,
  dur: number,
  ...fades: (THREE.Material | { value: number })[]
): void {
  for (const f of fades) {
    if (f instanceof THREE.Material) tl.to(f, { opacity: 0, duration: dur, ease: 'power1.in' }, t);
    else tl.to(f, { value: 0, duration: dur, ease: 'power1.in' }, t);
  }
  tl.call(() => fx.remove(obj), [], t + dur + 0.02);
}

/* ═══════════════════════════════════════════════════════════════════════
   STRIKE ACCENTS (showdown blow)
   ═══════════════════════════════════════════════════════════════════════ */

interface Hit {
  fx: FxScope;
  /** Accent timeline, starts at the impact (slowed by hit-stop with the clash). */
  tl: gsap.core.Timeline;
  w: Slab;
  l: Slab;
  b: Basis;
  /** Contact point. */
  at: THREE.Vector3;
  /** Contact pulled toward the camera (draws over both slabs). */
  front: THREE.Vector3;
  /** Loser centre at the impact (it is thrown away right after: see `ride` / `onLoser`). */
  lc: THREE.Vector3;
  /** Loser centre pulled toward the camera. */
  lf: THREE.Vector3;
  /** Winner centre at the impact. */
  wc: THREE.Vector3;
  /** From the contact toward the camera. */
  toCam: THREE.Vector3;
  /** World direction of the charge. */
  fwd: THREE.Vector3;
  /** Screen angle of the charge. */
  ang: number;
  sign: 1 | -1;
  level: 0 | 1 | 2;
  k: number;
  n: (count: number) => number;
  c: Pal;
}

const _disp = new THREE.Vector3();

/** `v` (an impact-time point on the loser) moved by how far the loser has been thrown since. */
function onLoser(h: Hit, v: THREE.Vector3): THREE.Vector3 {
  return v.add(h.l.body.getWorldPosition(_disp).sub(h.lc));
}

/** Pin `obj` to the loser from now on: it travels with the knockback. */
function ride(h: Hit, obj: THREE.Object3D): void {
  const tmp = new THREE.Vector3();
  const p0 = obj.position.clone().sub(h.l.body.getWorldPosition(tmp).sub(h.lc));
  const un = h.fx.onUpdate(() => {
    if (!obj.parent) return un();
    obj.position.copy(p0).add(h.l.body.getWorldPosition(tmp)).sub(h.lc);
  });
}

/** A quiet flavour layer of the winner's archetype sound under the clash hit. */
function hitSfx(h: Hit, key: string, volume: number, rate: number, delay = 0): void {
  h.fx.sfx(key, { volume, rate, delay, offset: accentOffset(key), pan: h.lc.x > 0 ? 0.35 : -0.35, duration: 0.85 });
}

/**
 * The winner's signature on the blow, layered over the generic impact (call it at the impact beat of the clash).
 * ~0.6 s, all through `fx` (the clash scope); adds no awaits and moves neither slab.
 */
export function strikeAccent(fx: FxScope, winner: Slab, loser: Slab, contact: THREE.Vector3, sign: 1 | -1, level: 0 | 1 | 2): void {
  if (fx.isDisposed) return;
  const b = basisOf(fx);
  const tl = fx.timeline();
  // the accent freezes with the clash on hit-stop (same clock as the particles), then runs free
  const unSlow = fx.vfx.registerSlowable(tl);
  fx.onDispose(unSlow);
  const k = LK[level];
  const lc = loser.body.getWorldPosition(new THREE.Vector3());
  const fwd = new THREE.Vector3(sign, 0, 0);
  const h: Hit = {
    fx,
    tl,
    w: winner,
    l: loser,
    b,
    at: contact.clone(),
    front: pull(b, contact, 0.45),
    lc,
    lf: pull(b, lc, 0.4),
    wc: winner.body.getWorldPosition(new THREE.Vector3()),
    toCam: b.cam.clone().sub(contact).normalize(),
    fwd,
    ang: Math.atan2(fwd.dot(b.up), fwd.dot(b.right)),
    sign,
    level,
    k,
    n: (count) => Math.max(1, Math.round(count * k)),
    c: paletteOf(winner),
  };
  STRIKES[archetypeOf(winner)](h);
  if (winner.spec.rarity === 'mythic') kintsugiLayer(h);
  tl.call(unSlow, [], 1.2);
}

/* ── slash: a clean cut through the loser + steel sparks ── */
function slashStrike(h: Hit): void {
  const { fx, tl, b, sign, c, level } = h;
  const len = 2.2 + 0.35 * level;
  // the cut lands a beat after the blow (iai): one steep diagonal, a second / crossing one on the heavy blows
  const cuts = level === 2 ? [sign * 1.12, -sign * 0.4] : level === 1 ? [sign * 1.12, sign * 0.86] : [sign * 1.12];
  cuts.forEach((a, i) => {
    const t = 0.06 + i * 0.09;
    ride(h, fx.slash(h.lf, { angle: a, length: len, width: 0.024, color: '#F6FAFF', duration: 0.3, intensity: 4.6, delay: t }).object);
    ride(h, fx.slash(h.lf, { angle: a, length: len * 0.9, width: 0.07, color: c.p, duration: 0.38, intensity: 2.2, delay: t + 0.025 }).object);
    // steel shed along the edge as the blade runs through (the slash head travels along +dir)
    const dir = sdir(b, a);
    const nrm = sdir(b, a + Math.PI / 2);
    for (let j = 0; j < 5; j++) {
      const u = (j / 4 - 0.5) * len * 0.75;
      const side = j % 2 ? 1 : -1;
      tl.call(() => {
        fx.burst({
          count: h.n(5),
          at: onLoser(h, h.lf.clone().addScaledVector(dir, u)),
          velocity: { dir: nrm.clone().multiplyScalar(side).addScaledVector(dir, 0.7), cone: 0.55, speed: [1.8, 4.8] },
          life: [0.14, 0.34],
          size: [0.014, 0.03],
          color: [...STEEL, c.light],
          gravity: 7,
          shape: 'spark',
          stretch: 4.5,
          hot: 0.7,
          intensity: [2, 3],
        });
      }, [], t + 0.03 + j * 0.022);
    }
    // a glint where the blade leaves the glass
    tl.call(() => {
      fx.burst({ count: 1, at: onLoser(h, h.lf.clone().addScaledVector(dir, len * 0.4)), life: 0.22, size: 0.34, endScale: 0.1, color: '#FFFFFF', shape: 'star', intensity: 4, spin: 4 });
    }, [], t + 0.14);
  });
  hitSfx(h, 'vfx_slash', 0.3, 1.25, 0.05);
}

/* ── impact: the table cracks where the loser is thrown + debris ── */
function impactStrike(h: Hit): void {
  const { fx, sign, k, c } = h;
  // above the travertine inlay (0.045) so the fissure is never buried under the panel
  const g = new THREE.Vector3(h.lc.x + sign * 0.6, 0.055, h.lc.z + 0.25);
  fx.crack(g, { color: c.p, radius: 0.95 * k, duration: 1.1, intensity: 4.2, scale: 3.4, delay: 0.04 });
  fx.shockwave([g.x, 0.065, g.z], { color: '#CFC7B8', radius: 2.0 * k, duration: 0.55, facing: 'y', intensity: 0.9, thickness: 0.14, delay: 0.04 });
  // rock knocked off the contact, flying with the blow
  fx.burst({
    count: h.n(24),
    at: h.at,
    spread: 0.12,
    velocity: { dir: [sign, 0.65, 0.3], cone: 0.85, speed: [2, 5.5] },
    life: [0.6, 1.0],
    size: [0.035, 0.09],
    endScale: 0.8,
    color: ROCK,
    gravity: 11,
    drag: 0.4,
    shape: 'shard',
    spin: [-12, 12],
    blend: 'alpha',
    intensity: [0.85, 1],
  });
  // the ground answers: chips hop out of the fissure, dust rolls, hot flecks in the winner's colour
  fx.burst({
    count: h.n(16),
    at: [g.x, 0.08, g.z],
    ring: { radius: [0.1, 0.6 * k] },
    velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.6, 3.6] },
    life: [0.5, 0.85],
    size: [0.03, 0.07],
    endScale: 0.8,
    color: ROCK,
    gravity: 10,
    shape: 'shard',
    spin: [-10, 10],
    blend: 'alpha',
    intensity: [0.85, 1],
    delay: 0.05,
  });
  fx.burst({
    count: h.n(14),
    at: [g.x, 0.14, g.z],
    ring: { radius: [0.3, 0.8] },
    velocity: { dir: [0, 1, 0], speed: [0.2, 0.6], radial: [1, 2.4] },
    life: [0.7, 1.1],
    size: [0.32, 0.55],
    endScale: 2.4,
    color: DUST,
    drag: 3,
    shape: 'smoke',
    blend: 'alpha',
    intensity: [0.2, 0.32],
    delay: 0.05,
  });
  fx.burst({
    count: h.n(12),
    at: [g.x, 0.07, g.z],
    ring: { radius: [0.1, 0.5] },
    velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1.5, 3] },
    life: [0.3, 0.6],
    size: [0.015, 0.03],
    color: [c.p, c.hot],
    gravity: 6,
    shape: 'ember',
    intensity: [2, 3],
    delay: 0.06,
  });
  fx.shake(0.06 * k);
  hitSfx(h, 'vfx_impact', 0.32, 0.88, 0.03);
}

/* ── glitch: the loser's frame tears into RGB channels + pixel-block scatter ── */
function glitchStrike(h: Hit): void {
  const { fx, tl, b, sign, k, c, level } = h;
  // chromatic split: a red and a blue echo of the loser stay behind and stutter sideways (a dropped frame)
  [RGB[0], RGB[2]].forEach((col, i) => {
    const g = fx.ghost(h.l, { color: col, opacity: 0.55, intensity: 1.5, portrait: 0.55 });
    const o = g.object;
    const s = i === 0 ? -1 : 1;
    const base = o.position.clone();
    for (let j = 0; j < 6; j++) {
      tl.call(() => {
        o.position.copy(base).addScaledVector(b.right, s * rr(0.05, 0.17) * k).addScaledVector(b.up, rr(-0.03, 0.03));
      }, [], 0.02 + j * 0.055);
    }
    tl.to(g.opacity, { value: 0, duration: 0.18, ease: 'steps(3)' }, 0.3);
    tl.call(() => g.dispose(), [], 0.5);
  });
  // datamosh bars blinking over the loser, jumping along the blow
  const grp = fx.add(new THREE.Group());
  grp.position.copy(h.lf);
  face(fx, grp);
  ride(h, grp);
  const ms = [...RGB, '#FFFFFF'].map((col) => glowMat({ fx }, col, { intensity: 2.4, opacity: 0.85 }));
  const bars = 7 + level * 3;
  for (let i = 0; i < bars; i++) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(rr(0.2, 0.2 + 0.8 * k), rr(0.02, 0.07)), ms[i % ms.length]!.material);
    bar.renderOrder = 31;
    bar.frustumCulled = false;
    bar.visible = false;
    bar.position.set(rr(-0.65, 0.65), rr(-0.8, 0.8), 0.002 * i);
    grp.add(bar);
    // an even number of toggles: every bar blinks and ends hidden
    for (let j = 0; j < 4; j++) {
      tl.call(() => {
        bar.visible = !bar.visible;
        bar.position.x = rr(-0.65, 0.65) + sign * 0.18;
      }, [], rr(0, 0.36));
    }
  }
  vanish(fx, tl, grp, 0.4, 0.1, ...ms.map((m) => m.opacity));
  // pixel blocks: torn off the contact and smeared along the blow
  fx.burst({
    count: h.n(40),
    at: pull(b, h.lc, 0.2),
    spread: [0.6, 0.85, 0.1],
    velocity: { dir: [sign, 0, 0], cone: 0.5, speed: [0.5, 3] },
    life: [0.18, 0.45],
    size: [0.03, 0.09],
    endScale: 1,
    color: [...RGB, c.p, '#FFFFFF'],
    drag: 4,
    shape: 'square',
    intensity: [2, 3.2],
    delay: [0, 0.12],
  });
  fx.burst({
    count: h.n(16),
    at: h.front,
    spread: 0.1,
    velocity: { dir: [sign, 0.2, 0.3], cone: 0.9, speed: [2.5, 5.5] },
    life: [0.12, 0.3],
    size: [0.05, 0.12],
    endScale: 1,
    color: [...RGB],
    drag: 5,
    shape: 'square',
    intensity: [2.4, 3.4],
  });
  hitSfx(h, 'vfx_glitch', 0.3, 1.1, 0.02);
}

/* ── flame: a fireball puff burns off the contact + embers ── */
function flameStrike(h: Hit): void {
  const { fx, tl, b, sign, k, c } = h;
  const at = pull(b, h.at, 0.25);
  // a white-hot core inside a flame shell: swells out of the contact, rises and burns down to a dark red
  const core = glowMesh(fx, new THREE.SphereGeometry(1, 20, 14), '#FFF1C9', { at, intensity: 3.2, opacity: 0.9, order: 28 });
  const shell = glowMesh(fx, new THREE.SphereGeometry(1, 24, 16), mixHex(c.p, '#FF7A1A', 0.45), { at, intensity: 2.6, opacity: 1, fresnel: true });
  core.mesh.scale.setScalar(0.05);
  shell.mesh.scale.setScalar(0.08);
  const sc = 0.5 * k;
  tl.to(core.mesh.scale, { x: sc * 0.55, y: sc * 0.55, z: sc * 0.55, duration: 0.12, ease: 'expo.out' }, 0);
  tl.to(shell.mesh.scale, { x: sc, y: sc, z: sc, duration: 0.16, ease: 'expo.out' }, 0);
  tl.to(shell.mesh.scale, { x: sc * 1.45, y: sc * 1.6, z: sc * 1.45, duration: 0.4, ease: 'power1.out' }, 0.16);
  tl.to(shell.mesh.position, { y: at.y + 0.28, duration: 0.5, ease: 'power1.out' }, 0.1);
  const burnt = new THREE.Color('#7A1E08');
  tl.to(shell.h.color.value, { r: burnt.r, g: burnt.g, b: burnt.b, duration: 0.4, ease: 'power1.in' }, 0.12);
  vanish(fx, tl, core.mesh, 0.1, 0.18, core.h.opacity);
  vanish(fx, tl, shell.mesh, 0.22, 0.32, shell.h.opacity);
  // flame licks thrown with the blow
  fx.burst({
    count: h.n(18),
    at,
    spread: 0.15,
    velocity: { dir: [sign * 0.6, 1, 0.2], cone: 0.8, speed: [1, 2.6] },
    life: [0.3, 0.55],
    size: [0.2, 0.36],
    endScale: 1.8,
    color: [c.p, '#FF8A2A', '#FFC46B'],
    gravity: -2.5,
    drag: 2,
    shape: 'smoke',
    intensity: [0.9, 1.5],
  });
  // soot rolling up after the flash
  fx.burst({
    count: h.n(10),
    at,
    spread: 0.2,
    velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.8] },
    life: [0.8, 1.2],
    size: [0.3, 0.5],
    endScale: 2.5,
    color: ['#2A2420', '#4A3F36'],
    gravity: -1,
    drag: 1.5,
    shape: 'smoke',
    blend: 'alpha',
    intensity: [0.18, 0.3],
    delay: 0.12,
  });
  fx.burst({
    count: h.n(26),
    at,
    spread: 0.2,
    velocity: { dir: [sign * 0.5, 1, 0.2], cone: 0.9, speed: [1.5, 4] },
    life: [0.6, 1.1],
    size: [0.015, 0.035],
    color: ['#FFB347', '#FF6A1F', c.p, '#FFE7A8'],
    gravity: -0.8,
    drag: 1.2,
    shape: 'ember',
    hot: 0.6,
    intensity: [1.8, 2.8],
  });
  fx.light(at, { color: '#FF8A3A', intensity: 16 * k, duration: 0.5, distance: 6 });
  hitSfx(h, 'vfx_flame', 0.32, 1.05, 0.02);
}

/* ── frost: ice spikes bloom from the contact + shards + frost ring ── */
function frostStrike(h: Hit): void {
  const { fx, tl, b, sign, k, c, level } = h;
  const ice = glowMat({ fx }, '#D6F3FF', { intensity: 2.3, opacity: 0.95, fresnel: true });
  const grp = fx.add(new THREE.Group());
  grp.position.copy(h.at).addScaledVector(h.toCam, 0.12);
  const spikes = 6 + level * 2;
  for (let i = 0; i < spikes; i++) {
    const geo = new THREE.ConeGeometry(rr(0.04, 0.075), 1, 5);
    geo.translate(0, 0.5, 0); // base at the contact, tip outwards
    const m = new THREE.Mesh(geo, ice.material);
    m.renderOrder = 27;
    m.frustumCulled = false;
    // a crystal flower opening toward the viewer, leaning into the blow
    const d = h.toCam.clone().multiplyScalar(0.55).addScaledVector(b.right, rr(-1, 1)).addScaledVector(b.up, rr(-0.9, 1)).addScaledVector(h.fwd, 0.3);
    m.quaternion.setFromUnitVectors(UP, d.normalize());
    m.scale.set(1, 0.001, 1);
    grp.add(m);
    tl.to(m.scale, { y: rr(0.35, 0.8) * k, duration: 0.09, ease: 'back.out(2)' }, 0.01 + i * 0.012);
  }
  vanish(fx, tl, grp, 0.3, 0.25, ice.opacity);
  fx.burst({
    count: h.n(30),
    at: h.at,
    spread: 0.08,
    velocity: { dir: [sign, 0.4, 0.3], cone: 1.0, speed: [2, 6] },
    life: [0.5, 0.9],
    size: [0.04, 0.1],
    endScale: 0.7,
    color: ['#E8F8FF', '#BFE9FF', c.light, '#FFFFFF'],
    gravity: 8,
    drag: 0.6,
    shape: 'shard',
    solid: 'glass',
    spin: [-16, 16],
    intensity: [1.4, 2.2],
  });
  fx.shockwave(h.front, { color: '#DFF6FF', radius: 1.3 * k, duration: 0.5, facing: 'camera', intensity: 2, thickness: 0.05 });
  fx.shockwave([h.lc.x, 0.06, h.lc.z], { color: '#BFE9FF', radius: 1.4 * k, duration: 0.7, facing: 'y', intensity: 1.1, thickness: 0.12, ease: 'expo.out' });
  // frozen breath hanging where the hit landed
  fx.burst({
    count: h.n(10),
    at: h.at,
    spread: 0.1,
    velocity: { radial: [0.4, 1] },
    life: [0.6, 1],
    size: [0.25, 0.45],
    endScale: 2,
    color: ['#E6F4FF', '#BCD3E6'],
    drag: 2.5,
    shape: 'smoke',
    blend: 'alpha',
    intensity: [0.15, 0.26],
  });
  hitSfx(h, 'vfx_frost', 0.4, 1.15, 0.02);
}

/* ── shadow: ink tendrils burst out of the blow ── */
function shadowStrike(h: Hit): void {
  const { fx, tl, sign, c } = h;
  const ink = card(fx, inkTendrils('#07060B', c.p, 9 + h.level * 2), {
    w: 2.3 * (1 + 0.18 * h.level),
    at: h.front,
    blend: 'alpha',
    px: 512,
    angle: Math.random() * TAU,
    order: 32,
  });
  ink.obj.scale.setScalar(0.3);
  tl.to(ink.obj.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'expo.out' }, 0);
  tl.to(ink.mesh.rotation, { z: ink.mesh.rotation.z + sign * 0.35, duration: 0.6, ease: 'power2.out' }, 0);
  tl.to(ink.obj.scale, { x: 1.12, y: 1.12, z: 1.12, duration: 0.4, ease: 'power1.out' }, 0.2);
  vanish(fx, tl, ink.obj, 0.28, 0.3, ink.mat);
  fx.burst({
    count: h.n(22),
    at: h.at,
    spread: 0.1,
    velocity: { radial: [1.5, 3.5] },
    life: [0.5, 0.9],
    size: [0.2, 0.4],
    endScale: 2.2,
    color: ['#07060A', c.dark, '#140F1C'],
    drag: 4,
    shape: 'smoke',
    blend: 'alpha',
    intensity: [0.4, 0.6],
  });
  // ink droplets slung with the blow
  fx.burst({
    count: h.n(20),
    at: h.at,
    velocity: { dir: [sign, 0.5, 0.3], cone: 1.1, speed: [2, 5] },
    life: [0.4, 0.8],
    size: [0.025, 0.05],
    endScale: 0.8,
    color: ['#07060A', c.dark],
    gravity: 9,
    shape: 'dot',
    blend: 'alpha',
    intensity: 0.85,
  });
  // the winner's colour bleeding through the dark
  fx.burst({
    count: h.n(12),
    at: h.front,
    spread: 0.3,
    velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.4, 1.4] },
    life: [0.4, 0.8],
    size: [0.016, 0.034],
    color: [c.p, c.light],
    gravity: -0.6,
    shape: 'dot',
    intensity: [1.8, 2.6],
    delay: 0.08,
  });
  hitSfx(h, 'vfx_shadow', 0.35, 1.1, 0.02);
}

/* ── cosmic: star burst + a mini nova ── */
function cosmicStrike(h: Hit): void {
  const { fx, tl, k, c } = h;
  const at = h.front;
  // nova: a white core blinks, a shell in the secondary colour swells out and thins away
  const core = glowMesh(fx, new THREE.SphereGeometry(1, 20, 14), '#FFFFFF', { at, intensity: 3.5, opacity: 1, order: 28 });
  const shell = glowMesh(fx, new THREE.SphereGeometry(1, 28, 18), c.s, { at, intensity: 2.6, opacity: 1, fresnel: true });
  core.mesh.scale.setScalar(0.05);
  shell.mesh.scale.setScalar(0.05);
  tl.to(core.mesh.scale, { x: 0.3 * k, y: 0.3 * k, z: 0.3 * k, duration: 0.08, ease: 'expo.out' }, 0);
  tl.to(shell.mesh.scale, { x: 0.85 * k, y: 0.85 * k, z: 0.85 * k, duration: 0.4, ease: 'power2.out' }, 0);
  vanish(fx, tl, core.mesh, 0.06, 0.12, core.h.opacity);
  vanish(fx, tl, shell.mesh, 0.1, 0.34, shell.h.opacity);
  // a four-pointed glint turning over the contact
  const gl = card(fx, glintDraw(c.light), { w: 1.4 * (1 + 0.15 * h.level), at, blend: 'add', order: 34 });
  gl.obj.scale.setScalar(0.05);
  tl.to(gl.obj.scale, { x: 1, y: 1, z: 1, duration: 0.08, ease: 'back.out(2.5)' }, 0.02);
  tl.to(gl.mesh.rotation, { z: 0.7, duration: 0.5, ease: 'power2.out' }, 0);
  tl.to(gl.obj.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.3, ease: 'power2.in' }, 0.16);
  vanish(fx, tl, gl.obj, 0.4, 0.06, gl.mat);
  // nova rings: one square to the camera, one tilted like a planet's
  fx.shockwave(at, { color: c.light, radius: 1.8 * k, duration: 0.5, facing: 'camera', intensity: 2.6, thickness: 0.04, delay: 0.04 });
  fx.shockwave(at, { color: c.s, radius: 1.4 * k, duration: 0.55, facing: new THREE.Vector3(0.25, 1, 0.35), intensity: 2, thickness: 0.05, delay: 0.06 });
  fx.burst({
    count: h.n(28),
    at,
    velocity: { cone: Math.PI, speed: [1.5, 4.5] },
    life: [0.4, 0.8],
    size: [0.04, 0.1],
    endScale: 0.3,
    color: ['#FFFFFF', c.light, c.s],
    drag: 2.5,
    shape: 'star',
    spin: [-6, 6],
    intensity: [2.2, 3.4],
  });
  // motes caught in the nova's swirl
  fx.burst({
    count: h.n(24),
    at,
    ring: { radius: [0.4, 0.9], axis: 'z' },
    velocity: { swirl: [1.5, 3], radial: [0.3, 0.8] },
    life: [0.5, 0.9],
    size: [0.014, 0.03],
    color: [c.s, '#FFFFFF', c.p],
    drag: 1.5,
    shape: 'dot',
    intensity: [2, 3],
    delay: 0.04,
  });
  fx.light(at, { color: c.s, intensity: 14 * k, duration: 0.5, distance: 7 });
  hitSfx(h, 'vfx_cosmic', 0.3, 1.2, 0.03);
}

/* ── lightning: a forked bolt drives into the loser, which keeps crackling ── */
function lightningStrike(h: Hit): void {
  const { fx, sign, k, c, level } = h;
  const w = 0.022 * (1 + 0.2 * level);
  fx.bolt([h.wc.x - sign * 0.4, h.lc.y + 2.4, h.lc.z - 0.5], h.lc, { color: c.light, branches: 2 + level, jitter: 0.13, duration: 0.3, width: w, intensity: 6.5 });
  fx.bolt(h.wc, h.lc, { color: '#FFFFFF', branches: 1, jitter: 0.18, duration: 0.22, width: w * 0.7, intensity: 5, delay: 0.05 });
  if (level >= 1) fx.bolt([h.lc.x + sign * 0.7, h.lc.y + 2.6, h.lc.z - 0.3], h.lc, { color: c.s, branches: 2, jitter: 0.14, duration: 0.26, width: w, intensity: 6, delay: 0.11 });
  if (level === 2) fx.bolt(h.lc, [h.lc.x + sign * 0.9, 0.07, h.lc.z + 0.4], { color: c.light, branches: 2, jitter: 0.16, duration: 0.24, width: w * 0.8, intensity: 6, delay: 0.15 });
  // the charge stays in the struck glass: short arcs across the loser's face, thrown with it
  for (let i = 0; i < 3 + level * 2; i++) {
    const a = h.lf.clone().addScaledVector(h.b.right, rr(-0.4, 0.4)).addScaledVector(h.b.up, rr(-0.65, 0.65));
    const e = a.clone().addScaledVector(h.b.right, rr(-0.35, 0.35)).addScaledVector(h.b.up, rr(-0.35, 0.35));
    ride(h, fx.bolt(a, e, { color: c.light, segments: 6, branches: 0, jitter: 0.2, duration: 0.12, width: 0.009, intensity: 5, delay: 0.05 + i * 0.05 }).object);
  }
  fx.burst({
    count: h.n(30),
    at: h.lf,
    spread: 0.4,
    velocity: { cone: Math.PI, speed: [2, 6] },
    life: [0.08, 0.22],
    size: [0.012, 0.026],
    color: ['#FFFFFF', c.light, c.p],
    drag: 2,
    shape: 'spark',
    stretch: 3,
    hot: 0.9,
    intensity: [2.4, 3.4],
    delay: [0, 0.2],
  });
  fx.shockwave([h.lc.x, 0.06, h.lc.z], { color: c.light, radius: 1.4 * k, duration: 0.35, facing: 'y', intensity: 1.6, thickness: 0.04 });
  // the bolt strobes the room twice
  fx.light(h.lc, { color: c.light, intensity: 26 * k, duration: 0.1, distance: 7 });
  fx.light(h.lc, { color: c.light, intensity: 20 * k, duration: 0.14, distance: 7, delay: 0.1 });
  hitSfx(h, 'vfx_lightning', 0.3, 1.1, 0.01);
}

/* ── halftone: a comic POW starburst ── */
const POW_WORDS: readonly (readonly string[])[] = [
  ['POW!', 'BAM!', 'WHAM!', 'KRAK!', 'ZOK!', 'THWACK!'],
  ['KAPOW!', 'WHAMM!', 'KRAKK!', 'SMAAASH!'],
  ['KA-BOOM!', 'KRAKOOM!', 'BLAMMO!'],
];

function halftoneStrike(h: Hit): void {
  const { fx, tl, b, sign, c, level } = h;
  const at = pull(b, h.front, 0.2).addScaledVector(b.up, 0.45).addScaledVector(b.right, sign * 0.15);
  // action lines behind the burst
  const lines = card(fx, SPEED_LINES, { w: 2.6 + 0.4 * level, at: pull(b, h.front, 0.05), blend: 'add', color: c.light, px: 384, order: 31 });
  lines.obj.scale.setScalar(0.7);
  tl.to(lines.obj.scale, { x: 1.15, y: 1.15, z: 1.15, duration: 0.3, ease: 'power2.out' }, 0);
  vanish(fx, tl, lines.obj, 0.12, 0.2, lines.mat);
  const word = pick(POW_WORDS[level]);
  const pow = card(fx, powDraw(word, mixHex(c.s, '#FFE14D', 0.6), c.p), {
    w: 1.3 + 0.25 * level,
    at,
    blend: 'alpha',
    px: 512,
    angle: -sign * 0.3,
    order: 34,
  });
  pow.obj.scale.setScalar(0.15);
  tl.to(pow.obj.scale, { x: 1.14, y: 1.14, z: 1, duration: 0.09, ease: 'back.out(3)' }, 0);
  tl.to(pow.obj.scale, { x: 1, y: 1, duration: 0.1, ease: 'power2.out' }, 0.09);
  tl.to(pow.mesh.rotation, { z: -sign * 0.12, duration: 0.3, ease: 'power2.out' }, 0);
  tl.to(pow.obj.scale, { x: 1.3, y: 1.3, duration: 0.16, ease: 'power2.in' }, 0.44);
  vanish(fx, tl, pow.obj, 0.44, 0.16, pow.mat);
  // Ben-Day confetti
  fx.burst({
    count: h.n(20),
    at: h.at,
    velocity: { dir: [sign, 0.6, 0.3], cone: 1.0, speed: [2, 4.5] },
    life: [0.4, 0.7],
    size: [0.03, 0.06],
    endScale: 1,
    color: ['#111111', c.p, c.s],
    gravity: 6,
    shape: 'dot',
    blend: 'alpha',
    intensity: 0.9,
  });
  hitSfx(h, 'vfx_halftone', 0.35, 1, 0);
}

/* ── aura: energy rings + ki streaks ── */
function auraStrike(h: Hit): void {
  const { fx, tl, sign, k, c } = h;
  const rings: [string, number, number, number][] = [
    [c.light, 1.35 * k, 0.028, 0],
    [c.s, 1.0 * k, 0.02, 0.07],
  ];
  for (const [col, size, tube, t] of rings) {
    const r = glowMesh(fx, new THREE.TorusGeometry(1, tube, 8, 72), col, { at: h.front, intensity: 3, opacity: 1 });
    face(fx, r.mesh);
    r.mesh.scale.setScalar(0.12);
    tl.to(r.mesh.scale, { x: size, y: size * 0.92, z: size, duration: 0.42, ease: 'power3.out' }, t);
    vanish(fx, tl, r.mesh, t + 0.12, 0.32, r.h.opacity);
  }
  // ki streaks rushing past along the blow
  fx.burst({
    count: h.n(26),
    at: h.at,
    spread: 0.15,
    velocity: { dir: [sign, 0.1, 0.15], cone: 0.35, speed: [5, 10] },
    life: [0.2, 0.4],
    size: [0.02, 0.04],
    color: [c.light, '#FFFFFF', c.s],
    drag: 3,
    shape: 'spark',
    stretch: 7,
    intensity: [2.2, 3.2],
  });
  // and the winner flares up
  fx.burst({
    count: h.n(18),
    at: [h.wc.x, h.wc.y - 0.6, h.wc.z],
    ring: { radius: [0.3, 0.55] },
    velocity: { dir: [0, 1, 0], cone: 0.15, speed: [2.5, 4.5] },
    life: [0.25, 0.45],
    size: [0.02, 0.04],
    color: [c.p, c.light],
    drag: 1,
    shape: 'spark',
    stretch: 6,
    intensity: [2, 3],
    delay: 0.03,
  });
  fx.shockwave(h.front, { color: c.p, radius: 1.5 * k, duration: 0.4, facing: 'camera', intensity: 1.8, thickness: 0.06 });
  hitSfx(h, 'vfx_aura', 0.3, 1.15, 0.02);
}

/* ── stealth: a smoke puff, kunai out of it ── */
function stealthStrike(h: Hit): void {
  const { fx, tl, b, c, level } = h;
  fx.burst({
    count: h.n(22),
    at: h.front,
    spread: 0.15,
    velocity: { radial: [1.2, 2.8] },
    life: [0.6, 1.0],
    size: [0.28, 0.5],
    endScale: 2.6,
    color: ['#6A6670', '#4A4652', mixHex(c.dark, '#55505C', 0.5)],
    drag: 4,
    shape: 'smoke',
    blend: 'alpha',
    intensity: [0.32, 0.48],
  });
  fx.burst({
    count: h.n(10),
    at: h.front,
    spread: 0.1,
    velocity: { radial: [2, 4] },
    life: [0.1, 0.22],
    size: [0.15, 0.3],
    endScale: 2,
    color: ['#FFFFFF', '#D9D4DE'],
    drag: 5,
    shape: 'smoke',
    intensity: [0.6, 0.9],
  });
  const tex = canvasTex({ fx }, KUNAI, 256, 0.25);
  const count = 4 + level;
  const tmp = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const t = 0.03 + i * 0.045;
    const theta = h.ang + (i / Math.max(1, count - 1) - 0.5) * 1.1 + rr(-0.08, 0.08);
    const dir = sdir(b, theta);
    const end = h.lf.clone().addScaledVector(b.right, rr(-0.28, 0.28)).addScaledVector(b.up, rr(-0.55, 0.55));
    const start = end.clone().addScaledVector(dir, -1.6);
    const kn = card(fx, tex, { w: 0.46, aspect: 0.25, at: start, blend: 'alpha', angle: theta, opacity: 0, order: 33 });
    const st = { u: 0 };
    tl.set(kn.mat, { opacity: 1 }, t);
    tl.to(st, {
      u: 1,
      duration: 0.07,
      ease: 'none',
      onUpdate: () => {
        kn.obj.position.lerpVectors(start, onLoser(h, tmp.copy(end)), st.u);
      },
    }, t);
    // it sticks in the glass and is thrown with the loser
    tl.call(() => {
      ride(h, kn.obj);
      fx.burst({
        count: 5,
        at: kn.obj.position.clone().addScaledVector(dir, 0.2),
        velocity: { dir: dir.clone().negate().addScaledVector(b.up, 0.5), cone: 0.8, speed: [1.2, 3] },
        life: [0.1, 0.25],
        size: [0.012, 0.026],
        color: [...STEEL],
        gravity: 6,
        shape: 'spark',
        stretch: 4,
        intensity: [2, 3],
      });
    }, [], t + 0.07);
    ride(h, fx.slash(start.clone().lerp(end, 0.5), { angle: theta, length: 1.6, width: 0.014, color: '#E8EEF5', duration: 0.15, intensity: 2.8, delay: t }).object);
    vanish(fx, tl, kn.obj, t + 0.34, 0.14, kn.mat);
  }
  hitSfx(h, 'vfx_stealth', 0.32, 1.2, 0.02);
}

/* ── mech: nuts & bolts fly off, servos spit sparks, a lock ring ratchets ── */
function mechStrike(h: Hit): void {
  const { fx, tl, sign, k, c, level } = h;
  const steel = solidMat({ fx }, '#A7ADB4', { metal: 0.9, rough: 0.28 });
  const brass = solidMat({ fx }, '#A68B5B', { metal: 0.95, rough: 0.32 });
  const grp = fx.add(new THREE.Group());
  const parts: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3 }[] = [];
  for (let i = 0; i < 8 + level * 4; i++) {
    const geo = i % 3 === 2 ? new THREE.CylinderGeometry(0.014, 0.014, 0.1, 6) : new THREE.CylinderGeometry(0.04, 0.04, 0.028, 6);
    const m = new THREE.Mesh(geo, i % 4 === 3 ? brass : steel);
    m.position.copy(h.at).addScaledVector(h.toCam, 0.1);
    m.rotation.set(rr(0, TAU), rr(0, TAU), rr(0, TAU));
    m.frustumCulled = false;
    grp.add(m);
    parts.push({
      m,
      v: new THREE.Vector3(sign * rr(1.2, 3.6), rr(1.2, 3.4), rr(-0.4, 1.4)),
      w: new THREE.Vector3(rr(-14, 14), rr(-14, 14), rr(-14, 14)),
    });
  }
  // ballistic tumble with a dull bounce on the table
  const floor = 0.07;
  const un = fx.onUpdate((dt) => {
    if (!grp.parent) return un();
    for (const p of parts) {
      p.v.y -= 9.8 * dt;
      p.m.position.addScaledVector(p.v, dt);
      if (p.m.position.y < floor && p.v.y < 0) {
        p.m.position.y = floor;
        p.v.set(p.v.x * 0.55, -p.v.y * 0.32, p.v.z * 0.55);
        p.w.multiplyScalar(0.5);
      }
      p.m.rotation.x += p.w.x * dt;
      p.m.rotation.y += p.w.y * dt;
      p.m.rotation.z += p.w.z * dt;
    }
  });
  vanish(fx, tl, grp, 0.65, 0.25, steel, brass);
  // servo sparks: the hit, then the loser's joint sputters
  fx.burst({
    count: h.n(30),
    at: h.at,
    velocity: { dir: [sign, 0.8, 0.3], cone: 0.7, speed: [3, 7] },
    life: [0.3, 0.6],
    size: [0.014, 0.03],
    color: SERVO,
    gravity: 12,
    shape: 'spark',
    stretch: 5,
    hot: 0.8,
    intensity: [2.2, 3.2],
  });
  for (const t of [0.1, 0.22]) {
    tl.call(() => {
      fx.burst({
        count: h.n(10),
        at: onLoser(h, h.lf.clone().addScaledVector(h.b.up, 0.5).addScaledVector(h.b.right, -sign * 0.35)),
        velocity: { dir: [-sign, 0.6, 0.4], cone: 0.5, speed: [1.5, 3.5] },
        life: [0.2, 0.4],
        size: [0.012, 0.024],
        color: SERVO,
        gravity: 10,
        shape: 'spark',
        stretch: 4,
        hot: 0.8,
        intensity: [2, 3],
      });
    }, [], t);
  }
  // a hex lock ring ratchets three clicks over the contact
  const lock = card(fx, HEX_LOCK, { w: 1.1 * k, at: h.front, blend: 'add', color: c.light, order: 33 });
  lock.obj.scale.setScalar(1.25);
  tl.to(lock.obj.scale, { x: 1, y: 1, z: 1, duration: 0.08, ease: 'power3.in' }, 0);
  for (let i = 1; i <= 3; i++) tl.set(lock.mesh.rotation, { z: (i * Math.PI) / 18 }, 0.06 * i);
  vanish(fx, tl, lock.obj, 0.3, 0.15, lock.mat);
  hitSfx(h, 'vfx_mech', 0.35, 1.1, 0.02);
}

const STRIKES: Record<EntranceArchetype, (h: Hit) => void> = {
  slash: slashStrike,
  impact: impactStrike,
  glitch: glitchStrike,
  flame: flameStrike,
  frost: frostStrike,
  shadow: shadowStrike,
  cosmic: cosmicStrike,
  lightning: lightningStrike,
  halftone: halftoneStrike,
  aura: auraStrike,
  stealth: stealthStrike,
  mech: mechStrike,
};

/* ── mythic winner: kintsugi gold over everything + a second shockwave ── */
function kintsugiLayer(h: Hit): void {
  const { fx, tl, sign, k, level } = h;
  fx.burst({
    count: h.n(46),
    at: h.at,
    velocity: { dir: [sign, 0.5, 0.35], cone: 1.25, speed: [3, 9] },
    life: [0.35, 0.8],
    size: [0.018, 0.045],
    color: [GOLD, '#FFE7A8', '#FFF6DA'],
    gravity: 6,
    shape: 'spark',
    stretch: 5,
    hot: 0.9,
    intensity: [2.4, 3.6],
  });
  fx.burst({
    count: h.n(22),
    at: h.front,
    spread: 0.55,
    velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.3, 1.0] },
    life: [0.9, 1.4],
    size: [0.016, 0.034],
    color: [GOLD, '#FFE7A8'],
    gravity: -0.5,
    drag: 0.8,
    shape: 'ember',
    intensity: [1.8, 2.6],
    delay: 0.08,
  });
  // the break is mended in gold: veins run out of the contact for a breath
  const veins = card(fx, VEINS, { w: 1.7 * (1 + 0.15 * level), at: h.front, blend: 'add', color: '#FFE7A8', px: 384, angle: Math.random() * TAU, order: 33 });
  veins.obj.scale.setScalar(0.8);
  tl.to(veins.obj.scale, { x: 1.05, y: 1.05, z: 1.05, duration: 0.3, ease: 'power2.out' }, 0.04);
  vanish(fx, tl, veins.obj, 0.34, 0.24, veins.mat);
  // a brief second shockwave, in gold
  fx.shockwave(h.at, { color: GOLD, radius: 2.6 + 0.5 * level, duration: 0.45, facing: 'camera', intensity: 2.6, thickness: 0.06, delay: 0.12 });
  fx.shockwave([h.at.x, 0.07, h.at.z], { color: GOLD, radius: 4.2 + 0.8 * level, duration: 0.7, facing: 'y', intensity: 1.1, thickness: 0.04, delay: 0.14 });
  tl.call(() => fx.shock(h.at, { strength: 0.022 * k, duration: 0.45, radius: 0.95 }), [], 0.14);
  fx.light(h.at, { color: GOLD, intensity: 20 * k, duration: 0.55, distance: 7, delay: 0.12 });
}

/* ═══════════════════════════════════════════════════════════════════════
   LANDING ACCENTS (draft placement)
   ═══════════════════════════════════════════════════════════════════════ */

interface Land {
  fx: FxScope;
  tl: gsap.core.Timeline;
  /** Slot centre (slab resting in it). */
  c: THREE.Vector3;
  /** Just above the slab's glass. */
  y: number;
  pal: Pal;
  /** Outward along x (toward the player's table edge). */
  side: 1 | -1;
  pan: number;
}

/** Slab footprint corners in its slot (x ±0.5, z ±0.8), slightly outside. */
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

const LANDINGS: Record<EntranceArchetype, (L: Land) => void> = {
  // a thin steel glint runs across the glass
  slash: ({ fx, c, y, pal, side }) => {
    const a = side * rr(0.85, 1.05);
    fx.slash([c.x, y, c.z], { facing: 'y', angle: a, length: 1.9, width: 0.018, color: '#F2F6FF', duration: 0.28, intensity: 3.2, delay: 0.03 });
    fx.slash([c.x, y, c.z], { facing: 'y', angle: a, length: 1.7, width: 0.05, color: pal.p, duration: 0.32, intensity: 1.4, delay: 0.05 });
    fx.burst({ count: 1, at: [c.x + Math.cos(a) * 0.85, y + 0.02, c.z - Math.sin(a) * 0.85], life: 0.2, size: 0.26, endScale: 0.1, color: '#FFFFFF', shape: 'star', intensity: 3.5, spin: 4, delay: 0.13 });
  },
  // a dust puff and a hairline crack around the well
  impact: ({ fx, c, pal }) => {
    fx.crack([c.x, 0.055, c.z], { color: pal.p, radius: 1.12, duration: 0.75, intensity: 3, scale: 4.2 });
    fx.burst({
      count: 12,
      at: [c.x, 0.12, c.z],
      ring: { radius: [0.55, 0.85] },
      velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.5, 1.3], radial: [0.4, 1] },
      life: [0.45, 0.75],
      size: [0.16, 0.3],
      endScale: 2,
      color: DUST,
      drag: 3,
      shape: 'smoke',
      blend: 'alpha',
      intensity: [0.22, 0.34],
    });
    fx.burst({
      count: 7,
      at: [c.x, 0.1, c.z],
      ring: { radius: [0.6, 0.9] },
      velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1, 2.2] },
      life: [0.3, 0.5],
      size: [0.02, 0.045],
      endScale: 0.8,
      color: ROCK,
      gravity: 9,
      shape: 'shard',
      spin: [-10, 10],
      blend: 'alpha',
      intensity: 0.95,
    });
  },
  // pixel squares flicker off the glass, scanline bars blink across it
  glitch: ({ fx, tl, c, y, pal }) => {
    fx.burst({
      count: 22,
      at: [c.x, y, c.z],
      spread: [0.55, 0.02, 0.85],
      velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.2, 0.9] },
      life: [0.12, 0.32],
      size: [0.035, 0.08],
      endScale: 1,
      color: [...RGB, pal.p],
      shape: 'square',
      intensity: [2, 3],
      delay: [0, 0.12],
    });
    const ms = RGB.map((col) => glowMat({ fx }, col, { intensity: 2.2, opacity: 0.8 }));
    const grp = fx.add(new THREE.Group());
    grp.position.set(c.x, y, c.z);
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(rr(0.6, 1.3), rr(0.035, 0.075)), ms[i % ms.length]!.material);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(rr(-0.2, 0.2), i * 0.002, rr(-0.75, 0.75));
      bar.renderOrder = 23;
      bar.frustumCulled = false;
      bar.visible = false;
      grp.add(bar);
      for (let j = 0; j < 4; j++) {
        tl.call(() => {
          bar.visible = !bar.visible;
          bar.position.x = rr(-0.25, 0.25);
        }, [], rr(0, 0.28));
      }
    }
    vanish(fx, tl, grp, 0.3, 0.06, ...ms.map((m) => m.opacity));
  },
  // a few embers rise off the rim
  flame: ({ fx, c, pal }) => {
    fx.burst({
      count: 12,
      at: [c.x, 0.14, c.z],
      ring: { radius: [0.55, 0.85] },
      velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.6, 1.6] },
      life: [0.45, 0.85],
      size: [0.014, 0.03],
      color: ['#FFB347', '#FF6A1F', pal.p, '#FFE7A8'],
      gravity: -0.9,
      drag: 1,
      shape: 'ember',
      hot: 0.6,
      intensity: [1.8, 2.8],
    });
    fx.burst({
      count: 7,
      at: [c.x, 0.16, c.z],
      ring: { radius: [0.5, 0.75] },
      velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.5, 1] },
      life: [0.18, 0.32],
      size: [0.14, 0.24],
      endScale: 1.6,
      color: ['#FF7A1A', pal.p, '#FFC46B'],
      gravity: -2,
      shape: 'smoke',
      intensity: [0.7, 1.1],
    });
  },
  // a crystalline frost ring blooms on the travertine
  frost: ({ fx, tl, c, y, pal }) => {
    const ring = card(fx, FROST_RING, { w: 2.3, at: new THREE.Vector3(c.x, y, c.z), floor: true, blend: 'add', color: '#DDF5FF', px: 384, order: 22 });
    ring.obj.scale.setScalar(0.6);
    tl.to(ring.obj.scale, { x: 1.05, y: 1.05, z: 1.05, duration: 0.3, ease: 'expo.out' }, 0);
    vanish(fx, tl, ring.obj, 0.16, 0.22, ring.mat);
    fx.burst({
      count: 10,
      at: [c.x, y, c.z],
      ring: { radius: [0.6, 0.9] },
      velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.4, 1.2], radial: [0.3, 0.8] },
      life: [0.3, 0.5],
      size: [0.02, 0.045],
      endScale: 0.6,
      color: ['#FFFFFF', '#CFF1FF', pal.light],
      gravity: 1.5,
      shape: 'shard',
      spin: [-8, 8],
      intensity: [1.4, 2],
    });
  },
  // an ink ripple spreads out from under the slab
  shadow: ({ fx, tl, c, y, pal }) => {
    const rip = card(fx, inkRipple('#0A0810', pal.p), { w: 2.4, at: new THREE.Vector3(c.x, y, c.z), floor: true, blend: 'alpha', px: 384, order: 22 });
    rip.obj.scale.setScalar(0.65);
    tl.to(rip.obj.scale, { x: 1.15, y: 1.15, z: 1.15, duration: 0.36, ease: 'power2.out' }, 0);
    vanish(fx, tl, rip.obj, 0.14, 0.24, rip.mat);
    fx.burst({
      count: 6,
      at: [c.x, 0.14, c.z],
      ring: { radius: [0.55, 0.8] },
      velocity: { radial: [0.3, 0.7], dir: [0, 1, 0], speed: [0.1, 0.3] },
      life: [0.4, 0.6],
      size: [0.16, 0.26],
      endScale: 1.8,
      color: ['#07060A', pal.dark],
      drag: 2,
      shape: 'smoke',
      blend: 'alpha',
      intensity: [0.3, 0.45],
    });
  },
  // a star glints on a corner of the glass
  cosmic: ({ fx, tl, c, pal }) => {
    const at = new THREE.Vector3(c.x + pick([-0.44, 0.44]), 0.22, c.z + pick([-0.74, 0.74]));
    const g = card(fx, glintDraw(pal.s), { w: 0.8, at, blend: 'add', order: 34 });
    g.obj.scale.setScalar(0.05);
    tl.to(g.obj.scale, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'back.out(2.5)' }, 0.04);
    tl.to(g.mesh.rotation, { z: 0.9, duration: 0.36, ease: 'power1.out' }, 0.04);
    tl.to(g.obj.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.2, ease: 'power2.in' }, 0.18);
    vanish(fx, tl, g.obj, 0.36, 0.04, g.mat);
    fx.burst({
      count: 6,
      at,
      spread: 0.3,
      velocity: { cone: Math.PI, speed: [0.2, 0.6] },
      life: [0.25, 0.45],
      size: [0.03, 0.06],
      endScale: 0.3,
      color: ['#FFFFFF', pal.light, pal.s],
      shape: 'star',
      spin: [-4, 4],
      intensity: [2, 3],
      delay: 0.05,
    });
  },
  // a ring of halftone dots stamps around the slab
  halftone: ({ fx, tl, c, y, pal }) => {
    const ring = card(fx, DOT_RING, { w: 2.5, at: new THREE.Vector3(c.x, y, c.z), floor: true, blend: 'add', color: pal.light, px: 384, angle: Math.random() * TAU, order: 22 });
    ring.obj.scale.setScalar(0.75);
    tl.to(ring.obj.scale, { x: 1.08, y: 1.08, z: 1.08, duration: 0.32, ease: 'back.out(1.6)' }, 0);
    vanish(fx, tl, ring.obj, 0.18, 0.18, ring.mat);
  },
  // a crackle runs along the brass lip of the well
  lightning: ({ fx, c, pal }) => {
    for (let i = 0; i < 3; i++) {
      const [sx, sz] = pick(CORNERS);
      const along = Math.random() < 0.5;
      const a: [number, number, number] = [c.x + sx * 0.57, 0.14, c.z + sz * 0.87];
      const e: [number, number, number] = along ? [c.x + rr(-0.3, 0.3), 0.14, a[2]] : [a[0], 0.14, c.z + rr(-0.4, 0.4)];
      fx.bolt(a, e, { color: pal.light, segments: 6, branches: i === 1 ? 1 : 0, jitter: 0.18, duration: 0.14, width: 0.01, intensity: 5, delay: i * 0.06 });
    }
    fx.burst({
      count: 10,
      at: [c.x, 0.15, c.z],
      spread: [0.55, 0.02, 0.85],
      velocity: { cone: Math.PI, speed: [1, 3] },
      life: [0.06, 0.18],
      size: [0.01, 0.022],
      color: ['#FFFFFF', pal.light],
      drag: 2,
      shape: 'spark',
      stretch: 3,
      hot: 0.9,
      intensity: [2.2, 3],
      delay: [0, 0.15],
    });
  },
  // a soft energy ring lifts off the slab
  aura: ({ fx, tl, c, pal }) => {
    const r = glowMesh(fx, new THREE.TorusGeometry(1, 0.022, 8, 72), pal.light, { at: new THREE.Vector3(c.x, 0.12, c.z), intensity: 2.2, opacity: 0.9, order: 23 });
    r.mesh.rotation.x = -Math.PI / 2;
    r.mesh.scale.set(0.8, 1.12, 0.8);
    tl.to(r.mesh.scale, { x: 1.0, y: 1.34, z: 1.0, duration: 0.38, ease: 'power2.out' }, 0);
    tl.to(r.mesh.position, { y: 0.52, duration: 0.38, ease: 'power2.out' }, 0);
    vanish(fx, tl, r.mesh, 0.1, 0.28, r.h.opacity);
    fx.burst({
      count: 8,
      at: [c.x, 0.16, c.z],
      spread: [0.45, 0.02, 0.75],
      velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.6, 1.2] },
      life: [0.35, 0.55],
      size: [0.014, 0.028],
      color: [pal.p, pal.light],
      shape: 'dot',
      intensity: [1.8, 2.6],
    });
  },
  // a wisp of smoke slips off toward the table edge
  stealth: ({ fx, c, pal, side }) => {
    fx.burst({
      count: 9,
      at: [c.x + side * 0.45, 0.2, c.z],
      spread: [0.15, 0.04, 0.6],
      velocity: { dir: [side, 0.6, 0], cone: 0.35, speed: [0.3, 0.8] },
      life: [0.5, 0.85],
      size: [0.18, 0.32],
      endScale: 2.4,
      color: ['#8C8792', '#6A6670', mixHex(pal.dark, '#6A6670', 0.5)],
      gravity: -0.3,
      drag: 1.5,
      shape: 'smoke',
      blend: 'alpha',
      intensity: [0.2, 0.32],
    });
  },
  // four clamps bite on the corners: bracket flash, click, sparks
  mech: ({ fx, tl, c, y, pal, pan }) => {
    const br = card(fx, BRACKETS, { w: 1.3, aspect: 1.62, at: new THREE.Vector3(c.x, y, c.z), floor: true, blend: 'add', color: pal.light, order: 23 });
    br.obj.scale.setScalar(1.18);
    tl.to(br.obj.scale, { x: 1, y: 1, z: 1, duration: 0.07, ease: 'power3.in' }, 0.02);
    vanish(fx, tl, br.obj, 0.2, 0.16, br.mat);
    for (const [sx, sz] of CORNERS) {
      fx.burst({
        count: 4,
        at: [c.x + sx * 0.56, 0.14, c.z + sz * 0.86],
        velocity: { dir: [sx, 0.8, sz], cone: 0.6, speed: [1, 2.4] },
        life: [0.12, 0.28],
        size: [0.012, 0.024],
        color: SERVO,
        gravity: 8,
        shape: 'spark',
        stretch: 4,
        hot: 0.8,
        intensity: [2, 3],
        delay: 0.08,
      });
    }
    fx.sfx('ui_click', { volume: 0.55, rate: 0.82, delay: 0.08, pan });
  },
};

/**
 * Small archetype-flavoured flourish as a drafted slab lands in its slot (~0.35 s, on top of `landingFx`).
 * Visual only: its own scope, disposed on a timer; no lights.
 */
export function landingAccent(vfx: VFXManager, slab: Slab, player: PlayerId, slot: number): void {
  const fx = vfx.scope();
  const L: Land = {
    fx,
    tl: fx.timeline(),
    c: slotCenter(player, slot),
    y: SLAB.D + 0.03,
    pal: paletteOf(slab),
    side: player === 0 ? -1 : 1,
    pan: player === 0 ? -0.5 : 0.5,
  };
  LANDINGS[archetypeOf(slab)](L);
  if (slab.spec.rarity === 'mythic') {
    fx.burst({
      count: 10,
      at: [L.c.x, 0.2, L.c.z],
      spread: [0.5, 0.02, 0.8],
      velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.4, 1.2] },
      life: [0.4, 0.8],
      size: [0.02, 0.04],
      color: [GOLD, '#FFE7A8'],
      gravity: -0.4,
      shape: 'ember',
      intensity: [2, 2.8],
      delay: 0.05,
    });
  }
  gsap.delayedCall(1.4, () => fx.dispose());
}

/* ═══════════════════════════════════════════════════════════════════════
   CANVAS ART
   ═══════════════════════════════════════════════════════════════════════ */

/** Four-pointed glint with a soft halo (additive). */
function glintDraw(col: string): Draw {
  return (cx, w) => {
    const m = w / 2;
    radial(cx, m, m, m * 0.42, [
      [0, 'rgba(255,255,255,0.95)'],
      [0.35, col],
      [1, 'rgba(0,0,0,0)'],
    ]);
    glow(cx, col, w * 0.04, () => poly(cx, starPts(m, m, m * 0.98, m * 0.05, 4), { fill: '#FFFFFF' }));
    poly(cx, starPts(m, m, m * 0.46, m * 0.04, 4, -Math.PI / 4), { fill: col });
  };
}

/** Tapered ink tendrils thrown out of a central blot, haloed in `edge` (alpha). */
function inkTendrils(dark: string, edge: string, n: number): Draw {
  return (cx, w) => {
    const m = w / 2;
    glow(cx, edge, w * 0.035, () => {
      cx.fillStyle = dark;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rr(-0.25, 0.25);
        const len = m * rr(0.55, 0.92);
        const w0 = m * rr(0.06, 0.11);
        const curl = rr(-0.5, 0.5) * len;
        cx.save();
        cx.translate(m, m);
        cx.rotate(a);
        cx.beginPath();
        cx.moveTo(0, -w0);
        cx.quadraticCurveTo(len * 0.55, -w0 * 0.3 + curl * 0.6, len, curl);
        cx.quadraticCurveTo(len * 0.55, w0 * 0.3 + curl * 0.6, 0, w0);
        cx.closePath();
        cx.fill();
        cx.beginPath();
        cx.arc(len * 1.05, curl * 1.08, w0 * 0.35, 0, TAU);
        cx.fill();
        cx.restore();
      }
      cx.beginPath();
      cx.arc(m, m, m * 0.18, 0, TAU);
      cx.fill();
    });
  };
}

/** Concentric ink ring with a thin coloured rim (alpha, laid on the table). */
function inkRipple(dark: string, edge: string): Draw {
  return (cx, w) => {
    const m = w / 2;
    cx.strokeStyle = dark;
    cx.lineWidth = w * 0.045;
    cx.beginPath();
    cx.arc(m, m, m * 0.76, 0, TAU);
    cx.stroke();
    cx.globalAlpha = 0.5;
    cx.lineWidth = w * 0.018;
    cx.beginPath();
    cx.arc(m, m, m * 0.9, 0, TAU);
    cx.stroke();
    cx.globalAlpha = 1;
    cx.strokeStyle = edge;
    cx.lineWidth = w * 0.006;
    cx.beginPath();
    cx.arc(m, m, m * 0.79, 0, TAU);
    cx.stroke();
  };
}

/** Radial action lines (additive). */
const SPEED_LINES: Draw = (cx, w) => {
  const m = w / 2;
  cx.strokeStyle = '#FFFFFF';
  for (let i = 0; i < 48; i++) {
    const a = Math.random() * TAU;
    const r0 = m * rr(0.38, 0.6);
    cx.globalAlpha = rr(0.35, 1);
    cx.lineWidth = w * rr(0.003, 0.009);
    cx.beginPath();
    cx.moveTo(m + Math.cos(a) * r0, m + Math.sin(a) * r0);
    cx.lineTo(m + Math.cos(a) * m * 0.98, m + Math.sin(a) * m * 0.98);
    cx.stroke();
  }
  cx.globalAlpha = 1;
};

/** Irregular comic starburst outline. */
function jaggedStar(cx: number, cy: number, rOut: number, rIn: number, n: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? rIn * rr(0.85, 1.1) : rOut * rr(0.78, 1);
    const a = -Math.PI / 2 + (i * Math.PI) / n + rr(-0.06, 0.06);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** The comic POW: inked starburst, Ben-Day dots growing to the rim, inner burst, lettering (alpha). */
function powDraw(word: string, fill: string, inner: string): Draw {
  return (cx, w) => {
    const m = w / 2;
    const pts = jaggedStar(m, m, m * 0.96, m * 0.62, 13);
    cx.save();
    cx.translate(w * 0.022, w * 0.028);
    poly(cx, pts, { fill: '#111111' });
    cx.restore();
    poly(cx, pts, { fill, stroke: '#111111', lineWidth: w * 0.022 });
    cx.save();
    cx.beginPath();
    pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
    cx.closePath();
    cx.clip();
    cx.fillStyle = 'rgba(17,17,17,0.3)';
    const step = w / 28;
    for (let y = step / 2, row = 0; y < w; y += step, row++) {
      for (let x = step / 2 + (row % 2) * (step / 2); x < w; x += step) {
        const r = Math.hypot(x - m, y - m) / m;
        const rad = step * 0.42 * Math.min(1, Math.max(0, (r - 0.25) * 1.4));
        if (rad > 0.6) {
          cx.beginPath();
          cx.arc(x, y, rad, 0, TAU);
          cx.fill();
        }
      }
    }
    cx.restore();
    poly(cx, jaggedStar(m, m, m * 0.6, m * 0.42, 11), { fill: inner, stroke: '#111111', lineWidth: w * 0.012 });
    const size = w * (word.length <= 4 ? 0.26 : word.length <= 6 ? 0.2 : 0.155);
    text(cx, word, { x: m, y: m, size, font: 'display', weight: 700, fill: '#FFFFFF', stroke: '#111111', lineWidth: size * 0.22, skew: -0.18 });
  };
}

/** A kunai pointing right: ring pommel, wrapped grip, steel blade (alpha, 4:1). */
const KUNAI: Draw = (cx, w, hh) => {
  const y = hh / 2;
  cx.strokeStyle = '#3A3A44';
  cx.lineWidth = hh * 0.09;
  cx.beginPath();
  cx.arc(w * 0.08, y, hh * 0.17, 0, TAU);
  cx.stroke();
  cx.fillStyle = '#1E1E26';
  cx.fillRect(w * 0.13, y - hh * 0.085, w * 0.29, hh * 0.17);
  cx.strokeStyle = '#55555F';
  cx.lineWidth = hh * 0.035;
  for (let x = w * 0.15; x < w * 0.41; x += w * 0.04) {
    cx.beginPath();
    cx.moveTo(x, y - hh * 0.085);
    cx.lineTo(x + w * 0.02, y + hh * 0.085);
    cx.stroke();
  }
  const g = cx.createLinearGradient(0, y - hh * 0.3, 0, y + hh * 0.3);
  g.addColorStop(0, '#F7FAFD');
  g.addColorStop(0.5, '#A3ADB8');
  g.addColorStop(1, '#58606A');
  cx.fillStyle = g;
  cx.beginPath();
  cx.moveTo(w * 0.4, y);
  cx.lineTo(w * 0.56, y - hh * 0.32);
  cx.lineTo(w * 0.985, y);
  cx.lineTo(w * 0.56, y + hh * 0.32);
  cx.closePath();
  cx.fill();
  cx.strokeStyle = 'rgba(255,255,255,0.8)';
  cx.lineWidth = hh * 0.03;
  cx.beginPath();
  cx.moveTo(w * 0.45, y);
  cx.lineTo(w * 0.97, y);
  cx.stroke();
};

/** Hex lock ring with bolt heads on its corners (additive, tinted by the material). */
const HEX_LOCK: Draw = (cx, w) => {
  const m = w / 2;
  glow(cx, '#FFFFFF', w * 0.03, () => {
    poly(cx, ngonPts(m, m, m * 0.8, 6, 0), { stroke: '#FFFFFF', lineWidth: w * 0.03 });
    poly(cx, ngonPts(m, m, m * 0.62, 6, 0), { stroke: 'rgba(255,255,255,0.55)', lineWidth: w * 0.012 });
    cx.fillStyle = '#FFFFFF';
    for (const [x, y] of ngonPts(m, m, m * 0.8, 6, 0)) {
      cx.beginPath();
      cx.arc(x, y, w * 0.035, 0, TAU);
      cx.fill();
    }
    cx.strokeStyle = '#FFFFFF';
    cx.lineWidth = w * 0.014;
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6 + Math.PI / 6;
      cx.beginPath();
      cx.moveTo(m + Math.cos(a) * m * 0.86, m + Math.sin(a) * m * 0.86);
      cx.lineTo(m + Math.cos(a) * m * 0.98, m + Math.sin(a) * m * 0.98);
      cx.stroke();
    }
  });
};

/** Kintsugi veins: jagged gold seams wandering out of the break (additive). */
const VEINS: Draw = (cx, w) => {
  const m = w / 2;
  glow(cx, GOLD, w * 0.025, () => {
    cx.strokeStyle = '#FFE7A8';
    for (let i = 0; i < 7; i++) {
      let x = m + rr(-0.05, 0.05) * w;
      let y = m + rr(-0.05, 0.05) * w;
      let a = (i / 7) * TAU + rr(-0.2, 0.2);
      cx.lineWidth = w * rr(0.008, 0.014);
      cx.beginPath();
      cx.moveTo(x, y);
      const steps = 5 + Math.floor(Math.random() * 3);
      for (let s = 0; s < steps; s++) {
        a += rr(-0.45, 0.45);
        const len = w * rr(0.04, 0.075);
        x += Math.cos(a) * len;
        y += Math.sin(a) * len;
        cx.lineTo(x, y);
      }
      cx.stroke();
    }
  });
};

/** Frost ring with ice needles and barbs growing both ways (additive). */
const FROST_RING: Draw = (cx, w) => {
  const m = w / 2;
  const r0 = m * 0.78;
  glow(cx, '#9FDCFF', w * 0.02, () => {
    cx.strokeStyle = '#E6F7FF';
    cx.lineWidth = w * 0.01;
    cx.beginPath();
    cx.arc(m, m, r0, 0, TAU);
    cx.stroke();
    cx.lineWidth = w * 0.005;
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * TAU + rr(-0.05, 0.05);
      const out = Math.random() < 0.6 ? 1 : -1;
      const len = m * rr(0.05, 0.17);
      const da = out > 0 ? a : a + Math.PI;
      const x0 = m + Math.cos(a) * r0;
      const y0 = m + Math.sin(a) * r0;
      const x1 = x0 + Math.cos(da) * len;
      const y1 = y0 + Math.sin(da) * len;
      cx.beginPath();
      cx.moveTo(x0, y0);
      cx.lineTo(x1, y1);
      const xm = (x0 + x1) / 2;
      const ym = (y0 + y1) / 2;
      for (const s of [-1, 1]) {
        cx.moveTo(xm, ym);
        cx.lineTo(xm + Math.cos(da + s * 0.6) * len * 0.35, ym + Math.sin(da + s * 0.6) * len * 0.35);
      }
      cx.stroke();
    }
  });
};

/** Halftone dot ring: three rows of dots shrinking outwards (white, tinted by the material). */
const DOT_RING: Draw = (cx, w) => {
  const m = w / 2;
  cx.fillStyle = '#FFFFFF';
  const rows: [number, number, number][] = [
    [0.78, 36, 0.02],
    [0.87, 44, 0.013],
    [0.95, 52, 0.008],
  ];
  for (const [rr0, n, s] of rows) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rr0 * 7;
      cx.beginPath();
      cx.arc(m + Math.cos(a) * m * rr0, m + Math.sin(a) * m * rr0, w * s, 0, TAU);
      cx.fill();
    }
  }
};

/** Four L-shaped clamp brackets at the corners of the slab footprint (additive). */
const BRACKETS: Draw = (cx, w, hh) => {
  const g = w * 0.08;
  const len = w * 0.22;
  cx.strokeStyle = '#FFFFFF';
  cx.lineWidth = w * 0.035;
  cx.lineCap = 'square';
  const corners: [number, number, number, number][] = [
    [g, g, 1, 1],
    [w - g, g, -1, 1],
    [w - g, hh - g, -1, -1],
    [g, hh - g, 1, -1],
  ];
  for (const [x, y, sx, sy] of corners) {
    cx.beginPath();
    cx.moveTo(x + sx * len, y);
    cx.lineTo(x, y);
    cx.lineTo(x, y + sy * len);
    cx.stroke();
  }
};
