/** Schedule capped frames on the display clock, keeping fractional vsyncs. */
export class FramePacer {
  private period = 0;
  private due = 0;
  private last = -Infinity;
  private anchor = 0;
  private ticks = 0;
  private divisor = 0;
  private sinceDraw = 0;

  ready(now: number, fps: number, sceneInterval = 0): boolean {
    const period = Math.max(sceneInterval, fps ? 1000 / fps : 0);
    if (period !== this.period) {
      this.period = period;
      this.last = this.anchor = now;
      this.due = now + period;
      this.ticks = this.divisor = this.sinceDraw = 0;
      return true;
    }
    if (!period) return true;

    // At 119.88 Hz with a 60 cap, two refreshes per frame are smoother than
    // alternating single and triple refreshes as the two clocks drift apart.
    // Measure callback cadence over a window. Once locked, check every tick
    // so a missed refresh or a change of monitor falls back immediately.
    const elapsed = now - this.anchor;
    this.ticks++;
    if (this.divisor || elapsed >= 800) {
      const n = this.divisor || Math.round(period * this.ticks / elapsed);
      const aligned = n > 0 && Math.abs(elapsed - this.ticks * period / n) <= 2 + elapsed * 0.0015;
      if (!aligned || elapsed >= 800) {
        this.anchor = now;
        this.ticks = 0;
        this.divisor = aligned ? n : 0;
      }
    }
    this.sinceDraw++;
    if (this.divisor) {
      if (this.sinceDraw < this.divisor) return false;
      this.sinceDraw = 0;
      this.last = now;
      this.due = now + period;
      return true;
    }
    // Allow a millisecond of timestamp rounding on an otherwise exact vsync.
    // A draw arriving just before the *following* deadline can leave the next
    // one only a millisecond away. No regular display cadence needs a gap
    // shorter than half a period. Keep the original phase after skipping it.
    if (now < this.due - 1 || now - this.last < period / 2 - 1) return false;
    if (now - this.due >= period) {
      // A 59.94 Hz display at a 60 cap eventually drifts one tick behind.
      // If the last interval was regular, centre the new phase in the tick.
      // Locking to a late timestamp can otherwise reject the very next vsync
      // and repeat the same hitch on every small timing fluctuation.
      // After a real stall start a fresh full interval, with no catch-up.
      this.due = now - (now - this.last < period * 1.5 ? period / 2 : 0);
    }
    this.sinceDraw = 0;
    this.last = now;
    this.due += period;
    return true;
  }
}

const RECOVERY_MS = 12000;

/**
 * Adaptive resolution only. Level 0 is the player's starting resolution, positive
 * levels are cheaper. Only the standard desktop MSAA path can try level -1.
 * The clock advances from presented intervals, not a timer running in hidden tabs.
 */
export class FrameBudget {
  private age = 0;
  private elapsed = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  private steadyMs = 0;
  private lastRecovery = -Infinity;
  private cooldown = RECOVERY_MS;
  private probe = false;

  start(allowProbe: boolean): void {
    this.resetWindow();
    this.age = 0;
    this.lastRecovery = -Infinity;
    this.cooldown = RECOVERY_MS;
    this.probe = allowProbe;
  }

  resetWindow(): void {
    this.elapsed = this.frames = this.slow = this.fast = this.steadyMs = 0;
  }

  sample(ms: number, cap: number, level: number, last: number): number {
    if (!(ms > 0 && ms <= 250)) {
      this.resetWindow();
      return level;
    }
    this.age += ms;
    if (this.age < 5000) return level;
    this.elapsed += ms;
    if (++this.frames < 120 && this.elapsed < 2000) return level;
    const duration = this.elapsed;
    const average = duration / this.frames;
    this.frames = this.elapsed = 0;

    // Abandon an optional supersampling probe as soon as it misses ~54 fps.
    if (level < 0) return average > 18.6 ? 0 : level;
    // Allow for uneven vsyncs at a deliberate 30 fps cap.
    const slowMs = cap ? Math.max(27, 1100 / cap) : 27;
    this.slow = average > slowMs ? this.slow + 1 : 0;
    this.fast = average < 17.4 ? this.fast + 1 : 0;
    this.steadyMs = average < (cap === 30 ? 34 : 17.4) ? this.steadyMs + duration : 0;
    if (this.slow >= 2 && level < last) {
      // Avoid oscillating between two sizes if a recovery overshot the GPU budget.
      this.cooldown = this.age - this.lastRecovery < RECOVERY_MS ? Math.min(120000, this.cooldown * 2) : RECOVERY_MS;
      this.lastRecovery = -Infinity;
      this.probe = false;
      this.resetWindow();
      return level + 1;
    }
    if (level > 0 && this.steadyMs >= this.cooldown) {
      this.lastRecovery = this.age;
      this.resetWindow();
      return level - 1;
    }
    if (level === 0 && this.probe && this.fast >= 3) {
      this.probe = false;
      this.resetWindow();
      return -1;
    }
    return level;
  }
}
