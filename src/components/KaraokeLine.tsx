import React, { useEffect, useMemo, useRef } from 'react';
import { LyricLine } from '../types';
import { TimeListener } from '../hooks/useAudioPlayer';
import { getLineWords } from '../utils/karaoke';
import { withAlpha } from '../utils/text';

interface KaraokeLineProps {
  line: LyricLine;
  nextLineTime?: number;
  subscribeTime: (cb: TimeListener) => () => void;
  glowColor: string;
}

export const KaraokeLine: React.FC<KaraokeLineProps> = React.memo(
  ({ line, nextLineTime, subscribeTime, glowColor }) => {
    const words = useMemo(() => getLineWords(line, nextLineTime), [line, nextLineTime]);
    const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);

    useEffect(() => {
      const glowShadow = `0 0 20px rgba(255, 255, 255, 0.35), 0 0 10px ${withAlpha(glowColor, 0.22)}`;

      return subscribeTime(time => {
        for (let i = 0; i < words.length; i++) {
          const el = wordRefs.current[i];
          if (!el) continue;
          const w = words[i];
          const span = Math.max(0.05, w.end - w.start);
          const raw = (time - w.start) / span;
          const p = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;

          const pct = p * 110 - 4;
          el.style.setProperty('--kp', `${pct.toFixed(1)}%`);

          if (p > 0 && p < 1) {
            const lift = Math.sin(p * Math.PI) * 2.4;
            el.style.transform = `translate3d(0, ${-lift.toFixed(2)}px, 0)`;
            el.style.filter = `drop-shadow(${glowShadow})`;
          } else {
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.filter = 'none';
          }
        }
      });
    }, [words, subscribeTime, glowColor]);

    return (
      <span>
        {words.map((w, idx) => (
          <span
            key={`${idx}-${w.start}`}
            ref={el => {
              wordRefs.current[idx] = el;
            }}
            className="karaoke-word"
          >
            {w.text}
          </span>
        ))}
      </span>
    );
  }
);
