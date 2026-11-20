import { COMPANY_ACCESS, CUSTOMER_PLOTS, ROAD_EDGES, ROAD_NODES, roadPointPos, routePath, type RoadPoint } from '@/data/city';
import { COMPANY_GROUNDS } from '@/data/building';

/**
 * NAVIGATION (Außenwelt, Integrationsschritt A3) – rein, ohne Three.js, testbar in Node.
 * Übertragung von `godot/scripts/world/gps.gd` und `navigation.gd`: Routen im Straßennetz (Dijkstra aus
 * `src/data/city.ts`, gleiche Längen wie in Godot), Restlänge/Abweichung, Versatz auf die rechte Fahrspur, Zonen
 * (Firmengelände, Kundengrundstück) sowie die Erkennung von Abfahrt und Ankunft eines gefahrenen Fahrzeugs.
 */

export type P2 = { x: number; z: number };

const nodeById = new Map(ROAD_NODES.map((n) => [n.id, n]));
const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z);

/** Nächster Punkt auf der Straßenmitte */
export function projectToRoad(p: P2): RoadPoint & P2 & { dist: number } {
  let best = { edge: ROAD_EDGES[0].id, t: 0, x: 0, z: 0, dist: Infinity };
  for (const e of ROAD_EDGES) {
    const a = nodeById.get(e.a)!;
    const b = nodeById.get(e.b)!;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / (abx * abx + abz * abz)));
    const q = { x: a.x + abx * t, z: a.z + abz * t };
    const d = dist(p, q);
    if (d < best.dist) best = { edge: e.id, t, x: q.x, z: q.z, dist: d };
  }
  return best;
}

/** Route von einer freien Position zu einem Netzpunkt (Straßenmitte) */
export function routeFrom(pos: P2, to: RoadPoint): { points: P2[]; length: number } {
  const pr = projectToRoad(pos);
  const r = routePath({ edge: pr.edge, t: pr.t }, to);
  const points: P2[] = [];
  if (pr.dist > 0.5) points.push({ ...pos });
  for (const p of r.points) if (!points.length || dist(points.at(-1)!, p) > 0.01) points.push({ x: p.x, z: p.z });
  return { points, length: r.length + pr.dist };
}

/** Restlänge der Route ab der Position (Projektion auf die Polylinie) und Abstand zur Route */
export function remaining(points: P2[], pos: P2): { rest: number; off: number } {
  if (points.length < 2) return { rest: 0, off: points.length ? dist(points[0], pos) : 0 };
  let bestD = Infinity;
  let bestI = 1;
  let bestQ = points[0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const l2 = abx * abx + abz * abz;
    const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((pos.x - a.x) * abx + (pos.z - a.z) * abz) / l2));
    const q = { x: a.x + abx * t, z: a.z + abz * t };
    const d = dist(pos, q);
    if (d < bestD) {
      bestD = d;
      bestI = i;
      bestQ = q;
    }
  }
  let rest = dist(bestQ, points[bestI]);
  for (let i = bestI + 1; i < points.length; i++) rest += dist(points[i - 1], points[i]);
  return { rest, off: bestD };
}

/** Polylinie auf die rechte Fahrspur versetzen (Rechtsverkehr; Fahrtrichtung d → rechts = (−d.z, d.x)) */
export function offsetRight(points: P2[], offset: number): P2[] {
  return points.map((p, i) => {
    let dx = 0;
    let dz = 0;
    const add = (a: P2, b: P2) => {
      const l = dist(a, b);
      if (l > 1e-6) {
        dx += (b.x - a.x) / l;
        dz += (b.z - a.z) / l;
      }
    };
    if (i > 0) add(points[i - 1], p);
    if (i < points.length - 1) add(p, points[i + 1]);
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) return { ...p };
    return { x: p.x + (-dz / l) * offset, z: p.z + (dx / l) * offset };
  });
}

// ------------------------------------------------------------------ Ziele und Zonen

export interface Destination {
  id: string;
  name: string;
  address: string;
  /** Netzpunkt der Zufahrt */
  access: RoadPoint;
  /** Endpunkt der Route auf dem Grundstück */
  approach: P2;
  /** Mittelpunkt (Markierung auf der Karte) */
  center: P2;
}

const G = COMPANY_GROUNDS;
const OFFICE: Destination = {
  id: 'office',
  name: 'Firma Nexus IT Systems',
  address: 'Gewerbestraße',
  access: COMPANY_ACCESS,
  approach: { x: (G.driveway.minX + G.driveway.maxX) / 2, z: G.lot.minZ - 1.5 },
  center: { x: (G.lot.minX + G.lot.maxX) / 2, z: (G.lot.minZ + G.lot.maxZ) / 2 },
};

export function destination(id: string): Destination | null {
  if (id === 'office') return OFFICE;
  const p = CUSTOMER_PLOTS.find((x) => x.customerId === id);
  if (!p) return null;
  return {
    id,
    name: p.name,
    address: `${p.street} ${p.number}`,
    access: p.access,
    approach: { x: p.parking[0].x, z: p.parking[0].z },
    center: { x: (p.rect.minX + p.rect.maxX) / 2, z: (p.rect.minZ + p.rect.maxZ) / 2 },
  };
}

/** Ziele: Kunden mit angenommenem Außendienstauftrag (Reihenfolge der Aufträge), danach die Firma */
export function destinationsFor(customerIds: string[]): Destination[] {
  const out: Destination[] = [];
  for (const id of customerIds) if (!out.some((d) => d.id === id)) {
    const d = destination(id);
    if (d) out.push(d);
  }
  out.push(OFFICE);
  return out;
}

/** Automatisches Ziel wie in Godot: erster Kunde, bei dem man nicht gerade ist; sonst die Firma, wenn man unterwegs ist */
export function autoTarget(dests: Destination[], here: string): string {
  const job = dests.find((d) => d.id !== 'office' && d.id !== here);
  if (job) return job.id;
  return here !== 'office' ? 'office' : '';
}

const inRect = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, p: P2, pad: number) => p.x >= r.minX - pad && p.x <= r.maxX + pad && p.z >= r.minZ - pad && p.z <= r.maxZ + pad;

/** Wo steht ein Fahrzeug? 'office' (Parkplatz, Einfahrt, Vorplatz), Kunden-ID (Grundstück) oder '' */
export function zoneOf(p: P2): string {
  for (const r of [G.lot, G.driveway, G.forecourt]) if (inRect(r, p, 0.5)) return 'office';
  for (const plot of CUSTOMER_PLOTS) if (inRect(plot.rect, p, 1)) return plot.customerId;
  return '';
}

/**
 * Route zum Ziel mit Ausfahrt: Vom Firmengelände zuerst durch die Einfahrt, vom Kundengrundstück über den Hof auf die
 * Straße (nicht quer durch Hecken); am Ende auf das Grundstück des Ziels.
 */
export function navRoute(from: P2, d: Destination): { points: P2[]; length: number } {
  const here = zoneOf(from);
  const lead: P2[] = [];
  if (here === 'office') lead.push({ ...from }, { x: (G.driveway.minX + G.driveway.maxX) / 2, z: G.driveway.minZ + 1 });
  else if (here) {
    const plot = CUSTOMER_PLOTS.find((p) => p.customerId === here)!;
    const a = roadPointPos(plot.access);
    const s = plot.parking[0];
    lead.push({ ...from }, { x: a.x + (s.x - a.x) * 0.55, z: a.z + (s.z - a.z) * 0.55 });
  }
  const start = lead.length ? lead.at(-1)! : from;
  const r = routeFrom(start, d.access);
  const points = [...lead.slice(0, -1), ...r.points, d.approach];
  let length = 0;
  for (let i = 1; i < points.length; i++) length += dist(points[i - 1], points[i]);
  return { points, length };
}

export const formatDistance = (m: number): string => (m >= 1000 ? `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km` : `${Math.round(m)} m`);

// ------------------------------------------------------------------ Abfahrt und Ankunft

export const ARRIVE_SPEED = 2; // km/h
export const ARRIVE_HOLD = 0.8; // s
const UNTERWEGS = 'unterwegs';

export type TripEvent = { type: 'depart' } | { type: 'arrive'; to: string; meters: number };

/**
 * Wie `navigation.gd`: Verlässt das gefahrene Fahrzeug seinen Standort → Abfahrt. Hält es (≤ 2 km/h, 0,8 s) auf dem
 * Grundstück eines Ziels (Firma oder Kunde mit Auftrag) → Ankunft mit der gefahrenen Strecke (Kilometerzähler).
 */
export class TripTracker {
  private readonly odometer = new Map<string, number>();
  private readonly last = new Map<string, P2>();
  private hold = 0;

  /** gefahrene Meter seit der Abfahrt (Diagnose) */
  meters(vehicleId: string): number {
    return this.odometer.get(vehicleId) ?? 0;
  }

  update(vehicleId: string, at: string, pos: P2, speedKmh: number, dt: number, isTarget: (zone: string) => boolean): TripEvent | null {
    const prev = this.last.get(vehicleId);
    if (prev) {
      const step = dist(prev, pos);
      if (step < 5) this.odometer.set(vehicleId, (this.odometer.get(vehicleId) ?? 0) + step); // Sprünge nicht zählen
    }
    this.last.set(vehicleId, { ...pos });
    const zone = zoneOf(pos);
    if (at !== UNTERWEGS && zone !== at) {
      this.odometer.set(vehicleId, 0);
      this.hold = 0;
      return { type: 'depart' };
    }
    if (at === UNTERWEGS && zone && (zone === 'office' || isTarget(zone))) {
      if (speedKmh < ARRIVE_SPEED) {
        this.hold += dt;
        if (this.hold >= ARRIVE_HOLD) {
          this.hold = 0;
          const meters = Math.round((this.odometer.get(vehicleId) ?? 0) * 10) / 10;
          this.odometer.set(vehicleId, 0);
          return { type: 'arrive', to: zone, meters };
        }
      } else this.hold = 0;
    } else this.hold = 0;
    return null;
  }

  /** Beim Aussteigen/Wechsel: Positionssprung nicht als Strecke zählen */
  reset(vehicleId: string): void {
    this.last.delete(vehicleId);
    this.hold = 0;
  }
}
