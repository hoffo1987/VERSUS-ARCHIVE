import { DEVICE } from './device';
import type { AudioManager } from './AudioManager';
import { computeTrackNormalizeGain } from './audioLoudness';
import { FALLBACK_MOODS, PHASE_BEDS, getCharacterTheme, type MoodId, type PhaseBedId } from '../config/musicManifest';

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

interface DecodedTrack {
  buf: AudioBuffer;
  title: string;
  artist: string;
  source: 'custom' | 'itunes' | 'fallback';
  startOffset: number;
  volume: number;
}

interface ActiveVoice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  stopTimer: number | null;
}

type TrackListener = (track: NowPlaying | null) => void;

const CUSTOM_MANIFEST_URL = '/assets/themes/custom/manifest.json';
/** Decoded themes kept (≈10 MB of PCM each): phones keep few, iOS kills tabs that hoard memory. */
const LRU_LIMIT = DEVICE.handheld ? 6 : 28;
const CHAR_PLAY_VOLUME = 0.72;

/**
 * Dual-layer music engine for VERSUS // ARCHIVE:
 *  - Phase ambience beds (`title`, `draft`, `showdown`, `sudden_death`, `victory`) from local CC0 files.
 *  - Character entrance/reveal themes: custom local MP3 overrides -> official 30s Apple/iTunes previews ->
 *    local CC0 mood fallback tracks, with LRU caching, ReplayGain loudness normalization, hover prefetching,
 *    smooth crossfades, seamless bed looping, and automatic phase-bed ducking.
 */
export class MusicManager {
  private readonly audio: AudioManager;
  private bedDuck: GainNode | null = null;
  private readonly phaseBuffers = new Map<PhaseBedId, AudioBuffer>();
  private readonly moodBuffers = new Map<MoodId, AudioBuffer>();
  private readonly moodGains = new WeakMap<AudioBuffer, number>();
  private readonly moodLoads = new Map<MoodId, Promise<AudioBuffer | null>>();
  private readonly charCache = new Map<string, DecodedTrack>();
  private readonly charLoads = new Map<string, Promise<DecodedTrack | null>>();
  private customManifest: Record<string, CustomManifestEntry> = {};

  private desiredPhase: PhaseBedId | null = null;
  private desiredPhaseLoop: boolean | undefined = undefined;
  private activePhaseVoice: ActiveVoice | null = null;
  private phaseToken = 0;
  private phaseStartTimer: number | null = null;
  private phaseLoopTimer: number | null = null;
  private bedRestoreTimer: number | null = null;

  private activeCharId: string | null = null;
  private activeCharVoice: ActiveVoice | null = null;
  private charStartTimer: number | null = null;
  private charLoopTimer: number | null = null;
  private playToken = 0;
  private pendingChar: { id: string; track: DecodedTrack; token: number; fadeIn: number } | null = null;

  private nowPlaying: NowPlaying | null = null;
  private readonly trackListeners = new Set<TrackListener>();
  private initialized = false;

  constructor(audio: AudioManager) {
    this.audio = audio;
    audio.onUnlock(() => this.handleUnlock());
  }

  private ensureBedDuck(): GainNode | null {
    const ctx = this.audio.context;
    const input = this.audio.musicInput;
    if (!ctx || !input) return null;
    if (!this.bedDuck) {
      const g = ctx.createGain();
      g.gain.value = this.activeCharId ? 0.0001 : 1;
      g.connect(input);
      this.bedDuck = g;
    }
    return this.bedDuck;
  }

  /** Load custom theme index + 5 local phase beds. Non-blocking for remote character themes. */
  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.ensureBedDuck();

    const loadCustom = fetch(CUSTOM_MANIFEST_URL)
      .then(async (r) => {
        if (!r.ok) return;
        const json = (await r.json()) as Record<string, CustomManifestEntry>;
        if (json && typeof json === 'object') this.customManifest = json;
      })
      .catch(() => {
        /* ignore missing custom manifest */
      });

    const loadBeds = Promise.all(
      (Object.keys(PHASE_BEDS) as PhaseBedId[]).map(async (id) => {
        const buf = await this.fetchAndDecode(PHASE_BEDS[id].url);
        if (buf) this.phaseBuffers.set(id, buf);
      }),
    );

    await Promise.all([loadCustom, loadBeds]);
    // If playPhase was requested before the buffer finished decoding, start it now
    if (
      this.desiredPhase &&
      !this.activePhaseVoice &&
      this.phaseStartTimer === null &&
      this.audio.context?.state === 'running'
    ) {
      this.startPhaseInternal(this.desiredPhase, 0.9, this.desiredPhaseLoop, this.phaseToken);
    }
  }

  private handleUnlock(): void {
    if (this.desiredPhase && !this.activePhaseVoice && this.phaseStartTimer === null) {
      this.startPhaseInternal(this.desiredPhase, 1.0, this.desiredPhaseLoop, this.phaseToken);
    }
    if (
      this.pendingChar &&
      this.pendingChar.token === this.playToken &&
      this.pendingChar.id === this.activeCharId
    ) {
      const pending = this.pendingChar;
      this.pendingChar = null;
      this.startCharacterVoice(pending.id, pending.track, pending.token, pending.fadeIn);
      this.emitTrack({
        characterId: pending.id,
        title: pending.track.title,
        artist: pending.track.artist,
        source: pending.track.source,
      });
    }
  }

  private async fetchAndDecode(url: string): Promise<AudioBuffer | null> {
    this.audio.musicInput; // ensure AudioContext exists
    const ctx = this.audio.context;
    if (!ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      return await ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private async getMoodBuffer(mood: MoodId): Promise<AudioBuffer | null> {
    const cached = this.moodBuffers.get(mood);
    if (cached) return cached;
    const inflight = this.moodLoads.get(mood);
    if (inflight) return inflight;
    const p = this.fetchAndDecode(FALLBACK_MOODS[mood].url).then((buf) => {
      this.moodLoads.delete(mood);
      if (buf) this.moodBuffers.set(mood, buf);
      return buf;
    });
    this.moodLoads.set(mood, p);
    return p;
  }

  private async refreshItunesPreview(trackId: number, country?: string): Promise<string | null> {
    try {
      const qs = country ? `&country=${encodeURIComponent(country)}` : '';
      const res = await fetch(`https://itunes.apple.com/lookup?id=${trackId}${qs}`);
      if (!res.ok) return null;
      const json = (await res.json()) as { results?: { previewUrl?: string }[] };
      const url = json.results?.[0]?.previewUrl;
      return typeof url === 'string' && url.startsWith('https://') ? url : null;
    } catch {
      return null;
    }
  }

  private cacheSet(id: string, track: DecodedTrack): void {
    if (this.charCache.has(id)) this.charCache.delete(id);
    this.charCache.set(id, track);
    while (this.charCache.size > LRU_LIMIT) {
      const oldest = this.charCache.keys().next().value;
      if (!oldest) break;
      this.charCache.delete(oldest);
    }
  }

  private async loadCharacterTrack(id: string): Promise<DecodedTrack | null> {
    const cached = this.charCache.get(id);
    if (cached) {
      // refresh LRU position
      this.charCache.delete(id);
      this.charCache.set(id, cached);
      return cached;
    }
    const inflight = this.charLoads.get(id);
    if (inflight) return inflight;

    const task = (async (): Promise<DecodedTrack | null> => {
      try {
        const spec = await getCharacterTheme(id);
        const custom = this.customManifest[id];
        if (custom?.url) {
          const buf = await this.fetchAndDecode(custom.url);
          if (buf) {
            const normGain = computeTrackNormalizeGain(buf);
            const tr: DecodedTrack = {
              buf,
              title: custom.title || spec.title || id,
              artist: custom.artist || 'Traccia locale',
              source: 'custom',
              startOffset: spec.startOffset ?? 0,
              volume: CHAR_PLAY_VOLUME * normGain,
            };
            this.cacheSet(id, tr);
            return tr;
          }
        }

        if (spec.previewUrl) {
          let buf = await this.fetchAndDecode(spec.previewUrl);
          if (!buf && spec.trackId) {
            const freshUrl = await this.refreshItunesPreview(spec.trackId, spec.country);
            if (freshUrl) buf = await this.fetchAndDecode(freshUrl);
          }
          if (buf) {
            const normGain = computeTrackNormalizeGain(buf);
            const tr: DecodedTrack = {
              buf,
              title: spec.title || 'Tema Personaggio',
              artist: spec.artist || 'Soundtrack',
              source: 'itunes',
              startOffset: spec.startOffset ?? 0,
              volume: CHAR_PLAY_VOLUME * normGain,
            };
            this.cacheSet(id, tr);
            return tr;
          }
        }

        const mood = FALLBACK_MOODS[spec.mood] ? spec.mood : 'epic_boss';
        const fallbackBuf = await this.getMoodBuffer(mood);
        if (fallbackBuf) {
          const moodDef = FALLBACK_MOODS[mood];
          // Several characters can share the same decoded recording.
          const normGain = this.moodGains.get(fallbackBuf) ?? computeTrackNormalizeGain(fallbackBuf);
          this.moodGains.set(fallbackBuf, normGain);
          const tr: DecodedTrack = {
            buf: fallbackBuf,
            title: moodDef.label,
            artist: 'Archivio Cinetico',
            source: 'fallback',
            startOffset: 0,
            volume: moodDef.volume * normGain,
          };
          this.cacheSet(id, tr);
          return tr;
        }
        return null;
      } finally {
        this.charLoads.delete(id);
      }
    })();

    this.charLoads.set(id, task);
    return task;
  }

  /** Warm cache in background before a character card appears. */
  prefetchCharacter(id: string): void {
    if (!id || this.charCache.has(id) || this.charLoads.has(id)) return;
    void this.loadCharacterTrack(id);
  }

  get currentCharacterId(): string | null {
    return this.activeCharId;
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

  private stopVoice(voice: ActiveVoice | null, fadeSec: number): void {
    if (!voice) return;
    if (voice.stopTimer !== null) {
      window.clearTimeout(voice.stopTimer);
      voice.stopTimer = null;
    }
    const ctx = this.audio.context;
    if (!ctx) return;
    const t = ctx.currentTime;
    const fade = Math.max(0.03, fadeSec);
    voice.gain.gain.cancelScheduledValues(t);
    voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), t);
    voice.gain.gain.linearRampToValueAtTime(0.0001, t + fade);
    try {
      voice.src.stop(t + fade + 0.02);
    } catch {
      /* already stopped */
    }
  }

  private setBedDuck(target: number, durationSec: number): void {
    const ctx = this.audio.context;
    const node = this.ensureBedDuck();
    if (!ctx || !node) return;
    const t = ctx.currentTime;
    node.gain.cancelScheduledValues(t);
    node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), t);
    node.gain.linearRampToValueAtTime(Math.max(0.0001, target), t + Math.max(0.05, durationSec));
  }

  /* ── Character Theme Playback ────────────────────────────── */

  playCharacter(
    id: string,
    opts: { delay?: number; fadeIn?: number; duck?: number; duckHold?: number } = {},
  ): void {
    if (id === this.activeCharId && (this.activeCharVoice || this.charStartTimer !== null)) {
      return;
    }

    if (this.charStartTimer !== null) {
      window.clearTimeout(this.charStartTimer);
      this.charStartTimer = null;
    }
    if (this.charLoopTimer !== null) {
      window.clearTimeout(this.charLoopTimer);
      this.charLoopTimer = null;
    }
    if (this.bedRestoreTimer !== null) {
      window.clearTimeout(this.bedRestoreTimer);
      this.bedRestoreTimer = null;
    }

    const token = ++this.playToken;
    this.activeCharId = id;
    this.pendingChar = null;

    // Fade previous character theme cleanly & lower background phase bed
    if (this.activeCharVoice) {
      this.stopVoice(this.activeCharVoice, 0.35);
      this.activeCharVoice = null;
    }
    this.setBedDuck(0.0001, 0.45);

    if (opts.duck !== undefined && opts.duck < 1) {
      this.audio.duckMusic(opts.duck, opts.duckHold ?? 0.85, 0.04, 0.65);
    }

    const delayMs = Math.max(0, (opts.delay ?? 0) * 1000);
    const trackPromise = this.loadCharacterTrack(id);

    const launch = async () => {
      this.charStartTimer = null;
      const track = await trackPromise;
      if (token !== this.playToken || this.activeCharId !== id) return;
      if (!track) {
        this.emitTrack(null);
        return;
      }
      const ctx = this.audio.context;
      const input = this.audio.musicInput;
      if (!ctx || !input || ctx.state !== 'running') {
        this.pendingChar = { id, track, token, fadeIn: opts.fadeIn ?? 0.35 };
        return;
      }
      this.pendingChar = null;
      this.startCharacterVoice(id, track, token, opts.fadeIn ?? 0.35);
      this.emitTrack({
        characterId: id,
        title: track.title,
        artist: track.artist,
        source: track.source,
      });
    };

    if (delayMs > 0) {
      this.charStartTimer = window.setTimeout(() => void launch(), delayMs);
    } else {
      void launch();
    }
  }

  private startCharacterVoice(id: string, track: DecodedTrack, token: number, fadeIn: number): void {
    const ctx = this.audio.context;
    const input = this.audio.musicInput;
    if (!ctx || !input || token !== this.playToken) return;

    const src = ctx.createBufferSource();
    src.buffer = track.buf;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const offset = Math.max(0, Math.min(Math.max(0, track.buf.duration - 2), track.startOffset));
    const playDur = Math.max(1, track.buf.duration - offset);
    const fadeOutTail = Math.min(1.6, playDur * 0.25);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(track.volume, now + Math.max(0.05, fadeIn));
    if (playDur > fadeIn + fadeOutTail + 0.2) {
      gain.gain.setValueAtTime(track.volume, now + playDur - fadeOutTail);
      gain.gain.linearRampToValueAtTime(0.0001, now + playDur);
    }

    src.connect(gain);
    gain.connect(input);
    src.start(now, offset);

    const voice: ActiveVoice = { src, gain, stopTimer: null };
    this.activeCharVoice = voice;
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      if (this.activeCharVoice === voice) this.activeCharVoice = null;
    };

    // Seamless self-crossfade loop if the player lingers longer than the 30s preview
    const loopAfterMs = Math.max(2000, (playDur - 1.6) * 1000);
    this.charLoopTimer = window.setTimeout(() => {
      if (token !== this.playToken || this.activeCharId !== id) return;
      this.stopVoice(voice, 1.4);
      this.startCharacterVoice(id, { ...track, startOffset: 0 }, token, 1.4);
    }, loopAfterMs);
  }

  stopCharacter(fadeSec = 0.65, restoreBedDelaySec?: number): void {
    this.playToken++;
    if (this.charStartTimer !== null) {
      window.clearTimeout(this.charStartTimer);
      this.charStartTimer = null;
    }
    if (this.charLoopTimer !== null) {
      window.clearTimeout(this.charLoopTimer);
      this.charLoopTimer = null;
    }
    if (this.bedRestoreTimer !== null) {
      window.clearTimeout(this.bedRestoreTimer);
      this.bedRestoreTimer = null;
    }
    this.activeCharId = null;
    this.pendingChar = null;
    if (this.activeCharVoice) {
      this.stopVoice(this.activeCharVoice, fadeSec);
      this.activeCharVoice = null;
    }
    this.emitTrack(null);
    if (this.desiredPhase) {
      const restoreDelay = restoreBedDelaySec ?? (this.desiredPhase === 'draft' ? 1.25 : 0.1);
      if (restoreDelay <= 0) {
        this.setBedDuck(1, 0.9);
      } else {
        this.bedRestoreTimer = window.setTimeout(() => {
          this.bedRestoreTimer = null;
          if (!this.activeCharId && this.desiredPhase) this.setBedDuck(1, 1.0);
        }, restoreDelay * 1000);
      }
    }
  }

  /* ── Phase Ambience Beds ─────────────────────────────────── */

  playPhase(phase: PhaseBedId, opts: { fadeIn?: number; loop?: boolean; delay?: number } = {}): void {
    const delaySec = Math.max(0, opts.delay ?? 0);
    if (
      this.desiredPhase === phase &&
      this.desiredPhaseLoop === opts.loop &&
      (this.activePhaseVoice || this.phaseStartTimer !== null) &&
      delaySec === 0
    ) {
      return;
    }

    if (this.phaseStartTimer !== null) {
      window.clearTimeout(this.phaseStartTimer);
      this.phaseStartTimer = null;
    }
    if (this.phaseLoopTimer !== null) {
      window.clearTimeout(this.phaseLoopTimer);
      this.phaseLoopTimer = null;
    }

    const token = ++this.phaseToken;
    this.desiredPhase = phase;
    this.desiredPhaseLoop = opts.loop;

    if (delaySec > 0) {
      if (this.activePhaseVoice) {
        this.stopVoice(this.activePhaseVoice, Math.min(0.65, delaySec));
        this.activePhaseVoice = null;
      }
      this.phaseStartTimer = window.setTimeout(() => {
        this.phaseStartTimer = null;
        if (token !== this.phaseToken || this.desiredPhase !== phase) return;
        if (this.audio.context?.state === 'running') {
          this.startPhaseInternal(phase, opts.fadeIn ?? 0.9, opts.loop, token);
        }
      }, delaySec * 1000);
      return;
    }

    if (this.audio.context?.state !== 'running') return;
    this.startPhaseInternal(phase, opts.fadeIn ?? 0.9, opts.loop, token);
  }

  private startPhaseInternal(
    phase: PhaseBedId,
    fadeIn: number,
    loopOverride: boolean | undefined,
    token: number,
    startOffset = 0,
  ): void {
    if (token !== this.phaseToken) return;
    const ctx = this.audio.context;
    const bedDuck = this.ensureBedDuck();
    const buf = this.phaseBuffers.get(phase);
    if (!ctx || !bedDuck || !buf || ctx.state !== 'running') return;

    if (this.phaseLoopTimer !== null) {
      window.clearTimeout(this.phaseLoopTimer);
      this.phaseLoopTimer = null;
    }
    if (this.activePhaseVoice) {
      this.stopVoice(this.activePhaseVoice, Math.max(0.65, fadeIn));
      this.activePhaseVoice = null;
    }

    const def = PHASE_BEDS[phase];
    const shouldLoop = loopOverride ?? def.loop;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = false;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const effectiveOffset = startOffset > 0 && buf.duration > startOffset + 2 ? startOffset : 0;
    const playDur = Math.max(1, buf.duration - effectiveOffset);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(def.volume, now + Math.max(0.08, fadeIn));
    if (!shouldLoop) {
      const fadeOutTail = Math.min(1.6, playDur * 0.25);
      if (playDur > fadeIn + fadeOutTail + 0.2) {
        gain.gain.setValueAtTime(def.volume, now + playDur - fadeOutTail);
        gain.gain.linearRampToValueAtTime(0.0001, now + playDur);
      }
    }

    src.connect(gain);
    gain.connect(bedDuck);
    if (effectiveOffset > 0) src.start(now, effectiveOffset);
    else src.start(now);

    const voice: ActiveVoice = { src, gain, stopTimer: null };
    this.activePhaseVoice = voice;
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      if (this.activePhaseVoice === voice) {
        this.activePhaseVoice = null;
        if (!shouldLoop && this.desiredPhase === phase && token === this.phaseToken) {
          this.desiredPhase = null;
        }
      }
    };

    if (shouldLoop) {
      const xfade = Math.min(2.0, playDur * 0.18);
      const nextAfterMs = Math.max(2000, (playDur - xfade) * 1000);
      this.phaseLoopTimer = window.setTimeout(() => {
        this.phaseLoopTimer = null;
        if (token !== this.phaseToken || this.desiredPhase !== phase) return;
        this.startPhaseInternal(phase, xfade, loopOverride, token, 0.06);
      }, nextAfterMs);
    }
  }

  stopPhase(fadeOut = 0.55): void {
    this.phaseToken++;
    if (this.phaseStartTimer !== null) {
      window.clearTimeout(this.phaseStartTimer);
      this.phaseStartTimer = null;
    }
    if (this.phaseLoopTimer !== null) {
      window.clearTimeout(this.phaseLoopTimer);
      this.phaseLoopTimer = null;
    }
    this.desiredPhase = null;
    this.desiredPhaseLoop = undefined;
    if (this.activePhaseVoice) {
      this.stopVoice(this.activePhaseVoice, fadeOut);
      this.activePhaseVoice = null;
    }
  }
}
