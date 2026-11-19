import type { Object3D, Vector3 } from 'three';
import type { CollisionWorld } from '@/physics/CollisionWorld';
import type { InteractionSystem } from '@/interaction/InteractionSystem';
import type { ItemSystem } from '@/systems/items/ItemSystem';
import type { Materials } from './materials';

/** Funktion, die jeden Frame aufgerufen wird (Animationen, LEDs, Türen). */
export type Updater = (dt: number, elapsed: number, playerPos: Vector3) => void;

/** Alles, was Raum- und Prop-Builder zum Aufbau der Welt benötigen. */
export interface WorldContext {
  /** Ziel für neue Objekte: die Szene – oder eine Gruppe (z. B. ein Raum des Anbaus) */
  scene: Object3D;
  collision: CollisionWorld;
  interaction: InteractionSystem;
  /** Bewegliche Gegenstände und Ablageflächen */
  items: ItemSystem;
  mats: Materials;
  updaters: Updater[];
  /** Objekte, die Interaktions-Raycasts blockieren (Wände, Türen) */
  addOccluder(obj: Object3D): void;
}

export interface RoomDef {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
