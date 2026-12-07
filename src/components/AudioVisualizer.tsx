import React, { useEffect, useRef } from 'react';
import { TrackPalette, withAlpha } from '../utils/text';

interface AudioVisualizerProps {
  analyserRef: React.RefObject<AnalyserNode | null>;
  isPlaying: boolean;
  palette: TrackPalette;
  variant?: 'mini' | 'wide';
  className?: string;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = React.memo(
  ({ analyserRef, isPlaying, palette, variant = 'mini', className = '' }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const smoothedRef = useRef<Float32Array | null>(null);
    const width = variant === 'wide' ? 300 : 60;
    const height = variant === 'wide' ? 36 : 22;
    const barCount = variant === 'wide' ? 28 : 12;

    if (!smoothedRef.current || smoothedRef.current.length !== barCount) {
      smoothedRef.current = new Float32Array(barCount).fill(0.11);
    }

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const gap = variant === 'wide' ? 4.5 : 2;
      const barW = (width - gap * (barCount - 1)) / barCount;
      const smoothed = smoothedRef.current!;
      const freqData = new Uint8Array(new ArrayBuffer(64));

      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, withAlpha(palette.primary, 0.95));
      grad.addColorStop(0.5, withAlpha(palette.secondary, 0.95));
      grad.addColorStop(1, withAlpha(palette.accent, 0.95));

      const restingLevel = 0.11;
      let rafId = 0;
      let lastDraw = 0;

      const renderBars = (useColor: boolean) => {
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = useColor ? grad : 'rgba(255, 255, 255, 0.2)';
        for (let i = 0; i < barCount; i++) {
          const barH = Math.max(3, smoothed[i] * height);
          const x = i * (barW + gap);
          const y = variant === 'wide' ? (height - barH) / 2 : height - barH;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, barW / 2);
          ctx.fill();
        }
      };

      const draw = (now: number) => {
        if (now - lastDraw >= 28) {
          lastDraw = now;

          if (isPlaying) {
            const analyser = analyserRef.current;
            let len = 0;
            let sum = 0;
            if (analyser) {
              analyser.getByteFrequencyData(freqData);
              len = analyser.frequencyBinCount;
              for (let k = 0; k < Math.min(len, freqData.length); k++) {
                sum += freqData[k];
              }
            }
            const hasLiveSignal = Boolean(analyser && len > 0 && sum > 4);
            const t = now * 0.001;

            for (let i = 0; i < barCount; i++) {
              const norm = i / Math.max(1, barCount - 1);
              const envelope = 0.52 + 0.48 * Math.sin(Math.PI * norm);

              let target = restingLevel;
              if (hasLiveSignal) {
                // Symmetric center-weighted mapping across audible spectrum
                const symIdx = Math.abs(norm * 2 - 1);
                const binIdx = Math.min(len - 1, Math.floor(symIdx * (len * 0.65)));
                target = Math.max(restingLevel, (freqData[binIdx] / 255) * envelope);
              } else {
                // Organic multi-layered sine wave fallback
                const w1 = Math.sin(t * 3.1 + i * 0.45) * 0.5 + 0.5;
                const w2 = Math.sin(t * 5.3 - i * 0.72) * 0.5 + 0.5;
                const w3 = Math.cos(t * 2.1 + i * 0.25) * 0.5 + 0.5;
                target = Math.max(restingLevel, (w1 * 0.48 + w2 * 0.34 + w3 * 0.18) * 0.85 * envelope);
              }

              const alpha = target > smoothed[i] ? 0.34 : 0.14;
              smoothed[i] += (target - smoothed[i]) * alpha;
            }
            renderBars(true);
          } else {
            // Gracefully settle bars down to resting pills, then stop rAF loop
            let maxDiff = 0;
            for (let i = 0; i < barCount; i++) {
              smoothed[i] += (restingLevel - smoothed[i]) * 0.2;
              const diff = Math.abs(smoothed[i] - restingLevel);
              if (diff > maxDiff) maxDiff = diff;
            }
            if (maxDiff < 0.004) {
              for (let i = 0; i < barCount; i++) smoothed[i] = restingLevel;
              renderBars(false);
              return;
            }
            renderBars(true);
          }
        }
        rafId = requestAnimationFrame(draw);
      };

      rafId = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(rafId);
    }, [
      isPlaying,
      analyserRef,
      palette.primary,
      palette.secondary,
      palette.accent,
      width,
      height,
      barCount,
      variant
    ]);

    return (
      <canvas
        ref={canvasRef}
        style={{ width, height }}
        className={`shrink-0 ${className}`}
      />
    );
  }
);
