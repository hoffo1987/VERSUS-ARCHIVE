import { bioOf, loadBios } from '../../data/bios';
import { h, setText } from './dom';
import { catalogNo } from './vocab';

/**
 * «Fascicolo»: the seal next to a character's name is a button. A click (or Enter/Space) opens a small ivory slip
 * under it with the character's mini description; a second click, Escape, a click elsewhere, a scroll/resize or a
 * new character closes it. The slip lives under `.va-hud` with fixed positioning, so no panel's overflow clips it.
 */
export interface BioTarget {
  id: string;
  name: string;
  series: string;
}

let openSlip: BioSlip | null = null;

class BioSlip {
  readonly el: HTMLDivElement;
  private readonly head: HTMLDivElement;
  private readonly nameEl: HTMLDivElement;
  private readonly textEl: HTMLParagraphElement;
  private anchor: HTMLElement | null = null;
  private readonly onDocDown = (e: PointerEvent): void => {
    const t = e.target as Node | null;
    if (t && (this.el.contains(t) || this.anchor?.contains(t))) return;
    this.close();
  };
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      const a = this.anchor;
      this.close();
      a?.focus();
    }
  };
  private readonly onMove = (): void => this.close();

  constructor() {
    this.head = h('div', 'va-bio__head va-code');
    this.nameEl = h('div', 'va-bio__name');
    this.textEl = h('p', 'va-bio__text');
    this.el = h('div', 'va-bio', { role: 'dialog', 'aria-modal': 'false', id: 'va-bio-slip' }, this.head, this.nameEl, this.textEl);
    // clicks inside the slip must not reach the panels below (skip the reveal, place a slab…)
    for (const ev of ['pointerdown', 'click'] as const) this.el.addEventListener(ev, (e) => e.stopPropagation());
  }

  isOpenOn(anchor: HTMLElement): boolean {
    return this.anchor === anchor && this.el.isConnected;
  }

  open(anchor: HTMLElement, c: BioTarget): void {
    const host = anchor.closest('.va-hud') ?? document.body;
    if (this.anchor && this.anchor !== anchor) this.anchor.setAttribute('aria-expanded', 'false');
    this.anchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    anchor.setAttribute('aria-controls', this.el.id);
    setText(this.head, `FASCICOLO · Nº ${catalogNo(c.id)} · ${c.series.toUpperCase()}`);
    setText(this.nameEl, c.name);
    this.el.setAttribute('aria-label', `Fascicolo di ${c.name}`);
    const known = bioOf(c.id);
    setText(this.textEl, known ?? 'Apertura del fascicolo…');
    this.el.classList.toggle('is-loading', known === undefined);
    if (known === undefined) {
      loadBios()
        .then((all) => {
          if (this.anchor !== anchor) return;
          setText(this.textEl, all[c.id] ?? 'Fascicolo ancora da compilare.');
          this.el.classList.remove('is-loading');
          this.place();
        })
        .catch(() => {
          if (this.anchor !== anchor) return;
          setText(this.textEl, 'Fascicolo non disponibile: riprova tra un attimo.');
          this.el.classList.remove('is-loading');
        });
    }
    if (this.el.parentElement !== host) host.appendChild(this.el);
    this.place();
    if (!this.el.classList.contains('is-open')) {
      this.el.classList.add('is-open');
      document.addEventListener('pointerdown', this.onDocDown, true);
      document.addEventListener('keydown', this.onKey, true);
      window.addEventListener('resize', this.onMove);
      window.addEventListener('wheel', this.onMove, { passive: true });
    }
  }

  /** Under the seal, kept inside the viewport; above it when there is no room below. */
  private place(): void {
    if (!this.anchor) return;
    const r = this.anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(340, vw - 24);
    this.el.style.width = `${w}px`;
    const left = Math.max(12, Math.min(vw - w - 12, r.left + r.width / 2 - w / 2));
    this.el.style.left = `${Math.round(left)}px`;
    const hgt = this.el.offsetHeight || 150;
    const below = r.bottom + 10;
    const top = below + hgt <= vh - 12 ? below : Math.max(12, r.top - 10 - hgt);
    this.el.style.top = `${Math.round(top)}px`;
    this.el.style.setProperty('--tip', `${Math.round(r.left + r.width / 2 - left)}px`);
    this.el.classList.toggle('is-above', top < r.top);
  }

  close(): void {
    if (!this.el.classList.contains('is-open')) return;
    this.el.classList.remove('is-open');
    this.anchor?.setAttribute('aria-expanded', 'false');
    this.anchor = null;
    this.el.remove();
    document.removeEventListener('pointerdown', this.onDocDown, true);
    document.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('resize', this.onMove);
    window.removeEventListener('wheel', this.onMove);
  }
}

function slip(): BioSlip {
  openSlip ??= new BioSlip();
  return openSlip;
}

/** Close the slip if it is open (a panel hides, a new character arrives…). */
export function closeBio(): void {
  openSlip?.close();
}

/**
 * Turns a seal into the «fascicolo» button. `target()` gives the character shown right now (null: nothing to open).
 * `onOpen` lets the owner play its click sound.
 */
export function bioSeal(cls: string, target: () => BioTarget | null, onOpen?: () => void): HTMLButtonElement {
  const btn = h('button', `${cls} va-bioseal`, { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  // the dock reads pointerdown/click on its own surface (skip, place): the seal keeps them to itself
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  });
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const c = target();
    if (!c) return;
    const s = slip();
    if (s.isOpenOn(btn)) {
      s.close();
      return;
    }
    onOpen?.();
    s.open(btn, c);
  });
  // warm the descriptions the first time a seal is hovered or focused
  const warm = (): void => void loadBios().catch(() => undefined);
  btn.addEventListener('pointerenter', warm, { once: true });
  btn.addEventListener('focus', warm, { once: true });
  return btn;
}
