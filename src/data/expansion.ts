/**
 * Gebäudeausbau (Phase 13A): Anbau Ost mit zusätzlichen Räumen, Empfangslounge und Einrichtung.
 *
 * Grundriss des Anbaus (an den bestehenden Bau bei x = 24 angesetzt):
 *
 *  z=16.5 ┌──────────────┬──────────┬──────────┐
 *         │  Werkstatt 2 │  Lager   │ Mitarb.- │
 *         │ (Tür zur     │          │  büro    │
 *  z=9.5  │  Werkstatt)  ├──[Tür]───┴──[Tür]───┤
 *         ├─[Tür]────────┘   Flur Anbau        │ ← Tür vom bestehenden Flur (x = 24)
 *  z=7.0  ├──────────┬──[Tür]──┬───[Tür]───────┤
 *         │ Server-  │Bespre-  │  Schulungs-   │
 *         │ raum 2   │chung    │  raum         │
 *  z=0    └──────────┴─────────┴───────────────┘
 *        x=24      28.5      32              36
 */
export type ExpansionId = 'annex' | 'server-ext' | 'meeting' | 'training' | 'workshop-ext' | 'storage' | 'staff-office' | 'lounge';
export type FurnitureType = 'rack' | 'storage-rack' | 'desk-set' | 'training-desk' | 'meeting-table' | 'bench';

export interface SlotDef {
  /** Mittelpunkt am Boden und Drehung (Vorderseite des Möbels, siehe Konventionen) */
  x: number;
  z: number;
  rot: number;
}

export interface ExpansionDef {
  id: ExpansionId;
  name: string;
  description: string;
  /** Nutzen im Spiel */
  effect: string;
  /** Voraussetzungen */
  requires?: ExpansionId;
  level: number;
  reputation: number;
  /** einmalige Umbau-/Einrichtungskosten */
  setup: number;
  /** laufende Kosten pro Monat */
  rent: number;
  maintenance: number;
  /** Grundverbrauch Strom pro Tag (kWh) */
  kwhPerDay: number;
  /** Raumgrenzen (für Raumerkennung) */
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Stellplätze für Einrichtung */
  slotType?: FurnitureType;
  slots?: SlotDef[];
}

export const EXPANSIONS: ExpansionDef[] = [
  {
    id: 'annex',
    name: 'Anbau Ost (Gebäudeflügel)',
    description: 'Angrenzender Gebäudeflügel mit eigenem Flur. Grundlage für alle weiteren Räume; die Räume darin werden einzeln angemietet.',
    effect: 'Öffnet den Durchgang am Ende des Flurs. Danach können die Räume des Anbaus angemietet werden.',
    level: 2,
    reputation: 20,
    setup: 2500,
    rent: 600,
    maintenance: 40,
    kwhPerDay: 2,
    bounds: { minX: 24, maxX: 36, minZ: 7, maxZ: 9.5 },
  },
  {
    id: 'workshop-ext',
    name: 'Werkstatt-Erweiterung',
    description: 'Zweiter Werkstattraum mit Durchgang zur PC-Werkstatt.',
    effect: 'Stellplatz für eine zweite Reparatur-Werkbank mit Montageplatz: zwei Reparaturen bzw. PC-Bauten gleichzeitig.',
    requires: 'annex',
    level: 2,
    reputation: 25,
    setup: 3200,
    rent: 420,
    maintenance: 80,
    kwhPerDay: 3,
    bounds: { minX: 24, maxX: 29, minZ: 9.5, maxZ: 16.5 },
    slotType: 'bench',
    slots: [{ x: 28.5, z: 13.0, rot: -Math.PI / 2 }],
  },
  {
    id: 'storage',
    name: 'Hardwarelager',
    description: 'Trockener Lagerraum mit Platz für Schwerlastregale.',
    effect: 'Jedes aufgestellte Lagerregal erhöht die Lagerkapazität um 60 Teile.',
    requires: 'annex',
    level: 2,
    reputation: 20,
    setup: 1500,
    rent: 300,
    maintenance: 20,
    kwhPerDay: 0.5,
    bounds: { minX: 29, maxX: 32.5, minZ: 9.5, maxZ: 16.5 },
    slotType: 'storage-rack',
    slots: [
      { x: 29.45, z: 11.6, rot: Math.PI / 2 },
      { x: 29.45, z: 14.6, rot: Math.PI / 2 },
      { x: 32.05, z: 11.6, rot: -Math.PI / 2 },
      { x: 32.05, z: 14.6, rot: -Math.PI / 2 },
    ],
  },
  {
    id: 'staff-office',
    name: 'Mitarbeiterbüro',
    description: 'Zusätzliches Büro mit Platz für vier Arbeitsplätze.',
    effect: 'Jeder aufgestellte Arbeitsplatz schafft einen Platz für eine weitere Mitarbeiterin bzw. einen weiteren Mitarbeiter.',
    requires: 'annex',
    level: 3,
    reputation: 30,
    setup: 2200,
    rent: 400,
    maintenance: 40,
    kwhPerDay: 1,
    bounds: { minX: 32.5, maxX: 36, minZ: 9.5, maxZ: 16.5 },
    slotType: 'desk-set',
    slots: [
      { x: 33.45, z: 11.4, rot: 0 },
      { x: 35.05, z: 11.4, rot: 0 },
      { x: 33.45, z: 14.4, rot: 0 },
      { x: 35.05, z: 14.4, rot: 0 },
    ],
  },
  {
    id: 'server-ext',
    name: 'Serverraum-Erweiterung',
    description: 'Klimatisierter Technikraum, nur über den Serverraum erreichbar.',
    effect: 'Jedes Serverrack schafft Kapazität für 2 weitere Wartungs-/Hostingverträge.',
    requires: 'annex',
    level: 3,
    reputation: 35,
    setup: 3800,
    rent: 450,
    maintenance: 120,
    kwhPerDay: 4,
    bounds: { minX: 24, maxX: 28.5, minZ: 0, maxZ: 7 },
    slotType: 'rack',
    slots: [
      { x: 26.6, z: 1.5, rot: Math.PI / 2 },
      { x: 26.6, z: 2.8, rot: Math.PI / 2 },
      { x: 26.6, z: 4.1, rot: Math.PI / 2 },
      { x: 26.6, z: 5.4, rot: Math.PI / 2 },
    ],
  },
  {
    id: 'meeting',
    name: 'Besprechungsraum',
    description: 'Raum für Kundengespräche, Angebotspräsentationen und Projektplanung.',
    effect: 'Mit Konferenztisch: +10 % Vergütung für Projekte (Netzwerk, Server, PC-Bau) und zufriedenere Kunden bei Gesprächen am Empfang.',
    requires: 'annex',
    level: 2,
    reputation: 25,
    setup: 1800,
    rent: 350,
    maintenance: 30,
    kwhPerDay: 1,
    bounds: { minX: 28.5, maxX: 32, minZ: 0, maxZ: 7 },
    slotType: 'meeting-table',
    slots: [{ x: 30.25, z: 3.4, rot: 0 }],
  },
  {
    id: 'training',
    name: 'Schulungsraum',
    description: 'Raum für interne Schulungen und Zertifizierungskurse.',
    effect: 'Je Schulungsplatz 10 % günstigere Weiterbildungen (bis 40 %); ab zwei Plätzen dauern Kurse einen Tag kürzer.',
    requires: 'annex',
    level: 3,
    reputation: 30,
    setup: 2600,
    rent: 380,
    maintenance: 60,
    kwhPerDay: 2,
    bounds: { minX: 32, maxX: 36, minZ: 0, maxZ: 7 },
    slotType: 'training-desk',
    slots: [
      { x: 33.15, z: 2.4, rot: Math.PI },
      { x: 34.85, z: 2.4, rot: Math.PI },
      { x: 33.15, z: 4.6, rot: Math.PI },
      { x: 34.85, z: 4.6, rot: Math.PI },
    ],
  },
  {
    id: 'lounge',
    name: 'Empfangslounge',
    description: 'Größerer Wartebereich am Empfang mit Sesseln, Zeitschriften und Infobildschirm.',
    effect: 'Besucher warten 50 % länger und kommen häufiger vorbei.',
    level: 2,
    reputation: 30,
    setup: 1400,
    rent: 0,
    maintenance: 20,
    kwhPerDay: 0.5,
  },
];

export interface FurnitureDef {
  type: FurnitureType;
  name: string;
  room: ExpansionId;
  price: number;
  /** Strom pro Tag (kWh) und Wartung pro Monat je Stück */
  kwhPerDay: number;
  maintenance: number;
  description: string;
}

export const FURNITURE: Record<FurnitureType, FurnitureDef> = {
  bench: { type: 'bench', name: 'Reparatur-Werkbank mit Montageplatz', room: 'workshop-ext', price: 1450, kwhPerDay: 1, maintenance: 10, description: 'ESD-Werkbank, Montagematte, Werkzeug – zweiter Montageplatz.' },
  'storage-rack': { type: 'storage-rack', name: 'Schwerlast-Lagerregal', room: 'storage', price: 240, kwhPerDay: 0, maintenance: 0, description: 'Stahlregal, 5 Böden, beschriftete Lagerfächer (+60 Teile).' },
  'desk-set': { type: 'desk-set', name: 'Arbeitsplatz (Tisch, Stuhl, PC, Monitor)', room: 'staff-office', price: 1350, kwhPerDay: 0.8, maintenance: 8, description: 'Kompletter Büroarbeitsplatz für eine Mitarbeiterin oder einen Mitarbeiter.' },
  rack: { type: 'rack', name: 'Serverrack 42 HE (bestückt)', room: 'server-ext', price: 3900, kwhPerDay: 6, maintenance: 45, description: 'Rack mit Switch, Patchfeld, zwei Servern und Storage (+2 Verträge).' },
  'meeting-table': { type: 'meeting-table', name: 'Konferenztisch mit 6 Stühlen und Display', room: 'meeting', price: 1600, kwhPerDay: 0.3, maintenance: 0, description: 'Großer Tisch, Stühle und Präsentationsbildschirm.' },
  'training-desk': { type: 'training-desk', name: 'Schulungsplatz (Tisch, Notebook)', room: 'training', price: 780, kwhPerDay: 0.3, maintenance: 4, description: 'Platz für eine teilnehmende Person mit Schulungsnotebook.' },
};

/** Lieferplätze im Anbauflur (Kisten mit gekaufter Einrichtung) */
export const CRATE_SPOTS: [number, number][] = [
  [25.0, 8.0],
  [25.7, 8.6],
  [26.4, 8.0],
  [27.1, 8.6],
  [27.8, 8.0],
  [28.5, 8.6],
];

/** Lagerkapazität ohne Hardwarelager (Teile im Ersatzteillager) */
export const BASE_STORAGE = 160;
export const STORAGE_PER_RACK = 60;
/** Arbeitsplätze im Hauptbüro */
export const BASE_SEATS = 4;
