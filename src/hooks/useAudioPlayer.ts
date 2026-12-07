import { useCallback, useEffect, useRef, useState } from 'react';
import { RepeatMode, Track } from '../types';
import { IS_CAPACITOR_NATIVE, ToneDialNative } from '../mobile/toneDialNative';
import { mobileDriveService } from '../mobile/googleDriveService';

export type TimeListener = (time: number, duration: number) => void;

interface UseAudioPlayerOptions {
  mediaBaseUrl: string;
  mediaToken: string;
  initialVolume: number;
  initialShuffle: boolean;
  initialRepeat: RepeatMode;
  initialRate: number;
  coverMap: Record<string, string>;
  recentFiles?: string[];
  onRecordPlay: (file: string) => void;
  onConfigChange: (patch: {
    volume?: number;
    shuffle?: boolean;
    repeatMode?: RepeatMode;
    playbackRate?: number;
  }) => void;
}

function getArtistKey(track: Track): string {
  return (track.artist || '').trim().toLowerCase() || '__unknown__';
}

function smartOrderTracks(
  items: Track[],
  recentFiles: string[] = [],
  options?: { avoidFirstFile?: string | null; seedPrevArtist?: string | null }
): Track[] {
  if (items.length <= 1) return [...items];

  const recentRank = new Map<string, number>();
  const maxRecentConsider = Math.min(40, Math.max(2, Math.floor(items.length * 0.45)));
  for (let i = 0; i < recentFiles.length && recentRank.size < maxRecentConsider; i++) {
    const f = recentFiles[i];
    if (!recentRank.has(f)) {
      recentRank.set(f, i);
    }
  }

  // Weighted random ordering (Efraimidis-Spirakis): down-weights recently played tracks
  const scored = items.map(track => {
    const rank = recentRank.get(track.file);
    let weight = 1;
    if (rank !== undefined) {
      if (rank < 5) weight = 0.16;
      else if (rank < 15) weight = 0.35;
      else weight = 0.62;
    }
    const u = Math.max(1e-12, Math.random());
    return {
      track,
      score: Math.pow(u, 1 / weight)
    };
  });
  scored.sort((a, b) => b.score - a.score);
  const arr = scored.map(entry => entry.track);

  // Skip artist-spacing pass if all tracks share one artist
  const firstArtist = getArtistKey(arr[0]);
  const hasMultipleArtists = arr.some(t => getArtistKey(t) !== firstArtist);

  if (hasMultipleArtists) {
    const seedArtist = options?.seedPrevArtist ?? null;
    for (let i = 0; i < arr.length; i++) {
      const prev1 = i > 0 ? getArtistKey(arr[i - 1]) : seedArtist;
      const prev2 = i > 1 ? getArtistKey(arr[i - 2]) : i === 1 ? seedArtist : null;
      const curArtist = getArtistKey(arr[i]);
      if (!prev1 || (curArtist !== prev1 && curArtist !== prev2)) continue;

      const limit = Math.min(arr.length - 1, i + (arr.length - i <= 200 ? arr.length : 80));
      let pick = -1;
      let fallbackPick = -1;
      for (let j = i + 1; j <= limit; j++) {
        const candArtist = getArtistKey(arr[j]);
        if (candArtist !== prev1 && candArtist !== prev2) {
          pick = j;
          break;
        }
        if (fallbackPick === -1 && candArtist !== prev1) {
          fallbackPick = j;
        }
      }
      const chosen = pick !== -1 ? pick : fallbackPick;
      if (chosen > i) {
        const pickedTrack = arr[chosen];
        for (let k = chosen; k > i; k--) {
          arr[k] = arr[k - 1];
        }
        arr[i] = pickedTrack;
      }
    }
  }

  const avoidFirstFile = options?.avoidFirstFile;
  if (avoidFirstFile && arr[0].file === avoidFirstFile) {
    const nextArtist = arr.length > 1 ? getArtistKey(arr[1]) : null;
    let swapIdx = arr.findIndex(
      (t, idx) => idx > 0 && t.file !== avoidFirstFile && getArtistKey(t) !== nextArtist
    );
    if (swapIdx === -1) {
      swapIdx = arr.findIndex((t, idx) => idx > 0 && t.file !== avoidFirstFile);
    }
    if (swapIdx > 0) {
      [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
    }
  }

  return arr;
}

function shuffleAllTracks(
  items: Track[],
  avoidFirstFile?: string | null,
  recentFiles: string[] = []
): Track[] {
  return smartOrderTracks(items, recentFiles, { avoidFirstFile });
}

function shuffleArrayPreservingCurrent(
  items: Track[],
  currentFile: string | null,
  recentFiles: string[] = []
): Track[] {
  if (items.length <= 1 || !currentFile) {
    return smartOrderTracks(items, recentFiles);
  }
  const idx = items.findIndex(t => t.file === currentFile);
  if (idx === -1) {
    return smartOrderTracks(items, recentFiles);
  }
  const pinned = items[idx];
  const rest = items.filter((_, i) => i !== idx);
  const orderedRest = smartOrderTracks(rest, recentFiles, {
    seedPrevArtist: getArtistKey(pinned)
  });
  return [pinned, ...orderedRest];
}

export function useAudioPlayer({
  mediaBaseUrl,
  mediaToken,
  initialVolume,
  initialShuffle,
  initialRepeat,
  initialRate,
  coverMap,
  recentFiles = [],
  onRecordPlay,
  onConfigChange
}: UseAudioPlayerOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recordedRef = useRef<string | null>(null);
  const recentFilesRef = useRef<string[]>(recentFiles);
  recentFilesRef.current = recentFiles;

  const timeListenersRef = useRef<Set<TimeListener>>(new Set());
  const currentTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(0);
  const clockAnchorAudioRef = useRef<number>(0);
  const clockAnchorPerfRef = useRef<number>(0);

  const [baseQueue, setBaseQueue] = useState<Track[]>([]);
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(initialVolume);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(initialShuffle);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initialRepeat);
  const [playbackRate, setPlaybackRateState] = useState(initialRate || 1);
  const [audioError, setAudioError] = useState<string | null>(null);

  const isPlayingRef = useRef<boolean>(false);
  isPlayingRef.current = isPlaying;
  const coverMapRef = useRef<Record<string, string>>(coverMap);
  coverMapRef.current = coverMap;

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  const emitTime = useCallback((t: number, d: number) => {
    currentTimeRef.current = t;
    durationRef.current = d;
    for (const cb of timeListenersRef.current) {
      cb(t, d);
    }
  }, []);

  const subscribeTime = useCallback((cb: TimeListener) => {
    timeListenersRef.current.add(cb);
    cb(currentTimeRef.current, durationRef.current);
    return () => {
      timeListenersRef.current.delete(cb);
    };
  }, []);

  const ensureAudioContext = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audioCtxRef.current) {
      try {
        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioContextClass();
        const source = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.82;
        source.connect(analyser);
        analyser.connect(ctx.destination);

        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
      } catch {
        // Gracefully fall back if Web Audio API cannot attach
      }
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
  }, []);

  // Initialize single Audio element (Desktop/Web) — iOS Capacitor uses ToneDialNative AVPlayer
  useEffect(() => {
    if (IS_CAPACITOR_NATIVE) return;
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'metadata';
    audio.volume = initialVolume;
    audio.playbackRate = initialRate || 1;
    audioRef.current = audio;

    return () => {
      audio.pause();
      audio.src = '';
    };
  }, []);

  const getAudibleTime = useCallback((audio: HTMLAudioElement) => {
    const rawT = audio.currentTime || 0;
    if (audio.paused) {
      clockAnchorAudioRef.current = rawT;
      clockAnchorPerfRef.current = performance.now();
      return rawT;
    }

    const rate = audio.playbackRate || 1;
    const now = performance.now();
    if (rawT !== clockAnchorAudioRef.current) {
      clockAnchorAudioRef.current = rawT;
      clockAnchorPerfRef.current = now;
    }

    // Monotonic sub-frame interpolation between Chromium audio quantum steps
    const elapsedSec = Math.max(0, (now - clockAnchorPerfRef.current) / 1000) * rate;
    return Math.min(rawT + 0.045, clockAnchorAudioRef.current + elapsedSec);
  }, []);

  // Zero-rerender 60-144fps playback progress emitter
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const tick = () => {
      if (IS_CAPACITOR_NATIVE) {
        const now = performance.now();
        const elapsedSec = Math.max(0, (now - clockAnchorPerfRef.current) / 1000) * (playbackRate || 1);
        const t = Math.min(
          durationRef.current > 0 ? durationRef.current : Number.MAX_SAFE_INTEGER,
          clockAnchorAudioRef.current + elapsedSec
        );
        if (t !== currentTimeRef.current) {
          emitTime(t, durationRef.current);
        }
      } else {
        const audio = audioRef.current;
        if (audio && !audio.paused) {
          const t = getAudibleTime(audio);
          const d =
            Number.isFinite(audio.duration) && audio.duration > 0
              ? audio.duration
              : durationRef.current;
          if (t !== currentTimeRef.current) {
            emitTime(t, d);
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackRate, emitTime, getAudibleTime]);

  useEffect(() => {
    const targetVol = isMuted ? 0 : volume;
    if (IS_CAPACITOR_NATIVE) {
      ToneDialNative.setVolume({ volume: targetVol }).catch(() => {});
    } else if (audioRef.current) {
      audioRef.current.volume = targetVol;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    if (IS_CAPACITOR_NATIVE) {
      ToneDialNative.setRate({ rate: playbackRate }).catch(() => {});
    } else if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Load current track into audio element (or native AVPlayer on iOS) whenever currentTrack changes
  useEffect(() => {
    if (!currentTrack) return;

    if (IS_CAPACITOR_NATIVE) {
      let cancelled = false;
      setAudioError(null);
      const initialDur = currentTrack.duration || 0;
      setDuration(initialDur);
      clockAnchorAudioRef.current = 0;
      clockAnchorPerfRef.current = performance.now();
      emitTime(0, initialDur);
      recordedRef.current = null;

      mobileDriveService
        .getAudioSourceForTrack(currentTrack.file)
        .then(src => {
          if (cancelled) return;
          return ToneDialNative.loadAudio({
            localRelativePath: src.localRelativePath,
            url: src.url,
            authHeader: src.authHeader,
            title: currentTrack.title,
            artist: currentTrack.artist,
            album: currentTrack.genre,
            coverUrl: coverMapRef.current[currentTrack.file],
            duration: initialDur,
            rate: playbackRate,
            volume: isMuted ? 0 : volume,
            autoPlay: true
          });
        })
        .catch(err => {
          if (!cancelled) {
            setAudioError(err instanceof Error ? err.message : 'Không thể phát tệp âm thanh.');
            setIsPlaying(false);
          }
        });

      return () => {
        cancelled = true;
      };
    }

    const audio = audioRef.current;
    if (!audio || !mediaBaseUrl || !mediaToken) return;

    const src = `${mediaBaseUrl}/audio?file=${encodeURIComponent(currentTrack.file)}&t=${mediaToken}`;
    setAudioError(null);
    const initialDur = currentTrack.duration || 0;
    setDuration(initialDur);
    emitTime(0, initialDur);
    recordedRef.current = null;

    audio.src = src;
    audio.playbackRate = playbackRate;
    ensureAudioContext();
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  }, [currentTrack?.file, mediaBaseUrl, mediaToken]);

  useEffect(() => {
    if (!IS_CAPACITOR_NATIVE || !currentTrack) return;
    const cover = coverMap[currentTrack.file];
    if (cover) {
      ToneDialNative.updateNowPlaying({ coverUrl: cover }).catch(() => {});
    }
  }, [currentTrack?.file, coverMap]);

  const handleNext = useCallback(
    (autoTriggered = false) => {
      if (queue.length === 0) return;
      const restartCurrent = () => {
        if (IS_CAPACITOR_NATIVE) {
          clockAnchorAudioRef.current = 0;
          clockAnchorPerfRef.current = performance.now();
          emitTime(0, durationRef.current);
          ToneDialNative.seek({ time: 0 })
            .then(() => ToneDialNative.play())
            .catch(() => {});
        } else if (audioRef.current) {
          audioRef.current.currentTime = 0;
          emitTime(0, durationRef.current);
          audioRef.current.play().catch(() => {});
        }
      };

      if (autoTriggered && repeatMode === 'one') {
        restartCurrent();
        return;
      }
      if (currentIndex + 1 < queue.length) {
        setCurrentIndex(currentIndex + 1);
      } else if (repeatMode === 'all' || !autoTriggered) {
        if (shuffle) {
          const source = baseQueue.length ? baseQueue : queue;
          if (source.length <= 1) {
            restartCurrent();
            return;
          }
          const reshuffled = shuffleAllTracks(
            source,
            currentTrack?.file || null,
            recentFilesRef.current
          );
          setQueue(reshuffled);
          setCurrentIndex(0);
        } else {
          if (queue.length <= 1) {
            restartCurrent();
            return;
          }
          setCurrentIndex(0);
        }
      } else {
        setIsPlaying(false);
      }
    },
    [queue, baseQueue, currentIndex, currentTrack?.file, repeatMode, shuffle, emitTime]
  );

  const handlePrev = useCallback(() => {
    if (queue.length === 0) return;
    if (currentTimeRef.current > 3) {
      if (IS_CAPACITOR_NATIVE) {
        clockAnchorAudioRef.current = 0;
        clockAnchorPerfRef.current = performance.now();
        emitTime(0, durationRef.current);
        ToneDialNative.seek({ time: 0 }).catch(() => {});
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
        emitTime(0, durationRef.current);
      }
      return;
    }
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    } else if (repeatMode === 'all') {
      setCurrentIndex(queue.length - 1);
    } else {
      if (IS_CAPACITOR_NATIVE) {
        clockAnchorAudioRef.current = 0;
        clockAnchorPerfRef.current = performance.now();
        emitTime(0, durationRef.current);
        ToneDialNative.seek({ time: 0 }).catch(() => {});
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
        emitTime(0, durationRef.current);
      }
    }
  }, [queue.length, currentIndex, repeatMode, emitTime]);

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    if (IS_CAPACITOR_NATIVE) {
      if (isPlayingRef.current) {
        ToneDialNative.pause().catch(() => {});
        setIsPlaying(false);
      } else {
        ToneDialNative.play().catch(() => {});
        setIsPlaying(true);
      }
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      ensureAudioContext();
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {});
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTrack, ensureAudioContext]);

  useEffect(() => {
    if (!IS_CAPACITOR_NATIVE) return;
    let active = true;
    const handles: { remove: () => Promise<void> }[] = [];

    const bind = async () => {
      handles.push(
        await ToneDialNative.addListener('time', data => {
          if (!active) return;
          const d = data.duration > 0 ? data.duration : durationRef.current;
          clockAnchorAudioRef.current = data.time;
          clockAnchorPerfRef.current = performance.now();
          emitTime(data.time, d);
          if (
            currentTrack &&
            recordedRef.current !== currentTrack.file &&
            (data.time >= 15 || (d > 0 && data.time / d >= 0.4))
          ) {
            recordedRef.current = currentTrack.file;
            onRecordPlay(currentTrack.file);
          }
        })
      );
      handles.push(
        await ToneDialNative.addListener('metadata', data => {
          if (!active) return;
          if (data.duration > 0) {
            setDuration(data.duration);
            emitTime(currentTimeRef.current, data.duration);
          }
        })
      );
      handles.push(
        await ToneDialNative.addListener('playbackState', data => {
          if (!active) return;
          clockAnchorPerfRef.current = performance.now();
          setIsPlaying(Boolean(data.isPlaying));
        })
      );
      handles.push(
        await ToneDialNative.addListener('ended', () => {
          if (!active) return;
          handleNext(true);
        })
      );
      handles.push(
        await ToneDialNative.addListener('error', data => {
          if (!active) return;
          setAudioError(data.message || 'Không thể phát tệp âm thanh.');
          setIsPlaying(false);
        })
      );
      handles.push(
        await ToneDialNative.addListener('remoteCommand', data => {
          if (!active) return;
          if (data.command === 'play') {
            ToneDialNative.play().catch(() => {});
            setIsPlaying(true);
          } else if (data.command === 'pause') {
            ToneDialNative.pause().catch(() => {});
            setIsPlaying(false);
          } else if (data.command === 'toggle') {
            togglePlayPause();
          } else if (data.command === 'next') {
            handleNext(false);
          } else if (data.command === 'prev') {
            handlePrev();
          } else if (data.command === 'seek' && typeof data.time === 'number') {
            const d = durationRef.current;
            const clamped = Math.max(0, Math.min(data.time, d || data.time));
            clockAnchorAudioRef.current = clamped;
            clockAnchorPerfRef.current = performance.now();
            emitTime(clamped, d);
            ToneDialNative.seek({ time: clamped }).catch(() => {});
          }
        })
      );
    };

    bind().catch(() => {});
    return () => {
      active = false;
      for (const h of handles) {
        h.remove().catch(() => {});
      }
    };
  }, [currentTrack, handleNext, handlePrev, togglePlayPause, onRecordPlay, emitTime]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => {
      const t = audio.currentTime || 0;
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationRef.current;
      if (audio.paused) {
        emitTime(t, d);
      }
      if (
        currentTrack &&
        recordedRef.current !== currentTrack.file &&
        (t >= 15 || (audio.duration > 0 && t / audio.duration >= 0.4))
      ) {
        recordedRef.current = currentTrack.file;
        onRecordPlay(currentTrack.file);
      }
    };

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        emitTime(audio.currentTime || 0, audio.duration);
        if (currentTrack) {
          window.toneDialApi.updateTrackDuration(currentTrack.file, audio.duration).catch(() => {});
        }
      }
    };

    const onEnded = () => {
      handleNext(true);
    };

    const onPlay = () => {
      clockAnchorAudioRef.current = audio.currentTime || 0;
      clockAnchorPerfRef.current = performance.now();
      setIsPlaying(true);
    };
    const onPause = () => {
      setIsPlaying(false);
      clockAnchorAudioRef.current = audio.currentTime || 0;
      clockAnchorPerfRef.current = performance.now();
      emitTime(audio.currentTime || 0, durationRef.current);
    };
    const onError = () => {
      setAudioError('Không thể phát tệp âm thanh này (kiểm tra kết nối Google Drive).');
      setIsPlaying(false);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
    };
  }, [currentTrack, handleNext, onRecordPlay, emitTime]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    const cover = coverMap[currentTrack.file];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.genre,
      artwork: cover ? [{ src: cover, sizes: '600x600', type: 'image/jpeg' }] : []
    });

    navigator.mediaSession.setActionHandler('play', togglePlayPause);
    navigator.mediaSession.setActionHandler('pause', togglePlayPause);
    navigator.mediaSession.setActionHandler('nexttrack', () => handleNext(false));
    navigator.mediaSession.setActionHandler('previoustrack', handlePrev);
  }, [currentTrack, coverMap, togglePlayPause, handleNext, handlePrev]);

  useEffect(() => {
    return window.toneDialApi.onMediaCommand(cmd => {
      if (cmd === 'play-pause') togglePlayPause();
      else if (cmd === 'next') handleNext(false);
      else if (cmd === 'prev') handlePrev();
    });
  }, [togglePlayPause, handleNext, handlePrev]);

  const playTracks = useCallback(
    (tracks: Track[], startIndex = 0, forceShuffle?: boolean) => {
      if (tracks.length === 0) return;
      const shouldShuffle = typeof forceShuffle === 'boolean' ? forceShuffle : shuffle;
      if (typeof forceShuffle === 'boolean' && forceShuffle !== shuffle) {
        setShuffle(forceShuffle);
        onConfigChange({ shuffle: forceShuffle });
      }
      setBaseQueue(tracks);
      if (shouldShuffle) {
        const shuffled =
          startIndex < 0 || forceShuffle === true
            ? shuffleAllTracks(tracks, currentTrack?.file || null, recentFilesRef.current)
            : shuffleArrayPreservingCurrent(
                tracks,
                tracks[Math.max(0, Math.min(startIndex, tracks.length - 1))].file,
                recentFilesRef.current
              );
        setQueue(shuffled);
        setCurrentIndex(0);
      } else {
        setQueue(tracks);
        setCurrentIndex(Math.max(0, Math.min(startIndex, tracks.length - 1)));
      }
    },
    [shuffle, currentTrack?.file, onConfigChange]
  );

  const playTrackFromQueue = useCallback(
    (index: number) => {
      if (index < 0 || index >= queue.length) return;
      if (index === currentIndex && audioRef.current) {
        togglePlayPause();
        return;
      }
      setCurrentIndex(index);
    },
    [queue.length, currentIndex, togglePlayPause]
  );

  const addToQueue = useCallback(
    (track: Track, playNext = false) => {
      setBaseQueue(prev => (prev.some(t => t.file === track.file) ? prev : [...prev, track]));
      setQueue(prev => {
        if (prev.length === 0) {
          setCurrentIndex(0);
          return [track];
        }
        const filtered = prev.filter((t, i) => t.file !== track.file || i === currentIndex);
        const curIdx = filtered.findIndex(t => currentTrack && t.file === currentTrack.file);
        if (playNext && curIdx >= 0) {
          const next = [...filtered];
          next.splice(curIdx + 1, 0, track);
          return next;
        }
        if (!filtered.some(t => t.file === track.file)) {
          return [...filtered, track];
        }
        return filtered;
      });
    },
    [currentIndex, currentTrack]
  );

  const removeFromQueue = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= queue.length) return;
      const removed = queue[idx];
      const next = queue.filter((_, i) => i !== idx);
      setQueue(next);
      if (removed) {
        setBaseQueue(prev => prev.filter(t => t.file !== removed.file));
      }
      if (idx < currentIndex) {
        setCurrentIndex(c => Math.max(0, c - 1));
      } else if (idx === currentIndex) {
        if (next.length === 0) {
          setCurrentIndex(-1);
          setIsPlaying(false);
          if (audioRef.current) {
            audioRef.current.pause();
          }
        } else {
          setCurrentIndex(Math.min(idx, next.length - 1));
        }
      }
    },
    [queue, currentIndex]
  );

  const seekTo = useCallback(
    (timeSec: number) => {
      if (IS_CAPACITOR_NATIVE) {
        const d = durationRef.current;
        const clamped = Math.max(0, Math.min(timeSec, d || timeSec));
        clockAnchorAudioRef.current = clamped;
        clockAnchorPerfRef.current = performance.now();
        emitTime(clamped, d);
        ToneDialNative.seek({ time: clamped }).catch(() => {});
        return;
      }
      const audio = audioRef.current;
      if (!audio) return;
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationRef.current;
      const clamped = Math.max(0, Math.min(timeSec, d || timeSec));
      audio.currentTime = clamped;
      clockAnchorAudioRef.current = clamped;
      clockAnchorPerfRef.current = performance.now();
      emitTime(clamped, d);
    },
    [emitTime]
  );

  const seekBy = useCallback(
    (deltaSec: number) => {
      seekTo(currentTimeRef.current + deltaSec);
    },
    [seekTo]
  );

  const setVolume = useCallback(
    (val: number) => {
      const clamped = Math.max(0, Math.min(1, val));
      setVolumeState(clamped);
      if (clamped > 0 && isMuted) setIsMuted(false);
      onConfigChange({ volume: clamped });
    },
    [isMuted, onConfigChange]
  );

  const toggleMute = useCallback(() => {
    setIsMuted(m => !m);
  }, []);

  const toggleShuffle = useCallback(() => {
    const next = !shuffle;
    setShuffle(next);
    onConfigChange({ shuffle: next });
    if (queue.length > 0) {
      const source = baseQueue.length ? baseQueue : queue;
      if (next) {
        if (currentTrack) {
          const pool = source.some(t => t.file === currentTrack.file)
            ? source
            : [currentTrack, ...source];
          const shuffled = shuffleArrayPreservingCurrent(
            pool,
            currentTrack.file,
            recentFilesRef.current
          );
          setQueue(shuffled);
          setCurrentIndex(0);
        } else {
          const shuffled = shuffleAllTracks(source, null, recentFilesRef.current);
          setQueue(shuffled);
          setCurrentIndex(0);
        }
      } else {
        setQueue(source);
        const idx = currentTrack ? source.findIndex(t => t.file === currentTrack.file) : 0;
        setCurrentIndex(Math.max(0, idx));
      }
    }
  }, [shuffle, baseQueue, queue, currentTrack, onConfigChange]);

  const cycleRepeat = useCallback(() => {
    setRepeatMode(prev => {
      const next: RepeatMode = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      onConfigChange({ repeatMode: next });
      return next;
    });
  }, [onConfigChange]);

  const setPlaybackRate = useCallback(
    (rate: number) => {
      setPlaybackRateState(rate);
      onConfigChange({ playbackRate: rate });
    },
    [onConfigChange]
  );

  const nextAction = useCallback(() => handleNext(false), [handleNext]);

  const updateTrackInQueues = useCallback((updatedTrack: Track) => {
    setBaseQueue(prev => prev.map(t => (t.file === updatedTrack.file ? updatedTrack : t)));
    setQueue(prev => prev.map(t => (t.file === updatedTrack.file ? updatedTrack : t)));
  }, []);

  const removeTrackByFile = useCallback(
    (file: string) => {
      if (!file) return;
      const isCurrent = currentTrack?.file === file;
      const removedIdx = queue.findIndex(t => t.file === file);
      const nextQueue = queue.filter(t => t.file !== file);

      setBaseQueue(prev => prev.filter(t => t.file !== file));
      setQueue(nextQueue);

      if (isCurrent) {
        if (IS_CAPACITOR_NATIVE) {
          ToneDialNative.pause().catch(() => {});
        } else {
          const audio = audioRef.current;
          if (audio) {
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
          }
        }
        if (nextQueue.length === 0) {
          setCurrentIndex(-1);
          setIsPlaying(false);
        } else {
          setCurrentIndex(Math.min(Math.max(0, removedIdx), nextQueue.length - 1));
        }
      } else if (removedIdx >= 0 && removedIdx < currentIndex) {
        setCurrentIndex(c => Math.max(0, c - 1));
      }
    },
    [queue, currentIndex, currentTrack?.file]
  );

  return {
    analyserRef,
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    playbackRate,
    audioError,
    subscribeTime,
    playTracks,
    playTrackFromQueue,
    addToQueue,
    removeFromQueue,
    togglePlayPause,
    handleNext: nextAction,
    handlePrev,
    seekTo,
    seekBy,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    setPlaybackRate,
    updateTrackInQueues,
    removeTrackByFile
  };
}
