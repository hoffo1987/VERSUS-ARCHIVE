/**
 * What kind of device the game runs on — read once at boot, never changes during a session (a phone turned on its
 * side is still a phone; layout follows `formFactor.ts`, this module drives the budgets: render scale, frame cap,
 * caches).
 * - `handheld`: a touch-first device (coarse pointer, no hover): phones and tablets.
 * - `phone`: a handheld whose short screen side is phone-sized (≤ 540 CSS px), or a mobile user agent.
 * - `ios`: iPhone / iPad (iPadOS reports a Mac user agent with touch points), where the Fullscreen API is missing
 *   on the iPhone and a web app saved on the home screen is the only way to hide Safari's bars.
 * `?device=phone|desktop` pins the profile (tests, a desktop browser emulating a phone).
 */
export interface DeviceProfile {
  handheld: boolean;
  phone: boolean;
  ios: boolean;
}

function detect(): DeviceProfile {
  if (typeof window === 'undefined') return { handheld: false, phone: false, ios: false };
  const pin = new URLSearchParams(location.search).get('device');
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (pin === 'phone') return { handheld: true, phone: true, ios };
  if (pin === 'desktop') return { handheld: false, phone: false, ios };
  const mq = (q: string): boolean => typeof matchMedia === 'function' && matchMedia(q).matches;
  const handheld = (mq('(pointer: coarse)') && mq('(hover: none)')) || /Android|iPhone|iPad|iPod|Mobile/.test(ua) || ios;
  const short = Math.min(screen.width || innerWidth, screen.height || innerHeight);
  const phone = handheld && (short <= 540 || /iPhone|iPod|Android.+Mobile/.test(ua));
  return { handheld, phone, ios };
}

export const DEVICE: DeviceProfile = detect();

/** Running as an installed web app (home screen): the browser draws no bars at all. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches;
}
