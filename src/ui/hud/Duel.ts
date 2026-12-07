import gsap from 'gsap';
import * as THREE from 'three/webgpu';
import { poseProjection } from '../../engine/CameraRig';
import type { AudioManager } from '../../engine/AudioManager';
import { PLAYER_NAMES, SLAB, duelAnchor, type PlayerId } from '../../engine/layout';
import type { RoundResult, StatLine, SuddenDeathResult } from '../../game/types';
import { flag, h, setVar, show, text, type HChild } from './dom';
import { g, sideGlyph } from './glyphs';
import { CALM, DUR_MS, EASE, HOLD, MotionScope, delayed } from './motion';
import { categoryWord, decimal, signed } from './victory-data';
import { gridMetrics } from './zones';

/**
 * Duel numbers + outcome stamp (docs/UI-DESIGN.md §1 «Showdown · conteggio / esito», «Sudden death», §3.5, §6 pt 5,
 * §7.2 «Round», §7.4, §7.5, §8.3, §8.4).
 *
 * - Two `.va-duel` plates (measured panels, siblings under #hud), built once. Each one: the number (Mono 700,
 *   `--t-num-xl`, fixed `--digits`ch box aligned right: the box never changes width while counting, G13), the bonus
 *   chips row («+13 SIN», «+4 CAP», «+2 MOD», pre-built, popped in arrival order) and the full character name
 *   (`.va-duel__name`, never truncated: fitted down to the `--t-body` floor, then two balanced lines).
 *   Numbers in ink-1; the winner turns accent gold, the loser ink-2; the player colour is only the bar on top.
 * - Placement: CSS puts the plates at `--z-bot-hard + 1u` (y ≈ 540 at 720p, below the duel envelope); `frame()`
 *   projects the anchors of `setDuelAnchors` (slab bottom-centre) and writes ONLY `transform` (x centred on the
 *   slab, y = the camera's drift from the showdown pose), clamped to the window. No layout read per frame: sizes are
 *   measured once per count and on resize.
 * - The stamp (`.va-stamp`, inverted paper, a sibling under #hud, never inside a plate) is created by the outcome
 *   and REMOVED by `clearDuel()` / `clear()` (quit-test wants 0 stamps in the DOM). It sits between the two plates,
 *   no wider than their gap − 2 guard, rotated −3° (not under reduced motion).
 * - Timelines are the ones the director has always awaited: base count 0.62 s (power2.out) with throttled ticks,
 *   chips from 0.72 s every 0.32 s (each count +0.22 s), totals written at the end; sudden death 1.1 s
 *   (power3.out, 10 ticks every 0.09 s); archive coin 1.1 s. Reduced motion: the numbers jump to their final
 *   value at the start of the same window with one tick; chips still pop at their times (no scale).
 * - Every promise resolves at once on `skip()` (director skip) and on `clear()` (leaving the match).
 */

export type DuelPart = 'synergy' | 'captain' | 'modifier';

/** The audio the duel needs (AudioManager satisfies it). */
export type DuelAudio = Pick<AudioManager, 'play'>;

export interface DuelOptions {
  /** SFX player (ticks, archive coin); without it the duel is silent */
  audio?: DuelAudio | null;
}

type Setter = (v: string | number | null | undefined) => void;
type Toggle = (on: boolean) => void;

interface Chip {
  set: Setter;
  gone: Toggle;
  on: Toggle;
  neg: Toggle;
}

interface Plate {
  el: HTMLDivElement;
  nameEl: HTMLElement;
  idEl: HTMLElement;
  setNum: Setter;
  setName: Setter;
  setMode: (v: 'round' | 'sudden') => void;
  win: Toggle;
  lose: Toggle;
  wrap: Toggle;
  measuring: Toggle;
  chips: Record<DuelPart, Chip>;
  /** measured once per count (and on resize) */
  w: number;
  h: number;
  top: number;
  /** last transform written */
  x: number;
  dy: number;
  written: boolean;
}

interface Wait {
  done: () => void;
}

const SIDES: readonly PlayerId[] = [0, 1];
const PARTS: readonly (readonly [DuelPart, string])[] = [
  ['synergy', 'SIN'],
  ['captain', 'CAP'],
  ['modifier', 'MOD'],
];
/** chips start after the base count plus a breath (the original timeline: 0.62 + 0.1) */
const PART_START = 0.72;
/** minimum gap between two counting ticks (s, on the timeline clock) */
const TICK_GAP = 0.055;
const SUDDEN_TICKS = 10;
const SUDDEN_TICK_STEP = 0.09;
/** digit boxes: integers up to 3 digits; sudden death «135,5» */
const DIGITS_ROUND = 3;
const DIGITS_SUDDEN = 5;
/** fit floors in px: the character name (`--t-body` floor) and the stamp title (§5: --t-title-s fits down to 18) */
const NAME_FLOOR = 14;
const STAMP_FLOOR = 18;
/** stamp width fallback when the plates were never measured: 32.8u = 236 px at 720p (§3.5) */
const STAMP_MAX_U = 32.8;

const upper = (s: string): string => s.toLocaleUpperCase('it-IT');

/** A nowrap segment of the stamp title («PUNTO A», «DECIDE»): the title breaks only between segments. */
const stampSeg = (s: string): HTMLElement => h('span', { class: 'va-stamp__seg' }, s);

/**
 * Fit a stamp title (layout reads; `offsetWidth`-family only, the stamp is rotated): one line at the token, a fitted
 * size ≥ 18 px, else 18 px on two balanced lines (`is-wrap`). Returns which.
 */
function fitStamp(el: HTMLElement, titleEl: HTMLElement): 'line' | 'fit' | 'wrap' {
  setVar(el, '--fit', null);
  el.classList.remove('is-wrap');
  const need = titleEl.scrollWidth;
  const room = titleEl.clientWidth;
  if (!(room > 0 && need > room + 0.5)) return 'line';
  const base = Number.parseFloat(getComputedStyle(titleEl).fontSize) || STAMP_FLOOR;
  const fs = Math.floor(base * (room / need) * 10) / 10;
  setVar(el, '--fit', `${Math.max(fs, Math.min(base, STAMP_FLOOR))}px`);
  if (fs >= STAMP_FLOOR) return 'fit';
  el.classList.add('is-wrap');
  return 'wrap';
}

export class Duel {
  /** the two plates, P1 then P2 (measured panels) */
  readonly plates: readonly [HTMLDivElement, HTMLDivElement];
  private readonly host: HTMLElement;
  private readonly audio: DuelAudio | null;
  private readonly p: readonly [Plate, Plate];
  private readonly scope = new MotionScope();
  private readonly waits = new Set<Wait>();
  private readonly stamps = new Set<HTMLElement>();
  /** stamps fading out after clearDuel (still in the DOM until their fade ends; clear() drops them at once) */
  private readonly fading = new Set<HTMLElement>();
  private names: readonly [string, string] = [PLAYER_NAMES[0], PLAYER_NAMES[1]];

  /** anchors (world, slab bottom-centre) and their projection in the showdown rest pose (px) */
  private readonly anchors: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly rest: [THREE.Vector2, THREE.Vector2] = [new THREE.Vector2(), new THREE.Vector2()];
  private readonly restCam = new THREE.PerspectiveCamera();
  private readonly v = new THREE.Vector3();
  private anchorsOn = false;
  private lastCam: THREE.Camera | null = null;

  /** plates on screen (between a count and clearDuel / clear) */
  private visible = false;
  /** bumped by clear(): continuations of an older count must not stamp */
  private gen = 0;
  /** bumped by skip(): the coin wait of a skipped count resolves at once */
  private skips = 0;
  /** ticks are silenced while skip() jumps the timelines to their end */
  private quiet = false;

  /** viewport and grid, cached (resize) so frame() never reads layout */
  private vw = 0;
  private vh = 0;
  private edge = 12;
  private edgeB = 12;
  private guard = 8;
  private u = 7.2;
  private resizeRaf = 0;

  constructor(host: HTMLElement, opts: DuelOptions = {}) {
    this.host = host;
    this.audio = opts.audio ?? null;
    this.p = [buildPlate(0), buildPlate(1)];
    this.plates = [this.p[0].el, this.p[1].el];
    host.append(this.p[0].el, this.p[1].el);
    this.readViewport();
    // default anchors (layout.ts) until the director sets them: the fallback position never sits at x = 0
    for (const p of SIDES) duelAnchor(p, this.anchors[p]).y -= SLAB.H / 2;
    this.computeRest();
    if (typeof window !== 'undefined') window.addEventListener('resize', this.onResize, { passive: true });
  }

  /** Player display names [P1, P2] for the stamps («PUNTO A ■ ALFA»); call at match start. */
  setPlayers(names: readonly [string, string] | null): void {
    this.names = [names?.[0]?.trim() || PLAYER_NAMES[0], names?.[1]?.trim() || PLAYER_NAMES[1]];
  }

  /**
   * `setDuelAnchors(a, b)`: the duel slabs' centres (layout.ts `duelAnchor`). The plates hang from the slab's
   * bottom edge; its projection in the showdown rest pose is the reference of the CSS position.
   */
  setDuelAnchors(a: THREE.Vector3, b: THREE.Vector3): void {
    this.anchors[0].set(a.x, a.y - SLAB.H / 2, a.z);
    this.anchors[1].set(b.x, b.y - SLAB.H / 2, b.z);
    this.anchorsOn = true;
    this.computeRest();
  }

  /**
   * Count both totals up: base first (0.62 s), then each bonus as its own chip (from 0.72 s, every 0.32 s, each
   * one counted in 0.22 s), in the order synergy → captain → modifier; `onPart` fires when a chip pops (the
   * director lights the table there). Resolves when the totals are written (or at once on skip / clear).
   */
  duelCount(r: RoundResult, onPart: (side: PlayerId, part: DuelPart) => void): Promise<void> {
    this.settle();
    this.removeStamps(true);
    for (const p of SIDES) this.fill(p, 'round', r.characters[p].name, r.lines[p]);
    this.enter();

    const calm = CALM;
    const vals = [{ v: 0 }, { v: 0 }];
    const write = (p: PlayerId): void => this.p[p].setNum(Math.round(vals[p]!.v));
    const tl = gsap.timeline({ paused: true });
    let lastTick = 0;
    const tick = (): void => {
      const now = tl.time();
      if (now - lastTick > TICK_GAP) {
        lastTick = now;
        this.play('stat_tick', { volume: 0.45 });
      }
    };

    if (calm) {
      tl.call(
        () => {
          for (const p of SIDES) {
            vals[p]!.v = r.lines[p].base;
            write(p);
          }
          this.play('stat_tick', { volume: 0.45 });
        },
        [],
        0,
      );
    } else {
      for (const p of SIDES)
        tl.to(
          vals[p]!,
          {
            v: r.lines[p].base,
            duration: HOLD.countBase,
            ease: 'power2.out',
            onUpdate: () => {
              write(p);
              tick();
            },
          },
          0,
        );
    }

    let t = PART_START;
    for (const [part] of PARTS) {
      if (!r.lines[0][part] && !r.lines[1][part]) continue;
      for (const p of SIDES) {
        const add = r.lines[p][part];
        if (!add) continue;
        tl.call(
          () => {
            this.p[p].chips[part].on(true);
            this.play('stat_tick', { volume: 0.6, rate: 1.25 });
            onPart(p, part);
          },
          [],
          t,
        );
        if (calm)
          tl.call(
            () => {
              vals[p]!.v += add;
              write(p);
            },
            [],
            t,
          );
        else tl.to(vals[p]!, { v: `+=${add}`, duration: HOLD.chip, ease: 'power1.out', onUpdate: () => write(p) }, t);
      }
      t += HOLD.chipStep;
    }
    tl.call(
      () => {
        for (const p of SIDES) {
          vals[p]!.v = r.lines[p].total;
          this.p[p].setNum(r.lines[p].total);
        }
      },
      [],
      t,
    );
    return this.run(tl);
  }

  /** `duelOutcome(r)`: winner gold, loser ink-2, and the stamp «PUNTO A ■ ALFA» + «VELOCITÀ · 97–77» (or «PARI»). */
  duelOutcome(r: RoundResult): void {
    this.outcome(r.winner);
    const sub = `${categoryWord(r.index)} · ${r.lines[0].total}–${r.lines[1].total}`;
    if (r.winner === null) {
      this.stamp('tie', null, ['PARI'], sub);
      return;
    }
    const lead = r.points > 1 ? `${r.points} PUNTI A` : 'PUNTO A';
    this.stamp('point', r.winner, [stampSeg(lead), ' ', this.stampWho(r.winner)], sub);
  }

  /**
   * `suddenDeathCount(r)`: the captains' decimal scores count up in 1.1 s (power3.out, 10 ticks every 0.09 s).
   * On a perfect tie the stamp «MONETA D'ARCHIVIO» lands with the coin SFX and the promise waits 1.1 s more.
   */
  async suddenDeathCount(r: SuddenDeathResult): Promise<void> {
    this.settle();
    this.removeStamps(true);
    for (const p of SIDES) this.fill(p, 'sudden', r.characters[p].name, null);
    this.enter();

    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline({ paused: true });
    if (CALM) {
      tl.call(
        () => {
          for (const p of SIDES) this.p[p].setNum(decimal(r.scores[p]));
          this.play('stat_tick', { volume: 0.5 });
        },
        [],
        0,
      );
    } else {
      for (const p of SIDES)
        tl.to(
          vals[p]!,
          {
            v: r.scores[p],
            duration: HOLD.suddenDeath,
            ease: 'power3.out',
            onUpdate: () => this.p[p].setNum(decimal(vals[p]!.v)),
          },
          0,
        );
      for (let i = 0; i < SUDDEN_TICKS; i++) tl.call(() => this.play('stat_tick', { volume: 0.5 }), [], i * SUDDEN_TICK_STEP);
    }
    // the totals land at 1.1 s (with reduced motion this call also keeps the contract window)
    tl.call(() => {
      for (const p of SIDES) this.p[p].setNum(decimal(r.scores[p]));
    }, [], HOLD.suddenDeath);

    const gen = this.gen;
    const skips = this.skips;
    await this.run(tl);
    if (!r.coin || gen !== this.gen) return;
    this.stamp('coin', null, ['MONETA D\'ARCHIVIO'], `PARITÀ · ${decimal(r.scores[0])}–${decimal(r.scores[1])}`);
    this.play('mythic_coin', { volume: 0.8 });
    if (skips !== this.skips) return;
    await this.wait(HOLD.coin);
  }

  /** `suddenDeathOutcome(r)`: winner gold, loser ink-2, stamp «● BETA DECIDE» + «CAPITANI · 103,5–99,0». */
  suddenDeathOutcome(r: SuddenDeathResult): void {
    this.outcome(r.winner);
    this.stamp(
      'decide',
      r.winner,
      [this.stampWho(r.winner), ' ', stampSeg('DECIDE')],
      `CAPITANI · ${decimal(r.scores[0])}–${decimal(r.scores[1])}`,
    );
  }

  /** `clearDuel()`: the plates fade out (`--dur-state`), the stamp fades and is removed from the DOM. */
  clearDuel(): void {
    this.settle();
    this.removeStamps(false);
    this.anchorsOn = false;
    this.visible = false;
    for (const p of SIDES) show(this.p[p].el, false);
  }

  /** Leaving the match (`hideMatch`): everything stops, promises resolve, plates hidden at once, stamps removed. */
  clear(): void {
    this.gen++;
    this.scope.kill();
    this.resolveWaits();
    this.removeStamps(true);
    this.anchorsOn = false;
    this.visible = false;
    for (const p of SIDES) {
      show(this.p[p].el, false, true);
      this.p[p].win(false);
      this.p[p].lose(false);
    }
  }

  /** Director skip: counts jump to their totals (chips and `onPart` included), pending waits resolve now. */
  skip(): void {
    this.skips++;
    this.quiet = true;
    try {
      this.scope.skip();
    } finally {
      this.quiet = false;
    }
    this.resolveWaits();
  }

  /** Per frame (`HUDController.frame`): project the anchors, write only `transform` on the two plates. */
  frame(camera: THREE.Camera): void {
    this.lastCam = camera;
    if (!this.anchorsOn || !this.visible) return;
    for (const p of SIDES) {
      this.v.copy(this.anchors[p]).project(camera);
      this.place(p, (this.v.x * 0.5 + 0.5) * this.vw, (-this.v.y * 0.5 + 0.5) * this.vh);
    }
  }

  dispose(): void {
    this.clear();
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onResize);
    if (this.resizeRaf) cancelAnimationFrame(this.resizeRaf);
    this.resizeRaf = 0;
    for (const p of SIDES) this.p[p].el.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Plates
     ────────────────────────────────────────────────────────────── */
  /** Write a plate's content for a new count (only setters: no childList mutation). */
  private fill(p: PlayerId, mode: 'round' | 'sudden', name: string, line: StatLine | null): void {
    const pl = this.p[p];
    pl.setMode(mode);
    setVar(pl.el, '--digits', mode === 'sudden' ? DIGITS_SUDDEN : DIGITS_ROUND);
    pl.setNum(mode === 'sudden' ? decimal(0) : 0);
    pl.setName(name);
    pl.win(false);
    pl.lose(false);
    for (const [part, code] of PARTS) {
      const chip = pl.chips[part];
      const add = line ? line[part] : 0;
      chip.on(false);
      chip.gone(!add);
      chip.neg(add < 0);
      chip.set(add ? `${signed(add)} ${code}` : '');
    }
  }

  /** Measure (once), place at the anchors and show both plates. */
  private enter(): void {
    this.fitNames();
    this.measure();
    this.visible = true;
    this.reposition();
    for (const p of SIDES) show(this.p[p].el, true);
  }

  /** Place both plates now: with the last camera seen by frame(), else at the rest projection. */
  private reposition(): void {
    for (const p of SIDES) this.p[p].written = false;
    if (this.lastCam && this.anchorsOn) this.frame(this.lastCam);
    else for (const p of SIDES) this.place(p, this.rest[p].x, this.rest[p].y);
  }

  /**
   * Names are never truncated: on one line at `--t-body` when they fit, fitted down to the 14 px floor, else two
   * balanced lines. One measurement per count.
   */
  private fitNames(): void {
    for (const p of SIDES) {
      const pl = this.p[p];
      setVar(pl.el, '--fit', null);
      pl.wrap(false);
      pl.measuring(true);
    }
    const reads = SIDES.map((p) => {
      const pl = this.p[p];
      return {
        need: pl.nameEl.scrollWidth,
        room: pl.idEl.clientWidth - (pl.idEl.scrollWidth - pl.nameEl.scrollWidth),
        base: Number.parseFloat(getComputedStyle(pl.nameEl).fontSize) || NAME_FLOOR,
      };
    });
    for (const p of SIDES) {
      const pl = this.p[p];
      const r = reads[p]!;
      pl.measuring(false);
      if (r.room <= 0 || r.need <= r.room + 0.5) continue;
      const fs = Math.floor(r.base * (r.room / r.need) * 10) / 10;
      if (fs >= NAME_FLOOR) setVar(pl.el, '--fit', `${fs}px`);
      else {
        setVar(pl.el, '--fit', `${Math.min(r.base, NAME_FLOOR)}px`);
        pl.wrap(true);
      }
    }
  }

  /** Plate sizes and CSS top (offsetParent = #hud, fixed at 0,0): read once per count and on resize. */
  private measure(): void {
    for (const p of SIDES) {
      const pl = this.p[p];
      pl.w = pl.el.offsetWidth;
      pl.h = pl.el.offsetHeight;
      pl.top = pl.el.offsetTop;
    }
  }

  /** Write the transform of plate `p` for an anchor projected at (sx, sy), clamped to the window. */
  private place(p: PlayerId, sx: number, sy: number): void {
    const pl = this.p[p];
    const x = Math.max(this.edge, Math.min(sx - pl.w / 2, this.vw - this.edge - pl.w));
    const yAbs = Math.max(this.edge, Math.min(pl.top + (sy - this.rest[p].y), this.vh - this.edgeB - pl.h));
    const dy = yAbs - pl.top;
    if (pl.written && Math.abs(x - pl.x) < 0.05 && Math.abs(dy - pl.dy) < 0.05) return;
    pl.x = x;
    pl.dy = dy;
    pl.written = true;
    pl.el.style.transform = `translate3d(${x.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  }

  private outcome(winner: PlayerId | null): void {
    for (const p of SIDES) {
      this.p[p].win(winner === p);
      this.p[p].lose(winner !== null && winner !== p);
    }
  }

  /* ──────────────────────────────────────────────────────────────
     Stamp (created and removed)
     ────────────────────────────────────────────────────────────── */
  private stamp(kind: 'point' | 'tie' | 'coin' | 'decide', side: PlayerId | null, title: readonly HChild[], sub: string): void {
    this.removeStamps(true);
    const titleEl = h('div', { class: 'va-stamp__title' }, ...title);
    const el = h(
      'div',
      { class: 'va-stamp va-panel va-paper', dataset: { kind, side: side ?? null } },
      titleEl,
      h('div', { class: 'va-stamp__sub' }, sub),
    );
    // between the plates, no wider than their gap − 2 guard (§3.5); CSS falls back to the screen centre
    const [a, b] = this.p;
    if (a.written && b.written && this.visible) {
      const left = a.x + a.w;
      const right = b.x;
      setVar(el, '--stamp-x', `${((left + right) / 2).toFixed(1)}px`);
      setVar(el, '--stamp-y', `${Math.min(a.top + a.dy, b.top + b.dy).toFixed(1)}px`);
      const room = right - left - 2 * this.guard;
      setVar(el, '--stamp-max', `${Math.max(room, 0).toFixed(1)}px`);
    } else setVar(el, '--stamp-max', `${(STAMP_MAX_U * this.u).toFixed(1)}px`);
    this.host.appendChild(el);
    this.stamps.add(el);

    // fit the title once: down to 18 px, then two balanced lines broken only between its segments («PUNTO A» /
    // «■ NAME»); a name that does not fit a line even alone yields to the seat code (the live text keeps it)
    if (fitStamp(el, titleEl) === 'wrap') {
      const who = titleEl.querySelector<HTMLElement>('.va-stamp__who');
      const name = who?.querySelector<HTMLElement>('.va-stamp__name');
      if (who && name && who.offsetWidth > titleEl.clientWidth + 0.5) {
        name.textContent = who.dataset.seat ?? '';
        fitStamp(el, titleEl);
      }
    }

    // snap in: opacity + scale 1.06 → 1 (--dur-state, --ease-snap); reduced motion: opacity only
    this.scope.add(
      el.animate(
        CALM ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, scale: '1.06' }, { opacity: 1, scale: '1' }],
        { duration: DUR_MS.state, easing: EASE.snap, fill: 'backwards' },
      ),
    );
  }

  /** «■ ALFA»: the seat glyph and the name never part (one nowrap segment of the stamp title). */
  private stampWho(p: PlayerId): HTMLElement {
    return h(
      'span',
      { class: 'va-stamp__seg va-stamp__who', dataset: { seat: PLAYER_NAMES[p] } },
      g(sideGlyph(p)),
      ' ',
      h('span', { class: 'va-stamp__name' }, upper(this.names[p])),
    );
  }

  /** Remove every stamp: at once, or after a `--dur-state` fade (it still leaves the DOM). */
  private removeStamps(now: boolean): void {
    if (now) {
      for (const el of this.fading) el.remove();
      this.fading.clear();
    }
    for (const el of [...this.stamps]) {
      this.stamps.delete(el);
      if (now || !el.isConnected) {
        el.remove();
        continue;
      }
      for (const a of el.getAnimations()) a.cancel();
      this.fading.add(el);
      const out = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR_MS.state, easing: EASE.exit, fill: 'forwards' });
      const drop = (): void => {
        this.fading.delete(el);
        el.remove();
      };
      out.finished.then(drop, drop);
    }
  }

  /* ──────────────────────────────────────────────────────────────
     Timing
     ────────────────────────────────────────────────────────────── */
  /** Play `tl` in the scope; resolves on complete, or at once on skip / clear. */
  private run(tl: gsap.core.Timeline): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      const w: Wait = {
        done: () => {
          if (settled) return;
          settled = true;
          this.waits.delete(w);
          resolve();
        },
      };
      this.waits.add(w);
      tl.eventCallback('onComplete', w.done);
      this.scope.add(tl);
      tl.play(0);
    });
  }

  /** A wait on the GSAP clock (freezes with the director's pause); resolves at once on skip / clear. */
  private wait(seconds: number): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      const w: Wait = {
        done: () => {
          if (settled) return;
          settled = true;
          timer.kill();
          this.waits.delete(w);
          resolve();
        },
      };
      const timer = delayed(seconds, w.done);
      this.waits.add(w);
      this.scope.add(timer);
    });
  }

  /** A new state: running counts and stamp entries stop where they are; their promises resolve. */
  private settle(): void {
    this.scope.kill();
    this.resolveWaits();
  }

  private resolveWaits(): void {
    for (const w of [...this.waits]) w.done();
  }

  private play(key: string, opts: { volume?: number; rate?: number }): void {
    if (this.quiet || !this.audio) return;
    this.audio.play(key, opts);
  }

  /* ──────────────────────────────────────────────────────────────
     Viewport
     ────────────────────────────────────────────────────────────── */
  private readViewport(): void {
    if (typeof window === 'undefined') return;
    this.vw = window.innerWidth;
    this.vh = window.innerHeight;
    const m = gridMetrics(this.vw, this.vh);
    this.edge = m.edge;
    this.edgeB = m.edgeB;
    this.guard = m.guard;
    this.u = m.u;
  }

  /** Projection of the anchors in the showdown rest pose (the reference of the CSS top). */
  private computeRest(): void {
    if (this.vw <= 0 || this.vh <= 0) return;
    poseProjection('showdown', this.vw / this.vh, this.restCam);
    for (const p of SIDES) {
      this.v.copy(this.anchors[p]).project(this.restCam);
      this.rest[p].set((this.v.x * 0.5 + 0.5) * this.vw, (-this.v.y * 0.5 + 0.5) * this.vh);
    }
  }

  private readonly onResize = (): void => {
    if (this.resizeRaf) return;
    this.resizeRaf = requestAnimationFrame(() => {
      this.resizeRaf = 0;
      this.readViewport();
      this.computeRest();
      if (!this.visible) return;
      this.fitNames();
      this.measure();
      this.reposition();
    });
  };
}

/* ──────────────────────────────────────────────────────────────
   DOM (built once)
   ────────────────────────────────────────────────────────────── */
function buildPlate(p: PlayerId): Plate {
  const num = h('div', { class: 'va-duel__num va-t-num-xl', dataset: { num: true } }, '0');
  const chipEls = PARTS.map(([part]) =>
    h('span', { class: 'va-duel__chip va-gone', dataset: { part } }, ''),
  );
  const nameEl = h('span', { class: 'va-duel__name' }, '');
  const glyph = g(sideGlyph(p));
  glyph.classList.add('va-duel__seal');
  // P1: ■ before the name; P2: ● after it (mirrored, §6)
  const idEl = h('div', { class: 'va-duel__id' }, p === 0 ? [glyph, nameEl] : [nameEl, glyph]);
  const el = h(
    'div',
    {
      class: 'va-duel va-panel va-plate-bg va-hidden',
      dataset: { side: p, mode: 'round' },
      inert: true,
      'aria-hidden': 'true',
    },
    num,
    h('div', { class: 'va-duel__parts' }, chipEls),
    idEl,
  );
  const chips = {} as Record<DuelPart, Chip>;
  PARTS.forEach(([part], i) => {
    const c = chipEls[i]!;
    chips[part] = { set: text(c), gone: flag(c, 'va-gone'), on: flag(c, 'is-on'), neg: flag(c, 'is-neg') };
  });
  let mode = 'round';
  return {
    el,
    nameEl,
    idEl,
    setNum: text(num),
    setName: text(nameEl),
    setMode: (v) => {
      if (v === mode) return;
      mode = v;
      el.dataset.mode = v;
    },
    win: flag(el, 'is-win'),
    lose: flag(el, 'is-lose'),
    wrap: flag(el, 'is-wrap'),
    measuring: flag(el, 'is-measure'),
    chips,
    w: 0,
    h: 0,
    top: 0,
    x: 0,
    dy: 0,
    written: false,
  };
}
