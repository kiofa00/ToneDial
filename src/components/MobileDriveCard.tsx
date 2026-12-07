import React, { useEffect, useState } from 'react';
import {
  Cloud,
  RefreshCw,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  LogOut,
  ChevronDown,
  HardDrive,
  Smartphone,
  Wifi,
  X
} from 'lucide-react';
import { mobileDriveService, MobileDriveSnapshot } from '../mobile/googleDriveService';

interface MobileDriveCardProps {
  allTrackFiles: string[];
  favoriteFiles: string[];
  onAfterSync?: () => Promise<void> | void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export const MobileDriveCard: React.FC<MobileDriveCardProps> = ({
  allTrackFiles,
  favoriteFiles,
  onAfterSync
}) => {
  const [snap, setSnap] = useState<MobileDriveSnapshot>(() => mobileDriveService.getSnapshot());
  const [clientIdInput, setClientIdInput] = useState<string>(() => mobileDriveService.getSnapshot().clientId);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(() => !mobileDriveService.getSnapshot().connected);

  useEffect(() => {
    const unsub = mobileDriveService.subscribe(next => {
      setSnap(next);
      setClientIdInput(prev => (prev ? prev : next.clientId));
    });
    return unsub;
  }, []);

  const handleSaveClientId = async () => {
    await mobileDriveService.saveClientId(clientIdInput);
    setSyncMsg('Đã lưu Google OAuth iOS Client ID');
  };

  const handleConnect = async () => {
    setAuthBusy(true);
    setSyncMsg(null);
    try {
      await mobileDriveService.loginWithGoogle(clientIdInput);
      setSyncMsg('Kết nối Google Drive thành công! Đang đồng bộ...');
      await onAfterSync?.();
      setSyncMsg('Đã đồng bộ thư viện từ Google Drive!');
    } catch (err) {
      setSyncMsg(`Lỗi: ${(err as Error).message}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncMsg(null);
    try {
      await onAfterSync?.();
      setSyncMsg('Đã đồng bộ mới nhất từ Google Drive!');
    } catch (err) {
      setSyncMsg(`Lỗi đồng bộ: ${(err as Error).message}`);
    }
  };

  const handleLogout = async () => {
    await mobileDriveService.logout();
    setSyncMsg('Đã đăng xuất Google Drive.');
  };

  const handleDownloadFavorites = async () => {
    if (favoriteFiles.length === 0) {
      setSyncMsg('Bạn chưa có bài hát yêu thích nào.');
      return;
    }
    setSyncMsg(null);
    await mobileDriveService.downloadTracksOffline(favoriteFiles, 3);
  };

  const handleDownloadAll = async () => {
    if (allTrackFiles.length === 0) {
      setSyncMsg('Chưa có danh sách nhạc để tải. Hãy bấm Đồng bộ từ Drive trước.');
      return;
    }
    setSyncMsg(null);
    await mobileDriveService.downloadTracksOffline(allTrackFiles, 3);
  };

  const offlineProgressPct =
    snap.offline.total > 0 ? Math.min(100, Math.round((snap.offline.done / snap.offline.total) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* Main Google Drive Sync Card */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-4 border border-sky-400/20 bg-gradient-to-br from-sky-500/[0.08] via-indigo-500/[0.05] to-transparent">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center shrink-0 text-sky-300">
              <Cloud size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">Google Drive Độc Lập (iOS)</h2>
              <p className="text-xs text-white/60 truncate">
                {snap.connected
                  ? `${snap.displayName || snap.userEmail || 'Đã kết nối Google Drive'}`
                  : 'Nghe trực tiếp từ Drive hoặc tải Offline về iPhone'}
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0 ${
              snap.connected
                ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
            }`}
          >
            {snap.connected ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
            {snap.connected ? 'Đã kết nối' : 'Chưa kết nối'}
          </span>
        </div>

        {/* Folder & Track Sync Status Pills */}
        {snap.connected && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/[0.07]">
              <div className="text-white/50 text-[11px]">Thư mục Music</div>
              <div className={`font-semibold mt-0.5 ${snap.musicFolderFound ? 'text-emerald-300' : 'text-amber-300'}`}>
                {snap.musicFolderFound ? 'Đã tìm thấy' : 'Chưa quét'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/[0.07]">
              <div className="text-white/50 text-[11px]">ToneDial/data</div>
              <div className={`font-semibold mt-0.5 ${snap.dataFolderFound ? 'text-emerald-300' : 'text-amber-300'}`}>
                {snap.dataFolderFound ? 'Đã đồng bộ' : 'Mặc định'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/[0.07]">
              <div className="text-white/50 text-[11px]">Bài trên Drive</div>
              <div className="font-semibold text-white mt-0.5 tabular-nums">
                {snap.driveTrackCount.toLocaleString('vi-VN')}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/[0.07]">
              <div className="text-white/50 text-[11px]">Đã tải Offline</div>
              <div className="font-semibold text-cyan-300 mt-0.5 tabular-nums">
                {snap.offline.offlineCount.toLocaleString('vi-VN')} ({formatBytes(snap.offline.offlineBytes)})
              </div>
            </div>
          </div>
        )}

        {/* OAuth Client ID Input */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-white/80 flex items-center justify-between gap-2">
            <span>Google OAuth Client ID (Loại iOS - com.tonedial.mobile)</span>
            {clientIdInput !== snap.clientId && clientIdInput.trim() && (
              <button
                type="button"
                onClick={handleSaveClientId}
                className="text-[11px] text-sky-300 hover:text-sky-200 font-semibold cursor-pointer"
              >
                Lưu ID
              </button>
            )}
          </label>
          <input
            type="text"
            value={clientIdInput}
            onChange={e => setClientIdInput(e.target.value)}
            placeholder="1234567890-xxxxx.apps.googleusercontent.com"
            className="w-full h-10 px-3 rounded-xl bg-black/40 border border-white/15 text-xs font-mono text-white outline-none focus:border-sky-400"
          />
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!snap.connected ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={handleConnect}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-xs font-bold text-white shadow-lg disabled:opacity-50 cursor-pointer"
            >
              <Cloud size={15} />
              <span>{authBusy ? 'Đang mở đăng nhập Google...' : 'Đăng nhập Google Drive'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={snap.syncing}
                onClick={handleSyncNow}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-xs font-bold text-white shadow-lg disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={14} className={snap.syncing ? 'animate-spin' : ''} />
                <span>{snap.syncing ? 'Đang đồng bộ...' : 'Đồng bộ Drive ngay'}</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-rose-500/20 border border-white/10 text-xs font-semibold text-white/80 hover:text-rose-200 transition cursor-pointer"
              >
                <LogOut size={14} />
                <span>Đăng xuất</span>
              </button>
            </>
          )}
        </div>

        {(syncMsg || snap.lastError) && (
          <div
            className={`text-xs px-3 py-2 rounded-xl border ${
              (syncMsg && syncMsg.startsWith('Lỗi')) || (!syncMsg && snap.lastError)
                ? 'bg-rose-500/15 border-rose-400/30 text-rose-200'
                : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
            }`}
          >
            {syncMsg || snap.lastError}
          </div>
        )}

        {/* Collapsible Google Client ID Guide */}
        <div className="pt-1 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={() => setShowGuide(s => !s)}
            className="w-full flex items-center justify-between text-xs font-semibold text-white/75 hover:text-white py-1 cursor-pointer"
          >
            <span>Cách lấy Google Client ID miễn phí ($0) cho iPhone</span>
            <ChevronDown size={15} className={`transition-transform ${showGuide ? 'rotate-180' : ''}`} />
          </button>
          {showGuide && (
            <ol className="mt-2 space-y-1.5 text-xs text-white/65 list-decimal pl-4 leading-relaxed">
              <li>
                Vào <b>console.cloud.google.com</b> → tạo Project mới (miễn phí 100%) → bật <b>Google Drive API</b>.
              </li>
              <li>
                Vào <b>APIs &amp; Services → OAuth consent screen</b> → chọn <b>External</b> → thêm email Google của bạn vào mục <b>Test users</b>.
              </li>
              <li>
                Vào <b>Credentials → Create Credentials → OAuth client ID</b> → chọn loại <b>iOS</b>, Bundle ID điền đúng{' '}
                <code className="text-sky-300">com.tonedial.mobile</code> → copy mã Client ID dán vào ô trên.
              </li>
            </ol>
          )}
        </div>
      </div>

      {/* Offline Storage & Stream Mode Card */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center shrink-0 text-cyan-300">
              <Smartphone size={19} />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Nghe Online &amp; Tải Offline</h2>
              <p className="text-xs text-white/60 leading-relaxed">
                Mặc định app phát trực tiếp từ Google Drive (chỉ tốn bộ nhớ đệm rất nhẹ). Tải Offline khi muốn nghe không cần mạng.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white/[0.04] border border-white/[0.06]">
            <Wifi size={16} className="text-emerald-300 shrink-0" />
            <div>
              <div className="font-semibold text-white">Stream từ Drive</div>
              <div className="text-white/55 text-[11px]">Không tốn 14 GB bộ nhớ iPhone</div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white/[0.04] border border-white/[0.06]">
            <HardDrive size={16} className="text-cyan-300 shrink-0" />
            <div>
              <div className="font-semibold text-white">
                Đã lưu cục bộ: {snap.offline.offlineCount.toLocaleString('vi-VN')} bài
              </div>
              <div className="text-white/55 text-[11px]">Dung lượng: {formatBytes(snap.offline.offlineBytes)}</div>
            </div>
          </div>
        </div>

        {snap.offline.active && (
          <div className="p-3 rounded-xl bg-black/35 border border-cyan-400/25 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-cyan-200 font-semibold truncate pr-2">
                Đang tải {snap.offline.done}/{snap.offline.total} ({offlineProgressPct}%)
              </span>
              <button
                type="button"
                onClick={() => mobileDriveService.cancelOfflineDownload()}
                className="flex items-center gap-1 text-rose-300 hover:text-rose-200 font-semibold shrink-0 cursor-pointer"
              >
                <X size={13} />
                <span>Dừng</span>
              </button>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-violet-400 transition-all duration-200"
                style={{ width: `${offlineProgressPct}%` }}
              />
            </div>
            {snap.offline.currentFile && (
              <div className="text-[11px] text-white/55 truncate font-mono">{snap.offline.currentFile}</div>
            )}
          </div>
        )}

        {snap.offline.error && (
          <div className="text-xs px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200">
            {snap.offline.error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!snap.connected || snap.offline.active || favoriteFiles.length === 0}
            onClick={handleDownloadFavorites}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
          >
            <Download size={14} className="text-rose-300" />
            <span>Tải Yêu thích ({favoriteFiles.length})</span>
          </button>

          <button
            type="button"
            disabled={!snap.connected || snap.offline.active || allTrackFiles.length === 0}
            onClick={handleDownloadAll}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500/25 to-violet-500/25 hover:from-cyan-500/35 hover:to-violet-500/35 border border-cyan-400/30 text-xs font-semibold text-cyan-100 disabled:opacity-45 cursor-pointer"
          >
            <Download size={14} />
            <span>Tải tất cả ({allTrackFiles.length.toLocaleString('vi-VN')} bài)</span>
          </button>

          {snap.offline.offlineCount > 0 && !snap.offline.active && (
            <button
              type="button"
              onClick={() => mobileDriveService.clearAllOffline()}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-xs font-semibold text-rose-200 cursor-pointer"
            >
              <Trash2 size={14} />
              <span>Xóa toàn bộ Offline</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
