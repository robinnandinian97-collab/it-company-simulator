// DEV-SUPERVISOR – lokaler Entwicklungsserver der Entwicklerversion (ITCS_DEV.exe).
//
// Startet und überwacht alle Prozesse der Entwicklungsumgebung, schreibt Protokolle und räumt beim Beenden auf:
//   1. DEV-Spielkern bauen (ITCS_BUILD=dev → .core-dist-dev)
//   2. Vite-Entwicklungsserver (Oberfläche mit Hot Reload, ITCS_BUILD=dev)
//   3. Spielkern = lokale Schnittstelle (WebSocket/HTTP, nur 127.0.0.1, Sitzungs-Token, Entwicklerfunktionen frei)
//   4. Verbindungen prüfen (Kern-Gesundheit, Anmeldung per WebSocket, Entwicklerfunktion, Vite liefert DEV-Code)
//   5. Spielfenster (Edge-App-Fenster mit eigenem DEV-Profil) und optional die Godot-Welt (godot/)
// Status und Steuerung über eine kleine HTTP-Schnittstelle (nur 127.0.0.1, Schlüssel) – das Entwicklerfenster
// (desktop/dev-launcher, ITCS_DEV.exe) zeigt sie an.
//
// Aufruf:
//   npm run dev:all                         alles starten (Konsole; Strg+C beendet sauber)
//   npm run dev:test                        Selbsttest: starten, prüfen, beenden, Rückstände prüfen (Code 0/1)
//   node scripts/dev-supervisor.mjs [--parent-pid=N] [--status-port=N] [--key=K] [--vite-port=N] [--no-window]
//                                   [--godot-world] [--web] [--skip-core-build] [--selftest] [--data=DIR]
//   G12: Standard-Spielfenster ist die Godot-Welt; --web öffnet stattdessen das Browserfenster (Three.js).
//
// Beenden (Entwicklerfenster geschlossen, POST /action/shutdown, Strg+C oder Elternprozess weg):
//   Spielfenster schließen → Kern speichert und beendet sich → Godot-Welt und Vite (samt Unterprozessen) beenden →
//   Rückstände prüfen → Protokolle nach logs/sitzungen/<Zeit>/ sichern. Es bleibt kein Hintergrundprozess zurück.
//
// Daten (getrennt von den regulären Spielständen): %APPDATA%\ITCompanySimulator-DEV
//   saves\        Test-Spielstände (vom DEV-Kern geschrieben)      exports\   exportierte Test-Spielstände
//   logs\         supervisor.log, vite.log, kern.log, ui.log, godot.log; sitzungen\<Zeit>\ = gesicherte Protokolle
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- Parameter
const argv = process.argv.slice(2);
const arg = (name, fallback = '') => argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const flag = (name) => argv.includes(`--${name}`);
const repo = resolve(arg('repo', join(dirname(fileURLToPath(import.meta.url)), '..')));
const node = process.execPath;
const selftest = flag('selftest');
const parentPid = Number(arg('parent-pid', '0')) || 0;
const key = arg('key', '') || randomBytes(12).toString('hex');
const wantWindow = !flag('no-window') && !selftest;
const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
const VERSION = `${pkg.version}-dev`;

const APPDATA = process.env.APPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Roaming');
const LOCALAPPDATA = process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Local');
// Selbsttest: eigener, temporärer Datenordner – echte Test-Spielstände bleiben unberührt
const dataDir = resolve(arg('data', selftest ? join(tmpdir(), `itcs-devtest-${process.pid}`) : process.env.ITCS_DEV_DATA_DIR ?? join(APPDATA, 'ITCompanySimulator-DEV')));
const releaseDataDir = join(APPDATA, 'ITCompanySimulator');
const logsDir = join(dataDir, 'logs');
const sessionFile = join(dataDir, 'dev-session.json');
const edgeProfile = join(LOCALAPPDATA, 'ITCompanySimulator-DEV', 'oberflaeche');
mkdirSync(logsDir, { recursive: true });
mkdirSync(join(dataDir, 'saves'), { recursive: true });

// ---------------------------------------------------------------- Protokoll
const LOG = { supervisor: join(logsDir, 'supervisor.log'), vite: join(logsDir, 'vite.log'), core: join(logsDir, 'kern.log'), ui: join(logsDir, 'ui.log'), godot: join(logsDir, 'godot.log') };
// neue Sitzung = neue Dateien (die alten liegen gesichert unter logs/sitzungen/)
for (const f of Object.values(LOG)) if (existsSync(f)) rmSync(f, { force: true });
const recent = [];
const hasConsole = !!process.stdout.isTTY || selftest || flag('console');
process.stdout.on('error', () => {});
process.stderr.on('error', () => {});
function log(text, level = ' ') {
  const line = `${new Date().toISOString()} ${level} ${text}`;
  try {
    appendFileSync(LOG.supervisor, line + '\n');
  } catch {
    /* Protokoll optional */
  }
  recent.push(line.slice(11, 19) + ' ' + (level === ' ' ? '' : level + ' ') + text);
  if (recent.length > 60) recent.shift();
  if (hasConsole) (level === 'E' ? console.error : console.log)(`[DEV] ${text}`);
}
const appendLog = (file, chunk) => {
  try {
    appendFileSync(file, chunk);
  } catch {
    /* optional */
  }
};
const tail = (file, n = 12) => {
  try {
    return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-n).join('\n');
  } catch {
    return '';
  }
};

// ---------------------------------------------------------------- Hilfen
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
/** Bildname eines Prozesses (PIDs werden wiederverwendet – nur eigene Programme beenden) */
const imageName = (pid) => {
  const r = spawnSync('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
  const m = /^"([^"]+)"/.exec((r.stdout ?? '').trim());
  return m ? m[1].toLowerCase() : '';
};
/** Prozess samt Unterprozessen beenden (Vite → esbuild, Edge → Renderer) */
const killTree = (pid) => {
  if (!alive(pid)) return;
  spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
};
const freePort = (preferred) =>
  new Promise((ok) => {
    const s = createNetServer();
    s.once('error', () => {
      const s2 = createNetServer();
      s2.listen(0, '127.0.0.1', () => {
        const p = s2.address().port;
        s2.close(() => ok(p));
      });
    });
    s.listen(preferred, '127.0.0.1', () => s.close(() => ok(preferred)));
  });
const http = async (url, opts = {}, ms = 2000) => {
  try {
    const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* kein JSON */
    }
    return { ok: r.ok, status: r.status, text, json };
  } catch (e) {
    return { ok: false, status: 0, text: '', json: null, error: e.cause?.code ?? e.name ?? String(e) };
  }
};
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

// ---------------------------------------------------------------- Dienste
/** state: aus | startet | läuft | fehler | abgestürzt | beendet */
const services = {
  vite: { name: 'Vite (Oberfläche)', state: 'aus', pid: 0, port: 0, url: '', message: '', restarts: 0, log: LOG.vite },
  core: { name: 'Spielkern (lokale Schnittstelle)', state: 'aus', pid: 0, port: 0, url: '', message: '', restarts: 0, log: LOG.core, token: '', clients: 0, uiClients: 0, flavor: '' },
  ui: { name: 'Spielfenster', state: 'aus', pid: 0, message: '', log: LOG.ui },
  godot: { name: 'Godot-Welt (optional)', state: 'aus', pid: 0, message: '', log: LOG.godot },
};
const checks = [];
const setCheck = (id, ok, text) => {
  const c = checks.find((x) => x.id === id);
  if (c) Object.assign(c, { ok, text, at: Date.now() });
  else checks.push({ id, ok, text, at: Date.now() });
  log(`Prüfung ${ok ? 'ok    ' : 'FEHLER'} ${text}`, ok ? ' ' : 'W');
};
let phase = 'startet';
let stopping = false;
/** Prozesse, die absichtlich beendet werden (kein „abgestürzt“) */
const expectedExit = new Set();

function saveSession() {
  // Beim Beenden nicht mehr schreiben: späte Exit-Ereignisse würden die gelöschte Sitzungsdatei wieder anlegen
  // (bricht der Supervisor mitten im Beenden ab, bleibt die alte Datei mit allen PIDs fürs Aufräumen erhalten)
  if (stopping) return;
  const s = { supervisorPid: process.pid, statusPort, key, started, pids: { vite: services.vite.pid, core: services.core.pid, ui: services.ui.pid, godot: services.godot.pid }, corePort: services.core.port, edgeProfile };
  try {
    writeFileSync(sessionFile, JSON.stringify(s, null, 2));
  } catch {
    /* optional */
  }
}

/** Kindprozess starten; Ausgaben ins Protokoll, Absturz verständlich melden */
function startChild(id, cmd, args, env, label) {
  const svc = services[id];
  const p = spawn(cmd, args, { cwd: repo, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  svc.pid = p.pid ?? 0;
  svc.state = 'startet';
  svc.message = '';
  p.stdout.on('data', (d) => appendLog(svc.log, d));
  p.stderr.on('data', (d) => appendLog(svc.log, d));
  p.on('error', (e) => {
    svc.state = 'fehler';
    svc.message = `${label} konnte nicht gestartet werden: ${e.message}`;
    log(svc.message, 'E');
  });
  p.on('exit', (code, signal) => {
    if (svc.pid !== p.pid) return; // bereits ersetzt (Neustart)
    const planned = expectedExit.has(p.pid) || stopping;
    expectedExit.delete(p.pid);
    svc.pid = 0;
    if (planned) {
      svc.state = 'beendet';
      log(`${label} beendet`);
    } else {
      svc.state = 'abgestürzt';
      const last = tail(svc.log, 8);
      svc.message = `${label} wurde unerwartet beendet (Code ${code ?? signal}). ${hint(id, last)}\nLetzte Meldungen:\n${last || '(keine)'}\nProtokoll: ${svc.log}`;
      log(`${label} ABGESTÜRZT (Code ${code ?? signal}) – Protokoll ${svc.log}`, 'E');
    }
    saveSession();
  });
  saveSession();
  return p;
}

/** Verständlicher Hinweis zur Absturzursache */
function hint(id, text) {
  if (/EADDRINUSE|Port .* belegt|already in use/i.test(text)) return 'Ursache: Der Port ist belegt – läuft noch eine andere Sitzung? „Neu starten“ wählt einen freien Port.';
  if (/Cannot find module|ERR_MODULE_NOT_FOUND/i.test(text)) return 'Ursache: Dateien fehlen – im Projektordner „npm install“ ausführen bzw. den DEV-Kern neu bauen.';
  if (/SyntaxError|TypeError|ReferenceError/.test(text)) return 'Ursache: Programmfehler im Code – Details unten bzw. im Protokoll; nach der Korrektur „Neu starten“.';
  if (id === 'core' && /beschädigt|JSON/i.test(text)) return 'Ursache: Der Test-Spielstand ist beschädigt – im Ordner saves die Sicherung (.bak1) verwenden.';
  return 'Mit „Neu starten“ erneut versuchen; Details im Protokoll.';
}

// ---------------------------------------------------------------- Aufräumen einer vorherigen Sitzung
async function cleanupPrevious() {
  let prev = null;
  try {
    prev = JSON.parse(readFileSync(sessionFile, 'utf8'));
  } catch {
    return;
  }
  if (prev.supervisorPid && prev.supervisorPid !== process.pid && alive(prev.supervisorPid) && prev.statusPort) {
    log(`Vorherige DEV-Sitzung (PID ${prev.supervisorPid}) läuft noch – wird beendet`, 'W');
    await http(`http://127.0.0.1:${prev.statusPort}/action/shutdown?key=${prev.key}`, { method: 'POST' }, 3000);
    for (let i = 0; i < 60 && alive(prev.supervisorPid); i++) await sleep(250);
  }
  const allowed = { vite: ['node.exe'], core: ['node.exe'], ui: ['msedge.exe'], godot: [] };
  for (const [id, pid] of Object.entries(prev.pids ?? {})) {
    if (!pid || !alive(pid)) continue;
    const img = imageName(pid);
    if (allowed[id]?.includes(img) || (id === 'godot' && img.startsWith('godot'))) {
      log(`Verwaister Prozess der letzten Sitzung beendet: ${id} (PID ${pid}, ${img})`, 'W');
      killTree(pid);
    }
  }
  killEdgeProfile();
}

/** Alle Edge-Prozesse des DEV-Spielfenster-Profils beenden (nur dieses Profil – der normale Browser bleibt) */
function killEdgeProfile() {
  if (selftest) return 0; // Selbsttest öffnet kein Fenster – ein echtes DEV-Spielfenster bleibt offen
  const ps = `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*ITCompanySimulator-DEV*oberflaeche*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
  return (r.stdout ?? '').split(/\r?\n/).filter((l) => /^\d+$/.test(l.trim())).length;
}

// ---------------------------------------------------------------- Bauen und Starten
async function buildCore() {
  if (flag('skip-core-build') && existsSync(join(repo, '.core-dist-dev', 'server.js'))) return true;
  log('DEV-Spielkern wird gebaut (ITCS_BUILD=dev) …');
  phase = 'baut Spielkern';
  const r = spawnSync(node, [join(repo, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '-c', 'vite.core.config.ts'], { cwd: repo, env: { ...process.env, ITCS_BUILD: 'dev' }, encoding: 'utf8', windowsHide: true });
  appendLog(LOG.core, `--- Build ${new Date().toISOString()} ---\n${r.stdout ?? ''}${r.stderr ?? ''}\n`);
  if (r.status !== 0) {
    services.core.state = 'fehler';
    services.core.message = `Der DEV-Spielkern konnte nicht gebaut werden (Code ${r.status}). Programmfehler im Code?\n${(r.stderr || r.stdout || '').trim().split(/\r?\n/).slice(-10).join('\n')}`;
    log(services.core.message, 'E');
    return false;
  }
  log('DEV-Spielkern gebaut (.core-dist-dev)');
  return true;
}

async function startVite() {
  const svc = services.vite;
  const vite = join(repo, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(vite)) {
    svc.state = 'fehler';
    svc.message = 'Vite fehlt (node_modules). Im Projektordner einmal „npm install“ ausführen.';
    log(svc.message, 'E');
    return false;
  }
  svc.port = await freePort(Number(arg('vite-port', '5173')));
  log(`Vite wird gestartet (Port ${svc.port}) …`);
  appendLog(LOG.vite, `--- Start ${new Date().toISOString()} ---\n`);
  startChild('vite', node, [vite, '--port', String(svc.port), '--strictPort', '--host', '127.0.0.1'], { ITCS_BUILD: 'dev', FORCE_COLOR: '0', NO_COLOR: '1' }, 'Vite');
  svc.url = `http://127.0.0.1:${svc.port}`;
  for (let i = 0; i < 240 && svc.pid; i++) {
    const r = await http(`${svc.url}/`, {}, 1500);
    if (r.ok && r.text.includes('/src/main.ts')) {
      svc.state = 'läuft';
      log(`Vite bereit: ${svc.url}`);
      return true;
    }
    await sleep(250);
  }
  if (svc.state !== 'abgestürzt') {
    svc.state = 'fehler';
    svc.message = `Vite antwortet nicht auf ${svc.url} (60 s). Protokoll: ${LOG.vite}\n${tail(LOG.vite, 8)}`;
    log(svc.message, 'E');
  }
  return false;
}

async function startCore() {
  const svc = services.core;
  svc.port = await freePort(47821);
  svc.token = randomBytes(16).toString('hex');
  svc.url = `http://127.0.0.1:${svc.port}`;
  const server = join(repo, '.core-dist-dev', 'server.js');
  log(`Spielkern wird gestartet (Port ${svc.port}, Daten ${dataDir}) …`);
  startChild('core', node, [server], { ITCS_BUILD: 'dev', ITCS_PORT: String(svc.port), ITCS_TOKEN: svc.token, ITCS_DATA_DIR: dataDir, ITCS_LOG_FILE: LOG.core }, 'Spielkern');
  for (let i = 0; i < 120 && svc.pid; i++) {
    const r = await http(`${svc.url}/health`, {}, 1000);
    if (r.ok && r.json?.ok) {
      svc.flavor = r.json.flavor;
      svc.state = 'läuft';
      log(`Spielkern bereit: ws://127.0.0.1:${svc.port}/ws (Variante ${svc.flavor})`);
      return true;
    }
    await sleep(250);
  }
  if (svc.state !== 'abgestürzt') {
    svc.state = 'fehler';
    svc.message = `Der Spielkern antwortet nicht (30 s). Protokoll: ${LOG.core}\n${tail(LOG.core, 8)}`;
    log(svc.message, 'E');
  }
  return false;
}

/** WebSocket-Anmeldung wie das Spielfenster; optional ein Aufruf. Rückgabe {ok, welcome?, result?, error?} */
function wsSession(role, call = null, pose = null) {
  const svc = services.core;
  return new Promise((done) => {
    let ws;
    const timer = setTimeout(() => finish({ ok: false, error: 'Zeitüberschreitung' }), 6000);
    const finish = (r) => {
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        /* egal */
      }
      done(r);
    };
    try {
      ws = new WebSocket(`ws://127.0.0.1:${svc.port}/ws`);
    } catch (e) {
      return finish({ ok: false, error: String(e) });
    }
    let welcome = null;
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'hello', role, protocol: 1, token: svc.token })));
    ws.addEventListener('error', () => finish({ ok: false, error: 'Verbindungsfehler' }));
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data));
      if (m.type === 'error') return finish({ ok: false, error: m.error });
      if (m.type === 'welcome') {
        welcome = m;
        if (pose) ws.send(JSON.stringify({ type: 'pose', world: 'web', ...pose }));
        if (call) ws.send(JSON.stringify({ type: 'call', id: 1, fn: call.fn, args: call.args ?? [] }));
        else finish({ ok: true, welcome });
      }
      if (m.type === 'result' && m.id === 1) finish({ ok: m.ok, welcome, result: m.value, error: m.error });
    });
  });
}

async function verify() {
  phase = 'prüft Verbindungen';
  const core = services.core;
  const h = await http(`${core.url}/health`);
  setCheck('core-health', !!h.json?.ok, `Spielkern erreichbar (HTTP ${h.status || h.error})`);
  setCheck('core-flavor', h.json?.flavor === 'dev', `Spielkern ist der Entwicklerkern (Variante ${h.json?.flavor ?? '?'})`);
  const login = await wsSession('test');
  setCheck('core-ws', login.ok, `Anmeldung per WebSocket mit Sitzungs-Token (${login.ok ? `Tag ${login.welcome.state.time.day}, ${login.welcome.state.company.money} €` : login.error})`);
  const bad = await new Promise((done) => {
    const ws = new WebSocket(`ws://127.0.0.1:${core.port}/ws`);
    const t = setTimeout(() => done(false), 4000);
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'hello', role: 'test', protocol: 1, token: 'falsch' })));
    ws.addEventListener('message', (e) => {
      clearTimeout(t);
      done(JSON.parse(String(e.data)).type === 'error');
      ws.close();
    });
    ws.addEventListener('error', () => (clearTimeout(t), done(true)));
  });
  setCheck('core-auth', bad, 'Falsches Token wird abgewiesen');
  const dev = await wsSession('test', { fn: 'dev/cheats.itemIds' });
  setCheck('core-dev', dev.ok && Array.isArray(dev.result), `Entwicklerfunktionen im Kern freigegeben (${dev.ok ? `${dev.result.length} Gegenstände` : dev.error})`);
  const vite = services.vite;
  const page = await http(`${vite.url}/`);
  setCheck('vite-page', page.ok && page.text.includes('/src/main.ts'), `Vite liefert die Oberfläche (HTTP ${page.status || page.error})`);
  const devMod = await http(`${vite.url}/src/dev/DevTools.ts`, {}, 15000);
  setCheck('vite-dev', devMod.ok && devMod.text.includes('ITCS-DEVTOOLS'), 'Vite liefert die Entwicklerkonsole (DEV-Variante)');
  return checks.every((c) => c.ok);
}

function gameUrl() {
  const v = services.vite;
  const c = services.core;
  return `http://127.0.0.1:${v.port}/?core=${c.port}#token=${c.token}&devlog=${statusPort}&devkey=${key}`;
}

function edgePath() {
  for (const base of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, LOCALAPPDATA]) {
    const p = base && join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    if (p && existsSync(p)) return p;
  }
  return '';
}

function openWindow() {
  const svc = services.ui;
  if (services.vite.state !== 'läuft' || services.core.state !== 'läuft') {
    svc.message = 'Vite und Spielkern müssen laufen.';
    return false;
  }
  if (svc.pid && alive(svc.pid)) return true;
  const edge = edgePath();
  if (!edge) {
    svc.state = 'fehler';
    svc.message = `Microsoft Edge nicht gefunden – Spiel im Browser öffnen: ${gameUrl()}`;
    log(svc.message, 'W');
    return false;
  }
  mkdirSync(edgeProfile, { recursive: true });
  log('Spielfenster wird geöffnet (Edge-App-Fenster, DEV-Profil) …');
  const p = spawn(edge, [`--app=${gameUrl()}`, `--user-data-dir=${edgeProfile}`, '--no-first-run', '--no-default-browser-check', '--window-size=1500,920', '--auto-open-devtools-for-tabs=false'], { stdio: 'ignore', windowsHide: false });
  svc.pid = p.pid ?? 0;
  svc.state = 'startet';
  svc.message = '';
  p.on('exit', () => {
    if (svc.pid === p.pid) svc.pid = 0;
  });
  saveSession();
  return true;
}

function godotExe() {
  const dirs = [join(process.env.USERPROFILE ?? '', 'Tools', 'Godot'), join(LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages', 'GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe')];
  return [process.env.GODOT_EXE, ...dirs.map((d) => join(d, 'Godot_v4.7.2-stable_win64.exe'))].find((p) => p && existsSync(p)) ?? '';
}

function startGodotWorld() {
  const svc = services.godot;
  if (svc.pid && alive(svc.pid)) return true;
  const exe = godotExe();
  if (!exe) {
    svc.state = 'fehler';
    svc.message = 'Godot 4.7.2 nicht gefunden (npm run godot:setup oder GODOT_EXE setzen).';
    log(svc.message, 'W');
    return false;
  }
  log('Godot-Welt wird gestartet (godot/, als zusätzlicher Client des Kerns) …');
  appendLog(LOG.godot, `--- Start ${new Date().toISOString()} ---\n`);
  startChild('godot', exe, ['--path', join(repo, 'godot'), '--', `--core-port=${services.core.port}`, `--core-token=${services.core.token}`], {}, 'Godot-Welt');
  services.godot.state = 'läuft';
  return true;
}

// ---------------------------------------------------------------- Überwachung
async function monitor() {
  while (!stopping) {
    if (parentPid && !alive(parentPid)) {
      log('Entwicklerfenster (Elternprozess) ist nicht mehr da – alles wird beendet', 'W');
      void shutdown('Elternprozess beendet');
      return;
    }
    const core = services.core;
    if (core.pid && core.state !== 'startet') {
      const h = await http(`${core.url}/health`, {}, 1500);
      if (h.ok && h.json) {
        if (core.state !== 'läuft') log('Spielkern antwortet wieder');
        core.state = 'läuft';
        core.clients = h.json.clients;
        core.uiClients = h.json.ui_clients;
      } else if (core.state === 'läuft') {
        core.state = 'fehler';
        core.message = `Der Spielkern antwortet nicht (${h.error ?? h.status}). Läuft er noch? Protokoll: ${LOG.core}`;
        log(core.message, 'E');
      }
    }
    const vite = services.vite;
    if (vite.pid && vite.state === 'läuft') {
      const r = await http(`${vite.url}/`, {}, 2500);
      if (!r.ok) {
        vite.state = 'fehler';
        vite.message = `Vite antwortet nicht (${r.error ?? r.status}). Protokoll: ${LOG.vite}`;
        log(vite.message, 'E');
      }
    } else if (vite.pid && vite.state === 'fehler') {
      const r = await http(`${vite.url}/`, {}, 2500);
      if (r.ok) {
        vite.state = 'läuft';
        vite.message = '';
      }
    }
    const ui = services.ui;
    if (ui.state === 'startet' || ui.state === 'läuft' || ui.state === 'getrennt') {
      const connected = core.uiClients > 0;
      const prev = ui.state;
      ui.state = connected ? 'läuft' : ui.pid && alive(ui.pid) ? (prev === 'läuft' ? 'getrennt' : prev) : killEdgeProfileCount() > 0 ? prev : 'beendet';
      if (prev !== ui.state) log(`Spielfenster: ${ui.state}`);
    }
    await sleep(2000);
  }
}
/** Läuft noch ein Edge-Prozess des DEV-Profils? (ohne zu beenden) */
function killEdgeProfileCount() {
  if (selftest) return 0;
  const ps = `@(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*ITCompanySimulator-DEV*oberflaeche*' }).Count`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
  return Number((r.stdout ?? '').trim()) || 0;
}

// ---------------------------------------------------------------- Neustarts
async function restartCore() {
  const svc = services.core;
  if (svc.pid) {
    expectedExit.add(svc.pid);
    await http(`${svc.url}/shutdown`, { method: 'POST', headers: { authorization: `Bearer ${svc.token}` } }, 3000);
    for (let i = 0; i < 40 && alive(svc.pid); i++) await sleep(200);
    killTree(svc.pid);
  }
  svc.restarts++;
  if (!(await buildCore())) return false;
  const ok = await startCore();
  if (ok) {
    await verify();
    log('Spielkern neu gestartet – das Spielfenster muss neu geladen werden (neues Token)');
    if (services.ui.pid && alive(services.ui.pid)) {
      killEdgeProfile();
      services.ui.pid = 0;
      if (wantWindow) openWindow();
    }
  }
  return ok;
}
async function restartVite() {
  const svc = services.vite;
  if (svc.pid) {
    expectedExit.add(svc.pid);
    killTree(svc.pid);
    for (let i = 0; i < 20 && alive(svc.pid); i++) await sleep(100);
  }
  svc.restarts++;
  return startVite();
}

// ---------------------------------------------------------------- Spielstände (Test-Spielstände, Export/Import)
async function exportSave() {
  const c = services.core;
  const r = await http(`${c.url}/save/export?token=${c.token}`, {}, 5000);
  if (!r.ok || !r.json) throw new Error(`Export fehlgeschlagen (${r.error ?? r.status})`);
  const dir = join(dataDir, 'exports');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `test-spielstand-${stamp()}.json`);
  writeFileSync(file, JSON.stringify({ ...r.json, exportedFrom: `ITCS ${VERSION} (DEV)` }, null, 2));
  log(`Test-Spielstand exportiert: ${file}`);
  return file;
}
async function importSave(file) {
  if (!file || !existsSync(file)) throw new Error(`Datei nicht gefunden: ${file}`);
  const c = services.core;
  const body = readFileSync(file, 'utf8');
  const r = await http(`${c.url}/save/import`, { method: 'POST', headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body }, 10000);
  if (!r.ok) throw new Error(r.json?.error ?? `Import fehlgeschlagen (${r.error ?? r.status})`);
  log(`Spielstand importiert: ${file} (Tag ${r.json.day}, ${r.json.money} €)`);
  return `Tag ${r.json.day}, ${r.json.money} €`;
}
/** Test-Spielstand an die Release-Version übergeben: liegt in saves\import\, die Release-Version übernimmt ihn beim
 *  nächsten Start und behält ihren bisherigen Stand als Sicherung (.bak1) */
async function saveToRelease() {
  const file = await exportSave();
  const dir = join(releaseDataDir, 'saves', 'import');
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `aus-dev-${stamp()}.json`);
  copyFileSync(file, target);
  log(`Test-Spielstand für die Release-Version bereitgelegt: ${target}`);
  return target;
}
async function saveFromRelease() {
  const file = join(releaseDataDir, 'saves', 'slot-1.json');
  if (!existsSync(file)) throw new Error(`Kein regulärer Spielstand gefunden (${file})`);
  return importSave(file);
}

// ---------------------------------------------------------------- Status-Schnittstelle (nur 127.0.0.1, Schlüssel)
const started = new Date().toISOString();
let statusPort = 0;
const statusJson = () => ({
  flavor: 'dev',
  version: VERSION,
  phase,
  started,
  pid: process.pid,
  repo,
  dataDir,
  logsDir,
  releaseDataDir,
  gameUrl: services.core.token ? gameUrl().replace(/#.*/, '#…') : '',
  services: Object.fromEntries(Object.entries(services).map(([id, s]) => [id, { name: s.name, state: s.state, pid: s.pid, port: s.port ?? 0, url: s.url ?? '', message: s.message, restarts: s.restarts ?? 0, log: s.log, clients: s.clients, uiClients: s.uiClients, flavor: s.flavor }])),
  checks,
  log: recent.slice(-40),
});
const api = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if ((url.searchParams.get('key') ?? req.headers['x-itcs-key']) !== key) return send(401, { error: 'Schlüssel fehlt' });
  const chunks = [];
  req.on('data', (d) => {
    if (chunks.reduce((n, c) => n + c.length, 0) < 1_000_000) chunks.push(d);
  });
  req.on('end', async () => {
    const body = Buffer.concat(chunks).toString('utf8');
    try {
      if (url.pathname === '/status') return send(200, statusJson());
      if (req.method !== 'POST') return send(405, { error: 'POST erwartet' });
      if (url.pathname === '/log') {
        appendLog(LOG.ui, body.endsWith('\n') ? body : body + '\n');
        return send(200, { ok: true });
      }
      const action = url.pathname.replace(/^\/action\//, '');
      const run = {
        shutdown: async () => (setTimeout(() => void shutdown('Entwicklerfenster'), 30), 'wird beendet'),
        'restart-core': async () => ((await restartCore()) ? 'Spielkern neu gestartet' : services.core.message),
        'restart-vite': async () => ((await restartVite()) ? 'Vite neu gestartet' : services.vite.message),
        'open-ui': async () => (openWindow() ? 'Spielfenster geöffnet' : services.ui.message),
        'close-ui': async () => `${killEdgeProfile()} Edge-Prozess(e) des Spielfensters beendet`,
        'start-godot': async () => (startGodotWorld() ? 'Godot-Welt gestartet' : services.godot.message),
        'stop-godot': async () => {
          if (services.godot.pid) expectedExit.add(services.godot.pid);
          killTree(services.godot.pid);
          return 'Godot-Welt beendet';
        },
        'export-save': exportSave,
        'import-save': async () => importSave(url.searchParams.get('file') ?? body.trim()),
        'save-to-release': saveToRelease,
        'save-from-release': saveFromRelease,
        verify: async () => ((await verify()) ? 'Alle Prüfungen bestanden' : 'Prüfungen mit Fehlern – siehe Liste'),
      }[action];
      if (!run) return send(404, { error: `Unbekannte Aktion ${action}` });
      const result = await run();
      return send(200, { ok: true, result });
    } catch (e) {
      log(`Aktion ${url.pathname}: ${e.message}`, 'E');
      return send(500, { ok: false, error: e.message });
    }
  });
});

// ---------------------------------------------------------------- Beenden
let shutdownPromise = null;
function shutdown(reason) {
  shutdownPromise ??= (async () => {
    stopping = true;
    phase = 'wird beendet';
    log(`Beenden (${reason}) …`);
    // 1. Spielfenster schließen (meldet seine letzte Position noch an den Kern)
    const edge = killEdgeProfile();
    if (services.ui.pid) killTree(services.ui.pid);
    services.ui.state = 'beendet';
    if (edge) log(`Spielfenster geschlossen (${edge} Edge-Prozess(e))`);
    // 2. Kern sauber beenden – speichert den Test-Spielstand
    const core = services.core;
    if (core.pid) {
      const pid = core.pid;
      const r = await http(`${core.url}/shutdown`, { method: 'POST', headers: { authorization: `Bearer ${core.token}` } }, 3000);
      for (let i = 0; i < 50 && alive(pid); i++) await sleep(100);
      if (alive(pid)) {
        log('Spielkern reagiert nicht – wird hart beendet', 'W');
        killTree(pid);
      } else log(`Spielkern hat gespeichert und sich beendet${r.ok ? '' : ` (${r.error ?? r.status})`}`);
    }
    // 3. Godot-Welt, 4. Vite (samt esbuild)
    for (const id of ['godot', 'vite']) {
      const pid = services[id].pid;
      if (pid) {
        killTree(pid);
        for (let i = 0; i < 30 && alive(pid); i++) await sleep(100);
        services[id].state = 'beendet';
      }
    }
    // 5. Rückstände prüfen
    const left = Object.entries(services).filter(([, s]) => s.pid && alive(s.pid)).map(([id, s]) => `${id} (PID ${s.pid})`);
    const edgeLeft = killEdgeProfileCount();
    if (left.length || edgeLeft) log(`Noch laufend: ${[...left, edgeLeft ? `${edgeLeft} Edge-Prozess(e)` : ''].filter(Boolean).join(', ')}`, 'E');
    else log('Alle Prozesse beendet – keine Hintergrundprozesse übrig');
    // 6. Protokolle sichern
    const dir = join(logsDir, 'sitzungen', stamp());
    try {
      mkdirSync(dir, { recursive: true });
      for (const f of Object.values(LOG)) if (existsSync(f)) copyFileSync(f, join(dir, f.split(/[\\/]/).pop()));
      const sessions = readdirSync(join(logsDir, 'sitzungen')).sort();
      for (const old of sessions.slice(0, Math.max(0, sessions.length - 20))) rmSync(join(logsDir, 'sitzungen', old), { recursive: true, force: true });
      log(`Protokolle gesichert: ${dir}`);
      copyFileSync(LOG.supervisor, join(dir, 'supervisor.log'));
    } catch (e) {
      log(`Protokolle sichern fehlgeschlagen: ${e.message}`, 'E');
    }
    try {
      rmSync(sessionFile, { force: true });
    } catch {
      /* egal */
    }
    api.close();
    return left.length === 0 && edgeLeft === 0;
  })();
  return shutdownPromise;
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.on(sig, () => void shutdown(sig).then(() => process.exit(0)));
process.on('uncaughtException', (e) => {
  log(`Interner Fehler des Supervisors: ${e.stack ?? e}`, 'E');
  void shutdown('interner Fehler').then(() => process.exit(1));
});

// ---------------------------------------------------------------- Ablauf
statusPort = await freePort(Number(arg('status-port', '47890')));
await new Promise((ok, fail) => {
  api.once('error', fail);
  api.listen(statusPort, '127.0.0.1', ok);
});
log(`IT Company Simulator ${VERSION} – DEV-Supervisor (PID ${process.pid}), Status http://127.0.0.1:${statusPort}/status`);
log(`Projekt: ${repo}`);
log(`Test-Spielstände: ${dataDir} (regulär: ${releaseDataDir})`);
await cleanupPrevious();
saveSession();

let ok = (await buildCore()) && (await startVite()) && (await startCore());
if (ok) ok = await verify();
phase = ok ? 'bereit' : 'Fehler beim Start';
log(ok ? 'Entwicklungsumgebung bereit' : 'Start mit Fehlern – Details siehe Dienste/Prüfungen', ok ? ' ' : 'E');
// G12: Spielfenster ist die Godot-Welt; das Browserfenster (Three.js) nur mit --web (bzw. „Spielfenster öffnen“ im
// Entwicklerfenster) – eine Version lang als Rückfall
if (ok && wantWindow && flag('web')) openWindow();
if (ok && ((wantWindow && !flag('web')) || flag('godot-world'))) startGodotWorld();
void monitor();

if (selftest) {
  // Selbsttest: Spielfenster simulieren (Rolle „ui“), Cheat über den Kern, Export/Import, Beenden, Rückstände
  let fails = checks.filter((c) => !c.ok).length + (ok ? 0 : 1);
  const t = (cond, text) => {
    console.log(`DEVTEST ${cond ? 'ok    ' : 'FEHLER'} ${text}`);
    if (!cond) fails++;
  };
  for (const c of checks) console.log(`DEVTEST ${c.ok ? 'ok    ' : 'FEHLER'} ${c.text}`);
  if (ok) {
    const money = await wsSession('ui', { fn: 'dev/cheats.setMoney', args: [424242] }, { position: [12.5, 0, -3.25], rotation: 0.5, pitch: 0, vehicleId: null });
    t(money.ok, `Cheat über den Kern (dev/cheats.setMoney → ${money.result ?? money.error})`);
    const st = await http(`http://127.0.0.1:${statusPort}/status?key=${key}`);
    t(st.json?.services?.vite?.state === 'läuft' && st.json?.services?.core?.state === 'läuft', 'Status-Schnittstelle meldet Vite und Kern als „läuft“');
    t((await http(`http://127.0.0.1:${statusPort}/status?key=falsch`)).status === 401, 'Status-Schnittstelle nur mit Schlüssel');
    const exp = await http(`http://127.0.0.1:${statusPort}/action/export-save?key=${key}`, { method: 'POST' }, 8000);
    const expFile = exp.json?.result ?? '';
    t(exp.ok && existsSync(expFile) && JSON.parse(readFileSync(expFile, 'utf8')).state.company.money === 424242, `Test-Spielstand exportiert (${expFile})`);
    await wsSession('ui', { fn: 'dev/cheats.setMoney', args: [1] });
    const imp = await http(`http://127.0.0.1:${statusPort}/action/import-save?key=${key}&file=${encodeURIComponent(expFile)}`, { method: 'POST' }, 8000);
    t(imp.ok && /424/.test(imp.json?.result ?? ''), `Test-Spielstand wieder importiert (${imp.json?.result ?? imp.json?.error})`);
    await http(`http://127.0.0.1:${statusPort}/log?key=${key}`, { method: 'POST', body: 'selbsttest: Fehlermeldung der Oberfläche' });
    t(tail(LOG.ui).includes('selbsttest'), 'Fehlermeldungen der Oberfläche landen in logs/ui.log');
    // Absturzerkennung: Kern hart beenden → „abgestürzt“ mit verständlicher Meldung, dann Neustart
    const crashedPid = services.core.pid;
    spawnSync('taskkill.exe', ['/PID', String(crashedPid), '/F'], { windowsHide: true });
    for (let i = 0; i < 40 && services.core.state !== 'abgestürzt'; i++) await sleep(100);
    t(services.core.state === 'abgestürzt' && services.core.message.includes('unerwartet beendet'), 'Absturz des Kerns erkannt und verständlich gemeldet');
    const rs = await http(`http://127.0.0.1:${statusPort}/action/restart-core?key=${key}`, { method: 'POST' }, 60000);
    t(rs.ok && services.core.state === 'läuft', 'Kern über die Schnittstelle neu gestartet');
    const after = await http(`${services.core.url}/save/export?token=${services.core.token}`);
    t(after.json?.state?.company?.money === 424242, 'Test-Spielstand hat den Neustart überstanden');
  }
  const pids = [services.vite.pid, services.core.pid].filter(Boolean);
  const clean = await shutdown('Selbsttest');
  t(clean && pids.every((p) => !alive(p)), `Beenden: keine Prozesse übrig (${pids.join(', ')})`);
  const net = spawnSync('netstat.exe', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true }).stdout ?? '';
  t(!new RegExp(`127\\.0\\.0\\.1:(${services.vite.port}|${services.core.port})\\s+\\S+\\s+LISTENING`).test(net), 'Ports von Vite und Kern wieder frei');
  const sessions = existsSync(join(logsDir, 'sitzungen')) ? readdirSync(join(logsDir, 'sitzungen')) : [];
  t(sessions.length > 0 && existsSync(join(logsDir, 'sitzungen', sessions.sort().at(-1), 'kern.log')), 'Protokolle gesichert (logs/sitzungen)');
  t(existsSync(join(dataDir, 'saves', 'slot-1.json')) && resolve(dataDir) !== resolve(releaseDataDir), `Test-Spielstand im DEV-Datenordner, nicht bei den regulären Spielständen (${dataDir})`);
  rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `DEVTEST FEHLER (${fails})` : 'DEVTEST OK');
  process.exit(fails ? 1 : 0);
}
