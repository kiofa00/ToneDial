import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, Flame, ArrowRight, Cloud } from 'lucide-react';
import { Track, UserData, ViewRoute } from '../types';
import { IS_CAPACITOR_NATIVE } from '../mobile/toneDialNative';
import { mobileDriveService } from '../mobile/googleDriveService';
import { GENRE_META, TrackPalette, getTrackGradient } from '../utils/text';
import { TrackArtwork } from './TrackArtwork';
import { GlassButton } from './GlassButton';
import {
  GrandLineCompassIcon,
  LogPoseIcon,
  PlayIcon,
  ShuffleIcon,
  SunnySparkIcon
} from './OnePieceIcons';

interface HomeViewProps {
  tracks: Track[];
  userData: UserData;
  coverMap: Record<string, string>;
  palette: TrackPalette;
  onRequestCover: (track: Track) => void;
  onPlayTracks: (tracks: Track[], startIndex?: number, forceShuffle?: boolean) => void;
  onNavigate: (route: ViewRoute) => void;
}

const sectionVariants = {
  hidden: { opacity: 0, y: 14 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, duration: 0.35, ease: [0.22, 1, 0.36, 1] as const }
  })
};

export const HomeView: React.FC<HomeViewProps> = React.memo(({
  tracks,
  userData,
  coverMap,
  palette,
  onRequestCover,
  onPlayTracks,
  onNavigate
}) => {
  const trackByFile = useMemo(() => {
    const m = new Map<string, Track>();
    for (const t of tracks) m.set(t.file, t);
    return m;
  }, [tracks]);

  const recentTracks = useMemo(() => {
    const out: Track[] = [];
    for (const r of userData.recent) {
      const t = trackByFile.get(r.file);
      if (t) out.push(t);
      if (out.length >= 10) break;
    }
    return out;
  }, [userData.recent, trackByFile]);

  const mostPlayed = useMemo(() => {
    const entries = Object.entries(userData.playCounts)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    const out: { track: Track; count: number }[] = [];
    for (const [file, count] of entries) {
      const t = trackByFile.get(file);
      if (t) out.push({ track: t, count });
      if (out.length >= 8) break;
    }
    return out;
  }, [userData.playCounts, trackByFile]);

  const genreCards = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tracks) {
      const g = t.genre || 'OTHER';
      counts.set(g, (counts.get(g) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([genre, count]) => ({
        genre,
        count,
        meta: GENRE_META[genre] || {
          label: genre,
          subtitle: 'Tuyển chọn riêng',
          gradient: 'from-slate-600 via-slate-700 to-zinc-800',
          glow: 'rgba(148, 163, 184, 0.25)',
          accent: '#94a3b8'
        }
      }));
  }, [tracks]);

  const featuredArtists = useMemo(() => {
    const map = new Map<string, { artist: string; count: number; sampleTrack: Track }>();
    for (const t of tracks) {
      if (!t.isFeaturedArtist) continue;
      const existing = map.get(t.artist);
      if (existing) existing.count++;
      else map.set(t.artist, { artist: t.artist, count: 1, sampleTrack: t });
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [tracks]);

  const [driveConnected, setDriveConnected] = useState<boolean>(() =>
    IS_CAPACITOR_NATIVE ? mobileDriveService.getSnapshot().connected : true
  );

  useEffect(() => {
    if (!IS_CAPACITOR_NATIVE) return;
    return mobileDriveService.subscribe(snap => setDriveConnected(snap.connected));
  }, []);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return 'Chào buổi sáng';
    if (h < 18) return 'Chào buổi chiều';
    return 'Chào buổi tối';
  }, []);

  return (
    <div className="h-full overflow-y-auto px-4 @md:px-6 py-5 @md:py-6 space-y-6 @md:space-y-9 pb-20 @md:pb-14">
      {IS_CAPACITOR_NATIVE && !driveConnected && (
        <div className="glass-card rounded-2xl p-4 border border-sky-400/30 bg-gradient-to-r from-sky-500/20 via-indigo-500/15 to-transparent flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/25 border border-sky-400/35 flex items-center justify-center shrink-0 text-sky-200">
              <Cloud size={20} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white">Kết nối Google Drive của bạn</div>
              <div className="text-xs text-white/65">
                Đăng nhập Google Drive để tải kho nhạc 2.700+ bài, playlist &amp; lyric về iPhone.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'settings' })}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-xs font-bold text-white shadow-lg shrink-0 cursor-pointer"
          >
            Thiết lập ngay
          </button>
        </div>
      )}
      {/* Cinematic Mesh Hero Banner */}
      <motion.section
        initial={{ opacity: 0, y: 12, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="glass-spotlight relative overflow-hidden rounded-3xl border border-white/15 p-5 @md:p-7 @xl:p-8 shadow-2xl"
        style={{
          background: `linear-gradient(125deg, ${palette.primary}45 0%, ${palette.secondary}30 48%, ${palette.accent}35 100%)`
        }}
      >
        {/* Pre-softened decorative orbs + Grand Line Compass watermark */}
        <div
          className="aurora-blob-1 pointer-events-none absolute -right-16 -top-20 w-80 h-80 rounded-full opacity-55"
          style={{ background: `radial-gradient(circle, ${palette.accent} 0%, transparent 70%)` }}
        />
        <div
          className="aurora-blob-2 pointer-events-none absolute right-20 -bottom-24 w-72 h-72 rounded-full opacity-45"
          style={{ background: `radial-gradient(circle, ${palette.secondary} 0%, transparent 70%)` }}
        />
        <GrandLineCompassIcon
          size={260}
          className="pointer-events-none absolute -right-8 -bottom-14 text-amber-200/10 rotate-12"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/45 via-black/20 to-transparent" />

        <div className="relative z-10 flex flex-col @3xl:flex-row @3xl:items-center @3xl:justify-between gap-5 @md:gap-6">
          <div className="space-y-3 min-w-0 max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl @sm:rounded-full bg-white/10 border border-amber-300/25 text-xs font-medium text-amber-100 max-w-full leading-snug">
              <SunnySparkIcon size={18} className="shrink-0" />
              <span>Grand Line Library • Chuẩn âm lượng -14 LUFS</span>
            </div>
            <h1 className="text-2xl @lg:text-3xl @3xl:text-4xl font-extrabold tracking-tight leading-tight">
              <span className="text-white">{greeting}, thuyền trưởng! </span>
              <span
                className="bg-clip-text text-transparent"
                style={{
                  backgroundImage: `linear-gradient(90deg, #fde68a 0%, ${palette.primary} 55%, ${palette.accent} 100%)`
                }}
              >
                Ra khơi cùng âm nhạc
              </span>
            </h1>
            <p className="text-sm text-white/75 leading-relaxed">
              {tracks.length.toLocaleString('vi-VN')} bài hát đã được index sẵn với lời bài hát chạy chữ đồng bộ và ảnh bìa HD tự động.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 @3xl:shrink-0">
            <GlassButton
              variant="pill"
              size="xl"
              active
              activeTint="gold"
              onClick={() => onPlayTracks(tracks, -1, true)}
              disabled={tracks.length === 0}
              className="font-bold"
            >
              <ShuffleIcon size={20} />
              <span>Phát ngẫu nhiên</span>
            </GlassButton>
            <GlassButton
              variant="pill"
              size="lg"
              onClick={() => onNavigate({ type: 'library' })}
            >
              <PlayIcon size={19} />
              <span>Mở kho nhạc</span>
            </GlassButton>
          </div>
        </div>
      </motion.section>

      {/* Recently Played */}
      {recentTracks.length > 0 && (
        <motion.section
          custom={1}
          initial="hidden"
          animate="visible"
          variants={sectionVariants}
          className="space-y-3.5"
        >
          <div className="flex items-center gap-2 text-base font-bold text-white">
            <Clock size={18} className="text-violet-400" />
            <h2>Nghe gần đây</h2>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-3 @md:gap-4">
            {recentTracks.map((t, idx) => (
              <motion.button
                key={t.file}
                whileHover={{ scale: 1.025 }}
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.7 }}
                onClick={() => onPlayTracks(recentTracks, idx)}
                className="group glass-card p-3 rounded-2xl text-left flex flex-col gap-3 cursor-pointer"
              >
                <div className="relative w-full aspect-square overflow-hidden rounded-xl">
                  <div className="w-full h-full transition-transform duration-500 group-hover:scale-105">
                    <TrackArtwork
                      track={t}
                      coverUrl={coverMap[t.file]}
                      onRequestCover={onRequestCover}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-xl"
                      iconSize={30}
                      eager
                    />
                  </div>
                  <div className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#0c152b]/95 border border-amber-400/60 flex items-center justify-center shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300">
                    <PlayIcon size={22} className="ml-0.5" />
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{t.title}</div>
                  <div className="text-xs text-white/55 truncate mt-0.5">{t.artist}</div>
                </div>
              </motion.button>
            ))}
          </div>
        </motion.section>
      )}

      {/* Genres & Languages */}
      {genreCards.length > 0 && (
        <motion.section
          custom={2}
          initial="hidden"
          animate="visible"
          variants={sectionVariants}
          className="space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <LogPoseIcon size={18} className="text-amber-400" />
              <h2>Thể loại & Vùng biển</h2>
            </div>
            <button
              onClick={() => onNavigate({ type: 'library' })}
              className="flex items-center gap-1 text-xs font-medium text-white/55 hover:text-white transition"
            >
              <span>Xem tất cả</span>
              <ArrowRight size={13} />
            </button>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3.5">
            {genreCards.map(item => (
              <motion.button
                key={item.genre}
                whileHover={{ y: -4, scale: 1.025 }}
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.7 }}
                onClick={() => onNavigate({ type: 'library', genre: item.genre })}
                style={{ boxShadow: `0 14px 30px -12px ${item.meta.glow}` }}
                className={`glass-spotlight group relative overflow-hidden rounded-2xl p-4 text-left bg-gradient-to-br ${item.meta.gradient} border border-white/20 cursor-pointer`}
              >
                {/* Glossy highlight sheen */}
                <div
                  className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full group-hover:scale-125 transition-transform duration-500"
                  style={{ background: 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, transparent 70%)' }}
                />
                <div className="pointer-events-none absolute -bottom-3 right-2 text-4xl font-black tracking-tighter text-white/15 select-none">
                  {item.genre}
                </div>

                <div className="relative z-10">
                  <div className="text-lg font-extrabold tracking-tight text-white drop-shadow-sm">
                    {item.genre}
                  </div>
                  <div className="text-xs font-medium text-white/90 mt-0.5">{item.meta.label}</div>
                  <div className="inline-flex items-center px-2 py-0.5 rounded-full bg-black/25 text-[11px] text-white/90 mt-4 font-semibold backdrop-blur-sm">
                    {item.count.toLocaleString('vi-VN')} bài hát
                  </div>
                </div>
              </motion.button>
            ))}
          </div>
        </motion.section>
      )}

      {/* Featured Artists */}
      {featuredArtists.length > 0 && (
        <motion.section
          custom={3}
          initial="hidden"
          animate="visible"
          variants={sectionVariants}
          className="space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Nghệ sĩ nổi bật trong kho</h2>
            <button
              onClick={() => onNavigate({ type: 'artists' })}
              className="flex items-center gap-1 text-xs font-medium text-white/55 hover:text-white transition"
            >
              <span>Tất cả nghệ sĩ</span>
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3.5">
            {featuredArtists.map(item => {
              const [c1, c2] = getTrackGradient(item.artist);
              const cover = coverMap[item.sampleTrack.file];
              return (
                <motion.button
                  key={item.artist}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.7 }}
                  onClick={() => onNavigate({ type: 'artist-detail', artist: item.artist })}
                  className="group glass-card p-3.5 rounded-2xl text-center flex flex-col items-center gap-2.5 cursor-pointer"
                >
                  <div
                    className="p-[2px] rounded-full shadow-lg group-hover:scale-105 transition-transform duration-300"
                    style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
                  >
                    <div className="w-20 h-20 rounded-full overflow-hidden flex items-center justify-center bg-[#0d1019]">
                      {cover ? (
                        <img
                          src={cover}
                          alt={item.artist}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-xl font-bold text-white/90">
                          {item.artist.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="w-full min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{item.artist}</div>
                    <div className="text-[11px] text-white/50">{item.count} bài</div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Most Played */}
      {mostPlayed.length > 0 && (
        <motion.section
          custom={4}
          initial="hidden"
          animate="visible"
          variants={sectionVariants}
          className="space-y-3.5"
        >
          <div className="flex items-center gap-2 text-base font-bold text-white">
            <Flame size={18} className="text-amber-400" />
            <h2>Nghe nhiều nhất</h2>
          </div>
          <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-2.5">
            {mostPlayed.map(({ track, count }, idx) => (
              <motion.button
                key={track.file}
                whileHover={{ scale: 1.015 }}
                whileTap={{ scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.7 }}
                onClick={() =>
                  onPlayTracks(
                    mostPlayed.map(m => m.track),
                    idx
                  )
                }
                className="glass-card flex items-center justify-between gap-3 p-2.5 rounded-xl text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 text-center text-xs font-bold text-white/45">{idx + 1}</span>
                  <TrackArtwork
                    track={track}
                    coverUrl={coverMap[track.file]}
                    onRequestCover={onRequestCover}
                    sizeClass="w-11 h-11"
                    eager
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{track.title}</div>
                    <div className="text-xs text-white/55 truncate">{track.artist}</div>
                  </div>
                </div>
                <span className="text-xs px-2.5 py-1 rounded-full bg-white/[0.06] text-white/60 shrink-0">
                  {count} lượt
                </span>
              </motion.button>
            ))}
          </div>
        </motion.section>
      )}
    </div>
  );
});
