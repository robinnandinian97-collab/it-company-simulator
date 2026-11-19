import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { worldJson } from './world';

/**
 * Schreibt die Weltdaten (Gebäude + Stadt) nach shared/data/world.json und als Kopie für Godot nach
 * godot/data/world.json (Godot liest nur Dateien innerhalb seines Projektordners).
 * Aufruf: npm run world:export – ein Test prüft, dass beide Dateien aktuell sind.
 */
const text = worldJson();
for (const file of ['shared/data/world.json', 'godot/data/world.json']) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`[Welt] ${file} geschrieben (${(text.length / 1024).toFixed(0)} KB)`);
}
