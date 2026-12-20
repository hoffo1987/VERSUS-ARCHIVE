import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { Slab } from '../engine/SlabFactory';
import type { CameraPose, PoseName } from '../engine/CameraRig';
import { PEDESTAL, REST_TILT, pedestalAnchor } from '../engine/layout';
import { RARITY } from '../config/rarity';
import type { CharacterData } from '../data/roster';
import type { FxScope, VFXManager } from './VFXManager';
import type { EntranceContext, EntranceFn, CinematicDef } from './types';
import { ARCHETYPE_ENTRANCES } from './archetypes';
import { ENTRANCE_SHOTS, HOLD, type EntranceShot } from './entranceShots';
import { cinematicCard, cinematicOf, loadCinematic } from './mythicCinematics';
import { applySignature, loadSignatures, personalEntrance } from './signatures';
import { prepareLegacyPortrait } from './cutscene/legacy';

export interface EntranceRequest {
  character: CharacterData;
  slab: Slab;
  tableSlabs?: readonly Slab[];
  /** Final slab pose; defaults to hovering above the pedestal, tilted towards the camera. */
  rest?: { position: THREE.Vector3; rotation: THREE.Euler };
  /** Camera pose after the entrance (null = leave it). Default 'reveal'. */
  cameraAfter?: PoseName | CameraPose | null;
  /** 'auto' plays the mythic cinematic when available. */
  mode?: 'auto' | 'archetype';
  /**
   * Called when a mythic title card should appear / disappear. `pending` cards only put the HUD in cinema mode
   * (the chrome steps back); the same card follows without `pending` when the cutscene reaches its title beat.
   */
  onTitle?: (card: MythicCard | null) => void;
  /** Use the personal choreography and props (default true). False shows the bare archetype. */
  signature?: boolean;
  /** Dev (FX lab): play this mythic cinematic instead of the character's own. */
  cinematicId?: string;
}

export interface MythicCard {
  title: string;
  subtitle: string;
  /** cinema mode only: the card itself lands later (`CinematicDef.titleAt`) */
  pending?: boolean;
}

export interface EntranceHandle {
  readonly kind: 'archetype' | 'personal' | 'mythic';
  readonly cinematic: CinematicDef | null;
  /** Total seconds (prelude, choreography, hold). */
  readonly duration: number;
  readonly done: Promise<void>;
  readonly finished: boolean;
  skip(): void;
}

const WARM = new THREE.Color('#FFE9CF');

function missed(err: unknown): undefined {
  console.warn('[EntranceDirector] choreography not fetched', err);
}

/** Only mythics have a cinematic of their own. */
function ownCinematic(c: CharacterData): string | undefined {
  return c.rarity === 'mythic' ? c.vfx.mythicCinematicId : undefined;
}

/**
 * Plays a character's reveal: rarity prelude (pedestal, key light, chimes) →
 * personal choreography (archetype fallback) or mythic cinematic → a held beat on
 * the character → settle + environment restore.
 * Every effect lives in an FxScope, so `skip()` always leaves a clean table.
 */
export class EntranceDirector {
  private readonly vfx: VFXManager;
  private current: InternalHandle | null = null;
  private readonly upcoming = new Map<string, { id: string; fx?: FxScope }>();

  constructor(vfx: VFXManager) {
    this.vfx = vfx;
  }

  get active(): EntranceHandle | null {
    return this.current && !this.current.finished ? this.current : null;
  }

  /**
   * Fetch the code a character's entrance runs on: its cinematic for a mythic, the signatures for everyone else.
   * Await it before `play`, which takes what is here. Never rejects: without its cinematic a mythic enters like
   * everyone else, without its signature a character enters on the bare archetype.
   */
  async load(character: CharacterData, cinematicId = ownCinematic(character)): Promise<void> {
    // the cinematic's giants are drawn in the frame it was calibrated on (cutscene/legacy.ts), cut while it downloads
    const legacy = cinematicId === undefined ? null : prepareLegacyPortrait(character);
    const cinematic = cinematicId === undefined ? undefined : await loadCinematic(cinematicId).catch(missed);
    if (!cinematic) await this.loadSignatures();
    else await legacy;
  }

  loadSignatures(): Promise<void> {
    return loadSignatures().catch(missed);
  }

  /** Only upcoming draws and the spare are candidates. Never run the timeline speculatively. */
  prepare(character: CharacterData): void {
    const id = ownCinematic(character);
    if (!id || this.upcoming.has(character.id)) return;
    const slot: { id: string; fx?: FxScope } = { id };
    this.upcoming.set(character.id, slot);
    void prepareLegacyPortrait(character);
    void loadCinematic(id).then((def) => {
      if (!def?.prepare || this.upcoming.get(character.id) !== slot) return;
      const fx = this.vfx.scope(new THREE.Group());
      try {
        def.prepare(fx);
        fx.stageEffects(0);
        slot.fx = fx;
      } catch (err) {
        fx.dispose();
        console.warn('[EntranceDirector] prop preparation skipped', err);
      }
    }, missed);
  }

  discardPrepared(): void {
    for (const slot of this.upcoming.values()) slot.fx?.dispose();
    this.upcoming.clear();
  }

  /** Resolve which choreography a character uses, among those already fetched. */
  static resolve(
    character: CharacterData,
    mode: 'auto' | 'archetype' = 'auto',
    override?: string,
    personal = true,
  ): { fn: EntranceFn; cinematic: CinematicDef | null; shot?: EntranceShot } {
    const def = cinematicOf(override) ?? (mode === 'auto' ? cinematicOf(ownCinematic(character)) : undefined);
    if (def) return { fn: def.fn, cinematic: def };
    if (mode === 'auto' && personal && character.rarity !== 'mythic') {
      const entry = personalEntrance(character);
      if (entry) return { ...entry, cinematic: null };
    }
    return { fn: ARCHETYPE_ENTRANCES[character.vfx.archetype], cinematic: null };
  }

  play(req: EntranceRequest): EntranceHandle {
    this.current?.skip();
    const slot = this.upcoming.get(req.character.id);
    this.upcoming.delete(req.character.id);
    const h = new InternalHandle(this.vfx, req, slot);
    this.current = h;
    return h;
  }

  skipActive(): void {
    this.current?.skip();
  }
}

class InternalHandle implements EntranceHandle {
  readonly kind: EntranceHandle['kind'];
  readonly cinematic: CinematicDef | null;
  readonly duration: number;
  readonly done: Promise<void>;
  finished = false;
  private landed = false;
  private resolveDone!: () => void;
  private readonly vfx: VFXManager;
  private readonly req: EntranceRequest;
  private readonly ctx: EntranceContext;
  private readonly master: gsap.core.Timeline;
  private settleTimer: gsap.core.Tween | null = null;
  private unregisterSlow: () => void = () => {};

  constructor(vfx: VFXManager, req: EntranceRequest, slot?: { id: string; fx?: FxScope }) {
    this.vfx = vfx;
    this.req = req;
    this.done = new Promise((r) => (this.resolveDone = r));
    const { character, slab } = req;
    const { fn, cinematic, shot: personalShot } = EntranceDirector.resolve(character, req.mode, req.cinematicId, req.signature);
    this.cinematic = cinematic;
    this.kind = cinematic ? 'mythic' : personalShot ? 'personal' : 'archetype';

    const rest = req.rest ?? { position: pedestalAnchor(), rotation: new THREE.Euler(REST_TILT, 0, 0) };
    const prepared = slot && slot.id === cinematic?.id ? slot.fx : undefined;
    if (!prepared) slot?.fx?.dispose();
    const fx = prepared ?? vfx.scope();
    fx.activate();
    const primary = new THREE.Color(character.vfx.primaryColor);
    const secondary = new THREE.Color(character.vfx.secondaryColor);
    this.ctx = {
      fx,
      vfx,
      sm: vfx.sm,
      slab,
      character,
      rarity: character.rarity,
      colors: { primary, secondary, primaryHex: character.vfx.primaryColor, secondaryHex: character.vfx.secondaryColor },
      rest: { position: rest.position.clone(), rotation: rest.rotation.clone() },
      pedestalTop: new THREE.Vector3(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z),
      tableSlabs: req.tableSlabs ?? [],
    };

    // slab starts at rest, hidden
    if (!slab.group.parent) vfx.sm.slabRoot.add(slab.group);
    this.snapToRest();
    slab.group.visible = false;

    const meta = RARITY[character.rarity];
    const isMythic = this.kind === 'mythic';
    const pre = gsap.timeline();
    const preDur = isMythic ? 0.45 : 0.14;
    const shot = personalShot ?? ENTRANCE_SHOTS[character.vfx.archetype];
    // On a narrow screen keep ~3 card widths for side props. Ease back in for the
    // unobstructed portrait once the action has cleared. Read aspect again after a turn.
    const compose = (mark: EntranceShot['open'], closing = false) => {
      const aspect = vfx.sm.rig.camera.aspect;
      if (!personalShot || aspect >= 0.76) return mark;
      const fit = THREE.MathUtils.smoothstep(aspect, 0.46, 0.76);
      const backing = closing ? 0.17 : 0.51;
      return { ...mark, dolly: (mark.dolly ?? 0) - (1 - fit) * backing };
    };

    // ── prelude: the vault wakes up ──
    pre.call(() => {
      fx.sfx('card_draw', { volume: isMythic ? 0.35 : 0.8 });
      fx.pedestalGlow(meta.accent, 2 + meta.lightBoost * 1.2, 0.25);
      fx.pedestalKick(isMythic ? 14 : 5 + meta.tier * 2, 1.4);
      const keyCol = WARM.clone().lerp(primary, isMythic ? 0.35 : 0.22);
      fx.key({ color: keyCol, intensity: isMythic ? 0.55 : 1.05 + meta.tier * 0.1, angle: isMythic ? 0.22 : 0.3, duration: 0.3 });
      if (character.rarity === 'rare') fx.sfx('rarity_rare', { volume: 0.7, delay: 0.05 });
      if (character.rarity === 'epic') fx.sfx('rarity_epic', { volume: 0.75, delay: 0.05 });
      if (isMythic) {
        fx.sfx('rarity_mythic_alert', { volume: 1 });
        // the mythic look over the match's own, until the entrance settles
        vfx.rm.grading.hold('mythic', 0.6);
        fx.ambience(0.16, 0.45);
        fx.post('vignette', 1, 0.5);
        fx.post('saturation', 0.85, 0.5);
        // the room holds its breath: kintsugi light pools at the edges of the frame, twice, like a heartbeat
        fx.edgeGlow(meta.accent, 0.5, 0.16, 'power2.out');
        fx.timeline()
          .to(vfx.rm.post.edgeGlow, { value: 0.12, duration: 0.2, ease: 'power1.in' }, 0.16)
          .to(vfx.rm.post.edgeGlow, { value: 0.42, duration: 0.14, ease: 'power2.out' }, 0.36)
          .to(vfx.rm.post.edgeGlow, { value: 0.16, duration: 0.5, ease: 'power1.out' }, 0.5);
        vfx.sm.rig.level(0.4);
        void fx.cameraTo('mythic', { duration: 1.1, ease: 'power3.inOut' });
        const card = cinematicCard(cinematic!, character);
        req.onTitle?.(cinematic!.titleAt === undefined ? card : { ...card, pending: true });
      } else {
        void fx.cameraTo('reveal', { duration: 0.85, ease: 'power3.out' });
        vfx.sm.rig.frame(compose(shot.open), { duration: 0.42, ease: 'power2.out' });
      }
      vfx.music?.playCharacter(character.id, {
        delay: isMythic ? 0.52 : 0.08,
        fadeIn: isMythic ? 0.65 : 0.25,
        duck: isMythic ? 0.36 : 0.62,
        duckHold: isMythic ? Math.max(1.2, (this.duration || 2.5) - 0.5) : 0.75,
      });
    }, [], 0);

    const tl = gsap.timeline({ paused: true });
    const firstEffect = fx.root.children.length;
    try {
      fn(this.ctx, tl);
      if (!cinematic && req.signature !== false) applySignature(this.ctx, tl, !!personalShot);
    } catch (err) {
      console.error(`[EntranceDirector] choreography failed for ${character.id}`, err);
      tl.clear();
      tl.set(slab.group, { visible: true }, 0);
      tl.to({}, { duration: 0.3 });
    }
    // Let the prelude cover shader preparation, including meshes revealed later by the choreography.
    try {
      fx.stageEffects(firstEffect);
    } catch (err) {
      console.warn('[EntranceDirector] effects warm-up skipped', err);
    }
    tl.paused(false);

    this.master = fx.timeline({ onComplete: () => this.finish(false) });
    this.unregisterSlow = vfx.registerSlowable(this.master);
    this.master.add(pre, 0);
    this.master.add(tl, preDur);
    if (cinematic?.titleAt !== undefined) {
      const card = cinematicCard(cinematic, character);
      this.master.call(() => req.onTitle?.(card), [], preDur + Math.max(0, Math.min(cinematic.titleAt, tl.duration())));
    }
    // safety: never leave the slab hidden
    const end = preDur + tl.duration();
    this.master.set(slab.group, { visible: true }, end);
    if (isMythic) this.duration = end;
    else {
      this.duration = end + HOLD[character.rarity];
      for (const m of shot.moves) {
        const at = preDur + m.at;
        this.master.call(() => void vfx.sm.rig.frame(compose(m.to, m.over === undefined), { duration: m.over ?? this.duration - at, ease: m.ease }), [], at);
      }
      this.master.call(() => this.land(), [], end);
      this.master.to({}, { duration: HOLD[character.rarity] }, end);
    }
  }

  skip(): void {
    if (this.finished) return;
    this.master.kill();
    this.vfx.audio.duckMusic(1, 0, 0.05, 0.35);
    this.finish(true);
  }

  private snapToRest(): void {
    const { slab, rest } = this.ctx;
    gsap.killTweensOf(slab.group.position);
    gsap.killTweensOf(slab.group.rotation);
    gsap.killTweensOf(slab.group.scale);
    gsap.killTweensOf(slab.body.position);
    gsap.killTweensOf(slab.body.rotation);
    gsap.killTweensOf(slab.body.scale);
    slab.group.position.copy(rest.position);
    slab.group.rotation.copy(rest.rotation);
    slab.group.scale.setScalar(1);
    slab.body.position.set(0, 0, 0);
    slab.body.rotation.set(0, 0, 0);
    slab.body.scale.setScalar(1);
  }

  /** The slab has arrived: light runs over its glass, the pedestal answers. Once, whichever way the entrance ends. */
  private land(flourish = true): void {
    if (this.landed) return;
    this.landed = true;
    const { slab, character } = this.ctx;
    if (flourish) this.settleFlourish();
    slab.sweep(0.9, 1.4);
    slab.pulse(character.rarity === 'mythic' ? 3.2 : 2.2, 0.9);
  }

  /** A ring of the rarity around the pedestal (short-lived, owned by the scope). */
  private settleFlourish(): void {
    const { fx, character, pedestalTop } = this.ctx;
    const meta = RARITY[character.rarity];
    const top: [number, number, number] = [pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z];
    const tier = meta.tier;
    fx.shockwave(top, { color: meta.accent, radius: 1.5 + tier * 0.45, duration: 0.6 + tier * 0.08, facing: 'y', intensity: 0.9 + tier * 0.35, thickness: 0.05 });
    if (tier < 1) return;
    fx.burst({
      count: 8 + tier * 8,
      at: [top[0], top[1] + 0.06, top[2]],
      ring: { radius: [0.6, 0.95] },
      velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.5, 1.5 + tier * 0.3], swirl: [0.3, 1] },
      life: [0.6, 1.2],
      size: [0.016, 0.036],
      color: [meta.accent, meta.accent2],
      gravity: -0.3,
      drag: 0.8,
      shape: 'ember',
      intensity: [1.4, 2.4],
    });
    if (character.rarity !== 'mythic') return;
    fx.shockwave(top, { color: '#FFF2DC', radius: 4.2, duration: 0.9, facing: 'y', intensity: 0.8, thickness: 0.025, delay: 0.08 });
    fx.shock(this.ctx.rest.position, { strength: 0.016, duration: 0.6, radius: 0.6 });
    fx.light([top[0], top[1] + 1, top[2] + 0.6], { color: meta.accent, intensity: 12, distance: 8, duration: 0.7 });
  }

  private finish(skipped: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.unregisterSlow();
    const { fx, slab, character, colors } = this.ctx;
    if (skipped) {
      fx.dispose({ stopSounds: true });
      this.snapToRest();
    } else {
      // ease any residual drift back to the exact rest pose
      const { rest } = this.ctx;
      const g = slab.group;
      const b = slab.body;
      const off =
        g.position.distanceTo(rest.position) +
        Math.abs(g.rotation.x - rest.rotation.x) +
        Math.abs(g.rotation.y - rest.rotation.y) +
        Math.abs(g.rotation.z - rest.rotation.z) +
        Math.abs(g.scale.x - 1) +
        b.position.length() +
        Math.abs(b.rotation.x) +
        Math.abs(b.rotation.y) +
        Math.abs(b.rotation.z) +
        Math.abs(b.scale.x - 1);
      if (off > 1e-3) {
        gsap.to(g.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: 0.18, ease: 'power2.out' });
        gsap.to(g.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: 0.18, ease: 'power2.out' });
        gsap.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.18 });
        gsap.to(b.position, { x: 0, y: 0, z: 0, duration: 0.18 });
        gsap.to(b.rotation, { x: 0, y: 0, z: 0, duration: 0.18 });
        gsap.to(b.scale, { x: 1, y: 1, z: 1, duration: 0.18 });
      }
      // let lingering particles / meshes finish, then clean the scope
      this.settleTimer = gsap.delayedCall(1.6, () => fx.dispose({ stopSounds: false }));
    }
    slab.group.visible = true;
    this.land(!skipped);
    this.vfx.restoreEnv(skipped ? 0.3 : 0.7);
    if (this.kind === 'mythic') this.vfx.rm.grading.release(skipped ? 0.3 : 0.9);
    this.vfx.sm.key.setColor(`#${WARM.clone().lerp(colors.primary, 0.18).getHexString()}`, 0.6);
    this.vfx.sm.pedestal.setGlow(RARITY[character.rarity].accent, 1.6 + RARITY[character.rarity].lightBoost * 0.4, 0.6);
    const after = this.req.cameraAfter === undefined ? 'reveal' : this.req.cameraAfter;
    if (after) void this.vfx.sm.rig.goTo(after, { duration: skipped ? 0.5 : 0.9, ease: 'power3.inOut' });
    this.req.onTitle?.(null);
    void this.settleTimer;
    this.resolveDone();
  }
}
