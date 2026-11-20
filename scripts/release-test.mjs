// Prüft ein gebautes Windows-Release (npm run release:win) ohne Eingriff ins System:
//   1. Selbsttest des Launchers: Kern startet, liefert das Spielfenster aus, keine separate 3D-Welt; Spielfenster
//      (simuliert) meldet sich an und wird geschlossen → Kern speichert (mit Position) und beendet sich selbst.
//   2. Auto-Update gegen einen lokalen Update-Server: ältere Installation → neue Version installiert, alte Dateien weg;
//      zweiter Start „aktuell“; manipuliertes Paket (falsche Prüfsumme) wird verworfen; nicht erreichbare Quelle
//      hält nichts auf; unverschlüsselte fremde Quelle wird abgelehnt.
//   3. Installation in einen Testordner (--install --target, ohne Verknüpfungen).
//   4. Alle Programme gültig signiert (Smart App Control).
// Aufruf: npm run release:test [-- --out=ORDNER --version=X.Y.Z]
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const arg = (name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const version = arg('version') ?? pkg.version;
const out = join(resolve(arg('out') ?? join(root, 'release')), version);
const portable = join(out, 'IT-Company-Simulator');
const CON = 'IT-Company-Simulator_console.exe';
if (!existsSync(join(portable, CON))) {
  console.error(`Kein Release unter ${out} – zuerst npm run release:win`);
  process.exit(1);
}
const work = join(tmpdir(), `itcs-release-test-${process.pid}`);
mkdirSync(work, { recursive: true });
let fails = 0;
const check = (ok, text) => {
  console.log(`${ok ? 'RELEASETEST ok    ' : 'RELEASETEST FEHLER'} ${text}`);
  if (!ok) fails++;
};
// Launcher headless über den Konsolen-Wrapper (Ausgabe sichtbar); asynchron, damit der Update-Server antworten kann
const launcher = (dir, args, env = {}) =>
  new Promise((ok) => {
    const p = spawn(join(dir, CON), ['--headless', '--', ...args], { cwd: dir, env: { ...process.env, ...env } });
    let text = '';
    p.stdout.on('data', (d) => (text += d));
    p.stderr.on('data', (d) => (text += d));
    const timer = setTimeout(() => p.kill(), 400_000);
    p.on('close', (code) => {
      clearTimeout(timer);
      ok({ code, out: text });
    });
  });
const line = (text, prefix) => (text.split(/\r?\n/).find((l) => l.startsWith(prefix)) ?? '').trim();
const appVersion = (dir) => JSON.parse(readFileSync(join(dir, 'app', 'version.json'), 'utf8')).version;

// ---------------------------------------------------------------- 1. Selbsttest
console.log('\n— Selbsttest (Kern, Spielfenster, eine Anwendung) —');
{
  const data = join(work, 'daten');
  const r = await launcher(portable, ['--selftest', `--data=${data}`], { ITCS_DATA_DIR: data });
  for (const l of r.out.split(/\r?\n/)) if (l.startsWith('SELFTEST') || l.startsWith('  ')) console.log('  ' + l);
  check(r.code === 0 && r.out.includes('SELFTEST OK'), `Launcher-Selbsttest (Code ${r.code})`);
  const sizes = ['IT-Company-Simulator.exe', 'IT-Company-Simulator.pck', 'app/node/node.exe', 'app/core/server.js', 'app/ui/index.html'].map((p) => `${p.split('/').pop()} ${(statSync(join(portable, p)).size / 1048576).toFixed(1)} MB`);
  console.log('  Inhalt: ' + sizes.join(', '));
  // Eine Anwendung: außer Launcher und Node keine weiteren Programme im Release
  const exes = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.name.toLowerCase().endsWith('.exe')) exes.push(join(d, e.name).slice(portable.length + 1).replaceAll('\\', '/'));
    }
  };
  walk(portable);
  const allowed = ['IT-Company-Simulator.exe', CON, 'app/node/node.exe'];
  check(!existsSync(join(portable, 'app', 'welt')) && exes.every((e) => allowed.includes(e)), `eine Anwendung – Programme im Release: ${exes.join(', ')}`);
}

// ---------------------------------------------------------------- 2. Auto-Update
console.log('\n— Auto-Update —');
let mode = 'ok';
const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1));
  if (name === 'latest.json') {
    const feed = JSON.parse(readFileSync(join(out, 'latest.json'), 'utf8'));
    if (mode === 'manipuliert') Object.assign(feed, { version: '99.0.0', sha256: '0'.repeat(64) });
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(feed));
  }
  const file = join(out, name);
  if (!name.includes('..') && name.endsWith('.zip') && existsSync(file)) {
    res.writeHead(200, { 'content-length': statSync(file).size });
    return createReadStream(file).pipe(res);
  }
  res.writeHead(404).end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const feed = `http://127.0.0.1:${server.address().port}/latest.json`;
const inst = join(work, 'installation');
cpSync(portable, inst, { recursive: true });
writeFileSync(join(inst, 'app', 'version.json'), JSON.stringify({ version: '0.9.0' }));
writeFileSync(join(inst, 'app', 'veraltet.txt'), 'alte Datei');
const data = { ITCS_DATA_DIR: join(work, 'daten-update') };
let r = await launcher(inst, ['--check-update', `--feed=${feed}`], data);
check(line(r.out, 'UPDATE').includes(`installiert ${version}`) && appVersion(inst) === version, `0.9.0 → ${version} („${line(r.out, 'UPDATE')}“)`);
check(!existsSync(join(inst, 'app', 'veraltet.txt')) && !existsSync(join(inst, 'app.alt')) && !existsSync(join(inst, 'app.neu')), 'alte Dateien entfernt, keine Zwischenordner');
check(existsSync(join(inst, 'app', 'ui', 'index.html')) && existsSync(join(inst, 'app', 'node', 'node.exe')) && existsSync(join(inst, 'app', 'core', 'server.js')), 'neue Programmdateien vollständig');
r = await launcher(inst, ['--check-update', `--feed=${feed}`], data);
check(line(r.out, 'UPDATE').includes(`aktuell ${version}`), `erneuter Start: „${line(r.out, 'UPDATE')}“`);
mode = 'manipuliert';
r = await launcher(inst, ['--check-update', `--feed=${feed}`], data);
check(line(r.out, 'UPDATE').includes('Prüfsumme') && appVersion(inst) === version, `manipuliertes Paket verworfen („${line(r.out, 'UPDATE')}“)`);
r = await launcher(inst, ['--check-update', '--feed=http://127.0.0.1:9/latest.json'], data);
check(line(r.out, 'UPDATE').includes('weiter mit') && appVersion(inst) === version, `Quelle nicht erreichbar → Spiel startet trotzdem („${line(r.out, 'UPDATE')}“)`);
r = await launcher(inst, ['--check-update', '--feed=http://beispiel.invalid/latest.json'], data);
check(line(r.out, 'UPDATE').includes('https'), `unverschlüsselte fremde Quelle abgelehnt („${line(r.out, 'UPDATE')}“)`);
server.close();

// ---------------------------------------------------------------- 3. Installation
console.log('\n— Installation —');
{
  const target = join(work, 'programme');
  const res = await launcher(portable, ['--install', `--target=${target}`, '--quiet', '--no-shortcuts'], data);
  check(res.code === 0 && existsSync(join(target, 'IT-Company-Simulator.exe')) && existsSync(join(target, 'IT-Company-Simulator.pck')) && appVersion(target) === version && existsSync(join(target, 'update.json')), `Installation in Testordner (${line(res.out, 'INSTALLIERT') || line(res.out, 'FEHLER')})`);
}

// ---------------------------------------------------------------- 4. Signaturen
// Godot-Exportvorlagen sind unsigniert, aber unverändert offiziell – Abgleich mit der installierten Vorlage
console.log('\n— Signaturen —');
const runtime = JSON.parse(readFileSync(join(portable, 'app', 'version.json'), 'utf8')).runtime ?? '';
const tplDir = join(process.env.APPDATA ?? '', 'Godot', 'export_templates', '4.7.2.stable');
const sameFile = (a, b) => existsSync(b) && readFileSync(a).equals(readFileSync(b));
for (const exe of ['IT-Company-Simulator.exe', CON, 'app/node/node.exe']) {
  const p = join(portable, exe);
  if (!existsSync(p)) continue;
  const st = (spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${p}').Status`], { encoding: 'utf8' }).stdout ?? '').trim();
  const tpl = join(tplDir, exe.includes('console') ? 'windows_release_x86_64_console.exe' : 'windows_release_x86_64.exe');
  const official = runtime.startsWith('Exportvorlage') && !exe.includes('node') && sameFile(p, tpl);
  check(st === 'Valid' || official, `${exe}: ${official && st !== 'Valid' ? 'offizielle Godot-Exportvorlage (unsigniert, unverändert)' : st}`);
}

rmSync(work, { recursive: true, force: true });
console.log(fails === 0 ? '\nRELEASETEST OK' : `\nRELEASETEST FEHLER (${fails})`);
process.exit(fails === 0 ? 0 : 1);
