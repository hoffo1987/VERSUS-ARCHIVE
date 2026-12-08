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
import guraGuraQuake from './cinematics/gura-gura-quake';
import atomicBreath from './cinematics/atomic-breath';
import omegaSanction from './cinematics/omega-sanction';
import ragingDemon from './cinematics/raging-demon';
import bulletTime from './cinematics/bullet-time';
import goalOfAllLife from './cinematics/goal-of-all-life';
import hakai from './cinematics/hakai';
import cruelSun from './cinematics/cruel-sun';
import worldDevourer from './cinematics/world-devourer';
import infiniteTsukuyomi from './cinematics/infinite-tsukuyomi';
import theAlmighty from './cinematics/the-almighty';
import determination from './cinematics/determination';
import triforceOfPower from './cinematics/triforce-of-power';
import ashinaCross from './cinematics/ashina-cross';
import lightOfJudgment from './cinematics/light-of-judgment';
import weirdmageddon from './cinematics/weirdmageddon';
import eyeOfAgamotto from './cinematics/eye-of-agamotto';
import phoenixForce from './cinematics/phoenix-force';
import psystrike from './cinematics/psystrike';
import venuzdonoa from './cinematics/venuzdonoa';
import ringRush from './cinematics/ring-rush';
import ryujinJakka from './cinematics/ryujin-jakka';
import temporalDoOver from './cinematics/temporal-do-over';
import legendaryWrath from './cinematics/legendary-wrath';
import godInTheFlask from './cinematics/god-in-the-flask';
import ankhseramCurse from './cinematics/ankhseram-curse';
import kamusari from './cinematics/kamusari';
import starForger from './cinematics/star-forger';
import keeperOfTime from './cinematics/keeper-of-time';
import alphaJudgment from './cinematics/alpha-judgment';
import hyperGoner from './cinematics/hyper-goner';
import gravityBeam from './cinematics/gravity-beam';
import viltrumConquest from './cinematics/viltrum-conquest';
import planetEater from './cinematics/planet-eater';
import celestialVote from './cinematics/celestial-vote';
import controlArtZero from './cinematics/control-art-zero';
import mantraWrath from './cinematics/mantra-wrath';
import whatIsAMan from './cinematics/what-is-a-man';
import theEclipse from './cinematics/the-eclipse';
import demonProgenitor from './cinematics/demon-progenitor';
import beelzebuth from './cinematics/beelzebuth';
import goldenVoid from './cinematics/golden-void';
import arise from './cinematics/arise';
import sunBreathing from './cinematics/sun-breathing';
import ogreBack from './cinematics/ogre-back';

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
  guraGuraQuake,
  atomicBreath,
  omegaSanction,
  ragingDemon,
  bulletTime,
  goalOfAllLife,
  hakai,
  cruelSun,
  worldDevourer,
  infiniteTsukuyomi,
  theAlmighty,
  determination,
  triforceOfPower,
  ashinaCross,
  lightOfJudgment,
  weirdmageddon,
  eyeOfAgamotto,
  phoenixForce,
  psystrike,
  venuzdonoa,
  ringRush,
  ryujinJakka,
  temporalDoOver,
  legendaryWrath,
  godInTheFlask,
  ankhseramCurse,
  kamusari,
  starForger,
  keeperOfTime,
  alphaJudgment,
  hyperGoner,
  gravityBeam,
  viltrumConquest,
  planetEater,
  celestialVote,
  controlArtZero,
  mantraWrath,
  whatIsAMan,
  theEclipse,
  demonProgenitor,
  beelzebuth,
  goldenVoid,
  arise,
  sunBreathing,
  ogreBack,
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
