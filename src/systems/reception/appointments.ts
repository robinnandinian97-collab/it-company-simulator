import { gameStore, type GameState } from '@/state/gameStore';
import { CUSTOMERS, customerAvailable } from '@/data/customers';
import { HARDWARE } from '@/data/hardware';
import { formatClock, weekday } from '@/core/format';
import type { Appointment } from '@/types/domain';

/**
 * Terminkalender des Empfangs.
 *
 * - Termine werden je Spieltag genau einmal erzeugt (reproduzierbar über einen Tages-Seed),
 *   immer für heute bis HORIZON Tage im Voraus, und im Spielstand gespeichert. Beim Öffnen des
 *   Empfangsrechners wird nichts neu erzeugt.
 * - Die Erzeugung berücksichtigt den Zustand zum Zeitpunkt der Erzeugung: Kundenkartei,
 *   Wartungsverträge, Mitarbeiter (inkl. Azubis), Kredite.
 * - Erwartete Lieferungen (Großhandel) und heute fällige Ticketfristen werden beim Anzeigen direkt
 *   aus den jeweiligen Systemen gelesen (keine doppelte Speicherung).
 * - Termine vergangener Tage werden aus dem Spielstand entfernt.
 */
export const HORIZON = 2;
const OPEN_FROM = 9 * 60;
const OPEN_TO = 16 * 60 + 30;

function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

const hash = (s: string): number => [...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** Feste Termine an Tag 1 (wie bisher am Empfangsrechner angezeigt) */
const DAY_ONE: Omit<Appointment, 'id'>[] = [
  { day: 1, minute: 9 * 60 + 30, duration: 15, kind: 'lieferung', title: 'Lieferung Hardware (Büro-Express)' },
  { day: 1, minute: 11 * 60, duration: 60, kind: 'kunde', title: 'Kundengespräch – Bäckerei Schmitz', customerId: 'baeckerei-schmitz' },
  { day: 1, minute: 14 * 60, duration: 45, kind: 'wartung', title: 'Wartung Klimagerät Serverraum' },
];

const CUSTOMER_REASONS: Record<string, string[]> = {
  lead: ['Erstgespräch: IT-Bestandsaufnahme', 'Kennenlernen und Leistungsübersicht'],
  interessent: ['Angebotsbesprechung', 'Beratung: neue Arbeitsplätze', 'Rückfragen zum Angebot'],
  kunde: ['Abstimmung laufender Auftrag', 'Beratung: Datensicherung', 'Jahresgespräch IT-Ausstattung', 'Vorstellung Wartungsvertrag'],
  stammkunde: ['Jahresgespräch IT-Strategie', 'Planung Hardware-Erneuerung', 'Sicherheitsberatung'],
};

/** Termine für einen Spieltag erzeugen (rein: gleicher Tag + gleicher Zustand → gleiche Termine) */
export function generateDay(s: GameState, day: number): Appointment[] {
  if (day === 1) return DAY_ONE.map((a, i) => ({ ...a, id: `apt-1-${i}` }));
  const rnd = seeded(day * 4241 + 17);
  const wd = (day - 1) % 7; // 0 = Montag
  const out: Omit<Appointment, 'id'>[] = [];
  // Belegte Zeiträume [Beginn, Ende) – Termine im Haus dürfen sich nicht überschneiden.
  // Abwesenheiten (z. B. Berufsschultag) belegen keinen Zeitraum am Empfang.
  const busy: [number, number][] = [];
  const starts = new Set<number>();
  const free = (m: number, dur: number) => !starts.has(m) && busy.every(([a, b]) => m + dur <= a || m >= b);
  const slot = (dur: number, blocking: boolean, preferred?: number): number | null => {
    const count = (OPEN_TO - OPEN_FROM) / 30 + 1;
    if (preferred !== undefined && (!blocking ? !starts.has(preferred) : free(preferred, dur))) return preferred;
    const first = Math.floor(rnd() * count);
    for (let k = 0; k < count; k++) {
      const m = OPEN_FROM + ((first + k) % count) * 30;
      if (free(m, dur)) return m;
    }
    return null; // Tag ist voll – Termin entfällt
  };
  const add = (a: Omit<Appointment, 'id' | 'day' | 'minute'> & { minute?: number }) => {
    const blocking = occupiesReception(a);
    const m = slot(a.duration, blocking, a.minute);
    if (m === null) return;
    starts.add(m);
    if (blocking) busy.push([m, m + a.duration]);
    out.push({ ...a, day, minute: m });
  };

  if (wd === 6) return []; // Sonntag: geschlossen
  const emps = s.company.employees;
  // Montags Jour fixe, sobald es ein Team gibt
  if (wd === 0 && emps.length) add({ minute: 9 * 60, duration: 30, kind: 'besprechung', title: 'Teambesprechung (Jour fixe)', detail: `${emps.length + 1} Teilnehmende` });
  // Kundenbesuche (werktags 1–3, samstags höchstens 1)
  const visits = wd === 5 ? (rnd() < 0.4 ? 1 : 0) : 1 + Math.floor(rnd() * 3);
  const pool = CUSTOMERS.filter((c) => customerAvailable(s.company.level, c));
  for (let i = 0; i < visits && pool.length; i++) {
    const c = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    const status = s.customers[c.id]?.status ?? 'lead';
    const hasContract = s.economy.contracts.some((x) => x.customerId === c.id);
    const reasons = CUSTOMER_REASONS[status].filter((r) => !(hasContract && r === 'Vorstellung Wartungsvertrag'));
    add({ duration: 30 + Math.floor(rnd() * 3) * 15, kind: 'kunde', title: `${reasons[Math.floor(rnd() * reasons.length)]} – ${c.name}`, detail: c.contact.split(' (')[0], customerId: c.id });
  }
  // Wartungsverträge: regelmäßiger Vor-Ort-Termin (wöchentlich je Kunde)
  for (const ct of s.economy.contracts) {
    if ((day + hash(ct.customerId)) % 7 !== 0 || wd > 4) continue;
    const c = CUSTOMERS.find((x) => x.id === ct.customerId);
    add({ duration: 90, kind: 'wartung', title: `Wartungstermin vor Ort – ${c?.name ?? ct.customerId}`, customerId: ct.customerId });
  }
  // Personal: Mitarbeitergespräch, Berufsschule
  if (emps.length && wd < 5 && rnd() < 0.35) {
    const e = emps[Math.floor(rnd() * emps.length)];
    add({ duration: 30, kind: 'besprechung', title: `Mitarbeitergespräch – ${e.name}` });
  }
  for (const e of emps.filter((x) => x.roleId === 'azubi')) if (wd === 2) add({ minute: 8 * 60, duration: 480, kind: 'extern', title: `Berufsschultag – ${e.name} (nicht im Büro)` });
  // Externe Termine
  if (day % 14 === 1) add({ duration: 45, kind: 'wartung', title: 'Wartung Klimagerät Serverraum' });
  if (day % 30 === 10) add({ duration: 30, kind: 'extern', title: 'Prüfung Feuerlöscher und Notbeleuchtung' });
  if (day % 30 === 27) add({ duration: 60, kind: 'extern', title: 'Steuerberatung: Monatsabschluss vorbereiten' });
  if (day % 30 === 15 && s.economy.loans.length) add({ duration: 45, kind: 'extern', title: 'Bankgespräch: Kreditverlauf' });
  if (wd < 5 && rnd() < 0.2) add({ duration: 30, kind: 'extern', title: 'Besuch Außendienst TechDistri (Großhandel)' });
  return out.sort((a, b) => a.minute - b.minute).map((a, i) => ({ ...a, id: `apt-${day}-${i}` }));
}

let processing = false;

/** Fehlende Tage bis zum Horizont erzeugen und vergangene Tage entfernen (läuft in der Store-Kette) */
export function processAppointments(): void {
  if (processing) return;
  const s = gameStore.getState();
  if (s.mode === 'boot' || s.mode === 'menu') return;
  const day = s.time.day;
  const pastStored = s.appointments.list.some((a) => a.day < day);
  if (s.appointments.generatedUntil >= day + HORIZON && !pastStored) return;
  processing = true;
  try {
    const fresh: Appointment[] = [];
    for (let d = Math.max(s.appointments.generatedUntil + 1, day); d <= day + HORIZON; d++) fresh.push(...generateDay(gameStore.getState(), d));
    gameStore.getState().updateAppointments((a) => {
      const ids = new Set(a.list.map((x) => x.id));
      a.list = [...a.list.filter((x) => x.day >= day), ...fresh.filter((x) => !ids.has(x.id))];
      a.generatedUntil = Math.max(a.generatedUntil, day + HORIZON);
    });
  } finally {
    processing = false;
  }
}

/** Abwesenheiten (z. B. Berufsschultag) belegen den Empfang nicht */
export const occupiesReception = (a: Pick<Appointment, 'kind' | 'duration'>): boolean => !(a.kind === 'extern' && a.duration >= 240);

/**
 * Folgetermin im Kalender eintragen (z. B. am Empfang mit einem Besucher vereinbart): frühester freier
 * 30-Minuten-Platz ab morgen innerhalb des Kalenderhorizonts, ohne Überschneidung, nicht sonntags.
 */
export function bookAppointment(a: Omit<Appointment, 'id' | 'day' | 'minute'>): Appointment | null {
  processAppointments(); // Horizont sicher erzeugt – sonst würde die spätere Erzeugung den Tag überlagern
  const s = gameStore.getState();
  for (let day = s.time.day + 1; day <= s.time.day + HORIZON; day++) {
    if ((day - 1) % 7 === 6) continue;
    const taken = s.appointments.list.filter((x) => x.day === day && occupiesReception(x));
    for (let m = OPEN_FROM; m <= OPEN_TO; m += 30) {
      if (!taken.every((x) => m + a.duration <= x.minute || m >= x.minute + x.duration)) continue;
      const apt: Appointment = { ...a, id: `apt-${day}-b${s.appointments.list.length}-${m}`, day, minute: m };
      gameStore.getState().updateAppointments((cal) => void cal.list.push(apt));
      return apt;
    }
  }
  return null;
}

// ---------------------------------------------------------------- Anzeige
export interface AgendaEntry {
  day: number;
  minute: number;
  duration: number;
  title: string;
  detail?: string;
  kind: Appointment['kind'] | 'frist';
  source: 'kalender' | 'grosshandel' | 'tickets';
}

/** Alle Einträge eines Tages: gespeicherte Termine + Lieferungen + Ticketfristen */
export function entriesFor(s: GameState, day: number): AgendaEntry[] {
  const out: AgendaEntry[] = s.appointments.list.filter((a) => a.day === day).map((a) => ({ ...a, source: 'kalender' as const }));
  for (const o of s.wholesale.orders) {
    const lines = o.lines.filter((l) => l.deliveredAt === undefined && Math.floor(l.eta / 1440) + 1 === day);
    for (const l of lines) out.push({ day, minute: l.eta % 1440, duration: 15, kind: 'lieferung', title: `Anlieferung ${o.number}: ${l.qty} × ${HARDWARE[l.componentId]?.name ?? l.componentId}`, source: 'grosshandel' });
  }
  for (const t of s.tickets) {
    if (t.status !== 'in_bearbeitung' || t.solved || Math.floor(t.deadline / 1440) + 1 !== day) continue;
    const c = CUSTOMERS.find((x) => x.id === t.customerId);
    out.push({ day, minute: t.deadline % 1440, duration: 0, kind: 'frist', title: `Frist ${t.number}: ${t.title}`, detail: c?.name, source: 'tickets' });
  }
  return out.sort((a, b) => a.minute - b.minute);
}

/** Tagesansicht für den Empfangsrechner: anstehende Termine heute, erledigte Anzahl, nächste Tage */
export function agenda(s: GameState = gameStore.getState()): { today: (AgendaEntry & { running: boolean })[]; done: number; upcoming: { day: number; label: string; entries: AgendaEntry[] }[] } {
  const day = s.time.day;
  const now = s.time.minute;
  const all = entriesFor(s, day);
  const today = all.filter((e) => e.minute + Math.max(e.duration, 1) > now).map((e) => ({ ...e, running: e.minute <= now }));
  const upcoming = [];
  for (let d = day + 1; d <= day + HORIZON; d++) upcoming.push({ day: d, label: `${d === day + 1 ? 'Morgen' : 'Übermorgen'}, ${weekday(d)} (Tag ${d})`, entries: entriesFor(s, d) });
  return { today, done: all.length - today.length, upcoming };
}

export const timeRange = (e: AgendaEntry): string => (e.duration ? `${formatClock(e.minute)}–${formatClock(e.minute + e.duration)}` : formatClock(e.minute));
