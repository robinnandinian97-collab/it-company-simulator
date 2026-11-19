import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import type { DeviceSpec, Visit } from '@/types/domain';
import {
  ACCESSORIES,
  BENCH,
  COUNTER_SPOTS,
  DAMAGES,
  FAULTS,
  TESTS,
  deviceWhere,
  faultsFor,
  finishDesktopRepair,
  generateDeviceSpec,
  performRepair,
  processDevices,
  runDeviceTest,
  setDiagnosis,
  startDesktopRepair,
} from '@/systems/repair/devices';
import { intakeVisit, pickupVisit, processVisitors } from '@/systems/reception/visitors';
import { processAppointments } from '@/systems/reception/appointments';
import { taskStates } from '@/systems/tickets/tickets';
import { newBuild, osRequirements, runStressTest } from '@/systems/pcbuild/rules';
import { officeDevice } from '@/systems/tickets/scenarios';

const st = () => gameStore.getState();
const abs = () => (st().time.day - 1) * 1440 + st().time.minute;
function fresh(): void {
  st().newGame();
  st().setMode('playing');
}
function setTime(day: number, minute: number): void {
  st().advanceMinutes((day - 1) * 1440 + minute - abs());
}
/** Kunde mit genau diesem Gerät steht vor der Tür */
function customerWith(device: DeviceSpec, customerId = 'kanzlei-becker'): Visit {
  const day = st().time.day;
  const v: Visit = { id: `dv-${day}-${st().time.minute}`, day, minute: st().time.minute, customerId, concern: 'reparatur', status: 'angekuendigt', device };
  st().updateVisitors((vs) => {
    vs.list = [v];
    vs.generatedUntil = day;
  });
  processVisitors();
  return st().visitors.list.find((x) => x.id === v.id)!;
}
const spec = (over: Partial<DeviceSpec>): DeviceSpec => ({
  type: 'laptop',
  manufacturer: 'Lenovo',
  model: 'ThinkPad E14 Gen 4',
  serial: 'LE12345678',
  fault: 'ssd',
  damages: ['kratzer'],
  accessories: ['netzteil'],
  wishDays: 2,
  ...over,
});
const form = (s: DeviceSpec, over: Partial<{ description: string; damages: string[]; accessories: string[]; dueDay: number }> = {}) => ({
  description: 'Startet nicht mehr, Reparaturschleife.',
  damages: s.damages,
  accessories: s.accessories,
  priority: 'normal' as const,
  dueDay: st().time.day + 2,
  ...over,
});
const place = (id: string, x: number, y: number, z: number) => st().setItemLocation(id, { loc: 'world', x, y, z, ry: 0 });
const toBench = (id: string) => place(id, BENCH.x, BENCH.y, BENCH.z);
const device = (i = 0) => st().devices.list[i];
const ticketOf = (id: string) => st().tickets.find((t) => t.id === id)!;

test('Gerät des Kunden: reproduzierbar, Fehler passt zum Gerätetyp, Schäden/Zubehör gültig', () => {
  for (let i = 0; i < 200; i++) {
    const a = generateDeviceSpec(`v-${i}`);
    assert.deepEqual(generateDeviceSpec(`v-${i}`), a);
    assert.ok(FAULTS[a.fault].types.includes(a.type), `${a.type}/${a.fault}`);
    assert.ok(a.damages.every((d) => DAMAGES[a.type].some((x) => x.id === d)));
    assert.ok(a.accessories.every((d) => ACCESSORIES[a.type].some((x) => x.id === d)));
  }
  const types = new Set(Array.from({ length: 200 }, (_, i) => generateDeviceSpec(`x-${i}`).type));
  assert.deepEqual([...types].sort(), ['desktop', 'laptop', 'printer']);
});

test('Annahme: Protokoll → Reparaturticket (in Bearbeitung) + Gerät an der Theke, keine Doppelannahme', () => {
  fresh();
  setTime(2, 10 * 60);
  const s0 = spec({});
  const v = customerWith(s0);
  assert.equal(v.status, 'wartet');
  const tickets0 = st().tickets.length;
  assert.match(intakeVisit(v.id, form(s0, { description: 'kurz' }))!, /Fehlerbeschreibung/);
  assert.equal(st().tickets.length, tickets0, 'unvollständiges Protokoll erzeugt kein Ticket');

  assert.equal(intakeVisit(v.id, form(s0)), null);
  assert.equal(st().devices.list.length, 1);
  const d = device();
  const t = ticketOf(d.ticketId);
  assert.equal(t.deviceId, d.id);
  assert.equal(t.kind, 'repair');
  assert.equal(t.status, 'in_bearbeitung');
  assert.equal(t.deadline, (st().time.day + 2 - 1) * 1440 + 17 * 60);
  assert.deepEqual(t.causes!.map((c) => c.id).sort(), faultsFor('laptop').sort());
  assert.equal(t.correctCause, 'ssd');
  assert.equal(d.stage, 'angenommen');
  assert.ok(d.intake.damagesOk && d.intake.accessoriesOk);
  const loc = st().items[d.id];
  assert.ok(loc?.loc === 'world' && loc.x === COUNTER_SPOTS[0][0], 'Gerät liegt an der Theke');
  assert.equal(deviceWhere(st(), d.id), 'reception');
  assert.equal(st().pcBuild, null, 'kein virtuelles Gerät am Montageplatz');

  // zweite Annahme für denselben Besuch: nicht möglich
  assert.ok(intakeVisit(v.id, form(s0)));
  assert.equal(st().devices.list.length, 1);
  assert.equal(st().visitors.list[0].status, 'angenommen');
});

test('Status folgt dem Ort; Diagnose nur am Montageplatz; gleiche Symptome bei SSD- und Windows-Fehler', () => {
  fresh();
  setTime(2, 10 * 60);
  const s0 = spec({ fault: 'windows' });
  intakeVisit(customerWith(s0).id, form(s0));
  const d = device();
  place(d.id, 20, 0, 12); // Boden der Werkstatt
  processDevices();
  assert.equal(device().stage, 'diagnose');
  assert.ok('error' in runDeviceTest(d.id, 'power'), 'nur auf dem Montageplatz');
  toBench(d.id);
  const t0 = abs();
  const r = runDeviceTest(d.id, 'power');
  assert.ok('result' in r);
  assert.equal(abs() - t0, TESTS.laptop.power.minutes);
  assert.equal(device().stage, 'bearbeitung');
  assert.equal(TESTS.laptop.power.result.ssd, TESTS.laptop.power.result.windows, 'Einschalten allein verrät die Ursache nicht');
  assert.notEqual(TESTS.laptop.boot.result.ssd, TESTS.laptop.boot.result.windows);
  assert.deepEqual(taskStates(ticketOf(d.ticketId)).slice(0, 3), [true, false, false]);
});

test('Ersatzteil fehlt → wartet auf Ersatzteile; Lieferung → weiter; Reparatur verbraucht und berechnet das Teil', () => {
  fresh();
  setTime(2, 10 * 60);
  const s0 = spec({ fault: 'ssd' });
  intakeVisit(customerWith(s0).id, form(s0));
  const d = device();
  toBench(d.id);
  processDevices();
  runDeviceTest(d.id, 'uefi');
  st().addInventory('ssd-500', -(st().inventory['ssd-500'] ?? 0));
  assert.equal(setDiagnosis(d.id, 'ssd'), null);
  assert.equal(device().stage, 'ersatzteile');
  assert.ok('error' in performRepair(d.id));
  st().addInventory('ssd-500', 1);
  processDevices();
  assert.equal(device().stage, 'bearbeitung');
  const r = performRepair(d.id);
  assert.ok('ok' in r && r.ok);
  assert.equal(device().stage, 'repariert');
  assert.equal(st().inventory['ssd-500'], 0);
  const t = ticketOf(d.ticketId);
  assert.deepEqual(t.partsUsed, ['ssd-500']);
  assert.ok(t.repairedAt);
});

test('Falsche Diagnose: Fehler bleibt, Zeit verloren, unnötiges Teil wird nicht berechnet', () => {
  fresh();
  setTime(2, 10 * 60);
  const s0 = spec({ fault: 'driver' });
  intakeVisit(customerWith(s0).id, form(s0));
  const d = device();
  toBench(d.id);
  runDeviceTest(d.id, 'power');
  st().addInventory('lap-wlan', 1);
  setDiagnosis(d.id, 'network');
  const r = performRepair(d.id);
  assert.ok('ok' in r && !r.ok);
  assert.equal(device().stage, 'bearbeitung');
  assert.equal(device().failedAttempts, 1);
  assert.equal(device().diagnosis, undefined);
  assert.deepEqual(ticketOf(d.ticketId).partsUsed ?? [], []);
  setDiagnosis(d.id, 'driver');
  assert.ok('ok' in performRepair(d.id));
  assert.equal(device().stage, 'repariert');
});

test('Abholung: Gerät zum Empfang → Kunde benachrichtigt, Termin; Übergabe nur mit Gerät; Bezahlung bucht Umsatz', () => {
  fresh();
  setTime(2, 10 * 60);
  processAppointments();
  const s0 = spec({ type: 'printer', manufacturer: 'Brother', model: 'MFC-L2750DW', fault: 'paperjam', damages: [], accessories: ['kabel'] });
  intakeVisit(customerWith(s0, 'praxis-yilmaz').id, form(s0));
  const d = device();
  toBench(d.id);
  runDeviceTest(d.id, 'feed');
  st().addInventory('prn-rollers', 1);
  setDiagnosis(d.id, 'paperjam');
  performRepair(d.id);
  assert.equal(device().stage, 'repariert');

  // zurück an die Theke → bereit zur Abholung, Kunde benachrichtigt, Abholtermin im Kalender
  const mails = st().inbox.length;
  place(d.id, ...COUNTER_SPOTS[1]);
  processDevices();
  processDevices();
  assert.equal(device().stage, 'abholbereit');
  assert.equal(st().inbox.length, mails + 1, 'genau eine Benachrichtigung');
  const apt = st().appointments.list.find((a) => a.concern === 'abholung' && a.ticketId === d.ticketId)!;
  assert.ok(apt, 'Abholtermin');

  // Kunde kommt zum Termin
  setTime(apt.day, apt.minute);
  processAppointments();
  processVisitors();
  processVisitors();
  const visit = st().visitors.list.find((v) => v.appointmentId === apt.id)!;
  assert.equal(visit.status, 'wartet');
  assert.equal(visit.ticketId, d.ticketId);

  // Gerät liegt nicht am Empfang → keine Übergabe
  place(d.id, 20, 0, 12);
  assert.match(pickupVisit(visit.id, 'paperjam')!, /nicht am Empfang/);
  place(d.id, ...COUNTER_SPOTS[1]);
  assert.match(pickupVisit(visit.id, null)!, /Ursache/);

  const money = st().company.money;
  assert.equal(pickupVisit(visit.id, 'paperjam'), null);
  const t = ticketOf(d.ticketId);
  assert.equal(t.status, 'geloest');
  assert.equal(t.closed!.causeCorrect, true);
  assert.ok(t.closed!.paid > 0);
  assert.equal(st().company.money, money + t.closed!.paid, 'Umsatz gebucht');
  assert.ok(st().company.transactions.some((x) => x.label.includes(t.number) && x.amount === t.closed!.paid));
  assert.equal(device().stage, 'abgeschlossen');
  assert.equal(st().items[d.id].loc, 'gone');
  assert.equal(visit.customerId, d.customerId);
});

test('Unvollständiges Annahmeprotokoll: Reklamation bei der Rückgabe (Kulanz 15 %)', () => {
  fresh();
  setTime(2, 10 * 60);
  const s0 = spec({ fault: 'driver', damages: ['display'] });
  intakeVisit(customerWith(s0).id, form(s0, { damages: [] }));
  const d = device();
  assert.equal(d.intake.damagesOk, false);
  const before = ticketOf(d.ticketId).reward.money;
  toBench(d.id);
  runDeviceTest(d.id, 'devmgr');
  setDiagnosis(d.id, 'driver');
  performRepair(d.id);
  place(d.id, ...COUNTER_SPOTS[0]);
  processDevices();
  st().updateVisitors((vs) => {
    vs.list.push({ id: 'pick', day: st().time.day, minute: st().time.minute, customerId: d.customerId, concern: 'abholung', status: 'empfang', ticketId: d.ticketId, leaveAt: abs() + 30 });
  });
  assert.equal(pickupVisit('pick', 'driver'), null);
  assert.equal(ticketOf(d.ticketId).reward.money, Math.round((before * 0.85) / 5) * 5);
});

test('Speichern/Laden: Gerät, Ort und Status bleiben erhalten, nichts wird doppelt angelegt', () => {
  fresh();
  setTime(2, 10 * 60);
  const s0 = spec({});
  intakeVisit(customerWith(s0).id, form(s0));
  const d = device();
  place(d.id, 20.5, 0, 13.1);
  processDevices();
  const saved = JSON.parse(JSON.stringify(st().snapshot()));
  st().hydrate(JSON.parse(JSON.stringify(saved)));
  st().setMode('playing');
  processDevices();
  processVisitors();
  assert.equal(st().devices.list.length, 1);
  assert.deepEqual(st().devices.list[0], { ...d, stage: 'diagnose' });
  assert.deepEqual(st().items[d.id], { loc: 'world', x: 20.5, y: 0, z: 13.1, ry: 0 });
  assert.equal(st().tickets.filter((t) => t.deviceId === d.id).length, 1);
  // älterer Spielstand ohne Geräte
  const old = JSON.parse(JSON.stringify(saved));
  delete old.devices;
  st().hydrate(old);
  assert.deepEqual(st().devices, { list: [], seq: 0 });
});

test('Desktop-PC: PC-Montage mit Kundenteilen und Defekt; Fertigmeldung setzt „Reparatur abgeschlossen“', () => {
  fresh();
  setTime(2, 10 * 60);
  const s0 = spec({ type: 'desktop', manufacturer: 'HP', model: 'ProDesk 400 G7', fault: 'ssd', damages: [], accessories: ['kabel'] });
  intakeVisit(customerWith(s0).id, form(s0));
  const d = device();
  assert.ok(startDesktopRepair(d.id), 'nur auf dem Montageplatz');
  toBench(d.id);
  assert.equal(startDesktopRepair(d.id), null);
  const b = st().pcBuild!;
  assert.equal(b.ticketId, d.ticketId);
  assert.equal(b.osOn, null, 'Windows startet nicht');
  assert.equal(b.defects?.m20, true);
  assert.equal(b.owner?.m20, 'customer');
  assert.equal(device().stage, 'bearbeitung');
  st().setPcBuild(null);
  finishDesktopRepair({ ...b, defects: {} }, ['ssd-1tb']);
  assert.equal(device().stage, 'repariert');
  assert.deepEqual(ticketOf(d.ticketId).partsUsed, ['ssd-1tb']);
});

test('PC-Regeln: Installation auf defekter SSD scheitert, verstaubter Kühler fällt im Belastungstest durch', () => {
  const b = newBuild('t', 1);
  b.parts = officeDevice();
  b.bios = { bootMode: 'uefi', secureBoot: true, tpm: true, xmp: false, bootFirst: 'usb' };
  assert.ok(osRequirements(b, 'm20').ok);
  b.defects = { m20: true };
  assert.equal(osRequirements(b, 'm20').ok, false);
  b.defects = {};
  b.osOn = 'm20';
  assert.ok(runStressTest(b).passed);
  b.defects = { cooler: true };
  const rep = runStressTest(b);
  assert.equal(rep.passed, false);
  assert.match(rep.lines[0].text, /verstaubt/);
});
