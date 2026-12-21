import { createGame, type Game } from '../game/modes';
import { ordered, type Move } from '../game/modes/match';
import { OnlineSession, onlineError } from './OnlineSession';
import { matchSeed, type LogEntry } from './protocol';
import { seatNames, type TableAction } from './tableProtocol';

function signature(value: unknown): string {
  const s = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

export function gameSignature(g: Game): string {
  return signature([g.options, g.seed, g.scores, g.teams.map((t) => t.map((c) => c?.id)), g.verdict,
    g.bouts.map((b) => [b.round.index, b.round.winner, b.round.points, b.round.characters.map((c) => c.id)]),
    g.kind === 'auction' ? [g.credits, g.fixtures.map((f) => [f.scores, f.winner])] : null]);
}

/**
 * The relay orders actions, the rules decide who may act. No client can replace another seat's choice.
 * A simultaneous round has one shared step. If two people submit together the losing append is retried
 * only after its conflicting prefix arrives, and only while this seat still has the same decision.
 */
export class TableRoom {
  get client() { return this.net.client; }
  game: Game | null = null;
  epoch = 0;
  error = '';
  readonly votes = new Set<number>();
  private pending: { action: TableAction; cid: string; retryAt?: number } | null = null;
  private readonly cleanup: (() => void)[] = [];
  private readonly expected = new Map<number, string>();
  private closed = false;
  private started = false;
  onChange: () => void = () => {};

  /** Rules adapter for the session that entered through OnlineLobby. The
   * connection, ticket, identity, replay cursor and sync hashes stay there. */
  constructor(readonly net: OnlineSession) {
    this.cleanup.push(
      net.on('ready', () => this.update()),
      net.on('turn', () => this.update()),
      net.on('change', () => this.update()),
      net.on('desync', () => this.fail('Le copie del gioco non coincidono. Aggiornate la pagina prima di riprovare.')),
      net.on('bye', seat => this.departed(seat)),
      net.on('fatal', ({code}) => this.fail(onlineError(code))),
      net.on('nack', (n) => {
        if (n.reason === 'full') return this.fail(onlineError('log_full'));
        if (!this.pending || this.pending.cid !== n.cid) return;
        if (n.reason !== 'stale') return this.fail('Il server non ha riconosciuto una mossa. Aggiorna il gioco.');
        this.pending.retryAt = n.acts;
        this.update();
      }),
    );
    this.update();
  }

  private departed(seat: number): void {
    this.fail((this.names[seat] || 'Un giocatore') + ' ha lasciato la stanza.');
  }

  get seat(): number { return this.client.seat ?? -1; }
  get ready(): boolean { return this.started && !this.error && !this.closed; }
  get pendingMove(): boolean { return !!this.pending; }
  get code(): string { return this.net.meta?.code ?? ''; }
  get names(): string[] { return this.net.meta?.names ?? []; }
  get offline(): string[] {
    return this.names.filter((name, i) => !!name && !this.client.peers[i]);
  }

  detach(): void {
    this.closed = true;
    for (const off of this.cleanup.splice(0)) off();
  }

  close(): void {
    if (this.closed) return;
    this.detach();
    this.net.leave();
  }

  private fail(reason: string): void {
    if (this.closed || this.error) return;
    this.error = reason;
    this.close();
    this.onChange();
  }

  submit(move: Move): boolean {
    const g = this.game;
    if (!g || this.pending || !this.ready || this.client.status !== 'online') return false;
    if (g.end && (this.net.choosing || this.net.votedLobby || move.t === 'withdraw' && !this.client.reselect)) return false;
    const action = { epoch: this.epoch, step: g.step, move };
    if (!this.legal(action, this.seat)) return false;
    this.pending = { action, cid: this.client.turn(action) };
    this.onChange();
    return true;
  }

  private legal(a: TableAction, seat: number): boolean {
    const g = this.game;
    if (!g || this.epoch !== a.epoch || a.step !== g.step) return false;
    if (g.end) return a.move.t === (this.votes.has(seat) ? 'withdraw' : 'again');
    return g.canPlay(seat, a.move);
  }

  private start(): void {
    const meta = this.net.meta!;
    this.votes.clear();
    this.game = createGame(meta.table!, seatNames(meta.names), matchSeed(meta.seed, this.epoch));
  }

  private apply(e: LogEntry): void {
    const b = e.body;
    if (e.seat === this.seat && e.cid === this.pending?.cid) this.pending = null;
    if (b.k === 'turn' && this.legal(b.action, e.seat)) {
      if (this.game!.end) {
        if (b.action.move.t === 'withdraw') {
          this.votes.delete(e.seat);
          return;
        }
        this.votes.add(e.seat);
        if (this.votes.size === this.names.length) {
          this.epoch++;
          this.start();
        }
      } else if (this.game!.play(e.seat, b.action.move) && this.game!.end) {
        this.expected.set(this.epoch + 1, gameSignature(this.game!));
      }
    }
  }

  private update(): void {
    if (this.closed || this.error) return;
    const net = this.net;
    const left = net.left.indexOf(true);
    if (left !== -1) return this.departed(left);
    if (net.ready && net.meta?.table) {
      if (!this.game) {
        this.start();
        this.expected.set(0, signature(ordered.map((p) => [p.id, p.stats, p.rarity, p.series, p.tags])));
      }
      for (const e of net.drainTurns()) this.apply(e);
      for (const [n, h] of this.expected) {
        net.report(n, h);
        if (this.closed) return;
      }
      this.expected.clear();
      this.started = true;
      const p = this.pending;
      if (p?.retryAt !== undefined && this.client.acts >= p.retryAt && net.status === 'online') {
        this.pending = this.legal(p.action, this.seat) ? { action: p.action, cid: this.client.turn(p.action) } : null;
      }
    }
    this.onChange();
  }
}
