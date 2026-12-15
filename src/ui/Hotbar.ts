import { gameStore, type GameState } from '@/state/gameStore';
import { clear, h } from './dom';
import { HOTBAR_SIZE, INV_ITEMS, RARITY_COLOR } from '@/data/inventoryItems';
import { carryCapacity, findEntry, totalWeight } from '@/systems/inventory/inventory';
import { itemIcon } from './inventory/itemIcons';

/**
 * Schnellzugriffsleiste 1–5 am unteren Bildschirmrand (immer sichtbar im Spiel). Zeigt Belegung, Menge,
 * Auswahl (hervorgehoben) und eingeschaltete Lampe; beim Wechsel blendet kurz der Name des Gegenstands ein.
 */
export class Hotbar {
  private readonly root: HTMLDivElement;
  private readonly slots: HTMLDivElement;
  private readonly label = h('div', { class: 'hb-label' });
  private readonly load = h('div', { class: 'hb-load' });
  private last = '';
  private lastSel = -2;
  private labelTimer = 0;

  constructor(parent: HTMLElement) {
    this.slots = h('div', { class: 'hb-slots' });
    this.root = h('div', { class: 'hotbar' }, this.label, this.slots, this.load);
    parent.append(this.root);
    gameStore.subscribe((s) => this.render(s));
    this.render(gameStore.getState());
  }

  private render(s: GameState): void {
    const inv = s.playerInv;
    const weight = totalWeight(inv);
    const cap = carryCapacity(inv);
    const key = JSON.stringify([inv.hotbar, inv.selected, inv.lightOn, inv.items.map((e) => [e.uid, e.qty]), weight, cap]);
    if (key === this.last) return;
    this.last = key;
    clear(this.slots);
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const uid = inv.hotbar[i];
      const e = uid ? findEntry(inv, uid) : undefined;
      const def = e ? INV_ITEMS[e.def] : undefined;
      this.slots.append(
        h(
          'div',
          { class: `hb-slot ${def ? 'filled' : ''} ${inv.selected === i ? 'sel' : ''} ${e && inv.lightOn === e.uid ? 'lit' : ''}`, style: def ? `--rc:${RARITY_COLOR[def.rarity]}` : undefined },
          h('span', { class: 'hb-key' }, String(i + 1)),
          def ? itemIcon(def.icon, 38) : null,
          e && e.qty > 1 ? h('span', { class: 'hb-qty' }, e.def === 'bargeld' ? `${e.qty}€` : `×${e.qty}`) : null,
        ),
      );
    }
    const ratio = weight / cap;
    this.load.textContent = `${weight.toLocaleString('de-DE', { maximumFractionDigits: 1 })} / ${cap.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg`;
    this.load.className = `hb-load ${ratio > 0.9 ? 'full' : ratio > 0.75 ? 'heavy' : ''}`;
    if (inv.selected !== this.lastSel) {
      const sel = inv.selected >= 0 ? findEntry(inv, inv.hotbar[inv.selected] ?? '') : undefined;
      if (this.lastSel !== -2 && sel) this.flash(INV_ITEMS[sel.def].name);
      this.lastSel = inv.selected;
    }
  }

  private flash(text: string): void {
    this.label.textContent = text;
    this.label.classList.add('visible');
    window.clearTimeout(this.labelTimer);
    this.labelTimer = window.setTimeout(() => this.label.classList.remove('visible'), 1400);
  }

  setVisible(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
  }
}
