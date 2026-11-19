import type { GameState } from '@/state/gameStore';
import { formatMoney } from '@/core/format';
import { HARDWARE } from '@/data/hardware';
import type { HardwareComponent } from '@/types/domain';
import {
  CATEGORIES,
  MAX_QTY,
  REFRESH_DAYS,
  SHIPPING,
  cartTotals,
  catalogItems,
  categoryOf,
  checkout,
  inTransit,
  keyData,
  leadRange,
  lineStatus,
  offerOf,
  openLines,
  type CartLine,
} from '@/systems/wholesale/wholesale';
import { absNow, absToText } from '@/systems/tickets/tickets';
import { h, icon } from '../dom';

/**
 * Firmenmenü → Großhandel: „Sofort lieferbar“, „Erweiterter Katalog“, „Offene Lieferungen“
 * und Warenkorb. Die Logik liegt in systems/wholesale.
 */
export type ShopTab = 'sofort' | 'katalog' | 'lieferungen';

export interface ShopUi {
  tab: ShopTab;
  search: string;
  category: string;
  qty: Record<string, number>;
  cart: CartLine[];
  showDelivered: boolean;
  message: { kind: 'ok' | 'error'; text: string } | null;
}

export const newShopUi = (): ShopUi => ({ tab: 'sofort', search: '', category: '', qty: {}, cart: [], showDelivered: false, message: null });

type Ctx = { s: GameState; rerender(): void; shopUi: ShopUi };

const money = (v: number) => formatMoney(v);
const pill = (text: string, tone = '') => h('span', { class: `mg-pill ${tone}` }, text);
const card = (title: string | null, ...children: (Node | string | null)[]) => h('section', { class: 'mg-card' }, title ? h('h3', {}, title) : null, ...children);
const table = (headers: string[], rows: (string | Node)[][], align: ('l' | 'r')[] = [], empty = 'Keine Einträge.') =>
  rows.length
    ? h('div', { class: 'mg-table-wrap' }, h('table', { class: 'mg-table' }, h('thead', {}, h('tr', {}, ...headers.map((x, i) => h('th', { class: align[i] === 'r' ? 'r' : '' }, x)))), h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h('td', { class: align[i] === 'r' ? 'r' : '' }, c)))))))
    : h('div', { class: 'mg-empty' }, empty);

/** Spieltag (1-basiert) zu einer absoluten Spielminute */
const dayOf = (abs: number): number => Math.floor(abs / 1440) + 1;

const STATUS_TONE: Record<string, string> = { bestellt: '', versandt: 'accent', 'in Zustellung': 'warn', geliefert: 'ok' };

/** Menge im Warenkorb für einen Artikel und Bereich */
const inCart = (ui: ShopUi, id: string, source: CartLine['source']): number => ui.cart.find((l) => l.componentId === id && l.source === source)?.qty ?? 0;

function addToCart(c: Ctx, id: string, source: CartLine['source'], qty: number): void {
  const ui = c.shopUi;
  const line = ui.cart.find((l) => l.componentId === id && l.source === source);
  if (line) line.qty = Math.min(MAX_QTY, line.qty + qty);
  else ui.cart.push({ componentId: id, qty, source });
  ui.message = { kind: 'ok', text: `${qty} × ${HARDWARE[id].name} im Warenkorb (${source === 'sofort' ? 'sofort lieferbar' : 'Katalog'}).` };
  c.rerender();
}

/** Suchfeld + Kategorienfilter (Fokus bleibt beim Tippen erhalten) */
function filters(c: Ctx, items: HardwareComponent[]): HTMLElement {
  const ui = c.shopUi;
  const search = h('input', { class: 'mg-select ws-search', id: 'ws-search', type: 'search', placeholder: 'Suche nach Name, Hersteller, Sockel …', value: ui.search, 'aria-label': 'Artikel suchen' });
  search.addEventListener('keydown', (e) => e.stopPropagation());
  search.addEventListener('input', () => {
    ui.search = (search as HTMLInputElement).value;
    const pos = (search as HTMLInputElement).selectionStart ?? ui.search.length;
    c.rerender();
    const el = document.getElementById('ws-search') as HTMLInputElement | null;
    if (el) {
      el.focus();
      el.setSelectionRange(pos, pos);
    }
  });
  const present = new Set(items.map((x) => categoryOf(x).id));
  const cat = h('select', { class: 'mg-select', 'aria-label': 'Kategorie filtern' }, h('option', { value: '' }, 'Alle Kategorien'), ...CATEGORIES.filter((k) => present.has(k.id)).map((k) => h('option', { value: k.id }, k.label)));
  cat.value = present.has(ui.category) ? ui.category : '';
  cat.addEventListener('change', () => {
    ui.category = cat.value;
    c.rerender();
  });
  return h('div', { class: 'ws-filters' }, search, cat);
}

function matches(ui: ShopUi, x: HardwareComponent): boolean {
  if (ui.category && categoryOf(x).id !== ui.category) return false;
  const q = ui.search.trim().toLowerCase();
  if (!q) return true;
  return [x.name, x.manufacturer, categoryOf(x).label, keyData(x), ...Object.values(x.specs)].join(' ').toLowerCase().includes(q);
}

function qtyInput(c: Ctx, key: string, max: number): HTMLInputElement {
  const ui = c.shopUi;
  const value = Math.max(1, Math.min(max, ui.qty[key] ?? 1));
  const inp = h('input', { class: 'mg-select ws-qty', type: 'number', min: 1, max, step: 1, value: String(value), 'aria-label': 'Menge', disabled: max < 1 }) as HTMLInputElement;
  inp.addEventListener('keydown', (e) => e.stopPropagation());
  inp.addEventListener('change', () => {
    ui.qty[key] = Math.max(1, Math.min(max, Math.round(Number(inp.value)) || 1));
    inp.value = String(ui.qty[key]);
  });
  return inp;
}

function articleCell(x: HardwareComponent): HTMLElement {
  return h('div', {}, h('b', {}, x.name), h('div', { class: 'mg-muted' }, [categoryOf(x).label, x.manufacturer, keyData(x)].filter(Boolean).join(' · ')));
}

// ---------------------------------------------------------------- Sofort lieferbar
function instantTab(c: Ctx): HTMLElement {
  const { s, shopUi: ui } = c;
  const transit = inTransit(s);
  const offers = s.wholesale.offers.map((o) => ({ o, hw: HARDWARE[o.componentId] })).filter((x) => x.hw);
  const visible = offers.filter(({ hw }) => matches(ui, hw));
  const rows = visible.map(({ o, hw }) => {
    const left = o.stock - inCart(ui, hw.id, 'sofort');
    const qty = qtyInput(c, `sofort:${hw.id}`, left);
    const priceCell = h(
      'div',
      { class: 'ws-price' },
      h('b', {}, money(o.price)),
      o.deal ? pill(`Angebot −${Math.round((1 - o.price / hw.price) * 100)} %`, 'ok') : o.price > hw.price ? h('div', { class: 'mg-muted' }, `Listenpreis ${money(hw.price)}`) : null,
    );
    return [
      articleCell(hw),
      priceCell,
      o.stock ? (left > 0 ? `${left} Stück` : h('span', { class: 'mg-muted' }, 'alles im Warenkorb')) : pill('ausverkauft', 'err'),
      `${s.inventory[hw.id] ?? 0}${transit[hw.id] ? ` (+${transit[hw.id]} unterwegs)` : ''}`,
      h('div', { class: 'ws-buy' }, qty, h('button', { class: 'btn mg-small primary', disabled: left < 1, onclick: () => addToCart(c, hw.id, 'sofort', Math.min(left, Math.max(1, Math.round(Number(qty.value)) || 1))) }, icon('cart', 14), 'In den Warenkorb')),
    ];
  });
  const next = s.wholesale.nextRefreshDay;
  return h(
    'div',
    { class: 'mg-stack' },
    h('div', { class: 'ws-info' }, icon('clock', 15), `Wechselndes Sortiment mit begrenztem Bestand – Lieferung sofort per Kurier ins Ersatzteillager (${money(SHIPPING.sofort.fee)} Kurierzuschlag je Bestellung, frei ab ${money(SHIPPING.sofort.freeFrom)}). Neues Sortiment am Tag ${next}${next - s.time.day === 1 ? ' (morgen)' : ''}; Preise und Angebote wechseln alle ${REFRESH_DAYS} Tage.`),
    filters(c, offers.map((x) => x.hw)),
    table(['Artikel', 'Preis', 'Verfügbar', 'Im Lager', ''], rows, ['l', 'r', 'r', 'r', 'r'], offers.length ? 'Kein Angebot passt zur Suche.' : 'Das Sortiment wird gerade aufgefüllt.'),
  );
}

// ---------------------------------------------------------------- Erweiterter Katalog
function catalogTab(c: Ctx): HTMLElement {
  const { s, shopUi: ui } = c;
  const transit = inTransit(s);
  const now = absNow(s);
  const all = catalogItems();
  const order = CATEGORIES.map((k) => k.id);
  const visible = all.filter((x) => matches(ui, x)).sort((a, b) => order.indexOf(categoryOf(a).id) - order.indexOf(categoryOf(b).id) || a.price - b.price);
  const rows = visible.map((hw) => {
    const qty = qtyInput(c, `katalog:${hw.id}`, MAX_QTY);
    const [minD, maxD] = leadRange(hw);
    return [
      articleCell(hw),
      money(hw.price),
      h('div', {}, minD === maxD ? `${minD} ${minD === 1 ? 'Tag' : 'Tage'}` : `${minD}–${maxD} Tage`, h('div', { class: 'mg-muted' }, `Tag ${dayOf(now) + minD}–${dayOf(now) + maxD}`)),
      `${s.inventory[hw.id] ?? 0}${transit[hw.id] ? ` (+${transit[hw.id]} unterwegs)` : ''}`,
      h('div', { class: 'ws-buy' }, qty, h('button', { class: 'btn mg-small', onclick: () => addToCart(c, hw.id, 'katalog', Math.max(1, Math.min(MAX_QTY, Math.round(Number(qty.value)) || 1))) }, icon('cart', 14), 'In den Warenkorb')),
    ];
  });
  return h(
    'div',
    { class: 'mg-stack' },
    h('div', { class: 'ws-info' }, icon('book', 15), `${all.length} Artikel in ${CATEGORIES.length} Kategorien zum Listenpreis. Jede Position erhält beim Bestellen einen eigenen Liefertermin innerhalb der angegebenen Spanne (Zustellung 08–16 Uhr) (${money(SHIPPING.katalog.fee)} Versand je Bestellung, frei ab ${money(SHIPPING.katalog.freeFrom)}). Bestellte Ware zählt erst nach Eintreffen zum Lagerbestand.`),
    filters(c, all),
    table(['Artikel', 'Listenpreis', 'Lieferzeit', 'Im Lager', ''], rows, ['l', 'r', 'l', 'r', 'r'], 'Kein Artikel passt zur Suche.'),
  );
}

// ---------------------------------------------------------------- Offene Lieferungen
function deliveriesTab(c: Ctx): HTMLElement {
  const { s, shopUi: ui } = c;
  const now = absNow(s);
  const open = openLines(s);
  const days = (eta: number) => {
    const d = Math.floor(eta / 1440) - Math.floor(now / 1440);
    return d <= 0 ? 'heute' : d === 1 ? 'morgen' : `in ${d} Tagen`;
  };
  const rows = open.map(({ order, line }) => {
    const st = lineStatus(line, now);
    return [order.number, h('b', {}, HARDWARE[line.componentId]?.name ?? line.componentId), String(line.qty), absToText(order.created), h('div', {}, absToText(line.eta), h('div', { class: 'mg-muted' }, days(line.eta))), pill(st, STATUS_TONE[st])];
  });
  const delivered = s.wholesale.orders
    .flatMap((order) => order.lines.filter((l) => l.deliveredAt !== undefined).map((line) => ({ order, line })))
    .sort((a, b) => (b.line.deliveredAt ?? 0) - (a.line.deliveredAt ?? 0))
    .slice(0, 15);
  const toggle = h('button', { class: 'btn mg-small', onclick: () => { ui.showDelivered = !ui.showDelivered; c.rerender(); } }, ui.showDelivered ? 'Gelieferte ausblenden' : `Zuletzt gelieferte anzeigen (${delivered.length})`);
  return h(
    'div',
    { class: 'mg-stack' },
    h('div', { class: 'ws-info' }, icon('mail', 15), 'Eintreffende Ware wird automatisch ins Ersatzteillager übernommen. Du erhältst eine Mail im NexOS-Posteingang und eine Benachrichtigung.'),
    table(['Bestellung', 'Artikel', 'Menge', 'Bestellt', 'Voraussichtlich', 'Status'], rows, ['l', 'l', 'r', 'l', 'l', 'l'], 'Keine offenen Lieferungen.'),
    h('div', { class: 'ws-toolbar' }, toggle),
    ui.showDelivered
      ? table(['Bestellung', 'Artikel', 'Menge', 'Art', 'Geliefert'], delivered.map(({ order, line }) => [order.number, HARDWARE[line.componentId]?.name ?? line.componentId, String(line.qty), order.source === 'sofort' ? 'sofort' : 'Katalog', absToText(line.deliveredAt!)]), ['l', 'l', 'r', 'l', 'l'], 'Noch nichts geliefert.')
      : null,
  );
}

// ---------------------------------------------------------------- Warenkorb
function cartCard(c: Ctx): HTMLElement {
  const { s, shopUi: ui } = c;
  const totals = cartTotals(s, ui.cart);
  const now = absNow(s);
  const lineEl = (l: CartLine, i: number) => {
    const hw = HARDWARE[l.componentId];
    const price = l.source === 'katalog' ? hw?.price : offerOf(s, l.componentId)?.price;
    const set = (q: number) => {
      if (q < 1) ui.cart.splice(i, 1);
      else l.qty = Math.min(MAX_QTY, q);
      ui.message = null;
      c.rerender();
    };
    return h(
      'div',
      { class: 'ws-cart-line' },
      h('div', { class: 'ws-cart-name' }, h('b', {}, hw?.name ?? l.componentId), h('div', { class: 'mg-muted' }, l.source === 'sofort' ? 'sofort lieferbar' : `Katalog · voraussichtlich Tag ${dayOf(now) + leadRange(hw)[0]}–${dayOf(now) + leadRange(hw)[1]}`)),
      h('div', { class: 'ws-cart-qty' }, h('button', { class: 'btn mg-small', 'aria-label': 'Menge verringern', onclick: () => set(l.qty - 1) }, '−'), h('span', {}, String(l.qty)), h('button', { class: 'btn mg-small', 'aria-label': 'Menge erhöhen', onclick: () => set(l.qty + 1) }, '+')),
      h('div', { class: 'ws-cart-sum' }, price !== undefined ? money(price * l.qty) : '–', h('button', { class: 'ws-remove', title: 'Entfernen', 'aria-label': `${hw?.name} entfernen`, onclick: () => set(0) }, '×')),
    );
  };
  const row = (label: string, value: string, strong = false) => h('div', { class: `ws-sum-row ${strong ? 'strong' : ''}` }, h('span', {}, label), h('span', {}, value));
  const g = totals.groups;
  const sumRows: Node[] = [];
  if (g.sofort.count) sumRows.push(row(`Sofort lieferbar (${g.sofort.count})`, money(g.sofort.subtotal)), row('Kurierzuschlag', g.sofort.shipping ? money(g.sofort.shipping) : 'frei'));
  if (g.katalog.count) sumRows.push(row(`Katalog (${g.katalog.count})`, money(g.katalog.subtotal)), row('Versand', g.katalog.shipping ? money(g.katalog.shipping) : 'frei'));
  sumRows.push(row('Gesamt', money(totals.total), true));
  const tooExpensive = totals.total > s.company.money;
  return card(
    `Warenkorb (${ui.cart.reduce((a, l) => a + l.qty, 0)})`,
    ui.cart.length ? h('div', { class: 'ws-cart-lines' }, ...ui.cart.map(lineEl)) : h('div', { class: 'mg-empty' }, 'Noch nichts im Warenkorb.'),
    ui.cart.length ? h('div', { class: 'ws-sums' }, ...sumRows) : null,
    totals.errors.length ? h('div', { class: 'ws-msg error' }, totals.errors.join(' ')) : null,
    ui.cart.length && tooExpensive ? h('div', { class: 'ws-msg error' }, `Kapital reicht nicht (verfügbar ${money(s.company.money)}).`) : null,
    ui.message ? h('div', { class: `ws-msg ${ui.message.kind}` }, ui.message.text) : null,
    h(
      'button',
      {
        class: 'btn primary block',
        disabled: !ui.cart.length || !!totals.errors.length || tooExpensive,
        onclick: () => {
          const r = checkout(ui.cart);
          ui.message = { kind: r.ok ? 'ok' : 'error', text: r.message };
          if (r.ok) {
            const hadCatalog = ui.cart.some((l) => l.source === 'katalog');
            ui.cart = [];
            ui.qty = {};
            if (hadCatalog) ui.tab = 'lieferungen';
          }
          c.rerender();
        },
      },
      'Kostenpflichtig bestellen',
    ),
    ui.cart.length ? h('button', { class: 'btn mg-small block', onclick: () => { ui.cart = []; ui.message = null; c.rerender(); } }, 'Warenkorb leeren') : null,
    h('div', { class: 'mg-muted' }, 'Der Betrag wird bei der Bestellung sofort vom Firmenkonto abgebucht (Buchungskategorie Hardware).'),
  );
}

export function wholesaleSection(c: Ctx): HTMLElement[] {
  const { s, shopUi: ui } = c;
  const open = openLines(s);
  const nextEta = open[0]?.line.eta;
  const tab = (id: ShopTab, label: string, badge?: number) =>
    h('button', { class: `ws-tab ${ui.tab === id ? 'active' : ''}`, role: 'tab', 'aria-selected': String(ui.tab === id), onclick: () => { ui.tab = id; ui.search = ''; ui.category = ''; c.rerender(); } }, label, badge ? h('span', { class: 'ws-badge' }, String(badge)) : null);
  const content = ui.tab === 'sofort' ? instantTab(c) : ui.tab === 'katalog' ? catalogTab(c) : deliveriesTab(c);
  return [
    h(
      'div',
      { class: 'mg-kpis' },
      h('div', { class: 'mg-kpi' }, h('div', { class: 'k' }, 'Firmenkapital'), h('div', { class: 'v' }, money(s.company.money))),
      h('div', { class: 'mg-kpi' }, h('div', { class: 'k' }, 'Sofort lieferbar'), h('div', { class: 'v' }, String(s.wholesale.offers.filter((o) => o.stock > 0).length)), h('div', { class: 's' }, `Angebote · Wechsel am Tag ${s.wholesale.nextRefreshDay}`)),
      h('div', { class: 'mg-kpi' }, h('div', { class: 'k' }, 'Offene Lieferungen'), h('div', { class: 'v' }, String(open.length)), h('div', { class: 's' }, nextEta !== undefined ? `nächste: ${absToText(nextEta)}` : 'nichts unterwegs')),
    ),
    h('div', { class: 'ws-tabs', role: 'tablist' }, tab('sofort', 'Sofort lieferbar'), tab('katalog', 'Erweiterter Katalog'), tab('lieferungen', 'Offene Lieferungen', open.length)),
    h('div', { class: 'ws-layout' }, card(null, content), h('div', { class: 'ws-side' }, cartCard(c))),
  ];
}

/** Kurzinfo im Inventar (Verweis auf den Großhandel, unterwegs befindliche Ware) */
export function wholesaleTeaser(s: GameState, go: () => void): HTMLElement {
  const transit = Object.entries(inTransit(s));
  return card(
    'Großhandel',
    h('p', { class: 'mg-muted' }, 'Bauteile, Netzwerk- und Serverhardware bestellen: sofort lieferbar (wechselndes Sortiment) oder aus dem erweiterten Katalog mit Lieferzeit.'),
    transit.length
      ? table(['Unterwegs (noch nicht im Lager)', 'Menge'], transit.map(([id, n]) => [HARDWARE[id]?.name ?? id, String(n)]), ['l', 'r'])
      : h('div', { class: 'mg-muted' }, 'Keine offenen Lieferungen.'),
    h('button', { class: 'btn primary', onclick: go }, icon('cart', 15), 'Zum Großhandel'),
  );
}
