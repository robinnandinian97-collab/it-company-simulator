import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Material,
} from 'three';
import type { WorldContext } from '../WorldContext';
import { canvasTexture, registerDetail, seeded, surfaceTexture, usePhotoTextures } from '../textures';
import {
  BLOCKS,
  CITY_BOUNDS,
  CITY_BUILDINGS,
  CUSTOMER_PLOTS,
  PARK_PATHS,
  ROAD_NODES,
  ROAD_WIDTH,
  SIDEWALK,
  STREETS_X,
  STREETS_Z,
  STREET_LIGHTS,
  STREET_SIGNS,
  CURB_HEIGHT,
  type CityBuilding,
  type CustomerPlot,
  type Rect,
} from '@/data/city';
import { COMPANY_GROUNDS, FOOTPRINT } from '@/data/building';
import { H, WALL_T } from '../layout';
import { cityColliders, OUTBUILDING, signPosts } from '../outdoor';
import { BACKGROUND_BUILDINGS } from '../streetFurniture';

/**
 * BEGEHBARE STADT (Außenwelt, Integrationsschritt A1).
 *
 * Gebaut aus denselben Weltdaten wie die Godot-Welt (`src/data/city.ts`, `building.ts`): Straßennetz mit Gehwegen,
 * Mittellinien und Zebrastreifen, 116 Stadtgebäude nach Typ (Wohnhaus mit Satteldach, Mehrfamilienhaus,
 * Geschäfts-/Bürohaus, Halle), die acht Kundengrundstücke (Gebäude, Stellplätze, Eingang, Schild), Bäume, Laternen
 * und Straßenschilder. Das Firmengebäude der Web-Version steht unverändert an seiner Stelle (gleiche Koordinaten).
 *
 * Leistung: Alle statischen Flächen werden je Material und 100-m-Kachel zu einem Mesh zusammengefasst (Kacheln
 * außerhalb der Sichtweite fallen durch das Frustum-Culling weg). Bäume und Laternen sind instanziert. Farben der
 * Gebäude stecken in Vertexfarben, damit je Fassadentyp ein Material genügt. Kollision: Gebäude, Bäume, Laternen und
 * Schilder als statische Boxen im Raster der CollisionWorld.
 */
export interface CityHandle {
  root: Group;
  /** Tageslicht 0 (Nacht) … 1 (Tag): Laternen leuchten nachts */
  setDaylight(day: number): void;
  /** Kennzahlen für Tests/Diagnose */
  readonly stats: { meshes: number; triangles: number; colliders: number };
}

/** Kachelgröße der Zusammenfassung (Grafik-Update: 200 m statt 100 m – ein Viertel der Draw Calls) */
const TILE = 200;
/** Oberkante der Gehwege (nur optisch erhöht – der Spieler bewegt sich auf Höhe 0) */
const CURB = CURB_HEIGHT;
const GROUND_Y = -0.04;

type Rgb = [number, number, number];
type MatKey = 'grass' | 'asphalt' | 'paving' | 'marking' | 'wohn' | 'laden' | 'buero' | 'halle' | 'plain' | 'roofFlat' | 'roofTile' | 'glass' | 'metal' | 'signs' | 'plates';
const WHITE: Rgb = [1, 1, 1];

const hex = (c: string): Rgb => {
  const col = new Color(c);
  return [col.r, col.g, col.b];
};

// ------------------------------------------------------------------ Geometrie-Sammler
interface Bucket {
  mat: MatKey;
  p: number[];
  n: number[];
  uv: number[];
  c: number[];
  /** Hintergrundbebauung: ein Mesh je Material, ohne Schatten */
  bg?: boolean;
}

class Mesher {
  readonly buckets = new Map<string, Bucket>();
  /** true: Teile gehören zur Hintergrundbebauung (nicht gekachelt, kein Schattenwurf) */
  background = false;

  private bucket(mat: MatKey, x: number, z: number): Bucket {
    const key = mat === 'grass' ? 'grass' : this.background ? `${mat}|bg` : `${mat}|${Math.floor(x / TILE)}|${Math.floor(z / TILE)}`;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { mat, p: [], n: [], uv: [], c: [], bg: this.background }));
    return b;
  }

  /** Viereck v0..v3 gegen den Uhrzeigersinn (von der Normalenseite gesehen) */
  quad(mat: MatKey, v: [number, number, number][], uv: [number, number][], color: Rgb = WHITE): void {
    this.tri(mat, [v[0], v[1], v[2]], [uv[0], uv[1], uv[2]], color);
    this.tri(mat, [v[0], v[2], v[3]], [uv[0], uv[2], uv[3]], color);
  }

  tri(mat: MatKey, v: [number, number, number][], uv: [number, number][], color: Rgb = WHITE): void {
    const cx = (v[0][0] + v[1][0] + v[2][0]) / 3;
    const cz = (v[0][2] + v[1][2] + v[2][2]) / 3;
    const b = this.bucket(mat, cx, cz);
    const e1 = new Vector3(v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]);
    const e2 = new Vector3(v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]);
    const nrm = e1.cross(e2).normalize();
    for (let i = 0; i < 3; i++) {
      b.p.push(v[i][0], v[i][1], v[i][2]);
      b.n.push(nrm.x, nrm.y, nrm.z);
      b.uv.push(uv[i][0], uv[i][1]);
      b.c.push(color[0], color[1], color[2]);
    }
  }

  /** Waagerechte Fläche (nach oben) mit Welt-UVs */
  flat(mat: MatKey, r: Rect, y: number, scale: number, color: Rgb = WHITE): void {
    const u = (x: number) => x / scale;
    const w = (z: number) => -z / scale;
    this.quad(
      mat,
      [
        [r.minX, y, r.maxZ],
        [r.maxX, y, r.maxZ],
        [r.maxX, y, r.minZ],
        [r.minX, y, r.minZ],
      ],
      [
        [u(r.minX), w(r.maxZ)],
        [u(r.maxX), w(r.maxZ)],
        [u(r.maxX), w(r.minZ)],
        [u(r.minX), w(r.minZ)],
      ],
      color,
    );
  }

  /**
   * Quader ohne Unterseite. Seiten-UV: waagerecht in Feldern von ≈ `bay` m (ganzzahlige Anzahl je Seite, damit
   * Fenster nie angeschnitten werden), senkrecht `(y − minY) / sv`. Oberseite mit Welt-UVs (`topScale`).
   */
  box(
    mat: MatKey,
    r: Rect,
    minY: number,
    maxY: number,
    o: { bay?: number; sv?: number; color?: Rgb; top?: MatKey | null; topScale?: number; topColor?: Rgb; sides?: boolean } = {},
  ): void {
    const color = o.color ?? WHITE;
    const sv = o.sv ?? maxY - minY;
    const v0 = 0;
    const v1 = (maxY - minY) / sv;
    const bays = (len: number) => (o.bay ? Math.max(1, Math.round(len / o.bay)) : len);
    if (o.sides !== false) {
      const w = r.maxX - r.minX;
      const d = r.maxZ - r.minZ;
      // +Z (Blick von Süden nach Norden … Seite zeigt nach +Z), rechts = +X
      this.quad(mat, [[r.minX, minY, r.maxZ], [r.maxX, minY, r.maxZ], [r.maxX, maxY, r.maxZ], [r.minX, maxY, r.maxZ]], [[0, v0], [bays(w), v0], [bays(w), v1], [0, v1]], color);
      // −Z, rechts = −X
      this.quad(mat, [[r.maxX, minY, r.minZ], [r.minX, minY, r.minZ], [r.minX, maxY, r.minZ], [r.maxX, maxY, r.minZ]], [[0, v0], [bays(w), v0], [bays(w), v1], [0, v1]], color);
      // +X, rechts = −Z
      this.quad(mat, [[r.maxX, minY, r.maxZ], [r.maxX, minY, r.minZ], [r.maxX, maxY, r.minZ], [r.maxX, maxY, r.maxZ]], [[0, v0], [bays(d), v0], [bays(d), v1], [0, v1]], color);
      // −X, rechts = +Z
      this.quad(mat, [[r.minX, minY, r.minZ], [r.minX, minY, r.maxZ], [r.minX, maxY, r.maxZ], [r.minX, maxY, r.minZ]], [[0, v0], [bays(d), v0], [bays(d), v1], [0, v1]], color);
    }
    if (o.top !== null) this.flat(o.top ?? mat, r, maxY, o.topScale ?? 2, o.topColor ?? color);
  }

  /** Satteldach mit Giebelwänden; First entlang der längeren Seite */
  gable(r: Rect, eave: number, wallColor: Rgb, roofColor: Rgb): void {
    const alongX = r.maxX - r.minX >= r.maxZ - r.minZ;
    const ov = 0.4;
    const span = alongX ? r.maxZ - r.minZ : r.maxX - r.minX;
    const rise = span * 0.38;
    const top = eave + rise;
    if (alongX) {
      const zc = (r.minZ + r.maxZ) / 2;
      const x0 = r.minX - ov;
      const x1 = r.maxX + ov;
      const zs = r.minZ - ov;
      const zn = r.maxZ + ov;
      const ys = eave - ov * (rise / (span / 2));
      const len = Math.hypot(span / 2 + ov, rise + (eave - ys));
      // Dachflächen (Süd, Nord)
      this.quad('roofTile', [[x1, ys, zs], [x0, ys, zs], [x0, top, zc], [x1, top, zc]], [[0, 0], [(x1 - x0) / 2, 0], [(x1 - x0) / 2, len / 2], [0, len / 2]], roofColor);
      this.quad('roofTile', [[x0, ys, zn], [x1, ys, zn], [x1, top, zc], [x0, top, zc]], [[0, 0], [(x1 - x0) / 2, 0], [(x1 - x0) / 2, len / 2], [0, len / 2]], roofColor);
      // Giebel (West, Ost)
      this.tri('plain', [[r.minX, eave, r.minZ], [r.minX, eave, r.maxZ], [r.minX, top, zc]], [[0, 0], [span / 3, 0], [span / 6, rise / 3]], wallColor);
      this.tri('plain', [[r.maxX, eave, r.maxZ], [r.maxX, eave, r.minZ], [r.maxX, top, zc]], [[0, 0], [span / 3, 0], [span / 6, rise / 3]], wallColor);
    } else {
      const xc = (r.minX + r.maxX) / 2;
      const z0 = r.minZ - ov;
      const z1 = r.maxZ + ov;
      const xw = r.minX - ov;
      const xe = r.maxX + ov;
      const ys = eave - ov * (rise / (span / 2));
      const len = Math.hypot(span / 2 + ov, rise + (eave - ys));
      this.quad('roofTile', [[xw, ys, z0], [xw, ys, z1], [xc, top, z1], [xc, top, z0]], [[0, 0], [(z1 - z0) / 2, 0], [(z1 - z0) / 2, len / 2], [0, len / 2]], roofColor);
      this.quad('roofTile', [[xe, ys, z1], [xe, ys, z0], [xc, top, z0], [xc, top, z1]], [[0, 0], [(z1 - z0) / 2, 0], [(z1 - z0) / 2, len / 2], [0, len / 2]], roofColor);
      this.tri('plain', [[r.maxX, eave, r.minZ], [r.minX, eave, r.minZ], [xc, top, r.minZ]], [[0, 0], [span / 3, 0], [span / 6, rise / 3]], wallColor);
      this.tri('plain', [[r.minX, eave, r.maxZ], [r.maxX, eave, r.maxZ], [xc, top, r.maxZ]], [[0, 0], [span / 3, 0], [span / 6, rise / 3]], wallColor);
    }
  }

  /** Senkrechte, beidseitig sichtbare Tafel (Schild); Mittelpunkt, Breite, Höhe, Drehung um Y, UV-Rechteck */
  plate(mat: MatKey, cx: number, cy: number, cz: number, w: number, h: number, rotY: number, uv: [number, number, number, number], twoSided = true): void {
    const ax = Math.cos(rotY);
    const az = -Math.sin(rotY);
    // Normale der Vorderseite: (sin rotY, 0, cos rotY) – wie eine um rotY gedrehte PlaneGeometry
    const nx = Math.sin(rotY) * 0.006;
    const nz = Math.cos(rotY) * 0.006;
    const [u0, v0, u1, v1] = uv;
    const p = (s: number, t: number, side: number): [number, number, number] => [cx + ax * s + nx * side, cy + t, cz + az * s + nz * side];
    this.quad(mat, [p(-w / 2, -h / 2, 1), p(w / 2, -h / 2, 1), p(w / 2, h / 2, 1), p(-w / 2, h / 2, 1)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    if (twoSided) this.quad(mat, [p(w / 2, -h / 2, -1), p(-w / 2, -h / 2, -1), p(-w / 2, h / 2, -1), p(w / 2, h / 2, -1)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  }
}

// ------------------------------------------------------------------ Texturen
function noiseFill(c: CanvasRenderingContext2D, w: number, h: number, base: string, seed: number, n: number, amp: number): void {
  c.fillStyle = base;
  c.fillRect(0, 0, w, h);
  const rnd = seeded(seed);
  for (let i = 0; i < n; i++) {
    const v = rnd();
    c.fillStyle = v > 0.5 ? `rgba(255,255,255,${amp * rnd()})` : `rgba(0,0,0,${amp * rnd()})`;
    const s = 1 + rnd() * 3;
    c.fillRect(rnd() * w, rnd() * h, s, s);
  }
}

/** Rasen: Grundton mit Flecken (trockener/satter), darüber viele kurze Halmstriche und einzelne Kleeblüten */
const grassTex = () =>
  surfaceTexture(512, 512, (c, w, h) => {
    noiseFill(c, w, h, '#58773a', 11, 9000, 0.14);
    const rnd = seeded(12);
    for (let i = 0; i < 70; i++) {
      const dry = rnd() > 0.6;
      c.fillStyle = dry ? 'rgba(128,128,60,0.16)' : `rgba(${rnd() > 0.5 ? '62,98,40' : '84,116,48'},0.22)`;
      c.beginPath();
      c.ellipse(rnd() * w, rnd() * h, 14 + rnd() * 50, 10 + rnd() * 34, rnd() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < 14000; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const g = 70 + Math.round(rnd() * 70);
      c.strokeStyle = `rgba(${Math.round(g * 0.62)},${g + 20},${Math.round(g * 0.45)},${0.35 + rnd() * 0.35})`;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (rnd() - 0.5) * 3, y - 2 - rnd() * 4);
      c.stroke();
    }
    for (let i = 0; i < 120; i++) {
      c.fillStyle = rnd() > 0.3 ? 'rgba(245,245,235,0.85)' : 'rgba(240,210,60,0.85)';
      c.beginPath();
      c.arc(rnd() * w, rnd() * h, 1.2 + rnd(), 0, Math.PI * 2);
      c.fill();
    }
  });
/** Asphalt: Gesteinskörnung, ausgebesserte Flicken, feine Risse und leicht dunklere Fahrspuren */
const asphaltTex = () =>
  surfaceTexture(512, 512, (c, w, h) => {
    noiseFill(c, w, h, '#45484d', 21, 26000, 0.2);
    const rnd = seeded(22);
    for (let i = 0; i < 4; i++) {
      c.fillStyle = `rgba(${rnd() > 0.5 ? '34,36,39' : '66,68,72'},0.13)`;
      const x = rnd() * w;
      const y = rnd() * h;
      c.fillRect(x, y, 40 + rnd() * 90, 30 + rnd() * 60);
    }
    c.strokeStyle = 'rgba(20,21,23,0.55)';
    for (let i = 0; i < 12; i++) {
      c.lineWidth = 0.8 + rnd();
      let x = rnd() * w;
      let y = rnd() * h;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rnd() - 0.5) * 40;
        y += (rnd() - 0.5) * 40;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    for (let i = 0; i < 400; i++) {
      c.fillStyle = 'rgba(210,210,205,0.25)';
      c.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
  });
const pavingTex = () =>
  surfaceTexture(256, 256, (c, w, h) => {
    noiseFill(c, w, h, '#a3a19b', 31, 2500, 0.12);
    c.strokeStyle = 'rgba(60,58,55,0.55)';
    c.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      c.beginPath();
      c.moveTo((i * w) / 4, 0);
      c.lineTo((i * w) / 4, h);
      c.stroke();
      c.beginPath();
      c.moveTo(0, (i * h) / 4);
      c.lineTo(w, (i * h) / 4);
      c.stroke();
    }
  });
/** Fassade: ein Feld = 3 m breit × 1 Geschoss hoch; die Wandfarbe kommt aus den Vertexfarben (Textur hell) */
/** Fassade: ein Feld = 3 m breit × 1 Geschoss hoch; die Wandfarbe kommt aus den Vertexfarben (Textur hell). */
type FacadeKind = 'wohn' | 'laden' | 'buero' | 'halle';
/** Fenster eines Feldes (relativ 0…1): x, y, Breite, Höhe – für Farb- und Leuchttextur gleich */
function windowsOf(kind: FacadeKind): [number, number, number, number][] {
  if (kind === 'halle') return [];
  if (kind === 'buero') return [0, 1, 2].map((i) => [i / 3 + 0.01, 0.18, 1 / 3 - 0.02, 0.46] as [number, number, number, number]);
  const ww = kind === 'laden' ? 0.62 : 0.42;
  const wh = kind === 'laden' ? 0.5 : 0.44;
  return [[(1 - ww) / 2, 0.2, ww, wh]];
}
/** Wiederholung der Fassadentexturen: 4 × 4 Felder je Textur (Fenster leuchten nachts unterschiedlich) */
const TILES = 4;
function drawBay(c: CanvasRenderingContext2D, kind: FacadeKind, x: number, y: number, w: number, h: number): void {
  if (kind === 'halle') {
    for (let k = 0; k < w; k += 16) {
      c.fillStyle = 'rgba(0,0,0,0.13)';
      c.fillRect(x + k, y, 5, h);
      c.fillStyle = 'rgba(255,255,255,0.16)';
      c.fillRect(x + k + 6, y, 3, h);
    }
    c.fillStyle = '#5d7184';
    c.fillRect(x, y + h * 0.08, w, h * 0.1);
    return;
  }
  const glass = c.createLinearGradient(0, y, 0, y + h);
  glass.addColorStop(0, '#9fb6c9');
  glass.addColorStop(0.5, '#41586d');
  glass.addColorStop(1, '#27394a');
  if (kind === 'buero') {
    c.fillStyle = glass;
    c.fillRect(x, y + h * 0.18, w, h * 0.48);
    c.fillStyle = '#4b535b';
    for (let k = 0; k < 3; k++) c.fillRect(x + (k * w) / 3, y + h * 0.18, 5, h * 0.48);
    c.fillRect(x, y + h * 0.64, w, 5);
    return;
  }
  const [wx, wy, ww, wh] = windowsOf(kind)[0];
  const x0 = x + wx * w;
  const y0 = y + wy * h;
  c.fillStyle = 'rgba(0,0,0,0.25)';
  c.fillRect(x0 - 5, y0 - 5, ww * w + 10, wh * h + 10);
  c.fillStyle = glass;
  c.fillRect(x0, y0, ww * w, wh * h);
  c.fillStyle = '#e9e9e9';
  c.fillRect(x0 + (ww * w) / 2 - 3, y0, 6, wh * h);
  c.fillRect(x0 - 8, y0 + wh * h, ww * w + 16, 7);
}
const facadeTex = (kind: FacadeKind) => {
  const n = kind === 'halle' ? 1 : TILES;
  const t = surfaceTexture(256 * n, 256 * n, (c, w, h) => {
    noiseFill(c, w, h, kind === 'halle' ? '#dcdcdc' : '#f2f2f2', kind.length * 7, 1800 * n * n, 0.08);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) drawBay(c, kind, (i * w) / n, (j * h) / n, w / n, h / n);
  });
  t.repeat.set(1 / n, 1 / n);
  return t;
};
/** Leuchttextur: nachts erleuchtete Fenster (≈ 45 %, warmes bis kühles Licht, je Feld zufällig) */
const facadeGlow = (kind: FacadeKind) => {
  const t = canvasTexture(128 * TILES, 128 * TILES, (c, w, h) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(kind.length * 131 + 7);
    const bw = w / TILES;
    const bh = h / TILES;
    for (let i = 0; i < TILES; i++)
      for (let j = 0; j < TILES; j++)
        for (const [wx, wy, ww, wh] of windowsOf(kind)) {
          if (rnd() > 0.45) continue;
          const warm = rnd();
          c.fillStyle = warm < 0.7 ? `rgb(255,${200 + Math.round(rnd() * 30)},${130 + Math.round(rnd() * 40)})` : 'rgb(200,220,255)';
          c.globalAlpha = 0.55 + rnd() * 0.45;
          c.fillRect(i * bw + wx * bw, j * bh + wy * bh, ww * bw, wh * bh);
          c.globalAlpha = 1;
        }
  });
  t.repeat.set(1 / TILES, 1 / TILES);
  return t;
};
const plainTex = () => surfaceTexture(128, 128, (c, w, h) => noiseFill(c, w, h, '#f0f0f0', 41, 900, 0.08));
const roofTileTex = () =>
  surfaceTexture(256, 256, (c, w, h) => {
    noiseFill(c, w, h, '#e0e0e0', 51, 1500, 0.1);
    for (let y = 0; y < h; y += 32) {
      c.fillStyle = 'rgba(0,0,0,0.28)';
      c.fillRect(0, y + 26, w, 6);
      for (let x = (y / 32) % 2 ? 16 : 0; x < w; x += 32) {
        c.fillStyle = 'rgba(0,0,0,0.12)';
        c.fillRect(x, y, 3, 28);
      }
    }
  });

// ------------------------------------------------------------------ Farben
const WALL_COLORS = ['#e9e1d3', '#d8c7ad', '#c9d2d8', '#e4cfbf', '#d2d8c4', '#bcc4cc', '#efe8da', '#d6bba1'].map(hex);
const HALL_COLORS = ['#9aa3ab', '#b7bcc0', '#8796a3', '#a9a395', '#c2c6c9', '#7f8b96', '#b0a99c', '#98a1a8'].map(hex);
const ROOF_COLORS = ['#8c3b2a', '#6e3a2c', '#5b5f66', '#7a4634'].map(hex);
const TEMPLATE_STYLE: Record<CustomerPlot['template'], { mat: MatKey; color: Rgb }> = {
  buero: { mat: 'buero', color: hex('#cfd8de') },
  laden: { mat: 'laden', color: hex('#efe3cf') },
  lager: { mat: 'halle', color: hex('#8c99a6') },
  firmensitz: { mat: 'buero', color: hex('#b9c6d1') },
};

export function buildCity(ctx: WorldContext): CityHandle {
  const { collision } = ctx;
  const root = new Group();
  root.name = 'city';
  // Eigenes Kachel-Batching – das statische Batching der Welt würde sonst alles zu einem riesigen Mesh verschmelzen
  root.userData.noBatch = true;
  ctx.scene.add(root);
  const m = new Mesher();

  // ---------------------------------------------------------------- Boden (über die Stadtgrenze hinaus bis unter die Hintergrundbebauung)
  m.flat('grass', { minX: CITY_BOUNDS.minX - 160, maxX: CITY_BOUNDS.maxX + 160, minZ: CITY_BOUNDS.minZ - 160, maxZ: CITY_BOUNDS.maxZ + 160 }, GROUND_Y, 6);

  // ---------------------------------------------------------------- Straßen
  const half = ROAD_WIDTH / 2;
  const zs = STREETS_Z.map((s) => s.z);
  const xs = STREETS_X.map((s) => s.x);
  const minZ = zs[0];
  const maxZ = zs.at(-1)!;
  const minX = xs[0];
  const maxX = xs.at(-1)!;
  // Nord-Süd-Straßen durchgehend (inkl. Kreuzungsflächen), Ost-West-Straßen zwischen den Kreuzungen
  for (const x of xs) m.flat('asphalt', { minX: x - half, maxX: x + half, minZ: minZ - half, maxZ: maxZ + half }, 0, 6);
  for (const z of zs) for (let i = 0; i + 1 < xs.length; i++) m.flat('asphalt', { minX: xs[i] + half, maxX: xs[i + 1] - half, minZ: z - half, maxZ: z + half }, 0, 6);

  // Markierungen: gestrichelte Mittellinie, Haltelinien, Zebrastreifen vor jeder Kreuzung
  const MY = 0.012;
  const zebraLen = 3;
  const gap = half + zebraLen + 0.6; // Abstand Kreuzungsmitte → Beginn der Mittellinie
  const dashes = (axis: 'x' | 'z', fixed: number, from: number, to: number) => {
    for (let s = from + gap; s + 3 <= to - gap; s += 6) {
      const r = axis === 'x' ? { minX: s, maxX: s + 3, minZ: fixed - 0.07, maxZ: fixed + 0.07 } : { minX: fixed - 0.07, maxX: fixed + 0.07, minZ: s, maxZ: s + 3 };
      m.flat('marking', r, MY, 1);
    }
  };
  for (const x of xs) for (let j = 0; j + 1 < zs.length; j++) dashes('z', x, zs[j], zs[j + 1]);
  for (const z of zs) for (let i = 0; i + 1 < xs.length; i++) dashes('x', z, xs[i], xs[i + 1]);
  for (const n of ROAD_NODES) {
    const arms: [number, number][] = [];
    if (n.x > minX) arms.push([-1, 0]);
    if (n.x < maxX) arms.push([1, 0]);
    if (n.z > minZ) arms.push([0, -1]);
    if (n.z < maxZ) arms.push([0, 1]);
    for (const [dx, dz] of arms) {
      const s0 = half + 0.4; // Zebrastreifen beginnt am Rand der Kreuzungsfläche
      for (let k = -half + 0.5; k + 0.5 <= half - 0.4; k += 1) {
        // Streifen 0,5 m breit, 3 m lang in Fahrtrichtung
        if (dx) {
          const x0 = n.x + dx * s0;
          const x1 = n.x + dx * (s0 + zebraLen);
          m.flat('marking', { minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: n.z + k, maxZ: n.z + k + 0.5 }, MY, 1);
        } else {
          const z0 = n.z + dz * s0;
          const z1 = n.z + dz * (s0 + zebraLen);
          m.flat('marking', { minX: n.x + k, maxX: n.x + k + 0.5, minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) }, MY, 1);
        }
      }
    }
  }

  // ---------------------------------------------------------------- Gehwege (Ring um jeden Block + äußerer Rand)
  const drive = COMPANY_GROUNDS.driveway;
  const walkway = (r: Rect) => {
    // Firmeneinfahrt: abgesenkter Bordstein, Asphalt statt Gehweg
    if (r.minZ < drive.maxZ && r.maxZ > drive.minZ && r.maxX > drive.minX && r.minX < drive.maxX && r.maxZ - r.minZ <= SIDEWALK + 0.01) {
      if (r.minX < drive.minX) m.box('paving', { ...r, maxX: drive.minX }, GROUND_Y, CURB, { sv: 1, topScale: 2 });
      if (r.maxX > drive.maxX) m.box('paving', { ...r, minX: drive.maxX }, GROUND_Y, CURB, { sv: 1, topScale: 2 });
      return;
    }
    m.box('paving', r, GROUND_Y, CURB, { sv: 1, topScale: 2 });
  };
  for (const b of BLOCKS) {
    const r = b.rect;
    const o = SIDEWALK;
    walkway({ minX: r.minX - o, maxX: r.maxX + o, minZ: r.minZ - o, maxZ: r.minZ });
    walkway({ minX: r.minX - o, maxX: r.maxX + o, minZ: r.maxZ, maxZ: r.maxZ + o });
    walkway({ minX: r.minX - o, maxX: r.minX, minZ: r.minZ, maxZ: r.maxZ });
    walkway({ minX: r.maxX, maxX: r.maxX + o, minZ: r.minZ, maxZ: r.maxZ });
  }
  {
    const o = half + SIDEWALK;
    const outer: Rect = { minX: minX - o, maxX: maxX + o, minZ: minZ - o, maxZ: maxZ + o };
    walkway({ minX: outer.minX, maxX: outer.maxX, minZ: outer.minZ, maxZ: outer.minZ + SIDEWALK });
    walkway({ minX: outer.minX, maxX: outer.maxX, minZ: outer.maxZ - SIDEWALK, maxZ: outer.maxZ });
    walkway({ minX: outer.minX, maxX: outer.minX + SIDEWALK, minZ: outer.minZ + SIDEWALK, maxZ: outer.maxZ - SIDEWALK });
    walkway({ minX: outer.maxX - SIDEWALK, maxX: outer.maxX, minZ: outer.minZ + SIDEWALK, maxZ: outer.maxZ - SIDEWALK });
  }
  // Firmeneinfahrt vom Parkplatz bis zur Fahrbahn
  // (bis zum Fahrbahnrand der Gewerbestraße; endet vor dem Asphalt des Firmenparkplatzes, z = −3,55)
  const gewerbe = STREETS_Z.find((s) => s.name === 'Gewerbestraße')!.z;
  m.flat('asphalt', { minX: drive.minX, maxX: drive.maxX, minZ: gewerbe + half, maxZ: COMPANY_GROUNDS.lot.minZ - 0.15 }, 0, 6); // Asphaltfläche des Parkplatzes (field.ts) reicht bis −3,55
  // Parkwege
  for (const p of PARK_PATHS) m.flat('paving', p, 0.015, 2, hex('#cfc6b4'));

  // ---------------------------------------------------------------- Stadtgebäude
  const building = (b: CityBuilding, mat: MatKey, wall: Rgb) => {
    const flatRoof = !b.gable;
    const roofCol = flatRoof ? hex('#6b6e72') : ROOF_COLORS[b.color % ROOF_COLORS.length];
    if (mat === 'halle') m.box('halle', b.rect, 0, b.height, { bay: 4, sv: b.height, color: wall, top: 'roofFlat', topScale: 4, topColor: roofCol });
    else m.box(mat, b.rect, 0, b.height, { bay: 3, sv: 3, color: wall, top: flatRoof ? 'roofFlat' : null, topScale: 4, topColor: roofCol });
    if (b.gable) m.gable(b.rect, b.height, wall, roofCol);
    else {
      // Attika (Dachrand) als schmaler Kranz
      const r = b.rect;
      const t = 0.25;
      const y0 = b.height;
      const y1 = b.height + 0.45;
      for (const e of [
        { minX: r.minX - 0.05, maxX: r.maxX + 0.05, minZ: r.minZ - 0.05, maxZ: r.minZ + t },
        { minX: r.minX - 0.05, maxX: r.maxX + 0.05, minZ: r.maxZ - t, maxZ: r.maxZ + 0.05 },
        { minX: r.minX - 0.05, maxX: r.minX + t, minZ: r.minZ + t, maxZ: r.maxZ - t },
        { minX: r.maxX - t, maxX: r.maxX + 0.05, minZ: r.minZ + t, maxZ: r.maxZ - t },
      ])
        m.box('plain', e, y0, y1, { color: mat === 'halle' ? hex('#70777e') : hex('#8a8d91') });
    }
  };
  for (const b of CITY_BUILDINGS) {
    const mat: MatKey = b.type === 'halle' ? 'halle' : b.type === 'buerohaus' ? 'buero' : b.type === 'geschaeftshaus' ? 'laden' : 'wohn';
    const wall = (b.type === 'halle' ? HALL_COLORS : WALL_COLORS)[b.color % 8];
    building(b, mat, wall);
  }
  // Hintergrundbebauung außerhalb der Stadtgrenze (nicht begehbar, im Dunst): die Stadt endet nicht an einer Wiese.
  // Eigene Sammel-Meshes ohne Schatten (liegen außerhalb des Schattenbereichs)
  m.background = true;
  BACKGROUND_BUILDINGS.forEach((bg, i) => {
    const mat: MatKey = bg.style === 'halle' ? 'halle' : bg.style === 'buero' ? 'buero' : 'wohn';
    const wall = (bg.style === 'halle' ? HALL_COLORS : WALL_COLORS)[bg.color % 8];
    building({ id: `bg-${i}`, type: bg.style === 'halle' ? 'halle' : bg.style === 'buero' ? 'buerohaus' : 'mehrfamilienhaus', rect: bg.rect, floors: Math.round(bg.height / 3), height: bg.height, gable: false, color: bg.color, front: 'n' }, mat, wall);
  });
  m.background = false;

  // ---------------------------------------------------------------- Kundengrundstücke
  CUSTOMER_PLOTS.forEach((p, i) => {
    const style = TEMPLATE_STYLE[p.template];
    // Hof/Stellplätze
    m.flat('asphalt', p.rect, 0.01, 6);
    building(p.building, style.mat, style.color);
    // Stellplatzmarkierung: Linien zwischen den Plätzen (Fahrzeugfront zeigt zum Gebäude)
    const sp = p.parking;
    const dir = { x: sp[0].dirX, z: sp[0].dirZ };
    const across = { x: dir.z === 0 ? 0 : 1, z: dir.z === 0 ? 1 : 0 };
    for (let k = 0; k <= sp.length; k++) {
      const c = k < sp.length ? sp[k] : sp[k - 1];
      const off = k < sp.length ? -1.6 : 1.6;
      const cx = c.x + across.x * off;
      const cz = c.z + across.z * off;
      const hl = 2.5;
      const r = dir.z === 0 ? { minX: cx - hl, maxX: cx + hl, minZ: cz - 0.06, maxZ: cz + 0.06 } : { minX: cx - 0.06, maxX: cx + 0.06, minZ: cz - hl, maxZ: cz + hl };
      m.flat('marking', r, 0.022, 1);
    }
    // Eingang: Glastür mit Vordach an der Straßenseite
    const out = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[p.building.front] as [number, number];
    const e = p.entrance;
    const rotY = Math.atan2(out[0], out[1]);
    m.plate('glass', e.x + out[0] * 0.03, 1.15, e.z + out[1] * 0.03, 1.8, 2.3, rotY, [0, 0, 1, 1], false);
    const cw = 3;
    const cd = 1.4;
    const canopy: Rect =
      out[0] === 0
        ? { minX: e.x - cw / 2, maxX: e.x + cw / 2, minZ: Math.min(e.z, e.z + out[1] * cd), maxZ: Math.max(e.z, e.z + out[1] * cd) }
        : { minX: Math.min(e.x, e.x + out[0] * cd), maxX: Math.max(e.x, e.x + out[0] * cd), minZ: e.z - cw / 2, maxZ: e.z + cw / 2 };
    m.box('metal', canopy, 2.6, 2.75, { color: hex('#3b4652') });
    // Firmenschild an der Zufahrt (Atlaszeile i)
    const sg = p.sign;
    const v0 = 1 - (i + 1) / CUSTOMER_PLOTS.length;
    const v1 = 1 - i / CUSTOMER_PLOTS.length;
    m.plate('signs', sg.x, 1.9, sg.z, 2.6, 0.62, sg.rotY, [0, v0, 1, v1]);
    for (const { x: px, z: pz } of signPosts(sg)) m.box('metal', { minX: px - 0.05, maxX: px + 0.05, minZ: pz - 0.05, maxZ: pz + 0.05 }, 0, 2.2, { color: hex('#59626b') });
  });

  // ---------------------------------------------------------------- Straßenschilder (Atlas: eine Zeile je Straße)
  const streetNames = [...STREETS_X.map((s) => s.name), ...STREETS_Z.map((s) => s.name)];
  for (const s of STREET_SIGNS) {
    m.box('metal', { minX: s.x - 0.04, maxX: s.x + 0.04, minZ: s.z - 0.04, maxZ: s.z + 0.04 }, 0, 3.0, { color: hex('#5b636b') });
    s.names.forEach((name, k) => {
      const row = streetNames.indexOf(name);
      const v0 = 1 - (row + 1) / streetNames.length;
      const v1 = 1 - row / streetNames.length;
      // erste Tafel: Nord-Süd-Straße (Tafel parallel zur Straße, Normale ±X); zweite: Ost-West-Straße
      const rotY = k === 0 ? Math.PI / 2 : 0;
      const ox = k === 0 ? 0 : -0.75;
      const oz = k === 0 ? -0.75 : 0;
      m.plate('plates', s.x + ox, 2.75 - k * 0.32, s.z + oz, 1.4, 0.28, rotY, [0, v0, 1, v1]);
    });
  }

  // ---------------------------------------------------------------- Firmengebäude außen: Flachdach mit Attika
  {
    const r = { minX: FOOTPRINT.minX - WALL_T / 2, maxX: FOOTPRINT.maxX + WALL_T / 2, minZ: FOOTPRINT.minZ - WALL_T / 2, maxZ: FOOTPRINT.maxZ + WALL_T / 2 };
    m.box('roofFlat', r, H, H + 0.25, { sides: true, sv: 1, color: hex('#8b9097'), topScale: 4 });
    const t = 0.25;
    for (const e of [
      { minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.minZ + t },
      { minX: r.minX, maxX: r.maxX, minZ: r.maxZ - t, maxZ: r.maxZ },
      { minX: r.minX, maxX: r.minX + t, minZ: r.minZ + t, maxZ: r.maxZ - t },
      { minX: r.maxX - t, maxX: r.maxX, minZ: r.minZ + t, maxZ: r.maxZ - t },
    ])
      m.box('plain', e, H + 0.25, H + 0.6, { color: hex('#d9dadb') });
  }
  // Nebengebäude über dem Keller (der Keller ist eine eigene Fläche auf Bodenhöhe, siehe rooms/basement.ts):
  // eine geschlossene Hülle bündig vor den Kellerwänden – von außen ein Lagergebäude, von innen unsichtbar
  {
    m.box('halle', OUTBUILDING, 0, H + 0.4, { bay: 4, sv: H + 0.4, color: hex('#a2a8ad'), top: 'roofFlat', topScale: 4, topColor: hex('#63676c') });
  }

  // ---------------------------------------------------------------- Kollision (gemeinsame Liste, siehe outdoor.ts)
  for (const c of cityColliders()) collision.addStatic(c.rect.minX, c.rect.maxX, c.rect.minZ, c.rect.maxZ, c.tag);
  const colliders = cityColliders().length;

  // ---------------------------------------------------------------- Materialien
  const std = (o: ConstructorParameters<typeof MeshStandardMaterial>[0]) => new MeshStandardMaterial({ vertexColors: true, ...o });
  const glowMats: MeshStandardMaterial[] = [];
  const facade = (kind: FacadeKind, rough: number, metal = 0) => {
    const m = registerDetail(std({ map: facadeTex(kind), roughness: rough, metalness: metal }), { normal: 0.6 });
    if (kind !== 'halle') {
      m.emissive = new Color(0xffffff);
      m.emissiveMap = facadeGlow(kind);
      m.emissiveIntensity = 0;
      glowMats.push(m);
    }
    return m;
  };
  const signsAtlas = canvasTexture(1024, 160 * CUSTOMER_PLOTS.length, (c, w, h) => {
    const row = h / CUSTOMER_PLOTS.length;
    CUSTOMER_PLOTS.forEach((p, i) => {
      const y = i * row;
      c.fillStyle = '#1d2836';
      c.fillRect(0, y, w, row);
      c.fillStyle = '#3b8cff';
      c.fillRect(0, y + row - 10, w, 10);
      c.fillStyle = '#f0f4fa';
      c.font = 'bold 58px system-ui, sans-serif';
      c.textBaseline = 'middle';
      c.fillText(p.name, 34, y + row * 0.36, w - 68);
      c.fillStyle = '#a9b8c8';
      c.font = '36px system-ui, sans-serif';
      c.fillText(`${p.label} · ${p.street} ${p.number}`, 34, y + row * 0.72, w - 68);
    });
  }, false);
  const platesAtlas = canvasTexture(512, 72 * streetNames.length, (c, w, h) => {
    const row = h / streetNames.length;
    streetNames.forEach((n, i) => {
      const y = i * row;
      c.fillStyle = '#f2f4f6';
      c.fillRect(0, y, w, row);
      c.strokeStyle = '#1d2836';
      c.lineWidth = 5;
      c.strokeRect(5, y + 5, w - 10, row - 10);
      c.fillStyle = '#1d2836';
      c.font = 'bold 42px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(n, w / 2, y + row / 2 + 2, w - 30);
    });
  }, false);
  const lampHead = new MeshStandardMaterial({ color: 0xf5efe0, emissive: new Color(0xffd9a0), emissiveIntensity: 0, roughness: 0.4 });
  const markingMat = std({ color: 0xf2f2ee, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const materials: Record<MatKey, Material> = {
    grass: std({ map: grassTex(), roughness: 0.97 }),
    asphalt: registerDetail(std({ map: asphaltTex(), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), { normal: 0.5 }),
    paving: registerDetail(std({ map: pavingTex(), roughness: 0.9 }), { normal: 0.8 }),
    marking: markingMat,
    wohn: facade('wohn', 0.85),
    laden: facade('laden', 0.8),
    buero: facade('buero', 0.6, 0.1),
    halle: facade('halle', 0.6, 0.12),
    plain: std({ map: plainTex(), roughness: 0.85 }),
    roofFlat: std({ map: plainTex(), roughness: 0.95 }),
    roofTile: registerDetail(std({ map: roofTileTex(), roughness: 0.8 }), { normal: 1 }),
    glass: std({ color: 0x2a3a48, roughness: 0.12, metalness: 0.6 }),
    metal: std({ roughness: 0.45, metalness: 0.5 }),
    signs: new MeshStandardMaterial({ map: signsAtlas, roughness: 0.6, side: DoubleSide }),
    plates: new MeshStandardMaterial({ map: platesAtlas, roughness: 0.6 }),
  };

  // Fotografierte CC0-Oberflächen (Poly Haven): Fahrbahn-Asphalt (3 m je Bild, UV-Einheit 6 m) und Verbundpflaster (1,9 m, UV-Einheit 2 m)
  void usePhotoTextures(materials.asphalt as MeshStandardMaterial, { name: 'asphalt_02', repeat: 2, normal: 0.8, tint: 0.85 });
  void usePhotoTextures(materials.paving as MeshStandardMaterial, { name: 'concrete_pavers', repeat: 1, normal: 1, tint: 1.45 });

  // ---------------------------------------------------------------- Meshes aus den Kacheln
  let meshes = 0;
  let triangles = 0;
  const noShadow: MatKey[] = ['grass', 'asphalt', 'paving', 'marking', 'signs', 'plates', 'glass'];
  for (const b of m.buckets.values()) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(b.p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(b.n, 3));
    g.setAttribute('uv', new Float32BufferAttribute(b.uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(b.c, 3));
    g.computeBoundingSphere();
    const mesh = new Mesh(g, materials[b.mat]);
    mesh.name = `city-${b.mat}`;
    mesh.castShadow = !noShadow.includes(b.mat) && !b.bg;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    meshes++;
    triangles += b.p.length / 9;
  }

  // Bäume: siehe rooms/streetscape.ts (mehrere Arten aus vegetation.ts, instanziert je Kachel)
  const mtx = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);

  // ---------------------------------------------------------------- Laternen (instanziert)
  const poleGeo = new CylinderGeometry(0.07, 0.1, 6, 8);
  poleGeo.translate(0, 3, 0);
  const armGeo = new BoxGeometry(1.5, 0.08, 0.08);
  armGeo.translate(0.75, 5.95, 0);
  const headGeo = new BoxGeometry(0.55, 0.12, 0.26);
  headGeo.translate(1.3, 5.86, 0);
  const steel = new MeshStandardMaterial({ color: 0x4d555d, roughness: 0.5, metalness: 0.6 });
  const poles = new InstancedMesh(poleGeo, steel, STREET_LIGHTS.length);
  const arms = new InstancedMesh(armGeo, steel, STREET_LIGHTS.length);
  const heads = new InstancedMesh(headGeo, lampHead, STREET_LIGHTS.length);
  STREET_LIGHTS.forEach((l, i) => {
    mtx.compose(new Vector3(l.x, 0, l.z), q.setFromAxisAngle(up, Math.atan2(-l.dirZ, l.dirX)), new Vector3(1, 1, 1));
    poles.setMatrixAt(i, mtx);
    arms.setMatrixAt(i, mtx);
    heads.setMatrixAt(i, mtx);
  });
  for (const im of [poles, arms, heads]) {
    im.castShadow = im !== heads;
    im.computeBoundingSphere();
    root.add(im);
  }

  root.updateMatrixWorld(true);
  return {
    root,
    setDaylight: (day) => {
      lampHead.emissiveIntensity = day > 0.6 ? 0 : (1 - day / 0.6) * 2.4;
      // Fenster der Stadthäuser leuchten nachts
      for (const m of glowMats) m.emissiveIntensity = Math.max(0, 1 - day * 1.6) * 1.3;
    },
    stats: { meshes: meshes + 5, triangles: Math.round(triangles), colliders },
  };
}
