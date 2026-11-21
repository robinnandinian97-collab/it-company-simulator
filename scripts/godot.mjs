// Startet das Godot-Projekt (godot/) mit der lokal eingerichteten Godot-Version (npm run godot:setup).
// Alle Parameter werden unverändert an Godot weitergereicht, z. B.
//   npm run godot                      Spiel (Welt)
//   npm run godot:editor               Editor
//   npm run godot:worldtest            Begehbarkeitstest (headless)
//   npm run godot:bench                Leistungsmessung
// Der Spielkern sollte laufen (npm run core), sonst zeigt Godot „Kern: nicht verbunden“.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(process.env.USERPROFILE ?? '', 'Tools', 'Godot');
// alternativ per „winget install GodotEngine.GodotEngine“ installiert (je PC verschieden)
const wingetDir = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages', 'GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe');
// Konsolen-Variante bevorzugen: Ausgaben (Tests, Leistungsmessung) erscheinen im Terminal
const candidates = [
  process.env.GODOT_EXE,
  join(dir, 'Godot_v4.7.2-stable_win64_console.exe'),
  join(dir, 'Godot_v4.7.2-stable_win64.exe'),
  join(wingetDir, 'Godot_v4.7.2-stable_win64_console.exe'),
  join(wingetDir, 'Godot_v4.7.2-stable_win64.exe'),
].filter(Boolean);
const exe = candidates.find((p) => existsSync(p));
if (!exe) {
  console.error(`Godot nicht gefunden (${candidates.join(', ')}). Zuerst einrichten: npm run godot:setup`);
  process.exit(1);
}
const project = join(dirname(fileURLToPath(import.meta.url)), '..', 'godot');
const args = process.argv.slice(2);
const editor = args[0] === '--editor';
const godotArgs = editor ? ['--editor', '--path', project, ...args.slice(1)] : ['--path', project, ...args];

if (!args.includes('--worldtest')) {
  try {
    await fetch('http://127.0.0.1:47811/health', { signal: AbortSignal.timeout(1500) });
  } catch {
    console.log('Hinweis: Spielkern antwortet nicht auf Port 47811 – vorher "npm run core" starten.');
  }
}
const child = spawn(exe, godotArgs, { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 1));
