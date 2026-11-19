import { BUILDING } from '@/data/building';
import { CITY } from '@/data/city';
import { VEHICLES } from '@/data/fleet';
import { TRAFFIC } from '@/data/traffic';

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
