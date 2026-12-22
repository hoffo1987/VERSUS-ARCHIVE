import { matchSeed, type EntryBody, type LogEntry, type RoomMeta } from './protocol.js';
import type { TableOptions } from './tableProtocol.js';

/**
 * Replayable room state shared by the relay and each tab. A vote refers to
 * the last game command, not the latest message: sync reports and other votes
 * never invalidate simultaneous votes. A new play or rematch cancels them.
 * Once everyone has voted the only allowed start is the host's, with the
 * same participants. No seat token, room id or server-side game state changes.
 */
export class RoomSeries {
  readonly votes = new Set<number>();
  inLobby = false;
  after = 0;
  table?: TableOptions;
  seed: number;
  private left = false;
  private readonly rematches = new Set<number>();
  private readonly seats: number;

  constructor(meta: RoomMeta) {
    this.seats = meta.names.length;
    this.table = meta.table;
    this.seed = meta.seed;
  }

  accepts(seat: number, body: EntryBody): boolean {
    switch (body.k) {
      case 'turn': return !this.inLobby && !!this.table;
      case 'act': return !this.inLobby && !this.table;
      case 'lobby': return !this.left && !this.inLobby && !this.rematches.has(seat) &&
        this.after > 0 && body.after === this.after;
      case 'start': return !this.left && this.inLobby && seat === 0 && body.after === this.after &&
        (body.table?.seats ?? 2) === this.seats;
      default: return true;
    }
  }

  read({seat, body, seq}: LogEntry): void {
    if (!this.accepts(seat,body)) return;
    if (body.k === 'bye') { this.left = true; this.votes.clear(); return; }
    if (body.k === 'sync') return;
    // Both decisions share one ballot. A player's choice does not erase
    // someone else's vote, even if they arrive in the same network tick.
    const action = body.k === 'turn' ? body.action.move.t : body.k === 'act' ? body.a.t : null;
    if (action === 'withdraw') {
      this.rematches.delete(seat);
      return;
    }
    if (action === 'again' || action === 'rematch') {
      this.votes.delete(seat);
      this.rematches.add(seat);
      if (this.rematches.size < this.seats) return;
    }
    if (body.k === 'lobby') {
      if (body.yes) this.votes.add(seat);
      else this.votes.delete(seat);
      if (this.votes.size < this.seats) return;
      this.inLobby = true;
    } else if (body.k === 'start') {
      this.inLobby = false;
      this.table = body.table;
      this.seed = matchSeed(this.seed, seq + 1);
    }
    this.votes.clear();
    this.rematches.clear();
    this.after = seq + 1;
  }
}
