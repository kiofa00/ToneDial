import { ToneDialApi } from './types';

async function postJson<T>(endpoint: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`/api${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

type SseListener = (data: unknown) => void;

let sharedSource: EventSource | null = null;
const sseListeners = new Map<string, Set<SseListener>>();

function subscribeSse<T>(eventName: string, cb: (data: T) => void): () => void {
  if (!sharedSource && typeof EventSource !== 'undefined') {
    sharedSource = new EventSource('/api/events');
    const bindEvent = (name: string) => {
      sharedSource?.addEventListener(name, ev => {
        const set = sseListeners.get(name);
        if (!set || set.size === 0) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data);
          for (const fn of set) fn(parsed);
        } catch {
          // ignore malformed SSE JSON
        }
      });
    };
    bindEvent('library:scan-progress');
    bindEvent('converter:progress');
  }

  let set = sseListeners.get(eventName);
  if (!set) {
    set = new Set();
    sseListeners.set(eventName, set);
  }
  const wrapped: SseListener = d => cb(d as T);
  set.add(wrapped);
  return () => {
    set?.delete(wrapped);
  };
}

/**
 * Installs a browser-compatible window.toneDialApi implementation backed by the
 * Vite dev server's /api/* endpoints when running outside Electron.
 */
export function ensureWebToneDialApi(): void {
  if (typeof window === 'undefined' || window.toneDialApi) return;

  const webApi: ToneDialApi = {
    minimizeWindow: async () => {},
    toggleMaximizeWindow: async () => false,
    closeWindow: async () => {},
    isWindowMaximized: async () => false,
    onMaximizedChange: () => () => {},

    getBootstrap: () => postJson('/bootstrap'),
    scanLibrary: () => postJson('/library/scan'),
    updateTrackDuration: (file, duration) =>
      postJson('/library/update-duration', { file, duration }).then(() => {}),
    updateTrackMetadata: (file, patch) =>
      postJson('/library/update-metadata', { file, patch }),
    deleteTrack: async () => {
      throw new Error('Tính năng xóa bài hát chỉ khả dụng trên ứng dụng ToneDial Desktop.');
    },
    showInExplorer: async () => ({ ok: false }),
    onScanProgress: cb => subscribeSse('library:scan-progress', cb),

    getLyrics: track => postJson('/lyrics/get', { track }),
    searchLyrics: query => postJson('/lyrics/search', { query }),
    saveCustomLyrics: (trackFile, payload) =>
      postJson('/lyrics/save-custom', { trackFile, payload }),
    translateLyrics: (track, payload) =>
      postJson('/lyrics/translate', { track, payload }),
    clearLyricsCache: trackFile =>
      postJson('/lyrics/clear-cache', { trackFile }).then(() => {}),
    generateAiLyrics: (track, rawText, referenceUrl) =>
      postJson('/lyrics/ai-sync', { track, rawText, referenceUrl }),
    getCoverUrl: track => postJson('/cover/get', { track }),

    toggleFavorite: file => postJson('/userdata/toggle-favorite', { file }),
    createPlaylist: name => postJson('/userdata/create-playlist', { name }),
    renamePlaylist: (id, name) => postJson('/userdata/rename-playlist', { id, name }),
    deletePlaylist: id => postJson('/userdata/delete-playlist', { id }),
    addTrackToPlaylist: (id, file) =>
      postJson('/userdata/add-track-to-playlist', { id, file }),
    removeTrackFromPlaylist: (id, file) =>
      postJson('/userdata/remove-track-from-playlist', { id, file }),
    recordPlay: file => postJson('/userdata/record-play', { file }),
    setLyricOffset: (file, offset) =>
      postJson('/userdata/set-lyric-offset', { file, offset }),
    updateLocalConfig: patch => postJson('/config/update', { patch }),

    selectMusicDir: async () => {
      const entered = window.prompt(
        'Nhập đường dẫn thư mục nhạc (chế độ xem thử trên Web):',
        'G:\\My Drive\\Music'
      );
      if (!entered || !entered.trim()) return null;
      return postJson('/app/set-music-dir', { dirPath: entered.trim() });
    },
    resetMusicDir: () => postJson('/app/reset-music-dir'),
    openConverter: async () => ({ ok: true }),
    openFolder: dirPath => postJson('/app/open-folder', { dirPath }).then(() => {}),
    getStats: () => postJson('/app/get-stats'),

    getConverterState: () => postJson('/converter/get-state'),
    startConverter: options => postJson('/converter/start', { options }),
    syncConverterSession: () => postJson('/converter/sync'),
    cancelConverter: () => postJson('/converter/cancel'),
    onConverterProgress: cb => subscribeSse('converter:progress', cb),

    openMiniPlayer: async () => ({ ok: true }),
    restoreMainWindow: async () => ({ ok: true }),
    closeMiniPlayer: async () => ({ ok: true }),
    pushMiniState: () => {},
    getMiniState: async () => null,
    onMiniState: () => () => {},
    onMiniReveal: () => () => {},
    sendMiniCommand: async () => {},
    onMiniCommand: () => () => {},

    onMediaCommand: () => () => {},
    notifyAppReady: () => {}
  };

  window.toneDialApi = webApi;
}
