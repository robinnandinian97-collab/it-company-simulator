import { Color, MeshStandardMaterial, SphereGeometry, type Group, type Object3D } from 'three';
import { box, cyl, group, mesh } from '../helpers';

/**
 * Sitzende Person (Mitarbeiter am Schreibtisch). Ursprung = Stuhlmitte am Boden,
 * Blickrichtung lokal −Z (zum Schreibtisch). Einfache Low-Poly-Form ohne Texturen.
 */
const matCache = new Map<string, MeshStandardMaterial>();
const mat = (color: string, roughness = 0.8): MeshStandardMaterial => {
  let m = matCache.get(color);
  if (!m) {
    m = new MeshStandardMaterial({ color: new Color(color), roughness, metalness: 0 });
    matCache.set(color, m);
  }
  return m;
};
const headGeo = new SphereGeometry(0.105, 18, 14);
const hairGeo = new SphereGeometry(0.113, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);

const SKIN = ['#e9c3a6', '#d7a17e', '#b97e57', '#8d5a3b', '#f1d2bb'];
const HAIR = ['#2b1d14', '#5a3a22', '#1a1a1a', '#a0703a', '#c9b48a', '#6b4a3a'];
const PANTS = ['#2a3242', '#3a3a3a', '#283a52', '#4a4038'];

const hash = (s: string): number => {
  let x = 7;
  for (const ch of s) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return x;
};

export interface Person {
  group: Group;
  head: Object3D;
  seed: number;
  /** Oberkörper (Atmen) */
  torso: Object3D;
  /** Unterarme an Ellbogengelenken (Tippen) – nur sitzende Personen */
  hands: Object3D[];
}

export function seatedPerson(id: string, shirt: string): Person {
  const n = hash(id);
  const g = group('person');
  const skin = mat(SKIN[n % SKIN.length], 0.7);
  const hair = mat(HAIR[(n >> 3) % HAIR.length], 0.9);
  const pants = mat(PANTS[(n >> 5) % PANTS.length]);
  const top = mat(shirt);
  const shoe = mat('#1b1b1f', 0.6);

  // Becken und Oberschenkel (sitzend, nach vorn)
  box(0.36, 0.14, 0.3, pants, 0, 0.56, 0.04, g);
  for (const sx of [-1, 1]) {
    box(0.14, 0.13, 0.42, pants, sx * 0.09, 0.56, -0.2, g);
    box(0.12, 0.44, 0.12, pants, sx * 0.09, 0.3, -0.4, g);
    box(0.12, 0.08, 0.25, shoe, sx * 0.09, 0.04, -0.45, g);
  }
  // Oberkörper leicht nach vorn geneigt
  const torso = box(0.4, 0.52, 0.24, top, 0, 0.9, 0.06, g);
  torso.rotation.x = -0.08;
  cyl(0.05, 0.05, 0.08, skin, 0, 1.18, 0.04, g, { seg: 10 });
  const head = group('head');
  head.position.set(0, 1.3, 0.03);
  mesh(headGeo, skin, 0, 0, 0, head);
  const hairCap = mesh(hairGeo, hair, 0, 0.005, 0.012, head);
  hairCap.rotation.x = -0.25;
  g.add(head);
  // Arme zur Tastatur: Unterarm hängt am Ellbogen (für Tippbewegungen)
  const hands: Object3D[] = [];
  for (const sx of [-1, 1]) {
    const upper = box(0.1, 0.3, 0.1, top, sx * 0.25, 0.98, -0.02, g);
    upper.rotation.x = 0.45;
    const elbow = group('elbow');
    elbow.position.set(sx * 0.22, 0.84, -0.1);
    box(0.085, 0.085, 0.3, skin, 0, 0, -0.15, elbow);
    box(0.08, 0.04, 0.08, skin, 0, -0.01, -0.32, elbow);
    g.add(elbow);
    hands.push(elbow);
  }
  return { group: g, head, seed: (n % 1000) / 100, torso, hands };
}

export interface StandingPerson extends Person {
  /** Hüftgelenke (für die Gehbewegung um X drehen) */
  legs: Object3D[];
  /** Schultergelenke */
  arms: Object3D[];
}

/**
 * Stehende Person (Besucher). Ursprung = zwischen den Füßen am Boden, Blickrichtung lokal −Z.
 * Beine und Arme hängen an Gelenken, damit sie beim Gehen pendeln können.
 */
export function standingPerson(id: string, shirt: string, coat?: string): StandingPerson {
  const n = hash(id);
  const g = group('person');
  const skin = mat(SKIN[n % SKIN.length], 0.7);
  const hair = mat(HAIR[(n >> 3) % HAIR.length], 0.9);
  const pants = mat(PANTS[(n >> 5) % PANTS.length]);
  const top = mat(coat ?? shirt);
  const shoe = mat('#1b1b1f', 0.6);

  const legs: Object3D[] = [];
  for (const sx of [-1, 1]) {
    const hip = group('hip');
    hip.position.set(sx * 0.1, 0.9, 0);
    box(0.14, 0.86, 0.15, pants, 0, -0.43, 0, hip);
    box(0.13, 0.08, 0.27, shoe, 0, -0.86, -0.05, hip);
    g.add(hip);
    legs.push(hip);
  }
  box(0.38, 0.16, 0.22, pants, 0, 0.95, 0, g);
  const torso = box(0.42, 0.58, 0.24, top, 0, 1.31, 0, g);
  if (coat) box(0.2, 0.32, 0.005, mat(shirt), 0, 1.44, -0.122, g); // Hemd unter der Jacke
  cyl(0.05, 0.05, 0.08, skin, 0, 1.63, 0, g, { seg: 10 });
  const head = group('head');
  head.position.set(0, 1.76, 0);
  mesh(headGeo, skin, 0, 0, 0, head);
  const hairCap = mesh(hairGeo, hair, 0, 0.005, 0.012, head);
  hairCap.rotation.x = -0.25;
  g.add(head);
  const arms: Object3D[] = [];
  for (const sx of [-1, 1]) {
    const shoulder = group('shoulder');
    shoulder.position.set(sx * 0.26, 1.56, 0);
    box(0.1, 0.34, 0.11, top, 0, -0.17, 0, shoulder);
    box(0.085, 0.3, 0.09, skin, 0, -0.48, 0, shoulder);
    g.add(shoulder);
    arms.push(shoulder);
  }
  return { group: g, head, legs, arms, seed: (n % 1000) / 100, torso, hands: [] };
}
