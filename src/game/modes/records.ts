import { tableOptions } from '../../net/tableProtocol';
import type { Played } from './match';
import { Survival } from './survival';

const SAVE = 'va.survival.v1';
const PUZZLES = 'va.puzzles.v1';
const HIGH = 'va.survival.best';
const MAX_CHOICES = 8000;
const read = (key: string) => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
  catch { return null; }
};
const write = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
};

interface Save { v: number; seed: number; name: string; moves: Played[] }
export const bestStage = () => Math.min(10, Math.max(0, Number(read(HIGH)) || 0));

/** Persist the seed and decisions, never a mutable deep copy of a roster character. */
export function saveCampaign(game: Survival): boolean {
  // Multiplayer runs resume from the room log. Never replace a personal save.
  if (game.seats.length > 1) return true;
  const wins = game.chapters.filter((c) => c.win).length;
  if (wins > bestStage()) write(HIGH, wins);
  if (game.end) {
    try { localStorage.removeItem(SAVE); return true; } catch { return false; }
  }
  if (game.log.length > MAX_CHOICES) return false;
  return write(SAVE, { v: 1, seed: game.seed, name: game.names[0]!, moves: game.log } satisfies Save);
}

export function loadCampaign(): Survival | null {
  try {
    const s = read(SAVE) as Save | null;
    if (!s || s.v !== 1 || typeof s.name !== 'string' || s.name.length > 32 || !Number.isInteger(s.seed) ||
      !Array.isArray(s.moves) || s.moves.length > MAX_CHOICES) return null;
    const game = new Survival(tableOptions('survival'), [s.name], s.seed);
    for (const { seat, move } of s.moves) if (!game.play(seat, move)) return null;
    return game.end ? null : game;
  } catch { return null; }
}

export interface PuzzleRecord { attempts: number; best: number; solvedAt: number }
export function puzzleRecord(day: number): PuzzleRecord {
  const r = read(PUZZLES)?.[day];
  return { attempts: Number(r?.attempts) || 0, best: Number(r?.best) || 0, solvedAt: Number(r?.solvedAt) || 0 };
}
export function recordPuzzle(day: number, score: number): boolean {
  const next = puzzleRecord(day);
  next.attempts++;
  next.best = Math.max(next.best, score);
  if (score === 7 && !next.solvedAt) next.solvedAt = next.attempts;
  const records = read(PUZZLES) ?? {};
  const recent = Object.entries(records).filter(([k]) => Number(k) > 0).sort(([a],[b]) => Number(b) - Number(a)).slice(0, 60);
  return write(PUZZLES, { 0: puzzleRecord(0), ...Object.fromEntries(recent), [day]: next });
}
