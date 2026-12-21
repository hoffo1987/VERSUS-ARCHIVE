import type { AudioManager, Voice } from '../engine/AudioManager';
import type { SfxKey } from '../config/sfxManifest';

export type VaultSound = 'iris' | 'counter' | 'drum' | 'bolt' | 'paper' | 'lift' | 'lamp' | 'flip' | 'table';
// Isolate the moving parts in the local recordings. In-point and length are
// expressed in source seconds. AudioManager feathers both sides of each cut.
type Take = readonly [key: SfxKey, offset: number, seconds: number, speed: number, gain: number];
const TAKES = {
  chime: ['ui_net_event', 0, 0.57, 0.95, 1.14],
  latch: ['ui_select_pick', 0, 0.135, 0.91, 1.22],
  rail: ['card_draw', 0.155, 0.797, 0.797, 0.58],
  knock: ['ui_denied', 0, 0.283, 0.94, 1.23],
  hammer: ['round_plate', 0, 0.64, 1.05, 0.81],
  steel: ['ui_select_pick', 0.133, 0.212, 0.86, 1.31],
  paper: ['ui_title_manual', 0, 0.49, 0.84, 1.31],
  servo: ['ui_title_archive', 0.028, 0.364, 0.86, 1.3],
  engine: ['card_draw', 0.21, 0.786, 0.55, 0.8],
  ping: ['stat_tick', 0, 0.072, 1.17, 1.24],
  spring: ['stat_bonus', 0, 0.35, 0.86, 0.89],
  glass: ['rarity_rare', 0, 0.97, 0.89, 0.62],
  gong: ['ui_net_event', 0, 0.58, 0.49, 1.65],
} as const satisfies Record<string, Take>;

/** The optional tour owns only its own voices. No music or global stop. */
export class VaultFoley {
  private readonly playing = new Set<Voice>();

  constructor(private audio: AudioManager, private view: () => VaultSound) {}

  cue(body: keyof typeof TAKES, volume: number, rate: number, pan = 0, panEnd = pan): void {
    const [key, offset, seconds, speed, gain] = TAKES[body];
    const voice = this.audio.play(key, {
      offset, duration: seconds / (rate * speed), pitchJitter: 0,
      volume: volume * gain, rate: rate * speed, pan, panEnd,
    });
    if (!voice) return;
    this.playing.add(voice);
    voice.onended = () => this.playing.delete(voice);
  }

  measure(sequence: GSAPTimeline): void {
    const at = (t: number, play: (focus: VaultSound) => void) =>
      sequence.call(() => play(this.view()), [], t);
    at(0.02, focus => {
      if (focus === 'lift') this.cue('chime', 0.14, 0.82, 0.33);
      else if (focus === 'paper') this.cue('latch', 0.37, 0.89, 0.09);
      else if (focus === 'bolt') this.cue('hammer', 0.46, 0.71);
      else if (focus === 'lamp') this.cue('servo', 0.24, 0.57, 0, -0.36);
      else this.cue('servo', focus === 'iris' ? 0.31 : 0.12, 0.87, -0.07, 0.09);
    });
    at(0.24, focus => {
      if (focus === 'paper') this.cue('rail', 0.29, 1 / 0.81, 0.19, -0.08);
      if (focus === 'flip') this.cue('servo', 0.24, 0.67);
      if (focus === 'bolt') this.cue('latch', 0.28, 0.58);
    });
    at(0.31, focus => {
      if (focus === 'lift') this.cue('rail', 0.46, 1 / 1.27);
    });
    at(0.86, focus => {
      if (focus === 'paper') this.cue('paper', 0.2, 0.97, -0.12);
    });
    at(0.94, focus => {
      if (focus === 'flip') this.cue('latch', 0.17, 1.26);
    });
    at(1.055, focus => {
      if (focus === 'paper') this.cue('knock', 0.19, 1.08, -0.17);
    });
    at(1.47, focus => {
      if (focus === 'lamp') this.cue('servo', 0.22, 0.48, -0.36, 0.36);
      if (focus === 'flip') this.cue('servo', 0.19, 0.63, -0.15, 0.12);
    });
    at(1.58, focus => {
      if (focus === 'lift') this.cue('knock', 0.14, 0.81);
    });
    at(2.31, focus => {
      if (focus === 'flip') this.cue('latch', 0.23, 1.16);
    });
    at(3.16, focus => {
      if (focus === 'bolt') this.cue('hammer', 0.29, 0.61);
      if (focus === 'iris') this.cue('latch', 0.28, 1.21);
      if (focus === 'lamp') this.cue('servo', 0.21, 0.59, 0.36, 0);
    });
    at(3.28, focus => {
      if (focus === 'lift') this.cue('rail', 0.44, 1 / 1.39);
    });
    at(3.33, focus => {
      if (focus === 'flip') this.cue('servo', 0.23, 0.61);
    });
    at(3.64, focus => {
      if (focus === 'paper') this.cue('rail', 0.26, 1 / 0.9, -0.11, 0.13);
    });
    at(4.54, focus => {
      if (focus === 'paper') this.cue('latch', 0.32, 0.76, 0.14);
      if (focus === 'flip') this.cue('latch', 0.24, 0.94);
    });
    at(4.67, focus => {
      if (focus === 'lift') this.cue('knock', 0.24, 0.73);
    });
  }

  point(side: number, count: number): void {
    if (this.view() === 'drum') {
      // The blue stepper is just under the lens. The other bank is across the room.
      this.cue('latch', side ? 0.158 : 0.048, 1.37 + count * 0.014, side ? 0.05 : -0.61);
      return;
    }
    if (this.view() !== 'counter') return;
    this.cue('latch', count === 7 ? 0.162 : 0.094, 1.05 + count * 0.038, side === 0 ? 0.32 : -0.32);
  }

  stop(): void {
    for (const voice of this.playing) voice.stop(0.068);
    this.playing.clear();
  }
}
