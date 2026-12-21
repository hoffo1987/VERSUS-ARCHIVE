import type { InspectController } from '../../../game/InspectController';
import type { DirectorDeps } from '../../../game/MatchDirector';
import type { Card } from '../../../game/modes/match';
import { h } from '../../hud/dom';
import { icon } from '../../hud/glyphs';
import { upgrades } from '../kit';
import type { Tabletop } from './Tabletop';

type Loan = Awaited<ReturnType<Tabletop['lift']>>;

/** Extend the game's own inspection controls, leaving the full canvas to the
 * native drag, pinch, flip and zoom gestures. No extra scene or card camera. */
export class Pickup {
  private loan?: Loan;
  private note?: HTMLElement;
  private dead = false;
  private readonly origin = document.activeElement;
  private readonly bar: HTMLElement;

  constructor(
    private readonly inspect: InspectController,
    hud: DirectorDeps['hud'],
    private readonly root: HTMLElement,
    private readonly finish: (watch: boolean) => void,
  ) {
    this.bar = hud.inspectUi.el;
    root.inert = true;
  }

  async take(table: Tabletop, c: Card, revealed: boolean, placement?: string) {
    try {
      const loan = await table.lift(c,revealed);
      if (this.dead) { loan.putBack(); return; }
      this.loan = loan;
      if (!this.inspect.open(loan.slab)) { this.finish(false); return; }
      const watch = h('button','va-inspect__btn mt-watch',{type:'button','data-mx':'watch-intro'},icon('play'),'Entrata');
      watch.addEventListener('click',() => this.finish(true));
      const extra = upgrades(c);
      const note = this.note = h('aside','mt-file',{'data-specimen':c.id, 'aria-label':'Fascicolo di ' + c.name},
        placement && h('b','mt-origin',null,placement),
        h('div','mt-attributes',null,...[...c.tags,...extra].map(t=>h('span','',null,t))),
        h('p','',null,c.tagline),
        !loan.revealed && h('small','',null,icon('lock'),'Voti sigillati'),
        watch);
      this.bar.append(note);
      watch.focus({preventScroll:true});
    } catch (error) {
      if (this.dead) return;
      console.warn('[Tavolo] Impossibile sollevare la lastra',error);
      this.finish(false);
    }
  }

  key(e: KeyboardEvent) {
    // A close begins by removing data-inspect. Never let the same Escape
    // reach the register's focus guard and close the open page as well.
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
    if (!this.loan) {
      if (e.key === 'Escape') this.finish(false);
      return;
    }
    if (e.key === 'Tab') {
      const targets = [...this.bar.querySelectorAll('button')];
      const i = targets.findIndex(b => b === document.activeElement);
      targets[(i + targets.length + (e.shiftKey ? -1 : 1)) % targets.length]?.focus({ preventScroll:true });
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && document.activeElement?.matches('.va-inspect__btn')) return;
    if (!e.repeat || e.key.startsWith('Arrow') || ['+','-','='].includes(e.key)) this.inspect.handleKey(e);
  }

  frame() {
    // Includes the native close button and the return journey to the slot.
    if (this.loan && !this.inspect.active) this.finish(false);
  }

  dispose() {
    this.dead = true;
    if (this.loan && this.inspect.slab === this.loan.slab) this.inspect.abort();
    this.note?.remove();
    this.loan?.putBack();
    this.root.inert = false;
    if (this.origin instanceof HTMLElement && this.origin.isConnected) this.origin.focus({ preventScroll:true });
  }
}
