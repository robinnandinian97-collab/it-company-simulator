import { Group, Vector3, type Mesh, type Object3D, type PointLight } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { CRATE_SPOTS, EXPANSIONS, FURNITURE, type FurnitureType } from '@/data/expansion';
import { slotId } from '@/systems/company/expansion';
import { BENCH2 } from '@/systems/repair/devices';
import { FURNITURE_FOOT, annexCrate, annexFurniture, swap } from '@/world/rooms/annex';
import type { World } from '@/world/World';

/**
 * EXPORT DER ANBAU-AUSSTATTUNG FÜR GODOT (Grafik-Portierung G4b, GRAPHICS_UPGRADE.md) – nur DEV-Version.
 *
 * Die Ausstattung des Anbaus Ost und der Empfangslounge hängt vom Spielstand ab (angemietete Räume, gekaufte und
 * aufgestellte Einrichtung, gelieferte Kisten). Exportiert werden deshalb die **Bausteine** einzeln – Godot setzt sie
 * nach dem Spielstand zusammen (godot/scripts/world/annex.gd):
 *   godot/assets/models/anbau.glb   Knoten „room-<id>“ (Grundausstattung je Raum, ohne Stellplätze), „lounge“,
 *                                   „schilder“ (Tür- und Mietschilder; Mietschilder heißen „rent-<id>“),
 *                                   „marker-<raum>-<n>“ (Stellplatz-Markierungen), „fur-<typ>-<n>“ (aufgestellte
 *                                   Einrichtung je Stellplatz), „crate-<typ>“ (Lieferkiste), „montage2“ (Montageplatz 2)
 *   godot/data/anbau.json           Lichter je Raum, Kollisionsflächen, Stellplätze, Einrichtungstypen, Lieferplätze
 *
 * Aufruf: DEV-Konsole (F10) `export-anbau` – nur im Entwicklungsserver mit `?nobatch`.
 */

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Kopie ohne Lichter, Figuren und Stellplatz-Inhalte; alles sichtbar, Nutzerdaten entfernt */
function cleanCopy(o: Object3D, name: string): Object3D {
  const copy = o.clone(true);
  copy.name = name;
  copy.visible = true;
  const remove: Object3D[] = [];
  copy.traverse((x) => {
    if (x === copy) return;
    if ((x as { isLight?: boolean }).isLight || x.name === 'person' || x.name === 'staff' || x.name.startsWith('marker-') || x.name.startsWith('slot-')) remove.push(x);
  });
  for (const x of remove) x.removeFromParent();
  copy.traverse((x) => {
    x.visible = true;
    x.userData = {};
  });
  return copy;
}

function countMeshes(o: Object3D): number {
  let n = 0;
  o.traverse((x) => {
    if ((x as Mesh).isMesh) n++;
  });
  return n;
}

export async function exportAnnex(world: World): Promise<{ glb: ArrayBuffer; meta: Record<string, unknown>; stats: Record<string, number> }> {
  const scene = world.scene;
  scene.updateMatrixWorld(true);
  const mats = world.materials;
  const out = new Group();
  out.name = 'Anbau';
  const lights: Record<string, unknown>[] = [];
  const lp = new Vector3();
  const lightsOf = (o: Object3D, room: string) =>
    o.traverse((x) => {
      const l = x as PointLight;
      if (!l.isPointLight) return;
      l.getWorldPosition(lp);
      lights.push({ room, x: r3(lp.x), y: r3(lp.y), z: r3(lp.z), color: `#${l.color.getHexString()}`, intensity: r3(l.intensity), distance: r3(l.distance), decay: r3(l.decay) });
    });

  // Grundausstattung je Raum (Leuchten, Klimagerät, Whiteboard, Pflanzen …) und Lounge
  const roomIds = EXPANSIONS.filter((e) => e.id !== 'annex' && e.id !== 'lounge').map((e) => e.id);
  for (const id of roomIds) {
    const g = scene.getObjectByName(`annex-${id}`);
    if (!g) continue;
    lightsOf(g, id);
    out.add(cleanCopy(g, `room-${id}`));
  }
  const lounge = scene.getObjectByName('lounge');
  if (lounge) {
    lightsOf(lounge, 'lounge');
    out.add(cleanCopy(lounge, 'lounge'));
  }
  // Hülle: Leuchten im Anbauflur und Türschilder (Rohbau baut Godot selbst); Mietschilder im Stammgebäude dazu
  const shell = scene.getObjectByName('annexShell');
  const signs = new Group();
  signs.name = 'schilder';
  if (shell) {
    lightsOf(shell, 'annex');
    for (const c of shell.children) {
      if (c.userData.structure || c.name === 'wall' || c.name === 'door' || (c as { isLight?: boolean }).isLight || c.name === 'annexShellLights') continue;
      if (countMeshes(c) === 0) continue;
      signs.add(cleanCopy(c, c.name || `teil_${signs.children.length}`));
    }
  }
  for (const n of ['rent-annex', 'rent-server-ext', 'rent-workshop-ext-flur']) {
    const m = scene.getObjectByName(n);
    if (m) signs.add(cleanCopy(m, n));
  }
  out.add(signs);

  // Stellplätze: Markierung und aufgestellte Einrichtung je Stellplatz (Weltlage)
  const slots: Record<string, unknown>[] = [];
  let index = 0;
  for (const def of EXPANSIONS) {
    if (!def.slots || !def.slotType) continue;
    const type = def.slotType;
    def.slots.forEach((sd, i) => {
      const id = slotId(def.id, i);
      const [w, d] = swap(sd.rot, FURNITURE_FOOT[type]);
      const marker = scene.getObjectByName(`marker-${def.id}-${i}`);
      if (marker) {
        const m = cleanCopy(marker, `marker-${def.id}-${i}`);
        marker.getWorldPosition(m.position);
        out.add(m);
      }
      const fur = annexFurniture(mats, type, index);
      fur.name = `fur-${def.id}-${i}`;
      fur.position.set(sd.x, 0, sd.z);
      fur.rotation.y = sd.rot;
      out.add(fur);
      slots.push({ id, node: `${def.id}-${i}`, room: def.id, roomName: def.name, type, x: r3(sd.x), z: r3(sd.z), rot: r3(sd.rot), w, d, effect: def.effect ?? '' });
      index++;
    });
  }
  // Lieferkisten je Typ (am Ursprung) und Montageplatz 2 (ohne PC-Modell)
  for (const type of Object.keys(FURNITURE) as FurnitureType[]) {
    const c = annexCrate(mats, type);
    c.name = `crate-${type}`;
    out.add(c);
  }
  const station = scene.getObjectByName('montage2');
  if (station) {
    const m = cleanCopy(station, 'montage2');
    m.getObjectByName('pcModelHolder')?.clear();
    station.getWorldPosition(m.position);
    station.getWorldQuaternion(m.quaternion);
    out.add(m);
  }

  // Kollisionsflächen der Grundausstattung im Anbau (immer) und der Lounge (nur angemietet)
  const colliders = world.collision.colliders
    .filter((k) => k.tag === 'lounge' || (k.enabled && k.tag !== 'wall' && k.tag !== 'door' && (k.minX + k.maxX) / 2 > 24 && (k.minZ + k.maxZ) / 2 > -0.5 && (k.minZ + k.maxZ) / 2 < 17))
    .map((k) => ({ minX: r3(k.minX), maxX: r3(k.maxX), minZ: r3(k.minZ), maxZ: r3(k.maxZ), tag: k.tag ?? '' }));

  const furniture = Object.fromEntries(Object.entries(FURNITURE).map(([k, f]) => [k, { name: f.name, room: f.room, description: f.description, price: f.price }]));
  const rooms = Object.fromEntries(EXPANSIONS.map((e) => [e.id, { name: e.name }]));
  const glb = (await new GLTFExporter().parseAsync(out, { binary: true, onlyVisible: true, maxTextureSize: 1024 })) as ArrayBuffer;
  const meta = { version: 1, source: 'src/dev/exportAnnex.ts', rooms, lights, colliders, slots, furniture, crateSpots: CRATE_SPOTS, bench2: BENCH2 };
  return { glb, meta, stats: { nodes: out.children.length, meshes: countMeshes(out), lights: lights.length, colliders: colliders.length, slots: slots.length } };
}
