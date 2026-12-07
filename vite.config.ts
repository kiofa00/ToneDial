import { createRequire } from 'module';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const require = createRequire(import.meta.url);

export default defineConfig(({ command }) => {
  const plugins = [react(), tailwindcss()];
  if (command === 'serve') {
    const { toneDialWebApiPlugin } = require('./electron/webApiPlugin.js');
    plugins.push(toneDialWebApiPlugin());
  }

  return {
    base: './',
    plugins,
    server: {
      port: 5173,
      strictPort: true,
      watch: {
        ignored: ['**/portable-data/**', '**/dist/**', '**/dist-electron/**']
      }
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true
    }
  };
});
