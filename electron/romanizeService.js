const fs = require('fs');
const path = require('path');
const { pinyin } = require('pinyin-pro');

const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/;
const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/;
const CJK_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const CYRILLIC_RE = /[\u0400-\u04FF]/;

// ===================================================================
// 1. KOREAN REVISED ROMANIZATION (with liaison & nasal/liquid assimilation)
// ===================================================================
const CHOSEONG = [
  'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's',
  'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'
];

const JUNGSEONG = [
  'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa',
  'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'
];

const JONGSEONG = [
  '', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k',
  'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't',
  't', 'ng', 't', 't', 'k', 't', 'p', 'h'
];

// When next syllable starts with silent ㅇ (initialIdx === 11), shift jongseong forward
const LIAISON_SINGLE = {
  1: 'g', 2: 'kk', 4: 'n', 7: 'd', 8: 'r', 16: 'm', 17: 'b',
  19: 's', 20: 'ss', 21: 'ng', 22: 'j', 23: 'ch', 24: 'k',
  25: 't', 26: 'p', 27: ''
};

// Complex batchim split across liaison: [coda kept, onset carried]
const LIAISON_DOUBLE = {
  3: ['k', 's'], 5: ['n', 'j'], 6: ['n', 'h'], 9: ['l', 'g'],
  10: ['l', 'm'], 11: ['l', 'b'], 12: ['l', 's'], 13: ['l', 't'],
  14: ['l', 'p'], 15: ['l', 'h'], 18: ['p', 's']
};

const NASAL_CODA_MAP = { k: 'ng', t: 'n', p: 'm' };

function isHangulSyllable(ch) {
  const code = ch.charCodeAt(0);
  return code >= 0xac00 && code <= 0xd7a3;
}

function decomposeHangul(ch) {
  const offset = ch.charCodeAt(0) - 0xac00;
  const jong = offset % 28;
  const jung = ((offset - jong) / 28) % 21;
  const cho = Math.floor(offset / 28 / 21);
  return { cho, jung, jong };
}

function romanizeKoreanWord(word) {
  const chars = [...word];
  const syl = chars.map(ch => (isHangulSyllable(ch) ? decomposeHangul(ch) : null));
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const cur = syl[i];
    if (!cur) {
      out += chars[i];
      continue;
    }

    let onset = CHOSEONG[cur.cho];
    const vowel = JUNGSEONG[cur.jung];
    let coda = JONGSEONG[cur.jong];

    const prev = i > 0 ? syl[i - 1] : null;
    const next = i + 1 < chars.length ? syl[i + 1] : null;

    // Check liaison from previous syllable
    if (prev && prev.jong !== 0) {
      if (cur.cho === 11) {
        if (prev.jong === 7 && cur.jung === 20) {
          onset = 'j'; // ㄷ + 이 -> 지
        } else if (prev.jong === 25 && cur.jung === 20) {
          onset = 'ch'; // ㅌ + 이 -> 치
        } else if (LIAISON_DOUBLE[prev.jong]) {
          onset = LIAISON_DOUBLE[prev.jong][1];
        } else if (LIAISON_SINGLE[prev.jong] !== undefined && prev.jong !== 21) {
          onset = LIAISON_SINGLE[prev.jong];
        }
      } else if (prev.jong === 8 && cur.cho === 5) {
        // ㄹ + ㄹ -> ll
        onset = 'l';
      } else if (prev.jong === 4 && cur.cho === 5) {
        // ㄴ + ㄹ -> ll
        onset = 'l';
      } else if (prev.jong === 8 && cur.cho === 2) {
        // ㄹ + ㄴ -> ll
        onset = 'l';
      }
    }

    // Adjust coda if next syllable absorbs or assimilates it
    if (next && cur.jong !== 0) {
      if (next.cho === 11) {
        if (LIAISON_DOUBLE[cur.jong]) {
          coda = LIAISON_DOUBLE[cur.jong][0];
        } else if (cur.jong !== 21) {
          coda = '';
        }
      } else if (next.cho === 2 || next.cho === 6) {
        // Nasal assimilation before ㄴ/ㅁ
        const baseCoda = JONGSEONG[cur.jong];
        if (NASAL_CODA_MAP[baseCoda]) {
          coda = NASAL_CODA_MAP[baseCoda];
        } else if (cur.jong === 8 && next.cho === 2) {
          coda = 'l';
        }
      } else if (cur.jong === 4 && next.cho === 5) {
        coda = 'l';
      }
    }

    // Word-initial ㄹ sounds closer to 'r', final is 'l'
    if (cur.cho === 5 && (!prev || prev.jong === 0) && onset === 'r') {
      onset = 'r';
    }

    out += onset + vowel + coda;
  }

  return out;
}

function romanizeKoreanLine(line) {
  return line.replace(/[\uAC00-\uD7A3]+/g, word => romanizeKoreanWord(word));
}

// ===================================================================
// 2. CHINESE PINYIN (No tone marks)
// ===================================================================
function romanizeChineseLine(line) {
  const raw = pinyin(line, {
    toneType: 'none',
    nonZh: 'consecutive',
    v: true
  });
  return raw
    .replace(/\s+([,.;:!?'"\)\]])/g, '$1')
    .replace(/([(\['"])\s+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// ===================================================================
// 3. JAPANESE KANJI + KANA -> HEPBURN ROMAJI (Kuromoji lazy-loaded)
// ===================================================================
const KANA_DIGRAPHS = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ヴぁ: 'va', ヴぃ: 'vi', ヴぇ: 've', ヴぉ: 'vo',
  しぇ: 'she', ちぇ: 'che', じぇ: 'je', つぁ: 'tsa'
};

const KANA_MONOGRAPHS = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa', ヴ: 'vu'
};

function katakanaToHiragana(str) {
  return String(str || '').replace(/[\u30A1-\u30F6]/g, ch =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

function kanaToRomaji(input) {
  const hira = katakanaToHiragana(input);
  let res = '';
  let doubleNext = false;

  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    if (ch === 'っ') {
      doubleNext = true;
      continue;
    }
    if (ch === 'ー') {
      const lastVowel = res.match(/[aeiou]$/);
      if (lastVowel) res += lastVowel[0];
      continue;
    }

    const pair = i + 1 < hira.length ? hira.slice(i, i + 2) : '';
    let syl = null;
    if (pair && KANA_DIGRAPHS[pair]) {
      syl = KANA_DIGRAPHS[pair];
      i++;
    } else if (KANA_MONOGRAPHS[ch]) {
      syl = KANA_MONOGRAPHS[ch];
    }

    if (syl !== null) {
      if (doubleNext) {
        if (syl.startsWith('ch')) res += 't';
        else if (/^[a-z]/.test(syl) && !/^[aeiou]/.test(syl)) res += syl[0];
        doubleNext = false;
      }
      res += syl;
    } else {
      doubleNext = false;
      res += ch;
    }
  }
  return res;
}

let kuromojiPromise = null;

function resolveKuromojiDictDir() {
  const pkgPath = require.resolve('kuromoji/package.json');
  const dictPath = path.join(path.dirname(pkgPath), 'dict');
  if (dictPath.includes('app.asar') && !dictPath.includes('app.asar.unpacked')) {
    const unpacked = dictPath.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
  }
  return dictPath;
}

function getKuromojiTokenizer() {
  if (!kuromojiPromise) {
    kuromojiPromise = new Promise((resolve, reject) => {
      try {
        const kuromoji = require('kuromoji');
        const dicPath = resolveKuromojiDictDir();
        kuromoji.builder({ dicPath }).build((err, tokenizer) => {
          if (err) {
            kuromojiPromise = null;
            reject(err);
          } else {
            resolve(tokenizer);
          }
        });
      } catch (err) {
        kuromojiPromise = null;
        reject(err);
      }
    });
  }
  return kuromojiPromise;
}

async function romanizeJapaneseLine(line) {
  try {
    const tokenizer = await getKuromojiTokenizer();
    const tokens = tokenizer.tokenize(line);
    const parts = [];

    for (const tok of tokens) {
      const surface = tok.surface_form || '';
      if (!surface.trim()) continue;

      // Keep pure punctuation / ASCII attached naturally
      if (/^[\s\p{P}\p{S}]+$/u.test(surface)) {
        parts.push(surface);
        continue;
      }

      if (tok.pos === '助詞') {
        if (surface === 'は') {
          parts.push('wa');
          continue;
        }
        if (surface === 'へ') {
          parts.push('e');
          continue;
        }
        if (surface === 'を') {
          parts.push('o');
          continue;
        }
      }

      const reading = tok.reading && tok.reading !== '*' ? tok.reading : surface;
      if (KANA_RE.test(reading)) {
        parts.push(kanaToRomaji(reading));
      } else if (CJK_RE.test(surface)) {
        // Rare unknown kanji fallback
        parts.push(romanizeChineseLine(surface));
      } else {
        parts.push(surface);
      }
    }

    return parts
      .join(' ')
      .replace(/\s+([,.;:!?'"\)\]])/g, '$1')
      .replace(/([(\['"])\s+/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();
  } catch {
    return KANA_RE.test(line) ? kanaToRomaji(line) : '';
  }
}

// ===================================================================
// 4. RUSSIAN CYRILLIC -> LATIN
// ===================================================================
const CYRILLIC_MAP = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'ye', ё: 'yo', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
};

function romanizeCyrillicLine(line) {
  let out = '';
  for (const ch of line) {
    const lower = ch.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(CYRILLIC_MAP, lower)) {
      const mapped = CYRILLIC_MAP[lower];
      if (!mapped) continue;
      out += ch !== lower ? mapped[0].toUpperCase() + mapped.slice(1) : mapped;
    } else {
      out += ch;
    }
  }
  return out.trim();
}

// ===================================================================
// 5. UNIFIED LINE & PAYLOAD ENRICHER
// ===================================================================
async function romanizeLine(text, { isJapaneseSong = false } = {}) {
  const line = String(text || '').trim();
  if (!line) return '';

  const hasHangul = HANGUL_RE.test(line);
  const hasKana = KANA_RE.test(line);
  const hasCjk = CJK_RE.test(line);
  const hasCyrillic = CYRILLIC_RE.test(line);

  if (!hasHangul && !hasKana && !hasCjk && !hasCyrillic) {
    return '';
  }

  let result = line;
  if (hasHangul) {
    result = romanizeKoreanLine(result);
  }
  if (hasKana || (hasCjk && isJapaneseSong)) {
    result = await romanizeJapaneseLine(result);
  } else if (hasCjk) {
    result = romanizeChineseLine(result);
  }
  if (hasCyrillic) {
    result = romanizeCyrillicLine(result);
  }

  return result === line ? '' : result;
}

async function enrichLyricsPayload(payload, track = null) {
  if (!payload || payload.status !== 'found') {
    return payload;
  }

  const allText = [
    ...(Array.isArray(payload.lines) ? payload.lines.map(l => l.text || '') : []),
    payload.plainText || ''
  ].join('\n');

  const isJapaneseSong =
    String(track?.genre || '').toUpperCase() === 'JAPAN' || KANA_RE.test(allText);

  let hasRomanization = false;

  const enrichedLines = Array.isArray(payload.lines)
    ? await Promise.all(
        payload.lines.map(async l => {
          const rom = await romanizeLine(l.text, { isJapaneseSong });
          if (rom) hasRomanization = true;
          return rom ? { ...l, romanized: rom } : { ...l };
        })
      )
    : [];

  let plainLines;
  if (payload.plainText) {
    const rawPlain = String(payload.plainText).split(/\r?\n/);
    plainLines = await Promise.all(
      rawPlain.map(async text => {
        const rom = await romanizeLine(text, { isJapaneseSong });
        if (rom) hasRomanization = true;
        return rom ? { text, romanized: rom } : { text };
      })
    );
  }

  return {
    ...payload,
    lines: enrichedLines,
    plainLines,
    hasRomanization
  };
}

module.exports = {
  romanizeLine,
  enrichLyricsPayload
};
