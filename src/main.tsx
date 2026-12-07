import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { MiniPlayerIsland } from './components/MiniPlayerIsland';
import { ensureMobileToneDialApi } from './mobile/mobileToneDialApi';
import { IS_CAPACITOR_NATIVE } from './mobile/toneDialNative';
import { ensureWebToneDialApi } from './webToneDialApi';
import './index.css';

ensureMobileToneDialApi();
ensureWebToneDialApi();

if (IS_CAPACITOR_NATIVE && typeof document !== 'undefined') {
  document.documentElement.classList.add('ios-native');
}

const isMiniMode =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('mini') === '1';

if (isMiniMode) {
  document.documentElement.classList.add('mini-mode');
} else if (typeof document !== 'undefined') {
  // Share GlassButton-style cursor radial spotlight across all cards and banners
  document.addEventListener(
    'pointermove',
    e => {
      const target = e.target as HTMLElement | null;
      const card = target?.closest('.glass-card, .glass-spotlight') as HTMLElement | null;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      card.style.setProperty('--my', `${e.clientY - rect.top}px`);
    },
    { passive: true }
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isMiniMode ? <MiniPlayerIsland /> : <App />}
  </React.StrictMode>
);
