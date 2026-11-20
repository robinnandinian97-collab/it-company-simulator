import { Group, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, type Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import { box, cyl, group, mesh } from '../helpers';
import { screenMaterial } from '../materials';
import { labelTexture } from '../textures';
import type { PlayerController } from '@/player/PlayerController';
import type { Input } from '@/core/Input';
import type { Collider } from '@/physics/CollisionWorld';
import type { PromptModel } from '@/ui/HUD';
import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { HARDWARE } from '@/data/hardware';
import { VEHICLES, inSiteArea, relocateLegacySitePos } from '@/data/fleet';
import { CUSTOMER_PLOTS } from '@/data/city';
import { TripTracker } from '../navigation';
import { COMPANY_GROUNDS } from '@/data/building';
import type { Vehicle } from '@/types/domain';
import { arriveVehicle, cargoUsed, departVehicle, destinations, hasItem, hasWorkshop, loadItem, parkVehicle, placeName, unloadItem, vehicleById, vehicleDef, vehicleName } from '@/systems/field/fieldservice';
import { exitPoint, initialChase, stepDrive, updateChase, type ChaseState, type DriveState } from '../vehicleDrive';
import { openInfo } from './interact';
import { hedgeMesh } from '../vegetation';

/**
 * Außendienst in der Welt: Firmenparkplatz, Fahrzeuge (Modelle, Kollision, Laden/Einsteigen) und Fahren in der Stadt
 * (Außenwelt A2): Fahrmodell nach dem Godot-Fahrzeug (`vehicleDrive.ts`), Kamera hinter dem Fahrzeug, die der Maus
 * folgt und in Fahrt zurückschwenkt. W/S Gas/Bremse, A/D lenken, Leertaste Handbremse, Mausrad Abstand, M Fahrtziel,
 * E aussteigen (im Stand, an einer freien Stelle – danach wieder Ich-Perspektive). Kollision mit allen Boxen der Welt.
 */
export interface FieldHandle {
  roots: Object3D[];
  activate(): void;
  readonly driving: boolean;
  /** Verfolgerkamera (Third Person) – nur während der Fahrt aktiv */
  readonly camera: PerspectiveCamera;
  readonly speedKmh: number;
  /** Ausrichtung des gefahrenen Fahrzeugs (null zu Fuß) */
  readonly heading: number | null;
  /** gefahrenes Fahrzeug (null zu Fuß) */
  readonly drivingId: string | null;
  /** Fahrmodus beenden (Laden / Neues Spiel) */
  reset(): void;
  updateDrive(dt: number, input: Input): void;
  drivePrompt(): PromptModel;
}


const REAR_HIT = new MeshBasicMaterial({ visible: false });

export function buildField(ctx: WorldContext, player: PlayerController, onRearDoor?: (vehicleId: string) => void): FieldHandle {
  const { mats, scene, collision, interaction } = ctx;

  // ---------- Firmenparkplatz östlich des Vorplatzes ----------
  const lot = group('companyLot');
  scene.add(lot);
  const asphalt = new MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.95 });
  const lines = new MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.8 });
  box(14.7, 0.06, 3.6, asphalt, 16.85, -0.03, -1.75, lot, { cast: false });
  for (const x of [9.6, 15.6, 21.6]) box(0.12, 0.005, 3.0, lines, x, 0.002, -1.8, lot, { cast: false });
  // Hecke zur Straße mit der Einfahrt (COMPANY_GROUNDS.driveway, x 11,6–19,6) – dahinter liegt die begehbare Stadt
  const gap = COMPANY_GROUNDS.driveway;
  lot.add(hedgeMesh(6.7, gap.minX, -3.7, -3.4, 0.6, 41));
  lot.add(hedgeMesh(gap.maxX, 24.2, -3.7, -3.4, 0.6, 42));
  lot.add(hedgeMesh(23.9, 24.2, -3.4, 0.05, 0.6, 43));
  collision.add(6.7, gap.minX, -3.75, -3.4, 'lot');
  collision.add(gap.maxX, 24.2, -3.75, -3.4, 'lot');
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
        // Rad als Gruppe: außen einschlagen (Y), innen um die Achse gedreht
        const hub = new Group();
        hub.name = 'animated';
        hub.position.set(sx * (W / 2 - 0.1), 0.33, z);
        hub.userData.frontWheel = z < 0;
        g.add(hub);
        const w = cyl(0.33, 0.33, 0.24, mats.rubber, 0, 0, 0, hub, { seg: 18 });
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
  /**
   * Wo steht das Fahrzeug in der Welt? Wie gespeichert – außer es steht (alter Spielstand, frühere Fahrt mit Zeitsprung)
   * noch am Parkplatz eines Kunden-Innenraums: dann auf dem Stellplatz des Kundengrundstücks in der Stadt.
   */
  const vehiclePose = (v: Vehicle): { x: number; z: number; heading: number } => {
    if (v.at === 'office' || v.at === 'unterwegs') return v;
    const p = relocateLegacySitePos(v.at, v.x, v.z);
    if (!inSiteArea(p.z)) return { ...p, heading: v.heading };
    const plot = CUSTOMER_PLOTS.find((x) => x.customerId === v.at);
    if (!plot) return { ...p, heading: v.heading };
    const others = gameStore.getState().fleet.vehicles.filter((o) => o.id !== v.id && o.at === v.at).length;
    const spot = plot.parking[Math.min(others, plot.parking.length - 1)];
    return { x: spot.x, z: spot.z, heading: Math.atan2(-spot.dirX, -spot.dirZ) };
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
        // Hecktür der Werkstattfahrzeuge: Laderaum mit Arbeitsbank (Außenwelt A4)
        if (onRearDoor && hasWorkshop(v)) {
          const d = vehicleDef(v);
          const rear = box(d.width, 1.8, 0.4, REAR_HIT, 0, 1.0, d.length / 2 + 0.1, obj, { cast: false, receive: false });
          rear.name = 'rearDoor';
          const enterRear = () => {
            if (driving) return;
            onRearDoor(id);
          };
          interaction.register({
            id: `vehicle-rear:${id}`,
            object: rear,
            range: 2.4,
            name: () => {
              const x = vehicleById(id);
              return x ? `${vehicleName(x)} · Hecktür` : 'Hecktür';
            },
            prompt: 'Laderaum betreten (mobile Werkstatt)',
            onInteract: enterRear,
            whileHolding: () => ({ prompt: 'Laderaum betreten (mobile Werkstatt)', run: enterRear }),
            secondary: { prompt: 'Ladung und Einsatz-Checkliste', run: () => openCargo(id) },
          });
        }
      }
      if (driving?.id === v.id) continue;
      const pos = vehiclePose(v);
      car.obj.position.set(pos.x, 0, pos.z);
      car.obj.rotation.y = pos.heading;
      aabb({ ...v, ...pos }, car.collider);
      car.collider.enabled = true;
    }
  };

  // ---------- Fahren (Außenwelt A2: Fahrmodell nach Godot, Third-Person-Kamera nur während der Fahrt) ----------
  let driving: (DriveState & { id: string }) | null = null;
  const trips = new TripTracker();
  let chase: ChaseState | null = null;
  /** Verfolgerkamera – wird ausschließlich beim Fahren gerendert (Game wählt sie über `camera`) */
  const camera = new PerspectiveCamera(70, 1, 0.1, 400);
  camera.rotation.order = 'YXZ';
  const dims = (v: Vehicle) => {
    const d = vehicleDef(v);
    return { length: d.length, width: d.width, height: d.height };
  };
  /** Kamera nachführen (dt = 0: sofort, z. B. beim Einsteigen) */
  const placeCamera = (dt: number, mouse = { dx: 0, dy: 0, wheel: 0 }) => {
    if (!driving || !chase) return;
    const v = vehicleById(driving.id);
    if (!v) return;
    const set = gameStore.getState().settings;
    const pc = player.camera;
    if (camera.fov !== pc.fov || camera.aspect !== pc.aspect) {
      camera.fov = pc.fov;
      camera.aspect = pc.aspect;
      camera.updateProjectionMatrix();
    }
    const sens = 0.0022 * set.mouseSensitivity;
    const pose = updateChase(chase, driving, dims(v), dt, { dx: mouse.dx, dy: mouse.dy * (set.invertY ? -1 : 1), wheel: mouse.wheel }, sens, collision);
    camera.position.set(pose.x, pose.y, pose.z);
    camera.lookAt(pose.tx, pose.ty, pose.tz);
    // Die (unsichtbare) Spielfigur fährt mit: Innen/Außen, Schatten, Passanten und Sichtbarkeit richten sich nach ihr
    player.position.set(driving.x, 0, driving.z);
  };
  const enter = (id: string) => {
    const v = vehicleById(id);
    if (!v) return;
    const car = cars.get(id)!;
    car.collider.enabled = false; // eigene Kollisionsbox stört beim Fahren nicht
    const pos = vehiclePose(v);
    driving = { id, x: pos.x, z: pos.z, heading: pos.heading, speed: 0, steer: 0 };
    trips.reset(id);
    chase = initialChase(v.heading, dims(v));
    gameStore.getState().setField({ at: gameStore.getState().field.at, vehicleId: id });
    sound('door', 0.8);
    placeCamera(0);
    notify('W/S Gas und Bremse · A/D lenken · Leertaste Handbremse · Maus Kamera, Mausrad Abstand · M Fahrtziel · E aussteigen', 'info', `${vehicleName(v)}`);
  };
  /** Position im Spielstand übernehmen (gleiche Kernfunktion wie die Godot-Welt) */
  const park = () => {
    if (!driving) return;
    const err = parkVehicle(driving.id, driving.x, driving.z, driving.heading);
    if (err) console.warn('[Fahrzeug] Parkposition nicht gespeichert:', err);
  };
  const exit = () => {
    if (!driving) return;
    const v = vehicleById(driving.id)!;
    if (Math.abs(driving.speed) > 1.5) {
      notify('Erst anhalten (S bremsen oder Leertaste), dann aussteigen.', 'warning');
      return;
    }
    const spot = exitPoint(driving, dims(v), collision, player.radius);
    if (!spot) {
      notify('Hier ist kein Platz zum Aussteigen.', 'warning');
      return;
    }
    driving.speed = 0;
    park();
    // Blick wie zuletzt die Kamera (nahtloser Wechsel zurück in die Ich-Perspektive)
    const yaw = chase ? chase.yaw : driving.heading;
    driving = null;
    chase = null;
    player.spawn(spot.x, spot.z, yaw, -0.05);
    sound('door', 0.8);
    syncCars();
  };
  /** Vorderräder sichtbar einschlagen */
  const steerWheels = (obj: Group, steer: number) => {
    for (const w of obj.children) if (w.userData.frontWheel) w.rotation.y = steer;
  };
  const updateDrive = (dt: number, input: Input) => {
    if (!driving) return;
    const v = vehicleById(driving.id);
    if (!v) {
      driving = null;
      chase = null;
      return;
    }
    const left = input.isDown('KeyA') || input.isDown('ArrowLeft');
    const right = input.isDown('KeyD') || input.isDown('ArrowRight');
    const inp = {
      throttle: (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) - (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0),
      steer: (left ? 1 : 0) - (right ? 1 : 0),
      handbrake: input.isDown('Space'),
    };
    const before = Math.abs(driving.speed);
    const impact = stepDrive(driving, inp, dt, dims(v), collision);
    // Abfahrt/Ankunft wie in der Godot-Welt (statt Fahrt mit Zeitsprung)
    const ev = trips.update(driving.id, v.at, driving, Math.abs(driving.speed) * 3.6, dt, (zone) => destinations().includes(zone));
    if (ev?.type === 'depart') departVehicle(driving.id);
    else if (ev?.type === 'arrive') arriveVehicle(driving.id, ev.to, ev.meters);
    if (impact > 2 && before > 2) sound('drop', Math.min(1, 0.3 + impact / 12));
    const car = cars.get(driving.id)!;
    car.obj.position.set(driving.x, 0, driving.z);
    car.obj.rotation.y = driving.heading;
    steerWheels(car.obj, driving.steer);
    const { dx, dy } = input.consumeMouse();
    placeCamera(dt, { dx, dy, wheel: input.consumeWheel() });
    if (input.wasPressed('KeyE')) exit();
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
    camera,
    get heading() {
      return driving ? driving.heading : null;
    },
    get drivingId() {
      return driving ? driving.id : null;
    },
    get speedKmh() {
      return driving ? Math.abs(driving.speed) * 3.6 : 0;
    },
    reset: () => {
      driving = null;
      chase = null;
      syncCars();
    },
    updateDrive,
    drivePrompt: () => ({
      name: driving ? `${vehicleName(vehicleById(driving.id)!)} · ${Math.round(Math.abs(driving.speed) * 3.6)} km/h` : undefined,
      focus: false,
      actions: [
        { key: 'W/S', label: 'Gas/Bremse' },
        { key: 'A/D', label: 'Lenken' },
        { key: 'Leertaste', label: 'Handbremse' },
        { key: 'M', label: 'Stadtplan' },
        { key: 'N', label: 'Ziel' },
        { key: 'E', label: 'Aussteigen' },
      ],
    }),
  };
}
