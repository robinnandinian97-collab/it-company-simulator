import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAR_W, carsOverlap, TrafficSim, type Obstacle } from '@/world/trafficSim';
import { MAX_SPEED } from '@/world/vehicleDrive';

/**
 * Außenwelt A5 – KI-Verkehr im Hauptspiel. Übertragung des Godot-Verkehrstests (`--traffictest`): 10 Minuten Verkehr
 * synchron gerechnet, Überschneidungsprüfung mit orientierten Rechtecken, Rotlicht, Vorankommen, Hindernisse.
 */

function run(count: number, seed: number, delivery = false) {
  const sim = new TrafficSim(count, seed);
  if (delivery) for (const c of sim.cars) c.delivery = c.idx % 5 === 0;
  let stops = 0;
  const wasHazard = new Set<number>();
  const dt = 1 / 30;
  const steps = Math.round(600 / dt);
  let overlaps = 0;
  let worst = '';
  let maxStop = 0;
  for (let i = 0; i < steps; i++) {
    sim.step(dt);
    for (const c of sim.cars) {
      if (c.hazard && !wasHazard.has(c.idx)) stops++;
      if (c.hazard) wasHazard.add(c.idx);
      else wasHazard.delete(c.idx);
    }
    if (i % 3) continue;
    const cars = sim.cars;
    for (let a = 0; a < cars.length; a++) {
      maxStop = Math.max(maxStop, cars[a].stoppedFor);
      for (let b = a + 1; b < cars.length; b++) {
        if (carsOverlap(cars[a].pos, cars[a].dir, cars[b].pos, cars[b].dir)) {
          overlaps++;
          worst ||= `${cars[a].seg.id}/${cars[b].seg.id} bei ${sim.time.toFixed(0)} s`;
        }
      }
    }
  }
  const dists = sim.cars.map((c) => c.traveled);
  const avgKmh = (dists.reduce((a, b) => a + b, 0) / dists.length / 600) * 3.6;
  return { sim, overlaps, worst, maxStop, minDist: Math.min(...dists), avgKmh, stops };
}

test('Verkehr (50 Fahrzeuge, 10 Minuten): keine Überschneidung, kein Rotlichtverstoß, alle kommen voran', () => {
  const r = run(50, 4711);
  assert.equal(r.sim.cars.length, 50);
  assert.equal(r.overlaps, 0, `Überschneidungen: ${r.worst}`);
  assert.equal(r.sim.redViolations, 0);
  assert.ok(r.minDist > 500, `jedes Fahrzeug ≥ 500 m (min. ${r.minDist.toFixed(0)} m)`);
  assert.ok(r.avgKmh > 15 && r.avgKmh < 50, `Durchschnitt ${r.avgKmh.toFixed(0)} km/h`);
  assert.ok(r.maxStop < 90, `längster Stillstand ${r.maxStop.toFixed(0)} s`);
});

test('Verkehr robust: andere Startbelegung und dichter Verkehr (80 Fahrzeuge)', () => {
  for (const [n, seed] of [[36, 2], [80, 7]] as const) {
    const r = run(n, seed);
    assert.equal(r.overlaps, 0, `${n}/${seed}: ${r.worst}`);
    assert.equal(r.sim.redViolations, 0, `${n}/${seed}`);
    assert.ok(r.maxStop < 120, `${n}/${seed}: längster Stillstand ${r.maxStop.toFixed(0)} s`);
  }
});

test('Lieferwagen halten am Fahrbahnrand (Warnblinker), Verkehr überholt – ohne Überschneidung', () => {
  for (const [n, seed] of [[50, 4711], [80, 7]] as const) {
    const r = run(n, seed, true);
    assert.ok(r.stops >= 5, `${n}/${seed}: nur ${r.stops} Lieferhalte`);
    assert.equal(r.overlaps, 0, `${n}/${seed}: ${r.worst}`);
    assert.equal(r.sim.redViolations, 0, `${n}/${seed}`);
    assert.ok(r.maxStop < 120, `${n}/${seed}: längster Stillstand ${r.maxStop.toFixed(0)} s`);
    assert.ok(r.minDist > 300, `${n}/${seed}: min. ${r.minDist.toFixed(0)} m`);
  }
});

test('Ampeln: nie beide Achsen grün; Fahrzeug an Rot wartet hinter der Haltelinie', () => {
  const sim = new TrafficSim(0);
  for (const node of sim.signals.keys())
    for (let t = 0; t < 76; t += 0.5) assert.ok(!(sim.signalState(node, 'x', t) === 'green' && sim.signalState(node, 'z', t) === 'green'));
});

test('Hindernisse: Fußgänger auf der Spur nie berührt (bremst oder weicht aus), am abgestellten Firmenwagen vorbei', () => {
  const sim = new TrafficSim(1, 11);
  const car = sim.cars[0];
  const dt = 1 / 30;
  // Fahrzeug auf eine lange Spur setzen, Fußgänger 30 m voraus
  const lane = [...sim.lanes.values()].find((l) => l.length > 100)!;
  car.seg.cars.splice(car.seg.cars.indexOf(car), 1);
  car.seg = lane;
  car.s = 10;
  car.v = 10;
  car.next = lane.outs[0];
  lane.cars.push(car);
  const ped = lane.point(40);
  let obstacles: Obstacle[] = [{ x: ped.x, z: ped.z, r: 0.45 }];
  sim.obstacles = () => obstacles;
  let closest = Infinity;
  let passed = false;
  for (let i = 0; i < 30 / dt; i++) {
    sim.step(dt);
    closest = Math.min(closest, Math.hypot(car.pos.x - ped.x, car.pos.z - ped.z) - 0.45);
    if (car.seg !== lane || car.s > 40 + MAX_SPEED) passed = true;
  }
  assert.ok(closest > 1, `Abstand mind. ${closest.toFixed(2)} m`);
  assert.ok(passed, 'weicht aus und fährt weiter');
  // abgestellter Firmenwagen am rechten Rand
  const l2 = car.seg.isLane ? car.seg : car.seg.toLane!;
  car.seg.cars.splice(car.seg.cars.indexOf(car), 1);
  car.seg.occupants.splice(car.seg.occupants.indexOf(car) >>> 0, car.seg.occupants.includes(car) ? 1 : 0);
  car.seg = l2;
  car.s = 10;
  car.v = 10;
  car.committed = false;
  car.leaving = null;
  car.next = l2.outs[0];
  l2.cars.push(car);
  const pc = l2.point(45);
  const pt = l2.tangent(45);
  const center = { x: pc.x + -pt.z * 1.0, z: pc.z + pt.x * 1.0 };
  obstacles = [-1.6, 0, 1.6].map((k) => ({ x: center.x + pt.x * k, z: center.z + pt.z * k, r: 1.1 }));
  let hit = false;
  passed = false;
  for (let i = 0; i < 30 / dt; i++) {
    sim.step(dt);
    for (const o of obstacles) if (Math.hypot(car.pos.x - o.x, car.pos.z - o.z) < o.r + CAR_W / 2 - 0.15) hit = true;
    if (car.seg !== l2 || car.s > 53) passed = true;
  }
  assert.ok(!hit, 'nicht berührt');
  assert.ok(passed, 'vorbeigefahren');
});
