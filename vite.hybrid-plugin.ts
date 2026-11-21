import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Vite-Plugin für den Hybridbetrieb (Client-Modus der Oberfläche, ARCHITEKTUR_GODOT.md Abschnitt 3.4).
 *
 * Importiert die Oberfläche/Welt (alles außerhalb von src/systems, src/state und src/core/simulation.ts) ein
 * Systemmodul, erhält sie stattdessen ein kleines Stellvertreter-Modul. Es reicht alle Exporte unverändert durch,
 * umhüllt aber jede exportierte Funktion mit wrapExport() aus src/net/hybrid.ts. Ohne Spielkern ist die Hülle eine
 * reine Durchreichung; im Client-Modus leitet sie zustandsändernde Aufrufe an den Kern weiter.
 *
 * Der Funktionsname im Kern lautet „<Pfad unter src/systems ohne .ts>.<Export>“, z. B. „repair/devices.performRepair“
 * (gleiches Schema wie core/api.ts).
 */
const PREFIX = '\0hybrid:';

export function hybridPlugin(root: string): Plugin {
  const systemsDir = resolve(root, 'src/systems').replace(/\\/g, '/');
  const skip = /\/(audio|save|items)\//; // Klassen ohne Spielzustand (Klang, Browser-Speicher, 3D-Gegenstände)
  const internal = (importer: string) => {
    const p = importer.replace(/\\/g, '/');
    return p.startsWith(PREFIX) || p.includes('/src/systems/') || p.includes('/src/state/') || p.endsWith('/src/core/simulation.ts') || p.includes('/src/net/');
  };

  return {
    name: 'itcs-hybrid-proxy',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || internal(importer)) return null;
      if (!source.includes('systems/')) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!r || r.external) return null;
      const file = r.id.split('?')[0].replace(/\\/g, '/');
      if (!file.startsWith(systemsDir + '/') || !file.endsWith('.ts') || skip.test(file)) return null;
      return PREFIX + file;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const file = id.slice(PREFIX.length);
      const module = relative(systemsDir, file).replace(/\\/g, '/').replace(/\.ts$/, '');
      const src = readFileSync(file, 'utf8');
      const names = new Set<string>();
      for (const m of src.matchAll(/^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
      for (const m of src.matchAll(/^export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|[A-Za-z_$][\w$]*\s*=>|function)/gm)) names.add(m[1]);
      const real = JSON.stringify(file);
      const lines = [
        `import * as M from ${real};`,
        `import { wrapExport } from '/src/net/hybrid.ts';`,
        `export * from ${real};`,
        ...[...names].map((n) => `export const ${n} = wrapExport(${JSON.stringify(module)}, ${JSON.stringify(n)}, M.${n});`),
      ];
      return lines.join('\n');
    },
  };
}
