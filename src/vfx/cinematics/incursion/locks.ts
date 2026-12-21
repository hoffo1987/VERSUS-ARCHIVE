import * as THREE from 'three/webgpu';
import { SHOT_TIME, type Performance } from './blocking';
import { posture } from './kinematics';

const { smoothstep: smooth, clamp } = THREE.MathUtils;
const { STREET, FIST, REVERSE, IRIS, EYES, OPEN, CONTACT, WEIGHT, FAIL, RELEASE } = SHOT_TIME;
export const GUIDE_POINTS = 31;
const COUNT = GUIDE_POINTS;
export const HAIR_HZ = 90;
const DT = 1 / HAIR_HZ;
export interface Strand {
  phase: number;
  give: number;
  radius: number;
}

export function simulateLocks(guides: Strand[], rest: Float32Array) {
  const now = new Float32Array(rest.length), prev = new Float32Array(rest.length);
  const point = new THREE.Vector3();
  // Transform head-local millimetres into the standing collar's frame.
  // Its upper radius is 93 x 76 mm, opening to 167 x 139 at the base.
  // Project along the sloping normal: the heavy ends can slide up the
  // piping when the head dips or turns, then drop behind the placket.
  const toCollar = new THREE.Matrix4(), toHead = new THREE.Matrix4();
  function slide(k: number, radius: number) {
    point.fromArray(now, k).applyMatrix4(toCollar);
    const { x, y, z } = point;
    if (y > 449 || Math.abs(x) > 217 || Math.abs(z) > 182) return;
    const d = Math.sqrt(x * x + 1.441 * z * z + 0.0001);
    // Round off the base into the shoulders. Using the derivative
    // of the profile avoids a kick when a tip crosses the seam.
    const blend = clamp((y - 309) / 46, 0, 1);
    const slope = blend + 0.028 * Math.max(0, y - 413);
    const r = 183.5 - 23 * blend * blend - Math.max(0, y - 355)
      - 0.014 * Math.max(0, y - 413) ** 2;
    const penetration = r + 6.09 + 0.67 * radius - d;
    if (penetration <= 0) return;
    const nx = x / d, nz = 1.441 * z / d;
    const correction = penetration / (nx * nx + nz * nz + slope * slope);
    point.set(x + nx * correction, y + slope * correction, z + nz * correction);
    point.applyMatrix4(toHead).toArray(now, k);
  }
  let yaw = 0, swivel = 0;
  function step(t: number, wind: number, lift: number, strain: number) {
    // At the cut from the pavement the camera faces back down the
    // avenue. The same crosswind is also applied to the cloak.
    const reverse = smooth(t, REVERSE - 0.81, REVERSE + 0.52) * (1 - smooth(t, IRIS, EYES - 0.12));
    const gust = 0.38 + 0.74 * wind + 0.19 * lift + 0.536 * reverse + 0.11 * smooth(t, OPEN, CONTACT) + 0.32 * strain;
    // The gust along the avenue peaks as he raises his eyes. The wave
    // rolls behind the windward ear and lifts the opposite tips forward.
    const sweep = smooth(t, STREET - 0.19, STREET + 1.37) * (1 - smooth(t, FIST - 0.23, FIST + 0.46));
    // The compressed front rolls the loose hair forward of the ear,
    // leaving a few windward curls in the light as the wrist descends.
    const recoil = smooth(t, WEIGHT - 0.71, WEIGHT + 0.36) * (1 - smooth(t, FAIL + 0.34, RELEASE - 0.09));
    // The compressed air divides at the temple. The top layer flows
    // over the crown. The heavier length behind the ear streams back
    // and down, leaving the clumps in the part free to whip forward.
    const roll = smooth(t, WEIGHT - 0.62, WEIGHT + 0.34)
      * (1 - smooth(t, RELEASE - 0.24, RELEASE + 0.44));
    const across = (2 * reverse - 1) * (0.83 + 0.154 * Math.sin(t * 3.14) - 0.14 * Math.cos(t * 5.41))
      - 0.611 * sweep - 0.406 * recoil;
    const rush = 0.443 * Math.exp(-(((t - REVERSE - 1.35) / 0.58) ** 2));
    const surge = rush + 0.36 * Math.exp(-(((t - CONTACT - 0.15) / 0.289) ** 2))
      + 0.65 * Math.exp(-(((t - RELEASE - 0.371) / 0.59) ** 2));
    for (let r = 0; r < guides.length; r++) {
      const { phase, give, radius } = guides[r];
      const start = r * 4 * COUNT;
      const pressure = give * (gust + surge);
      const heavy = smooth(radius, 1.2, 6.3);
      const crown = smooth(rest[start + 1], 48, 73) * smooth(rest[start + 2], 62, 92);
      const back = roll * heavy * (0.669 - 0.424 * crown);
      const liftBank = roll * (0.119 + 0.671 * heavy) * crown;
      const gustPhase = 5.05 * t - phase;
      const wide = 0.82 + 0.15 * Math.cos(gustPhase * 0.62);
      const flank = 1 - smooth(rest[start], -34, 18);
      for (let i = 2; i < COUNT; i++) {
        const k = start + i * 4;
        const u = i / (COUNT - 1);
        const fixed = 1 - smooth(u, 0.23, 0.835);
        const tail = pressure * (1 - fixed) * (0.36 + 0.64 * u);
        const x = now[k], y = now[k + 1], z = now[k + 2];
        const wave = Math.sin(gustPhase - u * 11.6) + 0.46 * Math.cos(9.3 * t + phase - u * 18);
        const lee = smooth(rest[k] * across, -112, 90);
        const swing = 0.029 * fixed + 0.011;
        const strength = tail * swing;
        const vx = (x - prev[k]) * 0.873;
        const vy = (y - prev[k + 1]) * 0.873;
        const vz = (z - prev[k + 2]) * 0.873;
        // The leeward side flows outwards. The windward side streams
        // behind the ears, clear of the cheekbones even on a head turn.
        now[k] = x + vx + (rest[k] - x) * swing
          + strength * (across * (73 + 128 * lee) * wide + 27 * wave - swivel * z + 36 * reverse - 32 * sweep
            + back * (123 * lee + 26 * flank) + liftBank * 53);
        now[k + 1] = y + vy + (rest[k + 1] - y) * swing
          + strength * (31 + 34 * lee + 28 * surge + 36 * wave + 2 * strain + sweep * (28 * lee + 26 * wave) + recoil * (34 * lee + 21 * wave)
            + liftBank * (72 * lee + 24 * wave) - back * (43 * lee + 48 * flank));
        now[k + 2] = z + vz + (rest[k + 2] - z) * swing
          + strength * (-16 - 83 * (1 - lee) - 16 * wave + swivel * x - reverse * (31 + 23 * lee)
            + sweep * (124 * lee - 58) + recoil * (143 * lee - 41 + 32 * wave)
            - back * (124 * lee + 43 * flank) - liftBank * 76 * lee);
        prev[k] = x;
        prev[k + 1] = y;
        prev[k + 2] = z;
      }
      // Restore curvature before enforcing length. This couples the
      // deflection of adjacent segments without straightening the curl.
      for (let i = 2; i < COUNT - 1; i++) {
        const k = start + i * 4;
        const w = rest[k + 3] / Math.max(0.1, rest[k + 3] + rest[k + 7]);
        for (let c = k; c < k + 3; c++) {
          const a = now[c - 4] - rest[c - 4], b = now[c + 4] - rest[c + 4];
          now[c] += (a + (b - a) * w - now[c] + rest[c]) * 0.092;
        }
      }
      // Distance constraints, one pinned end. Reproject any point which
      // entered the head onto the ellipsoid before continuing down the curl.
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 2; i < COUNT; i++) {
          const k = start + i * 4;
          // Limit the turn of successive tangents with a two-segment
          // distance constraint. Let the root follow the scalp.
          if (i > 3 && pass < 2) {
            const x = now[k] - now[k - 8], y = now[k + 1] - now[k - 7], z = now[k + 2] - now[k - 6];
            const span = 0.937 * (rest[k + 3] + rest[k - 1]);
            const tilt = x * x + y * y + z * z;
            if (tilt < span * span) {
              const factor = 0.349 * (span / Math.max(0.001, Math.sqrt(tilt)) - 1);
              now[k] += factor * x;
              now[k + 1] += factor * y;
              now[k + 2] += factor * z;
              now[k - 8] -= factor * x;
              now[k - 7] -= factor * y;
              now[k - 6] -= factor * z;
            }
          }
          const dx = now[k] - now[k - 4], dy = now[k + 1] - now[k - 3], dz = now[k + 2] - now[k - 2];
          const error = 1 - rest[k + 3] / Math.max(0.1, Math.sqrt(dx * dx + dy * dy + dz * dz));
          const back = pass === 2 || i === 2 ? 0 : 0.41;
          now[k - 4] += dx * error * back;
          now[k - 3] += dy * error * back;
          now[k - 2] += dz * error * back;
          now[k] -= dx * error * (1 - back);
          now[k + 1] -= dy * error * (1 - back);
          now[k + 2] -= dz * error * (1 - back);
          const a = now[k] / 100, b = now[k + 1] / 137, c = now[k + 2] / 128;
          const distance = a * a + b * b + c * c;
          if (distance < 1 && distance > 0.1 && i > 6) {
            const ratio = 1 / Math.sqrt(distance);
            now[k] *= ratio;
            now[k + 1] *= ratio;
            now[k + 2] *= ratio;
          }
          // Both ears project beyond the skull. Roll the locks over
          // the helix, leaving clearance for their finer outer hairs.
          if (i > 4 && Math.abs(now[k]) > 79 && Math.abs(now[k + 2]) < 43) {
            const v = (now[k + 1] + 10) / 47;
            const u = (now[k + 2] - 6 + v * 3.9) / 34;
            const pinna = 1 - u * u - v * v;
            if (pinna > 0) {
              // Fade the outer pad into the skull. A flat offset at
              // pinna = 0 catches the temple hairs as they slide past.
              const edge = 85 + 13 * smooth(pinna, 0, 0.38)
                + (14.6 + 0.36 * guides[r].radius) * pinna * pinna;
              if (Math.abs(now[k]) < edge) now[k] = now[k] < 0 ? -edge : edge;
            }
          }
          if (i > 5 && now[k + 1] < 16) slide(k, guides[r].radius);
        }
      }
    }
  }
  const actor = new THREE.Object3D(), skull = new THREE.Object3D(), trunk = new THREE.Object3D();
  function integrate(t: number, pose: Performance, reset: boolean) {
    posture(t, pose, actor, trunk, skull);
    trunk.updateMatrix();
    skull.updateMatrix();
    const turn = skull.rotation.y;
    if (reset) {
      now.set(rest);
      prev.set(rest);
      yaw = turn;
      return;
    }
    toCollar.copy(trunk.matrix).invert().multiply(skull.matrix);
    toCollar.elements[12] *= 1000;
    toCollar.elements[13] *= 1000;
    toCollar.elements[14] *= 1000;
    toHead.copy(toCollar).invert();
    swivel = clamp((turn - yaw) * 0.092 / DT, -0.78, 0.78);
    yaw = turn;
    step(t, pose.wind, pose.lift, pose.strain);
  }
  return { current: now, previous: prev, integrate };
}
