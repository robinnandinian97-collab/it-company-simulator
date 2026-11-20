import { BoxGeometry, Color, CylinderGeometry, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import type { Collider } from '@/physics/CollisionWorld';
import { SIGNALS } from '@/data/traffic';
import { gameStore } from '@/state/gameStore';
import { CAR_L, CAR_W, TrafficSim, type Obstacle } from '../trafficSim';
import { bodyCircles } from '../vehicleDrive';
import { vehicleDef } from '@/systems/field/fieldservice';
import { isOutdoorAt } from '../outdoor';
import { CarInstances, pickPaint, trafficClass } from '../cars/carFleet';
import { PARKED_CARS } from '../streetFurniture';
import { seeded } from '../textures';

/**
 * KI-Verkehr in der Welt (Außenwelt A5): Simulation `trafficSim.ts` (Port von traffic.gd) mit fester Schrittweite,
 * Darstellung wie in Godot über Instanzen (Karosserie in 8 Farben, Glas, Räder, Scheinwerfer/Rückleuchten – nachts
 * leuchtend), Ampelmasten mit Lichtern je Phase. Jedes KI-Fahrzeug hat einen Kollider (Spieler und Firmenwagen fahren
 * nicht hindurch); Spielfigur und Firmenfahrzeuge sind Hindernisse für den Verkehr.
 */
export interface TrafficHandle {
  readonly sim: TrafficSim;
  /** weitere Hindernisse (z. B. Passanten auf dem Zebrastreifen) */
  extraObstacles?: () => Obstacle[];
  update(dt: number, player: { x: number; z: number }, driving: { x: number; z: number; heading: number; id: string } | null): void;
  setDaylight(day: number): void;
}

const STEP = 1 / 30;
const DELIVERY = new Set(['transporter', 'kastenwagen', 'hochdach']);
const COUNT: Record<string, number> = { kurz: 25, mittel: 40, weit: 55, maximal: 70 };

export function buildTraffic(ctx: WorldContext): TrafficHandle {
  const root = new Object3D();
  root.name = 'traffic';
  root.userData.noBatch = true;
  ctx.scene.add(root);

  // ---------------------------------------------------------------- Fahrzeuge (Mega-Update „Autos“)
  // Zehn Fahrzeugklassen mit eigener Silhouette (cars/carShape.ts), Lack mit Klarlack/Metallic, Räder drehen und
  // lenken, Federung, Brems- und Blinklichter. KI-Verkehr und geparkte Autos teilen ein Instanzsystem.
  let sim: TrafficSim;
  let fleet: CarInstances | null = null;
  let carIds: number[] = [];
  let parkedIds: number[] = [];
  let parkedShown: boolean[] = [];
  let prev: { v: number; dx: number; dz: number }[] = [];
  let colliders: Collider[] = [];
  const pool: Collider[] = [];
  let count = -1;
  let nightNow = 0;
  const rebuild = (n: number) => {
    if (fleet) {
      fleet.root.removeFromParent();
      fleet.root.traverse((o) => (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).dispose());
    }
    for (const c of colliders) c.enabled = false;
    sim = new TrafficSim(n);
    sim.obstacles = () => obstacles;
    fleet = new CarInstances('cars');
    const rnd = seeded(20261121);
    carIds = sim.cars.map((c) => fleet!.add(trafficClass(c.idx), pickPaint(rnd)));
    // Transporter, Kastenwagen und Hochdachkombis liefern aus: kurze Halte am Fahrbahnrand mit Warnblinker
    for (const c of sim.cars) c.delivery = DELIVERY.has(trafficClass(c.idx));
    parkedIds = PARKED_CARS.map((p) => fleet!.add(p.cls, pickPaint(rnd), true));
    parkedShown = PARKED_CARS.map(() => false);
    fleet.build();
    fleet.setNight(nightNow);
    root.add(fleet.root);
    prev = sim.cars.map((c) => ({ v: c.v, dx: c.dir.x, dz: c.dir.z }));
    // Kollider wiederverwenden (CollisionWorld kennt kein Entfernen)
    colliders = sim.cars.map((_, i) => (pool[i] ??= ctx.collision.add(0, 0, 0, 0, 'traffic')));
    count = n;
    acc = 0;
  };
  /** Geparkte Autos: Lage einmal setzen, danach nur bei Wechsel der Detailstufe */
  const parkedNear: boolean[] = [];
  const updateParked = (player: { x: number; z: number }, force: boolean) => {
    PARKED_CARS.forEach((p, i) => {
      const near = Math.hypot(p.x - player.x, p.z - player.z) < 45;
      if (!force && parkedShown[i] && parkedNear[i] === near) return;
      parkedShown[i] = true;
      parkedNear[i] = near;
      fleet!.set(parkedIds[i], { x: p.x, z: p.z, yaw: p.rotY, speed: 0, accel: 0, yawRate: 0, brake: false, indicator: 0 }, 0, player);
    });
  };

  // ---------------------------------------------------------------- Ampeln
  const metal = new MeshStandardMaterial({ color: 0x3b4048, roughness: 0.5, metalness: 0.4 });
  const heads = SIGNALS.flatMap((s) => s.heads.map((h) => ({ ...h, node: s.node })));
  const poles = new InstancedMesh(new CylinderGeometry(0.07, 0.07, 3.2, 6).translate(0, 1.6, 0), metal, heads.length);
  const housings = new InstancedMesh(new BoxGeometry(0.38, 1.1, 0.22).translate(0, 3.55, 0), metal, heads.length);
  const lampMat = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const lamps = new InstancedMesh(new CylinderGeometry(0.12, 0.12, 0.04, 10).rotateX(Math.PI / 2), lampMat, heads.length * 3);
  const o = new Object3D();
  heads.forEach((h, i) => {
    const yaw = Math.atan2(h.dirX, h.dirZ);
    o.position.set(h.x, 0, h.z);
    o.rotation.set(0, yaw, 0);
    o.updateMatrix();
    poles.setMatrixAt(i, o.matrix);
    housings.setMatrixAt(i, o.matrix);
    for (let k = 0; k < 3; k++) {
      o.position.set(h.x + h.dirX * 0.13, 3.9 - k * 0.33, h.z + h.dirZ * 0.13);
      o.updateMatrix();
      lamps.setMatrixAt(i * 3 + k, o.matrix);
    }
  });
  for (const m of [poles, housings, lamps]) {
    m.castShadow = m !== lamps;
    root.add(m);
  }
  for (const h of heads) ctx.collision.addStatic(h.x - 0.12, h.x + 0.12, h.z - 0.12, h.z + 0.12, 'signal');
  const ON = [new Color(1, 0.12, 0.08), new Color(1, 0.72, 0.05), new Color(0.15, 1, 0.4)];
  const OFF = [new Color(0.22, 0.05, 0.04), new Color(0.22, 0.17, 0.03), new Color(0.04, 0.2, 0.08)];
  const lastState: string[] = [];
  const updateLamps = () => {
    let changed = false;
    heads.forEach((h, i) => {
      const st = sim.signalState(h.node, h.axis);
      if (lastState[i] === st) return;
      lastState[i] = st;
      const on = st === 'red' ? 0 : st === 'yellow' ? 1 : 2;
      for (let k = 0; k < 3; k++) lamps.setColorAt(i * 3 + k, k === on ? ON[k] : OFF[k]);
      changed = true;
    });
    if (changed) lamps.instanceColor!.needsUpdate = true;
  };

  // ---------------------------------------------------------------- Hindernisse
  let obstacles: Obstacle[] = [];
  const collectObstacles = (player: { x: number; z: number }, driving: { x: number; z: number; heading: number; id: string } | null) => {
    const out: Obstacle[] = [];
    if (!driving && isOutdoorAt(player.x, player.z)) out.push({ x: player.x, z: player.z, r: 0.45 });
    for (const v of gameStore.getState().fleet.vehicles) {
      const d = vehicleDef(v);
      const pose = driving?.id === v.id ? driving : v;
      for (const c of bodyCircles(pose, d)) out.push({ x: c.x, z: c.z, r: c.r + 0.1 });
    }
    for (const o of handle.extraObstacles?.() ?? []) out.push(o);
    obstacles = out;
  };

  let acc = 0;
  rebuild(COUNT[gameStore.getState().settings.viewDistance] ?? 40);
  updateLamps();

  const handle: TrafficHandle = {
    get sim() {
      return sim;
    },
    update: (dt, player, driving) => {
      const want = COUNT[gameStore.getState().settings.viewDistance] ?? 40;
      if (want !== count) rebuild(want);
      collectObstacles(player, driving);
      acc += Math.min(dt, 0.25);
      let n = 0;
      while (acc >= STEP && n < 6) {
        sim.step(STEP);
        acc -= STEP;
        n++;
      }
      if (!n) return;
      const stepDt = n * STEP;
      updateParked(player, false);
      for (const c of sim.cars) {
        // Beschleunigung und Gierrate aus dem letzten Schritt (Federung, Lenkung, Bremslicht)
        const p = prev[c.idx];
        const accel = (c.v - p.v) / stepDt;
        const cross = p.dx * c.dir.z - p.dz * c.dir.x;
        const yawRate = Math.asin(Math.max(-1, Math.min(1, cross))) / stepDt;
        p.v = c.v;
        p.dx = c.dir.x;
        p.dz = c.dir.z;
        // Blinker: beim Abbiegen und auf den letzten 30 m vor einer Abbiegung
        const turn = !c.seg.isLane ? c.seg.turn : c.next && c.seg.length - c.s < 30 ? c.next.turn : 'straight';
        fleet!.set(
          carIds[c.idx],
          { x: c.pos.x, z: c.pos.z, yaw: Math.atan2(c.dir.x, c.dir.z), speed: c.v, accel, yawRate: -yawRate, brake: accel < -0.7 || c.v < 0.3, indicator: c.hazard ? 2 : c.stopS >= 0 && c.stopS - c.s < 30 ? -1 : turn === 'left' ? 1 : turn === 'right' ? -1 : 0 },
          stepDt,
          player,
        );
        // Kollider: achsenparallele Hülle des Fahrzeugs (Straßen sind achsenparallel), nur in Spielernähe aktiv
        const col = colliders[c.idx];
        const hx = (Math.abs(c.dir.x) * CAR_L + Math.abs(c.dir.z) * CAR_W) / 2;
        const hz = (Math.abs(c.dir.z) * CAR_L + Math.abs(c.dir.x) * CAR_W) / 2;
        col.minX = c.pos.x - hx;
        col.maxX = c.pos.x + hx;
        col.minZ = c.pos.z - hz;
        col.maxZ = c.pos.z + hz;
        col.enabled = Math.abs(c.pos.x - player.x) < 60 && Math.abs(c.pos.z - player.z) < 60;
      }
      fleet!.commit(stepDt);
      updateLamps();
    },
    setDaylight: (day) => {
      nightNow = 1 - day;
      fleet?.setNight(nightNow);
    },
  };
  return handle;
}
