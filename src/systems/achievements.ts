import { gameStore, type GameState } from '@/state/gameStore';
import { notify } from '@/core/events';
import { EXERCISES } from '@/systems/network/exercises';
import { SERVER_EXERCISES } from '@/systems/server/tasks';
import { SECURITY_EXERCISES } from '@/systems/server/secTasks';
import { audit } from '@/systems/server/security';

/**
 * Erfolge: langfristige Meilensteine über alle Spielsysteme. Sie werden aus dem
 * Spielstand abgeleitet und beim ersten Erreichen einmalig gemeldet (Flag "ach:<id>").
 */
export interface Achievement {
  id: string;
  title: string;
  description: string;
  /** aktueller Wert und Ziel (für Fortschrittsbalken) */
  progress: (s: GameState) => [number, number];
}

const solved = (s: GameState) => s.tickets.filter((t) => t.status === 'geloest');
const flag = (s: GameState, f: string): [number, number] => [s.progress.flags.includes(f) ? 1 : 0, 1];

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-invoice', title: 'Erste Rechnung', description: 'Den ersten Kundenauftrag abschließen.', progress: (s) => [Math.min(1, solved(s).length), 1] },
  { id: 'tickets-10', title: 'Gut im Geschäft', description: '10 Kundenaufträge abschließen.', progress: (s) => [Math.min(10, solved(s).length), 10] },
  { id: 'tickets-50', title: 'Systemhaus-Routine', description: '50 Kundenaufträge abschließen.', progress: (s) => [Math.min(50, solved(s).length), 50] },
  { id: 'pc-builder', title: 'Schrauber', description: '5 PCs vollständig zusammenbauen und testen.', progress: (s) => [Math.min(5, s.stats.pcsBuilt ?? 0), 5] },
  { id: 'net-master', title: 'Netzwerk-Meister', description: 'Alle Übungen im Netzwerk-Labor lösen.', progress: (s) => [EXERCISES.filter((e) => s.lab.done.includes(e.id)).length, EXERCISES.length] },
  { id: 'admin-pro', title: 'Admin aus Leidenschaft', description: 'Alle 10 Administrationsübungen im Server-Manager lösen.', progress: (s) => [SERVER_EXERCISES.filter((e) => s.srv.done.includes(e.id)).length, SERVER_EXERCISES.length] },
  { id: 'blue-team', title: 'Blue Team', description: 'Alle 5 Sicherheitsübungen lösen.', progress: (s) => [SECURITY_EXERCISES.filter((e) => s.srv.done.includes(e.id)).length, SECURITY_EXERCISES.length] },
  { id: 'team-lead', title: 'Teamleitung', description: '4 Mitarbeiter gleichzeitig beschäftigen.', progress: (s) => [Math.min(4, s.company.employees.length), 4] },
  { id: 'delegation', title: 'Gut delegiert', description: '10 Tickets vom Team lösen lassen.', progress: (s) => [Math.min(10, s.tickets.filter((t) => t.closedBy).length), 10] },
  { id: 'profit', title: 'Schwarze Zahlen', description: 'Einen Monat mit Gewinn abschließen.', progress: (s) => flag(s, 'profit-month') },
  { id: 'contracts', title: 'Planbare Einnahmen', description: '3 Wartungsverträge gleichzeitig betreuen.', progress: (s) => [Math.min(3, s.economy.contracts.length), 3] },
  { id: 'secure', title: 'Musterschüler', description: 'Die eigene Firma im Sicherheitsaudit auf „sehr gut“ (90) bringen.', progress: (s) => [s.srv.own ? Math.min(90, audit(s.srv.own).score) : 0, 90] },
  { id: 'crisis', title: 'Krisenfest', description: 'Einen echten Sicherheitsvorfall selbst bewältigen.', progress: (s) => flag(s, 'incident-handled') },
  { id: 'debt-free', title: 'Schuldenfrei', description: 'Einen Kredit vollständig zurückzahlen.', progress: (s) => flag(s, 'loan-repaid') },
  { id: 'reputation', title: 'Etabliertes Systemhaus', description: 'Reputation 75 erreichen.', progress: (s) => [Math.min(75, s.company.reputation), 75] },
  { id: 'revenue', title: 'Sechsstellig', description: '100.000 € Gesamtumsatz erzielen.', progress: (s) => [Math.min(100000, Math.round(s.stats.revenue ?? 0)), 100000] },
  { id: 'coffee', title: 'Koffein-Kernel', description: '25 Kaffee am Vollautomaten.', progress: (s) => [Math.min(25, s.stats.coffees), 25] },
];

export const isUnlocked = (s: GameState, id: string): boolean => s.progress.flags.includes(`ach:${id}`);

let checking = false;

export function checkAchievements(): void {
  if (checking) return;
  const s = gameStore.getState();
  if (s.mode === 'boot' || s.mode === 'menu') return;
  checking = true;
  try {
    for (const a of ACHIEVEMENTS) {
      if (isUnlocked(gameStore.getState(), a.id)) continue;
      const [cur, goal] = a.progress(gameStore.getState());
      if (cur < goal) continue;
      gameStore.getState().setFlag(`ach:${a.id}`);
      notify(a.description, 'success', `Erfolg freigeschaltet: ${a.title}`);
    }
  } finally {
    checking = false;
  }
}
