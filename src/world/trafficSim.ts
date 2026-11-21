import { CONNECTIONS, LANES, SIGNALS, signalState, type Signal } from '@/data/traffic';

/**
 * KI-VERKEHR (Außenwelt A5) – Übertragung von `godot/scripts/world/traffic.gd`, rein und ohne Three.js (in Node
 * getestet). Fahrzeuge fahren kinematisch entlang der Spuren und Abbiegewege des Verkehrsnetzes (`src/data/traffic.ts`):
 *  - Abstand halten nach dem Intelligent Driver Model (IDM),
 *  - Ampeln (zwei Phasen je Kreuzung; Gelb: anhalten, wenn möglich), Vorrang geradeaus/rechts vor links,
 *  - Einfahrt in die Kreuzung nur, wenn alle Konfliktwege frei sind und dahinter Platz ist; die Kreuzung wird im
 *    Moment der Entscheidung reserviert (kein Wettlauf zweier Fahrzeuge), wartende Linksabbieger räumen bei Gelb,
 *    wer lange wartet, fährt, sobald die Kreuzung frei ist (kein Aushungern),
 *  - Hindernisse (Spielfigur, Firmenfahrzeuge): bremsen oder nach links ausweichen, wenn der Gegenverkehr frei ist.
 * Koordinaten: (x, z) wie die Welt; rechts von der Fahrtrichtung t ist (−t.z, t.x).
 */

export const CAR_L = 4.3;
export const CAR_W = 1.8;
const S0 = 2.5;
const T_HEAD = 1.3;
const A_MAX = 2.0;
const B_COMF = 3.0;
const B_MAX = 7.5;
const LOOK = 45;

type V2 = { x: number; z: number };
export interface Obstacle {
  x: number;
  z: number;
  r: number;
  /** eigenes Fahrzeug (haltender Lieferwagen) – für sich selbst kein Hindernis */
  owner?: number;
}

export class Seg {
  cars: Car[] = [];
  /** Abbiegeweg: belegt ab der Entscheidung bis das Heck die Kreuzung verlassen hat */
  occupants: Car[] = [];
  readonly cum: number[] = [];
  readonly length: number;
  // Spur
  toNode = '';
  axis: 'x' | 'z' = 'x';
  outs: Seg[] = [];
  opposite: Seg | null = null;
  // Abbiegeweg
  node = '';
  turn: 'straight' | 'right' | 'left' = 'straight';
  fromLane: Seg | null = null;
  toLane: Seg | null = null;
  conflicts: Seg[] = [];
  yieldTo: Seg[] = [];

  constructor(
    readonly id: string,
    readonly isLane: boolean,
    readonly pts: V2[],
    readonly speed: number,
  ) {
    this.cum.push(0);
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    this.length = this.cum.at(-1)!;
  }

  point(s: number): V2 {
    s = Math.max(0, Math.min(this.length, s));
    let i = 1;
    while (i < this.pts.length - 1 && this.cum[i] < s) i++;
    const l = this.cum[i] - this.cum[i - 1];
    const t = l < 1e-6 ? 0 : (s - this.cum[i - 1]) / l;
    const a = this.pts[i - 1];
    const b = this.pts[i];
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }

  tangent(s: number): V2 {
    const a = this.point(Math.max(0, s - 0.6));
    const b = this.point(Math.min(this.length, s + 0.6));
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    return l > 1e-5 ? { x: (b.x - a.x) / l, z: (b.z - a.z) / l } : { x: 0, z: 1 };
  }
}

export class Car {
  next: Seg | null = null;
  lateral = 0;
  lateralTarget = 0;
  pos: V2 = { x: 0, z: 0 };
  dir: V2 = { x: 0, z: 1 };
  traveled = 0;
  stoppedFor = 0;
  maxWait = 0;
  block = '';
  committed = false;
  leaving: Seg | null = null;
  /** Lieferfahrzeug: hält gelegentlich am Fahrbahnrand (Warnblinker), Nachfolgende überholen bei freier Gegenspur */
  delivery = false;
  /** geplanter Haltepunkt auf dem aktuellen Fahrstreifen (−1 = keiner) */
  stopS = -1;
  /** verbleibende Haltezeit (s); > 0 = steht mit Warnblinker */
  stopLeft = 0;
  /** Pause bis zum nächsten möglichen Halt (s) */
  stopCooldown = 20;
  private stopLane: Seg | null = null;
  get hazard(): boolean {
    return this.stopLeft > 0;
  }
  /** Halt planen (einmal je Fahrstreifen prüfen) */
  planStop(rnd: () => number): void {
    if (!this.delivery || !this.seg.isLane || this.stopLane === this.seg || this.stopS >= 0 || this.stopLeft > 0 || this.stopCooldown > 0) return;
    this.stopLane = this.seg;
    if (this.seg.length < 70 || this.s > 15 || rnd() > 0.45) return;
    this.stopS = this.s + 22 + rnd() * (this.seg.length - this.s - 60);
  }
  constructor(
    readonly idx: number,
    public seg: Seg,
    public s: number,
    public v: number,
    readonly color: number,
  ) {}
}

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

const CAR_COLORS = [0xc8ccd0, 0x2b2f36, 0x8a1c1c, 0x1f4e8c, 0xe6e6e6, 0x4b5d3a, 0xb8862b, 0x5a6470];

export class TrafficSim {
  readonly lanes = new Map<string, Seg>();
  readonly conns = new Map<string, Seg>();
  readonly signals = new Map<string, Signal>();
  readonly cars: Car[] = [];
  time = 0;
  redViolations = 0;
  /** liefert Hindernisse (Spielfigur, Firmenfahrzeuge) */
  obstacles: () => Obstacle[] = () => [];
  private readonly rnd: () => number;
  /** eigener Zufall für Lieferhalte (verändert die übrige Simulation nicht) */
  private readonly stopRnd: () => number;

  constructor(count: number, seed = 4711) {
    this.rnd = mulberry32(seed);
    this.stopRnd = mulberry32(seed + 977);
    for (const l of LANES) {
      const sg = new Seg(l.id, true, [l.start, l.end], l.speed);
      sg.toNode = l.to;
      sg.axis = l.axis;
      this.lanes.set(l.id, sg);
    }
    for (const l of LANES) {
      const other = l.id.endsWith('+') ? `${l.id.slice(0, -1)}-` : `${l.id.slice(0, -1)}+`;
      this.lanes.get(l.id)!.opposite = this.lanes.get(other) ?? null;
    }
    for (const c of CONNECTIONS) {
      const sg = new Seg(c.id, false, c.points, c.speed);
      sg.node = c.node;
      sg.turn = c.turn;
      sg.fromLane = this.lanes.get(c.fromLane)!;
      sg.toLane = this.lanes.get(c.toLane)!;
      sg.fromLane.outs.push(sg);
      this.conns.set(c.id, sg);
    }
    for (const c of CONNECTIONS) {
      const sg = this.conns.get(c.id)!;
      sg.conflicts = c.conflicts.map((k) => this.conns.get(k)!);
      sg.yieldTo = c.yieldTo.map((k) => this.conns.get(k)!);
    }
    for (const s of SIGNALS) this.signals.set(s.node, s);
    this.spawn(count);
  }

  signalState(node: string, axis: 'x' | 'z', t = this.time): 'green' | 'yellow' | 'red' | 'none' {
    const sig = this.signals.get(node);
    return sig ? signalState(sig, axis, t) : 'none';
  }

  private spawn(count: number): void {
    const list = [...this.lanes.values()];
    let tries = 0;
    while (this.cars.length < count && tries < count * 40) {
      tries++;
      const sg = list[Math.floor(this.rnd() * list.length)];
      const s = 6 + this.rnd() * (sg.length - 18);
      if (sg.cars.some((c) => Math.abs(c.s - s) < 14)) continue;
      const car = new Car(this.cars.length, sg, s, sg.speed * (0.4 + this.rnd() * 0.5), CAR_COLORS[Math.floor(this.rnd() * CAR_COLORS.length)]);
      car.next = this.pickNext(sg);
      sg.cars.push(car);
      this.cars.push(car);
      this.place(car);
    }
  }

  private pickNext(lane: Seg): Seg | null {
    if (!lane.outs.length) return null;
    const w = lane.outs.map((o) => (o.turn === 'straight' ? 0.5 : 0.25));
    let r = this.rnd() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < lane.outs.length; i++) {
      r -= w[i];
      if (r <= 0) return lane.outs[i];
    }
    return lane.outs[0];
  }

  /** Darf das Fahrzeug jetzt in den Abbiegeweg einfahren? */
  private permitted(car: Car, c: Seg, toLine: number): boolean {
    const st = this.signalState(car.seg.toNode, car.seg.axis);
    if (st === 'red') return void (car.block = 'rot'), false;
    const waitingLeft = c.turn === 'left' && toLine < 1.5 && car.stoppedFor > 2;
    if (st === 'yellow' && !waitingLeft && (car.v * car.v) / (2 * B_COMF * 1.4) < toLine) return void (car.block = 'gelb'), false;
    for (const k of c.conflicts) if (k.occupants.length) return void (car.block = `Konflikt ${k.id}`), false;
    const patient = car.stoppedFor > 15 && toLine < 1.5;
    if (!patient) {
      for (const y of c.yieldTo) {
        const lane = y.fromLane!;
        if (this.signalState(lane.toNode, lane.axis) === 'red') continue;
        for (const o of lane.cars) {
          if (o.next === y && o.v > 1) {
            const d = lane.length - o.s;
            if (d < Math.max(18, o.v * 3.5)) return void (car.block = `Vorrang ${y.id}`), false;
          }
        }
      }
    }
    for (const o of c.toLane!.cars) if (o.s < CAR_L + S0 + 2) return void (car.block = 'kein Platz'), false;
    for (const o of c.cars) if (o.s < CAR_L + 1) return void (car.block = 'Vordermann'), false;
    car.block = '';
    return true;
  }

  /** Abstand zum Vordermann (über bis zu zwei Folgeabschnitte) und dessen Geschwindigkeit */
  private leader(car: Car): [number, number] {
    let best = Infinity;
    let bestV = 0;
    for (const o of car.seg.cars) {
      if (o !== car && !o.hazard && o.s > car.s && o.s - car.s < best) {
        best = o.s - car.s;
        bestV = o.v;
      }
    }
    if (best < Infinity) return [best - CAR_L, bestV];
    let offset = car.seg.length - car.s;
    let nxt: Seg | null = car.seg.isLane ? car.next : car.seg.toLane;
    for (let k = 0; k < 2; k++) {
      if (!nxt || offset > LOOK) break;
      let m = Infinity;
      let mv = 0;
      for (const o of nxt.cars) {
        if (o !== car && !o.hazard && o.s < m) {
          m = o.s;
          mv = o.v;
        }
      }
      if (m < Infinity) return [offset + m - CAR_L, mv];
      offset += nxt.length;
      nxt = nxt.isLane ? null : nxt.toLane;
    }
    return [Infinity, 0];
  }

  private oncomingFree(lane: Seg, s: number): boolean {
    if (!lane.opposite) return false;
    const opp = lane.length - s;
    return !lane.opposite.cars.some((o) => Math.abs(o.s - opp) < 40);
  }

  /** Hindernisse voraus: Abstand oder ∞; setzt ggf. eine Ausweichbewegung nach links */
  private obstacle(car: Car, obstacles: Obstacle[]): number {
    const relevant = obstacles.filter((o) => o.owner !== car.idx && Math.hypot(o.x - car.pos.x, o.z - car.pos.z) < LOOK + 6);
    if (!relevant.length) {
      const t = car.lateralTarget;
      car.lateralTarget = Math.abs(t) <= 0.05 ? 0 : t - Math.sign(t) * 0.05;
      return Infinity;
    }
    let best = Infinity;
    let wantLat = 0;
    const step = 1.5;
    let d = 0;
    let sg: Seg | null = car.seg;
    let s = car.s;
    let nxt: Seg | null = car.seg.isLane ? car.next : car.seg.toLane;
    while (d < LOOK && sg) {
      if (s > sg.length) {
        s -= sg.length;
        sg = nxt;
        if (!sg) break;
        nxt = sg.isLane ? null : sg.toLane;
      }
      const p = sg.point(s);
      const t = sg.tangent(s);
      for (const o of relevant) {
        const rx = o.x - p.x;
        const rz = o.z - p.z;
        const along = rx * t.x + rz * t.z;
        if (Math.abs(along) > step) continue;
        const lat = rx * -t.z + rz * t.x;
        const need = o.r + CAR_W / 2 + 0.4;
        if (Math.abs(lat) >= need) continue;
        const gap = d + along - o.r - CAR_L / 2;
        const shift = lat > -0.3 ? -(need - lat) : need + lat;
        // bereits halb ausgeschert → Überholen fortsetzen (nicht zurück in das Hindernis lenken)
        if (sg.isLane && Math.abs(shift) <= 2.4 && shift < 0 && (this.oncomingFree(sg, s) || car.lateral < shift * 0.4)) {
          wantLat = Math.min(wantLat, shift);
          // noch nicht weit genug ausgeschert → davor bremsen, bis der Seitenabstand reicht
          if (Math.abs(lat - car.lateral) < need - 0.05 && gap < best) best = gap;
        } else if (gap < best) best = gap;
      }
      d += step;
      s += step;
    }
    car.lateralTarget = wantLat;
    return best;
  }

  step(dt: number): void {
    this.time += dt;
    const obstacles = [...this.obstacles()];
    // haltende Lieferwagen sind für andere Hindernisse am Rand (Überholen statt Warten)
    for (const c of this.cars) {
      if (!c.hazard) continue;
      for (const k of [-1.4, 1.4]) obstacles.push({ x: c.pos.x + c.dir.x * k, z: c.pos.z + c.dir.z * k, r: 1.15, owner: c.idx });
    }
    for (const car of this.cars) {
      car.stopCooldown = Math.max(0, car.stopCooldown - dt);
      car.planStop(this.stopRnd);
      if (car.stopLeft > 0) {
        // steht: Warnblinker, rechts am Rand
        car.stopLeft = Math.max(0, car.stopLeft - dt);
        car.v = 0;
        car.lateralTarget = 1;
        car.lateral += Math.max(-dt * 1.2, Math.min(dt * 1.2, 1 - car.lateral));
        // erst wieder einfädeln, wenn niemand gerade überholt
        if (car.stopLeft === 0 && car.seg.cars.some((o) => o !== car && Math.abs(o.s - car.s) < CAR_L + 0.6)) car.stopLeft = 0.5;
        if (car.stopLeft === 0) car.stopCooldown = 90 + this.stopRnd() * 90;
        this.place(car);
        continue;
      }
      let [gap, leadV] = this.leader(car);
      let dv = car.v - leadV;
      let v0 = car.seg.speed;
      let toLine = Infinity;
      if (car.seg.isLane && car.next) {
        toLine = car.seg.length - car.s - CAR_L / 2;
        const decide = toLine < Math.max(3, (car.v * car.v) / (2 * B_COMF) + 3);
        if (!car.committed && decide && this.permitted(car, car.next, toLine)) {
          car.committed = true;
          car.next.occupants.push(car);
        }
        if (!car.committed) {
          const lineGap = toLine + S0 - 0.3;
          if (lineGap < gap) {
            gap = Math.max(0.05, lineGap);
            dv = car.v;
          }
        }
        const vc = car.next.speed;
        if (car.v > vc && toLine < (car.v * car.v - vc * vc) / (2 * B_COMF) + 5) v0 = Math.min(v0, Math.max(vc, 3));
      }
      const obs = this.obstacle(car, obstacles);
      if (obs < gap) {
        gap = obs;
        dv = car.v;
      }
      if (car.stopS >= 0) {
        // Lieferhalt: rechts heranfahren und am Haltepunkt stehen bleiben
        if (!car.seg.isLane) car.stopS = -1;
        else {
          const toStop = car.stopS - car.s;
          if (toStop < 30) car.lateralTarget = 1;
          if (toStop < gap) {
            gap = Math.max(0.05, toStop + S0);
            dv = car.v;
          }
          if (car.v < 0.15 && toStop < 1.5) {
            car.stopS = -1;
            car.stopLeft = 18 + this.stopRnd() * 14;
          }
        }
      }
      if (Math.abs(car.lateralTarget) > 0.1) v0 = Math.min(v0, 5);
      // IDM
      const sStar = S0 + Math.max(0, car.v * T_HEAD + (car.v * dv) / (2 * Math.sqrt(A_MAX * B_COMF)));
      let acc = A_MAX * (1 - (car.v / Math.max(v0, 0.1)) ** 4);
      if (gap < Infinity) acc -= A_MAX * (sStar / Math.max(gap, 0.05)) ** 2;
      acc = Math.max(-B_MAX, Math.min(A_MAX, acc));
      car.v = Math.max(0, car.v + acc * dt);
      if (gap < 0.3) car.v = 0;
      const ds = car.v * dt;
      if (car.seg.isLane && car.next && !car.committed && toLine - ds <= 0) {
        car.committed = true;
        car.next.occupants.push(car);
        this.redViolations++;
      }
      car.s += ds;
      car.traveled += ds;
      car.stoppedFor = car.v < 0.1 ? car.stoppedFor + dt : 0;
      car.maxWait = Math.max(car.maxWait, car.stoppedFor);
      while (car.s > car.seg.length) {
        car.s -= car.seg.length;
        const old = car.seg;
        old.cars.splice(old.cars.indexOf(car), 1);
        if (old.isLane) {
          const c = car.next!;
          if (!car.committed) c.occupants.push(car);
          car.committed = false;
          car.seg = c;
        } else {
          car.seg = old.toLane!;
          car.next = this.pickNext(car.seg);
          car.leaving = old;
        }
        car.seg.cars.push(car);
      }
      if (car.leaving && car.seg.isLane && car.s > CAR_L / 2 + 0.5) {
        car.leaving.occupants.splice(car.leaving.occupants.indexOf(car), 1);
        car.leaving = null;
      }
      const lt = car.lateralTarget;
      car.lateral += Math.max(-dt * 1.2, Math.min(dt * 1.2, lt - car.lateral));
      this.place(car);
    }
  }

  private place(car: Car): void {
    const p = car.seg.point(car.s);
    const t = car.seg.tangent(car.s);
    car.pos = { x: p.x + -t.z * car.lateral, z: p.z + t.x * car.lateral };
    car.dir = t;
  }
}

/** Überlappen sich zwei Fahrzeuge? (orientierte Rechtecke, Trennachsensatz) */
export function carsOverlap(a: V2, ad: V2, b: V2, bd: V2, margin = 0): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > CAR_L + margin) return false;
  const axes = [ad, { x: -ad.z, z: ad.x }, bd, { x: -bd.z, z: bd.x }];
  const hw = CAR_W / 2 + margin / 2;
  const hl = CAR_L / 2 + margin / 2;
  const proj = (c: V2, d: V2, ax: V2) => {
    const r = Math.abs(-d.z * ax.x + d.x * ax.z) * hw + Math.abs(d.x * ax.x + d.z * ax.z) * hl;
    const m = c.x * ax.x + c.z * ax.z;
    return [m - r, m + r];
  };
  for (const ax of axes) {
    const [a0, a1] = proj(a, ad, ax);
    const [b0, b1] = proj(b, bd, ax);
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
