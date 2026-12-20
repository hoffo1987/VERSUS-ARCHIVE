export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Estimate a linear trim for themes with different mastering levels.
 *
 * Uses gated 400 ms active RMS windows (skipping silent blocks below −38 dBFS)
 * and clamps by both a dB adjustment window `[minDb, maxDb]` and sampled peak headroom.
 */
export function computeTrackNormalizeGain(
  buf: AudioBufferLike,
  targetRmsDb = -16.0,
  minDb = -14,
  maxDb = 8,
  peakCeiling = 0.88,
): number {
  const { numberOfChannels: nCh, length: len } = buf;
  if (len <= 0 || !nCh) return 1;

  const channels: Float32Array[] = [];
  for (let c = 0; c < nCh; c++) channels.push(buf.getChannelData(c));

  const win = Math.max(1, Math.floor(buf.sampleRate * 0.4));
  const gateSq = 10 ** (-38 / 10);
  // Keep the main-thread work bounded even for full-length local overrides.
  const step = Math.max(4, Math.ceil(len / 360000));
  let totalSq = 0;
  let activeSq = 0;
  let totalCount = 0;
  let activeCount = 0;
  let maxAbs = 0;

  for (let start = 0; start < len; start += win) {
    const end = Math.min(len, start + win);
    let blockSum = 0;
    for (const data of channels) {
      for (let i = start; i < end; i += step) {
        const s = data[i]!;
        const a = Math.abs(s);
        if (a > maxAbs) maxAbs = a;
        blockSum += s * s;
      }
    }
    // A final partial window contributes only for its actual duration.
    const count = nCh * Math.ceil((end - start) / step);
    totalSq += blockSum;
    totalCount += count;
    if (blockSum >= gateSq * count) {
      activeSq += blockSum;
      activeCount += count;
    }
  }

  const avgSq = activeCount ? activeSq / activeCount : totalSq / totalCount;
  if (avgSq <= 1e-10) return 1;

  const rmsDb = 10 * Math.log10(avgSq);
  const gainDb = Math.max(minDb, Math.min(maxDb, targetRmsDb - rmsDb));
  let gain = 10 ** (gainDb / 20);
  if (maxAbs > 0) gain = Math.min(gain, peakCeiling / maxAbs);
  return Math.max(0.05, Math.min(4, gain));
}
