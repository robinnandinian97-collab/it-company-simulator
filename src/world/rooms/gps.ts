import { AdditiveBlending, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import type { WorldContext } from '../WorldContext';
import { gameStore } from '@/state/gameStore';
import { inSiteArea } from '@/data/fleet';
import { PARCEL_STATION } from '@/data/gear';
import { destination, destinationAt, destinationsFor, navRoute, nextManeuver, offsetRight, remaining, type Destination, type Maneuver, type P2 } from '../navigation';

/**
 * GPS in der Welt (Außenwelt A3): Ziel nur nach eigener Wahl des Spielers (Linksklick auf den Stadtplan oder N für die
 * Kunden mit angenommenem Außendienstauftrag und die Firma) – kein automatisches Ziel. Route im Straßennetz,
 * Neuberechnung ab 20 m Abweichung, Routenband auf der rechten Fahrspur, Zielsäule in der Welt und der nächste
 * Abbiegehinweis. Die Anzeige (Minikarte, Stadtplan, Zielzeile) liest `view` – siehe ui/NavHud.ts.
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
  /** nächste Abbiegung (null ohne Route) */
  maneuver: Maneuver | null;
  /** kurze Meldung (z. B. „Ziel erreicht“), leer wenn keine */
  notice: string;
}

export interface GpsHandle {
  readonly view: GpsView;
  update(dt: number, pos: P2, fwd: P2): void;
  /** N: nächstes Ziel aus den Aufträgen (und der Firma) */
  nextTarget(): void;
  /** Ziel per ID setzen ('office' oder Kunden-ID) */
  setTarget(id: string): void;
  /** Ziel an einer Weltposition (Kartenklick) setzen – ersetzt Ziel und Route */
  setTargetAt(p: P2): Destination;
  /** Ziel löschen: Marker und Route verschwinden */
  clearTarget(): void;
  /** Route ab der aktuellen Position neu berechnen */
  reroute(): void;
}

const OFF_ROUTE = 20;
/** Restlänge, ab der das Ziel als erreicht gilt (m) */
const ARRIVED = 8;

export function buildGps(ctx: WorldContext): GpsHandle {
  const mat = new MeshBasicMaterial({ color: new Color(0x3b8cff), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const ribbon = new Mesh(new BufferGeometry(), mat);
  ribbon.name = 'gpsRibbon';
  ribbon.userData.noBatch = true;
  ribbon.frustumCulled = false;
  ribbon.renderOrder = 2;
  ribbon.visible = false;
  ctx.scene.add(ribbon);

  // Zielsäule und Bodenring an der Zielmarkierung
  const beaconMat = new MeshBasicMaterial({ color: new Color(0xe5484d), transparent: true, opacity: 0.45, depthWrite: false, blending: AdditiveBlending });
  const ringMat = new MeshBasicMaterial({ color: new Color(0xe5484d), transparent: true, opacity: 0.8, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const beacon = new Group();
  beacon.name = 'gpsTarget';
  beacon.userData.noBatch = true;
  const pillar = new Mesh(new CylinderGeometry(0.35, 0.35, 40, 12, 1, true), beaconMat);
  pillar.position.y = 20;
  const ring = new Mesh(new RingGeometry(1.6, 2.1, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  for (const m of [pillar, ring]) {
    m.userData.noBatch = true;
    m.frustumCulled = false;
    m.renderOrder = 2;
  }
  beacon.add(pillar, ring);
  beacon.visible = false;
  ctx.scene.add(beacon);

  const view: GpsView = { target: null, dests: [], route: [], remaining: 0, pos: { x: 0, z: 0 }, fwd: { x: 0, z: -1 }, maneuver: null, notice: '' };
  let destKey: string | null = null;
  let dirty = true;
  let noticeT = 0;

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
    view.maneuver = d ? nextManeuver(view.route, view.pos) : null;
    drawRibbon();
  };

  const placeBeacon = () => {
    const t = view.target;
    beacon.visible = !!t;
    if (t) beacon.position.set(t.center.x, 0, t.center.z);
  };

  const applyTarget = (t: Destination | null) => {
    view.target = t;
    view.notice = '';
    if (!t) {
      view.route = [];
      view.remaining = 0;
      view.maneuver = null;
      drawRibbon();
    }
    placeBeacon();
    dirty = true;
  };

  const setTarget = (id: string) => applyTarget(view.dests.find((d) => d.id === id) ?? destination(id));

  /** Auftragsziele für N – nur ein Angebot, keine automatische Zielwahl */
  const refreshDests = () => {
    const s = gameStore.getState();
    const ids = s.tickets.filter((t) => t.kind === 'onsite' && t.status === 'in_bearbeitung').map((t) => t.customerId);
    // Abholbereite Sendung (Erweiterung W2): Paketstation als Ziel für N
    if (s.gearShop.orders.some((o) => o.status === 'abholbereit')) ids.push(PARCEL_STATION.id);
    const key = ids.join('|');
    if (key === destKey) return;
    destKey = key;
    view.dests = destinationsFor(ids);
  };

  return {
    view,
    update: (dt, pos, fwd) => {
      view.fwd = fwd;
      refreshDests();
      if (view.notice && (noticeT -= dt) <= 0) view.notice = '';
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
        view.maneuver = nextManeuver(view.route, view.pos);
        if (r.off > OFF_ROUTE) recompute();
      }
      // Angekommen: Ziel, Marker und Route entfernen
      if (view.target && view.route.length > 1 && view.remaining < ARRIVED) {
        const name = view.target.name;
        applyTarget(null);
        view.notice = `Ziel erreicht: ${name}`;
        noticeT = 5;
      }
    },
    nextTarget: () => {
      if (!view.dests.length) return;
      const i = view.dests.findIndex((d) => d.id === view.target?.id);
      setTarget(view.dests[(i + 1) % view.dests.length].id);
    },
    setTarget,
    setTargetAt: (p) => {
      const d = destinationAt(p);
      applyTarget(d);
      return d;
    },
    clearTarget: () => applyTarget(null),
    reroute: () => {
      dirty = true;
    },
  };
}
