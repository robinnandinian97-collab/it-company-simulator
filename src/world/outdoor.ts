import { BLOCKS, CITY_BOUNDS, CITY_BUILDINGS, COMPANY_AREA, CUSTOMER_PLOTS, ROAD_WIDTH, SIDEWALK, STREETS_X, STREETS_Z, STREET_LIGHTS, STREET_SIGNS, TREES, type District, type Rect } from '@/data/city';
import { inSiteArea } from '@/data/fleet';
import { CELLAR } from '@/data/underground';
import { roomAt, WALL_T } from './layout';
import { residentialColliders } from '@/data/residential';

/**
 * Außenwelt (Integration A1): reine Hilfsfunktionen ohne Three.js – testbar in Node.
 * Die Stadt selbst kommt aus den gemeinsamen Weltdaten (`src/data/city.ts`), aus denen auch die Godot-Welt gebaut
 * wurde; Koordinaten sind identisch mit dem Firmengebäude der Web-Version.
 */

const inRect = (r: Rect, x: number, z: number): boolean => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

/** Steht der Spieler im Freien (nicht in einem Raum des Gebäudes/Kellers und nicht in einem Kunden-Innenraum)? */
export function isOutdoorAt(x: number, z: number): boolean {
  return !roomAt(x, z) && !inSiteArea(z);
}

const DISTRICT_NAME: Record<District, string> = {
  firma: 'Gewerbegebiet',
  gewerbe: 'Gewerbegebiet',
  wohnen: 'Wohnviertel',
  geschaeft: 'Innenstadt',
  park: 'Stadtpark',
  siedlung: 'Wohnsiedlung Rosenhang',
};

/** Halbe Breite des Straßenraums (Fahrbahn + Gehweg) */
const STREET_HALF = ROAD_WIDTH / 2 + SIDEWALK;
/** Eine Straße bleibt „aktuell“, bis man sich so weit von ihrer Achse entfernt hat (verhindert Flackern an Kreuzungen) */
const STREET_KEEP = STREET_HALF + 2;

interface StreetAxis {
  name: string;
  axis: 'x' | 'z';
  /** feste Koordinate (X bei Nord-Süd-Straßen, Z bei Ost-West-Straßen) */
  fixed: number;
  from: number;
  to: number;
}
const AXES: StreetAxis[] = [
  ...STREETS_X.map((s) => ({ name: s.name, axis: 'z' as const, fixed: s.x, from: STREETS_Z[0].z, to: STREETS_Z.at(-1)!.z })),
  ...STREETS_Z.map((s) => ({ name: s.name, axis: 'x' as const, fixed: s.z, from: STREETS_X[0].x, to: STREETS_X.at(-1)!.x })),
];

/** Abstand zur Straßenachse (∞ außerhalb ihrer Länge) */
function axisDistance(a: StreetAxis, x: number, z: number): number {
  const along = a.axis === 'z' ? z : x;
  const across = a.axis === 'z' ? x : z;
  if (along < a.from - STREET_HALF || along > a.to + STREET_HALF) return Infinity;
  return Math.abs(across - a.fixed);
}

/**
 * Name des Orts im Freien für die Raumanzeige. `current` ist die bisherige Kennung (Hysterese an Kreuzungen).
 * Kennungen beginnen mit `aussen:` und werden nicht als besuchte Räume gezählt.
 */
export function outdoorPlace(x: number, z: number, current = ''): { id: string; name: string } {
  if (inRect(COMPANY_AREA, x, z)) return { id: 'aussen:firma', name: 'Firmengelände' };
  for (const p of CUSTOMER_PLOTS) if (inRect(p.rect, x, z)) return { id: `aussen:kunde:${p.customerId}`, name: `${p.name} · ${p.street} ${p.number}` };
  if (current.startsWith('aussen:strasse:')) {
    const a = AXES.find((s) => `aussen:strasse:${s.name}` === current);
    if (a && axisDistance(a, x, z) <= STREET_KEEP) return { id: current, name: a.name };
  }
  let best: StreetAxis | null = null;
  let bestD = STREET_HALF;
  for (const a of AXES) {
    const d = axisDistance(a, x, z);
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  if (best) return { id: `aussen:strasse:${best.name}`, name: best.name };
  const block = BLOCKS.find((b) => inRect(b.rect, x, z));
  if (block) return { id: `aussen:viertel:${block.id}`, name: DISTRICT_NAME[block.district] };
  return { id: 'aussen:stadtrand', name: 'Stadtrand' };
}

/** Pfosten eines Kundenschilds (zwei, links und rechts der Tafel) */
export function signPosts(sign: { x: number; z: number; rotY: number }): { x: number; z: number }[] {
  return [-1.15, 1.15].map((s) => ({ x: sign.x + Math.cos(sign.rotY) * s, z: sign.z - Math.sin(sign.rotY) * s }));
}

/** Hülle des Nebengebäudes über dem Keller (bündig vor den Kellerwänden) */
export const OUTBUILDING: Rect = { minX: CELLAR.minX - WALL_T / 2 - 0.03, maxX: CELLAR.maxX + WALL_T / 2 + 0.03, minZ: CELLAR.minZ - WALL_T / 2 - 0.03, maxZ: CELLAR.maxZ + WALL_T / 2 + 0.03 };

/**
 * Alle festen Kollider der Stadt (Gebäude, Kundengebäude, Bäume, Laternen, Schilder, Nebengebäude, Stadtrand).
 * Rein aus den Weltdaten – dieselbe Liste nutzt die Three.js-Stadt und der Begehbarkeitstest.
 */
export function cityColliders(): { rect: Rect; tag: string }[] {
  const out: { rect: Rect; tag: string }[] = [];
  const sq = (x: number, z: number, h: number, tag: string) => out.push({ rect: { minX: x - h, maxX: x + h, minZ: z - h, maxZ: z + h }, tag });
  for (const b of CITY_BUILDINGS) out.push({ rect: b.rect, tag: 'building' });
  out.push(...residentialColliders());
  for (const p of CUSTOMER_PLOTS) {
    out.push({ rect: p.building.rect, tag: 'building' });
    for (const s of signPosts(p.sign)) sq(s.x, s.z, 0.08, 'sign');
  }
  for (const s of STREET_SIGNS) sq(s.x, s.z, 0.08, 'sign');
  for (const t of TREES) sq(t.x, t.z, 0.25 * t.s, 'tree');
  for (const l of STREET_LIGHTS) sq(l.x, l.z, 0.12, 'lamp');
  // Nebengebäude: schmale Streifen außen vor der Hülle (innen bleibt der Keller frei begehbar)
  const r = OUTBUILDING;
  const t = 0.15;
  out.push(
    { rect: { minX: r.minX - t, maxX: r.maxX + t, minZ: r.minZ - t, maxZ: r.minZ }, tag: 'outbuilding' },
    { rect: { minX: r.minX - t, maxX: r.maxX + t, minZ: r.maxZ, maxZ: r.maxZ + t }, tag: 'outbuilding' },
    { rect: { minX: r.minX - t, maxX: r.minX, minZ: r.minZ, maxZ: r.maxZ }, tag: 'outbuilding' },
    { rect: { minX: r.maxX, maxX: r.maxX + t, minZ: r.minZ, maxZ: r.maxZ }, tag: 'outbuilding' },
  );
  const b = CITY_BOUNDS;
  out.push(
    { rect: { minX: b.minX - 5, maxX: b.minX, minZ: b.minZ - 5, maxZ: b.maxZ + 5 }, tag: 'bounds' },
    { rect: { minX: b.maxX, maxX: b.maxX + 5, minZ: b.minZ - 5, maxZ: b.maxZ + 5 }, tag: 'bounds' },
    { rect: { minX: b.minX, maxX: b.maxX, minZ: b.minZ - 5, maxZ: b.minZ }, tag: 'bounds' },
    { rect: { minX: b.minX, maxX: b.maxX, minZ: b.maxZ, maxZ: b.maxZ + 5 }, tag: 'bounds' },
  );
  return out;
}
