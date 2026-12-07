import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Check, ImagePlus, RefreshCw, Loader2, Trash2, FolderOpen } from 'lucide-react';
import { Track, TrackMetadataPatch } from '../types';
import { formatTime } from '../utils/text';
import { TrackArtwork } from './TrackArtwork';
import { GlassSelect, GlassSelectOption } from './GlassSelect';

interface TrackEditModalProps {
  open: boolean;
  track: Track | null;
  coverUrl?: string;
  allGenres: string[];
  onRequestCover: (track: Track) => void;
  onClose: () => void;
  onSave: (file: string, patch: TrackMetadataPatch) => Promise<void>;
  onDelete?: (track: Track) => void;
}

function readImageAsJpegDataUrl(file: File, maxSize = 800): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Tệp ảnh không hợp lệ.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Không thể xử lý ảnh.'));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const TrackEditModal: React.FC<TrackEditModalProps> = ({
  open,
  track,
  coverUrl,
  allGenres,
  onRequestCover,
  onClose,
  onSave,
  onDelete
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backdropPressedRef = useRef(false);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [genre, setGenre] = useState('');
  const [customGenreMode, setCustomGenreMode] = useState(false);
  const [customCoverDataUrl, setCustomCoverDataUrl] = useState<string | undefined>(undefined);
  const [refreshCoverAndLyrics, setRefreshCoverAndLyrics] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && track) {
      setTitle(track.title);
      setArtist(track.artist);
      setGenre(track.genre || 'OTHER');
      setCustomGenreMode(false);
      setCustomCoverDataUrl(undefined);
      setRefreshCoverAndLyrics(false);
      setError(null);
    }
  }, [open, track?.file]);

  const normalizedGenre = genre.trim().toUpperCase() || 'OTHER';
  const genreOptions = useMemo<GlassSelectOption<string>[]>(() => {
    const seen = new Set<string>();
    const list: GlassSelectOption<string>[] = [];
    const addOpt = (raw: string) => {
      const val = String(raw || '').trim().toUpperCase();
      if (!val || seen.has(val)) return;
      seen.add(val);
      list.push({ value: val, label: val });
    };
    addOpt(normalizedGenre);
    for (const g of allGenres) addOpt(g);
    addOpt('OTHER');
    list.push({ value: '__CUSTOM__', label: '+ Nhập tag mới...', badge: 'Tùy chỉnh' });
    return list;
  }, [allGenres, normalizedGenre]);

  const handlePickCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const jpegUrl = await readImageAsJpegDataUrl(f);
      setCustomCoverDataUrl(jpegUrl);
      setRefreshCoverAndLyrics(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể nạp ảnh bìa.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!track) return;
    const cleanTitle = title.trim();
    const cleanArtist = artist.trim();
    const cleanGenre = genre.trim().toUpperCase() || 'OTHER';
    if (!cleanTitle) {
      setError('Tên bài hát không được để trống.');
      return;
    }
    if (!cleanArtist) {
      setError('Tên nghệ sĩ không được để trống.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(track.file, {
        title: cleanTitle,
        artist: cleanArtist,
        genre: cleanGenre,
        customCoverDataUrl,
        refreshCoverAndLyrics: customCoverDataUrl ? false : refreshCoverAndLyrics
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu thông tin bài hát.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && track && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={e => {
            backdropPressedRef.current = e.target === e.currentTarget;
          }}
          onClick={e => {
            const shouldClose = backdropPressedRef.current && e.target === e.currentTarget;
            backdropPressedRef.current = false;
            if (shouldClose) onClose();
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-[#121524]/95 border border-white/15 shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white truncate">Chỉnh sửa thông tin bài hát</h3>
                <p className="text-[11px] font-mono text-white/50 truncate mt-0.5">
                  {track.file} • {track.duration > 0 ? formatTime(track.duration) : '--:--'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {/* Cover preview + quick action */}
              <div className="flex items-center gap-4">
                <div className="shrink-0">
                  {customCoverDataUrl ? (
                    <img
                      src={customCoverDataUrl}
                      alt="Cover preview"
                      className="w-20 h-20 rounded-2xl object-cover border border-white/15"
                    />
                  ) : (
                    <TrackArtwork
                      track={track}
                      coverUrl={coverUrl}
                      onRequestCover={onRequestCover}
                      sizeClass="w-20 h-20"
                      roundedClass="rounded-2xl border border-white/15"
                      eager
                    />
                  )}
                </div>
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="text-xs text-white/75">
                    Cập nhật trực tiếp tag ID3v2 vào file MP3 (không giảm chất lượng âm thanh).
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePickCover}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs font-medium text-white transition cursor-pointer"
                    >
                      <ImagePlus size={13} />
                      <span>{customCoverDataUrl ? 'Chọn ảnh khác' : 'Đổi ảnh bìa'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.toneDialApi.showInExplorer(track.file).catch(() => {})}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs font-medium text-sky-200 transition cursor-pointer"
                    >
                      <FolderOpen size={13} />
                      <span>Mở trong Explorer</span>
                    </button>
                    {customCoverDataUrl && (
                      <button
                        type="button"
                        onClick={() => setCustomCoverDataUrl(undefined)}
                        className="px-2.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/10 text-xs text-white/65 cursor-pointer"
                      >
                        Hoàn tác ảnh
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Fields */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-white/75">Tên bài hát</label>
                  <input
                    type="text"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder="Nhập tên bài hát..."
                    className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-white/75">Nghệ sĩ</label>
                  <input
                    type="text"
                    value={artist}
                    onChange={e => setArtist(e.target.value)}
                    placeholder="Nhập tên nghệ sĩ..."
                    className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-white/75">Thể loại / Tag</label>
                  {customGenreMode ? (
                    <div className="flex items-center gap-2">
                      <input
                        autoFocus
                        type="text"
                        value={genre}
                        onChange={e => setGenre(e.target.value)}
                        placeholder="VD: VIE, ENG, JAPAN, KOREA, LOFI..."
                        className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white uppercase outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomGenreMode(false);
                          if (!genre.trim()) setGenre(track?.genre || 'OTHER');
                        }}
                        className="h-10 px-3 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs font-medium text-white/80 shrink-0 transition"
                      >
                        Danh sách
                      </button>
                    </div>
                  ) : (
                    <GlassSelect<string>
                      value={normalizedGenre}
                      options={genreOptions}
                      onChange={val => {
                        if (val === '__CUSTOM__') {
                          setCustomGenreMode(true);
                          setGenre('');
                        } else {
                          setGenre(val);
                        }
                      }}
                      fullWidth
                      placement="bottom"
                      align="left"
                      maxMenuHeight={220}
                      title="Chọn thể loại / Tag"
                    />
                  )}
                </div>
              </div>

              {!customCoverDataUrl && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/[0.04] border border-white/[0.07] cursor-pointer text-xs text-white/75">
                  <input
                    type="checkbox"
                    checked={refreshCoverAndLyrics}
                    onChange={e => setRefreshCoverAndLyrics(e.target.checked)}
                    className="mt-0.5 accent-amber-400 cursor-pointer"
                  />
                  <span className="flex items-center gap-1.5 leading-snug">
                    <RefreshCw size={12} className="text-amber-300 shrink-0" />
                    Xóa cache ảnh bìa &amp; lời cũ để tự động tìm lại theo Tên / Nghệ sĩ mới
                  </span>
                </label>
              )}

              {error && (
                <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div>
                  {onDelete && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => onDelete(track)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-xs font-semibold text-rose-200 disabled:opacity-50 transition cursor-pointer"
                    >
                      <Trash2 size={13} />
                      <span>Xóa bài hát</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                    <span>{saving ? 'Đang ghi MP3...' : 'Lưu thay đổi'}</span>
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
