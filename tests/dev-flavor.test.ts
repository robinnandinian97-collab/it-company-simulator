import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gameStore } from '@/state/gameStore';
import * as cheats from '@/systems/dev/cheats';
import { installGodmodeGuard } from '@/systems/dev/godmode';

/**
 * DEV/RELEASE-Trennung des Spielkerns:
 *  - Release-Kern (.core-dist): keine Entwicklerfunktionen im Build und im Register, Variante „release“.
 *  - DEV-Kern (.core-dist-dev, ITCS_BUILD=dev npm run core:build): Entwicklerfunktionen nur mit ITCS_BUILD=dev beim Start.
 *  - Cheat-Logik selbst (Kapital, Stufe, XP, Gegenstände, Fahrzeuge, Godmode).
 */
const TOKEN = 'devtest-token';
let PORT = 47930;

function startCore(dist: string, dir: string, env: Record<string, string> = {}): Promise<{ p: ChildProcess; out: () => string }> {
  const port = PORT;
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [join(dist, 'server.js')], { env: { ...process.env, ITCS_BUILD: '', ITCS_DATA_DIR: dir, ITCS_PORT: String(port), ITCS_TOKEN: TOKEN, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Kern startet nicht:\n${out}`)), 15000);
    p.stdout!.on('data', (d) => {
      out += d;
      if (out.includes('Bereit auf')) {
        clearTimeout(timer);
        resolve({ p, out: () => out });
      }
    });
    p.stderr!.on('data', (d) => (out += d));
    p.on('exit', (code) => reject(new Error(`Kern beendet (${code}):\n${out}`)));
  });
}

async function call(fn: string, args: unknown[] = []): Promise<{ ok: boolean; value?: any; error?: string }> {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  await new Promise((r) => ws.addEventListener('open', r));
  const msgs: any[] = [];
  const wait = (pred: (m: any) => boolean) =>
    new Promise<any>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Zeitüberschreitung')), 5000);
      const check = () => {
        const m = msgs.find(pred);
        if (m) {
          clearTimeout(t);
          resolve(m);
        } else setTimeout(check, 10);
      };
      check();
    });
  ws.addEventListener('message', (e) => msgs.push(JSON.parse(String(e.data))));
  ws.send(JSON.stringify({ type: 'hello', role: 'test', protocol: 1, token: TOKEN }));
  await wait((m) => m.type === 'welcome');
  ws.send(JSON.stringify({ type: 'call', id: 1, fn, args }));
  const r = await wait((m) => m.type === 'result');
  ws.close();
  return r;
}

const stop = (p: ChildProcess) => new Promise<void>((r) => (p.exitCode !== null ? r() : (p.once('exit', () => r()), p.kill())));

test('Release-Kern: keine Entwicklerfunktionen (Build und Register)', async () => {
  assert.ok(existsSync('.core-dist/server.js'), 'erst den Kern bauen (npm run core:build)');
  const files = ['.core-dist/server.js', ...readdirSync('.core-dist/assets').filter((f) => f.endsWith('.js')).map((f) => `.core-dist/assets/${f}`)];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    assert.ok(!text.includes('dev/cheats') && !text.includes('ENTWICKLERKERN') && !text.includes('dev-godmode'), `Entwicklercode in ${f}`);
  }
  PORT++;
  const dir = mkdtempSync(join(tmpdir(), 'itcs-rel-'));
  // selbst mit ITCS_BUILD=dev gestartet bleibt der Release-Kern ein Release-Kern
  const core = await startCore('.core-dist', dir, { ITCS_BUILD: 'dev' });
  try {
    const health = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
    assert.equal(health.flavor, 'release');
    const r = await call('dev/cheats.setMoney', [123456]);
    assert.equal(r.ok, false);
    assert.match(r.error ?? '', /nicht freigegebene Funktion/);
  } finally {
    await stop(core.p);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('DEV-Kern: Entwicklerfunktionen nur mit ITCS_BUILD=dev beim Start', { skip: !existsSync('.core-dist-dev/server.js') && 'kein DEV-Kern gebaut (ITCS_BUILD=dev npm run core:build)' }, async () => {
  // ohne ITCS_BUILD=dev: gesperrt
  PORT++;
  let dir = mkdtempSync(join(tmpdir(), 'itcs-dev-'));
  let core = await startCore('.core-dist-dev', dir);
  try {
    assert.equal((await (await fetch(`http://127.0.0.1:${PORT}/health`)).json()).flavor, 'release');
    assert.equal((await call('dev/cheats.setMoney', [1])).ok, false);
  } finally {
    await stop(core.p);
    rmSync(dir, { recursive: true, force: true });
  }
  // mit ITCS_BUILD=dev: freigegeben, wirkt auf den Zustand
  PORT++;
  dir = mkdtempSync(join(tmpdir(), 'itcs-dev-'));
  core = await startCore('.core-dist-dev', dir, { ITCS_BUILD: 'dev' });
  try {
    assert.equal((await (await fetch(`http://127.0.0.1:${PORT}/health`)).json()).flavor, 'dev');
    assert.match(core.out(), /ENTWICKLERKERN/);
    const r = await call('dev/cheats.setMoney', [123456]);
    assert.equal(r.ok, true, r.error);
    assert.match(String(r.value), /123\.456/);
    const lv = await call('dev/cheats.setLevel', [7]);
    assert.equal(lv.ok, true, lv.error);
    const bad = await call('dev/cheats.setLevel', [999]);
    assert.equal(bad.ok, false);
    const exp = await (await fetch(`http://127.0.0.1:${PORT}/save/export?token=${TOKEN}`)).json();
    assert.equal(exp.state.company.money, 123456);
    assert.equal(exp.state.company.level, 7);
  } finally {
    await stop(core.p);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Cheats: Kapital, Stufe, XP, Gegenstände, Fahrzeuge, Zeit, Godmode', () => {
  gameStore.getState().newGame();
  const s = () => gameStore.getState();
  cheats.setMoney(50_000);
  assert.equal(s().company.money, 50_000);
  assert.equal(s().company.transactions[0].label, 'Entwicklerkonsole: Kapital gesetzt');
  cheats.addMoney(-1000);
  assert.equal(s().company.money, 49_000);
  cheats.setLevel(5);
  assert.equal(s().company.level, 5);
  cheats.addXp(100 * 5 * 5 + 10); // genau eine Stufe + 10
  assert.equal(s().company.level, 6);
  assert.equal(s().company.xp, 10);
  assert.throws(() => cheats.setLevel(0));
  cheats.setReputation(150);
  assert.equal(s().company.reputation, 100);

  const id = cheats.itemIds()[0];
  cheats.spawnItem(id, 3);
  assert.equal(s().inventory[id], 3);
  assert.throws(() => cheats.spawnItem('gibt-es-nicht'));

  cheats.spawnVehicle('servicewagen');
  cheats.spawnVehicle('it-transporter');
  assert.equal(s().fleet.vehicles.length, 2);
  assert.throws(() => cheats.spawnVehicle('transporter'), /voll/);
  cheats.removeVehicle(s().fleet.vehicles[0].id);
  assert.equal(s().fleet.vehicles.length, 1);
  assert.throws(() => cheats.spawnVehicle('panzer'));

  cheats.setTime(22 * 60);
  assert.equal(s().time.minute, 1320);
  assert.throws(() => cheats.setTime(10, 0));

  installGodmodeGuard();
  cheats.setGodmode('an');
  const before = s().company.money;
  s().addTransaction(-5000, 'Test', 'misc');
  assert.equal(s().company.money, before, 'Godmode nimmt Verluste zurück');
  s().addReputation(-20);
  assert.equal(s().company.reputation, 100);
  cheats.setGodmode('aus');
  s().addTransaction(-5000, 'Test', 'misc');
  assert.equal(s().company.money, before - 5000);
});
