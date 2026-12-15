import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, ROAD_EDGES, STREETS_Z, routeLength, COMPANY_ACCESS, type Rect } from '@/data/city';
import {
  RES_BLOCKS,
  RES_CARS,
  RES_HOUSES,
  RES_PATHS,
  RES_UNITS,
  RES_WINDOWS,
  SIEDLUNG_ACCESS,
  residentialColliders,
  toWorld,
} from '@/data/residential';
import { PARKED_CARS } from '@/world/streetFurniture';
import { profileOf, roomLit, unitStateAt } from '@/systems/residential/schedule';

const inside = (a: Rect, b: Rect, pad = 0.01) => a.minX >= b.minX - pad && a.maxX <= b.maxX + pad && a.minZ >= b.minZ - pad && a.maxZ <= b.maxZ + pad;
const overlap = (a: Rect, b: Rect, pad = 0) => a.minX < b.maxX - pad && a.maxX > b.minX + pad && a.minZ < b.maxZ - pad && a.maxZ > b.minZ + pad;
const inR = (r: Rect, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
const at = (day: number, h: number, m = 0) => (day - 1) * 1440 + h * 60 + m;

test('Stadt: neue Straße „Am Rosenhang“ nördlich des Nordrings, drei Siedlungsblöcke, im Straßennetz erreichbar', () => {
  assert.equal(STREETS_Z.at(-1)!.name, 'Am Rosenhang');
  assert.ok(STREETS_Z.at(-1)!.z > STREETS_Z.find((s) => s.name === 'Nordring')!.z);
  assert.equal(BLOCKS.filter((b) => b.district === 'siedlung').length, 3);
  assert.ok(ROAD_EDGES.some((e) => e.street === 'Am Rosenhang'));
  const len = routeLength(COMPANY_ACCESS, SIEDLUNG_ACCESS);
  assert.ok(Number.isFinite(len) && len > 100 && len < 1200, `Fahrstrecke ${len}`);
});

test('Lageplan: Einfamilien-, Reihen- und Mehrfamilienhäuser, ohne Überschneidungen, im Block', () => {
  const types = new Set(RES_HOUSES.map((h) => h.type));
  assert.deepEqual([...types].sort(), ['efh', 'mfh', 'reihenhaus']);
  assert.ok(RES_HOUSES.length >= 40);
  for (const h of RES_HOUSES) {
    assert.ok(RES_BLOCKS.some((b) => inside(h.lotRect, b)), `${h.id} im Block`);
    assert.ok(inside(h.rect, h.lotRect), `${h.id} Baukörper im Grundstück`);
    assert.ok(h.floors >= 2 && h.eaves > 5);
    assert.equal(h.doors.length, 2, 'Haus- und Hintereingang');
    assert.ok(h.units.length >= 1);
  }
  for (let i = 0; i < RES_HOUSES.length; i++)
    for (let j = i + 1; j < RES_HOUSES.length; j++) {
      assert.ok(!overlap(RES_HOUSES[i].rect, RES_HOUSES[j].rect), 'Häuser überlappen');
      assert.ok(!overlap(RES_HOUSES[i].lotRect, RES_HOUSES[j].lotRect), 'Grundstücke überlappen');
    }
  // Hausnummern je Straße eindeutig
  const keys = RES_HOUSES.map((h) => `${h.street} ${h.number}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('Wohnungen und Fenster: Namen, Räume, Fenster auf der Fassade, MFH mit 6–8 Wohnungen', () => {
  assert.ok(RES_UNITS.length >= 70);
  for (const u of RES_UNITS) assert.ok(u.name.length > 1 && Number.isInteger(u.seed));
  for (const h of RES_HOUSES.filter((x) => x.type === 'mfh')) assert.ok(h.units.length >= 6 && h.units.length <= 8);
  const rooms = new Set(RES_WINDOWS.map((w) => w.room));
  for (const r of ['wohnen', 'schlafen', 'kueche', 'bad', 'buero', 'flur']) assert.ok(rooms.has(r as never), r);
  for (const w of RES_WINDOWS) {
    const h = RES_HOUSES.find((x) => x.id === w.house)!;
    const r = h.rect;
    // Scheibe liegt auf dem Rand des Baukörpers (±5 cm) und innerhalb der Wandhöhe
    const onEdge = Math.abs(w.x - r.minX) < 0.06 || Math.abs(w.x - r.maxX) < 0.06 || Math.abs(w.z - r.minZ) < 0.06 || Math.abs(w.z - r.maxZ) < 0.06;
    assert.ok(onEdge, `${w.id} auf der Fassade`);
    assert.ok(w.y + w.h / 2 < h.eaves && w.y - w.h / 2 > h.plinth, `${w.id} Höhe`);
    // Normale zeigt nach außen
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    assert.ok((w.x - cx) * w.nx + (w.z - cz) * w.nz > 0, `${w.id} Normale`);
  }
});

test('Begehbarkeit: Gartenwege, Fußweg zum Grünhof und Gartentore frei; Autos nicht in Häusern oder Zäunen', () => {
  const solid = residentialColliders().filter((c) => c.tag === 'house' || c.tag === 'garage' || c.tag === 'fence');
  // Gartenweg vom Gehweg bis kurz vor die Haustür frei
  for (const h of RES_HOUSES) {
    for (let v = 0.2; v < h.body.v0 - 0.3; v += 0.5) {
      const p = toWorld(h.frame, h.doorU, v);
      assert.ok(!solid.some((c) => inR(c.rect, p.x, p.z)), `${h.id}: Weg zur Haustür bei v=${v.toFixed(1)} versperrt`);
    }
    // Hintereingang: Gartentor in der Rückseite
    const g = toWorld(h.frame, h.type === 'mfh' ? h.doorU : (h.lot.u0 + h.lot.u1) / 2, h.lot.v1 - 0.05);
    assert.ok(!solid.some((c) => c.tag === 'fence' && inR(c.rect, g.x, g.z)), `${h.id}: Gartentor fehlt`);
  }
  // Fußweg vom Südrand in jeden Grünhof
  for (const r of RES_BLOCKS) {
    const x = (r.minX + r.maxX) / 2;
    for (let z = r.minZ + 0.5; z < r.minZ + 40; z += 0.5) assert.ok(!solid.some((c) => inR(c.rect, x, z)), `Fußweg bei z=${z}`);
    assert.ok(RES_PATHS.some((p) => inR(p, x, r.minZ + 5)));
  }
  // geparkte Autos der Siedlung (aus streetFurniture) kollidieren nicht mit Häusern/Zäunen
  const resCars = PARKED_CARS.filter((c) => RES_CARS.some((r) => r.x === c.x && r.z === c.z));
  assert.equal(resCars.length, RES_CARS.length);
  for (const c of resCars) assert.ok(!solid.some((s) => overlap(s.rect, c.rect, 0.02)), `Auto bei ${c.x}/${c.z}`);
});

test('Tagesablauf: nachts schlafen die meisten, tagsüber viele weg, abends Licht; reproduzierbar', () => {
  const day = 9; // Mittwoch (Tag 9 → Wochentag-Index 1)
  const count = (abs: number, f: (s: ReturnType<typeof unitStateAt>) => boolean) => RES_UNITS.filter((u) => f(unitStateAt(u, abs))).length;
  const n = RES_UNITS.length;
  const asleep3 = count(at(day, 3), (s) => s.asleep);
  const away11 = count(at(day, 11), (s) => !s.home);
  const home21 = count(at(day, 21), (s) => s.home && !s.asleep);
  assert.ok(asleep3 / n > 0.75, `nachts schlafen ${asleep3}/${n}`);
  assert.ok(asleep3 < n, 'manche sind nachts noch wach oder weg');
  assert.ok(away11 / n > 0.4, `vormittags unterwegs ${away11}/${n}`);
  assert.ok(home21 / n > 0.5, `abends wach zu Hause ${home21}/${n}`);
  // Licht: abends viele Fenster, mittags keins, nachts wenige
  const litAt = (abs: number, dark: boolean) => RES_WINDOWS.filter((w) => w.unit && roomLit(RES_UNITS.find((u) => u.id === w.unit)!, w.room, abs, dark)).length;
  assert.equal(litAt(at(day, 12), false), 0);
  const eve = litAt(at(day, 21), true);
  const night = litAt(at(day, 3), true);
  assert.ok(eve > 40, `abends ${eve} Fenster`);
  assert.ok(night < eve / 3, `nachts ${night} Fenster`);
  // reproduzierbar
  const u = RES_UNITS[5];
  assert.deepEqual(unitStateAt(u, at(day, 20, 15)), unitStateAt(u, at(day, 20, 15)));
  // Profile verschieden
  const kinds = new Set(RES_UNITS.map((x) => profileOf(x).kind));
  assert.ok(kinds.size >= 5);
  // Wochenende: vormittags mehr Leute zu Hause als werktags
  const awaySat = count(at(13, 11), (s) => !s.home);
  assert.ok(awaySat < away11, `Samstag weg ${awaySat} < Werktag ${away11}`);
});
