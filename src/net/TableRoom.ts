import { createGame, type Game } from '../game/modes';
import { ordered, sameMove, type Move, type TableOptions } from '../game/modes/match';
import { RelayClient, type RelayClientOptions, type SeatTicket } from './RelayClient';
import { matchSeed, type LogEntry } from './protocol';
import { TABLE_TICKET as TICKET, savedTableTicket } from './tableTicket';
import type { TableAction } from './tableProtocol';

const explanations: Record<string, string> = {
  not_found: 'Questo codice è scaduto o inesistente. Ricontrolla le cinque lettere e cifre.',
  full: 'Tutti i posti sono già occupati.',
  wrong_table: 'Il codice è di un duello classico. Usa «Online con un amico» nel menu principale.',
  unauthorized: 'Il tuo posto è scaduto. Crea una nuova stanza.',
  replaced: 'Un’altra scheda ha ripreso questo posto.',
  bad_version: 'Il relay e il gioco hanno versioni diverse. Aggiorna la pagina.',
  network: 'Connessione non riuscita. Verifica la rete e riprova.',
  rate_limited: 'Troppi comandi ravvicinati. Riprova tra poco.',
};

export function roomURL(code: string): string {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('table', code);
  return url.href;
}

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
  readonly client: RelayClient;
  game: Game | null = null;
  epoch = 0;
  error = '';
  readonly votes = new Set<number>();
  private pending: { action: TableAction; cid: string; retryAt?: number } | null = null;
  private readonly queue: LogEntry[] = [];
  private caughtAt = -1;
  private readonly checks = new Map<number, string>();
  private readonly reported = new Set<number>();
  private readonly expected = new Map<number, string>();
  private closed = false;
  private started = false;
  onChange: () => void = () => {};

  constructor(options: RelayClientOptions = {}) {
    const client = this.client = new RelayClient(options);
    client.on('welcome', ({ ticket, meta, length }) => {
      if (!meta.table) return this.fail(explanations.wrong_table!);
      this.caughtAt = length;
      try { sessionStorage.setItem(TICKET, JSON.stringify(ticket)); } catch { /* optional */ }
      this.update();
    });
    client.on('status', () => this.update());
    client.on('presence', () => this.update());
    client.on('entry', (e) => {
      this.queue.push(e);
      if (e.seat === this.seat && e.cid === this.pending?.cid) this.pending = null;
      this.update();
    });
    client.on('nack', (n) => {
      if (n.reason === 'full') return this.fail('Registro della stanza pieno. Crea una nuova stanza per proseguire.');
      if (!this.pending || this.pending.cid !== n.cid) return;
      if (n.reason !== 'stale') return this.fail('Il relay non ha riconosciuto una mossa. Aggiorna il gioco.');
      this.pending.retryAt = n.acts;
      this.update();
    });
    client.on('fatal', ({ code }) => this.fail(explanations[code] ?? 'La stanza è stata chiusa. Riprova.'));
  }

  get seat(): number { return this.client.seat ?? -1; }
  get ready(): boolean { return this.started && !this.error && !this.closed; }
  get pendingMove(): boolean { return !!this.pending; }
  get code(): string { return this.client.meta?.code ?? ''; }
  get names(): string[] { return this.client.meta?.names ?? []; }
  get offline(): string[] {
    return this.names.filter((name, i) => !!name && !this.client.peers[i]);
  }

  create(name: string, cfg: TableOptions): void { this.client.create(name, cfg); }
  join(name: string, code: string): void { this.client.join(code, name, true); }
  resume(ticket: SeatTicket): void { this.client.resume(ticket); }

  static savedTicket = savedTableTicket;

  private forget(): void {
    try { sessionStorage.removeItem(TICKET); } catch { /* optional */ }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.forget();
    this.client.leave();
  }

  private fail(reason: string): void {
    if (this.closed || this.error) return;
    this.error = reason;
    this.forget();
    this.client.close();
    this.onChange();
  }

  submit(move: Move): boolean {
    const g = this.game;
    if (!g || this.pending || !this.ready || this.client.status !== 'online') return false;
    const action = { epoch: this.epoch, step: g.step, move };
    if (!this.legal(action, this.seat)) return false;
    this.pending = { action, cid: this.client.turn(action) };
    this.onChange();
    return true;
  }

  private legal(a: TableAction, seat: number): boolean {
    const g = this.game;
    if (!g || this.epoch !== a.epoch || a.step !== g.step) return false;
    if (g.end) return a.move.t === 'again' && !this.votes.has(seat);
    return g.moves(seat).some((m) => sameMove(m, a.move));
  }

  private start(): void {
    const meta = this.client.meta!;
    this.votes.clear();
    this.game = createGame(meta.table!, [...meta.names], matchSeed(meta.seed, this.epoch));
  }

  private apply(e: LogEntry): void {
    const b = e.body;
    if (b.k === 'bye') {
      this.fail((this.names[e.seat] || 'Un giocatore') + ' ha lasciato la stanza.');
    } else if (b.k === 'sync') {
      this.receiveCheck(b.n, b.h);
      if (e.seat === this.seat) this.reported.add(b.n);
    } else if (b.k === 'turn' && this.legal(b.action, e.seat)) {
      if (this.game!.end) {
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

  private receiveCheck(n: number, h: string): void {
    const known = this.checks.get(n);
    if (known && known !== h) this.fail('Le copie del gioco non coincidono. Aggiornate la pagina prima di riprovare.');
    else this.checks.set(n, h);
  }

  private update(): void {
    if (this.closed || this.error) return;
    const c = this.client;
    if (c.meta?.table && this.caughtAt >= 0 && c.length >= this.caughtAt) {
      // A bye can arrive before all seats are occupied, while everyone is still in the lobby.
      const bye = this.queue.find((e) => e.body.k === 'bye');
      if (bye) return this.fail((this.names[bye.seat] || 'Un giocatore') + ' ha lasciato la stanza.');
      if (this.names.every(Boolean)) {
        if (!this.game) {
          this.start();
          this.expected.set(0, signature(ordered.map((p) => [p.id, p.stats, p.rarity, p.series, p.tags])));
        }
        for (const e of this.queue.splice(0)) this.apply(e);
        if (this.error) return;
        for (const [n, h] of this.expected) {
          this.receiveCheck(n, h);
          if (this.error) return;
          if (!this.reported.has(n)) {
            this.reported.add(n);
            c.sync(n, h);
          }
        }
        this.expected.clear();
        this.started = true;
        const p = this.pending;
        if (p?.retryAt !== undefined && c.acts >= p.retryAt && c.status === 'online') {
          this.pending = this.legal(p.action, this.seat) ? { action: p.action, cid: c.turn(p.action) } : null;
        }
      }
    }
    this.onChange();
  }
}
