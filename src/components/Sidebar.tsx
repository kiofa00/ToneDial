import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { Playlist, ViewRoute } from '../types';
import { TrackPalette } from '../utils/text';
import {
  AnchorDownloadIcon,
  LogPoseIcon,
  MeraHeartIcon,
  PlaylistIcon,
  ShipHelmIcon,
  StrawHatCrewIcon,
  ToneDialIcon
} from './OnePieceIcons';
import { IS_CAPACITOR_NATIVE } from '../mobile/toneDialNative';

interface SidebarProps {
  route: ViewRoute;
  onNavigate: (route: ViewRoute) => void;
  playlists: Playlist[];
  favoritesCount: number;
  palette: TrackPalette;
  onCreatePlaylist: () => void;
  onOpenConverter: () => void;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  route,
  onNavigate,
  playlists,
  favoritesCount,
  palette,
  onCreatePlaylist,
  onOpenConverter
}) => {
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(() => {
    try {
      const raw = localStorage.getItem('tonedial:sidebar-collapsed');
      if (raw === 'true') return true;
      if (raw === 'false') return false;
    } catch {}
    return null;
  });
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );

  useEffect(() => {
    const onResize = () => setIsNarrowViewport(window.innerWidth < 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isCompact = manualCollapsed !== null ? manualCollapsed : isNarrowViewport;

  const toggleSidebarCompact = () => {
    const next = !isCompact;
    setManualCollapsed(next);
    try {
      localStorage.setItem('tonedial:sidebar-collapsed', String(next));
    } catch {}
  };

  const navItems: {
    id: string;
    label: string;
    icon: React.ReactNode;
    active: boolean;
    onClick: () => void;
    badge?: number;
  }[] = [
    {
      id: 'home',
      label: 'Khám phá',
      icon: <LogPoseIcon size={21} />,
      active: route.type === 'home',
      onClick: () => onNavigate({ type: 'home' })
    },
    {
      id: 'library',
      label: 'Tất cả bài hát',
      icon: <ToneDialIcon size={21} />,
      active: route.type === 'library',
      onClick: () => onNavigate({ type: 'library' })
    },
    {
      id: 'artists',
      label: 'Nghệ sĩ',
      icon: <StrawHatCrewIcon size={21} />,
      active: route.type === 'artists' || route.type === 'artist-detail',
      onClick: () => onNavigate({ type: 'artists' })
    },
    {
      id: 'favorites',
      label: 'Yêu thích',
      icon: <MeraHeartIcon size={21} filled={route.type === 'favorites'} />,
      active: route.type === 'favorites',
      onClick: () => onNavigate({ type: 'favorites' }),
      badge: favoritesCount > 0 ? favoritesCount : undefined
    }
  ];

  return (
    <aside
      className={`${
        isCompact ? 'w-[68px]' : 'w-60 xl:w-64'
      } hidden md:flex shrink-0 border-r border-white/[0.07] glass-panel flex-col overflow-hidden z-20 transition-[width] duration-200`}
    >
      {/* Main Nav */}
      <div className={`${isCompact ? 'p-2' : 'p-3'} space-y-1`}>
        {navItems.map(item => (
          <motion.button
            key={item.id}
            whileTap={{ scale: 0.98 }}
            onClick={item.onClick}
            title={item.label}
            className={`relative w-full flex items-center ${
              isCompact ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2.5'
            } rounded-xl text-sm font-medium transition-colors ${
              item.active ? 'text-white' : 'text-white/60 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            {item.active && (
              <motion.div
                layoutId="sidebar-active-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="absolute inset-0 rounded-xl border border-white/15 shadow-lg"
                style={{
                  background: `linear-gradient(90deg, ${palette.primary}38, ${palette.secondary}22, rgba(255,255,255,0.04))`
                }}
              >
                <span
                  className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full"
                  style={{
                    background: `linear-gradient(180deg, ${palette.primary}, ${palette.accent})`
                  }}
                />
              </motion.div>
            )}

            <span className={`relative z-10 flex items-center ${isCompact ? 'justify-center' : 'gap-3 min-w-0'}`}>
              <span className={item.active ? 'text-white shrink-0' : 'text-white/50 shrink-0'}>{item.icon}</span>
              {!isCompact && <span className="truncate">{item.label}</span>}
            </span>
            {!isCompact && item.badge !== undefined && (
              <span className="relative z-10 text-[11px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-500/25 font-semibold shrink-0">
                {item.badge}
              </span>
            )}
          </motion.button>
        ))}
      </div>

      {/* Playlists Section */}
      <div
        className={`${
          isCompact ? 'px-2 pt-2 pb-1 justify-center' : 'px-4 pt-3 pb-2 justify-between'
        } flex items-center`}
      >
        {!isCompact && (
          <span className="text-[11px] font-semibold uppercase tracking-wider text-white/40 truncate">
            Playlist của tôi
          </span>
        )}
        <motion.button
          whileHover={{ scale: 1.1, rotate: 90 }}
          whileTap={{ scale: 0.9 }}
          transition={{ duration: 0.2 }}
          onClick={onCreatePlaylist}
          title="Tạo playlist mới"
          className="w-6 h-6 rounded-lg flex items-center justify-center text-white/55 hover:text-white hover:bg-white/10 transition shrink-0"
        >
          <Plus size={15} />
        </motion.button>
      </div>

      <div className={`flex-1 overflow-y-auto ${isCompact ? 'px-2' : 'px-3'} space-y-0.5`}>
        {playlists.length === 0 ? (
          !isCompact && (
            <motion.button
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              onClick={onCreatePlaylist}
              className="w-full px-3 py-3 rounded-xl border border-dashed border-white/12 text-xs text-white/50 hover:text-white/85 hover:border-violet-400/40 hover:bg-white/[0.03] transition text-left"
            >
              + Tạo playlist đầu tiên của bạn
            </motion.button>
          )
        ) : (
          playlists.map(pl => {
            const active = route.type === 'playlist' && route.id === pl.id;
            return (
              <button
                key={pl.id}
                onClick={() => onNavigate({ type: 'playlist', id: pl.id })}
                title={`${pl.name} (${pl.tracks.length})`}
                className={`relative w-full flex items-center ${
                  isCompact ? 'justify-center px-2 py-2' : 'justify-between px-3 py-2'
                } rounded-xl text-sm transition ${
                  active
                    ? 'text-white font-medium'
                    : 'text-white/60 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="sidebar-active-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-xl bg-white/[0.11] border border-white/15"
                  />
                )}
                <span className={`relative z-10 flex items-center ${isCompact ? 'justify-center' : 'gap-2.5 truncate'}`}>
                  <PlaylistIcon size={19} />
                  {!isCompact && <span className="truncate">{pl.name}</span>}
                </span>
                {!isCompact && (
                  <span className="relative z-10 text-[11px] text-white/40 ml-2 shrink-0">
                    {pl.tracks.length}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Bottom Actions */}
      <div className={`${isCompact ? 'p-2' : 'p-3'} border-t border-white/[0.07] space-y-1.5`}>
        {!IS_CAPACITOR_NATIVE && (
          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            onClick={onOpenConverter}
            title="Tải nhạc YouTube"
            className={`btn-sheen w-full flex items-center ${
              isCompact ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'
            } rounded-xl text-sm font-medium border transition cursor-pointer ${
              route.type === 'converter'
                ? 'text-amber-50 bg-gradient-to-r from-amber-500/35 via-rose-500/25 to-sky-500/25 border-amber-400/55 shadow-lg shadow-amber-900/25'
                : 'text-amber-100 bg-gradient-to-r from-amber-500/20 via-rose-500/15 to-sky-500/15 hover:from-amber-500/30 hover:to-rose-500/25 border-amber-400/25'
            }`}
          >
            <AnchorDownloadIcon size={21} />
            {!isCompact && <span className="truncate">Tải nhạc YouTube</span>}
          </motion.button>
        )}
        <div className={`flex items-center ${isCompact ? 'flex-col gap-1.5' : 'gap-1.5'}`}>
          <button
            onClick={() => onNavigate({ type: 'settings' })}
            title="Cài đặt & Kho nhạc"
            className={`relative flex-1 w-full flex items-center ${
              isCompact ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2 min-w-0'
            } rounded-xl text-sm transition cursor-pointer ${
              route.type === 'settings'
                ? 'bg-white/[0.11] text-white font-medium border border-white/10'
                : 'text-white/60 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <ShipHelmIcon size={21} />
            {!isCompact && <span className="truncate">Cài đặt & Kho nhạc</span>}
          </button>
          <button
            type="button"
            onClick={toggleSidebarCompact}
            title={isCompact ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            className="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center text-white/50 hover:text-white hover:bg-white/[0.07] transition cursor-pointer"
          >
            {isCompact ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
      </div>
    </aside>
  );
});
