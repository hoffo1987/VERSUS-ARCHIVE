import { MathUtils, type Vector3 } from 'three/webgpu';

// Seconds on the entrance timeline. Every beat has its own lens, pose and
// sound cues. Offscreen action continues through the cutaways.
export const SHOT_TIME = {
  STREET: 3.7, FIST: 6.24, BOOTS: 8, RISE: 8.5,
  REVERSE: 10.58, IRIS: 13.96, EYES: 15.77, IGNITION: 17.13,
  OPEN: 18.38, REACH: 21.16, CONTACT: 22.76, PINCH: 24,
  WEIGHT: 25.63, FAIL: 27.1, RELEASE: 28.56, PUSH: 31.02,
  RETURN: 35.55, LAND: 36.3, END: 38.46,
} as const;

const smooth = MathUtils.smoothstep;
const { STREET, FIST, BOOTS, RISE, REVERSE, IRIS, EYES, IGNITION, OPEN, REACH, CONTACT,
  PINCH, WEIGHT, FAIL, RELEASE, PUSH } = SHOT_TIME;
// The same setting sun is visible on the second horizon, in the
// hair and in the moving folds of the train. Its coordinates are
// measured on the avenue set before the global cinematic scale.
export function counterSun(time: number, position: Vector3) {
  const phase = smooth(time, REVERSE - 0.35, IRIS + 0.68);
  position.set(1.948, 2.315 - 0.594 * phase, 4.84);
  return phase;
}

export function counterKey(time: number, direction: Vector3) {
  counterSun(time, direction);
  direction.y -= 0.2; // The hovering actor's head is just above the set origin.
  return direction.normalize();
}

export function performanceAt(t: number) {
  const float = smooth(t, RISE, REVERSE - 0.05);
  const hover = float * (0.023 * Math.sin(t * 2.71) + 0.008 * Math.cos(t * 4.17));
  const ignition = smooth(t, IGNITION - 0.48, IGNITION + 0.17);
  const brace = smooth(t, OPEN - 0.42, CONTACT - 0.23);
  const load = smooth(t, CONTACT - 0.11, CONTACT + 0.41);
  const lift = smooth(t, RELEASE, PUSH - 0.44);
  const recoil = Math.exp(-(((t - CONTACT - 0.19) / 0.18) ** 2));
  const fail = smooth(t, WEIGHT - 0.24, FAIL + 0.62) * (1 - smooth(t, RELEASE - 0.17, RELEASE + 0.8));
  const strain = (0.61 * recoil + 0.22 * load + 0.78 * smooth(t, PINCH, FAIL + 0.33)) * (1 - lift);
  // The wrist is much closer to the lens than the face during the
  // pressure shot. Let him stabilise it for a breath, then lose the
  // hold in two short pulses instead of sustaining a full-body tremor.
  const close = smooth(t, PINCH, WEIGHT) * (1 - smooth(t, FAIL + 0.42, RELEASE));
  const slip = Math.exp(-(((t - FAIL - 0.07) / 0.191) ** 2))
    + 0.62 * Math.exp(-(((t - FAIL - 0.419) / 0.095) ** 2));
  const beat = Math.sin(t * 35) + 0.32 * Math.sin(t * 48);
  const shake = (beat * (1 - 0.678 * close) + close * slip * 0.42 * Math.sin(t * 23)) * strain;
  const heat = 0.018 * float + 0.982 * ignition - 0.37 * strain;
  const wind = 0.1 + 0.32 * smooth(t, STREET, RISE) + 0.25 * float + 0.12 * ignition + 0.16 * brace
    - 0.36 * strain + 0.05 * lift;
  // Sink a little as he gathers the weight. The torso leads the rescue
  // and the knees follow a fraction later. Let gravity win the first exchange.
  const gather = smooth(t, OPEN - 0.08, OPEN + 1.32) * (1 - smooth(t, OPEN + 1.36, REACH + 0.1));
  const climb = smooth(t, OPEN + 1.237, CONTACT - 0.32) * (1 - smooth(t, PINCH, WEIGHT - 0.06));
  const catchFall = Math.exp(-(((t - CONTACT - 0.365) / 0.26) ** 2));
  const drive = 0.194 * climb - 0.081 * gather - 0.128 * catchFall;
  const rise = -0.673 + 0.421 * float + hover + drive - 0.177 * strain + 0.38 * lift + 0.006 * shake * (1 - 0.77 * fail);
  // His right hand opens first. On the reverse its fingertips lead the eye
  // to the horizon. The opposite arm only comes up once he has made his choice.
  const offer = smooth(t, REVERSE - 0.19, IRIS - 0.46) * (1 - smooth(t, OPEN - 0.38, REACH));
  const spread = smooth(t, REACH - 1.3, CONTACT - 0.38);
  const effort = smooth(t, FIST + 0.24, BOOTS - 0.35);
  const look = smooth(t, STREET + 0.66, FIST + 0.24);
  const tilt = smooth(t, REVERSE - 0.35, REVERSE + 1.3) - 0.27 * smooth(t, IRIS + 0.66, EYES);
  return { float, brace, load, lift, strain, shake, heat, wind, rise, spread, offer, fail, effort, look, tilt, gather, climb, catchFall };
}
export type Performance = ReturnType<typeof performanceAt>;

// The apex sags under the load, then breaks free on the last extension.
// The discharge and the light it casts share the same world-space height.
export function archHeight(time: number) {
  const { RELEASE, PUSH } = SHOT_TIME;
  const rise = smooth(time, RELEASE, RELEASE + 1.13);
  const sag = smooth(time, RELEASE + 1.17, PUSH - 0.557);
  const surge = smooth(time, PUSH - 0.51, PUSH - 0.03);
  return 0.183 * rise - 0.089 * sag + 0.684 * surge;
}
