export interface Track {
  file: string;
  prefix: string;
  isFeaturedArtist: boolean;
  title: string;
  artist: string;
  genre: string;
  duration: number;
  size: number;
  mtimeMs: number;
}

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  tracks: string[];
}

export interface RecentPlay {
  file: string;
  playedAt: number;
}

export interface UserData {
  version: number;
  favorites: string[];
  playlists: Playlist[];
  playCounts: Record<string, number>;
  recent: RecentPlay[];
  lyricOffsets: Record<string, number>;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface LocalConfig {
  customMusicDir: string;
  volume: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  showRomanization?: boolean;
  showTranslation?: boolean;
  karaokeMode?: boolean;
  autoMiniPlayer?: boolean;
  gear5Mode?: boolean;
  aiLyricsProvider?: 'gemini' | 'groq';
  geminiApiKey?: string;
  groqApiKey?: string;
}

export interface AiSyncResult {
  lrcText: string;
  providerUsed: 'gemini' | 'groq' | 'groq+gemini';
  lineCount: number;
  changedCount?: number;
  referenceSource?: string | null;
}

export interface LyricWord {
  start: number;
  end: number;
  text: string;
}

export interface LyricLine {
  time: number;
  endTime?: number;
  text: string;
  words?: LyricWord[];
  romanized?: string;
  translated?: string;
}

export interface PlainLyricLine {
  text: string;
  romanized?: string;
  translated?: string;
}

export interface LyricsPayload {
  status: 'found' | 'not_found';
  source: string;
  lrclibId?: number | null;
  matchedTitle?: string;
  matchedArtist?: string;
  matchedDuration?: number;
  synced: boolean;
  wordSynced?: boolean;
  rawLrc?: string;
  rawYrc?: string;
  lines: LyricLine[];
  plainText: string;
  plainLines?: PlainLyricLine[];
  hasRomanization?: boolean;
  canTranslate?: boolean;
  hasTranslation?: boolean;
  fetchedAt: number;
}

export interface LyricSearchCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  hasSynced: boolean;
  hasWordSync?: boolean;
  yrcLyrics?: string;
  syncedLyrics: string;
  plainLyrics: string;
}

export interface ScanProgress {
  scanned: number;
  total: number;
  added: number;
  done: boolean;
}

export interface BootstrapData {
  isPackaged: boolean;
  musicDir: string | null;
  portableDataDir: string;
  localDataDir: string;
  converterPath: string | null;
  mediaBaseUrl: string;
  mediaToken: string;
  tracks: Track[];
  userData: UserData;
  localConfig: LocalConfig;
  stats: {
    cachedLyrics: number;
    cachedCovers: number;
  };
}

export type ViewRoute =
  | { type: 'home' }
  | { type: 'library'; genre?: string }
  | { type: 'artists' }
  | { type: 'artist-detail'; artist: string }
  | { type: 'favorites' }
  | { type: 'playlist'; id: string }
  | { type: 'converter' }
  | { type: 'settings' };

export interface ConverterState {
  status: 'idle' | 'running' | 'done' | 'error';
  stage: string;
  progress: number;
  logs: string[];
  saveDir: string;
  postProcessAvailable: boolean;
  error: string | null;
}

export interface ConverterStartOptions {
  url: string;
  count?: number;
  moveToDrive?: boolean;
}

export interface MiniPlayerState {
  hasTrack: boolean;
  title: string;
  artist: string;
  coverUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  isPlaying: boolean;
  time: number;
  duration: number;
  lyricLine?: string;
  lyricTranslation?: string;
}

export type MiniCommand =
  | { type: 'play-pause' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'seek'; time: number }
  | { type: 'restore' }
  | { type: 'close' };

export type RightPanelMode = 'lyrics' | 'queue' | null;

export interface TrackMetadataPatch {
  title: string;
  artist: string;
  genre: string;
  customCoverDataUrl?: string;
  refreshCoverAndLyrics?: boolean;
}

export interface TrackMetadataUpdateResult {
  track: Track;
  coverUrl: string | null;
  clearedCaches: boolean;
}

export interface ToneDialApi {
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onMaximizedChange: (cb: (isMax: boolean) => void) => () => void;
  getBootstrap: () => Promise<BootstrapData>;
  scanLibrary: () => Promise<{ musicDir: string | null; tracks: Track[]; changed?: boolean }>;
  updateTrackDuration: (file: string, duration: number) => Promise<void>;
  updateTrackMetadata: (
    file: string,
    patch: TrackMetadataPatch
  ) => Promise<TrackMetadataUpdateResult>;
  deleteTrack: (file: string) => Promise<{ ok: boolean; file: string; userData: UserData }>;
  showInExplorer: (file: string) => Promise<{ ok: boolean }>;
  onScanProgress: (cb: (progress: ScanProgress) => void) => () => void;
  getLyrics: (track: Track) => Promise<LyricsPayload | null>;
  searchLyrics: (query: string) => Promise<LyricSearchCandidate[]>;
  saveCustomLyrics: (
    trackFile: string,
    payload: {
      lrclibCandidate?: LyricSearchCandidate;
      text?: string;
      matchedTitle?: string;
      matchedArtist?: string;
      instrumental?: boolean;
    }
  ) => Promise<LyricsPayload>;
  translateLyrics: (track: Track, payload: LyricsPayload) => Promise<LyricsPayload>;
  clearLyricsCache: (trackFile: string) => Promise<void>;
  generateAiLyrics: (
    track: Track,
    rawText?: string,
    referenceUrl?: string
  ) => Promise<AiSyncResult>;
  getCoverUrl: (track: Track) => Promise<string | null>;
  toggleFavorite: (file: string) => Promise<UserData>;
  createPlaylist: (name: string) => Promise<UserData>;
  renamePlaylist: (id: string, name: string) => Promise<UserData>;
  deletePlaylist: (id: string) => Promise<UserData>;
  addTrackToPlaylist: (id: string, file: string) => Promise<UserData>;
  removeTrackFromPlaylist: (id: string, file: string) => Promise<UserData>;
  recordPlay: (file: string) => Promise<UserData>;
  setLyricOffset: (file: string, offset: number) => Promise<UserData>;
  updateLocalConfig: (patch: Partial<LocalConfig>) => Promise<LocalConfig>;
  selectMusicDir: () => Promise<{ musicDir: string | null; tracks: Track[] } | null>;
  resetMusicDir: () => Promise<{ musicDir: string | null; tracks: Track[] }>;
  openConverter: () => Promise<{ ok: boolean; error?: string }>;
  openFolder: (dirPath: string) => Promise<void>;
  getStats: () => Promise<{ cachedLyrics: number; cachedCovers: number }>;
  getConverterState: () => Promise<ConverterState>;
  startConverter: (
    options: ConverterStartOptions
  ) => Promise<{ ok: boolean; movedToDrive?: boolean; cancelled?: boolean; error?: string }>;
  syncConverterSession: () => Promise<{ ok: boolean; error?: string }>;
  cancelConverter: () => Promise<{ ok: boolean }>;
  onConverterProgress: (cb: (state: ConverterState) => void) => () => void;
  openMiniPlayer: () => Promise<{ ok: boolean }>;
  restoreMainWindow: () => Promise<{ ok: boolean }>;
  closeMiniPlayer: () => Promise<{ ok: boolean }>;
  pushMiniState: (state: MiniPlayerState) => void;
  getMiniState: () => Promise<MiniPlayerState | null>;
  onMiniState: (cb: (state: MiniPlayerState) => void) => () => void;
  onMiniReveal: (cb: (revealed: boolean) => void) => () => void;
  sendMiniCommand: (cmd: MiniCommand) => Promise<void>;
  onMiniCommand: (cb: (cmd: MiniCommand) => void) => () => void;
  onMediaCommand: (cb: (cmd: 'play-pause' | 'next' | 'prev') => void) => () => void;
  notifyAppReady: () => void;
}

declare global {
  interface Window {
    toneDialApi: ToneDialApi;
  }
}
