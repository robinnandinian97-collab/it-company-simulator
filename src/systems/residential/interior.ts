import { RES_HOUSE_BY_ID, RES_UNITS, toLocal, type Box2, type ResHouse, type ResRoomDef } from '@/data/residential';
import { hash01, profileOf, type ResProfile } from './schedule';

/**
 * Einrichtung der Wohnungen (Erweiterung W4) – reine, reproduzierbare Logik ohne Darstellung.
 *
 * Je Raum eine Möbelliste nach Raumart und Bewohnerprofil (Familie, Paar, Single, Student/in, Rentner/in,
 * Schichtarbeit; Wohlstand, Fernsehen, Computer). Möbel stehen an den Wänden, Tür- und Treppenbereiche bleiben frei,
 * vor Fenstern stehen nur niedrige Möbel. Farben, Böden und Wände je Wohnung verschieden – keine zwei Wohnungen
 * gleichen sich. Durchsuchbare Möbel und Geräte sind als Behälter markiert (W6 Einbruch, W7 Beute).
 *
 * Koordinaten lokal zum Haus (u entlang der Straße, v ins Grundstück, y über Fußboden des Raums).
 */

export type FurnKind =
  | 'sofa' | 'sessel' | 'couchtisch' | 'teppich' | 'tvboard' | 'tv' | 'konsole' | 'regal' | 'sideboard' | 'pflanze' | 'stehlampe'
  | 'esstisch' | 'stuhl' | 'bett' | 'matratze' | 'nachttisch' | 'kleiderschrank' | 'kommode' | 'spielzeug' | 'schreibtisch'
  | 'buerostuhl' | 'pc' | 'monitor' | 'laptop' | 'unterschrank' | 'herd' | 'spuele' | 'kuehlschrank' | 'oberschrank'
  | 'badewanne' | 'dusche' | 'wc' | 'waschtisch' | 'spiegel' | 'waschmaschine' | 'schuhschrank' | 'garderobe' | 'karton'
  | 'staubsauger' | 'bild';

/** Durchsuchbar (W6/W7): Möbel mit Schubladen/Fächern und mitnehmbare Geräte */
export type SearchKind =
  | 'nachttisch' | 'kommode' | 'kleiderschrank' | 'schreibtisch' | 'kuechenschublade' | 'tvschrank' | 'regal' | 'sideboard'
  | 'badschrank' | 'schuhschrank' | 'karton' | 'spielzeug' | 'laptop' | 'pc' | 'tv' | 'konsole';

export const SEARCH_LABEL: Record<SearchKind, string> = {
  nachttisch: 'Nachttisch',
  kommode: 'Kommode',
  kleiderschrank: 'Kleiderschrank',
  schreibtisch: 'Schreibtisch',
  kuechenschublade: 'Küchenschublade',
  tvschrank: 'TV-Schrank',
  regal: 'Regal',
  sideboard: 'Sideboard',
  badschrank: 'Badschrank',
  schuhschrank: 'Schuhschrank',
  karton: 'Umzugskarton',
  spielzeug: 'Spielzeugkiste',
  laptop: 'Laptop',
  pc: 'PC',
  tv: 'Fernseher',
  konsole: 'Spielkonsole',
};

/** Blickrichtung (Vorderseite) des Möbels: 0 = +v, 1 = −u, 2 = −v, 3 = +u */
export type Rot = 0 | 1 | 2 | 3;

export interface FurnItem {
  id: string;
  house: string;
  room: string;
  unit: string | null;
  kind: FurnKind;
  /** Mitte (lokal) */
  u: number;
  v: number;
  /** Unterkante über dem Fußboden des Raums */
  y: number;
  /** Breite (quer zur Blickrichtung), Tiefe, Höhe */
  w: number;
  d: number;
  h: number;
  rot: Rot;
  color: string;
  color2: string;
  variant: number;
  search?: SearchKind;
  /** steht frei im Raum (Teppich, Tisch) bzw. hängt an der Wand (Bild, Spiegel, Oberschrank) – keine Kollision */
  flat?: boolean;
}

export interface RoomStyle {
  floorKind: 'holz' | 'laminat' | 'fliesen' | 'teppich';
  floor: string;
  wall: string;
}

export interface HouseInterior {
  items: FurnItem[];
  styles: Map<string, RoomStyle>;
}

// ---------------------------------------------------------------- Farben
const WOODS = ['#c49a6c', '#8a5a3b', '#e8e2d6', '#5b3b28', '#d8c3a5', '#2e2b29', '#b07d4f'];
const FABRICS = ['#7d8794', '#c8b9a0', '#3d5a80', '#5f7a61', '#c9a227', '#8c4a4a', '#4a4e57', '#d6d0c4', '#6b5b95'];
const WALLS = ['#f2efe9', '#e9e6df', '#dfe4e6', '#efe6d8', '#e3ebe1', '#f3e7e2', '#e6e2ef', '#f7f5f0'];
const FLOOR_WOOD = ['#b48a5e', '#9c6f45', '#cdb08a', '#7a5233', '#d9c2a0'];
const FLOOR_TILE = ['#d8d6d0', '#a9adb1', '#e9e4da', '#6f7377', '#c7beb0'];
const FLOOR_CARPET = ['#8d8a84', '#6c7a8a', '#a59a8a', '#7d6b6b'];

const r2 = (v: number) => Math.round(v * 100) / 100;

function rng(seed: number): () => number {
  let a = seed >>> 0 || 7;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(list: T[], r: () => number): T => list[Math.floor(r() * list.length) % list.length];

interface Rect2 {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}
const overlap = (a: Rect2, b: Rect2, pad = 0) => a.u0 < b.u1 + pad && a.u1 > b.u0 - pad && a.v0 < b.v1 + pad && a.v1 > b.v0 - pad;

/** Grundfläche eines Möbels (lokal) */
export function footprint(it: Pick<FurnItem, 'u' | 'v' | 'w' | 'd' | 'rot'>): Rect2 {
  const alongU = it.rot === 0 || it.rot === 2;
  const hw = (alongU ? it.w : it.d) / 2;
  const hd = (alongU ? it.d : it.w) / 2;
  return { u0: r2(it.u - hw), u1: r2(it.u + hw), v0: r2(it.v - hd), v1: r2(it.v + hd) };
}

// ---------------------------------------------------------------- Platzierung
interface Wall {
  /** Wandseite: Möbel schaut von dieser Wand weg */
  rot: Rot;
  lo: number;
  hi: number;
  /** Koordinate der Wandfläche (innen) */
  at: number;
}

class RoomPlacer {
  readonly placed: Rect2[] = [];
  readonly items: FurnItem[] = [];
  private readonly inner: Rect2;
  private readonly walls: Wall[];

  constructor(
    readonly room: ResRoomDef,
    readonly h: ResHouse,
    private readonly r: () => number,
    private readonly clear: Rect2[],
    private readonly windows: Rect2[],
  ) {
    const b = room.box;
    const t = 0.12;
    this.inner = { u0: b.u0 + t, u1: b.u1 - t, v0: b.v0 + t, v1: b.v1 - t };
    const i = this.inner;
    this.walls = [
      { rot: 0, lo: i.u0, hi: i.u1, at: i.v0 },
      { rot: 2, lo: i.u0, hi: i.u1, at: i.v1 },
      { rot: 3, lo: i.v0, hi: i.v1, at: i.u0 },
      { rot: 1, lo: i.v0, hi: i.v1, at: i.u1 },
    ];
  }

  get area(): number {
    const b = this.room.box;
    return (b.u1 - b.u0) * (b.v1 - b.v0);
  }

  /** Mitte eines Möbels an einer Wand bei Position s entlang der Wand */
  private posAt(wall: Wall, s: number, d: number): { u: number; v: number } {
    switch (wall.rot) {
      case 0:
        return { u: s, v: wall.at + d / 2 };
      case 2:
        return { u: s, v: wall.at - d / 2 };
      case 3:
        return { u: wall.at + d / 2, v: s };
      default:
        return { u: wall.at - d / 2, v: s };
    }
  }

  private free(fp: Rect2, tall: boolean, pad = 0.06): boolean {
    const i = this.inner;
    if (fp.u0 < i.u0 - 0.01 || fp.u1 > i.u1 + 0.01 || fp.v0 < i.v0 - 0.01 || fp.v1 > i.v1 + 0.01) return false;
    if (this.placed.some((p) => overlap(p, fp, pad))) return false;
    if (this.clear.some((c) => overlap(c, fp))) return false;
    if (tall && this.windows.some((w) => overlap(w, fp))) return false;
    return true;
  }

  add(base: Omit<FurnItem, 'id' | 'house' | 'room' | 'unit' | 'variant'> & { variant?: number }, block = true): FurnItem {
    const it: FurnItem = { id: `${this.room.id}-i${this.items.length}`, house: this.h.id, room: this.room.id, unit: this.room.unit, variant: Math.floor(this.r() * 4), ...base };
    this.items.push(it);
    if (block && !it.flat) this.placed.push(footprint(it));
    return it;
  }

  /** an eine Wand stellen (zufällige Wand und Position); null, wenn kein Platz */
  wall(kind: FurnKind, w: number, d: number, hgt: number, o: { color: string; color2?: string; search?: SearchKind; walls?: Rot[]; y?: number } = { color: '#888' }): FurnItem | null {
    const order = this.walls.filter((x) => !o.walls || o.walls.includes(x.rot)).sort(() => this.r() - 0.5);
    const tall = hgt > 1.0;
    for (const wall of order) {
      const lo = wall.lo + w / 2;
      const hi = wall.hi - w / 2;
      if (hi < lo) continue;
      const start = this.r();
      const steps = Math.max(1, Math.floor((hi - lo) / 0.15));
      for (let k = 0; k <= steps; k++) {
        const s = lo + (((start + k / (steps + 1)) % 1) * (hi - lo));
        const p = this.posAt(wall, s, d);
        const cand = { u: r2(p.u), v: r2(p.v), w, d, rot: wall.rot };
        if (!this.free(footprint(cand), tall)) continue;
        return this.add({ kind, ...cand, y: o.y ?? 0, h: hgt, color: o.color, color2: o.color2 ?? o.color, search: o.search });
      }
    }
    return null;
  }

  /** neben ein vorhandenes Möbel an dieselbe Wand (links −1 / rechts +1) */
  beside(ref: FurnItem, side: -1 | 1, kind: FurnKind, w: number, d: number, hgt: number, o: { color: string; search?: SearchKind; gap?: number }): FurnItem | null {
    const gap = o.gap ?? 0.05;
    const off = side * (ref.w / 2 + gap + w / 2);
    // Achse quer zur Blickrichtung
    const alongU = ref.rot === 0 || ref.rot === 2;
    const back = (ref.d - d) / 2; // gleiche Rückwand
    const dirV = ref.rot === 0 ? -1 : ref.rot === 2 ? 1 : 0;
    const dirU = ref.rot === 3 ? -1 : ref.rot === 1 ? 1 : 0;
    const u = r2(ref.u + (alongU ? off : dirU * back));
    const v = r2(ref.v + (alongU ? dirV * back : off));
    const cand = { u, v, w, d, rot: ref.rot };
    if (!this.free(footprint(cand), hgt > 1.0, 0.02)) return null;
    return this.add({ kind, ...cand, y: 0, h: hgt, color: o.color, color2: o.color, search: o.search });
  }

  /** mittig im Raum (mit Zufallsversatz) */
  center(kind: FurnKind, w: number, d: number, hgt: number, o: { color: string; color2?: string; flat?: boolean; rot?: Rot; search?: SearchKind; du?: number; dv?: number } = { color: '#888' }): FurnItem | null {
    const b = this.inner;
    for (let k = 0; k < 8; k++) {
      const u = r2((b.u0 + b.u1) / 2 + (o.du ?? 0) + (this.r() - 0.5) * 0.6 * (k / 4));
      const v = r2((b.v0 + b.v1) / 2 + (o.dv ?? 0) + (this.r() - 0.5) * 0.6 * (k / 4));
      const cand = { u, v, w, d, rot: o.rot ?? ((b.u1 - b.u0 >= b.v1 - b.v0 ? 0 : 1) as Rot) };
      const fp = footprint(cand);
      if (!o.flat && !this.free(fp, false, 0.15)) continue;
      if (o.flat && (fp.u0 < b.u0 || fp.u1 > b.u1 || fp.v0 < b.v0 || fp.v1 > b.v1)) continue;
      return this.add({ kind, ...cand, y: 0, h: hgt, color: o.color, color2: o.color2 ?? o.color, flat: o.flat, search: o.search }, !o.flat);
    }
    return null;
  }

  /** auf ein anderes Möbel stellen (Fernseher, Monitor, PC, Laptop) */
  onTop(ref: FurnItem, kind: FurnKind, w: number, d: number, hgt: number, o: { color: string; search?: SearchKind; du?: number; back?: number }): FurnItem {
    const alongU = ref.rot === 0 || ref.rot === 2;
    const back = o.back ?? 0;
    const dirV = ref.rot === 0 ? -1 : ref.rot === 2 ? 1 : 0;
    const dirU = ref.rot === 3 ? -1 : ref.rot === 1 ? 1 : 0;
    const du = o.du ?? 0;
    const u = r2(ref.u + (alongU ? du : dirU * back));
    const v = r2(ref.v + (alongU ? dirV * back : du));
    return this.add({ kind, u, v, w, d, y: r2(ref.y + ref.h), h: hgt, rot: ref.rot, color: o.color, color2: o.color, search: o.search, flat: true }, false);
  }

  /** vor ein Möbel (Stuhl vor den Schreibtisch) */
  inFront(ref: FurnItem, kind: FurnKind, w: number, d: number, hgt: number, dist: number, o: { color: string }): FurnItem | null {
    const dv = ref.rot === 0 ? 1 : ref.rot === 2 ? -1 : 0;
    const du = ref.rot === 3 ? 1 : ref.rot === 1 ? -1 : 0;
    const off = ref.d / 2 + dist;
    const rot = ((ref.rot + 2) % 4) as Rot;
    const cand = { u: r2(ref.u + du * off), v: r2(ref.v + dv * off), w, d, rot };
    if (!this.free(footprint(cand), false, 0.02)) return null;
    return this.add({ kind, ...cand, y: 0, h: hgt, color: o.color, color2: o.color });
  }

  /** an die Wand hängen (Bild, Spiegel) – ohne Kollision */
  hang(kind: FurnKind, w: number, hgt: number, y: number, o: { color: string; color2?: string }): FurnItem | null {
    for (const wall of this.walls.slice().sort(() => this.r() - 0.5)) {
      const lo = wall.lo + w / 2 + 0.2;
      const hi = wall.hi - w / 2 - 0.2;
      if (hi < lo) continue;
      const s = lo + this.r() * (hi - lo);
      const p = this.posAt(wall, s, 0.04);
      const fp = footprint({ u: p.u, v: p.v, w, d: 0.04, rot: wall.rot });
      if (this.windows.some((x) => overlap(x, fp, 0.1)) || this.clear.some((c) => overlap(c, fp))) continue;
      return this.add({ kind, u: r2(p.u), v: r2(p.v), w, d: 0.04, y, h: hgt, rot: wall.rot, color: o.color, color2: o.color2 ?? o.color, flat: true }, false);
    }
    return null;
  }

  /** Küchenzeile an der längsten freien Wand: Module à 60 cm */
  kitchen(wood: string, top: string): void {
    const walls = this.walls.slice().sort((a, b) => b.hi - b.lo - (a.hi - a.lo));
    for (const wall of walls) {
      const len = wall.hi - wall.lo;
      const n = Math.min(7, Math.floor((len - 0.1) / 0.6));
      if (n < 3) continue;
      const start = wall.lo + 0.05;
      const modules: { kind: FurnKind; search?: SearchKind; h: number }[] = [];
      for (let k = 0; k < n; k++) {
        const kind: FurnKind = k === 0 ? 'kuehlschrank' : k === 2 ? 'spuele' : k === n - 2 ? 'herd' : 'unterschrank';
        modules.push({ kind, h: kind === 'kuehlschrank' ? 1.85 : 0.9, search: kind === 'unterschrank' ? 'kuechenschublade' : undefined });
      }
      const fits = modules.every((m, k) => {
        const p = this.posAt(wall, start + 0.3 + k * 0.6, 0.6);
        return this.free(footprint({ u: p.u, v: p.v, w: 0.6, d: 0.6, rot: wall.rot }), m.h > 1, 0.0);
      });
      if (!fits) continue;
      modules.forEach((m, k) => {
        const p = this.posAt(wall, start + 0.3 + k * 0.6, 0.6);
        this.add({ kind: m.kind, u: r2(p.u), v: r2(p.v), w: 0.6, d: 0.6, y: 0, h: m.h, rot: wall.rot, color: m.kind === 'kuehlschrank' ? '#e9ebee' : wood, color2: top, search: m.search });
        if (m.kind !== 'kuehlschrank' && !this.windows.some((x) => overlap(x, footprint({ u: p.u, v: p.v, w: 0.6, d: 0.6, rot: wall.rot })))) {
          const q = this.posAt(wall, start + 0.3 + k * 0.6, 0.35);
          this.add({ kind: 'oberschrank', u: r2(q.u), v: r2(q.v), w: 0.6, d: 0.35, y: 1.45, h: 0.7, rot: wall.rot, color: wood, color2: wood, flat: true }, false);
        }
      });
      return;
    }
    // Notfall: wenige Module
    this.wall('unterschrank', 1.2, 0.6, 0.9, { color: wood, color2: top, search: 'kuechenschublade' });
    this.wall('kuehlschrank', 0.6, 0.65, 1.85, { color: '#e9ebee' });
  }
}

// ---------------------------------------------------------------- Räume einrichten
function furnishRoom(pl: RoomPlacer, p: ResProfile | null, r: () => number, pal: { wood: string; wood2: string; fabric: string; accent: string }): void {
  const kind = pl.room.kind;
  const rich = p ? p.wealth : 0.5;
  const kids = pl.room.label === 'Kinderzimmer';
  switch (kind) {
    case 'wohnen': {
      const sofaW = r2(1.9 + rich * 0.8);
      pl.wall('sofa', sofaW, 0.95, 0.85, { color: pal.fabric, color2: pal.accent });
      if (!p || p.tv || r() < 0.6) {
        const board = pl.wall('tvboard', r2(1.4 + rich * 0.4), 0.45, 0.5, { color: pal.wood, search: 'tvschrank' });
        if (board) {
          pl.onTop(board, 'tv', r2(1.0 + rich * 0.6), 0.08, r2(0.6 + rich * 0.3), { color: '#15171b', search: 'tv', back: 0.12 });
          if (p && (p.kind === 'student' || p.kind === 'single' || p.kind === 'familie') && r() < 0.55) pl.onTop(board, 'konsole', 0.3, 0.25, 0.08, { color: r() < 0.5 ? '#f2f2f2' : '#1c1c1f', search: 'konsole', du: r2(board.w / 2 - 0.25), back: -0.05 });
        }
      }
      if (r() < 0.6) pl.wall('sessel', 0.85, 0.85, 0.85, { color: pick(FABRICS, r) });
      if (r() < 0.75) pl.wall('regal', 0.9, 0.35, 1.9, { color: pal.wood2, search: 'regal' });
      if (r() < 0.5) pl.wall('sideboard', 1.6, 0.45, 0.8, { color: pal.wood, search: 'sideboard' });
      if (pl.area > 20) {
        const t = pl.center('esstisch', 1.6, 0.9, 0.75, { color: pal.wood, du: (r() - 0.5) * 2 });
        if (t) for (const s of [-1, 1] as const) for (const k of [-0.4, 0.4]) {
          const alongU = t.rot === 0;
          pl.add({ kind: 'stuhl', u: r2(t.u + (alongU ? k : s * 0.7)), v: r2(t.v + (alongU ? s * 0.7 : k)), w: 0.45, d: 0.45, y: 0, h: 0.9, rot: ((alongU ? (s > 0 ? 2 : 0) : s > 0 ? 1 : 3) as Rot), color: pal.wood, color2: pal.wood }, false);
        }
      }
      pl.center('teppich', r2(2.0 + rich * 0.6), 1.5, 0.01, { color: pick(FABRICS, r), flat: true, dv: (r() - 0.5) * 1.2 });
      pl.center('couchtisch', 1.0, 0.55, 0.42, { color: pal.wood2 });
      for (let k = 0; k < 1 + Math.floor(r() * 2); k++) pl.wall('pflanze', 0.4, 0.4, 1.0 + r() * 0.6, { color: '#3f7a3a', color2: '#8a6a4a' });
      if (r() < 0.6) pl.wall('stehlampe', 0.35, 0.35, 1.65, { color: '#e8e0cc', color2: '#2b2b2b' });
      pl.hang('bild', r2(0.8 + r() * 0.6), 0.6, 1.4, { color: pick(FABRICS, r), color2: pal.wood2 });
      break;
    }
    case 'schlafen': {
      const double = !kids && p !== null && p.persons >= 2;
      const student = p?.kind === 'student';
      const bed = student && r() < 0.5
        ? pl.wall('matratze', 1.4, 2.0, 0.25, { color: '#e6e2da', color2: pick(FABRICS, r) })
        : pl.wall('bett', double ? 1.8 : 1.0, 2.1, 0.5, { color: pal.wood, color2: kids ? pick(['#7fb3d5', '#f5b7b1', '#a9dfbf'], r) : pick(FABRICS, r) });
      if (bed && bed.kind === 'bett') {
        pl.beside(bed, -1, 'nachttisch', 0.45, 0.4, 0.5, { color: pal.wood2, search: 'nachttisch' });
        if (double) pl.beside(bed, 1, 'nachttisch', 0.45, 0.4, 0.5, { color: pal.wood2, search: 'nachttisch' });
      }
      pl.wall('kleiderschrank', kids ? 1.2 : r2(1.6 + rich * 0.8), 0.6, 2.1, { color: pal.wood, search: 'kleiderschrank' });
      if (r() < 0.6) pl.wall('kommode', 1.1, 0.48, 0.85, { color: pal.wood2, search: 'kommode' });
      if (kids) {
        pl.wall('spielzeug', 0.7, 0.45, 0.45, { color: pick(['#d35400', '#2e86c1', '#27ae60', '#f1c40f'], r), search: 'spielzeug' });
        const desk = pl.wall('schreibtisch', 1.1, 0.6, 0.72, { color: '#f0f0f0', search: 'schreibtisch' });
        if (desk) pl.inFront(desk, 'stuhl', 0.45, 0.45, 0.85, 0.1, { color: '#3a7bd5' });
        pl.center('teppich', 1.4, 1.0, 0.01, { color: pick(['#a3c4f3', '#f7c6c7', '#c8e6c9'], r), flat: true });
      } else if (r() < 0.5) pl.center('teppich', 1.6, 1.2, 0.01, { color: pick(FABRICS, r), flat: true, dv: 0.5 });
      if (r() < 0.5) pl.wall('pflanze', 0.35, 0.35, 0.9, { color: '#3f7a3a', color2: '#8a6a4a' });
      pl.hang('bild', 0.7, 0.5, 1.45, { color: pick(FABRICS, r), color2: pal.wood2 });
      break;
    }
    case 'kueche': {
      pl.kitchen(pal.wood, pick(['#2f2f2f', '#d9d6cf', '#6b5a4a', '#e9e9e9'], r));
      if (pl.area > 7) {
        const t = pl.center('esstisch', 0.9, 0.7, 0.75, { color: pal.wood2 });
        if (t) {
          pl.inFront(t, 'stuhl', 0.42, 0.42, 0.9, 0.05, { color: pal.wood2 });
          const back = { ...t, rot: ((t.rot + 2) % 4) as Rot };
          pl.inFront(back, 'stuhl', 0.42, 0.42, 0.9, 0.05, { color: pal.wood2 });
        }
      }
      break;
    }
    case 'bad': {
      const big = pl.area >= 5.5;
      if (big && r() < 0.7) pl.wall('badewanne', 1.7, 0.75, 0.58, { color: '#f4f4f2' });
      else pl.wall('dusche', 0.9, 0.9, 2.0, { color: '#cfe3ea' });
      pl.wall('wc', 0.4, 0.65, 0.8, { color: '#f4f4f2' });
      const sink = pl.wall('waschtisch', 0.7, 0.48, 0.85, { color: pal.wood2, search: 'badschrank' });
      if (sink) pl.onTop(sink, 'spiegel', 0.65, 0.03, 0.75, { color: '#bcd3dd', back: 0.22 }).y = r2(sink.h + 0.35);
      if (r() < 0.6) pl.wall('waschmaschine', 0.6, 0.6, 0.85, { color: '#eceef0' });
      break;
    }
    case 'buero': {
      const desk = pl.wall('schreibtisch', r2(1.3 + rich * 0.4), 0.7, 0.74, { color: pick(['#f0f0f0', pal.wood, '#2d2d30'], r), search: 'schreibtisch' });
      if (desk) {
        pl.inFront(desk, 'buerostuhl', 0.6, 0.6, 1.1, 0.0, { color: '#2b2d31' });
        const pc = !p || p.pc || r() < 0.5;
        if (pc) {
          pl.onTop(desk, 'monitor', 0.6, 0.18, 0.42, { color: '#16181c', back: 0.15 });
          if (rich > 0.5 && r() < 0.5) pl.onTop(desk, 'monitor', 0.6, 0.18, 0.42, { color: '#16181c', back: 0.15, du: 0.62 });
          // PC-Gehäuse neben dem Tisch – ist dort kein Platz, steht es darunter (innerhalb der Tischfläche)
          const pcColor = rich > 0.6 && r() < 0.4 ? '#101014' : '#2c2f35';
          const side = r() < 0.5 ? -1 : 1;
          const tower = pl.beside(desk, side, 'pc', 0.22, 0.46, 0.46, { color: pcColor, search: 'pc' }) ?? pl.beside(desk, side === 1 ? -1 : 1, 'pc', 0.22, 0.46, 0.46, { color: pcColor, search: 'pc' });
          if (!tower) {
            const t = pl.onTop(desk, 'pc', 0.22, 0.46, 0.46, { color: pcColor, search: 'pc', du: r2(-desk.w / 2 + 0.2), back: -0.08 });
            t.y = 0;
          }
        }
        if (r() < 0.25 + rich * 0.4) pl.onTop(desk, 'laptop', 0.34, 0.24, 0.02, { color: '#9aa0a6', search: 'laptop', du: pc ? -0.45 : 0, back: -0.1 });
      }
      if (r() < 0.8) pl.wall('regal', 0.9, 0.35, 1.9, { color: pal.wood2, search: 'regal' });
      if (r() < 0.5) pl.wall('kommode', 0.8, 0.45, 0.75, { color: pal.wood, search: 'kommode' });
      if (r() < 0.4) pl.wall('pflanze', 0.35, 0.35, 1.1, { color: '#3f7a3a', color2: '#8a6a4a' });
      break;
    }
    case 'flur': {
      pl.wall('schuhschrank', 0.9, 0.35, 0.95, { color: pal.wood2, search: 'schuhschrank' });
      pl.wall('garderobe', 0.7, 0.35, 1.8, { color: pal.wood });
      if (r() < 0.5) pl.wall('kommode', 0.8, 0.4, 0.85, { color: pal.wood, search: 'kommode' });
      pl.hang('spiegel', 0.5, 0.9, 1.0, { color: '#bcd3dd' });
      break;
    }
    case 'abstell': {
      pl.wall('regal', 1.0, 0.4, 1.8, { color: '#c0c3c6', search: 'regal' });
      if (r() < 0.6) pl.wall('regal', 0.8, 0.4, 1.8, { color: '#c0c3c6', search: 'regal' });
      for (let k = 0; k < 2 + Math.floor(r() * 2); k++) pl.wall('karton', 0.55, 0.4, 0.4, { color: '#b08a5a', search: 'karton' });
      if (r() < 0.6) pl.wall('staubsauger', 0.3, 0.35, 0.4, { color: pick(['#c0392b', '#7f8c8d', '#2c3e50'], r) });
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------- je Haus
const cache = new Map<string, HouseInterior>();

/** Einrichtung eines Hauses (alle Wohnungen, berechnet beim ersten Zugriff) */
export function interiorOf(houseId: string): HouseInterior {
  const hit = cache.get(houseId);
  if (hit) return hit;
  const h = RES_HOUSE_BY_ID.get(houseId);
  if (!h) throw new Error(`Unbekanntes Haus ${houseId}`);
  const items: FurnItem[] = [];
  const styles = new Map<string, RoomStyle>();
  const unitPal = new Map<string, { wood: string; wood2: string; fabric: string; accent: string; wall: string; floor: string }>();
  for (const u of h.units) {
    const r = rng(u.seed ^ 0x5bd1e995);
    unitPal.set(u.id, { wood: pick(WOODS, r), wood2: pick(WOODS, r), fabric: pick(FABRICS, r), accent: pick(FABRICS, r), wall: pick(WALLS, r), floor: pick(FLOOR_WOOD, r) });
  }
  for (const room of h.rooms) {
    const unit = room.unit ? RES_UNITS.find((u) => u.id === room.unit)! : null;
    const r = rng((unit?.seed ?? 99) + room.floor * 7919 + Math.round(room.box.u0 * 31 + room.box.v0 * 17));
    const pal = unit ? unitPal.get(unit.id)! : { wood: '#8a8a8a', wood2: '#8a8a8a', fabric: '#888', accent: '#888', wall: '#e8e6e1', floor: '#9a958c' };
    const wet = room.kind === 'bad' || room.kind === 'kueche';
    const floorKind: RoomStyle['floorKind'] = room.kind === 'treppe' || wet ? 'fliesen' : room.kind === 'schlafen' && r() < 0.4 ? 'teppich' : r() < 0.3 ? 'laminat' : 'holz';
    styles.set(room.id, {
      floorKind,
      floor: floorKind === 'fliesen' ? pick(FLOOR_TILE, r) : floorKind === 'teppich' ? pick(FLOOR_CARPET, r) : room.kind === 'flur' || room.kind === 'wohnen' ? pal.floor : pick(FLOOR_WOOD, r),
      wall: room.kind === 'bad' ? '#e9eef0' : room.label === 'Kinderzimmer' ? pick(['#dcebf7', '#f9e1e6', '#e3f2df', '#fff4d6'], r) : r() < 0.7 ? pal.wall : pick(WALLS, r),
    });
    if (!unit) continue; // Treppenhaus bleibt leer
    // freizuhaltende Bereiche: Innentüren, Haus-/Terrassentür, Treppe (und Treppenloch oben)
    const clear: Rect2[] = [];
    for (const d of h.innerDoors) {
      if (d.floor !== room.floor || (d.a !== room.id && d.b !== room.id)) continue;
      clear.push(d.along === 'v' ? { u0: d.at - 1.0, u1: d.at + 1.0, v0: d.c - 0.6, v1: d.c + 0.6 } : { u0: d.c - 0.6, u1: d.c + 0.6, v0: d.at - 1.0, v1: d.at + 1.0 });
    }
    if (room.floor === 0) {
      clear.push({ u0: h.doorU - 0.8, u1: h.doorU + 0.8, v0: h.body.v0 - 0.2, v1: h.body.v0 + 1.3 });
      clear.push({ u0: h.backDoorU - 1.0, u1: h.backDoorU + 1.0, v0: h.body.v1 - 1.3, v1: h.body.v1 + 0.2 });
    }
    for (const s of h.stairs) if (s.floor === room.floor || s.floor + 1 === room.floor) clear.push({ u0: s.box.u0 - 0.1, u1: s.box.u1 + 0.1, v0: s.box.v0 - 0.9, v1: s.box.v1 + 0.9 });
    // Fenster dieses Geschosses als Zonen an der Wand (tiefe 0,7 m)
    const windows: Rect2[] = [];
    for (const w of h.windows) {
      if (w.floor !== room.floor) continue;
      const c = toLocal(h.frame, w.x, w.z);
      const n = toLocal(h.frame, h.frame.cx + w.nx, h.frame.cz + w.nz);
      const nu = n.u;
      const nv = n.v;
      const hw = w.w / 2 + 0.1;
      windows.push(Math.abs(nu) > 0.5 ? { u0: Math.min(c.u, c.u - nu * 0.8), u1: Math.max(c.u, c.u - nu * 0.8), v0: c.v - hw, v1: c.v + hw } : { u0: c.u - hw, u1: c.u + hw, v0: Math.min(c.v, c.v - nv * 0.8), v1: Math.max(c.v, c.v - nv * 0.8) });
    }
    const pl = new RoomPlacer(room, h, r, clear, windows);
    furnishRoom(pl, profileOf(unit), r, pal);
    items.push(...pl.items);
  }
  const res = { items, styles };
  cache.set(houseId, res);
  return res;
}

/** Durchsuchbare Gegenstände einer Wohnung */
export function searchablesOf(unitId: string): FurnItem[] {
  const u = RES_UNITS.find((x) => x.id === unitId);
  if (!u) return [];
  return interiorOf(u.house).items.filter((i) => i.unit === unitId && i.search);
}

/** Box einer Grundfläche (lokal) – für Darstellung und Kollision */
export const itemBox = (it: FurnItem): Box2 => footprint(it);

/** Gibt es in der Wohnung etwas zu holen? (Anzahl Geräte, Hinweis für Beobachtung) */
export function unitHighlights(unitId: string): { laptop: number; pc: number; tv: number; konsole: number } {
  const out = { laptop: 0, pc: 0, tv: 0, konsole: 0 };
  for (const it of searchablesOf(unitId)) if (it.search && it.search in out) out[it.search as keyof typeof out]++;
  return out;
}

// hash01 wird von W6 für Fundwahrscheinlichkeiten je Behälter genutzt
export { hash01 };
