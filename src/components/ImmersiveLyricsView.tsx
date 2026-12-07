import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minimize2, Languages, Loader2, Wand2 } from 'lucide-react';
import { LyricsPayload, Track } from '../types';
import { TrackPalette, formatTime, withAlpha } from '../utils/text';
import { TimeListener } from '../hooks/useAudioPlayer';
import { TrackArtwork } from './TrackArtwork';
import { AmbientBackdrop } from './AmbientBackdrop';
import { AudioVisualizer } from './AudioVisualizer';
import { SeekBar } from './SeekBar';
import { KaraokeLine } from './KaraokeLine';
import { GlassButton } from './GlassButton';
import {
  DenDenMushiIcon,
  EditLyricsIcon,
  MeraHeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RomanizeIcon,
  SunnySparkIcon
} from './OnePieceIcons';

interface ImmersiveLyricsViewProps {
  open: boolean;
  onClose: () => void;
  track: Track | null;
  coverUrl?: string;
  palette: TrackPalette;
  analyserRef: React.RefObject<AnalyserNode | null>;
  isPlaying: boolean;
  subscribeTime: (cb: TimeListener) => () => void;
  duration: number;
  isFavorite: boolean;
  lyrics: LyricsPayload | null;
  lyricsLoading: boolean;
  showRomanization: boolean;
  onToggleRomanization: () => void;
  showTranslation: boolean;
  translationLoading: boolean;
  onToggleTranslation: () => void;
  karaokeMode: boolean;
  onToggleKaraokeMode: () => void;
  gear5Mode?: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onToggleFavorite: () => void;
  onOpenEditor: () => void;
  onRequestCover: (track: Track) => void;
  aiGenerating?: boolean;
  aiError?: string | null;
  onAiGenerateLyrics?: () => void;
}

export const ImmersiveLyricsView: React.FC<ImmersiveLyricsViewProps> = React.memo(
  ({
    open,
    onClose,
    track,
    coverUrl,
    palette,
    analyserRef,
    isPlaying,
    subscribeTime,
    duration,
    isFavorite,
    lyrics,
    lyricsLoading,
    showRomanization,
    onToggleRomanization,
    showTranslation,
    translationLoading,
    onToggleTranslation,
    karaokeMode,
    onToggleKaraokeMode,
    gear5Mode = false,
    onTogglePlay,
    onNext,
    onPrev,
    onSeek,
    onToggleFavorite,
    onOpenEditor,
    onRequestCover,
    aiGenerating = false,
    aiError = null,
    onAiGenerateLyrics
  }) => {
    const activeRef = useRef<HTMLButtonElement | null>(null);
    const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
    const scrollHideTimerRef = useRef<number | null>(null);
    const springRafRef = useRef<number | null>(null);
    const resumeTimerRef = useRef<number | null>(null);
    const manualPauseRef = useRef<boolean>(false);
    const wasOpenRef = useRef<boolean>(false);
    const springPosRef = useRef<number>(0);
    const springVelRef = useRef<number>(0);
    const [activeLineIndex, setActiveLineIndex] = useState(-1);

    const stopSpringScroll = useCallback(() => {
      if (springRafRef.current !== null) {
        cancelAnimationFrame(springRafRef.current);
        springRafRef.current = null;
      }
    }, []);

    const springScrollToActive = useCallback(() => {
      const container = lyricsScrollRef.current;
      const lineEl = activeRef.current;
      if (!container || !lineEl) return;

      stopSpringScroll();

      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const containerRect = container.getBoundingClientRect();
      const lineRect = lineEl.getBoundingClientRect();
      // Place active line cleanly into the upper-middle third (~34% from top)
      const rawTarget =
        container.scrollTop +
        (lineRect.top - containerRect.top) -
        container.clientHeight * 0.34 +
        lineRect.height * 0.5;
      const target = Math.max(0, Math.min(maxScroll, rawTarget));

      springPosRef.current = container.scrollTop;
      if (Math.abs(target - springPosRef.current) < 1) return;

      const stiffness = 115;
      const damping = 19;
      let lastTs = performance.now();

      const step = (now: number) => {
        const dt = Math.min((now - lastTs) / 1000, 0.032);
        lastTs = now;

        const force = (target - springPosRef.current) * stiffness;
        const accel = force - springVelRef.current * damping;
        springVelRef.current += accel * dt;
        springPosRef.current += springVelRef.current * dt;

        container.scrollTop = springPosRef.current;

        if (
          Math.abs(target - springPosRef.current) < 0.5 &&
          Math.abs(springVelRef.current) < 0.5
        ) {
          container.scrollTop = target;
          springPosRef.current = target;
          springVelRef.current = 0;
          springRafRef.current = null;
          return;
        }
        springRafRef.current = requestAnimationFrame(step);
      };

      springRafRef.current = requestAnimationFrame(step);
    }, [stopSpringScroll]);

    const showScrollbarTemporarily = useCallback(() => {
      const el = lyricsScrollRef.current;
      if (!el) return;
      el.classList.add('is-scrolling');
      if (scrollHideTimerRef.current !== null) {
        window.clearTimeout(scrollHideTimerRef.current);
      }
      scrollHideTimerRef.current = window.setTimeout(() => {
        el.classList.remove('is-scrolling');
        scrollHideTimerRef.current = null;
      }, 900);
    }, []);

    const handleManualInteract = useCallback(() => {
      stopSpringScroll();
      springVelRef.current = 0;
      manualPauseRef.current = true;
      showScrollbarTemporarily();

      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
      resumeTimerRef.current = window.setTimeout(() => {
        manualPauseRef.current = false;
        resumeTimerRef.current = null;
        springScrollToActive();
      }, 3000);
    }, [stopSpringScroll, showScrollbarTemporarily, springScrollToActive]);

    const handleLyricsScroll = () => {
      showScrollbarTemporarily();
    };

    useEffect(() => {
      return () => {
        stopSpringScroll();
        if (scrollHideTimerRef.current !== null) {
          window.clearTimeout(scrollHideTimerRef.current);
        }
        if (resumeTimerRef.current !== null) {
          window.clearTimeout(resumeTimerRef.current);
        }
      };
    }, [stopSpringScroll]);

    useEffect(() => {
      if (!open || !lyrics || !lyrics.synced || lyrics.lines.length === 0) {
        setActiveLineIndex(-1);
        return;
      }

      return subscribeTime(time => {
        let idx = -1;
        const lines = lyrics.lines;
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].time <= time + 0.12) idx = i;
          else break;
        }
        setActiveLineIndex(prev => (prev === idx ? prev : idx));
      });
    }, [open, subscribeTime, lyrics]);

    useEffect(() => {
      if (!open) {
        wasOpenRef.current = false;
        stopSpringScroll();
        manualPauseRef.current = false;
        return;
      }
      const justOpened = !wasOpenRef.current;
      wasOpenRef.current = true;
      if (!manualPauseRef.current && activeRef.current) {
        if (justOpened) {
          const container = lyricsScrollRef.current;
          const lineEl = activeRef.current;
          if (container && lineEl) {
            const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
            const containerRect = container.getBoundingClientRect();
            const lineRect = lineEl.getBoundingClientRect();
            const target = Math.max(
              0,
              Math.min(
                maxScroll,
                container.scrollTop +
                  (lineRect.top - containerRect.top) -
                  container.clientHeight * 0.34 +
                  lineRect.height * 0.5
              )
            );
            container.scrollTop = target;
            springPosRef.current = target;
            springVelRef.current = 0;
          }
        } else {
          springScrollToActive();
        }
      } else if (!manualPauseRef.current && activeLineIndex === -1 && lyricsScrollRef.current) {
        stopSpringScroll();
        lyricsScrollRef.current.scrollTop = 0;
        springPosRef.current = 0;
        springVelRef.current = 0;
      }
    }, [activeLineIndex, open, springScrollToActive, stopSpringScroll]);

    return (
      <AnimatePresence>
        {open && track && (
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 28 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 20 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            style={{ contain: 'layout style paint' }}
            className="fixed inset-0 z-50 bg-[#06070d] flex flex-col overflow-hidden will-change-transform"
          >
            {/* Apple Music-inspired Fluid Blurred Album Cover Backdrop */}
            <AmbientBackdrop
              palette={palette}
              coverUrl={coverUrl}
              intensity="vivid"
              isPlaying={isPlaying}
              gear5Mode={gear5Mode}
              analyserRef={analyserRef}
            />

            {/* Top Bar */}
            <div className="relative z-10 px-4 sm:px-8 pt-4 sm:pt-5 pb-2 flex flex-wrap items-center justify-between gap-2 app-drag shrink-0">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.08] border border-white/10 text-xs font-medium text-white/80">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: palette.accent, boxShadow: `0 0 10px ${palette.accent}` }}
                />
                <span>Đang phát • {track.genre}</span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 app-no-drag">
                {lyrics?.synced && (
                  <GlassButton
                    variant="pill"
                    size="sm"
                    active={karaokeMode}
                    activeTint="cyan"
                    onClick={onToggleKaraokeMode}
                    title={
                      lyrics.wordSynced
                        ? 'Chạy từng chữ (Chuẩn từng từ YRC/LRC)'
                        : 'Chạy từng chữ (Karaoke)'
                    }
                  >
                    <SunnySparkIcon size={18} />
                    <span>Karaoke</span>
                    {lyrics.wordSynced && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Chuẩn từng từ" />
                    )}
                  </GlassButton>
                )}
                {lyrics?.hasRomanization && (
                  <GlassButton
                    variant="pill"
                    size="sm"
                    active={showRomanization}
                    activeTint="gold"
                    onClick={onToggleRomanization}
                    title="Bật / Tắt phiên âm"
                  >
                    <RomanizeIcon size={18} />
                    <span>Phiên âm</span>
                  </GlassButton>
                )}
                {lyrics?.status === 'found' && (lyrics.canTranslate || lyrics.hasTranslation) && (
                  <GlassButton
                    variant="pill"
                    size="sm"
                    active={showTranslation}
                    activeTint="cyan"
                    onClick={onToggleTranslation}
                    title="Bật / Tắt dịch lời bài hát sang tiếng Việt"
                  >
                    {translationLoading ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Languages size={15} />
                    )}
                    <span>Dịch TV</span>
                  </GlassButton>
                )}
                <GlassButton
                  variant="pill"
                  size="sm"
                  onClick={onOpenEditor}
                >
                  <EditLyricsIcon size={18} />
                  <span>Tìm / Sửa lyric</span>
                </GlassButton>
                <GlassButton
                  variant="icon"
                  size="md"
                  onClick={onClose}
                  title="Thu gọn (Esc)"
                >
                  <Minimize2 size={16} />
                </GlassButton>
              </div>
            </div>

            {/* Main Split Stage */}
            <div className="relative z-10 flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8 px-4 sm:px-8 lg:px-10 py-3 sm:py-5 overflow-y-auto lg:overflow-hidden items-center">
              {/* Left: Cover & Controls */}
              <div className="lg:col-span-5 flex flex-col items-center justify-center gap-3 sm:gap-4 max-w-md mx-auto w-full min-h-0">
                <motion.div
                  animate={{ scale: isPlaying ? 1 : 0.93 }}
                  whileHover={{ scale: 1.02 }}
                  transition={{ type: 'spring', stiffness: 280, damping: 24 }}
                  className="relative isolate"
                  style={{
                    boxShadow: isPlaying
                      ? `0 28px 70px -10px ${withAlpha(palette.primary, 0.62)}, 0 14px 36px -8px ${withAlpha(palette.secondary, 0.45)}`
                      : `0 18px 42px -12px ${withAlpha(palette.primary, 0.35)}, 0 12px 28px -10px rgba(0, 0, 0, 0.72)`,
                    borderRadius: '1.75rem'
                  }}
                >
                  {/* Soft diffused ambient glow aura matching album cover */}
                  <div
                    className={`pointer-events-none absolute -inset-8 -z-10 rounded-[2.75rem] transition-opacity duration-500 ${
                      isPlaying ? 'opacity-90' : 'opacity-45'
                    }`}
                    style={{
                      background: `radial-gradient(circle, ${withAlpha(palette.primary, 0.62)} 0%, ${withAlpha(palette.secondary, 0.26)} 44%, transparent 72%)`
                    }}
                  />
                  <TrackArtwork
                    track={track}
                    coverUrl={coverUrl}
                    onRequestCover={onRequestCover}
                    sizeClass="w-[min(62vw,34vh,300px)] h-[min(62vw,34vh,300px)]"
                    roundedClass="rounded-[1.75rem] border border-white/20"
                    iconSize={64}
                    eager
                  />
                </motion.div>

                <div className="w-full flex items-center justify-between gap-3 pt-0.5">
                  <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white truncate">
                      {track.title}
                    </h2>
                    <p className="text-sm sm:text-base text-white/70 truncate mt-0.5">{track.artist}</p>
                  </div>
                  <GlassButton
                    variant="icon"
                    size="md"
                    active={isFavorite}
                    activeTint="gold"
                    onClick={onToggleFavorite}
                    title="Yêu thích"
                    className="shrink-0"
                  >
                    <MeraHeartIcon size={23} filled={isFavorite} />
                  </GlassButton>
                </div>

                <AudioVisualizer
                  analyserRef={analyserRef}
                  isPlaying={isPlaying}
                  palette={palette}
                  variant="wide"
                  className="opacity-90"
                />

                <SeekBar
                  subscribeTime={subscribeTime}
                  duration={duration}
                  palette={palette}
                  onSeek={onSeek}
                  variant="immersive"
                />

                {/* Transport */}
                <div className="flex items-center gap-5">
                  <GlassButton
                    variant="icon"
                    size="lg"
                    onClick={onPrev}
                    title="Bài trước"
                  >
                    <PrevIcon size={26} />
                  </GlassButton>
                  <GlassButton
                    variant="play"
                    size="xl"
                    onClick={onTogglePlay}
                    title="Phát / Tạm dừng"
                  >
                    {isPlaying ? (
                      <PauseIcon size={32} />
                    ) : (
                      <PlayIcon size={32} className="ml-0.5" />
                    )}
                  </GlassButton>
                  <GlassButton
                    variant="icon"
                    size="lg"
                    onClick={onNext}
                    title="Bài tiếp theo"
                  >
                    <NextIcon size={26} />
                  </GlassButton>
                </div>
              </div>

              {/* Right: Synced Lyrics Stage (Apple Music DOF + spring scroll + hover seek) */}
              <div
                ref={lyricsScrollRef}
                onScroll={handleLyricsScroll}
                onWheel={handleManualInteract}
                onPointerDown={handleManualInteract}
                className="lyrics-scrollbar relative lg:col-span-7 h-full min-h-[260px] overflow-y-auto px-3 sm:px-6 py-8 lg:py-12 [mask-image:linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)]"
              >
                {lyricsLoading ? (
                  <div className="h-full flex items-center justify-center text-white/60 text-lg">
                    Đang tải lời bài hát...
                  </div>
                ) : lyrics && lyrics.synced && lyrics.lines.length > 0 ? (
                  <div className="space-y-4 py-16 lg:py-36">
                    {lyrics.lines.map((line, i) => {
                      const isActive = i === activeLineIndex;
                      const dist = activeLineIndex >= 0 ? Math.abs(i - activeLineIndex) : 1;
                      const isPast = activeLineIndex >= 0 && i < activeLineIndex;
                      const seekTarget = Math.max(0, line.time);

                      let lineOpacity = 1;
                      let lineBlur = 'blur(0px)';
                      if (!isActive) {
                        if (dist === 1) {
                          lineOpacity = isPast ? 0.38 : 0.56;
                          lineBlur = 'blur(0.6px)';
                        } else if (dist === 2) {
                          lineOpacity = isPast ? 0.26 : 0.40;
                          lineBlur = 'blur(1.2px)';
                        } else if (dist <= 6) {
                          lineOpacity = isPast ? 0.18 : 0.26;
                          lineBlur = 'blur(1.9px)';
                        } else {
                          lineOpacity = 0.18;
                          lineBlur = 'none';
                        }
                      }

                      return (
                        <button
                          key={`${line.time}-${i}`}
                          ref={isActive ? activeRef : null}
                          onClick={() => {
                            if (resumeTimerRef.current !== null) {
                              window.clearTimeout(resumeTimerRef.current);
                              resumeTimerRef.current = null;
                            }
                            manualPauseRef.current = false;
                            onSeek(seekTarget);
                          }}
                          style={{
                            opacity: lineOpacity,
                            filter: lineBlur,
                            transform: isActive ? 'scale(1.05)' : 'scale(1)',
                            color: isActive ? '#FFFFFF' : undefined,
                            textShadow: isActive
                              ? '0 0 24px rgba(255, 255, 255, 0.35), 0 0 10px rgba(254, 243, 199, 0.22)'
                              : undefined
                          }}
                          className={`group lyric-line-item w-full flex items-start justify-between gap-4 px-3 py-2 -mx-3 rounded-2xl text-left origin-left transition-[transform,opacity,filter,background-color] duration-200 ease-out cursor-pointer hover:bg-white/[0.06] ${
                            isActive
                              ? 'text-white text-2xl sm:text-3xl xl:text-4xl font-extrabold leading-snug'
                              : 'text-white text-lg sm:text-xl xl:text-2xl font-semibold leading-relaxed'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div>
                              {isActive && karaokeMode ? (
                                <KaraokeLine
                                  line={line}
                                  nextLineTime={lyrics.lines[i + 1]?.time}
                                  subscribeTime={subscribeTime}
                                  glowColor={palette.primary}
                                />
                              ) : (
                                line.text || '♪'
                              )}
                            </div>
                            {showRomanization && line.romanized && (
                              <div
                                className={`font-normal tracking-wide ${
                                  isActive
                                    ? 'text-base sm:text-lg text-violet-200/90 mt-1.5'
                                    : 'text-sm sm:text-base opacity-75 mt-1'
                                }`}
                              >
                                {line.romanized}
                              </div>
                            )}
                            {showTranslation && line.translated && (
                              <div
                                className={`font-normal ${
                                  isActive
                                    ? 'text-sm sm:text-base text-sky-200/80 mt-1'
                                    : 'text-xs sm:text-sm text-sky-100/60 mt-0.5'
                                }`}
                              >
                                {line.translated}
                              </div>
                            )}
                          </div>

                          <span className="shrink-0 mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-white/85 tabular-nums opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                            <PlayIcon size={13} />
                            <span>{formatTime(seekTarget)}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center gap-4 text-white/55 px-4 text-center">
                    <DenDenMushiIcon size={44} className="opacity-40" />
                    <p className="text-base">Chưa có lời đồng bộ theo timestamp.</p>
                    {aiError && (
                      <div className="text-xs px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 max-w-md">
                        {aiError}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      {onAiGenerateLyrics && (
                        <button
                          onClick={onAiGenerateLyrics}
                          disabled={aiGenerating}
                          className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-black font-bold text-sm hover:scale-105 disabled:opacity-60 transition cursor-pointer"
                        >
                          {aiGenerating ? (
                            <Loader2 size={16} className="animate-spin" />
                          ) : (
                            <Wand2 size={16} />
                          )}
                          <span>{aiGenerating ? 'AI đang tạo LRC...' : 'AI Tạo LRC tự động'}</span>
                        </button>
                      )}
                      <button
                        onClick={onOpenEditor}
                        className="px-5 py-2.5 rounded-full bg-white text-black font-semibold text-sm hover:scale-105 transition cursor-pointer"
                      >
                        Tìm / Dán file .LRC
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }
);
