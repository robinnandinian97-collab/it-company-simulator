import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { CITY_BOUNDS, roadPointPos, STREETS_X, STREETS_Z } from '@/data/city';
import { arrowRotation, headingUpRotation, MAP_SCALE, mapDir, mapToWorld, rightOf, worldToMap, yawForward } from '@/world/mapProjection';
import { destination, destinationAt, maneuverText, navRoute, nextManeuver, offsetRight, turnDirection, type P2 } from '@/world/navigation';
import { stepDrive, type DriveState } from '@/world/vehicleDrive';
import { VEHICLES } from '@/data/fleet';

/**
 * GPS-Überarbeitung: Kartenprojektion Welt ↔ Karte und Abbiegerichtung. Referenz ist die echte Three.js-Kamera
 * (rechtshändig, Yaw 0 = Blick nach −Z) und das Fahrmodell – keine eigene Annahme über „rechts“.
 */

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;

/** Blick- und Rechtsvektor einer Three.js-Kamera mit Yaw (wie Spieler und Verfolgerkamera) */
function camera(yaw: number): { fwd: P2; right: P2 } {
  const cam = new PerspectiveCamera();
  cam.rotation.set(0, yaw, 0, 'YXZ');
  cam.updateMatrixWorld();
  const f = new Vector3();
  cam.getWorldDirection(f);
  const r = new Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
  return { fwd: { x: f.x, z: f.z }, right: { x: r.x, z: r.z } };
}

/** Drehung (Canvas, y nach unten) anwenden */
const rotate = (v: { x: number; y: number }, a: number) => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });

const VAN = { length: VEHICLES.transporter.length, width: VEHICLES.transporter.width, height: VEHICLES.transporter.height };
const YAWS = [0, 0.4, Math.PI / 2, 2, Math.PI, -Math.PI / 2, -2.5];

test('Konvention: yawForward/rightOf entsprechen der Three.js-Kamera', () => {
  for (const yaw of YAWS) {
    const c = camera(yaw);
    const f = yawForward(yaw);
    assert.ok(near(f.x, c.fwd.x, 1e-6) && near(f.z, c.fwd.z, 1e-6), `vorn bei Yaw ${yaw}`);
    const r = rightOf(f);
    assert.ok(near(r.x, c.right.x, 1e-6) && near(r.z, c.right.z, 1e-6), `rechts bei Yaw ${yaw}`);
  }
});

test('Karte ist nicht gespiegelt: was in der Welt rechts liegt, liegt auf der Karte rechts', () => {
  for (const yaw of YAWS) {
    const { fwd, right } = camera(yaw);
    const u = mapDir(fwd);
    const v = mapDir(right);
    // Auf dem Canvas (y nach unten) liegt „rechts von u“ bei (−u.y, u.x)
    assert.ok(near(v.x, -u.y, 1e-6) && near(v.y, u.x, 1e-6), `Yaw ${yaw}: rechts bleibt rechts`);
    // Minikarte: nach der Drehung zeigt die Blickrichtung nach oben und rechts nach rechts
    const rot = headingUpRotation(fwd);
    const up = rotate(u, rot);
    const rr = rotate(v, rot);
    assert.ok(near(up.x, 0, 1e-6) && near(up.y, -1, 1e-6), `Yaw ${yaw}: vorn oben`);
    assert.ok(near(rr.x, 1, 1e-6) && near(rr.y, 0, 1e-6), `Yaw ${yaw}: rechts rechts`);
    // Pfeil im Stadtplan zeigt in Blickrichtung (Pfeil ohne Drehung zeigt nach oben)
    const arrow = rotate({ x: 0, y: -1 }, arrowRotation(fwd));
    assert.ok(near(arrow.x, u.x, 1e-6) && near(arrow.y, u.y, 1e-6), `Yaw ${yaw}: Pfeil`);
  }
  // Norden (+Z, Nordring) oben
  const north = worldToMap({ x: 0, z: STREETS_Z.at(-1)!.z });
  const south = worldToMap({ x: 0, z: STREETS_Z[0].z });
  assert.ok(north.y < south.y);
});

test('Umrechnung Karte ↔ Welt ist exakt umkehrbar (Kartenklick trifft die Welt)', () => {
  for (const p of [{ x: 0, z: 0 }, { x: 190, z: 110 }, { x: -70, z: -260 }, { x: 333.3, z: -14 }, { x: CITY_BOUNDS.minX, z: CITY_BOUNDS.maxZ }]) {
    const m = worldToMap(p);
    const back = mapToWorld(m);
    assert.ok(near(back.x, p.x, 1e-9) && near(back.z, p.z, 1e-9), JSON.stringify(p));
  }
  assert.deepEqual(worldToMap({ x: CITY_BOUNDS.maxX, z: CITY_BOUNDS.maxZ }), { x: 0, y: 0 }, 'Ursprung oben links');
  const m = worldToMap({ x: CITY_BOUNDS.minX, z: CITY_BOUNDS.minZ });
  assert.ok(near(m.x, (CITY_BOUNDS.maxX - CITY_BOUNDS.minX) * MAP_SCALE) && near(m.y, (CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ) * MAP_SCALE));
  // Klick auf eine Kreuzung auf der Karte → Ziel exakt auf der Kreuzung
  const k = { x: STREETS_X[2].x, z: STREETS_Z[2].z };
  const d = destinationAt(mapToWorld(worldToMap({ x: k.x + 0.6, z: k.z + 0.6 })));
  assert.deepEqual(d.center, k);
});

test('Abbiegerichtung: rechts heißt rechts – auch für die Three.js-Kamera und das Fahrmodell', () => {
  // Blick nach −Z (Yaw 0): rechts ist +X
  assert.equal(turnDirection({ x: 0, z: -1 }, { x: 1, z: 0 }), 'rechts');
  assert.equal(turnDirection({ x: 0, z: -1 }, { x: -1, z: 0 }), 'links');
  // Blick nach +Z (Norden): rechts ist −X
  assert.equal(turnDirection({ x: 0, z: 1 }, { x: -1, z: 0 }), 'rechts');
  assert.equal(turnDirection({ x: 0, z: 1 }, { x: 1, z: 0 }), 'links');
  assert.equal(turnDirection({ x: 1, z: 0 }, { x: 1, z: 0.1 }), 'geradeaus');
  assert.equal(turnDirection({ x: 1, z: 0 }, { x: -1, z: 0 }), 'wenden');
  for (const yaw of YAWS) {
    const { fwd, right } = camera(yaw);
    assert.equal(turnDirection(fwd, right), 'rechts', `Kamera-Yaw ${yaw}`);
    assert.equal(turnDirection(fwd, { x: -right.x, z: -right.z }), 'links', `Kamera-Yaw ${yaw}`);
  }
  // Fahrmodell: D (steer −1) lenkt das Fahrzeug – das GPS muss das „rechts“ nennen
  for (const [steer, want] of [[-1, 'rechts'], [1, 'links']] as const) {
    const s: DriveState = { x: 0, z: 0, heading: 0.3, speed: 0, steer: 0 };
    for (let i = 0; i < 90; i++) stepDrive(s, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, VAN);
    const before = yawForward(s.heading);
    for (let i = 0; i < 60; i++) stepDrive(s, { throttle: 0.4, steer, handbrake: false }, 1 / 60, VAN);
    assert.equal(turnDirection(before, yawForward(s.heading)), want, `steer ${steer}`);
  }
});

test('Abbiegehinweis entlang einer echten Route passt zur Straßenführung und zur rechten Fahrspur', () => {
  // Gewerbestraße nach +X, an der Marktstraße nach +Z (Norden) abbiegen: Blick nach +X → rechts ist +Z
  const route: P2[] = [{ x: 200, z: -14 }, { x: 310, z: -14 }, { x: 310, z: 60 }];
  const m = nextManeuver(route, { x: 250, z: -14 })!;
  assert.equal(m.turn, 'rechts');
  assert.ok(near(m.distance, 60, 1e-6));
  assert.equal(m.street, 'Marktstraße');
  assert.equal(maneuverText(m), 'In 60 m rechts abbiegen – Marktstraße');
  // Die Routenlinie liegt in Fahrtrichtung rechts – nach einer Rechtskurve also innen in der Kurve
  const lane = offsetRight(route, 2);
  assert.ok(lane[0].z > -14, 'Fahrt nach +X: rechte Spur bei +Z');
  assert.ok(lane[2].x < 310, 'Fahrt nach +Z: rechte Spur bei −X');
  // Nach der Abbiegung: bis zum Ziel geradeaus
  const end = nextManeuver(route, { x: 310, z: 20 })!;
  assert.equal(end.turn, 'ziel');
  assert.ok(near(end.distance, 40, 1e-6));
  // Gegenrichtung: nach −X fahren und nach +Z abbiegen ist links
  assert.equal(nextManeuver([{ x: 400, z: -14 }, { x: 310, z: -14 }, { x: 310, z: 60 }], { x: 390, z: -14 })!.turn, 'links');
  // Jede Abbiegung einer echten Navigationsroute ist rechts/links/wenden – nie gespiegelt zur Geometrie
  const r = navRoute({ x: 15, z: -2 }, destination('baeckerei-schmitz')!).points;
  for (let i = 1; i < r.length - 1; i++) {
    const a = { x: r[i].x - r[i - 1].x, z: r[i].z - r[i - 1].z };
    const b = { x: r[i + 1].x - r[i].x, z: r[i + 1].z - r[i].z };
    const side = -a.z * b.x + a.x * b.z; // > 0: b zeigt nach rechts von a
    const t = turnDirection(a, b);
    if (t === 'rechts') assert.ok(side > 0);
    if (t === 'links') assert.ok(side < 0);
  }
  // In der Einfahrt stehend (schon am Einfahrtspunkt vorbei): erst rechts auf die Gewerbestraße, kein Phantom-Hinweis
  const west = destinationAt({ x: 125, z: -136 });
  const fromGate = navRoute({ x: 15, z: -9 }, west).points;
  const first = nextManeuver(fromGate, { x: 15, z: -9 })!;
  assert.equal(first.turn, 'rechts', 'Blick nach Süden (−Z), Ziel liegt nach +X: rechts');
  assert.equal(first.street, 'Gewerbestraße');
  assert.ok(first.distance > 4);
  // Startpunkt für Kartenziele: die Route endet exakt auf der Markierung
  const free = destinationAt({ x: 250, z: -10 });
  const fr = navRoute({ x: 15, z: -2 }, free).points;
  assert.deepEqual(fr.at(-1), free.center);
  assert.deepEqual(roadPointPos(free.access), free.center);
});
