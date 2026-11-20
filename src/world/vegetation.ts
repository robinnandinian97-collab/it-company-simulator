import { BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Mesh, OctahedronGeometry, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded, surfaceTexture } from './textures';

/**
 * VEGETATION (Grafik-Update „Umwelt“): Bäume, Büsche, Hecken und Blumenbeete aus Grundkörpern, aber organisch:
 * Laubkronen aus mehreren unregelmäßig verformten Blättermassen mit Ästen, schlanke Pappeln, Nadelbäume,
 * Büsche mit Blüten. Farben als Vertexfarben (Stamm, mehrere Grüntöne, Blüten), ein gemeinsames Laubmaterial mit
 * Blätterstruktur. Bäume werden instanziert (je Art und Kachel ein Draw Call).
 */

/** Unregelmäßige Blättermasse: Ikosaeder mit Rauschverformung, weiche Normalen */
const blobCache = new Map<number, BufferGeometry>();
export function blob(variant: number, detail = 1): BufferGeometry {
  const key = variant * 10 + detail;
  let g = blobCache.get(key);
  if (g) return g;
  g = new IcosahedronGeometry(1, detail);
  const pos = g.attributes.position;
  const nor = new Float32Array(pos.count * 3);
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    // gleiche Position → gleiche Verformung (keine Risse zwischen Dreiecken)
    const n = Math.sin(v.x * 5.1 + variant * 1.7) * Math.cos(v.y * 4.3 + variant) * Math.sin(v.z * 6.2 - variant * 0.9);
    const k = 1 + n * 0.22 + Math.sin(v.y * 9 + v.x * 7 + variant) * 0.05;
    pos.setXYZ(i, v.x * k, v.y * k * 0.92, v.z * k);
    nor[i * 3] = v.x;
    nor[i * 3 + 1] = v.y;
    nor[i * 3 + 2] = v.z;
  }
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  blobCache.set(key, g);
  return g;
}

type Rgb = [number, number, number];
const hex = (h: number): Rgb => {
  const c = new Color(h);
  return [c.r, c.g, c.b];
};

class Builder {
  readonly parts: BufferGeometry[] = [];
  add(src: BufferGeometry, color: Rgb, m: Matrix4, jitter = 0, rnd?: () => number): void {
    const g = (src.index ? src.toNonIndexed() : src.clone()).applyMatrix4(m);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const j = jitter && rnd ? 1 + (rnd() - 0.5) * jitter : 1;
      // dunkler nach unten/innen (Selbstverschattung der Krone)
      const shade = 0.82 + 0.18 * Math.max(0, Math.min(1, (g.attributes.normal.getY(i) + 1) / 2));
      c[i * 3] = color[0] * j * shade;
      c[i * 3 + 1] = color[1] * j * shade;
      c[i * 3 + 2] = color[2] * j * shade;
    }
    g.setAttribute('color', new Float32BufferAttribute(c, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2), 2));
    this.parts.push(g);
  }
  merged(): BufferGeometry {
    const g = mergeGeometries(this.parts.map((p) => {
      const q = new BufferGeometry();
      q.setAttribute('position', p.attributes.position);
      q.setAttribute('normal', p.attributes.normal);
      q.setAttribute('uv', p.attributes.uv);
      q.setAttribute('color', p.attributes.color);
      return q;
    }), false)!;
    g.computeBoundingSphere();
    return g;
  }
}

const M = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0): Matrix4 => {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ry).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), rx)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), rz)), new Vector3(sx, sy, sz));
};

const BARK = hex(0x5b4636);
const LEAVES = [hex(0x4c7a33), hex(0x5d8a3a), hex(0x3f6d2d), hex(0x6a9440), hex(0x557f36)];

export type TreeKind = 'laub' | 'pappel' | 'nadel' | 'jung';
export const TREE_KINDS: TreeKind[] = ['laub', 'pappel', 'nadel', 'jung'];

/** Baum mit Fuß im Ursprung, Größe ≈ 1 (Laubbaum ≈ 6,5 m hoch bei Skalierung 1) */
export function treeGeometry(kind: TreeKind, variant = 0): BufferGeometry {
  const b = new Builder();
  const rnd = seeded(1000 + variant * 31 + kind.length * 7);
  const trunk = new CylinderGeometry(0.11, 0.2, 1, 7, 1);
  trunk.translate(0, 0.5, 0);
  const branch = new CylinderGeometry(0.04, 0.08, 1, 5, 1);
  branch.translate(0, 0.5, 0);
  switch (kind) {
    case 'laub':
    case 'jung': {
      const small = kind === 'jung';
      const th = small ? 2.2 : 2.9;
      b.add(trunk, BARK, M(0, 0, 0, small ? 0.6 : 1, th, small ? 0.6 : 1), 0.1, rnd);
      // Äste in die Krone
      for (let i = 0; i < (small ? 3 : 4); i++) {
        const a = (i / 4) * Math.PI * 2 + rnd();
        b.add(branch, BARK, M(0, th * 0.75, 0, small ? 0.7 : 1, small ? 1.1 : 1.6, small ? 0.7 : 1, 0.75, a, 0), 0.1, rnd);
      }
      const n = small ? 5 : 9;
      const cy = small ? 3.2 : 4.6;
      const R = small ? 1.1 : 1.85;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd() * 0.6;
        const top = i === 0;
        const rr = top ? 0 : R * (0.45 + rnd() * 0.35);
        const y = top ? cy + R * 0.55 : cy + (rnd() - 0.4) * R * 0.8;
        const s = (small ? 0.75 : 1.15) * (0.75 + rnd() * 0.45);
        b.add(blob(i % 5), LEAVES[Math.floor(rnd() * LEAVES.length)], M(Math.cos(a) * rr, y, Math.sin(a) * rr, s * 1.1, s, s * 1.1, 0, rnd() * 6, 0), 0.12, rnd);
      }
      break;
    }
    case 'pappel': {
      b.add(trunk, BARK, M(0, 0, 0, 0.8, 2.2, 0.8), 0.1, rnd);
      for (let i = 0; i < 6; i++) {
        const y = 2.4 + i * 1.05;
        const s = 0.95 - Math.abs(i - 2.2) * 0.12;
        b.add(blob((i + 2) % 5), LEAVES[(i + variant) % LEAVES.length], M((rnd() - 0.5) * 0.3, y, (rnd() - 0.5) * 0.3, s * 0.85, s * 1.25, s * 0.85, 0, rnd() * 6, 0), 0.12, rnd);
      }
      break;
    }
    case 'nadel': {
      b.add(trunk, BARK, M(0, 0, 0, 0.7, 1.6, 0.7), 0.1, rnd);
      const dark = [hex(0x2e5230), hex(0x355c35), hex(0x29492b)];
      for (let i = 0; i < 5; i++) {
        const cone = new ConeGeometry(1, 1.9, 9, 1);
        const y = 1.6 + i * 1.05;
        const s = 1.75 - i * 0.3;
        b.add(cone, dark[i % 3], M(0, y + 0.8, 0, s, 1, s, 0, i * 0.7, 0), 0.1, rnd);
      }
      break;
    }
  }
  return b.merged();
}

/** Busch (Durchmesser ≈ 1,4 m, Höhe ≈ 1 m); `flowers` setzt Blütenpunkte – je Variante/Blütenfarbe einmal erzeugt */
const bushCache = new Map<string, BufferGeometry>();
export function bushGeometry(variant = 0, flowers: number | null = null): BufferGeometry {
  const key = `${variant % 5}|${flowers}`;
  let g = bushCache.get(key);
  if (!g) bushCache.set(key, (g = makeBush(variant % 5, flowers)));
  return g;
}
function makeBush(variant: number, flowers: number | null): BufferGeometry {
  const b = new Builder();
  const rnd = seeded(500 + variant * 13);
  const n = 5 + (variant % 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd();
    const r = i === 0 ? 0 : 0.3 + rnd() * 0.2;
    const s = 0.38 + rnd() * 0.2;
    // nur die beiden größten Blättermassen fein, der Rest grob (Busch ≈ 700 statt 3000 Eckpunkte)
    b.add(blob((i + variant) % 5, i < 2 ? 1 : 0), LEAVES[Math.floor(rnd() * LEAVES.length)], M(Math.cos(a) * r, 0.35 + rnd() * 0.25 + (i === 0 ? 0.2 : 0), Math.sin(a) * r, s * 1.1, s, s * 1.1), 0.15, rnd);
  }
  if (flowers !== null) {
    const col = hex(flowers);
    const dot = new OctahedronGeometry(0.055, 0);
    for (let i = 0; i < 18; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * 0.65;
      b.add(dot, col, M(Math.cos(a) * r, 0.55 + rnd() * 0.45 - r * 0.3, Math.sin(a) * r), 0.2, rnd);
    }
  }
  return b.merged();
}

/** Ziel für Geometrie mit Lage und Farbe (z. B. GeoBatch – schreibt ohne Zwischenkopien) */
export type GeoSink = (g: BufferGeometry, m: Matrix4, color: Rgb) => void;

/** Hecke über einem Rechteck: Kern + unregelmäßige Oberkante und Seiten aus Blättermassen */
export function hedgeGeometry(minX: number, maxX: number, minZ: number, maxZ: number, h: number, seed = 1): BufferGeometry {
  const b = new Builder();
  hedgeInto((g, m, c) => b.add(g, c, m, 0.14, seeded(seed)), minX, maxX, minZ, maxZ, h, seed);
  return b.merged();
}

/** Hecke direkt in ein Ziel schreiben (schnell, für viele Hecken) */
export function hedgeInto(sink: GeoSink, minX: number, maxX: number, minZ: number, maxZ: number, h: number, seed = 1): void {
  const b = { add: (g: BufferGeometry, c: Rgb, m: Matrix4, _jitter?: number, _rnd?: () => number) => sink(g, m, c) };
  const rnd = seeded(seed);
  const w = maxX - minX;
  const d = maxZ - minZ;
  const along = w >= d;
  const len = along ? w : d;
  const thick = along ? d : w;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  // Kern (Quader, fast volle Größe) – darauf eine fein unregelmäßige Oberkante und flache Ausbuchtungen an den Seiten
  const coreGeo = boxGeo();
  b.add(coreGeo, LEAVES[2], M(cx, (h - 0.06) / 2, cz, w - 0.03, h - 0.06, d - 0.03), 0.1, rnd);
  const n = Math.max(2, Math.round(len / 0.26));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5;
    const x = along ? cx + t * len + (rnd() - 0.5) * 0.08 : cx + (rnd() - 0.5) * thick * 0.15;
    const z = along ? cz + (rnd() - 0.5) * thick * 0.15 : cz + t * len + (rnd() - 0.5) * 0.08;
    const s = thick * (0.48 + rnd() * 0.1);
    const lump = 0.17 + rnd() * 0.05;
    b.add(blob(i % 5, 0), LEAVES[Math.floor(rnd() * LEAVES.length)], M(x, h - 0.07 + rnd() * 0.04, z, along ? lump : s, 0.1 + rnd() * 0.04, along ? s : lump), 0.16, rnd);
    for (const side of [-1, 1]) {
      if (rnd() < 0.45) continue;
      const sx = along ? x : cx + side * thick * 0.47;
      const sz = along ? cz + side * thick * 0.47 : z;
      const sy = h * (0.2 + rnd() * 0.65);
      b.add(blob((i + 3) % 5, 0), LEAVES[Math.floor(rnd() * LEAVES.length)], M(sx, sy, sz, along ? 0.16 : 0.05, 0.14, along ? 0.05 : 0.16), 0.16, rnd);
    }
  }
}

/** Blumenbeet: Einfassung, Erde, Blüten in Reihen (Mittelpunkt im Ursprung, Größe w × d) – zwischengespeichert */
const bedCache = new Map<string, BufferGeometry>();
export function flowerBedGeometry(w: number, d: number, seed = 1): BufferGeometry {
  const key = `${w}|${d}|${seed % 6}`;
  let g = bedCache.get(key);
  if (!g) bedCache.set(key, (g = makeBed(w, d, seed % 6)));
  return g;
}
function makeBed(w: number, d: number, seed: number): BufferGeometry {
  const b = new Builder();
  const rnd = seeded(seed);
  b.add(boxGeo(), hex(0x9a958c), M(0, 0.09, -d / 2 + 0.05, w, 0.18, 0.1), 0.05, rnd);
  b.add(boxGeo(), hex(0x9a958c), M(0, 0.09, d / 2 - 0.05, w, 0.18, 0.1), 0.05, rnd);
  b.add(boxGeo(), hex(0x9a958c), M(-w / 2 + 0.05, 0.09, 0, 0.1, 0.18, d - 0.2), 0.05, rnd);
  b.add(boxGeo(), hex(0x9a958c), M(w / 2 - 0.05, 0.09, 0, 0.1, 0.18, d - 0.2), 0.05, rnd);
  b.add(boxGeo(), hex(0x3b2a1e), M(0, 0.07, 0, w - 0.2, 0.14, d - 0.2), 0.1, rnd);
  const colors = [0xd8453b, 0xf1c232, 0xe9e4f2, 0x9b59b6, 0xe86aa6, 0xf08a24].map(hex);
  const dot = new OctahedronGeometry(0.065, 0);
  const leaf = blob(1, 0);
  const rows = Math.max(1, Math.floor((d - 0.3) / 0.28));
  const cols = Math.max(1, Math.floor((w - 0.3) / 0.22));
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = -w / 2 + 0.2 + (i + 0.5) * ((w - 0.4) / cols) + (rnd() - 0.5) * 0.05;
      const z = -d / 2 + 0.2 + (j + 0.5) * ((d - 0.4) / rows) + (rnd() - 0.5) * 0.05;
      b.add(leaf, LEAVES[(i + j) % LEAVES.length], M(x, 0.2, z, 0.1, 0.08, 0.1), 0.2, rnd);
      b.add(dot, colors[(Math.floor(i / 2) + j * 2 + seed) % colors.length], M(x, 0.29 + rnd() * 0.05, z), 0.15, rnd);
    }
  return b.merged();
}

let boxCache: BufferGeometry | null = null;
function boxGeo(): BufferGeometry {
  if (!boxCache) boxCache = new BoxGeometry(1, 1, 1);
  return boxCache;
}

/** Fertiges Hecken-Mesh (Schatten an) – Kollision legt der Aufrufer an */
export function hedgeMesh(minX: number, maxX: number, minZ: number, maxZ: number, h: number, seed = 1): Mesh {
  const m = new Mesh(hedgeGeometry(minX, maxX, minZ, maxZ, h, seed), foliageMaterial());
  m.name = 'hedge';
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Gemeinsames Laubmaterial (Vertexfarben × Blätterstruktur) */
let leafMat: MeshStandardMaterial | null = null;
export function foliageMaterial(): MeshStandardMaterial {
  if (!leafMat) {
    const tex = surfaceTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#d4d4d4';
      c.fillRect(0, 0, w, h);
      const rnd = seeded(4242);
      for (let i = 0; i < 2600; i++) {
        const v = 150 + Math.round(rnd() * 105);
        c.fillStyle = `rgba(${v},${v},${v},0.9)`;
        const x = rnd() * w;
        const y = rnd() * h;
        c.beginPath();
        c.ellipse(x, y, 2 + rnd() * 3, 1 + rnd() * 1.6, rnd() * Math.PI, 0, Math.PI * 2);
        c.fill();
      }
    });
    tex.repeat.set(3, 3);
    leafMat = new MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 0.82, metalness: 0 });
    leafMat.name = 'foliage';
  }
  return leafMat;
}
