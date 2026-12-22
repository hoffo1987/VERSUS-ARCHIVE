import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { uniform } from 'three/tsl';
import type { RendererManager, PostUniforms } from '../engine/RendererManager';
import type { SceneManager } from '../engine/SceneManager';
import type { AudioManager, PlayOptions, Voice } from '../engine/AudioManager';
import type { MusicManager } from '../engine/MusicManager';
import type { Slab } from '../engine/SlabFactory';
import { warmApparitions } from './cutscene/apparition';
import { createFlare } from './cutscene/optics';
import type { CameraPose, PoseName } from '../engine/CameraRig';
import { DEVICE } from '../engine/device';
import { tablePan } from '../engine/layout';
import { physics } from '../engine/Physics';
import { ParticlePool, emitBurst, rnd, toVec3, type BurstOptions, type Range, type Vec3In } from './particles';
import {
  shockwave,
  slash,
  beam,
  pillar,
  sphere,
  bolt,
  crack,
  ghost,
  glowMaterial,
  Ribbon,
  samples,
  type FxHandle,
  type ShockwaveOptions,
  type SlashOptions,
  type BeamOptions,
  type PillarOptions,
  type SphereOptions,
  type BoltOptions,
  type CrackOptions,
  type GhostOptions,
  type TrailOptions,
  type GlowMaterialHandle,
} from './meshFx';
import { ParticleSim, type Well } from './sim';
import { CrackDecals } from './crackDecals';
import { Figures } from './cards/Breakout';
import { Doubles } from './cards/Doubles';
import { Flock } from './cards/Flock';
import { flightProps, warmFlights } from './cards/flights';
import { makeCrescentArc, makeSplitHalf, makePedestalBrand } from './archetypes/slash';
import { warmAuraRocks } from './archetypes/aura';
import { warmSignatureKit } from './signatures/kit';
import { enableHeatHaze, turnVolumeDither, warmVolumes } from './volume';

/** An empty portrait: what reads one compiles as it would with a true one. */
function blankPrint(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  canvas.getContext('2d'); // WebGPU cannot upload a canvas that never had a context
  const print = new THREE.CanvasTexture(canvas);
  print.colorSpace = THREE.SRGBColorSpace;
  return print;
}

export interface ShockOptions {
  /** Refraction strength in UV units (0.03 = a solid hit). */
  strength?: number;
  duration?: number;
  /** Final ring radius in screen heights. */
  radius?: number;
}

/* ──────────────────────────────────────────────────────────────────────────
   Light pool — a fixed set of PointLights created once (never added/removed at
   runtime, so shaders never recompile). VFX borrow the dimmest one.
   ────────────────────────────────────────────────────────────────────────── */
export interface LightOptions {
  color?: THREE.ColorRepresentation;
  /** Peak intensity (candela-ish; 30 = strong local flash). */
  intensity?: number;
  /** Seconds to decay to zero. */
  duration?: number;
  distance?: number;
  /** Seconds to ramp up (0 = instant flash). */
  attack?: number;
  ease?: string;
  delay?: number;
}

export class LightPool {
  readonly lights: THREE.PointLight[] = [];
  private readonly tweens = new Map<THREE.PointLight, gsap.core.Timeline>();

  constructor(parent: THREE.Object3D, count = 4) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 9, 2);
      l.castShadow = false;
      l.position.set(0, -50, 0);
      l.name = `vfx-light-${i}`;
      parent.add(l);
      this.lights.push(l);
    }
  }

  flash(at: Vec3In, o: LightOptions = {}): THREE.PointLight {
    const l = this.lights.reduce((a, b) => (b.intensity < a.intensity ? b : a));
    this.tweens.get(l)?.kill();
    toVec3(at, l.position);
    l.color.set(o.color ?? '#FFF4E0');
    l.distance = o.distance ?? 9;
    const peak = o.intensity ?? 30;
    const attack = o.attack ?? 0;
    const tl = gsap.timeline({ delay: o.delay ?? 0 });
    if (attack > 0) tl.fromTo(l, { intensity: 0 }, { intensity: peak, duration: attack, ease: 'power2.out' });
    else tl.set(l, { intensity: peak });
    tl.to(l, { intensity: 0, duration: o.duration ?? 0.5, ease: o.ease ?? 'power2.out' });
    this.tweens.set(l, tl);
    return l;
  }

  /** A way to put out, quickly, the flash `l` is giving now; it does nothing once the lamp has gone to another. */
  quench(l: THREE.PointLight): () => void {
    const flash = this.tweens.get(l);
    return () => {
      if (!flash || this.tweens.get(l) !== flash) return;
      flash.kill();
      if (l.intensity > 0) this.tweens.set(l, gsap.timeline().to(l, { intensity: 0, duration: 0.2, ease: 'power2.out' }));
    };
  }

  clear(): void {
    for (const l of this.lights) {
      this.tweens.get(l)?.kill();
      l.intensity = 0;
    }
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Environment baseline (what restoreEnv() returns to)
   ────────────────────────────────────────────────────────────────────────── */
type PostKey = keyof PostUniforms;
type PostScalarKey = Exclude<PostKey, 'flashColor' | 'shockCenter' | 'edgeColor' | 'shockRadius' | 'curtain' | 'texel' | 'sharpen'>;
const POST_SCALARS: PostScalarKey[] = [
  'bloomStrength',
  'bloomThreshold',
  'flash',
  'saturation',
  'vignette',
  'grain',
  'chroma',
  'exposure',
  'invert',
  'shock',
  'edgeGlow',
  'letterbox',
];

export interface EnvBaseline {
  post: Record<string, number>;
  flashColor: THREE.Color;
  ambience: number;
  keyColor: string;
  keyIntensity: number;
  keyAngle: number;
}

/* ──────────────────────────────────────────────────────────────────────────
   VFX manager
   ────────────────────────────────────────────────────────────────────────── */
export class VFXManager {
  readonly rm: RendererManager;
  readonly sm: SceneManager;
  readonly audio: AudioManager;
  readonly music: MusicManager | null;
  /** World-space parent of every temporary effect. */
  readonly root = new THREE.Group();
  /** Optional shader warm-up for effects built before their first visible frame. */
  onStageEffects?: (objects: THREE.Object3D[]) => void;
  /** Particle simulation clock (affected by timeScale / hit-stop). */
  readonly simTime = uniform(0);
  /** Particles moved by the GPU (computers with WebGPU; `?particles=simple` turns them off)… */
  readonly sim: ParticleSim | null = null;
  /** …and the pools that stand in for them everywhere else. */
  private readonly pools: { add: ParticlePool; alpha: ParticlePool } | null = null;
  readonly lights: LightPool;
  readonly baseline: EnvBaseline;
  /** Pooled glass fractures for slabs that lose a clash. */
  readonly cracks: CrackDecals;
  /** Slabs made of loose pieces that stand in for the real ones when a card comes apart (WebGPU). */
  readonly doubles: Doubles | null = null;
  /** Those who lean out of their slabs (WebGPU, on a computer). */
  readonly figures: Figures | null = null;
  /** The whole archive in the air (WebGPU, on a computer). */
  readonly flock: Flock | null = null;
  /** Global slow-motion for particles (1 = normal). */
  timeScale = 1;
  /** Particle count multiplier (1 = full; lowered on the low quality tier). */
  density = 1;
  private readonly projected = new THREE.Vector3();
  private warmFx: FxScope | null = null;
  private kitTemplates?: FxScope;
  private readonly updatables = new Set<(dt: number, t: number) => void>();
  private hitStopLeft = 0;
  private hitStopScale = 1;
  /** Speed ramp (cutscene slow motion), multiplies hit-stop: 1 = real time. */
  private warp = 1;
  /** Timelines slowed by hit-stop (the active entrance / showdown choreography). */
  private readonly slowables = new Map<gsap.core.Animation, boolean>();

  constructor(rm: RendererManager, sm: SceneManager, audio: AudioManager, music: MusicManager | null = null) {
    this.rm = rm;
    this.sm = sm;
    this.audio = audio;
    this.music = music;
    this.root.name = 'vfx-root';
    sm.scene.add(this.root);
    if (rm.backend === 'webgpu' && !DEVICE.handheld && new URLSearchParams(location.search).get('particles') !== 'simple') {
      this.sim = new ParticleSim(rm.renderer, this.root);
      if (this.sim.flow) sm.coupleDust(this.sim.flow);
    } else {
      this.pools = { add: new ParticlePool(6000, 'add', this.simTime), alpha: new ParticlePool(2400, 'alpha', this.simTime) };
      this.root.add(this.pools.alpha.sprite, this.pools.add.sprite);
    }
    this.lights = new LightPool(sm.scene, 4);
    if (sm.bounce) sm.bounce.flashes = this.lights.lights;
    // volumes: their ray dither turns with TRAA, and the heat haze bends the frame where its copy is cheap
    turnVolumeDither(rm.temporal);
    enableHeatHaze(rm.backend === 'webgpu' && rm.temporal && !DEVICE.handheld);
    this.cracks = new CrackDecals(sm.scene);
    if (rm.backend === 'webgpu' && !rm.diag.has('nodoubles')) {
      this.doubles = new Doubles(this.root);
      const props = flightProps();
      this.root.add(...props);
      const hidden: THREE.Object3D[] = [...this.doubles.meshes, ...props];
      if (!DEVICE.handheld) {
        this.figures = new Figures(this.root, 3, (slab) => {
          // cloth, and the pane that gives: under everything else, they come out at every draw
          const pan = tablePan(slab.group.position.x);
          audio.play('foley/cloth-3', { volume: 0.2, pan });
          audio.play('foley/glass-2', { volume: 0.1, rate: 0.8, delay: 0.16, pan });
        });
        this.flock = new Flock(this);
        hidden.push(...this.figures.meshes, this.flock.mesh);
      }
      // ULTRA draws depth and normals first, with programs of its own: a switch in mid-session compiles only what is
      // on screen, and these are hidden
      let ultra = rm.ultra;
      rm.onQuality(() => {
        if (rm.ultra === ultra) return;
        ultra = rm.ultra;
        if (ultra) for (const o of hidden) void rm.precompile(o, sm.scene, sm.rig.camera, 'normals', true);
      });
    }
    const post: Record<string, number> = {};
    for (const k of POST_SCALARS) post[k] = rm.post[k].value;
    this.baseline = {
      post,
      flashColor: rm.post.flashColor.value.clone(),
      ambience: 1,
      keyColor: '#FFE9CF',
      keyIntensity: 1,
      keyAngle: 0.3,
    };
  }

  get camera(): THREE.PerspectiveCamera {
    return this.sm.rig.camera;
  }

  /** Spawn a particle burst (world space). */
  burst(o: BurstOptions): void {
    if (!this.pools) {
      this.sim?.burst(o, this.density);
      return;
    }
    const pool = this.pools[o.blend ?? 'add'];
    const count = this.density < 1 && o.count > 1 ? Math.max(1, Math.round(o.count * this.density)) : o.count;
    emitBurst(pool, o, count);
  }

  /**
   * A blow in the air: what is loose within `radius` of `at` is thrown away from it (`speed` at the centre), and
   * the fragments lying on the table hop. Felt only by simulated particles.
   */
  gust(at: Vec3In, speed = 4, radius = 3): void {
    this.sim?.gust(toVec3(at, this.projected), speed, radius);
  }

  /**
   * Screen-space shockwave: a ring of refracted air expands from the screen position of `at` (world space).
   * One ring at a time (a new one replaces the old); costs nothing while idle.
   */
  screenShock(at: Vec3In, o: ShockOptions = {}): void {
    const p = this.rm.post;
    const v = toVec3(at, this.projected).project(this.camera);
    p.shockCenter.value.set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5);
    const duration = o.duration ?? 0.5;
    gsap.killTweensOf(p.shock);
    gsap.killTweensOf(p.shockRadius);
    p.shock.value = (o.strength ?? 0.03) * (this.sm.rig.calm ? 0.35 : 1);
    p.shockRadius.value = 0.03;
    gsap.to(p.shockRadius, { value: o.radius ?? 0.85, duration, ease: 'power2.out' });
    gsap.to(p.shock, { value: 0, duration, ease: 'power1.in' });
  }

  /**
   * Boot warm-up: effects whose materials are only built on demand, staged once so their programs exist
   * before a match (three keeps them for the session, see RendererManager.retainShaders). Add the group to the
   * scene before the boot precompile, call `endWarmup()` once the curtain lifts.
   */
  warmup(): THREE.Group {
    this.sim?.warm();
    const g = new THREE.Group();
    g.name = 'vfx-warmup';
    this.kitTemplates?.root.removeFromParent();
    this.warmFx?.dispose();
    this.warmFx = this.stageWarmEffects(g);
    this.doubles?.rehearse(true);
    return g;
  }

  endWarmup(): void {
    this.doubles?.rehearse(false);
    this.kitTemplates?.root.removeFromParent();
    this.warmFx?.dispose();
    this.warmFx = null;
  }

  /**
   * One instance of each program that used to compile on its first use mid-match, parked under the floor with every
   * intensity and opacity at 0. The scope is disposed in `endWarmup()`; what the effect kits need stays (`stageKit`).
   */
  private stageWarmEffects(g: THREE.Group): FxScope {
    const fx = this.scope();
    const park = fx.add(new THREE.Group(), g);
    park.name = 'vfx-warmup-park';
    park.position.y = -50;
    park.add(
      makeCrescentArc(fx, uniform(0), 1, 1.5, Math.PI, '#FFFFFF', '#808080').mesh,
      makeSplitHalf(fx, 1, '#FFFFFF').mesh,
      makePedestalBrand(fx, '#FFFFFF', '#808080').mesh,
    );
    if (!DEVICE.handheld) warmAuraRocks(fx, park);
    const blank = fx.track(blankPrint());
    // the cutscene kit: both apparition programs and the anamorphic flare
    warmApparitions(fx, park, blank);
    park.add(createFlare(fx, [0, 0, 0]).mesh);
    this.kitTemplates ??= this.stageKit();
    park.add(this.kitTemplates.root);
    return fx;
  }

  /**
   * One effect of every kind, kept for the whole session and detached between one boot and the next. three (r187)
   * forgets how a program is put together with the last thing drawn with it, even if the GPU still has it: as long as
   * these exist, an effect asked for in the middle of a blow is on the screen in that very frame (see shared.ts).
   */
  private stageKit(): FxScope {
    const kit = this.scope(new THREE.Group());
    const { root } = kit;
    root.name = 'kit-templates';
    for (const mesh of samples(kit.track(blankPrint()))) {
      kit.track(mesh.geometry);
      kit.track(mesh.material as THREE.Material);
      root.add(mesh);
    }
    warmSignatureKit(kit, root);
    if (this.doubles) warmFlights(kit, root);
    // the volumes (fire, smoke, mist, heat haze), and the bake of their noise
    if (!DEVICE.handheld) warmVolumes(kit, root);
    return kit;
  }

  /** Register a per-frame callback; returns an unsubscribe function. */
  onUpdate(fn: (dt: number, t: number) => void): () => void {
    this.updatables.add(fn);
    return () => this.updatables.delete(fn);
  }

  /** Register a choreography timeline that hit-stop should slow down. Returns unregister. */
  registerSlowable(anim: gsap.core.Animation, options?: { preserveCues: boolean }): () => void {
    this.slowables.set(anim, options?.preserveCues ?? false);
    if (this.hitStopLeft > 0 || this.warp !== 1) anim.timeScale(this.slowScale());
    return () => {
      this.slowables.delete(anim);
      // (one that has ended, or was killed, has no parent: a new rate would put it back on the clock)
      if (anim.parent) anim.timeScale(1);
    };
  }

  private syncSlowables(): void {
    // A hit on the card can fire before GSAP visits the prop on this tick.
    // timeScale catches that second timeline up to the parent clock and
    // suppresses callbacks by default, losing the very contact that caused
    // the freeze. Let those timelines deliver their sparks and sound once.
    for (const [anim, preserveCues] of this.slowables) {
      // On the last tick GSAP skips realignment. Changing the rate there
      // would send a finished prop backwards through its fade and removal.
      if (preserveCues && anim.rawTime() >= anim.totalDuration()) continue;
      anim.timeScale(this.slowScale(), !preserveCues);
    }
  }

  /**
   * Hit-stop: freeze-frame feel on big impacts. Slows the registered choreography timelines
   * and the particle clock to `scale` for `duration` real seconds.
   * (Per-timeline timeScale keeps playheads continuous; the global timeline is never touched.)
   */
  hitStop(duration = 0.07, scale = 0.04): void {
    this.hitStopLeft = Math.max(this.hitStopLeft, duration);
    this.hitStopScale = scale;
    this.syncSlowables();
  }

  private endHitStop(): void {
    this.hitStopLeft = 0;
    this.syncSlowables();
  }

  /** Current playback rate of the slowable timelines: hit-stop × speed ramp. */
  private slowScale(): number {
    return (this.hitStopLeft > 0 ? this.hitStopScale : 1) * this.warp;
  }

  /** Current speed-ramp factor (1 = real time). */
  get timeWarp(): number {
    return this.warp;
  }

  /**
   * Speed ramp: the registered choreography timelines and the particle clock run at `scale` (0.05..4) until it is
   * set again. Cutscenes tween it through `FxScope.ramp()`; `restoreEnv()` puts it back to 1.
   */
  setTimeWarp(scale: number): void {
    const v = Math.min(4, Math.max(0.05, scale));
    if (v === this.warp) return;
    this.warp = v;
    this.syncSlowables();
  }

  /** Create a scoped toolkit: everything it spawns is cleaned up by `dispose()`. */
  scope(staging?: THREE.Group): FxScope {
    return new FxScope(this, staging);
  }

  /** Tween every environment knob back to the baseline. */
  restoreEnv(duration = 0.6): void {
    const b = this.baseline;
    for (const k of POST_SCALARS) {
      const u = this.rm.post[k];
      gsap.killTweensOf(u);
      gsap.to(u, { value: b.post[k]!, duration, ease: 'power2.out' });
    }
    this.sm.rig.level(duration);
    gsap.killTweensOf(this.rm.post.flashColor.value);
    this.rm.post.flashColor.value.copy(b.flashColor);
    this.sm.setAmbience(b.ambience, duration);
    this.sm.key.setIntensity(b.keyIntensity, duration);
    this.sm.key.setAngle(b.keyAngle, duration);
    this.sm.key.resetAim();
    this.sm.rig.parallax = 1;
    this.sm.rig.breathing = 1;
    this.timeScale = 1;
    this.warp = 1;
    this.endHitStop();
  }

  /** Remove every live effect immediately (used when leaving a screen). */
  clearAll(): void {
    physics.clear();
    this.sim?.clear();
    this.pools?.add.clear();
    this.pools?.alpha.clear();
    this.lights.clear();
    this.cracks.clear();
    this.figures?.clear();
    this.doubles?.clear();
    // (not the flock: whoever comes next takes it from where it is, or sends it home)
  }

  /** Call once per frame with real (unscaled) dt. */
  update(dt: number, t: number): void {
    if (this.hitStopLeft > 0) {
      this.hitStopLeft -= dt;
      if (this.hitStopLeft <= 0) this.endHitStop();
    }
    const scale = this.slowScale() * this.timeScale;
    this.simTime.value += dt * scale;
    // attract-mode cuts: the camera rig asks for the dip to black, the post chain draws it
    this.rm.post.curtain.value = this.sm.rig.fade;
    for (const fn of this.updatables) fn(dt * scale, t);
    this.doubles?.update();
    // people keep the time of whoever directs them: while the world stands still a duel tells them to get up and go in.
    // Only a hit-stop holds them too
    this.figures?.update(dt * this.timeScale * (this.hitStopLeft > 0 ? this.hitStopScale : 1));
    this.flock?.update(dt * scale);
    // before the particles: they read where the slabs are and how fast they move
    physics.step(dt * scale);
    this.sim?.step(dt * scale, this.warmFx !== null);
    this.pools?.add.flush();
    this.pools?.alpha.flush();
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   FxScope — the toolkit handed to archetypes and cinematics.
   Every mesh, tween, voice and per-frame hook created through a scope is
   tracked, so skipping a cinematic (scope.dispose()) leaves nothing behind.
   ────────────────────────────────────────────────────────────────────────── */
export interface StreamOptions extends BurstOptions {
  /** Particles per second (count is ignored). */
  rate: number;
  /** Seconds; omit for until-stopped. */
  duration?: number;
}

export interface JoltOptions {
  /** Where the blow comes from (the near edge lifts first). Default: the pedestal. */
  from?: THREE.Vector3;
  /** World-space lift (units). */
  height?: number;
  /** Random tilt amplitude (radians). */
  tilt?: number;
  duration?: number;
  delay?: number;
}

export class FxScope {
  readonly vfx: VFXManager;
  private handles = new Set<FxHandle>();
  private animations = new Set<gsap.core.Animation>();
  private objects = new Set<THREE.Object3D>();
  private disposables = new Set<{ dispose(): void }>();
  private voices = new Set<Voice>();
  /** The edited effects stem already includes this scope's individual cues. */
  hasEffectsTrack = false;
  /** The pool's lamps this scope lit, and how to put each out. */
  private lamps = new Map<THREE.PointLight, () => void>();
  private unsubs = new Set<() => void>();
  private restores: (() => void)[] = [];
  private disposed = false;

  constructor(vfx: VFXManager, private staging?: THREE.Group) {
    this.vfx = vfx;
  }

  get camera(): THREE.PerspectiveCamera {
    return this.vfx.camera;
  }

  get root(): THREE.Group {
    return this.staging ?? this.vfx.root;
  }

  /** A prepared scope owns detached props until the draw is confirmed. */
  activate(): void {
    if (!this.staging || this.disposed) return;
    for (const child of this.staging.children.slice()) this.vfx.root.add(child);
    this.staging = undefined;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Include hidden effects and attachments on the slab. Each parent covers its whole subtree. */
  stageEffects(firstEffect: number): void {
    if (this.disposed || !this.vfx.onStageEffects) return;
    const effects = new Set(this.objects);
    for (const h of this.handles) effects.add(h.object);
    // Ribbons and borrowed replicas can be added directly during the synchronous choreography setup.
    const children = this.root.children;
    for (let i = firstEffect; i < children.length; i++) effects.add(children[i]);
    const roots = [...effects].filter((o) => {
      for (let parent = o.parent; parent; parent = parent.parent) {
        if (effects.has(parent)) return false;
      }
      return true;
    });
    if (roots.length) this.vfx.onStageEffects(roots);
  }

  private handle<T extends FxHandle>(h: T): T {
    if (this.disposed) {
      h.dispose();
      return h;
    }
    this.handles.add(h);
    void h.done.then(() => this.handles.delete(h));
    return h;
  }

  /* ── registration ───────────────────────────────────────────── */

  /** Add a custom object to the FX root (or `parent`); removed + geometry disposed on scope dispose. */
  add<T extends THREE.Object3D>(obj: T, parent: THREE.Object3D = this.root): T {
    parent.add(obj);
    this.objects.add(obj);
    return obj;
  }

  /** Remove (and dispose geometry of) a custom object early. */
  remove(obj: THREE.Object3D): void {
    obj.removeFromParent();
    obj.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g && !this.disposables.has(o)) o.dispose();
      if (g && !o.userData.sharedGeometry && !this.disposables.has(g)) g.dispose();
    });
    this.objects.delete(obj);
  }

  /** Track anything with dispose() (materials, textures...). */
  track<T extends { dispose(): void }>(d: T): T {
    this.disposables.add(d);
    return d;
  }

  /** gsap.to, killed on dispose. */
  tween(target: gsap.TweenTarget, vars: gsap.TweenVars): gsap.core.Tween {
    const t = gsap.to(target, vars);
    this.animations.add(t);
    return t;
  }

  fromTo(target: gsap.TweenTarget, from: gsap.TweenVars, to: gsap.TweenVars): gsap.core.Tween {
    const t = gsap.fromTo(target, from, to);
    this.animations.add(t);
    return t;
  }

  /** A gsap timeline killed on dispose. */
  timeline(vars?: gsap.TimelineVars): gsap.core.Timeline {
    const tl = gsap.timeline(vars);
    this.animations.add(tl);
    return tl;
  }

  /** Per-frame hook (scaled dt), removed on dispose. Returns an unsubscribe function. */
  onUpdate(fn: (dt: number, t: number) => void): () => void {
    const un = this.vfx.onUpdate(fn);
    this.unsubs.add(un);
    return () => {
      un();
      this.unsubs.delete(un);
    };
  }

  /** Register a function that runs on dispose (restore something you changed). */
  onDispose(fn: () => void): void {
    this.restores.push(fn);
  }

  /* ── particles ──────────────────────────────────────────────── */

  burst(o: BurstOptions): void {
    if (!this.disposed) this.vfx.burst(o);
  }

  /** Continuous emission at `rate` per second; returns stop(). */
  stream(o: StreamOptions): () => void {
    let acc = 0;
    let elapsed = 0;
    const stop = this.onUpdate((dt) => {
      elapsed += dt;
      acc += dt * o.rate;
      const n = Math.floor(acc);
      if (n > 0) {
        acc -= n;
        this.vfx.burst({ ...o, count: n });
      }
      if (o.duration !== undefined && elapsed >= o.duration) stop();
    });
    return stop;
  }

  /** A blow in the air (see `VFXManager.gust`). */
  gust(at: Vec3In, speed?: number, radius?: number): void {
    if (!this.disposed) this.vfx.gust(at, speed, radius);
  }

  /**
   * A pull on everything loose around a point: particles, fragments, smoke. `pull` is the acceleration at the
   * centre, `swirl` the share of it that turns around the vertical. Change the fields of the returned well while
   * it lasts; `release()` (or the end of the scope) lets everything go.
   */
  well(at: Vec3In, o: { radius?: number; pull?: number; swirl?: number } = {}): Well & { release(): void } {
    const well: Well = { at: toVec3(at), radius: o.radius ?? 4, pull: o.pull ?? 20, swirl: o.swirl ?? 0.4 };
    const release = this.vfx.sim?.well(well) ?? (() => {});
    this.onDispose(release);
    return Object.assign(well, { release });
  }

  /* ── mesh effects ───────────────────────────────────────────── */

  /** A ring that expands from a point. A wide one that runs along the table is a blow too: what lies there hops. */
  shockwave(at: Vec3In, o?: ShockwaveOptions): FxHandle<THREE.Mesh> {
    const radius = o?.radius ?? 2.5;
    if (o?.facing === 'y' && !o.delay && radius >= 1.4) this.gust(at, Math.min(4.5, radius), radius * 0.9);
    return this.handle(shockwave(this.vfx.root, this.camera, at, o));
  }

  slash(at: Vec3In, o?: SlashOptions): FxHandle<THREE.Mesh> {
    return this.handle(slash(this.vfx.root, this.camera, at, o));
  }

  beam(from: Vec3In, to: Vec3In, o?: BeamOptions): FxHandle<THREE.Mesh> {
    return this.handle(beam(this.vfx.root, from, to, o));
  }

  pillar(at: Vec3In, o?: PillarOptions): FxHandle<THREE.Mesh> {
    return this.handle(pillar(this.vfx.root, at, o));
  }

  sphere(at: Vec3In, o?: SphereOptions): FxHandle<THREE.Mesh> {
    return this.handle(sphere(this.vfx.root, at, o));
  }

  bolt(from: Vec3In, to: Vec3In, o?: BoltOptions): FxHandle<THREE.Group> {
    return this.handle(bolt(this.vfx.root, from, to, o));
  }

  crack(at: Vec3In, o?: CrackOptions): FxHandle<THREE.Mesh> {
    return this.handle(crack(this.vfx.root, at, o));
  }

  ghost(slab: Slab, o?: GhostOptions): ReturnType<typeof ghost> {
    return this.handle(ghost(this.vfx.root, slab, o));
  }

  /** Additive glow material for custom meshes (tracked). */
  glowMaterial(o: Parameters<typeof glowMaterial>[0]): GlowMaterialHandle {
    const h = glowMaterial(o);
    this.track(h.material);
    return h;
  }

  /** Ribbon trail following `target`; returns stop(fade) which fades it out and removes it. */
  trail(target: THREE.Object3D, o: TrailOptions = {}): (fade?: number) => void {
    const ribbon = new Ribbon(target, o);
    this.vfx.root.add(ribbon.mesh);
    this.track(ribbon);
    const un = this.onUpdate(() => ribbon.update(this.camera));
    let stopped = false;
    return (fade = 0.3) => {
      if (stopped) return;
      stopped = true;
      this.tween(ribbon.opacity, {
        value: 0,
        duration: fade,
        onComplete: () => {
          un();
          ribbon.dispose();
          this.disposables.delete(ribbon);
        },
      });
    };
  }

  /* ── light ──────────────────────────────────────────────────── */

  light(at: Vec3In, o?: LightOptions): THREE.PointLight {
    const l = this.vfx.lights.flash(at, o);
    this.lamps.set(l, this.vfx.lights.quench(l));
    return l;
  }

  /* ── screen & room ──────────────────────────────────────────── */

  /** Local exposure for compositions with a lit portrait. Only affects this scope. */
  flashGain = 1;

  /** Additive screen flash. */
  flash(color: THREE.ColorRepresentation = '#FFF4E0', strength = 0.8, duration = 0.35): void {
    if (this.flashGain === 0) return;
    const p = this.vfx.rm.post;
    p.flashColor.value.set(color);
    gsap.killTweensOf(p.flash);
    p.flash.value = strength * this.flashGain;
    this.tween(p.flash, { value: 0, duration, ease: 'power2.out' });
  }

  /** Tween a post-processing knob (restored by the director at the end). */
  post(key: PostScalarKey, value: number, duration = 0.3, ease = 'power2.out'): gsap.core.Tween {
    const u = this.vfx.rm.post[key];
    gsap.killTweensOf(u);
    return this.tween(u, { value, duration, ease });
  }

  shake(trauma = 0.5): void {
    this.vfx.sm.rig.addTrauma(trauma);
  }

  /** Screen-space shock ring (refraction) expanding from a world position. */
  shock(at: Vec3In, o?: ShockOptions): void {
    if (!this.disposed) this.vfx.screenShock(at, o);
  }

  /** Light pooling at the edges of the frame in `color` (restored by the director). */
  edgeGlow(color: THREE.ColorRepresentation, value: number, duration = 0.3, ease = 'power2.out'): gsap.core.Tween {
    this.vfx.rm.post.edgeColor.value.set(color);
    return this.post('edgeGlow', value, duration, ease);
  }

  fov(delta = 4): void {
    this.vfx.sm.rig.punchFov(delta);
  }

  /**
   * Speed ramp (slow motion / overcrank) of the choreography and the particles: eases to `scale` in `inDur` real
   * seconds, holds `hold`, eases back to 1 in `outDur` (omit `hold` to stay until the next ramp). Real time, so a
   * ramp is never slowed by itself; restored to 1 by the director (and on dispose).
   */
  ramp(scale: number, o: { in?: number; hold?: number; out?: number; ease?: string } = {}): gsap.core.Timeline {
    const v = this.vfx;
    const proxy = { s: v.timeWarp };
    const apply = () => v.setTimeWarp(proxy.s);
    const tl = this.timeline();
    tl.to(proxy, { s: scale, duration: Math.max(0.001, o.in ?? 0.12), ease: o.ease ?? 'power2.out', onUpdate: apply });
    if (o.hold !== undefined) tl.to(proxy, { s: 1, duration: Math.max(0.001, o.out ?? 0.25), ease: 'power2.in', onUpdate: apply }, `+=${o.hold}`);
    if (!this.warpRestore) {
      this.warpRestore = true;
      this.onDispose(() => v.setTimeWarp(1));
    }
    return tl;
  }
  private warpRestore = false;

  /** Cinemascope bars 0..1 (restored by the director). */
  letterbox(value: number, duration = 0.45, ease = 'power3.inOut'): gsap.core.Tween {
    return this.post('letterbox', value, duration, ease);
  }

  /**
   * Dip to black for a hard cut: closes in `close` s, holds `hold`, opens in `open` (real time). Reuses the
   * camera rig's curtain (only the attract mode drives it otherwise); always reopened on dispose.
   */
  dip(o: { close?: number; hold?: number; open?: number; depth?: number } = {}): gsap.core.Timeline {
    const rig = this.vfx.sm.rig;
    const tl = this.timeline();
    tl.to(rig, { fade: o.depth ?? 1, duration: Math.max(0.001, o.close ?? 0.06), ease: 'power2.in' });
    tl.to(rig, { fade: 0, duration: Math.max(0.001, o.open ?? 0.14), ease: 'power2.out' }, `+=${o.hold ?? 0.04}`);
    if (!this.dipRestore) {
      this.dipRestore = true;
      this.onDispose(() => {
        rig.fade = 0;
      });
    }
    return tl;
  }
  private dipRestore = false;

  hitStop(duration = 0.07, scale = 0.04): void {
    this.vfx.hitStop(duration, scale);
  }

  /** Room lights (hemi, side spots, slits) 0..1. */
  ambience(level: number, duration = 0.4): void {
    this.vfx.sm.setAmbience(level, duration);
  }

  /** Motorised key spotlight over the pedestal. */
  key(o: { color?: THREE.ColorRepresentation; intensity?: number; angle?: number; duration?: number; aim?: Vec3In }): void {
    const k = this.vfx.sm.key;
    const d = o.duration ?? 0.35;
    if (o.color !== undefined) k.setColor(`#${new THREE.Color(o.color).getHexString()}`, d);
    if (o.intensity !== undefined) k.setIntensity(o.intensity, d);
    if (o.angle !== undefined) k.setAngle(o.angle, d);
    if (o.aim !== undefined) k.aimAt(toVec3(o.aim));
  }

  /** Atmospheric haze reacting to a flash. */
  haze(color: THREE.ColorRepresentation, strength = 1, duration = 1.2): void {
    this.vfx.sm.hazePulse(`#${new THREE.Color(color).getHexString()}`, strength, duration);
  }

  pedestalGlow(color: THREE.ColorRepresentation, intensity = 3, duration = 0.3): void {
    this.vfx.sm.pedestal.setGlow(`#${new THREE.Color(color).getHexString()}`, intensity, duration);
  }

  pedestalKick(amount = 6, duration = 1.2): void {
    this.vfx.sm.pedestal.kick(amount, duration);
  }

  /** Camera move (named pose or custom). The director restores the camera afterwards. */
  cameraTo(pose: PoseName | CameraPose, o: { duration?: number; ease?: string } = {}): Promise<void> {
    return this.vfx.sm.rig.goTo(pose, o);
  }

  /**
   * Physically jolt an object (e.g. slabs already on the table): lift + tilt + settle.
   * The original transform is restored exactly at the end or on dispose.
   */
  jolt(obj: THREE.Object3D, o: JoltOptions = {}): void {
    const h = o.height ?? 0.25;
    const tilt = o.tilt ?? 0.08;
    const dur = o.duration ?? 0.6;
    const tl = this.timeline({ delay: o.delay ?? 0 });
    // the jolt follows hit-stop and speed ramps like the choreography that triggered it
    const unslow = this.vfx.registerSlowable(tl);
    tl.eventCallback('onComplete', unslow);
    this.onDispose(unslow);
    // a slab in its slot has weight: the blow throws it, the table and the slot's magnets do the rest
    if (h > 0 && physics.lies(obj)) {
      tl.call(() => {
        const back = physics.hop(obj, { height: h, tilt, duration: dur, from: o.from });
        if (back) this.onDispose(back);
      }, [], 0.001);
      return;
    }
    const p0 = obj.position.clone();
    const r0 = obj.rotation.clone();
    tl.to(obj.position, { y: p0.y + h, duration: dur * 0.22, ease: 'power2.out' });
    tl.to(
      obj.rotation,
      { x: r0.x + (Math.random() - 0.5) * tilt, z: r0.z + (Math.random() - 0.5) * tilt, duration: dur * 0.22, ease: 'power2.out' },
      0,
    );
    tl.to(obj.position, { y: p0.y, duration: dur * 0.5, ease: 'bounce.out' });
    tl.to(obj.rotation, { x: r0.x, z: r0.z, duration: dur * 0.5, ease: 'elastic.out(1, 0.4)' }, '<');
    tl.set(obj.position, { x: p0.x, y: p0.y, z: p0.z });
    this.onDispose(() => {
      obj.position.copy(p0);
      obj.rotation.copy(r0);
    });
  }

  /** Play an SFX (stopped with a short fade if the scope is disposed). */
  sfx(key: string, opts?: PlayOptions): Voice | null {
    if (this.disposed || this.hasEffectsTrack) return null;
    const v = this.vfx.audio.play(key, opts);
    if (v) {
      this.voices.add(v);
      // The selected take, playback rate and offset all affect the actual end.
      v.onended = () => this.voices.delete(v);
    }
    return v;
  }

  /** Random helper (number or [min, max]). */
  rnd(r: Range): number {
    return rnd(r);
  }

  /** Kill everything this scope created. Safe to call twice. */
  dispose(opts: { stopSounds?: boolean } = {}): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const a of this.animations) a.kill();
    this.animations.clear();
    for (const un of this.unsubs) un();
    this.unsubs.clear();
    for (const h of [...this.handles]) h.dispose();
    this.handles.clear();
    // Nested groups can share a geometry or be registered themselves. Collect each owned
    // geometry once. Shared meshes leave disposal to their owner (e.g. the volume box persists).
    const collect = (o: THREE.Object3D) => {
      const g = (o as THREE.Mesh).geometry;
      // Three also owns bindings on the mesh, including when its material or
      // geometry outlives the effect. The Set handles nested registrations.
      if (g) this.disposables.add(o);
      if (g && !o.userData.sharedGeometry) this.disposables.add(g);
    };
    for (const o of this.objects) {
      o.removeFromParent();
      o.traverse(collect);
    }
    this.objects.clear();
    for (const d of this.disposables) d.dispose();
    this.disposables.clear();
    for (const quench of this.lamps.values()) quench();
    this.lamps.clear();
    if (opts.stopSounds !== false) for (const v of this.voices) v.stop(0.15);
    this.voices.clear();
    for (const r of this.restores) r();
    this.restores = [];
  }
}
