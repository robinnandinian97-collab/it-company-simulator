import { RES_HOUSES, RES_WINDOWS, residentialColliders } from '@/data/residential';
import { hash01 } from '@/systems/residential/schedule';
import { residentialBatch } from '@/world/rooms/residentialGeometry';
import { interiorParts, type PartGeometry } from '@/world/rooms/residentialInterior';
import { footprint, interiorOf, SEARCH_LABEL } from '@/systems/residential/interior';

/**
 * G9: Geometrie der Wohnsiedlung „Rosenhang“ für Godot – aus denselben Funktionen wie das Hauptspiel
 * (src/world/rooms/residentialGeometry.ts für die Außenansicht, `interiorParts` für die Innenräume).
 *
 *   godot/assets/models/residential.bin   aneinandergereihte Float32-Felder (Außen: Position, Normale, UV, Farbe linear; innen: Quader)
 *   godot/data/residential_geo.json      Inhaltsverzeichnis mit Prüfsumme:
 *     exterior  je Material („plaster“, „roof“ …) und 100-m-Kachel
 *     bushes/hedges Pflanzen (Godot baut sie mit seiner Vegetation)
 *     interiors je Haus (Quader als Maße + Farbe, Schattierung je Fläche wie im Hauptspiel): Räume (Hülle + Möbel ohne Geräte), Geräte einzeln (beim Einbruch mitnehmbar), Bildschirme,
 *               durchsichtige Scheiben
 *     windows   Zufallswerte je Fenster wie im Hauptspiel (Vorhang, Lichtfarbe)
 * Alle Dreiecke im Three.js-Umlauf (gegen den Uhrzeigersinn) – Godot dreht sie beim Laden um.
 */

interface Attr {
  offset: number;
  count: number;
}

export function residentialExport(): { json: string; bin: Uint8Array } {
  const chunks: Float32Array[] = [];
  let bytes = 0;
  const push = (arr: ArrayLike<number>): Attr => {
    const f = Float32Array.from(arr);
    chunks.push(f);
    const a = { offset: bytes, count: f.length };
    bytes += f.byteLength;
    return a;
  };
  const part = (g: PartGeometry) => ({ boxes: g.boxes.length / 9, data: push(g.boxes) });

  const bushes: number[][] = [];
  const hedges: number[][] = [];
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const exterior = residentialBatch({
    bush: (x, z, variant, flowers) => bushes.push([r3(x), r3(z), variant, flowers ? 1 : 0]),
    hedge: (minX, maxX, minZ, maxZ, hh) => hedges.push([r3(minX), r3(maxX), r3(minZ), r3(maxZ), r3(hh)]),
  })
    .drain()
    .sort((a, b) => (a.key + a.tile.join(',')).localeCompare(b.key + b.tile.join(',')))
    .map((e) => ({ key: e.key, tile: e.tile, vertices: e.p.length / 3, position: push(e.p), normal: push(e.n), uv: push(e.uv), color: push(e.c) }));

  const interiors: Record<string, unknown> = {};
  for (const h of RES_HOUSES) {
    const ip = interiorParts(h);
    interiors[h.id] = {
      rooms: ip.rooms.map((r) => ({ id: r.room.id, unit: r.room.unit, kind: r.room.kind, floor: r.room.floor, ...part(r.geo) })),
      devices: ip.devices.map((d) => ({ id: d.id, room: d.room, kind: d.kind, ...part(d.geo), tv: d.tv ? part(d.tv) : null, monitor: d.monitor ? part(d.monitor) : null })),
      screens: ip.screens.map((s) => ({ room: s.room, kind: s.kind, ...part(s.geo) })),
      glass: part(ip.glass),
      // G9d: Möbel für Kollision und Durchsuchen (Grundfläche lokal u/v, Höhe über dem Raumboden)
      items: interiorOf(h.id).items.map((it) => {
        const f = footprint(it);
        return { id: it.id, room: it.room, unit: it.unit, kind: it.kind, search: it.search ?? null, label: it.search ? SEARCH_LABEL[it.search] : '', flat: !!it.flat, u0: f.u0, u1: f.u1, v0: f.v0, v1: f.v1, y: it.y, h: it.h };
      }),
    };
  }
  const windows = RES_WINDOWS.map((_w, i) => [hash01(i, 17) < 0.35 ? 1 : 0, Math.round((0.85 + hash01(i, 23) * 0.3) * 1000) / 1000, Math.round(hash01(i, 29) * 1000) / 1000]);

  const bin = new Uint8Array(bytes);
  let o = 0;
  for (const c of chunks) {
    bin.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), o);
    o += c.byteLength;
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < bin.length; i++) {
    h ^= bin[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const json = JSON.stringify({ version: 1, bytes, checksum: h.toString(16), exterior, bushes, hedges, interiors, windows, colliders: residentialColliders().map((c) => [r3(c.rect.minX), r3(c.rect.minZ), r3(c.rect.maxX), r3(c.rect.maxZ), c.tag]) }) + '\n';
  return { json, bin };
}
