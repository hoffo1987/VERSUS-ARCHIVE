import * as THREE from 'three/webgpu';
import { SHOT_TIME, type Performance } from './blocking';

const { PINCH, WEIGHT, FAIL, RELEASE, OPEN, CONTACT } = SHOT_TIME;

// The visible rig and the collision surfaces follow the same blocking.
// Sample either at any point in the take without disturbing the other.
export function posture(time: number, pose: Performance, figure: THREE.Object3D,
  chest?: THREE.Object3D, head?: THREE.Object3D) {
  const { float, brace, lift, strain, shake, rise, offer, fail, look, tilt, gather, climb, catchFall } = pose;
  figure.position.y = rise;
  // Keep his weight over the opposite hip as the upper body sweeps
  // under the working hand. Drift stops when the second arm takes hold.
  const bow = 1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.FIST - 0.55, SHOT_TIME.FIST + 0.182);
  const guard = (0.61 + 0.39 * look) * (1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.FIST, SHOT_TIME.FIST + 0.65));
  const sway = Math.sin(Math.PI * THREE.MathUtils.smoothstep(time, OPEN - 0.07, CONTACT - 0.04));
  figure.position.x = -0.081 * guard - 0.127 * sway + 0.037 * catchFall;
  figure.rotation.y = 0.184 * bow + Math.sin(time * 1.53) * 0.077 * float + (1 - float) * 0.058 + 0.263 * offer + 0.126 * fail - 0.136 * sway + 0.116 * catchFall - 0.04 * lift;
  figure.rotation.z = -0.168 * guard + Math.sin(time * 2.38) * 0.035 * float + 0.048 * strain + 0.082 * fail - 0.086 * offer + 0.081 * gather - 0.062 * catchFall + 0.032 * lift;
  figure.rotation.x = -0.07 * offer + 0.102 * fail - 0.08 * lift + 0.061 * gather - 0.078 * climb + 0.109 * catchFall;
  if (!head || !chest) return 0;
  const breath = Math.sin(time * 2.5) * 0.5 + 0.5;
  const close = THREE.MathUtils.smoothstep(time, PINCH, WEIGHT - 0.1) * (1 - THREE.MathUtils.smoothstep(time, FAIL, RELEASE + 0.3));
  chest.scale.set(1 + 0.021 * strain + 0.014 * breath, 1 + 0.035 * lift - 0.04 * strain + 0.012 * breath,
    1 + 0.054 * brace + 0.031 * breath);
  // His gaze reaches the rising hand before the forearm locks. Keep
  // the chin clear of the collar on the return to the iris close-up.
  const follow = THREE.MathUtils.smoothstep(time, SHOT_TIME.REVERSE + 0.073, SHOT_TIME.REVERSE + 1.77)
    * (1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.IRIS - 0.18, SHOT_TIME.EYES - 0.073));
  // Hold on the question, then let the chin follow the upward saccade.
  // The turn finishes before the two hands start to open.
  const vow = THREE.MathUtils.smoothstep(time, SHOT_TIME.EYES + 0.24, SHOT_TIME.IGNITION + 0.29)
    * (1 - THREE.MathUtils.smoothstep(time, OPEN - 0.15, OPEN + 1.036));
  head.position.y = 0.486 + 0.007 * breath - 0.017 * strain + 0.012 * lift - 0.014 * catchFall;
  head.rotation.x = (0.13 - 0.094 * look) * bow + 0.25 - 0.123 * look - 0.257 * tilt + shake * 0.026 - 0.156 * lift + strain * 0.208
    - brace * 0.153 + 0.019 * Math.sin(time * 1.73) - 0.146 * follow - 0.086 * vow;
  head.rotation.y = -(0.493 + 0.393 * look) * (1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.FIST - 0.28, SHOT_TIME.FIST + 0.93)) - 0.21 + 0.36 * look - 0.14 * float + Math.sin(time * 1.74) * 0.041
    - follow * (1.078 + 0.069 * Math.cos(3.43 * time)) - offer * 0.244 - 0.128 * fail - 0.953 * close + 0.344 * lift + 0.176 * sway - 0.185 * catchFall + 0.059 * vow;
  head.scale.setScalar(0.916);
  head.rotation.z = 0.168 * guard + (0.114 + 0.021 * look) * bow + Math.sin(time * 1.98) * 0.027 - 0.067 * strain + 0.265 * close + 0.092 * lift + 0.094 * follow + 0.076 * vow;
  // Pivot below the ear. The chin must clear the collar as he bows.
  head.position.x = 0.024 * Math.sin(head.rotation.y);
  head.position.z = 0.01 + 0.024 * Math.cos(head.rotation.y) + 0.061 * Math.sin(head.rotation.x);
  return close;
}

// Settle both simulations offscreen before the first street cut. Advancing
// by integer ticks avoids accumulating a phase error at 24, 60 or 144 fps.
export const SETTLE = SHOT_TIME.STREET - 0.69;
