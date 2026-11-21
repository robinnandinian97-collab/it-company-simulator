import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld } from '@/physics/CollisionWorld';
import { cityColliders, isOutdoorAt, outdoorPlace, OUTBUILDING } from '@/world/outdoor';
import { CITY_BOUNDS, CUSTOMER_PLOTS, ROAD_NODES, ROAD_WIDTH, STREETS_X, STREETS_Z, type Rect } from '@/data/city';
import { COMPANY_GROUNDS, FOOTPRINT } from '@/data/building';
import { relocateLegacySitePos, SITE_ORIGIN, inSiteArea, sitePose } from '@/data/fleet';
import { CELLAR } from '@/data/underground';
import { ROOMS } from '@/world/layout';
import { graphicsProfile } from '@/world/graphicsProfile';
import { DEFAULT_SETTINGS } from '@/state/settings';

/** Außenwelt A1 – begehbare Stadt im Hauptspiel (Three.js), gebaut aus den gemeinsamen Weltdaten. */

const overlaps = (a: Rect, b: Rect) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

test('CollisionWorld: statische Kollider im Raster schieben wie normale Kollider, auch über Zellgrenzen', () => {
  const cw = new CollisionWorld();
  // Box über mehrere Rasterzellen (16 m) und eine dynamische Box
  cw.addStatic(10, 40, 10, 12, 'wand');
  const door = cw.add(0, 1, 0, 1, 'tuer');
  const p = { x: 33, z: 11.9 };
  cw.resolveCircle(p, 0.3);
  assert.ok(p.z >= 12.3 - 1e-9, `aus der Box geschoben (z = ${p.z})`);
  const q = { x: 0.5, z: 0.5 };
  cw.resolveCircle(q, 0.3);
  assert.ok(q.x < -0.29 || q.x > 1.29 || q.z < -0.29 || q.z > 1.29, 'dynamische Box wirkt weiter');
  door.enabled = false;
  assert.equal(cw.overlaps({ x: 0.5, z: 0.5 }, 0.3), false);
  assert.equal(cw.overlaps({ x: 20, z: 11 }, 0.3), true);
  assert.equal(cw.overlaps({ x: 20, z: 20 }, 0.3), false);
  assert.deepEqual(cw.count, { dynamic: 1, static: 1 });
});

test('Innen/Außen: Räume und Keller innen, Vorplatz und Stadt außen, Kunden-Innenräume nicht außen', () => {
  for (const r of ROOMS) assert.equal(isOutdoorAt((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2), false, r.id);
  assert.equal(isOutdoorAt(COMPANY_GROUNDS.spawn.x, COMPANY_GROUNDS.spawn.z), true, 'Vorplatz');
  assert.equal(isOutdoorAt(15, -14), true, 'Gewerbestraße');
  assert.equal(isOutdoorAt(300, 50), true, 'Stadt');
  const o = SITE_ORIGIN.buero;
  assert.equal(isOutdoorAt(o.x + 5, o.z + 5), false, 'Kunden-Innenraum');
});

test('Ortsnamen im Freien: Firmengelände, Straße (mit Hysterese an Kreuzungen), Kundengrundstück, Viertel', () => {
  assert.equal(outdoorPlace(15, -2).name, 'Firmengelände');
  assert.equal(outdoorPlace(120, -14).name, 'Gewerbestraße');
  assert.equal(outdoorPlace(70, -60).name, 'Hafenstraße');
  // Kreuzung Hafenstraße/Gewerbestraße: wer von der Gewerbestraße kommt, bleibt dort, bis er sie verlässt
  const cur = outdoorPlace(80, -14).id;
  assert.equal(outdoorPlace(70, -14, cur).name, 'Gewerbestraße');
  assert.equal(outdoorPlace(70, -40, cur).name, 'Hafenstraße');
  for (const p of CUSTOMER_PLOTS) {
    const c = { x: (p.rect.minX + p.rect.maxX) / 2, z: (p.rect.minZ + p.rect.maxZ) / 2 };
    assert.ok(outdoorPlace(c.x, c.z).name.startsWith(p.name), p.customerId);
  }
  assert.equal(outdoorPlace(250, 40).name, 'Wohnviertel');
  for (const id of [outdoorPlace(15, -2).id, outdoorPlace(120, -14).id, outdoorPlace(250, 40).id]) assert.ok(id.startsWith('aussen:'));
});

test('Kunden-Innenräume liegen außerhalb der Stadt; alte Positionen werden verschoben, andere nicht', () => {
  for (const o of Object.values(SITE_ORIGIN)) {
    assert.ok(o.z + 100 < CITY_BOUNDS.minZ, 'südlich der Stadtgrenze');
    assert.ok(inSiteArea(o.z) && inSiteArea(o.z + 60));
  }
  assert.equal(inSiteArea(CITY_BOUNDS.minZ), false);
  // alte Parkposition beim Kunden (Version 1.8: Ursprung x 120 / z 0)
  const moved = relocateLegacySitePos('steuer-wagner', 133, -5.5);
  assert.deepEqual(moved, { x: 133, z: -5.5 + SITE_ORIGIN.buero.z });
  assert.deepEqual(moved, { x: sitePose('steuer-wagner').x, z: sitePose('steuer-wagner').z });
  // Positionen in der Stadt (z. B. von Godot geparkt) bleiben
  assert.deepEqual(relocateLegacySitePos('steuer-wagner', 400, 50), { x: 400, z: 50 });
  assert.deepEqual(relocateLegacySitePos('unbekannt', 133, -5.5), { x: 133, z: -5.5 });
});

test('Stadt-Kollider: nichts auf der Fahrbahn, nichts im Firmengebäude, Nebengebäude umschließt den Keller', () => {
  const half = ROAD_WIDTH / 2;
  const roads: Rect[] = [
    ...STREETS_X.map((s) => ({ minX: s.x - half, maxX: s.x + half, minZ: STREETS_Z[0].z - half, maxZ: STREETS_Z.at(-1)!.z + half })),
    ...STREETS_Z.map((s) => ({ minX: STREETS_X[0].x - half, maxX: STREETS_X.at(-1)!.x + half, minZ: s.z - half, maxZ: s.z + half })),
  ];
  const list = cityColliders().filter((c) => c.tag !== 'bounds');
  for (const c of list) {
    for (const r of roads) assert.ok(!overlaps(c.rect, r), `${c.tag} auf der Fahrbahn: ${JSON.stringify(c.rect)}`);
    assert.ok(!overlaps(c.rect, { minX: FOOTPRINT.minX - 0.2, maxX: FOOTPRINT.maxX + 0.2, minZ: COMPANY_GROUNDS.forecourt.minZ, maxZ: FOOTPRINT.maxZ + 0.2 }), `${c.tag} am Firmengebäude`);
    assert.ok(!overlaps(c.rect, CELLAR), `${c.tag} im Keller`);
  }
  assert.ok(OUTBUILDING.minX < CELLAR.minX && OUTBUILDING.maxZ > CELLAR.maxZ);
});

test('Begehbarkeit: vom Vorplatz durch die Einfahrt auf die Straße, zu jeder Kreuzung und vor jede Kunden-Tür', () => {
  const cw = new CollisionWorld();
  for (const c of cityColliders()) cw.addStatic(c.rect.minX, c.rect.maxX, c.rect.minZ, c.rect.maxZ, c.tag);
  // Firmengebäude (geschlossen) und die Hecken der Web-Welt (Vorplatz, Parkplatz mit Einfahrtslücke)
  cw.add(FOOTPRINT.minX - 0.1, FOOTPRINT.maxX + 0.1, FOOTPRINT.minZ - 0.1, FOOTPRINT.maxZ + 0.1, 'gebaeude');
  for (const h of COMPANY_GROUNDS.hedges) cw.add(h.minX, h.maxX, h.minZ, h.maxZ, 'hecke');
  cw.add(6.45, 6.75, -3.75, -2.6, 'lot');
  cw.add(23.9, 24.2, -3.75, 0, 'lot');

  const R = 0.3;
  const step = 0.5;
  const b = CITY_BOUNDS;
  const nx = Math.round((b.maxX - b.minX) / step);
  const nz = Math.round((b.maxZ - b.minZ) / step);
  const idx = (i: number, j: number) => j * nx + i;
  const seen = new Uint8Array(nx * nz);
  const cell = (x: number, z: number): [number, number] => [Math.floor((x - b.minX) / step), Math.floor((z - b.minZ) / step)];
  const center = (i: number, j: number) => ({ x: b.minX + (i + 0.5) * step, z: b.minZ + (j + 0.5) * step });
  const start = cell(COMPANY_GROUNDS.spawn.x, COMPANY_GROUNDS.spawn.z);
  assert.equal(cw.overlaps(center(...start), R), false, 'Start frei');
  const queue = [idx(...start)];
  seen[queue[0]] = 1;
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k] % nx;
    const j = Math.floor(queue[k] / nx);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di;
      const c = j + dj;
      if (a < 0 || c < 0 || a >= nx || c >= nz || seen[idx(a, c)]) continue;
      seen[idx(a, c)] = 2; // besucht, evtl. blockiert
      if (cw.overlaps(center(a, c), R)) continue;
      seen[idx(a, c)] = 1;
      queue.push(idx(a, c));
    }
  }
  const ok = (x: number, z: number, what: string) => {
    // in einem kleinen Umkreis muss eine erreichte Zelle liegen (Rasterversatz)
    const [i, j] = cell(x, z);
    let hit = false;
    for (let di = -2; di <= 2 && !hit; di++) for (let dj = -2; dj <= 2 && !hit; dj++) hit = seen[idx(i + di, j + dj)] === 1;
    assert.ok(hit, `${what} nicht erreichbar (${x.toFixed(1)} / ${z.toFixed(1)})`);
  };
  ok(15, -14, 'Gewerbestraße vor der Einfahrt');
  for (const n of ROAD_NODES) ok(n.x, n.z, `Kreuzung ${n.id}`);
  for (const p of CUSTOMER_PLOTS) {
    const out = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[p.building.front]!;
    ok(p.entrance.x + out[0] * 1.5, p.entrance.z + out[1] * 1.5, `Eingang ${p.name}`);
    for (const s of p.parking) ok(s.x, s.z, `Stellplatz ${p.name}`);
  }
  // Stadtgebäude sind nicht betretbar
  const [hi, hj] = cell((OUTBUILDING.minX + OUTBUILDING.maxX) / 2, (OUTBUILDING.minZ + OUTBUILDING.maxZ) / 2);
  assert.notEqual(seen[idx(hi, hj)], 1, 'Nebengebäude/Keller von außen nicht betretbar');
});

test('Sichtweite im Freien größer als im Gebäude, für jede Stufe', () => {
  for (const v of ['kurz', 'mittel', 'weit', 'maximal'] as const) {
    const p = graphicsProfile({ ...DEFAULT_SETTINGS, viewDistance: v });
    assert.ok(p.outdoorView.far > p.view.far && p.outdoorView.fogFar <= p.outdoorView.far && p.outdoorView.fogNear < p.outdoorView.fogFar, v);
  }
});
