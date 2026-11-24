import { BoxGeometry, CanvasTexture, Group, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import type { WorldContext } from './WorldContext';
import { gameStore } from '@/state/gameStore';
import { notify } from '@/core/events';
import { formatClock } from '@/core/format';
import { INV_ITEMS } from '@/data/inventoryItems';
import { LOCKER_COUNT, PARCEL_STATION as P } from '@/data/gear';
import type { InfoAction, InfoRow } from '@/types/ui';
import { openInfo } from './rooms/interact';
import { orderWeight, pickupGearOrder, readyOrders } from '@/systems/underground/gear';
import { carryCapacity, totalWeight } from '@/systems/inventory/inventory';

/**
 * Paketstation „PaketBox 24/7“ (Erweiterung W2): Schrankwand mit 24 Fächern, Bedienterminal mit Display, Vordach.
 * E am Terminal zeigt die abholbereiten Sendungen; „Fach öffnen“ übernimmt den Inhalt ins Inventar und die Tür des
 * Fachs klappt kurz auf. Front zeigt nach Norden zur Gewerbestraße.
 */
export interface ParcelStationHandle {
  /** Fach gerade offen (Test) */
  openLocker(): number;
}

const st = () => gameStore.getState();
const when = (m: number) => `Tag ${Math.floor(m / 1440) + 1}, ${formatClock(m % 1440)}`;

function labelTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#123a3a';
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#f5c542';
  g.fillRect(0, 84, 512, 12);
  g.font = 'bold 52px Segoe UI, Arial, sans-serif';
  g.fillStyle = '#ffffff';
  g.textBaseline = 'middle';
  g.fillText('PaketBox', 26, 44);
  g.fillStyle = '#f5c542';
  g.fillText('24/7', 300, 44);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function screenTexture(): { tex: CanvasTexture; draw(lines: string[]): void } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const g = c.getContext('2d')!;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const draw = (lines: string[]) => {
    g.fillStyle = '#071c22';
    g.fillRect(0, 0, 256, 192);
    g.fillStyle = '#f5c542';
    g.fillRect(0, 0, 256, 30);
    g.fillStyle = '#071c22';
    g.font = 'bold 20px Segoe UI, Arial';
    g.fillText('Abholen · Senden', 12, 22);
    g.fillStyle = '#bff6ff';
    g.font = '18px Segoe UI, Arial';
    lines.forEach((l, i) => g.fillText(l, 12, 62 + i * 28));
    tex.needsUpdate = true;
  };
  return { tex, draw };
}

export function buildParcelStation(ctx: WorldContext): ParcelStationHandle {
  const root = new Group();
  root.name = 'parcelStation';
  root.position.set(P.x, 0, P.z);
  ctx.scene.add(root);

  const body = new MeshStandardMaterial({ color: 0x1d5050, roughness: 0.45, metalness: 0.35 });
  const door = new MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.35, metalness: 0.5 });
  const dark = new MeshStandardMaterial({ color: 0x15191f, roughness: 0.6, metalness: 0.3 });
  const yellow = new MeshStandardMaterial({ color: 0xf5c542, roughness: 0.5, emissive: 0x4a3a08, emissiveIntensity: 0.6 });
  const box = (w: number, hgt: number, d: number, m: MeshStandardMaterial, x: number, y: number, z: number, parent = root) => {
    const me = new Mesh(new BoxGeometry(w, hgt, d), m);
    me.position.set(x, y, z);
    me.castShadow = true;
    me.receiveShadow = true;
    parent.add(me);
    return me;
  };

  // Sockel, Korpus, Vordach
  box(4.3, 0.12, 0.95, dark, 0, 0.06, 0);
  box(4.2, 2.0, 0.78, body, 0, 1.12, -0.05);
  box(4.5, 0.08, 1.25, dark, 0, 2.2, 0.12);
  box(4.5, 0.06, 0.05, yellow, 0, 2.16, 0.74);
  // Schriftzug
  const labelTex = labelTexture();
  const label = new Mesh(new BoxGeometry(2.4, 0.4, 0.04), [dark, dark, dark, dark, new MeshStandardMaterial({ map: labelTex, emissive: 0xffffff, emissiveMap: labelTex, emissiveIntensity: 0.35, roughness: 0.4 }), dark]);
  label.position.set(0, 1.95, 0.36);
  root.add(label);

  // Fächer: links und rechts des Terminals je 3 Spalten × 4 Reihen
  const doors: { pivot: Group; open: number }[] = [];
  const cols = [-1.85, -1.38, -0.91, 0.91, 1.38, 1.85];
  const rows = [0.38, 0.76, 1.14, 1.52];
  const doorGeo = new BoxGeometry(0.43, 0.35, 0.03);
  const handleGeo = new BoxGeometry(0.03, 0.1, 0.03);
  let n = 0;
  for (const cx of cols) {
    for (const cy of rows.slice().reverse()) {
      if (n >= LOCKER_COUNT) break;
      const pivot = new Group();
      pivot.name = 'animated';
      pivot.userData.noBatch = true;
      pivot.position.set(cx - 0.215, cy, 0.355);
      const d = new Mesh(doorGeo, door);
      d.position.set(0.215, 0, 0.015);
      d.castShadow = true;
      const hnd = new Mesh(handleGeo, dark);
      hnd.position.set(0.38, 0, 0.04);
      pivot.add(d, hnd);
      root.add(pivot);
      doors.push({ pivot, open: 0 });
      n++;
    }
  }

  // Terminal mit Display und Tastenfeld
  const term = new Group();
  term.position.set(0, 0, 0.36);
  root.add(term);
  box(1.0, 1.6, 0.06, dark, 0, 0.95, 0, term);
  const screen = screenTexture();
  const screenMesh = new Mesh(new BoxGeometry(0.62, 0.46, 0.02), new MeshStandardMaterial({ map: screen.tex, emissive: 0xffffff, emissiveMap: screen.tex, emissiveIntensity: 0.9, roughness: 0.2 }));
  screenMesh.position.set(0, 1.32, 0.04);
  screenMesh.name = 'animated';
  screenMesh.userData.noBatch = true;
  term.add(screenMesh);
  box(0.34, 0.3, 0.05, door, 0, 0.88, 0.04, term);
  box(0.42, 0.08, 0.04, yellow, 0, 0.55, 0.04, term);

  // Kollision
  ctx.collision.addStatic(P.rect.minX, P.rect.maxX, P.rect.minZ, P.rect.maxZ, 'parcelStation');

  // Display: Anzahl bereitliegender Sendungen
  let lastText = '';
  const refresh = () => {
    const ready = readyOrders();
    const lines = ready.length ? [`${ready.length} Sendung(en) für dich`, ...ready.slice(0, 3).map((o) => `Fach ${o.locker} · ${o.number}`)] : ['Keine Sendung', 'für dich bereit.', 'E: Terminal bedienen'];
    const text = lines.join('|');
    if (text === lastText) return;
    lastText = text;
    screen.draw(lines);
  };
  refresh();
  gameStore.subscribe((s, p) => {
    if (s.gearShop !== p.gearShop) refresh();
  });

  // Fachtüren auf- und zuklappen
  ctx.updaters.push((dt) => {
    for (const d of doors) {
      if (d.open <= 0 && d.pivot.rotation.y === 0) continue;
      d.open = Math.max(0, d.open - dt);
      const target = d.open > 0 ? -1.6 : 0;
      d.pivot.rotation.y += (target - d.pivot.rotation.y) * Math.min(1, dt * 6);
      if (Math.abs(d.pivot.rotation.y) < 0.002 && d.open <= 0) d.pivot.rotation.y = 0;
    }
  });
  let lastOpened = 0;

  function openPanel(): void {
    const s = st();
    const ready = readyOrders(s);
    const transit = s.gearShop.orders.filter((o) => o.status === 'bezahlt' || o.status === 'versandt');
    const free = Math.max(0, carryCapacity(s.playerInv) - totalWeight(s.playerInv));
    const rows: InfoRow[] = ready.map((o) => ({
      label: `Fach ${o.locker} · ${o.number}`,
      value: `${o.lines.map((l) => `${l.qty} × ${INV_ITEMS[l.def].name}`).join(', ')} · ${orderWeight(o).toLocaleString('de-DE')} kg · bis ${when(o.expires ?? 0)}`,
      status: 'ok',
    }));
    const actions: InfoAction[] = ready.map((o) => ({
      label: `Code ${o.code} eingeben – Fach ${o.locker} öffnen`,
      primary: true,
      onClick: () => {
        const err = pickupGearOrder(o.id);
        if (err) {
          notify(err, 'warning', 'Paketstation');
          return false;
        }
        const d = doors[(o.locker ?? 1) - 1];
        if (d) d.open = 4;
        lastOpened = o.locker ?? 0;
        return true;
      },
    }));
    openInfo({
      title: P.name,
      subtitle: `${P.street} ${P.number} · Paketstation`,
      tag: 'Paketstation',
      sections: [
        ready.length
          ? { heading: 'Abholbereit', rows }
          : { heading: 'Abholbereit', text: 'Für dich liegt hier gerade keine Sendung.' },
        ...(transit.length
          ? [{ heading: 'Unterwegs', rows: transit.map((o) => ({ label: o.number, value: o.status === 'bezahlt' ? 'Zahlung bestätigt, Versand in Kürze' : `voraussichtlich ${when(o.eta)}`, status: 'muted' as const })) }]
          : []),
        { heading: 'Dein Inventar', rows: [{ label: 'Freie Tragfähigkeit', value: `${free.toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg`, status: free < 1 ? 'warn' : 'ok' }] },
      ],
      actions,
    });
  }

  ctx.interaction.register({
    id: 'parcel-station',
    object: term,
    range: 2.6,
    name: P.name,
    prompt: () => {
      const n = readyOrders().length;
      return n ? `Sendung abholen (${n})` : 'Terminal bedienen';
    },
    whileHolding: () => 'blocked',
    onInteract: openPanel,
  });

  return {
    openLocker: () => lastOpened,
  };
}
