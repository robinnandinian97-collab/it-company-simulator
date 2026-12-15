import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore, type PersistedState } from '@/state/gameStore';
import { RES_HOUSES, RES_UNITS } from '@/data/residential';
import { emittedLevel, perceived, sightRange, wakeThreshold } from '@/systems/residential/noise';
import { LOOT_TABLES, rollLoot } from '@/systems/residential/loot';
import { homeBlocked, homeBreakIn, homeDetected, homeEntryOptions, homeLeave, homeSearch, homeTakeDevice, isEmptied, isTaken, processHomes, RESTOCK_DAYS, windowTilted } from '@/systems/residential/burglary';
import { searchablesOf } from '@/systems/residential/interior';
import { buyBasement } from '@/systems/underground/underground';
import { giveItem, useItem } from '@/systems/inventory/inventory';
import { seeded } from '@/systems/underground/model';
import { hasApi } from '../core/api';

const st = () => gameStore.getState();
const efh = RES_UNITS.find((u) => RES_HOUSES.find((h) => h.id === u.house)!.type === 'efh')!;
const mfhUpper = RES_UNITS.find((u) => {
  const h = RES_HOUSES.find((x) => x.id === u.house)!;
  return h.type === 'mfh' && h.rooms.some((r) => r.unit === u.id && r.floor > 0);
})!;

function ready(opts: { tools?: boolean; time?: number } = {}): void {
  st().newGame();
  st().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, level: 10, money: 300000 }, time: { day: 4, minute: opts.time ?? 23 * 60 } }));
  assert.equal(buyBasement(), null);
  if (opts.tools !== false) {
    giveItem('dietrich');
    giveItem('glasschneider');
    giveItem('rucksack');
    useItem(st().playerInv.items.find((e) => e.def === 'rucksack')!.uid);
  }
}
/** sicher einsteigen (Zufall: bis zu 40 Versuche über mehrere Nächte) */
function enter(unit = efh.id): void {
  for (let k = 0; k < 40 && !st().homes.run; k++) {
    st().updateHomes((x) => (x.attempts = {}));
    homeBreakIn(unit, 'hintertuer', 1);
  }
  assert.ok(st().homes.run, 'Einbruch gestartet');
}

test('Geräusche: Schuhe/Ducken dämpfen, Entfernung, Wände und Decken schwächen ab, Aufmerksame wachen früher', () => {
  assert.ok(emittedLevel('schritt', { quietShoes: true, crouched: false }) < emittedLevel('schritt', { quietShoes: false, crouched: false }));
  assert.ok(emittedLevel('schublade', { quietShoes: false, crouched: true }) < emittedLevel('schublade', { quietShoes: false, crouched: false }));
  assert.equal(emittedLevel('umstossen', { quietShoes: true, crouched: true }), 0.7);
  const near = perceived(0.5, 10, 1, 0, 0);
  assert.ok(near > perceived(0.5, 10, 6, 0, 0));
  assert.ok(perceived(0.5, 10, 3, 0, 0) > perceived(0.5, 10, 3, 1, 0));
  assert.ok(perceived(0.5, 10, 3, 0, 0) > perceived(0.5, 10, 3, 0, 1));
  assert.equal(perceived(0.5, 10, 11, 0, 0), 0);
  assert.ok(wakeThreshold(0.9, true) < wakeThreshold(0.2, true));
  assert.ok(wakeThreshold(0.5, false) < wakeThreshold(0.5, true));
  assert.ok(sightRange(true, false, false) > sightRange(false, false, false));
  assert.ok(sightRange(false, true, true) < sightRange(false, false, true));
});

test('Beute: viele Nieten, Wohlstand bringt mehr Bargeld und Schmuck, Datenträger mit Analyse-Seed', () => {
  const rnd = seeded(3);
  let empty = 0;
  let cashPoor = 0;
  let cashRich = 0;
  let jewelPoor = 0;
  let jewelRich = 0;
  for (let i = 0; i < 3000; i++) {
    if (!rollLoot('nachttisch', 0.5, rnd).length) empty++;
    for (const r of rollLoot('kleiderschrank', 0.1, rnd)) {
      if (r.def === 'bargeld') cashPoor += r.qty;
      if (r.def === 'halskette' || r.def === 'armbanduhr') jewelPoor++;
    }
    for (const r of rollLoot('kleiderschrank', 0.95, rnd)) {
      if (r.def === 'bargeld') cashRich += r.qty;
      if (r.def === 'halskette' || r.def === 'armbanduhr') jewelRich++;
    }
  }
  assert.ok(Math.abs(empty / 3000 - LOOT_TABLES.nachttisch.empty) < 0.04, `leer ${empty / 3000}`);
  assert.ok(cashRich > cashPoor * 1.5, `Bargeld ${cashPoor} → ${cashRich}`);
  assert.ok(jewelRich > jewelPoor, `Schmuck ${jewelPoor} → ${jewelRich}`);
  const usb = Array.from({ length: 400 }, () => rollLoot('schreibtisch', 0.5, rnd)).flat().find((r) => r.def === 'usb-stick')!;
  assert.ok(usb && typeof usb.data?.seed === 'number');
});

test('Voraussetzungen und Zugänge: nachts, Keller, Werkzeug, gekipptes Fenster, Obergeschoss ohne Fenster', () => {
  ready({ time: 14 * 60 });
  assert.match(homeBlocked(st(), efh.id) ?? '', /nachts/i);
  st().newGame();
  gameStore.setState({ time: { day: 4, minute: 23 * 60 } });
  assert.match(homeBlocked(st(), efh.id) ?? '', /Keller/);
  ready({ tools: false });
  assert.equal(homeBlocked(st(), efh.id), null);
  const opts = homeEntryOptions(efh.id);
  assert.ok(opts.every((o) => o.id === 'fenster' || (!o.available && /Dietrich/.test(o.reason ?? ''))));
  ready();
  const back = homeEntryOptions(efh.id).find((o) => o.id === 'hintertuer')!;
  assert.ok(back.available && back.chance > 0.5);
  const win = homeEntryOptions(efh.id).find((o) => o.id === 'fenster')!;
  assert.equal(win.available, windowTilted(efh.id, 4, 23 * 60));
  assert.ok(!homeEntryOptions(mfhUpper.id).some((o) => o.id === 'fenster'), 'Obergeschoss: kein Fenster');
  // gekippte Fenster: manche Nächte ja, manche nein
  const nights = Array.from({ length: 60 }, (_, d) => windowTilted(efh.id, d + 1, 23 * 60)).filter(Boolean).length;
  assert.ok(nights > 5 && nights < 35, `${nights}/60 Nächte gekippt`);
  // Observation sperrt
  st().updateNight((n) => (n.wanted.nightBanUntil = 9));
  assert.match(homeBlocked(st(), efh.id) ?? '', /Observation/);
});

test('Schloss: Güte entscheidet mit, Fehlversuche sind laut, nach drei Fehlversuchen klemmt es', () => {
  ready();
  let ok0 = 0;
  let ok1 = 0;
  for (let i = 0; i < 300; i++) {
    st().updateHomes((x) => {
      x.attempts = {};
      x.run = null;
    });
    if (homeBreakIn(efh.id, 'haustuer', 0).ok) ok0++;
    st().updateHomes((x) => {
      x.attempts = {};
      x.run = null;
    });
    if (homeBreakIn(efh.id, 'haustuer', 1).ok) ok1++;
  }
  assert.ok(ok1 > ok0 * 2 && ok1 > 150, `Güte 0: ${ok0}, Güte 1: ${ok1}`);
  st().updateHomes((x) => {
    x.run = null;
    x.attempts = { [efh.id]: { day: 4, n: 3 } };
  });
  const r = homeBreakIn(efh.id, 'haustuer', 1);
  assert.equal(r.ok, false);
  assert.match(r.text, /klemmt/);
  st().updateHomes((x) => (x.attempts = {}));
  // Fehlschlag liefert Lärm
  let fail = null;
  for (let i = 0; i < 50 && !fail; i++) {
    const t = homeBreakIn(efh.id, 'haustuer', 0);
    if (!t.ok) fail = t;
    st().updateHomes((x) => {
      x.run = null;
      x.attempts = {};
    });
  }
  assert.equal(fail?.noise, 'schloss');
});

test('Durchsuchen und Mitnehmen: Funde als Diebesgut ins Inventar, Behälter leer bis zum Nachfüllen, Gerät weg', () => {
  ready();
  assert.match(homeSearch(searchablesOf(efh.id)[0].id).text, /in keiner Wohnung/);
  enter();
  const containers = searchablesOf(efh.id).filter((i) => !['laptop', 'pc', 'tv', 'konsole'].includes(i.search!));
  let found = 0;
  for (const c of containers) {
    const r = homeSearch(c.id);
    assert.ok(r.ok, r.text);
    found += r.found?.length ?? 0;
    assert.ok(isEmptied(c.id));
    assert.match(homeSearch(c.id).text, /schon durchsucht/);
  }
  // jeder Fund liegt als Diebesgut im Inventar (gestohlene Ware stapelt nie mit eigener)
  for (const t of st().homes.run!.taken) assert.ok(st().playerInv.items.some((e) => e.def === t.def && e.stolen), `${t.def} als Diebesgut`);
  assert.equal(st().homes.run!.searched.length, containers.length);
  // nach RESTOCK_DAYS wieder gefüllt
  gameStore.setState((s) => ({ time: { ...s.time, day: s.time.day + RESTOCK_DAYS } }));
  assert.ok(!isEmptied(containers[0].id));
  void found;
  // Gerät mitnehmen (falls vorhanden): Fernseher ohne Platz zu schwer
  const tv = searchablesOf(efh.id).find((i) => i.search === 'tv');
  if (tv) {
    const r = homeTakeDevice(tv.id);
    if (r.ok) {
      assert.ok(isTaken(tv.id));
      assert.ok(st().playerInv.items.some((e) => e.def === 'fernseher' && e.stolen));
      assert.match(homeTakeDevice(tv.id).text, /schon weg/);
    } else assert.match(r.text, /Zu schwer/);
  }
});

test('Entdeckung → Polizei → Festnahme (Diebesgut weg, Strafe, Observation); Verlassen mit/ohne Handschuhe', () => {
  ready();
  enter();
  giveItem('ring', 1, { stolen: true });
  const money = st().company.money;
  assert.ok(homeDetected('Testperson').ok);
  const run = st().homes.run!;
  assert.ok(run.detected && run.policeAt! > (st().time.day - 1) * 1440 + st().time.minute);
  assert.ok(st().night.wanted.level > 0.5);
  gameStore.setState({ time: { day: Math.floor(run.policeAt! / 1440) + 1, minute: run.policeAt! % 1440 } });
  processHomes();
  assert.equal(st().homes.run, null);
  assert.equal(st().homes.stats.arrests, 1);
  assert.ok(st().company.money < money);
  assert.equal(st().playerInv.items.filter((e) => e.stolen).length, 0);
  assert.ok(st().night.wanted.nightBanUntil >= st().time.day);
  // Verlassen: ohne Handschuhe mehr Fahndung als mit
  const leaveWith = (gloves: boolean): number => {
    ready();
    if (gloves) {
      giveItem('handschuhe');
      useItem(st().playerInv.items.find((e) => e.def === 'handschuhe')!.uid);
    }
    enter();
    const before = st().night.wanted.level;
    assert.ok(homeLeave().ok);
    assert.equal(st().homes.run, null);
    assert.equal(st().homes.hits[efh.id].length, 1);
    return st().night.wanted.level - before;
  };
  const bare = leaveWith(false);
  const gloved = leaveWith(true);
  assert.ok(bare > gloved, `ohne ${bare} > mit ${gloved}`);
});

test('Speichern/Laden des Einbruchszustands; alter Spielstand; Kern gibt Aktionen frei', () => {
  ready();
  enter();
  homeSearch(searchablesOf(efh.id)[0].id);
  const snap = st().snapshot();
  const before = structuredClone(st().homes);
  st().newGame();
  st().hydrate(structuredClone(snap));
  assert.deepEqual(st().homes, before);
  const old = structuredClone(snap) as Partial<PersistedState>;
  delete old.homes;
  st().hydrate(old as PersistedState);
  assert.equal(st().homes.run, null);
  assert.deepEqual(st().homes.stats, { breakIns: 0, detected: 0, arrests: 0, lootValue: 0 });
  assert.ok(hasApi('residential/burglary.homeBreakIn'));
  assert.ok(hasApi('residential/burglary.homeSearch'));
  assert.ok(!hasApi('residential/burglary.processHomes'));
});
