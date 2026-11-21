import type { DayPhase } from '@/types/night';
import { PHASES } from '@/data/night';

/**
 * TimeSystem – Tagesablauf auf Basis der bestehenden Spieluhr (state.time, 1 Spielminute je Sekunde).
 *
 * Die Uhr selbst bleibt im Spielkern bzw. in Game.ts; dieses Modul liefert nur reine Abfragen: Tagesabschnitt,
 * Nacht ja/nein, Öffnungszeiten, absolute Minuten. Alle Nachtsysteme richten sich danach.
 */

export const MINUTES_PER_DAY = 1440;

/** absolute Spielminute seit Spielbeginn */
export const absMinute = (time: { day: number; minute: number }): number => (time.day - 1) * MINUTES_PER_DAY + time.minute;

/** Tagesabschnitt zu einer Minute des Tages */
export function phaseAt(minute: number): DayPhase {
  const m = ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  if (m >= PHASES.nacht || m < PHASES.morgen) return 'nacht';
  if (m >= PHASES.abend) return 'abend';
  if (m >= PHASES.tag) return 'tag';
  return 'morgen';
}

export const PHASE_LABEL: Record<DayPhase, string> = { morgen: 'Morgen', tag: 'Tag', abend: 'Abend', nacht: 'Nacht' };

/** Nachts (22:00–05:00) – nur dann sind Einbrüche möglich */
export const isNight = (minute: number): boolean => phaseAt(minute) === 'nacht';

/** Liegt die Minute innerhalb der Öffnungszeit [open, close)? */
export const isOpenAt = (minute: number, open: number, close: number): boolean => {
  const m = ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return open <= close ? m >= open && m < close : m >= open || m < close;
};

/**
 * „Nachtdatum“: Eine Nacht gehört zu dem Tag, an dem sie beginnt (Tag 3, 02:00 → Nacht von Tag 2).
 * Damit gelten Wachplan, Fensterzustände und Aufträge für die ganze Nacht über Mitternacht hinweg.
 */
export const nightOf = (day: number, minute: number): number => (minute < PHASES.morgen ? day - 1 : day);

/** Minuten bis zum Beginn der nächsten Nacht (0 = es ist Nacht) */
export function minutesUntilNight(minute: number): number {
  if (isNight(minute)) return 0;
  return PHASES.nacht - minute;
}

/** Ausleuchtung 0–1 (für Erkennung: nachts dunkler, Innenräume mit Notlicht) */
export function ambientLight(minute: number): number {
  const p = phaseAt(minute);
  return p === 'tag' ? 1 : p === 'nacht' ? 0.35 : 0.7;
}
