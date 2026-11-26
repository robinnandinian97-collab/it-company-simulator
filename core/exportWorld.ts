import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { exportFiles } from './world';
import { carExport } from './exportCars';
import { residentialExport } from './exportResidential';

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
// G7: Fahrzeuggeometrie (binär, Inhaltsverzeichnis mit Prüfsumme in godot/data/cars.json)
const cars = carExport();
mkdirSync('godot/assets/models', { recursive: true });
writeFileSync('godot/assets/models/cars.bin', cars.bin);
console.log(`[Welt] godot/assets/models/cars.bin geschrieben (${(cars.bin.length / 1024 / 1024).toFixed(1)} MB)`);
// G9: Geometrie der Wohnsiedlung (binär, Inhaltsverzeichnis mit Prüfsumme in godot/data/residential_geo.json)
const res = residentialExport();
writeFileSync('godot/assets/models/residential.bin', res.bin);
console.log(`[Welt] godot/assets/models/residential.bin geschrieben (${(res.bin.length / 1024 / 1024).toFixed(1)} MB)`);
