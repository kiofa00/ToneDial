import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  Trash2,
  RefreshCw,
  Languages,
  Loader2,
  Wand2
} from 'lucide-react';
import { LyricsPayload, RightPanelMode, Track } from '../types';
import { TrackPalette } from '../utils/text';
import { TimeListener } from '../hooks/useAudioPlayer';
import { TrackArtwork } from './TrackArtwork';
import { KaraokeLine } from './KaraokeLine';
import {
  DenDenMushiIcon,
  EditLyricsIcon,
  RomanizeIcon,
  SunnySparkIcon,
  TreasureMapIcon
} from './OnePieceIcons';

const QUEUE_ROW_HEIGHT = 54;
const QUEUE_OVERSCAN = 8;

interface VirtualizedQueueProps {
  queue: Track[];
  currentIndex: number;
  coverMap: Record<string, string>;
  onRequestCover: (track: Track) => void;
  onPlayQueueIndex: (idx: number) => void;
  onRemoveQueueIndex: (idx: number) => void;
}

const VirtualizedQueue: React.FC<VirtualizedQueueProps> = React.memo(
  ({
    queue,
    currentIndex,
    coverMap,
    onRequestCover,
    onPlayQueueIndex,
    onRemoveQueueIndex
  }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const rafRef = useRef<number>(0);
    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(500);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const update = () => setViewportHeight(el.clientHeight);
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => {
        ro.disconnect();
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }, []);

    useEffect(() => {
      const el = containerRef.current;
      if (!el || currentIndex < 0) return;
      const targetTop = Math.max(
        0,
        currentIndex * QUEUE_ROW_HEIGHT - Math.max(0, el.clientHeight * 0.3)
      );
      el.scrollTop = targetTop;
      setScrollTop(targetTop);
    }, [currentIndex, queue.length]);

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
      const top = e.currentTarget.scrollTop;
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        setScrollTop(top);
      });
    };

    if (queue.length === 0) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center text-white/45 text-sm w-full min-w-0">
          Hàng chờ đang trống
        </div>
      );
    }

    const totalHeight = queue.length * QUEUE_ROW_HEIGHT;
    const startIndex = Math.max(0, Math.floor(scrollTop / QUEUE_ROW_HEIGHT) - QUEUE_OVERSCAN);
    const visibleCount = Math.ceil(viewportHeight / QUEUE_ROW_HEIGHT) + QUEUE_OVERSCAN * 2;
    const endIndex = Math.min(queue.length, startIndex + visibleCount);

    return (
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3 py-2 w-full min-w-0"
      >
        <div className="relative w-full" style={{ height: totalHeight }}>
          {queue.slice(startIndex, endIndex).map((t, offset) => {
            const idx = startIndex + offset;
            const isCurrent = idx === currentIndex;
            return (
              <div
                key={`${t.file}-${idx}`}
                onClick={() => onPlayQueueIndex(idx)}
                style={{
                  transform: `translateY(${idx * QUEUE_ROW_HEIGHT}px)`,
                  height: QUEUE_ROW_HEIGHT - 4
                }}
                className={`absolute left-0 right-0 top-0 group flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-gradient-to-r from-violet-500/25 to-fuchsia-500/10 border border-violet-400/30'
                    : 'hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <TrackArtwork
                    track={t}
                    coverUrl={coverMap[t.file]}
                    onRequestCover={onRequestCover}
                    sizeClass="w-9 h-9"
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-medium truncate ${
                        isCurrent ? 'text-violet-200 font-semibold' : 'text-white'
                      }`}
                    >
                      {t.title}
                    </div>
                    <div className="text-[11px] text-white/50 truncate">{t.artist}</div>
                  </div>
                </div>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    onRemoveQueueIndex(idx);
                  }}
                  className="p-1.5 rounded-md opacity-0 group-hover:opacity-100 text-white/45 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
);

interface LyricsPanelProps {
  mode: RightPanelMode;
  onChangeMode: (mode: RightPanelMode) => void;
  currentTrack: Track | null;
  subscribeTime: (cb: TimeListener) => () => void;
  lyrics: LyricsPayload | null;
  lyricsLoading: boolean;
  showRomanization: boolean;
  onToggleRomanization: () => void;
  showTranslation: boolean;
  translationLoading: boolean;
  onToggleTranslation: () => void;
  karaokeMode: boolean;
  onToggleKaraokeMode: () => void;
  palette: TrackPalette;
  onSeek: (time: number) => void;
  onOpenEditor: () => void;
  onRetryLyrics: () => void;
  onRemoveLyrics?: () => void;
  aiGenerating?: boolean;
  aiError?: string | null;
  onAiGenerateLyrics?: () => void;
  queue: Track[];
  currentIndex: number;
  coverMap: Record<string, string>;
  onRequestCover: (track: Track) => void;
  onPlayQueueIndex: (idx: number) => void;
  onRemoveQueueIndex: (idx: number) => void;
}

export const LyricsPanel: React.FC<LyricsPanelProps> = React.memo(
  ({
    mode,
    onChangeMode,
    currentTrack,
    subscribeTime,
    lyrics,
    lyricsLoading,
    showRomanization,
    onToggleRomanization,
    showTranslation,
    translationLoading,
    onToggleTranslation,
    karaokeMode,
    onToggleKaraokeMode,
    palette,
    onSeek,
    onOpenEditor,
    onRetryLyrics,
    onRemoveLyrics,
    aiGenerating = false,
    aiError = null,
    onAiGenerateLyrics,
    queue,
    currentIndex,
    coverMap,
    onRequestCover,
    onPlayQueueIndex,
    onRemoveQueueIndex
  }) => {
    const asideRef = useRef<HTMLElement | null>(null);
    const activeLineRef = useRef<HTMLButtonElement | null>(null);
    const [activeLineIndex, setActiveLineIndex] = useState(-1);
    const [panelWidth, setPanelWidth] = useState<number>(() => {
      try {
        const raw = Number(localStorage.getItem('tonedial:lyrics-panel-width'));
        if (Number.isFinite(raw) && raw >= 290 && raw <= 680) return raw;
      } catch {}
      return 390;
    });
    const [viewportWidth, setViewportWidth] = useState<number>(() =>
      typeof window !== 'undefined' ? window.innerWidth : 1360
    );
    const [isResizing, setIsResizing] = useState(false);

    useEffect(() => {
      const onResize = () => setViewportWidth(window.innerWidth);
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }, []);

    const isOverlay = viewportWidth < 900;
    const effectiveWidth =
      viewportWidth < 640
        ? viewportWidth
        : isOverlay
          ? Math.min(panelWidth, Math.max(290, viewportWidth - 76))
          : Math.max(290, Math.min(panelWidth, viewportWidth - 440));

    const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startWidth = effectiveWidth;
      const maxAllowed = window.innerWidth < 900
        ? Math.max(290, window.innerWidth - 76)
        : Math.min(680, Math.max(290, window.innerWidth - 440));
      let latestWidth = startWidth;
      setIsResizing(true);

      const onMove = (ev: PointerEvent) => {
        const delta = startX - ev.clientX;
        latestWidth = Math.round(Math.max(290, Math.min(maxAllowed, startWidth + delta)));
        if (asideRef.current) {
          asideRef.current.style.width = `${latestWidth}px`;
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setIsResizing(false);
        setPanelWidth(latestWidth);
        try {
          localStorage.setItem('tonedial:lyrics-panel-width', String(latestWidth));
        } catch {}
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };

    const handleResetPanelWidth = () => {
      setPanelWidth(390);
      try {
        localStorage.setItem('tonedial:lyrics-panel-width', '390');
      } catch {}
    };

    useEffect(() => {
      if (mode !== 'lyrics' || !lyrics || !lyrics.synced || lyrics.lines.length === 0) {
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
    }, [mode, subscribeTime, lyrics]);

    useEffect(() => {
      if (mode === 'lyrics' && activeLineRef.current) {
        activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, [activeLineIndex, mode]);

    return (
      <AnimatePresence>
        {mode && (
          <motion.aside
            ref={asideRef}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            style={{ width: effectiveWidth, contain: 'layout style paint' }}
            className={`${
              isOverlay
                ? 'absolute inset-y-0 right-0 z-30 shadow-2xl bg-[#0b0e18]/96'
                : 'relative z-20'
            } shrink-0 border-l border-white/[0.07] glass-panel flex flex-col overflow-hidden will-change-transform`}
          >
            {/* Left-edge drag resize handle */}
            <div
              onPointerDown={handleResizePointerDown}
              onDoubleClick={handleResetPanelWidth}
              title="Kéo trái/phải để thay đổi chiều rộng (Nhấp đúp để đặt lại)"
              className="absolute inset-y-0 left-0 w-2 cursor-col-resize z-30 group flex items-center justify-start"
            >
              <div
                className={`h-14 w-[3px] rounded-full transition-colors ${
                  isResizing
                    ? 'bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.8)]'
                    : 'bg-white/0 group-hover:bg-white/35'
                }`}
              />
            </div>

            {/* Header Tabs */}
            <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between gap-2 shrink-0 w-full min-w-0">
              <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.06] border border-white/[0.07] min-w-0">
                <button
                  onClick={() => onChangeMode('lyrics')}
                  className={`relative flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    mode === 'lyrics' ? 'text-white' : 'text-white/60 hover:text-white'
                  }`}
                >
                  {mode === 'lyrics' && (
                    <motion.div
                      layoutId="right-panel-tab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full shadow-md"
                      style={{
                        background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`
                      }}
                    />
                  )}
                  <DenDenMushiIcon size={17} className="relative z-10" />
                  <span className="relative z-10">Lời bài hát</span>
                </button>

                <button
                  onClick={() => onChangeMode('queue')}
                  className={`relative flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    mode === 'queue' ? 'text-white' : 'text-white/60 hover:text-white'
                  }`}
                >
                  {mode === 'queue' && (
                    <motion.div
                      layoutId="right-panel-tab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full shadow-md"
                      style={{
                        background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`
                      }}
                    />
                  )}
                  <TreasureMapIcon size={17} className="relative z-10" />
                  <span className="relative z-10">Hàng chờ ({queue.length})</span>
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => onChangeMode(null)}
                  title="Đóng bảng"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {mode === 'lyrics' ? (
              !currentTrack ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-white/45 gap-2 w-full min-w-0">
                  <DenDenMushiIcon size={34} className="opacity-40" />
                  <p className="text-sm">Hãy chọn một bài hát để xem lời đồng bộ.</p>
                </div>
              ) : (
                <div className="flex-1 flex flex-col overflow-hidden w-full min-w-0">
                  {/* Lyrics Action Bar */}
                  <div className="px-4 py-2 border-b border-white/[0.06] flex items-center justify-end gap-2 text-xs text-white/60 shrink-0 overflow-x-auto">
                    <div className="flex items-center gap-1 shrink-0">
                      {lyrics?.synced && (
                        <button
                          onClick={onToggleKaraokeMode}
                          title={
                            lyrics.wordSynced
                              ? 'Chạy từng chữ (Chuẩn từng từ YRC/LRC)'
                              : 'Chạy từng chữ (Karaoke)'
                          }
                          className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                            karaokeMode
                              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                              : 'bg-white/[0.06] text-white/60 hover:text-white'
                          }`}
                        >
                          <SunnySparkIcon size={16} />
                          <span>Karaoke</span>
                        </button>
                      )}
                      {lyrics?.hasRomanization && (
                        <button
                          onClick={onToggleRomanization}
                          title="Bật / Tắt phiên âm"
                          className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                            showRomanization
                              ? 'bg-violet-500/25 text-violet-200 border border-violet-400/35'
                              : 'bg-white/[0.06] text-white/60 hover:text-white'
                          }`}
                        >
                          <RomanizeIcon size={16} />
                          <span>Phiên âm</span>
                        </button>
                      )}
                      {lyrics?.status === 'found' && (lyrics.canTranslate || lyrics.hasTranslation) && (
                        <button
                          onClick={onToggleTranslation}
                          title="Bật / Tắt dịch lời bài hát sang tiếng Việt"
                          className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                            showTranslation
                              ? 'bg-sky-500/25 text-sky-200 border border-sky-400/35'
                              : 'bg-white/[0.06] text-white/60 hover:text-white'
                          }`}
                        >
                          {translationLoading ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Languages size={13} />
                          )}
                          <span>Dịch</span>
                        </button>
                      )}
                      <button
                        onClick={onRetryLyrics}
                        title="Tìm lại tự động"
                        className="p-1.5 rounded-md hover:bg-white/10 text-white/65 hover:text-white transition cursor-pointer"
                      >
                        <RefreshCw size={13} />
                      </button>
                      {lyrics?.status === 'found' && onRemoveLyrics && (
                        <button
                          onClick={onRemoveLyrics}
                          title="Xóa lời bài hát (đánh dấu không lời)"
                          className="p-1.5 rounded-md hover:bg-rose-500/15 text-white/65 hover:text-rose-300 transition cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                      <button
                        onClick={onOpenEditor}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/[0.08] hover:bg-white/15 text-white/90 whitespace-nowrap transition cursor-pointer"
                      >
                        <EditLyricsIcon size={16} />
                        <span>Sửa</span>
                      </button>
                    </div>
                  </div>

                  {/* Lyrics Body (crisp opacity & scale hierarchy, zero per-line blur) */}
                  <div className="flex-1 overflow-y-auto px-5 py-6 [mask-image:linear-gradient(to_bottom,transparent,black_8%,black_90%,transparent)]">
                    {lyricsLoading ? (
                      <div className="h-full flex flex-col items-center justify-center gap-3 text-white/50">
                        <RefreshCw size={24} className="animate-spin text-violet-400" />
                        <p className="text-xs">Đang tìm lời bài hát...</p>
                      </div>
                    ) : lyrics && lyrics.synced && lyrics.lines.length > 0 ? (
                      <div className="space-y-3.5 py-14">
                        {lyrics.lines.map((line, i) => {
                          const isActive = i === activeLineIndex;
                          const dist = activeLineIndex >= 0 ? Math.abs(i - activeLineIndex) : 1;
                          const isPast = activeLineIndex >= 0 && i < activeLineIndex;
                          return (
                            <button
                              key={`${line.time}-${i}`}
                              ref={isActive ? activeLineRef : null}
                              onClick={() => onSeek(Math.max(0, line.time))}
                              style={{
                                color: isActive ? '#FFFFFF' : undefined,
                                textShadow: isActive
                                  ? '0 0 24px rgba(255, 255, 255, 0.35), 0 0 10px rgba(254, 243, 199, 0.22)'
                                  : undefined
                              }}
                              className={`block w-full text-left transition-all duration-200 ease-out leading-relaxed cursor-pointer ${
                                isActive
                                  ? 'text-white text-[19px] font-bold scale-[1.03] origin-left'
                                  : isPast
                                    ? 'text-white/28 text-sm hover:text-white/80'
                                    : dist === 1
                                      ? 'text-white/60 text-sm hover:text-white/90'
                                      : 'text-white/36 text-sm hover:text-white/85'
                              }`}
                            >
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
                                  className={`font-normal tracking-wide mt-0.5 ${
                                    isActive
                                      ? 'text-xs text-violet-200/90'
                                      : 'text-[11px] opacity-75'
                                  }`}
                                >
                                  {line.romanized}
                                </div>
                              )}
                              {showTranslation && line.translated && (
                                <div
                                  className={`font-normal mt-0.5 ${
                                    isActive
                                      ? 'text-xs text-sky-200/85'
                                      : 'text-[11px] text-sky-100/65'
                                  }`}
                                >
                                  {line.translated}
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-white/55 px-2">
                        <DenDenMushiIcon size={30} className="opacity-40" />
                        <p className="text-sm">Chưa có lời đồng bộ theo timestamp.</p>
                        {aiError && (
                          <div className="text-xs px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 max-w-xs">
                            {aiError}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {onAiGenerateLyrics && (
                            <button
                              onClick={onAiGenerateLyrics}
                              disabled={aiGenerating}
                              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-black text-xs font-bold shadow-lg transition hover:scale-105 disabled:opacity-60 cursor-pointer"
                            >
                              {aiGenerating ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <Wand2 size={14} />
                              )}
                              <span>{aiGenerating ? 'AI đang tạo LRC...' : 'AI Tạo LRC tự động'}</span>
                            </button>
                          )}
                          <button
                            onClick={onOpenEditor}
                            className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition cursor-pointer"
                          >
                            Tìm / Dán .LRC
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )
            ) : (
              <VirtualizedQueue
                queue={queue}
                currentIndex={currentIndex}
                coverMap={coverMap}
                onRequestCover={onRequestCover}
                onPlayQueueIndex={onPlayQueueIndex}
                onRemoveQueueIndex={onRemoveQueueIndex}
              />
            )}
          </motion.aside>
        )}
      </AnimatePresence>
    );
  }
);
