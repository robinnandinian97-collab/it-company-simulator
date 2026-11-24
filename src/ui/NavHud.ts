import { BLOCKS, CITY_BOUNDS, CITY_BUILDINGS, COMPANY_AREA, CUSTOMER_PLOTS, PARK_PATHS, ROAD_WIDTH, STREETS_X, STREETS_Z, type Rect } from '@/data/city';
import { COMPANY_GROUNDS, FOOTPRINT } from '@/data/building';
import { formatDistance, maneuverText, type P2 } from '@/world/navigation';
import { arrowRotation, headingUpRotation, MAP_SCALE, mapAngle, mapToWorld, worldToMap } from '@/world/mapProjection';
import type { GpsView } from '@/world/rooms/gps';
import { h } from './dom';
import { RES_GREENS, RES_HOUSES, RES_PATHS } from '@/data/residential';

/**
 * Navigationsanzeige (Außenwelt A3, nach `godot/scripts/world/minimap.gd`): kleine Minikarte rechts in Blickrichtung
 * gedreht, Zielzeile mit Abbiegehinweis darüber, großer Stadtplan (Taste M) mit Norden oben. Im Stadtplan setzt ein
 * Linksklick das Ziel; „Ziel löschen“ und „Route neu berechnen“ stehen daneben. Die Stadt wird einmal als Grundkarte
 * in ein Canvas gezeichnet; je Bild kommen nur Route, Ziel und eigene Position dazu (≈ 15 Bilder/s).
 *
 * Alle Umrechnungen Welt ↔ Karte laufen über `world/mapProjection.ts` (rechtshändige Draufsicht, siehe dort).
 */

const S = MAP_SCALE; // Pixel je Meter in der Grundkarte
const B = CITY_BOUNDS;
const mp = (p: P2) => worldToMap(p, B, S);

const DISTRICT_COLOR: Record<string, string> = { wohnen: '#cbd5b8', geschaeft: '#d6d2c8', gewerbe: '#c9ccd0', firma: '#c9ccd0', park: '#a9c99a', siedlung: '#d2dcc0' };

function drawBase(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round((B.maxX - B.minX) * S);
  c.height = Math.round((B.maxZ - B.minZ) * S);
  const g = c.getContext('2d')!;
  const rect = (r: Rect, fill: string) => {
    const a = mp({ x: r.minX, z: r.minZ });
    const b = mp({ x: r.maxX, z: r.maxZ });
    g.fillStyle = fill;
    g.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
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
  // Wohnsiedlung (W3): Grünhöfe, Wege, Häuser
  for (const g2 of RES_GREENS) rect(g2, '#b5d0a2');
  for (const p of RES_PATHS) rect(p, '#e0d8c4');
  for (const hs of RES_HOUSES) rect(hs.rect, hs.type === 'mfh' ? '#b3a99c' : '#bba58f');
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

export interface NavHudActions {
  /** Linksklick in den Stadtplan: Ziel an dieser Weltposition */
  pick(p: P2): void;
  clear(): void;
  reroute(): void;
  /** Stadtplan wurde geöffnet/geschlossen */
  toggled?(open: boolean): void;
}

export class NavHud {
  private readonly root: HTMLDivElement;
  private readonly line = h('div', { class: 'nav-line' });
  private readonly turn = h('div', { class: 'nav-turn hidden' });
  private readonly mini: HTMLCanvasElement;
  private readonly bigWrap: HTMLDivElement;
  private readonly big: HTMLCanvasElement;
  private readonly bigTarget = h('div', { class: 'nav-big-target' });
  private readonly clearBtn: HTMLButtonElement;
  private readonly rerouteBtn: HTMLButtonElement;
  private base: HTMLCanvasElement | null = null;
  private acc = 0;
  private lastLine = '';
  private lastTurn = '';
  private lastBig = '';
  /** Abbildung Grundkarte → Stadtplan-Canvas (Pixel): canvas = map · k + o */
  private bigK = 1;
  private bigOx = 0;
  private bigOy = 0;
  private actions: NavHudActions | null = null;
  bigOpen = false;

  constructor(parent: HTMLElement) {
    this.mini = h('canvas', { class: 'nav-mini', width: 200, height: 200 }) as HTMLCanvasElement;
    this.root = h('div', { class: 'hud-card hud-nav hidden' }, this.line, this.turn, this.mini);
    this.big = h('canvas', { class: 'nav-big-canvas', title: 'Linksklick: Ziel setzen' }) as HTMLCanvasElement;
    this.clearBtn = h('button', { class: 'btn danger', type: 'button', onclick: () => this.actions?.clear() }, 'Ziel löschen') as HTMLButtonElement;
    this.rerouteBtn = h('button', { class: 'btn', type: 'button', onclick: () => this.actions?.reroute() }, 'Route neu berechnen') as HTMLButtonElement;
    const closeBtn = h('button', { class: 'btn', type: 'button', onclick: () => this.toggleBig() }, 'Schließen (M)');
    this.bigWrap = h(
      'div',
      { class: 'nav-big hidden' },
      h(
        'div',
        { class: 'nav-big-head' },
        h('div', { class: 'nav-big-title' }, 'Stadtplan · Linksklick setzt das Ziel · N Auftragsziel · M/Esc schließen'),
        h('div', { class: 'nav-big-bar' }, this.bigTarget, this.rerouteBtn, this.clearBtn, closeBtn),
      ),
      this.big,
    );
    this.big.addEventListener('click', (e) => this.onMapClick(e));
    this.big.addEventListener('contextmenu', (e) => e.preventDefault());
    parent.append(this.root, this.bigWrap);
  }

  bind(actions: NavHudActions): void {
    this.actions = actions;
  }

  toggleBig(): void {
    this.bigOpen = !this.bigOpen;
    this.bigWrap.classList.toggle('hidden', !this.bigOpen);
    this.acc = 1;
    this.actions?.toggled?.(this.bigOpen);
  }

  /** Canvas-Pixel des Stadtplans → Weltposition (null außerhalb der Stadt) */
  bigToWorld(cx: number, cy: number): P2 | null {
    const p = mapToWorld({ x: (cx - this.bigOx) / this.bigK, y: (cy - this.bigOy) / this.bigK }, B, S);
    if (p.x < B.minX || p.x > B.maxX || p.z < B.minZ || p.z > B.maxZ) return null;
    return p;
  }

  /** Weltposition → Canvas-Pixel des Stadtplans (Tests, Diagnose) */
  worldToBig(p: P2): { x: number; y: number } {
    const m = mp(p);
    return { x: this.bigOx + m.x * this.bigK, y: this.bigOy + m.y * this.bigK };
  }

  private onMapClick(e: MouseEvent): void {
    if (e.button !== 0 || !this.actions) return;
    const r = this.big.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cx = ((e.clientX - r.left) * this.big.width) / r.width;
    const cy = ((e.clientY - r.top) * this.big.height) / r.height;
    const p = this.bigToWorld(cx, cy);
    if (p) this.actions.pick(p);
    this.acc = 1;
  }

  /** visible: im Freien (oder beim Fahren) */
  update(dt: number, view: GpsView, visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
    if (!visible && this.bigOpen) this.toggleBig();
    if (!visible) return;
    const t = view.target;
    const text = t ? `Ziel: ${t.name}${t.address ? ` · ${t.address}` : ''} · ${formatDistance(view.remaining)}` : view.notice || 'Kein Ziel ausgewählt · M: Stadtplan öffnen';
    if (text !== this.lastLine) {
      this.lastLine = text;
      this.line.textContent = text;
    }
    const turn = t ? maneuverText(view.maneuver) : '';
    if (turn !== this.lastTurn) {
      this.lastTurn = turn;
      this.turn.textContent = turn;
      this.turn.className = `nav-turn${turn ? '' : ' hidden'}${view.maneuver ? ` turn-${view.maneuver.turn}` : ''}`;
    }
    if (this.bigOpen) {
      const bigText = t ? `${t.name}${t.address ? ` · ${t.address}` : ''} · ${formatDistance(view.remaining)}` : 'Kein Ziel ausgewählt';
      if (bigText !== this.lastBig) {
        this.lastBig = bigText;
        this.bigTarget.textContent = bigText;
        this.bigTarget.classList.toggle('empty', !t);
      }
      this.clearBtn.disabled = !t;
      this.rerouteBtn.disabled = !t;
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
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.beginPath();
      view.route.forEach((p, i) => {
        const m = mp(p);
        if (i) g.lineTo(m.x, m.y);
        else g.moveTo(m.x, m.y);
      });
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.lineWidth = 8 * px;
      g.stroke();
      g.strokeStyle = '#3b8cff';
      g.lineWidth = 5 * px;
      g.stroke();
    }
    // Ziel: Stecknadel, Spitze exakt auf der Zielposition
    if (view.target) {
      const c = mp(view.target.center);
      const r = 7 * px;
      g.fillStyle = '#e5484d';
      g.strokeStyle = '#fff';
      g.lineWidth = 2 * px;
      g.beginPath();
      g.moveTo(c.x, c.y);
      g.arc(c.x, c.y - 2.2 * r, r, Math.PI * 0.8, Math.PI * 0.2);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(c.x, c.y - 2.2 * r, r * 0.38, 0, Math.PI * 2);
      g.fill();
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
    const rot = headingUpRotation(view.fwd);
    const me = mp(view.pos);
    g.translate(W / 2, W / 2);
    g.rotate(rot);
    g.scale(zoom, zoom);
    g.translate(-me.x, -me.y);
    g.drawImage(this.base!, 0, 0);
    this.overlay(g, view, 1 / zoom);
    g.restore();
    this.arrow(g, W / 2, W / 2, 0, 10);
    // Richtung zum Ziel am Rand, wenn es außerhalb liegt
    if (view.target) {
      const d = { x: view.target.center.x - view.pos.x, z: view.target.center.z - view.pos.z };
      if (Math.hypot(d.x, d.z) > 85) {
        const a = mapAngle(d) + rot;
        const r = W / 2 - 10;
        g.fillStyle = '#e5484d';
        g.strokeStyle = '#fff';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(W / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r, 6, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2);
    g.stroke();
    // Nordpfeil (+Z)
    const n = mapAngle({ x: 0, z: 1 }) + rot;
    g.fillStyle = '#fff';
    g.font = 'bold 13px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', W / 2 + Math.cos(n) * (W / 2 - 14), W / 2 + Math.sin(n) * (W / 2 - 14));
  }

  /** Großer Stadtplan mit Norden oben, Straßennamen und Kunden */
  private drawBig(view: GpsView): void {
    const c = this.big;
    const w = Math.round(c.clientWidth);
    const hgt = Math.round(c.clientHeight);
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
    this.bigK = k;
    this.bigOx = ox;
    this.bigOy = oy;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, hgt);
    g.setTransform(k, 0, 0, k, ox, oy);
    g.drawImage(base, 0, 0);
    this.overlay(g, view, 1 / k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const P = (p: P2) => this.worldToBig(p);
    // Straßennamen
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
    // Kartenziel beschriften
    if (view.target && view.target.id.startsWith('karte:')) {
      const q = P(view.target.center);
      g.fillStyle = '#e5484d';
      g.font = '700 12px system-ui, sans-serif';
      g.fillText('Ziel', q.x, q.y - 32);
    }
    const me = P(view.pos);
    this.arrow(g, me.x, me.y, arrowRotation(view.fwd), 11);
  }
}
