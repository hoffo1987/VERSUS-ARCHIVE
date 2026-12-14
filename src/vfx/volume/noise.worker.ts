/** Bakes the volumes' noise off the main thread (a few hundred milliseconds of maths, wanted at boot). */
import { bakeVolumeNoise } from './noise';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<unknown>) => void) | null;
  postMessage(message: Uint8Array, transfer: Transferable[]): void;
};
scope.onmessage = () => {
  const data = bakeVolumeNoise();
  scope.postMessage(data, [data.buffer]);
};
