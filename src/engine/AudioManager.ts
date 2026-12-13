/**
 * Real-SFX & Dual-Bus Audio Player (no procedural synthesis).
 * Decodes local SFX + round-robin variants into AudioBuffers and plays them with
 * per-play pitch jitter, gain, delay, stereo pan, and automatic music ducking through:
 *   SFX Bus (0.79 trim) → SFX Volume → SFX Limiter (−4 dB) ──┐
 *   Music Input → Pause LP Filter → Duck Gain → Music Vol → Music Limiter (−2 dB) ─┴→ Master Mute → Out
 */

export interface SfxVariant {
  url: string;
  volume?: number;
}

export interface SfxDuck {
  /** Target duck gain (0..1) while the SFX peaks. */
  level: number;
  /** Seconds to hold the duck before releasing. */
  hold: number;
}

export interface SfxDefinition {
  /** Local URL, e.g. "/assets/sfx/ui_click.mp3". */
  url: string;
  /** Base linear gain (loudness-normalised mix level; may exceed 1 for quiet files). */
  volume?: number;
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
  /** Start offset into the buffer (seconds). */
  offset?: number;
  /** Fade-out over the last N seconds of `duration`. */
  duration?: number;
}

export interface Voice {
  stop(fade?: number): void;
}

export interface AudioState {
  muted: boolean;
  volume: number;
  musicMuted: boolean;
  musicVolume: number;
}

type Listener = (state: AudioState) => void;

const LS_KEY = 'versus-archive.audio';
/** Ceiling of the audio context's sample rate, Hz (see `ensureContext`). */
const MAX_SAMPLE_RATE = 48000;

interface LoadedVariant {
  buf: AudioBuffer;
  volume: number;
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private sfxVolGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private musicIn: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicPauseGain: GainNode | null = null;
  private musicDuck: GainNode | null = null;
  private musicVolGain: GainNode | null = null;
  private musicCompressor: DynamicsCompressorNode | null = null;

  private master: GainNode | null = null;
  private visGain: GainNode | null = null;

  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pools = new Map<string, LoadedVariant[]>();
  private readonly lastPoolIdx = new Map<string, number>();
  private manifest: SfxManifest = {};
  private readonly lastPlayed = new Map<string, number>();
  private readonly voices = new Map<string, number>();
  private readonly listeners = new Set<Listener>();
  private readonly unlockListeners = new Set<() => void>();

  private unlocked = false;
  private _muted = false;
  /** Slider position 0..1; the applied gain is volume². */
  private _volume = 0.9;
  private _musicMuted = false;
  private _musicVolume = 0.72;
  private _paused = false;
  private duckLevel = 1;
  private duckReleaseAt = 0;

  readonly missing: string[] = [];

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null') as Partial<AudioState> | null;
      if (saved) {
        this._muted = !!saved.muted;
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
        const target = document.hidden ? 0.0001 : 1;
        this.visGain.gain.cancelScheduledValues(t);
        this.visGain.gain.setTargetAtTime(target, t, 0.06);
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    let ctx = new Ctor({ latencyHint: 'interactive' });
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

    // Final master safety brickwall limiter → Master mute → Tab visibility gate → Destination
    const visGain = ctx.createGain();
    visGain.gain.value = typeof document !== 'undefined' && document.hidden ? 0.0001 : 1;
    const master = ctx.createGain();
    master.gain.value = this._muted ? 0 : 1;
    const masterLimiter = ctx.createDynamicsCompressor();
    masterLimiter.threshold.value = -1.5;
    masterLimiter.knee.value = 0;
    masterLimiter.ratio.value = 20;
    masterLimiter.attack.value = 0.001;
    masterLimiter.release.value = 0.08;
    masterLimiter.connect(master);
    master.connect(visGain);
    visGain.connect(ctx.destination);

    // SFX chain: voices → bus (0.79 trim) → sfxVolGain → limiter (−4 dB) → masterLimiter
    const bus = ctx.createGain();
    bus.gain.value = 0.79;
    const sfxVolGain = ctx.createGain();
    sfxVolGain.gain.value = this._volume * this._volume;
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
    this.musicDuck = musicDuck;
    this.musicVolGain = musicVolGain;
    this.musicCompressor = musicLimiter;
    this.master = master;
    this.visGain = visGain;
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
        if (ctx.state === 'running') fireUnlock();
      });
    };
    // iOS Safari resumes a context only from the end of a touch (touchend / click), Chrome from pointerdown: listen
    // to both ends, for good (a call or the lock screen suspends the context again later)
    target.addEventListener('pointerdown', unlock);
    target.addEventListener('keydown', unlock);
    target.addEventListener('touchstart', unlock, { passive: true });
    target.addEventListener('touchend', unlock, { passive: true });
    target.addEventListener('click', unlock);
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

  /** Fetch + decode every file (and variant) in the manifest. Failures are logged, never thrown. */
  async load(manifest: SfxManifest, onProgress?: (done: number, total: number) => void): Promise<void> {
    this.manifest = { ...this.manifest, ...manifest };
    const ctx = this.ensureContext();
    if (!ctx) return;
    const entries = Object.entries(manifest);
    let done = 0;

    const decodeUrl = async (url: string): Promise<AudioBuffer> => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.arrayBuffer();
      return ctx.decodeAudioData(data);
    };

    await Promise.all(
      entries.map(async ([key, def]) => {
        try {
          const baseBuf = await decodeUrl(def.url);
          this.buffers.set(key, baseBuf);
          const pool: LoadedVariant[] = [{ buf: baseBuf, volume: def.volume ?? 1 }];
          if (def.variants?.length) {
            const extra = await Promise.all(
              def.variants.map(async (v) => {
                try {
                  const buf = await decodeUrl(v.url);
                  return { buf, volume: v.volume ?? def.volume ?? 1 };
                } catch (err) {
                  console.warn(`[AudioManager] variant failed for "${key}" (${v.url}):`, err);
                  return null;
                }
              }),
            );
            for (const item of extra) if (item) pool.push(item);
          }
          this.pools.set(key, pool);
        } catch (err) {
          this.missing.push(key);
          console.warn(`[AudioManager] could not load "${key}" (${def.url}):`, err);
        } finally {
          done++;
          onProgress?.(done, entries.length);
        }
      }),
    );
  }

  has(key: string): boolean {
    return this.buffers.has(key);
  }

  duration(key: string): number {
    return this.buffers.get(key)?.duration ?? 0;
  }

  private pickVariant(key: string, def: SfxDefinition): LoadedVariant | null {
    const pool = this.pools.get(key);
    if (pool && pool.length > 0) {
      if (pool.length === 1) return pool[0]!;
      const prev = this.lastPoolIdx.get(key) ?? -1;
      let idx = Math.floor(Math.random() * pool.length);
      if (idx === prev) idx = (idx + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
      this.lastPoolIdx.set(key, idx);
      return pool[idx]!;
    }
    const buf = this.buffers.get(key);
    return buf ? { buf, volume: def.volume ?? 1 } : null;
  }

  /**
   * Smoothly dip the music bus to `level` (0..1) for `holdSec` seconds, then recover.
   * Respects deeper ongoing ducks and prevents premature releases or pause-state corruption.
   */
  duckMusic(level: number, holdSec: number, attackSec = 0.04, releaseSec = 0.55): void {
    const ctx = this.ctx;
    const node = this.musicDuck;
    if (!ctx || !node || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now >= this.duckReleaseAt) this.duckLevel = 1;

    if (level >= 0.99) {
      this.duckLevel = 1;
      this.duckReleaseAt = now;
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), now);
      node.gain.linearRampToValueAtTime(1, now + Math.max(0.05, releaseSec));
      return;
    }

    const target = Math.max(0.08, Math.min(1, level));
    const holdEnd = now + Math.max(0.05, holdSec);
    const inActiveDuck = now < this.duckReleaseAt;
    const nextLevel = inActiveDuck ? Math.min(this.duckLevel, target) : target;
    const nextEnd = inActiveDuck ? Math.max(this.duckReleaseAt, holdEnd) : holdEnd;

    this.duckLevel = nextLevel;
    this.duckReleaseAt = nextEnd;

    node.gain.cancelScheduledValues(now);
    node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), now);
    node.gain.linearRampToValueAtTime(nextLevel, now + Math.max(0.015, attackSec));
    node.gain.setValueAtTime(nextLevel, nextEnd);
    node.gain.linearRampToValueAtTime(1, nextEnd + Math.max(0.12, releaseSec));
  }

  /** Apply muffled low-pass filter + pause dip on dedicated nodes decoupled from musicDuck. */
  setPaused(paused: boolean): void {
    this._paused = paused;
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

  play(key: string, opts: PlayOptions = {}): Voice | null {
    const ctx = this.ctx;
    const def = this.manifest[key] ?? { url: '' };
    const picked = this.pickVariant(key, def);
    if (!ctx || !picked || !this.bus) return null;
    if (ctx.state !== 'running') return null;

    const now = ctx.currentTime;
    const minI = def.minInterval ?? 0.03;
    const last = this.lastPlayed.get(key) ?? -Infinity;
    if (now - last < minI && !opts.delay) return null;
    const maxV = def.maxVoices ?? 6;
    const active = this.voices.get(key) ?? 0;
    if (active >= maxV) return null;
    this.lastPlayed.set(key, now);

    let duckTimer: number | null = null;
    const callVol = opts.volume ?? 1;
    if (def.duck && callVol >= 0.65 && !this._muted && !this._musicMuted) {
      const delay = Math.max(0, opts.delay ?? 0);
      if (delay === 0) {
        this.duckMusic(def.duck.level, def.duck.hold);
      } else {
        const d = def.duck;
        duckTimer = window.setTimeout(() => {
          duckTimer = null;
          this.duckMusic(d.level, d.hold);
        }, delay * 1000);
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = picked.buf;
    const jitter = opts.pitchJitter ?? def.pitchJitter ?? 0.04;
    const rate = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter);
    src.playbackRate.value = rate;

    const gain = ctx.createGain();
    const vol = picked.volume * callVol;
    gain.gain.value = vol;

    let tail: AudioNode = gain;
    if (opts.pan !== undefined && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
      gain.connect(panner);
      tail = panner;
    }
    src.connect(gain);
    tail.connect(this.bus);

    const startAt = now + Math.max(0, opts.delay ?? 0);
    const offset = opts.offset ?? 0;
    if (opts.duration !== undefined) {
      const end = startAt + opts.duration;
      gain.gain.setValueAtTime(vol, Math.max(startAt, end - 0.12));
      gain.gain.linearRampToValueAtTime(0.0001, end);
      src.start(startAt, offset, opts.duration + 0.02);
    } else {
      src.start(startAt, offset);
    }

    this.voices.set(key, active + 1);
    src.onended = () => {
      if (duckTimer !== null) {
        window.clearTimeout(duckTimer);
        duckTimer = null;
      }
      this.voices.set(key, Math.max(0, (this.voices.get(key) ?? 1) - 1));
      src.disconnect();
      gain.disconnect();
      tail.disconnect();
    };

    return {
      stop: (fade = 0.08) => {
        if (duckTimer !== null) {
          window.clearTimeout(duckTimer);
          duckTimer = null;
        }
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
        gain.gain.linearRampToValueAtTime(0.0001, t + fade);
        try {
          src.stop(t + fade + 0.01);
        } catch {
          /* already stopped */
        }
      },
    };
  }

  /* ── master & music controls ────────────────────────────── */
  get muted(): boolean {
    return this._muted;
  }

  get volume(): number {
    return this._volume;
  }

  get musicMuted(): boolean {
    return this._musicMuted;
  }

  get musicVolume(): number {
    return this._musicVolume;
  }

  setVolume(v: number): void {
    this._volume = Math.max(0, Math.min(1, v));
    if (this._volume > 0 && this._muted) this._muted = false;
    this.applyLevels();
  }

  setMuted(m: boolean): void {
    this._muted = m;
    this.applyLevels();
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  setMusicVolume(v: number): void {
    this._musicVolume = Math.max(0, Math.min(1, v));
    if (this._musicVolume > 0 && this._musicMuted) this._musicMuted = false;
    this.applyLevels();
  }

  setMusicMuted(m: boolean): void {
    this._musicMuted = m;
    this.applyLevels();
  }

  toggleMusicMute(): boolean {
    this.setMusicMuted(!this._musicMuted);
    return this._musicMuted;
  }

  private get effectiveSfxGain(): number {
    return this._volume * this._volume;
  }

  private get effectiveMusicGain(): number {
    return this._musicMuted ? 0 : this._musicVolume * this._musicVolume;
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    l({ muted: this._muted, volume: this._volume, musicMuted: this._musicMuted, musicVolume: this._musicVolume });
    return () => this.listeners.delete(l);
  }

  private applyLevels(): void {
    if (this.ctx) {
      const t = this.ctx.currentTime;
      if (this.master) {
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(this._muted ? 0 : 1, t, 0.03);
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
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          muted: this._muted,
          volume: this._volume,
          musicMuted: this._musicMuted,
          musicVolume: this._musicVolume,
        }),
      );
    } catch {
      /* ignore */
    }
    const snapshot: AudioState = {
      muted: this._muted,
      volume: this._volume,
      musicMuted: this._musicMuted,
      musicVolume: this._musicVolume,
    };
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
