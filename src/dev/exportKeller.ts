import { Box3, Group, Matrix4, Quaternion, Vector3, type Mesh, type Object3D, type PointLight } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { CELLAR, CELLAR_ENTRY, CELLAR_EXIT, PARCEL_SPOTS } from '@/data/underground';
import type { World } from '@/world/World';

/**
 * EXPORT DES KELLERS FÜR GODOT (Grafik-Portierung G9c, GRAPHICS_UPGRADE.md) – nur DEV-Version.
 *
 * Wie `export-innenraum` (G4): Der Keller (src/world/rooms/basement.ts) wird im Hauptspiel prozedural gebaut, mit
 * Canvas-Texturen (Beton, Bildschirme, Neon) – deshalb glTF aus dem fertigen Ergebnis:
 *   godot/assets/models/keller.glb   Knoten „Keller“ (Rohbau, Treppe, feste Einrichtung, ohne Laufzeit-Teile),
 *                                     „Kellertuer“ (im Flur), „Teile“ (Vorlagen der zustandsabhängigen Teile)
 *   godot/data/keller.json           Einbauplätze der Laufzeit-Teile (Welt-Lage), Lichter, Kollisionsflächen,
 *                                     Bedienpunkte, Ankunft/Ausgang, Paketplätze
 * Godot setzt die Laufzeit-Teile (Monitore je Ausbaustufe, Rechner, Regale und Bestand, Pakete …) nach dem
 * Spielstand aus den Vorlagen zusammen – dieselbe Logik wie `sync` in basement.ts.
 *
 * Aufruf: DEV-Konsole (F10) `export-keller` – nur im Entwicklungsserver.
 */

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export async function exportKeller(world: World): Promise<{ glb: ArrayBuffer; meta: Record<string, unknown>; stats: Record<string, number> }> {
  const handle = world.basement;
  if (!handle) throw new Error('Kein Keller in dieser Welt');
  const [door, shell] = handle.roots;
  world.scene.updateMatrixWorld(true);
  const slots: Record<string, unknown> = {};
  const p = new Vector3();
  const q = new Quaternion();
  const sc = new Vector3();
  const strip = (root: Object3D): Object3D => {
    const copy = root.clone(true);
    copy.visible = true;
    const remove: Object3D[] = [];
    copy.traverse((o) => {
      if (o !== copy && (o.userData.slot !== undefined || (o as { isLight?: boolean }).isLight)) remove.push(o);
      if (o.name === 'staff' && o.userData.slot === undefined) remove.push(o);
    });
    for (const o of remove) o.removeFromParent();
    copy.traverse((o) => {
      o.visible = true;
      if ((o as Mesh).isMesh && !((o as Mesh).material as { visible?: boolean }).visible) o.visible = false;
    });
    return copy;
  };
  // Einbauplätze (Welt-Lage der Laufzeit-Gruppen)
  for (const root of [door, shell])
    root.traverse((o) => {
      const slot = o.userData.slot as string | undefined;
      if (!slot) return;
      o.matrixWorld.decompose(p, q, sc);
      const e = new Matrix4().makeRotationFromQuaternion(q).elements;
      slots[slot] = { x: r3(p.x), y: r3(p.y), z: r3(p.z), basis: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]].map(r3) };
    });
  const out = new Group();
  const keller = strip(shell);
  keller.name = 'Keller';
  const kdoor = strip(door);
  kdoor.name = 'Kellertuer';
  // Türschilder/Siegel: als eigene Vorlagen (sichtbar je nach Spielstand)
  const parts = handle.exportParts();
  parts.name = 'Teile';
  door.traverse((o) => {
    const slot = o.userData.slot as string | undefined;
    if (slot?.startsWith('door_')) {
      const c = o.clone(true);
      c.visible = true;
      c.position.set(0, 0, 0);
      c.rotation.set(0, 0, 0);
      c.name = slot;
      parts.add(c);
    }
  });
  shell.traverse((o) => {
    if (o.userData.slot === 'beacon') {
      const c = o.clone(true);
      c.visible = true;
      c.position.set(0, 0, 0);
      c.name = 'beacon';
      parts.add(c);
    }
  });
  out.add(keller, kdoor, parts);
  out.traverse((o) => {
    if (o.userData) o.userData = {};
  });

  // Lichter des Kellers
  const lights: Record<string, unknown>[] = [];
  const lp = new Vector3();
  shell.traverse((o) => {
    const l = o as PointLight;
    if (!l.isPointLight) return;
    l.getWorldPosition(lp);
    lights.push({ x: r3(lp.x), y: r3(lp.y), z: r3(lp.z), color: `#${l.color.getHexString()}`, intensity: r3(l.intensity), distance: r3(l.distance), decay: r3(l.decay) });
  });
  const inside = (x: number, z: number) => x >= CELLAR.minX - 0.5 && x <= CELLAR.maxX + 0.5 && z >= CELLAR.minZ - 0.5 && z <= 31.5;
  const colliders = world.collision.colliders
    .filter((k) => k.tag !== 'wall' && inside((k.minX + k.maxX) / 2, (k.minZ + k.maxZ) / 2))
    .map((k) => ({ minX: r3(k.minX), maxX: r3(k.maxX), minZ: r3(k.minZ), maxZ: r3(k.maxZ), tag: k.tag ?? '' }));
  const box = new Box3();
  const c = new Vector3();
  const interactables: Record<string, unknown>[] = [];
  for (const it of world.interaction.list()) {
    if (!(it.id.startsWith('ug-') || it.id.startsWith('cellar-'))) continue;
    const was = it.object.visible;
    it.object.visible = true;
    box.setFromObject(it.object);
    it.object.visible = was;
    if (box.isEmpty()) continue;
    box.getCenter(c);
    interactables.push({ id: it.id, x: r3(c.x), y: r3(c.y), z: r3(c.z), range: it.range ?? 2.4 });
  }
  const glb = (await new GLTFExporter().parseAsync(out, { binary: true, onlyVisible: true, maxTextureSize: 1024 })) as ArrayBuffer;
  let meshes = 0;
  out.traverse((o) => {
    if ((o as Mesh).isMesh) meshes++;
  });
  const meta = { version: 1, source: 'src/dev/exportKeller.ts', cellar: CELLAR, entry: CELLAR_ENTRY, exit: CELLAR_EXIT, parcelSpots: PARCEL_SPOTS, slots, lights, colliders, interactables };
  return { glb, meta, stats: { meshes, lights: lights.length, colliders: colliders.length, interactables: interactables.length, slots: Object.keys(slots).length } };
}
