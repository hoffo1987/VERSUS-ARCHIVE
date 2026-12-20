import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { CameraPose } from '../../engine/CameraRig';
import type { EntranceContext } from '../types';
import type { FxScope } from '../VFXManager';
import type { Vec3In } from '../particles';
import { createApparition, portraitTexture, type Apparition, type ApparitionOptions } from './apparition';
import { createFlare, type Flare, type FlareOptions } from './optics';
import { legacyMap, legacyTexture, portraitFile, type LegacyMap } from './legacy';
import { portraitPixels } from '../../engine/SlabFactory';
import {
  caption,
  cutIn,
  focusLines,
  stamp,
  wipe,
  type CaptionOptions,
  type CutInHandle,
  type CutInOptions,
  type FocusLinesOptions,
  type StampOptions,
  type WipeOptions,
} from './overlay';

/** Reuse the exact meshes and materials prepared for this draw. Direct plays build them on demand. */
export function cinematicProps<T extends object>(build: (fx: FxScope) => T): (fx: FxScope) => T {
  const props = new WeakMap<FxScope, T>();
  return (fx) => {
    let result = props.get(fx);
    if (!result) {
      result = build(fx);
      props.set(fx, result);
    }
    return result;
  };
}

export { SHOT, orbit, shift, dollyIn, lerpPose, SLAB_POINT, PEDESTAL_POINT, type OrbitOptions } from './poses';
export { createApparition, portraitTexture, type Apparition, type ApparitionLook, type ApparitionOptions } from './apparition';
export { createFlare, type Flare, type FlareOptions } from './optics';
export { legacyMap, legacyPoint, legacySpan, legacyScale, legacySlab, portraitPoint, type LegacyMap } from './legacy';
export { OVERLAY_FONTS, BAR, overlayRoot, el, type OverlayFont, type CutInHandle, type CutInOptions, type CaptionOptions, type StampOptions } from './overlay';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  CUTSCENE KIT — the grammar of a MYTHIC entrance (see docs/CUTSCENES.md)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  const c = cutscene(ctx, tl);
 *  c.begin();                                    // letterbox closes, the vault holds its breath
 *  c.shot(0.0, SHOT.establishing(), { to: SHOT.establishing({ dist: 9 }), hold: 0.9 });
 *  c.apparition(0.5, { look: 'duotone', in: 0.8, hold: 1.4, out: 0.4 });
 *  c.cutIn(1.6, { focus: [0.48, 0.3], label: 'DOMAIN EXPANSION' });
 *  c.ramp(2.1, 0.25, { in: 0.08, hold: 0.35, out: 0.3 });
 *  c.shot(2.4, SHOT.hero(), { to: SHOT.mythic(), hold: 1.6, roll: -0.12, rollTo: 0 });
 *  c.heroFrame(3.9);
 *
 * Every method schedules on the cutscene timeline at a time in seconds (timeline time, so hit-stop and speed
 * ramps stretch it), and everything it creates belongs to the entrance's FxScope: skipping leaves nothing.
 */
export interface Cut {
  readonly ctx: EntranceContext;
  readonly tl: gsap.core.Timeline;
  /**
   * Portrait URL + pixel size (for cut-ins), and the picture for the giants: the new file seen through the frame of
   * the old one the cinematic was calibrated on (`legacy`, see cutscene/legacy.ts).
   */
  readonly portrait: { url: string; w: number; h: number; texture: THREE.Texture; legacy: LegacyMap };

  /**
   * Opening of every cutscene (t = 0): the cinemascope bars close, pointer parallax and camera breathing calm
   * down so the framing holds. Options: bar amount (default 1) and close duration.
   */
  begin(o?: { letterbox?: number; duration?: number }): void;

  /**
   * A SHOT: hard cut at `t` to `from`, then the camera drifts to `to` over `hold` seconds (no `to`: it holds
   * still). `roll` / `rollTo` are the dutch angle (radians) at the cut / at the end of the hold. `dip` hides the
   * cut with a 2-frame blink.
   */
  shot(t: number, from: CameraPose, o?: { to?: CameraPose; hold?: number; ease?: string; roll?: number; rollTo?: number; dip?: boolean }): void;
  /** Continuous camera move (no cut) from wherever it is. */
  move(t: number, to: CameraPose, duration: number, ease?: string): void;
  /** Dutch angle (radians) over `duration`. */
  roll(t: number, angle: number, duration?: number, ease?: string): void;
  /** Cinemascope bars (0..1). */
  letterbox(t: number, value: number, duration?: number): void;
  /** Dip to black (hard-cut cover). */
  dip(t: number, o?: { close?: number; hold?: number; open?: number; depth?: number }): void;
  /** Speed ramp of the choreography, particles and camera moves: to `scale`, hold, back to 1. */
  ramp(t: number, scale: number, o?: { in?: number; hold?: number; out?: number; ease?: string }): void;

  /**
   * The character appears, huge, in the haze of the vault (their portrait as a spectral projection). Built now,
   * invisible; materialises from `t` over `in` s, holds, dissolves over `out`. `rise` drifts it up (world units
   * over the whole life), `scaleFrom` grows it in. Returns the handle (animate `glitch`, `warp`, `negative`…).
   */
  apparition(
    t: number,
    o?: ApparitionOptions & { in?: number; hold?: number; out?: number; rise?: number; scaleFrom?: number; opacity?: number },
  ): Apparition;
  /** Fighting-game super-art cut-in band with a crop of the portrait (see CutInOptions: calibrate `focus`!). */
  cutIn(t: number, o: Omit<CutInOptions, 'image' | 'imageSize' | 'legacy'>): CutInHandle;
  /** Subtitle typed in the letterbox bar. Returns how long it stays (s). */
  caption(t: number, o: CaptionOptions): number;
  /** Big kinetic lettering. */
  stamp(t: number, o: StampOptions): HTMLDivElement;
  /** Manga focus lines closing on the frame. */
  focusLines(t: number, o?: FocusLinesOptions): void;
  /** Solid panel wipe hiding a hard cut; returns the time the screen is fully covered (cut the camera there). */
  wipe(t: number, o?: WipeOptions): number;
  /** Anamorphic flare at a world point: up in `in`, down over `out`. */
  flare(t: number, at: Vec3In, o?: FlareOptions & { in?: number; out?: number; peak?: number }): Flare;

  /** The vault goes dark: room lights, exposure and key light down (the director restores them). */
  blackout(t: number, o?: { ambience?: number; exposure?: number; key?: number; duration?: number }): void;
  /** Room lights partly back (after a blackout), the key light on the pedestal. */
  lightsUp(t: number, o?: { ambience?: number; exposure?: number; key?: number; duration?: number }): void;
  /** Every slab on the table jumps (staggered from the pedestal outwards). */
  tableQuake(t: number, o?: { height?: number; tilt?: number; duration?: number; stagger?: number }): void;
  /**
   * THE HERO FRAME — the climax lands: key light snaps to a hot narrow cone on the slab, an anamorphic flare, a
   * kintsugi edge pulse, a ground ring, a breath of freeze. Put the title card here (`CinematicDef.titleAt`).
   */
  heroFrame(
    t: number,
    o?: {
      color?: THREE.ColorRepresentation;
      freeze?: number;
      flare?: boolean;
      flareAt?: Vec3In;
      flareColor?: THREE.ColorRepresentation;
      ring?: boolean;
      /** Strength of the full-screen flash (default 0.1: a blink, not a wash; 0 = none). */
      flash?: number;
      /** The glass glint across the slab (default true). */
      sweep?: boolean;
    },
  ): void;
}

/**
 * `calibrated`: what the cinematic's measures (cut-in focus, points on the art) were taken on. The cinematics
 * written before the canonical portraits say nothing and get the old 640×768 frame ('legacy', cutscene/legacy.ts);
 * a new one measures on the file itself and passes 'canonical'.
 */
export function cutscene(ctx: EntranceContext, tl: gsap.core.Timeline, o: { calibrated?: 'legacy' | 'canonical' } = {}): Cut {
  const { fx, vfx, sm, character } = ctx;
  const rig = sm.rig;
  const old = o.calibrated !== 'canonical';
  const slabTex = portraitTexture(ctx.slab);
  const tex = old ? legacyTexture(character, slabTex) : slabTex;
  if (tex !== slabTex) fx.onDispose(() => tex.dispose());
  const [pw, ph] = portraitPixels(tex);
  const legacy = old ? legacyMap(character.id) : { sx: 1, ox: 0, sy: 1, oy: 0 };
  const portrait = { url: portraitFile(character), w: pw, h: ph, texture: tex, legacy };
  const primary = character.vfx.primaryColor;
  const secondary = character.vfx.secondaryColor;
  let slowCam: (() => void) | null = null;

  /** The camera move just started by goTo follows hit-stop and speed ramps like the rest of the cutscene. */
  const syncCamera = () => {
    slowCam?.();
    slowCam = null;
    const tw = rig.moveTween;
    if (tw) slowCam = vfx.registerSlowable(tw);
  };
  fx.onDispose(() => {
    slowCam?.();
    slowCam = null;
  });

  const api: Cut = {
    ctx,
    tl,
    portrait,

    begin(o = {}) {
      tl.call(
        () => {
          rig.parallax = 0.15;
          rig.breathing = 0.35;
          fx.letterbox(o.letterbox ?? 1, o.duration ?? 0.5, 'power3.inOut');
        },
        [],
        0,
      );
    },

    shot(t, from, o = {}) {
      tl.call(
        () => {
          if (o.dip) fx.dip({ close: 0.001, hold: 0.034, open: 0.09 });
          rig.snap(from);
          if (o.roll !== undefined) rig.dutch(o.roll, 0.001);
          if (o.to) {
            void rig.goTo(o.to, { duration: Math.max(0.05, o.hold ?? 1), ease: o.ease ?? 'sine.inOut' });
            syncCamera();
          }
          if (o.rollTo !== undefined) rig.dutch(o.rollTo, Math.max(0.05, o.hold ?? 1), 'sine.inOut');
        },
        [],
        t,
      );
    },

    move(t, to, duration, ease = 'power2.inOut') {
      tl.call(
        () => {
          void rig.goTo(to, { duration, ease });
          syncCamera();
        },
        [],
        t,
      );
    },

    roll(t, angle, duration = 0.4, ease = 'power2.out') {
      tl.call(() => rig.dutch(angle, duration, ease), [], t);
    },

    letterbox(t, value, duration = 0.4) {
      tl.call(() => void fx.letterbox(value, duration), [], t);
    },

    dip(t, o) {
      tl.call(() => void fx.dip(o), [], t);
    },

    ramp(t, scale, o) {
      tl.call(() => void fx.ramp(scale, o), [], t);
    },

    apparition(t, o = {}) {
      const a = createApparition(fx, tex, { ...o, primary, secondary });
      const tin = o.in ?? 0.7;
      const hold = o.hold ?? 1.2;
      const out = o.out ?? 0.45;
      const peak = o.opacity ?? 1;
      a.opacity.value = peak;
      a.mesh.visible = false;
      tl.set(a.mesh, { visible: true }, t);
      tl.fromTo(a.reveal, { value: 0 }, { value: 1, duration: tin, ease: 'power2.out', immediateRender: false }, t);
      tl.to(a.reveal, { value: 0, duration: out, ease: 'power2.in' }, t + tin + hold);
      tl.set(a.mesh, { visible: false }, t + tin + hold + out);
      const life = tin + hold + out;
      if (o.rise) {
        const y0 = a.mesh.position.y;
        tl.fromTo(a.mesh.position, { y: y0 - o.rise / 2 }, { y: y0 + o.rise / 2, duration: life, ease: 'sine.inOut', immediateRender: false }, t);
      }
      if (o.scaleFrom !== undefined) {
        tl.fromTo(a.mesh.scale, { x: o.scaleFrom, y: o.scaleFrom }, { x: 1, y: 1, duration: tin + hold, ease: 'power2.out', immediateRender: false }, t);
      }
      return a;
    },

    cutIn(t, o) {
      return cutIn(fx, tl, t, { ...o, image: portrait.url, imageSize: { w: portrait.w, h: portrait.h }, legacy, primary, secondary });
    },

    caption(t, o) {
      return caption(fx, tl, t, { ...o, primary });
    },

    stamp(t, o) {
      return stamp(fx, tl, t, { ...o, primary });
    },

    focusLines(t, o) {
      focusLines(fx, tl, t, o);
    },

    wipe(t, o) {
      return wipe(fx, tl, t, o);
    },

    flare(t, at, o = {}) {
      const f = createFlare(fx, at, o);
      const peak = o.peak ?? 1;
      tl.fromTo(f.amount, { value: 0 }, { value: peak, duration: o.in ?? 0.06, ease: 'power2.out', immediateRender: false }, t);
      tl.to(f.amount, { value: 0, duration: o.out ?? 0.6, ease: 'power2.in' }, t + (o.in ?? 0.06));
      return f;
    },

    blackout(t, o = {}) {
      const d = o.duration ?? 0.35;
      tl.call(
        () => {
          fx.ambience(o.ambience ?? 0.06, d);
          fx.post('exposure', o.exposure ?? 0.62, d);
          fx.key({ intensity: o.key ?? 0.22, duration: d });
          fx.post('vignette', 1.05, d);
        },
        [],
        t,
      );
    },

    lightsUp(t, o = {}) {
      const d = o.duration ?? 0.4;
      tl.call(
        () => {
          fx.ambience(o.ambience ?? 0.45, d);
          fx.post('exposure', o.exposure ?? 0.95, d);
          fx.key({ intensity: o.key ?? 1.25, duration: d });
        },
        [],
        t,
      );
    },

    tableQuake(t, o = {}) {
      tl.call(
        () => {
          const p = ctx.pedestalTop;
          for (const s of ctx.tableSlabs) {
            const dist = s.group.position.distanceTo(p);
            fx.jolt(s.group, {
              height: o.height ?? 0.22,
              tilt: o.tilt ?? 0.14,
              duration: o.duration ?? 0.6,
              delay: dist * (o.stagger ?? 0.025),
            });
          }
        },
        [],
        t,
      );
    },

    heroFrame(t, o = {}) {
      const color = o.color ?? '#E6B84C';
      const rest = ctx.rest.position;
      tl.call(
        () => {
          const warm = new THREE.Color('#FFE9CF').lerp(new THREE.Color(primary), 0.25);
          fx.key({ color: warm, intensity: 1.75, angle: 0.19, duration: 0.12 });
          const post = vfx.rm.post;
          post.edgeColor.value.set(color);
          for (const u of [post.edgeGlow, post.bloomStrength]) gsap.killTweensOf(u);
          fx.timeline()
            .to(post.edgeGlow, { value: 0.75, duration: 0.08, ease: 'power2.out' }, 0)
            .to(post.edgeGlow, { value: 0.18, duration: 0.9, ease: 'power2.out' }, 0.12)
            .to(post.bloomStrength, { value: 0.95, duration: 0.1, ease: 'power2.out' }, 0)
            .to(post.bloomStrength, { value: 0.7, duration: 0.8, ease: 'power2.out' }, 0.15);
          fx.post('saturation', 1.12, 0.2);
          const flash = o.flash ?? 0.1;
          if (flash > 0) fx.flash('#FFF4E0', flash, 0.26);
          fx.fov(-2.5);
          if (o.freeze !== 0) fx.hitStop(o.freeze ?? 0.1, 0.06);
          if (o.ring !== false) {
            const p = ctx.pedestalTop;
            fx.shockwave([p.x, p.y + 0.02, p.z], { color, radius: 3.4, duration: 0.8, facing: 'y', intensity: 1.6, thickness: 0.035 });
          }
          if (o.sweep !== false) ctx.slab.sweep(0.7, 1.6);
        },
        [],
        t,
      );
      // default: along the plaque's top edge, so the streak never washes out the portrait
      if (o.flare !== false)
        api.flare(t, o.flareAt ?? [rest.x, rest.y + 0.86, rest.z + 0.12], { color: o.flareColor ?? '#FFE2B0', width: 8, height: 0.6, in: 0.05, out: 0.9, peak: 0.85 });
    },
  };
  return api;
}
