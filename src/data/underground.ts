import type { UgQuality, UgRarity, UgUpgradeId, UndergroundState } from '@/types/domain';

/** Ausgangszustand (Keller noch nicht gekauft) */
export function createUndergroundState(): UndergroundState {
  return {
    owned: false,
    boughtDay: 0,
    upgrades: { rig: 1, monitors: 1, bench: 1, storage: 1, analysis: 0, security: 0 },
    wallet: 0,
    stock: [],
    rig: [],
    benchItem: null,
    offers: [],
    offersDay: 0,
    orders: [],
    parcels: [],
    targets: [],
    targetsDay: 0,
    risk: { heat: 0, activity: 0, investigation: null, closedUntil: 0, raids: 0 },
    ledger: [],
    totals: { bought: 0, sold: 0, hacked: 0, deposited: 0, withdrawn: 0, fines: 0, seized: 0, upgrades: 0 },
    events: [],
    seq: 0,
    lastDay: 0,
  };
}

/**
 * Geheimer Keller (Phase 14) – Spieldaten.
 *
 * WICHTIG: Alles hier ist rein fiktiv. Die Währung „NexCoin“ (NXC), Händler, Ziel-Wallets, Geräte und
 * Sicherheitsmechaniken existieren nur im Spiel; es gibt keine Anbindung an echte Netze, Börsen oder Wallets.
 */

/** Freischaltung und Kaufpreis */
export const BASEMENT = {
  level: 10,
  price: 60000,
  /** Grundkosten pro Monat (Wartung, Nebenkosten); je Ausbaustufe kommen Kosten hinzu */
  maintenance: 180,
  maintenancePerLevel: 35,
  /** Strom pro Tag (kWh): Grundlast + je Rechnerstufe + je Monitorstufe */
  kwhBase: 3,
  kwhPerRig: 3,
  kwhPerMonitor: 0.8,
};

/** Grundriss des Kellers (eigene Fläche außerhalb des Firmengebäudes, über die Kellertreppe erreichbar) */
export const CELLAR = { minX: 42, maxX: 52, minZ: 22, maxZ: 30 };
/** Ankunft unten an der Treppe und Rückkehr in den Flur (vor der Kellertür) */
export const CELLAR_ENTRY = { x: 43.4, z: 26, yaw: -Math.PI / 2 };
export const CELLAR_EXIT = { x: 0.75, z: 8.25, yaw: -Math.PI / 2 };
/** Ablageplätze für gelieferte Pakete (am Fuß der Treppe) */
export const PARCEL_SPOTS: [number, number][] = [
  [43.0, 23.0],
  [43.6, 23.0],
  [44.2, 23.0],
  [43.0, 23.6],
  [43.6, 23.6],
  [44.2, 23.6],
];

export const CURRENCY = 'NXC';
/** Tauschgebühren beim Ein- und Auszahlen */
export const FEES = { deposit: 0.02, withdraw: 0.03 };

/** Faktoren für den Wert */
export const QUALITY_FACTOR: Record<UgQuality, number> = { C: 0.8, B: 1, A: 1.15, S: 1.35 };
export const QUALITY_LABEL: Record<UgQuality, string> = { C: 'C · einfach', B: 'B · solide', A: 'A · hochwertig', S: 'S · herausragend' };
export const RARITY_LABEL: Record<UgRarity, string> = { gewoehnlich: 'gewöhnlich', selten: 'selten', episch: 'episch' };

/** Mängel (verringern den Wert; an der Arbeitsbank erkennbar und teils behebbar) */
export const UG_DEFECTS: Record<string, { label: string; kinds: string[]; malus: number; fix: string }> = {
  dust: { label: 'Stark verstaubt / überhitzt', kinds: ['desktop', 'laptop'], malus: 0.08, fix: 'Reinigen' },
  scratches: { label: 'Kratzer am Gehäuse', kinds: ['desktop', 'laptop', 'phone'], malus: 0.06, fix: 'Aufbereiten' },
  display: { label: 'Display gesprungen', kinds: ['phone', 'laptop'], malus: 0.3, fix: 'Display tauschen' },
  battery: { label: 'Akku verschlissen', kinds: ['phone', 'laptop'], malus: 0.15, fix: 'Akku tauschen' },
  storage: { label: 'Datenträger mit Fehlern', kinds: ['desktop', 'laptop', 'component'], malus: 0.2, fix: 'Bauteil tauschen' },
  pins: { label: 'Verbogene Kontakte', kinds: ['component'], malus: 0.25, fix: 'Richten (Arbeitsbank)' },
};

// ---------------------------------------------------------------- Warenvorlagen
export interface DesktopTemplate {
  name: string;
  parts: Record<string, string>;
  rarity: UgRarity;
}
/** Komplett-PCs aus Katalogteilen – lassen sich an der Arbeitsbank zerlegen und umbauen */
export const DESKTOPS: DesktopTemplate[] = [
  { name: 'Büro-PC (Intel, DDR4)', rarity: 'gewoehnlich', parts: { case: 'case-midi', mainboard: 'mb-b760', cpu: 'cpu-i3-13100', cooler: 'cooler-box', ram: 'ram-ddr4-8', ssd: 'ssd-500', psu: 'psu-450' } },
  { name: 'Allround-PC (Intel, DDR4)', rarity: 'gewoehnlich', parts: { case: 'case-midi', mainboard: 'mb-b760', cpu: 'cpu-i5-13400f', cooler: 'cooler-tower', ram: 'ram-ddr4-16', gpu: 'gpu-4060', ssd: 'ssd-1tb', psu: 'psu-550' } },
  { name: 'Gaming-PC (AMD)', rarity: 'gewoehnlich', parts: { case: 'case-midi', mainboard: 'mb-b650', cpu: 'cpu-r5-7600', cooler: 'cooler-tower', ram: 'ram-ddr5-16', gpu: 'gpu-4060ti', ssd: 'ssd-1tb', psu: 'psu-650' } },
  { name: 'CAD-Workstation (Intel)', rarity: 'selten', parts: { case: 'case-big', mainboard: 'mb-b760-d5', cpu: 'cpu-i7-14700', cooler: 'cooler-aio-240', ram: 'ram-ddr5-32', gpu: 'gpu-a2000', ssd: 'ssd-2tb', psu: 'psu-850' } },
  { name: 'High-End-Gaming (AMD)', rarity: 'episch', parts: { case: 'case-atx', mainboard: 'mb-x670', cpu: 'cpu-r9-7900', cooler: 'cooler-aio-240', ram: 'ram-ddr5-32', gpu: 'gpu-4070', ssd: 'ssd-2tb', psu: 'psu-850' } },
];

export interface DeviceTemplate {
  name: string;
  base: number;
  rarity: UgRarity;
  /** Notebook: ausbaubare Teile */
  parts?: Record<string, string>;
}
/** Fiktive Marken – keine realen Produkte */
export const LAPTOPS: DeviceTemplate[] = [
  { name: 'Novabook 14 (Business)', base: 520, rarity: 'gewoehnlich', parts: { ram: 'lap-ram8', fan: 'lap-fan', wlan: 'lap-wlan' } },
  { name: 'Kestrel Ultra 13', base: 780, rarity: 'gewoehnlich', parts: { ram: 'lap-ram8', fan: 'lap-fan', wlan: 'lap-wlan' } },
  { name: 'Lumen Creator 16', base: 1350, rarity: 'selten', parts: { ram: 'lap-ram8', fan: 'lap-fan', wlan: 'lap-wlan' } },
  { name: 'Prototyp-Notebook „Falcon“', base: 2400, rarity: 'episch', parts: { ram: 'lap-ram8', fan: 'lap-fan', wlan: 'lap-wlan' } },
];
export const PHONES: DeviceTemplate[] = [
  { name: 'Pixelon X3', base: 260, rarity: 'gewoehnlich' },
  { name: 'Aster Phone 12', base: 420, rarity: 'gewoehnlich' },
  { name: 'Orbit S24 Pro', base: 880, rarity: 'selten' },
  { name: 'Nimbus Fold (Vorserie)', base: 1650, rarity: 'episch' },
];
/** Einzelbauteile aus dem Hardware-Katalog, die auf dem Marktplatz auftauchen */
export const COMPONENT_POOL: string[] = [
  'cpu-r7-7700x', 'cpu-i5-14600k', 'cpu-i7-14700', 'cpu-r9-7900',
  'gpu-4060', 'gpu-4060ti', 'gpu-4070', 'gpu-a2000',
  'ram-ddr5-16', 'ram-ddr5-32', 'ram-ddr4-16',
  'ssd-1tb', 'ssd-2tb', 'hdd-4tb', 'hdd-8tb-nas',
  'net-router', 'net-sw24m', 'net-fw', 'net-ap6', 'net-nic10g',
];

/** Fiktive Spezialhardware und Ersatzteile */
export interface SpecialDef {
  id: string;
  name: string;
  base: number;
  rarity: UgRarity;
  description: string;
  /** Wirkung, wenn im Kellerrechner verbaut */
  rig?: { power?: number; attempts?: number; time?: number; trace?: number };
  /** Ersatzteil für die Arbeitsbank */
  sparePart?: 'display' | 'battery';
}
export const SPECIALS: Record<string, SpecialDef> = {
  'ug-fpga': { id: 'ug-fpga', name: 'FPGA-Beschleunigerkarte', base: 2600, rarity: 'selten', description: 'Programmierbare Rechenkarte. Im Kellerrechner: +2 Rechenleistung im Zugriffsprogramm.', rig: { power: 2 } },
  'ug-es-gpu': { id: 'ug-es-gpu', name: 'Engineering-Sample-GPU', base: 3400, rarity: 'episch', description: 'Unverkäufliches Vorserienmuster. Im Kellerrechner: +1 Rechenleistung und 20 % mehr Zeit.', rig: { power: 1, time: 0.2 } },
  'ug-trng': { id: 'ug-trng', name: 'Hardware-Zufallsgenerator', base: 900, rarity: 'selten', description: 'USB-Modul. Im Kellerrechner: +2 Versuche beim Entschlüsselungsrätsel.', rig: { attempts: 2 } },
  'ug-stealth-nic': { id: 'ug-stealth-nic', name: 'Tarn-Netzwerkkarte', base: 1500, rarity: 'selten', description: 'Fiktive Netzwerkkarte. Im Kellerrechner: Spur steigt 20 % langsamer.', rig: { trace: 0.2 } },
  'ug-phone-display': { id: 'ug-phone-display', name: 'Ersatzdisplay (Smartphone)', base: 70, rarity: 'gewoehnlich', description: 'Universelles Ersatzdisplay für die Arbeitsbank.', sparePart: 'display' },
  'ug-phone-battery': { id: 'ug-phone-battery', name: 'Ersatzakku (Smartphone/Notebook)', base: 30, rarity: 'gewoehnlich', description: 'Ersatzakku für die Arbeitsbank.', sparePart: 'battery' },
};
/** Plätze für Spezialhardware im Kellerrechner */
export const RIG_SLOTS = 2;

/** Fiktive Händlernamen */
export const SELLERS = ['grauer_fuchs', 'NullByte', 'Kellerkind', 'MarktMaus', 'R0STIG', 'Nachtfalter', 'quantumKarl', 'SiliconSchmuggler', 'Tante_Elko', 'h4rdware_haendler', 'Lötkolben', 'Schattenkiste'];

// ---------------------------------------------------------------- Ausbau
export interface UgUpgradeDef {
  id: UgUpgradeId;
  name: string;
  /** Startstufe (beim Kauf des Kellers vorhanden) */
  start: number;
  /** Preise in € für Stufe start+1, start+2, … */
  prices: number[];
  /** Wirkung je Stufe (Index = Stufe) */
  effects: string[];
}
export const UG_UPGRADES: Record<UgUpgradeId, UgUpgradeDef> = {
  rig: {
    id: 'rig',
    name: 'Kellerrechner',
    start: 1,
    prices: [6500, 15000, 32000],
    effects: ['', 'Rechenleistung 4 · Ziele bis Sicherheitsstufe 2', 'Rechenleistung 6 · bis Stufe 3', 'Rechenleistung 8 · bis Stufe 4', 'Rechenleistung 10 · bis Stufe 5'],
  },
  monitors: {
    id: 'monitors',
    name: 'Monitore',
    start: 1,
    prices: [1200, 2600, 5200],
    effects: ['', '2 Monitore', '3 Monitore · +10 % Zeit, Spurprognose', '4 Monitore · +20 % Zeit, Mustertipp', '6 Monitore · +30 % Zeit, Mustertipp'],
  },
  bench: {
    id: 'bench',
    name: 'Arbeitsbank',
    start: 1,
    prices: [2800, 7500],
    effects: ['', 'Grundausstattung · Untersuchen 30 Min., Aufbereiten 55 %', 'Mikroskop & Lötstation · 20 Min., 70 %, Smartphone-Reparaturen', 'Profi-Reparaturplatz · 10 Min., 85 %'],
  },
  storage: {
    id: 'storage',
    name: 'Lagerbereich',
    start: 1,
    prices: [1800, 4200],
    effects: ['', '10 Lagerplätze', '20 Lagerplätze', '35 Lagerplätze'],
  },
  analysis: {
    id: 'analysis',
    name: 'Analysewerkzeuge',
    start: 0,
    prices: [2200, 5800, 11000],
    effects: ['Keine – Händlerangaben ungeprüft', 'Zustandsprüfung: echte Zustände der Angebote', '+ Betrugs- und Herkunftswarnung', '+ exakte Erkennungswerte der Ziele, Rätsel-Hinweise'],
  },
  security: {
    id: 'security',
    name: 'Abschirmung & Router',
    start: 0,
    prices: [3000, 7000, 14000],
    effects: ['Standardrouter', 'Eigenes Netz · Ermittlungsdruck sinkt schneller, −8 % Zuwachs', 'Verschleierung · −16 % Zuwachs', 'Abgeschottetes Netz · −24 % Zuwachs, kürzere Schließungen'],
  },
};

/** Lagerplätze je Stufe */
export const STORAGE_CAPACITY = [0, 10, 20, 35];
export const MONITOR_COUNT = [0, 2, 3, 4, 6];

// ---------------------------------------------------------------- Risiko
/**
 * Herkunft verschleiern (Werkbank, fiktive Spielmechanik): aus heißer Ware wird scheinbar saubere Ware.
 * Erst ab Geschäftszweig-Stufe 2 (Aufbereitungslinie). Kosten in NXC, Erfolgschance nach Arbeitsbank und Ruf in der
 * Szene. Beim späteren Verkauf über die Firma kann der Schwindel auffliegen (Beschlagnahme, Strafe, Reputation).
 */
export const LAUNDER = {
  minTier: 2,
  /** Kosten: Anteil am Marktwert (in NXC umgerechnet), mindestens minCost */
  costShare: 0.15,
  minCost: 20,
  /** Erfolgschance je Arbeitsbank-Stufe (0–3) und Bonus aus dem Ruf in der Szene (bis +0,1) */
  chance: [0.45, 0.45, 0.6, 0.75],
  repBonusMax: 0.1,
  /** Arbeitszeit: Vielfaches der normalen Werkbankzeit */
  timeFactor: 2,
  heatOk: 1.5,
  heatFail: 4,
  /** Zustandsverlust bei Fehlschlag */
  damage: 10,
  /** Entdeckung beim Firmenverkauf: Grundwert + Ermittlungsdruck/500 */
  discoveryBase: 0.08,
  /** Strafe bei Entdeckung: Anteil am Wert (€), Reputationsverlust, zusätzlicher Druck */
  fineShare: 0.5,
  reputation: 5,
  heatDiscovered: 10,
};

export const HEAT = {
  buyStolen: 2.5,
  buyLegit: 0.4,
  sellStolen: 3,
  sellLegit: 0.3,
  hackBase: 3,
  hackPerSecurity: 2,
  hackDetectedBase: 12,
  hackDetectedPerSecurity: 3,
  hackAbort: 2,
  /** Auszahlung: je 1.000 € über der Freigrenze */
  withdrawFree: 2500,
  withdrawPer1000: 1,
  dailyDecay: 4,
  decayPerSecurity: 2,
  /** ab diesem Druck können Ermittlungen beginnen */
  investigationFrom: 35,
  /** am Ende einer Ermittlung kommt es ab diesem Druck evtl. zur Razzia */
  raidFrom: 45,
};

/** Fiktive Bezeichnungen für Ziel-Wallets (andere Akteure der Spielwelt) */
export const TARGET_LABELS = [
  'Treuhand-Wallet Kobalt',
  'Kasse des Nachtfalter-Forums',
  'Wallet eines Botnetz-Betreibers',
  'Erpresser-Wallet Grauwolf',
  'Schwarzmarkt-Treuhand Ostkai',
  'Spielhöllen-Kasse Glücksrad',
  'Wallet Silberzahn',
  'Fälscherwerkstatt Druckpunkt',
  'Sammel-Wallet Hafenratte',
  'Kasse der Neon-Bande',
];
