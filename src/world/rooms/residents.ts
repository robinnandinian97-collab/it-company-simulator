import { Group, PointLight, type SkinnedMesh, type Vector3 } from 'three';
import type { WorldContext } from '../WorldContext';
import { gameStore } from '@/state/gameStore';
import { sound } from '@/core/events';
import { npcLook, type CharacterLook } from '@/data/characters';
import { RES_BENCHES, RES_HOUSE_BY_ID, RES_PLAYGROUNDS, RES_UNITS, type ResHouse } from '@/data/residential';
import { createCharacter, disposeCharacter } from '../characters/build';
import { createHuman, humansReady } from '../characters/human';
import { SEAT, type UpperAction } from '../characters/poses';
import { skyAt } from '../atmosphere';
import { hash01, profileOf, roomLit, tvOn, unitStateAt } from '@/systems/residential/schedule';
import { entrySpot, pathBetween, personStateAt, residentsOf, type Resident, type Spot, type Waypoint } from '@/systems/residents/residents';
import type { ResidentialHandle } from './residential';

/**
 * Bewohner der Wohnsiedlung in der Spielwelt (Erweiterung W5).
 *
 * - In Häusern mit geladenem Innenraum (W4) erscheinen die Bewohner als animierte Figuren (höchstens MAX_INSIDE,
 *   die nächsten zuerst) und folgen dem NPC-System (systems/residents): schlafen im Bett, sitzen vor dem Fernseher
 *   oder am Schreibtisch, kochen am Herd, gehen über Türen und Treppen durch die Wohnung.
 * - Wer das Haus verlässt, geht durch die Haustür über den Gartenweg zur Straße; wer heimkommt, kommt die Straße
 *   entlang und verschwindet im Haus.
 * - Nachmittags spielen Kinder auf den Spielplätzen der Grünhöfe, ein Elternteil sitzt auf der Bank.
 * - Drei Innenraum-Leuchten (fester Satz, kein Shader-Neuaufbau) wandern in beleuchtete Räume mit Bewohnern, damit
 *   die Figuren dort hell sind – und werfen Licht durch die Fenster nach draußen.
 * - Geräuschpegel aus den Wohnungen (Fernsehen, Musik, Küche) für die Klangkulisse.
 */
export interface ResidentsHandle {
  /** sichtbare Bewohner (Test/Debug) */
  visible(): { id: string; name: string; label: string; pose: string; x: number; y: number; z: number }[];
  /** Pegel 0…1 für die Klangkulisse (Fernseher, Musik) am Spielerort */
  soundLevels(): { tv: number; music: number };
  /** Platz einer Person vorgeben (Einbruch: aufwachen, nachsehen) bzw. freigeben (null) */
  setOverride(resId: string, spot: Spot | null, label?: string): void;
  /** Wohnung bevorzugt darstellen (laufender Einbruch) */
  focus(unit: string | null): void;
  /** aktuelle Lage einer sichtbaren Person */
  where(resId: string): { room: string; u: number; v: number; floor: number; pose: string; walking: boolean; x: number; y: number; z: number } | null;
}

interface Figure {
  root: Group;
  anim: { speed: number; set(m: 'stehen' | 'gehen' | 'rennen' | 'sitzen', a?: UpperAction | null, o?: { seat?: number }): void; update(dt: number): void };
  skins: SkinnedMesh[];
  dispose(): void;
}
function makeFigure(look: CharacterLook, seed: number): Figure {
  const h = humansReady() ? createHuman(look, seed) : null;
  if (h) return { root: h.root, anim: h.anim, skins: h.skins, dispose: h.dispose };
  const ch = createCharacter(look, seed);
  return { root: ch.root, anim: ch.anim, skins: [], dispose: () => disposeCharacter(ch) };
}

const MAX_INSIDE = 14;
const MAX_OUTSIDE = 8;
const st = () => gameStore.getState();
const absNow = () => {
  const s = st();
  return (s.time.day - 1) * 1440 + s.time.minute;
};

/** Lokal (u/v) → Welt ohne Rundung */
const wx = (h: ResHouse, u: number, v: number) => h.frame.cx + h.frame.ax * u + h.frame.ix * v;
const wz = (h: ResHouse, u: number, v: number) => h.frame.cz + h.frame.az * u + h.frame.iz * v;
const floorY = (h: ResHouse, f: number) => h.plinth + 0.05 + f * h.floorH;

interface Inside {
  res: Resident;
  h: ResHouse;
  fig: Figure;
  room: string;
  u: number;
  v: number;
  floor: number;
  y: number;
  path: Waypoint[];
  /** Raum je Wegpunkt (für den Raum der Figur unterwegs) */
  spot: Spot | null;
  spotKey: string;
  label: string;
  /** geht zur Tür hinaus (danach draußen weiter) */
  leaving: boolean;
  next: number;
}

interface Outside {
  id: string;
  fig: Figure;
  pts: { x: number; z: number; y: number }[];
  speed: number;
  /** am Ziel: verschwinden (Haus betreten bzw. außer Sicht) */
  onDone?: () => void;
  sitAt?: { yaw: number; seat: number };
  /** Runde wiederholen (Kinder auf dem Spielplatz) */
  loop?: { x: number; z: number; y: number }[];
  action?: UpperAction | null;
}

export function buildResidents(ctx: WorldContext, residential: ResidentialHandle, playerPos: () => Vector3): ResidentsHandle {
  const root = new Group();
  root.name = 'residents';
  root.userData.noBatch = true;
  ctx.scene.add(root);
  const inside = new Map<string, Inside>();
  const outside = new Map<string, Outside>();
  /** zuletzt bekannter Zustand „zu Hause“ je Person (für Kommen/Gehen) */
  const wasHome = new Map<string, boolean>();
  /** vorgegebene Plätze (Einbruch) */
  const overrides = new Map<string, { spot: Spot; label: string }>();
  let focusUnit: string | null = null;
  const lights: PointLight[] = [];
  for (let i = 0; i < 3; i++) {
    const l = new PointLight(0xffe2b8, 0, 6.5, 1.6);
    l.castShadow = false;
    l.position.set(0, -60, 0);
    l.name = 'residentRoomLight';
    ctx.scene.add(l);
    lights.push(l);
  }

  const lookOf = (r: Resident): CharacterLook => {
    const look = npcLook(r.role, r.seed, { figure: r.figure });
    if (r.kind === 'kind') look.height = Math.min(look.height, 0.72 + hash01(r.seed, 9) * 0.12);
    return look;
  };

  // ---------------------------------------------------------------- Drinnen
  const place = (p: Inside) => {
    const h = p.h;
    p.fig.root.position.set(wx(h, p.u, p.v), floorY(h, p.floor) + p.y, wz(h, p.u, p.v));
  };
  const faceTo = (p: Inside, du: number, dv: number) => {
    const dx = p.h.frame.ax * du + p.h.frame.ix * dv;
    const dz = p.h.frame.az * du + p.h.frame.iz * dv;
    p.fig.root.rotation.order = 'YXZ';
    p.fig.root.rotation.set(0, Math.atan2(-dx, -dz), 0);
  };
  const settle = (p: Inside) => {
    const s = p.spot;
    if (!s) return;
    p.u = s.u;
    p.v = s.v;
    p.floor = s.floor;
    p.room = s.room;
    p.y = s.y;
    if (s.pose === 'liegen') {
      const dx = p.h.frame.ax * s.fu + p.h.frame.ix * s.fv;
      const dz = p.h.frame.az * s.fu + p.h.frame.iz * s.fv;
      p.fig.root.rotation.order = 'YXZ';
      // gekippt (Kopf zeigt nach +Z lokal), dann zur Kopfseite gedreht
      p.fig.root.rotation.set(Math.PI / 2, Math.atan2(dx, dz), 0);
      p.y = s.y + 0.12;
      p.fig.anim.set('stehen', null);
    } else {
      faceTo(p, s.fu, s.fv);
      if (s.pose === 'sitzen') p.fig.anim.set('sitzen', s.action as UpperAction | null, { seat: s.seat ?? SEAT.sofa });
      else p.fig.anim.set('stehen', s.action as UpperAction | null);
    }
    place(p);
  };

  const spawnInside = (res: Resident, h: ResHouse, spot: Spot, label: string, at?: { room: string; u: number; v: number; floor: number }) => {
    const fig = makeFigure(lookOf(res), res.seed);
    fig.root.name = 'person';
    root.add(fig.root);
    const p: Inside = { res, h, fig, room: spot.room, u: spot.u, v: spot.v, floor: spot.floor, y: 0, path: [], spot, spotKey: spot.key, label, leaving: false, next: 0 };
    inside.set(res.id, p);
    if (at) {
      p.room = at.room;
      p.u = at.u;
      p.v = at.v;
      p.floor = at.floor;
      p.path = pathBetween(h, at, spot);
      p.fig.anim.set('gehen');
      place(p);
    } else settle(p);
    return p;
  };
  const removeInside = (id: string) => {
    const p = inside.get(id);
    if (!p) return;
    p.fig.dispose();
    p.fig.root.removeFromParent();
    inside.delete(id);
  };

  /** Person ist auf dem Weg nach draußen: erst zur Wohnungs-/Haustür, dann über den Gartenweg */
  const startLeaving = (p: Inside) => {
    const e = entrySpot(p.h, p.res.unit);
    p.leaving = true;
    p.spot = null;
    p.spotKey = 'raus';
    p.label = 'geht aus dem Haus';
    p.path = pathBetween(p.h, { room: p.room, u: p.u, v: p.v }, e);
    p.fig.root.rotation.x = 0;
    p.y = 0;
  };

  // ---------------------------------------------------------------- Draußen (Haustür ↔ Straße, Spielplatz)
  const walkOut = (res: Resident, h: ResHouse, arriving: boolean, delay = 0) => {
    if (outside.size >= MAX_OUTSIDE || outside.has(res.id)) return;
    const door = { x: wx(h, h.doorU, h.body.v0 - 0.8), z: wz(h, h.doorU, h.body.v0 - 0.8), y: 0 };
    const gate = { x: wx(h, h.doorU, -1.2), z: wz(h, h.doorU, -1.2), y: 0.1 };
    // auf dem Gehweg 35 m in eine Richtung (zufällig je Person und Tag)
    const dir = hash01(res.seed, Math.floor(absNow() / 1440)) < 0.5 ? -1 : 1;
    const far = { x: gate.x + h.frame.ax * dir * 35, z: gate.z + h.frame.az * dir * 35, y: 0.1 };
    const fig = makeFigure(lookOf(res), res.seed);
    root.add(fig.root);
    const pts = arriving ? [far, gate, door] : [door, gate, far];
    fig.root.position.set(pts[0].x, pts[0].y, pts[0].z);
    fig.root.visible = delay <= 0;
    fig.anim.set('gehen');
    const o: Outside = { id: res.id, fig, pts: pts.slice(1), speed: res.kind === 'senior' ? 0.85 : 1.2, onDone: undefined };
    (o as Outside & { delay?: number }).delay = delay;
    outside.set(res.id, o);
  };
  const removeOutside = (id: string) => {
    const o = outside.get(id);
    if (!o) return;
    o.fig.dispose();
    o.fig.root.removeFromParent();
    outside.delete(id);
  };

  // Spielplätze: nachmittags Kinder (Familien zu Hause) und ein Elternteil auf der Bank
  const playKey = new Map<string, number>();
  const updatePlaygrounds = (px: number, pz: number) => {
    const s = st();
    const m = s.time.minute;
    const sky = skyAt(m);
    const open = m >= 14 * 60 && m < 19 * 60 && sky.night < 0.3;
    RES_PLAYGROUNDS.forEach((pg, bi) => {
      const cx = (pg.minX + pg.maxX) / 2;
      const cz = (pg.minZ + pg.maxZ) / 2;
      const near = Math.hypot(cx - px, cz - pz) < 70;
      const key = `play-${bi}`;
      const abs = absNow();
      const families = RES_UNITS.filter((u) => u.house.includes(`b${bi + 1}_3`) && profileOf(u).kind === 'familie' && unitStateAt(u, abs).home);
      const want = open && near ? Math.min(3, families.length) : 0;
      if (playKey.get(key) === want) return;
      playKey.set(key, want);
      for (let k = 0; k < 4; k++) removeOutside(`${key}-${k}`);
      for (let k = 0; k < want; k++) {
        const seed = (families[k].seed + 31) >>> 0;
        const look = npcLook('jugendlicher', seed);
        look.height = 0.7 + hash01(seed, 1) * 0.12;
        const fig = makeFigure(look, seed);
        root.add(fig.root);
        const pts = Array.from({ length: 8 }, (_, i) => ({ x: pg.minX + 1 + hash01(seed, i, 1) * (pg.maxX - pg.minX - 2), z: pg.minZ + 1 + hash01(seed, i, 2) * (pg.maxZ - pg.minZ - 2), y: 0.08 }));
        fig.root.position.set(pts[0].x, 0.08, pts[0].z);
        fig.anim.set('gehen');
        outside.set(`${key}-${k}`, { id: `${key}-${k}`, fig, pts: pts.slice(1), speed: 1.6, loop: pts });
      }
      if (want > 0) {
        const bench = RES_BENCHES[bi * 2];
        const seed = (families[0].seed + 77) >>> 0;
        const fig = makeFigure(npcLook(hash01(seed, 2) < 0.5 ? 'passantin' : 'passant', seed), seed);
        root.add(fig.root);
        fig.root.position.set(bench.x, 0, bench.z);
        fig.root.rotation.y = bench.rotY + Math.PI;
        fig.anim.set('sitzen', 'handy', { seat: SEAT.bench });
        outside.set(`${key}-3`, { id: `${key}-3`, fig, pts: [], speed: 0, sitAt: { yaw: bench.rotY, seat: SEAT.bench }, action: 'handy' });
      }
    });
  };

  // ---------------------------------------------------------------- Abgleich mit dem NPC-System
  let syncT = 0;
  let lastMin = -1;
  const sync = () => {
    const pos = playerPos();
    const abs = absNow();
    const loaded = residential.interiorsLoaded().map((id) => RES_HOUSE_BY_ID.get(id)!).filter(Boolean);
    const cand: { res: Resident; h: ResHouse; d: number }[] = [];
    for (const h of loaded) {
      const d = Math.hypot((h.rect.minX + h.rect.maxX) / 2 - pos.x, (h.rect.minZ + h.rect.maxZ) / 2 - pos.z);
      for (const u of h.units) for (const r of residentsOf(u.id)) cand.push({ res: r, h, d: u.id === focusUnit ? -1 : d });
    }
    cand.sort((a, b) => a.d - b.d);
    const allowed = new Set(cand.slice(0, MAX_INSIDE * 2).map((c) => c.res.id));
    let shown = 0;
    for (const c of cand) {
      const ov = overrides.get(c.res.id);
      const state = ov ? { activity: 'wach' as const, spot: ov.spot, label: ov.label } : personStateAt(c.res, abs);
      const was = wasHome.get(c.res.id);
      const home = !!state.spot;
      wasHome.set(c.res.id, home);
      const p = inside.get(c.res.id);
      if (!allowed.has(c.res.id)) {
        if (p) removeInside(c.res.id);
        continue;
      }
      if (!home) {
        // gerade gegangen: zur Tür und hinaus (nur wenn die Figur schon sichtbar war)
        if (p && !p.leaving && was) startLeaving(p);
        else if (!p) {
          /* nicht zu Hause */
        }
        continue;
      }
      if (shown >= MAX_INSIDE) {
        if (p) removeInside(c.res.id);
        continue;
      }
      shown++;
      if (!p) {
        if (was === false) {
          // heimgekommen: draußen die Straße entlang zur Haustür, dann drinnen zum Platz
          walkOut(c.res, c.h, true);
          const o = outside.get(c.res.id);
          if (o) {
            const res = c.res;
            const h = c.h;
            o.onDone = () => spawnInside(res, h, state.spot!, state.label, entrySpot(h, res.unit));
          } else spawnInside(c.res, c.h, state.spot!, state.label);
        } else if (!outside.has(c.res.id)) spawnInside(c.res, c.h, state.spot!, state.label);
        continue;
      }
      p.label = state.label;
      if (p.leaving) {
        // doch wieder da (Wechsel innerhalb einer Minute)
        p.leaving = false;
      }
      if (state.spot!.key !== p.spotKey) {
        p.spot = state.spot;
        p.spotKey = state.spot!.key;
        p.fig.root.rotation.x = 0;
        p.y = 0;
        p.path = pathBetween(c.h, { room: p.room, u: p.u, v: p.v }, state.spot!);
        p.fig.anim.set('gehen');
      }
    }
    // Häuser nicht mehr geladen → Figuren weg
    for (const [id, p] of inside) if (!loaded.includes(p.h)) removeInside(id);
    updatePlaygrounds(pos.x, pos.z);
    placeLights(abs);
  };

  // Leuchten in beleuchtete Räume mit Bewohnern (nächste zuerst)
  const placeLights = (abs: number) => {
    const dark = skyAt(st().time.minute).night > 0.35;
    const pos = playerPos();
    const rooms = new Map<string, { h: ResHouse; room: string; d: number; tv: boolean }>();
    if (dark) {
      for (const p of inside.values()) {
        if (p.path.length || !p.spot) continue;
        const room = p.h.rooms.find((r) => r.id === p.spot!.room)!;
        const unit = RES_UNITS.find((u) => u.id === p.res.unit)!;
        if (!roomLit(unit, room.kind, abs, true)) continue;
        const x = wx(p.h, (room.box.u0 + room.box.u1) / 2, (room.box.v0 + room.box.v1) / 2);
        const z = wz(p.h, (room.box.u0 + room.box.u1) / 2, (room.box.v0 + room.box.v1) / 2);
        rooms.set(room.id, { h: p.h, room: room.id, d: Math.hypot(x - pos.x, z - pos.z), tv: room.kind === 'wohnen' && tvOn(unit, abs) });
      }
    }
    const list = [...rooms.values()].sort((a, b) => a.d - b.d).slice(0, lights.length);
    lights.forEach((l, i) => {
      const r = list[i];
      if (!r) {
        l.intensity = 0;
        l.position.y = -60;
        return;
      }
      const room = r.h.rooms.find((x) => x.id === r.room)!;
      l.position.set(wx(r.h, (room.box.u0 + room.box.u1) / 2, (room.box.v0 + room.box.v1) / 2), room.y0 + room.h - 0.35, wz(r.h, (room.box.u0 + room.box.u1) / 2, (room.box.v0 + room.box.v1) / 2));
      l.color.set(r.tv ? 0x9fb4ff : 0xffe2b8);
      l.intensity = r.tv ? 2.2 : 3.2;
    });
  };

  // ---------------------------------------------------------------- Bild für Bild
  ctx.updaters.push((dt, _el, pos) => {
    const inArea = pos.z > 60 && pos.z < 300 && pos.x > 30 && pos.x < 470;
    if (!inArea) {
      if (inside.size || outside.size) {
        for (const id of [...inside.keys()]) removeInside(id);
        for (const id of [...outside.keys()]) removeOutside(id);
        playKey.clear();
      }
      for (const l of lights) l.intensity = 0;
      return;
    }
    const minute = absNow();
    syncT -= dt;
    if (syncT <= 0 || minute !== lastMin) {
      syncT = 1;
      lastMin = minute;
      sync();
    }
    // Drinnen: Wege gehen, Posen
    for (const [id, p] of inside) {
      if (p.path.length) {
        const w = p.path[0];
        const tx = w.u - p.u;
        const tv = w.v - p.v;
        const dist = Math.hypot(tx, tv);
        const speed = p.res.kind === 'senior' ? 0.7 : p.res.kind === 'kind' ? 1.2 : 1.0;
        const step = Math.min(dist, speed * dt);
        if (dist > 0.001) {
          p.u += (tx / dist) * step;
          p.v += (tv / dist) * step;
          faceTo(p, tx / dist, tv / dist);
        }
        // Treppe: Höhe zwischen den Wegpunkten angleichen
        const ty = floorY(p.h, w.floor) + w.y;
        const cy = floorY(p.h, p.floor) + p.y;
        const ny = dist > 0.001 ? cy + ((ty - cy) * step) / dist : ty;
        p.floor = w.floor;
        p.y = ny - floorY(p.h, p.floor);
        place(p);
        p.fig.anim.speed = speed;
        if (dist <= step + 0.001) {
          p.path.shift();
          // Raum am Ziel/Türdurchgang nachführen
          const room = p.h.rooms.find((r) => r.floor === p.floor && p.u >= r.box.u0 - 0.05 && p.u <= r.box.u1 + 0.05 && p.v >= r.box.v0 - 0.05 && p.v <= r.box.v1 + 0.05);
          if (room) p.room = room.id;
          if (!p.path.length) {
            if (p.leaving) {
              const res = p.res;
              const h = p.h;
              const fl = p.floor;
              removeInside(id);
              walkOut(res, h, false, fl * 6);
              continue;
            }
            settle(p);
          }
        }
      }
      p.fig.anim.update(dt);
    }
    // Draußen: Wegpunkte abgehen
    for (const [id, o] of outside) {
      const od = o as Outside & { delay?: number };
      if (od.delay && od.delay > 0) {
        od.delay -= dt;
        if (od.delay <= 0) o.fig.root.visible = true;
        else continue;
      }
      if (o.pts.length) {
        const t = o.pts[0];
        const r = o.fig.root.position;
        const dx = t.x - r.x;
        const dz = t.z - r.z;
        const d = Math.hypot(dx, dz);
        const step = Math.min(d, o.speed * dt);
        if (d > 0.001) {
          r.x += (dx / d) * step;
          r.z += (dz / d) * step;
          r.y = t.y;
          o.fig.root.rotation.y = Math.atan2(-dx, -dz);
        }
        o.fig.anim.speed = o.speed;
        if (d <= step + 0.001) {
          o.pts.shift();
          if (!o.pts.length && o.loop) o.pts = o.loop.slice();
        }
        if (!o.pts.length && !o.sitAt) {
          const done = o.onDone;
          removeOutside(id);
          done?.();
          continue;
        }
      }
      o.fig.anim.update(dt);
    }
    // Küche: gelegentlich Geschirrklappern aus der Nähe
    if (Math.random() < dt * 0.25) {
      for (const p of inside.values()) {
        if (p.spot?.action !== 'tippen' || p.label !== 'kocht' || p.path.length) continue;
        const d = Math.hypot(p.fig.root.position.x - pos.x, p.fig.root.position.z - pos.z);
        if (d < 14) sound(Math.random() < 0.5 ? 'place' : 'drawer', Math.max(0.05, 0.3 - d * 0.018));
        break;
      }
    }
  });

  return {
    setOverride: (resId, spot, label) => {
      if (spot) overrides.set(resId, { spot, label: label ?? 'ist wach' });
      else overrides.delete(resId);
      syncT = 0;
    },
    focus: (unit) => {
      focusUnit = unit;
      if (!unit) overrides.clear();
      syncT = 0;
    },
    where: (resId) => {
      const p = inside.get(resId);
      if (!p) return null;
      return { room: p.room, u: p.u, v: p.v, floor: p.floor, pose: p.path.length ? 'gehen' : p.spot?.pose ?? 'gehen', walking: p.path.length > 0, x: p.fig.root.position.x, y: p.fig.root.position.y, z: p.fig.root.position.z };
    },
    visible: () =>
      [...inside.values()].map((p) => ({ id: p.res.id, name: `${p.res.first} ${p.res.last}`, label: p.label, pose: p.path.length ? 'gehen' : p.spot?.pose ?? 'gehen', x: p.fig.root.position.x, y: p.fig.root.position.y, z: p.fig.root.position.z })),
    soundLevels: () => {
      const pos = playerPos();
      if (pos.z < 60 || pos.z > 300) return { tv: 0, music: 0 };
      const abs = absNow();
      let tv = 0;
      let music = 0;
      for (const id of residential.interiorsLoaded()) {
        const h = RES_HOUSE_BY_ID.get(id);
        if (!h) continue;
        const cx = (h.rect.minX + h.rect.maxX) / 2;
        const cz = (h.rect.minZ + h.rect.maxZ) / 2;
        const inHouse = pos.x > h.rect.minX && pos.x < h.rect.maxX && pos.z > h.rect.minZ && pos.z < h.rect.maxZ;
        const d = Math.max(1, Math.hypot(cx - pos.x, cz - pos.z) - 4);
        const k = (inHouse ? 1 : 0.35) / (1 + (d * d) / 30);
        for (const u of h.units) {
          const s = unitStateAt(u, abs);
          if (s.activity === 'tv') tv = Math.max(tv, k);
          // Musik: manche Wohnungen abends (Student/innen, Singles), reproduzierbar je Tag
          const p = profileOf(u);
          const m = st().time.minute;
          if (s.home && !s.asleep && (p.kind === 'student' || p.kind === 'single') && m > 18 * 60 && hash01(u.seed, Math.floor(abs / 1440), 41) < 0.5) music = Math.max(music, k);
        }
      }
      return { tv: Math.min(1, tv), music: Math.min(1, music) };
    },
  };
}
