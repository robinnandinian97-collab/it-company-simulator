import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WorldContext } from '../WorldContext';
import { FOOTPRINT, WALLS, type WallDef } from '@/data/building';
import { H, WALL_T } from '../layout';
import { canvasTexture, registerDetail, seeded, surfaceTexture } from '../textures';

/**
 * FASSADE DES FIRMENGEBÄUDES (Grafik-Update „Gebäude“).
 *
 * Die Wände des Gebäudes sind innen wie außen verputzt (`structure.ts`). Diese Datei legt außen eine eigene, fertige
 * Gebäudehülle darüber – direkt aus den Wanddaten (`data/building.ts`), damit Öffnungen exakt passen:
 *  - Fassadenplatten (Faserzement, Plattenfugen) 1 mm vor der Wand, an den Außenecken herumgeführt (schließt die
 *    10-cm-Ecklücke, die durch stumpf gestoßene Wände entstand),
 *  - Sockel aus Naturstein, Fensterrahmen und Aluminium-Fensterbänke außen, Attika-Abdeckung,
 *  - Regenrinnen mit Fallrohren (Rinnenkessel, Rohrschellen, Standrohr), Wandleuchten (nachts an),
 *  - Eingang: Glasvordach mit Downlights, Hausnummer, beleuchtetes Firmenschild an der Attika,
 *  - Vorplatz: Pflanzkübel, Pollerleuchten, Fahrradständer mit Rädern.
 *
 * Alles statisch und je Material zu einem Mesh zusammengefasst (≈ 12 Draw Calls für die ganze Hülle).
 * Vor der automatischen Eingangstür (sie gleitet außen vor der Fassade) stehen unterhalb der Türhöhe nur flache Teile.
 */
export interface FacadeHandle {
  root: Group;
  /** 0 = Nacht … 1 = Tag: Wandleuchten, Vordach und Schild leuchten nachts */
  setDaylight(day: number): void;
}

type Key = 'panel' | 'plinth' | 'frame' | 'alu' | 'zinc' | 'lampBody' | 'lampGlow' | 'glass' | 'steel' | 'planter' | 'shrub' | 'soil' | 'bike' | 'tyre';

/** Sammelt Quader (mit Welt-UVs) und fertige Geometrien je Material */
class Batch {
  private readonly p = new Map<Key, number[]>();
  private readonly n = new Map<Key, number[]>();
  private readonly uv = new Map<Key, number[]>();
  private readonly extra = new Map<Key, BufferGeometry[]>();

  private arr(m: Map<Key, number[]>, k: Key): number[] {
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    return a;
  }

  private quad(k: Key, v: number[][], nrm: number[], uv: number[][]): void {
    const P = this.arr(this.p, k);
    const N = this.arr(this.n, k);
    const U = this.arr(this.uv, k);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      P.push(...v[i]);
      N.push(...nrm);
      U.push(...uv[i]);
    }
  }

  /** Achsenparalleler Quader; UVs in Weltmetern / tile (Fugen laufen über alle Teile durch) */
  box(k: Key, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tile = 1, bottom = false): void {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    const u = (a: number) => a / tile;
    // +Z
    this.quad(k, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[u(x0), u(y0)], [u(x1), u(y0)], [u(x1), u(y1)], [u(x0), u(y1)]]);
    // −Z
    this.quad(k, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[u(-x1), u(y0)], [u(-x0), u(y0)], [u(-x0), u(y1)], [u(-x1), u(y1)]]);
    // +X
    this.quad(k, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[u(-z1), u(y0)], [u(-z0), u(y0)], [u(-z0), u(y1)], [u(-z1), u(y1)]]);
    // −X
    this.quad(k, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[u(z0), u(y0)], [u(z1), u(y0)], [u(z1), u(y1)], [u(z0), u(y1)]]);
    // oben
    this.quad(k, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[u(x0), u(-z1)], [u(x1), u(-z1)], [u(x1), u(-z0)], [u(x0), u(-z0)]]);
    if (bottom) this.quad(k, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[u(x0), u(z0)], [u(x1), u(z0)], [u(x1), u(z1)], [u(x0), u(z1)]]);
  }

  /** Fertige Geometrie (Zylinder, Kugeln …) mit Lage/Drehung übernehmen */
  geo(k: Key, g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const mtx = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));
    const c = g.index ? g.toNonIndexed() : g.clone();
    c.applyMatrix4(mtx);
    if (!c.attributes.uv) c.setAttribute('uv', new Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
    let list = this.extra.get(k);
    if (!list) this.extra.set(k, (list = []));
    list.push(c);
  }

  /** Stab (Rohr) von a nach b */
  rod(k: Key, a: [number, number, number], b: [number, number, number], r: number, seg = 10): void {
    const va = new Vector3(...a);
    const dir = new Vector3(...b).sub(va);
    const len = dir.length();
    if (len < 1e-4) return;
    const g = new CylinderGeometry(r, r, len, seg, 1, false).toNonIndexed();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
    const mid = va.addScaledVector(dir, 0.5);
    g.applyMatrix4(new Matrix4().compose(mid, q, new Vector3(1, 1, 1)));
    let list = this.extra.get(k);
    if (!list) this.extra.set(k, (list = []));
    list.push(g);
  }

  build(mats: Record<Key, Material>, parent: Group, castShadow: (k: Key) => boolean): number {
    let count = 0;
    const keys = new Set<Key>([...this.p.keys(), ...this.extra.keys()]);
    for (const k of keys) {
      const parts: BufferGeometry[] = [];
      const P = this.p.get(k);
      if (P?.length) {
        const g = new BufferGeometry();
        g.setAttribute('position', new Float32BufferAttribute(P, 3));
        g.setAttribute('normal', new Float32BufferAttribute(this.n.get(k)!, 3));
        g.setAttribute('uv', new Float32BufferAttribute(this.uv.get(k)!, 2));
        parts.push(g);
      }
      for (const e of this.extra.get(k) ?? []) {
        const g = new BufferGeometry();
        g.setAttribute('position', e.attributes.position);
        g.setAttribute('normal', e.attributes.normal);
        g.setAttribute('uv', e.attributes.uv);
        parts.push(g);
      }
      const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const m = new Mesh(merged, mats[k]);
      m.name = `facade-${k}`;
      m.castShadow = castShadow(k);
      m.receiveShadow = true;
      parent.add(m);
      count++;
    }
    return count;
  }
}

// ------------------------------------------------------------------ Texturen
const panelTexture = () =>
  surfaceTexture(512, 512, (c, w, h) => {
    // 4 × 4 Platten à 1,25 × 0,625 m (Textur = 5 m × 2,5 m … über tile skaliert), Fugen dunkel
    const rnd = seeded(77);
    const cols = 4;
    const rows = 8;
    const pw = w / cols;
    const ph = h / rows;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const v = 226 + Math.round((rnd() - 0.5) * 14);
        c.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
        c.fillRect(i * pw, j * ph, pw, ph);
        // feine Struktur je Platte
        for (let k = 0; k < 140; k++) {
          c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)';
          c.fillRect(i * pw + rnd() * pw, j * ph + rnd() * ph, 1 + rnd() * 2, 1 + rnd() * 2);
        }
        // Regenspuren unter den Fugen (leicht)
        const g = c.createLinearGradient(0, j * ph, 0, (j + 1) * ph);
        g.addColorStop(0, 'rgba(60,64,70,0.07)');
        g.addColorStop(0.3, 'rgba(60,64,70,0)');
        c.fillStyle = g;
        c.fillRect(i * pw, j * ph, pw, ph);
      }
    c.fillStyle = 'rgba(55,58,62,0.85)';
    for (let i = 0; i <= cols; i++) c.fillRect(i * pw - 2, 0, 4, h);
    for (let j = 0; j <= rows; j++) c.fillRect(0, j * ph - 2, w, 4);
  });

const stoneTexture = () =>
  surfaceTexture(256, 256, (c, w, h) => {
    const rnd = seeded(91);
    c.fillStyle = '#5a5e63';
    c.fillRect(0, 0, w, h);
    // Steinplatten 0,6 m breit, gesägt, mit feiner Körnung
    for (let i = 0; i < 4; i++) {
      const v = 82 + Math.round(rnd() * 18);
      c.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      c.fillRect((i * w) / 4, 0, w / 4, h);
    }
    for (let k = 0; k < 4000; k++) {
      const v = rnd();
      c.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.12 * rnd()})` : `rgba(0,0,0,${0.18 * rnd()})`;
      c.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
    c.fillStyle = 'rgba(30,32,35,0.8)';
    for (let i = 0; i <= 4; i++) c.fillRect((i * w) / 4 - 1.5, 0, 3, h);
  });

const signTexture = () =>
  canvasTexture(1024, 160, (c, w, h) => {
    c.fillStyle = '#1b2430';
    c.fillRect(0, 0, w, h);
    // Logo (N in Blau) und Schriftzug
    c.fillStyle = '#3b8cff';
    c.beginPath();
    c.moveTo(40, 130);
    c.lineTo(40, 30);
    c.lineTo(70, 30);
    c.lineTo(120, 92);
    c.lineTo(120, 30);
    c.lineTo(150, 30);
    c.lineTo(150, 130);
    c.lineTo(120, 130);
    c.lineTo(70, 68);
    c.lineTo(70, 130);
    c.closePath();
    c.fill();
    c.fillStyle = '#f2f6fb';
    c.font = '700 84px "Segoe UI", Inter, Arial, sans-serif';
    c.textBaseline = 'middle';
    c.fillText('NEXUS', 185, 72);
    c.fillStyle = '#9fb3c9';
    c.font = '500 46px "Segoe UI", Inter, Arial, sans-serif';
    c.fillText('IT SYSTEMS', 475, 76);
    c.fillStyle = '#3b8cff';
    c.fillRect(185, 122, 600, 6);
  }, false);

const numberTexture = () =>
  canvasTexture(256, 128, (c, w, h) => {
    c.fillStyle = '#e9ecef';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1b2430';
    c.font = '700 72px "Segoe UI", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('1', w * 0.22, h / 2 + 4);
    c.font = '600 28px "Segoe UI", Arial, sans-serif';
    c.fillText('Gewerbestraße', w * 0.64, h / 2 + 2);
  }, false);

// ------------------------------------------------------------------ Aufbau
const T = WALL_T / 2;
/** Fassadenplatten: Abstand vor der Wand und Stärke (flach genug für die außen laufende Schiebetür) */
const GAP = 0.001;
const SKIN = 0.008;
const PLINTH = 0.45;
/** Eingangsbereich: Hier gleitet die Schiebetür außen vor der Wand – unterhalb der Türhöhe nur flache Teile */
const ENTRANCE = { z: FOOTPRINT.minZ, x0: 3.3, x1: 6.45, top: 2.2 };

export function buildFacade(ctx: WorldContext): FacadeHandle {
  const root = new Group();
  root.name = 'facade';
  // bereits je Material zusammengefasst; Leuchtmaterialien werden zur Laufzeit geändert
  root.userData.noBatch = true;
  ctx.scene.add(root);
  const b = new Batch();
  const ext = WALLS.filter((w) => w.exterior);

  /** Außenrichtung einer Außenwand (+1/−1) */
  const outward = (w: WallDef): 1 | -1 => (w.axis === 'x' ? (w.fixed === FOOTPRINT.minZ ? -1 : 1) : w.fixed === FOOTPRINT.minX ? -1 : 1);
  const corner = (w: WallDef, v: number) => (w.axis === 'x' ? v === FOOTPRINT.minX || v === FOOTPRINT.maxX : v === FOOTPRINT.minZ || v === FOOTPRINT.maxZ);

  /**
   * Schicht vor der Wand: entlang a0..a1, Höhe y0..y1, Abstand d0..d1 vor der Wandfläche. An Außenecken um die
   * Wandstärke (+ Schicht) verlängert, damit die Ecke geschlossen ist.
   */
  const layer = (k: Key, w: WallDef, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, tile = 1) => {
    const o = outward(w);
    const grow = T + d1;
    if (corner(w, a0)) a0 -= grow;
    if (corner(w, a1)) a1 += grow;
    // flach vor der Eingangstür
    if (w.axis === 'x' && w.fixed === ENTRANCE.z && y0 < ENTRANCE.top && d1 > GAP + SKIN + 1e-6 && a1 > ENTRANCE.x0 && a0 < ENTRANCE.x1) {
      if (a0 < ENTRANCE.x0) layer(k, w, a0, ENTRANCE.x0, y0, y1, d0, d1, tile);
      if (a1 > ENTRANCE.x1) layer(k, w, ENTRANCE.x1, a1, y0, y1, d0, d1, tile);
      layer(k, w, Math.max(a0, ENTRANCE.x0), Math.min(a1, ENTRANCE.x1), y0, Math.min(y1, ENTRANCE.top), GAP, GAP + SKIN, tile);
      if (y1 > ENTRANCE.top) layer(k, w, Math.max(a0, ENTRANCE.x0), Math.min(a1, ENTRANCE.x1), ENTRANCE.top, y1, d0, d1, tile);
      return;
    }
    const f = w.fixed + o * T;
    const n0 = f + o * d0;
    const n1 = f + o * d1;
    if (w.axis === 'x') b.box(k, a0, y0, Math.min(n0, n1), a1, y1, Math.max(n0, n1), tile);
    else b.box(k, Math.min(n0, n1), y0, a0, Math.max(n0, n1), y1, a1, tile);
  };

  for (const w of ext) {
    const ops = [...w.openings].sort((p, q) => p.at - q.at);
    let cur = w.from;
    for (const op of ops) {
      const a = op.at - op.width / 2;
      const c = op.at + op.width / 2;
      // volle Höhe bis zur Öffnung: Sockel + Platten
      layer('plinth', w, cur, a, 0, PLINTH, GAP, 0.025, 0.6);
      layer('panel', w, cur, a, PLINTH, H, GAP, GAP + SKIN, 5);
      // Sturz über der Öffnung
      layer('panel', w, a, c, op.top, H, GAP, GAP + SKIN, 5);
      if (op.bottom > 0) {
        // Brüstung unter dem Fenster
        layer('plinth', w, a, c, 0, Math.min(PLINTH, op.bottom), GAP, 0.025, 0.6);
        if (op.bottom > PLINTH) layer('panel', w, a, c, PLINTH, op.bottom, GAP, GAP + SKIN, 5);
        // Fensterbank (Aluminium, steht 6 cm vor) und Rahmen außen (Laibung)
        layer('alu', w, a - 0.04, c + 0.04, op.bottom - 0.035, op.bottom, GAP, 0.07);
        layer('frame', w, a - 0.06, a, op.bottom, op.top, GAP, 0.035);
        layer('frame', w, c, c + 0.06, op.bottom, op.top, GAP, 0.035);
        layer('frame', w, a - 0.06, c + 0.06, op.top, op.top + 0.06, GAP, 0.035);
      } else if (op.glass || op.door !== 'none') {
        // Tür / bodentiefes Glas: schlanke Zarge
        layer('frame', w, a - 0.05, a, 0, op.top, GAP, GAP + SKIN);
        layer('frame', w, c, c + 0.05, 0, op.top, GAP, GAP + SKIN);
        layer('frame', w, a - 0.05, c + 0.05, op.top, op.top + 0.05, GAP, 0.03);
      }
      cur = c;
    }
    layer('plinth', w, cur, w.to, 0, PLINTH, GAP, 0.025, 0.6);
    layer('panel', w, cur, w.to, PLINTH, H, GAP, GAP + SKIN, 5);
    // Abschlussprofil unter dem Dachrand
    layer('alu', w, w.from, w.to, H - 0.06, H, GAP, 0.03);
  }

  // ---------- Attika-Abdeckung (Aluminium, steht beidseitig 3 cm über) ----------
  const r = { minX: FOOTPRINT.minX - T, maxX: FOOTPRINT.maxX + T, minZ: FOOTPRINT.minZ - T, maxZ: FOOTPRINT.maxZ + T };
  const at = 0.25;
  const y0 = H + 0.6;
  b.box('alu', r.minX - 0.04, y0, r.minZ - 0.04, r.maxX + 0.04, y0 + 0.04, r.minZ + at + 0.03, 1, true);
  b.box('alu', r.minX - 0.04, y0, r.maxZ - at - 0.03, r.maxX + 0.04, y0 + 0.04, r.maxZ + 0.04, 1, true);
  b.box('alu', r.minX - 0.04, y0, r.minZ + at, r.minX + at + 0.03, y0 + 0.04, r.maxZ - at, 1, true);
  b.box('alu', r.maxX - at - 0.03, y0, r.minZ + at, r.maxX + 0.04, y0 + 0.04, r.maxZ - at, 1, true);
  // Dachaufbauten: Lüftungsgeräte, Dachausstieg, Notüberläufe – Flachdach ist nicht mehr leer
  b.box('zinc', 6.5, H + 0.25, 11.5, 8.6, H + 1.25, 13.0);
  b.box('zinc', 19.5, H + 0.25, 3.0, 21.9, H + 1.45, 4.6);
  b.box('frame', 19.6, H + 1.45, 3.1, 21.8, H + 1.5, 4.5);
  b.box('zinc', 29.0, H + 0.25, 12.0, 30.4, H + 0.95, 13.4);
  b.box('plinth', 2.0, H + 0.25, 13.5, 3.4, H + 0.9, 14.9);
  for (const [x, z] of [[7.55, 12.25], [20.7, 3.8]] as const) b.rod('steel', [x, H + 1.25, z], [x, H + 1.65, z], 0.18, 14);

  // ---------- Regenrinnen (Nord- und Südseite) und Fallrohre ----------
  const gutterY = H + 0.12;
  for (const side of [-1, 1] as const) {
    const zf = side < 0 ? r.minZ : r.maxZ;
    const z0 = side < 0 ? zf - 0.15 : zf;
    const z1 = side < 0 ? zf : zf + 0.15;
    // Süden: über dem Eingang unterbrochen (dort sitzt das Firmenschild), Rinnen enden mit Stirnblech
    const runs: [number, number][] = side < 0 ? [[r.minX, 1.4], [7.6, r.maxX]] : [[r.minX, r.maxX]];
    for (const [x0, x1] of runs) {
      b.box('zinc', x0, gutterY, z0, x1, gutterY + 0.11, z1, 1, true);
      const lip = side < 0 ? z0 : z1 - 0.025;
      b.box('zinc', x0, gutterY + 0.11, lip, x1, gutterY + 0.14, lip + 0.025);
    }
  }
  const pipes: { x: number; z: number; side: -1 | 1; axis: 'x' | 'z' }[] = [
    { x: 0.35, z: r.minZ, side: -1, axis: 'x' },
    { x: 17.0, z: r.minZ, side: -1, axis: 'x' },
    { x: 24.0, z: r.minZ, side: -1, axis: 'x' },
    { x: 35.6, z: r.minZ, side: -1, axis: 'x' },
    { x: 0.35, z: r.maxZ, side: 1, axis: 'x' },
    { x: 13.0, z: r.maxZ, side: 1, axis: 'x' },
    { x: 24.0, z: r.maxZ, side: 1, axis: 'x' },
    { x: 35.6, z: r.maxZ, side: 1, axis: 'x' },
  ];
  for (const p of pipes) {
    const off = 0.09;
    const z = p.z + p.side * off;
    // Rinnenkessel unter der Rinne, Rohr bis knapp über den Boden, Standrohr unten
    b.box('zinc', p.x - 0.09, gutterY - 0.22, Math.min(z - 0.07, z + 0.07), p.x + 0.09, gutterY + 0.02, Math.max(z - 0.07, z + 0.07), 1, true);
    b.rod('zinc', [p.x, gutterY - 0.22, z], [p.x, 0.35, z], 0.045, 12);
    b.rod('zinc', [p.x, 0.35, z], [p.x, 0.12, z + p.side * 0.12], 0.045, 12);
    b.rod('plinth', [p.x, 0.12, z + p.side * 0.12], [p.x, 0.0, z + p.side * 0.14], 0.055, 12);
    for (let y = 0.8; y < gutterY - 0.3; y += 1.0) {
      b.box('frame', p.x - 0.055, y, Math.min(p.z, z + p.side * 0.05), p.x + 0.055, y + 0.03, Math.max(p.z, z + p.side * 0.05));
    }
  }

  // ---------- Wandleuchten (Down-/Uplight-Würfel), nachts an ----------
  const sconces: { a: number; w: WallDef }[] = [];
  const south = (x0: number, x1: number) => ext.find((w) => w.axis === 'x' && w.fixed === FOOTPRINT.minZ && w.from <= x0 && w.to >= x1)!;
  const north = (x0: number, x1: number) => ext.find((w) => w.axis === 'x' && w.fixed === FOOTPRINT.maxZ && w.from <= x0 && w.to >= x1)!;
  // (Schild „P · Firmenfahrzeuge“ hängt bei x 9–10,2 – Leuchte daneben)
  for (const x of [3.3, 5.75, 10.6, 15.0, 20.5, 26.6, 32.1]) sconces.push({ a: x, w: south(x, x) });
  for (const x of [3.9, 7.3, 11.6, 18.0, 28.7, 32.4]) sconces.push({ a: x, w: north(x, x) });
  for (const s of sconces) {
    if (!s.w) continue;
    const y = 2.32;
    layer('lampBody', s.w, s.a - 0.07, s.a + 0.07, y, y + 0.22, GAP, 0.12);
    layer('lampGlow', s.w, s.a - 0.055, s.a + 0.055, y - 0.005, y + 0.005, 0.02, 0.105);
    layer('lampGlow', s.w, s.a - 0.055, s.a + 0.055, y + 0.215, y + 0.225, 0.02, 0.105);
    // Leuchtfenster vorn (opales Glas)
    layer('lampGlow', s.w, s.a - 0.045, s.a + 0.045, y + 0.05, y + 0.17, 0.115, 0.125);
  }

  // ---------- Eingang: Glasvordach, Downlights, Hausnummer ----------
  {
    const z0 = FOOTPRINT.minZ - T - 1.45;
    const z1 = FOOTPRINT.minZ - T - 0.01;
    b.box('glass', 3.05, 2.66, z0, 5.95, 2.69, z1, 1, true);
    b.box('steel', 3.0, 2.6, z0 - 0.04, 6.0, 2.66, z0, 1, true);
    for (const x of [3.0, 5.96]) b.box('steel', x, 2.6, z0, x + 0.04, 2.66, z1, 1, true);
    // Abhängung zur Wand
    for (const x of [3.25, 5.75]) b.rod('steel', [x, 2.68, z0 + 0.05], [x, H - 0.1, z1], 0.012, 8);
    for (const x of [3.8, 5.2]) b.geo('lampGlow', new CylinderGeometry(0.06, 0.06, 0.012, 14), x, 2.595, (z0 + z1) / 2);
  }

  // ---------- Vorplatz: Pflanzkübel, Pollerleuchten, Fahrradständer ----------
  const planters: [number, number][] = [
    [2.9, -0.5],
    [6.08, -0.5],
  ];
  for (const [x, z] of planters) {
    b.box('planter', x - 0.27, 0, z - 0.27, x + 0.27, 0.55, z + 0.27);
    b.box('soil', x - 0.23, 0.5, z - 0.23, x + 0.23, 0.53, z + 0.23);
    const rnd = seeded(Math.round(x * 100));
    for (let i = 0; i < 6; i++) {
      b.geo('shrub', ICO, x + (rnd() - 0.5) * 0.22, 0.75 + rnd() * 0.25, z + (rnd() - 0.5) * 0.22, rnd(), rnd(), 0, 0.18 + rnd() * 0.08, 0.22 + rnd() * 0.12, 0.18 + rnd() * 0.08);
    }
    ctx.collision.add(x - 0.3, x + 0.3, z - 0.3, z + 0.3, 'planter');
  }
  const bollards: [number, number][] = [
    [2.72, -2.3],
    [5.45, -2.38],
  ];
  for (const [x, z] of bollards) {
    b.geo('steel', new CylinderGeometry(0.075, 0.08, 0.7, 14), x, 0.35, z);
    b.geo('lampGlow', new CylinderGeometry(0.07, 0.07, 0.08, 14), x, 0.62, z);
    b.geo('steel', new CylinderGeometry(0.085, 0.085, 0.03, 14), x, 0.715, z);
    ctx.collision.add(x - 0.1, x + 0.1, z - 0.1, z + 0.1, 'bollard');
  }
  // Fahrradständer (Anlehnbügel) westlich des Vorplatzes, drei Fahrräder parallel zu den Bügeln
  const rackZ = -1.45;
  for (let i = 0; i < 4; i++) {
    const x = 0.5 + i * 0.5;
    b.rod('steel', [x, 0, rackZ - 0.3], [x, 0.7, rackZ - 0.3], 0.025);
    b.rod('steel', [x, 0, rackZ + 0.3], [x, 0.7, rackZ + 0.3], 0.025);
    b.rod('steel', [x, 0.7, rackZ - 0.3], [x, 0.7, rackZ + 0.3], 0.025);
  }
  for (let i = 0; i < 3; i++) bicycle(b, 0.62 + i * 0.5, rackZ, i === 1 ? Math.PI : 0, 'bike');
  ctx.collision.add(0.3, 2.05, -2.3, -0.6, 'bikes');

  // ---------- Materialien ----------
  const lampGlow = new MeshStandardMaterial({ color: 0xfff4e0, emissive: new Color(0xffd9a0), emissiveIntensity: 0, roughness: 0.3 });
  const mats: Record<Key, Material> = {
    panel: registerDetail(new MeshStandardMaterial({ map: panelTexture(), color: 0xe6e8ea, roughness: 0.82 }), { normal: 0.5, rough: [0.72, 0.92] }),
    plinth: registerDetail(new MeshStandardMaterial({ map: stoneTexture(), roughness: 0.78 }), { normal: 0.9, rough: [0.6, 0.9] }),
    frame: new MeshStandardMaterial({ color: 0x2c3138, roughness: 0.42, metalness: 0.55 }),
    alu: new MeshStandardMaterial({ color: 0xb6bcc2, roughness: 0.32, metalness: 0.85 }),
    zinc: new MeshStandardMaterial({ color: 0x9ea6ad, roughness: 0.45, metalness: 0.75 }),
    lampBody: new MeshStandardMaterial({ color: 0x24282e, roughness: 0.4, metalness: 0.6 }),
    lampGlow,
    glass: new MeshStandardMaterial({ color: 0xcfe2ee, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false }),
    steel: new MeshStandardMaterial({ color: 0x5d646c, roughness: 0.38, metalness: 0.8 }),
    planter: registerDetail(new MeshStandardMaterial({ map: stoneTexture(), color: 0xb9b4ab, roughness: 0.85 }), { normal: 0.8 }),
    shrub: new MeshStandardMaterial({ color: 0x3e6b34, roughness: 0.85, flatShading: true }),
    soil: new MeshStandardMaterial({ color: 0x3a2b20, roughness: 1 }),
    bike: new MeshStandardMaterial({ color: 0x2b5d8f, roughness: 0.35, metalness: 0.5 }),
    tyre: new MeshStandardMaterial({ color: 0x141518, roughness: 0.9 }),
  };
  b.build(mats, root, (k) => !['glass', 'lampGlow', 'soil'].includes(k));

  // ---------- Firmenschild an der Attika (hinterleuchtet) ----------
  const signTex = signTexture();
  const signMat = new MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: new Color(0xffffff), emissiveIntensity: 0.05, roughness: 0.4 });
  const back = new Mesh(new BoxGeometry(3.74, 0.6, 0.03), mats.frame);
  back.position.set(4.5, H + 0.38, r.minZ - 0.015);
  back.castShadow = true;
  root.add(back);
  const sign = new Mesh(planeGeo(3.7, 0.578), signMat);
  sign.position.set(4.5, H + 0.38, r.minZ - 0.0315);
  sign.rotation.y = Math.PI;
  sign.name = 'facade-sign';
  root.add(sign);
  const numMat = new MeshStandardMaterial({ map: numberTexture(), roughness: 0.5 });
  const num = new Mesh(planeGeo(0.36, 0.18), numMat);
  num.position.set(3.32, 1.75, FOOTPRINT.minZ - T - GAP - SKIN - 0.0015);
  num.rotation.y = Math.PI;
  root.add(num);

  root.updateMatrixWorld(true);
  return {
    root,
    setDaylight: (day) => {
      const night = Math.max(0, 1 - day / 0.7);
      lampGlow.emissiveIntensity = night * 2.6;
      signMat.emissiveIntensity = 0.05 + night * 1.1;
    },
  };
}

// ------------------------------------------------------------------ kleine Bausteine
const ICO = new IcosahedronGeometry(1, 1);
const planeGeo = (w: number, h: number) => new PlaneGeometry(w, h);

/** Fahrrad (Rahmen, Räder, Lenker, Sattel) – Mittelpunkt x/z, Fahrtrichtung rotY */
function bicycle(b: Batch, x: number, z: number, rotY: number, frameKey: Key): void {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  // lokale Achse: vorn = (s, c)
  const at = (f: number, y: number): [number, number, number] => [x + s * f, y, z + c * f];
  for (const f of [-0.52, 0.52]) {
    const [wx, wy, wz] = at(f, 0.34);
    b.geo('tyre', TORUS_WHEEL, wx, wy, wz, 0, rotY + Math.PI / 2, 0);
    b.rod(frameKey, at(f, 0.34), at(f * 0.4, 0.62), 0.016, 6);
  }
  b.rod(frameKey, at(-0.52, 0.34), at(0, 0.34), 0.018, 6);
  b.rod(frameKey, at(0, 0.34), at(-0.2, 0.68), 0.018, 6);
  b.rod(frameKey, at(-0.2, 0.68), at(0.3, 0.66), 0.018, 6);
  b.rod(frameKey, at(0, 0.34), at(0.3, 0.66), 0.018, 6);
  b.rod('steel', at(0.4, 0.62), at(0.43, 0.9), 0.014, 6);
  const [hx, hy, hz] = at(0.43, 0.9);
  b.rod('tyre', [hx - c * 0.24, hy, hz + s * 0.24], [hx + c * 0.24, hy, hz - s * 0.24], 0.016, 6);
  b.rod('steel', at(-0.2, 0.68), at(-0.24, 0.84), 0.013, 6);
  const [sx, sy, sz] = at(-0.24, 0.86);
  b.box('tyre', sx - 0.07, sy - 0.02, sz - 0.07, sx + 0.07, sy + 0.02, sz + 0.07);
}

const TORUS_WHEEL = new TorusGeometry(0.31, 0.022, 6, 22);
