// Godot-Tests gegen einen echten Spielkern (GRAPHICS_UPGRADE.md, G0):
//   npm run godot:coretest [-- gpstest visittest workshoptest]
// Für jeden Test: frischer Entwicklerkern (.core-dist-dev, ITCS_BUILD=dev) mit eigenem Datenordner in %TEMP% und eigenem
// Port – der echte Spielstand in %APPDATA% wird nie berührt. Vorbereitung über die Kern-Schnittstelle: Taschenlampe im
// Spielerinventar, ein Transporter
// auf dem Firmenparkplatz und ein angenommener Außendienstauftrag (Hardware bei der Bäckerei Schmitz). Danach startet
// Godot headless mit --core-port/--core-token, am Ende werden Kern und Datenordner entfernt.
// Voraussetzung: Entwicklerkern gebaut (ITCS_BUILD=dev vite build -c vite.core.config.ts) und Godot eingerichtet.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const coreJs = join(root, '.core-dist-dev', 'server.js');
const godotDir = join(process.env.USERPROFILE ?? '', 'Tools', 'Godot');
const godot = [process.env.GODOT_EXE, join(godotDir, 'Godot_v4.7.2-stable_win64_console.exe')].find((p) => p && existsSync(p));
const TOKEN = 'coretest-token';
const tests = process.argv.slice(2).filter((a) => !a.startsWith('-'));
// --shots=ORDNER: mit Fenster statt headless, Bildschirmfotos der Tests in ORDNER (G12)
const shots = process.argv.slice(2).find((a) => a.startsWith('--shots='));
const TESTS = tests.length ? tests : ['gpstest', 'visittest', 'workshoptest', 'inventorytest', 'uicoretest', 'nexostest', 'companytest', 'servertest', 'kelleruitest', 'netlabtest', 'pcbuildtest', 'avatartest', 'officetest'];

if (!existsSync(coreJs)) {
  console.error('Entwicklerkern fehlt – zuerst bauen: ITCS_BUILD=dev node node_modules/vite/bin/vite.js build -c vite.core.config.ts');
  process.exit(1);
}
if (!godot) {
  console.error('Godot nicht gefunden – npm run godot:setup');
  process.exit(1);
}

function startCore(dir, port) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [coreJs], { env: { ...process.env, ITCS_BUILD: 'dev', ITCS_DATA_DIR: dir, ITCS_PORT: String(port), ITCS_TOKEN: TOKEN }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Kern startet nicht:\n${out}`)), 20000);
    p.stdout.on('data', (d) => {
      out += d;
      if (out.includes('Bereit auf')) {
        clearTimeout(timer);
        resolve(p);
      }
    });
    p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => reject(new Error(`Kern beendet (${code}):\n${out}`)));
  });
}

/** Kleiner Kern-Client (wie tests/core.test.ts) */
async function seed(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const waiting = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    if (m.type === 'result' && waiting.has(m.id)) waiting.get(m.id)(m);
  });
  await new Promise((r, j) => {
    ws.addEventListener('open', r);
    ws.addEventListener('error', j);
  });
  ws.send(JSON.stringify({ type: 'hello', role: 'test', protocol: 1, token: TOKEN }));
  let id = 0;
  const call = (fn, args = []) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      const t = setTimeout(() => reject(new Error(`Zeitüberschreitung: ${fn}`)), 8000);
      waiting.set(n, (m) => {
        clearTimeout(t);
        if (m.error) reject(new Error(`${fn}: ${m.error}`));
        else resolve(m.value);
      });
      ws.send(JSON.stringify({ type: 'call', id: n, fn, args }));
    });
  await new Promise((r) => setTimeout(r, 300));
  // Inventar (G3): Taschenlampe für den Schnellzugriffstest
  const invErr = await call('inventory/inventory.giveItem', ['taschenlampe', 1]);
  if (invErr) throw new Error(`Taschenlampe nicht ins Inventar: ${invErr}`);
  await call('dev/cheats.spawnVehicle', ['transporter']);
  const ticket = await call('tickets/tickets.createTicket', ['os-hardware', 'baeckerei-schmitz', true]);
  if (!ticket?.id) throw new Error('Außendienstauftrag konnte nicht angelegt werden');
  const err = await call('tickets/tickets.acceptTicket', [ticket.id]);
  if (err) throw new Error(`Auftrag nicht angenommen: ${err}`);
  // Werkzeug und Teile des Auftrags ins Lager legen und in den Transporter laden
  const vehicleId = 'veh-1';
  for (const item of [...(ticket.onsite?.tools ?? []), ...(ticket.onsite?.parts ?? [])]) {
    await call('dev/cheats.spawnItem', [item, 1]);
    const loadErr = await call('field/fieldservice.loadItem', [vehicleId, item, 1]);
    if (loadErr) throw new Error(`${item} nicht geladen: ${loadErr}`);
  }
  // Ersatzteile für jede mögliche Geräteursache (FAULTS in src/systems/repair/devices.ts) – der Defekt ist zufällig
  for (const part of ['psu-450', 'ram-ddr4-8', 'lap-ram8', 'ssd-500', 'cooler-tower', 'lap-fan', 'lap-wlan', 'prn-rollers']) {
    await call('dev/cheats.spawnItem', [part, 1]);
    const loadErr = await call('field/fieldservice.loadItem', [vehicleId, part, 1]);
    if (loadErr) console.log(`  Hinweis: ${part} nicht geladen (${loadErr})`);
  }
  ws.close();
  return ticket.id;
}

function runGodot(test, port) {
  return new Promise((resolve) => {
    const p = spawn(godot, [...(shots ? [] : ['--headless']), '--path', join(root, 'godot'), '--', `--${test}`, `--core-port=${port}`, `--core-token=${TOKEN}`, ...(shots ? [shots] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => p.kill(), 300000);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
  });
}

let failed = 0;
let port = 47920;
for (const test of TESTS) {
  port++;
  const dir = mkdtempSync(join(tmpdir(), 'itcs-coretest-'));
  let core = null;
  try {
    core = await startCore(dir, port);
    const ticketId = await seed(port);
    const { code, out } = await runGodot(test, port);
    const lines = out.split(/\r?\n/).filter((l) => /TEST (ok|OK|FEHLER)|SCRIPT ERROR/.test(l));
    const summary = lines.findLast((l) => /TEST (OK|FEHLER) \(/.test(l)) ?? `kein Ergebnis (Exit ${code})`;
    for (const l of lines.filter((x) => /FEHLER|SCRIPT ERROR/.test(x))) console.log(`  ${l.trim()}`);
    const ok = /TEST OK \(0 Fehler\)/.test(summary);
    if (!ok) failed++;
    // Fehlersuche: ITCS_DEBUG=1 zeigt zusätzlich alle Zeilen „DEBUG …“ der Godot-Ausgabe
    if (process.env.ITCS_DEBUG) console.log(out.split(/\r?\n/).filter((l) => l.includes('DEBUG') || l.includes('at: ') || l.includes('ERROR')).join('\n'));
    console.log(`${ok ? 'OK    ' : 'FEHLER'} ${test} mit Kern (Auftrag ${ticketId}): ${summary.trim()}`);
  } catch (e) {
    failed++;
    console.log(`FEHLER ${test}: ${e.message}`);
  } finally {
    core?.kill();
    await new Promise((r) => setTimeout(r, 500));
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(failed ? `${failed} Test(s) fehlgeschlagen` : 'Alle Kern-Tests bestanden');
process.exit(failed ? 1 : 0);
