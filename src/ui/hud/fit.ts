/**
 * Name fitting — one rule for every name the HUD prints (gallery, dock, tiles, duel, stamps, victory, inspect…).
 *
 * A name must stay whole and inside its box, and still read as type, not as a squeezed label. The fitter tries,
 * in this order, and keeps the first layout that fits:
 *   1. one line, the CSS size reduced down to a readable minimum (`min` of the CSS size, never below `minPx`);
 *   2. two balanced lines, broken only between words (or after a hyphen), at the largest size that fits
 *      (`lines: 2`, floor `min2`);
 *   3. a light horizontal compression of the smallest of those layouts, at most `squeeze` (default 0.88 = 12 %);
 *   4. the character's short form (`short`), through the same three steps;
 *   5. only for strings beyond the lint limits: the tightest layout, compressed as much as needed. The text is
 *      never cut and never leaves its box.
 *
 * It measures with real layout (a hidden probe that copies the element's computed font: family, weight,
 * width axis, letter-spacing, text-transform), so the variable Archivo width axis and the Syne display cut are
 * both exact. Measurements are batched (one write pass, one read pass), so fitting hundreds of gallery thumbs costs
 * a couple of layouts, not hundreds. A ResizeObserver refits on resize, and fits on first show any element that
 * was hidden when its text was set; fitting also re-runs when a webfont finishes loading.
 *
 * The element must have a width that does not depend on its own text once it overflows (a block, a flex item with
 * `min-width: 0`, or a shrink-to-fit box with a `max-width`): the fitter reads that width as the room available.
 */

export interface FitSpec {
  /** smallest size for one line, as a fraction of the CSS font-size (default 0.8) */
  min?: number;
  /** absolute floor in px for any layout (default 9) */
  minPx?: number;
  /** allow a second line (default 1 line) */
  lines?: 1 | 2;
  /** smallest size for two lines, fraction of the CSS size (default: `min`) */
  min2?: number;
  /** largest size for two lines, fraction of the CSS size (default 1) */
  max2?: number;
  /** strongest horizontal compression allowed before falling back to `short` (default 0.88) */
  squeeze?: number;
  /** the character's short form: last resort when the full name cannot fit within the rules above */
  short?: string | null;
}

interface FitState {
  /** the text the caller asked for */
  src: string;
  spec: FitSpec;
  /** what the fitter wrote (to tell a foreign `textContent` write from its own) */
  out: string;
  /** content width the current layout was fitted to (-1: never fitted) */
  w: number;
}

interface Layout {
  lines: string[];
  scale: number;
  sx: number;
}

interface Item {
  el: HTMLElement;
  st: FitState;
  base: number;
  avail: number;
  pads: number;
  font: Record<string, string>;
  texts: string[];
  widths: number[];
  layout: Layout | null;
}

const states = new WeakMap<HTMLElement, FitState>();
let batch: Set<HTMLElement> | null = null;
let ro: ResizeObserver | null = null;
let probeRoot: HTMLDivElement | null = null;
let fontHook = false;

const FONT_PROPS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontStretch',
  'fontVariant',
  'fontFeatureSettings',
  'fontVariationSettings',
  'fontKerning',
  'fontOpticalSizing',
  'letterSpacing',
  'wordSpacing',
  'textTransform',
] as const;

/** Print `text` in `el`, fitted to the element's width (see the module comment for the order of the rules). */
export function fitText(el: HTMLElement, text: string, spec: FitSpec = {}): void {
  if (batch) {
    prepareText(el, text, spec);
    batch.add(el);
    return;
  }
  const prev = states.get(el);
  if (prev && prev.src === text && sameSpec(prev.spec, spec) && prev.w >= 0 && el.isConnected) {
    // same text, same rules: refit only if the room changed (cheap read)
    const st = prev;
    if (Math.abs(contentWidth(el) - st.w) < 0.5) return;
  }
  prepareText(el, text, spec);
  if (el.isConnected) run([el]);
}

/** Fit the synchronous writes of several components in one layout, before returning.
 * A label changed later by an animation still fits immediately in its own callback. */
export function batchFits(write: () => void): void {
  if (batch) return write();
  const pending = new Set<HTMLElement>();
  batch = pending;
  try {
    write();
  } finally {
    batch = null;
    if (pending.size) run([...pending]);
  }
}

/** Stage a group of labels for fitPending. For labels known to be display:none, write the
 * natural text now and let the existing ResizeObserver fit it when it becomes visible. */
export function prepareText(el: HTMLElement, text: string, spec: FitSpec, hidden = false): void {
  const first = !states.has(el);
  states.set(el, { src: text, spec, out: hidden ? text : '', w: hidden ? 0 : -1 });
  el.classList.add('va-fit');
  if (hidden) reset(el, text);
  if (first) watch(el);
}

/**
 * Refit an element already handed to `fitText`, e.g. after its container changed. If something else wrote a new
 * text into it meanwhile, that text becomes the source.
 */
export function refit(el: HTMLElement): void {
  const st = states.get(el);
  if (!st) return;
  if ((el.textContent ?? '') !== st.out) st.src = el.textContent ?? '';
  st.w = -1;
  run([el]);
}

/** Refit every fitted element under `root` (default: the whole document). */
export function refitAll(root: ParentNode = document): void {
  const els = [...root.querySelectorAll<HTMLElement>('.va-fit')].filter((el) => states.has(el));
  for (const el of els) {
    const st = states.get(el)!;
    if ((el.textContent ?? '') !== st.out) st.src = el.textContent ?? '';
    st.w = -1;
  }
  run(els);
}

function sameSpec(a: FitSpec, b: FitSpec): boolean {
  return (
    a.min === b.min &&
    a.minPx === b.minPx &&
    a.lines === b.lines &&
    a.min2 === b.min2 &&
    a.max2 === b.max2 &&
    a.squeeze === b.squeeze &&
    (a.short ?? null) === (b.short ?? null)
  );
}

function contentWidth(el: HTMLElement): number {
  return innerWidth(el, getComputedStyle(el));
}

function watch(el: HTMLElement): void {
  if (!ro && typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver((entries) => {
      const due: HTMLElement[] = [];
      for (const e of entries) {
        const el = e.target as HTMLElement;
        const st = states.get(el);
        if (!st) continue;
        const w = e.contentRect.width;
        if (w <= 0) continue; // hidden: fitted when shown
        if (Math.abs(w - st.w) >= 0.5) due.push(el);
      }
      // refit on the next frame, not inside the observer: changing the font size here would resize the observed
      // boxes again within the same frame and trip «ResizeObserver loop completed with undelivered notifications»
      if (due.length) requestAnimationFrame(() => run(due.filter((el) => el.isConnected)));
    });
  }
  ro?.observe(el);
  if (!fontHook && typeof document !== 'undefined' && document.fonts) {
    fontHook = true;
    // a webfont that lands after a fit changes every width: refit once it is in
    document.fonts.addEventListener('loadingdone', () => refitAll());
  }
}

function probe(): HTMLDivElement {
  if (probeRoot?.isConnected) return probeRoot;
  probeRoot = document.createElement('div');
  probeRoot.setAttribute('aria-hidden', 'true');
  probeRoot.className = 'va-fit-probe';
  Object.assign(probeRoot.style, {
    position: 'fixed',
    left: '-20000px',
    top: '0',
    width: '0',
    height: '0',
    overflow: 'hidden',
    visibility: 'hidden',
    pointerEvents: 'none',
    contain: 'layout style size',
  });
  document.body.appendChild(probeRoot);
  return probeRoot;
}

/** reset the element to its natural state: the full text on one line, at the CSS size */
function reset(el: HTMLElement, text: string): void {
  el.style.removeProperty('font-size');
  // measured on one line whatever the CSS says: wrapping is the fitter's call, at word boundaries only
  el.style.whiteSpace = 'nowrap';
  el.style.removeProperty('text-overflow');
  el.classList.remove('is-fit2', 'is-fitsx');
  if (el.firstChild && el.firstChild === el.lastChild && el.firstChild.nodeType === Node.TEXT_NODE) {
    if ((el.firstChild as Text).data !== text) (el.firstChild as Text).data = text;
  } else {
    el.textContent = text;
  }
}

/** places where a name may go to a second line: between words, or right after a hyphen */
function breaks(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 1; i < text.length - 1; i++) {
    const ch = text[i]!;
    if (ch === ' ') {
      const a = text.slice(0, i).trimEnd();
      const b = text.slice(i + 1).trimStart();
      if (a && b) out.push([a, b]);
    } else if ((ch === '-' || ch === '‐') && text[i - 1] !== ' ' && text[i + 1] !== ' ') {
      out.push([text.slice(0, i + 1), text.slice(i + 1)]);
    }
  }
  return out;
}

function candidates(src: string, short: string | null | undefined, two: boolean): string[] {
  const list = [src];
  if (two) for (const [a, b] of breaks(src)) list.push(a, b);
  if (short && short !== src) {
    list.push(short);
    if (two) for (const [a, b] of breaks(short)) list.push(a, b);
  }
  return [...new Set(list)];
}

/** the best layout for `text`, or null if none respects the rules (then `loose` gets the tightest one) */
function choose(
  text: string,
  width: (s: string) => number,
  it: Item,
  loose: { best: Layout | null },
): Layout | null {
  const spec = it.st.spec;
  const A = Math.max(1, it.avail - 0.75); // a hair of air: sub-pixel rounding never clips a glyph
  const floor = (spec.minPx ?? 9) / it.base;
  const min1 = Math.min(1, Math.max(spec.min ?? 0.8, floor));
  const squeeze = spec.squeeze ?? 0.88;
  const W = width(text);
  if (W <= 0) return { lines: [text], scale: 1, sx: 1 };
  // 1. one line, smaller
  const s1 = A / W;
  if (s1 >= min1) return { lines: [text], scale: Math.min(1, s1), sx: 1 };
  // 2. two balanced lines
  let two: { lines: string[]; m: number } | null = null;
  if (spec.lines === 2) {
    for (const [a, b] of breaks(text)) {
      const m = Math.max(width(a), width(b));
      if (!two || m < two.m) two = { lines: [a, b], m };
    }
  }
  const min2 = Math.min(1, Math.max(spec.min2 ?? spec.min ?? 0.8, floor));
  if (two) {
    const s2 = Math.min(spec.max2 ?? 1, A / two.m);
    if (s2 >= min2) return { lines: two.lines, scale: s2, sx: 1 };
  }
  // 3. a light compression of the smallest layout
  const one: Layout = { lines: [text], scale: min1, sx: A / (W * min1) };
  const pair: Layout | null = two ? { lines: two.lines, scale: min2, sx: A / (two.m * min2) } : null;
  const best = pair && pair.sx > one.sx ? pair : one;
  if (!loose.best || best.sx > loose.best.sx) loose.best = best;
  if (best.sx >= squeeze) return best;
  return null;
}

function run(els: HTMLElement[]): void {
  if (typeof document === 'undefined') return;
  const items: Item[] = [];
  // A. write: every element back to its natural state
  for (const el of els) {
    const st = states.get(el);
    if (!st || !el.isConnected) continue;
    reset(el, st.src);
    items.push({ el, st, base: 0, avail: 0, pads: 0, font: {}, texts: [], widths: [], layout: null });
  }
  // B. read: room and font (one style + layout pass for the whole batch)
  const over: Item[] = [];
  for (const it of items) {
    const { el, st } = it;
    if (el.getClientRects().length === 0) {
      st.out = st.src;
      st.w = 0; // hidden: the ResizeObserver fits it when it shows
      continue;
    }
    const cs = getComputedStyle(el);
    it.pads = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    it.avail = innerWidth(el, cs);
    it.base = parseFloat(cs.fontSize) || 12;
    st.out = st.src;
    // scrollWidth and clientWidth are rounded: a clear margin is a fit, a tie goes to the (sub-pixel) probe
    if (el.scrollWidth < el.clientWidth) {
      st.w = it.avail;
      continue; // fits as designed
    }
    for (const p of FONT_PROPS) it.font[p] = cs[p];
    it.texts = candidates(st.src, st.spec.short, st.spec.lines === 2);
    over.push(it);
  }
  if (!over.length) return;
  // C. measure every candidate string in the probe (one write pass, one read pass)
  const root = probe();
  const spans: HTMLSpanElement[][] = [];
  const frag = document.createDocumentFragment();
  // Gallery labels share their typeface and many words. Inherit the computed
  // font once per style and measure each distinct candidate once per batch.
  const fonts = new Map<string, { el: HTMLDivElement; texts: Map<string, HTMLSpanElement> }>();
  for (const it of over) {
    const key = Object.values(it.font).join('\n');
    let group = fonts.get(key);
    if (!group) {
      const el = document.createElement('div');
      Object.assign(el.style, it.font);
      el.style.whiteSpace = 'pre';
      frag.appendChild(el);
      group = { el, texts: new Map() };
      fonts.set(key, group);
    }
    const row: HTMLSpanElement[] = [];
    for (const t of it.texts) {
      let s = group.texts.get(t);
      if (!s) {
        s = document.createElement('span');
        s.style.position = 'absolute';
        s.textContent = t;
        group.el.appendChild(s);
        group.texts.set(t, s);
      }
      row.push(s);
    }
    spans.push(row);
  }
  root.replaceChildren(frag);
  const widths = new Map<HTMLSpanElement, number>();
  for (const group of fonts.values()) {
    for (const span of group.texts.values()) widths.set(span, span.getBoundingClientRect().width);
  }
  over.forEach((it, i) => { it.widths = spans[i]!.map((s) => widths.get(s)!); });
  root.replaceChildren();
  // D. decide and write
  for (const it of over) {
    const width = (s: string): number => {
      const k = it.texts.indexOf(s);
      return k >= 0 ? it.widths[k]! : 0;
    };
    const loose = { best: null as Layout | null };
    if (width(it.st.src) <= it.avail + 0.01) {
      // a shrink-to-fit box exactly as wide as its text: nothing to do
      it.layout = null;
      it.st.w = it.avail;
      continue;
    }
    let lay = choose(it.st.src, width, it, loose);
    const short = it.st.spec.short;
    if (!lay && short && short !== it.st.src) lay = choose(short, width, it, loose);
    it.layout = lay ?? loose.best ?? { lines: [it.st.src], scale: 1, sx: 1 };
    apply(it.el, it.st, it.layout, it.base);
  }
  // E. verify with real layout (letter-spacing in px, rounding): one corrective step where needed
  const fix: { it: Item; k: number }[] = [];
  const done = over.filter((it) => it.layout);
  for (const it of done) {
    const { el, layout } = it;
    if (!layout || layout.sx < 1) continue;
    const sw = el.scrollWidth - it.pads;
    const cw = el.clientWidth - it.pads;
    if (sw > cw + 0.5 && sw > 0) fix.push({ it, k: (cw - 1) / sw });
  }
  // Do not re-read each box here: the preceding correction would force a fresh layout.
  for (const { it, k } of fix) {
    const layout = it.layout!;
    const floor = (it.st.spec.minPx ?? 9) / it.base;
    const next = layout.scale * k;
    if (next >= floor * 0.97) layout.scale = next;
    else layout.sx = Math.max(0.5, k);
    apply(it.el, it.st, layout, it.base);
  }
  for (const it of done) it.st.w = innerWidth(it.el, getComputedStyle(it.el));
}

/** the used content width, fractional and unaffected by transforms (clientWidth is rounded) */
function innerWidth(el: HTMLElement, cs: CSSStyleDeclaration): number {
  const w = parseFloat(cs.width);
  if (!Number.isFinite(w)) return el.clientWidth;
  if (cs.boxSizing !== 'border-box') return w;
  return (
    w -
    (parseFloat(cs.paddingLeft) || 0) -
    (parseFloat(cs.paddingRight) || 0) -
    (parseFloat(cs.borderLeftWidth) || 0) -
    (parseFloat(cs.borderRightWidth) || 0)
  );
}

function apply(el: HTMLElement, st: FitState, lay: Layout, base: number): void {
  const text = lay.lines.join('\n');
  st.out = text;
  const size = Math.floor(base * lay.scale * 4) / 4;
  if (lay.scale < 1) el.style.fontSize = `${size}px`;
  else el.style.removeProperty('font-size');
  const two = lay.lines.length > 1;
  el.classList.toggle('is-fit2', two);
  el.style.whiteSpace = two ? 'pre' : 'nowrap';
  if (lay.sx < 1) {
    el.classList.add('is-fitsx');
    el.style.textOverflow = 'clip';
    const inner = document.createElement('span');
    inner.className = 'va-fit__sx';
    inner.style.setProperty('--sx', lay.sx.toFixed(4));
    inner.textContent = text;
    el.replaceChildren(inner);
  } else if (el.firstChild && el.firstChild === el.lastChild && el.firstChild.nodeType === Node.TEXT_NODE) {
    (el.firstChild as Text).data = text;
  } else {
    el.textContent = text;
  }
}

/**
 * Fit the elements under `root` that were hidden when their text was set (a panel shown later in the same call):
 * call it right after unhiding, so the layout is final before anything measures or animates it.
 */
export function fitPending(root: ParentNode): void {
  const els = [...root.querySelectorAll<HTMLElement>('.va-fit')].filter((el) => {
    const st = states.get(el);
    return !!st && st.w <= 0;
  });
  if (els.length) run(els);
}

/** Shared presets: every HUD name of the same kind follows the same rule. */
export const FIT = {
  /** a name in a narrow cell (gallery thumb, category key, team sheet): two lines before getting small */
  cell: { lines: 2, min: 0.92, min2: 0.84, minPx: 10 },
  /** a heading-size name in a column (dock, gallery file, award): two lines, then smaller */
  heading: { lines: 2, min: 0.84, min2: 0.72, minPx: 13 },
  /** a display name with room around it (reveal card, inspect, stamp): shrinks more before wrapping */
  display: { lines: 2, min: 0.72, min2: 0.6, minPx: 15 },
  /** a single-line label (player names, series): smaller, never two lines */
  line: { lines: 1, min: 0.72, minPx: 11 },
} as const satisfies Record<string, FitSpec>;
