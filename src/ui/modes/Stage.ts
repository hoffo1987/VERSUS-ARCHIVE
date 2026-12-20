import type { DirectorDeps } from '../../game/MatchDirector';
import { Showdown } from '../../game/Showdown';
import type { SynergyEngine } from '../../game/SynergyEngine';
import { killSlabTweens, snapToSlot, wait } from '../../game/tableFx';
import type { Slab } from '../../engine/SlabFactory';
import type { Bout, Card } from '../../game/modes/match';
import { h } from '../hud/dom';
import { isCalm } from '../hud/motion';
import { CAT_WORDS } from '../hud/vocab';
import { button, over } from './kit';
import { battleLine } from './reports';

/** The score is already committed. Skipping, closing or losing the room can never cut a move in half. */
export class Stage {
  readonly el = h('div', 'mx-stage', { hidden: true, 'data-interactive': '' });
  private stop: (() => void) | null = null;
  private next: (() => void) | null = null;
  private alive = true;

  constructor(private readonly d: DirectorDeps, private readonly synergy: SynergyEngine) {
    this.el.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('button')) this.skipOne();
    });
  }

  get busy(): boolean { return !!this.stop; }

  skipOne(): void {
    if (this.d.entrance.active) this.d.entrance.skipActive();
    else if (this.next) this.next();
    else this.stop?.();
  }

  cancel(): void { this.stop?.(); }

  destroy(): void {
    this.alive = false;
    this.cancel();
    this.el.remove();
  }

  async show(entrance: Card | null, bouts: Bout[], fast: boolean, theme: string, tint: string): Promise<void> {
    this.cancel();
    if (!this.alive || (!entrance && !bouts.length)) return;
    const { audio, factory, hud, sm, vfx, music } = this.d;
    const rows: [(Slab | null)[], (Slab | null)[]] = [Array(7).fill(null), Array(7).fill(null)];
    const stage = new Showdown(vfx, hud, this.synergy, rows);
    const slabs = new Set<Slab>();
    let stopped = false;
    let done!: () => void;
    const cancelled = new Promise<void>((ok) => { done = ok; });
    const check = () => { if (stopped) throw new Error('Scena chiusa'); };
    stage.live = check;
    this.el.hidden = false;
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      this.stop = this.next = null;
      this.el.hidden = true;
      this.el.replaceChildren();
      this.d.entrance.skipActive();
      stage.reset();
      this.synergy.clear();
      for (const piece of slabs) {
        killSlabTweens(piece);
        piece.dispose();
      }
      slabs.clear();
      for (const row of sm.slots) for (const slot of row) {
        slot.occupied = false;
        slot.setState('idle');
      }
      sm.resetScore();
      vfx.cracks.clear();
      vfx.restoreEnv(0.35);
      hud.clearDuel();
      hud.mythicTitle(null);
      sm.setAmbience(1, 0.4);
      sm.pedestal.present(false);
      sm.rig.handheld = 0;
      sm.rig.sway = 0;
      sm.rig.level(0.32);
      if (this.alive) {
        void sm.rig.goTo('idle', { duration: 0.5 });
        vfx.rm.grading.set('draft', 0.6);
      }
      music?.stopCharacter(0.35);
      done();
    };
    this.stop = cleanup;

    const create = async (c: Card) => {
      const slab = await factory.createReady(c);
      if (stopped) slab.dispose();
      check();
      slabs.add(slab);
      return slab;
    };

    const caption = (text: string, n: number, light = false) => {
      const label = h('div', 'mx-film-label', null, over(theme + (n > 0 ? '   /   ' + n + ' di ' + bouts.length : '')), h('b', '', null, text));
      const skip = button(n > 0 && bouts.length > 1 ? 'Salta tutto' : 'Salta', cleanup, 'chevron', 'skip');
      this.el.replaceChildren(label, skip);
      this.el.classList.toggle('is-quick', light);
    };

    const flash = async (b: Bout, n: number) => {
      caption(b.sudden ? 'Spareggio' : CAT_WORDS[b.round.index]!, n, true);
      const frame = battleLine(b, true);
      frame.classList.add('mx-flash');
      this.el.append(frame);
      audio.play('round_plate', { volume: 0.52 });
      const delay = isCalm() ? 0.64 : 1.32;
      const next = new Promise<void>((resolve) => { this.next = resolve; });
      await Promise.race([wait(delay), next]);
      check();
      this.next = null;
    };

    const run = async () => {
      const portraits = bouts.flatMap((b) => b.round.characters.map((c) => c.imagePath));
      if (entrance) portraits.push(entrance.imagePath);
      factory.trim(new Set(portraits));
      if (entrance) {
        caption(entrance.name, 0);
        hud.formatTitle(entrance.name, theme, tint);
        music?.prefetchCharacter(entrance.id);
        const [slab] = await Promise.all([create(entrance), this.d.entrance.load(entrance)]);
        check();
        const handle = this.d.entrance.play({
          character: entrance, slab, cameraAfter: 'idle',
          onTitle: (c) => { if (!stopped) hud.mythicTitle(c); },
        });
        await handle.done;
        check();
        if (bouts.length) {
          killSlabTweens(slab);
          slab.dispose();
          slabs.delete(slab);
          sm.pedestal.present(false);
          music?.stopCharacter(0.3);
        } else await wait(0.25);
        check();
      }
      if (!bouts.length) return;
      music?.playPhase('showdown', { fadeIn: 0.45 });
      if (!fast) {
        vfx.rm.grading.set('showdown', 0.8);
        sm.setAmbience(0.76, 0.5);
        sm.setTurn(null);
        void sm.rig.goTo('showdown', { duration: 0.7 });
        sm.scoreWave(0, tint);
        sm.scoreWave(1, tint);
        audio.play('match_showdown_intro', { volume: 0.62 });
      }
      for (const [k,b] of bouts.entries()) {
        check();
        const r = b.round;
        hud.formatTitle(CAT_WORDS[r.index]!, b.names.join('  /  '), tint);
        if (fast || b.sudden || b.forfeit) {
          await flash(b, k+1);
          continue;
        }
        caption(b.names.join('  /  '), k + 1);
        await Promise.all(([0,1] as const).map(async (p) => {
          const slab = await create(r.characters[p]);
          check();
          slab.setSealed(true);
          factory.primeFooter(slab);
          snapToSlot(slab, p, r.index);
          sm.slabRoot.add(slab.group);
          rows[p][r.index] = slab;
          const slot = sm.slots[p][r.index]!;
          slot.occupied = true;
          slot.setState('filled');
          slot.dock(0);
        }));
        check();
        await stage.round(r, b.scores);
        check();
      }
      await stage.settled();
    };
    try {
      await Promise.race([run(), cancelled]);
    } catch (e) {
      if (!stopped) console.warn('[Modalità] presentazione interrotta', e);
    } finally { cleanup(); }
  }
}
