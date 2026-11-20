import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

/**
 * Build des Spielkerns (core/) für Node – wie der Testbuild: bündelt core/server.ts samt @/-Pfaden (Store, Systeme,
 * Daten) nach .core-dist/server.js. Aufruf: npm run core
 */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  logLevel: 'warn',
  // alles einbinden (zustand …): der Kern läuft im Release ohne node_modules
  ssr: { noExternal: true },
  build: {
    ssr: true,
    outDir: '.core-dist',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      input: { server: 'core/server.ts', 'export-world': 'core/exportWorld.ts' },
      output: { format: 'es', entryFileNames: '[name].js' },
    },
  },
});
