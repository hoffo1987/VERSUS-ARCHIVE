import type { EntranceContext } from '../types';
import { makeSig, type SigFn, type SignatureEntry, type SignatureSet } from './kit';
import halftone from './sets/halftone';
import halftoneB from './sets/halftone-b';
import impact from './sets/impact';
import slash from './sets/slash';
import stealth from './sets/stealth';
import mech from './sets/mech';
import aura from './sets/aura';
import shadowFrost from './sets/shadow-frost';
import flame from './sets/flame';
import lightning from './sets/lightning';
import glitchCosmic from './sets/glitch-cosmic';
import deltaSlash from './sets/delta-slash';
import deltaSlashB from './sets/delta-slash-b';
import deltaImpact from './sets/delta-impact';
import deltaCosmic from './sets/delta-cosmic';
import deltaAura from './sets/delta-aura';
import deltaFrost from './sets/delta-frost';
import deltaGlitch from './sets/delta-glitch';
import deltaShadow from './sets/delta-shadow';
import deltaMech from './sets/delta-mech';
import deltaLightning from './sets/delta-lightning';
import deltaHalftone from './sets/delta-halftone';
import deltaFlame from './sets/delta-flame';
import deltaStealth from './sets/delta-stealth';

/**
 * FIRME D'ARCHIVIO — every character's own flourish on top of its archetype entrance
 * (contract and toolkit in ./kit.ts). Keyed by roster id.
 */
export const SIGNATURES: Readonly<SignatureSet> = Object.freeze({
  ...halftone,
  ...halftoneB,
  ...impact,
  ...slash,
  ...stealth,
  ...mech,
  ...aura,
  ...shadowFrost,
  ...flame,
  ...lightning,
  ...glitchCosmic,
  ...deltaSlash,
  ...deltaSlashB,
  ...deltaImpact,
  ...deltaCosmic,
  ...deltaAura,
  ...deltaFrost,
  ...deltaGlitch,
  ...deltaShadow,
  ...deltaMech,
  ...deltaLightning,
  ...deltaHalftone,
  ...deltaFlame,
  ...deltaStealth,
});

export function hasSignature(id: string): boolean {
  return id in SIGNATURES;
}

/** Fallback climax when an archetype timeline carries no `sig` label (fraction of its duration). */
const FALLBACK_AT = 0.55;

/**
 * Layer the character's signature onto an archetype timeline (built, not yet playing).
 * `main` fires at the archetype's `sig` label (+ offset), `intro` right at the start.
 * Never extends the timeline: the signature runs on its own scoped timeline.
 */
export function applySignature(ctx: EntranceContext, tl: gsap.core.Timeline): boolean {
  const entry: SignatureEntry | undefined = SIGNATURES[ctx.character.id];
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
