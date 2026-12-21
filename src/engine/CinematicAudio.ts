import gsap from 'gsap';
import type { AudioManager } from './AudioManager';
import type { FxScope, VFXManager } from '../vfx/VFXManager';

interface Stems {
  effects?: AudioBuffer;
  music?: AudioBuffer;
  loading?: Promise<void>;
}

interface Part {
  buffer: AudioBuffer;
  input: AudioNode;
}

/** One edit, two independent faders. The normal cue list and character
 * theme can each stand in for their own missing file. */
export class CinematicAudio {
  private readonly stems = new WeakMap<AudioManager, Stems>();

  constructor(
    private readonly effectsURL: string,
    private readonly song: { url?: string; title: string; artist: string },
    private readonly screenTime: (timelineSeconds: number) => number,
    private readonly duration: number,
    private readonly accents: readonly number[],
  ) {}

  hasEffects(audio: AudioManager): boolean {
    return !!this.stems.get(audio)?.effects;
  }

  preload({ audio, music }: VFXManager): Promise<void> {
    const ctx = audio.context;
    if (!ctx) return Promise.resolve();
    const cache: Stems = this.stems.get(audio) ?? {};
    if (cache.loading) return cache.loading;
    this.stems.set(audio, cache);
    const fetchStem = async (part: 'effects' | 'music', url?: string) => {
      if (!url || cache[part]) return;
      const controller = new AbortController();
      // Aborting a fetch does not cancel decodeAudioData. Bound both so a
      // slow decoder cannot hold up the entrance or replace a running mix.
      const read = async () => {
        const response = await fetch(url, { signal: controller.signal });
        if (response.ok) return ctx.decodeAudioData(await response.arrayBuffer());
      };
      let timeout: number | undefined;
      const deadline = new Promise<undefined>(resolve => {
        timeout = window.setTimeout(() => {
          controller.abort();
          resolve(undefined);
        }, 4500);
      });
      try {
        const buffer = await Promise.race([read(), deadline]);
        // A truncated MP3 can still decode successfully.
        if (buffer && buffer.duration >= this.duration - .05) cache[part] = buffer;
      } catch {
        // A missing file leaves just that channel on the existing mix.
      } finally {
        window.clearTimeout(timeout);
      }
    };
    cache.loading = Promise.all([
      fetchStem('effects', this.effectsURL),
      fetchStem('music', music ? this.song.url : undefined),
    ]).then(() => { cache.loading = undefined; });
    return cache.loading;
  }

  start(fx: FxScope, characterId: string, master: gsap.core.Timeline) {
    const { audio, music } = fx.vfx;
    const cache = this.stems.get(audio);
    const ctx = audio.context;
    if (!cache || !ctx) return;
    const parts: Part[] = [];
    if (cache.effects && audio.effectsInput) {
      parts.push({ buffer: cache.effects, input: audio.effectsInput });
      fx.hasEffectsTrack = true;
    }
    let release: (() => void) | undefined;
    if (music && cache.music && audio.musicInput) {
      parts.push({ buffer: cache.music, input: audio.musicInput });
      release = music.beginScore({
        characterId, title: this.song.title, artist: this.song.artist, source: 'custom',
      });
    }
    if (!parts.length) return;

    // The local playhead is stable when GSAP retimes the root during
    // an impact. Only the demo speed changes the pitch of the two stems.
    let active: {
      at: number; offset: number; rate: number;
      advance: (now: number, position: number) => void;
      stop: () => void;
    } | undefined;
    let driftSince: number | undefined;
    let driftSign = 0;
    let committed = 0;
    const sync = () => {
      const rate = gsap.globalTimeline.timeScale();
      if (ctx.state !== 'running' || document.hidden || rate <= 0 || gsap.globalTimeline.paused() || master.paused()) {
        active?.stop();
        active = undefined;
        return;
      }
      const now = ctx.currentTime;
      const offset = this.screenTime(master.time());
      if (active && rate === active.rate) {
        // A slow frame can report the previous playhead just before GSAP
        // catches up. Ignore brief, alternating discrepancies under load.
        const drift = offset - active.offset - (now - active.at) * rate;
        if (Math.abs(drift) <= .09) {
          driftSince = undefined;
          active.advance(now, offset);
          return;
        }
        if (driftSince === undefined || Math.sign(drift) !== driftSign) {
          driftSince = now;
          driftSign = Math.sign(drift);
          return;
        }
        if (offset < committed || (Math.abs(drift) < .36 && now - driftSince < .12)) return;
      }
      driftSince = undefined;
      // On late unlock, resume or a long render stall, crossfade the pair
      // back to the same sample. Never launch from the beginning mid-shot.
      active?.stop();
      const at = now + .008;
      const seek = offset + (at - now) * rate;
      const voices = parts.map(({ buffer, input }) => {
        if (seek >= buffer.duration) return;
        const src = ctx.createBufferSource();
        const level = ctx.createGain();
        src.buffer = buffer;
        src.playbackRate.value = rate;
        src.connect(level);
        level.connect(input);
        level.gain.setValueAtTime(0, at);
        level.gain.linearRampToValueAtTime(1, at + .022);
        src.onended = () => { src.disconnect(); level.disconnect(); };
        src.start(at, seek);
        const stop = () => {
          const t = ctx.currentTime;
          if (t <= at) { src.stop(t); return; }
          const value = level.gain.value;
          level.gain.cancelScheduledValues(t);
          level.gain.setValueAtTime(value, t);
          level.gain.linearRampToValueAtTime(0, t + .032);
          src.stop(t + .034);
        };
        return { gain: level.gain, stop };
      });
      // Web Audio keeps running through a GPU stall. Hold the next attack
      // until the picture gets within 120 ms of it. Normally the scheduled
      // fade is cancelled before it starts, with no change to the samples.
      let held: number | undefined;
      const advance = (time: number, position: number) => {
        const next = this.accents.find(t => t > position + .12 * rate);
        if (held === next) return;
        if (held !== undefined) committed = held;
        held = next;
        for (const voice of voices) {
          if (!voice) continue;
          const gain = voice.gain;
          const from = Math.max(time, at + .022);
          gain.cancelScheduledValues(from + .001);
          if (time > at + .022 && gain.value < 1) {
            gain.setValueAtTime(gain.value, from);
            gain.linearRampToValueAtTime(1, from + .012);
          }
          if (next !== undefined) {
            const hit = at + (next - seek) / rate;
            gain.setValueAtTime(1, hit - .05);
            gain.linearRampToValueAtTime(0, hit - .016);
          }
        }
      };
      advance(at, seek);
      active = { at, offset: seek, rate, advance, stop: () => voices.forEach(voice => voice?.stop()) };
    };
    const unregister = fx.onUpdate(sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      unregister();
      document.removeEventListener('visibilitychange', sync);
      active?.stop();
      active = undefined;
      release?.();
    };
    fx.onDispose(stop);
    return { hasMusic: !!release, stop };
  }
}
