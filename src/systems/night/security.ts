import type { BuildingState, EntryMethod, WindowState } from '@/types/night';
import { DETECTION, ENTRY, NIGHT_LAYOUTS, POLICE, type NightCamera } from '@/data/night';
import { hasAlarm } from './buildings';

/**
 * SecuritySystem – Überwachungskameras, Alarmanlage, Einstiegswege, Sicherheitsstufen und zufällige Ereignisse.
 * Reine Funktionen (Geometrie und Regeln); den Zustand verwaltet das Nachtsystem (night.ts), die Darstellung
 * und die Messung je Bild die Welt (src/world/rooms/nightOps.ts).
 */

const RAD = Math.PI / 180;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Aktuelle Blickrichtung einer schwenkenden Kamera (Grad) zur Zeit t (Sekunden) */
export function cameraDir(cam: NightCamera, t: number, index = 0): number {
  return cam.dir + DETECTION.camSweep * Math.sin((2 * Math.PI * t) / DETECTION.camPeriod + index * 1.7);
}

/**
 * Sichtkegel: liefert die Erkennungsstärke 0–1 (0 = außerhalb), höher je näher und zentraler.
 * dirDeg im Format atan2(dz, dx).
 */
export function coneStrength(ox: number, oz: number, dirDeg: number, fovDeg: number, range: number, px: number, pz: number): number {
  const dx = px - ox;
  const dz = pz - oz;
  const dist = Math.hypot(dx, dz);
  if (dist > range || dist < 1e-6) return dist < 1e-6 ? 1 : 0;
  const ang = Math.abs(wrap(Math.atan2(dz, dx) - dirDeg * RAD));
  const half = (fovDeg / 2) * RAD;
  if (ang > half) return 0;
  const near = 1 - dist / range;
  const center = 1 - 0.4 * (ang / half);
  return Math.max(0, Math.min(1, (0.35 + 0.65 * near) * center));
}

/** Erfasst die Kamera den Spieler? (lokale Koordinaten der Grundrissvorlage) */
export function cameraStrength(cam: NightCamera, t: number, index: number, px: number, pz: number, crouch: boolean): number {
  const range = DETECTION.camRange * (crouch ? 0.8 : 1);
  return coneStrength(cam.x, cam.z, cameraDir(cam, t, index), DETECTION.camFov, range, px, pz);
}

/** Aktive Kameras eines Gebäudes */
export const activeCameras = (b: BuildingState): NightCamera[] => NIGHT_LAYOUTS[b.kind].cameras.slice(0, b.cameras);

export interface EntryOption {
  method: EntryMethod;
  /** Fensterindex (nur Fenster) */
  window?: number;
  label: string;
  chance: number;
  noise: number;
  minutes: number;
  /** null = möglich */
  blocked: string | null;
}

/**
 * Einstiegswege für ein Gebäude in seinem aktuellen Zustand. Der Spieler sieht die Zustände erst, wenn er davor
 * steht (das Spiel zeigt die Optionen vor Ort an).
 */
export function entryOptions(b: BuildingState, knowsCode: boolean): EntryOption[] {
  const sec = b.security;
  const res: EntryOption[] = [];
  const d = ENTRY.door[b.door];
  if (knowsCode && b.alarm !== 'ausgeloest') {
    res.push({ method: 'code', label: 'Tür öffnen und Alarm mit dem bekannten Code abschalten', chance: Math.max(0.2, d.chance + 0.15 - sec * ENTRY.perSecurity * 0.5), noise: d.noise * 0.6, minutes: d.minutes, blocked: null });
  }
  res.push({ method: 'tuer', label: b.door === 'offen' ? 'Durch die offene Tür' : b.door === 'geschlossen' ? 'Tür ist nur zugezogen – aufdrücken' : b.door === 'abgeschlossen' ? 'Türschloss knacken' : 'Verriegelte Tür aufhebeln', chance: Math.max(0.05, Math.min(1, d.chance - (b.door === 'offen' ? 0 : sec * ENTRY.perSecurity))), noise: d.noise, minutes: d.minutes, blocked: null });
  b.windows.forEach((w: WindowState, i) => {
    const e = ENTRY.window[w];
    res.push({
      method: 'fenster',
      window: i,
      label: `Fenster ${i + 1} (${w})`,
      chance: w === 'verriegelt' ? 0 : Math.max(0.05, Math.min(1, e.chance - (w === 'offen' ? 0 : sec * ENTRY.perSecurity))),
      noise: e.noise,
      minutes: e.minutes,
      blocked: w === 'verriegelt' ? 'Fenster ist verriegelt.' : null,
    });
  });
  return res;
}

/** Löst der Einstieg die Alarmanlage aus? (Tür-/Fensterkontakte, nicht beim Einstieg mit Code) */
export function entryTriggersAlarm(b: BuildingState, day: number, method: EntryMethod, window: number | undefined): boolean {
  if (method === 'code' || b.alarm !== 'scharf' || !hasAlarm(b, day)) return false;
  if (method === 'fenster') {
    // Fensterkontakte gibt es erst ab Stufe 3; ein offenes Fenster hat keinen geschlossenen Kontakt
    const w = window !== undefined ? b.windows[window] : 'geschlossen';
    return b.security >= 3 && w !== 'offen';
  }
  return true;
}

/** Erfolgschance, die scharfe Alarmanlage am Bedienteil ohne Code zu überbrücken */
export const bypassChance = (b: BuildingState): number => Math.max(0.1, 0.8 - 0.14 * b.security);

/** Spielminuten bis zum Eintreffen der Polizei */
export function policeMinutes(b: BuildingState, riskFactor: number, rnd: () => number): number {
  const base = POLICE.base - POLICE.perSecurity * b.security;
  return Math.max(40, Math.round((base + (rnd() * 2 - 1) * POLICE.jitter) / Math.max(0.6, riskFactor)));
}

export interface SecurityEvent {
  title: string;
  text: string;
  /** Lärm/Verdacht, der hinzukommt (0–1) */
  suspicion: number;
  /** Polizei wird früher alarmiert (Minuten Vorzug) */
  policeSooner?: number;
}

/**
 * Zufälliges Sicherheitsereignis während eines Einbruchs (je Spielminute einmal geprüft, ~1,5 % je Minute,
 * höher bei hoher Sicherheitsstufe und Risiko).
 */
export function randomSecurityEvent(b: BuildingState, riskFactor: number, rnd: () => number): SecurityEvent | null {
  if (rnd() > 0.012 * (0.6 + b.security * 0.2) * riskFactor) return null;
  const r = rnd();
  if (r < 0.3) return { title: 'Streifenwagen', text: 'Ein Streifenwagen fährt langsam am Gebäude vorbei. Licht aus, Kopf runter!', suspicion: 0.25 };
  if (r < 0.55) return { title: 'Bewegungsmelder', text: 'Ein Bewegungsmelder schaltet das Flurlicht kurz ein.', suspicion: 0.35 };
  if (r < 0.75) return { title: 'Nachbar', text: 'Im Nachbarhaus geht ein Fenster auf – jemand schaut herüber.', suspicion: 0.2 };
  if (r < 0.9) return { title: 'Telefon', text: 'Das Telefon am Empfang klingelt mitten in der Nacht.', suspicion: 0.1 };
  return { title: 'Stiller Alarm', text: 'Ein Erschütterungssensor hat ausgelöst – die Leitstelle ist informiert.', suspicion: 0.5, policeSooner: 30 };
}

export const SECURITY_LABEL = ['–', 'gering', 'einfach', 'mittel', 'hoch', 'sehr hoch'];
