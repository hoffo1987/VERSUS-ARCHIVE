import type { DirectorDeps } from '../../game/MatchDirector';
import { Showdown } from '../../game/Showdown';
import type { SynergyEngine } from '../../game/SynergyEngine';
import { killSlabTweens, snapToSlot, wait } from '../../game/tableFx';
import type { Slab } from '../../engine/SlabFactory';
import type { Bout, Card } from '../../game/modes/match';
import type { Auction } from '../../game/modes/auction';
import type { Format } from '../../net/tableProtocol';
import { h } from '../hud/dom';
import { isCalm } from '../hud/motion';
import { CAT_WORDS } from '../hud/vocab';
import { button, over } from './kit';
import { battleLine } from './reports';
import { coronation, matchday, raidMeter } from './highlights';
import { CATALOG } from './catalog';
import { signet } from './signet';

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

  async show(entrance: Card | null, bouts: Bout[], fast: boolean, format: Format, league?: Auction): Promise<void> {
    this.cancel();
    if (!this.alive || (!entrance && !bouts.length && !league)) return;
    const { audio, factory, hud, sm, vfx, music } = this.d;
    const { name: theme, accent: tint } = CATALOG[format];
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
      const count = league?.days.length ?? bouts.length;
      const multi = n > 0 && count > 1;
      const reel = multi && !bouts[n - 1]?.goal && h('div', 'mx-reel', { 'aria-hidden': 'true' },
        ...Array.from({ length: count }, (_, i) => h('i', i + 1 === n ? 'is-here' : i < n ? 'is-done' : '')));
      const label = h('div', 'mx-film-label', null, signet(format),
        over(theme + (multi ? '   /   ' + n + ' di ' + count : '')), h('b', '', null, text), reel);
      const skip = button(multi ? 'Salta tutto' : 'Salta', cleanup, 'chevron', '', 'skip');
      this.el.replaceChildren(label, skip);
      if (light) this.el.prepend(h('div', 'mx-film-dial', { 'aria-hidden': 'true' }));
      this.el.classList.toggle('is-quick', light);
      this.el.scrollTop = 0;
      return label;
    };

    const slide = async (frame: HTMLElement, delay: number) => {
      frame.classList.add('mx-flash');
      this.el.append(frame);
      audio.play('round_plate', { volume: 0.52 });
      const next = new Promise<void>((resolve) => { this.next = resolve; });
      await Promise.race([wait(delay), next]);
      check();
      this.next = null;
    };

    const flash = async (b: Bout, n: number) => {
      const label = caption(b.sudden ? 'Spareggio' : b.ranking ? 'Esito delle puntate' : b.plate?.caption ?? CAT_WORDS[b.round.index]!, n, true);
      if (b.goal) label.append(raidMeter(b, true));
      if (b.ranking) await slide(coronation(b), fast ? 1.65 : 3.1);
      else await slide(battleLine(b, true), isCalm() ? 0.86 : 1.32);
    };

    const run = async () => {
      if (league) {
        music?.playPhase('showdown', { fadeIn: 0.45 });
        for (const [k,d] of league.days.entries()) {
          check();
          caption('Giornata ' + (k+1), k+1, true);
          await slide(matchday(league, d), fast ? 1.7 : 3.4);
        }
        return;
      }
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
        const subtitle = b.votes && b.plate ? b.plate.caption : b.names.join('  /  ');
        hud.formatTitle(CAT_WORDS[r.index]!, subtitle, tint);
        if (fast || b.sudden || b.forfeit) {
          await flash(b, k+1);
          continue;
        }
        const label = caption(subtitle, k + 1);
        if (b.goal) label.append(raidMeter(b, false));
        if (rows[0][r.index] || rows[1][r.index]) {
          // A client catching up with a room can see the same category twice.
          await stage.settled();
          check();
          for (const row of rows) {
            const old = row[r.index];
            if (!old) continue;
            killSlabTweens(old);
            old.dispose();
            slabs.delete(old);
            row[r.index] = null;
          }
        }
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
        await stage.round(r, b.scores, b.plate);
        check();
        if (b.goal) label.querySelector('.mx-raid-meter')?.replaceWith(raidMeter(b, true));
        if (b.ranking) await flash(b, k+1);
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
