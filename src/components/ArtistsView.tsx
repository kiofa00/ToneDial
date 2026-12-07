import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Track } from '../types';
import { getTrackGradient, normalizeVi } from '../utils/text';
import { StrawHatCrewIcon, SunnySparkIcon } from './OnePieceIcons';

interface ArtistsViewProps {
  tracks: Track[];
  searchQuery: string;
  coverMap: Record<string, string>;
  onSelectArtist: (artist: string) => void;
}

export const ArtistsView: React.FC<ArtistsViewProps> = React.memo(({
  tracks,
  searchQuery,
  coverMap,
  onSelectArtist
}) => {
  const [tab, setTab] = useState<'featured' | 'all'>('featured');

  const artists = useMemo(() => {
    const map = new Map<
      string,
      { artist: string; count: number; isFeatured: boolean; sampleFile: string }
    >();
    for (const t of tracks) {
      const existing = map.get(t.artist);
      if (existing) {
        existing.count++;
        if (t.isFeaturedArtist) existing.isFeatured = true;
      } else {
        map.set(t.artist, {
          artist: t.artist,
          count: 1,
          isFeatured: t.isFeaturedArtist,
          sampleFile: t.file
        });
      }
    }

    const q = normalizeVi(searchQuery);
    return Array.from(map.values())
      .filter(item => {
        if (tab === 'featured' && !item.isFeatured) return false;
        if (q && !normalizeVi(item.artist).includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.count - a.count || a.artist.localeCompare(b.artist, 'vi'));
  }, [tracks, tab, searchQuery]);

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-4 @md:px-6 pt-4 @md:pt-5 pb-3 @md:pb-4 border-b border-white/[0.07] bg-[#0b0e18]/85 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Nghệ sĩ</h1>
          <p className="text-xs text-white/55 mt-1">{artists.length} nghệ sĩ trong bộ lọc hiện tại</p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.06] border border-white/[0.09]">
          <button
            onClick={() => setTab('featured')}
            className={`relative flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
              tab === 'featured' ? 'text-white' : 'text-white/60 hover:text-white'
            }`}
          >
            {tab === 'featured' && (
              <motion.div
                layoutId="artist-tab-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full bg-gradient-to-r from-amber-500 to-rose-500 shadow-md"
              />
            )}
            <SunnySparkIcon size={13} className="relative z-10" />
            <span className="relative z-10">Nghệ sĩ nổi bật</span>
          </button>

          <button
            onClick={() => setTab('all')}
            className={`relative flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
              tab === 'all' ? 'text-white' : 'text-white/60 hover:text-white'
            }`}
          >
            {tab === 'all' && (
              <motion.div
                layoutId="artist-tab-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full bg-gradient-to-r from-amber-500 to-rose-500 shadow-md"
              />
            )}
            <StrawHatCrewIcon size={13} className="relative z-10" />
            <span className="relative z-10">Tất cả</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 @md:p-6">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(138px,1fr))] gap-3.5 @md:gap-4">
          {artists.map(item => {
            const [c1, c2] = getTrackGradient(item.artist);
            const cover = coverMap[item.sampleFile];
            return (
              <motion.button
                key={item.artist}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.7 }}
                onClick={() => onSelectArtist(item.artist)}
                className="group glass-card p-4 rounded-2xl text-center flex flex-col items-center gap-3 cursor-pointer"
              >
                <div
                  className="p-[2px] rounded-full shadow-lg group-hover:scale-105 transition-transform duration-300"
                  style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
                >
                  <div className="w-22 h-22 rounded-full overflow-hidden flex items-center justify-center bg-[#0d1019]">
                    {cover ? (
                      <img src={cover} alt={item.artist} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xl font-bold text-white/90">
                        {item.artist.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                </div>
                <div className="w-full min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{item.artist}</div>
                  <div className="text-xs text-white/50 mt-0.5">{item.count} bài hát</div>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
