/**
 * Posen der Figuren (rein, ohne Three.js – testbar).
 *
 * Eine Pose besteht aus Gelenkwinkeln (Euler XYZ in Radiant) und dem Höhenversatz des Beckens. Die Figur
 * schaut nach lokal −Z. Vorzeichen: Hüfte/Schulter/Ellbogen +X = nach vorn (Bein/Arm Richtung −Z),
 * Knie −X = beugen, Wirbelsäule −X = nach vorn lehnen, Hals −X = nach unten schauen,
 * Schulter Z = abspreizen (links negativ, rechts positiv – `out` in den Hilfsfunktionen).
 *
 * Bewegung = Grundbewegung (`BaseMotion`: Beine, Becken) + optional eine Oberkörper-Aktion (`UpperAction`),
 * die einzelne Gelenke ersetzt (Arme) bzw. ergänzt (Wirbelsäule, Hals).
 */

export const JOINTS = ['spine', 'neck', 'shoulderL', 'elbowL', 'shoulderR', 'elbowR', 'hipL', 'kneeL', 'hipR', 'kneeR'] as const;
export type Joint = (typeof JOINTS)[number];
export type Vec3 = [number, number, number];

export interface Pose {
  /** Becken-Höhenversatz gegenüber dem Stand (m, lokal vor der Größenskalierung) */
  lift: number;
  /** Becken nach hinten (+Z) versetzt – im Sitzen zur Rückenlehne */
  shift: number;
  joints: Record<Joint, Vec3>;
}

export type BaseMotion = 'stehen' | 'gehen' | 'rennen' | 'sitzen';
export type UpperAction =
  | 'tippen'
  | 'sprechen'
  | 'telefonieren'
  | 'handy'
  | 'tragen'
  | 'abstellen'
  | 'aufheben'
  | 'jubeln'
  | 'daumenHoch'
  | 'nachdenken'
  | 'wuetend'
  | 'muede'
  | 'winken'
  | 'kaffee';

export const UPPER_ACTIONS: UpperAction[] = ['tippen', 'sprechen', 'telefonieren', 'handy', 'tragen', 'abstellen', 'aufheben', 'jubeln', 'daumenHoch', 'nachdenken', 'wuetend', 'muede', 'winken', 'kaffee'];
export const UPPER_LABEL: Record<UpperAction, string> = {
  tippen: 'Am Computer arbeiten',
  sprechen: 'Sprechen',
  telefonieren: 'Telefonieren',
  handy: 'Aufs Handy schauen',
  tragen: 'Tragen',
  abstellen: 'Abstellen',
  aufheben: 'Aufheben',
  jubeln: 'Feiern',
  daumenHoch: 'Daumen hoch',
  nachdenken: 'Nachdenken',
  wuetend: 'Wütend',
  muede: 'Müde',
  winken: 'Winken',
  kaffee: 'Kaffee trinken',
};

/** Körpermaße der Figur (lokal, Größe 1) – Baukasten und Vorwärtskinematik nutzen dieselben Werte */
export const DIMS = {
  /** Hüftgelenk über dem Boden im Stand */
  hip: 0.92,
  thigh: 0.42,
  shin: 0.42,
  /** Knöchel bis Sohle */
  foot: 0.08,
  /** Schultergelenk über dem Wirbelsäulen-Drehpunkt (der liegt 0,06 m über der Hüfte) */
  spineToShoulder: 0.42,
  spineBase: 0.06,
  upperArm: 0.29,
  forearm: 0.27,
};

/** Typische Sitzhöhen (Oberkante Sitzfläche ≈ Hüftgelenk) */
export const SEAT = { office: 0.55, sofa: 0.46, bench: 0.5 };

const zero = (): Vec3 => [0, 0, 0];
export function neutralPose(): Pose {
  const joints = {} as Record<Joint, Vec3>;
  for (const j of JOINTS) joints[j] = zero();
  return { lift: 0, shift: 0, joints };
}

export function clonePose(p: Pose): Pose {
  const joints = {} as Record<Joint, Vec3>;
  for (const j of JOINTS) joints[j] = [p.joints[j][0], p.joints[j][1], p.joints[j][2]];
  return { lift: p.lift, shift: p.shift, joints };
}

/** Linear überblenden (k = 0 → a, k = 1 → b) */
export function blendPose(a: Pose, b: Pose, k: number, out: Pose = neutralPose()): Pose {
  const t = Math.min(1, Math.max(0, k));
  out.lift = a.lift + (b.lift - a.lift) * t;
  out.shift = a.shift + (b.shift - a.shift) * t;
  for (const j of JOINTS) {
    const x = a.joints[j];
    const y = b.joints[j];
    const o = out.joints[j];
    o[0] = x[0] + (y[0] - x[0]) * t;
    o[1] = x[1] + (y[1] - x[1]) * t;
    o[2] = x[2] + (y[2] - x[2]) * t;
  }
  return out;
}

/** Arm: vorwärts (X), abspreizen nach außen (wird je Seite gespiegelt), Drehung um die Längsachse (Y) */
const arm = (p: Pose, side: 'L' | 'R', forward: number, out: number, elbow: number, twist = 0): void => {
  const s = side === 'L' ? -1 : 1;
  p.joints[`shoulder${side}`] = [forward, s * twist, s * out];
  p.joints[`elbow${side}`] = [elbow, 0, 0];
};

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/**
 * Hüftwinkel im Sitzen so, dass das Schienbein senkrecht steht und der Fuß den Boden berührt.
 * Liegt die Sitzfläche tiefer als das Knie, zeigt der Oberschenkel leicht nach oben.
 */
export function sitLegAngles(seat: number): { hip: number; knee: number } {
  const kneeH = DIMS.shin + DIMS.foot;
  const e = Math.asin(Math.max(-0.9, Math.min(0.9, (kneeH - seat) / DIMS.thigh)));
  const hip = Math.PI / 2 + e;
  return { hip, knee: -hip };
}

export interface PoseParams {
  /** Zeit (s) für Leerlaufbewegungen, Gesten */
  t: number;
  /** Phase des Gangzyklus (rad), vom Animator mit der Geschwindigkeit fortgeschrieben */
  stride?: number;
  /** Sitzhöhe (m) bei `sitzen` */
  seat?: number;
  /** Fortschritt 0..1 bei Einmal-Aktionen (abstellen/aufheben) */
  progress?: number;
  /** leicht gebeugte Haltung (ältere Figuren) */
  stoop?: number;
  /** individueller Versatz, damit nicht alle Figuren synchron atmen */
  seed?: number;
}

/** Grundbewegung: Beine, Becken und Grundhaltung der Arme */
export function basePose(motion: BaseMotion, p: PoseParams): Pose {
  const pose = neutralPose();
  const t = p.t + (p.seed ?? 0);
  const stoop = p.stoop ?? 0;
  const J = pose.joints;
  switch (motion) {
    case 'stehen': {
      const sway = Math.sin(t * 0.7);
      const breathe = Math.sin(t * 1.6);
      pose.lift = -0.004 + breathe * 0.002;
      J.spine = [-0.02 - stoop + breathe * 0.01, sway * 0.03, sway * 0.015];
      J.neck = [stoop * 0.6, 0, -sway * 0.01];
      J.hipL = [0.02, 0, -0.03 - sway * 0.015];
      J.hipR = [-0.02, 0, 0.03 - sway * 0.015];
      J.kneeL = [-0.04, 0, 0];
      J.kneeR = [-0.03, 0, 0];
      arm(pose, 'L', 0.06 + breathe * 0.02, 0.1, 0.18);
      arm(pose, 'R', 0.05 - breathe * 0.02, 0.1, 0.2);
      break;
    }
    case 'gehen':
    case 'rennen': {
      const run = motion === 'rennen';
      const ph = p.stride ?? t * (run ? 9 : 6.3);
      const s = Math.sin(ph);
      const A = run ? 0.75 : 0.42;
      J.hipL = [s * A, 0, -0.02];
      J.hipR = [-s * A, 0, 0.02];
      // Knie beugen sich in der Schwungphase (Bein schwingt nach vorn)
      const swingL = Math.max(0, Math.cos(ph));
      const swingR = Math.max(0, -Math.cos(ph));
      J.kneeL = [-(0.08 + swingL * (run ? 1.25 : 0.6)), 0, 0];
      J.kneeR = [-(0.08 + swingR * (run ? 1.25 : 0.6)), 0, 0];
      pose.lift = Math.abs(Math.cos(ph)) * (run ? 0.05 : 0.025) - (run ? 0.06 : 0.02);
      J.spine = [-(run ? 0.2 : 0.04) - stoop, Math.sin(ph) * (run ? 0.12 : 0.07), 0];
      J.neck = [(run ? 0.12 : 0.02) + stoop * 0.6, -Math.sin(ph) * 0.05, 0];
      arm(pose, 'L', -s * A * (run ? 1.1 : 0.75), 0.1, run ? 1.4 : 0.25 + Math.max(0, -s) * 0.25);
      arm(pose, 'R', s * A * (run ? 1.1 : 0.75), 0.1, run ? 1.4 : 0.25 + Math.max(0, s) * 0.25);
      break;
    }
    case 'sitzen': {
      const seat = p.seat ?? SEAT.office;
      const leg = sitLegAngles(seat);
      const breathe = Math.sin(t * 1.5);
      pose.lift = seat - DIMS.hip;
      pose.shift = 0.06;
      J.hipL = [leg.hip, 0, -0.08];
      J.hipR = [leg.hip, 0, 0.08];
      J.kneeL = [leg.knee, 0, 0];
      J.kneeR = [leg.knee, 0, 0];
      J.spine = [0.04 - stoop + breathe * 0.012, 0, 0];
      J.neck = [-0.04 + stoop * 0.5, 0, 0];
      // Hände ruhen auf den Oberschenkeln
      arm(pose, 'L', 0.35, 0.12, 0.95);
      arm(pose, 'R', 0.35, 0.12, 0.95);
      break;
    }
  }
  return pose;
}

/** Oberkörper-Aktion auf eine Grundpose legen (ersetzt Armgelenke, ergänzt Wirbelsäule/Hals) */
export function applyUpper(pose: Pose, action: UpperAction, p: PoseParams, motion: BaseMotion): Pose {
  const t = p.t + (p.seed ?? 0);
  const J = pose.joints;
  const sitting = motion === 'sitzen';
  const moving = motion === 'gehen' || motion === 'rennen';
  const addSpine = (x: number, y = 0, z = 0) => {
    J.spine = [J.spine[0] + x, J.spine[1] + y, J.spine[2] + z];
  };
  const addNeck = (x: number, y = 0, z = 0) => {
    J.neck = [J.neck[0] + x, J.neck[1] + y, J.neck[2] + z];
  };
  switch (action) {
    case 'tippen': {
      // Unterarme waagerecht zur Tastatur, Finger tippen abwechselnd
      const tapL = Math.max(0, Math.sin(t * 13.1)) * 0.06;
      const tapR = Math.max(0, Math.sin(t * 15.7 + 1.7)) * 0.06;
      arm(pose, 'L', 0.5, -0.02, 1.25 + tapL, 0.15);
      arm(pose, 'R', 0.5, -0.02, 1.25 + tapR, 0.15);
      addSpine(-0.12);
      addNeck(0.04 + Math.sin(t * 0.5) * 0.03, Math.sin(t * 0.35) * 0.1);
      break;
    }
    case 'sprechen': {
      const g1 = Math.sin(t * 2.3);
      const g2 = Math.sin(t * 1.7 + 1);
      if (!moving) arm(pose, 'L', 0.25 + g2 * 0.1, 0.12, 0.9 + g2 * 0.3, 0.3);
      arm(pose, 'R', 0.35 + g1 * 0.15, 0.15, 1.1 + g1 * 0.35, 0.4);
      addNeck(Math.sin(t * 3.1) * 0.04, Math.sin(t * 0.9) * 0.08, Math.sin(t * 1.3) * 0.04);
      break;
    }
    case 'telefonieren': {
      // rechte Hand am Ohr (Handy bzw. Headset), linke gestikuliert leicht
      arm(pose, 'R', 0.45, 0.42, 2.45, -0.2);
      if (!moving) arm(pose, 'L', sitting ? 0.35 : 0.2 + Math.sin(t * 1.4) * 0.1, 0.12, sitting ? 0.95 : 0.6 + Math.sin(t * 1.9) * 0.3, 0.2);
      addNeck(0.02, Math.sin(t * 0.6) * 0.12, -0.12);
      break;
    }
    case 'handy': {
      arm(pose, 'L', 0.45, -0.18, 1.55, 0.2);
      arm(pose, 'R', 0.42, -0.2, 1.6, 0.2);
      addNeck(-0.38);
      addSpine(-0.04);
      break;
    }
    case 'tragen': {
      arm(pose, 'L', 0.72, -0.1, 0.62);
      arm(pose, 'R', 0.72, -0.1, 0.62);
      addSpine(0.06);
      break;
    }
    case 'abstellen':
    case 'aufheben': {
      // vorbeugen, in die Knie gehen, Arme nach vorn unten – und wieder aufrichten
      const k = Math.sin(Math.PI * Math.min(1, Math.max(0, p.progress ?? 0)));
      arm(pose, 'L', 0.72 + k * 0.45, -0.1, 0.62 - k * 0.4);
      arm(pose, 'R', 0.72 + k * 0.45, -0.1, 0.62 - k * 0.4);
      addSpine(-0.5 * k);
      addNeck(-0.2 * k);
      if (!sitting && !moving) {
        J.hipL = [J.hipL[0] + 0.55 * k, J.hipL[1], J.hipL[2]];
        J.hipR = [J.hipR[0] + 0.55 * k, J.hipR[1], J.hipR[2]];
        J.kneeL = [J.kneeL[0] - 1.0 * k, 0, 0];
        J.kneeR = [J.kneeR[0] - 1.0 * k, 0, 0];
        pose.lift -= 0.1 * k;
      }
      break;
    }
    case 'jubeln': {
      const pump = Math.sin(t * 7);
      arm(pose, 'L', 2.75 + pump * 0.12, 0.35, 0.35 + pump * 0.2);
      arm(pose, 'R', 2.75 - pump * 0.12, 0.35, 0.35 - pump * 0.2);
      addSpine(0.1);
      addNeck(0.2);
      if (!sitting) pose.lift += Math.max(0, Math.sin(t * 7)) * 0.04;
      break;
    }
    case 'daumenHoch': {
      arm(pose, 'R', 1.15, 0.12, 1.35, -0.3);
      addNeck(0.05 + Math.max(0, Math.sin(t * 4)) * 0.06);
      break;
    }
    case 'nachdenken': {
      arm(pose, 'R', 0.55, -0.12, 2.35, 0.2);
      arm(pose, 'L', 0.45, -0.3, 1.55, 0.3);
      addNeck(0.14, Math.sin(t * 0.4) * 0.15, 0.12);
      break;
    }
    case 'wuetend': {
      const shake = Math.sin(t * 9);
      arm(pose, 'L', 0.45 + shake * 0.08, 0.38, 1.45 + shake * 0.15, 0.3);
      arm(pose, 'R', 0.45 - shake * 0.08, 0.38, 1.45 - shake * 0.15, 0.3);
      addSpine(-0.08);
      addNeck(-0.05, Math.sin(t * 2) * 0.1);
      break;
    }
    case 'muede': {
      // langsames Strecken (Arme über den Kopf), sonst hängende Haltung
      const cyc = (t % 7) / 7;
      const s = smooth(cyc < 0.35 ? cyc / 0.15 : (0.6 - cyc) / 0.2);
      arm(pose, 'L', 0.08 + s * 2.6, 0.06 + s * 0.3, 0.15 + s * 0.5);
      arm(pose, 'R', 0.08 + s * 2.6, 0.06 + s * 0.3, 0.15 + s * 0.5);
      addSpine(-0.12 * (1 - s) + 0.08 * s);
      addNeck(-0.22 * (1 - s) + 0.28 * s);
      break;
    }
    case 'winken': {
      arm(pose, 'R', 0.3, 2.3, 0.6 + Math.sin(t * 8) * 0.35, -1.2);
      addNeck(0.04, 0, 0.06);
      break;
    }
    case 'kaffee': {
      const sip = smooth(((t % 9) / 9 - 0.7) / 0.08) * (1 - smooth(((t % 9) / 9 - 0.9) / 0.08));
      arm(pose, 'R', 0.3 + sip * 0.45, -0.05, 1.45 + sip * 0.9, 0.2);
      addNeck(sip * 0.2);
      break;
    }
  }
  return pose;
}

export function computePose(motion: BaseMotion, action: UpperAction | null, p: PoseParams): Pose {
  const pose = basePose(motion, p);
  return action ? applyUpper(pose, action, p, motion) : pose;
}

// ---------------------------------------------------------------- Vorwärtskinematik (Prüfung in Tests)

/** Höhe der Fußsohle (m) eines Beins in der Pose – 0 = steht auf dem Boden */
export function footHeight(pose: Pose, side: 'L' | 'R'): number {
  const hipA = pose.joints[`hip${side}`][0];
  const kneeA = pose.joints[`knee${side}`][0];
  const hipY = DIMS.hip + pose.lift;
  const kneeY = hipY - DIMS.thigh * Math.cos(hipA);
  const ankleY = kneeY - DIMS.shin * Math.cos(hipA + kneeA);
  return ankleY - DIMS.foot;
}

/** Position des Handgelenks relativ zum Schultergelenk in der Y/Z-Ebene (ohne Abspreizen) */
export function wristOffset(pose: Pose, side: 'L' | 'R'): { y: number; z: number } {
  const a = pose.joints[`shoulder${side}`][0];
  const b = pose.joints[`elbow${side}`][0];
  return {
    y: -DIMS.upperArm * Math.cos(a) - DIMS.forearm * Math.cos(a + b),
    z: -DIMS.upperArm * Math.sin(a) - DIMS.forearm * Math.sin(a + b),
  };
}
