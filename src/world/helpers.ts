import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { CollisionWorld } from '@/physics/CollisionWorld';

/**
 * Geometrie-Cache: identische Box-/Zylindermaße teilen sich eine Geometrie.
 */
const boxCache = new Map<string, BoxGeometry>();
const cylCache = new Map<string, CylinderGeometry>();

export function boxGeo(w: number, h: number, d: number): BoxGeometry {
  const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}`;
  let g = boxCache.get(key);
  if (!g) {
    g = new BoxGeometry(w, h, d);
    boxCache.set(key, g);
  }
  return g;
}

/**
 * Box mit maßstäblichen UV-Koordinaten (1 Texturwiederholung je `tile` Meter) – für Wände und
 * große Flächen, damit Putz/Struktur nicht mit der Bauteilgröße verzerrt wird.
 */
const boxUvCache = new Map<string, BoxGeometry>();
export function boxGeoUV(w: number, h: number, d: number, tile = 1.2): BoxGeometry {
  const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}|${tile}`;
  let g = boxUvCache.get(key);
  if (!g) {
    g = new BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    // Flächenreihenfolge: +X, −X, +Y, −Y, +Z, −Z (je 4 Ecken)
    const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++)
      for (let k = 0; k < 4; k++) {
        const i = f * 4 + k;
        uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
      }
    uv.needsUpdate = true;
    boxUvCache.set(key, g);
  }
  return g;
}

export function cylGeo(rt: number, rb: number, h: number, seg = 20): CylinderGeometry {
  const key = `${rt}|${rb}|${h}|${seg}`;
  let g = cylCache.get(key);
  if (!g) {
    g = new CylinderGeometry(rt, rb, h, seg);
    cylCache.set(key, g);
  }
  return g;
}

export interface MeshOpts {
  cast?: boolean;
  receive?: boolean;
  rx?: number;
  ry?: number;
  rz?: number;
}

/** Mesh erzeugen, positionieren (Mittelpunkt) und optional anhängen. */
export function mesh(
  geo: BufferGeometry,
  mat: Material,
  x: number,
  y: number,
  z: number,
  parent?: Object3D,
  opts: MeshOpts = {},
): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  parent?.add(m);
  return m;
}

/** Box mit Mittelpunkt (x, y, z) */
export function box(
  w: number,
  h: number,
  d: number,
  mat: Material,
  x: number,
  y: number,
  z: number,
  parent?: Object3D,
  opts?: MeshOpts,
): Mesh {
  return mesh(boxGeo(w, h, d), mat, x, y, z, parent, opts);
}

/** Box, deren Unterkante auf y liegt */
export function boxOn(
  w: number,
  h: number,
  d: number,
  mat: Material,
  x: number,
  y: number,
  z: number,
  parent?: Object3D,
  opts?: MeshOpts,
): Mesh {
  return box(w, h, d, mat, x, y + h / 2, z, parent, opts);
}

export function cyl(
  rt: number,
  rb: number,
  h: number,
  mat: Material,
  x: number,
  y: number,
  z: number,
  parent?: Object3D,
  opts?: MeshOpts & { seg?: number },
): Mesh {
  return mesh(cylGeo(rt, rb, h, opts?.seg ?? 20), mat, x, y, z, parent, opts);
}

export const group = (name?: string): Group => {
  const g = new Group();
  if (name) g.name = name;
  return g;
};

/**
 * Objekt in der Welt platzieren und (optional) einen Kollisionsquader für seinen
 * Grundriss anlegen. Rotation in 90°-Schritten wird beim Kollider berücksichtigt.
 */
export function place(
  obj: Object3D,
  parent: Object3D,
  x: number,
  z: number,
  rotY = 0,
  footprint?: { w: number; d: number; collision: CollisionWorld; tag?: string },
  y = 0,
): Object3D {
  obj.position.set(x, y, z);
  obj.rotation.y = rotY;
  parent.add(obj);
  if (footprint) {
    const quarter = Math.round(rotY / (Math.PI / 2));
    const swap = Math.abs(quarter) % 2 === 1;
    const w = swap ? footprint.d : footprint.w;
    const d = swap ? footprint.w : footprint.d;
    footprint.collision.addCentered(x, z, w, d, footprint.tag);
  }
  return obj;
}

/** Schatten für eine ganze Gruppe setzen */
export function shadows(obj: Object3D, cast: boolean, receive = true): void {
  obj.traverse((o) => {
    if ((o as Mesh).isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
}
