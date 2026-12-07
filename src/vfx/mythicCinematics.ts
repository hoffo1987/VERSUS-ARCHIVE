import type { CinematicDef } from './types';
import type { CharacterData } from '../data/roster';
import domainVoid from './cinematics/domain-void';
import judgmentCut from './cinematics/judgment-cut';
import onePunch from './cinematics/one-punch';
import ultraSurge from './cinematics/ultra-surge';
import ripAndTear from './cinematics/rip-and-tear';
import atomicReassemble from './cinematics/atomic-reassemble';
import requiemLoop from './cinematics/requiem-loop';
import warpStarSingularity from './cinematics/warp-star-singularity';
import spartanRage from './cinematics/spartan-rage';
import supernovaWing from './cinematics/supernova-wing';
import chaosHex from './cinematics/chaos-hex';
import speedforceBlitz from './cinematics/speedforce-blitz';
import gigaDrill from './cinematics/giga-drill';
import ultrakillRicochet from './cinematics/ultrakill-ricochet';
import solarFlare from './cinematics/solar-flare';
import shrineSlash from './cinematics/shrine-slash';
import kyokaSuigetsu from './cinematics/kyoka-suigetsu';
import latverianDecree from './cinematics/latverian-decree';
import gasterFlash from './cinematics/gaster-flash';
import zaWarudo from './cinematics/za-warudo';
import infinitySnap from './cinematics/infinity-snap';
import gateOfBabylon from './cinematics/gate-of-babylon';

/**
 * Level 2 — exclusive MYTHIC / OP cinematics (~2.2–2.8 s, skippable).
 * Keyed by `vfx.mythicCinematicId` in the roster.
 */
const LIST: CinematicDef[] = [
  domainVoid,
  judgmentCut,
  onePunch,
  ultraSurge,
  ripAndTear,
  atomicReassemble,
  requiemLoop,
  warpStarSingularity,
  spartanRage,
  supernovaWing,
  chaosHex,
  speedforceBlitz,
  gigaDrill,
  ultrakillRicochet,
  solarFlare,
  shrineSlash,
  kyokaSuigetsu,
  latverianDecree,
  gasterFlash,
  zaWarudo,
  infinitySnap,
  gateOfBabylon,
];

export const MYTHIC_CINEMATICS: Record<string, CinematicDef> = Object.fromEntries(LIST.map((c) => [c.id, c]));
export const CINEMATIC_IDS: readonly string[] = LIST.map((c) => c.id);

/**
 * Title card of `def` played by `character`. The subtitle is written for the cinematic's owner and names them;
 * a character that borrows the sequence gets its own name, followed by the authored line where `lineFits` lists
 * it and by its own tagline otherwise.
 */
export function cinematicCard(
  def: CinematicDef,
  character: Pick<CharacterData, 'id' | 'name' | 'tagline'>,
): { title: string; subtitle: string } {
  if (def.owner === null || def.owner === character.id) return { title: def.title, subtitle: def.subtitle };
  const cut = def.subtitle.indexOf(' — ');
  const line = cut >= 0 && def.lineFits?.includes(character.id) ? def.subtitle.slice(cut + 3) : character.tagline;
  return { title: def.title, subtitle: `${character.name} — ${line}` };
}
