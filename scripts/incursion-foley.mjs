/**
 * Original dry effects for Tra due mondi. All sources are oscillators,
 * filtered noise and impulse trains. Regenerate with Node and FFmpeg.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(new URL('../public/assets/cinematics/golden-void/', import.meta.url));
mkdirSync(path, { recursive: true });

const rate = 44100, tau = Math.PI * 2;
const { exp, sin, sqrt, cos, abs } = Math;
let seed = 71952;
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}

const bell = x => exp(-x * x);
const pulse = (t, peak, width) => bell((t - peak) / width);
const sec = t => Math.max(0, Math.round(t * rate));

function clip(name, duration, paint, gain = 0.665) {
  const size = sec(duration);
  const buffer = new Float32Array(size * 2);
  function layer(start, len, sample, pan = 0) {
    const n = Math.min(sec(len), size - sec(start));
    for (let i = 0; i < n; i++) {
      const t = i / rate, f = i / n;
      const p = typeof pan === 'number' ? pan : pan(t, f);
      const value = sample(t, f) * Math.min(1, i / 11, (n - i) / 31);
      const k = 2 * (i + sec(start));
      buffer[k] += value * sqrt(0.5 - p * 0.5);
      buffer[k + 1] += value * sqrt(0.5 + p * 0.5);
    }
  }

  // A damped resonator with an exponential pitch sweep.
  function strike(start, pitch, decay, volume, pan = 0, sweep = 0, attack = 0.002, glide = 0.039) {
    layer(start, 7 * decay + attack, t => {
      const phase = pitch * t + sweep * glide * (1 - exp(-t / glide));
      return volume * sin(tau * phase) * exp(-t / decay) * (1 - exp(-t / attack));
    }, pan);
  }

  // Band-limited turbulence, with different uncorrelated gusts over the stereo field.
  function hiss(start, len, lo, hi, envelope, pan) {
    const a = 1 - exp(-tau * lo / rate), b = 1 - exp(-tau * hi / rate);
    const scale = 1.4 / sqrt(b - a);
    let dark = 0, air = 0, soft = 0;
    layer(start, len, (t, f) => {
      const input = rand() * 2 - 1;
      air += b * (input - air);
      dark += a * (input - dark);
      soft += b * (air - dark - soft);
      return scale * soft * envelope(t, f);
    }, pan);
  }

  paint({ strike, hiss, layer });
  // Sparse reflections from both sides of the street, then a short
  // diffuse tail. Keep the low end in phase across headphones and speakers.
  for (const [seconds, amp] of [[0.033, 0.17], [0.049, 0.121], [0.091, 0.086], [0.161, 0.061], [0.222, 0.057]]) {
    const lag = sec(seconds);
    let l = 0, r = 0;
    for (let i = 2 * lag; i < buffer.length; i += 2) {
      l += 0.296 * (buffer[i - 2 * lag + 1] - l);
      r += 0.313 * (buffer[i - 2 * lag] - r);
      buffer[i] += amp * l;
      buffer[i + 1] += amp * r;
    }
  }

  let max = 0, floor = [0, 0];
  for (let i = 0; i < buffer.length; i++) {
    const j = i & 1;
    floor[j] += 0.0033 * (buffer[i] - floor[j]);
    const v = (buffer[i] - floor[j]) * Math.min(1, (buffer.length - i) / (rate * 0.215));
    buffer[i] = Math.tanh(v * 1.26);
    max = Math.max(max, abs(buffer[i]));
  }
  for (let i = 0; i < buffer.length; i++) buffer[i] *= gain / max;
  const result = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(rate), '-ac', '2',
    '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '160k', '-metadata', 'title=Tra due mondi / ' + name,
    path + name + '.mp3'], { input: Buffer.from(buffer.buffer) });
  if (result.status !== 0) throw result.error ?? new Error(result.stderr.toString());
  console.log(name, duration);
}

clip('pulse', 1.24, ({ strike, hiss }) => {
  for (const [t, weight, hz] of [[0, 1, 48], [0.212, 0.53, 56]]) {
    strike(t, hz, 0.117, 0.88 * weight, 0, 38, 0.013);
    strike(t + 0.024, hz * 2.03, 0.069, 0.29 * weight, -0.07, 32, 0.008);
    hiss(t, 0.51, 36, 161, s => weight * pulse(s, 0.06, 0.045) * 0.33, 0.08);
  }
});

clip('cloth', 2.62, ({ strike, hiss }) => {
  // A low flap leads a much narrower snap, with secondary waves
  // progressing from the clasps to the left corner of the hem.
  for (const [start, level, pan] of [[0, 1, 0.23], [0.317, 0.81, -0.24], [0.657, 0.52, -0.71], [1.29, 0.33, -0.47]]) {
    hiss(start, 1.27, 38, 246, t => level * (0.573 * pulse(t, 0.23, 0.117) + 0.19 * pulse(t, 0.52, 0.24)), pan);
    hiss(start, 0.83, 281, 4510, t => level * (0.106 * pulse(t, 0.247, 0.021) + 0.066 * pulse(t, 0.31, 0.17)), pan);
    strike(start + 0.241, 61 + rand() * 36, 0.046, 0.46 * level, pan, 86);
    for (let i = 0; i < 32; i++) {
      const dt = 0.181 + rand() ** 2 * 0.21;
      hiss(start + dt, 0.042, 171, 2180 + rand() * 2800, t => level * exp(-t / 0.0058) * 0.165, pan + 0.18 * rand());
    }
  }
});

clip('leather', 1.74, ({ hiss, strike }) => {
  for (const [t, w] of [[0.08, 0.74], [0.423, 0.87], [0.624, 0.5], [0.855, 1]]) {
    hiss(t, 0.325, 142, 1491, s => 0.31 * w * pulse(s, 0.136, 0.078), -0.28);
    for (let i = 0; i < 27; i++) {
      const dt = Math.sqrt(i / 27) * 0.214;
      const amp = w * sin(i * Math.PI / 27);
      strike(t + dt, 173 + rand() * 74, 0.0123, amp * 0.29, -0.18, 477, 0.0007, 0.0055);
      hiss(t + dt, 0.025, 374, 3720, s => exp(-s / 0.0065) * amp * 0.18, -0.18);
    }
  }
  for (const f of [653, 1441, 2158, 3206]) strike(0.963, f, 0.078, 0.043, 0.21);
});

clip('water', 2.46, ({ hiss, strike }) => {
  for (const [t, p] of [[0.028, -0.38], [0.107, 0.38]]) {
    hiss(t, 1.27, 144, 1689, s => 0.32 * pulse(s, 0.152, 0.103), p);
    hiss(t, 1.16, 599, 7941, s => 0.174 * pulse(s, 0.246, 0.194), p);
    strike(t + 0.073, 91, 0.154, 0.358, p, 43);
  }
  for (let i = 0; i < 287; i++) {
    const t = 0.119 + rand() ** 3 * 1.973;
    const pitch = 468 + rand() ** 1.6 * 4380;
    const amplitude = (0.21 + 0.79 * rand()) * 0.27 * sqrt(633 / pitch) * exp(-t * 0.87);
    const pan = rand() * 1.54 - 0.77;
    strike(t, pitch * 1.32, 0.018 + rand() * 0.016, amplitude, pan, -pitch * 0.45, 0.0014, 0.019);
    hiss(t, 0.05, 941, 8235, s => amplitude * exp(-s / 0.0071), pan);
  }
});

clip('avenue', 5.34, ({ hiss, strike }) => {
  for (const side of [-1, 1]) {
    const sweep = t => sin(Math.PI * t / 5.34) ** 2;
    const wind = t => sweep(t) * (0.86 + 0.28 * cos(4.62 * t + side) + 0.068 * sin(t * 11.6));
    hiss(0, 5.34, 37, 166, t => wind(t) * 0.44, side * 0.66);
    hiss(0, 5.34, 286, 2630, t => wind(t) * 0.075, side * 0.94);
    hiss(0, 5.34, 1711, 6618, t => wind(t) ** 2 * 0.036, side * 0.71);
    for (let i = 0; i < 38; i++) {
      const start = rand() * 3.75 + 0.15, pitch = 142 + rand() ** 2 * 702;
      strike(start, pitch, 0.078, 0.148 * rand(), side * rand(), 19);
      strike(start + 0.197, pitch * 0.967, 0.027, 0.061 * rand(), side * rand());
    }
  }
});

clip('pressure', 3.484, ({ hiss, strike, layer }) => {
  // Distant shearing and six clusters of smaller rock fractures.
  for (const p of [-0.46, 0.46]) {
    hiss(0, 3.316, 29, 158, t => 0.597 * pulse(t, 1.65 + p * 0.33, 0.968), p);
    layer(0, 3.391, t => 0.13 * pulse(t, 1.45, 1.09)
      * sin(tau * (t * (51 + p) - 1.84 * t * t + 0.071 * sin(13 * t))), p);
  }
  for (const onset of [0.254, 0.792, 1.118, 1.61, 1.973, 2.402]) {
    const pan = rand() * 1.52 - 0.76;
    const gain = 0.51 + rand() * 0.49;
    strike(onset, 38 + rand() * 37, 0.148, gain * 0.52, pan, 166);
    hiss(onset, 0.859, 152, 1446, t => gain * 0.32 * exp(-t / 0.115), pan);
    for (let i = 0; i < 53; i++) {
      const dt = rand() ** 2 * 0.637;
      const amp = gain * exp(-dt / 0.41) * rand();
      strike(onset + dt, 61 + rand() ** 2 * 437, 0.014 + rand() * 0.016,
        amp * 0.213, pan - 0.23 * rand(), 67 + rand() * 282, 0.0007);
      hiss(onset + dt, 0.059, 300, 4511, t => amp * 0.18 * exp(-t / 0.0071), pan);
    }
  }
});

clip('corona', 2.949, ({ hiss, strike, layer }) => {
  // A brittle electrical hiss travels between the palms over an E harmonic.
  const pan = t => sin(4.4 * t - 0.86) * 0.54;
  const energy = t => pulse(t, 1.32, 0.846) * (0.53 + 0.26 * cos(29 * t) + 0.21 * sin(87 * t));
  for (const [pitch, weight] of [[82.4, 0.19], [164.8, 0.082], [247.2, 0.056], [824, 0.012]]) {
    layer(0, 2.829, t => weight * (0.468 * energy(t) + pulse(t, 1.61, 0.588))
      * sin(tau * (t * (pitch - 8.9) + 4.4 * t * t + 0.048 * sin(31 * t))), pan);
  }
  for (const side of [-1, 1]) {
    hiss(0, 2.91, 1661, 7432, t => 0.055 * energy(t + 0.081 * side), side * 0.79);
    for (let i = 0; i < 138; i++) {
      const at = rand() * 2.577, p = pan(at) + 0.39 * rand() * side;
      const weight = rand() * (energy(at) + 0.28);
      hiss(at, 0.072, 612, 8661, t => weight * exp(-t / 0.0084) * 0.37, p);
      strike(at, 247 + rand() * 891, 0.014, weight * 0.18, p, 961, 0.001, 0.006);
    }
  }
});
