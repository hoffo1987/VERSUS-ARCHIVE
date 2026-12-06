import { AUDIT, CALM, DUR_MS, EASE, auditRegistry } from './motion';

/**
 * DOM primitives of the HUD (docs/UI-DESIGN.md §7.5, §8.3, §10): build once with `h()`, then update in parts
 * with setters that write only on change; show / hide with `inert`; FLIP with WAAPI; parse the director's toast
 * HTML without ever turning a string into markup; arm Enter / Space on buttons.
 * Nothing here uses innerHTML on a live node.
 */

/* ──────────────────────────────────────────────────────────────
   h(): typed element builder
   ────────────────────────────────────────────────────────────── */
/** A child of `h()`: nodes, text (strings, numbers), nested lists; `null` / `undefined` / booleans are skipped. */
export type HChild = Node | string | number | boolean | null | undefined | readonly HChild[];

type Listeners = { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void };

/**
 * Attributes of `h()`.
 * - `class`: a string or a list (falsy entries dropped);
 * - `dataset`: `data-*` values (`true` → empty attribute, `false` / `null` → omitted);
 * - `style`: declarations by property name (camelCase or kebab) or custom property (`--x`), or a cssText string;
 * - `on`: event listeners;
 * - DOM properties (`value`, `checked`, `disabled`, `inert`, `hidden`, `tabIndex`, …) are assigned as properties;
 * - `aria-*` take `String(value)` (so `false` → "false");
 * - anything else is an attribute: `true` → "", `false` / `null` / `undefined` → omitted.
 */
export interface HAttrs {
  class?: string | readonly (string | false | null | undefined)[];
  dataset?: Record<string, string | number | boolean | null | undefined>;
  style?: string | Record<string, string | number | null | undefined>;
  on?: Listeners;
  [name: string]: unknown;
}

/** Keys assigned as DOM properties rather than attributes. */
const PROP_KEYS = new Set([
  'value',
  'checked',
  'disabled',
  'inert',
  'hidden',
  'tabIndex',
  'indeterminate',
  'selected',
  'readOnly',
  'multiple',
  'defaultValue',
  'defaultChecked',
]);
/** Keys that would turn a string into markup: refused. */
const MARKUP_KEYS = new Set(['innerHTML', 'outerHTML', 'srcdoc', 'textContent', 'innerText']);

const kebab = (k: string): string => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));

function applyAttrs(el: HTMLElement, attrs: HAttrs): void {
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined) continue;
    switch (key) {
      case 'class':
      case 'className': {
        const v = val as HAttrs['class'];
        el.className = typeof v === 'string' ? v : (v ?? []).filter(Boolean).join(' ');
        break;
      }
      case 'dataset':
        for (const [k, d] of Object.entries(val as NonNullable<HAttrs['dataset']>)) {
          if (d === null || d === undefined || d === false) continue;
          el.dataset[k] = d === true ? '' : String(d);
        }
        break;
      case 'style':
        if (typeof val === 'string') el.style.cssText = val;
        else
          for (const [k, s] of Object.entries(val as Record<string, string | number | null | undefined>)) {
            if (s === null || s === undefined || s === '') continue;
            el.style.setProperty(kebab(k), String(s));
          }
        break;
      case 'on':
        for (const [type, fn] of Object.entries(val as Record<string, EventListener>)) if (fn) el.addEventListener(type, fn);
        break;
      default:
        if (MARKUP_KEYS.has(key)) {
          console.error(`[hud] h(): "${key}" is not allowed (use children)`);
          break;
        }
        if (PROP_KEYS.has(key)) (el as unknown as Record<string, unknown>)[key] = val;
        else if (key.startsWith('aria-')) {
          if (val !== null) el.setAttribute(key, String(val));
        } else if (val === null || val === false) continue;
        else el.setAttribute(key, val === true ? '' : String(val));
    }
  }
}

/** Append `children` (flattened; text becomes Text nodes, never markup). */
export function append(parent: Node, ...children: HChild[]): void {
  for (const c of children) {
    if (c === null || c === undefined || typeof c === 'boolean') continue;
    if (Array.isArray(c)) append(parent, ...(c as readonly HChild[]));
    else if (c instanceof Node) parent.appendChild(c);
    else parent.appendChild(document.createTextNode(String(c)));
  }
}

/** Create an element with attributes, properties, classes, listeners and children. Never uses innerHTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: HAttrs | null,
  ...children: HChild[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) applyAttrs(el, attrs);
  append(el, ...children);
  return el;
}

/* ──────────────────────────────────────────────────────────────
   Setters that write only on change (§7.5)
   ────────────────────────────────────────────────────────────── */
/**
 * Text setter for `el`: writes only when the value changes, and edits the existing Text node in place
 * (a characterData mutation, not a childList one: G11 wants 0 childList at steady state).
 */
export function text(el: Node): (v: string | number | null | undefined) => void {
  let cur = el.textContent ?? '';
  return (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    if (s === cur) return;
    cur = s;
    const f = el.firstChild;
    if (f && f === el.lastChild && f.nodeType === Node.TEXT_NODE) (f as Text).data = s;
    else el.textContent = s;
  };
}

/** Class toggle for `el`: toggles `cls` only when the state changes. */
export function flag(el: Element, cls: string): (on: boolean) => void {
  let cur = el.classList.contains(cls);
  return (on) => {
    if (on === cur) return;
    cur = on;
    el.classList.toggle(cls, on);
  };
}

const varCache = new WeakMap<Element, Map<string, string>>();

/** Set the custom property `name` (e.g. `--v`) on `el` only when its value changes; `null` / '' removes it. */
export function setVar(el: HTMLElement, name: string, value: string | number | null | undefined): void {
  let m = varCache.get(el);
  if (!m) varCache.set(el, (m = new Map()));
  const s = value === null || value === undefined ? '' : String(value);
  const cur = m.get(name) ?? el.style.getPropertyValue(name).trim();
  m.set(name, s);
  if (cur === s) return;
  if (s === '') el.style.removeProperty(name);
  else el.style.setProperty(name, s);
}

/**
 * Attribute setter for `el`: writes only on change. `null` / `undefined` / `false` remove it, `true` writes "";
 * on `aria-*` a boolean is written as "true" / "false".
 */
export function attr(el: Element, name: string): (v: string | number | boolean | null | undefined) => void {
  let cur: string | null = el.getAttribute(name);
  const aria = name.startsWith('aria-');
  return (v) => {
    const next =
      v === null || v === undefined
        ? null
        : typeof v === 'boolean'
          ? aria
            ? String(v)
            : v
              ? ''
              : null
          : String(v);
    if (next === cur) return;
    cur = next;
    if (next === null) el.removeAttribute(name);
    else el.setAttribute(name, next);
  };
}

/**
 * Show or hide a panel (only on change): `.va-hidden` + `inert` + `aria-hidden`. Hiding first blurs a focus
 * inside it (Space / Enter must never click an invisible button). `instant` skips the CSS fade for this switch.
 */
export function show(el: HTMLElement, on: boolean, instant = false): void {
  const hidden = el.classList.contains('va-hidden');
  if (hidden === !on && el.inert === !on) return;
  if (!on) {
    const a = document.activeElement;
    if (a instanceof HTMLElement && a !== el.ownerDocument.body && el.contains(a)) a.blur();
  }
  if (instant) {
    el.classList.add('va-instant');
    // two frames: the new state is styled without a transition, then transitions come back
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('va-instant')));
  }
  el.classList.toggle('va-hidden', !on);
  el.inert = !on;
  if (on) el.removeAttribute('aria-hidden');
  else el.setAttribute('aria-hidden', 'true');
}

/* ──────────────────────────────────────────────────────────────
   FLIP (§7.5)
   ────────────────────────────────────────────────────────────── */
/** A screen rectangle (DOMRect or any object with the same fields). */
export interface BoxLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** `id` of the WAAPI animations started by flip() / flipTo(). */
export const FLIP_ID = 'va-flip';

/** Cancel the FLIP animations running on `el` (it snaps to its layout position). */
export function cancelFlips(el: Element): void {
  for (const a of el.getAnimations()) if (a.id === FLIP_ID) a.cancel();
}

export interface FlipOptions {
  /** ms (default DUR_MS.panel) */
  duration?: number;
  /** CSS easing (default EASE.move) */
  easing?: string;
  /** also animate the size change (default true); false = translation only */
  scale?: boolean;
}

const centre = (r: BoxLike): [number, number] => [r.left + r.width / 2, r.top + r.height / 2];

/**
 * FLIP with WAAPI: measure `nodes`, run `mutate()`, measure again, then play the inverse transform back to the
 * new layout over DUR.panel with EASE.move. Interruptible: the first measure includes a running FLIP, so a new
 * one starts from where the node visibly is. Under CALM the mutation happens and nothing animates.
 * The inverse transform is composited onto the node's own CSS transform (`composite: 'add'`) around the
 * default (centre) transform origin. Resolves when every animation has ended (finished or cancelled).
 */
export function flip(nodes: Iterable<HTMLElement>, mutate: () => void, opts: FlipOptions = {}): Promise<void> {
  const list = [...nodes];
  if (CALM || !list.length) {
    for (const el of list) cancelFlips(el);
    mutate();
    return Promise.resolve();
  }
  const first = list.map((el) => el.getBoundingClientRect());
  for (const el of list) cancelFlips(el);
  mutate();
  const duration = opts.duration ?? DUR_MS.panel;
  const easing = opts.easing ?? EASE.move;
  const runs: Promise<unknown>[] = [];
  list.forEach((el, i) => {
    if (!el.isConnected) return;
    const f = first[i]!;
    const l = el.getBoundingClientRect();
    if (!f.width || !f.height || !l.width || !l.height) return;
    const [fx, fy] = centre(f);
    const [lx, ly] = centre(l);
    const dx = fx - lx;
    const dy = fy - ly;
    const sx = opts.scale === false ? 1 : f.width / l.width;
    const sy = opts.scale === false ? 1 : f.height / l.height;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) return;
    const a = el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transform: 'translate(0px, 0px) scale(1, 1)' }],
      { duration, easing, composite: 'add', id: FLIP_ID },
    );
    runs.push(a.finished.catch(() => undefined));
  });
  return Promise.all(runs).then(() => undefined);
}

export interface FlipToOptions {
  /** ms (default DUR_MS.panel) */
  duration?: number;
  /** CSS easing (default EASE.move) */
  easing?: string;
  /** fade out over the last 40% of the move (default true) */
  fade?: boolean;
  /**
   * At the end, hide `el` without a fade (`show(el, false, true)`) and drop the animation (default true).
   * With `false` the final frame is held (fill forwards) until `cancelFlips(el)`.
   */
  hide?: boolean;
  /** keep the aspect ratio (uniform scale = the smaller factor), default false */
  uniform?: boolean;
}

/**
 * Visual FLIP (§7.5.1, Targa → seat, modifier → chip, FINAL SWAP → rail label): animate `el` from where it is
 * onto `target` (translate + scale), no node changes parent. Resolves at the end, also when the animation is
 * finished early (`finishAll(el)` = the Targa's `finish()`) or cancelled. Under CALM it ends at once.
 */
export function flipTo(el: HTMLElement, target: BoxLike, opts: FlipToOptions = {}): Promise<void> {
  const hide = opts.hide !== false;
  const r = el.getBoundingClientRect();
  cancelFlips(el);
  if (CALM || !r.width || !r.height || !target.width || !target.height || !el.isConnected) {
    if (hide) show(el, false, true);
    return Promise.resolve();
  }
  const [rx, ry] = centre(r);
  const [tx, ty] = centre(target);
  let sx = target.width / r.width;
  let sy = target.height / r.height;
  if (opts.uniform) sx = sy = Math.min(sx, sy);
  const timing: KeyframeAnimationOptions = {
    duration: opts.duration ?? DUR_MS.panel,
    easing: opts.easing ?? EASE.move,
    fill: 'forwards',
    id: FLIP_ID,
  };
  const move = el.animate(
    [{ transform: 'translate(0px, 0px) scale(1, 1)' }, { transform: `translate(${tx - rx}px, ${ty - ry}px) scale(${sx}, ${sy})` }],
    { ...timing, composite: 'add' },
  );
  const fade =
    opts.fade === false
      ? null
      : el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { ...timing, easing: 'linear' });
  return new Promise<void>((resolve) => {
    let settled = false;
    const end = (finished: boolean): void => {
      if (settled) return;
      settled = true;
      if (finished) fade?.finish();
      else fade?.cancel();
      if (hide) {
        show(el, false, true);
        move.cancel();
        fade?.cancel();
      }
      resolve();
    };
    move.addEventListener('finish', () => end(true), { once: true });
    move.addEventListener('cancel', () => end(false), { once: true });
  });
}

/* ──────────────────────────────────────────────────────────────
   Toasts from the director (§7.5)
   ────────────────────────────────────────────────────────────── */
/** Elements whose text is never shown (it is not prose). */
const SKIP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'object', 'svg', 'math']);

/**
 * The director's toast HTML (it contains `<b>`) as safe nodes: parsed in an inert `<template>` (no script runs,
 * nothing loads), then only Text nodes are copied; `<b>` / `<strong>` become `<strong>`, `<br>` a space,
 * every other element is flattened to its text. No attribute survives (no colour: never text in a player colour).
 */
export function parseToast(html: string): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = html; // inert template content, never attached: the only parse, then text is copied out
  const out = document.createDocumentFragment();
  const walk = (from: Node, to: Node): void => {
    for (const n of Array.from(from.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE) {
        const s = n.textContent ?? '';
        if (s) to.appendChild(document.createTextNode(s));
      } else if (n.nodeType === Node.ELEMENT_NODE) {
        const tag = (n as Element).localName;
        if (SKIP_TAGS.has(tag)) continue;
        if (tag === 'b' || tag === 'strong') {
          const s = document.createElement('strong');
          walk(n, s);
          to.appendChild(s);
        } else if (tag === 'br') to.appendChild(document.createTextNode(' '));
        else walk(n, to);
      }
    }
  };
  walk(tpl.content, out);
  return out;
}

/* ──────────────────────────────────────────────────────────────
   Armed Enter / Space (§8.3)
   ────────────────────────────────────────────────────────────── */
export interface ArmOptions {
  /** Armed from creation (default false: call `arm()` when the element becomes active). */
  armed?: boolean;
  /** `stopPropagation()` on Enter / Space keydown and keyup that start on the element (default false). */
  stopKeys?: boolean;
  /** `blur()` after a pointer click (default true): "click, click, Enter" must not repeat the last action. */
  blurOnPointer?: boolean;
}

export interface ArmedPress {
  /** The element becomes active now: only key presses that START after this instant can activate it. */
  arm(): void;
  /** Inactive: Enter / Space never activate it (pointer clicks still do). */
  disarm(): void;
  readonly armed: boolean;
  /** Remove the listeners. */
  dispose(): void;
}

const isSpace = (k: string): boolean => k === ' ' || k === 'Spacebar';

/**
 * Press handling for an HUD button with the arming rules of §8.3:
 * - Enter / Space activate it only if the keydown started on it after it became active (`arm()`), and is not
 *   an auto-repeat (`e.repeat`); otherwise the native activation is cancelled (`preventDefault` on keydown,
 *   and on the keyup for Space, which buttons activate on keyup);
 * - a pointer click always activates it, then the button blurs (unless `blurOnPointer: false`);
 * - `cb` runs on the resulting `click`, with `via` telling which path it came from.
 */
export function armedPress(
  el: HTMLElement,
  cb: (e: MouseEvent, via: 'pointer' | 'key') => void,
  opts: ArmOptions = {},
): ArmedPress {
  let active = opts.armed ?? false;
  let since = active ? performance.now() : Number.POSITIVE_INFINITY;
  let spaceArmed = false;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.target !== el || (e.key !== 'Enter' && !isSpace(e.key))) return;
    if (opts.stopKeys) e.stopPropagation();
    const ok = active && !e.repeat && e.timeStamp >= since;
    if (isSpace(e.key)) spaceArmed = ok;
    if (!ok) e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.target !== el || (e.key !== 'Enter' && !isSpace(e.key))) return;
    if (opts.stopKeys) e.stopPropagation();
    if (!isSpace(e.key)) return;
    if (!spaceArmed) e.preventDefault();
    spaceArmed = false;
  };
  const onClick = (e: MouseEvent): void => {
    const pt = (e as PointerEvent).pointerType;
    const pointer = typeof pt === 'string' ? pt !== '' : e.detail > 0;
    cb(e, pointer ? 'pointer' : 'key');
    if (pointer && opts.blurOnPointer !== false && document.activeElement === el) el.blur();
  };
  el.addEventListener('keydown', onKeyDown);
  el.addEventListener('keyup', onKeyUp);
  el.addEventListener('click', onClick);
  return {
    arm() {
      active = true;
      since = performance.now();
      spaceArmed = false;
    },
    disarm() {
      active = false;
      spaceArmed = false;
    },
    get armed() {
      return active;
    },
    dispose() {
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('keyup', onKeyUp);
      el.removeEventListener('click', onClick);
    },
  };
}

/* ──────────────────────────────────────────────────────────────
   ?audit: mutation counter (G11)
   ────────────────────────────────────────────────────────────── */
export interface MutationCounts {
  /** childList records (nodes added / removed) */
  childList: number;
  /** attribute records (class, style, aria-*, data-*) */
  attributes: number;
  /** text edits in place */
  characterData: number;
  /** innerHTML / outerHTML / insertAdjacentHTML writes on nodes inside the root (0 outside constructors) */
  innerHTML: number;
}

export interface MutationAudit {
  /** Counts since the last reset (pending observer records included). */
  read(): MutationCounts;
  reset(): void;
  disconnect(): void;
}

let mutationAudit: MutationAudit | null = null;

/**
 * `?audit` only: count the mutations inside `root` (default #hud) with a MutationObserver, plus innerHTML-style
 * writes through a hook on Element.prototype. Published as `window.__VA_HUD_AUDIT.mutations`.
 * Returns `null` without `?audit`; a second call returns the same counter.
 */
export function installMutationAudit(root: HTMLElement | null = document.getElementById('hud')): MutationAudit | null {
  if (!AUDIT || !root) return null;
  if (mutationAudit) return mutationAudit;
  const counts: MutationCounts = { childList: 0, attributes: 0, characterData: 0, innerHTML: 0 };
  const take = (records: MutationRecord[]): void => {
    for (const r of records) counts[r.type]++;
  };
  const mo = new MutationObserver(take);
  mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });

  const hook = (name: 'innerHTML' | 'outerHTML'): void => {
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, name);
    if (!desc?.set || !desc.get) return;
    const set = desc.set;
    Object.defineProperty(Element.prototype, name, {
      ...desc,
      set(this: Element, v: string) {
        if (root.contains(this)) counts.innerHTML++;
        set.call(this, v);
      },
    });
  };
  hook('innerHTML');
  hook('outerHTML');
  const insert = Element.prototype.insertAdjacentHTML;
  Element.prototype.insertAdjacentHTML = function (this: Element, pos: InsertPosition, html: string): void {
    if (root.contains(this)) counts.innerHTML++;
    insert.call(this, pos, html);
  };

  mutationAudit = {
    read() {
      take(mo.takeRecords());
      return { ...counts };
    },
    reset() {
      mo.takeRecords();
      counts.childList = counts.attributes = counts.characterData = counts.innerHTML = 0;
    },
    disconnect() {
      mo.disconnect();
    },
  };
  const reg = auditRegistry();
  if (reg) reg.mutations = mutationAudit;
  return mutationAudit;
}
