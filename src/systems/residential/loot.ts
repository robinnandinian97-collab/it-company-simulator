import type { SearchKind } from './interior';

/**
 * Beutetabellen der Wohnungen (Erweiterung W6, Grundlage für W7) – modular je durchsuchbarem Behälter.
 *
 * Jede Tabelle: Wahrscheinlichkeit für „nichts“, dann gewichtete Einträge. Wertvolles wird mit dem Wohlstand der
 * Wohnung häufiger, Bargeld höher. Datenträger, Smartphones und Laptops bekommen einen eigenen Zufallswert (`seed`) –
 * was darauf ist, entscheidet erst die Datenträger-Analyse am eigenen PC (W7).
 */

export interface LootRoll {
  def: string;
  qty: number;
  cond?: number;
  data?: Record<string, string | number | boolean>;
}

interface Entry {
  def: string;
  /** Grundgewicht */
  w: number;
  /** zusätzliches Gewicht × Wohlstand (0–1) */
  rich?: number;
  /** Menge (Bargeld: Euro) */
  qty?: [number, number];
}

interface Table {
  /** Wahrscheinlichkeit, gar nichts zu finden */
  empty: number;
  /** höchstens so viele Funde */
  max: number;
  entries: Entry[];
}

const cash = (a: number, b: number): Entry => ({ def: 'bargeld', w: 3, rich: 3, qty: [a, b] });

export const LOOT_TABLES: Record<SearchKind, Table> = {
  nachttisch: { empty: 0.35, max: 2, entries: [cash(10, 90), { def: 'ring', w: 0.6, rich: 1.4 }, { def: 'halskette', w: 0.5, rich: 1.2 }, { def: 'armbanduhr', w: 0.1, rich: 0.6 }, { def: 'smartphone', w: 0.9 }, { def: 'usb-stick', w: 1 }, { def: 'kopfhoerer', w: 0.6 }, { def: 'notizbuch', w: 0.6 }, { def: 'smartwatch', w: 0.3, rich: 0.5 }] },
  kommode: { empty: 0.4, max: 2, entries: [cash(10, 120), { def: 'ring', w: 0.5, rich: 1 }, { def: 'halskette', w: 0.6, rich: 1 }, { def: 'geldboerse', w: 0.8 }, { def: 'sd-karte', w: 0.6 }, { def: 'usb-stick', w: 0.8 }] },
  kleiderschrank: { empty: 0.5, max: 2, entries: [{ def: 'bargeld', w: 1.5, rich: 3, qty: [50, 600] }, { def: 'armbanduhr', w: 0.2, rich: 0.8 }, { def: 'geldboerse', w: 0.8 }, { def: 'halskette', w: 0.4, rich: 0.8 }, { def: 'externe-festplatte', w: 0.3 }] },
  schreibtisch: { empty: 0.3, max: 3, entries: [{ def: 'usb-stick', w: 3 }, { def: 'externe-festplatte', w: 1.4 }, { def: 'sd-karte', w: 1 }, { def: 'geldboerse', w: 0.6 }, cash(5, 60), { def: 'smartphone', w: 0.6 }, { def: 'notizbuch', w: 0.8 }, { def: 'ram-riegel', w: 0.4, qty: [1, 2] }, { def: 'kopfhoerer', w: 0.5 }] },
  kuechenschublade: { empty: 0.6, max: 1, entries: [{ def: 'bargeld', w: 2, rich: 2, qty: [20, 200] }, { def: 'energydrink', w: 1.2, qty: [1, 3] }, { def: 'geldboerse', w: 0.4 }, { def: 'usb-stick', w: 0.3 }] },
  tvschrank: { empty: 0.45, max: 2, entries: [{ def: 'spielkonsole', w: 0.6, rich: 0.6 }, { def: 'usb-stick', w: 0.8 }, { def: 'externe-festplatte', w: 1 }, { def: 'kopfhoerer', w: 0.8 }, { def: 'sd-karte', w: 0.4 }, { def: 'tablet', w: 0.4, rich: 0.6 }] },
  regal: { empty: 0.6, max: 1, entries: [{ def: 'usb-stick', w: 1 }, { def: 'externe-festplatte', w: 0.6 }, { def: 'notizbuch', w: 1 }, { def: 'bargeld', w: 0.6, rich: 1, qty: [20, 250] }, { def: 'sd-karte', w: 0.5 }] },
  sideboard: { empty: 0.45, max: 2, entries: [cash(20, 150), { def: 'halskette', w: 0.4, rich: 1 }, { def: 'armbanduhr', w: 0.1, rich: 0.5 }, { def: 'tablet', w: 0.4, rich: 0.5 }, { def: 'externe-festplatte', w: 0.5 }, { def: 'notizbuch', w: 0.5 }] },
  badschrank: { empty: 0.75, max: 1, entries: [{ def: 'ring', w: 0.8, rich: 1 }, cash(5, 40), { def: 'halskette', w: 0.3, rich: 0.6 }] },
  schuhschrank: { empty: 0.8, max: 1, entries: [{ def: 'geldboerse', w: 1.2 }, { def: 'schluesselbund', w: 0.2 }, cash(5, 50)] },
  karton: { empty: 0.5, max: 2, entries: [{ def: 'externe-festplatte', w: 1 }, { def: 'usb-stick', w: 1 }, { def: 'smartphone', w: 0.7 }, { def: 'ram-riegel', w: 0.8, qty: [1, 4] }, { def: 'grafikkarte', w: 0.3, rich: 0.4 }, { def: 'tablet', w: 0.3 }, { def: 'kopfhoerer', w: 0.5 }] },
  spielzeug: { empty: 0.7, max: 1, entries: [{ def: 'tablet', w: 1, rich: 0.5 }, { def: 'smartphone', w: 0.5 }, { def: 'spielkonsole', w: 0.3, rich: 0.4 }, cash(2, 30)] },
  // Geräte werden direkt mitgenommen (nicht durchsucht) – Tabellen nur für Zubehör daneben
  laptop: { empty: 0.85, max: 1, entries: [{ def: 'usb-stick', w: 1 }] },
  pc: { empty: 0.8, max: 1, entries: [{ def: 'usb-stick', w: 1 }, { def: 'externe-festplatte', w: 0.6 }] },
  tv: { empty: 1, max: 0, entries: [] },
  konsole: { empty: 0.8, max: 1, entries: [{ def: 'kopfhoerer', w: 1 }] },
};

/** Datenträger u. ä. tragen einen Zufallswert für die spätere Analyse (W7) */
export const DATA_ITEMS = new Set(['usb-stick', 'externe-festplatte', 'sd-karte', 'smartphone', 'laptop', 'gaming-laptop', 'pc-tower', 'tablet']);

/** Fundstücke eines Behälters würfeln (wealth 0–1) */
export function rollLoot(kind: SearchKind, wealth: number, rnd: () => number = Math.random): LootRoll[] {
  const t = LOOT_TABLES[kind];
  const out: LootRoll[] = [];
  if (!t || rnd() < t.empty) return out;
  const n = 1 + (t.max > 1 && rnd() < 0.25 ? 1 : 0) + (t.max > 2 && rnd() < 0.08 ? 1 : 0);
  for (let k = 0; k < n; k++) {
    const total = t.entries.reduce((s, e) => s + e.w + (e.rich ?? 0) * wealth, 0);
    let r = rnd() * total;
    const e = t.entries.find((x) => (r -= x.w + (x.rich ?? 0) * wealth) <= 0) ?? t.entries[t.entries.length - 1];
    const [a, b] = e.qty ?? [1, 1];
    let qty = a + Math.floor(rnd() * (b - a + 1));
    if (e.def === 'bargeld') qty = Math.round(qty * (0.6 + wealth * 0.9));
    const roll: LootRoll = { def: e.def, qty: Math.max(1, qty), cond: Math.round(55 + rnd() * 45) };
    if (DATA_ITEMS.has(e.def)) roll.data = { seed: Math.floor(rnd() * 1e9) };
    if (e.def === 'geldboerse') roll.data = { cash: rnd() < 0.2 ? 0 : Math.round((5 + rnd() * 120) * (0.6 + wealth)) };
    const same = out.find((o) => o.def === roll.def && !o.data && !roll.data);
    if (same) same.qty += roll.qty;
    else out.push(roll);
  }
  return out;
}

/** Gerät, das man aus der Wohnung mitnehmen kann → Inventar-Gegenstand */
export function deviceItem(kind: SearchKind, wealth: number, seed: number): LootRoll | null {
  switch (kind) {
    case 'laptop':
      return { def: wealth > 0.7 && seed % 3 === 0 ? 'gaming-laptop' : 'laptop', qty: 1, cond: 60 + (seed % 40), data: { seed } };
    case 'pc':
      return { def: 'pc-tower', qty: 1, cond: 55 + (seed % 45), data: { seed } };
    case 'tv':
      return { def: 'fernseher', qty: 1, cond: 65 + (seed % 35) };
    case 'konsole':
      return { def: 'spielkonsole', qty: 1, cond: 60 + (seed % 40) };
    default:
      return null;
  }
}
