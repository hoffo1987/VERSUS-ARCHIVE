/** A cue may start in the future and may be cancelled before it ever sounds. */
interface Dip {
  start: number;
  end: number;
  level: number;
  attack: number;
  release: number;
}

/**
 * Draw the quietest requested level on the audio clock. A short hard hit inside
 * a long entrance recovers to the entrance level, then to the full music mix.
 * setTargetAtTime continues from the current gain even mid-attack or release.
 */
export class MusicDucking {
  private readonly dips = new Set<Dip>();
  private depth = 1;

  constructor(private readonly node: GainNode) {}

  add(start: number, level: number, hold: number, attack = 0.035, release = 0.46): () => void {
    const dip = { start, level, end: start + Math.max(0.05, hold), attack, release };
    this.dips.add(dip);
    this.schedule();
    return () => {
      if (this.dips.delete(dip)) this.schedule();
    };
  }

  /** Scale the dip with the audible effects level. Muted effects never pump the music. */
  setDepth(depth: number): void {
    if (depth === this.depth) return;
    this.depth = depth;
    if (!depth) this.clear();
    else if (this.dips.size) this.schedule();
  }

  clear(release = 0.24): void {
    this.dips.clear();
    this.schedule(release);
  }

  private schedule(release = 0.36): void {
    const now = this.node.context.currentTime;
    const gain = this.node.gain;
    const times = new Set([now]);
    for (const dip of this.dips) {
      if (dip.end <= now) {
        this.dips.delete(dip);
        continue;
      }
      if (dip.start > now) times.add(dip.start);
      times.add(dip.end);
    }

    gain.cancelScheduledValues(now);
    let previous: Dip | undefined;
    for (const t of [...times].sort((a, b) => a - b)) {
      let next: Dip | undefined;
      for (const dip of this.dips) {
        if (dip.start <= t && t < dip.end && (!next || dip.level < next.level)) next = dip;
      }
      if (t !== now && next === previous) continue;
      const target = 1 - this.depth * (1 - (next?.level ?? 1));
      const span = next && next.level < (previous?.level ?? 1) ? next.attack : previous?.release ?? release;
      gain.setTargetAtTime(target, t, Math.max(0.005, span / 3));
      previous = next;
    }
  }
}
