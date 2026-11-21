import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { buildFlavor, flavorDefine } from './build-flavor';

/**
 * Build des Spielkerns (core/) für Node – wie der Testbuild: bündelt core/server.ts samt @/-Pfaden (Store, Systeme,
 * Daten) nach .core-dist/server.js. Aufruf: npm run core
 *
 * Variante (build-flavor.ts): Standard ist release. Mit ITCS_BUILD=dev (DEV-Launcher, npm run dev:all) entsteht ein
 * eigener Kern unter .core-dist-dev/ mit den Entwicklerfunktionen (core/devapi.ts) – der Release-Kern enthält sie nicht.
 */
const flavor = buildFlavor('build');

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: flavorDefine(flavor),
  logLevel: 'warn',
  // alles einbinden (zustand …): der Kern läuft im Release ohne node_modules
  ssr: { noExternal: true },
  build: {
    ssr: true,
    outDir: flavor === 'dev' ? '.core-dist-dev' : '.core-dist',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      input: { server: 'core/server.ts', 'export-world': 'core/exportWorld.ts' },
      output: { format: 'es', entryFileNames: '[name].js' },
    },
  },
});
