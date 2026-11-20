import { BoxGeometry, Color, CylinderGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Object3D, type BufferGeometry, type Material } from 'three';
import type { WorldContext } from '../WorldContext';
import type { Collider } from '@/physics/CollisionWorld';
import { SIGNALS } from '@/data/traffic';
import { gameStore } from '@/state/gameStore';
import { CAR_L, CAR_W, TrafficSim, type Obstacle } from '../trafficSim';
import { bodyCircles } from '../vehicleDrive';
import { vehicleDef } from '@/systems/field/fieldservice';
import { isOutdoorAt } from '../outdoor';
import { CAR_TYPES, carGeometries } from '../carModel';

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
const COUNT: Record<string, number> = { kurz: 25, mittel: 40, weit: 55, maximal: 70 };

export function buildTraffic(ctx: WorldContext): TrafficHandle {
  const root = new Object3D();
  root.name = 'traffic';
  root.userData.noBatch = true;
  ctx.scene.add(root);

  // ---------------------------------------------------------------- Fahrzeug-Geometrie (Front = lokal +Z)
  // Grafik-Update: Pkw mit Profil (Haube, schräge Scheiben, Dach, Heck), Radhäusern, Stoßfängern und Spiegeln
  const car = carGeometries({ ...CAR_TYPES[1], l: CAR_L, w: CAR_W });
  const bodyGeo = car.body;
  const cabinGeo = car.glass;
  const wheelGeo = car.dark;
  const headGeo = car.head;
  const tailGeo = car.tail;
  const paint = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.35 });
  const glass = new MeshStandardMaterial({ color: 0x1b2631, roughness: 0.05, metalness: 0.5 });
  const tire = new MeshStandardMaterial({ color: 0x16181b, roughness: 0.85 });
  const headMat = new MeshStandardMaterial({ color: 0xfff6d8, emissive: new Color(0xfff2c0), emissiveIntensity: 0.2 });
  const tailMat = new MeshStandardMaterial({ color: 0x8f1d17, emissive: new Color(0xff2a1a), emissiveIntensity: 0.3 });

  let sim: TrafficSim;
  let meshes: InstancedMesh[] = [];
  let colliders: Collider[] = [];
  const pool: Collider[] = [];
  let count = -1;
  const inst = (geo: BufferGeometry, mat: Material, n: number, shadow: boolean) => {
    const m = new InstancedMesh(geo, mat, n);
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.frustumCulled = false; // Fahrzeuge verteilen sich über die ganze Stadt
    root.add(m);
    return m;
  };
  const rebuild = (n: number) => {
    for (const m of meshes) {
      m.removeFromParent();
      m.dispose();
    }
    for (const c of colliders) c.enabled = false;
    sim = new TrafficSim(n);
    sim.obstacles = () => obstacles;
    const k = sim.cars.length;
    meshes = [inst(bodyGeo, paint, k, true), inst(cabinGeo, glass, k, false), inst(wheelGeo, tire, k, false), inst(headGeo, headMat, k, false), inst(tailGeo, tailMat, k, false)];
    const col = new Color();
    for (const c of sim.cars) meshes[0].setColorAt(c.idx, col.set(c.color));
    meshes[0].instanceColor!.needsUpdate = true;
    // Kollider wiederverwenden (CollisionWorld kennt kein Entfernen)
    colliders = sim.cars.map((_, i) => (pool[i] ??= ctx.collision.add(0, 0, 0, 0, 'traffic')));
    count = n;
    acc = 0;
  };

  // ---------------------------------------------------------------- Ampeln
  const metal = new MeshStandardMaterial({ color: 0x3b4048, roughness: 0.5, metalness: 0.4 });
  const heads = SIGNALS.flatMap((s) => s.heads.map((h) => ({ ...h, node: s.node })));
  const poles = new InstancedMesh(new CylinderGeometry(0.07, 0.07, 3.2, 6).translate(0, 1.6, 0), metal, heads.length);
  const housings = new InstancedMesh(new BoxGeometry(0.38, 1.1, 0.22).translate(0, 3.55, 0), metal, heads.length);
  const lampMat = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const lamps = new InstancedMesh(new CylinderGeometry(0.12, 0.12, 0.04, 10).rotateX(Math.PI / 2), lampMat, heads.length * 3);
  const m4 = new Matrix4();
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
      for (const c of sim.cars) {
        o.position.set(c.pos.x, 0, c.pos.z);
        o.rotation.set(0, Math.atan2(c.dir.x, c.dir.z), 0);
        o.updateMatrix();
        m4.copy(o.matrix);
        for (const m of meshes) m.setMatrixAt(c.idx, m4);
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
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
      updateLamps();
    },
    setDaylight: (day) => {
      const night = 1 - day;
      headMat.emissiveIntensity = 0.2 + 4.8 * night;
      tailMat.emissiveIntensity = 0.3 + 2.7 * night;
    },
  };
  return handle;
}
