import type { ResRoom, ResUnit } from '@/data/residential';

/**
 * Tagesablauf der Bewohner (Erweiterung W3, Datenebene) – reine, reproduzierbare Funktionen ohne Spielzustand.
 *
 * Jede Wohneinheit bekommt aus ihrem Zufallswert ein Profil (Familie, Paar, Single, Student, Rentner, Schichtarbeit)
 * mit Aufstehzeit, Arbeitszeit, Schlafenszeit, Vorlieben (Fernsehen, Computer, Nachteule) und Urlaubstagen. Daraus
 * ergibt sich für jede Spielminute, was in der Wohnung passiert und welche Räume beleuchtet sind. W5 setzt die
 * sichtbaren Bewohner auf genau diesen Ablauf.
 */

export type ResProfileKind = 'familie' | 'paar' | 'single' | 'student' | 'rentner' | 'schicht';
export type Activity = 'schlaeft' | 'wach' | 'pc' | 'tv' | 'kocht' | 'unterwegs' | 'urlaub';

export interface ResProfile {
  kind: ResProfileKind;
  /** Personen im Haushalt */
  persons: number;
  /** Minuten nach Mitternacht */
  wake: number;
  leave: number | null;
  back: number | null;
  bed: number;
  /** schaut abends Fernsehen */
  tv: boolean;
  /** sitzt abends/nachts am Computer */
  pc: boolean;
  /** bleibt lange wach (bis 1–3 Uhr) */
  nightOwl: boolean;
  /** Aufmerksamkeit 0–1 (W6: wie schnell Bewohner auf Geräusche reagieren) */
  alert: number;
  /** Wohlstand 0–1 (W4/W7: Einrichtung, Wertgegenstände) */
  wealth: number;
}

export const PROFILE_LABEL: Record<ResProfileKind, string> = {
  familie: 'Familie',
  paar: 'Paar',
  single: 'Single',
  student: 'Student/in',
  rentner: 'Rentner/in',
  schicht: 'Schichtarbeit',
};

export const ACTIVITY_LABEL: Record<Activity, string> = {
  schlaeft: 'schläft',
  wach: 'ist wach',
  pc: 'sitzt am Computer',
  tv: 'schaut Fernsehen',
  kocht: 'kocht',
  unterwegs: 'ist unterwegs',
  urlaub: 'ist verreist',
};

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Zahl 0–1 aus mehreren Ganzzahlen (Tag, Raum, Zeitfenster …) */
export function hash01(...k: number[]): number {
  let h = 2166136261;
  for (const v of k) {
    h ^= v | 0;
    h = Math.imul(h, 16777619);
    h ^= h >>> 13;
  }
  return ((h >>> 0) % 100000) / 100000;
}

const profileCache = new Map<string, ResProfile>();

/** Profil einer Wohneinheit (fest je Einheit) */
export function profileOf(unit: Pick<ResUnit, 'id' | 'seed'>): ResProfile {
  const cached = profileCache.get(unit.id);
  if (cached) return cached;
  const r = rng(unit.seed);
  const x = r();
  const kind: ResProfileKind = x < 0.28 ? 'familie' : x < 0.48 ? 'paar' : x < 0.66 ? 'single' : x < 0.78 ? 'student' : x < 0.93 ? 'rentner' : 'schicht';
  const m = (h: number, jitter: number) => Math.round(h * 60 + (r() - 0.5) * 2 * jitter);
  let p: ResProfile;
  switch (kind) {
    case 'familie':
      p = { kind, persons: 3 + Math.floor(r() * 3), wake: m(6.3, 25), leave: m(7.5, 20), back: m(16.5, 60), bed: m(22.6, 35), tv: r() < 0.8, pc: r() < 0.4, nightOwl: r() < 0.1, alert: 0.55 + r() * 0.3, wealth: 0.4 + r() * 0.5 };
      break;
    case 'paar':
      p = { kind, persons: 2, wake: m(6.8, 30), leave: m(7.8, 30), back: m(17.6, 50), bed: m(23.2, 40), tv: r() < 0.7, pc: r() < 0.5, nightOwl: r() < 0.25, alert: 0.4 + r() * 0.35, wealth: 0.35 + r() * 0.6 };
      break;
    case 'single':
      p = { kind, persons: 1, wake: m(7, 40), leave: m(8.2, 40), back: m(18.3, 70), bed: m(23.6, 50), tv: r() < 0.5, pc: r() < 0.75, nightOwl: r() < 0.45, alert: 0.3 + r() * 0.4, wealth: 0.25 + r() * 0.65 };
      break;
    case 'student':
      p = { kind, persons: 1 + Math.floor(r() * 2), wake: m(9.2, 60), leave: m(10.5, 60), back: m(16, 90), bed: m(25.2, 60), tv: r() < 0.3, pc: true, nightOwl: true, alert: 0.2 + r() * 0.3, wealth: 0.1 + r() * 0.35 };
      break;
    case 'rentner':
      p = { kind, persons: 1 + Math.floor(r() * 2), wake: m(6.5, 30), leave: null, back: null, bed: m(22, 30), tv: r() < 0.9, pc: r() < 0.2, nightOwl: false, alert: 0.6 + r() * 0.35, wealth: 0.3 + r() * 0.5 };
      break;
    default:
      p = { kind, persons: 1 + Math.floor(r() * 2), wake: m(13, 30), leave: m(21.2, 20), back: m(30.5, 20), bed: m(31.5, 20), tv: r() < 0.6, pc: r() < 0.5, nightOwl: false, alert: 0.35 + r() * 0.35, wealth: 0.3 + r() * 0.4 };
  }
  if (p.nightOwl) p.bed = Math.max(p.bed, m(25.5, 50));
  profileCache.set(unit.id, p);
  return p;
}

/**
 * Musik aus der Wohnung (W5): manche Studierende und Singles abends ab 18 Uhr, reproduzierbar je Tag
 * (Geräuschpegel der Wohnsiedlung im Hauptspiel und in Godot, G10).
 */
export function musicOn(unit: Pick<ResUnit, 'id' | 'seed'>, abs: number): boolean {
  const s = unitStateAt(unit, abs);
  const kind = profileOf(unit).kind;
  const minute = ((abs % 1440) + 1440) % 1440;
  return s.home && !s.asleep && (kind === 'student' || kind === 'single') && minute > 18 * 60 && hash01(unit.seed, Math.floor(abs / 1440), 41) < 0.5;
}

export interface UnitState {
  activity: Activity;
  /** Raum, in dem sich (die meisten) Bewohner gerade aufhalten (null = niemand zu Hause) */
  room: ResRoom | null;
  /** jemand ist zu Hause */
  home: boolean;
  /** alle zu Hause schlafen */
  asleep: boolean;
}


/**
 * Zustand der Wohnung zu einer absoluten Spielminute. Tagesabhängige Schwankung (±20 Min.), Wochenende (Tag 6/7 der
 * Woche: niemand geht arbeiten), 4 % Urlaubstage am Stück.
 */
export function unitStateAt(unit: Pick<ResUnit, 'id' | 'seed'>, abs: number): UnitState {
  const p = profileOf(unit);
  // „Tag“ des Bewohners beginnt um 04:00 (Nachtschwärmer zählen zum Vortag)
  const shifted = abs - 240;
  const day = Math.floor(shifted / 1440);
  const t = (shifted % 1440 + 1440) % 1440 + 240; // 240 … 1679 (Minute ab 0 Uhr des Bewohnertags)
  const j = (k: number) => Math.round((hash01(unit.seed, day, k) - 0.5) * 40);
  // Urlaub: Blöcke von 5 Tagen, 4 %
  if (hash01(unit.seed, Math.floor(day / 5), 99) < 0.04) return { activity: 'urlaub', room: null, home: false, asleep: false };
  const weekend = ((day % 7) + 7) % 7 >= 5;
  const wake = p.wake + j(1) + (weekend ? 60 : 0);
  const bed = p.bed + j(2) + (weekend ? 40 : 0);
  const sleepEnd = wake < 240 ? wake + 1440 : wake;
  // Schlaf: vom Zubettgehen bis zum Aufstehen
  if (t < sleepEnd || t >= bed) {
    return { activity: 'schlaeft', room: 'schlafen', home: true, asleep: true };
  }
  const works = p.leave !== null && p.back !== null && !weekend;
  if (works && t >= p.leave! + j(3) && t < p.back! + j(4)) return { activity: 'unterwegs', room: null, home: false, asleep: false };
  // Einkauf/Freizeit am Nachmittag oder Wochenende (1–2 Std.)
  const outStart = 14 * 60 + Math.round(hash01(unit.seed, day, 5) * 180);
  if (hash01(unit.seed, day, 6) < (weekend ? 0.55 : 0.3) && t >= outStart && t < outStart + 60 + hash01(unit.seed, day, 7) * 60) {
    return { activity: 'unterwegs', room: null, home: false, asleep: false };
  }
  // zu Hause: Morgenroutine, Kochen, Abendprogramm
  if (t < wake + 25) return { activity: 'wach', room: hash01(unit.seed, day, Math.floor(t / 7)) < 0.5 ? 'bad' : 'schlafen', home: true, asleep: false };
  if (t < wake + 50) return { activity: 'kocht', room: 'kueche', home: true, asleep: false };
  const dinner = 18 * 60 + 30 + j(8);
  if (t >= dinner - 40 && t < dinner) return { activity: 'kocht', room: 'kueche', home: true, asleep: false };
  if (t >= bed - 20) return { activity: 'wach', room: hash01(unit.seed, day, 9) < 0.5 ? 'bad' : 'schlafen', home: true, asleep: false };
  const evening = t >= 19 * 60;
  if (evening && p.pc && (p.nightOwl || hash01(unit.seed, day, 10) < 0.5) && t >= 21 * 60) return { activity: 'pc', room: 'buero', home: true, asleep: false };
  if (evening && p.tv) return { activity: 'tv', room: 'wohnen', home: true, asleep: false };
  if (p.pc && hash01(unit.seed, day, Math.floor(t / 45)) < 0.35) return { activity: 'pc', room: 'buero', home: true, asleep: false };
  const rooms: ResRoom[] = ['wohnen', 'wohnen', 'kueche', 'flur', 'wohnen', 'schlafen'];
  return { activity: 'wach', room: rooms[Math.floor(hash01(unit.seed, day, Math.floor(t / 20)) * rooms.length)], home: true, asleep: false };
}

/**
 * Brennt in diesem Raum Licht? Tagsüber (helle Stunden) meist nicht. Neben dem Aufenthaltsraum brennt bei Familien
 * und Paaren oft ein zweiter Raum, im Flur kurz beim Wechsel, das Bad nachts manchmal kurz.
 */
export function roomLit(unit: Pick<ResUnit, 'id' | 'seed'>, room: ResRoom, abs: number, dark: boolean): boolean {
  const s = unitStateAt(unit, abs);
  if (!s.home) return false;
  const slot = Math.floor(abs / 9);
  if (s.asleep) {
    // nächtlicher Gang ins Bad (≈ 2 % der 9-Minuten-Fenster)
    return dark && (room === 'bad' || room === 'flur') && hash01(unit.seed, slot, 3) < 0.02;
  }
  if (!dark) return false;
  if (room === s.room) return true;
  const p = profileOf(unit);
  if (room === 'flur') return hash01(unit.seed, slot, 4) < 0.18;
  if (p.persons >= 3 && (room === 'schlafen' || room === 'buero')) return hash01(unit.seed, Math.floor(abs / 30), room.length) < 0.35;
  if (p.persons === 2 && room === 'kueche') return hash01(unit.seed, Math.floor(abs / 30), 7) < 0.2;
  return false;
}

/** Fernseher läuft (blaues Flackern im Wohnzimmer) */
export const tvOn = (unit: Pick<ResUnit, 'id' | 'seed'>, abs: number): boolean => unitStateAt(unit, abs).activity === 'tv';
