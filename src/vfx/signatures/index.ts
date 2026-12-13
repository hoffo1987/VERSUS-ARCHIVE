import type { EntranceContext } from '../types';
import { Lazy } from '../../data/lazy';
import { makeSig, type SigFn, type SignatureEntry } from './kit';

/**
 * FIRME D'ARCHIVIO — every character's own flourish on top of its archetype entrance
 * (contract and toolkit in ./kit.ts, the flourishes in ./sets). One chunk for all of them, fetched once the vault
 * is open: the 14 draws of a match take from most sets anyway.
 */
const SETS = new Lazy(() => import('./sets').then((m) => m.SIGNATURES));

export async function loadSignatures(): Promise<void> {
  await SETS.load();
}

/** Fallback climax when an archetype timeline carries no `sig` label (fraction of its duration). */
const FALLBACK_AT = 0.55;

/**
 * Layer the character's signature onto an archetype timeline (built, not yet playing).
 * `main` fires at the archetype's `sig` label (+ offset), `intro` right at the start.
 * Never extends the timeline: the signature runs on its own scoped timeline.
 */
export function applySignature(ctx: EntranceContext, tl: gsap.core.Timeline): boolean {
  const entry: SignatureEntry | undefined = SETS.now?.[ctx.character.id];
  if (!entry) return false;
  const main: SigFn = typeof entry === 'function' ? entry : entry.main;
  const intro: SigFn | undefined = typeof entry === 'function' ? undefined : entry.intro;
  const offset = typeof entry === 'function' ? 0 : (entry.offset ?? 0);
  const dur = tl.duration();
  const label = tl.labels.sig;
  const at = Math.min(Math.max(0, (label ?? dur * FALLBACK_AT) + offset), Math.max(0, dur - 0.05));
  const run = (fn: SigFn) => {
    if (ctx.fx.isDisposed) return;
    try {
      fn(makeSig(ctx));
    } catch (err) {
      console.error(`[signature] ${ctx.character.id} failed`, err);
    }
  };
  if (intro) tl.call(() => run(intro), [], 0.01);
  tl.call(() => run(main), [], at);
  return true;
}
