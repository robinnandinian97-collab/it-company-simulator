import {
  BLOCKS,
  CITY_BOUNDS,
  CITY_BUILDINGS,
  COMPANY_AREA,
  CUSTOMER_PLOTS,
  ROAD_EDGES,
  ROAD_NODES,
  ROAD_WIDTH,
  SIDEWALK,
  STREET_LIGHTS,
  type Block,
  type CityBuilding,
  type District,
  type Rect,
} from '@/data/city';
import { COMPANY_GROUNDS } from '@/data/building';
import { SIGNALS } from '@/data/traffic';
import { cityColliders } from './outdoor';
import { RES_CARS, residentialAccessPoints } from '@/data/residential';
import { CAR_SPECS, type CarClass } from './cars/carSpecs';

/**
 * STADTAUSSTATTUNG (Grafik-Update „Umwelt“) – rein, ohne Three.js, testbar in Node.
 *
 * Aus den Stadtdaten werden reproduzierbar abgeleitet: Bänke, Mülleimer, Fahrradständer, Briefkästen,
 * Litfaßsäulen, Bushaltestellen, Pflanzkübel, Hydranten und Verkehrszeichen im **Möblierungsstreifen** am Bordstein
 * (4,15–5,3 m von der Straßenachse – Laternen und Ampeln stehen dort bereits), Schachtdeckel und Straßenabläufe,
 * Parkplätze mit geparkten Autos vor Hallen und Wohnhäusern, Vorgartenhecken, Läden mit Schaufenstern und eine
 * Hintergrundbebauung außerhalb der Stadtgrenze.
 *
 * Der Gehbereich der Passanten (5,5–6,7 m von der Achse) bleibt immer frei; alle Kollisionsrechtecke stehen in
 * `pedestrianObstacles()` (Spieler-Kollision und Passanten-Navigation nutzen dieselbe Liste).
 */

export type FurnitureKind = 'bench' | 'bin' | 'bikeRack' | 'mailbox' | 'adColumn' | 'busStop' | 'planter' | 'hydrant' | 'trafficSign';
export type SignKind = 'speed30' | 'speed50' | 'zebra' | 'giveway' | 'noparking' | 'bus';

export interface FurnitureItem {
  kind: FurnitureKind;
  x: number;
  z: number;
  /** Drehung um Y: lokale +Z-Achse zeigt zum Gehweg (weg von der Fahrbahn) */
  rotY: number;
  variant: number;
  sign?: SignKind;
  /** Kollision (achsenparallel) */
  rect: Rect;
}

export interface ParkedCar {
  x: number;
  z: number;
  /** Fahrzeugfront (lokal +Z) → rotY */
  rotY: number;
  color: number;
  /** 0 = Kleinwagen, 1 = Kombi, 2 = SUV */
  /** Fahrzeugklasse (Mega-Update „Autos“) – bestimmt Modell und Kollisionslänge */
  cls: CarClass;
  /** frühere Modellnummer 0–2 (Kleinwagen, Kombi, SUV) */
  model: number;
  rect: Rect;
}

export interface ParkingLot {
  rect: Rect;
  /** Markierungslinien (dünne Rechtecke) */
  lines: Rect[];
}

export interface RoadDetail {
  kind: 'manhole' | 'drain';
  x: number;
  z: number;
  rotY: number;
}

export interface FrontHedge {
  rect: Rect;
  height: number;
}

export interface Shopfront {
  building: string;
  /** Straßenseite des Gebäudes */
  front: 'n' | 's' | 'e' | 'w';
  /** Fassadenabschnitt (entlang der Front, Weltkoordinaten) */
  from: number;
  to: number;
  /** feste Koordinate der Fassade */
  fixed: number;
  name: string;
  awning: string;
}

export interface BackgroundBuilding {
  rect: Rect;
  height: number;
  style: 'wohn' | 'buero' | 'halle';
  color: number;
}

// ------------------------------------------------------------------ Hilfen
const rnd32 = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const r2 = (v: number) => Math.round(v * 100) / 100;
const rectAt = (x: number, z: number, hx: number, hz: number): Rect => ({ minX: r2(x - hx), maxX: r2(x + hx), minZ: r2(z - hz), maxZ: r2(z + hz) });
const inRect = (r: Rect, x: number, z: number, pad = 0) => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad;
const overlaps = (a: Rect, b: Rect, pad = 0) => a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;

const HALF = ROAD_WIDTH / 2;
/** Möblierungsstreifen: Abstand von der Straßenachse */
export const FURNITURE_ZONE = { min: HALF + 0.15, max: HALF + 1.3 };
/** Gehbereich der Passanten (frei von Möbeln) */
export const WALK_BAND = { min: HALF + 1.5, max: HALF + 2.7 };

const nodeById = new Map(ROAD_NODES.map((n) => [n.id, n]));
const blockByIndex = (i: number, j: number): Block | undefined => BLOCKS.find((b) => b.id === `b${i}_${j}`);

interface EdgeSide {
  edgeId: string;
  axis: 'x' | 'z';
  /** Startpunkt der Achse (Knoten a), Länge */
  ax: number;
  az: number;
  length: number;
  /** +1/−1: Seite (Querachse z bei axis x, x bei axis z) */
  side: 1 | -1;
  district: District | 'rand';
  street: string;
}

/** Alle Straßenseiten mit angrenzendem Viertel */
export function edgeSides(): EdgeSide[] {
  const out: EdgeSide[] = [];
  for (const e of ROAD_EDGES) {
    const a = nodeById.get(e.a)!;
    const [i, j] = e.a.slice(1).split('_').map(Number);
    for (const side of [1, -1] as const) {
      let block: Block | undefined;
      if (e.axis === 'x') block = blockByIndex(i, side > 0 ? j : j - 1);
      else block = blockByIndex(side > 0 ? i : i - 1, j);
      out.push({ edgeId: e.id, axis: e.axis, ax: a.x, az: a.z, length: e.length, side, district: block?.district ?? 'rand', street: e.street });
    }
  }
  return out;
}

/** Punkt an einer Straßenseite: `s` entlang ab Knoten a, `d` Abstand von der Achse */
const at = (es: EdgeSide, s: number, d: number) => (es.axis === 'x' ? { x: es.ax + s, z: es.az + es.side * d } : { x: es.ax + es.side * d, z: es.az + s });
/** Drehung: lokale +Z zeigt weg von der Fahrbahn */
const awayRot = (es: EdgeSide) => (es.axis === 'x' ? (es.side > 0 ? 0 : Math.PI) : es.side > 0 ? Math.PI / 2 : -Math.PI / 2);

/** Grundstückszufahrten, vor denen nichts stehen darf (Kundenhöfe, Firmeneinfahrt) */
const ACCESS_ZONES: Rect[] = [
  ...CUSTOMER_PLOTS.map((p) => p.rect),
  // Wohnsiedlung (W3): Gartenwege, Zufahrten, Stellplätze, Fußwege in die Grünhöfe
  ...residentialAccessPoints().map((p) => ({ minX: p.x - 1.6, maxX: p.x + 1.6, minZ: p.z - 1.6, maxZ: p.z + 1.6 })),
  // Firmeneinfahrt muss der letzte Eintrag bleiben (siehe buildRoadDetails)
  { minX: COMPANY_GROUNDS.driveway.minX - 2, maxX: COMPANY_GROUNDS.driveway.maxX + 2, minZ: COMPANY_GROUNDS.driveway.minZ - SIDEWALK - 3, maxZ: COMPANY_GROUNDS.driveway.maxZ },
];
/** Liegt der Möblierungspunkt vor einer Zufahrt? (Punkt 3 m ins Grundstück hinein prüfen) */
function blocksAccess(es: EdgeSide, s: number): boolean {
  const p = at(es, s, HALF + SIDEWALK + 2.5);
  return ACCESS_ZONES.some((r) => inRect(r, p.x, p.z, 2.5));
}
/** Vor dem Firmengelände: keine Sitzplätze/Haltestellen (dort soll sich niemand sammeln) */
function companyFront(es: EdgeSide, s: number): boolean {
  const p = at(es, s, HALF + SIDEWALK + 2);
  return inRect(COMPANY_AREA, p.x, p.z, 6);
}
const lampsNear = (x: number, z: number, d: number) => STREET_LIGHTS.some((l) => Math.hypot(l.x - x, l.z - z) < d);
const signalsNear = (x: number, z: number, d: number) => SIGNALS.some((s) => s.heads.some((h) => Math.hypot(h.x - x, h.z - z) < d));

// ------------------------------------------------------------------ Möblierung
const SIZE: Record<FurnitureKind, [number, number]> = {
  // [halbe Länge entlang der Straße, halbe Tiefe quer]
  bench: [0.85, 0.32],
  bin: [0.22, 0.22],
  bikeRack: [1.3, 0.35],
  mailbox: [0.22, 0.2],
  adColumn: [0.55, 0.55],
  busStop: [1.7, 0.6],
  planter: [0.5, 0.5],
  hydrant: [0.14, 0.14],
  trafficSign: [0.1, 0.1],
};
const DEPTH: Record<FurnitureKind, number> = {
  // Abstand der Mitte von der Achse
  bench: HALF + 0.8,
  bin: HALF + 0.55,
  bikeRack: HALF + 0.75,
  mailbox: HALF + 0.6,
  adColumn: HALF + 0.65,
  busStop: HALF + 0.75,
  planter: HALF + 0.7,
  hydrant: HALF + 0.4,
  trafficSign: HALF + 0.35,
};
const MIX: Record<District | 'rand', [FurnitureKind, number][]> = {
  geschaeft: [['bench', 0.22], ['bin', 0.2], ['bikeRack', 0.14], ['planter', 0.12], ['adColumn', 0.06], ['mailbox', 0.05], ['hydrant', 0.04]],
  wohnen: [['bench', 0.12], ['bin', 0.14], ['bikeRack', 0.06], ['mailbox', 0.06], ['hydrant', 0.06], ['planter', 0.05]],
  siedlung: [['bench', 0.08], ['bin', 0.1], ['mailbox', 0.04], ['hydrant', 0.08]],
  park: [['bench', 0.34], ['bin', 0.2], ['bikeRack', 0.05]],
  gewerbe: [['bin', 0.12], ['hydrant', 0.08], ['bikeRack', 0.04]],
  firma: [['bin', 0.1], ['hydrant', 0.06]],
  rand: [['bin', 0.06], ['hydrant', 0.04]],
};

function makeItem(kind: FurnitureKind, es: EdgeSide, s: number, variant: number, sign?: SignKind): FurnitureItem {
  const p = at(es, s, DEPTH[kind]);
  const [along, across] = SIZE[kind];
  const hx = es.axis === 'x' ? along : across;
  const hz = es.axis === 'x' ? across : along;
  return { kind, x: r2(p.x), z: r2(p.z), rotY: awayRot(es), variant, ...(sign ? { sign } : {}), rect: rectAt(p.x, p.z, hx, hz) };
}

function buildFurniture(): FurnitureItem[] {
  const out: FurnitureItem[] = [];
  const sides = edgeSides();
  const free = (it: FurnitureItem) => !out.some((o) => overlaps(o.rect, it.rect, 0.8)) && !lampsNear(it.x, it.z, 1.4) && !signalsNear(it.x, it.z, 1.6);
  // Bushaltestellen an festen Straßenseiten (Mitte des Abschnitts)
  const busEdges = new Set(['e_z1_1+', 'e_z1_3-', 'e_x3_1+', 'e_z3_2-', 'e_x1_0-', 'e_z0_3+']);
  for (const es of sides) {
    const key = `${es.edgeId}${es.side > 0 ? '+' : '-'}`;
    if (!busEdges.has(key)) continue;
    for (const s of [es.length / 2, es.length / 2 + 14, es.length / 2 - 14]) {
      if (blocksAccess(es, s) || companyFront(es, s)) continue;
      const it = makeItem('busStop', es, s, 0);
      if (!free(it)) continue;
      out.push(it);
      const sg = makeItem('trafficSign', es, s + 2.6, 0, 'bus');
      if (free(sg)) out.push(sg);
      break;
    }
  }
  // Möblierung im Raster entlang jeder Straßenseite
  for (const es of sides) {
    const rnd = rnd32(Math.round(es.ax * 13 + es.az * 7 + es.side * 101 + (es.axis === 'x' ? 0 : 5003)));
    const mix = MIX[es.district];
    for (let s = 15; s <= es.length - 15; s += 8.5) {
      const r = rnd();
      let acc = 0;
      let kind: FurnitureKind | null = null;
      for (const [k, p] of mix) {
        acc += p;
        if (r < acc) {
          kind = k;
          break;
        }
      }
      if (!kind) continue;
      if (blocksAccess(es, s)) continue;
      if ((kind === 'bench' || kind === 'bikeRack') && companyFront(es, s)) continue;
      const it = makeItem(kind, es, s + (rnd() - 0.5) * 2, Math.floor(rnd() * 4));
      if (!free(it)) continue;
      out.push(it);
      // neben Bänken meist ein Mülleimer
      if (kind === 'bench' && rnd() < 0.7) {
        const bin = makeItem('bin', es, s + 1.5, 0);
        if (free(bin)) out.push(bin);
      }
    }
  }
  // Verkehrszeichen vor jeder Kreuzung (rechter Fahrbahnrand, blickt dem Verkehr entgegen) und Zebrastreifen-Schilder
  for (const e of ROAD_EDGES) {
    const a = nodeById.get(e.a)!;
    const b = nodeById.get(e.b)!;
    for (const forward of [true, false]) {
      const to = forward ? b : a;
      const from = forward ? a : b;
      const len = Math.hypot(to.x - from.x, to.z - from.z);
      const d = { x: (to.x - from.x) / len, z: (to.z - from.z) / len };
      const right = { x: -d.z, z: d.x };
      const rnd = rnd32(Math.round(to.x * 3 + to.z * 5 + (forward ? 1 : 2)));
      const wohn = BLOCKS.some((bl) => bl.district === 'wohnen' && inRect(bl.rect, to.x - d.x * 20 + right.x * 10, to.z - d.z * 20 + right.z * 10, 1));
      const kinds: SignKind[] = ['zebra', wohn ? 'speed30' : rnd() < 0.5 ? 'speed50' : 'noparking'];
      if (!SIGNALS.some((s) => s.node === (forward ? e.b : e.a)) && rnd() < 0.5) kinds[1] = 'giveway';
      kinds.forEach((sk, k) => {
        const dist = 12.5 + k * 9;
        const x = to.x - d.x * dist + right.x * (HALF + 0.35);
        const z = to.z - d.z * dist + right.z * (HALF + 0.35);
        const it: FurnitureItem = { kind: 'trafficSign', x: r2(x), z: r2(z), rotY: Math.atan2(-d.x, -d.z), variant: 0, sign: sk, rect: rectAt(x, z, 0.08, 0.08) };
        const es = sides.find((q) => q.edgeId === e.id && (q.axis === 'x' ? Math.sign(z - q.az) === q.side : Math.sign(x - q.ax) === q.side))!;
        const s = es.axis === 'x' ? x - es.ax : z - es.az;
        if (blocksAccess(es, s)) return;
        if (!out.some((o) => overlaps(o.rect, it.rect, 0.5)) && !lampsNear(x, z, 0.9) && !signalsNear(x, z, 1.0)) out.push(it);
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ Fahrbahn: Schachtdeckel, Abläufe
function buildRoadDetails(): RoadDetail[] {
  const out: RoadDetail[] = [];
  for (const e of ROAD_EDGES) {
    const a = nodeById.get(e.a)!;
    const rnd = rnd32(Math.round(a.x * 17 + a.z * 29 + (e.axis === 'x' ? 3 : 7)));
    const rot = e.axis === 'x' ? 0 : Math.PI / 2;
    for (let s = 18 + rnd() * 10; s < e.length - 14; s += 34 + rnd() * 12) {
      const lane = (rnd() < 0.5 ? -1 : 1) * 2;
      out.push({ kind: 'manhole', x: r2(e.axis === 'x' ? a.x + s : a.x + lane), z: r2(e.axis === 'x' ? a.z + lane : a.z + s), rotY: rot });
    }
    for (const side of [1, -1]) {
      for (let s = 14 + rnd() * 6; s < e.length - 12; s += 24) {
        const x = e.axis === 'x' ? a.x + s : a.x + side * (HALF - 0.22);
        const z = e.axis === 'x' ? a.z + side * (HALF - 0.22) : a.z + s;
        if (inRect(ACCESS_ZONES[ACCESS_ZONES.length - 1], x, z, 1)) continue;
        out.push({ kind: 'drain', x: r2(x), z: r2(z), rotY: rot });
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ Parkplätze, geparkte Autos, Vorgärten
const CAR_COLORS = [0xd8dadc, 0x2a2d32, 0x8e9399, 0x5b1e1e, 0x1f3b63, 0xb8b2a4, 0x3c4a3e, 0xa33a2a, 0x6a6f75, 0xe6e2d6];
const blockOf = (b: CityBuilding) => BLOCKS.find((bl) => inRect(bl.rect, (b.rect.minX + b.rect.maxX) / 2, (b.rect.minZ + b.rect.maxZ) / 2))!;
/** Zur Straße zeigender Einheitsvektor und Abstand Fassade → Blockrand */
function frontInfo(b: CityBuilding): { out: { x: number; z: number }; gap: number; blockRect: Rect } {
  const bl = blockOf(b).rect;
  switch (b.front) {
    case 'n':
      return { out: { x: 0, z: 1 }, gap: bl.maxZ - b.rect.maxZ, blockRect: bl };
    case 's':
      return { out: { x: 0, z: -1 }, gap: b.rect.minZ - bl.minZ, blockRect: bl };
    case 'e':
      return { out: { x: 1, z: 0 }, gap: bl.maxX - b.rect.maxX, blockRect: bl };
    default:
      return { out: { x: -1, z: 0 }, gap: b.rect.minX - bl.minX, blockRect: bl };
  }
}

/** Fahrzeugklasse eines geparkten Autos und Kollision passend zur Länge (Front quer zur Straße) */
const PARKED_TABLE: [CarClass, number][] = [
  ['kleinwagen', 0.22],
  ['limousine', 0.17],
  ['kombi', 0.17],
  ['suv', 0.17],
  ['hochdach', 0.1],
  ['luxus', 0.08],
  ['sport', 0.05],
  ['pickup', 0.04],
];
function parkedCar(rnd: () => number, horizontal: boolean, x: number, z: number, hall: boolean): { cls: CarClass; model: number; rect: Rect } {
  let r = rnd();
  let cls: CarClass = 'limousine';
  for (const [c, p] of hall ? ([['transporter', 0.25], ...PARKED_TABLE] as [CarClass, number][]) : PARKED_TABLE) {
    r -= hall ? p * 0.8 : p;
    if (r <= 0) {
      cls = c;
      break;
    }
  }
  const s = CAR_SPECS[cls];
  const hl = s.l / 2;
  const hw = s.w / 2 + 0.05;
  return { cls, model: cls === 'kleinwagen' ? 0 : cls === 'suv' ? 2 : 1, rect: horizontal ? rectAt(x, z, hw, hl) : rectAt(x, z, hl, hw) };
}

function buildParking(): { lots: ParkingLot[]; cars: ParkedCar[]; hedges: FrontHedge[]; drives: Rect[] } {
  const lots: ParkingLot[] = [];
  const cars: ParkedCar[] = [];
  const hedges: FrontHedge[] = [];
  const drives: Rect[] = [];
  for (const b of CITY_BUILDINGS) {
    const { out, gap } = frontInfo(b);
    const rnd = rnd32(Math.round(b.rect.minX * 11 + b.rect.minZ * 13));
    const horizontal = out.x === 0;
    const w0 = horizontal ? b.rect.minX : b.rect.minZ;
    const w1 = horizontal ? b.rect.maxX : b.rect.maxZ;
    const face = horizontal ? (out.z > 0 ? b.rect.maxZ : b.rect.minZ) : out.x > 0 ? b.rect.maxX : b.rect.minX;
    if ((b.type === 'halle' || b.type === 'buerohaus') && gap >= 6) {
      // Stellplätze quer zur Fassade (2,5 × 5 m) vor dem Gebäude, Rest Fahrgasse
      const depth = 5;
      const n = Math.floor((w1 - w0 - 1) / 2.5);
      const start = (w0 + w1) / 2 - (n * 2.5) / 2;
      const f0 = face + (horizontal ? out.z : out.x) * 0.3;
      const f1 = f0 + (horizontal ? out.z : out.x) * depth;
      const lotRect = horizontal ? { minX: start, maxX: start + n * 2.5, minZ: Math.min(f0, f1), maxZ: Math.max(f0, f1) } : { minX: Math.min(f0, f1), maxX: Math.max(f0, f1), minZ: start, maxZ: start + n * 2.5 };
      const lines: Rect[] = [];
      for (let k = 0; k <= n; k++) {
        const c = start + k * 2.5;
        lines.push(horizontal ? { minX: c - 0.06, maxX: c + 0.06, minZ: lotRect.minZ + 0.2, maxZ: lotRect.maxZ - 0.3 } : { minX: lotRect.minX + 0.2, maxX: lotRect.maxX - 0.3, minZ: c - 0.06, maxZ: c + 0.06 });
      }
      lots.push({ rect: { minX: r2(lotRect.minX), maxX: r2(lotRect.maxX), minZ: r2(lotRect.minZ), maxZ: r2(lotRect.maxZ) }, lines });
      for (let k = 0; k < n; k++) {
        if (rnd() > 0.55) continue;
        const c = start + k * 2.5 + 1.25;
        const mid = (f0 + f1) / 2;
        const x = horizontal ? c : mid;
        const z = horizontal ? mid : c;
        // Front zum Gebäude (eingeparkt) oder zur Straße
        const toBuilding = rnd() < 0.7;
        const dx = horizontal ? 0 : toBuilding ? -out.x : out.x;
        const dz = horizontal ? (toBuilding ? -out.z : out.z) : 0;
        cars.push({ x: r2(x), z: r2(z), rotY: Math.atan2(dx, dz), color: CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)], ...parkedCar(rnd, horizontal, x, z, b.type === "halle") });
      }
    }
    if (b.type === 'haus' && gap >= 5.5) {
      // Vorgarten: Hecke am Blockrand mit Lücken für Zufahrt und Gartenweg, Auto in der Zufahrt
      const driveAt = rnd() < 0.5 ? w0 + 1.6 : w1 - 1.6;
      const pathAt = (w0 + w1) / 2;
      const edge = face + (horizontal ? out.z : out.x) * (gap - 0.45);
      const segs: [number, number][] = [];
      let cur = w0 - 1.5;
      for (const [c, hw] of [[driveAt, 1.5], [pathAt, 0.7]].sort((p, q) => p[0] - q[0]) as [number, number][]) {
        if (c - hw > cur) segs.push([cur, c - hw]);
        cur = Math.max(cur, c + hw);
      }
      if (w1 + 1.5 > cur) segs.push([cur, w1 + 1.5]);
      for (const [s0, s1] of segs) {
        if (s1 - s0 < 0.6) continue;
        hedges.push({ rect: horizontal ? { minX: r2(s0), maxX: r2(s1), minZ: r2(edge - 0.3), maxZ: r2(edge + 0.3) } : { minX: r2(edge - 0.3), maxX: r2(edge + 0.3), minZ: r2(s0), maxZ: r2(s1) }, height: 0.9 + rnd() * 0.4 });
      }
      const d0 = face + (horizontal ? out.z : out.x) * 0.2;
      const d1 = face + (horizontal ? out.z : out.x) * (gap + 0.05);
      drives.push(horizontal ? { minX: r2(driveAt - 1.4), maxX: r2(driveAt + 1.4), minZ: r2(Math.min(d0, d1)), maxZ: r2(Math.max(d0, d1)) } : { minX: r2(Math.min(d0, d1)), maxX: r2(Math.max(d0, d1)), minZ: r2(driveAt - 1.4), maxZ: r2(driveAt + 1.4) });
      if (rnd() < 0.6 && gap >= 5.6) {
        const mid = face + (horizontal ? out.z : out.x) * (gap / 2);
        const x = horizontal ? driveAt : mid;
        const z = horizontal ? mid : driveAt;
        const toHouse = rnd() < 0.6;
        const dx = horizontal ? 0 : toHouse ? -out.x : out.x;
        const dz = horizontal ? (toHouse ? -out.z : out.z) : 0;
        cars.push({ x: r2(x), z: r2(z), rotY: Math.atan2(dx, dz), color: CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)], ...parkedCar(rnd, horizontal, x, z, false) });
      }
    }
  }
  // Wohnsiedlung (W3): Autos in Zufahrten und auf Stellplätzen
  for (const c of RES_CARS) {
    const rnd = rnd32(Math.round(c.x * 17 + c.z * 23));
    cars.push({ x: c.x, z: c.z, rotY: c.rotY, color: CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)], ...parkedCar(rnd, !c.alongX, c.x, c.z, false) }); // parkedCar: horizontal = Fahrzeug längs Z
  }
  return { lots, cars, hedges, drives };
}

// ------------------------------------------------------------------ Läden
const SHOP_NAMES = ['Café Lindner', 'Bäckerei', 'Blumen & Mehr', 'Buchhandlung', 'Optik Weber', 'Apotheke', 'Eiscafé', 'Feinkost', 'Mode', 'Handy-Shop', 'Reisebüro', 'Friseur', 'Schuhhaus', 'Weinhandel', 'Copyshop', 'Bio-Markt', 'Spielwaren', 'Fahrradladen', 'Bistro', 'Elektro Krämer'];
const AWNINGS = ['#b23a32', '#2f5fa8', '#3f7a4a', '#e0b326', '#6c4a8c', '#d0682a', '#1f2a36', '#8a2a4a'];

function buildShops(): Shopfront[] {
  const out: Shopfront[] = [];
  let k = 0;
  for (const b of CITY_BUILDINGS) {
    if (b.type !== 'geschaeftshaus') continue;
    const horizontal = b.front === 'n' || b.front === 's';
    const w0 = horizontal ? b.rect.minX : b.rect.minZ;
    const w1 = horizontal ? b.rect.maxX : b.rect.maxZ;
    const fixed = b.front === 'n' ? b.rect.maxZ : b.front === 's' ? b.rect.minZ : b.front === 'e' ? b.rect.maxX : b.rect.minX;
    const len = w1 - w0;
    const n = len > 18 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const a = w0 + 0.6 + (i * (len - 1.2)) / n;
      const c = w0 + 0.6 + ((i + 1) * (len - 1.2)) / n;
      out.push({ building: b.id, front: b.front, from: r2(a + (i > 0 ? 0.3 : 0)), to: r2(c - (i < n - 1 ? 0.3 : 0)), fixed, name: SHOP_NAMES[k % SHOP_NAMES.length], awning: AWNINGS[(k * 3) % AWNINGS.length] });
      k++;
    }
  }
  return out;
}

// ------------------------------------------------------------------ Hintergrundbebauung (außerhalb der Stadtgrenze)
function buildBackground(): BackgroundBuilding[] {
  const out: BackgroundBuilding[] = [];
  const rnd = rnd32(90210);
  const b = CITY_BOUNDS;
  const ring = (along: 'x' | 'z', fixed: number, from: number, to: number, dir: 1 | -1) => {
    let pos = from;
    while (pos < to) {
      const w = 14 + rnd() * 26;
      const d = 12 + rnd() * 18;
      const gap = 3 + rnd() * 8;
      const off = 6 + rnd() * 30;
      const tall = rnd();
      const style: BackgroundBuilding['style'] = tall < 0.45 ? 'wohn' : tall < 0.85 ? 'buero' : 'halle';
      const height = style === 'halle' ? 8 + rnd() * 4 : style === 'wohn' ? 9 + Math.floor(rnd() * 5) * 3 : 15 + Math.floor(rnd() * 9) * 3.2;
      const near = fixed + dir * off;
      const far = near + dir * d;
      const rect = along === 'x' ? { minX: r2(pos), maxX: r2(pos + w), minZ: r2(Math.min(near, far)), maxZ: r2(Math.max(near, far)) } : { minX: r2(Math.min(near, far)), maxX: r2(Math.max(near, far)), minZ: r2(pos), maxZ: r2(pos + w) };
      out.push({ rect, height: r2(height), style, color: Math.floor(rnd() * 8) });
      pos += w + gap;
    }
  };
  ring('x', b.minZ, b.minX - 40, b.maxX + 40, -1);
  ring('x', b.maxZ, b.minX - 40, b.maxX + 40, 1);
  ring('z', b.minX, b.minZ, b.maxZ, -1);
  ring('z', b.maxX, b.minZ, b.maxZ, 1);
  return out;
}

// ------------------------------------------------------------------ Straßenbäume (Wohnstraßen, Parkränder, Geschäftsstraßen)
export interface StreetTree {
  x: number;
  z: number;
  s: number;
  kind: 'laub' | 'jung';
}
function buildStreetTrees(furniture: FurnitureItem[]): StreetTree[] {
  const out: StreetTree[] = [];
  for (const es of edgeSides()) {
    if (es.district !== 'wohnen' && es.district !== 'park' && es.district !== 'geschaeft' && es.district !== 'siedlung') continue;
    const rnd = rnd32(Math.round(es.ax * 7 + es.az * 3 + es.side * 41 + 77));
    for (let s = 21; s <= es.length - 18; s += 16 + rnd() * 3) {
      if (blocksAccess(es, s) || companyFront(es, s)) continue;
      const p = at(es, s, HALF + 0.75);
      if (lampsNear(p.x, p.z, 4.5) || signalsNear(p.x, p.z, 3)) continue;
      if (furniture.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < 2.2)) continue;
      out.push({ x: r2(p.x), z: r2(p.z), s: r2(0.75 + rnd() * 0.25), kind: es.district === 'geschaeft' || rnd() < 0.3 ? 'jung' : 'laub' });
    }
  }
  return out;
}

// ------------------------------------------------------------------ Ergebnisse (einmal berechnet)
export const STREET_FURNITURE: FurnitureItem[] = buildFurniture();
export const STREET_TREES: StreetTree[] = buildStreetTrees(STREET_FURNITURE);
export const ROAD_DETAILS: RoadDetail[] = buildRoadDetails();
const parking = buildParking();
export const PARKING_LOTS: ParkingLot[] = parking.lots;
export const PARKED_CARS: ParkedCar[] = parking.cars;
export const FRONT_HEDGES: FrontHedge[] = parking.hedges;
export const DRIVEWAYS: Rect[] = parking.drives;
export const SHOPFRONTS: Shopfront[] = buildShops();
export const BACKGROUND_BUILDINGS: BackgroundBuilding[] = buildBackground();

/** Feste Kollisionsrechtecke der Ausstattung (für Spieler und Passanten) */
export function furnitureColliders(): { rect: Rect; tag: string }[] {
  return [
    ...STREET_FURNITURE.map((f) => ({ rect: f.rect, tag: f.kind })),
    ...STREET_TREES.map((t) => ({ rect: rectAt(t.x, t.z, 0.2, 0.2), tag: 'tree' })),
    ...PARKED_CARS.map((c) => ({ rect: c.rect, tag: 'parked' })),
    ...FRONT_HEDGES.map((h) => ({ rect: h.rect, tag: 'hedge' })),
  ];
}

/** Alle Hindernisse im Freien, denen Passanten ausweichen (Stadt + Ausstattung + Ampelmasten) */
export function pedestrianObstacles(): Rect[] {
  const out: Rect[] = [...cityColliders().filter((c) => c.tag !== 'bounds').map((c) => c.rect), ...furnitureColliders().map((c) => c.rect)];
  for (const s of SIGNALS) for (const h of s.heads) out.push(rectAt(h.x, h.z, 0.12, 0.12));
  return out;
}
