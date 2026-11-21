import type { CollisionWorld, Collider } from '@/physics/CollisionWorld';

/**
 * FAHRMODELL UND VERFOLGERKAMERA (Außenwelt, Integrationsschritt A2) – rein, ohne Three.js, testbar in Node.
 *
 * Werte wie das Godot-Fahrzeug (`godot/scripts/world/vehicle.gd`): ≈ 60 km/h Höchstgeschwindigkeit, 14 km/h
 * rückwärts (erst nach dem Halt), Lenkeinschlag 0,55 rad im Stand → 0,18 rad bei Höchstgeschwindigkeit, Lenkung mit
 * 2,2 rad/s nachgeführt, Bremse von 60 km/h auf 0 in ≈ 1,9 s, Handbremse. Fahrphysik kinematisch (Einspurmodell) –
 * stabil und günstig, passend zur 2D-Kollision der Welt.
 *
 * Ausrichtung wie im Spielstand: `heading`, Vorwärts = (−sin h, −cos h); Lenkung positiv = nach links.
 */

export const MAX_SPEED = 16.7;
export const MAX_REVERSE = 4.0;
export const STEER_MAX = 0.55;
export const STEER_MIN = 0.18;
const STEER_RATE = 2.2;
const ACCEL = 6.8;
const REVERSE_ACCEL = 3.0;
const BRAKE = 8.8;
const HANDBRAKE = 7.0;
const COAST = 0.9;

export interface DriveState {
  x: number;
  z: number;
  heading: number;
  /** m/s, negativ = rückwärts */
  speed: number;
  /** aktueller Lenkwinkel (rad, positiv = links) */
  steer: number;
}

export interface DriveInput {
  /** +1 Gas, −1 Bremse/rückwärts */
  throttle: number;
  /** +1 links, −1 rechts */
  steer: number;
  handbrake: boolean;
}

export interface VehicleDims {
  length: number;
  width: number;
}

const moveToward = (v: number, to: number, step: number) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/** Maximaler Lenkeinschlag bei dieser Geschwindigkeit */
export const maxSteer = (speed: number): number => STEER_MAX + (STEER_MIN - STEER_MAX) * Math.min(1, Math.abs(speed) / MAX_SPEED);

/** Kreise, die die Karosserie abdecken (Mittelpunkte entlang der Längsachse, Radius = halbe Breite) */
export function bodyCircles(s: { x: number; z: number; heading: number }, d: VehicleDims): { x: number; z: number; r: number }[] {
  const r = d.width / 2;
  const n = Math.max(2, Math.ceil(d.length / d.width) + 1);
  const span = Math.max(0, d.length / 2 - r);
  const fx = -Math.sin(s.heading);
  const fz = -Math.cos(s.heading);
  const out: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : -span + (2 * span * i) / (n - 1);
    out.push({ x: s.x + fx * t, z: s.z + fz * t, r });
  }
  return out;
}

/**
 * Einen Zeitschritt fahren. Mit `collision` wird gegen alle Kollider geprüft: Das Fahrzeug gleitet an Wänden entlang
 * und verliert dabei Geschwindigkeit. Rückgabe: Aufprallgeschwindigkeit (m/s, 0 = kein Kontakt) – für Geräusche.
 */
export function stepDrive(s: DriveState, inp: DriveInput, dt: number, d: VehicleDims, collision?: CollisionWorld): number {
  // --- Längsdynamik ---
  const t = Math.max(-1, Math.min(1, inp.throttle));
  if (inp.handbrake) s.speed = moveToward(s.speed, 0, HANDBRAKE * dt);
  else if (t > 0) {
    if (s.speed < -0.5) s.speed = moveToward(s.speed, 0, BRAKE * dt);
    else s.speed = Math.min(MAX_SPEED, s.speed + t * ACCEL * (1 - 0.55 * (Math.max(0, s.speed) / MAX_SPEED) ** 2) * dt);
  } else if (t < 0) {
    if (s.speed > 0.5) s.speed = moveToward(s.speed, 0, BRAKE * dt);
    else s.speed = Math.max(-MAX_REVERSE, s.speed + t * REVERSE_ACCEL * dt);
  } else s.speed = moveToward(s.speed, 0, COAST * dt);

  // --- Lenkung (Einspurmodell, Radstand ≈ 60 % der Länge) ---
  const want = Math.max(-1, Math.min(1, inp.steer)) * maxSteer(s.speed);
  s.steer = moveToward(s.steer, want, STEER_RATE * dt);
  // Drehpunkt ist die Hinterachse (wie beim echten Auto): das Heck folgt der Spur, nur die Front schwenkt aus –
  // so lässt sich auch auf engen Parkplätzen einlenken, ohne mit dem Heck an die Wand zu stoßen.
  const wheelbase = d.length * 0.6;
  const back = wheelbase / 2;
  const prevHeading = s.heading;
  const rx = s.x + Math.sin(s.heading) * back + -Math.sin(s.heading) * s.speed * dt;
  const rz = s.z + Math.cos(s.heading) * back + -Math.cos(s.heading) * s.speed * dt;
  s.heading += ((s.speed * Math.tan(s.steer)) / wheelbase) * dt;
  s.heading = Math.atan2(Math.sin(s.heading), Math.cos(s.heading));
  const nx = rx - Math.sin(s.heading) * back;
  const nz = rz - Math.cos(s.heading) * back;
  if (!collision) {
    s.x = nx;
    s.z = nz;
    return 0;
  }

  // --- Kollision: Karosseriekreise aus den Boxen schieben, größte Verschiebung übernehmen (Gleiten) ---
  let px = 0;
  let pz = 0;
  for (let iter = 0; iter < 3; iter++) {
    let bx = 0;
    let bz = 0;
    for (const c of bodyCircles({ x: nx + px, z: nz + pz, heading: s.heading }, d)) {
      const q = { x: c.x, z: c.z };
      collision.resolveCircle(q, c.r, 2);
      const ddx = q.x - c.x;
      const ddz = q.z - c.z;
      if (ddx * ddx + ddz * ddz > bx * bx + bz * bz) {
        bx = ddx;
        bz = ddz;
      }
    }
    if (bx * bx + bz * bz < 1e-8) break;
    px += bx;
    pz += bz;
  }
  const push = Math.hypot(px, pz);
  if (push < 1e-4) {
    s.x = nx;
    s.z = nz;
    return 0;
  }
  // Drehung, die in ein Hindernis führt, zurücknehmen, wenn die Verschiebung groß ist (Ecken)
  if (push > 0.25) s.heading = prevHeading;
  s.x = nx + px;
  s.z = nz + pz;
  // Geschwindigkeitsanteil gegen die Wand abbauen: frontal fast alles, streifend wenig
  const fx = -Math.sin(s.heading) * Math.sign(s.speed || 1);
  const fz = -Math.cos(s.heading) * Math.sign(s.speed || 1);
  const into = Math.max(0, -(fx * px + fz * pz) / push); // 1 = frontal
  const impact = Math.abs(s.speed) * into;
  s.speed *= 1 - Math.min(1, 0.35 + 0.65 * into);
  return impact;
}

// ------------------------------------------------------------------ Aussteigen

/**
 * Freie Stelle zum Aussteigen wie in Godot: Fahrerseite (links, auf Höhe der Vordersitze), sonst Beifahrerseite,
 * hinter dem Fahrzeug, vor dem Fahrzeug. `null`, wenn überall etwas im Weg ist.
 */
export function exitPoint(s: { x: number; z: number; heading: number }, d: VehicleDims, collision: CollisionWorld, radius = 0.3): { x: number; z: number } | null {
  const fx = -Math.sin(s.heading);
  const fz = -Math.cos(s.heading);
  const lx = -Math.cos(s.heading); // links = Vorwärts um 90° gegen den Uhrzeigersinn
  const lz = Math.sin(s.heading);
  const seat = d.length / 2 - 1.4;
  const side = d.width / 2 + 0.75;
  const candidates = [
    { x: s.x + lx * side + fx * seat, z: s.z + lz * side + fz * seat },
    { x: s.x - lx * side + fx * seat, z: s.z - lz * side + fz * seat },
    { x: s.x - fx * (d.length / 2 + 0.9), z: s.z - fz * (d.length / 2 + 0.9) },
    { x: s.x + fx * (d.length / 2 + 0.9), z: s.z + fz * (d.length / 2 + 0.9) },
  ];
  return candidates.find((p) => !collision.overlaps(p, radius)) ?? null;
}

// ------------------------------------------------------------------ Verfolgerkamera

export interface ChaseState {
  /** Blickrichtung der Kamera um das Fahrzeug (wie heading) – folgt dem Fahrzeug weich */
  yaw: number;
  /** Neigung (rad, 0 = waagerecht, positiv = von oben) */
  pitch: number;
  /** gewünschter Abstand (Mausrad) */
  distance: number;
  /** tatsächlicher Abstand (rückt an Wänden heran) */
  actual: number;
  /** Sekunden seit der letzten Mausbewegung */
  idle: number;
}

export const CHASE_PITCH_MIN = 0.04;
export const CHASE_PITCH_MAX = 1.1;
export const CHASE_DIST_MIN = 3.5;
export const CHASE_DIST_MAX = 14;
/** Kollider, die die Kamera nicht durchdringen soll (hohe Hindernisse; Hecken, Poller usw. nicht) */
const CAMERA_BLOCKERS = new Set(['building', 'wall', 'door', 'outbuilding', 'bounds', 'site']);
const blocksCamera = (c: Collider) => CAMERA_BLOCKERS.has(c.tag ?? '');

export function initialChase(heading: number, d: VehicleDims): ChaseState {
  const distance = Math.min(CHASE_DIST_MAX, d.length + 3.5);
  return { yaw: heading, pitch: 0.28, distance, actual: distance, idle: 99 };
}

/**
 * Kamera nachführen: Maus dreht um das Fahrzeug (dx/dy in Pixeln), ohne Mausbewegung und in Fahrt schwenkt sie
 * hinter das Fahrzeug zurück (rückwärts: nach vorn, damit man sieht, wohin man fährt). Mausrad zoomt.
 * Rückgabe: Kameraposition und Blickziel.
 */
export function updateChase(
  c: ChaseState,
  v: { x: number; z: number; heading: number; speed: number },
  d: VehicleDims & { height: number },
  dt: number,
  mouse: { dx: number; dy: number; wheel: number },
  sensitivity: number,
  collision?: CollisionWorld,
): { x: number; y: number; z: number; tx: number; ty: number; tz: number } {
  const moved = mouse.dx !== 0 || mouse.dy !== 0;
  c.idle = moved ? 0 : c.idle + dt;
  c.yaw -= mouse.dx * sensitivity;
  c.pitch = Math.max(CHASE_PITCH_MIN, Math.min(CHASE_PITCH_MAX, c.pitch + mouse.dy * sensitivity));
  if (mouse.wheel) c.distance = Math.max(CHASE_DIST_MIN, Math.min(CHASE_DIST_MAX, c.distance * (mouse.wheel > 0 ? 1.12 : 1 / 1.12)));
  // Zurückschwenken: nach 1,2 s ohne Maus, nur in Fahrt, schneller bei höherem Tempo
  if (c.idle > 1.2 && Math.abs(v.speed) > 1.5) {
    const behind = v.speed < -0.5 ? v.heading + Math.PI : v.heading;
    let diff = Math.atan2(Math.sin(behind - c.yaw), Math.cos(behind - c.yaw));
    const rate = Math.min(1, dt * (1.2 + Math.abs(v.speed) * 0.18));
    diff *= rate;
    c.yaw += diff;
    c.pitch += (0.28 - c.pitch) * rate * 0.5;
  }
  c.yaw = Math.atan2(Math.sin(c.yaw), Math.cos(c.yaw));
  const tx = v.x;
  const ty = d.height * 0.75;
  const tz = v.z;
  // Kamera liegt entgegen der Blickrichtung hinter dem Ziel
  const bx = Math.sin(c.yaw);
  const bz = Math.cos(c.yaw);
  let want = c.distance;
  if (collision) {
    // vom Fahrzeug nach außen tasten; ab dem ersten Treffer 0,4 m davor
    const start = Math.min(want, d.length / 2 + 0.6);
    for (let s = start; s <= c.distance; s += 0.25) {
      const h = Math.cos(c.pitch) * s;
      if (collision.overlaps({ x: tx + bx * h, z: tz + bz * h }, 0.25, blocksCamera)) {
        want = Math.max(start, s - 0.4);
        break;
      }
    }
  }
  // heranrücken sofort, zurückweichen weich
  c.actual = want < c.actual ? want : c.actual + (want - c.actual) * Math.min(1, dt * 3);
  const hd = Math.cos(c.pitch) * c.actual;
  return { x: tx + bx * hd, y: Math.max(0.6, ty + Math.sin(c.pitch) * c.actual), z: tz + bz * hd, tx, ty, tz };
}
