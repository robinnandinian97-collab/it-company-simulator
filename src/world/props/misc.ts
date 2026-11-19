import { Group, PlaneGeometry, TorusGeometry } from 'three';
import type { Materials } from '../materials';
import { screenMaterial } from '../materials';
import { box, boxOn, cyl, group, mesh } from '../helpers';
import { canvasTexture } from '../textures';
import type { WorldContext } from '../WorldContext';
import { sound } from '@/core/events';

/** Sonstige Gegenstände und Behälter. Ursprung = Unterseite Mitte, Vorderseite = +Z. */

/** Versandkarton mit Klebeband und Lieferschein */
export function deliveryBox(m: Materials): Group {
  const g = group('deliveryBox');
  const w = 0.5;
  const h = 0.34;
  const d = 0.4;
  boxOn(w, h, d, m.cardboard, 0, 0, 0, g);
  box(0.08, 0.004, d + 0.004, m.plasticGrey, 0, h + 0.001, 0, g, { cast: false });
  box(0.08, h, 0.004, m.plasticGrey, 0, h / 2, d / 2 + 0.001, g, { cast: false });
  const label = canvasTexture(256, 160, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(0, 0, 256, 34);
    ctx.fillStyle = '#fff';
    ctx.font = '700 20px "Segoe UI", Arial';
    ctx.fillText('BÜRO-EXPRESS', 12, 24);
    ctx.fillStyle = '#222';
    ctx.font = '600 18px "Segoe UI", Arial';
    ctx.fillText('Nexus IT Systems', 12, 66);
    ctx.font = '400 15px "Segoe UI", Arial';
    ctx.fillText('z. Hd. Werkstatt', 12, 90);
    ctx.fillText('Lieferschein LS-24817', 12, 114);
    for (let i = 0; i < 40; i++) ctx.fillRect(12 + i * 5.5, 126, i % 3 ? 2 : 3.5, 26);
  }, false);
  mesh(new PlaneGeometry(0.16, 0.1), screenMaterial(label), 0.14, h * 0.55, d / 2 + 0.003, g, { cast: false });
  return g;
}

/** Aktenordner (liegend) */
export function binder(m: Materials, title: string): Group {
  const g = group('binder');
  boxOn(0.32, 0.06, 0.29, m.redTool, 0, 0, 0, g);
  boxOn(0.3, 0.05, 0.28, m.paper, 0.012, 0.005, 0, g, { cast: false });
  const tex = canvasTexture(256, 64, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#b3262b';
    ctx.font = '700 22px "Segoe UI", Arial';
    ctx.fillText(title, 10, 40);
  }, false);
  mesh(new PlaneGeometry(0.2, 0.05), screenMaterial(tex), 0, 0.0605, 0, g, { rx: -Math.PI / 2, cast: false });
  return g;
}

export function usbStick(m: Materials): Group {
  const g = group('usbStick');
  boxOn(0.02, 0.008, 0.055, m.blueAccent, 0, 0, 0, g);
  boxOn(0.012, 0.0045, 0.014, m.metalLight, 0, 0.002, 0.034, g);
  return g;
}

/** ESD-Armband mit Spiralkabel und Krokodilklemme */
export function esdStrap(m: Materials): Group {
  const g = group('esdStrap');
  const band = mesh(new TorusGeometry(0.035, 0.008, 8, 24), m.blueAccent, 0, 0.008, 0, g, { rx: Math.PI / 2 });
  band.castShadow = true;
  for (let i = 0; i < 6; i++) {
    const coil = mesh(new TorusGeometry(0.012, 0.0025, 6, 14), m.plasticBlack, 0.05 + i * 0.012, 0.012, 0, g, { ry: Math.PI / 2 });
    coil.castShadow = false;
  }
  boxOn(0.03, 0.01, 0.012, m.redTool, 0.13, 0, 0, g);
  return g;
}

/** Rollcontainer mit Schublade (Unterschrank am Schreibtisch) */
export function pedestal(m: Materials): Group {
  const g = group('pedestal');
  box(0.42, 0.56, 0.52, m.deskTop, 0, 0.32, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.02, 0.02, 0.03, m.rubber, sx * 0.16, 0.02, sz * 0.2, g, { rz: Math.PI / 2, seg: 10 });
  // untere (feste) Schubladenfronten
  for (const y of [0.3, 0.14]) {
    box(0.4, 0.14, 0.012, m.deskTop, 0, y, 0.266, g);
    box(0.14, 0.012, 0.015, m.aluminum, 0, y + 0.03, 0.276, g);
  }
  return g;
}

export interface Drawer {
  /** bewegliche Gruppe – Inhalte als Kinder hinzufügen */
  contents: Group;
  readonly isOpen: boolean;
}

/**
 * Bewegliche Schublade. Wird an `parent` gehängt; (x, y, z) ist die Mitte der
 * geschlossenen Schubladenfront, die nach lokal +Z zeigt. Interaktion: E öffnet/schließt.
 */
export function addDrawer(
  ctx: WorldContext,
  parent: Group,
  opts: { id: string; name: string; x: number; y: number; z: number; w: number; h: number; depth: number; front?: import('three').Material },
): Drawer {
  const { mats } = ctx;
  const drawer = group(`drawer-${opts.id}`);
  drawer.position.set(opts.x, opts.y, opts.z);
  parent.add(drawer);
  const { w, h, depth } = opts;
  const front = box(w, h, 0.016, opts.front ?? mats.deskTop, 0, 0, 0.008, drawer);
  box(0.14, 0.012, 0.016, mats.aluminum, 0, h * 0.2, 0.024, front);
  box(w - 0.03, 0.008, depth, mats.plasticWhite, 0, -h / 2 + 0.02, -depth / 2, drawer, { cast: false });
  for (const sx of [-1, 1]) box(0.008, h - 0.04, depth, mats.plasticWhite, sx * (w / 2 - 0.02), -0.01, -depth / 2, drawer, { cast: false });
  box(w - 0.03, h - 0.04, 0.008, mats.plasticWhite, 0, -0.01, -depth + 0.004, drawer, { cast: false });
  const contents = group('drawerContents');
  contents.position.set(0, -h / 2 + 0.024, -depth / 2);
  drawer.add(contents);

  let open = 0;
  let target = 0;
  const travel = depth * 0.8;
  ctx.updaters.push((dt) => {
    if (open === target) return;
    open += Math.sign(target - open) * Math.min(Math.abs(target - open), dt * 3.2);
    const e = open * open * (3 - 2 * open);
    drawer.position.z = opts.z + travel * e;
  });

  const state = {
    contents,
    get isOpen() {
      return target === 1 && open > 0.6;
    },
  };
  ctx.interaction.register({
    id: `drawer-${opts.id}`,
    object: front,
    name: opts.name,
    prompt: () => (target === 1 ? 'Schublade schließen' : 'Schublade öffnen'),
    range: 2.0,
    onInteract: () => {
      target = target === 1 ? 0 : 1;
      sound('drawer');
    },
  });
  return state;
}
