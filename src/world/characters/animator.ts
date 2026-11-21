import type { Expression } from '@/data/characters';
import { blendPose, clonePose, computePose, JOINTS, neutralPose, DIMS, SEAT, strideRate, type BaseMotion, type Pose, type UpperAction } from './poses';
import { faceMaterial } from './face';
import { cupProp, phoneProp, type Character } from './build';

/** Überblendzeit zwischen zwei Bewegungen (s) */
const FADE = 0.28;
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/**
 * Steuert eine Figur: Grundbewegung (stehen/gehen/rennen/sitzen) + Oberkörper-Aktion, weiche Übergänge,
 * Einmal-Gesten (`play`), Blickrichtung des Kopfes, Mimik (Ausdruck, Blinzeln, Mundbewegung beim Sprechen)
 * und Gegenstände in der Hand (Handy beim Telefonieren, Becher beim Kaffee).
 */
export class CharacterAnimator {
  motion: BaseMotion = 'stehen';
  action: UpperAction | null = null;
  /** Sitzhöhe in Metern (Weltmaß) */
  seat = SEAT.office;
  /** Gehgeschwindigkeit (m/s) – bestimmt die Schrittfrequenz */
  speed = 0;
  expression: Expression = 'neutral';
  talking = false;
  /** Zusätzliche Kopfdrehung (rad), z. B. zum Spieler; wird weich angenähert */
  lookYaw = 0;
  lookPitch = 0;

  private t = 0;
  private stride = 0;
  private fade = 1;
  private from: Pose = neutralPose();
  private cur: Pose = neutralPose();
  private yaw = 0;
  private pitch = 0;
  private oneShot: { action: UpperAction; start: number; duration: number; expression?: Expression; done?: () => void } | null = null;
  private blinkAt: number;
  private blinkUntil = 0;
  private mouthAt = 0;
  private mouthOpen = false;
  private faceKey = '';
  /** zuletzt gemessene Lage der Figur (Schrittphase aus der echten Strecke → Füße rutschen nicht) */
  private lastX = Number.NaN;
  private lastZ = 0;
  private lastYaw = 0;
  /** geglättete Gehgeschwindigkeit (m/s) für die Schrittweite */
  private gait = 0;
  /** Trippelschritte beim Drehen im Stand (0…1) */
  private turnStep = 0;
  private readonly stepPose: Pose = neutralPose();
  /** Zurückgelegte Strecke seit dem letzten Bild (Diagnose/Tests) */
  lastStep = 0;

  constructor(private readonly ch: Character) {
    this.t = (ch.seed % 97) * 0.37;
    this.blinkAt = this.t + 1 + (ch.seed % 7) * 0.4;
  }

  /** Bewegung setzen; ein Wechsel wird überblendet */
  set(motion: BaseMotion, action: UpperAction | null = null, opts: { seat?: number } = {}): void {
    if (opts.seat !== undefined) this.seat = opts.seat;
    if (motion === this.motion && action === this.action) return;
    this.startFade();
    this.motion = motion;
    this.action = action;
  }

  /** Einmal-Geste/-Aktion für `duration` Sekunden (überlagert `action`), danach Rückruf */
  play(action: UpperAction, duration: number, opts: { expression?: Expression; done?: () => void } = {}): void {
    this.startFade();
    this.oneShot = { action, start: this.t, duration, expression: opts.expression, done: opts.done };
  }

  get playing(): UpperAction | null {
    return this.oneShot?.action ?? null;
  }

  /** Fortschritt der laufenden Einmal-Aktion (0..1) */
  get progress(): number {
    return this.oneShot ? Math.min(1, (this.t - this.oneShot.start) / this.oneShot.duration) : 0;
  }

  private startFade(): void {
    this.from = clonePose(this.cur);
    this.fade = 0;
  }

  update(dt: number): void {
    this.t += dt;
    const ch = this.ch;
    // Tatsächliche Bewegung der Figur seit dem letzten Bild (Sprünge > 2 m = Teleport, zählen nicht)
    const r = ch.root;
    let moved = Number.isNaN(this.lastX) ? 0 : Math.hypot(r.position.x - this.lastX, r.position.z - this.lastZ);
    if (moved > 2) moved = 0;
    let dYaw = Number.isNaN(this.lastX) ? 0 : r.rotation.y - this.lastYaw;
    dYaw = Math.abs(Math.atan2(Math.sin(dYaw), Math.cos(dYaw)));
    this.lastX = r.position.x;
    this.lastZ = r.position.z;
    this.lastYaw = r.rotation.y;
    this.lastStep = moved;
    const walking = this.motion === 'gehen' || this.motion === 'rennen';
    if (dt > 0) {
      const measured = moved / dt;
      const target = moved > 1e-4 ? measured : walking ? this.speed || (this.motion === 'rennen' ? 3.2 : 1.2) : 0;
      this.gait += (target - this.gait) * Math.min(1, dt * 5);
    }
    // Schrittphase aus der zurückgelegten Strecke und der echten Schrittlänge: kein Gleiten über den Boden.
    // Steht die Figur still im Bild (Vorschau, Laufband), läuft der Gang mit der eingestellten Geschwindigkeit.
    if (walking) {
      const m = this.motion as 'gehen' | 'rennen';
      const dist = moved > 1e-4 ? moved : dt * Math.max(0.6, this.speed || (m === 'rennen' ? 3.2 : 1.2));
      this.stride += (dist + dYaw * 0.12) * strideRate(m, this.gait, ch.scale);
    }
    // Drehen im Stand: kleine Tippelschritte statt auf der Stelle zu rotieren
    const turning = this.motion === 'stehen' && dt > 0 && dYaw / dt > 0.9;
    this.turnStep += ((turning ? 1 : 0) - this.turnStep) * Math.min(1, dt * 6);
    if (this.turnStep > 0.01) this.stride += dYaw * 0.35 * strideRate('gehen', 0.5, ch.scale);
    let action = this.action;
    let expression = this.expression;
    let progress = 0;
    if (this.oneShot) {
      const os = this.oneShot;
      progress = (this.t - os.start) / os.duration;
      if (progress >= 1) {
        this.oneShot = null;
        this.startFade();
        os.done?.();
      } else {
        action = os.action;
        expression = os.expression ?? expression;
      }
    }
    const params = {
      t: this.t,
      stride: this.stride,
      seat: this.seat / ch.scale,
      progress,
      stoop: ch.look.age === 'alt' ? 0.12 : 0,
      seed: (ch.seed % 1000) * 0.013,
      gait: walking ? Math.max(0.4, this.gait) : 0.5,
    };
    let target = computePose(this.motion, action, params);
    if (this.turnStep > 0.01) {
      // Tippelschritt (kleiner Gang) unter die Standpose mischen
      const step = computePose('gehen', action, { ...params, gait: 0.35 });
      target = blendPose(target, step, this.turnStep * 0.8, this.stepPose);
    }
    let pose = target;
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / FADE);
      pose = blendPose(this.from, target, smooth(this.fade), this.cur);
    } else {
      // Kopie behalten (Ausgangspunkt der nächsten Überblendung)
      blendPose(target, target, 1, this.cur);
    }
    this.apply(pose, dt);
    this.updateFace(expression, action);
    // Gegenstände in der Hand
    const phone = (action === 'telefonieren' && ch.look.audio !== 'headset') || action === 'handy';
    if (phone || ch.props.phone) phoneProp(ch).visible = phone;
    if (action === 'kaffee' || ch.props.cup) cupProp(ch).visible = action === 'kaffee';
  }

  private apply(p: Pose, dt: number): void {
    const ch = this.ch;
    ch.body.position.y = DIMS.hip + p.lift;
    ch.body.position.z = p.shift;
    for (const j of JOINTS) {
      const r = p.joints[j];
      ch.joints[j].rotation.set(r[0], r[1], r[2]);
    }
    // Blickrichtung weich nachführen (Hals bzw. bei großen Winkeln auch die Wirbelsäule)
    const k = 1 - Math.exp(-dt * 6);
    this.yaw += (Math.max(-1.1, Math.min(1.1, this.lookYaw)) - this.yaw) * k;
    this.pitch += (Math.max(-0.5, Math.min(0.4, this.lookPitch)) - this.pitch) * k;
    ch.neck.rotation.y += this.yaw * 0.75;
    ch.neck.rotation.x += this.pitch;
    ch.spine.rotation.y += this.yaw * 0.25;
  }

  private updateFace(expression: Expression, action: UpperAction | null): void {
    // Blinzeln alle 2–6 s für 0,13 s
    if (this.t >= this.blinkAt) {
      this.blinkUntil = this.t + 0.13;
      this.blinkAt = this.t + 2 + ((Math.sin(this.t * 12.9898 + this.ch.seed) * 43758.5453) % 1 + 1) % 1 * 4;
    }
    const blink = this.t < this.blinkUntil;
    const talking = this.talking || action === 'telefonieren' || action === 'sprechen';
    if (talking) {
      if (this.t >= this.mouthAt) {
        this.mouthOpen = !this.mouthOpen;
        this.mouthAt = this.t + (this.mouthOpen ? 0.09 : 0.07) + ((this.t * 7.13) % 0.12);
      }
    } else this.mouthOpen = false;
    // Gähnen beim Strecken
    const yawn = action === 'muede' && Math.sin(((this.t % 7) / 7) * Math.PI * 2) > 0.3;
    const surprised = expression === 'ueberrascht';
    const key = `${expression}|${blink}|${this.mouthOpen || yawn}`;
    if (key === this.faceKey) return;
    this.faceKey = key;
    this.ch.face.material = faceMaterial(this.ch.faceSpec, expression, blink && !surprised, this.mouthOpen || yawn);
  }
}
