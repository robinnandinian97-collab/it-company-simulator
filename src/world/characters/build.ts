import {
  Bone,
  BoxGeometry,
  Color,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  CapsuleGeometry,
  LatheGeometry,
  type BufferGeometry,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EYE_COLORS, LOGO_BLUE, SHORT_SLEEVES, SKIN_TONES, type CharacterLook } from '@/data/characters';
import { DIMS, type Joint } from './poses';
import { faceMaterial, FACE_UV, type FaceSpec } from './face';
import { CharacterAnimator } from './animator';

/**
 * Figurenbaukasten (Three.js). Jede Figur ist EIN gehäutetes Mesh (Grafik-Update): Die Körperteile (Becken, Rumpf,
 * Kopf, je zwei Ober-/Unterarme, Ober-/Unterschenkel) werden aus Grundkörpern mit Vertex-Farben gebaut, starr an ihr
 * Gelenk (Knochen) gebunden und zu einer Geometrie zusammengeführt. Nur das Gesicht (Canvas-Textur, Mimik) ist ein
 * eigenes Mesh. Damit kostet eine Figur 2 Draw Calls (+ 1 Schatten) statt vorher 12 (+ 12).
 * Alle Figuren teilen ein Material (`CHARACTER_MATERIAL`): Die Alpha-Komponente der Vertexfarbe trägt die
 * Materialklasse (0 = Haut, 0,5 = Haar, 1 = Stoff/Leder) – Haut glänzt leicht, Stoff ist matt mit feiner Struktur.
 *
 * Rig: root (Füße, Blick −Z) → body (Becken, Hüfthöhe) → spine → neck → Kopf; spine → shoulderL/R → elbowL/R → handL/R;
 * body → hipL/R → kneeL/R. Posen setzt der `CharacterAnimator` (poses.ts).
 */

export const CHARACTER_MATERIAL = new MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0, side: DoubleSide });
CHARACTER_MATERIAL.name = 'character';
CHARACTER_MATERIAL.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vObjPos;
float chHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float chNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(chHash(i), chHash(i + vec3(1,0,0)), f.x), mix(chHash(i + vec3(0,1,0)), chHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(chHash(i + vec3(0,0,1)), chHash(i + vec3(1,0,1)), f.x), mix(chHash(i + vec3(0,1,1)), chHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`,
    )
    .replace(
      '#include <color_fragment>',
      `#if defined( USE_COLOR_ALPHA )
  float chCls = vColor.a;
  diffuseColor.rgb *= vColor.rgb;
  // Stoff: feine Webstruktur + Falten (Rauschen im Modellraum), Haar: Strähnen, Haut: kaum Variation
  float chN = chNoise(vObjPos * 70.0) * 0.6 + chNoise(vObjPos * 14.0) * 0.4;
  float chStr = chCls > 0.75 ? 0.16 : chCls > 0.25 ? 0.22 : 0.05;
  diffuseColor.rgb *= 1.0 - chStr * 0.5 + chN * chStr;
#else
  #include <color_fragment>
#endif`,
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
#if defined( USE_COLOR_ALPHA )
  roughnessFactor = chCls > 0.75 ? 0.86 : chCls > 0.25 ? 0.55 : 0.5;
#endif`,
    );
};
CHARACTER_MATERIAL.customProgramCacheKey = () => 'character-v2';

// ---------------------------------------------------------------- Teile aus Grundkörpern

interface Tf {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

const protos = new Map<string, BufferGeometry>();
const proto = (key: string, make: () => BufferGeometry): BufferGeometry => {
  let g = protos.get(key);
  if (!g) {
    g = make();
    protos.set(key, g);
  }
  return g;
};
const unitSphere = (seg = 16, rings = 12) => proto(`s|${seg}|${rings}`, () => new SphereGeometry(1, seg, rings));
const unitBox = () => proto('b', () => new BoxGeometry(1, 1, 1));

const mtx = new Matrix4();
const q = new Quaternion();
const eul = new Euler();
const vPos = new Vector3();
const vScale = new Vector3();
const tmpColor = new Color();

/** Materialklasse je Farbe der gerade gebauten Figur (Haut 0, Haar 0,5, sonst Stoff 1) */
let curSkin = '';
let curHair = '';
const materialClass = (color: string | Color): number => (typeof color === 'string' ? (color === curSkin ? 0 : color === curHair ? 0.5 : 1) : 1);

class Part {
  private list: BufferGeometry[] = [];

  add(src: BufferGeometry, color: string | Color, t: Tf): void {
    const g = src.clone();
    eul.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0);
    q.setFromEuler(eul);
    vPos.set(t.x ?? 0, t.y ?? 0, t.z ?? 0);
    vScale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    mtx.compose(vPos, q, vScale);
    g.applyMatrix4(mtx);
    const cls = materialClass(color);
    const c = typeof color === 'string' ? tmpColor.set(color) : color;
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      arr[i * 4] = c.r;
      arr[i * 4 + 1] = c.g;
      arr[i * 4 + 2] = c.b;
      arr[i * 4 + 3] = cls;
    }
    g.setAttribute('color', new Float32BufferAttribute(arr, 4));
    this.list.push(g);
  }

  /** Zusammengeführte Geometrie (lokal zum Gelenk) oder null */
  geometry(): BufferGeometry | null {
    if (!this.list.length) return null;
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list = [];
    return merged;
  }

  /** Ellipsoid mit Halbachsen (rx, ry, rz) */
  ellipsoid(rx: number, ry: number, rz: number, color: string | Color, t: Tf = {}, seg = 16): void {
    this.add(unitSphere(seg, Math.max(8, Math.round(seg * 0.75))), color, { ...t, sx: rx, sy: ry, sz: rz });
  }

  sphere(r: number, color: string | Color, t: Tf = {}, seg = 12): void {
    this.ellipsoid(r, r, r, color, t, seg);
  }

  /** Kugelausschnitt (Haare, Mützen, Gesichtsschale, Bärte) – Maße über sx/sy/sz */
  shell(color: string | Color, t: Tf, phiStart: number, phiLength: number, thetaStart: number, thetaLength: number, seg = 22): void {
    const key = `sh|${phiStart.toFixed(3)}|${phiLength.toFixed(3)}|${thetaStart.toFixed(3)}|${thetaLength.toFixed(3)}|${seg}`;
    this.add(proto(key, () => new SphereGeometry(1, seg, Math.max(6, Math.round(seg / 2)), phiStart, phiLength, thetaStart, thetaLength)), color, t);
  }

  /** Drehkörper aus einem Profil [Radius, Höhe] (Rumpf) */
  lathe(profile: [number, number][], color: string | Color, t: Tf = {}): void {
    const key = `l|${profile.map(([r, y]) => `${r.toFixed(4)},${y.toFixed(4)}`).join(';')}`;
    this.add(proto(key, () => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 22)), color, t);
  }

  capsule(r: number, len: number, color: string | Color, t: Tf = {}): void {
    const key = `c|${r.toFixed(4)}|${len.toFixed(4)}`;
    this.add(proto(key, () => new CapsuleGeometry(r, len, 5, 12)), color, t);
  }

  box(w: number, h: number, d: number, color: string | Color, t: Tf = {}): void {
    this.add(unitBox(), color, { ...t, sx: w * (t.sx ?? 1), sy: h * (t.sy ?? 1), sz: d * (t.sz ?? 1) });
  }

  cyl(rt: number, rb: number, h: number, color: string | Color, t: Tf = {}, seg = 16): void {
    const key = `y|${rt.toFixed(4)}|${rb.toFixed(4)}|${h.toFixed(4)}|${seg}`;
    this.add(proto(key, () => new CylinderGeometry(rt, rb, h, seg)), color, t);
  }

  torus(r: number, tube: number, color: string | Color, t: Tf = {}, arc = Math.PI * 2, radial = 6, tubular = 18): void {
    const key = `t|${r.toFixed(4)}|${tube.toFixed(4)}|${arc.toFixed(3)}|${radial}|${tubular}`;
    this.add(proto(key, () => new TorusGeometry(r, tube, radial, tubular, arc)), color, t);
  }

  /** Stab von a nach b (Mikrofonbügel, Werkzeuggriffe) */
  stick(a: [number, number, number], b: [number, number, number], r: number, color: string | Color): void {
    const va = new Vector3(...a);
    const dir = new Vector3(...b).sub(va);
    const len = dir.length();
    const g = proto(`st|${r}`, () => new CylinderGeometry(r, r, 1, 8));
    const quat = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
    const e = new Euler().setFromQuaternion(quat);
    const mid = va.addScaledVector(dir, 0.5);
    this.add(g, color, { x: mid.x, y: mid.y, z: mid.z, rx: e.x, ry: e.y, rz: e.z, sy: len });
  }

  mesh(name: string, castShadow = true): Mesh | null {
    if (!this.list.length) return null;
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list = [];
    if (!merged) return null;
    merged.computeBoundingSphere();
    const m = new Mesh(merged, CHARACTER_MATERIAL);
    m.name = name;
    m.castShadow = castShadow;
    m.receiveShadow = true;
    return m;
  }
}

// ---------------------------------------------------------------- Farben und Maße

const shade = (hex: string, f: number): Color => new Color(hex).multiplyScalar(f);
const hashColor = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
};
const mix = (a: string, b: string, k: number): Color => new Color(a).lerp(new Color(b), k);

export interface BodyDims {
  shoulderX: number;
  chestW: number;
  chestD: number;
  waistW: number;
  hipW: number;
  hipX: number;
  armR: number;
  legR: number;
}

export function bodyDims(l: CharacterLook): BodyDims {
  const w = l.figure === 'w';
  const f = { schlank: 0.9, normal: 1, kraeftig: 1.13, rundlich: 1.07 }[l.body];
  const depth = { schlank: 0.92, normal: 1, kraeftig: 1.08, rundlich: 1.18 }[l.body];
  const limb = { schlank: 0.88, normal: 1, kraeftig: 1.2, rundlich: 1.12 }[l.body];
  return {
    shoulderX: (w ? 0.175 : 0.205) * f,
    chestW: (w ? 0.152 : 0.18) * f,
    chestD: (w ? 0.102 : 0.115) * depth,
    waistW: (w ? 0.128 : 0.156) * (l.body === 'rundlich' ? 1.22 : f),
    hipW: (w ? 0.165 : 0.152) * (l.body === 'rundlich' ? 1.15 : f),
    hipX: (w ? 0.088 : 0.085) * (l.body === 'rundlich' ? 1.1 : f),
    armR: 0.052 * limb * (w ? 0.88 : 1),
    legR: 0.074 * limb * (w ? 0.94 : 1),
  };
}

/**
 * Kopf: Radius, Mittelpunkt über dem Halsgelenk, Ellipsoid-Skalierung. Grafik-Update: Kopf kleiner (Körper ≈ 6,7
 * Kopflängen statt 5,9 – realistischere Proportionen), Hals dafür sichtbar.
 */
export const HEAD = { r: 0.13, cy: 0.138, sx: 0.93, sy: 1.08, sz: 1 };
/** Faktor für absolute Maße, die für den früheren Kopf (0,148 m) entworfen wurden */
const KK = HEAD.r / 0.148;
/** Maßstab für Teile, die für einen Kopfradius von 0,13 m entworfen sind (Hüte, Mützen) */
const HK = HEAD.r / 0.13;
const FRONT = (Math.PI * 3) / 2; // φ der Blickrichtung (−Z) in SphereGeometry

/** Position auf der Kopfoberfläche aus Winkeln (dφ seitlich, θ vom Scheitel), Faktor k über der Haut */
const onHead = (dPhi: number, theta: number, k = 1): { x: number; y: number; z: number } => {
  const phi = FRONT + dPhi;
  return {
    x: -Math.cos(phi) * Math.sin(theta) * HEAD.r * HEAD.sx * k,
    y: HEAD.cy + Math.cos(theta) * HEAD.r * HEAD.sy * k,
    z: Math.sin(phi) * Math.sin(theta) * HEAD.r * HEAD.sz * k,
  };
};
const headScale = (k: number): Tf => ({ y: HEAD.cy, sx: HEAD.r * HEAD.sx * k, sy: HEAD.r * HEAD.sy * k, sz: HEAD.r * HEAD.sz * k });

const sleeveColor = (l: CharacterLook): string => (l.top === 'collegejacke' || l.top === 'uniform' || l.top === 'warnweste' ? l.top2 : l.top === 'bauchfrei' ? SKIN_TONES[l.skin] : l.topColor);
const coversHips = (l: CharacterLook): boolean => ['hoodie', 'mantel', 'arbeitsjacke', 'collegejacke', 'trainingsjacke', 'anzug', 'strickjacke', 'warnweste'].includes(l.top);

// ---------------------------------------------------------------- Kopf

/** Neuere Frisuren (C7) baut nur die Godot-Welt; hier steht die ähnlichste ältere */
const SIMPLE_HAIR: Partial<Record<CharacterLook['hair'], CharacterLook['hair']>> = {
  stoppeln: 'kurz',
  halbglatze: 'glatze',
  tolle: 'scheitel',
  igel: 'kurz',
  irokese: 'undercut',
  afro: 'locken',
  dreads: 'lang',
  pixie: 'kurz',
  pony: 'bob',
  wellen: 'lang',
  zoepfe: 'pferdeschwanz',
  flechtzopf: 'pferdeschwanz',
  doppeldutt: 'dutt',
};

/** Neuere Bärte (C8), ebenso vereinfacht */
const SIMPLE_BEARD: Partial<Record<CharacterLook['beard'], CharacterLook['beard']>> = {
  walross: 'schnurrbart',
  zwirbel: 'schnurrbart',
  hufeisen: 'schnurrbart',
  henriquatre: 'kinnbart',
  unterlippe: 'kinnbart',
  koteletten: 'stoppel',
  kinnriemen: 'stoppel',
  ziegenbart: 'kinnbart',
  langbart: 'vollbart',
  flechtbart: 'vollbart',
};
/** Brillen aus C9: hier nur angenähert */
const SIMPLE_GLASSES: Partial<Record<CharacterLook['glasses'], CharacterLook['glasses']>> = {
  nickel: 'rund',
  randlos: 'rund',
  lesebrille: 'rund',
  horn: 'eckig',
  katzenauge: 'eckig',
  browline: 'eckig',
  schutzbrille: 'eckig',
  pilot: 'sonne',
  rundsonne: 'sonne',
  sport: 'sonne',
  herz: 'sonne',
};
const simpleBeard = (l: CharacterLook): CharacterLook['beard'] => SIMPLE_BEARD[l.beard] ?? l.beard;

function buildHead(l: CharacterLook): Part {
  const p = new Part();
  const skin = SKIN_TONES[l.skin];
  const hair = l.hairColor;
  const R = HEAD.r;
  p.ellipsoid(R * HEAD.sx, R * HEAD.sy, R * HEAD.sz, skin, { y: HEAD.cy }, 24);
  // Ohren, Nase, Kinn/Kiefer (Kopf nicht als reine Kugel)
  for (const s of [-1, 1]) p.ellipsoid(0.014 * KK, 0.027 * KK, 0.021 * KK, skin, { x: s * R * HEAD.sx * 0.97, y: HEAD.cy - 0.006, z: 0.008 }, 10);
  const nose = onHead(0, 1.78, 0.97);
  p.ellipsoid(0.017 * KK, 0.021 * KK, 0.024 * KK, skin, nose, 10);
  // Hals (Übergang Rumpf → Kopf)
  p.cyl(0.046, 0.05, 0.1, skin, { y: 0.0 }, 12);

  const covered = l.headwear !== 'keine';
  const hs = (k: number, tilt: number, thetaLen: number, color: string | Color = hair) => p.shell(color, { ...headScale(k), rx: tilt }, 0, Math.PI * 2, 0, thetaLen);
  const backShell = (k: number, th0: number, th1: number, open = 2.0) => p.shell(hair, headScale(k), Math.PI / 2 - (Math.PI * 2 - open) / 2, Math.PI * 2 - open, th0, th1 - th0);
  switch (SIMPLE_HAIR[l.hair] ?? l.hair) {
    case 'kurz':
      hs(1.055, 0.32, Math.PI * 0.5);
      break;
    case 'scheitel':
      hs(1.06, 0.3, Math.PI * 0.5);
      if (!covered) {
        const f = onHead(0.25, 0.75, 1.05);
        p.ellipsoid(0.085, 0.032, 0.06, hair, { ...f, rz: -0.35, rx: 0.35 });
        p.ellipsoid(0.07, 0.04, 0.09, hair, { ...onHead(-0.5, 0.55, 1.0) });
      }
      break;
    case 'locken':
      hs(1.07, 0.3, Math.PI * 0.52);
      if (!covered)
        for (let i = 0; i < 20; i++) {
          const a = i * 2.39996;
          const th = 0.2 + (i / 20) * 1.15;
          const dPhi = (a % (Math.PI * 2)) - Math.PI;
          if (Math.abs(dPhi) < 0.75 && th > 0.9) continue; // Stirn freilassen
          p.sphere((0.036 + (i % 3) * 0.004) * KK, shade(hair, 0.9 + (i % 4) * 0.06), onHead(dPhi, th, 1.07), 8);
        }
      break;
    case 'undercut':
      hs(1.03, 0.3, Math.PI * 0.55, mix(hair, SKIN_TONES[l.skin], 0.45));
      if (!covered) p.ellipsoid(R * 0.86, R * 0.34, R * 0.95, hair, { y: HEAD.cy + R * 0.74, z: -R * 0.08, rx: -0.18 });
      break;
    case 'glatze':
      break;
    case 'dutt':
      hs(1.055, 0.28, Math.PI * 0.5);
      if (!covered) p.sphere(0.058, hair, { y: HEAD.cy + R * 0.92, z: R * 0.5 });
      break;
    case 'pferdeschwanz':
      hs(1.055, 0.28, Math.PI * 0.5);
      p.sphere(0.026, shade(hair, 0.7), { y: HEAD.cy + R * 0.35, z: R * 1.02 }, 8);
      p.capsule(0.034, 0.16, hair, { y: HEAD.cy + R * 0.35 - 0.1, z: R * 1.12, rx: -0.3 });
      break;
    case 'bob':
      hs(1.07, 0.3, Math.PI * 0.5);
      backShell(1.09, Math.PI * 0.42, Math.PI * 0.72);
      break;
    case 'lang':
      hs(1.07, 0.3, Math.PI * 0.5);
      backShell(1.09, Math.PI * 0.42, Math.PI * 0.8);
      p.capsule(0.075, 0.2, hair, { y: HEAD.cy - 0.2, z: R * 0.72, sx: 1.45, sz: 0.5 });
      for (const s of [-1, 1]) p.capsule(0.034, 0.12, hair, { x: s * R * 0.86, y: HEAD.cy - 0.11, z: R * 0.05 });
      break;
  }

  // Bärte
  const beard = simpleBeard(l);
  if (beard === 'schnurrbart' || beard === 'vollbart') p.capsule(0.012, 0.05, shade(hair, 0.95), { ...onHead(0, 1.9, 1.02), rz: Math.PI / 2, sy: 1 });
  if (beard === 'kinnbart') p.ellipsoid(0.034, 0.026, 0.02, hair, onHead(0, 2.38, 1.0));
  if (beard === 'vollbart') {
    p.shell(hair, headScale(1.04), FRONT - 1.35, 2.7, 2.1, 0.75);
    for (const s of [-1, 1]) p.shell(hair, headScale(1.035), FRONT + s * 1.1 - 0.4, 0.8, 1.45, 0.75);
  }

  // Brillen
  const glasses = SIMPLE_GLASSES[l.glasses] ?? l.glasses;
  if (glasses !== 'keine') {
    const ey = HEAD.cy + Math.cos(1.52) * R * HEAD.sy;
    const ez = -R * 1.045;
    const frame = glasses === 'sonne' ? '#151515' : glasses === 'rund' ? '#5a3a24' : '#1c1c1e';
    for (const s of [-1, 1]) {
      const x = s * 0.036 * KK;
      if (glasses === 'eckig') p.torus(0.02 * KK, 0.0028, frame, { x, y: ey, z: ez, rz: Math.PI / 4, sx: 1.28, sy: 0.92 }, Math.PI * 2, 5, 4);
      else p.torus(0.021 * KK, 0.0026, frame, { x, y: ey, z: ez }, Math.PI * 2, 5, 16);
      if (glasses === 'sonne') p.ellipsoid(0.022 * KK, 0.018 * KK, 0.005, '#0d0f12', { x, y: ey, z: ez });
      p.box(0.003, 0.004, 0.115, frame, { x: s * R * HEAD.sx * 1.02, y: ey + 0.004, z: -R * 0.48 });
    }
    p.box(0.024, 0.004, 0.004, frame, { y: ey + 0.006, z: ez - 0.003 });
  }

  // Kopfbedeckung
  const hw = l.headwearColor;
  switch (l.headwear) {
    case 'cap':
      p.shell(hw, { ...headScale(1.1), rx: 0.14 }, 0, Math.PI * 2, 0, Math.PI * 0.5);
      p.cyl(0.09, 0.09, 0.008, shade(hw, 0.9), { ...onHead(0, 1.22, 1.1), z: -R * 1.12, rx: -0.12, sz: 1.2 });
      p.sphere(0.012, shade(hw, 0.8), { y: HEAD.cy + R * HEAD.sy * 1.1 });
      break;
    case 'muetze':
      p.shell(hw, { ...headScale(1.12), rx: 0.26 }, 0, Math.PI * 2, 0, Math.PI * 0.5);
      p.torus(1, 0.16, shade(hw, 0.85), { y: HEAD.cy, sx: R * HEAD.sx * 1.13, sy: R * HEAD.sz * 1.13, sz: 0.12, rx: Math.PI / 2 + 0.26 });
      break;
    case 'hut':
      p.cyl(0.092 * HK, 0.104 * HK, 0.1, hw, { y: HEAD.cy + R * 0.82 });
      p.cyl(0.106 * HK, 0.106 * HK, 0.022, shade(hw, 0.55), { y: HEAD.cy + R * 0.48 });
      p.cyl(0.19 * HK, 0.19 * HK, 0.01, hw, { y: HEAD.cy + R * 0.42, sz: 0.92 });
      break;
    case 'helm':
      p.shell(hw, { ...headScale(1.17), rx: 0.1 }, 0, Math.PI * 2, 0, Math.PI * 0.5);
      p.cyl(R * 1.32, R * 1.32, 0.012, hw, { y: HEAD.cy + 0.008, z: -0.012 }, 22);
      p.box(0.022, 0.026, 0.24, shade(hw, 0.92), { y: HEAD.cy + R * HEAD.sy * 1.15 });
      break;
    case 'polizei':
      p.cyl(0.13 * HK, 0.116 * HK, 0.075, hw, { y: HEAD.cy + R * 0.78 }, 20);
      p.cyl(0.118 * HK, 0.118 * HK, 0.026, '#111111', { y: HEAD.cy + R * 0.5 }, 20);
      p.cyl(0.08 * HK, 0.08 * HK, 0.008, '#0c0c0c', { y: HEAD.cy + R * 0.42, z: -R * 0.98, rx: -0.3, sz: 0.75 });
      p.sphere(0.014, '#d4af37', { y: HEAD.cy + R * 0.72, z: -R * 0.99 }, 8);
      break;
    case 'kapuze':
      p.shell(l.topColor, headScale(1.2), Math.PI / 2 - 2.35, 4.7, 0, Math.PI * 0.74);
      break;
  }

  // Headset / Kopfhörer
  if (l.audio !== 'keins') {
    const big = l.audio === 'kopfhoerer';
    const band = big ? '#1e1f22' : '#2a2c30';
    const k = l.headwear === 'keine' || l.headwear === 'kapuze' ? 1.1 : 1.2;
    p.torus(1, 0.05, band, { y: HEAD.cy, sx: R * HEAD.sx * (k + 0.04), sy: R * HEAD.sy * k, sz: 0.16 }, Math.PI, 6, 18);
    for (const s of [-1, 1]) {
      if (!big && s < 0) {
        p.cyl(0.024, 0.024, 0.016, band, { x: s * R * HEAD.sx * 1.06, y: HEAD.cy, rz: Math.PI / 2 });
        continue;
      }
      p.cyl(big ? 0.046 : 0.032, big ? 0.046 : 0.032, big ? 0.036 : 0.024, band, { x: s * R * HEAD.sx * (big ? 1.12 : 1.08), y: HEAD.cy, rz: Math.PI / 2 });
    }
    if (!big) {
      const mouth = onHead(0.18, 2.0, 1.12);
      p.stick([R * HEAD.sx * 1.08, HEAD.cy - 0.012, -0.012], [mouth.x, mouth.y, mouth.z], 0.004, band);
      p.sphere(0.009, '#111111', mouth, 8);
    }
  }
  return p;
}

// ---------------------------------------------------------------- Rumpf

function buildTorso(l: CharacterLook, d: BodyDims): Part {
  const p = new Part();
  const skin = SKIN_TONES[l.skin];
  const top = l.topColor;
  const t2 = l.top2;
  const crop = l.top === 'bauchfrei';
  const inner = l.top === 'warnweste' || l.top === 'uniform' ? t2 : top;
  const front = (k = 1) => -d.chestD * k;
  // Rumpf als Drehkörper: Taille → Brust → abgerundete Schultern (Tiefe über die Z-Skalierung)
  const belly = l.body === 'rundlich' ? 1.12 : 1;
  const profile: [number, number][] = [
    [d.waistW * 0.94, -0.05],
    [d.waistW, 0.04],
    [d.waistW * belly, 0.13],
    [d.waistW + (d.chestW - d.waistW) * 0.6, 0.22],
    [d.chestW, 0.3],
    [d.chestW * 1.02, 0.36],
    [d.chestW * 0.94, 0.42],
    [d.chestW * 0.72, 0.465],
    [d.chestW * 0.4, 0.495],
    [0.001, 0.505],
  ];
  const depth = { sz: d.chestD / d.chestW };
  if (crop) {
    p.lathe(profile.slice(0, 5), skin, depth);
    p.lathe(profile.slice(3).map(([r, y]) => [r * 1.015, y] as [number, number]), top, depth);
  } else p.lathe(profile, inner, depth);
  if (l.body === 'rundlich') p.ellipsoid(d.waistW * 0.78, 0.12, d.chestD * 0.75, crop ? skin : inner, { y: 0.12, z: -d.chestD * 0.42 }, 16);
  if (l.figure === 'w') p.ellipsoid(d.chestW * 0.8, 0.05, 0.03, inner, { y: 0.31, z: front(0.84) }, 14);
  const shoulderColor = l.top === 'warnweste' ? top : sleeveColor(l);
  // Schultergelenk (Deltamuskel) – flacher als eine Kugel, damit die Schulter nicht wulstig wirkt
  for (const s of [-1, 1]) p.ellipsoid(d.armR * 1.08, d.armR * 0.98, d.armR * 1.02, shoulderColor, { x: s * d.shoulderX * 0.95, y: DIMS.spineToShoulder - 0.018 }, 12);
  p.cyl(0.046, 0.054, 0.12, skin, { y: 0.5 }, 12);
  // Schlüsselbein-/Trapezlinie: Schultern laufen schräg zum Hals (keine waagerechte „Kastenschulter“)
  for (const s of [-1, 1]) p.ellipsoid(d.shoulderX * 0.62, 0.045, d.chestD * 0.8, l.top === 'warnweste' ? top : inner, { x: s * d.shoulderX * 0.45, y: DIMS.spineToShoulder + 0.01, rz: s * -0.32 }, 12);

  // Westen: Überzug in der Hauptfarbe (Warnweste, Polizeiweste)
  if (l.top === 'warnweste' || l.top === 'uniform')
    p.lathe(profile.slice(1, 8).map(([r, y]) => [r * 1.05, y] as [number, number]), top, { sz: (d.chestD / d.chestW) * 1.03 });
  switch (l.top) {
    case 'hoodie':
      p.ellipsoid(0.12, 0.07, 0.08, shade(top, 0.88), { y: 0.45, z: 0.075 });
      p.box(0.2, 0.08, 0.02, shade(top, 0.9), { y: 0.1, z: front(1.02) });
      for (const s of [-1, 1]) p.cyl(0.005, 0.005, 0.09, '#d8dadf', { x: s * 0.028, y: 0.37, z: front(1.0) - 0.012 }, 6);
      break;
    case 'tshirt':
    case 'bauchfrei':
      if (!crop) p.torus(0.055, 0.011, shade(top, 0.85), { y: 0.47, rx: Math.PI / 2 });
      break;
    case 'polo':
    case 'hemd':
    case 'bluse': {
      const collar = l.top === 'polo' ? shade(top, 0.92) : top;
      for (const s of [-1, 1]) p.box(0.07, 0.022, 0.05, collar, { x: s * 0.038, y: 0.475, z: -0.03, rz: s * 0.45, rx: -0.35 });
      p.box(0.024, l.top === 'polo' ? 0.09 : 0.36, 0.008, shade(top, 0.9), { y: l.top === 'polo' ? 0.41 : 0.26, z: front(1.0) - 0.002 });
      for (const y of l.top === 'polo' ? [0.43, 0.39] : [0.4, 0.32, 0.24, 0.16]) p.sphere(0.0055, '#e8e8e8', { y, z: front(1.0) - 0.007 }, 6);
      if (l.top === 'hemd') p.box(0.06, 0.06, 0.008, shade(top, 0.92), { x: 0.07, y: 0.32, z: front(0.93) });
      break;
    }
    case 'anzug':
      p.box(0.08, 0.2, 0.012, '#eef0f2', { y: 0.36, z: front(0.98) });
      p.box(0.028, 0.2, 0.012, t2, { y: 0.32, z: front(1.0) - 0.01 });
      p.box(0.034, 0.026, 0.016, shade(t2, 0.8), { y: 0.44, z: front(0.95) - 0.012 });
      for (const s of [-1, 1]) p.box(0.04, 0.22, 0.012, shade(top, 0.78), { x: s * 0.058, y: 0.35, z: front(1.0) - 0.006, rz: s * -0.32 });
      for (const y of [0.17, 0.1]) p.sphere(0.007, '#111111', { y, z: front(0.97) - 0.006 }, 6);
      break;
    case 'arbeitsjacke':
      for (const s of [-1, 1]) p.box(0.075, 0.065, 0.014, shade(top, 0.82), { x: s * 0.075, y: 0.31, z: front(0.9) });
      p.box(d.chestW * 1.9, 0.024, 0.012, '#c9d0d6', { y: 0.16, z: front(0.98) });
      p.box(d.chestW * 1.9, 0.024, 0.012, '#c9d0d6', { y: 0.16, z: d.chestD * 0.98 });
      p.box(0.008, 0.4, 0.01, '#7c8288', { y: 0.24, z: front(1.0) - 0.004 });
      p.torus(0.056, 0.014, shade(top, 0.85), { y: 0.46, rx: Math.PI / 2 });
      break;
    case 'warnweste':
      for (const y of [0.13, 0.24])
        for (const z of [front(1.08), d.chestD * 1.08]) p.box(d.chestW * 1.95, 0.028, 0.01, '#dfe4e8', { y, z });
      break;
    case 'mantel':
      for (const s of [-1, 1]) p.box(0.05, 0.16, 0.014, shade(top, 0.85), { x: s * 0.06, y: 0.39, z: front(0.98), rz: s * -0.4 });
      p.box(d.waistW * 2.05, 0.035, d.chestD * 1.9, shade(top, 0.75), { y: 0.06 });
      for (const s of [-1, 1]) for (const y of [0.22, 0.14]) p.sphere(0.008, shade(top, 0.5), { x: s * 0.045, y, z: front(0.96) - 0.005 }, 6);
      p.torus(0.06, 0.02, shade(top, 0.9), { y: 0.46, rx: Math.PI / 2 });
      break;
    case 'uniform':
      p.box(0.12, 0.032, 0.006, '#e8ecf0', { y: 0.34, z: front(1.08) - 0.004 });
      p.sphere(0.012, '#d4af37', { x: -0.075, y: 0.39, z: front(1.0) - 0.004 }, 8);
      p.box(0.045, 0.07, 0.03, '#111111', { x: 0.09, y: 0.4, z: front(0.8) });
      p.torus(0.054, 0.012, t2, { y: 0.46, rx: Math.PI / 2 });
      break;
    case 'strickjacke':
      p.box(0.06, 0.4, 0.01, t2, { y: 0.26, z: front(1.0) - 0.002 });
      for (const y of [0.36, 0.28, 0.2, 0.12]) p.sphere(0.007, shade(top, 0.6), { x: 0.036, y, z: front(0.98) - 0.006 }, 6);
      break;
    case 'collegejacke':
      p.torus(0.055, 0.013, t2, { y: 0.46, rx: Math.PI / 2 });
      p.ellipsoid(d.waistW * 1.02, 0.025, d.chestD * 0.98, t2, { y: 0.02 });
      p.box(0.05, 0.05, 0.006, t2, { x: -0.08, y: 0.33, z: front(0.9) });
      break;
    case 'trainingsjacke':
      p.box(0.008, 0.42, 0.01, '#c0c4c8', { y: 0.25, z: front(1.0) - 0.004 });
      p.torus(0.054, 0.013, top, { y: 0.465, rx: Math.PI / 2 });
      break;
  }
  if (l.logo) {
    const x = -0.075;
    const z = front(0.92) - 0.006;
    p.box(0.046, 0.034, 0.004, '#dfe6ee', { x, y: 0.35, z });
    p.box(0.037, 0.025, 0.005, LOGO_BLUE, { x, y: 0.352, z: z - 0.001 });
    p.box(0.014, 0.01, 0.004, '#dfe6ee', { x, y: 0.328, z });
  }
  // Accessoires am Rumpf
  if (l.extra === 'kette') p.torus(0.07, 0.006, '#d6b14a', { y: 0.415, z: front(0.5), rx: 1.15 }, Math.PI * 2, 5, 22);
  if (l.extra === 'rucksack') {
    // Farbe je Figur (nicht alle gleich), mit Deckel und Fronttasche
    const bag = ['#2f3a48', '#7a2f2f', '#3d5a3a', '#1e1f22', '#c8892e', '#5b4a7a'][Math.abs(hashColor(l.topColor + l.hairColor)) % 6];
    p.box(0.25, 0.32, 0.13, bag, { y: 0.27, z: d.chestD + 0.065 });
    p.ellipsoid(0.125, 0.05, 0.068, shade(bag, 0.9), { y: 0.43, z: d.chestD + 0.065 }, 12);
    p.box(0.18, 0.12, 0.04, shade(bag, 0.85), { y: 0.18, z: d.chestD + 0.145 });
    for (const s of [-1, 1]) p.box(0.03, 0.34, 0.012, shade(bag, 0.7), { x: s * 0.08, y: 0.3, z: front(0.95) - 0.004, rx: 0.05 });
  }
  if (l.extra === 'umhaengetasche') {
    p.box(0.026, 0.52, 0.008, '#4a3426', { y: 0.24, z: front(1.0) - 0.006, rz: 0.72 });
    p.box(0.026, 0.52, 0.008, '#4a3426', { y: 0.24, z: d.chestD + 0.004, rz: -0.72 });
  }
  return p;
}

// ---------------------------------------------------------------- Becken und Beine

function buildPelvis(l: CharacterLook, d: BodyDims): Part {
  const p = new Part();
  const bottom = l.bottom === 'rock' ? l.bottomColor : l.bottomColor;
  p.ellipsoid(d.hipW, 0.115, d.chestD * 0.95, bottom, { y: 0.03 }, 16);
  if (['jeans', 'chino', 'cargo', 'anzughose'].includes(l.bottom)) {
    p.cyl(1, 1, 1, '#2a2420', { y: 0.1, sx: d.hipW * 0.99, sy: 0.03, sz: d.chestD * 0.93 }, 18);
    p.box(0.03, 0.022, 0.01, '#b9bcc0', { y: 0.1, z: -d.chestD * 0.95 });
  }
  if (coversHips(l)) p.ellipsoid(d.hipW * 1.04, 0.07, d.chestD * 1.0, l.top === 'warnweste' ? l.top2 : l.topColor, { y: 0.1 }, 16);
  if (l.bottom === 'rock') p.cyl(1, 1.32, 0.42, bottom, { y: -0.16, sx: d.hipW * 1.02, sz: d.chestD * 1.02 }, 20);
  if (l.top === 'mantel') p.cyl(1, 1.28, 0.5, l.topColor, { y: -0.2, sx: d.hipW * 1.08, sz: d.chestD * 1.12 }, 20);
  if (l.extra === 'werkzeugtasche') {
    p.box(0.1, 0.15, 0.09, '#2b2622', { x: d.hipW + 0.035, y: -0.02, z: -0.01 });
    p.cyl(0.008, 0.008, 0.08, '#d23b2f', { x: d.hipW + 0.02, y: 0.08, z: -0.03 }, 6);
    p.cyl(0.008, 0.008, 0.07, '#f0c419', { x: d.hipW + 0.05, y: 0.075, z: 0.0 }, 6);
  }
  if (l.extra === 'umhaengetasche') p.box(0.2, 0.15, 0.06, '#5b3f2c', { x: -(d.hipW + 0.035), y: 0.0, rz: 0.08 });
  return p;
}

function buildThigh(l: CharacterLook, d: BodyDims, side: number): Part {
  const p = new Part();
  const skinLeg = l.bottom === 'rock';
  const c = skinLeg ? SKIN_TONES[l.skin] : l.bottomColor;
  p.capsule(d.legR, DIMS.thigh - 0.1, c, { y: -DIMS.thigh / 2 });
  if (l.bottom === 'cargo') p.box(0.028, 0.09, 0.085, shade(l.bottomColor, 0.82), { x: side * (d.legR + 0.004), y: -0.24 });
  if (l.top === 'mantel') p.capsule(d.legR * 1.25, 0.1, l.topColor, { y: -0.12 });
  return p;
}

function buildShin(l: CharacterLook, d: BodyDims): Part {
  const p = new Part();
  const c = l.bottom === 'rock' ? SKIN_TONES[l.skin] : l.bottomColor;
  const r = d.legR * 0.84;
  p.sphere(d.legR * 0.95, c, {}, 10); // Knie
  p.capsule(r, DIMS.shin - 0.12, c, { y: -DIMS.shin / 2 + 0.02 });
  if (l.bottom === 'jogginghose') p.cyl(r * 1.05, r * 1.05, 0.04, shade(c, 0.85), { y: -DIMS.shin + 0.06 }, 12);
  // Schuhe (Sohle bei −shin−foot)
  const ankle = -DIMS.shin;
  const sole = ankle - DIMS.foot;
  const sc = l.shoeColor;
  const soleColor = l.shoes === 'sneaker' ? '#f4f4f2' : shade(sc, 0.45);
  p.ellipsoid(0.056, 0.042, 0.118, sc, { y: sole + 0.045, z: -0.045 }, 14);
  p.box(0.1, l.shoes === 'stiefel' ? 0.03 : 0.022, 0.24, soleColor, { y: sole + 0.012, z: -0.045 });
  if (l.shoes === 'stiefel') p.cyl(0.058, 0.06, 0.13, sc, { y: ankle - 0.01 }, 12);
  if (l.shoes === 'sneaker') p.box(0.06, 0.01, 0.05, '#f4f4f2', { y: sole + 0.065, z: -0.08, rx: 0.4 });
  return p;
}

// ---------------------------------------------------------------- Arme

function buildUpperArm(l: CharacterLook, d: BodyDims, side: number): Part {
  const p = new Part();
  const skin = SKIN_TONES[l.skin];
  const sleeve = l.top === 'warnweste' ? l.top2 : sleeveColor(l);
  const len = DIMS.upperArm;
  if (SHORT_SLEEVES.includes(l.top)) {
    if (l.top !== 'bauchfrei') p.capsule(d.armR * 1.15, 0.06, sleeve, { y: -0.06 });
    p.capsule(d.armR, len - 0.1, skin, { y: -len / 2 - 0.01 });
  } else p.capsule(d.armR * 1.06, len - 0.09, sleeve, { y: -len / 2 });
  if (l.top === 'trainingsjacke') p.box(0.01, len - 0.02, 0.012, '#eceff2', { x: side * d.armR * 1.05, y: -len / 2 });
  return p;
}

function buildForearm(l: CharacterLook, d: BodyDims, side: number): Part {
  const p = new Part();
  const skin = SKIN_TONES[l.skin];
  const long = !SHORT_SLEEVES.includes(l.top);
  const len = DIMS.forearm;
  const r = d.armR * 0.9;
  const fc = long ? (l.top === 'warnweste' ? l.top2 : sleeveColor(l)) : skin;
  p.sphere(d.armR * (long ? 1.04 : 0.98), fc, {}, 10); // Ellbogen
  p.capsule(long ? r * 1.06 : r, len - 0.1, fc, { y: -len / 2 + 0.01 });
  if (long) p.cyl(r * 1.12, r * 1.12, 0.03, shade(l.top === 'warnweste' ? l.top2 : sleeveColor(l), 0.85), { y: -len + 0.04 }, 10);
  if (l.top === 'trainingsjacke') p.box(0.01, len - 0.06, 0.012, '#eceff2', { x: side * r * 1.05, y: -len / 2 + 0.01 });
  // Hand mit Daumen
  p.ellipsoid(0.034, 0.048, 0.022, skin, { y: -len - 0.025 }, 10);
  p.capsule(0.011, 0.025, skin, { x: -side * 0.026, y: -len - 0.008, z: -0.012, rz: side * 0.5 });
  // Taschen in der linken Hand bzw. am Unterarm
  if (side < 0 && l.extra === 'aktentasche') {
    p.box(0.3, 0.22, 0.08, '#3b2a1e', { y: -len - 0.19 });
    p.box(0.08, 0.012, 0.015, '#2a1d14', { y: -len - 0.065 });
  }
  if (side < 0 && l.extra === 'handtasche') {
    p.box(0.2, 0.15, 0.08, '#6b3a2c', { x: -0.05, y: -0.17, z: 0.0 });
    p.torus(0.05, 0.006, '#4a281e', { x: -0.03, y: -0.08, ry: Math.PI / 2 }, Math.PI, 5, 10);
  }
  if (side > 0 && l.extra === 'einkaufstasche') {
    // Papier-/Stofftasche in der rechten Hand (Henkel um die Hand)
    const bag = ['#c9a77a', '#e8e2d2', '#3f6b4a', '#b23a32'][Math.abs(hashColor(l.topColor)) % 4];
    p.box(0.26, 0.3, 0.13, bag, { y: -len - 0.25 });
    p.box(0.262, 0.02, 0.132, shade(bag, 0.8), { y: -len - 0.11 });
    for (const s of [-1, 1]) p.box(0.01, 0.1, 0.01, shade(bag, 0.7), { x: s * 0.05, y: -len - 0.06 });
  }
  return p;
}

// ---------------------------------------------------------------- Figur

export interface Character {
  root: Group;
  look: CharacterLook;
  seed: number;
  /** Größenfaktor (root.scale) */
  scale: number;
  /** Becken-Knochen (Höhe/Versatz setzt der Animator) */
  body: Object3D;
  spine: Object3D;
  neck: Object3D;
  joints: Record<Joint, Object3D>;
  handL: Group;
  handR: Group;
  face: Mesh;
  faceSpec: FaceSpec;
  anim: CharacterAnimator;
  /** Gegenstände in der Hand (bei Bedarf angelegt) */
  props: { phone?: Mesh; cup?: Mesh; box?: Mesh };
}

const grp = (name: string, x = 0, y = 0, z = 0): Group => {
  const g = new Group();
  g.name = name;
  g.position.set(x, y, z);
  return g;
};
const bone = (name: string, x = 0, y = 0, z = 0): Bone => {
  const b = new Bone();
  b.name = name;
  b.position.set(x, y, z);
  return b;
};

/**
 * Figur aus einem Aussehen bauen. Ursprung = zwischen den Füßen am Boden, Blickrichtung lokal −Z.
 * Die Gruppe heißt `person` (vom statischen Batching ausgenommen).
 */
export function createCharacter(look: CharacterLook, seed = 0): Character {
  const d = bodyDims(look);
  curSkin = SKIN_TONES[look.skin];
  curHair = look.hairColor;
  const root = grp('person');
  const body = bone('body', 0, DIMS.hip, 0);
  root.add(body);
  // Teile je Knochen sammeln (lokal zum Gelenk); am Ende in Modellkoordinaten zu einem gehäuteten Mesh
  const bones: Bone[] = [];
  const parts: { bone: Bone; geo: BufferGeometry }[] = [];
  const add = (b: Bone, part: Part) => {
    const g = part.geometry();
    if (g) parts.push({ bone: b, geo: g });
  };
  bones.push(body);
  add(body, buildPelvis(look, d));
  const spine = bone('spine', 0, DIMS.spineBase, 0);
  body.add(spine);
  bones.push(spine);
  add(spine, buildTorso(look, d));
  const neck = bone('neck', 0, 0.5, 0);
  spine.add(neck);
  bones.push(neck);
  add(neck, buildHead(look));

  // Gesicht: Kugelschale vor dem Kopf mit Canvas-Textur
  const faceSpec: FaceSpec = {
    skin: SKIN_TONES[look.skin],
    eye: EYE_COLORS[look.eyes],
    brow: look.hairColor,
    figure: look.figure,
    age: look.age,
    variant: look.face,
    stubble: ['stoppel', 'vollbart'].includes(simpleBeard(look)) ? look.hairColor : null,
  };
  const faceGeo = proto('face', () => new SphereGeometry(1, 28, 22, FRONT - FACE_UV.phi / 2, FACE_UV.phi, FACE_UV.thetaStart, FACE_UV.thetaLength));
  const face = new Mesh(faceGeo, faceMaterial(faceSpec, 'neutral'));
  face.name = 'face';
  face.position.set(0, HEAD.cy, 0);
  face.scale.set(HEAD.r * HEAD.sx * 1.008, HEAD.r * HEAD.sy * 1.008, HEAD.r * HEAD.sz * 1.008);
  face.castShadow = false;
  face.receiveShadow = false;
  face.renderOrder = 1;
  neck.add(face);

  const joints = {} as Record<Joint, Object3D>;
  joints.spine = spine;
  joints.neck = neck;
  const hands: Group[] = [];
  for (const [side, s] of [['L', -1], ['R', 1]] as const) {
    const shoulder = bone(`shoulder${side}`, s * d.shoulderX, DIMS.spineToShoulder, 0);
    spine.add(shoulder);
    add(shoulder, buildUpperArm(look, d, s));
    const elbow = bone(`elbow${side}`, 0, -DIMS.upperArm, 0);
    shoulder.add(elbow);
    add(elbow, buildForearm(look, d, s));
    const hand = grp(`hand${side}`, 0, -DIMS.forearm - 0.03, 0);
    elbow.add(hand);
    hands.push(hand);
    const hip = bone(`hip${side}`, s * d.hipX, 0, 0);
    body.add(hip);
    add(hip, buildThigh(look, d, s));
    const knee = bone(`knee${side}`, 0, -DIMS.thigh, 0);
    hip.add(knee);
    add(knee, buildShin(look, d));
    bones.push(shoulder, elbow, hip, knee);
    joints[`shoulder${side}`] = shoulder;
    joints[`elbow${side}`] = elbow;
    joints[`hip${side}`] = hip;
    joints[`knee${side}`] = knee;
  }

  // Ruhepose (alle Gelenke 0) → Teile in Modellkoordinaten, starr an ihren Knochen gebunden
  root.updateMatrixWorld(true);
  const geos: BufferGeometry[] = [];
  for (const { bone: b, geo } of parts) {
    geo.applyMatrix4(b.matrixWorld);
    const n = geo.attributes.position.count;
    const idx = new Uint16Array(n * 4);
    const w = new Float32Array(n * 4);
    const bi = bones.indexOf(b);
    for (let i = 0; i < n; i++) {
      idx[i * 4] = bi;
      w[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new Uint16BufferAttribute(idx, 4));
    geo.setAttribute('skinWeight', new Float32BufferAttribute(w, 4));
    geos.push(geo);
  }
  const merged = mergeGeometries(geos, false)!;
  for (const g of geos) g.dispose();
  merged.computeBoundingSphere();
  const skin = new SkinnedMesh(merged, CHARACTER_MATERIAL);
  skin.name = 'body';
  skin.castShadow = true;
  skin.receiveShadow = true;
  root.add(skin);
  skin.bind(new Skeleton(bones));
  root.scale.setScalar(look.height);

  const ch = { root, look, seed, scale: look.height, body, spine, neck, joints, handL: hands[0], handR: hands[1], face, faceSpec, props: {} } as Omit<Character, 'anim'> as Character;
  ch.anim = new CharacterAnimator(ch);
  ch.anim.update(0);
  return ch;
}

// ---------------------------------------------------------------- Gegenstände in der Hand

export function phoneProp(ch: Character): Mesh {
  if (!ch.props.phone) {
    const p = new Part();
    p.box(0.07, 0.14, 0.012, '#16181c');
    p.box(0.062, 0.126, 0.002, '#3b6fa8', { z: -0.007 });
    const m = p.mesh('phone')!;
    m.position.set(0, -0.02, -0.03);
    m.rotation.set(-0.3, 0, 0);
    ch.handR.add(m);
    ch.props.phone = m;
  }
  return ch.props.phone;
}

export function cupProp(ch: Character): Mesh {
  if (!ch.props.cup) {
    const p = new Part();
    p.cyl(0.034, 0.028, 0.1, '#f2efe8', {}, 12);
    p.cyl(0.036, 0.031, 0.045, '#8a5a33', { y: -0.005 }, 12);
    p.cyl(0.037, 0.037, 0.008, '#1c1c1c', { y: 0.052 }, 12);
    const m = p.mesh('cup')!;
    m.position.set(0, -0.03, -0.035);
    ch.handR.add(m);
    ch.props.cup = m;
  }
  return ch.props.cup;
}

/** Karton vor dem Körper (Lieferant, Lagerarbeiter) */
export function boxProp(ch: Character): Mesh {
  if (!ch.props.box) {
    const p = new Part();
    p.box(0.42, 0.3, 0.32, '#b98b56');
    p.box(0.425, 0.04, 0.325, '#d8c49c', { y: 0.02 });
    const m = p.mesh('box')!;
    m.position.set(0, 0.14, -0.33);
    ch.spine.add(m);
    ch.props.box = m;
  }
  return ch.props.box;
}

/** Geometrien der Figur freigeben (Materialien sind geteilt) */
export function disposeCharacter(ch: Character): void {
  ch.root.traverse((o) => {
    const m = o as Mesh;
    // nur eigene Teile (getragene Geräte o. Ä. gehören dem Aufrufer)
    if (m.isMesh && m.material === CHARACTER_MATERIAL) m.geometry.dispose();
    if ((o as SkinnedMesh).isSkinnedMesh) (o as SkinnedMesh).skeleton.dispose();
  });
  ch.root.removeFromParent();
}

// ---------------------------------------------------------------- Kopf als eigener Baustein (Mega-Update „Menschen“)

/**
 * Kopf mit Gesicht, Frisur, Bart, Brille, Kopfbedeckung und Headset – für das geriggte Menschenmodell (human.ts).
 * Ursprung = Halsgelenk wie in `createCharacter` (Kopfmitte bei y = HEAD.cy), Blick −Z, normales Mesh (ohne Skelett).
 */
export function createHeadGroup(look: CharacterLook): { group: Group; face: Mesh; faceSpec: FaceSpec } {
  curSkin = SKIN_TONES[look.skin];
  curHair = look.hairColor;
  const group = new Group();
  group.name = 'humanHead';
  const g = buildHead(look).geometry();
  if (g) {
    g.computeBoundingSphere();
    const m = new Mesh(g, CHARACTER_MATERIAL);
    m.name = 'head';
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  const faceSpec: FaceSpec = {
    skin: SKIN_TONES[look.skin],
    eye: EYE_COLORS[look.eyes],
    brow: look.hairColor,
    figure: look.figure,
    age: look.age,
    variant: look.face,
    stubble: ['stoppel', 'vollbart'].includes(simpleBeard(look)) ? look.hairColor : null,
  };
  const faceGeo = proto('face', () => new SphereGeometry(1, 28, 22, FRONT - FACE_UV.phi / 2, FACE_UV.phi, FACE_UV.thetaStart, FACE_UV.thetaLength));
  const face = new Mesh(faceGeo, faceMaterial(faceSpec, 'neutral'));
  face.name = 'face';
  face.position.set(0, HEAD.cy, 0);
  face.scale.set(HEAD.r * HEAD.sx * 1.008, HEAD.r * HEAD.sy * 1.008, HEAD.r * HEAD.sz * 1.008);
  face.castShadow = false;
  face.renderOrder = 1;
  group.add(face);
  return { group, face, faceSpec };
}

/** Kleine Handgegenstände als eigene Meshes (Telefon, Becher, Paket) */
export function propMesh(kind: 'phone' | 'cup' | 'box'): Mesh {
  const p = new Part();
  if (kind === 'phone') {
    p.box(0.07, 0.14, 0.012, '#16181c');
    p.box(0.062, 0.126, 0.002, '#3b6fa8', { z: -0.007 });
  } else if (kind === 'cup') {
    p.cyl(0.034, 0.028, 0.1, '#f2efe8', {}, 12);
    p.cyl(0.036, 0.031, 0.045, '#8a5a33', { y: -0.005 }, 12);
    p.cyl(0.037, 0.037, 0.008, '#1c1c1c', { y: 0.052 }, 12);
  } else {
    p.box(0.42, 0.3, 0.32, '#b98b56');
    p.box(0.425, 0.04, 0.325, '#d8c49c', { y: 0.02 });
  }
  return p.mesh(kind)!;
}
