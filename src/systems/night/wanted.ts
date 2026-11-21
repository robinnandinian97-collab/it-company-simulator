import type { GameState } from '@/state/gameStore';
import type { NightState, WantedEvent } from '@/types/night';
import { BUSINESS_TIERS, WANTED } from '@/data/night';
import { round2 } from '@/systems/underground/model';
import { lootValue } from './loot';

/**
 * WantedSystem – Fahndungslevel, Entdeckungsrisiko, Geldstrafen, Beschlagnahme, temporäre Einschränkungen und Ruf.
 *
 * - Fahndungslevel 0–5 (Sterne): steigt bei Entdeckung (Kamera, Wache), Alarm und Festnahme, sinkt täglich.
 * - Beweislast (0–100) aus Aufnahmen und Zeugen: erhöht die Wahrscheinlichkeit von Kontrollen.
 * - Je höher der illegale Fortschritt (Einbrüche, Beutewert, Ausbau des Netzwerks), desto stärker steigen Fahndung
 *   und Polizeitempo (riskFactor) und desto langsamer klingt die Fahndung ab.
 * - Ein guter Ruf der legalen Firma ist Tarnung (coverFactor): weniger Fahndungszuwachs, geringere Strafen.
 * - Einschränkungen: Observation (keine Einbrüche), sichergestelltes Fahrzeug, beobachtete Konten (keine Auszahlung
 *   aus dem Wallet ab 4 Sternen).
 * - Ruf in der Szene (0–100): bessere Aufträge und Hehlerpreise.
 *
 * Funktionen auf NightState (innerhalb von updateNight aufrufen) bzw. reine Abfragen.
 */

/** Risikofaktor aus dem illegalen Fortschritt (1 = Anfang, bis ~2,4) */
export function riskFactor(n: NightState): number {
  const tier = BUSINESS_TIERS[Math.min(BUSINESS_TIERS.length - 1, n.business.tier)]?.risk ?? 0;
  return round2(1 + tier + Math.min(0.6, n.wanted.heists / 25) + Math.min(0.4, n.wanted.lootValue / 100000));
}

/** Tarnung durch die legale Firma: Reputation 100 → 0,7; Reputation 0 → 1,2 */
export const coverFactor = (reputation: number): number => round2(1.2 - Math.max(0, Math.min(100, reputation)) / 200);

export const stars = (level: number): number => Math.max(0, Math.min(5, Math.ceil(level - 0.05)));
export const starText = (level: number): string => '★'.repeat(stars(level)) + '☆'.repeat(5 - stars(level));

export function wantedRecord(n: NightState, time: { day: number; minute: number }, kind: WantedEvent['kind'], text: string): void {
  n.wanted.record.unshift({ day: time.day, minute: time.minute, kind, text });
  if (n.wanted.record.length > 50) n.wanted.record.length = 50;
}

/** Fahndung erhöhen (Grundwert × Risiko × Tarnung); Rückgabe: tatsächlicher Zuwachs */
export function addWanted(n: NightState, base: number, evidence: number, reputation: number): number {
  const before = n.wanted.level;
  const f = riskFactor(n) * coverFactor(reputation);
  n.wanted.level = round2(Math.min(5, n.wanted.level + base * f));
  n.wanted.evidence = round2(Math.min(100, n.wanted.evidence + evidence * f));
  return round2(n.wanted.level - before);
}

/** Geldstrafe bei Festnahme */
export function arrestFine(n: NightState, bagValue: number, reputation: number): number {
  return Math.round((WANTED.fineBase + bagValue * WANTED.fineLootFactor + stars(n.wanted.level) * WANTED.finePerStar) * coverFactor(reputation) * (1 + n.wanted.arrests * 0.25));
}

/** Warum sind Nachteinbrüche gerade nicht möglich? (unabhängig vom Gebäude) */
export function restrictionReason(s: Pick<GameState, 'night' | 'time' | 'underground'>): string | null {
  const w = s.night.wanted;
  if (!s.underground.owned) return 'Ohne Keller fehlt dir das Netzwerk: kein Lager für heiße Ware, keine Abnehmer (Keller ab Stufe 10).';
  if (s.underground.risk.closedUntil >= s.time.day) return `Der Keller ist versiegelt (bis Tag ${s.underground.risk.closedUntil}) – du wirst beobachtet.`;
  if (w.nightBanUntil >= s.time.day) return `Du stehst unter Observation (bis einschließlich Tag ${w.nightBanUntil}). Halte dich nachts fern.`;
  return null;
}

/** Konten unter Beobachtung (ab 4 Sternen): keine Auszahlung aus dem Wallet */
export const accountsWatched = (n: NightState): boolean => stars(n.wanted.level) >= 4;

export interface DailyWantedResult {
  check: 'keine' | 'ohne-befund' | 'beschlagnahme' | 'keller';
  seizedValue: number;
  fine: number;
  heat: number;
  text: string;
}

/**
 * Tägliche Fortschreibung der Fahndung (einmal je Spieltag). rnd reproduzierbar je Tag.
 * Beschlagnahmt bei einer Kontrolle die Beute im Fahrzeug; die Buchung der Strafe übernimmt der Aufrufer.
 */
export function dailyWanted(n: NightState, day: number, reputation: number, basementOwned: boolean, rnd: () => number): DailyWantedResult {
  const w = n.wanted;
  const res: DailyWantedResult = { check: 'keine', seizedValue: 0, fine: 0, heat: 0, text: '' };
  const progress = Math.min(1.5, w.heists / 20 + n.business.tier * 0.15);
  w.level = round2(Math.max(0, w.level - WANTED.dailyDecay / (1 + progress)));
  w.evidence = round2(Math.max(0, w.evidence - WANTED.evidenceDecay));
  w.streetRep = round2(Math.max(0, w.streetRep - 0.2));
  const chance = Math.min(0.6, 0.05 * w.level + w.evidence / 300);
  if (chance <= 0 || rnd() >= chance) return res;
  if (n.stash.length) {
    res.check = 'beschlagnahme';
    res.seizedValue = Math.round(n.stash.reduce((a, i) => a + lootValue(i), 0));
    res.fine = Math.round((800 + res.seizedValue * 0.5) * coverFactor(reputation));
    w.seized = round2(w.seized + res.seizedValue);
    w.fines = round2(w.fines + res.fine);
    w.level = round2(Math.min(5, w.level + 0.5));
    w.vehicleHoldUntil = Math.max(w.vehicleHoldUntil, day + WANTED.holdDays - 1);
    res.text = `Verkehrskontrolle: ${n.stash.length} Gerät(e) im Firmenwagen beschlagnahmt (Wert ${res.seizedValue.toLocaleString('de-DE')} €), Strafe ${res.fine.toLocaleString('de-DE')} €. Fahrzeug bis Tag ${w.vehicleHoldUntil} sichergestellt.`;
    n.stash = [];
  } else if (w.level >= 2.5 && basementOwned) {
    res.check = 'keller';
    res.heat = Math.round(4 + w.level * 2);
    res.text = 'Ermittler haben Hinweise auf deine Firma. Der Druck auf den Keller steigt.';
  } else {
    res.check = 'ohne-befund';
    w.evidence = round2(Math.max(0, w.evidence - 10));
    res.text = 'Polizeikontrolle ohne Befund – die Beamten haben nichts gefunden.';
  }
  return res;
}

/** Ruf in der Szene ändern */
export function addStreetRep(n: NightState, delta: number): void {
  n.wanted.streetRep = round2(Math.max(0, Math.min(100, n.wanted.streetRep + delta)));
}

export function wantedSummary(n: NightState, reputation: number): { stars: number; text: string; risk: number; cover: number } {
  const s = stars(n.wanted.level);
  const text = s === 0 ? 'Nicht gesucht' : s === 1 ? 'Auffällig' : s === 2 ? 'Verdächtig' : s === 3 ? 'Gesucht' : s === 4 ? 'Fahndung läuft' : 'Großfahndung';
  return { stars: s, text, risk: riskFactor(n), cover: coverFactor(reputation) };
}
