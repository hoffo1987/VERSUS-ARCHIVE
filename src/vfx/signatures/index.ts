import type { EntranceContext } from '../types';
import { Lazy } from '../../data/lazy';
import { makeSig, type SigFn, type SignatureEntry } from './kit';

/**
 * FIRME D'ARCHIVIO — personal choreography and the props that play on its signature beat
 * (contract and toolkit in ./kit.ts, the flourishes in ./sets). The two libraries load together once the vault
 * is open. The 14 draws of a match take from most sets anyway.
 */
const SETS = new Lazy(() => import('./sets'));

export function personalEntrance(character: EntranceContext['character']) {
  return SETS.now?.entranceFor(character);
}

export async function loadSignatures(audio?: EntranceContext['vfx']['audio']): Promise<void> {
  const sets = await SETS.load();
  if (audio) await sets.prepareSounds(audio);
}

/** Fallback climax when an archetype timeline carries no `sig` label (fraction of its duration). */
const FALLBACK_AT = 0.55;

/**
 * The personal timelines already place the signature at its exact mark. Offsets belong
 * to the original archetype timelines, still available as a fallback and in the lab.
 * Never extends the timeline: the signature runs on its own scoped timeline.
 */
export function applySignature(ctx: EntranceContext, tl: gsap.core.Timeline, personal = false): boolean {
  const entry: SignatureEntry | undefined = SETS.now?.SIGNATURES[ctx.character.id];
  if (!entry) return false;
  const main: SigFn = typeof entry === 'function' ? entry : entry.main;
  const intro: SigFn | undefined = typeof entry === 'function' ? undefined : entry.intro;
  const offset = personal || typeof entry === 'function' ? 0 : (entry.offset ?? 0);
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
  if (intro) tl.call(() => run(intro), [], (personal ? tl.labels.reveal ?? 0 : 0) + 0.01);
  tl.call(() => run(main), [], at);
  return true;
}
