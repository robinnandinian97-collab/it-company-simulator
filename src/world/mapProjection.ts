import { CITY_BOUNDS, type Rect } from '@/data/city';
import type { P2 } from './navigation';

/**
 * KARTENPROJEKTION Welt ↔ Karte (rein, ohne DOM, testbar in Node) – eine Stelle für Minikarte, Stadtplan und Klicks.
 *
 * Three.js ist rechtshändig (Y oben, Kamera blickt nach −Z). Von oben gesehen gilt daher: Blickt man nach +Z (Norden
 * im Stadtplan), liegt −X rechts; blickt man nach −Z, liegt +X rechts. Die frühere Karte zeichnete +X nach rechts und
 * +Z nach oben – das ist die Draufsicht gespiegelt: Eine Rechtskurve in der Welt erschien auf der Karte als Linkskurve.
 * Richtig ist die Draufsicht mit Norden (+Z) oben und **−X nach rechts** (Kartenpixel x wächst mit −X).
 *
 * Kartenkoordinaten: Pixel einer Grundkarte mit `scale` Pixeln je Meter, Ursprung oben links, y nach unten.
 */

export type MapPt = { x: number; y: number };

export const MAP_SCALE = 2;

export function worldToMap(p: P2, bounds: Rect = CITY_BOUNDS, scale = MAP_SCALE): MapPt {
  return { x: (bounds.maxX - p.x) * scale, y: (bounds.maxZ - p.z) * scale };
}

export function mapToWorld(m: MapPt, bounds: Rect = CITY_BOUNDS, scale = MAP_SCALE): P2 {
  return { x: bounds.maxX - m.x / scale, z: bounds.maxZ - m.y / scale };
}

/** Richtung in der Welt (XZ) → Richtung auf der Karte (x rechts, y unten) */
export function mapDir(d: P2): MapPt {
  return { x: -d.x, y: -d.z };
}

/** Canvas-Winkel (atan2 in Kartenkoordinaten) einer Weltrichtung */
export function mapAngle(d: P2): number {
  const m = mapDir(d);
  return Math.atan2(m.y, m.x);
}

/** Drehung eines nach oben zeigenden Symbols (Pfeil), damit es in Weltrichtung `d` zeigt */
export function arrowRotation(d: P2): number {
  return mapAngle(d) + Math.PI / 2;
}

/** Drehung der Minikarte, damit die Blickrichtung `fwd` nach oben zeigt */
export function headingUpRotation(fwd: P2): number {
  return -arrowRotation(fwd);
}

/** Weltrichtung aus dem Yaw (Kamera/Fahrzeug, Three.js: Yaw 0 = Blick nach −Z) */
export function yawForward(yaw: number): P2 {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

/** Rechts der Fahrtrichtung d (Draufsicht, rechtshändig) */
export function rightOf(d: P2): P2 {
  return { x: -d.z, z: d.x };
}
