import type { AudioManager } from '../../engine/AudioManager';
import { armedPress, attr, flag, h, setVar, show, text, type ArmedPress } from './dom';

/**
 * Audio corner K-R (docs/UI-DESIGN.md §1, §3.5, §10): `.va-audio`, bottom-right of the 16:9 frame, always reachable.
 * Exactly the markup of §10 (axe `label-content-name-mismatch` fix: no aria-label on the switch):
 *
 *   <button data-mute role="switch" aria-checked="true" aria-keyshortcuts="M" title="Effetti sonori (M)">
 *     <span>SFX</span> <span aria-hidden="true" data-state>ON</span>
 *   </button>
 *   <input type="range" aria-label="Volume effetti" aria-valuetext="70%">
 *
 * Same AudioManager calls as the old HUD: `onChange` (it calls back at once with the localStorage-restored state,
 * then on every change from any source: switch, the M hotkey of the director, slider), `toggleMute()` on the switch,
 * `setVolume()` while dragging (it lifts the mute above 0), a mid-mix preview (`card_place`) when the drag ends.
 * Persistence stays in AudioManager. The M key itself is handled by the director.
 */

/** The AudioManager surface this control uses. */
export type AudioPort = Pick<AudioManager, 'onChange' | 'toggleMute' | 'setVolume' | 'play'>;

export class AudioControl {
  /** `.va-audio` (measured panel). */
  readonly root: HTMLElement;
  private readonly audio: AudioPort;
  private readonly btn: HTMLButtonElement;
  private readonly vol: HTMLInputElement;
  private readonly press: ArmedPress;
  private readonly unsubscribe: () => void;

  constructor(host: HTMLElement, audio: AudioPort) {
    this.audio = audio;
    const state = h('span', { 'aria-hidden': 'true', dataset: { state: true } }, 'ON');
    this.btn = h(
      'button',
      {
        class: 'va-audio__mute va-t-label',
        type: 'button',
        dataset: { mute: true },
        role: 'switch',
        'aria-checked': 'true',
        'aria-keyshortcuts': 'M',
        title: 'Effetti sonori (M)',
      },
      h('span', null, 'SFX'),
      ' ',
      state,
    );
    this.vol = h('input', {
      class: 'va-audio__vol',
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      dataset: { vol: true },
      'aria-label': 'Volume effetti',
      'aria-valuetext': '70%',
    });
    this.root = h('div', { class: 'va-audio va-panel va-plate-bg' }, this.btn, this.vol);
    host.appendChild(this.root);

    const checked = attr(this.btn, 'aria-checked');
    const setState = text(state);
    const muted = flag(this.root, 'is-muted');
    const valueText = attr(this.vol, 'aria-valuetext');
    this.unsubscribe = audio.onChange(({ muted: m, volume }) => {
      const v = Math.round(volume * 100);
      checked(!m);
      setState(m ? 'OFF' : 'ON');
      muted(m);
      if (this.vol.value !== String(v)) this.vol.value = String(v);
      valueText(`${v}%`);
      setVar(this.vol, '--v', `${v}%`);
    });
    // Enter / Space never repeat, and a pointer click blurs the switch (§8.3)
    this.press = armedPress(this.btn, () => this.audio.toggleMute(), { armed: true });
    this.vol.addEventListener('input', () => this.audio.setVolume(Number(this.vol.value) / 100));
    // preview on a mid-mix sound (slab thud), not the quietest one: judging the level on a soft click makes
    // players crank it and get blasted by the first mythic entrance
    this.vol.addEventListener('change', () => this.audio.play('card_place', { volume: 0.85 }));
  }

  /** Show / hide the corner (it is visible on every screen by default). */
  show(on: boolean): void {
    show(this.root, on);
  }

  dispose(): void {
    this.unsubscribe();
    this.press.dispose();
  }
}
