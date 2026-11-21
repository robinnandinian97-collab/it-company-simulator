import type { SiteTemplate } from './fleet';
import type { UgItemKind, UgRarity } from '@/types/domain';
import type { LootType, NightState, WantedState } from '@/types/night';

/**
 * Nachtsystem – Spieldaten (rein fiktive Spielmechanik).
 *
 * Gebäude sind die Kundengrundstücke der Stadt (SITES / CUSTOMER_PLOTS); ihr Innenraum ist die Standortvorlage aus
 * src/world/rooms/sites.ts. Alle Koordinaten in NIGHT_LAYOUTS sind lokal zur Vorlage (Ursprung = Südwest-Ecke des
 * Gebäudes, x nach Osten, z ins Gebäude hinein; Eingangsfront bei z = 0).
 */

// ---------------------------------------------------------------- Zeit
/** Tagesabschnitte in Minuten des Tages */
export const PHASES = { morgen: 5 * 60, tag: 9 * 60, abend: 18 * 60, nacht: 22 * 60 } as const;
/** Gebäudezustände werden alle … Spielminuten fortgeschrieben */
export const BUILDING_TICK = 30;

// ---------------------------------------------------------------- Beute
export interface LootDef {
  type: LootType;
  label: string;
  /** Art im Kellerlager */
  ugKind: UgItemKind;
  names: { name: string; base: number; rarity: UgRarity }[];
  weight: number;
  size: number;
}

/** Fiktive Marken und Modelle (keine realen Produkte) */
export const LOOT: Record<LootType, LootDef> = {
  'buero-laptop': {
    type: 'buero-laptop',
    label: 'Büro-Laptop',
    ugKind: 'laptop',
    names: [
      { name: 'Novabook 14 (Business)', base: 520, rarity: 'gewoehnlich' },
      { name: 'Kestrel Ultra 13', base: 780, rarity: 'gewoehnlich' },
      { name: 'Lumen Creator 16', base: 1350, rarity: 'selten' },
    ],
    weight: 1.8,
    size: 2,
  },
  'gaming-laptop': {
    type: 'gaming-laptop',
    label: 'Gaming-Laptop',
    ugKind: 'laptop',
    names: [
      { name: 'Raptor G15 Gaming', base: 1450, rarity: 'selten' },
      { name: 'Vortex Blade 17', base: 2100, rarity: 'selten' },
      { name: 'Prototyp-Notebook „Falcon“', base: 2400, rarity: 'episch' },
    ],
    weight: 2.9,
    size: 2,
  },
  'business-pc': {
    type: 'business-pc',
    label: 'Business-PC',
    ugKind: 'desktop',
    names: [
      { name: 'Büro-PC (Intel, DDR4)', base: 0, rarity: 'gewoehnlich' },
      { name: 'Allround-PC (Intel, DDR4)', base: 0, rarity: 'gewoehnlich' },
    ],
    weight: 8,
    size: 4,
  },
  'gaming-pc': {
    type: 'gaming-pc',
    label: 'Gaming-PC',
    ugKind: 'desktop',
    names: [
      { name: 'Gaming-PC (AMD)', base: 0, rarity: 'gewoehnlich' },
      { name: 'CAD-Workstation (Intel)', base: 0, rarity: 'selten' },
      { name: 'High-End-Gaming (AMD)', base: 0, rarity: 'episch' },
    ],
    weight: 13,
    size: 5,
  },
  smartphone: {
    type: 'smartphone',
    label: 'Smartphone',
    ugKind: 'phone',
    names: [
      { name: 'Pixelon X3', base: 260, rarity: 'gewoehnlich' },
      { name: 'Aster Phone 12', base: 420, rarity: 'gewoehnlich' },
      { name: 'Orbit S24 Pro', base: 880, rarity: 'selten' },
    ],
    weight: 0.2,
    size: 1,
  },
  tablet: {
    type: 'tablet',
    label: 'Tablet',
    ugKind: 'tablet',
    names: [
      { name: 'Slate 10 (Lager-Scanner)', base: 240, rarity: 'gewoehnlich' },
      { name: 'Aster Tab 11', base: 460, rarity: 'gewoehnlich' },
      { name: 'Orbit Tab Pro 13', base: 980, rarity: 'selten' },
    ],
    weight: 0.6,
    size: 1,
  },
  server: {
    type: 'server',
    label: 'Server',
    ugKind: 'server',
    names: [
      { name: 'Tower-Server T150', base: 1900, rarity: 'gewoehnlich' },
      { name: 'Rack-Server R2 (2 HE)', base: 3600, rarity: 'selten' },
      { name: 'NAS-Speichersystem 8 Bay', base: 1500, rarity: 'gewoehnlich' },
    ],
    weight: 21,
    size: 6,
  },
  monitor: {
    type: 'monitor',
    label: 'Monitor',
    ugKind: 'monitor',
    names: [
      { name: 'ViewLine 24" Office', base: 160, rarity: 'gewoehnlich' },
      { name: 'ViewLine 27" QHD', base: 310, rarity: 'gewoehnlich' },
      { name: 'ColorPro 32" 4K', base: 890, rarity: 'selten' },
    ],
    weight: 5,
    size: 3,
  },
  komponente: {
    type: 'komponente',
    label: 'PC-Komponente',
    ugKind: 'component',
    names: [],
    weight: 0.8,
    size: 1,
  },
};

/** Bauteile, die als lose Komponenten (Ersatzteilkisten) herumliegen */
export const LOOT_COMPONENTS = ['ram-ddr5-16', 'ram-ddr5-32', 'ssd-1tb', 'ssd-2tb', 'gpu-4060', 'gpu-4060ti', 'gpu-4070', 'cpu-i5-14600k', 'hdd-4tb', 'net-ap6', 'net-sw24m'];

/** Wo ein Typ abgelegt wird */
export const LOOT_SPOT: Record<LootType, SpotKind> = {
  'buero-laptop': 'tisch',
  'gaming-laptop': 'tisch',
  smartphone: 'tisch',
  tablet: 'tisch',
  monitor: 'tisch',
  'business-pc': 'boden',
  'gaming-pc': 'boden',
  komponente: 'boden',
  server: 'server',
};

// ---------------------------------------------------------------- Grundrisse
export type SpotKind = 'tisch' | 'boden' | 'server';
export interface NightSpot {
  x: number;
  z: number;
  y: number;
  kind: SpotKind;
}
export interface NightCamera {
  x: number;
  z: number;
  /** Blickrichtung in Grad, atan2(dz, dx): 0 = +x (Osten), 90 = +z (ins Gebäude) */
  dir: number;
}
export interface NightLayout {
  w: number;
  d: number;
  /** x der Eingangstür (Front bei z = 0) */
  door: number;
  /** x der Frontfenster (Reihenfolge = BuildingState.windows) */
  windows: number[];
  spots: NightSpot[];
  /** Rundgang der Wache (geschlossene Schleife) */
  patrol: [number, number][];
  /** Kameras – aktiv sind die ersten BuildingState.cameras */
  cameras: NightCamera[];
  /** Bedienteil der Alarmanlage (innen neben der Tür) */
  panel: { x: number; z: number };
}

const desk = (x: number, z: number, y = 0.75): NightSpot[] => [
  { x: x - 0.45, z: z + 0.2, y, kind: 'tisch' },
  { x: x + 0.45, z: z + 0.2, y, kind: 'tisch' },
];
const floorSpot = (x: number, z: number): NightSpot => ({ x, z, y: 0, kind: 'boden' });
const serverSpot = (x: number, z: number): NightSpot => ({ x, z, y: 0, kind: 'server' });

export const NIGHT_LAYOUTS: Record<SiteTemplate, NightLayout> = {
  buero: {
    w: 14,
    d: 10,
    door: 3,
    windows: [7, 11],
    spots: [...desk(8, 4.2), ...desk(10.5, 4.2), ...desk(8, 7.2), ...desk(10.5, 7.2), floorSpot(9.25, 4.0), floorSpot(9.25, 7.0), floorSpot(12.4, 3.0), floorSpot(2.2, 9.2), serverSpot(12.6, 8.9)],
    patrol: [[1.8, 1.2], [6.2, 1.2], [6.2, 5.9], [12.2, 5.9], [12.2, 9.2], [6.2, 9.2], [2.4, 9.2], [1.6, 4.6]],
    cameras: [{ x: 0.4, z: 0.4, dir: 45 }, { x: 13.6, z: 9.6, dir: 225 }, { x: 13.6, z: 0.4, dir: 135 }],
    panel: { x: 4.2, z: 0.2 },
  },
  laden: {
    w: 12,
    d: 9,
    door: 3,
    windows: [7, 9.8],
    spots: [{ x: 5.0, z: 2.4, y: 0.95, kind: 'tisch' }, { x: 7.0, z: 2.4, y: 0.95, kind: 'tisch' }, { x: 5.55, z: 3.4, y: 0.75, kind: 'tisch' }, { x: 6.45, z: 3.4, y: 0.75, kind: 'tisch' }, floorSpot(9.6, 2.2), floorSpot(10.6, 4.0), floorSpot(8.5, 7.5), serverSpot(10.8, 7.2)],
    patrol: [[1.8, 1.0], [9.8, 1.0], [9.8, 8.0], [5.5, 8.6], [2.3, 8.6], [2.3, 4.6]],
    cameras: [{ x: 0.4, z: 0.4, dir: 45 }, { x: 11.6, z: 8.6, dir: 225 }, { x: 11.6, z: 0.4, dir: 135 }],
    panel: { x: 4.2, z: 0.2 },
  },
  lager: {
    w: 22,
    d: 14,
    door: 3,
    windows: [9, 15],
    spots: [...desk(4, 10.6), { x: 6.15, z: 12.2, y: 0.75, kind: 'tisch' }, { x: 7.05, z: 12.2, y: 0.75, kind: 'tisch' }, floorSpot(8, 6.6), floorSpot(11.5, 6.6), floorSpot(15, 6.6), floorSpot(18.5, 3.0), floorSpot(18.5, 5.0), serverSpot(19.6, 10.0)],
    patrol: [[1.8, 1.5], [19.5, 1.5], [19.5, 8.4], [9.5, 8.4], [2.0, 8.4]],
    cameras: [{ x: 0.4, z: 0.4, dir: 45 }, { x: 21.6, z: 13.6, dir: 225 }, { x: 21.6, z: 0.4, dir: 135 }, { x: 0.4, z: 13.6, dir: 315 }],
    panel: { x: 4.2, z: 0.2 },
  },
  firmensitz: {
    w: 16,
    d: 12,
    door: 3,
    windows: [7, 11],
    spots: [...desk(7, 5.2), ...desk(9.4, 5.2), ...desk(7, 8.2), ...desk(9.4, 8.2), floorSpot(8.2, 5.0), floorSpot(11.5, 9.5), floorSpot(1.5, 9.0), serverSpot(13.8, 11.4), serverSpot(15.4, 6.6)],
    patrol: [[1.5, 1.2], [11.8, 1.2], [11.8, 7.0], [13.6, 7.0], [13.6, 11.2], [13.6, 7.0], [11.8, 7.0], [11.8, 10.5], [5.4, 10.5], [5.4, 1.2]],
    cameras: [{ x: 0.4, z: 0.4, dir: 45 }, { x: 15.6, z: 11.6, dir: 225 }, { x: 12.6, z: 0.4, dir: 135 }, { x: 0.4, z: 11.6, dir: 315 }],
    panel: { x: 4.2, z: 0.2 },
  },
};

// ---------------------------------------------------------------- Gebäudeprofile
export interface BuildingProfile {
  security: number;
  /** Öffnungszeiten (Minuten) */
  open: number;
  close: number;
  /** Ausstattung: Typ → Anzahl */
  equipment: Partial<Record<LootType, number>>;
  /** Sicherheitsdienst (null = keiner) und Wahrscheinlichkeit, dass er nachts eingeteilt ist */
  guard: { company: string; chance: number } | null;
}

/** Profile je Kunde (Kunden-ID). Unbekannte Kunden erhalten ein Profil aus ihrem Gebäudetyp. */
export const BUILDING_PROFILES: Record<string, BuildingProfile> = {
  'baeckerei-schmitz': { security: 1, open: 6 * 60, close: 18 * 60, equipment: { 'business-pc': 1, tablet: 2, smartphone: 1, monitor: 1 }, guard: null },
  'kanzlei-becker': { security: 3, open: 8 * 60, close: 18 * 60, equipment: { 'buero-laptop': 3, 'business-pc': 2, smartphone: 2, monitor: 2, server: 1 }, guard: { company: 'Rheinwacht Sicherheit', chance: 0.35 } },
  'praxis-yilmaz': { security: 2, open: 8 * 60, close: 17 * 60, equipment: { 'business-pc': 2, tablet: 2, 'buero-laptop': 1, monitor: 2 }, guard: null },
  'steuer-wagner': { security: 2, open: 8 * 60, close: 17 * 60, equipment: { 'buero-laptop': 2, 'business-pc': 2, smartphone: 1, monitor: 2, komponente: 1 }, guard: null },
  'architekt-lindner': { security: 3, open: 9 * 60, close: 19 * 60, equipment: { 'gaming-pc': 2, 'gaming-laptop': 1, 'buero-laptop': 1, monitor: 3, tablet: 1 }, guard: null },
  'fahrschule-oezdemir': { security: 1, open: 10 * 60, close: 20 * 60, equipment: { 'buero-laptop': 1, tablet: 2, smartphone: 1, monitor: 1, 'business-pc': 1 }, guard: null },
  'rhein-logistik': { security: 4, open: 6 * 60, close: 22 * 60, equipment: { 'business-pc': 2, tablet: 3, server: 1, komponente: 3, 'buero-laptop': 1 }, guard: { company: 'Hafenschutz Nord', chance: 0.8 } },
  'gesundheitszentrum-sued': { security: 5, open: 7 * 60, close: 20 * 60, equipment: { 'buero-laptop': 3, 'business-pc': 2, server: 2, tablet: 2, smartphone: 2, monitor: 2 }, guard: { company: 'Rheinwacht Sicherheit', chance: 0.95 } },
};

export const DEFAULT_PROFILE: Record<SiteTemplate, BuildingProfile> = {
  buero: { security: 2, open: 8 * 60, close: 18 * 60, equipment: { 'buero-laptop': 2, 'business-pc': 2, monitor: 2 }, guard: null },
  laden: { security: 1, open: 9 * 60, close: 19 * 60, equipment: { 'business-pc': 1, tablet: 2, smartphone: 1 }, guard: null },
  lager: { security: 3, open: 6 * 60, close: 22 * 60, equipment: { 'business-pc': 2, tablet: 2, komponente: 2 }, guard: { company: 'Hafenschutz Nord', chance: 0.6 } },
  firmensitz: { security: 4, open: 7 * 60, close: 20 * 60, equipment: { 'buero-laptop': 2, 'business-pc': 2, server: 1 }, guard: { company: 'Rheinwacht Sicherheit', chance: 0.8 } },
};

export const GUARD_NAMES = ['Herr Brandt', 'Frau Kowalski', 'Herr Demir', 'Frau Lehmann', 'Herr Vogt', 'Frau Sommer', 'Herr Wolff', 'Frau Arslan'];

// ---------------------------------------------------------------- Sicherheit, Erkennung
export const DETECTION = {
  /** Kamera: Öffnungswinkel (Grad), Reichweite (m), Schwenkbereich ± (Grad), Periode (s) */
  camFov: 70,
  camRange: 9,
  camSweep: 35,
  camPeriod: 9,
  /** Wache: Öffnungswinkel, Reichweite bei Licht/Taschenlampe */
  guardFov: 100,
  guardRange: 8,
  /** Gehen geduckt halbiert die Reichweite fast */
  crouchFactor: 0.55,
  /** Sekunden im Blickfeld bis zur Entdeckung (bei voller Nähe) */
  fillSeconds: 1.6,
  /** Abbau des Verdachts je Sekunde außer Sicht */
  decay: 0.35,
};

/** Polizei-Anfahrt nach Alarm (Spielminuten): Grundwert − je Sicherheitsstufe, ± Zufall */
export const POLICE = { base: 150, perSecurity: 15, jitter: 25 };

/** Einbruchsmethoden: Grundchance, Lärm (0–1), Dauer (Spielminuten) */
export const ENTRY = {
  /** Tür aufbrechen: je Türzustand */
  door: { offen: { chance: 1, noise: 0, minutes: 1 }, geschlossen: { chance: 0.95, noise: 0.1, minutes: 2 }, abgeschlossen: { chance: 0.7, noise: 0.45, minutes: 8 }, verriegelt: { chance: 0.35, noise: 0.8, minutes: 15 } },
  /** Fenster: je Fensterzustand */
  window: { offen: { chance: 1, noise: 0.05, minutes: 2 }, gekippt: { chance: 0.85, noise: 0.25, minutes: 5 }, geschlossen: { chance: 0.45, noise: 0.7, minutes: 9 }, verriegelt: { chance: 0, noise: 1, minutes: 0 } },
  /** je Sicherheitsstufe sinkt die Chance um … */
  perSecurity: 0.06,
};

/** Tasche beim Einbruch (Inventargröße) */
export const BAG = { slots: 8, weight: 18, slotsPerTier: 2, weightPerTier: 4 };
/** Plätze für Beute im Fahrzeug */
export const STASH_SLOTS = 40;

// ---------------------------------------------------------------- Fahndung, Ruf
export const WANTED = {
  camera: 0.5,
  guard: 1.0,
  alarm: 0.8,
  caught: 2,
  dailyDecay: 0.6,
  evidenceCamera: 12,
  evidenceGuard: 20,
  evidenceDecay: 4,
  /** Geldstrafe bei Festnahme: Grund + Beutewert × Faktor + je Stern */
  fineBase: 2500,
  fineLootFactor: 0.8,
  finePerStar: 900,
  /** Observation nach Festnahme (Tage) */
  banDays: 4,
  /** Fahrzeug sichergestellt (Tage) */
  holdDays: 2,
  /** Rufverlust der Firma bei Festnahme */
  reputation: 12,
};

/** Ausbau des illegalen Geschäftszweigs (Preise in NXC) */
export const BUSINESS_TIERS = [
  { name: 'Kein Netzwerk', price: 0, fence: 0, slots: 0, weight: 0, missions: 0, risk: 0, text: 'Nur der Marktplatz. Hehler kaufen nichts von dir.' },
  { name: 'Hehler-Kontakt', price: 300, fence: 0.62, slots: 1, weight: 1, missions: 0, risk: 0.1, text: 'Ein Hehler kauft gestohlene Geräte direkt (62 % des Werts, weniger Aufsehen als der Marktplatz). Größere Werkzeugtasche.' },
  { name: 'Aufbereitungslinie', price: 900, fence: 0.68, slots: 2, weight: 2, missions: 1, risk: 0.2, text: 'Aufbereitete Ware bringt beim Hehler +10 %. Ein Auftrag mehr pro Tag. Tasche +2 Plätze/+4 kg.' },
  { name: 'Exportnetz', price: 2200, fence: 0.75, slots: 3, weight: 3, missions: 2, risk: 0.35, text: 'Server und Gaming-PCs +15 %. Zwei zusätzliche Aufträge – aber deutlich mehr Aufmerksamkeit.' },
];

export const MISSION_CLIENTS = ['„Der Sammler“', 'Kontakt aus dem Hafen', 'NullByte', 'Nachtfalter', 'Schattenkiste', 'Ein Unbekannter (Prepaid-Nummer)'];

export function createWantedState(): WantedState {
  return { level: 0, evidence: 0, nightBanUntil: 0, vehicleHoldUntil: 0, streetRep: 0, heists: 0, lootValue: 0, arrests: 0, fines: 0, seized: 0, lastDay: 0, record: [] };
}

export function createNightState(): NightState {
  return { buildings: {}, lastTick: -1, lastDay: 0, run: null, stash: [], missions: [], missionsDay: 0, wanted: createWantedState(), business: { tier: 0, fenced: 0, fenceEarnings: 0 }, log: [], seq: 0 };
}
