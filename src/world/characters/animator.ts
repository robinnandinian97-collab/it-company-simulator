import type { Expression } from '@/data/characters';
import { blendPose, clonePose, computePose, JOINTS, neutralPose, DIMS, SEAT, type BaseMotion, type Pose, type UpperAction } from './poses';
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
    // Schrittphase aus der zurückgelegten Strecke (natürliche Schrittlänge)
    if (this.motion === 'gehen' || this.motion === 'rennen') {
      const perMeter = this.motion === 'rennen' ? 2.6 : 5.4;
      this.stride += dt * Math.max(0.6, this.speed || (this.motion === 'rennen' ? 3.4 : 1.2)) * perMeter;
    }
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
    const target = computePose(this.motion, action, {
      t: this.t,
      stride: this.stride,
      seat: this.seat / ch.scale,
      progress,
      stoop: ch.look.age === 'alt' ? 0.12 : 0,
      seed: (ch.seed % 1000) * 0.013,
    });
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
