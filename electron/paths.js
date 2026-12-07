const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

function resolveFfmpegPath() {
  try {
    let p = require('ffmpeg-static');
    if (p) {
      const unpacked = p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
      if (fs.existsSync(unpacked)) return unpacked;
      if (fs.existsSync(p)) return p;
    }
  } catch {
    // ignore
  }
  return 'ffmpeg';
}

function getAppRootDir() {
  try {
    const { app } = require('electron');
    if (app && app.isPackaged) {
      return path.dirname(app.getPath('exe'));
    }
  } catch {
    // Running outside Electron (e.g. unit test)
  }
  return path.resolve(__dirname, '..');
}

function getLocalDataDir() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, 'ToneDial');
}

function getPortableDataDir() {
  let isPackaged = false;
  try {
    const { app } = require('electron');
    isPackaged = Boolean(app && app.isPackaged);
  } catch {
    isPackaged = false;
  }
  if (isPackaged) {
    return path.join(getAppRootDir(), 'data');
  }
  return path.join(getAppRootDir(), 'portable-data');
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
  return dirPath;
}

function resolveMusicDir(localConfig = {}) {
  const candidates = [];
  if (localConfig && typeof localConfig.customMusicDir === 'string' && localConfig.customMusicDir.trim()) {
    candidates.push(localConfig.customMusicDir.trim());
  }
  const root = getAppRootDir();
  candidates.push(
    path.resolve(root, '..', '..', 'Music'),
    path.resolve(root, '..', 'Music'),
    'G:\\My Drive\\Music'
  );
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        return dir;
      }
    } catch {
      // ignore inaccessible candidate
    }
  }
  return null;
}

function resolveConverterBatPath() {
  const root = getAppRootDir();
  const candidates = [
    path.resolve(root, '..', 'Music Converter', 'download_playlist.bat'),
    'G:\\My Drive\\Program\\Music Converter\\download_playlist.bat'
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        return p;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function resolvePostProcessJsPath() {
  const candidates = [];

  if (process.resourcesPath) {
    candidates.push(
      path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'converter', 'post_process.js')
    );
  }
  candidates.push(
    path.join(getAppRootDir(), 'resources', 'app.asar.unpacked', 'electron', 'converter', 'post_process.js')
  );
  candidates.push(
    path.join(__dirname, 'converter', 'post_process.js').replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1')
  );
  candidates.push(path.join(__dirname, 'converter', 'post_process.js'));

  const batPath = resolveConverterBatPath();
  if (batPath) {
    candidates.push(path.join(path.dirname(batPath), 'post_process.js'));
  }
  candidates.push('G:\\My Drive\\Program\\Music Converter\\post_process.js');

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function trackHash(relativeFilename) {
  return crypto
    .createHash('sha1')
    .update(String(relativeFilename || '').toLowerCase())
    .digest('hex');
}

function safeReadJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function atomicWriteJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const content = JSON.stringify(data, null, 2);
  await fs.promises.writeFile(tmpPath, content, 'utf8');
  try {
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    try {
      await fs.promises.copyFile(tmpPath, filePath);
    } finally {
      await fs.promises.unlink(tmpPath).catch(() => {});
    }
    if (err && err.code !== 'EPERM' && err.code !== 'EXDEV') {
      // fallback copy succeeded
    }
  }
}

module.exports = {
  getAppRootDir,
  getLocalDataDir,
  getPortableDataDir,
  ensureDir,
  resolveMusicDir,
  resolveConverterBatPath,
  resolvePostProcessJsPath,
  resolveFfmpegPath,
  trackHash,
  safeReadJson,
  atomicWriteJson
};
