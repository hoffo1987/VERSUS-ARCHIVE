/**
 * Bakes the grade's LUTs off the main thread: a tenth of a second each, more for the displays' inverse, and all
 * of them wanted at boot. Asked for a list of jobs, it answers one message per bake, in the order asked.
 */
import { toHalf } from './color';
import { LOOKS, bake, bakeInverse, type Moment } from './looks';

export type BakeRequest = { jobs: (Moment | 'inverse')[] };
export type BakeReply = { job: Moment; data: Uint8Array } | { job: 'inverse'; data: Uint16Array };

// the worker's own global, typed by hand (the project's lib is the page's)
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<BakeRequest>) => void) | null;
  postMessage(message: BakeReply, transfer: Transferable[]): void;
};
scope.onmessage = (e: MessageEvent<BakeRequest>) => {
  for (const job of e.data.jobs) {
    if (job === 'inverse') {
      const f = bakeInverse();
      const data = new Uint16Array(f.length);
      for (let i = 0; i < f.length; i++) data[i] = toHalf(f[i]!);
      scope.postMessage({ job, data } satisfies BakeReply, [data.buffer]);
    } else {
      const data = bake(LOOKS[job]);
      scope.postMessage({ job, data } satisfies BakeReply, [data.buffer]);
    }
  }
};
