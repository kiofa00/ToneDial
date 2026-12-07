export interface TrackPalette {
  primary: string;
  secondary: string;
  accent: string;
}

export const DEFAULT_PALETTE: TrackPalette = {
  primary: 'rgb(245, 158, 11)',
  secondary: 'rgb(225, 29, 72)',
  accent: 'rgb(14, 165, 233)'
};

export function withAlpha(color: string, alpha: number): string {
  const rgbMatch = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  const hexMatch = color.match(/^#([0-9a-f]{6})$/i);
  if (hexMatch) {
    const n = parseInt(hexMatch[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

export function normalizeVi(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const GENRE_META: Record<
  string,
  { label: string; subtitle: string; gradient: string; glow: string; accent: string }
> = {
  VIE: {
    label: 'V-Pop / Việt',
    subtitle: 'Nhạc Việt & Rap Việt',
    gradient: 'from-rose-500 via-pink-600 to-orange-500',
    glow: 'rgba(244, 63, 94, 0.35)',
    accent: '#f43f5e'
  },
  ENG: {
    label: 'US-UK / English',
    subtitle: 'Pop, R&B & Indie Quốc tế',
    gradient: 'from-violet-600 via-purple-600 to-indigo-500',
    glow: 'rgba(139, 92, 246, 0.38)',
    accent: '#8b5cf6'
  },
  JAPAN: {
    label: 'J-Pop / Anime',
    subtitle: 'Nhạc Nhật & OST',
    gradient: 'from-pink-500 via-fuchsia-600 to-purple-700',
    glow: 'rgba(236, 72, 153, 0.35)',
    accent: '#ec4899'
  },
  KOREA: {
    label: 'K-Pop / Hàn',
    subtitle: 'K-Pop, Ballad & K-OST',
    gradient: 'from-sky-400 via-blue-600 to-indigo-600',
    glow: 'rgba(14, 165, 233, 0.35)',
    accent: '#0ea5e9'
  },
  CHINA: {
    label: 'C-Pop / Trung',
    subtitle: 'Hoa Ngữ & Cổ Phong',
    gradient: 'from-amber-400 via-orange-500 to-red-600',
    glow: 'rgba(245, 158, 11, 0.35)',
    accent: '#f59e0b'
  },
  CHILL: {
    label: 'Chill / Mood',
    subtitle: 'Thư giãn & Đêm muộn',
    gradient: 'from-emerald-400 via-teal-500 to-cyan-600',
    glow: 'rgba(16, 185, 129, 0.35)',
    accent: '#10b981'
  },
  LOFI: {
    label: 'Lo-Fi Beats',
    subtitle: 'Tập trung & Nhẹ nhàng',
    gradient: 'from-indigo-500 via-blue-600 to-cyan-500',
    glow: 'rgba(99, 102, 241, 0.35)',
    accent: '#6366f1'
  },
  SPAIN: {
    label: 'Latin / Spanish',
    subtitle: 'Sôi động & Latin',
    gradient: 'from-orange-500 via-amber-500 to-rose-500',
    glow: 'rgba(249, 115, 22, 0.35)',
    accent: '#f97316'
  },
  FRENCH: {
    label: 'French',
    subtitle: 'Chanson & Pháp',
    gradient: 'from-blue-500 via-indigo-600 to-violet-600',
    glow: 'rgba(59, 130, 246, 0.35)',
    accent: '#3b82f6'
  },
  RUSSIA: {
    label: 'Russian',
    subtitle: 'Nhạc Nga hiện đại',
    gradient: 'from-cyan-500 via-sky-600 to-slate-700',
    glow: 'rgba(6, 182, 212, 0.35)',
    accent: '#06b6d4'
  },
  THAI: {
    label: 'T-Pop / Thái',
    subtitle: 'Nhạc Thái ngọt ngào',
    gradient: 'from-lime-400 via-emerald-500 to-teal-600',
    glow: 'rgba(132, 204, 22, 0.35)',
    accent: '#84cc16'
  },
  LOL: {
    label: 'Gaming / Arcane',
    subtitle: 'Soundtrack & Epic',
    gradient: 'from-purple-600 via-fuchsia-600 to-cyan-500',
    glow: 'rgba(168, 85, 247, 0.38)',
    accent: '#a855f7'
  }
};

const PALETTES: TrackPalette[] = [
  { primary: 'rgb(139, 92, 246)', secondary: 'rgb(217, 70, 239)', accent: 'rgb(56, 189, 248)' },
  { primary: 'rgb(244, 63, 94)', secondary: 'rgb(249, 115, 22)', accent: 'rgb(236, 72, 153)' },
  { primary: 'rgb(16, 185, 129)', secondary: 'rgb(6, 182, 212)', accent: 'rgb(99, 102, 241)' },
  { primary: 'rgb(236, 72, 153)', secondary: 'rgb(124, 58, 237)', accent: 'rgb(34, 211, 238)' },
  { primary: 'rgb(59, 130, 246)', secondary: 'rgb(6, 182, 212)', accent: 'rgb(168, 85, 247)' },
  { primary: 'rgb(245, 158, 11)', secondary: 'rgb(239, 68, 68)', accent: 'rgb(244, 63, 94)' },
  { primary: 'rgb(99, 102, 241)', secondary: 'rgb(236, 72, 153)', accent: 'rgb(45, 212, 191)' }
];

const GENRE_PALETTE_MAP: Record<string, TrackPalette> = {
  VIE: { primary: 'rgb(244, 63, 94)', secondary: 'rgb(249, 115, 22)', accent: 'rgb(217, 70, 239)' },
  ENG: { primary: 'rgb(139, 92, 246)', secondary: 'rgb(99, 102, 241)', accent: 'rgb(34, 211, 238)' },
  JAPAN: { primary: 'rgb(236, 72, 153)', secondary: 'rgb(168, 85, 247)', accent: 'rgb(56, 189, 248)' },
  KOREA: { primary: 'rgb(56, 189, 248)', secondary: 'rgb(59, 130, 246)', accent: 'rgb(167, 139, 250)' },
  CHINA: { primary: 'rgb(245, 158, 11)', secondary: 'rgb(239, 68, 68)', accent: 'rgb(251, 146, 60)' },
  CHILL: { primary: 'rgb(16, 185, 129)', secondary: 'rgb(20, 184, 166)', accent: 'rgb(56, 189, 248)' },
  LOFI: { primary: 'rgb(99, 102, 241)', secondary: 'rgb(59, 130, 246)', accent: 'rgb(45, 212, 191)' },
  SPAIN: { primary: 'rgb(249, 115, 22)', secondary: 'rgb(234, 179, 8)', accent: 'rgb(244, 63, 94)' },
  LOL: { primary: 'rgb(168, 85, 247)', secondary: 'rgb(217, 70, 239)', accent: 'rgb(6, 182, 212)' }
};

export function getTrackGradient(seed: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % PALETTES.length;
  return [PALETTES[idx].primary, PALETTES[idx].secondary];
}

export function getFallbackPalette(seed: string, genre?: string): TrackPalette {
  const g = String(genre || '').toUpperCase();
  if (GENRE_PALETTE_MAP[g]) return GENRE_PALETTE_MAP[g];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return PALETTES[Math.abs(hash) % PALETTES.length];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgbString(h: number, s: number, l: number): string {
  const sat = Math.min(0.92, Math.max(0.48, s * 1.18));
  const lig = Math.min(0.68, Math.max(0.38, l));
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const r = Math.round(hue2rgb(p, q, h + 1 / 3) * 255);
  const g = Math.round(hue2rgb(p, q, h) * 255);
  const b = Math.round(hue2rgb(p, q, h - 1 / 3) * 255);
  return `rgb(${r}, ${g}, ${b})`;
}

export async function extractDominantPalette(imageUrl: string): Promise<TrackPalette | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 32;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        // 12 hue buckets (each 30 deg)
        const buckets = Array.from({ length: 12 }, () => ({
          weight: 0,
          hSum: 0,
          sSum: 0,
          lSum: 0,
          count: 0
        }));

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const [h, s, l] = rgbToHsl(r, g, b);
          if (l < 0.1 || l > 0.9) continue;
          const bucketIdx = Math.min(11, Math.floor(h * 12));
          const weight = 0.25 + s * 2.2;
          const bkt = buckets[bucketIdx];
          bkt.weight += weight;
          bkt.hSum += h * weight;
          bkt.sSum += s * weight;
          bkt.lSum += l * weight;
          bkt.count++;
        }

        const active = buckets
          .map((b, idx) => ({ ...b, idx }))
          .filter(b => b.count > 0 && b.weight > 0)
          .sort((a, b) => b.weight - a.weight);

        if (active.length === 0) {
          resolve(null);
          return;
        }

        const pick1 = active[0];
        const h1 = pick1.hSum / pick1.weight;
        const s1 = pick1.sSum / pick1.weight;
        const l1 = pick1.lSum / pick1.weight;

        // Pick secondary at least 2 hue buckets away for vibrant gradient contrast
        const pick2 =
          active.find(b => Math.min(Math.abs(b.idx - pick1.idx), 12 - Math.abs(b.idx - pick1.idx)) >= 2) ||
          active[1];
        const h2 = pick2 ? pick2.hSum / pick2.weight : (h1 + 0.14) % 1;
        const s2 = pick2 ? pick2.sSum / pick2.weight : s1;
        const l2 = pick2 ? pick2.lSum / pick2.weight : l1;

        const pick3 =
          active.find(
            b =>
              b.idx !== pick1.idx &&
              (!pick2 || b.idx !== pick2.idx) &&
              Math.min(Math.abs(b.idx - pick1.idx), 12 - Math.abs(b.idx - pick1.idx)) >= 3
          ) || active[2];
        const h3 = pick3 ? pick3.hSum / pick3.weight : (h1 + 0.55) % 1;
        const s3 = pick3 ? pick3.sSum / pick3.weight : Math.max(s1, 0.65);
        const l3 = pick3 ? pick3.lSum / pick3.weight : 0.56;

        resolve({
          primary: hslToRgbString(h1, s1, l1),
          secondary: hslToRgbString(h2, s2, l2),
          accent: hslToRgbString(h3, s3, l3)
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}
