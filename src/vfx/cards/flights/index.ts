import type * as THREE from 'three/webgpu';
import type { EntranceArchetype } from '../../../data/roster';
import { DEVICE } from '../../../engine/device';
import type { FxScope } from '../../VFXManager';
import type { Flight } from './kit';
import { aura, warmDrill } from './aura';
import { cosmic, warmHole } from './cosmic';
import { flame } from './flame';
import { frost } from './frost';
import { glitch } from './glitch';
import { halftone, comicSplash } from './halftone';
import { impact } from './impact';
import { lightning, warmBolts } from './lightning';
import { mech } from './mech';
import { shadow, inkSheets } from './shadow';
import { slash } from './slash';
import { stealth, smokeBombs } from './stealth';

/** One way of travelling for every nature. */
const FLIGHTS: Record<EntranceArchetype, Flight> = {
  aura, cosmic, flame, frost, glitch, halftone, impact, lightning, mech, shadow, slash, stealth,
};

let trial: Flight | null = null;
/** The FX LAB flies this one whatever the nature asked for (null: back to normal). */
export const useFlight = (f: Flight | null): void => {
  trial = f;
};

export const flightOf = (a: EntranceArchetype): Flight => trial ?? FLIGHTS[a];

/** What some of them keep on the scene for good, hidden: it is there before the programs are built. */
export const flightProps = (): THREE.Object3D[] => [...inkSheets(), comicSplash(), ...(DEVICE.handheld ? [] : [smokeBombs()])];

/** What others make anew every time: one of each is drawn at boot, so that the first card does not wait for its programs. */
export function warmFlights(fx: FxScope, park: THREE.Object3D): void {
  warmDrill(fx, park);
  warmHole(fx, park);
  warmBolts(fx, park);
}
