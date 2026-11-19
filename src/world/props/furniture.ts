import { CircleGeometry, Group, Mesh, PlaneGeometry, SphereGeometry } from 'three';
import type { Materials } from '../materials';
import { screenMaterial } from '../materials';
import { box, boxOn, cyl, group, mesh } from '../helpers';
import { canvasTexture, seeded } from '../textures';

/**
 * Möbel. Konvention: Ursprung = Bodenmitte, Benutzerseite zeigt nach lokal +Z.
 */

export function desk(m: Materials, w = 1.6, d = 0.8, top = m.deskTop): Group {
  const g = group('desk');
  box(w, 0.03, d, top, 0, 0.735, 0, g);
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.08);
    box(0.05, 0.7, 0.05, m.deskFrame, x, 0.37, 0, g);
    box(0.06, 0.03, d - 0.06, m.deskFrame, x, 0.015, 0, g);
    box(0.05, 0.04, d - 0.1, m.deskFrame, x, 0.7, 0, g);
  }
  box(w - 0.25, 0.32, 0.015, m.deskFrame, 0, 0.52, -d / 2 + 0.06, g);
  // Kabelkanal
  box(w - 0.4, 0.06, 0.12, m.metalDark, 0, 0.66, -d / 2 + 0.12, g, { cast: false });
  return g;
}

export function officeChair(m: Materials, fabric = m.fabricDark): Group {
  const g = group('chair');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leg = box(0.3, 0.03, 0.045, m.plasticBlack, Math.cos(a) * 0.15, 0.07, Math.sin(a) * 0.15, g);
    leg.rotation.y = -a;
    cyl(0.025, 0.025, 0.04, m.rubber, Math.cos(a) * 0.29, 0.03, Math.sin(a) * 0.29, g, { rx: Math.PI / 2, seg: 10 });
  }
  cyl(0.024, 0.024, 0.32, m.aluminum, 0, 0.25, 0, g, { seg: 12 });
  box(0.5, 0.07, 0.48, fabric, 0, 0.46, 0, g);
  box(0.36, 0.04, 0.3, m.plasticBlack, 0, 0.415, 0, g);
  // Rückenlehne
  box(0.05, 0.4, 0.03, m.plasticBlack, 0, 0.62, 0.26, g);
  const back = box(0.46, 0.56, 0.06, fabric, 0, 0.92, 0.28, g);
  back.rotation.x = -0.08;
  // Armlehnen
  for (const sx of [-1, 1]) {
    box(0.03, 0.2, 0.03, m.plasticBlack, sx * 0.24, 0.58, 0.02, g);
    box(0.06, 0.025, 0.24, m.plasticBlack, sx * 0.24, 0.69, 0.0, g);
  }
  return g;
}

export function plant(m: Materials, kind: 'snake' | 'bush' = 'snake', seed = 1): Group {
  const g = group('plant');
  const rnd = seeded(seed);
  cyl(0.17, 0.13, 0.42, m.potWhite, 0, 0.21, 0, g);
  cyl(0.155, 0.155, 0.02, m.soil, 0, 0.41, 0, g);
  if (kind === 'snake') {
    for (let i = 0; i < 13; i++) {
      const h = 0.45 + rnd() * 0.45;
      const leaf = box(0.07, h, 0.012, i % 3 ? m.leaf : m.leafDark, (rnd() - 0.5) * 0.16, 0.42 + h / 2, (rnd() - 0.5) * 0.16, g);
      leaf.rotation.y = rnd() * Math.PI;
      leaf.rotation.z = (rnd() - 0.5) * 0.35;
      leaf.rotation.x = (rnd() - 0.5) * 0.25;
    }
  } else {
    const geo = new SphereGeometry(1, 10, 8);
    for (let i = 0; i < 9; i++) {
      const s = 0.14 + rnd() * 0.1;
      const leaf = new Mesh(geo, i % 2 ? m.leaf : m.leafDark);
      leaf.scale.set(s, s * 1.1, s);
      leaf.position.set((rnd() - 0.5) * 0.3, 0.62 + rnd() * 0.45, (rnd() - 0.5) * 0.3);
      leaf.castShadow = true;
      g.add(leaf);
    }
    cyl(0.015, 0.02, 0.4, m.soil, 0, 0.6, 0, g, { seg: 6 });
  }
  return g;
}

export function bookshelf(m: Materials, w = 1.0, h = 1.9, d = 0.35): Group {
  const g = group('bookshelf');
  const rnd = seeded(Math.round(w * 100 + h * 10));
  for (const sx of [-1, 1]) box(0.025, h, d, m.deskTop, sx * (w / 2 - 0.0125), h / 2, 0, g);
  box(w, 0.02, d, m.deskTop, 0, h - 0.01, 0, g);
  box(w, 0.006, d, m.deskTop, 0, h / 2, -d / 2 + 0.003, g, { cast: false });
  const shelves = 5;
  const binderMats = [m.blueAccent, m.plasticBlack, m.plasticWhite, m.redTool, m.fabricGrey];
  for (let s = 0; s < shelves; s++) {
    const y = 0.04 + (s * (h - 0.08)) / shelves;
    box(w - 0.05, 0.02, d - 0.02, m.deskTop, 0, y, 0, g);
    if (s === 0) continue;
    let x = -w / 2 + 0.05;
    while (x < w / 2 - 0.12) {
      const bw = 0.05 + rnd() * 0.035;
      const bh = 0.24 + rnd() * 0.06;
      if (rnd() > 0.15) boxOn(bw, bh, d * 0.8, binderMats[Math.floor(rnd() * binderMats.length)], x + bw / 2, y + 0.01, 0, g);
      x += bw + 0.004;
    }
  }
  return g;
}

export function sofa(m: Materials, w = 2.0): Group {
  const g = group('sofa');
  const d = 0.85;
  box(w, 0.2, d, m.plasticBlack, 0, 0.15, 0, g);
  const cushions = Math.round(w / 0.7);
  for (let i = 0; i < cushions; i++) {
    const cw = (w - 0.3) / cushions;
    box(cw - 0.02, 0.14, d - 0.25, m.fabricBlue, -w / 2 + 0.15 + cw / 2 + i * cw, 0.32, 0.08, g);
  }
  box(w, 0.48, 0.2, m.fabricBlue, 0, 0.5, -d / 2 + 0.1, g);
  for (const sx of [-1, 1]) box(0.15, 0.4, d, m.fabricBlue, sx * (w / 2 - 0.075), 0.4, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.04, 0.05, 0.04, m.aluminum, sx * (w / 2 - 0.08), 0.025, sz * (d / 2 - 0.08), g);
  return g;
}

export function coffeeTable(m: Materials): Group {
  const g = group('coffeeTable');
  box(1.0, 0.03, 0.55, m.deskOak, 0, 0.42, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.03, 0.41, 0.03, m.deskFrame, sx * 0.45, 0.205, sz * 0.23, g);
  // Zeitschriften
  boxOn(0.21, 0.01, 0.29, m.paper, -0.2, 0.435, 0.05, g).rotation.y = 0.2;
  boxOn(0.21, 0.012, 0.29, m.blueAccent, -0.17, 0.445, 0.02, g).rotation.y = -0.15;
  return g;
}

export function sideboard(m: Materials, w = 1.4): Group {
  const g = group('sideboard');
  box(w, 0.8, 0.45, m.deskTop, 0, 0.42, 0, g);
  box(w + 0.02, 0.03, 0.47, m.deskOak, 0, 0.835, 0, g);
  for (let i = 0; i < 3; i++) box(0.12, 0.012, 0.012, m.aluminum, -w / 3 + (i * w) / 3, 0.65, 0.23, g);
  return g;
}

/** Empfangstheke: hohe Front zur Besucherseite (+Z), Arbeitsfläche dahinter (-Z). */
export function receptionCounter(m: Materials, w = 2.6): Group {
  const g = group('reception');
  box(w, 1.08, 0.08, m.wallAccent, 0, 0.54, 0.3, g);
  box(w + 0.1, 0.04, 0.42, m.deskOak, 0, 1.1, 0.24, g);
  box(w, 0.03, 0.75, m.deskTop, 0, 0.74, -0.1, g);
  for (const sx of [-1, 1]) box(0.08, 1.08, 0.8, m.wallAccent, sx * (w / 2 - 0.04), 0.54, -0.05, g);
  // LED-Lichtband
  box(w - 0.1, 0.015, 0.01, m.ledBlue, 0, 0.12, 0.345, g, { cast: false });
  const logo = canvasTexture(
    1024,
    128,
    (ctx, cw, ch) => {
      ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = '#1d2836';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#e8eef6';
      ctx.font = '600 64px "Segoe UI", Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NEXUS IT SYSTEMS', cw / 2, ch / 2);
    },
    false,
  );
  mesh(new PlaneGeometry(1.6, 0.2), screenMaterial(logo), 0, 0.72, 0.341, g, { cast: false });
  return g;
}

export function whiteboard(m: Materials, w: number, h: number, draw?: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void): Group {
  const g = group('whiteboard');
  box(w + 0.04, h + 0.04, 0.03, m.aluminum, 0, 0, 0, g);
  if (draw) {
    const tex = canvasTexture(1024, Math.round((1024 * h) / w), (ctx, cw, ch) => {
      ctx.fillStyle = '#f8f8f8';
      ctx.fillRect(0, 0, cw, ch);
      draw(ctx, cw, ch);
    }, false);
    mesh(new PlaneGeometry(w, h), screenMaterial(tex), 0, 0, 0.0155, g, { cast: false });
  } else {
    box(w, h, 0.005, m.whiteboard, 0, 0, 0.016, g);
  }
  box(w * 0.6, 0.02, 0.06, m.aluminum, 0, -h / 2 - 0.02, 0.04, g);
  boxOn(0.12, 0.02, 0.02, m.blueAccent, -0.1, -h / 2 - 0.01, 0.04, g);
  boxOn(0.12, 0.02, 0.02, m.redTool, 0.05, -h / 2 - 0.01, 0.04, g);
  return g;
}

/** Analoge Wanduhr. Die Zeiger werden über setTime(minuteOfDay) gestellt. */
export function wallClock(m: Materials): { group: Group; setTime: (minuteOfDay: number) => void } {
  const g = group('clock');
  cyl(0.2, 0.2, 0.04, m.plasticBlack, 0, 0, 0, g, { rx: Math.PI / 2, seg: 32 });
  const face = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#f7f7f4';
    ctx.beginPath();
    ctx.arc(128, 128, 128, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d1f22';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const long = i % 5 === 0;
      ctx.save();
      ctx.translate(128, 128);
      ctx.rotate(a);
      ctx.fillRect(-(long ? 3 : 1), -118, long ? 6 : 2, long ? 18 : 8);
      ctx.restore();
    }
  }, false);
  mesh(new CircleGeometry(0.185, 32), screenMaterial(face), 0, 0, 0.021, g, { cast: false });
  const hourHand = group();
  box(0.012, 0.1, 0.004, m.plasticBlack, 0, 0.04, 0, hourHand, { cast: false });
  hourHand.position.z = 0.025;
  const minuteHand = group();
  box(0.008, 0.15, 0.004, m.plasticBlack, 0, 0.065, 0, minuteHand, { cast: false });
  minuteHand.position.z = 0.03;
  g.add(hourHand, minuteHand);
  return {
    group: g,
    setTime(minuteOfDay: number) {
      const h = (minuteOfDay / 60) % 12;
      hourHand.rotation.z = -(h / 12) * Math.PI * 2;
      minuteHand.rotation.z = -((minuteOfDay % 60) / 60) * Math.PI * 2;
    },
  };
}

/** Werkbank mit ESD-Matte, Höhe 0,9 m */
export function workbench(m: Materials, w = 2.4, d = 0.85, drawerHandles = 3): Group {
  const g = group('workbench');
  box(w, 0.05, d, m.deskOak, 0, 0.875, 0, g);
  box(w - 0.3, 0.004, d - 0.2, m.esdMat, 0, 0.902, 0.02, g, { cast: false });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(0.05, 0.85, 0.05, m.metalDark, sx * (w / 2 - 0.06), 0.425, sz * (d / 2 - 0.06), g);
  box(w - 0.1, 0.03, d - 0.1, m.metalDark, 0, 0.18, 0, g);
  // Schubladenblock
  box(0.5, 0.45, d - 0.12, m.steelGrey, w / 2 - 0.35, 0.62, 0, g);
  for (let i = 0; i < drawerHandles; i++) box(0.2, 0.015, 0.015, m.aluminum, w / 2 - 0.35, 0.5 + i * 0.14, d / 2 - 0.05, g);
  // Steckdosenleiste
  box(0.5, 0.05, 0.05, m.plasticWhite, -w / 2 + 0.5, 0.925, -d / 2 + 0.06, g);
  return g;
}

/** Lochwand mit Werkzeug (an der Wand, Vorderseite +Z) */
export function pegboard(m: Materials, w = 2.0, h = 0.9): Group {
  const g = group('pegboard');
  const tex = canvasTexture(512, 256, (ctx, cw, ch) => {
    ctx.fillStyle = '#cbb894';
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#6e5f45';
    for (let x = 8; x < cw; x += 14) for (let y = 8; y < ch; y += 14) ctx.fillRect(x, y, 3, 3);
  }, false);
  mesh(new PlaneGeometry(w, h), screenMaterial(tex), 0, 0, 0.011, g, { cast: false });
  box(w, h, 0.02, m.pegboard, 0, 0, 0, g);
  const rnd = seeded(5);
  const tools = [m.redTool, m.yellowTool, m.blueAccent, m.plasticBlack, m.steelGrey];
  for (let i = 0; i < 9; i++) {
    const x = -w / 2 + 0.15 + i * ((w - 0.3) / 8);
    const len = 0.15 + rnd() * 0.15;
    box(0.025, len, 0.02, tools[i % tools.length], x, 0.1 - len / 2 + 0.2, 0.03, g);
    box(0.015, 0.1, 0.015, m.metalLight, x, 0.1 - len - 0.03 + 0.2, 0.03, g);
  }
  // Kabelrollen
  for (let i = 0; i < 3; i++)
    cyl(0.07, 0.07, 0.04, [m.cableBlue, m.cableYellow, m.plasticBlack][i], -w / 2 + 0.3 + i * 0.25, -0.25, 0.05, g, { rx: Math.PI / 2, seg: 16 });
  return g;
}

/** Schwerlastregal mit Kartons */
export function metalShelf(m: Materials, w = 1.2, h = 1.9, d = 0.5, seed = 3): Group {
  const g = group('metalShelf');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.035, h, 0.035, m.steelGrey, sx * (w / 2 - 0.02), h / 2, sz * (d / 2 - 0.02), g);
  const rnd = seeded(seed);
  for (let s = 0; s < 4; s++) {
    const y = 0.1 + s * ((h - 0.15) / 3);
    box(w, 0.025, d, m.metalLight, 0, y, 0, g);
    if (s === 3 && rnd() > 0.5) continue;
    let x = -w / 2 + 0.05;
    while (x < w / 2 - 0.2) {
      const bw = 0.18 + rnd() * 0.18;
      const bh = 0.12 + rnd() * 0.18;
      if (rnd() > 0.2) boxOn(bw, bh, d * (0.6 + rnd() * 0.3), rnd() > 0.3 ? m.cardboard : m.plasticBlack, x + bw / 2, y + 0.0125, 0, g);
      x += bw + 0.03;
    }
  }
  return g;
}

/** Werkzeugwagen (rot) */
export function toolCabinet(m: Materials): Group {
  const g = group('toolCabinet');
  box(0.7, 0.85, 0.46, m.redTool, 0, 0.5, 0, g);
  box(0.72, 0.02, 0.48, m.rubber, 0, 0.935, 0, g);
  for (let i = 0; i < 5; i++) {
    box(0.66, 0.006, 0.01, m.metalDark, 0, 0.2 + i * 0.15, 0.232, g, { cast: false });
    box(0.3, 0.015, 0.02, m.aluminum, 0, 0.27 + i * 0.15, 0.24, g);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.035, 0.035, 0.03, m.rubber, sx * 0.3, 0.04, sz * 0.18, g, { rz: Math.PI / 2, seg: 12 });
  return g;
}
