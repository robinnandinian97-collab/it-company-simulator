import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture, seeded } from '../textures';
import { CAR_CLASSES, carGeometry, wheelGeometry, type CarClass, type CarPart } from './carShape';

/**
 * FAHRZEUG-INSTANZEN (Mega-Update „Autos“): alle KI- und Parkfahrzeuge der Stadt in einem System.
 *  - je Klasse und Detailstufe wenige InstancedMeshes (Lack, Glas, Kunststoff/Innenraum, Chrom, Licht, Rücklicht,
 *    Blinker links/rechts, Kennzeichen); Detailstufe 0 bis 45 m, darüber ein zusammengefasstes Fern-Modell,
 *  - Räder als eigene Instanzen (drehen mit der Fahrt, Vorderräder lenken),
 *  - Federung: Karosserie nickt beim Bremsen/Beschleunigen und neigt sich in Kurven (gedämpfte Feder je Fahrzeug),
 *  - Bremslicht und Blinker je Fahrzeug (Instanzfarbe), Scheinwerfer nachts.
 * Lack: Klarlack mit Metallic-Anteil (spiegelt Himmel und Umgebung).
 */

// ------------------------------------------------------------------ Lackfarben (Verteilung wie im Straßenbild)
export const PAINTS: { color: number; metal: boolean; weight: number }[] = [
  { color: 0x1a1c20, metal: true, weight: 16 }, // Schwarz
  { color: 0xeceeef, metal: false, weight: 14 }, // Weiß
  { color: 0xb9bdc2, metal: true, weight: 14 }, // Silber
  { color: 0x5f646b, metal: true, weight: 14 }, // Grau
  { color: 0x1b2a46, metal: true, weight: 9 }, // Dunkelblau
  { color: 0x9b1c1f, metal: true, weight: 7 }, // Rot
  { color: 0x2f5f8a, metal: true, weight: 5 }, // Blau metallic
  { color: 0x2c6d74, metal: true, weight: 4 }, // Petrol
  { color: 0xb8a67f, metal: true, weight: 4 }, // Champagner
  { color: 0x2e4a34, metal: true, weight: 3 }, // Dunkelgrün
  { color: 0xd6d1c4, metal: false, weight: 3 }, // Beige
  { color: 0xc4561e, metal: true, weight: 2 }, // Orange
];
export function pickPaint(rnd: () => number): number {
  const total = PAINTS.reduce((s, p) => s + p.weight, 0);
  let r = rnd() * total;
  for (const p of PAINTS) {
    r -= p.weight;
    if (r <= 0) return p.color;
  }
  return PAINTS[0].color;
}

// ------------------------------------------------------------------ Materialien (geteilt, auch für Firmenwagen)
export interface CarMaterials {
  paint: MeshPhysicalMaterial;
  glass: MeshPhysicalMaterial;
  dark: MeshStandardMaterial;
  chrome: MeshStandardMaterial;
  head: MeshStandardMaterial;
  tail: MeshBasicMaterial;
  ind: MeshBasicMaterial;
  plate: MeshStandardMaterial;
  tire: MeshStandardMaterial;
  rim: MeshStandardMaterial;
  far: MeshStandardMaterial;
  farLights: MeshBasicMaterial;
}
let mats: CarMaterials | null = null;
export function carMaterials(): CarMaterials {
  if (mats) return mats;
  const tread = canvasTexture(64, 256, (c, w, h) => {
    c.fillStyle = '#1b1c1e';
    c.fillRect(0, 0, w, h);
    // Profilblöcke über die Lauffläche (Mitte der v-Achse), Flanken glatt mit Schrift-Andeutung
    for (let y = 0; y < h; y += 8) {
      c.fillStyle = '#0d0e0f';
      c.fillRect(w * 0.25, y, w * 0.08, 5);
      c.fillRect(w * 0.42, y + 3, w * 0.06, 4);
      c.fillRect(w * 0.55, y, w * 0.06, 4);
      c.fillRect(w * 0.68, y + 3, w * 0.08, 5);
    }
    c.fillStyle = '#26282b';
    c.fillRect(0, 0, w * 0.12, h);
    c.fillRect(w * 0.88, 0, w * 0.12, h);
  });
  tread.repeat.set(1, 6);
  const plateTex = canvasTexture(256, 56, (c, w, h) => {
    c.fillStyle = '#f2f2ee';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1f4fa8';
    c.fillRect(0, 0, 26, h);
    c.strokeStyle = '#222';
    c.lineWidth = 3;
    c.strokeRect(1.5, 1.5, w - 3, h - 3);
    c.fillStyle = '#151515';
    c.font = 'bold 36px "Arial Narrow", Arial, sans-serif';
    c.textBaseline = 'middle';
    c.fillText('K · NX 2026', 36, h / 2 + 2);
  }, false);
  mats = {
    paint: new MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.25 }),
    glass: new MeshPhysicalMaterial({ color: 0x15202a, metalness: 0.25, roughness: 0.03, transparent: true, opacity: 0.8, envMapIntensity: 1.6, side: DoubleSide }),
    dark: new MeshStandardMaterial({ color: 0x16181b, roughness: 0.7, metalness: 0.1 }),
    chrome: new MeshStandardMaterial({ color: 0xe6e9ec, roughness: 0.12, metalness: 1, envMapIntensity: 1.4 }),
    head: new MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.08, metalness: 0.3, emissive: new Color(0xfff4dc), emissiveIntensity: 0.15 }),
    tail: new MeshBasicMaterial({ color: 0xffffff }),
    ind: new MeshBasicMaterial({ color: 0xffffff }),
    plate: new MeshStandardMaterial({ map: plateTex, roughness: 0.4 }),
    tire: new MeshStandardMaterial({ map: tread, color: 0xffffff, roughness: 0.92 }),
    rim: new MeshStandardMaterial({ color: 0xc5c9ce, roughness: 0.28, metalness: 0.9, vertexColors: true }),
    far: new MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.4 }),
    farLights: new MeshBasicMaterial({ vertexColors: true }),
  };
  return mats;
}

/** Kennzeichen-UV auf die Vorderseite des Kennzeichenquaders legen (Box-UV deckt jede Seite ganz ab) */
const partMaterial = (p: CarPart, m: CarMaterials): Material | null => {
  switch (p) {
    case 'paint':
      return m.paint;
    case 'glass':
      return m.glass;
    case 'chrome':
      return m.chrome;
    case 'head':
    case 'display':
      return m.head;
    case 'tail':
      return m.tail;
    case 'indL':
    case 'indR':
      return m.ind;
    case 'plate':
      return m.plate;
    default:
      return m.dark;
  }
};

/** Detailteile zu Material-Gruppen zusammenführen (weniger Draw Calls): trim/dark/interior → dark, head/display → head */
function groupedParts(cls: CarClass): { key: string; geo: BufferGeometry; mat: Material; part: CarPart }[] {
  const g = carGeometry(cls, 0);
  const m = carMaterials();
  const groups = new Map<Material, { part: CarPart; geos: BufferGeometry[] }>();
  for (const [p, geo] of Object.entries(g.parts) as [CarPart, BufferGeometry][]) {
    const mat = partMaterial(p, m);
    if (!mat) continue;
    let e = groups.get(mat);
    if (!e) groups.set(mat, (e = { part: p, geos: [] }));
    e.geos.push(geo);
  }
  // Blinker links/rechts getrennt lassen (eigene Instanzfarben)
  const out: { key: string; geo: BufferGeometry; mat: Material; part: CarPart }[] = [];
  for (const [mat, e] of groups) {
    if (mat === m.ind) {
      for (const geo of e.geos) {
        const side = (Object.entries(g.parts) as [CarPart, BufferGeometry][]).find(([, gg]) => gg === geo)![0];
        out.push({ key: side, geo, mat, part: side });
      }
      continue;
    }
    out.push({ key: e.part, geo: e.geos.length === 1 ? e.geos[0] : mergeGeometries(e.geos, false)!, mat, part: e.part });
  }
  return out;
}

/** Fernmodell: alles in einer Geometrie mit Vertexfarben (Lack weiß → Instanzfarbe), Lichter getrennt */
const farCache = new Map<CarClass, { body: BufferGeometry; lights: BufferGeometry }>();
function farGeometry(cls: CarClass): { body: BufferGeometry; lights: BufferGeometry } {
  let f = farCache.get(cls);
  if (f) return f;
  const g = carGeometry(cls, 1);
  const tint: Partial<Record<CarPart, [number, number, number]>> = { paint: [1, 1, 1], glass: [0.12, 0.15, 0.18], trim: [0.1, 0.1, 0.1], dark: [0.08, 0.08, 0.09], chrome: [0.8, 0.8, 0.8], plate: [0.9, 0.9, 0.9] };
  const bodies: BufferGeometry[] = [];
  const lights: BufferGeometry[] = [];
  for (const [p, geo] of Object.entries(g.parts) as [CarPart, BufferGeometry][]) {
    const c = geo.clone();
    const n = c.attributes.position.count;
    const col = new Float32Array(n * 3);
    const isLight = p === 'head' || p === 'tail';
    const t = isLight ? (p === 'head' ? [1, 0.97, 0.9] : [0.7, 0.05, 0.04]) : (tint[p] ?? [0.1, 0.1, 0.1]);
    for (let i = 0; i < n; i++) col.set(t, i * 3);
    c.setAttribute('color', new Float32BufferAttribute(col, 3));
    (isLight ? lights : bodies).push(c);
  }
  // grobe Räder ins Fernmodell
  const w = wheelGeometry(1);
  for (const wh of g.wheels) {
    const c = w.tire.clone().applyMatrix4(new Matrix4().compose(new Vector3(wh.x, wh.y, wh.z), new Quaternion(), new Vector3(g.spec.wheelR, g.spec.wheelR, g.spec.wheelR)));
    const n = c.attributes.position.count;
    c.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(0.06), 3));
    bodies.push(c);
  }
  f = { body: mergeGeometries(bodies, false)!, lights: mergeGeometries(lights, false)! };
  farCache.set(cls, f);
  return f;
}

// ------------------------------------------------------------------ Instanzverwaltung
export interface CarPose {
  x: number;
  z: number;
  /** Drehung um Y (Front = lokal +Z → Richtung (sin yaw, cos yaw)) */
  yaw: number;
  /** Geschwindigkeit (m/s), Beschleunigung (m/s²), Gierrate (rad/s) – für Federung, Räder, Lenkung */
  speed: number;
  accel: number;
  yawRate: number;
  brake: boolean;
  /** −1 rechts, 0 aus, 1 links, 2 Warnblinker */
  indicator: -1 | 0 | 1 | 2;
}

interface Slot {
  cls: CarClass;
  color: Color;
  pitch: number;
  pitchV: number;
  roll: number;
  rollV: number;
  spin: number;
  steer: number;
  near: boolean;
  /** schon einmal gesetzt (sonst nicht zeichnen) */
  placed: boolean;
  /** aktuelle Lage der Karosserie und (nah) der vier Räder */
  body: Matrix4;
  wheels: Matrix4[];
  brake: number;
  ind: number;
  static: boolean;
}

const NEAR = 45;
const BLINK = 1.4; // Hz

/**
 * Instanzen aller Fahrzeuge. Jedes Bild werden die Instanzen je Klasse verdichtet: Nahe Fahrzeuge belegen die ersten
 * Plätze der Detailmodelle, ferne die des groben Modells, `count` begrenzt das Zeichnen – ausgeblendete Detailstufen
 * kosten so keine Eckpunkte (früher: alle Instanzen beider Stufen gezeichnet, unsichtbare nur auf Größe 0).
 */
export class CarInstances {
  readonly root = new Object3D();
  private readonly slots: Slot[] = [];
  private readonly near = new Map<CarClass, { meshes: Map<string, InstancedMesh>; count: number }>();
  private readonly far = new Map<CarClass, { body: InstancedMesh; lights: InstancedMesh }>();
  private wheelsNear!: { tire: InstancedMesh; rim: InstancedMesh };
  private readonly perClass = new Map<CarClass, number>();
  private readonly byClass = new Map<CarClass, Slot[]>();
  private t = 0;
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly v = new Vector3();
  private readonly s = new Vector3(1, 1, 1);
  private readonly up = new Vector3(0, 1, 0);
  private readonly axX = new Vector3(1, 0, 0);
  private readonly axZ = new Vector3(0, 0, 1);
  private built = false;

  constructor(name = 'cars') {
    this.root.name = name;
    this.root.userData.noBatch = true;
  }

  /** Fahrzeug anmelden (vor `build`) – liefert die Nummer */
  add(cls: CarClass, color: number, isStatic = false): number {
    this.perClass.set(cls, (this.perClass.get(cls) ?? 0) + 1);
    const slot: Slot = {
      cls,
      color: new Color(color),
      pitch: 0,
      pitchV: 0,
      roll: 0,
      rollV: 0,
      spin: Math.random() * 6,
      steer: 0,
      near: false,
      placed: false,
      body: new Matrix4(),
      wheels: [new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()],
      brake: 0,
      ind: 0,
      static: isStatic,
    };
    this.slots.push(slot);
    if (!this.byClass.has(cls)) this.byClass.set(cls, []);
    this.byClass.get(cls)!.push(slot);
    return this.slots.length - 1;
  }

  get count(): number {
    return this.slots.length;
  }

  /** gezeichnete Instanzen (Diagnose/Tests): nah, fern, Räder */
  get drawn(): { near: number; far: number; wheels: number } {
    let near = 0;
    let far = 0;
    for (const nm of this.near.values()) near += nm.meshes.values().next().value?.count ?? 0;
    for (const f of this.far.values()) far += f.body.count;
    return { near, far, wheels: this.wheelsNear?.tire.count ?? 0 };
  }

  /** Meshes anlegen (nach allen `add`) */
  build(): void {
    const m = carMaterials();
    for (const [cls, n] of this.perClass) {
      const meshes = new Map<string, InstancedMesh>();
      for (const p of groupedParts(cls)) {
        const im = new InstancedMesh(p.geo, p.mat, n);
        im.name = `car-${cls}-${p.key}`;
        im.castShadow = p.mat === m.paint || p.mat === m.dark;
        im.receiveShadow = true;
        im.frustumCulled = false;
        im.count = 0;
        meshes.set(p.key, im);
        this.root.add(im);
      }
      this.near.set(cls, { meshes, count: n });
      const fg = farGeometry(cls);
      const body = new InstancedMesh(fg.body, m.far, n);
      body.castShadow = true;
      body.frustumCulled = false;
      body.count = 0;
      const lights = new InstancedMesh(fg.lights, m.farLights, n);
      lights.frustumCulled = false;
      lights.count = 0;
      this.root.add(body, lights);
      this.far.set(cls, { body, lights });
    }
    const total = this.slots.length * 4;
    const wn = wheelGeometry(0);
    const tire = new InstancedMesh(wn.tire, m.tire, Math.max(1, total));
    const rim = new InstancedMesh(wn.rim, m.rim, Math.max(1, total));
    tire.castShadow = true;
    for (const im of [tire, rim]) {
      im.frustumCulled = false;
      im.count = 0;
      this.root.add(im);
    }
    this.wheelsNear = { tire, rim };
    this.built = true;
  }

  /** Lage eines Fahrzeugs setzen; `viewer` = Kamera/Spieler für die Detailstufe */
  set(id: number, pose: CarPose, dt: number, viewer: { x: number; z: number }): void {
    if (!this.built) return;
    const s = this.slots[id];
    const g = carGeometry(s.cls, 0);
    const near = Math.hypot(pose.x - viewer.x, pose.z - viewer.z) < NEAR;
    // Federung (gedämpfte Feder): nicken bei Längs-, neigen bei Querbeschleunigung
    if (dt > 0) {
      const k = 38;
      const c = 9;
      const pt = Math.max(-0.045, Math.min(0.045, -pose.accel * 0.0085));
      const rt = Math.max(-0.055, Math.min(0.055, pose.yawRate * pose.speed * 0.0075));
      s.pitchV += ((pt - s.pitch) * k - s.pitchV * c) * dt;
      s.pitch += s.pitchV * dt;
      s.rollV += ((rt - s.roll) * k - s.rollV * c) * dt;
      s.roll += s.rollV * dt;
      s.spin += (pose.speed * dt) / g.spec.wheelR;
      const wb = g.wheels[0].z - g.wheels[2].z;
      const st = Math.abs(pose.speed) > 0.3 ? Math.atan((pose.yawRate * wb) / pose.speed) : s.steer;
      s.steer += (Math.max(-0.55, Math.min(0.55, st)) - s.steer) * Math.min(1, dt * 6);
    }
    this.q.setFromAxisAngle(this.up, pose.yaw);
    this.q2.setFromAxisAngle(this.axX, s.pitch);
    const tilt = new Quaternion().setFromAxisAngle(this.axZ, s.roll).multiply(this.q2);
    const body = this.q.clone().multiply(tilt);
    s.body.compose(this.v.set(pose.x, 0.02 + Math.abs(s.pitch) * 0.2, pose.z), body, this.s.set(1, 1, 1));
    // Räder: nicht geneigt (bleiben am Boden), drehen und lenken – nur nah
    if (near) {
      for (let w = 0; w < 4; w++) {
        const wh = g.wheels[w];
        const left = wh.x > 0;
        const rq = this.q.clone();
        if (wh.front) rq.multiply(new Quaternion().setFromAxisAngle(this.up, s.steer));
        if (!left) rq.multiply(new Quaternion().setFromAxisAngle(this.up, Math.PI)); // Felge nach außen
        rq.multiply(new Quaternion().setFromAxisAngle(this.axX, left ? s.spin : -s.spin));
        const p = this.v.set(wh.x, wh.y, wh.z).applyQuaternion(this.q).add(new Vector3(pose.x, 0, pose.z));
        const r = g.spec.wheelR;
        s.wheels[w].compose(p, rq, new Vector3(r, r, r));
      }
    }
    s.brake = pose.brake ? 1 : 0;
    s.ind = pose.indicator !== 0 && Math.sin(this.t * Math.PI * 2 * BLINK) > 0 ? pose.indicator : 0;
    s.near = near;
    s.placed = true;
  }

  /** Nach allen `set` eines Bildes: Instanzen verdichten und hochladen */
  commit(dt: number): void {
    this.t += dt;
    let wi = 0;
    const { tire, rim } = this.wheelsNear;
    for (const [cls, list] of this.byClass) {
      const nm = this.near.get(cls)!;
      const fm = this.far.get(cls)!;
      const paint = nm.meshes.get('paint');
      const tail = nm.meshes.get('tail');
      const indL = nm.meshes.get('indL');
      const indR = nm.meshes.get('indR');
      let ni = 0;
      let fi = 0;
      for (const s of list) {
        if (!s.placed) continue;
        if (s.near) {
          for (const im of nm.meshes.values()) im.setMatrixAt(ni, s.body);
          paint?.setColorAt(ni, s.color);
          tail?.setColorAt(ni, TAIL[s.brake]);
          indL?.setColorAt(ni, s.ind === 1 || s.ind === 2 ? IND_ON : IND_OFF);
          indR?.setColorAt(ni, s.ind === -1 || s.ind === 2 ? IND_ON : IND_OFF);
          for (let w = 0; w < 4; w++) {
            tire.setMatrixAt(wi, s.wheels[w]);
            rim.setMatrixAt(wi, s.wheels[w]);
            wi++;
          }
          ni++;
        } else {
          fm.body.setMatrixAt(fi, s.body);
          fm.lights.setMatrixAt(fi, s.body);
          fm.body.setColorAt(fi, s.color);
          fi++;
        }
      }
      for (const im of nm.meshes.values()) {
        im.count = ni;
        if (ni) {
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      }
      fm.body.count = fi;
      fm.lights.count = fi;
      if (fi) {
        fm.body.instanceMatrix.needsUpdate = true;
        fm.lights.instanceMatrix.needsUpdate = true;
        if (fm.body.instanceColor) fm.body.instanceColor.needsUpdate = true;
      }
    }
    tire.count = wi;
    rim.count = wi;
    if (wi) {
      tire.instanceMatrix.needsUpdate = true;
      rim.instanceMatrix.needsUpdate = true;
    }
  }

  /** Nachts: Scheinwerfer und Rücklichter heller */
  setNight(night: number): void {
    const m = carMaterials();
    m.head.emissiveIntensity = 0.15 + night * 4.5;
    TAIL[0].setRGB(0.45 + night * 0.9, 0.04, 0.03);
    TAIL[1].setRGB(1.6 + night * 0.8, 0.08, 0.05);
  }

  /** Alle Klassen (Diagnose) */
  static get classes(): CarClass[] {
    return CAR_CLASSES;
  }
}

const TAIL = [new Color(0.45, 0.04, 0.03), new Color(1.6, 0.08, 0.05)];
const IND_ON = new Color(2.2, 1.0, 0.05);
const IND_OFF = new Color(0.35, 0.18, 0.03);

/** Zufällige, aber reproduzierbare Klasse für Verkehr (ohne Lieferwagen) */
export function trafficClass(i: number): CarClass {
  const rnd = seeded(i * 7919 + 13);
  const r = rnd();
  const table: [CarClass, number][] = [
    ['kleinwagen', 0.2],
    ['limousine', 0.18],
    ['kombi', 0.16],
    ['suv', 0.16],
    ['hochdach', 0.07],
    ['transporter', 0.07],
    ['luxus', 0.06],
    ['sport', 0.04],
    ['pickup', 0.03],
    ['kastenwagen', 0.03],
  ];
  let acc = 0;
  for (const [c, p] of table) {
    acc += p;
    if (r < acc) return c;
  }
  return 'limousine';
}
