// Baut die Entwicklerversion ITCS_DEV.exe (Entwicklerfenster + Supervisor) nach release/dev/ITCS_DEV/.
//
//   npm run build:dev                   bauen und Selbsttest (headless: starten, prüfen, beenden, Rückstände)
//   npm run build:dev -- --no-test      ohne Selbsttest
//   npm run build:dev -- --out=ORDNER   anderer Ausgabeordner (Standard release/dev)
//
// Die DEV-Version läuft immer gegen DIESEN Projektordner (Vite braucht Quelltext und node_modules) – sie ist ein
// Werkzeug für Entwickler, nicht zum Weitergeben. Ergebnis (release/dev/ITCS_DEV/):
//   ITCS_DEV.exe / ITCS_DEV_console.exe   Godot-Laufzeit (Exportvorlage bzw. Godot-Programmdatei)
//   ITCS_DEV.pck                          Entwicklerfenster (desktop/dev-launcher)
//   node\node.exe                         signierte Node-Laufzeit für Supervisor, Vite und Spielkern
//   dev.json                              Projektordner, Node, Version, Commit
//   LIESMICH-DEV.txt
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const arg = (name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const out = join(resolve(arg('out') ?? join(root, 'release', 'dev')), 'ITCS_DEV');
const NAME = 'ITCS_DEV';
const node = process.execPath;
const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const step = (t) => console.log(`\n▶ ${t}`);
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} → Code ${r.status}`);
};
const git = (...a) => (spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout ?? '').trim();

// ---------------------------------------------------------------- Godot finden (wie release-windows.mjs)
const gdDirs = [join(process.env.USERPROFILE ?? '', 'Tools', 'Godot'), join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages', 'GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe')];
const godotGui = [process.env.GODOT_EXE?.replace('_console', ''), ...gdDirs.map((d) => join(d, 'Godot_v4.7.2-stable_win64.exe'))].find((p) => p && existsSync(p));
if (!godotGui) throw new Error('Godot 4.7.2 nicht gefunden – zuerst npm run godot:setup');
const godotConsole = godotGui.replace(/\.exe$/, '_console.exe');
const godotCli = existsSync(godotConsole) ? godotConsole : godotGui;
const templates = join(process.env.APPDATA ?? '', 'Godot', 'export_templates', '4.7.2.stable');
const useTemplates = existsSync(join(templates, 'windows_release_x86_64.exe')) && arg('runtime') !== 'editor';
const runtimeGui = useTemplates ? join(templates, 'windows_release_x86_64.exe') : godotGui;
const runtimeConsole = useTemplates ? join(templates, 'windows_release_x86_64_console.exe') : godotConsole;

const commit = git('rev-parse', '--short', 'HEAD') || 'unbekannt';
const dirty = git('status', '--porcelain') ? '+geändert' : '';
const version = `${pkg.version}-dev+${commit}${dirty}`;
console.log(`IT Company Simulator ${version} (DEV) → ${out}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'node'), { recursive: true });

step('DEV-Spielkern vorab bauen (ITCS_BUILD=dev → .core-dist-dev)');
run(node, [vite, 'build', '-c', 'vite.core.config.ts'], { env: { ...process.env, ITCS_BUILD: 'dev' } });

step('Entwicklerfenster: Spielpaket exportieren (desktop/dev-launcher)');
const project = join(root, 'desktop', 'dev-launcher');
run(godotCli, ['--headless', '--path', project, '--import']);
// Skriptfehler bricht Godot beim Export nicht ab – Ausgabe prüfen, sonst hängt das Fenster später ohne Skript
const exp = spawnSync(godotCli, ['--headless', '--path', project, '--export-pack', 'DevLauncher', join(out, `${NAME}.pck`)], { cwd: root, encoding: 'utf8' });
const expOut = `${exp.stdout ?? ''}${exp.stderr ?? ''}`;
if (exp.status !== 0 || /SCRIPT ERROR|Parse Error|Failed to load script/.test(expOut)) {
  const errors = expOut.split(/\r?\n/).filter((l) => /ERROR|Error|at:/.test(l)).join('\n');
  throw new Error(`Export des Entwicklerfensters fehlgeschlagen:\n${errors}`);
}
copyFileSync(runtimeGui, join(out, `${NAME}.exe`));
if (existsSync(runtimeConsole)) copyFileSync(runtimeConsole, join(out, `${NAME}_console.exe`));
console.log(`Laufzeit: ${useTemplates ? 'Exportvorlage 4.7.2' : 'Godot 4.7.2 Programmdatei'}`);

step('Node-Laufzeit und Konfiguration');
copyFileSync(node, join(out, 'node', 'node.exe'));
writeFileSync(join(out, 'dev.json'), JSON.stringify({ flavor: 'dev', version, commit, built: new Date().toISOString(), repo: root, node: 'node/node.exe', nodeVersion: process.version }, null, 2));
writeFileSync(
  join(out, 'LIESMICH-DEV.txt'),
  [
    `IT Company Simulator ${version} – ENTWICKLERVERSION (nicht an Spieler weitergeben)`,
    '',
    'ITCS_DEV.exe öffnet das Entwicklerfenster und startet: DEV-Spielkern (bauen), Vite, Spielkern, Spielfenster.',
    `Projektordner: ${root}`,
    '',
    'Im Spiel: F10 Entwicklerkonsole + Entwickler-Menü, F9 Debug-Anzeige.',
    'Test-Spielstände: %APPDATA%\\ITCompanySimulator-DEV\\saves   (regulär: %APPDATA%\\ITCompanySimulator\\saves)',
    'Protokolle:       %APPDATA%\\ITCompanySimulator-DEV\\logs (sitzungen\\ = gesicherte Protokolle je Start)',
    '',
    'Schließen des Entwicklerfensters beendet alles (Spielfenster, Kern speichert, Vite) und sichert die Protokolle.',
    'Anleitung: BUILD_ANLEITUNG.md im Projektordner.',
  ].join('\r\n'),
);

if (!process.argv.includes('--no-test')) {
  step('Selbsttest (headless): Supervisor starten, Verbindungen prüfen, beenden, Rückstände prüfen');
  const r = spawnSync(join(out, `${NAME}_console.exe`), ['--headless', '--', '--selftest'], { cwd: out, encoding: 'utf8', timeout: 240_000 });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  for (const l of text.split(/\r?\n/)) if (l.startsWith('DEVLAUNCHER')) console.log('  ' + l);
  if (r.status !== 0 || !text.includes('DEVLAUNCHER SELFTEST OK')) throw new Error(`Selbsttest fehlgeschlagen (Code ${r.status})\n${text.slice(-3000)}`);
}

console.log(`\n✔ DEV-Version ${version} fertig: ${join(out, `${NAME}.exe`)}`);
