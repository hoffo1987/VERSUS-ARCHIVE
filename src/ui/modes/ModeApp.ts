import type { InspectController } from '../../game/InspectController';
import { Pickup } from './board/Pickup';
import type { DirectorDeps } from '../../game/MatchDirector';
import type { SynergyEngine } from '../../game/SynergyEngine';
import { markUnsealed } from '../../game/archiveRecord';
import { createGame, type Game } from '../../game/modes';
import type { Auction } from '../../game/modes/auction';
import { move, type Bout, type Card, type Move, type TableOptions } from '../../game/modes/match';
import { plan } from '../../game/modes/players';
import { BOSSES } from '../../game/modes/raid';
import { recordPuzzle, saveCampaign } from '../../game/modes/records';
import type { Survival } from '../../game/modes/survival';
import { randomSeed } from '../../game/pool';
import { TableRoom } from '../../net/TableRoom';
import type { SeatTicket } from '../../net/RelayClient';
import type { Format } from '../../net/tableProtocol';
import { h } from '../hud/dom';
import { icon } from '../hud/glyphs';
import { isCalm } from '../hud/motion';
import { ACCESS, CATALOG, SECTIONS } from './catalog';
import { tableCue } from './cues';
import { diagram } from './diagrams';
import { actions, band, button, info, over, pad, primary, tiny } from './kit';
import { Lobby, type LobbyHost } from './Lobby';
import { Play, type PlayHost } from './Play';
import { logbook, scoreboard } from './reports';
import { Tabletop } from './board/Tabletop';
import { prints } from './board/prints';
import { Stage } from './Stage';
import { Exhibit } from './cabinet/Exhibit';
import { Motion, type Screen } from './Motion';
import { counterfoil, signet } from './signet';
import './modes.css';

const SPEED = 'va.formats.fast';
const shortcut = (key: string) => '[data-mx="' + key + '"]';
function preference(): boolean {
  try {
    const value = localStorage.getItem(SPEED);
    return value !== null ? value === '1' : isCalm();
  } catch { return isCalm(); }
}

/** One owner for all input, clocks, room recovery, presentation and storage outside classic play. */
export class ModeApp implements LobbyHost, PlayHost {
  private readonly root = h('div', 'mx');
  private readonly page = h('div', 'mx-page', { 'data-interactive': '', tabindex: -1 });
  private readonly stage: Stage;
  private table: Tabletop | null = null;
  private exhibit: Exhibit | null = null;
  private readonly lobby = new Lobby(this);
  private readonly abort = new AbortController();
  private readonly motion = new Motion();
  private view: Play | null = null;
  private decision = '';
  private unlocked = '';
  private modal: HTMLElement | null = null;
  private focus: HTMLElement | null = null;
  private pickup?: Pickup;
  private bots = new Set<number>();
  private timer: number | null = null;
  private seen = 0;
  private seenMove = -1;
  private ended = false;
  private disposed = false;
  private zone = '';
  private formatting = false;
  private saveFailed = false;
  fast = preference();
  game: Game | null = null;
  room: TableRoom | null = null;

  /** The stage takes the entire 3D surface during entrances and replays. */
  get coversTable(): boolean {
    return !this.stage.busy && !this.game;
  }

  get frameInterval(): number {
    return this.stage.busy ? 98 : this.exhibit?.interval ?? 98;
  }

  drawCabinet(now: number): boolean {
    if (this.disposed) return false;
    if (this.stage.busy || this.game) {
      this.pickup?.frame();
      this.table?.frame(now);
      return false;
    }
    if (!this.exhibit) return false;
    try {
      this.exhibit.draw(now);
      return true;
    } catch (e) {
      // The paper catalogue is always playable, even if a driver rejects a material.
      this.exhibit.dispose();
      this.exhibit=null;
      console.warn('[Modalità] Vetrina 3D non disponibile',e);
      return false;
    }
  }

  constructor(
    private readonly d: DirectorDeps,
    private readonly synergy: SynergyEngine,
    readonly leave: () => void,
    readonly classic: () => void,
    private readonly inspect: InspectController,
    invitation?: string | SeatTicket,
  ) {
    this.stage = new Stage(d, synergy);
    this.root.append(this.page, this.stage.el);
    d.hud.mountFormats(this.root);
    if (d.rm?.renderer) {
      try { this.exhibit = new Exhibit(d, this.root, this.abort.signal); }
      catch (e) { console.warn('[Modalità] Inizializzazione della vetrina non riuscita', e); }
    }
    d.music?.stopCharacter(0.35);
    d.music?.playPhase('title');
    void d.sm.rig.goTo('idle', { duration: 0.8 });
    this.root.addEventListener('click', (e) => {
      const key = (e.target as Element).closest<HTMLElement>('button, summary');
      if (!key || key.classList.contains('mx-exhibit')) return;
      if (key.matches('.mx-index-entry:not(.is-picked)')) d.audio.play('ui_select_pick', { volume: .52 });
      else if (key.matches('.mx-tabs > button')) d.audio.play('ui_title_archive', { volume: .43, rate: 1.16 });
      else if (key.matches('[data-card]')) d.audio.play('card_whoosh', { volume: .27, rate: 1.19 });
      else if (key.matches('[data-mx="back"], [data-mx="close-modal"]')) d.audio.play('ui_panel_close', { volume: .52 });
      else d.audio.play('ui_click', { volume: .44 });
    }, { capture: true, signal: this.abort.signal });
    let lastHover = -100;
    this.root.addEventListener('pointerover', (e) => {
      if(e.pointerType !== 'mouse' || performance.now() - lastHover < 96) return;
      const key = (e.target as Element).closest('.mx-index-entry, .mx-tabs > button');
      if(!key || e.relatedTarget instanceof Node && key.contains(e.relatedTarget)) return;
      lastHover = performance.now();
      d.audio.play('ui_hover', { volume: .25 });
    }, { passive: true, signal: this.abort.signal });
    window.addEventListener('keydown', (e) => this.onKey(e), { capture: true, signal: this.abort.signal });
    if (typeof invitation === 'string') this.lobby.join(invitation);
    else if (invitation) this.connect((r) => r.resume(invitation));
    else this.lobby.index();
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.pickup?.dispose();
    this.exhibit?.dispose();
    this.table?.dispose();
    this.table = null;
    this.clearTimer();
    this.stage.destroy();
    this.cancelRoom();
    this.root.remove();
  }

  toggleSpeed(): void {
    this.fast = !this.fast;
    try { localStorage.setItem(SPEED, this.fast ? '1' : '0'); } catch { /* session only */ }
  }

  private clearTimer(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  private onKey(e: KeyboardEvent): void {
    if (this.disposed || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element)?.closest?.('.va-audio, .va-settings')) return;
    if (this.pickup) return this.pickup.key(e);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (this.stage.busy) return this.stage.cancel();
      if (this.modal) return this.dismiss();
      if (this.game) return this.exitMenu();
      if (this.lobby.view === 'waiting') this.lobby.leaveRoom();
      else if (this.lobby.view === 'index') this.leave();
      else this.lobby.index();
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.target instanceof HTMLElement && e.target.classList.contains('mt-strip') &&
        ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const strip = e.target;
      if (e.key === 'Home') strip.scrollLeft = 0;
      else if (e.key === 'End') strip.scrollLeft = strip.scrollWidth;
      else {
        const step = strip.querySelector<HTMLElement>('.mx-score')?.offsetWidth ?? 104;
        strip.scrollLeft += (step + 7) * (e.key === 'ArrowRight' ? 1 : -1);
      }
      return;
    }
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      return;
    }
    if (this.stage.busy && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.stage.skipOne();
      return;
    }
    if (!this.modal && !this.game && this.lobby.view === 'index') {
      if (e.key === '?') return this.rules(this.lobby.format);
      if (e.shiftKey) return;
      if (e.key === 'Enter' && document.activeElement === this.page) {
        e.preventDefault();
        this.page.querySelector<HTMLButtonElement>(shortcut('setup'))?.click();
        return;
      }
      if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        const group = e.key==='ArrowLeft' || e.key==='ArrowRight';
        const rows = [...this.page.querySelectorAll<HTMLButtonElement>(group ? '.mx-tabs > button' : '.mx-index-entry')];
        const index = rows.findIndex(el=>el.classList.contains('is-picked'));
        const delta = e.key==='ArrowLeft' || e.key==='ArrowUp' ? -1 : 1;
        const target = e.key==='Home' ? 0 : e.key==='End' ? rows.length-1 : (index+delta+rows.length)%rows.length;
        if (index!==target) rows[target]?.click();
        const next=this.page.querySelector<HTMLElement>('.mx-index-entry.is-picked');
        next?.focus({preventScroll:true});
        next?.scrollIntoView({block:'nearest'});
        return;
      }
    }
    if (e.repeat || this.modal || this.stage.busy || !this.game) return;
    const k = e.key.toLowerCase();
    if (k === 's') return this.book();
    if (k === 'i') {
      const current = this.table?.underPointer;
      if (current) this.see(current);
      else this.page.querySelector<HTMLButtonElement>(shortcut('inspect'))?.click();
      return;
    }
    if (['arrowleft','arrowright'].includes(k)) {
      const choices = [...this.page.querySelectorAll<HTMLButtonElement>('[data-card][aria-pressed]')];
      const i = choices.findIndex(o => o.getAttribute('aria-pressed') === 'true');
      if (choices.length) {
        e.preventDefault();
        choices[(i + (k === 'arrowright' ? 1 : -1) + choices.length) % choices.length]!.click();
      }
      return;
    }
    if (k === '?') return this.rules(this.game.options.format);
    const slot = Number(k) - 1;
    let selector = '';
    if (this.game.kind === 'bank' && this.game.phase === 'vote' && (k === 'a' || k === 'b')) {
      selector = 'button[data-card="' + (k === 'a' ? 0 : 1) + '"]';
    } else if (this.game.kind === 'king' && slot >= 0 && slot < 3) {
      selector = 'button[data-card="' + slot + '"]';
    } else if (slot >= 0 && slot < 7) {
      selector = 'button[data-slot="' + slot + '"]';
    } else if (k === 'r') selector = shortcut(this.game.kind === 'survival' ? 'refresh' : 'reroll');
    else if (k === 'p') selector = shortcut('pass');
    if (selector) {
      e.preventDefault();
      this.page.querySelector<HTMLButtonElement>(selector)?.click();
    }
  }

  show(body: HTMLElement, format: Format, preserve = false): void {
    if (this.disposed) return;
    const scroll = preserve ? this.page.scrollTop : 0;
    const focused = document.activeElement as HTMLElement | null;
    const attr = focused && this.page.contains(focused) && preserve ? [...focused.attributes].find((a) => ['data-format','data-mx','data-card','data-slot','data-boss'].includes(a.name)) : null;
    const def = body.querySelector('.mx-exhibit[data-piece="access"]') ? ACCESS : CATALOG[format];
    const screen: Screen = this.game ? (this.game.end ? 'final' : body.hasAttribute('data-handover') ? 'private' : 'play') : this.lobby.view;
    if (!this.game) {
      this.table?.dispose();
      this.table = null;
      this.root.removeAttribute('data-table');
    } else {
      this.motion.clear();
      if (!this.root.hasAttribute('data-table')) {
        this.exhibit?.suspend();
        this.root.setAttribute('data-table','');
        for (const k of ['ambient','lit','depth']) delete this.root.dataset[k];
      }
    }
    this.root.dataset.format = format;
    this.root.dataset.view = screen;
    this.root.style.setProperty('--tone', def.ink);
    this.root.style.setProperty('--accent', def.accent);
    if (format === 'raid' && (this.game || screen === 'setup')) {
      body.dataset.opponent = BOSSES[(this.game?.options ?? this.lobby.settings).boss]!.id;
    }
    this.page.replaceChildren(body);
    this.page.scrollTop = scroll;
    if (!this.game) {
      this.exhibit?.mount(body,format);
      this.motion.stage(body, screen, format, CATALOG[format].section);
    }
    if (attr) this.page.querySelector<HTMLElement>('[' + attr.name + '="' + CSS.escape(attr.value) + '"]')?.focus({ preventScroll: true });
    else if (!preserve && !this.modal && !document.activeElement?.closest('.va-audio')) this.page.focus({ preventScroll: true });
  }

  private overlay(label: string, content: HTMLElement): void {
    this.motion.clear();
    this.clearTimer();
    const active = document.activeElement as HTMLElement | null;
    this.modal?.remove();
    this.focus = active;
    const close = tiny('Chiudi', () => this.dismiss(), 'close', 'close-modal');
    const card = h('div', 'mx-dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
    const isMenu = content.classList.contains('mx-intermission');
    const isBook = content.classList.contains('mx-book');
    if (this.game && (isBook || isMenu)) {
      const f = this.game.options.format, def = CATALOG[f];
      const head = h('header', 'mx-binding', null, signet(f),
        h('div', 'mx-imprint', null, over(label), h('h2', '', null, def.name)),
        counterfoil(this.game), close);
      if (isMenu) {
        card.classList.add('mt-pause');
        card.append(head,content);
      } else {
        card.classList.add('is-wide');
        const dividers = content.querySelector('.mx-dividers');
        if (dividers) head.append(dividers);
        card.append(head, content);
      }
    } else card.append(band(h('h2', '', null, label), close), content);
    const wrap = h('div', 'mx-overlay', { 'data-interactive': '' }, card);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) this.dismiss(); });
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focus = [...card.querySelectorAll<HTMLElement>('button:not(:disabled),summary,input')]
        .filter(el => el.tabIndex >= 0 && el.getClientRects().length);
      const start = focus[0]!, end = focus.at(-1)!;
      if (e.shiftKey && document.activeElement === start) { e.preventDefault(); end.focus(); }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); start.focus(); }
    });
    this.modal = wrap;
    this.root.append(wrap);
    if (content.classList.contains('mx-instructions')) this.motion.diagram(content);
    this.page.inert = true;
    close.focus({ preventScroll: true });
    this.d.audio.play('ui_panel_open', { volume: 0.54 });
  }

  private dismiss(redraw = true): void {
    this.pickup?.dispose();
    this.pickup = undefined;
    this.modal?.remove();
    this.modal = null;
    this.page.inert = false;
    this.focus?.focus({ preventScroll: true });
    this.focus = null;
    if (this.game && redraw && (this.room || this.bots.has(this.seat))) this.update(true);
  }

  rules(f: Format): void {
    const def = CATALOG[f];
    const g = this.game;
    const cfg = g?.options ?? this.lobby.settings;
    const rules = [...def.rules];
    if (cfg.allIn && f !== 'allin') rules.push(...CATALOG.allin.rules.slice(1));
    if (cfg.comeback && f !== 'comeback') rules.push(...CATALOG.comeback.rules.slice(1));
    if (!['bank','king'].includes(f)) rules.push('Carte della stessa serie o con tag comuni ottengono bonus fino a +12. Il Capitano aiuta le altre sei categorie.');
    if (!['bank','king'].includes(f)) {
      const swap = ['box','thrones','auction'].includes(f) ? '' : ' Per scambiare, scegli due carte e premi Scambia.';
      rules.push('Trascina una carta sulla categoria, oppure selezionala e tocca la sede.' + swap);
    }
    rules.push('Tieni premuta una carta scoperta o fai clic destro per esaminarla. Trascina il modello centrale per ruotarlo.');
    const keys = [f === 'bank' ? ['A / B', 'Vota'] : f === 'king' ? ['1–3', 'Scegli carta'] : ['1–7', 'Slot']];
    if (['market','thrones','pairs','king','raid','puzzle','survival'].includes(f)) keys.push(['← →','Carta']);
    keys.push(['I','Fascicolo']);
    if (['allin','comeback','raid','survival'].includes(f)) keys.push(['R', 'Cambia']);
    if (def.section === 'versus' && f !== 'box' || f === 'pairs' || f === 'auction' || cfg.allIn || cfg.comeback) keys.push(['P', 'Passa']);
    keys.push(['S', 'Registro'], ['Esc', 'Menu'], ['Spazio', 'Salta']);
    this.overlay(def.name, h('section', 'mx-instructions', null,
      h('div','mx-manual-head',null,signet(f),h('div','',null,over(SECTIONS[def.section]),info(def.line))),
      diagram(cfg),
      h('ol', '', null, ...rules.map((r, i) => h('li', '', null, h('b', '', null, pad(i + 1)), r))),
      h('div', 'mx-hotkeys', null, ...keys.map(([key, text]) =>
        h('span', '', null, h('kbd', '', null, key), text))),
      primary('Ho capito', () => this.dismiss(), 'check', 'understood')));
  }

  see(c: Card, placement?: string): void {
    const table = this.table, g = this.game;
    if (!table || !g || this.pickup || this.stage.busy || this.disposed) return;
    this.clearTimer();
    const before = this.revision();
    const pickup: Pickup = this.pickup = new Pickup(this.inspect,this.d.hud,this.root,watch => {
      if (this.pickup !== pickup) return;
      this.pickup = undefined;
      pickup.dispose();
      if (this.disposed || this.game !== g) return;
      if (before !== this.revision()) {
        this.dismiss(false);
        this.update(true);
      } else if (watch) this.present(c,[],false,true,undefined,() => this.see(c,placement));
      else if (!this.modal && (this.room || this.bots.has(this.seat))) this.update(true);
    });
    void pickup.take(table,c,!!g.end,placement);
  }

  book(): void {
    if (this.game) this.overlay('Registro della partita', logbook(this.game, this.replay, this.reviewCard));
  }

  private exitMenu(): void {
    const g = this.game!;
    const message = this.room ? 'Uscendo chiuderai la stanza per tutti.' :
      g.kind === 'survival' && !g.end ? (this.saveFailed ? 'Salvataggio non disponibile. Se esci perderai la corsa.' : 'La corsa è salvata su questo dispositivo.') :
      g.end ? 'Vuoi tornare alla selezione?' : 'Uscendo perderai la partita in corso.';
    const saved = g.kind === 'survival' && !g.end && !this.saveFailed;
    this.overlay('Menu della partita', h('div', 'mx-intermission', null,
      actions(primary(g.end ? 'Torna ai risultati' : 'Riprendi', () => this.dismiss(), 'play', 'resume'),
        button('Cambia modalità', () => this.index(), 'grid', '', 'exit'),
        button('Menu principale', this.leave, 'back', '', 'title')),
      h('div', 'mx-exit-note' + (saved ? ' is-saved' : ''), null,
        icon(this.room ? 'globe' : saved ? 'check' : 'archive'), info(message))));
  }

  private index(): void {
    const g = this.game;
    if (!g) return;
    this.dismiss(false);
    this.clearTimer();
    this.cancelRoom();
    this.game = null;
    this.view = null;
    this.d.music?.playPhase('title');
    this.d.sm.setTurn(null);
    this.lobby.index(CATALOG[g.options.format].section, g.options.format);
  }

  local(options: TableOptions, names: string[], bots: number[], resume?: Survival): void {
    this.cancelRoom();
    this.bots = new Set(bots);
    this.start(resume ?? createGame(options, names, randomSeed()), !!resume);
  }

  online(name: string, cfg: TableOptions | string): void {
    this.connect((r) => typeof cfg === 'string' ? r.join(name, cfg) : r.create(name, cfg));
  }

  private connect(init: (r: TableRoom) => void): void {
    this.cancelRoom();
    this.bots.clear();
    const r = this.room = new TableRoom();
    let displayed = '';
    r.onChange = () => {
      if (this.disposed || this.room !== r) return;
      if (r.error && this.game && !this.game.end) {
        this.stage.cancel();
        this.dismiss(false);
        this.game = null;
      }
      if (!r.ready || !r.game) {
        if (this.game?.end) this.update(true);
        else this.lobby.waiting(r);
      } else if (this.game !== r.game) {
        this.start(r.game, r.game.log.length > 0);
        displayed = this.revision();
      } else if (!this.stage.busy) {
        // A room also sends synchronisation entries with no change to the
        // visible match. Never interrupt a gesture or a replay for those.
        const next = this.revision();
        if (next === displayed) return;
        displayed = next;
        this.update(true);
      }
    };
    init(r);
  }

  cancelRoom(): void {
    const r = this.room;
    this.room = null;
    r?.close();
    if (new URL(location.href).searchParams.has('table')) {
      const url = new URL(location.href);
      url.searchParams.delete('table');
      history.replaceState(null, '', url);
    }
  }

  private start(g: Game, resumed: boolean): void {
    this.dismiss(false);
    this.stage.cancel();
    this.clearTimer();
    this.game = g;
    this.seenMove = resumed ? g.log.length : -1;
    this.seen = resumed ? g.bouts.length : 0;
    this.view = null;
    this.decision = this.unlocked = this.zone = '';
    this.saveFailed = false;
    this.ended = resumed && !!g.end;
    this.d.music?.playPhase('draft');
    this.d.audio.play('match_modifier', { volume: 0.65 });
    this.d.sm.hazePulse(CATALOG[g.options.format].accent, 0.55, 1.2);
    this.update();
  }

  private get seat(): number {
    if (!this.game) return -1;
    return this.room?.seat ?? this.game.waiting[0] ?? 0;
  }

  private get masked(): boolean {
    const g = this.game!;
    return !this.room && g.secret && g.options.seats - this.bots.size > 1 && this.unlocked !== this.decision;
  }

  send(m: Move): void {
    const g = this.game;
    if (!g || this.disposed || this.stage.busy || this.modal || this.pickup || this.masked || this.bots.has(this.seat)) return;
    if (this.room) {
      this.room.submit(m);
      return;
    }
    this.commit(g, this.seat, m);
  }

  private commit(g: Game, seat: number, m: Move): void {
    if (g !== this.game || !g.play(seat, m)) return;
    this.update();
  }

  private rematch = () => {
    const g = this.game!;
    if (this.room) this.room.submit(move('again'));
    else this.local(g.options, g.names, [...this.bots]);
  };

  private reveal(g: Game): Card | null {
    if (this.fast) return null;
    if (g.kind === 'versus') {
      if (g.phase === 'draw' || g.phase === 'give') return g.optionsOnTable[0]!;
      if (g.revealed && (g.options.format === 'box' || g.options.silent || g.revealed.rarity === 'mythic')) return g.revealed;
    }
    if (g.kind === 'raid' && g.log.length === 0) return g.enemy;
    if (g.kind === 'auction' && g.phase === 'award' && g.current.rarity === 'mythic') return g.current;
    if (g.kind === 'survival' && g.boss && g.phase === 'formation' && g.chapter?.win) {
      const last = g.log.at(-1)?.move.t;
      if (last && ['reward', 'train', 'adopt', 'tag', 'recover'].includes(last)) return g.boss;
    }
    return null;
  }

  private advance(g: Game): boolean {
    if (this.seenMove === g.log.length) return false;
    this.seenMove = g.log.length;
    const last = g.log.at(-1);
    const sound = last && tableCue(g, last);
    if (sound) this.d.audio.play(sound.key, { volume: sound.volume, rate: sound.rate });
    if (g.kind === 'survival') this.saveFailed = !saveCampaign(g);
    if (g.options.format === 'puzzle' && g.end && !this.ended) this.saveFailed = !recordPuzzle(g.options.day, g.scores[0]!);
    const bouts = g.bouts.slice(this.seen);
    this.seen = g.bouts.length;
    if (bouts.length) markUnsealed(bouts.filter((b) => !b.forfeit).flatMap((b) => b.round.characters.map((c) => c.id)));
    const league = g.kind === 'auction' && g.end ? g : undefined;
    if (league) markUnsealed(league.teams.flatMap((team) => team.flatMap((c) => c ? [c.id] : [])));
    const entrance = this.reveal(g);
    if (!bouts.length && !entrance && !league) return false;
    this.present(entrance, bouts, this.fast, false, league);
    return true;
  }

  private replay = (bouts: Bout[], league?: Auction) => this.present(null, bouts, false, true, league);
  private reviewCard = (card: Card, placement?: string) => this.see(card, placement);

  private revision(): string {
    const r = this.room;
    return JSON.stringify([this.game?.log.length,r?.epoch,r?.seat,r?.client.status,
      r?.offline,r?.error,r?.pendingMove,r?.votes.size]);
  }

  private present(c: Card | null, bouts: Bout[], fast: boolean, manual = false, league?: Auction, reopen?: () => void): void {
    const g = this.game!;
    this.clearTimer();
    // Keep an expanded fixture, chapter or profile where the player left it. The room
    // may advance during playback, in which case return to the new decision instead.
    const before = manual ? this.revision() : '';
    const previous = document.activeElement as HTMLElement | null;
    const modal = this.modal;
    if (modal) modal.hidden = true;
    this.motion.clear();
    this.exhibit?.suspend();
    const table = this.table, restore = table?.bookmark();
    let teams = g.kind === 'versus' || g.kind === 'raid' || g.kind === 'survival' ? g.teams : [];
    // the crew on the table is the one that fights: whoever takes the place of the fallen waits for the outcome
    const fallen = g.kind === 'survival' ? g.chapter?.casualty : undefined;
    const lost = fallen && bouts.find((b) => b.round.characters[0] === fallen);
    if (lost) {
      const crew = teams[0]!.slice();
      crew[lost.round.index] = fallen;
      teams = [crew, teams[1]!];
    }
    const placed = !manual && ['put','take','swap','return','adopt','recover'].includes(g.log.at(-1)?.move.t ?? '');
    let landing = false;
    if (table) {
      // nothing comes apart under a film that does not wait for it
      table.quick = fast || !placed;
      if (!manual && teams.length && (!fast || placed)) {
        landing = placed || table.landing;
        table.background(teams);
      } else table.suspend();
    }
    this.page.hidden = true;
    void this.stage.show(c, bouts, fast, g.options.format, league, table, landing).then(() => {
      if (this.disposed || this.stage.busy) return;
      this.page.hidden = false;
      if (this.game !== g) return;
      if (manual && before === this.revision()) {
        if (modal) modal.hidden = false;
        if (previous?.isConnected) previous.focus({ preventScroll: true });
        this.music(g);
        restore?.();
        reopen?.();
        return;
      }
      if (modal) this.dismiss(false);
      this.update();
    });
  }

  private music(g: Game): void {
    if (g.end) this.d.music?.playPhase(g.verdict?.success === false ? 'showdown' : 'victory');
    else this.d.music?.playPhase(g.bouts.length && (g.kind === 'versus' || g.phase === 'result') ? 'showdown' : 'draft');
  }

  private update(preserve = false): void {
    const g = this.game;
    if (!g || this.disposed || this.stage.busy || this.modal || this.pickup || this.formatting) return;
    this.clearTimer();
    if (this.advance(g)) return;
    const seat = this.seat;
    const key = [g.step, seat, g.phase, +g.waiting.includes(seat)].join('-');
    const changed = key !== this.decision;
    if (changed) {
      this.view = new Play(this);
      this.decision = key;
    }
    if (g.end && !this.ended) {
      this.ended = true;
      this.d.audio.play(g.verdict?.success === false ? 'ui_denied' : 'match_victory', { volume: 0.65 });
    }
    this.music(g);
    this.paint(preserve && !changed,!!this.room && !changed && preserve);
    if (!g.end && this.bots.has(seat) && !this.room) {
      this.timer = window.setTimeout(() => {
        if (g !== this.game || this.disposed || this.modal || this.stage.busy || this.decision !== key) return;
        this.commit(g, seat, plan(g, seat));
      }, g.phase === 'result' ? 2500 : g.phase === 'auction' ? 440 : 810);
    }
  }

  refresh(): void { this.paint(true); }

  private paint(preserve: boolean, remote = false): void {
    if (!this.game || this.disposed) return;
    this.formatting = true;
    const g = this.game;
    const net = this.room;
    const seat = this.seat;
    const cpu = this.bots.has(seat);
    const watching = !g.end && (cpu || !g.waiting.includes(seat) || !!net?.pendingMove || !!net && net.client.status !== 'online');
    const who = net && !watching ? 'Tocca a te' : g.waiting.length > 1 && watching ? 'Scelte segrete' : 'Tocca a ' + g.names[g.waiting[0] ?? 0];
    const vote = net?.votes.has(seat) ? 'Pronti ' + net.votes.size + '/' + g.names.length : '';
    const pos = this.view!.render(g, {
      seat, who, progress: progress(g), watching, sent: !!net?.pendingMove,
      unlock: !watching && this.masked ? () => { this.unlocked = this.decision; this.update(); } : undefined,
      again: this.rematch, index: () => this.index(), vote: net?.error ? 'Stanza chiusa' : vote, replay: this.replay,
    });
    const body = prints(pos,{
      see: (c, place) => this.see(c,place), pause: () => this.exitMenu(), guide: () => this.rules(g.options.format),
      book: () => this.book(), fast: this.fast, speed: () => { this.toggleSpeed(); this.refresh(); },
    },g.phase);
    const head = body.querySelector<HTMLElement>('.mt-header')!;
    const network = net ? h('div', 'mx-net', { role: 'status' }, icon('globe'),
      h('b', '', null, net.code), h('em','',null,g.names[seat]),
      h('span', net.error || net.client.status !== 'online' || net.offline.length ? 'is-pending' : '', null,
        net.error || (net.client.status !== 'online' ? 'Riconnessione…' : net.offline.length ? 'Offline · ' + net.offline.join(', ') : 'Connesso'))) : null;
    if (network) head.append(network);
    if (this.saveFailed) head.append(info('Salvataggio non disponibile su questo dispositivo.'));
    if (['bank','king','auction','thrones'].includes(g.kind) && !pos.private) {
      const strip = scoreboard(g);
      strip.classList.add('mt-strip');
      strip.setAttribute('role','group');
      strip.setAttribute('aria-label',g.kind==='king' && !g.end ? 'Campione, sfidanti in ordine di turno e punteggi' : 'Punteggi dei partecipanti');
      strip.dataset.follow = String(g.verdict?.winners[0] ?? (g.waiting.includes(seat) ? seat : g.waiting[0] ?? g.actor));
      head.append(strip);
    } else if (pos.event) head.append(h('div','mt-event',{role:'status'},pos.event));
    const key = [g.kind,g.phase,seat,g.step].join('/');
    // Another ballot may arrive during a local drag or between pointerdown
    // and pointerup. Update the public register, never rebuild that hand.
    if (remote && this.table && key === this.zone && !watching && !g.end && this.table.tally(pos,body)) {
      this.formatting = false;
      return;
    }
    this.show(body, g.options.format, preserve || key === this.zone && !!net);
    if (this.d.sm.scene) {
      this.table ??= new Tabletop(this.d,this.synergy,this.root,this.reviewCard);
      this.table.quick = this.fast;
      this.table.show(pos,body);
    }
    this.zone = key;
    this.formatting = false;
  }
}

function progress(g: Game): string {
  switch (g.kind) {
    case 'auction': return 'Lotto ' + (g.lot + 1) + '/' + g.lots.length;
    case 'bank': return 'Mano ' + (g.bouts.length + (g.phase === 'result' ? 0 : 1)) + '/' + g.total;
    case 'king': return 'Duello ' + (g.bouts.length + (g.phase === 'result' ? 0 : 1));
    case 'raid': return g.goal === 7 ? '7–0' : 'Raid';
    case 'survival': return g.boss ? 'Boss' : pad(g.stage);
    case 'thrones': return g.phase === 'bet' ? '×2' : 'Mano ' + (g.turn+1) + '/7';
    case 'versus':
      if (g.phase === 'swap') return 'Scambio';
      if (g.placed === 14) return 'Duello ' + Math.min(g.index + (g.phase === 'return' ? 0 : 1), 7) + '/7';
      return g.options.format === 'box' ? 'Offerta ' + (g.placed / 2 + 1) + '/7' : 'Scelta ' + (g.placed + 1) + '/14';
  }
}
