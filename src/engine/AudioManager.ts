import { MusicDucking } from './musicDucking';

export interface SfxVariant {
  url: string;
  volume?: number;
  /** Skip a recording's lead-in to keep the attack aligned across takes. */
  offset?: number;
}

export interface SfxDuck {
  /** Target duck gain (0..1) while the SFX peaks. */
  level: number;
  /** Seconds to hold the duck before releasing. */
  hold: number;
}

export interface SfxDefinition extends SfxVariant {
  /** Optional alternate recordings (round-robin non-repeating pool with own mix gain). */
  variants?: readonly SfxVariant[];
  /** Default ± pitch jitter ratio (0.04 = ±4%). */
  pitchJitter?: number;
  /** Minimum seconds between two plays of this key (anti machine-gun). */
  minInterval?: number;
  /** Maximum simultaneous voices of this key. */
  maxVoices?: number;
  /** Automatically dip the music bus when this SFX plays. */
  duck?: SfxDuck;
}

export type SfxManifest = Record<string, SfxDefinition>;

export interface PlayOptions {
  /** Gain multiplier on top of the definition volume. */
  volume?: number;
  /** Override pitch jitter ratio. */
  pitchJitter?: number;
  /** Base playback rate (1 = original). */
  rate?: number;
  /** Seconds to wait before playing. */
  delay?: number;
  /** Stereo pan −1..1 (P1 left, P2 right). */
  pan?: number;
  /** End position for a moving source. Travel lasts for the audible clip. */
  panEnd?: number;
  /** Start offset into the buffer (seconds). */
  offset?: number;
  /** Maximum audible time, in seconds after pitch changes, including a soft release. */
  duration?: number;
  /** Play the recording from its end to its start: what broke comes together again. `offset` counts from its end. */
  reverse?: boolean;
}

export interface Voice {
  stop(fade?: number): void;
  onended?: () => void;
}

interface ActiveVoice extends Voice {
  key: string;
  start: number;
  end: number;
}

export interface AudioState {
  muted: boolean;
  masterVolume: number;
  sfxMuted: boolean;
  volume: number;
  musicMuted: boolean;
  musicVolume: number;
}

type Listener = (state: AudioState) => void;

const LS_KEY = 'versus-archive.audio';
const DEFAULT_LEVELS = { masterVolume: 1, volume: 0.9, musicVolume: 0.72 };
/** Ceiling of the audio context's sample rate, Hz (see `ensureContext`). */
const MAX_SAMPLE_RATE = 48000;

interface LoadedVariant {
  buf: AudioBuffer;
  volume: number;
  offset: number;
}

/** Recorded one-shots and streaming cues share independent SFX/music faders and a master fader. */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private sfxVolGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private musicIn: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicPauseGain: GainNode | null = null;
  private ducking: MusicDucking | null = null;
  private musicVolGain: GainNode | null = null;
  private musicCompressor: DynamicsCompressorNode | null = null;

  private master: GainNode | null = null;
  private visGain: GainNode | null = null;

  private readonly pools = new Map<string, LoadedVariant[]>();
  private readonly lastPoolIdx = new Map<string, number>();
  /** Recordings turned back to front, once each (`PlayOptions.reverse`). */
  private readonly mirrored = new WeakMap<AudioBuffer, AudioBuffer>();
  private manifest: SfxManifest = {};
  private readonly voices = new Set<ActiveVoice>();
  private readonly cooldownUntil = new Map<string, number>();
  private readonly listeners = new Set<Listener>();
  private readonly unlockListeners = new Set<() => void>();

  private unlocked = false;
  private _muted = false;
  private _masterVolume = DEFAULT_LEVELS.masterVolume;
  private _sfxMuted = false;
  /** Slider position 0..1; the applied gain is volume². */
  private _volume = DEFAULT_LEVELS.volume;
  private _musicMuted = false;
  private _musicVolume = DEFAULT_LEVELS.musicVolume;
  private _paused = false;

  readonly missing: string[] = [];

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null') as Partial<AudioState> | null;
      if (saved) {
        this._muted = !!saved.muted;
        if (typeof saved.masterVolume === 'number') this._masterVolume = Math.max(0, Math.min(1, saved.masterVolume));
        this._sfxMuted = !!saved.sfxMuted;
        if (typeof saved.volume === 'number') this._volume = Math.max(0, Math.min(1, saved.volume));
        this._musicMuted = !!saved.musicMuted;
        if (typeof saved.musicVolume === 'number') this._musicVolume = Math.max(0, Math.min(1, saved.musicVolume));
      }
    } catch {
      /* ignore */
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.visGain || !this.ctx) return;
        const t = this.ctx.currentTime;
        if (document.hidden) this.stopEffects(0.035);
        this.visGain.gain.cancelScheduledValues(t);
        this.visGain.gain.setTargetAtTime(document.hidden ? 0 : 1, t, document.hidden ? 0.012 : 0.06);
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      // Some mobile browsers temporarily run out of output devices/contexts.
      return null;
    }
    // The context follows the output device, and decoded audio follows the context: on a 192 or 384 kHz DAC a 30 s
    // theme took 92 MB instead of 11, and reading its loudness froze a frame for 200 ms. Nothing here is recorded
    // above 48 kHz.
    if (ctx.sampleRate > MAX_SAMPLE_RATE) {
      try {
        const capped = new Ctor({ latencyHint: 'interactive', sampleRate: MAX_SAMPLE_RATE });
        void ctx.close();
        ctx = capped;
      } catch {
        // the browser insists on the device's rate
      }
    }

    // Keep headroom after summing music and effects, including wide stereo hits.
    const visGain = ctx.createGain();
    visGain.gain.value = typeof document !== 'undefined' && document.hidden ? 0 : 1;
    const master = ctx.createGain();
    master.gain.value = this.effectiveMasterGain;
    const masterLimiter = ctx.createDynamicsCompressor();
    masterLimiter.threshold.value = -2.5;
    masterLimiter.knee.value = 0;
    masterLimiter.ratio.value = 20;
    masterLimiter.attack.value = 0;
    masterLimiter.release.value = 0.08;
    masterLimiter.connect(master);
    master.connect(visGain);
    visGain.connect(ctx.destination);

    // SFX chain: voices → bus (0.79 trim) → sfxVolGain → limiter (−4 dB) → masterLimiter
    const bus = ctx.createGain();
    bus.gain.value = 0.79;
    const sfxVolGain = ctx.createGain();
    sfxVolGain.gain.value = this.effectiveSfxGain;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0;
    limiter.release.value = 0.12;
    bus.connect(sfxVolGain);
    sfxVolGain.connect(limiter);
    limiter.connect(masterLimiter);

    // Music chain: musicIn → musicHpf (28 Hz) → musicFilter (pause LP) → musicPauseGain → musicDuck → musicVolGain → musicCompressor (−3 dB) → masterLimiter
    const musicIn = ctx.createGain();
    musicIn.gain.value = 1;
    const musicHpf = ctx.createBiquadFilter();
    musicHpf.type = 'highpass';
    musicHpf.frequency.value = 28;
    musicHpf.Q.value = 0.7;
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = this._paused ? 850 : 20000;
    musicFilter.Q.value = 0.7;
    const musicPauseGain = ctx.createGain();
    musicPauseGain.gain.value = this._paused ? 0.45 : 1;
    const musicDuck = ctx.createGain();
    musicDuck.gain.value = 1;
    const musicVolGain = ctx.createGain();
    musicVolGain.gain.value = this.effectiveMusicGain;
    const musicLimiter = ctx.createDynamicsCompressor();
    musicLimiter.threshold.value = -3;
    musicLimiter.knee.value = 3;
    musicLimiter.ratio.value = 6;
    musicLimiter.attack.value = 0.005;
    musicLimiter.release.value = 0.18;
    musicIn.connect(musicHpf);
    musicHpf.connect(musicFilter);
    musicFilter.connect(musicPauseGain);
    musicPauseGain.connect(musicDuck);
    musicDuck.connect(musicVolGain);
    musicVolGain.connect(musicLimiter);
    musicLimiter.connect(masterLimiter);

    this.ctx = ctx;
    this.bus = bus;
    this.sfxVolGain = sfxVolGain;
    this.compressor = limiter;
    this.musicIn = musicIn;
    this.musicFilter = musicFilter;
    this.musicPauseGain = musicPauseGain;
    this.ducking = new MusicDucking(musicDuck);
    this.ducking.setDepth(this.duckDepth);
    this.musicVolGain = musicVolGain;
    this.musicCompressor = musicLimiter;
    this.master = master;
    this.visGain = visGain;
    ctx.addEventListener('statechange', () => {
      if (ctx.state !== 'running') this.unlocked = false;
    });
    return ctx;
  }

  /**
   * Resume the context on user gestures (autoplay policy). The listeners stay for the whole session:
   * iOS Safari (calls, lock screen) and Chrome (output-device change) can suspend a running context
   * later, and the next tap/key brings audio back cleanly.
   */
  attachUnlock(target: EventTarget = window): void {
    const fireUnlock = () => {
      this.unlocked = true;
      for (const cb of [...this.unlockListeners]) {
        try {
          cb();
        } catch {
          /* ignore */
        }
      }
    };
    const unlock = () => {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'running') {
        if (!this.unlocked) fireUnlock();
        return;
      }
      void ctx.resume().then(() => {
        if (ctx.state === 'running' && !this.unlocked) fireUnlock();
      }).catch(() => { /* retry on the next gesture */ });
    };
    // iOS Safari resumes a context only from the end of a touch (touchend / click), Chrome from pointerdown: listen
    // to both ends, for good (a call or the lock screen suspends the context again later)
    for (const event of ['pointerdown', 'keydown', 'touchstart', 'touchend', 'click']) {
      target.addEventListener(event, unlock, { capture: true, passive: true });
    }
  }

  onUnlock(cb: () => void): () => void {
    this.unlockListeners.add(cb);
    if (this.unlocked && this.ctx?.state === 'running') cb();
    return () => this.unlockListeners.delete(cb);
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /** Input node for MusicManager (routed through pause filter, auto-ducking, music volume & limiter). */
  get musicInput(): AudioNode | null {
    this.ensureContext();
    return this.musicIn;
  }

  /** Long, timeline-synchronised effects share the same mix as one-shots. */
  get effectsInput(): AudioNode | null {
    this.ensureContext();
    return this.bus;
  }

  /** Fetch + decode every file (and variant) in the manifest. Failures are logged, never thrown. */
  async load(manifest: SfxManifest, onProgress?: (done: number, total: number) => void): Promise<void> {
    this.manifest = { ...this.manifest, ...manifest };
    const ctx = this.ensureContext();
    if (!ctx) return;
    const entries = Object.entries(manifest);
    let done = 0;

    await Promise.all(entries.map(async ([key, def]) => {
      const takes = [def, ...(def.variants ?? [])];
      const loaded = await Promise.all(takes.map(async (take): Promise<LoadedVariant | null> => {
        try {
          const res = await fetch(take.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await ctx.decodeAudioData(await res.arrayBuffer());
          return { buf, volume: take.volume ?? def.volume ?? 1, offset: take.offset ?? 0 };
        } catch (err) {
          console.warn(`[AudioManager] could not load "${key}" (${take.url}):`, err);
          return null;
        }
      }));
      const pool = loaded.filter((take): take is LoadedVariant => take !== null);
      if (pool.length) this.pools.set(key, pool);
      else this.missing.push(key);
      done++;
      onProgress?.(done, entries.length);
    }));
  }

  has(key: string): boolean {
    return this.pools.has(key);
  }

  duration(key: string): number {
    return this.pools.get(key)?.[0]?.buf.duration ?? 0;
  }

  private backwards(buf: AudioBuffer): AudioBuffer {
    let mirror = this.mirrored.get(buf);
    if (!mirror) {
      mirror = new AudioBuffer({ length: buf.length, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const samples = mirror.getChannelData(c);
        samples.set(buf.getChannelData(c));
        samples.reverse();
      }
      this.mirrored.set(buf, mirror);
    }
    return mirror;
  }

  private pickVariant(key: string, pool: LoadedVariant[]): number {
    if (pool.length === 1) return 0;
    const prev = this.lastPoolIdx.get(key);
    const count = prev === undefined ? pool.length : pool.length - 1;
    let idx = Math.floor(Math.random() * count);
    if (prev !== undefined && idx >= prev) idx++;
    return idx;
  }

  /** Cinematic direction. A level of one releases all pending dips on skip. */
  duckMusic(level: number, holdSec: number, attackSec = 0.04, releaseSec = 0.55): void {
    if (level >= 0.99) this.ducking?.clear(releaseSec);
    else if (this.ctx?.state === 'running' && this.duckDepth > 0 && !this._paused && !document.hidden) {
      this.ducking?.add(this.ctx.currentTime, Math.max(0.08, level), holdSec, attackSec, releaseSec);
    }
  }

  /** Apply muffled low-pass filter + pause dip on dedicated nodes decoupled from musicDuck. */
  setPaused(paused: boolean): void {
    if (paused === this._paused) return;
    this._paused = paused;
    if (paused) this.stopEffects(0.1, true);
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (this.musicFilter) {
      this.musicFilter.frequency.cancelScheduledValues(t);
      this.musicFilter.frequency.setTargetAtTime(paused ? 850 : 20000, t, 0.08);
    }
    if (this.musicPauseGain) {
      this.musicPauseGain.gain.cancelScheduledValues(t);
      this.musicPauseGain.gain.setTargetAtTime(paused ? 0.45 : 1, t, 0.08);
    }
  }

  /** Cancel in-flight and future cues together when the table is cleared. */
  stopEffects(fade = 0.06, keepUi = false): void {
    this.ducking?.clear();
    this.cooldownUntil.clear();
    for (const voice of this.voices) {
      if (!keepUi || !voice.key.startsWith('ui_')) voice.stop(fade);
    }
  }

  play(key: string, opts: PlayOptions = {}): Voice | null {
    const ctx = this.ctx;
    const def = this.manifest[key];
    const pool = this.pools.get(key);
    const callVol = opts.volume ?? 1;
    if (!ctx || !def || !pool || !this.bus || ctx.state !== 'running') return null;
    if (this.muted || this.sfxMuted || callVol <= 0 || document.hidden) return null;
    if (this._paused && !key.startsWith('ui_')) return null;

    // Compare actual onsets. Reserving a delayed tick mustn't swallow a click now.
    const start = ctx.currentTime + Math.max(0, opts.delay ?? 0);
    const minInterval = def.minInterval ?? 0.03;
    if (start < (this.cooldownUntil.get(key) ?? 0)) return null;

    const index = this.pickVariant(key, pool);
    const picked = pool[index]!;
    const jitter = opts.pitchJitter ?? def.pitchJitter ?? 0.04;
    const rate = Math.max(0.05, (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter));
    const buf = opts.reverse ? this.backwards(picked.buf) : picked.buf;
    // the silence cut off the head of a recording is at the far end of its mirror
    const offset = Math.max(0, opts.offset ?? (opts.reverse ? 0 : picked.offset));
    const available = (buf.duration - offset) / rate;
    const length = Math.min(available, opts.duration ?? Infinity);
    if (!(length > 0)) return null;
    const end = start + length;
    let active = 0;
    for (const other of this.voices) {
      if (other.key !== key) continue;
      if (Math.abs(other.start - start) < minInterval) return null;
      if (other.end > start && other.start < end) active++;
    }
    if (active >= (def.maxVoices ?? 6)) return null;
    this.lastPoolIdx.set(key, index);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;

    // Preserve the transient on intact samples. Feather cuts on both sides, in
    // audio-clock seconds (the duration argument of start() is in buffer time).
    const gain = ctx.createGain();
    const vol = picked.volume * callVol;
    if (offset > 0) {
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(vol, start + Math.min(0.006, length * 0.1));
    } else gain.gain.value = vol;
    if (length < available) {
      gain.gain.setValueAtTime(vol, end - Math.min(0.12, length * 0.28));
      gain.gain.linearRampToValueAtTime(0, end);
    }
    src.connect(gain);
    let tail: AudioNode = gain;
    if ((opts.pan !== undefined || opts.panEnd !== undefined) && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, opts.pan ?? 0)), start);
      if (opts.panEnd !== undefined) panner.pan.linearRampToValueAtTime(Math.max(-1, Math.min(1, opts.panEnd)), end);
      gain.connect(panner);
      tail = panner;
    }
    tail.connect(this.bus);

    const duck = def.duck;
    const releaseDip = duck && callVol >= 0.65 && this.duckDepth > 0
      ? this.ducking?.add(start, duck.level, Math.min(length, duck.hold))
      : undefined;
    const voice: ActiveVoice = {
      key, start, end,
      stop: (fade = 0.06) => {
        if (!this.voices.delete(voice)) return;
        releaseDip?.();
        const t = ctx.currentTime;
        // A cancelled delayed accent must never start inside its own release.
        if (t <= start || fade <= 0) {
          src.stop(t);
          return;
        }
        const stopAt = Math.min(end, t + fade);
        if (stopAt >= end) return;
        const level = gain.gain;
        if (level.cancelAndHoldAtTime) level.cancelAndHoldAtTime(t);
        else {
          const value = level.value;
          level.cancelScheduledValues(t);
          level.setValueAtTime(value, t);
        }
        level.linearRampToValueAtTime(0, stopAt);
        src.stop(stopAt);
      },
    };
    this.voices.add(voice);
    src.onended = () => {
      // Short taps can finish before their minimum interval expires.
      if (this.voices.delete(voice) && start + minInterval > ctx.currentTime) {
        this.cooldownUntil.set(key, start + minInterval);
      }
      src.disconnect();
      gain.disconnect();
      if (tail !== gain) tail.disconnect();
      voice.onended?.();
    };
    src.start(start, offset);
    if (length < available) src.stop(end);
    return voice;
  }

  /* ── master & music controls ────────────────────────────── */
  get muted(): boolean {
    return this._muted || this._masterVolume === 0;
  }

  get masterVolume(): number {
    return this._masterVolume;
  }

  get volume(): number {
    return this._volume;
  }

  get sfxMuted(): boolean {
    return this._sfxMuted || this._volume === 0;
  }

  get musicMuted(): boolean {
    return this._musicMuted || this._musicVolume === 0;
  }

  get musicVolume(): number {
    return this._musicVolume;
  }

  setVolume(v: number): void {
    if (!Number.isFinite(v)) return;
    this._volume = Math.max(0, Math.min(1, v));
    if (this._volume > 0) this._sfxMuted = false;
    this.applyLevels();
  }

  setSfxMuted(m: boolean): void {
    this._sfxMuted = m;
    if (!m && !this._volume) this._volume = 0.5;
    this.applyLevels();
  }

  toggleSfxMute(): boolean {
    this.setSfxMuted(!this.sfxMuted);
    return this.sfxMuted;
  }

  setMasterVolume(v: number): void {
    if (!Number.isFinite(v)) return;
    this._masterVolume = Math.max(0, Math.min(1, v));
    if (this._masterVolume > 0) this._muted = false;
    this.applyLevels();
  }

  setMuted(m: boolean): void {
    this._muted = m;
    if (!m && !this._masterVolume) this._masterVolume = 0.5;
    this.applyLevels();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMusicVolume(v: number): void {
    if (!Number.isFinite(v)) return;
    this._musicVolume = Math.max(0, Math.min(1, v));
    if (this._musicVolume > 0 && this._musicMuted) this._musicMuted = false;
    this.applyLevels();
  }

  setMusicMuted(m: boolean): void {
    this._musicMuted = m;
    if (!m && !this._musicVolume) this._musicVolume = 0.5;
    this.applyLevels();
  }

  toggleMusicMute(): boolean {
    this.setMusicMuted(!this.musicMuted);
    return this.musicMuted;
  }

  resetSettings(): void {
    this._muted = this._sfxMuted = this._musicMuted = false;
    this._masterVolume = DEFAULT_LEVELS.masterVolume;
    this._volume = DEFAULT_LEVELS.volume;
    this._musicVolume = DEFAULT_LEVELS.musicVolume;
    this.applyLevels();
  }

  private get effectiveMasterGain(): number {
    return this.muted ? 0 : this._masterVolume * this._masterVolume;
  }

  private get effectiveSfxGain(): number {
    return this.sfxMuted ? 0 : this._volume * this._volume;
  }

  private get effectiveMusicGain(): number {
    return this.musicMuted ? 0 : this._musicVolume * this._musicVolume;
  }

  private get duckDepth(): number {
    if (this.muted || this.musicMuted || this.sfxMuted) return 0;
    return Math.min(1, this.effectiveSfxGain / 0.81);
  }

  private snapshot(): AudioState {
    return {
      muted: this.muted, masterVolume: this.masterVolume,
      sfxMuted: this.sfxMuted, volume: this.volume,
      musicMuted: this.musicMuted, musicVolume: this.musicVolume,
    };
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    l(this.snapshot());
    return () => this.listeners.delete(l);
  }

  private applyLevels(): void {
    if (this.ctx) {
      if (this.muted || this.sfxMuted) this.stopEffects(0.025);
      this.ducking?.setDepth(this.duckDepth);
      const t = this.ctx.currentTime;
      if (this.master) {
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(this.effectiveMasterGain, t, this.muted ? 0.009 : 0.025);
      }
      if (this.sfxVolGain) {
        this.sfxVolGain.gain.cancelScheduledValues(t);
        this.sfxVolGain.gain.setTargetAtTime(this.effectiveSfxGain, t, 0.03);
      }
      if (this.musicVolGain) {
        this.musicVolGain.gain.cancelScheduledValues(t);
        this.musicVolGain.gain.setTargetAtTime(this.effectiveMusicGain, t, 0.04);
      }
    }
    const snapshot = this.snapshot();
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
    } catch {
      /* ignore */
    }
    for (const l of this.listeners) l(snapshot);
  }

  /** Expose for advanced routing (e.g. ducking during cinematics). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  get output(): DynamicsCompressorNode | null {
    return this.compressor;
  }

  get musicOutput(): DynamicsCompressorNode | null {
    return this.musicCompressor;
  }
}
