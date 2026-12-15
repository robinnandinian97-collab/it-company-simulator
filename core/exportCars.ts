import type { BufferGeometry } from 'three';
import { CAR_CLASSES, carGeometry, wheelGeometry, type CarClass } from '@/world/cars/carShape';
import { CAR_SPECS } from '@/world/cars/carSpecs';

/**
 * G7: Fahrzeuggeometrie für Godot – exportiert aus dem Fahrzeuggenerator des Hauptspiels (src/world/cars/carShape.ts),
 * damit beide Welten dieselben 10 Fahrzeugklassen zeigen (Regel „Daten nur aus TypeScript“, wie der Innenraum-Export
 * in G4). Je Klasse: Detailstufe 0 (alle Teile inkl. Innenraum) und 1 (grob), Radpositionen, Maße; dazu Räder
 * (Einheitsradius, Achse = lokal X) in zwei Stufen.
 *
 * Format: `godot/assets/models/cars.bin` = aneinandergereihte Float32-Felder (nicht indiziert: Position xyz, Normale
 * xyz, UV uv, optional Farbe rgb); `godot/data/cars.json` = Inhaltsverzeichnis (Byte-Versatz, Anzahl Eckpunkte je
 * Feld) und eine Prüfsumme der Binärdatei – ändert sich der Generator, meldet der Export-Test veraltete Daten.
 */

interface Attr {
  offset: number;
  count: number;
}
interface GeoEntry {
  vertices: number;
  position: Attr;
  normal: Attr;
  uv: Attr | null;
  color: Attr | null;
}

export function carExport(): { json: string; bin: Uint8Array } {
  const chunks: Float32Array[] = [];
  let bytes = 0;
  const push = (arr: ArrayLike<number>): Attr => {
    const f = Float32Array.from(arr);
    chunks.push(f);
    const a = { offset: bytes, count: f.length };
    bytes += f.byteLength;
    return a;
  };
  const geo = (g: BufferGeometry): GeoEntry => {
    const ng = g.index ? g.toNonIndexed() : g;
    if (!ng.attributes.normal) ng.computeVertexNormals();
    const pos = ng.attributes.position.array;
    return {
      vertices: ng.attributes.position.count,
      position: push(pos),
      normal: push(ng.attributes.normal.array),
      uv: ng.attributes.uv ? push(ng.attributes.uv.array) : null,
      color: ng.attributes.color ? push(ng.attributes.color.array) : null,
    };
  };
  const classes: Record<string, unknown> = {};
  for (const cls of CAR_CLASSES as CarClass[]) {
    const lods: Record<string, Record<string, GeoEntry>> = {};
    for (const lod of [0, 1] as const) {
      const cg = carGeometry(cls, lod);
      const parts: Record<string, GeoEntry> = {};
      for (const [p, g] of Object.entries(cg.parts)) if (g) parts[p] = geo(g);
      lods[`lod${lod}`] = parts;
    }
    const cg = carGeometry(cls, 0);
    classes[cls] = { spec: CAR_SPECS[cls], wheels: cg.wheels, ...lods };
  }
  const wheels: Record<string, { tire: GeoEntry; rim: GeoEntry }> = {};
  for (const lod of [0, 1] as const) {
    const w = wheelGeometry(lod);
    wheels[`lod${lod}`] = { tire: geo(w.tire), rim: geo(w.rim) };
  }
  const bin = new Uint8Array(bytes);
  let o = 0;
  for (const c of chunks) {
    bin.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), o);
    o += c.byteLength;
  }
  // FNV-1a über die Binärdaten: Prüfsumme im Inhaltsverzeichnis
  let h = 0x811c9dc5;
  for (let i = 0; i < bin.length; i++) {
    h ^= bin[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const json = JSON.stringify({ version: 1, bytes, checksum: h.toString(16), classes, wheels }) + '\n';
  return { json, bin };
}
