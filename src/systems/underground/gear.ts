import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock } from '@/core/format';
import type { GearOrder, PlayerInvState } from '@/types/inventory';
import { INV_ITEMS } from '@/data/inventoryItems';
import { GEAR_OFFERS, GEAR_PICKUP_DAYS, GEAR_SHIP_DELAY, GEAR_SHIPPING, LOCKER_COUNT, PARCEL_STATION } from '@/data/gear';
import { addHeat, rateFor, round2, seeded } from './model';
import { bookLedger } from './risk';
import { operateBlocked } from './underground';
import { canAdd, giveItem } from '@/systems/inventory/inventory';

/**
 * Erweiterung W2 – Einbruchsausrüstung aus dem Schattenmarkt (fiktiv), Lieferung an die Paketstation.
 *
 * Ablauf: Warenkorb am Kellerrechner → Bezahlung in NXC → „bezahlt“ → nach GEAR_SHIP_DELAY „versandt“ → zum
 * Liefertermin „abholbereit“ in einem Fach der Paketstation mit Abholcode (Benachrichtigung + Mail) → an der
 * Station abholen → Gegenstände ins Inventar (so viel, wie man tragen kann; Rest bleibt im Fach) → „abgeholt“.
 * Nicht abgeholt nach GEAR_PICKUP_DAYS Tagen → „zurück an Absender“, ohne Erstattung.
 *
 * Zufall (Liefertermin) nur beim Bestellen über Math.random; Fach und Code entstehen reproduzierbar beim Eintreffen.
 */

const st = () => gameStore.getState();
const absNow = (s: Pick<GameState, 'time'>): number => (s.time.day - 1) * 1440 + s.time.minute;

export type CartLine = { def: string; qty: number };

/** Preis eines Angebots in NXC am Tag `day` (ohne Expresszuschlag) */
export function gearPrice(def: string, day: number = st().time.day): number {
  const o = GEAR_OFFERS.find((x) => x.def === def);
  return o ? round2(o.eur / rateFor(day)) : 0;
}

/** Summe eines Warenkorbs in NXC */
export function cartTotal(cart: CartLine[], express: boolean, day: number = st().time.day): number {
  const goods = cart.reduce((sum, l) => sum + gearPrice(l.def, day) * l.qty, 0);
  return round2(goods * (1 + (express ? GEAR_SHIPPING.express.surcharge : GEAR_SHIPPING.standard.surcharge)));
}

/** Warum kann der Warenkorb nicht bestellt werden (oder null) */
export function gearOrderBlocked(s: GameState, cart: CartLine[], express = false): string | null {
  const err = operateBlocked(s);
  if (err) return err;
  const lines = cart.filter((l) => l.qty > 0);
  if (!lines.length) return 'Der Warenkorb ist leer.';
  for (const l of lines) {
    const o = GEAR_OFFERS.find((x) => x.def === l.def);
    if (!o) return 'Artikel nicht im Sortiment.';
    if (!Number.isInteger(l.qty) || l.qty > o.max) return `${INV_ITEMS[l.def].name}: höchstens ${o.max} je Bestellung.`;
  }
  if (s.gearShop.orders.filter((o) => o.status === 'bezahlt' || o.status === 'versandt' || o.status === 'abholbereit').length >= 4) return 'Es sind schon 4 Sendungen offen – hol zuerst etwas an der Paketstation ab.';
  if (s.underground.wallet < cartTotal(lines, express, s.time.day)) return 'Nicht genug NXC im Wallet.';
  return null;
}

/** Liefertermin: Standard am nächsten/übernächsten Tag 08–18 Uhr (15-Minuten-Raster), Express 3–5 Std. nach Versand */
export function rollGearEta(shipAt: number, express: boolean, rnd: () => number = Math.random): number {
  if (express) return shipAt + 180 + Math.floor(rnd() * 9) * 15;
  const day = Math.floor(shipAt / 1440) + 1 + (rnd() < 0.4 ? 1 : 0);
  return day * 1440 + 8 * 60 + Math.floor(rnd() * 41) * 15;
}

/** Warenkorb bestellen und mit NXC aus dem Wallet bezahlen */
export function placeGearOrder(cart: CartLine[], express = false): string | null {
  const s = st();
  const lines = cart.filter((l) => l.qty > 0).map((l) => ({ def: l.def, qty: Math.floor(l.qty) }));
  const err = gearOrderBlocked(s, lines, express);
  if (err) return err;
  const now = absNow(s);
  const total = cartTotal(lines, express, s.time.day);
  const shipAt = now + GEAR_SHIP_DELAY;
  const eta = rollGearEta(shipAt, express);
  let number = '';
  s.updateGearShop((g) => {
    g.seq += 1;
    number = `PB-${48200 + g.seq}`;
    g.orders.unshift({ id: `gear-${g.seq}`, number, lines: structuredClone(lines), ordered: structuredClone(lines), total, express, created: now, shipAt, eta, status: 'bezahlt' });
    if (g.orders.length > 40) g.orders.length = 40;
  });
  s.updateUnderground((u) => {
    // bookLedger bucht das Wallet selbst
    bookLedger(u, 'kauf', `Ausrüstung ${number}: ${lines.map((l) => `${l.qty} × ${INV_ITEMS[l.def].name}`).join(', ')}`, -total, 0);
    u.totals.bought = round2(u.totals.bought + total);
    // Werkzeug fällt weniger auf als heiße Ware, aber nicht gar nicht
    addHeat(u, 0.4 * lines.reduce((n, l) => n + l.qty, 0));
  });
  sound('store');
  return null;
}

/** Offene Sendungen für Anzeige und GPS */
export const readyOrders = (s: Pick<GameState, 'gearShop'> = st()): GearOrder[] => s.gearShop.orders.filter((o) => o.status === 'abholbereit');

/** Gesamtgewicht der restlichen Positionen einer Sendung */
export const orderWeight = (o: GearOrder): number => round2(o.lines.reduce((sum, l) => sum + (INV_ITEMS[l.def]?.weight ?? 0) * l.qty, 0));

function freeLocker(orders: GearOrder[], seed: number): number {
  const used = new Set(orders.filter((o) => o.status === 'abholbereit').map((o) => o.locker));
  const rnd = seeded(seed);
  const start = Math.floor(rnd() * LOCKER_COUNT);
  for (let i = 0; i < LOCKER_COUNT; i++) {
    const n = ((start + i) % LOCKER_COUNT) + 1;
    if (!used.has(n)) return n;
  }
  return 0;
}

/**
 * Sendung an der Paketstation abholen: nimmt alle Positionen, die ins Inventar passen (eine Tasche aus der Sendung
 * wird dabei sofort umgehängt, wenn noch keine getragen wird – sonst passt oft nichts weiter). Rest bleibt im Fach.
 */
export function pickupGearOrder(orderId: string): string | null {
  const s = st();
  const o = s.gearShop.orders.find((x) => x.id === orderId);
  if (!o) return 'Sendung nicht gefunden.';
  if (o.status !== 'abholbereit') return o.status === 'abgeholt' ? 'Die Sendung ist bereits abgeholt.' : 'Die Sendung liegt (noch) nicht in der Paketstation.';
  const taken: string[] = [];
  const left: { def: string; qty: number }[] = [];
  // Taschen zuerst (erhöhen die Tragfähigkeit), dann leichte vor schweren Gegenständen
  const order = o.lines.slice().sort((a, b) => (INV_ITEMS[b.def].carry ?? 0) - (INV_ITEMS[a.def].carry ?? 0) || INV_ITEMS[a.def].weight - INV_ITEMS[b.def].weight);
  for (const l of order) {
    let got = 0;
    for (let i = 0; i < l.qty; i++) {
      if (giveItem(l.def, 1)) break;
      got++;
      const def = INV_ITEMS[l.def];
      if (def.use === 'tasche' && !st().playerInv.bag) {
        const inv = st().playerInv;
        const e = inv.items.filter((x) => x.def === l.def).at(-1);
        if (e) st().updatePlayerInv((x: PlayerInvState) => (x.bag = e.uid));
      }
    }
    if (got) taken.push(`${got > 1 ? `${got} × ` : ''}${INV_ITEMS[l.def].name}`);
    if (l.qty - got > 0) left.push({ def: l.def, qty: l.qty - got });
  }
  if (!taken.length) {
    const first = order[0];
    return canAdd(st().playerInv, first.def, 1) ?? 'Nichts passt mehr ins Inventar.';
  }
  const now = absNow(s);
  s.updateGearShop((g) => {
    const x = g.orders.find((y) => y.id === orderId)!;
    x.lines = left;
    if (!left.length) {
      x.status = 'abgeholt';
      x.doneAt = now;
    }
  });
  sound('pickup');
  notify(
    left.length
      ? `Entnommen: ${taken.join(', ')}. Der Rest bleibt in Fach ${o.locker} – zu schwer. Leg etwas ab oder häng eine Tasche um.`
      : `Entnommen: ${taken.join(', ')}. Liegt jetzt in deinem Inventar (I).`,
    left.length ? 'warning' : 'success',
    `Paketstation · Fach ${o.locker}`,
  );
  return null;
}

/** Sendungsstatus fortschreiben (Simulationskette, idempotent, Wiedereintrittsschutz) */
let busy = false;
export function processGearShop(): void {
  if (busy) return;
  const s = st();
  const g = s.gearShop;
  if (!g.orders.length) return;
  const now = absNow(s);
  const due = g.orders.some(
    (o) => (o.status === 'bezahlt' && o.shipAt <= now) || (o.status === 'versandt' && o.eta <= now) || (o.status === 'abholbereit' && (o.expires ?? Infinity) <= now),
  );
  if (!due) return;
  busy = true;
  try {
    const arrived: GearOrder[] = [];
    const returned: GearOrder[] = [];
    s.updateGearShop((x) => {
      for (const o of x.orders) {
        if (o.status === 'bezahlt' && o.shipAt <= now) o.status = 'versandt';
        if (o.status === 'versandt' && o.eta <= now) {
          const locker = freeLocker(x.orders, o.eta + Number(o.id.replace(/\D/g, '')) * 31);
          if (!locker) continue; // alle Fächer belegt – später erneut
          o.status = 'abholbereit';
          o.locker = locker;
          o.code = String(1000 + Math.floor(seeded(o.eta * 7 + locker)() * 9000));
          o.expires = o.eta + GEAR_PICKUP_DAYS * 1440;
          arrived.push(structuredClone(o));
        }
        if (o.status === 'abholbereit' && (o.expires ?? Infinity) <= now) {
          o.status = 'zurueck';
          o.doneAt = now;
          returned.push(structuredClone(o));
        }
      }
    });
    for (const o of arrived) {
      const day = Math.floor(o.eta / 1440) + 1;
      const list = o.lines.map((l) => `${l.qty} × ${INV_ITEMS[l.def].name}`);
      s.addMail({
        id: `paketbox-${o.id}`,
        from: 'PaketBox 24/7 <benachrichtigung@paketbox.example>',
        subject: `Ihre Sendung ${o.number} liegt in Fach ${o.locker}`,
        day,
        time: formatClock(o.eta % 1440),
        kind: 'lieferung',
        body: [
          'Guten Tag,',
          `Ihre Sendung ${o.number} wurde in die Paketstation ${PARCEL_STATION.name}, ${PARCEL_STATION.street} ${PARCEL_STATION.number}, eingelegt.`,
          `Fach: ${o.locker} · Abholcode: ${o.code}`,
          `Inhalt laut Absender: ${list.join(', ')}.`,
          `Bitte holen Sie die Sendung bis Tag ${Math.floor((o.expires ?? 0) / 1440) + 1}, ${formatClock((o.expires ?? 0) % 1440)} ab. Danach geht sie an den Absender zurück.`,
          'Ihr PaketBox-Team',
        ],
      });
      notify(`Sendung ${o.number} liegt in Fach ${o.locker} (Code ${o.code}) der Paketstation an der Gewerbestraße. Abholfrist 3 Tage.`, 'info', 'Paketstation');
    }
    for (const o of returned) notify(`Sendung ${o.number} wurde nicht abgeholt und geht an den Absender zurück – das Geld ist weg.`, 'warning', 'Paketstation');
  } finally {
    busy = false;
  }
}
