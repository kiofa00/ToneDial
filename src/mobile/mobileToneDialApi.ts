import { Preferences } from '@capacitor/preferences';
import { ToneDialApi, LocalConfig, ScanProgress } from '../types';
import { mobileDriveService } from './googleDriveService';
import { IS_CAPACITOR_NATIVE } from './toneDialNative';

const LOCAL_CONFIG_PREF_KEY = 'tonedial_local_config_v1';

const DEFAULT_LOCAL_CONFIG: LocalConfig = {
  customMusicDir: '',
  volume: 0.85,
  shuffle: false,
  repeatMode: 'off',
  playbackRate: 1,
  showRomanization: true,
  showTranslation: true,
  karaokeMode: true,
  autoMiniPlayer: false,
  gear5Mode: false,
  aiLyricsProvider: 'gemini',
  geminiApiKey: '',
  groqApiKey: ''
};

async function loadLocalConfig(): Promise<LocalConfig> {
  try {
    const res = await Preferences.get({ key: LOCAL_CONFIG_PREF_KEY });
    if (res.value) {
      return { ...DEFAULT_LOCAL_CONFIG, ...(JSON.parse(res.value) as Partial<LocalConfig>) };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_LOCAL_CONFIG };
}

async function saveLocalConfig(patch: Partial<LocalConfig>): Promise<LocalConfig> {
  const cur = await loadLocalConfig();
  const next = { ...cur, ...patch };
  await Preferences.set({ key: LOCAL_CONFIG_PREF_KEY, value: JSON.stringify(next) });
  return next;
}

export function ensureMobileToneDialApi(): boolean {
  if (!IS_CAPACITOR_NATIVE || typeof window === 'undefined' || window.toneDialApi) {
    return false;
  }

  const scanListeners = new Set<(p: ScanProgress) => void>();

  const mobileApi: ToneDialApi = {
    minimizeWindow: async () => {},
    toggleMaximizeWindow: async () => false,
    closeWindow: async () => {},
    isWindowMaximized: async () => false,
    onMaximizedChange: () => () => {},

    getBootstrap: async () => {
      await mobileDriveService.init();
      const localConfig = await loadLocalConfig();
      const tracks = mobileDriveService.getTracks();
      const snap = mobileDriveService.getSnapshot();
      return {
        isPackaged: true,
        musicDir: snap.connected ? 'Google Drive / Music' : null,
        portableDataDir: 'iPhone Documents / tonedial_data',
        localDataDir: 'iPhone Preferences',
        converterPath: null,
        mediaBaseUrl: 'capacitor-native',
        mediaToken: 'native',
        tracks,
        userData: mobileDriveService.getUserData(),
        localConfig,
        stats: {
          cachedLyrics: 0,
          cachedCovers: 0
        }
      };
    },

    scanLibrary: async () => {
      const tracks = await mobileDriveService.syncFromDrive();
      const progress: ScanProgress = {
        scanned: tracks.length,
        total: tracks.length,
        added: 0,
        done: true
      };
      for (const cb of scanListeners) cb(progress);
      return {
        musicDir: mobileDriveService.getSnapshot().connected ? 'Google Drive / Music' : null,
        tracks,
        changed: true
      };
    },

    updateTrackDuration: async () => {},

    updateTrackMetadata: async () => {
      throw new Error('Chỉnh sửa ID3 MP3 trực tiếp chỉ hỗ trợ trên bản ToneDial PC.');
    },

    deleteTrack: async () => {
      throw new Error('Xóa file MP3 trên Drive chỉ hỗ trợ trên bản ToneDial PC.');
    },

    showInExplorer: async () => ({ ok: false }),

    onScanProgress: cb => {
      scanListeners.add(cb);
      return () => {
        scanListeners.delete(cb);
      };
    },

    getLyrics: track => mobileDriveService.getLyrics(track),

    searchLyrics: async query => {
      try {
        const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`);
        if (!res.ok) return [];
        const list = (await res.json()) as any[];
        return list.slice(0, 15).map(item => ({
          id: Number(item.id || 0),
          trackName: String(item.trackName || ''),
          artistName: String(item.artistName || ''),
          albumName: String(item.albumName || ''),
          duration: Number(item.duration || 0),
          hasSynced: Boolean(item.syncedLyrics),
          syncedLyrics: String(item.syncedLyrics || ''),
          plainLyrics: String(item.plainLyrics || '')
        }));
      } catch {
        return [];
      }
    },

    saveCustomLyrics: (trackFile, payload) =>
      mobileDriveService.saveCustomLyrics(trackFile, payload),

    translateLyrics: async (_track, payload) => payload,

    clearLyricsCache: async () => {},

    generateAiLyrics: async () => {
      throw new Error('AI tạo LRC yêu cầu chạy trên bản ToneDial PC.');
    },

    getCoverUrl: track => mobileDriveService.getCoverUrl(track),

    toggleFavorite: file =>
      mobileDriveService.updateUserData(ud => {
        const exists = ud.favorites.includes(file);
        ud.favorites = exists
          ? ud.favorites.filter(f => f !== file)
          : [file, ...ud.favorites];
        return ud;
      }),

    createPlaylist: name =>
      mobileDriveService.updateUserData(ud => {
        ud.playlists.push({
          id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: name.trim() || 'Playlist mới',
          createdAt: Date.now(),
          tracks: []
        });
        return ud;
      }),

    renamePlaylist: (id, name) =>
      mobileDriveService.updateUserData(ud => {
        ud.playlists = ud.playlists.map(p =>
          p.id === id ? { ...p, name: name.trim() || p.name } : p
        );
        return ud;
      }),

    deletePlaylist: id =>
      mobileDriveService.updateUserData(ud => {
        ud.playlists = ud.playlists.filter(p => p.id !== id);
        return ud;
      }),

    addTrackToPlaylist: (id, file) =>
      mobileDriveService.updateUserData(ud => {
        ud.playlists = ud.playlists.map(p =>
          p.id === id && !p.tracks.includes(file)
            ? { ...p, tracks: [...p.tracks, file] }
            : p
        );
        return ud;
      }),

    removeTrackFromPlaylist: (id, file) =>
      mobileDriveService.updateUserData(ud => {
        ud.playlists = ud.playlists.map(p =>
          p.id === id ? { ...p, tracks: p.tracks.filter(f => f !== file) } : p
        );
        return ud;
      }),

    recordPlay: file =>
      mobileDriveService.updateUserData(ud => {
        ud.playCounts[file] = (ud.playCounts[file] || 0) + 1;
        ud.recent = [{ file, playedAt: Date.now() }, ...ud.recent.filter(r => r.file !== file)].slice(
          0,
          60
        );
        return ud;
      }),

    setLyricOffset: (file, offset) =>
      mobileDriveService.updateUserData(ud => {
        ud.lyricOffsets[file] = Math.round(offset * 100) / 100;
        return ud;
      }),

    updateLocalConfig: patch => saveLocalConfig(patch),

    selectMusicDir: async () => null,

    resetMusicDir: async () => ({
      musicDir: 'Google Drive / Music',
      tracks: mobileDriveService.getTracks()
    }),

    openConverter: async () => ({ ok: false, error: 'Music Converter chỉ hỗ trợ trên Windows' }),

    openFolder: async () => {},

    getStats: async () => ({
      cachedLyrics: 0,
      cachedCovers: 0
    }),

    getConverterState: async () => ({
      status: 'idle',
      stage: '',
      progress: 0,
      logs: [],
      saveDir: '',
      postProcessAvailable: false,
      error: null
    }),

    startConverter: async () => ({
      ok: false,
      error: 'Trình tải nhạc yt-dlp chỉ chạy trên Windows PC.'
    }),

    syncConverterSession: async () => ({ ok: false }),

    cancelConverter: async () => ({ ok: true }),

    onConverterProgress: () => () => {},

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

  window.toneDialApi = mobileApi;
  return true;
}
