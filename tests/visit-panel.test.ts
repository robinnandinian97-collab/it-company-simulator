import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import { acceptTicket, createTicket } from '@/systems/tickets/tickets';
import {
  arriveVehicle,
  beginVisit,
  benchInfo,
  buyVehicle,
  departVehicle,
  doorbell,
  hasWorkshop,
  loadItem,
  performOnsiteRepair,
  returnOnsiteDevice,
  runOnsiteTest,
  setOnsiteDiagnosis,
  storeDeviceInVehicle,
  submitReport,
  takeDeviceFromVehicle,
  takeOnsiteDevice,
  vehicleHere,
} from '@/systems/field/fieldservice';
import { benchPanel, visitPanel } from '@/world/visitPanel';
import type { InfoPanelData, InfoValues } from '@/types/ui';

/** Außenwelt A4 – Kundendialog an der Haustür und Reparaturfenster der Arbeitsbank, durchgeklickt gegen den Kern. */

const st = () => gameStore.getState();
const CUST = 'baeckerei-schmitz';
const labels = (p: InfoPanelData) => (p.actions ?? []).map((a) => a.label);
const click = (p: InfoPanelData, re: RegExp, vals: InfoValues = {}) => {
  const a = (p.actions ?? []).find((x) => re.test(x.label));
  assert.ok(a, `Knopf ${re} fehlt – vorhanden: ${labels(p).join(' | ')}`);
  return a.onClick(vals);
};
let entered = 0;
const dialog = (handsFree = true): InfoPanelData => {
  const v = doorbell(CUST);
  assert.ok(!('error' in v));
  return visitPanel(v, {
    workshop: hasWorkshop(vehicleHere()),
    handsFree,
    start: (id) => void beginVisit(id),
    enter: () => void entered++,
    takeDevice: (id) => void takeOnsiteDevice(id),
    returnDevice: (id) => void returnOnsiteDevice(id),
    report: (id, cause) => void submitReport(id, cause || null, ''),
  });
};
const bench = (ticketId: string): InfoPanelData => {
  const b = benchInfo(ticketId);
  assert.ok(!('error' in b));
  return benchPanel(b, {
    test: (id) => void runOnsiteTest(ticketId, id),
    diagnose: (f) => void setOnsiteDiagnosis(ticketId, f as never),
    repair: () => void performOnsiteRepair(ticketId),
    takeOff: () => void takeDeviceFromVehicle(ticketId),
  });
};

function setup(vehicle: 'transporter' | 'servicewagen') {
  st().newGame();
  st().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, level: 4, reputation: 50, money: 200000 } }));
  assert.equal(buyVehicle(vehicle), null);
  const vid = st().fleet.vehicles[0].id;
  const t = createTicket('os-hardware', CUST, true)!;
  st().updateTicket(t.id, (x) => {
    x.onsite!.fault = 'ram' as never;
    x.correctCause = 'ram';
  });
  assert.equal(acceptTicket(t.id), null);
  for (const tool of t.onsite!.tools) {
    st().addInventory(tool, 1);
    assert.equal(loadItem(vid, tool), null);
  }
  st().addInventory('ram-ddr4-8', 2);
  assert.equal(loadItem(vid, 'ram-ddr4-8', 2), null);
  return { vid, ticketId: t.id };
}

test('Kundendialog ohne Ankunft: Kunde vermisst den Firmenwagen, Start wird abgelehnt', () => {
  const { ticketId } = setup('transporter');
  const p = dialog();
  assert.match(p.sections[0].text!, /Firmenwagen gar nicht/);
  assert.ok(p.sections.some((s) => s.heading === 'Hinweis'));
  click(p, /besprechen und starten/);
  assert.equal(st().tickets.find((t) => t.id === ticketId)!.onsite!.startedAt, undefined);
  assert.deepEqual(labels(dialog()).slice(-1), ['Verabschieden']);
});

test('Werkstattablauf komplett über Dialog und Arbeitsbank: starten, Gerät nehmen, reparieren, zurückgeben, abrechnen', () => {
  const { vid, ticketId } = setup('transporter');
  departVehicle(vid);
  arriveVehicle(vid, CUST, 160);
  let p = dialog();
  assert.equal(p.subtitle?.startsWith('Mit '), true);
  assert.ok(p.sections[1].rows!.some((r) => r.label === 'Gerät' && /beim Kunden/.test(r.value)));
  click(p, /besprechen und starten/);
  p = dialog();
  assert.ok(!labels(p).some((l) => /Hereinkommen/.test(l)), 'Gerät wird im Transporter repariert – kein Hereinkommen nötig');
  // Hände voll: Hinweis im Knopf
  assert.ok(labels(dialog(false)).some((l) => /Hände frei/.test(l)));
  click(p, /entgegennehmen/);
  const job = () => st().tickets.find((t) => t.id === ticketId)!.onsite!;
  assert.equal(job().deviceAt, 'spieler');
  // Arbeitsbank
  assert.equal(storeDeviceInVehicle(ticketId, vid), null);
  let b = bench(ticketId);
  const tests = labels(b).filter((l) => l.startsWith('Prüfen'));
  assert.ok(tests.length >= 3);
  click(b, /^Prüfen/);
  b = bench(ticketId);
  assert.equal(labels(b).filter((l) => l.startsWith('Prüfen')).length, tests.length - 1, 'erledigter Prüfschritt verschwindet');
  assert.ok(!labels(b).includes('Reparatur durchführen'), 'erst Diagnose');
  click(b, /Diagnose festlegen/, { fault: 'ram' });
  b = bench(ticketId);
  assert.ok(b.sections.some((s) => s.rows?.some((r) => r.status === 'ok' && /Arbeitsspeicher|RAM/i.test(r.label))));
  click(b, /Reparatur durchführen/);
  b = bench(ticketId);
  assert.match(b.sections[0].rows![1].value, /repariert/);
  assert.equal(st().fleet.vehicles[0].inventory['ram-ddr4-8'], 1, 'Teil aus dem Fahrzeug');
  click(b, /von der Bank nehmen/);
  assert.equal(job().deviceAt, 'spieler');
  // Dialog: zurückgeben, dann Bericht mit Ursache
  p = dialog();
  assert.ok(!labels(p).some((l) => /Bericht/.test(l)), 'Bericht erst nach Rückgabe');
  click(p, /zurückgeben/);
  p = dialog();
  const field = p.sections.flatMap((s) => s.fields ?? []).find((f) => f.id === `cause:${ticketId}`)!;
  assert.ok(field.options!.some((o) => o.value === 'ram'));
  const money = st().company.money;
  click(p, /Bericht .* abrechnen/, { [`cause:${ticketId}`]: 'ram' });
  assert.equal(st().tickets.find((t) => t.id === ticketId)!.status, 'geloest');
  assert.ok(st().company.money > money, 'abgerechnet');
  assert.match(dialog().sections.at(-1)!.text ?? '', /kein angenommener/);
});

test('Servicewagen (ohne Arbeitsbank): Gerät wird drinnen geprüft – Dialog bietet „Hereinkommen“ statt Geräteübergabe', () => {
  const { vid } = setup('servicewagen');
  departVehicle(vid);
  arriveVehicle(vid, CUST, 160);
  click(dialog(), /besprechen und starten/);
  const p = dialog();
  assert.ok(!labels(p).some((l) => /entgegennehmen/.test(l)));
  entered = 0;
  assert.equal(click(p, /Hereinkommen/), true, 'Dialog schließt');
  assert.equal(entered, 1);
});
