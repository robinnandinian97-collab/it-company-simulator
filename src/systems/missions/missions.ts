import { gameStore, type GameState } from '@/state/gameStore';
import { MAILS } from '@/data/mails';
import { notify } from '@/core/events';
import { audit } from '@/systems/server/security';

/**
 * Einstiegsmissionen (Tutorial). Jede Mission prüft ihren Abschluss anhand
 * des Spielzustands. Später kommen hier Kunden- und Projektmissionen hinzu.
 */
export interface Mission {
  id: string;
  title: string;
  description: string;
  xp: number;
  reputation: number;
  isDone(s: GameState): boolean;
  /** Fortschrittstext, z. B. "3/5" */
  progress?(s: GameState): string;
}


export const MAIN_ROOMS = ['reception', 'office', 'workshop', 'netlab', 'serverroom'];

export const MISSIONS: Mission[] = [
  {
    id: 'login',
    title: 'Am Arbeitsplatz anmelden',
    description: 'Geh ins Hauptbüro und benutze deinen Computer am Fenster.',
    xp: 25,
    reputation: 1,
    isDone: (s) => s.progress.flags.includes('login'),
  },
  {
    id: 'mails',
    title: 'Posteingang lesen',
    description: 'Öffne alle E-Mails in der Mail-App deines Computers.',
    xp: 25,
    reputation: 1,
    isDone: (s) => MAILS.every((m) => s.readMails.includes(m.id)),
    progress: (s) => `${MAILS.filter((m) => s.readMails.includes(m.id)).length}/${MAILS.length}`,
  },
  {
    id: 'ping',
    title: 'Netzwerkverbindung prüfen',
    description: 'Pinge im Terminal den Server SRV-01 an (z. B. "ping srv-01").',
    xp: 40,
    reputation: 2,
    isDone: (s) => s.progress.flags.includes('ping-srv'),
  },
  {
    id: 'explore',
    title: 'Firma erkunden',
    description: 'Besuche Empfang, Hauptbüro, Werkstatt, Netzwerk-Labor und Serverraum.',
    xp: 50,
    reputation: 2,
    isDone: (s) => MAIN_ROOMS.every((r) => s.progress.visitedRooms.includes(r)),
    progress: (s) => `${MAIN_ROOMS.filter((r) => s.progress.visitedRooms.includes(r)).length}/${MAIN_ROOMS.length}`,
  },
  {
    id: 'serverroom',
    title: 'Zutritt zum Serverraum',
    description: 'Halte deine Zugangskarte an den Leser neben der Serverraumtür.',
    xp: 30,
    reputation: 1,
    isDone: (s) => s.progress.flags.includes('serverroom-unlocked'),
  },
  {
    id: 'hardware',
    title: 'Hardware begutachten',
    description: 'Untersuche in der Werkstatt mindestens drei Komponenten.',
    xp: 30,
    reputation: 1,
    isDone: (s) => s.progress.inspected.filter((i) => i.startsWith('hw:')).length >= 3,
    progress: (s) => `${Math.min(3, s.progress.inspected.filter((i) => i.startsWith('hw:')).length)}/3`,
  },
  // ---------- Phase 2: Werkstatt in Betrieb nehmen ----------
  {
    id: 'delivery',
    title: 'Wareneingang',
    description: 'Ab 09:30 Uhr steht am Empfang eine Lieferung. Trag sie in die Werkstatt und lagere sie am Ersatzteillager ein.',
    xp: 60,
    reputation: 2,
    isDone: (s) => s.progress.flags.includes('delivery-stored'),
    progress: (s) => (s.progress.flags.includes('delivery-arrived') ? 'eingetroffen' : 'noch unterwegs'),
  },
  {
    id: 'ramtest',
    title: 'Defekt finden',
    description: 'Leg das gebrauchte DDR4-Modul auf den gelben Prüfstand und starte am Diagnose-PC den Speichertest.',
    xp: 80,
    reputation: 3,
    isDone: (s) => s.progress.flags.includes('tested:ram-ddr4-8'),
  },
  // ---------- Phase 4: PC-Building ----------
  {
    id: 'firstpc',
    title: 'Den ersten PC bauen',
    description: 'Bestelle fehlende Teile (Firmenmenü → Großhandel) und baue am Montageplatz in der Werkstatt einen PC – vom Einbau bis zum bestandenen Funktionstest.',
    xp: 150,
    reputation: 4,
    isDone: (s) => s.builtPcs.length > 0 || s.tickets.some((t) => t.kind === 'build' && t.status === 'geloest'),
    progress: (s) => (s.pcBuild ? 'in Arbeit' : 'nicht begonnen'),
  },
  // ---------- Phase 5: Kundenaufträge ----------
  {
    id: 'firstticket',
    title: 'Erster Kundenauftrag',
    description: 'Nimm im Firmenmenü (Tab → Aufträge) oder in der Ticket-App eine Anfrage an, löse das Problem und schließe das Ticket mit Rechnung ab.',
    xp: 80,
    reputation: 3,
    isDone: (s) => s.tickets.some((t) => t.status === 'geloest'),
  },
  {
    id: 'remotefix',
    title: 'Fernwartung meistern',
    description: 'Löse einen Fernwartungsfall am Arbeitsplatz-PC (NexOS → Fernwartung) und dokumentiere die Ursache.',
    xp: 80,
    reputation: 3,
    isDone: (s) => s.tickets.some((t) => t.kind === 'remote' && t.status === 'geloest'),
  },
  // ---------- Phase 6: Netzwerk-Labor ----------
  {
    id: 'netlab-first',
    title: 'Erstes Netzwerk im Labor',
    description: 'Öffne im Netzwerk-Labor den Laptop auf dem Labortisch und löse die erste Übung („Das erste Netzwerk“).',
    xp: 50,
    reputation: 1,
    isDone: (s) => s.lab.done.length > 0,
  },
  {
    id: 'netlab-pro',
    title: 'Netzwerk-Profi',
    description: 'Löse fünf Übungen im Netzwerk-Labor – bis hin zu DHCP, Internetzugang und DNS.',
    xp: 150,
    reputation: 4,
    isDone: (s) => s.lab.done.filter((d) => d.startsWith('ex-')).length >= 5,
    progress: (s) => `${Math.min(5, s.lab.done.filter((d) => d.startsWith('ex-')).length)}/5`,
  },
  // ---------- Phase 7: Serveradministration ----------
  {
    id: 'server-first',
    title: 'Erste Schritte als Admin',
    description: 'Öffne im Serverraum die Monitoring-Konsole (E → Server-Manager) oder NexOS → Serververwaltung und löse eine Server-Übung.',
    xp: 60,
    reputation: 1,
    isDone: (s) => s.srv.done.length > 0,
  },
  {
    id: 'server-pro',
    title: 'Systemadministrator',
    description: 'Löse fünf Übungen im Server-Manager – Active Directory, Rechte, Gruppenrichtlinien, Backup, Linux …',
    xp: 160,
    reputation: 4,
    isDone: (s) => s.srv.done.filter((d) => d.startsWith('srv-')).length >= 5,
    progress: (s) => `${Math.min(5, s.srv.done.filter((d) => d.startsWith('srv-')).length)}/5`,
  },
  // ---------- Phase 8: Mitarbeiter & Wirtschaft ----------
  {
    id: 'first-hire',
    title: 'Das erste Teammitglied',
    description: 'Schalte im Firmenmenü (Tab → Mitarbeiter) eine Stellenanzeige oder prüfe Initiativbewerbungen, führe ein Gespräch und stelle jemanden ein.',
    xp: 80,
    reputation: 2,
    isDone: (s) => s.progress.flags.includes('first-hire'),
  },
  {
    id: 'delegate',
    title: 'Delegieren lernen',
    description: 'Lass einen Mitarbeiter ein Ticket selbstständig lösen – per „Übergeben“ im Ticket oder automatisch.',
    xp: 100,
    reputation: 2,
    isDone: (s) => s.progress.flags.includes('delegated-done'),
  },
  {
    id: 'contract',
    title: 'Planbare Einnahmen',
    description: 'Schließe mit einem zufriedenen Kunden einen Wartungsvertrag ab (Firmenmenü → Kunden).',
    xp: 100,
    reputation: 3,
    isDone: (s) => s.progress.flags.includes('contract-signed'),
  },
  {
    id: 'profit-month',
    title: 'Schwarze Zahlen',
    description: 'Beende einen Monat mit Gewinn (Monatsabschluss nach Tag 30).',
    xp: 150,
    reputation: 4,
    isDone: (s) => s.progress.flags.includes('profit-month'),
  },
  // ---------- Phase 9: Cybersecurity ----------
  {
    id: 'security-first',
    title: 'Blue Team',
    description: 'Löse im Server-Manager eine Sicherheitsübung (Übungen 11–15: Audit, Brute Force, Phishing, Ransomware, Linux-Einbruch).',
    xp: 80,
    reputation: 2,
    isDone: (s) => s.srv.done.some((d) => d.startsWith('srv-sec-')),
  },
  {
    id: 'own-audit',
    title: 'Selbst gut geschützt',
    description: 'Bringe die eigene Firma im Sicherheitsaudit auf mindestens 75 Punkte (Server-Manager → Eigene Server → Sicherheit).',
    xp: 150,
    reputation: 4,
    isDone: (s) => !!s.srv.own && audit(s.srv.own).score >= 75,
  },
  {
    id: 'incident-handled',
    title: 'Vorfall gemeistert',
    description: 'Bewältige einen echten Sicherheitsvorfall in deiner Firma selbst und schließe ihn ab.',
    xp: 120,
    reputation: 3,
    isDone: (s) => s.progress.flags.includes('incident-handled'),
  },
];

export function currentMission(s: GameState): Mission | null {
  return MISSIONS.find((m) => !s.completedMissions.includes(m.id)) ?? null;
}

let checking = false;

/** Prüft alle Missionen und vergibt Belohnungen für neu erfüllte. */
export function checkMissions(): void {
  if (checking) return;
  checking = true;
  try {
    const s = gameStore.getState();
    if (s.mode === 'boot' || s.mode === 'menu') return;
    for (const mission of MISSIONS) {
      if (s.completedMissions.includes(mission.id)) continue;
      if (!mission.isDone(gameStore.getState())) continue;
      if (gameStore.getState().completeMission(mission.id)) {
        gameStore.getState().addXp(mission.xp);
        gameStore.getState().addReputation(mission.reputation);
        notify(`+${mission.xp} XP · +${mission.reputation} Reputation`, 'success', `Ziel erreicht: ${mission.title}`);
      }
    }
    const done = MISSIONS.every((m) => gameStore.getState().completedMissions.includes(m.id));
    if (done && gameStore.getState().completeMission('tutorial-complete')) {
      notify('Alle Einstiegsziele erledigt. Dein Systemhaus ist startklar!', 'success', 'Einarbeitung abgeschlossen');
    }
  } finally {
    checking = false;
  }
}
