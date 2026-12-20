/**
 * Form factor switch (docs/UI-DESIGN.md «Telefono»): one value for the whole app, read by the camera (portrait
 * poses), the HUD zone solver and the HUD components, and written as `data-form` on <html> for the CSS.
 * - `phone-portrait`  phones and tablets in portrait: the table is rotated (P1 at the bottom).
 * - `phone-landscape` (orientation: landscape) and (max-height: 500px): the desktop poses, compact HUD density.
 * - `desktop`         everything else, including landscape tablets.
 */
export type FormFactor = 'desktop' | 'phone-portrait' | 'phone-landscape';

const PORTRAIT_MAX_WIDTH = 1024;
export const PHONE_PORTRAIT_QUERY = `(orientation: portrait) and (max-width: ${PORTRAIT_MAX_WIDTH}px)`;
export const PHONE_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 500px)';

/** The form factor of a `w × h` viewport (pure: the same thresholds as the two media queries). */
export function formFactorFor(w: number, h: number): FormFactor {
  if (h >= w) return w <= PORTRAIT_MAX_WIDTH ? 'phone-portrait' : 'desktop';
  return h <= 500 ? 'phone-landscape' : 'desktop';
}

const hasWindow = typeof window !== 'undefined' && typeof matchMedia === 'function';
const listeners = new Set<(form: FormFactor) => void>();
let current: FormFactor = hasWindow ? formFactorFor(innerWidth, innerHeight) : 'desktop';
let installed = false;

function read(): FormFactor {
  if (!hasWindow) return 'desktop';
  if (matchMedia(PHONE_PORTRAIT_QUERY).matches) return 'phone-portrait';
  if (matchMedia(PHONE_LANDSCAPE_QUERY).matches) return 'phone-landscape';
  return 'desktop';
}

function write(form: FormFactor): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (form === 'desktop') delete root.dataset.form;
  else if (root.dataset.form !== form) root.dataset.form = form;
}

function sync(): void {
  const next = read();
  if (next === current) return;
  current = next;
  write(next);
  for (const cb of [...listeners]) {
    try {
      cb(next);
    } catch (err) {
      console.error('[form] listener failed', err);
    }
  }
}

/** Start following the viewport (idempotent): media query changes, resize and orientationchange. */
export function installFormFactor(): FormFactor {
  if (installed || !hasWindow) return current;
  installed = true;
  current = read();
  write(current);
  for (const q of [PHONE_PORTRAIT_QUERY, PHONE_LANDSCAPE_QUERY]) matchMedia(q).addEventListener('change', sync);
  addEventListener('resize', sync);
  addEventListener('orientationchange', sync);
  return current;
}

/** The form factor in force. */
export function formFactor(): FormFactor {
  if (!installed) installFormFactor();
  return current;
}

/** Listen to form factor changes. Returns the unsubscribe function. */
export function onFormFactor(cb: (form: FormFactor) => void): () => void {
  if (!installed) installFormFactor();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
