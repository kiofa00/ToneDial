import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  ListPlus,
  Trash2,
  ArrowUpDown,
  Pencil,
  FolderOpen,
  Download,
  CheckCircle2
} from 'lucide-react';
import { IS_CAPACITOR_NATIVE } from '../mobile/toneDialNative';
import { mobileDriveService } from '../mobile/googleDriveService';
import { Playlist, Track } from '../types';
import { formatTime, normalizeVi } from '../utils/text';
import { TrackArtwork } from './TrackArtwork';
import { GlassSelect, GlassSelectOption } from './GlassSelect';
import { GlassButton } from './GlassButton';
import { MeraHeartIcon, PlayIcon, ShuffleIcon, ToneDialIcon } from './OnePieceIcons';

export type SortKey = 'title' | 'artist' | 'genre' | 'plays' | 'recent';

const SORT_OPTIONS: GlassSelectOption<SortKey>[] = [
  { value: 'title', label: 'Tên bài hát' },
  { value: 'artist', label: 'Nghệ sĩ' },
  { value: 'genre', label: 'Thể loại' },
  { value: 'plays', label: 'Nghe nhiều' },
  { value: 'recent', label: 'Mới thêm' }
];

interface TrackListViewProps {
  title: string;
  subtitle?: string;
  tracks: Track[];
  allGenres?: string[];
  selectedGenre?: string;
  onSelectGenre?: (genre: string | undefined) => void;
  searchQuery: string;
  currentTrack: Track | null;
  isPlaying: boolean;
  favoritesSet: Set<string>;
  playCounts: Record<string, number>;
  playlists: Playlist[];
  coverMap: Record<string, string>;
  onRequestCover: (track: Track) => void;
  onPlayTracks: (tracks: Track[], startIndex?: number, forceShuffle?: boolean) => void;
  onToggleFavorite: (file: string) => void;
  onAddToQueue: (track: Track, playNext?: boolean) => void;
  onAddToPlaylist: (playlistId: string, file: string) => void;
  onRemoveFromPlaylist?: (file: string) => void;
  onEditTrack?: (track: Track) => void;
  onDeleteTrack?: (track: Track) => void;
  onShowInExplorer?: (track: Track) => void;
  headerActions?: React.ReactNode;
}

const ROW_HEIGHT = 60;
const OVERSCAN = 8;

export const TrackListView: React.FC<TrackListViewProps> = React.memo(
  ({
    title,
    subtitle,
    tracks,
    allGenres,
    selectedGenre,
    onSelectGenre,
    searchQuery,
    currentTrack,
    isPlaying,
    favoritesSet,
    playCounts,
    playlists,
    coverMap,
    onRequestCover,
    onPlayTracks,
    onToggleFavorite,
    onAddToQueue,
    onAddToPlaylist,
    onRemoveFromPlaylist,
    onEditTrack,
    onDeleteTrack,
    onShowInExplorer,
    headerActions
  }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const scrollRafRef = useRef<number>(0);
    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(600);
    const [sortBy, setSortBy] = useState<SortKey>('title');
    const [openMenuFile, setOpenMenuFile] = useState<string | null>(null);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const update = () => setViewportHeight(el.clientHeight);
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => {
        ro.disconnect();
        if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
      };
    }, []);

    useEffect(() => {
      if (!openMenuFile) return;
      const handler = () => setOpenMenuFile(null);
      window.addEventListener('click', handler);
      return () => window.removeEventListener('click', handler);
    }, [openMenuFile]);

    // Pre-compute normalized search strings once per tracks change
    const searchIndex = useMemo(() => {
      const m = new Map<string, string>();
      for (const t of tracks) {
        m.set(
          t.file,
          `${normalizeVi(t.title)} ${normalizeVi(t.artist)} ${normalizeVi(t.genre)} ${normalizeVi(t.prefix)}`
        );
      }
      return m;
    }, [tracks]);

    const filteredAndSorted = useMemo(() => {
      const q = normalizeVi(searchQuery);
      let list = tracks;

      if (selectedGenre) {
        list = list.filter(t => t.genre === selectedGenre);
      }

      if (q) {
        list = list.filter(t => (searchIndex.get(t.file) || '').includes(q));
      }

      const sorted = [...list];
      if (sortBy === 'title') {
        sorted.sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
      } else if (sortBy === 'artist') {
        sorted.sort((a, b) => a.artist.localeCompare(b.artist, 'vi', { sensitivity: 'base' }));
      } else if (sortBy === 'genre') {
        sorted.sort((a, b) => a.genre.localeCompare(b.genre));
      } else if (sortBy === 'plays') {
        sorted.sort((a, b) => (playCounts[b.file] || 0) - (playCounts[a.file] || 0));
      } else if (sortBy === 'recent') {
        sorted.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
      }
      return sorted;
    }, [tracks, selectedGenre, searchQuery, sortBy, playCounts, searchIndex]);

    const totalHeight = filteredAndSorted.length * ROW_HEIGHT;
    const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const endIdx = Math.min(
      filteredAndSorted.length,
      Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
    );
    const visibleSlice = filteredAndSorted.slice(startIdx, endIdx);

    // Debounce lazy cover requests (120ms) so fast scrolling through 2,729 rows never floods IPC
    useEffect(() => {
      const timer = setTimeout(() => {
        for (const t of visibleSlice) {
          if (!coverMap[t.file]) {
            onRequestCover(t);
          }
        }
      }, 120);
      return () => clearTimeout(timer);
    }, [startIdx, endIdx, filteredAndSorted, coverMap, onRequestCover]);

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
      const nextTop = e.currentTarget.scrollTop;
      if (scrollRafRef.current) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = 0;
        setScrollTop(nextTop);
      });
    };

    return (
      <div className="h-full flex flex-col overflow-hidden">
        {/* Header */}
        <div className="glass-spotlight relative z-20 px-4 @md:px-6 pt-4 @md:pt-5 pb-3 @md:pb-4 border-b border-white/[0.07] bg-[#0b0e18]/85 space-y-3 @md:space-y-4 shrink-0">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">{title}</h1>
              <p className="text-xs text-white/55 mt-1">
                {subtitle ? `${subtitle} • ` : ''}
                {filteredAndSorted.length.toLocaleString('vi-VN')} bài hát
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                variant="pill"
                size="md"
                active
                activeTint="gold"
                onClick={() => onPlayTracks(filteredAndSorted, 0, false)}
                disabled={filteredAndSorted.length === 0}
              >
                <PlayIcon size={19} />
                <span>Phát tất cả</span>
              </GlassButton>
              <GlassButton
                variant="pill"
                size="md"
                onClick={() => onPlayTracks(filteredAndSorted, -1, true)}
                disabled={filteredAndSorted.length === 0}
              >
                <ShuffleIcon size={19} />
                <span>Trộn bài</span>
              </GlassButton>

              <GlassSelect<SortKey>
                value={sortBy}
                options={SORT_OPTIONS}
                onChange={setSortBy}
                icon={<ArrowUpDown size={13} className="text-amber-300/80" />}
                placement="bottom"
                align="right"
                size="md"
                title="Sắp xếp bài hát"
              />

              {headerActions}
            </div>
          </div>

          {/* Genre filter pills */}
          {allGenres && allGenres.length > 0 && onSelectGenre && (
            <div className="flex items-center gap-1.5 overflow-x-auto py-1">
              <GlassButton
                variant="pill"
                size="sm"
                active={!selectedGenre}
                activeTint="gold"
                onClick={() => onSelectGenre(undefined)}
                className="shrink-0"
              >
                Tất cả
              </GlassButton>
              {allGenres.map(g => (
                <GlassButton
                  key={g}
                  variant="pill"
                  size="sm"
                  active={selectedGenre === g}
                  activeTint="gold"
                  onClick={() => onSelectGenre(selectedGenre === g ? undefined : g)}
                  className="shrink-0"
                >
                  {g}
                </GlassButton>
              ))}
            </div>
          )}
        </div>

        {/* Virtualized Track Rows */}
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto px-2 @sm:px-4 py-2 relative"
        >
          {filteredAndSorted.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-white/45 gap-2">
              <ToneDialIcon size={38} className="opacity-40" />
              <p className="text-sm">Không tìm thấy bài hát nào phù hợp.</p>
            </div>
          ) : (
            <div style={{ height: totalHeight, position: 'relative' }}>
              {visibleSlice.map((track, offset) => {
                const idx = startIdx + offset;
                const isCurrent = currentTrack?.file === track.file;
                const isFav = favoritesSet.has(track.file);
                const menuOpen = openMenuFile === track.file;

                return (
                  <div
                    key={track.file}
                    style={{
                      position: 'absolute',
                      top: idx * ROW_HEIGHT,
                      left: 0,
                      right: 0,
                      height: ROW_HEIGHT - 4
                    }}
                    onDoubleClick={() => onPlayTracks(filteredAndSorted, idx)}
                    onContextMenu={e => {
                      e.preventDefault();
                      setOpenMenuFile(track.file);
                    }}
                    className={`group flex items-center gap-3 px-3 rounded-xl transition-colors duration-100 cursor-pointer ${
                      isCurrent
                        ? 'bg-gradient-to-r from-violet-500/22 via-fuchsia-500/12 to-transparent border border-violet-400/30 shadow-[inset_2px_0_0_#a78bfa]'
                        : 'hover:bg-white/[0.065] border border-transparent'
                    }`}
                  >
                    {/* Index / Playing Indicator */}
                    <button
                      onClick={() => onPlayTracks(filteredAndSorted, idx)}
                      className="w-7 shrink-0 flex items-center justify-center text-xs text-white/40 group-hover:text-white"
                    >
                      {isCurrent && isPlaying ? (
                        <span className="flex items-end gap-0.5 h-3.5">
                          <span className="w-0.5 h-full bg-violet-400 eq-bar-1 rounded-full" />
                          <span className="w-0.5 h-full bg-fuchsia-400 eq-bar-2 rounded-full" />
                          <span className="w-0.5 h-full bg-cyan-400 eq-bar-3 rounded-full" />
                        </span>
                      ) : (
                        <>
                          <span className="group-hover:hidden tabular-nums">{idx + 1}</span>
                          <PlayIcon size={17} className="hidden group-hover:block" />
                        </>
                      )}
                    </button>

                    {/* Artwork + Title + Artist */}
                    <div
                      onClick={() => onPlayTracks(filteredAndSorted, idx)}
                      className="flex items-center gap-3 flex-1 min-w-0"
                    >
                      <TrackArtwork
                        track={track}
                        coverUrl={coverMap[track.file]}
                        onRequestCover={onRequestCover}
                        sizeClass="w-10 h-10"
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm font-medium truncate ${
                            isCurrent ? 'text-violet-200 font-semibold' : 'text-white'
                          }`}
                        >
                          {track.title}
                        </div>
                        <div className="text-xs text-white/55 truncate">{track.artist}</div>
                      </div>
                    </div>

                    {/* Genre Tag */}
                    <span className="hidden @lg:inline-flex px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.05] text-[11px] font-medium text-white/65 shrink-0">
                      {track.genre}
                    </span>

                    {/* Duration */}
                    <span className="w-12 text-right text-xs text-white/45 tabular-nums shrink-0">
                      {track.duration > 0 ? formatTime(track.duration) : '--:--'}
                    </span>

                    {/* Actions */}
                    <div className="flex items-center gap-1 shrink-0 relative">
                      {IS_CAPACITOR_NATIVE && mobileDriveService.isTrackOffline(track.file) && (
                        <span
                          title="Đã lưu Offline trên iPhone"
                          className="text-cyan-300/85 mr-0.5 flex items-center"
                        >
                          <CheckCircle2 size={13} />
                        </span>
                      )}
                      <button
                        onClick={e => {
                          e.stopPropagation();
                          onToggleFavorite(track.file);
                        }}
                        title={isFav ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-transform active:scale-125 cursor-pointer ${
                          isFav
                            ? 'text-rose-400 hover:bg-rose-500/15'
                            : 'text-white/45 opacity-85 md:opacity-0 md:group-hover:opacity-100 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <MeraHeartIcon size={18} filled={isFav} />
                      </button>

                      <button
                        onClick={e => {
                          e.stopPropagation();
                          setOpenMenuFile(menuOpen ? null : track.file);
                        }}
                        title="Thêm vào playlist / Tùy chọn"
                        className="w-8 h-8 rounded-full flex items-center justify-center text-white/55 opacity-85 md:opacity-0 md:group-hover:opacity-100 hover:text-white hover:bg-white/10 transition cursor-pointer"
                      >
                        <Plus size={16} />
                      </button>

                      {!IS_CAPACITOR_NATIVE && onEditTrack && (
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            onEditTrack(track);
                          }}
                          title="Sửa thông tin bài hát"
                          className="w-8 h-8 rounded-full hidden md:flex items-center justify-center text-white/45 opacity-0 group-hover:opacity-100 hover:text-amber-300 hover:bg-white/10 transition cursor-pointer"
                        >
                          <Pencil size={13} />
                        </button>
                      )}

                      {onRemoveFromPlaylist && (
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            onRemoveFromPlaylist(track.file);
                          }}
                          title="Xóa khỏi playlist"
                          className="w-8 h-8 rounded-full flex items-center justify-center text-white/45 opacity-85 md:opacity-0 md:group-hover:opacity-100 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}

                      {menuOpen && (
                        <div
                          onClick={e => e.stopPropagation()}
                          className="absolute right-0 top-9 w-52 rounded-2xl bg-[#151828] border border-white/15 shadow-2xl p-1.5 z-40 text-xs"
                        >
                          {IS_CAPACITOR_NATIVE && (
                            mobileDriveService.isTrackOffline(track.file) ? (
                              <button
                                onClick={() => {
                                  setOpenMenuFile(null);
                                  mobileDriveService.deleteOfflineTrack(track.file).catch(() => {});
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-rose-500/15 text-left text-rose-200 font-medium cursor-pointer"
                              >
                                <Trash2 size={14} className="text-rose-300" />
                                <span>Xóa bản Offline</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  setOpenMenuFile(null);
                                  mobileDriveService.downloadTracksOffline([track.file], 1).catch(() => {});
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-cyan-500/15 text-left text-cyan-200 font-medium cursor-pointer"
                              >
                                <Download size={14} className="text-cyan-300" />
                                <span>Tải nghe Offline</span>
                              </button>
                            )
                          )}
                          {onEditTrack && (
                            <button
                              onClick={() => {
                                setOpenMenuFile(null);
                                onEditTrack(track);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-amber-200 font-medium"
                            >
                              <Pencil size={14} className="text-amber-300" />
                              <span>Sửa thông tin bài hát</span>
                            </button>
                          )}
                          <button
                            onClick={() => {
                              onAddToQueue(track, true);
                              setOpenMenuFile(null);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-white/90"
                          >
                            <ListPlus size={14} className="text-violet-400" />
                            <span>Phát tiếp theo</span>
                          </button>
                          <button
                            onClick={() => {
                              onAddToQueue(track, false);
                              setOpenMenuFile(null);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-white/90"
                          >
                            <ListPlus size={14} className="text-cyan-400" />
                            <span>Thêm vào cuối hàng chờ</span>
                          </button>
                          {playlists.length > 0 && (
                            <div className="my-1 border-t border-white/10 pt-1">
                              <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-white/40">
                                Thêm vào Playlist
                              </div>
                              <div className="max-h-36 overflow-y-auto">
                                {playlists.map(pl => (
                                  <button
                                    key={pl.id}
                                    onClick={() => {
                                      onAddToPlaylist(pl.id, track.file);
                                      setOpenMenuFile(null);
                                    }}
                                    className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-left text-white/80 truncate"
                                  >
                                    {pl.name}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {onShowInExplorer && (
                            <button
                              onClick={() => {
                                setOpenMenuFile(null);
                                onShowInExplorer(track);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-white/90 cursor-pointer"
                            >
                              <FolderOpen size={14} className="text-sky-300" />
                              <span>Mở trong Explorer</span>
                            </button>
                          )}
                          {onDeleteTrack && (
                            <div className="mt-1 border-t border-white/10 pt-1">
                              <button
                                onClick={() => {
                                  setOpenMenuFile(null);
                                  onDeleteTrack(track);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-rose-500/15 text-left text-rose-300 font-medium cursor-pointer"
                              >
                                <Trash2 size={14} className="text-rose-400" />
                                <span>Xóa bài hát khỏi kho</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }
);
