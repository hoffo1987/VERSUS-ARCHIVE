import { DEVICE } from './device';
import type { AudioManager } from './AudioManager';
import { computeTrackNormalizeGain } from './audioLoudness';
import { FALLBACK_MOODS, PHASE_BEDS, getCharacterTheme, type CharacterThemeSpec, type PhaseBedId } from '../config/musicManifest';

export interface NowPlaying {
  characterId: string;
  title: string;
  artist: string;
  source: 'custom' | 'itunes' | 'fallback';
}

interface CustomManifestEntry {
  url: string;
  title?: string;
  artist?: string;
}

interface Clip {
  buf: AudioBuffer;
  loopStart: number;
  loopEnd: number;
  gain: number;
}

interface DecodedTrack extends NowPlaying {
  clip: Clip;
  startOffset: number;
  volume: number;
}

interface ActiveVoice {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

interface MusicRequest {
  id: string;
  /** A non-looping recording whose transport belongs to a cinematic. */
  scored?: boolean;
  /** A request can wait for the user gesture, or for the music to be unmuted. */
  pending?: () => void;
}

type TrackListener = (track: NowPlaying | null) => void;

const CUSTOM_MANIFEST_URL = '/assets/themes/custom/manifest.json';
const THEME_CACHE_BYTES = (DEVICE.handheld ? 48 : 160) * 1024 * 1024;
const CHAR_PLAY_VOLUME = 0.66;

/**
 * Overlap the outro and intro once, in the private decoded PCM. At loopEnd the
 * last sample is now the one just before loopStart, in both channels. The audio
 * thread can repeat that passage even if the tab sleeps or a frame takes 200 ms.
 * Only the overlap is touched. One-shots retain the recording's natural ending.
 */
function prepareClip(buf: AudioBuffer, gain: number, loop: boolean, period?: number): Clip {
  const { sampleRate, length } = buf;
  const clip = { buf, gain, loopStart: 0, loopEnd: buf.duration };
  if (!loop || length < 8) return clip;

  const fallback = length - Math.min(Math.round(1.8 * sampleRate), Math.floor(length / 4));
  let frames = period ? Math.round(period * sampleRate) : fallback;
  if (frames < length / 2 || frames >= length - 1) frames = fallback;
  const overlap = Math.min(length - frames, Math.round(1.6 * sampleRate));
  // Skip the soft lead of the locally faded beds before bringing the new phrase in.
  const lead = Math.floor(overlap * 0.2);
  const span = overlap - lead - 1;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const data = buf.getChannelData(c);
    for (let i = lead; i < overlap; i++) {
      const t = (i - lead) / span;
      const mix = t * t * (3 - 2 * t);
      data[frames + i] = data[frames + i]! * Math.sqrt(1 - mix) + data[i]! * Math.sqrt(mix);
    }
  }
  clip.loopStart = overlap / sampleRate;
  clip.loopEnd = (frames + overlap) / sampleRate;
  return clip;
}

/** Short equal-power transitions, interruptible at any point in the envelope. */
function fade(param: AudioParam, to: number, now: number, seconds: number, delay = 0): void {
  const from = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(from, now);
  if (from === to) return;
  if (delay > 0) param.setValueAtTime(from, now + delay);
  // Piecewise ramps also let Safari cancel a partial fade on the next selection.
  const duration = Math.max(0.03, seconds);
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    const w = Math.sin(t * Math.PI / 2);
    const value = Math.sqrt(from * from * (1 - w * w) + to * to * w * w);
    param.linearRampToValueAtTime(value, now + delay + t * duration);
  }
}

function waitForCue(seconds = 0): Promise<void> {
  return seconds > 0 ? new Promise((resolve) => window.setTimeout(resolve, seconds * 1000)) : Promise.resolve();
}

/**
 * Phase beds and character themes share the music bus. A pending selection
 * only takes over the mix once its recording is decoded and can be heard.
 */
export class MusicManager {
  private readonly audio: AudioManager;
  private bedDuck: GainNode | null = null;
  private readonly phaseLoads = new Map<string, Promise<Clip | null>>();
  private readonly themeCache = new Map<string, Clip>();
  private readonly themeLoads = new Map<string, Promise<Clip | null>>();
  private readonly retryAfter = new Map<string, number>();
  private cacheBytes = 0;
  private customManifest: Record<string, CustomManifestEntry> = {};
  private customReady?: Promise<void>;

  private phase: (MusicRequest & { id: PhaseBedId; loop: boolean }) | null = null;
  private character: MusicRequest | null = null;
  private activePhaseVoice: ActiveVoice | null = null;
  private activeCharVoice: ActiveVoice | null = null;
  private nowPlaying: NowPlaying | null = null;
  private readonly trackListeners = new Set<TrackListener>();

  constructor(audio: AudioManager) {
    this.audio = audio;
    const resume = () => {
      if (!this.audible || this.audio.context?.state !== 'running') return;
      for (const request of [this.phase, this.character]) {
        if (!request?.pending) continue;
        const launch = request.pending;
        request.pending = undefined;
        launch();
      }
    };
    audio.onUnlock(resume);
    audio.onChange(resume);
  }

  private get audible(): boolean {
    return !this.audio.muted && !this.audio.musicMuted && this.audio.musicVolume > 0;
  }

  private whenAudible(request: MusicRequest, action: () => void): void {
    if (this.audible && this.audio.context?.state === 'running') action();
    else request.pending = action;
  }

  private ensureBedDuck(): GainNode | null {
    if (this.bedDuck) return this.bedDuck;
    const input = this.audio.musicInput;
    const ctx = this.audio.context;
    if (!ctx || !input) return null;
    this.bedDuck = ctx.createGain();
    this.bedDuck.connect(input);
    return this.bedDuck;
  }

  /** Warm the menu first. The other beds are requested as the match progresses. */
  async init(): Promise<void> {
    if (!this.ensureBedDuck()) return;
    this.customReady ??= this.loadCustomManifest();
    await Promise.all([this.customReady, this.audible ? this.getPhase('title') : null]);
  }

  private async loadCustomManifest(): Promise<void> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(CUSTOM_MANIFEST_URL, { signal: controller.signal });
      if (!res.ok) return;
      const json = await res.json();
      if (json && typeof json === 'object') this.customManifest = json;
    } catch {
      /* optional local overrides */
    } finally {
      window.clearTimeout(timer);
    }
  }

  /** The preview and any URL refresh share a single deadline. Local files get more time. */
  private async fetchAndDecode(url: string, preview?: CharacterThemeSpec): Promise<AudioBuffer | null> {
    const ctx = this.audio.context;
    if (!ctx) return null;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => controller.abort(), preview ? 1650 : 10000);
    const decode = async (path: string) => {
      try {
        const res = await fetch(path, { signal });
        if (!res.ok) return null;
        return await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {
        return null;
      }
    };
    try {
      const buf = await decode(url);
      if (buf || !preview?.trackId || signal.aborted) return buf;
      const qs = preview.country ? `&country=${encodeURIComponent(preview.country)}` : '';
      const res = await fetch(`https://itunes.apple.com/lookup?id=${preview.trackId}${qs}`, { signal });
      if (!res.ok) return null;
      const json = (await res.json()) as { results?: { previewUrl?: string }[] };
      const fresh = json.results?.[0]?.previewUrl;
      if (!fresh?.startsWith('https://') || fresh === url) return null;
      return await decode(fresh);
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }

  private getPhase(id: PhaseBedId, loop = PHASE_BEDS[id].loop): Promise<Clip | null> {
    const key = `${id}:${loop}`;
    const cached = this.phaseLoads.get(key);
    if (cached) {
      this.phaseLoads.delete(key);
      this.phaseLoads.set(key, cached);
      return cached;
    }
    const def = PHASE_BEDS[id];
    const task: Promise<Clip | null> = this.fetchAndDecode(def.url).then((buf) => {
      if (buf) return prepareClip(buf, 1, loop, def.period);
      if (this.phaseLoads.get(key) === task) this.phaseLoads.delete(key);
      return null;
    });
    this.phaseLoads.set(key, task);
    // On a phone, keep at most the current bed plus the two possible endings.
    if (DEVICE.handheld && this.phaseLoads.size > 3) {
      const oldest = this.phaseLoads.keys().next().value;
      if (oldest) this.phaseLoads.delete(oldest);
    }
    return task;
  }

  /** Shared previews and local fallback recordings each occupy one LRU entry, keyed by URL. */
  private async getTheme(url: string, period?: number, preview?: CharacterThemeSpec): Promise<Clip | null> {
    const cached = this.themeCache.get(url);
    if (cached) {
      this.themeCache.delete(url);
      this.themeCache.set(url, cached);
      return cached;
    }
    const inflight = this.themeLoads.get(url);
    if (inflight) return inflight;
    if ((this.retryAfter.get(url) ?? 0) > Date.now()) return null;

    const task = this.fetchAndDecode(url, preview).then((buf) => {
      this.themeLoads.delete(url);
      if (!buf) {
        this.retryAfter.set(url, Date.now() + 30000);
        return null;
      }
      this.retryAfter.delete(url);
      const clip = prepareClip(buf, computeTrackNormalizeGain(buf), true, period);
      const bytes = buf.length * buf.numberOfChannels * 4;
      if (bytes <= THEME_CACHE_BYTES) {
        this.themeCache.set(url, clip);
        this.cacheBytes += bytes;
        for (const [key, old] of this.themeCache) {
          if (this.cacheBytes <= THEME_CACHE_BYTES) break;
          this.cacheBytes -= old.buf.length * old.buf.numberOfChannels * 4;
          this.themeCache.delete(key);
        }
      }
      return clip;
    });
    this.themeLoads.set(url, task);
    return task;
  }

  private async loadCharacterTrack(id: string): Promise<DecodedTrack | null> {
    const [spec] = await Promise.all([getCharacterTheme(id), this.customReady]);
    const custom = this.customManifest[id];
    if (custom?.url) {
      const clip = await this.getTheme(custom.url);
      if (clip) return {
        characterId: id, clip, source: 'custom', title: custom.title || spec.title || id,
        artist: custom.artist || 'Traccia locale', startOffset: spec.startOffset ?? 0, volume: CHAR_PLAY_VOLUME,
      };
    }
    if (spec.previewUrl) {
      const clip = await this.getTheme(spec.previewUrl, undefined, spec);
      if (clip) return {
        characterId: id, clip, source: 'itunes', title: spec.title || 'Tema Personaggio',
        artist: spec.artist || 'Soundtrack', startOffset: spec.startOffset ?? 0, volume: CHAR_PLAY_VOLUME,
      };
    }
    const mood = FALLBACK_MOODS[spec.mood] ?? FALLBACK_MOODS.epic_boss;
    const clip = await this.getTheme(mood.url, mood.period);
    return clip && {
      characterId: id, clip, source: 'fallback', title: mood.label, artist: 'Archivio Cinetico',
      startOffset: 0, volume: mood.volume,
    };
  }

  prefetchCharacter(id: string): void {
    if (!id || !this.audible || this.themeLoads.size >= (DEVICE.handheld ? 2 : 4)) return;
    void this.loadCharacterTrack(id);
  }

  get currentCharacterId(): string | null {
    return this.character?.id ?? null;
  }

  get currentTrack(): NowPlaying | null {
    return this.nowPlaying;
  }

  onTrackChange(listener: TrackListener): () => void {
    this.trackListeners.add(listener);
    listener(this.nowPlaying);
    return () => this.trackListeners.delete(listener);
  }

  private emitTrack(track: NowPlaying | null): void {
    this.nowPlaying = track;
    for (const l of this.trackListeners) l(track);
  }

  private startVoice(
    ctx: AudioContext, input: AudioNode, clip: Clip, volume: number, fadeIn: number, loop: boolean, offset = 0,
  ): ActiveVoice {
    const src = ctx.createBufferSource();
    src.buffer = clip.buf;
    src.loop = loop;
    if (loop) {
      src.loopStart = clip.loopStart;
      src.loopEnd = clip.loopEnd;
    }
    const gain = ctx.createGain();
    gain.gain.value = 0;
    fade(gain.gain, clip.gain * volume, ctx.currentTime, fadeIn);
    src.connect(gain);
    gain.connect(input);
    const voice = { src, gain };
    const phase = this.phase;
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      if (this.activePhaseVoice === voice) {
        this.activePhaseVoice = null;
        if (phase === this.phase) this.phase = null;
      }
    };
    src.start(ctx.currentTime, Math.max(0, Math.min(clip.loopEnd - 2, offset)));
    return voice;
  }

  private stopVoice(voice: ActiveVoice | null, seconds: number): void {
    const ctx = this.audio.context;
    if (!voice || !ctx) return;
    const t = ctx.currentTime;
    const duration = Math.max(0.03, seconds);
    fade(voice.gain.gain, 0, t, duration);
    voice.src.stop(t + duration + 0.01);
  }

  /** Hand over the music bus until this exact performance ends or is replaced. */
  beginScore(track: NowPlaying): () => void {
    const request: MusicRequest = { id: track.characterId, scored: true };
    this.character = request;
    this.stopVoice(this.activeCharVoice, 0.14);
    this.activeCharVoice = null;
    const bed = this.ensureBedDuck();
    if (bed) fade(bed.gain, 0, bed.context.currentTime, 0.14);
    this.emitTrack(track);
    return () => {
      if (this.character === request) this.stopCharacter(0.48);
    };
  }

  playCharacter(
    id: string,
    opts: { delay?: number; fadeIn?: number; duck?: number; duckHold?: number } = {},
  ): void {
    if (id === this.character?.id) return;
    // A previous selection must not resurface while unmuting on a different card.
    if (!this.audible && this.activeCharVoice) this.stopCharacter(0.08);
    const request: MusicRequest = { id };
    this.character = request;
    if (opts.duck !== undefined && opts.duck < 1) {
      this.audio.duckMusic(opts.duck, opts.duckHold ?? 0.85, 0.04, 0.65);
    }

    // Leave the bed (or the preceding theme) up until the replacement is ready.
    const cue = waitForCue(opts.delay);
    this.whenAudible(request, () => {
      void Promise.all([this.loadCharacterTrack(id), cue]).then(([track]) => {
        if (request !== this.character) return;
        if (!track) {
          this.stopCharacter(0.35, 0);
          return;
        }
        this.whenAudible(request, () => this.startCharacterVoice(track, opts.fadeIn ?? 0.35));
      });
    });
  }

  private startCharacterVoice(track: DecodedTrack, fadeIn: number): void {
    const ctx = this.audio.context;
    const input = this.audio.musicInput;
    const bed = this.ensureBedDuck();
    if (!ctx || !input || !bed) return;

    // Consecutive characters can share a recording: carry its phrase through the cut.
    if (this.activeCharVoice?.src.buffer !== track.clip.buf) {
      this.stopVoice(this.activeCharVoice, fadeIn);
      fade(bed.gain, 0, ctx.currentTime, fadeIn);
      this.activeCharVoice = this.startVoice(ctx, input, track.clip, track.volume, fadeIn, true, track.startOffset);
    }
    const { characterId, title, artist, source } = track;
    this.emitTrack({ characterId, title, artist, source });
  }

  stopCharacter(fadeSec = 0.65, restoreBedDelaySec = 0): void {
    this.character = null;
    this.stopVoice(this.activeCharVoice, fadeSec);
    this.activeCharVoice = null;
    this.emitTrack(null);
    const ctx = this.audio.context;
    if (ctx && this.bedDuck) {
      // Reset even with no phase selected: the next visit to the menu must be audible.
      const duration = this.phase?.id === 'draft' ? Math.max(fadeSec, 1.15) : fadeSec;
      fade(this.bedDuck.gain, 1, ctx.currentTime, duration, Math.max(0, restoreBedDelaySec));
    }
  }

  playPhase(phase: PhaseBedId, opts: { fadeIn?: number; loop?: boolean; delay?: number } = {}): void {
    const def = PHASE_BEDS[phase];
    const loop = opts.loop ?? def.loop;
    if (this.phase?.id === phase && this.phase.loop === loop && !opts.delay) return;

    // The lead-in makes room for the phase stinger. With music alone, crossfade straight through.
    const delay = this.audio.sfxMuted ? 0 : Math.max(0, opts.delay ?? 0);
    const fadeIn = opts.fadeIn ?? 0.9;
    const request = { id: phase, loop };
    this.phase = request;
    if (delay > 0 || !this.audible) {
      this.stopVoice(this.activePhaseVoice, this.audible ? Math.min(0.65, delay) : 0.08);
      this.activePhaseVoice = null;
    }

    const cue = waitForCue(delay);
    this.whenAudible(request, () => {
      void Promise.all([this.getPhase(phase, loop), cue]).then(([clip]) => {
        if (request !== this.phase) return;
        if (!clip) {
          this.stopPhase();
          return;
        }
        this.whenAudible(request, () => this.startPhaseVoice(phase, clip, fadeIn, loop));
      });
    });
  }

  private startPhaseVoice(phase: PhaseBedId, clip: Clip, fadeIn: number, loop: boolean): void {
    const ctx = this.audio.context;
    const bed = this.ensureBedDuck();
    if (!ctx || !bed) return;
    this.stopVoice(this.activePhaseVoice, fadeIn);
    if (!this.activeCharVoice && !this.character?.scored) fade(bed.gain, 1, ctx.currentTime, 0.15);
    this.activePhaseVoice = this.startVoice(ctx, bed, clip, PHASE_BEDS[phase].volume, fadeIn, loop);
    if (phase === 'title') void this.getPhase('draft');
    if (phase === 'draft') void this.getPhase('showdown');
    if (phase === 'showdown') {
      void this.getPhase('sudden_death');
      void this.getPhase('victory');
    }
  }

  stopPhase(fadeOut = 0.55): void {
    this.phase = null;
    this.stopVoice(this.activePhaseVoice, fadeOut);
    this.activePhaseVoice = null;
  }
}
