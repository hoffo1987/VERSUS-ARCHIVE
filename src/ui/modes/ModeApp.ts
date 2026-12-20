import type { DirectorDeps } from '../../game/MatchDirector';
import type { SynergyEngine } from '../../game/SynergyEngine';
import { markUnsealed } from '../../game/archiveRecord';
import { createGame, type Game } from '../../game/modes';
import { move, type Bout, type Card, type Move, type TableOptions } from '../../game/modes/match';
import { plan } from '../../game/modes/players';
import { recordPuzzle, saveCampaign } from '../../game/modes/records';
import type { Survival } from '../../game/modes/survival';
import { randomSeed } from '../../game/pool';
import { TableRoom } from '../../net/TableRoom';
import type { SeatTicket } from '../../net/RelayClient';
import type { Format } from '../../net/tableProtocol';
import { h } from '../hud/dom';
import { icon } from '../hud/glyphs';
import { isCalm } from '../hud/motion';
import { CATALOG, SECTIONS } from './catalog';
import { actions, band, button, identity, info, over, pad, pill, plate, primary, tiny, title } from './kit';
import { Lobby, type LobbyHost } from './Lobby';
import { Play, type PlayHost } from './Play';
import { finale, logbook, scoreboard, viewer } from './reports';
import { Stage } from './Stage';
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
  private readonly lobby = new Lobby(this);
  private readonly abort = new AbortController();
  private view: Play | null = null;
  private decision = '';
  private unlocked = '';
  private modal: HTMLElement | null = null;
  private focus: HTMLElement | null = null;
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

  constructor(
    private readonly d: DirectorDeps,
    synergy: SynergyEngine,
    readonly leave: () => void,
    readonly classic: () => void,
    invitation?: string | SeatTicket,
  ) {
    this.stage = new Stage(d, synergy);
    this.root.append(this.page, this.stage.el);
    d.hud.mountFormats(this.root);
    d.music?.stopCharacter(0.35);
    d.music?.playPhase('title');
    void d.sm.rig.goTo('idle', { duration: 0.8 });
    this.root.addEventListener('click', (e) => {
      if ((e.target as Element).closest('button, summary')) d.audio.play('ui_click', { volume: 0.52 });
    }, true);
    window.addEventListener('keydown', (e) => this.onKey(e), { capture: true, signal: this.abort.signal });
    if (typeof invitation === 'string') this.lobby.join(invitation);
    else if (invitation) this.connect((r) => r.resume(invitation));
    else this.lobby.index();
  }

  destroy(): void {
    this.disposed = true;
    this.abort.abort();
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
    if (e.target instanceof HTMLInputElement) return;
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
    if (k === 's') return this.book();
    if (k === '?') return this.rules(this.game.options.format);
    const slot = Number(k)-1;
    const selector = slot >= 0 && slot < 7 ? 'button[data-slot="' + slot + '"]' :
      k === 'r' ? shortcut('reroll') : k === 'p' ? shortcut('pass') : '';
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
    const def = CATALOG[format];
    this.root.dataset.format = format;
    this.root.style.setProperty('--tone', def.ink);
    this.root.style.setProperty('--accent', def.accent);
    this.page.replaceChildren(body);
    this.page.scrollTop = scroll;
    if (attr) this.page.querySelector<HTMLElement>('[' + attr.name + '="' + CSS.escape(attr.value) + '"]')?.focus({ preventScroll: true });
    else if (!preserve && !this.modal && !document.activeElement?.closest('.va-audio')) this.page.focus({ preventScroll: true });
  }

  private overlay(label: string, content: HTMLElement, wide = false): void {
    this.clearTimer();
    this.modal?.remove();
    this.focus = document.activeElement as HTMLElement | null;
    const close = tiny('Chiudi', () => this.dismiss(), 'close', 'close-modal');
    const card = h('div', 'mx-dialog' + (wide ? ' is-wide' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': label },
      band(h('h2', '', null, label), close), content);
    const wrap = h('div', 'mx-overlay', { 'data-interactive': '' }, card);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) this.dismiss(); });
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focus = [...card.querySelectorAll<HTMLElement>('button:not(:disabled),summary,input')].filter((el) => el.getClientRects().length);
      const start = focus[0]!, end = focus.at(-1)!;
      if (e.shiftKey && document.activeElement === start) { e.preventDefault(); end.focus(); }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); start.focus(); }
    });
    this.modal = wrap;
    this.root.append(wrap);
    this.page.inert = true;
    close.focus({ preventScroll: true });
    this.d.audio.play('ui_panel_open', { volume: 0.54 });
  }

  private dismiss(redraw = true): void {
    this.modal?.remove();
    this.modal = null;
    this.page.inert = false;
    this.focus?.focus({ preventScroll: true });
    this.focus = null;
    if (this.game && redraw) this.update(true);
  }

  rules(f: Format): void {
    const def = CATALOG[f];
    const g = this.game;
    const rules = [...def.rules];
    if (g && g.options.allIn && f !== 'allin') rules.push(...CATALOG.allin.rules.slice(1));
    if (g && g.options.comeback && f !== 'comeback') rules.push(CATALOG.comeback.rules[1]!);
    if (!['bank','king'].includes(f)) rules.push('Carte della stessa serie o con tag comuni ottengono bonus fino a +12. Il Capitano aiuta le altre sei categorie.');
    this.overlay(def.name, h('section', 'mx-instructions', null, over(SECTIONS[def.section]), info(def.line),
      h('ol', '', null, ...rules.map((r, i) => h('li', '', null, h('b', '', null, pad(i + 1)), r))),
      info('Tasti 1–7 per gli slot · S per il registro · Esc per il menu · Spazio per saltare.'),
      primary('Ho capito', () => this.dismiss(), 'check', 'understood')));
  }

  see(c: Card): void {
    this.overlay('Fascicolo', h('div', 'mx-inspect', null, plate(c, { big: true }), identity(c), info(c.tagline),
      info('I voti sono sigillati fino allo scontro.'),
      button('Guarda l’entrata', () => this.present(c, [], false), 'play', '', 'watch-intro')));
  }

  book(): void {
    if (this.game) this.overlay('Registro della partita', logbook(this.game, this.replay), true);
  }

  private exitMenu(): void {
    const g = this.game!;
    const message = this.room ? 'La partita online continua. Uscendo chiuderai la stanza per tutti.' :
      g.kind === 'survival' && !g.end ? (this.saveFailed ? 'Salvataggio non disponibile. Se esci perderai la corsa.' : 'La corsa è salvata su questo dispositivo.') :
      g.end ? 'Vuoi tornare alla selezione?' : 'Uscendo perderai la partita in corso.';
    this.overlay('Menu della partita', h('div', 'mx-instructions', null, info(message),
      actions(primary('Riprendi', () => this.dismiss(), 'play', 'resume'),
        button('Cambia modalità', () => this.index(), 'grid', '', 'exit'),
        button('Titolo', this.leave, 'back', '', 'title'))));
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
      } else if (!this.stage.busy) this.update(true);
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
    if (!g || this.disposed || this.stage.busy || this.modal || this.masked || this.bots.has(this.seat)) return;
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
    if (g.kind === 'survival' && g.boss && g.phase === 'formation' && g.log.at(-1)?.move.t !== 'swap' && g.chapter?.win) return g.boss;
    return null;
  }

  private advance(g: Game): boolean {
    if (this.seenMove === g.log.length) return false;
    this.seenMove = g.log.length;
    const action = g.log.at(-1)?.move.t;
    if (action) {
      const sound = action === 'swap' ? 'ui_swap' : action === 'reroll' || action === 'return' ? 'ui_reroll' :
        action === 'raise' || action === 'call' || action === 'bid' ? 'ui_select_pick' : action === 'put' || action === 'take' ? 'card_place' : 'ui_click';
      this.d.audio.play(sound, { volume: 0.58, rate: 0.96 + (g.step % 6) * 0.04 });
    }
    if (g.kind === 'survival') this.saveFailed = !saveCampaign(g);
    if (g.options.format === 'puzzle' && g.end && !this.ended) this.saveFailed = !recordPuzzle(g.options.day, g.scores[0]!);
    const bouts = g.bouts.slice(this.seen);
    this.seen = g.bouts.length;
    if (bouts.length) markUnsealed(bouts.filter((b) => !b.forfeit).flatMap((b) => b.round.characters.map((c) => c.id)));
    if (g.kind === 'auction' && g.end) markUnsealed(g.teams.flatMap((team) => team.flatMap((c) => c ? [c.id] : [])));
    const entrance = this.reveal(g);
    if (!bouts.length && !entrance) return false;
    this.present(entrance, bouts, this.fast);
    return true;
  }

  private replay = (bouts: Bout[]) => this.present(null, bouts, false);

  private present(c: Card | null, bouts: Bout[], fast: boolean): void {
    const g = this.game!;
    this.clearTimer();
    this.dismiss(false);
    const def = CATALOG[g.options.format];
    this.page.hidden = true;
    void this.stage.show(c, bouts, fast, def.name, def.accent).then(() => {
      if (this.disposed || this.stage.busy) return;
      this.page.hidden = false;
      if (this.game === g) this.update();
    });
  }

  private update(preserve = false): void {
    const g = this.game;
    if (!g || this.disposed || this.stage.busy || this.modal || this.formatting) return;
    this.clearTimer();
    if (this.advance(g)) return;
    const seat = this.seat;
    const key = [g.step, seat, g.phase, +g.waiting.includes(seat)].join('-');
    const changed = key !== this.decision;
    if (changed) {
      this.view = new Play(this);
      this.decision = key;
    }
    const def = CATALOG[g.options.format];
    if (g.end) {
      if (!this.ended) {
        this.ended = true;
        this.d.audio.play(g.verdict?.success === false ? 'ui_denied' : 'match_victory', { volume: 0.65 });
        if (g.verdict?.success !== false) this.d.music?.playPhase('victory');
      }
    } else this.d.music?.playPhase(g.bouts.length && (g.kind === 'versus' || g.phase === 'result') ? 'showdown' : 'draft');
    if (changed) {
      this.d.hud.formatTitle(g.end ? 'Verdetto' : g.names[seat] ?? def.name, def.name, def.accent);
      this.d.sm.setTurn(!g.end && g.kind === 'versus' ? g.active : null);
    }
    this.paint(preserve && !changed);
    if (!g.end && this.bots.has(seat) && !this.room) {
      this.timer = window.setTimeout(() => {
        if (g !== this.game || this.disposed || this.modal || this.stage.busy || this.decision !== key) return;
        this.commit(g, seat, plan(g, seat));
      }, g.phase === 'result' ? 2500 : g.phase === 'auction' ? 440 : 810);
    }
  }

  refresh(): void { this.paint(true); }

  private paint(preserve: boolean): void {
    if (!this.game || this.disposed) return;
    this.formatting = true;
    const g = this.game;
    const net = this.room;
    const seat = this.seat;
    const def = CATALOG[g.options.format];
    const nav = h('header', 'mx-toolbar', null, tiny('Menu', () => this.exitMenu(), 'menu', 'menu'),
      h('div', 'mx-breadcrumb', null, over(SECTIONS[def.section]), h('b', '', null, def.name)),
      button(this.fast ? 'Rapido' : '3D', () => { this.toggleSpeed(); this.refresh(); },
        this.fast ? 'bolt' : 'play', 'mx-speed', 'speed'),
      tiny('Regole', () => this.rules(g.options.format), 'help', 'guide'),
      tiny('Registro', () => this.book(), 'archive', 'book'));
    const network = net ? h('div', 'mx-net', { role: 'status' }, icon('globe'), net.code + ' · ' + (g.names[seat] ?? '') + ' · ' +
      (net.error || (net.client.status !== 'online' ? 'Riconnessione…' : net.offline.length ? 'Offline · ' + net.offline.join(', ') : 'Connesso'))) : null;
    const body = h('div', 'mx-play', null, nav, network, this.saveFailed && info('Salvataggio non disponibile su questo dispositivo.'));
    if (g.end) {
      const vote = net?.votes.has(seat) ? 'Pronti ' + net.votes.size + '/' + g.names.length : '';
      body.append(finale(g, this.replay, this.rematch, () => this.index(), net?.error ? 'Stanza chiusa' : vote));
    } else {
      const cpu = this.bots.has(seat);
      const watching = cpu || !g.waiting.includes(seat) || !!net?.pendingMove || !!net && net.client.status !== 'online';
      const waiting = g.waiting;
      const who = net && !watching ? 'Tocca a te' : waiting.length > 1 && watching ? 'Scelte segrete' : 'Tocca a ' + g.names[waiting[0]!];
      body.append(h('div', 'mx-state', null,
        h('div', 'mx-turn', null, h('b', '', null, who), pill(progress(g))), scoreboard(g)));
      if (watching) body.append(viewer(g, !!net?.pendingMove, () => this.book()));
      else if (this.masked) {
        body.append(h('section', 'mx-curtain', null, icon('lock'), over('Scelta privata'), title('Passa a ' + g.names[seat], 'Solo chi gioca deve guardare lo schermo.'),
          primary('Sono ' + g.names[seat], () => { this.unlocked = this.decision; this.update(); }, 'eye', 'unseal')));
      } else body.append(this.view!.render(g, seat));
      if (g.feed[0] && g.phase !== 'result') body.append(h('footer', 'mx-ticker', { role: 'status' }, icon('dot'), g.feed[0]));
    }
    const key = [g.kind,g.phase,seat,g.step].join('/');
    this.show(body, g.options.format, preserve || key === this.zone && !!net);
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
