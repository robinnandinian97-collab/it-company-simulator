import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import { HORIZON, agenda, entriesFor, generateDay, processAppointments } from '@/systems/reception/appointments';
import { checkout } from '@/systems/wholesale/wholesale';
import { createTicket, acceptTicket } from '@/systems/tickets/tickets';

function fresh(): void {
  gameStore.getState().newGame();
  gameStore.getState().setMode('playing');
}
const st = () => gameStore.getState();
/** Zu einem Spieltag/Uhrzeit springen und die Terminverarbeitung laufen lassen */
function goTo(day: number, minute = 8 * 60): void {
  const now = (st().time.day - 1) * 1440 + st().time.minute;
  st().advanceMinutes((day - 1) * 1440 + minute - now);
  processAppointments();
}

test('Tag 1 enthält die bisherigen festen Termine', () => {
  fresh();
  processAppointments();
  const d1 = st().appointments.list.filter((a) => a.day === 1);
  assert.deepEqual(
    d1.map((a) => a.title),
    ['Lieferung Hardware (Büro-Express)', 'Kundengespräch – Bäckerei Schmitz', 'Wartung Klimagerät Serverraum'],
  );
});

test('Termine werden für heute bis zum Horizont erzeugt – genau einmal, ohne Duplikate', () => {
  fresh();
  processAppointments();
  assert.equal(st().appointments.generatedUntil, 1 + HORIZON);
  const ids = st().appointments.list.map((a) => a.id);
  processAppointments();
  processAppointments();
  assert.deepEqual(st().appointments.list.map((a) => a.id), ids, 'erneute Verarbeitung darf nichts ändern');
  assert.equal(new Set(ids).size, ids.length, 'IDs müssen eindeutig sein');
});

test('Termine ändern sich über die Spieltage; vergangene Tage werden entfernt', () => {
  fresh();
  processAppointments();
  const titlesDay1 = st().appointments.list.filter((a) => a.day === 1).map((a) => a.title).join('|');
  goTo(9);
  const days = new Set(st().appointments.list.map((a) => a.day));
  assert.ok([...days].every((d) => d >= 9 && d <= 9 + HORIZON), `Tage im Kalender: ${[...days].join(',')}`);
  assert.equal(st().appointments.generatedUntil, 9 + HORIZON);
  // über mehrere Wochen: verschiedene Anlässe, Kunden und Uhrzeiten
  const titles = new Set<string>();
  const minutes = new Set<number>();
  for (let d = 2; d <= 40; d++) for (const a of generateDay(st(), d)) {
    titles.add(a.title);
    minutes.add(a.minute);
  }
  assert.ok(titles.size >= 10, `nur ${titles.size} verschiedene Termine`);
  assert.ok(minutes.size >= 8, `nur ${minutes.size} verschiedene Uhrzeiten`);
  assert.notEqual(titlesDay1, st().appointments.list.filter((a) => a.day === 9).map((a) => a.title).join('|'));
});

test('Erzeugung ist reproduzierbar, Termine eines Tages überschneiden sich nicht im Beginn', () => {
  fresh();
  for (let d = 2; d <= 30; d++) {
    const a = generateDay(st(), d);
    assert.deepEqual(generateDay(st(), d), a, `Tag ${d} nicht reproduzierbar`);
    assert.equal(new Set(a.map((x) => x.minute)).size, a.length, `Tag ${d}: doppelte Uhrzeit`);
  }
  // Termine im Haus überschneiden sich nicht (Abwesenheiten wie der Berufsschultag ausgenommen)
  for (let d = 2; d <= 60; d++) {
    const inHouse = generateDay(st(), d).filter((x) => !(x.kind === 'extern' && x.duration >= 240));
    for (const a of inHouse) for (const b of inHouse) {
      if (a === b) continue;
      assert.ok(a.minute + a.duration <= b.minute || b.minute + b.duration <= a.minute, `Tag ${d}: ${a.title} ↔ ${b.title}`);
    }
  }
  // Sonntag (Tag 7, 14, …) ist geschlossen
  assert.equal(generateDay(st(), 7).length, 0);
});

test('Kalender bleibt beim Speichern/Laden erhalten; alte Spielstände starten am aktuellen Tag', () => {
  fresh();
  goTo(4);
  const saved = JSON.parse(JSON.stringify(st().snapshot()));
  const list = JSON.stringify(st().appointments.list);
  st().hydrate(JSON.parse(JSON.stringify(saved)));
  st().setMode('playing');
  processAppointments();
  assert.equal(JSON.stringify(st().appointments.list), list, 'Laden darf keine Termine neu würfeln');

  const old = JSON.parse(JSON.stringify(saved));
  delete old.appointments;
  st().hydrate(old);
  st().setMode('playing');
  processAppointments();
  assert.equal(Math.min(...st().appointments.list.map((a) => a.day)), 4);
  assert.equal(st().appointments.generatedUntil, 4 + HORIZON);
});

test('Anzeige: vergangene Termine heute ausgeblendet, laufende markiert', () => {
  fresh();
  processAppointments();
  goTo(1, 11 * 60 + 10); // Kundengespräch 11:00–12:00 läuft
  const plan = agenda();
  assert.equal(plan.done, 1, 'die Lieferung um 09:30 ist vorbei');
  assert.equal(plan.today[0].title, 'Kundengespräch – Bäckerei Schmitz');
  assert.ok(plan.today[0].running);
  goTo(1, 23 * 60);
  assert.equal(agenda().today.length, 0);
  assert.equal(agenda().upcoming.length, HORIZON);
});

test('Verknüpfung: Lieferungen und Ticketfristen erscheinen im Kalender ihres Tages', () => {
  fresh();
  gameStore.setState((s) => ({ company: { ...s.company, money: 20000 } }));
  processAppointments();
  checkout([{ componentId: 'ssd-500', qty: 1, source: 'katalog' }], () => 0); // kürzeste Spanne, 08:00
  const eta = st().wholesale.orders.at(-1)!.lines[0].eta;
  const etaDay = Math.floor(eta / 1440) + 1;
  assert.ok(entriesFor(st(), etaDay).some((e) => e.source === 'grosshandel'));
  const t = createTicket('dns-wrong', 'kanzlei-becker', true);
  assert.ok(t, 'Ticket erzeugt');
  acceptTicket(t!.id);
  const deadlineDay = Math.floor(st().tickets.find((x) => x.id === t!.id)!.deadline / 1440) + 1;
  assert.ok(entriesFor(st(), deadlineDay).some((e) => e.source === 'tickets'));
});
