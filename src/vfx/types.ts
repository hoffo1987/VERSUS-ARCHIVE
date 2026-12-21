import type * as THREE from 'three/webgpu';
import type { Slab } from '../engine/SlabFactory';
import type { SceneManager } from '../engine/SceneManager';
import type { CharacterData, Rarity } from '../data/roster';
import type { FxScope, VFXManager } from './VFXManager';
import type { CinematicAudio } from '../engine/CinematicAudio';

/**
 * Everything an entrance (archetype or mythic cinematic) needs.
 *
 * CONTRACT for every EntranceFn:
 *  - When called, `slab.group` already sits at the rest pose (ctx.rest) and is INVISIBLE;
 *    `slab.body` is at identity. Build the choreography into `tl` (do not play it yourself).
 *  - Reveal the slab inside the timeline: `tl.set(slab.group, { visible: true }, t)`.
 *  - The timeline must END with `slab.group` back at ctx.rest (position + rotation, scale 1)
 *    and `slab.body` at identity (position 0, rotation 0, scale 1).
 *  - Spawn everything through `fx` (particles, meshes, lights, sounds, tweens, custom meshes via
 *    fx.add, per-frame hooks via fx.onUpdate). Timed spawns go through `tl.call(() => ..., [], t)`.
 *    Never add lights to the scene; use fx.light(). Never allocate inside per-frame hooks.
 *  - Durations: archetypes 0.8–1.2 s; mythic cinematics are mini-cutscenes of 4.6–6.6 s (timeline time, built
 *    with the cutscene kit in ./cutscene: camera shots and hard cuts, letterbox, speed ramps, apparition, cut-in).
 *  - Time sounds to the gesture. Personal entrances use a prop score and, where appropriate,
 *    the archetype recording (`character.vfx.sfxKey`) at the signature moment.
 *  - Leave post/ambience/key light wherever you like: the director restores them afterwards.
 */
export interface EntranceContext {
  fx: FxScope;
  vfx: VFXManager;
  sm: SceneManager;
  slab: Slab;
  character: CharacterData;
  rarity: Rarity;
  colors: {
    primary: THREE.Color;
    secondary: THREE.Color;
    primaryHex: string;
    secondaryHex: string;
  };
  /** Final pose of the slab (world space). */
  rest: { position: THREE.Vector3; rotation: THREE.Euler };
  /** Centre of the pedestal disc top (y = PEDESTAL.discTopY). */
  pedestalTop: THREE.Vector3;
  /** Slabs already placed on the table (P1 + P2), e.g. to make them jump. */
  tableSlabs: readonly Slab[];
}

export type EntranceFn = (ctx: EntranceContext, tl: gsap.core.Timeline) => void;

export interface CinematicDef {
  id: string;
  /** Editorial title card shown by the HUD (Italian / original-flavoured). */
  title: string;
  /** «Name — line», written for `owner`. The HUD gets it through `cinematicCard()` (mythicCinematics.ts). */
  subtitle: string;
  /**
   * Roster id of the character the subtitle names (null: it names no one and fits whoever plays it). Any other
   * character that borrows the sequence gets a card under its own name.
   */
  owner: string | null;
  /** Other roster ids the subtitle's line also fits: they get it after their own name instead of their tagline. */
  lineFits?: readonly string[];
  /**
   * Seconds into the cinematic timeline where the title card lands (the climax / hero frame). Until then the HUD
   * only steps back for the cinema; omitted, the card shows as soon as the prelude starts.
   */
  titleAt?: number;
  /** Opt into a title inside the upper cinema bar. The standard title uses the HUD plaque. */
  titleLayout?: 'letterbox';
  /** Optional non-looping music and effects edited to real screen time. */
  soundtrack?: CinematicAudio;
  /** Build only reusable props. Camera, timers, sounds and animation belong in fn. */
  prepare?: (fx: FxScope) => void;
  fn: EntranceFn;
}
