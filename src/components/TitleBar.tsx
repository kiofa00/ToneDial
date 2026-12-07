import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  X,
  Minus,
  Square,
  Copy,
  RefreshCw,
  PictureInPicture2
} from 'lucide-react';
import { ScanProgress } from '../types';
import { TrackPalette, withAlpha } from '../utils/text';
import toneDialLogo from '../assets/tonedial-logo.png';
import { SearchIcon } from './OnePieceIcons';
import { GlassButton } from './GlassButton';
import { IS_CAPACITOR_NATIVE } from '../mobile/toneDialNative';

interface TitleBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  scanProgress: ScanProgress | null;
  totalTracks: number;
  palette: TrackPalette;
  isPlaying: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onOpenMiniPlayer?: () => void;
  miniOpen?: boolean;
  gear5Mode?: boolean;
  onToggleGear5?: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = React.memo(({
  searchQuery,
  onSearchChange,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  scanProgress,
  totalTracks,
  palette,
  isPlaying,
  searchInputRef,
  onOpenMiniPlayer,
  miniOpen = false,
  gear5Mode = false,
  onToggleGear5
}) => {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    window.toneDialApi.isWindowMaximized().then(setIsMaximized).catch(() => {});
    return window.toneDialApi.onMaximizedChange(setIsMaximized);
  }, []);

  const isScanning = scanProgress && !scanProgress.done;
  const scanPct =
    isScanning && scanProgress.total > 0
      ? Math.round((scanProgress.scanned / scanProgress.total) * 100)
      : 0;

  return (
    <header
      className={`min-h-14 ${
        IS_CAPACITOR_NATIVE ? 'mobile-safe-top py-1.5 pr-3 sm:pr-4' : 'h-14 pr-0'
      } pl-3 sm:pl-4 flex items-center justify-between gap-2 sm:gap-4 border-b border-white/[0.07] bg-[#0a0c15]/92 app-drag shrink-0 z-30`}
    >
      {/* Left: Brand + History Nav */}
      <div className="flex items-center gap-2 sm:gap-3 app-no-drag shrink-0">
        <div className="flex items-center gap-2 pr-1 sm:pr-2">
          <button
            type="button"
            onClick={onToggleGear5}
            title="Mũ Rơm Bí Mật — Bấm để bật/tắt Gear 5 (Drums of Liberation)"
            className={`group relative w-8 h-8 rounded-xl overflow-visible shrink-0 border transition-all duration-700 cursor-pointer ${
              gear5Mode
                ? 'border-white/80 scale-[1.06] gear5-badge-pulse'
                : isPlaying
                  ? 'border-amber-300/60 scale-[1.03]'
                  : 'border-amber-400/30 hover:border-amber-300/70'
            }`}
            style={{
              boxShadow: gear5Mode
                ? '0 0 22px rgba(255, 255, 255, 0.8), 0 0 10px rgba(254, 243, 199, 0.55)'
                : isPlaying
                  ? `0 0 18px -2px ${withAlpha(palette.primary, 0.75)}`
                  : '0 4px 12px -2px rgba(245, 158, 11, 0.35)'
            }}
          >
            <div className="w-full h-full rounded-xl overflow-hidden">
              <img
                src={toneDialLogo}
                alt="ToneDial"
                className={`w-full h-full object-cover transition-all duration-700 ${
                  gear5Mode ? 'brightness-125 contrast-110 saturate-50' : ''
                }`}
                draggable={false}
              />
            </div>
            {/* Hidden Straw Hat icon perched on the logo corner */}
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              className={`pointer-events-none absolute -top-1.5 -right-1.5 transition-transform duration-300 group-hover:scale-125 group-hover:-rotate-12 ${
                gear5Mode ? 'drop-shadow-[0_0_6px_rgba(255,255,255,0.95)]' : 'drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]'
              }`}
            >
              <path d="M2.5 14.5C7 12.5 17 12.5 21.5 14.5" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M6.5 13.5C7.2 8.5 16.8 8.5 17.5 13.5Z" fill="#FDE68A" stroke="#F59E0B" strokeWidth="1" />
              <path d="M7.2 12.2H16.8" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
          <div className="hidden sm:flex flex-col leading-none">
            <span
              className={`font-extrabold tracking-tight text-sm bg-clip-text text-transparent transition-all duration-700 ${
                gear5Mode
                  ? 'bg-gradient-to-r from-white via-slate-100 to-amber-100 drop-shadow-[0_0_10px_rgba(255,255,255,0.75)]'
                  : 'bg-gradient-to-r from-amber-200 via-amber-400 to-rose-300'
              }`}
            >
              ToneDial
            </span>
            <span
              className={`text-[10px] font-medium mt-0.5 transition-colors duration-700 ${
                gear5Mode ? 'text-white/85 tracking-wide' : 'text-amber-200/55'
              }`}
            >
              {gear5Mode ? 'Gear 5 • Nika' : 'Grand Line Audio'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <GlassButton
            variant="icon"
            size="xs"
            onClick={onBack}
            disabled={!canGoBack}
            title="Quay lại"
          >
            <ChevronLeft size={15} />
          </GlassButton>
          <GlassButton
            variant="icon"
            size="xs"
            onClick={onForward}
            disabled={!canGoForward}
            title="Tiến tới"
          >
            <ChevronRight size={15} />
          </GlassButton>
        </div>
      </div>

      {/* Center: Global Search with gradient focus glow */}
      <div className="flex-1 min-w-[120px] max-w-md app-no-drag">
        <div className="relative group">
          <div
            className="absolute -inset-[1px] rounded-full opacity-0 group-focus-within:opacity-75 blur-[2px] transition duration-300 pointer-events-none"
            style={{
              background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary}, ${palette.accent})`
            }}
          />
          <div className="relative flex items-center">
            <span className="absolute left-3 pointer-events-none flex items-center opacity-80 group-focus-within:opacity-100 transition">
              <SearchIcon size={18} />
            </span>
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={e => onSearchChange(e.target.value)}
              placeholder="Tìm bài hát, ca sĩ, thể loại... (Ctrl+K)"
              className="w-full h-9 pl-10 pr-8 rounded-full bg-[#101320]/90 hover:bg-[#141828]/95 border border-white/[0.09] focus:border-white/25 text-sm text-white placeholder:text-white/40 outline-none transition"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 w-5 h-5 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/15 transition"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right: Sync status + Flush browser-style window controls */}
      <div className="h-full flex items-stretch gap-2 sm:gap-3 app-no-drag shrink-0">
        <div className="hidden lg:flex self-center items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.08] text-xs text-white/70 relative overflow-hidden">
          {isScanning ? (
            <>
              <div
                className="absolute inset-y-0 left-0 bg-violet-500/20 transition-all duration-300"
                style={{ width: `${scanPct}%` }}
              />
              <RefreshCw size={12} className="animate-spin text-violet-300 relative z-10" />
              <span className="relative z-10 tabular-nums">
                Đang quét {scanProgress.scanned}/{scanProgress.total}
              </span>
            </>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              <span className="tabular-nums">{totalTracks.toLocaleString('vi-VN')} bài hát</span>
            </>
          )}
        </div>

        {!IS_CAPACITOR_NATIVE && (
          <div className="flex items-stretch h-full">
            {onOpenMiniPlayer && (
              <button
                onClick={onOpenMiniPlayer}
                title="Mini Player nổi (Dynamic Island)"
                className={`w-11 h-full flex items-center justify-center transition-colors cursor-pointer ${
                  miniOpen
                    ? 'bg-sky-500/25 text-sky-200'
                    : 'text-white/65 hover:text-white hover:bg-white/[0.09] active:bg-white/[0.14]'
                }`}
              >
                <PictureInPicture2 size={14} />
              </button>
            )}
            <button
              onClick={() => window.toneDialApi.minimizeWindow()}
              title="Thu nhỏ"
              className="w-11 h-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/[0.09] active:bg-white/[0.14] transition-colors cursor-pointer"
            >
              <Minus size={14} />
            </button>
            <button
              onClick={() => window.toneDialApi.toggleMaximizeWindow()}
              title={isMaximized ? 'Khôi phục' : 'Phóng to'}
              className="w-11 h-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/[0.09] active:bg-white/[0.14] transition-colors cursor-pointer"
            >
              {isMaximized ? <Copy size={12} /> : <Square size={12} />}
            </button>
            <button
              onClick={() => window.toneDialApi.closeWindow()}
              title="Đóng"
              className="w-12 h-full flex items-center justify-center text-white/65 hover:text-white hover:bg-[#e81123] active:bg-[#c50f1f] transition-colors cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
});
