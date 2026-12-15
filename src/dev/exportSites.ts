import { Box3, Group, Vector3, type Mesh, type Object3D, type PointLight } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { SITE_ORIGIN, type SiteTemplate } from '@/data/fleet';
import type { World } from '@/world/World';

/**
 * EXPORT DER KUNDENGEBÄUDE FÜR GODOT (Grafik-Portierung G9e, GRAPHICS_UPGRADE.md) – nur DEV-Version.
 *
 * Die vier Gebäudetypen der Kundenstandorte (src/world/rooms/sites.ts: Büro, Ladengeschäft, Lagerhalle, Firmensitz)
 * liegen im Hauptspiel weit außerhalb der Stadt (SITE_ORIGIN, z = −900) und werden prozedural mit Canvas-Texturen
 * gebaut. Wie `export-keller` (G9c) als glTF aus dem fertigen Ergebnis:
 *   godot/assets/models/kundenorte.glb   je Typ ein Knoten „site-<typ>“ (Parkplatz, Gebäude, Einrichtung, Stationen,
 *                                         Schiebetür) – ohne Figuren und Lichter
 *   godot/data/kundenorte.json           Ursprünge, Lichter, Kollisionsflächen, Bedienpunkte je Typ
 * Godot nutzt die Innenräume für die Nachteinbrüche (G9e).
 *
 * Aufruf: DEV-Konsole (F10) `export-orte` – nur im Entwicklungsserver.
 */

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export async function exportSites(world: World): Promise<{ glb: ArrayBuffer; meta: Record<string, unknown>; stats: Record<string, number> }> {
  world.scene.updateMatrixWorld(true);
  const out = new Group();
  const lights: Record<string, unknown>[] = [];
  const lp = new Vector3();
  let meshes = 0;
  const tpls = Object.keys(SITE_ORIGIN) as SiteTemplate[];
  for (const tpl of tpls) {
    const g = world.scene.getObjectByName(`site-${tpl}`);
    if (!g) continue;
    g.traverse((o) => {
      const l = o as PointLight;
      if (!l.isPointLight) return;
      l.getWorldPosition(lp);
      lights.push({ site: tpl, x: r3(lp.x), y: r3(lp.y), z: r3(lp.z), color: `#${l.color.getHexString()}`, intensity: r3(l.intensity), distance: r3(l.distance), decay: r3(l.decay) });
    });
    const copy = g.clone(true);
    copy.visible = true;
    const remove: Object3D[] = [];
    copy.traverse((o) => {
      if (o !== copy && ((o as { isLight?: boolean }).isLight || o.name === 'person')) remove.push(o);
    });
    for (const o of remove) o.removeFromParent();
    copy.traverse((o) => {
      o.visible = !(o as Mesh).isMesh || ((o as Mesh).material as { visible?: boolean }).visible !== false;
      o.userData = {};
      if ((o as Mesh).isMesh) meshes++;
    });
    out.add(copy);
  }
  // Kollision und Bedienpunkte im Bereich der Standorte
  const inSites = (_x: number, z: number) => z < -700;
  const colliders = world.collision.colliders
    .filter((k) => k.enabled && inSites((k.minX + k.maxX) / 2, (k.minZ + k.maxZ) / 2))
    .map((k) => ({ minX: r3(k.minX), maxX: r3(k.maxX), minZ: r3(k.minZ), maxZ: r3(k.maxZ), tag: k.tag ?? '' }));
  const box = new Box3();
  const c = new Vector3();
  const interactables: Record<string, unknown>[] = [];
  for (const it of world.interaction.list()) {
    if (!it.id.startsWith('site:')) continue;
    box.setFromObject(it.object);
    if (box.isEmpty()) continue;
    box.getCenter(c);
    interactables.push({ id: it.id, x: r3(c.x), y: r3(c.y), z: r3(c.z), range: it.range ?? 2.4 });
  }
  const glb = (await new GLTFExporter().parseAsync(out, { binary: true, onlyVisible: true, maxTextureSize: 1024 })) as ArrayBuffer;
  const meta = { version: 1, source: 'src/dev/exportSites.ts', origins: SITE_ORIGIN, lights, colliders, interactables };
  return { glb, meta, stats: { sites: out.children.length, meshes, lights: lights.length, colliders: colliders.length, interactables: interactables.length } };
}
