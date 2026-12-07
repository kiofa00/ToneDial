import React from 'react';

import playPng from '../assets/icons/play.png';
import pausePng from '../assets/icons/pause.png';
import nextPng from '../assets/icons/next.png';
import prevPng from '../assets/icons/prev.png';
import heartPng from '../assets/icons/heart.png';
import shufflePng from '../assets/icons/shuffle.png';
import repeatPng from '../assets/icons/repeat.png';
import playlistPng from '../assets/icons/playlist.png';
import volumePng from '../assets/icons/volume.png';
import homePng from '../assets/icons/home.png';
import libraryPng from '../assets/icons/library.png';
import artistsPng from '../assets/icons/artists.png';
import lyricsPng from '../assets/icons/lyrics.png';
import queuePng from '../assets/icons/queue.png';
import settingsPng from '../assets/icons/settings.png';
import downloadPng from '../assets/icons/download.png';
import fullscreenPng from '../assets/icons/fullscreen.png';
import searchPng from '../assets/icons/search.png';
import mutePng from '../assets/icons/mute.png';
import karaokePng from '../assets/icons/karaoke.png';
import romanizePng from '../assets/icons/romanize.png';
import editPng from '../assets/icons/edit.png';

export interface IconProps {
  size?: number;
  className?: string;
  filled?: boolean;
  one?: boolean;
}

interface ArtIconProps {
  src: string;
  alt: string;
  size: number;
  className?: string;
}

const OnePieceArtIcon: React.FC<ArtIconProps> = ({ src, alt, size, className = '' }) => (
  <img
    src={src}
    alt={alt}
    width={size}
    height={size}
    draggable={false}
    style={{ width: size, height: size }}
    className={`inline-block object-contain select-none pointer-events-none shrink-0 ${className}`}
  />
);

export const LogPoseIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={homePng} alt="Trang chủ" size={size} className={className} />
);

export const ToneDialIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={libraryPng} alt="Thư viện" size={size} className={className} />
);

export const StrawHatCrewIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={artistsPng} alt="Nghệ sĩ" size={size} className={className} />
);

export const MeraHeartIcon: React.FC<IconProps> = ({
  size = 20,
  className = '',
  filled = false
}) => (
  <OnePieceArtIcon
    src={heartPng}
    alt="Yêu thích"
    size={size}
    className={`transition duration-200 ${
      filled
        ? 'opacity-100 saturate-110 drop-shadow-[0_0_8px_rgba(245,158,11,0.55)]'
        : 'opacity-50 saturate-50 hover:opacity-90 hover:saturate-100'
    } ${className}`}
  />
);

export const TreasureMapIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={queuePng} alt="Hàng chờ phát" size={size} className={className} />
);

export const PlaylistIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={playlistPng} alt="Playlist" size={size} className={className} />
);

export const DenDenMushiIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={lyricsPng} alt="Lời bài hát" size={size} className={className} />
);

export const ShipHelmIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={settingsPng} alt="Cài đặt" size={size} className={className} />
);

export const AnchorDownloadIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={downloadPng} alt="Tải nhạc" size={size} className={className} />
);

export const SunnySparkIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <OnePieceArtIcon src={karaokePng} alt="Karaoke" size={size} className={className} />
);

export const PlayIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={playPng} alt="Phát" size={size} className={className} />
);

export const PauseIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={pausePng} alt="Tạm dừng" size={size} className={className} />
);

export const NextIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={nextPng} alt="Bài tiếp theo" size={size} className={className} />
);

export const PrevIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={prevPng} alt="Bài trước" size={size} className={className} />
);

export const ShuffleIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={shufflePng} alt="Phát ngẫu nhiên" size={size} className={className} />
);

export const RepeatIcon: React.FC<IconProps> = ({
  size = 20,
  className = '',
  one = false
}) => (
  <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`}>
    <OnePieceArtIcon src={repeatPng} alt="Lặp lại" size={size} />
    {one && (
      <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-cyan-400 text-[#07080f] text-[9px] font-black leading-none flex items-center justify-center shadow-[0_0_6px_rgba(34,211,238,0.8)]">
        1
      </span>
    )}
  </span>
);

export const VolumeIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={volumePng} alt="Âm lượng" size={size} className={className} />
);

export const VolumeMuteIcon: React.FC<IconProps> = ({ size = 20, className = '' }) => (
  <OnePieceArtIcon src={mutePng} alt="Tắt tiếng" size={size} className={className} />
);

export const FullscreenIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <OnePieceArtIcon src={fullscreenPng} alt="Toàn màn hình" size={size} className={className} />
);

export const SearchIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <OnePieceArtIcon src={searchPng} alt="Tìm kiếm" size={size} className={className} />
);

export const RomanizeIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <OnePieceArtIcon src={romanizePng} alt="Phiên âm" size={size} className={className} />
);

export const EditLyricsIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <OnePieceArtIcon src={editPng} alt="Sửa lời bài hát" size={size} className={className} />
);

/** Large Nautical Grand Line Compass Rose watermark for HomeView Hero */
export const GrandLineCompassIcon: React.FC<IconProps> = ({ size = 240, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 200 200"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.2}
    className={className}
  >
    <circle cx="100" cy="100" r="84" strokeDasharray="4 6" />
    <circle cx="100" cy="100" r="66" />
    <circle cx="100" cy="100" r="14" />
    <polygon points="100,10 112,86 100,100 88,86" fill="currentColor" fillOpacity={0.28} />
    <polygon points="100,190 112,114 100,100 88,114" fill="currentColor" fillOpacity={0.14} />
    <polygon points="10,100 86,88 100,100 86,112" fill="currentColor" fillOpacity={0.14} />
    <polygon points="190,100 114,88 100,100 114,112" fill="currentColor" fillOpacity={0.28} />
    <path d="M40 40l46 46M160 40l-46 46M40 160l46-46M160 160l-46-46" />
  </svg>
);
