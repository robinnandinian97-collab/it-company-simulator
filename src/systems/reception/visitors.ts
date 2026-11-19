import { gameStore, type GameState } from '@/state/gameStore';
import { CUSTOMERS, customerAvailable, type CustomerDef, type CustomerStatus } from '@/data/customers';
import { lounge, meetingRoom } from '@/systems/company/expansion';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney, weekday } from '@/core/format';
import type { Ticket, Visit, VisitConcern, VisitStatus } from '@/types/domain';
import { scenarioById, type Scenario } from '@/systems/tickets/scenarios';
import { SLA_HOURS, absNow, acceptTicket, createTicket, scenarioAvailable, startBlocked } from '@/systems/tickets/tickets';
import { offerContract } from '@/systems/economy/finance';
import { bookAppointment, occupiesReception } from './appointments';
import { acceptDevice, deviceOfTicket, deviceTitle, generateDeviceSpec, handOverDevice, notifyPickup, symptomOf, type IntakeForm } from '@/systems/repair/devices';

/**
 * Spontane Kundenbesuche am Empfang.
 *
 * - Je Spieltag wird einmal festgelegt (reproduzierbar über einen Tages-Seed), wer wann unangekündigt
 *   vorbeikommt. Anzahl abhängig von Reputation und Teamgröße, sonntags niemand. Ergebnis und Status
 *   jedes Besuchs stehen im Spielstand (`visitors`) – nach dem Laden wird nichts doppelt ausgelöst.
 * - Es ist immer höchstens ein Besucher da; weitere warten „unterwegs“, bis die Tür wieder frei ist.
 * - Das konkrete Anliegen (Auftragsvorlage bzw. betroffenes Ticket) wird bei der Ankunft festgelegt und
 *   gespeichert, damit es zum aktuellen Stand passt (Stufe, laufende Aufträge, Werkstatt belegt …).
 * - Aus einem angenommenen Anliegen wird ein normales Ticket (Ticketsystem), aus „Termin vereinbaren“ ein
 *   Termin im Empfangskalender; zum Termin kommt der Kunde mit demselben Anliegen wieder.
 * Die Darstellung als Figur übernimmt `world/rooms/visitors.ts` (nur aus dem Status abgeleitet).
 */

export const ARRIVE_FROM = 8 * 60 + 30;
export const ARRIVE_TO = 17 * 60;
/** Ab dieser Uhrzeit kommt niemand mehr; noch nicht eingetroffene Besuche entfallen */
export const CLOSE = 18 * 60;
/** Mindestabstand zwischen zwei Besuchen (Minuten) – nie mehrere gleichzeitig an der Tür */
export const MIN_GAP = 75;
/** Wartezeit in Spielminuten, bevor der Kunde wieder geht */
export const PATIENCE = { door: 30, doorExtra: 15, counter: 40, waiting: 90 } as const;
/** Wer länger als so viele Minuten „überfällig“ ist (Zeitsprung), ist nicht mehr gekommen */
const MISSED_AFTER = 180;

export const ACTIVE: VisitStatus[] = ['wartet', 'empfang', 'wartebereich'];
export const isActive = (v: Visit): boolean => ACTIVE.includes(v.status);
/** Empfangslounge: Besucher warten länger */
const patienceFactor = (s: GameState): number => (lounge(s) ? 1.5 : 1);

export const STATUS_LABEL: Record<VisitStatus, string> = {
  angekuendigt: 'unterwegs',
  wartet: 'wartet vor der Tür',
  empfang: 'an der Empfangstheke',
  wartebereich: 'im Wartebereich',
  angenommen: 'erledigt',
  termin: 'Termin vereinbart',
  abgewiesen: 'abgewiesen',
  gegangen: 'gegangen (nicht empfangen)',
  entfallen: 'nicht gekommen',
};

interface ConcernDef {
  label: string;
  /** passende Auftragsvorlagen (nur Vorlagen, die gerade verfügbar sind, werden gewählt) */
  scenarios: string[];
  /** Was der Kunde sagt */
  says: (who: string) => string;
}

export const CONCERNS: Record<VisitConcern, ConcernDef> = {
  notfall: {
    label: 'Dringende Hilfe am PC',
    scenarios: ['login-locked', 'net-apipa', 'net-static', 'printer-spooler', 'login-expired', 'dns-wrong'],
    says: (who) => `${who} wirkt gestresst: „Bei uns geht seit heute Morgen fast nichts mehr. Können Sie sich das bitte sofort ansehen?“`,
  },
  'neuer-pc': {
    label: 'Neuen PC zusammenstellen lassen',
    scenarios: ['build-office', 'build-cad'],
    says: (who) => `${who}: „Unser alter Rechner ist am Ende. Können Sie uns einen neuen PC zusammenstellen und einrichten?“`,
  },
  netzwerk: {
    label: 'Probleme mit dem Netzwerk',
    scenarios: ['net-static', 'dns-wrong', 'net-apipa', 'lab-fahrschule', 'lab-praxis'],
    says: (who) => `${who}: „Unser Netzwerk macht Ärger – manche Geräte kommen nicht ins Internet oder an den Server.“`,
  },
  wartung: {
    label: 'Wartungsauftrag vergeben',
    scenarios: [],
    says: (who) => `${who}: „Wir sind mit Ihrer Arbeit zufrieden. Würden Sie unsere IT künftig regelmäßig betreuen?“`,
  },
  angebot: {
    label: 'Angebot für ein Projekt',
    scenarios: ['srv-backup', 'srv-personal', 'sec-praxis', 'lab-praxis', 'lab-fahrschule', 'build-cad', 'srv-web'],
    says: (who) => `${who}: „Wir planen ein größeres Vorhaben und hätten gern ein Angebot von Ihnen.“`,
  },
  reparatur: {
    label: 'Defektes Gerät zur Reparatur',
    scenarios: [], // physische Geräteannahme (systems/repair/devices.ts)
    says: (who) => `${who} stellt ein Gerät auf die Theke: „Können Sie sich das bitte ansehen?“`,
  },
  abholung: {
    label: 'Repariertes Gerät abholen',
    scenarios: [],
    says: (who) => `${who}: „Sie hatten angerufen – ich möchte mein Gerät abholen.“`,
  },
  bestand: {
    label: 'Frage zu einem laufenden Auftrag',
    scenarios: [],
    says: (who) => `${who}: „Ich wollte kurz nachfragen, wie es mit unserem Auftrag aussieht.“`,
  },
  beratung: {
    label: 'Allgemeine Beratung',
    scenarios: [],
    says: (who) => `${who}: „Ich bin zufällig in der Nähe – was bieten Sie eigentlich alles an?“`,
  },
};

/** Häufigkeit der Anliegen je Kundenstatus */
const CONCERN_WEIGHTS: Record<CustomerStatus, Partial<Record<VisitConcern, number>>> = {
  lead: { notfall: 3, 'neuer-pc': 2, netzwerk: 2, angebot: 2, beratung: 3, reparatur: 1 },
  interessent: { notfall: 3, 'neuer-pc': 2, netzwerk: 2, angebot: 3, reparatur: 2, beratung: 1 },
  kunde: { notfall: 3, reparatur: 3, netzwerk: 2, 'neuer-pc': 2, angebot: 2, wartung: 2, bestand: 3 },
  stammkunde: { notfall: 3, reparatur: 2, netzwerk: 2, 'neuer-pc': 2, angebot: 3, wartung: 2, bestand: 3 },
};

/** Ersatz, falls das Anliegen bei Ankunft nicht (mehr) passt */
const FALLBACK: VisitConcern[] = ['notfall', 'reparatur', 'angebot', 'neuer-pc', 'netzwerk', 'beratung'];

function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}
const hash = (s: string): number => [...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

export const customerById = (id: string): CustomerDef => CUSTOMERS.find((c) => c.id === id) ?? CUSTOMERS[0];
/** „Maria Schmitz“ aus „Maria Schmitz (Inhaberin)“ */
export const contactName = (c: CustomerDef): string => c.contact.split(' (')[0];

// ---------------------------------------------------------------- Erzeugung
/** Erwartete Zahl spontaner Besuche pro Werktag (steigt mit Reputation und Teamgröße) */
export function visitRate(s: GameState): number {
  return 0.7 + Math.min(90, Math.max(0, s.company.reputation)) / 45 + Math.min(6, s.company.employees.length) * 0.25 + (lounge(s) ? 0.4 : 0);
}

/** Spontane Besuche eines Tages (rein: gleicher Tag + gleicher Zustand → gleiches Ergebnis) */
export function generateVisits(s: GameState, day: number): Visit[] {
  const wd = (day - 1) % 7; // 0 = Montag
  if (day === 1 || wd === 6) return []; // Tag 1: Einführung mit festen Ereignissen; sonntags geschlossen
  const rnd = seeded(day * 7919 + 101);
  let count = Math.floor(visitRate(s) * (0.35 + rnd() * 1.3));
  if (wd === 5) count = Math.floor(count / 2);
  if (day === 2) count = Math.max(1, count); // das Feature früh kennenlernen
  count = Math.min(5, count);
  // Geplante Kundentermine des Tages freihalten
  const planned = s.appointments.list.filter((a) => a.day === day && occupiesReception(a)).map((a) => a.minute);
  const times: number[] = [];
  const slots = (ARRIVE_TO - ARRIVE_FROM) / 15 + 1;
  for (let i = 0; i < count; i++) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const m = ARRIVE_FROM + Math.floor(rnd() * slots) * 15;
      if (times.every((t) => Math.abs(t - m) >= MIN_GAP) && planned.every((p) => Math.abs(p - m) >= 45)) {
        times.push(m);
        break;
      }
    }
  }
  times.sort((a, b) => a - b);
  const pool = CUSTOMERS.filter((c) => customerAvailable(s.company.level, c));
  return times.map((minute, i) => {
    const c = pool.length > 1 ? pool.splice(Math.floor(rnd() * pool.length), 1)[0] : CUSTOMERS[Math.floor(rnd() * CUSTOMERS.length)];
    const status = s.customers[c.id]?.status ?? 'lead';
    const weights = Object.entries(CONCERN_WEIGHTS[status]) as [VisitConcern, number][];
    let x = rnd() * weights.reduce((a, [, w]) => a + w, 0);
    let concern = weights[0][0];
    for (const [k, w] of weights) {
      x -= w;
      if (x <= 0) {
        concern = k;
        break;
      }
    }
    const rare = rnd() < 0.08;
    const special = !rare ? undefined : concern === 'notfall' || concern === 'reparatur' ? 'eilfall' : concern === 'neuer-pc' || concern === 'angebot' || concern === 'netzwerk' ? 'grossauftrag' : undefined;
    const v: Visit = { id: `v-${day}-${i}`, day, minute, customerId: c.id, concern, status: 'angekuendigt' };
    if (special) v.special = special;
    return v;
  });
}

// ---------------------------------------------------------------- Ankunft
/** Anliegen bei Ankunft konkretisieren (Vorlage bzw. Ticket); passt es nicht, ein passendes Ersatzanliegen */
export function resolveConcern(s: GameState, v: Visit): Pick<Visit, 'concern' | 'scenarioId' | 'ticketId' | 'device'> {
  const rnd = seeded(hash(v.id) + 13);
  const tryConcern = (concern: VisitConcern): Pick<Visit, 'concern' | 'scenarioId' | 'ticketId' | 'device'> | null => {
    if (concern === 'beratung') return { concern };
    // Kunde bringt ein Gerät mit (Typ, Modell, Fehler, Schäden, Zubehör – reproduzierbar je Besuch)
    if (concern === 'reparatur') return { concern, device: v.device ?? generateDeviceSpec(v.id) };
    if (concern === 'abholung') {
      const t = s.tickets.find((x) => x.id === v.ticketId);
      const d = t ? deviceOfTicket(t, s) : undefined;
      return d && (d.stage === 'abholbereit' || d.stage === 'repariert') ? { concern, ticketId: t!.id } : null;
    }
    if (concern === 'bestand') {
      const t = s.tickets.find((x) => x.customerId === v.customerId && x.status === 'in_bearbeitung');
      return t ? { concern, ticketId: t.id } : null;
    }
    if (concern === 'wartung') {
      const st = s.customers[v.customerId]?.status;
      const ok = (st === 'kunde' || st === 'stammkunde') && !s.economy.contracts.some((c) => c.customerId === v.customerId);
      return ok ? { concern } : null;
    }
    // vereinbarter Folgetermin: die damals gewählte Vorlage gilt weiter, solange sie möglich ist
    if (v.scenarioId) {
      const sc = scenarioById(v.scenarioId);
      if (sc && scenarioAvailable(s, sc)) return { concern, scenarioId: sc.id };
    }
    const pool = CONCERNS[concern].scenarios.map(scenarioById).filter((sc): sc is Scenario => !!sc && scenarioAvailable(s, sc));
    return pool.length ? { concern, scenarioId: pool[Math.floor(rnd() * pool.length)].id } : null;
  };
  for (const c of [v.concern, ...FALLBACK]) {
    const r = tryConcern(c);
    if (r) return r;
  }
  return { concern: 'beratung' };
}

const update = (id: string, fn: (v: Visit) => void): void =>
  gameStore.getState().updateVisitors((vs) => {
    const v = vs.list.find((x) => x.id === id);
    if (v) fn(v);
  });

function arrive(v: Visit, now: number): void {
  const s = gameStore.getState();
  const r = resolveConcern(s, v);
  const rnd = seeded(hash(v.id) + 3);
  const base = v.special === 'eilfall' ? 25 : PATIENCE.door + Math.floor(rnd() * (PATIENCE.doorExtra + 1));
  const patience = Math.round(base * patienceFactor(s));
  update(v.id, (x) => {
    Object.assign(x, r);
    if (r.concern !== v.concern) delete x.special;
    x.status = 'wartet';
    x.arrivedAt = now;
    x.leaveAt = now + patience;
  });
  const c = customerById(v.customerId);
  sound('doorbell');
  notify(
    `${contactName(c)} (${c.name}) steht vor der Eingangstür – ${CONCERNS[r.concern].label}${v.special && r.concern === v.concern ? ' (dringend/lukrativ)' : ''}. Geh zum Eingang oder öffne per Türsummer am Empfangsrechner.`,
    v.special ? 'warning' : 'info',
    v.appointmentId ? 'Kunde zum vereinbarten Termin' : 'Es klingelt an der Tür',
  );
}

function leave(v: Visit): void {
  const c = customerById(v.customerId);
  if (v.concern === 'abholung' && v.ticketId) {
    // Abholung: Kunde geht unverrichteter Dinge – neuer Abholtermin, das Gerät bleibt am Empfang
    update(v.id, (x) => {
      x.status = 'gegangen';
      x.outcome = 'Gerät nicht übergeben – neuer Abholtermin.';
    });
    gameStore.getState().changeSatisfaction(v.customerId, -6);
    const d = deviceOfTicket(gameStore.getState().tickets.find((t) => t.id === v.ticketId)!);
    notify(`${contactName(c)} konnte das Gerät nicht abholen und ist wieder gegangen.`, 'warning', 'Abholung gescheitert');
    if (d) notifyPickup(d.id);
    return;
  }
  update(v.id, (x) => {
    x.status = 'gegangen';
    x.outcome = 'Niemand hat sich um das Anliegen gekümmert.';
  });
  gameStore.getState().addReputation(-1);
  gameStore.getState().changeSatisfaction(v.customerId, -8);
  notify(`${contactName(c)} (${c.name}) hat zu lange gewartet und ist wieder gegangen (−1 Reputation).`, 'warning', 'Besucher gegangen');
}

let processing = false;

/** Besuche erzeugen, eintreffen lassen und Geduld überwachen (läuft in der Store-Kette) */
export function processVisitors(): void {
  if (processing) return;
  const s0 = gameStore.getState();
  if (s0.mode === 'boot' || s0.mode === 'menu') return;
  processing = true;
  try {
    const day = s0.time.day;
    const minute = s0.time.minute;
    const now = absNow(s0);

    // 1. Besuche des heutigen Tages einmalig festlegen (vergangene Uhrzeiten entfallen, z. B. ältere Spielstände)
    if (s0.visitors.generatedUntil < day) {
      const fresh = generateVisits(s0, day).map((v) => (v.minute < minute - MISSED_AFTER ? { ...v, status: 'entfallen' as const } : v));
      gameStore.getState().updateVisitors((vs) => {
        const ids = new Set(vs.list.map((x) => x.id));
        vs.list = [...vs.list.filter((x) => x.day >= day - 1), ...fresh.filter((x) => !ids.has(x.id))];
        vs.generatedUntil = day;
      });
    }

    // 2. Am Empfang vereinbarte Termine: Kunde kommt zur Terminzeit wieder (einmalig je Termin)
    const s1 = gameStore.getState();
    const followUps = s1.appointments.list.filter((a) => a.day === day && a.concern && a.customerId && !s1.visitors.list.some((v) => v.id === `v-${a.id}`));
    if (followUps.length)
      gameStore.getState().updateVisitors((vs) => {
        for (const a of followUps)
          vs.list.push({ id: `v-${a.id}`, day, minute: a.minute, customerId: a.customerId!, concern: a.concern!, scenarioId: a.scenarioId, ticketId: a.ticketId, status: 'angekuendigt', appointmentId: a.id });
      });

    // 3. Tagesende / Vortage: wer noch nicht da war, kommt nicht mehr; Anwesende von gestern sind gegangen
    const s2 = gameStore.getState();
    const stale = s2.visitors.list.filter((v) => (v.status === 'angekuendigt' && (v.day < day || minute >= CLOSE)) || (isActive(v) && v.day < day && (v.leaveAt ?? 0) <= now));
    if (stale.length)
      gameStore.getState().updateVisitors((vs) => {
        for (const v of vs.list) if (stale.some((x) => x.id === v.id)) v.status = v.status === 'angekuendigt' ? 'entfallen' : 'gegangen';
      });

    // 4. Anwesender Besucher: Geduld abgelaufen?
    const s3 = gameStore.getState();
    const present = s3.visitors.list.find(isActive);
    if (present) {
      if (now >= (present.leaveAt ?? now)) leave(present);
      return;
    }

    // 5. Nächsten fälligen Besucher eintreffen lassen (immer nur einer an der Tür)
    const due = s3.visitors.list.filter((v) => v.status === 'angekuendigt' && v.day === day && v.minute <= minute).sort((a, b) => a.minute - b.minute)[0];
    if (!due) return;
    if (minute - due.minute > MISSED_AFTER) {
      // großer Zeitsprung: der Kunde war da, aber niemand hat es bemerkt – keine Strafe
      update(due.id, (x) => {
        x.status = 'entfallen';
        x.outcome = 'Während einer längeren Abwesenheit da gewesen.';
      });
      return;
    }
    arrive(due, now);
  } finally {
    processing = false;
  }
}

// ---------------------------------------------------------------- Aktionen des Spielers
const get = (id: string): Visit | undefined => gameStore.getState().visitors.list.find((v) => v.id === id);

/** Kunden hereinbitten (an der Tür oder per Türsummer) – er geht zur Empfangstheke */
export function admitVisitor(id: string): void {
  const v = get(id);
  if (!v || v.status !== 'wartet') return;
  const now = absNow();
  update(id, (x) => {
    x.status = 'empfang';
    x.leaveAt = now + Math.round(PATIENCE.counter * patienceFactor(gameStore.getState()));
  });
}

/** Kunden im Wartebereich Platz nehmen lassen (verlängert die Geduld einmalig) */
export function waitVisitor(id: string): void {
  const v = get(id);
  if (!v || (v.status !== 'wartet' && v.status !== 'empfang')) return;
  const now = absNow();
  update(id, (x) => {
    x.status = 'wartebereich';
    x.leaveAt = now + Math.round(PATIENCE.waiting * patienceFactor(gameStore.getState()));
  });
  notify(`${contactName(customerById(v.customerId))} nimmt im Wartebereich Platz und wartet bis ca. ${formatClock((now + PATIENCE.waiting) % 1440)} Uhr.`, 'info', 'Kunde wartet');
}

/** Was der Kunde konkret möchte (für das Gespräch) */
export function visitRequest(v: Visit, s: GameState = gameStore.getState()): { title: string; detail?: string; reward?: number; ticket?: Ticket; scenario?: Scenario; blocked?: string | null } {
  const c = customerById(v.customerId);
  if (v.concern === 'bestand') {
    const t = s.tickets.find((x) => x.id === v.ticketId);
    return { title: t ? `Sachstand ${t.number}: ${t.title}` : 'Sachstand zum Auftrag', ticket: t };
  }
  if (v.concern === 'reparatur' && v.device) return { title: deviceTitle(v.device), detail: symptomOf(v.device) };
  if (v.concern === 'abholung') {
    const t = s.tickets.find((x) => x.id === v.ticketId);
    return { title: t ? `Abholung ${t.number}: ${t.title}` : 'Abholung', ticket: t };
  }
  if (v.concern === 'wartung') return { title: `Wartungsvertrag für ${c.name}` };
  if (v.concern === 'beratung') return { title: 'Informationsgespräch über das Leistungsangebot' };
  const sc = v.scenarioId ? scenarioById(v.scenarioId) : undefined;
  if (!sc) return { title: CONCERNS[v.concern].label };
  const factor = v.special === 'grossauftrag' ? 1.8 : v.special === 'eilfall' ? 1.4 : 1;
  return { title: sc.title(c), detail: sc.description(c), reward: Math.round((sc.reward.money * factor) / 5) * 5, scenario: sc, blocked: startBlocked(s, sc.kind) };
}

function finish(id: string, status: VisitStatus, outcome: string): void {
  update(id, (x) => {
    x.status = status;
    x.outcome = outcome;
    delete x.leaveAt;
  });
}

/** Anliegen annehmen: Ticket anlegen (bzw. Vertrag/Beratung). Rückgabe: Fehlermeldung oder null */
export function acceptVisit(id: string): string | null {
  const v = get(id);
  if (!v || !isActive(v)) return 'Der Kunde ist nicht mehr da.';
  const s = gameStore.getState();
  const c = customerById(v.customerId);
  const st = gameStore.getState();
  if (v.concern === 'reparatur') return 'Bitte zuerst das Annahmeprotokoll ausfüllen.';
  if (v.concern === 'abholung') return 'Bitte das Gerät übergeben und kassieren.';
  if (v.concern === 'beratung') {
    if ((s.customers[c.id]?.status ?? 'lead') === 'lead') st.setCustomerStatus(c.id, 'interessent');
    st.changeSatisfaction(c.id, 5);
    st.addXp(15);
    st.addReputation(1);
    finish(id, 'angenommen', 'Beraten – meldet sich bei Bedarf.');
    notify(`${c.name} ist jetzt Interessent und kennt euer Angebot (+1 Reputation).`, 'success', 'Beratung am Empfang');
    return null;
  }
  if (v.concern === 'wartung') {
    const err = offerContract(c.id);
    if (err) return err;
    finish(id, 'angenommen', 'Wartungsvertrag abgeschlossen.');
    return null;
  }
  if (v.concern === 'bestand') {
    const t = s.tickets.find((x) => x.id === v.ticketId);
    const overdue = !!t && absNow(s) > t.deadline;
    st.changeSatisfaction(c.id, overdue ? -2 : 4);
    finish(id, 'angenommen', t ? `Sachstand zu ${t.number} besprochen.` : 'Sachstand besprochen.');
    notify(overdue ? 'Der Kunde ist verärgert, weil die Frist schon abgelaufen ist.' : 'Der Kunde ist mit der Auskunft zufrieden.', overdue ? 'warning' : 'success', 'Gespräch beendet');
    return null;
  }
  const req = visitRequest(v, s);
  if (!req.scenario) return 'Für dieses Anliegen gibt es gerade keinen passenden Auftrag.';
  const t = createTicket(req.scenario.id, c.id, true);
  if (!t) return 'Das Ticket konnte nicht angelegt werden.';
  const now = absNow(s);
  st.updateTicket(t.id, (x) => {
    x.reward = { ...x.reward, money: Math.round((x.reward.money * (v.special === 'grossauftrag' ? 1.8 : v.special === 'eilfall' ? 1.4 : 1)) / 5) * 5 };
    if (v.special === 'eilfall') {
      x.priority = 'kritisch';
      x.deadline = now + SLA_HOURS.kritisch * 60;
    }
    x.description = `Persönlich am Empfang beauftragt (${contactName(c)}). ${x.description}`;
  });
  if ((s.customers[c.id]?.status ?? 'lead') === 'lead') st.setCustomerStatus(c.id, 'interessent');
  st.changeSatisfaction(c.id, meetingRoom(s) ? 5 : 3);
  if (req.blocked) {
    // Auftrag kann gerade nicht begonnen werden: als Anfrage im Ticketsystem (dort annehmen, sobald frei)
    finish(id, 'angenommen', `Anfrage ${t.number} aufgenommen – ${req.blocked}`);
    notify(`${req.blocked} Die Anfrage ${t.number} steht im Ticketsystem und kann dort angenommen werden, sobald wieder Platz ist.`, 'info', 'Anfrage aufgenommen');
    return null;
  }
  const err = acceptTicket(t.id);
  finish(id, 'angenommen', err ? `Anfrage ${t.number} aufgenommen – ${err}` : `Auftrag ${t.number} angenommen.`);
  st.updateVisitors((vs) => {
    const x = vs.list.find((y) => y.id === id);
    if (x) x.ticketId = t.id;
  });
  return null;
}

/** Geräteannahme abschließen (Annahmeprotokoll) – das Gerät bleibt an der Theke. Rückgabe: Fehlermeldung oder null */
export function intakeVisit(id: string, form: IntakeForm): string | null {
  const v = get(id);
  if (!v || !isActive(v) || v.concern !== 'reparatur' || !v.device) return 'Der Kunde ist nicht mehr da.';
  const r = acceptDevice(v.customerId, v.device, form);
  if ('error' in r) return r.error;
  const s = gameStore.getState();
  if ((s.customers[v.customerId]?.status ?? 'lead') === 'lead') s.setCustomerStatus(v.customerId, 'interessent');
  finish(id, 'angenommen', `Gerät angenommen (${r.ticket.number}).`);
  update(id, (x) => void (x.ticketId = r.ticket.id));
  return null;
}

/** Abholung: Gerät übergeben, Ursache dokumentieren, kassieren. Rückgabe: Fehlermeldung oder null */
export function pickupVisit(id: string, causeId: string | null): string | null {
  const v = get(id);
  if (!v || !isActive(v) || v.concern !== 'abholung') return 'Der Kunde ist nicht mehr da.';
  const t = gameStore.getState().tickets.find((x) => x.id === v.ticketId);
  const d = t ? deviceOfTicket(t) : undefined;
  if (!t || !d) return 'Zu diesem Kunden gibt es kein Gerät.';
  const r = handOverDevice(d.id, causeId);
  if ('error' in r) return r.error;
  finish(id, 'angenommen', `Gerät abgeholt und bezahlt (${formatMoney(r.paid)}).`);
  if (r.text) notify(r.text, 'warning', 'Reklamation bei der Rückgabe');
  return null;
}

/** Termin für später vereinbaren (Empfangskalender). Rückgabe: Fehlermeldung oder null */
export function scheduleVisit(id: string): string | null {
  const v = get(id);
  if (!v || !isActive(v)) return 'Der Kunde ist nicht mehr da.';
  if (v.concern === 'bestand') return 'Für eine kurze Sachstandsfrage ist kein Termin nötig.';
  const c = customerById(v.customerId);
  const apt = bookAppointment({
    duration: v.concern === 'beratung' ? 30 : 45,
    kind: 'kunde',
    title: `${CONCERNS[v.concern].label} – ${c.name}`,
    detail: `${contactName(c)}, am Empfang vereinbart`,
    customerId: c.id,
    concern: v.concern,
    scenarioId: v.scenarioId,
    ticketId: v.ticketId,
  });
  if (!apt) return 'In den nächsten Tagen ist kein Termin mehr frei.';
  if (v.special === 'eilfall' || v.concern === 'notfall') gameStore.getState().changeSatisfaction(c.id, -4);
  const when = `${weekday(apt.day)}, Tag ${apt.day}, ${formatClock(apt.minute)} Uhr`;
  finish(id, 'termin', `Termin ${when}.`);
  notify(`${c.name} kommt am ${when} wieder.`, 'success', 'Termin vereinbart');
  return null;
}

/** Kunden abweisen */
export function rejectVisit(id: string): void {
  const v = get(id);
  if (!v || !isActive(v) || v.concern === 'abholung') return; // ein fertiges Gerät wird nicht verweigert
  const c = customerById(v.customerId);
  const urgent = v.special !== undefined || v.concern === 'notfall';
  gameStore.getState().changeSatisfaction(c.id, -6);
  if (urgent) gameStore.getState().addReputation(-1);
  finish(id, 'abgewiesen', 'Abgewiesen.');
  notify(`${contactName(c)} verlässt das Büro${urgent ? ' verärgert (−1 Reputation)' : ''}.`, urgent ? 'warning' : 'info', 'Kunde abgewiesen');
}

// ---------------------------------------------------------------- Anzeige
export const activeVisit = (s: GameState = gameStore.getState()): Visit | undefined => s.visitors.list.find(isActive);

/** Kurzinfo für HUD und Empfangsrechner, z. B. „Kanzlei Becker · wartet vor der Tür · noch 12 Min.“ */
export function visitorStatus(s: GameState = gameStore.getState()): string | null {
  const v = activeVisit(s);
  if (!v) return null;
  const left = Math.max(0, (v.leaveAt ?? 0) - absNow(s));
  return `${customerById(v.customerId).name} · ${STATUS_LABEL[v.status]} · noch ${left} Min.`;
}

/** Heutige Besuche, soweit schon jemand da war (zukünftige spontane Besuche bleiben unbekannt) */
export function visitsToday(s: GameState = gameStore.getState()): Visit[] {
  return s.visitors.list.filter((v) => v.day === s.time.day && v.status !== 'angekuendigt' && !(v.status === 'entfallen' && !v.outcome)).sort((a, b) => (a.arrivedAt ?? 0) - (b.arrivedAt ?? 0));
}

export const visitReward = (v: Visit): string | null => {
  const r = visitRequest(v).reward;
  return r ? formatMoney(r) : null;
};
