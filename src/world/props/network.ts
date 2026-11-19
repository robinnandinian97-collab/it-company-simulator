import {
  CatmullRomCurve3,
  Group,
  Mesh,
  PlaneGeometry,
  TubeGeometry,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import type { Materials } from '../materials';
import { screenMaterial } from '../materials';
import { box, cyl, group, mesh } from '../helpers';
import { canvasTexture, seeded } from '../textures';
import { meshFrontMaterial } from './parts';

/** Netzwerk- und Rechenzentrumsgeräte. Vorderseite = +Z. */

const U = 0.0445; // 1 Höheneinheit (HE) in Metern
const RACK_WIDTH = 0.44;

const texCache = new Map<string, Texture>();
function cached(key: string, make: () => Texture): Texture {
  let t = texCache.get(key);
  if (!t) {
    t = make();
    texCache.set(key, t);
  }
  return t;
}

/** RJ45-Buchse mit Rastnase und Link-/Aktivitäts-LED-Fenstern */
function rj45(ctx: CanvasRenderingContext2D, x: number, y: number, pw: number, ph: number, flip: boolean, lit: number): void {
  ctx.fillStyle = '#a9afb8';
  ctx.fillRect(x - 1.5, y - 1.5, pw + 3, ph + 3);
  ctx.fillStyle = '#0b0c0e';
  ctx.fillRect(x, y, pw, ph);
  ctx.fillStyle = '#25282d';
  const ny = flip ? y + ph - 9 : y + 3;
  ctx.fillRect(x + pw * 0.3, ny, pw * 0.4, 6);
  // Kontaktfedern
  ctx.fillStyle = '#b59a4a';
  for (let k = 0; k < 8; k++) ctx.fillRect(x + 3 + k * ((pw - 6) / 8), flip ? y + 4 : y + ph - 7, 1.5, 3);
  // LEDs in den Ecken
  ctx.fillStyle = lit > 0.35 ? '#3dff7a' : '#20402a';
  ctx.fillRect(x + 1, flip ? y + 1 : y + ph - 4, 5, 3);
  ctx.fillStyle = lit > 0.6 ? '#ffb020' : '#3d3018';
  ctx.fillRect(x + pw - 6, flip ? y + 1 : y + ph - 4, 5, 3);
}

function switchFront(ports: number): Texture {
  return cached(`switch-${ports}`, () =>
    canvasTexture(2048, 208, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#343a43');
      g.addColorStop(1, '#262a31');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const rnd = seeded(ports * 7);
      // Rackohren mit Schraublöchern
      ctx.fillStyle = '#1d2026';
      ctx.fillRect(0, 0, 60, h);
      ctx.fillRect(w - 60, 0, 60, h);
      ctx.fillStyle = '#0a0b0d';
      for (const x of [30, w - 30]) for (const y of [52, h - 52]) {
        ctx.beginPath();
        ctx.ellipse(x, y, 9, 13, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Logo, Modell, System-LEDs, Konsole
      ctx.fillStyle = '#d5deea';
      ctx.font = '700 34px "Segoe UI", Arial';
      ctx.fillText('NEXUS', 84, 70);
      ctx.font = '400 22px "Segoe UI", Arial';
      ctx.fillStyle = '#8a97a8';
      ctx.fillText(`NX-SW ${ports}G`, 84, 104);
      ctx.font = '600 15px Consolas, monospace';
      ['SYS', 'PWR', 'FAN', 'PoE'].forEach((t, i) => {
        ctx.fillStyle = '#7d8896';
        ctx.fillText(t, 84 + i * 60, 160);
        ctx.fillStyle = i === 2 ? '#3dff7a' : i === 3 ? '#ffb020' : '#3dff7a';
        ctx.fillRect(84 + i * 60, 172, 22, 8);
      });
      ctx.fillStyle = '#4f86c6';
      ctx.fillRect(340, 120, 56, 44);
      ctx.fillStyle = '#0b0c0e';
      ctx.fillRect(348, 126, 40, 32);
      // RJ45-Ports in 6er-Blöcken, oben/unten gespiegelt
      const cols = ports / 2;
      const pw = 50;
      const ph = 62;
      const startX = 440;
      ctx.font = '500 12px Consolas, monospace';
      for (let c = 0; c < cols; c++)
        for (let r = 0; r < 2; r++) {
          const x = startX + c * (pw + 10) + Math.floor(c / 6) * 26;
          const y = 30 + r * (ph + 24);
          rj45(ctx, x, y, pw, ph, r === 1, rnd());
          ctx.fillStyle = '#7d8896';
          ctx.fillText(String(c * 2 + r + 1), x + pw / 2 - 6, r === 0 ? y - 8 : y + ph + 18);
        }
      // SFP-Uplinks
      const sx = startX + cols * (pw + 10) + Math.floor(cols / 6) * 26 + 30;
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#9aa2ac';
        ctx.fillRect(sx + i * 70, 64, 58, 80);
        ctx.fillStyle = '#121418';
        ctx.fillRect(sx + i * 70 + 5, 70, 48, 68);
        ctx.fillStyle = i < 2 ? '#3dff7a' : '#20402a';
        ctx.fillRect(sx + i * 70 + 20, 150, 18, 6);
      }
      ctx.fillStyle = '#7d8896';
      ctx.font = '500 14px Consolas, monospace';
      ctx.fillText('SFP+ 10G', sx, 50);
    }),
  );
}

/** Patchpanel: nummerierte Keystone-Buchsen mit Beschriftungsstreifen */
function patchFront(ports: number): Texture {
  return cached(`patch-${ports}`, () =>
    canvasTexture(2048, 208, (ctx, w, h) => {
      ctx.fillStyle = '#1b1e23';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#121418';
      ctx.fillRect(0, 0, 60, h);
      ctx.fillRect(w - 60, 0, 60, h);
      ctx.fillStyle = '#e9ecef';
      ctx.fillRect(100, 18, w - 200, 30);
      ctx.fillStyle = '#2a2f37';
      ctx.font = '600 16px Consolas, monospace';
      const pw = 56;
      const gap = (w - 220 - ports * pw) / (ports - 1);
      for (let i = 0; i < ports; i++) {
        const x = 110 + i * (pw + gap);
        ctx.fillStyle = '#2a2f37';
        ctx.fillText(`A${String(i + 1).padStart(2, '0')}`, x + 6, 40);
        ctx.fillStyle = '#e4e7ea';
        ctx.fillRect(x, 66, pw, 92);
        ctx.fillStyle = '#0b0c0e';
        ctx.fillRect(x + 6, 82, pw - 12, 56);
        ctx.fillStyle = '#25282d';
        ctx.fillRect(x + pw * 0.3, 84, pw * 0.4, 8);
        ctx.fillStyle = '#b59a4a';
        for (let k = 0; k < 8; k++) ctx.fillRect(x + 9 + k * ((pw - 18) / 8), 128, 2, 4);
      }
      ctx.fillStyle = '#7d8896';
      ctx.font = '600 18px "Segoe UI", Arial';
      ctx.fillText('CAT 6A', 100, 190);
    }),
  );
}

function serverFront(kind: '1u' | '2u' | 'storage'): Texture {
  return cached(`server-${kind}`, () =>
    canvasTexture(2048, kind === '1u' ? 208 : kind === '2u' ? 416 : 624, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#363c46');
      g.addColorStop(1, '#262a31');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const rnd = seeded(kind.length * 13);
      // Rackohren mit Griffen
      for (const x0 of [0, w - 70]) {
        ctx.fillStyle = '#1b1e23';
        ctx.fillRect(x0, 0, 70, h);
        ctx.fillStyle = '#5b6370';
        ctx.fillRect(x0 + 20, h * 0.2, 30, h * 0.6);
        ctx.fillStyle = '#1b1e23';
        ctx.fillRect(x0 + 28, h * 0.25, 14, h * 0.5);
      }
      // Bedienfeld links: Power, ID, Status
      ctx.fillStyle = '#c9d4e2';
      ctx.font = '700 26px "Segoe UI", Arial';
      ctx.fillText('NX', 96, 46);
      ctx.fillStyle = '#7d8896';
      ctx.font = '400 16px "Segoe UI", Arial';
      ctx.fillText(kind === 'storage' ? 'Storage 12' : kind === '2u' ? 'R720' : 'R320', 96, 70);
      ctx.fillStyle = '#3b8cff';
      ctx.beginPath();
      ctx.arc(120, h - 50, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0e1013';
      ctx.beginPath();
      ctx.arc(120, h - 50, 9, 0, Math.PI * 2);
      ctx.fill();
      // Laufwerksschächte (Hot-Swap-Rahmen mit Griff, Entriegelung, LEDs)
      const bays = kind === 'storage' ? 12 : kind === '2u' ? 8 : 4;
      const rows = kind === 'storage' ? 3 : kind === '2u' ? 2 : 1;
      const perRow = bays / rows;
      const bw = 150;
      const bh = (h - 30) / rows - 12;
      for (let r = 0; r < rows; r++)
        for (let i = 0; i < perRow; i++) {
          const x = 220 + i * (bw + 12);
          const y = 15 + r * (bh + 12);
          ctx.fillStyle = '#121418';
          ctx.fillRect(x, y, bw, bh);
          ctx.fillStyle = '#4a515c';
          ctx.fillRect(x + 6, y + 6, bw - 12, bh - 12);
          // Lochmuster
          ctx.fillStyle = '#1b1e23';
          for (let yy = y + 14; yy < y + bh - 14; yy += 10) for (let xx = x + 14; xx < x + bw - 50; xx += 10) ctx.fillRect(xx, yy, 5, 5);
          // Griff + Entriegelung
          ctx.fillStyle = '#e2a33a';
          ctx.fillRect(x + bw - 34, y + 12, 10, bh - 24);
          ctx.fillStyle = rnd() > 0.15 ? '#3dff7a' : '#ffb020';
          ctx.fillRect(x + bw - 18, y + 14, 8, 8);
          ctx.fillStyle = '#3b8cff';
          ctx.fillRect(x + bw - 18, y + 28, 8, 8);
        }
      // Wabengitter (Luftansaugung)
      const gx = 220 + perRow * (bw + 12) + 20;
      ctx.fillStyle = '#16191d';
      for (let y = 14, row = 0; y < h - 14; y += 13, row++)
        for (let x = gx + (row % 2) * 7; x < w - 100; x += 14) {
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      // Service-Etikett
      ctx.fillStyle = '#e9ecef';
      ctx.fillRect(w - 260, h - 46, 140, 30);
      ctx.fillStyle = '#2a2f37';
      ctx.font = '600 14px Consolas, monospace';
      ctx.fillText(`SN ${Math.floor(rnd() * 9e6) + 1e6}`, w - 250, h - 25);
    }),
  );
}

function frontPlate(tex: Texture, w: number, h: number, parent: Group, z: number, y: number): void {
  mesh(new PlaneGeometry(w, h), screenMaterial(tex), 0, y, z, parent, { cast: false });
}

/** Status-LEDs, abwechselnd aus blinkenden Materialien */
function ledRow(m: Materials, parent: Group, count: number, x0: number, y: number, z: number, spacing = 0.012): void {
  const mats: Material[] = [m.ledBlinkA, m.ledGreen, m.ledBlinkB, m.ledBlinkC, m.ledBlinkD, m.ledBlinkE];
  for (let i = 0; i < count; i++) box(0.004, 0.004, 0.003, mats[i % mats.length], x0 + i * spacing, y, z, parent, { cast: false });
}

/** 19"-Switch (1 HE) */
export function rackSwitch(m: Materials, ports = 24): Group {
  const g = group('switch');
  box(RACK_WIDTH, U - 0.002, 0.3, m.serverFront, 0, U / 2, -0.15, g);
  frontPlate(switchFront(ports), RACK_WIDTH, U - 0.004, g, 0.0012, U / 2);
  // Link-/Aktivitäts-LEDs genau über den LED-Fenstern der Fronttextur (blinken über das Material)
  const sx = RACK_WIDTH / 2048;
  const sy = (U - 0.004) / 208;
  const blink = [m.ledBlinkA, m.ledBlinkB, m.ledGreen, m.ledBlinkD, m.ledBlinkA, m.ledBlinkE];
  for (let c = 0; c < ports / 2; c++)
    for (let r = 0; r < 2; r++) {
      const px = 440 + c * 60 + Math.floor(c / 6) * 26 + 3.5;
      const py = r === 0 ? 30 + 62 - 2.5 : 30 + 86 + 2.5;
      box(0.0022, 0.0012, 0.0015, blink[(c * 2 + r) % blink.length], -RACK_WIDTH / 2 + px * sx, U / 2 + (104 - py) * sy, 0.0018, g, { cast: false });
    }
  return g;
}

/** Desktop-Switch (8 Ports) für das Labor */
export function desktopSwitch(m: Materials): Group {
  const g = group('desktopSwitch');
  box(0.2, 0.03, 0.12, m.metalDark, 0, 0.015, 0, g);
  frontPlate(switchFront(8), 0.19, 0.026, g, 0.0605, 0.015);
  ledRow(m, g, 8, -0.05, 0.026, 0.062, 0.012);
  return g;
}

export function rackServer(m: Materials, kind: '1u' | '2u' | 'storage'): Group {
  const g = group('server');
  const units = kind === '1u' ? 1 : kind === '2u' ? 2 : 3;
  const h = units * U - 0.002;
  box(RACK_WIDTH, h, 0.7, m.serverFront, 0, h / 2, -0.35, g);
  frontPlate(serverFront(kind), RACK_WIDTH, h - 0.002, g, 0.0012, h / 2);
  // Festplatten-Aktivität je Schacht (blinkende LEDs passend zur Fronttextur)
  const bays = kind === 'storage' ? 12 : kind === '2u' ? 8 : 4;
  const rows = kind === 'storage' ? 3 : kind === '2u' ? 2 : 1;
  const perRow = bays / rows;
  const sx = RACK_WIDTH / 2048;
  const sy = (h - 0.002) / (kind === '1u' ? 208 : kind === '2u' ? 416 : 624);
  const bh = ((kind === '1u' ? 208 : kind === '2u' ? 416 : 624) - 30) / rows - 12;
  const blink = [m.ledBlinkA, m.ledBlinkB, m.ledBlinkD, m.ledBlinkA, m.ledBlinkE];
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < perRow; i++) {
      const px = 220 + i * 162 + 150 - 14;
      const py = 15 + r * (bh + 12) + 18;
      box(0.0035, 0.0035, 0.002, blink[(r * perRow + i) % blink.length], -RACK_WIDTH / 2 + px * sx, h - py * sy, 0.0025, g, { cast: false });
    }
  box(0.006, 0.006, 0.003, m.ledBlue, -RACK_WIDTH / 2 + 120 * sx, 50 * sy, 0.003, g, { cast: false });
  return g;
}

export function patchPanel(m: Materials): Group {
  const g = group('patchPanel');
  box(RACK_WIDTH, U - 0.002, 0.08, m.rackBlack, 0, U / 2, -0.04, g);
  frontPlate(patchFront(24), RACK_WIDTH, U - 0.004, g, 0.0012, U / 2);
  return g;
}

/** Steckdosenleiste (PDU) für das Rack, senkrecht; Vorderseite +Z */
export function rackPdu(m: Materials, height: number): Group {
  const g = group('pdu');
  box(0.055, height, 0.045, m.rackBlack, 0, height / 2, 0, g);
  const n = Math.floor((height - 0.1) / 0.06);
  for (let i = 0; i < n; i++) {
    box(0.03, 0.035, 0.004, m.plasticBlack, 0, 0.08 + i * 0.06, 0.024, g, { cast: false });
    box(0.004, 0.004, 0.002, i % 3 ? m.ledGreen : m.ledAmber, 0.02, 0.08 + i * 0.06, 0.0262, g, { cast: false });
  }
  return g;
}

/** Patchkabel zwischen zwei Punkten mit Durchhang */
export function cable(points: Vector3[], mat: Material, radius = 0.0035): Mesh {
  const curve = new CatmullRomCurve3(points);
  const geo = new TubeGeometry(curve, Math.max(8, points.length * 8), radius, 6, false);
  const m = new Mesh(geo, mat);
  m.castShadow = false;
  m.receiveShadow = true;
  return m;
}

export interface RackConfig {
  units: number; // Gesamthöhe in HE
  contents: { at: number; kind: 'switch' | 'patch' | '1u' | '2u' | 'storage' | 'blank' }[];
}

/** 19"-Serverschrank, offen (ohne Fronttür), 60 x 100 cm */
export function serverRack(m: Materials, cfg: RackConfig, seed = 1): Group {
  const g = group('rack');
  const w = 0.6;
  const d = 1.0;
  const h = cfg.units * U + 0.2;
  box(0.02, h, d, m.rackBlack, -w / 2 + 0.01, h / 2, 0, g);
  box(0.02, h, d, m.rackBlack, w / 2 - 0.01, h / 2, 0, g);
  box(w, 0.04, d, m.rackBlack, 0, h - 0.02, 0, g);
  box(w, 0.08, d, m.rackBlack, 0, 0.04, 0, g);
  box(w, h, 0.02, m.serverMesh, 0, h / 2, -d / 2 + 0.01, g);
  // Rackschienen
  for (const sx of [-1, 1]) box(0.02, h - 0.12, 0.02, m.metalLight, sx * (RACK_WIDTH / 2 + 0.015), h / 2, d / 2 - 0.08, g);
  const base = 0.1;
  const frontZ = d / 2 - 0.07;
  // Freie Höheneinheiten mit Blindblenden verschließen (zusammenhängende Bereiche = ein Mesh)
  const used = new Array<boolean>(cfg.units).fill(false);
  for (const item of cfg.contents) {
    const size = item.kind === '2u' ? 2 : item.kind === 'storage' ? 3 : 1;
    for (let u = item.at; u < item.at + size && u < cfg.units; u++) used[u] = true;
  }
  let runStart = -1;
  for (let u = 0; u <= cfg.units; u++) {
    const free = u < cfg.units && !used[u];
    if (free && runStart < 0) runStart = u;
    if (!free && runStart >= 0) {
      const n = u - runStart;
      box(RACK_WIDTH, n * U - 0.002, 0.012, m.rackBlack, 0, base + runStart * U + (n * U) / 2, frontZ - 0.006, g, { cast: false });
      runStart = -1;
    }
  }
  for (const item of cfg.contents) {
    let dev: Group;
    switch (item.kind) {
      case 'switch':
        dev = rackSwitch(m);
        break;
      case 'patch':
        dev = patchPanel(m);
        break;
      case 'blank': {
        dev = group('blank');
        box(RACK_WIDTH, U - 0.002, 0.01, m.rackBlack, 0, U / 2, 0, dev);
        break;
      }
      default:
        dev = rackServer(m, item.kind);
    }
    dev.position.set(0, base + item.at * U, frontZ);
    g.add(dev);
  }
  // Kabelbündel zwischen Patchpanel und Switch
  const rnd = seeded(seed);
  const patch = cfg.contents.find((c) => c.kind === 'patch');
  const sw = cfg.contents.find((c) => c.kind === 'switch');
  if (patch && sw) {
    const y1 = base + patch.at * U + U / 2;
    const y2 = base + sw.at * U + U / 2;
    const cols = [m.cableBlue, m.cableYellow, m.cableBlue, m.cableGreen, m.cableBlue, m.cableRed, m.cableGrey];
    const sx = RACK_WIDTH / 2048;
    for (let i = 0; i < 14; i++) {
      if (rnd() < 0.15) continue; // nicht jeder Port ist belegt
      // Patchpanel-Buchse i → Switch-Port i (Positionen aus den Fronttexturen)
      const xp = -RACK_WIDTH / 2 + (110 + i * 77 + 28) * sx;
      const xs = -RACK_WIDTH / 2 + (440 + Math.floor(i / 2) * 60 + Math.floor(i / 12) * 26 + 25) * sx;
      const ys = y2 + (i % 2 ? -0.008 : 0.008);
      const sag = 0.05 + rnd() * 0.04;
      g.add(
        cable(
          [
            new Vector3(xp, y1, frontZ + 0.012),
            new Vector3(xp, y1, frontZ + 0.03),
            new Vector3((xp + xs) / 2 + (rnd() - 0.5) * 0.02, (y1 + y2) / 2, frontZ + sag),
            new Vector3(xs, ys, frontZ + 0.03),
            new Vector3(xs, ys, frontZ + 0.012),
          ],
          cols[i % cols.length],
          0.0028,
        ),
      );
    }
  }
  // Steckdosenleiste hinten, seitliche Kabelbündel, Dachlüfter
  const pdu = rackPdu(m, h - 0.3);
  pdu.position.set(w / 2 - 0.06, 0.12, -d / 2 + 0.08);
  pdu.rotation.y = -Math.PI / 2;
  g.add(pdu);
  for (const sx of [-1, 1]) {
    box(0.03, h - 0.25, 0.03, m.cableBlack, sx * (RACK_WIDTH / 2 + 0.035), h / 2, d / 2 - 0.16, g, { cast: false });
    box(0.02, h - 0.3, 0.02, sx > 0 ? m.cableBlue : m.cableYellow, sx * (RACK_WIDTH / 2 + 0.035), h / 2 + 0.02, d / 2 - 0.13, g, { cast: false });
  }
  box(w - 0.06, 0.004, d - 0.1, meshFrontMaterial(), 0, h - 0.042, 0, g, { cast: false });
  return g;
}

/** Router (Tischgerät) mit Antennen */
export function router(m: Materials): Group {
  const g = group('router');
  box(0.28, 0.045, 0.19, m.plasticBlack, 0, 0.0225, 0, g);
  box(0.26, 0.004, 0.17, m.plasticGrey, 0, 0.046, 0, g, { cast: false });
  // Lüftungsschlitze oben, Ports hinten (WAN gelb, LAN grau), Füße
  for (let i = 0; i < 8; i++) box(0.012, 0.002, 0.1, m.plasticBlack, -0.084 + i * 0.024, 0.0485, 0, g, { cast: false });
  for (let i = 0; i < 5; i++) box(0.014, 0.012, 0.004, i === 0 ? m.cableYellow : m.plasticGrey, -0.06 + i * 0.024, 0.02, -0.0955, g, { cast: false });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.01, 0.01, 0.004, m.rubber, sx * 0.11, -0.002, sz * 0.07, g, { seg: 10, cast: false });
  ledRow(m, g, 6, -0.07, 0.03, 0.0955, 0.022);
  for (const [x, rz] of [[-0.1, 0.25], [0, 0], [0.1, -0.25]] as const) {
    const a = cyl(0.007, 0.009, 0.17, m.plasticBlack, x, 0.13, -0.09, g, { seg: 8 });
    a.rotation.z = rz;
  }
  return g;
}

/** WLAN-Access-Point (Decken-/Wandmontage, Unterseite zeigt nach +Y) */
export function accessPoint(m: Materials): Group {
  const g = group('accessPoint');
  cyl(0.11, 0.11, 0.035, m.plasticWhite, 0, 0, 0, g, { seg: 32 });
  cyl(0.018, 0.018, 0.004, m.ledBlue, 0, -0.019, 0, g, { seg: 16, cast: false });
  return g;
}

/** Netzwerkdose (Aufputz) an der Wand, Vorderseite +Z */
export function wallSocket(m: Materials, label: string): Group {
  const g = group('wallSocket');
  box(0.085, 0.085, 0.03, m.plasticWhite, 0, 0, 0.015, g);
  for (const x of [-0.019, 0.019]) box(0.022, 0.02, 0.004, m.plasticBlack, x, -0.008, 0.031, g, { cast: false });
  const tex = cached(`sock-${label}`, () =>
    canvasTexture(128, 32, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 128, 32);
      ctx.fillStyle = '#222';
      ctx.font = '600 20px Consolas, monospace';
      ctx.fillText(label, 8, 23);
    }, false),
  );
  mesh(new PlaneGeometry(0.06, 0.015), screenMaterial(tex), 0, 0.025, 0.0305, g, { cast: false });
  return g;
}

/** Zutrittskontroll-Leser neben der Serverraumtür */
export function badgeReader(m: Materials): { group: Group; setState: (granted: boolean) => void } {
  const g = group('badgeReader');
  box(0.08, 0.13, 0.025, m.plasticBlack, 0, 0, 0.0125, g);
  box(0.05, 0.05, 0.002, m.plasticGrey, 0, -0.02, 0.026, g, { cast: false });
  const led = box(0.02, 0.008, 0.003, m.ledRed, 0, 0.045, 0.026, g, { cast: false });
  return {
    group: g,
    setState(granted) {
      led.material = granted ? m.ledGreen : m.ledRed;
    },
  };
}

/** USV (unterbrechungsfreie Stromversorgung), Standgerät */
export function ups(m: Materials): Group {
  const g = group('ups');
  box(0.25, 0.5, 0.6, m.rackBlack, 0, 0.25, 0, g);
  const tex = cached('ups', () =>
    canvasTexture(128, 64, (ctx) => {
      ctx.fillStyle = '#0d2238';
      ctx.fillRect(0, 0, 128, 64);
      ctx.fillStyle = '#7fd0ff';
      ctx.font = '600 14px Consolas, monospace';
      ctx.fillText('ONLINE 32%', 8, 26);
      ctx.fillText('BAT 100%', 8, 48);
    }, false),
  );
  mesh(new PlaneGeometry(0.1, 0.05), screenMaterial(tex), 0, 0.42, 0.301, g, { cast: false });
  return g;
}

/** Präzisionsklimagerät für den Serverraum */
export function climateUnit(m: Materials): Group {
  const g = group('climate');
  box(0.9, 2.0, 0.6, m.plasticWhite, 0, 1.0, 0, g);
  const tex = cached('climate', () =>
    canvasTexture(256, 512, (ctx, w, h) => {
      ctx.fillStyle = '#e4e7eb';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#b5bbc3';
      for (let y = 140; y < h - 20; y += 10) ctx.fillRect(20, y, w - 40, 5);
      ctx.fillStyle = '#10263c';
      ctx.fillRect(70, 30, 116, 60);
      ctx.fillStyle = '#7fd0ff';
      ctx.font = '600 22px Consolas, monospace';
      ctx.fillText('21.5°C', 82, 68);
    }, false),
  );
  mesh(new PlaneGeometry(0.88, 1.96), screenMaterial(tex), 0, 1.0, 0.301, g, { cast: false });
  return g;
}

export function fireExtinguisher(m: Materials): Group {
  const g = group('extinguisher');
  cyl(0.075, 0.075, 0.5, m.redTool, 0, 0.25, 0, g, { seg: 16 });
  cyl(0.03, 0.05, 0.08, m.plasticBlack, 0, 0.54, 0, g, { seg: 12 });
  box(0.12, 0.02, 0.03, m.plasticBlack, 0.03, 0.59, 0, g);
  return g;
}

/** Kabeltrasse unter der Decke */
export function cableTray(m: Materials, length: number): Group {
  const g = group('cableTray');
  box(length, 0.005, 0.3, m.metalLight, 0, 0, 0, g, { cast: false });
  for (const sz of [-1, 1]) box(length, 0.06, 0.005, m.metalLight, 0, 0.03, sz * 0.15, g, { cast: false });
  for (let i = 0; i < 6; i++) box(length, 0.012, 0.012, [m.cableBlue, m.cableYellow, m.cableGrey][i % 3], 0, 0.012, -0.1 + i * 0.04, g, { cast: false });
  return g;
}
