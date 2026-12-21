import { cadence, simulation, type Rig, type Batch } from './dynamics';

function producer(rig: Rig) {
  const { kind } = rig;
  const { count, previous: slot } = cadence(kind);
  const { current, previous, step } = simulation(rig);
  const size = current.length;
  let start = 0;
  step(0, true);
  return (data = new Float32Array((Math.max(slot, count) + 1) * size)) => {
    data.set(current);
    for (let i = 1; i <= count; i++) {
      step(start + i);
      data.set(current, i * size);
    }
    if (slot > count) data.set(previous, slot * size);
    const batch: Batch = { kind, start, data };
    self.postMessage(batch, { transfer: [data.buffer] });
    start += count;
  };
}

const make = new Map<Rig['kind'], ReturnType<typeof producer>>();
self.onmessage = ({ data }: MessageEvent<Rig | Batch>) => {
  if ('start' in data) {
    make.get(data.kind)?.(data.data);
  } else {
    const generate = producer(data);
    make.set(data.kind, generate);
    // Half a second of lead. Recycled buffers are the only signal to
    // continue, so pausing or staging an entrance bounds CPU and memory.
    for (let i = 0; i < 15; i++) generate();
  }
};
