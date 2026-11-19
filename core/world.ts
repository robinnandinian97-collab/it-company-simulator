import { BUILDING } from '@/data/building';
import { CITY } from '@/data/city';

/** Version des Weltformats (shared/data/world.json) – bei inkompatiblen Änderungen erhöhen */
export const WORLD_VERSION = 1;

/** Weltdaten als JSON-Text (stabil formatiert, damit Änderungen im Git-Diff lesbar sind) */
export function worldJson(): string {
  return JSON.stringify({ version: WORLD_VERSION, building: BUILDING, city: CITY }, null, 1) + '\n';
}
