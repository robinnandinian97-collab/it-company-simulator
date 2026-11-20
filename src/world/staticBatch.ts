import { Matrix4, Mesh, type BufferGeometry, type Material, type Object3D, type Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Statisches Batching. Die Welt besteht aus sehr vielen kleinen Bauteilen (je ein
 * Draw Call). Meshes werden innerhalb ihres „Wurzelobjekts" je Material und
 * Schatten-Einstellung zu einem Mesh zusammengefasst:
 *  - Wurzeln sind interaktive Objekte, Ablageflächen, Sichtblocker (Wände, Türen)
 *    und – für alles Übrige – die Szene selbst (dort getrennt nach Raum für das Culling).
 *  - Das zusammengefasste Mesh bleibt Kind derselben Wurzel. Raycasts, Hervorhebung,
 *    Ablageflächen und sich als Ganzes bewegende Türen funktionieren dadurch unverändert.
 *  - Ausgenommen: aufnehmbare Gegenstände, ausgeblendete und transparente Meshes,
 *    benannte dynamische Gruppen und Teile, die sich relativ zu ihrer Wurzel bewegen.
 */
export interface BatchOptions {
  /** Wurzelobjekte, deren Teile nur untereinander zusammengefasst werden */
  roots: Object3D[];
  /** Raumkennung für Weltpositionen (nur für Meshes direkt unter der Szene) */
  roomOf: (x: number, z: number) => string;
}

const DYNAMIC_NAMES = ['clock', 'staff', 'person', 'pcModelHolder', 'drawerContents', 'fan', 'animated'];
const isDynamicName = (name: string): boolean => DYNAMIC_NAMES.includes(name) || name.startsWith('drawer-');
const isItem = (o: Object3D): boolean => String(o.userData.interactableId ?? '').startsWith('item:');

export interface Candidate {
  mesh: Mesh;
  root: Object3D;
}

/** Zusammenfassbare Meshes mit ihrer Wurzel bestimmen */
export function collectCandidates(scene: Scene, roots: Object3D[]): Candidate[] {
  const rootSet = new Set(roots);
  const out: Candidate[] = [];
  const walk = (o: Object3D, root: Object3D, hidden: boolean, blocked: boolean): void => {
    const nextRoot = rootSet.has(o) ? o : root;
    const hid = hidden || !o.visible;
    const blk = blocked || isDynamicName(o.name) || isItem(o) || o.userData.noBatch === true;
    if (!blk && !hid && (o as Mesh).isMesh && o.type === 'Mesh') {
      const m = o as Mesh;
      const mat = m.material as Material | Material[];
      if (!Array.isArray(mat) && !mat.transparent && m.geometry.attributes.position) out.push({ mesh: m, root: nextRoot });
    }
    for (const c of o.children) walk(c, nextRoot, hid, blk);
  };
  walk(scene, scene, false, false);
  return out;
}

/** Lage eines Meshes relativ zu seiner Wurzel */
export function relativeMatrix(c: Candidate, out = new Matrix4()): Matrix4 {
  return out.copy(c.root.matrixWorld).invert().multiply(c.mesh.matrixWorld);
}

export function batchStatic(scene: Scene, candidates: Candidate[], opts: BatchOptions): { merged: number; batches: number } {
  scene.updateMatrixWorld(true);
  const buckets = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const g = c.mesh.geometry;
    const attrs = Object.keys(g.attributes).sort().join(',');
    const e = c.mesh.matrixWorld.elements;
    const area = c.root === scene ? opts.roomOf(e[12], e[14]) : c.root.uuid;
    const key = [area, (c.mesh.material as Material).uuid, c.mesh.castShadow, c.mesh.receiveShadow, attrs, g.index ? 'i' : 'n'].join('|');
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push(c);
  }
  let merged = 0;
  let batches = 0;
  const rel = new Matrix4();
  const removed: Mesh[] = [];
  const mergedSet = new Set<Object3D>();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const root = list[0].root;
    const geos: BufferGeometry[] = list.map((c) => {
      const g = c.mesh.geometry.clone();
      g.clearGroups();
      g.applyMatrix4(relativeMatrix(c, rel));
      return g;
    });
    const geo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!geo) continue;
    const first = list[0].mesh;
    const batch = new Mesh(geo, first.material);
    batch.name = 'staticBatch';
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    if (root.userData.interactableId !== undefined) batch.userData.interactableId = root.userData.interactableId;
    root.add(batch);
    batch.updateMatrixWorld(true);
    for (const c of list) {
      removed.push(c.mesh);
      mergedSet.add(c.mesh);
    }
    merged += list.length;
    batches++;
  }
  // Nicht zusammengefasste Kinder entfernter Meshes behalten ihre Weltlage
  for (const m of removed) {
    for (const child of [...m.children]) if (!mergedSet.has(child) && m.parent) m.parent.attach(child);
  }
  for (const m of removed) m.removeFromParent();
  return { merged, batches };
}
