const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { getPortableDataDir, resolveFfmpegPath, safeReadJson, atomicWriteJson } = require('./paths');
const { parseMp3Header } = require('./id3Parser');

function writeMp3Id3Tags(filePath, { title, artist, genre }) {
  const ffmpeg = resolveFfmpegPath();
  const tmpOut = path.join(os.tmpdir(), `tonedial_tag_${process.pid}_${Date.now()}.mp3`);
  const args = [
    '-y',
    '-i',
    filePath,
    '-map',
    '0',
    '-c',
    'copy',
    '-id3v2_version',
    '3',
    '-metadata',
    `title=${title}`,
    '-metadata',
    `artist=${artist}`,
    '-metadata',
    `genre=${genre}`,
    tmpOut
  ];

  return new Promise((resolve, reject) => {
    execFile(ffmpeg, args, { windowsHide: true, timeout: 30000 }, async err => {
      if (err) {
        await fs.promises.unlink(tmpOut).catch(() => {});
        return reject(new Error(`Không thể ghi ID3 tag vào MP3 (${err.message}).`));
      }
      try {
        try {
          await fs.promises.copyFile(tmpOut, filePath);
        } catch (copyErr) {
          if (copyErr && (copyErr.code === 'EBUSY' || copyErr.code === 'EPERM')) {
            await new Promise(r => setTimeout(r, 250));
            await fs.promises.copyFile(tmpOut, filePath);
          } else {
            throw copyErr;
          }
        }
        resolve();
      } catch (copyErr) {
        reject(
          new Error(
            copyErr && (copyErr.code === 'EBUSY' || copyErr.code === 'EPERM')
              ? 'Tệp MP3 đang được phát hoặc khóa bởi tiến trình khác. Hãy tạm dừng hoặc chuyển bài rồi lưu lại.'
              : `Không thể cập nhật tệp MP3 (${copyErr.message}).`
          )
        );
      } finally {
        await fs.promises.unlink(tmpOut).catch(() => {});
      }
    });
  });
}

class LibraryService {
  constructor() {
    this.cachePath = path.join(getPortableDataDir(), 'library-cache.json');
    this.cacheMap = new Map();
    this.tracks = [];
    this.scanning = false;
    this.durationSaveTimer = null;
    this.loadCacheFromDisk();
  }

  loadCacheFromDisk() {
    const data = safeReadJson(this.cachePath, { version: 1, tracks: {} });
    const rawTracks = data && typeof data.tracks === 'object' && data.tracks ? data.tracks : {};
    this.cacheMap.clear();
    for (const [file, meta] of Object.entries(rawTracks)) {
      if (meta && meta.file) {
        this.cacheMap.set(file, meta);
      }
    }
    this.rebuildTrackList();
  }

  rebuildTrackList() {
    const list = Array.from(this.cacheMap.values());
    list.sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
    this.tracks = list;
  }

  getTracks() {
    return this.tracks;
  }

  getTrackByFile(file) {
    return this.cacheMap.get(file) || null;
  }

  async scanLibrary(musicDir, onProgress) {
    if (this.scanning) return this.tracks;
    if (!musicDir || !fs.existsSync(musicDir)) {
      return this.tracks;
    }

    this.scanning = true;
    try {
      const entries = await fs.promises.readdir(musicDir, { withFileTypes: true });
      const mp3Files = entries
        .filter(
          e =>
            e.isFile() &&
            e.name.toLowerCase().endsWith('.mp3') &&
            !e.name.startsWith('__temp_')
        )
        .map(e => e.name);

      const total = mp3Files.length;
      const seen = new Set(mp3Files);
      const nextMap = new Map();
      const toParse = [];

      // Stat files with concurrency 32
      let statIndex = 0;
      const statConcurrency = 32;
      const statWorkers = Array.from({ length: statConcurrency }, async () => {
        while (statIndex < mp3Files.length) {
          const idx = statIndex++;
          const filename = mp3Files[idx];
          const fullPath = path.join(musicDir, filename);
          try {
            const st = await fs.promises.stat(fullPath);
            const cached = this.cacheMap.get(filename);
            if (cached && cached.size === st.size && Math.abs((cached.mtimeMs || 0) - st.mtimeMs) < 2) {
              nextMap.set(filename, cached);
            } else {
              toParse.push({ filename, fullPath, size: st.size, mtimeMs: st.mtimeMs });
            }
          } catch {
            // Skip unreadable file
          }
        }
      });
      await Promise.all(statWorkers);

      let parsedCount = 0;
      const cachedCount = nextMap.size;
      if (onProgress) {
        onProgress({ scanned: cachedCount, total, added: 0, done: toParse.length === 0 });
      }

      if (toParse.length > 0) {
        let parseIndex = 0;
        const parseConcurrency = 12;
        let lastEmit = 0;

        const parseWorkers = Array.from({ length: parseConcurrency }, async () => {
          while (parseIndex < toParse.length) {
            const idx = parseIndex++;
            const item = toParse[idx];
            try {
              const parsed = await parseMp3Header(item.fullPath, item.size);
              nextMap.set(item.filename, {
                ...parsed,
                size: item.size,
                mtimeMs: item.mtimeMs
              });
            } catch {
              // Fallback from filename if header read fails
              const { parseFilenameParts } = require('./id3Parser');
              const parts = parseFilenameParts(item.filename);
              nextMap.set(item.filename, {
                file: item.filename,
                prefix: parts.prefix,
                isFeaturedArtist: parts.isFeaturedArtist,
                title: parts.titleFromName,
                artist: parts.isFeaturedArtist ? parts.prefix : 'Unknown Artist',
                genre: parts.isFeaturedArtist ? 'OTHER' : parts.prefix.toUpperCase(),
                duration: 0,
                size: item.size,
                mtimeMs: item.mtimeMs
              });
            }
            parsedCount++;
            const now = Date.now();
            if (onProgress && (now - lastEmit > 180 || parsedCount === toParse.length)) {
              lastEmit = now;
              onProgress({
                scanned: cachedCount + parsedCount,
                total,
                added: parsedCount,
                done: parsedCount === toParse.length
              });
            }
          }
        });
        await Promise.all(parseWorkers);
      }

      // Check if anything changed (added, updated, or deleted)
      let deletedCount = 0;
      for (const oldFile of this.cacheMap.keys()) {
        if (!seen.has(oldFile)) deletedCount++;
      }

      const changed = toParse.length > 0 || deletedCount > 0 || nextMap.size !== this.cacheMap.size;
      this.cacheMap = nextMap;
      this.lastScanChanged = changed;
      if (changed) {
        this.rebuildTrackList();
        await this.persistCache();
      }

      if (onProgress) {
        onProgress({ scanned: total, total, added: toParse.length, done: true });
      }
      return this.tracks;
    } finally {
      this.scanning = false;
    }
  }

  async persistCache() {
    const tracksObj = {};
    for (const [k, v] of this.cacheMap.entries()) {
      tracksObj[k] = v;
    }
    await atomicWriteJson(this.cachePath, {
      version: 1,
      updatedAt: Date.now(),
      tracks: tracksObj
    });
  }

  updateTrackDuration(file, duration) {
    if (!file || !Number.isFinite(duration) || duration <= 0) return;
    const existing = this.cacheMap.get(file);
    if (!existing) return;
    const rounded = Math.round(duration * 10) / 10;
    if (Math.abs((existing.duration || 0) - rounded) < 0.8) return;

    existing.duration = rounded;
    if (this.durationSaveTimer) clearTimeout(this.durationSaveTimer);
    this.durationSaveTimer = setTimeout(() => {
      this.persistCache().catch(() => {});
    }, 3000);
  }

  async updateTrackMetadata(musicDir, file, patch = {}) {
    if (!file) throw new Error('Thiếu tên file bài hát.');
    const existing = this.cacheMap.get(file);
    if (!existing) throw new Error('Không tìm thấy bài hát trong thư viện.');

    const title = String(patch.title ?? existing.title).trim();
    const artist = String(patch.artist ?? existing.artist).trim();
    const genre = String(patch.genre ?? existing.genre ?? 'OTHER').trim().toUpperCase() || 'OTHER';
    if (!title) throw new Error('Tên bài hát không được để trống.');
    if (!artist) throw new Error('Tên nghệ sĩ không được để trống.');

    let nextSize = existing.size;
    let nextMtimeMs = existing.mtimeMs;

    if (musicDir) {
      const fullPath = path.join(musicDir, file);
      if (fs.existsSync(fullPath)) {
        await writeMp3Id3Tags(fullPath, { title, artist, genre });
        const st = await fs.promises.stat(fullPath);
        nextSize = st.size;
        nextMtimeMs = st.mtimeMs;
      }
    }

    const updated = {
      ...existing,
      title,
      artist,
      genre,
      size: nextSize,
      mtimeMs: nextMtimeMs
    };
    this.cacheMap.set(file, updated);
    this.rebuildTrackList();
    await this.persistCache();
    return updated;
  }

  async removeTrackFromCache(file) {
    if (!file) return;
    this.cacheMap.delete(file);
    this.rebuildTrackList();
    await this.persistCache();
  }
}

module.exports = { LibraryService };
