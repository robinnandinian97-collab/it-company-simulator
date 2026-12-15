import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPANY_ACCESS, CUSTOMER_PLOTS, roadPointPos, routeLength } from '@/data/city';
import { COMPANY_GROUNDS } from '@/data/building';
import { destination, destinationAt, destinationsFor, formatDistance, navRoute, offsetRight, projectToRoad, remaining, routeFrom, TripTracker, zoneOf, type P2 } from '@/world/navigation';

/** Außenwelt A3 – GPS, Zonen, Abfahrt/Ankunft (Übertragung von gps.gd/navigation.gd). */

const len = (pts: P2[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.z - pts[i].z), 0);

test('Projektion auf die Straße und Route mit gleicher Länge wie das Straßennetz (wie Godot)', () => {
  const p = projectToRoad({ x: 120, z: -10 });
  assert.ok(Math.abs(p.z + 14) < 1e-9 && Math.abs(p.x - 120) < 1e-9 && Math.abs(p.dist - 4) < 1e-9, 'Gewerbestraße');
  for (const plot of CUSTOMER_PLOTS) {
    const r = routeFrom(roadPointPos(COMPANY_ACCESS), plot.access);
    assert.ok(Math.abs(r.length - routeLength(COMPANY_ACCESS, plot.access)) < 0.05, plot.customerId);
    assert.ok(Math.abs(len(r.points) - r.length) < 0.05, 'Punkte ergeben die Länge');
    // jeder Abschnitt verläuft entlang einer Straße (achsenparallel)
    for (let i = 1; i < r.points.length; i++) assert.ok(Math.abs(r.points[i].x - r.points[i - 1].x) < 1e-6 || Math.abs(r.points[i].z - r.points[i - 1].z) < 1e-6);
  }
});

test('Navigationsroute: vom Firmenparkplatz durch die Einfahrt, endet auf dem Grundstück des Ziels; Restlänge und Abweichung', () => {
  const start = { x: 12.6, z: -1.9 };
  const d = destination('baeckerei-schmitz')!;
  const r = navRoute(start, d);
  assert.deepEqual(r.points[0], start);
  const g = COMPANY_GROUNDS.driveway;
  assert.ok(r.points[1].x > g.minX && r.points[1].x < g.maxX && r.points[1].z >= g.minZ, 'zweiter Punkt in der Einfahrt');
  assert.deepEqual(r.points.at(-1), d.approach);
  assert.ok(Math.abs(len(r.points) - r.length) < 1e-6);
  const rem0 = remaining(r.points, start);
  assert.ok(Math.abs(rem0.rest - r.length) < 0.01 && rem0.off < 1e-6);
  const mid = r.points[3];
  const rem1 = remaining(r.points, mid);
  assert.ok(rem1.rest < rem0.rest && rem1.off < 1e-6);
  assert.ok(remaining(r.points, { x: mid.x + 30, z: mid.z + 30 }).off > 20, 'Abweichung erkannt');
  // vom Kundengrundstück zurück zur Firma: zuerst über den Hof
  const plot = CUSTOMER_PLOTS.find((p) => p.customerId === 'baeckerei-schmitz')!;
  const back = navRoute({ x: plot.parking[1].x, z: plot.parking[1].z }, destination('office')!);
  assert.equal(zoneOf(back.points[1]), 'baeckerei-schmitz', 'Hofausfahrt');
  assert.equal(zoneOf(back.points.at(-1)!), 'office');
});

test('Rechte Fahrspur: Versatz rechts der Fahrtrichtung', () => {
  const north = offsetRight([{ x: 0, z: 0 }, { x: 0, z: -10 }], 2);
  assert.deepEqual(north.map((p) => p.x), [2, 2], 'nach −Z: rechts = +X');
  const east = offsetRight([{ x: 0, z: 0 }, { x: 10, z: 0 }], 2);
  assert.deepEqual(east.map((p) => p.z), [2, 2], 'nach +X: rechts = +Z');
});

test('Zonen, Ziele und automatische Zielwahl', () => {
  assert.equal(zoneOf({ x: 15, z: -2 }), 'office');
  assert.equal(zoneOf({ x: 15, z: -8 }), 'office', 'Einfahrt');
  assert.equal(zoneOf({ x: 120, z: -14 }), '');
  for (const p of CUSTOMER_PLOTS) assert.equal(zoneOf(p.parking[0]), p.customerId);
  const ds = destinationsFor(['kanzlei-becker', 'baeckerei-schmitz', 'kanzlei-becker', 'unbekannt']);
  assert.deepEqual(ds.map((d) => d.id), ['kanzlei-becker', 'baeckerei-schmitz', 'office']);
  assert.deepEqual(destinationsFor([]).map((d) => d.id), ['office'], 'ohne Auftrag nur die Firma (zur Auswahl mit N)');
  // Kartenklick: auf einem Kundengrundstück das Kundenziel, sonst ein Punkt exakt auf der Straßenmitte
  const plot0 = CUSTOMER_PLOTS[0];
  assert.equal(destinationAt({ x: (plot0.rect.minX + plot0.rect.maxX) / 2, z: (plot0.rect.minZ + plot0.rect.maxZ) / 2 }).id, plot0.customerId);
  assert.equal(destinationAt({ x: 15, z: -2 }).id, 'office');
  const free = destinationAt({ x: 250, z: -10 });
  assert.equal(free.address, 'Gewerbestraße');
  assert.deepEqual(free.center, { x: 250, z: -14 }, 'auf die Straßenmitte gesetzt');
  assert.ok(projectToRoad(free.center).dist < 1e-9);
  const cross = destinationAt({ x: 190, z: 112 });
  assert.deepEqual(cross.center, { x: 190, z: 110 }, 'Kreuzung Kirchweg/Nordring');
  assert.equal(formatDistance(350.4), '350 m');
  assert.equal(formatDistance(1234), '1,2 km');
});

test('Abfahrt und Ankunft: Firma verlassen → Abfahrt; auf dem Zielgrundstück anhalten → Ankunft mit gefahrener Strecke', () => {
  const tr = new TripTracker();
  const plot = CUSTOMER_PLOTS.find((p) => p.customerId === 'baeckerei-schmitz')!;
  const route = navRoute({ x: 15, z: -2 }, destination('baeckerei-schmitz')!).points;
  let at = 'office';
  const events: string[] = [];
  let meters = 0;
  const isTarget = (z: string) => z === 'baeckerei-schmitz';
  // entlang der Route in 0,5-m-Schritten fahren (≈ 30 km/h), am Ende stehen bleiben
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
    for (let k = 1; k <= n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
      const ev = tr.update('v1', at, p, 30, 1 / 60, isTarget);
      if (ev?.type === 'depart') {
        events.push('depart');
        at = 'unterwegs';
      }
      assert.notEqual(ev?.type, 'arrive', 'in Fahrt keine Ankunft');
    }
  }
  for (let k = 0; k < 60 && at === 'unterwegs'; k++) {
    const ev = tr.update('v1', at, route.at(-1)!, 0, 1 / 60, isTarget);
    if (ev?.type === 'arrive') {
      events.push(`arrive:${ev.to}`);
      at = ev.to;
      meters = ev.meters;
    }
  }
  assert.deepEqual(events, ['depart', 'arrive:baeckerei-schmitz']);
  const total = len(route);
  assert.ok(meters > total - 25 && meters <= total + 0.5, `Strecke ${meters} m von ${total.toFixed(1)} m`);
  assert.ok(Math.abs(meters / 40 - plot.km) < 2.5, `≈ ${plot.km} km wie bisher (${(meters / 40).toFixed(1)} km)`);
  // fremdes Grundstück ohne Auftrag: keine Ankunft
  const other = CUSTOMER_PLOTS.find((p) => p.customerId === 'kanzlei-becker')!;
  const t2 = new TripTracker();
  for (let k = 0; k < 120; k++) assert.equal(t2.update('v2', 'unterwegs', other.parking[0], 0, 1 / 60, isTarget), null);
  // Sprung (Teleport) zählt nicht als Strecke
  const t3 = new TripTracker();
  t3.update('v3', 'unterwegs', { x: 100, z: -14 }, 30, 0.1, isTarget);
  t3.update('v3', 'unterwegs', { x: 300, z: -14 }, 30, 0.1, isTarget);
  assert.equal(t3.meters('v3'), 0);
});
