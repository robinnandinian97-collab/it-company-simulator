import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import { bus } from '@/core/events';
import { apiNames, execute, hasApi } from '../core/api';
import { convertSave } from '../core/storage';
import { isPlainData, setForwarder, wrapExport, wrapStoreActions, type ForwardedCall } from '@/net/hybrid';
import { postJobAd } from '@/systems/staff/staff';
import { parseSaveFile, playerFromPose } from '@/systems/save/SaveSystem';
import { validateMessage, validateSave } from './support/jsonSchema';

/**
 * Phase 3 – Funktionsregister des Kerns, Nachspielen weitergeleiteter Aufrufe („Vorhersage + Korrektur“),
 * Spielstand-Übernahme und Protokoll-Schemas (ohne Netzwerk; der Netzwerkteil steht in core.test.ts).
 */
function fresh() {
  gameStore.getState().newGame();
  gameStore.setState({ mode: 'playing' });
}

test('Register: Systemfunktionen und Store-Aktionen freigegeben, Ablaufsteuerung gesperrt', () => {
  const names = apiNames();
  assert.ok(names.length > 200, `nur ${names.length} Funktionen`);
  for (const n of ['repair/devices.performRepair', 'tickets/tickets.acceptTicket', 'wholesale/wholesale.checkout', 'field/fieldservice.buyVehicle', 'staff/staff.postJobAd', 'store.addInventory', 'store.addTransaction', 'core.applyState', 'core.ping']) {
    assert.ok(hasApi(n), `${n} fehlt`);
  }
  for (const n of ['tickets/tickets.processTickets', 'missions/missions.checkMissions', 'store.hydrate', 'store.newGame', 'store.advanceMinutes', 'store.setMode', 'audio/AudioSystem.AudioSystem', 'save/SaveSystem.parseSaveFile']) {
    assert.ok(!hasApi(n), `${n} dürfte nicht aufrufbar sein`);
  }
  assert.throws(() => execute({ fn: 'store.hydrate', args: [{}] }), /nicht freigegeben/);
  // Phase 7: kein Sprung zum Kunden über den Kern – gefahren wird in Godot (Abfahrt/Ankunft bleiben aufrufbar)
  assert.ok(!hasApi('field/fieldservice.travel'), 'Fahrt mit Zeitsprung darf im Hybrid-Spiel nicht aufrufbar sein');
  assert.throws(() => execute({ fn: 'field/fieldservice.travel', args: ['veh-1', 'baeckerei-schmitz', { x: 0, z: 0, heading: 0 }] }), /nicht freigegeben/);
  assert.ok(hasApi('field/fieldservice.departVehicle') && hasApi('field/fieldservice.arriveVehicle'));
  // Phase-2-Name bleibt gültig
  fresh();
  const before = gameStore.getState().company.money;
  assert.equal(execute({ fn: 'company.addTransaction', args: [50, 'Alt'] }), before + 50);
  assert.throws(() => execute({ fn: 'core.addTransaction', args: [5e6, 'zu viel'] }), /Betrag/);
});

test('Vorhersage + Nachspielen: gleiche Zufallszahlen und Zeit → identischer Zustand inkl. IDs', () => {
  fresh();
  const start = gameStore.getState().snapshot();

  // „Oberfläche“: Aufruf läuft lokal, Weiterleitung wird aufgezeichnet
  const calls: ForwardedCall[] = [];
  setForwarder((c) => calls.push(c));
  // Beobachter, die selbst Zufall verbrauchen (Klang, Oberfläche), dürfen die Aufzeichnung nicht verschieben
  const unsub = gameStore.subscribe(() => void Math.random());
  const off = bus.on('notify', () => void Math.random());
  const wrapped = wrapExport('staff/staff', 'postJobAd', postJobAd);
  assert.equal(wrapped('support'), null);
  unsub();
  off();
  setForwarder(null);
  const predicted = gameStore.getState().snapshot();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, 'staff/staff.postJobAd');
  assert.deepEqual(calls[0].args, ['support']);
  assert.ok(calls[0].rand.length > 0, 'Zufallszahlen aufgezeichnet');
  assert.ok(calls[0].changed.includes('staff') && calls[0].changed.includes('company'));
  assert.ok(validateMessage({ type: 'call', id: 1, ...calls[0] }).length === 0);

  // „Kern“: gleicher Ausgangsstand, Aufruf nachspielen
  gameStore.getState().hydrate(start);
  execute({ fn: calls[0].fn, args: calls[0].args, rand: calls[0].rand, now: calls[0].now });
  const authoritative = gameStore.getState().snapshot();
  assert.equal(authoritative.staff.candidates.length, 3);
  assert.deepEqual(authoritative.staff, predicted.staff, 'Bewerber (Namen, Werte, IDs) identisch');
  assert.deepEqual(authoritative.company, predicted.company);
});

test('Client-Modus: Abfragen werden nicht weitergeleitet, Store-Aktionen schon, Funktionsargumente als Teilbereich', () => {
  fresh();
  const calls: ForwardedCall[] = [];
  setForwarder((c) => calls.push(c));
  wrapStoreActions();
  // reine Abfrage → keine Weiterleitung
  const q = wrapExport('wholesale/wholesale', 'shippingFor', (src: string, sub: number) => (src === 'sofort' ? 0 : sub));
  q('sofort', 10);
  assert.equal(calls.length, 0);
  // Store-Aktion aus der Oberfläche (z. B. Lager) → weitergeleitet
  gameStore.getState().addInventory('ssd-500', 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, 'store.addInventory');
  assert.deepEqual(calls[0].changed, ['inventory']);
  // Aufruf mit Funktionsargument → Teilbereiche übertragen
  gameStore.getState().updateLab(() => {});
  gameStore.getState().updateFleet((f) => void f.vehicles.push({ id: 'v-test', type: 'kombi', bought: 1, km: 0, cargo: [] } as never));
  const last = calls.at(-1)!;
  assert.equal(last.fn, 'core.applyState');
  assert.ok((last.args[0] as Record<string, unknown>).fleet);
  // UI-Zustand (Modus) wird nie weitergeleitet
  const n = calls.length;
  gameStore.getState().setMode('manage');
  assert.equal(calls.length, n);
  setForwarder(null);

  // Kern übernimmt nur bekannte Teilbereiche
  assert.throws(() => execute({ fn: 'core.applyState', args: [{ mode: 'x' }] }), /Keine gültigen/);
  assert.deepEqual(execute({ fn: 'core.applyState', args: [{ notes: 'Hallo', mode: 'menu' }] }), ['notes']);
  assert.equal(gameStore.getState().notes, 'Hallo');
  assert.equal(isPlainData([1, 'a', { b: [true, null] }]), true);
  assert.equal(isPlainData([() => 1]), false);
  assert.equal(isPlainData([new Map()]), false);
});

test('Spielstand-Übernahme: Version 1 (Web) → Version 2 (Kern) und zurück, ungültige Dateien abgelehnt', () => {
  fresh();
  gameStore.getState().addTransaction(1234, 'Export-Test', 'income');
  const v1 = { version: 1, savedAt: 1700000000000, state: gameStore.getState().snapshot(), player: { x: 3, y: 1.7, z: 4, yaw: 1, pitch: 0 } };
  assert.deepEqual(validateSave(v1), []);
  const v2 = convertSave(JSON.parse(JSON.stringify(v1)));
  assert.equal(v2.version, 2);
  // Außenwelt A7: Die Three.js-Welt ist die einzige Spielwelt – ihre Position bleibt erhalten
  assert.deepEqual(v2.player, { world: 'web', position: [3, 1.7, 4], rotation: 1, pitch: 0, vehicleId: null }, 'Position der Three.js-Welt übernommen');
  assert.equal(convertSave({ ...JSON.parse(JSON.stringify(v1)), player: null }).player, null, 'ohne Position → Start am Eingang');
  assert.equal(v2.state.company.money, v1.state.company.money);
  assert.deepEqual(validateSave(v2), []);
  assert.throws(() => convertSave({ version: 3, state: {} }), /Version/);
  assert.throws(() => convertSave({ version: 1, state: { company: {} } }), /unvollständig/);

  const spawn = { x: 4.5, y: 0, z: 1.4, yaw: Math.PI, pitch: 0 };
  // Web-Version liest Version 1 (mit Position) und Version 2 (Position der Three.js-Welt; Godot-Pose → Eingang)
  assert.deepEqual(parseSaveFile('﻿' + JSON.stringify(v1), spawn).player, v1.player);
  const back = parseSaveFile(JSON.stringify(v2), spawn);
  assert.deepEqual(back.player, v1.player);
  const godotPose = { ...v2, player: { world: 'godot', position: [9, 0, 9], rotation: 0, vehicleId: null } };
  assert.deepEqual(parseSaveFile(JSON.stringify(godotPose), spawn).player, spawn);
  assert.equal(playerFromPose({ world: 'web', position: [1, Number.NaN, 2], rotation: 0 }), null);
  assert.equal(back.state.company.money, v1.state.company.money);
  assert.throws(() => parseSaveFile('kein json', spawn), /kein JSON/);
  assert.throws(() => parseSaveFile(JSON.stringify({ version: 1, state: { time: { day: 1 } } }), spawn), /unvollständig/);
});

test('Protokoll-Schema: gültige und ungültige Nachrichten', () => {
  const clock = { day: 1, minute: 480, running: false, timeScale: 1 };
  const ok = [
    { type: 'hello', role: 'godot', protocol: 1, token: 'x' },
    { type: 'call', id: 3, fn: 'store.addInventory', args: ['ssd-500', -1] },
    { type: 'call', id: 4, fn: 'repair/devices.performRepair', args: ['d1'], rand: [0.5], now: 1 },
    { type: 'result', id: 3, ok: true, value: null },
    { type: 'patch', rev: 2, changes: { inventory: {} }, clock },
    // G11: Patch ohne Teilbereiche = nur die Uhr hat sich geändert
    { type: 'patch', rev: 2, changes: {}, clock },
    { type: 'clock', running: true },
    { type: 'pose', position: [1, 0, 2], rotation: 0.5, vehicleId: null },
    { type: 'resync' },
    { type: 'event', name: 'notify', data: { text: 'x' } },
  ];
  for (const m of ok) assert.deepEqual(validateMessage(m), [], JSON.stringify(m));
  const bad = [
    { type: 'hello', role: 'godot', protocol: 2, token: 'x' },
    { type: 'call', id: 1, fn: 'kein name' },
    { type: 'patch', rev: 1, changes: 'alles', clock },
    { type: 'pose', position: [1, 2], rotation: 0 },
    { type: 'unbekannt' },
  ];
  for (const m of bad) assert.notDeepEqual(validateMessage(m), [], JSON.stringify(m));
});

test('Kein Systemmodul merkt sich Math.random beim Laden (sonst kann der Kern den Zufall nicht nachspielen)', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts') && !p.includes('audio')) {
        readFileSync(p, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (/^(export\s+)?(const|let|var)\s+\w+\s*=\s*Math\.random\s*;/.test(line)) offenders.push(`${p}:${i + 1}`);
          });
      }
    }
  };
  walk('src/systems');
  walk('src/data');
  assert.deepEqual(offenders, []);
});
