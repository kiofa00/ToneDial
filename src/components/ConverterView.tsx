import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  ListMusic,
  Music2,
  RefreshCw,
  Square,
  Terminal,
  X
} from 'lucide-react';
import { ConverterState } from '../types';
import { GlassButton } from './GlassButton';
import { AnchorDownloadIcon, SunnySparkIcon } from './OnePieceIcons';

interface ConverterViewProps {
  musicDir: string | null;
  onDownloadCompleted: () => void;
}

const STAGE_LABELS: Record<string, string> = {
  idle: 'Sẵn sàng tải nhạc',
  downloading_ytdlp: 'Đang tải yt-dlp.exe lần đầu...',
  syncing: 'Đang đồng bộ phiên đăng nhập Edge...',
  preparing: 'Đang chuẩn bị danh sách bài...',
  downloading: 'Đang tải MP3 320kbps & chuẩn hóa -14 LUFS...',
  post_processing: 'Đang chuẩn hóa tên bài, nghệ sĩ & thể loại...',
  moving: 'Đang chuyển vào Kho nhạc ToneDial...',
  done: 'Hoàn tất!',
  error: 'Đã dừng / Có lỗi'
};

export const ConverterView: React.FC<ConverterViewProps> = ({
  musicDir,
  onDownloadCompleted
}) => {
  const [url, setUrl] = useState('');
  const [countInput, setCountInput] = useState('50');
  const [moveToDrive, setMoveToDrive] = useState(true);
  const [state, setState] = useState<ConverterState>({
    status: 'idle',
    stage: 'idle',
    progress: 0,
    logs: [],
    saveDir: '',
    postProcessAvailable: true,
    error: null
  });
  const [rescanBanner, setRescanBanner] = useState<string | null>(null);
  const logContainerRef = useRef<HTMLDivElement>(null);

  const trimmedUrl = url.trim();
  const isPlaylist = useMemo(
    () => !trimmedUrl || trimmedUrl.includes('list='),
    [trimmedUrl]
  );

  useEffect(() => {
    let mounted = true;
    window.toneDialApi
      .getConverterState()
      .then(initial => {
        if (mounted) setState(initial);
      })
      .catch(() => {});

    const unsub = window.toneDialApi.onConverterProgress(next => {
      if (mounted) setState(next);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.logs]);

  const isRunning = state.status === 'running';

  const handleStart = async () => {
    if (isRunning) return;
    setRescanBanner(null);

    const parsedCount =
      isPlaylist && countInput.trim() ? Number.parseInt(countInput.trim(), 10) : undefined;
    const validCount =
      parsedCount && Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : undefined;

    const result = await window.toneDialApi.startConverter({
      url: trimmedUrl,
      count: validCount,
      moveToDrive
    });

    if (result.ok) {
      if (result.movedToDrive) {
        setRescanBanner('Đã chuyển nhạc mới vào Kho nhạc và đang quét lại thư viện ToneDial...');
        onDownloadCompleted();
      } else {
        setRescanBanner('Đã tải xong vào thư mục Downloads\\music.');
      }
    }
  };

  const handleSync = async () => {
    if (isRunning) return;
    setRescanBanner(null);
    await window.toneDialApi.syncConverterSession();
  };

  const handleCancel = async () => {
    await window.toneDialApi.cancelConverter();
  };

  const stageLabel = STAGE_LABELS[state.stage] || 'Đang xử lý...';
  const targetDirDisplay = musicDir || 'G:\\My Drive\\Music';

  return (
    <div className="h-full overflow-y-auto px-4 @md:px-6 py-5 @md:py-6 space-y-5 @md:space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500/25 via-rose-500/15 to-sky-500/20 border border-amber-400/30 flex items-center justify-center shadow-lg shadow-amber-900/20 shrink-0">
            <AnchorDownloadIcon size={26} />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl @md:text-2xl font-bold text-white flex flex-wrap items-center gap-2">
              Tải nhạc YouTube MP3
              <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/25">
                320kbps • -14 LUFS
              </span>
            </h1>
            <p className="text-sm text-white/55 mt-0.5">
              Tích hợp trực tiếp Music Converter: tự động chuẩn hóa âm lượng, đặt tên chuẩn & nhập thẳng vào ToneDial.
            </p>
          </div>
        </div>
      </div>

      {/* Main Input & Options Card */}
      <div className="glass-spotlight rounded-2xl bg-white/[0.04] backdrop-blur-xl border border-white/10 p-5 space-y-5 shadow-xl">
        {/* URL Field */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-white/60">
              Link YouTube (Bài lẻ hoặc Playlist)
            </label>
            <span
              className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-0.5 rounded-full border ${
                isPlaylist
                  ? 'bg-sky-500/15 text-sky-200 border-sky-400/30'
                  : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
              }`}
            >
              {isPlaylist ? (
                <>
                  <ListMusic className="w-3.5 h-3.5" />
                  <span>
                    {trimmedUrl
                      ? 'Playlist • Tải từ đầu (không lọc trùng)'
                      : 'Mặc định: Liked Videos (không lọc trùng)'}
                  </span>
                </>
              ) : (
                <>
                  <Music2 className="w-3.5 h-3.5" />
                  <span>Bài hát lẻ • Tải trọn bài (không cắt đoạn)</span>
                </>
              )}
            </span>
          </div>

          <div className="relative flex items-center">
            <input
              type="text"
              value={url}
              onChange={e => setUrl(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !isRunning) handleStart();
              }}
              disabled={isRunning}
              placeholder="Dán link YouTube... (Để trống = tải Playlist Liked Videos của bạn)"
              className="w-full rounded-xl bg-black/35 border border-white/12 px-4 py-3 pr-10 text-sm text-white placeholder-white/35 focus:outline-none focus:border-amber-400/50 focus:ring-1 focus:ring-amber-400/30 disabled:opacity-60 transition"
            />
            {url && !isRunning && (
              <button
                type="button"
                onClick={() => setUrl('')}
                className="absolute right-3 p-1 rounded-full text-white/45 hover:text-white hover:bg-white/10 transition cursor-pointer"
                title="Xóa link"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Playlist-only count input (no duplicate filter, no clip range anywhere) */}
        {isPlaylist && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center rounded-xl bg-white/[0.03] border border-white/[0.07] p-4">
            <div>
              <div className="text-sm font-medium text-white">
                Số bài cần tải từ đầu Playlist
              </div>
              <div className="text-xs text-white/50 mt-0.5">
                Giữ nguyên thứ tự playlist, không tự lọc bỏ bài trùng. Để trống để tải toàn bộ.
              </div>
            </div>
            <div className="flex items-center gap-2 sm:justify-end">
              <input
                type="number"
                min={1}
                step={1}
                value={countInput}
                onChange={e => setCountInput(e.target.value)}
                disabled={isRunning}
                placeholder="Tất cả"
                className="w-32 rounded-xl bg-black/40 border border-white/15 px-3.5 py-2 text-sm text-white text-center font-medium focus:outline-none focus:border-sky-400/50 disabled:opacity-60"
              />
              {[10, 30, 50].map(preset => (
                <button
                  key={preset}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setCountInput(String(preset))}
                  className={`px-2.5 py-1.5 rounded-lg text-xs border transition cursor-pointer disabled:opacity-50 ${
                    countInput === String(preset)
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                      : 'bg-white/[0.04] text-white/60 border-white/10 hover:text-white'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Auto move & rescan toggle */}
        <label className="flex items-start gap-3 rounded-xl bg-white/[0.03] border border-white/[0.07] p-4 cursor-pointer hover:bg-white/[0.05] transition">
          <input
            type="checkbox"
            checked={moveToDrive}
            onChange={e => setMoveToDrive(e.target.checked)}
            disabled={isRunning}
            className="mt-1 w-4 h-4 accent-amber-400 rounded cursor-pointer"
          />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-white flex items-center gap-1.5">
              <SunnySparkIcon size={16} />
              <span>Tự động chuyển nhạc vào Drive & Quét lại ToneDial</span>
            </div>
            <div className="text-xs text-white/50 mt-0.5 truncate">
              Luôn tự chuẩn hóa tên bài/nghệ sĩ & -14 LUFS. Đích chuyển: <span className="text-white/75">{targetDirDisplay}</span> (bỏ tích = giữ ở Downloads\music)
            </div>
            {!state.postProcessAvailable && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-amber-300/90">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Không tìm thấy post_process.js — vẫn tải MP3 -14 LUFS đầy đủ vào thư mục tạm.
                </span>
              </div>
            )}
          </div>
        </label>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {!isRunning ? (
            <GlassButton
              variant="pill"
              size="lg"
              active
              activeTint="gold"
              onClick={handleStart}
              className="font-semibold text-amber-100"
            >
              <AnchorDownloadIcon size={20} />
              <span>Tải nhạc MP3 (-14 LUFS)</span>
            </GlassButton>
          ) : (
            <GlassButton
              variant="pill"
              size="lg"
              onClick={handleCancel}
              className="!bg-rose-500/20 !border-rose-400/40 text-rose-100 font-semibold"
            >
              <Square className="w-4 h-4 fill-current" />
              <span>Hủy tải</span>
            </GlassButton>
          )}

          <GlassButton
            variant="pill"
            size="md"
            onClick={handleSync}
            disabled={isRunning}
            title="Lấy cookies từ Microsoft Edge để tải Liked Videos hoặc playlist riêng tư"
          >
            <RefreshCw className={`w-4 h-4 text-sky-300 ${state.stage === 'syncing' ? 'animate-spin' : ''}`} />
            <span>Đồng bộ YouTube (Edge)</span>
          </GlassButton>

          {state.saveDir && (
            <GlassButton
              variant="pill"
              size="md"
              onClick={() => window.toneDialApi.openFolder(state.saveDir)}
              title={state.saveDir}
            >
              <FolderOpen className="w-4 h-4 text-white/70" />
              <span>Mở thư mục tải tạm</span>
            </GlassButton>
          )}
        </div>
      </div>

      {/* Completion / Error Banner */}
      {rescanBanner && (
        <div className="flex items-center gap-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-4 py-3 text-sm text-emerald-100">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>{rescanBanner}</span>
        </div>
      )}
      {state.error && (
        <div className="flex items-center gap-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-sm text-rose-100">
          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          <span>{state.error}</span>
        </div>
      )}

      {/* Progress & Live Log Panel */}
      <div className="glass-spotlight rounded-2xl bg-black/35 backdrop-blur-xl border border-white/10 p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm font-medium text-white">
            <Terminal className="w-4 h-4 text-amber-300" />
            <span>{stageLabel}</span>
          </div>
          <span className="text-xs font-mono text-white/60">
            {Math.round(state.progress)}%
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              state.status === 'error'
                ? 'bg-rose-400'
                : state.status === 'done'
                ? 'bg-emerald-400'
                : 'bg-gradient-to-r from-amber-400 via-rose-400 to-sky-400'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, state.progress))}%` }}
          />
        </div>

        <div
          ref={logContainerRef}
          className="h-64 overflow-y-auto rounded-xl bg-black/45 border border-white/[0.06] p-3.5 font-mono text-xs text-white/75 space-y-1 select-text"
        >
          {state.logs.length === 0 ? (
            <div className="text-white/35 italic">
              Nhật ký yt-dlp / FFmpeg / chuẩn hóa nhạc sẽ hiển thị trực tiếp ở đây...
            </div>
          ) : (
            state.logs.map((line, i) => (
              <div key={i} className="leading-relaxed whitespace-pre-wrap break-all">
                {line}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
