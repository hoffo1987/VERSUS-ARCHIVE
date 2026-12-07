import * as THREE from 'three/webgpu';
import { PARALLAX, poseProjection, type PoseName } from '../../engine/CameraRig';
import { OnlineLobby } from '../OnlineLobby';
import { formFactor } from '../../engine/formFactor';
import { armedPress, h, setVar, show, type ArmedPress } from './dom';
import type { HudPhase } from './types';
import { gridMetrics, targetSamples } from './zones';

/* ──────────────────────────────────────────────────────────────
   P0 bounds of a pose (shared with Gallery)
   ────────────────────────────────────────────────────────────── */
/** A screen rectangle in CSS px. */
export interface ScreenBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const PARALLAX_OFFSETS: readonly { x: number; y: number }[] = [
  { x: 0, y: 0 },
  { x: -PARALLAX.x, y: PARALLAX.y },
  { x: PARALLAX.x, y: -PARALLAX.y },
];
const projCam = new THREE.PerspectiveCamera();
const tmpV = new THREE.Vector3();
const boundsCache = new Map<string, ScreenBounds | null>();

/**
 * Screen bounds of the P0 targets of `phase` seen from `pose` at rest (§3.3, §3.4): the same samples and pose
 * projection as the ZoneSolver (`targetSamples` + `poseProjection`), united over the three pointer-parallax
 * extremes, without lens shift, unclipped. Cached per viewport. `null` when nothing projects in front of the camera.
 */
export function p0Bounds(pose: PoseName, phase: HudPhase, vw = innerWidth, vh = innerHeight): ScreenBounds | null {
  const key = `${pose}|${phase}|${vw}x${vh}`;
  const hit = boundsCache.get(key);
  if (hit !== undefined) return hit;
  const samples = targetSamples(pose, phase).filter((s) => s.cls === 'p0');
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (cam: THREE.PerspectiveCamera, pts: readonly THREE.Vector3[], yOnly: boolean): void => {
    for (const p of pts) {
      tmpV.copy(p).applyMatrix4(cam.matrixWorldInverse);
      if (tmpV.z > -cam.near) continue;
      tmpV.applyMatrix4(cam.projectionMatrix);
      const y = ((1 - tmpV.y) / 2) * vh;
      if (y < b.y0) b.y0 = y;
      if (yOnly) continue;
      const x = ((tmpV.x + 1) / 2) * vw;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y > b.y1) b.y1 = y;
    }
  };
  for (const par of PARALLAX_OFFSETS) {
    const cam = poseProjection(pose, vw / Math.max(1, vh), projCam, par);
    for (const s of samples) {
      grow(cam, s.points, false);
      if (s.top) grow(cam, s.top, true);
    }
  }
  const out = b.x1 > b.x0 && b.y1 > b.y0 ? b : null;
  if (boundsCache.size > 32) boundsCache.clear();
  boundsCache.set(key, out);
  return out;
}

/* ──────────────────────────────────────────────────────────────
   Title menu
   ────────────────────────────────────────────────────────────── */
export type TitleMode = 'pvp' | 'cpu';

export interface TitleMenuOptions {
  /** «Due giocatori» (pvp) / «Contro la CPU» (cpu) */
  onStart(mode: TitleMode): void;
  /** «Online con un amico»: the director opens the lobby (`lobby.open()`) */
  onOnline(): void;
  /** «Archivio»: the director opens the gallery */
  onGallery(): void;
  /** UI click SFX, played before the action */
  click?: () => void;
  /** insert the root before this child of the host (Tab order: the title comes before `.va-audio`) */
  before?: Node | null;
}

type ItemKey = TitleMode | 'online' | 'gallery';

/** The 4 entries in plain words (§1 «Titolo»): main words + « · » + what it means. */
const ITEMS: readonly { key: ItemKey; main: string; desc: string }[] = [
  { key: 'pvp', main: 'Due giocatori', desc: 'stesso schermo' },
  { key: 'cpu', main: 'Contro la CPU', desc: 'allenamento' },
  { key: 'online', main: 'Online con un amico', desc: 'codice stanza' },
  { key: 'gallery', main: 'Archivio', desc: 'tutti i personaggi' },
];

/** The keys line of the foot (§1 «Tasti»: the complete list lives here and in the pause sheet). */
const KEYS: readonly (readonly [string, string])[] = [
  ['1–7', 'slot'],
  ['R', 'reroll'],
  ['Invio', 'scambia'],
  ['P', 'passa'],
  ['S', 'squadra'],
  ['Spazio', 'salta'],
  ['M', 'audio'],
  ['Esc', 'menu'],
];

/** One sentence of rules, true with every modifier (§1 «Titolo»). */
const RULES = 'Pescate a turno 7 personaggi, uno per categoria. Nello scontro si gioca categoria per categoria: vince chi fa più punti.';

/** Floor of the column width (px): narrower, every menu entry would wrap. */
const COL_MIN = 280;
/** Composition column: ≤ 44% of the 16:9 frame (§2 zone L, §6 point 3). */
const COL_FRACTION = 0.44;
/** Slack on the measured brand ratio (side bearings, sub-pixel rounding). */
const BRAND_SLACK = 1.02;

const noop = (): void => {};

/**
 * Title (docs/UI-DESIGN.md §1 «Titolo», §2 zone L, §6 point 3, §10): `.va-title`, an unmeasured column on the left
 * of the frame that holds three measured panels, siblings, each on its own graphite plate:
 * - `.va-title__brand`: «VERSUS // ARCHIVE» in Syne 800 at `--t-brand` (fitted to the column with the ratio of the
 *   longest line measured after the fonts load) inside an `<h1>` named «Versus Archive», plus the one-sentence rules;
 * - `.va-title__menu`: the 4 entries (`[data-mode=pvp|cpu]`, `[data-online]`, `[data-gallery]`), armed buttons;
 * - `.va-title__foot`: the keys line.
 * The online lobby (`.va-lobby`) is created here, in the menu's grid area: while it is open the menu hides, the
 * rules hide and the brand drops to 60%.
 * The column is ≤ 44% of the frame AND stops `--guard` short of the projected title slab, so the brand never sits
 * on the lit table (at 1280×720 the slab starts at x 553, before 44% = 563).
 */
export class TitleMenu {
  /** `.va-title` (not measured: the plates inside are). */
  readonly root: HTMLElement;
  /** The online lobby, hosted in the title (HUDController exposes it as `hud.lobby`). */
  readonly lobby: OnlineLobby;
  /** How the last entry was activated: the facade can focus the gallery's search after a keyboard activation. */
  lastVia: 'pointer' | 'key' | null = null;

  private readonly brand: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly word: HTMLElement;
  private readonly lines: HTMLElement[];
  private readonly items: Record<ItemKey, HTMLButtonElement>;
  private readonly presses: ArmedPress[] = [];
  private readonly click: () => void;
  private raf = 0;
  private colRight = 0;
  private readonly onResize = (): void => {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.layout();
    });
  };

  constructor(host: HTMLElement, opts: TitleMenuOptions) {
    this.click = opts.click ?? noop;

    /* ── brand ── */
    this.lines = [
      h('span', { class: 'va-title__line' }, 'VERSUS'),
      h('span', { class: 'va-title__line' }, h('span', { class: 'va-title__slash' }, '//'), ' ARCHIVE'),
    ];
    this.word = h('span', { class: 'va-title__word va-t-brand', 'aria-hidden': 'true' }, this.lines);
    this.brand = h(
      'div',
      { class: 'va-title__brand va-panel va-plate-bg' },
      h('h1', { class: 'va-title__h1' }, h('span', { class: 'va-sr' }, 'Versus Archive'), this.word),
      h('p', { class: 'va-title__rules va-t-body' }, RULES),
    );

    /* ── menu ── */
    const actions: Record<ItemKey, () => void> = {
      pvp: () => opts.onStart('pvp'),
      cpu: () => opts.onStart('cpu'),
      online: () => opts.onOnline(),
      gallery: () => opts.onGallery(),
    };
    const items = {} as Record<ItemKey, HTMLButtonElement>;
    ITEMS.forEach((it, i) => {
      const data = it.key === 'pvp' || it.key === 'cpu' ? { mode: it.key } : { [it.key]: true };
      const btn = h(
        'button',
        { type: 'button', class: 'va-title__item', dataset: data },
        h('span', { class: 'va-title__num va-t-label', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
        h(
          'span',
          { class: 'va-title__label' },
          h('span', { class: 'va-title__main va-t-menu' }, it.main),
          ' ',
          h('span', { class: 'va-title__desc va-t-word' }, `· ${it.desc}`),
        ),
      );
      items[it.key] = btn;
      this.presses.push(
        armedPress(
          btn,
          (_e, via) => {
            this.lastVia = via;
            this.lobby.noteVia(via);
            this.click();
            actions[it.key]();
          },
          { armed: true },
        ),
      );
    });
    this.items = items;
    this.menu = h(
      'nav',
      { class: 'va-title__menu va-panel va-plate-bg va-fade', dataset: { interactive: true }, 'aria-label': 'Menu principale' },
      ITEMS.map((it) => items[it.key]),
    );

    /* ── foot ── */
    this.foot = h(
      'div',
      { class: 'va-title__foot va-panel va-plate-bg' },
      h(
        'ul',
        { class: 'va-title__keys', 'aria-label': 'Tasti' },
        KEYS.map(([k, w]) => h('li', { class: 'va-title__key' }, h('kbd', null, k), ' ', h('span', { class: 'va-title__keyword va-t-label' }, w))),
      ),
    );

    this.root = h('div', { class: 'va-title va-fade' }, this.brand, this.menu, this.foot);
    const before = opts.before && opts.before.parentNode === host ? opts.before : null;
    host.insertBefore(this.root, before);

    // the lobby goes right after the menu, in the same grid area
    this.lobby = new OnlineLobby(this.root, this.click, { onOpenChange: (open, hadFocus) => this.lobbyChanged(open, hadFocus) });

    this.layout();
    addEventListener('resize', this.onResize);
    void document.fonts?.ready.then(() => this.measureBrand());
  }

  /** Right edge of the title column in px (the ticker sits right of it on the title, §1 «Titolo»). */
  get columnRight(): number {
    return this.colRight;
  }

  /** The title is on screen. */
  get visible(): boolean {
    return !this.root.classList.contains('va-hidden');
  }

  /** Show the title with its menu (closes the lobby). No focus is moved. */
  show(): void {
    this.lobby.close();
    show(this.menu, true);
    this.layout();
    show(this.root, true);
    this.arm();
  }

  /** Hide the title; `instant` skips the fade (the facade's construction: the title waits for `showTitle`). */
  hide(instant = false): void {
    show(this.root, false, instant);
    for (const p of this.presses) p.disarm();
  }

  /** Recompute the column (viewport change); also runs on window resize. */
  layout(): void {
    const vw = innerWidth;
    const vh = innerHeight;
    const m = gridMetrics(vw, vh);
    const left = m.frameX + m.edge;
    let right = m.frameX + COL_FRACTION * m.frameW;
    const slab = p0Bounds('title', 'title', vw, vh);
    if (slab) right = Math.min(right, slab.x0 - m.guard);
    // phone portrait: the column is the full width (brand on top, menu at the bottom, the slab between them)
    if (formFactor() === 'phone-portrait') right = vw - m.edge;
    const w = Math.max(COL_MIN, right - left);
    this.colRight = left + w;
    setVar(this.root, '--title-col-w', `${w.toFixed(1)}px`);
  }

  dispose(): void {
    removeEventListener('resize', this.onResize);
    if (this.raf) cancelAnimationFrame(this.raf);
    for (const p of this.presses) p.dispose();
    this.root.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Internals
     ────────────────────────────────────────────────────────────── */
  /** Menu entries accept Enter / Space only from key presses that start now (§8.3). */
  private arm(): void {
    for (const p of this.presses) p.arm();
  }

  private lobbyChanged(open: boolean, hadFocus: boolean): void {
    show(this.menu, !open);
    if (open) {
      for (const p of this.presses) p.disarm();
      return;
    }
    if (!this.visible) return;
    this.arm();
    // «← menu» by keyboard: the focus goes back to the entry that opened the lobby
    if (hadFocus) this.items.online.focus({ preventScroll: true });
  }

  /**
   * `--brand-ratio` = widest brand line ÷ its font size (× slack), measured once the fonts are loaded:
   * `--t-brand` = min(14.4u, column ÷ ratio) then fits «// ARCHIVE» to the column exactly (§5).
   */
  private measureBrand(): void {
    const fs = Number.parseFloat(getComputedStyle(this.word).fontSize);
    let wmax = 0;
    for (const l of this.lines) wmax = Math.max(wmax, l.getBoundingClientRect().width);
    if (!(fs > 0) || !(wmax > 0)) return;
    setVar(this.root, '--brand-ratio', ((wmax / fs) * BRAND_SLACK).toFixed(3));
  }
}
