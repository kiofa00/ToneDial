import React, { useEffect, useState } from 'react';
import { Maximize2, Music2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { MiniCommand, MiniPlayerState } from '../types';
import { formatTime, withAlpha } from '../utils/text';

interface MiniPlayerIslandProps {
  /** Standalone Electron Mini Window (?mini=1) when undefined; inline web preview when provided */
  externalState?: MiniPlayerState;
  onCommand?: (cmd: MiniCommand) => void;
}

const DEFAULT_MINI_STATE: MiniPlayerState = {
  hasTrack: false,
  title: 'ToneDial',
  artist: 'Chọn bài hát để phát nhạc',
  primaryColor: '#8b5cf6',
  secondaryColor: '#0ea5e9',
  isPlaying: false,
  time: 0,
  duration: 0
};

export const MiniPlayerIsland: React.FC<MiniPlayerIslandProps> = ({
  externalState,
  onCommand
}) => {
  const isStandalone = externalState === undefined;
  const [ipcState, setIpcState] = useState<MiniPlayerState>(DEFAULT_MINI_STATE);
  const [revealed, setRevealed] = useState<boolean>(!isStandalone);

  useEffect(() => {
    if (!isStandalone) return;
    let mounted = true;
    window.toneDialApi
      .getMiniState()
      .then(initial => {
        if (mounted && initial) setIpcState(initial);
      })
      .catch(() => {});

    const unsubState = window.toneDialApi.onMiniState(next => {
      if (mounted && next) setIpcState(next);
    });
    const unsubReveal = window.toneDialApi.onMiniReveal(nextRevealed => {
      if (mounted) setRevealed(nextRevealed);
    });
    return () => {
      mounted = false;
      unsubState();
      unsubReveal();
    };
  }, [isStandalone]);

  const state = externalState ?? ipcState;
  const dispatch = (cmd: MiniCommand) => {
    if (onCommand) onCommand(cmd);
    else window.toneDialApi.sendMiniCommand(cmd).catch(() => {});
  };

  const pct =
    state.duration > 0 ? Math.max(0, Math.min(100, (state.time / state.duration) * 100)) : 0;

  const primary = state.primaryColor || '#8b5cf6';
  const secondary = state.secondaryColor || '#0ea5e9';
  const subtitle = state.lyricTranslation
    ? `${state.lyricLine} • ${state.lyricTranslation}`
    : state.lyricLine || state.artist;

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!state.hasTrack || state.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    dispatch({ type: 'seek', time: ratio * state.duration });
  };

  return (
    <div
      className={
        isStandalone
          ? 'w-full h-full flex items-center justify-center p-3.5 select-none'
          : 'w-full select-none'
      }
    >
      <div
        className={`relative w-full h-[78px] rounded-[26px] border border-white/18 overflow-hidden flex items-center gap-3 px-3.5 ${
          isStandalone
            ? `app-drag bg-[#0b0e1a]/95 will-change-[opacity,transform] ${
                revealed
                  ? 'opacity-100 scale-100 transition-[opacity,transform] duration-150 ease-out'
                  : 'opacity-0 scale-[0.96] pointer-events-none'
              }`
            : 'bg-[#0b0e1a]/88 backdrop-blur-2xl'
        }`}
        style={{
          boxShadow: `0 14px 36px -8px rgba(0,0,0,0.85), 0 0 28px -8px ${withAlpha(primary, 0.48)}, inset 0 1px 0 0 rgba(255,255,255,0.22)`
        }}
      >
        {/* Ambient Island Glow */}
        <div
          className="pointer-events-none absolute -inset-4 opacity-30 blur-2xl"
          style={{
            background: `radial-gradient(circle at 18% 50%, ${primary}, transparent 55%), radial-gradient(circle at 85% 50%, ${secondary}, transparent 55%)`
          }}
        />

        {/* Cover Thumbnail (click to restore full app) */}
        <button
          type="button"
          onClick={() => dispatch({ type: 'restore' })}
          title="Mở lại cửa sổ ToneDial chính"
          className="app-no-drag group relative w-11 h-11 rounded-2xl overflow-hidden shrink-0 border border-white/15 bg-white/10 flex items-center justify-center cursor-pointer"
        >
          {state.coverUrl ? (
            <img
              src={state.coverUrl}
              alt={state.title}
              className={`w-full h-full object-cover transition-transform duration-500 ${
                state.isPlaying ? 'scale-105' : 'scale-100'
              }`}
            />
          ) : (
            <Music2 size={18} className="text-white/60" />
          )}

          {state.isPlaying && (
            <div className="absolute bottom-1 right-1 flex items-end gap-[2px] px-1 py-0.5 rounded bg-black/55 backdrop-blur-sm">
              <span className="w-[2px] h-2 bg-emerald-300 rounded-full animate-pulse" />
              <span className="w-[2px] h-3 bg-cyan-300 rounded-full animate-pulse [animation-delay:120ms]" />
              <span className="w-[2px] h-1.5 bg-amber-300 rounded-full animate-pulse [animation-delay:240ms]" />
            </div>
          )}
        </button>

        {/* Track Title + Live Lyric / Artist */}
        <div className="relative z-10 min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-white truncate leading-tight">
              {state.title || 'ToneDial'}
            </span>
            {state.hasTrack && state.duration > 0 && (
              <span className="text-[10px] tabular-nums text-white/45 shrink-0">
                {formatTime(state.time)}
              </span>
            )}
          </div>
          <div
            className={`text-[11px] truncate mt-0.5 leading-snug ${
              state.lyricLine ? 'text-amber-100/85 font-medium' : 'text-white/55'
            }`}
            title={subtitle}
          >
            {subtitle}
          </div>
        </div>

        {/* Transport & Window Controls */}
        <div className="app-no-drag relative z-10 flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!state.hasTrack}
            onClick={() => dispatch({ type: 'prev' })}
            title="Bài trước"
            className="w-7 h-7 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/12 disabled:opacity-35 transition cursor-pointer"
          >
            <SkipBack size={13} />
          </button>

          <button
            type="button"
            disabled={!state.hasTrack}
            onClick={() => dispatch({ type: 'play-pause' })}
            title={state.isPlaying ? 'Tạm dừng' : 'Phát'}
            className="w-8 h-8 rounded-full flex items-center justify-center bg-white text-black hover:scale-105 active:scale-95 disabled:opacity-40 transition shadow-md cursor-pointer mx-0.5"
          >
            {state.isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
          </button>

          <button
            type="button"
            disabled={!state.hasTrack}
            onClick={() => dispatch({ type: 'next' })}
            title="Bài tiếp theo"
            className="w-7 h-7 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/12 disabled:opacity-35 transition cursor-pointer"
          >
            <SkipForward size={13} />
          </button>

          <div className="w-[1px] h-4 bg-white/12 mx-1" />

          <button
            type="button"
            onClick={() => dispatch({ type: 'restore' })}
            title="Mở lại ứng dụng chính"
            className="w-6 h-6 rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/12 transition cursor-pointer"
          >
            <Maximize2 size={11} />
          </button>

          <button
            type="button"
            onClick={() => dispatch({ type: 'close' })}
            title="Ẩn Mini Player"
            className="w-6 h-6 rounded-full flex items-center justify-center text-white/55 hover:text-rose-200 hover:bg-rose-500/25 transition cursor-pointer"
          >
            <X size={12} />
          </button>
        </div>

        {/* Clickable Bottom Progress Edge */}
        <div
          onClick={handleProgressClick}
          className="app-no-drag absolute inset-x-3 bottom-0 h-[5px] flex items-end cursor-pointer group"
          title="Nhấp để tua nhanh"
        >
          <div className="w-full h-[2.5px] group-hover:h-[4px] transition-all bg-white/10 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${revealed ? 'transition-[width] duration-150' : ''}`}
              style={{
                width: `${pct}%`,
                background: `linear-gradient(90deg, ${primary}, ${secondary})`
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
