/**
 * ATMOSPHÄRE UND TAGESZEIT (Außenwelt A6) – rein, ohne Three.js, testbar. Übertragung von
 * `godot/scripts/world/atmosphere.gd`: Sonnenbogen 6:00–20:30 (Höchststand ≈ 58° gegen 13:15), Sonnenfarbe und
 * -stärke, Mondlicht bei Nacht, Himmelsverlauf (oben/Horizont/Boden) mit Abendrot, Nachtstärke für Laternen und
 * Fenster. Farben als [r, g, b] 0…1 (sRGB).
 */

export type Rgb = [number, number, number];

export interface SkyState {
  /** Sonnenhöhe in Grad (negativ = unter dem Horizont) */
  elevation: number;
  /** Richtung zur Sonne bzw. zum Mond (Einheitsvektor, y nach oben) */
  sunDir: { x: number; y: number; z: number };
  sunColor: Rgb;
  /** Stärke des gerichteten Lichts im Freien (Sonne, nachts Mond) */
  sunIntensity: number;
  top: Rgb;
  horizon: Rgb;
  ground: Rgb;
  /** 0 = Tag, 1 = Nacht */
  night: number;
  /** Himmelslicht (Hemisphäre) im Freien */
  ambient: number;
  /** Belichtung im Freien (nachts etwas heller, damit man noch etwas sieht) */
  exposure: number;
}

const hex = (h: number): Rgb => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const rad = (d: number) => (d * Math.PI) / 180;

/** Richtung aus Höhe und Godot-Drehwinkel (rotation_degrees.y; Licht zeigt entlang −Z der gedrehten Achse) */
function dirFrom(elevDeg: number, yawDeg: number): { x: number; y: number; z: number } {
  const e = rad(elevDeg);
  const y = rad(yawDeg);
  // Lichtstrahl (Godot): −Z gedreht um yaw, geneigt um −elev → Richtung ZUR Lichtquelle ist das Gegenteil
  return { x: Math.sin(y) * Math.cos(e), y: Math.sin(e), z: Math.cos(y) * Math.cos(e) };
}

export function skyAt(minute: number): SkyState {
  const m = ((minute % 1440) + 1440) % 1440;
  const t = (m - 360) / 870;
  const elevation = Math.sin(clamp(t, -0.2, 1.2) * Math.PI) * 58;
  const day = smooth(-4, 14, elevation);
  const dusk = clamp(1 - Math.abs(elevation - 4) / 12);
  const night = 1 - smooth(-6, 6, elevation);
  let sunDir;
  let sunColor: Rgb;
  let sunIntensity: number;
  if (elevation > -3) {
    sunDir = dirFrom(Math.max(elevation, 2), 110 + (250 - 110) * clamp(t));
    sunIntensity = 1.4 * smooth(-3, 22, elevation);
    sunColor = mix(hex(0xff9a52), hex(0xfff3e0), smooth(0, 25, elevation));
  } else {
    sunDir = dirFrom(42, 205); // Mond
    sunIntensity = 0.14;
    sunColor = hex(0x9fb6ff);
  }
  const top = mix(hex(0x0b1226), hex(0x3f72be), day);
  const horizon = mix(mix(hex(0x1b2338), hex(0xb8cde2), day), hex(0xeaa576), dusk * 0.75);
  const ground = mix(hex(0x2a2724), hex(0x5f5b55), day);
  return { elevation, sunDir, sunColor, sunIntensity, top, horizon, ground, night, ambient: 0.22 + (0.78 - 0.22) * day, exposure: 1.25 + (1 - 1.25) * day };
}
