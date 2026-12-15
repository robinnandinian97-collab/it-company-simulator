import { ROAD_EDGES, ROAD_NODES, ROAD_WIDTH, STREETS_X, STREETS_Z, type Rect } from '@/data/city';
import { COMPANY_GROUNDS, FOOTPRINT } from '@/data/building';

/**
 * PASSANTEN-NAVIGATION (Grafik-Update „NPCs“) – rein, ohne Three.js, testbar in Node.
 *
 *  - **Gehweg-Graph:** je Kreuzung vier Eckpunkte auf der Gehwegmitte; Kanten entlang der Gehwege und über die
 *    Zebrastreifen. Wege per Dijkstra, Ziele zufällig und verschieden je Passant.
 *  - **Bewegung:** Rechtsgehen mit eigener Spur je Passant im freien Gehbereich (5,5–6,7 m von der Straßenachse – der
 *    Möblierungsstreifen am Bordstein bleibt frei), weiches Beschleunigen/Drehen.
 *  - **Ausweichen:** Abstand zu anderen Passanten (Trennung + Ausweichen nach rechts bei Gegenverkehr), zur
 *    Spielfigur (warten bzw. seitlich vorbei), zu Hindernissen (Laternen, Bänke, Bäume, Schilder …) per
 *    Abstoßung + Gleiten entlang der Kante; harte Kollisionsauflösung gegen alle Rechtecke.
 *  - **Zebrastreifen:** warten, bis kein Fahrzeug naht; beim Überqueren sind Passanten Hindernisse für den Verkehr.
 *  - **Festsitzen:** Fortschritt zum Wegpunkt wird überwacht → 1. Ausweichschritt und Spurwechsel, 2. neuer Weg zu
 *    einem neuen Ziel, 3. Umsetzen auf einen freien Gehweg (nie dauerhaft stehen bleiben).
 *  - **Verteilung:** Erscheinen mit Mindestabstand zueinander, nicht vor dem Firmeneingang; vor dem Firmengelände
 *    halten sich höchstens zwei Passanten gleichzeitig auf, und dort bleibt niemand stehen.
 */

export interface WalkEdge {
  to: number;
  len: number;
  crossing: boolean;
}
export interface WalkNode {
  id: number;
  x: number;
  z: number;
  edges: WalkEdge[];
}

const HALF = ROAD_WIDTH / 2;
/** Gehwegmitte des freien Gehbereichs (Abstand von der Straßenachse) */
export const WALK_LINE = HALF + 2.1;
/** Halbe Breite der erlaubten Spuren (Gehweg) bzw. beim Überqueren (Zebrastreifen) */
const LANE_MAX = 0.45;
const CROSS_MAX = 1.1;
export const AGENT_R = 0.28;

/** Gehweg-Graph aus dem Straßennetz */
export function buildWalkGraph(): WalkNode[] {
  const nodes: WalkNode[] = [];
  const idOf = new Map<string, number>();
  for (const n of ROAD_NODES)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const id = nodes.length;
        idOf.set(`${n.id}|${sx}|${sz}`, id);
        nodes.push({ id, x: n.x + sx * WALK_LINE, z: n.z + sz * WALK_LINE, edges: [] });
      }
  const link = (a: number, b: number, crossing: boolean) => {
    const len = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    nodes[a].edges.push({ to: b, len, crossing });
    nodes[b].edges.push({ to: a, len, crossing });
  };
  const key = (id: string, sx: number, sz: number) => idOf.get(`${id}|${sx}|${sz}`)!;
  // entlang der Gehwege
  for (const e of ROAD_EDGES) {
    if (e.axis === 'x') for (const sz of [-1, 1]) link(key(e.a, 1, sz), key(e.b, -1, sz), false);
    else for (const sx of [-1, 1]) link(key(e.a, sx, 1), key(e.b, sx, -1), false);
  }
  // an jeder Kreuzung: Wechsel der Straßenseite (Zebrastreifen, wo ein Straßenarm ist; sonst Gehweg am Stadtrand)
  const minX = STREETS_X[0].x;
  const maxX = STREETS_X.at(-1)!.x;
  const minZ = STREETS_Z[0].z;
  const maxZ = STREETS_Z.at(-1)!.z;
  for (const n of ROAD_NODES) {
    for (const sx of [-1, 1]) {
      // über die Ost-West-Straße (Arm in Richtung sx vorhanden?)
      const arm = sx < 0 ? n.x > minX : n.x < maxX;
      link(key(n.id, sx, -1), key(n.id, sx, 1), arm);
    }
    for (const sz of [-1, 1]) {
      const arm = sz < 0 ? n.z > minZ : n.z < maxZ;
      link(key(n.id, -1, sz), key(n.id, 1, sz), arm);
    }
  }
  return nodes;
}

/** Kürzeste Wege (Dijkstra) – liefert die Knotenfolge ohne den Start */
export function walkPath(nodes: WalkNode[], from: number, to: number): number[] {
  if (from === to) return [];
  const dist = new Float64Array(nodes.length).fill(Infinity);
  const prev = new Int32Array(nodes.length).fill(-1);
  const done = new Uint8Array(nodes.length);
  dist[from] = 0;
  for (;;) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && dist[i] < best) (best = dist[i]), (u = i);
    if (u < 0 || u === to) break;
    done[u] = 1;
    for (const e of nodes[u].edges) {
      const d = dist[u] + e.len + (e.crossing ? 6 : 0);
      if (d < dist[e.to]) {
        dist[e.to] = d;
        prev[e.to] = u;
      }
    }
  }
  if (prev[to] < 0) return [];
  const path: number[] = [];
  for (let n = to; n !== from; n = prev[n]) path.unshift(n);
  return path;
}

// ------------------------------------------------------------------ Hindernisraster
export class RectGrid {
  private readonly cells = new Map<number, Rect[]>();
  constructor(
    rects: Rect[],
    private readonly cell = 8,
  ) {
    for (const r of rects)
      for (let i = Math.floor(r.minX / cell); i <= Math.floor(r.maxX / cell); i++)
        for (let j = Math.floor(r.minZ / cell); j <= Math.floor(r.maxZ / cell); j++) {
          const k = (i + 4096) * 8192 + (j + 4096);
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(r);
        }
  }
  near(x: number, z: number, r: number, out: Rect[]): Rect[] {
    out.length = 0;
    const c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const l = this.cells.get((i + 4096) * 8192 + (j + 4096));
        if (l) for (const q of l) if (!out.includes(q)) out.push(q);
      }
    return out;
  }
}

/** Abstand Punkt → Rechteck und nächster Punkt */
function closest(r: Rect, x: number, z: number): { d: number; nx: number; nz: number; inside: boolean } {
  const qx = Math.max(r.minX, Math.min(x, r.maxX));
  const qz = Math.max(r.minZ, Math.min(z, r.maxZ));
  const dx = x - qx;
  const dz = z - qz;
  const d = Math.hypot(dx, dz);
  if (d > 1e-6) return { d, nx: dx / d, nz: dz / d, inside: false };
  // innen: kürzester Weg hinaus
  const l = x - r.minX;
  const rr = r.maxX - x;
  const b = z - r.minZ;
  const f = r.maxZ - z;
  const m = Math.min(l, rr, b, f);
  if (m === l) return { d: -l, nx: -1, nz: 0, inside: true };
  if (m === rr) return { d: -rr, nx: 1, nz: 0, inside: true };
  if (m === b) return { d: -b, nx: 0, nz: -1, inside: true };
  return { d: -f, nx: 0, nz: 1, inside: true };
}

// ------------------------------------------------------------------ Passanten
export type AgentState = 'walk' | 'wait' | 'idle';

export interface Agent {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Blickrichtung (rad, Three.js-Drehung um Y: Blick −Z bei 0) */
  yaw: number;
  /** Wunschtempo (m/s) */
  desired: number;
  /** aktuelle Geschwindigkeit (m/s) */
  speed: number;
  /** eigene Spur (seitlicher Versatz im Gehbereich, rechts positiv) */
  lane: number;
  /** vorheriger Knoten und Wegrest (nächster Knoten zuerst) */
  from: number;
  path: number[];
  goal: number;
  state: AgentState;
  /** Restzeit für wait/idle */
  timer: number;
  /** Ausweichschritt (Richtung, Restzeit) */
  side: { x: number; z: number; t: number } | null;
  /** Überwachung: bester Abstand zum Wegpunkt, Zeit ohne Fortschritt, Eskalationsstufe */
  best: number;
  noProgress: number;
  level: number;
  /** wartet auf die Spielfigur (zählt nicht als festsitzen) */
  yielding: boolean;
  /** überquert gerade die Fahrbahn */
  crossing: boolean;
  /** Ziel-Gewicht: Joggende laufen weite Runden */
  roamer: boolean;
}

export interface CrowdEnv {
  player?: { x: number; z: number } | null;
  /** Fahrzeuge (Lage, Fahrtrichtung) für Zebrastreifen */
  cars?: { x: number; z: number; dx: number; dz: number }[];
}

export interface CrowdStats {
  /** Anzahl der Eskalationen (Ausweichschritt, Neuplanung, Umsetzen) */
  sidesteps: number;
  replans: number;
  relocations: number;
}

/** Bereich vor dem Firmengelände (Gehweg der Gewerbestraße + Einfahrt) – höchstens zwei Passanten, niemand bleibt stehen */
export const COMPANY_FRONT: Rect = { minX: FOOTPRINT.minX - 6, maxX: FOOTPRINT.maxX + 6, minZ: COMPANY_GROUNDS.driveway.minZ - 3.5, maxZ: COMPANY_GROUNDS.forecourt.maxZ + 1 };
const inRect = (r: Rect, x: number, z: number, pad = 0) => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad;

export class CrowdSim {
  readonly nodes: WalkNode[];
  readonly agents: Agent[] = [];
  readonly stats: CrowdStats = { sidesteps: 0, replans: 0, relocations: 0 };
  private readonly grid: RectGrid;
  private readonly tmp: Rect[] = [];
  private nextId = 1;
  /** Kanten (a<b) als Liste für das Verteilen */
  private readonly edgeList: { a: number; b: number; len: number; crossing: boolean }[] = [];

  constructor(
    obstacles: Rect[],
    private readonly rnd: () => number = Math.random,
    nodes?: WalkNode[],
  ) {
    this.nodes = nodes ?? buildWalkGraph();
    this.grid = new RectGrid(obstacles);
    for (const n of this.nodes) for (const e of n.edges) if (n.id < e.to) this.edgeList.push({ a: n.id, b: e.to, len: e.len, crossing: e.crossing });
  }

  // ---------------------------------------------------------------- Erzeugen / Verteilen
  /** Freie Stelle auf einem Gehweg im Abstand minD…maxD um (px, pz); null, wenn keine passt */
  findSpot(px: number, pz: number, minD: number, maxD: number, spacing = 6): { x: number; z: number; a: number; b: number } | null {
    // nur Gehwegkanten in Reichweite auslosen (die Stadt ist groß – sonst trifft der Zufall selten eine nahe Kante)
    const near = this.edgeList.filter((e) => {
      if (e.crossing) return false;
      const A = this.nodes[e.a];
      const B = this.nodes[e.b];
      const dx = Math.max(Math.min(A.x, B.x) - px, 0, px - Math.max(A.x, B.x));
      const dz = Math.max(Math.min(A.z, B.z) - pz, 0, pz - Math.max(A.z, B.z));
      return Math.hypot(dx, dz) <= maxD;
    });
    if (!near.length) return null;
    for (let k = 0; k < 80; k++) {
      const e = near[Math.floor(this.rnd() * near.length)];
      const A = this.nodes[e.a];
      const B = this.nodes[e.b];
      const t = 0.08 + this.rnd() * 0.84;
      const x = A.x + (B.x - A.x) * t;
      const z = A.z + (B.z - A.z) * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < minD || d > maxD) continue;
      if (inRect(COMPANY_FRONT, x, z, 4)) continue;
      if (this.agents.some((o) => Math.hypot(o.x - x, o.z - z) < spacing)) continue;
      if (this.blocked(x, z, AGENT_R + 0.05)) continue;
      return { x, z, a: e.a, b: e.b };
    }
    return null;
  }

  private blocked(x: number, z: number, r: number): boolean {
    for (const q of this.grid.near(x, z, r + 0.5, this.tmp)) if (closest(q, x, z).d < r) return true;
    return false;
  }

  /** Passant hinzufügen (in der Nähe von px/pz) */
  spawn(px: number, pz: number, opts: { desired?: number; roamer?: boolean; minD?: number; maxD?: number } = {}): Agent | null {
    const spot = this.findSpot(px, pz, opts.minD ?? 8, opts.maxD ?? 70) ?? this.findSpot(px, pz, 4, 140, 3);
    if (!spot) return null;
    const dirB = this.rnd() < 0.5;
    const a: Agent = {
      id: this.nextId++,
      x: spot.x,
      z: spot.z,
      vx: 0,
      vz: 0,
      yaw: 0,
      desired: opts.desired ?? 1.05 + this.rnd() * 0.4,
      speed: 0,
      lane: (this.rnd() - 0.5) * 2 * LANE_MAX * 0.8,
      from: dirB ? spot.a : spot.b,
      path: [dirB ? spot.b : spot.a],
      goal: dirB ? spot.b : spot.a,
      state: 'walk',
      timer: 0,
      side: null,
      best: Infinity,
      noProgress: 0,
      level: 0,
      yielding: false,
      crossing: false,
      roamer: !!opts.roamer,
    };
    this.agents.push(a);
    this.newGoal(a);
    const n = this.nodes[a.path[0] ?? a.from];
    a.yaw = Math.atan2(-(n.x - a.x), -(n.z - a.z));
    return a;
  }

  remove(a: Agent): void {
    const i = this.agents.indexOf(a);
    if (i >= 0) this.agents.splice(i, 1);
  }

  /** Auf einen freien Gehweg in der Nähe von px/pz umsetzen (außer Sicht: minD…maxD) */
  relocate(a: Agent, px: number, pz: number, minD = 40, maxD = 85): boolean {
    const others = this.agents;
    const i = others.indexOf(a);
    if (i >= 0) others.splice(i, 1);
    const spot = this.findSpot(px, pz, minD, maxD) ?? this.findSpot(px, pz, 20, 140, 3);
    if (i >= 0) others.splice(i, 0, a);
    if (!spot) return false;
    a.x = spot.x;
    a.z = spot.z;
    a.vx = a.vz = a.speed = 0;
    a.from = spot.a;
    a.path = [spot.b];
    a.state = 'walk';
    a.side = null;
    a.level = 0;
    a.noProgress = 0;
    a.best = Infinity;
    a.crossing = false;
    this.newGoal(a);
    this.stats.relocations++;
    return true;
  }

  /** Neues Ziel: ein anderer Knoten in 40–260 m Entfernung (nicht am Firmengelände), Weg dorthin */
  newGoal(a: Agent): void {
    const start = a.path[0] ?? a.from;
    const s = this.nodes[start];
    let goal = -1;
    for (let k = 0; k < 30; k++) {
      const n = this.nodes[Math.floor(this.rnd() * this.nodes.length)];
      const d = Math.hypot(n.x - s.x, n.z - s.z);
      if (n.id === start || d < (a.roamer ? 120 : 40) || d > (a.roamer ? 420 : 260)) continue;
      if (inRect(COMPANY_FRONT, n.x, n.z, 2)) continue;
      goal = n.id;
      break;
    }
    if (goal < 0) goal = s.edges[Math.floor(this.rnd() * s.edges.length)].to;
    a.goal = goal;
    const rest = walkPath(this.nodes, start, goal);
    a.path = a.path.length ? [a.path[0], ...rest] : rest;
    if (!a.path.length) a.path = [goal];
    a.best = Infinity;
  }

  /** Anzahl Passanten im Bereich vor dem Firmengelände */
  companyFrontCount(): number {
    return this.agents.filter((a) => inRect(COMPANY_FRONT, a.x, a.z)).length;
  }

  /** Passanten auf der Fahrbahn (Zebrastreifen) – Hindernisse für den Verkehr */
  crossingObstacles(): { x: number; z: number; r: number }[] {
    return this.agents.filter((a) => a.crossing).map((a) => ({ x: a.x, z: a.z, r: 0.6 }));
  }

  // ---------------------------------------------------------------- Simulation
  /** Zielpunkt des aktuellen Abschnitts mit Spurversatz (rechts der Gehrichtung) */
  private target(a: Agent): { x: number; z: number; dx: number; dz: number; len: number; crossing: boolean } {
    const A = this.nodes[a.from];
    const B = this.nodes[a.path[0]];
    let dx = B.x - A.x;
    let dz = B.z - A.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const crossing = A.edges.find((e) => e.to === B.id)?.crossing ?? false;
    // rechts der Gehrichtung = (−dz, dx) (wie Fahrspuren), Spur auf den Gehbereich begrenzt
    const lane = Math.max(-LANE_MAX, Math.min(LANE_MAX, a.lane + 0.18));
    return { x: B.x - dz * lane, z: B.z + dx * lane, dx, dz, len, crossing };
  }

  /** Querabstand zur Abschnittslinie (rechts positiv) */
  private lateral(a: Agent): { lat: number; along: number } {
    const A = this.nodes[a.from];
    const B = this.nodes[a.path[0]];
    const dx = B.x - A.x;
    const dz = B.z - A.z;
    const len = Math.hypot(dx, dz) || 1;
    const rx = a.x - A.x;
    const rz = a.z - A.z;
    return { lat: (rx * -dz + rz * dx) / len, along: (rx * dx + rz * dz) / len };
  }

  /** Nähert sich ein Fahrzeug dem Zebrastreifen von a nach b? */
  private carsNear(a: Agent, env: CrowdEnv): boolean {
    if (!env.cars?.length) return false;
    const A = this.nodes[a.from];
    const B = this.nodes[a.path[0]];
    const mx = (A.x + B.x) / 2;
    const mz = (A.z + B.z) / 2;
    // Straße verläuft quer zur Gehrichtung
    const gx = B.x - A.x;
    const gz = B.z - A.z;
    const along = Math.abs(gx) > Math.abs(gz) ? 'z' : 'x'; // Straßenachse
    for (const c of env.cars) {
      const dAlong = along === 'x' ? c.x - mx : c.z - mz;
      const dAcross = along === 'x' ? c.z - mz : c.x - mx;
      if (Math.abs(dAcross) > HALF + 0.5) continue;
      if (Math.abs(dAlong) < 3.5) return true; // steht/fährt gerade auf dem Überweg
      // fährt auf den Überweg zu?
      const v = along === 'x' ? c.dx : c.dz;
      if (Math.abs(dAlong) < 22 && Math.sign(v) === -Math.sign(dAlong)) return true;
    }
    return false;
  }

  /** Führt der Abschnitt a → b am Firmengelände vorbei? */
  private passesFront(a: number, b: number): boolean {
    const A = this.nodes[a];
    const B = this.nodes[b];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      if (inRect(COMPANY_FRONT, A.x + (B.x - A.x) * t, A.z + (B.z - A.z) * t)) return true;
    }
    return false;
  }

  /** Passanten, deren aktueller Abschnitt am Firmengelände vorbeiführt */
  private frontTraffic(except?: Agent): number {
    return this.agents.filter((o) => o !== except && o.path.length && this.passesFront(o.from, o.path[0])).length;
  }

  step(dt: number, env: CrowdEnv = {}): void {
    const p = env.player ?? null;
    for (const a of this.agents) {
      if (!a.path.length) this.newGoal(a);
      const T = this.target(a);
      // Abschnitt erreicht → nächster Knoten
      const dT = Math.hypot(T.x - a.x, T.z - a.z);
      if (dT < 0.7 && a.state !== 'idle') {
        a.from = a.path.shift()!;
        a.crossing = false;
        a.best = Infinity;
        a.noProgress = 0;
        if (!a.path.length) this.newGoal(a);
        // vor dem Firmengelände höchstens zwei Passanten gleichzeitig – sonst anderer Weg
        if (this.passesFront(a.from, a.path[0]) && this.frontTraffic(a) >= 2) {
          const alt = this.nodes[a.from].edges.filter((e) => !this.passesFront(a.from, e.to));
          if (alt.length) {
            a.path = [alt[Math.floor(this.rnd() * alt.length)].to];
            this.newGoal(a);
          }
        }
        continue;
      }
      // Zebrastreifen: am Bordstein warten, bis die Fahrbahn frei ist
      if (T.crossing && !a.crossing) {
        const { along } = this.lateral(a);
        if (along > 0.3 && along < 1.4) {
          if (this.carsNear(a, env)) {
            a.state = 'wait';
            a.timer = 0.5;
          } else {
            a.crossing = true;
            if (a.state === 'wait') a.state = 'walk';
          }
        }
      }
      if (a.state === 'wait' && T.crossing && !a.crossing) {
        a.timer -= dt;
        if (a.timer <= 0) a.state = 'walk';
        this.brake(a, dt);
        this.resolve(a);
        a.best = Infinity;
        a.noProgress = 0;
        continue;
      }
      if (a.state === 'idle') {
        a.timer -= dt;
        // niemand bleibt vor dem Firmengelände stehen
        if (a.timer <= 0 || inRect(COMPANY_FRONT, a.x, a.z)) a.state = 'walk';
        this.brake(a, dt);
        this.resolve(a);
        a.best = Infinity;
        a.noProgress = 0;
        continue;
      }
      // -------- Wunschrichtung
      let wx = T.x - a.x;
      let wz = T.z - a.z;
      const wl = Math.hypot(wx, wz) || 1;
      wx /= wl;
      wz /= wl;
      let want = a.desired;
      // Querführung: zurück in den Gehbereich
      const { lat } = this.lateral(a);
      const maxLat = T.crossing ? CROSS_MAX : LANE_MAX + 0.1;
      if (Math.abs(lat) > maxLat) {
        const k = (Math.abs(lat) - maxLat) * 2 * -Math.sign(lat);
        wx += -T.dz * k;
        wz += T.dx * k;
      }
      // Ausweichschritt (Stufe 1)
      if (a.side) {
        wx += a.side.x * 1.4;
        wz += a.side.z * 1.4;
        a.side.t -= dt;
        if (a.side.t <= 0) a.side = null;
      }
      // -------- andere Passanten: Abstand halten, bei Gegenverkehr nach rechts
      for (const o of this.agents) {
        if (o === a) continue;
        const dx = a.x - o.x;
        const dz = a.z - o.z;
        const d = Math.hypot(dx, dz);
        if (d > 2.4 || d < 1e-6) continue;
        const ahead = -(dx * wx + dz * wz); // >0: o liegt vor a
        if (d < 1.1) {
          const k = ((1.1 - d) / 1.1) * 2.2;
          wx += (dx / d) * k;
          wz += (dz / d) * k;
        }
        if (ahead > 0 && ahead < 2.4) {
          const lateralO = -dx * -wz + -dz * wx; // o rechts (+) / links (−) der Gehrichtung
          const facing = o.vx * wx + o.vz * wz < -0.2;
          if (Math.abs(lateralO) < 0.75) {
            // nach rechts ausweichen (bei Entgegenkommenden) bzw. vorbeiziehen/abbremsen
            const s = facing ? 1 : lateralO > 0 ? -1 : 1;
            const px = -wz * s * 0.9;
            const pz = wx * s * 0.9;
            wx += px;
            wz += pz;
            if (!facing && o.speed < a.desired * 0.8) want = Math.min(want, Math.max(o.speed, 0.4));
          }
        }
      }
      // -------- Spielfigur: warten oder seitlich vorbei
      a.yielding = false;
      if (p) {
        const dx = a.x - p.x;
        const dz = a.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.2) {
          const ahead = -(dx * wx + dz * wz);
          const lateralP = -dx * -wz + -dz * wx;
          if (ahead > 0 && ahead < 1.6 && Math.abs(lateralP) < 0.6) {
            // dicht vor der Figur: kurz warten, dann seitlich vorbei
            a.yielding = true;
            want = Math.min(want, 0.25);
            const s = lateralP > 0 ? -1 : 1;
            const px = -wz * s * 1.2;
            const pz = wx * s * 1.2;
            wx += px;
            wz += pz;
          }
          if (d < 0.9) {
            wx += (dx / Math.max(d, 1e-3)) * 1.5;
            wz += (dz / Math.max(d, 1e-3)) * 1.5;
          }
        }
      }
      // -------- Hindernisse: Abstoßung + Gleiten entlang der Kante
      for (const q of this.grid.near(a.x, a.z, 1.6, this.tmp)) {
        const c = closest(q, a.x, a.z);
        const range = AGENT_R + 0.55;
        if (c.d > range) continue;
        const k = ((range - Math.max(0, c.d)) / range) * 2.5;
        wx += c.nx * k;
        wz += c.nz * k;
        // Gleitrichtung: Tangente, die der Wunschrichtung am nächsten liegt
        const tx = -c.nz;
        const tz = c.nx;
        const s = tx * wx + tz * wz >= 0 ? 1 : -1;
        wx += tx * s * k * 0.6;
        wz += tz * s * k * 0.6;
      }
      const l = Math.hypot(wx, wz) || 1;
      wx /= l;
      wz /= l;
      // -------- Beschleunigen/Drehen (weich, keine Sprünge)
      const tvx = wx * want;
      const tvz = wz * want;
      const acc = 2.2 * dt;
      const dvx = tvx - a.vx;
      const dvz = tvz - a.vz;
      const dv = Math.hypot(dvx, dvz);
      if (dv > acc) {
        a.vx += (dvx / dv) * acc;
        a.vz += (dvz / dv) * acc;
      } else {
        a.vx = tvx;
        a.vz = tvz;
      }
      a.x += a.vx * dt;
      a.z += a.vz * dt;
      this.resolve(a);
      a.speed = Math.hypot(a.vx, a.vz);
      if (a.speed > 0.08) {
        const yaw = Math.atan2(-a.vx, -a.vz);
        let dy = yaw - a.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        a.yaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * 4.5);
      }
      // -------- Fortschritt überwachen (Festsitzen erkennen)
      const dNow = Math.hypot(T.x - a.x, T.z - a.z);
      if (dNow < a.best - 0.25) {
        a.best = dNow;
        a.noProgress = 0;
        a.level = 0;
      } else if (!a.yielding) {
        a.noProgress += dt;
      }
      if (a.noProgress > 2.5) {
        a.noProgress = 0;
        a.best = dNow;
        a.level++;
        if (a.level === 1) {
          // Stufe 1: Ausweichschritt nach rechts bzw. links und Spurwechsel
          const s = this.rnd() < 0.5 ? 1 : -1;
          a.side = { x: -wz * s, z: wx * s, t: 1.2 };
          a.lane = -a.lane;
          this.stats.sidesteps++;
        } else if (a.level === 2) {
          // Stufe 2: neuer Weg zu einem neuen Ziel (vom nächsten Knoten aus)
          this.replanFromNearest(a);
          this.stats.replans++;
        } else if (p) {
          // Stufe 3: auf einen freien Gehweg umsetzen
          this.relocate(a, p.x, p.z);
        } else {
          this.relocate(a, a.x, a.z, 10, 120);
        }
      }
    }
  }

  private brake(a: Agent, dt: number): void {
    const k = Math.max(0, 1 - dt * 4);
    a.vx *= k;
    a.vz *= k;
    a.speed = Math.hypot(a.vx, a.vz);
    a.x += a.vx * dt;
    a.z += a.vz * dt;
  }

  /** Neuer Weg ab dem nächstgelegenen Knoten */
  private replanFromNearest(a: Agent): void {
    let best = 0;
    let bd = Infinity;
    for (const n of this.nodes) {
      const d = Math.hypot(n.x - a.x, n.z - a.z);
      if (d < bd) (bd = d), (best = n.id);
    }
    // Abschnitt: vom aktuellen Standort direkt zum nächsten Knoten (dann weiter zum neuen Ziel)
    const n = this.nodes[best];
    const fromCandidates = n.edges.map((e) => e.to);
    a.from = fromCandidates.length ? fromCandidates.reduce((m, id) => (Math.hypot(this.nodes[id].x - a.x, this.nodes[id].z - a.z) < Math.hypot(this.nodes[m].x - a.x, this.nodes[m].z - a.z) ? id : m), fromCandidates[0]) : best;
    a.path = [best];
    a.crossing = false;
    a.lane = (this.rnd() - 0.5) * LANE_MAX;
    this.newGoal(a);
  }

  /** Harte Kollision: aus Hindernissen und anderen Passanten herausschieben */
  private resolve(a: Agent): void {
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (const q of this.grid.near(a.x, a.z, AGENT_R + 0.3, this.tmp)) {
        const c = closest(q, a.x, a.z);
        if (c.d >= AGENT_R) continue;
        const push = AGENT_R - c.d + 0.001;
        a.x += c.nx * push;
        a.z += c.nz * push;
        moved = true;
      }
      if (!moved) break;
    }
    for (const o of this.agents) {
      if (o === a) continue;
      const dx = a.x - o.x;
      const dz = a.z - o.z;
      const d = Math.hypot(dx, dz);
      const min = AGENT_R * 2;
      if (d >= min) continue;
      if (d < 1e-6) {
        a.x += 0.05;
        continue;
      }
      const push = (min - d) / 2;
      a.x += (dx / d) * push;
      a.z += (dz / d) * push;
      o.x -= (dx / d) * push;
      o.z -= (dz / d) * push;
    }
  }

  /** Kürzester Abstand eines Passanten zu einem Hindernis (Tests) */
  obstacleClearance(a: Agent): number {
    let m = Infinity;
    for (const q of this.grid.near(a.x, a.z, 2, this.tmp)) m = Math.min(m, closest(q, a.x, a.z).d);
    return m;
  }

  /** Darf hier jemand stehen bleiben (Pause, Telefonat, Gespräch)? Nicht vor Eingängen/Einfahrten/auf der Fahrbahn */
  quietSpot(a: Agent): boolean {
    if (a.crossing || inRect(COMPANY_FRONT, a.x, a.z, 3)) return false;
    const T = this.target(a);
    if (T.crossing) return false;
    const { along } = this.lateral(a);
    // nicht direkt an Ecken (dort kreuzen Wege)
    return along > 5 && Math.hypot(T.x - a.x, T.z - a.z) > 5;
  }
}
