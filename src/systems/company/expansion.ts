import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatMoney } from '@/core/format';
import {
  BASE_SEATS,
  BASE_STORAGE,
  CRATE_SPOTS,
  EXPANSIONS,
  FURNITURE,
  STORAGE_PER_RACK,
  type ExpansionDef,
  type ExpansionId,
  type FurnitureType,
} from '@/data/expansion';

/**
 * Unternehmensausbau: Räume anmieten (einmalige Umbaukosten + laufende Kosten), Einrichtung kaufen
 * (wird als Kiste in den Anbauflur geliefert und vom Spieler auf einem Stellplatz aufgestellt) und die
 * daraus folgenden Kapazitäten, die von den bestehenden Systemen abgefragt werden:
 * Arbeitsplätze (Personal), Lagerkapazität (Großhandel), Vertragskapazität (Wartungsverträge),
 * zweiter Montageplatz (PC-Montage/Reparaturen), Schulung (Weiterbildungen), Besprechung (Vergütung), Lounge (Besucher).
 */

export const expansionDef = (id: ExpansionId): ExpansionDef => EXPANSIONS.find((e) => e.id === id)!;
export const hasRoom = (s: GameState, id: ExpansionId): boolean => s.expansion.rooms.includes(id);
/** aufgestellte Einrichtung eines Typs */
export const installed = (s: GameState, type: FurnitureType): number => s.expansion.furniture.filter((f) => f.type === type && f.slot).length;
/** Stellplatz-ID, z. B. „storage:2“ */
export const slotId = (room: ExpansionId, i: number): string => `${room}:${i}`;
export const slotTaken = (s: GameState, slot: string): boolean => s.expansion.furniture.some((f) => f.slot === slot);

// ---------------------------------------------------------------- Anmieten
/** Warum ein Raum (noch) nicht angemietet werden kann – oder null */
export function leaseBlocked(s: GameState, id: ExpansionId): string | null {
  const def = expansionDef(id);
  if (hasRoom(s, id)) return 'Bereits angemietet.';
  if (def.requires && !hasRoom(s, def.requires)) return `Erst „${expansionDef(def.requires).name}“ anmieten.`;
  if (s.company.level < def.level) return `Ab Unternehmensstufe ${def.level}.`;
  if (s.company.reputation < def.reputation) return `Ab Reputation ${def.reputation}.`;
  if (s.company.money < def.setup) return `Für den Umbau fehlen ${formatMoney(def.setup - s.company.money)}.`;
  return null;
}

export function leaseRoom(id: ExpansionId): string | null {
  const s = gameStore.getState();
  const err = leaseBlocked(s, id);
  if (err) return err;
  const def = expansionDef(id);
  s.addTransaction(-def.setup, `Ausbau: ${def.name} (Umbau & Einrichtung)`, 'misc');
  s.updateExpansion((x) => void x.rooms.push(id));
  s.setFlag(`expansion-${id}`);
  sound('cash');
  notify(`${def.name} ist bezugsfertig. Laufende Kosten: ${formatMoney(def.rent + def.maintenance)} pro Monat.`, 'success', 'Unternehmensausbau');
  return null;
}

// ---------------------------------------------------------------- Einrichtung
/** freie Stellplätze eines Raums abzüglich bereits gelieferter, noch nicht aufgestellter Kisten */
export function freeSlots(s: GameState, type: FurnitureType): number {
  const def = expansionDef(FURNITURE[type].room);
  const total = def.slots?.length ?? 0;
  const used = s.expansion.furniture.filter((f) => f.type === type).length;
  return Math.max(0, total - used);
}

export function buyBlocked(s: GameState, type: FurnitureType): string | null {
  const f = FURNITURE[type];
  if (!hasRoom(s, f.room)) return `Erst „${expansionDef(f.room).name}“ anmieten.`;
  if (freeSlots(s, type) < 1) return 'Alle Stellplätze sind belegt oder reserviert.';
  if (s.expansion.furniture.filter((x) => !x.slot).length >= CRATE_SPOTS.length) return 'Im Anbauflur stehen noch zu viele Kisten – stelle zuerst etwas auf.';
  if (s.company.money < f.price) return 'Nicht genug Kapital.';
  return null;
}

/** Einrichtung kaufen: wird als Kiste in den Anbauflur geliefert. Rückgabe: Fehlermeldung oder null */
export function buyFurniture(type: FurnitureType): string | null {
  const s = gameStore.getState();
  const err = buyBlocked(s, type);
  if (err) return err;
  const f = FURNITURE[type];
  const seq = s.expansion.seq + 1;
  const id = `fur-${seq}`;
  // freier Lieferplatz (nicht von einer anderen Kiste belegt)
  const occupied = new Set(s.expansion.furniture.filter((x) => !x.slot).map((x) => x.spot));
  const spot = CRATE_SPOTS.findIndex((_, i) => !occupied.has(i));
  const [x, z] = CRATE_SPOTS[Math.max(0, spot)];
  s.addTransaction(-f.price, `Einrichtung: ${f.name}`, 'hardware');
  s.setItemLocation(id, { loc: 'world', x, y: 0, z, ry: 0 });
  s.updateExpansion((e) => {
    e.seq = seq;
    e.furniture.push({ id, type, slot: null, spot: Math.max(0, spot), day: s.time.day });
  });
  sound('store');
  notify(`${f.name} wurde in den Flur des Anbaus geliefert. Trage die Kiste zu einem freien Stellplatz (${expansionDef(f.room).name}) und stelle sie dort auf.`, 'success', 'Lieferung');
  return null;
}

/** Kiste auf einem Stellplatz aufstellen (vom Stellplatz in der Welt aufgerufen) */
export function installFurniture(furnitureId: string, slot: string): string | null {
  const s = gameStore.getState();
  const item = s.expansion.furniture.find((f) => f.id === furnitureId);
  if (!item || item.slot) return 'Diese Kiste wurde bereits aufgestellt.';
  const [room, idx] = slot.split(':') as [ExpansionId, string];
  const def = expansionDef(room);
  if (FURNITURE[item.type].room !== room || !def.slots?.[Number(idx)]) return `${FURNITURE[item.type].name} gehört in: ${expansionDef(FURNITURE[item.type].room).name}.`;
  if (slotTaken(s, slot)) return 'Dieser Stellplatz ist bereits belegt.';
  s.updateExpansion((e) => {
    const f = e.furniture.find((x) => x.id === furnitureId)!;
    f.slot = slot;
  });
  s.setItemLocation(furnitureId, { loc: 'gone' });
  sound('place');
  notify(`${FURNITURE[item.type].name} steht jetzt im Raum „${def.name}“.`, 'success', 'Aufgestellt');
  return null;
}

// ---------------------------------------------------------------- Kapazitäten (von den Systemen abgefragt)
/** Sitzplätze für Mitarbeiter: 0–3 im Hauptbüro, 4–7 an aufgestellten Arbeitsplätzen im Mitarbeiterbüro */
export function seatIds(s: GameState): number[] {
  const extra = s.expansion.furniture.filter((f) => f.type === 'desk-set' && f.slot).map((f) => BASE_SEATS + Number(f.slot!.split(':')[1]));
  return [...Array.from({ length: BASE_SEATS }, (_, i) => i), ...extra.sort((a, b) => a - b)];
}
export const extraDesks = (s: GameState): number => installed(s, 'desk-set');
export const storageCapacity = (s: GameState): number => BASE_STORAGE + installed(s, 'storage-rack') * STORAGE_PER_RACK;
export const inventoryCount = (s: GameState): number => Object.values(s.inventory).reduce((a, n) => a + Math.max(0, n), 0);
export const contractBonus = (s: GameState): number => installed(s, 'rack') * 2;
export const hasSecondBench = (s: GameState): boolean => installed(s, 'bench') > 0;
export const meetingRoom = (s: GameState): boolean => installed(s, 'meeting-table') > 0;
export const lounge = (s: GameState): boolean => hasRoom(s, 'lounge');
/** Schulungsraum: günstigere und kürzere Weiterbildungen */
export function trainingMods(s: GameState): { costFactor: number; dayReduction: number } {
  const n = installed(s, 'training-desk');
  return { costFactor: 1 - Math.min(0.4, n * 0.1), dayReduction: n >= 2 ? 1 : 0 };
}
/** Vergütungsfaktor für Projektaufträge (Besprechungsraum) */
export const projectFactor = (s: GameState, kind: string): number => (meetingRoom(s) && (kind === 'lab' || kind === 'server' || kind === 'build') ? 1.1 : 1);

// ---------------------------------------------------------------- Kosten (in die bestehende Buchhaltung eingespeist)
export function expansionMonthly(s: GameState): { label: string; amount: number }[] {
  const rows: { label: string; amount: number }[] = [];
  const rooms = s.expansion.rooms.map(expansionDef);
  const rent = rooms.reduce((a, r) => a + r.rent, 0);
  if (rent) rows.push({ label: `Miete Ausbau (${rooms.filter((r) => r.rent).length} Flächen)`, amount: rent });
  const maint = rooms.reduce((a, r) => a + r.maintenance, 0) + s.expansion.furniture.filter((f) => f.slot).reduce((a, f) => a + FURNITURE[f.type].maintenance, 0);
  if (maint) rows.push({ label: 'Wartung Ausbau & Einrichtung', amount: maint });
  return rows;
}

export function expansionPower(s: GameState): { label: string; kwhPerDay: number }[] {
  const out: { label: string; kwhPerDay: number }[] = [];
  for (const id of s.expansion.rooms) {
    const def = expansionDef(id);
    const furn = s.expansion.furniture.filter((f) => f.slot && FURNITURE[f.type].room === id).reduce((a, f) => a + FURNITURE[f.type].kwhPerDay, 0);
    const kwh = def.kwhPerDay + furn;
    if (kwh > 0) out.push({ label: def.name, kwhPerDay: kwh });
  }
  return out;
}

// ---------------------------------------------------------------- Zwei Montageplätze
/**
 * Die PC-Montage arbeitet immer mit `pcBuild` (aktiver Montageplatz). Der Bau am jeweils anderen Platz liegt
 * in `expansion.parked`. Beim Wechsel des Platzes werden beide getauscht – so bleiben PC-Montage, Tickets und
 * Geräteannahme unverändert und es gibt trotzdem zwei gleichzeitige Arbeiten.
 */
export type BenchId = 'main' | 'ext';

export function useBench(target: BenchId): void {
  const s = gameStore.getState();
  if (s.expansion.activeBench === target) return;
  if (target === 'ext' && !hasSecondBench(s)) return;
  const current = s.pcBuild;
  s.setPcBuild(s.expansion.parked);
  s.updateExpansion((e) => {
    e.parked = current ? structuredClone(current) : null;
    e.activeBench = target;
  });
}

/** Bau, der an einem bestimmten Platz liegt */
export const buildAt = (s: GameState, bench: BenchId) => (s.expansion.activeBench === bench ? s.pcBuild : s.expansion.parked);
/** Gibt es einen freien Montageplatz? */
export const hasFreeBench = (s: GameState): boolean => !s.pcBuild || (hasSecondBench(s) && !s.expansion.parked);

/** Aktiven Platz auf einen freien Montageplatz wechseln (falls nötig). true = pcBuild ist jetzt frei. */
export function ensureFreeBench(): boolean {
  const s = gameStore.getState();
  if (!s.pcBuild) return true;
  if (!hasSecondBench(s) || s.expansion.parked) return false;
  useBench(s.expansion.activeBench === 'main' ? 'ext' : 'main');
  return !gameStore.getState().pcBuild;
}
