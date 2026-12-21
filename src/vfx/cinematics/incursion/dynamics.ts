import { performanceAt } from './blocking';
import { simulateCloth, CLOTH_HZ } from './drape';
import { simulateLocks, HAIR_HZ, type Strand } from './locks';
import { SETTLE } from './kinematics';

export type Rig =
  | { kind: 'cloth'; width: number; height: number }
  | { kind: 'hair'; rest: Float32Array; guides: Strand[] };

export interface Batch {
  kind: Rig['kind'];
  start: number;
  data: Float32Array<ArrayBuffer>;
}

// A batch spans 1/30 s. Include both ends so the viewer only needs one
// buffer to interpolate. Retain the final Verlet velocity for a handoff.
// Hair is already in head space. Cloth needs its old pose transformed
// into the current shoulder frame, so it gets one additional slot.
export function cadence(kind: Rig['kind']) {
  const hz = kind === 'hair' ? HAIR_HZ : CLOTH_HZ;
  const count = hz / 30;
  return { dt: 1 / hz, count, previous: kind === 'hair' ? count - 1 : count + 1 };
}

export function simulation(rig: Rig) {
  const { current, previous, integrate } = rig.kind === 'hair'
    ? simulateLocks(rig.guides, rig.rest) : simulateCloth(rig.width, rig.height);
  const { dt } = cadence(rig.kind);
  function step(index: number, reset = false) {
    const t = SETTLE + index * dt;
    integrate(t, performanceAt(t), reset);
  }
  return { current, previous, step };
}

// On a cold seek or a missed deadline, finish on the main thread. Resume
// from the last complete pair of poses, with the same integer tick times.
export function resume(rig: Rig, index: number, checkpoint?: Batch) {
  const { current, previous, step } = simulation(rig);
  const { count, previous: slot } = cadence(rig.kind);
  const size = current.length;
  const before = new Float32Array(size);
  let tick = checkpoint ? checkpoint.start + count : index;
  step(tick, true);
  if (checkpoint) {
    current.set(checkpoint.data.subarray(count * size, (count + 1) * size));
    previous.set(checkpoint.data.subarray(slot * size, (slot + 1) * size));
  }
  before.set(current);
  return (phase: number, out?: Float32Array) => {
    while (tick < phase - 1e-8) {
      before.set(current);
      step(++tick);
    }
    if (out) interpolate(out, phase + 1 - tick, before, 0, current, 0);
  };
}

export function interpolate(out: Float32Array, ratio: number,
  a: Float32Array, i: number, b: Float32Array, j: number) {
  const r = Math.max(0, Math.min(1, ratio));
  for (let k = 0; k < out.length; k++) out[k] = a[i + k] + (b[j + k] - a[i + k]) * r;
}
