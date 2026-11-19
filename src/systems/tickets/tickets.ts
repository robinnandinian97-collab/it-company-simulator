import { gameStore, type BuiltPc, type GameState } from '@/state/gameStore';
import { CUSTOMERS, type CustomerDef } from '@/data/customers';
import { HARDWARE } from '@/data/hardware';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney, uid } from '@/core/format';
import type { BuildRequirements, RemoteState, Ticket, TicketPriority } from '@/types/domain';
import { newBuild, ramTotal, requiredDrivers, type SlotId } from '@/systems/pcbuild/rules';
import { scenarioById, SCENARIOS, type Scenario } from './scenarios';
import { taskById } from '@/systems/network/exercises';
import { serverTaskById } from '@/systems/server/tasks';
import { priceFactor } from '@/systems/economy/finance';
import { ensureFreeBench, hasFreeBench, projectFactor } from '@/systems/company/expansion';
import { FAULTS, faultsFor } from '@/systems/repair/devices';
import { customerAvailable } from '@/data/customers';

/**
 * Ticketsystem: Angebote, Annahme, Bearbeitung, Fristen (SLA), Abschluss mit
 * Rechnung und Ursachendokumentation, Kundenbeziehung und Zufallsgenerator.
 */

/** Reaktions-/Lösungsfrist in Spielstunden je Priorität */
export const SLA_HOURS: Record<TicketPriority, number> = { kritisch: 4, hoch: 8, normal: 24, niedrig: 48 };
const OFFER_HOURS = 6;
const MAX_ACTIVE = 4;

export const absNow = (s: GameState = gameStore.getState()): number => (s.time.day - 1) * 1440 + s.time.minute;
export const absToText = (abs: number): string => `Tag ${Math.floor(abs / 1440) + 1}, ${formatClock(abs % 1440)}`;

export function remainingText(abs: number, now = absNow()): string {
  const diff = abs - now;
  const h = Math.floor(Math.abs(diff) / 60);
  const m = Math.abs(diff) % 60;
  const t = h ? `${h} Std. ${m} Min.` : `${m} Min.`;
  return diff >= 0 ? `noch ${t}` : `seit ${t} überfällig`;
}

export const customerOf = (t: Ticket): CustomerDef => CUSTOMERS.find((c) => c.id === t.customerId) ?? CUSTOMERS[0];

function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

// ---------------------------------------------------------------- Erzeugen
export function createTicket(scenarioId: string, customerId: string, silent = false): Ticket | null {
  const sc = scenarioById(scenarioId);
  const c = CUSTOMERS.find((x) => x.id === customerId);
  if (!sc || !c) return null;
  const s = gameStore.getState();
  const now = absNow(s);
  const seq = s.ticketMeta.seq + 1;
  const rnd = seeded(seq * 7919 + now);
  const t: Ticket = {
    id: uid('t'),
    number: `T-${seq}`,
    customerId,
    title: sc.title(c),
    description: '',
    priority: sc.priority,
    difficulty: sc.difficulty,
    status: 'offen',
    tasks: sc.tasks.map((text, i) => ({ id: String(i), text, done: false })),
    // Großkunden zahlen mehr; der Besprechungsraum verbessert Projektabschlüsse
    reward: { ...sc.reward, money: Math.round((sc.reward.money * priceFactor(s) * (c.large ? 1.5 : 1) * projectFactor(s, sc.kind)) / 5) * 5 },
    kind: sc.kind,
    scenario: sc.id,
    created: now,
    deadline: now + (sc.slaHours ?? SLA_HOURS[sc.priority]) * 60,
    offerExpires: now + OFFER_HOURS * 60,
    solved: false,
    helpUsed: 0,
  };
  if (sc.setupRemote) t.remote = sc.setupRemote(c, rnd);
  t.description = sc.description(c, t.remote);
  if (sc.requirements) t.requirements = { ...sc.requirements };
  // Außendienst: Einsatzdaten; bei Gerätearbeiten Ursachenliste je Gerätetyp
  if (sc.onsite) {
    t.onsite = { ...sc.onsite(rnd), tests: [], failedAttempts: 0, partsUsed: [], log: [] };
    if (t.onsite.work === 'device' && t.onsite.deviceType && t.onsite.fault) {
      t.causes = faultsFor(t.onsite.deviceType).map((f) => ({ id: f, label: FAULTS[f].label }));
      t.correctCause = t.onsite.fault;
    }
  }
  s.setTicketMeta({ seq });
  s.addTicket(t);
  if (!silent) {
    sound('doorbell', 0.6);
    notify(`${c.name}: ${t.title} (${t.priority})`, 'info', `Neue Anfrage ${t.number}`);
  }
  return t;
}

// ---------------------------------------------------------------- Annehmen / Ablehnen
export function acceptTicket(id: string): string | null {
  const s = gameStore.getState();
  const t = s.tickets.find((x) => x.id === id);
  if (!t || t.status !== 'offen') return 'Das Ticket ist nicht mehr offen.';
  const sc = scenarioById(t.scenario)!;
  // Physisches Kundengerät: liegt als Gegenstand in der Welt, nicht automatisch am Montageplatz
  if (t.kind === 'repair' && !t.deviceId) {
    // zweiter Montageplatz (Werkstatt-Erweiterung): auf den freien Platz wechseln
    if (s.pcBuild && !ensureFreeBench()) return 'Alle Montageplätze sind belegt. Stelle einen PC fertig oder brich einen Bau ab.';
    const dev = sc.device!(seeded(t.created + 17));
    const b = newBuild(uid('dev'), s.time.day);
    b.name = `Kundengerät ${t.number}`;
    b.parts = { ...dev.parts };
    b.defects = { ...dev.defects };
    b.owner = Object.fromEntries(Object.keys(dev.parts).map((k) => [k, 'customer'])) as Partial<Record<SlotId, 'customer'>>;
    b.loose = [];
    b.ticketId = t.id;
    b.customerName = customerOf(t).name;
    b.bios = { bootMode: 'uefi', secureBoot: true, tpm: true, xmp: false, bootFirst: 'm2-0' };
    b.biosConfirmed = true;
    b.osOn = 'm20';
    b.drivers = requiredDrivers(b).map((d) => d.id);
    b.updated = true;
    b.originalRamGb = ramTotal(b);
    s.setPcBuild(b);
  }
  if (t.kind === 'lab') {
    if (s.lab.project) return 'Im Netzwerk-Labor läuft bereits ein Kundenprojekt. Schließe es zuerst ab.';
    const task = taskById(sc.labTask ?? '');
    if (!task) return 'Projektvorlage fehlt.';
    s.updateLab((lab) => {
      lab.project = { ticketId: t.id, taskId: task.id, topology: task.build() };
    });
  }
  if (t.kind === 'server') {
    if (s.srv.project) return 'Im Server-Manager läuft bereits ein Kundenauftrag. Schließe ihn zuerst ab.';
    const task = serverTaskById(sc.srvTask ?? '');
    if (!task) return 'Auftragsvorlage fehlt.';
    const env = task.build(customerOf(t).name);
    s.updateSrv((srv) => {
      srv.project = { ticketId: t.id, taskId: task.id, env };
    });
  }
  s.updateTicket(id, (x) => {
    x.status = 'in_bearbeitung';
  });
  if (t.kind === 'onsite' && !s.fleet.vehicles.length) return 'Für Außendienstaufträge brauchst du ein Firmenfahrzeug (Firmenmenü → Firmenentwicklung → Fuhrpark).';
  const where = t.kind === 'onsite' ? 'Lade Werkzeug und Material ins Fahrzeug (Firmenparkplatz) und fahre zum Kunden.' : t.deviceId ? 'Bring das Gerät vom Empfang in die Werkstatt.' : t.kind === 'server' ? 'Bearbeite den Auftrag im Server-Manager (Serverraum → Monitoring-Konsole oder NexOS → Serververwaltung).' : t.kind === 'lab' ? 'Öffne das Projekt im Netzwerk-Labor (Laptop auf dem Labortisch → Kundenprojekt).' : t.kind === 'repair' ? 'Das Gerät steht am Montageplatz in der Werkstatt.' : t.kind === 'remote' ? 'Starte die Fernwartung an deinem Arbeitsplatz-PC (NexOS → Fernwartung).' : 'Baue den PC am Montageplatz und liefere ihn über das Ticket aus.';
  notify(where, 'info', `${t.number} angenommen`);
  return null;
}

export function rejectTicket(id: string): void {
  const s = gameStore.getState();
  const t = s.tickets.find((x) => x.id === id);
  if (!t || t.status !== 'offen') return;
  s.updateTicket(id, (x) => {
    x.status = 'abgelehnt';
  });
  notify(`${customerOf(t).name} wurde abgesagt.`, 'info', `${t.number} abgelehnt`);
}

// ---------------------------------------------------------------- Bearbeitung
export function markSolved(id: string, patch?: (t: Ticket) => void): void {
  const s = gameStore.getState();
  const t = s.tickets.find((x) => x.id === id);
  if (!t || t.solved) return;
  s.updateTicket(id, (x) => {
    x.solved = true;
    patch?.(x);
  });
  sound('success');
  notify('Dokumentiere jetzt die Ursache und schließe das Ticket ab (Rechnung).', 'success', `${t.number}: Problem behoben`);
}

/** Fernwartungszustand speichern und Lösung prüfen */
export function updateRemote(id: string, state: RemoteState): void {
  const s = gameStore.getState();
  s.updateTicket(id, (x) => {
    x.remote = state;
  });
  const t = gameStore.getState().tickets.find((x) => x.id === id);
  const sc = t && scenarioById(t.scenario);
  if (t && sc?.isSolved?.(state) && !t.solved) markSolved(id);
}

export function setHelpUsed(id: string, level: number): void {
  gameStore.getState().updateTicket(id, (x) => {
    x.helpUsed = Math.max(x.helpUsed, level);
  });
}

/** Projektphase abgeschlossen: Abschlagsrechnung stellen */
export function payStage(id: string, index: number, title: string, share: number): number {
  const s = gameStore.getState();
  const t = s.tickets.find((x) => x.id === id);
  if (!t || (t.stagesDone ?? 0) > index) return 0;
  const amount = Math.round((t.reward.money * share) / 5) * 5;
  s.addTransaction(amount, `Abschlag ${t.number} – Phase ${index + 1}: ${title}`, 'income');
  s.updateTicket(id, (x) => {
    x.stagesDone = index + 1;
    x.advancePaid = (x.advancePaid ?? 0) + amount;
  });
  sound('cash');
  notify(`Phase ${index + 1} „${title}“ abgeschlossen · Abschlag ${formatMoney(amount)} berechnet`, 'success', `${t.number}: Meilenstein`);
  return amount;
}

// ---------------------------------------------------------------- PC-Aufträge
const GRADE_ORDER = ['ausreichend', 'befriedigend', 'gut', 'sehr gut'];

export function checkPc(pc: BuiltPc, req: BuildRequirements): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  const parts = pc.parts.map((id) => HARDWARE[id]).filter(Boolean);
  const ram = parts.filter((p) => p.kind === 'ram').reduce((a, p) => a + (p.capacityGb ?? 0), 0);
  if (ram < req.minRamGb) issues.push(`nur ${ram} GB RAM (gefordert ${req.minRamGb} GB)`);
  if (req.ssd && !parts.some((p) => p.kind === 'ssd')) issues.push('keine SSD');
  if (req.needsGpu && !parts.some((p) => p.kind === 'gpu')) issues.push('keine Grafikkarte');
  if (GRADE_ORDER.indexOf(pc.grade) < GRADE_ORDER.indexOf(req.minGrade)) issues.push(`Testnote „${pc.grade}“ (gefordert mindestens „${req.minGrade}“)`);
  return { ok: issues.length === 0, issues };
}

export function deliverPc(ticketId: string, pcId: string): string | null {
  const s = gameStore.getState();
  const t = s.tickets.find((x) => x.id === ticketId);
  const pc = s.builtPcs.find((p) => p.id === pcId);
  if (!t || !pc || !t.requirements) return 'Auslieferung nicht möglich.';
  const check = checkPc(pc, t.requirements);
  if (!check.ok) return `Der PC erfüllt die Vorgaben nicht: ${check.issues.join(', ')}.`;
  s.removeBuiltPc(pc.id);
  markSolved(ticketId, (x) => {
    x.deliveredPc = pc.name;
    x.partsUsed = pc.parts;
  });
  return null;
}

/** Reparaturauftrag: Gerät zurückgeben (vom Montage-Fenster aufgerufen) */
export function returnDevice(ticketId: string, partsUsed: string[]): void {
  markSolved(ticketId, (x) => {
    x.partsUsed = partsUsed;
  });
}

// ---------------------------------------------------------------- Abschluss
export interface CloseResult {
  paid: number;
  onTime: boolean;
  causeCorrect: boolean | null;
  xp: number;
  rep: number;
}

/** Ursachenliste für die Dokumentation: je Ticket (z. B. Gerätefehler) oder aus der Vorlage */
export function ticketCauses(t: Ticket): { causes?: { id: string; label: string }[]; correct?: string } {
  if (t.causes) return { causes: t.causes, correct: t.correctCause };
  const sc = scenarioById(t.scenario);
  return { causes: sc?.causes, correct: sc?.correctCause };
}

export function previewInvoice(t: Ticket): { labor: number; parts: number; total: number; onTime: boolean } {
  // Termintreue: bei Geräten zählt die Fertigstellung der Reparatur, nicht der Abholtermin des Kunden
  const onTime = (t.repairedAt ?? absNow()) <= t.deadline;
  // Abschläge aus Projektphasen werden von der Schlussrechnung abgezogen
  const labor = Math.max(0, Math.round(t.reward.money * (onTime ? 1 : 0.7)) - (t.advancePaid ?? 0));
  // Reparatur: Ersatzteile werden zum Listenpreis berechnet; PC-Auftrag: Festpreis inkl. Teile
  const parts = t.kind === 'repair' || t.kind === 'onsite' ? (t.partsUsed ?? []).reduce((a, id) => a + (HARDWARE[id]?.price ?? 0), 0) : 0;
  return { labor, parts, total: labor + parts, onTime };
}

export function closeTicket(id: string, causeId: string | null): CloseResult | null {
  const s = gameStore.getState();
  const t = s.tickets.find((x) => x.id === id);
  if (!t || !t.solved || t.status !== 'in_bearbeitung') return null;
  const inv = previewInvoice(t);
  const doc = ticketCauses(t);
  const causeCorrect = doc.causes ? causeId === doc.correct : null;
  let xp = t.reward.xp;
  if (t.helpUsed >= 3) xp = Math.round(xp * 0.5);
  if (causeCorrect === false) xp = Math.round(xp * 0.8);
  const rep = inv.onTime ? t.reward.reputation + (causeCorrect ? 1 : 0) : -2;
  const c = customerOf(t);

  s.addTransaction(inv.total, `Rechnung ${t.number} – ${c.name}`, 'income');
  s.addXp(xp);
  s.addReputation(rep);
  s.updateTicket(id, (x) => {
    x.status = 'geloest';
    x.causeId = causeId ?? undefined;
    x.closed = { day: s.time.day, minute: s.time.minute, paid: inv.total, onTime: inv.onTime, causeCorrect };
    x.tasks = x.tasks.map((task) => ({ ...task, done: true }));
  });
  // Kundenbeziehung
  const closedCount = gameStore.getState().tickets.filter((x) => x.customerId === c.id && x.status === 'geloest').length;
  const st = gameStore.getState().customers[c.id];
  const newStatus = closedCount >= 3 ? 'stammkunde' : 'kunde';
  if (!st || st.status !== newStatus) gameStore.getState().setCustomerStatus(c.id, newStatus);
  gameStore.setState((state) => {
    const cur = state.customers[c.id] ?? { status: newStatus, since: state.time.day, satisfaction: 50 };
    // Preisniveau: über dem Marktpreis sinkt die Zufriedenheit, darunter steigt sie leicht
    const priceDelta = -Math.round((priceFactor() - 1) * 15);
    const delta = (inv.onTime ? 10 : -15) + (causeCorrect ? 5 : causeCorrect === false ? -5 : 0) + (t.helpUsed >= 3 ? -3 : 0) + priceDelta;
    return { customers: { ...state.customers, [c.id]: { ...cur, satisfaction: Math.max(0, Math.min(100, cur.satisfaction + delta)) } } };
  });
  if (t.kind === 'lab') {
    gameStore.getState().updateLab((lab) => {
      if (lab.project?.ticketId === t.id) lab.project = null;
    });
  }
  if (t.kind === 'server' || t.kind === 'onsite') {
    gameStore.getState().updateSrv((srv) => {
      if (srv.project?.ticketId === t.id) srv.project = null;
    });
  }
  if (t.kind === 'onsite') {
    gameStore.getState().updateLab((lab) => {
      if (lab.project?.ticketId === t.id) lab.project = null;
    });
  }
  gameStore.getState().setFlag('ticket-closed');
  if (t.kind === 'remote') gameStore.getState().setFlag('remote-closed');
  sound('cash');
  notify(
    `${formatMoney(inv.total)} berechnet · +${xp} XP · ${rep >= 0 ? '+' : ''}${rep} Reputation${inv.onTime ? '' : ' (Frist überschritten)'}${causeCorrect === false ? ' · Ursache falsch dokumentiert' : ''}`,
    inv.onTime ? 'success' : 'warning',
    `${t.number} abgeschlossen`,
  );
  return { paid: inv.total, onTime: inv.onTime, causeCorrect, xp, rep };
}

// ---------------------------------------------------------------- Checkliste
export function taskStates(t: Ticket, s: GameState = gameStore.getState()): boolean[] {
  const closed = t.status === 'geloest';
  if (t.kind === 'remote') {
    const r = t.remote;
    return [closed || t.solved || !!r?.connected, closed || t.solved || !!r?.analyzed, closed || t.solved, closed];
  }
  if (t.kind === 'repair' && t.deviceId) {
    const d = s.devices.list.find((x) => x.id === t.deviceId);
    const order = ['angenommen', 'diagnose', 'bearbeitung', 'ersatzteile', 'repariert', 'abholbereit', 'abgeschlossen'];
    const at = order.indexOf(d?.stage ?? 'angenommen');
    const diagnosed = !!d && (!!d.diagnosis || at >= 3 || (s.pcBuild?.ticketId === t.id && (s.pcBuild.posted || !!s.pcBuild.test)));
    return [closed || at >= 1, closed || diagnosed || at >= 4, closed || at >= 4, closed || at >= 5, closed];
  }
  if (t.kind === 'repair') {
    const b = s.pcBuild?.ticketId === t.id ? s.pcBuild : null;
    const defectInside = !!b && Object.entries(b.defects ?? {}).some(([slot, d]) => d && b.parts[slot as SlotId]);
    return [closed || t.solved || !!b?.posted || !!b?.test, closed || t.solved || (!!b && !defectInside && Object.keys(b.defects ?? {}).length > 0 && (b.loose?.some((l) => l.defect) ?? false)), closed || t.solved || !!b?.test?.passed, closed || t.solved, closed];
  }
  if (t.kind === 'onsite') {
    const j = t.onsite;
    const v = s.fleet.vehicles.find((x) => x.id === s.field.vehicleId) ?? s.fleet.vehicles[0];
    const loaded = !!j && !!v && j.tools.every((id) => (v.inventory[id] ?? 0) > 0);
    return [closed || t.solved || loaded || j?.arrivedAt !== undefined, closed || j?.arrivedAt !== undefined, closed || t.solved, closed];
  }
  if (t.kind === 'lab') {
    const p = s.lab.project?.ticketId === t.id ? s.lab.project : null;
    return [closed || t.solved || !!p?.topology.links.length, closed || t.solved || (p?.topology.links.length ?? 0) > 2, closed || t.solved, closed];
  }
  if (t.kind === 'server') {
    const p = s.srv.project?.ticketId === t.id ? s.srv.project : null;
    const task = p ? serverTaskById(p.taskId) : undefined;
    const some = !!p && !!task && task.goals.some((g) => g.check(p.env));
    return [closed || t.solved || !!p, closed || t.solved || some, closed || t.solved, closed];
  }
  const req = t.requirements!;
  const any = s.builtPcs.length > 0;
  const fits = s.builtPcs.some((p) => checkPc(p, req).ok);
  return [closed || t.solved || any || !!s.pcBuild, closed || t.solved || fits, closed || t.solved, closed];
}

// ---------------------------------------------------------------- Laufender Betrieb
let processing = false;

/** Fristen überwachen, verfallene Anfragen schließen, neue Anfragen erzeugen */
export function processTickets(): void {
  if (processing) return;
  const s0 = gameStore.getState();
  if (s0.mode === 'boot' || s0.mode === 'menu') return;
  processing = true;
  try {
    const now = absNow(s0);
    for (const t of s0.tickets) {
      if (t.status === 'offen' && now > t.offerExpires) {
        gameStore.getState().updateTicket(t.id, (x) => {
          x.status = 'abgelehnt';
        });
        gameStore.getState().addReputation(-1);
        notify(`${customerOf(t).name} hat einen anderen Dienstleister beauftragt (−1 Reputation).`, 'warning', `${t.number}: Anfrage verfallen`);
      } else if (t.status === 'in_bearbeitung' && !t.warned && now > t.deadline) {
        gameStore.getState().updateTicket(t.id, (x) => {
          x.warned = true;
        });
        notify(`Die vereinbarte Frist ist abgelaufen. Der Kunde ist unzufrieden – die Rechnung wird gekürzt.`, 'error', `${t.number}: Frist überschritten`);
      }
    }
    maybeGenerate(now);
  } finally {
    processing = false;
  }
}

function maybeGenerate(now: number): void {
  const s = gameStore.getState();
  if (now < s.ticketMeta.nextAt) return;
  const minuteOfDay = now % 1440;
  const business = minuteOfDay >= 8 * 60 && minuteOfDay < 18 * 60;
  const active = s.tickets.filter((t) => t.status === 'offen' || t.status === 'in_bearbeitung');
  const rnd = Math.random;
  if (business && active.length < MAX_ACTIVE) {
    const sc = pickScenario(s, active, rnd);
    const customer = pickCustomer(active, rnd);
    if (sc && customer) createTicket(sc.id, customer.id);
  }
  // Nächste Anfrage: 2,5–5 Spielstunden, bei hoher Reputation häufiger; nachts erst morgens
  // Hoher Stundensatz → seltenere Anfragen (Nachfrage reagiert auf den Preis)
  let next = now + Math.round((150 + rnd() * 150) * (1.3 - Math.min(90, s.company.reputation) / 100) * Math.pow(priceFactor(s), 2));
  const nextDayMinute = next % 1440;
  if (nextDayMinute >= 18 * 60 || nextDayMinute < 8 * 60) {
    const dayStart = Math.floor(next / 1440) * 1440;
    next = (nextDayMinute >= 18 * 60 ? dayStart + 1440 : dayStart) + 8 * 60 + 30;
  }
  gameStore.getState().setTicketMeta({ nextAt: next });
}

/** Offene oder laufende Tickets */
export const activeTickets = (s: GameState = gameStore.getState()): Ticket[] => s.tickets.filter((t) => t.status === 'offen' || t.status === 'in_bearbeitung');

/**
 * Darf diese Vorlage gerade als neue Anfrage entstehen? (Stufe, nicht doppelt, je Werkstatt/Labor/Server
 * höchstens ein Auftrag) – gilt für den Zufallsgenerator und für Kunden, die persönlich vorbeikommen.
 */
export function scenarioAvailable(s: GameState, sc: Scenario, active: Ticket[] = activeTickets(s)): boolean {
  return (
    sc.weight > 0 &&
    sc.minLevel <= s.company.level &&
    (sc.kind !== 'onsite' || s.fleet.vehicles.length > 0) &&
    !(sc.kind === 'onsite' && active.filter((t) => t.kind === 'onsite').length >= 2) &&
    !active.some((t) => t.scenario === sc.id) &&
    !(sc.kind === 'repair' && active.some((t) => t.kind === 'repair')) &&
    !(sc.kind === 'build' && active.some((t) => t.kind === 'build')) &&
    !(sc.kind === 'lab' && active.some((t) => t.kind === 'lab')) &&
    !(sc.kind === 'server' && active.some((t) => t.kind === 'server'))
  );
}

/** Grund, warum ein Auftrag dieser Art gerade nicht begonnen werden kann (wie in acceptTicket) */
export function startBlocked(s: GameState, kind: Ticket['kind']): string | null {
  if (kind === 'repair' && !hasFreeBench(s)) return 'Alle Montageplätze sind belegt.';
  if (kind === 'lab' && s.lab.project) return 'Im Netzwerk-Labor läuft bereits ein Kundenprojekt.';
  if (kind === 'server' && s.srv.project) return 'Im Server-Manager läuft bereits ein Kundenauftrag.';
  return null;
}

function pickScenario(s: GameState, active: Ticket[], rnd: () => number): Scenario | null {
  const pool = SCENARIOS.filter((sc) => scenarioAvailable(s, sc, active));
  const total = pool.reduce((a, sc) => a + sc.weight, 0);
  let x = rnd() * total;
  for (const sc of pool) {
    x -= sc.weight;
    if (x <= 0) return sc;
  }
  return pool[0] ?? null;
}

function pickCustomer(active: Ticket[], rnd: () => number): CustomerDef | null {
  const level = gameStore.getState().company.level;
  const free = CUSTOMERS.filter((c) => customerAvailable(level, c) && !active.some((t) => t.customerId === c.id));
  return free.length ? free[Math.floor(rnd() * free.length)] : null;
}

export const ticketScenario = (t: Ticket): Scenario | undefined => scenarioById(t.scenario);
export { absToText as formatAbs };
