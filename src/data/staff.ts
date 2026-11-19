import type { SkillId, StaffRole, TraitId } from '@/types/domain';

/**
 * Personal-Stammdaten: Rollen, Fähigkeiten, Eigenschaften, Gehaltsrahmen, Weiterbildungen.
 * Gehälter sind Bruttomonatsgehälter, angelehnt an typische Werte für IT-Fachkräfte
 * in kleinen Systemhäusern (Region Köln, 2026).
 */
export const SKILL_LABEL: Record<SkillId, string> = {
  hardware: 'Hardware',
  network: 'Netzwerk',
  server: 'Server',
  support: 'Kundensupport',
  security: 'IT-Sicherheit',
  projectmanagement: 'Organisation',
};
export const SKILLS: SkillId[] = ['hardware', 'network', 'server', 'support', 'security', 'projectmanagement'];

export interface RoleDef {
  id: StaffRole;
  label: string;
  /** Schwerpunkte (erhalten bei Bewerbern höhere Werte) */
  focus: SkillId[];
  /** Grundgehalt ohne Erfahrung */
  baseSalary: number;
  qualifications: string[];
  description: string;
}

export const ROLES: RoleDef[] = [
  {
    id: 'support',
    label: 'IT-Support (1st/2nd Level)',
    focus: ['support', 'network'],
    baseSalary: 2500,
    qualifications: ['Fachinformatiker/in Systemintegration', 'IT-Systemelektroniker/in', 'Quereinsteiger/in mit Zertifikat'],
    description: 'Nimmt Kundenanfragen an, löst Anwenderprobleme per Fernwartung.',
  },
  {
    id: 'network',
    label: 'Netzwerkadministrator/in',
    focus: ['network', 'security'],
    baseSalary: 3100,
    qualifications: ['Fachinformatiker/in Systemintegration', 'Bachelor Informatik', 'CCNA-zertifiziert'],
    description: 'Plant und betreut Netzwerke, VLANs, Firewalls und WLAN.',
  },
  {
    id: 'sysadmin',
    label: 'Systemadministrator/in',
    focus: ['server', 'security'],
    baseSalary: 3300,
    qualifications: ['Fachinformatiker/in Systemintegration', 'Bachelor Wirtschaftsinformatik', 'Microsoft/Linux-zertifiziert'],
    description: 'Betreut Windows- und Linux-Server, Active Directory, Backup und Virtualisierung.',
  },
  {
    id: 'hardware',
    label: 'IT-Techniker/in Hardware',
    focus: ['hardware', 'support'],
    baseSalary: 2400,
    qualifications: ['IT-Systemelektroniker/in', 'Elektroniker/in für Geräte und Systeme', 'Quereinsteiger/in'],
    description: 'Repariert, baut und prüft PCs und Peripherie.',
  },
  {
    id: 'azubi',
    label: 'Auszubildende/r FISI',
    focus: ['support', 'hardware'],
    baseSalary: 1050,
    qualifications: ['Fachabitur', 'Mittlere Reife', 'Abitur'],
    description: 'Ausbildung zum Fachinformatiker Systemintegration – lernt schnell, braucht Anleitung.',
  },
];

export const roleDef = (id: StaffRole): RoleDef => ROLES.find((r) => r.id === id) ?? ROLES[0];

export interface TraitDef {
  id: TraitId;
  label: string;
  effect: string;
}

export const TRAITS: TraitDef[] = [
  { id: 'schnell', label: 'Schnell', effect: 'Erledigt Aufgaben 20 % schneller.' },
  { id: 'sorgfaeltig', label: 'Sorgfältig', effect: '+8 % Erfolgschance, arbeitet etwas langsamer.' },
  { id: 'kundenfreundlich', label: 'Kundenfreundlich', effect: 'Kunden sind zufriedener (+5 je Ticket).' },
  { id: 'lernbereit', label: 'Lernbereit', effect: 'Fähigkeiten wachsen doppelt so schnell.' },
  { id: 'teamplayer', label: 'Teamplayer', effect: 'Hebt die Zufriedenheit des ganzen Teams leicht an.' },
  { id: 'unzuverlaessig', label: 'Unzuverlässig', effect: '−10 % Erfolgschance.' },
];
export const traitDef = (id: TraitId): TraitDef => TRAITS.find((t) => t.id === id)!;

export const FIRST_NAMES = ['Lena', 'Jonas', 'Aylin', 'Lukas', 'Mia', 'Elias', 'Sara', 'Noah', 'Hannah', 'Mehmet', 'Lea', 'Tim', 'Nina', 'David', 'Laura', 'Finn', 'Zeynep', 'Paul', 'Emma', 'Ben', 'Sofia', 'Jan', 'Marie', 'Kevin', 'Julia', 'Can'];
export const LAST_NAMES = ['Becker', 'Yıldız', 'Schneider', 'Wagner', 'Nowak', 'Hoffmann', 'Krüger', 'Öztürk', 'Schulte', 'Weber', 'Lange', 'Peters', 'Klein', 'Fischer', 'Brandt', 'Arslan', 'Vogel', 'Richter', 'Kaiser', 'Jansen'];
export const SHIRTS = ['#3b6fb6', '#2f8f6a', '#9a4b8c', '#b5653a', '#4a5568', '#c0a040', '#8a3b3b', '#3a8a9a'];

/** Kosten für Arbeitsplatz-Ausstattung, Lizenzen und Einarbeitung */
export const ONBOARDING_COST = 800;
/** Stellenanzeige in einem Jobportal */
export const JOB_AD_COST = 250;
/** Arbeitgeberanteil Sozialversicherung (Renten-, Kranken-, Pflege-, Arbeitslosen-, Unfallversicherung, Umlagen) */
export const EMPLOYER_RATE = 0.21;
/** Probezeit in Tagen */
export const PROBATION_DAYS = 30;

export interface TrainingDef {
  id: string;
  label: string;
  skill: SkillId;
  cost: number;
  days: number;
  gain: number;
}

export const TRAININGS: TrainingDef[] = [
  { id: 'ccna', label: 'Netzwerk-Zertifizierung (CCNA-Kurs)', skill: 'network', cost: 1400, days: 3, gain: 15 },
  { id: 'ms-server', label: 'Windows Server & Active Directory', skill: 'server', cost: 1200, days: 3, gain: 15 },
  { id: 'linux', label: 'Linux-Administration (LPIC-1-Kurs)', skill: 'server', cost: 1100, days: 3, gain: 12 },
  { id: 'security', label: 'IT-Sicherheit & Datenschutz', skill: 'security', cost: 900, days: 2, gain: 12 },
  { id: 'itil', label: 'ITIL 4 Foundation (Service-Management)', skill: 'projectmanagement', cost: 800, days: 2, gain: 12 },
  { id: 'support', label: 'Kommunikation im Kundensupport', skill: 'support', cost: 450, days: 1, gain: 10 },
  { id: 'hardware', label: 'Hardware-Diagnose & Reparatur', skill: 'hardware', cost: 500, days: 1, gain: 10 },
];

/** Marktübliches Gehalt für Rolle, Fähigkeiten und Erfahrung */
export function marketSalary(role: StaffRole, skills: Partial<Record<SkillId, number>>, experience: number): number {
  const def = roleDef(role);
  if (role === 'azubi') return def.baseSalary;
  const focus = def.focus.reduce((a, k) => a + (skills[k] ?? 0), 0) / def.focus.length;
  return Math.round((def.baseSalary + Math.max(0, focus - 40) * 18 + experience * 70) / 50) * 50;
}

/** Stundensatz (netto, €) – Ausgangswert und erlaubter Bereich */
export const BASE_RATE = 65;
export const RATE_RANGE = { min: 45, max: 95, step: 5 };
