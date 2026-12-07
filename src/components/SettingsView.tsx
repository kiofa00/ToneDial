import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  FolderOpen,
  RefreshCw,
  HardDrive,
  RotateCcw,
  CheckCircle2,
  Database,
  Sparkles,
  Eye,
  EyeOff,
  Check
} from 'lucide-react';
import { AnchorDownloadIcon } from './OnePieceIcons';
import { IS_CAPACITOR_NATIVE } from '../mobile/toneDialNative';
import { MobileDriveCard } from './MobileDriveCard';

interface SettingsViewProps {
  isPackaged: boolean;
  musicDir: string | null;
  portableDataDir: string;
  localDataDir: string;
  converterPath: string | null;
  totalTracks: number;
  cachedLyrics: number;
  cachedCovers: number;
  scanning: boolean;
  aiLyricsProvider: 'gemini' | 'groq';
  geminiApiKey: string;
  groqApiKey: string;
  allTrackFiles?: string[];
  favoriteFiles?: string[];
  onRescan: () => void;
  onSelectMusicDir: () => void;
  onResetMusicDir: () => void;
  onOpenConverter: () => void;
  onSaveAiConfig: (patch: {
    aiLyricsProvider: 'gemini' | 'groq';
    geminiApiKey: string;
    groqApiKey: string;
  }) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = React.memo(({
  isPackaged,
  musicDir,
  portableDataDir,
  localDataDir,
  converterPath,
  totalTracks,
  cachedLyrics,
  cachedCovers,
  scanning,
  aiLyricsProvider,
  geminiApiKey,
  groqApiKey,
  allTrackFiles = [],
  favoriteFiles = [],
  onRescan,
  onSelectMusicDir,
  onResetMusicDir,
  onOpenConverter,
  onSaveAiConfig
}) => {
  const [provider, setProvider] = useState<'gemini' | 'groq'>(aiLyricsProvider);
  const [geminiKey, setGeminiKey] = useState(geminiApiKey);
  const [groqKey, setGroqKey] = useState(groqApiKey);
  const [showGemini, setShowGemini] = useState(false);
  const [showGroq, setShowGroq] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [savedAiToast, setSavedAiToast] = useState(false);

  useEffect(() => {
    setProvider(aiLyricsProvider);
  }, [aiLyricsProvider]);
  useEffect(() => {
    setGeminiKey(geminiApiKey);
  }, [geminiApiKey]);
  useEffect(() => {
    setGroqKey(groqApiKey);
  }, [groqApiKey]);

  const handleSaveAi = async () => {
    setSavingAi(true);
    setSavedAiToast(false);
    try {
      await onSaveAiConfig({
        aiLyricsProvider: provider,
        geminiApiKey: geminiKey.trim(),
        groqApiKey: groqKey.trim()
      });
      setSavedAiToast(true);
      setTimeout(() => setSavedAiToast(false), 2200);
    } finally {
      setSavingAi(false);
    }
  };
  return (
    <div className="h-full overflow-y-auto p-4 @md:p-6 space-y-5 @md:space-y-6 max-w-4xl pb-20 @md:pb-12">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">
          {IS_CAPACITOR_NATIVE ? 'Cài đặt & Google Drive iOS' : 'Cài đặt & Portable Google Drive'}
        </h1>
        <p className="text-xs text-white/55 mt-1">
          {IS_CAPACITOR_NATIVE
            ? 'Kết nối Google Drive để đồng bộ kho nhạc, playlist, yêu thích, lyric & ảnh bìa trực tiếp trên iPhone (độc lập hoàn toàn với PC).'
            : 'Dữ liệu cá nhân (playlist, yêu thích, lyric, ảnh bìa) được lưu gọn trong thư mục data/ đi kèm app để đồng bộ xuyên suốt nhiều máy tính.'}
        </p>
      </div>

      {IS_CAPACITOR_NATIVE && (
        <MobileDriveCard
          allTrackFiles={allTrackFiles}
          favoriteFiles={favoriteFiles}
          onAfterSync={onRescan}
        />
      )}

      {/* Portable Status Card */}
      {!IS_CAPACITOR_NATIVE && (
        <div className="glass-spotlight rounded-2xl bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-cyan-500/10 border border-emerald-400/25 p-5 flex items-start gap-4">
          <CheckCircle2 size={22} className="text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-sm">
            <div className="font-semibold text-emerald-200">
              {isPackaged ? 'Chế độ Portable Google Drive đang hoạt động' : 'Đang chạy chế độ Development'}
            </div>
            <p className="text-xs text-emerald-100/75 leading-relaxed">
              App tự động nhận diện thư mục <code>Music</code> theo đường dẫn tương đối trên Google Drive của từng máy (không phụ thuộc tên ổ đĩa <code>G:</code> hay <code>D:</code>). Bộ nhớ tạm của Chromium được tách riêng vào máy cục bộ để tránh xung đột sync.
            </p>
            <p className="text-xs text-emerald-200/85 pt-1">
              Mẹo dùng nhiều máy: Nhấp chuột phải vào thư mục <b>Program\ToneDial</b> trên Google Drive → <b>Offline access → Available offline</b> để mở app tức thì ở mọi máy.
            </p>
          </div>
        </div>
      )}

      {/* Music Library Folder */}
      {!IS_CAPACITOR_NATIVE && (
        <div className="glass-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <HardDrive size={18} className="text-violet-400" />
              <h2 className="text-base font-semibold text-white">Thư mục kho nhạc</h2>
            </div>
            <motion.button
              whileTap={{ scale: 0.96 }}
              onClick={onRescan}
              disabled={scanning}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 text-xs font-semibold text-white disabled:opacity-50 transition cursor-pointer"
            >
              <RefreshCw size={13} className={scanning ? 'animate-spin' : ''} />
              <span>{scanning ? 'Đang quét...' : 'Quét lại thư viện'}</span>
            </motion.button>
          </div>

          <div className="p-3 rounded-xl bg-black/35 border border-white/[0.07] text-xs font-mono text-white/80 break-all">
            {musicDir || 'Chưa tìm thấy thư mục Music'}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={onSelectMusicDir}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white transition cursor-pointer"
            >
              <FolderOpen size={14} />
              <span>Chọn thư mục khác (chỉ máy này)</span>
            </button>
            <button
              onClick={onResetMusicDir}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-white/75 transition cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Khôi phục tự động nhận diện</span>
            </button>
            {musicDir && (
              <button
                onClick={() => window.toneDialApi.openFolder(musicDir)}
                className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-white/75 transition cursor-pointer"
              >
                Mở trong Explorer
              </button>
            )}
          </div>
        </div>
      )}

      {/* Cloud AI Synced Lyrics Config */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles size={18} className="text-amber-300" />
            <div>
              <h2 className="text-base font-semibold text-white">
                AI Tạo Timestamp Lời bài hát (Cloud API)
              </h2>
              <p className="text-xs text-white/55 leading-relaxed">
                Tự động nghe MP3 (hoặc căn khớp lời thô) thành file <code>.lrc</code> chuẩn nhịp. Nhập cả 2 key để ToneDial kết hợp <b>Groq Whisper</b> (khớp timestamp sóng âm) + <b>Gemini</b> (chính tả tiếng Việt). Key lưu cục bộ trên máy này.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-black/35 p-1 rounded-xl border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setProvider('gemini')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                provider === 'gemini'
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-black'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              Google Gemini
            </button>
            <button
              type="button"
              onClick={() => setProvider('groq')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                provider === 'groq'
                  ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              Groq Whisper
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-white/80 flex items-center justify-between">
              <span>Gemini API Key (gemini-3.5-flash-lite)</span>
              <span className="text-[11px] text-white/45">Hỗ trợ cả bài dài &amp; căn lời thô</span>
            </label>
            <div className="relative">
              <input
                type={showGemini ? 'text' : 'password'}
                value={geminiKey}
                onChange={e => setGeminiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full h-9 pl-3 pr-9 rounded-xl bg-black/35 border border-white/10 text-xs font-mono text-white outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={() => setShowGemini(s => !s)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/50 hover:text-white cursor-pointer"
                title={showGemini ? 'Ẩn key' : 'Hiện key'}
              >
                {showGemini ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-white/80 flex items-center justify-between">
              <span>Groq API Key (whisper-large-v3)</span>
              <span className="text-[11px] text-white/45">Nhanh, tối đa 25MB/file</span>
            </label>
            <div className="relative">
              <input
                type={showGroq ? 'text' : 'password'}
                value={groqKey}
                onChange={e => setGroqKey(e.target.value)}
                placeholder="gsk_..."
                className="w-full h-9 pl-3 pr-9 rounded-xl bg-black/35 border border-white/10 text-xs font-mono text-white outline-none focus:border-violet-400"
              />
              <button
                type="button"
                onClick={() => setShowGroq(s => !s)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/50 hover:text-white cursor-pointer"
                title={showGroq ? 'Ẩn key' : 'Hiện key'}
              >
                {showGroq ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="text-xs text-emerald-300 flex items-center gap-1.5">
            {savedAiToast && (
              <>
                <Check size={14} />
                <span>Đã lưu API Key &amp; mô hình mặc định ({provider === 'gemini' ? 'Google Gemini' : 'Groq Whisper'})</span>
              </>
            )}
          </div>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={handleSaveAi}
            disabled={savingAi}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 text-xs font-semibold text-white disabled:opacity-50 transition cursor-pointer"
          >
            <Check size={13} />
            <span>{savingAi ? 'Đang lưu...' : 'Lưu cài đặt AI'}</span>
          </motion.button>
        </div>
      </div>

      {/* Cache & Stats */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Database size={18} className="text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Dữ liệu & Bộ nhớ đệm</h2>
        </div>

        <div className="grid grid-cols-1 @md:grid-cols-3 gap-3">
          <div className="glass-spotlight p-4 rounded-xl bg-gradient-to-br from-white/[0.06] to-white/[0.02] border border-white/[0.08]">
            <div className="text-2xl font-extrabold text-white">{totalTracks.toLocaleString('vi-VN')}</div>
            <div className="text-xs text-white/55 mt-0.5">Bài hát đã index</div>
          </div>
          <div className="glass-spotlight p-4 rounded-xl bg-gradient-to-br from-violet-500/15 to-fuchsia-500/5 border border-violet-400/20">
            <div className="text-2xl font-extrabold text-violet-200">{cachedLyrics.toLocaleString('vi-VN')}</div>
            <div className="text-xs text-white/55 mt-0.5">Lyric đã lưu offline</div>
          </div>
          <div className="glass-spotlight p-4 rounded-xl bg-gradient-to-br from-cyan-500/15 to-blue-500/5 border border-cyan-400/20">
            <div className="text-2xl font-extrabold text-cyan-200">{cachedCovers.toLocaleString('vi-VN')}</div>
            <div className="text-xs text-white/55 mt-0.5">Ảnh bìa đã cache</div>
          </div>
        </div>

        {!IS_CAPACITOR_NATIVE && (
          <div className="space-y-2 text-xs text-white/60">
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-black/25">
              <span>Dữ liệu Portable (đồng bộ qua Drive):</span>
              <button
                onClick={() => window.toneDialApi.openFolder(portableDataDir)}
                className="font-mono text-white/80 hover:text-white underline truncate max-w-full @md:max-w-md cursor-pointer"
              >
                {portableDataDir}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-black/25">
              <span>Cache Chromium cục bộ (riêng từng máy):</span>
              <span className="font-mono text-white/70 truncate max-w-full @md:max-w-md">{localDataDir}</span>
            </div>
          </div>
        )}
      </div>

      {/* Converter Shortcut */}
      {!IS_CAPACITOR_NATIVE && (
        <div className="glass-card rounded-2xl p-5 flex flex-wrap @sm:flex-nowrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-semibold text-white">Công cụ tải nhạc YouTube tích hợp</h2>
            <p className="text-xs text-white/55 leading-relaxed">
              {converterPath
                ? 'Tải MP3 320kbps (-14 LUFS) & chuẩn hóa tên/nghệ sĩ trực tiếp trong ToneDial'
                : 'Tải MP3 320kbps (-14 LUFS) trực tiếp trong ToneDial'}
            </p>
          </div>
          <button
            onClick={onOpenConverter}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500/25 via-rose-500/20 to-sky-500/20 hover:from-amber-500/35 hover:to-rose-500/30 border border-amber-400/30 text-amber-100 text-xs font-semibold shrink-0 transition cursor-pointer"
          >
            <AnchorDownloadIcon size={15} />
            <span>Mở Music Converter</span>
          </button>
        </div>
      )}
    </div>
  );
});
