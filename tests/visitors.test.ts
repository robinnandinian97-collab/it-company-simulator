import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import type { Visit } from '@/types/domain';
import {
  ARRIVE_FROM,
  ARRIVE_TO,
  MIN_GAP,
  acceptVisit,
  activeVisit,
  admitVisitor,
  generateVisits,
  processVisitors,
  rejectVisit,
  scheduleVisit,
  waitVisitor,
} from '@/systems/reception/visitors';
import { processAppointments } from '@/systems/reception/appointments';

const st = () => gameStore.getState();
const abs = () => (st().time.day - 1) * 1440 + st().time.minute;
function fresh(): void {
  st().newGame();
  st().setMode('playing');
}
/** Zu Tag/Uhrzeit springen (nur Zeit, keine Verarbeitung) */
function setTime(day: number, minute: number): void {
  st().advanceMinutes((day - 1) * 1440 + minute - abs());
}
/** Kalender mit genau einem eigenen Besuch (Tag ist „erzeugt“, damit keine Zufallsbesuche dazukommen) */
function only(v: Partial<Visit> & Pick<Visit, 'concern'>): Visit {
  const day = st().time.day;
  const visit: Visit = { id: `test-${day}`, day, minute: st().time.minute, customerId: 'kanzlei-becker', status: 'angekuendigt', ...v };
  st().updateVisitors((vs) => {
    vs.list = [visit];
    vs.generatedUntil = day;
  });
  return visit;
}
const visit = (id: string) => st().visitors.list.find((v) => v.id === id)!;

test('Erzeugung: reproduzierbar, Tag 1 und Sonntage ohne Besucher, Abstand und Zeitfenster eingehalten', () => {
  fresh();
  assert.equal(generateVisits(st(), 1).length, 0, 'Tag 1 = Einführung');
  assert.ok(generateVisits(st(), 2).length >= 1, 'an Tag 2 kommt mindestens ein Besucher');
  for (let d = 2; d <= 60; d++) {
    const list = generateVisits(st(), d);
    assert.deepEqual(generateVisits(st(), d), list, `Tag ${d} nicht reproduzierbar`);
    if ((d - 1) % 7 === 6) assert.equal(list.length, 0, `Sonntag ${d}`);
    for (let i = 0; i < list.length; i++) {
      assert.ok(list[i].minute >= ARRIVE_FROM && list[i].minute <= ARRIVE_TO);
      if (i) assert.ok(list[i].minute - list[i - 1].minute >= MIN_GAP, `Tag ${d}: zu dicht hintereinander`);
    }
    assert.equal(new Set(list.map((v) => v.id)).size, list.length);
  }
});

test('Mehr Besucher bei höherer Reputation und größerem Team; verschiedene Kunden und Anliegen', () => {
  fresh();
  const total = () => Array.from({ length: 56 }, (_, i) => generateVisits(st(), i + 2).length).reduce((a, b) => a + b, 0);
  const low = total();
  gameStore.setState((s) => ({ company: { ...s.company, reputation: 85 } }));
  const high = total();
  assert.ok(high > low, `Reputation 85: ${high} Besuche, Reputation 10: ${low}`);
  const all = Array.from({ length: 56 }, (_, i) => generateVisits(st(), i + 2)).flat();
  assert.ok(new Set(all.map((v) => v.customerId)).size >= 5);
  assert.ok(new Set(all.map((v) => v.concern)).size >= 4);
});

test('Ankunft: klingelt einmal, immer nur ein Besucher gleichzeitig; Geduld läuft ab → geht (−1 Reputation)', () => {
  fresh();
  setTime(2, 8 * 60);
  processVisitors();
  assert.equal(st().visitors.generatedUntil, 2);
  const planned = st().visitors.list.filter((v) => v.day === 2);
  assert.ok(planned.length >= 1);
  assert.ok(planned.every((v) => v.status === 'angekuendigt'), 'vor der Ankunftszeit ist niemand da');

  // zwei Besucher zur selben Zeit fällig → nur einer an der Tür
  st().updateVisitors((vs) => {
    vs.list = [
      { id: 'a', day: 2, minute: 9 * 60, customerId: 'kanzlei-becker', concern: 'beratung', status: 'angekuendigt' },
      { id: 'b', day: 2, minute: 9 * 60, customerId: 'praxis-yilmaz', concern: 'beratung', status: 'angekuendigt' },
    ];
  });
  setTime(2, 9 * 60);
  processVisitors();
  processVisitors();
  assert.equal(st().visitors.list.filter((v) => v.status === 'wartet').length, 1);
  const first = activeVisit()!;
  const arrived = first.arrivedAt;
  processVisitors();
  assert.equal(activeVisit()!.arrivedAt, arrived, 'erneute Verarbeitung löst die Ankunft nicht erneut aus');

  const rep = st().company.reputation;
  st().advanceMinutes(first.leaveAt! - abs());
  processVisitors();
  assert.equal(visit(first.id).status, 'gegangen');
  assert.equal(st().company.reputation, rep - 1);
  // danach kommt der zweite Besucher an die Tür
  processVisitors();
  assert.equal(activeVisit()?.status, 'wartet');
  assert.notEqual(activeVisit()!.id, first.id);
});

test('Speichern/Laden: wartender Besucher wird nicht erneut ausgelöst; alter Spielstand ohne Besucher', () => {
  fresh();
  setTime(3, 10 * 60);
  only({ concern: 'beratung' });
  processVisitors();
  const before = JSON.stringify(st().visitors);
  const saved = JSON.parse(JSON.stringify(st().snapshot()));
  st().hydrate(JSON.parse(JSON.stringify(saved)));
  st().setMode('playing');
  processVisitors();
  assert.equal(JSON.stringify(st().visitors), before);

  const old = JSON.parse(JSON.stringify(saved));
  delete old.visitors;
  st().hydrate(old);
  st().setMode('playing');
  processVisitors();
  assert.equal(st().visitors.generatedUntil, 3);
  assert.ok(st().visitors.list.every((v) => v.day === 3));
});

test('Annehmen: Ticket im Ticketsystem (in Bearbeitung), Besuch erledigt', () => {
  fresh();
  setTime(2, 10 * 60);
  const v = only({ concern: 'notfall' });
  processVisitors();
  assert.equal(visit(v.id).status, 'wartet');
  assert.ok(visit(v.id).scenarioId, 'Auftragsvorlage bei Ankunft festgelegt');
  admitVisitor(v.id);
  assert.equal(visit(v.id).status, 'empfang');
  assert.equal(acceptVisit(v.id), null);
  const done = visit(v.id);
  assert.equal(done.status, 'angenommen');
  const t = st().tickets.find((x) => x.id === done.ticketId)!;
  assert.ok(t, 'Ticket angelegt');
  assert.equal(t.status, 'in_bearbeitung');
  assert.equal(t.customerId, 'kanzlei-becker');
  assert.match(t.description, /am Empfang/);
});

test('Eilfall: kritische Priorität und höhere Vergütung; Abweisen kostet Reputation', () => {
  fresh();
  setTime(2, 10 * 60);
  const v = only({ concern: 'notfall', special: 'eilfall' });
  processVisitors();
  acceptVisit(v.id);
  const t = st().tickets.find((x) => x.id === visit(v.id).ticketId)!;
  assert.equal(t.priority, 'kritisch');
  assert.equal(t.deadline, abs() + 4 * 60);

  setTime(4, 10 * 60);
  const w = only({ concern: 'notfall' });
  processVisitors();
  const rep = st().company.reputation;
  rejectVisit(w.id);
  assert.equal(visit(w.id).status, 'abgewiesen');
  assert.equal(st().company.reputation, rep - 1);
});

test('Termin vereinbaren: Eintrag im Empfangskalender, Kunde kommt zum Termin mit demselben Anliegen wieder', () => {
  fresh();
  setTime(2, 10 * 60);
  processAppointments();
  const v = only({ concern: 'netzwerk' });
  processVisitors();
  const scenario = visit(v.id).scenarioId;
  waitVisitor(v.id);
  assert.equal(visit(v.id).status, 'wartebereich');
  assert.equal(visit(v.id).leaveAt, abs() + 90);
  assert.equal(scheduleVisit(v.id), null);
  assert.equal(visit(v.id).status, 'termin');
  const apt = st().appointments.list.find((a) => a.concern === 'netzwerk' && a.customerId === 'kanzlei-becker')!;
  assert.ok(apt, 'Termin im Kalender');
  assert.ok(apt.day > 2);

  setTime(apt.day, apt.minute);
  processAppointments();
  processVisitors(); // Tag erzeugen + Folgebesuch anlegen
  processVisitors();
  const back = st().visitors.list.find((x) => x.appointmentId === apt.id)!;
  assert.ok(back, 'Folgebesuch angelegt');
  assert.equal(back.scenarioId, scenario);
  assert.equal(st().visitors.list.filter((x) => x.appointmentId === apt.id).length, 1, 'genau einmal');
  assert.ok(back.status === 'wartet' || back.status === 'angekuendigt');
});

test('Großer Zeitsprung: verpasster Besuch entfällt ohne Strafe; Tagesende beendet ausstehende Besuche', () => {
  fresh();
  setTime(2, 9 * 60);
  const v = only({ concern: 'beratung' });
  setTime(2, 13 * 60);
  const rep = st().company.reputation;
  processVisitors();
  assert.equal(visit(v.id).status, 'entfallen');
  assert.equal(st().company.reputation, rep);

  const w = only({ concern: 'beratung', minute: 17 * 60 });
  st().updateVisitors((vs) => void (vs.list[0].minute = 17 * 60));
  setTime(2, 18 * 60 + 5);
  processVisitors();
  assert.equal(visit(w.id).status, 'entfallen');
});
