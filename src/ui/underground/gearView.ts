import './gear.css';
import type { GameState } from '@/state/gameStore';
import { formatClock, formatMoney } from '@/core/format';
import { h } from '../dom';
import { itemIcon } from '../inventory/itemIcons';
import { INV_ITEMS, RARITY_COLOR, RARITY_LABEL } from '@/data/inventoryItems';
import { GEAR_OFFERS, GEAR_PICKUP_DAYS, GEAR_SHIPPING, PARCEL_STATION } from '@/data/gear';
import type { GearOrder } from '@/types/inventory';
import { rateFor } from '@/systems/underground/model';
import { cartTotal, gearOrderBlocked, gearPrice, orderWeight, placeGearOrder } from '@/systems/underground/gear';
import { countOf } from '@/systems/inventory/inventory';

export interface GearUiState {
  cart: Record<string, number>;
  express: boolean;
}
interface Ctx {
  rerender(): void;
  run(fn: () => string | null, okText?: string): void;
  section(title: string, sub: string, ...children: (Node | null)[]): HTMLElement;
}

const nxc = (v: number): string => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} NXC`;
const abs = (s: GameState) => (s.time.day - 1) * 1440 + s.time.minute;
const when = (m: number) => `Tag ${Math.floor(m / 1440) + 1}, ${formatClock(m % 1440)}`;

const STEPS: { id: GearOrder['status']; label: string }[] = [
  { id: 'bezahlt', label: 'Bezahlt' },
  { id: 'versandt', label: 'Versandt' },
  { id: 'abholbereit', label: 'In der Paketstation' },
  { id: 'abgeholt', label: 'Abgeholt' },
];

/**
 * Schattenmarkt → „Ausrüstung“ (Erweiterung W2): Sortiment mit Icons, Warenkorb, Versandart, Bezahlung in NXC und
 * Sendungsverfolgung bis zur Abholung an der Paketstation.
 */
export function renderGearView(s: GameState, ui: GearUiState, ctx: Ctx): HTMLElement {
  const day = s.time.day;
  const rate = rateFor(day);
  const cart = Object.entries(ui.cart)
    .filter(([, q]) => q > 0)
    .map(([def, qty]) => ({ def, qty }));
  const total = cartTotal(cart, ui.express, day);
  const why = gearOrderBlocked(s, cart, ui.express);

  // ---------------------------------------------------------------- Sortiment
  const cards = GEAR_OFFERS.map((o) => {
    const def = INV_ITEMS[o.def];
    const q = ui.cart[o.def] ?? 0;
    const owned = countOf(s.playerInv, o.def);
    const set = (n: number) => {
      ui.cart[o.def] = Math.max(0, Math.min(o.max, n));
      ctx.rerender();
    };
    return h(
      'div',
      { class: `gear-card ${q ? 'in-cart' : ''}`, style: `--rc:${RARITY_COLOR[def.rarity]}` },
      h('div', { class: 'gear-icon' }, itemIcon(def.icon, 64)),
      h(
        'div',
        { class: 'gear-info' },
        h('div', { class: 'gear-name' }, def.name, owned ? h('span', { class: 'ug-tag ok' }, `${owned} im Inventar`) : null),
        h('div', { class: 'gear-meta' }, `${RARITY_LABEL[def.rarity]} · ${def.weight.toLocaleString('de-DE')} kg · Händler ${o.seller}`),
        h('div', { class: 'gear-desc' }, def.desc),
      ),
      h(
        'div',
        { class: 'gear-buy' },
        h('b', { class: 'ug-mono' }, nxc(gearPrice(o.def, day))),
        h('span', { class: 'ug-muted' }, `≈ ${formatMoney(o.eur)}`),
        h(
          'div',
          { class: 'gear-qty' },
          h('button', { class: 'ug-btn', disabled: q <= 0, onclick: () => set(q - 1), 'aria-label': 'weniger' }, '−'),
          h('span', { class: 'ug-mono' }, String(q)),
          h('button', { class: 'ug-btn', disabled: q >= o.max, title: `höchstens ${o.max} je Bestellung`, onclick: () => set(q + 1), 'aria-label': 'mehr' }, '+'),
        ),
      ),
    );
  });

  // ---------------------------------------------------------------- Warenkorb
  const ship = (express: boolean) =>
    h(
      'label',
      { class: `gear-ship ${ui.express === express ? 'active' : ''}` },
      h('input', { type: 'radio', name: 'gear-ship', checked: ui.express === express, onchange: () => ((ui.express = express), ctx.rerender()) }),
      h('span', {}, express ? GEAR_SHIPPING.express.label : GEAR_SHIPPING.standard.label),
      h('small', {}, express ? `+${GEAR_SHIPPING.express.surcharge * 100} % · noch heute` : 'ohne Aufpreis'),
    );
  const weight = cart.reduce((sum, l) => sum + INV_ITEMS[l.def].weight * l.qty, 0);
  const cartBox = h(
    'div',
    { class: 'ug-card gear-cart' },
    h('h3', {}, 'Warenkorb'),
    cart.length
      ? h('div', { class: 'gear-lines' }, ...cart.map((l) => h('div', { class: 'gear-line' }, h('span', {}, `${l.qty} × ${INV_ITEMS[l.def].name}`), h('span', { class: 'ug-mono' }, nxc(gearPrice(l.def, day) * l.qty)))))
      : h('p', { class: 'ug-muted' }, 'Noch leer – wähle Artikel mit „+“.'),
    h('div', { class: 'gear-ships' }, ship(false), ship(true)),
    h('div', { class: 'gear-line total' }, h('span', {}, 'Gesamt'), h('b', { class: 'ug-mono' }, nxc(total))),
    h('div', { class: 'ug-muted' }, `≈ ${formatMoney(total * rate)} · Gewicht ${weight.toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg · Wallet ${nxc(s.underground.wallet)}`),
    h(
      'button',
      {
        class: 'ug-btn primary gear-order',
        disabled: !!why,
        title: why ?? '',
        onclick: () => {
          const snapshot = cart.map((l) => `${l.qty} × ${INV_ITEMS[l.def].name}`).join(', ');
          ctx.run(() => {
            const err = placeGearOrder(cart, ui.express);
            if (!err) ui.cart = {};
            return err;
          }, `Bezahlt: ${snapshot}. Lieferung an die Paketstation ${PARCEL_STATION.name}, ${PARCEL_STATION.street} – du bekommst Fach und Abholcode per Mail.`);
        },
      },
      'Kostenpflichtig bestellen',
    ),
    cart.length && why ? h('div', { class: 'ug-muted', style: 'color:#ffb3ae' }, why) : null,
    h('p', { class: 'ug-muted' }, `Keine Lieferung in den Keller: Abholung an der Paketstation (Gewerbestraße, am Park). Abholfrist ${GEAR_PICKUP_DAYS} Tage, danach geht die Sendung ohne Erstattung zurück.`),
  );

  // ---------------------------------------------------------------- Sendungen
  const now = abs(s);
  const orders = s.gearShop.orders.slice(0, 12).map((o) => {
    const stepIdx = STEPS.findIndex((x) => x.id === o.status);
    const status =
      o.status === 'bezahlt'
        ? `Versand ab ${when(o.shipAt)}`
        : o.status === 'versandt'
          ? `Voraussichtlich ${when(o.eta)}${o.express ? ' (Express)' : ''}`
          : o.status === 'abholbereit'
            ? `Fach ${o.locker} · Code ${o.code} · abholen bis ${when(o.expires ?? 0)}${o.lines.length && o.ordered.length !== o.lines.length ? ' (teilweise abgeholt)' : ''}`
            : o.status === 'abgeholt'
              ? `Abgeholt ${when(o.doneAt ?? now)}`
              : `Nicht abgeholt – zurück an Absender (${when(o.doneAt ?? now)})`;
    return h(
      'div',
      { class: `gear-order-row ${o.status}` },
      h('div', { class: 'gear-order-head' }, h('b', { class: 'ug-mono' }, o.number), h('span', {}, o.ordered.map((l) => `${l.qty} × ${INV_ITEMS[l.def].name}`).join(', ')), h('span', { class: 'ug-mono' }, nxc(o.total))),
      o.status === 'zurueck'
        ? h('div', { class: 'gear-steps' }, h('span', { class: 'gear-step fail' }, 'Zurück an Absender'))
        : h('div', { class: 'gear-steps' }, ...STEPS.map((x, i) => h('span', { class: `gear-step ${i < stepIdx ? 'done' : i === stepIdx ? 'now' : ''}` }, x.label))),
      h('div', { class: 'ug-muted' }, status, o.status === 'abholbereit' ? ` · Restgewicht ${orderWeight(o).toLocaleString('de-DE')} kg` : ''),
    );
  });

  return ctx.section(
    'Ausrüstung',
    `Werkzeug und Taschen für Nachteinsätze (fiktive Spielgegenstände) · Preise zum Tageskurs ${formatMoney(rate)} / NXC · Lieferung an die Paketstation`,
    h('div', { class: 'gear-layout' }, h('div', { class: 'gear-list' }, ...cards), cartBox),
    h('h2', { style: 'margin-top:22px' }, 'Sendungen'),
    orders.length ? h('div', { class: 'gear-orders' }, ...orders) : h('p', { class: 'ug-muted' }, 'Noch keine Ausrüstung bestellt.'),
  );
}
