import type { Order } from './Desk';
import { PLAYER_COLORS } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import type { Accolade, MatchSummary } from '../../game/types';
import { flag, h, setText, setVar } from './dom';
import { FIT, fitPending, prepareText } from './fit';
import { catIcon, icon, playerGlyph } from './glyphs';
import { countUp, dismiss, isCalm, present, pulseNum, staggerIn } from './motion';
import { CAT_WORDS } from './vocab';
import { ensureInkDefs, inkBody } from './stamps';
import { portraitSrc } from '../../data/portraitPaths';

/** Matches registered on this device (the «verbale» number on the champion stamp). */
function nextVerbale(): string {
  let n = 1;
  try {
    n = (Number(localStorage.getItem('va-verbale')) || 0) + 1;
    localStorage.setItem('va-verbale', String(n));
  } catch {
    /* private mode: the number just stays 1 */
  }
  return String(n).padStart(4, '0');
}

export interface TableRecord {
  title: string;
  detail: string;
  seal: string;
  /** A party awards places instead of seven head-to-head categories. */
  places?: { name:string; points:number; winner:boolean; detail?:string }[];
  controls: Order[];
}

interface RoundCell {
  el: HTMLDivElement;
  a: HTMLSpanElement;
  b: HTMLSpanElement;
}

/**
 * Victory card (`.va-victory`): one centred ivory card. A big colour band «Vince P1», the score huge, the 7
 * category icons coloured by their winner with both values small underneath, MVP and Clutch lines with a
 * portrait, then «Rivincita» (brass) and «Menu». `[data-rematch]` / `[data-rematch-line]` serve the online vote.
 */
export class VictoryBoard {
  readonly el: HTMLDivElement;
  private readonly champ: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly band: HTMLDivElement;
  private readonly bandGlyph: HTMLSpanElement;
  private readonly bandName: HTMLSpanElement;
  private readonly bandNote: HTMLSpanElement;
  private readonly scoreA: HTMLSpanElement;
  private readonly scoreB: HTMLSpanElement;
  private readonly cells: RoundCell[] = [];
  private readonly awardsWrap: HTMLDivElement;
  private readonly rematchLine: HTMLDivElement;
  private readonly rematchBtn: HTMLButtonElement;
  private readonly rematchLabel: HTMLSpanElement;
  private readonly titleBtn: HTMLButtonElement;
  private readonly roomKey = h('button','va-key va-key--ink va-hidden', {
    type:'button', 'data-next-game':'', title:'Tornate tutti in stanza e scegliete una nuova modalità',
  },icon('grid'),h('span'));
  private readonly places = h('div', 'va-victory__places va-hidden');
  private readonly extras = h('div', 'va-victory__more va-hidden');
  private readonly subtitle = h('div', 'va-victory__detail va-hidden');

  constructor(
    private readonly onRematch: () => void,
    private readonly onTitle: () => void,
  ) {
    this.bandGlyph = h('span', 'va-victory__glyph');
    this.bandName = h('span', 'va-victory__name');
    this.bandNote = h('span', 'va-victory__note va-hidden');
    this.band = h('div', 'va-victory__band', null, h('div', 'va-victory__who', null, this.bandGlyph, this.bandName), this.bandNote);

    this.scoreA = h('span', 'va-victory__n is-p1 va-num', { text: '0' });
    this.scoreB = h('span', 'va-victory__n is-p2 va-num', { text: '0' });
    const score = h('div', 'va-victory__score', { 'aria-hidden': 'true' }, this.scoreA, h('span', 'va-victory__dash', { text: '–' }), this.scoreB);

    const strip = h('div', 'va-victory__strip');
    for (let i = 0; i < 7; i++) {
      const a = h('span', 'va-num');
      const b = h('span', 'va-num');
      const el = h(
        'div',
        'va-vcell',
        { role: 'group', title: CAT_WORDS[i]! },
        h('span', 'va-vcell__ico', null, catIcon(i)),
        h('span', 'va-vcell__label', { text: CAT_WORDS[i]! }),
        h('span', 'va-vcell__vals', null, a, h('i', '', { text: '·' }), b),
      );
      this.cells.push({ el, a, b });
      strip.appendChild(el);
    }

    this.awardsWrap = h('div', 'va-awards');
    this.rematchLine = h('div', 'va-victory__vote va-hidden', { 'data-rematch-line': '', role: 'status' });

    this.rematchLabel = h('span', '', { text: 'Rivincita' });
    this.rematchBtn = h('button', 'va-key va-key--brass va-key--wide', { type: 'button', 'data-rematch': '' }, icon('reroll'), this.rematchLabel);
    this.rematchBtn.addEventListener('click', () => {
      this.rematchBtn.blur();
      this.onRematch();
    });
    this.titleBtn = h('button', 'va-key va-key--wide', { type: 'button', 'data-title': '' }, icon('menu'), h('span', '', { text: 'Menu' }));
    this.titleBtn.addEventListener('click', () => {
      this.titleBtn.blur();
      this.onTitle();
    });

    // the champion stamp sits beside the final score, on the card's ivory
    this.champ = h('div', 'va-victory__champ', { 'aria-hidden': 'true' });
    score.appendChild(this.champ);
    this.card = h(
      'div',
      'va-victory__card va-plaque va-plaque--rule',
      null,
      this.band,
      score,
      strip,
      this.places,
      this.subtitle,
      this.awardsWrap,
      this.rematchLine,
      h('div', 'va-victory__actions', null, this.rematchBtn, this.titleBtn, this.extras, this.roomKey),
    );
    this.el = h('div', 'va-victory va-hidden', { role: 'group', 'aria-hidden': 'true', 'data-interactive': '' }, this.card);
    this.el.inert = true;
  }

  roomVote(action?: () => void, count = 0, seats = 0, mine = false, busy = false): void {
    this.el.toggleAttribute('data-next',!!action);
    flag(this.roomKey, 'va-hidden', !action);
    this.roomKey.onclick = action ?? null;
    this.roomKey.disabled = busy;
    this.roomKey.setAttribute('aria-pressed',String(mine));
    setText(this.roomKey.querySelector('span')!, (mine ? 'Annulla cambio' : 'Cambia modalità') +
      (count ? ' · ' + count + '/' + seats : ''));
  }

  hide(immediate = true): void {
    this.roomVote();
    this.rematchBtn.disabled = false;
    setText(this.rematchLabel, 'Rivincita');
    setText(this.rematchLine, '');
    flag(this.rematchLine, 'va-hidden', true);
    void dismiss(this.el, 'fade', { immediate, duration: 180 });
  }

  present(s: MatchSummary | null, gs: GameState, record?: TableRecord): void {
    const winner = s?.winner ?? 0;
    const w = gs.player(winner);
    const list = record?.places;
    this.el.toggleAttribute('data-rules',!!record);
    this.el.toggleAttribute('data-places',!!list);
    const strip = this.cells[0]!.el.parentElement!;
    flag(strip,'va-hidden',!!list);
    flag(this.places,'va-hidden',!list);
    flag(this.subtitle,'va-hidden',!record || !!s?.mvp || !!s?.clutch);
    setText(this.subtitle, record?.detail ?? '');
    flag(this.extras,'va-hidden',!record);
    this.extras.replaceChildren();
    this.places.replaceChildren();
    this.rematchBtn.removeAttribute('data-mx');
    if (record) {
      this.rematchBtn.dataset.mx = 'again';
      for (const key of record.controls) {
        if (key.id === 'again') continue;
        const el = h('button', 'va-key va-key--ink', {type:'button', 'data-mx':key.id, title:key.label}, icon(key.icon),h('span','', {text:key.label}));
        el.onclick = () => { el.blur(); key.run(); };
        this.extras.append(el);
      }
    }
    if (list) {
      for (const [i,row] of list.entries()) {
        const name = h('b','',{text:row.name});
        this.places.append(h('div', 'va-victory__place' + (row.winner ? ' is-winner' : ''), { title:row.name + ' · ' + row.points },
          row.winner ? icon('trophy') : h('i','va-num',{text:String(i+1)}),name,
          row.detail ? h('small','',{text:row.detail}) : null, h('strong','va-num',{text:String(row.points)})));
      }
    }
    setVar(this.el, '--pc', PLAYER_COLORS[winner]);
    flag(this.el, 'is-p1', winner === 0);
    flag(this.el, 'is-p2', winner === 1);

    this.bandGlyph.replaceChildren(playerGlyph(winner));
    const title = record?.title ?? `Vince ${w.name}`;
    prepareText(this.bandName, title, FIT.line);
    const note = s?.suddenDeath ? (s.suddenDeath.coin ? 'Decisa dalla moneta' : 'Decisa allo spareggio') : '';
    setText(this.bandNote, note);
    flag(this.bandNote, 'va-hidden', !note);
    this.el.setAttribute('aria-label', record ? title + ' · ' + record.detail : `Vince ${w.name}, ${s!.scores[0]} a ${s!.scores[1]}${note ? '. ' + note : ''}`);

    // the archive registers the result: CAMPIONE inked in the winner's colour, with this table's match number
    ensureInkDefs();
    setVar(this.champ, '--ink', PLAYER_COLORS[winner]);
    this.champ.replaceChildren(inkBody(record?.seal ?? 'CAMPIONE', `verbale nº ${nextVerbale()}`));

    s?.rounds.forEach((r, i) => {
      const cell = this.cells[i];
      if (!cell) return;
      flag(cell.el, 'is-p1', r.winner === 0);
      flag(cell.el, 'is-p2', r.winner === 1);
      flag(cell.el, 'is-tie', r.winner === null);
      setText(cell.a, String(r.lines[0].total));
      setText(cell.b, String(r.lines[1].total));
      cell.el.title = `${CAT_WORDS[i]}: ${r.lines[0].total} a ${r.lines[1].total}`;
      cell.el.setAttribute('aria-label', cell.el.title);
    });

    const awards: HTMLElement[] = [];
    const mkAward = (a: Accolade | null, kind: 'mvp' | 'clutch') => {
      if (!a) return;
      const owner = gs.player(a.player);
      awards.push(
        h(
          'div',
          `va-award is-${kind}`,
          { style: `--pc:${PLAYER_COLORS[a.player]}` },
          h('img', 'va-award__face', { src: portraitSrc(a.character), alt: '', decoding: 'async' }),
          h(
            'div',
            'va-award__text',
            null,
            h('span', 'va-award__label', { text: kind === 'mvp' ? 'MVP' : 'Clutch' }),
            h('span', 'va-award__name', { text: a.character.name }),
            h('span', 'va-award__line', { text: `${owner.name} · ${CAT_WORDS[a.slot]} · ${a.detail}` }),
          ),
        ),
      );
    };
    mkAward(s?.mvp ?? null, 'mvp');
    mkAward(s?.clutch ?? null, 'clutch');
    this.awardsWrap.replaceChildren(...awards);
    flag(this.awardsWrap, 'va-hidden', awards.length === 0);

    this.rematchBtn.disabled = false;
    setText(this.rematchLabel, 'Rivincita');
    setText(this.rematchLine, '');
    flag(this.rematchLine, 'va-hidden', true);

    present(this.el, 'fade', { duration: 220, force: true });
    for (const [i, a] of [s?.mvp ?? null, s?.clutch ?? null].filter((x): x is Accolade => !!x).entries()) {
      const el = awards[i]?.querySelector<HTMLElement>('.va-award__name');
      if (el) prepareText(el, a.character.name, { ...FIT.heading, short: a.character.short });
    }
    fitPending(this.el);
    if (document.activeElement && this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();

    if (!isCalm()) {
      this.card.animate(
        [
          { opacity: 0, transform: 'translateY(40px) scale(0.94)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 460, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)' },
      );
      this.champ.animate(
        [
          { opacity: 0, transform: 'rotate(3deg) scale(1.14)' },
          { opacity: 1, transform: 'rotate(9deg) scale(0.96)', offset: 0.62 },
          { opacity: 1, transform: 'rotate(8deg)' },
        ],
        { duration: 280, delay: 620, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)', fill: 'backwards' },
      );
      staggerIn(list ? Array.from(this.places.children) as HTMLElement[] : this.cells.map((c) => c.el), { y: 12, duration: 300, step: 30, delay: 320 });
      staggerIn(awards, { y: 10, duration: 320, step: 60, delay: 520 });
    }
    if (!s) return;
    if (!isCalm() && this.band.offsetWidth) {
      this.band.animate([{ transform: 'scaleX(0.6)', opacity: 0 }, { transform: 'scaleX(1)', opacity: 1 }], {
        duration: 420,
        delay: 120,
        easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)',
        fill: 'backwards',
      });
      countUp(this.scoreA, s.scores[0], { duration: 0.7, delay: 0.25 });
      countUp(this.scoreB, s.scores[1], { duration: 0.7, delay: 0.25 });
      const winEl = winner === 0 ? this.scoreA : this.scoreB;
      window.setTimeout(() => pulseNum(winEl, { scale: 1.25, y: -6, duration: 360 }), 1000);
    } else {
      setText(this.scoreA, String(s.scores[0]));
      setText(this.scoreB, String(s.scores[1]));
    }
  }

  tableVote(label:string, message:string, disabled:boolean, closed:boolean): void {
    this.rematchBtn.disabled = disabled || closed;
    setText(this.rematchLabel,label);
    setText(this.rematchLine,message);
    flag(this.rematchLine,'va-hidden',!message);
    flag(this.rematchLine,'is-bad',closed);
  }

  rematchState(st: { mine: boolean; theirs: boolean; left: boolean; name: string; blocked: boolean; cancel: boolean }): void {
    this.rematchBtn.disabled = st.left || st.blocked || (st.mine && !st.cancel);
    setText(this.rematchLabel, st.left ? 'Rivincita' : st.mine ? (st.cancel ? 'Annulla voto' : 'In attesa…') : st.theirs ? 'Accetta la rivincita' : 'Rivincita');
    const msg = st.left
      ? `${st.name} ha lasciato la stanza`
      : st.theirs && !st.mine
        ? `${st.name} vuole la rivincita`
        : st.mine && !st.theirs
          ? `In attesa di ${st.name}…`
          : '';
    setText(this.rematchLine, msg);
    flag(this.rematchLine, 'is-bad', st.left);
    flag(this.rematchLine, 'va-hidden', !msg);
  }
}
