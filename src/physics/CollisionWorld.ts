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

export class CollisionWorld {
  readonly colliders: Collider[] = [];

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
      for (const c of this.colliders) {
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
