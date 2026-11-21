import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_R, COMPANY_FRONT, CrowdSim, buildWalkGraph, walkPath } from '@/world/crowd';
import { pedestrianObstacles, STREET_FURNITURE, STREET_TREES, PARKED_CARS, FURNITURE_ZONE, WALK_BAND, edgeSides } from '@/world/streetFurniture';
import { DIMS, basePose, gaitAmplitude, strideRate } from '@/world/characters/poses';
import { BLOCKS, CITY_BUILDINGS, CUSTOMER_PLOTS, ROAD_WIDTH, type Rect } from '@/data/city';
import { WALLS, FOOTPRINT } from '@/data/building';

const seeded = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const dist = (r: Rect, x: number, z: number) => Math.hypot(x - Math.max(r.minX, Math.min(x, r.maxX)), z - Math.max(r.minZ, Math.min(z, r.maxZ)));
const inR = (r: Rect, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

// ---------------------------------------------------------------- Gebäude
test('Gebäude: Außenwände umschließen den ganzen Grundriss (auch den Anbau) ohne Lücken', () => {
  const ext = WALLS.filter((w) => w.exterior);
  const covered = (axis: 'x' | 'z', fixed: number, from: number, to: number) => {
    const ws = ext.filter((w) => w.axis === axis && w.fixed === fixed).sort((a, b) => a.from - b.from);
    let cur = from;
    for (const w of ws) {
      if (w.from > cur + 1e-6) return false;
      cur = Math.max(cur, w.to);
    }
    return cur >= to - 1e-6;
  };
  assert.ok(covered('x', FOOTPRINT.minZ, FOOTPRINT.minX, FOOTPRINT.maxX), 'Südfassade geschlossen');
  assert.ok(covered('x', FOOTPRINT.maxZ, FOOTPRINT.minX, FOOTPRINT.maxX), 'Nordfassade geschlossen');
  assert.ok(covered('z', FOOTPRINT.minX, FOOTPRINT.minZ, FOOTPRINT.maxZ), 'Westfassade geschlossen');
  assert.ok(covered('z', FOOTPRINT.maxX, FOOTPRINT.minZ, FOOTPRINT.maxZ), 'Ostfassade geschlossen');
  // Türen nur in Wänden, nie im Freien
  for (const w of WALLS) for (const o of w.openings) assert.ok(o.at - o.width / 2 >= w.from - 1e-6 && o.at + o.width / 2 <= w.to + 1e-6, `Öffnung bei ${o.at} liegt in der Wand`);
});

// ---------------------------------------------------------------- Ausstattung
test('Stadtausstattung: Möbel nur im Möblierungsstreifen, Gehbereich frei, nichts in Gebäuden', () => {
  assert.ok(STREET_FURNITURE.length > 150, `${STREET_FURNITURE.length} Ausstattungsteile`);
  assert.ok(STREET_TREES.length > 40 && PARKED_CARS.length > 30);
  const kinds = new Set(STREET_FURNITURE.map((f) => f.kind));
  for (const k of ['bench', 'bin', 'bikeRack', 'mailbox', 'adColumn', 'busStop', 'trafficSign', 'hydrant']) assert.ok(kinds.has(k as never), `${k} vorhanden`);
  const buildings = [...CITY_BUILDINGS.map((b) => b.rect), ...CUSTOMER_PLOTS.map((p) => p.building.rect)];
  for (const f of STREET_FURNITURE) for (const b of buildings) assert.ok(!(f.x > b.minX && f.x < b.maxX && f.z > b.minZ && f.z < b.maxZ), `${f.kind} nicht im Gebäude`);
  for (const c of PARKED_CARS) {
    for (const b of buildings) assert.ok(dist(b, c.x, c.z) > 0.2, 'Auto nicht im Gebäude');
    assert.ok(BLOCKS.some((bl) => inR(bl.rect, c.x, c.z)), 'Auto steht auf einem Grundstück, nicht auf Gehweg/Straße');
  }
  // Abstand der Möbel von der Straßenachse
  const half = ROAD_WIDTH / 2;
  for (const es of edgeSides()) {
    for (const f of STREET_FURNITURE) {
      const along = es.axis === 'x' ? f.x - es.ax : f.z - es.az;
      const across = (es.axis === 'x' ? f.z - es.az : f.x - es.ax) * es.side;
      if (along < 0 || along > es.length || across < 0 || across > half + 3) continue;
      const far = Math.max(...(es.axis === 'x' ? [Math.abs(f.rect.minZ - es.az), Math.abs(f.rect.maxZ - es.az)] : [Math.abs(f.rect.minX - es.ax), Math.abs(f.rect.maxX - es.ax)]));
      assert.ok(far <= WALK_BAND.min - 0.1, `${f.kind} ragt nicht in den Gehbereich (${far.toFixed(2)})`);
      assert.ok(across >= FURNITURE_ZONE.min - 0.2, `${f.kind} steht nicht auf der Fahrbahn`);
    }
  }
});

// ---------------------------------------------------------------- Gehweg-Graph
test('Gehweg-Graph: zusammenhängend, Knoten frei von Hindernissen, Wege gefunden', () => {
  const nodes = buildWalkGraph();
  const seen = new Set([0]);
  const queue = [0];
  while (queue.length) for (const e of nodes[queue.shift()!].edges) if (!seen.has(e.to)) seen.add(e.to), queue.push(e.to);
  assert.equal(seen.size, nodes.length, 'alle Knoten erreichbar');
  const obstacles = pedestrianObstacles();
  for (const n of nodes) for (const r of obstacles) assert.ok(dist(r, n.x, n.z) > AGENT_R, `Knoten ${n.id} frei`);
  const p = walkPath(nodes, 0, nodes.length - 1);
  assert.ok(p.length > 3 && p.at(-1) === nodes.length - 1);
  assert.ok(nodes.some((n) => n.edges.some((e) => e.crossing)), 'Zebrastreifen im Graph');
});

// ---------------------------------------------------------------- Simulation
test('Passanten: 4 Minuten ohne Feststecken, ohne Eindringen in Hindernisse, verteilt', () => {
  const sim = new CrowdSim(pedestrianObstacles(), seeded(42));
  const player = { x: 15, z: -7.9 }; // Spielfigur steht auf dem Gehweg vor der Firma
  for (let i = 0; i < 24; i++) sim.spawn(player.x, player.z, { roamer: i % 9 === 0, desired: i % 9 === 0 ? 2.8 : undefined });
  assert.equal(sim.agents.length, 24);
  // Mindestabstand beim Erscheinen
  for (const a of sim.agents) for (const b of sim.agents) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2.5, 'nicht aufeinander erzeugt');
  const cars = [
    { x: 30, z: -16, dx: 1, dz: 0 },
    { x: -63, z: 40, dx: 0, dz: 1 },
  ];
  const last = new Map(sim.agents.map((a) => [a.id, { x: a.x, z: a.z, t: 0 }]));
  let maxStill = 0;
  let maxFront = 0;
  let worstPen = 0;
  let close = 0;
  let samples = 0;
  const dt = 0.05;
  for (let step = 0; step < 240 / dt; step++) {
    const t = step * dt;
    // Fahrzeuge bewegen sich
    for (const c of cars) {
      c.x += c.dx * 10 * dt;
      c.z += c.dz * 10 * dt;
    }
    sim.step(dt, { player, cars });
    for (const a of sim.agents) {
      worstPen = Math.max(worstPen, AGENT_R - sim.obstacleClearance(a));
      const l = last.get(a.id)!;
      if (Math.hypot(a.x - l.x, a.z - l.z) > 1.5) last.set(a.id, { x: a.x, z: a.z, t });
      else if (a.state === 'walk') maxStill = Math.max(maxStill, t - l.t);
      else l.t = t; // wartet bewusst (Zebrastreifen)
    }
    if (step % 10 === 0) {
      samples++;
      maxFront = Math.max(maxFront, sim.agents.filter((a) => inR(COMPANY_FRONT, a.x, a.z)).length);
      for (let i = 0; i < sim.agents.length; i++)
        for (let j = i + 1; j < sim.agents.length; j++) if (Math.hypot(sim.agents[i].x - sim.agents[j].x, sim.agents[i].z - sim.agents[j].z) < AGENT_R * 1.6) close++;
    }
  }
  assert.ok(worstPen < 0.03, `kein Eindringen in Hindernisse (max. ${worstPen.toFixed(3)} m)`);
  assert.ok(maxStill < 10, `niemand bleibt dauerhaft hängen (längster Stillstand ${maxStill.toFixed(1)} s)`);
  assert.ok(maxFront <= 3, `vor dem Firmengelände höchstens drei gleichzeitig (${maxFront})`);
  assert.ok(close / samples < 0.5, `Passanten stehen nicht aufeinander (${close} enge Begegnungen)`);
  assert.ok(sim.stats.relocations <= 12, `selten umgesetzt (${sim.stats.relocations})`);
  // verschiedene Ziele
  assert.ok(new Set(sim.agents.map((a) => a.goal)).size >= 12, 'unterschiedliche Ziele');
});

test('Passanten: Spielfigur im Weg → warten und seitlich vorbei, nie durch sie hindurch', () => {
  const sim = new CrowdSim(pedestrianObstacles(), seeded(7));
  const a = sim.spawn(0, -60, { minD: 0, maxD: 400 })!;
  const T = sim.nodes[a.path[0]];
  // Spielfigur 3 m vor den Passanten auf dessen Weg stellen
  const d = Math.hypot(T.x - a.x, T.z - a.z);
  const player = { x: a.x + ((T.x - a.x) / d) * 3, z: a.z + ((T.z - a.z) / d) * 3 };
  let minD = Infinity;
  for (let i = 0; i < 400; i++) {
    sim.step(0.05, { player });
    minD = Math.min(minD, Math.hypot(a.x - player.x, a.z - player.z));
  }
  assert.ok(minD > 0.45, `Abstand zur Figur gehalten (${minD.toFixed(2)} m)`);
  assert.ok(Math.hypot(a.x - player.x, a.z - player.z) > 2, 'ist vorbeigegangen');
});

// ---------------------------------------------------------------- Gang ohne Rutschen
test('Gehen: Standfuß bleibt am Boden und gleitet kaum (Schrittphase aus der Strecke)', () => {
  for (const speed of [0.8, 1.2, 1.6]) {
    const rate = strideRate('gehen', speed, 1);
    let worstSlide = 0;
    let worstLift = 0;
    // eine Standphase des linken Beins: Hüftwinkel nimmt ab (Phase π/2 … 3π/2)
    let prevFoot = Number.NaN;
    let prevBody = 0;
    for (let k = 0; k <= 40; k++) {
      const ph = Math.PI / 2 + (k / 40) * Math.PI;
      const body = (ph - Math.PI / 2) / rate;
      const p = basePose('gehen', { t: 0, stride: ph, gait: speed });
      const h = p.joints.hipL[0];
      const kn = p.joints.kneeL[0];
      const fx = body + DIMS.thigh * Math.sin(h) + DIMS.shin * Math.sin(h + kn);
      const fy = DIMS.hip + p.lift - DIMS.thigh * Math.cos(h) - DIMS.shin * Math.cos(h + kn) - DIMS.foot;
      // an den Rändern der Standphase (Doppelstütze, Abrollen) darf die Ferse leicht abheben
      if (k > 4 && k < 36) worstLift = Math.max(worstLift, fy);
      if (!Number.isNaN(prevFoot) && k > 4 && k < 36) worstSlide = Math.max(worstSlide, Math.abs(fx - prevFoot) / Math.max(1e-6, body - prevBody));
      prevFoot = fx;
      prevBody = body;
    }
    assert.ok(worstLift < 0.02, `Standfuß am Boden (${worstLift.toFixed(3)} m bei ${speed} m/s)`);
    assert.ok(worstSlide < 0.45, `Standfuß gleitet kaum (${(worstSlide * 100).toFixed(0)} % des Körperwegs bei ${speed} m/s)`);
  }
  assert.ok(gaitAmplitude('gehen', 0.6) < gaitAmplitude('gehen', 1.6), 'langsam = kleinere Schritte');
});
