/**
 * Lightweight persistent-DOM helpers: zero innerHTML churn on frequent updates,
 * safe rich-text parsing via <template>, and inert/focus-safe panel visibility.
 */

export type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  attrs?: Record<string, string | number | boolean | null | undefined> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'text') el.textContent = String(v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  appendChildren(el, children);
  return el;
}

export function appendChildren(parent: HTMLElement | DocumentFragment, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (typeof c === 'string' || typeof c === 'number') parent.appendChild(document.createTextNode(String(c)));
    else parent.appendChild(c);
  }
}

export function setText(el: Element, value: string): void {
  if (el.textContent !== value) el.textContent = value;
}

export function flag(el: Element, cls: string, on: boolean): void {
  el.classList.toggle(cls, on);
}

export function setVar(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

/**
 * Toggle panel visibility cleanly: hides via `.va-hidden`, sets `inert` + `aria-hidden`,
 * and blurs active descendants so invisible controls can never swallow Space/Enter.
 */
export function show(el: HTMLElement, on: boolean): void {
  if (!on && el.contains(document.activeElement)) {
    (document.activeElement as HTMLElement).blur();
  }
  el.inert = !on;
  el.setAttribute('aria-hidden', String(!on));
  el.classList.toggle('va-hidden', !on);
}

/**
 * Render simple editorial messages that may include `<b>...</b>` tags safely without raw innerHTML
 * injection onto live containers.
 */
export function renderRichText(target: HTMLElement, htmlLike: string): void {
  const tpl = document.createElement('template');
  tpl.innerHTML = htmlLike;
  const frag = document.createDocumentFragment();
  const walk = (src: Node, dst: Node): void => {
    for (const n of src.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        dst.appendChild(document.createTextNode(n.textContent ?? ''));
      } else if (n.nodeType === Node.ELEMENT_NODE) {
        const tag = (n as Element).tagName.toLowerCase();
        if (tag === 'b' || tag === 'strong') {
          const s = document.createElement('strong');
          walk(n, s);
          dst.appendChild(s);
        } else {
          walk(n, dst);
        }
      }
    }
  };
  walk(tpl.content, frag);
  target.replaceChildren(frag);
}

/**
 * Where the HUD root sits in the window: `.va-hud` keeps to the safe area (notch, rounded corners, home bar on the
 * sides), so positions measured in window coordinates (3D projections, bounding rects) are shifted by this before
 * they become CSS. Cached; refreshed on resize / orientation change.
 */
let offsetCache: { x: number; y: number } | null = null;
let offsetWatch = false;
export function hudOffset(root: Element): { x: number; y: number } {
  if (!offsetWatch && typeof window !== 'undefined') {
    offsetWatch = true;
    const drop = (): void => {
      offsetCache = null;
    };
    window.addEventListener('resize', drop, { passive: true });
    window.addEventListener('orientationchange', drop, { passive: true });
  }
  if (!offsetCache) {
    const r = root.getBoundingClientRect();
    offsetCache = { x: r.left, y: r.top };
  }
  return offsetCache;
}
