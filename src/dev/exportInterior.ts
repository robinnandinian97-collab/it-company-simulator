import { Box3, Group, Material, Mesh, Vector3, type Object3D, type PointLight } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { BUILDING } from '@/data/building';
import type { World } from '@/world/World';

/**
 * EXPORT DER FIRMEN-EINRICHTUNG FÜR GODOT (Grafik-Portierung G4, GRAPHICS_UPGRADE.md) – nur DEV-Version.
 *
 * Das Hauptspiel baut die Einrichtung des Firmengebäudes prozedural (src/world/rooms). Statt sie in GDScript
 * nachzuprogrammieren, wird das fertig gebaute Ergebnis als glTF exportiert – exakt 1:1 und wiederholbar:
 *   godot/assets/models/firmengebaeude.glb   Einrichtung, Geräte, Leuchten, Schilder des Stammgebäudes
 *   godot/data/firmengebaeude.json          Lichter, Kollisionsflächen, Bedienpunkte
 *
 * Umfang: nur das **Stammgebäude** (Empfang, Netzwerk-Labor, Serverraum, Flur, Büro, Werkstatt). Ausgelassen werden
 *  - der Rohbau (Wände, Türen, Böden, Decken, Fassade) – Godot baut ihn selbst aus world.json mit den G2-Materialien,
 *  - der Anbau östlich x = 24 und der Keller: deren Ausstattung hängt vom Spielstand ab (gekaufte Ausbauten,
 *    Nachtgeschäft) und wird in Godot mit eigener Logik nachgebaut (G4b bzw. G9),
 *  - Figuren und bewegliche Gegenstände (Spielzustand).
 *
 * Aufruf: DEV-Konsole (F10) `export-innenraum` – nur im Entwicklungsserver mit `?nobatch` (ohne statisches Batching,
 * sonst wären Böden mit der Einrichtung verschmolzen). Gespeichert wird über den Endpunkt des Entwicklungsservers
 * (vite.godot-export-plugin.ts).
 */

/** Stammgebäude (Räume ohne `expansion`), mit kleinem Rand für Wandleuchten und Schilder */
function stammArea(): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const rooms = BUILDING.rooms.filter((r) => !r.expansion);
  return {
    minX: Math.min(...rooms.map((r) => r.minX)) - 0.3,
    maxX: Math.max(...rooms.map((r) => r.maxX)) + 0.05,
    minZ: Math.min(...rooms.map((r) => r.minZ)) - 0.3,
    maxZ: Math.max(...rooms.map((r) => r.maxZ)) + 0.3,
  };
}

/** Oberste Objekte, die Godot selbst baut oder die zum Spielzustand gehören */
const SKIP_ROOTS = new Set(['wall', 'door', 'facade', 'annexShell', 'person', 'cellarDoor', 'sky', 'city', 'streetscape', 'traffic', 'basement']);
const isStructure = (o: Object3D): boolean => !!o.userData.structure || o.name === 'wall' || o.name === 'door';
const isItem = (o: Object3D): boolean => String(o.userData.interactableId ?? '').startsWith('item:');
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface InteriorExport {
  glb: ArrayBuffer;
  meta: Record<string, unknown>;
  stats: { roots: number; meshes: number; lights: number; colliders: number; interactables: number };
}

export async function exportInterior(world: World): Promise<InteriorExport> {
  const scene = world.scene;
  scene.updateMatrixWorld(true);
  const area = stammArea();
  const inside = (x: number, z: number) => x >= area.minX && x <= area.maxX && z >= area.minZ && z <= area.maxZ;
  // Materialnamen aus der Materialbibliothek (Zuordnung in Godot)
  for (const [key, value] of Object.entries(world.materials as unknown as Record<string, unknown>)) {
    if (value instanceof Material && !value.name) value.name = key;
  }
  const box = new Box3();
  const c = new Vector3();

  // Einrichtung: oberste Objekte mit Mittelpunkt im Stammgebäude
  const out = new Group();
  out.name = 'Firmengebaeude';
  let meshes = 0;
  for (const o of scene.children) {
    // Mietschilder und Lounge hängen am Spielstand (G4b: anbau.glb)
    if (SKIP_ROOTS.has(o.name) || o.name.startsWith('rent-') || o.name === 'lounge' || isItem(o) || isStructure(o) || (o as { isLight?: boolean }).isLight || !o.visible) continue;
    box.setFromObject(o);
    if (box.isEmpty()) continue;
    box.getCenter(c);
    if (!inside(c.x, c.z)) continue;
    const copy = o.clone(true);
    copy.name = o.name || `teil_${out.children.length}`;
    const remove: Object3D[] = [];
    copy.traverse((x) => {
      if (x !== copy && ((x as { isLight?: boolean }).isLight || isItem(x) || isStructure(x) || x.name === 'person' || !x.visible)) remove.push(x);
    });
    for (const x of remove) x.removeFromParent();
    let own = 0;
    copy.traverse((x) => {
      if ((x as Mesh).isMesh) own++;
      x.userData = {};
    });
    if (own === 0) continue;
    meshes += own;
    out.add(copy);
  }

  // Raumlichter (Godot setzt OmniLights mit umgerechneter Stärke)
  const lights: Record<string, unknown>[] = [];
  const lp = new Vector3();
  scene.traverse((o) => {
    const l = o as PointLight;
    if (!l.isPointLight || l.name === 'streetLampLight') return;
    l.getWorldPosition(lp);
    if (!inside(lp.x, lp.z) || lp.y < 0) return;
    lights.push({ x: r3(lp.x), y: r3(lp.y), z: r3(lp.z), color: `#${l.color.getHexString()}`, intensity: r3(l.intensity), distance: r3(l.distance), decay: r3(l.decay) });
  });

  // Kollisionsflächen der Einrichtung (2D wie im Hauptspiel; Wände/Türen baut Godot)
  const colliders = world.collision.colliders
    .filter((k) => k.enabled && k.tag !== 'wall' && k.tag !== 'door' && inside((k.minX + k.maxX) / 2, (k.minZ + k.maxZ) / 2))
    .map((k) => ({ minX: r3(k.minX), maxX: r3(k.maxX), minZ: r3(k.minZ), maxZ: r3(k.maxZ), tag: k.tag ?? '' }));

  // Bedienpunkte (Anzeigetexte zum Exportzeitpunkt; die Aktionen folgen mit den Oberflächen in G5)
  const resolve = (v: unknown): string => (typeof v === 'function' ? String((v as () => unknown)()) : String(v ?? ''));
  const interactables: Record<string, unknown>[] = [];
  for (const it of world.interaction.list()) {
    if (it.id.startsWith('item:') || it.id.startsWith('slot:')) continue;
    box.setFromObject(it.object);
    if (box.isEmpty()) continue;
    box.getCenter(c);
    if (!inside(c.x, c.z)) continue;
    let name = '';
    let prompt = '';
    try {
      name = resolve(it.name);
      prompt = resolve(it.prompt);
    } catch {
      /* Anzeigetext hängt vom Zustand ab */
    }
    interactables.push({ id: it.id, name, prompt, x: r3(c.x), y: r3(c.y), z: r3(c.z), range: it.range ?? 2.4 });
  }

  const glb = (await new GLTFExporter().parseAsync(out, { binary: true, onlyVisible: true, maxTextureSize: 1024 })) as ArrayBuffer;
  const meta = { version: 1, source: 'src/dev/exportInterior.ts', area, lights, colliders, interactables };
  return { glb, meta, stats: { roots: out.children.length, meshes, lights: lights.length, colliders: colliders.length, interactables: interactables.length } };
}

/** Über den Entwicklungsserver in das Godot-Projekt schreiben (nur feste Dateinamen erlaubt) */
export async function saveToGodot(name: 'firmengebaeude.glb' | 'firmengebaeude.json' | 'keller.glb' | 'keller.json' | 'kundenorte.glb' | 'kundenorte.json' | 'anbau.glb' | 'anbau.json', body: ArrayBuffer | string): Promise<void> {
  const res = await fetch(`/__itcs/godot-export/${name}`, { method: 'POST', body });
  if (!res.ok) throw new Error(`Speichern von ${name} fehlgeschlagen: ${res.status} ${await res.text()}`);
}
