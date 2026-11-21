/**
 * Außendienst (Phase 13B): Firmenfahrzeuge, Werkzeuge und Kundenstandorte.
 */
export type VehicleType = 'servicewagen' | 'transporter' | 'it-transporter';

export interface VehicleDef {
  type: VehicleType;
  name: string;
  description: string;
  price: number;
  /** Versicherung, Steuer, Wartung pro Monat */
  monthly: number;
  /** Kraftstoff und Verschleiß je Kilometer */
  perKm: number;
  /** Stauraum in Teilen (Werkzeuge zählen mit) */
  capacity: number;
  /** Fahrzeitfaktor (größere Fahrzeuge etwas langsamer) */
  speed: number;
  level: number;
  /** fest eingebautes Werkzeug (Werkstattausbau) */
  builtInTools?: string[];
  /** Maße für Modell und Kollision (Meter) */
  length: number;
  width: number;
  height: number;
  color: number;
}

export const VEHICLES: Record<VehicleType, VehicleDef> = {
  servicewagen: {
    type: 'servicewagen',
    name: 'Kleiner Servicewagen',
    description: 'Hochdachkombi für einzelne Einsätze in der Stadt.',
    price: 18900,
    monthly: 260,
    perKm: 0.28,
    capacity: 12,
    speed: 1,
    level: 2,
    length: 4.4,
    width: 1.8,
    height: 1.8,
    color: 0x2f6fb5,
  },
  transporter: {
    type: 'transporter',
    name: 'Transporter',
    description: 'Mittelgroßer Kastenwagen mit Regalen für Ersatzteile und Hardware.',
    price: 32900,
    monthly: 380,
    perKm: 0.34,
    capacity: 30,
    speed: 0.95,
    level: 3,
    length: 5.2,
    width: 2.0,
    height: 2.3,
    color: 0xe8ecf0,
  },
  'it-transporter': {
    type: 'it-transporter',
    name: 'IT-Service-Transporter (Werkstattausbau)',
    description: 'Großer Transporter mit fest eingebauter Werkbank, Werkzeug und Messgeräten.',
    price: 54900,
    monthly: 520,
    perKm: 0.38,
    capacity: 60,
    speed: 0.92,
    level: 4,
    builtInTools: ['tool-kit', 'tool-cabletester'],
    length: 6.0,
    width: 2.1,
    height: 2.6,
    color: 0x1d2836,
  },
};

/** Werkzeuge (Großhandelsartikel, werden nicht verbraucht) */
export const TOOLS = ['tool-kit', 'tool-cabletester', 'tool-console', 'tool-laptop'] as const;
export type ToolId = (typeof TOOLS)[number];

/** Parkplätze auf dem Firmenparkplatz (östlich des Vorplatzes), Fahrzeuge längs zur Fassade */
export const COMPANY_PARKING: { x: number; z: number; heading: number }[] = [
  { x: 12.6, z: -1.9, heading: -Math.PI / 2 },
  { x: 18.6, z: -1.9, heading: -Math.PI / 2 },
];
export const COMPANY_LOT = { minX: 6.8, maxX: 23.8, minZ: -3.4, maxZ: -0.15 };

export type SiteTemplate = 'buero' | 'laden' | 'lager' | 'firmensitz';

/** Standort je Kunde: Gebäudetyp und Entfernung (km) */
export const SITES: Record<string, { template: SiteTemplate; km: number; label: string }> = {
  'baeckerei-schmitz': { template: 'laden', km: 4, label: 'Filiale Venloer Straße' },
  'kanzlei-becker': { template: 'buero', km: 6, label: 'Kanzleibüro' },
  'praxis-yilmaz': { template: 'buero', km: 8, label: 'Zahnarztpraxis' },
  'steuer-wagner': { template: 'buero', km: 5, label: 'Steuerbüro' },
  'architekt-lindner': { template: 'buero', km: 9, label: 'Architekturbüro' },
  'fahrschule-oezdemir': { template: 'laden', km: 7, label: 'Fahrschule mit Theorieraum' },
  'rhein-logistik': { template: 'lager', km: 14, label: 'Lagerhalle Niehl' },
  'gesundheitszentrum-sued': { template: 'firmensitz', km: 11, label: 'Gesundheitszentrum' },
};

/**
 * Ursprung der Standort-Innenräume in der Welt. Seit der begehbaren Stadt (Außenwelt A1) liegen sie weit südlich
 * außerhalb der Stadtgrenze (CITY_BOUNDS.minZ = −320), damit sie keine Straßen oder Gebäude überdecken.
 */
export const SITE_AREA_Z = -900;
export const SITE_ORIGIN: Record<SiteTemplate, { x: number; z: number }> = {
  buero: { x: 120, z: SITE_AREA_Z },
  laden: { x: 170, z: SITE_AREA_Z },
  lager: { x: 220, z: SITE_AREA_Z },
  firmensitz: { x: 290, z: SITE_AREA_Z },
};
/**
 * Laderaum der Werkstattfahrzeuge (Außenwelt A4): ein begehbarer Raum im Bereich der Standort-Innenräume (wie der
 * Keller eine eigene Fläche); die Hecktür eines geparkten Transporters führt hinein. Hecktür bei minX.
 */
export const VAN_ROOM = { minX: 30, maxX: 33.4, minZ: SITE_AREA_Z + 2.05, maxZ: SITE_AREA_Z + 3.95 };
export const inVanRoom = (x: number, z: number): boolean => x >= VAN_ROOM.minX - 0.5 && x <= VAN_ROOM.maxX + 0.5 && z >= VAN_ROOM.minZ - 0.5 && z <= VAN_ROOM.maxZ + 0.5;
/** Liegt die Position im Bereich der Standort-Innenräume? */
export const inSiteArea = (z: number): boolean => z < SITE_AREA_Z + 200;

/** Frühere Lage der Standorte (bis Version 1.8: mitten im heutigen Stadtgebiet) – nur für alte Spielstände */
const LEGACY_SITE_ORIGIN: Record<SiteTemplate, { x: number; z: number }> = {
  buero: { x: 120, z: 0 },
  laden: { x: 170, z: 0 },
  lager: { x: 220, z: 0 },
  firmensitz: { x: 290, z: 0 },
};
/**
 * Position aus einem alten Spielstand beim Kunden (Spieler oder Fahrzeug am früheren Standort) auf die neue Lage
 * verschieben. Andere Positionen bleiben unverändert.
 */
export function relocateLegacySitePos(customerId: string, x: number, z: number): { x: number; z: number } {
  const tpl = SITES[customerId]?.template;
  if (!tpl) return { x, z };
  const old = LEGACY_SITE_ORIGIN[tpl];
  if (x < old.x - 15 || x > old.x + 60 || z < old.z - 25 || z > old.z + 70) return { x, z };
  const now = SITE_ORIGIN[tpl];
  return { x: x - old.x + now.x, z: z - old.z + now.z };
}

/** Parkplatz am Kundenstandort (vor dem Gebäude, Fahrzeug Richtung Osten) */
export const sitePose = (customerId: string): { x: number; z: number; heading: number } => {
  const o = SITE_ORIGIN[SITES[customerId]?.template ?? 'buero'];
  return { x: o.x + 13, z: o.z - 5.5, heading: -Math.PI / 2 };
};

/** Durchschnittsgeschwindigkeit im Stadtverkehr (km/h) */
export const CITY_SPEED = 28;
