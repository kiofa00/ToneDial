const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getPortableDataDir } = require('./paths');

class MediaServer {
  constructor(getMusicDir) {
    this.getMusicDir = getMusicDir;
    this.token = crypto.randomBytes(24).toString('hex');
    this.port = 0;
    this.server = null;
  }

  start() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this.handleRequest(req, res));
      this.server.on('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server.address();
        this.port = addr.port;
        resolve({ port: this.port, token: this.token });
      });
    });
  }

  stop() {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }

  getBaseUrl() {
    return `http://127.0.0.1:${this.port}`;
  }

  getAudioUrl(relativeFile) {
    return `${this.getBaseUrl()}/audio?file=${encodeURIComponent(relativeFile)}&t=${this.token}`;
  }

  getCoverUrl(hash) {
    return `${this.getBaseUrl()}/cover?hash=${encodeURIComponent(hash)}&t=${this.token}`;
  }

  handleRequest(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    let urlObj;
    try {
      urlObj = new URL(req.url, `http://127.0.0.1:${this.port}`);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    if (urlObj.searchParams.get('t') !== this.token) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (urlObj.pathname === '/audio') {
      this.serveAudio(req, res, urlObj.searchParams.get('file') || '');
      return;
    }

    if (urlObj.pathname === '/cover') {
      this.serveCover(res, urlObj.searchParams.get('hash') || '');
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  }

  serveAudio(req, res, fileParam) {
    const musicDir = this.getMusicDir();
    if (!musicDir || !fileParam) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const safeName = path.basename(fileParam);
    const fullPath = path.resolve(musicDir, safeName);
    const resolvedMusicDir = path.resolve(musicDir);
    if (!fullPath.startsWith(resolvedMusicDir + path.sep) && fullPath !== resolvedMusicDir) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(fullPath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('Audio file not found');
        return;
      }

      const fileSize = stat.size;
      const rangeHeader = req.headers.range;

      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        if (!match) {
          res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
          res.end();
          return;
        }
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
        if (start >= fileSize || start > end || Number.isNaN(start) || Number.isNaN(end)) {
          res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
          res.end();
          return;
        }

        const chunkSize = end - start + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': 'audio/mpeg'
        });

        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(fullPath, { start, end });
        stream.on('error', () => res.destroy());
        stream.pipe(res);
      } else {
        res.writeHead(200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': fileSize,
          'Content-Type': 'audio/mpeg'
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(fullPath);
        stream.on('error', () => res.destroy());
        stream.pipe(res);
      }
    });
  }

  serveCover(res, hashParam) {
    if (!/^[a-f0-9]{40}$/i.test(hashParam)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const coverPath = path.join(getPortableDataDir(), 'covers', `${hashParam}.jpg`);
    fs.stat(coverPath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=31536000, immutable'
      });
      const stream = fs.createReadStream(coverPath);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    });
  }
}

module.exports = { MediaServer };
