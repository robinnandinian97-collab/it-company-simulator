import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { toLocal, type Box2, type ResHouse, type ResRoomDef } from '@/data/residential';
import { interiorOf, type FurnItem } from '@/systems/residential/interior';

/**
 * Innenräume der Wohnsiedlung (Erweiterung W4) – Aufbau der Geometrie eines Hauses aus Grundriss und Einrichtung.
 *
 * Je Raum ein Mesh (Wandverkleidung mit Fenster- und Türöffnungen, Boden, Decke mit Leuchte, Treppe, Möbel). Licht ohne
 * Echtzeit-Lichtquellen: Die Raum-Meshes wechseln zwischen „Licht an“ (warm, unbeleuchtet gerendert), „Tageslicht“,
 * „dunkel“ und „Fernsehlicht“ (bläulich flackernd). Bildschirme (Fernseher, Monitore, Laptops) sind eigene Meshes und
 * leuchten, wenn sie laufen. Schattierung je Fläche ist in die Vertexfarben eingerechnet (Möbel behalten ihre Form).
 */

export type RoomLight = 'lit' | 'day' | 'dark' | 'tv';

export interface InteriorRoom {
  room: ResRoomDef;
  mesh: Mesh;
}
export interface InteriorScreen {
  room: ResRoomDef;
  kind: 'tv' | 'monitor';
  mesh: Mesh;
  mat: MeshBasicMaterial;
}
export interface BuiltInterior {
  house: string;
  group: Group;
  rooms: InteriorRoom[];
  screens: InteriorScreen[];
  dispose(): void;
}

// ---------------------------------------------------------------- Materialien (gemeinsam)
export const INTERIOR_MATS: Record<RoomLight, MeshBasicMaterial> = {
  lit: new MeshBasicMaterial({ vertexColors: true, color: new Color(1.0, 0.9, 0.74) }),
  day: new MeshBasicMaterial({ vertexColors: true, color: new Color(0.62, 0.64, 0.66) }),
  dark: new MeshBasicMaterial({ vertexColors: true, color: new Color(0.03, 0.032, 0.04) }),
  tv: new MeshBasicMaterial({ vertexColors: true, color: new Color(0.3, 0.38, 0.6) }),
};
export const INTERIOR_GLASS = new MeshStandardMaterial({ color: 0xcfe0ea, roughness: 0.04, metalness: 0.4, transparent: true, opacity: 0.14, depthWrite: false, side: DoubleSide });

// ---------------------------------------------------------------- Geometrie-Sammler
class Boxes {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly c: number[] = [];
  /** Quader als Maße + Farbe (x0, y0, z0, x1, y1, z1, r, g, b) – kompakter Export für Godot */
  readonly raw: number[] = [];

  /** Quader (Weltkoordinaten) mit Farbe; Flächen leicht unterschiedlich schattiert */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: Color): void {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    this.raw.push(x0, y0, z0, x1, y1, z1, col.r, col.g, col.b);
    const f = (nx: number, ny: number, nz: number, shade: number, v: number[][]) => {
      const r = col.r * shade;
      const g = col.g * shade;
      const b = col.b * shade;
      for (const i of [0, 1, 2, 0, 2, 3]) {
        this.p.push(v[i][0], v[i][1], v[i][2]);
        this.n.push(nx, ny, nz);
        this.c.push(r, g, b);
      }
    };
    f(0, 1, 0, 1.0, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    f(0, -1, 0, 0.55, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
    f(0, 0, 1, 0.86, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    f(0, 0, -1, 0.8, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    f(1, 0, 0, 0.92, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    f(-1, 0, 0, 0.74, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
  }

  mesh(mat: MeshBasicMaterial | MeshStandardMaterial): Mesh | null {
    if (!this.p.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    const m = new Mesh(g, mat);
    m.matrixAutoUpdate = false;
    m.userData.noBatch = true;
    return m;
  }
}

const C = (hex: string, k = 1) => new Color(hex).multiplyScalar(k);

/**
 * Lokales Rechteck (u/v) + Höhe → Quader in Weltkoordinaten
 */
function lbox(out: Boxes, h: ResHouse, q: Box2, y0: number, y1: number, col: Color): void {
  // ohne Rundung (toWorld/boxToRect runden auf cm – dünne Teile wie Bildschirmflächen und Fugen fielen sonst weg)
  const f = h.frame;
  const x0 = f.cx + f.ax * q.u0 + f.ix * q.v0;
  const z0 = f.cz + f.az * q.u0 + f.iz * q.v0;
  const x1 = f.cx + f.ax * q.u1 + f.ix * q.v1;
  const z1 = f.cz + f.az * q.u1 + f.iz * q.v1;
  out.box(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), col);
}

/** Möbel-lokaler Quader (x quer, y hoch, z von hinten −d/2 nach vorn +d/2) → Haus-lokal */
function itemBox(it: FurnItem, x0: number, x1: number, z0: number, z1: number): Box2 {
  const pts = [
    [x0, z0],
    [x1, z1],
  ].map(([x, z]) => {
    switch (it.rot) {
      case 0:
        return { u: it.u + x, v: it.v + z };
      case 2:
        return { u: it.u - x, v: it.v - z };
      case 1:
        return { u: it.u - z, v: it.v + x };
      default:
        return { u: it.u + z, v: it.v - x };
    }
  });
  return { u0: Math.min(pts[0].u, pts[1].u), u1: Math.max(pts[0].u, pts[1].u), v0: Math.min(pts[0].v, pts[1].v), v1: Math.max(pts[0].v, pts[1].v) };
}

// ---------------------------------------------------------------- Möbelformen
function furniture(out: Boxes, scr: { tv: Boxes; monitor: Boxes }, h: ResHouse, room: ResRoomDef, it: FurnItem): void {
  const base = room.y0 + it.y;
  const W = it.w / 2;
  const D = it.d / 2;
  const c1 = C(it.color);
  const c2 = C(it.color2);
  const dark = C('#1a1b1e');
  const metal = C('#9aa0a6');
  const add = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: Color, target: Boxes = out) => lbox(target, h, itemBox(it, x0, x1, z0, z1), base + y0, base + y1, col);
  const H = it.h;
  switch (it.kind) {
    case 'sofa':
    case 'sessel': {
      add(-W, W, 0.08, 0.42, -D, D, c1);
      add(-W, W, 0.42, H, -D, -D + 0.22, c1);
      add(-W, -W + 0.18, 0.42, 0.62, -D + 0.2, D, c1);
      add(W - 0.18, W, 0.42, 0.62, -D + 0.2, D, c1);
      const n = it.kind === 'sofa' ? Math.max(2, Math.round((it.w - 0.4) / 0.7)) : 1;
      const cw = (it.w - 0.36) / n;
      for (let k = 0; k < n; k++) add(-W + 0.18 + k * cw + 0.02, -W + 0.18 + (k + 1) * cw - 0.02, 0.42, 0.52, -D + 0.22, D - 0.03, C(it.color, 1.08));
      if (it.kind === 'sofa') for (const s of [-1, 1]) add(s * (W - 0.45) - 0.2, s * (W - 0.45) + 0.2, 0.52, 0.85, -D + 0.22, -D + 0.36, c2);
      for (const s of [-1, 1]) for (const t of [-1, 1]) add(s * (W - 0.06) - 0.03, s * (W - 0.06) + 0.03, 0, 0.08, t * (D - 0.06) - 0.03, t * (D - 0.06) + 0.03, dark);
      break;
    }
    case 'couchtisch':
    case 'esstisch': {
      add(-W, W, H - 0.04, H, -D, D, c1);
      for (const s of [-1, 1]) for (const t of [-1, 1]) add(s * (W - 0.08) - 0.03, s * (W - 0.08) + 0.03, 0, H - 0.04, t * (D - 0.08) - 0.03, t * (D - 0.08) + 0.03, C(it.color, 0.8));
      if (it.kind === 'esstisch') add(-0.08, 0.08, H, H + 0.18, -0.08, 0.08, C('#e8e4dc'));
      break;
    }
    case 'teppich':
      add(-W, W, 0, 0.012, -D, D, c1);
      add(-W + 0.12, W - 0.12, 0.012, 0.014, -D + 0.12, D - 0.12, C(it.color, 0.85));
      break;
    case 'tvboard':
    case 'sideboard':
    case 'kommode':
    case 'nachttisch':
    case 'schuhschrank': {
      add(-W, W, 0.06, H, -D, D, c1);
      add(-W + 0.02, W - 0.02, 0, 0.06, -D + 0.02, D - 0.04, dark);
      const rows = it.kind === 'tvboard' || it.kind === 'sideboard' ? 1 : it.kind === 'nachttisch' ? 2 : 3;
      for (let k = 1; k <= rows; k++) {
        const y = 0.06 + ((H - 0.06) * k) / (rows + 1);
        add(-W + 0.03, W - 0.03, y - 0.008, y + 0.008, D, D + 0.005, C(it.color, 0.7));
        add(-0.08, 0.08, y + 0.04, y + 0.06, D, D + 0.02, metal);
      }
      if (it.kind === 'tvboard' || it.kind === 'sideboard') for (const x of [-W / 2, W / 2]) add(x - 0.005, x + 0.005, 0.08, H - 0.02, D, D + 0.005, C(it.color, 0.7));
      break;
    }
    case 'tv': {
      add(-0.12, 0.12, 0, 0.04, -0.1, 0.1, dark);
      add(-0.03, 0.03, 0.04, 0.12, -0.02, 0.02, dark);
      add(-W, W, 0.12, 0.12 + H, -0.03, 0.02, dark);
      add(-W + 0.025, W - 0.025, 0.145, 0.095 + H, 0.02, 0.026, C('#ffffff'), scr.tv);
      break;
    }
    case 'konsole':
      add(-W, W, 0, H, -D, D, c1);
      add(-W + 0.02, -W + 0.06, H * 0.4, H * 0.6, D, D + 0.004, C('#3aa0ff'));
      break;
    case 'regal': {
      add(-W, -W + 0.03, 0, H, -D, D, c1);
      add(W - 0.03, W, 0, H, -D, D, c1);
      add(-W, W, 0, H, -D, -D + 0.02, C(it.color, 0.85));
      const shelves = 5;
      const books = ['#8c2f39', '#2f4b7c', '#e0b84a', '#4a7c59', '#d9d4c7', '#5b4a7a', '#c4673e'];
      for (let k = 0; k < shelves; k++) {
        const y = (H * k) / (shelves - 1);
        add(-W + 0.03, W - 0.03, Math.max(0, y - 0.02), y + 0.01, -D, D, c1);
        if (k === shelves - 1) continue;
        // Bücher/Ordner/Kisten
        let x = -W + 0.05;
        let s = it.variant * 7 + k * 3;
        while (x < W - 0.1) {
          const bw = 0.03 + ((s * 37) % 5) * 0.012;
          const bh = 0.18 + ((s * 13) % 6) * 0.02;
          if ((s * 11) % 9 === 0) x += 0.12;
          else add(x, Math.min(x + bw, W - 0.05), y + 0.01, y + 0.01 + bh, -D + 0.04, D - 0.03, C(books[s % books.length]));
          x += bw + 0.004;
          s++;
        }
      }
      break;
    }
    case 'pflanze':
      add(-W * 0.6, W * 0.6, 0, 0.32, -D * 0.6, D * 0.6, c2);
      add(-W, W, 0.32, H * 0.7, -D, D, c1);
      add(-W * 0.7, W * 0.7, H * 0.7, H, -D * 0.7, D * 0.7, C(it.color, 1.15));
      break;
    case 'stehlampe':
      add(-0.15, 0.15, 0, 0.03, -0.15, 0.15, c2);
      add(-0.015, 0.015, 0.03, H - 0.3, -0.015, 0.015, c2);
      add(-W, W, H - 0.32, H, -D, D, C('#f6e7c6'));
      break;
    case 'stuhl':
      add(-W, W, 0.43, 0.47, -D, D, c1);
      add(-W, W, 0.47, H, -D, -D + 0.04, c1);
      for (const s of [-1, 1]) for (const t of [-1, 1]) add(s * (W - 0.03) - 0.02, s * (W - 0.03) + 0.02, 0, 0.43, t * (D - 0.03) - 0.02, t * (D - 0.03) + 0.02, C(it.color, 0.8));
      break;
    case 'bett': {
      add(-W, W, 0.08, 0.32, -D, D, c1);
      add(-W, W, 0, 0.95, -D, -D + 0.06, c1);
      add(-W + 0.04, W - 0.04, 0.32, 0.5, -D + 0.06, D - 0.04, C('#efede8'));
      add(-W + 0.02, W - 0.02, 0.5, 0.56, -D + 0.6, D - 0.02, c2);
      add(-W + 0.02, W - 0.02, 0.3, 0.56, D - 0.06, D - 0.02, c2);
      const pillows = it.w > 1.4 ? [-W / 2, W / 2] : [0];
      for (const x of pillows) add(x - 0.3, x + 0.3, 0.5, 0.62, -D + 0.12, -D + 0.5, C('#fbfaf7'));
      break;
    }
    case 'matratze':
      add(-W, W, 0, 0.18, -D, D, c1);
      add(-W + 0.02, W - 0.02, 0.18, 0.23, -D + 0.5, D - 0.05, c2);
      add(-0.35, 0.35, 0.18, 0.28, -D + 0.08, -D + 0.45, C('#fbfaf7'));
      break;
    case 'kleiderschrank': {
      add(-W, W, 0, H, -D, D, c1);
      const doors = Math.max(2, Math.round(it.w / 0.55));
      for (let k = 1; k < doors; k++) {
        const x = -W + (it.w * k) / doors;
        add(x - 0.006, x + 0.006, 0.05, H - 0.05, D, D + 0.004, C(it.color, 0.7));
      }
      for (let k = 0; k < doors; k++) {
        const x = -W + (it.w * (k + 0.5)) / doors + (k % 2 ? -0.18 : 0.18);
        add(x - 0.012, x + 0.012, H * 0.45, H * 0.6, D, D + 0.025, metal);
      }
      break;
    }
    case 'spielzeug':
      add(-W, W, 0, H, -D, D, c1);
      add(-W + 0.1, -W + 0.3, H, H + 0.18, -0.1, 0.1, C('#f1c40f'));
      add(0, 0.22, H, H + 0.12, -0.15, 0.05, C('#e74c3c'));
      add(W - 0.2, W - 0.05, H, H + 0.25, 0, 0.15, C('#27ae60'));
      break;
    case 'schreibtisch': {
      add(-W, W, H - 0.04, H, -D, D, c1);
      add(-W, -W + 0.04, 0, H - 0.04, -D, D, c1);
      add(W - 0.42, W, 0, H - 0.04, -D + 0.02, D, C(it.color, 0.92));
      for (const y of [0.22, 0.45]) add(W - 0.4, W - 0.02, y - 0.006, y + 0.006, D, D + 0.004, C(it.color, 0.65));
      add(-W + 0.3, W - 0.6, H, H + 0.02, -0.05, 0.12, C('#2a2b2e'));
      break;
    }
    case 'buerostuhl':
      add(-0.3, 0.3, 0, 0.06, -0.3, 0.3, dark);
      add(-0.03, 0.03, 0.06, 0.45, -0.03, 0.03, metal);
      add(-W + 0.05, W - 0.05, 0.45, 0.52, -D + 0.05, D - 0.05, c1);
      add(-W + 0.08, W - 0.08, 0.52, H, -D + 0.05, -D + 0.1, c1);
      break;
    case 'pc':
      add(-W, W, 0, H, -D, D, c1);
      add(-W + 0.03, W - 0.03, H - 0.08, H - 0.06, D, D + 0.004, C('#36c5f0'));
      break;
    case 'monitor':
      add(-0.1, 0.1, 0, 0.02, -0.08, 0.08, dark);
      add(-0.02, 0.02, 0.02, 0.12, -0.06, -0.03, dark);
      add(-W, W, 0.1, H, -0.04, -0.01, dark);
      add(-W + 0.015, W - 0.015, 0.115, H - 0.015, -0.01, -0.006, C('#ffffff'), scr.monitor);
      break;
    case 'laptop':
      add(-W, W, 0, 0.018, -D, D, c1);
      add(-W, W, 0.018, 0.25, -D, -D + 0.012, c1);
      add(-W + 0.015, W - 0.015, 0.03, 0.235, -D + 0.012, -D + 0.016, C('#ffffff'), scr.monitor);
      break;
    case 'unterschrank':
    case 'herd':
    case 'spuele': {
      add(-W, W, 0.1, 0.88, -D, D - 0.02, c1);
      add(-W, W, 0, 0.1, -D, D - 0.08, dark);
      add(-W, W, 0.88, 0.92, -D, D + 0.02, c2);
      add(-W + 0.01, W - 0.01, 0.5, 0.51, D - 0.02, D - 0.015, C(it.color, 0.7));
      add(-0.12, 0.12, 0.78, 0.8, D - 0.02, D, metal);
      if (it.kind === 'herd') {
        add(-W + 0.04, W - 0.04, 0.92, 0.925, -D + 0.05, D - 0.05, dark);
        add(-W + 0.05, W - 0.05, 0.15, 0.48, D - 0.02, D - 0.01, C('#202226'));
      }
      if (it.kind === 'spuele') {
        add(-0.22, 0.22, 0.86, 0.925, -0.18, 0.18, C('#b8bcc0'));
        add(-0.02, 0.02, 0.92, 1.2, -D + 0.06, -D + 0.1, metal);
        add(-0.02, 0.02, 1.16, 1.2, -D + 0.06, -D + 0.25, metal);
      }
      break;
    }
    case 'kuehlschrank':
      add(-W, W, 0, H, -D, D, c1);
      add(-W + 0.01, W - 0.01, H * 0.62, H * 0.625, D, D + 0.004, C('#b9bcc0'));
      add(W - 0.08, W - 0.06, H * 0.3, H * 0.55, D, D + 0.03, metal);
      add(W - 0.08, W - 0.06, H * 0.68, H * 0.85, D, D + 0.03, metal);
      break;
    case 'oberschrank':
      add(-W, W, 0, H, -D, D, c1);
      add(-0.1, 0.1, 0.05, 0.07, D, D + 0.02, metal);
      break;
    case 'badewanne':
      add(-W, W, 0, H, -D, D, c1);
      add(-W + 0.08, W - 0.08, H - 0.02, H + 0.002, -D + 0.08, D - 0.08, C('#cfe6ee'));
      break;
    case 'dusche':
      add(-W, W, 0, 0.06, -D, D, C('#f4f4f2'));
      add(-W, -W + 0.015, 0.06, 2.0, -D, D, C('#d8ecf2'));
      add(-W, W, 0.06, 2.0, D - 0.015, D, C('#d8ecf2'));
      add(-0.08, 0.08, 1.85, 1.9, -D + 0.02, -D + 0.25, metal);
      break;
    case 'wc':
      add(-W + 0.03, W - 0.03, 0, 0.42, -D + 0.18, D, c1);
      add(-W, W, 0.4, 0.44, -D + 0.18, D, C('#ffffff'));
      add(-W, W, 0.42, 0.8, -D, -D + 0.18, c1);
      break;
    case 'waschtisch':
      add(-W, W, 0.05, H - 0.05, -D, D, c1);
      add(-W, W, H - 0.05, H, -D, D + 0.02, C('#f4f4f2'));
      add(-0.02, 0.02, H, H + 0.18, -D + 0.05, -D + 0.09, metal);
      break;
    case 'spiegel':
      add(-W, W, 0, H, -D, D, C('#d0e2ea'));
      break;
    case 'waschmaschine':
      add(-W, W, 0, H, -D, D, c1);
      add(-0.2, 0.2, 0.2, 0.6, D, D + 0.02, C('#3b4550'));
      break;
    case 'garderobe': {
      add(-W, W, H - 0.25, H, -D, -D + 0.03, c1);
      const coats = ['#2f3e4e', '#7a3b2e', '#4a5a3a', '#bfb3a0'];
      for (let k = 0; k < 3; k++) add(-W + 0.08 + k * 0.2, -W + 0.24 + k * 0.2, H - 1.05, H - 0.2, -D + 0.05, -D + 0.25, C(coats[(k + it.variant) % 4]));
      add(-W, W, 0, 0.05, -D, D, c1);
      break;
    }
    case 'karton':
      add(-W, W, 0, H, -D, D, c1);
      add(-W, W, H, H + 0.004, -0.03, 0.03, C('#d9c79a'));
      break;
    case 'staubsauger':
      add(-W, W, 0, H, -D, D, c1);
      add(-0.02, 0.02, H, H + 0.6, -0.02, 0.02, metal);
      break;
    case 'bild':
      add(-W, W, 0, H, -D, D, c2);
      add(-W + 0.04, W - 0.04, 0.04, H - 0.04, D, D + 0.003, c1);
      break;
    default:
      add(-W, W, 0, H, -D, D, c1);
  }
}

// ---------------------------------------------------------------- Raumhülle (Verkleidung, Boden, Decke)
function roomShell(out: Boxes, h: ResHouse, room: ResRoomDef, floorCol: Color, wallCol: Color): void {
  const B = room.box;
  const body = h.body;
  const T = 0.3;
  const inset = (edge: number, bodyEdge: number) => (Math.abs(edge - bodyEdge) < 0.03 ? T : 0.06);
  const i = { u0: B.u0 + inset(B.u0, body.u0), u1: B.u1 - inset(B.u1, body.u1), v0: B.v0 + inset(B.v0, body.v0), v1: B.v1 - inset(B.v1, body.v1) };
  const y0 = room.y0;
  const y1 = room.y0 + room.h;
  // Boden (Treppenloch im Obergeschoss aussparen)
  const hole = h.stairs.find((s) => s.floor + 1 === room.floor && s.box.u0 < i.u1 && s.box.u1 > i.u0 && s.box.v0 < i.v1 && s.box.v1 > i.v0)?.box;
  const floorRects: Box2[] = hole
    ? [
        { u0: i.u0, u1: i.u1, v0: i.v0, v1: Math.max(i.v0, hole.v0) },
        { u0: i.u0, u1: i.u1, v0: Math.min(i.v1, hole.v1), v1: i.v1 },
        { u0: i.u0, u1: Math.max(i.u0, hole.u0), v0: hole.v0, v1: hole.v1 },
        { u0: Math.min(i.u1, hole.u1), u1: i.u1, v0: hole.v0, v1: hole.v1 },
      ]
    : [i];
  for (const r of floorRects) if (r.u1 - r.u0 > 0.01 && r.v1 - r.v0 > 0.01) lbox(out, h, r, y0 - 0.06, y0, floorCol);
  // Decke und Leuchte
  lbox(out, h, i, y1, y1 + 0.04, C('#f3f1ec'));
  const cu = (i.u0 + i.u1) / 2;
  const cv = (i.v0 + i.v1) / 2;
  lbox(out, h, { u0: cu - 0.18, u1: cu + 0.18, v0: cv - 0.18, v1: cv + 0.18 }, y1 - 0.08, y1, C('#fff4dc', 1.25));
  // Wandverkleidung mit Öffnungen (Fenster dieses Geschosses, Innentüren)
  type Hole = { a0: number; a1: number; b0: number; b1: number };
  const sides: { key: 'v0' | 'v1' | 'u0' | 'u1'; at: number; a0: number; a1: number }[] = [
    { key: 'v0', at: i.v0, a0: i.u0, a1: i.u1 },
    { key: 'v1', at: i.v1, a0: i.u0, a1: i.u1 },
    { key: 'u0', at: i.u0, a0: i.v0, a1: i.v1 },
    { key: 'u1', at: i.u1, a0: i.v0, a1: i.v1 },
  ];
  const holes: Record<string, Hole[]> = { v0: [], v1: [], u0: [], u1: [] };
  for (const w of h.windows) {
    if (w.floor !== room.floor) continue;
    const c = toLocal(h.frame, w.x, w.z);
    const n = toLocal(h.frame, h.frame.cx + w.nx, h.frame.cz + w.nz);
    const key = n.v < -0.5 ? 'v0' : n.v > 0.5 ? 'v1' : n.u < -0.5 ? 'u0' : 'u1';
    const along = key === 'v0' || key === 'v1' ? c.u : c.v;
    const fixed = key === 'v0' || key === 'v1' ? c.v : c.u;
    const s = sides.find((x) => x.key === key)!;
    // Fenster gehört zur Außenwand dieses Raums?
    if (Math.abs(fixed - (key === 'v0' ? B.v0 : key === 'v1' ? B.v1 : key === 'u0' ? B.u0 : B.u1)) > 0.08) continue;
    if (along < s.a0 || along > s.a1) continue;
    holes[key].push({ a0: along - w.w / 2, a1: along + w.w / 2, b0: w.y - w.h / 2, b1: w.y + w.h / 2 });
  }
  for (const d of h.innerDoors) {
    if (d.floor !== room.floor || (d.a !== room.id && d.b !== room.id)) continue;
    const key = d.along === 'u' ? (Math.abs(d.at - B.v0) < 0.03 ? 'v0' : 'v1') : Math.abs(d.at - B.u0) < 0.03 ? 'u0' : 'u1';
    holes[key].push({ a0: d.c - d.w / 2, a1: d.c + d.w / 2, b0: y0, b1: y0 + 2.05 });
    // Zarge (nur einmal, vom Raum a aus)
    if (d.a === room.id) {
      const z: Box2 = d.along === 'u' ? { u0: d.c - d.w / 2 - 0.06, u1: d.c + d.w / 2 + 0.06, v0: d.at - 0.07, v1: d.at + 0.07 } : { u0: d.at - 0.07, u1: d.at + 0.07, v0: d.c - d.w / 2 - 0.06, v1: d.c + d.w / 2 + 0.06 };
      const zc = C('#f4f2ee');
      if (d.along === 'u') {
        lbox(out, h, { ...z, u1: z.u0 + 0.06 }, y0, y0 + 2.1, zc);
        lbox(out, h, { ...z, u0: z.u1 - 0.06 }, y0, y0 + 2.1, zc);
      } else {
        lbox(out, h, { ...z, v1: z.v0 + 0.06 }, y0, y0 + 2.1, zc);
        lbox(out, h, { ...z, v0: z.v1 - 0.06 }, y0, y0 + 2.1, zc);
      }
      lbox(out, h, z, y0 + 2.05, y0 + 2.12, zc);
    }
  }
  const t = 0.02;
  for (const s of sides) {
    const hs = holes[s.key];
    const cuts = [s.a0, s.a1, ...hs.flatMap((x) => [x.a0, x.a1])].filter((x) => x >= s.a0 && x <= s.a1).sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const c0 = cuts[k];
      const c1 = cuts[k + 1];
      if (c1 - c0 < 0.005) continue;
      const mid = (c0 + c1) / 2;
      const spans = hs.filter((x) => x.a0 <= mid && x.a1 >= mid).sort((p, q) => p.b0 - q.b0);
      let y = y0;
      const piece = (ya: number, yb: number) => {
        if (yb - ya < 0.005) return;
        const q: Box2 =
          s.key === 'v0' ? { u0: c0, u1: c1, v0: s.at, v1: s.at + t }
          : s.key === 'v1' ? { u0: c0, u1: c1, v0: s.at - t, v1: s.at }
          : s.key === 'u0' ? { u0: s.at, u1: s.at + t, v0: c0, v1: c1 }
          : { u0: s.at - t, u1: s.at, v0: c0, v1: c1 };
        lbox(out, h, q, ya, yb, wallCol);
      };
      for (const sp of spans) {
        piece(y, sp.b0);
        y = Math.max(y, sp.b1);
      }
      piece(y, y1);
    }
    // Sockelleiste
    const q: Box2 = s.key === 'v0' ? { u0: s.a0, u1: s.a1, v0: s.at, v1: s.at + 0.03 } : s.key === 'v1' ? { u0: s.a0, u1: s.a1, v0: s.at - 0.03, v1: s.at } : s.key === 'u0' ? { u0: s.at, u1: s.at + 0.03, v0: s.a0, v1: s.a1 } : { u0: s.at - 0.03, u1: s.at, v0: s.a0, v1: s.a1 };
    lbox(out, h, q, y0, y0 + 0.07, C('#f6f4ef'));
  }
  // Haustür/Terrassentür innen (Türblatt auf der Verkleidung)
  if (room.floor === 0) {
    for (const [u, v, s] of [[h.doorU, h.body.v0, 1], [h.backDoorU, h.body.v1, -1]] as [number, number, number][]) {
      if (u < B.u0 || u > B.u1 || Math.abs(v - (s > 0 ? B.v0 : B.v1)) > 0.05) continue;
      const vi = s > 0 ? i.v0 : i.v1;
      lbox(out, h, { u0: u - 0.5, u1: u + 0.5, v0: Math.min(vi, vi + s * 0.04), v1: Math.max(vi, vi + s * 0.04) }, y0, y0 + 2.1, C('#6b4f3a'));
    }
  }
}

function stairs(out: Boxes, h: ResHouse, box: Box2, y0: number, rise: number): void {
  const n = 14;
  const len = box.v1 - box.v0;
  const col = C('#a07850');
  for (let k = 0; k < n; k++) {
    const v0 = box.v0 + (len * k) / n;
    lbox(out, h, { u0: box.u0, u1: box.u1, v0, v1: box.v1 }, y0 + (rise * k) / n, y0 + (rise * (k + 1)) / n, k % 2 ? col : C('#9a734c'));
  }
  // Geländer
  lbox(out, h, { u0: box.u1 - 0.04, u1: box.u1, v0: box.v0, v1: box.v1 }, y0 + 0.9, y0 + rise + 0.9, C('#d8d6d0'));
}

// ---------------------------------------------------------------- Haus aufbauen
export function buildHouseInterior(h: ResHouse, skip: (itemId: string) => boolean = () => false): BuiltInterior {
  const group = new Group();
  group.name = `interior-${h.id}`;
  group.userData.noBatch = true;
  const data = interiorOf(h.id);
  const rooms: InteriorRoom[] = [];
  const screens: InteriorScreen[] = [];
  for (const room of h.rooms) {
    const out = new Boxes();
    const style = data.styles.get(room.id)!;
    roomShell(out, h, room, C(style.floor), C(style.wall));
    for (const s of h.stairs) {
      if (s.floor !== room.floor) continue;
      const b = s.box;
      if (b.u0 >= room.box.u0 - 0.01 && b.u1 <= room.box.u1 + 0.01 && b.v0 >= room.box.v0 - 0.01 && b.v1 <= room.box.v1 + 0.01) stairs(out, h, b, room.y0, h.floorH);
    }
    const scr = { tv: new Boxes(), monitor: new Boxes() };
    for (const it of data.items) if (it.room === room.id && !skip(it.id)) furniture(out, scr, h, room, it);
    const mesh = out.mesh(INTERIOR_MATS.dark);
    if (mesh) {
      mesh.name = 'animated';
      group.add(mesh);
      rooms.push({ room, mesh });
    }
    for (const kind of ['tv', 'monitor'] as const) {
      const mat = new MeshBasicMaterial({ vertexColors: true, color: 0x050608 });
      const m = scr[kind].mesh(mat);
      if (!m) continue;
      m.name = 'animated';
      group.add(m);
      screens.push({ room, kind, mesh: m, mat });
    }
  }
  // durchsichtige Scheiben (ersetzen die undurchsichtigen Instanzen, solange der Innenraum geladen ist)
  const glass = new Boxes();
  for (const w of h.windows) {
    // dünne Scheibe 10 cm hinter der Fassade
    const cx = w.x - w.nx * 0.1;
    const cz = w.z - w.nz * 0.1;
    const hx = Math.abs(w.nz) * (w.w / 2) + Math.abs(w.nx) * 0.005;
    const hz = Math.abs(w.nx) * (w.w / 2) + Math.abs(w.nz) * 0.005;
    glass.box(cx - hx, w.y - w.h / 2, cz - hz, cx + hx, w.y + w.h / 2, cz + hz, new Color(1, 1, 1));
  }
  const glassMesh = glass.mesh(INTERIOR_GLASS);
  if (glassMesh) {
    glassMesh.renderOrder = 2;
    group.add(glassMesh);
  }
  group.updateMatrixWorld(true);
  for (const o of group.children) o.updateMatrix();
  return {
    house: h.id,
    group,
    rooms,
    screens,
    dispose: () => {
      group.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      for (const s of screens) s.mat.dispose();
      group.removeFromParent();
    },
  };
}

/** Geräte, die beim Einbruch mitgenommen werden können (eigene Teile im Godot-Export) */
export const DEVICE_KINDS = new Set(['tv', 'konsole', 'pc', 'laptop', 'monitor']);

/** Quader eines Teils: je 9 Zahlen (x0, y0, z0, x1, y1, z1, r, g, b); Flächenschattierung wie Boxes.box */
export interface PartGeometry {
  boxes: number[];
}
/**
 * Innenraum eines Hauses als reine Geometrie (Export für Godot, G9): je Raum Hülle + Möbel ohne Geräte, Geräte je
 * Gegenstand einzeln (mit Bildschirmen), Bildschirme je Raum, durchsichtige Scheiben. Gleicher Aufbau wie
 * `buildHouseInterior`.
 */
export function interiorParts(h: ResHouse): {
  rooms: { room: ResRoomDef; geo: PartGeometry }[];
  devices: { id: string; room: string; kind: string; geo: PartGeometry; tv: PartGeometry | null; monitor: PartGeometry | null }[];
  screens: { room: string; kind: 'tv' | 'monitor'; geo: PartGeometry }[];
  glass: PartGeometry;
} {
  const data = interiorOf(h.id);
  const geo = (b: Boxes): PartGeometry => ({ boxes: b.raw });
  const rooms: { room: ResRoomDef; geo: PartGeometry }[] = [];
  const devices: { id: string; room: string; kind: string; geo: PartGeometry; tv: PartGeometry | null; monitor: PartGeometry | null }[] = [];
  const screens: { room: string; kind: 'tv' | 'monitor'; geo: PartGeometry }[] = [];
  for (const room of h.rooms) {
    const out = new Boxes();
    const style = data.styles.get(room.id)!;
    roomShell(out, h, room, C(style.floor), C(style.wall));
    for (const s of h.stairs) {
      if (s.floor !== room.floor) continue;
      const b = s.box;
      if (b.u0 >= room.box.u0 - 0.01 && b.u1 <= room.box.u1 + 0.01 && b.v0 >= room.box.v0 - 0.01 && b.v1 <= room.box.v1 + 0.01) stairs(out, h, b, room.y0, h.floorH);
    }
    const scr = { tv: new Boxes(), monitor: new Boxes() };
    for (const it of data.items) {
      if (it.room !== room.id) continue;
      if (DEVICE_KINDS.has(it.kind)) {
        const d = new Boxes();
        const ds = { tv: new Boxes(), monitor: new Boxes() };
        furniture(d, ds, h, room, it);
        devices.push({ id: it.id, room: room.id, kind: it.kind, geo: geo(d), tv: ds.tv.raw.length ? geo(ds.tv) : null, monitor: ds.monitor.raw.length ? geo(ds.monitor) : null });
      } else furniture(out, scr, h, room, it);
    }
    if (out.raw.length) rooms.push({ room, geo: geo(out) });
    for (const kind of ['tv', 'monitor'] as const) if (scr[kind].raw.length) screens.push({ room: room.id, kind, geo: geo(scr[kind]) });
  }
  const glass = new Boxes();
  for (const w of h.windows) {
    const cx = w.x - w.nx * 0.1;
    const cz = w.z - w.nz * 0.1;
    const hx = Math.abs(w.nz) * (w.w / 2) + Math.abs(w.nx) * 0.005;
    const hz = Math.abs(w.nx) * (w.w / 2) + Math.abs(w.nz) * 0.005;
    glass.box(cx - hx, w.y - w.h / 2, cz - hz, cx + hx, w.y + w.h / 2, cz + hz, new Color(1, 1, 1));
  }
  return { rooms, devices, screens, glass: geo(glass) };
}
