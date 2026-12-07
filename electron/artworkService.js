const fs = require('fs');
const path = require('path');
const { getPortableDataDir, ensureDir, trackHash } = require('./paths');

function mapGenreToCountry(genre) {
  const g = String(genre || '').toUpperCase();
  if (g === 'VIE') return 'VN';
  if (g === 'JAPAN') return 'JP';
  if (g === 'KOREA') return 'KR';
  if (g === 'CHINA') return 'TW';
  return 'US';
}

function normStr(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanTitle(title) {
  return String(title || '')
    .replace(/\((?:speed\s*up|sped\s*up|slowed(?:\s*\+\s*reverb)?|remix|live|cover|acoustic|male\s*ver\.?|female\s*ver\.?|japanese\s*ver\.?|korean\s*ver\.?|eng\s*ver\.?|audio|official.*?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .trim();
}

function similarity(a, b) {
  const ta = new Set(normStr(a).split(' ').filter(Boolean));
  const tb = new Set(normStr(b).split(' ').filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let hits = 0;
  for (const t of ta) {
    if (tb.has(t)) hits++;
  }
  return hits / Math.max(ta.size, tb.size);
}

async function fetchJson(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ToneDial/1.0' },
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

async function downloadBuffer(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    const buf = Buffer.from(arr);
    if (buf.length < 1024) return null;
    return buf;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

class ArtworkService {
  constructor(mediaServer) {
    this.mediaServer = mediaServer;
    this.coversDir = path.join(getPortableDataDir(), 'covers');
    this.notFound = new Set();
    this.inFlight = new Map();
    this.activeCount = 0;
    this.queue = [];
  }

  getCachedCoverUrl(trackFile) {
    const hash = trackHash(trackFile);
    const coverPath = path.join(this.coversDir, `${hash}.jpg`);
    if (fs.existsSync(coverPath)) {
      return this.mediaServer.getCoverUrl(hash);
    }
    return null;
  }

  getCoverUrl(track) {
    if (!track || !track.file) return Promise.resolve(null);
    const hash = trackHash(track.file);
    const coverPath = path.join(this.coversDir, `${hash}.jpg`);
    if (fs.existsSync(coverPath)) {
      return Promise.resolve(this.mediaServer.getCoverUrl(hash));
    }
    if (this.notFound.has(hash)) {
      return Promise.resolve(null);
    }
    if (this.inFlight.has(hash)) {
      return this.inFlight.get(hash);
    }

    const promise = new Promise(resolve => {
      this.queue.push({ track, hash, coverPath, resolve });
      this.pumpQueue();
    });
    this.inFlight.set(hash, promise);
    return promise;
  }

  pumpQueue() {
    while (this.activeCount < 3 && this.queue.length > 0) {
      const job = this.queue.shift();
      this.activeCount++;
      this.fetchAndCacheCover(job.track, job.hash, job.coverPath)
        .then(url => {
          this.inFlight.delete(job.hash);
          job.resolve(url);
        })
        .catch(() => {
          this.inFlight.delete(job.hash);
          job.resolve(null);
        })
        .finally(() => {
          this.activeCount--;
          this.pumpQueue();
        });
    }
  }

  async fetchAndCacheCover(track, hash, coverPath) {
    const title = cleanTitle(track.title);
    const artist =
      track.artist && !/^(various artists|unknown artist|unknown)$/i.test(track.artist)
        ? track.artist
        : '';
    const query = artist ? `${artist} ${title}` : title;
    const country = mapGenreToCountry(track.genre);

    let imageUrl = null;

    // 1. Try iTunes Search API
    const itunesUrl = `https://itunes.apple.com/search?media=music&entity=song&limit=5&country=${country}&term=${encodeURIComponent(query)}`;
    const itunesData = await fetchJson(itunesUrl);
    if (itunesData && Array.isArray(itunesData.results) && itunesData.results.length > 0) {
      let best = null;
      let bestScore = -1;
      for (const r of itunesData.results) {
        const s =
          similarity(title, r.trackName) * 0.65 +
          (artist ? similarity(artist, r.artistName) * 0.35 : 0.2);
        if (s > bestScore) {
          bestScore = s;
          best = r;
        }
      }
      if (best && bestScore >= 0.38 && best.artworkUrl100) {
        imageUrl = best.artworkUrl100.replace(/100x100bb/i, '600x600bb');
      }
    }

    // 2. Fallback to Deezer API
    if (!imageUrl) {
      const deezerUrl = `https://api.deezer.com/search?limit=5&q=${encodeURIComponent(query)}`;
      const deezerData = await fetchJson(deezerUrl);
      if (deezerData && Array.isArray(deezerData.data) && deezerData.data.length > 0) {
        let best = null;
        let bestScore = -1;
        for (const r of deezerData.data) {
          const s =
            similarity(title, r.title) * 0.65 +
            (artist ? similarity(artist, r.artist && r.artist.name) * 0.35 : 0.2);
          if (s > bestScore) {
            bestScore = s;
            best = r;
          }
        }
        if (best && bestScore >= 0.32 && best.album) {
          imageUrl = best.album.cover_xl || best.album.cover_big || best.album.cover_medium;
        }
      }
    }

    if (!imageUrl) {
      this.notFound.add(hash);
      return null;
    }

    const buf = await downloadBuffer(imageUrl);
    if (!buf) {
      this.notFound.add(hash);
      return null;
    }

    ensureDir(this.coversDir);
    const tmpPath = `${coverPath}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmpPath, buf);
    try {
      await fs.promises.rename(tmpPath, coverPath);
    } catch {
      await fs.promises.copyFile(tmpPath, coverPath);
      await fs.promises.unlink(tmpPath).catch(() => {});
    }

    return `${this.mediaServer.getCoverUrl(hash)}&v=${Date.now()}`;
  }

  async clearCoverCache(trackFile) {
    if (!trackFile) return;
    const hash = trackHash(trackFile);
    this.notFound.delete(hash);
    const coverPath = path.join(this.coversDir, `${hash}.jpg`);
    try {
      if (fs.existsSync(coverPath)) {
        await fs.promises.unlink(coverPath);
      }
    } catch {
      // ignore
    }
  }

  async saveCustomCover(trackFile, dataUrl) {
    if (!trackFile || !dataUrl || typeof dataUrl !== 'string') return null;
    const match = dataUrl.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/);
    const base64 = match ? match[1] : dataUrl;
    const buf = Buffer.from(base64, 'base64');
    if (buf.length < 128) {
      throw new Error('Ảnh bìa không hợp lệ hoặc quá nhỏ.');
    }

    const hash = trackHash(trackFile);
    this.notFound.delete(hash);
    const coverPath = path.join(this.coversDir, `${hash}.jpg`);
    ensureDir(this.coversDir);
    const tmpPath = `${coverPath}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmpPath, buf);
    try {
      await fs.promises.rename(tmpPath, coverPath);
    } catch {
      await fs.promises.copyFile(tmpPath, coverPath);
      await fs.promises.unlink(tmpPath).catch(() => {});
    }
    return `${this.mediaServer.getCoverUrl(hash)}&v=${Date.now()}`;
  }

  getCachedCount() {
    try {
      if (!fs.existsSync(this.coversDir)) return 0;
      return fs.readdirSync(this.coversDir).filter(f => f.endsWith('.jpg')).length;
    } catch {
      return 0;
    }
  }

  async getCachedCountAsync() {
    try {
      const entries = await fs.promises.readdir(this.coversDir);
      let count = 0;
      for (const f of entries) {
        if (f.endsWith('.jpg')) count++;
      }
      return count;
    } catch {
      return 0;
    }
  }
}

module.exports = { ArtworkService };
