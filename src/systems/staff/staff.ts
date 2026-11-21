import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney, uid } from '@/core/format';
import type { Candidate, Difficulty, Employee, SkillId, StaffRole, Ticket, TicketKind, TraitId } from '@/types/domain';
import { FIRST_NAMES, JOB_AD_COST, LAST_NAMES, ONBOARDING_COST, PROBATION_DAYS, ROLES, SHIRTS, SKILLS, SKILL_LABEL, TRAININGS, TRAITS, marketSalary, roleDef } from '@/data/staff';
import { employerCost, proRataGross, monthOfDay } from '@/systems/economy/finance';
import { absNow, closeTicket, customerOf } from '@/systems/tickets/tickets';
import { scenarioById } from '@/systems/tickets/scenarios';
import { alerts, diskCleanup, linuxDiskPct, pruneTarget, runBackup } from '@/systems/server/logic';
import { ownEnv } from '@/systems/server/tasks';
import type { ServerEnv } from '@/systems/server/model';
import { EMPLOYER_RATE } from '@/data/staff';
import { dailySecurity } from '@/systems/server/incidents';
import { extraDesks, seatIds, trainingMods } from '@/systems/company/expansion';

/**
 * Personalsystem: Bewerbermarkt, Einstellung und Kündigung, Zufriedenheit,
 * Weiterbildung, Delegation von Tickets und IT-Betrieb der eigenen Server.
 */
// zur Laufzeit nachschlagen (nicht beim Laden merken) – der Spielkern spielt Zufallszahlen nach, siehe src/net/hybrid.ts
const rnd = () => Math.random();
const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
const clamp = (v: number, a = 0, b = 100): number => Math.max(a, Math.min(b, v));
const st = (): GameState => gameStore.getState();

export const SEATS = 4;
/** Plätze nach Unternehmensstufe (Stufe 1: 1 Mitarbeiter … Stufe 4: 4) */
/** Arbeitsplätze im Hauptbüro (4) plus aufgestellte Arbeitsplätze im Mitarbeiterbüro; Stufe begrenzt weiterhin */
export const maxStaff = (s: GameState = st()): number => Math.min(SEATS + extraDesks(s), s.company.level + extraDesks(s));

// ---------------------------------------------------------------- Bewerber
export function generateCandidate(role: StaffRole, day: number): Candidate {
  const def = roleDef(role);
  const azubi = role === 'azubi';
  const skills: Partial<Record<SkillId, number>> = {};
  for (const k of SKILLS) {
    const focus = def.focus.includes(k);
    const v = azubi ? (focus ? 15 + rnd() * 20 : 5 + rnd() * 15) : focus ? 35 + rnd() * 45 : 8 + rnd() * 35;
    skills[k] = Math.round(v);
  }
  const traits: TraitId[] = [];
  const pool = TRAITS.filter((t) => t.id !== 'unzuverlaessig');
  traits.push(pick(pool).id);
  if (rnd() < 0.45) {
    const t2 = pick(pool).id;
    if (!traits.includes(t2)) traits.push(t2);
  }
  if (rnd() < 0.15) traits.push('unzuverlaessig');
  const experience = azubi ? 0 : Math.floor(rnd() * 11);
  const salary = azubi ? def.baseSalary : Math.round((marketSalary(role, skills, experience) * (0.92 + rnd() * 0.2)) / 50) * 50;
  return {
    id: uid('cand'),
    name: `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
    roleId: role,
    skills,
    traits,
    qualification: pick(def.qualifications),
    experience,
    salary,
    expiresDay: day + 10,
    interviewed: false,
    shirt: pick(SHIRTS),
  };
}

/** Fähigkeit vor dem Gespräch nur als Spanne bekannt */
export function skillRange(v: number): string {
  const lo = Math.max(0, Math.floor((v - 15) / 5) * 5);
  return `${lo}–${Math.min(100, lo + 30)}`;
}

export function postJobAd(role: StaffRole): string | null {
  const s = st();
  if (s.company.money < JOB_AD_COST) return 'Nicht genug Kapital für die Stellenanzeige.';
  s.addTransaction(-JOB_AD_COST, `Stellenanzeige: ${roleDef(role).label}`, 'staff');
  const list = [0, 1, 2].map(() => generateCandidate(role, s.time.day));
  s.updateStaff((x) => void x.candidates.push(...list));
  notify(`${list.length} Bewerbungen für „${roleDef(role).label}“ sind eingegangen.`, 'info', 'Stellenanzeige');
  return null;
}

export function interview(id: string): string | null {
  const s = st();
  const c = s.staff.candidates.find((x) => x.id === id);
  if (!c) return 'Bewerbung nicht mehr verfügbar.';
  if (c.interviewed) return null;
  s.advanceMinutes(60);
  s.updateStaff((x) => void (x.candidates.find((y) => y.id === id)!.interviewed = true));
  return null;
}

/** Anmeldename aus dem Namen: vorname.nachname, Umlaute umschreiben */
export function samFor(name: string): string {
  const map: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', ı: 'i', ş: 's', ç: 'c', ğ: 'g' };
  const [first, ...rest] = name.toLowerCase().split(' ');
  const clean = (x: string) => x.replace(/[äöüßışçğ]/g, (ch) => map[ch] ?? '').replace(/[^a-z]/g, '');
  return `${clean(first).charAt(0)}.${clean(rest.join(''))}`;
}

function ensureOwn(): ServerEnv {
  const s = st();
  if (!s.srv.own) s.updateSrv((srv) => void (srv.own = ownEnv(s.company.name)));
  return st().srv.own!;
}

export function hire(id: string): string | null {
  const s = st();
  const c = s.staff.candidates.find((x) => x.id === id);
  if (!c) return 'Bewerbung nicht mehr verfügbar.';
  if (s.company.employees.length >= maxStaff(s)) return `Auf Unternehmensstufe ${s.company.level} kannst du höchstens ${maxStaff(s)} Mitarbeiter beschäftigen.`;
  if (s.company.money < ONBOARDING_COST) return `Für Ausstattung und Einarbeitung brauchst du ${formatMoney(ONBOARDING_COST)}.`;
  const used = new Set(s.company.employees.map((e) => e.seat));
  const seat = seatIds(s).find((n) => !used.has(n)) ?? 0;
  const def = roleDef(c.roleId);
  const e: Employee = {
    id: uid('emp'),
    name: c.name,
    role: def.label,
    roleId: c.roleId,
    salaryPerMonth: c.salary,
    skills: { ...c.skills },
    traits: [...c.traits],
    qualification: c.qualification,
    experience: c.experience,
    hiredDay: s.time.day,
    morale: 72,
    duty: 'tickets',
    autoAssign: true,
    seat,
    shirt: c.shirt,
    task: null,
    training: null,
    stats: { done: 0, failed: 0 },
  };
  s.updateEmployees((list) => void list.push(e));
  s.updateStaff((x) => void (x.candidates = x.candidates.filter((y) => y.id !== id)));
  s.addTransaction(-ONBOARDING_COST, `Onboarding ${c.name} (Arbeitsplatz, Lizenzen, Einarbeitung)`, 'staff');
  // Benutzerkonto in der eigenen Domäne anlegen
  const env = ensureOwn();
  const sam = samFor(c.name);
  s.updateSrv((srv) => {
    const own = srv.own!;
    if (!own.groups.some((g) => g.name === 'GG-Technik')) own.groups.push({ name: 'GG-Technik', description: 'Globale Gruppe Technik', nested: [] });
    if (!own.users.some((u) => u.sam === sam)) own.users.push({ sam, name: c.name, ou: c.roleId === 'sysadmin' ? 'IT-Admins' : 'Mitarbeiter', enabled: true, locked: false, mustChangePw: true, groups: ['GG-Technik'] });
  });
  void env;
  sound('success');
  notify(`${c.name} beginnt als ${def.label} an Platz ${seat + 1}. Konto ${sam} wurde in firma.local angelegt.`, 'success', 'Neue/r Mitarbeiter/in');
  s.setFlag('first-hire');
  return null;
}

function disableAccount(name: string): void {
  const sam = samFor(name);
  st().updateSrv((srv) => {
    const u = srv.own?.users.find((x) => x.sam === sam);
    if (u) u.enabled = false;
  });
}

function releaseTask(e: Employee): void {
  if (!e.task) return;
  const tid = e.task.ticketId;
  st().updateTicket(tid, (t) => void delete t.assignee);
}

/** Restgehalt des laufenden Monats bis heute (anteilig, mit AG-Anteil) */
function payUntilToday(e: Employee, label: string): number {
  const s = st();
  const gross = proRataGross(e, monthOfDay(s.time.day), s.time.day);
  if (gross > 0) {
    s.addTransaction(-gross, `${label} ${e.name} (anteilig Monat ${monthOfDay(s.time.day)})`, 'salary');
    s.addTransaction(-Math.round(gross * EMPLOYER_RATE * 100) / 100, `AG-Anteil Sozialversicherung ${e.name}`, 'staff');
  }
  return gross;
}

/** Kündigung durch den Arbeitgeber: Probezeit 2 Wochen, danach 4 Wochen Frist (mit Freistellung) */
export function noticeTerms(e: Employee, day = st().time.day): { probation: boolean; weeks: number; cost: number } {
  const probation = day - e.hiredDay < PROBATION_DAYS;
  const weeks = probation ? 2 : 4;
  return { probation, weeks, cost: Math.round(employerCost(e.salaryPerMonth) * (weeks * 7) / 30) };
}

export function dismiss(id: string): string | null {
  const s = st();
  const e = s.company.employees.find((x) => x.id === id);
  if (!e) return 'Mitarbeiter nicht gefunden.';
  const terms = noticeTerms(e);
  releaseTask(e);
  payUntilToday(e, 'Gehalt');
  s.addTransaction(-terms.cost, `Gehalt während Kündigungsfrist (${terms.weeks} Wochen, freigestellt) – ${e.name}`, 'salary');
  s.updateEmployees((list) => {
    const rest = list.filter((x) => x.id !== id);
    for (const o of rest) o.morale = clamp(o.morale - 6);
    return rest;
  });
  disableAccount(e.name);
  notify(`${e.name} wurde gekündigt (${terms.probation ? 'in der Probezeit, ' : ''}${terms.weeks} Wochen Frist). Das Konto wurde deaktiviert. Das Team ist verunsichert.`, 'warning', 'Kündigung');
  return null;
}

// ---------------------------------------------------------------- Führung
export function moraleTarget(e: Employee, s: GameState = st()): number {
  const fair = e.salaryPerMonth / Math.max(1, marketSalary(e.roleId, e.skills, e.experience));
  const team = s.company.employees.filter((o) => o.id !== e.id && o.traits.includes('teamplayer')).length * 4;
  const coffee = s.upgrades.includes('coffee-premium') ? 5 : 0;
  return clamp(58 + (fair - 1) * 120 + team + coffee, 10, 95);
}

export function talk(id: string): string {
  const s = st();
  const e = s.company.employees.find((x) => x.id === id);
  if (!e) return '';
  const first = e.name.split(' ')[0];
  if (e.lastTalkDay === s.time.day) return `${first}: „Wir hatten heute schon ein Gespräch – ich mache mal weiter.“`;
  const fair = e.salaryPerMonth / marketSalary(e.roleId, e.skills, e.experience);
  s.updateEmployees((list) => {
    const x = list.find((y) => y.id === id)!;
    x.morale = clamp(x.morale + 6);
    x.lastTalkDay = s.time.day;
  });
  const m = e.morale;
  if (e.leavingDay) return `${first}: „Ich habe mich entschieden zu gehen. Vielleicht, wenn sich beim Gehalt etwas tut …“`;
  if (fair < 0.9) return `${first}: „Die Arbeit macht Spaß, aber ehrlich gesagt verdient man woanders deutlich mehr.“`;
  if (m >= 75) return `${first}: „Läuft richtig gut! Danke für das Vertrauen.“`;
  if (m >= 50) return `${first}: „Alles in Ordnung. Ein bisschen mehr Abwechslung wäre schön – vielleicht eine Weiterbildung?“`;
  return `${first}: „Ich bin gerade ziemlich unzufrieden. Danke, dass Sie fragen.“`;
}

export function raise(id: string, pct: number): string | null {
  const s = st();
  const e = s.company.employees.find((x) => x.id === id);
  if (!e) return 'Mitarbeiter nicht gefunden.';
  if (e.roleId === 'azubi') return 'Die Ausbildungsvergütung ist tariflich festgelegt (für die Übung fix).';
  const next = Math.round((e.salaryPerMonth * (1 + pct / 100)) / 50) * 50;
  s.updateEmployees((list) => {
    const x = list.find((y) => y.id === id)!;
    x.salaryPerMonth = next;
    x.morale = clamp(x.morale + pct * 1.6);
    if (x.leavingDay && x.morale >= 45) delete x.leavingDay;
  });
  notify(`${e.name} verdient jetzt ${formatMoney(next)} brutto (Arbeitgeberkosten ${formatMoney(employerCost(next))}).`, 'success', 'Gehaltserhöhung');
  return null;
}

export function startTraining(id: string, trainingId: string): string | null {
  const s = st();
  const e = s.company.employees.find((x) => x.id === id);
  const t = TRAININGS.find((x) => x.id === trainingId);
  if (!e || !t) return 'Weiterbildung nicht verfügbar.';
  if (e.task) return `${e.name} bearbeitet gerade ein Ticket.`;
  if (e.training) return `${e.name} ist bereits auf Weiterbildung.`;
  // Schulungsraum: günstiger und ggf. einen Tag kürzer
  const mods = trainingMods(s);
  const cost = Math.round(t.cost * mods.costFactor);
  const days = Math.max(1, t.days - mods.dayReduction);
  if (s.company.money < cost) return 'Nicht genug Kapital.';
  s.addTransaction(-cost, `Weiterbildung „${t.label}“ – ${e.name}${cost < t.cost ? ' (Schulungsraum)' : ''}`, 'staff');
  s.updateEmployees((list) => {
    const x = list.find((y) => y.id === id)!;
    x.training = { id: t.id, until: absNow(s) + days * 1440 };
    x.morale = clamp(x.morale + 8);
  });
  notify(`${e.name} ist ${days} Tag(e) auf Weiterbildung.`, 'info', 'Weiterbildung');
  return null;
}

export function setDuty(id: string, duty: Employee['duty']): void {
  st().updateEmployees((list) => void (list.find((y) => y.id === id)!.duty = duty));
}
export function setAuto(id: string, auto: boolean): void {
  st().updateEmployees((list) => void (list.find((y) => y.id === id)!.autoAssign = auto));
}

// ---------------------------------------------------------------- Delegation
export const DELEGABLE: TicketKind[] = ['remote', 'server', 'lab'];
const REQ: Record<Difficulty, number> = { einfach: 20, mittel: 40, schwer: 60, experte: 75 };
const BASE_MIN: Record<Difficulty, number> = { einfach: 90, mittel: 180, schwer: 300, experte: 420 };

export function relevantSkill(e: Employee, kind: TicketKind): { value: number; main: SkillId } {
  const k = e.skills;
  if (kind === 'server') return { value: 0.75 * (k.server ?? 0) + 0.25 * (k.security ?? 0), main: 'server' };
  if (kind === 'lab') return { value: 0.8 * (k.network ?? 0) + 0.2 * (k.security ?? 0), main: 'network' };
  return { value: 0.6 * (k.support ?? 0) + 0.4 * (k.network ?? 0), main: 'support' };
}

/** Eigene Infrastruktur gestört (kritischer Alarm auf SRV-01) → Mitarbeiter arbeiten langsamer */
export function infraPenalty(s: GameState = st()): boolean {
  return !!s.srv.own && alerts(s.srv.own).some((a) => a.severity === 'kritisch' && a.source === 'SRV-01');
}

export function estimate(e: Employee, t: Ticket, s: GameState = st()): { minutes: number; chance: number } {
  const sk = relevantSkill(e, t.kind).value;
  let chance = 0.6 + (sk - REQ[t.difficulty]) * 0.012;
  if (e.traits.includes('sorgfaeltig')) chance += 0.08;
  if (e.traits.includes('unzuverlaessig')) chance -= 0.1;
  if (e.morale < 35) chance -= 0.08;
  chance = Math.max(0.1, Math.min(0.97, chance));
  let minutes = BASE_MIN[t.difficulty] * (1.5 - sk / 100);
  if (e.traits.includes('schnell')) minutes *= 0.8;
  if (e.traits.includes('sorgfaeltig')) minutes *= 1.1;
  if (e.morale < 35) minutes *= 1.25;
  if (infraPenalty(s)) minutes *= 1.2;
  return { minutes: Math.max(30, Math.round(minutes)), chance: Math.round(chance * 100) / 100 };
}

export const isAvailable = (e: Employee): boolean => !e.task && !e.training;

export function delegate(ticketId: string, empId: string): string | null {
  const s = st();
  const t = s.tickets.find((x) => x.id === ticketId);
  const e = s.company.employees.find((x) => x.id === empId);
  if (!t || !e) return 'Ticket oder Mitarbeiter nicht gefunden.';
  if (!DELEGABLE.includes(t.kind)) return 'Dieser Auftragstyp erfordert deine Arbeit vor Ort (Werkstatt/Montage).';
  if (t.solved || (t.status !== 'offen' && t.status !== 'in_bearbeitung')) return 'Das Ticket kann nicht mehr übergeben werden.';
  if (t.assignee) return 'Das Ticket wird bereits bearbeitet.';
  if (!isAvailable(e)) return `${e.name} ist gerade nicht verfügbar.`;
  const est = estimate(e, t, s);
  const now = absNow(s);
  // Laufende Kundenprojekte des Spielers für dieses Ticket freigeben
  if (s.lab.project?.ticketId === t.id) s.updateLab((lab) => void (lab.project = null));
  if (s.srv.project?.ticketId === t.id) s.updateSrv((srv) => void (srv.project = null));
  s.updateTicket(t.id, (x) => {
    x.status = 'in_bearbeitung';
    x.assignee = e.id;
  });
  s.updateEmployees((list) => void (list.find((y) => y.id === e.id)!.task = { ticketId: t.id, start: now, end: now + est.minutes, chance: est.chance }));
  notify(`${e.name} übernimmt ${t.number} · fertig gegen ${formatClock((now + est.minutes) % 1440)} · Erfolgschance ${Math.round(est.chance * 100)} %`, 'info', 'Ticket delegiert');
  return null;
}

function finishTask(e: Employee): void {
  const s = st();
  const task = e.task!;
  const t = s.tickets.find((x) => x.id === task.ticketId);
  const success = rnd() < task.chance;
  const learn = e.traits.includes('lernbereit') ? 2 : 1;
  const main = t ? relevantSkill(e, t.kind).main : 'support';
  s.updateEmployees((list) => {
    const x = list.find((y) => y.id === e.id)!;
    x.task = null;
    if (success) {
      x.stats.done++;
      x.skills[main] = clamp((x.skills[main] ?? 0) + (2 + Math.round(rnd() * 2)) * learn * (x.roleId === 'azubi' ? 1.5 : 1));
      x.morale = clamp(x.morale + 2);
    } else {
      x.stats.failed++;
      x.skills[main] = clamp((x.skills[main] ?? 0) + learn);
      x.morale = clamp(x.morale - 4);
    }
  });
  if (!t || t.status !== 'in_bearbeitung') return;
  if (success) {
    const sc = scenarioById(t.scenario);
    s.updateTicket(t.id, (x) => {
      x.solved = true;
      x.closedBy = e.id;
      delete x.assignee;
    });
    closeTicket(t.id, sc?.correctCause ?? null);
    if (e.traits.includes('kundenfreundlich')) {
      const cid = customerOf(t).id;
      gameStore.setState((state) => {
        const cur = state.customers[cid];
        return cur ? { customers: { ...state.customers, [cid]: { ...cur, satisfaction: clamp(cur.satisfaction + 5) } } } : {};
      });
    }
    gameStore.getState().setFlag('delegated-done');
    notify(`${e.name} hat ${t.number} gelöst, dokumentiert und abgerechnet.`, 'success', 'Mitarbeiter');
  } else {
    s.updateTicket(t.id, (x) => {
      delete x.assignee;
      x.escalated = true;
    });
    notify(`${e.name} kommt bei ${t.number} nicht weiter und gibt das Ticket an dich zurück (Eskalation).`, 'warning', 'Mitarbeiter');
  }
}

const PRIO_ORDER = { kritisch: 0, hoch: 1, normal: 2, niedrig: 3 };

/** Freie Mitarbeiter mit „selbstständig“ nehmen passende neue Anfragen an */
function autoAssign(now: number): void {
  const minute = now % 1440;
  if (minute < 8 * 60 || minute >= 18 * 60) return;
  const open = st()
    .tickets.filter((t) => t.status === 'offen' && DELEGABLE.includes(t.kind) && !t.assignee && !t.escalated)
    .sort((a, b) => PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority] || a.deadline - b.deadline);
  for (const t of open) {
    const s = st();
    // Jedes Ticket geht an die freie Person mit der besten Erfolgschance (mindestens 50 %)
    const best = s.company.employees
      .filter((e) => isAvailable(e) && e.duty === 'tickets' && e.autoAssign && !e.leavingDay)
      .map((e) => ({ e, chance: estimate(e, t, s).chance }))
      .filter((x) => x.chance >= 0.5)
      .sort((a, b) => b.chance - a.chance)[0];
    if (best) delegate(t.id, best.e.id);
  }
}

// ---------------------------------------------------------------- Tagesablauf
/** Eigene IT altert: temporäre Dateien, Logs, gelegentlich hängende Dienste, Sicherungen laufen nach Plan */
function dailyOwnIt(day: number, report: boolean): string[] {
  const done: string[] = [];
  const s = st();
  if (!s.srv.own) return done;
  const ops = s.company.employees.filter((e) => e.duty === 'betrieb' && !e.training && !e.leavingDay);
  s.updateSrv((srv) => {
    const env = srv.own!;
    const win = env.servers.find((x) => x.name === 'SRV-01');
    if (win) {
      const c = win.disks[0];
      c.usedGb = Math.min(c.sizeGb, c.usedGb + 3);
      c.tempGb = (c.tempGb ?? 0) + 3;
      if (rnd() < 0.12) {
        const sp = win.services.find((x) => x.name === 'Spooler');
        if (sp) sp.running = false;
      }
    }
    const lx = env.linux['LNX-01'];
    const syslog = lx?.files.find((f) => f.path === '/var/log/syslog');
    if (syslog) syslog.sizeMb += 350;
    if (rnd() < 0.06) {
      const u = env.users.filter((x) => x.enabled && x.sam !== 'administrator');
      if (u.length) u[Math.floor(rnd() * u.length)].locked = true;
    }
    // geplante Sicherungen (alte Sicherungen werden gemäß Aufbewahrung automatisch entfernt)
    for (const j of env.backup.jobs.filter((x) => x.enabled && (x.schedule === 'täglich' || day % 7 === 0))) {
      const t = env.backup.targets.find((x) => x.name === j.target);
      if (t && t.usedGb > t.capacityGb * 0.8 && j.retentionDays <= 30) pruneTarget(env, t.name);
      runBackup(env, j.id, day * 1440);
    }
    if (!ops.length) return;
    // IT-Betrieb durch Mitarbeiter
    const skill = Math.max(...ops.map((e) => e.skills.server ?? 0));
    for (const srvx of env.servers) {
      if (srvx.os === 'windows') {
        if (srvx.disks.some((d) => (d.tempGb ?? 0) >= 5) && diskCleanup(srvx) > 0) done.push(`Datenträgerbereinigung ${srvx.name}`);
        for (const x of srvx.services) if (!x.running) { x.running = true; done.push(`Dienst ${x.name} auf ${srvx.name} gestartet`); }
      }
    }
    if (lx && linuxDiskPct(lx) >= 70 && skill >= 30 && syslog) {
      syslog.sizeMb = 20;
      done.push('Logrotation auf LNX-01');
    }
    for (const u of env.users) if (u.locked) { u.locked = false; done.push(`Konto ${u.sam} entsperrt`); }
    for (const j of env.backup.jobs) if (j.enabled && j.lastResult === 'fehler') {
      const t = env.backup.targets.find((x) => x.name === j.target);
      if (t) pruneTarget(env, t.name);
      if (runBackup(env, j.id, day * 1440).ok) done.push(`Sicherung „${j.name}“ nachgeholt`);
    }
  });
  if (!report) return done;
  if (ops.length && done.length) notify(`${ops.map((e) => e.name.split(' ')[0]).join(', ')}: ${done.slice(0, 4).join(' · ')}${done.length > 4 ? ` · +${done.length - 4} weitere` : ''}`, 'info', 'IT-Betrieb');
  const crit = alerts(st().srv.own!).filter((a) => a.severity === 'kritisch');
  if (crit.length) notify(`${crit[0].source}: ${crit[0].text}${crit.length > 1 ? ` (+${crit.length - 1})` : ''}. Behebe es im Server-Manager oder setze jemanden im IT-Betrieb ein.`, 'error', 'Eigene IT gestört');
  return done;
}

function dailyStaff(day: number, report: boolean): void {
  const s = st();
  // Bewerbungen: verfallen nach 10 Tagen, gelegentlich Initiativbewerbungen
  s.updateStaff((x) => void (x.candidates = x.candidates.filter((c) => c.expiresDay >= day)));
  if (day >= st().staff.nextApplicationDay) {
    const role = pick(ROLES.map((r) => r.id));
    const c = generateCandidate(role, day);
    st().updateStaff((x) => {
      x.candidates.push(c);
      x.nextApplicationDay = day + 3 + Math.floor(rnd() * 3);
    });
    if (report) notify(`${c.name} bewirbt sich initiativ als ${roleDef(role).label}.`, 'info', 'Bewerbung');
  }
  // Zufriedenheit nähert sich dem Zielwert, Kündigungen
  const leaving: Employee[] = [];
  st().updateEmployees((list) => {
    for (const e of list) {
      e.morale = clamp(e.morale + (moraleTarget(e, st()) - e.morale) * 0.25);
      if (e.leavingDay !== undefined && day >= e.leavingDay) leaving.push(structuredClone(e));
      else if (e.leavingDay === undefined && e.morale < 25 && rnd() < 0.25) {
        e.leavingDay = day + 7;
        notify(`${e.name} hat gekündigt und geht in 7 Tagen. Ein Gespräch und eine Gehaltserhöhung könnten helfen.`, 'error', 'Kündigung erhalten');
      } else if (e.leavingDay !== undefined && e.morale >= 45) {
        delete e.leavingDay;
        notify(`${e.name} zieht die Kündigung zurück.`, 'success', 'Personal');
      }
    }
    return list.filter((e) => !leaving.some((l) => l.id === e.id));
  });
  for (const e of leaving) {
    releaseTask(e);
    payUntilToday(e, 'Gehalt');
    disableAccount(e.name);
    notify(`${e.name} hat das Unternehmen verlassen.`, 'warning', 'Personal');
  }
  dailyOwnIt(day, report);
  dailySecurity(day, report);
}

let processing = false;

export function processStaff(): void {
  if (processing) return;
  const s0 = st();
  if (s0.mode === 'boot' || s0.mode === 'menu') return;
  processing = true;
  try {
    const now = absNow(s0);
    for (const e of s0.company.employees) {
      if (e.task && now >= e.task.end) finishTask(e);
      if (e.training && now >= e.training.until) {
        const t = TRAININGS.find((x) => x.id === e.training!.id);
        st().updateEmployees((list) => {
          const x = list.find((y) => y.id === e.id);
          if (!x) return;
          if (t) x.skills[t.skill] = clamp((x.skills[t.skill] ?? 0) + t.gain * (x.traits.includes('lernbereit') ? 1.5 : 1));
          x.training = null;
        });
        if (t) notify(`${e.name} ist zurück: ${SKILL_LABEL[t.skill]} +${t.gain}.`, 'success', 'Weiterbildung abgeschlossen');
      }
    }
    const day = st().time.day;
    for (let d = st().staff.lastProcessedDay + 1; d <= day; d++) {
      st().updateStaff((x) => void (x.lastProcessedDay = d));
      dailyStaff(d, d === day);
    }
    autoAssign(absNow());
  } finally {
    processing = false;
  }
}

export const DUTY_LABEL: Record<Employee['duty'], string> = { tickets: 'Tickets bearbeiten', betrieb: 'IT-Betrieb & Wartungsverträge' };
export { ONBOARDING_COST, JOB_AD_COST };
