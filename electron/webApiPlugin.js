const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  getLocalDataDir,
  getPortableDataDir,
  ensureDir,
  resolveMusicDir,
  resolveConverterBatPath
} = require('./paths');
const { MediaServer } = require('./mediaServer');
const { LibraryService } = require('./libraryService');
const { LyricsService } = require('./lyricsService');
const { ArtworkService } = require('./artworkService');
const { UserDataService } = require('./userDataService');
const { TranslationService } = require('./translationService');
const { ConverterService } = require('./converterService');
const { AiLyricsService } = require('./aiLyricsService');
const { enrichLyricsPayload } = require('./romanizeService');

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  const payload = JSON.stringify(data === undefined ? null : data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache'
  });
  res.end(payload);
}

/**
 * Vite dev middleware plugin that exposes ToneDial's Node backend services
 * over HTTP + SSE at /api/* so the UI can be tested live in Chrome/Edge
 * with Vite HMR without rebuilding Electron.
 */
function toneDialWebApiPlugin() {
  return {
    name: 'tonedial-web-api',
    async configureServer(server) {
      ensureDir(getLocalDataDir());
      ensureDir(getPortableDataDir());

      const userDataService = new UserDataService();
      let activeMusicDir = resolveMusicDir(userDataService.getLocalConfig());

      const mediaServer = new MediaServer(() => activeMusicDir);
      await mediaServer.start();

      const libraryService = new LibraryService();
      const lyricsService = new LyricsService();
      const artworkService = new ArtworkService(mediaServer);
      const translationService = new TranslationService();
      const converterService = new ConverterService();
      const aiLyricsService = new AiLyricsService();

      const sseClients = new Set();
      const emitEvent = (eventName, payload) => {
        const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
        for (const client of sseClients) {
          try {
            client.write(frame);
          } catch {
            sseClients.delete(client);
          }
        }
      };

      if (server.httpServer) {
        server.httpServer.once('close', () => {
          for (const client of sseClients) {
            try {
              client.end();
            } catch {}
          }
          sseClients.clear();
          converterService.cancel();
          mediaServer.stop();
        });
      }

      server.middlewares.use('/api', async (req, res, next) => {
        const urlObj = new URL(req.url || '/', 'http://localhost');
        const routePath = urlObj.pathname;

        if (req.method === 'GET' && routePath === '/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive'
          });
          res.write(':\n\n');
          sseClients.add(res);
          req.on('close', () => {
            sseClients.delete(res);
          });
          return;
        }

        if (req.method !== 'POST') {
          return next();
        }

        try {
          const body = await readJsonBody(req);

          if (routePath === '/bootstrap') {
            const localConfig = userDataService.getLocalConfig();
            activeMusicDir = resolveMusicDir(localConfig);
            return sendJson(res, 200, {
              isPackaged: false,
              musicDir: activeMusicDir,
              portableDataDir: getPortableDataDir(),
              localDataDir: getLocalDataDir(),
              converterPath: resolveConverterBatPath(),
              mediaBaseUrl: mediaServer.getBaseUrl(),
              mediaToken: mediaServer.token,
              tracks: libraryService.getTracks(),
              userData: userDataService.getUserData(),
              localConfig,
              stats: {
                cachedLyrics: lyricsService.getCachedCount(),
                cachedCovers: artworkService.getCachedCount()
              }
            });
          }

          if (routePath === '/library/scan') {
            const localConfig = userDataService.getLocalConfig();
            activeMusicDir = resolveMusicDir(localConfig);
            if (!activeMusicDir) {
              return sendJson(res, 200, { musicDir: null, tracks: libraryService.getTracks() });
            }
            const tracks = await libraryService.scanLibrary(activeMusicDir, progress => {
              emitEvent('library:scan-progress', progress);
            });
            return sendJson(res, 200, { musicDir: activeMusicDir, tracks });
          }

          if (routePath === '/library/update-duration') {
            libraryService.updateTrackDuration(body.file, body.duration);
            return sendJson(res, 200, { ok: true });
          }

          if (routePath === '/library/update-metadata') {
            const cfg = userDataService.getLocalConfig();
            activeMusicDir = activeMusicDir || resolveMusicDir(cfg);
            const patch = body.patch || {};
            const updatedTrack = await libraryService.updateTrackMetadata(
              activeMusicDir,
              body.file,
              patch
            );
            let coverUrl = null;
            if (patch.customCoverDataUrl) {
              coverUrl = await artworkService.saveCustomCover(body.file, patch.customCoverDataUrl);
            } else if (patch.refreshCoverAndLyrics) {
              await Promise.all([
                artworkService.clearCoverCache(body.file),
                lyricsService.clearLyricsCache(body.file),
                translationService.clearCache(body.file)
              ]);
            }
            return sendJson(res, 200, {
              track: updatedTrack,
              coverUrl,
              clearedCaches: Boolean(patch.refreshCoverAndLyrics && !patch.customCoverDataUrl)
            });
          }

          if (routePath === '/lyrics/get') {
            const payload = await lyricsService.getLyrics(body.track);
            const enriched = await enrichLyricsPayload(payload, body.track);
            return sendJson(
              res,
              200,
              translationService.attachCachedTranslation(enriched, body.track)
            );
          }

          if (routePath === '/lyrics/search') {
            return sendJson(res, 200, await lyricsService.searchLyrics(body.query));
          }

          if (routePath === '/lyrics/save-custom') {
            const payload = await lyricsService.saveCustomLyrics(body.trackFile, body.payload);
            const track = libraryService.getTrackByFile(body.trackFile);
            await translationService.clearCache(body.trackFile);
            const enriched = await enrichLyricsPayload(payload, track);
            return sendJson(
              res,
              200,
              translationService.attachCachedTranslation(enriched, track)
            );
          }

          if (routePath === '/lyrics/translate') {
            return sendJson(
              res,
              200,
              await translationService.translatePayload(body.track, body.payload)
            );
          }

          if (routePath === '/lyrics/clear-cache') {
            await Promise.all([
              lyricsService.clearLyricsCache(body.trackFile),
              translationService.clearCache(body.trackFile)
            ]);
            return sendJson(res, 200, { ok: true });
          }

          if (routePath === '/lyrics/ai-sync') {
            const cfg = userDataService.getLocalConfig();
            activeMusicDir = activeMusicDir || resolveMusicDir(cfg);
            const result = await aiLyricsService.generateSyncedLyrics({
              track: body.track,
              musicDir: activeMusicDir,
              rawText: body.rawText || '',
              referenceUrl: body.referenceUrl || '',
              provider: cfg.aiLyricsProvider || 'gemini',
              geminiApiKey: cfg.geminiApiKey || '',
              groqApiKey: cfg.groqApiKey || ''
            });
            return sendJson(res, 200, result);
          }

          if (routePath === '/cover/get') {
            return sendJson(res, 200, await artworkService.getCoverUrl(body.track));
          }

          if (routePath === '/userdata/toggle-favorite') {
            return sendJson(res, 200, await userDataService.toggleFavorite(body.file));
          }
          if (routePath === '/userdata/create-playlist') {
            return sendJson(res, 200, await userDataService.createPlaylist(body.name));
          }
          if (routePath === '/userdata/rename-playlist') {
            return sendJson(res, 200, await userDataService.renamePlaylist(body.id, body.name));
          }
          if (routePath === '/userdata/delete-playlist') {
            return sendJson(res, 200, await userDataService.deletePlaylist(body.id));
          }
          if (routePath === '/userdata/add-track-to-playlist') {
            return sendJson(
              res,
              200,
              await userDataService.addTrackToPlaylist(body.id, body.file)
            );
          }
          if (routePath === '/userdata/remove-track-from-playlist') {
            return sendJson(
              res,
              200,
              await userDataService.removeTrackFromPlaylist(body.id, body.file)
            );
          }
          if (routePath === '/userdata/record-play') {
            return sendJson(res, 200, await userDataService.recordPlay(body.file));
          }
          if (routePath === '/userdata/set-lyric-offset') {
            return sendJson(
              res,
              200,
              await userDataService.setLyricOffset(body.file, body.offset)
            );
          }

          if (routePath === '/config/update') {
            return sendJson(res, 200, await userDataService.updateLocalConfig(body.patch));
          }

          if (routePath === '/app/set-music-dir') {
            const chosen = String(body.dirPath || '').trim();
            if (!chosen || !fs.existsSync(chosen) || !fs.statSync(chosen).isDirectory()) {
              return sendJson(res, 200, null);
            }
            await userDataService.updateLocalConfig({ customMusicDir: chosen });
            activeMusicDir = chosen;
            const tracks = await libraryService.scanLibrary(activeMusicDir, progress => {
              emitEvent('library:scan-progress', progress);
            });
            return sendJson(res, 200, { musicDir: activeMusicDir, tracks });
          }

          if (routePath === '/app/reset-music-dir') {
            await userDataService.updateLocalConfig({ customMusicDir: '' });
            activeMusicDir = resolveMusicDir({});
            const tracks = activeMusicDir
              ? await libraryService.scanLibrary(activeMusicDir, progress => {
                  emitEvent('library:scan-progress', progress);
                })
              : libraryService.getTracks();
            return sendJson(res, 200, { musicDir: activeMusicDir, tracks });
          }

          if (routePath === '/app/open-folder') {
            if (body.dirPath) {
              const child = spawn('explorer.exe', [body.dirPath], {
                detached: true,
                stdio: 'ignore'
              });
              child.unref();
            }
            return sendJson(res, 200, { ok: true });
          }

          if (routePath === '/app/get-stats') {
            return sendJson(res, 200, {
              cachedLyrics: lyricsService.getCachedCount(),
              cachedCovers: artworkService.getCachedCount()
            });
          }

          if (routePath === '/converter/get-state') {
            return sendJson(res, 200, converterService.getState());
          }

          if (routePath === '/converter/sync') {
            const result = await converterService.syncYouTubeSession(ev => {
              emitEvent('converter:progress', ev);
            });
            return sendJson(res, 200, result);
          }

          if (routePath === '/converter/start') {
            const result = await converterService.startDownload(body.options, activeMusicDir, ev => {
              emitEvent('converter:progress', ev);
            });
            return sendJson(res, 200, result);
          }

          if (routePath === '/converter/cancel') {
            converterService.cancel();
            return sendJson(res, 200, { ok: true });
          }

          return sendJson(res, 404, { error: `Unknown API route: ${routePath}` });
        } catch (err) {
          return sendJson(res, 500, {
            error: err && err.message ? err.message : 'Internal server error'
          });
        }
      });
    }
  };
}

module.exports = { toneDialWebApiPlugin };
