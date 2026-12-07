export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Compute a ReplayGain-style linear gain multiplier so tracks with wildly varying
 * mastering loudness (−24 LUFS orchestral to −4 LUFS modern rock) play evenly
 * without clipping or drowning out game SFX.
 *
 * Uses gated 400 ms active RMS windows (skipping silent blocks below −38 dBFS)
 * and clamps by both a dB adjustment window `[minDb, maxDb]` and peak headroom `peakCeiling`.
 */
export function computeTrackNormalizeGain(
  buf: AudioBufferLike,
  targetRmsDb = -16.0,
  minDb = -14,
  maxDb = 8,
  peakCeiling = 0.88,
): number {
  const nCh = Math.max(1, buf.numberOfChannels);
  const len = buf.length;
  if (len <= 0) return 1;

  const channels: Float32Array[] = [];
  for (let c = 0; c < nCh; c++) channels.push(buf.getChannelData(c));

  const win = Math.max(1, Math.floor(buf.sampleRate * 0.4));
  const gateSq = 10 ** (-38 / 10);
  const allBlocks: number[] = [];
  const activeBlocks: number[] = [];
  let maxAbs = 0;

  for (let start = 0; start < len; start += win) {
    const end = Math.min(len, start + win);
    let blockSum = 0;
    let blockCount = 0;
    for (let i = start; i < end; i += 4) {
      for (let c = 0; c < nCh; c++) {
        const s = channels[c]![i]!;
        const a = s < 0 ? -s : s;
        if (a > maxAbs) maxAbs = a;
        blockSum += s * s;
        blockCount++;
      }
    }
    if (blockCount > 0) {
      const sq = blockSum / blockCount;
      allBlocks.push(sq);
      if (sq >= gateSq) activeBlocks.push(sq);
    }
  }

  const chosen = activeBlocks.length > 0 ? activeBlocks : allBlocks;
  if (chosen.length === 0) return 1;
  let totalSq = 0;
  for (const sq of chosen) totalSq += sq;
  const avgSq = totalSq / chosen.length;
  if (avgSq <= 1e-10) return 1;

  const rmsDb = 10 * Math.log10(avgSq);
  const gainDb = Math.max(minDb, Math.min(maxDb, targetRmsDb - rmsDb));
  let gain = 10 ** (gainDb / 20);
  if (maxAbs > 0) gain = Math.min(gain, peakCeiling / maxAbs);
  return Math.max(0.05, Math.min(4, gain));
}
