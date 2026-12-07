import React, { useEffect, useRef, useState } from 'react';
import { TrackPalette, withAlpha } from '../utils/text';

interface AmbientBackdropProps {
  palette: TrackPalette;
  coverUrl?: string;
  intensity?: 'subtle' | 'vivid';
  isPlaying?: boolean;
  gear5Mode?: boolean;
  analyserRef?: React.RefObject<AnalyserNode | null>;
}

/**
 * Zero-lag Apple Music-inspired fluid album-art background:
 * Pre-blurs the cover ONCE onto a tiny 128x128 offscreen canvas whenever coverUrl changes,
 * then animates 3 oversized (200%) counter-rotating layers purely on the GPU with zero
 * per-frame CSS filter passes.
 */
export const AmbientBackdrop: React.FC<AmbientBackdropProps> = React.memo(
  ({
    palette,
    coverUrl,
    intensity = 'subtle',
    isPlaying = false,
    gear5Mode = false,
    analyserRef
  }) => {
    const pulseLayerRef = useRef<HTMLDivElement | null>(null);
    const bassGlowRef = useRef<HTMLDivElement | null>(null);
    const [blurredCover, setBlurredCover] = useState<string | null>(null);

    // Pre-bake heavy blur/saturation ONCE per track change on a 128x128 canvas (<1ms)
    useEffect(() => {
      if (!coverUrl) {
        setBlurredCover(null);
        return;
      }

      let cancelled = false;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        try {
          const size = 128;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          ctx.filter = gear5Mode
            ? 'blur(12px) saturate(28%) brightness(0.78) contrast(1.08)'
            : 'blur(12px) saturate(180%) brightness(0.46)';
          // Overdraw edges so Gaussian blur never darkens borders
          ctx.drawImage(img, -20, -20, size + 40, size + 40);
          setBlurredCover(canvas.toDataURL('image/jpeg', 0.88));
        } catch {
          setBlurredCover(null);
        }
      };
      img.onerror = () => {
        if (!cancelled) setBlurredCover(null);
      };
      img.src = coverUrl;

      return () => {
        cancelled = true;
      };
    }, [coverUrl, gear5Mode]);

    useEffect(() => {
      const el = pulseLayerRef.current;
      const glow = bassGlowRef.current;
      if (!el || !isPlaying || !analyserRef) {
        if (el) el.style.transform = 'scale(1)';
        if (glow) glow.style.opacity = '0';
        return;
      }

      let rafId = 0;
      let lastTick = 0;
      let smoothedBass = 0;
      const freqData = new Uint8Array(new ArrayBuffer(32));

      const loop = (now: number) => {
        if (now - lastTick >= 33) {
          lastTick = now;
          const analyser = analyserRef.current;
          if (analyser) {
            analyser.getByteFrequencyData(freqData);
            const bass = (freqData[0] + freqData[1] + freqData[2] + freqData[3]) / (4 * 255);
            smoothedBass = smoothedBass * 0.85 + bass * 0.15;

            const scaleAmp = intensity === 'vivid' ? 0.055 : 0.035;
            el.style.transform = `scale(${(1 + smoothedBass * scaleAmp).toFixed(4)})`;
            if (glow) {
              glow.style.opacity = (smoothedBass * (intensity === 'vivid' ? 0.24 : 0.14)).toFixed(3);
            }
          }
        }
        rafId = requestAnimationFrame(loop);
      };

      rafId = requestAnimationFrame(loop);
      return () => {
        cancelAnimationFrame(rafId);
        el.style.transform = 'scale(1)';
        if (glow) glow.style.opacity = '0';
      };
    }, [intensity, isPlaying, analyserRef]);

    const renderCoverOrFallback = (variant: 1 | 2 | 3) => {
      if (blurredCover) {
        const flipTransform =
          variant === 2 ? 'scaleX(-1)' : variant === 3 ? 'scaleY(-1)' : undefined;
        return (
          <img
            src={blurredCover}
            alt=""
            draggable={false}
            className="w-full h-full object-cover"
            style={flipTransform ? { transform: flipTransform } : undefined}
          />
        );
      }

      const c1 = gear5Mode ? '#f8fafc' : palette.primary;
      const c2 = gear5Mode ? '#cbd5e1' : palette.secondary;
      const c3 = gear5Mode ? '#fef3c7' : palette.accent;
      const gradients: Record<1 | 2 | 3, string> = {
        1: `radial-gradient(circle at 30% 35%, ${withAlpha(c1, 0.45)}, transparent 60%), radial-gradient(circle at 72% 70%, ${withAlpha(c2, 0.38)}, transparent 62%)`,
        2: `radial-gradient(circle at 70% 30%, ${withAlpha(c2, 0.4)}, transparent 60%), radial-gradient(circle at 28% 72%, ${withAlpha(c3, 0.36)}, transparent 62%)`,
        3: `radial-gradient(circle at 50% 48%, ${withAlpha(c3, 0.38)}, transparent 58%), radial-gradient(circle at 20% 25%, ${withAlpha(c1, 0.34)}, transparent 64%)`
      };

      return <div className="w-full h-full" style={{ background: gradients[variant] }} />;
    };

    return (
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden select-none bg-[#06070d]"
        style={{ contain: 'strict', transform: 'translateZ(0)' }}
      >
        {/* Subtle bass-reactive wrapper (transform only — zero GPU filter cost) */}
        <div
          ref={pulseLayerRef}
          className="absolute inset-0 will-change-transform"
          style={{
            opacity: intensity === 'vivid' ? 1 : 0.88
          }}
        >
          {/* Layer 1: 200% scale, clockwise slow 28s organic drift */}
          <div className="apple-fluid-layer-1 absolute -top-1/2 -left-1/2 w-[200%] h-[200%] opacity-90">
            {renderCoverOrFallback(1)}
          </div>

          {/* Layer 2: 200% scale, counter-clockwise slow 34s opposite drift */}
          <div className="apple-fluid-layer-2 absolute -top-1/2 -left-1/2 w-[200%] h-[200%] opacity-55">
            {renderCoverOrFallback(2)}
          </div>

          {/* Layer 3: 200% scale, slow 40s cross-axis counter rotation */}
          <div className="apple-fluid-layer-3 absolute -top-1/2 -left-1/2 w-[200%] h-[200%] opacity-40">
            {renderCoverOrFallback(3)}
          </div>
        </div>

        {/* Cheap opacity-only brightness breathe on bass hits */}
        <div
          ref={bassGlowRef}
          className="absolute inset-0 opacity-0 will-change-[opacity]"
          style={{
            background: gear5Mode
              ? 'radial-gradient(circle at center, rgba(255,255,255,0.45), transparent 70%)'
              : `radial-gradient(circle at center, ${withAlpha(palette.primary, 0.35)}, transparent 72%)`
          }}
        />

        {/* Subtle dark radial vignette around screen edges */}
        <div
          className="absolute inset-0"
          style={{
            background: gear5Mode
              ? 'radial-gradient(ellipse at center, rgba(248,250,252,0.04) 20%, rgba(12,16,28,0.58) 100%)'
              : 'radial-gradient(ellipse at center, rgba(6,8,14,0.08) 22%, rgba(6,8,14,0.68) 100%)'
          }}
        />

        {/* Extra soft contrast scrim behind lyrics column so white & muted lyrics pop crisply */}
        <div
          className="absolute inset-0"
          style={{
            background:
              intensity === 'vivid'
                ? 'linear-gradient(90deg, rgba(6,8,14,0.12) 0%, rgba(6,8,14,0.22) 42%, rgba(6,8,14,0.48) 68%, rgba(6,8,14,0.42) 100%)'
                : 'linear-gradient(90deg, rgba(6,8,14,0.14) 0%, rgba(6,8,14,0.18) 65%, rgba(6,8,14,0.44) 100%)'
          }}
        />
      </div>
    );
  }
);
