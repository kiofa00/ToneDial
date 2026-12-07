import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';

export interface GlassSelectOption<T extends string | number> {
  value: T;
  label: string;
  badge?: string;
}

interface GlassSelectProps<T extends string | number> {
  value: T;
  options: GlassSelectOption<T>[];
  onChange: (value: T) => void;
  icon?: React.ReactNode;
  title?: string;
  placement?: 'bottom' | 'top';
  align?: 'left' | 'right';
  size?: 'sm' | 'md';
  minMenuWidth?: number;
  fullWidth?: boolean;
  maxMenuHeight?: number;
}

const MENU_SPRING = {
  type: 'spring' as const,
  stiffness: 480,
  damping: 32,
  mass: 0.7
};

export function GlassSelect<T extends string | number>({
  value,
  options,
  onChange,
  icon,
  title,
  placement = 'bottom',
  align = 'right',
  size = 'md',
  minMenuWidth = 152,
  fullWidth = false,
  maxMenuHeight
}: GlassSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
    width?: number;
    effectivePlacement?: 'bottom' | 'top';
  }>({});
  const containerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = options.findIndex(opt => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0];

  const updateMenuPosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 8;
    const spaceBelow = window.innerHeight - rect.bottom - gap;
    const spaceAbove = rect.top - gap;
    const effectivePlacement =
      placement === 'bottom' && spaceBelow < 180 && spaceAbove > spaceBelow
        ? 'top'
        : placement === 'top' && spaceAbove < 180 && spaceBelow > spaceAbove
          ? 'bottom'
          : placement;
    setMenuPos({
      top: effectivePlacement === 'bottom' ? rect.bottom + gap : undefined,
      bottom: effectivePlacement === 'top' ? window.innerHeight - rect.top + gap : undefined,
      left: align === 'left' ? rect.left : undefined,
      right: align === 'right' ? window.innerWidth - rect.right : undefined,
      width: fullWidth ? Math.max(minMenuWidth, rect.width) : undefined,
      effectivePlacement
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [open, placement, align]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex(prev => (prev + 1) % options.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex(prev => (prev - 1 + options.length) % options.length);
      } else if (e.key === 'Enter' && focusedIndex >= 0 && options[focusedIndex]) {
        e.preventDefault();
        onChange(options[focusedIndex].value);
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, focusedIndex, options, onChange]);

  const toggleOpen = () => {
    setOpen(prev => {
      const next = !prev;
      if (next) {
        setFocusedIndex(selectedIndex >= 0 ? selectedIndex : 0);
      }
      return next;
    });
  };

  const triggerSizing = fullWidth
    ? 'w-full h-10 px-3.5 gap-2 text-sm rounded-xl justify-between'
    : size === 'sm'
      ? 'h-7 px-2.5 gap-1.5 text-[11px] rounded-xl'
      : 'h-9 px-3.5 gap-2 text-xs rounded-full';

  const effectivePlacement = menuPos.effectivePlacement ?? placement;
  const initialY = effectivePlacement === 'top' ? 6 : -6;

  const menuPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                role="listbox"
                initial={{ opacity: 0, y: initialY, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: initialY, scale: 0.96 }}
                transition={MENU_SPRING}
                style={{
                  position: 'fixed',
                  top: menuPos.top,
                  bottom: menuPos.bottom,
                  left: menuPos.left,
                  right: menuPos.right,
                  minWidth: menuPos.width ?? minMenuWidth,
                  maxHeight: maxMenuHeight,
                  overflowY: maxMenuHeight ? 'auto' : undefined,
                  transformOrigin:
                    effectivePlacement === 'top'
                      ? align === 'left'
                        ? 'bottom left'
                        : 'bottom right'
                      : align === 'left'
                        ? 'top left'
                        : 'top right'
                }}
                className="bg-[#0c1222]/96 backdrop-blur-xl border border-amber-400/25 rounded-2xl shadow-[0_18px_48px_rgba(0,0,0,0.65),0_0_24px_rgba(245,158,11,0.12)] p-1.5 z-[999] space-y-0.5"
              >
                {options.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isFocused = idx === focusedIndex;
                  return (
                    <motion.button
                      key={String(opt.value)}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      whileTap={{ scale: 0.98 }}
                      onMouseEnter={() => setFocusedIndex(idx)}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-amber-400/15 text-amber-200 font-semibold'
                          : isFocused
                            ? 'bg-white/[0.08] text-white'
                            : 'text-white/75 hover:text-white hover:bg-white/[0.08]'
                      }`}
                    >
                      <span className="truncate flex items-center gap-2">
                        <span>{opt.label}</span>
                        {opt.badge && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-white/60">
                            {opt.badge}
                          </span>
                        )}
                      </span>
                      {isSelected && <Check size={13} className="text-amber-400 shrink-0" />}
                    </motion.button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative ${fullWidth ? 'w-full' : 'inline-block'}`}>
      <motion.button
        type="button"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.96 }}
        transition={MENU_SPRING}
        onClick={toggleOpen}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex items-center font-medium bg-[#0d1426]/85 hover:bg-[#131d36]/95 border transition-colors cursor-pointer select-none ${triggerSizing} ${
          open
            ? 'border-amber-400/55 text-amber-100 shadow-[0_0_16px_rgba(245,158,11,0.18)]'
            : 'border-white/[0.11] hover:border-amber-400/40 text-white/90'
        }`}
      >
        {icon && <span className="shrink-0 flex items-center">{icon}</span>}
        <span className="truncate">{selectedOption?.label}</span>
        <ChevronDown
          size={size === 'sm' ? 12 : 14}
          className={`shrink-0 text-white/55 transition-transform duration-200 ${
            open ? 'rotate-180 text-amber-300' : ''
          }`}
        />
      </motion.button>

      {menuPortal}
    </div>
  );
}
