import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import { SCENARIOS } from '@/systems/tickets/scenarios';
import { acceptTicket, createTicket, markSolved, previewInvoice, scenarioAvailable } from '@/systems/tickets/tickets';
import { monthlyFixedRows } from '@/systems/economy/finance';
import { sitePose } from '@/data/fleet';
import { HARDWARE } from '@/data/hardware';
import {
  buyVehicle,
  distanceKm,
  loadItem,
  parkVehicle,
  missingFor,
  performOnsiteRepair,
  projectHere,
  runOnsiteTest,
  setOnsiteDiagnosis,
  startWork,
  submitReport,
  travel,
  tripInfo,
  unloadItem,
} from '@/systems/field/fieldservice';

const st = () => gameStore.getState();
const abs = () => (st().time.day - 1) * 1440 + st().time.minute;
function fresh(level = 4): void {
  st().newGame();
  st().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, level, reputation: 50, money: 200000 } }));
}
const stock = (...ids: string[]) => ids.forEach((id) => st().addInventory(id, 3));
const veh = () => st().fleet.vehicles[0];
/** Auftrag anlegen und annehmen; Gerätefehler bei Bedarf festlegen */
function job(scenario: string, customer = 'kanzlei-becker', fault?: string) {
  const t = createTicket(scenario, customer, true)!;
  if (fault) st().updateTicket(t.id, (x) => void (x.onsite!.fault = fault as never));
  if (fault) st().updateTicket(t.id, (x) => void (x.correctCause = fault));
  assert.equal(acceptTicket(t.id), null);
  return st().tickets.find((x) => x.id === t.id)!;
}

test('Fahrzeuge: Stufe, Kapital, zwei Stellplätze; laufende Kosten in den Monatskosten', () => {
  fresh(1);
  assert.match(buyVehicle('servicewagen')!, /stufe 2/i);
  fresh(4);
  const money = st().company.money;
  assert.equal(buyVehicle('servicewagen'), null);
  assert.equal(st().company.money, money - 18900);
  assert.equal(buyVehicle('it-transporter'), null);
  assert.match(buyVehicle('transporter')!, /parkplatz ist voll/i);
  const v = st().fleet.vehicles;
  assert.notEqual(`${v[0].x}|${v[0].z}`, `${v[1].x}|${v[1].z}`, 'verschiedene Stellplätze');
  assert.ok(monthlyFixedRows(st()).some((r) => r.label.startsWith('Fahrzeuge (2)') && r.amount === 260 + 520));
});

test('Beladen: aus dem Firmenlager ins Fahrzeug und zurück, Stauraum begrenzt, nur auf dem Firmenparkplatz', () => {
  fresh();
  buyVehicle('servicewagen');
  stock('tool-kit');
  const inv = st().inventory['tool-kit'];
  assert.equal(loadItem(veh().id, 'tool-kit', 2), null);
  assert.equal(st().inventory['tool-kit'], inv - 2);
  assert.equal(veh().inventory['tool-kit'], 2);
  assert.equal(unloadItem(veh().id, 'tool-kit', 1), null);
  assert.equal(st().inventory['tool-kit'], inv - 1);
  st().addInventory('net-patch', 20);
  assert.match(loadItem(veh().id, 'net-patch', 12)!, /Stauraum/);
  st().updateFleet((f) => void (f.vehicles[0].at = 'kanzlei-becker'));
  assert.match(loadItem(veh().id, 'net-patch', 1)!, /Firmenparkplatz/);
});

test('Außendienstaufträge: nur mit Fahrzeug, mit Standort, Werkzeug, Material und Zeitaufwand', () => {
  fresh();
  const onsite = SCENARIOS.filter((sc) => sc.kind === 'onsite');
  assert.equal(onsite.length, 8);
  assert.ok(onsite.every((sc) => !scenarioAvailable(st(), sc)), 'ohne Fahrzeug keine Außendienstaufträge');
  const t0 = createTicket('os-hardware', 'kanzlei-becker', true)!;
  assert.match(acceptTicket(t0.id)!, /Firmenfahrzeug/);
  buyVehicle('servicewagen');
  assert.ok(onsite.some((sc) => scenarioAvailable(st(), sc)));
  for (const sc of onsite) {
    const t = createTicket(sc.id, 'steuer-wagner', true)!;
    const j = t.onsite!;
    assert.ok(j.station && j.tools.length && j.minutes > 0, sc.id);
    if (j.work === 'device') assert.ok(t.causes?.some((c) => c.id === j.fault), `${sc.id}: Ursachen je Gerätefehler`);
    if (j.work === 'lab') assert.ok(j.labTask);
    if (j.work === 'server') assert.ok(j.srvTask);
  }
});

test('Fahrt: Spielzeit und Kosten, Ankunft startet die Arbeitszeit; Entfernungen', () => {
  fresh();
  buyVehicle('transporter');
  const t = job('os-drucker', 'rhein-logistik');
  assert.equal(distanceKm('office', 'rhein-logistik'), 14);
  assert.equal(distanceKm('rhein-logistik', 'kanzlei-becker'), 14 - 6 + 4);
  const trip = tripInfo(veh(), 'rhein-logistik');
  const [t0, money] = [abs(), st().company.money];
  assert.equal(travel(veh().id, 'rhein-logistik', sitePose('rhein-logistik')), null);
  assert.equal(abs() - t0, trip.minutes);
  assert.equal(Math.round((money - st().company.money) * 100) / 100, trip.cost);
  assert.deepEqual(st().field, { at: 'rhein-logistik', vehicleId: veh().id });
  assert.equal(veh().at, 'rhein-logistik');
  assert.equal(veh().km, 14);
  assert.equal(st().tickets.find((x) => x.id === t.id)!.onsite!.arrivedAt, abs());
});

test('Gerät vor Ort: Werkzeug nötig, Diagnose, Ersatzteil aus dem Fahrzeug, Bericht und Rechnung', () => {
  fresh();
  buyVehicle('servicewagen');
  const t = job('os-hardware', 'kanzlei-becker', 'psu');
  assert.match('error' in startWork(t.id) ? (startWork(t.id) as { error: string }).error : '', /vor Ort/);
  travel(veh().id, 'kanzlei-becker', sitePose('kanzlei-becker'));
  assert.match((startWork(t.id) as { error: string }).error, /Werkzeug/);
  // zurück, laden, wieder hin
  travel(veh().id, 'office', { x: 12.6, z: -1.9, heading: 0 });
  stock('tool-kit', 'psu-450');
  loadItem(veh().id, 'tool-kit');
  travel(veh().id, 'kanzlei-becker', sitePose('kanzlei-becker'));
  assert.deepEqual(startWork(t.id), { open: 'device' });
  assert.ok('result' in runOnsiteTest(t.id, 'psutest'));
  assert.equal(setOnsiteDiagnosis(t.id, 'psu'), null);
  assert.match((performOnsiteRepair(t.id) as { error: string }).error, /nicht im Fahrzeug/);
  // Teil fehlt → zurückfahren und laden
  travel(veh().id, 'office', { x: 12.6, z: -1.9, heading: 0 });
  loadItem(veh().id, 'psu-450');
  travel(veh().id, 'kanzlei-becker', sitePose('kanzlei-becker'));
  const r = performOnsiteRepair(t.id);
  assert.ok('ok' in r && r.ok);
  assert.equal(veh().inventory['psu-450'] ?? 0, 0, 'Teil verbraucht');
  let tk = st().tickets.find((x) => x.id === t.id)!;
  assert.ok(tk.solved);
  assert.match((submitReport(t.id, null, '') as { error: string }).error, /Diagnose/);
  const money = st().company.money;
  const inv = previewInvoice({ ...tk, partsUsed: tk.onsite!.partsUsed });
  const res = submitReport(t.id, 'psu', 'Netzteil getauscht');
  assert.ok('paid' in res);
  tk = st().tickets.find((x) => x.id === t.id)!;
  assert.equal(tk.status, 'geloest');
  assert.equal(tk.closed!.causeCorrect, true);
  assert.deepEqual(tk.partsUsed, ['psu-450']);
  assert.equal(res.paid, inv.total);
  assert.ok(inv.parts === HARDWARE['psu-450'].price);
  assert.equal(st().company.money, money + res.paid);
  assert.equal(tk.onsite!.report!.confirmedBy, 'Dr. Jonas Becker');
  assert.ok(tk.onsite!.report!.minutes > 0);
  assert.ok(tk.onsite!.log.length >= 3);
});

test('Netzwerk vor Ort: Kundenprojekt im Netzwerk-Labor nur beim Kunden; Material beim Abschluss verbraucht', () => {
  fresh();
  buyVehicle('servicewagen');
  stock('tool-cabletester', 'tool-laptop', 'net-patch');
  loadItem(veh().id, 'tool-cabletester');
  loadItem(veh().id, 'tool-laptop');
  const t = job('os-netzstoerung', 'steuer-wagner');
  assert.deepEqual(missingFor(veh(), t.onsite!).parts, ['net-patch']);
  travel(veh().id, 'steuer-wagner', sitePose('steuer-wagner'));
  assert.deepEqual(startWork(t.id), { open: 'netlab' });
  assert.equal(st().lab.project?.ticketId, t.id);
  assert.equal(projectHere(t.id), true);
  // Netzwerk-Labor meldet „alle Ziele erfüllt“
  markSolved(t.id);
  assert.match((submitReport(t.id, 'config', '') as { error: string }).error, /fehlt Material/);
  // Zurückfahren, Material holen: am Firmensitz ist das Projekt gesperrt
  travel(veh().id, 'office', { x: 12.6, z: -1.9, heading: 0 });
  assert.equal(projectHere(t.id), false);
  loadItem(veh().id, 'net-patch');
  travel(veh().id, 'steuer-wagner', sitePose('steuer-wagner'));
  const res = submitReport(t.id, 'config', '');
  assert.ok('paid' in res);
  assert.equal(veh().inventory['net-patch'] ?? 0, 0);
  assert.equal(st().lab.project, null, 'Projekt nach Abschluss entfernt');
});

test('Speichern/Laden: Fahrzeuge mit Ladung, Standort und Einsatzstand; alte Spielstände ohne Fuhrpark', () => {
  fresh();
  buyVehicle('servicewagen');
  stock('tool-kit');
  loadItem(veh().id, 'tool-kit');
  const t = job('os-hardware', 'kanzlei-becker', 'ram');
  travel(veh().id, 'kanzlei-becker', sitePose('kanzlei-becker'));
  const saved = JSON.parse(JSON.stringify(st().snapshot()));
  const before = JSON.stringify([st().fleet, st().field, st().tickets.find((x) => x.id === t.id)]);
  st().hydrate(JSON.parse(JSON.stringify(saved)));
  assert.equal(JSON.stringify([st().fleet, st().field, st().tickets.find((x) => x.id === t.id)]), before);
  const old = JSON.parse(JSON.stringify(saved));
  delete old.fleet;
  delete old.field;
  st().hydrate(old);
  assert.deepEqual(st().fleet, { vehicles: [], seq: 0 });
  assert.deepEqual(st().field, { at: 'office', vehicleId: null });
});

test('Godot-Welt: Fahrzeug abstellen speichert nur Position/Ausrichtung, ungültige Werte abgelehnt', () => {
  fresh();
  buyVehicle('transporter');
  const id = veh().id;
  const at = veh().at;
  assert.equal(parkVehicle(id, 69.314, -16.02, 7.0), null);
  assert.equal(veh().x, 69.31);
  assert.equal(veh().z, -16.02);
  assert.ok(Math.abs(veh().heading - Math.atan2(Math.sin(7), Math.cos(7))) < 1e-3, 'Winkel normalisiert');
  assert.equal(veh().at, at, 'Standort unverändert');
  assert.match(parkVehicle(id, Number.NaN, 0, 0)!, /ungültig/i);
  assert.match(parkVehicle(id, 1e6, 0, 0)!, /außerhalb/i);
  assert.match(parkVehicle('veh-999', 1, 1, 0)!, /nicht gefunden/i);
});
