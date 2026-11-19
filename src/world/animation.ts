import type { Object3D } from 'three';

/**
 * Laufende Kleinanimationen ohne eigenen Updater (Lüfter, Rotoren). Props melden drehende Teile
 * hier an; World.update dreht sie, solange sie in der Szene hängen und nahe genug am Spieler sind.
 * Die Teile müssen in einer Gruppe mit dem Namen `fan` liegen (vom statischen Batching ausgenommen,
 * siehe staticBatch.ts DYNAMIC_NAMES).
 */
export interface Spinner {
  obj: Object3D;
  /** Umdrehungen pro Sekunde */
  speed: number;
  axis: 'x' | 'y' | 'z';
}

export const spinners = new Set<Spinner>();

export function addSpinner(obj: Object3D, speed: number, axis: Spinner['axis'] = 'z'): void {
  obj.name = 'fan';
  spinners.add({ obj, speed, axis });
}
