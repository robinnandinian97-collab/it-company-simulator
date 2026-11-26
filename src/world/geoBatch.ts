import { BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Mesh, Quaternion, Vector3, type Material, type Object3D } from 'three';

/**
 * Geometrie-Sammler für statische Außenwelt-Details: Quader, Flächen, Tafeln, Stäbe und beliebige Geometrien werden
 * je Material und 100-m-Kachel zu einem Mesh zusammengefasst (wenige Draw Calls, Kacheln außerhalb der Sicht fallen
 * durch das Frustum-Culling weg). UVs von Quadern in Weltmetern (Fugen/Texturen laufen über Teilgrenzen durch),
 * Farben als Vertexfarben (ein Material für viele Farbvarianten).
 */
export type Rgb = [number, number, number];
const WHITE: Rgb = [1, 1, 1];
const TILE = 100;

interface Bucket {
  p: number[];
  n: number[];
  uv: number[];
  c: number[];
}

export interface BoxOpts {
  color?: Rgb;
  /** Texturwiederholung in Metern */
  tile?: number;
  bottom?: boolean;
  top?: boolean;
}

const tmpV = new Vector3();
const tmpN = new Vector3();
const tmpM = new Matrix4();
const tmpNM = new Matrix4();
const tmpP = new Vector3();
const tmpS = new Vector3();
const tmpQ = new Quaternion();
const tmpE = new Euler();

export class GeoBatch<K extends string> {
  private readonly buckets = new Map<string, { key: K; b: Bucket }>();

  /**
   * @param tile Kachelgröße (m)
   * @param alias fasst Schlüssel mit gleichem Material zusammen (weniger Draw Calls)
   */
  constructor(
    private readonly tile = TILE,
    private readonly alias: (k: K) => K = (k) => k,
  ) {}

  private bucket(key: K, x: number, z: number): Bucket {
    const k = this.alias(key);
    const id = `${k}|${Math.floor(x / this.tile)}|${Math.floor(z / this.tile)}`;
    let e = this.buckets.get(id);
    if (!e) this.buckets.set(id, (e = { key: k, b: { p: [], n: [], uv: [], c: [] } }));
    return e.b;
  }

  /** Viereck (gegen den Uhrzeigersinn von der Normalenseite) */
  quad(k: K, v: Rgb[], uv: [number, number][], nrm: Rgb, color: Rgb = WHITE): void {
    const cx = (v[0][0] + v[2][0]) / 2;
    const cz = (v[0][2] + v[2][2]) / 2;
    const b = this.bucket(k, cx, cz);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      b.p.push(v[i][0], v[i][1], v[i][2]);
      b.n.push(nrm[0], nrm[1], nrm[2]);
      b.uv.push(uv[i][0], uv[i][1]);
      b.c.push(color[0], color[1], color[2]);
    }
  }

  /** Achsenparalleler Quader (ohne Unterseite, außer `bottom`) */
  box(k: K, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: BoxOpts = {}): void {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    const t = o.tile ?? 1;
    const c = o.color ?? WHITE;
    const u = (a: number) => a / t;
    this.quad(k, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[u(x0), u(y0)], [u(x1), u(y0)], [u(x1), u(y1)], [u(x0), u(y1)]], [0, 0, 1], c);
    this.quad(k, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[u(-x1), u(y0)], [u(-x0), u(y0)], [u(-x0), u(y1)], [u(-x1), u(y1)]], [0, 0, -1], c);
    this.quad(k, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[u(-z1), u(y0)], [u(-z0), u(y0)], [u(-z0), u(y1)], [u(-z1), u(y1)]], [1, 0, 0], c);
    this.quad(k, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[u(z0), u(y0)], [u(z1), u(y0)], [u(z1), u(y1)], [u(z0), u(y1)]], [-1, 0, 0], c);
    if (o.top !== false) this.quad(k, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [[u(x0), u(-z1)], [u(x1), u(-z1)], [u(x1), u(-z0)], [u(x0), u(-z0)]], [0, 1, 0], c);
    if (o.bottom) this.quad(k, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[u(x0), u(z0)], [u(x1), u(z0)], [u(x1), u(z1)], [u(x0), u(z1)]], [0, -1, 0], c);
  }

  /** Waagerechte Fläche nach oben */
  flat(k: K, x0: number, z0: number, x1: number, z1: number, y: number, o: { tile?: number; color?: Rgb } = {}): void {
    if (x1 - x0 < 1e-4 || z1 - z0 < 1e-4) return;
    const t = o.tile ?? 1;
    this.quad(k, [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [[x0 / t, -z1 / t], [x1 / t, -z1 / t], [x1 / t, -z0 / t], [x0 / t, -z0 / t]], [0, 1, 0], o.color ?? WHITE);
  }

  /** Senkrechte Tafel (Mittelpunkt, Breite, Höhe, Drehung; Vorderseite zeigt nach (sin rotY, 0, cos rotY)), UV-Rechteck */
  plate(k: K, cx: number, cy: number, cz: number, w: number, h: number, rotY: number, uv: [number, number, number, number] = [0, 0, 1, 1], twoSided = false, color: Rgb = WHITE): void {
    const ax = Math.cos(rotY);
    const az = -Math.sin(rotY);
    const nx = Math.sin(rotY);
    const nz = Math.cos(rotY);
    const [u0, v0, u1, v1] = uv;
    const p = (s: number, t: number, side: number): Rgb => [cx + ax * s + nx * 0.004 * side, cy + t, cz + az * s + nz * 0.004 * side];
    this.quad(k, [p(-w / 2, -h / 2, 1), p(w / 2, -h / 2, 1), p(w / 2, h / 2, 1), p(-w / 2, h / 2, 1)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [nx, 0, nz], color);
    if (twoSided) this.quad(k, [p(w / 2, -h / 2, -1), p(-w / 2, -h / 2, -1), p(-w / 2, h / 2, -1), p(w / 2, h / 2, -1)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [-nx, 0, -nz], color);
  }

  /** Beliebige Geometrie mit Lage, Drehung (Euler XYZ) und Skalierung übernehmen */
  geo(k: K, g: BufferGeometry, x: number, y: number, z: number, o: { rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number; color?: Rgb } = {}): void {
    tmpE.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    tmpM.compose(tmpP.set(x, y, z), tmpQ.setFromEuler(tmpE), tmpS.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1));
    this.geoMatrix(k, g, tmpM, o.color);
  }

  geoMatrix(k: K, g: BufferGeometry, m: Matrix4, color: Rgb = WHITE): void {
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = g.attributes.color;
    const idx = g.index;
    tmpNM.copy(m).invert().transpose();
    const e = m.elements;
    const b = this.bucket(k, e[12], e[14]);
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i++) {
      const j = idx ? idx.getX(i) : i;
      tmpV.fromBufferAttribute(pos, j).applyMatrix4(m);
      b.p.push(tmpV.x, tmpV.y, tmpV.z);
      if (nor) {
        tmpN.fromBufferAttribute(nor, j).transformDirection(tmpNM);
        b.n.push(tmpN.x, tmpN.y, tmpN.z);
      } else b.n.push(0, 1, 0);
      if (uv) b.uv.push(uv.getX(j), uv.getY(j));
      else b.uv.push(0, 0);
      if (col) b.c.push(col.getX(j) * color[0], col.getY(j) * color[1], col.getZ(j) * color[2]);
      else b.c.push(color[0], color[1], color[2]);
    }
  }

  /** Stab/Rohr von a nach b */
  rod(k: K, a: Rgb, b: Rgb, r: number, seg = 8, color: Rgb = WHITE): void {
    const va = new Vector3(...a);
    const dir = new Vector3(...b).sub(va);
    const len = dir.length();
    if (len < 1e-4) return;
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
    const mid = va.addScaledVector(dir, 0.5);
    tmpM.compose(mid, q, new Vector3(r, len, r));
    this.geoMatrix(k, rodGeo(seg), tmpM, color);
  }

  /** Gesammelte Daten je Material und Kachel abgeben (Export für Godot, G9) und leeren */
  drain(): { key: K; tile: [number, number]; p: number[]; n: number[]; uv: number[]; c: number[] }[] {
    const out = [...this.buckets.entries()]
      .filter(([, e]) => e.b.p.length)
      .map(([id, e]) => {
        const [, tx, tz] = id.split('|');
        return { key: e.key, tile: [Number(tx), Number(tz)] as [number, number], ...e.b };
      });
    this.buckets.clear();
    return out;
  }

  get empty(): boolean {
    return this.buckets.size === 0;
  }

  /** Meshes erzeugen und anhängen; liefert Anzahl und Dreiecke */
  build(mats: Record<K, Material>, parent: Object3D, castShadow: (k: K) => boolean = () => true, name = 'batch'): { meshes: number; triangles: number } {
    let meshes = 0;
    let triangles = 0;
    for (const { key, b } of this.buckets.values()) {
      if (!b.p.length) continue;
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new Float32BufferAttribute(b.n, 3));
      g.setAttribute('uv', new Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new Float32BufferAttribute(b.c, 3));
      g.computeBoundingSphere();
      const m = new Mesh(g, mats[key]);
      m.name = `${name}-${key}`;
      m.castShadow = castShadow(key);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      parent.add(m);
      meshes++;
      triangles += b.p.length / 9;
    }
    this.buckets.clear();
    return { meshes, triangles: Math.round(triangles) };
  }
}

const rodCache = new Map<number, BufferGeometry>();
/** Einheitszylinder (Radius 1, Höhe 1) */
function rodGeo(seg: number): BufferGeometry {
  let g = rodCache.get(seg);
  if (!g) rodCache.set(seg, (g = new CylinderGeometry(1, 1, 1, seg, 1, false)));
  return g;
}

export const rgb = (hex: number | string): Rgb => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};
