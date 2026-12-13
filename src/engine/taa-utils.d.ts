// three ships TAAUtils without typings (r187): the part `Temporal` uses.
declare module 'three/addons/tsl/utils/TAAUtils.js' {
  /** Halton (2, 3) points in 0..1. */
  export function computeHaltonOffsets(length: number): [number, number][];
}
