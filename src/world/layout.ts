import type { RoomDef } from './WorldContext';

/** Raumhöhe und Wandstärke in Metern */
export const H = 3.0;
export const WALL_T = 0.2;
export const DOOR_H = 2.15;

/**
 * Grundriss (Draufsicht, X nach Osten, Z nach Norden):
 *
 *  z=16.5 ┌───────────────────────┬──────────────────────┐
 *         │      Hauptbüro        │     PC-Werkstatt     │
 *  z=9.5  ├────────[Glas]─────────┴──────────────────────┤
 *         │                     Flur                     │
 *  z=7.0  ├─────────────┬───────────────┬────────────────┤
 *         │   Empfang   │ Netzwerk-Labor│   Serverraum   │
 *  z=0    └────[Eingang]┴───────────────┴────────────────┘
 *        x=0          x=9            x=17             x=24
 */
export const ROOMS: RoomDef[] = [
  { id: 'reception', name: 'Empfang', minX: 0, maxX: 9, minZ: 0, maxZ: 7 },
  { id: 'netlab', name: 'Netzwerk-Labor', minX: 9, maxX: 17, minZ: 0, maxZ: 7 },
  { id: 'serverroom', name: 'Serverraum', minX: 17, maxX: 24, minZ: 0, maxZ: 7 },
  { id: 'corridor', name: 'Flur', minX: 0, maxX: 24, minZ: 7, maxZ: 9.5 },
  { id: 'office', name: 'Hauptbüro', minX: 0, maxX: 13, minZ: 9.5, maxZ: 16.5 },
  { id: 'workshop', name: 'PC-Werkstatt', minX: 13, maxX: 24, minZ: 9.5, maxZ: 16.5 },
  // Anbau Ost (Phase 13A, erst nach Anmietung betretbar – siehe data/expansion.ts)
  { id: 'annex', name: 'Flur Anbau', minX: 24, maxX: 36, minZ: 7, maxZ: 9.5 },
  { id: 'server-ext', name: 'Serverraum 2', minX: 24, maxX: 28.5, minZ: 0, maxZ: 7 },
  { id: 'meeting', name: 'Besprechungsraum', minX: 28.5, maxX: 32, minZ: 0, maxZ: 7 },
  { id: 'training', name: 'Schulungsraum', minX: 32, maxX: 36, minZ: 0, maxZ: 7 },
  { id: 'workshop-ext', name: 'Werkstatt 2', minX: 24, maxX: 29, minZ: 9.5, maxZ: 16.5 },
  { id: 'storage', name: 'Hardwarelager', minX: 29, maxX: 32.5, minZ: 9.5, maxZ: 16.5 },
  { id: 'staff-office', name: 'Mitarbeiterbüro', minX: 32.5, maxX: 36, minZ: 9.5, maxZ: 16.5 },
  // Geheimer Keller (Phase 14): eigene Fläche, nur über die Kellertreppe erreichbar (siehe rooms/basement.ts)
  { id: 'basement', name: 'Keller', minX: 42, maxX: 52, minZ: 22, maxZ: 30 },
];

export const SPAWN = { x: 4.5, z: 1.4, yaw: Math.PI };

export function roomAt(x: number, z: number): RoomDef | null {
  for (const r of ROOMS) if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return r;
  return null;
}
