import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  LatheGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_SPECS, type CarClass, type CarPart, type CarSpec } from './carSpecs';
export { CAR_CLASSES, CAR_SPECS, type CarClass, type CarPart, type CarSpec } from './carSpecs';

/**
 * FAHRZEUGGENERATOR (Mega-Update „Autos“).
 *
 * Eigenständige, lizenzfreie Fahrzeugdesigns – keine Kopien bekannter Marken. Jede Klasse hat ihre eigene Silhouette:
 *  - Karosserie als glatte Fläche aus Querschnitten (Superellipsen) entlang der Längsachse: Stoßfänger, Motorhaube,
 *    Kotflügel mit Radhäusern, Schweller, Heck; dunkler Unterboden,
 *  - Fahrgastzelle mit Einzug (Tumblehome), Front-/Heckscheibe, Seitenscheiben mit Dichtungsrahmen, A-/B-/C-Säulen,
 *    Dach in Wagenfarbe,
 *  - Details: Scheinwerfer mit Reflektor und Tagfahrlicht, Kühlergrill, Lufteinlass, Rückleuchten, Blinker,
 *    Außenspiegel mit Blinker, Türgriffe, Türfugen, Kennzeichen, Scheibenwischer, Antenne, Dachreling, Endrohre,
 *  - Innenraum (nur Detailstufe 0): Armaturenbrett mit Display und Tacho, Lenkrad, Sitze, Mittelkonsole, Rückspiegel,
 *  - Räder getrennt (Reifen mit Profil, Leichtmetallfelge, Bremsscheibe) – drehen und lenken.
 * Front = lokal +Z, Fahrerseite links (+X), Boden bei y = 0. Zwei Detailstufen (LOD 0 nah, LOD 1 fern).
 */

// ------------------------------------------------------------------ Hilfen
/** Monotone kubische Interpolation durch Stützpunkte (x aufsteigend) – keine Überschwinger */
function curve(pts: [number, number][]): (x: number) => number {
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Sammelt Geometrie je Teil (nicht indiziert, mit UV) */
class Parts {
  readonly list = new Map<CarPart, BufferGeometry[]>();
  add(part: CarPart, g: BufferGeometry, m?: Matrix4): void {
    let c = g.index ? g.toNonIndexed() : g.clone();
    if (m) c.applyMatrix4(m);
    if (!c.attributes.normal) c.computeVertexNormals();
    if (!c.attributes.uv) c.setAttribute('uv', new Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
    const keep = new BufferGeometry();
    keep.setAttribute('position', c.attributes.position);
    keep.setAttribute('normal', c.attributes.normal);
    keep.setAttribute('uv', c.attributes.uv);
    c = keep;
    let l = this.list.get(part);
    if (!l) this.list.set(part, (l = []));
    l.push(c);
  }
  /** Quader an Position (Mitte), Drehung, Größe */
  box(part: CarPart, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): void {
    this.add(part, UNIT_BOX, mtx(x, y, z, rx, ry, rz, sx, sy, sz));
  }
  geo(part: CarPart, g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    this.add(part, g, mtx(x, y, z, rx, ry, rz, sx, sy, sz));
  }
  build(): Partial<Record<CarPart, BufferGeometry>> {
    const out: Partial<Record<CarPart, BufferGeometry>> = {};
    for (const [k, l] of this.list) {
      const g = l.length === 1 ? l[0] : mergeGeometries(l, false);
      if (!g) continue;
      g.computeBoundingSphere();
      out[k] = g;
    }
    return out;
  }
}
const UNIT_BOX = new BoxGeometry(1, 1, 1);
const SPH = new SphereGeometry(1, 14, 10);
const SPH_LO = new SphereGeometry(1, 8, 6);
const CYL = new CylinderGeometry(1, 1, 1, 16);
const CYL_LO = new CylinderGeometry(1, 1, 1, 8);
const tq = new Quaternion();
const te = new Euler();
function mtx(x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number): Matrix4 {
  te.set(rx, ry, rz);
  return new Matrix4().compose(new Vector3(x, y, z), tq.setFromEuler(te), new Vector3(sx, sy, sz));
}

/**
 * Fläche aus Querschnitten: `section(i, k)` liefert Punkt k des Querschnitts i. Teile je Viereck über `assign`.
 * Normalen glatt, nach außen ausgerichtet (Prüfung am Dachpunkt).
 */
function loft(parts: Parts, stations: number, count: number, section: (i: number, k: number) => [number, number, number], assign: (i: number, k: number) => CarPart, closed: boolean, upIndex: number): void {
  const pos: number[] = [];
  for (let i = 0; i < stations; i++) for (let k = 0; k < count; k++) pos.push(...section(i, k));
  const K = closed ? count : count - 1;
  const quads: { i: number; k: number; idx: number[] }[] = [];
  for (let i = 0; i < stations - 1; i++)
    for (let k = 0; k < K; k++) {
      const a = i * count + k;
      const b = i * count + ((k + 1) % count);
      const c = (i + 1) * count + ((k + 1) % count);
      const d = (i + 1) * count + k;
      quads.push({ i, k, idx: [a, b, c, a, c, d] });
    }
  const all = new BufferGeometry();
  all.setAttribute('position', new Float32BufferAttribute(pos, 3));
  all.setIndex(quads.flatMap((q) => q.idx));
  all.computeVertexNormals();
  // nach außen? (Dachpunkt in der Mitte muss nach oben zeigen)
  const mid = Math.floor(stations / 2) * count + upIndex;
  if (all.attributes.normal.getY(mid) < 0) {
    for (const q of quads) q.idx = [q.idx[0], q.idx[2], q.idx[1], q.idx[3], q.idx[5], q.idx[4]];
    all.setIndex(quads.flatMap((q) => q.idx));
    all.computeVertexNormals();
  }
  const byPart = new Map<CarPart, number[]>();
  for (const q of quads) {
    const p = assign(q.i, q.k);
    let l = byPart.get(p);
    if (!l) byPart.set(p, (l = []));
    l.push(...q.idx);
  }
  for (const [p, idx] of byPart) {
    const g = new BufferGeometry();
    g.setAttribute('position', all.attributes.position);
    g.setAttribute('normal', all.attributes.normal);
    g.setIndex(idx);
    parts.add(p, g);
  }
}

/** Ebene Kappe (Fächer um den Schwerpunkt) aus einem Querschnitt; Normale entlang ±Z */
function cap(parts: Parts, part: CarPart, pts: [number, number, number][], dirZ: 1 | -1): void {
  const c = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);
  const pos: number[] = [];
  const nrm: number[] = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k];
    const b = pts[(k + 1) % pts.length];
    // Wicklung nach Blickrichtung
    const tri = dirZ > 0 ? [c, a, b] : [c, b, a];
    const e1 = new Vector3(tri[1][0] - tri[0][0], tri[1][1] - tri[0][1], tri[1][2] - tri[0][2]);
    const e2 = new Vector3(tri[2][0] - tri[0][0], tri[2][1] - tri[0][1], tri[2][2] - tri[0][2]);
    const n = e1.cross(e2);
    const flip = n.z * dirZ < 0;
    const t = flip ? [tri[0], tri[2], tri[1]] : tri;
    for (const p of t) {
      pos.push(p[0], p[1], p[2]);
      nrm.push(0, 0, dirZ);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  parts.add(part, g);
}

// ------------------------------------------------------------------ Karosserie
export interface CarGeometry {
  spec: CarSpec;
  parts: Partial<Record<CarPart, BufferGeometry>>;
  /** Radmitten (lokal), Vorderräder lenken */
  wheels: { x: number; y: number; z: number; front: boolean }[];
}

const cache = new Map<string, CarGeometry>();

export function carGeometry(cls: CarClass, lod: 0 | 1 = 0): CarGeometry {
  const key = `${cls}|${lod}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = build(CAR_SPECS[cls], lod)));
  return g;
}

function build(s: CarSpec, lod: 0 | 1): CarGeometry {
  const parts = new Parts();
  const L = s.l / 2;
  const W = s.w / 2;
  const zF = L - s.ovF; // Vorderachse
  const zR = -L + s.ovR; // Hinterachse
  const zWs = L - s.ws; // Fuß der Frontscheibe
  const zRoofF = zWs - s.wsRun; // Beginn Dach
  const zRoofR = -L + s.roofEnd; // Ende Dach
  const wy = s.wheelR;
  const archR = s.wheelR + 0.07;
  const sq = (a: number, n: number) => Math.sign(a) * Math.pow(Math.abs(a), 2 / n);

  // ---- Profile (Seitenansicht)
  const rearLow = s.rear === 'kasten' || s.rear === 'steil' ? s.deck : s.deck;
  const top = curve([
    [-L, rearLow - 0.2],
    [-L + 0.14, rearLow - 0.03],
    [-L + 0.45, rearLow],
    [zRoofR, s.rear === 'stufe' || s.rear === 'fliess' || s.rear === 'pritsche' ? s.deck : s.belt],
    [zWs, s.cowl],
    [L - 0.55, s.cowl - 0.06 - (s.cowl - s.nose) * 0.25],
    [L - 0.18, s.nose + 0.04],
    [L, s.nose - 0.06],
  ].sort((a, b) => a[0] - b[0]) as [number, number][]);
  const beltAt = (z: number) => Math.min(top(z), s.belt + (zWs - z) * 0.012);
  const sillAt = curve([
    [-L, s.sill + 0.18],
    [-L + 0.35, s.sill + 0.06],
    [zR, s.sill],
    [zF, s.sill],
    [L - 0.3, s.sill + 0.05],
    [L, s.sill + 0.14],
  ]);
  const bottom = (z: number) => Math.min(sillAt(z), top(z) - 0.12);
  /** Oberkante des Radausschnitts (−∞ außerhalb der Radhäuser) */
  const archAt = (z: number) => {
    let y = -Infinity;
    for (const zw of [zF, zR]) {
      const dz = z - zw;
      if (Math.abs(dz) < archR) y = Math.max(y, wy + Math.sqrt(archR * archR - dz * dz));
    }
    return y;
  };
  // Grundriss: abgerundete Ecken vorn und hinten
  const half = (z: number) => {
    const zn = z / L;
    const f = zn > 0 ? smoothstep(0.62, 1, zn) : smoothstep(0.7, 1, -zn);
    return W * (1 - 0.13 * f * f) - (s.boxy > 6 ? 0 : 0.01);
  };

  // ---- Unterkörper (Stoßfänger bis Gürtellinie)
  const nSt = lod === 0 ? 34 : 16;
  const nSec = lod === 0 ? 20 : 12;
  const st: number[] = [];
  for (let i = 0; i < nSt; i++) {
    const t = i / (nSt - 1);
    // dichter an den Enden
    const u = 0.5 - 0.5 * Math.cos(t * Math.PI);
    st.push(-L + (2 * L) * (0.15 * t + 0.85 * u));
  }
  const lowerSec = (z: number, k: number): [number, number, number] => {
    const a = (k / nSec) * Math.PI * 2 - Math.PI / 2; // k = 0: unten Mitte
    const yb = bottom(z);
    const yt = beltAt(z);
    const hw = half(z);
    const sn = Math.sin(a);
    // oben flacher mit deutlicher Schulter (Haube, Kotflügelkante), unten runder; Flanken leicht eingezogen
    const nTop = s.boxy * 1.35;
    const nBot = Math.max(2.6, s.boxy * 0.7);
    const x = hw * sq(Math.cos(a), sn > 0 ? nTop : nBot) * (sn > 0 ? 1 - 0.035 * sn * sn : 1);
    let y = (yt + yb) / 2 + ((yt - yb) / 2) * sq(sn, sn > 0 ? nTop : nBot);
    // Radausschnitt: nur die äußere Flanke endet am Radhaus (Unterboden bleibt tief, keine Beule)
    const arch = archAt(z);
    if (sn < 0.2 && Math.abs(x) > hw * 0.55 && arch > y) y = Math.min(arch, yt - 0.1);
    return [x, y, z];
  };
  loft(
    parts,
    nSt,
    nSec,
    (i, k) => lowerSec(st[i], k),
    (i, k) => {
      const a = (k / nSec) * Math.PI * 2 - Math.PI / 2 + Math.PI / nSec;
      if (Math.sin(a) < -0.72) return 'dark';
      // Radhausschale (Innenseite des Ausschnitts) dunkel
      const zc = (st[i] + st[i + 1]) / 2;
      if (archAt(zc) > -Infinity && Math.sin(a) < 0.1) return 'dark';
      return 'paint';
    },
    true,
    nSec / 2,
  );
  const ring = (z: number) => Array.from({ length: nSec }, (_, k) => lowerSec(z, k));
  cap(parts, 'paint', ring(st[0]), -1);
  cap(parts, 'paint', ring(st[nSt - 1]), 1);

  // ---- Fahrgastzelle (Gürtellinie bis Dach)
  const zCabEnd = s.rear === 'pritsche' ? zRoofR : s.rear === 'kasten' || s.rear === 'steil' ? -L + Math.max(0.12, s.roofEnd) : -L + 0.5;
  const roofH = (z: number) => {
    if (z >= zRoofF) return s.belt + (s.h - s.belt) * smoothstep(zWs, zRoofF, z) * (1 - 0.02 * smoothstep(zRoofF, zWs, z));
    if (z >= zRoofR) return s.h + 0.025 * Math.sin(((z - zRoofR) / (zRoofF - zRoofR)) * Math.PI);
    // Heck: Stufe/Fließheck fällt zur Kofferraumklappe, Steilheck/Kasten bleibt hoch
    if (s.rear === 'stufe') return s.h - (s.h - s.deck) * smoothstep(zRoofR, zRoofR - 0.55, z);
    if (s.rear === 'fliess') return s.h - (s.h - s.deck) * smoothstep(zRoofR, -L + 0.45, z);
    return s.h - 0.04 * smoothstep(zRoofR, zCabEnd, z);
  };
  const cabSt: number[] = [];
  const nCab = lod === 0 ? 26 : 12;
  const zStart = zWs;
  const zEnd = s.rear === 'stufe' ? zRoofR - 0.6 : s.rear === 'fliess' ? -L + 0.5 : zCabEnd;
  for (let i = 0; i < nCab; i++) cabSt.push(zStart + (zEnd - zStart) * (i / (nCab - 1)));
  // Querschnitt: rechts unten → rechts oben → Dachbogen → links oben → links unten
  const roofPts = lod === 0 ? 7 : 4;
  const cabSec = (z: number): [number, number, number][] => {
    const yb = beltAt(z);
    const yt = Math.max(yb + 0.002, roofH(z));
    const hwB = half(z) - 0.035;
    const hwR = hwB - s.tumble;
    const r = Math.min(0.09, (yt - yb) * 0.3);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const side = (sgn: number, t: number): [number, number, number] => [sgn * lerp(hwB, hwR + 0.02, t), lerp(yb, yt - r, t), z];
    const pts: [number, number, number][] = [];
    pts.push(side(-1, 0), side(-1, 0.06), side(-1, 0.9), side(-1, 1));
    for (let j = 1; j < roofPts; j++) {
      const a = Math.PI - (j / roofPts) * Math.PI;
      pts.push([Math.cos(a) * (hwR + 0.02), yt - r + Math.sin(a) * r, z]);
    }
    pts.push(side(1, 1), side(1, 0.9), side(1, 0.06), side(1, 0));
    return pts;
  };
  const cabCount = cabSec(cabSt[0]).length;
  const bZ = (zWs + zRoofR) / 2 + 0.1; // B-Säule
  const cZ = s.rear === 'stufe' ? zRoofR - 0.12 : zRoofR + 0.05;
  const isRoof = (k: number) => k >= 3 && k < cabCount - 4;
  loft(
    parts,
    nCab,
    cabCount,
    (i, k) => cabSec(cabSt[i])[k],
    (i, k) => {
      const z = (cabSt[i] + cabSt[i + 1]) / 2;
      const slopeF = z > zRoofF + 0.02;
      const slopeR = z < zRoofR - 0.02;
      if (isRoof(k)) {
        if (slopeF || (slopeR && s.rear !== 'kasten' && s.rear !== 'steil')) return k === 3 || k === cabCount - 5 ? 'trim' : 'glass';
        return 'paint';
      }
      // Seiten: Dichtung unten/oben, Scheibe, Säulen
      if (k === 0 || k === cabCount - 2) return 'trim';
      if (k === 2 || k === cabCount - 4) return 'trim';
      if (slopeF) return 'paint'; // A-Säule
      if (s.panelVan && z < zWs - 1.15) return 'paint'; // Laderaum ohne Fenster
      if (s.doors !== 2 && Math.abs(z - bZ) < 0.06) return 'paint'; // B-Säule
      if (s.rear === 'stufe' && z < cZ) return 'paint'; // breite C-Säule
      if (s.rear === 'fliess' && z < zRoofR + 0.25) return 'paint';
      if ((s.rear === 'steil' || s.rear === 'kasten') && z < zCabEnd + 0.12) return 'paint'; // D-Säule
      return 'glass';
    },
    false,
    Math.floor(cabCount / 2),
  );
  // Heckscheibe/Hecktür bei steilem Heck und Kastenaufbau
  if (s.rear === 'steil' || s.rear === 'kasten' || s.rear === 'pritsche') {
    const pts = cabSec(zEnd);
    cap(parts, s.panelVan || s.rear === 'pritsche' ? 'paint' : 'glass', pts, -1);
    if (s.rear === 'pritsche' || s.panelVan) {
      // zwei kleine Fenster in den Hecktüren bzw. Rückwandfenster der Kabine
      const yb = beltAt(zEnd);
      const yt = roofH(zEnd);
      for (const sx of s.panelVan ? [-1, 1] : [0]) parts.box('glass', sx * half(zEnd) * 0.42, yb + (yt - yb) * 0.62, zEnd - 0.004, s.panelVan ? half(zEnd) * 0.62 : half(zEnd) * 1.1, (yt - yb) * 0.32, 0.01);
    }
  }
  // Pritsche: Ladefläche mit Bordwänden
  if (s.rear === 'pritsche') {
    const z0 = -L + 0.08;
    const z1 = zEnd - 0.06;
    const y0 = s.deck - 0.02;
    const hw = W - 0.02;
    parts.box('dark', 0, y0 - 0.32, (z0 + z1) / 2, hw * 2 - 0.1, 0.04, z1 - z0);
    parts.box('paint', hw - 0.03, y0 - 0.13, (z0 + z1) / 2, 0.06, 0.44, z1 - z0);
    parts.box('paint', -hw + 0.03, y0 - 0.13, (z0 + z1) / 2, 0.06, 0.44, z1 - z0);
    parts.box('paint', 0, y0 - 0.13, z0 + 0.03, hw * 2, 0.44, 0.06);
  }

  // ---- Details
  const lo = lod === 1;
  const sph = lo ? SPH_LO : SPH;
  const cyl = lo ? CYL_LO : CYL;
  // Frontpartie: Oberkante der Frontfläche, darin von oben nach unten Scheinwerfer, Grill, Kennzeichen, Lufteinlass
  const frontTop = s.nose - 0.06;
  const frontBot = s.sill + 0.14;
  const fh = frontTop - frontBot;
  const noseY = frontTop - fh * 0.22;
  const fz = L - 0.01;
  // Scheinwerfer: dunkles Gehäuse, zwei Projektorlinsen, LED-Tagfahrlicht darunter, Blinker außen
  for (const sx of [-1, 1]) {
    const x = sx * (half(fz) - 0.33);
    const ry = sx * 0.18; // folgt der gerundeten Front
    parts.box('dark', x, noseY, fz, 0.42, 0.1, 0.05, 0, ry, 0);
    parts.geo('head', sph, x - sx * 0.07, noseY + 0.005, fz + 0.022, 0, 0, 0, 0.045, 0.04, 0.012);
    parts.geo('head', sph, x + sx * 0.06, noseY + 0.005, fz + 0.018, 0, 0, 0, 0.045, 0.04, 0.012);
    if (!lo) {
      parts.geo('chrome', sph, x - sx * 0.07, noseY + 0.005, fz + 0.017, 0, 0, 0, 0.058, 0.052, 0.01);
      parts.geo('chrome', sph, x + sx * 0.06, noseY + 0.005, fz + 0.013, 0, 0, 0, 0.058, 0.052, 0.01);
      parts.box('head', x, noseY - 0.042, fz + 0.025, 0.38, 0.012, 0.01, 0, ry, 0);
      parts.box(sx > 0 ? 'indL' : 'indR', x + sx * 0.17, noseY + 0.03, fz + 0.022, 0.06, 0.025, 0.01, 0, ry, 0);
    }
  }
  // Kühlergrill mit Rahmen (Oberklasse: Chromspangen) und unterer Lufteinlass
  const gw = Math.min(0.95, half(fz) * 2 - 0.95);
  const gy = noseY - fh * 0.18;
  parts.box('dark', 0, gy, fz + 0.005, gw, fh * 0.32, 0.03);
  parts.box(s.chrome ? 'chrome' : 'trim', 0, gy + fh * 0.17, fz + 0.012, gw + 0.03, 0.016, 0.02);
  if (!lo && s.chrome) for (let j = 0; j < 3; j++) parts.box('chrome', 0, gy - fh * 0.1 + j * fh * 0.1, fz + 0.022, gw - 0.05, 0.008, 0.01);
  parts.box('dark', 0, frontBot + 0.04, L - 0.06, half(L - 0.06) * 1.6, 0.1, 0.07);
  // Kennzeichen vorn/hinten
  parts.box('plate', 0, frontBot + 0.12, L + 0.006, 0.52, 0.11, 0.012);
  const rz = -L + 0.02;
  parts.box('plate', 0, Math.max(s.sill + 0.4, s.deck - 0.36), rz - 0.012, 0.52, 0.11, 0.012);
  // Rückleuchten (umlaufend), Blinker, Rückfahrlicht, Heckstoßfänger
  const ty = s.panelVan ? s.sill + 0.55 : s.deck - 0.12;
  for (const sx of [-1, 1]) {
    const x = sx * (half(rz) - 0.2);
    parts.box('tail', x, ty, rz - 0.01, s.panelVan ? 0.14 : 0.36, s.panelVan ? 0.36 : 0.1, 0.05);
    if (!s.panelVan) parts.box('tail', sx * (half(rz + 0.15) - 0.02), ty, rz + 0.12, 0.05, 0.1, 0.24);
    if (!lo) parts.box(sx > 0 ? 'indL' : 'indR', x + sx * (s.panelVan ? 0 : 0.12), ty - (s.panelVan ? 0.12 : 0.0), rz - 0.016, s.panelVan ? 0.12 : 0.08, 0.05, 0.03);
  }
  if (s.chrome && !s.panelVan) parts.box('chrome', 0, ty, rz - 0.02, half(rz) * 2 - 0.85, 0.02, 0.02);
  parts.box('dark', 0, s.sill + 0.16, -L + 0.06, half(-L + 0.06) * 1.75, 0.12, 0.06);
  // Endrohre
  if (s.exhaust && !lo) for (let e = 0; e < s.exhaust; e++) {
    const x = (s.exhaust === 4 ? [-0.55, -0.42, 0.42, 0.55][e] : [-0.5, 0.5][e]) * W;
    parts.geo('chrome', cyl, x, s.sill + 0.08, -L + 0.02, Math.PI / 2, 0, 0, 0.045, 0.12, 0.045);
  }
  // Schweller (dunkle Leiste), Außenspiegel mit Blinker
  for (const sx of [-1, 1]) {
    if (!lo) parts.box('dark', sx * (half(0) - 0.005), s.sill + 0.06, (zF + zR) / 2, 0.03, 0.06, zF - zR - archR * 2.1);
    const mz = zWs - 0.12;
    const mx = sx * (half(mz) + 0.07);
    parts.geo('paint', sph, mx, s.belt + 0.07, mz, 0, 0, 0, 0.1, 0.065, 0.075);
    parts.box('dark', sx * (half(mz) + 0.02), s.belt + 0.04, mz + 0.03, 0.08, 0.03, 0.05);
    if (!lo) parts.box(sx > 0 ? 'indL' : 'indR', mx + sx * 0.01, s.belt + 0.035, mz + 0.03, 0.08, 0.012, 0.03);
  }
  if (!lo) {
    // Türfugen und Türgriffe
    const splits = s.doors === 2 ? [zWs + 0.02, zRoofR + 0.2] : [zWs + 0.02, bZ, s.rear === 'stufe' ? zRoofR - 0.1 : zRoofR + 0.25];
    for (const sx of [-1, 1]) {
      for (const z of splits) {
        const yb = bottom(z) + 0.04;
        const yt = beltAt(z) - 0.02;
        if (yt - yb < 0.1) continue;
        parts.box('trim', sx * (half(z) + 0.0015), (yb + yt) / 2, z, 0.006, yt - yb, 0.006);
      }
      for (let d = 0; d + 1 < splits.length; d++) {
        const z = splits[d + 1] - 0.18;
        parts.box(s.chrome ? 'chrome' : 'paint', sx * (half(z) + 0.012), s.belt - 0.12, z, 0.025, 0.03, 0.15);
      }
      if (s.panelVan) parts.box('trim', sx * (half(zWs - 1.6) + 0.0015), (s.sill + s.belt) / 2 + 0.1, zWs - 1.6, 0.006, s.belt - s.sill, 0.006);
    }
    // Scheibenwischer, Antenne, Dachreling
    for (const sx of [-0.28, 0.22]) parts.box('dark', sx, s.cowl + 0.03, zWs - 0.06, 0.55, 0.012, 0.02, 0, sx > 0 ? 0.12 : 0.08, 0);
    parts.geo('dark', sph, 0, s.h + 0.025, zRoofR + 0.25, 0, 0, 0, 0.03, 0.04, 0.09);
    if (s.rails) for (const sx of [-1, 1]) parts.box('chrome', sx * (W - s.tumble - 0.08), s.h + 0.04, (zRoofF + zRoofR) / 2, 0.03, 0.03, (zRoofF - zRoofR) * 0.92);
    // Innenraum: Armaturenbrett mit Display, Lenkrad, Sitze, Konsole, Rückspiegel
    const dashZ = zWs - 0.28;
    const iw = half(dashZ) - 0.1;
    parts.box('interior', 0, s.belt - 0.02, dashZ, iw * 2, 0.22, 0.4);
    parts.box('display', 0.0, s.belt + 0.12, dashZ - 0.2, 0.3, 0.13, 0.01, -0.25);
    parts.box('display', 0.37, s.belt + 0.11, dashZ - 0.2, 0.26, 0.08, 0.01, -0.2);
    parts.geo('interior', new TorusGeometry(0.17, 0.02, 6, 18), 0.37, s.belt + 0.08, dashZ - 0.36, -0.45, 0, 0);
    parts.box('interior', 0, s.belt - 0.18, dashZ - 0.7, 0.18, 0.2, 0.8);
    const seatZ = dashZ - 0.95;
    const seatY = s.sill + 0.32;
    for (const sx of [-1, 1]) {
      parts.box('interior', sx * 0.37, seatY, seatZ, 0.48, 0.12, 0.48);
      parts.box('interior', sx * 0.37, seatY + 0.36, seatZ - 0.24, 0.46, 0.62, 0.1, -0.18);
      parts.box('interior', sx * 0.37, seatY + 0.74, seatZ - 0.3, 0.24, 0.16, 0.1, -0.18);
    }
    if (zEnd < seatZ - 1.0 && !s.panelVan) {
      parts.box('interior', 0, seatY, seatZ - 0.85, iw * 1.8, 0.12, 0.46);
      parts.box('interior', 0, seatY + 0.34, seatZ - 1.1, iw * 1.8, 0.58, 0.1, -0.15);
    }
    // Trennwand zum Laderaum (schmaler als die eingezogene Dachlinie)
    if (s.panelVan) parts.box('interior', 0, (s.belt + s.h) / 2 - 0.1, seatZ - 0.5, (half(seatZ) - 0.035 - s.tumble) * 2 - 0.08, s.h - s.belt - 0.15, 0.04);
    parts.box('dark', 0, roofH(zRoofF + 0.15) - 0.07, zRoofF + 0.12, 0.2, 0.06, 0.02);
  }

  // Radmitten
  const wheels: CarGeometry['wheels'] = [];
  for (const [z, front] of [[zF, true], [zR, false]] as const)
    for (const sx of [-1, 1]) wheels.push({ x: sx * (W - 0.13 - (s.boxy > 6 ? 0.02 : 0)), y: wy, z, front });
  return { spec: s, parts: parts.build(), wheels };
}

// ------------------------------------------------------------------ Räder (Radius 1, Achse = lokal X)
const wheelCache = new Map<string, { tire: BufferGeometry; rim: BufferGeometry }>();
/**
 * Rad mit Einheitsradius: Reifen als Drehkörper (abgerundete Flanken, UV für das Profil) und Felge
 * (5 Speichen, Felgenhorn, Nabe, dahinter Bremsscheibe). Breite relativ (0,62 × Radius).
 */
export function wheelGeometry(lod: 0 | 1 = 0, style = 0): { tire: BufferGeometry; rim: BufferGeometry } {
  const key = `${lod}|${style}`;
  let w = wheelCache.get(key);
  if (w) return w;
  const half = 0.33;
  const prof: Vector2[] = [];
  const steps = lod === 0 ? 10 : 5;
  // Querschnitt des Reifens (Radius über Breite): Flanke – Lauffläche – Flanke
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * Math.PI;
    const r = 0.72 + 0.28 * Math.pow(Math.cos(a), 0.35);
    prof.push(new Vector2(r, Math.sin(a) * half));
  }
  const tire = new LatheGeometry(prof, lod === 0 ? 32 : 14);
  tire.rotateZ(Math.PI / 2);
  const parts = new Parts();
  parts.add('tire', tire);
  // Felge
  const rim = new Parts();
  // Felgenbett (dunkel, zurückgesetzt) – Speichen, Horn und Nabe hell davor (Vertexfarben)
  rim.add(lod === 0 ? 'dark' : 'rim', new CylinderGeometry(0.71, 0.71, 0.05, lod === 0 ? 28 : 12).rotateZ(Math.PI / 2).translate(half - 0.07, 0, 0));
  if (lod === 0) {
    rim.add('rim', new TorusGeometry(0.66, 0.035, 6, 28).rotateY(Math.PI / 2).translate(half - 0.02, 0, 0));
    const spokes = style % 2 === 0 ? 5 : 10;
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      // Speiche radial: lokale Z-Achse in Richtung (cos a, sin a) der Y/Z-Ebene drehen
      rim.box('rim', half - 0.01, Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0.05, style % 2 === 0 ? 0.13 : 0.06, 0.58, a - Math.PI / 2, 0, 0);
    }
    rim.add('rim', new CylinderGeometry(0.16, 0.16, 0.07, 16).rotateZ(Math.PI / 2).translate(half, 0, 0));
    rim.add('dark', new CylinderGeometry(0.55, 0.55, 0.04, 20).rotateZ(Math.PI / 2).translate(0.05, 0, 0));
  }
  const rp = rim.build();
  const tint = (g: BufferGeometry, v: number) => {
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(v), 3));
    return g;
  };
  const rimGeo = mergeGeometries([tint(rp.rim!, 1), ...(rp.dark ? [tint(rp.dark, 0.22)] : [])], false)!;
  w = { tire: parts.build().tire!, rim: rimGeo };
  wheelCache.set(key, w);
  return w;
}
