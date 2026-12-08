import { DEVICE, isStandalone } from './device';

/**
 * Full screen without the browser's bars (address bar, tabs, navigation bar).
 *
 * - Where the Fullscreen API exists (Chrome / Edge / Firefox / Samsung on Android, iPad Safari, desktops) the whole
 *   document goes full screen, with `navigationUI: 'hide'`. Browsers only grant it inside a user gesture, so on a
 *   handheld the game asks for it by itself on the first tap (and again on later taps that start something, if the
 *   player left full screen by a system gesture), unless the player turned it off with the switch: that choice is
 *   remembered.
 * - On the iPhone Safari exposes no Fullscreen API for pages: the only way to lose the bars is the web app saved on
 *   the home screen (manifest `display: fullscreen` + `apple-mobile-web-app-capable`). There the switch explains how.
 * - Installed (standalone / fullscreen display mode): there are no bars, the switch is hidden.
 */

type Listener = (on: boolean) => void;

const PREF_KEY = 'va.fullscreen';
const listeners = new Set<Listener>();
let installed = false;
/** Time of the last failed request: a browser that refuses once is not asked again on every tap. */
let refusedAt = 0;

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: (opts?: FullscreenOptions) => Promise<void> | void;
}

const doc = (): WebkitDocument => document as WebkitDocument;

/** The Fullscreen API is available for this page. */
export function fullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const d = doc();
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

/** The page is in full screen (or installed: no bars to hide). */
export function isFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const d = doc();
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

/** What the switch can offer here: the API, the home-screen route (iPhone), or nothing to do (installed). */
export function fullscreenMode(): 'api' | 'homescreen' | 'none' {
  if (isStandalone()) return 'none';
  if (fullscreenSupported()) return 'api';
  return DEVICE.ios ? 'homescreen' : 'none';
}

function wanted(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

function remember(on: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the choice lasts for this session
  }
}

/** Enter full screen; must run inside a user gesture (tap, click, key). Resolves to whether it worked. */
export async function enterFullscreen(): Promise<boolean> {
  if (isFullscreen()) return true;
  if (!fullscreenSupported()) return false;
  const el = document.documentElement as WebkitElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else await el.webkitRequestFullscreen?.();
    return isFullscreen();
  } catch {
    refusedAt = performance.now();
    return false;
  }
}

export async function exitFullscreen(): Promise<void> {
  if (!isFullscreen()) return;
  const d = doc();
  try {
    if (d.exitFullscreen) await d.exitFullscreen();
    else await d.webkitExitFullscreen?.();
  } catch {
    // already out
  }
}

/** The player's switch: toggles and remembers the choice (an explicit "off" stops the automatic requests). */
export async function toggleFullscreen(): Promise<boolean> {
  if (isFullscreen()) {
    remember(false);
    await exitFullscreen();
    return false;
  }
  remember(true);
  return enterFullscreen();
}

/**
 * Automatic request, from a gesture on a handheld: only if the player has not turned full screen off, the API is
 * there, and the browser did not just refuse.
 */
export function autoFullscreen(): void {
  if (!DEVICE.handheld || isFullscreen() || fullscreenMode() !== 'api' || !wanted()) return;
  if (refusedAt && performance.now() - refusedAt < 15000) return;
  void enterFullscreen();
}

export function onFullscreenChange(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Start following full screen changes and, on handhelds, ask for full screen on the first tap of the session
 * (the end of a touch is a user activation for the browser; `pointerdown` from a finger is not).
 */
export function installFullscreen(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const emit = (): void => {
    const on = isFullscreen();
    document.documentElement.toggleAttribute('data-fullscreen', on);
    for (const cb of [...listeners]) cb(on);
  };
  document.addEventListener('fullscreenchange', emit);
  document.addEventListener('webkitfullscreenchange', emit);
  if (isStandalone()) document.documentElement.dataset.standalone = '1';
  if (!DEVICE.handheld) return;
  const first = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') return;
    window.removeEventListener('pointerup', first, true);
    autoFullscreen();
  };
  window.addEventListener('pointerup', first, true);
}
