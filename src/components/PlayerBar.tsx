import React, { useEffect, useRef } from 'react';
import { RepeatMode, RightPanelMode, Track } from '../types';
import { TrackPalette, withAlpha } from '../utils/text';
import { TimeListener } from '../hooks/useAudioPlayer';
import { TrackArtwork } from './TrackArtwork';
import { AudioVisualizer } from './AudioVisualizer';
import { SeekBar } from './SeekBar';
import { GlassSelect, GlassSelectOption } from './GlassSelect';
import { GlassButton } from './GlassButton';
import {
  DenDenMushiIcon,
  FullscreenIcon,
  MeraHeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RepeatIcon,
  ShuffleIcon,
  TreasureMapIcon,
  VolumeIcon,
  VolumeMuteIcon
} from './OnePieceIcons';

const PLAYBACK_RATE_OPTIONS: GlassSelectOption<number>[] = [
  { value: 0.75, label: '0.75x' },
  { value: 1, label: '1.0x' },
  { value: 1.15, label: '1.15x' },
  { value: 1.25, label: '1.25x' },
  { value: 1.5, label: '1.5x' }
];

interface PlayerBarProps {
  currentTrack: Track | null;
  coverUrl?: string;
  palette: TrackPalette;
  isPlaying: boolean;
  subscribeTime: (cb: TimeListener) => () => void;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  isFavorite: boolean;
  rightPanel: RightPanelMode;
  audioError: string | null;
  analyserRef: React.RefObject<AnalyserNode | null>;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onChangeRate: (rate: number) => void;
  onToggleFavorite: () => void;
  onToggleRightPanel: (mode: RightPanelMode) => void;
  onOpenImmersive: () => void;
  onRequestCover: (track: Track) => void;
  onArtistClick: (artist: string) => void;
  onEditCurrentTrack?: () => void;
}

interface MobileProgressHairlineProps {
  subscribeTime: (cb: TimeListener) => () => void;
  duration: number;
  palette: TrackPalette;
}

const MobileProgressHairline: React.FC<MobileProgressHairlineProps> = React.memo(
  ({ subscribeTime, duration, palette }) => {
    const barRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
      return subscribeTime((t, d) => {
        const total = d || duration || 0;
        const pct = total > 0 ? Math.min(100, Math.max(0, (t / total) * 100)) : 0;
        if (barRef.current) {
          barRef.current.style.width = `${pct}%`;
        }
      });
    }, [subscribeTime, duration]);

    return (
      <div className="pointer-events-none absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-white/10 overflow-hidden">
        <div
          ref={barRef}
          className="h-full rounded-full transition-[width] duration-100"
          style={{
            width: '0%',
            background: `linear-gradient(90deg, ${palette.primary}, ${palette.accent})`
          }}
        />
      </div>
    );
  }
);

export const PlayerBar: React.FC<PlayerBarProps> = React.memo(
  ({
    currentTrack,
    coverUrl,
    palette,
    isPlaying,
    subscribeTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    playbackRate,
    isFavorite,
    rightPanel,
    audioError,
    analyserRef,
    onTogglePlay,
    onNext,
    onPrev,
    onSeek,
    onVolumeChange,
    onToggleMute,
    onToggleShuffle,
    onCycleRepeat,
    onChangeRate,
    onToggleFavorite,
    onToggleRightPanel,
    onOpenImmersive,
    onRequestCover,
    onArtistClick,
    onEditCurrentTrack
  }) => {
    return (
      <div className="px-2 sm:px-3 pb-1.5 md:pb-3 pt-1 shrink-0 z-30">
        {/* Compact Mobile Mini Player (< md) */}
        <footer className="md:hidden relative h-16 px-2.5 rounded-2xl border border-white/[0.11] glass-dock flex items-center justify-between gap-2 overflow-hidden">
          {currentTrack ? (
            <button
              type="button"
              onClick={onOpenImmersive}
              className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
            >
              <TrackArtwork
                track={currentTrack}
                coverUrl={coverUrl}
                onRequestCover={onRequestCover}
                sizeClass="w-11 h-11"
                roundedClass="rounded-xl border border-white/15 shrink-0"
                eager
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-white truncate">
                  {currentTrack.title}
                </div>
                <div className="text-[11px] text-white/60 truncate">
                  {audioError ? (
                    <span className="text-rose-300">{audioError}</span>
                  ) : (
                    currentTrack.artist
                  )}
                </div>
              </div>
            </button>
          ) : (
            <div className="text-xs text-white/50 pl-1.5 flex-1 truncate">
              Chọn một bài hát để bắt đầu nghe
            </div>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <GlassButton
              variant="icon"
              size="sm"
              active={isFavorite}
              activeTint="gold"
              onClick={onToggleFavorite}
              disabled={!currentTrack}
              title="Yêu thích"
            >
              <MeraHeartIcon size={18} filled={isFavorite} />
            </GlassButton>
            <GlassButton
              variant="play"
              size="md"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              title="Phát / Tạm dừng"
            >
              {isPlaying ? <PauseIcon size={19} /> : <PlayIcon size={19} className="ml-0.5" />}
            </GlassButton>
            <GlassButton
              variant="icon"
              size="sm"
              onClick={onNext}
              disabled={!currentTrack}
              title="Bài tiếp theo"
            >
              <NextIcon size={18} />
            </GlassButton>
            <GlassButton
              variant="icon"
              size="sm"
              active={rightPanel === 'lyrics'}
              activeTint="gold"
              onClick={() => onToggleRightPanel(rightPanel === 'lyrics' ? null : 'lyrics')}
              title="Lời bài hát"
            >
              <DenDenMushiIcon size={17} />
            </GlassButton>
          </div>

          {currentTrack && (
            <MobileProgressHairline
              subscribeTime={subscribeTime}
              duration={duration}
              palette={palette}
            />
          )}
        </footer>

        {/* Desktop Player Dock (>= md) */}
        <footer className="hidden md:flex relative h-20 sm:h-21 px-2.5 sm:px-4 rounded-2xl border border-white/[0.11] glass-dock items-center justify-between gap-2 sm:gap-3 lg:gap-4 overflow-visible">
          {/* Dynamic top hairline accent */}
          <div
            className="pointer-events-none absolute top-0 left-6 right-6 h-[1.5px] rounded-full opacity-75 transition-all duration-700"
            style={{
              background: `linear-gradient(90deg, transparent, ${palette.primary}, ${palette.accent}, transparent)`
            }}
          />

          {/* Left: Track Info */}
          <div className="flex items-center gap-2 sm:gap-3 w-[28%] min-w-0">
            {currentTrack ? (
              <>
                <button
                  onClick={onOpenImmersive}
                  className="group relative shrink-0 cursor-pointer rounded-xl"
                  style={{
                    boxShadow: `0 4px 18px -2px ${withAlpha(palette.primary, 0.55)}`
                  }}
                  title="Mở toàn màn hình (F)"
                >
                  <TrackArtwork
                    track={currentTrack}
                    coverUrl={coverUrl}
                    onRequestCover={onRequestCover}
                    sizeClass="w-11 h-11 sm:w-13 sm:h-13"
                    roundedClass="rounded-xl border border-white/15"
                    eager
                  />
                  <div className="absolute inset-0 rounded-xl bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <FullscreenIcon size={19} />
                  </div>
                </button>

                <div className="min-w-0 flex-1 group/trackinfo">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{currentTrack.title}</div>
                    {onEditCurrentTrack && (
                      <button
                        type="button"
                        onClick={onEditCurrentTrack}
                        title="Sửa thông tin bài hát"
                        className="p-1 rounded-md text-white/40 opacity-0 group-hover/trackinfo:opacity-100 hover:text-amber-300 hover:bg-white/10 transition shrink-0 cursor-pointer"
                      >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                        </svg>
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => onArtistClick(currentTrack.artist)}
                    className="text-xs text-white/60 hover:text-white hover:underline truncate block max-w-full text-left cursor-pointer"
                  >
                    {currentTrack.artist}
                  </button>
                  {audioError && <div className="text-[10px] text-rose-400 truncate">{audioError}</div>}
                </div>

                <GlassButton
                  variant="icon"
                  size="sm"
                  active={isFavorite}
                  activeTint="gold"
                  onClick={onToggleFavorite}
                  title="Yêu thích"
                  className="shrink-0"
                >
                  <MeraHeartIcon size={20} filled={isFavorite} />
                </GlassButton>
              </>
            ) : (
              <div className="text-xs text-white/45 pl-1">Chọn một bài hát để bắt đầu nghe</div>
            )}
          </div>

          {/* Center: Controls & Zero-Rerender Seekbar */}
          <div className="flex-1 min-w-[210px] max-w-xl flex flex-col items-center gap-1">
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <GlassButton
                variant="icon"
                size="md"
                active={shuffle}
                activeTint="gold"
                onClick={onToggleShuffle}
                title="Phát ngẫu nhiên"
              >
                <ShuffleIcon size={19} />
              </GlassButton>

              <GlassButton
                variant="icon"
                size="md"
                onClick={onPrev}
                disabled={!currentTrack}
                title="Bài trước"
              >
                <PrevIcon size={21} />
              </GlassButton>

              <GlassButton
                variant="play"
                size="lg"
                onClick={onTogglePlay}
                disabled={!currentTrack}
                title="Phát / Tạm dừng (Space)"
              >
                {isPlaying ? (
                  <PauseIcon size={23} />
                ) : (
                  <PlayIcon size={23} className="ml-0.5" />
                )}
              </GlassButton>

              <GlassButton
                variant="icon"
                size="md"
                onClick={onNext}
                disabled={!currentTrack}
                title="Bài tiếp theo"
              >
                <NextIcon size={21} />
              </GlassButton>

              <GlassButton
                variant="icon"
                size="md"
                active={repeatMode !== 'off'}
                activeTint="cyan"
                onClick={onCycleRepeat}
                title={`Lặp lại: ${repeatMode}`}
              >
                <RepeatIcon size={19} one={repeatMode === 'one'} />
              </GlassButton>
            </div>

            <SeekBar
              subscribeTime={subscribeTime}
              duration={duration}
              disabled={!currentTrack}
              palette={palette}
              onSeek={onSeek}
              variant="bar"
            />
          </div>

          {/* Right: Visualizer, Lyrics, Queue, Speed, Volume */}
          <div className="flex items-center justify-end gap-1 sm:gap-1.5 lg:gap-2 w-[28%] min-w-0">
            <AudioVisualizer
              analyserRef={analyserRef}
              isPlaying={isPlaying}
              palette={palette}
              variant="mini"
              className="hidden xl:block mr-1"
            />

            <GlassSelect<number>
              value={playbackRate}
              options={PLAYBACK_RATE_OPTIONS}
              onChange={onChangeRate}
              placement="top"
              align="right"
              size="sm"
              minMenuWidth={108}
              title="Tốc độ phát"
            />

            <GlassButton
              variant="icon"
              shape="squircle"
              size="sm"
              active={rightPanel === 'lyrics'}
              activeTint="gold"
              onClick={() => onToggleRightPanel(rightPanel === 'lyrics' ? null : 'lyrics')}
              title="Lời bài hát (L)"
            >
              <DenDenMushiIcon size={19} />
            </GlassButton>

            <GlassButton
              variant="icon"
              shape="squircle"
              size="sm"
              active={rightPanel === 'queue'}
              activeTint="cyan"
              onClick={() => onToggleRightPanel(rightPanel === 'queue' ? null : 'queue')}
              title="Hàng chờ phát"
            >
              <TreasureMapIcon size={19} />
            </GlassButton>

            <GlassButton
              variant="icon"
              shape="squircle"
              size="sm"
              onClick={onOpenImmersive}
              disabled={!currentTrack}
              title="Toàn màn hình lyric (F)"
            >
              <FullscreenIcon size={18} />
            </GlassButton>

            <div className="flex items-center gap-1 sm:gap-1.5 pl-0.5 sm:pl-1">
              <GlassButton
                variant="icon"
                size="xs"
                active={isMuted || volume === 0}
                activeTint="cyan"
                onClick={onToggleMute}
                title="Tắt / Bật tiếng (M)"
              >
                {isMuted || volume === 0 ? <VolumeMuteIcon size={17} /> : <VolumeIcon size={17} />}
              </GlassButton>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={isMuted ? 0 : volume}
                onChange={e => onVolumeChange(parseFloat(e.target.value))}
                className="hidden md:block w-14 lg:w-20 h-1 rounded-full tonedial-slider"
                style={{
                  background: `linear-gradient(to right, #ffffff ${(isMuted ? 0 : volume) * 100}%, rgba(255,255,255,0.2) 0%)`
                }}
              />
            </div>
          </div>
        </footer>
      </div>
    );
  }
);
