const fs = require('fs');
const path = require('path');
const { getPortableDataDir, trackHash, safeReadJson, atomicWriteJson } = require('./paths');

const MAX_DURATION_DIFF_SEC = 2.0;

const JAY_CHOU_TITLE_ALIASES = {
  'bien hoa': '花海',
  'hoa hai': '花海',
  'su thanh hoa': '青花瓷',
  'thanh hoa su': '青花瓷',
  'da khuc': '夜曲',
  'bong bay to tinh': '告白气球',
  'bong bong to tinh': '告白气球',
  'troi hung nang': '晴天',
  'tinh thien': '晴天',
  'huong lua': '稻香',
  'dao huong': '稻香',
  'that ly huong': '七里香',
  'doi em tan hoc': '等你下课',
  'cho em tan hoc': '等你下课',
  'lan dinh tu': '兰亭序',
  'phao hoa voi tan': '烟花易冷',
  'phao hoa de nguoi': '烟花易冷',
  'phao hoa de tan': '烟花易冷',
  'khach diem hong tran': '红尘客栈',
  'hong tran khach tram': '红尘客栈',
  'bo phim dai nhat': '最长的电影',
  'bo cong anh dich uoc dinh': '蒲公英的约定',
  'loi hua bo cong anh': '蒲公英的约定',
  'cuc quang thang bay': '七月的极光'
};

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function cleanTitleForSearch(title) {
  return String(title || '')
    .replace(/\((?:speed\s*up|sped\s*up|slowed(?:\s*\+\s*reverb)?|remix|live|cover|acoustic|male\s*ver\.?|female\s*ver\.?|japanese\s*ver\.?|korean\s*ver\.?|eng\s*ver\.?|instrumental|lyrics?|audio|official.*?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanLooseTitleForSearch(title) {
  return cleanTitleForSearch(title)
    .replace(/\((?:feat\.?|ft\.?)[^)]*\)/gi, '')
    .replace(/\((?:demo(?:\s+version)?|solo\s+piano|radio\s+edit)\)/gi, '')
    .replace(/\b(?:feat\.?|ft\.?)\s+.+$/i, '')
    .replace(/\s+(?:remix|speed\s*up|sped\s*up|slowed(?:\s*\+\s*reverb)?|cover|acoustic|instrumental|live|demo(?:\s+version)?|ver\.?|version)$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractNativeParentheticalTitle(title) {
  const m = String(title || '').match(/\(([^)]*[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af][^)]*)\)/);
  return m ? m[1].trim() : '';
}

function parseTimestampToken(minStr, secStr, fracStr) {
  const min = parseInt(minStr, 10);
  const sec = parseInt(secStr, 10);
  const f = fracStr || '0';
  const frac =
    f.length === 3
      ? parseInt(f, 10) / 1000
      : f.length === 2
        ? parseInt(f, 10) / 100
        : parseInt(f, 10) / 10;
  return Math.round((min * 60 + sec + frac) * 1000) / 1000;
}

function parseEnhancedWords(bodyText, lineStartTime) {
  const inlineTagRe = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
  const matches = [...bodyText.matchAll(inlineTagRe)];
  if (matches.length === 0) return null;

  const words = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = parseTimestampToken(m[1], m[2], m[3]);
    const textStart = m.index + m[0].length;
    const textEnd = i + 1 < matches.length ? matches[i + 1].index : bodyText.length;
    const chunk = bodyText.slice(textStart, textEnd);
    if (!chunk) continue;
    const end =
      i + 1 < matches.length
        ? parseTimestampToken(matches[i + 1][1], matches[i + 1][2], matches[i + 1][3])
        : Math.round((start + Math.max(0.25, chunk.trim().length * 0.14)) * 1000) / 1000;
    words.push({
      start: Math.max(lineStartTime, start),
      end: Math.max(start + 0.08, end),
      text: chunk
    });
  }
  return words.length > 0 ? words : null;
}

function parseLrc(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return [];
  const rawLines = lrcText.split(/\r?\n/);
  const parsed = [];
  const timeTagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const rawLine of rawLines) {
    const matches = [...rawLine.matchAll(timeTagRe)];
    if (matches.length === 0) continue;
    const body = rawLine.replace(timeTagRe, '').trim();
    const plainText = body.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();

    for (const m of matches) {
      const time = parseTimestampToken(m[1], m[2], m[3]);
      const words = parseEnhancedWords(body, time);
      const entry = { time, text: plainText };
      if (words) entry.words = words;
      parsed.push(entry);
    }
  }

  parsed.sort((a, b) => a.time - b.time);
  for (let i = 0; i < parsed.length; i++) {
    const next = parsed[i + 1];
    parsed[i].endTime = next ? Math.max(parsed[i].time + 0.3, next.time) : parsed[i].time + 5;
  }
  return parsed;
}

function parseYrc(yrcText) {
  if (!yrcText || typeof yrcText !== 'string') return [];
  const rawLines = yrcText.split(/\r?\n/);
  const parsed = [];
  const lineHeaderRe = /^\[(\d+),(\d+)\](.*)$/;
  const wordChunkRe = /\((\d+),(\d+),\d+\)([^(]*)/g;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('{')) continue;
    const lm = trimmed.match(lineHeaderRe);
    if (!lm) continue;

    const lineStartMs = parseInt(lm[1], 10);
    const lineDurMs = parseInt(lm[2], 10);
    const body = lm[3] || '';
    const words = [];
    let fullText = '';

    for (const wm of body.matchAll(wordChunkRe)) {
      const wStartMs = parseInt(wm[1], 10);
      const wDurMs = parseInt(wm[2], 10);
      const chunk = wm[3] || '';
      if (!chunk) continue;
      const start = Math.round((wStartMs / 1000) * 1000) / 1000;
      const end = Math.round(((wStartMs + Math.max(40, wDurMs)) / 1000) * 1000) / 1000;
      words.push({ start, end, text: chunk });
      fullText += chunk;
    }

    const cleanLineText = fullText.trim();
    if (!cleanLineText && words.length === 0) continue;

    const time = Math.round((lineStartMs / 1000) * 1000) / 1000;
    const endTime = Math.round(((lineStartMs + Math.max(300, lineDurMs)) / 1000) * 1000) / 1000;
    parsed.push({
      time,
      endTime,
      text: cleanLineText,
      words: words.length > 0 ? words : undefined
    });
  }

  parsed.sort((a, b) => a.time - b.time);
  return parsed;
}

function tokenOverlapScore(a, b) {
  const tokensA = new Set(stripAccents(a).split(/[^a-z0-9\p{L}]+/u).filter(Boolean));
  const tokensB = new Set(stripAccents(b).split(/[^a-z0-9\p{L}]+/u).filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let hits = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) hits++;
  }
  return hits / Math.max(tokensA.size, tokensB.size);
}

function getFirstNonEmptyLineTime(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return null;
  const lines = parseLrc(lrcText);
  const first = lines.find(l => l.text && l.text.trim().length > 0);
  return first ? first.time : null;
}

function pickBestLrclibCandidate(allCandidates, track) {
  const scored = allCandidates.map(cand => {
    const baseScore = scoreCandidate(cand, track);
    const durDiff =
      track.duration > 0 && cand.duration > 0 ? Math.abs(cand.duration - track.duration) : 0;
    const syncedLines = cand.syncedLyrics ? parseLrc(cand.syncedLyrics).filter(l => l.text && l.text.trim()) : [];
    const lastTime = syncedLines.length > 0 ? syncedLines[syncedLines.length - 1].time : 0;
    const withinEnd = !(track.duration > 0 && lastTime > track.duration + MAX_DURATION_DIFF_SEC);
    const validSynced =
      Boolean(cand.syncedLyrics) &&
      syncedLines.length >= 4 &&
      !isCorruptSyncedLrc(cand.syncedLyrics) &&
      durDiff <= MAX_DURATION_DIFF_SEC &&
      withinEnd;
    const firstTime = validSynced ? syncedLines[0].time : null;
    return { cand, baseScore, validSynced, firstTime };
  });

  // Consensus boost: if multiple valid synced candidates match <=2s duration and agree
  // on the same intro vocal entry (±1.2s), prefer the consensus cluster over stray outliers
  const peers = scored.filter(s => s.validSynced && s.firstTime !== null && s.baseScore >= 75);
  for (const s of scored) {
    let total = s.baseScore + (s.validSynced ? 40 : 0);
    if (s.validSynced && s.firstTime !== null && peers.length >= 2) {
      const clusterCount = peers.filter(p => Math.abs(p.firstTime - s.firstTime) <= 1.2).length;
      total += clusterCount * 4;
    }
    s.totalScore = total;
  }

  scored.sort((a, b) => b.totalScore - a.totalScore);
  return scored[0].cand;
}

function isCorruptSyncedLrc(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return false;
  const lines = parseLrc(lrcText).filter(l => l.text && l.text.trim().length > 0);
  if (lines.length < 6) return false;

  let fastLines = 0;
  let maxBurst = 0;
  let curBurst = 0;
  let totalIntervals = 0;

  for (let i = 0; i < lines.length - 1; i++) {
    const dt = lines[i + 1].time - lines[i].time;
    const len = lines[i].text.trim().length;
    totalIntervals++;
    if (dt < 0.48 && len >= 12) {
      fastLines++;
      curBurst++;
      if (curBurst > maxBurst) maxBurst = curBurst;
    } else {
      curBurst = 0;
    }
  }

  return maxBurst >= 4 || (totalIntervals >= 8 && fastLines / totalIntervals >= 0.25);
}

function scoreCandidate(cand, track) {
  let score = 0;
  if (cand.syncedLyrics) {
    score += isCorruptSyncedLrc(cand.syncedLyrics) ? -120 : 50;
  } else if (cand.plainLyrics) score += 15;
  else return -1000;

  const titleScore = tokenOverlapScore(cleanTitleForSearch(track.title), cand.trackName || cand.name || '');
  const artistScore = tokenOverlapScore(track.artist, cand.artistName || '');
  score += titleScore * 30 + artistScore * 20;

  if (track.duration > 0 && cand.duration > 0) {
    const diff = Math.abs(cand.duration - track.duration);
    if (diff <= 1) score += 30;
    else if (diff <= MAX_DURATION_DIFF_SEC) score += 22;
    else score -= Math.min(80, 20 + diff * 2);
  }
  return score;
}

async function fetchLrclibSearch(query) {
  const url = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ToneDial/1.0 (Windows Portable Player)' },
      signal: controller.signal
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNeteaseSearch(query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch('https://music.163.com/api/search/get', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://music.163.com/',
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: 'os=pc; appver=2.9.7'
      },
      body: new URLSearchParams({ s: query, type: '1', limit: '5', offset: '0' }),
      signal: controller.signal
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.result?.songs) ? data.result.songs : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNeteaseLyricById(songId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch('https://interface.music.163.com/api/song/lyric/v1', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://music.163.com/',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        id: String(songId),
        cp: 'false',
        tv: '0',
        lv: '0',
        rv: '0',
        kv: '0',
        yv: '0',
        ytv: '0',
        yrv: '0'
      }),
      signal: controller.signal
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchKugouSongs(query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const url = `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(query)}&page=1&pagesize=5&showtype=1`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.data?.info) ? data.data.info : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchKugouLyricForSong(song) {
  if (!song || !song.hash) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const keyword = `${song.songname || ''} ${song.singername || ''}`.trim();
    const durMs = Math.round((Number(song.duration) || 0) * 1000);
    const searchUrl = `http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(keyword)}&duration=${durMs}&hash=${encodeURIComponent(song.hash)}`;
    const sr = await fetch(searchUrl, { signal: controller.signal });
    if (!sr.ok) return '';
    const sd = await sr.json();
    const cand = Array.isArray(sd?.candidates) ? sd.candidates[0] : null;
    if (!cand || !cand.id || !cand.accesskey) return '';

    const dlUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(cand.id)}&accesskey=${encodeURIComponent(cand.accesskey)}&fmt=lrc&charset=utf8`;
    const dr = await fetch(dlUrl, { signal: controller.signal });
    if (!dr.ok) return '';
    const dd = await dr.json();
    if (!dd || !dd.content) return '';
    return Buffer.from(dd.content, 'base64').toString('utf8');
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

class LyricsService {
  constructor() {
    this.lyricsDir = path.join(getPortableDataDir(), 'lyrics');
  }

  getCachePath(trackFile) {
    return path.join(this.lyricsDir, `${trackHash(trackFile)}.json`);
  }

  buildQueries(track) {
    const queries = [];
    const pushUnique = q => {
      const clean = String(q || '').replace(/\s{2,}/g, ' ').trim();
      if (clean && !queries.includes(clean)) queries.push(clean);
    };

    const cleanTitle = cleanTitleForSearch(track.title);
    const looseTitle = cleanLooseTitleForSearch(track.title);
    const nativeSub = extractNativeParentheticalTitle(track.title);
    const rawArtist =
      track.artist && !/^(various artists|unknown artist|unknown)$/i.test(track.artist)
        ? track.artist
        : '';
    const artistAlias = /^j97$/i.test(rawArtist.trim())
      ? 'Jack'
      : /^wn$/i.test(rawArtist.trim())
        ? 'W/n'
        : rawArtist;

    if (rawArtist) {
      pushUnique(`${rawArtist} ${track.title}`);
      if (cleanTitle && cleanTitle !== track.title) {
        pushUnique(`${rawArtist} ${cleanTitle}`);
      }
      if (nativeSub) {
        pushUnique(`${rawArtist} ${nativeSub}`);
      }
      if (looseTitle && looseTitle !== cleanTitle && looseTitle !== track.title) {
        pushUnique(`${rawArtist} ${looseTitle}`);
      }
      if (artistAlias !== rawArtist) {
        pushUnique(`${artistAlias} ${looseTitle || cleanTitle || track.title}`);
      }
    } else {
      pushUnique(track.title);
      if (cleanTitle && cleanTitle !== track.title) pushUnique(cleanTitle);
      if (nativeSub) pushUnique(nativeSub);
      if (looseTitle && looseTitle !== cleanTitle) pushUnique(looseTitle);
    }

    const normTitle = stripAccents(looseTitle || cleanTitle || track.title);
    if (stripAccents(track.artist).includes('jay chou') && JAY_CHOU_TITLE_ALIASES[normTitle]) {
      pushUnique(`周杰伦 ${JAY_CHOU_TITLE_ALIASES[normTitle]}`);
    }
    return queries.slice(0, 5);
  }

  async tryFetchNetease(track, queries) {
    if (!queries.length) return { yrcPayload: null, lrcFallback: null };
    const cleanTitle = cleanTitleForSearch(track.title);
    let ranked = [];

    for (const q of queries.slice(0, 2)) {
      const songs = await fetchNeteaseSearch(q);
      if (!songs.length) continue;

      // Score NetEase hits strictly so duration-mismatched MV/album versions never hijack timing
      ranked = songs
        .map(s => {
          const durSec = (s.duration || 0) / 1000;
          const artistStr = Array.isArray(s.artists) ? s.artists.map(a => a.name).join(' ') : '';
          const tScore = tokenOverlapScore(cleanTitle, s.name || '');
          const aScore = track.artist ? tokenOverlapScore(track.artist, artistStr) : 0.4;
          const durDiff = track.duration > 0 && durSec > 0 ? Math.abs(durSec - track.duration) : 0;
          const okDuration = !(track.duration > 0 && durSec > 0 && durDiff > MAX_DURATION_DIFF_SEC);
          return {
            song: s,
            artistStr,
            durSec,
            tScore,
            okDuration,
            score: tScore * 0.6 + aScore * 0.4 - durDiff * 0.03
          };
        })
        .filter(x => x.okDuration && x.tScore >= 0.25 && x.score >= 0.45)
        .sort((a, b) => b.score - a.score);

      if (ranked.length > 0) break;
    }

    if (!ranked.length) return { yrcPayload: null, lrcFallback: null };

    let lrcFallback = null;

    for (const item of ranked.slice(0, 2)) {
      const lyrData = await fetchNeteaseLyricById(item.song.id);
      const yrcRaw = lyrData?.yrc?.lyric || '';
      if (yrcRaw) {
        const lines = parseYrc(yrcRaw);
        const nonEmptyYrc = lines.filter(l => l.text && l.text.trim().length > 0);
        const lastYrcTime = nonEmptyYrc.length > 0 ? nonEmptyYrc[nonEmptyYrc.length - 1].time : 0;
        const withinYrcDur = !(track.duration > 0 && lastYrcTime > track.duration + MAX_DURATION_DIFF_SEC);
        if (withinYrcDur && lines.length >= 5 && lines.some(l => Array.isArray(l.words) && l.words.length > 0)) {
          return {
            yrcPayload: {
              status: 'found',
              source: 'netease-yrc',
              neteaseId: item.song.id,
              matchedTitle: item.song.name || '',
              matchedArtist: item.artistStr,
              matchedDuration: Math.round(item.durSec),
              synced: true,
              wordSynced: true,
              rawYrc: yrcRaw,
              lines,
              plainText: lines.map(l => l.text).join('\n'),
              fetchedAt: Date.now()
            },
            lrcFallback: null
          };
        }
      }

      if (!lrcFallback) {
        const lrcRaw = lyrData?.lrc?.lyric || '';
        if (lrcRaw && !isCorruptSyncedLrc(lrcRaw)) {
          const lrcLines = parseLrc(lrcRaw);
          const nonEmpty = lrcLines.filter(l => l.text && l.text.trim().length > 0);
          const lastTime = nonEmpty.length > 0 ? nonEmpty[nonEmpty.length - 1].time : 0;
          const withinDuration = !(track.duration > 0 && lastTime > track.duration + MAX_DURATION_DIFF_SEC);
          if (nonEmpty.length >= 5 && withinDuration) {
            lrcFallback = {
              status: 'found',
              source: 'netease-lrc',
              neteaseId: item.song.id,
              matchedTitle: item.song.name || '',
              matchedArtist: item.artistStr,
              matchedDuration: Math.round(item.durSec),
              synced: true,
              wordSynced: lrcLines.some(l => Array.isArray(l.words) && l.words.length > 0),
              rawLrc: lrcRaw,
              lines: lrcLines,
              plainText: nonEmpty.map(l => l.text).join('\n'),
              fetchedAt: Date.now()
            };
          }
        }
      }
    }

    return { yrcPayload: null, lrcFallback };
  }

  async tryFetchKugou(track, queries) {
    if (!queries.length) return null;
    const cleanLoose = cleanLooseTitleForSearch(track.title) || track.title;
    const queryHasNonAscii = /[^\x00-\x7f]/.test(cleanLoose);

    for (const q of queries.slice(0, 3)) {
      const songs = await fetchKugouSongs(q);
      if (!songs.length) continue;

      const ranked = songs
        .map((s, idx) => {
          const durSec = Number(s.duration) || 0;
          const songName = s.songname || '';
          const singerName = s.singername || '';
          const durDiff = track.duration > 0 && durSec > 0 ? Math.abs(durSec - track.duration) : 0;
          const okDuration = !(track.duration > 0 && durSec > 0 && durDiff > MAX_DURATION_DIFF_SEC);
          const tScore = tokenOverlapScore(cleanLoose, songName);
          const aScore = track.artist ? tokenOverlapScore(track.artist, singerName) : 0.4;
          const hasCjkOrKana = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(songName);
          // Allow cross-script CJK hits from Kugou search engine when top-ranked and strict duration <= 2s
          const crossScriptMatch = hasCjkOrKana && !queryHasNonAscii && idx === 0 && durDiff <= MAX_DURATION_DIFF_SEC;
          const validMatch = okDuration && (crossScriptMatch || (tScore >= 0.35 && tScore * 0.65 + aScore * 0.35 - durDiff * 0.03 >= 0.42));
          return {
            song: s,
            durSec,
            songName,
            singerName,
            validMatch,
            score: (crossScriptMatch ? 0.65 : tScore * 0.65 + aScore * 0.35) - durDiff * 0.03
          };
        })
        .filter(x => x.validMatch)
        .sort((a, b) => b.score - a.score);

      for (const item of ranked.slice(0, 2)) {
        const lrcRaw = await fetchKugouLyricForSong(item.song);
        if (!lrcRaw || isCorruptSyncedLrc(lrcRaw)) continue;
        const lrcLines = parseLrc(lrcRaw);
        const nonEmpty = lrcLines.filter(l => l.text && l.text.trim().length > 0);
        const lastTime = nonEmpty.length > 0 ? nonEmpty[nonEmpty.length - 1].time : 0;
        const withinDuration = !(track.duration > 0 && lastTime > track.duration + MAX_DURATION_DIFF_SEC);
        if (nonEmpty.length >= 5 && withinDuration) {
          return {
            status: 'found',
            source: 'kugou-lrc',
            kugouHash: item.song.hash || '',
            matchedTitle: item.songName,
            matchedArtist: item.singerName,
            matchedDuration: Math.round(item.durSec),
            synced: true,
            wordSynced: lrcLines.some(l => Array.isArray(l.words) && l.words.length > 0),
            rawLrc: lrcRaw,
            lines: lrcLines,
            plainText: nonEmpty.map(l => l.text).join('\n'),
            fetchedAt: Date.now()
          };
        }
      }
    }
    return null;
  }

  async getLyrics(track) {
    if (!track || !track.file) return null;
    const cachePath = this.getCachePath(track.file);
    const cached = safeReadJson(cachePath, null);
    if (cached) return cached;

    const queries = this.buildQueries(track);

    // 1. Try NetEase YRC (word-by-word) and keep strict <=2s LRC as synced fallback
    const { yrcPayload, lrcFallback } = await this.tryFetchNetease(track, queries);
    if (yrcPayload) {
      await atomicWriteJson(cachePath, yrcPayload);
      return yrcPayload;
    }

    // 2. Try LRCLIB (must have synced LRC matching duration <= 2.0s)
    const allCandidates = [];
    const seenIds = new Set();

    for (const q of queries) {
      const results = await fetchLrclibSearch(q);
      for (const item of results) {
        if (!item || seenIds.has(item.id)) continue;
        if (!item.syncedLyrics) continue;
        seenIds.add(item.id);
        allCandidates.push(item);
      }
      if (allCandidates.some(c => scoreCandidate(c, track) >= 85)) break;
    }

    const best = allCandidates.length > 0 ? pickBestLrclibCandidate(allCandidates, track) : null;
    const bestDurDiff =
      best && track.duration > 0 && best.duration > 0
        ? Math.abs(best.duration - track.duration)
        : 0;
    const bestLines = best && best.syncedLyrics ? parseLrc(best.syncedLyrics).filter(l => l.text && l.text.trim()) : [];
    const bestLastTime = bestLines.length > 0 ? bestLines[bestLines.length - 1].time : 0;
    const lrclibValidSynced =
      Boolean(best && best.syncedLyrics) &&
      bestLines.length >= 4 &&
      !isCorruptSyncedLrc(best.syncedLyrics) &&
      bestDurDiff <= MAX_DURATION_DIFF_SEC &&
      !(track.duration > 0 && bestLastTime > track.duration + MAX_DURATION_DIFF_SEC);

    if (lrclibValidSynced) {
      const payload = this.buildPayloadFromLrclib(best);
      await atomicWriteJson(cachePath, payload);
      return payload;
    }

    // 3. Fallback to strict <=2s NetEase LRC
    if (lrcFallback) {
      await atomicWriteJson(cachePath, lrcFallback);
      return lrcFallback;
    }

    // 4. Fallback to strict <=2s Kugou LRC
    const kugouPayload = await this.tryFetchKugou(track, queries);
    if (kugouPayload) {
      await atomicWriteJson(cachePath, kugouPayload);
      return kugouPayload;
    }

    // Strict sync-only & <=2s policy: never save plain-only or duration-mismatched lyrics
    const notFoundPayload = {
      status: 'not_found',
      source: 'strict-filter',
      synced: false,
      wordSynced: false,
      lines: [],
      plainText: '',
      fetchedAt: Date.now()
    };
    await atomicWriteJson(cachePath, notFoundPayload);
    return notFoundPayload;
  }

  buildPayloadFromLrclib(item) {
    const syncedLines = item.syncedLyrics ? parseLrc(item.syncedLyrics) : [];
    const hasSynced = syncedLines.length > 0;
    const wordSynced = syncedLines.some(l => Array.isArray(l.words) && l.words.length > 0);
    const idNum = Number(item.id);
    const isNeteaseLrc = idNum >= 800000000 && idNum < 900000000;
    const isKugouLrc = idNum >= 700000000 && idNum < 800000000;
    const source = isNeteaseLrc ? 'netease-lrc' : isKugouLrc ? 'kugou-lrc' : 'lrclib';
    return {
      status: 'found',
      source,
      lrclibId: isNeteaseLrc || isKugouLrc ? null : item.id || null,
      matchedTitle: item.trackName || item.name || '',
      matchedArtist: item.artistName || '',
      matchedDuration: item.duration || 0,
      synced: hasSynced,
      wordSynced,
      rawLrc: item.syncedLyrics || '',
      lines: syncedLines,
      plainText: item.plainLyrics || '',
      fetchedAt: Date.now()
    };
  }

  async searchLyrics(query) {
    const q = String(query || '').trim();
    if (!q) return [];

    const [lrclibResults, neteaseSongs, kugouSongs] = await Promise.all([
      fetchLrclibSearch(q),
      fetchNeteaseSearch(q),
      fetchKugouSongs(q)
    ]);

    // Check top 3 NetEase songs for YRC word-by-word or standard LRC synced lyrics
    const neteaseCandidates = [];
    const topSongs = neteaseSongs.slice(0, 3);
    const neteaseDetails = await Promise.all(topSongs.map(s => fetchNeteaseLyricById(s.id)));

    for (let i = 0; i < topSongs.length; i++) {
      const s = topSongs[i];
      const detail = neteaseDetails[i];
      const artistName = Array.isArray(s.artists) ? s.artists.map(a => a.name).join(', ') : '';
      const durSec = Math.round((s.duration || 0) / 1000);
      const yrc = detail?.yrc?.lyric || '';
      if (yrc) {
        const lines = parseYrc(yrc);
        if (lines.length > 0 && lines.some(l => Array.isArray(l.words) && l.words.length > 0)) {
          neteaseCandidates.push({
            id: 900000000 + Number(s.id || i),
            trackName: s.name || '',
            artistName,
            albumName: s.album?.name ? `${s.album.name} (NetEase Word-Sync)` : 'NetEase Word-Sync',
            duration: durSec,
            hasSynced: true,
            hasWordSync: true,
            yrcLyrics: yrc,
            syncedLyrics: '',
            plainLyrics: lines.map(l => l.text).join('\n')
          });
          continue;
        }
      }

      const lrc = detail?.lrc?.lyric || '';
      if (lrc) {
        const lrcLines = parseLrc(lrc).filter(l => l.text && l.text.trim().length > 0);
        if (lrcLines.length > 0) {
          neteaseCandidates.push({
            id: 800000000 + Number(s.id || i),
            trackName: s.name || '',
            artistName,
            albumName: s.album?.name ? `${s.album.name} (NetEase LRC)` : 'NetEase LRC',
            duration: durSec,
            hasSynced: true,
            hasWordSync: /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(lrc),
            syncedLyrics: lrc,
            plainLyrics: lrcLines.map(l => l.text).join('\n')
          });
        }
      }
    }

    // Check top 3 Kugou songs for LRC synced lyrics
    const kugouCandidates = [];
    const topKugou = kugouSongs.slice(0, 3);
    const kugouLrcs = await Promise.all(topKugou.map(s => fetchKugouLyricForSong(s)));
    for (let i = 0; i < topKugou.length; i++) {
      const s = topKugou[i];
      const lrc = kugouLrcs[i] || '';
      if (!lrc) continue;
      const lrcLines = parseLrc(lrc).filter(l => l.text && l.text.trim().length > 0);
      if (lrcLines.length > 0) {
        kugouCandidates.push({
          id: 700000000 + i * 100000 + (parseInt(String(s.audio_id || i), 10) % 99999),
          trackName: s.songname || '',
          artistName: s.singername || '',
          albumName: s.album_name ? `${s.album_name} (Kugou LRC)` : 'Kugou LRC',
          duration: Math.round(Number(s.duration) || 0),
          hasSynced: true,
          hasWordSync: /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(lrc),
          syncedLyrics: lrc,
          plainLyrics: lrcLines.map(l => l.text).join('\n')
        });
      }
    }

    const lrcCandidates = lrclibResults
      .filter(r => r && (r.syncedLyrics || r.plainLyrics))
      .slice(0, 18)
      .map(r => {
        const hasWordSync = Boolean(
          r.syncedLyrics && /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(r.syncedLyrics)
        );
        return {
          id: r.id,
          trackName: r.trackName || r.name || '',
          artistName: r.artistName || '',
          albumName: r.albumName || '',
          duration: r.duration || 0,
          hasSynced: Boolean(r.syncedLyrics),
          hasWordSync,
          syncedLyrics: r.syncedLyrics || '',
          plainLyrics: r.plainLyrics || ''
        };
      });

    return [...neteaseCandidates, ...kugouCandidates, ...lrcCandidates];
  }

  async saveCustomLyrics(trackFile, payload) {
    const cachePath = this.getCachePath(trackFile);
    let saved;
    if (payload.lrclibCandidate && payload.lrclibCandidate.yrcLyrics) {
      const cand = payload.lrclibCandidate;
      const lines = parseYrc(cand.yrcLyrics);
      saved = {
        status: lines.length > 0 ? 'found' : 'not_found',
        source: 'netease-yrc',
        matchedTitle: cand.trackName || '',
        matchedArtist: cand.artistName || '',
        matchedDuration: cand.duration || 0,
        synced: lines.length > 0,
        wordSynced: lines.some(l => Array.isArray(l.words) && l.words.length > 0),
        rawYrc: cand.yrcLyrics,
        lines,
        plainText: lines.map(l => l.text).join('\n'),
        fetchedAt: Date.now()
      };
    } else if (payload.lrclibCandidate) {
      saved = this.buildPayloadFromLrclib(payload.lrclibCandidate);
    } else {
      const rawText = String(payload.text || '').trim();
      const isInstrumental = Boolean(payload.instrumental) || (!rawText && payload.clearToNoLyrics);
      const yrcLines = !isInstrumental && /^\[\d+,\d+\]/m.test(rawText) ? parseYrc(rawText) : [];
      const parsedLines = isInstrumental ? [] : yrcLines.length > 0 ? yrcLines : parseLrc(rawText);
      const hasSynced = parsedLines.length > 0;
      const wordSynced = parsedLines.some(l => Array.isArray(l.words) && l.words.length > 0);
      saved = {
        status: rawText && !isInstrumental ? 'found' : 'not_found',
        source: isInstrumental ? 'custom-instrumental' : 'custom',
        matchedTitle: isInstrumental ? '' : payload.matchedTitle || '',
        matchedArtist: isInstrumental ? '' : payload.matchedArtist || '',
        synced: hasSynced,
        wordSynced,
        rawLrc: hasSynced && yrcLines.length === 0 ? rawText : '',
        rawYrc: hasSynced && yrcLines.length > 0 ? rawText : '',
        lines: parsedLines,
        plainText: isInstrumental ? '' : hasSynced ? parsedLines.map(l => l.text).join('\n') : rawText,
        fetchedAt: Date.now()
      };
    }
    await atomicWriteJson(cachePath, saved);
    return saved;
  }

  async clearLyricsCache(trackFile) {
    const cachePath = this.getCachePath(trackFile);
    try {
      if (fs.existsSync(cachePath)) {
        await fs.promises.unlink(cachePath);
      }
    } catch {
      // ignore
    }
  }

  getCachedCount() {
    try {
      if (!fs.existsSync(this.lyricsDir)) return 0;
      return fs.readdirSync(this.lyricsDir).filter(f => f.endsWith('.json')).length;
    } catch {
      return 0;
    }
  }

  async getCachedCountAsync() {
    try {
      const entries = await fs.promises.readdir(this.lyricsDir);
      let count = 0;
      for (const f of entries) {
        if (f.endsWith('.json')) count++;
      }
      return count;
    } catch {
      return 0;
    }
  }
}

module.exports = {
  LyricsService,
  parseLrc,
  parseYrc,
  cleanLooseTitleForSearch,
  tokenOverlapScore,
  fetchLrclibSearch
};
