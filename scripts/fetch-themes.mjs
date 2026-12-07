#!/usr/bin/env node
/**
 * VERSUS // ARCHIVE — Official Apple/iTunes 30-second theme resolver for all 332 characters.
 *
 * Queries Apple's iTunes Search API politely (deduplicated queries, 1.25s spacing, incremental cache
 * in scripts/themes-cache.json, exponential backoff on 403/429), scores candidates to reject karaoke /
 * lullaby / ringtone / tribute junk, verifies unique previewUrls via HEAD, and writes:
 *   - src/data/themes.json
 *   - scripts/theme-report.json
 *
 * Usage: node scripts/fetch-themes.mjs [--refresh] [--only id1,id2] [--no-head]
 */
import dns from 'node:dns';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveThemeQuery } from './theme-queries.mjs';

dns.setDefaultResultOrder('ipv4first');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROSTER_PATH = resolve(root, 'src/data/roster.json');
const CACHE_PATH = resolve(root, 'scripts/themes-cache.json');
const OUT_PATH = resolve(root, 'src/data/themes.json');
const REPORT_PATH = resolve(root, 'scripts/theme-report.json');

const args = process.argv.slice(2);
const refresh = args.includes('--refresh');
const skipHead = args.includes('--no-head');
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(',')) : null;

const roster = JSON.parse(readFileSync(ROSTER_PATH, 'utf8'));
const cache = existsSync(CACHE_PATH) ? JSON.parse(readFileSync(CACHE_PATH, 'utf8')) : {};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

const JUNK_WORDS = [
  'karaoke',
  'ringtone',
  'lullaby',
  'lullabies',
  'music box',
  'baby sleep',
  '8d audio',
  'slowed',
  'sped up',
  'nightcore',
  'in the style of',
  'made famous by',
  'tribute to',
  'workout mix',
  'audiobook',
  'commentary',
  'podcast',
  'asmr',
  'sleep version',
  'relaxing piano',
  'kalimba',
];

async function searchItunes(term) {
  if (!refresh && Array.isArray(cache[term])) {
    return { results: cache[term], cached: true };
  }
  const url = `https://itunes.apple.com/search?media=music&entity=song&limit=10&term=${encodeURIComponent(term)}`;
  let delay = 35000;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        console.warn(`  [backoff ${delay}ms] HTTP ${res.status} for "${term}"`);
        await sleep(delay);
        delay = Math.min(90000, Math.round(delay * 1.6));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const results = Array.isArray(json.results) ? json.results : [];
      cache[term] = results;
      return { results, cached: false };
    } catch (e) {
      if (attempt === 3) {
        console.warn(`  [failed] "${term}": ${e.message}`);
        return { results: [], cached: false };
      }
      await sleep(delay);
      delay = Math.min(90000, Math.round(delay * 1.6));
    }
  }
  return { results: [], cached: false };
}

function scoreTrack(track, spec, queryStr) {
  if (!track || !track.previewUrl || !String(track.previewUrl).startsWith('https://')) return -9999;
  const title = norm(track.trackName);
  const artist = norm(track.artistName);
  const album = norm(track.collectionName);
  const all = `${title} ${artist} ${album}`;

  let score = 0;
  for (const j of JUNK_WORDS) {
    if (all.includes(j)) score -= 90;
  }
  const nq = norm(queryStr);
  if (!nq.includes('lofi') && (all.includes('lofi') || all.includes('lo fi'))) score -= 35;
  if (!nq.includes('trap') && (all.includes('trap version') || title.includes('trap') || album.includes('trap'))) score -= 35;
  if (!nq.includes('piano') && (title.includes('piano') || artist.includes('piano'))) score -= 18;
  if (title.includes('instrumental') && !nq.includes('theme')) score -= 6;
  if (all.includes('soundtrack') || all.includes('ost') || all.includes('original motion picture') || all.includes('original game')) score += 14;
  if (all.includes('main title') || all.includes('main theme')) score += 10;

  for (const tb of spec.titleBoost ?? []) {
    if (title.includes(norm(tb))) score += 40;
    else if (album.includes(norm(tb))) score += 20;
  }
  for (const ab of spec.artistBoost ?? []) {
    if (artist.includes(norm(ab))) score += 45;
  }

  const qWords = norm(queryStr).split(' ').filter((w) => w.length >= 3);
  let hits = 0;
  for (const w of qWords) {
    if (all.includes(w)) hits++;
  }
  score += Math.min(28, hits * 6);
  if (hits === 0 && qWords.length > 0) score -= 30;

  // Prefer tracks of normal song length (> 35s) over tiny stingers
  if ((track.trackTimeMillis ?? 0) > 35000) score += 5;
  return score;
}

function pickBest(results, spec, queryStr) {
  let best = null;
  let bestScore = -9999;
  for (const t of results) {
    const sc = scoreTrack(t, spec, queryStr);
    if (sc > bestScore) {
      bestScore = sc;
      best = t;
    }
  }
  if (!best || bestScore < -20) return null;
  return { track: best, score: bestScore };
}

const existing = existsSync(OUT_PATH) ? JSON.parse(readFileSync(OUT_PATH, 'utf8')) : {};
const themes = { ...existing };
const specsById = new Map();
const targetChars = roster.filter((c) => !only || only.has(c.id));

for (const c of roster) {
  specsById.set(c.id, resolveThemeQuery(c));
}

// 1. Collect unique primary queries first
const primaryTerms = [];
const seenPrimary = new Set();
for (const c of targetChars) {
  const s = specsById.get(c.id);
  if (s.q && !seenPrimary.has(s.q)) {
    seenPrimary.add(s.q);
    primaryTerms.push(s.q);
  }
}

const uncachedPrimary = primaryTerms.filter((t) => refresh || !Array.isArray(cache[t]));
console.log(
  `Primary iTunes queries: ${primaryTerms.length} unique (${primaryTerms.length - uncachedPrimary.length} cached, ${uncachedPrimary.length} to fetch)...`
);
let fetchedCount = 0;
const fetchedSet = new Set();
for (let i = 0; i < uncachedPrimary.length; i++) {
  const term = uncachedPrimary[i];
  const { cached } = await searchItunes(term);
  fetchedSet.add(term);
  if (!cached) {
    fetchedCount++;
    if (fetchedCount % 5 === 0) {
      writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
      console.log(`  [primary ${i + 1}/${uncachedPrimary.length}] fetched ${fetchedCount} new queries...`);
    }
    await sleep(3100);
  }
}
writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));

// 2. Lazily fetch backup queries ONLY for characters whose primary query had no match
const backupTerms = [];
const seenBackup = new Set();
for (const c of targetChars) {
  const spec = specsById.get(c.id);
  const resPrimary = cache[spec.q] ?? [];
  if (!pickBest(resPrimary, spec, spec.q) && spec.backup && !seenBackup.has(spec.backup)) {
    seenBackup.add(spec.backup);
    backupTerms.push(spec.backup);
  }
}

const uncachedBackups = backupTerms.filter((t) => !fetchedSet.has(t) && (refresh || !Array.isArray(cache[t])));
console.log(
  `Lazy backup queries needed: ${backupTerms.length} (${backupTerms.length - uncachedBackups.length} cached, ${uncachedBackups.length} to fetch)...`
);
let fetchedBackups = 0;
for (let i = 0; i < uncachedBackups.length; i++) {
  const term = uncachedBackups[i];
  const { cached } = await searchItunes(term);
  if (!cached) {
    fetchedBackups++;
    if (fetchedBackups % 5 === 0) {
      writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
      console.log(`  [backup ${i + 1}/${uncachedBackups.length}] fetched ${fetchedBackups} new queries...`);
    }
    await sleep(3100);
  }
}
writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
console.log(`Queries ready (${fetchedCount + fetchedBackups} fetched live, primary=${primaryTerms.length}, backups=${backupTerms.length}).`);

// Resolve best match per character
const reportItems = [];
let matched = 0;
let fallbackOnly = 0;

for (const c of targetChars) {
  const spec = specsById.get(c.id);
  const resPrimary = cache[spec.q] ?? [];
  let picked = pickBest(resPrimary, spec, spec.q);
  let usedQuery = spec.q;

  if (!picked && spec.backup) {
    const resBackup = cache[spec.backup] ?? [];
    picked = pickBest(resBackup, spec, spec.backup);
    usedQuery = spec.backup;
  }

  if (picked) {
    matched++;
    themes[c.id] = {
      mood: spec.mood,
      trackId: picked.track.trackId,
      previewUrl: picked.track.previewUrl,
      title: picked.track.trackName,
      artist: picked.track.artistName,
    };
    reportItems.push({
      id: c.id,
      rarity: c.rarity,
      mood: spec.mood,
      status: 'itunes',
      score: picked.score,
      query: usedQuery,
      title: picked.track.trackName,
      artist: picked.track.artistName,
      previewUrl: picked.track.previewUrl,
    });
  } else {
    fallbackOnly++;
    themes[c.id] = { mood: spec.mood };
    reportItems.push({
      id: c.id,
      rarity: c.rarity,
      mood: spec.mood,
      status: 'fallback_only',
      query: usedQuery,
    });
  }
}

// Verify unique previewUrls with HEAD (IPv4-first, low concurrency)
if (!skipHead) {
  const urls = [...new Set(Object.values(themes).map((t) => t.previewUrl).filter(Boolean))];
  console.log(`HEAD verifying ${urls.length} unique preview URLs...`);
  const okUrl = new Set();
  const deadUrl = new Set();
  let transientErr = 0;
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(
      urls.slice(i, i + 4).map(async (u) => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const r = await fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(6000) });
            if (r.ok) {
              okUrl.add(u);
              return;
            }
            if (r.status === 404 || r.status === 410) {
              deadUrl.add(u);
              return;
            }
          } catch {
            // retry once on transient timeout
          }
        }
        transientErr++;
      }),
    );
  }
  console.log(`HEAD verified: ${okUrl.size}/${urls.length} OK, ${deadUrl.size} dead (404/410), ${transientErr} unverified.`);
  if (deadUrl.size > 0) {
    for (const [id, entry] of Object.entries(themes)) {
      if (entry.previewUrl && deadUrl.has(entry.previewUrl)) {
        delete entry.previewUrl;
        delete entry.trackId;
        delete entry.title;
        delete entry.artist;
        const item = reportItems.find((x) => x.id === id);
        if (item && item.status === 'itunes') {
          item.status = 'fallback_only';
          delete item.title;
          delete item.artist;
          delete item.previewUrl;
          delete item.score;
          matched--;
          fallbackOnly++;
        }
      }
    }
  }
}

// Sort keys stably matching roster order
const ordered = {};
for (const c of roster) {
  if (themes[c.id]) ordered[c.id] = themes[c.id];
}
writeFileSync(OUT_PATH, JSON.stringify(ordered, null, 2) + '\n');

const mythics = reportItems.filter((x) => x.rarity === 'mythic');
const report = {
  updated: new Date().toISOString(),
  total: targetChars.length,
  itunesMatched: matched,
  fallbackOnly,
  mythics,
  items: reportItems,
};
writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n');

console.log(`\nThemes written to src/data/themes.json: ${matched}/${targetChars.length} iTunes previews, ${fallbackOnly} fallback-only.`);
if (fallbackOnly > 0) {
  console.log('Fallback-only IDs:', reportItems.filter((x) => x.status === 'fallback_only').map((x) => x.id).join(', '));
}
