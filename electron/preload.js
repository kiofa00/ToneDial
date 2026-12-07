const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('toneDialApi', {
  // Window controls
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizedChange: cb => {
    const listener = (_e, isMax) => cb(isMax);
    ipcRenderer.on('window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('window:maximized-changed', listener);
  },

  // Bootstrap & library
  getBootstrap: () => ipcRenderer.invoke('app:get-bootstrap'),
  scanLibrary: () => ipcRenderer.invoke('library:scan'),
  updateTrackDuration: (file, duration) =>
    ipcRenderer.invoke('library:update-duration', file, duration),
  updateTrackMetadata: (file, patch) =>
    ipcRenderer.invoke('library:update-metadata', file, patch),
  deleteTrack: file => ipcRenderer.invoke('library:delete-track', file),
  showInExplorer: file => ipcRenderer.invoke('library:show-in-explorer', file),
  onScanProgress: cb => {
    const listener = (_e, progress) => cb(progress);
    ipcRenderer.on('library:scan-progress', listener);
    return () => ipcRenderer.removeListener('library:scan-progress', listener);
  },

  // Lyrics & Covers
  getLyrics: track => ipcRenderer.invoke('lyrics:get', track),
  searchLyrics: query => ipcRenderer.invoke('lyrics:search', query),
  saveCustomLyrics: (trackFile, payload) =>
    ipcRenderer.invoke('lyrics:save-custom', trackFile, payload),
  translateLyrics: (track, payload) =>
    ipcRenderer.invoke('lyrics:translate', track, payload),
  clearLyricsCache: trackFile => ipcRenderer.invoke('lyrics:clear-cache', trackFile),
  generateAiLyrics: (track, rawText, referenceUrl) =>
    ipcRenderer.invoke('lyrics:ai-sync', track, rawText, referenceUrl),
  getCoverUrl: track => ipcRenderer.invoke('cover:get', track),

  // User data & settings
  toggleFavorite: file => ipcRenderer.invoke('userdata:toggle-favorite', file),
  createPlaylist: name => ipcRenderer.invoke('userdata:create-playlist', name),
  renamePlaylist: (id, name) => ipcRenderer.invoke('userdata:rename-playlist', id, name),
  deletePlaylist: id => ipcRenderer.invoke('userdata:delete-playlist', id),
  addTrackToPlaylist: (id, file) =>
    ipcRenderer.invoke('userdata:add-track-to-playlist', id, file),
  removeTrackFromPlaylist: (id, file) =>
    ipcRenderer.invoke('userdata:remove-track-from-playlist', id, file),
  recordPlay: file => ipcRenderer.invoke('userdata:record-play', file),
  setLyricOffset: (file, offset) =>
    ipcRenderer.invoke('userdata:set-lyric-offset', file, offset),
  updateLocalConfig: patch => ipcRenderer.invoke('config:update', patch),

  // System actions
  selectMusicDir: () => ipcRenderer.invoke('app:select-music-dir'),
  resetMusicDir: () => ipcRenderer.invoke('app:reset-music-dir'),
  openConverter: () => ipcRenderer.invoke('app:open-converter'),
  openFolder: dirPath => ipcRenderer.invoke('app:open-folder', dirPath),
  getStats: () => ipcRenderer.invoke('app:get-stats'),

  // Embedded YouTube MP3 Converter
  getConverterState: () => ipcRenderer.invoke('converter:get-state'),
  startConverter: options => ipcRenderer.invoke('converter:start', options),
  syncConverterSession: () => ipcRenderer.invoke('converter:sync'),
  cancelConverter: () => ipcRenderer.invoke('converter:cancel'),
  onConverterProgress: cb => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('converter:progress', listener);
    return () => ipcRenderer.removeListener('converter:progress', listener);
  },

  // Floating Mini Player (Dynamic Island)
  openMiniPlayer: () => ipcRenderer.invoke('mini:open'),
  restoreMainWindow: () => ipcRenderer.invoke('mini:restore'),
  closeMiniPlayer: () => ipcRenderer.invoke('mini:close'),
  pushMiniState: state => ipcRenderer.send('mini:push-state', state),
  getMiniState: () => ipcRenderer.invoke('mini:get-state'),
  onMiniState: cb => {
    const listener = (_e, state) => cb(state);
    ipcRenderer.on('mini:state', listener);
    return () => ipcRenderer.removeListener('mini:state', listener);
  },
  onMiniReveal: cb => {
    const listener = (_e, revealed) => cb(Boolean(revealed));
    ipcRenderer.on('mini:reveal', listener);
    return () => ipcRenderer.removeListener('mini:reveal', listener);
  },
  sendMiniCommand: cmd => ipcRenderer.invoke('mini:command', cmd),
  onMiniCommand: cb => {
    const listener = (_e, cmd) => cb(cmd);
    ipcRenderer.on('mini:command-to-main', listener);
    return () => ipcRenderer.removeListener('mini:command-to-main', listener);
  },

  // Media keys
  onMediaCommand: cb => {
    const listener = (_e, cmd) => cb(cmd);
    ipcRenderer.on('media:command', listener);
    return () => ipcRenderer.removeListener('media:command', listener);
  },

  notifyAppReady: () => ipcRenderer.send('app:ready')
});
