import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Shape, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Pkw-Modell (Grafik-Update „Umwelt“) für KI-Verkehr und geparkte Autos: Karosserie aus einem Seitenprofil
 * (Stoßfänger, Motorhaube, schräge Front-/Heckscheibe, Dach, Kofferraum) mit abgerundeten Kanten, Fensterband
 * (Seiten-, Front- und Heckscheibe), Räder mit Felgen, Stoßfänger/Kühlergrill/Spiegel, Scheinwerfer und Rückleuchten.
 * Front = lokal +Z, Boden bei y = 0. Liefert getrennte Geometrien je Material (Instanzierung).
 */
export interface CarDims {
  /** Länge, Breite, Dachhöhe */
  l: number;
  w: number;
  h: number;
  /** Länge der Motorhaube und des Kofferraums (0 = Schrägheck) */
  hood: number;
  trunk: number;
  /** Gürtellinie (Unterkante der Fenster) */
  belt: number;
}

export const CAR_TYPES: CarDims[] = [
  { l: 3.95, w: 1.74, h: 1.47, hood: 0.85, trunk: 0.1, belt: 0.92 }, // Kleinwagen (Schrägheck)
  { l: 4.6, w: 1.8, h: 1.46, hood: 1.05, trunk: 0.55, belt: 0.93 }, // Limousine/Kombi
  { l: 4.7, w: 1.9, h: 1.7, hood: 1.0, trunk: 0.15, belt: 1.05 }, // SUV
];

export interface CarGeometries {
  body: BufferGeometry;
  glass: BufferGeometry;
  dark: BufferGeometry;
  head: BufferGeometry;
  tail: BufferGeometry;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);

/** Seitenprofil (Länge entlang x, Höhe y) zu Körper der Breite w extrudieren; Länge → lokal Z, Breite → X */
function extrudeProfile(points: [number, number][], w: number, bevel: number): BufferGeometry {
  const s = new Shape();
  s.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) s.lineTo(points[i][0], points[i][1]);
  s.closePath();
  const g = new ExtrudeGeometry(s, { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 1 });
  g.rotateY(-Math.PI / 2);
  g.translate((w - 2 * bevel) / 2, 0, 0);
  g.deleteAttribute('uv');
  return g.toNonIndexed();
}

const clean = (g: BufferGeometry): BufferGeometry => {
  const n = g.index ? g.toNonIndexed() : g;
  if (n.attributes.uv) n.deleteAttribute('uv');
  return n;
};

export function carGeometries(d: CarDims): CarGeometries {
  const L = d.l / 2;
  const sill = 0.3;
  const front = L - d.hood; // Fuß der Frontscheibe
  const roofF = front - (d.h - d.belt) * 1.15;
  const rear = -L + Math.max(d.trunk, 0.12);
  const roofR = rear + (d.h - d.belt) * (d.trunk > 0.3 ? 1.0 : 0.45);
  const body = extrudeProfile(
    [
      [-L + 0.05, sill],
      [L - 0.06, sill],
      [L, sill + 0.12],
      [L, 0.66],
      [L - 0.12, 0.76],
      [front, d.belt - 0.02],
      [roofF, d.h],
      [roofR, d.h],
      [rear, d.belt + 0.02],
      [-L + 0.02, d.belt - 0.04],
      [-L, 0.6],
      [-L, sill + 0.1],
    ],
    d.w,
    0.06,
  );
  // Fensterband etwas außerhalb der Karosserie (Seiten-, Front- und Heckscheibe)
  const o = 0.025;
  const glass = extrudeProfile(
    [
      [front + o - 0.02, d.belt + 0.01],
      [roofF + o * 0.5, d.h - 0.035],
      [roofR - o * 0.5, d.h - 0.035],
      [rear - o + 0.02, d.belt + 0.03],
    ],
    d.w - 0.07,
    0,
  );
  // B-Säule (Karosseriefarbe) über dem Glas
  const midX = (roofF + roofR) / 2 + 0.05;
  const pillar = clean(box(d.w - 0.05, d.h - d.belt - 0.04, 0.09, 0, (d.h + d.belt) / 2 - 0.01, midX));
  // Räder (Reifen + Felge), Radhäuser, Stoßfänger, Grill, Spiegel, Schweller
  const dark: BufferGeometry[] = [];
  const wheelZ = L - 0.78;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      dark.push(clean(new CylinderGeometry(0.31, 0.31, 0.21, 16).rotateZ(Math.PI / 2).translate(sx * (d.w / 2 - 0.13), 0.31, sz * wheelZ)));
      // Radhaus (dunkle Scheibe hinter dem Reifen)
      dark.push(clean(new CylinderGeometry(0.39, 0.39, 0.03, 16).rotateZ(Math.PI / 2).translate(sx * (d.w / 2 - 0.035), 0.34, sz * wheelZ)));
    }
  dark.push(clean(box(d.w + 0.02, 0.17, 0.12, 0, 0.36, L - 0.02)), clean(box(d.w + 0.02, 0.17, 0.12, 0, 0.36, -L + 0.02)));
  dark.push(clean(box(d.w * 0.5, 0.12, 0.03, 0, 0.58, L + 0.005)));
  dark.push(clean(box(d.w + 0.01, 0.08, d.l - 1.9, 0, 0.32, 0)));
  for (const sx of [-1, 1]) dark.push(clean(box(0.14, 0.09, 0.06, sx * (d.w / 2 + 0.06), d.belt + 0.05, front - 0.15)));
  // Felgen in Wagenfarbe (Teil der Karosserie-Instanz)
  const rims: BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rims.push(clean(new CylinderGeometry(0.19, 0.19, 0.012, 14).rotateZ(Math.PI / 2).translate(sx * (d.w / 2 - 0.02), 0.31, sz * wheelZ)));
  const head = mergeGeometries([-1, 1].map((sx) => clean(box(0.36, 0.1, 0.04, sx * (d.w / 2 - 0.3), 0.7, L - 0.06).rotateX(-0.25))))!;
  const tail = mergeGeometries([-1, 1].map((sx) => clean(box(0.34, 0.12, 0.04, sx * (d.w / 2 - 0.26), d.belt - 0.12, -L + 0.01))))!;
  return {
    body: mergeGeometries([body, pillar, ...rims])!,
    glass,
    dark: mergeGeometries(dark)!,
    head,
    tail,
  };
}
