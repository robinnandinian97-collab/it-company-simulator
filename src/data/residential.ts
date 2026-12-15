import { BLOCKS, STREETS_X, STREETS_Z, roadPointAt, type Rect, type RoadPoint } from './city';

/**
 * WOHNSIEDLUNG „ROSENHANG“ (Erweiterung W3) – fester, deterministischer Lageplan der drei Siedlungsblöcke nördlich
 * des Nordrings: Einfamilienhäuser (Block West), Reihenhäuser (Mitte), Mehrfamilienhäuser (Ost).
 *
 * Jeder Block: Grundstücke entlang aller vier Straßenseiten (Vorgarten zur Straße, Garten nach hinten), in der Mitte
 * ein gemeinsamer Grünhof mit Rundweg, erreichbar über einen Fußweg von der Südseite. Gartentore führen vom Grünhof
 * in die Gärten (Hintereingänge). Jede Wohneinheit hat einen Namen, einen Zufallswert (Profil für W4/W5) und Fenster
 * mit Raumzuordnung – darüber werden Licht, Bewohner und später Einbrüche gesteuert.
 *
 * Koordinaten: Grundstücke werden lokal beschrieben – u entlang der Straße, v von der Grundstücksfront ins
 * Blockinnere. `frame` rechnet in Weltkoordinaten um (Drehungen nur in 90°-Schritten).
 */

export type ResHouseType = 'efh' | 'reihenhaus' | 'mfh';
export type ResRoom = 'wohnen' | 'schlafen' | 'kueche' | 'bad' | 'buero' | 'flur' | 'abstell' | 'treppe';
export type Side = 'n' | 's' | 'e' | 'w';

export interface Frame {
  /** Mittelpunkt der Grundstücksfront (an der Gehwegkante) */
  cx: number;
  cz: number;
  /** Einheitsvektor ins Grundstück (weg von der Straße) */
  ix: number;
  iz: number;
  /** Einheitsvektor entlang der Straße */
  ax: number;
  az: number;
  /** Drehung: lokale +Z (Fassadennormale der Vorderseite) zeigt zur Straße */
  rotY: number;
}
export interface Box2 {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export interface ResWindow {
  id: string;
  house: string;
  /** Wohneinheit (null = Treppenhaus) */
  unit: string | null;
  room: ResRoom;
  floor: number;
  /** Mittelpunkt der Scheibe (Weltkoordinaten, außen auf der Fassade) */
  x: number;
  y: number;
  z: number;
  /** Fassadennormale nach außen */
  nx: number;
  nz: number;
  w: number;
  h: number;
}

export interface ResUnit {
  id: string;
  house: string;
  /** „Haus“, „EG links“, „2. OG rechts“ … */
  label: string;
  floor: number;
  /** Nachname auf dem Klingelschild */
  name: string;
  /** Zufallswert für Profil und Tagesablauf */
  seed: number;
}

export interface ResDoor {
  kind: 'front' | 'back';
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export interface ResHouse {
  id: string;
  type: ResHouseType;
  block: string;
  side: Side;
  street: string;
  number: number;
  frame: Frame;
  /** Grundstück (lokal und Welt) */
  lot: Box2;
  lotRect: Rect;
  /** Baukörper (lokal und Welt) */
  body: Box2;
  rect: Rect;
  floors: number;
  floorH: number;
  /** Sockelhöhe (Erdgeschossboden) */
  plinth: number;
  roof: 'gable' | 'flat';
  /** Höhe Traufe (Oberkante Wände) */
  eaves: number;
  /** Firsthöhe über der Traufe (Satteldach) */
  ridge: number;
  wall: number;
  roofColor: number;
  doorColor: number;
  /** Lage der Haustür entlang u (lokal) */
  doorU: number;
  backDoorU: number;
  doors: ResDoor[];
  units: ResUnit[];
  windows: ResWindow[];
  /** Zufahrt (EFH), Garage (manche EFH), Stellplatzfläche (MFH, Reihenhauszeile) – lokal */
  drive?: Box2;
  garage?: Box2;
  parking?: Box2;
  /** Terrasse hinter dem Haus (lokal) */
  terrace: Box2;
  /** Gartenhaus (manche EFH) */
  shed?: Box2;
  /** Einfriedung zur Straße */
  front: 'zaun' | 'hecke' | 'mauer';
  /** Mülltonnen (lokal, je Tonne) */
  bins: { u: number; v: number; color: number }[];
  mailbox: { u: number; v: number };
  /** Zeile der Reihenhäuser (gleiche ID = gemeinsamer Baukörper) */
  row?: string;
  /** Grundriss (W4): Räume je Geschoss, Innentüren, Treppen (lokal, Treppe steigt in +v) */
  rooms: ResRoomDef[];
  innerDoors: InnerDoor[];
  stairs: { box: Box2; floor: number }[];
  /** Reihenhaus: Endhaus links/rechts (Fenster in der Giebelwand) */
  endL?: boolean;
  endR?: boolean;
}

/** Raum einer Wohnung (Erweiterung W4): lokales Rechteck je Geschoss */
export interface ResRoomDef {
  id: string;
  house: string;
  /** Wohneinheit (null = Treppenhaus im Mehrfamilienhaus) */
  unit: string | null;
  kind: ResRoom;
  /** Anzeigename, z. B. „Kinderzimmer“ */
  label: string;
  floor: number;
  box: Box2;
  /** Fußbodenhöhe und lichte Höhe */
  y0: number;
  h: number;
}

/** Innentür zwischen zwei Räumen (Öffnung in der gemeinsamen Wand) */
export interface InnerDoor {
  floor: number;
  a: string;
  b: string;
  /** Wand verläuft entlang u (fixes v) oder entlang v (fixes u) */
  along: 'u' | 'v';
  /** feste Koordinate der Wand */
  at: number;
  /** Mitte der Öffnung entlang der Wand */
  c: number;
  w: number;
}

export interface Fence {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  kind: 'zaun' | 'hecke' | 'mauer' | 'gartenzaun';
  h: number;
}

export interface ResCar {
  x: number;
  z: number;
  rotY: number;
  /** Fahrzeug liegt längs der X-Achse */
  alongX: boolean;
}

// ------------------------------------------------------------------ Hilfen
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r2 = (v: number) => Math.round(v * 100) / 100;

const INWARD: Record<Side, [number, number]> = { n: [0, -1], s: [0, 1], e: [-1, 0], w: [1, 0] };
const ROT: Record<Side, number> = { n: 0, s: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };

/** Rahmen eines Grundstücks: Front an der Blockkante, Mitte bei `along` */
function frameAt(block: Rect, side: Side, along: number): Frame {
  const [ix, iz] = INWARD[side];
  const ax = -iz;
  const az = ix;
  const cx = side === 'n' || side === 's' ? along : side === 'e' ? block.maxX : block.minX;
  const cz = side === 'e' || side === 'w' ? along : side === 'n' ? block.maxZ : block.minZ;
  return { cx, cz, ix, iz, ax, az, rotY: ROT[side] };
}

/** Lokaler Punkt → Welt */
export function toWorld(f: Frame, u: number, v: number): { x: number; z: number } {
  return { x: r2(f.cx + f.ax * u + f.ix * v), z: r2(f.cz + f.az * u + f.iz * v) };
}
/** Lokales Rechteck → Welt-Rechteck */
export function boxToRect(f: Frame, b: Box2): Rect {
  const p = toWorld(f, b.u0, b.v0);
  const q = toWorld(f, b.u1, b.v1);
  return { minX: Math.min(p.x, q.x), maxX: Math.max(p.x, q.x), minZ: Math.min(p.z, q.z), maxZ: Math.max(p.z, q.z) };
}

const SURNAMES = [
  'Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Schulz', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf', 'Neumann',
  'Schwarz', 'Zimmermann', 'Braun', 'Krüger', 'Hofmann', 'Hartmann', 'Lange', 'Schmitt', 'Werner', 'Krause', 'Meier', 'Lehmann', 'Schmid', 'Schulze', 'Maier',
  'Köhler', 'Herrmann', 'König', 'Walter', 'Mayer', 'Huber', 'Kaiser', 'Fuchs', 'Peters', 'Lang', 'Scholz', 'Möller', 'Weiß', 'Jung', 'Hahn', 'Schubert',
  'Vogel', 'Friedrich', 'Keller', 'Günther', 'Frank', 'Berger', 'Winkler', 'Roth', 'Beck', 'Lorenz', 'Baumann', 'Franke', 'Albrecht', 'Schuster', 'Simon',
  'Ludwig', 'Böhm', 'Winter', 'Kraus', 'Martin', 'Schumacher', 'Krämer', 'Vogt', 'Stein', 'Jäger', 'Otto', 'Sommer', 'Groß', 'Seidel', 'Heinrich', 'Brandt',
  'Haas', 'Schreiber', 'Graf', 'Schulte', 'Dietrich', 'Ziegler', 'Kuhn', 'Kühn', 'Pohl', 'Engel', 'Horn', 'Busch', 'Bergmann', 'Thomas', 'Voigt', 'Sauer',
  'Arnold', 'Wolff', 'Pfeiffer', 'Yılmaz', 'Kaya', 'Demir', 'Nowak', 'Kowalski', 'Rossi', 'Petrović', 'Papadopoulos', 'Nguyen', 'Haddad', 'Ivanova', 'Santos',
];

export const SIEDLUNG_STREET = 'Am Rosenhang';
/** Tiefe der Grundstücke ab Blockkante */
const LOT_D = 36;

// ------------------------------------------------------------------ Aufbau
const houses: ResHouse[] = [];
const fences: Fence[] = [];
const cars: ResCar[] = [];
const trees: { x: number; z: number; s: number }[] = [];
const paths: Rect[] = [];
const greens: Rect[] = [];
const benches: { x: number; z: number; rotY: number }[] = [];
const playgrounds: Rect[] = [];
let nameIdx = 0;
const usedNumbers = new Map<string, number>();

function streetOf(blockId: string, side: Side): string {
  const [i, j] = blockId.slice(1).split('_').map(Number);
  if (side === 'n') return STREETS_Z[j + 1].name;
  if (side === 's') return STREETS_Z[j].name;
  if (side === 'e') return STREETS_X[i + 1].name;
  return STREETS_X[i].name;
}

function nextName(rnd: () => number): string {
  nameIdx = (nameIdx + 1 + Math.floor(rnd() * 7)) % SURNAMES.length;
  return SURNAMES[nameIdx];
}

/** Fenster einer Fassade (lokal): Fassade bei v = vFace mit Normale ±I, Fenster bei u-Positionen */
function addWindow(h: ResHouse, unit: ResUnit | null, room: ResRoom, floor: number, u: number, v: number, normalOut: 1 | -1, w = 1.2, hh = 1.35, sideFacade = false): void {
  const f = h.frame;
  // Fassade vorn/hinten: Normale entlang I; Seitenfassaden: entlang A
  const p = toWorld(f, u, v);
  const nx = sideFacade ? f.ax * normalOut : -f.ix * normalOut;
  const nz = sideFacade ? f.az * normalOut : -f.iz * normalOut;
  const y = h.plinth + floor * h.floorH + 0.9 + hh / 2;
  h.windows.push({ id: `${h.id}-w${h.windows.length}`, house: h.id, unit: unit?.id ?? null, room, floor, x: r2(p.x + nx * 0.02), y: r2(y), z: r2(p.z + nz * 0.02), nx: r2(nx), nz: r2(nz), w, h: hh });
}

function baseHouse(id: string, type: ResHouseType, block: string, side: Side, frame: Frame, lot: Box2, body: Box2, rnd: () => number): ResHouse {
  const street = streetOf(block, side);
  const n = (usedNumbers.get(street) ?? 0) + 1;
  usedNumbers.set(street, n);
  const floors = type === 'mfh' ? 3 + (rnd() < 0.5 ? 1 : 0) : 2;
  const floorH = 2.85;
  const plinth = type === 'mfh' ? 0.45 : 0.3;
  return {
    id,
    type,
    block,
    side,
    street,
    // Hausnummern der Siedlung ab 100 (keine Überschneidung mit Kunden), ungerade/gerade je Straßenseite
    number: 100 + n * 2 - (side === 'n' || side === 'e' ? 1 : 0),
    frame,
    lot,
    lotRect: boxToRect(frame, lot),
    body,
    rect: boxToRect(frame, body),
    floors,
    floorH,
    plinth,
    roof: type === 'mfh' ? 'flat' : 'gable',
    eaves: r2(plinth + floors * floorH + 0.25),
    ridge: type === 'mfh' ? 0 : r2(2.6 + rnd() * 1.2),
    wall: Math.floor(rnd() * 8),
    roofColor: Math.floor(rnd() * 4),
    doorColor: Math.floor(rnd() * 6),
    doorU: 0,
    backDoorU: 0,
    doors: [],
    units: [],
    windows: [],
    terrace: { u0: 0, u1: 0, v0: 0, v1: 0 },
    front: 'zaun',
    bins: [],
    mailbox: { u: 0, v: 0 },
    rooms: [],
    innerDoors: [],
    stairs: [],
  };
}

function finishDoors(h: ResHouse): void {
  const f = h.frame;
  const fp = toWorld(f, h.doorU, h.body.v0);
  const bp = toWorld(f, h.backDoorU, h.body.v1);
  h.doors = [
    { kind: 'front', x: fp.x, z: fp.z, nx: -f.ix, nz: -f.iz },
    { kind: 'back', x: bp.x, z: bp.z, nx: f.ix, nz: f.iz },
  ];
}

/** Zaun/Hecke als Strecke in lokalen Koordinaten */
function fenceLocal(f: Frame, u0: number, v0: number, u1: number, v1: number, kind: Fence['kind'], h: number): void {
  if (Math.abs(u1 - u0) < 0.3 && Math.abs(v1 - v0) < 0.3) return;
  const a = toWorld(f, u0, v0);
  const b = toWorld(f, u1, v1);
  fences.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, kind, h });
}

/**
 * Einfriedung eines Grundstücks: Front (mit Lücken für Weg/Zufahrt), Seiten (vorn niedrig, hinten Gartenzaun),
 * Rückseite mit Gartentor zum Grünhof. `gaps` = u-Bereiche, die vorn offen bleiben.
 */
function enclose(h: ResHouse, gaps: [number, number][], opts: { left?: boolean; right?: boolean; back?: boolean; gateU?: number }): void {
  const f = h.frame;
  const L = h.lot;
  const fv = 0.35;
  // Front
  let cur = L.u0;
  for (const [g0, g1] of gaps.slice().sort((a, b) => a[0] - b[0])) {
    if (g0 > cur) fenceLocal(f, cur, fv, g0, fv, h.front === 'zaun' ? 'zaun' : h.front, h.front === 'hecke' ? 1.05 : h.front === 'mauer' ? 0.7 : 0.95);
    cur = Math.max(cur, g1);
  }
  if (L.u1 > cur) fenceLocal(f, cur, fv, L.u1, fv, h.front === 'zaun' ? 'zaun' : h.front, h.front === 'hecke' ? 1.05 : h.front === 'mauer' ? 0.7 : 0.95);
  // Seiten: von der Hausrückseite bis zur Grundstücksgrenze hinten als Gartenzaun (Sichtschutz)
  if (opts.left !== false) fenceLocal(f, L.u0 + 0.05, h.body.v1 - 1, L.u0 + 0.05, L.v1, 'gartenzaun', 1.6);
  if (opts.right !== false) fenceLocal(f, L.u1 - 0.05, h.body.v1 - 1, L.u1 - 0.05, L.v1, 'gartenzaun', 1.6);
  // Rückseite mit Gartentor (1,1 m Lücke)
  if (opts.back !== false) {
    const g = opts.gateU ?? (L.u0 + L.u1) / 2;
    fenceLocal(f, L.u0, L.v1 - 0.05, g - 0.55, L.v1 - 0.05, 'gartenzaun', 1.6);
    fenceLocal(f, g + 0.55, L.v1 - 0.05, L.u1, L.v1 - 0.05, 'gartenzaun', 1.6);
  }
}

// ---------------------------------------------------------------- Einfamilienhaus
function efh(block: Rect, blockId: string, side: Side, along: number, width: number, rnd: () => number): void {
  const f = frameAt(block, side, along);
  const hw = 9 + rnd() * 2;
  const hd = 9 + rnd() * 1.5;
  const setback = 6.5 + rnd() * 1.5;
  const driveLeft = rnd() < 0.5;
  const lot: Box2 = { u0: -width / 2, u1: width / 2, v0: 0, v1: LOT_D };
  // Haus zur Seite gerückt, auf der anderen Seite Zufahrt (3,2 m) bzw. Garage
  const bu0 = driveLeft ? lot.u0 + 4.2 : lot.u0 + 1.6;
  const body: Box2 = { u0: r2(bu0), u1: r2(bu0 + hw), v0: r2(setback), v1: r2(setback + hd) };
  const id = `rh-${blockId}-${side}${houses.length}`;
  const h = baseHouse(id, 'efh', blockId, side, f, lot, body, rnd);
  const dU0 = driveLeft ? lot.u0 + 0.6 : body.u1 + 0.4;
  const drive: Box2 = { u0: r2(dU0), u1: r2(dU0 + 3.2), v0: 0, v1: r2(setback + (rnd() < 0.45 ? 6 : 1.5)) };
  h.drive = drive;
  if (drive.v1 > setback + 3) h.garage = { u0: drive.u0, u1: drive.u1, v0: r2(setback + 0.2), v1: r2(setback + 6) };
  h.doorU = r2(driveLeft ? body.u0 + 1.6 : body.u1 - 1.6);
  h.backDoorU = r2((body.u0 + body.u1) / 2 + (rnd() - 0.5) * 2);
  h.terrace = { u0: r2(h.backDoorU - 2.4), u1: r2(h.backDoorU + 2.4), v0: body.v1, v1: r2(body.v1 + 3.2) };
  if (rnd() < 0.5) {
    const su = rnd() < 0.5 ? lot.u0 + 1 : lot.u1 - 3.6;
    h.shed = { u0: r2(su), u1: r2(su + 2.6), v0: LOT_D - 4, v1: LOT_D - 1.6 };
  }
  h.front = rnd() < 0.45 ? 'hecke' : rnd() < 0.6 ? 'zaun' : 'mauer';
  const binU = driveLeft ? drive.u1 + 0.6 : drive.u0 - 0.6;
  h.bins = [0, 1, 2].map((k) => ({ u: r2(binU + (driveLeft ? 0.7 : -0.7) * k), v: r2(setback - 1.2), color: k }));
  h.mailbox = { u: r2(h.doorU + (driveLeft ? 0.9 : -0.9)), v: 0.6 };
  const unit: ResUnit = { id: `${id}-1`, house: id, label: 'Haus', floor: 0, name: nextName(rnd), seed: Math.floor(rnd() * 1e9) };
  h.units.push(unit);
  // Fenster: vorn EG Küche/Flur/Wohnen, OG Bad/Büro/Schlafen; hinten Wohnen/Esszimmer, OG Schlafen/Kind
  const cols = [body.u0 + 1.4, (body.u0 + body.u1) / 2, body.u1 - 1.4];
  const frontEg: ResRoom[] = driveLeft ? ['flur', 'kueche', 'wohnen'] : ['wohnen', 'kueche', 'flur'];
  cols.forEach((u, k) => {
    if (Math.abs(u - h.doorU) > 1.2) addWindow(h, unit, frontEg[k], 0, r2(u), body.v0, 1);
    addWindow(h, unit, (['buero', 'bad', 'schlafen'] as ResRoom[])[k], 1, r2(u), body.v0, 1, k === 1 ? 0.8 : 1.2, k === 1 ? 0.9 : 1.35);
  });
  [body.u0 + 1.6, body.u1 - 1.6].forEach((u, k) => {
    if (Math.abs(u - h.backDoorU) > 1.4) addWindow(h, unit, k ? 'wohnen' : 'kueche', 0, r2(u), body.v1, -1, 1.6);
    addWindow(h, unit, 'schlafen', 1, r2(u), body.v1, -1);
  });
  // Giebelseiten: je ein Fenster (Abstellraum EG / Büro OG)
  addWindow(h, unit, 'abstell', 0, driveLeft ? body.u1 : body.u0, r2((body.v0 + body.v1) / 2), driveLeft ? 1 : -1, 0.8, 1.0, true);
  addWindow(h, unit, 'buero', 1, driveLeft ? body.u0 : body.u1, r2((body.v0 + body.v1) / 2), driveLeft ? -1 : 1, 1.0, 1.2, true);
  finishDoors(h);
  houses.push(h);
  // Einfriedung: Lücken für Zufahrt und Gartenweg
  enclose(h, [[drive.u0 - 0.1, drive.u1 + 0.1], [h.doorU - 0.7, h.doorU + 0.7]], {});
  paths.push(boxToRect(f, { u0: h.doorU - 0.6, u1: h.doorU + 0.6, v0: 0, v1: body.v0 }));
  // Auto in der Zufahrt
  if (rnd() < 0.7) {
    const p = toWorld(f, (drive.u0 + drive.u1) / 2, h.garage ? setback - 3 : setback - 2.6);
    const toHouse = rnd() < 0.7;
    cars.push({ x: p.x, z: p.z, rotY: f.rotY + (toHouse ? Math.PI : 0), alongX: side === 'e' || side === 'w' });
  }
  // Gartenbaum und Vorgartenbaum
  const tb = toWorld(f, r2(lot.u0 + 2 + rnd() * (width - 4)), r2(LOT_D - 6 - rnd() * 4));
  trees.push({ x: tb.x, z: tb.z, s: r2(0.7 + rnd() * 0.4) });
  if (rnd() < 0.5) {
    const tf = toWorld(f, driveLeft ? lot.u1 - 1.8 : lot.u0 + 1.8, 2.6);
    trees.push({ x: tf.x, z: tf.z, s: r2(0.55 + rnd() * 0.25) });
  }
}

// ---------------------------------------------------------------- Reihenhauszeile
function reihe(block: Rect, blockId: string, side: Side, along: number, count: number, rnd: () => number): number {
  const uw = 6.3;
  const total = uw * count;
  const f = frameAt(block, side, along);
  const setback = 5.5;
  const depth = 10.5;
  const rowId = `row-${blockId}-${side}${houses.length}`;
  const roofColor = Math.floor(rnd() * 4);
  const ridge = r2(3.2 + rnd() * 0.4);
  for (let k = 0; k < count; k++) {
    const u0 = -total / 2 + k * uw;
    const lot: Box2 = { u0: r2(u0), u1: r2(u0 + uw), v0: 0, v1: LOT_D };
    const body: Box2 = { u0: r2(u0), u1: r2(u0 + uw), v0: setback, v1: setback + depth };
    const id = `rh-${blockId}-${side}${houses.length}`;
    const h = baseHouse(id, 'reihenhaus', blockId, side, f, lot, body, rnd);
    h.row = rowId;
    h.roofColor = roofColor;
    h.ridge = ridge;
    h.wall = (k * 3 + Math.floor(rnd() * 2)) % 8;
    h.endL = k === 0;
    h.endR = k === count - 1;
    const mirror = k % 2 === 1;
    h.doorU = r2(mirror ? u0 + uw - 1.3 : u0 + 1.3);
    h.backDoorU = r2(u0 + uw / 2);
    h.terrace = { u0: r2(u0 + 0.4), u1: r2(u0 + uw - 0.4), v0: body.v1, v1: body.v1 + 3 };
    if (rnd() < 0.35) h.shed = { u0: r2(u0 + 0.6), u1: r2(u0 + 2.8), v0: LOT_D - 3.6, v1: LOT_D - 1.4 };
    h.front = 'hecke';
    const binU = mirror ? u0 + 1.2 : u0 + uw - 1.2;
    h.bins = [0, 1].map((c) => ({ u: r2(binU + (mirror ? 0.7 : -0.7) * c), v: 1.6, color: c }));
    h.mailbox = { u: r2(h.doorU + (mirror ? -0.9 : 0.9)), v: 0.6 };
    const unit: ResUnit = { id: `${id}-1`, house: id, label: 'Haus', floor: 0, name: nextName(rnd), seed: Math.floor(rnd() * 1e9) };
    h.units.push(unit);
    const winU = mirror ? u0 + 2.2 : u0 + uw - 2.2;
    addWindow(h, unit, 'kueche', 0, r2(winU), body.v0, 1, 1.4);
    addWindow(h, unit, 'bad', 1, r2(h.doorU), body.v0, 1, 0.8, 0.9);
    addWindow(h, unit, 'schlafen', 1, r2(winU), body.v0, 1, 1.4);
    addWindow(h, unit, 'wohnen', 0, r2(u0 + uw / 2 + (mirror ? -1.6 : 1.6)), body.v1, -1, 1.8, 1.5);
    addWindow(h, unit, 'buero', 1, r2(u0 + 1.7), body.v1, -1);
    addWindow(h, unit, 'schlafen', 1, r2(u0 + uw - 1.7), body.v1, -1);
    if (h.endL) addWindow(h, unit, 'flur', 1, body.u0, r2(setback + depth / 2), -1, 0.9, 1.1, true);
    if (h.endR) addWindow(h, unit, 'flur', 1, body.u1, r2(setback + depth / 2), 1, 0.9, 1.1, true);
    finishDoors(h);
    houses.push(h);
    // Front: Hecke mit Lücke für den Weg; Seiten bis vorn (schmale Gärten), Rückseite mit Tor
    enclose(h, [[h.doorU - 0.6, h.doorU + 0.6]], { left: k === 0 ? true : true, right: k === count - 1 });
    paths.push(boxToRect(f, { u0: h.doorU - 0.55, u1: h.doorU + 0.55, v0: 0, v1: setback }));
  }
  // Stellplätze neben der Zeile (4 Plätze quer zur Straße)
  const pu0 = total / 2 + 1;
  const park: Box2 = { u0: r2(pu0), u1: r2(pu0 + 10.4), v0: 0, v1: 6 };
  const pf = houses[houses.length - 1];
  pf.parking = park;
  for (let k = 0; k < 4; k++) {
    if (rnd() < 0.3) continue;
    const p = toWorld(f, pu0 + 1.3 + k * 2.6, 3.2);
    cars.push({ x: p.x, z: p.z, rotY: f.rotY + (rnd() < 0.75 ? Math.PI : 0), alongX: side === 'n' || side === 's' ? false : true });
  }
  trees.push(toTree(toWorld(f, pu0 + 5.2, 7.6), 0.6));
  return total + 11.4;
}
const toTree = (p: { x: number; z: number }, s: number) => ({ x: p.x, z: p.z, s });

// ---------------------------------------------------------------- Mehrfamilienhaus
function mfh(block: Rect, blockId: string, side: Side, along: number, lotW: number, rnd: () => number): void {
  const f = frameAt(block, side, along);
  const bw = 22;
  const bd = 12;
  const setback = 7;
  const lot: Box2 = { u0: -lotW / 2, u1: lotW / 2, v0: 0, v1: LOT_D };
  const parkRight = rnd() < 0.5;
  const bu0 = parkRight ? lot.u0 + 2 : lot.u1 - 2 - bw;
  const body: Box2 = { u0: r2(bu0), u1: r2(bu0 + bw), v0: setback, v1: setback + bd };
  const id = `rh-${blockId}-${side}${houses.length}`;
  const h = baseHouse(id, 'mfh', blockId, side, f, lot, body, rnd);
  h.doorU = r2((body.u0 + body.u1) / 2);
  h.backDoorU = h.doorU;
  h.terrace = { u0: r2(body.u0 + 1), u1: r2(body.u1 - 1), v0: body.v1, v1: body.v1 + 2.5 };
  h.front = rnd() < 0.5 ? 'hecke' : 'mauer';
  const pu0 = parkRight ? body.u1 + 1.2 : lot.u0 + 0.8;
  const pu1 = parkRight ? lot.u1 - 0.8 : body.u0 - 1.2;
  h.parking = { u0: r2(pu0), u1: r2(pu1), v0: 0, v1: 17 };
  // Müllplatz neben dem Eingang (4 große Tonnen)
  h.bins = [0, 1, 2, 3].map((k) => ({ u: r2(body.u0 + 1.2 + k * 0.85), v: r2(setback - 1.4), color: k % 3 }));
  h.mailbox = { u: r2(h.doorU + 1.6), v: r2(setback - 0.4) };
  // Einheiten: je Geschoss links und rechts
  const fl = ['EG', '1. OG', '2. OG', '3. OG'];
  for (let fi = 0; fi < h.floors; fi++) {
    for (const half of ['links', 'rechts'] as const) {
      const unit: ResUnit = { id: `${id}-${fi}${half[0]}`, house: id, label: `${fl[fi]} ${half}`, floor: fi, name: nextName(rnd), seed: Math.floor(rnd() * 1e9) };
      h.units.push(unit);
      const s = half === 'links' ? -1 : 1;
      const mid = h.doorU;
      // vorn: Küche, Bad, Flur; hinten: Wohnen (groß), Schlafen, Kind/Büro
      addWindow(h, unit, 'kueche', fi, r2(mid + s * 8.6), body.v0, 1, 1.3);
      addWindow(h, unit, 'bad', fi, r2(mid + s * 5.8), body.v0, 1, 0.8, 0.9);
      addWindow(h, unit, 'flur', fi, r2(mid + s * 3.4), body.v0, 1, 0.9, 1.2);
      addWindow(h, unit, 'wohnen', fi, r2(mid + s * 2.6), body.v1, -1, 1.8, 1.6);
      addWindow(h, unit, 'schlafen', fi, r2(mid + s * 6.2), body.v1, -1, 1.3);
      addWindow(h, unit, 'buero', fi, r2(mid + s * 9.0), body.v1, -1, 1.1);
      addWindow(h, unit, 'schlafen', fi, s < 0 ? body.u0 : body.u1, r2(setback + bd / 2), s as 1 | -1, 1.1, 1.3, true);
    }
    // Treppenhaus (Mitte vorn, zwischen den Geschossen)
    addWindow(h, null, 'treppe', fi, h.doorU, body.v0, 1, 0.9, 1.6);
  }
  finishDoors(h);
  houses.push(h);
  enclose(h, [[pu0 - 0.2, pu1 + 0.2], [h.doorU - 1.1, h.doorU + 1.1]], { gateU: h.doorU });
  paths.push(boxToRect(f, { u0: h.doorU - 1, u1: h.doorU + 1, v0: 0, v1: body.v0 }));
  // Parkplatz: Stellplätze quer (2,6 m) bei v 5,5–10,5
  const n = Math.floor((pu1 - pu0) / 2.6);
  for (let k = 0; k < n; k++) {
    if (rnd() < 0.35) continue;
    const p = toWorld(f, pu0 + 1.3 + k * 2.6, 8);
    cars.push({ x: p.x, z: p.z, rotY: f.rotY + (rnd() < 0.7 ? Math.PI : 0), alongX: side === 'e' || side === 'w' });
  }
  for (let k = 0; k < 3; k++) trees.push(toTree(toWorld(f, r2(body.u0 + 3 + k * 8), LOT_D - 5), r2(0.8 + rnd() * 0.3)));
}

// ---------------------------------------------------------------- Blöcke
const SIEDLUNG = BLOCKS.filter((b) => b.district === 'siedlung');

for (const [bi, block] of SIEDLUNG.entries()) {
  const r = block.rect;
  const rnd = mulberry(8800 + bi * 131);
  const W = r.maxX - r.minX;
  const D = r.maxZ - r.minZ;
  const kind: 'efh' | 'reihe' | 'mfh' = bi === 0 ? 'efh' : bi === 1 ? 'reihe' : 'mfh';
  const midX = (r.minX + r.maxX) / 2;
  // Fußweg vom Südrand in den Grünhof (3 m breit, Mitte)
  const walkHalf = 1.6;
  paths.push({ minX: midX - 1.2, maxX: midX + 1.2, minZ: r.minZ, maxZ: r.minZ + LOT_D + 0.5 });
  const sideSpan = (side: Side): [number, number][] => {
    // Bereiche entlang der Seite (Weltkoordinate along), Ecken frei für die Grundstücke der Querseiten
    if (side === 'n') return [[r.minX + 0.5, r.maxX - 0.5]];
    if (side === 's') return [[r.minX + 0.5, midX - walkHalf], [midX + walkHalf, r.maxX - 0.5]];
    return [[r.minZ + LOT_D + 0.5, r.maxZ - LOT_D - 0.5]];
  };
  for (const side of ['s', 'n', 'w', 'e'] as Side[]) {
    for (const [a0, a1] of sideSpan(side)) {
      const len = a1 - a0;
      // Lage entlang der Straße: Weltkoordinate → „along“ des Rahmens (Mitte des Grundstücks)
      if (kind === 'efh' || side === 'e' || side === 'w') {
        if (kind === 'mfh' && (side === 'e' || side === 'w')) {
          mfh(r, block.id, side, (a0 + a1) / 2, len, rnd);
          continue;
        }
        const n = Math.max(1, Math.floor(len / 16.5));
        const w = len / n;
        for (let k = 0; k < n; k++) efh(r, block.id, side, a0 + w * (k + 0.5), w, rnd);
      } else if (kind === 'reihe') {
        // Zeile mit 4–5 Häusern + Stellplätzen, zentriert im Bereich
        const count = len > 45 ? 5 : 4;
        const total = count * 6.3 + 11.4;
        const reps = Math.max(1, Math.floor(len / (total + 2)));
        const pitch = len / reps;
        // Gruppe (Zeile + Stellplätze) reicht lokal von −total/2 bis total/2 + 11,4 → Mitte bei u = +5,7.
        // u zeigt an der Nord-/Westseite in positive, an der Süd-/Ostseite in negative Weltrichtung.
        const sign = side === 'n' ? 1 : -1;
        for (let k = 0; k < reps; k++) reihe(r, block.id, side, a0 + pitch * (k + 0.5) - 5.7 * sign, count, rnd);
      } else {
        const n = Math.max(1, Math.floor(len / 40));
        const w = len / n;
        for (let k = 0; k < n; k++) mfh(r, block.id, side, a0 + w * (k + 0.5), w, rnd);
      }
    }
  }
  // Grünhof mit Rundweg, Bänken, Bäumen und Spielplatz
  const court: Rect = { minX: r.minX + LOT_D, maxX: r.maxX - LOT_D, minZ: r.minZ + LOT_D, maxZ: r.maxZ - LOT_D };
  greens.push(court);
  const pw = 1.4;
  paths.push(
    { minX: court.minX + 1, maxX: court.maxX - 1, minZ: court.minZ + 1, maxZ: court.minZ + 1 + pw },
    { minX: court.minX + 1, maxX: court.maxX - 1, minZ: court.maxZ - 1 - pw, maxZ: court.maxZ - 1 },
    { minX: court.minX + 1, maxX: court.minX + 1 + pw, minZ: court.minZ + 1, maxZ: court.maxZ - 1 },
    { minX: court.maxX - 1 - pw, maxX: court.maxX - 1, minZ: court.minZ + 1, maxZ: court.maxZ - 1 },
  );
  const cx = (court.minX + court.maxX) / 2;
  const cz = (court.minZ + court.maxZ) / 2;
  playgrounds.push({ minX: cx - 4, maxX: cx + 4, minZ: cz - 3, maxZ: cz + 3 });
  benches.push({ x: cx - 6, z: cz, rotY: Math.PI / 2 }, { x: cx + 6, z: cz, rotY: -Math.PI / 2 });
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) trees.push({ x: r2(cx + dx * (court.maxX - court.minX) * 0.3), z: r2(cz + dz * (court.maxZ - court.minZ) * 0.3), s: r2(0.9 + rnd() * 0.3) });
  void W;
  void D;
}

// ------------------------------------------------------------------ Grundrisse (Erweiterung W4)
/** Welt → lokal (Umkehrung von toWorld) */
export function toLocal(f: Frame, x: number, z: number): { u: number; v: number } {
  const dx = x - f.cx;
  const dz = z - f.cz;
  return { u: r2(dx * f.ax + dz * f.az), v: r2(dx * f.ix + dz * f.iz) };
}
const inBox = (b: Box2, u: number, v: number, pad = 0.01) => u >= b.u0 - pad && u <= b.u1 + pad && v >= b.v0 - pad && v <= b.v1 + pad;

function planHouse(h: ResHouse): void {
  const B = h.body;
  const W = r2(B.u1 - B.u0);
  const D = r2(B.v1 - B.v0);
  const y = (f: number) => r2(h.plinth + 0.05 + f * h.floorH);
  const ch = r2(h.floorH - 0.28);
  const leftDoor = h.doorU < (B.u0 + B.u1) / 2;
  // Abschnitt ab der Türseite: a…b Meter von der Hauswand auf der Seite der Haustür
  const seg = (a: number, b: number, v0: number, v1: number): Box2 =>
    leftDoor ? { u0: r2(B.u0 + a), u1: r2(B.u0 + b), v0: r2(v0), v1: r2(v1) } : { u0: r2(B.u1 - b), u1: r2(B.u1 - a), v0: r2(v0), v1: r2(v1) };
  const add = (unit: string | null, kind: ResRoom, label: string, floor: number, box: Box2) =>
    h.rooms.push({ id: `${h.id}-r${h.rooms.length}`, house: h.id, unit, kind, label, floor, box, y0: y(floor), h: ch });
  if (h.type === 'efh') {
    const u = h.units[0].id;
    const vm = r2(B.v0 + D * 0.42);
    add(u, 'flur', 'Flur', 0, seg(0, 2.8, B.v0, vm));
    add(u, 'abstell', 'Abstellraum', 0, seg(2.8, 4.4, B.v0, vm));
    add(u, 'kueche', 'Küche', 0, seg(4.4, W, B.v0, vm));
    add(u, 'wohnen', 'Wohnzimmer', 0, { u0: B.u0, u1: B.u1, v0: vm, v1: B.v1 });
    add(u, 'flur', 'Flur', 1, seg(0, 2.8, B.v0, vm));
    add(u, 'bad', 'Badezimmer', 1, seg(2.8, 5.4, B.v0, vm));
    add(u, 'buero', 'Arbeitszimmer', 1, seg(5.4, W, B.v0, vm));
    add(u, 'schlafen', 'Schlafzimmer', 1, seg(0, r2(W * 0.55), vm, B.v1));
    add(u, 'schlafen', 'Kinderzimmer', 1, seg(r2(W * 0.55), W, vm, B.v1));
    h.stairs.push({ box: seg(0.15, 1.15, B.v0 + 0.5, vm - 0.15), floor: 0 });
  } else if (h.type === 'reihenhaus') {
    const u = h.units[0].id;
    const vm = r2(B.v0 + 4.3);
    add(u, 'flur', 'Flur', 0, seg(0, 2.3, B.v0, vm));
    add(u, 'kueche', 'Küche', 0, seg(2.3, W, B.v0, vm));
    add(u, 'wohnen', 'Wohnzimmer', 0, { u0: B.u0, u1: B.u1, v0: vm, v1: B.v1 });
    add(u, 'flur', 'Flur', 1, seg(0, 2.3, B.v0, vm));
    add(u, 'bad', 'Badezimmer', 1, seg(2.3, 4.6, B.v0, vm));
    add(u, 'buero', 'Arbeitszimmer', 1, seg(4.6, W, B.v0, vm));
    add(u, 'schlafen', 'Schlafzimmer', 1, seg(0, 3.6, vm, B.v1));
    add(u, 'schlafen', 'Kinderzimmer', 1, seg(3.6, W, vm, B.v1));
    h.stairs.push({ box: seg(0.1, 1.05, B.v0 + 0.4, vm - 0.15), floor: 0 });
  } else {
    const mid = h.doorU;
    const vf = r2(B.v0 + 4.8);
    for (let f = 0; f < h.floors; f++) {
      add(null, 'treppe', 'Treppenhaus', f, { u0: r2(mid - 1.6), u1: r2(mid + 1.6), v0: B.v0, v1: B.v1 });
      if (f + 1 < h.floors) h.stairs.push({ box: { u0: r2(mid - 1.4), u1: r2(mid - 0.4), v0: r2(B.v0 + 1.4), v1: r2(B.v0 + 5.4) }, floor: f });
      for (const sgn of [-1, 1]) {
        const unit = h.units[f * 2 + (sgn < 0 ? 0 : 1)].id;
        const ui = mid + sgn * 1.6;
        const span = r2(Math.abs((sgn < 0 ? B.u0 : B.u1) - ui));
        const sub = (a: number, b: number, v0: number, v1: number): Box2 => (sgn < 0 ? { u0: r2(ui - b), u1: r2(ui - a), v0, v1 } : { u0: r2(ui + a), u1: r2(ui + b), v0, v1 });
        add(unit, 'flur', 'Flur', f, sub(0, 2.4, B.v0, vf));
        add(unit, 'abstell', 'Abstellraum', f, sub(2.4, 3.6, B.v0, vf));
        add(unit, 'bad', 'Badezimmer', f, sub(3.6, 6.0, B.v0, vf));
        add(unit, 'kueche', 'Küche', f, sub(6.0, span, B.v0, vf));
        add(unit, 'wohnen', 'Wohnzimmer', f, sub(0, 4.4, vf, B.v1));
        add(unit, 'schlafen', 'Schlafzimmer', f, sub(4.4, 7.0, vf, B.v1));
        add(unit, 'buero', 'Arbeitszimmer', f, sub(7.0, span, vf, B.v1));
      }
    }
  }
  // Innentüren: aufspannender Baum je Geschoss ab Treppenhaus bzw. Flur (Treppenhaus verbindet nur mit Fluren)
  const floors = [...new Set(h.rooms.map((r) => r.floor))];
  for (const f of floors) {
    const list = h.rooms.filter((r) => r.floor === f);
    const shared = (a: ResRoomDef, b: ResRoomDef): InnerDoor | null => {
      const A = a.box;
      const Bx = b.box;
      for (const [x, ok] of [[A.u1, Math.abs(A.u1 - Bx.u0) < 0.02], [A.u0, Math.abs(A.u0 - Bx.u1) < 0.02]] as [number, boolean][]) {
        if (!ok) continue;
        const lo = Math.max(A.v0, Bx.v0);
        const hi = Math.min(A.v1, Bx.v1);
        if (hi - lo >= 1.1) return { floor: f, a: a.id, b: b.id, along: 'v', at: x, c: r2(lo + Math.min(0.75, (hi - lo) / 2)), w: 0.9 };
      }
      for (const [z, ok] of [[A.v1, Math.abs(A.v1 - Bx.v0) < 0.02], [A.v0, Math.abs(A.v0 - Bx.v1) < 0.02]] as [number, boolean][]) {
        if (!ok) continue;
        const lo = Math.max(A.u0, Bx.u0);
        const hi = Math.min(A.u1, Bx.u1);
        if (hi - lo >= 1.1) return { floor: f, a: a.id, b: b.id, along: 'u', at: z, c: r2((lo + hi) / 2), w: 0.9 };
      }
      return null;
    };
    const allowed = (a: ResRoomDef, b: ResRoomDef) => (a.unit === b.unit ? true : (a.kind === 'treppe' && b.kind === 'flur') || (b.kind === 'treppe' && a.kind === 'flur'));
    const start = list.find((r) => r.kind === 'treppe') ?? list.find((r) => r.kind === 'flur')!;
    const seen = new Set([start.id]);
    // zuerst alle Flure über das Treppenhaus/den Flur anbinden, dann die Zimmer vom Flur aus, danach den Rest
    for (const pass of [0, 1, 2]) {
      let grew = true;
      while (grew) {
        grew = false;
        for (const cur of list) {
          if (!seen.has(cur.id)) continue;
          if (pass === 1 && cur.kind !== 'flur') continue;
          for (const r of list) {
            if (seen.has(r.id) || !allowed(cur, r)) continue;
            if (pass === 0 && r.kind !== 'flur') continue;
            const d = shared(cur, r);
            if (!d) continue;
            seen.add(r.id);
            h.innerDoors.push(d);
            grew = true;
          }
        }
      }
    }
  }
  // Fenster dem Raum zuordnen, in dem sie liegen (35 cm hinter der Scheibe)
  for (const w of h.windows) {
    const p = toLocal(h.frame, w.x - w.nx * 0.35, w.z - w.nz * 0.35);
    const r = h.rooms.find((x) => x.floor === w.floor && inBox(x.box, p.u, p.v));
    if (!r) continue;
    w.room = r.kind;
    w.unit = r.unit;
  }
}
for (const h of houses) planHouse(h);

export const RES_HOUSES: ResHouse[] = houses;

export const RES_UNITS: ResUnit[] = houses.flatMap((h) => h.units);
export const RES_WINDOWS: ResWindow[] = houses.flatMap((h) => h.windows);
export const RES_FENCES: Fence[] = fences;
export const RES_CARS: ResCar[] = cars;
export const RES_TREES: { x: number; z: number; s: number }[] = trees;
export const RES_PATHS: Rect[] = paths;
export const RES_GREENS: Rect[] = greens;
export const RES_BENCHES = benches;
export const RES_PLAYGROUNDS: Rect[] = playgrounds;
export const RES_BLOCKS: Rect[] = SIEDLUNG.map((b) => b.rect);
export const RES_HOUSE_BY_ID = new Map(RES_HOUSES.map((h) => [h.id, h]));
export const RES_ROOMS: ResRoomDef[] = RES_HOUSES.flatMap((h) => h.rooms);

/** Zufahrt der Siedlung im Straßennetz (Mitte „Am Rosenhang“, für GPS) */
export const SIEDLUNG_ACCESS: RoadPoint = roadPointAt(SIEDLUNG_STREET, (RES_BLOCKS[0].minX + RES_BLOCKS.at(-1)!.maxX) / 2);

/** Kollisionsrechtecke: Häuser, Garagen, Gartenhäuser, Zäune/Hecken (Dicke 0,2–0,6 m) */
export function residentialColliders(): { rect: Rect; tag: string }[] {
  const out: { rect: Rect; tag: string }[] = [];
  for (const h of RES_HOUSES) {
    out.push({ rect: h.rect, tag: 'house' });
    if (h.garage) out.push({ rect: boxToRect(h.frame, h.garage), tag: 'garage' });
    if (h.shed) out.push({ rect: boxToRect(h.frame, h.shed), tag: 'shed' });
    for (const b of h.bins) {
      const p = toWorld(h.frame, b.u, b.v);
      const s = h.type === 'mfh' ? 0.45 : 0.32;
      out.push({ rect: { minX: p.x - s, maxX: p.x + s, minZ: p.z - s, maxZ: p.z + s }, tag: 'bin' });
    }
  }
  for (const f of RES_FENCES) {
    const t = f.kind === 'hecke' ? 0.3 : f.kind === 'mauer' ? 0.15 : 0.06;
    out.push({ rect: { minX: Math.min(f.x0, f.x1) - t, maxX: Math.max(f.x0, f.x1) + t, minZ: Math.min(f.z0, f.z1) - t, maxZ: Math.max(f.z0, f.z1) + t }, tag: 'fence' });
  }
  for (const b of RES_BENCHES) out.push({ rect: { minX: b.x - 0.4, maxX: b.x + 0.4, minZ: b.z - 0.9, maxZ: b.z + 0.9 }, tag: 'bench' });
  for (const t of RES_TREES) out.push({ rect: { minX: t.x - 0.25 * t.s, maxX: t.x + 0.25 * t.s, minZ: t.z - 0.25 * t.s, maxZ: t.z + 0.25 * t.s }, tag: 'tree' });
  return out;
}

/** Zufahrten und Wege, die von der Straße aus frei bleiben müssen (keine Straßenmöbel davor) */
export function residentialAccessPoints(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const h of RES_HOUSES) {
    out.push(toWorld(h.frame, h.doorU, 0));
    if (h.drive) out.push(toWorld(h.frame, (h.drive.u0 + h.drive.u1) / 2, 0));
    if (h.parking) out.push(toWorld(h.frame, (h.parking.u0 + h.parking.u1) / 2, 0));
  }
  for (const r of RES_BLOCKS) out.push({ x: (r.minX + r.maxX) / 2, z: r.minZ });
  return out;
}
