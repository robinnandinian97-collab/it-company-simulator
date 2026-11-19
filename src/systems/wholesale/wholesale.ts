import { gameStore, type GameState } from '@/state/gameStore';
import { HARDWARE, KIND_LABEL } from '@/data/hardware';
import { formatClock, formatMoney, uid } from '@/core/format';
import { notify, sound } from '@/core/events';
import type { ComponentKind, HardwareComponent, WholesaleOffer, WholesaleOrder, WholesaleOrderLine } from '@/types/domain';
import { absNow, absToText } from '@/systems/tickets/tickets';
import { inventoryCount, storageCapacity } from '@/systems/company/expansion';

/**
 * Großhandel mit zwei Bereichen:
 *  - „Sofort lieferbar“: wechselndes Sortiment (alle REFRESH_DAYS Spieltage), begrenzter Bestand,
 *    variable Preise und Sonderangebote, Lieferung sofort per Kurier (Zuschlag).
 *  - „Erweiterter Katalog“: alle Katalogartikel (HARDWARE mit shop: true) zum Listenpreis.
 *    Lieferzeit je Position zufällig innerhalb der Spanne des Artikels (1–5 Spieltage) und zu
 *    einer zufälligen Uhrzeit im Zustellfenster – beim Bestellen ausgewürfelt und als eta gespeichert
 *    (wird beim Laden nie neu berechnet). Ware zählt erst nach Eintreffen als Lagerbestand.
 * Bestellungen werden im Spielstand gespeichert; processWholesale() liefert fällige Positionen aus.
 */
export const REFRESH_DAYS = 2;
export const OFFER_COUNT = 9;
/** Typische Zustellzeit (Anzeige von Schätzungen) */
export const DELIVERY_MINUTE = 9 * 60 + 30;
/** Zustellfenster für Katalogware: 08:00–16:00 Uhr in 15-Minuten-Schritten */
export const DELIVERY_WINDOW = { from: 8 * 60, to: 16 * 60, step: 15 } as const;
export const MAX_QTY = 50;

export const SHIPPING = {
  sofort: { fee: 14.9, freeFrom: 400, label: 'Kurierzuschlag (Sofortlieferung)' },
  katalog: { fee: 9.9, freeFrom: 250, label: 'Versandkosten' },
} as const;

export interface Category {
  id: string;
  label: string;
  kinds: ComponentKind[];
}

export const CATEGORIES: Category[] = [
  { id: 'cpu', label: 'Prozessoren', kinds: ['cpu'] },
  { id: 'mainboard', label: 'Mainboards', kinds: ['mainboard'] },
  { id: 'ram', label: 'Arbeitsspeicher (RAM)', kinds: ['ram'] },
  { id: 'gpu', label: 'Grafikkarten', kinds: ['gpu'] },
  { id: 'psu', label: 'Netzteile', kinds: ['psu'] },
  { id: 'ssd', label: 'SSDs', kinds: ['ssd'] },
  { id: 'hdd', label: 'Festplatten (HDD)', kinds: ['hdd'] },
  { id: 'cooler', label: 'Kühler', kinds: ['cooler'] },
  { id: 'case', label: 'Gehäuse', kinds: ['case'] },
  { id: 'fan', label: 'Lüfter', kinds: ['fan'] },
  { id: 'network', label: 'Netzwerkgeräte', kinds: ['network'] },
  { id: 'server', label: 'Serverhardware', kinds: ['server'] },
  { id: 'accessory', label: 'Zubehör', kinds: ['accessory', 'paste'] },
];

export const categoryOf = (hw: HardwareComponent): Category => CATEGORIES.find((c) => c.kinds.includes(hw.kind)) ?? CATEGORIES[CATEGORIES.length - 1];

/** Standard-Lieferzeit je Bauteilart, falls der Artikel keine eigene angibt */
const DEFAULT_LEAD: Record<ComponentKind, number> = {
  cpu: 2,
  mainboard: 2,
  ram: 1,
  gpu: 3,
  psu: 2,
  ssd: 1,
  hdd: 2,
  cooler: 2,
  case: 3,
  fan: 1,
  paste: 1,
  network: 2,
  server: 4,
  accessory: 1,
};

export const leadDays = (hw: HardwareComponent): number => Math.max(1, Math.min(5, hw.leadDays ?? DEFAULT_LEAD[hw.kind] ?? 2));

/** Mögliche Lieferzeit eines Artikels in Spieltagen: typische Lieferzeit −1 bis +2, begrenzt auf 1–5 */
export function leadRange(hw: HardwareComponent): [number, number] {
  const typical = leadDays(hw);
  return [Math.max(1, typical - 1), Math.min(5, typical + 2)];
}

/**
 * Liefertermin einer Position auswürfeln (Tag innerhalb der Spanne, Uhrzeit im Zustellfenster).
 * Wird genau einmal beim Bestellen aufgerufen; das Ergebnis steht danach als eta im Spielstand.
 */
export function rollDelivery(now: number, hw: HardwareComponent, rnd: () => number = Math.random): number {
  const [min, max] = leadRange(hw);
  const days = min + Math.min(max - min, Math.floor(rnd() * (max - min + 1)));
  const slots = (DELIVERY_WINDOW.to - DELIVERY_WINDOW.from) / DELIVERY_WINDOW.step + 1;
  const minute = DELIVERY_WINDOW.from + Math.min(slots - 1, Math.floor(rnd() * slots)) * DELIVERY_WINDOW.step;
  return (Math.floor(now / 1440) + days) * 1440 + minute;
}

export const catalogItems = (): HardwareComponent[] => Object.values(HARDWARE).filter((x) => x.shop);

/** Kurzbeschreibung der wichtigsten Kompatibilitätsdaten */
export function keyData(x: HardwareComponent): string {
  return [
    x.socket,
    x.ramType,
    x.formFactor && x.kind === 'mainboard' ? x.formFactor : '',
    x.kind === 'cpu' ? `${x.watts} W${x.igpu ? ', iGPU' : ''}` : '',
    x.capacityGb && (x.kind === 'ram' || x.kind === 'ssd' || x.kind === 'hdd') ? `${x.capacityGb >= 1000 ? `${x.capacityGb / 1000} TB` : `${x.capacityGb} GB`}` : '',
    x.coolerCapacity ? `bis ${x.coolerCapacity} W, ${x.height} mm` : '',
    x.length ? `${x.length} mm` : '',
    x.kind === 'psu' ? `${x.watts} W` : '',
    x.supportsForm ? x.supportsForm.join('/') : '',
    x.kind === 'network' || x.kind === 'server' || x.kind === 'accessory' ? Object.values(x.specs)[0] : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// ---------------------------------------------------------------- Sofort-Sortiment
function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

/** Sortiment für einen Spieltag erzeugen (reproduzierbar je Tag) */
export function generateOffers(day: number): WholesaleOffer[] {
  const rnd = seeded(day * 7919 + 101);
  const pool = [...catalogItems()];
  // Fisher-Yates mit Tages-Zufall
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, OFFER_COUNT).map((hw) => {
    const deal = rnd() < 0.3;
    // Sofortverfügbarkeit kostet meist etwas mehr, Restposten gibt es günstiger
    const factor = deal ? 0.78 + rnd() * 0.12 : 1 + rnd() * 0.15;
    const expensive = hw.price >= 1000;
    return {
      componentId: hw.id,
      price: Math.max(1, Math.round(hw.price * factor)),
      stock: expensive ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 5),
      deal,
    };
  });
}

/** Restbestand eines Sofort-Angebots */
export const offerOf = (s: GameState, componentId: string): WholesaleOffer | undefined => s.wholesale.offers.find((o) => o.componentId === componentId);

// ---------------------------------------------------------------- Warenkorb
export interface CartLine {
  componentId: string;
  qty: number;
  source: 'sofort' | 'katalog';
}

export interface CartTotals {
  groups: Record<'sofort' | 'katalog', { subtotal: number; shipping: number; count: number }>;
  total: number;
  errors: string[];
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

export function unitPrice(s: GameState, line: CartLine): number | null {
  const hw = HARDWARE[line.componentId];
  if (!hw?.shop) return null;
  if (line.source === 'katalog') return hw.price;
  return offerOf(s, line.componentId)?.price ?? null;
}

export function shippingFor(source: 'sofort' | 'katalog', subtotal: number): number {
  if (subtotal <= 0) return 0;
  const rule = SHIPPING[source];
  return subtotal >= rule.freeFrom ? 0 : rule.fee;
}

export function cartTotals(s: GameState, cart: CartLine[]): CartTotals {
  const groups = { sofort: { subtotal: 0, shipping: 0, count: 0 }, katalog: { subtotal: 0, shipping: 0, count: 0 } };
  const errors: string[] = [];
  for (const line of cart) {
    const hw = HARDWARE[line.componentId];
    const price = unitPrice(s, line);
    if (!hw || price === null) {
      errors.push(`${hw?.name ?? line.componentId}: nicht mehr im Sofort-Sortiment.`);
      continue;
    }
    if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > MAX_QTY) errors.push(`${hw.name}: ungültige Menge.`);
    if (line.source === 'sofort') {
      const stock = offerOf(s, line.componentId)?.stock ?? 0;
      if (line.qty > stock) errors.push(`${hw.name}: nur noch ${stock} Stück sofort lieferbar.`);
    }
    groups[line.source].subtotal = round2(groups[line.source].subtotal + price * line.qty);
    groups[line.source].count += line.qty;
  }
  for (const k of ['sofort', 'katalog'] as const) groups[k].shipping = shippingFor(k, groups[k].subtotal);
  const total = round2(groups.sofort.subtotal + groups.sofort.shipping + groups.katalog.subtotal + groups.katalog.shipping);
  return { groups, total, errors };
}

/** Lieferzeitpunkt: am Liefertag um 09:30 Uhr */
export function etaFor(now: number, days: number): number {
  return (Math.floor(now / 1440) + days) * 1440 + DELIVERY_MINUTE;
}

const mailTime = (abs: number): { day: number; time: string } => ({ day: Math.floor(abs / 1440) + 1, time: formatClock(abs % 1440) });

/**
 * Warenkorb bestellen. Sofort-Positionen gehen direkt ins Lager, Katalog-Positionen werden
 * als offene Lieferung angelegt. Kosten werden sofort vom Firmenkonto gebucht.
 */
export function checkout(cart: CartLine[], rnd: () => number = Math.random): { ok: boolean; message: string; orders: string[] } {
  const s = gameStore.getState();
  if (!cart.length) return { ok: false, message: 'Der Warenkorb ist leer.', orders: [] };
  const totals = cartTotals(s, cart);
  if (totals.errors.length) return { ok: false, message: totals.errors.join(' '), orders: [] };
  if (s.company.money < totals.total) return { ok: false, message: `Nicht genug Kapital: Die Bestellung kostet ${formatMoney(totals.total)}, verfügbar sind ${formatMoney(s.company.money)}.`, orders: [] };
  // Lagerkapazität: Bestand + unterwegs + Bestellung (größer mit dem Hardwarelager)
  const incoming = Object.values(inTransit()).reduce((a, n) => a + n, 0);
  const qty = cart.reduce((a, l) => a + l.qty, 0);
  const cap = storageCapacity(s);
  if (inventoryCount(s) + incoming + qty > cap)
    return { ok: false, message: `Das Lager ist zu klein: ${inventoryCount(s)} Teile auf Lager, ${incoming} unterwegs, Kapazität ${cap}. Mehr Platz schafft das Hardwarelager (Firmenentwicklung).`, orders: [] };

  const now = absNow(s);
  const created: string[] = [];
  for (const source of ['sofort', 'katalog'] as const) {
    const lines = cart.filter((l) => l.source === source);
    if (!lines.length) continue;
    const st = gameStore.getState();
    const seq = st.wholesale.seq + 1;
    const number = `B-${seq}`;
    const orderLines: WholesaleOrderLine[] = lines.map((l) => {
      const hw = HARDWARE[l.componentId];
      // Liefertermin je Position: zufällig, aber fest gespeichert (kein Neuwürfeln beim Laden)
      const eta = source === 'sofort' ? now : rollDelivery(now, hw, rnd);
      return { componentId: l.componentId, qty: l.qty, unitPrice: unitPrice(st, l)!, eta, deliveredAt: source === 'sofort' ? now : undefined };
    });
    const group = totals.groups[source];
    const order: WholesaleOrder = { id: uid('ord'), number, created: now, source, lines: orderLines, shipping: group.shipping, total: round2(group.subtotal + group.shipping) };
    st.updateWholesale((w) => {
      w.seq = seq;
      w.orders.push(order);
      if (source === 'sofort') for (const l of lines) {
        const o = w.offers.find((x) => x.componentId === l.componentId);
        if (o) o.stock = Math.max(0, o.stock - l.qty);
      }
    });
    gameStore.getState().addTransaction(-group.subtotal, `Großhandel ${number} (${source === 'sofort' ? 'sofort lieferbar' : 'Katalog'}, ${group.count} Artikel)`, 'hardware');
    if (group.shipping > 0) gameStore.getState().addTransaction(-group.shipping, `${SHIPPING[source].label} ${number}`, 'hardware');
    if (source === 'sofort') {
      for (const l of lines) gameStore.getState().addInventory(l.componentId, l.qty);
    } else {
      const t = mailTime(now);
      gameStore.getState().addMail({
        id: `mail-${order.id}-conf`,
        kind: 'bestellung',
        from: 'TechDistri Großhandel <bestellung@techdistri.example>',
        subject: `Bestellbestätigung ${number}`,
        day: t.day,
        time: t.time,
        body: [
          'Vielen Dank für Ihre Bestellung. Folgende Positionen sind bestellt:',
          ...orderLines.map((l) => `• ${l.qty} × ${HARDWARE[l.componentId].name} – voraussichtlich ${absToText(l.eta)}`),
          `Warenwert ${formatMoney(group.subtotal)}${group.shipping ? ` zzgl. ${formatMoney(group.shipping)} Versand` : ' (versandkostenfrei)'}. Der Betrag wurde von Ihrem Geschäftskonto abgebucht.`,
          'Die Ware wird bei Eintreffen automatisch in Ihr Ersatzteillager übernommen.',
        ],
      });
    }
    created.push(number);
  }
  sound('cash');
  const sofortCount = totals.groups.sofort.count;
  const katalogCount = totals.groups.katalog.count;
  const parts = [sofortCount ? `${sofortCount} Artikel sofort im Lager` : '', katalogCount ? `${katalogCount} Artikel bestellt (offene Lieferungen)` : ''].filter(Boolean);
  const message = `${created.join(', ')}: ${parts.join(' · ')} · ${formatMoney(totals.total)} abgebucht.`;
  notify(message, 'success', 'Großhandel');
  return { ok: true, message, orders: created };
}

// ---------------------------------------------------------------- Lieferungen
export type LineStatus = 'bestellt' | 'versandt' | 'in Zustellung' | 'geliefert';

export function lineStatus(line: WholesaleOrderLine, now = absNow()): LineStatus {
  if (line.deliveredAt !== undefined) return 'geliefert';
  const left = line.eta - now;
  if (left <= 12 * 60) return 'in Zustellung';
  if (left <= 36 * 60) return 'versandt';
  return 'bestellt';
}

/** Noch nicht eingetroffene Mengen je Artikel (zählen NICHT als Lagerbestand) */
export function inTransit(s: GameState = gameStore.getState()): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of s.wholesale.orders) for (const l of o.lines) if (l.deliveredAt === undefined) out[l.componentId] = (out[l.componentId] ?? 0) + l.qty;
  return out;
}

export function openLines(s: GameState = gameStore.getState()): { order: WholesaleOrder; line: WholesaleOrderLine }[] {
  const out: { order: WholesaleOrder; line: WholesaleOrderLine }[] = [];
  for (const order of s.wholesale.orders) for (const line of order.lines) if (line.deliveredAt === undefined) out.push({ order, line });
  return out.sort((a, b) => a.line.eta - b.line.eta);
}

let processing = false;

/** Sortiment wechseln und fällige Lieferungen ins Lager übernehmen (läuft in der Store-Kette) */
export function processWholesale(): void {
  if (processing) return;
  const s0 = gameStore.getState();
  if (s0.mode === 'boot' || s0.mode === 'menu') return;
  processing = true;
  try {
    const day = s0.time.day;
    if (day >= s0.wholesale.nextRefreshDay || !s0.wholesale.offers.length) {
      gameStore.getState().updateWholesale((w) => {
        w.offers = generateOffers(day);
        w.offersDay = day;
        w.nextRefreshDay = day + REFRESH_DAYS;
      });
    }
    const now = absNow(gameStore.getState());
    const due = gameStore.getState().wholesale.orders.filter((o) => o.lines.some((l) => l.deliveredAt === undefined && l.eta <= now));
    if (!due.length) return;
    const delivered: { order: WholesaleOrder; lines: WholesaleOrderLine[] }[] = [];
    gameStore.getState().updateWholesale((w) => {
      for (const o of w.orders) {
        const lines = o.lines.filter((l) => l.deliveredAt === undefined && l.eta <= now);
        if (!lines.length) continue;
        for (const l of lines) l.deliveredAt = l.eta;
        delivered.push({ order: structuredClone(o), lines: structuredClone(lines) });
      }
    });
    for (const { order, lines } of delivered) {
      for (const l of lines) gameStore.getState().addInventory(l.componentId, l.qty);
      const rest = order.lines.filter((l) => l.deliveredAt === undefined);
      const at = Math.max(...lines.map((l) => l.eta));
      const t = mailTime(at);
      gameStore.getState().addMail({
        id: `mail-${order.id}-${lines.map((l) => l.componentId).join('-')}-${at}`,
        kind: 'lieferung',
        from: 'TechDistri Logistik <lieferung@techdistri.example>',
        subject: `Lieferung eingetroffen – Bestellung ${order.number}`,
        day: t.day,
        time: t.time,
        body: [
          'Ihre Lieferung wurde zugestellt und in Ihr Ersatzteillager übernommen:',
          ...lines.map((l) => `• ${l.qty} × ${HARDWARE[l.componentId]?.name ?? l.componentId} (${KIND_LABEL[HARDWARE[l.componentId]?.kind ?? 'case']})`),
          rest.length ? `Noch ausstehend: ${rest.map((l) => `${l.qty} × ${HARDWARE[l.componentId]?.name} (voraussichtlich ${absToText(l.eta)})`).join(', ')}.` : 'Die Bestellung ist damit vollständig geliefert.',
          'Den Lagerbestand sehen Sie im Firmenmenü unter „Inventar“.',
        ],
      });
      notify(`${lines.map((l) => `${l.qty} × ${HARDWARE[l.componentId]?.name}`).join(', ')} – liegt im Ersatzteillager.`, 'success', `Lieferung ${order.number} eingetroffen`);
    }
    sound('store');
  } finally {
    processing = false;
  }
}
