import type { CinematicDef } from './types';
import type { CharacterData } from '../data/roster';
import { Lazy } from '../data/lazy';

/**
 * Level 2 — exclusive MYTHIC / OP cinematics (mini-cutscenes of 4.6–6.6 s, skippable).
 * One file each in ./cinematics, named after its id, the `vfx.mythicCinematicId` of the roster: the folder is the
 * registry. They are half of the game's code and a match plays two or three, so each is a chunk of its own,
 * fetched by `EntranceDirector.load` for the characters of the deck.
 */
const FILES = Object.entries(import.meta.glob<CinematicDef>('./cinematics/*.ts', { import: 'default' })).map(
  ([path, fetch]) => [path.slice('./cinematics/'.length, -'.ts'.length), new Lazy(fetch)] as const,
);
const CINEMATICS: ReadonlyMap<string, Lazy<CinematicDef>> = new Map(FILES);

export const CINEMATIC_IDS: readonly string[] = [...CINEMATICS.keys()];

/** Undefined when no cinematic has this id; rejects when its file cannot be fetched. */
export async function loadCinematic(id: string): Promise<CinematicDef | undefined> {
  return CINEMATICS.get(id)?.load();
}

/** The cinematic if it is already here (see loadCinematic). */
export function cinematicOf(id: string | undefined): CinematicDef | undefined {
  return id === undefined ? undefined : CINEMATICS.get(id)?.now;
}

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
