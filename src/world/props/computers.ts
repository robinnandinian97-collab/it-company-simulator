import { Group, type Mesh, PlaneGeometry, SphereGeometry } from 'three';
import type { Materials } from '../materials';
import { screenMaterial } from '../materials';
import { box, boxOn, cyl, group, mesh } from '../helpers';
import { screenTexture, type ScreenKind } from '../screens';
import { canvasTexture } from '../textures';
import { caseFan, grilleMaterial, meshFrontMaterial, usbPort } from './parts';

/** Computer, Peripherie und Bürogeräte. Ursprung = Unterseite, Vorderseite = +Z. */

/**
 * Flachbildschirm: schmaler Rahmen, Standfuß mit Gelenk, Rückgehäuse mit VESA-Wölbung, Betriebs-LED.
 * Die Bildfläche liegt knapp vor dem Rahmen (Rückgabe `screen` für austauschbare Inhalte).
 */
export function monitor(m: Materials, screen: ScreenKind | null, width = 0.6): { group: Group; screen: Mesh } {
  const g = group('monitor');
  const sw = width - 0.02;
  const sh = sw * 0.5625;
  const cy = 0.17 + sh / 2 + 0.065;
  // Standfuß: flache Platte, Säule, Gelenk
  box(0.24, 0.01, 0.18, m.metalDark, 0, 0.005, -0.03, g);
  box(0.2, 0.004, 0.14, m.plasticBlack, 0, 0.011, -0.03, g, { cast: false });
  box(0.05, 0.3, 0.022, m.metalDark, 0, 0.165, -0.085, g);
  box(0.07, 0.06, 0.03, m.plasticBlack, 0, cy - 0.02, -0.07, g);
  // Rückgehäuse (Wölbung) und dünner Rahmen
  box(width * 0.62, sh * 0.6, 0.03, m.plasticBlack, 0, cy, -0.058, g);
  box(width, sh + 0.024, 0.016, m.plasticBlack, 0, cy, -0.035, g);
  box(width - 0.006, 0.016, 0.004, m.plasticGrey, 0, cy - sh / 2 - 0.004, -0.026, g, { cast: false });
  box(0.006, 0.003, 0.002, m.ledWhite, width / 2 - 0.03, cy - sh / 2 - 0.006, -0.0255, g, { cast: false });
  const scr = mesh(new PlaneGeometry(sw, sh), screen ? screenMaterial(screenTexture(screen)) : m.screenOff, 0, cy + 0.004, -0.0265, g, { cast: false, receive: false });
  return { group: g, screen: scr };
}

export function keyboard(m: Materials): Group {
  const g = group('keyboard');
  // leicht keilförmig: hinten höher (Füße)
  box(0.44, 0.014, 0.14, m.plasticBlack, 0, 0.009, 0, g);
  box(0.44, 0.006, 0.02, m.plasticBlack, 0, 0.003, -0.06, g, { cast: false });
  const top = mesh(new PlaneGeometry(0.43, 0.13), m.keyboard, 0, 0.0165, 0, g, { rx: -Math.PI / 2, cast: false });
  top.rotation.x = -Math.PI / 2 + 0.03;
  return g;
}

const mouseGeo = new SphereGeometry(1, 18, 12);
export function computerMouse(m: Materials): Group {
  const g = group('mouse');
  const body = mesh(mouseGeo, m.plasticBlack, 0, 0.012, 0, g);
  body.scale.set(0.032, 0.019, 0.058);
  // Tastentrennung + Mausrad
  box(0.0015, 0.003, 0.03, m.plasticGrey, 0, 0.029, -0.022, g, { cast: false });
  cyl(0.005, 0.005, 0.004, m.plasticGrey, 0, 0.029, -0.02, g, { rz: Math.PI / 2, seg: 10, cast: false });
  // Mauspad mit Stoffkante
  box(0.25, 0.003, 0.21, m.fabricDark, 0, 0.0015, 0, g, { cast: false });
  return g;
}

/**
 * PC-Tower mit Mesh-Front, Front-I/O und Glasseite (Glas auf lokal +X). Hinter dem Glas sind
 * Mainboard, Grafikkarte mit Lichtleiste, RAM, CPU-Kühler und drehende RGB-Lüfter zu sehen.
 */
export function pcTower(m: Materials, opts: { glass?: boolean; h?: number; color?: 'black' | 'white' } = {}): Group {
  const { glass = true, h = 0.46 } = opts;
  const g = group('pcTower');
  const body = opts.color === 'white' ? m.plasticWhite : m.plasticBlack;
  const w = 0.21;
  const d = 0.45;
  // Gehäuse: Boden, Deckel, Rückwand, geschlossene linke Seite
  box(w, 0.012, d, body, 0, 0.006, 0, g);
  box(w, 0.012, d, body, 0, h - 0.006, 0, g);
  box(0.006, h, d, body, -w / 2 + 0.003, h / 2, 0, g);
  box(w, h, 0.006, m.metalDark, 0, h / 2, -d / 2 + 0.003, g);
  if (!glass) box(0.006, h, d, body, w / 2 - 0.003, h / 2, 0, g);
  // Front: Rahmen + Lochblech + I/O-Leiste oben
  box(w, h, 0.012, body, 0, h / 2, d / 2 - 0.006, g);
  box(w - 0.03, h - 0.07, 0.002, meshFrontMaterial(), 0, h / 2 - 0.015, d / 2 + 0.0012, g, { cast: false });
  const top = h - 0.022;
  cyl(0.008, 0.008, 0.004, m.metalLight, -0.06, top, d / 2 + 0.002, g, { rx: Math.PI / 2, seg: 16, cast: false });
  cyl(0.0095, 0.0095, 0.002, m.ledBlue, -0.06, top, d / 2 + 0.0005, g, { rx: Math.PI / 2, seg: 16, cast: false });
  usbPort(m, g, -0.02, top, d / 2 + 0.002);
  usbPort(m, g, 0.0, top, d / 2 + 0.002);
  box(0.008, 0.008, 0.004, m.plasticBlack, 0.025, top, d / 2 + 0.002, g, { cast: false });
  box(0.004, 0.004, 0.003, m.ledBlinkD, 0.05, top, d / 2 + 0.002, g, { cast: false });
  // Gummifüße
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.03, 0.01, 0.03, m.rubber, sx * 0.075, -0.004, sz * 0.18, g, { cast: false });
  if (glass) {
    // Glasseite mit dunklem Rahmen
    box(0.004, h - 0.03, d - 0.03, m.glass, w / 2 - 0.002, h / 2, 0, g, { cast: false });
    box(0.006, 0.012, d, m.plasticBlack, w / 2 - 0.003, h - 0.012, 0, g, { cast: false });
    box(0.006, 0.012, d, m.plasticBlack, w / 2 - 0.003, 0.012, 0, g, { cast: false });
    // Innenleben: Mainboard an der linken Wand, Netzteilabdeckung unten
    box(0.003, 0.3, 0.25, m.pcbDark, -w / 2 + 0.01, h - 0.18, -0.06, g, { cast: false });
    box(w - 0.012, 0.09, d - 0.02, m.metalDark, 0, 0.06, 0, g, { cast: false });
    box(0.002, 0.01, 0.2, m.rgbGlow, w / 2 - 0.05, 0.106, 0.0, g, { cast: false });
    // CPU-Turmkühler mit Lüfter
    box(0.07, 0.12, 0.05, m.aluminum, -w / 2 + 0.05, h - 0.14, -0.07, g, { cast: false });
    const cf = caseFan(m, 0.09, { rgb: true, spin: 9, depth: 0.02 });
    cf.rotation.y = 0;
    cf.position.set(-w / 2 + 0.05, h - 0.14, -0.035);
    g.add(cf);
    // RAM mit Lichtleiste
    for (let i = 0; i < 2; i++) {
      box(0.03, 0.12, 0.006, m.metalDark, -w / 2 + 0.025, h - 0.14, 0.0 + i * 0.012, g, { cast: false });
      box(0.004, 0.11, 0.006, m.rgbGlow, -w / 2 + 0.042, h - 0.14, 0.0 + i * 0.012, g, { cast: false });
    }
    // Grafikkarte quer mit Backplate und Schriftzug-Leiste
    box(0.11, 0.04, 0.27, m.plasticBlack, -w / 2 + 0.065, h - 0.27, -0.05, g, { cast: false });
    box(0.004, 0.035, 0.26, m.metalDark, -w / 2 + 0.122, h - 0.27, -0.05, g, { cast: false });
    box(0.002, 0.006, 0.12, m.rgbGlow, -w / 2 + 0.125, h - 0.255, -0.02, g, { cast: false });
    // Front-Lüfter (hinter dem Mesh, durch das Glas sichtbar) + Hecklüfter
    for (let i = 0; i < 2; i++) {
      const f = caseFan(m, 0.12, { rgb: true, spin: 7 });
      f.position.set(0, h * 0.42 + i * 0.13, d / 2 - 0.03);
      g.add(f);
    }
    const rear = caseFan(m, 0.12, { rgb: true, spin: 6 });
    rear.position.set(-0.01, h - 0.11, -d / 2 + 0.025);
    g.add(rear);
  }
  return g;
}

export function laptop(m: Materials, screen: ScreenKind = 'laptop'): Group {
  const g = group('laptop');
  box(0.34, 0.016, 0.24, m.aluminum, 0, 0.008, 0, g);
  mesh(new PlaneGeometry(0.3, 0.12), m.keyboard, 0, 0.0163, -0.03, g, { rx: -Math.PI / 2, cast: false });
  // Touchpad und Lautsprecherschlitze
  box(0.1, 0.0008, 0.06, m.metalLight, 0, 0.0164, 0.075, g, { cast: false });
  for (const sx of [-1, 1]) box(0.012, 0.0006, 0.1, m.plasticGrey, sx * 0.158, 0.0163, -0.03, g, { cast: false });
  // Scharnier
  cyl(0.006, 0.006, 0.26, m.metalDark, 0, 0.016, -0.118, g, { rz: Math.PI / 2, seg: 10, cast: false });
  const lid = group();
  lid.position.set(0, 0.018, -0.12);
  lid.rotation.x = -0.32;
  box(0.34, 0.23, 0.006, m.aluminum, 0, 0.115, -0.001, lid);
  box(0.332, 0.222, 0.002, m.plasticBlack, 0, 0.115, 0.003, lid, { cast: false });
  box(0.004, 0.004, 0.002, m.plasticGrey, 0, 0.222, 0.0045, lid, { cast: false });
  mesh(new PlaneGeometry(0.31, 0.19), screenMaterial(screenTexture(screen)), 0, 0.118, 0.0043, lid, { cast: false });
  g.add(lid);
  return g;
}

/** Smartphone (liegend, Display nach oben). on = Bildschirm an */
export function smartphone(m: Materials, on = false): Group {
  const g = group('phone');
  box(0.072, 0.008, 0.15, m.plasticGloss, 0, 0.004, 0, g);
  box(0.074, 0.006, 0.152, m.metalDark, 0, 0.004, 0, g, { cast: false });
  mesh(new PlaneGeometry(0.066, 0.142), on ? (phoneMat ??= screenMaterial(phoneScreen())) : m.screenOff, 0, 0.0082, 0, g, { rx: -Math.PI / 2, cast: false });
  return g;
}
let phoneMat: ReturnType<typeof screenMaterial> | null = null;
let phoneTex: ReturnType<typeof canvasTexture> | null = null;
function phoneScreen() {
  phoneTex ??= canvasTexture(128, 272, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#1d3b6e');
    g.addColorStop(1, '#5b2d73');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = '300 34px "Segoe UI", Arial';
    ctx.textAlign = 'center';
    ctx.fillText('09:41', w / 2, 70);
    ctx.font = '400 11px "Segoe UI", Arial';
    ctx.fillText('1 neue Nachricht', w / 2, 92);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.roundRect(10, 120, w - 20, 40, 8);
    ctx.fill();
  }, false);
  return phoneTex;
}

/** Multifunktionsdrucker auf Unterschrank */
export function printer(m: Materials): Group {
  const g = group('printer');
  box(0.62, 0.6, 0.55, m.plasticGrey, 0, 0.3, 0, g);
  // Papierkassetten mit Griffmulden und Füllstandsanzeige
  for (let i = 0; i < 2; i++) {
    box(0.58, 0.2, 0.01, m.plasticWhite, 0, 0.14 + i * 0.22, 0.276, g, { cast: false });
    box(0.16, 0.02, 0.012, m.plasticBlack, 0, 0.21 + i * 0.22, 0.282, g, { cast: false });
    box(0.03, 0.01, 0.004, m.ledGreen, 0.24, 0.21 + i * 0.22, 0.283, g, { cast: false });
  }
  box(0.58, 0.42, 0.52, m.plasticWhite, 0, 0.81, 0, g);
  box(0.58, 0.06, 0.48, m.plasticWhite, 0, 1.06, -0.02, g);
  box(0.56, 0.004, 0.44, m.plasticGrey, 0, 1.092, -0.02, g, { cast: false });
  // Ausgabefach mit gedruckten Seiten
  box(0.4, 0.01, 0.25, m.plasticBlack, 0, 0.87, 0.14, g);
  boxOn(0.21, 0.006, 0.28, m.paper, 0.0, 0.875, 0.14, g, { cast: false }).rotation.y = 0.04;
  box(0.5, 0.012, 0.02, m.plasticGrey, 0, 0.9, 0.262, g, { cast: false });
  // Bedienfeld mit Display
  box(0.16, 0.08, 0.02, m.plasticBlack, 0.18, 1.0, 0.27, g).rotation.x = -0.6;
  const display = canvasTexture(128, 64, (ctx) => {
    ctx.fillStyle = '#1b3550';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#9fd0ff';
    ctx.font = '600 16px "Segoe UI", Arial';
    ctx.fillText('PRN-01', 10, 26);
    ctx.font = '400 12px "Segoe UI", Arial';
    ctx.fillText('Bereit', 10, 48);
    ctx.fillStyle = '#30d158';
    ctx.fillRect(100, 38, 16, 12);
  }, false);
  mesh(new PlaneGeometry(0.13, 0.065), screenMaterial(display), 0.18, 1.003, 0.282, g, { rx: -0.6, cast: false });
  box(0.008, 0.008, 0.004, m.ledGreen, 0.27, 0.98, 0.285, g, { cast: false });
  // Lüftungsgitter seitlich
  box(0.004, 0.12, 0.2, grilleMaterial(), 0.291, 0.75, -0.1, g, { cast: false });
  return g;
}

export function coffeeMachine(m: Materials): Group {
  const g = group('coffeeMachine');
  box(0.3, 0.42, 0.4, m.plasticBlack, 0, 0.21, 0, g);
  box(0.28, 0.04, 0.38, m.aluminum, 0, 0.44, 0, g);
  box(0.2, 0.02, 0.12, m.aluminum, 0, 0.03, 0.16, g);
  // Abtropfgitter
  for (let i = -3; i <= 3; i++) box(0.18, 0.003, 0.006, m.plasticBlack, 0, 0.041, 0.16 + i * 0.015, g, { cast: false });
  box(0.08, 0.04, 0.04, m.aluminum, 0, 0.3, 0.2, g);
  cyl(0.035, 0.03, 0.08, m.plasticWhite, 0, 0.08, 0.17, g, { seg: 16 });
  box(0.12, 0.05, 0.005, m.ledBlue, 0, 0.38, 0.2, g, { cast: false });
  for (let i = 0; i < 3; i++) cyl(0.008, 0.008, 0.004, m.metalLight, -0.04 + i * 0.04, 0.34, 0.201, g, { rx: Math.PI / 2, seg: 12, cast: false });
  return g;
}

let wsCount = 0;
/** Arbeitsplatz-Set: Monitor(e), Tastatur, Maus, Tower unter dem Tisch, Kleinkram (Becher, Telefon, Notizblock). */
export function workstation(
  m: Materials,
  opts: { screens: (ScreenKind | null)[]; deskHeight?: number; tower?: boolean },
): { group: Group; screens: Mesh[] } {
  const g = group('workstation');
  const y = opts.deskHeight ?? 0.75;
  const screens: Mesh[] = [];
  const n = opts.screens.length;
  const k = wsCount++;
  opts.screens.forEach((kind, i) => {
    const mon = monitor(m, kind);
    const offset = (i - (n - 1) / 2) * 0.6;
    mon.group.position.set(offset, y, -0.22);
    if (n > 1) mon.group.rotation.y = -offset * 0.35;
    g.add(mon.group);
    screens.push(mon.screen);
  });
  const kb = keyboard(m);
  kb.position.set(0, y, 0.08);
  g.add(kb);
  const ms = computerMouse(m);
  ms.position.set(0.36, y, 0.1);
  g.add(ms);
  if (opts.tower !== false) {
    const tower = pcTower(m, { glass: k % 3 !== 2 });
    tower.position.set(0.55, 0, -0.1);
    g.add(tower);
  }
  // Kaffeebecher mit Henkel
  cyl(0.04, 0.035, 0.1, m.plasticWhite, -0.5, y + 0.05, 0.05, g, { seg: 16 });
  box(0.012, 0.05, 0.03, m.plasticWhite, -0.455, y + 0.055, 0.05, g, { cast: false });
  cyl(0.036, 0.036, 0.002, m.soil, -0.5, y + 0.092, 0.05, g, { seg: 16, cast: false });
  // Smartphone bzw. Notizblock mit Stift (abwechselnd)
  if (k % 2 === 0) {
    const ph = smartphone(m, k % 4 === 0);
    ph.position.set(-0.32, y, 0.12);
    ph.rotation.y = 0.25;
    g.add(ph);
  } else {
    boxOn(0.15, 0.008, 0.21, m.paper, -0.33, y, 0.1, g).rotation.y = -0.12;
    cyl(0.004, 0.004, 0.14, m.blueAccent, -0.3, y + 0.012, 0.1, g, { rx: Math.PI / 2, seg: 8, cast: false }).rotation.z = 0.3;
  }
  return { group: g, screens };
}

/** Papierstapel / Ordner auf dem Tisch */
export function paperStack(m: Materials): Group {
  const g = group('papers');
  boxOn(0.21, 0.03, 0.3, m.paper, 0, 0, 0, g);
  boxOn(0.23, 0.01, 0.31, m.blueAccent, 0.01, 0.03, 0.01, g).rotation.y = 0.1;
  return g;
}
