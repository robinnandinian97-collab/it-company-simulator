import { BLOCKS, TREES, roadPointAt, type Rect, type RoadPoint } from './city';
import type { GearShopState } from '@/types/inventory';

/**
 * Erweiterung W2: Einbruchsausrüstung im Schattenmarkt und die Paketstation in der Stadt (fiktive Spielgegenstände).
 * Bestellt wird am Kellerrechner (Keller nötig), geliefert wird an die Paketstation – nicht direkt ins Inventar.
 */

export interface GearOffer {
  /** Gegenstand aus INV_ITEMS */
  def: string;
  /** Händler im Schattenmarkt */
  seller: string;
  /** Preis in € (wird mit dem Tageskurs in NXC umgerechnet) */
  eur: number;
  /** höchstens so viele je Bestellung */
  max: number;
}

export const GEAR_OFFERS: GearOffer[] = [
  { def: 'taschenlampe', seller: 'n1ghtgear', eur: 32, max: 2 },
  { def: 'kopflampe', seller: 'n1ghtgear', eur: 58, max: 2 },
  { def: 'dietrich', seller: 'lockwerk_', eur: 85, max: 1 },
  { def: 'glasschneider', seller: 'lockwerk_', eur: 46, max: 1 },
  { def: 'schraubendreher', seller: 'bitbox', eur: 22, max: 1 },
  { def: 'handschuhe', seller: 'n1ghtgear', eur: 19, max: 3 },
  { def: 'leise-schuhe', seller: 'softstep', eur: 98, max: 1 },
  { def: 'umhaengetasche', seller: 'carrycase', eur: 39, max: 1 },
  { def: 'rucksack', seller: 'carrycase', eur: 89, max: 1 },
];

export const GEAR_SHIPPING = {
  /** Standard: Zustellung am nächsten oder übernächsten Tag zwischen 08:00 und 18:00 */
  standard: { label: 'Standard (1–2 Tage)', surcharge: 0 },
  /** Express: noch heute, 3–5 Stunden nach Versand (Aufschlag auf den Warenwert) */
  express: { label: 'Express (3–5 Std.)', surcharge: 0.25 },
} as const;

/** Zeit von Bezahlung bis Versand (Spielminuten) */
export const GEAR_SHIP_DELAY = 30;
/** Abholfrist an der Paketstation (Spielminuten = 3 Tage) */
export const GEAR_PICKUP_DAYS = 3;
/** Fächer der Paketstation */
export const LOCKER_COUNT = 24;

export function createGearShopState(): GearShopState {
  return { orders: [], seq: 0 };
}

// ---------------------------------------------------------------- Paketstation (Lage)

/**
 * Paketstation „PaketBox 24/7“ am Nordrand des Parks an der Gewerbestraße (Block b2_1), Front zur Straße.
 * Die Stelle wird deterministisch so gewählt, dass kein Parkbaum im Weg steht (die Stadtdaten bleiben unverändert).
 */
function placeStation(): { x: number; z: number; rect: Rect } {
  const park = BLOCKS.find((b) => b.id === 'b2_1')!.rect;
  const z = park.maxZ - 0.9;
  for (let x = park.minX + 12; x < park.maxX - 12; x += 1) {
    const clear = TREES.every((t) => Math.abs(t.x - x) > 4.5 || Math.abs(t.z - z) > 3.5);
    if (clear) return { x, z, rect: { minX: x - 2.1, maxX: x + 2.1, minZ: z - 0.45, maxZ: z + 0.45 } };
  }
  const x = park.minX + 12;
  return { x, z, rect: { minX: x - 2.1, maxX: x + 2.1, minZ: z - 0.45, maxZ: z + 0.45 } };
}
const placed = placeStation();

export const PARCEL_STATION = {
  id: 'paketstation',
  name: 'PaketBox 24/7',
  street: 'Gewerbestraße',
  number: 60,
  /** Mittelpunkt der Station (Rückwand Richtung Park, Front nach Norden zur Straße) */
  x: placed.x,
  z: placed.z,
  rect: placed.rect,
  /** hier steht man beim Bedienen (Gehweg vor der Station) */
  standZ: placed.z + 1.6,
  access: roadPointAt('Gewerbestraße', placed.x) as RoadPoint,
};
