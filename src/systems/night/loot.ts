import type { UgQuality, UgRarity } from '@/types/domain';
import type { LootItem, LootType } from '@/types/night';
import { BAG, BUSINESS_TIERS, LOOT, LOOT_COMPONENTS } from '@/data/night';
import { DESKTOPS, UG_DEFECTS } from '@/data/underground';
import { HARDWARE } from '@/data/hardware';
import { itemValue, round2 } from '@/systems/underground/model';
import { gameStore } from '@/state/gameStore';
import type { PlayerInvState } from '@/types/inventory';
import { INV_ITEMS } from '@/data/inventoryItems';

/**
 * LootSystem – IT-Geräte als Beute.
 *
 * Jedes Gerät hat Gerätetyp, Zustand, Marktwert, Seltenheit, Gewicht, Inventargröße und Verkaufspreis. Beute ist ein
 * erweiterter Kellergegenstand (UgItem), daher funktionieren Werkbank (Untersuchen, Zerlegen, Aufbereiten), Verkauf,
 * Beschlagnahme bei einer Razzia und das Kellerlager ohne Sonderfälle. Reine Funktionen ohne Store-Zugriff.
 */

const LAPTOP_PARTS = { ram: 'lap-ram8', fan: 'lap-fan', wlan: 'lap-wlan' };

function rollQuality(rarity: UgRarity, rnd: () => number): UgQuality {
  const r = rnd();
  if (rarity !== 'gewoehnlich' && r < 0.25) return 'S';
  if (r < 0.4) return 'A';
  if (r < 0.8) return 'B';
  return 'C';
}

/** Neues Gerät eines Typs erzeugen (Firmengeräte sind meist gepflegter als Marktplatzware) */
export function rollLoot(type: LootType, id: string, origin: string, day: number, rnd: () => number): LootItem {
  const def = LOOT[type];
  let name = def.label;
  let base = 0;
  let rarity: UgRarity = 'gewoehnlich';
  let parts: Record<string, string> | undefined;
  let componentId: string | undefined;
  if (type === 'komponente') {
    componentId = LOOT_COMPONENTS[Math.floor(rnd() * LOOT_COMPONENTS.length) % LOOT_COMPONENTS.length];
    name = HARDWARE[componentId]?.name ?? componentId;
    rarity = (HARDWARE[componentId]?.price ?? 0) >= 380 ? 'selten' : 'gewoehnlich';
  } else {
    // seltenere Modelle seltener: Index 0 am häufigsten
    const r = rnd();
    const idx = Math.min(def.names.length - 1, r < 0.55 ? 0 : r < 0.88 ? 1 : 2);
    const n = def.names[idx];
    name = n.name;
    base = n.base;
    rarity = n.rarity;
    if (def.ugKind === 'desktop') parts = { ...(DESKTOPS.find((d) => d.name === n.name) ?? DESKTOPS[0]).parts };
    if (def.ugKind === 'laptop') parts = { ...LAPTOP_PARTS };
  }
  const condition = Math.round(55 + 45 * Math.sqrt(rnd()));
  const defects: string[] = [];
  const possible = Object.entries(UG_DEFECTS).filter(([, d]) => d.kinds.includes(def.ugKind)).map(([k]) => k);
  if (possible.length && rnd() < (100 - condition) / 160) defects.push(possible[Math.floor(rnd() * possible.length) % possible.length]);
  return {
    id,
    kind: def.ugKind,
    name,
    componentId,
    parts,
    condition,
    examined: false,
    quality: rollQuality(rarity, rnd),
    rarity,
    stolen: true,
    base,
    paid: 0,
    day,
    defects,
    lootType: type,
    weight: def.weight,
    size: def.size,
    origin,
  };
}

/** Marktwert in € (gleiche Berechnung wie im Keller) */
export const lootValue = (it: LootItem): number => itemValue(it);

export interface BagCapacity {
  slots: number;
  weight: number;
}
/** Tragkapazität beim Einbruch – wächst mit dem Ausbau des illegalen Geschäftszweigs (Werkzeugtasche) */
export function bagCapacity(tier: number, gear: BagCapacity = gearBagBonus()): BagCapacity {
  const t = BUSINESS_TIERS[Math.max(0, Math.min(BUSINESS_TIERS.length - 1, tier))];
  return { slots: BAG.slots + t.slots * BAG.slotsPerTier + gear.slots, weight: BAG.weight + t.weight * BAG.weightPerTier + gear.weight };
}

/** Zusatz durch die umgehängte Tasche bzw. den Rucksack aus dem Spielerinventar (Erweiterung W2) */
export function gearBagBonus(inv: PlayerInvState = gameStore.getState().playerInv): BagCapacity {
  const bag = inv.bag ? inv.items.find((e) => e.uid === inv.bag) : undefined;
  const nb = bag ? INV_ITEMS[bag.def]?.nightBag : undefined;
  return { slots: nb?.slots ?? 0, weight: nb?.weight ?? 0 };
}

export function bagUsage(bag: LootItem[]): BagCapacity {
  return { slots: bag.reduce((a, i) => a + i.size, 0), weight: round2(bag.reduce((a, i) => a + i.weight, 0)) };
}

/** Warum passt das Gerät nicht mehr in die Tasche (oder null) */
export function carryProblem(bag: LootItem[], it: Pick<LootItem, 'size' | 'weight' | 'name'>, tier: number): string | null {
  const cap = bagCapacity(tier);
  const use = bagUsage(bag);
  if (use.slots + it.size > cap.slots) return `Kein Platz mehr: ${it.name} braucht ${it.size} Plätze (frei: ${cap.slots - use.slots}).`;
  if (use.weight + it.weight > cap.weight) return `Zu schwer: ${it.name} wiegt ${it.weight.toLocaleString('de-DE')} kg (frei: ${round2(cap.weight - use.weight).toLocaleString('de-DE')} kg).`;
  return null;
}

/** Laufgeschwindigkeit mit Beute (1 = normal, bis 0,55 bei voller Last) */
export function carrySpeed(bag: LootItem[], tier: number): number {
  const w = bagUsage(bag).weight / Math.max(1, bagCapacity(tier).weight);
  return round2(Math.max(0.55, 1 - 0.45 * w * w));
}

/**
 * Verkaufspreis beim Hehler in € (vor Umrechnung in NXC). Hängt vom Ausbau des Netzwerks, vom Ruf in der Szene,
 * von Aufbereitung und vom Gerätetyp ab. 0 = kein Hehler.
 */
export function fencePrice(it: LootItem | (Pick<LootItem, 'condition' | 'defects' | 'quality' | 'kind' | 'base'> & Partial<LootItem>), tier: number, streetRep: number): number {
  const t = BUSINESS_TIERS[Math.max(0, Math.min(BUSINESS_TIERS.length - 1, tier))];
  if (!t.fence) return 0;
  let f = t.fence + Math.min(0.08, streetRep / 1250);
  if (tier >= 2 && (it.wiped || (it.condition ?? 0) >= 90)) f += 0.1 * t.fence;
  if (tier >= 3 && (it.kind === 'server' || (it.kind === 'desktop' && it.lootType === 'gaming-pc'))) f += 0.15 * t.fence;
  return round2(itemValue(it as LootItem) * f);
}

/** Kurztext für Listen */
export function lootLabel(it: LootItem): string {
  return `${it.name} · ${LOOT[it.lootType]?.label ?? it.kind} · ${it.weight.toLocaleString('de-DE')} kg · ${it.size} Pl.`;
}
