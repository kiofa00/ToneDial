import { LyricLine, LyricWord } from '../types';

const CJK_OR_KANA_RE = /[\u3040-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]/;

function tokenizeLineForKaraoke(text: string): string[] {
  if (!text) return [];
  const tokens: string[] = [];
  // Split into space-preserving words OR individual CJK/Kana characters
  const re = /([\u3040-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]\s*|[^\s\u3040-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]+\s*|\s+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match[0]) tokens.push(match[0]);
  }
  return tokens.length > 0 ? tokens : [text];
}

function tokenWeight(token: string): number {
  const core = token.trim();
  if (!core) return 0.25;
  const base = CJK_OR_KANA_RE.test(core) ? 1.45 : Math.max(1, core.length * 0.65);
  const pause = /[,.;:!?、。！？]/.test(core) ? 0.6 : 0;
  return base + pause;
}

export function getLineWords(line: LyricLine, nextLineTime?: number): LyricWord[] {
  if (line.words && line.words.length > 0) {
    return line.words;
  }

  const text = line.text || '♪';
  const tokens = tokenizeLineForKaraoke(text);
  const weights = tokens.map(tokenWeight);
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;

  const rawEnd =
    line.endTime && line.endTime > line.time
      ? line.endTime
      : nextLineTime && nextLineTime > line.time
        ? nextLineTime
        : line.time + 4.5;
  const rawSpan = Math.max(0.6, rawEnd - line.time);

  // Cap active singing window so long instrumental gaps don't crawl across the line
  const singingSpan = Math.max(0.75, Math.min(rawSpan * 0.92, totalWeight * 0.22 + 1.05));

  const words: LyricWord[] = [];
  let cursor = line.time;
  for (let i = 0; i < tokens.length; i++) {
    const dur = (weights[i] / totalWeight) * singingSpan;
    const start = cursor;
    const end = cursor + Math.max(0.06, dur);
    words.push({ start, end, text: tokens[i] });
    cursor = end;
  }
  return words;
}
