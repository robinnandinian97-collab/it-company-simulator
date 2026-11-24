/**
 * Einfache 2D-Kollision (XZ-Ebene) zwischen dem Spieler (Kreis) und
 * achsenparallelen Boxen (Wände, Möbel, Türen). Für Innenräume ausreichend,
 * performant und stabil.
 */
export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  enabled: boolean;
  tag?: string;
}

/** Kantenlänge einer Rasterzelle für statische Kollider (m) */
const CELL = 16;
const cellKey = (i: number, j: number): number => (i + 4096) * 8192 + (j + 4096);

export class CollisionWorld {
  /** Bewegliche/schaltbare Kollider (Räume, Türen, Fahrzeuge, Figuren) – werden immer alle geprüft */
  readonly colliders: Collider[] = [];
  /** Unveränderliche Kollider der Stadt (Hunderte): nur die Zellen um den Kreis werden geprüft */
  private readonly grid = new Map<number, Collider[]>();
  private staticCount = 0;
  private readonly near: Collider[] = [];

  add(minX: number, maxX: number, minZ: number, maxZ: number, tag?: string): Collider {
    const c: Collider = {
      minX: Math.min(minX, maxX),
      maxX: Math.max(minX, maxX),
      minZ: Math.min(minZ, maxZ),
      maxZ: Math.max(minZ, maxZ),
      enabled: true,
      tag,
    };
    this.colliders.push(c);
    return c;
  }

  /**
   * Unveränderliche Box (Stadtgebäude, Bäume, Laternen …) im Raster ablegen. Sie steht nicht in `colliders`
   * und kann nicht verschoben werden; `enabled` wirkt weiterhin.
   */
  addStatic(minX: number, maxX: number, minZ: number, maxZ: number, tag?: string): Collider {
    const c: Collider = { minX: Math.min(minX, maxX), maxX: Math.max(minX, maxX), minZ: Math.min(minZ, maxZ), maxZ: Math.max(minZ, maxZ), enabled: true, tag };
    for (let i = Math.floor(c.minX / CELL); i <= Math.floor(c.maxX / CELL); i++)
      for (let j = Math.floor(c.minZ / CELL); j <= Math.floor(c.maxZ / CELL); j++) {
        const k = cellKey(i, j);
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(c);
      }
    this.staticCount++;
    return c;
  }

  /** Statische Kollider, die `filter` erfüllen (Suche im Raster um einen Punkt) */
  findStatic(x: number, z: number, r: number, filter: (c: Collider) => boolean): Collider[] {
    return this.gather({ x, z }, r).filter(filter);
  }

  /** Beweglichen Kollider entfernen */
  remove(c: Collider): void {
    const i = this.colliders.indexOf(c);
    if (i >= 0) this.colliders.splice(i, 1);
  }

  /** Anzahl der Kollider (Diagnose) */
  get count(): { dynamic: number; static: number } {
    return { dynamic: this.colliders.length, static: this.staticCount };
  }

  /** Statische Kollider in der Nähe eines Kreises (ohne Doppelte) */
  private gather(p: { x: number; z: number }, r: number): Collider[] {
    const out = this.near;
    out.length = 0;
    const i0 = Math.floor((p.x - r) / CELL);
    const i1 = Math.floor((p.x + r) / CELL);
    const j0 = Math.floor((p.z - r) / CELL);
    const j1 = Math.floor((p.z + r) / CELL);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const list = this.grid.get(cellKey(i, j));
        if (list) for (const c of list) if (!out.includes(c)) out.push(c);
      }
    return out;
  }

  /** Liegt der Kreis in einer (aktiven) Box? Ohne Verschieben; optional nur Kollider, die `filter` erfüllen. */
  overlaps(p: { x: number; z: number }, r: number, filter?: (c: Collider) => boolean): boolean {
    const hit = (c: Collider) => c.enabled && p.x + r > c.minX && p.x - r < c.maxX && p.z + r > c.minZ && p.z - r < c.maxZ && (!filter || filter(c));
    return this.colliders.some(hit) || this.gather(p, r).some(hit);
  }

  /** Box über Mittelpunkt und Ausdehnung hinzufügen. */
  addCentered(cx: number, cz: number, width: number, depth: number, tag?: string): Collider {
    return this.add(cx - width / 2, cx + width / 2, cz - depth / 2, cz + depth / 2, tag);
  }

  /**
   * Schiebt einen Kreis (Position p, Radius r) aus allen überlappenden Boxen heraus.
   * Mehrere Iterationen lösen Ecken und Engstellen sauber auf.
   */
  resolveCircle(p: { x: number; z: number }, r: number, iterations = 3): void {
    for (let it = 0; it < iterations; it++) {
      let moved = false;
      const near = this.gather(p, r);
      for (let k = 0, n = this.colliders.length + near.length; k < n; k++) {
        const c = k < this.colliders.length ? this.colliders[k] : near[k - this.colliders.length];
        if (!c.enabled) continue;
        if (p.x + r <= c.minX || p.x - r >= c.maxX || p.z + r <= c.minZ || p.z - r >= c.maxZ) continue;

        const qx = Math.max(c.minX, Math.min(p.x, c.maxX));
        const qz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
        const dx = p.x - qx;
        const dz = p.z - qz;
        const distSq = dx * dx + dz * dz;

        if (distSq > 1e-10) {
          if (distSq >= r * r) continue;
          const dist = Math.sqrt(distSq);
          const push = r - dist;
          p.x += (dx / dist) * push;
          p.z += (dz / dist) * push;
          moved = true;
        } else {
          // Mittelpunkt liegt in der Box: entlang der kleinsten Eindringtiefe herausschieben
          const left = p.x - c.minX + r;
          const right = c.maxX - p.x + r;
          const back = p.z - c.minZ + r;
          const front = c.maxZ - p.z + r;
          const min = Math.min(left, right, back, front);
          if (min === left) p.x = c.minX - r;
          else if (min === right) p.x = c.maxX + r;
          else if (min === back) p.z = c.minZ - r;
          else p.z = c.maxZ + r;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }
}
