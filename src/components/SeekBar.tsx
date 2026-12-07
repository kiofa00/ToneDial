import React, { useEffect, useId, useRef, useState } from 'react';
import { TrackPalette, formatTime, withAlpha } from '../utils/text';
import { TimeListener } from '../hooks/useAudioPlayer';

interface SeekBarProps {
  subscribeTime: (cb: TimeListener) => () => void;
  duration: number;
  disabled?: boolean;
  palette: TrackPalette;
  onSeek: (time: number) => void;
  variant?: 'bar' | 'immersive';
}

const TinySunnyShip: React.FC<{ size: number; primary: string }> = ({ size, primary }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{
      filter: `drop-shadow(0 2px 6px ${withAlpha(primary, 0.75)}) drop-shadow(0 0 4px rgba(251, 191, 36, 0.55))`
    }}
  >
    {/* Main billowing sail */}
    <path
      d="M15.5 4.5C21 7.2 23.2 13 22 18.8H15.5V4.5Z"
      fill="#FFFDF5"
      stroke="#FDE68A"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
    {/* Front jib sail */}
    <path
      d="M14.2 6.8C10.5 9.8 9.2 14 9.8 18.5H14.2V6.8Z"
      fill="#FEF3C7"
      stroke="#FCD34D"
      strokeWidth="0.8"
      strokeLinejoin="round"
    />
    {/* Mast & Sunny sun-flag */}
    <line x1="15" y1="3.5" x2="15" y2="21.5" stroke="#F59E0B" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M15 3.5L19.5 4.8L15 6.2Z" fill="#FB7185" />
    {/* Wooden hull */}
    <path
      d="M5.5 20.5H26.5L23.8 25.2C23.3 26.1 22.3 26.6 21.3 26.6H10.6C9.5 26.6 8.6 26.1 8.1 25.1L5.5 20.5Z"
      fill="#D97706"
      stroke="#FDE68A"
      strokeWidth="1"
      strokeLinejoin="round"
    />
    {/* Deck stripe & figurehead */}
    <path d="M7.2 22.4H24.6" stroke="#FEF3C7" strokeWidth="0.9" strokeOpacity="0.85" />
    <circle cx="25.5" cy="21.4" r="2.2" fill="#FBBF24" stroke="#FFFBEB" strokeWidth="0.8" />
    {/* Tiny ocean spray dots */}
    <circle cx="4.5" cy="26.5" r="1" fill="#7DD3FC" fillOpacity="0.85" />
    <circle cx="8" cy="27.2" r="0.8" fill="#BAE6FD" fillOpacity="0.7" />
  </svg>
);

const OceanWaveStrip: React.FC<{
  gradientId: string;
  primary: string;
  secondary: string;
  accent: string;
  height: number;
}> = ({ gradientId, primary, secondary, accent, height }) => (
  <svg
    className="w-[200%] h-full animate-wave-drift"
    viewBox="0 0 240 16"
    preserveAspectRatio="none"
    style={{ height }}
  >
    <defs>
      <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor={primary} />
        <stop offset="50%" stopColor={secondary || '#38bdf8'} />
        <stop offset="100%" stopColor={accent || '#fbbf24'} />
      </linearGradient>
    </defs>
    <path
      d="M0 8 Q 10 3, 20 8 T 40 8 T 60 8 T 80 8 T 100 8 T 120 8 T 140 8 T 160 8 T 180 8 T 200 8 T 220 8 T 240 8 L 240 16 L 0 16 Z"
      fill={`url(#${gradientId})`}
    />
    <path
      d="M0 8 Q 10 3, 20 8 T 40 8 T 60 8 T 80 8 T 100 8 T 120 8 T 140 8 T 160 8 T 180 8 T 200 8 T 220 8 T 240 8"
      fill="none"
      stroke="rgba(224, 242, 254, 0.85)"
      strokeWidth="1.6"
    />
  </svg>
);

export const SeekBar: React.FC<SeekBarProps> = React.memo(
  ({ subscribeTime, duration, disabled = false, palette, onSeek, variant = 'bar' }) => {
    const uid = useId().replace(/:/g, '');
    const trackRef = useRef<HTMLDivElement | null>(null);
    const waveClipRef = useRef<HTMLDivElement | null>(null);
    const thumbRef = useRef<HTMLDivElement | null>(null);
    const currentTextRef = useRef<HTMLSpanElement | null>(null);
    const durationRef = useRef(duration);
    durationRef.current = duration;

    const [hoverRatio, setHoverRatio] = useState<number | null>(null);
    const draggingRef = useRef(false);

    const applyVisualRatio = (ratio: number) => {
      const clamped = Math.max(0, Math.min(1, ratio));
      if (waveClipRef.current) {
        waveClipRef.current.style.clipPath = `inset(0 ${(1 - clamped) * 100}% 0 0)`;
      }
      if (thumbRef.current) {
        thumbRef.current.style.left = `${clamped * 100}%`;
      }
    };

    useEffect(() => {
      return subscribeTime((time, dur) => {
        if (draggingRef.current) return;
        const effectiveDur = dur > 0 ? dur : durationRef.current;
        const ratio = effectiveDur > 0 ? Math.max(0, Math.min(1, time / effectiveDur)) : 0;
        applyVisualRatio(ratio);
        if (currentTextRef.current) {
          currentTextRef.current.textContent = formatTime(time);
        }
      });
    }, [subscribeTime]);

    const getRatioFromClientX = (clientX: number) => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    };

    const previewRatio = (ratio: number) => {
      applyVisualRatio(ratio);
      if (currentTextRef.current) {
        currentTextRef.current.textContent = formatTime(ratio * (durationRef.current || 1));
      }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      draggingRef.current = true;
      const r = getRatioFromClientX(e.clientX);
      previewRatio(r);
      setHoverRatio(r);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      const r = getRatioFromClientX(e.clientX);
      setHoverRatio(r);
      if (draggingRef.current) {
        previewRatio(r);
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      const r = getRatioFromClientX(e.clientX);
      onSeek(r * (durationRef.current || 1));
    };

    const isImmersive = variant === 'immersive';
    const shipSize = isImmersive ? 27 : 22;
    const waveHeight = isImmersive ? 14 : 11;

    const renderWaveTrack = () => (
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          if (!draggingRef.current) setHoverRatio(null);
        }}
        className={`relative flex-1 ${isImmersive ? 'h-7' : 'h-6'} flex items-center group touch-none ${
          disabled ? 'pointer-events-none opacity-40' : 'cursor-pointer'
        }`}
      >
        {hoverRatio !== null && !disabled && (
          <div
            className="absolute -top-8 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[#121524]/95 border border-white/15 shadow-xl text-[10px] font-semibold text-white tabular-nums pointer-events-none z-20"
            style={{ left: `${hoverRatio * 100}%` }}
          >
            {formatTime(hoverRatio * (duration || 1))}
          </div>
        )}

        {/* Calm unplayed ocean horizon */}
        <div
          className="relative w-full rounded-full overflow-hidden bg-white/[0.08] border border-white/[0.06]"
          style={{ height: waveHeight }}
        >
          {/* Animated ocean wave crest clipped smoothly to current progress */}
          <div
            ref={waveClipRef}
            className="absolute inset-0 overflow-hidden"
            style={{ clipPath: 'inset(0 100% 0 0)' }}
          >
            <OceanWaveStrip
              gradientId={`wave-${uid}`}
              primary={palette.primary}
              secondary={palette.secondary}
              accent={palette.accent}
              height={waveHeight}
            />
          </div>
        </div>

        {/* Sailing Thousand Sunny ship gliding across the wave crest */}
        <div
          ref={thumbRef}
          className={`absolute -translate-x-1/2 pointer-events-none transition-transform duration-150 ${
            disabled ? 'opacity-0' : 'opacity-95 group-hover:scale-115'
          }`}
          style={{
            left: '0%',
            top: isImmersive ? '-6px' : '-5px'
          }}
        >
          <div className={disabled ? '' : 'animate-ship-bob'}>
            <TinySunnyShip size={shipSize} primary={palette.primary} />
          </div>
        </div>
      </div>
    );

    if (isImmersive) {
      return (
        <div className="w-full space-y-1.5">
          {renderWaveTrack()}
          <div className="flex justify-between text-xs text-white/55 tabular-nums">
            <span ref={currentTextRef}>0:00</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full flex items-center gap-2.5">
        <span
          ref={currentTextRef}
          className="w-10 text-right text-[11px] text-white/55 tabular-nums"
        >
          0:00
        </span>
        {renderWaveTrack()}
        <span className="w-10 text-[11px] text-white/55 tabular-nums">
          {formatTime(duration)}
        </span>
      </div>
    );
  }
);
