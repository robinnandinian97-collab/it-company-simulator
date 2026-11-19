import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import { CRATE_SPOTS, EXPANSIONS, type ExpansionId } from '@/data/expansion';
import { CUSTOMERS } from '@/data/customers';
import { ROLES, TRAININGS } from '@/data/staff';
import {
  buyFurniture,
  contractBonus,
  ensureFreeBench,
  hasFreeBench,
  installFurniture,
  leaseBlocked,
  leaseRoom,
  seatIds,
  storageCapacity,
  useBench,
} from '@/systems/company/expansion';
import { dailyPower } from '@/systems/economy/economy';
import { contractCapacity, monthlyFixedRows } from '@/systems/economy/finance';
import { generateCandidate, hire, maxStaff, startTraining } from '@/systems/staff/staff';
import { checkout } from '@/systems/wholesale/wholesale';
import { acceptTicket, createTicket, startBlocked } from '@/systems/tickets/tickets';
import { generateVisits } from '@/systems/reception/visitors';

const st = () => gameStore.getState();
function fresh(level = 4, reputation = 60, money = 100000): void {
  st().newGame();
  st().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, level, reputation, money } }));
}
const lease = (...ids: ExpansionId[]) => ids.forEach((id) => assert.equal(leaseRoom(id), null, id));
/** Kauf + Aufstellen auf dem ersten freien Stellplatz */
function furnish(type: Parameters<typeof buyFurniture>[0], room: ExpansionId, slot: number): string {
  assert.equal(buyFurniture(type), null);
  const f = st().expansion.furniture.at(-1)!;
  assert.equal(installFurniture(f.id, `${room}:${slot}`), null);
  return f.id;
}

test('Anmieten: Voraussetzungen (Stufe, Reputation, Kapital, Anbau), Kosten werden gebucht', () => {
  fresh(1, 10, 100000);
  assert.match(leaseBlocked(st(), 'annex')!, /stufe 2/i);
  gameStore.setState((s) => ({ company: { ...s.company, level: 2 } }));
  assert.match(leaseBlocked(st(), 'annex')!, /Reputation 20/);
  gameStore.setState((s) => ({ company: { ...s.company, reputation: 25, money: 1000 } }));
  assert.match(leaseBlocked(st(), 'annex')!, /fehlen/);
  assert.match(leaseBlocked(st(), 'storage')!, /Anbau Ost/);
  fresh();
  const money = st().company.money;
  lease('annex');
  assert.equal(st().company.money, money - EXPANSIONS.find((e) => e.id === 'annex')!.setup);
  assert.ok(st().company.transactions.some((t) => t.label.includes('Anbau Ost')));
  assert.match(leaseBlocked(st(), 'annex')!, /Bereits/);
  assert.equal(leaseBlocked(st(), 'storage'), null);
});

test('Laufende Kosten: Miete/Wartung in den Monatskosten, Strom in den Tageskosten', () => {
  fresh();
  const before = dailyPower(st()).total;
  const rowsBefore = monthlyFixedRows(st()).reduce((a, r) => a + r.amount, 0);
  lease('annex', 'server-ext');
  furnish('rack', 'server-ext', 0);
  const rows = monthlyFixedRows(st());
  assert.ok(rows.some((r) => r.label.startsWith('Miete Ausbau') && r.amount === 600 + 450));
  assert.ok(rows.some((r) => r.label.startsWith('Wartung Ausbau') && r.amount === 40 + 120 + 45));
  assert.equal(rows.reduce((a, r) => a + r.amount, 0), rowsBefore + 1050 + 205);
  assert.ok(dailyPower(st()).total > before);
  assert.ok(dailyPower(st()).areas.some((a) => a.label === 'Serverraum-Erweiterung' && a.kwh === 4 + 6));
});

test('Einrichtung: Kiste im Anbauflur, Aufstellen nur im passenden Raum, Stellplätze begrenzt', () => {
  fresh();
  assert.match(buyFurniture('storage-rack')!, /anmieten/);
  lease('annex', 'storage');
  assert.equal(buyFurniture('storage-rack'), null);
  const f = st().expansion.furniture[0];
  const loc = st().items[f.id];
  assert.ok(loc.loc === 'world' && loc.x === CRATE_SPOTS[0][0] && loc.z === CRATE_SPOTS[0][1], 'Kiste steht im Anbauflur');
  assert.match(installFurniture(f.id, 'staff-office:0')!, /gehört in/);
  assert.equal(installFurniture(f.id, 'storage:1'), null);
  assert.equal(st().items[f.id].loc, 'gone');
  assert.match(installFurniture(f.id, 'storage:2')!, /bereits aufgestellt/);
  for (let i = 0; i < 3; i++) assert.equal(buyFurniture('storage-rack'), null);
  assert.match(buyFurniture('storage-rack')!, /Stellplätze/);
  // zweite Kiste bekommt einen anderen Lieferplatz
  const spots = new Set(st().expansion.furniture.filter((x) => !x.slot).map((x) => x.spot));
  assert.equal(spots.size, 3);
});

test('Nutzen: Arbeitsplätze, Lagerkapazität, Vertragskapazität, Schulungsraum', () => {
  fresh(2, 60);
  assert.equal(maxStaff(st()), 2);
  lease('annex');
  gameStore.setState((s) => ({ company: { ...s.company, level: 3 } }));
  lease('staff-office', 'storage', 'server-ext', 'training');
  // Arbeitsplätze
  assert.deepEqual(seatIds(st()), [0, 1, 2, 3]);
  furnish('desk-set', 'staff-office', 2);
  assert.deepEqual(seatIds(st()), [0, 1, 2, 3, 6]);
  assert.equal(maxStaff(st()), 4);
  // Lager
  const cap = storageCapacity(st());
  furnish('storage-rack', 'storage', 0);
  assert.equal(storageCapacity(st()), cap + 60);
  // Verträge
  const cc = contractCapacity(st());
  furnish('rack', 'server-ext', 1);
  assert.equal(contractBonus(st()), 2);
  assert.equal(contractCapacity(st()), cc + 2);
  // Personal einstellen (Stufe 4) → Platz im Mitarbeiterbüro wird vergeben, wenn das Hauptbüro voll ist
  gameStore.setState((s) => ({ company: { ...s.company, level: 4 } }));
  assert.equal(maxStaff(st()), 5);
  for (let i = 0; i < 5; i++) {
    const c = generateCandidate(ROLES[0].id, i + 1);
    gameStore.setState((s) => ({ staff: { ...s.staff, candidates: [...s.staff.candidates, c] } }));
    hire(c.id);
  }
  const seats = st().company.employees.map((e) => e.seat).sort();
  assert.deepEqual(seats, [0, 1, 2, 3, 6]);
  // Schulungsraum: 2 Plätze → 20 % günstiger, 1 Tag kürzer
  furnish('training-desk', 'training', 0);
  furnish('training-desk', 'training', 1);
  const e = st().company.employees[0];
  const t = TRAININGS[0];
  const money = st().company.money;
  assert.equal(startTraining(e.id, t.id), null);
  assert.equal(money - st().company.money, Math.round(t.cost * 0.8));
});

test('Großhandel: Bestellung über die Lagerkapazität wird abgelehnt', () => {
  fresh();
  const cap = storageCapacity(st());
  const have = Object.values(st().inventory).reduce((a, n) => a + n, 0);
  st().addInventory('acc-kbm', cap - have - 1);
  assert.ok(checkout([{ componentId: 'acc-kbm', qty: 1, source: 'katalog' }]).ok, 'passt genau');
  const r = checkout([{ componentId: 'acc-kbm', qty: 1, source: 'katalog' }]);
  assert.equal(r.ok, false, 'Ware unterwegs zählt mit');
  assert.match(r.message, /Lager ist zu klein/);
});

test('Zweiter Montageplatz: zwei Reparaturen gleichzeitig, Wechsel tauscht die Bauten', () => {
  fresh();
  const t1 = createTicket('repair-ram', 'baeckerei-schmitz', true)!;
  const t2 = createTicket('repair-psu', 'kanzlei-becker', true)!;
  assert.equal(acceptTicket(t1.id), null);
  assert.ok(acceptTicket(t2.id), 'ohne zweiten Platz belegt');
  assert.ok(startBlocked(st(), 'repair'));
  lease('annex', 'workshop-ext');
  furnish('bench', 'workshop-ext', 0);
  assert.ok(hasFreeBench(st()));
  assert.equal(acceptTicket(t2.id), null);
  assert.equal(st().expansion.activeBench, 'ext');
  assert.equal(st().pcBuild!.ticketId, t2.id);
  assert.equal(st().expansion.parked!.ticketId, t1.id);
  assert.equal(hasFreeBench(st()), false);
  useBench('main');
  assert.equal(st().pcBuild!.ticketId, t1.id);
  assert.equal(st().expansion.parked!.ticketId, t2.id);
  assert.equal(ensureFreeBench(), false);
});

test('Großkunden erst ab Stufe 3/4, zahlen mehr; Besprechungsraum verbessert Projekte', () => {
  fresh(1, 10);
  const large = CUSTOMERS.filter((c) => c.large).map((c) => c.id);
  assert.equal(large.length, 2);
  const lvl1 = new Set(Array.from({ length: 60 }, (_, i) => generateVisits(st(), i + 2)).flat().map((v) => v.customerId));
  assert.ok(large.every((id) => !lvl1.has(id)), 'auf Stufe 1 keine Großkunden');
  gameStore.setState((s) => ({ company: { ...s.company, level: 4 } }));
  const lvl4 = new Set(Array.from({ length: 60 }, (_, i) => generateVisits(st(), i + 2)).flat().map((v) => v.customerId));
  assert.ok(large.some((id) => lvl4.has(id)), 'ab Stufe 4 kommen Großkunden');
  const normal = createTicket('srv-backup', 'kanzlei-becker', true)!.reward.money;
  const big = createTicket('srv-backup', 'rhein-logistik', true)!.reward.money;
  assert.equal(big, Math.round((normal * 1.5) / 5) * 5);
  fresh();
  lease('annex', 'meeting');
  const before = createTicket('srv-personal', 'kanzlei-becker', true)!.reward.money;
  furnish('meeting-table', 'meeting', 0);
  const after = createTicket('srv-personal', 'praxis-yilmaz', true)!.reward.money;
  assert.equal(after, Math.round((before * 1.1) / 5) * 5);
});

test('Speichern/Laden: Ausbau, Einrichtung und geparkter Bau bleiben erhalten; alte Spielstände ohne Ausbau', () => {
  fresh();
  lease('annex', 'storage', 'lounge');
  furnish('storage-rack', 'storage', 3);
  buyFurniture('storage-rack');
  const saved = JSON.parse(JSON.stringify(st().snapshot()));
  const before = JSON.stringify(st().expansion);
  st().hydrate(JSON.parse(JSON.stringify(saved)));
  assert.equal(JSON.stringify(st().expansion), before);
  const old = JSON.parse(JSON.stringify(saved));
  delete old.expansion;
  st().hydrate(old);
  assert.deepEqual(st().expansion, { rooms: [], furniture: [], seq: 0, activeBench: 'main', parked: null });
});
