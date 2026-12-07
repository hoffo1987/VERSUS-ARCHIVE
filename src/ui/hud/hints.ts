const MATCHES_KEY = 'va.hud.matches';

/**
 * Progressive contextual hints: visible for a player's first 2 matches,
 * then retired automatically so experienced players get extra clean chrome.
 */
export class HintStore {
  private matches = 0;

  constructor() {
    try {
      this.matches = Number(localStorage.getItem(MATCHES_KEY) ?? '0') || 0;
    } catch {
      this.matches = 0;
    }
  }

  get showTips(): boolean {
    return this.matches < 2;
  }

  markMatchStarted(): void {
    this.matches++;
    try {
      localStorage.setItem(MATCHES_KEY, String(Math.min(99, this.matches)));
    } catch {
      /* ignore */
    }
  }
}
