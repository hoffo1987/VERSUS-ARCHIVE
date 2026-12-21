import type { FxScope } from '../../VFXManager';
import { SHOT_TIME } from './blocking';
import { cadence, interpolate, resume, type Batch, type Rig } from './dynamics';
import { SETTLE } from './kinematics';

export type Motion = ReturnType<typeof createMotion>;

// Each performance owns one worker. Never wait for it on the render path.
export function createMotion(fx: FxScope) {
  let worker: Worker | undefined;
  const queues = new Map<Rig['kind'], Batch[]>();
  function close() {
    worker?.terminate();
    worker = undefined;
  }
  fx.onDispose(() => { close(); queues.clear(); });
  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./motion.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = event => { event.preventDefault(); close(); };
      worker.onmessageerror = close;
      worker.onmessage = ({ data }: MessageEvent<Batch>) => queues.get(data.kind)?.push(data);
    } catch { close(); }
  }

  return (rig: Rig, display: Float32Array) => {
    const queue: Batch[] = [];
    queues.set(rig.kind, queue);
    try { worker?.postMessage(rig); } catch { close(); }
    const { dt, count } = cadence(rig.kind);
    let local: ReturnType<typeof resume> | undefined;
    let last = -1;
    return (time: number, visible: boolean) => {
      const first = last < 0, jump = !first && (time < last || time - last > 0.25);
      last = time;
      const phase = Math.max(0, (time - SETTLE) / dt);
      if (jump) local = undefined;
      if (!local) {
        while (queue.length > 1 && queue[1].start <= phase) {
          const used = queue.shift()!;
          if (time + 0.5 < SHOT_TIME.PUSH + 1 / 30) {
            try { worker?.postMessage(used, [used.data.buffer]); } catch { close(); }
          }
        }
        const block = queue[0];
        const from = block && phase - block.start;
        if (block && from >= 0 && from <= count) {
          if (visible) {
            const i = Math.min(count - 1, Math.floor(from));
            interpolate(display, from - i, block.data, display.length * i, block.data, display.length * (i + 1));
          }
          return first || jump;
        }
        // An uninterrupted take can continue from the newest buffered
        // state. For a seek well beyond that window, restart at the cut.
        const recover = block && from > count && (from - count) * dt < 0.25;
        local = resume(rig, phase * dt < 0.25 ? 0 : Math.floor(phase), recover ? block : undefined);
        queue.length = 0;
        queues.delete(rig.kind);
        if (!queues.size) close();
      }
      local(phase, visible ? display : undefined);
      return first || jump;
    };
  };
}
