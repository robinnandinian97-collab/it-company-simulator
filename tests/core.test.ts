import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gameStore } from '@/state/gameStore';
import { employeeLook } from '@/data/characters';
import { RES_HOUSES, RES_WINDOWS } from '@/data/residential';
import { HybridClient } from '@/net/client';
import { playerFromPose } from '@/systems/save/SaveSystem';
import { wrapExport } from '@/net/hybrid';
import { postJobAd } from '@/systems/staff/staff';
import { validateMessage } from './support/jsonSchema';
import { musicOn } from '@/systems/residential/schedule';

/**
 * Integrationstest des Spielkerns (core/): startet `.core-dist/server.js` als eigenen Prozess mit eigenem
 * Datenordner und spricht ihn wie Godot bzw. die Oberfläche über WebSocket an.
 */
let PORT = 47899;
const TOKEN = 'testtoken-123';

function startCore(dir: string, env: Record<string, string> = {}): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['.core-dist/server.js'], { env: { ...process.env, ITCS_DATA_DIR: dir, ITCS_PORT: String(PORT), ITCS_TOKEN: TOKEN, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Kern startet nicht:\n${out}`)), 15000);
    p.stdout!.on('data', (d) => {
      out += d;
      if (out.includes('Bereit auf')) {
        clearTimeout(timer);
        resolve(p);
      }
    });
    p.stderr!.on('data', (d) => (out += d));
    p.on('exit', (code) => reject(new Error(`Kern beendet (${code}):\n${out}`)));
  });
}

type Msg = Record<string, any>;
class TestClient {
  ws: WebSocket;
  inbox: Msg[] = [];
  /** alle empfangenen Nachrichten (Schema-Prüfung) */
  log: Msg[] = [];
  private waiters: { pred: (m: Msg) => boolean; resolve: (m: Msg) => void }[] = [];
  closed = false;
  constructor() {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    this.ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data));
      this.log.push(m);
      const w = this.waiters.findIndex((x) => x.pred(m));
      if (w >= 0) this.waiters.splice(w, 1)[0].resolve(m);
      else this.inbox.push(m);
    });
    this.ws.addEventListener('close', () => (this.closed = true));
  }
  opened() {
    return new Promise<void>((r) => (this.ws.readyState === 1 ? r() : this.ws.addEventListener('open', () => r())));
  }
  send(m: Msg) {
    this.ws.send(JSON.stringify(m));
  }
  next(pred: (m: Msg) => boolean, ms = 5000): Promise<Msg> {
    const i = this.inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Zeitüberschreitung beim Warten auf eine Nachricht')), ms);
      this.waiters.push({ pred, resolve: (m) => (clearTimeout(t), resolve(m)) });
    });
  }
  async hello(role: string, token = TOKEN) {
    await this.opened();
    this.send({ type: 'hello', role, protocol: 1, token });
    return this.next((m) => m.type === 'welcome' || m.type === 'error');
  }
  call(id: number, fn: string, args: unknown[] = []) {
    this.send({ type: 'call', id, fn, args });
    return this.next((m) => m.type === 'result' && m.id === id);
  }
}

test('Spielkern: Anmeldung, Zustand, Aufrufe, Synchronisation zweier Clients, Uhr, Speichern/Laden', async () => {
  assert.ok(existsSync('.core-dist/server.js'), 'erst den Kern bauen (npm run core:build)');
  const dir = mkdtempSync(join(tmpdir(), 'itcs-core-'));
  let core = await startCore(dir);
  try {
    // Verbindungsdaten für Godot
    const info = JSON.parse(readFileSync(join(dir, 'core.json'), 'utf8'));
    assert.equal(info.port, PORT);
    assert.equal(info.token, TOKEN);
    const health = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
    assert.equal(health.ok, true);
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/save/export`)).status, 401, 'Export nur mit Token');

    // falsches Token → abgewiesen
    const bad = new TestClient();
    const denied = await bad.hello('godot', 'falsch');
    assert.equal(denied.type, 'error');

    // Godot und Oberfläche melden sich an und erhalten denselben Zustand
    const godot = new TestClient();
    const ui = new TestClient();
    const w1 = await godot.hello('godot');
    const w2 = await ui.hello('ui');
    assert.equal(w1.type, 'welcome');
    assert.equal(w1.state.company.money, w2.state.company.money);
    assert.equal(w1.state.time.day, 1);
    const start = w1.state.company.money;

    // nicht freigegebene Funktion
    const no = await godot.call(1, 'company.setMoney', [1e9]);
    assert.equal(no.ok, false);

    // Godot bucht → Kern rechnet → beide Clients sehen die Änderung
    const r = await godot.call(2, 'company.addTransaction', [100, 'Test']);
    assert.equal(r.ok, true);
    assert.equal(r.value, start + 100);
    const p = await ui.next((m) => m.type === 'patch' && m.changes.company?.money === start + 100);
    // G11: Patches enthalten nur geänderte Teilbereiche (vorher stets den ganzen Spielstand)
    assert.ok(Object.keys(p.changes).length < 8, `Patch mit ${Object.keys(p.changes).length} Teilbereichen`);
    assert.equal(p.changes.company.money, start + 100);
    assert.ok(p.changes.company.transactions.some((t: any) => t.label === 'Test' && t.amount === 100));

    // Uhr läuft nur, solange Godot spielt
    godot.send({ type: 'clock', running: true });
    const tick = await ui.next((m) => m.type === 'patch' && m.changes.time && m.changes.time.minute > w1.state.time.minute, 4000);
    assert.ok(tick.clock.running);
    godot.send({ type: 'clock', running: false });

    // Speichern, Kern neu starten → Stand bleibt
    godot.send({ type: 'pose', position: [1, 0, 2], rotation: 0.5, vehicleId: null });
    assert.equal((await godot.call(3, 'core.save')).ok, true);
    const file = JSON.parse(readFileSync(join(dir, 'saves', 'slot-1.json'), 'utf8'));
    assert.equal(file.version, 2);
    assert.equal(file.state.company.money, start + 100);
    assert.deepEqual(file.player.position, [1, 0, 2]);
    core.kill();
    await new Promise((r) => setTimeout(r, 300));
    core = await startCore(dir);
    const again = new TestClient();
    const w3 = await again.hello('godot');
    assert.equal(w3.state.company.money, start + 100);
    assert.deepEqual(w3.player.position, [1, 0, 2]);
    again.ws.close();
    godot.ws.close();
    ui.ws.close();
  } finally {
    core.kill();
    await new Promise((r) => setTimeout(r, 200));
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Wartet, bis cond() wahr ist */
async function until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`Zeitüberschreitung: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('Phase 3: Import beim Start, Client-Modus der Oberfläche, SSD-Beispiel, Korrektur, Import über HTTP, Schema', async () => {
  PORT = 47898;
  const dir = mkdtempSync(join(tmpdir(), 'itcs-core3-'));
  // alter Spielstand der Web-Version (Version 1) liegt zur Übernahme bereit
  gameStore.getState().newGame();
  const old = gameStore.getState().snapshot();
  old.company.money = 77777;
  old.time.day = 5;
  mkdirSync(join(dir, 'saves', 'import'), { recursive: true });
  writeFileSync(join(dir, 'saves', 'import', 'export.json'), JSON.stringify({ version: 1, savedAt: 1, state: old, player: { x: 1, y: 1.7, z: 2, yaw: 0, pitch: 0 } }));
  const core = await startCore(dir);
  let hybrid: HybridClient | null = null;
  try {
    const godot = new TestClient();
    const w = await godot.hello('godot');
    assert.equal(w.state.company.money, 77777, 'Spielstand aus saves/import übernommen');
    assert.equal(w.state.time.day, 5);
    assert.deepEqual(w.player, { world: 'web', position: [1, 1.7, 2], rotation: 0, pitch: 0, vehicleId: null }, 'Position der Web-Version übernommen');
    assert.equal(readdirSync(join(dir, 'saves', 'import', 'erledigt')).length, 1);

    // Oberfläche im Client-Modus (dieser Testprozess spielt die Vite-Oberfläche)
    hybrid = new HybridClient({ port: PORT, token: TOKEN });
    assert.equal(await hybrid.connect(), true);
    // Außenwelt A7: Position der Three.js-Welt für „Fortsetzen“, Meldung an den Kern, gespeichert mit dem Spielstand
    assert.deepEqual(playerFromPose(hybrid.player), { x: 1, y: 1.7, z: 2, yaw: 0, pitch: 0 }, 'übernommene Position für „Fortsetzen“');
    hybrid.reportPose({ x: 50, y: 0, z: -12, yaw: 2, pitch: 0.1 });
    hybrid.reportPose({ x: 50.01, y: 0, z: -12, yaw: 2, pitch: 0.1 }); // unter der Schwelle → nicht erneut gesendet
    assert.equal((await hybrid.request('core.save')).ok, true);
    const posed = JSON.parse(readFileSync(join(dir, 'saves', 'slot-1.json'), 'utf8'));
    assert.deepEqual(posed.player, { world: 'web', position: [50, 0, -12], rotation: 2, pitch: 0.1, vehicleId: null });
    assert.deepEqual(playerFromPose(hybrid.player), { x: 50, y: 0, z: -12, yaw: 2, pitch: 0.1 }, 'Hauptmenü → „Fortsetzen“ nutzt die letzte Position');
    assert.equal(gameStore.getState().company.money, 77777, 'lokaler Store spiegelt den Kern');
    const ssd = () => gameStore.getState().inventory['ssd-500'] ?? 0;
    const stock = ssd();

    // SSD-Beispiel Godot → Oberfläche: Godot lagert 3 SSDs ein; der Patch kommt vor dem Ergebnis
    godot.send({ type: 'call', id: 10, fn: 'store.addInventory', args: ['ssd-500', 3] });
    const res = await godot.next((m) => m.type === 'result' && m.id === 10);
    assert.equal(res.ok, true);
    const iPatch = godot.log.findIndex((m) => m.type === 'patch' && m.changes.inventory);
    assert.ok(iPatch >= 0 && iPatch < godot.log.indexOf(res), 'Patch vor Ergebnis');
    await until(() => ssd() === stock + 3, 'Oberfläche sieht die SSDs');

    // … Oberfläche → Godot: SSD verbauen (Store-Aktion aus der Oberfläche) – lokal sofort, bei Godot per Patch
    gameStore.getState().addInventory('ssd-500', -1);
    assert.equal(ssd(), stock + 2, 'Vorhersage sofort sichtbar');
    await godot.next((m) => m.type === 'patch' && m.changes.inventory?.['ssd-500'] === stock + 2);
    await hybrid.settled();

    // Zufall + IDs: Stellenanzeige aus der Oberfläche → Kern spielt mit denselben Zufallszahlen nach
    const before = hybrid.corrections;
    const nCand = gameStore.getState().staff.candidates.length;
    const ad = wrapExport('staff/staff', 'postJobAd', postJobAd);
    assert.equal(ad('network'), null);
    const local = structuredClone(gameStore.getState().staff.candidates);
    assert.equal(local.length, nCand + 3);
    const sp = await godot.next((m) => m.type === 'patch' && m.changes.staff?.candidates.length === local.length);
    assert.deepEqual(sp.changes.staff.candidates, local, 'Kern erzeugt dieselben Bewerber (inkl. IDs)');
    await hybrid.settled();
    assert.equal(hybrid.corrections, before, 'keine Korrektur nötig');
    assert.deepEqual(gameStore.getState().staff.candidates, local);

    // Korrektur: Kern lehnt einen Aufruf ab → Oberfläche fordert den Zustand neu an
    const bogus = wrapExport('gibt/esnicht', 'tuWas', () => gameStore.getState().setNotes('nur lokal'));
    bogus();
    assert.equal(gameStore.getState().notes, 'nur lokal');
    await until(() => gameStore.getState().notes !== 'nur lokal', 'Korrektur durch den Kern');
    assert.ok(hybrid.corrections > before);

    // Import über HTTP (Version 1): alle Clients erhalten den neuen Stand
    const imp = structuredClone(old);
    imp.company.money = 4242;
    imp.time.day = 1; // stimmig zu economy.lastBilledDay = 1 (sonst bucht der Kern die Tageskosten nach)
    const unauth = await fetch(`http://127.0.0.1:${PORT}/save/import`, { method: 'POST', body: '{}' });
    assert.equal(unauth.status, 401);
    const bad = await fetch(`http://127.0.0.1:${PORT}/save/import?token=${TOKEN}`, { method: 'POST', body: '{"version":9}' });
    assert.equal(bad.status, 400);
    const r = await fetch(`http://127.0.0.1:${PORT}/save/import`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ version: 1, savedAt: 2, state: imp, player: null }) });
    assert.equal(r.status, 200);
    const snap = await godot.next((m) => m.type === 'snapshot');
    assert.equal(snap.state.company.money, 4242);
    await until(() => gameStore.getState().company.money === 4242, 'Oberfläche erhält den importierten Stand');
    const file = JSON.parse(readFileSync(join(dir, 'saves', 'slot-1.json'), 'utf8'));
    assert.equal(file.version, 2);
    assert.equal(file.state.company.money, 4242);
    assert.ok(existsSync(join(dir, 'saves', 'slot-1.json.bak1')), 'alter Stand als Sicherung');

    // Neuabgleich auf Anfrage
    godot.send({ type: 'resync' });
    assert.equal((await godot.next((m) => m.type === 'snapshot')).state.company.money, 4242);

    // G5a: Spieltempo aus Godot (nur 1/2/4), sichtbar in der Uhr der Clients
    godot.send({ type: 'call', id: 22, fn: 'core.setTimeScale', args: [3] });
    assert.equal((await godot.next((m) => m.type === 'result' && m.id === 22)).ok, false, 'ungültiges Tempo abgelehnt');
    godot.send({ type: 'call', id: 23, fn: 'core.setTimeScale', args: [2] });
    assert.equal((await godot.next((m) => m.type === 'result' && m.id === 23)).ok, true);
    godot.send({ type: 'resync' });
    assert.equal((await godot.next((m) => m.type === 'snapshot')).clock.timeScale, 2, 'Uhr läuft doppelt so schnell');

    // G5a: Neues Spiel nur mit Bestätigung; alter Stand bleibt als Sicherung, alle Clients erhalten den neuen Stand
    godot.send({ type: 'call', id: 20, fn: 'core.newGame', args: [] });
    const refused = await godot.next((m) => m.type === 'result' && m.id === 20);
    assert.equal(refused.ok, false, 'ohne Bestätigung abgelehnt');
    godot.send({ type: 'call', id: 21, fn: 'core.newGame', args: ['neues-spiel'] });
    const fresh = await godot.next((m) => m.type === 'snapshot' && m.state.company.money !== 4242);
    assert.equal(fresh.state.time.day, 1);
    assert.equal(fresh.player, null, 'neues Spiel startet am Firmeneingang');
    assert.equal(fresh.flavor, 'release');
    assert.equal((await godot.next((m) => m.type === 'result' && m.id === 21)).ok, true);
    await until(() => gameStore.getState().company.money !== 4242, 'Oberfläche erhält das neue Spiel');
    assert.equal(JSON.parse(readFileSync(join(dir, 'saves', 'slot-1.json.bak1'), 'utf8')).state.company.money, 4242, 'alter Stand als Sicherung');

    // G8: Aussehen von Personal und Besuchern für die Godot-Figuren (wie employeeLook/npcLook im Hauptspiel)
    godot.send({ type: 'call', id: 24, fn: 'core.looks', args: [] });
    const looks = await godot.next((m) => m.type === 'result' && m.id === 24);
    assert.equal(looks.ok, true);
    const emps = gameStore.getState().company.employees;
    assert.equal(Object.keys(looks.value.employees).length, emps.length, 'je Mitarbeiter ein Aussehen');
    for (const e of emps) assert.deepEqual(looks.value.employees[e.id], employeeLook(e), `Aussehen ${e.name} wie im Hauptspiel`);

    // G9: Licht der Wohnsiedlung und Klingelschild (Texte aus dem Hauptspiel)
    godot.send({ type: 'call', id: 25, fn: 'core.residentialLights', args: [] });
    const lights = await godot.next((m) => m.type === 'result' && m.id === 25);
    assert.equal(lights.ok, true);
    assert.equal(lights.value.lit.length, RES_WINDOWS.length, 'ein Zeichen je Fenster');
    assert.equal(Object.keys(lights.value.units).length, RES_HOUSES.flatMap((h) => h.units).length, 'Zustand je Wohnung');
    // G10: Musik aus der Wohnung (Geräuschpegel in Godot) gleich der Regel des Hauptspiels
    for (const u of RES_HOUSES.flatMap((h) => h.units)) assert.equal(!!lights.value.units[u.id].music, musicOn(u, lights.value.minute), `Musik ${u.id}`);
    godot.send({ type: 'call', id: 26, fn: 'core.residentialDoor', args: [RES_HOUSES[0].id, 'plate'] });
    const plate = await godot.next((m) => m.type === 'result' && m.id === 26);
    assert.equal(plate.value.names[0].name, RES_HOUSES[0].units[0].name, 'Klingelschild mit Namen');
    godot.send({ type: 'call', id: 27, fn: 'core.residentialDoor', args: ['gibt-es-nicht', 'ring'] });
    assert.equal((await godot.next((m) => m.type === 'result' && m.id === 27)).ok, false, 'unbekanntes Haus abgelehnt');

    // G9b: Bewohner der geladenen Häuser (Platz oder „nicht zu Hause“) und Weg durch das Haus
    const hres = RES_HOUSES[0];
    godot.send({ type: 'call', id: 28, fn: 'core.residents', args: [[hres.id]] });
    const rs = await godot.next((m) => m.type === 'result' && m.id === 28);
    assert.equal(rs.ok, true);
    assert.ok(rs.value.people.length >= 1 && rs.value.people.every((p: { house: string; look: unknown }) => p.house === hres.id && p.look), 'Bewohner mit Aussehen');
    assert.equal(rs.value.playgrounds.length, 3, 'drei Spielplätze');
    const r0 = hres.rooms[0];
    const r1 = hres.rooms.at(-1)!;
    godot.send({ type: 'call', id: 29, fn: 'core.residentPath', args: [hres.id, { room: r0.id, u: (r0.box.u0 + r0.box.u1) / 2, v: (r0.box.v0 + r0.box.v1) / 2 }, { room: r1.id, u: (r1.box.u0 + r1.box.u1) / 2, v: (r1.box.v0 + r1.box.v1) / 2 }] });
    const path = await godot.next((m) => m.type === 'result' && m.id === 29);
    assert.ok(path.ok && path.value.length >= 1 && path.value.at(-1).floor === r1.floor, 'Weg endet im Zielraum');

    // G9c: Zustand des Kellers (Godot setzt daraus Monitore, Regale, Pakete …)
    godot.send({ type: 'call', id: 30, fn: 'core.keller', args: [] });
    const kel = await godot.next((m) => m.type === 'result' && m.id === 30);
    assert.equal(kel.ok, true);
    assert.equal(kel.value.owned, gameStore.getState().underground.owned);
    assert.ok(kel.value.monitors >= 1 && Array.isArray(kel.value.stock) && Array.isArray(kel.value.parcels), 'Ausbau, Bestand, Pakete');

    // G9d: Einbruch planen (Zugänge, Ausrüstung, Sperrgrund) und Geräuschregeln
    godot.send({ type: 'call', id: 31, fn: 'core.homePlan', args: [RES_HOUSES[0].id, 'vorn', null] });
    const plan = await godot.next((m) => m.type === 'result' && m.id === 31);
    assert.equal(plan.ok, true);
    assert.ok(plan.value.options.some((o: { id: string }) => o.id === 'haustuer') && typeof plan.value.observation === 'string', 'Zugänge und Beobachtung');
    assert.ok(plan.value.blocked, 'tagsüber bzw. ohne Keller gesperrt (mit Grund)');
    godot.send({ type: 'call', id: 32, fn: 'core.homeRules', args: [] });
    const rules = await godot.next((m) => m.type === 'result' && m.id === 32);
    assert.ok(rules.value.noise.schritt.level > 0 && rules.value.awareDecay > 0, 'Geräuschregeln');

    // G9e: Kundengebäude erkunden/planen und Tasche beim Nachteinbruch
    const bid = Object.keys(gameStore.getState().night.buildings)[0];
    if (bid) {
      godot.send({ type: 'call', id: 33, fn: 'core.nightPlan', args: [bid] });
      const np = await godot.next((m) => m.type === 'result' && m.id === 33);
      assert.equal(np.ok, true);
      assert.ok(np.value.error || (Array.isArray(np.value.rows) && np.value.rows.length >= 5), 'Gebäudeinfo oder Hinweis');
    }
    godot.send({ type: 'call', id: 34, fn: 'core.nightBag', args: [] });
    const nb = await godot.next((m) => m.type === 'result' && m.id === 34);
    assert.ok(nb.ok && nb.value.capSlots > 0, 'Taschenkapazität');
    // G4b: Lage einer Lieferkiste merken – nur für gekaufte, nicht aufgestellte Einrichtung
    godot.send({ type: 'call', id: 35, fn: 'core.placeCrate', args: ['gibt-es-nicht', 25, 0, 8, 0] });
    assert.equal((await godot.next((m) => m.type === 'result' && m.id === 35)).ok, false, 'unbekannte Kiste abgelehnt');
    // G5b: NexOS – Apps, Ticket-Board, Terminal (asynchron mit Pausen)
    godot.send({ type: 'call', id: 36, fn: 'core.osDesktop', args: [] });
    const desk = await godot.next((m) => m.type === 'result' && m.id === 36);
    assert.equal(desk.value.apps.length, 9, 'neun NexOS-Apps');
    godot.send({ type: 'call', id: 37, fn: 'core.osTickets', args: [{ filter: 'alle' }, 'os'] });
    const board = await godot.next((m) => m.type === 'result' && m.id === 37);
    assert.ok(board.ok && board.value.tabs.length === 3 && Array.isArray(board.value.detail), 'Ticket-Board');
    godot.send({ type: 'call', id: 38, fn: 'core.osTerminal', args: ['ping 8.8.8.8 -n 2'] });
    const term = await godot.next((m) => m.type === 'result' && m.id === 38);
    // G5c: Firmenmenü über die Brücke – alle Bereiche zeichnen ohne Fehler
    let mid = 40;
    for (const sec of ['dashboard', 'orders', 'customers', 'employees', 'finance', 'inventory', 'wholesale', 'lab', 'knowledge', 'development', 'stats', 'settings']) {
      const n = mid++;
      godot.send({ type: 'call', id: n, fn: 'core.menuRender', args: [sec] });
      const r = await godot.next((m) => m.type === 'result' && m.id === n);
      assert.ok(r.ok && r.value.section === sec && r.value.blocks.length > 0 && !JSON.stringify(r.value.blocks).includes('konnte nicht angezeigt'), `Firmenmenü ${sec}`);
    }
    // G5d: Server-Manager als Werkzeugfenster über die Brücke (Klasse im Kern)
    godot.send({ type: 'call', id: 60, fn: 'core.panelOpen', args: ['server', 'own'] });
    const sv = await godot.next((m) => m.type === 'result' && m.id === 60);
    assert.ok(sv.ok && sv.value.open && JSON.stringify(sv.value.blocks).includes('Linux-Konsole'), 'Server-Manager geöffnet');
    godot.send({ type: 'call', id: 61, fn: 'core.panelClose', args: ['server'] });
    assert.equal((await godot.next((m) => m.type === 'result' && m.id === 61)).ok, true, 'Server-Manager geschlossen');
    assert.ok(term.ok && term.value.lines.some((l: { text: string }) => l.text.includes('Antwort von 8.8.8.8')) && term.value.lines.some((l: { delay: number }) => l.delay > 0), 'Terminal mit Pausen');
    // G12: Bedienpunkte im Büro – Info-Fenster aus dem Kern, Schaltflächen per Nummer
    const office = async (n: number, fn: string, args: unknown[]) => {
      godot.send({ type: 'call', id: n, fn, args });
      return godot.next((m) => m.type === 'result' && m.id === n);
    };
    for (const [n, id, arg, title] of [
      [62, 'reception-pc', null, 'Besucherverwaltung'],
      [63, 'rack', 'R01', 'Serverschrank R01'],
      [64, 'socket', 'B-02', 'Netzwerkdose B-02'],
      [65, 'goals-board', null, 'Ziele der ersten Woche'],
      [66, 'monitoring:alt', null, 'Monitoring'],
      [67, 'hw-case', null, 'Kundengerät, offen'],
    ] as [number, string, string | null, string][]) {
      const r = await office(n, 'core.officeInteract', [id, arg]);
      assert.ok(r.ok && r.value.info && String(r.value.info.title).includes(title), `Bedienpunkt ${id}: ${JSON.stringify(r).slice(0, 160)}`);
    }
    const diag = await office(68, 'core.officeInteract', ['diag-pc', null]);
    const ddr4 = diag.value.info.actions.find((a: { label: string }) => a.label.includes('DDR4'));
    assert.ok(ddr4, 'Diagnose-PC: Prüfling wählbar');
    const ready = await office(69, 'core.infoAction', [ddr4.n, {}]);
    const start = ready.value.info.actions.find((a: { label: string }) => a.label === 'Test starten');
    assert.ok(start, 'Diagnose-PC: Test bereit');
    const test = await office(70, 'core.infoAction', [start.n, {}]);
    assert.ok(test.ok && /Test bestanden|Fehler gefunden/.test(test.value.info.title), 'RAM-Test mit Protokoll');
    godot.send({ type: 'call', id: 71, fn: 'core.exportSave', args: [] });
    const flags: string[] = (await godot.next((m) => m.type === 'result' && m.id === 71)).value.state.progress.flags;
    assert.ok(flags.includes('tested:ram-ddr4-8'), `RAM-Test gesetzt (Mission „ramtest“): ${flags.join(', ')}`);
    const coffee = await office(72, 'core.officeInteract', ['coffee', null]);
    assert.ok(coffee.ok && coffee.value.boost >= 90 && coffee.value.speed > 1, 'Kaffee: Tempo-Schub');
    assert.equal((await office(73, 'core.officeInteract', ['gibt-es-nicht', null])).ok, false, 'unbekannter Bedienpunkt abgelehnt');

    // Alle Nachrichten des Kerns entsprechen dem Protokoll-Schema
    for (const m of godot.log) assert.deepEqual(validateMessage(m), [], `${m.type}: ${JSON.stringify(m).slice(0, 200)}`);
    godot.ws.close();
  } finally {
    hybrid?.close();
    core.kill();
    await new Promise((r) => setTimeout(r, 200));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Außenwelt A7: eine Anwendung – Fenster schließen speichert (mit Position) und beendet den Kern', async () => {
  PORT = 47897;
  const dir = mkdtempSync(join(tmpdir(), 'itcs-core7-'));
  const core = await startCore(dir, { ITCS_EXIT_WITH_UI: '1', ITCS_UI_GRACE_MS: '400' });
  const exited = new Promise<number | null>((r) => core.on('exit', (code) => r(code)));
  try {
    // Spielfenster öffnet, meldet die Position in der Stadt (Three.js-Welt)
    const ui = new TestClient();
    assert.equal((await ui.hello('ui')).type, 'welcome');
    const health = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
    assert.equal(health.ui_clients, 1);
    ui.send({ type: 'pose', world: 'web', position: [40.5, 0, -12.25], rotation: 1.5, pitch: -0.2, vehicleId: null });
    assert.deepEqual(validateMessage({ type: 'pose', world: 'web', position: [40.5, 0, -12.25], rotation: 1.5, pitch: -0.2, vehicleId: null }), []);
    // ungültige Position wird ignoriert
    ui.send({ type: 'pose', world: 'web', position: [1, 'x', 2], rotation: 0 });
    await new Promise((r) => setTimeout(r, 100));

    // „Neu laden“: kurz getrennt, sofort wieder verbunden → Kern läuft weiter
    ui.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    const reload = new TestClient();
    const w = await reload.hello('ui');
    assert.deepEqual(w.player, { world: 'web', position: [40.5, 0, -12.25], rotation: 1.5, pitch: -0.2, vehicleId: null }, 'Position beim Neuladen');
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(core.exitCode, null, 'Kern läuft nach dem Neuladen weiter');

    // G12: Die Godot-Welt ist das Spielfenster – sie hält den Kern am Leben, ein Testclient nicht
    const world = new TestClient();
    await world.hello('godot');
    const h2 = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
    assert.equal(h2.ui_clients, 2, 'Godot-Welt zählt als Spielfenster');
    reload.ws.close();
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(core.exitCode, null, 'Kern läuft weiter, solange die Godot-Welt offen ist');
    const other = new TestClient();
    await other.hello('test');
    world.ws.close();
    assert.equal(await exited, 0, 'Fenster geschlossen → Kern beendet sich sauber');
    const file = JSON.parse(readFileSync(join(dir, 'saves', 'slot-1.json'), 'utf8'));
    assert.deepEqual(file.player, { world: 'web', position: [40.5, 0, -12.25], rotation: 1.5, pitch: -0.2, vehicleId: null });
    other.ws.close();
  } finally {
    core.kill();
    await new Promise((r) => setTimeout(r, 200));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Kern ohne ITCS_EXIT_WITH_UI (Entwicklung) läuft nach dem Schließen des Fensters weiter', async () => {
  PORT = 47896;
  const dir = mkdtempSync(join(tmpdir(), 'itcs-core7b-'));
  const core = await startCore(dir, { ITCS_UI_GRACE_MS: '100' });
  try {
    const ui = new TestClient();
    await ui.hello('ui');
    ui.ws.close();
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(core.exitCode, null);
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/health`)).status, 200);
  } finally {
    core.kill();
    await new Promise((r) => setTimeout(r, 200));
    rmSync(dir, { recursive: true, force: true });
  }
});