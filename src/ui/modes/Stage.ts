import type { MatchSummary, SuddenDeathResult } from '../../game/types';
import { order } from '../hud/Desk';
import { orders } from './board/orders';
import type { DirectorDeps, MatchDirector } from '../../game/MatchDirector';
import { killSlabTweens, snapToSlot, wait } from '../../game/tableFx';
import type { Slab } from '../../engine/SlabFactory';
import { tuckAway, type Winding } from '../../vfx/cards/tuck';
import type { Bout, Card } from '../../game/modes/match';
import type { Auction } from '../../game/modes/auction';
import type { Format } from '../../net/tableProtocol';
import { h } from '../hud/dom';
import { isCalm } from '../hud/motion';
import { CAT_WORDS } from '../hud/vocab';
import { icon } from '../hud/glyphs';
import type { Tabletop } from './board/Tabletop';
import type { Position } from './board/position';
import { prints } from './board/prints';
import { decisiveBout, instantResult, leagueDay } from './board/highlights';
import { CATALOG } from './catalog';

export function captains(b: Bout): SuddenDeathResult {
  const { characters, lines, winner } = b.round;
  const scores: [number, number] = [lines[0].total, lines[1].total];
  return { characters, scores, winner: winner!, coin: scores[0] === scores[1] };
}

/** The score is already committed. Skipping, closing or losing the room can never cut a move in half. */
export class Stage {
  readonly el = h('div', 'mx-stage', { hidden: true, 'data-interactive': '' });
  private stop: (() => void) | null = null;
  private next: (() => void) | null = null;
  private alive = true;

  constructor(private readonly d: DirectorDeps, private readonly director: MatchDirector) {}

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

  async show(entrance: Card | null, bouts: Bout[], fast: boolean, format: Format, league?: Auction, table?: Tabletop | null, landing = false, finale?: MatchSummary): Promise<void> {
    this.cancel();
    if (!this.alive || (!entrance && !bouts.length && !league)) return;
    const { audio, factory, hud, sm, vfx, music } = this.d;
    const { name: theme, accent: tint } = CATALOG[format];
    // Two clubs play all seven rounds. A larger table sees one decisive
    // duel per day, then that day's standings. Any full fixture is replayable.
    const daily = league && league.fixtures.length > 1 ? league : undefined;
    if (league && !fast) bouts = daily ? daily.days.map((d,i) => decisiveBout(d,i+1)) : league.fixtures[0]!.bouts;
    const { slabs: rows, gs } = this.director;
    const returned = new Map<Slab, { card: Card; well?: [0 | 1, number] }>();
    const slabs = new Set<Slab>();
    let winding: Winding | null = null;
    let stopped = false;
    let done!: () => void;
    const cancelled = new Promise<void>((ok) => { done = ok; });
    const check = () => { if (stopped) throw new Error('Scena chiusa'); };
    const stage = this.director.beginDuels(check);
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
      winding?.stop();
      this.director.synergy.clear();
      for (const row of rows) row.fill(null);
      for (const piece of slabs) {
        killSlabTweens(piece);
        const home = returned.get(piece);
        if (table && home && this.alive) {
          if (home.well) snapToSlot(piece,...home.well);
          table.receive(home.card,piece,home.well);
        } else piece.dispose();
      }
      slabs.clear();
      for (const row of sm.slots) for (const slot of row) {
        slot.occupied = false;
        slot.setState('idle');
      }
      sm.resetScore();
      vfx.cracks.clear();
      vfx.restoreEnv(0.35);
      hud.tableCinema();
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

    const caption = (n: number) => {
      if (this.el.classList.contains('is-quick')) {
        table?.suspend();
        // A short verdict (e.g. a fold) may be followed by a full duel.
        // Retract the next/skip keys and hand the backboard back to Showdown.
        hud.tableCinema();
        const bout = bouts[n - 1];
        if (bout) hud.tableRounds(gs, bout.names, bout.scores, bout.round, theme, tint);
        for (const piece of slabs) piece.group.visible = true;
        this.el.classList.remove('is-quick');
        void sm.rig.goTo('showdown', { duration:.48 });
      }
      const count = league?.days.length ?? bouts.length;
      const multi = n > 0 && count > 1;
      // The title, category and score belong to the live instruments.
      const skip = h('button', 'va-key va-key--enamel', { type:'button', 'data-mx':'skip' },
        icon('chevron'), h('span','', { text:multi ? 'Salta tutto' : 'Salta' }));
      skip.onclick = cleanup;
      this.el.replaceChildren(skip);
    };

    const slide = async (position: Position, delay: number, count: number) => {
      // The short presentation uses the two physical stands or the two hand
      // racks. Text is confined to the same backboard and drawer as decisions.
      if (!table) return;
      for (const piece of slabs) piece.group.visible = false;
      const advance = () => this.next?.();
      const skip = order(count > 1 ? 'Salta tutto' : 'Salta', cleanup, 'chevron', 'skip');
      if (count > 1) position.panel.controls.push(order('Avanti',advance,'chevron','forward'));
      position.panel.controls.push(skip);
      const frame = prints(position,advance,'highlight');
      this.d.hud.tableDecision(gs, orders(position, cleanup, () => audio.play('ui_click'), () => {}));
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
        caption(0);
        // Wait for this very placement, including the magnetic catch: a card that comes apart takes its own time to
        // come home. The upper bound also covers a folded or still loading packet.
        const until = performance.now() + 2400;
        do { await wait(.045); } while (!stopped && table?.docking && performance.now() < until);
        check();
      }
      if (league && fast) {
        music?.playPhase('showdown', { fadeIn: 0.45 });
        for (const [k,d] of league.days.entries()) {
          check();
          await slide(leagueDay(league,d,k+1),1.98,league.days.length);
        }
        return;
      }
      const portraits = bouts.flatMap((b) => b.round.characters.map((c) => c.imagePath));
      if (entrance) portraits.push(entrance.imagePath);
      factory.trim(new Set(portraits));
      if (entrance) {
        caption(0);
        hud.revealStart(entrance, gs.turn, gs);
        hud.formatTitle(entrance.name, theme, tint);
        music?.prefetchCharacter(entrance.id);
        const [slab] = await Promise.all([create(entrance), this.d.entrance.load(entrance)]);
        check();
        const handle = this.d.entrance.play({
          character: entrance, slab, tableSlabs: table?.seated, cameraAfter: 'idle',
          onTitle: (c) => { if (!stopped) hud.mythicTitle(c); },
        });
        await handle.done;
        check();
        if (!bouts.length) await wait(0.25);
        check();
        if (bouts.length) {
          await leave(slab);
          check();
          killSlabTweens(slab);
          slab.dispose();
          slabs.delete(slab);
          sm.pedestal.present(false);
          music?.stopCharacter(0.3);
        } else {
          returned.set(slab, {card: entrance});
          await wait(.16);
        }
        check();
      }
      if (!bouts.length) return;
      music?.playPhase('showdown', { fadeIn: 0.45 });
      if (!fast) {
        vfx.rm.grading.set('showdown', 0.8);
        hud.tableCinema();
        const first = bouts[0]!;
        const whole = bouts.length >= 7 && bouts.slice(0,7).every((b,i) => b.round.index === i);
        hud.tableRounds(gs, first.names, first.scores, first.round, theme, tint);
        if (whole) {
          caption(1);
          await stage.intro();
          check();
        } else {
          sm.setAmbience(.76,.5);
          sm.setTurn(null);
          void sm.rig.goTo('showdown', { duration:.7 });
          sm.scoreWave(0,tint);
          sm.scoreWave(1,tint);
          audio.play('match_showdown_intro', { volume:.62 });
        }
      }
      for (const [k,b] of bouts.entries()) {
        check();
        const r = b.round;
        const subtitle = b.plate?.caption ?? b.names.join('  /  ');
        const summaryOnly = fast || b.forfeit;
        if (summaryOnly) {
          await flash(b, k+1);
          continue;
        }
        sm.setSideLabels(b.names,null,false);
        hud.formatTitle(CAT_WORDS[r.index]!, subtitle, tint, true);
        caption(k + 1);
        hud.tableRound(b.names, b.scores, r, b.goal ? 'Obiettivo ' + b.goal + '/7' : b.plate?.caption);
        if (b.sudden && !daily && rows[0][6]?.spec.id === r.characters[0].id && rows[1][6]?.spec.id === r.characters[1].id) {
          await stage.suddenDeath(captains(b));
          check();
          continue;
        }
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
          const c = r.characters[p];
          const slab = table?.take(p,r.index,c) ?? await create(c);
          slabs.add(slab);
          returned.set(slab, { card:c, well:[p,r.index] });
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
        if (b.sudden) await stage.suddenDeath(captains(b));
        else await stage.round(r, b.scores, b.plate);
        check();
        if (b.ranking || daily) {
          await stage.settled();
          check();
          if (daily) await slide(leagueDay(daily,daily.days[k]!,k+1),3.4,daily.days.length);
          else await flash(b,k+1);
        }
      }
      await stage.settled();
      check();
      if (finale && !fast) {
        gs.tableResult(finale);
        await stage.victory(finale, () => hud.verdict(finale,gs));
      }
    };
    try {
      await Promise.race([run(), cancelled]);
    } catch (e) {
      if (!stopped) console.warn('[Modalità] presentazione interrotta', e);
    } finally { cleanup(); }
  }
}
