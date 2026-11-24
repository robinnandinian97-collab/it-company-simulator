import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RES_HOUSE_BY_ID, RES_UNITS } from '@/data/residential';
import { profileOf } from '@/systems/residential/schedule';
import { footprint, interiorOf } from '@/systems/residential/interior';
import { allResidents, entrySpot, pathBetween, personStateAt, residentsOf } from '@/systems/residents/residents';

const at = (day: number, h: number, m = 0) => (day - 1) * 1440 + h * 60 + m;

test('Bewohner: Anzahl nach Profil, Kinder nur in Familien, Senioren bei Rentnern, Vornamen je Haushalt eindeutig', () => {
  let total = 0;
  for (const u of RES_UNITS) {
    const p = profileOf(u);
    const rs = residentsOf(u.id);
    assert.equal(rs.length, p.persons, u.id);
    total += rs.length;
    assert.equal(new Set(rs.map((r) => r.first)).size, rs.length, `${u.id}: Vornamen`);
    for (const r of rs) {
      assert.equal(r.last, u.name);
      if (r.kind === 'kind') assert.equal(p.kind, 'familie');
      if (p.kind === 'rentner') assert.equal(r.kind, 'senior');
    }
  }
  assert.equal(allResidents().length, total);
  assert.ok(total > RES_UNITS.length * 1.6, `${total} Bewohner`);
  assert.deepEqual(residentsOf(RES_UNITS[0].id), residentsOf(RES_UNITS[0].id));
});

test('Plätze: liegen im Bett, sitzen auf Sofa/Stuhl, kochen am Herd – immer in der eigenen Wohnung', () => {
  const day = 9;
  const counts: Record<string, number> = {};
  for (const r of allResidents()) {
    const h = RES_HOUSE_BY_ID.get(r.house)!;
    for (const t of [at(day, 3), at(day, 7, 10), at(day, 12), at(day, 18, 20), at(day, 21, 30), at(day, 23, 50)]) {
      const s = personStateAt(r, t);
      counts[s.spot ? s.spot.pose : 'weg'] = (counts[s.spot ? s.spot.pose : 'weg'] ?? 0) + 1;
      if (!s.spot) continue;
      const room = h.rooms.find((x) => x.id === s.spot!.room)!;
      assert.equal(room.unit, r.unit, `${r.id}: eigener Raum`);
      assert.ok(s.spot.u >= room.box.u0 - 0.05 && s.spot.u <= room.box.u1 + 0.05 && s.spot.v >= room.box.v0 - 0.05 && s.spot.v <= room.box.v1 + 0.05, `${r.id}: im Raum`);
      assert.ok(Math.abs(Math.hypot(s.spot.fu, s.spot.fv) - 1) < 0.05, 'Blickrichtung normiert');
      if (s.activity === 'schlaeft') assert.equal(s.spot.pose, 'liegen');
      if (s.activity === 'pc' && s.label === 'sitzt am Computer') {
        const chair = interiorOf(h.id).items.find((i) => i.room === s.spot!.room && i.kind === 'buerostuhl')!;
        const f = footprint(chair);
        assert.ok(s.spot.u > f.u0 - 0.3 && s.spot.u < f.u1 + 0.3 && s.spot.v > f.v0 - 0.3 && s.spot.v < f.v1 + 0.3, 'am Bürostuhl');
      }
      // Stehplätze nicht in Möbeln
      if (s.spot.pose === 'stehen' && s.activity === 'wach' && !s.label.includes('Bad')) {
        const solid = interiorOf(h.id).items.filter((i) => i.room === room.id && !i.flat).map(footprint);
        assert.ok(!solid.some((f) => s.spot!.u > f.u0 && s.spot!.u < f.u1 && s.spot!.v > f.v0 && s.spot!.v < f.v1), `${r.id}: steht in einem Möbel`);
      }
    }
  }
  assert.ok(counts.liegen > 50 && counts.sitzen > 30 && counts.stehen > 30 && counts.weg > 30, JSON.stringify(counts));
  // Doppelbett: zwei Schlafende einer Wohnung liegen nebeneinander, nicht übereinander
  for (const u of RES_UNITS) {
    const rs = residentsOf(u.id).filter((r) => r.kind !== 'kind');
    if (rs.length < 2) continue;
    const a = personStateAt(rs[0], at(day, 3));
    const b = personStateAt(rs[1], at(day, 3));
    if (a.spot && b.spot && a.activity === 'schlaeft' && b.activity === 'schlaeft') assert.notEqual(a.spot.key, b.spot.key, `${u.id}: gleicher Schlafplatz`);
  }
});

test('Wege: über Innentüren und Treppe, enden am Ziel; Ausgang über Wohnungs- bzw. Haustür', () => {
  let stairsUsed = 0;
  for (const u of RES_UNITS) {
    const h = RES_HOUSE_BY_ID.get(u.house)!;
    const rooms = h.rooms.filter((r) => r.unit === u.id);
    for (const a of rooms)
      for (const b of rooms) {
        const from = { room: a.id, u: (a.box.u0 + a.box.u1) / 2, v: (a.box.v0 + a.box.v1) / 2 };
        const to = { room: b.id, u: (b.box.u0 + b.box.u1) / 2, v: (b.box.v0 + b.box.v1) / 2 };
        const path = pathBetween(h, from, to);
        assert.ok(path.length >= 1);
        const last = path.at(-1)!;
        assert.deepEqual([last.u, last.v, last.floor], [to.u, to.v, b.floor]);
        if (a.floor !== b.floor) {
          stairsUsed++;
          assert.ok(path.some((w) => w.y > 0.5), `${a.id}→${b.id}: Treppe`);
        }
        // jeder Schritt bleibt kurz genug, um nicht durch Wände zu laufen (Türen dazwischen)
        let prev = { u: from.u, v: from.v };
        for (const w of path) {
          const d = Math.hypot(w.u - prev.u, w.v - prev.v);
          assert.ok(d < 14, 'Wegstück zu lang');
          prev = w;
        }
      }
    const e = entrySpot(h, u.id);
    const flur = h.rooms.find((r) => r.id === e.room)!;
    assert.equal(flur.kind, 'flur');
  }
  assert.ok(stairsUsed > 0);
});
