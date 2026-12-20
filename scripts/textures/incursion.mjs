#!/usr/bin/env node
/**
 * node scripts/textures/incursion.mjs <folder with the two NASA JPEGs below>
 * Linear equirectangular data for both worlds in golden-void. R is terrain
 * (sea level 0.5), G cloud density, B artificial light. No baked lighting.
 * Derived from NASA Earth Observatory imagery, with simulated cloud cover.
 * Blue Marble Next Generation, August 2004, with topography and bathymetry
 * https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/august/world.topo.bathy.200408.3x5400x2700.jpg
 * Black Marble, 2016, Suomi NPP / VIIRS
 * https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_01deg.jpg
 */
import sharp from 'sharp';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep the full resolution of the night mosaic. A 2k atlas blurred
// the small coastal settlements together during the opening dolly.
const width = 3600, height = width / 2;
const rgb = Buffer.alloc(width * height * 3);
const target = fileURLToPath(new URL('../../public/assets/textures/incursion.webp', import.meta.url));
const clamp = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b - a) * t;
const fade = (t) => t * t * (3 - 2 * t);
const smooth = (a, b, x) => fade(clamp((x - a) / (b - a)));
let seed = 79873265;
function random() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
}

// Interpolate random gradients at the eight corners of a lattice cell.
const gradients = Float32Array.from({ length: 65536 }, () => random() * 2 - 1);
function slope(i, x, y, z) {
  return gradients[i & 65535] * x + gradients[(i + 1) & 65535] * y + gradients[(i + 2) & 65535] * z;
}
function noise(x, y, z) {
  const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z);
  const i = a * 17 + b * 197 + c * 3217;
  x -= a;
  y -= b;
  z -= c;
  const u = fade(x), v = fade(y);
  return mix(
    mix(mix(slope(i, x, y, z), slope(i + 17, x - 1, y, z), u),
        mix(slope(i + 197, x, y - 1, z), slope(i + 214, x - 1, y - 1, z), u), v),
    mix(mix(slope(i + 3217, x, y, z - 1), slope(i + 3234, x - 1, y, z - 1), u),
        mix(slope(i + 3414, x, y - 1, z - 1), slope(i + 3431, x - 1, y - 1, z - 1), u), v),
    fade(z),
  );
}
function fractal(x, y, z, frequency, octaves, persistence = 0.56) {
  let sum = 0, amplitude = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * noise(x * frequency + 7, y * frequency + 31, z * frequency - 11);
    frequency *= 2.07;
    amplitude *= persistence;
  }
  return sum;
}

// Rotate parcels of atmosphere around local low-pressure centres. The jet
// bends and stretches the high clouds independently of the continents.
// A pair of warm oceans feed fully developed cyclones.
const storms = [
  { lon: 1.97, lat: 0.39, radius: 0.17, turn: 6.7 },
  { lon: 4.38, lat: -0.29, radius: 0.24, turn: -3.4 },
].map(({ lon, lat, radius, turn }) => ({
  a: Math.cos(lat) * Math.cos(lon), b: Math.sin(lat), c: Math.cos(lat) * Math.sin(lon), radius, turn,
}));
for (let i = 0; i < 42; i++) {
  const longitude = random() * Math.PI * 2;
  const latitude = (i % 2 ? 1 : -1) * (0.2 + random() * 0.87);
  const radius = 0.1 + random() * 0.24;
  const a = Math.cos(latitude) * Math.cos(longitude), b = Math.sin(latitude), c = Math.cos(latitude) * Math.sin(longitude);
  const turn = Math.sign(latitude) * (0.85 + random() ** 2 * 4.1);
  if (storms.some((s) => a * s.a + b * s.b + c * s.c > Math.cos(0.94 * (radius + s.radius)))) continue;
  storms.push({ a, b, c, radius, turn });
}
function clouds(x, y, z) {
  const latitude = Math.abs(y);
  const stormBelt = smooth(0.32, 0.7, latitude) - smooth(0.79, 1, latitude);
  const tropics = 1 - smooth(0.04, 0.29, latitude);
  const cumulus = fractal(x, y, z, 28, 5, 0.78);
  const curl = fractal(x, z, y, 9, 5) * 0.041;
  x += curl * z;
  z -= curl * x;
  y += fractal(y, z, x, 10, 5) * 0.03;
  const norm = Math.hypot(x, y, z);
  x /= norm;
  y /= norm;
  z /= norm;
  let hurricane = 0, eye = 0;
  for (const { a, b, c, radius, turn } of storms) {
    const dot = x * a + y * b + z * c;
    const d = 2 * (1 - dot) / (radius * radius);
    if (d >= 1) continue;
    const angle = turn * (1 - d) ** 3;
    const co = Math.cos(angle), si = Math.sin(angle), k = dot * (1 - co);
    const xp = x * co + (b * z - c * y) * si + a * k;
    const yp = y * co + (c * x - a * z) * si + b * k;
    z = z * co + (a * y - b * x) * si + c * k;
    x = xp;
    y = yp;
    if (Math.abs(turn) > 5) {
      const bearing = Math.atan2(y - b, a * z - c * x);
      hurricane = (0.39 + 0.31 * Math.sin(2 * bearing)) * (1 - smooth(0, 0.44, d))
        + 0.37 * (1 - smooth(0, 0.045, d)) + 0.07 * (1 - d);
      eye = 1 - smooth(0.0007, 0.0035, d);
    }
  }
  const jet = Math.sin(y * 11) * 0.18 + fractal(z, y, x, 4, 3) * 0.16;
  const a = x * Math.cos(jet) - z * Math.sin(jet);
  const b = z * Math.cos(jet) + x * Math.sin(jet);
  const v = y + 0.11 * fractal(x, z, y, 5, 4);
  const front = fractal(a, v * 1.85, b, 6, 6, 0.62);
  const layer = 0.78 * front + cumulus * 0.38 + 0.14 * stormBelt + 0.09 * tropics + hurricane;
  const cirrus = fractal(b, v * 4, a, 16, 4);
  return (1 - eye) * clamp(smooth(0.02, 0.56, layer) + 0.36 * smooth(-0.08, 0.45, cirrus + front * 0.6));
}

// Preserve the distinction between dark ocean, green lowlands and bright
// deserts or snowy ridges, without importing a second albedo texture.
const folder = process.argv[2];
if (!folder) throw new Error('Provide the folder containing the two NASA JPEGs.');
const read = (file) => sharp(join(folder, file)).resize(width, height).raw().toBuffer();
const day = await read('world.topo.bathy.200408.3x5400x2700.jpg');
const night = await read('BlackMarble_2016_01deg.jpg');
const quantize = (value, levels) => Math.round(Math.round(clamp(value) * levels) * 255 / levels);

for (let j = 0; j < height; j++) {
  const lat = (0.5 - (j + 0.5) / height) * Math.PI;
  for (let i = 0; i < width; i++) {
    const lon = (i + 0.5) * 2 * Math.PI / width;
    const x = Math.cos(lon) * Math.cos(lat), y = Math.sin(lat), z = Math.sin(lon) * Math.cos(lat);
    const index = (j * width + i) * 3;
    const r = day[index], g = day[index + 1], b = day[index + 2];
    const land = b < g + 4 || r > 110;
    const terrain = land ? 0.537 + 0.43 * clamp((r * 0.77 + g * 0.23 - 26) / 225) : 0.25 + 0.21 * clamp(b / 118);
    // Warm city lights stand out against the cool blue basemap of Black Marble.
    const light = night[index] - night[index + 2] * 0.43 - 12;
    rgb[index] = quantize(terrain, 63);
    rgb[index + 1] = quantize(clouds(x, y, z), 31);
    rgb[index + 2] = land ? quantize((Math.max(0, light) / 126) ** 0.67, 63) : 0;
  }
}

await sharp(rgb, { raw: { width, height, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(target);
