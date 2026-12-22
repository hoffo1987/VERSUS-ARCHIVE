import type { DecisionPanel } from '../../hud/Desk';
import type { PlayerId } from '../../../engine/layout';
import type { Card, Bout } from '../../../game/modes/match';
import type { Team } from '../../../game/types';
import { teamSynergy } from '../../../game/rules';
import type { Format } from '../../../net/tableProtocol';
import type { BoardSeat, BoardState, BoardCell } from '../../instruments/Backboard';
import { CATALOG, type DisplayId } from '../catalog';

/**
 * One public view of the hardware. Never give the renderer a Match, a private
 * ballot or the unturned card. It can only build, load and inspect these pieces.
 */
export interface Offer {
  card: Card | null;
  /** Unlike a handover screen, this seal opens on its way into a well. */
  packet?: boolean;
  label?: string;
  detail?: string;
  choose?: () => void;
  selected?: boolean;
  premium?: number;
  key?: number;
}

export interface Selection {
  allowed: number[];
  marked?: number[];
  frozen?: number;
  choose(index: number, fromHand?: number): void;
  /** A hand can be dragged straight into a well, without preselecting it. */
  drop?: boolean;
  pair?(from: number, to: number): void;
}

export interface Station {
  name: string;
  reading?: string;
  score?: number;
  winner?: boolean;
  hot?: boolean;
  swaps?: number;
  rerolls?: number;
  team?: Team;
  select?: Selection;
  /** Replace the travertine panel with a fitted stand, or a rack for a private hand. */
  stand?: Offer;
  hand?: Offer[];
  badges?: { text: string; tone?: 'good' | 'bad' | 'gold' }[];
  rackTitle?: string;
  fallen?: number;
  heat?: Map<string, number>;
  keys?: HTMLElement[];
}


/** When the stakes are being decided, lift both actual contenders out of
 * their wells. A returning fighter leaves only their own well empty. */
export function lifted(pos: Position,p: PlayerId,i: number) {
  const c = pos.sides[p].team?.[i];
  return i === pos.round && !!c && pos.hand.some(o => o.card === c);
}

/** Both the lamps and the labels use the playing team. A fallen fighter in
 * the raid can still be inspected but cannot power another fighter's bonus. */
export function linksFor(s: Station) {
  const team = s.team?.length === 7 ? s.team : [];
  return teamSynergy(team.map((c,i) => s.fallen === i ? null : c),'standard');
}

export interface Position {
  room?: BoardState['room'];
  mode: Format;
  number: string;
  compact?: string;
  actor: string;
  sides: [Station, Station];
  turn: PlayerId | null;
  hand: Offer[];
  device: DisplayId;
  beat?: number;
  meter?: number;
  /** Number of visible counters on each side of the front instrument. */
  stacks?: [number,number];
  boss?: string;
  progress: BoardCell[];
  panel: DecisionPanel;
  private?: boolean;
  waiting?: boolean;
  pending?: boolean;
  result?: Bout;
  win?: boolean;
  /** Rotate the opposing side through the remaining teams, whenever the seat is public. */
  browse?: { name: string; switch(): void }[];
  event?: string;
  round?: number;
  seal?: string;
}

export function position(mode: Format, number: string, actor: string): Position {
  return {
    mode, actor, number, hand: [], sides: [{ name: '' }, { name: '' }], turn: null,
    device: mode, progress: [],
    panel: { heading: '', instruction: '', controls: [] },
  };
}

export function boardState(pos: Position): BoardState {
  const seat = (p: PlayerId): BoardSeat => {
    const s = pos.sides[p];
    return {
      name: s.name, reading: s.reading, winner: !!s.winner, active: s.hot ?? pos.turn === p,
      slots: s.team?.map(Boolean) ?? [], score: s.score ?? 0, swaps: s.swaps ?? 0, rerolls: s.rerolls ?? 0,
    };
  };
  const def = CATALOG[pos.mode];
  return {
    room:pos.room, mode: pos.win !== undefined ? 'final' : 'draft', seats: [seat(0),seat(1)],
    counter: pos.number, cells: pos.progress, event: null,
    rule: { text: def.name, color: def.accent },
    title: pos.win !== undefined ? { text: pos.panel.heading, kicker:def.name, color:def.accent } :
      pos.progress.length ? null : { text: pos.number, kicker: def.name, color: def.accent },
  };
}

export function track(done: number, count: number, lit: BoardCell = 'p1'): BoardCell[] {
  return Array.from({ length: count }, (_, i) => i < done ? lit : i === done ? 'now' : '');
}

export function scores(bouts: Bout[]): BoardCell[] {
  return Array.from({ length: 7 }, (_, i) => {
    const b = bouts.find(bout => !bout.sudden && bout.round.index === i);
    return b ? b.round.winner === null ? 'tie' : b.round.winner ? 'p2' : 'p1' : i === bouts.length ? 'now' : '';
  });
}
