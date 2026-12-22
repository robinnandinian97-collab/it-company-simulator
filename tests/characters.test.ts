import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore, type PersistedState } from '@/state/gameStore';
import {
  BEARDS,
  GLASSES,
  SUNGLASSES,
  DEFAULT_AVATAR,
  HAIR_STYLES,
  HEAD_SHAPES,
  LABELS,
  ROLE_LABEL,
  employeeLook,
  employeeRole,
  figureForName,
  lockedReason,
  moraleExpression,
  normalizeLook,
  npcLook,
  unlockLevel,
  visitorRole,
  type NpcRole,
} from '@/data/characters';
import { DIMS, SEAT, basePose, blendPose, computePose, footHeight, sitLegAngles, wristOffset } from '@/world/characters/poses';
import { employeeActivity, visitorExpression } from '@/world/characters/behaviour';
import { graphicsProfile } from '@/world/graphicsProfile';
import { DEFAULT_SETTINGS } from '@/state/settings';

const st = () => gameStore.getState();
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// ---------------------------------------------------------------- Aussehen prüfen

test('normalizeLook: fehlendes Aussehen → Standard-Avatar (Hoodie, Jeans, Sneaker)', () => {
  const l = normalizeLook(undefined);
  assert.deepEqual(l, DEFAULT_AVATAR);
  assert.equal(l.top, 'hoodie');
  assert.equal(l.bottom, 'jeans');
  assert.equal(l.shoes, 'sneaker');
});

test('normalizeLook: ungültige Werte werden ersetzt, gültige übernommen', () => {
  const l = normalizeLook({ top: 'raumanzug', topColor: 'rot', hairColor: '#ABCDEF', skin: 99, face: 2, height: 3, glasses: 'rund', logo: 'ja' });
  assert.equal(l.top, DEFAULT_AVATAR.top);
  assert.equal(l.topColor, DEFAULT_AVATAR.topColor);
  assert.equal(l.hairColor, '#abcdef');
  assert.equal(l.skin, DEFAULT_AVATAR.skin);
  assert.equal(l.face, 2);
  assert.equal(l.height, 1.06);
  assert.equal(l.glasses, 'rund');
  assert.equal(l.logo, DEFAULT_AVATAR.logo);
});

test('Business-Kleidung wird über die Unternehmensstufe freigeschaltet', () => {
  assert.equal(unlockLevel('top', 'anzug'), 5);
  assert.equal(unlockLevel('top', 'hoodie'), 1);
  const suit = { ...DEFAULT_AVATAR, top: 'anzug' as const };
  assert.match(lockedReason(suit, 1) ?? '', /stufe 5/i);
  assert.equal(lockedReason(suit, 5), null);
  assert.match(lockedReason({ ...DEFAULT_AVATAR, top: 'uniform' }, 12) ?? '', /Polizei/);
});

// ---------------------------------------------------------------- Spielstand

test('Spielstand: Avatar wird gespeichert, geladen und bei alten Ständen ergänzt', () => {
  st().newGame();
  assert.deepEqual(st().avatar, DEFAULT_AVATAR);
  const custom = { ...DEFAULT_AVATAR, figure: 'w' as const, hair: 'pferdeschwanz' as const, beard: 'keiner' as const, top: 'polo' as const, topColor: '#3f7a4a', glasses: 'eckig' as const, audio: 'headset' as const };
  assert.equal(st().setAvatar(custom), null);
  const snap = st().snapshot();
  assert.deepEqual(snap.avatar, custom);
  // Laden stellt das Aussehen wieder her
  st().newGame();
  st().hydrate(structuredClone(snap));
  assert.deepEqual(st().avatar, custom);
  // älterer Spielstand ohne Avatar → Standard
  const old = structuredClone(snap) as Partial<PersistedState>;
  delete old.avatar;
  st().hydrate(old as PersistedState);
  assert.deepEqual(st().avatar, DEFAULT_AVATAR);
  // beschädigter Avatar → gültige Felder bleiben, der Rest wird ergänzt
  st().hydrate({ ...structuredClone(snap), avatar: { top: 'polo', hair: 'unbekannt' } as never });
  assert.equal(st().avatar.top, 'polo');
  assert.equal(st().avatar.hair, DEFAULT_AVATAR.hair);
});

test('Spielstand: gesperrte Kleidung wird nicht übernommen', () => {
  st().newGame();
  const err = st().setAvatar({ ...DEFAULT_AVATAR, top: 'anzug' });
  assert.match(err ?? '', /Anzug/);
  assert.equal(st().avatar.top, 'hoodie');
  gameStore.setState((s) => ({ company: { ...s.company, level: 5 } }));
  assert.equal(st().setAvatar({ ...DEFAULT_AVATAR, top: 'anzug', extra: 'aktentasche' }), null);
  assert.equal(st().avatar.top, 'anzug');
  st().newGame();
});

// ---------------------------------------------------------------- Rollen

test('Rollen: reproduzierbar, gültig und passend zum Konzept', () => {
  for (const role of Object.keys(ROLE_LABEL) as NpcRole[]) {
    const a = npcLook(role, 1234);
    assert.deepEqual(npcLook(role, 1234), a, `${role} reproduzierbar`);
    assert.deepEqual(normalizeLook(a), a, `${role} gültig`);
  }
  const it = npcLook('it', 7);
  assert.equal(it.top, 'polo');
  const support = npcLook('support', 7);
  assert.equal(support.audio, 'headset');
  assert.equal(support.logo, true);
  const tech = npcLook('techniker', 7);
  assert.equal(tech.top, 'arbeitsjacke');
  assert.equal(tech.extra, 'werkzeugtasche');
  assert.equal(npcLook('polizist', 3).top, 'uniform');
  assert.equal(npcLook('polizist', 3).headwear, 'polizei');
  assert.equal(npcLook('bauarbeiter', 3).headwear, 'helm');
  assert.equal(npcLook('rentnerin', 3).age, 'alt');
  assert.equal(npcLook('obdachloser', 3).beard, 'vollbart');
  const ceo = npcLook('ceo', 3);
  assert.deepEqual([ceo.top, ceo.bottom, ceo.shoes], ['hoodie', 'jeans', 'sneaker']);
  // IT-Mitarbeiter tragen meist Brillen, Varianten unterscheiden sich
  const looks = Array.from({ length: 40 }, (_, i) => npcLook('it', i));
  assert.ok(looks.filter((l) => l.glasses !== 'keine').length >= 20);
  assert.ok(new Set(looks.map((l) => `${l.hair}|${l.skin}|${l.body}`)).size >= 15);
});

test('Mitarbeiter und Besucher erhalten passende Rollen', () => {
  assert.equal(employeeRole('support'), 'support');
  assert.equal(employeeRole('hardware'), 'techniker');
  assert.equal(employeeRole('sysadmin'), 'it');
  assert.equal(employeeRole('azubi'), 'azubi');
  assert.equal(figureForName('Dr. Elif Yilmaz'), 'w');
  assert.equal(figureForName('Tobias Lindner'), 'm');
  const e = employeeLook({ id: 'emp-1', name: 'Lena Becker', roleId: 'sysadmin', shirt: '#2f8f6a' });
  assert.equal(e.figure, 'w');
  assert.equal(e.topColor, '#2f8f6a');
  assert.equal(e.beard, 'keiner');
  assert.equal(visitorRole({ id: 'v1', concern: 'beratung', special: 'grossauftrag' }, 'Petra Wagner'), 'vip');
  assert.equal(visitorRole({ id: 'v1', concern: 'beratung', special: 'eilfall' }, 'Petra Wagner'), 'wuetend');
  for (let i = 0; i < 20; i++) {
    const r = visitorRole({ id: `v${i}`, concern: 'reparatur' }, 'Maria Schmitz');
    assert.ok(['kundin', 'rentnerin'].includes(r), r);
  }
  assert.equal(moraleExpression(90), 'gluecklich');
  assert.equal(moraleExpression(10), 'wuetend');
});

// ---------------------------------------------------------------- Posen

test('Posen: Stehen und Sitzen – Füße auf dem Boden', () => {
  const stand = basePose('stehen', { t: 0 });
  assert.ok(Math.abs(footHeight(stand, 'L')) < 0.02);
  for (const seat of [SEAT.office, SEAT.sofa, SEAT.bench]) {
    const sit = basePose('sitzen', { t: 0, seat });
    near(DIMS.hip + sit.lift, seat);
    near(footHeight(sit, 'L'), 0, 1e-9);
    near(footHeight(sit, 'R'), 0, 1e-9);
  }
  // tiefe Sitzfläche: Oberschenkel zeigt leicht nach oben
  assert.ok(sitLegAngles(0.4).hip > Math.PI / 2);
});

test('Posen: Gehen und Rennen schwingen Beine und Arme gegengleich', () => {
  for (const motion of ['gehen', 'rennen'] as const) {
    const p = basePose(motion, { t: 0, stride: 1.1 });
    near(p.joints.hipL[0], -p.joints.hipR[0]);
    assert.ok(p.joints.hipL[0] > 0.3);
    assert.ok(p.joints.shoulderL[0] < 0 && p.joints.shoulderR[0] > 0, 'Arm gegen Bein');
    assert.ok(p.joints.kneeL[0] <= 0 && p.joints.kneeR[0] <= 0, 'Knie beugen nur nach hinten');
  }
  const walk = basePose('gehen', { t: 0, stride: 1.1 });
  const run = basePose('rennen', { t: 0, stride: 1.1 });
  assert.ok(run.joints.hipL[0] > walk.joints.hipL[0]);
  assert.ok(run.joints.spine[0] < walk.joints.spine[0], 'beim Rennen nach vorn gelehnt');
});

test('Posen: Aktionen (Tippen, Tragen, Abstellen, Telefonieren, Jubeln)', () => {
  // Tippen im Bürostuhl: Hände über der Tischplatte (0,75 m) und vor dem Körper
  const type = computePose('sitzen', 'tippen', { t: 0, seat: SEAT.office });
  const shoulderY = SEAT.office + DIMS.spineBase + DIMS.spineToShoulder;
  const w = wristOffset(type, 'R');
  assert.ok(shoulderY + w.y > 0.76, `Hand über dem Tisch (${shoulderY + w.y})`);
  assert.ok(w.z < -0.3, 'Hände vorn an der Tastatur');
  // Tragen: Arme nach vorn, beim Gehen bleiben die Beine in Bewegung
  const carry = computePose('gehen', 'tragen', { t: 0, stride: 1 });
  assert.ok(carry.joints.shoulderL[0] > 0.5 && carry.joints.shoulderR[0] > 0.5);
  assert.notEqual(carry.joints.hipL[0], 0);
  // Abstellen: in der Mitte tiefer und vorgebeugt, am Ende wieder aufrecht
  const down = computePose('stehen', 'abstellen', { t: 0, progress: 0.5 });
  const end = computePose('stehen', 'abstellen', { t: 0, progress: 1 });
  assert.ok(down.lift < end.lift - 0.05);
  assert.ok(down.joints.spine[0] < end.joints.spine[0] - 0.3);
  // Telefonieren: rechte Hand am Ohr (Ellbogen stark gebeugt)
  assert.ok(computePose('stehen', 'telefonieren', { t: 0 }).joints.elbowR[0] > 2);
  // Jubeln: Arme über dem Kopf
  assert.ok(computePose('stehen', 'jubeln', { t: 0 }).joints.shoulderL[0] > 2.4);
});

test('Posen: Überblenden', () => {
  const a = basePose('stehen', { t: 0 });
  const b = basePose('sitzen', { t: 0, seat: SEAT.office });
  const m = blendPose(a, b, 0.5);
  near(m.lift, (a.lift + b.lift) / 2);
  near(m.joints.hipL[0], (a.joints.hipL[0] + b.joints.hipL[0]) / 2);
  assert.deepEqual(blendPose(a, b, 1).joints.kneeL, b.joints.kneeL);
  assert.deepEqual(blendPose(a, b, -3).joints.kneeL, a.joints.kneeL);
});

// ---------------------------------------------------------------- Verhalten

test('Mitarbeiter: Tätigkeiten passen zu Rolle und Stimmung', () => {
  const count = (role: string, morale: number, action: string) => {
    let n = 0;
    for (let t = 0; t < 3000; t += 9) if (employeeActivity(1.7, t, { role, morale }).action === action) n++;
    return n;
  };
  assert.ok(count('support', 60, 'telefonieren') > count('sysadmin', 60, 'telefonieren'), 'Support telefoniert häufiger');
  assert.ok(count('sysadmin', 20, 'muede') > count('sysadmin', 80, 'muede'), 'schlechte Laune → müde');
  assert.ok(count('sysadmin', 60, 'tippen') > 150, 'überwiegend am Computer');
  assert.deepEqual(employeeActivity(1.7, 42, { role: 'it', morale: 50 }), employeeActivity(1.7, 42, { role: 'it', morale: 50 }));
  const cheer = employeeActivity(1.7, 42, { role: 'it', morale: 50, cheer: true });
  assert.deepEqual([cheer.action, cheer.expression], ['jubeln', 'gluecklich']);
  for (let t = 0; t < 3000; t += 9) assert.notEqual(employeeActivity(1.7, t, { role: 'support', morale: 90 }).action, 'wuetend', 'zufrieden → nie wütend');
});

test('Besucher: Miene folgt Status und Geduld', () => {
  assert.equal(visitorExpression({ status: 'empfang', leaveAt: 100 }, 50), 'neutral');
  assert.equal(visitorExpression({ status: 'empfang', leaveAt: 100 }, 95), 'wuetend');
  assert.equal(visitorExpression({ status: 'angenommen' }, 0), 'gluecklich');
  assert.equal(visitorExpression({ status: 'abgewiesen' }, 0), 'wuetend');
  assert.equal(visitorExpression({ status: 'empfang', special: 'grossauftrag', leaveAt: 100 }, 0), 'gluecklich');
  assert.equal(visitorExpression({ status: 'wartebereich', leaveAt: 100 }, 80), 'muede');
});

test('Passanten: Anzahl richtet sich nach der Sichtweite', () => {
  const n = (viewDistance: typeof DEFAULT_SETTINGS.viewDistance) => graphicsProfile({ ...DEFAULT_SETTINGS, viewDistance }).npc.pedestrians;
  assert.ok(n('kurz') < n('mittel') && n('mittel') < n('weit') && n('weit') < n('maximal'));
  assert.ok(n('kurz') >= 2);
});

test('C2: neue Kleidung und Accessoires – gültig, gespeichert und bei NPCs vertreten', () => {
  const l = normalizeLook({ ...DEFAULT_AVATAR, top: 'weste', bottom: 'shorts', headwear: 'bommelmuetze', extra: 'kamera', neck: 'schal', neckColor: '#3F7A4A' });
  assert.deepEqual([l.top, l.bottom, l.headwear, l.extra, l.neck, l.neckColor], ['weste', 'shorts', 'bommelmuetze', 'kamera', 'schal', '#3f7a4a']);
  // ältere Aussehen ohne Halsfeld → nichts am Hals
  const old = { ...DEFAULT_AVATAR } as Partial<typeof DEFAULT_AVATAR>;
  delete old.neck;
  delete old.neckColor;
  assert.equal(normalizeLook(old).neck, 'keins');
  assert.equal(normalizeLook({ ...DEFAULT_AVATAR, neck: 'krawatte' }).neck, 'keins');
  // Passanten, Jogger, Touristen, Rentner: neue Teile tauchen in der Menge auf
  const seen = new Set<string>();
  for (const role of ['passant', 'passantin', 'jogger', 'tourist', 'rentner', 'student', 'einkauf'] as NpcRole[])
    for (let i = 0; i < 60; i++) {
      const n = npcLook(role, i);
      for (const v of [n.top, n.bottom, n.headwear, n.extra, n.neck]) seen.add(v);
    }
  for (const v of ['weste', 'kleid', 'shorts', 'bommelmuetze', 'schiebermuetze', 'stirnband', 'kamera', 'schal']) assert.ok(seen.has(v), `${v} kommt vor`);
});

test('C3: Kopfformen – gültig, gespeichert, im Editor und bei NPCs gemischt', () => {
  assert.equal(DEFAULT_AVATAR.headShape, 'oval');
  assert.equal(normalizeLook({ ...DEFAULT_AVATAR, headShape: 'herz' }).headShape, 'herz');
  assert.equal(normalizeLook({ ...DEFAULT_AVATAR, headShape: 'dreieck' }).headShape, 'oval');
  // ältere Aussehen ohne Kopfform → oval
  const old = { ...DEFAULT_AVATAR } as Partial<typeof DEFAULT_AVATAR>;
  delete old.headShape;
  assert.equal(normalizeLook(old).headShape, 'oval');
  for (const s of HEAD_SHAPES) assert.ok(LABELS.headShape[s], `${s} hat eine Beschriftung`);
  // NPCs: alle Formen kommen vor, reproduzierbar aus dem Seed
  const seen = new Set<string>();
  for (const role of ['passant', 'passantin', 'it', 'kunde', 'rentnerin'] as NpcRole[])
    for (let i = 0; i < 40; i++) {
      const n = npcLook(role, i);
      assert.equal(n.headShape, npcLook(role, i).headShape);
      seen.add(n.headShape);
    }
  for (const s of HEAD_SHAPES) assert.ok(seen.has(s), `${s} kommt vor`);
});

test('Frisuren: alle beschriftet, bei NPCs vertreten und passend zu Alter und Rolle', () => {
  assert.equal(new Set(HAIR_STYLES).size, 22);
  for (const h of HAIR_STYLES) {
    assert.ok(LABELS.hair[h], `${h} hat eine Beschriftung`);
    assert.equal(normalizeLook({ ...DEFAULT_AVATAR, hair: h }).hair, h);
  }
  const seen = new Set<string>();
  for (const role of Object.keys(ROLE_LABEL) as NpcRole[])
    for (let i = 0; i < 80; i++) {
      const l = npcLook(role, i * 31 + 5);
      seen.add(l.hair);
      if (l.hair === 'irokese' || l.hair === 'zoepfe' || l.hair === 'doppeldutt') assert.ok(l.age === 'jung' || role === 'jogger', `${role}: ${l.hair}`);
      if (role === 'vip') assert.ok(['dutt', 'scheitel'].includes(l.hair));
      if (role === 'obdachloser') assert.equal(l.hair, 'kurz');
    }
  for (const h of HAIR_STYLES) assert.ok(seen.has(h), `${h} kommt vor`);
});

test('Brillen: alle beschriftet, bei NPCs vertreten und passend zur Rolle', () => {
  assert.equal(new Set(GLASSES).size, 15);
  for (const g of GLASSES) {
    assert.ok(LABELS.glasses[g], `${g} hat eine Beschriftung`);
    assert.equal(normalizeLook({ ...DEFAULT_AVATAR, glasses: g }).glasses, g);
  }
  const seen = new Set<string>();
  let none = 0;
  let all = 0;
  for (const role of Object.keys(ROLE_LABEL) as NpcRole[])
    for (let i = 0; i < 80; i++) {
      const l = npcLook(role, i * 31 + 5);
      seen.add(l.glasses);
      all++;
      if (l.glasses === 'keine') none++;
      if (role === 'vip') assert.equal(l.glasses, 'sonne');
      if (l.glasses === 'schutzbrille') assert.ok(role === 'bauarbeiter' || role === 'handwerker', role);
      if (l.glasses === 'lesebrille') assert.equal(l.age, 'alt', role);
      // Im Büro sind die Augen immer zu sehen
      if (['it', 'support', 'techniker', 'azubi', 'angestellte', 'rentnerin'].includes(role)) assert.ok(!SUNGLASSES.includes(l.glasses), `${role}: ${l.glasses}`);
    }
  for (const g of GLASSES) assert.ok(seen.has(g), `${g} kommt vor`);
  assert.ok(none / all > 0.5, `ohne Brille: ${none} von ${all}`);
});

test('Bärte: alle beschriftet, bei NPCs vertreten und passend zu Statur und Rolle', () => {
  assert.equal(new Set(BEARDS).size, 15);
  for (const b of BEARDS) {
    assert.ok(LABELS.beard[b], `${b} hat eine Beschriftung`);
    assert.equal(normalizeLook({ ...DEFAULT_AVATAR, beard: b }).beard, b);
  }
  const seen = new Set<string>();
  let shaved = 0;
  let men = 0;
  for (const role of Object.keys(ROLE_LABEL) as NpcRole[])
    for (let i = 0; i < 80; i++) {
      const l = npcLook(role, i * 31 + 5);
      seen.add(l.beard);
      if (l.figure === 'w' || role === 'jugendlicher') assert.equal(l.beard, 'keiner', role);
      if (role === 'obdachloser') assert.equal(l.beard, 'vollbart');
      if (l.figure === 'm') {
        men++;
        if (l.beard === 'keiner') shaved++;
      }
    }
  for (const b of BEARDS) assert.ok(seen.has(b), `${b} kommt vor`);
  assert.ok(shaved / men > 0.2, `glatt rasiert: ${shaved} von ${men}`);
});
