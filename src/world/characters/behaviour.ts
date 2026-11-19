import type { Expression } from '@/data/characters';
import type { UpperAction } from './poses';

/**
 * Verhalten der Figuren (rein, testbar): Was tut ein Mitarbeiter gerade, welche Miene hat ein Besucher?
 * Die Abläufe sind aus Seed und Zeit abgeleitet (keine gespeicherten Zufallswerte).
 */

export interface Activity {
  action: UpperAction;
  expression: Expression;
  /** Mund bewegt sich (Telefonat, Gespräch) */
  talking: boolean;
}

const hash = (a: number, b: number): number => {
  let x = Math.imul(a ^ 0x5bd1e995, 0x27d4eb2d) ^ Math.imul(b + 0x165667b1, 0x85ebca6b);
  x ^= x >>> 15;
  x = Math.imul(x, 0xc2b2ae35);
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
};

/** Länge eines Abschnitts im Tagesablauf (s) */
export const SEGMENT = 9;

/**
 * Tätigkeit eines Mitarbeiters am Schreibtisch: überwiegend tippen, dazwischen nachdenken, telefonieren
 * (Support häufiger), sich strecken/gähnen (bei schlechter Laune häufiger), sich ärgern oder freuen.
 * `cheer`: gerade ein Ticket erledigt → jubeln.
 */
export function employeeActivity(seed: number, t: number, opts: { role: string; morale: number; cheer?: boolean; training?: boolean }): Activity {
  if (opts.cheer) return { action: 'jubeln', expression: 'gluecklich', talking: false };
  const seg = Math.floor((t + seed * 3.7) / SEGMENT);
  const r = hash(Math.floor(seed * 1000), seg);
  const m = opts.morale;
  const phone = opts.role === 'support' ? 0.28 : 0.08;
  const tired = m < 40 ? 0.22 : 0.05;
  // zufriedene Mitarbeiter ärgern sich nicht
  const angry = m < 30 ? 0.12 : m < 60 ? 0.01 : 0;
  const happy = m >= 70 ? 0.04 : 0;
  let acc = 0;
  const base: Expression = m >= 75 ? 'gluecklich' : m < 25 ? 'wuetend' : m < 40 ? 'muede' : 'neutral';
  if (r < (acc += phone)) return { action: 'telefonieren', expression: m >= 60 ? 'gluecklich' : 'neutral', talking: true };
  if (r < (acc += tired)) return { action: 'muede', expression: 'muede', talking: false };
  if (r < (acc += angry)) return { action: 'wuetend', expression: 'wuetend', talking: false };
  if (r < (acc += happy)) return { action: 'jubeln', expression: 'gluecklich', talking: false };
  if (r < (acc += 0.14)) return { action: 'nachdenken', expression: base === 'gluecklich' ? 'neutral' : base, talking: false };
  return { action: 'tippen', expression: base, talking: false };
}

/** Miene eines Besuchers aus Status, Geduld und Besonderheit */
export function visitorExpression(v: { status: string; special?: string; leaveAt?: number }, now: number): Expression {
  if (v.status === 'angenommen' || v.status === 'termin') return 'gluecklich';
  if (v.status === 'abgewiesen' || v.status === 'gegangen') return 'wuetend';
  const left = (v.leaveAt ?? now + 60) - now;
  if (left < 10) return 'wuetend';
  if (v.special === 'eilfall') return left < 25 ? 'wuetend' : 'ueberrascht';
  if (v.special === 'grossauftrag') return 'gluecklich';
  if (v.status === 'wartebereich' && left < 30) return 'muede';
  return 'neutral';
}
