import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore, type PersistedState } from '@/state/gameStore';
import { BLOCKS, TREES } from '@/data/city';
import { GEAR_OFFERS, GEAR_SHIP_DELAY, LOCKER_COUNT, PARCEL_STATION } from '@/data/gear';
import { BASE_CARRY, INV_ITEMS } from '@/data/inventoryItems';
import { cartTotal, gearOrderBlocked, gearPrice, pickupGearOrder, placeGearOrder, processGearShop, rollGearEta } from '@/systems/underground/gear';
import { buyBasement } from '@/systems/underground/underground';
import { seeded } from '@/systems/underground/model';
import { countOf, dropItem, giveItem } from '@/systems/inventory/inventory';
import { bagCapacity } from '@/systems/night/loot';
import { destination } from '@/world/navigation';
import { hasApi } from '../core/api';

const st = () => gameStore.getState();
const orders = () => st().gearShop.orders;
const abs = () => (st().time.day - 1) * 1440 + st().time.minute;
const pose = { x: 0, y: 0, z: 0, ry: 0 };

function at(minute: number): void {
  gameStore.setState({ time: { day: Math.floor(minute / 1440) + 1, minute: minute % 1440 } });
  processGearShop();
}
function ready(wallet = 50): void {
  st().newGame();
  st().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, level: 10, money: 300000 } }));
  assert.equal(buyBasement(), null);
  st().updateUnderground((u) => (u.wallet = wallet));
}
/** bestellen und bis „abholbereit“ vorspulen */
function deliver(cart: { def: string; qty: number }[], express = false): string {
  assert.equal(placeGearOrder(cart, express), null);
  const o = orders()[0];
  at(o.eta);
  assert.equal(orders()[0].status, 'abholbereit');
  return o.id;
}

test('Sortiment: nur Gegenstände aus dem Katalog, Preis in NXC zum Tageskurs, Express teurer', () => {
  for (const o of GEAR_OFFERS) {
    assert.ok(INV_ITEMS[o.def], o.def);
    assert.ok(o.eur > 0 && o.max >= 1);
    assert.ok(gearPrice(o.def, 5) > 0);
  }
  const cart = [{ def: 'taschenlampe', qty: 1 }, { def: 'rucksack', qty: 1 }];
  assert.ok(cartTotal(cart, true, 5) > cartTotal(cart, false, 5));
  for (const def of ['taschenlampe', 'dietrich', 'umhaengetasche', 'rucksack', 'handschuhe']) assert.ok(GEAR_OFFERS.some((o) => o.def === def), def);
});

test('Bestellen nur mit Keller und genug NXC; Mengen- und Leer-Prüfung', () => {
  st().newGame();
  gameStore.setState((s) => ({ company: { ...s.company, level: 10, money: 300000 } }));
  assert.match(gearOrderBlocked(st(), [{ def: 'taschenlampe', qty: 1 }]) ?? '', /Keller/i);
  ready(0.1);
  assert.match(gearOrderBlocked(st(), [{ def: 'taschenlampe', qty: 1 }]) ?? '', /NXC/);
  st().updateUnderground((u) => (u.wallet = 50));
  assert.equal(gearOrderBlocked(st(), []), 'Der Warenkorb ist leer.');
  assert.match(gearOrderBlocked(st(), [{ def: 'dietrich', qty: 2 }]) ?? '', /höchstens 1/);
  assert.equal(gearOrderBlocked(st(), [{ def: 'laptop', qty: 1 }]), 'Artikel nicht im Sortiment.');
  assert.equal(gearOrderBlocked(st(), [{ def: 'dietrich', qty: 1 }]), null);
});

test('Ablauf: bezahlt → versandt → abholbereit (Fach, Code, Mail) – nichts erscheint direkt im Inventar', () => {
  ready();
  const wallet = st().underground.wallet;
  const total = cartTotal([{ def: 'taschenlampe', qty: 1 }, { def: 'dietrich', qty: 1 }], false);
  assert.equal(placeGearOrder([{ def: 'taschenlampe', qty: 1 }, { def: 'dietrich', qty: 1 }]), null);
  assert.ok(Math.abs(st().underground.wallet - (wallet - total)) < 0.01);
  const o = orders()[0];
  assert.equal(o.status, 'bezahlt');
  assert.equal(countOf(st().playerInv, 'taschenlampe'), 0);
  at(o.created + GEAR_SHIP_DELAY);
  assert.equal(orders()[0].status, 'versandt');
  at(o.eta - 1);
  assert.equal(orders()[0].status, 'versandt');
  at(o.eta);
  const r = orders()[0];
  assert.equal(r.status, 'abholbereit');
  assert.ok(r.locker! >= 1 && r.locker! <= LOCKER_COUNT);
  assert.match(r.code!, /^\d{4}$/);
  assert.equal(r.expires, r.eta + 3 * 1440);
  const mail = st().inbox.find((m) => m.id === `paketbox-${o.id}`);
  assert.ok(mail && mail.body.join(' ').includes(`Fach: ${r.locker}`) && mail.body.join(' ').includes(r.code!));
  assert.equal(countOf(st().playerInv, 'taschenlampe'), 0, 'erst an der Station abholen');
  // erneutes Durchlaufen ändert nichts (idempotent)
  processGearShop();
  assert.equal(orders()[0].locker, r.locker);
});

test('Abholen: ins Inventar, Rucksack wird umgehängt, zu schwer → Rest bleibt im Fach', () => {
  ready(200);
  const id = deliver([{ def: 'rucksack', qty: 1 }, { def: 'taschenlampe', qty: 2 }, { def: 'handschuhe', qty: 1 }]);
  assert.equal(pickupGearOrder(id), null);
  const inv = st().playerInv;
  assert.equal(countOf(inv, 'taschenlampe'), 2);
  assert.equal(countOf(inv, 'rucksack'), 1);
  assert.equal(inv.items.find((e) => e.uid === inv.bag)?.def, 'rucksack');
  assert.equal(orders()[0].status, 'abgeholt');
  assert.match(pickupGearOrder(id) ?? '', /bereits abgeholt/);
  // Teilabholung: ohne Tasche fast volle Taschen
  ready(200);
  for (const d of ['laptop', 'laptop', 'tablet', 'kopfhoerer']) assert.equal(giveItem(d), null);
  const id2 = deliver([{ def: 'leise-schuhe', qty: 1 }, { def: 'handschuhe', qty: 1 }]);
  assert.equal(pickupGearOrder(id2), null);
  const o = orders()[0];
  assert.equal(o.status, 'abholbereit');
  assert.deepEqual(o.lines, [{ def: 'leise-schuhe', qty: 1 }]);
  assert.equal(countOf(st().playerInv, 'handschuhe'), 1);
  // Platz schaffen und den Rest holen
  dropItem(st().playerInv.items.find((e) => e.def === 'laptop')!.uid, 1, pose);
  assert.equal(pickupGearOrder(id2), null);
  assert.equal(orders()[0].status, 'abgeholt');
  assert.equal(countOf(st().playerInv, 'leise-schuhe'), 1);
});

test('Gar nichts passt → Fehlermeldung, Sendung unverändert', () => {
  ready(200);
  for (const d of ['laptop', 'laptop', 'tablet', 'kopfhoerer']) assert.equal(giveItem(d), null);
  assert.ok(BASE_CARRY - st().playerInv.items.reduce((s, e) => s + INV_ITEMS[e.def].weight * e.qty, 0) < INV_ITEMS['leise-schuhe'].weight);
  const id = deliver([{ def: 'leise-schuhe', qty: 1 }]);
  assert.match(pickupGearOrder(id) ?? '', /Zu schwer/);
  assert.equal(orders()[0].status, 'abholbereit');
});

test('Abholfrist abgelaufen → zurück an Absender ohne Erstattung', () => {
  ready();
  deliver([{ def: 'handschuhe', qty: 1 }]);
  const wallet = st().underground.wallet;
  at(orders()[0].expires!);
  assert.equal(orders()[0].status, 'zurueck');
  assert.equal(st().underground.wallet, wallet);
  assert.match(pickupGearOrder(orders()[0].id) ?? '', /nicht/);
});

test('Liefertermine: Standard am Folgetag 08–18 Uhr, Express 3–5 Stunden', () => {
  const rnd = seeded(7);
  for (let i = 0; i < 200; i++) {
    const ship = 1440 * 3 + 600 + i;
    const std = rollGearEta(ship, false, rnd);
    const d = Math.floor(std / 1440) - Math.floor(ship / 1440);
    assert.ok(d === 1 || d === 2);
    assert.ok(std % 1440 >= 480 && std % 1440 <= 1080);
    const ex = rollGearEta(ship, true, rnd);
    assert.ok(ex - ship >= 180 && ex - ship <= 300);
  }
});

test('Fächer: mehrere Sendungen bekommen verschiedene Fächer; höchstens 4 offene Sendungen', () => {
  ready(500);
  for (let i = 0; i < 4; i++) assert.equal(placeGearOrder([{ def: 'handschuhe', qty: 1 }], true), null);
  assert.match(placeGearOrder([{ def: 'handschuhe', qty: 1 }]) ?? '', /4 Sendungen/);
  at(Math.max(...orders().map((o) => o.eta)));
  const lockers = orders().map((o) => o.locker);
  assert.equal(new Set(lockers).size, 4);
});

test('Speichern → Laden behält Sendungen; alter Spielstand ohne gearShop', () => {
  ready();
  deliver([{ def: 'dietrich', qty: 1 }]);
  const snap = st().snapshot();
  const before = structuredClone(st().gearShop);
  st().newGame();
  st().hydrate(structuredClone(snap));
  assert.deepEqual(st().gearShop, before);
  const old = structuredClone(snap) as Partial<PersistedState>;
  delete old.gearShop;
  st().hydrate(old as PersistedState);
  assert.deepEqual(st().gearShop, { orders: [], seq: 0 });
});

test('Einbruchstasche (N1) wächst mit umgehängter Tasche bzw. Rucksack', () => {
  st().newGame();
  const base = bagCapacity(0);
  giveItem('umhaengetasche');
  st().updatePlayerInv((x) => (x.bag = x.items.find((e) => e.def === 'umhaengetasche')!.uid));
  const satchel = bagCapacity(0);
  giveItem('rucksack');
  st().updatePlayerInv((x) => (x.bag = x.items.find((e) => e.def === 'rucksack')!.uid));
  const pack = bagCapacity(0);
  assert.deepEqual([satchel.slots - base.slots, satchel.weight - base.weight], [1, 3]);
  assert.deepEqual([pack.slots - base.slots, pack.weight - base.weight], [3, 8]);
});

test('Paketstation: im Park an der Gewerbestraße, frei von Bäumen, GPS-Ziel; Kern gibt Bestellen frei', () => {
  const park = BLOCKS.find((b) => b.id === 'b2_1')!;
  assert.equal(park.district, 'park');
  const r = PARCEL_STATION.rect;
  assert.ok(r.minX >= park.rect.minX && r.maxX <= park.rect.maxX && r.minZ >= park.rect.minZ && r.maxZ <= park.rect.maxZ);
  assert.ok(TREES.every((t) => t.x < r.minX - 1 || t.x > r.maxX + 1 || t.z < r.minZ - 1 || t.z > r.maxZ + 1));
  assert.ok(PARCEL_STATION.standZ > park.rect.maxZ, 'Bedienplatz auf dem Gehweg');
  const d = destination(PARCEL_STATION.id);
  assert.ok(d && d.address.startsWith('Gewerbestraße'));
  assert.ok(hasApi('underground/gear.placeGearOrder'));
  assert.ok(hasApi('underground/gear.pickupGearOrder'));
  assert.ok(!hasApi('underground/gear.processGearShop'));
});
