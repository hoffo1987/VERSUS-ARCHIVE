import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import './hud.css';
import type { AudioManager } from '../engine/AudioManager';
import type { CameraRig } from '../engine/CameraRig';
import { PLAYER_COLORS, type PlayerId } from '../engine/layout';
import { CATEGORIES, CAPTAIN_RULES, STAT_KEYS, TAG_SYNERGIES } from '../config/categories';
import { RARITY, RARITY_ORDER, type Rarity } from '../config/rarity';
import { ROSTER, bestStat, searchRoster, type CharacterEntry, type Medium } from '../data/roster';
import { MYTHIC_CINEMATICS } from '../vfx/mythicCinematics';
import type { GameState } from '../game/GameState';
import type { SlotPreview } from '../game/MatchDirector';
import { isSynergyTag, type SynergyLink } from '../game/synergy';
import { statLine, teamSynergy } from '../game/rules';
import type { MatchMode, MatchSummary, ModifierDef, RoundResult, SuddenDeathResult, Team } from '../game/types';
import type { GameAction } from '../net/protocol';
import { OnlineLobby } from './OnlineLobby';

export interface HudHandlers {
  start(mode: MatchMode): void;
  online(): void;
  gallery(): void;
  galleryClose(): void;
  galleryPlay(id: string): void;
  reroll(): void;
  swapConfirm(): void;
  swapPass(): void;
  rematch(): void;
  title(): void;
  quit(): void;
  slotKey(i: number): void;
  /** Pointer entered (index) / left (null) a dossier column. */
  slotHover(i: number | null): void;
  /** Open the pause / quit dialog, exactly as Esc does (the menu button: touch screens have no Esc). */
  pause?(): void;
}

/**
 * What the HUD drives on the 3D table (implemented by SceneManager, wired by `attach()`):
 * the diegetic side labels, the category engraving lit during the showdown, the LED wave timing,
 * and the optional number echoed in a slot well (behind ?diegetic=wells).
 */
export interface TablePort {
  setSideLabels(names: [string, string] | null, localSeat?: 0 | 1 | null): void;
  highlightCategory(i: number | null): void;
  /** Seconds a `scoreWave(player, color, laps)` takes to run its course. */
  scoreWaveDuration(laps: number): number;
  setEcho?(player: 0 | 1, slot: number, text: string | null): void;
}

const noop = () => {};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

const delay = (s: number) => new Promise<void>((r) => gsap.delayedCall(s, r));

const MODE_LABEL: Record<MatchMode, string> = { pvp: '2 GIOCATORI', cpu: '1P VS CPU', demo: 'CPU VS CPU', online: 'ONLINE' };

/**
 * Editorial overlay: title, match bar, team ledgers, draw dossier with per-slot
 * projections, prompts, final swap, showdown numbers anchored to the 3D duel,
 * victory board, Archive Gallery and the always-reachable SFX controls.
 */
export class HUDController {
  handlers: HudHandlers = {
    start: noop,
    online: noop,
    gallery: noop,
    galleryClose: noop,
    galleryPlay: noop,
    reroll: noop,
    swapConfirm: noop,
    swapPass: noop,
    rematch: noop,
    title: noop,
    quit: noop,
    slotKey: noop,
    slotHover: noop,
  };
  private readonly audio: AudioManager;
  private readonly root: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly top: HTMLDivElement;
  private readonly ledgers: [HTMLDivElement, HTMLDivElement];
  private readonly dossierEl: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly mythic: HTMLDivElement;
  private readonly toasts: HTMLDivElement;
  private readonly plate: HTMLDivElement;
  private readonly duel: [HTMLDivElement, HTMLDivElement];
  private readonly stampLayer: HTMLDivElement;
  private readonly victoryEl: HTMLDivElement;
  private readonly gallery: HTMLDivElement;
  private readonly modal: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly anchors: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private anchorsOn = false;
  private readonly tmp = new THREE.Vector3();
  private dossierPlayer: PlayerId = 0;
  private bannerTimer: gsap.core.Tween | null = null;
  private galleryFilter: { medium: Medium | 'all'; rarity: Rarity | 'all'; q: string } = { medium: 'all', rarity: 'all', q: '' };
  private gallerySel: string | null = null;
  private focusRow: [number | null, number | null] = [null, null];
  private roundResults: (RoundResult | null)[] = [];
  private quitDone: ((v: boolean) => void) | null = null;
  /** online lobby (in place of the title menu) */
  readonly lobby: OnlineLobby;
  /** online: the seat played on this screen (null offline: every human seat is local) */
  localSeat: PlayerId | null = null;
  private onlineRoom: string | null = null;
  private readonly netChip: HTMLDivElement;
  /** Engine ports from `attach()` (null in tests or with an older main): camera poses and the table. */
  attached: { rig: CameraRig; table: TablePort } | null = null;

  constructor(host: HTMLElement, audio: AudioManager) {
    this.audio = audio;
    this.root = el('div', 'va-hud');
    host.appendChild(this.root);
    // CSS can't divide a length by a length portably, so the unitless UI
    // scale is computed here and every panel sizes itself from it.
    const scale = (): void => {
      const s = Math.min(1.15, Math.max(0.78, window.innerHeight / 1080));
      document.documentElement.style.setProperty('--va-s', s.toFixed(3));
    };
    scale();
    window.addEventListener('resize', scale);

    this.title = el('div', 'va-title va-fade va-hidden');
    this.top = el('div', 'va-top va-fade va-hidden');
    this.ledgers = [el('div', 'va-ledger va-ledger--p1 va-fade va-hidden'), el('div', 'va-ledger va-ledger--p2 va-fade va-hidden')];
    this.ledgers[0].style.setProperty('--pc', PLAYER_COLORS[0]);
    this.ledgers[1].style.setProperty('--pc', PLAYER_COLORS[1]);
    this.dossierEl = el('div', 'va-dossier va-fade va-hidden');
    this.banner = el('div', 'va-banner va-fade va-hidden');
    this.mythic = el('div', 'va-mythic va-fade va-hidden');
    this.toasts = el('div', 'va-toasts');
    this.plate = el('div', 'va-plate va-fade va-hidden');
    this.duel = [el('div', 'va-duel va-fade va-hidden'), el('div', 'va-duel va-fade va-hidden')];
    this.duel[0].style.setProperty('--pc', PLAYER_COLORS[0]);
    this.duel[1].style.setProperty('--pc', PLAYER_COLORS[1]);
    this.stampLayer = el('div');
    this.victoryEl = el('div', 'va-victory va-fade va-hidden');
    this.gallery = el('div', 'va-gallery va-fade va-hidden');
    this.gallery.dataset.interactive = ''; // the panel itself catches clicks/scroll (never the canvas below)
    this.modal = el('div', 'va-modal va-fade va-hidden');
    this.help = el('div', 'va-help va-mono va-dim va-fade va-hidden');
    this.netChip = el('div', 'va-net va-mono va-fade va-hidden');
    this.root.append(
      this.top,
      this.ledgers[0],
      this.ledgers[1],
      this.dossierEl,
      this.banner,
      this.plate,
      this.duel[0],
      this.duel[1],
      this.stampLayer,
      this.toasts,
      this.mythic,
      this.victoryEl,
      this.title,
      this.gallery,
      this.help,
      this.netChip,
      this.buildAudio(),
      this.modal,
    );
    this.buildTitle();
    this.lobby = new OnlineLobby(this.title, () => this.click());
    this.buildGallery();
    this.root.addEventListener('mouseover', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && !b.disabled && b !== this.lastHoverBtn) this.audio.play('ui_hover', { volume: 0.35 });
      this.lastHoverBtn = b;
    });
  }

  private lastHoverBtn: HTMLButtonElement | null = null;

  private click(): void {
    this.audio.play('ui_click', { volume: 0.75 });
  }

  private show(e: HTMLElement, on: boolean): void {
    // a hidden panel must not keep keyboard focus (Space/Enter would click an invisible button)
    if (!on && e.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    e.inert = !on;
    e.classList.toggle('va-hidden', !on);
    if (e === this.dossierEl) this.root.classList.toggle('va-hud--dossier', on);
  }

  /* ──────────────────────────────────────────────────────────────
     Audio corner
     ────────────────────────────────────────────────────────────── */
  private buildAudio(): HTMLDivElement {
    const box = el(
      'div',
      'va-audio va-mono',
      `<button data-mute class="va-mono" title="Mute (M)" aria-label="Mute SFX (M)" aria-pressed="false">SFX</button><input data-vol type="range" min="0" max="100" aria-label="Volume SFX">`,
    );
    const btn = box.querySelector<HTMLButtonElement>('[data-mute]')!;
    const vol = box.querySelector<HTMLInputElement>('[data-vol]')!;
    // onChange() calls back at once with the current (localStorage-restored) state, then on every
    // change from any source (button, M hotkey, slider)
    this.audio.onChange(({ muted, volume }) => {
      btn.textContent = muted ? 'SFX · OFF' : 'SFX · ON';
      btn.style.color = muted ? 'var(--color-vermilion)' : '';
      btn.setAttribute('aria-pressed', String(muted));
      box.classList.toggle('va-audio--muted', muted);
      vol.value = String(Math.round(volume * 100));
    });
    btn.addEventListener('click', () => this.audio.toggleMute());
    // setVolume() itself lifts mute when the slider goes above 0
    vol.addEventListener('input', () => this.audio.setVolume(Number(vol.value) / 100));
    // preview on a mid-mix sound (slab thud ≈ −15 LUFS-eq), not the quietest one: judging the level
    // on a −25 click makes players crank it and get blasted by the first mythic entrance
    vol.addEventListener('change', () => this.audio.play('card_place', { volume: 0.85 }));
    return box;
  }

  /* ──────────────────────────────────────────────────────────────
     Title
     ────────────────────────────────────────────────────────────── */
  private buildTitle(): void {
    const counts = RARITY_ORDER.map((r) => `${ROSTER.filter((c) => c.rarity === r).length} ${RARITY[r].label}`).join(' · ');
    this.title.innerHTML = `
      <div class="va-title__brand">
        <div class="va-mono va-dim">Draft comparativo multiversale · caveau 3D</div>
        <div class="va-display va-title__word" style="margin-top:14px">VERSUS<br><span>//</span> ARCHIVE</div>
        <div class="va-mono va-dim va-title__sub">${ROSTER.length} schede d'archivio — ${counts}</div>
      </div>
      <div class="va-title__menu">
        <button class="va-title__item" data-mode="pvp"><span class="va-mono va-dim">01</span><span class="va-cond">2 giocatori · locale</span><span class="va-mono va-dim">stesso schermo</span></button>
        <button class="va-title__item" data-mode="cpu"><span class="va-mono va-dim">02</span><span class="va-cond">1P vs CPU</span><span class="va-mono va-dim">allenamento</span></button>
        <button class="va-title__item" data-online><span class="va-mono va-dim">03</span><span class="va-cond">Online · con un amico</span><span class="va-mono va-dim">codice stanza</span></button>
        <button class="va-title__item" data-gallery><span class="va-mono va-dim">04</span><span class="va-cond">Archive Gallery</span><span class="va-mono va-dim">tutte le entrate</span></button>
      </div>
      <div class="va-title__foot va-mono va-dim">
        <span>7 categorie · 14 estrazioni · reroll ×1 · final swap ×1</span>
        <span>tastiera: 1–7 slot · R reroll · spazio salta · M mute · esc menu</span>
      </div>`;
    this.title.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        this.click();
        this.handlers.start(b.dataset.mode as MatchMode);
      }),
    );
    this.title.querySelector('[data-online]')!.addEventListener('click', () => {
      this.click();
      this.handlers.online();
    });
    this.title.querySelector('[data-gallery]')!.addEventListener('click', () => {
      this.click();
      this.handlers.gallery();
    });
  }

  /** Wire the engine: camera pose changes (zone solver) and the table's diegetic ports. Optional. */
  attach(deps: { rig: CameraRig; table: TablePort }): void {
    this.attached = deps;
  }

  showTitle(_lastMode: MatchMode): void {
    this.hideMatch();
    this.lobby.close();
    this.show(this.title, true);
  }

  hideTitle(): void {
    this.show(this.title, false);
  }

  private hideMatch(): void {
    this.settleQuit();
    for (const e of [this.top, ...this.ledgers, this.dossierEl, this.banner, this.plate, ...this.duel, this.victoryEl, this.mythic, this.help, this.modal])
      this.show(e, false);
    this.stampLayer.innerHTML = '';
    this.toasts.innerHTML = '';
    this.anchorsOn = false;
  }

  /* ──────────────────────────────────────────────────────────────
     Match chrome
     ────────────────────────────────────────────────────────────── */
  matchStart(gs: GameState): void {
    this.hideMatch();
    this.roundResults = [];
    this.focusRow = [null, null];
    const side = (p: PlayerId) => `
      <div class="va-player va-player--p${p + 1}" data-player="${p}" style="--pc:${PLAYER_COLORS[p]}">
        <div class="va-player__swatch"></div>
        <div>
          <div class="va-cond va-player__name" data-name></div>
          <div class="va-player__meta va-mono va-dim"><span class="va-pip" data-reroll>REROLL</span><span class="va-pip" data-swap>SWAP</span></div>
        </div>
        <div class="va-display va-player__score" data-score>0</div>
      </div>`;
    this.top.innerHTML = `${side(0)}
      <div class="va-center">
        <div class="va-mono va-dim" data-phase>DRAFT</div>
        <div class="va-progress" data-progress>${'<i></i>'.repeat(14)}</div>
        <div class="va-mono va-chip" data-mod></div>
      </div>${side(1)}`;
    const room = gs.mode === 'online' && this.onlineRoom ? ` · stanza ${esc(this.onlineRoom)}` : '';
    this.help.innerHTML = `${MODE_LABEL[gs.mode]}${room} · archivio #${gs.seed.toString(16).toUpperCase()} · esc menu`;
    this.show(this.top, true);
    this.show(this.ledgers[0], true);
    this.show(this.ledgers[1], true);
    this.show(this.help, true);
    this.update(gs);
  }

  /** Refresh scores, pips, progress and ledgers. */
  update(gs: GameState): void {
    ([0, 1] as PlayerId[]).forEach((p) => {
      const box = this.top.querySelector<HTMLElement>(`[data-player="${p}"]`);
      if (!box) return;
      const pl = gs.player(p);
      box.querySelector('[data-name]')!.textContent = pl.name;
      box.querySelector('[data-score]')!.textContent = String(pl.score);
      box.querySelector('[data-reroll]')!.classList.toggle('is-spent', pl.rerolls <= 0);
      box.querySelector('[data-swap]')!.classList.toggle('is-spent', pl.swapDone);
      box.classList.toggle(
        'is-active',
        (gs.phase.startsWith('DRAFT') && gs.turn === p) || (gs.phase === 'FINAL_SWAP' && gs.swapTurn === p),
      );
    });
    const prog = this.top.querySelector('[data-progress]');
    if (prog) {
      const ticks = [...prog.children] as HTMLElement[];
      ticks.forEach((t, i) => {
        const owner = ((gs.first + i) % 2) as PlayerId;
        t.className = i < gs.drawIndex ? `is-p${owner + 1}` : i === gs.drawIndex && gs.phase.startsWith('DRAFT') ? 'is-now' : '';
      });
    }
    const phase = this.top.querySelector('[data-phase]');
    if (phase) {
      phase.textContent =
        gs.phase.startsWith('DRAFT') || gs.phase === 'MODIFIER'
          ? `DRAFT · ${String(Math.min(14, gs.drawIndex + 1)).padStart(2, '0')}/14`
          : gs.phase === 'FINAL_SWAP'
            ? 'FINAL SWAP'
            : gs.phase === 'SHOWDOWN'
              ? `SHOWDOWN · ${gs.rounds.length}/7 · AL MEGLIO DI ${gs.maxPoints}`
              : gs.phase === 'SUDDEN_DEATH'
                ? 'SUDDEN DEATH'
                : gs.phase === 'VICTORY'
                  ? 'FINE PARTITA'
                  : '';
    }
    const mod = this.top.querySelector<HTMLElement>('[data-mod]');
    if (mod) {
      const d = gs.modifierDef;
      mod.style.setProperty('--chip', d.color);
      mod.textContent = `MOD · ${d.label}`;
    }
    this.renderLedger(0, gs);
    this.renderLedger(1, gs);
  }

  private renderLedger(p: PlayerId, gs: GameState): void {
    const pl = gs.player(p);
    const syn = gs.synergy(p);
    const rows = CATEGORIES.map((cat, i) => {
      const c = pl.team[i];
      const r = this.roundResults[i];
      let cls = 'va-ledger__row';
      if (this.focusRow[p] === i) cls += ' is-focus';
      if (r && r.winner !== null) cls += r.winner === p ? ' is-win' : ' is-lose';
      let value = '';
      if (c) {
        const line = statLine(c, i, syn, gs.modifier);
        const bonus = line.total - line.base;
        value = `${line.total}${bonus ? `<small>+${bonus}</small>` : ''}`;
      }
      const mark = r ? (r.winner === null ? '=' : r.winner === p ? '●' : '') : '';
      return `<div class="${cls}" data-row="${i}"><span class="n">${String(i + 1).padStart(2, '0')}</span><span class="k">${cat.code}</span><span class="who ${c ? '' : 'is-empty'}">${c ? esc(c.name) : '— vuoto —'}</span><span class="v"><span class="mark">${mark}</span>${value}</span></div>`;
    }).join('');
    const links = syn.links
      .slice(0, 6)
      .map((l) => `<div class="va-syn" style="--sc:${l.color}"><i></i><span>${esc(l.label)} ×${l.slots.length}</span><b>+${l.bonus}</b></div>`)
      .join('');
    const aura = syn.aura ? `<div class="va-syn" style="--sc:#E6B84C"><i></i><span>AURA CAPITANO</span><b>+${syn.aura}</b></div>` : '';
    const more = syn.links.length > 6 ? `<div class="va-mono va-dim">+${syn.links.length - 6} sinergie</div>` : '';
    this.ledgers[p].innerHTML = `
      <div class="va-mono" style="display:flex;justify-content:space-between;margin-bottom:6px"><span>${esc(pl.name)}${pl.isCpu ? ' · CPU' : this.localSeat === p ? ' · TU' : ''}</span><span class="va-dim">SQUADRA</span></div>
      ${rows}
      <div class="va-ledger__syn">${aura}${links}${more}</div>`;
  }

  turn(p: PlayerId, gs: GameState): void {
    this.update(gs);
    const who = this.localSeat === p ? 'TOCCA A TE' : `TURNO ${esc(gs.player(p).name)}`;
    this.flashBanner(`<div class="va-mono va-dim">ESTRAZIONE ${String(gs.drawIndex + 1).padStart(2, '0')} / 14</div><div class="va-display va-banner__big" style="color:${PLAYER_COLORS[p]}">${who}</div>`, 1.1);
  }

  /** A seat this screen does not play (CPU, or the remote player online). */
  private isLocal(p: PlayerId, gs: GameState): boolean {
    return !gs.player(p).isCpu && (this.localSeat === null || this.localSeat === p);
  }

  private flashBanner(html: string, seconds: number): void {
    this.banner.innerHTML = html;
    this.show(this.banner, true);
    this.bannerTimer?.kill();
    this.bannerTimer = gsap.delayedCall(seconds, () => this.show(this.banner, false));
  }

  toast(html: string, color: string): void {
    const t = el('div', 'va-toast va-mono', html);
    t.style.setProperty('--tc', color);
    this.toasts.appendChild(t);
    setTimeout(() => t.remove(), 2700);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild!.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Modifier announcement
     ────────────────────────────────────────────────────────────── */
  showModifier(def: ModifierDef, seed: number): Promise<void> {
    this.settleQuit();
    this.modal.innerHTML = `
      <div class="va-card" style="--cc:${def.color}" data-interactive>
        <div class="va-mono va-dim" style="display:flex;justify-content:space-between"><span>Modificatore di match</span><span>archivio #${seed.toString(16).toUpperCase()}</span></div>
        <div class="va-display va-card__big">${esc(def.label)}</div>
        <div class="va-card__body">${esc(def.blurb)}</div>
        <div class="va-mono va-dim" style="margin-top:18px">clic per iniziare il draft</div>
      </div>`;
    this.show(this.modal, true);
    const card = this.modal.firstElementChild;
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.modal.removeEventListener('click', finish);
        timer.kill();
        // the quit dialog may have taken over the modal meanwhile: leave it alone
        if (this.modal.firstElementChild === card) this.show(this.modal, false);
        resolve();
      };
      const timer = gsap.delayedCall(2.8, finish);
      this.modal.addEventListener('click', finish);
    });
  }

  /** Resolve a pending quit dialog as "continue" (another screen is taking over). */
  private settleQuit(): void {
    this.quitDone?.(false);
  }

  confirmQuit(): Promise<boolean> {
    this.settleQuit();
    this.modal.innerHTML = `
      <div class="va-card" style="--cc:var(--color-vermilion)" data-interactive>
        <div class="va-mono va-dim">Archivio</div>
        <div class="va-display va-card__big" style="font-size:calc(48px * var(--va-s))">ABBANDONARE LA PARTITA?</div>
        <div style="display:flex;gap:10px;margin-top:10px"><button class="va-btn" data-yes>Sì, torna al titolo</button><button class="va-btn" data-no>Continua <kbd>ESC</kbd></button></div>
      </div>`;
    this.show(this.modal, true);
    return new Promise((resolve) => {
      const done = (v: boolean) => {
        if (this.quitDone !== done) return;
        this.quitDone = null;
        window.removeEventListener('keydown', onKey, true);
        this.show(this.modal, false);
        resolve(v);
      };
      this.quitDone = done;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          done(false);
        }
      };
      window.addEventListener('keydown', onKey, true);
      this.modal.querySelector('[data-yes]')!.addEventListener('click', () => (this.click(), done(true)));
      this.modal.querySelector('[data-no]')!.addEventListener('click', () => (this.click(), done(false)));
    });
  }

  /* ──────────────────────────────────────────────────────────────
     Draft: dossier + prompts
     ────────────────────────────────────────────────────────────── */
  revealStart(c: CharacterEntry, p: PlayerId, gs: GameState): void {
    this.dossierPlayer = p;
    this.dossier(c, p, null, gs, true);
  }

  mythicTitle(card: { title: string; subtitle: string } | null): void {
    if (card) {
      this.bannerTimer?.kill();
      this.show(this.banner, false);
      this.mythic.innerHTML = `<div class="va-mono" style="color:var(--color-kintsugi)">MYTHIC · SEQUENZA OP</div><div class="va-display va-mythic__title">${esc(card.title)}</div><div class="va-mono va-dim" style="margin-top:8px">${esc(card.subtitle)}</div>`;
      this.show(this.mythic, true);
    } else this.show(this.mythic, false);
  }

  /**
   * The character on the pedestal: identity + 7 category columns. With `previews`
   * every free slot shows what the slab would score there (base + synergy + captain + modifier).
   */
  dossier(c: CharacterEntry, p: PlayerId, previews: (SlotPreview | null)[] | null, gs: GameState, revealing = false): void {
    this.dossierPlayer = p;
    const meta = RARITY[c.rarity];
    const best = bestStat(c);
    const pl = gs.player(p);
    const human = this.isLocal(p, gs);
    this.dossierEl.style.setProperty('--rc', meta.accent);
    this.dossierEl.style.setProperty('--pc', PLAYER_COLORS[p]);
    const tags = c.tags
      .map((t) => (isSynergyTag(t) ? `<span class="is-syn" style="--sc:${TAG_SYNERGIES[t].color}">${esc(t)}</span>` : `<span>${esc(t)}</span>`))
      .join('');
    const cols = CATEGORIES.map((cat, i) => {
      const base = c.stats[cat.key];
      const taken = pl.team[i];
      const pv = previews?.[i] ?? null;
      let proj = '';
      if (!revealing && pv) {
        const bonus = pv.line.total - pv.line.base;
        proj = `→ <b>${pv.line.total}</b>${bonus ? ` <em>+${bonus}</em>` : ''}`;
      }
      const cls = ['va-stat', cat.key === best ? 'is-best' : '', taken ? 'is-taken' : !revealing && human ? 'is-free' : ''].join(' ');
      return `<div class="${cls}" data-col="${i}" title="${cat.label}">
        <span class="va-mono va-dim">${cat.code}</span>
        <span class="va-stat__base">${base}</span>
        <span class="va-stat__bar"><i style="transform:scaleX(${base / 100})"></i></span>
        <span class="va-stat__proj va-mono va-dim">${taken ? '' : proj}</span>
        <span class="va-stat__who">${taken ? esc(taken.name) : ''}</span>
        ${!taken && human && !revealing ? `<span class="va-stat__key va-mono">${i + 1}</span>` : ''}
      </div>`;
    }).join('');
    const cine = c.rarity === 'mythic' && c.vfx.mythicCinematicId ? MYTHIC_CINEMATICS[c.vfx.mythicCinematicId] : null;
    this.dossierEl.innerHTML = `
      <div class="va-dossier__id">
        <div class="va-mono va-dossier__grade">${meta.label} · ${meta.grade} · OVR ${c.overall}</div>
        <div class="va-display va-dossier__name">${esc(c.name)}</div>
        <div class="va-mono va-dim va-dossier__series">${esc(c.series)} · Nº ${String(c.serial).padStart(3, '0')}</div>
        <div class="va-dossier__tag">${esc(c.tagline)}</div>
        <div class="va-dossier__tags">${tags}</div>
      </div>
      <div class="va-stats">${cols}</div>
      <div class="va-dossier__foot va-mono">
        <div class="va-prompt" data-prompt style="--pc:${PLAYER_COLORS[p]}"><i></i><span>${revealing ? (cine ? `${esc(cine.title)} — spazio per saltare` : 'estrazione in corso — spazio per saltare') : ''}</span></div>
        <div data-actions style="display:flex;gap:8px"></div>
      </div>`;
    this.dossierEl.querySelectorAll<HTMLElement>('.va-stat.is-free').forEach((col) => {
      col.dataset.interactive = '';
      col.addEventListener('click', () => this.handlers.slotKey(Number(col.dataset.col)));
      col.addEventListener('mouseenter', () => {
        this.previewSlot(Number(col.dataset.col));
        this.handlers.slotHover(Number(col.dataset.col));
      });
      col.addEventListener('mouseleave', () => {
        this.previewSlot(null);
        this.handlers.slotHover(null);
      });
    });
    this.show(this.dossierEl, true);
  }

  private setPrompt(text: string, p: PlayerId | null): void {
    const pr = this.dossierEl.querySelector<HTMLElement>('[data-prompt]');
    if (!pr) return;
    if (p !== null) pr.style.setProperty('--pc', PLAYER_COLORS[p]);
    pr.querySelector('span')!.innerHTML = text;
  }

  private setActions(html: string): HTMLElement | null {
    const a = this.dossierEl.querySelector<HTMLElement>('[data-actions]');
    if (a) a.innerHTML = html;
    return a;
  }

  placePrompt(p: PlayerId, gs: GameState): void {
    const pl = gs.player(p);
    this.setPrompt(`<b style="color:${PLAYER_COLORS[p]}">${esc(pl.name)}</b> · scegli lo slot: clic sul tavolo o tasti 1–7`, p);
    const can = gs.canReroll(p);
    const a = this.setActions(`<button class="va-btn" data-reroll ${can ? '' : 'disabled'}>Reroll ×${pl.rerolls} <kbd>R</kbd></button>`);
    a?.querySelector('[data-reroll]')?.addEventListener('click', () => {
      this.click();
      this.handlers.reroll();
    });
  }

  cpuThinking(p: PlayerId, gs: GameState): void {
    this.setPrompt(`<b style="color:${PLAYER_COLORS[p]}">${esc(gs.player(p).name)}</b> · sta valutando il tavolo…`, p);
    this.setActions('');
  }

  /** Online: the other player is deciding on their screen. */
  remoteThinking(p: PlayerId, gs: GameState): void {
    this.setPrompt(`<b style="color:${PLAYER_COLORS[p]}">${esc(gs.player(p).name)}</b> · sta scegliendo dal suo schermo…`, p);
    this.setActions('');
  }

  /** Online: this screen's choice (`action`, when known) is on its way to the relay (it applies when it comes back). */
  sending(p: PlayerId, _action?: GameAction): void {
    this.setPrompt(`<b style="color:${PLAYER_COLORS[p]}">inviato</b> · in attesa del tavolo…`, p);
    this.setActions('');
  }

  /** Highlight a category column (hovered slot). */
  previewSlot(i: number | null): void {
    this.dossierEl.querySelectorAll<HTMLElement>('.va-stat').forEach((c) => c.classList.toggle('is-hover', Number(c.dataset.col) === i));
    const p = this.dossierPlayer;
    if (this.focusRow[p] !== i) {
      this.focusRow[p] = i;
      this.ledgers[p].querySelectorAll<HTMLElement>('[data-row]').forEach((r) => r.classList.toggle('is-focus', Number(r.dataset.row) === i));
    }
  }

  rerolled(p: PlayerId, c: CharacterEntry): void {
    this.toast(`REROLL · <b>${esc(c.name)}</b> scartato`, PLAYER_COLORS[p]);
    this.setActions('');
    this.setPrompt('reroll — nuova estrazione', p);
  }

  placed(p: PlayerId, slot: number, c: CharacterEntry, gs: GameState): void {
    this.focusRow = [null, null];
    this.show(this.dossierEl, false);
    this.toast(`${esc(gs.player(p).name)} · <b>${esc(c.name)}</b> → ${CATEGORIES[slot]!.code}`, PLAYER_COLORS[p]);
    this.update(gs);
  }

  synergyFormed(p: PlayerId, links: SynergyLink[]): void {
    links.slice(0, 3).forEach((l, i) =>
      gsap.delayedCall(0.15 * i, () => this.toast(`SINERGIA · <b>${esc(l.label)}</b> ×${l.slots.length} · +${l.bonus}`, l.color)),
    );
    void p;
  }

  /* ──────────────────────────────────────────────────────────────
     Final swap
     ────────────────────────────────────────────────────────────── */
  async swapIntro(): Promise<void> {
    this.show(this.dossierEl, false);
    this.flashBanner(`<div class="va-mono va-dim">draft completato · finestra tattica</div><div class="va-display va-banner__big">FINAL SWAP</div><div class="va-mono va-dim" style="margin-top:6px">scambia 2 lastre della tua squadra, oppure passa · l’ultima parola spetta alla squadra più debole</div>`, 1.8);
    await delay(1.2);
  }

  swapPrompt(p: PlayerId, gs: GameState, who: 'human' | 'cpu' | 'remote'): void {
    const isCpu = who !== 'human';
    this.update(gs);
    this.dossierEl.style.setProperty('--rc', PLAYER_COLORS[p]);
    this.dossierEl.style.setProperty('--pc', PLAYER_COLORS[p]);
    this.dossierPlayer = p;
    const pl = gs.player(p);
    this.dossierEl.innerHTML = `
      <div class="va-dossier__id">
        <div class="va-mono" style="color:${PLAYER_COLORS[p]}">FINAL SWAP · ${esc(pl.name)}</div>
        <div class="va-display va-dossier__name">${who === 'cpu' ? 'LA CPU RAGIONA' : who === 'remote' ? 'DECIDE L’AVVERSARIO' : 'SCAMBIA O PASSA'}</div>
        <div class="va-dossier__tag">Il Capitano (slot 07) dà l'aura a tutti gli altri: spostarlo cambia tutto.</div>
      </div>
      <div class="va-stats" data-swapcols></div>
      <div class="va-dossier__foot va-mono">
        <div class="va-prompt" data-prompt style="--pc:${PLAYER_COLORS[p]}"><i></i><span></span></div>
        <div data-actions style="display:flex;gap:8px"></div>
      </div>`;
    this.renderSwapCols(p, [], gs, !isCpu);
    if (who === 'remote') {
      this.setPrompt(`<b style="color:${PLAYER_COLORS[p]}">${esc(pl.name)}</b> · sceglie lo scambio dal suo schermo…`, p);
    } else if (isCpu) {
      this.setPrompt(`<b style="color:${PLAYER_COLORS[p]}">${esc(pl.name)}</b> · valuta i 21 scambi possibili…`, p);
    } else {
      this.setPrompt(`<b style="color:${PLAYER_COLORS[p]}">${esc(pl.name)}</b> · seleziona 2 slot (clic o tasti 1–7)`, p);
      const a = this.setActions(`<button class="va-btn va-btn--accent" data-confirm disabled>Scambia <kbd>ENTER</kbd></button><button class="va-btn" data-pass>Passa <kbd>P</kbd></button>`);
      a?.querySelector('[data-confirm]')?.addEventListener('click', () => (this.click(), this.handlers.swapConfirm()));
      a?.querySelector('[data-pass]')?.addEventListener('click', () => this.handlers.swapPass());
    }
    this.show(this.dossierEl, true);
  }

  private renderSwapCols(p: PlayerId, picks: number[], gs: GameState, interactive = true): void {
    const host = this.dossierEl.querySelector('[data-swapcols]');
    if (!host) return;
    const team = gs.player(p).team.slice();
    let preview = team;
    if (picks.length === 2) {
      preview = team.slice();
      [preview[picks[0]!], preview[picks[1]!]] = [preview[picks[1]!]!, preview[picks[0]!]!];
    }
    const synNow = gs.synergy(p);
    const opp = gs.opponent(p);
    const oppSyn = gs.synergy(opp.id);
    const synPrev = picks.length === 2 ? statLineTeam(preview, gs) : null;
    host.innerHTML = CATEGORIES.map((cat, i) => {
      const c = team[i]!;
      const now = statLine(c, i, synNow, gs.modifier).total;
      const o = opp.team[i];
      const ov = o ? statLine(o, i, oppSyn, gs.modifier).total : 0;
      const next = synPrev ? synPrev[i]! : null;
      const picked = picks.includes(i);
      const val = next ?? now;
      const vs = val > ov ? '▲' : val < ov ? '▼' : '=';
      return `<div class="va-stat ${interactive ? 'is-free' : ''} ${picked ? 'is-focus' : ''}" data-col="${i}" ${interactive ? 'data-interactive' : ''}>
        <span class="va-mono va-dim">${cat.code}</span>
        <span class="va-stat__base">${val}${next !== null && next !== now ? `<span class="va-mono" style="color:var(--color-kintsugi);margin-left:4px">${next > now ? '+' : ''}${next - now}</span>` : ''}</span>
        <span class="va-stat__who">${esc((next !== null ? preview[i]! : c).name)}</span>
        <span class="va-stat__proj va-mono va-dim">vs ${ov} ${vs}</span>
        ${interactive ? `<span class="va-stat__key va-mono">${i + 1}</span>` : ''}
      </div>`;
    }).join('');
    if (!interactive) return;
    host.querySelectorAll<HTMLElement>('[data-col]').forEach((col) => {
      col.addEventListener('click', () => this.handlers.slotKey(Number(col.dataset.col)));
      col.addEventListener('mouseenter', () => this.handlers.slotHover(Number(col.dataset.col)));
      col.addEventListener('mouseleave', () => this.handlers.slotHover(null));
    });
  }

  swapPicks(p: PlayerId, picks: number[], gs: GameState): void {
    this.renderSwapCols(p, picks, gs);
    const btn = this.dossierEl.querySelector<HTMLButtonElement>('[data-confirm]');
    if (btn) btn.disabled = picks.length !== 2;
  }

  swapped(p: PlayerId, a: number, b: number, gs: GameState): void {
    this.toast(`${esc(gs.player(p).name)} · SWAP <b>${CATEGORIES[a]!.code} ⇄ ${CATEGORIES[b]!.code}</b>`, PLAYER_COLORS[p]);
    this.show(this.dossierEl, false);
  }

  swapPassed(p: PlayerId, gs: GameState): void {
    this.toast(`${esc(gs.player(p).name)} · <b>PASSA</b>`, PLAYER_COLORS[p]);
    this.show(this.dossierEl, false);
  }

  /* ──────────────────────────────────────────────────────────────
     Showdown
     ────────────────────────────────────────────────────────────── */
  showdownStart(gs: GameState): void {
    this.show(this.dossierEl, false);
    this.roundResults = [];
    this.update(gs);
  }

  async showdownIntro(): Promise<void> {
    this.flashBanner(`<div class="va-mono va-dim">7 categorie · una alla volta</div><div class="va-display va-banner__big">SHOWDOWN</div>`, 1.4);
    await delay(1.3);
  }

  async roundPlate(index: number, code: string, label: string): Promise<void> {
    const cat = CATEGORIES[index]!;
    this.plate.innerHTML = `<div class="va-mono va-dim">${String(index + 1).padStart(2, '0')} / 07 · ${code}</div><div class="va-display va-plate__big">${esc(label)}</div><div class="va-mono va-dim">${esc(cat.blurb)}</div>`;
    this.show(this.plate, true);
    this.audio.play('ui_click', { volume: 0.6, rate: 0.9 });
    await delay(0.45);
  }

  setDuelAnchors(a: THREE.Vector3, b: THREE.Vector3): void {
    this.anchors[0].set(a.x, 0.32, a.z);
    this.anchors[1].set(b.x, 0.32, b.z);
    this.anchorsOn = true;
  }

  /** Count both totals up: base first, then each bonus as its own chip. */
  async duelCount(r: RoundResult, onPart: (side: PlayerId, part: 'synergy' | 'captain' | 'modifier') => void): Promise<void> {
    for (const p of [0, 1] as PlayerId[]) {
      const c = r.characters[p];
      this.duel[p].className = 'va-duel va-fade';
      this.duel[p].innerHTML = `<div class="va-display va-duel__num" data-num>0</div><div class="va-duel__parts va-mono" data-parts></div><div class="va-cond va-duel__name va-dim">${esc(c.name)}</div>`;
    }
    const nums = this.duel.map((d) => d.querySelector<HTMLElement>('[data-num]')!);
    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline();
    let lastTick = 0;
    const tick = () => {
      const now = tl.time();
      if (now - lastTick > 0.055) {
        lastTick = now;
        this.audio.play('stat_tick', { volume: 0.45 });
      }
    };
    ([0, 1] as PlayerId[]).forEach((p) => {
      tl.to(vals[p]!, {
        v: r.lines[p].base,
        duration: 0.62,
        ease: 'power2.out',
        onUpdate: () => {
          nums[p]!.textContent = String(Math.round(vals[p]!.v));
          tick();
        },
      }, 0);
    });
    let t = 0.72;
    const parts: ['synergy' | 'captain' | 'modifier', string][] = [
      ['synergy', 'SYN'],
      ['captain', 'CAP'],
      ['modifier', 'MOD'],
    ];
    for (const [part, label] of parts) {
      const any = r.lines[0][part] || r.lines[1][part];
      if (!any) continue;
      ([0, 1] as PlayerId[]).forEach((p) => {
        const add = r.lines[p][part];
        if (!add) return;
        tl.call(() => {
          const chip = el('span', part === 'synergy' ? 'syn' : '', `+${add} ${label}`);
          this.duel[p].querySelector('[data-parts]')!.appendChild(chip);
          this.audio.play('stat_tick', { volume: 0.6, rate: 1.25 });
          onPart(p, part);
        }, [], t);
        tl.to(vals[p]!, {
          v: `+=${add}`,
          duration: 0.22,
          ease: 'power1.out',
          onUpdate: () => (nums[p]!.textContent = String(Math.round(vals[p]!.v))),
        }, t);
      });
      t += 0.32;
    }
    tl.call(() => {
      nums[0]!.textContent = String(r.lines[0].total);
      nums[1]!.textContent = String(r.lines[1].total);
    }, [], t);
    await new Promise<void>((res) => tl.eventCallback('onComplete', () => res()));
  }

  duelOutcome(r: RoundResult): void {
    this.roundResults[r.index] = r;
    ([0, 1] as PlayerId[]).forEach((p) => {
      this.duel[p].classList.toggle('is-win', r.winner === p);
      this.duel[p].classList.toggle('is-lose', r.winner !== null && r.winner !== p);
    });
    const color = r.winner === null ? '#F2EDE4' : PLAYER_COLORS[r.winner];
    const text = r.winner === null ? 'PARI' : `${r.points > 1 ? `+${r.points}` : '+1'} · ${r.characters[r.winner].name.toUpperCase()}`;
    this.stamp(text, color);
  }

  private stamp(text: string, color: string): void {
    this.stampLayer.innerHTML = '';
    const s = el('div', 'va-stamp va-display', esc(text));
    s.style.setProperty('--sc', color);
    this.stampLayer.appendChild(s);
  }

  clearDuel(): void {
    this.show(this.duel[0], false);
    this.show(this.duel[1], false);
    this.show(this.plate, false);
    this.stampLayer.innerHTML = '';
    this.anchorsOn = false;
  }

  async suddenDeathIntro(): Promise<void> {
    this.plate.innerHTML = `<div class="va-mono" style="color:var(--color-kintsugi)">parità · decidono i capitani</div><div class="va-display va-plate__big">SUDDEN DEATH</div><div class="va-mono va-dim">${esc(CAPTAIN_RULES.suddenDeath)}</div>`;
    this.show(this.plate, true);
    await delay(1.2);
  }

  async suddenDeathCount(r: SuddenDeathResult): Promise<void> {
    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline();
    ([0, 1] as PlayerId[]).forEach((p) => {
      this.duel[p].className = 'va-duel va-fade';
      this.duel[p].innerHTML = `<div class="va-display va-duel__num" data-num>0</div><div class="va-duel__parts va-mono"><span class="syn">OVR + CAP/4 + AURA</span></div><div class="va-cond va-duel__name va-dim">${esc(r.characters[p].name)}</div>`;
      const num = this.duel[p].querySelector<HTMLElement>('[data-num]')!;
      tl.to(vals[p]!, {
        v: r.scores[p],
        duration: 1.1,
        ease: 'power3.out',
        onUpdate: () => {
          num.textContent = vals[p]!.v.toFixed(1);
        },
      }, 0);
    });
    for (let i = 0; i < 10; i++) tl.call(() => this.audio.play('stat_tick', { volume: 0.5 }), [], i * 0.09);
    await new Promise<void>((res) => tl.eventCallback('onComplete', () => res()));
    if (r.coin) {
      this.stamp('MONETA D’ARCHIVIO', '#E6B84C');
      this.audio.play('mythic_coin', { volume: 0.8 });
      await delay(1.1);
    }
  }

  suddenDeathOutcome(r: SuddenDeathResult): void {
    ([0, 1] as PlayerId[]).forEach((p) => {
      this.duel[p].classList.toggle('is-win', r.winner === p);
      this.duel[p].classList.toggle('is-lose', r.winner !== p);
    });
    this.stamp(`${r.characters[r.winner].name.toUpperCase()} DECIDE`, PLAYER_COLORS[r.winner]);
  }

  /* ──────────────────────────────────────────────────────────────
     Victory
     ────────────────────────────────────────────────────────────── */
  victory(s: MatchSummary, gs: GameState): void {
    this.update(gs);
    this.show(this.dossierEl, false);
    const w = gs.player(s.winner);
    const strip = s.rounds
      .map((r) => {
        const col = r.winner === null ? '#F2EDE4' : PLAYER_COLORS[r.winner];
        return `<div style="--wc:${col}"><div class="va-mono va-dim">${CATEGORIES[r.index]!.code}</div><div class="va-mono">${r.lines[0].total}–${r.lines[1].total}</div></div>`;
      })
      .join('');
    const award = (a: MatchSummary['mvp']) =>
      a
        ? `<div class="va-award"><img src="${a.character.imagePath}" alt=""><div><div class="va-mono" style="color:var(--color-kintsugi)">${a.label} · ${esc(gs.player(a.player).name)}</div><div class="va-display va-award__name">${esc(a.character.name)}</div><div class="va-mono va-dim">${esc(a.detail)}</div></div></div>`
        : '';
    this.victoryEl.style.setProperty('--pc', PLAYER_COLORS[s.winner]);
    this.victoryEl.innerHTML = `
      <div>
        <div class="va-mono va-dim">${s.suddenDeath ? (s.suddenDeath.coin ? 'decisa dalla moneta d’archivio' : 'decisa in sudden death') : 'vince l’archivio'}</div>
        <div class="va-display va-victory__name">${esc(w.name)}</div>
        <div class="va-display va-victory__score">${s.scores[0]} — ${s.scores[1]}</div>
        <div class="va-victory__strip">${strip}</div>
      </div>
      <div></div>
      <div>
        <div class="va-awards">${award(s.mvp)}${award(s.clutch)}</div>
        <div class="va-victory__actions"><button class="va-btn va-btn--accent" data-rematch>Rivincita</button><button class="va-btn" data-title>Titolo</button></div>
      </div>`;
    this.victoryEl.querySelector('[data-rematch]')!.addEventListener('click', () => (this.click(), this.handlers.rematch()));
    this.victoryEl.querySelector('[data-title]')!.addEventListener('click', () => (this.click(), this.handlers.title()));
    this.show(this.victoryEl, true);
  }

  /**
   * Online victory: the rematch needs both votes. `mine` = this screen asked, `theirs` = the opponent
   * did, `left` = the opponent left the room (no rematch possible).
   */
  rematchState(st: { mine: boolean; theirs: boolean; left: boolean; name: string }): void {
    const btn = this.victoryEl.querySelector<HTMLButtonElement>('[data-rematch]');
    if (!btn) return;
    btn.disabled = st.mine || st.left;
    btn.textContent = st.left ? 'Rivincita' : st.mine ? 'Rivincita · in attesa…' : st.theirs ? 'Accetta la rivincita' : 'Rivincita';
    let line = this.victoryEl.querySelector<HTMLElement>('[data-rematch-line]');
    if (!line) {
      line = el('div', 'va-mono va-victory__vote');
      line.dataset.rematchLine = '';
      btn.parentElement!.before(line);
    }
    line.style.color = st.left ? 'var(--color-vermilion)' : 'var(--color-kintsugi)';
    line.textContent = st.left
      ? `${st.name} ha lasciato la stanza`
      : st.theirs && !st.mine
        ? `${st.name} vuole la rivincita`
        : st.mine && !st.theirs
          ? `in attesa di ${st.name}…`
          : '';
  }

  /* ──────────────────────────────────────────────────────────────
     Online chrome
     ────────────────────────────────────────────────────────────── */
  /** Entering (room code) / leaving an online match. */
  setOnline(room: string | null): void {
    this.onlineRoom = room;
    if (!room) {
      this.localSeat = null;
      this.show(this.netChip, false);
    }
  }

  /** Connection chip (bottom left, above the help line). `side`: whose connection the text is about. */
  netStatus(text: string, tone: 'ok' | 'warn' | 'bad', _side?: 'me' | 'opp'): void {
    this.netChip.innerHTML = `<i></i><span>${esc(text)}</span>`;
    this.netChip.dataset.tone = tone;
    this.show(this.netChip, true);
  }

  /** A blocking card with one way out (opponent left, room lost…). */
  notice(title: string, body: string, action: string, onAction: () => void): void {
    this.settleQuit();
    this.modal.innerHTML = `
      <div class="va-card" style="--cc:var(--color-vermilion)" data-interactive>
        <div class="va-mono va-dim">Online</div>
        <div class="va-display va-card__big" style="font-size:calc(48px * var(--va-s))">${esc(title)}</div>
        <div class="va-card__body">${esc(body)}</div>
        <div style="display:flex;gap:10px;margin-top:18px"><button class="va-btn va-btn--accent" data-ok>${esc(action)}</button></div>
      </div>`;
    this.show(this.modal, true);
    this.modal.querySelector('[data-ok]')!.addEventListener('click', () => {
      this.click();
      this.show(this.modal, false);
      onAction();
    });
  }

  /* ──────────────────────────────────────────────────────────────
     Archive Gallery
     ────────────────────────────────────────────────────────────── */
  private buildGallery(): void {
    const mediums: [Medium | 'all', string][] = [
      ['all', 'Tutti'],
      ['anime', 'Anime'],
      ['game', 'Game'],
      ['comic', 'Comic'],
    ];
    const rarities: [Rarity | 'all', string][] = [['all', 'Ogni rarità'], ...RARITY_ORDER.map((r) => [r, RARITY[r].label] as [Rarity, string])];
    this.gallery.innerHTML = `
      <div class="va-gallery__head">
        <div class="va-mono va-dim" style="display:flex;justify-content:space-between"><span>Archive Gallery</span><button class="va-mono" data-close>← titolo <kbd>esc</kbd></button></div>
        <div class="va-display va-gallery__title">ARCHIVIO</div>
        <input class="va-gallery__search" data-q placeholder="cerca nome, serie, tag…" autocomplete="off" spellcheck="false">
      </div>
      <div class="va-filters">
        ${mediums.map(([k, l]) => `<button class="va-filter va-mono" data-medium="${k}">${l}</button>`).join('')}
        <span style="width:8px"></span>
        ${rarities.map(([k, l]) => `<button class="va-filter va-mono" data-rarity="${k}">${l}</button>`).join('')}
      </div>
      <div class="va-grid" data-grid></div>
      <div class="va-gallery__detail" data-detail><div class="va-mono va-dim">Seleziona una scheda per riprodurne l'entrata sul tavolo.</div></div>`;
    this.gallery.querySelector('[data-close]')!.addEventListener('click', () => (this.click(), this.handlers.galleryClose()));
    const q = this.gallery.querySelector<HTMLInputElement>('[data-q]')!;
    q.addEventListener('input', () => {
      this.galleryFilter.q = q.value;
      this.renderGrid();
    });
    this.gallery.querySelectorAll<HTMLButtonElement>('[data-medium]').forEach((b) =>
      b.addEventListener('click', () => {
        this.click();
        this.galleryFilter.medium = b.dataset.medium as Medium | 'all';
        this.renderGrid();
      }),
    );
    this.gallery.querySelectorAll<HTMLButtonElement>('[data-rarity]').forEach((b) =>
      b.addEventListener('click', () => {
        this.click();
        this.galleryFilter.rarity = b.dataset.rarity as Rarity | 'all';
        this.renderGrid();
      }),
    );
  }

  private renderGrid(): void {
    const f = this.galleryFilter;
    this.gallery.querySelectorAll<HTMLElement>('[data-medium]').forEach((b) => b.classList.toggle('is-on', b.dataset.medium === f.medium));
    this.gallery.querySelectorAll<HTMLElement>('[data-rarity]').forEach((b) => b.classList.toggle('is-on', b.dataset.rarity === f.rarity));
    const list = searchRoster(f.q).filter((c) => (f.medium === 'all' || c.medium === f.medium) && (f.rarity === 'all' || c.rarity === f.rarity));
    const grid = this.gallery.querySelector<HTMLElement>('[data-grid]')!;
    grid.innerHTML = list
      .map(
        (c) => `<button class="va-thumb ${c.id === this.gallerySel ? 'is-on' : ''}" data-id="${c.id}" style="--rc:${RARITY[c.rarity].accent}">
          <img src="${c.imagePath}" alt="" loading="lazy" decoding="async">
          <div class="va-thumb__cap"><span class="va-cond">${esc(c.name)}</span><span class="va-mono va-dim">${RARITY[c.rarity].label}</span></div>
        </button>`,
      )
      .join('') || `<div class="va-mono va-dim" style="padding:18px;background:var(--color-graphite)">nessuna scheda</div>`;
    grid.querySelectorAll<HTMLButtonElement>('[data-id]').forEach((b) =>
      b.addEventListener('click', () => {
        this.click();
        this.gallerySel = b.dataset.id!;
        grid.querySelectorAll('.va-thumb').forEach((t) => t.classList.toggle('is-on', t === b));
        this.handlers.galleryPlay(b.dataset.id!);
      }),
    );
  }

  /** Lens shift (fraction of the screen width) that centres the pedestal in the space right of the gallery panel. */
  galleryShift(): number {
    return this.gallery.getBoundingClientRect().width / Math.max(1, window.innerWidth) / 2;
  }

  openGallery(): void {
    this.hideMatch();
    this.renderGrid();
    this.root.classList.add('va-hud--gallery');
    this.show(this.gallery, true);
  }

  closeGallery(): void {
    this.root.classList.remove('va-hud--gallery');
    this.show(this.gallery, false);
    this.show(this.mythic, false);
  }

  galleryPlaying(c: CharacterEntry): void {
    const meta = RARITY[c.rarity];
    const cine = c.rarity === 'mythic' && c.vfx.mythicCinematicId ? MYTHIC_CINEMATICS[c.vfx.mythicCinematicId] : null;
    const bars = STAT_KEYS.map((k, i) => {
      const v = c.stats[k];
      return `<span class="va-mono va-dim">${CATEGORIES[i]!.code}</span><span class="va-stat__bar"><i style="transform:scaleX(${v / 100});${k === bestStat(c) ? 'background:var(--color-kintsugi)' : ''}"></i></span><span class="va-mono">${v}</span>`;
    }).join('');
    const detail = this.gallery.querySelector<HTMLElement>('[data-detail]')!;
    detail.innerHTML = `
      <div class="va-mono" style="color:${meta.accent}">${meta.label} · ${meta.grade} · OVR ${c.overall} · Nº ${String(c.serial).padStart(3, '0')}</div>
      <div class="va-display" style="font-size:calc(30px * var(--va-s));margin-top:6px">${esc(c.name)}</div>
      <div class="va-mono va-dim" style="margin-top:4px">${esc(c.series)} · entrata: ${cine ? esc(cine.title) : c.vfx.archetype.toUpperCase()}</div>
      <div class="va-gallery__bars">${bars}</div>
      <div style="margin-top:10px;display:flex;gap:8px"><button class="va-btn va-btn--accent" data-replay>▶ Riproduci entrata</button></div>`;
    detail.querySelector('[data-replay]')!.addEventListener('click', () => (this.click(), this.handlers.galleryPlay(c.id)));
  }

  /* ──────────────────────────────────────────────────────────────
     Per frame: anchor duel numbers to the 3D slabs
     ────────────────────────────────────────────────────────────── */
  frame(camera: THREE.PerspectiveCamera): void {
    if (!this.anchorsOn) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const p of [0, 1] as PlayerId[]) {
      this.tmp.copy(this.anchors[p]).project(camera);
      const x = (this.tmp.x * 0.5 + 0.5) * w;
      const y = (-this.tmp.y * 0.5 + 0.5) * h;
      this.duel[p].style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, 0)`;
    }
  }
}

/** Effective totals of a whole (hypothetical) team, slot by slot. */
function statLineTeam(team: Team, gs: GameState): number[] {
  const syn = teamSynergy(team, gs.modifier);
  return team.map((c, i) => (c ? statLine(c, i, syn, gs.modifier).total : 0));
}
