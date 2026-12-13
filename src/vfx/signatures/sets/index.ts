import type { SignatureSet } from '../kit';
import halftone from './halftone';
import halftoneB from './halftone-b';
import impact from './impact';
import slash from './slash';
import stealth from './stealth';
import mech from './mech';
import aura from './aura';
import shadowFrost from './shadow-frost';
import flame from './flame';
import lightning from './lightning';
import glitchCosmic from './glitch-cosmic';
import deltaSlash from './delta-slash';
import deltaSlashB from './delta-slash-b';
import deltaImpact from './delta-impact';
import deltaCosmic from './delta-cosmic';
import deltaAura from './delta-aura';
import deltaFrost from './delta-frost';
import deltaGlitch from './delta-glitch';
import deltaShadow from './delta-shadow';
import deltaMech from './delta-mech';
import deltaLightning from './delta-lightning';
import deltaHalftone from './delta-halftone';
import deltaFlame from './delta-flame';
import deltaStealth from './delta-stealth';

/** Every signature of the archive, keyed by roster id (contract and toolkit in ../kit.ts). */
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
