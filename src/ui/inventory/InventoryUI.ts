import { gameStore } from '@/state/gameStore';
import { notify } from '@/core/events';
import { clear, h } from '@/ui/dom';
import type { InvCategory, InvEntry } from '@/types/inventory';
import { CATEGORY_LABEL, CATEGORY_ORDER, HOTBAR_SIZE, INV_GRID, INV_ITEMS, RARITY_COLOR, RARITY_LABEL } from '@/data/inventoryItems';
import {
  assignHotbar,
  carryCapacity,
  dropItem,
  findEntry,
  moveItem,
  sellItem,
  sellQuote,
  sortInventory,
  totalWeight,
  useHint,
  useItem,
  useLabel,
} from '@/systems/inventory/inventory';
import { itemIcon } from './itemIcons';

export interface InventoryHooks {
  /** Position vor dem Spieler zum Ablegen */
  dropPose(): { x: number; y: number; z: number; ry: number };
  /** Stadtplan öffnen (Firmenhandy) – schließt vorher das Inventar */
  openMap(): void;
  close(): void;
}

const st = () => gameStore.getState();
const kg = (v: number) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg`;
const eur = (v: number) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const nxc = (v: number) => `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} NXC`;

/** Drag-&-Drop-Daten */
type DragData = { from: 'grid'; uid: string } | { from: 'hotbar'; index: number; uid: string };

/**
 * Inventarfenster (Taste I): Raster mit Kategorien, Detailspalte, Gewicht, Schnellzugriff 1–5 per Drag & Drop.
 * Regeln liegen in src/systems/inventory/inventory.ts – das Fenster ruft nur deren Aktionen auf.
 */
export class InventoryUI {
  private readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private filter: InvCategory | 'alle' = 'alle';
  private selected: string | null = null;
  private drag: DragData | null = null;
  private unsub: (() => void) | null = null;
  private open_ = false;

  constructor(parent: HTMLElement, private readonly hooks: InventoryHooks) {
    this.body = h('div', { class: 'inv-window', role: 'dialog', 'aria-label': 'Inventar' });
    this.root = h('div', { class: 'inv-overlay hidden', onmousedown: (e: Event) => e.target === this.root && this.hooks.close() }, this.body);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.open_;
  }

  open(): void {
    this.open_ = true;
    this.root.classList.remove('hidden');
    const inv = st().playerInv;
    if (this.selected && !findEntry(inv, this.selected)) this.selected = null;
    this.selected ??= inv.items.slice().sort((a, b) => a.slot - b.slot)[0]?.uid ?? null;
    this.render();
    let last = st().playerInv;
    this.unsub = gameStore.subscribe((s) => {
      if (s.playerInv === last) return;
      last = s.playerInv;
      this.render();
    });
  }

  close(): void {
    this.open_ = false;
    this.root.classList.add('hidden');
    this.unsub?.();
    this.unsub = null;
  }

  private act(fn: () => string | null): void {
    const err = fn();
    if (err) notify(err, 'warning', 'Inventar');
  }

  private render(): void {
    const inv = st().playerInv;
    if (this.selected && !findEntry(inv, this.selected)) this.selected = null;
    clear(this.body);
    const weight = totalWeight(inv);
    const cap = carryCapacity(inv);
    const ratio = Math.min(1, weight / cap);
    const bag = inv.bag ? findEntry(inv, inv.bag) : undefined;

    // ---------------------------------------------------------------- Kopf
    const head = h(
      'div',
      { class: 'inv-head' },
      h('div', { class: 'inv-title' }, 'Inventar'),
      h(
        'div',
        { class: 'inv-weight', title: 'Gewicht / Tragfähigkeit' },
        h('div', { class: 'inv-weight-text' }, h('span', {}, 'Last'), h('b', {}, `${kg(weight)} / ${kg(cap)}`), h('span', { class: 'inv-bag' }, bag ? `${INV_ITEMS[bag.def].name} umgehängt` : 'keine Tasche')),
        h('div', { class: `inv-weight-bar ${ratio > 0.9 ? 'full' : ratio > 0.75 ? 'heavy' : ''}` }, h('i', { style: `width:${(ratio * 100).toFixed(1)}%` })),
      ),
      h('button', { class: 'inv-btn ghost', title: 'Nach Kategorie und Wert sortieren', onclick: () => this.act(() => sortInventory()) }, 'Sortieren'),
      h('button', { class: 'inv-close', title: 'Schließen (I / Esc)', onclick: () => this.hooks.close() }, '✕'),
    );

    // ---------------------------------------------------------------- Kategorien
    const counts = new Map<string, number>();
    for (const e of inv.items) counts.set(INV_ITEMS[e.def]?.category ?? 'sonstiges', (counts.get(INV_ITEMS[e.def]?.category ?? 'sonstiges') ?? 0) + 1);
    const tab = (id: InvCategory | 'alle', label: string, n: number) =>
      h('button', { class: `inv-tab ${this.filter === id ? 'active' : ''}`, onclick: () => ((this.filter = id), this.render()) }, h('span', {}, label), h('em', {}, String(n)));
    const tabs = h('div', { class: 'inv-tabs' }, tab('alle', 'Alle', inv.items.length), ...CATEGORY_ORDER.map((c) => tab(c, CATEGORY_LABEL[c], counts.get(c) ?? 0)));

    // ---------------------------------------------------------------- Raster
    const grid = h('div', { class: 'inv-grid' });
    if (this.filter === 'alle') {
      const bySlot = new Map(inv.items.map((e) => [e.slot, e]));
      for (let i = 0; i < INV_GRID; i++) grid.append(this.cell(bySlot.get(i) ?? null, i));
    } else {
      const list = inv.items.filter((e) => INV_ITEMS[e.def]?.category === this.filter).sort((a, b) => a.slot - b.slot);
      for (const e of list) grid.append(this.cell(e, -1));
      for (let i = list.length; i < Math.max(12, Math.ceil(list.length / 6) * 6); i++) grid.append(h('div', { class: 'inv-cell empty' }));
    }

    const hotbar = h(
      'div',
      { class: 'inv-hotbar' },
      h('div', { class: 'inv-sub' }, 'Schnellzugriff', h('span', {}, 'Gegenstände hierher ziehen · Tasten 1–5 · Rechtsklick leert')),
      h('div', { class: 'inv-hotbar-slots' }, ...Array.from({ length: HOTBAR_SIZE }, (_, i) => this.hotbarSlot(i))),
    );

    const center = h('div', { class: 'inv-center' }, h('div', { class: 'inv-sub' }, this.filter === 'alle' ? 'Gegenstände' : CATEGORY_LABEL[this.filter], h('span', {}, this.filter === 'alle' ? 'Ziehen zum Verschieben, Doppelklick benutzt' : 'Doppelklick benutzt')), grid, hotbar);

    this.body.append(head, h('div', { class: 'inv-main' }, tabs, center, this.details()));
  }

  private cell(e: InvEntry | null, slot: number): HTMLElement {
    const inv = st().playerInv;
    if (!e) {
      const empty = h('div', { class: 'inv-cell empty' });
      this.dropTarget(empty, (d) => {
        if (d.from === 'grid') this.act(() => moveItem(d.uid, slot));
        else this.act(() => assignHotbar(d.index, null));
      });
      return empty;
    }
    const def = INV_ITEMS[e.def];
    const hot = inv.hotbar.indexOf(e.uid);
    const tags: string[] = [];
    if (inv.bag === e.uid) tags.push('umgehängt');
    if (inv.worn.includes(e.uid)) tags.push('getragen');
    if (inv.lightOn === e.uid) tags.push('an');
    const el = h(
      'div',
      {
        class: `inv-cell r-${def.rarity} ${this.selected === e.uid ? 'sel' : ''} ${e.stolen ? 'stolen' : ''}`,
        draggable: 'true',
        title: def.name,
        style: `--rc:${RARITY_COLOR[def.rarity]}`,
        onclick: () => ((this.selected = e.uid), this.render()),
        ondblclick: () => this.use(e),
      },
      itemIcon(def.icon, 46),
      e.qty > 1 ? h('span', { class: 'inv-qty' }, e.def === 'bargeld' ? `${e.qty} €` : `×${e.qty}`) : null,
      hot >= 0 ? h('span', { class: 'inv-hotkey' }, String(hot + 1)) : null,
      tags.length ? h('span', { class: 'inv-tag' }, tags[0]) : null,
    );
    el.addEventListener('dragstart', (ev) => {
      this.drag = { from: 'grid', uid: e.uid };
      ev.dataTransfer?.setData('text/plain', e.uid);
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => {
      this.drag = null;
      el.classList.remove('dragging');
    });
    if (slot >= 0) {
      this.dropTarget(el, (d) => {
        if (d.from === 'grid' && d.uid !== e.uid) this.act(() => moveItem(d.uid, slot));
        else if (d.from === 'hotbar') this.act(() => assignHotbar(d.index, null));
      });
    }
    return el;
  }

  private hotbarSlot(i: number): HTMLElement {
    const inv = st().playerInv;
    const uid = inv.hotbar[i];
    const e = uid ? findEntry(inv, uid) : undefined;
    const def = e ? INV_ITEMS[e.def] : undefined;
    const el = h(
      'div',
      {
        class: `inv-hslot ${e ? 'filled' : ''} ${inv.selected === i ? 'sel' : ''}`,
        draggable: e ? 'true' : undefined,
        title: def ? `${def.name} – Rechtsklick entfernt` : 'Freier Platz',
        style: def ? `--rc:${RARITY_COLOR[def.rarity]}` : undefined,
        onclick: () => e && ((this.selected = e.uid), this.render()),
        oncontextmenu: (ev: Event) => {
          ev.preventDefault();
          if (e) this.act(() => assignHotbar(i, null));
        },
      },
      h('span', { class: 'inv-hk' }, String(i + 1)),
      def ? itemIcon(def.icon, 40) : h('span', { class: 'inv-hempty' }, 'frei'),
      e && e.qty > 1 ? h('span', { class: 'inv-qty' }, `×${e.qty}`) : null,
    );
    if (e) {
      el.addEventListener('dragstart', (ev) => {
        this.drag = { from: 'hotbar', index: i, uid: e.uid };
        ev.dataTransfer?.setData('text/plain', e.uid);
      });
      el.addEventListener('dragend', () => (this.drag = null));
    }
    this.dropTarget(el, (d) => this.act(() => assignHotbar(i, d.uid)));
    return el;
  }

  /** Element als Ablageziel für Drag & Drop einrichten */
  private dropTarget(el: HTMLElement, onDrop: (d: DragData) => void): void {
    el.addEventListener('dragover', (ev) => {
      if (!this.drag) return;
      ev.preventDefault();
      el.classList.add('over');
    });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', (ev) => {
      ev.preventDefault();
      el.classList.remove('over');
      const d = this.drag;
      this.drag = null;
      if (d) onDrop(d);
    });
  }

  private use(e: InvEntry): void {
    const def = INV_ITEMS[e.def];
    if (def.use === 'karte') {
      this.hooks.openMap();
      return;
    }
    this.act(() => useItem(e.uid));
  }

  private details(): HTMLElement {
    const s = st();
    const inv = s.playerInv;
    const e = this.selected ? findEntry(inv, this.selected) : undefined;
    if (!e) return h('div', { class: 'inv-details empty' }, h('div', { class: 'inv-sub' }, 'Details'), h('p', {}, 'Wähle einen Gegenstand aus.'));
    const def = INV_ITEMS[e.def];
    const q1 = sellQuote(e, 1, s);
    const qAll = sellQuote(e, e.qty, s);
    const price = (q: typeof q1) => (q.ok ? (q.currency === 'eur' ? eur(q.amount) : `${nxc(q.amount)} (≈ ${eur(q.eur)})`) : '–');
    const status: string[] = [];
    if (inv.bag === e.uid) status.push('Umgehängt');
    if (inv.worn.includes(e.uid)) status.push('Getragen');
    if (inv.lightOn === e.uid) status.push('Eingeschaltet');
    if (e.stolen) status.push('Aus einem Einbruch');
    const hot = inv.hotbar.indexOf(e.uid);
    const freeHot = inv.hotbar.indexOf(null);
    const label = useLabel(e, inv);
    const row = (k: string, v: string) => h('div', { class: 'inv-row' }, h('span', {}, k), h('b', {}, v));

    const btn = (text: string, onclick: () => void, opts: { disabled?: boolean; title?: string; kind?: string } = {}) =>
      h('button', { class: `inv-btn ${opts.kind ?? ''}`, disabled: opts.disabled, title: opts.title, onclick }, text);

    return h(
      'div',
      { class: 'inv-details', style: `--rc:${RARITY_COLOR[def.rarity]}` },
      h('div', { class: 'inv-sub' }, 'Details'),
      h('div', { class: 'inv-hero' }, itemIcon(def.icon, 112)),
      h('div', { class: 'inv-name' }, def.name),
      h('div', { class: 'inv-rarity' }, `${RARITY_LABEL[def.rarity]} · ${CATEGORY_LABEL[def.category]}`),
      h('p', { class: 'inv-desc' }, def.desc),
      status.length ? h('div', { class: 'inv-status' }, ...status.map((t) => h('span', {}, t))) : null,
      h(
        'div',
        { class: 'inv-stats' },
        row('Menge', e.def === 'bargeld' ? eur(e.qty) : String(e.qty)),
        row('Gewicht', e.qty > 1 ? `${kg(def.weight * e.qty)} (${kg(def.weight)} je Stück)` : kg(def.weight)),
        e.cond !== undefined ? row('Zustand', `${e.cond} %`) : null,
        row(q1.ok ? `Verkauf (${q1.via})` : 'Verkauf', q1.ok ? (e.qty > 1 ? `${price(q1)} je Stück` : price(q1)) : q1.reason),
        def.carry ? row('Tragfähigkeit', `+${kg(def.carry)}`) : null,
        hot >= 0 ? row('Schnellzugriff', `Taste ${hot + 1}`) : null,
      ),
      h(
        'div',
        { class: 'inv-actions' },
        label ? btn(label, () => this.use(e), { kind: 'primary' }) : btn('Benutzen', () => {}, { disabled: true, title: useHint(e) }),
        hot >= 0
          ? btn(`Von Taste ${hot + 1} entfernen`, () => this.act(() => assignHotbar(hot, null)))
          : btn(freeHot >= 0 ? `Auf Taste ${freeHot + 1} legen` : 'Schnellzugriff voll', () => this.act(() => assignHotbar(freeHot, e.uid)), { disabled: freeHot < 0, title: 'Oder ins Feld unten ziehen' }),
        btn(e.qty > 1 ? '1 ablegen' : 'Ablegen', () => this.act(() => dropItem(e.uid, 1, this.hooks.dropPose())), { title: 'Legt den Gegenstand vor dir ab' }),
        e.qty > 1 ? btn('Alle ablegen', () => this.act(() => dropItem(e.uid, e.qty, this.hooks.dropPose()))) : null,
        btn(e.qty > 1 ? '1 verkaufen' : 'Verkaufen', () => this.act(() => sellItem(e.uid, 1)), { disabled: !q1.ok, title: q1.ok ? price(q1) : q1.reason, kind: 'sell' }),
        e.qty > 1 && qAll.ok ? btn(`Alle verkaufen (${price(qAll)})`, () => this.act(() => sellItem(e.uid, e.qty)), { kind: 'sell' }) : null,
      ),
      !label ? h('div', { class: 'inv-hint' }, useHint(e)) : null,
    );
  }
}
