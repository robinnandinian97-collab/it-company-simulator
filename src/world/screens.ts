import type { Texture } from 'three';
import { canvasTexture, seeded } from './textures';

/** Bildschirminhalte für Monitore in der Welt (prozedural gezeichnet). */
export type ScreenKind = 'lock' | 'code' | 'diagnostics' | 'reception' | 'monitoring' | 'terminal' | 'laptop';

const cache = new Map<ScreenKind, Texture>();
const FONT = '"Segoe UI", Inter, Arial, sans-serif';
const MONO = 'Consolas, "Cascadia Mono", monospace';

export function screenTexture(kind: ScreenKind): Texture {
  let tex = cache.get(kind);
  if (tex) return tex;
  tex = canvasTexture(640, 360, (ctx, w, h) => DRAW[kind](ctx, w, h, 0), false);
  cache.set(kind, tex);
  return tex;
}

/** Bildschirme mit laufendem Inhalt (alle Monitore derselben Art teilen sich die Textur) */
const ANIMATED: ScreenKind[] = ['monitoring', 'terminal', 'code', 'diagnostics'];
let screenTick = -1;

/** Laufende Inhalte neu zeichnen (≈ 2 × pro Sekunde, siehe World.update) */
export function updateScreens(elapsed: number): void {
  const tick = Math.floor(elapsed * 2);
  if (tick === screenTick) return;
  screenTick = tick;
  for (const kind of ANIMATED) {
    const tex = cache.get(kind);
    if (!tex) continue;
    const canvas = tex.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    DRAW[kind](ctx, canvas.width, canvas.height, tick);
    tex.needsUpdate = true;
  }
}

/** Zeichnet einen Bildschirminhalt; t = Animationsschritt (0 = Standbild) */
const DRAW: Record<ScreenKind, (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void> = {
  lock(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0d1a2e');
    g.addColorStop(0.6, '#16345e');
    g.addColorStop(1, '#2a5fa8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(120,170,255,0.12)';
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      ctx.arc(w * 0.85, h * 1.1, 60 + i * 28, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = `300 76px ${FONT}`;
    ctx.fillText('NexOS', 48, 150);
    ctx.font = `400 22px ${FONT}`;
    ctx.fillStyle = '#b8cbe6';
    ctx.fillText('Nexus IT Systems · Arbeitsplatz WS-01', 50, 190);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(50, 250, 300, 44);
    ctx.fillStyle = '#e6eefb';
    ctx.font = `400 18px ${FONT}`;
    ctx.fillText('Zum Anmelden [E] drücken', 70, 278);
  },

  code(ctx, w, h, t) {
    ctx.fillStyle = '#12161c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0c0f13';
    ctx.fillRect(0, 0, 110, h);
    const colors = ['#7fb4ff', '#c792ea', '#9ad48b', '#e5c07b', '#c8d0da', '#56b6c2'];
    // Zeilen sind je Zeilennummer festgelegt; der Editor scrollt langsam weiter
    const first = Math.floor(t / 3);
    for (let i = 0; i < 22; i++) {
      const rnd = seeded(7 + (first + i) * 31);
      ctx.fillStyle = '#3c4553';
      ctx.fillRect(14, 14 + i * 15, 60 * rnd() + 20, 6);
      let x = 130 + Math.floor(rnd() * 4) * 18;
      const parts = 2 + Math.floor(rnd() * 5);
      for (let p = 0; p < parts; p++) {
        const len = 20 + rnd() * 80;
        ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
        ctx.fillRect(x, 14 + i * 15, len, 7);
        x += len + 8;
      }
      if (i === 15 && t % 2 === 0) {
        ctx.fillStyle = '#e8eef6';
        ctx.fillRect(x, 12 + i * 15, 2, 11);
      }
    }
    ctx.fillStyle = '#1c2836';
    ctx.fillRect(0, h - 18, w, 18);
    ctx.fillStyle = '#8fb3d9';
    ctx.font = `400 11px ${MONO}`;
    ctx.fillText(`Ln ${first + 16}, Col 24   UTF-8   TypeScript`, 120, h - 5);
  },

  diagnostics(ctx, w, h, t) {
    ctx.fillStyle = '#0b1118';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3b8cff';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#fff';
    ctx.font = `600 18px ${FONT}`;
    ctx.fillText('HW-Diagnose · Werkstatt-PC', 14, 23);
    const items = [
      ['CPU', 0.42, '#30d158'],
      ['RAM', 0.63, '#30d158'],
      ['SSD', 0.18, '#30d158'],
      ['GPU', 0.0, '#8a97a8'],
      ['Temp', 0.51, '#ffb020'],
    ] as const;
    ctx.font = `400 16px ${MONO}`;
    items.forEach(([label, base, color], i) => {
      const v = base === 0 ? 0 : Math.min(0.98, Math.max(0.03, base + Math.sin(t * 0.9 + i * 1.7) * 0.06));
      const y = 70 + i * 52;
      ctx.fillStyle = '#c9d4e2';
      ctx.fillText(label, 20, y + 14);
      ctx.fillStyle = '#1b2633';
      ctx.fillRect(90, y, 440, 18);
      ctx.fillStyle = color;
      ctx.fillRect(90, y, 440 * v, 18);
      ctx.fillStyle = '#8a97a8';
      ctx.fillText(v === 0 ? 'n/a' : `${Math.round(v * 100)}%`, 545, y + 14);
    });
  },

  reception(ctx, w, h) {
    ctx.fillStyle = '#f3f5f8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1d2836';
    ctx.fillRect(0, 0, w, 40);
    ctx.fillStyle = '#fff';
    ctx.font = `600 18px ${FONT}`;
    ctx.fillText('Empfang · Besucherverwaltung', 16, 26);
    ctx.fillStyle = '#1d2836';
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText('Termine heute', 20, 72);
    ctx.font = `400 15px ${FONT}`;
    ['09:30  Lieferung Hardware (Büro-Express)', '11:00  Kundengespräch – Bäckerei Schmitz', '14:00  Wartung Klimagerät Serverraum'].forEach(
      (t, i) => {
        ctx.fillStyle = i % 2 ? '#ffffff' : '#e8edf3';
        ctx.fillRect(16, 86 + i * 40, w - 32, 34);
        ctx.fillStyle = '#2a3442';
        ctx.fillText(t, 26, 108 + i * 40);
      },
    );
  },

  monitoring(ctx, w, h, t) {
    ctx.fillStyle = '#0a0e13';
    ctx.fillRect(0, 0, w, h);
    // Verlauf je Panel: Messwerte hängen am Zeitschritt → Kurven laufen nach links weiter
    const value = (panel: number, step: number) => {
      const r = seeded(panel * 977 + step * 13);
      return 0.5 + Math.sin(step * 0.35 + panel) * 0.18 + (r() - 0.5) * 0.25;
    };
    const panels = [
      [10, 10, 305, 165, '#30d158', 'CPU SRV-01'],
      [325, 10, 305, 165, '#3b8cff', 'Netzwerk WAN'],
      [10, 185, 305, 165, '#ffb020', 'Temperatur Rack'],
      [325, 185, 305, 165, '#bf5af2', 'Storage NAS'],
    ] as const;
    panels.forEach(([x, y, pw, ph, color, label], pi) => {
      ctx.fillStyle = '#121923';
      ctx.fillRect(x, y, pw, ph);
      ctx.strokeStyle = 'rgba(138,151,168,0.12)';
      ctx.lineWidth = 1;
      for (let gy = 1; gy < 4; gy++) {
        ctx.beginPath();
        ctx.moveTo(x + 10, y + 30 + gy * ((ph - 45) / 4));
        ctx.lineTo(x + pw - 10, y + 30 + gy * ((ph - 45) / 4));
        ctx.stroke();
      }
      ctx.fillStyle = '#8a97a8';
      ctx.font = `400 13px ${FONT}`;
      ctx.fillText(label, x + 10, y + 20);
      const now = Math.min(0.95, Math.max(0.1, value(pi, t + 40)));
      ctx.fillStyle = color;
      ctx.font = `600 13px ${MONO}`;
      ctx.fillText(`${Math.round(now * 100)} %`, x + pw - 60, y + 20);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const v = Math.min(0.95, Math.max(0.1, value(pi, t + i)));
        const px = x + 10 + (i / 40) * (pw - 20);
        const py = y + ph - 12 - v * (ph - 45);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    });
  },

  terminal(ctx, w, h, t) {
    ctx.fillStyle = '#05080b';
    ctx.fillRect(0, 0, w, h);
    ctx.font = `400 15px ${MONO}`;
    const lines = [
      'admin@lab-sw01# show interfaces status',
      'Port   Name        Status      Vlan  Speed',
      'Gi0/1  Router      connected   1     1000',
      'Gi0/2  AP-Lab      connected   10    1000',
      'Gi0/3  Client-01   connected   10    1000',
      'Gi0/4  --          notconnect  1     auto',
      'Gi0/5  Drucker     connected   20    100',
      'admin@lab-sw01# ping 192.168.10.1',
      '!!!!!  Success rate is 100 percent (5/5)',
      t % 2 === 0 ? 'admin@lab-sw01# _' : 'admin@lab-sw01#',
    ];
    lines.forEach((l, i) => {
      ctx.fillStyle = i === 0 || i === 7 || i === 9 ? '#7fd88f' : '#b9c6d3';
      ctx.fillText(l, 16, 30 + i * 30);
    });
  },

  laptop(ctx, w, h) {
    ctx.fillStyle = '#e9edf2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2a5fa8';
    ctx.fillRect(0, 0, w, 36);
    ctx.fillStyle = '#fff';
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText('Netzwerk-Topologie · Labor', 14, 24);
    const nodes: [number, number, string][] = [
      [320, 80, 'Router'],
      [320, 170, 'Switch'],
      [150, 270, 'Client'],
      [320, 270, 'AP'],
      [490, 270, 'Server'],
    ];
    ctx.strokeStyle = '#3b8cff';
    ctx.lineWidth = 3;
    for (const [i, j] of [[0, 1], [1, 2], [1, 3], [1, 4]]) {
      ctx.beginPath();
      ctx.moveTo(nodes[i][0], nodes[i][1]);
      ctx.lineTo(nodes[j][0], nodes[j][1]);
      ctx.stroke();
    }
    ctx.font = `600 14px ${FONT}`;
    for (const [x, y, label] of nodes) {
      ctx.fillStyle = '#1d2836';
      ctx.fillRect(x - 48, y - 18, 96, 36);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, y + 5);
      ctx.textAlign = 'left';
    }
  },
};
