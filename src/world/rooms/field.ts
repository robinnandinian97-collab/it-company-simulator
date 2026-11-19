import { Group, MeshStandardMaterial, PlaneGeometry, Vector3, type Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import { box, cyl, group, mesh } from '../helpers';
import { screenMaterial } from '../materials';
import { labelTexture, skyline } from '../textures';
import type { PlayerController } from '@/player/PlayerController';
import type { Input } from '@/core/Input';
import type { Collider } from '@/physics/CollisionWorld';
import type { PromptModel } from '@/ui/HUD';
import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney } from '@/core/format';
import { HARDWARE } from '@/data/hardware';
import { COMPANY_PARKING, VEHICLES, sitePose } from '@/data/fleet';
import type { Vehicle } from '@/types/domain';
import type { InfoRow } from '@/types/ui';
import { cargoUsed, destinations, hasItem, loadItem, missingFor, placeName, travel, tripInfo, unloadItem, vehicleById, vehicleDef, vehicleName } from '@/systems/field/fieldservice';
import { openInfo } from './interact';

/**
 * Außendienst in der Welt: Firmenparkplatz, Fahrzeuge (Modelle, Kollision, Laden/Einsteigen) und eine einfache
 * Fahrsteuerung (kinematisch, ohne Fahrphysik): W/S Gas/Bremse, A/D lenken, Maus umsehen, M Fahrtziel, E aussteigen.
 * Das Fahrzeug prallt an allen Kollisionsboxen der Welt ab (Gebäude, Hecken, andere Fahrzeuge).
 */
export interface FieldHandle {
  roots: Object3D[];
  activate(): void;
  readonly driving: boolean;
  /** Fahrmodus beenden (Laden / Neues Spiel) */
  reset(): void;
  updateDrive(dt: number, input: Input): void;
  drivePrompt(): PromptModel;
}

const MAX_FWD = 7;
const MAX_REV = 2.5;

export function buildField(ctx: WorldContext, player: PlayerController): FieldHandle {
  const { mats, scene, collision, interaction } = ctx;

  // ---------- Firmenparkplatz östlich des Vorplatzes ----------
  const lot = group('companyLot');
  scene.add(lot);
  const asphalt = new MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.95 });
  const lines = new MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.8 });
  box(14.7, 0.06, 3.6, asphalt, 16.85, -0.03, -1.75, lot, { cast: false });
  for (const x of [9.6, 15.6, 21.6]) box(0.12, 0.005, 3.0, lines, x, 0.002, -1.8, lot, { cast: false });
  box(14.7, 0.5, 0.3, mats.leafDark, 16.85, 0.25, -3.55, lot);
  box(0.3, 0.5, 3.6, mats.leafDark, 24.05, 0.25, -1.75, lot);
  const back = mesh(new PlaneGeometry(20, 7), screenMaterial(skyline(4242)), 17, 1.4, -4.4, lot, { cast: false, receive: false });
  back.userData.outside = true;
  collision.add(6.7, 24.2, -3.75, -3.4, 'lot');
  collision.add(23.9, 24.2, -3.75, 0, 'lot');
  collision.add(6.45, 6.75, -3.75, -2.6, 'lot'); // schließt den Bereich südlich der Heckenlücke
  // Der Spieler darf durch die Heckenlücke vom Vorplatz auf den Parkplatz (Besucher kommen von dort)
  for (const c of collision.colliders) if (c.tag === 'gate') c.enabled = false;
  const lotSign = mesh(new PlaneGeometry(1.2, 0.3), screenMaterial(labelTexture(['P · Firmenfahrzeuge'], { w: 512, h: 128, font: 48 })), 9.6, 2.2, -0.12, lot, { cast: false, ry: Math.PI });
  lotSign.rotation.y = Math.PI;

  // ---------- Fahrzeuge ----------
  interface Car {
    id: string;
    obj: Group;
    collider: Collider;
  }
  const cars = new Map<string, Car>();
  const vanModel = (v: Vehicle): Group => {
    const d = vehicleDef(v);
    const g = group('vehicle');
    const body = new MeshStandardMaterial({ color: d.color, roughness: 0.45, metalness: 0.3 });
    const glass = new MeshStandardMaterial({ color: 0x1a2430, roughness: 0.1, metalness: 0.6 });
    const L = d.length;
    const W = d.width;
    const H = d.height;
    // Laderaum (hinten) und Fahrerhaus (vorne = lokal −Z)
    box(W, H - 0.35, L * 0.68, body, 0, 0.35 + (H - 0.35) / 2, L * 0.16, g);
    box(W, (H - 0.35) * 0.78, L * 0.32, body, 0, 0.35 + ((H - 0.35) * 0.78) / 2, -L * 0.34, g);
    box(W - 0.1, (H - 0.35) * 0.32, 0.04, glass, 0, 0.35 + (H - 0.35) * 0.58, -L / 2 + 0.02, g, { cast: false });
    for (const sx of [-1, 1]) box(0.04, (H - 0.35) * 0.28, L * 0.2, glass, sx * (W / 2 + 0.01), 0.35 + (H - 0.35) * 0.58, -L * 0.32, g, { cast: false });
    box(W + 0.04, 0.2, 0.12, mats.plasticBlack, 0, 0.42, -L / 2, g);
    box(W + 0.04, 0.2, 0.12, mats.plasticBlack, 0, 0.42, L / 2, g);
    for (const sx of [-1, 1]) {
      const logo = mesh(new PlaneGeometry(L * 0.5, 0.42), screenMaterial(labelTexture(['NEXUS IT SYSTEMS', 'Vor-Ort-Service · 0221 4711-0'], { w: 512, h: 128, bg: '#1d2836', fg: '#f0f4fa', accent: '#3b8cff', font: 30 })), sx * (W / 2 + 0.012), 1.25, L * 0.16, g, { cast: false, ry: sx * Math.PI / 2 });
      logo.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      for (const z of [-L * 0.32, L * 0.32]) {
        const w = cyl(0.33, 0.33, 0.24, mats.rubber, sx * (W / 2 - 0.1), 0.33, z, g, { seg: 18 });
        w.rotation.z = Math.PI / 2;
      }
    }
    const plate = mesh(new PlaneGeometry(0.52, 0.12), screenMaterial(labelTexture([v.plate], { w: 256, h: 64, bg: '#f4f6f8', fg: '#111', accent: '', font: 40, align: 'center' })), 0, 0.42, L / 2 + 0.07, g, { cast: false });
    plate.userData.plate = true;
    return g;
  };
  const aabb = (v: Vehicle, c: Collider) => {
    const d = vehicleDef(v);
    const along = Math.abs(Math.sin(v.heading)) > 0.7; // Längsachse in X-Richtung
    const hx = (along ? d.length : d.width) / 2;
    const hz = (along ? d.width : d.length) / 2;
    c.minX = v.x - hx;
    c.maxX = v.x + hx;
    c.minZ = v.z - hz;
    c.maxZ = v.z + hz;
  };
  const syncCars = () => {
    const s = gameStore.getState();
    const ids = new Set(s.fleet.vehicles.map((v) => v.id));
    for (const [id, car] of cars) {
      if (!ids.has(id)) {
        car.obj.removeFromParent();
        car.collider.enabled = false;
        interaction.unregister(`vehicle:${id}`);
        cars.delete(id);
      }
    }
    for (const v of s.fleet.vehicles) {
      let car = cars.get(v.id);
      if (!car) {
        const obj = vanModel(v);
        scene.add(obj);
        car = { id: v.id, obj, collider: collision.add(0, 0, 0, 0, 'vehicle') };
        cars.set(v.id, car);
        const id = v.id;
        interaction.register({
          id: `vehicle:${id}`,
          object: obj,
          range: 3.2,
          name: () => {
            const x = vehicleById(id);
            return x ? vehicleName(x) : 'Fahrzeug';
          },
          prompt: 'Einsteigen',
          onInteract: () => enter(id),
          secondary: { prompt: 'Ladung und Einsatz-Checkliste', run: () => openCargo(id) },
        });
      }
      if (driving?.id === v.id) continue;
      car.obj.position.set(v.x, 0, v.z);
      car.obj.rotation.y = v.heading;
      aabb(v, car.collider);
      car.collider.enabled = true;
    }
  };

  // ---------- Fahren ----------
  let driving: { id: string; x: number; z: number; heading: number; speed: number; look: number; pitch: number } | null = null;
  const tmp = new Vector3();
  const seatCamera = () => {
    if (!driving) return;
    const v = vehicleById(driving.id)!;
    const d = vehicleDef(v);
    const f = { x: -Math.sin(driving.heading), z: -Math.cos(driving.heading) };
    const r = { x: Math.cos(driving.heading), z: -Math.sin(driving.heading) };
    // Fahrersitz: links vorne
    const sx = driving.x + f.x * (d.length * 0.18) - r.x * (d.width * 0.22);
    const sz = driving.z + f.z * (d.length * 0.18) - r.z * (d.width * 0.22);
    player.seat(sx, sz, 0.35 + (d.height - 0.35) * 0.62, driving.heading + driving.look, driving.pitch);
  };
  const enter = (id: string) => {
    const v = vehicleById(id);
    if (!v) return;
    const car = cars.get(id)!;
    car.collider.enabled = false; // eigene Kollisionsbox stört beim Fahren nicht
    driving = { id, x: v.x, z: v.z, heading: v.heading, speed: 0, look: 0, pitch: -0.1 };
    gameStore.getState().setField({ at: gameStore.getState().field.at, vehicleId: id });
    sound('door', 0.8);
    seatCamera();
    notify('W/S Gas und Bremse · A/D lenken · M Fahrtziel wählen · E aussteigen', 'info', `${vehicleName(v)}`);
  };
  /** Position im Spielstand übernehmen */
  const park = () => {
    if (!driving) return;
    const d = driving;
    gameStore.getState().updateFleet((f) => {
      const x = f.vehicles.find((y) => y.id === d.id);
      if (x) Object.assign(x, { x: d.x, z: d.z, heading: d.heading });
    });
  };
  const exit = () => {
    if (!driving) return;
    const v = vehicleById(driving.id)!;
    const d = vehicleDef(v);
    park();
    const r = { x: Math.cos(driving.heading), z: -Math.sin(driving.heading) };
    // Aussteigen links (Fahrerseite), sonst rechts
    for (const side of [-1, 1]) {
      tmp.set(driving.x + r.x * side * (d.width / 2 + 0.55), 0, driving.z + r.z * side * (d.width / 2 + 0.55));
      const probe = { x: tmp.x, z: tmp.z };
      collision.resolveCircle(probe, player.radius);
      if (Math.hypot(probe.x - tmp.x, probe.z - tmp.z) < 0.05) {
        const yaw = driving.heading + driving.look;
        driving = null;
        player.spawn(tmp.x, tmp.z, yaw);
        sound('door', 0.8);
        syncCars();
        return;
      }
    }
    notify('Hier ist kein Platz zum Aussteigen.', 'warning');
  };
  const updateDrive = (dt: number, input: Input) => {
    if (!driving) return;
    const v = vehicleById(driving.id);
    if (!v) {
      driving = null;
      return;
    }
    const d = vehicleDef(v);
    const { dx, dy } = input.consumeMouse();
    driving.look = Math.max(-1.7, Math.min(1.7, driving.look - dx * 0.0022));
    driving.pitch = Math.max(-0.8, Math.min(0.5, driving.pitch - dy * 0.0022));
    const throttle = (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) - (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0);
    const steer = (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0) - (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0);
    if (throttle) driving.speed += throttle * (Math.sign(driving.speed) === -throttle ? 9 : 3.5) * dt;
    else driving.speed -= Math.sign(driving.speed) * Math.min(Math.abs(driving.speed), 4 * dt);
    driving.speed = Math.max(-MAX_REV, Math.min(MAX_FWD, driving.speed));
    driving.heading += steer * (driving.speed / (d.length * 0.6)) * 0.55 * dt;
    const nx = driving.x - Math.sin(driving.heading) * driving.speed * dt;
    const nz = driving.z - Math.cos(driving.heading) * driving.speed * dt;
    // Kollision: Kreise an Front und Heck gegen alle Kollisionsboxen
    let blocked = false;
    for (const off of [-0.32, 0, 0.32]) {
      const p = { x: nx - Math.sin(driving.heading) * d.length * off * -1, z: nz - Math.cos(driving.heading) * d.length * off * -1 };
      const q = { ...p };
      collision.resolveCircle(q, d.width / 2);
      if (Math.hypot(q.x - p.x, q.z - p.z) > 0.001) blocked = true;
    }
    if (blocked) {
      if (Math.abs(driving.speed) > 2) sound('drop', 0.6);
      driving.speed = 0;
    } else {
      driving.x = nx;
      driving.z = nz;
    }
    const car = cars.get(driving.id)!;
    car.obj.position.set(driving.x, 0, driving.z);
    car.obj.rotation.y = driving.heading;
    seatCamera();
    if (input.wasPressed('KeyE')) exit();
    else if (input.wasPressed('KeyM')) openRoutes();
  };

  // ---------- Fahrtziel ----------
  const openRoutes = () => {
    if (!driving) return;
    const s = gameStore.getState();
    const v = vehicleById(driving.id)!;
    if (Math.abs(driving.speed) > 0.5) return notify('Erst anhalten.', 'warning');
    park();
    const dests = destinations(s).filter((d) => d !== v.at);
    const rows: InfoRow[] = dests.map((to) => {
      const trip = tripInfo(v, to);
      const jobs = s.tickets.filter((t) => t.kind === 'onsite' && t.status === 'in_bearbeitung' && t.customerId === to);
      const miss = jobs.flatMap((t) => [...missingFor(v, t.onsite!).tools, ...missingFor(v, t.onsite!).parts]);
      return {
        label: placeName(to),
        value: `${trip.km} km · ca. ${trip.minutes} Min. · ${formatMoney(trip.cost)}${jobs.length ? ` · ${jobs.map((t) => t.number).join(', ')}` : ''}${miss.length ? ` · fehlt: ${[...new Set(miss)].map((id) => HARDWARE[id]?.name ?? id).join(', ')}` : ''}`,
        status: miss.length ? 'warn' : undefined,
      };
    });
    openInfo({
      title: 'Fahrtziel wählen',
      subtitle: `${vehicleName(v)} · Standort: ${placeName(v.at)} · ${formatClock(s.time.minute)} Uhr`,
      tag: 'Außendienst',
      sections: [
        { heading: 'Ziele', rows: rows.length ? rows : [{ label: '–', value: 'Keine Ziele: Nimm zuerst einen Außendienstauftrag an.', status: 'muted' }] },
        { heading: 'Hinweis', text: 'Die Fahrt läuft über die Spielzeit; Kraftstoff und Verschleiß werden je Kilometer gebucht. Werkzeug und Material lassen sich nur auf dem Firmenparkplatz laden.' },
      ],
      actions: dests.map((to, i) => ({
        label: `Losfahren: ${placeName(to)}`,
        primary: i === 0,
        onClick: () => {
          if (!driving) return true;
          const pose = to === 'office' ? homeSpot(v.id) : sitePose(to);
          const err = travel(v.id, to, pose);
          if (err) {
            notify(err, 'warning');
            return false;
          }
          driving.x = pose.x;
          driving.z = pose.z;
          driving.heading = pose.heading;
          driving.speed = 0;
          driving.look = 0;
          const car = cars.get(v.id)!;
          car.obj.position.set(pose.x, 0, pose.z);
          car.obj.rotation.y = pose.heading;
          seatCamera();
          sound('door', 0.5);
          return true;
        },
      })),
    });
  };
  const homeSpot = (id: string) => {
    const s = gameStore.getState();
    const idx = Math.max(0, s.fleet.vehicles.findIndex((v) => v.id === id));
    return COMPANY_PARKING[idx % COMPANY_PARKING.length];
  };

  // ---------- Ladung ----------
  const openCargo = (id: string) => {
    const s = gameStore.getState();
    const v = vehicleById(id, s);
    if (!v) return;
    const d = VEHICLES[v.type];
    const name = (c: string) => HARDWARE[c]?.name ?? c;
    const loaded = Object.entries(v.inventory).map(([c, n]) => ({ label: name(c), value: `${n} Stück` }));
    const jobs = s.tickets.filter((t) => t.kind === 'onsite' && t.status === 'in_bearbeitung');
    const stock = Object.entries(s.inventory).filter(([, n]) => n > 0);
    openInfo({
      title: vehicleName(v),
      subtitle: `Stauraum ${cargoUsed(v)} / ${d.capacity} · steht bei: ${placeName(v.at)} · ${v.km} km gefahren`,
      tag: 'Fahrzeug',
      sections: [
        { heading: 'Ladung', rows: loaded.length ? loaded : [{ label: '–', value: 'leer', status: 'muted' }] },
        ...(d.builtInTools?.length ? [{ heading: 'Fest eingebaut', list: d.builtInTools.map(name) }] : []),
        {
          heading: 'Checkliste offene Außendienstaufträge',
          rows: jobs.length
            ? jobs.flatMap((t) => [
                ...t.onsite!.tools.map((x) => ({ label: `${t.number} Werkzeug`, value: name(x), status: hasItem(v, x) ? ('ok' as const) : ('error' as const) })),
                ...t.onsite!.parts.map((x) => ({ label: `${t.number} Material`, value: name(x), status: (v.inventory[x] ?? 0) > 0 ? ('ok' as const) : ('error' as const) })),
              ])
            : [{ label: '–', value: 'Keine angenommenen Außendienstaufträge.', status: 'muted' as const }],
        },
        {
          heading: 'Beladen / Entladen',
          fields: [
            { id: 'item', label: 'Artikel (Firmenlager → Fahrzeug)', type: 'select', options: stock.length ? stock.map(([c, n]) => ({ value: c, label: `${name(c)} (${n} im Lager)` })) : [{ value: '', label: 'Lager ist leer' }] },
            { id: 'back', label: 'Artikel (Fahrzeug → Firmenlager)', type: 'select', options: loaded.length ? Object.keys(v.inventory).map((c) => ({ value: c, label: name(c) })) : [{ value: '', label: 'Fahrzeug ist leer' }] },
            { id: 'qty', label: 'Menge', type: 'select', options: ['1', '2', '3', '5'].map((q) => ({ value: q, label: q })), value: '1' },
          ],
          text: v.at === 'office' ? 'Werkzeuge und Ersatzteile kaufst du im Großhandel; sie liegen dann im Firmenlager.' : 'Beladen und Entladen geht nur auf dem Firmenparkplatz.',
        },
      ],
      actions: [
        {
          label: 'Einladen',
          primary: true,
          onClick: (vals) => {
            const err = vals.item ? loadItem(id, String(vals.item), Number(vals.qty)) : 'Nichts ausgewählt.';
            if (err) notify(err, 'warning', 'Nicht möglich');
            else sound('store', 0.6);
            openCargo(id);
            return false;
          },
        },
        {
          label: 'Ausladen',
          onClick: (vals) => {
            const err = vals.back ? unloadItem(id, String(vals.back), Number(vals.qty)) : 'Nichts ausgewählt.';
            if (err) notify(err, 'warning', 'Nicht möglich');
            else sound('store', 0.6);
            openCargo(id);
            return false;
          },
        },
      ],
    });
  };

  let ready = false;
  return {
    roots: [lot],
    activate: () => {
      ready = true;
      syncCars();
      let key = '';
      gameStore.subscribe((s) => {
        const k = s.fleet.vehicles.map((v) => `${v.id}${v.x}${v.z}${v.heading}`).join('|');
        if (k !== key && ready) {
          key = k;
          syncCars();
        }
      });
    },
    get driving() {
      return !!driving;
    },
    reset: () => {
      driving = null;
      syncCars();
    },
    updateDrive,
    drivePrompt: () => ({
      name: driving ? vehicleName(vehicleById(driving.id)!) : undefined,
      focus: false,
      actions: [
        { key: 'W/S', label: 'Gas/Bremse' },
        { key: 'A/D', label: 'Lenken' },
        { key: 'M', label: 'Fahrtziel' },
        { key: 'E', label: 'Aussteigen' },
      ],
    }),
  };
}
