import { Pickup } from './board/Pickup';
import type { DirectorDeps, MatchDirector } from '../../game/MatchDirector';
import type { PlayerId } from '../../engine/layout';
import { markUnsealed } from '../../game/archiveRecord';
import { createGame, type Game } from '../../game/modes';
import type { Auction } from '../../game/modes/auction';
import { move, type Bout, type Card, type Move, type TableOptions } from '../../game/modes/match';
import { plan } from '../../game/modes/players';
import { BOSSES } from '../../game/modes/raid';
import { recordPuzzle, saveCampaign } from '../../game/modes/records';
import type { Survival } from '../../game/modes/survival';
import { randomSeed } from '../../game/pool';
import { TableRoom, gameSignature } from '../../net/TableRoom';
import type { OnlineSession } from '../../net/OnlineSession';
import type { Format } from '../../net/tableProtocol';
import { h } from '../hud/dom';
import { isCalm } from '../hud/motion';
import { CATALOG, SECTIONS } from './catalog';
import { tableCue } from './cues';
import { diagram } from './diagrams';
import { band, info, over, pad, primary, tiny } from './kit';
import { Play, type PlayHost } from './Play';
import { logbook, roomScores, scoreboard } from './reports';
import { Tabletop } from './board/Tabletop';
import type { TableRecord } from '../hud/VictoryBoard';
import type { Order } from '../hud/Desk';
import type { PauseOptions } from '../hud/Sheet';
import { orders } from './board/orders';
import { prints } from './board/prints';
import { captains, Stage } from './Stage';
import { buildSummary } from '../../game/rules';
import { animateDiagram } from './Motion';
import { counterfoil, signet } from './signet';
import './modes.css';

const SPEED = 'va.formats.fast';
function preference(): boolean {
  try {
    const value = localStorage.getItem(SPEED);
    return value !== null ? value === '1' : isCalm();
  } catch { return isCalm(); }
}

/** One owner for all input, clocks, room recovery, presentation and storage outside classic play. */
export class ModeApp implements PlayHost {
  private readonly root = h('div', 'mx');
  private readonly page = h('div', 'mx-page', { 'data-interactive': '', tabindex: -1 });
  private readonly stage: Stage;
  private table: Tabletop | null = null;
  private readonly abort = new AbortController();
  private view: Play | null = null;
  private decision = '';
  private warmedLot = -1;
  private unlocked = '';
  private modal: HTMLElement | null = null;
  private focus: HTMLElement | null = null;
  private pickup?: Pickup;
  private bots = new Set<number>();
  private timer: number | null = null;
  private seen = 0;
  private seenMove = -1;
  private ended = false;
  private showingResult = false;
  private disposed = false;
  private paused = false;
  private zone = '';
  private formatting = false;
  private saveFailed = false;
  fast = preference();
  game: Game | null = null;
  room: TableRoom | null = null;

  frame(now: number): void {
    if (this.disposed) return;
    this.pickup?.frame();
    this.table?.frame(now);
  }

  constructor(
    private readonly d: DirectorDeps,
    private readonly director: MatchDirector,
    readonly leave: () => void,
    private readonly choose: (settings: TableOptions) => void,
  ) {
    this.stage = new Stage(d, director);
    this.root.append(this.page, this.stage.el);
    d.hud.mountFormats(this.root);
    d.music?.stopCharacter(0.35);
    this.root.addEventListener('click', (e) => {
      const key = (e.target as Element).closest<HTMLElement>('button, summary');
      if (!key) return;
      if (key.matches('[data-card]')) d.audio.play('card_whoosh', { volume: .27, rate: 1.19 });
      else if (key.matches('[data-mx="back"], [data-mx="close-modal"]')) d.audio.play('ui_panel_close', { volume: .52 });
      else d.audio.play('ui_click', { volume: .44 });
    }, { capture: true, signal: this.abort.signal });
    window.addEventListener('keydown', (e) => this.onKey(e), { capture: true, signal: this.abort.signal });
  }

  skipOne() {
    if (!this.stage.busy || this.paused) return false;
    this.stage.skipOne();
    return true;
  }

  private get gs() { return this.director.gs; }
  slabAt(p: PlayerId, slot: number) { return this.table?.slabAt(p, slot); }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.dismiss(false);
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
    if (this.paused || (this.d.hud.isBlocking && !this.pickup) || this.disposed || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element)?.closest?.('.va-audio, .va-settings')) return;
    if (this.pickup) return this.pickup.key(e);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (this.stage.busy) return this.stage.cancel();
      if (this.modal) return this.dismiss();
      if (this.game) this.d.hud.handlers.pause?.();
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
    if (e.repeat || this.modal || this.stage.busy || !this.game) return;
    const k = e.key.toLowerCase();
    if (k === 'l') return this.book();
    if (k === 'i') {
      const current = this.table?.underPointer;
      if (current) this.see(current);
      else if (this.gs.current) this.see(this.gs.current);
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
    if (k === 'enter' && !(e.target instanceof HTMLButtonElement) && this.d.hud.tableKey('swap')) { e.preventDefault(); return; }
    if (k === 'r') { this.d.hud.tableKey(this.game.kind === 'survival' ? 'refresh' : 'reroll'); return; }
    if (k === 'p') { this.d.hud.tableKey('pass'); return; }
    if ((slot >= 0 && slot < 7) || k === 'a' || k === 'b') {
      if (this.d.hud.tableKey(k)) e.preventDefault();
    }
  }

  show(body: HTMLElement, format: Format, preserve = false): void {
    if (this.disposed) return;
    const scroll = preserve ? this.page.scrollTop : 0;
    const focused = document.activeElement as HTMLElement | null;
    const attr = focused && this.page.contains(focused) && preserve ? [...focused.attributes].find((a) => ['data-format','data-mx','data-card','data-slot','data-boss'].includes(a.name)) : null;
    const def = CATALOG[format];
    const screen = this.game?.end ? 'final' : body.hasAttribute('data-handover') ? 'private' : 'play';
    this.root.setAttribute('data-table','');
    this.root.dataset.format = format;
    this.root.dataset.view = screen;
    this.root.style.setProperty('--tone', def.ink);
    this.root.style.setProperty('--accent', def.accent);
    if (format === 'raid' && this.game) {
      body.dataset.opponent = BOSSES[this.game.options.boss]!.id;
    }
    this.page.replaceChildren(body);
    this.page.scrollTop = scroll;
    if (attr) this.page.querySelector<HTMLElement>('[' + attr.name + '="' + CSS.escape(attr.value) + '"]')?.focus({ preventScroll: true });
    else if (!preserve && !this.modal && !document.activeElement?.closest('.va-audio')) this.page.focus({ preventScroll: true });
  }

  private overlay(label: string, content: HTMLElement): void {
    this.clearTimer();
    this.stage.cancel();
    const active = document.activeElement as HTMLElement | null;
    this.d.hud.closeRecord();
    this.focus = active;
    const close = tiny('Chiudi', () => this.dismiss(), 'close', 'close-modal');
    const card = h('div', 'mx mx-dialog', { 'data-label':label });
    card.style.setProperty('--tone', this.root.style.getPropertyValue('--tone'));
    card.style.setProperty('--accent',this.root.style.getPropertyValue('--accent'));
    const isBook = content.classList.contains('mx-book');
    if (this.game && isBook) {
      const f = this.game.options.format, def = CATALOG[f];
      const head = h('header', 'mx-binding', null, signet(f),
        h('div', 'mx-imprint', null, over(label), h('h2', '', null, def.name)),
        counterfoil(this.game), close);
      card.classList.add('is-wide');
      const dividers = content.querySelector('.mx-dividers');
      if (dividers) head.append(dividers);
      card.append(head, content);
    } else card.append(band(h('h2', '', null, label), close), content);
    this.modal = card;
    this.page.inert = true;
    card.addEventListener('click', e => {
      if ((e.target as Element).closest('button,summary')) this.d.audio.play('ui_click',{volume:.46});
    });
    this.d.hud.showRecord(card,() => this.dismiss());
    if (content.classList.contains('mx-instructions')) animateDiagram(content);
    this.d.audio.play('ui_panel_open', { volume: 0.54 });
  }

  private dismiss(redraw = true): void {
    this.pickup?.dispose();
    this.pickup = undefined;
    if (this.modal) this.d.hud.closeRecord();
    this.modal = null;
    this.page.inert = false;
    this.focus?.focus({ preventScroll: true });
    this.focus = null;
    if (this.game && redraw && (this.room || this.bots.has(this.seat))) this.update(true);
  }

  rules(f: Format): void {
    const def = CATALOG[f];
    const g = this.game;
    if (!g) return;
    const cfg = g.options;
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
    keys.push(['S', 'Squadre'], ['L', 'Registro'], ['Esc', 'Menu'], ['Spazio', 'Salta']);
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
    const pickup: Pickup = this.pickup = new Pickup(this.director.inspect,this.d.hud,this.root,watch => {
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
    if (this.game && !this.stage.busy && !this.pickup) this.overlay('Registro della partita', logbook(this.game, this.replay, this.reviewCard));
  }

  /** The global escape key and the system key both open the game's pause sheet. */
  pause(): PauseOptions | undefined {
    const g = this.game;
    this.paused = true;
    this.clearTimer();
    if (!g) return;
    return {
      message: this.room ? CATALOG[g.options.format].name + ' · Se abbandoni, la partita termina per tutti.' :
        g.kind === 'survival' && !g.end ? (this.saveFailed ? 'Se esci perderai la corsa. Salvataggio non disponibile.' : 'La corsa è salvata su questo dispositivo.') :
        CATALOG[g.options.format].name,
      rules: () => this.rules(g.options.format),
      book: () => this.book(),
      choose: this.room ? undefined : () => this.index(),
      fast: this.fast,
      toggleSpeed: () => { this.toggleSpeed(); return this.fast; },
    };
  }

  resume(): void {
    this.paused = false;
    if (!this.disposed && !this.modal && !this.stage.busy && !this.room?.error) this.update(true);
  }

  private index(): void {
    if (this.game) this.choose(this.game.options);
  }

  local(options: TableOptions, names: string[], bots: number[], resume?: Survival): void {
    this.cancelRoom();
    this.bots = new Set(bots);
    this.start(resume ?? createGame(options, names, randomSeed()), !!resume);
  }

  attach(net: OnlineSession): void {
    this.bots.clear();
    const r = this.room = new TableRoom(net);
    this.d.hud.setOnline(net);
    let displayed = '';
    let presence = '';
    r.onChange = () => {
      if (this.disposed || this.room !== r) return;
      const offline = r.offline;
      const status = r.error || (net.status !== 'online' ? 'Riconnessione…' : offline.length ?
        'Offline · ' + offline[0] + (offline.length > 1 ? ' +' + (offline.length-1) : '') : 'online');
      if (status !== presence) {
        if (status === 'online') this.d.hud.roomConnected(r.code, r.names.length);
        else this.d.hud.netStatus(status, r.error ? 'bad' : 'warn');
        if (presence) this.d.audio.play('ui_net_event', { volume: .6 });
        presence = status;
      }
      if (r.error && !this.game?.end) {
        this.stage.cancel();
        this.dismiss(false);
        this.clearTimer();
        this.d.hud.notice('Partita interrotta', r.error, 'Torna al menu', this.leave);
        return;
      }
      if (!r.ready || !r.game) {
        if (this.game?.end) this.update(true);
      } else if (this.game !== r.game) {
        this.start(r.game, r.game.log.length > 0);
        displayed = this.revision();
      } else if (!this.stage.busy) {
        const next = this.revision();
        if (next === displayed) return;
        displayed = next;
        this.update(true);
      }
    };
    r.onChange();
  }

  onlineProbe() {
    const room = this.room;
    const g = room?.game;
    return room && g ? { seat: room.seat, room: room.code, status: room.net.status,
      matchIndex: room.epoch, consumed: room.client.acts, hash: gameSignature(g), phase: g.phase,
      desync: !!room.net.desyncs.length } : null;
  }

  private cancelRoom(): void {
    const r = this.room;
    this.room = null;
    r?.close();
    this.d.hud.setOnline(null);
  }

  private start(g: Game, resumed: boolean): void {
    this.dismiss(false);
    this.stage.cancel();
    this.clearTimer();
    if (this.game) {
      this.d.factory.discardPrepared();
      this.d.entrance.discardPrepared();
    }
    this.game = g;
    this.gs.newTable(this.room ? 'online' : 'pvp', g.seed, [g.labels[0] ?? g.names[0]!, g.labels[1] ?? 'Archivio']);
    this.table ??= new Tabletop(this.d, this.director, this.root, this.reviewCard);
    this.d.hud.matchStart(this.gs);
    this.seenMove = resumed ? g.log.length : -1;
    this.seen = resumed ? g.bouts.length : 0;
    this.view = null;
    this.warmedLot = -1;
    this.decision = this.unlocked = this.zone = '';
    this.saveFailed = false;
    this.ended = resumed && !!g.end;
    this.showingResult = false;
    if (!this.fast && !g.end) void this.d.entrance.loadSignatures();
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
    if (!g || this.paused || this.disposed || this.stage.busy || this.modal || this.pickup || this.masked || this.bots.has(this.seat)) return;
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

  rematch = () => {
    const g = this.game;
    if (!g?.end || this.disposed || this.stage.busy || this.room?.net.votedLobby || this.room?.net.choosing) return;
    if (this.room) this.room.submit(move(this.room.votes.has(this.seat) ? 'withdraw' : 'again'));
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

  /** Never ask the loader about another seat's hand or a sealed offer.
   * In particular, a one-word partner and a hidden package remain blind. */
  private upcoming(g: Game): void {
    if (g.end) return;
    let cards: Card[] = [];
    let build = 1;
    let entrance = false;
    if (g.kind === 'auction') {
      // A bid changes the actor, not the lot. Keep a single streaming
      // window alive until the hammer falls, including simultaneous clicks.
      if (this.warmedLot === g.lot) return;
      this.warmedLot = g.lot;
      cards = g.lots.slice(g.lot + 1, g.lot + 4);
    } else if (g.kind === 'raid' && g.phase === 'raid' && g.crew.filter(Boolean).length < 6) {
      cards = g.supplies.slice(0, 3);
      build = 3;
    } else if (g.kind === 'versus' && g.placed < 14 && !g.options.silent) {
      if (g.phase === 'market') cards = g.pool.slice(3, 6);
      if (g.phase === 'draw' || g.phase === 'give') {
        cards = g.pool.slice(1, 4);
        if (g.rerolls[g.active] && g.spares.length) {
          cards.splice(1, 0, g.spares[0]!);
          build = 2;
        }
        entrance = !this.fast;
      }
      if (g.phase === 'recruit') {
        cards = g.pool.slice(2, 4);
        build = 2;
      }
    }
    if (!cards.length) return;
    const step = g.step, lot = this.warmedLot;
    void this.director.primeDraws(cards.slice(0, build), cards, entrance ? cards.slice(0, 2) : [],
      () => !this.disposed && this.game === g && !g.end && (g.kind === 'auction' ? lot === g.lot : step === g.step));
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
      r?.offline,r?.error,r?.pendingMove,r?.votes.size,r?.net.lobbyVotes,r?.net.votedLobby,r?.net.choosing]);
  }

  private summary(g: Game) {
    if (!g.end || (g.kind !== 'versus' && g.kind !== 'raid' && g.kind !== 'survival')) return;
    const bouts = g.kind === 'survival' ? g.chapter!.bouts : g.bouts;
    const tie = bouts.find(b => b.sudden);
    const result = buildSummary(bouts.filter(b => !b.sudden).map(b => b.round), [g.scores[0]!,g.scores[1]!], tie ? captains(tie) : null);
    // Raid and puzzle victory depends on a target. A 6–1 is still a loss in Sette su sette.
    if (g.verdict?.success !== undefined) {
      result.winner = g.verdict.success ? 0 : 1;
      result.mvp = result.clutch = null;
    }
    return result;
  }

  private results(g: Game, controls: Order[]) {
    const v = g.verdict!;
    const record: TableRecord = {
      title:v.title, detail:v.detail, controls:this.room ? controls.filter(c => c.id !== 'index') : controls,
      seal:v.success === false ? 'SCONFITTA' : v.success ? 'VITTORIA' :
        v.winners.length > 1 || g.options.format === 'pairs' ? 'CAMPIONI' : 'CAMPIONE',
    };
    const summary = this.summary(g);
    if (summary) this.gs.tableResult(summary);
    else {
      const order = [...g.seats].sort((a,b) => g.scores[b]! - g.scores[a]! ||
        (g.kind === 'auction' ? g.differential[b]! - g.differential[a]! : 0));
      record.places = order.map(i => ({
        name:g.labels[i]!, points:g.scores[i]!, winner:v.winners.includes(i),
        detail:g.kind === 'auction' ? 'Δ ' + g.differential[i] : g.kind === 'king' ? 'Serie ' + g.records[i] : undefined,
      }));
    }
    this.d.hud.tableVictory(summary ?? null,this.gs,record);
    this.showingResult = true;
    this.voteStatus(g);
  }

  private voteStatus(g: Game) {
    const net = this.room;
    const mine = !!net?.votes.has(this.seat);
    const n = net?.votes.size ?? 0;
    const label = mine ? (net?.client.reselect ? 'Annulla voto' : 'In attesa…') : g.options.format === 'puzzle' ? 'Riprova' :
      g.kind === 'survival' ? 'Nuova corsa' : 'Rivincita';
    // Reserve the vote line before the first vote. A simultaneous click must
    // never land on the replay / results row as the quorum changes.
    const message = net?.error || (net ? 'Rivincita · pronti ' + n + '/' + g.names.length : '');
    const blocked = !!net && (net.pendingMove || net.net.votedLobby || net.net.choosing ||
      net.client.status !== 'online' || (mine && !net.client.reselect));
    this.d.hud.tableVote(label,message,blocked,!!net?.error);
    if (net) this.director.roomVote(net.net, mine || net.pendingMove);
  }

  private present(c: Card | null, bouts: Bout[], fast: boolean, manual = false, league?: Auction, reopen?: () => void): void {
    const g = this.game!;
    this.clearTimer();
    // Keep an expanded fixture, chapter or profile where the player left it. The room
    // may advance during playback, in which case return to the new decision instead.
    const before = manual ? this.revision() : '';
    const previous = document.activeElement as HTMLElement | null;
    const modal = this.modal;
    if (modal) this.d.hud.closeRecord();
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
        landing = placed || table.docking;
        table.background(teams);
      } else table.suspend();
    }
    this.showingResult = false;
    this.d.hud.tableCinema();
    this.page.hidden = true;
    void this.stage.show(c, bouts, fast, g.options.format, league, table, landing,
      manual || g.kind !== 'versus' ? undefined : this.summary(g)).then(() => {
      if (this.disposed || this.stage.busy) return;
      this.page.hidden = false;
      if (this.game !== g) return;
      if (manual && before === this.revision()) {
        if (modal) this.d.hud.showRecord(modal,() => this.dismiss());
        if (previous?.isConnected) previous.focus({ preventScroll: true });
        this.music(g);
        restore?.();
        this.paint(true);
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
    if (!g || this.paused || this.disposed || this.stage.busy || this.modal || this.pickup || this.formatting) return;
    this.clearTimer();
    if (this.advance(g)) return;
    if (g.end && this.showingResult) return this.voteStatus(g);
    const seat = this.seat;
    const key = [g.step, seat, g.phase, +g.waiting.includes(seat)].join('-');
    const changed = key !== this.decision;
    if (changed) {
      this.upcoming(g);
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
    if (!pos.private) pos.room = roomScores(g, net?.seat, pos.browse && pos.sides[1].name);
    const body = prints(pos,this.reviewCard,g.phase);
    // A seat is a person, a side is one of the two rails. In co-op everyone
    // plays the left side. A vote between two cards has no personal side.
    const side = pos.sides.findIndex(s => s.name === g.names[seat]);
    this.d.hud.localSeat = !net || pos.private ? null :
      g.kind === 'versus' ? seat % 2 as PlayerId :
      g.kind === 'raid' || g.kind === 'survival' ? 0 :
      g.kind !== 'bank' && side >= 0 ? side as PlayerId : null;
    const head = body.querySelector<HTMLElement>('.mt-header')!;
    if (this.saveFailed) head.append(info('Salvataggio non disponibile su questo dispositivo.'));
    if (['bank','king','auction','thrones'].includes(g.kind) && !pos.private && !g.end) {
      const strip = scoreboard(g);
      strip.classList.add('mt-strip');
      strip.setAttribute('role','group');
      strip.setAttribute('aria-label',g.kind==='king' && !g.end ? 'Campione, sfidanti in ordine di turno e punteggi' : 'Punteggi dei partecipanti');
      strip.dataset.follow = String(g.verdict?.winners[0] ?? (g.waiting.includes(seat) ? seat : g.waiting[0] ?? g.actor));
      head.append(strip);
    } else if (pos.event && !pos.room) head.append(h('div','mt-event',{role:'status'},pos.event));
    const key = [g.kind,g.phase,seat,g.step].join('/');
    // Another ballot may arrive during a local drag or between pointerdown
    // and pointerup. Update the public register, never rebuild that hand.
    if (remote && this.table && key === this.zone && !watching && !g.end && this.table.tally(pos,body)) {
      this.formatting = false;
      return;
    }
    this.show(body, g.options.format, preserve || key === this.zone && !!net);
    const desk = orders(pos, () => this.book(), () => this.d.audio.play('ui_click', { volume: .65 }), i => this.table?.aim(i));
    this.gs.tableView({
      phase: g.end ? 'VICTORY' : pos.result ? 'SHOWDOWN' : desk.swap ? 'FINAL_SWAP' : 'DRAFT_PLACE',
      turn: desk.seat, index: g.kind === 'versus' ? g.placed : pos.sides.reduce((n, side) => n + (side.team?.filter(Boolean).length ?? 0), 0),
      current: desk.focus ?? null, sides: pos.sides,
    });
    if (g.end && !this.showingResult) this.results(g,pos.panel.controls);
    else if (g.end) this.voteStatus(g);
    else this.d.hud.tableDecision(this.gs, desk);
    if (this.table) this.table.quick = this.fast;
    this.table?.show(pos,body);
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
