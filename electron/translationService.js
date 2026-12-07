const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getPortableDataDir, trackHash, safeReadJson, atomicWriteJson } = require('./paths');

const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/;
const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/;
const CJK_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const CYRILLIC_RE = /[\u0400-\u04FF]/;
const VIET_CHARS_RE =
  /[ăâđêôơưĂÂĐÊÔƠƯáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

function computeLyricsFingerprint(payload) {
  const texts = Array.isArray(payload?.lines) && payload.lines.length > 0
    ? payload.lines.map(l => l.text || '')
    : String(payload?.plainText || '').split(/\r?\n/);
  return crypto.createHash('sha1').update(texts.join('\n')).digest('hex');
}

function detectSourceLang(track, payload) {
  const rawLines = Array.isArray(payload?.lines) && payload.lines.length > 0
    ? payload.lines.map(l => String(l.text || '').trim()).filter(Boolean)
    : String(payload?.plainText || '')
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean);

  if (rawLines.length === 0) return null;

  let vietLineCount = 0;
  const nonVietLines = [];
  for (const line of rawLines) {
    if (VIET_CHARS_RE.test(line)) vietLineCount++;
    else nonVietLines.push(line);
  }

  const g = String(track?.genre || '').toUpperCase();
  const foreignText = nonVietLines.join('\n');

  if (HANGUL_RE.test(foreignText)) return 'ko';
  if (KANA_RE.test(foreignText) || g === 'JAPAN') {
    return KANA_RE.test(foreignText) || CJK_RE.test(foreignText) ? 'ja' : 'auto';
  }
  if (CJK_RE.test(foreignText)) return 'zh-CN';
  if (CYRILLIC_RE.test(foreignText)) return 'ru';

  // Skip pure Vietnamese songs so UI doesn't echo Vietnamese under Vietnamese
  if (
    vietLineCount >= 2 &&
    (vietLineCount / rawLines.length >= 0.25 || g === 'VIE')
  ) {
    return 'vi';
  }
  if (g === 'VIE' && vietLineCount > 0) {
    return 'vi';
  }

  if (g === 'INDO' || g === 'INDONESIA') return 'id';
  if (g === 'THAI') return 'th';
  return 'auto';
}

function isTranslatableLine(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || trimmed === '♪') return false;
  // Never re-translate lines that already contain Vietnamese text (unless mixed with CJK/Kana/Hangul)
  if (
    VIET_CHARS_RE.test(trimmed) &&
    !CJK_RE.test(trimmed) &&
    !KANA_RE.test(trimmed) &&
    !HANGUL_RE.test(trimmed)
  ) {
    return false;
  }
  // Require at least one letter across scripts
  return /\p{L}/u.test(trimmed);
}

function normalizeForCompare(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

async function fetchGoogleTranslateText(text, sourceLang, attempt = 0) {
  const sl = sourceLang && sourceLang !== 'vi' ? sourceLang : 'auto';
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}` +
    `&tl=vi&dt=t&q=${encodeURIComponent(text)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: controller.signal
    });
    if (!res.ok) {
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        await new Promise(r => setTimeout(r, 450 * (attempt + 1)));
        return fetchGoogleTranslateText(text, sourceLang, attempt + 1);
      }
      return null;
    }
    const data = await res.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    return data[0].map(seg => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
  } catch {
    if (attempt < 1) {
      await new Promise(r => setTimeout(r, 350));
      return fetchGoogleTranslateText(text, sourceLang, attempt + 1);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function translateBatchWithFallback(lines, sourceLang) {
  if (lines.length === 0) return [];
  const joined = await fetchGoogleTranslateText(lines.join('\n'), sourceLang);
  if (joined) {
    const split = joined.split(/\r?\n/);
    if (split.length === lines.length) {
      return split.map(s => s.trim());
    }
  }

  // Halve large mismatched batches recursively instead of bursting 20 single requests at once
  if (lines.length > 3) {
    const mid = Math.ceil(lines.length / 2);
    const [left, right] = await Promise.all([
      translateBatchWithFallback(lines.slice(0, mid), sourceLang),
      translateBatchWithFallback(lines.slice(mid), sourceLang)
    ]);
    return [...left, ...right];
  }

  // Fallback per-line only for tiny remaining chunks (<= 3 lines)
  const out = new Array(lines.length).fill('');
  for (let i = 0; i < lines.length; i++) {
    const res = await fetchGoogleTranslateText(lines[i], sourceLang);
    out[i] = (res || '').trim();
  }
  return out;
}

class TranslationService {
  constructor() {
    this.translationsDir = path.join(getPortableDataDir(), 'translations');
    this.inFlight = new Map();
  }

  getCachePath(trackFile) {
    return path.join(this.translationsDir, `${trackHash(trackFile)}.json`);
  }

  applyTranslationMap(payload, translationMap, canTranslate) {
    let hasTranslation = false;

    const mapLine = origText => {
      const key = String(origText || '').trim();
      if (!key || !translationMap || !Object.prototype.hasOwnProperty.call(translationMap, key)) {
        return '';
      }
      const tr = String(translationMap[key] || '').trim();
      if (!tr || normalizeForCompare(tr) === normalizeForCompare(key)) {
        return '';
      }
      hasTranslation = true;
      return tr;
    };

    const nextLines = Array.isArray(payload.lines)
      ? payload.lines.map(l => {
          const translated = mapLine(l.text);
          return translated ? { ...l, translated } : { ...l };
        })
      : [];

    let nextPlainLines = payload.plainLines;
    if (Array.isArray(payload.plainLines)) {
      nextPlainLines = payload.plainLines.map(pl => {
        const translated = mapLine(pl.text);
        return translated ? { ...pl, translated } : { ...pl };
      });
    } else if (payload.plainText) {
      nextPlainLines = String(payload.plainText)
        .split(/\r?\n/)
        .map(text => {
          const translated = mapLine(text);
          return translated ? { text, translated } : { text };
        });
    }

    return {
      ...payload,
      lines: nextLines,
      plainLines: nextPlainLines,
      canTranslate,
      hasTranslation
    };
  }

  attachCachedTranslation(payload, track) {
    if (!payload || payload.status !== 'found') return payload;
    const sourceLang = detectSourceLang(track, payload);
    const canTranslate = Boolean(sourceLang && sourceLang !== 'vi');

    if (!canTranslate || !track?.file) {
      return { ...payload, canTranslate: false, hasTranslation: false };
    }

    const fingerprint = computeLyricsFingerprint(payload);
    const cached = safeReadJson(this.getCachePath(track.file), null);
    if (cached && cached.fingerprint === fingerprint && cached.map) {
      return this.applyTranslationMap(payload, cached.map, true);
    }

    return { ...payload, canTranslate: true, hasTranslation: false };
  }

  async translatePayload(track, payload) {
    if (!track?.file || !payload || payload.status !== 'found') {
      return payload;
    }

    const sourceLang = detectSourceLang(track, payload);
    if (!sourceLang || sourceLang === 'vi') {
      return { ...payload, canTranslate: false, hasTranslation: false };
    }

    const fingerprint = computeLyricsFingerprint(payload);
    const cachePath = this.getCachePath(track.file);
    const cached = safeReadJson(cachePath, null);
    if (cached && cached.fingerprint === fingerprint && cached.map) {
      return this.applyTranslationMap(payload, cached.map, true);
    }

    const inflightKey = `${track.file}::${fingerprint}`;
    if (this.inFlight.has(inflightKey)) {
      return this.inFlight.get(inflightKey);
    }

    const task = (async () => {
      const candidateLines = [
        ...(Array.isArray(payload.lines) ? payload.lines.map(l => l.text || '') : []),
        ...(Array.isArray(payload.plainLines)
          ? payload.plainLines.map(pl => pl.text || '')
          : payload.plainText
            ? String(payload.plainText).split(/\r?\n/)
            : [])
      ];

      const uniqueSet = new Set();
      for (const raw of candidateLines) {
        const key = String(raw || '').trim();
        if (isTranslatableLine(key)) uniqueSet.add(key);
      }

      const uniqueLines = Array.from(uniqueSet);
      if (uniqueLines.length === 0) {
        return { ...payload, canTranslate: false, hasTranslation: false };
      }

      const BATCH_SIZE = 20;
      const batches = [];
      for (let i = 0; i < uniqueLines.length; i += BATCH_SIZE) {
        batches.push(uniqueLines.slice(i, i + BATCH_SIZE));
      }

      const map = {};
      const PARALLEL = 3;
      for (let i = 0; i < batches.length; i += PARALLEL) {
        const group = batches.slice(i, i + PARALLEL);
        const translatedGroups = await Promise.all(
          group.map(b => translateBatchWithFallback(b, sourceLang))
        );
        for (let g = 0; g < group.length; g++) {
          const origBatch = group[g];
          const trBatch = translatedGroups[g];
          for (let k = 0; k < origBatch.length; k++) {
            const orig = origBatch[k];
            const tr = String(trBatch[k] || '').trim();
            if (tr && normalizeForCompare(tr) !== normalizeForCompare(orig)) {
              map[orig] = tr;
            }
          }
        }
      }

      if (Object.keys(map).length > 0) {
        await atomicWriteJson(cachePath, {
          fingerprint,
          sourceLang,
          updatedAt: Date.now(),
          map
        });
      }

      return this.applyTranslationMap(payload, map, true);
    })();

    this.inFlight.set(inflightKey, task);
    try {
      return await task;
    } finally {
      this.inFlight.delete(inflightKey);
    }
  }

  async clearCache(trackFile) {
    if (!trackFile) return;
    try {
      const cachePath = this.getCachePath(trackFile);
      if (fs.existsSync(cachePath)) {
        await fs.promises.unlink(cachePath);
      }
    } catch {
      // ignore
    }
  }
}

module.exports = { TranslationService };
