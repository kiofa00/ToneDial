const fs = require('fs');
const path = require('path');
const {
  parseLrc,
  cleanLooseTitleForSearch,
  tokenOverlapScore,
  fetchLrclibSearch
} = require('./lyricsService');

const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3-flash-preview'];

function stripHtmlEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function extractLoibaihatDetail(html) {
  const start = html.indexOf('<div class="content-detail">');
  if (start === -1) return '';
  const slice = html.slice(start + '<div class="content-detail">'.length);
  const end = slice.indexOf('</div>');
  const body = end === -1 ? slice : slice.slice(0, end);
  return stripHtmlEntities(
    body
      .replace(/\r?\n/g, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(l => l && !/^\[Phần lời/i.test(l) && !/^Đóng góp bởi/i.test(l))
    .join('\n');
}

function extractGenericHtmlLyrics(html) {
  const withoutScripts = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const loibaihat = extractLoibaihatDetail(withoutScripts);
  if (loibaihat.length >= 60) return loibaihat;

  // Fallback: take main lyric-like container text
  const blockMatch =
    withoutScripts.match(/<div[^>]+class=["'][^"']*(?:lyric|lyrics|content-detail)[^"']*["'][^>]*>([\s\S]{80,15000})<\/div>/i) ||
    withoutScripts.match(/<article[^>]*>([\s\S]{80,15000})<\/article>/i);
  const raw = blockMatch ? blockMatch[1] : '';
  if (!raw) return '';
  return stripHtmlEntities(
    raw
      .replace(/\r?\n/g, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(l => l.length >= 2 && l.length <= 160)
    .join('\n');
}

async function fetchUrlWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'text/html,application/xhtml+xml,*/*'
      },
      signal: controller.signal
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLoibaihatMeReference(track) {
  const cleanTitle = cleanLooseTitleForSearch(track.title) || track.title;
  if (!cleanTitle) return null;

  const titleVariants = [cleanTitle];
  if (/\s+-\s+/.test(cleanTitle)) {
    titleVariants.push(cleanTitle.replace(/\s+-\s+/g, '/'));
  }

  for (const titleQuery of titleVariants) {
    const searchUrl = `https://loibaihat.me/timkiem/?keyword=${encodeURIComponent(titleQuery)}`;
    const html = await fetchUrlWithTimeout(searchUrl, 8000);
    if (!html) continue;

    const listStart = html.indexOf('<div class="listview">');
    if (listStart === -1) continue;
    const listChunk = html.slice(listStart, listStart + 30000);
    const liMatches = [...listChunk.matchAll(/<li>([\s\S]*?)<\/li>/gi)];

    const candidates = [];
    for (const m of liMatches.slice(0, 8)) {
      const block = m[1];
      const linkMatch = block.match(/<a[^>]+class=["'][^"']*title[^"']*["'][^>]+href=["'](\/lyric-loi-bai-hat\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const href = linkMatch[1];
      const candTitle = stripHtmlEntities(linkMatch[2].replace(/<[^>]+>/g, '')).trim();
      const artistMatch = block.match(/Sáng tác:\s*(?:<a[^>]*>)?([^<]+)/i);
      const candArtist = stripHtmlEntities(artistMatch ? artistMatch[1] : '').trim();

      const tScore = tokenOverlapScore(titleQuery, candTitle);
      const aScore = track.artist
        ? Math.max(tokenOverlapScore(track.artist, candArtist), tokenOverlapScore(track.artist, href.split('/')[2] || ''))
        : 0.4;
      const score = tScore * 0.65 + aScore * 0.35;
      if (tScore >= 0.45 && score >= 0.45) {
        candidates.push({ href, candTitle, candArtist, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best) continue;

    const pageHtml = await fetchUrlWithTimeout(`https://loibaihat.me${best.href}`, 8000);
    const text = extractLoibaihatDetail(pageHtml);
    if (!text || text.split('\n').length < 4) continue;

    return {
      source: `loibaihat.me (${best.candTitle}${best.candArtist ? ' - ' + best.candArtist : ''})`,
      text: text.slice(0, 7000)
    };
  }
  return null;
}

async function fetchLrclibPlainReference(track) {
  const cleanTitle = cleanLooseTitleForSearch(track.title) || track.title;
  const altSlash = /\s+-\s+/.test(cleanTitle) ? cleanTitle.replace(/\s+-\s+/g, '/') : '';
  const queries = [];
  if (track.artist) queries.push(`${track.artist} ${cleanTitle}`);
  if (track.artist && altSlash) queries.push(`${track.artist} ${altSlash}`);
  queries.push(cleanTitle);
  if (altSlash) queries.push(altSlash);

  for (const q of queries) {
    const results = await fetchLrclibSearch(q);
    if (!results.length) continue;

    const scored = results
      .filter(r => r && (r.plainLyrics || r.syncedLyrics))
      .map(r => {
        const tScore = Math.max(
          tokenOverlapScore(cleanTitle, r.trackName || r.name || ''),
          altSlash ? tokenOverlapScore(altSlash, r.trackName || r.name || '') : 0
        );
        const aScore = track.artist ? tokenOverlapScore(track.artist, r.artistName || '') : 0.4;
        return { r, tScore, score: tScore * 0.65 + aScore * 0.35 };
      })
      .filter(x => x.tScore >= 0.55 && x.score >= 0.5)
      .sort((a, b) => b.score - a.score);

    const best = scored[0]?.r;
    if (!best) continue;

    let refText = (best.plainLyrics || '').trim();
    if (!refText && best.syncedLyrics) {
      refText = parseLrc(best.syncedLyrics)
        .map(l => l.text)
        .filter(Boolean)
        .join('\n');
    }
    if (refText && refText.split(/\r?\n/).length >= 4) {
      return {
        source: `LRCLIB (${best.artistName || ''} - ${best.trackName || best.name || ''})`,
        text: refText.slice(0, 7000)
      };
    }
  }
  return null;
}

async function fetchReferenceLyrics({ track, referenceUrl = '' }) {
  const trimmedUrl = String(referenceUrl || '').trim();
  if (trimmedUrl && /^https?:\/\//i.test(trimmedUrl)) {
    const html = await fetchUrlWithTimeout(trimmedUrl, 9000);
    const extracted = extractGenericHtmlLyrics(html);
    if (extracted && extracted.split('\n').length >= 3) {
      return { source: trimmedUrl, text: extracted.slice(0, 7000) };
    }
    throw new Error('Không trích xuất được lời bài hát từ đường link vừa nhập.');
  }

  const [loiRes, lrcRes] = await Promise.all([
    fetchLoibaihatMeReference(track).catch(() => null),
    fetchLrclibPlainReference(track).catch(() => null)
  ]);

  return loiRes || lrcRes || null;
}

async function callGeminiText({ apiKey, prompt, useGoogleSearch = false, jsonOutput = false }) {
  let lastErrMsg = '';
  for (const model of GEMINI_MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    let res;
    try {
      const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.05,
          ...(jsonOutput ? { responseMimeType: 'application/json' } : {})
        },
        ...(useGoogleSearch ? { tools: [{ google_search: {} }] } : {})
      };
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal
        }
      );
    } finally {
      clearTimeout(timer);
    }

    const data = await res.json().catch(() => null);
    if (res.ok) {
      const out = (data?.candidates?.[0]?.content?.parts || [])
        .map(p => p.text || '')
        .join('\n')
        .trim();
      return out;
    }

    const msg = data?.error?.message || `HTTP ${res.status}`;
    const isModelUnavailable =
      res.status === 404 ||
      /no longer available|not found|not supported|unknown tool/i.test(msg);
    if (isModelUnavailable) {
      lastErrMsg = msg;
      continue;
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new Error(`Gemini API Key không hợp lệ: ${msg}`);
    }
    if (res.status === 429) {
      throw new Error('Gemini API đang vượt giới hạn quota (429), thử lại sau vài giây.');
    }
    throw new Error(`Lỗi Gemini API: ${msg}`);
  }
  throw new Error(lastErrMsg || 'Gemini API không phản hồi.');
}

async function callGroqTextJson({ apiKey, prompt }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        temperature: 0.05,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }]
      }),
      signal: controller.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`Lỗi Groq LLM: ${msg}`);
    }
    return String(data?.choices?.[0]?.message?.content || '').trim();
  } finally {
    clearTimeout(timer);
  }
}

function formatLrcTimestamp(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSec = Math.floor(rem);
  const centi = Math.min(99, Math.round((rem - wholeSec) * 100));
  return `[${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${String(centi).padStart(2, '0')}]`;
}

function normalizeWordsForAlignment(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function isHallucinationSegment(text) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return true;
  if (/^[\[(].*[\])]$/.test(t)) return true;
  if (
    /subscribe|đăng ký kênh|hãy like|thank you for watching|subtitles by|transcribed by|amara\.org/i.test(t)
  ) {
    return true;
  }
  return false;
}

function cleanAiLrcOutput(rawOutput, trackDuration) {
  let text = String(rawOutput || '').trim();
  text = text.replace(/^```(?:lrc|text)?\s*\r?\n/i, '').replace(/\r?\n```\s*$/i, '').trim();

  const parsed = parseLrc(text).filter(l => l && String(l.text || '').trim().length > 0);
  if (parsed.length < 2) {
    return '';
  }

  const maxDur = Number(trackDuration) > 0 ? Number(trackDuration) + 1.5 : Infinity;
  const cleaned = [];
  for (const line of parsed) {
    if (line.time > maxDur) continue;
    const body = String(line.text || '').trim();
    if (!body || isHallucinationSegment(body)) continue;
    cleaned.push(`${formatLrcTimestamp(line.time)} ${body}`);
  }
  return cleaned.join('\n');
}

function splitWhisperSegmentsWithWords(segments, words, maxDur) {
  const cleanSegs = Array.isArray(segments)
    ? segments.filter(s => s && !isHallucinationSegment(s.text) && (Number(s.start) || 0) <= maxDur)
    : [];
  const validWords = Array.isArray(words)
    ? words.filter(w => w && String(w.word || w.text || '').trim().length > 0 && (Number(w.start) || 0) <= maxDur)
    : [];

  if (cleanSegs.length === 0) return [];
  if (validWords.length < 4) {
    return cleanSegs.map(s => ({
      time: Math.max(0, Number(s.start) || 0),
      text: String(s.text || '').trim()
    }));
  }

  // Assign every word strictly to ONE owning segment using midpoints between adjacent segments
  // so segment seams never duplicate boundary words.
  const buckets = cleanSegs.map(() => []);
  let segCursor = 0;
  for (const w of validWords) {
    const ws = Number(w.start) || 0;
    const we = Number(w.end) > ws ? Number(w.end) : ws + 0.12;
    const wMid = (ws + we) / 2;

    while (segCursor + 1 < cleanSegs.length) {
      const currEnd = Number(cleanSegs[segCursor].end) || Number(cleanSegs[segCursor].start) || 0;
      const nextStart = Number(cleanSegs[segCursor + 1].start) || currEnd;
      const seam = (currEnd + nextStart) / 2;
      if (wMid > seam && ws >= nextStart - 0.04) {
        segCursor++;
      } else {
        break;
      }
    }
    buckets[segCursor].push(w);
  }

  const lines = [];
  for (let sIdx = 0; sIdx < cleanSegs.length; sIdx++) {
    const seg = cleanSegs[sIdx];
    const segStart = Math.max(0, Number(seg.start) || 0);
    const segEnd = Number(seg.end) > segStart ? Number(seg.end) : segStart + 4;
    const segText = String(seg.text || '').trim();
    const segWords = buckets[sIdx];

    if (segWords.length === 0) {
      if (segText) lines.push({ time: segStart, text: segText });
      continue;
    }

    if (segWords.length <= 13 && segEnd - segStart <= 5.2) {
      lines.push({ time: Math.max(0, Number(segWords[0].start) || segStart), text: segText });
      continue;
    }

    // Split long Whisper segments cleanly ONLY at genuine vocal pauses or clause boundaries,
    // never leaving < 3 orphan words at the end.
    let chunk = [];
    for (let i = 0; i < segWords.length; i++) {
      const w = segWords[i];
      const remaining = segWords.length - i;
      const prev = chunk[chunk.length - 1];
      const prevText = prev ? String(prev.word || prev.text || '').trim() : '';
      const gap = prev ? (Number(w.start) || 0) - (Number(prev.end) || Number(prev.start) || 0) : 0;
      const chunkSpan = chunk.length > 0 ? (Number(w.start) || 0) - (Number(chunk[0].start) || 0) : 0;
      const hasPunct = /[,.;!?]$/.test(prevText);
      const shouldSplit =
        chunk.length >= 4 &&
        remaining >= 3 &&
        (gap >= 0.42 || (hasPunct && chunk.length >= 5) || (chunk.length >= 13 && chunkSpan >= 4.6));

      if (shouldSplit) {
        const joined = chunk
          .map(x => String(x.word || x.text || '').trim())
          .join(' ')
          .replace(/\s+([,.;!?])/g, '$1')
          .trim();
        if (joined && !isHallucinationSegment(joined)) {
          lines.push({ time: Math.max(0, Number(chunk[0].start) || segStart), text: joined });
        }
        chunk = [];
      }
      chunk.push(w);
    }

    if (chunk.length > 0) {
      const joined = chunk
        .map(x => String(x.word || x.text || '').trim())
        .join(' ')
        .replace(/\s+([,.;!?])/g, '$1')
        .trim();
      if (joined && !isHallucinationSegment(joined)) {
        lines.push({ time: Math.max(0, Number(chunk[0].start) || segStart), text: joined });
      }
    }
  }
  return lines;
}

function alignRawLinesToWhisper(rawText, segments, words, trackDuration) {
  const rawLines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.replace(/^\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*/, '').trim())
    .filter(Boolean);

  if (rawLines.length === 0) return '';

  const wordStream = Array.isArray(words) && words.length > 0
    ? words
        .map(w => ({
          tokens: normalizeWordsForAlignment(w.word || w.text || ''),
          start: Number(w.start) || 0,
          end: Number(w.end) || 0
        }))
        .filter(w => w.tokens.length > 0)
    : [];

  if (wordStream.length < 4 && Array.isArray(segments) && segments.length > 0) {
    // Fallback proportional mapping onto clean whisper vocal segments
    const cleanSegs = segments.filter(s => !isHallucinationSegment(s.text));
    if (cleanSegs.length === 0) return '';
    if (cleanSegs.length === rawLines.length) {
      return rawLines.map((l, i) => `${formatLrcTimestamp(cleanSegs[i].start)} ${l}`).join('\n');
    }
    const firstStart = cleanSegs[0].start;
    const lastStart = cleanSegs[cleanSegs.length - 1].start;
    const span = Math.max(1, lastStart - firstStart);
    return rawLines
      .map((l, i) => {
        const ratio = rawLines.length > 1 ? i / (rawLines.length - 1) : 0;
        return `${formatLrcTimestamp(firstStart + ratio * span)} ${l}`;
      })
      .join('\n');
  }

  if (wordStream.length === 0) return '';

  const maxDur = Number(trackDuration) > 0 ? Number(trackDuration) : wordStream[wordStream.length - 1].end;
  const M = rawLines.length;
  const N = wordStream.length;

  // Global monotonic anchor alignment (DP) so missed phrases or false single-word matches
  // NEVER squeeze 10 lines into 1 second or stall trailing lines at track end.
  const lineTokenList = rawLines.map(l => normalizeWordsForAlignment(l));
  const candAnchorsPerLine = [];

  for (let i = 0; i < M; i++) {
    const lt = lineTokenList[i];
    if (lt.length === 0) {
      candAnchorsPerLine.push([]);
      continue;
    }

    const expJ = Math.floor((i / Math.max(1, M)) * N);
    const winRadius = Math.max(85, Math.ceil(N * 0.24));
    const jMin = Math.max(0, expJ - winRadius);
    const jMax = Math.min(N - 1, expJ + winRadius);

    const hits = [];
    for (let j = jMin; j <= jMax; j++) {
      let score = 0;
      let matched = 0;
      const checkLen = Math.min(4, lt.length);
      for (let k = 0; k < checkLen && j + k < N; k++) {
        const wt = wordStream[j + k].tokens[0];
        const tt = lt[k];
        if (!wt || !tt) continue;
        if (wt === tt) {
          score += k === 0 ? 4 : 3;
          matched++;
        } else if (wt.length >= 2 && tt.length >= 2 && (wt.includes(tt) || tt.includes(wt))) {
          score += 1.5;
          matched++;
        }
      }
      // Require strong multi-word confirmation (or full short-line match) to avoid single-word false jumps
      const minMatched = lt.length <= 2 ? lt.length : 2;
      if (matched >= minMatched && score >= 5) {
        hits.push({ i, j, score, t: wordStream[j].start });
      }
    }
    // Keep top 4 candidates per line by score + proximity to expected song ratio
    hits.sort((a, b) => (b.score - Math.abs(b.j - expJ) * 0.02) - (a.score - Math.abs(a.j - expJ) * 0.02));
    candAnchorsPerLine.push(hits.slice(0, 4).sort((a, b) => a.j - b.j));
  }

  // Build globally optimal monotonic anchor chain via Longest-Increasing-Subsequence DP
  const allCands = candAnchorsPerLine.flat().sort((a, b) => a.i - b.i || a.j - b.j);
  const dpScore = new Float64Array(allCands.length);
  const dpPrev = new Int32Array(allCands.length).fill(-1);

  for (let idx = 0; idx < allCands.length; idx++) {
    const cur = allCands[idx];
    dpScore[idx] = cur.score;
    for (let prevIdx = idx - 1; prevIdx >= 0; prevIdx--) {
      const prev = allCands[prevIdx];
      if (prev.i >= cur.i || prev.j >= cur.j) continue;
      // Sanity check: consecutive lines must leave at least ~0.55s per line on average
      const lineDiff = cur.i - prev.i;
      if ((cur.t - prev.t) < lineDiff * 0.55) continue;
      const candVal = dpScore[prevIdx] + cur.score;
      if (candVal > dpScore[idx]) {
        dpScore[idx] = candVal;
        dpPrev[idx] = prevIdx;
      }
    }
  }

  const lineTimes = new Array(M).fill(null);
  if (allCands.length > 0) {
    let bestEnd = 0;
    for (let idx = 1; idx < allCands.length; idx++) {
      if (dpScore[idx] > dpScore[bestEnd]) bestEnd = idx;
    }
    for (let cur = bestEnd; cur !== -1; cur = dpPrev[cur]) {
      const a = allCands[cur];
      lineTimes[a.i] = a.t;
    }
  }

  // Fill unmatched lines cleanly by proportional interpolation between anchors (and word bounds)
  const firstKnown = lineTimes.findIndex(t => t !== null);
  if (firstKnown === -1) {
    // Pure proportional vocal-span fallback using clean Whisper segment span
    const firstS = wordStream[0].start;
    const lastS = Math.min(maxDur - 1, wordStream[N - 1].start);
    const span = Math.max(1, lastS - firstS);
    return rawLines
      .map((line, i) => `${formatLrcTimestamp(firstS + (M > 1 ? (i / (M - 1)) * span : 0))} ${line}`)
      .join('\n');
  }

  for (let i = 0; i < firstKnown; i++) {
    const baseStart = Math.max(0, wordStream[0].start);
    const ratio = firstKnown > 0 ? i / firstKnown : 0;
    const est = baseStart + ratio * Math.max(0.8, lineTimes[firstKnown] - baseStart);
    lineTimes[i] = Math.min(lineTimes[firstKnown] - (firstKnown - i) * 0.8, est);
    if (lineTimes[i] < 0) lineTimes[i] = Math.max(0, lineTimes[firstKnown] - (firstKnown - i) * 1.5);
  }

  const lastKnown = lineTimes.length - 1 - [...lineTimes].reverse().findIndex(t => t !== null);
  for (let i = firstKnown + 1; i < lastKnown; i++) {
    if (lineTimes[i] !== null) continue;
    let nextKnown = lastKnown;
    for (let k = i + 1; k <= lastKnown; k++) {
      if (lineTimes[k] !== null) {
        nextKnown = k;
        break;
      }
    }
    const prevT = lineTimes[i - 1];
    const nextT = lineTimes[nextKnown];
    const steps = nextKnown - (i - 1);
    lineTimes[i] = prevT + (nextT - prevT) / steps;
  }

  if (lastKnown < M - 1) {
    const tailAnchorEnd = Math.min(maxDur - 1.5, Math.max(lineTimes[lastKnown] + 1, wordStream[N - 1].start));
    const rem = M - 1 - lastKnown;
    const tailSpan = Math.max(rem * 1.2, tailAnchorEnd - lineTimes[lastKnown]);
    for (let i = lastKnown + 1; i < M; i++) {
      lineTimes[i] = Math.min(maxDur - 0.5, lineTimes[lastKnown] + ((i - lastKnown) / rem) * tailSpan);
    }
  }

  // Enforce strict monotonic progression with >= 0.45s spacing
  for (let i = 1; i < lineTimes.length; i++) {
    if (lineTimes[i] <= lineTimes[i - 1]) {
      lineTimes[i] = Math.min(maxDur - 0.2, lineTimes[i - 1] + 0.45);
    }
  }

  return rawLines.map((line, i) => `${formatLrcTimestamp(lineTimes[i])} ${line}`).join('\n');
}

async function generateWithGroqWhisper({ filePath, track, rawText, apiKey }) {
  const st = await fs.promises.stat(filePath);
  if (st.size > 24.5 * 1024 * 1024) {
    throw new Error('File MP3 lớn hơn giới hạn 25MB của Groq Whisper. Hãy chuyển sang dùng Gemini API cho bài dài này.');
  }

  const buf = await fs.promises.readFile(filePath);
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'audio/mpeg' }), path.basename(filePath));
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');
  form.append('timestamp_granularities[]', 'word');

  const promptHint = rawText && rawText.trim()
    ? rawText.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*/g, '').replace(/\s+/g, ' ').trim().slice(0, 650)
    : `${track.artist || ''} - ${track.title || ''}`.trim();
  if (promptHint) {
    form.append('prompt', promptHint);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);

  let res;
  try {
    res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`
      },
      body: form,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) {
      throw new Error('Groq API Key không hợp lệ hoặc đã hết hạn.');
    }
    if (res.status === 429) {
      throw new Error('Groq API đang bị giới hạn tốc độ (429), thử lại sau ít giây.');
    }
    throw new Error(`Lỗi Groq Whisper: ${msg}`);
  }

  const segments = Array.isArray(data?.segments) ? data.segments : [];
  const words = Array.isArray(data?.words) ? data.words : [];

  if (rawText && rawText.trim()) {
    const aligned = alignRawLinesToWhisper(rawText, segments, words, track.duration);
    if (aligned) {
      return { lrcText: aligned, segments, words };
    }
  }

  const maxDur = Number(track.duration) > 0 ? Number(track.duration) + 1.5 : Infinity;
  const splitLines = splitWhisperSegmentsWithWords(segments, words, maxDur);
  if (splitLines.length >= 2) {
    return {
      lrcText: splitLines.map(l => `${formatLrcTimestamp(l.time)} ${l.text}`).join('\n'),
      segments,
      words
    };
  }

  const lines = [];
  for (const seg of segments) {
    const start = Number(seg.start) || 0;
    if (start > maxDur) continue;
    const text = String(seg.text || '').trim();
    if (!text || isHallucinationSegment(text)) continue;
    lines.push(`${formatLrcTimestamp(start)} ${text}`);
  }

  if (lines.length < 2) {
    throw new Error('Groq Whisper không nhận diện được đoạn hát có lời nào.');
  }
  return { lrcText: lines.join('\n'), segments, words };
}

async function uploadToGeminiFiles(buf, fileName, apiKey) {
  const startRes = await fetch(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(buf.length),
        'X-Goog-Upload-Header-Content-Type': 'audio/mpeg',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ file: { display_name: fileName } })
    }
  );
  if (!startRes.ok) {
    throw new Error(`Không thể khởi tạo upload audio lên Gemini (HTTP ${startRes.status}).`);
  }
  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Thiếu x-goog-upload-url từ Gemini Files API.');
  }

  const upRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(buf.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize'
    },
    body: buf
  });
  const upData = await upRes.json().catch(() => null);
  if (!upRes.ok || !upData?.file?.uri) {
    throw new Error(`Upload audio lên Gemini thất bại (HTTP ${upRes.status}).`);
  }
  return { uri: upData.file.uri, name: upData.file.name };
}

async function generateWithGemini({ filePath, track, rawText, apiKey }) {
  const key = apiKey.trim();
  const buf = await fs.promises.readFile(filePath);
  const useFilesApi = buf.length > 14 * 1024 * 1024;
  let uploadedFile = null;

  try {
    let audioPart;
    if (useFilesApi) {
      uploadedFile = await uploadToGeminiFiles(buf, path.basename(filePath), key);
      audioPart = { file_data: { mime_type: 'audio/mpeg', file_uri: uploadedFile.uri } };
    } else {
      audioPart = { inline_data: { mime_type: 'audio/mpeg', data: buf.toString('base64') } };
    }

    const cleanRaw = String(rawText || '')
      .split(/\r?\n/)
      .map(l => l.replace(/^\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*/, '').trim())
      .filter(Boolean)
      .join('\n');

    const durStr = Number(track.duration) > 0 ? `${Math.round(track.duration)} seconds` : 'full duration';
    const prompt = cleanRaw
      ? [
          `Listen carefully to this audio song ("${track.title}" by "${track.artist}", length ~${durStr}).`,
          'Align EVERY sung line from the provided lyrics below with its exact start timestamp in [mm:ss.xx] LRC format.',
          'Rules:',
          '- Output ONLY valid LRC lines in the format: [mm:ss.xx] lyric line',
          '- Preserve the original spelling and language of the provided lyrics.',
          '- Do NOT include commentary, markdown fences, headers, or lines beyond the song end.',
          '- Every timestamp must accurately match when the vocalist starts singing that line.',
          '',
          'Provided lyrics:',
          cleanRaw
        ].join('\n')
      : [
          `Listen carefully to this audio song ("${track.title}" by "${track.artist}", length ~${durStr}).`,
          'Transcribe the sung vocals accurately in their original language with precise [mm:ss.xx] timestamps for every sung phrase.',
          'Rules:',
          '- Output ONLY valid LRC lines in the format: [mm:ss.xx] lyric line',
          '- Do NOT include markdown code blocks, explanations, metadata tags, or timestamps past song duration.',
          '- Keep natural phrasing (one musical line per line).'
        ].join('\n');

    const candidateModels = GEMINI_MODELS;
    let data = null;
    let lastErrMsg = '';

    for (const model of candidateModels) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120000);
      let res;
      try {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [audioPart, { text: prompt }] }],
              generationConfig: { temperature: 0.1 }
            }),
            signal: controller.signal
          }
        );
      } finally {
        clearTimeout(timer);
      }

      data = await res.json().catch(() => null);
      if (res.ok) {
        lastErrMsg = '';
        break;
      }

      const msg = data?.error?.message || `HTTP ${res.status}`;
      const isModelUnavailable =
        res.status === 404 ||
        /no longer available|not found|not supported for generatecontent/i.test(msg);

      if (isModelUnavailable) {
        lastErrMsg = msg;
        continue;
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error(`Gemini API Key hoặc yêu cầu không hợp lệ: ${msg}`);
      }
      if (res.status === 429) {
        throw new Error('Gemini API đang vượt giới hạn quota/phút (429), vui lòng đợi vài giây.');
      }
      throw new Error(`Lỗi Gemini API: ${msg}`);
    }

    if (lastErrMsg) {
      throw new Error(`Lỗi Gemini API (không tìm thấy model phù hợp): ${lastErrMsg}`);
    }

    const rawTextOut = (data?.candidates?.[0]?.content?.parts || [])
      .map(p => p.text || '')
      .join('\n')
      .trim();

    const lrc = cleanAiLrcOutput(rawTextOut, track.duration);
    if (!lrc) {
      throw new Error('Gemini không trả về dòng LRC hợp lệ nào (có thể bài hát là nhạc không lời).');
    }
    return lrc;
  } finally {
    if (uploadedFile && uploadedFile.name) {
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/${uploadedFile.name}?key=${encodeURIComponent(key)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }
  }
}

class AiLyricsService {
  resolveProvider({ provider, geminiApiKey, groqApiKey }) {
    const gemKey = String(geminiApiKey || '').trim();
    const gqKey = String(groqApiKey || '').trim();

    let chosen = provider === 'groq' ? 'groq' : 'gemini';
    if (chosen === 'gemini' && !gemKey && gqKey) chosen = 'groq';
    if (chosen === 'groq' && !gqKey && gemKey) chosen = 'gemini';

    if (chosen === 'gemini' && !gemKey) {
      throw new Error('Chưa nhập Gemini API Key hoặc Groq API Key trong mục Cài đặt.');
    }
    if (chosen === 'groq' && !gqKey) {
      throw new Error('Chưa nhập Groq API Key hoặc Gemini API Key trong mục Cài đặt.');
    }
    return { chosen, gemKey, gqKey };
  }

  async proofreadLrcWithReference({
    lrcText,
    track,
    referenceUrl = '',
    provider = 'gemini',
    geminiApiKey = '',
    groqApiKey = ''
  }) {
    const parsed = parseLrc(lrcText).filter(l => l && String(l.text || '').trim().length > 0);
    if (parsed.length === 0) {
      throw new Error('Chưa có dòng LRC hợp lệ để soát chính tả.');
    }

    const { chosen, gemKey, gqKey } = this.resolveProvider({ provider, geminiApiKey, groqApiKey });

    let ref = await fetchReferenceLyrics({ track, referenceUrl });
    if (!ref && chosen === 'gemini' && !referenceUrl) {
      // Fallback: let Gemini Google Search Grounding fetch canonical lyrics
      try {
        const searchPrompt = `Find the exact official complete lyrics in the original language for the song "${track.title}" by "${track.artist}". Return ONLY the plain lyric lines cleanly.`;
        const searched = await callGeminiText({
          apiKey: gemKey,
          prompt: searchPrompt,
          useGoogleSearch: true,
          jsonOutput: false
        });
        if (searched && searched.split(/\r?\n/).length >= 4) {
          ref = { source: 'Google Search (Gemini)', text: searched.slice(0, 7000) };
        }
      } catch {
        // Continue with AI contextual spellcheck if search grounding unavailable
      }
    }

    // Batch into chunks of <= 45 lines so long rap/pop songs never suffer JSON line-count drift
    const CHUNK_SIZE = 45;
    const correctedTexts = parsed.map(l => l.text.trim());

    for (let start = 0; start < parsed.length; start += CHUNK_SIZE) {
      const slice = parsed.slice(start, start + CHUNK_SIZE);
      const indexedLines = slice.map((l, k) => `${start + k}: ${l.text.trim()}`).join('\n');
      const prompt = [
        `You are proofreading speech-to-text lyric lines ${start}..${start + slice.length - 1} of "${track.title}" by "${track.artist}".`,
        ref
          ? `Compare each numbered draft line carefully against the canonical reference lyrics from "${ref.source}". Fix every misheard word, homophone, missing/wrong Vietnamese diacritic, split/merged word, or English/rap typo.`
          : 'Fix EVERY misheard Vietnamese or English word, homophone, wrong tone/diacritic, nonsense phrase, and spelling error aggressively using musical context.',
        'CRITICAL RULES:',
        `- There are EXACTLY ${slice.length} lines below (indices ${start} to ${start + slice.length - 1}).`,
        `- Return a JSON object: {"items": [{"i": <index>, "text": "<corrected lyric line>"}, ...]} covering ALL ${slice.length} indices ${start}..${start + slice.length - 1}.`,
        '- Keep timestamps out of "text" and do NOT invent unrelated commentary.',
        '- Preserve valid producer tags if present, fix obvious speech-to-text mishearings (e.g. "Do you" -> "Ducci won\'t" only when clear).',
        '',
        ...(ref ? ['Canonical reference lyrics:', ref.text, ''] : []),
        'Draft lines to proofread:',
        indexedLines
      ].join('\n');

      let rawJsonOut = '';
      if (chosen === 'gemini') {
        rawJsonOut = await callGeminiText({
          apiKey: gemKey,
          prompt,
          useGoogleSearch: false,
          jsonOutput: true
        });
      } else {
        rawJsonOut = await callGroqTextJson({ apiKey: gqKey, prompt });
      }

      const cleanedJson = rawJsonOut
        .replace(/^```(?:json)?\s*\r?\n/i, '')
        .replace(/\r?\n```\s*$/i, '')
        .trim();

      let obj = null;
      try {
        obj = JSON.parse(cleanedJson);
      } catch {
        obj = null;
      }

      const items = Array.isArray(obj?.items) ? obj.items : null;
      const arr = Array.isArray(obj) ? obj : Array.isArray(obj?.lines) ? obj.lines : null;

      if (items && items.length > 0) {
        for (const it of items) {
          const idx = Number(it?.i);
          if (Number.isInteger(idx) && idx >= start && idx < start + slice.length) {
            const nextText = String(it?.text ?? '').replace(/[\r\n]+/g, ' ').trim();
            if (nextText) correctedTexts[idx] = nextText;
          }
        }
      } else if (arr && arr.length === slice.length) {
        for (let k = 0; k < slice.length; k++) {
          const nextText = String(arr[k] ?? '').replace(/[\r\n]+/g, ' ').trim();
          if (nextText) correctedTexts[start + k] = nextText;
        }
      } else if (arr && arr.length > 0 && parsed.length <= CHUNK_SIZE && ref) {
        throw new Error('AI trả về sai số dòng khi soát chính tả. Vui lòng thử lại.');
      }
    }

    let changedCount = 0;
    const finalLrc = parsed
      .map((orig, idx) => {
        const prev = orig.text.trim();
        const nextText = correctedTexts[idx] || prev;
        if (nextText !== prev) changedCount++;
        return `${formatLrcTimestamp(orig.time)} ${nextText}`;
      })
      .join('\n');

    return {
      lrcText: finalLrc,
      providerUsed: chosen,
      lineCount: parsed.length,
      changedCount,
      referenceSource: ref ? ref.source : 'AI tự soát ngữ cảnh'
    };
  }

  async generateSyncedLyrics({
    track,
    musicDir,
    rawText = '',
    referenceUrl = '',
    provider = 'gemini',
    geminiApiKey = '',
    groqApiKey = ''
  }) {
    if (!track || !track.file) {
      throw new Error('Không xác định được bài hát hiện tại.');
    }
    if (!musicDir) {
      throw new Error('Chưa xác định được thư mục chứa nhạc.');
    }

    const filePath = path.join(musicDir, track.file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Không tìm thấy file MP3: ${track.file}`);
    }

    const { chosen, gemKey, gqKey } = this.resolveProvider({ provider, geminiApiKey, groqApiKey });

    let lrcText = '';
    let whisperWords = [];
    let effectiveTimingProvider = chosen;

    // Hybrid acoustic alignment: Groq Whisper gives true waveform timestamps (zero beat/rap drift)
    // while Gemini excels at Vietnamese/rap phrase reflow, proofreading & lyrics search in Pass 2.
    if (chosen === 'gemini' && gqKey) {
      try {
        const st = await fs.promises.stat(filePath);
        if (st.size <= 24.5 * 1024 * 1024) {
          const gqRes = await generateWithGroqWhisper({ filePath, track, rawText, apiKey: gqKey });
          lrcText = gqRes.lrcText;
          whisperWords = gqRes.words || [];
          effectiveTimingProvider = gemKey ? 'groq+gemini' : 'groq';
        }
      } catch {
        lrcText = '';
      }
    }

    if (!lrcText) {
      if (chosen === 'groq') {
        const gqRes = await generateWithGroqWhisper({ filePath, track, rawText, apiKey: gqKey });
        lrcText = gqRes.lrcText;
        whisperWords = gqRes.words || [];
        effectiveTimingProvider = gemKey ? 'groq+gemini' : 'groq';
      } else {
        lrcText = await generateWithGemini({ filePath, track, rawText, apiKey: gemKey });
        effectiveTimingProvider = chosen;
      }
    }

    let referenceSource = null;

    // Pass 2: When AI transcribed from audio without user rawText:
    // - If we have Whisper word-level timestamps + an LLM key, let the LLM reflow broken phrases
    //   (no 1-word orphans / duplicated trailing words) AND proofread spelling while picking exact word timestamps.
    // - Otherwise fall back cleanly to 1-to-1 proofreading.
    if (!String(rawText || '').trim()) {
      const proofreadProvider = gemKey ? 'gemini' : 'groq';
      let didReflow = false;

      if (whisperWords.length >= 6) {
        try {
          const reflowed = await this.reflowWhisperLyricsWithTimestamps({
            words: whisperWords,
            draftLrc: lrcText,
            track,
            referenceUrl,
            provider: proofreadProvider,
            geminiApiKey: gemKey,
            groqApiKey: gqKey
          });
          if (reflowed && reflowed.lrcText) {
            lrcText = reflowed.lrcText;
            referenceSource = reflowed.referenceSource || null;
            didReflow = true;
          }
        } catch {
          didReflow = false;
        }
      }

      if (!didReflow) {
        try {
          const proofread = await this.proofreadLrcWithReference({
            lrcText,
            track,
            referenceUrl,
            provider: proofreadProvider,
            geminiApiKey: gemKey,
            groqApiKey: gqKey
          });
          if (proofread && proofread.lrcText) {
            lrcText = proofread.lrcText;
            referenceSource = proofread.referenceSource || null;
          }
        } catch {
          // Keep exact Pass 1 timestamped draft if optional reference lookup fails
        }
      }
    }

    const lineCount = parseLrc(lrcText).filter(l => l.text && l.text.trim()).length;
    return {
      lrcText,
      providerUsed: effectiveTimingProvider,
      lineCount,
      referenceSource
    };
  }

  async reflowWhisperLyricsWithTimestamps({
    words,
    draftLrc,
    track,
    referenceUrl = '',
    provider = 'gemini',
    geminiApiKey = '',
    groqApiKey = ''
  }) {
    const validWords = Array.isArray(words)
      ? words
          .map(w => ({
            t: Math.max(0, Number(w.start) || 0),
            text: String(w.word || w.text || '').trim()
          }))
          .filter(w => w.text.length > 0)
      : [];
    if (validWords.length < 6) return null;

    const { chosen, gemKey, gqKey } = this.resolveProvider({ provider, geminiApiKey, groqApiKey });

    let ref = await fetchReferenceLyrics({ track, referenceUrl }).catch(() => null);
    if (!ref && chosen === 'gemini' && !referenceUrl) {
      try {
        const searchPrompt = `Find the exact official complete lyrics in the original language for the song "${track.title}" by "${track.artist}". Return ONLY the plain lyric lines cleanly.`;
        const searched = await callGeminiText({
          apiKey: gemKey,
          prompt: searchPrompt,
          useGoogleSearch: true,
          jsonOutput: false
        });
        if (searched && searched.split(/\r?\n/).length >= 4) {
          ref = { source: 'Google Search (Gemini)', text: searched.slice(0, 7000) };
        }
      } catch {
        // Continue cleanly without external reference
      }
    }

    const maxDur = Number(track.duration) > 0 ? Number(track.duration) + 1.5 : Infinity;
    const timedTokenStream = validWords
      .slice(0, 600)
      .map(w => `[${w.t.toFixed(2)}]${w.text}`)
      .join(' ');

    const prompt = [
      `You are formatting and proofreading timed speech-to-text words into clean musical .LRC lyric lines for "${track.title}" by "${track.artist}".`,
      ref
        ? `Compare against canonical reference lyrics from "${ref.source}" to fix misheard homophones, slang, English/Vietnamese spelling, and diacritics.`
        : 'Fix obvious speech-to-text homophones, spelling, English/Vietnamese mixed rap/singing words, and diacritics cleanly.',
      'CRITICAL FORMATTING RULES:',
      '- Group the timed words into natural, complete musical phrases/bars (1 sung line per entry).',
      '- Merge broken single-word or short fragments (NEVER leave an orphan 1-2 word tail like "đời", "xa", "cho xem", "để" alone on its own line).',
      '- Split run-on bars cleanly between distinct musical phrases (e.g., separate a verse ending from a chorus start like "Bae you know").',
      '- Remove duplicated overlap artifacts repeated consecutively at segment seams.',
      '- Return a JSON object: {"lines": [{"t": <start_seconds_number>, "text": "<clean lyric line>"}, ...]}.',
      '- Each "t" MUST be taken from the timestamp [sec] of that phrase\'s FIRST word in the timed word list (keep "t" strictly non-decreasing and within song duration).',
      '',
      ...(ref ? ['Canonical reference lyrics:', ref.text, ''] : []),
      'Current line draft (for context):',
      String(draftLrc || '').slice(0, 3500),
      '',
      'Timed word stream ([seconds]word):',
      timedTokenStream
    ].join('\n');

    let rawJsonOut = '';
    if (chosen === 'gemini') {
      rawJsonOut = await callGeminiText({
        apiKey: gemKey,
        prompt,
        useGoogleSearch: false,
        jsonOutput: true
      });
    } else {
      rawJsonOut = await callGroqTextJson({ apiKey: gqKey, prompt });
    }

    const cleanedJson = rawJsonOut
      .replace(/^```(?:json)?\s*\r?\n/i, '')
      .replace(/\r?\n```\s*$/i, '')
      .trim();

    let obj = null;
    try {
      obj = JSON.parse(cleanedJson);
    } catch {
      return null;
    }

    const rawLines = Array.isArray(obj) ? obj : obj?.lines;
    if (!Array.isArray(rawLines) || rawLines.length < 2) return null;

    const outLines = [];
    let lastT = -1;
    for (const item of rawLines) {
      if (!item || typeof item !== 'object') continue;
      const tNum = Number(item.t);
      const text = String(item.text || '').replace(/[\r\n]+/g, ' ').trim();
      if (!Number.isFinite(tNum) || tNum < 0 || tNum > maxDur || !text || isHallucinationSegment(text)) {
        continue;
      }
      const safeT = Math.min(maxDur, lastT >= 0 && tNum <= lastT ? lastT + 0.35 : tNum);
      lastT = safeT;
      outLines.push(`${formatLrcTimestamp(safeT)} ${text}`);
    }

    if (outLines.length < 2) return null;
    return {
      lrcText: outLines.join('\n'),
      referenceSource: ref ? ref.source : 'AI tinh chỉnh ngắt câu'
    };
  }
}

module.exports = { AiLyricsService };
