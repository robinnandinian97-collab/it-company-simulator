import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { hybridPlugin } from './vite.hybrid-plugin';

export default defineConfig({
  // Client-Modus (Spielkern): Systemaufrufe der Oberfläche umhüllen – ohne Kern reine Durchreichung
  plugins: [hybridPlugin(fileURLToPath(new URL('.', import.meta.url)))],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5173, open: false },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // three.js als eigene, lange cachebare Datei
        manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : undefined),
      },
    },
  },
});
