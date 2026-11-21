import { CanvasTexture, Group, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, type Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import type { PlayerController } from '@/player/PlayerController';
import { box, cyl, mesh } from '../helpers';
import { metalShelf, pegboard } from '../props/furniture';
import { screenMaterial } from '../materials';
import { canvasTexture, skyline } from '../textures';
import { deviceModel, DEVICE_HOLD } from './devices';
import { openInfo } from './interact';
import { VAN_ROOM, inVanRoom } from '@/data/fleet';
import { CUSTOMERS } from '@/data/customers';
import { gameStore } from '@/state/gameStore';
import { bus, notify, sound } from '@/core/events';
import type { DeviceType } from '@/types/domain';
import { benchInfo, hasWorkshop, performOnsiteRepair, runOnsiteTest, setOnsiteDiagnosis, storeDeviceInVehicle, takeDeviceFromVehicle, vehicleById, vehicleCargo, vehicleDef, vehicleName } from '@/systems/field/fieldservice';
import { benchPanel } from '../visitPanel';

/**
 * MOBILE IT-WERKSTATT IM TRANSPORTER (Außenwelt A4, nach `godot/scripts/world/van_workshop.gd`).
 *
 * Begehbarer Laderaum als eigene Fläche im Bereich der Standort-Innenräume (VAN_ROOM): Riffelblechboden, verkleidete
 * Wände mit Zurrschienen, LED-Leisten, geöffnete Hecktüren. Arbeitsbank mit ESD-Matte, Schraubstock, Lötstation und
 * Lupenleuchte, drei Schubladen, Werkzeugwand mit dem geladenen Werkzeug, Regal mit den Ersatzteilen im Fahrzeug
 * (Namen und Anzahl aus dem Spielstand), Kabeltrommeln. Die Hecktür eines geparkten Transporters führt hinein, die
 * Hecktür innen (oder einfach hinausgehen) wieder hinter das Fahrzeug.
 *
 * Kundengerät: Solange der Spielstand sagt „Gerät beim Spieler“ (`deviceAt = 'spieler'`), ist es ein tragbarer
 * Gegenstand in der Hand; auf der Arbeitsbank liegt es als Modell. Reparatur im Reparaturfenster (benchPanel).
 */
export interface VanWorkshopHandle {
  /** Laderaum eines Fahrzeugs betreten (Hecktür) */
  enter(vehicleId: string): void;
  /** Fahrzeug, in dessen Laderaum man gerade ist */
  readonly current: string | null;
}

const HIT = new MeshBasicMaterial({ visible: false });
const R = VAN_ROOM;
const HEIGHT = 2.05;
const ZC = (R.minZ + R.maxZ) / 2;
const BENCH = { minX: 31.0, maxX: 32.8, depth: 0.6, top: 0.9 };
const DRAWERS = ['Schrauben & Kleinteile', 'Kabel & Adapter', 'Wärmeleitpaste & Reinigung'];

export function buildVanWorkshop(ctx: WorldContext, player: PlayerController): VanWorkshopHandle {
  const { mats, collision, interaction, items } = ctx;
  const root = new Group();
  root.name = 'vanWorkshop';
  root.userData.noBatch = true;
  ctx.scene.add(root);
  let current: string | null = null;

  // ---------------------------------------------------------------- Raum
  const floorMat = new MeshStandardMaterial({ color: 0x8a9098, roughness: 0.45, metalness: 0.75 });
  const lining = new MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.7 });
  const rail = new MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.4, metalness: 0.7 });
  const L = R.maxX - R.minX;
  const W = R.maxZ - R.minZ;
  box(L + 0.2, 0.04, W + 0.2, floorMat, (R.minX + R.maxX) / 2, -0.02, ZC, root, { cast: false });
  // Riffelung (feine Streifen)
  for (let x = R.minX + 0.15; x < R.maxX; x += 0.3) box(0.04, 0.006, W - 0.1, rail, x, 0.003, ZC, root, { cast: false });
  box(L + 0.2, 0.04, W + 0.2, lining, (R.minX + R.maxX) / 2, HEIGHT + 0.02, ZC, root, { cast: false });
  for (const [z, sgn] of [[R.minZ, -1], [R.maxZ, 1]] as const) {
    box(L + 0.12, HEIGHT, 0.06, lining, (R.minX + R.maxX) / 2, HEIGHT / 2, z + sgn * 0.03, root);
    for (const y of [0.45, 1.25]) box(L, 0.04, 0.02, rail, (R.minX + R.maxX) / 2, y, z - sgn * 0.01, root, { cast: false });
    collision.add(R.minX - 0.3, R.maxX + 0.3, sgn < 0 ? z - 0.3 : z, sgn < 0 ? z : z + 0.3, 'van');
  }
  box(0.06, HEIGHT, W + 0.12, lining, R.maxX + 0.03, HEIGHT / 2, ZC, root); // Trennwand zum Fahrerhaus
  collision.add(R.maxX, R.maxX + 0.3, R.minZ - 0.3, R.maxZ + 0.3, 'van');
  // Hecktüren geöffnet, dahinter der Blick nach draußen
  for (const sgn of [-1, 1]) {
    const leaf = box(0.04, HEIGHT - 0.1, W / 2, lining, R.minX - W / 4 - 0.02, (HEIGHT - 0.1) / 2, ZC + sgn * (W / 2 + 0.02), root);
    leaf.rotation.y = Math.PI / 2;
    leaf.position.set(R.minX - W / 4, (HEIGHT - 0.1) / 2, ZC + sgn * (W / 2 + 0.04));
  }
  box(0.08, 0.16, W, rail, R.minX + 0.04, 0.08, ZC, root, { cast: false }); // Ladekante
  mesh(new PlaneGeometry(12, 6), screenMaterial(skyline(5151)), R.minX - 4, 1.6, ZC, root, { cast: false, receive: false, ry: Math.PI / 2 });
  // LED-Leisten und Licht
  const led = new MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 1.0 });
  for (const z of [R.minZ + 0.35, R.maxZ - 0.35]) box(L - 0.4, 0.02, 0.05, led, (R.minX + R.maxX) / 2, HEIGHT - 0.01, z, root, { cast: false });
  const light = new PointLight(0xf2f6ff, 2.4, 6, 1.6);
  light.position.set((R.minX + R.maxX) / 2, HEIGHT - 0.15, ZC);
  root.add(light);

  // ---------------------------------------------------------------- Arbeitsbank (links, an der Wand minZ)
  const bz = R.minZ + BENCH.depth / 2;
  const bx = (BENCH.minX + BENCH.maxX) / 2;
  const bl = BENCH.maxX - BENCH.minX;
  box(bl, 0.04, BENCH.depth, mats.metalDark, bx, BENCH.top - 0.02, bz, root);
  box(bl - 0.2, 0.006, BENCH.depth - 0.12, new MeshStandardMaterial({ color: 0x47627a, roughness: 0.9 }), bx - 0.05, BENCH.top + 0.003, bz, root, { cast: false }); // ESD-Matte
  box(0.12, 0.08, 0.16, mats.steelGrey, BENCH.maxX - 0.12, BENCH.top + 0.04, bz - 0.08, root); // Schraubstock
  box(0.04, 0.05, 0.2, mats.steelGrey, BENCH.maxX - 0.12, BENCH.top + 0.1, bz - 0.08, root);
  box(0.16, 0.08, 0.12, mats.plasticBlack, BENCH.minX + 0.15, BENCH.top + 0.04, bz - 0.15, root); // Lötstation
  cyl(0.012, 0.012, 0.16, mats.plasticGrey, BENCH.minX + 0.3, BENCH.top + 0.08, bz - 0.15, root, { rz: 0.9, seg: 8 });
  cyl(0.01, 0.01, 0.5, mats.steelGrey, BENCH.minX + 0.45, BENCH.top + 0.25, R.minZ + 0.08, root, { seg: 8 }); // Lupenleuchte
  cyl(0.09, 0.09, 0.03, mats.plasticWhite, BENCH.minX + 0.45, BENCH.top + 0.5, R.minZ + 0.25, root, { rx: 0.5, seg: 20 });
  collision.add(BENCH.minX - 0.05, BENCH.maxX + 0.05, R.minZ, R.minZ + BENCH.depth, 'bench');
  // Schubladen (Unterschrank)
  const drawers: { g: Group; open: boolean }[] = [];
  const dw = bl / 3;
  DRAWERS.forEach((label, i) => {
    const g = new Group();
    g.name = `drawer-van-${i}`;
    g.position.set(BENCH.minX + dw * (i + 0.5), 0, R.minZ + BENCH.depth - 0.02);
    root.add(g);
    box(dw - 0.04, 0.7, 0.03, mats.plasticGrey, 0, 0.45, 0, g);
    box(0.18, 0.025, 0.03, mats.steelGrey, 0, 0.72, 0.03, g, { cast: false });
    const hit = box(dw - 0.04, 0.7, 0.2, HIT, 0, 0.45, 0.05, g, { cast: false, receive: false });
    const d = { g, open: false };
    drawers.push(d);
    interaction.register({
      id: `van:drawer:${i}`,
      object: hit,
      range: 2.2,
      name: `Schublade: ${label}`,
      prompt: () => (d.open ? 'Schließen' : 'Öffnen'),
      onInteract: () => {
        d.open = !d.open;
        g.position.z = R.minZ + BENCH.depth - 0.02 + (d.open ? 0.28 : 0);
        sound('drawer', 0.6);
        if (d.open) notify(label, 'info', 'Schublade');
      },
    });
  });
  // Werkzeugwand über der Bank (zeigt das geladene Werkzeug)
  const wall = pegboard(mats, bl, 0.75);
  wall.position.set(bx, 1.2, R.minZ + 0.01);
  root.add(wall);
  const toolTex = canvasTexture(512, 192, () => undefined, false);
  mesh(new PlaneGeometry(bl - 0.3, 0.32), screenMaterial(toolTex), bx, 1.62, R.minZ + 0.04, root, { cast: false, receive: false });
  // Gerät auf der Bank
  const benchSpot = new Group();
  benchSpot.position.set(bx - 0.15, BENCH.top + 0.006, bz + 0.05);
  root.add(benchSpot);
  let benchModel: { ticketId: string; obj: Object3D } | null = null;

  // ---------------------------------------------------------------- Regal (rechts) und Kabeltrommeln
  const shelf = metalShelf(mats, 2.0, 1.8, 0.42, 77);
  shelf.position.set(31.9, 0, R.maxZ - 0.22);
  shelf.rotation.y = Math.PI;
  root.add(shelf);
  collision.add(30.85, 32.95, R.maxZ - 0.45, R.maxZ, 'shelf');
  const partsTex = canvasTexture(512, 384, () => undefined, false);
  mesh(new PlaneGeometry(1.0, 0.75), screenMaterial(partsTex), 32.55, 1.3, R.maxZ - 0.46, root, { cast: false, receive: false, ry: Math.PI });
  for (const [x, r] of [[33.05, 0.28], [32.98, 0.2]] as const) {
    cyl(r, r, 0.22, mats.plasticBlack, x, r, R.minZ + 0.9 + (r < 0.25 ? 0.5 : 0), root, { rx: Math.PI / 2, seg: 20 });
    cyl(r * 0.6, r * 0.6, 0.23, x === 33.05 ? mats.cableBlue : mats.cableYellow, x, r, R.minZ + 0.9 + (r < 0.25 ? 0.5 : 0), root, { rx: Math.PI / 2, seg: 20 });
  }
  collision.add(32.75, R.maxX, R.minZ + 0.6, R.minZ + 1.6, 'drums');

  const draw = (tex: CanvasTexture, title: string, lines: string[]) => {
    const c = tex.image as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1d2836';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#3b8cff';
    g.fillRect(0, 0, c.width, 6);
    g.fillStyle = '#f0f4fa';
    g.font = 'bold 30px system-ui, sans-serif';
    g.fillText(title, 18, 44);
    g.font = '24px system-ui, sans-serif';
    g.fillStyle = '#c9d4e2';
    const rows = lines.length ? lines : ['– leer –'];
    rows.slice(0, Math.floor((c.height - 70) / 30)).forEach((l, i) => g.fillText(l, 18, 82 + i * 30, c.width - 36));
    tex.needsUpdate = true;
  };
  const refreshLabels = () => {
    if (!current) return;
    const cargo = vehicleCargo(current);
    if ('error' in cargo) return;
    draw(toolTex, 'Werkzeug', cargo.items.filter((i) => i.tool).map((i) => `${i.name}${i.builtIn ? ' (fest eingebaut)' : ''}`));
    draw(partsTex, `Ersatzteile · ${cargo.used}/${cargo.capacity}`, cargo.items.filter((i) => !i.tool).map((i) => `${i.count}× ${i.name}`));
  };

  // ---------------------------------------------------------------- Ein- und Ausgang
  const exit = () => {
    const v = current ? vehicleById(current) : undefined;
    current = null;
    if (!v) return bus.emit('player:teleport', { x: 15, z: -2, yaw: 0 });
    const d = vehicleDef(v);
    const back = { x: Math.sin(v.heading), z: Math.cos(v.heading) };
    const left = { x: -Math.cos(v.heading), z: Math.sin(v.heading) };
    const spots = [1.0, 1.6].flatMap((k) => [
      { x: v.x + back.x * (d.length / 2 + k), z: v.z + back.z * (d.length / 2 + k) },
      { x: v.x + left.x * (d.width / 2 + k), z: v.z + left.z * (d.width / 2 + k) },
      { x: v.x - left.x * (d.width / 2 + k), z: v.z - left.z * (d.width / 2 + k) },
    ]);
    const spot = spots.find((p) => !collision.overlaps(p, player.radius)) ?? spots[0];
    sound('door', 0.7);
    bus.emit('player:teleport', { x: spot.x, z: spot.z, yaw: v.heading + Math.PI });
  };
  const doorHit = box(0.3, HEIGHT, W, HIT, R.minX - 0.1, HEIGHT / 2, ZC, root, { cast: false, receive: false });
  interaction.register({
    id: 'van:reardoor',
    object: doorHit,
    range: 2.4,
    name: 'Hecktür',
    prompt: 'Laderaum verlassen',
    onInteract: exit,
    whileHolding: () => ({ prompt: 'Laderaum verlassen', run: exit }),
  });
  // Einfach hinausgehen funktioniert auch
  ctx.updaters.push((_dt, _el, p) => {
    if (current && p.x < R.minX - 0.25 && inVanRoom(p.x, p.z)) exit();
  });

  // ---------------------------------------------------------------- Arbeitsbank bedienen
  const onBench = () => {
    const s = gameStore.getState();
    return s.tickets.find((t) => t.onsite?.deviceAt === 'fahrzeug' && t.onsite.deviceVehicle === current && t.status === 'in_bearbeitung') ?? null;
  };
  const openBench = (ticketId: string) => {
    const info = benchInfo(ticketId);
    if ('error' in info) return notify(info.error, 'warning');
    const again = () => openBench(ticketId);
    openInfo(
      benchPanel(info, {
        test: (id) => {
          const r = runOnsiteTest(ticketId, id);
          if ('error' in r) notify(r.error, 'warning', 'Prüfung');
          again();
        },
        diagnose: (fault) => {
          const err = fault ? setOnsiteDiagnosis(ticketId, fault as never) : 'Bitte eine Ursache wählen.';
          if (err) notify(err, 'warning', 'Diagnose');
          again();
        },
        repair: () => {
          const r = performOnsiteRepair(ticketId);
          if ('error' in r) notify(r.error, 'warning', 'Reparatur');
          else notify(r.text, r.ok ? 'success' : 'warning', r.ok ? 'Repariert' : 'Fehlversuch');
          refreshLabels();
          again();
        },
        takeOff: () => {
          if (items.heldId) return notify('Leg zuerst ab, was du in der Hand hast (Q).', 'warning');
          const err = takeDeviceFromVehicle(ticketId);
          if (err) notify(err, 'warning');
        },
      }),
    );
  };
  const benchHit = box(bl, 0.6, BENCH.depth + 0.1, HIT, bx, BENCH.top + 0.2, bz, root, { cast: false, receive: false });
  interaction.register({
    id: 'van:bench',
    object: benchHit,
    range: 2.2,
    name: 'Arbeitsbank',
    prompt: () => (onBench() ? 'Gerät prüfen und reparieren' : 'Arbeitsbank (leer)'),
    onInteract: () => {
      const t = onBench();
      if (t) openBench(t.id);
      else notify('Leg ein Kundengerät auf die Bank: beim Kunden klingeln und das Gerät entgegennehmen.', 'info', 'Arbeitsbank');
    },
    whileHolding: (held) => {
      if (!held.startsWith('onsite:')) return 'blocked';
      return {
        prompt: 'Gerät auf die Arbeitsbank legen',
        run: () => {
          const err = current ? storeDeviceInVehicle(held.slice('onsite:'.length), current) : 'Kein Fahrzeug.';
          if (err) notify(err, 'warning', 'Arbeitsbank');
          else sound('place');
        },
      };
    },
  });

  // ---------------------------------------------------------------- Kundengeräte (Hand / Arbeitsbank) aus dem Spielstand
  const registered = new Map<string, string>(); // ticketId → itemId
  const sync = () => {
    const s = gameStore.getState();
    const inHand = new Map<string, { type: DeviceType; customer: string }>();
    let bench: { ticketId: string; type: DeviceType } | null = null;
    for (const t of s.tickets) {
      const j = t.onsite;
      if (!j?.deviceType) continue;
      if (j.deviceAt === 'spieler' && t.status === 'in_bearbeitung') inHand.set(t.id, { type: j.deviceType as DeviceType, customer: CUSTOMERS.find((c) => c.id === t.customerId)?.name ?? '' });
      if (j.deviceAt === 'fahrzeug' && j.deviceVehicle === current && t.status === 'in_bearbeitung') bench = { ticketId: t.id, type: j.deviceType as DeviceType };
    }
    for (const [ticketId, itemId] of registered) {
      if (inHand.has(ticketId)) continue;
      items.unregister(itemId);
      registered.delete(ticketId);
    }
    for (const [ticketId, d] of inHand) {
      if (registered.has(ticketId)) continue;
      const id = `onsite:${ticketId}`;
      const obj = deviceModel(mats, d.type);
      obj.position.set(player.position.x, 0, player.position.z);
      ctx.scene.add(obj);
      items.register({ id, name: `Kundengerät · ${d.customer}`, object: obj, hold: DEVICE_HOLD[d.type] });
      registered.set(ticketId, id);
      if (!items.heldId) items.pickUp(id, true);
    }
    if (benchModel && benchModel.ticketId !== bench?.ticketId) {
      benchModel.obj.removeFromParent();
      benchModel = null;
    }
    if (bench && !benchModel) {
      const obj = deviceModel(mats, bench.type);
      benchSpot.add(obj);
      benchModel = { ticketId: bench.ticketId, obj };
    }
    refreshLabels();
  };
  let key = '';
  gameStore.subscribe((s) => {
    const k = s.tickets.map((t) => (t.onsite?.deviceType ? `${t.id}:${t.onsite.deviceAt}:${t.onsite.deviceVehicle ?? ''}:${t.status}` : '')).join('|') + `|${current}|` + s.fleet.vehicles.map((v) => JSON.stringify(v.inventory)).join('');
    if (k === key) return;
    key = k;
    sync();
  });
  window.setTimeout(sync, 0);

  return {
    enter: (vehicleId) => {
      const v = vehicleById(vehicleId);
      if (!v) return;
      if (!hasWorkshop(v)) return notify(`${vehicleName(v)} hat keinen Werkstattausbau.`, 'info');
      current = vehicleId;
      key = '';
      sync();
      sound('door', 0.7);
      bus.emit('player:teleport', { x: R.minX + 0.7, z: ZC, yaw: -Math.PI / 2 });
    },
    get current() {
      return current;
    },
  };
}
