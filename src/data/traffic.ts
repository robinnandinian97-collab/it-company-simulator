import { ROAD_EDGES, ROAD_NODES, ROAD_WIDTH, type RoadEdge, type RoadNode } from '@/data/city';

/**
 * VERKEHRSNETZ (Godot-Migration, Phase 6): Fahrspuren, Abbiegewege und Ampeln – abgeleitet aus dem Straßengraph
 * (src/data/city.ts). Rechtsverkehr, je Richtung ein Fahrstreifen (Spurmitte 2 m rechts der Straßenmitte).
 *
 *  - Spur (lane): gerichteter Abschnitt zwischen zwei Kreuzungen, von Haltelinie zu Haltelinie.
 *  - Abbiegeweg (connection): Weg durch eine Kreuzung von einer ankommenden auf eine abgehende Spur
 *    (geradeaus, rechts, links), als Polylinie. Wenden ist nicht vorgesehen.
 *  - Konflikte: Abbiegewege derselben Kreuzung, die sich kreuzen oder in dieselbe Spur münden. Vorrang haben
 *    geradeaus/rechts vor links; ein Fahrzeug fährt nur ein, wenn alle Konfliktwege frei sind.
 *  - Ampeln an Kreuzungen mit 3 oder 4 Armen: zwei Phasen (Ost-West / Nord-Süd), je Kreuzung versetzt.
 *    Ecken (2 Arme) haben keine Ampel.
 * Die Simulation selbst läuft in Godot (godot/scripts/world/traffic.gd); Export über `npm run world:export`.
 */

export const LANE_OFFSET = ROAD_WIDTH / 4; // 2 m rechts der Mitte
/** Haltelinie: Abstand von der Kreuzungsmitte (halbe Fahrbahn + Zebrastreifen) */
export const STOP_DIST = ROAD_WIDTH / 2 + 3.6;
export const SPEED_LANE = 13.9; // 50 km/h
export const SPEED_STRAIGHT = 11;
export const SPEED_TURN_RIGHT = 5.5;
export const SPEED_TURN_LEFT = 7;

export const SIGNAL = { green: 14, yellow: 3, allRed: 2 };

type P = { x: number; z: number };
export interface Lane {
  id: string;
  edge: string;
  from: string;
  to: string;
  /** Richtung (Einheitsvektor) */
  dir: P;
  start: P;
  end: P;
  length: number;
  /** Achse für die Ampelphase: 'x' = Ost-West, 'z' = Nord-Süd */
  axis: 'x' | 'z';
  speed: number;
}
export type Turn = 'straight' | 'right' | 'left';
export interface Connection {
  id: string;
  node: string;
  fromLane: string;
  toLane: string;
  turn: Turn;
  points: P[];
  length: number;
  speed: number;
  /** Konfliktwege (gleiche Kreuzung) */
  conflicts: string[];
  /** Konfliktwege mit Vorrang (dieser Weg muss sie abwarten) */
  yieldTo: string[];
}
export interface Signal {
  node: string;
  /** Versatz der Phase (s) – grüne Welle / Abwechslung */
  offset: number;
  /** Ampelköpfe: je ankommender Spur Position am rechten Fahrbahnrand und Blickrichtung zur Spur */
  heads: { lane: string; axis: 'x' | 'z'; x: number; z: number; dirX: number; dirZ: number }[];
}

const round = (v: number) => Math.round(v * 1000) / 1000;
const rp = (p: P): P => ({ x: round(p.x), z: round(p.z) });
const nodeById = new Map<string, RoadNode>(ROAD_NODES.map((n) => [n.id, n]));
const right = (d: P): P => ({ x: -d.z, z: d.x });
const add = (a: P, b: P, k = 1): P => ({ x: a.x + b.x * k, z: a.z + b.z * k });

function polyLength(pts: P[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return s;
}

// ------------------------------------------------------------------ Spuren
export const LANES: Lane[] = [];
function laneFor(e: RoadEdge, forward: boolean): Lane {
  const a = nodeById.get(forward ? e.a : e.b)!;
  const b = nodeById.get(forward ? e.b : e.a)!;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const dir = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
  const r = right(dir);
  const start = add(add(a, dir, STOP_DIST), r, LANE_OFFSET);
  const end = add(add(b, dir, -STOP_DIST), r, LANE_OFFSET);
  return { id: `${e.id}${forward ? '+' : '-'}`, edge: e.id, from: a.id, to: b.id, dir: rp(dir), start: rp(start), end: rp(end), length: round(len - 2 * STOP_DIST), axis: e.axis, speed: SPEED_LANE };
}
for (const e of ROAD_EDGES) LANES.push(laneFor(e, true), laneFor(e, false));
const laneById = new Map(LANES.map((l) => [l.id, l]));

// ------------------------------------------------------------------ Abbiegewege
/** Quadratische Bézierkurve von a nach b mit Kontrollpunkt c */
function bezier(a: P, c: P, b: P, n = 10): P[] {
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push(rp({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z }));
  }
  return out;
}
/** Schnittpunkt der Geraden p + s·d und q + t·e (für den Kontrollpunkt der Kurve) */
function lineIntersect(p: P, d: P, q: P, e: P): P {
  const den = d.x * e.z - d.z * e.x;
  if (Math.abs(den) < 1e-9) return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
  const s = ((q.x - p.x) * e.z - (q.z - p.z) * e.x) / den;
  return add(p, d, s);
}

export const CONNECTIONS: Connection[] = [];
for (const n of ROAD_NODES) {
  const incoming = LANES.filter((l) => l.to === n.id);
  const outgoing = LANES.filter((l) => l.from === n.id);
  for (const a of incoming) {
    for (const b of outgoing) {
      if (b.edge === a.edge) continue; // kein Wenden
      const cross = a.dir.x * b.dir.z - a.dir.z * b.dir.x; // >0: Rechtskurve (rechts = Fahrtrichtung × oben)
      const dot = a.dir.x * b.dir.x + a.dir.z * b.dir.z;
      const turn: Turn = dot > 0.9 ? 'straight' : cross > 0 ? 'right' : 'left';
      const pts = turn === 'straight' ? [rp(a.end), rp(b.start)] : bezier(a.end, lineIntersect(a.end, a.dir, b.start, b.dir), b.start);
      CONNECTIONS.push({
        id: `${a.id}>${b.id}`,
        node: n.id,
        fromLane: a.id,
        toLane: b.id,
        turn,
        points: pts,
        length: round(polyLength(pts)),
        speed: turn === 'straight' ? SPEED_STRAIGHT : turn === 'right' ? SPEED_TURN_RIGHT : SPEED_TURN_LEFT,
        conflicts: [],
        yieldTo: [],
      });
    }
  }
}

// ------------------------------------------------------------------ Konflikte
function segIntersect(p1: P, p2: P, p3: P, p4: P): boolean {
  const d = (a: P, b: P, c: P) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const d1 = d(p3, p4, p1);
  const d2 = d(p3, p4, p2);
  const d3 = d(p1, p2, p3);
  const d4 = d(p1, p2, p4);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
function minDist(a: P[], b: P[]): number {
  let m = Infinity;
  for (const p of a) for (const q of b) m = Math.min(m, Math.hypot(p.x - q.x, p.z - q.z));
  return m;
}
/** Dichter abgetastete Punkte (für den Abstandstest auch bei Geraden) */
function dense(pts: P[], step = 1): P[] {
  const out: P[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  out.push(pts.at(-1)!);
  return out;
}
const priority = (t: Turn) => (t === 'left' ? 1 : 0); // kleiner = Vorrang
for (const n of ROAD_NODES) {
  const here = CONNECTIONS.filter((c) => c.node === n.id);
  const dp = new Map(here.map((c) => [c.id, dense(c.points)]));
  for (let i = 0; i < here.length; i++) {
    for (let j = i + 1; j < here.length; j++) {
      const a = here[i];
      const b = here[j];
      if (a.fromLane === b.fromLane) continue; // gleiche Spur: Reihenfolge regelt der Abstand
      let conflict = a.toLane === b.toLane; // Einmündung in dieselbe Spur
      if (!conflict) {
        for (let k = 1; k < a.points.length && !conflict; k++) for (let m = 1; m < b.points.length && !conflict; m++) conflict = segIntersect(a.points[k - 1], a.points[k], b.points[m - 1], b.points[m]);
      }
      if (!conflict) conflict = minDist(dp.get(a.id)!, dp.get(b.id)!) < 2.6; // Fahrzeugbreite + Sicherheitsabstand
      if (!conflict) continue;
      a.conflicts.push(b.id);
      b.conflicts.push(a.id);
      // Vorrang: geradeaus/rechts vor links; bei gleichem Rang (z. B. Ecken ohne Ampel) rechts vor links
      if (priority(a.turn) > priority(b.turn)) a.yieldTo.push(b.id);
      else if (priority(b.turn) > priority(a.turn)) b.yieldTo.push(a.id);
    }
  }
}

// ------------------------------------------------------------------ Ampeln
export const SIGNALS: Signal[] = ROAD_NODES.filter((n) => LANES.filter((l) => l.to === n.id).length >= 3).map((n) => {
  const [i, j] = n.id.slice(1).split('_').map(Number);
  const heads = LANES.filter((l) => l.to === n.id).map((l) => {
    const r = right(l.dir);
    // Mast am rechten Fahrbahnrand vor der Haltelinie, Signal blickt dem Verkehr entgegen
    const p = add(add(l.end, l.dir, -0.5), r, ROAD_WIDTH / 2 - LANE_OFFSET + 0.7);
    return { lane: l.id, axis: l.axis, x: round(p.x), z: round(p.z), dirX: -l.dir.x, dirZ: -l.dir.z };
  });
  return { node: n.id, offset: ((i * 7 + j * 11) % 4) * 4, heads };
});

/** Ampelzustand einer Achse zur Zeit t (s): 'green' | 'yellow' | 'red' */
export function signalState(sig: Signal, axis: 'x' | 'z', t: number): 'green' | 'yellow' | 'red' {
  const half = SIGNAL.green + SIGNAL.yellow + SIGNAL.allRed;
  const cycle = 2 * half;
  const k = (((t + sig.offset) % cycle) + cycle) % cycle;
  const inFirst = k < half;
  const local = inFirst ? k : k - half;
  const active: 'x' | 'z' = inFirst ? 'x' : 'z';
  if (axis !== active) return 'red';
  return local < SIGNAL.green ? 'green' : local < SIGNAL.green + SIGNAL.yellow ? 'yellow' : 'red';
}

export const TRAFFIC = {
  laneOffset: LANE_OFFSET,
  stopDist: STOP_DIST,
  signal: SIGNAL,
  lanes: LANES,
  connections: CONNECTIONS,
  signals: SIGNALS,
};

export { laneById };
