import React from 'react';
import { Home, Library, Users, Heart, Settings } from 'lucide-react';
import { ViewRoute } from '../types';
import { TrackPalette } from '../utils/text';

interface MobileBottomNavProps {
  route: ViewRoute;
  onNavigate: (route: ViewRoute) => void;
  favoritesCount: number;
  palette: TrackPalette;
  driveNeedsAuth?: boolean;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = React.memo(
  ({ route, onNavigate, favoritesCount, palette, driveNeedsAuth }) => {
    const items: {
      id: string;
      label: string;
      active: boolean;
      icon: React.ReactNode;
      badge?: number | string;
      alertDot?: boolean;
      onClick: () => void;
    }[] = [
      {
        id: 'home',
        label: 'Trang chủ',
        active: route.type === 'home',
        icon: <Home size={19} />,
        onClick: () => onNavigate({ type: 'home' })
      },
      {
        id: 'library',
        label: 'Kho nhạc',
        active: route.type === 'library' || route.type === 'playlist',
        icon: <Library size={19} />,
        onClick: () => onNavigate({ type: 'library' })
      },
      {
        id: 'artists',
        label: 'Nghệ sĩ',
        active: route.type === 'artists' || route.type === 'artist-detail',
        icon: <Users size={19} />,
        onClick: () => onNavigate({ type: 'artists' })
      },
      {
        id: 'favorites',
        label: 'Yêu thích',
        active: route.type === 'favorites',
        icon: <Heart size={19} />,
        badge: favoritesCount > 0 ? favoritesCount : undefined,
        onClick: () => onNavigate({ type: 'favorites' })
      },
      {
        id: 'settings',
        label: 'Cài đặt',
        active: route.type === 'settings',
        icon: <Settings size={19} />,
        alertDot: driveNeedsAuth,
        onClick: () => onNavigate({ type: 'settings' })
      }
    ];

    return (
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden shrink-0 glass-panel border-t border-white/[0.08] bg-[#0a0c16]/92 px-1.5 pt-1.5 mobile-safe-bottom z-30"
      >
        <div className="grid grid-cols-5 gap-1">
          {items.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition cursor-pointer ${
                item.active ? 'text-white' : 'text-white/55 hover:text-white/85'
              }`}
            >
              {item.active && (
                <span
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[2.5px] rounded-full"
                  style={{
                    background: `linear-gradient(90deg, ${palette.primary}, ${palette.accent})`
                  }}
                />
              )}
              <div className="relative">
                {item.icon}
                {item.alertDot && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-[#0a0c16]" />
                )}
              </div>
              <span className="text-[10px] font-medium leading-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          ))}
        </div>
      </nav>
    );
  }
);
