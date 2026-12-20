import type { AudioManager } from '../../engine/AudioManager';
import { flag, h, setText, setVar } from './dom';
import { icon } from './glyphs';

export function switchButton(label: string, note?: string): HTMLButtonElement {
  return h('button', 'va-option va-option--switch', { type: 'button', role: 'switch', 'aria-label': label },
    h('span', 'va-option__label', null, label, note && h('small', '', { text: note })),
    h('span', 'va-switch__track', null, h('i')));
}

/** Keep the thumb, fill and numeric readout in sync even for changes made with the keyboard. */
export function level(label: string, min: number, step: number, onChange: (value: number) => void, commitOnRelease = false) {
  const input = h('input', 'va-range', { type: 'range', min, max: 100, step, 'aria-label': label });
  const value = h('span', 'va-option__value va-num', { 'aria-hidden': 'true' });
  const set = (n: number) => {
    input.value = String(n);
    input.setAttribute('aria-valuetext', n + '%');
    setVar(input, '--pct', ((n - min) * 100 / (100 - min)) + '%');
    setText(value, n + '%');
  };
  input.addEventListener('input', () => {
    set(input.valueAsNumber);
    if (!commitOnRelease) onChange(input.valueAsNumber);
  });
  // Resizing the GPU targets for every pointer move causes stalls on smaller devices.
  if (commitOnRelease) input.addEventListener('change', () => onChange(input.valueAsNumber));
  return { input, el: h('span', 'va-option__slider', null, input, value), set };
}

export function choices<T extends string | number>(
  name: string, label: string, values: readonly T[], text: (v: T) => string, change: (v: T) => void,
) {
  const group = h('div', 'va-options', { role: 'radiogroup', 'aria-label': label });
  const options = values.map((value) => {
    const input = h('input', '', { type: 'radio', name, value });
    input.addEventListener('change', () => { if (input.checked) change(value); });
    group.append(h('label', '', null, input, h('span', '', { text: text(value) })));
    return input;
  });
  return { el: group, set: (selected: T) => options.forEach((radio, i) => { radio.checked = values[i] === selected; }) };
}

/** The master gate and channel switches retain the slider positions when muted. */
export function mixerRow(audio: AudioManager, channel: 'master' | 'effects' | 'music'): HTMLElement {
  const master = channel === 'master';
  const music = channel === 'music';
  const label = master ? 'Generale' : music ? 'Musica' : 'Effetti';
  const button = h('button', 'va-channel', {
    type: 'button', role: 'switch', 'aria-label': master ? 'Audio generale' : label,
    [master ? 'data-mute' : music ? 'data-music-mute' : 'data-sfx-mute']: '',
    'aria-keyshortcuts': master ? 'M' : null,
  }, icon(music ? 'musicOn' : 'soundOn', 'va-ico va-channel__on'),
  icon(music ? 'musicOff' : 'soundOff', 'va-ico va-channel__off'), label,
  master && h('kbd', '', { text: 'M', 'aria-hidden': 'true' }));
  button.addEventListener('click', () => master ? audio.toggleMute() : music ? audio.toggleMusicMute() : audio.toggleSfxMute());
  const slider = level(master ? 'Volume generale' : music ? 'Volume musica' : 'Volume effetti sonori', 0, 1, (n) => {
    if (master) audio.setMasterVolume(n / 100);
    else if (music) audio.setMusicVolume(n / 100);
    else audio.setVolume(n / 100);
  });
  slider.input.setAttribute(master ? 'data-master-vol' : music ? 'data-music-vol' : 'data-vol', '');
  const row = h('div', 'va-option va-option--mix', null, button, slider.el);
  if (!music) {
    let preview: number | undefined;
    slider.input.addEventListener('change', () => {
      window.clearTimeout(preview);
      if (audio.muted || audio.sfxMuted) return;
      preview = window.setTimeout(() => {
        if (audio.muted || audio.sfxMuted || document.hidden || !row.closest('dialog[open]') || row.closest('[inert]')) return;
        audio.play('ui_select_pick', { pitchJitter: 0 });
      }, 90);
    });
  }
  audio.onChange((state) => {
    const muted = master ? state.muted : music ? state.musicMuted : state.sfxMuted;
    button.setAttribute('aria-checked', String(!muted));
    button.title = (muted ? 'Riattiva ' : 'Silenzia ') + (master ? 'tutto (M)' : label.toLowerCase());
    slider.set(Math.round(100 * (master ? state.masterVolume : music ? state.musicVolume : state.volume)));
    flag(row, 'is-muted', muted || state.muted);
  });
  return row;
}
