import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { hybridPlugin } from './vite.hybrid-plugin';
import { godotExportPlugin } from './vite.godot-export-plugin';
import { buildFlavor, flavorDefine } from './build-flavor';

// Build-Variante: vite (Entwicklungsserver) = dev, vite build = release – überschreibbar mit ITCS_BUILD (build-flavor.ts)
export default defineConfig(({ command }) => ({
  // Client-Modus (Spielkern): Systemaufrufe der Oberfläche umhüllen – ohne Kern reine Durchreichung
  // Entwicklungsserver: Speicher-Endpunkt für den Export der Firmen-Einrichtung nach Godot (nur DEV, G4)
  plugins: [hybridPlugin(fileURLToPath(new URL('.', import.meta.url))), godotExportPlugin(fileURLToPath(new URL('.', import.meta.url)))],
  define: flavorDefine(buildFlavor(command)),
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
}));
