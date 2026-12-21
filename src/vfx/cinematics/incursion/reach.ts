import * as THREE from 'three/webgpu';
import { SHOT_TIME, type Performance } from './blocking';

const { smoothstep: smooth, lerp } = THREE.MathUtils;
const { RISE, REVERSE, IRIS, OPEN, REACH, CONTACT, PINCH, WEIGHT, FAIL, RELEASE, PUSH } = SHOT_TIME;

// A two-bone chain. Specify the target and the plane in which the arm
// folds. This keeps both segments at their anatomical length. Pose the
// hand independently so a change in elbow flexion never flips a palm.
export function makeReach(side: number, shoulder: THREE.Bone, elbow: THREE.Bone, hand: THREE.Object3D) {
  const end = new THREE.Vector3(), origin = new THREE.Vector3(), aim = new THREE.Vector3();
  const wrist = new THREE.Vector3(), pole = new THREE.Vector3(), target = new THREE.Vector3();
  const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
  const base = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -side * Math.PI / 2);
  const twist = new THREE.Quaternion(), frame = new THREE.Matrix4();
  const joint = new THREE.Quaternion(), distal = new THREE.Quaternion(), local = new THREE.Quaternion();
  shoulder.position.set(side * 0.223, 0.267, 0);
  elbow.position.y = 0.305;
  hand.position.y = 0.25;
  const upper = elbow.position.y, lower = hand.position.y;
  return (time: number, pose: Performance) => {
    const { brace, float, strain, shake, lift, offer, fail, gather, climb, catchFall } = pose;
    const { effort } = pose;
    const breath = Math.sin(time * 2.5) * 0.5 + 0.5;
    shoulder.position.y = 0.267;
      const rest = Math.PI - 0.138 - 0.313 * effort - 0.736 * float - 0.037 * breath;
      // Draw the forearm in as the digits close, ending just clear of
      // the outer thigh panel. The opposite arm settles behind the hip.
      const cock = effort * (1 - float);
      shoulder.position.z = (side > 0 ? -0.131 : -0.019) * cock;
      shoulder.rotation.set(-0.116 + 0.34 * float + (side < 0 ? 0.194 : 0.097) * cock, 0, -side * rest);
      elbow.rotation.set((1 - float) * (0.373 + effort * (side < 0 ? 0.326 : -0.163)), 0,
        side * (-0.15 - (side < 0 ? 1.061 : 0.47) * effort + float * 1.54), 'ZXY');
      hand.rotation.set(-0.096 + 0.23 * float - 0.14 * effort * (1 - float),
        -side * (0.67 - 0.16 * float) + (side < 0 ? 0.181 * cock : 0), side * (0.26 - 0.31 * float), 'ZXY');
    const raised = side < 0 ? offer : 0;
    const take = smooth(time, RISE + 0.59, REVERSE - 0.025);
    if (!take) return;
    const unfolding = smooth(time + side * 0.34, OPEN + 0.59, CONTACT - 0.59);
    const reach = Math.sin(Math.PI * smooth(time, OPEN - 0.96, REACH + 1.16));
    const hold = smooth(time, PINCH + 0.22, WEIGHT - 0.02) * (1 - smooth(time, FAIL, RELEASE + 0.41));
    const forward = side < 0 ? hold : 0;
    const heave = Math.sin(Math.PI * smooth(time - side * 0.106, RELEASE - 0.12, PUSH - 0.58));
    // The right hand catches first. When the shoulders lock, roll the
    // wrists back and let the palms face the underside of the wave.
    const cup = smooth(time - side * 0.119, RELEASE + 0.04, PUSH - 0.79);
    const extension = smooth(time, PUSH - 0.71, PUSH);
    // Let the load roll into the elbows before the last thrust. The
    // palm on screen left catches it first and remains a little higher.
    const recoil = smooth(time - side * 0.108, RELEASE + 0.263, RELEASE + 1.41) * (1 - 0.843 * extension);
    const swing = 0.035 * Math.sin(time * 2.76 + side * 0.93);
    const impulse = Math.exp(-(((time - CONTACT - 0.212) / 0.16) ** 2));
    shoulder.position.y = 0.267 + 0.013 * float + 0.014 * brace - 0.023 * strain + 0.017 * lift - 0.018 * catchFall - (0.023 + side * 0.015) * recoil;
    shoulder.position.z = forward * 0.033;
    origin.copy(shoulder.position);
    // Gather both arms from the sides, offer a single hand to the skyline,
    // lose height at contact, twist the shoulder forward, then lift together.
    target.set(side * (0.569 + 0.065 * reach + swing), 0.104 + swing * side + 0.08 * reach, 0.212 + 0.064 * reach);
    target.lerp(end.set(side * (0.697 + 0.047 * strain - 0.073 * lift + 0.045 * heave - 0.043 * extension),
      0.505 - 0.17 * strain + 0.048 * lift + 0.039 * heave + (0.024 - 0.055 * cup) * side
        + 0.073 * extension + swing * 0.41,
      0.101 + 0.096 * strain + 0.037 * lift + 0.057 * side - 0.044 * extension), unfolding);
    // On the preparatory breath draw the left wrist down and in.
    // The high wrist yields an instant later, on the second pressure front.
    const lag = side > 0 ? gather : 0;
    target.x -= side * (0.079 * lag + 0.027 * climb + 0.034 * recoil);
    target.y -= (0.155 + 0.027 * side) * recoil;
    target.z += (0.025 + 0.023 * side) * recoil;
    target.y += 0.046 * climb - 0.208 * lag - (side > 0 ? 0.021 : 0.063) * catchFall;
    target.z += 0.134 * gather + 0.107 * (side < 0 ? catchFall : 0);
    // The wrist turns as he measures the gap, then catches and hangs
    // for a beat, with empty sky still separating the tips and the rim.
    const recoilWrist = smooth(time, IRIS - 0.91, IRIS - 0.046)
      * (1 - smooth(time, IRIS, OPEN - 0.47));
    target.lerp(end.set(-0.484 - 0.015 * recoilWrist, 0.55 + swing * 0.46 - 0.057 * recoilWrist,
      0.357 + 0.031 * recoilWrist), raised);
    target.lerp(end.set(-0.459 + 0.042 * fail, 0.355 + 0.028 * fail, 0.438 - 0.013 * fail), forward);
    target.x += side * (0.009 * shake * (1 - 0.77 * forward) - 0.025 * impulse);
    target.y += 0.006 * shake * (1 - 0.59 * forward) - 0.063 * impulse;
    // The upward lunge has two beats. Catch and yield at one shoulder,
    // the second wrist trailing by a forearm. Drive both hands up together
    // as he extends his spine. The pole follows the same arc as the target.
    const arch = smooth(time - side * 0.096, RELEASE + 0.34, PUSH - 0.908);
    const thrust = smooth(time - side * 0.031, PUSH - 0.589, PUSH);
    if (side < 0) end.set(-0.583 + 0.035 * thrust, 0.595 + 0.106 * thrust, -0.14 + 0.099 * thrust);
    else end.set(0.634 + 0.002 * thrust, 0.269 + 0.353 * thrust, -0.08 + 0.193 * thrust);
    end.y += 0.012 * Math.sin(time * 6.1 + side);
    target.lerp(end, arch);
    aim.subVectors(target, origin);
    const d = THREE.MathUtils.clamp(aim.length(), 0.09, upper + lower - 0.0007);
    aim.normalize();
    wrist.copy(origin).addScaledVector(aim, d);
    pole.set(side * (0.63 + 0.43 * forward - 0.294 * recoil), -1.02, -0.42 - 0.19 * forward - 1.307 * recoil);
    if (side < 0) end.set(0.122 + 0.82 * thrust, -1.02, -0.672 - 0.161 * thrust);
    else end.set(-0.194 - 0.261 * thrust, -1.02, -0.519 - 0.752 * thrust);
    pole.lerp(end, arch);
    pole.addScaledVector(aim, -aim.dot(pole)).normalize();
    const along = (upper * upper - lower * lower + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(0, upper * upper - along * along));
    const hinge = end.copy(origin).addScaledVector(aim, along).addScaledVector(pole, off);
    x.set(side, 0, 0);
    y.subVectors(hinge, origin).normalize();
    joint.setFromUnitVectors(x, y).multiply(base);
    z.subVectors(wrist, hinge).normalize();
    distal.setFromUnitVectors(y, z).multiply(joint);
    shoulder.quaternion.slerp(joint, take);
    elbow.quaternion.slerp(local.copy(joint).invert().multiply(distal), take);

    const tremble = shake * (0.039 - 0.022 * forward);
    y.set(side * (0.81 - 0.55 * unfolding + tremble),
      lerp(0.35 + reach * 0.33 - lag * 0.67, 0.94, unfolding), 0.31 - 0.46 * unfolding);
    y.lerp(end.set(side * (0.544 - 0.269 * extension), 0.827, 0.197 + 0.041 * side), cup);
    y.lerp(end.set(-0.089 + 0.024 * swing - 0.146 * recoilWrist, 1, 0.285 + 0.214 * recoilWrist), raised);
    y.lerp(end.set(-0.108 + tremble, 1, -0.153 + 0.137 * fail), forward).normalize();
    z.set(-side * 0.24, -0.37 - 0.57 * brace, -0.94 + 0.29 * brace);
    z.lerp(end.set(side * 0.496, -0.92, -0.732 + 0.073 * side), cup);
    z.lerp(end.set(0.042 - 0.068 * recoilWrist, -0.22, -1), raised);
    z.lerp(end.set(0.153 + tremble, -0.187, -0.941), forward);
    x.crossVectors(y, z).normalize();
    z.crossVectors(x, y);
    twist.setFromRotationMatrix(frame.makeBasis(x, y, z));
    hand.quaternion.slerp(local.copy(distal).invert().multiply(twist), take);
  };
}
