import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import type { WorldContext } from '../WorldContext';
import { gameStore } from '@/state/gameStore';
import { inSiteArea } from '@/data/fleet';
import { autoTarget, destinationsFor, navRoute, offsetRight, remaining, type Destination, type P2 } from '../navigation';

/**
 * GPS in der Welt (Außenwelt A3): Ziel (Kunden mit angenommenem Außendienstauftrag, danach die Firma), Route im
 * Straßennetz, Neuberechnung ab 20 m Abweichung und ein Routenband auf der rechten Fahrspur. Die Anzeige (Minikarte,
 * Stadtplan, Zielzeile) liest `view` – siehe ui/NavHud.ts.
 */
export interface GpsView {
  target: Destination | null;
  dests: Destination[];
  route: P2[];
  /** Restlänge (m) */
  remaining: number;
  pos: P2;
  /** Blickrichtung (Einheitsvektor in XZ) */
  fwd: P2;
}

export interface GpsHandle {
  readonly view: GpsView;
  update(dt: number, pos: P2, fwd: P2): void;
  /** N: nächstes Ziel */
  nextTarget(): void;
  /** Ziel setzen (Tests) */
  setTarget(id: string): void;
}

const OFF_ROUTE = 20;

export function buildGps(ctx: WorldContext): GpsHandle {
  const mat = new MeshBasicMaterial({ color: new Color(0x3b8cff), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const ribbon = new Mesh(new BufferGeometry(), mat);
  ribbon.name = 'gpsRibbon';
  ribbon.userData.noBatch = true;
  ribbon.frustumCulled = false;
  ribbon.renderOrder = 2;
  ribbon.visible = false;
  ctx.scene.add(ribbon);

  const view: GpsView = { target: null, dests: [], route: [], remaining: 0, pos: { x: 0, z: 0 }, fwd: { x: 0, z: -1 } };
  let manual = false;
  let destKey = '';
  let lastAt = '';
  let dirty = true;

  const drawRibbon = () => {
    const pts = view.route.length > 1 ? offsetRight(view.route.slice(0, -1), 2).concat([view.route.at(-1)!]) : [];
    ribbon.visible = pts.length > 1;
    if (!ribbon.visible) return;
    const pos: number[] = [];
    const w = 0.55;
    const y = 0.035;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l < 0.05) continue;
      // rechts der Fahrtrichtung (dx, dz) liegt (−dz, dx)
      const nx = (-(b.z - a.z) / l) * w;
      const nz = ((b.x - a.x) / l) * w;
      // Streifen leicht überlappen lassen, damit Knicke geschlossen wirken
      const ex = ((b.x - a.x) / l) * w;
      const ez = ((b.z - a.z) / l) * w;
      const A = [a.x - ex, a.z - ez];
      const B = [b.x + ex, b.z + ez];
      const quad = [
        [A[0] - nx, A[1] - nz],
        [B[0] - nx, B[1] - nz],
        [B[0] + nx, B[1] + nz],
        [A[0] + nx, A[1] + nz],
      ];
      // nach oben zeigend (gegen den Uhrzeigersinn von oben)
      for (const k of [0, 2, 1, 0, 3, 2]) pos.push(quad[k][0], y, quad[k][1]);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    ribbon.geometry.dispose();
    ribbon.geometry = g;
  };

  const recompute = () => {
    dirty = false;
    const d = view.target;
    view.route = d ? navRoute(view.pos, d).points : [];
    view.remaining = d ? remaining(view.route, view.pos).rest : 0;
    drawRibbon();
  };

  const setTarget = (id: string, isManual: boolean) => {
    manual = isManual;
    const t = view.dests.find((d) => d.id === id) ?? null;
    if (t?.id === view.target?.id) return;
    view.target = t;
    dirty = true;
  };

  const refreshDests = () => {
    const s = gameStore.getState();
    const ids = s.tickets.filter((t) => t.kind === 'onsite' && t.status === 'in_bearbeitung').map((t) => t.customerId);
    const key = ids.join('|');
    const at = s.field.at;
    if (key === destKey && at === lastAt) return;
    const arrived = at !== lastAt;
    destKey = key;
    lastAt = at;
    view.dests = destinationsFor(ids);
    // Nach einer Ankunft oder wenn das gewählte Ziel entfällt: automatisch neu wählen
    if (!manual || arrived || !view.dests.some((d) => d.id === view.target?.id)) setTarget(autoTarget(view.dests, at), false);
  };

  return {
    view,
    update: (_dt, pos, fwd) => {
      view.fwd = fwd;
      refreshDests();
      // In den Kunden-Innenräumen (eigener Bereich außerhalb der Stadt) ruht das GPS
      if (inSiteArea(pos.z)) {
        if (ribbon.visible || view.route.length) {
          view.route = [];
          ribbon.visible = false;
        }
        dirty = true;
        return;
      }
      view.pos = { x: pos.x, z: pos.z };
      if (dirty) recompute();
      else if (view.target && view.route.length > 1) {
        const r = remaining(view.route, view.pos);
        view.remaining = r.rest;
        if (r.off > OFF_ROUTE) recompute();
      }
    },
    nextTarget: () => {
      if (!view.dests.length) return;
      const i = view.dests.findIndex((d) => d.id === view.target?.id);
      setTarget(view.dests[(i + 1) % view.dests.length].id, true);
    },
    setTarget: (id) => setTarget(id, true),
  };
}
