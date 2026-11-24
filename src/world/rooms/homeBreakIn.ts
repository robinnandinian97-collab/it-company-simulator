import './homeBreakIn.css';
import { BoxGeometry, Mesh, MeshBasicMaterial, Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import type { PlayerController } from '@/player/PlayerController';
import type { Collider } from '@/physics/CollisionWorld';
import { gameStore } from '@/state/gameStore';
import { bus, notify, sound } from '@/core/events';
import { formatClock } from '@/core/format';
import { h as el } from '@/ui/dom';
import { SPAWN } from '@/world/layout';
import { INV_ITEMS } from '@/data/inventoryItems';
import { RES_HOUSES, RES_HOUSE_BY_ID, RES_UNITS, type Box2, type ResHouse, type ResRoomDef, type ResUnit } from '@/data/residential';
import type { HomeEntry } from '@/types/homes';
import type { InfoAction, InfoRow, InfoSection } from '@/types/ui';
import { openInfo } from './interact';
import { skyAt } from '../atmosphere';
import { isNight } from '@/systems/night/time';
import { restrictionReason } from '@/systems/night/wanted';
import { ACTIVITY_LABEL, profileOf, roomLit, tvOn, unitStateAt } from '@/systems/residential/schedule';
import { footprint, interiorOf, SEARCH_LABEL, type FurnItem } from '@/systems/residential/interior';
import { emittedLevel, NOISE, perceived, sightRange, wakeThreshold, AWARE_DECAY, type NoiseKind } from '@/systems/residential/noise';
import { homeBlocked, homeBreakIn, homeDetected, homeEntryOptions, homeLeave, homeNote, homeSearch, homeTakeDevice, isEmptied, isTaken, windowTilted, type EntryOption } from '@/systems/residential/burglary';
import { carryCapacity, isWorn, totalWeight } from '@/systems/inventory/inventory';
import { personStateAt, residentsOf, standSpot, type Resident, type Spot } from '@/systems/residents/residents';
import type { ResidentialHandle } from './residential';
import type { ResidentsHandle } from './residents';

/**
 * EINBRUCH IN WOHNUNGEN in der Spielwelt (Erweiterung W6). Regeln: systems/residential/burglary (+ noise, loot).
 *
 * - Nachts mit Keller: an Haustür, Terrassen-/Hoftür und gekippten Erdgeschossfenstern „Einbruch planen“ –
 *   Fenster mit Beobachtung (Licht, Fernseher, Bewohner), Notizbuch, Ausrüstung, Zugängen mit Chance und Lärm.
 * - Schloss-Minispiel: Stifte nacheinander setzen (Linksklick oder Leertaste im grünen Bereich), Fehlversuche sind laut.
 * - Im Haus: echte Wände, Türen und Möbel als Kollision je Geschoss, Treppen begehbar. E durchsucht Möbel (mit
 *   Fortschritt) bzw. packt Geräte ein, C duckt. Jede Handlung macht Lärm – Bewohner hören ihn gedämpft durch Wände
 *   und Decken, wachen auf, schalten Licht an und sehen nach. Wer dich sieht, ruft die Polizei.
 * - Durch eine Tür (oder das Fenster) hinaus → Einbruch endet. Noch drin, wenn die Polizei kommt → Festnahme.
 */
export interface HomeBreakInHandle {
  /** Test/Debug: Zustand */
  debug(): { run: boolean; noise: number; crouch: boolean; aware: { id: string; state: string; level: number }[]; colliders: number; minigame: boolean };
  /** Test: Planungsfenster öffnen */
  openPlan(houseId: string, where: 'vorn' | 'hinten'): void;
  /** Test: Geräusch auslösen */
  noise(kind: NoiseKind): void;
  /** Test: Schloss-Minispiel sofort mit Güte beenden */
  finishPick(quality: number): void;
}

const st = () => gameStore.getState();
const absNow = () => {
  const s = st();
  return (s.time.day - 1) * 1440 + s.time.minute;
};
const HIT = new MeshBasicMaterial({ visible: false });
const BOX = new BoxGeometry(1, 1, 1);
const floorY = (h: ResHouse, f: number) => h.plinth + 0.05 + f * h.floorH;
/** lokal → Welt ohne Rundung */
const W = (h: ResHouse, u: number, v: number) => ({ x: h.frame.cx + h.frame.ax * u + h.frame.ix * v, z: h.frame.cz + h.frame.az * u + h.frame.iz * v });
const L = (h: ResHouse, x: number, z: number) => {
  const dx = x - h.frame.cx;
  const dz = z - h.frame.cz;
  return { u: dx * h.frame.ax + dz * h.frame.az, v: dx * h.frame.ix + dz * h.frame.iz };
};
const worldRect = (h: ResHouse, q: Box2) => {
  const a = W(h, q.u0, q.v0);
  const b = W(h, q.u1, q.v1);
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
};
const inBox = (q: Box2, u: number, v: number, pad = 0) => u >= q.u0 - pad && u <= q.u1 + pad && v >= q.v0 - pad && v <= q.v1 + pad;
const unitOf = (id: string) => RES_UNITS.find((u) => u.id === id) as ResUnit;
const isDark = () => skyAt(st().time.minute).night > 0.35;

interface Aware {
  res: Resident;
  level: number;
  state: 'schlaeft' | 'wach' | 'aufgewacht' | 'nachsehen' | 'alarmiert';
  see: number;
  timer: number;
  target: { room: ResRoomDef; u: number; v: number } | null;
}

export function buildHomeBreakIn(ctx: WorldContext, player: PlayerController, residential: ResidentialHandle, residents: ResidentsHandle): HomeBreakInHandle {
  // ---------------------------------------------------------------- HUD
  const noiseBar = el('i');
  const noisePeak = el('b');
  const stateLine = el('div', { class: 'hh-state' });
  const titleText = el('div', { class: 'hh-title' });
  const progress = el('div', { class: 'hh-progress hidden' }, el('i'));
  const hud = el('div', { class: 'home-hud hidden' }, titleText, el('div', { class: 'hh-row' }, el('em', {}, 'Lautstärke'), el('div', { class: 'hh-noise' }, noiseBar, noisePeak)), el('div', { class: 'hh-row' }, el('em', {}, 'Lage'), stateLine), progress, el('div', { class: 'hh-help' }, 'E durchsuchen/einpacken · C ducken · Shift = laut · Tür bzw. Fenster = raus'));
  const lpPins = el('div', { class: 'lp-pins' });
  const lpZone = el('div', { class: 'lp-zone' });
  const lpMark = el('div', { class: 'lp-mark' });
  const lpTitle = el('div', { class: 'lp-title' });
  const lpTime = el('span');
  const lock = el('div', { class: 'lockpick hidden' }, lpTitle, lpPins, el('div', { class: 'lp-track' }, lpZone, lpMark), el('div', { class: 'lp-help' }, el('span', {}, 'Linksklick/Leertaste im grünen Bereich'), el('span', {}, 'Q bricht ab · '), lpTime));
  const uiRoot = document.querySelector('.ui-root') ?? document.body;
  uiRoot.append(hud, lock);

  // ---------------------------------------------------------------- Laufzeitzustand
  let noiseNow = 0;
  let noiseMax = 0;
  let crouch = false;
  const aware = new Map<string, Aware>();
  let colliders: Collider[] = [];
  let colliderFloor = -1;
  let houseStatic: Collider[] = [];
  let activeHouse: ResHouse | null = null;
  let walked = 0;
  /** war die Spielfigur schon im Haus? (erst dann zählt Hinausgehen als Verlassen) */
  let wasInside = false;
  let lastPos = { x: 0, z: 0 };
  let bumpCool = 0;
  let searching: { item: FurnItem; t: number; total: number; device: boolean; noiseT: number; x: number; z: number } | null = null;
  let lastArrests = st().homes.stats.arrests;
  let dropCount = st().playerInv.dropped.length;
  const runInteract: string[] = [];
  const runObjects: Object3D[] = [];
  let planUnit: string | null = null;
  let minigame: {
    unit: string;
    entry: HomeEntry;
    pins: number;
    set: number;
    misses: number;
    t: number;
    limit: number;
    pos: number;
    dir: number;
    speed: number;
    zone: number;
    width: number;
    house: ResHouse;
    at: { x: number; z: number };
  } | null = null;

  const mods = () => ({ quietShoes: isWorn('leise-schuhe'), crouched: crouch });

  // ---------------------------------------------------------------- Geräusche
  function emit(kind: NoiseKind, at?: { x: number; y: number; z: number }): void {
    const level = emittedLevel(kind, mods());
    noiseNow = Math.max(noiseNow, level);
    noiseMax = Math.max(noiseMax, level);
    const run = st().homes.run;
    if (!run) return;
    const h = RES_HOUSE_BY_ID.get(run.house)!;
    const p = at ?? { x: player.position.x, y: player.position.y, z: player.position.z };
    const lp = L(h, p.x, p.z);
    const srcFloor = floorOf(h, p.y);
    const srcRoom = h.rooms.find((r) => r.floor === srcFloor && inBox(r.box, lp.u, lp.v, 0.05)) ?? null;
    for (const a of aware.values()) {
      const w = residents.where(a.res.id);
      const spot = w ? { room: w.room, u: w.u, v: w.v, floor: w.floor } : (() => {
        const s = personStateAt(a.res, absNow()).spot;
        return s ? { room: s.room, u: s.u, v: s.v, floor: s.floor } : null;
      })();
      if (!spot) continue;
      const dist = Math.hypot(spot.u - lp.u, spot.v - lp.v) + Math.abs(spot.floor - srcFloor) * 2.5;
      const sameRoom = srcRoom && spot.room === srcRoom.id;
      const walls = sameRoom ? 0 : spot.floor === srcFloor ? 1 : 0;
      const heard = perceived(level, NOISE[kind].radius, dist, walls, Math.abs(spot.floor - srcFloor));
      if (heard <= 0) continue;
      a.level += heard;
      if (srcRoom) a.target = { room: srcRoom, u: lp.u, v: lp.v };
    }
  }

  // ---------------------------------------------------------------- Haus begehbar (Kollision je Geschoss, Boden)
  function floorOf(h: ResHouse, y: number): number {
    let f = 0;
    for (let k = 0; k < h.floors; k++) if (floorY(h, k) <= y + 0.6) f = k;
    return f;
  }

  function groundIn(h: ResHouse) {
    return (x: number, z: number, y: number): number => {
      const p = L(h, x, z);
      const B = h.body;
      if (!inBox(B, p.u, p.v, 0.02)) {
        // Stufe vor Haus- und Terrassentür
        if (Math.abs(p.u - h.doorU) < 0.9 && p.v > B.v0 - 1.15 && p.v < B.v0) return h.plinth;
        if (Math.abs(p.u - h.backDoorU) < 1.1 && p.v < B.v1 + 1.15 && p.v > B.v1) return h.plinth;
        return 0;
      }
      for (const s of h.stairs) {
        if (!inBox(s.box, p.u, p.v)) continue;
        const t = Math.max(0, Math.min(1, (p.v - s.box.v0) / (s.box.v1 - s.box.v0)));
        const ramp = floorY(h, s.floor) + t * h.floorH;
        if (y < floorY(h, s.floor + 1) + 0.5) return ramp;
      }
      return floorY(h, floorOf(h, y));
    };
  }

  function buildColliders(h: ResHouse, floor: number): void {
    for (const c of colliders) ctx.collision.remove(c);
    colliders = [];
    colliderFloor = floor;
    const add = (q: Box2, tag: string) => {
      const r = worldRect(h, q);
      colliders.push(ctx.collision.add(r.minX, r.maxX, r.minZ, r.maxZ, tag));
    };
    const B = h.body;
    const T = 0.3;
    const run = st().homes.run;
    // Außenwände (Erdgeschoss: Haus- und Terrassentür offen)
    const doorGaps = (side: 'v0' | 'v1'): [number, number][] => (floor !== 0 ? [] : side === 'v0' ? [[h.doorU - 0.6, h.doorU + 0.6]] : [[h.backDoorU - 0.65, h.backDoorU + 0.65]]);
    const wallU = (v0: number, v1: number, gaps: [number, number][]) => {
      let cur = B.u0;
      for (const [a, b] of gaps.sort((p, q) => p[0] - q[0])) {
        if (a > cur) add({ u0: cur, u1: a, v0, v1 }, 'res-wall');
        cur = Math.max(cur, b);
      }
      if (B.u1 > cur) add({ u0: cur, u1: B.u1, v0, v1 }, 'res-wall');
    };
    wallU(B.v0, B.v0 + T, doorGaps('v0'));
    wallU(B.v1 - T, B.v1, doorGaps('v1'));
    add({ u0: B.u0, u1: B.u0 + T, v0: B.v0, v1: B.v1 }, 'res-wall');
    add({ u0: B.u1 - T, u1: B.u1, v0: B.v0, v1: B.v1 }, 'res-wall');
    // Innenwände mit Türöffnungen (im Mehrfamilienhaus nur die Wohnungstür der Einbruchswohnung offen)
    const rooms = h.rooms.filter((r) => r.floor === floor);
    const doors = h.innerDoors.filter((d) => {
      if (d.floor !== floor) return false;
      if (h.type !== 'mfh') return true;
      const a = rooms.find((r) => r.id === d.a)!;
      const b = rooms.find((r) => r.id === d.b)!;
      if (a.kind === 'treppe' || b.kind === 'treppe') return (a.unit ?? b.unit) === run?.unit;
      return true;
    });
    const seen = new Set<string>();
    for (const r of rooms) {
      for (const e of [
        { along: 'u' as const, at: r.box.v0, a: r.box.u0, b: r.box.u1 },
        { along: 'u' as const, at: r.box.v1, a: r.box.u0, b: r.box.u1 },
        { along: 'v' as const, at: r.box.u0, a: r.box.v0, b: r.box.v1 },
        { along: 'v' as const, at: r.box.u1, a: r.box.v0, b: r.box.v1 },
      ]) {
        const outer = e.along === 'u' ? Math.abs(e.at - B.v0) < 0.03 || Math.abs(e.at - B.v1) < 0.03 : Math.abs(e.at - B.u0) < 0.03 || Math.abs(e.at - B.u1) < 0.03;
        if (outer) continue;
        const key = `${e.along}:${e.at.toFixed(2)}:${e.a.toFixed(2)}:${e.b.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const gaps = doors.filter((d) => d.along === e.along && Math.abs(d.at - e.at) < 0.03 && d.c > e.a && d.c < e.b).map((d) => [d.c - d.w / 2, d.c + d.w / 2] as [number, number]);
        let cur = e.a;
        for (const [g0, g1] of gaps.sort((p, q) => p[0] - q[0])) {
          if (g0 > cur) add(e.along === 'u' ? { u0: cur, u1: g0, v0: e.at - 0.07, v1: e.at + 0.07 } : { u0: e.at - 0.07, u1: e.at + 0.07, v0: cur, v1: g0 }, 'res-wall');
          cur = Math.max(cur, g1);
        }
        if (e.b > cur) add(e.along === 'u' ? { u0: cur, u1: e.b, v0: e.at - 0.07, v1: e.at + 0.07 } : { u0: e.at - 0.07, u1: e.at + 0.07, v0: cur, v1: e.b }, 'res-wall');
      }
    }
    // Möbel
    const roomIds = new Set(rooms.map((r) => r.id));
    for (const it of interiorOf(h.id).items) if (roomIds.has(it.room) && !it.flat && !isTaken(it.id)) add(footprint(it), 'res-furniture');
    // Treppe: Geländer an den Längsseiten; oben das Treppenloch (nur am oberen Ende offen)
    for (const s of h.stairs) {
      if (s.floor === floor) {
        add({ u0: s.box.u0 - 0.05, u1: s.box.u0, v0: s.box.v0 + 0.3, v1: s.box.v1 }, 'res-stair');
        add({ u0: s.box.u1, u1: s.box.u1 + 0.05, v0: s.box.v0 + 0.3, v1: s.box.v1 }, 'res-stair');
      }
      if (s.floor + 1 === floor) {
        add({ u0: s.box.u0 - 0.05, u1: s.box.u0, v0: s.box.v0, v1: s.box.v1 - 0.2 }, 'res-stair');
        add({ u0: s.box.u1, u1: s.box.u1 + 0.05, v0: s.box.v0, v1: s.box.v1 - 0.2 }, 'res-stair');
        add({ u0: s.box.u0, u1: s.box.u1, v0: s.box.v0 - 0.05, v1: s.box.v0 }, 'res-stair');
      }
    }
  }

  function enterHouse(h: ResHouse): void {
    activeHouse = h;
    residential.ensureInterior(h.id);
    // Hausblock-Kollision der Stadt abschalten (durch Wände/Türen/Möbel ersetzt)
    const cx = (h.rect.minX + h.rect.maxX) / 2;
    const cz = (h.rect.minZ + h.rect.maxZ) / 2;
    houseStatic = ctx.collision.findStatic(cx, cz, 2, (c) => c.tag === 'house' && Math.abs(c.minX - h.rect.minX) < 0.05 && Math.abs(c.minZ - h.rect.minZ) < 0.05);
    for (const c of houseStatic) c.enabled = false;
    player.groundAt = groundIn(h);
    buildColliders(h, floorOf(h, player.position.y));
  }

  function exitHouse(): void {
    for (const c of colliders) ctx.collision.remove(c);
    colliders = [];
    colliderFloor = -1;
    for (const c of houseStatic) c.enabled = true;
    houseStatic = [];
    player.groundAt = null;
    player.speedMultiplier = 1;
    player.eyeOffset = 0;
    crouch = false;
    for (const id of runInteract) ctx.interaction.unregister(id);
    runInteract.length = 0;
    for (const o of runObjects) o.removeFromParent();
    runObjects.length = 0;
    if (activeHouse) for (const u of activeHouse.units) for (const k of ['wohnen', 'schlafen', 'kueche', 'bad', 'buero', 'flur', 'abstell']) residential.setRoomLight(u.id, k, null);
    residents.focus(null);
    aware.clear();
    searching = null;
    activeHouse = null;
    hud.classList.add('hidden');
  }

  // ---------------------------------------------------------------- Durchsuchen / Einpacken
  const DEVICE = new Set(['laptop', 'pc', 'tv', 'konsole']);
  function setupRunObjects(h: ResHouse, unit: string): void {
    for (const it of interiorOf(h.id).items) {
      if (it.unit !== unit || !it.search) continue;
      const room = h.rooms.find((r) => r.id === it.room)!;
      const f = footprint(it);
      const r = worldRect(h, f);
      const hit = new Mesh(BOX, HIT);
      const y0 = room.y0 + it.y;
      hit.position.set((r.minX + r.maxX) / 2, y0 + Math.max(0.25, it.h) / 2, (r.minZ + r.maxZ) / 2);
      hit.scale.set(Math.max(0.3, r.maxX - r.minX + 0.08), Math.max(0.3, it.h + 0.06), Math.max(0.3, r.maxZ - r.minZ + 0.08));
      hit.userData.noBatch = true;
      ctx.scene.add(hit);
      hit.updateMatrixWorld();
      runObjects.push(hit);
      const id = `home-item:${it.id}`;
      const device = DEVICE.has(it.search);
      ctx.interaction.register({
        id,
        object: hit,
        range: 2.3,
        name: SEARCH_LABEL[it.search],
        prompt: () => (device ? 'Einpacken' : isEmptied(it.id) ? 'Schon durchsucht' : 'Durchsuchen'),
        enabled: () => !!st().homes.run && !(device ? isTaken(it.id) : false),
        whileHolding: () => 'blocked',
        onInteract: () => {
          if (searching || (!device && isEmptied(it.id))) return;
          const total = device ? (it.search === 'tv' ? 4 : it.search === 'pc' ? 3 : 1.8) : it.search === 'kleiderschrank' ? 5 : it.search === 'schreibtisch' ? 4 : it.search === 'nachttisch' ? 2.5 : 3.2;
          searching = { item: it, t: 0, total, device, noiseT: 0.4, x: player.position.x, z: player.position.z };
        },
      });
      runInteract.push(id);
    }
  }

  // ---------------------------------------------------------------- Einbruch beginnen / beenden
  function beginRun(h: ResHouse, unit: string, entry: HomeEntry): void {
    enterHouse(h);
    residents.focus(unit);
    aware.clear();
    const abs = absNow();
    for (const r of residentsOf(unit)) {
      const s = personStateAt(r, abs);
      if (!s.spot) continue;
      aware.set(r.id, { res: r, level: 0, state: s.activity === 'schlaeft' ? 'schlaeft' : 'wach', see: 0, timer: 0, target: null });
    }
    setupRunObjects(h, unit);
    noiseMax = 0;
    walked = 0;
    wasInside = entry === 'fenster';
    lastPos = { x: player.position.x, z: player.position.z };
    if (entry === 'fenster') {
      // durchs Fenster einsteigen: im Raum hinter dem nächsten Erdgeschossfenster der Wohnung landen
      const w = h.windows.filter((x) => x.unit === unit && x.floor === 0).sort((a, b) => Math.hypot(a.x - player.position.x, a.z - player.position.z) - Math.hypot(b.x - player.position.x, b.z - player.position.z))[0];
      if (w) bus.emit('player:teleport', { x: w.x - w.nx * 0.9, z: w.z - w.nz * 0.9, yaw: Math.atan2(w.nx, w.nz) });
      player.position.y = floorY(h, 0);
      // Fenster von innen: hinaus
      const hit = new Mesh(BOX, HIT);
      hit.position.set(w.x - w.nx * 0.2, w.y, w.z - w.nz * 0.2);
      hit.scale.set(Math.abs(w.nz) * w.w + 0.3, w.h, Math.abs(w.nx) * w.w + 0.3);
      ctx.scene.add(hit);
      hit.updateMatrixWorld();
      runObjects.push(hit);
      ctx.interaction.register({
        id: 'home-window-out',
        object: hit,
        range: 2,
        name: 'Fenster',
        prompt: 'Durch das Fenster hinaus',
        onInteract: () => {
          emit('fenster');
          bus.emit('player:teleport', { x: w.x + w.nx * 1.2, z: w.z + w.nz * 1.2, yaw: Math.atan2(-w.nx, -w.nz) });
          player.position.y = 0;
          leave();
        },
      });
      runInteract.push('home-window-out');
    }
    hud.classList.remove('hidden');
  }

  function leave(): void {
    if (!st().homes.run) return;
    homeLeave();
    exitHouse();
  }

  // ---------------------------------------------------------------- Planungsfenster
  function observation(h: ResHouse, unit: ResUnit): string {
    const abs = absNow();
    const dark = isDark();
    const lit = h.rooms.filter((r) => r.unit === unit.id && roomLit(unit, r.kind, abs, dark));
    if (!lit.length) return 'Alle Fenster der Wohnung sind dunkel.';
    const tv = tvOn(unit, abs);
    return `Licht: ${[...new Set(lit.map((r) => r.label))].join(', ')}${tv ? ' – der Fernseher flackert' : ''}.`;
  }

  function openPlan(h: ResHouse, where: 'vorn' | 'hinten' | 'fenster', windowUnit?: string): void {
    const s = st();
    const units = h.units;
    const unit = windowUnit ? unitOf(windowUnit) : units.find((u) => u.id === planUnit) ?? units[0];
    planUnit = unit.id;
    const blocked = homeBlocked(s, unit.id);
    const opts = homeEntryOptions(unit.id, s);
    const here = (o: EntryOption) => (where === 'fenster' ? o.id === 'fenster' : where === 'vorn' ? o.id === 'haustuer' || o.id === 'schluessel' : o.id === 'hintertuer');
    const rows: InfoRow[] = opts.map((o) => ({
      label: `${o.label} · ${o.where}`,
      value: o.reason ?? (o.id === 'schluessel' ? 'Hinweis vom Datenträger – leise, ohne Werkzeug' : `Chance ≈ ${Math.round(o.chance * 100)} % · Lärm ${o.noise >= 0.45 ? 'hoch' : o.noise >= 0.3 ? 'mittel' : 'gering'} · ${INV_ITEMS[o.tool].name}`),
      status: o.available ? (here(o) ? 'ok' : 'muted') : 'warn',
    }));
    const free = Math.max(0, carryCapacity(s.playerInv) - totalWeight(s.playerInv));
    const gear: InfoRow[] = [
      { label: 'Handschuhe', value: isWorn('handschuhe', s.playerInv) ? 'angezogen – keine Fingerabdrücke' : 'nicht angezogen – du hinterlässt Spuren', status: isWorn('handschuhe', s.playerInv) ? 'ok' : 'warn' },
      { label: 'Leise Sneaker', value: isWorn('leise-schuhe', s.playerInv) ? 'angezogen – leise Schritte' : 'nicht angezogen', status: isWorn('leise-schuhe', s.playerInv) ? 'ok' : 'muted' },
      { label: 'Lampe', value: s.playerInv.items.some((e) => e.def === 'taschenlampe' || e.def === 'kopflampe') ? 'dabei (fällt auf, wenn jemand wach ist)' : 'keine – drinnen ist es dunkel', status: 'muted' },
      { label: 'Platz in Tasche/Taschen', value: `${free.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg frei`, status: free < 3 ? 'warn' : 'ok' },
    ];
    const notes = s.homes.notes.filter((n) => n.house === h.id).slice(0, 4).map((n) => `Tag ${n.day}, ${formatClock(n.minute)}: ${n.text}`);
    const prof = profileOf(unit);
    const sections: InfoSection[] = [
      { heading: 'Bewohner', rows: [{ label: unit.label, value: `${unit.name} · ${residentsOf(unit.id).length} Person(en)${prof.kind === 'familie' ? ', mit Kindern' : ''}`, status: 'muted' }] },
      { heading: 'Beobachtung', text: observation(h, unit) },
      { heading: 'Ausrüstung', rows: gear },
      { heading: 'Zugänge', rows },
    ];
    if (notes.length) sections.splice(2, 0, { heading: 'Notizbuch', list: notes });
    if (blocked) sections.unshift({ heading: 'Nicht möglich', text: blocked });
    const actions: InfoAction[] = [];
    if (units.length > 1 && !windowUnit)
      for (const u of units)
        if (u.id !== unit.id)
          actions.push({
            label: `${u.label} (${u.name})`,
            onClick: () => {
              planUnit = u.id;
              setTimeout(() => openPlan(h, where), 0);
              return true;
            },
          });
    actions.push({ label: 'Beobachtung notieren', onClick: () => {
      homeNote(unit.id, `${unit.label}: ${observation(h, unit)}`);
      setTimeout(() => openPlan(h, where, windowUnit), 0);
      return true;
    } });
    if (!blocked)
      for (const o of opts.filter((x) => here(x) && x.available))
        actions.push({
          label: o.id === 'fenster' ? 'Fenster aufhebeln' : o.id === 'schluessel' ? 'Mit Ersatzschlüssel öffnen' : 'Schloss knacken',
          primary: true,
          onClick: () => {
            if (o.id === 'schluessel') {
              const res = homeBreakIn(unit.id, 'schluessel', 1);
              notify(res.text, res.ok ? 'success' : 'warning', 'Einbruch');
              if (res.ok) beginRun(h, unit.id, 'schluessel');
            } else startPick(h, unit.id, o);
            return true;
          },
        });
    openInfo({ title: `${h.street} ${h.number}`, subtitle: `Einbruch planen · ${unit.label}`, tag: 'Nachts', sections, actions });
  }

  // ---------------------------------------------------------------- Schloss-Minispiel
  function startPick(h: ResHouse, unit: string, o: EntryOption): void {
    const pins = o.id === 'fenster' ? 3 : o.id === 'haustuer' ? (h.type === 'mfh' ? 6 : 5) : 4;
    minigame = { unit, entry: o.id, pins, set: 0, misses: 0, t: 0, limit: 14 + pins * 2, pos: 0, dir: 1, speed: 0.75 + pins * 0.07, zone: 0.3 + Math.random() * 0.5, width: 0.2, house: h, at: { x: player.position.x, z: player.position.z } };
    player.frozen = true;
    lpTitle.replaceChildren(el('span', {}, o.id === 'fenster' ? 'Fensterflügel aufhebeln' : 'Schloss knacken'), lpTime);
    lock.classList.remove('hidden');
    renderPins();
  }
  function renderPins(): void {
    if (!minigame) return;
    lpPins.replaceChildren(...Array.from({ length: minigame.pins }, (_, i) => el('div', { class: `lp-pin ${i < minigame!.set ? 'set' : i === minigame!.set ? 'cur' : ''}` })));
    lpZone.style.left = `${(minigame.zone - minigame.width / 2) * 100}%`;
    lpZone.style.width = `${minigame.width * 100}%`;
  }
  function pickPress(): void {
    const m = minigame;
    if (!m) return;
    if (Math.abs(m.pos - m.zone) <= m.width / 2) {
      m.set++;
      sound('click', 0.5);
      if (m.set >= m.pins) return endPick(true);
      m.zone = 0.15 + Math.random() * 0.7;
      m.width = Math.max(0.1, m.width - 0.015);
      m.speed += 0.08;
    } else {
      m.misses++;
      m.set = Math.max(0, m.set - 1);
      emit(m.entry === 'fenster' ? 'fenster' : 'schloss', { x: player.position.x, y: player.position.y, z: player.position.z });
      sound('drawer', 0.25);
    }
    renderPins();
  }
  function endPick(done: boolean, forced?: number): void {
    const m = minigame;
    if (!m) return;
    minigame = null;
    lock.classList.add('hidden');
    player.frozen = false;
    if (!done && forced === undefined) {
      notify('Abgebrochen.', 'info', 'Einbruch');
      return;
    }
    const q = forced ?? Math.max(0, (m.set / m.pins) * (1 - Math.min(0.5, m.misses * 0.08)));
    const res = homeBreakIn(m.unit, m.entry, q);
    if (res.noise) emitOutside(res.noise, m.house, m.unit);
    notify(res.text, res.ok ? 'success' : 'warning', 'Einbruch');
    if (res.ok) beginRun(m.house, m.unit, m.entry);
  }
  /** Lärm vor dem Einbruch (an der Tür) – die Bewohner der Wohnung hören ihn gedämpft */
  function emitOutside(kind: NoiseKind, h: ResHouse, unit: string): void {
    const level = emittedLevel(kind, mods());
    noiseNow = Math.max(noiseNow, level);
    const abs = absNow();
    for (const r of residentsOf(unit)) {
      const s = personStateAt(r, abs);
      if (!s.spot) continue;
      const lp = L(h, player.position.x, player.position.z);
      const heard = perceived(level, NOISE[kind].radius, Math.hypot(s.spot.u - lp.u, s.spot.v - lp.v) + s.spot.floor * 2.5, 1, s.spot.floor);
      if (heard > wakeThreshold(profileOf(unitOf(unit)).alert, s.activity === 'schlaeft') * 0.8) {
        notify(`Drinnen bewegt sich etwas – ${r.first} ${r.last} ist aufgewacht. Lieber warten oder verschwinden.`, 'warning', 'Einbruch');
        residential.setRoomLight(unit, s.spot ? (h.rooms.find((x) => x.id === s.spot!.room)?.kind ?? 'flur') : 'flur', true);
        setTimeout(() => residential.setRoomLight(unit, h.rooms.find((x) => x.id === s.spot!.room)?.kind ?? 'flur', null), 25000);
        break;
      }
    }
  }
  window.addEventListener('mousedown', (e) => {
    if (minigame && e.button === 0) pickPress();
  });
  window.addEventListener('keydown', (e) => {
    if (!minigame || e.repeat) return;
    if (e.code === 'Space') {
      e.preventDefault();
      pickPress();
    } else if (e.code === 'KeyQ') endPick(false);
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyC' || e.repeat || !st().homes.run || st().mode !== 'playing') return;
    crouch = !crouch;
    player.eyeOffset = crouch ? -0.65 : 0;
    player.speedMultiplier = crouch ? 0.5 : 1;
  });

  // ---------------------------------------------------------------- Zugänge in der Welt (nachts, mit Keller)
  const canPlan = () => isNight(st().time.minute) && !restrictionReason(st()) && !st().homes.run && !st().night.run;
  residential.setPlateGate(() => !canPlan());
  for (const h of RES_HOUSES) {
    for (const [where, u, v, nv] of [['vorn', h.doorU, h.body.v0 - 0.2, -1], ['hinten', h.backDoorU, h.body.v1 + 0.2, 1]] as const) {
      const p = W(h, u, v);
      const hit = new Mesh(BOX, HIT);
      hit.position.set(p.x, h.plinth + 1.15, p.z);
      hit.rotation.y = h.frame.rotY;
      hit.scale.set(2.2, 2.3, 0.4);
      hit.userData.noBatch = true;
      ctx.scene.add(hit);
      hit.updateMatrixWorld();
      void nv;
      ctx.interaction.register({
        id: `home-plan:${h.id}:${where}`,
        object: hit,
        range: 2.4,
        name: `${h.street} ${h.number}`,
        prompt: where === 'vorn' ? 'Einbruch planen' : h.type === 'mfh' ? 'Hoftür untersuchen' : 'Terrassentür untersuchen',
        enabled: canPlan,
        whileHolding: () => 'blocked',
        onInteract: () => openPlan(h, where),
      });
    }
    // gekippte Fenster im Erdgeschoss
    for (const w of h.windows) {
      if (w.floor !== 0 || !w.unit) continue;
      const hit = new Mesh(BOX, HIT);
      hit.position.set(w.x + w.nx * 0.15, w.y, w.z + w.nz * 0.15);
      hit.scale.set(Math.abs(w.nz) * w.w + 0.3, w.h + 0.2, Math.abs(w.nx) * w.w + 0.3);
      hit.userData.noBatch = true;
      ctx.scene.add(hit);
      hit.updateMatrixWorld();
      const unit = w.unit;
      ctx.interaction.register({
        id: `home-window:${w.id}`,
        object: hit,
        range: 2.2,
        name: 'Gekipptes Fenster',
        prompt: 'Fenster untersuchen',
        enabled: () => canPlan() && windowTilted(unit, st().time.day, st().time.minute) && w.room !== 'bad',
        whileHolding: () => 'blocked',
        onInteract: () => openPlan(h, 'fenster', unit),
      });
    }
  }

  // ---------------------------------------------------------------- Bewohner reagieren
  function updateAware(dt: number, h: ResHouse): void {
    const run = st().homes.run;
    if (!run) return;
    const lamp = !!st().playerInv.lightOn;
    const pfloor = floorOf(h, player.position.y);
    const lp = L(h, player.position.x, player.position.z);
    const proom = h.rooms.find((r) => r.floor === pfloor && inBox(r.box, lp.u, lp.v, 0.05));
    const unit = unitOf(run.unit);
    const abs = absNow();
    const dark = isDark();
    const roomIsLit = !!proom && proom.unit === run.unit && roomLit(unit, proom.kind, abs, dark);
    for (const a of aware.values()) {
      a.level = Math.max(0, a.level - AWARE_DECAY * dt);
      const alert = profileOf(unit).alert;
      const w = residents.where(a.res.id);
      if (a.state === 'schlaeft' && a.level > wakeThreshold(alert, true)) {
        a.state = 'aufgewacht';
        a.timer = 3 + Math.random() * 3;
        const s = personStateAt(a.res, abs).spot;
        const room = s ? h.rooms.find((r) => r.id === s.room) : undefined;
        if (room) residential.setRoomLight(run.unit, room.kind, true);
        notify(`Im Haus geht ein Licht an – ${a.res.first} ist aufgewacht.`, 'warning', 'Einbruch');
      } else if (a.state === 'wach' && a.level > wakeThreshold(alert, false) && a.target) {
        a.state = 'nachsehen';
        a.timer = 25;
      }
      if (a.state === 'aufgewacht') {
        a.timer -= dt;
        if (a.timer <= 0) {
          if (a.target) {
            a.state = 'nachsehen';
            a.timer = 25;
          } else {
            a.state = 'schlaeft';
            a.level *= 0.4;
          }
        }
      }
      if (a.state === 'nachsehen' && a.target) {
        const t = a.target;
        const spot: Spot = { ...standSpot(h, t.room, ((a.res.seed % 97) + 1) / 100, 'umschauen'), key: `look:${t.room.id}:${Math.round(t.u)}:${Math.round(t.v)}` };
        residents.setOverride(a.res.id, spot, 'sieht nach');
        residential.setRoomLight(run.unit, t.room.kind, true);
        a.timer -= dt;
        if (a.timer <= 0) {
          a.state = personStateAt(a.res, abs).activity === 'schlaeft' ? 'schlaeft' : 'wach';
          a.level = 0;
          a.target = null;
          residents.setOverride(a.res.id, null);
        }
      }
      // Sehen: wach, gleiches Geschoss, nah genug (im selben Raum oder sehr nah)
      if (w && a.state !== 'schlaeft' && a.state !== 'aufgewacht' && !run.detected) {
        const dist = Math.hypot(w.u - lp.u, w.v - lp.v);
        const same = w.floor === pfloor && (!!proom && w.room === proom.id);
        const range = sightRange(lamp, crouch, roomIsLit || a.state === 'nachsehen');
        if (w.floor === pfloor && dist < range && (same || dist < 2.2)) a.see += dt * (same ? 1.2 : 0.7);
        else a.see = Math.max(0, a.see - dt);
        if (a.see > 0.9) {
          homeDetected(`${a.res.first} ${a.res.last}`);
          a.state = 'alarmiert';
          const s = personStateAt(a.res, abs).spot;
          if (s) residents.setOverride(a.res.id, { ...s, pose: 'stehen', action: 'telefonieren', key: `${s.key}:alarm` }, 'ruft die Polizei');
        }
      }
    }
  }

  // ---------------------------------------------------------------- Bild für Bild
  ctx.updaters.push((dt) => {
    const s = st();
    // Festnahme durch das System (Polizei) → raus aus dem Haus, zur Firma
    if (s.homes.stats.arrests !== lastArrests) {
      lastArrests = s.homes.stats.arrests;
      exitHouse();
      bus.emit('player:teleport', { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw });
    }
    noiseNow = Math.max(0, noiseNow - dt * 0.6);
    // Minispiel
    if (minigame) {
      const m = minigame;
      m.t += dt;
      m.pos += m.dir * m.speed * dt;
      if (m.pos > 1) {
        m.pos = 2 - m.pos;
        m.dir = -1;
      } else if (m.pos < 0) {
        m.pos = -m.pos;
        m.dir = 1;
      }
      lpMark.style.left = `${m.pos * 100}%`;
      lpTime.textContent = `${Math.max(0, Math.ceil(m.limit - m.t))} s`;
      if (m.t >= m.limit) endPick(true);
      else if (s.mode !== 'playing' || Math.hypot(player.position.x - m.at.x, player.position.z - m.at.z) > 2) endPick(false);
    }
    const run = s.homes.run;
    if (!run) {
      if (activeHouse) exitHouse();
      return;
    }
    const h = RES_HOUSE_BY_ID.get(run.house)!;
    if (activeHouse !== h) {
      wasInside = true;
      // z. B. nach dem Laden eines Spielstands während eines Einbruchs
      enterHouse(h);
      residents.focus(run.unit);
      setupRunObjects(h, run.unit);
      hud.classList.remove('hidden');
    }
    // Geschoss gewechselt → Kollision neu
    const f = floorOf(h, player.position.y);
    if (f !== colliderFloor) buildColliders(h, f);
    // Schritte und Rennen
    const dx = player.position.x - lastPos.x;
    const dz = player.position.z - lastPos.z;
    const moved = Math.hypot(dx, dz);
    lastPos = { x: player.position.x, z: player.position.z };
    const speed = dt > 0 ? moved / dt : 0;
    walked += moved;
    if (walked > 0.75) {
      walked = 0;
      emit(speed > 3 ? 'rennen' : 'schritt');
    }
    // Umstoßen: beim Rennen gegen Möbel
    bumpCool -= dt;
    if (speed > 3 && bumpCool <= 0) {
      const near = colliders.some((c) => c.tag === 'res-furniture' && player.position.x > c.minX - 0.45 && player.position.x < c.maxX + 0.45 && player.position.z > c.minZ - 0.45 && player.position.z < c.maxZ + 0.45);
      if (near && Math.random() < 0.5) {
        emit('umstossen');
        sound('drop', 0.6);
        notify('Du hast etwas umgestoßen!', 'warning', 'Einbruch');
        bumpCool = 3;
      }
    }
    // Fallen gelassen (Inventar: ablegen)
    if (s.playerInv.dropped.length > dropCount) emit('fallenlassen');
    dropCount = s.playerInv.dropped.length;
    // Durchsuchen
    if (searching) {
      const sr = searching;
      sr.t += dt;
      sr.noiseT -= dt;
      if (sr.noiseT <= 0) {
        sr.noiseT = 1.1;
        emit(sr.device ? 'geraet' : sr.item.search === 'kleiderschrank' || sr.item.search === 'regal' ? 'schrank' : 'schublade');
        sound(sr.device ? 'pickup' : 'drawer', 0.25);
      }
      progress.classList.remove('hidden');
      (progress.firstChild as HTMLElement).style.width = `${Math.min(100, (sr.t / sr.total) * 100)}%`;
      if (Math.hypot(player.position.x - sr.x, player.position.z - sr.z) > 1.3 || s.mode !== 'playing') {
        searching = null;
        progress.classList.add('hidden');
      } else if (sr.t >= sr.total) {
        searching = null;
        progress.classList.add('hidden');
        const res = sr.device ? homeTakeDevice(sr.item.id) : homeSearch(sr.item.id);
        if (res.noise) emit(res.noise);
        notify(res.text, res.ok ? (res.found?.length ? 'success' : 'info') : 'warning', SEARCH_LABEL[sr.item.search!]);
        if (res.ok && sr.device) {
          residential.rebuildInterior(h.id);
          buildColliders(h, f);
        }
      }
    } else progress.classList.add('hidden');
    updateAware(dt, h);
    // Hinaus: außerhalb des Hauses → Einbruch endet
    const lp = L(h, player.position.x, player.position.z);
    const insideNow = inBox(h.body, lp.u, lp.v, 0.35);
    if (insideNow) wasInside = true;
    if (!insideNow && !minigame) {
      // erst nach dem Betreten zählt Hinausgehen; vor der offenen Tür weggehen bricht ab
      const door = run.entry === 'hintertuer' ? W(h, h.backDoorU, h.body.v1) : W(h, h.doorU, h.body.v0);
      if (wasInside || Math.hypot(player.position.x - door.x, player.position.z - door.z) > 8) {
        leave();
        return;
      }
    }
    // HUD
    const unit = unitOf(run.unit);
    titleText.replaceChildren(el('div', {}, `Einbruch · ${h.street} ${h.number}`), el('span', {}, `${unit.name} · ${unit.label}`));
    noiseBar.style.width = `${Math.min(100, noiseNow * 160)}%`;
    noisePeak.style.left = `${Math.min(99, noiseMax * 160)}%`;
    const states = [...aware.values()];
    const now = absNow();
    let txt = states.length ? (states.every((a) => a.state === 'schlaeft') ? 'Alle schlafen.' : 'Jemand ist wach.') : 'Niemand zu Hause.';
    let cls = 'hh-state';
    if (states.some((a) => a.state === 'aufgewacht')) {
      txt = 'Jemand ist aufgewacht …';
      cls += ' warn';
    }
    if (states.some((a) => a.state === 'nachsehen')) {
      txt = 'Jemand kommt nachsehen!';
      cls += ' warn';
    }
    if (run.detected) {
      txt = `Entdeckt! Polizei in ${Math.max(0, (run.policeAt ?? now) - now)} Min. – raus hier!`;
      cls = 'hh-state alert';
    } else if (states.some((a) => a.state === 'wach') && !states.some((a) => a.state === 'nachsehen')) {
      const awake = states.find((a) => a.state === 'wach')!;
      txt = `${awake.res.first} ${ACTIVITY_LABEL[unitStateAt(unit, now).activity]}.`;
    }
    stateLine.className = cls;
    stateLine.textContent = txt;
  });

  return {
    debug: () => ({ run: !!st().homes.run, noise: noiseNow, crouch, aware: [...aware.values()].map((a) => ({ id: a.res.id, state: a.state, level: Math.round(a.level * 100) / 100 })), colliders: colliders.length, minigame: !!minigame }),
    openPlan: (id, where) => {
      const h = RES_HOUSE_BY_ID.get(id);
      if (h) openPlan(h, where);
    },
    noise: (k) => emit(k),
    finishPick: (q) => endPick(true, q),
  };
}
