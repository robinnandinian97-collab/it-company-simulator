import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RES_HOUSES, RES_UNITS, toLocal, type Box2, type ResHouse } from '@/data/residential';
import { footprint, interiorOf, searchablesOf, unitHighlights } from '@/systems/residential/interior';
import { profileOf } from '@/systems/residential/schedule';

const area = (b: Box2) => (b.u1 - b.u0) * (b.v1 - b.v0);
const ov = (a: Box2, b: Box2, pad = 0.01) => a.u0 < b.u1 - pad && a.u1 > b.u0 + pad && a.v0 < b.v1 - pad && a.v1 > b.v0 + pad;
const inside = (a: Box2, b: Box2) => a.u0 >= b.u0 - 0.01 && a.u1 <= b.u1 + 0.01 && a.v0 >= b.v0 - 0.01 && a.v1 <= b.v1 + 0.01;

function reachable(h: ResHouse, floor: number): boolean {
  const rooms = h.rooms.filter((r) => r.floor === floor);
  const doors = h.innerDoors.filter((d) => d.floor === floor);
  const seen = new Set([rooms[0].id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of doors) {
      if (seen.has(d.a) !== seen.has(d.b)) {
        seen.add(d.a);
        seen.add(d.b);
        grew = true;
      }
    }
  }
  return seen.size === rooms.length;
}

test('Grundrisse: Räume füllen jedes Geschoss ohne Überschneidung, alle über Innentüren erreichbar', () => {
  for (const h of RES_HOUSES) {
    for (let f = 0; f < h.floors; f++) {
      const rooms = h.rooms.filter((r) => r.floor === f);
      if (h.type !== 'mfh' && f > 1) continue;
      assert.ok(rooms.length >= 3, `${h.id} Geschoss ${f}`);
      for (const r of rooms) assert.ok(inside(r.box, h.body), `${r.id} im Haus`);
      for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) assert.ok(!ov(rooms[i].box, rooms[j].box), `${rooms[i].id}/${rooms[j].id}`);
      const sum = rooms.reduce((s, r) => s + area(r.box), 0);
      assert.ok(Math.abs(sum - area(h.body)) < 0.5, `${h.id} Geschoss ${f}: Fläche ${sum.toFixed(1)} von ${area(h.body).toFixed(1)}`);
      assert.ok(reachable(h, f), `${h.id} Geschoss ${f} erreichbar`);
    }
    // Haustür führt in Flur bzw. Treppenhaus, Hintertür ins Wohnzimmer bzw. Treppenhaus
    const fd = h.rooms.find((r) => r.floor === 0 && h.doorU > r.box.u0 && h.doorU < r.box.u1 && Math.abs(r.box.v0 - h.body.v0) < 0.02)!;
    assert.ok(fd.kind === 'flur' || fd.kind === 'treppe', `${h.id}: Haustür in ${fd.kind}`);
    const bd = h.rooms.find((r) => r.floor === 0 && h.backDoorU > r.box.u0 && h.backDoorU < r.box.u1 && Math.abs(r.box.v1 - h.body.v1) < 0.02)!;
    assert.ok(bd.kind === 'wohnen' || bd.kind === 'treppe', `${h.id}: Hintertür in ${bd.kind}`);
    // Treppen: Einfamilien-/Reihenhaus eine, Mehrfamilienhaus je Geschoss außer oben
    assert.equal(h.stairs.length, h.type === 'mfh' ? h.floors - 1 : 1);
  }
});

test('Wohnungen: jede hat Flur, Küche, Bad, Wohn- und Schlafzimmer; Fenster liegen in Räumen derselben Wohnung', () => {
  for (const u of RES_UNITS) {
    const h = RES_HOUSES.find((x) => x.id === u.house)!;
    const kinds = new Set(h.rooms.filter((r) => r.unit === u.id).map((r) => r.kind));
    for (const k of ['flur', 'kueche', 'bad', 'wohnen', 'schlafen', 'buero'] as const) assert.ok(kinds.has(k), `${u.id}: ${k}`);
    if (h.type !== 'reihenhaus') assert.ok(kinds.has('abstell'), `${u.id}: Abstellraum`);
  }
  for (const h of RES_HOUSES) {
    for (const w of h.windows) {
      const p = toLocal(h.frame, w.x - w.nx * 0.35, w.z - w.nz * 0.35);
      const r = h.rooms.find((x) => x.floor === w.floor && p.u >= x.box.u0 - 0.01 && p.u <= x.box.u1 + 0.01 && p.v >= x.box.v0 - 0.01 && p.v <= x.box.v1 + 0.01);
      assert.ok(r, `${w.id} in einem Raum`);
      assert.equal(w.room, r!.kind);
      assert.equal(w.unit, r!.unit);
    }
  }
});

test('Einrichtung: Möbel in ihrem Raum, ohne Überschneidung, Türen und Treppen frei, reproduzierbar', () => {
  const t0 = Date.now();
  for (const h of RES_HOUSES) {
    const it = interiorOf(h.id);
    assert.strictEqual(interiorOf(h.id), it, 'zwischengespeichert');
    const solid = it.items.filter((i) => !i.flat && i.kind !== 'stuhl');
    for (const i of it.items) {
      const r = h.rooms.find((x) => x.id === i.room)!;
      assert.ok(inside(footprint(i), r.box), `${i.id} (${i.kind}) im Raum`);
    }
    for (let a = 0; a < solid.length; a++)
      for (let b = a + 1; b < solid.length; b++) if (solid[a].room === solid[b].room) assert.ok(!ov(footprint(solid[a]), footprint(solid[b])), `${solid[a].kind}/${solid[b].kind}`);
    // Innentüren: 50 cm vor der Öffnung steht nichts
    for (const d of h.innerDoors) {
      const z: Box2 = d.along === 'v' ? { u0: d.at - 0.5, u1: d.at + 0.5, v0: d.c - 0.4, v1: d.c + 0.4 } : { u0: d.c - 0.4, u1: d.c + 0.4, v0: d.at - 0.5, v1: d.at + 0.5 };
      for (const s of solid) if (h.rooms.find((r) => r.id === s.room)!.floor === d.floor) assert.ok(!ov(footprint(s), z), `${h.id}: ${s.kind} vor Innentür`);
    }
    for (const st of h.stairs) for (const s of solid) if (h.rooms.find((r) => r.id === s.room)!.floor === st.floor) assert.ok(!ov(footprint(s), st.box), `${h.id}: ${s.kind} auf der Treppe`);
  }
  assert.ok(Date.now() - t0 < 2000, 'schnell genug');
});

test('Behälter und Individualität: jede Wohnung durchsuchbar und anders eingerichtet; Profil wirkt', () => {
  const signatures = new Set<string>();
  let pcUnits = 0;
  let pcWithPc = 0;
  for (const u of RES_UNITS) {
    const s = searchablesOf(u.id);
    assert.ok(s.length >= 8, `${u.id}: ${s.length} Behälter`);
    const kinds = new Set(s.map((x) => x.search));
    for (const k of ['kleiderschrank', 'badschrank', 'kuechenschublade', 'schuhschrank'] as const) assert.ok(kinds.has(k), `${u.id}: ${k}`);
    const items = interiorOf(u.house).items.filter((i) => i.unit === u.id);
    signatures.add(items.map((i) => `${i.kind}:${i.color}:${i.u.toFixed(1)}`).join('|'));
    const p = profileOf(u);
    if (p.pc) {
      pcUnits++;
      if (unitHighlights(u.id).pc > 0) pcWithPc++;
    }
  }
  assert.equal(signatures.size, RES_UNITS.length, 'keine zwei Wohnungen gleich');
  assert.ok(pcWithPc / pcUnits > 0.8, `PC bei Computer-Profil ${pcWithPc}/${pcUnits}`);
  // Geräte existieren insgesamt in nennenswerter Zahl (W6/W7)
  const total = RES_UNITS.reduce((acc, u) => {
    const h = unitHighlights(u.id);
    return { laptop: acc.laptop + h.laptop, tv: acc.tv + h.tv, konsole: acc.konsole + h.konsole };
  }, { laptop: 0, tv: 0, konsole: 0 });
  assert.ok(total.laptop >= 10 && total.tv >= 30 && total.konsole >= 5, JSON.stringify(total));
});
