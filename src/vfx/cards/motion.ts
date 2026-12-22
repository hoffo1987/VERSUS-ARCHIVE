import * as THREE from 'three/webgpu';
import type { Frame } from './Double';

/** Shapes of time for choreographies written as functions of it. All of them stay inside 0..1 unless they say so. */

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** How far `t` has gone from `a` to `b`: 0 before, 1 after. */
export const ramp = (t: number, a: number, b: number): number => (b <= a ? (t >= b ? 1 : 0) : clamp01((t - a) / (b - a)));

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export const easeIn = (x: number, p = 2): number => clamp01(x) ** p;
export const easeOut = (x: number, p = 2): number => 1 - (1 - clamp01(x)) ** p;
export const easeInOut = (x: number, p = 2): number => {
  const t = clamp01(x);
  return t < 0.5 ? 0.5 * (2 * t) ** p : 1 - 0.5 * (2 - 2 * t) ** p;
};
/** Arrives, passes by `over`, comes back. */
export const backOut = (x: number, over = 1.7): number => {
  const t = clamp01(x) - 1;
  return 1 + (over + 1) * t * t * t + over * t * t;
};
/** Draws back before it leaves. */
export const backIn = (x: number, over = 1.7): number => {
  const t = clamp01(x);
  return (over + 1) * t * t * t - over * t * t;
};
/** Up and down again: 0 at both ends, 1 half way. */
export const bump = (x: number): number => Math.sin(clamp01(x) * Math.PI);
/** A blow and its fading: 1 at once, then down (`k` = how fast). */
export const decay = (t: number, k: number): number => (t < 0 ? 0 : Math.exp(-t * k));
/** Time seen by a machine that moves `hz` times a second. */
export const steps = (t: number, hz: number): number => Math.floor(t * hz + 1e-6) / hz;

/** A number of its own for every pair, 0..1. */
export const hash = (a: number, b = 0): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A point thrown from `a` to `b` over a height `apex` (absolute). */
export function arc(a: THREE.Vector3, b: THREE.Vector3, apex: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  const cy = 2 * apex - (a.y + b.y) / 2;
  out.x = mix(a.x, b.x, t);
  out.z = mix(a.z, b.z, t);
  out.y = u * u * a.y + 2 * u * t * cy + t * t * b.y;
  return out;
}

/** The whole slab thrown from `a` to `b`: straight on the plan, over `apex`, turning by the shortest way. */
export function arcFrame(a: Frame, b: Frame, apex: number, t: number, out: Frame, turnBy = t): Frame {
  arc(a.p, b.p, apex, t, out.p);
  out.q.slerpQuaternions(a.q, b.q, turnBy);
  out.s = mix(a.s, b.s, t);
  return out;
}

/** A quadratic curve through a control point. */
export function curve(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  out.x = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
  out.y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
  out.z = u * u * a.z + 2 * u * t * c.z + t * t * b.z;
  return out;
}
