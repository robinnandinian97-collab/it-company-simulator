// Windows-Release der Hybrid-Version (Phase 11): ITCS.exe für Spieler, ohne installiertes Node/Godot/Vite.
// RELEASE-Variante (ITCS_BUILD=release): ohne Entwicklerkonsole, Cheats und Dev-Funktionen im Spielkern – der Build
// bricht ab, falls Entwicklercode im Ergebnis gefunden wird. Die Entwicklerversion baut scripts/build-dev.mjs.
//
//   npm run release:win                       baut nach release/<version>/
//   npm run release:win -- --feed=URL         Update-Quelle eintragen (z. B. https://github.com/<konto>/<repo>/releases/latest/download/latest.json)
//   npm run release:win -- --out=ORDNER       anderer Ausgabeordner
//
// Eine Anwendung: Launcher → Spielkern (unsichtbar) → ein Spielfenster. Seit G12 ist das Spielfenster die Godot-Welt
// (app\welt\welt.pck, gestartet mit derselben signierten Godot-Laufzeit); die Oberfläche im Browserfenster
// (Three.js, app\ui) bleibt eine Version lang als Rückfall (ITCS.exe -- --web bzw. Datei web.txt neben ITCS.exe).
//
// Ergebnis (release/<version>/):
//   ITCS-<version>.zip   Spiel (entpacken, ITCS.exe starten) und zugleich Update-Paket
//   latest.json          Update-Feed (Version, Paket, SHA-256) – mit dem ZIP unter der Update-Quelle ablegen
//   ITCS\                entpackte, sofort startbare Fassung
//
// Nur signierte Programme: Windows (Smart App Control) blockiert unsignierte EXE-Dateien. Der Launcher ist daher ein
// Godot-Spielpaket (desktop/launcher) in der signierten Godot-Laufzeit, der Spielkern läuft im mitgelieferten Node.
// Werkzeuge ohne Download: Godot (npm run godot:setup / winget), dieses Node. Sind die Godot-Exportvorlagen
// installiert, wird deren (kleinere) Laufzeit genutzt, sonst die Godot-Programmdatei selbst.
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const arg = (name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const version = arg('version') ?? pkg.version;
const feed = arg('feed') ?? process.env.ITCS_UPDATE_FEED ?? pkg.release?.feed ?? '';
const out = join(resolve(arg('out') ?? join(root, 'release')), version);
const NAME = 'ITCS';
const portable = join(out, NAME);
const app = join(portable, 'app');
// Release-Variante erzwingen (build-flavor.ts) – auch wenn in der Shell noch ITCS_BUILD=dev gesetzt ist
const releaseEnv = { ...process.env, ITCS_BUILD: 'release' };
const node = process.execPath;
const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');

const step = (t) => console.log(`\n▶ ${t}`);
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, env: releaseEnv, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} → Code ${r.status}`);
};
const signed = (file) => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${file}').Status`], { encoding: 'utf8' });
  return (r.stdout ?? '').trim();
};

if (!/^\d+\.\d+\.\d+([-+].*)?$/.test(version)) throw new Error(`Ungültige Version: ${version}`);
if (feed && !/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(feed)) throw new Error('Update-Quelle muss https sein');

// ---------------------------------------------------------------- Godot finden
const gdDirs = [join(process.env.USERPROFILE ?? '', 'Tools', 'Godot'), join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages', 'GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe')];
const godotGui = [process.env.GODOT_EXE?.replace('_console', ''), ...gdDirs.map((d) => join(d, 'Godot_v4.7.2-stable_win64.exe'))].find((p) => p && existsSync(p));
if (!godotGui) throw new Error('Godot 4.7.2 nicht gefunden – zuerst npm run godot:setup');
const godotConsole = godotGui.replace(/\.exe$/, '_console.exe');
const godotCli = existsSync(godotConsole) ? godotConsole : godotGui;
const templates = join(process.env.APPDATA ?? '', 'Godot', 'export_templates', '4.7.2.stable');
const tplGui = join(templates, 'windows_release_x86_64.exe');
const tplConsole = join(templates, 'windows_release_x86_64_console.exe');
// Exportvorlagen sind (anders als die Godot-Programmdatei) nicht signiert, werden von Smart App Control aber über ihre
// Reputation zugelassen (geprüft). --runtime=editor erzwingt die signierte Godot-Programmdatei.
const useTemplates = existsSync(tplGui) && arg('runtime') !== 'editor';
const runtimeGui = useTemplates ? tplGui : godotGui;
const runtimeConsole = useTemplates ? tplConsole : godotConsole;
const runtime = useTemplates ? 'Exportvorlage 4.7.2 (release)' : 'Godot 4.7.2 Programmdatei (keine Exportvorlagen installiert)';

console.log(`IT Company Simulator ${version} → ${out}`);
console.log(`Update-Quelle: ${feed || '(keine – Spieler erhalten keine automatischen Updates)'}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(app, { recursive: true });

// ---------------------------------------------------------------- 1. Prüfen und bauen
step('Typprüfung');
run(node, [tsc, '--noEmit']);
run(node, [tsc, '--noEmit', '-p', 'tsconfig.node.json']);
step('Spielkern bauen (gebündelt, ohne node_modules lauffähig)');
run(node, [vite, 'build', '-c', 'vite.core.config.ts']);
// server.js + gemeinsame Teile (assets/…); export-world.js wird im Spiel nicht gebraucht
cpSync(join(root, '.core-dist'), join(app, 'core'), { recursive: true, filter: (src) => !src.endsWith('export-world.js') });
writeFileSync(join(app, 'core', 'package.json'), JSON.stringify({ type: 'module' }));
step('Oberfläche bauen');
run(node, [vite, 'build', '--outDir', join(app, 'ui'), '--emptyOutDir', '--logLevel', 'warn']);

// ---------------------------------------------------------------- 1b. Sperre: kein Entwicklercode im Release
step('Prüfung: keine Entwicklerkonsole, keine Cheats, keine Dev-Funktionen');
const DEV_MARKERS = ['ITCS-DEVTOOLS', 'dev/cheats', 'ENTWICKLERKERN', 'dev-godmode', 'Entwicklerkonsole', 'installDevTools'];
const scan = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? scan(join(dir, e.name)) : /\.(js|mjs|html|json)$/.test(e.name) ? [join(dir, e.name)] : []));
const leaks = [];
for (const file of scan(app)) {
  const text = readFileSync(file, 'utf8');
  for (const m of DEV_MARKERS) if (text.includes(m)) leaks.push(`${file.slice(portable.length + 1)}: „${m}“`);
}
if (leaks.length) throw new Error(`Entwicklercode im Release gefunden – Build abgebrochen:\n  ${leaks.join('\n  ')}`);
console.log(`  ok – ${scan(app).length} Dateien geprüft, keine Kennungen von Entwicklercode (${DEV_MARKERS.join(', ')})`);

// ---------------------------------------------------------------- 2. Launcher (Godot-Spielpaket)
// Der Launcher prüft Updates, startet den Kern und das Spielfenster (G12: die Godot-Welt, siehe 2b).
step('Launcher: Spielpaket exportieren');
const launcherProject = join(root, 'desktop', 'launcher');
run(godotCli, ['--headless', '--path', launcherProject, '--import']);
run(godotCli, ['--headless', '--path', launcherProject, '--export-pack', 'Launcher', join(portable, `${NAME}.pck`)]);
copyFileSync(runtimeGui, join(portable, `${NAME}.exe`));
if (existsSync(runtimeConsole)) copyFileSync(runtimeConsole, join(portable, `${NAME}_console.exe`));
console.log(`Laufzeit: ${runtime}`);

// ---------------------------------------------------------------- 2b. Godot-Welt (G12: das Spielfenster)
step('Godot-Welt: Spielpaket exportieren');
const worldProject = join(root, 'godot');
mkdirSync(join(app, 'welt'), { recursive: true });
run(godotCli, ['--headless', '--path', worldProject, '--import']);
run(godotCli, ['--headless', '--path', worldProject, '--export-pack', 'Windows Desktop', join(app, 'welt', 'welt.pck')]);
if (!existsSync(join(app, 'welt', 'welt.pck'))) throw new Error('Godot-Welt wurde nicht exportiert');
console.log(`  welt.pck: ${(statSync(join(app, 'welt', 'welt.pck')).size / 1048576).toFixed(1)} MB`);

// ---------------------------------------------------------------- 3. Node-Laufzeit, Version, Hinweise
step('Node-Laufzeit für den Spielkern');
mkdirSync(join(app, 'node'), { recursive: true });
copyFileSync(node, join(app, 'node', 'node.exe'));
const commit = (spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout ?? '').trim();
writeFileSync(join(app, 'version.json'), JSON.stringify({ version, flavor: 'release', commit, built: new Date().toISOString(), node: process.version, godot: '4.7.2', runtime }, null, 2));
writeFileSync(join(portable, 'update.json'), JSON.stringify({ feed }, null, 2));
writeFileSync(
  join(app, 'LIZENZEN.txt'),
  [
    'IT Company Simulator – mitgelieferte Software',
    '',
    'Godot Engine 4.7.2 (ITCS.exe, Launcher und Spielwelt) – MIT-Lizenz,',
    '  Copyright (c) 2014-present Godot Engine contributors, (c) 2007-2014 Juan Linietsky, Ariel Manzur.',
    '  https://godotengine.org/license',
    `Node.js ${process.version} (app\\node\\node.exe) – MIT-Lizenz, Copyright Node.js contributors. https://nodejs.org/en/about/license`,
    'three.js, zustand – MIT-Lizenz (in Oberfläche/Spielkern gebündelt).',
    '',
    'Grafik-Assets (alle gemeinfrei, CC0 1.0 – https://creativecommons.org/publicdomain/zero/1.0/):',
    '  assets/characters/mannequin.glb – Quaternius, „Universal Animation Library“ (Mannequin mit 46 Animationen),',
    '    https://quaternius.com – CC0 (Lizenztext: assets/characters/LICENSE-Quaternius-UAL.txt).',
    '    Im Spiel umgeformt (Proportionen, Glättung, Kleidungsregionen).',
    '  assets/textures/asphalt_02_{diff,nor_gl,rough}_1k.jpg – Poly Haven, „Asphalt 02“ (Rob Tuytel),',
    '    https://polyhaven.com/a/asphalt_02 – CC0.',
    '  assets/textures/concrete_pavers_{diff,nor_gl,rough}_1k.jpg – Poly Haven, „Concrete Pavers“ (Amal Kumar),',
    '    https://polyhaven.com/a/concrete_pavers – CC0 (Lizenztext: assets/textures/LICENSE-PolyHaven.txt).',
    '  Spielwelt (app\\welt\\welt.pck): Texturen von Poly Haven (CC0), Aufstellung in',
    '    godot/assets/textures/LIZENZEN.txt des Quellcodes.',
    '  Fahrzeuge, Köpfe, Gesichter, Kleidung und Stadt: eigene, im Code erzeugte Modelle (keine echten Marken).',
    '',
    'Die MIT-Lizenz erlaubt Nutzung, Kopie und Weitergabe, sofern dieser Hinweis erhalten bleibt.',
  ].join('\r\n'),
);
writeFileSync(
  join(portable, 'LIESMICH.txt'),
  [
    `IT Company Simulator ${version}`,
    '',
    'Starten: ITCS.exe doppelklicken. Beim ersten Start fragt das Spiel, ob es installiert werden soll',
    '(Startmenü und Desktop) oder ohne Installation aus diesem Ordner läuft.',
    '',
    'Das Spiel läuft in einem einzigen Fenster: Büro, Stadt, Fahrzeuge, Firmenmenü, NexOS … Beim Schließen des Fensters',
    'wird gespeichert (auch die Position in der Welt) und alles beendet.',
    'Grafik: beim ersten Start passend zur Grafikkarte voreingestellt; ändern mit F10 oder im Pausemenü.',
    'Rückfall: Wer die bisherige Darstellung im Browserfenster braucht, legt neben ITCS.exe eine leere Datei web.txt an.',
    '',
    'Spielstände: %APPDATA%\\ITCompanySimulator\\saves (bleiben bei Updates und Deinstallation erhalten).',
    'Protokolle:  %APPDATA%\\ITCompanySimulator\\logs',
    'Updates werden beim Start automatisch geprüft und installiert.',
    '',
    'Voraussetzungen: Windows 10/11 (64 Bit), Grafikkarte mit Vulkan oder Direct3D 12 (Rückfall: Microsoft Edge mit WebGL 2).',
  ].join('\r\n'),
);

// ---------------------------------------------------------------- 4. Signaturen prüfen (Smart App Control)
step('Signaturen der Programme');
for (const exe of [`${NAME}.exe`, `${NAME}_console.exe`, 'app/node/node.exe']) {
  const p = join(portable, exe);
  if (!existsSync(p)) continue;
  const st = signed(p);
  console.log(`  ${exe}: ${st}`);
  if (st !== 'Valid' && !(useTemplates && exe.startsWith(NAME))) console.warn(`  ⚠ ${exe} ist nicht gültig signiert – Windows (Smart App Control) kann den Start blockieren.`);
}

// ---------------------------------------------------------------- 5. ZIP (Spiel + Update-Paket) und Feed
step('ZIP und latest.json');
const zipName = `${NAME}-${version}.zip`;
const zip = join(out, zipName);
// tar.exe (in Windows enthalten) schreibt ZIP mit „/“ als Trenner
const entries = ['app', `${NAME}.exe`, `${NAME}_console.exe`, `${NAME}.pck`, 'update.json', 'LIESMICH.txt'].filter((e) => existsSync(join(portable, e)));
run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', portable, ...entries]);
const sha256 = await new Promise((ok, fail) => {
  const h = createHash('sha256');
  createReadStream(zip).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', fail);
});
const size = statSync(zip).size;
writeFileSync(join(out, 'latest.json'), JSON.stringify({ version, url: zipName, sha256, size, released: new Date().toISOString() }, null, 2));

const mb = (p) => (statSync(p).size / 1048576).toFixed(1) + ' MB';
console.log(`\n✔ Release ${version} fertig (${out})`);
console.log(`  Spielen ohne Installation: ${join(portable, `${NAME}.exe`)}`);
console.log(`  Spiel/Update-Paket: ${zip} (${mb(zip)}), SHA-256 ${sha256}`);
console.log(`  Update-Feed:        ${join(out, 'latest.json')} – zusammen mit dem ZIP unter der Update-Quelle ablegen`);
console.log('  Prüfen:             npm run release:test');
