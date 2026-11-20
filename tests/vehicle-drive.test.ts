import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld } from '@/physics/CollisionWorld';
import { bodyCircles, exitPoint, initialChase, maxSteer, MAX_REVERSE, MAX_SPEED, stepDrive, updateChase, type DriveState } from '@/world/vehicleDrive';
import { VEHICLES } from '@/data/fleet';

/** Außenwelt A2 – Fahrmodell (Werte wie das Godot-Fahrzeug), Aussteigen und Verfolgerkamera. */

const VAN = { length: VEHICLES.transporter.length, width: VEHICLES.transporter.width, height: VEHICLES.transporter.height };
const DT = 1 / 60;
const fresh = (heading = 0): DriveState => ({ x: 0, z: 0, heading, speed: 0, steer: 0 });
const run = (s: DriveState, seconds: number, inp: { throttle?: number; steer?: number; handbrake?: boolean }, cw?: CollisionWorld) => {
  let impact = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) impact = Math.max(impact, stepDrive(s, { throttle: inp.throttle ?? 0, steer: inp.steer ?? 0, handbrake: inp.handbrake ?? false }, DT, VAN, cw));
  return impact;
};

test('Gas: zügig anfahren (≈ 30 m in 3 s wie in Godot), Höchstgeschwindigkeit ≈ 60 km/h, Fahrtrichtung = heading', () => {
  const s = fresh();
  run(s, 3, { throttle: 1 });
  const dist = Math.hypot(s.x, s.z);
  assert.ok(dist > 22 && dist < 38, `Strecke nach 3 s: ${dist.toFixed(1)} m`);
  assert.ok(Math.abs(s.x) < 1e-6 && s.z < 0, 'heading 0 fährt nach −Z');
  run(s, 10, { throttle: 1 });
  assert.ok(Math.abs(s.speed - MAX_SPEED) < 0.05, `Höchstgeschwindigkeit ${(s.speed * 3.6).toFixed(1)} km/h`);
});

test('Bremsen: von 60 km/h zum Stillstand in ≈ 1,9 s; Rückwärtsgang erst nach dem Halt, höchstens 14 km/h', () => {
  const s = fresh();
  s.speed = MAX_SPEED;
  let t = 0;
  while (s.speed > 0 && t < 5) {
    stepDrive(s, { throttle: -1, steer: 0, handbrake: false }, DT, VAN);
    t += DT;
  }
  assert.ok(t > 1.6 && t < 2.2, `Bremszeit ${t.toFixed(2)} s`);
  assert.ok(s.speed <= 0.5 && s.speed > -0.5, 'erst anhalten');
  run(s, 6, { throttle: -1 });
  assert.ok(Math.abs(s.speed + MAX_REVERSE) < 0.01, `rückwärts ${(s.speed * 3.6).toFixed(1)} km/h`);
  // Gas während der Rückwärtsfahrt bremst zuerst
  run(s, 0.2, { throttle: 1 });
  assert.ok(s.speed < 0 && s.speed > -MAX_REVERSE);
});

test('Handbremse und Ausrollen', () => {
  const s = fresh();
  s.speed = 10;
  run(s, 1, {});
  assert.ok(s.speed > 8.5 && s.speed < 10, 'rollt aus');
  run(s, 1.6, { handbrake: true });
  assert.equal(s.speed, 0);
});

test('Lenkung: links = heading steigt; Einschlag nimmt mit dem Tempo ab (0,55 → 0,18 rad), wird nachgeführt', () => {
  assert.ok(Math.abs(maxSteer(0) - 0.55) < 1e-9 && Math.abs(maxSteer(MAX_SPEED) - 0.18) < 1e-9);
  const s = fresh();
  s.speed = 5;
  stepDrive(s, { throttle: 0, steer: 1, handbrake: false }, DT, VAN);
  assert.ok(s.steer > 0 && s.steer < 0.05, 'Lenkrad dreht nicht sofort ganz');
  run(s, 1, { throttle: 0.3, steer: 1 });
  assert.ok(s.heading > 0.2, `Linkskurve: heading ${s.heading.toFixed(2)}`);
  assert.ok(s.x < 0, 'nach links (−X) abgebogen');
  // Wendekreis bei höherem Tempo größer
  const radius = (v: number) => {
    const t = fresh();
    t.speed = v;
    t.steer = maxSteer(v);
    const h0 = t.heading;
    stepDrive(t, { throttle: 0, steer: 1, handbrake: false }, DT, VAN);
    return (Math.abs(t.speed) * DT) / Math.abs(t.heading - h0);
  };
  assert.ok(radius(15) > radius(4) * 2, 'bei Tempo weniger Einschlag');
  // im Stand dreht sich nichts
  const still = fresh();
  run(still, 1, { steer: 1 });
  assert.equal(still.heading, 0);
});

test('Kollision: frontal vor der Wand stehen bleiben, streifend an der Wand entlanggleiten', () => {
  const cw = new CollisionWorld();
  cw.addStatic(-50, 50, -30.5, -30, 'building');
  const s = fresh();
  const impact = run(s, 6, { throttle: 1 }, cw);
  assert.ok(impact > 5, `Aufprall gemeldet (${impact.toFixed(1)} m/s)`);
  const front = Math.min(...bodyCircles(s, VAN).map((c) => c.z - c.r));
  assert.ok(front >= -30 - 0.02, `nicht in der Wand (Front bei z ${front.toFixed(2)})`);
  assert.ok(Math.abs(s.speed) < 1, 'steht vor der Wand');
  // streifend (15° zur Wand) gegen die Wand: gleitet weiter seitlich
  const g = fresh(Math.PI / 2 - 0.26);
  g.z = -26;
  run(g, 4, { throttle: 1 }, cw);
  assert.ok(g.x < -8, `gleitet entlang (x ${g.x.toFixed(1)})`);
  assert.ok(Math.min(...bodyCircles(g, VAN).map((c) => c.z - c.r)) >= -30.05);
});

test('Aussteigen: Fahrerseite (links), sonst Beifahrerseite, hinten, vorn; zugestellt → null', () => {
  const cw = new CollisionWorld();
  const s = { x: 0, z: 0, heading: 0 };
  const p = exitPoint(s, VAN, cw)!;
  assert.ok(p.x < -VAN.width / 2, 'links neben dem Fahrzeug (heading 0 → links = −X)');
  cw.add(-5, -VAN.width / 2 - 0.05, -5, 5, 'wand-links');
  const q = exitPoint(s, VAN, cw)!;
  assert.ok(q.x > VAN.width / 2, 'rechts, wenn links zu');
  cw.add(VAN.width / 2 + 0.05, 5, -5, 5, 'wand-rechts');
  const r = exitPoint(s, VAN, cw)!;
  assert.ok(r.z > VAN.length / 2, 'hinter dem Fahrzeug');
  cw.add(-5, 5, VAN.length / 2 + 0.05, 9, 'hinten');
  cw.add(-5, 5, -9, -VAN.length / 2 - 0.05, 'vorn');
  assert.equal(exitPoint(s, VAN, cw), null);
});

test('Verfolgerkamera: hinter und über dem Fahrzeug, Maus dreht um das Fahrzeug, schwenkt in Fahrt zurück, rückt an Gebäuden heran', () => {
  const v = { x: 0, z: 0, heading: 0, speed: 0 };
  const dims = { ...VAN };
  const c = initialChase(v.heading, dims);
  let p = updateChase(c, v, dims, DT, { dx: 0, dy: 0, wheel: 0 }, 0.0022);
  assert.ok(p.z > 4 && Math.abs(p.x) < 1e-6 && p.y > dims.height, `hinten oben (z ${p.z.toFixed(1)}, y ${p.y.toFixed(1)})`);
  // Maus 90° nach rechts → Kamera seitlich
  p = updateChase(c, v, dims, DT, { dx: Math.PI / 2 / 0.0022, dy: 0, wheel: 0 }, 0.0022);
  assert.ok(Math.abs(p.x) > 4 && Math.abs(p.z) < 1, 'seitlich');
  // im Stand bleibt sie dort …
  for (let i = 0; i < 180; i++) p = updateChase(c, v, dims, DT, { dx: 0, dy: 0, wheel: 0 }, 0.0022);
  assert.ok(Math.abs(p.x) > 4, 'im Stand kein Zurückschwenken');
  // … in Fahrt schwenkt sie zurück hinter das Fahrzeug
  v.speed = 10;
  for (let i = 0; i < 240; i++) p = updateChase(c, v, dims, DT, { dx: 0, dy: 0, wheel: 0 }, 0.0022);
  assert.ok(Math.abs(p.x) < 0.5 && p.z > 4, `zurück hinter dem Fahrzeug (x ${p.x.toFixed(2)})`);
  // Mausrad: weiter weg
  const before = c.distance;
  updateChase(c, v, dims, DT, { dx: 0, dy: 0, wheel: 1 }, 0.0022);
  assert.ok(c.distance > before);
  // Gebäude direkt hinter dem Fahrzeug → Kamera rückt heran
  const cw = new CollisionWorld();
  cw.addStatic(-20, 20, 5.5, 30, 'building');
  const d = initialChase(0, dims);
  p = updateChase(d, { ...v, speed: 0 }, dims, DT, { dx: 0, dy: 0, wheel: 0 }, 0.0022, cw);
  assert.ok(p.z < 5.5, `vor der Fassade (z ${p.z.toFixed(2)})`);
  // eine Hecke (niedrig) zieht die Kamera nicht heran
  const hw = new CollisionWorld();
  hw.add(-20, 20, 5.5, 6, 'hedge');
  const e = initialChase(0, dims);
  p = updateChase(e, { ...v, speed: 0 }, dims, DT, { dx: 0, dy: 0, wheel: 0 }, 0.0022, hw);
  assert.ok(p.z > 6, 'über die Hecke hinweg');
});

test('Enger Firmenparkplatz: Drehpunkt Hinterachse – der Transporter biegt zwischen Wand und Hecken in die Einfahrt', async () => {
  const { COMPANY_GROUNDS, FOOTPRINT } = await import('@/data/building');
  const cw = new CollisionWorld();
  cw.add(FOOTPRINT.minX, FOOTPRINT.maxX, -0.1, 0.1, 'wall'); // Gebäudefront
  for (const h of COMPANY_GROUNDS.hedges) cw.add(h.minX, h.maxX, h.minZ, h.maxZ, 'hedge');
  cw.add(23.9, 24.2, -3.75, 0, 'lot');
  // geparkt auf dem ersten Stellplatz, Front nach Osten (heading −π/2); Einfahrt liegt links (−Z)
  const s: DriveState = { x: 12.6, z: -1.9, heading: -Math.PI / 2, speed: 0, steer: 0 };
  for (let i = 0; i < 60 * 8 && s.z > -9; i++) {
    const turn = s.heading < -0.05;
    stepDrive(s, { throttle: s.speed < 2.5 ? 1 : 0, steer: turn ? 1 : 0, handbrake: false }, DT, VAN, cw);
  }
  assert.ok(s.z < -9, `durch die Einfahrt (z ${s.z.toFixed(2)}, x ${s.x.toFixed(2)})`);
  assert.ok(s.x > COMPANY_GROUNDS.driveway.minX && s.x < COMPANY_GROUNDS.driveway.maxX);
});
