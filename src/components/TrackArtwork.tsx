import React, { useEffect } from 'react';
import { Track } from '../types';
import { getTrackGradient } from '../utils/text';
import { ToneDialIcon } from './OnePieceIcons';

interface TrackArtworkProps {
  track: Track;
  coverUrl?: string;
  onRequestCover: (track: Track) => void;
  sizeClass?: string;
  roundedClass?: string;
  iconSize?: number;
  eager?: boolean;
}

export const TrackArtwork: React.FC<TrackArtworkProps> = ({
  track,
  coverUrl,
  onRequestCover,
  sizeClass = 'w-10 h-10',
  roundedClass = 'rounded-lg',
  iconSize = 18,
  eager = false
}) => {
  const [c1, c2] = getTrackGradient(`${track.artist}-${track.genre}`);

  useEffect(() => {
    if (eager && !coverUrl) {
      onRequestCover(track);
    }
  }, [eager, coverUrl, track.file, onRequestCover]);

  return (
    <div
      className={`${sizeClass} ${roundedClass} relative overflow-hidden shrink-0 flex items-center justify-center shadow-md`}
      style={{
        background: `linear-gradient(135deg, ${c1}, ${c2})`
      }}
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={track.title}
          className="w-full h-full object-cover"
          loading="lazy"
          draggable={false}
        />
      ) : (
        <ToneDialIcon size={Math.max(iconSize, 22)} className="drop-shadow" />
      )}
    </div>
  );
};
