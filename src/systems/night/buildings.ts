import { gameStore } from '@/state/gameStore';
import type { BuildingDevice, BuildingState, DoorState, LootType, NightState, WindowState } from '@/types/night';
import type { Ticket } from '@/types/domain';
import { BUILDING_PROFILES, DEFAULT_PROFILE, GUARD_NAMES, LOOT_SPOT, NIGHT_LAYOUTS, type BuildingProfile } from '@/data/night';
import { SITES } from '@/data/fleet';
import { CUSTOMERS } from '@/data/customers';
import { seeded } from '@/systems/underground/model';
import { absMinute, isNight, isOpenAt, MINUTES_PER_DAY, nightOf } from './time';
import { lootValue, rollLoot } from './loot';

/**
 * BuildingStateSystem – persistente Gebäude mit eigenen Eigenschaften.
 *
 * Jedes Kundengebäude der Stadt (SITES) hat Typ, Sicherheitsstufe, IT-Ausstattung (Geräte an festen Plätzen des
 * Grundrisses), Fenster- und Türzustände, Alarmanlage, Sicherheitsdienst, Beutewert, erledigte Aufträge und das
 * Wissen des Spielers. Alles liegt im Spielstand (night.buildings) und bleibt über Neustarts erhalten.
 *
 * Die Zustände ändern sich im Tagesverlauf (tickBuilding, alle 30 Spielminuten): Fenster gehen tagsüber auf und
 * werden abends nach und nach geschlossen (manche bleiben über Nacht offen), Türen werden abgeschlossen oder
 * verriegelt, die Alarmanlage scharf geschaltet (manchmal vergessen), ein Sicherheitsdienst für die Nacht eingeteilt.
 * Zufall ist reproduzierbar (je Gebäude und Zeitpunkt) – gleich im Kern und in der Web-Version, aber nicht vorhersehbar.
 */

const st = () => gameStore.getState();

export function profileFor(id: string): BuildingProfile {
  return BUILDING_PROFILES[id] ?? DEFAULT_PROFILE[SITES[id]?.template ?? 'buero'];
}

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** reproduzierbarer Zufall je Gebäude und Anlass */
export const rngFor = (id: string, salt: number): (() => number) => seeded((hash(id) ^ Math.imul(salt + 1, 2654435761)) >>> 0);

/** Ausstattung erzeugen bzw. ergänzen: jeder Gerätetyp auf einen freien Platz passender Art */
export function stockEquipment(b: BuildingState, day: number, rnd: () => number, nextId: () => string): void {
  const layout = NIGHT_LAYOUTS[b.kind];
  const want = profileFor(b.id).equipment;
  const used = new Set(b.equipment.filter((d) => !d.taken).map((d) => d.spot));
  const present: Partial<Record<LootType, number>> = {};
  for (const d of b.equipment) if (!d.taken) present[d.lootType] = (present[d.lootType] ?? 0) + 1;
  b.equipment = b.equipment.filter((d) => !d.taken);
  for (const [type, count] of Object.entries(want) as [LootType, number][]) {
    for (let i = present[type] ?? 0; i < count; i++) {
      const kind = LOOT_SPOT[type];
      let spot = layout.spots.findIndex((s, idx) => s.kind === kind && !used.has(idx));
      // Server ohne Serverplatz bzw. volle Tische: auf den Boden ausweichen
      if (spot < 0) spot = layout.spots.findIndex((s, idx) => s.kind !== 'tisch' && !used.has(idx));
      if (spot < 0) break;
      used.add(spot);
      const dev = rollLoot(type, nextId(), b.id, day, rnd) as BuildingDevice;
      dev.spot = spot;
      dev.taken = false;
      b.equipment.push(dev);
    }
  }
}

export function createBuilding(id: string, day: number, nextId: () => string): BuildingState {
  const kind = SITES[id]?.template ?? 'buero';
  const p = profileFor(id);
  const rnd = rngFor(id, 1);
  const layout = NIGHT_LAYOUTS[kind];
  const b: BuildingState = {
    id,
    name: CUSTOMERS.find((c) => c.id === id)?.name ?? id,
    kind,
    security: p.security,
    baseSecurity: p.security,
    cameras: Math.min(layout.cameras.length, Math.max(0, p.security - 1)),
    equipment: [],
    windows: layout.windows.map(() => 'geschlossen' as WindowState),
    door: 'abgeschlossen',
    alarm: p.security >= 2 ? 'scharf' : 'aus',
    alarmCode: String(1000 + Math.floor(rnd() * 9000)),
    guard: p.guard
      ? { company: p.guard.company, name: GUARD_NAMES[Math.floor(rnd() * GUARD_NAMES.length) % GUARD_NAMES.length], shiftStart: 20 * 60, shiftEnd: 6 * 60, onDuty: false, vigilance: Math.round((0.7 + rnd() * 0.6) * 100) / 100 }
      : null,
    jobsDone: [],
    lastJobDay: 0,
    intel: { equipment: false, layout: false, cameras: false, guard: false, alarmCode: false, observed: null, notes: [] },
    breakIns: 0,
    lastBreakInDay: 0,
    alertUntil: 0,
    restockDay: 0,
  };
  stockEquipment(b, day, rnd, nextId);
  return b;
}

/** Fehlende Gebäude anlegen (neue Spielstände, neue Kunden) */
export function ensureBuildings(n: NightState, day: number): boolean {
  let added = false;
  for (const id of Object.keys(SITES)) {
    if (n.buildings[id]) continue;
    n.buildings[id] = createBuilding(id, day, () => `nl-${++n.seq}`);
    added = true;
  }
  return added;
}

/** Hat das Gebäude eine Alarmanlage? (ab Stufe 2 oder nach einem Einbruch nachgerüstet) */
export const hasAlarm = (b: BuildingState, day: number): boolean => b.baseSecurity >= 2 || b.alertUntil >= day || b.breakIns > 0;

/** Beutewert aller noch vorhandenen Geräte (€) */
export const buildingLootValue = (b: BuildingState): number => Math.round(b.equipment.filter((d) => !d.taken).reduce((a, d) => a + lootValue(d), 0));

/**
 * Zustand für eine Spielminute fortschreiben (ein Schritt, typischerweise alle 30 Minuten).
 * abs = absolute Spielminute dieses Schritts.
 */
export function tickBuilding(b: BuildingState, abs: number): void {
  const day = Math.floor(abs / MINUTES_PER_DAY) + 1;
  const minute = abs % MINUTES_PER_DAY;
  const p = profileFor(b.id);
  const rnd = rngFor(b.id, abs);
  const sec = b.security;
  const open = isOpenAt(minute, p.open, p.close);
  // Sicherheitsdienst-Einteilung um 18:00 für die kommende Nacht
  if (minute === 18 * 60) {
    const temp = b.alertUntil >= day;
    if (!b.guard && temp) {
      b.guard = { company: 'Rheinwacht Sicherheit', name: GUARD_NAMES[Math.floor(rnd() * GUARD_NAMES.length) % GUARD_NAMES.length], shiftStart: 20 * 60, shiftEnd: 6 * 60, onDuty: false, vigilance: 1.1 };
    }
    if (b.guard) {
      const chance = Math.min(1, (p.guard?.chance ?? 0) + (temp ? 0.5 : 0));
      b.guard.onDuty = rnd() < chance;
    }
  }
  if (b.guard && minute === b.guard.shiftEnd) b.guard.onDuty = false;
  if (b.guard && !p.guard && b.alertUntil < day && !b.guard.onDuty) b.guard = null; // befristeter Wachdienst endet

  if (open) {
    // Geschäftszeit: Tür offen, Alarm aus, Fenster werden geöffnet/gekippt
    b.door = 'offen';
    if (b.alarm !== 'defekt') b.alarm = 'aus';
    b.windows = b.windows.map((w) => {
      const r = rnd();
      if (w === 'verriegelt' || w === 'geschlossen') return r < 0.12 ? (rnd() < 0.5 ? 'gekippt' : 'offen') : 'geschlossen';
      if (r < 0.06) return 'geschlossen';
      if (r < 0.12) return w === 'offen' ? 'gekippt' : 'offen';
      return w;
    });
    return;
  }
  // Nach Geschäftsschluss: Das Personal geht in den zwei Stunden danach durch und schließt (nicht immer alles);
  // danach – und die ganze Nacht – ändert sich nichts mehr. Was offen blieb, bleibt bis morgens offen.
  const sinceClose = (minute - p.close + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const closingTime = sinceClose < 120;
  if (b.door === 'offen') {
    const forget = 0.05 * Math.max(0, 5 - sec);
    b.door = rnd() < forget ? 'geschlossen' : sec >= 4 ? 'verriegelt' : 'abgeschlossen';
  }
  if (closingTime) {
    b.windows = b.windows.map((w) => {
      if (w === 'offen' || w === 'gekippt') {
        const r = rnd();
        if (r < 0.25 + 0.07 * sec) return sec >= 4 && rnd() < 0.5 ? 'verriegelt' : 'geschlossen';
        if (r < 0.32 + 0.07 * sec && w === 'offen') return 'gekippt';
      }
      if (w === 'geschlossen' && sec >= 3 && rnd() < 0.08 * sec) return 'verriegelt';
      return w;
    });
  }
  if (b.alarm === 'aus' && hasAlarm(b, day)) {
    const forget = 0.03 * Math.max(0, 6 - sec);
    if (rnd() >= forget) b.alarm = 'scharf';
  }
}

/** Morgendliche Fortschreibung: Ersatzgeräte, Ende erhöhter Wachsamkeit, Alarm nach Auslösung zurücksetzen */
export function morningUpdate(b: BuildingState, day: number, nextId: () => string): void {
  if (b.restockDay && day >= b.restockDay) {
    stockEquipment(b, day, rngFor(b.id, day * 7 + 3), nextId);
    b.restockDay = 0;
  }
  if (b.alertUntil && day > b.alertUntil) b.security = b.baseSecurity;
  if (b.alarm === 'ausgeloest') b.alarm = 'scharf';
}

/** Nach einem Einbruch: Sicherheit wird erhöht, Kameras nachgerüstet, Ersatz bestellt */
export function afterBreakIn(b: BuildingState, day: number, noticed: boolean): void {
  b.breakIns += 1;
  b.lastBreakInDay = day;
  const missing = b.equipment.some((d) => d.taken);
  if (!missing && !noticed) return;
  b.security = Math.min(5, b.baseSecurity + 1 + (noticed ? 1 : 0));
  b.alertUntil = day + 7 + (noticed ? 5 : 0);
  b.cameras = Math.min(NIGHT_LAYOUTS[b.kind].cameras.length, Math.max(b.cameras, b.security - 1));
  if (missing && !b.restockDay) b.restockDay = day + 4 + (b.id.length % 4);
  // neuer Code nach einem Vorfall – altes Wissen ist wertlos
  b.alarmCode = String(1000 + Math.floor(rngFor(b.id, day * 13)() * 9000));
  b.intel.alarmCode = false;
}

/**
 * Wissen aus einem erledigten offiziellen Auftrag (Tagauftrag mit langfristiger Wirkung).
 * Vor-Ort-Aufträge zeigen Grundriss, Kameras und Ausstattung; mit etwas Glück den Alarmcode (Zettel am Monitor)
 * und den Wachplan. Werkstatt-/Fernwartungsaufträge verraten die IT-Ausstattung.
 */
export function learnFromTicket(b: BuildingState, t: Pick<Ticket, 'id' | 'kind' | 'title'>, day: number): string[] {
  if (b.jobsDone.includes(t.id)) return [];
  b.jobsDone.push(t.id);
  if (b.jobsDone.length > 40) b.jobsDone.splice(0, b.jobsDone.length - 40);
  b.lastJobDay = day;
  const learned: string[] = [];
  const rnd = rngFor(b.id + t.id, day);
  const learn = (key: 'equipment' | 'layout' | 'cameras' | 'guard' | 'alarmCode', text: string) => {
    if (b.intel[key]) return;
    b.intel[key] = true;
    learned.push(text);
  };
  learn('equipment', `IT-Ausstattung (${b.equipment.filter((d) => !d.taken).length} Geräte)`);
  if (t.kind === 'onsite') {
    learn('layout', 'Grundriss');
    if (b.cameras) learn('cameras', `${b.cameras} Kamera(s) und ihre Blickwinkel`);
    if (rnd() < 0.35) learn('alarmCode', `Alarmcode ${b.alarmCode} (Zettel am Monitor)`);
    if (b.guard && rnd() < 0.5) learn('guard', `Wachdienst ${b.guard.company}, Schicht 20–6 Uhr`);
  } else if (rnd() < 0.25 && b.guard) learn('guard', `Wachdienst ${b.guard.company}`);
  if (learned.length) {
    b.intel.notes.unshift(`Tag ${day} · Auftrag ${t.title}: ${learned.join(', ')}`);
    if (b.intel.notes.length > 12) b.intel.notes.length = 12;
  }
  return learned;
}

/** Beobachtung von außen festhalten (Gebäudeerkundung) */
export function observe(b: BuildingState, abs: number): void {
  b.intel.observed = { windows: [...b.windows], door: b.door, guardOnDuty: !!b.guard?.onDuty && isNight(abs % MINUTES_PER_DAY), at: abs };
}

export const WINDOW_LABEL: Record<WindowState, string> = { offen: 'offen', gekippt: 'gekippt', geschlossen: 'geschlossen', verriegelt: 'verriegelt' };
export const DOOR_LABEL: Record<DoorState, string> = { offen: 'offen', geschlossen: 'nur zugezogen', abgeschlossen: 'abgeschlossen', verriegelt: 'verriegelt' };

/**
 * Gebäude erkunden (tagsüber oder nachts, vor dem Gebäude): aktuelle Fenster, Tür und Wache werden notiert.
 * Tagsüber verrät ein Blick durch die Scheibe zusätzlich die Ausstattung. Rückgabe: Fehler oder null.
 */
export function scoutBuilding(id: string): string | null {
  const s = st();
  const b = s.night.buildings[id];
  if (!b) return 'Unbekanntes Gebäude.';
  if (s.night.run) return 'Nicht während eines Einbruchs.';
  const abs = absMinute(s.time);
  s.updateNight((n) => {
    const x = n.buildings[id];
    observe(x, abs);
    if (!isNight(s.time.minute) && !x.intel.equipment) {
      x.intel.equipment = true;
      x.intel.notes.unshift(`Tag ${s.time.day} · Erkundung: Ausstattung durch die Scheibe gesehen`);
    }
    if (x.guard && isNight(s.time.minute) && x.guard.onDuty && !x.intel.guard) {
      x.intel.guard = true;
      x.intel.notes.unshift(`Tag ${s.time.day} · Erkundung: Wachdienst ${x.guard.company} vor Ort`);
    }
    if (x.intel.notes.length > 12) x.intel.notes.length = 12;
  });
  return null;
}

/** Nacht, für die der Wachplan gilt (über Mitternacht) */
export const guardNight = (time: { day: number; minute: number }): number => nightOf(time.day, time.minute);
