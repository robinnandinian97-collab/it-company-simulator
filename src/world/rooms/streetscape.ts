import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import type { WorldContext } from '../WorldContext';
import { CAR_TYPES, carGeometries } from '../carModel';
import { GeoBatch, rgb, type Rgb } from '../geoBatch';
import { canvasTexture, registerDetail, seeded, surfaceTexture } from '../textures';
import { bushGeometry, flowerBedGeometry, foliageMaterial, hedgeInto, treeGeometry, type TreeKind } from '../vegetation';
import { BLOCKS, CITY_BUILDINGS, CUSTOMER_PLOTS, PARK_PATHS, ROAD_WIDTH, STREETS_X, STREETS_Z, TREES, type CityBuilding, type Rect } from '@/data/city';
import { COMPANY_GROUNDS } from '@/data/building';
import { DRIVEWAYS, FRONT_HEDGES, PARKED_CARS, PARKING_LOTS, ROAD_DETAILS, SHOPFRONTS, STREET_FURNITURE, STREET_TREES, furnitureColliders, type SignKind } from '../streetFurniture';

/**
 * STRASSENRAUM UND DETAILS (Grafik-Update „Umwelt“): baut aus `streetFurniture.ts` und den Stadtdaten
 *  - Stadtmobiliar (Bänke, Mülleimer, Fahrradständer mit Rädern, Briefkästen, Litfaßsäulen, Bushaltestellen,
 *    Pflanzkübel, Hydranten) und Verkehrszeichen,
 *  - Bordsteine aus Granit, Rinnsteine, Schachtdeckel und Straßenabläufe,
 *  - Parkplätze mit Markierung und geparkten Autos, Hauszufahrten, Vorgartenhecken,
 *  - Bäume (vier Arten, instanziert je Kachel), Büsche, Blumenbeete,
 *  - Gebäudedetails: Schaufenster mit Markise und Ladenschild, Hauseingänge, Balkone, Rolltore.
 * Statisches wird je Material und Kachel zusammengefasst; Kollider für Spieler (und Passanten über
 * `pedestrianObstacles`).
 */
export interface StreetscapeHandle {
  setDaylight(day: number): void;
  readonly stats: { meshes: number; triangles: number; colliders: number; trees: number; cars: number; furniture: number };
}

type K =
  | 'iron'
  | 'wood'
  | 'paint'
  | 'glass'
  | 'poster'
  | 'signs'
  | 'concrete'
  | 'foliage'
  | 'decal'
  | 'curb'
  | 'gutter'
  | 'lot'
  | 'mark'
  | 'paving'
  | 'shopGlass'
  | 'doorGlass'
  | 'shopSign'
  | 'awning'
  | 'frame'
  | 'gate'
  | 'slab';

const BOX = new BoxGeometry(1, 1, 1);
const CYL = new CylinderGeometry(1, 1, 1, 14);
const CYL6 = new CylinderGeometry(1, 1, 1, 6);
const HOOP = new TorusGeometry(0.38, 0.022, 6, 14, Math.PI);
const WHEEL = new TorusGeometry(0.3, 0.025, 6, 18);
const HALF = ROAD_WIDTH / 2;
const CURB = 0.1;

// ------------------------------------------------------------------ Texturen
const SIGN_CELLS: (SignKind | 'backCircle' | 'backTriangle' | 'backSquare')[] = ['speed30', 'speed50', 'zebra', 'giveway', 'noparking', 'bus', 'backCircle', 'backTriangle', 'backSquare'];
const signShape = (k: SignKind): 'backCircle' | 'backTriangle' | 'backSquare' => (k === 'giveway' ? 'backTriangle' : k === 'zebra' || k === 'bus' ? 'backSquare' : 'backCircle');
const signUv = (k: (typeof SIGN_CELLS)[number]): [number, number, number, number] => {
  const i = SIGN_CELLS.indexOf(k);
  return [i / SIGN_CELLS.length, 0, (i + 1) / SIGN_CELLS.length, 1];
};
function signAtlas() {
  return canvasTexture(128 * SIGN_CELLS.length, 128, (c) => {
    c.clearRect(0, 0, 128 * SIGN_CELLS.length, 128);
    SIGN_CELLS.forEach((k, i) => {
      const x = i * 128 + 64;
      const y = 64;
      c.save();
      const circle = (fill: string, stroke: string | null, r = 58) => {
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fillStyle = fill;
        c.fill();
        if (stroke) {
          c.lineWidth = 13;
          c.strokeStyle = stroke;
          c.beginPath();
          c.arc(x, y, r - 7, 0, Math.PI * 2);
          c.stroke();
        }
      };
      const square = (fill: string) => {
        c.fillStyle = fill;
        c.fillRect(x - 58, y - 58, 116, 116);
      };
      const tri = (fill: string, stroke: string | null) => {
        c.beginPath();
        c.moveTo(x, y + 56);
        c.lineTo(x - 60, y - 48);
        c.lineTo(x + 60, y - 48);
        c.closePath();
        c.fillStyle = fill;
        c.fill();
        if (stroke) {
          c.lineWidth = 12;
          c.strokeStyle = stroke;
          c.stroke();
        }
      };
      switch (k) {
        case 'speed30':
        case 'speed50':
          circle('#f4f4f2', '#c8202a');
          c.fillStyle = '#111';
          c.font = 'bold 58px Arial, sans-serif';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(k === 'speed30' ? '30' : '50', x, y + 3);
          break;
        case 'noparking':
          circle('#1f57a8', '#c8202a');
          c.strokeStyle = '#c8202a';
          c.lineWidth = 12;
          c.beginPath();
          c.moveTo(x - 36, y - 36);
          c.lineTo(x + 36, y + 36);
          c.stroke();
          break;
        case 'zebra':
          square('#1f57a8');
          c.beginPath();
          c.moveTo(x, y - 46);
          c.lineTo(x - 46, y + 40);
          c.lineTo(x + 46, y + 40);
          c.closePath();
          c.fillStyle = '#f4f4f2';
          c.fill();
          c.fillStyle = '#111';
          c.beginPath();
          c.arc(x + 2, y - 14, 7, 0, Math.PI * 2);
          c.fill();
          c.fillRect(x - 3, y - 6, 8, 22);
          c.fillRect(x - 16, y + 24, 34, 5);
          c.fillRect(x - 10, y + 32, 34, 5);
          break;
        case 'giveway':
          tri('#f4f4f2', '#c8202a');
          break;
        case 'bus':
          circle('#f2c20f', '#2a8a3a');
          c.fillStyle = '#2a8a3a';
          c.font = 'bold 74px Arial, sans-serif';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText('H', x, y + 4);
          break;
        case 'backCircle':
          circle('#8f959b', null);
          break;
        case 'backTriangle':
          tri('#8f959b', null);
          break;
        case 'backSquare':
          square('#8f959b');
          break;
      }
      c.restore();
    });
  }, false);
}

function posterAtlas() {
  const posters: [string, string, string][] = [
    ['#d0482c', 'KONZERT', 'Sa · Stadthalle'],
    ['#2f5fa8', 'STADTFEST', '12.–14. Juni'],
    ['#3f7a4a', 'BIO-MARKT', 'jeden Donnerstag'],
    ['#6c4a8c', 'THEATER', 'Neue Spielzeit'],
    ['#e0a020', 'SOMMER-SALE', 'bis −50 %'],
    ['#1f2a36', 'KINO', 'Premiere Freitag'],
  ];
  return canvasTexture(1024, 256, (c, w, h) => {
    c.fillStyle = '#e9e4d6';
    c.fillRect(0, 0, w, h);
    const pw = w / posters.length;
    posters.forEach(([col, a, b], i) => {
      const x = i * pw;
      c.fillStyle = col;
      c.fillRect(x + 4, 8, pw - 8, h - 16);
      c.fillStyle = 'rgba(255,255,255,0.18)';
      c.beginPath();
      c.arc(x + pw * 0.7, h * 0.35, pw * 0.32, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#fff';
      c.font = 'bold 26px Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText(a, x + pw / 2, h * 0.62, pw - 16);
      c.font = '17px Arial, sans-serif';
      c.fillText(b, x + pw / 2, h * 0.76, pw - 16);
    });
  });
}

function decalAtlas() {
  return canvasTexture(256, 128, (c) => {
    c.clearRect(0, 0, 256, 128);
    // Schachtdeckel (rund, Gusseisen mit Muster)
    c.fillStyle = '#3b3d40';
    c.beginPath();
    c.arc(64, 64, 60, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#2a2b2d';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(64, 64, 54, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = '#4a4c50';
    c.lineWidth = 3;
    for (let r = 12; r < 50; r += 9) {
      c.beginPath();
      c.arc(64, 64, r, 0, Math.PI * 2);
      c.stroke();
    }
    for (let a = 0; a < 8; a++) {
      c.beginPath();
      c.moveTo(64, 64);
      c.lineTo(64 + Math.cos((a * Math.PI) / 4) * 50, 64 + Math.sin((a * Math.PI) / 4) * 50);
      c.stroke();
    }
    // Straßenablauf (Rost)
    c.fillStyle = '#2f3134';
    c.fillRect(140, 30, 104, 68);
    c.fillStyle = '#121314';
    for (let i = 0; i < 9; i++) c.fillRect(148 + i * 11, 38, 6, 52);
  }, false);
}

function shopSignAtlas() {
  const n = SHOPFRONTS.length || 1;
  return canvasTexture(512, 64 * n, (c, w) => {
    SHOPFRONTS.forEach((s, i) => {
      const y = i * 64;
      c.fillStyle = '#1d2026';
      c.fillRect(0, y, w, 64);
      c.fillStyle = s.awning;
      c.fillRect(0, y + 58, w, 6);
      c.fillStyle = '#fbf6ea';
      c.font = 'bold 38px Georgia, "Times New Roman", serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(s.name, w / 2, y + 30, w - 30);
    });
  }, false);
}

/** Ladeninneres: je Zeile ein Ladentyp (Regale mit Waren, Theke, Kleiderständer, Tische), 2,4 m breit, kachelbar */
const SHOP_INTERIORS = 6;
function shopInteriorTexture() {
  return canvasTexture(512, 128 * SHOP_INTERIORS, (c, w) => {
    const rnd = seeded(515);
    for (let row = 0; row < SHOP_INTERIORS; row++) {
      const y0 = row * 128;
      const wall = ['#e9e1d2', '#dfe6ea', '#efe6dc', '#e4e0ea', '#f1ece2', '#dfe4dc'][row];
      // Rückwand mit Lichtverlauf von oben
      const g = c.createLinearGradient(0, y0, 0, y0 + 128);
      g.addColorStop(0, '#fff6e6');
      g.addColorStop(0.25, wall);
      g.addColorStop(1, '#8c8478');
      c.fillStyle = g;
      c.fillRect(0, y0, w, 128);
      // Deckenleuchten
      for (let x = 30; x < w; x += 96) {
        c.fillStyle = 'rgba(255,248,225,0.95)';
        c.fillRect(x, y0 + 4, 40, 4);
      }
      if (row % 3 === 2) {
        // Café/Bistro: Tische mit Stühlen, Tresen
        c.fillStyle = '#6b4a32';
        c.fillRect(0, y0 + 70, 150, 34);
        for (let x = 200; x < w; x += 110) {
          c.fillStyle = '#3a2d24';
          c.fillRect(x, y0 + 88, 44, 5);
          c.fillRect(x + 20, y0 + 93, 4, 30);
          c.fillStyle = '#5a4436';
          c.fillRect(x - 14, y0 + 96, 12, 26);
          c.fillRect(x + 46, y0 + 96, 12, 26);
        }
      } else if (row % 3 === 1) {
        // Mode: Kleiderstange mit Kleidung, Puppe
        c.fillStyle = '#9a9ea3';
        c.fillRect(10, y0 + 38, w - 20, 3);
        for (let x = 16; x < w - 10; x += 12) {
          c.fillStyle = ['#b23a32', '#24324f', '#e8c440', '#3f7a4a', '#eceff2', '#6c4a8c'][Math.floor(rnd() * 6)];
          c.fillRect(x, y0 + 41, 10, 34 + rnd() * 18);
        }
        c.fillStyle = '#d8d2c8';
        c.beginPath();
        c.arc(w * 0.7, y0 + 50, 7, 0, Math.PI * 2);
        c.fill();
        c.fillRect(w * 0.7 - 9, y0 + 58, 18, 40);
      } else {
        // Regale mit Waren
        for (let s = 0; s < 4; s++) {
          const y = y0 + 30 + s * 22;
          c.fillStyle = '#7d756a';
          c.fillRect(0, y + 16, w, 3);
          for (let x = 4; x < w - 6; x += 7 + rnd() * 5) {
            c.fillStyle = `hsl(${Math.floor(rnd() * 360)},${40 + rnd() * 40}%,${40 + rnd() * 30}%)`;
            const h = 8 + rnd() * 8;
            c.fillRect(x, y + 16 - h, 5 + rnd() * 3, h);
          }
        }
        c.fillStyle = '#5b5148';
        c.fillRect(w * 0.55, y0 + 96, 120, 32);
      }
      // Boden
      c.fillStyle = 'rgba(70,64,58,0.9)';
      c.fillRect(0, y0 + 120, w, 8);
    }
  });
}

const woodTex = () =>
  surfaceTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#9a6a3e';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(31);
    for (let i = 0; i < 70; i++) {
      c.strokeStyle = `rgba(${rnd() > 0.5 ? '60,35,20' : '180,130,80'},${0.15 + rnd() * 0.2})`;
      c.lineWidth = 1 + rnd() * 2;
      const y = rnd() * h;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(w * 0.3, y + rnd() * 6 - 3, w * 0.6, y + rnd() * 6 - 3, w, y);
      c.stroke();
    }
  });
const curbTex = () =>
  surfaceTexture(256, 64, (c, w, h) => {
    const rnd = seeded(61);
    for (let i = 0; i < 4; i++) {
      const v = 178 + Math.round(rnd() * 22);
      c.fillStyle = `rgb(${v},${v},${v + 2})`;
      c.fillRect((i * w) / 4, 0, w / 4, h);
    }
    for (let k = 0; k < 1600; k++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.22)';
      c.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
    c.fillStyle = 'rgba(40,40,42,0.7)';
    for (let i = 0; i <= 4; i++) c.fillRect((i * w) / 4 - 1, 0, 2, h);
  });
const cobbleTex = () =>
  surfaceTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#4d4e50';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(71);
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 4; i++) {
        const v = 92 + Math.round(rnd() * 30);
        c.fillStyle = `rgb(${v},${v},${v + 3})`;
        c.fillRect(i * 32 + 2 + (j % 2) * 16, j * 32 + 2, 28, 28);
      }
  });
const pavingTex = () =>
  surfaceTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#9d988f';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(81);
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 4; i++) {
        const v = 150 + Math.round(rnd() * 25);
        c.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
        c.fillRect(i * 32 + 1 + (j % 2) * 16, j * 16 + 1, 30, 14);
      }
  });
const gateTex = () =>
  surfaceTexture(64, 64, (c, w, h) => {
    c.fillStyle = '#c9ccd0';
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) {
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillRect(0, y + 6, w, 2);
      c.fillStyle = 'rgba(255,255,255,0.3)';
      c.fillRect(0, y, w, 1);
    }
  });

// ------------------------------------------------------------------ Aufbau
export function buildStreetscape(ctx: WorldContext): StreetscapeHandle {
  const root = new Object3D();
  root.name = 'streetscape';
  root.userData.noBatch = true;
  ctx.scene.add(root);
  // 400-m-Kacheln und zusammengefasste Materialien: wenige Draw Calls (lackiertes Metall, Rahmen, Türglas → „iron“
  // mit Vertexfarben; Platten → Beton; Markierungen → Parkplatzbelag)
  const ALIAS: Partial<Record<K, K>> = { paint: 'iron', frame: 'iron', doorGlass: 'iron', slab: 'concrete', mark: 'lot' };
  const b = new GeoBatch<K>(400, (k) => ALIAS[k] ?? k);
  const colliders: Rect[] = [];

  const toWorld = (it: { x: number; z: number; rotY: number }, lx: number, lz: number): [number, number] => {
    const c = Math.cos(it.rotY);
    const s = Math.sin(it.rotY);
    return [it.x + lx * c + lz * s, it.z - lx * s + lz * c];
  };
  const put = (k: K, g: BufferGeometry, it: { x: number; z: number; rotY: number }, lx: number, ly: number, lz: number, o: { rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number; color?: Rgb } = {}) => {
    const [wx, wz] = toWorld(it, lx, lz);
    b.geo(k, g, wx, ly, wz, { ...o, ry: it.rotY + (o.ry ?? 0) });
  };
  const rodL = (k: K, it: { x: number; z: number; rotY: number }, a: Rgb, c: Rgb, r: number, color?: Rgb) => {
    const [ax, az] = toWorld(it, a[0], a[2]);
    const [cx, cz] = toWorld(it, c[0], c[2]);
    b.rod(k, [ax, a[1], az], [cx, c[1], cz], r, 8, color);
  };
  const bike = (it: { x: number; z: number; rotY: number }, lx: number, lz: number, along: boolean, color: Rgb) => {
    // Fahrrad entlang lokal X (along) bzw. lokal Z
    const f = (d: number, y: number): Rgb => (along ? [lx + d, y, lz] : [lx, y, lz + d]);
    for (const d of [-0.5, 0.5]) {
      const p = f(d, 0.33);
      put('iron', WHEEL, it, p[0], p[1], p[2], { ry: along ? 0 : Math.PI / 2, color: rgb(0x151618) });
    }
    rodL('paint', it, f(-0.5, 0.33), f(0, 0.33), 0.018, color);
    rodL('paint', it, f(0, 0.33), f(-0.18, 0.66), 0.018, color);
    rodL('paint', it, f(-0.18, 0.66), f(0.3, 0.64), 0.018, color);
    rodL('paint', it, f(0, 0.33), f(0.3, 0.64), 0.018, color);
    rodL('paint', it, f(0.5, 0.33), f(0.38, 0.85), 0.015, color);
    rodL('iron', it, f(-0.5, 0.33), f(-0.18, 0.66), 0.012, rgb(0x2a2c30));
    rodL('iron', it, f(-0.2, 0.68), f(-0.22, 0.84), 0.012, rgb(0x2a2c30));
    const s = f(-0.22, 0.86);
    put('iron', BOX, it, s[0], s[1], s[2], { sx: along ? 0.22 : 0.1, sy: 0.04, sz: along ? 0.1 : 0.22, color: rgb(0x1a1b1d) });
    const hb = f(0.38, 0.86);
    put('iron', BOX, it, hb[0], hb[1], hb[2], { sx: along ? 0.04 : 0.5, sy: 0.03, sz: along ? 0.5 : 0.04, color: rgb(0x1a1b1d) });
  };

  // ---------------------------------------------------------------- Mobiliar
  const BIKE_COLORS = [0x2b5d8f, 0x8f2b2b, 0x2f6b3f, 0x1d1f22, 0xc9c9c4, 0xd0882a].map(rgb);
  const IRON = rgb(0x2f3a33);
  const GREY = rgb(0x5c6268);
  for (const it of STREET_FURNITURE) {
    const rnd = seeded(Math.round(it.x * 97 + it.z * 31));
    switch (it.kind) {
      case 'bench': {
        // Rückenlehne zur Fahrbahn (lokal −Z), Sitz zum Gehweg
        for (const lx of [-0.7, 0.7]) {
          put('iron', BOX, it, lx, 0.22, 0.02, { sx: 0.07, sy: 0.44, sz: 0.46, color: IRON });
          put('iron', BOX, it, lx, 0.62, -0.2, { sx: 0.06, sy: 0.42, sz: 0.06, rx: -0.15, color: IRON });
        }
        for (let i = 0; i < 4; i++) put('wood', BOX, it, 0, 0.45, 0.2 - i * 0.12, { sx: 1.75, sy: 0.04, sz: 0.09 });
        for (let i = 0; i < 2; i++) put('wood', BOX, it, 0, 0.62 + i * 0.16, -0.24 - i * 0.025, { sx: 1.75, sy: 0.1, sz: 0.035, rx: -0.15 });
        break;
      }
      case 'bin': {
        const col = rnd() < 0.5 ? rgb(0xd06a1e) : rgb(0x3f6b4a);
        put('iron', CYL, it, 0, 0.5, 0, { sx: 0.04, sy: 1.0, sz: 0.04, color: GREY });
        put('paint', CYL, it, 0, 0.62, 0.05, { sx: 0.2, sy: 0.55, sz: 0.2, color: col });
        put('iron', CYL, it, 0, 0.9, 0.05, { sx: 0.21, sy: 0.03, sz: 0.21, color: GREY });
        put('iron', CYL, it, 0, 0.62, 0.05, { sx: 0.205, sy: 0.04, sz: 0.205, color: rgb(0x2a2c30) });
        break;
      }
      case 'bikeRack': {
        for (const lx of [-0.9, 0, 0.9]) put('iron', HOOP, it, lx, 0, 0, { sx: 1, sy: 1.8, sz: 1, color: GREY });
        const n = 1 + Math.floor(rnd() * 3);
        for (let i = 0; i < n; i++) bike(it, -0.9 + i * 0.9 + 0.12, 0.05, false, BIKE_COLORS[Math.floor(rnd() * BIKE_COLORS.length)]);
        break;
      }
      case 'mailbox': {
        put('iron', BOX, it, 0, 0.42, 0, { sx: 0.07, sy: 0.84, sz: 0.07, color: GREY });
        put('paint', BOX, it, 0, 1.08, 0, { sx: 0.4, sy: 0.5, sz: 0.32, color: rgb(0xf2c20f) });
        put('paint', CYL, it, 0, 1.33, 0, { sx: 0.2, sy: 0.32, sz: 0.16, rz: Math.PI / 2, color: rgb(0xf2c20f) });
        put('iron', BOX, it, 0, 1.18, 0.162, { sx: 0.24, sy: 0.03, sz: 0.01, color: rgb(0x1d1f22) });
        break;
      }
      case 'adColumn': {
        put('poster', CYL, it, 0, 1.45, 0, { sx: 0.52, sy: 2.5, sz: 0.52, ry: rnd() * 6 });
        put('iron', CYL, it, 0, 0.1, 0, { sx: 0.56, sy: 0.2, sz: 0.56, color: rgb(0x2f4a3a) });
        put('iron', CYL, it, 0, 2.78, 0, { sx: 0.6, sy: 0.16, sz: 0.6, color: rgb(0x2f4a3a) });
        put('iron', SPHERE, it, 0, 2.9, 0, { sx: 0.45, sy: 0.25, sz: 0.45, color: rgb(0x2f4a3a) });
        break;
      }
      case 'busStop': {
        // Wartehäuschen: Rückwand zur Fahrbahn? Nein – Rückwand zum Gehweg, offen zur Straße
        const steel = rgb(0x6b7177);
        for (const lx of [-1.6, 1.6]) for (const lz of [-0.5, 0.5]) put('iron', BOX, it, lx, 1.2, lz, { sx: 0.07, sy: 2.4, sz: 0.07, color: steel });
        put('iron', BOX, it, 0, 2.45, 0, { sx: 3.4, sy: 0.1, sz: 1.3, color: steel });
        put('glass', BOX, it, 0, 1.25, 0.5, { sx: 3.2, sy: 1.9, sz: 0.02 });
        for (const lx of [-1.6, 1.6]) put('glass', BOX, it, lx, 1.25, 0, { sx: 0.02, sy: 1.9, sz: 0.95 });
        put('poster', BOX, it, 1.0, 1.2, 0.47, { sx: 1.1, sy: 1.6, sz: 0.02 });
        put('wood', BOX, it, -0.4, 0.46, 0.3, { sx: 1.8, sy: 0.05, sz: 0.36 });
        for (const lx of [-1.1, 0.3]) put('iron', BOX, it, lx, 0.22, 0.3, { sx: 0.05, sy: 0.44, sz: 0.3, color: steel });
        break;
      }
      case 'planter': {
        put('concrete', BOX, it, 0, 0.25, 0, { sx: 0.95, sy: 0.5, sz: 0.95 });
        put('foliage', bushGeometry(Math.floor(rnd() * 5), rnd() < 0.5 ? [0xe86aa6, 0xf1c232, 0xe9e4f2][Math.floor(rnd() * 3)] : null), it, 0, 0.45, 0, { sx: 0.6, sy: 0.75, sz: 0.6 });
        break;
      }
      case 'hydrant': {
        const red = rgb(0xc0262c);
        put('paint', CYL, it, 0, 0.35, 0, { sx: 0.1, sy: 0.7, sz: 0.1, color: red });
        put('paint', SPHERE, it, 0, 0.72, 0, { sx: 0.11, sy: 0.09, sz: 0.11, color: red });
        for (const lx of [-0.12, 0.12]) put('paint', CYL, it, lx, 0.45, 0, { sx: 0.045, sy: 0.08, sz: 0.045, rz: Math.PI / 2, color: rgb(0xe8e8e2) });
        break;
      }
      case 'trafficSign': {
        const sk = it.sign ?? 'speed50';
        put('iron', CYL6, it, 0, 1.25, 0, { sx: 0.035, sy: 2.5, sz: 0.035, color: GREY });
        const [wx, wz] = toWorld(it, 0, 0.04);
        b.plate('signs', wx, 2.25, wz, 0.62, 0.62, it.rotY, signUv(sk));
        const [bx, bz] = toWorld(it, 0, 0.03);
        b.plate('signs', bx, 2.25, bz, 0.62, 0.62, it.rotY + Math.PI, signUv(signShape(sk)));
        break;
      }
    }
  }

  // ---------------------------------------------------------------- Bordsteine (Granit) und Rinnsteine
  const zs = STREETS_Z.map((s) => s.z);
  const xs = STREETS_X.map((s) => s.x);
  const drive = COMPANY_GROUNDS.driveway;
  const gewerbe = STREETS_Z.find((s) => s.name === 'Gewerbestraße')!.z;
  for (const z of zs)
    for (let i = 0; i + 1 < xs.length; i++) {
      const x0 = xs[i] + HALF;
      const x1 = xs[i + 1] - HALF;
      for (const side of [-1, 1]) {
        const c0 = z + side * HALF;
        const lowered = z === gewerbe && side > 0 ? [drive.minX, drive.maxX] : null;
        const runs: [number, number, number][] = lowered ? [[x0, lowered[0], CURB + 0.006], [lowered[0], lowered[1], 0.035], [lowered[1], x1, CURB + 0.006]] : [[x0, x1, CURB + 0.006]];
        for (const [a, c, h] of runs) b.box('curb', a, -0.04, Math.min(c0, c0 + side * 0.16), c, h, Math.max(c0, c0 + side * 0.16), { tile: 1 });
        b.flat('gutter', x0, Math.min(c0, c0 - side * 0.32), x1, Math.max(c0, c0 - side * 0.32), 0.003, { tile: 0.5 });
      }
    }
  for (const x of xs)
    for (let j = 0; j + 1 < zs.length; j++) {
      const z0 = zs[j] + HALF;
      const z1 = zs[j + 1] - HALF;
      for (const side of [-1, 1]) {
        const c0 = x + side * HALF;
        b.box('curb', Math.min(c0, c0 + side * 0.16), -0.04, z0, Math.max(c0, c0 + side * 0.16), CURB + 0.006, z1, { tile: 1 });
        b.flat('gutter', Math.min(c0, c0 - side * 0.32), z0, Math.max(c0, c0 - side * 0.32), z1, 0.003, { tile: 0.5 });
      }
    }

  // ---------------------------------------------------------------- Schachtdeckel, Abläufe
  for (const d of ROAD_DETAILS) {
    const uv: [number, number, number, number] = d.kind === 'manhole' ? [0, 0, 0.5, 1] : [0.5, 0.15, 1, 0.85];
    const w = d.kind === 'manhole' ? 0.75 : 0.62;
    const h = d.kind === 'manhole' ? 0.75 : 0.36;
    const ca = Math.cos(d.rotY);
    const sa = Math.sin(d.rotY);
    const p = (lx: number, lz: number): Rgb => [d.x + lx * ca + lz * sa, 0.006, d.z - lx * sa + lz * ca];
    b.quad('decal', [p(-w / 2, h / 2), p(w / 2, h / 2), p(w / 2, -h / 2), p(-w / 2, -h / 2)], [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]], [0, 1, 0]);
  }

  // ---------------------------------------------------------------- Parkplätze und Zufahrten
  for (const lot of PARKING_LOTS) {
    b.flat('lot', lot.rect.minX, lot.rect.minZ, lot.rect.maxX, lot.rect.maxZ, 0.012, { tile: 4, color: rgb(0x3f4247) });
    for (const l of lot.lines) b.flat('mark', l.minX, l.minZ, l.maxX, l.maxZ, 0.018, { color: rgb(0xeeeeea) });
  }
  for (const d of DRIVEWAYS) b.flat('paving', d.minX, d.minZ, d.maxX, d.maxZ, 0.012, { tile: 1 });

  // ---------------------------------------------------------------- Hecken, Büsche, Blumenbeete
  // Hecken direkt in die Sammel-Meshes schreiben (keine Zwischengeometrie je Hecke)
  const sink = (g: BufferGeometry, m: Matrix4, c: Rgb) => b.geoMatrix('foliage', g, m, c);
  FRONT_HEDGES.forEach((h, i) => hedgeInto(sink, h.rect.minX, h.rect.maxX, h.rect.minZ, h.rect.maxZ, h.height, i + 11));
  const bushAt = (x: number, z: number, s: number, seed: number, flower: number | null) => {
    b.geo('foliage', bushGeometry(seed % 5, flower), x, 0, z, { sx: s, sy: s * (0.9 + (seed % 3) * 0.1), sz: s, ry: seed });
    colliders.push({ minX: x - 0.45 * s, maxX: x + 0.45 * s, minZ: z - 0.45 * s, maxZ: z + 0.45 * s });
  };
  const FLOWERS = [0xe86aa6, 0xf1c232, 0xe9e4f2, 0xc04a7a, null, null, null];
  // Vorgärten: Büsche an den Hausecken
  for (const bd of CITY_BUILDINGS) {
    if (bd.type !== 'haus' && bd.type !== 'mehrfamilienhaus') continue;
    const rnd = seeded(Math.round(bd.rect.minX * 3 + bd.rect.minZ * 5));
    const { out, face, w0, w1 } = frontOf(bd);
    for (const end of [w0 + 0.8, w1 - 0.8]) {
      if (rnd() < 0.35) continue;
      const x = out.x === 0 ? end : face + out.x * 0.9;
      const z = out.x === 0 ? face + out.z * 0.9 : end;
      if (DRIVEWAYS.some((d) => inR(d, x, z, 0.8))) continue;
      bushAt(x, z, 0.8 + rnd() * 0.5, Math.floor(rnd() * 100), FLOWERS[Math.floor(rnd() * FLOWERS.length)]);
    }
  }
  // Parks: Blumenbeete am Wegkreuz, Büsche entlang der Wege
  for (const bl of BLOCKS) {
    if (bl.district !== 'park') continue;
    const r = bl.rect;
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    const rnd = seeded(Math.round(cx + cz));
    for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = cx + dx * 4.6;
      const z = cz + dz * 4.6;
      b.geo('foliage', flowerBedGeometry(3.2, 3.2, Math.floor(rnd() * 50)), x, 0, z);
      colliders.push({ minX: x - 1.6, maxX: x + 1.6, minZ: z - 1.6, maxZ: z + 1.6 });
    }
    for (const p of PARK_PATHS) {
      if (!(p.minX >= r.minX - 1 && p.maxX <= r.maxX + 1 && p.minZ >= r.minZ - 1 && p.maxZ <= r.maxZ + 1)) continue;
      const horizontal = p.maxX - p.minX > p.maxZ - p.minZ;
      const len = horizontal ? p.maxX - p.minX : p.maxZ - p.minZ;
      for (let s = 8; s < len - 8; s += 9 + rnd() * 6) {
        if (Math.abs((horizontal ? p.minX : p.minZ) + s - (horizontal ? cx : cz)) < 8) continue;
        for (const side of [-1, 1]) {
          if (rnd() < 0.45) continue;
          const x = horizontal ? p.minX + s : cx + side * 2.6;
          const z = horizontal ? cz + side * 2.6 : p.minZ + s;
          bushAt(x, z, 0.9 + rnd() * 0.5, Math.floor(rnd() * 100), FLOWERS[Math.floor(rnd() * FLOWERS.length)]);
        }
      }
      // Parkbänke am Weg
      for (let s = 14; s < len - 10; s += 22) {
        const side = s % 44 < 22 ? 1 : -1;
        const x = horizontal ? p.minX + s : cx + side * 2.1;
        const z = horizontal ? cz + side * 2.1 : p.minZ + s;
        if (Math.hypot(x - cx, z - cz) < 9) continue;
        const it = { x, z, rotY: horizontal ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2 };
        for (const lx of [-0.7, 0.7]) put('iron', BOX, it, lx, 0.22, 0.02, { sx: 0.07, sy: 0.44, sz: 0.46, color: IRON });
        for (let i = 0; i < 4; i++) put('wood', BOX, it, 0, 0.45, 0.2 - i * 0.12, { sx: 1.75, sy: 0.04, sz: 0.09 });
        for (let i = 0; i < 2; i++) put('wood', BOX, it, 0, 0.62 + i * 0.16, -0.24, { sx: 1.75, sy: 0.1, sz: 0.035, rx: -0.15 });
        colliders.push(horizontal ? { minX: x - 0.9, maxX: x + 0.9, minZ: z - 0.35, maxZ: z + 0.35 } : { minX: x - 0.35, maxX: x + 0.35, minZ: z - 0.9, maxZ: z + 0.9 });
      }
    }
  }
  // Kundengrundstücke: Blumenkübel neben dem Eingang
  for (const p of CUSTOMER_PLOTS) {
    const out = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[p.building.front] as [number, number];
    for (const k of [-2.3, 2.3]) {
      const x = p.entrance.x + (out[0] === 0 ? k : out[0] * 0.7);
      const z = p.entrance.z + (out[0] === 0 ? out[1] * 0.7 : k);
      b.box('concrete', x - 0.4, 0, z - 0.4, x + 0.4, 0.5, z + 0.4, { tile: 1 });
      b.geo('foliage', bushGeometry((k > 0 ? 1 : 3) + p.number, 0xe9e4f2), x, 0.42, z, { sx: 0.55, sy: 0.7, sz: 0.55 });
      colliders.push({ minX: x - 0.42, maxX: x + 0.42, minZ: z - 0.42, maxZ: z + 0.42 });
    }
  }

  // ---------------------------------------------------------------- Gebäudedetails
  const shopRow = new Map(SHOPFRONTS.map((s, i) => [s, i]));
  for (const s of SHOPFRONTS) {
    const i = shopRow.get(s)!;
    const out = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[s.front] as [number, number];
    const horizontal = out[0] === 0;
    const o = horizontal ? out[1] : out[0];
    const len = s.to - s.from;
    const mid = (s.from + s.to) / 2;
    const at = (along: number, d: number): [number, number] => (horizontal ? [along, s.fixed + o * d] : [s.fixed + o * d, along]);
    const boxAlong = (k: K, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, color?: Rgb) => {
      const [x0, z0] = at(a0, d0);
      const [x1, z1] = at(a1, d1);
      b.box(k, Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), { tile: 1, color, bottom: true });
    };
    const rotY = Math.atan2(out[0], out[1]);
    // Schaufensterband mit Rahmen und Tür
    const [gx, gz] = at(mid, 0.03);
    // Ladeninneres (Atlaszeile je Laden): Regale, Waren, Theke, Leuchten – hinter spiegelndem Glas
    const row = i % SHOP_INTERIORS;
    b.plate('shopGlass', gx, 1.55, gz, len - 0.2, 2.3, rotY, [0, row / SHOP_INTERIORS, len / 2.4, (row + 1) / SHOP_INTERIORS]);
    boxAlong('frame', s.from, s.to, 0, 0.35, 0, 0.06, rgb(0x2a2e33));
    boxAlong('frame', s.from, s.to, 2.68, 2.78, 0, 0.06, rgb(0x2a2e33));
    const posts = Math.max(2, Math.round(len / 2.6));
    for (let k = 0; k <= posts; k++) {
      const a = s.from + (k * len) / posts;
      boxAlong('frame', a - 0.05, a + 0.05, 0.35, 2.68, 0, 0.07, rgb(0x2a2e33));
    }
    // Tür (dunkler, mit Griff) im ersten Feld
    const d0 = s.from + 0.3;
    boxAlong('frame', d0, d0 + 1.1, 0.02, 2.3, 0.02, 0.05, rgb(0x1c1f23));
    boxAlong('iron', d0 + 0.85, d0 + 0.88, 0.9, 1.4, 0.05, 0.09, rgb(0xb8bec4));
    // Markise (schräg, gestreift über Vertexfarben) und Volant
    const col = rgb(s.awning);
    const light: Rgb = [Math.min(1, col[0] * 0.5 + 0.5), Math.min(1, col[1] * 0.5 + 0.5), Math.min(1, col[2] * 0.5 + 0.5)];
    const stripes = Math.max(4, Math.round(len / 0.5));
    for (let k = 0; k < stripes; k++) {
      const a0 = s.from + (k * len) / stripes;
      const a1 = s.from + ((k + 1) * len) / stripes;
      const c = k % 2 ? light : col;
      const [ax0, az0] = at(a0, 0.05);
      const [ax1, az1] = at(a1, 0.05);
      const [bx0, bz0] = at(a0, 0.95);
      const [bx1, bz1] = at(a1, 0.95);
      const v: Rgb[] = [[bx0, 2.62, bz0], [bx1, 2.62, bz1], [ax1, 3.05, az1], [ax0, 3.05, az0]];
      b.quad('awning', v, [[0, 0], [1, 0], [1, 1], [0, 1]], [out[0] * 0.7, 0.7, out[1] * 0.7], c);
      b.quad('awning', [v[1], v[0], v[3], v[2]], [[0, 0], [1, 0], [1, 1], [0, 1]], [-out[0] * 0.7, -0.7, -out[1] * 0.7], c);
    }
    boxAlong('awning', s.from, s.to, 2.45, 2.62, 0.93, 0.97, col);
    // Ladenschild über der Markise (Atlaszeile i)
    const [sx, sz] = at(mid, 0.035);
    const n = SHOPFRONTS.length;
    b.plate('shopSign', sx, 3.42, sz, Math.min(len - 0.4, 4.6), 0.55, rotY, [0, 1 - (i + 1) / n, 1, 1 - i / n]);
    // Kundenstopper und Kübel im Streifen vor dem Laden
    const rnd = seeded(i * 17 + 3);
    const [kx, kz] = at(d0 + 1.6, 0.55);
    const ait = { x: kx, z: kz, rotY };
    put('wood', BOX, ait, 0, 0.45, 0.13, { sx: 0.55, sy: 0.9, sz: 0.03, rx: 0.25, color: rgb(0x2a2a2a) });
    put('wood', BOX, ait, 0, 0.45, -0.13, { sx: 0.55, sy: 0.9, sz: 0.03, rx: -0.25, color: rgb(0x2a2a2a) });
    colliders.push({ minX: kx - 0.35, maxX: kx + 0.35, minZ: kz - 0.35, maxZ: kz + 0.35 });
    if (rnd() < 0.8) {
      const [px, pz] = at(s.to - 0.6, 0.5);
      b.box('concrete', px - 0.3, 0, pz - 0.3, px + 0.3, 0.45, pz + 0.3, { tile: 1 });
      b.geo('foliage', bushGeometry(i % 5, rnd() < 0.5 ? 0xe86aa6 : null), px, 0.38, pz, { sx: 0.45, sy: 0.6, sz: 0.45 });
      colliders.push({ minX: px - 0.32, maxX: px + 0.32, minZ: pz - 0.32, maxZ: pz + 0.32 });
    }
  }
  for (const bd of CITY_BUILDINGS) buildingEntrance(b, bd);
  for (const p of CUSTOMER_PLOTS) if (p.template === 'lager') gate(b, p.building, (p.building.rect.minX + p.building.rect.maxX) / 2 + 6, 4.5);

  // ---------------------------------------------------------------- Materialien
  const std = (o: ConstructorParameters<typeof MeshStandardMaterial>[0]) => new MeshStandardMaterial({ vertexColors: true, ...o });
  const interior = shopInteriorTexture();
  const shopGlass = std({ map: interior, color: 0xb8c0c8, roughness: 0.12, metalness: 0.25, emissive: new Color(0xffe2b8), emissiveMap: interior, emissiveIntensity: 0.08, envMapIntensity: 1.3 });
  const doorGlass = std({ color: 0x3a4652, roughness: 0.08, metalness: 0.55, envMapIntensity: 1.4 });
  const shopSignTex = shopSignAtlas();
  const shopSign = new MeshStandardMaterial({ map: shopSignTex, emissiveMap: shopSignTex, emissive: new Color(0xffffff), emissiveIntensity: 0.05, roughness: 0.5 });
  const decalTex = decalAtlas();
  const mats: Record<K, Material> = {
    iron: std({ roughness: 0.45, metalness: 0.35 }),
    wood: registerDetail(std({ map: woodTex(), roughness: 0.7 }), { normal: 0.6 }),
    paint: std({ roughness: 0.4, metalness: 0.25 }),
    glass: new MeshStandardMaterial({ color: 0xd8e6ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, side: DoubleSide }),
    poster: std({ map: posterAtlas(), roughness: 0.75 }),
    signs: new MeshStandardMaterial({ map: signAtlas(), alphaTest: 0.5, roughness: 0.45, side: DoubleSide }),
    concrete: registerDetail(std({ color: 0xb9b5ad, roughness: 0.9 }), { normal: 0.8 }),
    foliage: foliageMaterial(),
    decal: new MeshStandardMaterial({ map: decalTex, alphaTest: 0.4, roughness: 0.6, metalness: 0.4, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    curb: registerDetail(std({ map: curbTex(), roughness: 0.8 }), { normal: 0.8 }),
    gutter: registerDetail(std({ map: cobbleTex(), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { normal: 1 }),
    lot: std({ color: 0xffffff, roughness: 0.93, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    mark: std({ color: 0xeeeeea, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    paving: registerDetail(std({ map: pavingTex(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { normal: 0.8 }),
    shopGlass,
    doorGlass,
    shopSign,
    awning: std({ roughness: 0.85, side: DoubleSide }),
    frame: std({ roughness: 0.42, metalness: 0.5 }),
    gate: registerDetail(std({ map: gateTex(), roughness: 0.5, metalness: 0.5 }), { normal: 0.6 }),
    slab: std({ color: 0xd9d6cf, roughness: 0.85 }),
  };
  const noShadow = new Set<K>(['decal', 'gutter', 'curb', 'lot', 'mark', 'paving', 'glass', 'shopGlass', 'shopSign', 'signs', 'poster']);
  const built = b.build(mats, root, (k) => !noShadow.has(k), 'street');

  // ---------------------------------------------------------------- Bäume (instanziert je Art und Kachel)
  const trees = treeInstances(root);

  // ---------------------------------------------------------------- Geparkte Autos (instanziert)
  const cars = parkedCars(root);

  // ---------------------------------------------------------------- Kollision
  for (const c of furnitureColliders()) ctx.collision.addStatic(c.rect.minX, c.rect.maxX, c.rect.minZ, c.rect.maxZ, c.tag);
  for (const c of colliders) ctx.collision.addStatic(c.minX, c.maxX, c.minZ, c.maxZ, 'deko');

  root.updateMatrixWorld(true);
  return {
    setDaylight: (day) => {
      const night = Math.max(0, 1 - day / 0.65);
      shopGlass.emissiveIntensity = 0.08 + night * 0.9;
      shopSign.emissiveIntensity = 0.05 + night * 1.2;
    },
    stats: { meshes: built.meshes + trees.meshes + cars.meshes, triangles: built.triangles, colliders: furnitureColliders().length + colliders.length, trees: trees.count, cars: PARKED_CARS.length, furniture: STREET_FURNITURE.length },
  };
}

// ------------------------------------------------------------------ Hilfen
const SPHERE = new SphereGeometry(1, 12, 8);
const inR = (r: Rect, x: number, z: number, pad = 0) => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad;

function frontOf(bd: CityBuilding): { out: { x: number; z: number }; face: number; w0: number; w1: number } {
  const r = bd.rect;
  switch (bd.front) {
    case 'n':
      return { out: { x: 0, z: 1 }, face: r.maxZ, w0: r.minX, w1: r.maxX };
    case 's':
      return { out: { x: 0, z: -1 }, face: r.minZ, w0: r.minX, w1: r.maxX };
    case 'e':
      return { out: { x: 1, z: 0 }, face: r.maxX, w0: r.minZ, w1: r.maxZ };
    default:
      return { out: { x: -1, z: 0 }, face: r.minX, w0: r.minZ, w1: r.maxZ };
  }
}

/** Hauseingang (Tür, Vordach, Stufe) bzw. Balkone, Bürotür, Rolltor – je Gebäudetyp */
function buildingEntrance(b: GeoBatch<K>, bd: CityBuilding): void {
  const { out, face, w0, w1 } = frontOf(bd);
  const horizontal = out.x === 0;
  const o = horizontal ? out.z : out.x;
  const mid = (w0 + w1) / 2;
  const at = (along: number, d: number): [number, number] => (horizontal ? [along, face + o * d] : [face + o * d, along]);
  const boxAlong = (k: K, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, color?: Rgb) => {
    const [x0, z0] = at(a0, d0);
    const [x1, z1] = at(a1, d1);
    b.box(k, Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), { tile: 1, color, bottom: true });
  };
  const rnd = seeded(Math.round(bd.rect.minX * 7 + bd.rect.minZ * 11));
  switch (bd.type) {
    case 'haus': {
      const a = mid + (rnd() - 0.5) * 2;
      const doorCol = [rgb(0x5a3a26), rgb(0x2b3a4a), rgb(0x3a4a33), rgb(0xe8e4da)][Math.floor(rnd() * 4)];
      boxAlong('frame', a - 0.55, a + 0.55, 0.15, 2.3, 0, 0.04, rgb(0xeeeeea));
      boxAlong('paint', a - 0.48, a + 0.48, 0.15, 2.22, 0.02, 0.06, doorCol);
      boxAlong('iron', a + 0.3, a + 0.34, 1.0, 1.1, 0.06, 0.1, rgb(0xc9b26a));
      boxAlong('concrete', a - 0.8, a + 0.8, 0, 0.15, 0, 0.6);
      boxAlong('slab', a - 0.9, a + 0.9, 2.42, 2.52, 0, 1.0);
      break;
    }
    case 'mehrfamilienhaus': {
      boxAlong('frame', mid - 0.9, mid + 0.9, 0.15, 2.5, 0, 0.05, rgb(0x33383e));
      boxAlong('doorGlass', mid - 0.8, mid + 0.8, 0.15, 2.4, 0.02, 0.06, rgb(0x2e3a46));
      boxAlong('concrete', mid - 1.2, mid + 1.2, 0, 0.15, 0, 0.8);
      boxAlong('slab', mid - 1.4, mid + 1.4, 2.6, 2.75, 0, 1.3);
      boxAlong('iron', mid + 1.0, mid + 1.25, 1.1, 1.5, 0.04, 0.07, rgb(0xb8bec4));
      // Balkone: jede zweite Achse ab dem 1. OG
      const bays = Math.max(1, Math.round((w1 - w0) / 3));
      const bw = (w1 - w0) / bays;
      for (let f = 1; f < bd.floors; f++) {
        for (let k = 0; k < bays; k++) {
          if (k % 2 === 0) continue;
          const a0 = w0 + k * bw + 0.3;
          const a1 = w0 + (k + 1) * bw - 0.3;
          const y = f * 3;
          boxAlong('slab', a0, a1, y - 0.05, y + 0.1, 0, 1.25);
          boxAlong('glass', a0 + 0.05, a1 - 0.05, y + 0.1, y + 1.05, 1.18, 1.22);
          boxAlong('iron', a0, a1, y + 1.02, y + 1.07, 1.15, 1.25, rgb(0x41464c));
          boxAlong('iron', a0, a0 + 0.05, y + 0.1, y + 1.05, 0.05, 1.25, rgb(0x41464c));
          boxAlong('iron', a1 - 0.05, a1, y + 0.1, y + 1.05, 0.05, 1.25, rgb(0x41464c));
        }
      }
      break;
    }
    case 'buerohaus': {
      boxAlong('frame', mid - 1.4, mid + 1.4, 0, 2.7, 0, 0.06, rgb(0x2a2e33));
      boxAlong('doorGlass', mid - 1.3, mid + 1.3, 0.02, 2.6, 0.03, 0.07, rgb(0x2e3a46));
      boxAlong('frame', mid - 0.03, mid + 0.03, 0.02, 2.6, 0.07, 0.09, rgb(0x2a2e33));
      boxAlong('frame', mid - 2.2, mid + 2.2, 2.9, 3.05, 0, 2.2, rgb(0x3b4652));
      break;
    }
    case 'halle':
      gate(b, bd, mid + (w1 - w0) * 0.2, 4.5);
      boxAlong('frame', mid - (w1 - w0) * 0.2 - 0.55, mid - (w1 - w0) * 0.2 + 0.55, 0, 2.2, 0, 0.05, rgb(0x5a646e));
      break;
    default:
      break;
  }
}

/** Rolltor (Sektionaltor) mit Zarge an der Gebäudefront */
function gate(b: GeoBatch<K>, bd: CityBuilding, along: number, w: number): void {
  const { out, face } = frontOf(bd);
  const horizontal = out.x === 0;
  const o = horizontal ? out.z : out.x;
  const at = (a: number, d: number): [number, number] => (horizontal ? [a, face + o * d] : [face + o * d, a]);
  const bx = (k: K, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, color?: Rgb) => {
    const [x0, z0] = at(a0, d0);
    const [x1, z1] = at(a1, d1);
    b.box(k, Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), { tile: 1, color, bottom: true });
  };
  bx('gate', along - w / 2, along + w / 2, 0, 4.2, 0, 0.05);
  bx('frame', along - w / 2 - 0.15, along - w / 2, 0, 4.35, 0, 0.12, rgb(0xd0a020));
  bx('frame', along + w / 2, along + w / 2 + 0.15, 0, 4.35, 0, 0.12, rgb(0xd0a020));
  bx('frame', along - w / 2 - 0.15, along + w / 2 + 0.15, 4.2, 4.5, 0, 0.14, rgb(0x5a646e));
}

/** Bäume aus den Stadtdaten (Parks, Vorgärten) und Straßenbäume – je Art und 160-m-Kachel eine Instanzgruppe */
function treeInstances(root: Object3D): { meshes: number; count: number } {
  const all: { x: number; z: number; s: number; kind: TreeKind }[] = [];
  const parkRects = BLOCKS.filter((b) => b.district === 'park').map((b) => b.rect);
  for (const t of TREES) {
    const h = Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453) % 1;
    const park = parkRects.some((r) => inR(r, t.x, t.z));
    const kind: TreeKind = park ? (h < 0.55 ? 'laub' : h < 0.75 ? 'pappel' : 'nadel') : h < 0.5 ? 'laub' : h < 0.75 ? 'jung' : 'nadel';
    all.push({ x: t.x, z: t.z, s: t.s, kind });
  }
  for (const t of STREET_TREES) all.push({ x: t.x, z: t.z, s: t.s, kind: t.kind });
  const groups = new Map<string, { kind: TreeKind; variant: number; list: typeof all }>();
  for (const t of all) {
    const variant = Math.floor(Math.abs(Math.sin(t.x * 3.1 + t.z * 1.7)) * 2);
    const key = `${t.kind}|${variant}|${Math.floor(t.x / 300)}|${Math.floor(t.z / 300)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { kind: t.kind, variant, list: [] }));
    g.list.push(t);
  }
  const geoCache = new Map<string, BufferGeometry>();
  const mat = foliageMaterial();
  const m4 = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const tint = new Color();
  let meshes = 0;
  for (const g of groups.values()) {
    const gk = `${g.kind}|${g.variant}`;
    let geo = geoCache.get(gk);
    if (!geo) geoCache.set(gk, (geo = treeGeometry(g.kind, g.variant)));
    const im = new InstancedMesh(geo, mat, g.list.length);
    g.list.forEach((t, i) => {
      const r = seeded(Math.round(t.x * 31 + t.z * 17));
      const s = t.s * (g.kind === 'jung' ? 1.1 : 1);
      m4.compose(new Vector3(t.x, 0, t.z), q.setFromAxisAngle(up, r() * 6.28), new Vector3(s * (0.9 + r() * 0.2), s, s * (0.9 + r() * 0.2)));
      im.setMatrixAt(i, m4);
      // leichte Farbvariation je Baum (Jahreszeit/Standort)
      tint.setRGB(0.92 + r() * 0.12, 0.95 + r() * 0.1, 0.88 + r() * 0.1);
      im.setColorAt(i, tint);
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    im.name = 'trees';
    root.add(im);
    meshes++;
  }
  return { meshes, count: all.length };
}

/** Geparkte Autos: drei Modelle (Kleinwagen, Kombi, SUV), Lack über Instanzfarben */
function parkedCars(root: Object3D): { meshes: number } {
  let meshes = 0;
  const paint = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.45 });
  const glass = new MeshStandardMaterial({ color: 0x18222c, roughness: 0.05, metalness: 0.6 });
  const dark = new MeshStandardMaterial({ color: 0x16181b, roughness: 0.8 });
  const lights = new MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.2, metalness: 0.3 });
  const tails = new MeshStandardMaterial({ color: 0x8f1d17, roughness: 0.3 });
  CAR_TYPES.forEach((d, model) => {
    const list = PARKED_CARS.filter((c) => c.model === model);
    if (!list.length) return;
    const g = carGeometries(d);
    const parts: [BufferGeometry, Material][] = [[g.body, paint], [g.glass, glass], [g.dark, dark], [g.head, lights], [g.tail, tails]];
    const m4 = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const col = new Color();
    for (const [geo, mat] of parts) {
      const im = new InstancedMesh(geo, mat, list.length);
      list.forEach((c, i) => {
        m4.compose(new Vector3(c.x, 0, c.z), q.setFromAxisAngle(up, c.rotY), new Vector3(1, 1, 1));
        im.setMatrixAt(i, m4);
        if (mat === paint) im.setColorAt(i, col.set(c.color));
      });
      im.castShadow = mat === paint || mat === dark;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      im.name = 'parkedCars';
      root.add(im);
      meshes++;
    }
  });
  return { meshes };
}
