import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Check, Sparkles, Loader2, Wand2, Trash2 } from 'lucide-react';
import { LyricSearchCandidate, LyricsPayload, Track } from '../types';
import { formatTime, normalizeVi } from '../utils/text';
import { SearchIcon } from './OnePieceIcons';

const VARIANT_TAG_RE = /\b(remix|live|cover|acoustic|speed\s*up|sped\s*up|slowed|instrumental|karaoke)\b/i;

function titleMatchScore(targetTitle: string, candidateTitle: string): number {
  const aTokens = new Set(normalizeVi(targetTitle).split(/[^a-z0-9]+/).filter(Boolean));
  const bTokens = new Set(normalizeVi(candidateTitle).split(/[^a-z0-9]+/).filter(Boolean));
  if (aTokens.size === 0 || bTokens.size === 0) return 0;
  let hits = 0;
  for (const t of aTokens) {
    if (bTokens.has(t)) hits++;
  }
  return hits / Math.max(aTokens.size, bTokens.size);
}

function sortSearchCandidates(items: LyricSearchCandidate[], track: Track | null): LyricSearchCandidate[] {
  if (!track || items.length <= 1) return items;
  const targetIsVariant = VARIANT_TAG_RE.test(track.title);

  return [...items].sort((a, b) => {
    const scoreMeta = (c: LyricSearchCandidate) => {
      const hasDur = track.duration > 0 && c.duration > 0;
      const diff = hasDur ? Math.abs(c.duration - track.duration) : 9999;
      const within2s = hasDur && diff <= 2;
      const bucket = c.hasSynced ? (within2s ? 0 : 1) : 2;
      const variantPenalty = !targetIsVariant && VARIANT_TAG_RE.test(c.trackName) ? 1 : 0;
      const syncRank = c.hasWordSync ? 2 : c.hasSynced ? 1 : 0;
      const tScore = titleMatchScore(track.title, c.trackName);
      return { bucket, variantPenalty, syncRank, diff, tScore };
    };

    const ma = scoreMeta(a);
    const mb = scoreMeta(b);
    if (ma.bucket !== mb.bucket) return ma.bucket - mb.bucket;
    if (ma.variantPenalty !== mb.variantPenalty) return ma.variantPenalty - mb.variantPenalty;
    if (ma.bucket === 0) {
      if (mb.syncRank !== ma.syncRank) return mb.syncRank - ma.syncRank;
      if (ma.diff !== mb.diff) return ma.diff - mb.diff;
      return mb.tScore - ma.tScore;
    }
    if (ma.bucket === 1) {
      if (ma.diff !== mb.diff) return ma.diff - mb.diff;
      if (mb.syncRank !== ma.syncRank) return mb.syncRank - ma.syncRank;
      return mb.tScore - ma.tScore;
    }
    return mb.tScore - ma.tScore;
  });
}

interface LyricsEditorModalProps {
  open: boolean;
  track: Track | null;
  currentLyrics: LyricsPayload | null;
  aiProvider: 'gemini' | 'groq';
  hasAiKey: boolean;
  onOpenSettings: () => void;
  onClose: () => void;
  onSaved: (payload: LyricsPayload) => void;
}

export const LyricsEditorModal: React.FC<LyricsEditorModalProps> = ({
  open,
  track,
  currentLyrics,
  aiProvider,
  hasAiKey,
  onOpenSettings,
  onClose,
  onSaved
}) => {
  const [tab, setTab] = useState<'search' | 'manual'>('search');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LyricSearchCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [manualText, setManualText] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  useEffect(() => {
    if (open && track) {
      setQuery(`${track.artist} ${track.title}`.trim());
      setManualText(currentLyrics?.rawYrc || currentLyrics?.rawLrc || currentLyrics?.plainText || '');
      setReferenceUrl('');
      setResults([]);
      setAiStatus(null);
    }
  }, [open, track?.file]);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const items = await window.toneDialApi.searchLyrics(query);
      setResults(sortSearchCandidates(items, track));
    } finally {
      setSearching(false);
    }
  };

  const handlePickCandidate = async (cand: LyricSearchCandidate) => {
    if (!track) return;
    setSaving(true);
    try {
      const saved = await window.toneDialApi.saveCustomLyrics(track.file, { lrclibCandidate: cand });
      onSaved(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveLyrics = async () => {
    if (!track || saving || aiLoading) return;
    setSaving(true);
    setAiStatus(null);
    try {
      const saved = await window.toneDialApi.saveCustomLyrics(track.file, {
        text: '',
        instrumental: true
      });
      setManualText('');
      onSaved(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManual = async () => {
    if (!track) return;
    const trimmed = manualText.trim();
    if (!trimmed) return;
    const hasTimestamps = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]|\[\d+,\d+\]/.test(trimmed);
    if (!hasTimestamps) {
      setAiStatus({
        type: 'err',
        msg: 'Văn bản hiện chưa có timestamp [mm:ss.xx]. Hãy bấm "AI Tạo Timestamp (.lrc)" để tự căn thời gian.'
      });
      return;
    }
    setSaving(true);
    setAiStatus(null);
    try {
      const saved = await window.toneDialApi.saveCustomLyrics(track.file, {
        text: trimmed,
        matchedTitle: track.title,
        matchedArtist: track.artist
      });
      onSaved(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const cleanErrMsg = (err: unknown, fallback: string) => {
    const raw = err instanceof Error ? err.message : fallback;
    return raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '');
  };

  const handleGenerateAiLrc = async () => {
    if (!track) return;
    if (!hasAiKey) {
      setAiStatus({
        type: 'err',
        msg: 'Chưa cấu hình API Key (Gemini hoặc Groq). Vui lòng nhập key trong mục Cài đặt.'
      });
      return;
    }
    setAiLoading(true);
    setAiStatus(null);
    try {
      const trimmed = manualText.trim();
      const rawHint =
        trimmed && !/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(trimmed) ? trimmed : '';
      const res = await window.toneDialApi.generateAiLyrics(track, rawHint, referenceUrl.trim());
      setManualText(res.lrcText);
      const label =
        res.providerUsed === 'groq+gemini'
          ? 'Groq Whisper + Gemini'
          : res.providerUsed === 'groq'
            ? 'Groq Whisper'
            : 'Google Gemini';
      const refNote = res.referenceSource ? ` • đã đối chiếu ${res.referenceSource}` : '';
      setAiStatus({
        type: 'ok',
        msg: `Đã tạo ${res.lineCount} dòng .lrc (${label}${refNote}). Kiểm tra nhanh rồi bấm "Lưu .LRC" để áp dụng.`
      });
    } catch (err) {
      setAiStatus({
        type: 'err',
        msg: cleanErrMsg(err, 'Không thể tạo LRC bằng AI.')
      });
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && track && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="w-full max-w-2xl rounded-3xl bg-[#121524]/95 border border-white/15 shadow-2xl flex flex-col max-h-[82vh] overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white truncate">
                  Tìm / Chỉnh sửa lời bài hát
                </h3>
                <p className="text-xs text-white/55 truncate">
                  {track.title} — {track.artist} ({formatTime(track.duration)})
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(currentLyrics?.status === 'found' || manualText.trim().length > 0) && (
                  <button
                    type="button"
                    onClick={handleRemoveLyrics}
                    disabled={saving || aiLoading}
                    title="Xóa toàn bộ lời bài hát (đánh dấu nhạc không lời)"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-xs font-semibold text-rose-200 disabled:opacity-50 transition cursor-pointer"
                  >
                    <Trash2 size={13} />
                    <span>Xóa lời</span>
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="px-6 pt-3 flex items-center gap-3 border-b border-white/10">
              <button
                onClick={() => setTab('search')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
                  tab === 'search'
                    ? 'border-violet-400 text-white'
                    : 'border-transparent text-white/55 hover:text-white'
                }`}
              >
                Tìm trên NetEase, Kugou & LRCLIB
              </button>
              <button
                onClick={() => setTab('manual')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
                  tab === 'manual'
                    ? 'border-violet-400 text-white'
                    : 'border-transparent text-white/55 hover:text-white'
                }`}
              >
                Dán .LRC / Tạo bằng AI
              </button>
            </div>

            {tab === 'search' ? (
              <div className="p-6 flex-1 flex flex-col overflow-hidden gap-4">
                <form onSubmit={handleSearch} className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none flex items-center opacity-80">
                      <SearchIcon size={18} />
                    </span>
                    <input
                      type="text"
                      value={query}
                      onChange={e => setQuery(e.target.value)}
                      placeholder="Nhập tên bài hát (hoặc tên tiếng Trung/Nhật/Anh gốc)..."
                      className="w-full h-10 pl-10 pr-3 rounded-xl bg-white/[0.07] border border-white/10 text-sm text-white outline-none focus:border-violet-400"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searching}
                    className="px-4 h-10 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer"
                  >
                    {searching ? 'Đang tìm...' : 'Tìm kiếm'}
                  </button>
                </form>

                <div className="flex-1 overflow-y-auto space-y-2">
                  {results.length === 0 ? (
                    <div className="text-center py-10 text-xs text-white/45">
                      Nhấn "Tìm kiếm" hoặc thử nhập tên gốc của bài hát (ví dụ tên tiếng Trung cho nhạc Hoa).
                    </div>
                  ) : (
                    results.map(cand => (
                      <div
                        key={cand.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] transition"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-medium text-white break-words">
                              {cand.trackName}
                            </span>
                            {cand.hasWordSync ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/30 text-[10px] font-semibold shrink-0">
                                <Sparkles size={10} /> Word-by-Word
                              </span>
                            ) : cand.hasSynced ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold shrink-0">
                                <Sparkles size={10} /> Synced
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-white/10 text-white/60 text-[10px] shrink-0">
                                Plain
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-white/55 leading-relaxed break-words mt-1">
                            {cand.artistName}
                            {cand.albumName ? ` • ${cand.albumName}` : ''} • {formatTime(cand.duration)}
                            {track.duration > 0 && cand.duration > 0 && (() => {
                              const diff = Math.abs(cand.duration - track.duration);
                              const ok = diff <= 2;
                              const diffLabel = Number.isInteger(diff)
                                ? `${diff}s`
                                : `${diff.toFixed(1).replace(/\.0$/, '')}s`;
                              return (
                                <span
                                  className={`ml-1.5 inline-block whitespace-nowrap font-semibold ${
                                    ok ? 'text-emerald-300' : 'text-amber-300'
                                  }`}
                                >
                                  ({ok ? 'Khớp <=2s' : `Lệch ${diffLabel}`})
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                        <button
                          onClick={() => handlePickCandidate(cand)}
                          disabled={saving}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-xs font-semibold text-white shrink-0 cursor-pointer"
                        >
                          <Check size={13} />
                          <span>Chọn</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="p-6 flex-1 flex flex-col gap-3 overflow-hidden">
                <p className="text-xs text-white/65 leading-relaxed">
                  Bấm <b>AI Tạo Timestamp (.lrc)</b> để {aiProvider === 'groq' ? 'Groq Whisper' : 'Google Gemini'} nghe nhạc tạo LRC (hoặc dán lời thô bên dưới để căn timestamp chuẩn nhịp).
                </p>
                <input
                  type="url"
                  value={referenceUrl}
                  onChange={e => setReferenceUrl(e.target.value)}
                  placeholder="Link nguồn lời chuẩn (tùy chọn, VD: https://loibaihat.me/... — bỏ trống sẽ tự tìm)"
                  className="w-full h-9 px-3 rounded-xl bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-white/40 outline-none focus:border-amber-400"
                />
                <textarea
                  value={manualText}
                  onChange={e => setManualText(e.target.value)}
                  placeholder="[00:12.50] Dán .lrc có sẵn hoặc dán lời văn bản thô để AI tự tạo timestamp..."
                  className="flex-1 min-h-[200px] w-full p-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white font-mono outline-none focus:border-violet-400 resize-none"
                />
                {aiStatus && (
                  <div
                    className={`px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 ${
                      aiStatus.type === 'ok'
                        ? 'bg-emerald-500/15 border border-emerald-400/30 text-emerald-200'
                        : 'bg-rose-500/15 border border-rose-400/30 text-rose-200'
                    }`}
                  >
                    <span>{aiStatus.msg}</span>
                    {!hasAiKey && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold shrink-0 cursor-pointer"
                      >
                        Mở Cài đặt
                      </button>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleGenerateAiLrc}
                      disabled={aiLoading || saving}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-xs font-bold text-black hover:opacity-95 disabled:opacity-50 cursor-pointer"
                    >
                      {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
                      <span>{aiLoading ? 'AI đang tạo LRC...' : 'AI Tạo Timestamp (.lrc)'}</span>
                    </button>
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
                      type="button"
                      onClick={handleSaveManual}
                      disabled={saving || aiLoading || !manualText.trim()}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
                    >
                      {saving ? 'Đang lưu...' : 'Lưu .LRC'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
