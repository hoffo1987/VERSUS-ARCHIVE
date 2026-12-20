import type { SeatTicket } from './RelayClient';
import { isRoomCode } from './protocol';

export const TABLE_TICKET = 'va.table.ticket';

/** The title can resume a table without loading the complete catalogue on every visit. */
export function savedTableTicket(): SeatTicket | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(TABLE_TICKET) ?? 'null') as SeatTicket | null;
    return t && typeof t.room === 'string' && isRoomCode(t.room) && typeof t.token === 'string' &&
      Number.isInteger(t.seat) && t.seat >= 0 && t.seat < 10 ? t : null;
  } catch { return null; }
}
