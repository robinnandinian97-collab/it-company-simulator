import { ROOMS, H, WALL_T, DOOR_H, SPAWN } from '@/world/layout';
import { COMPANY_LOT, COMPANY_PARKING } from '@/data/fleet';
import type { ExpansionId } from '@/data/expansion';

/**
 * FIRMENGEBÄUDE ALS DATEN (Godot-Migration, Phase 4).
 *
 * Grundriss, Wände mit Tür-/Fensteröffnungen, Böden, Vorplatz, Hecken und Firmenparkplatz – exakt wie in der
 * Three.js-Welt (src/world/rooms/*.ts), hier aber als reine Daten. Daraus baut Godot das Gebäude
 * (godot/scripts/world/world_builder.gd); exportiert wird über `npm run world:export` nach shared/data/world.json.
 * Koordinaten in Metern: X nach Osten, Z nach Norden, Y nach oben (wie Three.js und Godot).
 */

export type FloorKind = 'wood' | 'carpet' | 'carpetBlue' | 'epoxy' | 'raised';
export type WallKind = 'plaster' | 'server';

export interface WallOpening {
  /** Mittelpunkt entlang der Wand */
  at: number;
  width: number;
  /** Unterkante (0 = Tür / Durchgang) */
  bottom: number;
  /** Oberkante */
  top: number;
  glass: boolean;
  /** Durchgang begehbar (Tür ohne Glas) */
  passable: boolean;
  /** Tür zu einer Ausbaufläche: geschlossen, solange sie nicht angemietet ist */
  expansion?: ExpansionId;
  /** Türblatt: Schiebetür (Eingang, automatisch), Drehtür (innen, mit E) oder keine (offener Durchgang) */
  door: 'sliding' | 'hinged' | 'none';
}

export interface WallDef {
  axis: 'x' | 'z';
  /** feste Koordinate (Z bei axis 'x', X bei axis 'z') */
  fixed: number;
  from: number;
  to: number;
  kind: WallKind;
  /** Außenwand (Fassade) */
  exterior: boolean;
  openings: WallOpening[];
}

export interface BuildingRoom {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floor: FloorKind;
  /** Ausbaufläche (Phase 13A): nur nach Anmietung nutzbar */
  expansion?: ExpansionId;
}

type OpeningIn = { at: number; width: number; bottom?: number; top?: number; glass?: boolean; expansion?: ExpansionId; sliding?: boolean };
/** Breitere Durchgänge (z. B. Empfang ↔ Flur, 2,2 m) bleiben offen; normale Türen (≤ 1,4 m) bekommen ein Türblatt */
const MAX_DOOR_WIDTH = 1.4;
const op = (o: OpeningIn): WallOpening => {
  const bottom = o.bottom ?? 0;
  const glass = o.glass ?? false;
  const passable = bottom === 0 && !glass;
  const door = !passable ? 'none' : o.sliding ? 'sliding' : o.width <= MAX_DOOR_WIDTH ? 'hinged' : 'none';
  return { at: o.at, width: o.width, bottom, top: o.top ?? DOOR_H, glass, passable, ...(o.expansion ? { expansion: o.expansion } : {}), door };
};
const W = (axis: 'x' | 'z', fixed: number, from: number, to: number, openings: OpeningIn[] = [], kind: WallKind = 'plaster'): Omit<WallDef, 'exterior'> => ({
  axis,
  fixed,
  from,
  to,
  kind,
  openings: openings.map(op),
});

/** Außenmaße des Gebäudes (Hauptgebäude 0–24, Anbau Ost 24–36) */
export const FOOTPRINT = { minX: 0, maxX: 36, minZ: 0, maxZ: 16.5 };

const WALLS_IN: Omit<WallDef, 'exterior'>[] = [
  // Empfang: Südfassade mit Glaseingang (Schiebetür 1,2 m + Glasseitenteile) und Fenstern (rooms/reception.ts)
  W('x', 0, 0, 9, [
    { at: 1.7, width: 2.4, bottom: 0.85, top: 2.45, glass: true },
    { at: 3.75, width: 0.3, bottom: 0, top: 2.45, glass: true },
    { at: 4.5, width: 1.2, sliding: true },
    { at: 5.25, width: 0.3, bottom: 0, top: 2.45, glass: true },
    { at: 7.3, width: 2.4, bottom: 0.85, top: 2.45, glass: true },
  ]),
  W('z', 0, 0, 7),
  // Netzwerk-Labor (rooms/netlab.ts)
  W('x', 0, 9, 17, [{ at: 12.2, width: 2.6, bottom: 0.85, top: 2.45, glass: true }]),
  // Serverraum (rooms/serverroom.ts)
  W('x', 0, 17, 24, [], 'server'),
  W('z', 24, 0, 7, [{ at: 6.0, width: 1.0, expansion: 'server-ext' }], 'server'),
  // Flur und Trennwände (rooms/corridor.ts)
  W('x', 7, 0, 24, [
    { at: 4.5, width: 2.2, top: 2.4 },
    { at: 13.0, width: 1.2 },
    { at: 18.6, width: 2.2, bottom: 0.9, top: 2.3, glass: true },
    { at: 20.5, width: 1.2 },
  ]),
  W('x', 9.5, 0, 24, [
    { at: 3.0, width: 5.3, bottom: 0.1, top: 2.6, glass: true },
    { at: 6.5, width: 1.4 },
    { at: 10.0, width: 5.4, bottom: 0.1, top: 2.6, glass: true },
    { at: 18.5, width: 1.2 },
  ]),
  W('z', 0, 7, 9.5),
  W('z', 24, 7, 9.5, [{ at: 8.25, width: 1.2, expansion: 'annex' }]),
  W('z', 9, 0, 7),
  W('z', 17, 0, 7, [], 'server'),
  W('z', 13, 9.5, 16.5, [{ at: 13.0, width: 1.2 }]),
  // Hauptbüro (rooms/office.ts)
  W('x', 16.5, 0, 13, [
    { at: 2.2, width: 2.6, bottom: 0.85, top: 2.5, glass: true },
    { at: 5.6, width: 2.6, bottom: 0.85, top: 2.5, glass: true },
    { at: 9.0, width: 2.6, bottom: 0.85, top: 2.5, glass: true },
  ]),
  W('z', 0, 9.5, 16.5),
  // PC-Werkstatt (rooms/workshop.ts)
  W('x', 16.5, 13, 24, [{ at: 22.0, width: 2.4, bottom: 0.95, top: 2.5, glass: true }]),
  W('z', 24, 9.5, 16.5, [{ at: 14.6, width: 1.2, expansion: 'workshop-ext' }]),
  // Anbau Ost (rooms/annex.ts)
  W('x', 0, 24, 36, [
    { at: 30.25, width: 1.6, bottom: 0.85, top: 2.45, glass: true },
    { at: 34.0, width: 1.8, bottom: 0.85, top: 2.45, glass: true },
  ]),
  W('x', 16.5, 24, 36, [
    { at: 26.5, width: 2.0, bottom: 0.95, top: 2.5, glass: true },
    { at: 30.75, width: 1.4, bottom: 0.95, top: 2.5, glass: true },
    { at: 34.25, width: 1.8, bottom: 0.95, top: 2.5, glass: true },
  ]),
  W('z', 36, 0, 16.5, [
    { at: 3.5, width: 2.2, bottom: 0.85, top: 2.45, glass: true },
    { at: 13.0, width: 2.2, bottom: 0.95, top: 2.5, glass: true },
  ]),
  W('x', 7, 24, 36, [
    { at: 30.25, width: 1.2, expansion: 'meeting' },
    { at: 34.0, width: 1.2, expansion: 'training' },
  ]),
  W('x', 9.5, 24, 36, [
    { at: 26.5, width: 1.2, expansion: 'workshop-ext' },
    { at: 30.75, width: 1.2, expansion: 'storage' },
    { at: 34.25, width: 1.2, expansion: 'staff-office' },
  ]),
  W('z', 28.5, 0, 7, [], 'server'),
  W('z', 32, 0, 7),
  W('z', 29, 9.5, 16.5),
  W('z', 32.5, 9.5, 16.5),
];

const onBoundary = (w: Omit<WallDef, 'exterior'>) =>
  (w.axis === 'x' && (w.fixed === FOOTPRINT.minZ || w.fixed === FOOTPRINT.maxZ)) || (w.axis === 'z' && (w.fixed === FOOTPRINT.minX || w.fixed === FOOTPRINT.maxX));

export const WALLS: WallDef[] = WALLS_IN.map((w) => ({ ...w, exterior: onBoundary(w) }));

const FLOORS: Record<string, FloorKind> = {
  reception: 'wood',
  netlab: 'carpetBlue',
  serverroom: 'raised',
  corridor: 'carpet',
  office: 'carpet',
  workshop: 'epoxy',
  annex: 'carpet',
  'server-ext': 'raised',
  meeting: 'carpet',
  training: 'carpetBlue',
  'workshop-ext': 'epoxy',
  storage: 'epoxy',
  'staff-office': 'carpet',
};
const EXPANSION_ROOMS = new Set(['annex', 'server-ext', 'meeting', 'training', 'workshop-ext', 'storage', 'staff-office']);

/** Räume des Gebäudes (ohne den Keller – der folgt mit der Kellertreppe in einer späteren Phase) */
export const BUILDING_ROOMS: BuildingRoom[] = ROOMS.filter((r) => r.id !== 'basement').map((r) => ({
  id: r.id,
  name: r.name,
  minX: r.minX,
  maxX: r.maxX,
  minZ: r.minZ,
  maxZ: r.maxZ,
  floor: FLOORS[r.id] ?? 'carpet',
  ...(EXPANSION_ROOMS.has(r.id) ? { expansion: r.id as ExpansionId } : {}),
}));

/** Außenbereich direkt am Gebäude (rooms/reception.ts, rooms/field.ts) */
export const COMPANY_GROUNDS = {
  /** Vorplatz vor dem Eingang (Pflaster) */
  forecourt: { minX: 0, maxX: 6.6, minZ: -2.9, maxZ: 0 },
  /** Hecken (Kollision wie bisher; die Lücke bei x≈6.6 führt zum Gehweg/Parkplatz) */
  hedges: [
    { minX: 2.15, maxX: 2.45, minZ: -2.9, maxZ: 0 },
    { minX: 2.15, maxX: 6.75, minZ: -2.9, maxZ: -2.6 },
    { minX: 6.45, maxX: 6.75, minZ: -1.5, maxZ: 0 },
    { minX: 6.7, maxX: 11.6, minZ: -3.75, maxZ: -3.4 },
    { minX: 19.6, maxX: 24.2, minZ: -3.75, maxZ: -3.4 },
    { minX: 23.9, maxX: 24.2, minZ: -3.75, maxZ: 0 },
  ],
  /** Firmenparkplatz (Asphalt, Stellplatzlinien, zwei Stellplätze für Firmenfahrzeuge) */
  lot: COMPANY_LOT,
  lotLines: [9.6, 15.6, 21.6],
  parking: COMPANY_PARKING,
  /** Einfahrt vom Parkplatz zur Straße (Lücke in der Hecke, neu in Godot; 8 m breit, damit Transporter abbiegen können) */
  driveway: { minX: 11.6, maxX: 19.6, minZ: -9.5, maxZ: -3.4 },
  /** Eingang (Schiebetür) und Startpunkt des Spielers vor dem Gebäude (yaw π = Blick nach Norden zum Eingang) */
  entrance: { x: 4.5, z: 0 },
  spawn: { x: 4.5, z: -1.6, yaw: Math.PI },
  /** Startpunkt innen (wie die Web-Version) */
  spawnInside: SPAWN,
  /** Firmenschild über dem Eingang */
  sign: { x: 4.5, y: 3.35, z: -0.25, text: 'Nexus IT Systems' },
};

export const BUILDING = {
  height: H,
  wallThickness: WALL_T,
  doorHeight: DOOR_H,
  footprint: FOOTPRINT,
  rooms: BUILDING_ROOMS,
  walls: WALLS,
  grounds: COMPANY_GROUNDS,
};
