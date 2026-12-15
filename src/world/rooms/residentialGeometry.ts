import { GeoBatch, rgb, type Rgb } from '../geoBatch';
import { seeded } from '../textures';
import { bushGeometry, hedgeInto } from '../vegetation';
import { RES_BENCHES, RES_FENCES, RES_GREENS, RES_HOUSES, RES_PATHS, RES_PLAYGROUNDS, RES_WINDOWS, boxToRect, toLocal, toWorld, type Box2, type ResHouse } from '@/data/residential';
import type { Matrix4, BufferGeometry } from 'three';

/**
 * Geometrie der Wohnsiedlung „Rosenhang“ (Außenansicht) – rein, ohne Materialien und ohne Szene (G9): Häuser mit
 * Wänden und Fensteröffnungen, Dächer, Türen, Vordächer, Garagen, Gartenhäuser, Terrassen, Zufahrten, Mülltonnen,
 * Briefkästen, Büsche, Wege, Spielplätze, Bänke, Zäune, Hecken, Mauern. Je Material („ResKey“) und 100-m-Kachel
 * gesammelt. Das Hauptspiel (residential.ts) setzt die Materialien; core/exportResidential.ts schreibt dieselbe
 * Geometrie für Godot.
 */
export type ResKey = 'plaster' | 'roof' | 'trim' | 'wood' | 'stone' | 'paving' | 'metal' | 'dark' | 'foliage' | 'picket' | 'sand' | 'lamp';

const WALLS: Rgb[] = ['#efe6d6', '#e8dcc8', '#f3f1ea', '#dfe3e4', '#ead7c3', '#d9e0d0', '#f1e2d9', '#e4e0d8'].map((c) => rgb(c));
const ROOFS: Rgb[] = ['#7d3b2c', '#4a4c52', '#5e3a2e', '#3b3f45'].map((c) => rgb(c));
const DOORS: Rgb[] = ['#6b4429', '#2f4a63', '#7a2a2a', '#3e5a3a', '#e9e6df', '#2b2b2e'].map((c) => rgb(c));
const BINS: Rgb[] = ['#3c4148', '#2d5aa0', '#6b4a2a', '#c9a227'].map((c) => rgb(c));
const WHITE: Rgb = [1, 1, 1];


type K = ResKey;

/** Pflanzen statt Blattgeometrie melden (Godot baut Büsche und Hecken mit seiner eigenen Vegetation) */
export interface ResPlantSink {
  bush(x: number, z: number, variant: number, flowers: boolean): void;
  hedge(minX: number, maxX: number, minZ: number, maxZ: number, h: number): void;
}

export function residentialBatch(plants?: ResPlantSink): GeoBatch<K> {
  const b = new GeoBatch<K>(100);

  // ---------------------------------------------------------------- Hilfen (lokal → Welt)
  const box = (k: K, h: ResHouse, q: Box2, y0: number, y1: number, color: Rgb = WHITE, tile = 2) => {
    const r = boxToRect(h.frame, q);
    b.box(k, r.minX, y0, r.minZ, r.maxX, y1, r.maxZ, { color, tile });
  };
  const flatAt = (k: K, r: { minX: number; maxX: number; minZ: number; maxZ: number }, y: number, color: Rgb = WHITE, tile = 2) => b.box(k, r.minX, 0, r.minZ, r.maxX, y, r.maxZ, { color, tile, bottom: false });
  /** Viereck (CCW von der Normalenseite) mit automatischer Normale */
  const quad = (k: K, v: Rgb[], color: Rgb, uvScale = 2) => {
    const e1 = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]];
    const e2 = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
    const n: Rgb = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const len01 = Math.hypot(e1[0], e1[1], e1[2]) / uvScale;
    const len03 = Math.hypot(v[3][0] - v[0][0], v[3][1] - v[0][1], v[3][2] - v[0][2]) / uvScale;
    b.quad(k, v, [[0, 0], [len01, 0], [len01, len03], [0, len03]], [n[0] / l, n[1] / l, n[2] / l], color);
  };
  /** lokaler Punkt (u, y, v) → Welt */
  const P = (h: ResHouse, u: number, y: number, v: number): Rgb => {
    const p = toWorld(h.frame, u, v);
    return [p.x, y, p.z];
  };
  // Händigkeit des lokalen Systems (u, y, v): bei allen Seiten gleich (A = I um 90° gedreht) → CCW-Reihenfolge fest

  // ---------------------------------------------------------------- Satteldach (First entlang u)
  function gableRoof(h: ResHouse, q: Box2, eaves: number, ridge: number, color: Rgb, ends: { l: boolean; r: boolean }) {
    const o = 0.45;
    const vm = (q.v0 + q.v1) / 2;
    const half = (q.v1 - q.v0) / 2;
    const slope = ridge / half;
    const yLow = eaves - o * slope;
    const top = eaves + ridge;
    const u0 = q.u0 - (ends.l ? o : 0);
    const u1 = q.u1 + (ends.r ? o : 0);
    // Dachflächen oben (vorn: zur Straße, hinten) und Untersichten
    const front = [P(h, u0, yLow, q.v0 - o), P(h, u1, yLow, q.v0 - o), P(h, u1, top, vm), P(h, u0, top, vm)];
    const back = [P(h, u1, yLow, q.v1 + o), P(h, u0, yLow, q.v1 + o), P(h, u0, top, vm), P(h, u1, top, vm)];
    const lift = (pts: Rgb[], d: number): Rgb[] => pts.map((p) => [p[0], p[1] + d, p[2]]);
    for (const face of [front, back]) {
      const f1 = orient(face, true);
      quad('roof', lift(f1, 0.12), color, 1.6);
      quad('trim', orient(face, false), rgb('#d9d4ca'), 2);
    }
    // Stirnbretter an der Traufe
    for (const v of [q.v0 - o, q.v1 + o]) {
      const a = P(h, u0, yLow - 0.02, v);
      const c = P(h, u1, yLow + 0.14, v);
      b.box('trim', Math.min(a[0], c[0]) - 0.03, yLow - 0.05, Math.min(a[2], c[2]) - 0.03, Math.max(a[0], c[0]) + 0.03, yLow + 0.14, Math.max(a[2], c[2]) + 0.03, { color: rgb('#efece6') });
    }
    // Giebeldreiecke
    if (ends.l) gableEnd(h, q.u0, q, eaves, top, -1);
    if (ends.r) gableEnd(h, q.u1, q, eaves, top, 1);
  }
  /** Viereck so ordnen, dass die Normale nach oben (true) bzw. unten zeigt */
  function orient(v: Rgb[], up: boolean): Rgb[] {
    const e1 = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]];
    const e2 = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
    const ny = e1[2] * e2[0] - e1[0] * e2[2];
    return ny > 0 === up ? v : [v[0], v[3], v[2], v[1]];
  }
  function gableEnd(h: ResHouse, u: number, q: Box2, eaves: number, top: number, dir: 1 | -1) {
    const vm = (q.v0 + q.v1) / 2;
    const a = P(h, u, eaves, q.v0);
    const c = P(h, u, eaves, q.v1);
    const t = P(h, u, top, vm);
    const tri: Rgb[] = [a, c, t, t];
    // Normale muss nach außen (dir · A) zeigen
    const e1 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const e2 = [t[0] - a[0], t[1] - a[1], t[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], 0, e1[0] * e2[1] - e1[1] * e2[0]];
    const out = [h.frame.ax * dir, h.frame.az * dir];
    const ok = n[0] * out[0] + n[2] * out[1] > 0;
    quad('plaster', ok ? tri : [a, t, c, c], WALLS[h.wall], 2);
  }

  // ---------------------------------------------------------------- Fenster und Türen
  const windowFrame = (w: (typeof RES_WINDOWS)[number]) => {
    const t = 0.07;
    const d = 0.08;
    const ax = -w.nz;
    const az = w.nx;
    const hw = w.w / 2 + t;
    const hh = w.h / 2 + t;
    /** Leiste auf der Fassade: entlang [du0, du1], von der Wand (0) bis `depth` nach außen */
    const bar = (du0: number, du1: number, y0: number, y1: number, k: K = 'trim', color: Rgb = rgb('#f4f2ee'), depth = d) => {
      const p0x = w.x + ax * du0 - w.nx * 0.02;
      const p0z = w.z + az * du0 - w.nz * 0.02;
      const p1x = w.x + ax * du1 + w.nx * depth;
      const p1z = w.z + az * du1 + w.nz * depth;
      b.box(k, Math.min(p0x, p1x), y0, Math.min(p0z, p1z), Math.max(p0x, p1x), y1, Math.max(p0z, p1z), { color });
    };
    bar(-hw, -hw + t, w.y - hh, w.y + hh);
    bar(hw - t, hw, w.y - hh, w.y + hh);
    bar(-hw, hw, w.y + hh - t, w.y + hh);
    bar(-hw, hw, w.y - hh, w.y - hh + t);
    // Kreuzsprosse bei breiten Fenstern
    if (w.w > 1.1) bar(-0.03, 0.03, w.y - hh, w.y + hh, 'trim', rgb('#f4f2ee'), 0.05);
    // Fensterbank
    bar(-hw - 0.05, hw + 0.05, w.y - hh - 0.06, w.y - hh + 0.01, 'stone', rgb('#c9c4b9'), 0.16);
  };

  function door(h: ResHouse, kind: 'front' | 'back') {
    const v = kind === 'front' ? h.body.v0 : h.body.v1;
    const u = kind === 'front' ? h.doorU : h.backDoorU;
    const s = kind === 'front' ? -1 : 1; // nach außen: −v vorn, +v hinten
    const wide = kind === 'back' ? (h.type === 'mfh' ? 1.2 : 1.6) : h.type === 'mfh' ? 1.5 : 1.05;
    const top = h.plinth + 2.25;
    // Rahmen + Blatt (leicht zurückgesetzt) + Stufe
    box('trim', h, { u0: u - wide / 2 - 0.1, u1: u + wide / 2 + 0.1, v0: v + s * 0.06 - 0.04, v1: v + s * 0.06 + 0.04 }, h.plinth, top + 0.1, rgb('#f2f0ea'));
    box(kind === 'back' || h.type === 'mfh' ? 'dark' : 'wood', h, { u0: u - wide / 2, u1: u + wide / 2, v0: v + s * 0.08 - 0.03, v1: v + s * 0.08 + 0.03 }, h.plinth, top, kind === 'front' && h.type !== 'mfh' ? DOORS[h.doorColor] : WHITE);
    box('stone', h, { u0: u - wide / 2 - 0.3, u1: u + wide / 2 + 0.3, v0: kind === 'front' ? v - 1.1 : v, v1: kind === 'front' ? v : v + 1.1 }, 0, h.plinth, rgb('#bdb7ab'));
    if (kind === 'front') {
      // Vordach mit Leuchte
      box('trim', h, { u0: u - wide / 2 - 0.5, u1: u + wide / 2 + 0.5, v0: v - 1.0, v1: v }, top + 0.25, top + 0.38, rgb('#5a6068'));
      box('lamp', h, { u0: u + wide / 2 + 0.25, u1: u + wide / 2 + 0.45, v0: v - 0.18, v1: v - 0.02 }, top - 0.35, top - 0.1, WHITE);
      // Klingeltableau neben der Tür
      box('metal', h, { u0: u - wide / 2 - 0.42, u1: u - wide / 2 - 0.2, v0: v - 0.04, v1: v }, h.plinth + 1.2, h.plinth + 1.2 + (h.type === 'mfh' ? 0.5 : 0.2), rgb('#b9bec4'));
    } else if (h.type !== 'mfh') {
      // Terrassentür: zweite Glasfläche
      box('dark', h, { u0: u - wide / 2 - 0.05, u1: u - 0.02, v0: v + 0.06, v1: v + 0.1 }, h.plinth + 0.05, top - 0.05, WHITE);
    }
  }

  // ---------------------------------------------------------------- Außenwände mit Fensteröffnungen (W4)
  /**
   * Vier 30 cm dicke Wände je Haus. Fensteröffnungen werden ausgespart (Spalten zwischen den Fensterkanten, darin
   * Brüstung und Sturz) – die Seitenflächen der Wandstücke bilden die Laibungen. Ohne geladenen Innenraum deckt die
   * undurchsichtige Scheibe die Öffnung ab, mit Innenraum sieht man hinein.
   */
  function shellWalls(h: ResHouse, wall: Rgb) {
    const T = 0.3;
    const B = h.body;
    const y0 = h.plinth + 0.05;
    const y1 = h.eaves;
    type Hole = { a0: number; a1: number; b0: number; b1: number };
    const holes: Record<'v0' | 'v1' | 'u0' | 'u1', Hole[]> = { v0: [], v1: [], u0: [], u1: [] };
    for (const w of h.windows) {
      const c = toLocal(h.frame, w.x, w.z);
      const n = toLocal(h.frame, h.frame.cx + w.nx, h.frame.cz + w.nz);
      const side = n.v < -0.5 ? 'v0' : n.v > 0.5 ? 'v1' : n.u < -0.5 ? 'u0' : 'u1';
      const along = side === 'v0' || side === 'v1' ? c.u : c.v;
      holes[side].push({ a0: along - w.w / 2, a1: along + w.w / 2, b0: w.y - w.h / 2, b1: w.y + w.h / 2 });
    }
    const facade = (side: 'v0' | 'v1' | 'u0' | 'u1', a0: number, a1: number) => {
      const hs = holes[side];
      const cuts = [a0, a1, ...hs.flatMap((x) => [x.a0, x.a1])].filter((x) => x >= a0 && x <= a1).sort((p, q) => p - q);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const c0 = cuts[k];
        const c1 = cuts[k + 1];
        if (c1 - c0 < 0.005) continue;
        const mid = (c0 + c1) / 2;
        const spans = hs.filter((x) => x.a0 <= mid && x.a1 >= mid).sort((p, q) => p.b0 - q.b0);
        let y = y0;
        const piece = (ya: number, yb: number) => {
          if (yb - ya < 0.005) return;
          const q: Box2 =
            side === 'v0' ? { u0: c0, u1: c1, v0: B.v0, v1: B.v0 + T }
            : side === 'v1' ? { u0: c0, u1: c1, v0: B.v1 - T, v1: B.v1 }
            : side === 'u0' ? { u0: B.u0, u1: B.u0 + T, v0: c0, v1: c1 }
            : { u0: B.u1 - T, u1: B.u1, v0: c0, v1: c1 };
          box('plaster', h, q, ya, yb, wall, 3);
        };
        for (const s of spans) {
          piece(y, s.b0);
          y = Math.max(y, s.b1);
        }
        piece(y, y1);
      }
    };
    facade('v0', B.u0, B.u1);
    facade('v1', B.u0, B.u1);
    facade('u0', B.v0 + T, B.v1 - T);
    facade('u1', B.v0 + T, B.v1 - T);
    // Decke unter dem Dach (verdeckt den Dachraum von innen)
    box('trim', h, { u0: B.u0 + T, u1: B.u1 - T, v0: B.v0 + T, v1: B.v1 - T }, y1 - 0.12, y1, rgb('#e9e6df'));
  }

  // ---------------------------------------------------------------- Häuser
  for (const h of RES_HOUSES) {
    const wall = WALLS[h.wall];
    const roof = ROOFS[h.roofColor];
    // Sockel und Wände
    box('stone', h, { u0: h.body.u0 - 0.04, u1: h.body.u1 + 0.04, v0: h.body.v0 - 0.04, v1: h.body.v1 + 0.04 }, 0, h.plinth + 0.05, rgb('#9d9a93'));
    shellWalls(h, wall);
    if (h.roof === 'gable') {
      gableRoof(h, h.body, h.eaves, h.ridge, roof, { l: h.type !== 'reihenhaus' || !!h.endL, r: h.type !== 'reihenhaus' || !!h.endR });
      // Schornstein bei Einfamilienhäusern
      if (h.type === 'efh') {
        const cu = h.body.u0 + (h.body.u1 - h.body.u0) * 0.28;
        const cv = (h.body.v0 + h.body.v1) / 2 + 1;
        box('plaster', h, { u0: cu - 0.35, u1: cu + 0.35, v0: cv - 0.35, v1: cv + 0.35 }, h.eaves + h.ridge * 0.5, h.eaves + h.ridge + 0.7, rgb('#8b5a48'));
      }
      // Reihenhaus: Trennwand-Grat auf dem Dach
      if (h.type === 'reihenhaus' && !h.endR) {
        box('stone', h, { u0: h.body.u1 - 0.08, u1: h.body.u1 + 0.08, v0: h.body.v0 - 0.3, v1: h.body.v1 + 0.3 }, h.eaves - 0.1, h.eaves + 0.25, rgb('#8a857c'));
      }
    } else {
      // Flachdach mit Attika, Balkone hinten
      box('stone', h, h.body, h.eaves, h.eaves + 0.08, rgb('#6f6c66'));
      for (const e of [
        { u0: h.body.u0, u1: h.body.u1, v0: h.body.v0, v1: h.body.v0 + 0.25 },
        { u0: h.body.u0, u1: h.body.u1, v0: h.body.v1 - 0.25, v1: h.body.v1 },
        { u0: h.body.u0, u1: h.body.u0 + 0.25, v0: h.body.v0, v1: h.body.v1 },
        { u0: h.body.u1 - 0.25, u1: h.body.u1, v0: h.body.v0, v1: h.body.v1 },
      ])
        box('trim', h, e, h.eaves, h.eaves + 0.6, rgb('#d7d3cb'));
      for (let fi = 1; fi < h.floors; fi++) {
        const y = h.plinth + fi * h.floorH;
        for (const s of [-1, 1]) {
          const u = h.doorU + s * 2.6;
          box('stone', h, { u0: u - 1.7, u1: u + 1.7, v0: h.body.v1, v1: h.body.v1 + 1.4 }, y - 0.18, y, rgb('#c2beb6'));
          box('metal', h, { u0: u - 1.7, u1: u + 1.7, v0: h.body.v1 + 1.36, v1: h.body.v1 + 1.4 }, y, y + 1.0, rgb('#6c737b'));
          box('metal', h, { u0: u - 1.7, u1: u - 1.66, v0: h.body.v1, v1: h.body.v1 + 1.4 }, y, y + 1.0, rgb('#6c737b'));
          box('metal', h, { u0: u + 1.66, u1: u + 1.7, v0: h.body.v1, v1: h.body.v1 + 1.4 }, y, y + 1.0, rgb('#6c737b'));
        }
      }
      // Stellplatz-Fläche
    }
    door(h, 'front');
    door(h, 'back');
    // Zufahrt, Garage, Stellplätze, Terrasse, Gartenhaus
    if (h.drive) flatAt('paving', boxToRect(h.frame, h.drive), 0.04, rgb('#c9c4ba'), 2);
    if (h.parking) {
      flatAt('paving', boxToRect(h.frame, h.parking), 0.035, rgb('#8f8f8c'), 2);
    }
    if (h.garage) {
      const g = h.garage;
      box('plaster', h, g, 0, 2.6, wall, 3);
      box('stone', h, { u0: g.u0 - 0.1, u1: g.u1 + 0.1, v0: g.v0 - 0.1, v1: g.v1 + 0.1 }, 2.6, 2.75, rgb('#7b7872'));
      box('metal', h, { u0: g.u0 + 0.2, u1: g.u1 - 0.2, v0: g.v0 - 0.03, v1: g.v0 }, 0.02, 2.2, rgb('#d4d6d8'));
      for (let y = 0.3; y < 2.2; y += 0.4) box('metal', h, { u0: g.u0 + 0.2, u1: g.u1 - 0.2, v0: g.v0 - 0.05, v1: g.v0 - 0.03 }, y, y + 0.03, rgb('#a9adb2'));
    }
    flatAt('stone', boxToRect(h.frame, h.terrace), 0.06, rgb('#cfc9bd'), 1);
    if (h.shed) {
      const s = h.shed;
      box('wood', h, s, 0, 2.1, rgb('#8a6a48'), 1);
      box('roof', h, { u0: s.u0 - 0.2, u1: s.u1 + 0.2, v0: s.v0 - 0.2, v1: s.v1 + 0.2 }, 2.1, 2.22, rgb('#3e4046'), 1);
      box('dark', h, { u0: (s.u0 + s.u1) / 2 - 0.4, u1: (s.u0 + s.u1) / 2 + 0.4, v0: s.v0 - 0.03, v1: s.v0 }, 0, 1.85, rgb('#5a4530'));
    }
    // Mülltonnen und Briefkasten
    for (const t of h.bins) {
      const p = toWorld(h.frame, t.u, t.v);
      const big = h.type === 'mfh';
      const sx = big ? 0.6 : 0.3;
      const sz = big ? 0.42 : 0.3;
      const hh = big ? 1.25 : 1.0;
      b.box('metal', p.x - sx, 0, p.z - sz, p.x + sx, hh, p.z + sz, { color: BINS[t.color] });
      b.box('metal', p.x - sx - 0.02, hh, p.z - sz - 0.03, p.x + sx + 0.02, hh + 0.06, p.z + sz + 0.03, { color: BINS[t.color].map((c) => c * 0.8) as Rgb });
    }
    const mb = toWorld(h.frame, h.mailbox.u, h.mailbox.v);
    b.box('metal', mb.x - 0.04, 0, mb.z - 0.04, mb.x + 0.04, 1.0, mb.z + 0.04, { color: rgb('#3b3f45') });
    b.box('metal', mb.x - 0.2, 1.0, mb.z - 0.15, mb.x + 0.2, 1.35, mb.z + 0.15, { color: rgb(h.doorColor % 2 ? '#2c3e57' : '#8e2a24') });
    // Bepflanzung: Büsche am Haus
    const rnd = seeded(h.number * 31 + h.frame.cx);
    for (let k = 0; k < 3; k++) {
      const u = h.body.u0 + 0.8 + rnd() * (h.body.u1 - h.body.u0 - 1.6);
      if (Math.abs(u - h.doorU) < 1.4) continue;
      const p = toWorld(h.frame, u, h.body.v0 - 0.8);
      const variant = Math.floor(rnd() * 8);
      const flowers = rnd() < 0.4;
      if (plants) plants.bush(p.x, p.z, variant, flowers);
      else b.geo('foliage', bushGeometry(variant, flowers ? 0xf0a8c8 : null), p.x, 0, p.z, { sx: 0.6, sy: 0.55, sz: 0.6 });
    }
  }
  for (const w of RES_WINDOWS) windowFrame(w);

  // ---------------------------------------------------------------- Wege, Höfe, Spielplätze, Bänke
  for (const p of RES_PATHS) flatAt('paving', p, 0.045, rgb('#d2ccbf'), 2);
  for (const pg of RES_PLAYGROUNDS) {
    flatAt('sand', pg, 0.08, rgb('#e2cf9a'), 2);
    for (const e of [
      { minX: pg.minX - 0.15, maxX: pg.maxX + 0.15, minZ: pg.minZ - 0.15, maxZ: pg.minZ },
      { minX: pg.minX - 0.15, maxX: pg.maxX + 0.15, minZ: pg.maxZ, maxZ: pg.maxZ + 0.15 },
      { minX: pg.minX - 0.15, maxX: pg.minX, minZ: pg.minZ, maxZ: pg.maxZ },
      { minX: pg.maxX, maxX: pg.maxX + 0.15, minZ: pg.minZ, maxZ: pg.maxZ },
    ])
      b.box('wood', e.minX, 0, e.minZ, e.maxX, 0.25, e.maxZ, { color: rgb('#9a7a55') });
    // Schaukelgestell
    const cx = pg.maxX - 2;
    for (const dz of [-1.3, 1.3]) for (const dx of [-0.5, 0.5]) b.rod('metal', [cx + dx, 0, pg.minZ + 3 + dz], [cx, 2.3, pg.minZ + 3 + dz * 0.95], 0.05, 6, rgb('#c0392b'));
    b.rod('metal', [cx, 2.3, pg.minZ + 1.6], [cx, 2.3, pg.minZ + 4.4], 0.05, 6, rgb('#c0392b'));
    for (const z of [pg.minZ + 2.4, pg.minZ + 3.6]) b.box('wood', cx - 0.25, 0.45, z - 0.12, cx + 0.25, 0.5, z + 0.12, { color: rgb('#3a3a3a') });
    // Rutsche
    const sx = pg.minX + 2;
    b.box('metal', sx - 0.6, 0, pg.minZ + 2.2, sx + 0.6, 1.5, pg.minZ + 3.4, { color: rgb('#2d6fb3') });
  }
  for (const bn of RES_BENCHES) {
    const alongZ = Math.abs(Math.sin(bn.rotY)) > 0.5;
    const hx = alongZ ? 0.25 : 0.9;
    const hz = alongZ ? 0.9 : 0.25;
    b.box('wood', bn.x - hx, 0.42, bn.z - hz, bn.x + hx, 0.47, bn.z + hz, { color: rgb('#8a6a48') });
    b.box('metal', bn.x - hx * 0.2, 0, bn.z - hz * 0.9, bn.x + hx * 0.2, 0.42, bn.z + hz * 0.9, { color: rgb('#3b3f45') });
  }

  // ---------------------------------------------------------------- Zäune, Hecken, Mauern
  const fenceSink = (g: BufferGeometry, m: Matrix4, c: Rgb) => b.geoMatrix('foliage', g, m, c);
  RES_FENCES.forEach((f, i) => {
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
    const alongX = Math.abs(f.x1 - f.x0) > Math.abs(f.z1 - f.z0);
    const minX = Math.min(f.x0, f.x1);
    const maxX = Math.max(f.x0, f.x1);
    const minZ = Math.min(f.z0, f.z1);
    const maxZ = Math.max(f.z0, f.z1);
    if (f.kind === 'hecke') {
      if (plants) plants.hedge(alongX ? minX : minX - 0.3, alongX ? maxX : maxX + 0.3, alongX ? minZ - 0.3 : minZ, alongX ? maxZ + 0.3 : maxZ, f.h);
      else hedgeInto(fenceSink, alongX ? minX : minX - 0.3, alongX ? maxX : maxX + 0.3, alongX ? minZ - 0.3 : minZ, alongX ? maxZ + 0.3 : maxZ, f.h, i + 3);
    } else if (f.kind === 'mauer') {
      b.box('stone', alongX ? minX : minX - 0.14, 0, alongX ? minZ - 0.14 : minZ, alongX ? maxX : maxX + 0.14, f.h, alongX ? maxZ + 0.14 : maxZ + 0, { color: rgb('#b9b1a3'), tile: 1 });
      b.box('stone', alongX ? minX - 0.02 : minX - 0.18, f.h, alongX ? minZ - 0.18 : minZ - 0.02, alongX ? maxX + 0.02 : maxX + 0.18, f.h + 0.06, alongX ? maxZ + 0.18 : maxZ + 0.02, { color: rgb('#8f8a80') });
    } else if (f.kind === 'zaun') {
      // Lattenzaun: Fläche mit Alpha-Textur (beidseitig) + Pfosten
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      b.plate('picket', cx, f.h / 2, cz, len, f.h, alongX ? 0 : Math.PI / 2, [0, 0, len, 1], true);
      for (let s = 0; s <= len + 0.01; s += 2) {
        const x = alongX ? minX + s : cx;
        const z = alongX ? cz : minZ + s;
        b.box('trim', x - 0.05, 0, z - 0.05, x + 0.05, f.h + 0.08, z + 0.05, { color: rgb('#f2f0ea') });
      }
    } else {
      // Sichtschutz-Gartenzaun aus Holz mit Pfosten
      b.box('wood', alongX ? minX : minX - 0.03, 0.05, alongX ? minZ - 0.03 : minZ, alongX ? maxX : maxX + 0.03, f.h, alongX ? maxZ + 0.03 : maxZ, { color: rgb('#8b6d4d'), tile: 1 });
      for (let s = 0; s <= len + 0.01; s += 1.8) {
        const x = alongX ? minX + s : cx0(minX, maxX);
        const z = alongX ? cx0(minZ, maxZ) : minZ + s;
        b.box('wood', x - 0.06, 0, z - 0.06, x + 0.06, f.h + 0.1, z + 0.06, { color: rgb('#6d533a') });
      }
    }
  });

  void RES_GREENS;
  return b;
}

const cx0 = (a: number, b: number) => (a + b) / 2;
