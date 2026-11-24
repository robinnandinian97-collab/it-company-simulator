import { Group, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, PointLight, type Material } from 'three';
import type { WorldContext } from './WorldContext';
import { DOOR_H, H, WALL_T, roomAt } from './layout';
import { box, boxGeo, boxGeoUV, cyl, group, mesh } from './helpers';
import { screenMaterial } from './materials';
import { labelTexture, skyline, skylineNight } from './textures';

/** Ausblicke aller Außenfenster (für den Tag-Nacht-Wechsel) */
export const outsideViews: { day: MeshBasicMaterial; night: MeshBasicMaterial }[] = [];
import { sound } from '@/core/events';

/**
 * Baukasten für Gebäudestrukturen: Wände mit Tür-/Fensteröffnungen,
 * Böden, Decken, Beleuchtung, Schiebetüren und Schilder.
 */

export interface Opening {
  /** Mittelpunkt entlang der Wand */
  at: number;
  width: number;
  /** Unterkante (0 = Tür) */
  bottom?: number;
  /** Oberkante */
  top?: number;
  /** Öffnung mit Glas füllen (Fenster, Glaswand) */
  glass?: boolean;
  /** Türrahmen zeichnen */
  frame?: boolean;
  /** Ausblick nach außen (nur Außenwände): Richtung der Außenseite (+1/-1) */
  outside?: 1 | -1;
}

/**
 * Wand entlang einer Achse. axis 'x': Wand verläuft in X-Richtung bei fester Z-Koordinate.
 */
export function wall(
  ctx: WorldContext,
  axis: 'x' | 'z',
  fixed: number,
  from: number,
  to: number,
  openings: Opening[] = [],
  mat: Material = ctx.mats.wall,
): Group {
  const g = group('wall');
  const { mats, collision } = ctx;
  const sorted = [...openings].sort((a, b) => a.at - b.at);

  // Hilfsfunktion: Box entlang der Wand von a bis b, Höhe y0..y1
  const seg = (a: number, b: number, y0: number, y1: number, m: Material, thickness = WALL_T) => {
    const len = b - a;
    if (len <= 0.001 || y1 - y0 <= 0.001) return;
    const c = (a + b) / 2;
    const y = (y0 + y1) / 2;
    const w = axis === 'x' ? len : thickness;
    const d = axis === 'x' ? thickness : len;
    // Wandflächen mit maßstäblichen Texturkoordinaten (Putzstruktur unverzerrt)
    const plaster = m === mats.wall || m === mats.wallWarm || m === mats.wallAccent || m === mats.wallServer;
    const geo = plaster ? boxGeoUV(w, y1 - y0, d) : boxGeo(w, y1 - y0, d);
    return mesh(geo, m, axis === 'x' ? c : fixed, y, axis === 'x' ? fixed : c, g);
  };
  const solid: [number, number][] = [];
  const collide = (a: number, b: number) => {
    if (b - a <= 0.001) return;
    if (axis === 'x') collision.add(a, b, fixed - WALL_T / 2, fixed + WALL_T / 2, 'wall');
    else collision.add(fixed - WALL_T / 2, fixed + WALL_T / 2, a, b, 'wall');
  };

  let cursor = from;
  for (const o of sorted) {
    const a = o.at - o.width / 2;
    const b = o.at + o.width / 2;
    const bottom = o.bottom ?? 0;
    const top = o.top ?? DOOR_H;
    seg(cursor, a, 0, H, mat);
    collide(cursor, a);
    solid.push([cursor, a]);
    seg(a, b, top, H, mat); // Sturz
    if (bottom > 0) seg(a, b, 0, bottom, mat); // Brüstung
    if (bottom > 0 || o.glass) collide(a, b);

    if (o.glass) {
      seg(a, b, bottom, top, mats.glass, 0.02);
      // Rahmen
      const fm = mats.doorFrame;
      seg(a, a + 0.05, bottom, top, fm, WALL_T + 0.02);
      seg(b - 0.05, b, bottom, top, fm, WALL_T + 0.02);
      seg(a, b, bottom, bottom + 0.04, fm, WALL_T + 0.02);
      seg(a, b, top - 0.04, top, fm, WALL_T + 0.02);
      // Sprossen bei breiten Glasflächen
      const panes = Math.max(1, Math.round((b - a) / 1.25));
      for (let i = 1; i < panes; i++) {
        const p = a + ((b - a) * i) / panes;
        seg(p - 0.025, p + 0.025, bottom, top, fm, WALL_T + 0.02);
      }
      if (o.outside) addOutsideView(ctx, axis, fixed, o, g);
    } else if (o.frame !== false) {
      // Zarge 4 mm in die Öffnung gezogen – sonst liegt sie bündig mit der Wandstirn (Z-Fighting)
      const fm = mats.doorFrame;
      seg(a - 0.05, a + 0.004, 0, top + 0.05, fm, WALL_T + 0.04);
      seg(b - 0.004, b + 0.05, 0, top + 0.05, fm, WALL_T + 0.04);
      seg(a - 0.05, b + 0.05, top - 0.004, top + 0.05, fm, WALL_T + 0.04);
    }
    cursor = b;
  }
  seg(cursor, to, 0, H, mat);
  collide(cursor, to);
  solid.push([cursor, to]);
  // Steckdosen/Schalter direkt in die Szene (bzw. Bereichsgruppe): werden je Raum zusammengefasst,
  // statt pro Wand eigene Draw Calls zu erzeugen
  if (mat !== mats.glass) wallFixtures(ctx, ctx.scene, axis, fixed, solid, sorted);

  // Sockelleiste (beidseitig) – Lücken an Türen
  let bc = from;
  for (const o of sorted) {
    if ((o.bottom ?? 0) === 0 && !o.glass) {
      seg(bc, o.at - o.width / 2 - 0.05, 0, 0.08, mats.baseboard, WALL_T + 0.025);
      bc = o.at + o.width / 2 + 0.05;
    }
  }
  seg(bc, to, 0, 0.08, mats.baseboard, WALL_T + 0.025);

  g.traverse((o) => {
    if ((o as Mesh).isMesh) {
      const mm = o as Mesh;
      const basic = (mm.material as Material & { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial;
      mm.castShadow = mm.material !== mats.glass && !basic;
      mm.receiveShadow = true;
    }
  });
  ctx.scene.add(g);
  ctx.addOccluder(g);
  return g;
}

/**
 * Steckdosen (Doppel-Schuko, 30 cm über dem Boden) auf längeren Wandstücken und Lichtschalter
 * neben Türen – jeweils nur auf Wandseiten, hinter denen ein Raum liegt.
 */
function wallFixtures(ctx: WorldContext, g: Object3D, axis: 'x' | 'z', fixed: number, solid: [number, number][], openings: Opening[]): void {
  const { mats } = ctx;
  const off = WALL_T / 2;
  const sides = ([1, -1] as const).filter((s) => {
    const probe = fixed + s * 0.6;
    const mid = solid.length ? (solid[0][0] + solid[solid.length - 1][1]) / 2 : 0;
    return axis === 'x' ? roomAt(mid, probe) !== null : roomAt(probe, mid) !== null;
  });
  const put = (along: number, y: number, side: 1 | -1, kind: 'socket' | 'switch') => {
    const f = group(kind);
    if (kind === 'socket') {
      box(0.15, 0.08, 0.012, mats.plasticWhite, 0, 0, 0.006, f, { cast: false });
      for (const sx of [-0.037, 0.037]) {
        cyl(0.02, 0.02, 0.006, mats.plasticGrey, sx, 0, 0.011, f, { rx: Math.PI / 2, seg: 12, cast: false });
        box(0.004, 0.012, 0.003, mats.plasticBlack, sx - 0.009, 0, 0.0145, f, { cast: false });
        box(0.004, 0.012, 0.003, mats.plasticBlack, sx + 0.009, 0, 0.0145, f, { cast: false });
      }
    } else {
      box(0.08, 0.08, 0.012, mats.plasticWhite, 0, 0, 0.006, f, { cast: false });
      box(0.05, 0.05, 0.006, mats.plasticWhite, 0, 0, 0.014, f, { cast: false });
      box(0.008, 0.003, 0.002, mats.ledAmber, 0, -0.016, 0.0175, f, { cast: false });
    }
    // lokal +Z zeigt von der Wand weg
    const d = side * (off + 0.0005);
    if (axis === 'x') f.position.set(along, y, fixed + d);
    else f.position.set(fixed + d, y, along);
    f.rotation.y = axis === 'x' ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2;
    g.add(f);
  };
  const onSolid = (p: number, margin: number) => solid.some(([a, b]) => p - margin >= a && p + margin <= b);
  for (const side of sides) {
    for (const [a, b] of solid) {
      const len = b - a;
      if (len < 1.6) continue;
      const n = Math.max(1, Math.floor(len / 3.4));
      for (let i = 0; i < n; i++) put(a + ((i + 0.5) * len) / n + 0.35 * side, 0.3, side, 'socket');
    }
    for (const o of openings) {
      if ((o.bottom ?? 0) > 0 || o.glass || o.frame === false) continue;
      const left = o.at - o.width / 2 - 0.22;
      const right = o.at + o.width / 2 + 0.22;
      const p = onSolid(left, 0.06) ? left : onSolid(right, 0.06) ? right : null;
      if (p !== null) put(p, 1.05, side, 'switch');
    }
  }
}

/**
 * Kabelkanal (Brüstungskanal) entlang einer Wand mit Steckdosen-Einsätzen.
 * side = Seite der Wand, auf der der Raum liegt (+1/−1).
 */
export function cableDuct(ctx: WorldContext, axis: 'x' | 'z', fixed: number, from: number, to: number, side: 1 | -1, y = 0.85, outlets = 3): Group {
  const { mats } = ctx;
  const g = group('cableDuct');
  const len = to - from;
  const off = WALL_T / 2 + 0.03;
  box(len, 0.08, 0.06, mats.plasticWhite, 0, 0, 0, g, { cast: false });
  box(len, 0.004, 0.062, mats.plasticGrey, 0, 0.0, 0, g, { cast: false });
  for (let i = 0; i < outlets; i++) {
    const x = -len / 2 + ((i + 0.5) * len) / outlets;
    box(0.16, 0.07, 0.006, mats.plasticWhite, x, 0, 0.032, g, { cast: false });
    for (const sx of [-0.038, 0.038]) cyl(0.018, 0.018, 0.004, mats.plasticGrey, x + sx, 0, 0.035, g, { rx: Math.PI / 2, seg: 12, cast: false });
    box(0.03, 0.02, 0.004, i % 2 ? mats.cableBlue : mats.plasticGrey, x + 0.11, 0, 0.034, g, { cast: false });
  }
  const c = (from + to) / 2;
  if (axis === 'x') {
    g.position.set(c, y, fixed + side * off);
    g.rotation.y = side > 0 ? 0 : Math.PI;
  } else {
    g.position.set(fixed + side * off, y, c);
    g.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
  }
  // Drehung um 180° spiegelt die Länge – Mittelpunkt bleibt gleich
  ctx.scene.add(g);
  return g;
}

/**
 * Gemalter Ausblick hinter Außenfenstern (bis Version 1.8). Seit der begehbaren Stadt (Außenwelt A1) sieht man
 * durch die Fenster die echte Umgebung – die Bilder werden nicht mehr erzeugt, nur die Fensterbank.
 */
export const PAINTED_OUTSIDE_VIEWS = false;

/** Ausblick hinter einem Außenfenster */
function addOutsideView(ctx: WorldContext, axis: 'x' | 'z', fixed: number, o: Opening, parent: Group): void {
  const dir = o.outside ?? 1;
  if (!PAINTED_OUTSIDE_VIEWS) {
    addSill(ctx, axis, fixed, o, parent, dir);
    return;
  }
  const w = o.width + 12;
  const h = 7;
  const tex = skyline(Math.round(o.at * 13 + fixed * 7));
  const dayMat = screenMaterial(tex);
  const nightMat = new MeshBasicMaterial({ map: skylineNight(Math.round(o.at * 13 + fixed * 7)), toneMapped: false, transparent: true, opacity: 0, depthWrite: false });
  outsideViews.push({ day: dayMat, night: nightMat });
  const plane = mesh(new PlaneGeometry(w, h), dayMat, 0, 1.4, 0, parent, { cast: false, receive: false });
  const nightPlane = mesh(new PlaneGeometry(w, h), nightMat, 0, 0, 0.01, plane, { cast: false, receive: false });
  nightPlane.renderOrder = 1;
  // leicht gestaffelt, damit sich benachbarte Ausblicke nicht überlagern (Z-Fighting)
  const dist = 3.5 + (Math.round(o.at * 10) % 7) * 0.07;
  if (axis === 'x') {
    plane.position.set(o.at, 1.4, fixed + dir * dist);
    plane.rotation.y = dir > 0 ? Math.PI : 0;
  } else {
    plane.position.set(fixed + dir * dist, 1.4, o.at);
    plane.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
  }
  addSill(ctx, axis, fixed, o, parent, dir);
}

/** Fensterbank innen */
function addSill(ctx: WorldContext, axis: 'x' | 'z', fixed: number, o: Opening, parent: Group, dir: 1 | -1): void {
  const sillDepth = 0.18;
  const inward = -dir;
  if (axis === 'x') box(o.width, 0.03, sillDepth, ctx.mats.plasticWhite, o.at, (o.bottom ?? 0) + 0.015, fixed + inward * (WALL_T / 2 + sillDepth / 2 - 0.02), parent);
  else box(sillDepth, 0.03, o.width, ctx.mats.plasticWhite, fixed + inward * (WALL_T / 2 + sillDepth / 2 - 0.02), (o.bottom ?? 0) + 0.015, o.at, parent);
}

export function floor(ctx: WorldContext, minX: number, maxX: number, minZ: number, maxZ: number, mat: Material): Mesh {
  const w = maxX - minX;
  const d = maxZ - minZ;
  const m = mesh(new PlaneGeometry(w, d), mat, minX + w / 2, 0, minZ + d / 2, ctx.scene, { rx: -Math.PI / 2, cast: false });
  // Rohbau-Kennzeichen: der Export der Einrichtung für Godot (src/dev/exportInterior.ts) lässt Böden und Decken aus
  m.userData.structure = true;
  ctx.items.addSurface(m);
  return m;
}

export function ceiling(ctx: WorldContext, minX: number, maxX: number, minZ: number, maxZ: number): Mesh {
  const w = maxX - minX;
  const d = maxZ - minZ;
  const m = mesh(new PlaneGeometry(w, d), ctx.mats.ceiling(w, d), minX + w / 2, H, minZ + d / 2, ctx.scene, {
    rx: Math.PI / 2,
    cast: false,
  });
  m.userData.structure = true;
  return m;
}

/**
 * LED-Panels in einem Raster plus eine Punktlichtquelle für die Ausleuchtung.
 */
export function roomLights(
  ctx: WorldContext,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  opts: { cols: number; rows: number; color?: number; intensity?: number; lights?: [number, number][]; cool?: boolean },
): void {
  const { cols, rows } = opts;
  const { mats, scene } = ctx;
  const panelMat = opts.cool ? mats.lightPanelCool : mats.lightPanel;
  const panels: [number, number][] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) panels.push([minX + ((i + 0.5) * (maxX - minX)) / cols, minZ + ((j + 0.5) * (maxZ - minZ)) / rows]);
  // freie Deckenstelle (kein Panel im Umkreis) aus Kandidaten wählen
  const free = (cands: [number, number][], r: number): [number, number] | null =>
    cands.find(([x, z]) => panels.every(([px, pz]) => Math.abs(px - x) > r || Math.abs(pz - z) > r)) ?? null;
  for (const [x, z] of panels) {
    // LED-Panel: Aluminiumrahmen, abgesetzte Innenkante, Diffusor (HDR-hell → Leuchten mit Bloom)
    box(0.625, 0.025, 0.625, mats.aluminum, x, H - 0.0125, z, scene, { cast: false });
    box(0.6, 0.006, 0.6, mats.plasticWhite, x, H - 0.026, z, scene, { cast: false, receive: false });
    box(0.57, 0.006, 0.57, panelMat, x, H - 0.029, z, scene, { cast: false, receive: false });
  }
  // Deckeneinbauten: Rauchmelder (Mitte) und Lüftungsauslass (Ecke)
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const smoke = free([[cx, cz], [cx + 0.9, cz], [cx, cz + 0.9], [cx - 0.9, cz - 0.6]], 0.42);
  if (smoke) {
    const [sx, sz] = smoke;
    cyl(0.055, 0.06, 0.035, mats.plasticWhite, sx, H - 0.018, sz, scene, { cast: false, seg: 18 });
    cyl(0.004, 0.004, 0.004, mats.ledBlinkC, sx + 0.025, H - 0.037, sz, scene, { cast: false, seg: 6 });
  }
  const vent = free([[minX + 0.75, maxZ - 0.75], [maxX - 0.75, minZ + 0.75], [minX + 0.75, minZ + 0.75], [maxX - 0.75, maxZ - 0.75]], 0.65);
  if (vent) {
    const [vx, vz] = vent;
    box(0.6, 0.012, 0.6, mats.plasticWhite, vx, H - 0.006, vz, scene, { cast: false });
    box(0.46, 0.004, 0.46, mats.plasticGrey, vx, H - 0.013, vz, scene, { cast: false, receive: false });
    for (let k = -3; k <= 3; k++) box(0.44, 0.008, 0.012, mats.plasticWhite, vx, H - 0.017, vz + k * 0.06, scene, { cast: false, receive: false });
  }
  const positions = opts.lights ?? [[(minX + maxX) / 2, (minZ + maxZ) / 2]];
  for (const [x, z] of positions) {
    const light = new PointLight(opts.color ?? 0xfff4e8, opts.intensity ?? 9, 14, 1.6);
    light.position.set(x, H - 0.9, z);
    ctx.scene.add(light);
  }
}

export function downlight(ctx: WorldContext, x: number, z: number): void {
  cyl(0.095, 0.095, 0.012, ctx.mats.aluminum, x, H - 0.006, z, ctx.scene, { cast: false, seg: 24 });
  cyl(0.075, 0.068, 0.03, ctx.mats.plasticWhite, x, H - 0.02, z, ctx.scene, { cast: false, receive: false, seg: 24 });
  cyl(0.06, 0.06, 0.006, ctx.mats.lightPanel, x, H - 0.034, z, ctx.scene, { cast: false, receive: false, seg: 24 });
}

/** Raum-/Türschild an der Wand. normal = Blickrichtung des Schilds */
export function sign(
  ctx: WorldContext,
  lines: string[],
  x: number,
  y: number,
  z: number,
  rotY: number,
  w = 0.42,
  h = 0.12,
): Mesh {
  const tex = labelTexture(lines, { w: 512, h: Math.round((512 * h) / w), font: 46 });
  const m = mesh(new PlaneGeometry(w, h), screenMaterial(tex), x, y, z, ctx.scene, { ry: rotY, cast: false });
  return m;
}

/**
 * Automatische Schiebetür. Öffnet sich, wenn der Spieler in der Nähe ist –
 * außer sie ist verriegelt (z. B. Serverraum mit Zugangskontrolle).
 * Weitere Auslöser (z. B. ein Besucher, der hindurchgeht) über `openers`.
 */
export class SlidingDoor {
  readonly leaf: Group;
  locked: boolean;
  /** zusätzliche Bedingungen, die die Tür öffnen (unabhängig von locked) */
  readonly openers: (() => boolean)[] = [];
  private open = 0;
  private readonly collider;
  private readonly cx: number;
  private readonly cz: number;

  constructor(
    ctx: WorldContext,
    opts: {
      axis: 'x' | 'z';
      at: number;
      fixed: number;
      width: number;
      /** Seite der Wand, auf der das Türblatt läuft (+1/-1) */
      side: 1 | -1;
      /** Richtung, in die das Türblatt aufgleitet (+1/-1) */
      slide: 1 | -1;
      glass?: boolean;
      /** Klarglas statt Milchglas (Eingangstür) */
      clear?: boolean;
      locked?: boolean;
    },
  ) {
    const { mats } = ctx;
    this.locked = opts.locked ?? false;
    const { axis, at, fixed, width, side, slide } = opts;
    this.leaf = group('door');
    const lw = width + 0.06;
    const t = 0.04;
    if (opts.glass) {
      box(axis === 'x' ? lw : t, DOOR_H - 0.02, axis === 'x' ? t : lw, opts.clear ? mats.glass : mats.frosted, 0, 0, 0, this.leaf, { cast: false });
      const fw = axis === 'x' ? lw : t + 0.01;
      const fd = axis === 'x' ? t + 0.01 : lw;
      box(fw, 0.06, fd, mats.doorFrame, 0, DOOR_H / 2 - 0.04, 0, this.leaf);
      box(fw, 0.06, fd, mats.doorFrame, 0, -DOOR_H / 2 + 0.04, 0, this.leaf);
    } else {
      box(axis === 'x' ? lw : t, DOOR_H - 0.02, axis === 'x' ? t : lw, mats.doorLeaf, 0, 0, 0, this.leaf);
    }
    // Griffleiste
    const hx = axis === 'x' ? -slide * (lw / 2 - 0.08) : side * (t / 2 + 0.015);
    const hz = axis === 'x' ? side * (t / 2 + 0.015) : -slide * (lw / 2 - 0.08);
    box(0.02, 0.5, 0.02, mats.aluminum, hx, 0, hz, this.leaf);

    const off = side * (WALL_T / 2 + t / 2 + 0.01);
    this.cx = axis === 'x' ? at : fixed;
    this.cz = axis === 'x' ? fixed : at;
    this.leaf.position.set(axis === 'x' ? at : fixed + off, DOOR_H / 2, axis === 'x' ? fixed + off : at);
    ctx.scene.add(this.leaf);
    ctx.addOccluder(this.leaf);

    this.collider =
      axis === 'x'
        ? ctx.collision.add(at - width / 2, at + width / 2, fixed - WALL_T / 2, fixed + WALL_T / 2, 'door')
        : ctx.collision.add(fixed - WALL_T / 2, fixed + WALL_T / 2, at - width / 2, at + width / 2, 'door');

    const base = axis === 'x' ? this.leaf.position.x : this.leaf.position.z;
    const travel = (width + 0.02) * slide;
    let lastTarget = 0;
    ctx.updaters.push((dt, _t, p) => {
      const dist = Math.hypot(p.x - this.cx, p.z - this.cz);
      const target = (!this.locked && dist < 2.1) || this.openers.some((f) => f()) ? 1 : 0;
      if (target !== lastTarget) {
        lastTarget = target;
        if (dist < 5) sound('door', 0.8);
      }
      const speed = target > this.open ? 2.6 : 1.6;
      this.open += Math.sign(target - this.open) * Math.min(Math.abs(target - this.open), dt * speed);
      const eased = this.open * this.open * (3 - 2 * this.open);
      if (axis === 'x') this.leaf.position.x = base + travel * eased;
      else this.leaf.position.z = base + travel * eased;
      this.collider.enabled = this.open < 0.75;
    });
  }

  get isOpen(): boolean {
    return this.open > 0.75;
  }
}
