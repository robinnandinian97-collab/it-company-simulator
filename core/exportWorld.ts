import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { exportFiles } from './world';

/**
 * Schreibt die Weltdaten nach shared/data/world.json und für Godot nach godot/data/ (Godot liest nur Dateien innerhalb
 * seines Projektordners): world.json (Gebäude + Stadt), residential.json (Wohnsiedlung), streetscape.json
 * (Straßenraum), testcases.json (Testfälle aus TypeScript für die Godot-Tests).
 * Aufruf: npm run world:export – ein Test prüft, dass alle Dateien aktuell sind.
 */
for (const [file, text] of Object.entries(exportFiles())) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`[Welt] ${file} geschrieben (${(text.length / 1024).toFixed(0)} KB)`);
}
