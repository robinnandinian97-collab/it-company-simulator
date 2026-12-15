import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { Input } from '@/core/Input';
import type { CollisionWorld } from '@/physics/CollisionWorld';
import type { Settings } from '@/state/settings';
import type { PlayerSnapshot } from '@/systems/save/SaveSystem';

const WALK_SPEED = 3.0; // m/s
const RUN_SPEED = 5.4;
const ACCEL = 14;
const GRAVITY = 18;
const JUMP_VELOCITY = 5.2;
const EYE_HEIGHT = 1.65;
const RADIUS = 0.3;
const BASE_MOUSE = 0.0022;
const MAX_PITCH = MathUtils.degToRad(86);

/**
 * First-Person-Steuerung: WASD, Maus, Rennen (Shift), Springen (Leertaste),
 * Kollisionen über CollisionWorld, leichtes Kopfwippen beim Gehen.
 */
export class PlayerController {
  readonly camera: PerspectiveCamera;
  /** Fußposition des Spielers */
  readonly position = new Vector3();
  yaw = 0;
  pitch = 0;
  speedMultiplier = 1;
  /** Faktor aus dem Inventar (Last, Energydrink) – getrennt von speedMultiplier (Nachtsystem, Entwickler) */
  gearFactor = 1;
  /** Bewegung gesperrt (nur Umsehen) – z. B. während des Schloss-Minispiels (Erweiterung W6) */
  frozen = false;
  /**
   * Bodenhöhe an (x, z) bei aktueller Höhe y (Erweiterung W6: Obergeschosse und Treppen in Wohnhäusern).
   * Ohne Funktion ist der Boden überall bei 0.
   */
  groundAt: ((x: number, z: number, y: number) => number) | null = null;
  /** Absenkung der Augenhöhe in m (Ducken beim Nachteinbruch, 0 = aufrecht) */
  eyeOffset = 0;
  /**
   * Noclip (nur Entwicklerkonsole der DEV-Version, src/dev): keine Kollision, keine Schwerkraft, Leertaste/Strg zum
   * Steigen/Sinken. Im Release setzt nichts dieses Feld.
   */
  noclip = false;
  /** Wird bei jedem Schritt aufgerufen (Schrittgeräusch) */
  onStep: ((running: boolean) => void) | null = null;
  private stepDistance = 0;

  private velocity = new Vector3();
  private verticalVelocity = 0;
  private onGround = true;
  private bobPhase = 0;
  private bobAmount = 0;
  private readonly tmpForward = new Vector3();
  private readonly tmpRight = new Vector3();
  private readonly wish = new Vector3();

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(75, aspect, 0.05, 120);
    this.camera.rotation.order = 'YXZ';
  }

  get radius(): number {
    return RADIUS;
  }

  /** Horizontale Geschwindigkeit in m/s (Lärm beim Nachteinbruch) */
  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get isMoving(): boolean {
    return this.velocity.lengthSq() > 0.2;
  }

  spawn(x: number, z: number, yaw: number, pitch = 0): void {
    this.position.set(x, 0, z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.velocity.set(0, 0, 0);
    this.verticalVelocity = 0;
    this.syncCamera();
  }

  restore(s: PlayerSnapshot): void {
    this.position.set(s.x, Math.max(0, s.y), s.z);
    this.yaw = s.yaw;
    this.pitch = s.pitch;
    this.velocity.set(0, 0, 0);
    this.syncCamera();
  }

  /** Kamera fest an einen Punkt setzen (z. B. Fahrersitz eines Fahrzeugs); die Füße bleiben am Boden darunter */
  seat(x: number, z: number, eyeY: number, yaw: number, pitch: number): void {
    this.position.set(x, 0, z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.velocity.set(0, 0, 0);
    this.verticalVelocity = 0;
    this.camera.position.set(x, eyeY, z);
    this.camera.rotation.set(pitch, yaw, 0);
  }

  snapshot(): PlayerSnapshot {
    return { x: this.position.x, y: this.position.y, z: this.position.z, yaw: this.yaw, pitch: this.pitch };
  }

  applySettings(settings: Settings): void {
    if (this.camera.fov !== settings.fov) {
      this.camera.fov = settings.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  update(dt: number, input: Input, collision: CollisionWorld, settings: Settings): void {
    // --- Blickrichtung ---
    const { dx, dy } = input.consumeMouse();
    const sens = BASE_MOUSE * settings.mouseSensitivity;
    this.yaw -= dx * sens;
    this.pitch -= dy * sens * (settings.invertY ? -1 : 1);
    this.pitch = MathUtils.clamp(this.pitch, -MAX_PITCH, MAX_PITCH);

    if (this.frozen) {
      this.velocity.set(0, 0, 0);
      this.syncCamera();
      return;
    }

    // --- Bewegungswunsch ---
    this.tmpForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.tmpRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.wish.set(0, 0, 0);
    if (input.isDown('KeyW') || input.isDown('ArrowUp')) this.wish.add(this.tmpForward);
    if (input.isDown('KeyS') || input.isDown('ArrowDown')) this.wish.sub(this.tmpForward);
    if (input.isDown('KeyD') || input.isDown('ArrowRight')) this.wish.add(this.tmpRight);
    if (input.isDown('KeyA') || input.isDown('ArrowLeft')) this.wish.sub(this.tmpRight);
    if (this.wish.lengthSq() > 0) this.wish.normalize();

    const running = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const targetSpeed = (running ? RUN_SPEED : WALK_SPEED) * this.speedMultiplier * this.gearFactor;
    this.wish.multiplyScalar(targetSpeed);

    // Weiches Beschleunigen/Abbremsen (in der Luft weniger Kontrolle)
    const control = this.onGround ? ACCEL : ACCEL * 0.25;
    const t = 1 - Math.exp(-control * dt);
    this.velocity.x += (this.wish.x - this.velocity.x) * t;
    this.velocity.z += (this.wish.z - this.velocity.z) * t;

    // --- Noclip (Entwicklerkonsole): frei fliegen, durch Wände ---
    if (this.noclip) {
      const up = (input.isDown('Space') ? 1 : 0) - (input.isDown('ControlLeft') || input.isDown('KeyC') ? 1 : 0);
      this.position.y = Math.max(0, this.position.y + up * targetSpeed * 1.5 * dt);
      this.position.x += this.velocity.x * 2.5 * dt;
      this.position.z += this.velocity.z * 2.5 * dt;
      this.verticalVelocity = 0;
      this.onGround = this.position.y <= 0;
      this.syncCamera();
      return;
    }

    // --- Springen & Schwerkraft ---
    if (this.onGround && input.wasPressed('Space')) {
      this.verticalVelocity = JUMP_VELOCITY;
      this.onGround = false;
    }
    this.verticalVelocity -= GRAVITY * dt;
    this.position.y += this.verticalVelocity * dt;
    const ground = this.groundAt ? this.groundAt(this.position.x, this.position.z, this.position.y - this.verticalVelocity * dt) : 0;
    // Stufen bis 45 cm werden hinaufgestiegen (Treppen, Hauseingang)
    const stepUp = this.onGround && ground > this.position.y && ground - this.position.y < 0.45;
    if (this.position.y <= ground || stepUp) {
      this.position.y = ground;
      this.verticalVelocity = 0;
      this.onGround = true;
    } else if (this.position.y > ground + 0.02 && this.verticalVelocity <= 0 && this.onGround && this.position.y - ground < 0.45) {
      // Treppe hinunter: am Boden bleiben statt zu „springen“
      this.position.y = ground;
      this.verticalVelocity = 0;
    } else if (this.position.y > ground + 0.02) {
      this.onGround = false;
    }

    // --- Horizontale Bewegung mit Kollision (Sub-Steps gegen Tunneling) ---
    const steps = 2;
    for (let i = 0; i < steps; i++) {
      this.position.x += (this.velocity.x * dt) / steps;
      this.position.z += (this.velocity.z * dt) / steps;
      collision.resolveCircle(this.position, RADIUS);
    }

    // --- Kopfwippen ---
    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const moving = this.onGround && horizontalSpeed > 0.4;
    this.bobAmount = MathUtils.damp(this.bobAmount, moving && settings.headBob ? 1 : 0, 8, dt);
    if (moving) {
      this.bobPhase += dt * horizontalSpeed * 2.2;
      this.stepDistance += horizontalSpeed * dt;
      const stride = running ? 0.85 : 0.68;
      if (this.stepDistance >= stride) {
        this.stepDistance -= stride;
        this.onStep?.(running);
      }
    }

    this.syncCamera();
  }

  private syncCamera(): void {
    const bobY = Math.sin(this.bobPhase * 2) * 0.035 * this.bobAmount;
    const bobX = Math.cos(this.bobPhase) * 0.02 * this.bobAmount;
    this.camera.position.set(
      this.position.x + Math.cos(this.yaw) * bobX,
      this.position.y + EYE_HEIGHT + this.eyeOffset + bobY,
      this.position.z - Math.sin(this.yaw) * bobX,
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}
