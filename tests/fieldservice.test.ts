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
  arriveVehicle,
  beginVisit,
  benchInfo,
  departVehicle,
  doorbell,
  hasWorkshop,
  returnOnsiteDevice,
  storeDeviceInVehicle,
  takeDeviceFromVehicle,
  takeOnsiteDevice,
  vehicleCargo,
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

test('Godot-Welt: Abfahrt → unterwegs, Ankunft ohne Zeitsprung, Kosten nach gefahrener Strecke, Arbeitsbeginn', () => {
  fresh();
  buyVehicle('transporter');
  const id = veh().id;
  stock('tool-kit');
  assert.equal(loadItem(id, 'tool-kit'), null);
  const t = job('os-drucker', 'rhein-logistik');
  for (const tool of t.onsite!.tools) if (!veh().inventory[tool]) (stock(tool), assert.equal(loadItem(id, tool), null));
  assert.equal(departVehicle(id), null);
  assert.equal(veh().at, 'unterwegs');
  assert.deepEqual(st().field, { at: 'unterwegs', vehicleId: id });
  assert.match(loadItem(id, 'tool-kit')!, /firmenparkplatz/i, 'unterwegs nicht beladbar');
  assert.ok('error' in startWork(t.id), 'Arbeit erst nach Ankunft');
  assert.equal(departVehicle(id), null, 'erneute Abfahrt ist harmlos');
  const money = st().company.money;
  const minute = abs();
  // 572 m in der verkleinerten Stadt = 14,3 km
  assert.equal(arriveVehicle(id, 'rhein-logistik', 572), null);
  assert.equal(abs(), minute, 'kein Zeitsprung');
  assert.equal(veh().at, 'rhein-logistik');
  assert.equal(veh().km, 14.3);
  assert.equal(Math.round((money - st().company.money) * 100) / 100, Math.round(14.3 * 0.34 * 100) / 100);
  assert.deepEqual(st().field, { at: 'rhein-logistik', vehicleId: id });
  const tk = st().tickets.find((x) => x.id === t.id)!;
  assert.equal(tk.onsite!.arrivedAt, minute, 'Arbeitszeit beginnt mit der Ankunft');
  assert.ok(tk.onsite!.log.some((l) => l.includes('14,3 km')));
  assert.ok(!('error' in startWork(t.id)), 'Arbeit vor Ort möglich');
  // Fehlerfälle
  assert.match(arriveVehicle(id, 'rhein-logistik', 10)!, /bereits/);
  assert.match(arriveVehicle(id, 'mond', 10)!, /unbekannt/i);
  assert.match(arriveVehicle(id, 'office', -5)!, /ungültig/i);
  assert.match(arriveVehicle('veh-x', 'office', 5)!, /nicht gefunden/i);
  // Rückfahrt: Obergrenze 60 km je Fahrt
  departVehicle(id);
  const before = st().company.money;
  assert.equal(arriveVehicle(id, 'office', 1e6), null);
  assert.equal(veh().at, 'office');
  assert.equal(Math.round((before - st().company.money) * 100) / 100, Math.round(60 * 0.34 * 100) / 100);
});

test('Kundenbesuch (Phase 8): Klingeln liefert Gesprächsdaten, Auftrag startet erst nach Ankunft mit Werkzeug', () => {
  fresh();
  buyVehicle('transporter');
  const id = veh().id;
  const t = job('os-drucker', 'rhein-logistik');
  // Klingeln ohne Ankunft: Kunde öffnet, vermisst aber den Firmenwagen; kein Start möglich
  const before = doorbell('rhein-logistik');
  assert.ok(!('error' in before));
  if ('error' in before) return;
  assert.equal(before.arrived, false);
  assert.equal(before.contact, 'Sabine Kerkhoff');
  assert.equal(before.role, 'IT-Leitung');
  assert.match(before.greeting, /Firmenwagen/);
  assert.equal(before.jobs.length, 1);
  assert.equal(before.jobs[0].ticketId, t.id);
  assert.ok(before.jobs[0].problem.length > 10 && !before.jobs[0].problem.includes(':'), 'Anliegen in Kundenworten ohne Namensvorsatz');
  assert.equal(before.jobs[0].station, 'Netzwerkdrucker');
  assert.match((beginVisit(t.id) as { error: string }).error, /Firmenwagen/);
  // Ankunft ohne Werkzeug: Klingeln nennt das fehlende Werkzeug, Start wird abgelehnt
  departVehicle(id);
  arriveVehicle(id, 'rhein-logistik', 500);
  const missing = doorbell('rhein-logistik');
  assert.ok(!('error' in missing) && missing.arrived && missing.jobs[0].missingTools.length > 0);
  assert.match((beginVisit(t.id) as { error: string }).error, /Werkzeug/);
  // zurück, Werkzeug laden, wieder hin: Start klappt, Protokoll und Startzeit gesetzt, zweiter Start harmlos
  departVehicle(id);
  arriveVehicle(id, 'office', 500);
  for (const tool of t.onsite!.tools) (stock(tool), assert.equal(loadItem(id, tool), null));
  departVehicle(id);
  arriveVehicle(id, 'rhein-logistik', 500);
  const minute = abs();
  const r = beginVisit(t.id);
  assert.ok(!('error' in r) && r.open === 'device' && r.text.includes(t.number));
  const tk = st().tickets.find((x) => x.id === t.id)!;
  assert.equal(tk.onsite!.startedAt, minute);
  assert.ok(tk.onsite!.log.some((l) => l.startsWith('Geklingelt, von Sabine Kerkhoff empfangen')));
  const logLen = tk.onsite!.log.length;
  assert.ok(!('error' in beginVisit(t.id)));
  assert.equal(st().tickets.find((x) => x.id === t.id)!.onsite!.log.length, logLen, 'kein doppelter Protokolleintrag');
  const after = doorbell('rhein-logistik');
  assert.ok(!('error' in after) && after.jobs[0].started && after.jobs[0].missingTools.length === 0);
  // Kunde ohne Auftrag, unbekannter Kunde
  const none = doorbell('steuer-wagner');
  assert.ok(!('error' in none) && none.jobs.length === 0 && /keinen Termin/.test(none.greeting));
  assert.ok('error' in doorbell('mond'));
  // Begrüßung abhängig von der Zufriedenheit
  st().changeSatisfaction('rhein-logistik', -100);
  const grumpy = doorbell('rhein-logistik');
  st().changeSatisfaction('rhein-logistik', 200);
  const happy = doorbell('rhein-logistik');
  assert.ok(!('error' in grumpy) && !('error' in happy) && grumpy.greeting !== happy.greeting);
});

test('Mobile Werkstatt (Phase 9): Gerät mitnehmen, auf der Arbeitsbank reparieren, Teil aus dem Fahrzeug, zurückgeben, abrechnen', () => {
  fresh();
  buyVehicle('transporter');
  const id = veh().id;
  assert.ok(hasWorkshop(veh()));
  const t = job('os-hardware', 'baeckerei-schmitz', 'ram');
  assert.equal(t.onsite!.work, 'device');
  for (const tool of t.onsite!.tools) (stock(tool), assert.equal(loadItem(id, tool), null));
  const part = 'ram-ddr4-8';
  stock(part);
  assert.equal(loadItem(id, part, 2), null);
  // Ladung für die Regale: Werkzeug und Teile mit Namen
  const cargo = vehicleCargo(id);
  assert.ok(!('error' in cargo) && cargo.items.some((i) => i.id === part && i.count === 2 && !i.tool) && cargo.items.some((i) => i.tool));
  departVehicle(id);
  arriveVehicle(id, 'baeckerei-schmitz', 150);
  // vor dem Gespräch kein Gerät; danach Übergabe
  assert.match(takeOnsiteDevice(t.id)!, /Besprich/);
  assert.ok(!('error' in beginVisit(t.id)));
  const visit = doorbell('baeckerei-schmitz');
  assert.ok(!('error' in visit) && visit.jobs[0].device?.at === 'kunde' && visit.jobs[0].device?.label === 'Desktop-PC');
  assert.equal(takeOnsiteDevice(t.id), null);
  assert.match(takeOnsiteDevice(t.id)!, /bereits/);
  // Prüfen erst auf der Arbeitsbank
  const info0 = benchInfo(t.id);
  assert.ok(!('error' in info0) && !info0.onBench && info0.tests.length > 0);
  if ('error' in info0) return;
  assert.match((runOnsiteTest(t.id, info0.tests[0].id) as { error: string }).error, /Arbeitsbank/);
  // Fahrzeug ohne Werkstatt bzw. an anderem Ort: abgelehnt
  assert.match(storeDeviceInVehicle(t.id, 'veh-x')!, /nicht gefunden/);
  assert.equal(storeDeviceInVehicle(t.id, id), null);
  assert.equal(st().tickets.find((x) => x.id === t.id)!.onsite!.deviceAt, 'fahrzeug');
  // an der Bank: prüfen, falsche Diagnose (Teil nicht berechnet), richtige Diagnose → Teil aus dem Fahrzeug
  assert.ok('result' in runOnsiteTest(t.id, info0.tests[0].id));
  const info1 = benchInfo(t.id);
  assert.ok(!('error' in info1) && info1.onBench && info1.tests[0].done && info1.tests[0].result);
  if ('error' in info1) return;
  const ram = info1.faults.find((f) => f.id === 'ram')!;
  assert.equal(ram.partId, part);
  assert.equal(ram.inVehicle, 2);
  assert.equal(setOnsiteDiagnosis(t.id, 'ram'), null);
  const rep = performOnsiteRepair(t.id);
  assert.ok(!('error' in rep) && rep.ok);
  assert.equal(veh().inventory[part], 1, 'Ersatzteil aus dem Fahrzeug verbraucht');
  // Bericht erst nach Rückgabe
  const solved = doorbell('baeckerei-schmitz');
  assert.ok(!('error' in solved) && solved.jobs[0].solved && solved.jobs[0].causes.length > 0);
  assert.match((submitReport(t.id, 'ram', '') as { error: string }).error, /zurück/);
  assert.match(returnOnsiteDevice(t.id)!, /trägst/);
  assert.equal(takeDeviceFromVehicle(t.id), null);
  assert.equal(returnOnsiteDevice(t.id), null);
  const tk = st().tickets.find((x) => x.id === t.id)!;
  assert.equal(tk.onsite!.deviceAt, 'zurueck');
  assert.ok(tk.onsite!.log.some((l) => l.includes('Arbeitsbank')) && tk.onsite!.log.some((l) => l.includes('zurückgegeben')));
  const paid = submitReport(t.id, 'ram', 'RAM getauscht');
  assert.ok(!('error' in paid) && paid.paid > 0);
  assert.equal(st().tickets.find((x) => x.id === t.id)!.status, 'geloest');
});

test('Mobile Werkstatt: Servicewagen ohne Arbeitsbank; alter Ablauf (Diagnose direkt vor Ort) bleibt möglich', () => {
  fresh();
  buyVehicle('servicewagen');
  const id = veh().id;
  assert.ok(!hasWorkshop(veh()));
  const t = job('os-hardware', 'baeckerei-schmitz', 'ram');
  for (const tool of t.onsite!.tools) (stock(tool), assert.equal(loadItem(id, tool), null));
  departVehicle(id);
  arriveVehicle(id, 'baeckerei-schmitz', 150);
  assert.ok(!('error' in beginVisit(t.id)));
  assert.equal(takeOnsiteDevice(t.id), null);
  assert.match(storeDeviceInVehicle(t.id, id)!, /keine Arbeitsbank/);
  // ohne deviceAt (Web-Version): Prüfschritte direkt möglich
  const t2 = job('os-hardware', 'kanzlei-becker', 'ram');
  departVehicle(id);
  arriveVehicle(id, 'kanzlei-becker', 150);
  const info = benchInfo(t2.id);
  assert.ok(!('error' in info));
  if ('error' in info) return;
  assert.ok('result' in runOnsiteTest(t2.id, info.tests[0].id));
});
