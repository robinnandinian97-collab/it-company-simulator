/**
 * Geräuschsystem der Wohnungseinbrüche (Erweiterung W6) – reine Rechenregeln, keine Darstellung.
 *
 * Jedes Geräusch hat eine Stärke (0–1) und eine Reichweite. Bewohner hören es abgeschwächt durch Entfernung, Wände
 * und Geschossdecken. Leise Schuhe dämpfen Schritte, Ducken dämpft Schritte und Hantieren. Wer schläft, wacht auf,
 * wenn sich genug „Unruhe“ angesammelt hat – aufmerksame Bewohner früher. Wache sehen nach.
 */

export type NoiseKind = 'schritt' | 'rennen' | 'tuer' | 'schloss' | 'fenster' | 'schublade' | 'schrank' | 'aufheben' | 'geraet' | 'fallenlassen' | 'umstossen';

export const NOISE: Record<NoiseKind, { level: number; radius: number; label: string }> = {
  schritt: { level: 0.08, radius: 6, label: 'Schritte' },
  rennen: { level: 0.32, radius: 12, label: 'Rennen' },
  tuer: { level: 0.35, radius: 12, label: 'Tür' },
  schloss: { level: 0.45, radius: 12, label: 'Schloss' },
  fenster: { level: 0.4, radius: 12, label: 'Fenster' },
  schublade: { level: 0.25, radius: 9, label: 'Schublade' },
  schrank: { level: 0.3, radius: 10, label: 'Schranktür' },
  aufheben: { level: 0.12, radius: 6, label: 'Gegenstand aufheben' },
  geraet: { level: 0.3, radius: 9, label: 'Gerät abbauen' },
  fallenlassen: { level: 0.55, radius: 14, label: 'Gegenstand fallen gelassen' },
  umstossen: { level: 0.7, radius: 16, label: 'Etwas umgestoßen' },
};

export interface NoiseMods {
  /** leise Schuhe getragen */
  quietShoes: boolean;
  /** geduckt */
  crouched: boolean;
}

/** Stärke beim Entstehen (nach Ausrüstung und Haltung) */
export function emittedLevel(kind: NoiseKind, mods: NoiseMods): number {
  let l = NOISE[kind].level;
  if ((kind === 'schritt' || kind === 'rennen') && mods.quietShoes) l *= 0.45;
  if (mods.crouched && (kind === 'schritt' || kind === 'aufheben' || kind === 'schublade' || kind === 'schrank')) l *= 0.65;
  return Math.round(l * 1000) / 1000;
}

/**
 * Beim Bewohner ankommende Stärke: linear über die Reichweite, je Wand −45 %, je Geschossdecke −60 %.
 * Rückgabe 0–1.
 */
export function perceived(level: number, radius: number, dist: number, walls: number, floors: number): number {
  if (dist >= radius) return 0;
  const fall = 1 - dist / radius;
  return Math.max(0, level * fall * Math.pow(0.55, walls) * Math.pow(0.4, floors));
}

/** Schwelle, ab der Schlafende aufwachen bzw. Wache nachsehen (alert 0–1: Aufmerksamkeit aus dem Profil) */
export function wakeThreshold(alert: number, asleep: boolean): number {
  const base = asleep ? 0.95 : 0.45;
  return Math.round(base * (1.25 - alert * 0.6) * 1000) / 1000;
}

/** Abklingen der angesammelten Unruhe je Sekunde */
export const AWARE_DECAY = 0.06;

/** Wie weit sieht ein wacher Bewohner den Spieler? (Taschenlampe an: weiter, geduckt: kürzer) */
export function sightRange(lampOn: boolean, crouched: boolean, roomLit: boolean): number {
  let r = roomLit ? 7 : 3.2;
  if (lampOn) r = Math.max(r, 8);
  if (crouched) r *= 0.6;
  return r;
}
