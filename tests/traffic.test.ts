import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANES, CONNECTIONS, SIGNALS, SIGNAL, signalState, LANE_OFFSET, STOP_DIST } from '@/data/traffic';
import { ROAD_EDGES, ROAD_NODES, CITY_BUILDINGS } from '@/data/city';

/** Phase 6 – Verkehrsnetz: Spuren, Abbiegewege, Konflikte/Vorrang, Ampelphasen. */

const lane = new Map(LANES.map((l) => [l.id, l]));
const conn = new Map(CONNECTIONS.map((c) => [c.id, c]));
const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;

test('Spuren: zwei je Straßenabschnitt, Rechtsverkehr 2 m rechts der Mitte, Haltelinien vor dem Zebrastreifen', () => {
  assert.equal(LANES.length, ROAD_EDGES.length * 2);
  const node = new Map(ROAD_NODES.map((n) => [n.id, n]));
  for (const l of LANES) {
    const a = node.get(l.from)!;
    // Abstand des Startpunkts zur Straßenmitte = Spurversatz, Lage rechts der Fahrtrichtung
    const rel = { x: l.start.x - a.x, z: l.start.z - a.z };
    const along = rel.x * l.dir.x + rel.z * l.dir.z;
    const side = rel.x * -l.dir.z + rel.z * l.dir.x; // Komponente in Richtung „rechts“
    assert.ok(Math.abs(along - STOP_DIST) < 1e-6 && Math.abs(side - LANE_OFFSET) < 1e-6, `${l.id}: Start ${along}/${side}`);
    assert.ok(l.length > 100);
  }
});

test('Abbiegewege: verbinden Spurende und Spuranfang, jede Spur hat Zu- und Abfahrten, Netz stark zusammenhängend', () => {
  for (const c of CONNECTIONS) {
    assert.ok(near(c.points[0], lane.get(c.fromLane)!.end), `${c.id} Start`);
    assert.ok(near(c.points.at(-1)!, lane.get(c.toLane)!.start), `${c.id} Ende`);
    assert.notEqual(lane.get(c.fromLane)!.edge, lane.get(c.toLane)!.edge, 'kein Wenden');
  }
  for (const l of LANES) {
    assert.ok(CONNECTIONS.some((c) => c.fromLane === l.id), `${l.id} ohne Weiterfahrt`);
    assert.ok(CONNECTIONS.some((c) => c.toLane === l.id), `${l.id} ohne Zufahrt`);
  }
  // Von jeder Spur aus ist jede andere erreichbar (keine Sackgassen im Verkehrsnetz)
  const reach = (start: string) => {
    const seen = new Set([start]);
    const q = [start];
    while (q.length) {
      const cur = q.pop()!;
      for (const c of CONNECTIONS) if (c.fromLane === cur && !seen.has(c.toLane)) (seen.add(c.toLane), q.push(c.toLane));
    }
    return seen.size;
  };
  for (const l of LANES) assert.equal(reach(l.id), LANES.length, `von ${l.id} nicht alles erreichbar`);
  // An Kreuzungen mit 4 Armen: je Zufahrt geradeaus, rechts und links; Rechtskurve kürzer als Linkskurve
  const four = ROAD_NODES.filter((n) => LANES.filter((l) => l.to === n.id).length === 4);
  assert.ok(four.length > 0);
  for (const n of four) {
    for (const l of LANES.filter((x) => x.to === n.id)) {
      const turns = CONNECTIONS.filter((c) => c.fromLane === l.id).map((c) => c.turn).sort();
      assert.deepEqual(turns, ['left', 'right', 'straight']);
      const r = CONNECTIONS.find((c) => c.fromLane === l.id && c.turn === 'right')!;
      const lt = CONNECTIONS.find((c) => c.fromLane === l.id && c.turn === 'left')!;
      assert.ok(r.length < lt.length, 'Rechtskurve enger als Linkskurve');
    }
  }
});

test('Konflikte und Vorrang: symmetrisch, Linksabbieger warten auf Gegenverkehr, gleiche Zielspur ist Konflikt', () => {
  for (const c of CONNECTIONS) {
    for (const k of c.conflicts) {
      assert.ok(conn.get(k)!.conflicts.includes(c.id), `${c.id} ↔ ${k} nicht symmetrisch`);
      assert.equal(conn.get(k)!.node, c.node);
    }
    for (const y of c.yieldTo) {
      assert.ok(c.conflicts.includes(y));
      assert.ok(!conn.get(y)!.yieldTo.includes(c.id), 'gegenseitiges Warten (Blockade)');
    }
    if (c.turn !== 'left') assert.equal(c.yieldTo.length, 0, `${c.id}: geradeaus/rechts hat Vorrang`);
  }
  // Linksabbieger vs. Gegenverkehr geradeaus (gegenüberliegende Zufahrt)
  for (const c of CONNECTIONS.filter((x) => x.turn === 'left')) {
    const from = lane.get(c.fromLane)!;
    const opposite = LANES.find((l) => l.to === c.node && l.dir.x === -from.dir.x && l.dir.z === -from.dir.z);
    if (!opposite) continue;
    const oncoming = CONNECTIONS.find((x) => x.fromLane === opposite.id && x.turn === 'straight');
    if (oncoming) assert.ok(c.yieldTo.includes(oncoming.id), `${c.id} wartet nicht auf Gegenverkehr`);
  }
  // Zwei Wege in dieselbe Zielspur sind immer Konflikte
  for (const a of CONNECTIONS) for (const b of CONNECTIONS) if (a.id < b.id && a.toLane === b.toLane) assert.ok(a.conflicts.includes(b.id));
});

test('Ampeln: an Kreuzungen mit 3–4 Armen, nie beide Achsen grün, Gelb und Räumzeit', () => {
  const withSignal = ROAD_NODES.filter((n) => LANES.filter((l) => l.to === n.id).length >= 3);
  assert.equal(SIGNALS.length, withSignal.length);
  const cycle = 2 * (SIGNAL.green + SIGNAL.yellow + SIGNAL.allRed);
  for (const s of SIGNALS) {
    assert.equal(s.heads.length, LANES.filter((l) => l.to === s.node).length);
    let green = { x: 0, z: 0 };
    for (let t = 0; t < cycle; t += 0.5) {
      const x = signalState(s, 'x', t);
      const z = signalState(s, 'z', t);
      assert.ok(!(x !== 'red' && z !== 'red'), `${s.node} t=${t}: beide Achsen frei`);
      if (x === 'green') green.x += 0.5;
      if (z === 'green') green.z += 0.5;
    }
    assert.equal(green.x, SIGNAL.green);
    assert.equal(green.z, SIGNAL.green);
    for (const h of s.heads) assert.ok(!CITY_BUILDINGS.some((b) => h.x > b.rect.minX && h.x < b.rect.maxX && h.z > b.rect.minZ && h.z < b.rect.maxZ), 'Ampelmast im Gebäude');
  }
  // Phasenversatz: nicht alle Kreuzungen gleichzeitig grün
  assert.ok(new Set(SIGNALS.map((s) => s.offset)).size > 1);
});

test('GPS: Route im Straßennetz – gleiche Länge wie routeLength, beginnt/endet an den Zufahrten, Knoten benachbart', async () => {
  const { routePath, routeLength, accessOf, roadPointPos, CUSTOMER_PLOTS } = await import('@/data/city');
  const office = accessOf('office')!;
  for (const p of CUSTOMER_PLOTS) {
    const to = accessOf(p.customerId)!;
    const r = routePath(office, to);
    assert.ok(Math.abs(r.length - routeLength(office, to)) < 1e-6, p.customerId);
    assert.deepEqual(r.points[0], roadPointPos(office));
    assert.deepEqual(r.points.at(-1), roadPointPos(to));
    // Polylinie ist so lang wie die Route (achsparallele Straßen)
    let poly = 0;
    for (let i = 1; i < r.points.length; i++) poly += Math.hypot(r.points[i].x - r.points[i - 1].x, r.points[i].z - r.points[i - 1].z);
    assert.ok(Math.abs(poly - r.length) < 1e-6, `${p.customerId}: Polylinie ${poly} ≠ ${r.length}`);
    for (let i = 1; i < r.nodes.length; i++) assert.ok(ROAD_EDGES.some((e) => (e.a === r.nodes[i - 1] && e.b === r.nodes[i]) || (e.b === r.nodes[i - 1] && e.a === r.nodes[i])), 'Knoten nicht benachbart');
  }
  // Kunde → Kunde und Rückweg gleich lang
  const a = accessOf('baeckerei-schmitz')!;
  const b = accessOf('praxis-yilmaz')!;
  assert.ok(Math.abs(routePath(a, b).length - routePath(b, a).length) < 1e-6);
  assert.equal(accessOf('gibt-es-nicht'), null);
});
