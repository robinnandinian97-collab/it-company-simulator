import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore, type PersistedState } from '@/state/gameStore';
import type { Ticket } from '@/types/domain';
import type { LootItem } from '@/types/night';
import { BUILDING_PROFILES, BUSINESS_TIERS, NIGHT_LAYOUTS, WANTED, createNightState } from '@/data/night';
import { SITES } from '@/data/fleet';
import { absMinute, isNight, isOpenAt, nightOf, phaseAt } from '@/systems/night/time';
import { buildingLootValue, createBuilding, hasAlarm, scoutBuilding, tickBuilding } from '@/systems/night/buildings';
import { activeCameras, cameraStrength, coneStrength, entryOptions, entryTriggersAlarm } from '@/systems/night/security';
import { createGuardSim, guardActivity, stepGuard } from '@/systems/night/guards';
import { bagCapacity, carryProblem, carrySpeed, fencePrice, lootValue, rollLoot } from '@/systems/night/loot';
import { acceptMission, countsFor, generateMissions } from '@/systems/night/missions';
import { accountsWatched, coverFactor, dailyWanted, riskFactor, stars } from '@/systems/night/wanted';
import { expandBusiness, fenceItem, fenceQuote, storeStash, stripServer } from '@/systems/night/business';
import { breakIn, breakInBlocked, disarmAlarm, dropLoot, leaveBuilding, processNight, reportDetection, takeLoot } from '@/systems/night/night';
import { buyBasement, withdraw } from '@/systems/underground/underground';
import { buyVehicle } from '@/systems/field/fieldservice';
import { seeded } from '@/systems/underground/model';

const st = () => gameStore.getState();
const n = () => st().night;
const B = 'kanzlei-becker';

function setTime(day: number, minute: number): void {
  gameStore.setState({ time: { day, minute } });
  processNight();
}
function fresh(level = 10): void {
  st().newGame();
  st().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, level, money: 300000, reputation: 50 } }));
  processNight();
}
/** Keller, Fahrzeug, vor dem Gebäude, 23:00 */
function ready(building = B, day = 2): void {
  fresh();
  assert.equal(buyBasement(), null);
  assert.equal(buyVehicle('servicewagen'), null);
  setTime(day, 23 * 60);
  st().setField({ at: building, vehicleId: st().fleet.vehicles[0].id });
}
function withRandom<T>(v: number, fn: () => T): T {
  const r = Math.random;
  Math.random = () => v;
  try {
    return fn();
  } finally {
    Math.random = r;
  }
}
function solvedTicket(id: string, customerId: string, kind: Ticket['kind']): Ticket {
  return { id, number: id, customerId, title: 'Testauftrag', description: '', priority: 'normal', difficulty: 'einfach', status: 'geloest', tasks: [], reward: { money: 0, xp: 0, reputation: 0 }, kind, scenario: 't', created: 0, deadline: 0, offerExpires: 0, solved: true, helpUsed: 0 } as unknown as Ticket;
}

// ------------------------------------------------------------------ TimeSystem
test('TimeSystem: Tagesabschnitte, Nacht über Mitternacht, Öffnungszeiten', () => {
  assert.equal(phaseAt(6 * 60), 'morgen');
  assert.equal(phaseAt(12 * 60), 'tag');
  assert.equal(phaseAt(19 * 60), 'abend');
  assert.equal(phaseAt(23 * 60), 'nacht');
  assert.equal(phaseAt(2 * 60), 'nacht');
  assert.ok(isNight(22 * 60) && isNight(4 * 60 + 59) && !isNight(5 * 60));
  assert.equal(nightOf(3, 2 * 60), 2);
  assert.equal(nightOf(3, 23 * 60), 3);
  assert.ok(isOpenAt(9 * 60, 8 * 60, 18 * 60) && !isOpenAt(18 * 60, 8 * 60, 18 * 60));
  assert.equal(absMinute({ day: 2, minute: 30 }), 1470);
});

// ------------------------------------------------------------------ BuildingStateSystem
test('Gebäude: alle Kundengebäude mit Typ, Sicherheit, Ausstattung, Fenstern, Tür, Alarm, Wachdienst', () => {
  fresh(1);
  const ids = Object.keys(n().buildings);
  assert.deepEqual(ids.sort(), Object.keys(SITES).sort());
  for (const b of Object.values(n().buildings)) {
    assert.equal(b.kind, SITES[b.id].template);
    assert.equal(b.windows.length, NIGHT_LAYOUTS[b.kind].windows.length);
    assert.ok(b.security >= 1 && b.security <= 5);
    assert.ok(b.equipment.length > 0, `${b.id} ohne Ausstattung`);
    assert.ok(buildingLootValue(b) > 0);
    // jedes Gerät liegt auf einem eigenen Platz des Grundrisses
    const spots = b.equipment.map((d) => d.spot);
    assert.equal(new Set(spots).size, spots.length);
    assert.ok(spots.every((sp) => sp >= 0 && sp < NIGHT_LAYOUTS[b.kind].spots.length));
    assert.match(b.alarmCode, /^\d{4}$/);
    assert.equal(!!b.guard, !!BUILDING_PROFILES[b.id]?.guard);
  }
  // Tagsüber (Tag 1, 08:00 bei Spielbeginn) hat die Kanzlei offen
  assert.equal(n().buildings[B].door, 'offen');
  assert.equal(n().buildings[B].alarm, 'aus');
});

test('Gebäude: Zustände wechseln im Tagesverlauf – nachts verschlossen, nicht immer gleich', () => {
  fresh(1);
  const forgotten: number[] = [];
  const doors = new Set<string>();
  for (let day = 2; day <= 31; day++) {
    setTime(day, 12 * 60);
    assert.equal(n().buildings[B].door, 'offen');
    setTime(day, 23 * 60);
    const b = n().buildings['baeckerei-schmitz'];
    assert.notEqual(n().buildings[B].door, 'offen');
    assert.equal(n().buildings[B].alarm === 'scharf' || n().buildings[B].alarm === 'aus', true);
    doors.add(b.door);
    forgotten.push(b.windows.filter((w) => w === 'offen' || w === 'gekippt').length);
  }
  const nightsWithOpenWindow = forgotten.filter((c) => c > 0).length;
  assert.ok(nightsWithOpenWindow > 0, 'nie ein Fenster offen geblieben');
  assert.ok(nightsWithOpenWindow < 30, 'jede Nacht ein Fenster offen – zu vorhersehbar');
  assert.ok(doors.size >= 1);
});

test('Gebäude: Sicherheitsdienst wird für die Nacht eingeteilt und hat einen Dienstplan', () => {
  fresh(1);
  let duty = 0;
  for (let day = 2; day <= 21; day++) {
    setTime(day, 23 * 60);
    if (n().buildings['gesundheitszentrum-sued'].guard?.onDuty) duty++;
  }
  assert.ok(duty >= 15, `Gesundheitszentrum nur ${duty}/20 Nächte bewacht`);
  const g = n().buildings['gesundheitszentrum-sued'].guard!;
  assert.equal(guardActivity({ ...g, onDuty: true }, 23 * 60 + 30), 'dienst');
  assert.equal(guardActivity({ ...g, onDuty: true }, 23 * 60 + 3), 'pause');
  assert.equal(guardActivity({ ...g, onDuty: true }, 12 * 60), 'frei');
  assert.equal(guardActivity({ ...g, onDuty: false }, 23 * 60 + 30), 'frei');
  // Bäckerei hat keinen Wachdienst
  assert.equal(n().buildings['baeckerei-schmitz'].guard, null);
});

test('Gebäude: Zustand bleibt über Speichern und Laden (Neustart) erhalten', () => {
  fresh(1);
  setTime(3, 23 * 60);
  st().updateNight((x) => void (x.buildings[B].intel.alarmCode = true));
  const save = JSON.parse(JSON.stringify(st().snapshot())) as PersistedState;
  const before = JSON.stringify(n().buildings[B]);
  st().newGame();
  assert.deepEqual(n().buildings, {});
  st().hydrate(save);
  assert.equal(JSON.stringify(n().buildings[B]), before);
  // alter Spielstand ohne Nachtsystem: Standardwerte
  const old = JSON.parse(JSON.stringify(save)) as Partial<PersistedState>;
  delete old.night;
  st().hydrate(old as PersistedState);
  assert.deepEqual(n(), createNightState());
  processNight();
  assert.equal(Object.keys(n().buildings).length, Object.keys(SITES).length);
});

test('Tagesauftrag mit Folgen: erledigter Vor-Ort-Auftrag liefert Grundriss, Kameras und Ausstattung', () => {
  fresh(1);
  assert.equal(n().buildings[B].intel.layout, false);
  gameStore.setState((s) => ({ tickets: [...s.tickets, solvedTicket('t-onsite', B, 'onsite'), solvedTicket('t-remote', 'praxis-yilmaz', 'remote')] }));
  processNight();
  const b = n().buildings[B];
  assert.ok(b.jobsDone.includes('t-onsite'));
  assert.equal(b.intel.layout, true);
  assert.equal(b.intel.equipment, true);
  assert.equal(b.intel.cameras, b.cameras > 0);
  assert.ok(b.intel.notes[0].includes('Testauftrag'));
  // Fernwartung: nur die Ausstattung
  const p = n().buildings['praxis-yilmaz'];
  assert.equal(p.intel.equipment, true);
  assert.equal(p.intel.layout, false);
  // nicht doppelt auswerten
  processNight();
  assert.equal(n().buildings[B].jobsDone.filter((x) => x === 't-onsite').length, 1);
});

test('Gebäudeerkundung: beobachtete Fenster/Tür werden mit Zeitpunkt gespeichert', () => {
  fresh(1);
  setTime(2, 14 * 60);
  assert.equal(scoutBuilding('architekt-lindner'), null);
  const o = n().buildings['architekt-lindner'].intel.observed!;
  assert.equal(o.at, absMinute({ day: 2, minute: 14 * 60 }));
  assert.deepEqual(o.windows, n().buildings['architekt-lindner'].windows);
  assert.equal(n().buildings['architekt-lindner'].intel.equipment, true);
});

// ------------------------------------------------------------------ SecuritySystem
test('Sicherheit: Sichtkegel, Kameras, Einstiegswege und Alarmkontakte', () => {
  assert.ok(coneStrength(0, 0, 0, 90, 10, 5, 0) > 0.5);
  assert.equal(coneStrength(0, 0, 0, 90, 10, -5, 0), 0); // hinter der Kamera
  assert.equal(coneStrength(0, 0, 0, 90, 10, 20, 0), 0); // zu weit
  assert.ok(coneStrength(0, 0, 0, 90, 10, 2, 0) > coneStrength(0, 0, 0, 90, 10, 8, 0));
  const cam = NIGHT_LAYOUTS.buero.cameras[0];
  assert.ok(cameraStrength(cam, 0, 0, 3, 3, false) > 0);
  fresh(1);
  setTime(2, 23 * 60);
  const b = structuredClone(n().buildings[B]);
  assert.equal(activeCameras(b).length, b.cameras);
  b.door = 'verriegelt';
  b.windows = ['offen', 'verriegelt'];
  const opts = entryOptions(b, false);
  assert.ok(!opts.some((o) => o.method === 'code'));
  assert.equal(opts.find((o) => o.method === 'fenster' && o.window === 1)!.blocked, 'Fenster ist verriegelt.');
  assert.equal(opts.find((o) => o.method === 'fenster' && o.window === 0)!.chance, 1);
  assert.ok(opts.find((o) => o.method === 'tuer')!.chance < 0.5);
  assert.ok(entryOptions(b, true).some((o) => o.method === 'code'));
  b.alarm = 'scharf';
  assert.equal(entryTriggersAlarm(b, 2, 'tuer', undefined), true);
  assert.equal(entryTriggersAlarm(b, 2, 'code', undefined), false);
  assert.equal(entryTriggersAlarm(b, 2, 'fenster', 0), false); // offenes Fenster: kein Kontakt
  assert.equal(hasAlarm({ ...b, baseSecurity: 1, breakIns: 0, alertUntil: 0 }, 2), false);
});

// ------------------------------------------------------------------ NPCSecuritySystem
test('Wachen: Patrouille, Erkennung im Blickfeld, geduckt schwerer zu sehen, Verfolgung und Stellen', () => {
  const L = NIGHT_LAYOUTS.buero;
  const g = createGuardSim(L);
  const start = { x: g.x, z: g.z };
  for (let i = 0; i < 60; i++) stepGuard(g, L, 0.1, null, 1, 'dienst');
  assert.ok(Math.hypot(g.x - start.x, g.z - start.z) > 2, 'Wache bewegt sich nicht');
  // Spieler direkt vor der Wache → nach spätestens 3 s erkannt
  const g2 = createGuardSim(L);
  g2.dir = 0;
  let spotted = false;
  for (let i = 0; i < 30 && !spotted; i++) spotted = stepGuard(g2, L, 0.1, { x: g2.x + 3, z: g2.z, crouch: false, noise: 0 }, 1, 'dienst').spotted;
  assert.ok(spotted);
  assert.equal(g2.mode, 'verfolgung');
  // geduckt am Rand der Reichweite: nicht erkannt
  const g3 = createGuardSim(L);
  g3.dir = 0;
  let s3 = false;
  for (let i = 0; i < 30; i++) s3 = s3 || stepGuard(g3, L, 0.1, { x: g3.x + 6.5, z: g3.z, crouch: true, noise: 0 }, 1, 'dienst').spotted;
  assert.equal(s3, false);
  // hinter der Wache, still: nicht erkannt; Pause: Wache ist frei → keine Wahrnehmung
  const g4 = createGuardSim(L);
  g4.dir = 0;
  assert.equal(stepGuard(g4, L, 1, { x: g4.x - 2, z: g4.z, crouch: false, noise: 0 }, 1, 'dienst').seeing, 0);
  assert.equal(stepGuard(g4, L, 1, { x: g4.x + 2, z: g4.z, crouch: false, noise: 0 }, 1, 'frei').seeing, 0);
  // Verfolgung: Spieler bleibt stehen → gestellt
  let caught = false;
  for (let i = 0; i < 40 && !caught; i++) caught = stepGuard(g2, L, 0.1, { x: start.x + 3, z: start.z, crouch: false, noise: 0 }, 1, 'dienst').caught;
  assert.ok(caught);
});

// ------------------------------------------------------------------ LootSystem
test('Beute: Gerätetyp, Zustand, Marktwert, Seltenheit, Gewicht, Inventargröße, Verkaufspreis', () => {
  const rnd = seeded(42);
  const types = ['buero-laptop', 'gaming-laptop', 'business-pc', 'gaming-pc', 'smartphone', 'tablet', 'server', 'monitor', 'komponente'] as const;
  for (const t of types) {
    const it = rollLoot(t, `x-${t}`, B, 1, rnd);
    assert.equal(it.lootType, t);
    assert.ok(it.condition >= 55 && it.condition <= 100);
    assert.ok(lootValue(it) > 0, `${t} ohne Wert`);
    assert.ok(it.weight > 0 && it.size >= 1);
    assert.ok(['gewoehnlich', 'selten', 'episch'].includes(it.rarity));
    assert.equal(it.stolen, true);
    assert.equal(fencePrice(it, 0, 0), 0);
    assert.ok(fencePrice(it, 1, 0) > 0 && fencePrice(it, 3, 50) > fencePrice(it, 1, 0));
  }
  const cap = bagCapacity(0);
  const server = rollLoot('server', 's', B, 1, rnd);
  assert.match(carryProblem([], server, 0)!, /schwer/i);
  assert.equal(carryProblem([], server, 1), null);
  assert.ok(bagCapacity(3).slots > cap.slots);
  const full: LootItem[] = Array.from({ length: 4 }, (_, i) => rollLoot('buero-laptop', `l${i}`, B, 1, rnd));
  assert.match(carryProblem(full, rollLoot('smartphone', 'p', B, 1, rnd), 0)!, /Platz/);
  assert.ok(carrySpeed(full, 0) < 1 && carrySpeed([], 0) === 1);
});

// ------------------------------------------------------------------ Einbruch (NightSystem + Wanted)
test('Einbruch: nur nachts, mit Keller, mit Fahrzeug vor Ort', () => {
  fresh(10);
  setTime(2, 23 * 60);
  assert.match(breakInBlocked(st(), B)!, /Keller/);
  assert.equal(buyBasement(), null);
  assert.match(breakInBlocked(st(), B)!, /Firmenwagen/);
  assert.equal(buyVehicle('servicewagen'), null);
  st().setField({ at: B, vehicleId: st().fleet.vehicles[0].id });
  assert.equal(breakInBlocked(st(), B), null);
  setTime(3, 12 * 60);
  assert.match(breakInBlocked(st(), B)!, /nachts/);
});

test('Einbruch: Code bekannt → Alarm aus, Beute einpacken, Gebäude verlassen → Fahrzeug, Gebäude reagiert', () => {
  ready();
  st().updateNight((x) => void (x.buildings[B].intel.alarmCode = true));
  const r = withRandom(0, () => breakIn(B, 'code'));
  assert.equal(r.ok, true, r.text);
  assert.equal(n().run!.alarm, 'aus');
  const b = n().buildings[B];
  const laptop = b.equipment.find((d) => d.lootType === 'buero-laptop')!;
  assert.equal(takeLoot(laptop.id).ok, true);
  assert.equal(takeLoot(laptop.id).ok, false); // schon eingepackt
  assert.equal(n().run!.bag.length, 1);
  assert.equal(n().buildings[B].equipment.find((d) => d.id === laptop.id)!.taken, true);
  // ablegen und wieder nehmen
  assert.equal(dropLoot(laptop.id).ok, true);
  assert.equal(n().buildings[B].equipment.find((d) => d.id === laptop.id)!.taken, false);
  assert.equal(takeLoot(laptop.id).ok, true);
  const sec = n().buildings[B].security;
  const out = leaveBuilding();
  assert.equal(out.ok, true);
  assert.equal(n().run, null);
  assert.equal(n().stash.length, 1);
  assert.equal(n().wanted.heists, 1);
  assert.ok(n().wanted.streetRep > 0);
  const after = n().buildings[B];
  assert.equal(after.breakIns, 1);
  assert.ok(after.security > sec, 'Sicherheit nach Einbruch nicht erhöht');
  assert.ok(after.restockDay > 2, 'kein Ersatz bestellt');
  assert.equal(after.intel.alarmCode, false, 'Code nach Vorfall noch gültig');
  // Ersatzbeschaffung
  setTime(after.restockDay, 9 * 60);
  assert.ok(n().buildings[B].equipment.every((d) => !d.taken));
});

test('Alarm: Eingangsverzögerung verpasst → Polizei → Festnahme mit Strafe, Beschlagnahme, Einschränkungen', () => {
  ready();
  gameStore.setState((s) => ({ night: { ...s.night, buildings: { ...s.night.buildings, [B]: { ...s.night.buildings[B], alarm: 'scharf', door: 'abgeschlossen' } } } }));
  const r = withRandom(0, () => breakIn(B, 'tuer'));
  assert.equal(r.ok, true, r.text);
  assert.ok(n().run!.alarmDeadline !== null);
  const dev = n().buildings[B].equipment.find((d) => d.lootType === 'smartphone')!;
  takeLoot(dev.id);
  st().updateNight((x) => void x.stash.push({ ...dev, id: 'old-1' }));
  const money = st().company.money;
  const rep = st().company.reputation;
  setTime(2, 23 * 60 + 41);
  assert.equal(n().run!.alarm, 'ausgeloest');
  const policeAt = n().run!.policeAt!;
  assert.ok(policeAt > absMinute(st().time));
  assert.ok(n().wanted.level > 0);
  setTime(Math.floor(policeAt / 1440) + 1, policeAt % 1440);
  assert.equal(n().run, null, 'nicht festgenommen');
  assert.equal(n().stash.length, 0);
  assert.equal(n().wanted.arrests, 1);
  assert.ok(st().company.money < money);
  assert.ok(st().company.reputation < rep);
  assert.ok(n().wanted.nightBanUntil >= 2 + WANTED.banDays);
  assert.equal(n().buildings[B].equipment.find((d) => d.id === dev.id)!.taken, false); // zurück an den Eigentümer
  assert.match(breakInBlocked(st(), B)!, /Observation|sichergestellt|nachts/);
  assert.equal(n().wanted.record[0].kind, 'gefasst');
});

test('Alarm: am Bedienteil mit bekanntem Code abschalten; Entdeckung durch Kamera und Wache', () => {
  ready();
  gameStore.setState((s) => ({ night: { ...s.night, buildings: { ...s.night.buildings, [B]: { ...s.night.buildings[B], alarm: 'scharf', door: 'abgeschlossen', security: 2 } } } }));
  withRandom(0, () => breakIn(B, 'tuer'));
  st().updateNight((x) => void (x.buildings[B].intel.alarmCode = true));
  assert.equal(disarmAlarm().ok, true);
  assert.equal(n().run!.alarm, 'aus');
  assert.equal(n().run!.alarmDeadline, null);
  const lvl = n().wanted.level;
  assert.equal(reportDetection('kamera').ok, true);
  assert.ok(n().wanted.level > lvl);
  assert.equal(n().run!.filmed, true);
  assert.equal(n().run!.policeAt, null); // Stufe 2: Kamera nur Aufzeichnung
  reportDetection('wache');
  assert.ok(n().run!.policeAt !== null);
  assert.equal(n().run!.seenByGuard, true);
  reportDetection('gestellt');
  assert.equal(n().run, null);
  assert.equal(n().wanted.arrests, 1);
});

test('Fahndung: Abbau, Kontrolle beschlagnahmt Fahrzeugbeute, Tarnung durch Reputation, Risiko wächst', () => {
  const night = createNightState();
  night.wanted.level = 3;
  night.wanted.evidence = 60;
  night.stash = [rollLoot('buero-laptop', 'a', B, 1, seeded(1))];
  const res = dailyWanted(night, 5, 50, true, () => 0);
  assert.equal(res.check, 'beschlagnahme');
  assert.ok(res.fine > 0 && res.seizedValue > 0);
  assert.equal(night.stash.length, 0);
  assert.ok(night.wanted.vehicleHoldUntil >= 5);
  const calm = createNightState();
  calm.wanted.level = 2;
  dailyWanted(calm, 5, 50, false, () => 0.99);
  assert.ok(calm.wanted.level < 2);
  assert.ok(coverFactor(100) < coverFactor(0));
  const pro = createNightState();
  pro.wanted.heists = 20;
  pro.business.tier = 3;
  assert.ok(riskFactor(pro) > riskFactor(createNightState()) + 0.5);
  assert.equal(stars(3.2), 4);
  pro.wanted.level = 4;
  assert.equal(accountsWatched(pro), true);
});

test('Fahndung: ab 4 Sternen keine Auszahlung aus dem Wallet', () => {
  ready();
  st().updateUnderground((u) => void (u.wallet = 100));
  st().updateNight((x) => void (x.wanted.level = 4));
  assert.match(withdraw(10)!, /beobachtet/);
  st().updateNight((x) => void (x.wanted.level = 0));
  assert.equal(withdraw(10), null);
});

// ------------------------------------------------------------------ NightMissionSystem
test('Nachtaufträge: täglich verschieden, Ziele passend zur Ausstattung, Annahme und Erfüllung mit Prämie', () => {
  ready();
  const a = generateMissions(n(), 5).map((m) => m.title).join('|');
  const b = generateMissions(n(), 6).map((m) => m.title).join('|');
  assert.notEqual(a, b);
  assert.deepEqual(generateMissions(n(), 5).map((m) => m.title).join('|'), a); // reproduzierbar
  const ms = n().missions.filter((m) => m.status === 'angebot');
  assert.ok(ms.length >= 3);
  for (const m of ms) assert.ok(m.difficulty >= 1 && m.difficulty <= 5 && m.reward > 0);
  // eigenen Auftrag für das Ziel einsetzen: bestimmtes Gerät
  const dev = n().buildings[B].equipment.find((d) => d.lootType === 'buero-laptop')!;
  st().updateNight((x) => void x.missions.push({ id: 'nm-test', title: 'Test', client: 'X', buildingId: B, objective: { kind: 'geraet', deviceId: dev.id, label: dev.name }, difficulty: 2, reward: 50, minRep: 0, offeredDay: 2, expires: 4, status: 'angebot', progress: 0, detected: false }));
  assert.equal(acceptMission('nm-test'), null);
  assert.match(acceptMission(ms[0].id)!, /bereits/);
  st().updateNight((x) => void (x.buildings[B].intel.alarmCode = true));
  withRandom(0, () => breakIn(B, 'code'));
  assert.equal(n().run!.missionId, 'nm-test');
  assert.ok(countsFor(n().missions.find((m) => m.id === 'nm-test')!.objective, { id: dev.id, lootType: dev.lootType }));
  takeLoot(dev.id);
  const wallet = st().underground.wallet;
  leaveBuilding();
  assert.equal(n().missions.find((m) => m.id === 'nm-test')!.status, 'erfuellt');
  assert.equal(st().underground.wallet, wallet + 50);
});

// ------------------------------------------------------------------ UndergroundBusinessSystem
test('Keller-Geschäft: Beute einlagern, Hehler, Server ausschlachten, Ausbau mit NXC', () => {
  ready();
  st().updateNight((x) => {
    x.stash.push(rollLoot('buero-laptop', 'L1', B, 2, seeded(3)), rollLoot('server', 'S1', B, 2, seeded(4)));
  });
  assert.match(storeStash()!, /Firmengelände/);
  st().setField({ at: 'office', vehicleId: st().fleet.vehicles[0].id });
  assert.equal(storeStash(), null);
  assert.equal(n().stash.length, 0);
  assert.ok(st().underground.stock.some((i) => i.id === 'L1'));
  assert.match(fenceItem('L1')!, /Hehler-Kontakt/);
  st().updateUnderground((u) => void (u.wallet = 5000));
  assert.equal(expandBusiness(), null);
  assert.equal(n().business.tier, 1);
  assert.equal(st().underground.wallet, 5000 - BUSINESS_TIERS[1].price);
  const quote = fenceQuote(st().underground.stock.find((i) => i.id === 'L1')!);
  assert.ok(quote > 0);
  const w = st().underground.wallet;
  assert.equal(fenceItem('L1'), null);
  assert.equal(Math.round((st().underground.wallet - w) * 100) / 100, quote);
  assert.equal(n().business.fenced, 1);
  const before = st().underground.stock.length;
  assert.equal(stripServer('S1'), null);
  assert.ok(st().underground.stock.length > before);
  assert.ok(st().underground.stock.every((i) => i.id !== 'S1'));
  // Ausbau Stufe 2 braucht Ruf in der Szene
  assert.match(expandBusiness()!, /Ruf/);
});

// ------------------------------------------------------------------ Spielbalance
test('Balance: eine Nacht lohnt sich mehr als ein Auftrag, ist aber riskanter; Legales bleibt nötig', () => {
  fresh(10);
  setTime(2, 23 * 60);
  const values = Object.values(n().buildings).map((b) => buildingLootValue(b));
  const avg = values.reduce((a, v) => a + v, 0) / values.length;
  // Erlös beim Hehler (Stufe 1) für das, was in eine Tasche passt (≈ 40 % der Ausstattung)
  const night = avg * 0.4 * BUSINESS_TIERS[1].fence;
  assert.ok(night > 600, `Nacht nur ${Math.round(night)} €`);
  // Strafe bei Festnahme übersteigt den Ertrag einer Nacht deutlich
  const fine = WANTED.fineBase + avg * 0.4 * WANTED.fineLootFactor;
  assert.ok(fine > night * 1.5, 'Festnahme zu billig');
  // Ohne Keller (Stufe 10, 60.000 € aus dem legalen Geschäft) keine Einbrüche
  fresh(9);
  setTime(2, 23 * 60);
  assert.match(breakInBlocked(st(), B)!, /Keller/);
  // gute Reputation (legale Firma) dämpft die Fahndung
  assert.ok(coverFactor(90) < coverFactor(20));
});

test('Nachtsystem: Profile vollständig, Grundrisse plausibel', () => {
  for (const [kind, L] of Object.entries(NIGHT_LAYOUTS)) {
    for (const sp of L.spots) assert.ok(sp.x > 0 && sp.x < L.w && sp.z > 0 && sp.z < L.d, `${kind}: Platz außerhalb`);
    for (const [x, z] of L.patrol) assert.ok(x > 0 && x < L.w && z > 0 && z < L.d, `${kind}: Route außerhalb`);
    assert.ok(L.cameras.length >= 3);
  }
  for (const id of Object.keys(SITES)) {
    const b = createBuilding(id, 1, (() => { let i = 0; return () => `t${i++}`; })());
    const want = Object.values(BUILDING_PROFILES[id]?.equipment ?? {}).reduce((a, v) => a + (v ?? 0), 0);
    assert.equal(b.equipment.length, want, `${id}: nicht alle Geräte platziert`);
    tickBuilding(b, 23 * 60);
  }
});

// ------------------------------------------------------------------ Hybrid (Spielkern)
test('Spielkern: Nachtfunktionen freigegeben, Simulation gesperrt; Einbruch wird im Kern identisch nachgespielt', async () => {
  const { hasApi, execute } = await import('../core/api');
  const { setForwarder, wrapExport } = await import('@/net/hybrid');
  for (const n of ['night/night.breakIn', 'night/night.takeLoot', 'night/night.leaveBuilding', 'night/night.reportDetection', 'night/missions.acceptMission', 'night/business.fenceItem', 'night/business.storeStash', 'night/buildings.scoutBuilding']) assert.ok(hasApi(n), `${n} fehlt`);
  assert.ok(!hasApi('night/night.processNight'), 'processNight darf nur im Kern-Takt laufen');
  ready();
  st().updateNight((x) => void (x.buildings[B].intel.alarmCode = false));
  const start = st().snapshot();
  const calls: { fn: string; args: unknown[]; rand: number[]; now: number }[] = [];
  setForwarder((c) => calls.push(c));
  const wrapped = wrapExport('night/night', 'breakIn', breakIn);
  const r = wrapped(B, 'tuer');
  setForwarder(null);
  const predicted = st().snapshot();
  assert.equal(calls.length, r.ok ? 1 : calls.length);
  if (!calls.length) return; // ohne Zustandsänderung nichts weiterzuleiten
  st().hydrate(start);
  execute({ fn: calls[0].fn, args: calls[0].args, rand: calls[0].rand, now: calls[0].now });
  assert.deepEqual(st().snapshot().night, predicted.night);
});
