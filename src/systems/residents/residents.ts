import { RES_HOUSE_BY_ID, RES_UNITS, type Box2, type ResHouse, type ResRoomDef, type ResUnit } from '@/data/residential';
import type { NpcRole } from '@/data/characters';
import { hash01, profileOf, unitStateAt, type Activity } from '@/systems/residential/schedule';
import { footprint, interiorOf, type FurnItem } from '@/systems/residential/interior';

/**
 * BEWOHNER (Erweiterung W5) – eigenes NPC-System der Wohnsiedlung, reine und reproduzierbare Logik.
 *
 * - Jede Wohnung hat Personen nach Profil (Erwachsene, Kinder, Senioren) mit Vorname, Rolle und Aussehen (Seed).
 * - Aus dem Tagesablauf der Wohnung (schedule.ts) folgt für jede Person zu jeder Spielminute ein Platz in der Wohnung:
 *   im Bett liegen, auf dem Sofa fernsehen, am Schreibtisch sitzen, am Herd kochen, am Esstisch sitzen, im Bad stehen
 *   oder im Raum umhergehen – oder „nicht zu Hause“.
 * - Wege durch die Wohnung führen über die Innentüren und – zwischen Geschossen – über die Treppe.
 *
 * Die Darstellung (world/rooms/residents.ts) setzt sichtbare Figuren nur in Spielernähe genau auf diese Plätze.
 */

export type ResidentKind = 'erwachsen' | 'kind' | 'senior';
export type SpotPose = 'stehen' | 'sitzen' | 'liegen';
/** Oberkörper-Aktion der Figur (Teilmenge von world/characters/poses) */
export type SpotAction = 'tippen' | 'handy' | 'kaffee' | 'umschauen' | 'nachdenken' | 'telefonieren' | 'muede' | null;

export interface Resident {
  id: string;
  unit: string;
  house: string;
  index: number;
  first: string;
  last: string;
  kind: ResidentKind;
  figure: 'm' | 'w';
  role: NpcRole;
  seed: number;
}

export interface Spot {
  /** Schlüssel (gleicher Schlüssel = gleicher Platz) */
  key: string;
  room: string;
  floor: number;
  /** Position (lokal zum Haus) */
  u: number;
  v: number;
  /** Höhe über dem Fußboden (Liegen: Matratze) */
  y: number;
  pose: SpotPose;
  /** Sitzhöhe (m) */
  seat?: number;
  /** Blickrichtung (lokal, Einheitsvektor) */
  fu: number;
  fv: number;
  action: SpotAction;
}

export interface PersonState {
  activity: Activity;
  /** null = nicht zu Hause */
  spot: Spot | null;
  label: string;
}

const FIRST_M = ['Thomas', 'Michael', 'Andreas', 'Stefan', 'Jan', 'Markus', 'Tobias', 'Lukas', 'Felix', 'Jonas', 'Murat', 'Ali', 'Paul', 'David', 'Daniel', 'Peter', 'Klaus', 'Jürgen', 'Mehmet', 'Leon', 'Ben', 'Noah', 'Elias', 'Finn'];
const FIRST_W = ['Sabine', 'Julia', 'Anna', 'Lisa', 'Katharina', 'Sandra', 'Laura', 'Sarah', 'Ayşe', 'Elif', 'Marie', 'Lena', 'Hannah', 'Mia', 'Emma', 'Sophie', 'Ursula', 'Monika', 'Petra', 'Fatma', 'Lea', 'Clara', 'Ida', 'Nina'];

const r2 = (v: number) => Math.round(v * 100) / 100;
const residentCache = new Map<string, Resident[]>();

/** Personen einer Wohnung */
export function residentsOf(unitId: string): Resident[] {
  const hit = residentCache.get(unitId);
  if (hit) return hit;
  const u = RES_UNITS.find((x) => x.id === unitId);
  if (!u) return [];
  const p = profileOf(u);
  const out: Resident[] = [];
  for (let i = 0; i < p.persons; i++) {
    const kind: ResidentKind = p.kind === 'rentner' ? 'senior' : p.kind === 'familie' && i >= 2 ? 'kind' : 'erwachsen';
    const fig: 'm' | 'w' = p.persons >= 2 && i < 2 ? (i === 0 ? (hash01(u.seed, 1) < 0.5 ? 'm' : 'w') : hash01(u.seed, 1) < 0.5 ? 'w' : 'm') : hash01(u.seed, i, 2) < 0.5 ? 'm' : 'w';
    const names = fig === 'm' ? FIRST_M : FIRST_W;
    const seed = (u.seed + i * 7919) >>> 0;
    const role: NpcRole = kind === 'senior' ? (fig === 'w' ? 'rentnerin' : 'rentner') : kind === 'kind' ? 'jugendlicher' : p.kind === 'student' ? 'student' : hash01(seed, 3) < 0.5 ? (fig === 'w' ? 'passantin' : 'passant') : fig === 'w' ? 'angestellte' : 'geschaeftsmann';
    // Vornamen im Haushalt nicht doppelt vergeben
    let ni = Math.floor(hash01(seed, 4) * names.length);
    while (out.some((x) => x.first === names[ni])) ni = (ni + 1) % names.length;
    out.push({ id: `${unitId}-p${i}`, unit: unitId, house: u.house, index: i, first: names[ni], last: u.name, kind, figure: fig, role, seed });
  }
  residentCache.set(unitId, out);
  return out;
}

export const allResidents = (): Resident[] => RES_UNITS.flatMap((u) => residentsOf(u.id));

// ---------------------------------------------------------------- Plätze
const unitRooms = (h: ResHouse, unit: string) => h.rooms.filter((r) => r.unit === unit);
const frontDir = (it: FurnItem): [number, number] => (it.rot === 0 ? [0, 1] : it.rot === 2 ? [0, -1] : it.rot === 1 ? [-1, 0] : [1, 0]);
const sideDir = (it: FurnItem): [number, number] => {
  const [fu, fv] = frontDir(it);
  return [fv, -fu];
};

function spotAtItem(it: FurnItem, room: ResRoomDef, pose: SpotPose, opts: { off?: number; side?: number; seat?: number; y?: number; action?: SpotAction; face?: 'front' | 'back' } = {}): Spot {
  const [fu, fv] = frontDir(it);
  const [su, sv] = sideDir(it);
  const off = opts.off ?? 0;
  const side = opts.side ?? 0;
  const back = opts.face === 'back';
  return {
    key: `${it.id}:${pose}:${side.toFixed(2)}`,
    room: room.id,
    floor: room.floor,
    u: r2(it.u + fu * off + su * side),
    v: r2(it.v + fv * off + sv * side),
    y: opts.y ?? 0,
    pose,
    seat: opts.seat,
    fu: back ? -fu : fu,
    fv: back ? -fv : fv,
    action: opts.action ?? null,
  };
}

/** freier Stehplatz im Raum (nicht in Möbeln, nicht auf der Treppe) – reproduzierbar je Zufallswert */
export function standSpot(h: ResHouse, room: ResRoomDef, r: number, action: SpotAction = null): Spot {
  const items = interiorOf(h.id).items.filter((i) => i.room === room.id && !i.flat).map(footprint);
  const stairs = h.stairs.filter((s) => s.floor === room.floor || s.floor + 1 === room.floor).map((s) => s.box);
  const b = room.box;
  const free = (u: number, v: number) => {
    const p: Box2 = { u0: u - 0.3, u1: u + 0.3, v0: v - 0.3, v1: v + 0.3 };
    const ov = (q: Box2) => p.u0 < q.u1 && p.u1 > q.u0 && p.v0 < q.v1 && p.v1 > q.v0;
    return u > b.u0 + 0.5 && u < b.u1 - 0.5 && v > b.v0 + 0.5 && v < b.v1 - 0.5 && !items.some(ov) && !stairs.some(ov);
  };
  for (let k = 0; k < 24; k++) {
    const a = hash01(Math.floor(r * 1e6), k, 1);
    const c = hash01(Math.floor(r * 1e6), k, 2);
    const u = b.u0 + 0.5 + a * (b.u1 - b.u0 - 1);
    const v = b.v0 + 0.5 + c * (b.v1 - b.v0 - 1);
    if (!free(u, v)) continue;
    const ang = hash01(Math.floor(r * 1e6), k, 3) * Math.PI * 2;
    return { key: `${room.id}:stand:${k}`, room: room.id, floor: room.floor, u: r2(u), v: r2(v), y: 0, pose: 'stehen', fu: r2(Math.cos(ang)), fv: r2(Math.sin(ang)), action };
  }
  const u = (b.u0 + b.u1) / 2;
  const v = (b.v0 + b.v1) / 2;
  return { key: `${room.id}:stand:c`, room: room.id, floor: room.floor, u: r2(u), v: r2(v), y: 0, pose: 'stehen', fu: 0, fv: 1, action };
}

const seatOn = (it: FurnItem, room: ResRoomDef, slot: number, slots: number, action: SpotAction, seat = 0.46): Spot => {
  const span = Math.max(0, it.w - 0.7);
  const side = slots <= 1 ? 0 : -span / 2 + (span * slot) / (slots - 1);
  return spotAtItem(it, room, 'sitzen', { off: 0.12, side, seat, action });
};

/** Platz einer Person zu einer absoluten Spielminute */
export function personStateAt(res: Resident, abs: number): PersonState {
  const unit = RES_UNITS.find((u) => u.id === res.unit) as ResUnit;
  const h = RES_HOUSE_BY_ID.get(res.house)!;
  const s = unitStateAt(unit, abs);
  if (!s.home) return { activity: s.activity, spot: null, label: s.activity === 'urlaub' ? 'verreist' : 'unterwegs' };
  const rooms = unitRooms(h, res.unit);
  const items = interiorOf(h.id).items.filter((i) => i.unit === res.unit);
  const roomOf = (it: FurnItem) => rooms.find((r) => r.id === it.room)!;
  const byKind = (k: FurnItem['kind'], label?: string) => items.filter((i) => i.kind === k && (!label || roomOf(i).label === label));
  const room = (kind: ResRoomDef['kind'], label?: string) => rooms.find((r) => r.kind === kind && (!label || r.label === label)) ?? rooms.find((r) => r.kind === kind) ?? rooms[0];
  const kid = res.kind === 'kind';
  const slot = Math.floor(abs / 23);
  const rnd = hash01(res.seed, slot, 17);

  // --- Schlafen: Bett (Doppelbett: zwei Hälften), Kinder im Kinderzimmer
  if (s.asleep) {
    // Schlafplätze verteilen: Doppelbett = zwei Plätze; Erwachsene zuerst im Schlafzimmer, Kinder im Kinderzimmer
    type Slot = { bed: FurnItem; side: number };
    const slotsOf = (beds: FurnItem[]): Slot[] => beds.flatMap((b) => (b.w > 1.4 ? [{ bed: b, side: -0.42 }, { bed: b, side: 0.42 }] : [{ bed: b, side: 0 }]));
    const beds = [...byKind('bett'), ...byKind('matratze')];
    const kidBeds = slotsOf(beds.filter((b) => roomOf(b).label === 'Kinderzimmer'));
    const adultBeds = slotsOf(beds.filter((b) => roomOf(b).label !== 'Kinderzimmer'));
    const household = residentsOf(res.unit);
    const kids = household.filter((x) => x.kind === 'kind');
    const adults = household.filter((x) => x.kind !== 'kind');
    const pool = kid ? [...kidBeds, ...adultBeds.slice(adults.length)] : [...adultBeds, ...kidBeds.slice(kids.length)];
    const rank = (kid ? kids : adults).findIndex((x) => x.id === res.id);
    const slot = pool[rank];
    if (slot) {
      const sp = spotAtItem(slot.bed, roomOf(slot.bed), 'liegen', { off: slot.bed.d / 2 - 0.15, side: slot.side, y: slot.bed.kind === 'matratze' ? 0.22 : 0.52 });
      // Kopf zur Wand: Blickrichtung (Fußende → Kopf) zeigt nach hinten
      return { activity: 'schlaeft', spot: { ...sp, fu: -sp.fu, fv: -sp.fv }, label: 'schläft' };
    }
    // keine Bett mehr frei: zuerst das Sofa, danach eine Isomatte im Wohnzimmer
    const overflow = rank - pool.length;
    const sofaBed = byKind('sofa')[0];
    if (sofaBed && overflow === 0) {
      const [su, sv] = sideDir(sofaBed);
      const sp = spotAtItem(sofaBed, roomOf(sofaBed), 'liegen', { off: 0.05, side: -sofaBed.w / 2 + 0.25, y: 0.48 });
      return { activity: 'schlaeft', spot: { ...sp, fu: su, fv: sv }, label: 'schläft auf dem Sofa' };
    }
    const mat = standSpot(h, room('wohnen'), (res.seed % 1000) / 1000 + overflow * 0.13);
    return { activity: 'schlaeft', spot: { ...mat, key: `${mat.key}:matte`, pose: 'liegen', y: 0.06 }, label: 'schläft auf einer Isomatte' };
  }

  // Wer macht die Hauptaktivität? Person 0 (bzw. eine Erwachsene); Kinder eigene Beschäftigung
  const lead = res.index === 0;
  const sofa = byKind('sofa')[0];
  switch (s.activity) {
    case 'tv':
      if (sofa && (!kid || rnd < 0.6)) return { activity: 'tv', spot: seatOn(sofa, roomOf(sofa), res.index % 3, 3, rnd < 0.2 ? 'handy' : null), label: 'schaut Fernsehen' };
      break;
    case 'pc': {
      const chair = byKind('buerostuhl')[0];
      if (lead && chair) return { activity: 'pc', spot: spotAtItem(chair, roomOf(chair), 'sitzen', { off: 0.05, seat: 0.55, action: 'tippen' }), label: 'sitzt am Computer' };
      if (sofa && !kid) return { activity: 'tv', spot: seatOn(sofa, roomOf(sofa), 1, 3, 'handy'), label: 'sitzt auf dem Sofa' };
      break;
    }
    case 'kocht': {
      const stove = byKind('herd')[0] ?? byKind('spuele')[0] ?? byKind('unterschrank')[0];
      if (lead && stove) return { activity: 'kocht', spot: spotAtItem(stove, roomOf(stove), 'stehen', { off: 0.62, action: 'tippen', face: 'back' }), label: 'kocht' };
      const chairs = byKind('stuhl');
      if (chairs.length) {
        const c = chairs[res.index % chairs.length];
        return { activity: 'wach', spot: spotAtItem(c, roomOf(c), 'sitzen', { off: 0.02, seat: 0.47, action: rnd < 0.4 ? 'kaffee' : null }), label: 'sitzt am Tisch' };
      }
      break;
    }
    default:
      break;
  }
  // Morgens/abends im Bad
  if (s.room === 'bad' && lead) {
    const sink = byKind('waschtisch')[0];
    if (sink) return { activity: 'wach', spot: spotAtItem(sink, roomOf(sink), 'stehen', { off: 0.55, face: 'back' }), label: 'im Bad' };
  }
  // Kinder: im Kinderzimmer (Schreibtisch oder Spielen)
  if (kid) {
    const desk = byKind('schreibtisch', 'Kinderzimmer')[0];
    const chair = desk ? items.find((i) => i.room === desk.room && i.kind === 'stuhl') : undefined;
    if (chair && rnd < 0.5) return { activity: 'wach', spot: spotAtItem(chair, roomOf(chair), 'sitzen', { off: 0.02, seat: 0.47, action: 'tippen' }), label: 'macht Hausaufgaben' };
    return { activity: 'wach', spot: standSpot(h, room('schlafen', 'Kinderzimmer'), rnd, rnd < 0.5 ? 'handy' : null), label: 'spielt' };
  }
  // Sonst: Hauptperson im Aufenthaltsraum der Wohnung, andere im Wohnzimmer bzw. verteilt
  const target = lead ? room(s.room ?? 'wohnen') : rnd < 0.55 ? room('wohnen') : rooms[Math.floor(rnd * rooms.length) % rooms.length];
  if (target.kind === 'wohnen' && sofa && rnd < 0.45) return { activity: 'wach', spot: seatOn(sofa, roomOf(sofa), (res.index + 1) % 3, 3, rnd < 0.25 ? 'handy' : rnd < 0.35 ? 'kaffee' : null), label: 'sitzt im Wohnzimmer' };
  const actions: SpotAction[] = [null, 'handy', 'kaffee', 'umschauen', 'telefonieren', null];
  return { activity: 'wach', spot: standSpot(h, target, rnd, actions[Math.floor(hash01(res.seed, slot, 5) * actions.length)]), label: `ist im ${target.label}`.replace('im Küche', 'in der Küche') };
}

// ---------------------------------------------------------------- Wege
export interface Waypoint {
  u: number;
  v: number;
  floor: number;
  /** Höhe über dem Fußboden des Geschosses `floor` (Treppe) */
  y: number;
}

/**
 * Weg durch das Haus von (fromRoom, Position) zu (toRoom, Position): über Innentüren (Breitensuche im Türgraph),
 * zwischen Geschossen über die Treppe der Wohnung. Rückgabe: Wegpunkte ohne Startpunkt.
 */
export function pathBetween(h: ResHouse, from: { room: string; u: number; v: number }, to: { room: string; u: number; v: number }): Waypoint[] {
  const rooms = new Map(h.rooms.map((r) => [r.id, r]));
  const a = rooms.get(from.room);
  const b = rooms.get(to.room);
  if (!a || !b) return [];
  const out: Waypoint[] = [];
  const doorPt = (d: (typeof h.innerDoors)[number]): Waypoint => (d.along === 'v' ? { u: d.at, v: d.c, floor: d.floor, y: 0 } : { u: d.c, v: d.at, floor: d.floor, y: 0 });
  const route = (startRoom: string, goalRoom: string, floor: number) => {
    if (startRoom === goalRoom) return;
    const prev = new Map<string, { room: string; door: (typeof h.innerDoors)[number] } | null>([[startRoom, null]]);
    const queue = [startRoom];
    while (queue.length && !prev.has(goalRoom)) {
      const cur = queue.shift()!;
      for (const d of h.innerDoors) {
        if (d.floor !== floor || (d.a !== cur && d.b !== cur)) continue;
        const nxt = d.a === cur ? d.b : d.a;
        if (prev.has(nxt)) continue;
        prev.set(nxt, { room: cur, door: d });
        queue.push(nxt);
      }
    }
    const doors: Waypoint[] = [];
    let cur = goalRoom;
    while (prev.get(cur)) {
      const p = prev.get(cur)!;
      doors.unshift(doorPt(p.door));
      cur = p.room;
    }
    out.push(...doors);
  };
  if (a.floor === b.floor) {
    route(a.id, b.id, a.floor);
  } else {
    // Treppe zwischen den Geschossen (Einfamilien-/Reihenhaus: im Flur; steigt in +v)
    const stair = h.stairs.find((s) => s.floor === Math.min(a.floor, b.floor));
    const lower = h.rooms.find((r) => r.floor === stair?.floor && stair && r.box.u0 <= stair.box.u0 + 0.01 && r.box.u1 >= stair.box.u1 - 0.01 && r.box.v0 <= stair.box.v0 + 0.01 && r.box.v1 >= stair.box.v1 - 0.01 && (r.unit === a.unit || r.unit === null));
    const upper = h.rooms.find((r) => stair && r.floor === stair.floor + 1 && r.box.u0 <= stair.box.u0 + 0.01 && r.box.u1 >= stair.box.u1 - 0.01 && r.box.v0 <= stair.box.v0 + 0.01 && r.box.v1 >= stair.box.v1 - 0.01);
    if (!stair || !lower || !upper) return [{ u: to.u, v: to.v, floor: b.floor, y: 0 }];
    const cu = (stair.box.u0 + stair.box.u1) / 2;
    const bottom: Waypoint = { u: cu, v: stair.box.v0 - 0.3, floor: stair.floor, y: 0 };
    const top: Waypoint = { u: cu, v: stair.box.v1 + 0.05, floor: stair.floor + 1, y: 0 };
    const rise = (h.floorH);
    const mid: Waypoint = { u: cu, v: (stair.box.v0 + stair.box.v1) / 2, floor: stair.floor, y: rise / 2 };
    const end: Waypoint = { u: cu, v: stair.box.v1, floor: stair.floor, y: rise };
    if (a.floor < b.floor) {
      route(a.id, lower.id, a.floor);
      out.push(bottom, mid, end, top);
      route(upper.id, b.id, b.floor);
    } else {
      route(a.id, upper.id, a.floor);
      out.push(top, { ...end }, { ...mid }, bottom);
      route(lower.id, b.id, b.floor);
    }
  }
  out.push({ u: to.u, v: to.v, floor: b.floor, y: 0 });
  return out;
}

/** Eingangsplatz einer Wohnung (hinter der Haus- bzw. Wohnungstür) */
export function entrySpot(h: ResHouse, unit: string): { room: string; u: number; v: number; floor: number } {
  const flur = h.rooms.find((r) => r.unit === unit && r.kind === 'flur' && (h.type === 'mfh' || r.floor === 0))!;
  if (h.type !== 'mfh') return { room: flur.id, u: h.doorU, v: h.body.v0 + 0.6, floor: 0 };
  // Wohnungstür: Tür zwischen Treppenhaus und Flur
  const d = h.innerDoors.find((x) => (x.a === flur.id || x.b === flur.id) && h.rooms.find((r) => r.id === (x.a === flur.id ? x.b : x.a))?.kind === 'treppe');
  const p = d ? (d.along === 'v' ? { u: d.at, v: d.c } : { u: d.c, v: d.at }) : { u: (flur.box.u0 + flur.box.u1) / 2, v: flur.box.v0 + 0.6 };
  return { room: flur.id, u: p.u, v: p.v, floor: flur.floor };
}
