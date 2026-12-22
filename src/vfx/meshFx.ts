import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  uv,
  abs,
  dot,
  max,
  length,
  smoothstep,
  step,
  atan,
  sin,
  cos,
  fract,
  normalView,
  normalLocal,
  positionViewDirection,
  positionLocal,
  mx_noise_float,
  mx_worley_noise_vec2,
  time,
  attribute,
} from 'three/tsl';
import { SLAB } from '../engine/layout';
import type { Slab } from '../engine/SlabFactory';
import { toVec3, type Vec3In } from './particles';
import { shared, type Knob } from './shared';

/**
 * Procedural 3D mesh effects (all additive / emissive, built in TSL).
 * Each factory returns an FxHandle that disposes itself when its animation ends;
 * `dispose()` can be called early (e.g. when a cinematic is skipped).
 * The shader of a kind is one for all its effects (see shared.ts), so an effect shows the moment it is asked for.
 */

export interface FxHandle<T extends THREE.Object3D = THREE.Object3D> {
  readonly object: T;
  /** Resolves when the effect has finished (or was disposed). */
  readonly done: Promise<void>;
  dispose(): void;
}

/** Shared bookkeeping for one effect instance. */
class Handle<T extends THREE.Object3D> implements FxHandle<T> {
  readonly object: T;
  readonly done: Promise<void>;
  private resolve!: () => void;
  private tweens: gsap.core.Animation[] = [];
  private disposables: { dispose(): void }[] = [];
  private disposed = false;
  onDispose: (() => void) | null = null;

  constructor(object: T, parent: THREE.Object3D) {
    this.object = object;
    parent.add(object);
    this.done = new Promise((r) => (this.resolve = r));
  }

  keep(...d: { dispose(): void }[]): this {
    this.disposables.push(...d);
    return this;
  }

  anim<A extends gsap.core.Animation>(a: A): A {
    this.tweens.push(a);
    return a;
  }

  /** Auto-dispose after `seconds`. */
  expire(seconds: number): this {
    this.anim(gsap.delayedCall(seconds, () => this.dispose()));
    return this;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const t of this.tweens) t.kill();
    this.tweens = [];
    this.object.removeFromParent();
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.dispose();
      if (m.geometry && !m.userData.sharedGeometry) m.geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.onDispose?.();
    this.resolve();
  }
}

/* ── shared helpers ─────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;

// These three shapes never vary. Each effect still owns its material, uniforms and transform.
let beamShape: THREE.CylinderGeometry | undefined;
let sphereShape: THREE.SphereGeometry | undefined;
let ghostShape: THREE.PlaneGeometry | undefined;

const fresnel = (power: number | THREE.Node<'float'> = 2.5) => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(power);
const facing = () => abs(dot(normalView, positionViewDirection));

export interface GlowMaterialHandle {
  material: THREE.MeshBasicNodeMaterial;
  color: Knob<THREE.Color>;
  intensity: Knob;
  opacity: Knob;
}

type Glow = { color: THREE.Color; intensity: number; opacity: number };
const flatGlow = shared<Glow>(({ color, intensity, opacity }) => ({ colorNode: color.mul(intensity), opacityNode: opacity }));
const shellGlow = shared<Glow & { power: number }>(({ color, intensity, opacity, power }) => ({
  colorNode: color.mul(intensity),
  opacityNode: opacity.mul(fresnel(power).mul(0.85).add(0.15)),
}));

/**
 * Generic additive glow material for custom cinematic meshes.
 * `fresnelPower` > 0 makes edges glow (energy shells), 0 = flat glow.
 */
export function glowMaterial(opts: {
  color: THREE.ColorRepresentation;
  intensity?: number;
  opacity?: number;
  fresnelPower?: number;
  side?: THREE.Side;
  blending?: 'add' | 'alpha';
}): GlowMaterialHandle {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: opts.side ?? THREE.DoubleSide,
    blending: (opts.blending ?? 'add') === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const look = { color: new THREE.Color(opts.color), intensity: opts.intensity ?? 2, opacity: opts.opacity ?? 1 };
  const power = opts.fresnelPower ?? 0;
  const { color, intensity, opacity } = power > 0 ? shellGlow(material, { ...look, power }) : flatGlow(material, look);
  return { material, color, intensity, opacity };
}

function additive(side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side,
    blending: THREE.AdditiveBlending,
  });
}

/** A flat sheet presents only one side to the camera. Skip the empty second transparent pass. */
function planarAdditive(): THREE.MeshBasicNodeMaterial {
  const mat = additive();
  mat.forceSinglePass = true;
  return mat;
}

/** Orient a planar effect: 'camera' faces the viewer, axis letters lie flat on that plane, or an explicit normal. */
export type Facing = 'camera' | 'x' | 'y' | 'z' | THREE.Vector3;

function orient(obj: THREE.Object3D, facingOpt: Facing, camera: THREE.Camera): void {
  if (facingOpt === 'camera') obj.quaternion.copy(camera.quaternion);
  else if (facingOpt === 'y') obj.rotation.set(-Math.PI / 2, 0, 0);
  else if (facingOpt === 'x') obj.rotation.set(0, Math.PI / 2, 0);
  else if (facingOpt === 'z') obj.rotation.set(0, 0, 0);
  else obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), facingOpt.clone().normalize());
}

/* ── shockwave ring (with hot shock front, radial filament wake & inner echo) ── */

export interface ShockwaveOptions {
  color?: THREE.ColorRepresentation;
  /** Final radius (world units). */
  radius?: number;
  duration?: number;
  /** Ring thickness as a fraction of the radius. */
  thickness?: number;
  intensity?: number;
  facing?: Facing;
  delay?: number;
  ease?: string;
}

const ring = shared<{ prog: number; col: THREE.Color; inten: number; thick: number }>(({ prog, col, inten, thick }) => {
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const band = smoothstep(thick, 0.0, abs(r.sub(prog)));
  const hotFront = smoothstep(thick.mul(0.28), 0.0, abs(r.sub(prog)));
  // Polar radial streaks trailing inside the shock front. The angle is sampled on a circle in noise space
  // (q / r = (cos θ, sin θ), radius 5.5 ≈ the old θ·5.5 density): periodic, so no seam at θ = ±π.
  const spokes = mx_noise_float(vec3(q.div(r.max(1e-4)).mul(5.5), r.mul(3.5).sub(prog.mul(2.2)))).mul(0.45).add(0.72);
  const echo = smoothstep(thick.mul(0.55), 0.0, abs(r.sub(prog.mul(0.76)))).mul(0.32);
  const trail = smoothstep(prog.sub(0.42), prog, r).mul(step(r, prog)).mul(0.24).mul(spokes);
  const life = float(1).sub(prog).pow(1.3);
  return {
    colorNode: col.mul(inten).add(vec3(1.0, 0.97, 0.92).mul(hotFront).mul(inten.mul(0.55))),
    opacityNode: band.mul(spokes).add(echo).add(trail).mul(life).mul(step(r, 1.0)).min(1.0),
  };
});

export function shockwave(parent: THREE.Object3D, camera: THREE.Camera, at: Vec3In, o: ShockwaveOptions = {}): FxHandle<THREE.Mesh> {
  const radius = o.radius ?? 2.5;
  const duration = o.duration ?? 0.6;
  const mat = planarAdditive();
  const { prog } = ring(mat, { prog: 0, col: new THREE.Color(o.color ?? '#FFF4E0'), inten: o.intensity ?? 3, thick: o.thickness ?? 0.08 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  toVec3(at, mesh.position);
  orient(mesh, o.facing ?? 'y', camera);
  const h = new Handle(mesh, parent).keep(mat);
  h.anim(gsap.to(prog, { value: 1, duration, delay: o.delay ?? 0, ease: o.ease ?? 'power2.out', onComplete: () => h.dispose() }));
  return h;
}

/* ── blade slash (razor core + serrated directional plasma wake) ─────────── */

export interface SlashOptions {
  color?: THREE.ColorRepresentation;
  /** Rotation around the facing axis (radians). */
  angle?: number;
  length?: number;
  width?: number;
  duration?: number;
  intensity?: number;
  facing?: Facing;
  delay?: number;
  /** Slight arc (0 = straight line). */
  curve?: number;
}

const blade = shared<{ head: number; tail: number; col: THREE.Color; inten: number }>(({ head, tail, col, inten }) => {
  const u = uv().x;
  const v = uv().y;
  const across = abs(v.sub(0.5)).mul(2.0);
  const taper = smoothstep(tail, tail.add(0.25), u).mul(smoothstep(head, head.sub(0.04), u));
  const widthProfile = sin(u.mul(Math.PI)).max(0.0).pow(0.5);
  const serration = mx_noise_float(vec3(u.mul(16.0).sub(time.mul(14.0)), v.mul(6.0), 0.7)).mul(0.28).add(0.84);
  const core = smoothstep(widthProfile.mul(0.32), 0.0, across);
  const glow = smoothstep(widthProfile, 0.0, across).mul(0.48).mul(serration);
  const tipFlare = smoothstep(0.07, 0.0, abs(u.sub(head.sub(0.02)))).mul(smoothstep(0.55, 0.0, across)).mul(0.6);
  return {
    colorNode: col.mul(inten).add(vec3(1.0, 1.0, 1.0).mul(core.add(tipFlare)).mul(inten.mul(0.68))),
    opacityNode: core.add(glow).add(tipFlare).mul(taper).min(1.0),
  };
});

export function slash(parent: THREE.Object3D, camera: THREE.Camera, at: Vec3In, o: SlashOptions = {}): FxHandle<THREE.Mesh> {
  const len = o.length ?? 3;
  const wid = o.width ?? 0.09;
  const duration = o.duration ?? 0.38;
  const mat = planarAdditive();
  const { head, tail } = blade(mat, { head: 0, tail: 0, col: new THREE.Color(o.color ?? '#DDEBFF'), inten: o.intensity ?? 4 });
  const geo = new THREE.PlaneGeometry(len, wid * 3, 48, 1);
  if (o.curve) {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / (len / 2);
      pos.setY(i, pos.getY(i) + (1 - x * x) * o.curve);
    }
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  toVec3(at, mesh.position);
  orient(mesh, o.facing ?? 'camera', camera);
  mesh.rotateZ(o.angle ?? 0);
  const h = new Handle(mesh, parent).keep(mat);
  const d = o.delay ?? 0;
  h.anim(gsap.to(head, { value: 1.06, duration: duration * 0.35, delay: d, ease: 'power3.out' }));
  h.anim(
    gsap.to(tail, {
      value: 1.1,
      duration: duration * 0.65,
      delay: d + duration * 0.3,
      ease: 'power2.in',
      onComplete: () => h.dispose(),
    }),
  );
  return h;
}

/* ── energy beam (cylinder with helical plasma strands & white-hot spine) ── */

export interface BeamOptions {
  color?: THREE.ColorRepresentation;
  width?: number;
  duration?: number;
  intensity?: number;
  delay?: number;
  /** Seconds to reach full width. */
  attack?: number;
}

const ray = shared<{ col: THREE.Color; inten: number; lenU: number }>(({ col, inten, lenU }) => {
  const n = mx_noise_float(vec3(uv().x.mul(6.0), uv().y.mul(lenU).sub(time.mul(14.0)), 0.0)).mul(0.25).add(0.85);
  const helix = sin(uv().x.mul(Math.PI * 4).add(uv().y.mul(lenU.mul(2.2))).sub(time.mul(20.0))).mul(0.2).add(0.9);
  const core = facing().pow(1.45);
  const hotSpine = facing().pow(5.5);
  return {
    colorNode: col.mul(inten).mul(helix).add(vec3(1, 1, 1).mul(hotSpine).mul(inten.mul(1.1))),
    opacityNode: core.mul(n).mul(helix).min(1.0),
  };
});

export function beam(parent: THREE.Object3D, from: Vec3In, to: Vec3In, o: BeamOptions = {}): FxHandle<THREE.Mesh> {
  const a = toVec3(from);
  const b = toVec3(to);
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mat = additive(THREE.FrontSide);
  ray(mat, { col: new THREE.Color(o.color ?? '#FFF4E0'), inten: o.intensity ?? 5, lenU: len * 2.0 });
  beamShape ??= new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0);
  const mesh = new THREE.Mesh(beamShape, mat);
  mesh.userData.sharedGeometry = true;
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const w = o.width ?? 0.1;
  mesh.scale.set(0.0001, len, 0.0001);
  const h = new Handle(mesh, parent).keep(mat);
  const duration = o.duration ?? 0.5;
  const attack = o.attack ?? 0.06;
  const tl = gsap.timeline({ delay: o.delay ?? 0, onComplete: () => h.dispose() });
  tl.to(mesh.scale, { x: w, z: w, duration: attack, ease: 'power2.out' });
  tl.to(mesh.scale, { x: w * 0.7, z: w * 0.7, duration: Math.max(0.01, duration - attack - 0.15), ease: 'none' });
  tl.to(mesh.scale, { x: 0.0001, z: 0.0001, duration: 0.15, ease: 'power2.in' });
  h.anim(tl);
  return h;
}

/* ── energy pillar (counter-swirling plasma column + ground root flare) ──── */

export interface PillarOptions {
  color?: THREE.ColorRepresentation;
  radius?: number;
  height?: number;
  duration?: number;
  intensity?: number;
  /** Rotational scroll speed of the energy texture. */
  swirl?: number;
  delay?: number;
}

const column = shared<{ col: THREE.Color; inten: number; env: number; swirl: number }>(({ col, inten, env, swirl }) => {
  const v = uv().y;
  // Two counter-rotating noise layers sampled on circles in noise space (u → angle): periodic across the
  // cylinder's u = 0/1 seam, which faces the camera. Same feature count (7, 13) and spin speed as u·7 / u·13.
  const a1 = uv().x.add(time.mul(swirl).div(7.0)).mul(TAU);
  const a2 = uv().x.sub(time.mul(swirl).mul(0.75 / 13.0)).mul(TAU);
  const n1 = mx_noise_float(vec3(cos(a1).mul(7.0 / TAU), sin(a1).mul(7.0 / TAU), v.mul(5.0).sub(time.mul(3.2))));
  const n2 = mx_noise_float(vec3(cos(a2).mul(13.0 / TAU).add(4.1), sin(a2).mul(13.0 / TAU), v.mul(8.5).sub(time.mul(4.8))));
  const streaks = smoothstep(0.1, 0.78, n1.mul(0.35).add(n2.mul(0.2)).add(0.5));
  const rootHot = smoothstep(0.22, 0.0, v).mul(0.55);
  const alpha = facing().pow(1.2).mul(float(1).sub(v).pow(1.4)).mul(streaks.mul(0.72).add(0.28)).add(rootHot.mul(facing())).mul(env);
  return {
    colorNode: col.mul(inten).add(vec3(1, 1, 1).mul(streaks.add(rootHot)).mul(inten.mul(0.3))),
    opacityNode: alpha.min(1.0),
  };
});

export function pillar(parent: THREE.Object3D, at: Vec3In, o: PillarOptions = {}): FxHandle<THREE.Mesh> {
  const radius = o.radius ?? 0.9;
  const height = o.height ?? 7;
  const duration = o.duration ?? 1.4;
  const mat = additive();
  const { env } = column(mat, { col: new THREE.Color(o.color ?? '#FFD27A'), inten: o.intensity ?? 3, env: 0, swirl: o.swirl ?? 0.6 });
  const geo = new THREE.CylinderGeometry(radius, radius * 1.08, height, 48, 1, true);
  geo.translate(0, height / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  toVec3(at, mesh.position);
  mesh.scale.set(0.6, 0.001, 0.6);
  const h = new Handle(mesh, parent).keep(mat);
  const tl = gsap.timeline({ delay: o.delay ?? 0, onComplete: () => h.dispose() });
  tl.to(env, { value: 1, duration: 0.12, ease: 'power2.out' }, 0);
  tl.to(mesh.scale, { y: 1, x: 1, z: 1, duration: 0.28, ease: 'power3.out' }, 0);
  tl.to(mesh.scale, { x: 1.25, z: 1.25, duration: duration * 0.6, ease: 'sine.inOut' }, 0.28);
  tl.to(env, { value: 0, duration: Math.max(0.15, duration * 0.35), ease: 'power2.in' }, duration * 0.65);
  h.anim(tl);
  return h;
}

/* ── sphere (energy / void / shell) ─────────────────────────────────────── */

export interface SphereOptions {
  color?: THREE.ColorRepresentation;
  radius?: number;
  duration?: number;
  /** energy: additive glowing ball · void: opaque black core with coloured rim · shell: expanding fresnel shell */
  mode?: 'energy' | 'void' | 'shell';
  intensity?: number;
  delay?: number;
  /** Seconds spent growing (defaults to 35% of duration). */
  grow?: number;
  /** Keep the sphere at full size until disposed manually (ignores fade-out). */
  hold?: boolean;
}

type Ball = { col: THREE.Color; inten: number; fade: number };
const voidBall = shared<Ball>(({ col, inten, fade }) => {
  const rim = fresnel(3.0);
  const fineRim = fresnel(7.0);
  const swirlN = mx_noise_float(positionLocal.mul(3.0).add(vec3(time.mul(0.6), 0, time.mul(-0.4)))).mul(0.5).add(0.5);
  return {
    colorNode: col.mul(inten).mul(rim.mul(swirlN.mul(0.6).add(0.6))).add(vec3(1, 1, 1).mul(fineRim).mul(inten.mul(0.45))),
    opacityNode: fade,
  };
});
const lightBall = (mode: 'energy' | 'shell') => shared<Ball>(({ col, inten, fade }) => {
  const rim = fresnel(mode === 'shell' ? 3.5 : 1.6);
  const n = mx_noise_float(positionLocal.mul(4.0).add(vec3(0, time.mul(1.4), 0))).mul(0.3).add(0.85);
  return {
    colorNode: col.mul(inten).add(vec3(1, 1, 1).mul(mode === 'energy' ? facing().pow(4.0).mul(inten.mul(0.55)) : rim.pow(2.0).mul(inten.mul(0.25)))),
    opacityNode: (mode === 'energy' ? rim.mul(0.7).add(facing().pow(3.0).mul(0.5)) : rim).mul(n).mul(fade),
  };
});
const BALLS = { void: voidBall, energy: lightBall('energy'), shell: lightBall('shell') };
const ballMaterial = (mode: keyof typeof BALLS): THREE.MeshBasicNodeMaterial =>
  mode === 'void' ? new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, fog: false }) : additive(THREE.FrontSide);

export function sphere(parent: THREE.Object3D, at: Vec3In, o: SphereOptions = {}): FxHandle<THREE.Mesh> {
  const mode = o.mode ?? 'energy';
  const radius = o.radius ?? 1;
  const duration = o.duration ?? 0.9;
  const mat = ballMaterial(mode);
  const { fade } = BALLS[mode](mat, { col: new THREE.Color(o.color ?? '#9FD8FF'), inten: o.intensity ?? 3, fade: 1 });
  sphereShape ??= new THREE.SphereGeometry(1, 48, 32);
  const mesh = new THREE.Mesh(sphereShape, mat);
  mesh.userData.sharedGeometry = true;
  mesh.renderOrder = mode === 'void' ? 18 : 24;
  mesh.frustumCulled = false;
  toVec3(at, mesh.position);
  mesh.scale.setScalar(0.0001);
  const h = new Handle(mesh, parent).keep(mat);
  const grow = o.grow ?? duration * 0.35;
  const tl = gsap.timeline({ delay: o.delay ?? 0, onComplete: o.hold ? undefined : () => h.dispose() });
  tl.to(mesh.scale, { x: radius, y: radius, z: radius, duration: grow, ease: mode === 'shell' ? 'power2.out' : 'expo.out' }, 0);
  if (!o.hold) tl.to(fade, { value: 0, duration: Math.max(0.1, duration - grow), ease: 'power2.in' }, grow);
  h.anim(tl);
  return h;
}

/* ── lightning bolt (white-hot core arc + soft volumetric corona sheath) ── */

export interface BoltOptions {
  color?: THREE.ColorRepresentation;
  segments?: number;
  /** Lateral displacement as a fraction of the bolt length. */
  jitter?: number;
  branches?: number;
  duration?: number;
  width?: number;
  intensity?: number;
  delay?: number;
}

function jaggedPath(a: THREE.Vector3, b: THREE.Vector3, segments: number, jitter: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [a.clone()];
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const side1 = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0.3)).normalize();
  const side2 = new THREE.Vector3().crossVectors(dir, side1).normalize();
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const p = a.clone().lerp(b, t);
    const env = Math.sin(t * Math.PI);
    p.addScaledVector(side1, (Math.random() * 2 - 1) * jitter * len * env);
    p.addScaledVector(side2, (Math.random() * 2 - 1) * jitter * len * env);
    pts.push(p);
  }
  pts.push(b.clone());
  return pts;
}

function polylineTube(pts: THREE.Vector3[], radius: number): THREE.TubeGeometry {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i]!, pts[i + 1]!));
  return new THREE.TubeGeometry(path, pts.length * 3, radius, 5, false);
}

type Arc = { col: THREE.Color; inten: number; flick: number };
const arcCore = shared<Arc>(({ col, inten, flick }) => ({
  colorNode: col.mul(inten).add(vec3(1, 1, 1).mul(inten.mul(0.65))),
  opacityNode: flick,
}));
// The corona sheath reuses the core's tube geometry, inflated along its normals in the vertex stage
// (one TubeGeometry per path instead of two).
const arcSheath = shared<Arc & { inflate: number }>(({ col, inten, flick, inflate }) => ({
  positionNode: positionLocal.add(normalLocal.mul(inflate)),
  colorNode: col.mul(inten.mul(0.55)),
  opacityNode: flick.mul(0.32).mul(facing().pow(1.4)),
}));

export function bolt(parent: THREE.Object3D, from: Vec3In, to: Vec3In, o: BoltOptions = {}): FxHandle<THREE.Group> {
  const a = toVec3(from);
  const b = toVec3(to);
  const segs = o.segments ?? 12;
  const jit = o.jitter ?? 0.12;
  const width = o.width ?? 0.022;
  const coreMat = additive(THREE.FrontSide);
  const { col, inten, flick } = arcCore(coreMat, { col: new THREE.Color(o.color ?? '#CFE3FF'), inten: o.intensity ?? 6, flick: 0 });
  const coronaMaterial = (inflate: number): THREE.MeshBasicNodeMaterial => {
    const m = additive(THREE.FrontSide);
    arcSheath(m, { col, inten, flick, inflate });
    return m;
  };
  const coronaMain = coronaMaterial(width * (2.5 - 0.85));
  const coronaBranch = coronaMaterial(width * (1.6 - 0.55));

  const group = new THREE.Group();
  const addPath = (pts: THREE.Vector3[], coreR: number, corona: THREE.MeshBasicNodeMaterial): void => {
    const geo = polylineTube(pts, coreR);
    group.add(new THREE.Mesh(geo, coreMat));
    const sheath = new THREE.Mesh(geo, corona);
    sheath.userData.sharedGeometry = true; // disposed once, with the core mesh
    group.add(sheath);
  };
  const main = jaggedPath(a, b, segs, jit);
  addPath(main, width * 0.85, coronaMain);

  for (let i = 0; i < (o.branches ?? 2); i++) {
    const k = 2 + Math.floor(Math.random() * (main.length - 4));
    const start = main[k]!;
    const end = start
      .clone()
      .add(new THREE.Vector3().subVectors(b, a).multiplyScalar(0.25 + Math.random() * 0.2))
      .add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.2));
    addPath(jaggedPath(start, end, 6, jit * 1.4), width * 0.55, coronaBranch);
  }
  group.children.forEach((c) => {
    (c as THREE.Mesh).renderOrder = 26;
    c.frustumCulled = false;
  });
  const h = new Handle(group, parent).keep(coreMat, coronaMain, coronaBranch);
  const duration = o.duration ?? 0.35;
  const tl = gsap.timeline({ delay: o.delay ?? 0, onComplete: () => h.dispose() });
  const flashes = 3;
  for (let i = 0; i < flashes; i++) {
    const t = (i / flashes) * duration;
    tl.set(flick, { value: 1 }, t);
    tl.set(flick, { value: 0.25 }, t + duration / flashes / 2);
  }
  tl.to(flick, { value: 0, duration: duration * 0.25 }, duration * 0.75);
  h.anim(tl);
  return h;
}

/* ── glowing ground crack (lava / energy fissures) ──────────────────────── */

export interface CrackOptions {
  color?: THREE.ColorRepresentation;
  radius?: number;
  duration?: number;
  intensity?: number;
  /** Cell scale of the fissure network. */
  scale?: number;
  delay?: number;
}

const fissure = shared<{ grow: number; heat: number; col: THREE.Color; inten: number; scaleU: number }>(({ grow, heat, col, inten, scaleU }) => {
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const w = mx_worley_noise_vec2(p.mul(scaleU));
  const edge = w.y.sub(w.x);
  const cells = smoothstep(0.075, 0.0, edge);
  const wf = mx_worley_noise_vec2(p.mul(scaleU.mul(2.1)).add(3.7));
  const fineCells = smoothstep(0.04, 0.0, wf.y.sub(wf.x)).mul(0.45);
  // exactly 7 rays per turn (θ·7/2π), so the fract() pattern closes at θ = ±π without a seam
  const rays = smoothstep(0.035, 0.0, abs(fract(ang.mul(7.0 / TAU).add(mx_noise_float(p.mul(2.0)).mul(0.25))).sub(0.5)).mul(r));
  const lines = max(max(cells, fineCells), rays.mul(0.82));
  const front = smoothstep(grow, grow.sub(0.15), r);
  const core = smoothstep(0.35, 0.0, r).mul(0.42);
  return {
    colorNode: col.mul(inten).mul(heat).add(vec3(1.0, 0.88, 0.65).mul(heat.pow(2.6)).mul(inten.mul(0.48))),
    opacityNode: lines.add(core).mul(front).mul(heat).mul(step(r, 1.0)).min(1.0),
  };
});

export function crack(parent: THREE.Object3D, at: Vec3In, o: CrackOptions = {}): FxHandle<THREE.Mesh> {
  const radius = o.radius ?? 1.4;
  const duration = o.duration ?? 1.6;
  const mat = planarAdditive();
  const { grow, heat } = fissure(mat, { grow: 0, heat: 1, col: new THREE.Color(o.color ?? '#FF5A1F'), inten: o.intensity ?? 5, scaleU: o.scale ?? 3.2 });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 17;
  toVec3(at, mesh.position);
  const h = new Handle(mesh, parent).keep(mat);
  const tl = gsap.timeline({ delay: o.delay ?? 0, onComplete: () => h.dispose() });
  tl.to(grow, { value: 1.15, duration: Math.min(0.35, duration * 0.3), ease: 'power3.out' }, 0);
  tl.to(heat, { value: 0, duration: duration * 0.7, ease: 'power2.in' }, duration * 0.3);
  h.anim(tl);
  return h;
}

/* ── slab ghost (afterimages & echoes: outline, inner bevel line, portrait) ─ */

export interface GhostOptions {
  color?: THREE.ColorRepresentation;
  opacity?: number;
  intensity?: number;
  /** Auto-dispose after N seconds (omit to keep until disposed). */
  duration?: number;
  /** How much of the portrait shows through (0 = pure glowing silhouette). */
  portrait?: number;
}

const echoOf = shared<{
  col: THREE.Color; inten: number; opacity: number; portShare: number; print: THREE.Texture; repeat: THREE.Vector2; offset: THREE.Vector2;
}>(({ col, inten, opacity, portShare, print, repeat, offset }) => {
  const q = uv().sub(0.5).mul(vec2(SLAB.W, SLAB.H));
  const halfW = SLAB.W / 2 - 0.04;
  const halfH = SLAB.H / 2 - 0.04;
  const dx = abs(q.x).sub(halfW);
  const dy = abs(q.y).sub(halfH);
  const sd = max(dx, dy);
  const rim = smoothstep(0.05, 0.0, abs(sd)).add(smoothstep(0.015, 0.0, abs(sd.add(0.035))).mul(0.45)).add(smoothstep(0.0, -0.25, sd).mul(0.12));
  const winUv = uv().sub(vec2(0.06, 0.12)).div(vec2(0.88, 0.64));
  const inWin = step(0.0, winUv.x).mul(step(winUv.x, 1.0)).mul(step(0.0, winUv.y)).mul(step(winUv.y, 1.0));
  const pix = print(winUv.mul(repeat).add(offset));
  const lum = dot(pix.rgb, vec3(0.3, 0.59, 0.11)).mul(pix.a).mul(inWin).mul(portShare);
  return {
    colorNode: col.mul(inten).add(vec3(1, 1, 1).mul(smoothstep(0.012, 0.0, abs(sd))).mul(inten.mul(0.35))),
    opacityNode: rim.add(lum.mul(0.85)).mul(opacity).min(1.0),
  };
});

/** A glowing slab-shaped echo. Starts at the slab's world transform; animate `object` freely. */
export function ghost(parent: THREE.Object3D, slab: Slab, o: GhostOptions = {}): FxHandle<THREE.Mesh> & { opacity: Knob } {
  const mat = planarAdditive();
  const { opacity } = echoOf(mat, {
    col: new THREE.Color(o.color ?? slab.spec.vfx.primaryColor),
    inten: o.intensity ?? 1.6,
    opacity: o.opacity ?? 0.7,
    portShare: o.portrait ?? 0.8,
    print: slab.portraitNode.value as THREE.Texture,
    repeat: slab.portraitRepeat.value,
    offset: slab.portraitOffset.value,
  });
  ghostShape ??= new THREE.PlaneGeometry(SLAB.W, SLAB.H);
  const mesh = new THREE.Mesh(ghostShape, mat);
  mesh.userData.sharedGeometry = true;
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  slab.group.updateWorldMatrix(true, false);
  slab.group.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion), SLAB.D / 2 + 0.01);
  const h = new Handle(mesh, parent).keep(mat);
  if (o.duration !== undefined) h.expire(o.duration);
  return Object.assign(h, { opacity });
}

/* ── ribbon trail following an object (feathered edges + hot spine) ─────── */

export interface TrailOptions {
  color?: THREE.ColorRepresentation;
  width?: number;
  /** Number of history points. */
  length?: number;
  intensity?: number;
  /** Local offset on the target (e.g. trail from a blade tip). */
  offset?: Vec3In;
}

const wake = shared<{ col: THREE.Color; inten: number; opacity: number }>(({ col, inten, opacity }) => {
  const a = attribute<'float'>('along', 'float');
  const ac = attribute<'float'>('across', 'float');
  const edgeDist = abs(ac.sub(0.5)).mul(2.0);
  const feather = smoothstep(1.0, 0.15, edgeDist);
  const spine = smoothstep(0.38, 0.0, edgeDist).mul(float(1).sub(a));
  const flow = mx_noise_float(vec3(a.mul(10.0).sub(time.mul(9.0)), ac.mul(3.0), 0.5)).mul(0.22).add(0.88);
  return {
    colorNode: col.mul(inten).add(vec3(1, 0.98, 0.94).mul(spine).mul(inten.mul(0.5))),
    opacityNode: float(1).sub(a).pow(1.55).mul(feather).mul(flow).mul(opacity).min(1.0),
  };
});

export class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly points: THREE.Vector3[];
  private readonly positions: Float32Array;
  private readonly attr: THREE.BufferAttribute;
  private readonly target: THREE.Object3D;
  private readonly offset: THREE.Vector3;
  private readonly width: number;
  readonly opacity: Knob;
  private readonly tmp = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly toCam = new THREE.Vector3();
  private primed = false;

  constructor(target: THREE.Object3D, o: TrailOptions) {
    const n = Math.max(4, o.length ?? 36);
    this.target = target;
    this.offset = o.offset ? toVec3(o.offset) : new THREE.Vector3();
    this.width = o.width ?? 0.25;
    this.points = Array.from({ length: n }, () => new THREE.Vector3());
    this.positions = new Float32Array(n * 2 * 3);
    const along = new Float32Array(n * 2);
    const across = new Float32Array(n * 2);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      along[i * 2] = along[i * 2 + 1] = i / (n - 1);
      across[i * 2] = 0;
      across[i * 2 + 1] = 1;
      if (i < n - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.positions, 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.attr);
    geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geo.setIndex(indices);
    // Both sides use the same additive shader and never write depth.
    const mat = planarAdditive();
    this.opacity = wake(mat, { col: new THREE.Color(o.color ?? '#9FD8FF'), inten: o.intensity ?? 3, opacity: 1 }).opacity;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 23;
  }

  update(camera: THREE.Camera): void {
    this.target.updateWorldMatrix(true, false);
    this.tmp.copy(this.offset).applyMatrix4(this.target.matrixWorld);
    if (!this.primed) {
      for (const p of this.points) p.copy(this.tmp);
      this.primed = true;
    }
    for (let i = this.points.length - 1; i > 0; i--) this.points[i]!.copy(this.points[i - 1]!);
    this.points[0]!.copy(this.tmp);
    const n = this.points.length;
    for (let i = 0; i < n; i++) {
      const p = this.points[i]!;
      const q = this.points[Math.min(n - 1, i + 1)]!;
      const r = this.points[Math.max(0, i - 1)]!;
      this.side.subVectors(r, q);
      this.toCam.subVectors(camera.position, p);
      this.side.cross(this.toCam).normalize();
      if (!Number.isFinite(this.side.x)) this.side.set(0, 1, 0);
      const w = this.width * (1 - i / n);
      const o = i * 6;
      this.positions[o] = p.x + this.side.x * w;
      this.positions[o + 1] = p.y + this.side.y * w;
      this.positions[o + 2] = p.z + this.side.z * w;
      this.positions[o + 3] = p.x - this.side.x * w;
      this.positions[o + 4] = p.y - this.side.y * w;
      this.positions[o + 5] = p.z - this.side.z * w;
    }
    this.attr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** One of every kind, invisible: drawn at boot and kept, it holds their programs ready (shared.ts). */
export function samples(print: THREE.Texture): THREE.Mesh[] {
  const col = new THREE.Color(0);
  const sheet = new THREE.PlaneGeometry(0.01, 0.01);
  const of = <T extends object>(material: THREE.MeshBasicNodeMaterial, dress: (m: THREE.NodeMaterial, v: T) => unknown, values: T): THREE.Mesh => {
    dress(material, values);
    return new THREE.Mesh(sheet, material);
  };
  const ball = { col, inten: 0, fade: 0 };
  const arc = { col, inten: 0, flick: 0 };
  return [
    of(planarAdditive(), ring, { prog: 0, col, inten: 0, thick: 0 }),
    of(planarAdditive(), blade, { head: 0, tail: 0, col, inten: 0 }),
    of(additive(THREE.FrontSide), ray, { col, inten: 0, lenU: 0 }),
    of(additive(), column, { col, inten: 0, env: 0, swirl: 0 }),
    of(ballMaterial('void'), BALLS.void, ball),
    of(ballMaterial('energy'), BALLS.energy, ball),
    of(ballMaterial('shell'), BALLS.shell, ball),
    of(additive(THREE.FrontSide), arcCore, arc),
    of(additive(THREE.FrontSide), arcSheath, { ...arc, inflate: 0 }),
    of(planarAdditive(), fissure, { grow: 0, heat: 0, col, inten: 0, scaleU: 0 }),
    of(planarAdditive(), echoOf, { col, inten: 0, opacity: 0, portShare: 0, print, repeat: new THREE.Vector2(1, 1), offset: new THREE.Vector2() }),
    new Ribbon(new THREE.Object3D(), { length: 4, intensity: 0 }).mesh,
  ];
}

export { Handle as FxHandleImpl };
export const _internal = { fresnel, facing, additive, orient };
