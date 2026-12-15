import { BUILDING } from '@/data/building';
import { CITY } from '@/data/city';
import { VEHICLES } from '@/data/fleet';
import { TRAFFIC } from '@/data/traffic';
import { RES_BENCHES, RES_BLOCKS, RES_CARS, RES_FENCES, RES_GREENS, RES_HOUSES, RES_PATHS, RES_PLAYGROUNDS, RES_TREES, SIEDLUNG_ACCESS, SIEDLUNG_STREET } from '@/data/residential';
import { BACKGROUND_BUILDINGS, DRIVEWAYS, FRONT_HEDGES, PARKED_CARS, PARKING_LOTS, ROAD_DETAILS, SHOPFRONTS, STREET_FURNITURE, STREET_TREES } from '@/world/streetFurniture';
import { CAR_SPECS } from '@/world/cars/carSpecs';
import { skyAt } from '@/world/atmosphere';
import { BASE_CARRY, CATEGORY_LABEL, CATEGORY_ORDER, HOTBAR_SIZE, INV_GRID, INV_ITEMS, RARITY_COLOR, RARITY_LABEL } from '@/data/inventoryItems';
import { itemIconKeys, itemIconSvg } from '@/ui/inventory/itemIcons';
import { MISSIONS } from '@/systems/missions/missions';
import { PARCEL_STATION } from '@/data/gear';
import { carExport } from './exportCars';
import { peopleJson } from './exportPeople';
import { residentialExport } from './exportResidential';
import { DETECTION, LOOT, NIGHT_LAYOUTS } from '@/data/night';
import { SITES, SITE_ORIGIN } from '@/data/fleet';
import { GUARD_SPEED } from '@/systems/night/guards';

/** Fahrzeugtypen für Godot (Modell, Maße, Farbe) – Spielwerte (Preis, Kosten) bleiben im Kern */
const vehicleTypes = Object.fromEntries(
  Object.values(VEHICLES).map((v) => [v.type, { name: v.name, length: v.length, width: v.width, height: v.height, color: `#${v.color.toString(16).padStart(6, '0')}`, workshop: !!v.builtInTools?.length }]),
);
/** Weitere Abstellplätze, falls mehr Fahrzeuge als Firmenstellplätze vorhanden sind (Straßenrand Gewerbestraße) */
const overflowParking = [30, 38, 46, 54].map((x) => ({ x, z: -11.6, heading: -Math.PI / 2 }));

/** Version des Weltformats (shared/data/world.json) – bei inkompatiblen Änderungen erhöhen */
export const WORLD_VERSION = 1;

/** Weltdaten als JSON-Text (stabil formatiert, damit Änderungen im Git-Diff lesbar sind) */
export function worldJson(): string {
  return JSON.stringify({ version: WORLD_VERSION, building: BUILDING, city: CITY, vehicles: { types: vehicleTypes, overflowParking }, traffic: TRAFFIC }, null, 1) + '\n';
}

/**
 * Wohnsiedlung „Rosenhang“ (Erweiterung W3/W4) für die Godot-Welt (Portierung Teil B, GRAPHICS_UPGRADE.md):
 * Häuser mit Grundriss, Fenstern, Türen, Wohneinheiten, Zäune, Autos, Bäume, Wege, Grünflächen, Bänke, Spielplätze.
 * Kompakt formatiert (die Daten sind groß und werden ausschließlich generiert).
 */
export function residentialJson(): string {
  return (
    JSON.stringify({
      version: WORLD_VERSION,
      street: SIEDLUNG_STREET,
      access: SIEDLUNG_ACCESS,
      blocks: RES_BLOCKS,
      houses: RES_HOUSES,
      fences: RES_FENCES,
      cars: RES_CARS,
      trees: RES_TREES,
      paths: RES_PATHS,
      greens: RES_GREENS,
      benches: RES_BENCHES,
      playgrounds: RES_PLAYGROUNDS,
    }) + '\n'
  );
}

/** Straßenraum (Grafik-Update „Umwelt“): Mobiliar, Straßenbäume, Parkplätze, Schaufenster, Hintergrundgebäude */
export function streetscapeJson(): string {
  return (
    JSON.stringify({
      version: WORLD_VERSION,
      furniture: STREET_FURNITURE,
      trees: STREET_TREES,
      roadDetails: ROAD_DETAILS,
      parkingLots: PARKING_LOTS,
      parkedCars: PARKED_CARS,
      frontHedges: FRONT_HEDGES,
      driveways: DRIVEWAYS,
      shopfronts: SHOPFRONTS,
      background: BACKGROUND_BUILDINGS,
      // G6: Paketstation (Erweiterung W2) – Modell und Kollision in Godot
      parcelStation: { name: PARCEL_STATION.name, x: PARCEL_STATION.x, z: PARCEL_STATION.z, rect: PARCEL_STATION.rect, standZ: PARCEL_STATION.standZ },
      carSpecs: CAR_SPECS,
    }) + '\n'
  );
}

/**
 * Testfälle für Godot (Portierungsregel 3): Eingaben und erwartete Ergebnisse reiner TypeScript-Logik, die Godot in
 * einem Headless-Test nachrechnet. Erster Fall: Tageszeit (`skyAt`) alle 15 Spielminuten.
 */
export function testcasesJson(): string {
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  const atmosphere = [];
  for (let m = 0; m < 1440; m += 15) {
    const s = skyAt(m);
    atmosphere.push({
      minute: m,
      elevation: round(s.elevation),
      sunDir: [round(s.sunDir.x), round(s.sunDir.y), round(s.sunDir.z)],
      sunColor: s.sunColor.map(round),
      sunIntensity: round(s.sunIntensity),
      top: s.top.map(round),
      horizon: s.horizon.map(round),
      ground: s.ground.map(round),
      night: round(s.night),
      ambient: round(s.ambient),
      exposure: round(s.exposure),
    });
  }
  return JSON.stringify({ version: WORLD_VERSION, atmosphere }, null, 1) + '\n';
}

/** Alle exportierten Dateien: Pfad → Inhalt (shared/data für Werkzeuge, godot/data für das Godot-Projekt) */
export function exportFiles(): Record<string, string> {
  const world = worldJson();
  return {
    'shared/data/world.json': world,
    'godot/data/world.json': world,
    'godot/data/residential.json': residentialJson(),
    'godot/data/streetscape.json': streetscapeJson(),
    'godot/data/testcases.json': testcasesJson(),
    'godot/data/items.json': itemsJson(),
    'godot/data/missions.json': missionsJson(),
    // G7: Inhaltsverzeichnis der Fahrzeuggeometrie (Binärdaten schreibt exportWorld.ts nach godot/assets/models/cars.bin)
    'godot/data/cars.json': carExport().json,
    // G8: Menschen (Passanten, Bänke, Kunden, Sitzplätze, Empfang)
    'godot/data/people.json': peopleJson(WORLD_VERSION),
    // G9: Geometrie der Wohnsiedlung (Binärdaten schreibt exportWorld.ts nach godot/assets/models/residential.bin)
    'godot/data/residential_geo.json': residentialExport().json,
    // G9e: Nachteinbrüche (Grundrisse mit Beuteplätzen, Wachrunden, Kameras; Erkennungsregeln; Beutearten)
    'godot/data/night.json': nightJson(),
    // G5a: Gegenstands-Icons des Inventars als SVG (Godot importiert SVG nativ)
    ...Object.fromEntries(itemIconKeys().map((k) => [`godot/assets/icons/items/${k}.svg`, itemIconSvg(k, 128) + '\n'])),
  };
}

/** Missionen (Reihenfolge, Titel, Beschreibung) für „Aktuelles Ziel“ im Godot-HUD (G5a); erfüllt = completedMissions */
export function missionsJson(): string {
  return JSON.stringify({ version: WORLD_VERSION, missions: MISSIONS.map((m) => ({ id: m.id, title: m.title, description: m.description })) }, null, 1) + '\n';
}

/** Gegenstände des Spielerinventars (W1) für Schnellzugriff, abgelegte Gegenstände (G3) und Inventarfenster (G5a) */
export function itemsJson(): string {
  return JSON.stringify({ version: WORLD_VERSION, hotbarSize: HOTBAR_SIZE, grid: INV_GRID, baseCarry: BASE_CARRY, categoryOrder: CATEGORY_ORDER, categoryLabel: CATEGORY_LABEL, rarityColor: RARITY_COLOR, rarityLabel: RARITY_LABEL, items: INV_ITEMS }, null, 1) + '\n';
}

/** G9e: Daten der Nachteinbrüche für Godot – Grundrisse der Kundengebäude, Erkennung, Wachen, Beute, Standorte */
export function nightJson(): string {
  const loot = Object.fromEntries(Object.entries(LOOT).map(([k, v]) => [k, { label: v.label }]));
  return JSON.stringify({ version: WORLD_VERSION, layouts: NIGHT_LAYOUTS, detection: DETECTION, guardSpeed: GUARD_SPEED, loot, sites: SITES, origins: SITE_ORIGIN }, null, 1) + '\n';
}
