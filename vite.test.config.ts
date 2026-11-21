import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { readdirSync } from 'node:fs';
import { buildFlavor, flavorDefine } from './build-flavor';

/**
 * Test-Build: bündelt tests/*.test.ts (inkl. @/-Pfaden) für Node. Ausgeführt werden die Tests
 * anschließend mit dem eingebauten Test-Runner von Node (`node --test`) – ohne zusätzliche Pakete.
 * Aufruf: npm test
 */
const tests = readdirSync('tests').filter((f) => f.endsWith('.test.ts'));

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Tests prüfen den Kern beider Varianten; der Testbuild selbst nutzt die Release-Konstanten (ITCS_BUILD überschreibt)
  define: flavorDefine(buildFlavor('build')),
  logLevel: 'warn',
  build: {
    ssr: true,
    outDir: '.test-dist',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      input: Object.fromEntries(tests.map((f) => [f.replace(/\.ts$/, ''), `tests/${f}`])),
      output: { format: 'es', entryFileNames: '[name].js' },
    },
  },
});
