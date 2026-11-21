import type { GuardService } from '@/types/night';
import { DETECTION, type NightLayout } from '@/data/night';
import { coneStrength } from './security';

/**
 * NPCSecuritySystem – Nachtwächter und Sicherheitsdienste.
 *
 * Tagesablauf (guardActivity): Einteilung um 18:00 (BuildingStateSystem), Dienstbeginn 20:00, Kontrollrunden mit
 * Pause zu jeder vollen Stunde (die ersten 8 Minuten am Ausgangspunkt, weniger aufmerksam), Dienstende 06:00.
 *
 * Verhalten im Gebäude (stepGuard, je Bild): Patrouille entlang der Route des Grundrisses → Verdacht (Spieler kurz
 * gesehen oder Lärm gehört; geht zur letzten Position) → Alarm (Spieler eindeutig erkannt; ruft die Polizei) →
 * Verfolgung (läuft schneller hinter dem Spieler her; kommt er auf 1,1 m heran, ist der Spieler gestellt).
 * Reine Funktion auf einem Laufzeitobjekt – nicht im Spielstand (nur Ergebnisse werden gemeldet).
 */

export type GuardMode = 'pause' | 'patrouille' | 'verdacht' | 'alarm' | 'verfolgung';
export type GuardActivity = 'frei' | 'dienst' | 'pause';

export interface GuardSim {
  x: number;
  z: number;
  /** Blickrichtung, atan2(dz, dx) in Grad */
  dir: number;
  /** Zielpunkt auf der Route */
  target: number;
  mode: GuardMode;
  /** Verdacht 0–1 (1 = erkannt) */
  suspicion: number;
  lastSeen: { x: number; z: number } | null;
  /** Sekunden, die die Wache noch an einem Punkt verweilt */
  wait: number;
  /** Erkennung bereits gemeldet */
  reported: boolean;
  caught: boolean;
}

export const GUARD_SPEED = { patrol: 1.15, search: 1.6, chase: 3.1 };

/** Was macht die Wache zu dieser Minute des Tages? */
export function guardActivity(g: GuardService, minute: number): GuardActivity {
  const onShift = g.shiftStart <= g.shiftEnd ? minute >= g.shiftStart && minute < g.shiftEnd : minute >= g.shiftStart || minute < g.shiftEnd;
  if (!onShift || !g.onDuty) return 'frei';
  return minute % 60 < 8 ? 'pause' : 'dienst';
}

export function createGuardSim(layout: NightLayout, start = 0): GuardSim {
  const p = layout.patrol[start % layout.patrol.length];
  return { x: p[0], z: p[1], dir: 0, target: (start + 1) % layout.patrol.length, mode: 'patrouille', suspicion: 0, lastSeen: null, wait: 0, reported: false, caught: false };
}

export interface PlayerView {
  x: number;
  z: number;
  crouch: boolean;
  /** Lärm in diesem Bild (0–1), z. B. Rennen, Gerät aufnehmen */
  noise: number;
}

export interface GuardStepResult {
  /** Spieler eben erkannt (einmalig) */
  spotted: boolean;
  /** Spieler gestellt (einmalig) */
  caught: boolean;
  /** Sichtstärke in diesem Bild (0–1, für die Anzeige) */
  seeing: number;
}

const toward = (g: GuardSim, tx: number, tz: number, speed: number, dt: number): boolean => {
  const dx = tx - g.x;
  const dz = tz - g.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return true;
  const step = Math.min(d, speed * dt);
  g.x += (dx / d) * step;
  g.z += (dz / d) * step;
  // Blick dreht sich weich in Laufrichtung
  const want = (Math.atan2(dz, dx) * 180) / Math.PI;
  const diff = ((want - g.dir + 540) % 360) - 180;
  g.dir += Math.max(-360 * dt, Math.min(360 * dt, diff));
  return d - step < 0.05;
};

/**
 * Ein Simulationsschritt. vigilance aus dem Sicherheitsdienst (0,6–1,4), activity aus dem Dienstplan, light =
 * Restlicht 0–1 (Taschenlampe der Wache sorgt für mindestens 0,7). Koordinaten lokal zur Grundrissvorlage.
 */
export function stepGuard(g: GuardSim, layout: NightLayout, dt: number, player: PlayerView | null, vigilance: number, activity: GuardActivity): GuardStepResult {
  const res: GuardStepResult = { spotted: false, caught: false, seeing: 0 };
  if (activity === 'frei' || g.caught) return res;
  // Wahrnehmung: Sicht (Kegel) und Lärm (Umkreis)
  if (player) {
    const range = DETECTION.guardRange * (player.crouch ? DETECTION.crouchFactor : 1) * (activity === 'pause' ? 0.6 : 1);
    const sight = coneStrength(g.x, g.z, g.dir, DETECTION.guardFov, range, player.x, player.z);
    const dist = Math.hypot(player.x - g.x, player.z - g.z);
    const hear = player.noise > 0 && dist < 2 + player.noise * 9 ? player.noise * 0.6 : 0;
    res.seeing = sight;
    if (sight > 0) {
      g.suspicion = Math.min(1, g.suspicion + (sight * vigilance * dt) / DETECTION.fillSeconds);
      g.lastSeen = { x: player.x, z: player.z };
    } else if (hear > 0) {
      g.suspicion = Math.min(0.95, g.suspicion + hear * dt);
      g.lastSeen = { x: player.x, z: player.z };
    } else if (g.mode !== 'verfolgung') {
      g.suspicion = Math.max(0, g.suspicion - DETECTION.decay * dt * 0.5);
    }
    if (g.suspicion >= 1 && !g.reported) {
      g.reported = true;
      g.mode = 'verfolgung';
      res.spotted = true;
    } else if (g.reported && sight > 0.15) {
      // bereits alarmiert: erneuter Sichtkontakt → sofort hinterher
      g.mode = 'verfolgung';
    }
    if (g.mode === 'verfolgung' && !g.caught && dist < 1.1) {
      g.caught = true;
      res.caught = true;
      return res;
    }
  }
  // Bewegung
  if (g.mode === 'verfolgung' && g.lastSeen) {
    if (player && res.seeing > 0) g.lastSeen = { x: player.x, z: player.z };
    // Ohne Sicht nur bis zur letzten bekannten Position, dann suchen
    if (toward(g, g.lastSeen.x, g.lastSeen.z, GUARD_SPEED.chase, dt) && res.seeing === 0) {
      g.mode = 'alarm';
      g.wait = 4;
    }
    return res;
  }
  if (g.suspicion > 0.3 && g.lastSeen && g.mode !== 'alarm') {
    g.mode = 'verdacht';
    if (toward(g, g.lastSeen.x, g.lastSeen.z, GUARD_SPEED.search, dt)) {
      g.lastSeen = null;
      g.wait = 2.5;
    }
    return res;
  }
  if (g.wait > 0) {
    g.wait -= dt;
    g.dir += 50 * dt; // schaut sich um
    return res;
  }
  if (g.mode === 'verdacht') g.mode = 'patrouille';
  if (activity === 'pause') {
    g.mode = 'pause';
    const home = layout.patrol[0];
    if (toward(g, home[0], home[1], GUARD_SPEED.patrol, dt)) g.dir += 15 * dt;
    return res;
  }
  // nach einem Alarm sucht die Wache den Rundgang schneller ab (Modus bleibt „alarm“)
  if (g.mode === 'pause') g.mode = 'patrouille';
  const p = layout.patrol[g.target];
  if (toward(g, p[0], p[1], g.mode === 'alarm' ? GUARD_SPEED.search : GUARD_SPEED.patrol, dt)) {
    g.target = (g.target + 1) % layout.patrol.length;
    g.wait = 1.2;
  }
  return res;
}
