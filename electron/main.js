const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { app, BrowserWindow, ipcMain, dialog, globalShortcut, shell, screen } = require('electron');

const {
  getLocalDataDir,
  getPortableDataDir,
  ensureDir,
  resolveMusicDir,
  resolveConverterBatPath,
  safeReadJson,
  atomicWriteJson
} = require('./paths');
const { LibraryService } = require('./libraryService');
const { MediaServer } = require('./mediaServer');
const { LyricsService } = require('./lyricsService');
const { ArtworkService } = require('./artworkService');
const { UserDataService } = require('./userDataService');
const { TranslationService } = require('./translationService');
const { ConverterService } = require('./converterService');
const { AiLyricsService } = require('./aiLyricsService');
const { enrichLyricsPayload } = require('./romanizeService');
const { getThumbarIcons } = require('./thumbarIcons');

// IMPORTANT: Redirect Chromium userData to machine-local %LOCALAPPDATA%\ToneDial
// BEFORE app.whenReady(), so Google Drive portable folder never gets Chromium cache/locks.
const localDataDir = getLocalDataDir();
ensureDir(localDataDir);
app.setPath('userData', localDataDir);

let mainWindow = null;
let splashWindow = null;
let mainWindowShown = false;
let mainShouldMaximize = false;
let splashFallbackTimer = null;
let miniWindow = null;
let miniWindowReady = false;
let miniShowTimer = null;
let miniHideTimer = null;
let miniRevealTimer = null;
let miniOpenRequested = false;
let latestMiniState = null;
let thumbarStateKey = '';
let mediaServer = null;
let libraryService = null;
let lyricsService = null;
let artworkService = null;
let userDataService = null;
let translationService = null;
let converterService = null;
let aiLyricsService = null;
let activeMusicDir = null;

function getWindowBoundsPath() {
  return path.join(localDataDir, 'window-state.json');
}

function getMiniBoundsPath() {
  return path.join(localDataDir, 'mini-window-state.json');
}

const MINI_WIN_W = 408;
const MINI_WIN_H = 114;

function clampMiniPosition(rawX, rawY) {
  const display =
    typeof rawX === 'number' && typeof rawY === 'number'
      ? screen.getDisplayNearestPoint({ x: Math.round(rawX), y: Math.round(rawY) })
      : screen.getPrimaryDisplay();
  const wa = display.workArea;
  const defX = wa.x + wa.width - MINI_WIN_W - 14;
  const defY = wa.y + 12;
  const x =
    typeof rawX === 'number'
      ? Math.max(wa.x, Math.min(wa.x + wa.width - MINI_WIN_W, rawX))
      : defX;
  const y =
    typeof rawY === 'number'
      ? Math.max(wa.y, Math.min(wa.y + wa.height - MINI_WIN_H, rawY))
      : defY;
  return { x: Math.round(x), y: Math.round(y) };
}

function createMiniWindow() {
  if (miniWindow && !miniWindow.isDestroyed()) return miniWindow;

  const saved = safeReadJson(getMiniBoundsPath(), {});
  const { x, y } = clampMiniPosition(saved.x, saved.y);

  miniWindow = new BrowserWindow({
    width: MINI_WIN_W,
    height: MINI_WIN_H,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  miniWindow.setAlwaysOnTop(true, 'screen-saver');
  miniWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  miniWindowReady = false;
  miniWindow.once('ready-to-show', () => {
    miniWindowReady = true;
  });

  const saveMiniPos = () => {
    if (!miniWindow || miniWindow.isDestroyed()) return;
    const [mx, my] = miniWindow.getPosition();
    atomicWriteJson(getMiniBoundsPath(), { x: mx, y: my }).catch(() => {});
  };

  miniWindow.on('moved', saveMiniPos);
  miniWindow.on('closed', () => {
    miniWindow = null;
    miniWindowReady = false;
    miniOpenRequested = false;
    clearMiniTimers();
  });

  miniWindow.webContents.on('did-finish-load', () => {
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.webContents.send('mini:reveal', false);
      if (latestMiniState) {
        miniWindow.webContents.send('mini:state', latestMiniState);
      }
    }
  });

  if (!app.isPackaged && process.env.ELECTRON_START_URL) {
    const base = process.env.ELECTRON_START_URL;
    const sep = base.includes('?') ? '&' : '?';
    miniWindow.loadURL(`${base}${sep}mini=1`);
  } else {
    miniWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      query: { mini: '1' }
    });
  }

  return miniWindow;
}

function clearMiniTimers() {
  if (miniShowTimer) {
    clearTimeout(miniShowTimer);
    miniShowTimer = null;
  }
  if (miniHideTimer) {
    clearTimeout(miniHideTimer);
    miniHideTimer = null;
  }
  if (miniRevealTimer) {
    clearTimeout(miniRevealTimer);
    miniRevealTimer = null;
  }
}

function showMiniWindow(delayMs = 0) {
  clearMiniTimers();
  miniOpenRequested = true;
  const mw = createMiniWindow();
  if (!mw || mw.isDestroyed()) return;

  const pushNow = () => {
    if (mw && !mw.isDestroyed() && latestMiniState) {
      mw.webContents.send('mini:state', latestMiniState);
    }
  };

  if (!mw.webContents.isLoading()) {
    mw.webContents.send('mini:reveal', false);
    pushNow();
  }

  const reveal = () => {
    if (!miniOpenRequested || !mw || mw.isDestroyed()) return;
    mw.webContents.send('mini:reveal', false);
    pushNow();
    if (!mw.isAlwaysOnTop()) {
      mw.setAlwaysOnTop(true, 'screen-saver');
    }
    if (!mw.isVisible()) {
      mw.showInactive();
    }
    miniRevealTimer = setTimeout(() => {
      miniRevealTimer = null;
      if (miniOpenRequested && mw && !mw.isDestroyed()) {
        mw.webContents.send('mini:reveal', true);
      }
    }, 45);
  };

  const waitReadyAndReveal = () => {
    if (!miniOpenRequested || !mw || mw.isDestroyed()) return;
    if (miniWindowReady) {
      reveal();
    } else {
      mw.once('ready-to-show', () => {
        setTimeout(reveal, 24);
      });
    }
  };

  if (delayMs > 0) {
    miniShowTimer = setTimeout(() => {
      miniShowTimer = null;
      waitReadyAndReveal();
    }, delayMs);
  } else {
    waitReadyAndReveal();
  }
}

function hideMiniWindow() {
  miniOpenRequested = false;
  clearMiniTimers();
  if (miniWindow && !miniWindow.isDestroyed() && miniWindow.isVisible()) {
    miniWindow.webContents.send('mini:reveal', false);
    miniHideTimer = setTimeout(() => {
      miniHideTimer = null;
      if (!miniOpenRequested && miniWindow && !miniWindow.isDestroyed() && miniWindow.isVisible()) {
        miniWindow.hide();
      }
    }, 28);
  }
}

function sendMediaCommand(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('media:command', action);
  }
}

function updateThumbarButtons(force = false) {
  if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return;
  const hasTrack = Boolean(latestMiniState && latestMiniState.hasTrack);
  const isPlaying = Boolean(latestMiniState && latestMiniState.isPlaying);
  const nextKey = `${hasTrack ? 1 : 0}:${isPlaying ? 1 : 0}`;
  if (!force && nextKey === thumbarStateKey) return;
  thumbarStateKey = nextKey;

  try {
    const icons = getThumbarIcons();
    const flags = hasTrack ? [] : ['disabled'];
    mainWindow.setThumbarButtons([
      {
        tooltip: 'Bài trước',
        icon: icons.prev,
        flags,
        click: () => sendMediaCommand('prev')
      },
      {
        tooltip: isPlaying ? 'Tạm dừng' : 'Phát',
        icon: isPlaying ? icons.pause : icons.play,
        flags,
        click: () => sendMediaCommand('play-pause')
      },
      {
        tooltip: 'Bài tiếp theo',
        icon: icons.next,
        flags,
        click: () => sendMediaCommand('next')
      }
    ]);
  } catch {
    // Ignore if window handle is not ready yet
  }
}

function createSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) return splashWindow;

  splashWindow = new BrowserWindow({
    width: 520,
    height: 360,
    center: true,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: true,
    hasShadow: false,
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  splashWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed() && !mainWindowShown) {
      splashWindow.show();
    }
  });

  splashWindow.on('closed', () => {
    splashWindow = null;
    if (!mainWindowShown && (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible())) {
      app.quit();
    }
  });

  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
  return splashWindow;
}

function updateSplashStatus(text, pct) {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  const safeText = JSON.stringify(String(text || ''));
  const pctArg = typeof pct === 'number' && Number.isFinite(pct) ? String(pct) : 'null';
  splashWindow.webContents
    .executeJavaScript(
      `(() => { if (typeof window.__setSplashState === 'function') window.__setSplashState(${safeText}, ${pctArg}); })()`
    )
    .catch(() => {});
}

function revealMainWindow() {
  if (splashFallbackTimer) {
    clearTimeout(splashFallbackTimer);
    splashFallbackTimer = null;
  }
  if (mainWindowShown || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindowShown = true;

  const hasSplash = Boolean(splashWindow && !splashWindow.isDestroyed());
  if (hasSplash) {
    try {
      splashWindow.setAlwaysOnTop(true);
      splashWindow.setIgnoreMouseEvents(true);
      splashWindow.webContents
        .executeJavaScript('if (typeof window.__exitSplash === "function") window.__exitSplash();')
        .catch(() => {});
    } catch {
      // ignore
    }
  }

  if (mainShouldMaximize) {
    mainWindow.maximize();
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
  } else {
    mainWindow.show();
  }
  updateThumbarButtons(true);

  if (hasSplash) {
    setTimeout(() => {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.destroy();
        splashWindow = null;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.focus();
      }
    }, 420);
  } else {
    mainWindow.focus();
  }
}

function createWindow() {
  const savedBounds = safeReadJson(getWindowBoundsPath(), { width: 1360, height: 860 });
  mainWindowShown = false;
  mainShouldMaximize = Boolean(savedBounds.isMaximized);

  mainWindow = new BrowserWindow({
    width: Math.max(760, savedBounds.width || 1360),
    height: Math.max(560, savedBounds.height || 860),
    x: typeof savedBounds.x === 'number' ? savedBounds.x : undefined,
    y: typeof savedBounds.y === 'number' ? savedBounds.y : undefined,
    minWidth: 760,
    minHeight: 560,
    frame: false,
    show: false,
    backgroundColor: '#0b0d14',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    atomicWriteJson(getWindowBoundsPath(), { ...bounds, isMaximized }).catch(() => {});
  };

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized-changed', false);
  });
  mainWindow.once('ready-to-show', () => {
    updateSplashStatus('Đang chuẩn bị giao diện...', 78);
    if (!splashFallbackTimer && !mainWindowShown) {
      splashFallbackTimer = setTimeout(() => {
        revealMainWindow();
      }, 10000);
    }
  });
  mainWindow.on('show', () => {
    updateThumbarButtons(true);
  });
  mainWindow.on('restore', () => {
    hideMiniWindow();
    updateThumbarButtons(true);
  });
  mainWindow.on('close', saveBounds);
  mainWindow.on('closed', () => {
    if (splashFallbackTimer) {
      clearTimeout(splashFallbackTimer);
      splashFallbackTimer = null;
    }
    clearMiniTimers();
    miniOpenRequested = false;
    thumbarStateKey = '';
    mainWindow = null;
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.destroy();
      splashWindow = null;
    }
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.destroy();
      miniWindow = null;
    }
  });

  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        createMiniWindow();
      }
    }, 4000);
  });

  if (!app.isPackaged && process.env.ELECTRON_START_URL) {
    mainWindow.loadURL(process.env.ELECTRON_START_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function registerMediaShortcuts() {
  const bindings = [
    ['MediaPlayPause', 'play-pause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev']
  ];
  for (const [acc, action] of bindings) {
    try {
      globalShortcut.register(acc, () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('media:command', action);
        }
      });
    } catch {
      // Ignore if another app holds global media key
    }
  }
}

function registerIpcHandlers() {
  ipcMain.on('app:ready', () => {
    revealMainWindow();
  });

  ipcMain.handle('window:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow && mainWindow.close());
  ipcMain.handle('window:is-maximized', () => (mainWindow ? mainWindow.isMaximized() : false));

  ipcMain.handle('app:get-bootstrap', () => {
    const localConfig = userDataService.getLocalConfig();
    activeMusicDir = resolveMusicDir(localConfig);
    return {
      isPackaged: app.isPackaged,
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
        cachedLyrics: 0,
        cachedCovers: 0
      }
    };
  });

  ipcMain.handle('library:scan', async () => {
    const localConfig = userDataService.getLocalConfig();
    activeMusicDir = resolveMusicDir(localConfig);
    if (!activeMusicDir) {
      return { musicDir: null, tracks: libraryService.getTracks(), changed: false };
    }
    const tracks = await libraryService.scanLibrary(activeMusicDir, progress => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('library:scan-progress', progress);
      }
    });
    return {
      musicDir: activeMusicDir,
      tracks,
      changed: Boolean(libraryService.lastScanChanged)
    };
  });

  ipcMain.handle('library:update-duration', (_e, file, duration) => {
    libraryService.updateTrackDuration(file, duration);
  });
  ipcMain.handle('library:update-metadata', async (_e, file, patch) => {
    const cfg = userDataService.getLocalConfig();
    activeMusicDir = activeMusicDir || resolveMusicDir(cfg);
    const updatedTrack = await libraryService.updateTrackMetadata(activeMusicDir, file, patch);
    let coverUrl = null;
    if (patch && patch.customCoverDataUrl) {
      coverUrl = await artworkService.saveCustomCover(file, patch.customCoverDataUrl);
    } else if (patch && patch.refreshCoverAndLyrics) {
      await Promise.all([
        artworkService.clearCoverCache(file),
        lyricsService.clearLyricsCache(file),
        translationService.clearCache(file)
      ]);
    }
    return {
      track: updatedTrack,
      coverUrl,
      clearedCaches: Boolean(patch && patch.refreshCoverAndLyrics && !patch.customCoverDataUrl)
    };
  });

  ipcMain.handle('library:delete-track', async (_e, file) => {
    if (!file || typeof file !== 'string') {
      throw new Error('Không xác định được bài hát cần xóa.');
    }
    const cfg = userDataService.getLocalConfig();
    activeMusicDir = activeMusicDir || resolveMusicDir(cfg);
    if (!activeMusicDir) {
      throw new Error('Chưa xác định được thư mục chứa nhạc.');
    }
    const rootResolved = path.resolve(activeMusicDir);
    const fullPath = path.resolve(rootResolved, file);
    if (!fullPath.startsWith(rootResolved + path.sep) || fullPath === rootResolved) {
      throw new Error('Đường dẫn bài hát không hợp lệ.');
    }

    if (fs.existsSync(fullPath)) {
      try {
        await shell.trashItem(fullPath);
      } catch (err) {
        await new Promise(r => setTimeout(r, 250));
        try {
          await shell.trashItem(fullPath);
        } catch (retryErr) {
          throw new Error(
            `Không thể chuyển file vào Thùng rác (${retryErr?.message || err?.message || 'File đang được sử dụng'}).`
          );
        }
      }
    }

    const [, userData] = await Promise.all([
      libraryService.removeTrackFromCache(file),
      userDataService.removeTrackReferences(file),
      artworkService.clearCoverCache(file),
      lyricsService.clearLyricsCache(file),
      translationService.clearCache(file)
    ]);

    return { ok: true, file, userData };
  });

  ipcMain.handle('library:show-in-explorer', async (_e, file) => {
    const cfg = userDataService.getLocalConfig();
    activeMusicDir = activeMusicDir || resolveMusicDir(cfg);
    if (!activeMusicDir) {
      throw new Error('Chưa xác định được thư mục chứa nhạc.');
    }
    const rootResolved = path.resolve(activeMusicDir);
    if (file && typeof file === 'string') {
      const fullPath = path.resolve(rootResolved, file);
      if (fullPath.startsWith(rootResolved + path.sep) && fs.existsSync(fullPath)) {
        shell.showItemInFolder(fullPath);
        return { ok: true };
      }
    }
    await shell.openPath(rootResolved);
    return { ok: true };
  });

  ipcMain.handle('lyrics:get', async (_e, track) => {
    const res = await lyricsService.getLyrics(track);
    const enriched = await enrichLyricsPayload(res, track);
    return translationService.attachCachedTranslation(enriched, track);
  });
  ipcMain.handle('lyrics:search', (_e, query) => lyricsService.searchLyrics(query));
  ipcMain.handle('lyrics:save-custom', async (_e, trackFile, payload) => {
    const res = await lyricsService.saveCustomLyrics(trackFile, payload);
    const track = libraryService.getTrackByFile(trackFile);
    await translationService.clearCache(trackFile);
    const enriched = await enrichLyricsPayload(res, track);
    return translationService.attachCachedTranslation(enriched, track);
  });
  ipcMain.handle('lyrics:translate', (_e, track, payload) =>
    translationService.translatePayload(track, payload)
  );
  ipcMain.handle('lyrics:clear-cache', async (_e, trackFile) => {
    await Promise.all([
      lyricsService.clearLyricsCache(trackFile),
      translationService.clearCache(trackFile)
    ]);
  });
  ipcMain.handle('lyrics:ai-sync', async (_e, track, rawText, referenceUrl) => {
    const cfg = userDataService.getLocalConfig();
    activeMusicDir = activeMusicDir || resolveMusicDir(cfg);
    return aiLyricsService.generateSyncedLyrics({
      track,
      musicDir: activeMusicDir,
      rawText: rawText || '',
      referenceUrl: referenceUrl || '',
      provider: cfg.aiLyricsProvider || 'gemini',
      geminiApiKey: cfg.geminiApiKey || '',
      groqApiKey: cfg.groqApiKey || ''
    });
  });

  ipcMain.handle('cover:get', (_e, track) => artworkService.getCoverUrl(track));

  ipcMain.handle('userdata:toggle-favorite', (_e, file) => userDataService.toggleFavorite(file));
  ipcMain.handle('userdata:create-playlist', (_e, name) => userDataService.createPlaylist(name));
  ipcMain.handle('userdata:rename-playlist', (_e, id, name) =>
    userDataService.renamePlaylist(id, name)
  );
  ipcMain.handle('userdata:delete-playlist', (_e, id) => userDataService.deletePlaylist(id));
  ipcMain.handle('userdata:add-track-to-playlist', (_e, id, file) =>
    userDataService.addTrackToPlaylist(id, file)
  );
  ipcMain.handle('userdata:remove-track-from-playlist', (_e, id, file) =>
    userDataService.removeTrackFromPlaylist(id, file)
  );
  ipcMain.handle('userdata:record-play', (_e, file) => userDataService.recordPlay(file));
  ipcMain.handle('userdata:set-lyric-offset', (_e, file, offset) =>
    userDataService.setLyricOffset(file, offset)
  );

  ipcMain.handle('config:update', (_e, patch) => userDataService.updateLocalConfig(patch));

  ipcMain.handle('app:select-music-dir', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Chọn thư mục chứa nhạc MP3',
      properties: ['openDirectory']
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return null;
    }
    const chosen = result.filePaths[0];
    await userDataService.updateLocalConfig({ customMusicDir: chosen });
    activeMusicDir = chosen;
    const tracks = await libraryService.scanLibrary(activeMusicDir, progress => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('library:scan-progress', progress);
      }
    });
    return { musicDir: activeMusicDir, tracks };
  });

  ipcMain.handle('app:reset-music-dir', async () => {
    await userDataService.updateLocalConfig({ customMusicDir: '' });
    activeMusicDir = resolveMusicDir({});
    const tracks = activeMusicDir
      ? await libraryService.scanLibrary(activeMusicDir, progress => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('library:scan-progress', progress);
          }
        })
      : libraryService.getTracks();
    return { musicDir: activeMusicDir, tracks };
  });

  ipcMain.handle('app:open-converter', () => {
    const batPath = resolveConverterBatPath();
    if (!batPath) return { ok: false, error: 'Không tìm thấy download_playlist.bat' };
    try {
      const child = spawn('cmd.exe', ['/c', 'start', '""', batPath], {
        cwd: path.dirname(batPath),
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('app:open-folder', (_e, dirPath) => {
    if (dirPath) shell.openPath(dirPath);
  });

  ipcMain.handle('app:get-stats', async () => {
    const [cachedLyrics, cachedCovers] = await Promise.all([
      lyricsService.getCachedCountAsync(),
      artworkService.getCachedCountAsync()
    ]);
    return { cachedLyrics, cachedCovers };
  });

  const emitConverterEvent = event => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('converter:progress', event);
    }
  };

  ipcMain.handle('converter:get-state', () => converterService.getState());
  ipcMain.handle('converter:sync', () => converterService.syncYouTubeSession(emitConverterEvent));
  ipcMain.handle('converter:start', (_e, options) =>
    converterService.startDownload(options, activeMusicDir, emitConverterEvent)
  );
  ipcMain.handle('converter:cancel', () => {
    converterService.cancel();
    return { ok: true };
  });

  // Floating Mini Player (Dynamic Island)
  ipcMain.handle('mini:open', () => {
    const shouldMinimize = Boolean(
      mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()
    );
    if (shouldMinimize) {
      mainWindow.minimize();
    }
    showMiniWindow(shouldMinimize ? 260 : 0);
    return { ok: true };
  });

  ipcMain.handle('mini:restore', () => {
    hideMiniWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    return { ok: true };
  });

  ipcMain.handle('mini:close', () => {
    hideMiniWindow();
    return { ok: true };
  });

  ipcMain.on('mini:push-state', (_e, state) => {
    latestMiniState = state;
    updateThumbarButtons(false);
    if (
      miniWindow &&
      !miniWindow.isDestroyed() &&
      (miniWindow.isVisible() || miniOpenRequested)
    ) {
      miniWindow.webContents.send('mini:state', state);
    }
  });

  ipcMain.handle('mini:get-state', () => latestMiniState);

  ipcMain.handle('mini:command', (_e, cmd) => {
    if (!cmd || !cmd.type) return;
    if (cmd.type === 'restore') {
      hideMiniWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      return;
    }
    if (cmd.type === 'close') {
      hideMiniWindow();
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mini:command-to-main', cmd);
    }
  });
}

app.whenReady().then(async () => {
  ensureDir(getPortableDataDir());
  createSplashWindow();

  userDataService = new UserDataService();
  activeMusicDir = resolveMusicDir(userDataService.getLocalConfig());

  mediaServer = new MediaServer(() => activeMusicDir);
  await mediaServer.start();

  updateSplashStatus('Đang nạp thư viện nhạc...', 48);
  libraryService = new LibraryService();
  lyricsService = new LyricsService();
  artworkService = new ArtworkService(mediaServer);
  translationService = new TranslationService();
  converterService = new ConverterService();
  aiLyricsService = new AiLyricsService();

  registerIpcHandlers();
  createWindow();
  registerMediaShortcuts();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (converterService) converterService.cancel();
  if (mediaServer) mediaServer.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
