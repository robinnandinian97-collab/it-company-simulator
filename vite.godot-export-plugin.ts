import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Speicher-Endpunkt für den Export der Firmen-Einrichtung nach Godot (G4, GRAPHICS_UPGRADE.md; src/dev/exportInterior.ts).
 * Nur im Entwicklungsserver (`apply: 'serve'`), nur von 127.0.0.1/localhost und nur feste Zieldateien – kein
 * freier Pfad. Release-Builds enthalten diesen Code nicht.
 */
const TARGETS: Record<string, string> = {
  'firmengebaeude.glb': 'godot/assets/models/firmengebaeude.glb',
  'firmengebaeude.json': 'godot/data/firmengebaeude.json',
  // G9c: Keller
  'keller.glb': 'godot/assets/models/keller.glb',
  'keller.json': 'godot/data/keller.json',
  // G9e: Kundengebäude
  'kundenorte.glb': 'godot/assets/models/kundenorte.glb',
  'kundenorte.json': 'godot/data/kundenorte.json',
  // G4b: Anbau-Ausstattung
  'anbau.glb': 'godot/assets/models/anbau.glb',
  'anbau.json': 'godot/data/anbau.json',
};
const MAX_BYTES = 64 * 1024 * 1024;

export function godotExportPlugin(root: string): Plugin {
  return {
    name: 'itcs-godot-export',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__itcs/godot-export/', (req, res) => {
        const name = decodeURIComponent((req.url ?? '').replace(/^\//, '').split('?')[0]);
        const target = TARGETS[name];
        const remote = req.socket.remoteAddress ?? '';
        if (req.method !== 'POST' || !target || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) {
          res.statusCode = 403;
          res.end('nicht erlaubt');
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (d: Buffer) => {
          size += d.length;
          if (size <= MAX_BYTES) chunks.push(d);
        });
        req.on('end', () => {
          if (size > MAX_BYTES) {
            res.statusCode = 413;
            res.end('zu groß');
            return;
          }
          const file = join(root, target);
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, Buffer.concat(chunks));
          console.log(`[Godot-Export] ${target} geschrieben (${(size / 1024).toFixed(0)} KB)`);
          res.end('ok');
        });
      });
    },
  };
}
