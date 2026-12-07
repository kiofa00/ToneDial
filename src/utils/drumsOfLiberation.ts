let sharedSynthCtx: AudioContext | null = null;

function getSynthContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedSynthCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedSynthCtx = new AudioCtx();
  }
  if (sharedSynthCtx.state === 'suspended') {
    sharedSynthCtx.resume().catch(() => {});
  }
  return sharedSynthCtx;
}

function triggerTaikoHit(
  ctx: AudioContext,
  master: GainNode,
  when: number,
  accent: number,
  pitchBoost = 1
) {
  // Deep body thump (pitch sweep)
  const osc = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(148 * pitchBoost, when);
  osc.frequency.exponentialRampToValueAtTime(48 * pitchBoost, when + 0.16);

  bodyGain.gain.setValueAtTime(0.0001, when);
  bodyGain.gain.linearRampToValueAtTime(0.85 * accent, when + 0.008);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.34);

  osc.connect(bodyGain);
  bodyGain.connect(master);
  osc.start(when);
  osc.stop(when + 0.36);

  // Crisp drumhead slap noise transient
  const sampleCount = Math.floor(ctx.sampleRate * 0.08);
  const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.25));
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buf;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(420 * pitchBoost, when);
  filter.Q.value = 1.4;

  const slapGain = ctx.createGain();
  slapGain.gain.setValueAtTime(0.45 * accent, when);
  slapGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.09);

  noise.connect(filter);
  filter.connect(slapGain);
  slapGain.connect(master);
  noise.start(when);
}

/**
 * Synthesizes the iconic "Drums of Liberation" heartbeat rhythm
 * (DOOM - DUT - DA - DA! x2) with a radiant silver chord swell.
 */
export function playDrumsOfLiberation(): void {
  const ctx = getSynthContext();
  if (!ctx) return;

  const master = ctx.createGain();
  master.gain.value = 0.52;
  master.connect(ctx.destination);

  const t0 = ctx.currentTime + 0.03;

  // Classic liberating heartbeat groove (~136 BPM feel)
  const hits: { offset: number; accent: number; pitch: number }[] = [
    // Phrase 1: DOOM - dut - DA - da!
    { offset: 0.0, accent: 1.0, pitch: 0.96 },
    { offset: 0.21, accent: 0.62, pitch: 1.18 },
    { offset: 0.36, accent: 0.88, pitch: 1.08 },
    { offset: 0.56, accent: 0.78, pitch: 1.24 },

    // Phrase 2: DOOM - dut - DA - DA!
    { offset: 0.88, accent: 1.05, pitch: 0.95 },
    { offset: 1.09, accent: 0.66, pitch: 1.2 },
    { offset: 1.24, accent: 0.94, pitch: 1.1 },
    { offset: 1.44, accent: 1.0, pitch: 1.28 }
  ];

  for (const h of hits) {
    triggerTaikoHit(ctx, master, t0 + h.offset, h.accent, h.pitch);
  }

  // Radiant Sun-God shimmer chord underneath
  const freqs = [293.66, 440, 587.33]; // D4 - A4 - D5 bright open fifth
  for (const freq of freqs) {
    const pad = ctx.createOscillator();
    const padGain = ctx.createGain();
    pad.type = 'triangle';
    pad.frequency.setValueAtTime(freq, t0);

    padGain.gain.setValueAtTime(0.0001, t0);
    padGain.gain.linearRampToValueAtTime(0.065, t0 + 0.35);
    padGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.1);

    pad.connect(padGain);
    padGain.connect(master);
    pad.start(t0);
    pad.stop(t0 + 2.15);
  }
}
