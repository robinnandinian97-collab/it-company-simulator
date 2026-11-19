import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import { HARDWARE } from '@/data/hardware';
import { DELIVERY_WINDOW, catalogItems, checkout, inTransit, leadRange, openLines, processWholesale, rollDelivery } from '@/systems/wholesale/wholesale';

/** Frisches Spiel im Spielmodus (die Store-Kette des Spiels läuft in Tests nicht – Verarbeitung wird direkt aufgerufen) */
function fresh(money = 20000): void {
  gameStore.getState().newGame();
  gameStore.getState().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, money } }));
}
const st = () => gameStore.getState();
const abs = () => (st().time.day - 1) * 1440 + st().time.minute;
/** Wiederholbare Zufallsfolge für Tests */
const sequence = (values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

test('Lieferspanne liegt für jeden Katalogartikel zwischen 1 und 5 Tagen', () => {
  for (const hw of catalogItems()) {
    const [min, max] = leadRange(hw);
    assert.ok(min >= 1 && max <= 5 && min <= max, `${hw.id}: ${min}–${max}`);
  }
});

test('rollDelivery: Tag innerhalb der Spanne, Uhrzeit im Zustellfenster (15-Minuten-Raster)', () => {
  const hw = HARDWARE['gpu-4070'];
  const [min, max] = leadRange(hw);
  const now = 0; // Tag 1, 00:00
  for (const r of [0, 0.25, 0.5, 0.75, 0.9999]) {
    const eta = rollDelivery(now, hw, () => r);
    const days = Math.floor(eta / 1440);
    const minute = eta % 1440;
    assert.ok(days >= min && days <= max, `Tage ${days} nicht in ${min}–${max}`);
    assert.ok(minute >= DELIVERY_WINDOW.from && minute <= DELIVERY_WINDOW.to, `Uhrzeit ${minute}`);
    assert.equal((minute - DELIVERY_WINDOW.from) % DELIVERY_WINDOW.step, 0);
  }
});

test('Katalogbestellung: je Position eigener Liefertermin, Ware zählt noch nicht als Lagerbestand', () => {
  fresh();
  const before = st().inventory['ssd-2tb'] ?? 0;
  const r = checkout(
    [
      { componentId: 'ssd-2tb', qty: 2, source: 'katalog' },
      { componentId: 'gpu-4070', qty: 1, source: 'katalog' },
      { componentId: 'net-sw8', qty: 3, source: 'katalog' },
    ],
    sequence([0.05, 0.1, 0.95, 0.8, 0.5, 0.4]),
  );
  assert.ok(r.ok, r.message);
  const order = st().wholesale.orders.at(-1)!;
  const etas = order.lines.map((l) => l.eta);
  assert.equal(new Set(etas).size, 3, 'Positionen sollen zu unterschiedlichen Zeitpunkten ankommen');
  assert.ok(order.lines.every((l) => l.deliveredAt === undefined));
  assert.equal(st().inventory['ssd-2tb'] ?? 0, before);
  assert.deepEqual(inTransit(), { 'ssd-2tb': 2, 'gpu-4070': 1, 'net-sw8': 3 });
});

test('Liefertermine bleiben beim Speichern/Laden unverändert (kein Neuwürfeln)', () => {
  fresh();
  checkout([{ componentId: 'cpu-r5-7600', qty: 1, source: 'katalog' }, { componentId: 'hdd-4tb', qty: 1, source: 'katalog' }]);
  const etas = st().wholesale.orders.flatMap((o) => o.lines.map((l) => l.eta));
  const saved = JSON.parse(JSON.stringify(st().snapshot()));
  for (let i = 0; i < 3; i++) {
    st().hydrate(JSON.parse(JSON.stringify(saved)));
    st().setMode('playing');
    processWholesale();
    assert.deepEqual(st().wholesale.orders.flatMap((o) => o.lines.map((l) => l.eta)), etas);
  }
});

test('Zustellung: fällige Positionen einzeln ins Lager, Liefermail je Zustellung, keine Doppellieferung', () => {
  fresh();
  checkout(
    [
      { componentId: 'ram-ddr5-16', qty: 2, source: 'katalog' },
      { componentId: 'srv-nas4', qty: 1, source: 'katalog' },
    ],
    sequence([0, 0, 0.99, 0.99]),
  );
  const lines = openLines().map((x) => x.line);
  assert.equal(lines.length, 2);
  const [first, second] = lines; // nach Liefertermin sortiert
  assert.ok(first.eta < second.eta);
  const ram0 = st().inventory['ram-ddr5-16'] ?? 0;
  const mails0 = st().inbox.length;

  // bis kurz vor die erste Lieferung: nichts passiert
  st().advanceMinutes(first.eta - abs() - 1);
  processWholesale();
  assert.equal(st().inventory['ram-ddr5-16'] ?? 0, ram0);

  // erste Lieferung
  st().advanceMinutes(2);
  processWholesale();
  assert.equal(st().inventory['ram-ddr5-16'], ram0 + 2);
  assert.equal(st().inventory['srv-nas4'] ?? 0, 0);
  assert.equal(st().inbox.length, mails0 + 1);
  assert.match(st().inbox.at(-1)!.subject, /Lieferung eingetroffen/);

  // erneute Verarbeitung: keine doppelte Lieferung, keine doppelte Mail
  processWholesale();
  processWholesale();
  assert.equal(st().inventory['ram-ddr5-16'], ram0 + 2);
  assert.equal(st().inbox.length, mails0 + 1);

  // zweite Lieferung (auch über einen Zeitsprung hinweg)
  st().advanceMinutes(second.eta - abs() + 3 * 1440);
  processWholesale();
  assert.equal(st().inventory['srv-nas4'], 1);
  assert.equal(st().inbox.length, mails0 + 2);
  assert.equal(openLines().length, 0);
});

test('Sofort lieferbar: sofort im Lager, Bestand beim Großhändler sinkt', () => {
  fresh();
  processWholesale(); // erzeugt das Sortiment
  const offer = st().wholesale.offers.find((o) => o.stock > 0)!;
  const inv = st().inventory[offer.componentId] ?? 0;
  const r = checkout([{ componentId: offer.componentId, qty: 1, source: 'sofort' }]);
  assert.ok(r.ok, r.message);
  assert.equal(st().inventory[offer.componentId], inv + 1);
  assert.equal(st().wholesale.offers.find((o) => o.componentId === offer.componentId)!.stock, offer.stock - 1);
});
