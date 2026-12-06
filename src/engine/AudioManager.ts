/**
 * Real-SFX player (no synthesis). Decodes local files into AudioBuffers,
 * plays them through a master gain with per-play pitch jitter, gain, delay
 * and stereo pan. Unlocks the AudioContext on the first user gesture.
 */

export interface SfxDefinition {
  /** Local URL, e.g. "/assets/sfx/ui_click.mp3". */
  url: string;
  /** Base gain 0..1 (mix balance). */
  volume?: number;
  /** Default ± pitch jitter ratio (0.04 = ±4%). */
  pitchJitter?: number;
  /** Minimum seconds between two plays of this key (anti machine-gun). */
  minInterval?: number;
  /** Maximum simultaneous voices of this key. */
  maxVoices?: number;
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

type Listener = (state: { muted: boolean; volume: number }) => void;

const LS_KEY = 'versus-archive.audio';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private manifest: SfxManifest = {};
  private readonly lastPlayed = new Map<string, number>();
  private readonly voices = new Map<string, number>();
  private readonly listeners = new Set<Listener>();
  private unlocked = false;
  private _muted = false;
  private _volume = 0.8;
  readonly missing: string[] = [];

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null') as { muted?: boolean; volume?: number } | null;
      if (saved) {
        this._muted = !!saved.muted;
        if (typeof saved.volume === 'number') this._volume = Math.max(0, Math.min(1, saved.volume));
      }
    } catch {
      /* ignore */
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    const master = ctx.createGain();
    master.gain.value = this._muted ? 0 : this._volume;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.ctx = ctx;
    this.master = master;
    this.compressor = comp;
    return ctx;
  }

  /** Resume the context on the first gesture (autoplay policy). */
  attachUnlock(target: EventTarget = window): void {
    const unlock = () => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      void ctx.resume().then(() => {
        this.unlocked = true;
      });
      target.removeEventListener('pointerdown', unlock);
      target.removeEventListener('keydown', unlock);
      target.removeEventListener('touchstart', unlock);
    };
    target.addEventListener('pointerdown', unlock);
    target.addEventListener('keydown', unlock);
    target.addEventListener('touchstart', unlock);
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /** Fetch + decode every file in the manifest. Failures are logged, never thrown. */
  async load(manifest: SfxManifest, onProgress?: (done: number, total: number) => void): Promise<void> {
    this.manifest = { ...this.manifest, ...manifest };
    const ctx = this.ensureContext();
    if (!ctx) return;
    const entries = Object.entries(manifest);
    let done = 0;
    await Promise.all(
      entries.map(async ([key, def]) => {
        try {
          const res = await fetch(def.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(data);
          this.buffers.set(key, buf);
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

  play(key: string, opts: PlayOptions = {}): Voice | null {
    const ctx = this.ctx;
    const buf = this.buffers.get(key);
    if (!ctx || !buf || !this.master) return null;
    if (ctx.state !== 'running') return null;
    const def = this.manifest[key] ?? { url: '' };

    const now = ctx.currentTime;
    const minI = def.minInterval ?? 0.03;
    const last = this.lastPlayed.get(key) ?? -Infinity;
    if (now - last < minI && !opts.delay) return null;
    const maxV = def.maxVoices ?? 6;
    const active = this.voices.get(key) ?? 0;
    if (active >= maxV) return null;
    this.lastPlayed.set(key, now);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const jitter = opts.pitchJitter ?? def.pitchJitter ?? 0.04;
    const rate = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter);
    src.playbackRate.value = rate;

    const gain = ctx.createGain();
    const vol = (def.volume ?? 1) * (opts.volume ?? 1);
    gain.gain.value = vol;

    let tail: AudioNode = gain;
    if (opts.pan !== undefined && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
      gain.connect(panner);
      tail = panner;
    }
    src.connect(gain);
    tail.connect(this.master);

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
      this.voices.set(key, Math.max(0, (this.voices.get(key) ?? 1) - 1));
      src.disconnect();
      gain.disconnect();
      tail.disconnect();
    };

    return {
      stop: (fade = 0.08) => {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0.0001, t + fade);
        try {
          src.stop(t + fade + 0.01);
        } catch {
          /* already stopped */
        }
      },
    };
  }

  /* ── master controls ─────────────────────────────────────── */
  get muted(): boolean {
    return this._muted;
  }

  get volume(): number {
    return this._volume;
  }

  setVolume(v: number): void {
    this._volume = Math.max(0, Math.min(1, v));
    if (this._volume > 0 && this._muted) this._muted = false;
    this.applyMaster();
  }

  setMuted(m: boolean): void {
    this._muted = m;
    this.applyMaster();
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    l({ muted: this._muted, volume: this._volume });
    return () => this.listeners.delete(l);
  }

  private applyMaster(): void {
    if (this.master && this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, t, 0.03);
    }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ muted: this._muted, volume: this._volume }));
    } catch {
      /* ignore */
    }
    for (const l of this.listeners) l({ muted: this._muted, volume: this._volume });
  }

  /** Expose for advanced routing (e.g. ducking during cinematics). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  get output(): DynamicsCompressorNode | null {
    return this.compressor;
  }
}
