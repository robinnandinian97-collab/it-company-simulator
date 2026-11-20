import { BLOCKS, CITY_BOUNDS, CITY_BUILDINGS, COMPANY_AREA, CUSTOMER_PLOTS, PARK_PATHS, ROAD_WIDTH, STREETS_X, STREETS_Z, type Rect } from '@/data/city';
import { COMPANY_GROUNDS, FOOTPRINT } from '@/data/building';
import { formatDistance, type P2 } from '@/world/navigation';
import type { GpsView } from '@/world/rooms/gps';
import { h } from './dom';

/**
 * Navigationsanzeige (Außenwelt A3, nach `godot/scripts/world/minimap.gd`): kleine Minikarte rechts in Blickrichtung
 * gedreht, Zielzeile darüber, großer Stadtplan (Taste M) mit Norden oben. Die Stadt wird einmal als Grundkarte in ein
 * Canvas gezeichnet; je Bild kommen nur Route, Ziel und eigene Position dazu (≈ 15 Bilder/s).
 */

const S = 2; // Pixel je Meter in der Grundkarte
const B = CITY_BOUNDS;
const mapX = (x: number) => (x - B.minX) * S;
const mapY = (z: number) => (B.maxZ - z) * S; // Norden (+Z) oben

const DISTRICT_COLOR: Record<string, string> = { wohnen: '#cbd5b8', geschaeft: '#d6d2c8', gewerbe: '#c9ccd0', firma: '#c9ccd0', park: '#a9c99a' };

function drawBase(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round((B.maxX - B.minX) * S);
  c.height = Math.round((B.maxZ - B.minZ) * S);
  const g = c.getContext('2d')!;
  const rect = (r: Rect, fill: string) => {
    g.fillStyle = fill;
    g.fillRect(mapX(r.minX), mapY(r.maxZ), (r.maxX - r.minX) * S, (r.maxZ - r.minZ) * S);
  };
  g.fillStyle = '#b9c7a8';
  g.fillRect(0, 0, c.width, c.height);
  for (const b of BLOCKS) rect({ minX: b.rect.minX - 3, maxX: b.rect.maxX + 3, minZ: b.rect.minZ - 3, maxZ: b.rect.maxZ + 3 }, '#e3e1dc');
  for (const b of BLOCKS) rect(b.rect, DISTRICT_COLOR[b.district]);
  for (const p of PARK_PATHS) rect(p, '#e0d8c4');
  // Straßen
  const half = ROAD_WIDTH / 2;
  const z0 = STREETS_Z[0].z;
  const z1 = STREETS_Z.at(-1)!.z;
  const x0 = STREETS_X[0].x;
  const x1 = STREETS_X.at(-1)!.x;
  for (const s of STREETS_X) rect({ minX: s.x - half, maxX: s.x + half, minZ: z0 - half, maxZ: z1 + half }, '#5b6168');
  for (const s of STREETS_Z) rect({ minX: x0 - half, maxX: x1 + half, minZ: s.z - half, maxZ: s.z + half }, '#5b6168');
  rect(COMPANY_GROUNDS.driveway, '#5b6168');
  // Gebäude
  for (const b of CITY_BUILDINGS) rect(b.rect, b.type === 'halle' ? '#9aa1a8' : '#a9a49b');
  // Firma
  rect(COMPANY_AREA, '#c5d3e6');
  rect(COMPANY_GROUNDS.lot, '#5b6168');
  rect(FOOTPRINT, '#3b8cff');
  // Kunden
  for (const p of CUSTOMER_PLOTS) {
    rect(p.rect, '#e9d9b4');
    rect(p.building.rect, '#c08a2e');
  }
  return c;
}

export class NavHud {
  private readonly root: HTMLDivElement;
  private readonly line = h('div', { class: 'nav-line' });
  private readonly mini: HTMLCanvasElement;
  private readonly bigWrap: HTMLDivElement;
  private readonly big: HTMLCanvasElement;
  private base: HTMLCanvasElement | null = null;
  private acc = 0;
  private lastLine = '';
  bigOpen = false;

  constructor(parent: HTMLElement) {
    this.mini = h('canvas', { class: 'nav-mini', width: 200, height: 200 }) as HTMLCanvasElement;
    this.root = h('div', { class: 'hud-card hud-nav hidden' }, this.line, this.mini);
    this.big = h('canvas', { class: 'nav-big-canvas' }) as HTMLCanvasElement;
    this.bigWrap = h('div', { class: 'nav-big hidden' }, h('div', { class: 'nav-big-title' }, 'Stadtplan · M schließen · N nächstes Ziel'), this.big);
    parent.append(this.root, this.bigWrap);
  }

  toggleBig(): void {
    this.bigOpen = !this.bigOpen;
    this.bigWrap.classList.toggle('hidden', !this.bigOpen);
    this.acc = 1;
  }

  /** visible: im Freien (oder beim Fahren) */
  update(dt: number, view: GpsView, visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
    if (!visible && this.bigOpen) this.toggleBig();
    if (!visible) return;
    const t = view.target;
    const text = t ? `Ziel: ${t.name} · ${t.address} · ${formatDistance(view.remaining)}` : 'Kein Fahrtziel – Außendienstauftrag annehmen';
    if (text !== this.lastLine) {
      this.lastLine = text;
      this.line.textContent = text;
    }
    this.acc += dt;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    this.base ??= drawBase();
    this.drawMini(view);
    if (this.bigOpen) this.drawBig(view);
  }

  private overlay(g: CanvasRenderingContext2D, view: GpsView, px: number): void {
    // Route
    if (view.route.length > 1) {
      g.strokeStyle = '#3b8cff';
      g.lineWidth = 5 * px;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.beginPath();
      view.route.forEach((p, i) => (i ? g.lineTo(mapX(p.x), mapY(p.z)) : g.moveTo(mapX(p.x), mapY(p.z))));
      g.stroke();
    }
    // Ziel
    if (view.target) {
      const c = view.target.center;
      g.fillStyle = '#e5484d';
      g.strokeStyle = '#fff';
      g.lineWidth = 2 * px;
      g.beginPath();
      g.arc(mapX(c.x), mapY(c.z), 7 * px, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  }

  private arrow(g: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number): void {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.fillStyle = '#ffd34d';
    g.strokeStyle = '#1d2836';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -size);
    g.lineTo(size * 0.7, size * 0.75);
    g.lineTo(0, size * 0.35);
    g.lineTo(-size * 0.7, size * 0.75);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  /** Minikarte: Spieler in der Mitte, Blickrichtung oben, ≈ 170 m Durchmesser */
  private drawMini(view: GpsView): void {
    const g = this.mini.getContext('2d')!;
    const W = this.mini.width;
    const zoom = W / 170 / S; // Bildpixel je Kartenpixel
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#b9c7a8';
    g.fillRect(0, 0, W, W);
    // Drehung: Blickrichtung (fx, fz) zeigt nach oben; auf der Karte ist sie (fx, −fz)
    const rot = -Math.PI / 2 - Math.atan2(-view.fwd.z, view.fwd.x);
    g.translate(W / 2, W / 2);
    g.rotate(rot);
    g.scale(zoom, zoom);
    g.translate(-mapX(view.pos.x), -mapY(view.pos.z));
    g.drawImage(this.base!, 0, 0);
    this.overlay(g, view, 1 / zoom);
    g.restore();
    this.arrow(g, W / 2, W / 2, 0, 10);
    // Richtung zum Ziel am Rand, wenn es außerhalb liegt
    if (view.target) {
      const dx = view.target.center.x - view.pos.x;
      const dz = view.target.center.z - view.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 85) {
        const a = Math.atan2(-dz, dx) + rot; // Kartenwinkel + Drehung
        const r = W / 2 - 10;
        g.fillStyle = '#e5484d';
        g.beginPath();
        g.arc(W / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r, 6, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2);
    g.stroke();
    // Nordpfeil
    const n = rot - Math.PI / 2;
    g.fillStyle = '#fff';
    g.font = 'bold 13px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', W / 2 + Math.cos(n) * (W / 2 - 14), W / 2 + Math.sin(n) * (W / 2 - 14));
  }

  /** Großer Stadtplan mit Norden oben, Straßennamen und Kunden */
  private drawBig(view: GpsView): void {
    const c = this.big;
    const w = Math.round(this.bigWrap.clientWidth - 24);
    const hgt = Math.round(this.bigWrap.clientHeight - 56);
    if (w < 50 || hgt < 50) return;
    if (c.width !== w || c.height !== hgt) {
      c.width = w;
      c.height = hgt;
    }
    const g = c.getContext('2d')!;
    const base = this.base!;
    const k = Math.min(w / base.width, hgt / base.height);
    const ox = (w - base.width * k) / 2;
    const oy = (hgt - base.height * k) / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, hgt);
    g.setTransform(k, 0, 0, k, ox, oy);
    g.drawImage(base, 0, 0);
    this.overlay(g, view, 1 / k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const P = (p: P2) => ({ x: ox + mapX(p.x) * k, y: oy + mapY(p.z) * k });
    // Straßennamen
    g.fillStyle = '#1d2836';
    g.font = '600 12px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const s of STREETS_Z) {
      const p = P({ x: (STREETS_X[0].x + STREETS_X[1].x) / 2, z: s.z });
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillText(s.name, p.x, p.y);
    }
    for (const s of STREETS_X) {
      const p = P({ x: s.x, z: (STREETS_Z[0].z + STREETS_Z[1].z) / 2 });
      g.save();
      g.translate(p.x, p.y);
      g.rotate(-Math.PI / 2);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillText(s.name, 0, 0);
      g.restore();
    }
    // Kunden und Firma beschriften
    g.font = '600 11px system-ui, sans-serif';
    for (const p of CUSTOMER_PLOTS) {
      const q = P({ x: (p.rect.minX + p.rect.maxX) / 2, z: p.rect.minZ - 2 });
      const isTarget = view.target?.id === p.customerId;
      g.fillStyle = isTarget ? '#e5484d' : '#5a3d0c';
      g.fillText(p.name, q.x, q.y + 10);
    }
    const f = P({ x: (FOOTPRINT.minX + FOOTPRINT.maxX) / 2, z: FOOTPRINT.maxZ + 6 });
    g.fillStyle = '#1d4f9c';
    g.fillText('Nexus IT Systems', f.x, f.y);
    const me = P(view.pos);
    this.arrow(g, me.x, me.y, Math.atan2(view.fwd.x, view.fwd.z), 11);
  }
}
