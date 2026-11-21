import type { GameState } from '@/state/gameStore';
import type { UgItem, UgItemKind, UgOffer, UgQuality, UgRarity, UgUpgradeId, UndergroundState } from '@/types/domain';
import { HARDWARE } from '@/data/hardware';
import {
  COMPONENT_POOL,
  DESKTOPS,
  LAPTOPS,
  MONITOR_COUNT,
  PHONES,
  QUALITY_FACTOR,
  SELLERS,
  SPECIALS,
  STORAGE_CAPACITY,
  UG_DEFECTS,
  UG_UPGRADES,
} from '@/data/underground';

/**
 * Reine Hilfsfunktionen der Untergrundwirtschaft (ohne Store-Zugriff, gut testbar):
 * Zufall, Wechselkurs, Fähigkeiten aus dem Ausbau, Werte von Gegenständen, Erzeugung der Marktangebote.
 */

export function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

export const round2 = (v: number): number => Math.round(v * 100) / 100;
export const absNow = (s: Pick<GameState, 'time'>): number => (s.time.day - 1) * 1440 + s.time.minute;
const pick = <T>(list: T[], rnd: () => number): T => list[Math.floor(rnd() * list.length) % list.length];

/** Fiktiver Wechselkurs: € je NXC (schwankt täglich, reproduzierbar) */
export function rateFor(day: number): number {
  const r = seeded(day * 4517 + 77);
  const noise = (r() - 0.5) * 8;
  return round2(46 + 12 * Math.sin(day * 0.45) + noise);
}

// ---------------------------------------------------------------- Fähigkeiten aus dem Ausbau
export const level = (u: UndergroundState, id: UgUpgradeId): number => u.upgrades[id] ?? UG_UPGRADES[id].start;
export const maxLevel = (id: UgUpgradeId): number => UG_UPGRADES[id].start + UG_UPGRADES[id].prices.length;

/** Summierte Wirkung der verbauten Spezialhardware */
export function rigBonus(u: UndergroundState): { power: number; attempts: number; time: number; trace: number } {
  const b = { power: 0, attempts: 0, time: 0, trace: 0 };
  for (const it of u.rig) {
    const r = it.specialId ? SPECIALS[it.specialId]?.rig : undefined;
    if (!r) continue;
    b.power += r.power ?? 0;
    b.attempts += r.attempts ?? 0;
    b.time += r.time ?? 0;
    b.trace += r.trace ?? 0;
  }
  return b;
}
/** Rechenleistung im Zugriffsprogramm */
export const rigPower = (u: UndergroundState): number => 2 + 2 * level(u, 'rig') + rigBonus(u).power;
/** höchste angreifbare Sicherheitsstufe */
export const maxSecurity = (u: UndergroundState): number => Math.min(5, level(u, 'rig') + 1);
export const capacity = (u: UndergroundState): number => STORAGE_CAPACITY[level(u, 'storage')] ?? 10;
export const monitorCount = (u: UndergroundState): number => MONITOR_COUNT[level(u, 'monitors')] ?? 2;
/** Zeitfaktor für zeitkritische Rätsel (Monitore, Spezialhardware) */
export const timeFactor = (u: UndergroundState): number => 1 + 0.1 * (level(u, 'monitors') - 1) + rigBonus(u).time;
export const benchMinutes = (u: UndergroundState): number => [30, 30, 20, 10][level(u, 'bench')] ?? 30;
export const refurbChance = (u: UndergroundState): number => [0.55, 0.55, 0.7, 0.85][level(u, 'bench')] ?? 0.55;

/** Zuwachs des Ermittlungsdrucks: steigt mit der Häufigkeit (activity), sinkt mit Abschirmung */
export const heatFactor = (u: UndergroundState): number => (1 + u.risk.activity * 0.04) * (1 - 0.08 * level(u, 'security'));

/** Ermittlungsdruck erhöhen (im updateUnderground aufrufen). Rückgabe: tatsächlicher Zuwachs */
export function addHeat(u: UndergroundState, base: number): number {
  if (base <= 0) return 0;
  const before = u.risk.heat;
  u.risk.heat = Math.min(100, round2(u.risk.heat + base * heatFactor(u)));
  u.risk.activity = round2(u.risk.activity + 1);
  return round2(u.risk.heat - before);
}

// ---------------------------------------------------------------- Werte
const hwPrice = (id: string): number => HARDWARE[id]?.price ?? 0;
export const DESKTOP_CORE = ['case', 'mainboard', 'cpu', 'ram', 'ssd', 'psu'];
export const LAPTOP_PARTS = ['ram', 'fan', 'wlan'];

/** Grundwert je Art (Desktop: Summe der Bauteile, Notebook: abzüglich fehlender Teile) */
export function baseValue(it: UgItem): number {
  if (it.kind === 'desktop') {
    const sum = Object.values(it.parts ?? {}).reduce((a, id) => a + hwPrice(id), 0);
    const complete = DESKTOP_CORE.every((sl) => it.parts?.[sl]);
    return sum * (complete ? 1.05 : 0.7);
  }
  if (it.kind === 'laptop') {
    const missing = LAPTOP_PARTS.filter((p) => !it.parts?.[p]);
    const penalty = missing.reduce((a, p) => a + hwPrice(p === 'ram' ? 'lap-ram8' : p === 'fan' ? 'lap-fan' : 'lap-wlan') * 2, 0);
    return Math.max(it.base * 0.2, it.base - penalty);
  }
  if (it.kind === 'component') return hwPrice(it.componentId ?? '');
  return it.base;
}

/** Marktwert in € */
export function itemValue(it: UgItem): number {
  const cond = 0.25 + 0.75 * Math.max(0, Math.min(100, it.condition)) / 100;
  const defects = it.defects.reduce((a, d) => a * (1 - (UG_DEFECTS[d]?.malus ?? 0)), 1);
  return round2(baseValue(it) * QUALITY_FACTOR[it.quality] * cond * defects * (it.wiped ? 1.05 : 1));
}

export function conditionLabel(c: number): string {
  if (c >= 90) return 'wie neu';
  if (c >= 75) return 'sehr gut';
  if (c >= 55) return 'gebraucht';
  if (c >= 35) return 'stark gebraucht';
  return 'defekt/Bastler';
}

export const KIND_LABEL: Record<UgItemKind, string> = { desktop: 'Desktop-PC', laptop: 'Notebook', phone: 'Smartphone', component: 'Bauteil', special: 'Spezialhardware', tablet: 'Tablet', server: 'Server', monitor: 'Monitor' };

// ---------------------------------------------------------------- Angebote erzeugen
function rollRarity(rnd: () => number): UgRarity {
  const r = rnd();
  return r < 0.05 ? 'episch' : r < 0.23 ? 'selten' : 'gewoehnlich';
}
function rollQuality(rarity: UgRarity, rnd: () => number): UgQuality {
  const r = rnd();
  if (rarity !== 'gewoehnlich' && r < 0.25) return 'S';
  if (r < 0.45) return 'A';
  if (r < 0.75) return 'B';
  return 'C';
}

/** Neuen Gegenstand einer Art zufällig erzeugen (Rohdaten ohne endgültige ID) */
export function rollItem(rnd: () => number, kind?: UgItemKind): Omit<UgItem, 'id'> {
  const k = kind ?? (() => {
    const r = rnd();
    return r < 0.17 ? 'desktop' : r < 0.33 ? 'laptop' : r < 0.52 ? 'phone' : r < 0.86 ? 'component' : 'special';
  })();
  let rarity = rollRarity(rnd);
  let name = '';
  let base = 0;
  let parts: Record<string, string> | undefined;
  let componentId: string | undefined;
  let specialId: string | undefined;
  const byRarity = <T extends { rarity: UgRarity }>(list: T[]): T => {
    const fit = list.filter((x) => x.rarity === rarity);
    const t = pick(fit.length ? fit : list, rnd);
    rarity = t.rarity;
    return t;
  };
  if (k === 'desktop') {
    const t = byRarity(DESKTOPS);
    name = t.name;
    parts = { ...t.parts };
  } else if (k === 'laptop' || k === 'phone') {
    const t = byRarity(k === 'laptop' ? LAPTOPS : PHONES);
    name = t.name;
    base = t.base;
    parts = t.parts ? { ...t.parts } : undefined;
  } else if (k === 'component') {
    componentId = pick(COMPONENT_POOL, rnd);
    const hw = HARDWARE[componentId];
    name = hw?.name ?? componentId;
    rarity = (hw?.price ?? 0) >= 380 ? (rnd() < 0.5 ? 'selten' : 'gewoehnlich') : 'gewoehnlich';
  } else {
    const t = byRarity(Object.values(SPECIALS));
    specialId = t.id;
    name = t.name;
    base = t.base;
  }
  const quality = rollQuality(rarity, rnd);
  const condition = Math.round(30 + 70 * Math.sqrt(rnd()));
  const defects: string[] = [];
  const possible = Object.entries(UG_DEFECTS).filter(([, d]) => d.kinds.includes(k)).map(([id]) => id);
  const defectChance = (100 - condition) / 110;
  for (let i = 0; i < 2 && possible.length; i++) {
    if (rnd() < defectChance) {
      const d = pick(possible, rnd);
      if (!defects.includes(d)) defects.push(d);
    }
  }
  const stolen = k !== 'special' || !SPECIALS[specialId!]?.sparePart ? rnd() < (rarity === 'episch' ? 0.55 : 0.35) : false;
  return { kind: k, name, componentId, specialId, parts, condition, examined: false, quality, rarity, stolen, base, paid: 0, day: 0, defects };
}

/** Tagessortiment des Marktplatzes (reproduzierbar je Tag und Keller) */
export function generateOffers(day: number, u: UndergroundState, count = 10): UgOffer[] {
  const rnd = seeded(day * 9973 + u.boughtDay * 31 + 5);
  const rate = rateFor(day);
  const analysis = level(u, 'analysis');
  const offers: UgOffer[] = [];
  for (let i = 0; i < count; i++) {
    const raw = rollItem(rnd);
    const item: UgItem = { ...raw, id: `ugo-${day}-${i}`, day };
    const value = itemValue(item);
    const factor = item.stolen ? 0.42 + rnd() * 0.18 : 0.7 + rnd() * 0.22;
    const rating = Math.max(1, Math.min(5, Math.round((2 + rnd() * 3.2) * 10) / 10));
    const scam = rnd() < (rating < 3 ? 0.16 : 0.04);
    // Ohne Analysewerkzeug geben Händler den Zustand oft geschönt an
    const shownCondition = analysis >= 1 ? item.condition : Math.min(100, Math.round(item.condition + rnd() * 25));
    offers.push({
      id: item.id,
      item,
      price: Math.max(0.5, round2((value * factor) / rate)),
      stock: item.rarity === 'episch' ? 1 : item.rarity === 'selten' ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 3),
      seller: pick(SELLERS, rnd),
      rating,
      shownCondition,
      deliveryDays: 1 + Math.floor(rnd() * 3),
      scam,
    });
  }
  return offers;
}
