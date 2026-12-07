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
const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cacheKey = (term, country = 'US') => (country === 'US' ? term : `${country}:${term}`);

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

const BAD_ARRANGEMENT_WORDS = [
  'orgel',
  'オルゴール',
  'mandolin',
  'marimba',
  'string quartet',
  'chillhop',
  '8-bit',
  '8 bit',
  'chiptune cover',
  'metal cover',
  'piano cover',
  'piano version',
  'piano arrangement',
  'guitar cover',
  'violin cover',
  'acapella',
  'a capella',
  'a cappella',
  'cover version',
  'epic version',
  'epic orchestral',
  'orchestral version',
  'remix',
  'fandub',
  'español',
  'spanish',
  'português',
  'portuguese',
  'english version',
  'english cover',
  'original karaoke',
  'instrumental version',
  're-recorded',
  'symphonic ver',
  'stripped',
  'backing track',
  'steve aoki',
  'edm',
  'arrange collection',
  'harp cover',
  'guitar cover',
  'mariachi version',
  'drum & bass metal',
];

const COVER_MILL_ARTISTS = [
  'geek music',
  'amalee',
  'shayne orok',
  'miura jam',
  'akano',
  'jonatan king',
  'midori orgel',
  'daigoro789',
  'nstens1117',
  'niall stenson',
  'sheet music boss',
  'arcade player',
  'arcade jam',
  'london music works',
  'masters of sound',
  'uta cha oh',
  'ralpi composer',
  'helloromix',
  'romix',
  'midnight shinigami',
  'silver storm',
  'trigerpro',
  'dimonstudio',
  'minijau',
  'offensive',
  'kosta ost',
  'ricardo silva',
  'ricardo cruz',
  'nerdout',
  'robert d',
  'vgr',
  'qumu',
  'falkkone',
  'alex moukala',
  'alex roe',
  'geoffplaysguitar',
  'luke westaway',
  'payu',
  'cian byrne',
  'whaleinator',
  'careless juja',
  'peterson games',
  'theme mania',
  'binge',
  'the consoles',
  'stache mo',
  'gomalan brass',
  'kidzone',
  'melody sentai',
  'hotline sehwani',
  'frostfm',
  'player2',
  'electric wendigo',
  'kf masterflash',
  'bloggermandolin',
  'ghost fight',
  'hurakion',
  'we b',
  'atom',
  'jajnov',
  'uprisinggrand',
  'daniel tidwell',
  'simon loveridge',
  'celestial aeon',
  'celestial alignment',
  '8 bit baby',
  '8 bit arcade',
  'gametal',
  'manuele di ascenzo',
  'marimba marimba',
  'tokyo samurai syndicate',
  'entertainment system',
  'kpe studio',
  'mr dooves',
  'white knight instrumental',
  'john oeth',
  'andrey avkhimovich',
  'vg cover junkies',
  'smooth mcgroove',
  'tanuki suit riot',
  'game sound',
  'alala',
  'blue brew music',
  'glitchxcity',
  'michael tai',
  'isac saleh',
  'lullaby dreamers',
  'dragonbard',
  'familyjules',
  'little v',
  'ansonix',
  'the warp zone',
  'usuma',
  'bonvi band',
  'anthemsteel',
  'olivier alkurdi',
  'munx gregoriana',
  'spire of lazarus',
  'cthulhuseeker',
  'sergey pupko',
  'dr hoffman',
  'luke pickman',
  'the consouls',
  'the noble demon',
  'the marcus hedges',
  'little ditto',
  'aziah',
  'nestalgica',
  'bedtime buddy',
];

const LIVE_REGEX = /\([^)]*\blive\b[^)]*\)|\[[^\]]*\blive\b[^\]]*\]|(?:\s-\s)live\b|\blive\s+(?:at|in|from|concert|tour)\b/i;

function detectSuspiciousReasons(track, spec = {}, queryStr = '') {
  const reasons = [];
  const rawAll = `${track.trackName ?? ''} ${track.artistName ?? ''} ${track.collectionName ?? ''}`;
  const rawSansKhRemix = rawAll.replace(/\bhd\s*[12]\.5\s*remix\b/gi, '');
  const title = norm(track.trackName);
  const artist = norm(track.artistName);
  const album = norm(track.collectionName);
  const all = `${title} ${artist} ${album}`;
  const allSansKhRemix = norm(rawSansKhRemix);
  const nq = norm(queryStr);

  const allowVettedCover = Boolean(
    spec.allowCoverArtist && (spec.artistBoost ?? []).some((ab) => {
      const nab = norm(ab);
      return nab && artist.includes(nab);
    })
  );
  if (!allowVettedCover) {
    for (const ca of COVER_MILL_ARTISTS) {
      if (ca && artist.includes(ca)) {
        reasons.push(`cover_artist:${ca}`);
        break;
      }
    }
  }
  for (const bw of BAD_ARRANGEMENT_WORDS) {
    if (bw === 'orchestral version' && spec.allowOrchestral) continue;
    const nbw = norm(bw);
    const haystackNorm = bw === 'remix' ? allSansKhRemix : all;
    const haystackRaw = bw === 'remix' ? rawSansKhRemix : rawAll;
    if (nbw && !nq.includes(nbw) && (haystackNorm.includes(nbw) || haystackRaw.toLowerCase().includes(bw))) {
      reasons.push(`arrangement:${bw}`);
      break;
    }
  }
  if (!nq.includes('live') && !spec.allowLive && LIVE_REGEX.test(`${track.trackName ?? ''} ${track.collectionName ?? ''}`)) {
    reasons.push('live_recording');
  }
  return reasons;
}

async function searchItunes(term, country = 'US') {
  const key = cacheKey(term, country);
  if (!refresh && Array.isArray(cache[key])) {
    return { results: cache[key], cached: true };
  }
  const url = `https://itunes.apple.com/search?media=music&entity=song&limit=15&country=${encodeURIComponent(country)}&term=${encodeURIComponent(term)}`;
  let delay = 35000;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        console.warn(`  [backoff ${delay}ms] HTTP ${res.status} for [${country}] "${term}"`);
        await sleep(delay);
        delay = Math.min(90000, Math.round(delay * 1.6));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const results = Array.isArray(json.results) ? json.results : [];
      cache[key] = results;
      return { results, cached: false };
    } catch (e) {
      if (attempt === 3) {
        console.warn(`  [failed] [${country}] "${term}": ${e.message}`);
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
  const rawTitleAlbum = `${track.trackName ?? ''} ${track.collectionName ?? ''}`;
  const rawSansKhRemix = rawTitleAlbum.replace(/\bhd\s*[12]\.5\s*remix\b/gi, '');
  const title = norm(track.trackName);
  const artist = norm(track.artistName);
  const album = norm(track.collectionName);
  const all = `${title} ${artist} ${album}`;
  const allSansKhRemix = `${title} ${artist} ${norm(String(track.collectionName ?? '').replace(/\bhd\s*[12]\.5\s*remix\b/gi, ''))}`;

  let score = 0;
  for (const j of JUNK_WORDS) {
    const nj = norm(j);
    if (nj && all.includes(nj)) score -= 95;
  }
  const nq = norm(queryStr);
  if (!nq.includes('lofi') && !nq.includes('lo fi') && (all.includes('lofi') || all.includes('lo fi'))) score -= 60;
  if (!nq.includes('trap') && (all.includes('trap version') || title.includes('trap') || album.includes('trap'))) score -= 60;
  if (!nq.includes('piano') && (title.includes('piano') || artist.includes('piano'))) score -= 24;
  if (title.includes('instrumental') && !nq.includes('theme') && !nq.includes('instrumental')) score -= 8;

  for (const bw of BAD_ARRANGEMENT_WORDS) {
    if (bw === 'orchestral version' && spec.allowOrchestral) continue;
    const nbw = norm(bw);
    const haystackNorm = bw === 'remix' ? allSansKhRemix : all;
    const haystackRaw = bw === 'remix' ? rawSansKhRemix : rawTitleAlbum;
    if (nbw && !nq.includes(nbw) && (haystackNorm.includes(nbw) || haystackRaw.toLowerCase().includes(bw))) {
      score -= 85;
    }
  }
  if (!nq.includes('live') && !spec.allowLive && LIVE_REGEX.test(rawTitleAlbum)) {
    score -= 45;
  }
  const allowVettedCover = Boolean(
    spec.allowCoverArtist && (spec.artistBoost ?? []).some((ab) => {
      const nab = norm(ab);
      return nab && artist.includes(nab);
    })
  );
  if (!allowVettedCover) {
    for (const ca of COVER_MILL_ARTISTS) {
      if (ca && artist.includes(ca)) score -= 130;
    }
  }
  for (const ra of spec.rejectArtists ?? []) {
    const nra = norm(ra);
    if (nra && artist.includes(nra)) score -= 250;
  }
  for (const rt of spec.rejectTitle ?? []) {
    const nrt = norm(rt);
    if (nrt && (title.includes(nrt) || album.includes(nrt))) score -= 250;
  }

  if (
    all.includes('soundtrack') ||
    all.includes('ost') ||
    all.includes('original motion picture') ||
    all.includes('original game') ||
    all.includes('オリジナル')
  ) {
    score += 14;
  }
  if (all.includes('main title') || all.includes('main theme')) score += 10;

  for (const tb of spec.titleBoost ?? []) {
    const ntb = norm(tb);
    if (!ntb) continue;
    if (title === ntb) score += 60;
    else if (title.includes(ntb)) score += 45;
    else if (album.includes(ntb)) score += 22;
  }
  for (const ab of spec.artistBoost ?? []) {
    const nab = norm(ab);
    if (!nab) continue;
    if (artist.includes(nab)) score += 65;
  }

  const qWords = nq.split(' ').filter((w) => w.length >= 2 || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(w));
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

// 1. Collect unique primary queries first (deduped by country:term)
const primaryRequests = [];
const seenPrimary = new Set();
for (const c of targetChars) {
  const s = specsById.get(c.id);
  const country = s.country ?? 'US';
  if (s.q) {
    const ck = cacheKey(s.q, country);
    if (!seenPrimary.has(ck)) {
      seenPrimary.add(ck);
      primaryRequests.push({ term: s.q, country, ck });
    }
  }
}

const uncachedPrimary = primaryRequests.filter((r) => refresh || !Array.isArray(cache[r.ck]));
console.log(
  `Primary iTunes queries: ${primaryRequests.length} unique (${primaryRequests.length - uncachedPrimary.length} cached, ${uncachedPrimary.length} to fetch)...`,
);
let fetchedCount = 0;
const fetchedSet = new Set();
for (let i = 0; i < uncachedPrimary.length; i++) {
  const { term, country, ck } = uncachedPrimary[i];
  const { cached } = await searchItunes(term, country);
  fetchedSet.add(ck);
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
const backupRequests = [];
const seenBackup = new Set();
for (const c of targetChars) {
  const spec = specsById.get(c.id);
  const primaryCountry = spec.country ?? 'US';
  const resPrimary = cache[cacheKey(spec.q, primaryCountry)] ?? [];
  if (!pickBest(resPrimary, spec, spec.q) && spec.backup) {
    const backupCountry = spec.backupCountry ?? primaryCountry;
    const ck = cacheKey(spec.backup, backupCountry);
    if (!seenBackup.has(ck)) {
      seenBackup.add(ck);
      backupRequests.push({ term: spec.backup, country: backupCountry, ck });
    }
  }
}

const uncachedBackups = backupRequests.filter((r) => !fetchedSet.has(r.ck) && (refresh || !Array.isArray(cache[r.ck])));
console.log(
  `Lazy backup queries needed: ${backupRequests.length} (${backupRequests.length - uncachedBackups.length} cached, ${uncachedBackups.length} to fetch)...`,
);
let fetchedBackups = 0;
for (let i = 0; i < uncachedBackups.length; i++) {
  const { term, country } = uncachedBackups[i];
  const { cached } = await searchItunes(term, country);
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
console.log(
  `Queries ready (${fetchedCount + fetchedBackups} fetched live, primary=${primaryRequests.length}, backups=${backupRequests.length}).`,
);

// Resolve best match per character
const reportItems = [];
let matched = 0;
let fallbackOnly = 0;

for (const c of targetChars) {
  const spec = specsById.get(c.id);
  const primaryCountry = spec.country ?? 'US';
  const resPrimary = cache[cacheKey(spec.q, primaryCountry)] ?? [];
  let picked = pickBest(resPrimary, spec, spec.q);
  let usedQuery = spec.q;
  let usedCountry = primaryCountry;

  if (!picked && spec.backup) {
    const backupCountry = spec.backupCountry ?? primaryCountry;
    const resBackup = cache[cacheKey(spec.backup, backupCountry)] ?? [];
    picked = pickBest(resBackup, spec, spec.backup);
    usedQuery = spec.backup;
    usedCountry = backupCountry;
  }

  if (picked) {
    matched++;
    const suspiciousReasons = detectSuspiciousReasons(picked.track, spec, usedQuery);
    themes[c.id] = {
      mood: spec.mood,
      trackId: picked.track.trackId,
      previewUrl: picked.track.previewUrl,
      title: picked.track.trackName,
      artist: picked.track.artistName,
      ...(usedCountry !== 'US' ? { country: usedCountry } : {}),
    };
    reportItems.push({
      id: c.id,
      rarity: c.rarity,
      mood: spec.mood,
      country: usedCountry,
      status: 'itunes',
      score: picked.score,
      query: usedQuery,
      title: picked.track.trackName,
      artist: picked.track.artistName,
      collection: picked.track.collectionName ?? '',
      previewUrl: picked.track.previewUrl,
      ...(suspiciousReasons.length ? { suspiciousReasons } : {}),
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
        delete entry.country;
        const item = reportItems.find((x) => x.id === id);
        if (item && item.status === 'itunes') {
          item.status = 'fallback_only';
          delete item.title;
          delete item.artist;
          delete item.previewUrl;
          delete item.score;
          delete item.suspiciousReasons;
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
const suspicious = reportItems.filter((x) => Array.isArray(x.suspiciousReasons) && x.suspiciousReasons.length > 0);
const report = {
  updated: new Date().toISOString(),
  total: targetChars.length,
  itunesMatched: matched,
  fallbackOnly,
  suspiciousCount: suspicious.length,
  suspicious,
  mythics,
  items: reportItems,
};
writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n');

console.log(`\nThemes written to src/data/themes.json: ${matched}/${targetChars.length} iTunes previews, ${fallbackOnly} fallback-only.`);
console.log(`Suspicious/cover tracks: ${suspicious.length}`);
if (suspicious.length > 0) {
  for (const s of suspicious) {
    console.log(`  [!] ${s.id}: ${s.artist} — ${s.title} (${s.suspiciousReasons.join(', ')})`);
  }
}
if (fallbackOnly > 0) {
  console.log('Fallback-only IDs:', reportItems.filter((x) => x.status === 'fallback_only').map((x) => x.id).join(', '));
}
