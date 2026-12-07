const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const {
  getPortableDataDir,
  ensureDir,
  resolvePostProcessJsPath,
  resolveFfmpegPath
} = require('./paths');

const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';

function getDefaultSaveDir() {
  const base = process.env.USERPROFILE || os.homedir();
  return path.join(base, 'Downloads', 'music');
}

function findYtDlpInPath() {
  try {
    const res = spawnSync('where.exe', ['yt-dlp.exe'], {
      encoding: 'utf8',
      windowsHide: true
    });
    if (res.status === 0 && res.stdout) {
      const first = res.stdout.split(/\r?\n/).find(l => l.trim() && fs.existsSync(l.trim()));
      if (first) return first.trim();
    }
  } catch {
    // ignore
  }
  return null;
}

class ConverterService {
  constructor() {
    this.toolsDir = ensureDir(path.join(getPortableDataDir(), 'tools'));
    this.activeChild = null;
    this.activeAbort = null;
    this.cancelled = false;
    this.state = {
      status: 'idle', // 'idle' | 'running' | 'done' | 'error'
      stage: '',
      progress: 0,
      logs: [],
      saveDir: getDefaultSaveDir(),
      postProcessAvailable: Boolean(resolvePostProcessJsPath()),
      error: null
    };
  }

  getState() {
    return {
      ...this.state,
      postProcessAvailable: Boolean(resolvePostProcessJsPath()),
      saveDir: getDefaultSaveDir()
    };
  }

  resolveYtDlpBinary() {
    const localBin = path.join(this.toolsDir, 'yt-dlp.exe');
    if (fs.existsSync(localBin) && fs.statSync(localBin).size > 5 * 1024 * 1024) {
      return localBin;
    }
    return findYtDlpInPath();
  }

  buildChildEnv() {
    const ffmpegBin = resolveFfmpegPath();
    const ytdlpBin = this.resolveYtDlpBinary();
    const extraDirs = [];
    if (ffmpegBin && path.isAbsolute(ffmpegBin)) {
      extraDirs.push(path.dirname(ffmpegBin));
    }
    if (ytdlpBin && path.isAbsolute(ytdlpBin)) {
      extraDirs.push(path.dirname(ytdlpBin));
    }
    return {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PATH: [...extraDirs, process.env.PATH || ''].filter(Boolean).join(path.delimiter)
    };
  }

  async ensureYtDlp(abortController, emitLog, emitState) {
    const existing = this.resolveYtDlpBinary();
    if (existing) return existing;

    const targetPath = path.join(this.toolsDir, 'yt-dlp.exe');
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    emitState({ stage: 'downloading_ytdlp', progress: 2 });
    emitLog('Đang tải công cụ yt-dlp.exe (~17MB, chỉ tải 1 lần vào data\\tools\\)...');

    const res = await fetch(YTDLP_URL, { signal: abortController.signal });
    if (!res.ok || !res.body) {
      throw new Error(`Không thể tải yt-dlp.exe (HTTP ${res.status})`);
    }
    const total = Number(res.headers.get('content-length')) || 17500000;
    let received = 0;
    const ws = fs.createWriteStream(tmpPath);
    const reader = res.body.getReader();

    try {
      while (true) {
        if (abortController.signal.aborted) throw new Error('Đã hủy');
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          if (!ws.write(value)) {
            await new Promise(r => ws.once('drain', r));
          }
          const pct = Math.min(99, Math.round((received / total) * 100));
          emitState({ stage: 'downloading_ytdlp', progress: pct });
        }
      }
      await new Promise((resEnd, rejEnd) => {
        ws.on('error', rejEnd);
        ws.end(resEnd);
      });
      await fs.promises.rename(tmpPath, targetPath);
      emitLog('[✓] Đã tải xong yt-dlp.exe');
      return targetPath;
    } catch (err) {
      try { ws.destroy(); } catch {}
      await fs.promises.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  runSpawned(bin, args, cwd, env, onLine) {
    return new Promise((resolve, reject) => {
      const child = spawn(bin, args, {
        cwd: cwd || undefined,
        env,
        windowsHide: true
      });
      this.activeChild = child;

      let bufOut = '';
      let bufErr = '';

      const flushLines = (chunk, isErr) => {
        const text = chunk.toString('utf8');
        let buf = (isErr ? bufErr : bufOut) + text;
        const lines = buf.split(/\r\n|\n|\r/);
        buf = lines.pop() || '';
        if (isErr) bufErr = buf;
        else bufOut = buf;
        for (const l of lines) {
          const clean = l.trimEnd();
          if (clean) onLine(clean, isErr);
        }
      };

      child.stdout.on('data', d => flushLines(d, false));
      child.stderr.on('data', d => flushLines(d, true));
      child.on('error', err => {
        this.activeChild = null;
        reject(err);
      });
      child.on('close', code => {
        if (bufOut.trim()) onLine(bufOut.trim(), false);
        if (bufErr.trim()) onLine(bufErr.trim(), true);
        this.activeChild = null;
        resolve(code ?? 0);
      });
    });
  }

  async syncYouTubeSession(emitEvent) {
    if (this.state.status === 'running') {
      return { ok: false, error: 'Đang có tiến trình tải nhạc chạy.' };
    }
    const postProcessJs = resolvePostProcessJsPath();
    if (!postProcessJs) {
      return { ok: false, error: 'Không tìm thấy post_process.js trong Music Converter.' };
    }

    const pushLog = line => {
      const nextLogs = [...this.state.logs, line].slice(-250);
      this.state = { ...this.state, logs: nextLogs };
      emitEvent({ ...this.state });
    };

    this.cancelled = false;
    this.activeAbort = new AbortController();
    this.state = {
      ...this.state,
      status: 'running',
      stage: 'syncing',
      progress: 30,
      error: null,
      logs: ['Đang đồng bộ phiên đăng nhập YouTube từ Microsoft Edge...']
    };
    emitEvent({ ...this.state });

    try {
      const code = await this.runSpawned(
        process.execPath,
        [postProcessJs, '--sync'],
        path.dirname(postProcessJs),
        this.buildChildEnv(),
        line => pushLog(line)
      );

      this.state = {
        ...this.state,
        status: code === 0 ? 'done' : 'error',
        stage: 'syncing',
        progress: code === 0 ? 100 : 0,
        error: code === 0 ? null : `Đồng bộ kết thúc với mã lỗi ${code}`
      };
      emitEvent({ ...this.state });
      return { ok: code === 0 };
    } catch (err) {
      this.state = {
        ...this.state,
        status: 'error',
        error: err && err.message ? err.message : 'Đồng bộ thất bại'
      };
      emitEvent({ ...this.state });
      return { ok: false, error: this.state.error };
    }
  }

  async startDownload(options, activeMusicDir, emitEvent) {
    if (this.state.status === 'running') {
      return { ok: false, error: 'Đang có tiến trình tải nhạc chạy.' };
    }

    const postProcessJs = resolvePostProcessJsPath();
    if (!postProcessJs) {
      return { ok: false, error: 'Không tìm thấy post_process.js trong Music Converter.' };
    }

    const rawUrl = String(options?.url || '').trim().replace(/^"|"$/g, '');
    const targetUrl = rawUrl || 'https://www.youtube.com/playlist?list=LL';
    const isPlaylist = /[?&]list=/i.test(targetUrl) || /\/playlist/i.test(targetUrl);
    const playlistCount = isPlaylist
      ? Math.max(1, parseInt(String(options?.count || '1'), 10) || 1)
      : 1;
    const moveToDrive = options?.moveToDrive !== false;
    const saveDir = ensureDir(getDefaultSaveDir());

    this.cancelled = false;
    this.activeAbort = new AbortController();

    const updateState = patch => {
      this.state = { ...this.state, ...patch };
      emitEvent({ ...this.state });
    };

    const pushLog = line => {
      const nextLogs = [...this.state.logs, line].slice(-250);
      updateState({ logs: nextLogs });
    };

    updateState({
      status: 'running',
      stage: 'preparing',
      progress: 5,
      error: null,
      saveDir,
      logs: [
        `Mục tiêu: ${targetUrl}`,
        isPlaylist
          ? `Chế độ: Playlist (Tải ${playlistCount} bài đầu tiên, không lọc trùng)`
          : 'Chế độ: Bài hát lẻ (Tải trọn bài, MP3 320kbps, -14 LUFS)'
      ]
    });

    const tempUrlsFile = path.join(
      os.tmpdir(),
      `tonedial_yt_urls_${process.pid}_${Date.now()}.txt`
    );

    try {
      const ytdlpBin = await this.ensureYtDlp(this.activeAbort, pushLog, updateState);
      if (this.cancelled) throw new Error('Đã hủy');

      const ffmpegBin = resolveFfmpegPath();
      const env = this.buildChildEnv();

      // 1. Prepare URLs list via post_process.js --prepare ... --allow-dupe
      updateState({ stage: 'preparing', progress: 12 });
      pushLog('Đang phân tích danh sách bài hát từ YouTube...');
      const prepCode = await this.runSpawned(
        process.execPath,
        [postProcessJs, '--prepare', targetUrl, String(playlistCount), tempUrlsFile, '--allow-dupe'],
        path.dirname(postProcessJs),
        env,
        line => pushLog(line)
      );

      if (this.cancelled) throw new Error('Đã hủy');
      if (prepCode !== 0 && prepCode !== 2) {
        throw new Error('Không lấy được danh sách bài hát từ liên kết này.');
      }

      let hasUrlsToDownload = false;
      if (prepCode === 0 && fs.existsSync(tempUrlsFile)) {
        const lines = fs
          .readFileSync(tempUrlsFile, 'utf8')
          .split(/\r?\n/)
          .map(l => l.trim())
          .filter(Boolean);
        hasUrlsToDownload = lines.length > 0;
      }

      // 2. Download & normalize loudness (-14 LUFS) via yt-dlp
      if (hasUrlsToDownload) {
        updateState({ stage: 'downloading', progress: 20 });
        pushLog('Đang tải và cân bằng âm lượng (-14 LUFS)...');

        const ytdlpArgs = [
          '--no-update',
          '--ignore-errors',
          '--newline',
          '-x',
          '--audio-format',
          'mp3',
          '--audio-quality',
          '0',
          '--add-metadata',
          '--write-info-json',
          '--no-clean-info-json',
          '--trim-filenames',
          '180'
        ];

        if (ffmpegBin && path.isAbsolute(ffmpegBin)) {
          ytdlpArgs.push('--ffmpeg-location', path.dirname(ffmpegBin));
        }

        const cookieFile = path.join(os.homedir(), '.yt-dlp-playlist-auth', 'youtube_cookies.txt');
        if (fs.existsSync(cookieFile)) {
          ytdlpArgs.push('--cookies', cookieFile);
        }

        ytdlpArgs.push(
          '--ppa',
          'ExtractAudio:-af loudnorm=I=-14:TP=-1.5:LRA=11',
          '--ppa',
          'Metadata:-metadata album= -metadata album_artist= -metadata date= -metadata year= -metadata DATE= -metadata YEAR= -metadata TDRC= -metadata TYER=',
          '--no-mtime',
          '-o',
          path.join(saveDir, '%(title)s.%(ext)s'),
          '-a',
          tempUrlsFile
        );

        let completedItems = 0;
        const totalExpected = playlistCount;

        await this.runSpawned(ytdlpBin, ytdlpArgs, saveDir, env, line => {
          const itemMatch = line.match(/Downloading item\s+(\d+)\s+of\s+(\d+)/i);
          if (itemMatch) {
            const cur = parseInt(itemMatch[1], 10);
            const tot = parseInt(itemMatch[2], 10) || totalExpected;
            completedItems = Math.max(0, cur - 1);
            const pct = 20 + Math.round((completedItems / tot) * 55);
            updateState({ stage: 'downloading', progress: pct });
            pushLog(line);
            return;
          }
          const pctMatch = line.match(/\[download\]\s+([\d.]+)%/);
          if (pctMatch) {
            const itemPct = parseFloat(pctMatch[1]) / 100;
            const overall = 20 + Math.round(((completedItems + itemPct) / Math.max(1, totalExpected)) * 55);
            updateState({ stage: 'downloading', progress: Math.min(75, overall) });
            return; // Avoid spamming download percentage lines into log console
          }
          pushLog(line);
        });

        if (this.cancelled) throw new Error('Đã hủy');
      }

      // Check for MP3 files in saveDir
      const downloadedMp3s = fs
        .readdirSync(saveDir)
        .filter(f => f.toLowerCase().endsWith('.mp3'));

      if (downloadedMp3s.length > 0) {
        // 3. Standardize filenames & ID3 metadata via post_process.js
        updateState({ stage: 'post_processing', progress: 80 });
        pushLog('Đang chuẩn hóa tên file ([Prefix] Title.mp3) & Metadata...');
        const ppCode = await this.runSpawned(
          process.execPath,
          [postProcessJs, saveDir],
          path.dirname(postProcessJs),
          env,
          line => pushLog(line)
        );
        if (this.cancelled) throw new Error('Đã hủy');
        if (ppCode !== 0) {
          pushLog(`[!] Cảnh báo chuẩn hóa Metadata (mã ${ppCode})`);
        }

        // 4. Move to Drive Music folder if requested
        if (moveToDrive && activeMusicDir && fs.existsSync(activeMusicDir)) {
          updateState({ stage: 'moving', progress: 92 });
          pushLog(`Đang chuyển bài mới sang ${activeMusicDir}...`);

          if (path.resolve(activeMusicDir).toLowerCase() === 'g:\\my drive\\music') {
            await this.runSpawned(
              process.execPath,
              [postProcessJs, '--move-to-drive', saveDir],
              path.dirname(postProcessJs),
              env,
              line => pushLog(line)
            );
          } else {
            const finalMp3s = fs
              .readdirSync(saveDir)
              .filter(f => f.toLowerCase().endsWith('.mp3') && !f.startsWith('__temp_'));
            for (const f of finalMp3s) {
              const srcP = path.join(saveDir, f);
              const dstP = path.join(activeMusicDir, f);
              if (fs.existsSync(dstP)) {
                fs.unlinkSync(srcP);
              } else {
                fs.copyFileSync(srcP, dstP);
                fs.unlinkSync(srcP);
                pushLog(`   [✓ Đã chuyển] "${f}"`);
              }
            }
          }
        }
      }

      await fs.promises.unlink(tempUrlsFile).catch(() => {});
      updateState({
        status: 'done',
        stage: 'done',
        progress: 100,
        error: null
      });
      pushLog('[✓] Hoàn tất toàn bộ quá trình!');
      return { ok: true, movedToDrive: moveToDrive && downloadedMp3s.length > 0 };
    } catch (err) {
      await fs.promises.unlink(tempUrlsFile).catch(() => {});
      const wasCancelled = this.cancelled;
      const msg = err && err.message ? err.message : 'Tải nhạc thất bại';
      updateState({
        status: wasCancelled ? 'idle' : 'error',
        stage: '',
        progress: 0,
        error: wasCancelled ? null : msg
      });
      if (wasCancelled) {
        pushLog('[!] Đã hủy tiến trình tải nhạc.');
      } else {
        pushLog(`[!] Lỗi: ${msg}`);
      }
      return { ok: false, cancelled: wasCancelled, error: msg };
    }
  }

  cancel() {
    if (this.state.status !== 'running') return;
    this.cancelled = true;
    try { this.activeAbort?.abort(); } catch {}
    if (this.activeChild && !this.activeChild.killed) {
      try {
        spawnSync('taskkill', ['/pid', String(this.activeChild.pid), '/T', '/F'], {
          windowsHide: true
        });
      } catch {
        try { this.activeChild.kill(); } catch {}
      }
    }
  }
}

module.exports = { ConverterService };
