import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Material,
} from 'three';
import type { WorldContext } from '../WorldContext';
import { GeoBatch, rgb, type Rgb } from '../geoBatch';
import { canvasTexture, registerDetail, seeded, surfaceTexture, wallPlaster, woodVeneer } from '../textures';
import { bushGeometry, foliageMaterial, hedgeInto } from '../vegetation';
import { skyAt } from '../atmosphere';
import { gameStore } from '@/state/gameStore';
import { notify } from '@/core/events';
import { formatClock } from '@/core/format';
import {
  RES_BENCHES,
  RES_FENCES,
  RES_GREENS,
  RES_HOUSES,
  RES_PATHS,
  RES_PLAYGROUNDS,
  RES_WINDOWS,
  boxToRect,
  toLocal,
  toWorld,
  type Box2,
  type ResHouse,
  type ResUnit,
} from '@/data/residential';
import { ACTIVITY_LABEL, PROFILE_LABEL, hash01, profileOf, roomLit, tvOn, unitStateAt } from '@/systems/residential/schedule';
import type { InfoRow } from '@/types/ui';
import { openInfo } from './interact';
import { buildHouseInterior, INTERIOR_MATS, type BuiltInterior, type RoomLight } from './residentialInterior';
import { isTaken } from '@/systems/residential/burglary';

/**
 * Wohnsiedlung „Rosenhang“ in der Spielwelt (Erweiterung W3): Häuser mit Satteldach bzw. Flachdach, Sockel,
 * Fensterrahmen, Haus- und Terrassentüren, Vordächer mit Leuchten, Garagen, Gartenhäuser, Terrassen, Zufahrten,
 * Stellplätze, Zäune, Hecken, Gartenmauern, Mülltonnen, Briefkästen, Grünhöfe mit Spielplatz und Bänken.
 *
 * Statische Teile: GeoBatch je Material und 100-m-Kachel. Fensterscheiben und Lichtflecken vor den Fenstern sind
 * Instanzen mit eigener Farbe – Licht an/aus je Raum aus dem Tagesablauf der Bewohner (systems/residential/schedule),
 * Fernseher flackern bläulich. Klingelschild an jeder Haustür (E lesen, F klingeln).
 */
export interface ResidentialHandle {
  /** Anzahl beleuchteter Fenster (Test/Debug) */
  litWindows(): number;
  /** Häuser mit geladenem Innenraum (Test/Debug) */
  interiorsLoaded(): string[];
  /** Licht eines Raums erzwingen (Bewohner wacht auf) bzw. Zwang aufheben (null) – Schlüssel Wohnung + Raumart */
  setRoomLight(unit: string, kind: string, on: boolean | null): void;
  /** Innenraum sofort laden (Einbruch) */
  ensureInterior(houseId: string): void;
  /** Innenraum neu aufbauen (Gerät mitgenommen) */
  rebuildInterior(houseId: string): void;
  /** Klingelschild nur, wenn die Bedingung gilt (nachts mit Keller ersetzt „Einbruch planen“ es an der Haustür) */
  setPlateGate(fn: () => boolean): void;
  /** Klingelschild eines Hauses öffnen (Test) */
  openDoorPlate(houseId: string): void;
  /** Haustür (Weltposition) eines Hauses */
  doorFront(houseId: string): { x: number; z: number; yaw: number } | null;
}

type K = 'plaster' | 'roof' | 'trim' | 'wood' | 'stone' | 'paving' | 'metal' | 'dark' | 'foliage' | 'picket' | 'sand' | 'lamp';

const WALLS: Rgb[] = ['#efe6d6', '#e8dcc8', '#f3f1ea', '#dfe3e4', '#ead7c3', '#d9e0d0', '#f1e2d9', '#e4e0d8'].map((c) => rgb(c));
const ROOFS: Rgb[] = ['#7d3b2c', '#4a4c52', '#5e3a2e', '#3b3f45'].map((c) => rgb(c));
const DOORS: Rgb[] = ['#6b4429', '#2f4a63', '#7a2a2a', '#3e5a3a', '#e9e6df', '#2b2b2e'].map((c) => rgb(c));
const BINS: Rgb[] = ['#3c4148', '#2d5aa0', '#6b4a2a', '#c9a227'].map((c) => rgb(c));
const WHITE: Rgb = [1, 1, 1];

const st = () => gameStore.getState();
const abs = () => {
  const s = st();
  return (s.time.day - 1) * 1440 + s.time.minute;
};

// ------------------------------------------------------------------ Texturen
const roofTex = () =>
  surfaceTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#d8d8d8';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(77);
    const rows = 8;
    const cols = 6;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols + 1; x++) {
        const ox = (y % 2) * (w / cols / 2);
        const v = 190 + Math.round(rnd() * 50);
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.beginPath();
        c.roundRect(x * (w / cols) - ox + 2, y * (h / rows) + 2, w / cols - 4, h / rows - 3, [0, 0, 10, 10]);
        c.fill();
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.fillRect(x * (w / cols) - ox + 2, (y + 1) * (h / rows) - 4, w / cols - 4, 3);
      }
    }
  });
const picketTex = () =>
  canvasTexture(128, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = '#f4f2ec';
    // 4 Latten je Meter mit Spitze, zwei Querriegel
    for (let i = 0; i < 4; i++) {
      const x = i * (w / 4) + 6;
      const lw = w / 4 - 14;
      c.beginPath();
      c.moveTo(x, h);
      c.lineTo(x, 10);
      c.lineTo(x + lw / 2, 2);
      c.lineTo(x + lw, 10);
      c.lineTo(x + lw, h);
      c.fill();
    }
    c.fillRect(0, h * 0.3, w, 5);
    c.fillRect(0, h * 0.75, w, 5);
    c.fillStyle = 'rgba(0,0,0,0.12)';
    c.fillRect(0, h * 0.3 + 5, w, 2);
  });
const paverTex = () =>
  surfaceTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#b8b2a6';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(5);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 2; x++) {
        const v = 160 + Math.round(rnd() * 40);
        c.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        c.fillRect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28);
      }
  });
const glowTex = () =>
  canvasTexture(64, 64, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h * 0.2, 2, w / 2, h * 0.4, w * 0.55);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }, false);

export function buildResidential(ctx: WorldContext): ResidentialHandle {
  const root = new Group();
  root.name = 'residential';
  root.userData.noBatch = true;
  ctx.scene.add(root);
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
      b.geo('foliage', bushGeometry(Math.floor(rnd() * 8), rnd() < 0.4 ? 0xf0a8c8 : null), p.x, 0, p.z, { sx: 0.6, sy: 0.55, sz: 0.6 });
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
  void RES_GREENS;

  // ---------------------------------------------------------------- Zäune, Hecken, Mauern
  const fenceSink = (g: import('three').BufferGeometry, m: Matrix4, c: Rgb) => b.geoMatrix('foliage', g, m, c);
  RES_FENCES.forEach((f, i) => {
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
    const alongX = Math.abs(f.x1 - f.x0) > Math.abs(f.z1 - f.z0);
    const minX = Math.min(f.x0, f.x1);
    const maxX = Math.max(f.x0, f.x1);
    const minZ = Math.min(f.z0, f.z1);
    const maxZ = Math.max(f.z0, f.z1);
    if (f.kind === 'hecke') {
      hedgeInto(fenceSink, alongX ? minX : minX - 0.3, alongX ? maxX : maxX + 0.3, alongX ? minZ - 0.3 : minZ, alongX ? maxZ + 0.3 : maxZ, f.h, i + 3);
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

  // ---------------------------------------------------------------- Materialien
  const std = (o: ConstructorParameters<typeof MeshStandardMaterial>[0]) => new MeshStandardMaterial({ vertexColors: true, ...o });
  const lampMat = new MeshStandardMaterial({ color: 0xfff3dc, emissive: new Color(0xffd59a), emissiveIntensity: 0, roughness: 0.4 });
  const mats: Record<K, Material> = {
    plaster: registerDetail(std({ map: wallPlaster(238, 236, 232), roughness: 0.92 }), { normal: 0.5 }),
    roof: registerDetail(std({ map: roofTex(), roughness: 0.78 }), { normal: 1 }),
    trim: std({ roughness: 0.55 }),
    wood: registerDetail(std({ map: woodVeneer(), roughness: 0.7 }), { normal: 0.5 }),
    stone: registerDetail(std({ roughness: 0.9 }), { normal: 0.6 }),
    paving: std({ map: paverTex(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    metal: std({ roughness: 0.45, metalness: 0.35 }),
    dark: std({ color: 0x1c2229, roughness: 0.15, metalness: 0.5 }),
    foliage: foliageMaterial(),
    picket: new MeshStandardMaterial({ map: picketTex(), alphaTest: 0.5, roughness: 0.7, side: DoubleSide }),
    sand: std({ roughness: 1 }),
    lamp: lampMat,
  };
  const noShadow = new Set<K>(['paving', 'lamp', 'sand']);
  const built = b.build(mats, root, (k) => !noShadow.has(k), 'residential');
  // Hauswände blockieren Interaktions-Strahlen (z. B. Klingelschild nicht durch die Wand anvisieren)
  root.traverse((o) => {
    if ((o as Mesh).isMesh && (o as Mesh).material === mats.plaster) ctx.addOccluder(o);
  });
  /** erzwungenes Raumlicht: „Wohnung:Raumart“ → an/aus */
  const lightOverride = new Map<string, boolean>();
  const litRoom = (u: ResUnit, kind: string, a: number, dark: boolean) => {
    const o = lightOverride.get(`${u.id}:${kind}`);
    return o ?? roomLit(u, kind as Parameters<typeof roomLit>[1], a, dark);
  };

  // ---------------------------------------------------------------- Fensterscheiben (Instanzen mit Lichtfarbe)
  const glassMat = new MeshBasicMaterial({ color: 0xffffff });
  const glass = new InstancedMesh(new PlaneGeometry(1, 1), glassMat, RES_WINDOWS.length);
  glass.name = 'animated';
  const pools = new InstancedMesh(
    new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: glowTex(), transparent: true, blending: AdditiveBlending, depthWrite: false, color: 0xffffff }),
    RES_WINDOWS.length,
  );
  pools.name = 'animated';
  const m4 = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const poolIdx: number[] = [];
  RES_WINDOWS.forEach((w, i) => {
    q.setFromAxisAngle(up, Math.atan2(w.nx, w.nz));
    m4.compose(new Vector3(w.x + w.nx * 0.01, w.y, w.z + w.nz * 0.01), q, new Vector3(w.w, w.h, 1));
    glass.setMatrixAt(i, m4);
    glass.setColorAt(i, new Color(0.2, 0.24, 0.28));
    // Lichtfleck vor Erdgeschossfenstern (auf Rasen/Weg)
    if (w.floor === 0) {
      m4.compose(new Vector3(w.x + w.nx * 1.3, 0.07, w.z + w.nz * 1.3), q, new Vector3(w.w * 1.8, 1, 2.4));
      pools.setMatrixAt(poolIdx.length, m4);
      pools.setColorAt(poolIdx.length, new Color(0, 0, 0));
      poolIdx.push(i);
    }
  });
  pools.count = poolIdx.length;
  glass.computeBoundingSphere();
  pools.computeBoundingSphere();
  root.add(glass, pools);

  // Zufallswerte je Fenster: Vorhang, Lichtfarbe
  const unitById = new Map<string, ResUnit>();
  for (const h of RES_HOUSES) for (const u of h.units) unitById.set(u.id, u);
  const winVar = RES_WINDOWS.map((_w, i) => ({ curtain: hash01(i, 17) < 0.35, warm: 0.85 + hash01(i, 23) * 0.3, tint: hash01(i, 29) }));
  const lit = new Uint8Array(RES_WINDOWS.length);
  const tvWin = new Uint8Array(RES_WINDOWS.length);
  const col = new Color();
  let lastMinute = -1;
  let litCount = 0;
  let flickT = 0;
  const DAY_GLASS = new Color(0.13, 0.17, 0.22);
  const NIGHT_GLASS = new Color(0.025, 0.03, 0.045);

  const refreshLights = () => {
    const s = st();
    const a = abs();
    const sky = skyAt(s.time.minute);
    const night = sky.night;
    const dark = night > 0.35 || s.time.minute < 7 * 60 || s.time.minute > 19 * 60 + 30;
    litCount = 0;
    RES_WINDOWS.forEach((w, i) => {
      let on = false;
      let tv = false;
      if (w.unit) {
        const u = unitById.get(w.unit)!;
        on = litRoom(u, w.room, a, dark);
        tv = on && w.room === 'wohnen' && tvOn(u, a);
      } else {
        // Treppenhaus: abends gelegentlich Zeitschaltlicht
        on = dark && s.time.minute > 17 * 60 && hash01(Math.floor(a / 4), i) < 0.22;
      }
      lit[i] = on ? 1 : 0;
      tvWin[i] = tv ? 1 : 0;
      if (on) litCount++;
      const v = winVar[i];
      if (on && !tv) {
        const k = (v.curtain ? 0.55 : 1) * v.warm * (0.4 + 0.5 * night);
        col.setRGB(1.0 * k, (0.74 + v.tint * 0.1) * k, (0.42 + v.tint * 0.12) * k);
      } else if (!on) {
        col.copy(DAY_GLASS).lerp(NIGHT_GLASS, night);
        col.multiplyScalar(0.85 + v.tint * 0.3);
      }
      if (!tv) glass.setColorAt(i, col);
    });
    poolIdx.forEach((wi, pi) => {
      const on = lit[wi] && !tvWin[wi];
      const k = on ? 0.32 * night : 0;
      pools.setColorAt(pi, col.setRGB(1 * k, 0.75 * k, 0.45 * k));
    });
    glass.instanceColor!.needsUpdate = true;
    pools.instanceColor!.needsUpdate = true;
    lampMat.emissiveIntensity = night > 0.3 ? 1.6 * night : 0;
  };

  // ---------------------------------------------------------------- Innenräume (W4): nach Entfernung laden
  const LOAD_R = 38;
  const DROP_R = 55;
  const MAX_LOADED = 8;
  const winIdxByHouse = new Map<string, number[]>();
  RES_WINDOWS.forEach((w, i) => winIdxByHouse.set(w.house, [...(winIdxByHouse.get(w.house) ?? []), i]));
  const glassMatrix = RES_WINDOWS.map((_, i) => {
    const m = new Matrix4();
    glass.getMatrixAt(i, m);
    return m;
  });
  const ZERO = new Matrix4().makeScale(0, 0, 0);
  const loaded = new Map<string, BuiltInterior>();
  let scanT = 0;
  const isDark = () => {
    const s = st();
    return skyAt(s.time.minute).night > 0.35 || s.time.minute < 7 * 60 || s.time.minute > 19 * 60 + 30;
  };
  const setGlass = (houseId: string, show: boolean) => {
    for (const i of winIdxByHouse.get(houseId) ?? []) glass.setMatrixAt(i, show ? glassMatrix[i] : ZERO);
    glass.instanceMatrix.needsUpdate = true;
  };
  /** Licht je Raum und Bildschirme nach Tagesablauf setzen */
  const applyInterior = (bi: BuiltInterior) => {
    const a = abs();
    const dark = isDark();
    for (const r of bi.rooms) {
      let mode: RoomLight;
      if (r.room.unit) {
        const u = unitById.get(r.room.unit)!;
        const on = litRoom(u, r.room.kind, a, dark);
        mode = on ? (r.room.kind === 'wohnen' && tvOn(u, a) ? 'tv' : 'lit') : dark ? 'dark' : 'day';
      } else {
        const on = (winIdxByHouse.get(bi.house) ?? []).some((i) => RES_WINDOWS[i].room === 'treppe' && RES_WINDOWS[i].floor === r.room.floor && lit[i]);
        mode = on ? 'lit' : dark ? 'dark' : 'day';
      }
      r.mesh.material = INTERIOR_MATS[mode];
    }
    for (const sc of bi.screens) {
      const u = sc.room.unit ? unitById.get(sc.room.unit) : undefined;
      const act = u ? unitStateAt(u, a).activity : null;
      const on = sc.kind === 'tv' ? act === 'tv' : act === 'pc';
      sc.mesh.userData.on = on;
      sc.mat.color.set(on ? (sc.kind === 'tv' ? 0x8fb4ff : 0xd2e4ff) : 0x050608);
    }
  };
  const unload = (id: string) => {
    const bi = loaded.get(id);
    if (!bi) return;
    bi.dispose();
    loaded.delete(id);
    setGlass(id, true);
  };
  const scanInteriors = (x: number, z: number) => {
    const near = RES_HOUSES.map((h) => {
      const r = h.rect;
      return { h, d: Math.hypot(Math.max(r.minX - x, 0, x - r.maxX), Math.max(r.minZ - z, 0, z - r.maxZ)) };
    }).sort((p, q) => p.d - q.d);
    for (const n of near) if (n.d > DROP_R && loaded.has(n.h.id)) unload(n.h.id);
    // höchstens ein Haus je Durchlauf aufbauen (verteilt die Rechenzeit)
    const next = near.find((n) => n.d <= LOAD_R && !loaded.has(n.h.id));
    if (!next) return;
    if (loaded.size >= MAX_LOADED) {
      const farthest = [...loaded.keys()].map((id) => near.find((n) => n.h.id === id)!).sort((p, q) => q.d - p.d)[0];
      if (!farthest || farthest.d <= next.d) return;
      unload(farthest.h.id);
    }
    const bi = buildHouseInterior(next.h, (id) => isTaken(id));
    root.add(bi.group);
    setGlass(next.h.id, false);
    applyInterior(bi);
    loaded.set(next.h.id, bi);
  };

  ctx.updaters.push((dt, _el, pos) => {
    // Siedlung nur in der Nähe aktualisieren (Stadtrand-Nord)
    if (pos.z < 60 || pos.z > 300 || pos.x < 30 || pos.x > 470) {
      for (const id of [...loaded.keys()]) unload(id);
      return;
    }
    const s = st();
    const minute = (s.time.day - 1) * 1440 + s.time.minute;
    if (minute !== lastMinute) {
      lastMinute = minute;
      refreshLights();
      for (const bi of loaded.values()) applyInterior(bi);
    }
    scanT -= dt;
    if (scanT <= 0) {
      scanT = 0.35;
      scanInteriors(pos.x, pos.z);
    }
    // Fernseher flackern (bläulich, unregelmäßig)
    flickT -= dt;
    if (flickT <= 0) {
      flickT = 0.08 + Math.random() * 0.25;
      const night = skyAt(s.time.minute).night;
      let any = false;
      for (let i = 0; i < tvWin.length; i++) {
        if (!tvWin[i]) continue;
        const k = (0.35 + Math.random() * 0.75) * (0.5 + 0.8 * night);
        glass.setColorAt(i, col.setRGB(0.45 * k, 0.6 * k, 1.0 * k));
        any = true;
      }
      if (any) glass.instanceColor!.needsUpdate = true;
      // Innenräume: Fernsehlicht und laufende Fernseher flackern mit
      const k = 0.55 + Math.random() * 0.6;
      INTERIOR_MATS.tv.color.setRGB(0.26 * k, 0.33 * k, 0.55 * k);
      for (const bi of loaded.values()) for (const sc of bi.screens) if (sc.kind === 'tv' && sc.mesh.userData.on) sc.mat.color.setRGB(0.5 * k, 0.65 * k, 1.0 * k);
    }
  });
  refreshLights();

  // ---------------------------------------------------------------- Klingelschilder
  const HIT = new MeshBasicMaterial({ visible: false });
  const plateGeo = new BoxGeometry(0.5, 0.6, 0.3);
  const plateFor = new Map<string, () => void>();
  let plateGate: () => boolean = () => true;
  for (const h of RES_HOUSES) {
    const p = toWorld(h.frame, h.doorU, h.body.v0 - 0.25);
    const hit = new Mesh(plateGeo, HIT);
    const wide = h.type === 'mfh' ? 1.5 : 1.05;
    // Trefferfeld über Tür und Klingeltableau (man zielt auf die Haustür)
    const mid = toWorld(h.frame, h.doorU - 0.2, h.body.v0 - 0.2);
    hit.position.set(mid.x, h.plinth + 1.15, mid.z);
    hit.rotation.y = h.frame.rotY;
    hit.scale.set((wide + 0.9) / 0.5, 2.3 / 0.6, 0.4 / 0.3);
    root.add(hit);
    hit.updateMatrixWorld();
    void p;
    const show = () => openPlate(h);
    plateFor.set(h.id, show);
    ctx.interaction.register({
      id: `res-door:${h.id}`,
      object: hit,
      range: 2.4,
      name: `${h.street} ${h.number}`,
      prompt: 'Klingelschild lesen',
      enabled: () => plateGate(),
      secondary: { prompt: 'Klingeln', run: () => ring(h) },
      whileHolding: () => 'blocked',
      onInteract: show,
    });
  }

  function litIn(h: ResHouse, unit: ResUnit | null): number {
    let n = 0;
    RES_WINDOWS.forEach((w, i) => {
      if (w.house === h.id && (!unit || w.unit === unit.id) && lit[i]) n++;
    });
    return n;
  }

  function openPlate(h: ResHouse): void {
    const typeLabel = h.type === 'efh' ? 'Einfamilienhaus' : h.type === 'reihenhaus' ? 'Reihenhaus' : `Mehrfamilienhaus · ${h.units.length} Wohnungen`;
    const rows: InfoRow[] = h.units.map((u) => ({ label: u.label, value: u.name, status: 'muted' as const }));
    const seen = litIn(h, null);
    openInfo({
      title: `${h.street} ${h.number}`,
      subtitle: typeLabel,
      tag: 'Wohnsiedlung',
      sections: [
        { heading: h.units.length > 1 ? 'Klingelschilder' : 'Klingelschild', rows },
        {
          heading: 'Was du von hier aus siehst',
          text: `${seen ? `${seen} Fenster sind beleuchtet.` : 'Alle Fenster sind dunkel.'} Es ist ${formatClock(st().time.minute)}.`,
        },
      ],
    });
  }

  function ring(h: ResHouse): void {
    const a = abs();
    // Erste Einheit mit jemandem zu Hause (MFH: zufällige Wohnung)
    const units = h.type === 'mfh' ? [h.units[Math.floor(hash01(a, h.number) * h.units.length)]] : h.units;
    for (const u of units) {
      const s = unitStateAt(u, a);
      if (!s.home) continue;
      const late = st().time.minute >= 22 * 60 || st().time.minute < 6 * 60;
      if (s.asleep) {
        notify(late ? `Bei ${u.name} bleibt es still – alle schlafen. Kurz darauf geht im Flur das Licht an und wieder aus.` : `Bei ${u.name} öffnet niemand.`, 'info', `${h.street} ${h.number}`);
        return;
      }
      const p = profileOf(u);
      notify(
        late
          ? `„Wer klingelt denn um diese Uhrzeit?“ – ${u.name} (${PROFILE_LABEL[p.kind]}) ${ACTIVITY_LABEL[s.activity]} und ist nicht begeistert.`
          : `„Ja bitte?“ – ${u.name} (${PROFILE_LABEL[p.kind]}) ${ACTIVITY_LABEL[s.activity]}. „Nein danke, wir kaufen nichts.“`,
        'info',
        `${h.street} ${h.number}`,
      );
      return;
    }
    notify('Es öffnet niemand – anscheinend ist keiner zu Hause.', 'info', `${h.street} ${h.number}`);
  }

  root.userData.stats = built;
  return {
    litWindows: () => litCount,
    interiorsLoaded: () => [...loaded.keys()],
    openDoorPlate: (id) => plateFor.get(id)?.(),
    setPlateGate: (fn) => {
      plateGate = fn;
    },
    setRoomLight: (unit, kind, on) => {
      if (on === null) lightOverride.delete(`${unit}:${kind}`);
      else lightOverride.set(`${unit}:${kind}`, on);
      refreshLights();
      for (const bi of loaded.values()) applyInterior(bi);
    },
    ensureInterior: (id) => {
      if (loaded.has(id)) return;
      const h = RES_HOUSES.find((x) => x.id === id);
      if (!h) return;
      const bi = buildHouseInterior(h, (x) => isTaken(x));
      root.add(bi.group);
      setGlass(id, false);
      applyInterior(bi);
      loaded.set(id, bi);
    },
    rebuildInterior: (id) => {
      const h = RES_HOUSES.find((x) => x.id === id);
      if (!h) return;
      unload(id);
      const bi = buildHouseInterior(h, (x) => isTaken(x));
      root.add(bi.group);
      setGlass(id, false);
      applyInterior(bi);
      loaded.set(id, bi);
    },
    doorFront: (id) => {
      const h = RES_HOUSES.find((x) => x.id === id);
      if (!h) return null;
      const p = toWorld(h.frame, h.doorU, h.body.v0 - 2.2);
      // Blick zum Haus (Vorwärts = (−sin yaw, −cos yaw) = I)
      return { x: p.x, z: p.z, yaw: Math.atan2(-h.frame.ix, -h.frame.iz) };
    },
  };
}

const cx0 = (a: number, b: number) => (a + b) / 2;
