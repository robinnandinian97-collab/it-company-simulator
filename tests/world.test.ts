import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROOMS } from '@/world/layout';
import { BUILDING, WALLS, FOOTPRINT, COMPANY_GROUNDS, type WallDef } from '@/data/building';
import { CITY, CUSTOMER_PLOTS, CITY_BUILDINGS, BLOCKS, ROAD_EDGES, ROAD_NODES, STREET_LIGHTS, TREES, COMPANY_ACCESS, routeLength, roadPointPos, METERS_PER_KM, type Rect } from '@/data/city';
import { SITES } from '@/data/fleet';
import { CUSTOMERS } from '@/data/customers';
import { exportFiles, worldJson } from '../core/world';

/** Phase 4 – Weltdaten für Godot: Grundriss wie die Web-Version, begehbar; Stadt ohne Überschneidungen. */

const overlaps = (a: Rect, b: Rect) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
const inside = (a: Rect, b: Rect) => a.minX >= b.minX && a.maxX <= b.maxX && a.minZ >= b.minZ && a.maxZ <= b.maxZ;

test('Exportdateien (world.json, Siedlung, Straßenraum, Testfälle) sind aktuell – sonst: npm run world:export', () => {
  const files = exportFiles();
  assert.equal(files['shared/data/world.json'], worldJson());
  for (const [file, expected] of Object.entries(files)) {
    assert.equal(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), expected, file);
  }
});

test('Gebäude: Räume wie layout.ts, Wände im Grundriss, Öffnungen innerhalb der Wände ohne Überlappung', () => {
  for (const r of BUILDING.rooms) {
    const src = ROOMS.find((x) => x.id === r.id)!;
    assert.deepEqual([r.minX, r.maxX, r.minZ, r.maxZ], [src.minX, src.maxX, src.minZ, src.maxZ], r.id);
    assert.ok(inside(r, FOOTPRINT), `${r.id} außerhalb`);
  }
  assert.equal(BUILDING.rooms.length, ROOMS.length - 1, 'alle Räume außer dem Keller');
  for (const w of WALLS) {
    assert.ok(w.from < w.to);
    const sorted = [...w.openings].sort((a, b) => a.at - b.at);
    sorted.forEach((o, i) => {
      assert.ok(o.at - o.width / 2 >= w.from - 1e-9 && o.at + o.width / 2 <= w.to + 1e-9, `Öffnung außerhalb der Wand ${w.axis}${w.fixed}`);
      assert.ok(o.top > o.bottom && o.top <= BUILDING.height);
      if (i > 0) assert.ok(sorted[i - 1].at + sorted[i - 1].width / 2 <= o.at - o.width / 2 + 1e-9, 'Öffnungen überlappen');
    });
  }
  // Außenhülle geschlossen: Fassaden auf allen vier Seiten über die volle Länge
  const cover = (axis: 'x' | 'z', fixed: number, len: number) =>
    WALLS.filter((w) => w.axis === axis && w.fixed === fixed && w.exterior).reduce((s, w) => s + (w.to - w.from), 0) === len;
  assert.ok(cover('x', 0, 36) && cover('x', 16.5, 36) && cover('z', 0, 16.5) && cover('z', 36, 16.5));
  // genau ein Außeneingang (Schiebetür)
  const doors = WALLS.filter((w) => w.exterior).flatMap((w) => w.openings.filter((o) => o.passable));
  assert.equal(doors.length, 1);
  assert.equal(doors[0].at, COMPANY_GROUNDS.entrance.x);
});

/** Begehbarkeit auf einem 0,1-m-Raster: Wände blockieren, begehbare Öffnungen nicht (gesperrte Ausbautüren optional) */
function reachable(open: (w: WallDef, o: WallDef['openings'][number]) => boolean): Set<string> {
  const step = 0.1;
  const half = BUILDING.wallThickness / 2 + 0.25; // Wand + Spielerradius
  const blocked = (x: number, z: number) =>
    WALLS.some((w) => {
      const [a, f] = w.axis === 'x' ? [x, z] : [z, x];
      if (Math.abs(f - w.fixed) > half || a < w.from - half || a > w.to + half) return false;
      return !w.openings.some((o) => open(w, o) && a > o.at - o.width / 2 + 0.25 && a < o.at + o.width / 2 - 0.25);
    });
  const seen = new Set<string>();
  const key = (i: number, j: number) => `${i},${j}`;
  const start = BUILDING.grounds.spawnInside;
  const queue: [number, number][] = [[Math.round(start.x / step), Math.round(start.z / step)]];
  while (queue.length) {
    const [i, j] = queue.pop()!;
    const k = key(i, j);
    if (seen.has(k)) continue;
    const x = i * step;
    const z = j * step;
    if (x < -3 || x > 39 || z < -3 || z > 19.5 || blocked(x, z)) continue;
    seen.add(k);
    queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  const rooms = new Set<string>();
  for (const r of BUILDING.rooms) {
    const cx = Math.round((r.minX + r.maxX) / 2 / step);
    const cz = Math.round((r.minZ + r.maxZ) / 2 / step);
    if (seen.has(key(cx, cz))) rooms.add(r.id);
  }
  if (seen.has(key(Math.round(4.5 / step), Math.round(-2 / step)))) rooms.add('draußen');
  return rooms;
}

test('Begehbarkeit: alle Räume über Türen erreichbar, Ausbauflächen erst nach Anmietung, Ausgang nach draußen', () => {
  const all = reachable((_w, o) => o.passable);
  for (const r of BUILDING.rooms) assert.ok(all.has(r.id), `${r.name} nicht erreichbar`);
  assert.ok(all.has('draußen'), 'Eingang führt nach draußen');
  const locked = reachable((_w, o) => o.passable && !o.expansion);
  for (const r of BUILDING.rooms) assert.equal(locked.has(r.id), !r.expansion, `${r.name}: Sperre der Ausbaufläche`);
});

test('Straßennetz: zusammenhängend, Kanten passen zu den Knoten', () => {
  const ids = new Set(ROAD_NODES.map((n) => n.id));
  for (const e of ROAD_EDGES) {
    assert.ok(ids.has(e.a) && ids.has(e.b));
    assert.ok(e.length > 0);
  }
  for (const n of ROAD_NODES) {
    const p = { edge: ROAD_EDGES.find((e) => e.a === n.id || e.b === n.id)!.id, t: 0 };
    assert.ok(Number.isFinite(routeLength(COMPANY_ACCESS, p)), `${n.id} nicht erreichbar`);
  }
  const pos = roadPointPos(COMPANY_ACCESS);
  assert.equal(pos.z, -14);
  assert.ok(pos.x > 13 && pos.x < 18);
});

test('Kundengrundstücke: jeder Kunde mit Standort, Fahrstrecke ≈ 40 m je km, keine Überschneidungen', () => {
  assert.equal(CUSTOMER_PLOTS.length, Object.keys(SITES).length);
  for (const c of CUSTOMERS) assert.ok(CUSTOMER_PLOTS.some((p) => p.customerId === c.id), `${c.name} ohne Grundstück`);
  for (const p of CUSTOMER_PLOTS) {
    const block = BLOCKS.find((b) => inside(p.rect, b.rect));
    assert.ok(block, `${p.name}: Grundstück liegt nicht in einem Block (Straße/Gehweg)`);
    assert.ok(inside(p.building.rect, p.rect), `${p.name}: Gebäude außerhalb des Grundstücks`);
    for (const s of p.parking) assert.ok(s.x >= p.rect.minX && s.x <= p.rect.maxX && s.z >= p.rect.minZ && s.z <= p.rect.maxZ, `${p.name}: Stellplatz außerhalb`);
    assert.ok(!overlaps(p.building.rect, { minX: Math.min(...p.parking.map((s) => s.x)) - 1.2, maxX: Math.max(...p.parking.map((s) => s.x)) + 1.2, minZ: Math.min(...p.parking.map((s) => s.z)) - 1.2, maxZ: Math.max(...p.parking.map((s) => s.z)) + 1.2 }), `${p.name}: Stellplätze im Gebäude`);
    const meters = routeLength(COMPANY_ACCESS, p.access);
    const perKm = meters / p.km;
    assert.ok(perKm > METERS_PER_KM * 0.85 && perKm < METERS_PER_KM * 1.15, `${p.name}: ${meters.toFixed(0)} m für ${p.km} km`);
    assert.ok(p.street && p.number > 0);
  }
  for (let i = 0; i < CUSTOMER_PLOTS.length; i++) for (let j = i + 1; j < CUSTOMER_PLOTS.length; j++) assert.ok(!overlaps(CUSTOMER_PLOTS[i].rect, CUSTOMER_PLOTS[j].rect));
  // Reihenfolge der Entfernungen bleibt erhalten (näher in km = kürzere Strecke)
  const sorted = [...CUSTOMER_PLOTS].sort((a, b) => a.km - b.km);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].km > sorted[i - 1].km) assert.ok(routeLength(COMPANY_ACCESS, sorted[i].access) > routeLength(COMPANY_ACCESS, sorted[i - 1].access));
});

test('Bebauung: Gebäude in Blöcken, ohne Überschneidung, nicht auf Firmen- oder Kundengrundstücken; Laternen am Straßenrand', () => {
  assert.ok(CITY_BUILDINGS.length > 80, `nur ${CITY_BUILDINGS.length} Gebäude`);
  for (const b of CITY_BUILDINGS) {
    assert.ok(BLOCKS.some((bl) => inside(b.rect, bl.rect)), `${b.id} auf Straße/Gehweg`);
    assert.ok(!overlaps(b.rect, CITY.companyArea), `${b.id} auf dem Firmengelände`);
    for (const p of CUSTOMER_PLOTS) assert.ok(!overlaps(b.rect, p.rect), `${b.id} auf Grundstück ${p.name}`);
    assert.ok(b.height >= 3 && b.height <= 25);
  }
  for (let i = 0; i < CITY_BUILDINGS.length; i++) for (let j = i + 1; j < CITY_BUILDINGS.length; j++) assert.ok(!overlaps(CITY_BUILDINGS[i].rect, CITY_BUILDINGS[j].rect), `${CITY_BUILDINGS[i].id} ↔ ${CITY_BUILDINGS[j].id}`);
  for (const t of TREES) assert.ok(!CITY_BUILDINGS.some((b) => t.x > b.rect.minX && t.x < b.rect.maxX && t.z > b.rect.minZ && t.z < b.rect.maxZ), 'Baum im Gebäude');
  // Laternen stehen auf dem Gehweg (zwischen Fahrbahnrand und Grundstücksgrenze)
  for (const l of STREET_LIGHTS) {
    const dx = Math.min(...CITY.streetsX.map((s) => Math.abs(l.x - s.x)));
    const dz = Math.min(...CITY.streetsZ.map((s) => Math.abs(l.z - s.z)));
    const d = Math.min(dx, dz);
    assert.ok(d > CITY.roadWidth / 2 && d < CITY.roadWidth / 2 + CITY.sidewalk, `Laterne bei ${l.x},${l.z}`);
  }
  // Firmengebäude liegt im Firmenblock an der Gewerbestraße
  assert.ok(inside(FOOTPRINT, CITY.companyArea));
  assert.equal(BLOCKS.find((b) => inside(FOOTPRINT, b.rect))?.district, 'firma');
});
