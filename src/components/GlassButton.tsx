import React, { useCallback, useRef } from 'react';
import { HTMLMotionProps, motion } from 'framer-motion';

export type GlassButtonVariant = 'icon' | 'pill' | 'primary' | 'play';
export type GlassButtonShape = 'circle' | 'squircle';
export type GlassButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type GlassButtonTint = 'gold' | 'cyan';

export interface GlassButtonProps
  extends Omit<HTMLMotionProps<'button'>, 'children' | 'ref'> {
  children?: React.ReactNode;
  variant?: GlassButtonVariant;
  shape?: GlassButtonShape;
  size?: GlassButtonSize;
  active?: boolean;
  activeTint?: GlassButtonTint;
  className?: string;
}

const LIQUID_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 24,
  mass: 0.7
};

const ICON_SIZE_CLASSES: Record<GlassButtonSize, string> = {
  xs: 'w-7 h-7',
  sm: 'w-8 h-8',
  md: 'w-9 h-9',
  lg: 'w-11 h-11',
  xl: 'w-16 h-16'
};

const PILL_SIZE_CLASSES: Record<GlassButtonSize, string> = {
  xs: 'px-2.5 py-1 text-[11px] gap-1',
  sm: 'px-3.5 py-1.5 text-xs gap-1.5',
  md: 'px-4 py-2 text-xs sm:text-sm gap-2',
  lg: 'px-5 py-3 text-sm gap-2.5',
  xl: 'px-6 py-3.5 text-sm gap-2.5'
};

const GLASS_SURFACE_STYLES: Record<'idle' | GlassButtonTint, React.CSSProperties> = {
  idle: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    boxShadow:
      'inset 0 1px 0 0 rgba(255, 255, 255, 0.25), inset 0 -1px 0 0 rgba(255, 255, 255, 0.04), 0 8px 24px -6px rgba(0, 0, 0, 0.55)'
  },
  gold: {
    background:
      'linear-gradient(135deg, rgba(245, 158, 11, 0.24) 0%, rgba(251, 191, 36, 0.12) 55%, rgba(14, 165, 233, 0.12) 100%)',
    border: '1px solid rgba(251, 191, 36, 0.42)',
    boxShadow:
      'inset 0 1px 0 0 rgba(254, 240, 138, 0.48), inset 0 -1px 0 0 rgba(245, 158, 11, 0.14), 0 8px 26px -4px rgba(245, 158, 11, 0.32)'
  },
  cyan: {
    background:
      'linear-gradient(135deg, rgba(14, 165, 233, 0.26) 0%, rgba(56, 189, 248, 0.14) 55%, rgba(245, 158, 11, 0.08) 100%)',
    border: '1px solid rgba(56, 189, 248, 0.45)',
    boxShadow:
      'inset 0 1px 0 0 rgba(186, 230, 253, 0.5), inset 0 -1px 0 0 rgba(14, 165, 233, 0.15), 0 8px 26px -4px rgba(14, 165, 233, 0.34)'
  }
};

const HERO_PLAY_STYLE: React.CSSProperties = {
  backgroundColor: 'rgba(255, 255, 255, 0.14)',
  border: '1px solid rgba(245, 194, 107, 0.35)',
  boxShadow:
    'inset 0 1px 0 0 rgba(255, 244, 214, 0.45), inset 0 -1px 0 0 rgba(245, 194, 107, 0.14), 0 0 20px rgba(245, 194, 107, 0.15), 0 8px 24px -6px rgba(0, 0, 0, 0.55)'
};

/**
 * Reusable iOS / visionOS-inspired Liquid Glass button with specular rim highlight,
 * cursor-tracking spotlight, tactile spring physics, and gold/cyan active illumination.
 */
export const GlassButton: React.FC<GlassButtonProps> = ({
  children,
  variant = 'pill',
  shape = 'circle',
  size = 'md',
  active = false,
  activeTint = 'gold',
  disabled = false,
  className = '',
  style,
  onMouseMove,
  ...rest
}) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const el = btnRef.current;
      if (el && !disabled) {
        const rect = el.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        el.style.setProperty('--x', `${x}px`);
        el.style.setProperty('--y', `${y}px`);
      }
      onMouseMove?.(e);
    },
    [disabled, onMouseMove]
  );

  const isHeroPlay = variant === 'primary' || variant === 'play';

  const radiusClass =
    variant === 'icon'
      ? shape === 'squircle'
        ? 'rounded-xl'
        : 'rounded-full'
      : 'rounded-full';

  const sizeClass =
    variant === 'icon' || isHeroPlay
      ? ICON_SIZE_CLASSES[size]
      : PILL_SIZE_CLASSES[size];

  const surfaceStyle = isHeroPlay
    ? HERO_PLAY_STYLE
    : active
      ? GLASS_SURFACE_STYLES[activeTint]
      : GLASS_SURFACE_STYLES.idle;

  const spotlightGradient = isHeroPlay
    ? 'radial-gradient(circle at var(--x, 50%) var(--y, 50%), rgba(245, 194, 107, 0.28), transparent 70%)'
    : active
      ? activeTint === 'cyan'
        ? 'radial-gradient(circle at var(--x, 50%) var(--y, 50%), rgba(186, 230, 253, 0.28), transparent 70%)'
        : 'radial-gradient(circle at var(--x, 50%) var(--y, 50%), rgba(254, 240, 138, 0.28), transparent 70%)'
      : 'radial-gradient(circle at var(--x, 50%) var(--y, 50%), rgba(255, 255, 255, 0.18), transparent 70%)';

  return (
    <motion.button
      ref={btnRef}
      type={rest.type ?? 'button'}
      disabled={disabled}
      whileHover={disabled ? undefined : { scale: 1.04 }}
      whileTap={disabled ? undefined : { scale: 0.94 }}
      transition={LIQUID_SPRING}
      onMouseMove={handleMouseMove}
      style={{
        ...surfaceStyle,
        ...style
      }}
      className={`ios-glass-btn group relative isolate inline-flex items-center justify-center font-semibold overflow-hidden backdrop-blur-xl backdrop-saturate-150 transition-colors duration-200 select-none ${radiusClass} ${sizeClass} ${
        disabled ? 'opacity-35 pointer-events-none' : 'cursor-pointer'
      } ${
        isHeroPlay
          ? 'text-amber-100'
          : active
            ? activeTint === 'cyan'
              ? 'text-cyan-100'
              : 'text-amber-100'
            : 'text-white/85 hover:text-white'
      } ${className}`}
      {...rest}
    >
      {/* Top curved specular sheen */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1 top-0 h-1/2 rounded-t-[inherit] bg-gradient-to-b from-white/[0.14] to-transparent opacity-80"
      />

      {/* Interactive cursor-tracking radial spotlight */}
      <span
        aria-hidden="true"
        style={{ background: spotlightGradient }}
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 group-hover:opacity-100 transition-opacity duration-200"
      />

      {/* Content */}
      <span className="relative z-10 inline-flex items-center justify-center gap-[inherit] min-w-0">
        {children}
      </span>
    </motion.button>
  );
};
