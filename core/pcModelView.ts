import { BoxGeometry, CylinderGeometry, Mesh, MeshStandardMaterial, TorusGeometry, type Object3D } from 'three';
import { gameStore } from '@/state/gameStore';
import { buildAt } from '@/systems/company/expansion';
import { buildPcModel } from '@/world/props/pcModel';
import type { Materials } from '@/world/materials';

/**
 * G12 · 3D-Modell des PCs im Aufbau für die Godot-Welt (Montageplatz und Vorschau im Montage-Fenster).
 *
 * Der Kern baut das Modell mit derselben Funktion wie das Hauptspiel (buildPcModel, src/world/props/pcModel.ts) –
 * mit Platzhalter-Materialien, die nur ihren Namen tragen – und schickt die Teile als einfache Körper mit Lage
 * zurück: Quader (w, h, d), Zylinder (oben, unten, Höhe) und Ringe (Radius, Rohr). Godot setzt daraus das Modell
 * zusammen und färbt es nach dem Materialnamen. So bleibt die Bauteil-Anordnung an einer Stelle.
 */

export interface PcPart {
  /** box | cyl | torus */
  g: string;
  /** Maße je Form: box [w, h, d], cyl [radiusOben, radiusUnten, h], torus [radius, rohr] */
  s: number[];
  /** Materialname (Schlüssel in Materials) */
  m: string;
  /** Lage: 3×4-Matrix spaltenweise (Basis x, y, z, Ursprung) relativ zum Modell */
  t: number[];
}

const placeholder = new Proxy({} as Record<string, MeshStandardMaterial>, {
  get(cache, key: string) {
    if (typeof key !== 'string') return undefined;
    if (!cache[key]) {
      const mat = new MeshStandardMaterial();
      mat.name = key;
      cache[key] = mat;
    }
    return cache[key];
  },
}) as unknown as Materials;

function round(n: number): number {
  return Math.round(n * 100000) / 100000;
}

/** Modell eines Baus als Teileliste (leer, wenn kein Gehäuse eingebaut ist) */
export function pcModelParts(bench: 'main' | 'ext' = 'main'): { key: string; parts: PcPart[] } {
  const b = buildAt(gameStore.getState(), bench);
  const key = b ? JSON.stringify(b.parts) : '';
  const root = buildPcModel(placeholder, b);
  root.updateMatrixWorld(true);
  const parts: PcPart[] = [];
  root.traverse((o: Object3D) => {
    if (!(o instanceof Mesh) || !o.visible) return;
    const geo = o.geometry;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const e = o.matrixWorld.elements;
    const t = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14]].map(round);
    let g = '';
    let s: number[] = [];
    if (geo instanceof BoxGeometry) {
      g = 'box';
      s = [geo.parameters.width, geo.parameters.height, geo.parameters.depth];
    } else if (geo instanceof CylinderGeometry) {
      g = 'cyl';
      s = [geo.parameters.radiusTop, geo.parameters.radiusBottom, geo.parameters.height];
    } else if (geo instanceof TorusGeometry) {
      g = 'torus';
      s = [geo.parameters.radius, geo.parameters.tube];
    } else {
      // andere Formen als umhüllender Quader
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      g = 'box';
      s = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z];
    }
    parts.push({ g, s: s.map(round), m: (mat as { name?: string })?.name || 'plasticGrey', t });
  });
  return { key, parts };
}
