import type { DirectorDeps } from '../../game/MatchDirector';
import { Showdown } from '../../game/Showdown';
import type { SynergyEngine } from '../../game/SynergyEngine';
import { killSlabTweens, snapToSlot, wait } from '../../game/tableFx';
import type { Slab } from '../../engine/SlabFactory';
import { tuckAway, type Winding } from '../../vfx/cards/tuck';
import type { Bout, Card } from '../../game/modes/match';
import type { Auction } from '../../game/modes/auction';
import type { Format } from '../../net/tableProtocol';
import { h } from '../hud/dom';
import { isCalm } from '../hud/motion';
import { CAT_WORDS } from '../hud/vocab';
import { button, over } from './kit';
import { raidMeter } from './highlights';
import type { Tabletop } from './board/Tabletop';
import type { Position } from './board/position';
import { prints } from './board/prints';
import { instantResult, leagueDay } from './board/highlights';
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

  async show(entrance: Card | null, bouts: Bout[], fast: boolean, format: Format, league?: Auction, table?: Tabletop | null, landing = false): Promise<void> {
    this.cancel();
    if (!this.alive || (!entrance && !bouts.length && !league)) return;
    const { audio, factory, hud, sm, vfx, music } = this.d;
    const { name: theme, accent: tint } = CATALOG[format];
    const rows: [(Slab | null)[], (Slab | null)[]] = [Array(7).fill(null), Array(7).fill(null)];
    const stage = new Showdown(vfx, hud, this.synergy, rows);
    const slabs = new Set<Slab>();
    let winding: Winding | null = null;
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
      this.el.classList.remove('is-quick');
      table?.suspend();
      this.d.entrance.skipActive();
      stage.reset();
      this.synergy.clear();
      winding?.stop();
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

    /** Whoever has made their entrance goes back down the pedestal. */
    const leave = (slab: Slab) => new Promise<void>((gone) => {
      winding = tuckAway(vfx,slab,.5,1,gone);
      if (!winding) gone();
    });

    const caption = (text: string, n: number) => {
      if (this.el.classList.contains('is-quick')) {
        table?.suspend();
        for (const piece of slabs) piece.group.visible = true;
        this.el.classList.remove('is-quick');
        void sm.rig.goTo('showdown', { duration:.48 });
      }
      const count = league?.days.length ?? bouts.length;
      const multi = n > 0 && count > 1;
      const reel = multi && !bouts[n - 1]?.goal && h('div', 'mx-reel', { 'aria-hidden': 'true' },
        ...Array.from({ length: count }, (_, i) => h('i', i + 1 === n ? 'is-here' : i < n ? 'is-done' : '')));
      const label = h('div', 'mx-film-label', null, signet(format),
        over(theme + (multi ? '   /   ' + n + ' di ' + count : '')), h('b', '', null, text), reel);
      const skip = button(multi ? 'Salta tutto' : 'Salta', cleanup, 'chevron', '', 'skip');
      this.el.replaceChildren(label, skip);
      this.el.scrollTop = 0;
      return label;
    };

    const slide = async (position: Position, delay: number, count: number) => {
      // The short presentation uses the two physical stands or the two hand
      // racks. Text is confined to the same backboard and drawer as decisions.
      if (!table) return;
      for (const piece of slabs) piece.group.visible = false;
      const advance = () => this.next?.();
      const skip = button(count > 1 ? 'Salta tutto' : 'Salta',cleanup,'chevron','','skip');
      if (count > 1) position.panel.controls.push(button('Avanti',advance,'chevron','','forward'));
      position.panel.controls.push(skip);
      const frame = prints(position,{ see:advance, pause:cleanup, guide:advance, book:advance, speed:advance, fast },'highlight');
      frame.querySelector('.mt-nav')?.remove();
      frame.querySelector<HTMLElement>('.mt-surface')!.inert = true;
      frame.classList.add('mt-highlight');
      this.el.classList.add('is-quick');
      this.el.replaceChildren(frame);
      table.show(position,frame);
      const next = new Promise<void>((resolve) => { this.next = resolve; });
      const exposure = async () => {
        // Start the hold after the portraits, even on a cold GPU. Skip also
        // cancels this preparation and never commits an extra round.
        const end = performance.now() + 4000;
        while (!stopped && frame.isConnected && !table.ready && performance.now()<end) await wait(.034);
        if (stopped || !frame.isConnected) return;
        audio.play('round_plate', { volume: .52 });
        await wait(delay);
      };
      await Promise.race([exposure(),next]);
      check();
      this.next = null;
    };

    const flash = (b: Bout, n: number) => slide(instantResult(format,b,n,bouts.length),
      b.ranking ? fast ? 1.94 : 3.1 : isCalm() ? 1.08 : 1.52, bouts.length);

    const run = async () => {
      if (landing && !isCalm()) {
        caption('Piazzamento',0);
        // a card that comes apart takes its own time to come home
        const end = performance.now() + 2400;
        await wait(.58);
        while (!stopped && table?.landing && performance.now()<end) await wait(.034);
        check();
      }
      if (league) {
        music?.playPhase('showdown', { fadeIn: 0.45 });
        for (const [k,d] of league.days.entries()) {
          check();
          await slide(leagueDay(league,d,k+1),fast ? 1.98 : 3.4,league.days.length);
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
        if (!bouts.length) await wait(0.25);
        check();
        await leave(slab);
        check();
        if (bouts.length) {
          killSlabTweens(slab);
          slab.dispose();
          slabs.delete(slab);
          sm.pedestal.present(false);
          music?.stopCharacter(0.3);
        }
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
        const summaryOnly = fast || b.sudden || b.forfeit;
        if (summaryOnly) {
          await flash(b, k+1);
          continue;
        }
        sm.setSideLabels(b.names,null,false);
        hud.formatTitle(CAT_WORDS[r.index]!, subtitle, tint, true);
        table?.takePair(r.index);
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
        if (b.ranking) {
          await stage.settled();
          check();
          await flash(b,k+1);
        }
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
