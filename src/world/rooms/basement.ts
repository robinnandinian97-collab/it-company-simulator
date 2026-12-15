import {
  CanvasTexture,
  DoubleSide,
  Group,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  SRGBColorSpace,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import type { WorldContext } from '../WorldContext';
import { sign, wall } from '../structure';
import { DOOR_H, H } from '../layout';
import { box, boxOn, cyl, group, mesh, place } from '../helpers';
import { desk, officeChair, pegboard, plant, toolCabinet } from '../props/furniture';
import { computerMouse, keyboard, laptop, pcTower } from '../props/computers';
import { router, serverRack } from '../props/network';
import { multimeter, productBox, screwdriverSet } from '../props/hardware';
import { screenMaterial } from '../materials';
import { canvasTexture, labelTexture, seeded } from '../textures';
import { deviceModel } from './devices';
import { openInfo } from './interact';
import { gameStore } from '@/state/gameStore';
import { bus, notify, sound } from '@/core/events';
import { formatMoney } from '@/core/format';
import { BASEMENT, CELLAR, CELLAR_ENTRY, CELLAR_EXIT, PARCEL_SPOTS } from '@/data/underground';
import type { UgItem } from '@/types/domain';
import { capacity, level, monitorCount, rateFor } from '@/systems/underground/model';
import { heatLabel, isClosed } from '@/systems/underground/risk';
import { unpackParcel } from '@/systems/underground/underground';

/**
 * Geheimer Keller (Phase 14).
 *
 * Der Spieler bewegt sich immer auf Bodenhöhe 0 (2D-Kollision). Der Keller ist deshalb eine eigene,
 * vollständig umschlossene Fläche außerhalb des Firmengrundrisses (CELLAR in data/underground.ts). Erreicht
 * wird er über die Kellertür am westlichen Ende des Flurs: Treppe hinunter = Versetzen an den Treppenfuß,
 * die Treppe im Keller (mit beleuchtetem Treppenschacht) führt wieder zurück in den Flur.
 *
 * Aufteilung (Blick vom Treppenfuß nach Osten):
 *  - Ostwand: Rechnerplatz mit Monitorwand und Neon-Schriftzug, daneben Serverrack mit Router
 *  - Nordwand: Arbeitsbank mit Lochwand, Wandregal und LED-Leiste, Werkzeugwagen, Tresor (Wallet)
 *  - Südwand: Lagerregale (Füllstand je Bestand), Kisten mit gebrauchtem IT-Equipment, Sicherungskasten
 *  - Decke: Beton, Lüftungskanal, Rohre, Kabeltrasse
 *
 * Licht: kein Tageslicht im Keller (World dimmt Sonne/Umgebung), drei eigene Lichtquellen – warmes Licht im
 * Treppenschacht, violettes Neonlicht am Rechner, warme LED-Leiste über der Arbeitsbank. Jede PointLight kostet in
 * allen Shadern, deshalb nicht mehr. Bildschirme und Neon leuchten über unbeleuchtete Materialien.
 *
 * Alles, was sich zur Laufzeit ändert (Monitore je Ausbaustufe, Regale und Füllstand, Gegenstand auf der
 * Arbeitsbank, Alarmleuchte, Siegel), hängt in Gruppen mit dem Namen „staff“ und ist so vom statischen
 * Batching ausgenommen. Gelieferte Pakete sind tragbare Gegenstände im Item-System.
 */
export interface BasementHandle {
  roots: Object3D[];
  activate(): void;
  /** Vorlagen der zustandsabhängigen Teile (Export für Godot, G9c): Monitore, Rechner, Regal, Bestand, Pakete … */
  exportParts(): Group;
}

const st = () => gameStore.getState();
/** Laufzeit-Gruppe („staff“ = vom Batching ausgenommen); `slot` benennt den Einbauplatz für den Godot-Export */
const dynamic = (slot = ''): Group => {
  const g = group('staff');
  g.userData.slot = slot;
  return g;
};
/** unsichtbare, aber anvisierbare Trefferfläche (lückenhafte Objekte wie leere Regale) */
const HIT = new MeshBasicMaterial({ visible: false });

// ---------------------------------------------------------------- Prozedurale Texturen
function concreteTexture(seed: number, base: [number, number, number]): Texture {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const rnd = seeded(seed);
    ctx.fillStyle = `rgb(${base.join(',')})`;
    ctx.fillRect(0, 0, w, h);
    // Flecken und Wolken
    for (let i = 0; i < 60; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 60 + rnd() * 140;
      const d = (rnd() - 0.5) * 14;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${base[0] + d},${base[1] + d},${base[2] + d},0.3)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // feines Korn
    const img = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rnd() - 0.5) * 14;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    // Schalungsfugen und Ankerlöcher
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 256) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (const [x, y] of [[64, 96], [192, 96], [320, 96], [448, 96], [64, 400], [192, 400], [320, 400], [448, 400]]) {
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Bildschirminhalte der Monitorwand (fiktive Oberflächen) */
type ScreenArt = 'code' | 'map' | 'lock' | 'globe' | 'stats';
const screenCache = new Map<ScreenArt, MeshBasicMaterial>();
function screenArt(kind: ScreenArt): MeshBasicMaterial {
  const cached = screenCache.get(kind);
  if (cached) return cached;
  const tex = canvasTexture(512, 288, (ctx, w, h) => {
    const rnd = seeded(kind.length * 977 + kind.charCodeAt(0));
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#060b18');
    bg.addColorStop(1, '#0b1630');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#16233f';
    ctx.fillRect(0, 0, w, 18);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ['#ff5f57', '#febc2e', '#28c840'][i];
      ctx.beginPath();
      ctx.arc(12 + i * 14, 9, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (kind === 'code' || kind === 'stats') {
      ctx.font = '13px Consolas, monospace';
      for (let y = 34; y < h - 6; y += 16) {
        let x = 10 + Math.floor(rnd() * 3) * 18;
        const words = 2 + Math.floor(rnd() * 6);
        for (let k = 0; k < words; k++) {
          const len = 2 + Math.floor(rnd() * 9);
          ctx.fillStyle = ['#5dffb0', '#7ab8ff', '#c79bff', '#e6edf5', '#ffcf6a'][Math.floor(rnd() * 5)];
          ctx.fillText('x'.repeat(len).replace(/x/g, () => 'abcdef0123456789{}();=>'[Math.floor(rnd() * 23)]), x, y);
          x += len * 7.5 + 8;
        }
      }
      if (kind === 'stats') {
        for (let i = 0; i < 12; i++) {
          const bh = 20 + rnd() * 90;
          ctx.fillStyle = 'rgba(122, 60, 255, 0.75)';
          ctx.fillRect(300 + i * 16, h - 14 - bh, 11, bh);
        }
      }
    } else if (kind === 'map') {
      // stilisierte Weltkarte aus Punkten
      ctx.fillStyle = '#1f4f8f';
      const blobs: [number, number, number, number][] = [[120, 110, 70, 45], [150, 190, 35, 55], [255, 100, 45, 35], [270, 170, 40, 55], [360, 115, 85, 45], [410, 200, 30, 22]];
      for (let x = 0; x < w; x += 7)
        for (let y = 24; y < h; y += 7)
          if (blobs.some(([bx, by, rx, ry]) => ((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2 < 1)) ctx.fillRect(x, y, 4, 4);
      ctx.strokeStyle = 'rgba(255, 80, 80, 0.8)';
      ctx.lineWidth = 1.5;
      const pts = [[120, 100], [260, 95], [380, 120], [280, 180], [150, 200], [410, 195]];
      for (let i = 0; i < pts.length - 1; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[i][0], pts[i][1]);
        ctx.quadraticCurveTo((pts[i][0] + pts[i + 1][0]) / 2, Math.min(pts[i][1], pts[i + 1][1]) - 40, pts[i + 1][0], pts[i + 1][1]);
        ctx.stroke();
      }
      ctx.fillStyle = '#ff5050';
      for (const [x, y] of pts) {
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'lock') {
      const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, 170);
      g.addColorStop(0, '#1b4fb0');
      g.addColorStop(1, '#071230');
      ctx.fillStyle = g;
      ctx.fillRect(0, 18, w, h - 18);
      ctx.strokeStyle = '#bfe0ff';
      ctx.fillStyle = '#bfe0ff';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(w / 2, 125, 34, Math.PI, 0);
      ctx.stroke();
      ctx.fillRect(w / 2 - 52, 125, 104, 80);
      ctx.fillStyle = '#0b2a66';
      ctx.fillRect(w / 2 - 6, 150, 12, 30);
      ctx.font = '600 16px Consolas, monospace';
      ctx.fillStyle = '#9fc8ff';
      ctx.fillText('VERSCHLÜSSELT · AES-SIM', w / 2 - 110, 250);
    } else {
      // Globus mit Netzlinien
      const cx = w / 2;
      const cy = 150;
      const r = 105;
      const g = ctx.createRadialGradient(cx - 30, cy - 30, 10, cx, cy, r);
      g.addColorStop(0, '#7fd0ff');
      g.addColorStop(1, '#0d3f8c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(200, 240, 255, 0.45)';
      ctx.lineWidth = 1.2;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.abs(r * Math.cos((i * Math.PI) / 6)) + 1, r, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(cx, cy + (i * r) / 3, Math.sqrt(r * r - ((i * r) / 3) ** 2), 8, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(122, 200, 255, 0.5)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, r + 30, 30, -0.3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, false);
  const m = screenMaterial(tex);
  screenCache.set(kind, m);
  return m;
}

/** Neon-Schriftzug mit Kapuzenfigur (transparent, leuchtend) */
function neonSignTexture(): Texture {
  return canvasTexture(512, 400, (ctx, w) => {
    ctx.clearRect(0, 0, w, 400);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const glow = (blur: number, color: string, width: number) => {
      ctx.shadowBlur = blur;
      ctx.shadowColor = '#a259ff';
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
    };
    // Kapuze und Schultern
    const hood = () => {
      ctx.beginPath();
      ctx.moveTo(150, 290);
      ctx.bezierCurveTo(150, 230, 185, 205, 205, 195);
      ctx.bezierCurveTo(175, 150, 185, 70, 256, 55);
      ctx.bezierCurveTo(327, 70, 337, 150, 307, 195);
      ctx.bezierCurveTo(327, 205, 362, 230, 362, 290);
      ctx.moveTo(214, 175);
      ctx.bezierCurveTo(210, 120, 230, 95, 256, 95);
      ctx.bezierCurveTo(282, 95, 302, 120, 298, 175);
      ctx.bezierCurveTo(285, 195, 227, 195, 214, 175);
      ctx.stroke();
    };
    glow(30, '#c58bff', 10);
    hood();
    glow(8, '#f3e6ff', 3.5);
    hood();
    ctx.font = '800 76px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#c58bff';
    ctx.fillText('DARKNET', 256, 372);
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#f6edff';
    ctx.fillText('DARKNET', 256, 372);
  }, false);
}

function warningTexture(): Texture {
  return canvasTexture(128, 112, (ctx) => {
    ctx.fillStyle = '#f2c230';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(64, 8);
    ctx.lineTo(122, 104);
    ctx.lineTo(6, 104);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.moveTo(70, 34);
    ctx.lineTo(50, 70);
    ctx.lineTo(64, 70);
    ctx.lineTo(56, 96);
    ctx.lineTo(80, 60);
    ctx.lineTo(66, 60);
    ctx.closePath();
    ctx.fill();
  }, false);
}

export function buildBasement(ctx: WorldContext): BasementHandle {
  const { mats, interaction, items, collision } = ctx;
  const { minX, maxX, minZ, maxZ } = CELLAR;
  const wallTex = concreteTexture(71, [104, 106, 110]);
  wallTex.repeat.set(3, 1);
  const concrete = new MeshStandardMaterial({ color: 0xffffff, map: wallTex, roughness: 0.95 });
  const ceilTex = concreteTexture(72, [70, 72, 76]);
  ceilTex.repeat.set(3, 2.4);
  const ceilMat = new MeshStandardMaterial({ map: ceilTex, roughness: 0.95, side: DoubleSide });
  const floorTex = concreteTexture(73, [88, 90, 95]);
  floorTex.repeat.set(3, 2.4);
  const floorMat = new MeshStandardMaterial({ map: floorTex, roughness: 0.45, metalness: 0.15 });
  const stepMat = new MeshStandardMaterial({ map: wallTex, color: 0x9a948c, roughness: 0.9 });
  const darkWood = new MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.6 });
  const rugMat = new MeshStandardMaterial({ color: 0x1c1d22, roughness: 1 });
  const neonPurple = new MeshBasicMaterial({ color: 0xb06bff, toneMapped: false });
  const ledWarm = new MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
  const lampWarm = new MeshBasicMaterial({ color: 0xffe2b0, toneMapped: false });
  const keypadBlue = new MeshBasicMaterial({ color: 0x5fb4ff, toneMapped: false });
  const beaconMat = new MeshStandardMaterial({ color: 0x400000, emissive: 0xff2020, emissiveIntensity: 0 });

  // ================================================================ Kellertür im Flur (x = 0, z = 8.25)
  const door = group('cellarDoor');
  ctx.scene.add(door);
  box(0.06, DOOR_H + 0.08, 1.12, mats.doorFrame, 0.13, (DOOR_H + 0.08) / 2, 8.25, door);
  box(0.05, DOOR_H - 0.04, 1.0, mats.metalDark, 0.165, DOOR_H / 2, 8.25, door);
  box(0.04, 0.03, 0.14, mats.aluminum, 0.2, 1.05, 7.86, door);
  const signLocked = dynamic('door_sign_locked');
  const signOpen = dynamic('door_sign_open');
  door.add(signLocked, signOpen);
  sign({ ...ctx, scene: signLocked }, ['Abstellraum', 'Kein Zutritt'], 0.2, 2.35, 8.25, Math.PI / 2, 0.44, 0.12);
  sign({ ...ctx, scene: signOpen }, ['Keller', 'Zugang ↓'], 0.2, 2.35, 8.25, Math.PI / 2, 0.44, 0.12);
  const seal = dynamic('door_seal');
  door.add(seal);
  for (const r of [0.5, -0.5]) box(0.01, 0.07, 1.3, mats.yellowTool, 0.2, 1.3, 8.25, seal, { rx: r, cast: false });
  sign({ ...ctx, scene: seal }, ['AMTLICH VERSIEGELT'], 0.205, 1.7, 8.25, Math.PI / 2, 0.42, 0.1);

  interaction.register({
    id: 'cellar-door',
    object: door,
    name: () => (st().underground.owned ? 'Kellertür' : 'Abstellraum'),
    prompt: () => {
      const s = st();
      if (!s.underground.owned) return s.company.level >= BASEMENT.level ? 'Verschlossen · Keller im Firmenmenü kaufbar' : 'Verschlossen';
      if (isClosed(s.underground, s.time.day)) return `Versiegelt bis Tag ${s.underground.risk.closedUntil}`;
      return 'Kellertreppe hinuntergehen';
    },
    onInteract: () => {
      const s = st();
      if (!s.underground.owned) {
        if (s.company.level >= BASEMENT.level) notify(`Hinter der Tür liegt ein ungenutzter Kellerraum. Kaufen: Firmenmenü → Firmenentwicklung (${formatMoney(BASEMENT.price)}).`, 'info', 'Abstellraum');
        else sound('beepDeny');
        return;
      }
      if (isClosed(s.underground, s.time.day)) {
        sound('beepDeny');
        notify(`Der Keller ist bis einschließlich Tag ${s.underground.risk.closedUntil} versiegelt.`, 'warning', 'Versiegelt');
        return;
      }
      sound('door');
      bus.emit('player:teleport', CELLAR_ENTRY);
    },
  });

  // ================================================================ Rohbau: Boden, Wände, Decke mit Treppenöffnung
  const shell = group('basement');
  ctx.scene.add(shell);
  const c: WorldContext = { ...ctx, scene: shell };
  const fl = mesh(new PlaneGeometry(maxX - minX, maxZ - minZ), floorMat, (minX + maxX) / 2, 0, (minZ + maxZ) / 2, shell, { rx: -Math.PI / 2, cast: false });
  items.addSurface(fl);
  wall(c, 'x', minZ, minX, maxX, [], concrete);
  wall(c, 'x', maxZ, minX, maxX, [], concrete);
  wall(c, 'z', minX, minZ, maxZ, [], concrete);
  wall(c, 'z', maxX, minZ, maxZ, [], concrete);
  // Decke (Öffnung über der Treppe: x 42–43.4, z 26.8–30)
  const ceil = (x0: number, x1: number, z0: number, z1: number) => mesh(new PlaneGeometry(x1 - x0, z1 - z0), ceilMat, (x0 + x1) / 2, H, (z0 + z1) / 2, shell, { rx: Math.PI / 2, cast: false });
  ceil(minX, maxX, minZ, 26.8);
  ceil(43.4, maxX, 26.8, maxZ);
  // Bodenablauf
  const drain = canvasTexture(128, 128, (g2) => {
    g2.fillStyle = '#2a2c30';
    g2.fillRect(0, 0, 128, 128);
    g2.fillStyle = '#0c0d0f';
    for (let i = 0; i < 9; i++) g2.fillRect(12 + i * 12, 14, 6, 100);
  }, false);
  mesh(new PlaneGeometry(0.36, 0.36), new MeshStandardMaterial({ map: drain, roughness: 0.5, metalness: 0.6 }), 46.8, 0.004, 24.6, shell, { rx: -Math.PI / 2, cast: false });

  // ---------- Decke: Lüftungskanal, Rohre, Kabeltrasse
  cyl(0.24, 0.24, maxX - 44.0, mats.metalLight, (44.0 + maxX) / 2, H - 0.32, 23.2, shell, { rz: Math.PI / 2, seg: 24 });
  for (let x = 44.4; x < maxX; x += 0.45) cyl(0.255, 0.255, 0.035, mats.aluminum, x, H - 0.32, 23.2, shell, { rz: Math.PI / 2, seg: 24, cast: false });
  cyl(0.16, 0.16, 0.6, mats.metalLight, 44.0, H - 0.32, 23.2, shell, { rz: Math.PI / 2, seg: 18 });
  for (const [z, y, r, m] of [[29.62, H - 0.14, 0.05, mats.steelGrey], [29.45, H - 0.14, 0.035, mats.copper], [24.7, H - 0.12, 0.06, mats.steelGrey], [24.9, H - 0.12, 0.03, mats.copper]] as const) {
    cyl(r, r, maxX - 43.5, m, (43.5 + maxX) / 2, y, z, shell, { rz: Math.PI / 2, seg: 12, cast: false });
    for (let x = 44.5; x < maxX; x += 1.6) box(0.03, 0.14, r * 2 + 0.03, mats.metalDark, x, y + 0.07, z, shell, { cast: false });
  }
  box(maxX - 43.6, 0.04, 0.3, mats.metalDark, (43.6 + maxX) / 2, H - 0.22, 26.9, shell, { cast: false });
  cyl(0.05, 0.05, H, mats.steelGrey, maxX - 0.18, H / 2, minZ + 0.18, shell, { seg: 12 });

  // ================================================================ Treppe mit Treppenschacht (Nordwestecke)
  const stairs = group('cellarStairs');
  shell.add(stairs);
  const steps = 12;
  for (let i = 0; i < steps; i++) {
    const hgt = (i + 1) * (H / steps);
    const z = 26.9 + i * 0.24 + 0.12;
    boxOn(1.2, hgt, 0.24, stepMat, 42.7, 0, z, stairs);
    box(1.22, 0.025, 0.05, mats.metalDark, 42.7, hgt + 0.012, z + 0.1, stairs, { cast: false });
  }
  // Handlauf (Ostseite) mit Pfosten
  const rail = cyl(0.025, 0.025, 4.2, mats.metalLight, 43.32, 2.45, 28.35, stairs, { seg: 10 });
  rail.rotation.x = Math.atan2(2.9, 3.0);
  for (let i = 0; i < 4; i++) {
    const z = 27.0 + i * 0.9;
    const y0 = ((z - 26.9) / 0.24 + 1) * (H / steps);
    cyl(0.018, 0.018, 0.9, mats.metalLight, 43.32, y0 + 0.45, z, stairs, { seg: 8 });
  }
  // Schacht über der Treppe: Wände bis 5,6 m, Podest und Tür zum Flur
  const SH = 5.6;
  box(0.2, SH - H, 4.3, concrete, 41.9, (H + SH) / 2, 28.95, stairs);
  box(0.2, SH - H, 4.3, concrete, 43.5, (H + SH) / 2, 28.95, stairs);
  box(1.8, SH - H, 0.2, concrete, 42.7, (H + SH) / 2, 26.7, stairs);
  box(1.8, SH - H, 0.2, concrete, 42.7, (H + SH) / 2, 31.1, stairs);
  box(1.6, 0.1, 2.7, ceilMat, 42.7, SH, 28.95, stairs, { cast: false });
  box(1.4, 0.1, 1.25, stepMat, 42.7, H - 0.05, 30.4, stairs);
  box(1.0, 2.05, 0.06, mats.metalDark, 42.7, H + 1.03, 30.98, stairs);
  box(0.04, 0.04, 0.12, mats.aluminum, 43.05, H + 1.0, 30.93, stairs);
  sign({ ...ctx, scene: stairs }, ['AUSGANG', 'Flur ↑'], 42.7, H + 2.3, 30.97, Math.PI, 0.5, 0.18);
  box(0.4, 0.06, 0.12, mats.plasticBlack, 42.7, SH - 0.5, 30.94, stairs, { cast: false });
  box(0.36, 0.03, 0.08, lampWarm, 42.7, SH - 0.54, 30.9, stairs, { cast: false });
  const stairLight = new PointLight(0xffb36b, 12, 12, 1.4);
  stairLight.position.set(42.75, H + 0.4, 28.9);
  shell.add(stairLight);
  collision.add(42.1, 43.36, 26.9, 29.8, 'stairs');
  interaction.register({
    id: 'cellar-stairs',
    object: stairs,
    name: 'Kellertreppe',
    prompt: 'Treppe hinaufgehen (Flur)',
    range: 3,
    onInteract: () => {
      sound('door');
      bus.emit('player:teleport', CELLAR_EXIT);
    },
  });
  // Pflanze und Mülleimer
  place(plant(mats, 'bush', 77), shell, 43.75, 27.35, 0, { w: 0.36, d: 0.36, collision });
  cyl(0.16, 0.14, 0.45, mats.plasticBlack, 50.55, 0.225, 24.0, shell, { seg: 18 });
  collision.addCentered(50.55, 24.0, 0.34, 0.34, 'bin');

  // ================================================================ Rechnerplatz (Ostwand)
  const station = group('ugRig');
  place(station, shell, 51.45, 25.6, -Math.PI / 2, { w: 2.4, d: 0.85, collision });
  station.add(desk(mats, 2.4, 0.85, darkWood));
  const kb = keyboard(mats);
  kb.position.set(0, 0.75, 0.14);
  station.add(kb);
  box(0.45, 0.004, 0.15, mats.rgbGlow, 0, 0.751, 0.14, station, { cast: false });
  const ms = computerMouse(mats);
  ms.position.set(0.38, 0.75, 0.16);
  station.add(ms);
  cyl(0.045, 0.04, 0.1, mats.redTool, -0.62, 0.8, 0.12, station, { seg: 16 });
  // Kopfhörer (Bügel + Muscheln)
  box(0.16, 0.012, 0.04, mats.plasticBlack, -0.35, 0.84, 0.18, station);
  for (const sx of [-0.43, -0.27]) cyl(0.04, 0.04, 0.035, mats.rubber, sx, 0.78, 0.18, station, { rz: Math.PI / 2, seg: 14 });
  // Gaming-Stuhl
  const chair = officeChair(mats, mats.leather);
  box(0.5, 0.36, 0.08, mats.leather, 0, 1.35, 0.32, chair);
  box(0.3, 0.12, 0.07, mats.redTool, 0, 1.45, 0.36, chair);
  for (const sx of [-0.25, 0.25]) box(0.06, 0.5, 0.1, mats.leather, sx, 1.0, 0.3, chair);
  chair.position.set(-0.05, 0, 0.82);
  chair.rotation.y = Math.PI + 0.25;
  station.add(chair);
  const monitorHolder = dynamic('monitors');
  station.add(monitorHolder);
  const towerHolder = dynamic('towers');
  station.add(towerHolder);
  // Trefferfläche: Tischplatte bis Oberkante der Monitore (hinter dem Hardware-Wallet vorn auf der Tischkante)
  box(2.4, 1.0, 0.5, HIT, 0, 1.3, -0.15, station, { cast: false, receive: false });
  interaction.register({
    id: 'ug-computer',
    object: station,
    name: 'Kellerrechner',
    prompt: 'Schattenmarkt öffnen',
    secondary: { prompt: 'Zugriffsprogramm', run: () => bus.emit('ui:open-underground', { tab: 'hack' }) },
    onInteract: () => bus.emit('ui:open-underground', { tab: 'market' }),
  });
  // Teppich
  box(2.6, 0.012, 2.1, rugMat, 49.75, 0.006, 25.6, shell, { cast: false });
  // Neon-Schriftzug über der Monitorwand + violettes Licht
  const neon = mesh(new PlaneGeometry(1.15, 0.9), new MeshBasicMaterial({ map: neonSignTexture(), transparent: true, depthWrite: false, toneMapped: false }), maxX - 0.11, 2.3, 25.6, shell, { ry: -Math.PI / 2, cast: false, receive: false });
  neon.renderOrder = 2;
  const neonLight = new PointLight(0xa45cff, 9, 10, 1.3);
  neonLight.position.set(51.0, 2.0, 25.6);
  shell.add(neonLight);

  // ================================================================ Hardware-Wallet (auf dem Tisch, eigenes Objekt)
  const walletCanvas = document.createElement('canvas');
  walletCanvas.width = 256;
  walletCanvas.height = 128;
  const walletTex = new CanvasTexture(walletCanvas);
  walletTex.colorSpace = SRGBColorSpace;
  const drawWallet = (nxc: number, rate: number) => {
    const g2 = walletCanvas.getContext('2d');
    if (!g2) return;
    g2.fillStyle = '#05080c';
    g2.fillRect(0, 0, 256, 128);
    g2.fillStyle = '#7a3cff';
    g2.fillRect(0, 0, 256, 6);
    g2.fillStyle = '#c9d6ff';
    g2.font = '600 22px "Consolas", monospace';
    g2.fillText('NEXCOIN WALLET', 14, 36);
    g2.fillStyle = '#5dffb0';
    g2.font = '700 34px "Consolas", monospace';
    g2.fillText(`${nxc.toLocaleString('de-DE', { maximumFractionDigits: 2 })} NXC`, 14, 82);
    g2.fillStyle = '#8796ad';
    g2.font = '400 18px "Consolas", monospace';
    g2.fillText(`≈ ${formatMoney(nxc * rate)}`, 14, 112);
    walletTex.needsUpdate = true;
  };
  const wallet = group('ugWallet');
  boxOn(0.12, 0.018, 0.075, mats.plasticBlack, 0, 0, 0, wallet);
  mesh(new PlaneGeometry(0.09, 0.045), screenMaterial(walletTex), 0, 0.0185, -0.005, wallet, { rx: -Math.PI / 2, cast: false });
  box(0.012, 0.004, 0.012, mats.aluminum, 0.045, 0.02, 0.028, wallet, { cast: false });
  wallet.position.set(51.15, 0.75, 24.8);
  wallet.rotation.y = -Math.PI / 2 + 0.3;
  shell.add(wallet);
  interaction.register({
    id: 'ug-wallet',
    object: wallet,
    name: 'Hardware-Wallet (fiktiv)',
    prompt: 'Wallet öffnen',
    range: 2.2,
    onInteract: () => bus.emit('ui:open-underground', { tab: 'wallet' }),
  });

  // ================================================================ Serverrack mit Router (Ostwand, neben dem Rechner)
  const net = group('ugNet');
  place(net, shell, 51.38, 27.75, -Math.PI / 2, { w: 0.62, d: 1.0, collision });
  net.add(
    serverRack(mats, { units: 36, contents: [{ at: 33, kind: 'patch' }, { at: 32, kind: 'switch' }, { at: 28, kind: '1u' }, { at: 25, kind: '2u' }, { at: 22, kind: '2u' }, { at: 18, kind: '1u' }, { at: 6, kind: 'storage' }, { at: 2, kind: '2u' }] }, 91),
  );
  const rt = router(mats);
  rt.position.set(0, 36 * 0.0445 + 0.2, 0.2);
  net.add(rt);
  // Leuchtstreifen an den Rackholmen
  for (const sx of [-0.27, 0.27]) box(0.012, 1.6, 0.012, keypadBlue, sx, 0.95, 0.47, net, { cast: false });
  const secHolder = dynamic('security');
  net.add(secHolder);
  interaction.register({
    id: 'ug-router',
    object: net,
    name: 'Serverrack & Kellernetz',
    prompt: 'Netzwerkstatus',
    onInteract: () => openRouterInfo(),
  });
  // Sicherungskasten mit Warnzeichen
  boxOn(0.42, 0.56, 0.14, mats.plasticGrey, maxX - 0.17, 1.45, 23.5, shell);
  mesh(new PlaneGeometry(0.12, 0.105), screenMaterial(warningTexture()), maxX - 0.24 + 0.001, 1.78, 23.5, shell, { ry: -Math.PI / 2, cast: false });
  cyl(0.02, 0.02, 1.45, mats.plasticGrey, maxX - 0.15, 0.725, 23.4, shell, { seg: 8, cast: false });
  cyl(0.02, 0.02, 1.0, mats.plasticGrey, maxX - 0.15, 2.5, 23.6, shell, { seg: 8, cast: false });

  // ================================================================ Arbeitsbank (Nordwand)
  const bench = group('ugBench');
  place(bench, shell, 47.4, 29.47, Math.PI, { w: 2.4, d: 0.85, collision });
  {
    box(2.4, 0.05, 0.85, darkWood, 0, 0.875, 0, bench);
    box(2.1, 0.004, 0.6, mats.esdMat, -0.05, 0.902, 0.05, bench, { cast: false });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.05, 0.85, 0.05, mats.metalDark, sx * 1.14, 0.425, sz * 0.365, bench);
    box(2.3, 0.03, 0.75, mats.metalDark, 0, 0.18, 0, bench);
    // Schubladenblock
    box(0.5, 0.5, 0.7, mats.steelGrey, 0.85, 0.6, 0, bench);
    for (let i = 0; i < 3; i++) box(0.22, 0.015, 0.015, mats.aluminum, 0.85, 0.45 + i * 0.15, 0.36, bench);
    const mm = multimeter(mats);
    mm.position.set(-0.95, 0.905, -0.15);
    bench.add(mm);
    const sd = screwdriverSet(mats);
    sd.position.set(0.95, 0.905, -0.2);
    bench.add(sd);
    const lap = laptop(mats, 'code');
    lap.position.set(0.55, 0.905, -0.05);
    lap.rotation.y = -0.25;
    bench.add(lap);
    // Sortierkasten mit Schubfächern
    boxOn(0.38, 0.22, 0.18, mats.plasticGrey, -0.55, 0.905, -0.28, bench);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) box(0.08, 0.05, 0.01, mats.plasticWhite, -0.69 + k * 0.093, 0.95 + r * 0.068, -0.185, bench, { cast: false });
    // Arbeitsleuchte
    cyl(0.07, 0.08, 0.02, mats.plasticBlack, -0.25, 0.915, -0.3, bench, { seg: 14 });
    const arm = cyl(0.01, 0.01, 0.5, mats.plasticBlack, -0.25, 1.15, -0.25, bench, { seg: 8 });
    arm.rotation.x = 0.25;
    cyl(0.03, 0.07, 0.08, mats.plasticBlack, -0.25, 1.38, -0.12, bench, { seg: 14, rx: 0.6 });
    cyl(0.055, 0.055, 0.005, lampWarm, -0.25, 1.345, -0.095, bench, { seg: 14, rx: 0.6, cast: false });
  }
  const pb = pegboard(mats, 2.2, 0.9);
  pb.position.set(47.4, 1.55, maxZ - 0.12);
  pb.rotation.y = Math.PI;
  shell.add(pb);
  // Wandregal mit Kisten und LED-Leiste darunter
  box(2.4, 0.03, 0.34, mats.metalDark, 47.4, 2.25, maxZ - 0.27, shell);
  for (const sx of [-1.1, 1.1]) box(0.03, 0.2, 0.3, mats.metalDark, 47.4 + sx, 2.15, maxZ - 0.25, shell);
  {
    const rnd = seeded(808);
    let x = 46.3;
    while (x < 48.4) {
      const bw = 0.22 + rnd() * 0.22;
      const bh = 0.14 + rnd() * 0.2;
      boxOn(bw, bh, 0.28, rnd() > 0.45 ? mats.cardboard : mats.plasticBlack, x + bw / 2, 2.265, maxZ - 0.27, shell);
      x += bw + 0.05;
    }
  }
  box(2.2, 0.015, 0.03, ledWarm, 47.4, 2.225, maxZ - 0.36, shell, { cast: false, receive: false });
  const benchLight = new PointLight(0xffc27a, 7, 7, 1.4);
  benchLight.position.set(47.4, 2.0, 29.0);
  shell.add(benchLight);
  // Hocker
  cyl(0.18, 0.18, 0.05, mats.leather, 47.6, 0.62, 28.55, shell, { seg: 18 });
  cyl(0.025, 0.025, 0.6, mats.aluminum, 47.6, 0.3, 28.55, shell, { seg: 8 });
  cyl(0.2, 0.2, 0.02, mats.plasticBlack, 47.6, 0.02, 28.55, shell, { seg: 18 });
  place(toolCabinet(mats), shell, 49.3, 29.5, Math.PI, { w: 0.7, d: 0.46, collision });
  const benchExtras = dynamic('bench_extras');
  bench.add(benchExtras);
  const benchItemHolder = dynamic('bench_item');
  benchItemHolder.position.set(-0.05, 0.905, 0.1);
  bench.add(benchItemHolder);
  interaction.register({
    id: 'ug-bench',
    object: bench,
    name: 'Elektronische Arbeitsbank',
    prompt: 'Arbeitsbank benutzen',
    onInteract: () => bus.emit('ui:open-underground', { tab: 'bench' }),
    whileHolding: (heldId) => (isParcel(heldId) ? { prompt: 'Paket hier auspacken', run: () => unpackHeld(heldId) } : 'blocked'),
  });

  // ================================================================ Tresor (Nordostecke) – öffnet das Wallet
  const safe = group('ugSafe');
  place(safe, shell, 50.85, 29.45, Math.PI, { w: 0.8, d: 0.7, collision });
  boxOn(0.8, 1.2, 0.7, mats.metalDark, 0, 0, 0, safe);
  box(0.72, 1.1, 0.02, mats.steelGrey, 0, 0.6, 0.355, safe);
  cyl(0.07, 0.07, 0.03, mats.aluminum, 0.12, 0.72, 0.375, safe, { rx: Math.PI / 2, seg: 20 });
  for (let i = 0; i < 3; i++) box(0.03, 0.12, 0.03, mats.aluminum, -0.12 + i * 0.12, 0.5, 0.38, safe);
  box(0.13, 0.1, 0.012, mats.plasticBlack, -0.16, 0.78, 0.37, safe);
  box(0.1, 0.07, 0.004, keypadBlue, -0.16, 0.78, 0.378, safe, { cast: false });
  interaction.register({
    id: 'ug-safe',
    object: safe,
    name: 'Tresor',
    prompt: 'Tresor öffnen (Wallet & Protokoll)',
    secondary: { prompt: 'Protokoll', run: () => bus.emit('ui:open-underground', { tab: 'log' }) },
    onInteract: () => bus.emit('ui:open-underground', { tab: 'wallet' }),
  });

  // ================================================================ Lagerbereich (Südwand)
  const storage = group('ugStorage');
  shell.add(storage);
  collision.add(45.15, 49.55, minZ + 0.1, 22.66, 'shelves');
  const shelfHolder = dynamic('shelves');
  storage.add(shelfHolder);
  const stockHolder = dynamic('stock');
  storage.add(stockHolder);
  box(4.4, 1.9, 0.5, HIT, 47.35, 0.95, 22.38, storage, { cast: false, receive: false });
  interaction.register({
    id: 'ug-storage',
    object: storage,
    name: () => `Kellerlager (${st().underground.stock.length}/${capacity(st().underground)})`,
    prompt: 'Lagerbestand ansehen',
    onInteract: () => bus.emit('ui:open-underground', { tab: 'storage' }),
    whileHolding: (heldId) => (isParcel(heldId) ? { prompt: 'Paket auspacken und einlagern', run: () => unpackHeld(heldId) } : 'blocked'),
  });
  // Kisten mit gebrauchtem IT-Equipment (Südostecke)
  {
    const label = screenMaterial(labelTexture(['IT-Equipment', '(gebraucht)'], { w: 512, h: 200, bg: '#c49a68', fg: '#2a1d10', accent: '', font: 56 }));
    const crate = (x: number, y: number, z: number, w: number, hh: number, d: number, ry: number, lab: boolean) => {
      const g = group('crateDecor');
      boxOn(w, hh, d, mats.cardboard, 0, 0, 0, g);
      box(0.08, 0.004, d + 0.004, mats.plasticGrey, 0, hh + 0.001, 0, g, { cast: false });
      if (lab) mesh(new PlaneGeometry(w * 0.7, hh * 0.45), label, 0, hh * 0.5, d / 2 + 0.003, g, { cast: false });
      g.position.set(x, y, z);
      g.rotation.y = ry;
      shell.add(g);
    };
    crate(50.6, 0, 22.55, 0.7, 0.45, 0.5, 0, true);
    crate(51.4, 0, 22.5, 0.55, 0.38, 0.45, -0.1, false);
    crate(50.65, 0.45, 22.55, 0.55, 0.32, 0.42, 0.12, true);
    boxOn(0.6, 0.3, 0.4, mats.plasticBlack, 51.45, 0.38, 22.5, shell);
    collision.add(50.2, 51.85, minZ + 0.1, 22.85, 'crates');
  }

  // ================================================================ Alarmleuchte (Westwand neben der Treppe)
  const beacon = dynamic('beacon');
  shell.add(beacon);
  beacon.position.set(minX + 0.16, 2.55, 25.9);
  cyl(0.07, 0.08, 0.05, mats.plasticBlack, 0, 0, 0, beacon, { seg: 14 });
  const dome = cyl(0.06, 0.06, 0.1, beaconMat, 0, 0.075, 0, beacon, { seg: 14, cast: false });
  let alarm = false;
  ctx.updaters.push((_dt, t, p) => {
    const on = alarm && Math.sin(t * 8) > 0;
    beaconMat.emissiveIntensity = alarm ? (on ? 3 : 0.3) : 0;
    neonLight.color.setHex(on ? 0xff3030 : 0xa45cff);
    dome.rotation.y = t * 4;
    const inside = p.x > CELLAR.minX && p.x < CELLAR.maxX && p.z > CELLAR.minZ && p.z < CELLAR.maxZ;
    if (ready && inside !== wasInside) cullBuilding(inside);
    // Versiegelt, während der Spieler unten ist: hinausbegleiten
    if (ready && inside) {
      const s = st();
      if (s.underground.owned && isClosed(s.underground, s.time.day) && !escorted) {
        escorted = true;
        bus.emit('player:teleport', CELLAR_EXIT);
        notify('Die Ermittler haben dich aus dem Keller begleitet. Die Tür ist versiegelt.', 'error', 'Razzia');
      }
    }
  });
  let escorted = false;

  // Leistung: Im Keller liegt das Firmengebäude „hinter“ den Kellerwänden und würde komplett mitgezeichnet.
  // Solange der Spieler unten ist, wird es über die Layer-Maske ausgeblendet (nicht über visible, damit die
  // Sichtbarkeitslogik anderer Räume unberührt bleibt; Lichter bleiben – sonst würden Shader neu kompiliert).
  let wasInside = false;
  let outside: Object3D[] = [];
  const collectOutside = () => {
    outside = ctx.scene.children.filter((o) => {
      if (o === shell || (o as { isLight?: boolean }).isLight || (o as { isCamera?: boolean }).isCamera) return false;
      if (String(o.userData.interactableId ?? '').startsWith('item:')) return false; // tragbare Gegenstände
      if (o.renderOrder >= 998) return false; // Auswahlrahmen, Ablagemarkierung
      return true;
    });
  };
  const cullBuilding = (inside: boolean) => {
    wasInside = inside;
    for (const root of outside)
      root.traverse((o) => {
        if ((o as { isLight?: boolean }).isLight) return;
        // ursprüngliche Layer merken (Inneneinrichtung liegt auf eigenem Layer, siehe World.INTERIOR_LAYER)
        if (inside) {
          o.userData.cellarLayers = o.layers.mask;
          o.layers.mask = 0;
        } else o.layers.mask = (o.userData.cellarLayers as number | undefined) ?? 1;
      });
  };

  // ================================================================ Pakete (Item-System)
  const parcels = new Set<string>();
  const isParcel = (id: string): boolean => st().underground.parcels.some((p) => p.id === id);
  const unpackHeld = (id: string): void => {
    const err = unpackParcel(id);
    if (err) return notify(err, 'warning', 'Nicht möglich');
    items.consume(id);
    parcels.delete(id);
  };
  const parcelModel = (number: string, n: number): Group => {
    const g = group('ugParcel');
    boxOn(0.44, 0.3, 0.34, mats.cardboard, 0, 0, 0, g);
    box(0.08, 0.004, 0.344, mats.plasticBlack, 0, 0.301, 0, g, { cast: false });
    mesh(new PlaneGeometry(0.26, 0.09), screenMaterial(labelTexture([`PAKET ${number}`, `${n} Teil(e) · ohne Absender`], { w: 512, h: 176, bg: '#f2efe6', fg: '#1d1d1d', accent: '#7a3cff', font: 40 })), 0, 0.16, 0.172, g, { cast: false });
    return g;
  };
  const syncParcels = () => {
    const s = st();
    const wanted = new Map(s.underground.parcels.map((p) => [p.id, p]));
    for (const id of [...parcels]) {
      if (!wanted.has(id)) {
        items.unregister(id);
        parcels.delete(id);
      }
    }
    for (const p of wanted.values()) {
      if (parcels.has(p.id) || items.has(p.id)) continue;
      const obj = parcelModel(p.orderNumber, p.items.length);
      const loc = s.items[p.id];
      if (loc?.loc === 'world') {
        obj.position.set(loc.x, loc.y, loc.z);
        obj.rotation.y = loc.ry;
      } else {
        const [x, z] = PARCEL_SPOTS[p.spot] ?? PARCEL_SPOTS[0];
        obj.position.set(x, 0, z);
      }
      ctx.scene.add(obj);
      items.register({
        id: p.id,
        name: `Paket ${p.orderNumber}`,
        object: obj,
        hold: { offset: [0, -0.36, -0.62], rotation: [0.1, 0, 0], size: 0.44 },
        inspect: () => {
          const cur = st().underground.parcels.find((x) => x.id === p.id);
          openInfo({
            title: `Paket ${p.orderNumber}`,
            subtitle: 'Lieferung vom Schattenmarkt',
            tag: 'Keller',
            sections: [
              { heading: 'Inhalt (laut Händler)', list: (cur?.items ?? []).map((i) => `${i.name}${i.stolen ? ' · als gestohlen gekennzeichnet' : ''}`) },
              { heading: 'Auspacken', text: 'Trage das Paket zur Arbeitsbank oder zum Lagerregal und packe es dort mit E aus – oder direkt hier.' },
            ],
            actions: [
              {
                label: 'Hier auspacken',
                primary: true,
                onClick: () => {
                  const err = unpackParcel(p.id);
                  if (err) {
                    notify(err, 'warning', 'Nicht möglich');
                    return false;
                  }
                  items.consume(p.id);
                  parcels.delete(p.id);
                  return true;
                },
              },
            ],
          });
        },
      });
      parcels.add(p.id);
    }
  };

  // ================================================================ Laufzeit-Inhalte
  const SCREENS_LOW: ScreenArt[] = ['code', 'lock', 'globe', 'stats'];
  const SCREENS_HIGH: ScreenArt[] = ['map', 'code'];
  const ugMonitor = (art: ScreenArt, w: number): Group => {
    const g = group('ugMonitor');
    const sh = w * 0.5625;
    box(0.2, 0.012, 0.15, mats.plasticBlack, 0, 0.006, -0.02, g);
    box(0.04, 0.2, 0.025, mats.plasticBlack, 0, 0.11, -0.06, g);
    box(w, sh + 0.03, 0.03, mats.plasticBlack, 0, 0.2 + sh / 2, -0.035, g);
    mesh(new PlaneGeometry(w - 0.025, sh - 0.01), screenArt(art), 0, 0.2 + sh / 2, -0.019, g, { cast: false, receive: false });
    return g;
  };
  const buildMonitors = (n: number) => {
    monitorHolder.clear();
    const lower = Math.min(4, n);
    const upper = n - lower;
    const w = 0.56;
    for (let i = 0; i < lower; i++) {
      const x = (i - (lower - 1) / 2) * 0.58;
      const mon = ugMonitor(SCREENS_LOW[i], w);
      mon.position.set(x, 0.75, -0.18 + Math.abs(x) * 0.14);
      mon.rotation.y = -x * 0.38;
      monitorHolder.add(mon);
    }
    if (upper > 0) {
      // obere Reihe an einem Monitorarm (ohne Standfuß)
      box(0.06, 0.9, 0.06, mats.metalDark, 0, 1.2, -0.37, monitorHolder);
      box(1.3, 0.04, 0.04, mats.metalDark, 0, 1.55, -0.35, monitorHolder);
      for (let i = 0; i < upper; i++) {
        const x = (i - (upper - 1) / 2) * 0.62;
        const mon = ugMonitor(SCREENS_HIGH[i] ?? 'code', 0.6);
        mon.position.set(x, 1.12, -0.3 + Math.abs(x) * 0.1);
        mon.rotation.y = -x * 0.3;
        mon.children.slice(0, 2).forEach((ch) => (ch.visible = false));
        monitorHolder.add(mon);
      }
    }
  };
  const buildTowers = (n: number) => {
    towerHolder.clear();
    // erster Rechner neben dem Tisch (Glasseite mit RGB-Lüftern zum Raum), weitere unter dem Tisch
    for (let i = 0; i < n; i++) {
      const t = pcTower(mats, { glass: true, h: 0.5 });
      if (i === 0) {
        t.position.set(1.42, 0, -0.12);
        t.rotation.y = -Math.PI / 2;
      } else t.position.set(-0.95 + (i - 1) * 0.26, 0, -0.12);
      towerHolder.add(t);
    }
  };
  // Sicherheitsgeräte als Einschübe in der Front des Racks (je Abschirmungsstufe einer)
  const buildSecurity = (lvl: number) => {
    secHolder.clear();
    for (let i = 0; i < lvl; i++) {
      box(0.44, 0.06, 0.02, i === 2 ? mats.serverMesh : mats.serverFront, 0, 1.58 - i * 0.09, 0.44, secHolder);
      box(0.2, 0.008, 0.004, i % 2 ? mats.ledBlinkB : mats.ledBlinkA, -0.08, 1.58 - i * 0.09, 0.452, secHolder, { cast: false });
    }
  };
  const buildBenchExtras = (lvl: number) => {
    benchExtras.clear();
    if (lvl >= 2) {
      // Mikroskop und Lötstation
      cyl(0.08, 0.1, 0.02, mats.plasticBlack, -0.95, 0.915, 0.15, benchExtras, { seg: 16 });
      cyl(0.015, 0.015, 0.3, mats.metalLight, -0.95, 1.06, 0.1, benchExtras, { seg: 8 });
      cyl(0.03, 0.025, 0.12, mats.plasticBlack, -0.95, 1.17, 0.17, benchExtras, { seg: 12, rx: 0.5 });
      boxOn(0.18, 0.09, 0.14, mats.redTool, 0.25, 0.905, -0.25, benchExtras);
    }
    if (lvl >= 3) {
      // Lupenleuchte
      cyl(0.012, 0.012, 0.55, mats.metalLight, 1.05, 1.18, -0.3, benchExtras, { seg: 8 });
      cyl(0.11, 0.11, 0.03, mats.plasticWhite, 0.9, 1.45, -0.15, benchExtras, { seg: 20 });
      cyl(0.09, 0.09, 0.005, lampWarm, 0.9, 1.43, -0.15, benchExtras, { seg: 20, cast: false });
    }
  };
  const shelfX = [45.9, 47.35, 48.8];
  const buildShelves = (lvl: number, stock: UgItem[]) => {
    shelfHolder.clear();
    stockHolder.clear();
    const xs = shelfX.slice(0, Math.max(1, lvl));
    for (const x of xs) {
      const sh = group('ugShelf');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.035, 1.9, 0.035, mats.steelGrey, sx * 0.58, 0.95, sz * 0.23, sh);
      for (let b = 0; b < 4; b++) box(1.2, 0.025, 0.5, mats.metalLight, 0, 0.1 + b * 0.583, 0, sh);
      // violette LED-Leisten an den vorderen Holmen
      for (const sx of [-0.565, 0.565]) box(0.012, 1.85, 0.012, neonPurple, sx, 0.95, 0.25, sh as Group, { cast: false, receive: false });
      sh.position.set(x, 0, 22.38);
      shelfHolder.add(sh);
    }
    // Füllstand: je Gegenstand ein Karton (bzw. Gerät) auf den Böden
    const perBoard = 4;
    stock.slice(0, xs.length * 4 * perBoard).forEach((it, i) => {
      const shelf = Math.floor(i / (4 * perBoard));
      const board = Math.floor((i % (4 * perBoard)) / perBoard);
      const slot = i % perBoard;
      const x = xs[shelf] - 0.42 + slot * 0.28;
      const y = 0.1 + board * 0.583 + 0.0125;
      let obj: Group;
      if (it.kind === 'desktop') obj = deviceModel(mats, 'desktop');
      else if (it.kind === 'laptop') obj = deviceModel(mats, 'laptop');
      else obj = productBox(mats, 0.2, it.kind === 'phone' ? 0.06 : 0.1, 0.16);
      obj.scale.setScalar(it.kind === 'desktop' ? 0.55 : 1);
      obj.position.set(x, y, 22.4);
      obj.rotation.y = it.kind === 'desktop' ? Math.PI / 2 : 0;
      if (it.stolen) box(0.05, 0.05, 0.004, mats.ledRed, 0, 0.05, 0.081, obj, { cast: false });
      stockHolder.add(obj);
    });
  };
  const buildBenchItem = (it: UgItem | undefined) => {
    benchItemHolder.clear();
    if (!it) return;
    let obj: Group;
    if (it.kind === 'desktop') {
      obj = deviceModel(mats, 'desktop');
      obj.rotation.y = Math.PI / 2;
    } else if (it.kind === 'laptop') obj = deviceModel(mats, 'laptop');
    else if (it.kind === 'phone') {
      obj = group('phone');
      boxOn(0.075, 0.009, 0.155, mats.plasticBlack, 0, 0, 0, obj);
      const screen: Material = it.defects.includes('display') ? mats.screenOff : screenMaterial(labelTexture(['12:34'], { w: 128, h: 256, bg: '#101a2c', fg: '#cfe0ff', accent: '', font: 34, align: 'center' }));
      mesh(new PlaneGeometry(0.068, 0.145), screen, 0, 0.0095, 0, obj, { rx: -Math.PI / 2, cast: false });
    } else obj = productBox(mats, 0.18, 0.08, 0.14);
    benchItemHolder.add(obj);
  };

  // ================================================================ Abgleich mit dem Spielstand
  let ready = false;
  let key = '';
  const sync = (force = false) => {
    if (!ready) return;
    const s = st();
    const u = s.underground;
    const closed = u.owned && isClosed(u, s.time.day);
    alarm = u.owned && (!!u.risk.investigation || closed);
    if (!closed) escorted = false;
    const onBench = u.stock.find((x) => x.id === u.benchItem);
    const k = JSON.stringify([
      u.owned,
      closed,
      u.upgrades,
      u.stock.map((x) => x.id + x.kind + (x.stolen ? 1 : 0)),
      onBench ? [onBench.id, onBench.kind, onBench.defects.includes('display')] : null,
      u.parcels.map((p) => p.id),
    ]);
    if (k === key && !force) return;
    key = k;
    shell.visible = u.owned;
    signLocked.visible = !u.owned;
    signOpen.visible = u.owned;
    seal.visible = closed;
    buildMonitors(monitorCount(u));
    buildTowers(level(u, 'rig'));
    buildSecurity(level(u, 'security'));
    buildBenchExtras(level(u, 'bench'));
    buildShelves(level(u, 'storage'), u.stock);
    buildBenchItem(onBench);
    syncParcels();
    interaction.forceRefresh();
  };
  // Wallet-Anzeige nur bei Änderung neu zeichnen
  let walletKey = '';
  const syncWallet = () => {
    const s = st();
    const rate = rateFor(s.time.day);
    const k = `${s.underground.wallet}|${rate}`;
    if (k === walletKey) return;
    walletKey = k;
    drawWallet(s.underground.wallet, rate);
  };

  /** Vorlagen für Godot: jede Variante als benannte Gruppe (Lage relativ zum jeweiligen Einbauplatz wie im Spiel) */
  const exportParts = (): Group => {
    const out = group('kellerTeile');
    const add = (name: string, g: Object3D) => {
      g.name = name;
      out.add(g);
    };
    for (const art of SCREENS_LOW) add(`monitor_low_${art}`, ugMonitor(art, 0.56));
    for (const art of ['map', 'code'] as ScreenArt[]) {
      const m = ugMonitor(art, 0.6);
      m.children.slice(0, 2).forEach((ch) => m.remove(ch));
      add(`monitor_high_${art}`, m);
    }
    const arm = group('arm');
    box(0.06, 0.9, 0.06, mats.metalDark, 0, 1.2, -0.37, arm);
    box(1.3, 0.04, 0.04, mats.metalDark, 0, 1.55, -0.35, arm);
    add('monitor_arm', arm);
    add('tower', pcTower(mats, { glass: true, h: 0.5 }));
    for (let i = 0; i < 3; i++) {
      const g = group('sec');
      box(0.44, 0.06, 0.02, i === 2 ? mats.serverMesh : mats.serverFront, 0, 1.58 - i * 0.09, 0.44, g);
      box(0.2, 0.008, 0.004, i % 2 ? mats.ledBlinkB : mats.ledBlinkA, -0.08, 1.58 - i * 0.09, 0.452, g, { cast: false });
      add(`security_${i}`, g);
    }
    // Arbeitsbank: Stufe 2 und 3 nacheinander bauen und kopieren (danach baut sync den echten Stand neu)
    buildBenchExtras(2);
    const lv2 = benchExtras.clone(true);
    buildBenchExtras(3);
    const lv3 = benchExtras.clone(true);
    benchExtras.clear();
    add('bench_lvl2', lv2);
    add('bench_lvl3', lv3);
    buildShelves(1, []);
    add('shelf', shelfHolder.children[0].clone(true));
    shelfHolder.clear();
    const dsk = deviceModel(mats, 'desktop');
    dsk.scale.setScalar(0.55);
    dsk.rotation.y = Math.PI / 2;
    const wrapD = group('w');
    wrapD.add(dsk);
    add('stock_desktop', wrapD);
    add('stock_laptop', deviceModel(mats, 'laptop'));
    add('stock_box', productBox(mats, 0.2, 0.1, 0.16));
    add('stock_phone', productBox(mats, 0.2, 0.06, 0.16));
    const mark = group('mark');
    box(0.05, 0.05, 0.004, mats.ledRed, 0, 0.05, 0.081, mark, { cast: false });
    add('stolen_mark', mark);
    const bd = deviceModel(mats, 'desktop');
    bd.rotation.y = Math.PI / 2;
    const wrapB = group('w');
    wrapB.add(bd);
    add('bench_desktop', wrapB);
    add('bench_laptop', deviceModel(mats, 'laptop'));
    add('bench_box', productBox(mats, 0.18, 0.08, 0.14));
    const ph = group('phone');
    boxOn(0.075, 0.009, 0.155, mats.plasticBlack, 0, 0, 0, ph);
    mesh(new PlaneGeometry(0.068, 0.145), mats.screenOff, 0, 0.0095, 0, ph, { rx: -Math.PI / 2, cast: false });
    add('bench_phone', ph);
    const pc = group('parcel');
    boxOn(0.44, 0.3, 0.34, mats.cardboard, 0, 0, 0, pc);
    box(0.08, 0.004, 0.344, mats.plasticBlack, 0, 0.301, 0, pc, { cast: false });
    add('parcel', pc);
    return out;
  };

  return {
    exportParts,
    roots: [door, shell],
    activate: () => {
      ready = true;
      collectOutside();
      sync(true);
      syncWallet();
      gameStore.subscribe(() => {
        sync();
        syncWallet();
      });
    },
  };
}

/** Info-Panel des Kellerrouters: simuliertes Netz, Abschirmung, Ermittlungsdruck */
function openRouterInfo(): void {
  const s = st();
  const u = s.underground;
  const sec = level(u, 'security');
  openInfo({
    title: 'Serverrack & Kellernetz',
    subtitle: 'Eigenes, vollständig simuliertes Netz – keine Verbindung zu echten Systemen',
    tag: 'Keller',
    sections: [
      {
        heading: 'Netz 10.66.0.0/24 (simuliert)',
        rows: [
          { label: 'Router', value: '10.66.0.1 · NAT, eigener Uplink' },
          { label: 'Kellerrechner', value: `10.66.0.10 · ${u.rig.length} Erweiterung(en)` },
          { label: 'Arbeitsbank-Diagnose', value: '10.66.0.20' },
          { label: 'Abschirmung', value: `Stufe ${sec}`, status: sec >= 2 ? 'ok' : sec === 1 ? 'warn' : 'muted' },
        ],
      },
      {
        heading: 'Lage',
        rows: [
          { label: 'Ermittlungsdruck', value: `${Math.round(u.risk.heat)} % (${heatLabel(u.risk.heat)})`, status: u.risk.heat >= 50 ? 'error' : u.risk.heat >= 25 ? 'warn' : 'ok' },
          { label: 'Ermittlungen', value: u.risk.investigation ? `laufen bis etwa Tag ${u.risk.investigation.until}` : 'keine bekannt', status: u.risk.investigation ? 'error' : 'ok' },
          { label: 'Razzien bisher', value: String(u.risk.raids) },
        ],
      },
    ],
    learn: {
      topic: 'Netzwerksegmentierung',
      text: 'Getrennte Netze (eigener Router, eigenes Subnetz) begrenzen, was ein Vorfall in einem Bereich in einem anderen anrichten kann. In echten Firmen trennt man so z. B. Gäste-WLAN, Produktion und Verwaltung.',
    },
    // Erst das Panel schließen (zurück ins Spiel), dann den Schattenmarkt öffnen
    actions: [{ label: 'Abschirmung ausbauen', onClick: () => (window.setTimeout(() => bus.emit('ui:open-underground', { tab: 'upgrades' }), 0), true) }],
  });
}
