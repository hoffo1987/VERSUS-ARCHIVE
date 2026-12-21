#!/usr/bin/env node
/**
 * Rebuild the seven sound cues for Tra due mondi with Node and FFmpeg.
 * One CC0 recording per cue. All times are seconds at the original speed.
 * The pinned Freesound files keep the edit points in sync with golden-void.ts.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bank = fileURLToPath(new URL('../public/assets/cinematics/golden-void/', import.meta.url));
const cache = fileURLToPath(new URL('../.cache/incursion-field/', import.meta.url));
const licence = 'https://creativecommons.org/publicdomain/zero/1.0/';

const recordings = {
  avenue: {
    author: 'vazdaz', title: 'Whistling And Fluttering Wind Between Buildings', file: '787541_13591591',
    sha256: '0f3a61fc252a32b5667946a54c8f79aec361222f28f90af447f96096b8b04ee2',
    start: 0, duration: 5.34, fadeIn: 1.3, fadeOut: 1.5, gain: 18.3,
    // This field recording has most of its energy below 20 Hz. Remove wind rumble before setting its level.
    highpass: 35,
  },
  pulse: {
    author: 'UnderASpell', title: 'Heartbeat.mp3', file: '692820_12711963',
    sha256: '48b825aee457acfb7912daf64496854bb62181795f4922026294102c29506a36',
    // One heartbeat only. The next one in the eye close-up is already cued 910 ms later.
    start: 0.022, duration: 0.7, fadeIn: 0.02, fadeOut: 0.146, gain: -3.1,
  },
  leather: {
    author: 'Vrymaa', title: 'Leather - Creak, soft', file: '734598_13973196',
    sha256: 'e3c08c184b8675f9220854ce5a8e52501683613d15800d291d9d4c4845f3f5f1',
    start: 20.68, duration: 1.74, fadeIn: 0.17, fadeOut: 0.5, gain: 14.3,
  },
  water: {
    author: 'timgormly', title: 'Medium Splash 1.aif', file: '148317_2578041',
    sha256: '3fa6b0789c9f7def5b1942e26d5d6f8b8c58d05e86e4fd8d955b0916f9220e93',
    // Only the spray lifting from the puddle, after the initial impact.
    start: 0.556, duration: 0.682, fadeIn: 0.091, fadeOut: 0.22, gain: 3.9,
  },
  cloth: {
    author: 'IENBA', title: 'Fabric Flapping', file: '701647_9616576',
    sha256: '6c23355114c3d12d4c785acbfb10f7e5c854ddeb3bd28527a49289da6907a543',
    start: 1.72, duration: 2.62, fadeIn: 0.16, fadeOut: 1.51, gain: 16.9,
  },
  corona: {
    author: 'Sclolex', title: 'highvoltagearc.wav', file: '210878_985466',
    sha256: 'eed39acdbfcb4f3c4e56cd27fa51d5932b84e70e79a2e51f814c914ae10f2536',
    start: 2.24, duration: 2.949, fadeIn: 1.2, fadeOut: 1.44, gain: 0.1,
  },
  pressure: {
    author: 'craigsmith', title: 'G43-04-AvalancheRockslide.wav', file: '438683_2524442',
    sha256: 'ee2456f2b85a284f39840641d2f5ed31c522d4a7422f43642d186be4c6db97b8',
    start: 14.54, duration: 3.484, fadeIn: 0.68, fadeOut: 1.04, gain: 12.5,
  },
};

const credits = [
  '# Tra due mondi · Effetti sonori', '',
  `Registrazioni di Freesound pubblicate con licenza [CC0 1.0](${licence}).`,
  'Ogni effetto è un estratto di una sola registrazione, con dissolvenze e volume adattati alla scena.',
  'La traccia del vento ha anche un filtro passa-alto a 35 Hz.', '',
  '| File | Registrazione | Autore | Sorgente |',
  '| --- | --- | --- | --- |',
];
mkdirSync(cache, { recursive: true });
for (const [name, s] of Object.entries(recordings)) {
  const id = s.file.split('_')[0];
  const page = `https://freesound.org/people/${s.author}/sounds/${id}/`;
  const url = `https://cdn.freesound.org/previews/${id.slice(0, -3)}/${s.file}-hq.mp3`;
  const source = join(cache, `${s.file}-hq.mp3`);
  const matches = data => createHash('sha256').update(data).digest('hex') === s.sha256;
  if (!existsSync(source) || !matches(readFileSync(source))) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status} for ${url}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (!matches(data)) throw new Error(`Unexpected recording: ${url}`);
    writeFileSync(source, data);
  }

  const filters = [
    `atrim=start=${s.start}:duration=${s.duration}`, 'asetpts=PTS-STARTPTS',
    ...(s.highpass ? [`highpass=f=${s.highpass}`] : []),
    `afade=t=in:d=${s.fadeIn}`,
    `afade=t=out:st=${(s.duration - s.fadeOut).toFixed(3)}:d=${s.fadeOut}`,
    `volume=${s.gain}dB`,
  ];
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-i', source, '-af', filters.join(','), '-map_metadata', '-1',
    '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '160k',
    '-metadata', `title=${s.title}`, '-metadata', `artist=${s.author}`,
    '-metadata', `comment=${page} (CC0 1.0)`, join(cache, `${name}.cut.mp3`),
  ]);
  credits.push(`| ${name}.mp3 | [${s.title}](${page}) | ${s.author} | [MP3](${url}) |`);
}

credits.push(
  '',
  '## Montaggio di scena',
  '',
  '| File | Contenuto |',
  '| --- | --- |',
  '| scape.mp3 | Montaggio stereo degli effetti dell’entrata, senza musica. |',
  '',
  'Il montaggio usa i sette estratti sopra, gli [effetti dell’Archivio](../../sfx/CREDITS.md) e i campioni di [oggetti](../../entrances/objects/credits.json), [azioni](../../entrances/action/credits.json) ed [elementi](../../entrances/elements/credits.json).',
  '',
  'Il respiro e lo sforzo provengono da due registrazioni [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), ritagliate, filtrate e adattate ai movimenti.',
  '',
  '- [Male Breathing Exhale Grunts.wav · gtrempe](https://freesound.org/people/gtrempe/sounds/444726/)',
  '- [01 - Exhale male - effort.wav · 14GPanskaMuzatko_Matej](https://freesound.org/people/14GPanskaMuzatko_Matej/sounds/419779/)',
);

// Do not replace any in-game clip if a download or a cut failed.
mkdirSync(bank, { recursive: true });
for (const name of Object.keys(recordings)) copyFileSync(join(cache, `${name}.cut.mp3`), join(bank, `${name}.mp3`));
writeFileSync(join(bank, 'CREDITS.md'), credits.join('\n') + '\n');
