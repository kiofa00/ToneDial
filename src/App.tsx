import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, Trash2 } from 'lucide-react';
import {
  BootstrapData,
  LyricsPayload,
  MiniCommand,
  MiniPlayerState,
  RightPanelMode,
  ScanProgress,
  Track,
  TrackMetadataPatch,
  UserData,
  ViewRoute
} from './types';
import {
  DEFAULT_PALETTE,
  TrackPalette,
  extractDominantPalette,
  getFallbackPalette
} from './utils/text';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { HomeView } from './components/HomeView';
import { TrackListView } from './components/TrackListView';
import { ArtistsView } from './components/ArtistsView';
import { LyricsPanel } from './components/LyricsPanel';
import { PlayerBar } from './components/PlayerBar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MiniPlayerIsland } from './components/MiniPlayerIsland';
import { playDrumsOfLiberation } from './utils/drumsOfLiberation';
import { IS_CAPACITOR_NATIVE } from './mobile/toneDialNative';
import { mobileDriveService } from './mobile/googleDriveService';

const ImmersiveLyricsView = lazy(() =>
  import('./components/ImmersiveLyricsView').then(m => ({ default: m.ImmersiveLyricsView }))
);
const LyricsEditorModal = lazy(() =>
  import('./components/LyricsEditorModal').then(m => ({ default: m.LyricsEditorModal }))
);
const TrackEditModal = lazy(() =>
  import('./components/TrackEditModal').then(m => ({ default: m.TrackEditModal }))
);
const PlaylistModal = lazy(() =>
  import('./components/PlaylistModal').then(m => ({ default: m.PlaylistModal }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then(m => ({ default: m.SettingsView }))
);
const ConverterView = lazy(() =>
  import('./components/ConverterView').then(m => ({ default: m.ConverterView }))
);

const GEAR5_PALETTE: TrackPalette = {
  primary: '#f8fafc',
  secondary: '#cbd5e1',
  accent: '#fef3c7'
};

const IS_ELECTRON =
  typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);

export function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [musicDir, setMusicDir] = useState<string | null>(null);
  const [userData, setUserData] = useState<UserData>({
    version: 1,
    favorites: [],
    playlists: [],
    playCounts: {},
    recent: [],
    lyricOffsets: {}
  });
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [stats, setStats] = useState({ cachedLyrics: 0, cachedCovers: 0 });

  const [history, setHistory] = useState<ViewRoute[]>([{ type: 'home' }]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [rightPanel, setRightPanel] = useState<RightPanelMode>(() =>
    typeof window !== 'undefined' && (window.innerWidth < 900 || IS_CAPACITOR_NATIVE)
      ? null
      : 'lyrics'
  );
  const [driveNeedsAuth, setDriveNeedsAuth] = useState<boolean>(() =>
    IS_CAPACITOR_NATIVE ? !mobileDriveService.getSnapshot().connected : false
  );
  const [immersiveOpen, setImmersiveOpen] = useState(false);

  useEffect(() => {
    if (!IS_CAPACITOR_NATIVE) return;
    return mobileDriveService.subscribe(snap => setDriveNeedsAuth(!snap.connected));
  }, []);

  const [coverMap, setCoverMap] = useState<Record<string, string>>({});
  const requestedCoversRef = useRef<Set<string>>(new Set());
  const translationAttemptedRef = useRef<string | null>(null);
  const [palette, setPalette] = useState<TrackPalette>(DEFAULT_PALETTE);

  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsEditorOpen, setLyricsEditorOpen] = useState(false);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [deletingTrack, setDeletingTrack] = useState<Track | null>(null);
  const [deleteInProgress, setDeleteInProgress] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showRomanization, setShowRomanization] = useState(true);
  const [showTranslation, setShowTranslation] = useState(true);
  const [translationLoading, setTranslationLoading] = useState(false);
  const [karaokeMode, setKaraokeMode] = useState(true);
  const [gear5Mode, setGear5Mode] = useState(false);
  const [webMiniOpen, setWebMiniOpen] = useState(false);
  const [webMiniState, setWebMiniState] = useState<MiniPlayerState | null>(null);

  const [playlistModal, setPlaylistModal] = useState<{
    open: boolean;
    mode: 'create' | 'rename';
    playlistId?: string;
    initialName?: string;
  }>({ open: false, mode: 'create' });

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const route = history[historyIndex] || { type: 'home' };

  const navigate = useCallback((nextRoute: ViewRoute) => {
    setHistoryIndex(idx => {
      setHistory(prev => [...prev.slice(0, idx + 1), nextRoute]);
      return idx + 1;
    });
  }, []);

  const handleBack = useCallback(() => setHistoryIndex(i => Math.max(0, i - 1)), []);
  const handleForward = useCallback(
    () => setHistoryIndex(i => Math.min(history.length - 1, i + 1)),
    [history.length]
  );

  const handleSearchChange = useCallback(
    (q: string) => {
      setSearchQuery(q);
      if (q.trim() && (route.type === 'home' || route.type === 'settings')) {
        navigate({ type: 'library' });
      }
    },
    [route.type, navigate]
  );

  useEffect(() => {
    const unsubProgress = window.toneDialApi.onScanProgress(p => {
      setScanProgress(p);
    });

    window.toneDialApi.getBootstrap().then(data => {
      setBootstrap(data);
      setTracks(data.tracks);
      setMusicDir(data.musicDir);
      setUserData(data.userData);
      setStats(data.stats);
      setShowRomanization(data.localConfig.showRomanization ?? true);
      setShowTranslation(data.localConfig.showTranslation ?? true);
      setKaraokeMode(data.localConfig.karaokeMode ?? true);
      setGear5Mode(Boolean(data.localConfig.gear5Mode));

      window.toneDialApi
        .scanLibrary()
        .then(res => {
          setMusicDir(res.musicDir);
          if (res.changed !== false || res.tracks.length !== data.tracks.length) {
            setTracks(res.tracks);
          }
          if (IS_CAPACITOR_NATIVE) {
            window.toneDialApi
              .getBootstrap()
              .then(latest => setUserData(latest.userData))
              .catch(() => {});
          }
        })
        .catch(() => {});

      setTimeout(() => {
        window.toneDialApi.getStats().then(setStats).catch(() => {});
      }, 1200);

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.toneDialApi.notifyAppReady();
        });
      });
    }).catch(() => {
      window.toneDialApi.notifyAppReady();
    });

    return () => unsubProgress();
  }, []);

  const handleRecordPlay = useCallback((file: string) => {
    window.toneDialApi.recordPlay(file).then(setUserData).catch(() => {});
  }, []);

  const handleConfigChange = useCallback(
    (patch: Partial<BootstrapData['localConfig']>) => {
      window.toneDialApi.updateLocalConfig(patch).catch(() => {});
    },
    []
  );

  const recentFiles = useMemo(() => userData.recent.map(r => r.file), [userData.recent]);

  const player = useAudioPlayer({
    mediaBaseUrl: bootstrap?.mediaBaseUrl || '',
    mediaToken: bootstrap?.mediaToken || '',
    initialVolume: bootstrap?.localConfig.volume ?? 0.85,
    initialShuffle: bootstrap?.localConfig.shuffle ?? false,
    initialRepeat: bootstrap?.localConfig.repeatMode ?? 'off',
    initialRate: bootstrap?.localConfig.playbackRate ?? 1,
    coverMap,
    recentFiles,
    onRecordPlay: handleRecordPlay,
    onConfigChange: handleConfigChange
  });

  const requestCover = useCallback((track: Track) => {
    if (!track || requestedCoversRef.current.has(track.file)) return;
    requestedCoversRef.current.add(track.file);
    window.toneDialApi
      .getCoverUrl(track)
      .then(url => {
        if (url) {
          setCoverMap(prev => ({ ...prev, [track.file]: url }));
        }
      })
      .catch(() => {});
  }, []);

  const activePalette = gear5Mode ? GEAR5_PALETTE : palette;

  useEffect(() => {
    const track = player.currentTrack;
    if (!track) {
      setLyrics(null);
      setPalette(DEFAULT_PALETTE);
      return;
    }

    requestCover(track);
    setAiError(null);

    let cancelled = false;
    setLyricsLoading(true);
    window.toneDialApi
      .getLyrics(track)
      .then(res => {
        if (!cancelled) setLyrics(res);
      })
      .catch(() => {
        if (!cancelled) setLyrics(null);
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [player.currentTrack?.file, requestCover]);

  useEffect(() => {
    const track = player.currentTrack;
    if (
      !track ||
      !showTranslation ||
      !lyrics ||
      lyrics.status !== 'found' ||
      !lyrics.canTranslate ||
      lyrics.hasTranslation
    ) {
      setTranslationLoading(false);
      return;
    }

    const attemptKey = `${track.file}::${lyrics.source || ''}::${lyrics.fetchedAt || lyrics.lines.length}`;
    if (translationAttemptedRef.current === attemptKey) {
      return;
    }
    translationAttemptedRef.current = attemptKey;

    let cancelled = false;
    let settledSuccess = false;
    setTranslationLoading(true);
    window.toneDialApi
      .translateLyrics(track, lyrics)
      .then(translated => {
        if (!cancelled && translated) {
          if (translated.hasTranslation || translated.canTranslate === false) {
            settledSuccess = true;
          }
          setLyrics(translated);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!settledSuccess && translationAttemptedRef.current === attemptKey) {
          translationAttemptedRef.current = null;
        }
        if (!cancelled) setTranslationLoading(false);
      });

    return () => {
      cancelled = true;
      if (!settledSuccess && translationAttemptedRef.current === attemptKey) {
        translationAttemptedRef.current = null;
      }
    };
  }, [player.currentTrack?.file, lyrics, showTranslation]);

  useEffect(() => {
    const track = player.currentTrack;
    if (!track) {
      setPalette(DEFAULT_PALETTE);
      return;
    }
    const fallback = getFallbackPalette(`${track.artist}-${track.title}`, track.genre);
    const url = coverMap[track.file];
    if (!url) {
      setPalette(fallback);
      return;
    }
    let cancelled = false;
    extractDominantPalette(url)
      .then(extracted => {
        if (!cancelled) {
          setPalette(extracted || fallback);
        }
      })
      .catch(() => {
        if (!cancelled) setPalette(fallback);
      });
    return () => {
      cancelled = true;
    };
  }, [player.currentTrack?.file, coverMap]);

  // Keyboard shortcuts (zero dependency on currentTime!)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === 'Escape') {
        if (lyricsEditorOpen) setLyricsEditorOpen(false);
        else if (immersiveOpen) setImmersiveOpen(false);
        return;
      }

      if (isInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        player.togglePlayPause();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowRight') {
        e.preventDefault();
        player.handleNext();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowLeft') {
        e.preventDefault();
        player.handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        player.seekBy(5);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        player.seekBy(-5);
      } else if (e.key.toLowerCase() === 'm') {
        player.toggleMute();
      } else if (e.key.toLowerCase() === 'l') {
        setRightPanel(p => (p === 'lyrics' ? null : 'lyrics'));
      } else if (e.key.toLowerCase() === 'f' && player.currentTrack) {
        setImmersiveOpen(o => !o);
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    player.togglePlayPause,
    player.handleNext,
    player.handlePrev,
    player.seekBy,
    player.toggleMute,
    player.currentTrack,
    immersiveOpen,
    lyricsEditorOpen
  ]);

  const favoritesSet = useMemo(() => new Set(userData.favorites), [userData.favorites]);
  const allGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tracks) {
      counts.set(t.genre, (counts.get(t.genre) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([g]) => g);
  }, [tracks]);

  const trackByFile = useMemo(() => {
    const m = new Map<string, Track>();
    for (const t of tracks) m.set(t.file, t);
    return m;
  }, [tracks]);

  const handleToggleFavorite = useCallback((file: string) => {
    window.toneDialApi.toggleFavorite(file).then(setUserData).catch(() => {});
  }, []);

  const handleToggleCurrentFavorite = useCallback(() => {
    if (player.currentTrack) {
      handleToggleFavorite(player.currentTrack.file);
    }
  }, [player.currentTrack, handleToggleFavorite]);

  const handleRetryLyrics = useCallback(async () => {
    const t = player.currentTrack;
    if (!t) return;
    setLyricsLoading(true);
    try {
      await window.toneDialApi.clearLyricsCache(t.file);
      const res = await window.toneDialApi.getLyrics(t);
      setLyrics(res);
    } finally {
      setLyricsLoading(false);
    }
  }, [player.currentTrack]);

  const handleRemoveLyrics = useCallback(async () => {
    const t = player.currentTrack;
    if (!t) return;
    setLyricsLoading(true);
    try {
      const removed = await window.toneDialApi.saveCustomLyrics(t.file, {
        text: '',
        instrumental: true
      });
      setLyrics(removed);
      window.toneDialApi.getStats().then(setStats).catch(() => {});
    } finally {
      setLyricsLoading(false);
    }
  }, [player.currentTrack]);

  const handleShowInExplorer = useCallback((track: Track) => {
    window.toneDialApi.showInExplorer(track.file).catch(() => {});
  }, []);

  const handleRescan = useCallback(async () => {
    const res = await window.toneDialApi.scanLibrary();
    setMusicDir(res.musicDir);
    setTracks(res.tracks);
    if (IS_CAPACITOR_NATIVE) {
      const latest = await window.toneDialApi.getBootstrap().catch(() => null);
      if (latest) {
        setBootstrap(latest);
        setUserData(latest.userData);
      }
    }
    const s = await window.toneDialApi.getStats();
    setStats(s);
  }, []);

  const handleAddToPlaylist = useCallback((plId: string, file: string) => {
    window.toneDialApi.addTrackToPlaylist(plId, file).then(setUserData);
  }, []);

  const handleSelectGenre = useCallback(
    (g: string | undefined) => navigate({ type: 'library', genre: g }),
    [navigate]
  );

  const handleSelectArtist = useCallback(
    (artist: string) => navigate({ type: 'artist-detail', artist }),
    [navigate]
  );

  const handleCreatePlaylist = useCallback(
    () => setPlaylistModal({ open: true, mode: 'create' }),
    []
  );

  const handleOpenConverter = useCallback(() => {
    navigate({ type: 'converter' });
  }, [navigate]);

  const handleOpenImmersive = useCallback(() => setImmersiveOpen(true), []);
  const handleCloseImmersive = useCallback(() => setImmersiveOpen(false), []);
  const handleOpenEditor = useCallback(() => setLyricsEditorOpen(true), []);
  const handleCloseEditor = useCallback(() => setLyricsEditorOpen(false), []);

  const handleMiniCommand = useCallback(
    (cmd: MiniCommand) => {
      if (cmd.type === 'play-pause') player.togglePlayPause();
      else if (cmd.type === 'next') player.handleNext();
      else if (cmd.type === 'prev') player.handlePrev();
      else if (cmd.type === 'seek') player.seekTo(cmd.time);
      else if (cmd.type === 'restore' || cmd.type === 'close') {
        if (IS_ELECTRON) {
          if (cmd.type === 'restore') window.toneDialApi.restoreMainWindow().catch(() => {});
          else window.toneDialApi.closeMiniPlayer().catch(() => {});
        } else {
          setWebMiniOpen(false);
        }
      }
    },
    [player]
  );

  const handleOpenMiniPlayer = useCallback(() => {
    if (IS_ELECTRON) {
      window.toneDialApi.openMiniPlayer().catch(() => {});
    } else {
      setWebMiniOpen(prev => !prev);
    }
  }, []);

  useEffect(() => {
    return window.toneDialApi.onMiniCommand(cmd => {
      handleMiniCommand(cmd);
    });
  }, [handleMiniCommand]);

  useEffect(() => {
    const track = player.currentTrack;
    const coverUrl = track ? coverMap[track.file] : undefined;
    const findActiveLyric = (t: number) => {
      if (!lyrics || !lyrics.synced || lyrics.lines.length === 0) return {};
      let active = lyrics.lines[0];
      if (t + 0.12 < active.time) return {};
      for (let i = 0; i < lyrics.lines.length; i++) {
        if (lyrics.lines[i].time <= t + 0.12) active = lyrics.lines[i];
        else break;
      }
      return {
        lyricLine: active.text || undefined,
        lyricTranslation: showTranslation ? active.translated : undefined
      };
    };

    const buildSnapshot = (t: number, d: number): MiniPlayerState => {
      const lyr = findActiveLyric(t);
      return {
        hasTrack: Boolean(track),
        title: track?.title || 'ToneDial',
        artist: track?.artist || 'Chọn bài hát để phát nhạc',
        coverUrl,
        primaryColor: activePalette.primary,
        secondaryColor: activePalette.secondary,
        isPlaying: player.isPlaying,
        time: t,
        duration: d || player.duration || track?.duration || 0,
        lyricLine: lyr.lyricLine,
        lyricTranslation: lyr.lyricTranslation
      };
    };

    let lastPushMs = 0;
    let lastLyricText = '';
    const emitNow = (t: number, d: number, force = false) => {
      const snap = buildSnapshot(t, d);
      const now = performance.now();
      const lyricChanged = (snap.lyricLine || '') !== lastLyricText;
      if (!force && !lyricChanged && now - lastPushMs < 180) return;
      lastPushMs = now;
      lastLyricText = snap.lyricLine || '';
      if (IS_ELECTRON) {
        window.toneDialApi.pushMiniState(snap);
      } else if (webMiniOpen) {
        setWebMiniState(snap);
      }
    };

    let latestT = 0;
    let latestD = player.duration || 0;
    const unsub = player.subscribeTime((t, d) => {
      latestT = t;
      latestD = d;
      emitNow(t, d, false);
    });

    emitNow(latestT, latestD, true);
    return () => unsub();
  }, [
    player.currentTrack,
    player.isPlaying,
    player.duration,
    player.subscribeTime,
    coverMap,
    activePalette.primary,
    activePalette.secondary,
    lyrics,
    showTranslation,
    webMiniOpen
  ]);

  const handleToggleRomanization = useCallback(() => {
    setShowRomanization(prev => {
      const next = !prev;
      window.toneDialApi.updateLocalConfig({ showRomanization: next }).catch(() => {});
      return next;
    });
  }, []);

  const handleToggleTranslation = useCallback(() => {
    setShowTranslation(prev => {
      const next = !prev;
      if (next) {
        translationAttemptedRef.current = null;
      }
      window.toneDialApi.updateLocalConfig({ showTranslation: next }).catch(() => {});
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('gear5-theme', gear5Mode);
    return () => {
      document.documentElement.classList.remove('gear5-theme');
    };
  }, [gear5Mode]);

  const handleToggleGear5 = useCallback(() => {
    setGear5Mode(prev => {
      const next = !prev;
      if (next) {
        playDrumsOfLiberation();
      }
      window.toneDialApi.updateLocalConfig({ gear5Mode: next }).catch(() => {});
      return next;
    });
  }, []);

  const handleToggleKaraokeMode = useCallback(() => {
    setKaraokeMode(prev => {
      const next = !prev;
      window.toneDialApi.updateLocalConfig({ karaokeMode: next }).catch(() => {});
      return next;
    });
  }, []);

  const handleSelectMusicDir = useCallback(async () => {
    const res = await window.toneDialApi.selectMusicDir();
    if (res) {
      setMusicDir(res.musicDir);
      setTracks(res.tracks);
    }
  }, []);

  const handleSaveAiConfig = useCallback(
    async (patch: {
      aiLyricsProvider: 'gemini' | 'groq';
      geminiApiKey: string;
      groqApiKey: string;
    }) => {
      const updated = await window.toneDialApi.updateLocalConfig(patch);
      setBootstrap(prev => (prev ? { ...prev, localConfig: updated } : prev));
    },
    []
  );

  const handleAiGenerateLyrics = useCallback(async () => {
    const track = player.currentTrack;
    if (!track) return;
    const cfg = bootstrap?.localConfig;
    const hasKey = Boolean(cfg?.geminiApiKey?.trim() || cfg?.groqApiKey?.trim());
    if (!hasKey) {
      setImmersiveOpen(false);
      navigate({ type: 'settings' });
      return;
    }
    setAiGenerating(true);
    setAiError(null);
    try {
      const rawHint =
        lyrics?.plainText && !lyrics?.synced ? lyrics.plainText : '';
      const res = await window.toneDialApi.generateAiLyrics(track, rawHint);
      const saved = await window.toneDialApi.saveCustomLyrics(track.file, {
        text: res.lrcText,
        matchedTitle: track.title,
        matchedArtist: track.artist
      });
      setLyrics(saved);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Không thể tạo lời LRC bằng AI.';
      setAiError(raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, ''));
    } finally {
      setAiGenerating(false);
    }
  }, [player.currentTrack, bootstrap?.localConfig, lyrics, navigate]);

  const handleSaveTrackMetadata = useCallback(
    async (file: string, patch: TrackMetadataPatch) => {
      const res = await window.toneDialApi.updateTrackMetadata(file, patch);
      const updated = res.track;
      setTracks(prev => {
        const next = prev.map(t => (t.file === file ? updated : t));
        next.sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
        return next;
      });
      player.updateTrackInQueues(updated);

      if (res.coverUrl) {
        setCoverMap(prev => ({ ...prev, [file]: res.coverUrl as string }));
      } else if (res.clearedCaches) {
        requestedCoversRef.current.delete(file);
        setCoverMap(prev => {
          const copy = { ...prev };
          delete copy[file];
          return copy;
        });
        requestCover(updated);
        if (player.currentTrack?.file === file) {
          setLyricsLoading(true);
          window.toneDialApi
            .getLyrics(updated)
            .then(setLyrics)
            .catch(() => {})
            .finally(() => setLyricsLoading(false));
        }
      }
      window.toneDialApi.getStats().then(setStats).catch(() => {});
    },
    [player, requestCover]
  );

  const handleRequestDeleteTrack = useCallback((track: Track) => {
    setDeleteError(null);
    setDeletingTrack(track);
  }, []);

  const handleConfirmDeleteTrack = useCallback(async () => {
    if (!deletingTrack || deleteInProgress) return;
    const file = deletingTrack.file;
    const wasPlayingThis = player.currentTrack?.file === file;
    setDeleteInProgress(true);
    setDeleteError(null);
    try {
      player.removeTrackByFile(file);
      if (wasPlayingThis) {
        await new Promise(r => setTimeout(r, 140));
      }
      const res = await window.toneDialApi.deleteTrack(file);
      setTracks(prev => prev.filter(t => t.file !== file));
      if (res && res.userData) {
        setUserData(res.userData);
      }
      requestedCoversRef.current.delete(file);
      setCoverMap(prev => {
        const copy = { ...prev };
        delete copy[file];
        return copy;
      });
      if (wasPlayingThis) {
        setLyrics(null);
        setImmersiveOpen(false);
      }
      setDeletingTrack(null);
      window.toneDialApi.getStats().then(setStats).catch(() => {});
    } catch (err: any) {
      setDeleteError(err?.message ? String(err.message) : 'Không thể xóa bài hát.');
    } finally {
      setDeleteInProgress(false);
    }
  }, [deletingTrack, deleteInProgress, player]);

  const handleResetMusicDir = useCallback(async () => {
    const res = await window.toneDialApi.resetMusicDir();
    setMusicDir(res.musicDir);
    setTracks(res.tracks);
  }, []);

  const artistTracks = useMemo(
    () => (route.type === 'artist-detail' ? tracks.filter(t => t.artist === route.artist) : []),
    [tracks, route]
  );

  const favTracks = useMemo(
    () => userData.favorites.map(f => trackByFile.get(f)).filter((t): t is Track => Boolean(t)),
    [userData.favorites, trackByFile]
  );

  const activePlaylist = useMemo(
    () =>
      route.type === 'playlist'
        ? userData.playlists.find(p => p.id === route.id) || null
        : null,
    [route, userData.playlists]
  );

  const plTracks = useMemo(
    () =>
      activePlaylist
        ? activePlaylist.tracks.map(f => trackByFile.get(f)).filter((t): t is Track => Boolean(t))
        : [],
    [activePlaylist, trackByFile]
  );

  const handleRemoveFromActivePlaylist = useCallback(
    (file: string) => {
      if (activePlaylist) {
        window.toneDialApi.removeTrackFromPlaylist(activePlaylist.id, file).then(setUserData);
      }
    },
    [activePlaylist]
  );

  const playlistHeaderActions = useMemo(() => {
    if (!activePlaylist) return undefined;
    return (
      <div className="flex items-center gap-1.5">
        <button
          onClick={() =>
            setPlaylistModal({
              open: true,
              mode: 'rename',
              playlistId: activePlaylist.id,
              initialName: activePlaylist.name
            })
          }
          title="Đổi tên playlist"
          className="p-2 rounded-full bg-white/[0.07] hover:bg-white/15 text-white/75 hover:text-white transition"
        >
          <Pencil size={14} />
        </button>
        <button
          onClick={async () => {
            const next = await window.toneDialApi.deletePlaylist(activePlaylist.id);
            setUserData(next);
            navigate({ type: 'home' });
          }}
          title="Xóa playlist"
          className="p-2 rounded-full bg-white/[0.07] hover:bg-rose-500/20 text-white/75 hover:text-rose-300 transition"
        >
          <Trash2 size={14} />
        </button>
      </div>
    );
  }, [activePlaylist, navigate]);

  const renderMainContent = () => {
    if (!bootstrap) {
      return (
        <div className="h-full flex items-center justify-center text-white/50 text-sm">
          Đang khởi tạo thư viện nhạc...
        </div>
      );
    }

    if (route.type === 'home') {
      return (
        <HomeView
          tracks={tracks}
          userData={userData}
          coverMap={coverMap}
          palette={palette}
          onRequestCover={requestCover}
          onPlayTracks={player.playTracks}
          onNavigate={navigate}
        />
      );
    }

    if (route.type === 'library') {
      return (
        <TrackListView
          title={route.genre ? `Thể loại: ${route.genre}` : 'Tất cả bài hát'}
          subtitle={musicDir || undefined}
          tracks={tracks}
          allGenres={allGenres}
          selectedGenre={route.genre}
          onSelectGenre={handleSelectGenre}
          searchQuery={searchQuery}
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          favoritesSet={favoritesSet}
          playCounts={userData.playCounts}
          playlists={userData.playlists}
          coverMap={coverMap}
          onRequestCover={requestCover}
          onPlayTracks={player.playTracks}
          onToggleFavorite={handleToggleFavorite}
          onAddToQueue={player.addToQueue}
          onAddToPlaylist={handleAddToPlaylist}
          onEditTrack={IS_CAPACITOR_NATIVE ? undefined : setEditingTrack}
          onDeleteTrack={IS_CAPACITOR_NATIVE ? undefined : handleRequestDeleteTrack}
          onShowInExplorer={IS_CAPACITOR_NATIVE ? undefined : handleShowInExplorer}
        />
      );
    }

    if (route.type === 'artists') {
      return (
        <ArtistsView
          tracks={tracks}
          searchQuery={searchQuery}
          coverMap={coverMap}
          onSelectArtist={handleSelectArtist}
        />
      );
    }

    if (route.type === 'artist-detail') {
      return (
        <TrackListView
          title={route.artist}
          subtitle="Nghệ sĩ"
          tracks={artistTracks}
          searchQuery={searchQuery}
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          favoritesSet={favoritesSet}
          playCounts={userData.playCounts}
          playlists={userData.playlists}
          coverMap={coverMap}
          onRequestCover={requestCover}
          onPlayTracks={player.playTracks}
          onToggleFavorite={handleToggleFavorite}
          onAddToQueue={player.addToQueue}
          onAddToPlaylist={handleAddToPlaylist}
          onEditTrack={IS_CAPACITOR_NATIVE ? undefined : setEditingTrack}
          onDeleteTrack={IS_CAPACITOR_NATIVE ? undefined : handleRequestDeleteTrack}
          onShowInExplorer={IS_CAPACITOR_NATIVE ? undefined : handleShowInExplorer}
        />
      );
    }

    if (route.type === 'favorites') {
      return (
        <TrackListView
          title="Bài hát yêu thích"
          tracks={favTracks}
          searchQuery={searchQuery}
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          favoritesSet={favoritesSet}
          playCounts={userData.playCounts}
          playlists={userData.playlists}
          coverMap={coverMap}
          onRequestCover={requestCover}
          onPlayTracks={player.playTracks}
          onToggleFavorite={handleToggleFavorite}
          onAddToQueue={player.addToQueue}
          onAddToPlaylist={handleAddToPlaylist}
          onEditTrack={IS_CAPACITOR_NATIVE ? undefined : setEditingTrack}
          onDeleteTrack={IS_CAPACITOR_NATIVE ? undefined : handleRequestDeleteTrack}
          onShowInExplorer={IS_CAPACITOR_NATIVE ? undefined : handleShowInExplorer}
        />
      );
    }

    if (route.type === 'playlist') {
      if (!activePlaylist) {
        return (
          <div className="h-full flex items-center justify-center text-white/50 text-sm">
            Playlist không tồn tại hoặc đã bị xóa.
          </div>
        );
      }
      return (
        <TrackListView
          title={activePlaylist.name}
          subtitle="Playlist cá nhân"
          tracks={plTracks}
          searchQuery={searchQuery}
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          favoritesSet={favoritesSet}
          playCounts={userData.playCounts}
          playlists={userData.playlists}
          coverMap={coverMap}
          onRequestCover={requestCover}
          onPlayTracks={player.playTracks}
          onToggleFavorite={handleToggleFavorite}
          onAddToQueue={player.addToQueue}
          onAddToPlaylist={handleAddToPlaylist}
          onRemoveFromPlaylist={handleRemoveFromActivePlaylist}
          onEditTrack={IS_CAPACITOR_NATIVE ? undefined : setEditingTrack}
          onDeleteTrack={IS_CAPACITOR_NATIVE ? undefined : handleRequestDeleteTrack}
          onShowInExplorer={IS_CAPACITOR_NATIVE ? undefined : handleShowInExplorer}
          headerActions={playlistHeaderActions}
        />
      );
    }

    if (route.type === 'converter') {
      return (
        <Suspense
          fallback={
            <div className="h-full flex items-center justify-center text-white/50 text-sm">
              Đang tải...
            </div>
          }
        >
          <ConverterView
            musicDir={musicDir}
            onDownloadCompleted={handleRescan}
          />
        </Suspense>
      );
    }

    return (
      <Suspense
        fallback={
          <div className="h-full flex items-center justify-center text-white/50 text-sm">
            Đang tải...
          </div>
        }
      >
        <SettingsView
          isPackaged={bootstrap.isPackaged}
          musicDir={musicDir}
          portableDataDir={bootstrap.portableDataDir}
          localDataDir={bootstrap.localDataDir}
          converterPath={bootstrap.converterPath}
          totalTracks={tracks.length}
          cachedLyrics={stats.cachedLyrics}
          cachedCovers={stats.cachedCovers}
          scanning={Boolean(scanProgress && !scanProgress.done)}
          aiLyricsProvider={bootstrap.localConfig.aiLyricsProvider || 'gemini'}
          geminiApiKey={bootstrap.localConfig.geminiApiKey || ''}
          groqApiKey={bootstrap.localConfig.groqApiKey || ''}
          allTrackFiles={tracks.map(t => t.file)}
          favoriteFiles={userData.favorites}
          onRescan={handleRescan}
          onSelectMusicDir={handleSelectMusicDir}
          onResetMusicDir={handleResetMusicDir}
          onOpenConverter={handleOpenConverter}
          onSaveAiConfig={handleSaveAiConfig}
        />
      </Suspense>
    );
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07080f] text-white relative overflow-hidden">
      {/* Apple Music-inspired Fluid Album Cover Background */}
      <AmbientBackdrop
        palette={activePalette}
        coverUrl={player.currentTrack ? coverMap[player.currentTrack.file] : undefined}
        intensity="subtle"
        isPlaying={player.isPlaying && !immersiveOpen}
        gear5Mode={gear5Mode}
        analyserRef={player.analyserRef}
      />

      <div
        className={`flex-1 flex flex-col overflow-hidden transition-opacity duration-200 ease-out ${
          immersiveOpen ? 'opacity-20 pointer-events-none' : 'opacity-100'
        }`}
      >
        <TitleBar
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          canGoBack={historyIndex > 0}
          canGoForward={historyIndex < history.length - 1}
          onBack={handleBack}
          onForward={handleForward}
          scanProgress={scanProgress}
          totalTracks={tracks.length}
          palette={activePalette}
          isPlaying={player.isPlaying}
          searchInputRef={searchInputRef}
          onOpenMiniPlayer={handleOpenMiniPlayer}
          miniOpen={!IS_ELECTRON && webMiniOpen}
          gear5Mode={gear5Mode}
          onToggleGear5={handleToggleGear5}
        />

        <div className="flex-1 flex overflow-hidden relative z-10">
          <Sidebar
            route={route}
            onNavigate={navigate}
            playlists={userData.playlists}
            favoritesCount={userData.favorites.length}
            palette={activePalette}
            onCreatePlaylist={handleCreatePlaylist}
            onOpenConverter={handleOpenConverter}
          />

          <main className="flex-1 min-w-0 @container overflow-hidden relative">
            <div className="h-full w-full overflow-hidden">{renderMainContent()}</div>
          </main>

          <LyricsPanel
            mode={rightPanel}
            onChangeMode={setRightPanel}
            currentTrack={player.currentTrack}
            subscribeTime={player.subscribeTime}
            lyrics={lyrics}
            lyricsLoading={lyricsLoading}
            showRomanization={showRomanization}
            onToggleRomanization={handleToggleRomanization}
            showTranslation={showTranslation}
            translationLoading={translationLoading}
            onToggleTranslation={handleToggleTranslation}
            karaokeMode={karaokeMode}
            onToggleKaraokeMode={handleToggleKaraokeMode}
            palette={activePalette}
            onSeek={player.seekTo}
            onOpenEditor={handleOpenEditor}
            onRetryLyrics={handleRetryLyrics}
            onRemoveLyrics={handleRemoveLyrics}
            aiGenerating={aiGenerating}
            aiError={aiError}
            onAiGenerateLyrics={handleAiGenerateLyrics}
            queue={player.queue}
            currentIndex={player.currentIndex}
            coverMap={coverMap}
            onRequestCover={requestCover}
            onPlayQueueIndex={player.playTrackFromQueue}
            onRemoveQueueIndex={player.removeFromQueue}
          />
        </div>

        <PlayerBar
          currentTrack={player.currentTrack}
          coverUrl={player.currentTrack ? coverMap[player.currentTrack.file] : undefined}
          palette={activePalette}
          isPlaying={player.isPlaying}
          subscribeTime={player.subscribeTime}
          duration={player.duration}
          volume={player.volume}
          isMuted={player.isMuted}
          shuffle={player.shuffle}
          repeatMode={player.repeatMode}
          playbackRate={player.playbackRate}
          isFavorite={player.currentTrack ? favoritesSet.has(player.currentTrack.file) : false}
          rightPanel={rightPanel}
          audioError={player.audioError}
          analyserRef={player.analyserRef}
          onTogglePlay={player.togglePlayPause}
          onNext={player.handleNext}
          onPrev={player.handlePrev}
          onSeek={player.seekTo}
          onVolumeChange={player.setVolume}
          onToggleMute={player.toggleMute}
          onToggleShuffle={player.toggleShuffle}
          onCycleRepeat={player.cycleRepeat}
          onChangeRate={player.setPlaybackRate}
          onToggleFavorite={handleToggleCurrentFavorite}
          onToggleRightPanel={setRightPanel}
          onOpenImmersive={handleOpenImmersive}
          onRequestCover={requestCover}
          onArtistClick={handleSelectArtist}
          onEditCurrentTrack={() => player.currentTrack && setEditingTrack(player.currentTrack)}
        />

        <MobileBottomNav
          route={route}
          onNavigate={navigate}
          favoritesCount={userData.favorites.length}
          palette={activePalette}
          driveNeedsAuth={driveNeedsAuth}
        />
      </div>

      <Suspense fallback={null}>
        <ImmersiveLyricsView
          open={immersiveOpen}
          onClose={handleCloseImmersive}
          track={player.currentTrack}
          coverUrl={player.currentTrack ? coverMap[player.currentTrack.file] : undefined}
          palette={activePalette}
          analyserRef={player.analyserRef}
          isPlaying={player.isPlaying}
          subscribeTime={player.subscribeTime}
          duration={player.duration}
          isFavorite={player.currentTrack ? favoritesSet.has(player.currentTrack.file) : false}
          lyrics={lyrics}
          lyricsLoading={lyricsLoading}
          showRomanization={showRomanization}
          onToggleRomanization={handleToggleRomanization}
          showTranslation={showTranslation}
          translationLoading={translationLoading}
          onToggleTranslation={handleToggleTranslation}
          karaokeMode={karaokeMode}
          onToggleKaraokeMode={handleToggleKaraokeMode}
          gear5Mode={gear5Mode}
          onTogglePlay={player.togglePlayPause}
          onNext={player.handleNext}
          onPrev={player.handlePrev}
          onSeek={player.seekTo}
          onToggleFavorite={handleToggleCurrentFavorite}
          onOpenEditor={handleOpenEditor}
          onRequestCover={requestCover}
          aiGenerating={aiGenerating}
          aiError={aiError}
          onAiGenerateLyrics={handleAiGenerateLyrics}
        />

        <LyricsEditorModal
          open={lyricsEditorOpen}
          track={player.currentTrack}
          currentLyrics={lyrics}
          aiProvider={bootstrap?.localConfig.aiLyricsProvider || 'gemini'}
          hasAiKey={Boolean(
            bootstrap?.localConfig.geminiApiKey?.trim() || bootstrap?.localConfig.groqApiKey?.trim()
          )}
          onOpenSettings={() => {
            setLyricsEditorOpen(false);
            setImmersiveOpen(false);
            navigate({ type: 'settings' });
          }}
          onClose={handleCloseEditor}
          onSaved={saved => setLyrics(saved)}
        />

        <TrackEditModal
          open={Boolean(editingTrack)}
          track={editingTrack}
          coverUrl={editingTrack ? coverMap[editingTrack.file] : undefined}
          allGenres={allGenres}
          onRequestCover={requestCover}
          onClose={() => setEditingTrack(null)}
          onSave={handleSaveTrackMetadata}
          onDelete={track => {
            setEditingTrack(null);
            handleRequestDeleteTrack(track);
          }}
        />
      </Suspense>

      {deletingTrack && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#121524]/95 border border-white/15 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center shrink-0 text-rose-300">
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white">Xác nhận xóa bài hát</h3>
                <p className="text-xs text-white/60 mt-1 leading-relaxed">
                  Bạn có chắc muốn xóa <b className="text-white">{deletingTrack.title}</b> ({deletingTrack.artist})?
                </p>
                <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-black/35 border border-white/10 text-[11px] font-mono text-white/70 break-all">
                  {deletingTrack.file}
                </div>
                <p className="text-[11px] text-white/50 mt-2 leading-relaxed">
                  File MP3 sẽ được chuyển vào Thùng rác Windows (Recycle Bin) và gỡ khỏi kho nhạc, playlist, yêu thích.
                </p>
              </div>
            </div>

            {deleteError && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                {deleteError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleteInProgress}
                onClick={() => {
                  setDeletingTrack(null);
                  setDeleteError(null);
                }}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleteInProgress}
                onClick={handleConfirmDeleteTrack}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
              >
                {deleteInProgress ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                <span>{deleteInProgress ? 'Đang xóa...' : 'Xóa bài hát'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        <PlaylistModal
          open={playlistModal.open}
          title={playlistModal.mode === 'create' ? 'Tạo playlist mới' : 'Đổi tên playlist'}
          submitLabel={playlistModal.mode === 'create' ? 'Tạo playlist' : 'Lưu'}
          initialName={playlistModal.initialName || ''}
          onClose={() => setPlaylistModal(p => ({ ...p, open: false }))}
          onSubmit={async name => {
            if (playlistModal.mode === 'create') {
              const next = await window.toneDialApi.createPlaylist(name);
              setUserData(next);
            } else if (playlistModal.playlistId) {
              const next = await window.toneDialApi.renamePlaylist(playlistModal.playlistId, name);
              setUserData(next);
            }
          }}
        />
      </Suspense>
      {!IS_ELECTRON && webMiniOpen && webMiniState && (
        <div className="fixed top-16 right-4 z-50 w-[388px]">
          <MiniPlayerIsland externalState={webMiniState} onCommand={handleMiniCommand} />
        </div>
      )}
    </div>
  );
}

export default App;
