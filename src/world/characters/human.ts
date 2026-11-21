import {
  AnimationMixer,
  Sphere,
  SphereGeometry,
  TorusGeometry,
  Bone,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LoopRepeat,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type BufferGeometry,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SKIN_TONES, type CharacterLook, type Expression } from '@/data/characters';
import { createHeadGroup, propMesh, HEAD } from './build';
import { faceMaterial, type FaceSpec } from './face';
import type { BaseMotion, UpperAction } from './poses';

/**
 * GERIGGTE MENSCHEN (Mega-Update „Menschen“).
 *
 * Körper: anatomisch modelliertes, gewichtetes Menschenmodell mit 53 Knochen (Finger) und Motion-Capture-artigen
 * Animationen aus Quaternius „Universal Animation Library“ (CC0, public/assets/characters/mannequin.glb).
 *  - Kleidung über Körperregionen (Haut, Oberteil, Ärmel, Hose/Rock, Unterschenkel, Schuhe) – Farben je Figur,
 *    Stoffstruktur und Falten im Shader; Kopf mit Gesicht, Frisur, Bart, Brille, Hut aus dem Figurenbaukasten,
 *  - Körperbau über Knochenskalierung (Schultern, Hüfte, Rumpf, Größe), Taschen/Rucksack/Paket,
 *  - Animationen: Stehen, Reden, Gehen, förmlich Gehen, Joggen, Sprinten, Sitzen (überblendet, Tempo an die echte
 *    Geschwindigkeit angepasst → kein Rutschen); Gesten (Telefon, Handy, Uhr, Tragen, Arme verschränkt, Umschauen)
 *    als Armrichtungen über der Animation; Blick zur Spielfigur, Blinzeln, Mund beim Sprechen.
 * Gleiche Steuerung wie die bisherigen Figuren (`anim.set(motion, action)`, `speed`, `lookYaw`, `expression`).
 */

const URL_GLB = `${import.meta.env.BASE_URL}assets/characters/mannequin.glb`;

interface Assets {
  scene: Group;
  clips: Map<string, AnimationClip>;
  /** Kopfmitte und Kopfhöhe im Ruhezustand (Modellkoordinaten), Gesamthöhe */
  headCenter: Vector3;
  headHeight: number;
  height: number;
  /** Taillenhöhe in Modellkoordinaten (Gürtel) */
  beltY: number;
}
let assets: Assets | null = null;
let loading: Promise<void> | null = null;

export const humansReady = (): boolean => assets !== null;

/** Modell einmal laden (asynchron); danach `createHuman` nutzbar */
export function loadHumans(): Promise<void> {
  if (loading) return loading;
  loading = new GLTFLoader()
    .loadAsync(URL_GLB)
    .then((gltf) => {
      const scene = gltf.scene as Group;
      scene.updateMatrixWorld(true);
      let skin: SkinnedMesh | null = null;
      scene.traverse((o) => {
        if ((o as SkinnedMesh).isSkinnedMesh) {
          skin ??= o as SkinnedMesh;
          prepareRegions(o as SkinnedMesh);
        }
      });
      const s = skin as SkinnedMesh | null;
      if (!s) throw new Error('Menschenmodell ohne Skelett');
      // Kopfmaße aus den Eckpunkten, die vor allem am Kopfknochen hängen
      const { center, height, total } = measure(s);
      const sg = s.geometry as BufferGeometry;
      let beltY = -Infinity;
      for (let i = 0; i < sg.attributes.position.count; i++) if (sg.attributes.region.getX(i) === REGION.thigh) beltY = Math.max(beltY, sg.attributes.position.getY(i));
      assets = { scene, clips: new Map(gltf.animations.map((a) => [a.name, a])), headCenter: center, headHeight: height, height: total, beltY };
    })
    .catch((e) => {
      console.warn('Menschenmodell konnte nicht geladen werden – Figuren bleiben im Baukasten-Stil', e);
      loading = null;
      throw e;
    });
  return loading;
}

// ------------------------------------------------------------------ Körperregionen
/** 0 Haut · 1 Oberteil · 2 Oberarm · 3 Unterarm · 4 Becken/Oberschenkel · 5 Unterschenkel · 6 Schuh · 7 Kopf (verdeckt) · 8 Bauch */
const REGION = { skin: 0, top: 1, upper: 2, lower: 3, thigh: 4, shin: 5, shoe: 6, head: 7, belly: 8, hand: 9 };

function regionOfBone(name: string, y: number, hipsY: number): number {
  const n = name.replace('DEF-', '').replace(/\./g, '');
  if (n.startsWith('head')) return REGION.head;
  if (n.startsWith('neck')) return REGION.skin;
  if (n.startsWith('hand') || n.startsWith('f_') || n.startsWith('thumb')) return REGION.hand;
  if (n.startsWith('upper_arm')) return REGION.upper;
  if (n.startsWith('forearm')) return REGION.lower;
  if (n.startsWith('thigh')) return REGION.thigh;
  if (n.startsWith('shin')) return REGION.shin;
  if (n.startsWith('foot') || n.startsWith('toe')) return REGION.shoe;
  if (n === 'hips') return y > hipsY + 0.06 ? REGION.belly : REGION.thigh;
  if (n === 'spine001') return REGION.belly;
  return REGION.top;
}

function prepareRegions(m: SkinnedMesh): void {
  const g = m.geometry as BufferGeometry;
  if (g.attributes.region) return;
  const bones = m.skeleton.bones;
  const hips = bones.find((b) => b.name.replace(/\./g, '') === 'DEF-hips');
  const hipsY = hips ? new Vector3().setFromMatrixPosition(hips.matrixWorld).y : 1;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const pos = g.attributes.position;
  const out = new Float32Array(pos.count);
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    let best = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) {
        bw = w;
        best = si.getComponent(i, k);
      }
    }
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
    out[i] = regionOfBone(bones[best]?.name ?? '', v.y, hipsY);
  }
  g.setAttribute('region', new Float32BufferAttribute(out, 1));
  slimShape(m);
  relaxShape(g, out);
  smoothNormals(g);
}

/**
 * Proportionen eines normalen Menschen statt Bodybuilder-Puppe: Oberarme/Schultern (Deltamuskel), Unterarme und
 * Beine radial zur Knochenachse verschlanken, Brustkorb etwas schmaler. Gearbeitet wird in der Ruhelage jedes Knochens
 * (Knochenachse = lokale Y-Achse); über die Skin-Gewichte gemischt, damit keine Nähte entstehen.
 */
function slimShape(m: SkinnedMesh): void {
  const g = m.geometry as BufferGeometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const bones = m.skeleton.bones;
  const inv = m.skeleton.boneInverses;
  /** radialer Faktor je Knochen, abhängig von der Lage entlang des Knochens (t = 0 Ansatz … 1 Ende) */
  const rule = (name: string): ((t: number) => [number, number]) | null => {
    const n = name.replace(/\./g, '');
    if (n.startsWith('DEF-upper_arm')) return (t) => { const f = 0.7 + 0.16 * Math.min(1, Math.max(0, (t - 0.05) / 0.6)); return [f, f]; };
    if (n.startsWith('DEF-shoulder')) return (t) => { const f = 0.86 - 0.1 * Math.min(1, Math.max(0, (t - 0.35) / 0.65)); return [f, f]; };
    if (n.startsWith('DEF-forearm')) return () => [0.9, 0.9];
    if (n.startsWith('DEF-thigh')) return () => [0.95, 0.95];
    if (n.startsWith('DEF-shin')) return () => [0.92, 0.92];
    if (n === 'DEF-spine003') return () => [0.93, 0.97];
    if (n === 'DEF-spine002') return () => [0.96, 0.98];
    return null;
  };
  const rules = bones.map((b) => rule(b.name));
  const len = bones.map((b) => {
    const c = b.children.find((o) => (o as Bone).isBone);
    return c ? Math.max(0.01, c.position.length()) : 0.2;
  });
  const boneMat = inv.map((i) => i.clone().invert());
  const v = new Vector3();
  const q = new Vector3();
  const acc = new Vector3();
  const tmp = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.bindMatrix);
    acc.set(0, 0, 0);
    let wsum = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w <= 0) continue;
      const bi = si.getComponent(i, k);
      const r = rules[bi];
      if (!r) continue;
      q.copy(v).applyMatrix4(inv[bi]);
      // lokale Koordinaten sind in Knochen-Einheiten – Länge entsprechend
      const [fx, fz] = r(q.y / len[bi]);
      tmp.set(q.x * fx, q.y, q.z * fz).applyMatrix4(boneMat[bi]).sub(v);
      acc.addScaledVector(tmp, w);
      wsum += w;
    }
    if (wsum === 0) continue;
    v.add(acc).applyMatrix4(m.bindMatrixInverse);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
}

/**
 * Körperform beruhigen (Taubin-Glättung in der Ruhelage, Gewichte bleiben): Die Vorlage ist eine muskulöse
 * Gliederpuppe – geglättet wirkt sie wie ein normaler, bekleideter Mensch. Hände, Füße und Kopf bleiben unverändert.
 */
function relaxShape(g: BufferGeometry, region: Float32Array): void {
  const pos = g.attributes.position;
  const idx = g.index;
  if (!idx) return;
  // gleiche Positionen verschweißen (Segmentgrenzen), Nachbarn über die Dreiecke
  const keyOf = (i: number) => `${Math.round(pos.getX(i) * 2000)}|${Math.round(pos.getY(i) * 2000)}|${Math.round(pos.getZ(i) * 2000)}`;
  const weld = new Map<string, number>();
  const group = new Int32Array(pos.count);
  const reps: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = keyOf(i);
    let gI = weld.get(k);
    if (gI === undefined) {
      gI = reps.length;
      weld.set(k, gI);
      reps.push(i);
    }
    group[i] = gI;
  }
  const n = reps.length;
  const nb: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < idx.count; t += 3) {
    const a = group[idx.getX(t)];
    const b = group[idx.getX(t + 1)];
    const c = group[idx.getX(t + 2)];
    nb[a].add(b).add(c);
    nb[b].add(a).add(c);
    nb[c].add(a).add(b);
  }
  const p = new Float32Array(n * 3);
  const fixed = new Uint8Array(n);
  // offene Ränder der Puppensegmente festhalten – sonst schrumpfen sie bei der Glättung und es entstehen Spalten
  const edges = new Map<number, number>();
  const edgeKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  for (let t = 0; t < idx.count; t += 3) {
    const tri = [group[idx.getX(t)], group[idx.getX(t + 1)], group[idx.getX(t + 2)]];
    for (let e = 0; e < 3; e++) {
      const k = edgeKey(tri[e], tri[(e + 1) % 3]);
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  for (const [k, c] of edges) {
    if (c !== 1) continue;
    fixed[Math.floor(k / n)] = 1;
    fixed[k % n] = 1;
  }
  for (let gI = 0; gI < n; gI++) {
    const i = reps[gI];
    p[gI * 3] = pos.getX(i);
    p[gI * 3 + 1] = pos.getY(i);
    p[gI * 3 + 2] = pos.getZ(i);
    const r = region[i];
    if (r === REGION.head || r === REGION.shoe || r === REGION.hand) fixed[gI] = 1;
  }
  const tmp = new Float32Array(n * 3);
  const step = (lambda: number) => {
    for (let gI = 0; gI < n; gI++) {
      const s = nb[gI];
      if (fixed[gI] || s.size === 0) {
        tmp.set(p.subarray(gI * 3, gI * 3 + 3), gI * 3);
        continue;
      }
      let x = 0;
      let y = 0;
      let z = 0;
      for (const o of s) {
        x += p[o * 3];
        y += p[o * 3 + 1];
        z += p[o * 3 + 2];
      }
      x /= s.size;
      y /= s.size;
      z /= s.size;
      tmp[gI * 3] = p[gI * 3] + lambda * (x - p[gI * 3]);
      tmp[gI * 3 + 1] = p[gI * 3 + 1] + lambda * (y - p[gI * 3 + 1]);
      tmp[gI * 3 + 2] = p[gI * 3 + 2] + lambda * (z - p[gI * 3 + 2]);
    }
    p.set(tmp);
  };
  for (let it = 0; it < 6; it++) {
    step(0.5);
    step(-0.53);
  }
  for (let i = 0; i < pos.count; i++) {
    const gI = group[i];
    pos.setXYZ(i, p[gI * 3], p[gI * 3 + 1], p[gI * 3 + 2]);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
}

/**
 * Glatte Normalen über Segmentgrenzen (die Vorlage ist eine Gliederpuppe mit harten Kanten): Normalen aller Eckpunkte
 * an derselben Stelle mitteln – die Kleidung wirkt dadurch wie durchgehender Stoff statt wie Puppenteile.
 */
function smoothNormals(g: BufferGeometry): void {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  if (!nor) return;
  const key = (i: number) => `${Math.round(pos.getX(i) * 2000)}|${Math.round(pos.getY(i) * 2000)}|${Math.round(pos.getZ(i) * 2000)}`;
  const acc = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const a = acc.get(k) ?? [0, 0, 0];
    a[0] += nor.getX(i);
    a[1] += nor.getY(i);
    a[2] += nor.getZ(i);
    acc.set(k, a);
  }
  for (let i = 0; i < pos.count; i++) {
    const a = acc.get(key(i))!;
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    nor.setXYZ(i, a[0] / l, a[1] / l, a[2] / l);
  }
  nor.needsUpdate = true;
}

function measure(m: SkinnedMesh): { center: Vector3; height: number; total: number } {
  const g = m.geometry as BufferGeometry;
  const pos = g.attributes.position;
  const reg = g.attributes.region;
  const v = new Vector3();
  const c = new Vector3();
  let n = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let allMin = Infinity;
  let allMax = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
    allMin = Math.min(allMin, v.y);
    allMax = Math.max(allMax, v.y);
    if (reg.getX(i) !== REGION.head) continue;
    c.add(v);
    n++;
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
  }
  c.divideScalar(Math.max(1, n));
  return { center: c, height: maxY - minY, total: allMax - allMin };
}

// ------------------------------------------------------------------ Material (Kleidung je Region)
function clothMaterial(colors: Color[], belt: { y: number; on: boolean; color: Color }): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0, side: DoubleSide });
  const uniform = { value: colors };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRegion = uniform;
    shader.uniforms.uBelt = { value: new Vector3(belt.y, belt.on ? 1 : 0, 0) };
    shader.uniforms.uBeltColor = { value: belt.color };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float region;\nflat varying float vRegion;\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = region;\nvObjPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRegion[10];
uniform vec3 uBelt;
uniform vec3 uBeltColor;
flat varying float vRegion;
varying vec3 vObjPos;
float hHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hHash(i), hHash(i + vec3(1,0,0)), f.x), mix(hHash(i + vec3(0,1,0)), hHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hHash(i + vec3(0,0,1)), hHash(i + vec3(1,0,1)), f.x), mix(hHash(i + vec3(0,1,1)), hHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `int rg = int(vRegion + 0.5);
if (rg == 7) discard;
vec3 rc = uRegion[0];
for (int i = 1; i < 10; i++) if (i == rg) rc = uRegion[i];
bool skinR = dot(abs(rc - uRegion[0]), vec3(1.0)) < 0.001;
// Stoff: feine Webstruktur + weiche Falten; Haut: kaum Variation
float n1 = hNoise(vObjPos * 90.0);
float n2 = hNoise(vObjPos * vec3(8.0, 22.0, 8.0));
float tex = skinR ? 0.97 + 0.03 * n1 : 0.86 + 0.08 * n1 + 0.1 * n2;
// Gürtel mit Schnalle, Faltenschatten am Saum darüber
float by = vObjPos.y - uBelt.x;
if (uBelt.y > 0.5 && (rg == 1 || rg == 4 || rg == 8) && abs(by + 0.01) < 0.022) { rc = abs(vObjPos.x) < 0.03 && vObjPos.z > 0.0 ? vec3(0.75, 0.72, 0.62) : uBeltColor; tex = 0.9 + 0.1 * n1; }
else if ((rg == 1 || rg == 8) && by > 0.012 && by < 0.07) tex *= 0.86 + 0.14 * smoothstep(0.012, 0.07, by);
diffuseColor.rgb *= rc * tex;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = skinR ? 0.52 : (rg == 6 ? 0.45 : 0.86);`,
      );
  };
  m.customProgramCacheKey = () => 'human-cloth-v1';
  return m;
}

const SHORT = new Set(['tshirt', 'polo', 'bauchfrei']);
const COAT = new Set(['mantel']);

function regionColors(l: CharacterLook): Color[] {
  const skin = new Color(SKIN_TONES[l.skin]);
  // Kleidung nie (fast) hautfarben – sonst wirkt die Figur wie eine nackte Gliederpuppe
  const apart = (hex: string) => {
    const c = new Color(hex);
    const d = Math.hypot(c.r - skin.r, c.g - skin.g, c.b - skin.b);
    if (d < 0.32) c.offsetHSL(0.02, -0.05, skin.getHSL({ h: 0, s: 0, l: 0 }).l > 0.45 ? -0.28 : 0.25);
    return c;
  };
  const top = apart(l.topColor);
  const sleeve = apart(l.top === 'collegejacke' || l.top === 'uniform' || l.top === 'warnweste' ? l.top2 : l.topColor);
  const bottom = apart(l.bottomColor);
  // gleiche Farbe oben und unten (kein Overall/Uniform) wirkt wie ein Strampler: Hose dunkler
  if (l.bottomColor === l.topColor && l.top !== 'uniform' && l.top !== 'arbeitsjacke') bottom.offsetHSL(0, -0.05, -0.25);
  const shoe = new Color(l.shoeColor);
  const skirt = l.bottom === 'rock';
  return [
    skin,
    top,
    SHORT.has(l.top) && l.top !== 'polo' ? (l.top === 'bauchfrei' ? skin.clone() : top.clone()) : sleeve,
    SHORT.has(l.top) ? skin.clone() : sleeve.clone(),
    COAT.has(l.top) ? top.clone() : bottom,
    skirt ? skin.clone() : COAT.has(l.top) ? bottom.clone() : bottom.clone(),
    shoe,
    skin.clone(),
    l.top === 'bauchfrei' ? skin.clone() : top.clone(),
    skin.clone(),
  ];
}

// ------------------------------------------------------------------ Figur
export interface HumanAnim {
  motion: BaseMotion;
  action: UpperAction | null;
  speed: number;
  expression: Expression;
  talking: boolean;
  lookYaw: number;
  set(motion: BaseMotion, action?: UpperAction | null, opts?: { seat?: number }): void;
  update(dt: number): void;
}

export interface Human {
  root: Group;
  look: CharacterLook;
  seed: number;
  scale: number;
  anim: HumanAnim;
  /** Paket vor dem Körper zeigen (Lieferant, Kurier) */
  carryBox(on: boolean): void;
  /** Körper-Meshes (Schatten in der Ferne abschalten) */
  skins: SkinnedMesh[];
  /** Becher in der Hand (sitzende Figuren) */
  holdCup(on: boolean): void;
  dispose(): void;
}

const NATIVE: Record<string, number> = { Walk_Loop: 1.35, Walk_Formal_Loop: 1.25, Jog_Fwd_Loop: 3.1, Sprint_Loop: 5.6 };
const tmpV = new Vector3();
const tmpV2 = new Vector3();
const tmpQ = new Quaternion();
const tmpQ2 = new Quaternion();
const UP = new Vector3(0, 1, 0);

/** Knochen so drehen, dass seine Längsachse (+Y, zum Kind) in Weltrichtung `dir` zeigt (Gewicht w) */
function aimBone(b: Object3D, dir: Vector3, w: number): void {
  if (w <= 0.001 || !b.parent) return;
  b.updateWorldMatrix(true, false);
  const cur = tmpV.set(0, 1, 0).applyQuaternion(b.getWorldQuaternion(tmpQ)).normalize();
  const rot = tmpQ2.setFromUnitVectors(cur, tmpV2.copy(dir).normalize());
  const worldQ = rot.multiply(tmpQ);
  const parentQ = b.parent.getWorldQuaternion(new Quaternion());
  const localTarget = parentQ.invert().multiply(worldQ);
  b.quaternion.slerp(localTarget, Math.min(1, w));
}

export function createHuman(look: CharacterLook, seed = 0): Human | null {
  if (!assets) return null;
  const a = assets;
  const root = new Group();
  root.name = 'person';
  root.userData.look = look;
  const model = cloneSkinned(a.scene) as Group;
  model.rotation.y = Math.PI; // Modell blickt nach +Z – Figuren blicken nach −Z
  root.add(model);
  const scale = (1.8 * look.height) / a.height;
  model.scale.setScalar(scale);
  const colors = regionColors(look);
  const beltOn = ['jeans', 'chino', 'anzughose', 'cargo'].includes(look.bottom) && !['mantel', 'hoodie', 'warnweste', 'arbeitsjacke', 'collegejacke', 'trainingsjacke', 'strickjacke'].includes(look.top);
  const mat = clothMaterial(colors, { y: a.beltY, on: beltOn, color: new Color(look.bottom === 'anzughose' ? '#1a1614' : '#4a3424') });
  const bones = new Map<string, Bone>();
  /** Knochen nach Namen (GLTF entfernt Punkte aus Namen: „DEF-hand.R“ → „DEF-handR“) */
  const B = (name: string) => bones.get(name.replace(/\./g, ''));
  const skins: SkinnedMesh[] = [];
  model.traverse((o) => {
    if ((o as Bone).isBone) bones.set(o.name.replace(/\./g, ''), o as Bone);
    if ((o as SkinnedMesh).isSkinnedMesh) {
      const sm = o as SkinnedMesh;
      sm.material = mat;
      sm.castShadow = true;
      sm.receiveShadow = true;
      // feste Hüllkugel (Ruhelage ± Bewegung) statt Berechnung aus Knochen – Figuren außer Sicht werden nicht gezeichnet
      sm.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.5);
      sm.frustumCulled = true;
      skins.push(sm);
    }
  });
  // ---- Körperbau über Knochenskalierung (Kinder werden zurückskaliert, damit Kopf und Arme normal bleiben)
  const scaleBone = (name: string, s: Vector3, compensate: string[]) => {
    const b = B(name);
    if (!b) return;
    b.scale.multiply(s);
    for (const c of compensate) B(c)?.scale.divide(s);
  };
  const w = look.figure === 'w';
  const build = { schlank: 0.93, normal: 1, kraeftig: 1.08, rundlich: 1.12 }[look.body];
  // Vorlage ist sehr athletisch: Brustkorb und Schultern allgemein etwas schmaler, Frauen deutlich
  const chest = new Vector3((w ? 0.88 : 0.99) * build, 1, (w ? 0.93 : 0.98) * (look.body === 'rundlich' ? 1.12 : build));
  scaleBone('DEF-spine.003', chest, ['DEF-neck']);
  for (const side of ['L', 'R']) scaleBone(`DEF-shoulder.${side}`, new Vector3(w ? 0.92 : 1, w ? 0.94 : 1, w ? 0.92 : 1), [`DEF-upper_arm.${side}`]);
  const belly = look.body === 'rundlich' ? 1.2 : look.body === 'kraeftig' ? 1.06 : look.body === 'schlank' ? 0.92 : 1;
  scaleBone('DEF-spine.001', new Vector3(belly * (w ? 0.94 : 1), 1, belly), ['DEF-spine.002']);
  scaleBone('DEF-hips', new Vector3(w ? 1.07 : 1, 1, w ? 1.04 : 1), ['DEF-spine.001', 'DEF-thigh.L', 'DEF-thigh.R']);
  for (const side of ['L', 'R']) {
    const limb = (w ? 0.88 : 1) * (look.body === 'schlank' ? 0.92 : look.body === 'kraeftig' ? 1.08 : 1);
    scaleBone(`DEF-upper_arm.${side}`, new Vector3(limb, 1, limb), [`DEF-forearm.${side}`]);
    scaleBone(`DEF-thigh.${side}`, new Vector3(limb * (w ? 1.04 : 1), 1, limb * (w ? 1.04 : 1)), [`DEF-shin.${side}`]);
  }
  root.updateMatrixWorld(true);

  /**
   * Gegenstand starr an einen Knochen hängen: `modelPos` in Koordinaten der GLB-Datei (Ruhelage), Drehung um Y,
   * Skalierung – über die aktuelle Ruhelage der Knochen umgerechnet (bevor eine Animation läuft).
   */
  const attachRest = (boneName: string, obj: Object3D, modelPos: Vector3, rotY = 0, s = 1) => {
    const b = B(boneName);
    if (!b) return;
    const inRoot = model.matrixWorld.clone().multiply(new Matrix4().compose(modelPos, new Quaternion().setFromAxisAngle(UP, rotY), new Vector3(s, s, s)));
    const local = b.matrixWorld.clone().invert().multiply(inRoot);
    local.decompose(obj.position, obj.quaternion, obj.scale);
    b.add(obj);
  };

  // ---- Kopf aus dem Baukasten, starr am Kopfknochen (Kopfmitte auf die Kopfmitte des Modells, Blick +Z → um π gedreht)
  const head = createHeadGroup(look);
  const hs = (a.headHeight * 1.02) / (HEAD.r * HEAD.sy * 2);
  attachRest('DEF-head', head.group, new Vector3(a.headCenter.x, a.headCenter.y - HEAD.cy * hs + 0.005, a.headCenter.z + 0.006), Math.PI, hs);

  // ---- Zubehör: Rucksack am Rücken, Taschen/Telefon/Becher/Paket an den Händen
  const chestBone = B('DEF-spine.003');
  const chestY = chestBone ? model.worldToLocal(chestBone.getWorldPosition(new Vector3())).y : 1.3;
  // feminine Figur: Brust (in der Farbe des Oberteils bzw. Haut bei bauchfreiem Top)
  if (w && chestBone) {
    const bust = new Mesh(BUST_GEO, new MeshStandardMaterial({ color: colors[1], roughness: 0.82 }));
    bust.castShadow = true;
    attachRest('DEF-spine.003', bust, new Vector3(0, chestY + 0.04, 0.085));
  }
  if (look.extra === 'rucksack') {
    const bag = new Mesh(BAG_GEO, new MeshStandardMaterial({ color: ['#2f3a48', '#7a2f2f', '#3d5a3a', '#1e1f22', '#c8892e'][seed % 5], roughness: 0.85 }));
    bag.castShadow = true;
    attachRest('DEF-spine.003', bag, new Vector3(0, chestY - 0.05, -0.17));
  }
  // hängende Taschen (bleiben senkrecht): jedes Bild an der Hand ausgerichtet
  const hanging: { obj: Object3D; bone: Bone; drop: number }[] = [];
  const hang = (side: 'L' | 'R', geoKind: 'shopping' | 'hand' | 'brief') => {
    const b = B(`DEF-hand.${side}`);
    if (!b) return;
    const col = geoKind === 'shopping' ? ['#c9a77a', '#e8e2d2', '#3f6b4a', '#b23a32'][seed % 4] : geoKind === 'brief' ? '#3b2a1e' : '#6b3a2c';
    const m = new Mesh(geoKind === 'shopping' ? SHOP_GEO : geoKind === 'brief' ? BRIEF_GEO : HANDBAG_GEO, new MeshStandardMaterial({ color: col, roughness: 0.7 }));
    m.castShadow = true;
    root.add(m);
    hanging.push({ obj: m, bone: b, drop: 0.09 });
  };
  if (look.extra === 'einkaufstasche') hang('R', 'shopping');
  if (look.extra === 'handtasche') hang('L', 'hand');
  if (look.extra === 'aktentasche') hang('L', 'brief');
  const phone = propMesh('phone');
  const cup = propMesh('cup');
  const box = propMesh('box');
  for (const p of [phone, cup, box]) {
    p.visible = false;
    root.add(p);
  }

  // ---- Animation
  const mixer = new AnimationMixer(model);
  const actions = new Map<string, AnimationAction>();
  const clip = (name: string) => {
    let act = actions.get(name);
    if (!act) {
      const c = a.clips.get(name);
      if (!c) return null;
      act = mixer.clipAction(c);
      act.setLoop(LoopRepeat, Infinity);
      actions.set(name, act);
    }
    return act;
  };
  let current: AnimationAction | null = null;
  let currentName = '';
  const play = (name: string, fade = 0.3) => {
    if (name === currentName) return;
    const next = clip(name) ?? clip('Idle_Loop');
    if (!next) return;
    next.reset().play();
    // Phase je Figur verschieden (nicht alle im Gleichschritt)
    next.time = ((seed % 97) / 97) * next.getClip().duration;
    if (current) current.crossFadeTo(next, fade, false);
    current = next;
    currentName = name;
  };
  const formal = look.top === 'anzug' || look.top === 'mantel';
  let t = (seed % 89) * 0.37;
  let blinkAt = t + 2;
  let blinkUntil = 0;
  let mouthAt = 0;
  let mouth = false;
  let faceKey = '';
  let gesture = 0;
  let lastAction: UpperAction | null = null;
  let look_ = 0;
  let carry = false;
  let cupOn = false;
  const fwd = new Vector3();
  const side = new Vector3();
  const dir = new Vector3();

  const anim: HumanAnim = {
    motion: 'stehen',
    action: null,
    speed: 0,
    expression: 'neutral',
    talking: false,
    lookYaw: 0,
    set(motion, action = null) {
      this.motion = motion;
      this.action = action;
    },
    update(dt) {
      t += dt;
      // Grundbewegung → Clip, Tempo an die echte Geschwindigkeit anpassen
      let name = 'Idle_Loop';
      if (this.motion === 'gehen') name = formal ? 'Walk_Formal_Loop' : 'Walk_Loop';
      else if (this.motion === 'rennen') name = this.speed > 4.2 ? 'Sprint_Loop' : 'Jog_Fwd_Loop';
      else if (this.motion === 'sitzen') name = this.talking || this.action === 'sprechen' ? 'Sitting_Talking_Loop' : 'Sitting_Idle_Loop';
      else if (this.action === 'sprechen' || (this.talking && !this.action)) name = 'Idle_Talking_Loop';
      play(name);
      // Sitz-Clip hat das Becken ~24 cm hinter dem Ursprung: Figur nach vorn auf die Sitzmitte holen
      const sitting = this.motion === 'sitzen';
      model.position.set(0, 0, sitting ? -0.21 : 0);
      if (current) current.timeScale = NATIVE[name] ? Math.max(0.5, Math.min(1.6, this.speed / NATIVE[name])) : 1;
      mixer.update(dt);
      // Gesten über der Animation (Armrichtungen in Weltkoordinaten)
      if (this.action !== lastAction) {
        lastAction = this.action;
        gesture = 0;
      }
      const act = this.action ?? (carry ? 'tragen' : null);
      gesture = Math.min(1, gesture + dt * 3.5);
      root.updateMatrixWorld(true);
      fwd.set(0, 0, -1).applyQuaternion(root.getWorldQuaternion(tmpQ)).normalize();
      side.crossVectors(fwd, UP).normalize(); // rechts der Figur
      const arm = (s: 'L' | 'R', upper: Vector3, lower: Vector3, wgt: number) => {
        const u = B(`DEF-upper_arm.${s}`);
        const l = B(`DEF-forearm.${s}`);
        if (u) aimBone(u, upper, wgt);
        if (l) aimBone(l, lower, wgt);
      };
      const v = (f: number, r: number, up: number) => dir.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(side, r).addScaledVector(UP, up).clone();
      const gw = gesture * gesture * (3 - 2 * gesture);
      switch (act) {
        case 'telefonieren':
          arm('R', v(0.35, 0.35, -0.6), v(-0.05, -0.25, 1), gw);
          break;
        case 'handy':
          arm('R', v(0.35, 0.15, -0.9), v(1, -0.25, 0.35), gw);
          arm('L', v(0.35, -0.15, -0.9), v(1, 0.25, 0.35), gw);
          break;
        case 'uhr':
          arm('L', v(0.3, -0.2, -0.9), v(0.75, 0.6, 0.35), gw);
          break;
        case 'tragen':
          arm('R', v(0.55, 0.1, -0.8), v(1, -0.35, 0.15), gw);
          arm('L', v(0.55, -0.1, -0.8), v(1, 0.35, 0.15), gw);
          break;
        case 'verschraenkt':
          arm('R', v(0.25, 0.25, -1), v(0.4, -1, 0.15), gw);
          arm('L', v(0.3, -0.25, -1), v(0.4, 1, 0.2), gw);
          break;
        case 'taschen':
          arm('R', v(-0.1, 0.25, -1), v(0.2, -0.15, -1), gw * 0.8);
          arm('L', v(-0.1, -0.25, -1), v(0.2, 0.15, -1), gw * 0.8);
          break;
        case 'kaffee': {
          const sip = Math.max(0, Math.sin(t * 0.7)) ** 6;
          arm('R', v(0.35, 0.25, -0.9), v(0.6 - sip * 0.4, -0.35, 0.5 + sip), gw);
          break;
        }
        default:
          break;
      }
      // Kopf: Blick (Spielfigur), Umschauen, beim Handy nach unten
      const hd = B('DEF-neck');
      let yaw = this.lookYaw;
      if (act === 'umschauen') yaw += Math.sin(t * 0.55) * 0.75;
      look_ += (Math.max(-1.1, Math.min(1.1, yaw)) - look_) * Math.min(1, dt * 5);
      if (hd) {
        hd.rotateOnWorldAxis(UP, look_ * 0.8);
        if (act === 'handy') hd.rotateOnWorldAxis(side, -0.45 * gw);
      }
      // Hände: Gegenstände
      const handR = B('DEF-hand.R');
      const handL = B('DEF-hand.L');
      const placeAt = (obj: Object3D, hb: Bone | undefined, offset: Vector3) => {
        if (!hb) return;
        hb.getWorldPosition(obj.position);
        obj.position.add(offset);
        root.worldToLocal(obj.position);
        obj.quaternion.identity();
      };
      phone.visible = act === 'telefonieren' || act === 'handy';
      if (phone.visible) {
        placeAt(phone, handR, tmpV2.set(0, 0.03, 0));
        if (act === 'handy') phone.rotation.set(-1.1, 0, 0);
      }
      cup.visible = cupOn;
      if (cupOn) placeAt(cup, handR, tmpV2.set(0, 0.04, 0));
      box.visible = carry;
      if (carry && handR && handL) {
        handR.getWorldPosition(tmpV);
        handL.getWorldPosition(tmpV2);
        box.position.copy(tmpV).add(tmpV2).multiplyScalar(0.5);
        box.position.y += 0.1;
        root.worldToLocal(box.position);
      }
      for (const h of hanging) {
        h.bone.getWorldPosition(h.obj.position);
        h.obj.position.y -= h.drop;
        root.worldToLocal(h.obj.position);
      }
      // Gesicht: Blinzeln, Mund
      if (t >= blinkAt) {
        blinkUntil = t + 0.13;
        blinkAt = t + 2 + ((seed * 13 + Math.floor(t)) % 40) / 10;
      }
      const talking = this.talking || act === 'telefonieren' || this.action === 'sprechen';
      if (talking && t >= mouthAt) {
        mouth = !mouth;
        mouthAt = t + (mouth ? 0.09 : 0.07) + ((t * 7.13) % 0.12);
      } else if (!talking) mouth = false;
      const key = `${this.expression}|${t < blinkUntil}|${mouth}`;
      if (key !== faceKey) {
        faceKey = key;
        head.face.material = faceMaterial(head.faceSpec as FaceSpec, this.expression, t < blinkUntil, mouth);
      }
    },
  };
  anim.update(0);

  return {
    root,
    look,
    seed,
    scale,
    anim,
    skins,
    carryBox: (on) => {
      carry = on;
    },
    holdCup: (on) => {
      cupOn = on;
    },
    dispose: () => {
      mixer.stopAllAction();
      mat.dispose();
      root.removeFromParent();
    },
  };
}

// ------------------------------------------------------------------ Zubehör-Geometrien

/** Rucksack: gerundeter Korpus, Fronttasche, Deckel */
const BAG_GEO = mergeGeometries([
  new RoundedBoxGeometry(0.3, 0.4, 0.15, 3, 0.05),
  new RoundedBoxGeometry(0.22, 0.16, 0.06, 2, 0.025).translate(0, -0.08, -0.09),
  new RoundedBoxGeometry(0.26, 0.07, 0.17, 2, 0.03).translate(0, 0.17, 0),
], false)!;
/** Tasche mit Griffen; Ursprung = Griffpunkt in der Faust */
function bagGeo(w: number, h: number, d: number, handle: number, round: number, twin: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [new RoundedBoxGeometry(w, h, d, 2, round).translate(0, -handle - h / 2, 0)];
  const arc = (x: number) =>
    new TorusGeometry(handle * 0.75, 0.007, 5, 10, Math.PI).scale(1, handle / (handle * 0.75), 1).translate(x, -handle, 0);
  if (twin) parts.push(arc(0).translate(0, 0, d * 0.25), arc(0).translate(0, 0, -d * 0.25));
  else parts.push(arc(0));
  return mergeGeometries(parts.map((p) => p.toNonIndexed()), false)!;
}
const SHOP_GEO = bagGeo(0.28, 0.32, 0.13, 0.12, 0.01, true);
const HANDBAG_GEO = bagGeo(0.24, 0.17, 0.09, 0.09, 0.03, false);
const BRIEF_GEO = bagGeo(0.36, 0.26, 0.09, 0.035, 0.015, false);

/** Brustpartie: zwei abgeflachte Ellipsoide, zusammengefasst */
const BUST_GEO = (() => {
  const a = new SphereGeometry(1, 14, 10).scale(0.07, 0.06, 0.05).translate(-0.06, 0, 0);
  const b = new SphereGeometry(1, 14, 10).scale(0.07, 0.06, 0.05).translate(0.06, 0, 0);
  return mergeGeometries([a, b], false)!;
})();
