import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore, type PersistedState } from '@/state/gameStore';
import { BASE_CARRY, HOTBAR_SIZE, INV_GRID, INV_ITEMS, STARTER_ITEMS } from '@/data/inventoryItems';
import {
  assignHotbar,
  boostActive,
  canAdd,
  carryCapacity,
  countOf,
  dropItem,
  findEntry,
  giveItem,
  loadSpeed,
  moveItem,
  pickUpDropped,
  rollWalletCash,
  selectHotbar,
  selectedEntry,
  sellItem,
  sellQuote,
  sortInventory,
  totalWeight,
  useItem,
} from '@/systems/inventory/inventory';
import { buyBasement } from '@/systems/underground/underground';
import { seeded } from '@/systems/underground/model';

const st = () => gameStore.getState();
const inv = () => st().playerInv;
const uidOf = (def: string) => inv().items.find((e) => e.def === def)!.uid;
const pose = { x: 1, y: 0, z: 2, ry: 0.5 };

function fresh(): void {
  st().newGame();
  st().setMode('playing');
}

test('Katalog: alle Gegenstände vollständig, Startausrüstung im neuen Spiel', () => {
  for (const d of Object.values(INV_ITEMS)) {
    assert.ok(d.name && d.desc && d.icon, d.id);
    assert.ok(d.weight > 0 && d.stack >= 1 && d.value >= 0, d.id);
  }
  fresh();
  assert.equal(inv().items.length, STARTER_ITEMS.length);
  assert.equal(inv().hotbar.length, HOTBAR_SIZE);
  assert.equal(findEntry(inv(), inv().hotbar[0]!)?.def, 'firmenhandy');
  assert.equal(carryCapacity(inv()), BASE_CARRY);
});

test('Gewicht und Tragfähigkeit: Laptop schwerer als USB-Stick, Grenze ohne/mit Tasche', () => {
  fresh();
  assert.ok(INV_ITEMS.laptop.weight > INV_ITEMS['usb-stick'].weight * 50);
  assert.equal(giveItem('laptop'), null);
  assert.equal(giveItem('laptop'), null);
  // 2 × 1,9 kg + Startausrüstung (≈ 0,84 kg) – ein dritter Gaming-Laptop (2,8 kg) passt nicht mehr
  assert.match(giveItem('gaming-laptop') ?? '', /Zu schwer/);
  assert.equal(giveItem('usb-stick'), null);
  assert.equal(giveItem('rucksack'), null);
  assert.equal(useItem(uidOf('rucksack')), null);
  assert.equal(carryCapacity(inv()), BASE_CARRY + 18);
  assert.equal(giveItem('gaming-laptop'), null);
  // Rucksack abnehmen ginge nur, wenn der Rest ohne ihn tragbar wäre
  assert.match(useItem(uidOf('rucksack')) ?? '', /zu schwer/i);
  assert.match(dropItem(uidOf('rucksack'), 1, pose) ?? '', /Tasche/);
  assert.ok(totalWeight(inv()) > BASE_CARRY);
});

test('Last macht langsamer, Energydrink beschleunigt befristet', () => {
  fresh();
  assert.equal(loadSpeed(inv()), 1);
  giveItem('laptop');
  giveItem('laptop');
  assert.equal(loadSpeed(inv()), 0.9);
  assert.equal(boostActive(), false);
  const before = countOf(inv(), 'energydrink');
  assert.equal(useItem(uidOf('energydrink')), null);
  assert.equal(countOf(inv(), 'energydrink'), before - 1);
  assert.equal(boostActive(), true);
  gameStore.setState((s) => ({ time: { ...s.time, minute: s.time.minute + 120 } }));
  assert.equal(boostActive(), false);
});

test('Stapeln, Verschieben, Tauschen, Zusammenlegen, Sortieren', () => {
  fresh();
  assert.equal(giveItem('ram-riegel', 10), null); // Stapel 8 + 2
  assert.equal(inv().items.filter((e) => e.def === 'ram-riegel').length, 2);
  assert.equal(countOf(inv(), 'ram-riegel'), 10);
  const [a, b] = inv().items.filter((e) => e.def === 'ram-riegel');
  // kleinen Stapel auf großen ziehen: voll → nur Tausch der Plätze nicht nötig, Rest bleibt
  assert.equal(moveItem(b.uid, a.slot), null);
  assert.equal(countOf(inv(), 'ram-riegel'), 10);
  // auf freien Platz verschieben
  const phone = uidOf('firmenhandy');
  assert.equal(moveItem(phone, 20), null);
  assert.equal(findEntry(inv(), phone)!.slot, 20);
  // tauschen
  const keys = uidOf('schluesselbund');
  const keySlot = findEntry(inv(), keys)!.slot;
  assert.equal(moveItem(phone, keySlot), null);
  assert.equal(findEntry(inv(), keys)!.slot, 20);
  assert.equal(findEntry(inv(), phone)!.slot, keySlot);
  // Energydrinks zusammenlegen
  giveItem('energydrink', 1);
  assert.equal(inv().items.filter((e) => e.def === 'energydrink').length, 1);
  assert.equal(sortInventory(), null);
  const slots = inv().items.map((e) => e.slot).sort((x, y) => x - y);
  assert.deepEqual(slots, slots.map((_, i) => i));
  assert.equal(moveItem(phone, INV_GRID), 'Ungültiger Platz.');
});

test('Raster voll: kein Platz mehr', () => {
  fresh();
  giveItem('rucksack');
  useItem(uidOf('rucksack'));
  for (let i = inv().items.length; i < INV_GRID; i++) assert.equal(giveItem('usb-stick'), null);
  assert.match(canAdd(inv(), 'sd-karte') ?? '', /kein Platz/);
  // stapelbar auf vorhandenen Stapel geht weiterhin
  assert.equal(giveItem('energydrink', 1), null);
});

test('Schnellzugriff: belegen, tauschen, auswählen, leeren, Eintrag verschwindet', () => {
  fresh();
  giveItem('taschenlampe');
  giveItem('dietrich');
  const lamp = uidOf('taschenlampe');
  const pick = uidOf('dietrich');
  assert.equal(assignHotbar(0, lamp), null);
  assert.equal(assignHotbar(1, pick), null);
  assert.deepEqual(inv().hotbar.slice(0, 2), [lamp, pick]);
  // derselbe Gegenstand auf einen anderen Platz: Plätze tauschen
  assert.equal(assignHotbar(1, lamp), null);
  assert.deepEqual(inv().hotbar.slice(0, 2), [pick, lamp]);
  // leeren Platz nicht auswählbar, belegten ja, nochmal = abwählen
  assert.equal(selectHotbar(4), null);
  assert.equal(inv().selected, -1);
  assert.equal(selectHotbar(1), null);
  assert.equal(selectedEntry()?.uid, lamp);
  assert.equal(selectHotbar(1), null);
  assert.equal(inv().selected, -1);
  selectHotbar(1);
  // Lampe einschalten über „Benutzen“
  assert.equal(useItem(lamp), null);
  assert.equal(inv().lightOn, lamp);
  // ablegen → Schnellzugriff, Auswahl-Verweis und Lampe frei
  assert.equal(dropItem(lamp, 1, pose), null);
  assert.equal(inv().hotbar[1], null);
  assert.equal(inv().lightOn, null);
  assert.equal(selectedEntry(), undefined);
  assert.equal(assignHotbar(0, null), null);
  assert.equal(inv().hotbar[0], null);
  assert.equal(assignHotbar(5, pick), 'Ungültiger Platz.');
});

test('Ablegen und Aufheben: Teilmenge, Position, Gewicht', () => {
  fresh();
  giveItem('bargeld', 250);
  const cash = uidOf('bargeld');
  assert.equal(dropItem(cash, 100, pose), null);
  assert.equal(countOf(inv(), 'bargeld'), 150);
  assert.equal(inv().dropped.length, 1);
  const d = inv().dropped[0];
  assert.notEqual(d.entry.uid, cash, 'abgeteilter Stapel bekommt eigene UID');
  assert.deepEqual([d.x, d.z, d.entry.qty], [1, 2, 100]);
  assert.equal(pickUpDropped(d.entry.uid), null);
  assert.equal(inv().dropped.length, 0);
  assert.equal(countOf(inv(), 'bargeld'), 250);
  assert.equal(pickUpDropped('gibts-nicht'), 'Hier liegt nichts mehr.');
  // schweres Teil abgelegt, Last voll → Aufheben scheitert mit Gewichtsmeldung
  giveItem('laptop');
  dropItem(uidOf('laptop'), 1, pose);
  giveItem('laptop');
  giveItem('laptop');
  assert.match(pickUpDropped(inv().dropped[0].entry.uid) ?? '', /Zu schwer/);
});

test('Benutzen: Geldbörse, Bargeld einzahlen, Kleidung, Werkzeug', () => {
  fresh();
  giveItem('geldboerse', 1, { data: { cash: 85 } });
  assert.equal(useItem(uidOf('geldboerse')), null);
  assert.equal(countOf(inv(), 'geldboerse'), 0);
  assert.equal(countOf(inv(), 'bargeld'), 85);
  giveItem('geldboerse', 1, { data: { cash: 0 } });
  assert.equal(useItem(uidOf('geldboerse')), null);
  assert.equal(countOf(inv(), 'bargeld'), 85);
  const money = st().company.money;
  assert.equal(useItem(uidOf('bargeld')), null);
  assert.equal(st().company.money, money + 85);
  assert.equal(countOf(inv(), 'bargeld'), 0);
  giveItem('handschuhe');
  const gloves = uidOf('handschuhe');
  assert.equal(useItem(gloves), null);
  assert.deepEqual(inv().worn, [gloves]);
  assert.equal(useItem(gloves), null);
  assert.deepEqual(inv().worn, []);
  giveItem('dietrich');
  assert.match(useItem(uidOf('dietrich')) ?? '', /Türen und Fenstern/);
  // Bargeld in Geldbörsen: viele Nieten, selten viel
  const rnd = seeded(42);
  const rolls = Array.from({ length: 2000 }, () => rollWalletCash(rnd));
  const empty = rolls.filter((x) => x === 0).length / rolls.length;
  assert.ok(empty > 0.15 && empty < 0.3, `leer ${empty}`);
  assert.ok(Math.max(...rolls) > 200 && Math.max(...rolls) <= 600);
});

test('Verkaufen: sauber aufs Firmenkonto, gestohlen nur beim Hehler, Firmenhandy nie', () => {
  fresh();
  gameStore.setState((s) => ({ company: { ...s.company, level: 10, money: 300000 } }));
  assert.match(sellQuote(findEntry(inv(), uidOf('firmenhandy'))!, 1).ok ? '' : 'nicht verkäuflich', /nicht verkäuflich/);
  giveItem('laptop');
  const q = sellQuote(findEntry(inv(), uidOf('laptop'))!, 1);
  assert.ok(q.ok && q.currency === 'eur' && q.amount > 0 && q.amount < INV_ITEMS.laptop.value);
  const money = st().company.money;
  assert.equal(sellItem(uidOf('laptop')), null);
  assert.ok(q.ok && Math.abs(st().company.money - (money + q.amount)) < 0.01);
  assert.equal(countOf(inv(), 'laptop'), 0);
  // gestohlen: ohne Keller nicht verkaufbar
  giveItem('smartphone', 1, { stolen: true, cond: 80 });
  const phone = uidOf('smartphone');
  assert.match(sellItem(phone) ?? '', /Keller/);
  assert.equal(buyBasement(), null);
  assert.match(sellItem(phone) ?? '', /Hehler-Kontakt/);
  st().updateNight((n) => (n.business.tier = 1));
  const wallet = st().underground.wallet;
  const hq = sellQuote(findEntry(inv(), phone)!, 1);
  assert.equal(sellItem(phone), null);
  // genau einmal gutgeschrieben (bookLedger bucht das Wallet)
  assert.ok(hq.ok && hq.currency === 'nxc' && Math.abs(st().underground.wallet - (wallet + hq.amount)) < 0.01);
  // Stapel teilweise verkaufen
  giveItem('ram-riegel', 5);
  assert.equal(sellItem(uidOf('ram-riegel'), 2), null);
  assert.equal(countOf(inv(), 'ram-riegel'), 3);
});

test('Speichern → Laden: Inventar, Schnellzugriff und abgelegte Gegenstände bleiben; alter Spielstand bekommt Startausrüstung', () => {
  fresh();
  giveItem('taschenlampe');
  giveItem('rucksack');
  useItem(uidOf('rucksack'));
  assignHotbar(2, uidOf('taschenlampe'));
  selectHotbar(2);
  dropItem(uidOf('energydrink'), 1, pose);
  const snap = st().snapshot();
  const before = structuredClone(inv());
  fresh();
  st().hydrate(structuredClone(snap));
  assert.deepEqual(inv(), before);
  // alter Spielstand ohne playerInv
  const old = structuredClone(snap) as Partial<PersistedState>;
  delete old.playerInv;
  st().hydrate(old as PersistedState);
  assert.equal(inv().items.length, STARTER_ITEMS.length);
  assert.equal(inv().hotbar.length, HOTBAR_SIZE);
  // Spielstand mit kürzerer Schnellzugriffsliste wird auf 5 Plätze ergänzt
  const short = structuredClone(snap);
  short.playerInv.hotbar = [short.playerInv.hotbar[0]];
  st().hydrate(short);
  assert.equal(inv().hotbar.length, HOTBAR_SIZE);
});
