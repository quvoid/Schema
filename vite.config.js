// Builds the React UI (ui/) into build/ui with stable file names, so the
// extension pages and the Node server can reference assets/app.js directly.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: 'ui',
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../build/ui',
    emptyOutDir: true,
    modulePreload: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1000, // one bundle on purpose: it loads from disk in the extension
    rollupOptions: {
      output: { entryFileNames: 'assets/app.js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' },
    },
  },
  server: { proxy: { '/api': 'http://127.0.0.1:4317' } },
});
