import type { SceneManager } from '../../engine/SceneManager';
import type { FxScope } from '../VFXManager';

/** The light of the room as the first who asked found it, and how low everybody who is still at it wants it. */
interface Dark {
  readonly room: number;
  readonly asked: Map<symbol, number>;
  now: number;
}
const rooms = new WeakMap<SceneManager, Dark>();

/**
 * The room steps back for a card: its light goes down to `level`, if it is not lower already, and comes up again with
 * the last of those that asked. (Two cards can be in the air at once: if each gave back the light it had found, the
 * second would give back the dark of the first.) Returns what gives it back; the end of `fx` does it too. Whoever sets
 * the light of the room meanwhile, a duel or a new match, is right: nothing is given back over that.
 */
export function hush(fx: FxScope, sm: SceneManager, level: number, into = 0.22, out = 0.35): () => void {
  let dark = rooms.get(sm);
  if (!dark || sm.ambience !== dark.now) rooms.set(sm, (dark = { room: sm.ambience, asked: new Map(), now: sm.ambience }));
  const { room, asked } = dark;
  const mine = dark;
  const light = (seconds: number): void => {
    const next = Math.min(room, ...asked.values());
    if (next === mine.now) return;
    mine.now = next;
    sm.setAmbience(next, seconds);
  };
  const me = Symbol('hush');
  asked.set(me, level);
  light(into);
  const back = (): void => {
    if (asked.delete(me) && sm.ambience === mine.now) light(out);
  };
  fx.onDispose(back);
  return back;
}
