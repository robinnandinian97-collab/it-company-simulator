import { SITES, type SiteTemplate } from '@/data/fleet';
import { CUSTOMERS } from '@/data/customers';
import { COMPANY_GROUNDS, FOOTPRINT } from '@/data/building';

/**
 * STADT ALS DATEN (Godot-Migration, Phase 4): Straßennetz (Graph für Verkehr und GPS), Viertel, Gebäude, Bäume,
 * Laternen, Straßenschilder und die Grundstücke der Kunden. Alles wird deterministisch erzeugt (fester Seed) –
 * Godot, Kern und Tests sehen dieselbe Stadt. Export: `npm run world:export` → shared/data/world.json.
 *
 * Maßstab: Die Stadt ist verkleinert. Die Fahrstrecke im Straßennetz entspricht ≈ 40 m je Kilometer der bisherigen
 * Entfernungsangaben (SITES[].km), damit Fahrten wenige Minuten dauern.
 */

export const ROAD_WIDTH = 8; // zwei Fahrstreifen à 4 m
export const SIDEWALK = 3;
export const METERS_PER_KM = 40;

/** Straßenachsen: Nord-Süd-Straßen (feste X) und Ost-West-Straßen (feste Z) */
export const STREETS_X: { x: number; name: string }[] = [
  { x: -70, name: 'Westallee' },
  { x: 70, name: 'Hafenstraße' },
  { x: 190, name: 'Kirchweg' },
  { x: 310, name: 'Marktstraße' },
  { x: 430, name: 'Bahnhofstraße' },
  { x: 550, name: 'Ostallee' },
];
export const STREETS_Z: { z: number; name: string }[] = [
  { z: -260, name: 'Südring' },
  { z: -140, name: 'Lindenstraße' },
  { z: -14, name: 'Gewerbestraße' },
  { z: 110, name: 'Nordring' },
  // Erweiterung W3: Wohnsiedlung nördlich des Nordrings
  { z: 234, name: 'Am Rosenhang' },
];

export type District = 'firma' | 'gewerbe' | 'wohnen' | 'geschaeft' | 'park' | 'siedlung';
/** Viertel je Block: Zeilen von Süd nach Nord, Spalten von West nach Ost */
const DISTRICTS: District[][] = [
  ['wohnen', 'geschaeft', 'wohnen', 'geschaeft', 'gewerbe'],
  ['geschaeft', 'geschaeft', 'park', 'geschaeft', 'wohnen'],
  ['firma', 'gewerbe', 'wohnen', 'wohnen', 'park'],
  // Wohnsiedlung (Lageplan in data/residential.ts – keine Zufallsbebauung)
  ['park', 'siedlung', 'siedlung', 'siedlung', 'wohnen'],
];

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export interface RoadNode {
  id: string;
  x: number;
  z: number;
}
export interface RoadEdge {
  id: string;
  a: string;
  b: string;
  street: string;
  axis: 'x' | 'z';
  length: number;
}
/** Punkt im Straßennetz: Kante + Anteil t (0 = Knoten a, 1 = Knoten b) */
export interface RoadPoint {
  edge: string;
  t: number;
}

export interface Block {
  id: string;
  district: District;
  /** bebaubare Fläche (ohne Straße und Gehweg) */
  rect: Rect;
}

export type BuildingType = 'haus' | 'mehrfamilienhaus' | 'geschaeftshaus' | 'halle' | 'buerohaus' | 'kunde';
export interface CityBuilding {
  id: string;
  type: BuildingType;
  rect: Rect;
  /** Geschosse (Höhe = Geschosse × 3 m; Halle: 1 Geschoss mit 8 m) */
  floors: number;
  height: number;
  /** Satteldach (Wohnhäuser) */
  gable: boolean;
  /** Farbvariante der Fassade (0–7) */
  color: number;
  /** Straßenseite des Gebäudes (Schaufenster, Eingang) */
  front: 'n' | 's' | 'e' | 'w';
}

export interface ParkingSpot {
  x: number;
  z: number;
  /** Ausrichtung des geparkten Fahrzeugs (Einheitsvektor, Fahrzeugfront) */
  dirX: number;
  dirZ: number;
}

export interface CustomerPlot {
  customerId: string;
  name: string;
  label: string;
  template: SiteTemplate;
  street: string;
  number: number;
  rect: Rect;
  building: CityBuilding;
  parking: ParkingSpot[];
  entrance: { x: number; z: number };
  sign: { x: number; z: number; rotY: number };
  /** Zufahrt im Straßennetz (Ziel für GPS) */
  access: RoadPoint;
  km: number;
  /** Fahrstrecke von der Firmenzufahrt (m, kürzester Weg im Straßennetz) – Prüfwert für das GPS in Godot */
  routeMeters: number;
}

// ------------------------------------------------------------------ Zufall (fester Seed)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const round = (v: number) => Math.round(v * 100) / 100;
const overlaps = (a: Rect, b: Rect, pad = 0) => a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;
const inside = (a: Rect, b: Rect) => a.minX >= b.minX && a.maxX <= b.maxX && a.minZ >= b.minZ && a.maxZ <= b.maxZ;

// ------------------------------------------------------------------ Straßennetz
const nodeId = (i: number, j: number) => `n${i}_${j}`;
export const ROAD_NODES: RoadNode[] = [];
export const ROAD_EDGES: RoadEdge[] = [];
STREETS_X.forEach((sx, i) => STREETS_Z.forEach((sz, j) => ROAD_NODES.push({ id: nodeId(i, j), x: sx.x, z: sz.z })));
STREETS_Z.forEach((sz, j) => {
  for (let i = 0; i + 1 < STREETS_X.length; i++) {
    ROAD_EDGES.push({ id: `e_z${j}_${i}`, a: nodeId(i, j), b: nodeId(i + 1, j), street: sz.name, axis: 'x', length: STREETS_X[i + 1].x - STREETS_X[i].x });
  }
});
STREETS_X.forEach((sx, i) => {
  for (let j = 0; j + 1 < STREETS_Z.length; j++) {
    ROAD_EDGES.push({ id: `e_x${i}_${j}`, a: nodeId(i, j), b: nodeId(i, j + 1), street: sx.name, axis: 'z', length: STREETS_Z[j + 1].z - STREETS_Z[j].z });
  }
});
const nodeById = new Map(ROAD_NODES.map((n) => [n.id, n]));
const edgeById = new Map(ROAD_EDGES.map((e) => [e.id, e]));

/** Punkt im Netz an der Straße mit fester Koordinate (z. B. Gewerbestraße bei x = 15) */
export function roadPointAt(street: string, along: number): RoadPoint {
  for (const e of ROAD_EDGES) {
    if (e.street !== street) continue;
    const a = nodeById.get(e.a)!;
    const b = nodeById.get(e.b)!;
    const [p0, p1] = e.axis === 'x' ? [a.x, b.x] : [a.z, b.z];
    if (along >= p0 && along <= p1) return { edge: e.id, t: Math.round(((along - p0) / (p1 - p0)) * 1000) / 1000 };
  }
  throw new Error(`Kein Straßenabschnitt ${street} bei ${along}`);
}

/** Weltposition eines Netzpunkts (Straßenmitte) */
export function roadPointPos(p: RoadPoint): { x: number; z: number } {
  const e = edgeById.get(p.edge)!;
  const a = nodeById.get(e.a)!;
  const b = nodeById.get(e.b)!;
  return { x: a.x + (b.x - a.x) * p.t, z: a.z + (b.z - a.z) * p.t };
}

/** Kürzeste Strecke (m) zwischen zwei Netzpunkten (Dijkstra über die Knoten) */
export function routeLength(from: RoadPoint, to: RoadPoint): number {
  const ef = edgeById.get(from.edge)!;
  const et = edgeById.get(to.edge)!;
  if (ef.id === et.id) return Math.abs(from.t - to.t) * ef.length;
  const dist = new Map<string, number>();
  dist.set(ef.a, from.t * ef.length);
  dist.set(ef.b, (1 - from.t) * ef.length);
  const done = new Set<string>();
  for (;;) {
    let cur: string | null = null;
    for (const [n, d] of dist) if (!done.has(n) && (cur === null || d < dist.get(cur)!)) cur = n;
    if (cur === null) break;
    done.add(cur);
    for (const e of ROAD_EDGES) {
      const other = e.a === cur ? e.b : e.b === cur ? e.a : null;
      if (!other) continue;
      const nd = dist.get(cur)! + e.length;
      if (nd < (dist.get(other) ?? Infinity)) dist.set(other, nd);
    }
  }
  return Math.min((dist.get(et.a) ?? Infinity) + to.t * et.length, (dist.get(et.b) ?? Infinity) + (1 - to.t) * et.length);
}

/**
 * Route (GPS, Phase 7): kürzester Weg zwischen zwei Netzpunkten als Knotenfolge und Polylinie (Straßenmitte).
 * Gleiche Länge wie routeLength(); Godot rechnet dasselbe mit AStar3D nach.
 */
export function routePath(from: RoadPoint, to: RoadPoint): { nodes: string[]; points: { x: number; z: number }[]; length: number } {
  const ef = edgeById.get(from.edge)!;
  const et = edgeById.get(to.edge)!;
  const start = roadPointPos(from);
  const end = roadPointPos(to);
  if (ef.id === et.id) return { nodes: [], points: [start, end], length: Math.abs(from.t - to.t) * ef.length };
  const dist = new Map<string, number>([
    [ef.a, from.t * ef.length],
    [ef.b, (1 - from.t) * ef.length],
  ]);
  const prev = new Map<string, string | null>([
    [ef.a, null],
    [ef.b, null],
  ]);
  const done = new Set<string>();
  for (;;) {
    let cur: string | null = null;
    for (const [n, d] of dist) if (!done.has(n) && (cur === null || d < dist.get(cur)!)) cur = n;
    if (cur === null) break;
    done.add(cur);
    for (const e of ROAD_EDGES) {
      const other = e.a === cur ? e.b : e.b === cur ? e.a : null;
      if (!other) continue;
      const nd = dist.get(cur)! + e.length;
      if (nd < (dist.get(other) ?? Infinity)) {
        dist.set(other, nd);
        prev.set(other, cur);
      }
    }
  }
  const viaA = (dist.get(et.a) ?? Infinity) + to.t * et.length;
  const viaB = (dist.get(et.b) ?? Infinity) + (1 - to.t) * et.length;
  let n: string | null | undefined = viaA <= viaB ? et.a : et.b;
  const nodes: string[] = [];
  while (n) {
    nodes.unshift(n);
    n = prev.get(n);
  }
  const points = [start, ...nodes.map((id) => ({ x: nodeById.get(id)!.x, z: nodeById.get(id)!.z })), end];
  return { nodes, points, length: Math.min(viaA, viaB) };
}

// ------------------------------------------------------------------ Blöcke
const EDGE_OFFSET = ROAD_WIDTH / 2 + SIDEWALK; // Straßenmitte → Grundstücksgrenze
export const BLOCKS: Block[] = [];
for (let j = 0; j + 1 < STREETS_Z.length; j++) {
  for (let i = 0; i + 1 < STREETS_X.length; i++) {
    BLOCKS.push({
      id: `b${i}_${j}`,
      district: DISTRICTS[j][i],
      rect: { minX: STREETS_X[i].x + EDGE_OFFSET, maxX: STREETS_X[i + 1].x - EDGE_OFFSET, minZ: STREETS_Z[j].z + EDGE_OFFSET, maxZ: STREETS_Z[j + 1].z - EDGE_OFFSET },
    });
  }
}
const blockById = new Map(BLOCKS.map((b) => [b.id, b]));

/** Firma: Zufahrt an der Gewerbestraße (Mitte der Parkplatzeinfahrt) */
export const COMPANY_ACCESS: RoadPoint = roadPointAt('Gewerbestraße', (COMPANY_GROUNDS.driveway.minX + COMPANY_GROUNDS.driveway.maxX) / 2);
/** Firmengelände im Block (Gebäude, Vorplatz, Parkplatz, Einfahrt, Freifläche) */
/** Zufahrt eines Orts im Straßennetz: 'office' = Firma, sonst Kunden-ID */
export function accessOf(place: string): RoadPoint | null {
  if (place === 'office') return COMPANY_ACCESS;
  return CUSTOMER_PLOTS_BY_ID().get(place)?.access ?? null;
}
// (Plots werden weiter unten erzeugt – Zugriff erst zur Laufzeit)
const CUSTOMER_PLOTS_BY_ID = () => new Map(CUSTOMER_PLOTS.map((p) => [p.customerId, p]));
export const COMPANY_AREA: Rect = { minX: FOOTPRINT.minX - 4, maxX: FOOTPRINT.maxX + 4, minZ: blockById.get('b0_2')!.rect.minZ, maxZ: FOOTPRINT.maxZ + 18 };

// ------------------------------------------------------------------ Kundengrundstücke
const PLOT_SIZE: Record<SiteTemplate, { w: number; d: number; floors: number }> = {
  buero: { w: 26, d: 30, floors: 3 },
  laden: { w: 22, d: 26, floors: 2 },
  lager: { w: 50, d: 60, floors: 1 },
  firmensitz: { w: 50, d: 50, floors: 4 },
};
/** Lage je Kunde: Block, Straßenseite des Grundstücks und Position entlang der Straße */
const PLOT_PLACEMENT: Record<string, { block: string; side: 'n' | 's' | 'e' | 'w'; along: number; number: number }> = {
  'baeckerei-schmitz': { block: 'b1_1', side: 'n', along: 160, number: 12 },
  'steuer-wagner': { block: 'b0_1', side: 'w', along: -118, number: 41 },
  'kanzlei-becker': { block: 'b2_2', side: 's', along: 250, number: 27 },
  'fahrschule-oezdemir': { block: 'b1_1', side: 'e', along: -118, number: 8 },
  'praxis-yilmaz': { block: 'b3_2', side: 's', along: 330, number: 55 },
  'architekt-lindner': { block: 'b2_0', side: 'n', along: 250, number: 3 },
  'gesundheitszentrum-sued': { block: 'b3_0', side: 'n', along: 345, number: 1 },
  'rhein-logistik': { block: 'b4_0', side: 'n', along: 463, number: 90 },
};

function streetOfSide(block: Block, side: 'n' | 's' | 'e' | 'w'): string {
  const [i, j] = block.id.slice(1).split('_').map(Number);
  if (side === 'n') return STREETS_Z[j + 1].name;
  if (side === 's') return STREETS_Z[j].name;
  if (side === 'e') return STREETS_X[i + 1].name;
  return STREETS_X[i].name;
}

/** Rechteck an einer Blockseite: Breite w entlang der Straße um `along`, Tiefe d ins Blockinnere */
function frontRect(r: Rect, side: 'n' | 's' | 'e' | 'w', along: number, w: number, d: number, setback = 0): Rect {
  if (side === 'n') return { minX: along - w / 2, maxX: along + w / 2, minZ: r.maxZ - setback - d, maxZ: r.maxZ - setback };
  if (side === 's') return { minX: along - w / 2, maxX: along + w / 2, minZ: r.minZ + setback, maxZ: r.minZ + setback + d };
  if (side === 'e') return { minX: r.maxX - setback - d, maxX: r.maxX - setback, minZ: along - w / 2, maxZ: along + w / 2 };
  return { minX: r.minX + setback, maxX: r.minX + setback + d, minZ: along - w / 2, maxZ: along + w / 2 };
}
/** Einheitsvektor von der Straße ins Blockinnere */
const inward = (side: 'n' | 's' | 'e' | 'w') => ({ n: { x: 0, z: -1 }, s: { x: 0, z: 1 }, e: { x: -1, z: 0 }, w: { x: 1, z: 0 } })[side];
const rotFacingStreet = (side: 'n' | 's' | 'e' | 'w') => ({ n: 0, s: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 })[side];

export const CUSTOMER_PLOTS: CustomerPlot[] = Object.entries(PLOT_PLACEMENT).map(([customerId, p]) => {
  const site = SITES[customerId];
  const size = PLOT_SIZE[site.template];
  const block = blockById.get(p.block)!;
  const rect = frontRect(block.rect, p.side, p.along, size.w, size.d);
  const yard = site.template === 'lager' ? 18 : 10; // Stellplätze vor dem Gebäude
  const inner = frontRect(block.rect, p.side, p.along, size.w - 4, size.d - yard - 3, yard);
  const height = site.template === 'lager' ? 9 : size.floors * 3.2;
  const building: CityBuilding = { id: `kunde-${customerId}`, type: 'kunde', rect: inner, floors: size.floors, height, gable: false, color: 0, front: p.side };
  const dir = inward(p.side);
  // Stellplätze: Reihe quer zur Straße im Vorhof, Fahrzeugfront zum Gebäude
  const spots = site.template === 'lager' ? 4 : 3;
  const parking: ParkingSpot[] = [];
  for (let k = 0; k < spots; k++) {
    const off = (k - (spots - 1) / 2) * 3.2;
    const depth = yard / 2;
    const base = p.side === 'n' || p.side === 's' ? { x: p.along + off, z: p.side === 'n' ? rect.maxZ - depth : rect.minZ + depth } : { x: p.side === 'e' ? rect.maxX - depth : rect.minX + depth, z: p.along + off };
    parking.push({ x: round(base.x), z: round(base.z), dirX: dir.x, dirZ: dir.z });
  }
  const entrance = p.side === 'n' ? { x: p.along, z: inner.maxZ } : p.side === 's' ? { x: p.along, z: inner.minZ } : p.side === 'e' ? { x: inner.maxX, z: p.along } : { x: inner.minX, z: p.along };
  const signOff = size.w / 2 - 1.5;
  const sign = p.side === 'n' || p.side === 's' ? { x: p.along - signOff, z: p.side === 'n' ? rect.maxZ - 0.5 : rect.minZ + 0.5 } : { x: p.side === 'e' ? rect.maxX - 0.5 : rect.minX + 0.5, z: p.along - signOff };
  const street = streetOfSide(block, p.side);
  return {
    customerId,
    name: CUSTOMERS.find((c) => c.id === customerId)?.name ?? customerId,
    label: site.label,
    template: site.template,
    street,
    number: p.number,
    rect,
    building,
    parking,
    entrance: { x: round(entrance.x), z: round(entrance.z) },
    sign: { x: round(sign.x), z: round(sign.z), rotY: rotFacingStreet(p.side) },
    access: roadPointAt(street, p.along),
    km: site.km,
    routeMeters: Math.round(routeLength(COMPANY_ACCESS, roadPointAt(street, p.along)) * 10) / 10,
  };
});

// ------------------------------------------------------------------ Bebauung der Viertel
interface LotStyle {
  type: BuildingType;
  w: [number, number];
  d: [number, number];
  setback: number;
  gap: number;
  floors: [number, number];
  gable: boolean;
}
const STYLES: Record<Exclude<District, 'park' | 'siedlung'>, LotStyle[]> = {
  wohnen: [
    { type: 'haus', w: [11, 15], d: [9, 12], setback: 6, gap: 5, floors: [1, 2], gable: true },
    { type: 'mehrfamilienhaus', w: [22, 30], d: [12, 15], setback: 4, gap: 6, floors: [3, 4], gable: false },
  ],
  geschaeft: [
    { type: 'geschaeftshaus', w: [16, 28], d: [14, 18], setback: 1, gap: 2, floors: [3, 6], gable: false },
    { type: 'buerohaus', w: [24, 34], d: [16, 20], setback: 3, gap: 4, floors: [4, 7], gable: false },
  ],
  gewerbe: [
    { type: 'halle', w: [30, 46], d: [24, 34], setback: 10, gap: 8, floors: [1, 1], gable: false },
    { type: 'buerohaus', w: [18, 24], d: [14, 16], setback: 6, gap: 6, floors: [2, 3], gable: false },
  ],
  firma: [{ type: 'halle', w: [26, 36], d: [20, 28], setback: 10, gap: 10, floors: [1, 1], gable: false }],
};

export const CITY_BUILDINGS: CityBuilding[] = [];
export const TREES: { x: number; z: number; s: number }[] = [];
export const PARK_PATHS: Rect[] = [];

const reserved: Rect[] = [COMPANY_AREA, ...CUSTOMER_PLOTS.map((p) => p.rect)];
BLOCKS.forEach((block, bi) => {
  const rnd = mulberry32(4711 + bi * 97);
  const r = block.rect;
  if (block.district === 'park') {
    // Wege über Kreuz, Bäume locker verteilt
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    PARK_PATHS.push({ minX: r.minX, maxX: r.maxX, minZ: cz - 1.5, maxZ: cz + 1.5 }, { minX: cx - 1.5, maxX: cx + 1.5, minZ: r.minZ, maxZ: r.maxZ });
    for (let x = r.minX + 6; x < r.maxX - 4; x += 11) {
      for (let z = r.minZ + 6; z < r.maxZ - 4; z += 11) {
        const tx = x + (rnd() - 0.5) * 6;
        const tz = z + (rnd() - 0.5) * 6;
        if (Math.abs(tx - cx) < 4 || Math.abs(tz - cz) < 4 || rnd() < 0.25) continue;
        TREES.push({ x: round(tx), z: round(tz), s: round(0.8 + rnd() * 0.6) });
      }
    }
    return;
  }
  if (block.district === 'siedlung') return; // eigener Lageplan (data/residential.ts)
  const styles = STYLES[block.district];
  let n = 0;
  for (const side of ['s', 'n', 'w', 'e'] as const) {
    const horizontal = side === 'n' || side === 's';
    const start = horizontal ? r.minX : r.minZ;
    const end = horizontal ? r.maxX : r.maxZ;
    let pos = start + 2;
    while (pos < end - 8) {
      const st = styles[Math.floor(rnd() * styles.length)];
      const w = st.w[0] + rnd() * (st.w[1] - st.w[0]);
      const d = st.d[0] + rnd() * (st.d[1] - st.d[0]);
      if (pos + w > end - 2) break;
      const rect = frontRect(r, side, pos + w / 2, w, d, st.setback);
      pos += w + st.gap;
      const box = { minX: round(rect.minX), maxX: round(rect.maxX), minZ: round(rect.minZ), maxZ: round(rect.maxZ) };
      if (!inside(box, r) || reserved.some((x) => overlaps(box, x, 3)) || CITY_BUILDINGS.some((b) => overlaps(box, b.rect, 2))) continue;
      const floors = st.floors[0] + Math.floor(rnd() * (st.floors[1] - st.floors[0] + 1));
      CITY_BUILDINGS.push({
        id: `${block.id}-${n++}`,
        type: st.type,
        rect: box,
        floors,
        height: st.type === 'halle' ? round(7 + rnd() * 3) : floors * 3,
        gable: st.gable,
        color: Math.floor(rnd() * 8),
        front: side,
      });
      // Vorgärten mit Bäumen in Wohnvierteln
      if (block.district === 'wohnen' && st.type === 'haus' && rnd() < 0.6) {
        const v = inward(side);
        const cx = (box.minX + box.maxX) / 2 + (horizontal ? (rnd() - 0.5) * w * 0.6 : 0);
        const cz = (box.minZ + box.maxZ) / 2 + (horizontal ? 0 : (rnd() - 0.5) * w * 0.6);
        const half = horizontal ? (box.maxZ - box.minZ) / 2 : (box.maxX - box.minX) / 2;
        TREES.push({ x: round(cx - v.x * (half + st.setback / 2)), z: round(cz - v.z * (half + st.setback / 2)), s: round(0.6 + rnd() * 0.4) });
      }
    }
  }
});

// ------------------------------------------------------------------ Straßenausstattung
export interface StreetLight {
  x: number;
  z: number;
  /** Ausleger zeigt zur Straße (Einheitsvektor) */
  dirX: number;
  dirZ: number;
}
export const STREET_LIGHTS: StreetLight[] = [];
export const STREET_SIGNS: { x: number; z: number; names: [string, string] }[] = [];
const CROSS_CLEAR = ROAD_WIDTH / 2 + SIDEWALK + 4; // keine Laternen direkt in der Kreuzung
const drivewayClear = (x: number, z: number) => {
  const d = COMPANY_GROUNDS.driveway;
  return x > d.minX - 2 && x < d.maxX + 2 && z > d.minZ - SIDEWALK - 2 && z < d.maxZ + 2;
};
for (const e of ROAD_EDGES) {
  const a = nodeById.get(e.a)!;
  const b = nodeById.get(e.b)!;
  const curb = ROAD_WIDTH / 2 + 0.6;
  let k = 0;
  for (let s = CROSS_CLEAR; s <= e.length - CROSS_CLEAR; s += 32, k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const x = e.axis === 'x' ? a.x + s : a.x + side * curb;
    const z = e.axis === 'x' ? a.z + side * curb : a.z + s;
    if (drivewayClear(x, z)) continue;
    STREET_LIGHTS.push({ x: round(x), z: round(z), dirX: e.axis === 'x' ? 0 : -side, dirZ: e.axis === 'x' ? -side : 0 });
  }
  void b;
}
for (const n of ROAD_NODES) {
  const [i, j] = n.id.slice(1).split('_').map(Number);
  const c = ROAD_WIDTH / 2 + 1.2;
  STREET_SIGNS.push({ x: n.x + c, z: n.z + c, names: [STREETS_X[i].name, STREETS_Z[j].name] });
}

/** Gesamte Stadtfläche (für Boden und Kamera) */
export const CITY_BOUNDS: Rect = {
  minX: STREETS_X[0].x - 60,
  maxX: STREETS_X.at(-1)!.x + 60,
  minZ: STREETS_Z[0].z - 60,
  maxZ: STREETS_Z.at(-1)!.z + 60,
};

export const CITY = {
  roadWidth: ROAD_WIDTH,
  sidewalk: SIDEWALK,
  metersPerKm: METERS_PER_KM,
  bounds: CITY_BOUNDS,
  streetsX: STREETS_X,
  streetsZ: STREETS_Z,
  nodes: ROAD_NODES,
  edges: ROAD_EDGES,
  blocks: BLOCKS,
  companyAccess: COMPANY_ACCESS,
  companyArea: COMPANY_AREA,
  plots: CUSTOMER_PLOTS,
  buildings: CITY_BUILDINGS,
  trees: TREES,
  parkPaths: PARK_PATHS,
  streetLights: STREET_LIGHTS,
  streetSigns: STREET_SIGNS,
};

// ------------------------------------------------------------------ Gehweghöhe
/** Oberkante der Gehwege (optisch erhöht; Fahrbahn und Blockinneres liegen auf 0) */
export const CURB_HEIGHT = 0.1;
const inRect = (r: Rect, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
/**
 * Bodenhöhe für Fußgänger: auf Gehwegen `CURB_HEIGHT`, sonst 0 – damit Füße nicht im Pflaster versinken.
 * Gleiche Flächen wie der Gehweg-Aufbau in `world/rooms/city.ts` (Ring um jeden Block, äußerer Rand, Einfahrt abgesenkt).
 */
export function pavementHeight(x: number, z: number): number {
  // abgesenkter Bordstein der Firmeneinfahrt
  if (inRect(COMPANY_GROUNDS.driveway, x, z)) return 0;
  for (const b of BLOCKS) {
    const r = b.rect;
    if (x < r.minX - SIDEWALK || x > r.maxX + SIDEWALK || z < r.minZ - SIDEWALK || z > r.maxZ + SIDEWALK) continue;
    return inRect(r, x, z) ? 0 : CURB_HEIGHT;
  }
  const half = ROAD_WIDTH / 2;
  const x0 = STREETS_X[0].x - half;
  const x1 = STREETS_X.at(-1)!.x + half;
  const z0 = STREETS_Z[0].z - half;
  const z1 = STREETS_Z.at(-1)!.z + half;
  const outer = x >= x0 - SIDEWALK && x <= x1 + SIDEWALK && z >= z0 - SIDEWALK && z <= z1 + SIDEWALK;
  return outer && (x < x0 || x > x1 || z < z0 || z > z1) ? CURB_HEIGHT : 0;
}
