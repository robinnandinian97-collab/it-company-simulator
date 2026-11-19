import type { WorldContext } from '../WorldContext';
import { SlidingDoor, ceiling, downlight, floor, sign, wall } from '../structure';
import { box, place } from '../helpers';
import { plant } from '../props/furniture';
import { fireExtinguisher } from '../props/network';
import { PointLight } from 'three';
import { H } from '../layout';

/**
 * Flur (x 0–24, z 7–9.5) inklusive aller Innenwände und Türen.
 * Gibt die Serverraumtür zurück, damit der Serverraum ihre Zugangskontrolle steuern kann.
 */
export function buildCorridor(ctx: WorldContext): { serverDoor: SlidingDoor } {
  const { mats, scene, collision } = ctx;

  floor(ctx, 0, 24, 7, 9.5, mats.floor('carpet', 24, 2.5));
  ceiling(ctx, 0, 24, 7, 9.5);
  for (let x = 1.5; x < 24; x += 3) downlight(ctx, x, 8.25);
  for (const x of [4, 12, 20]) {
    const l = new PointLight(0xfff1e0, 6, 9, 1.6);
    l.position.set(x, H - 0.3, 8.25);
    scene.add(l);
  }

  // Südwand des Flurs: Empfang (offen), Labor (Tür), Serverraum (Fenster + Tür)
  wall(ctx, 'x', 7, 0, 24, [
    { at: 4.5, width: 2.2, top: 2.4 },
    { at: 13.0, width: 1.2 },
    { at: 18.6, width: 2.2, bottom: 0.9, top: 2.3, glass: true },
    { at: 20.5, width: 1.2 },
  ]);
  // Nordwand des Flurs: Glaswand zum Büro, Tür Büro, Tür Werkstatt
  wall(ctx, 'x', 9.5, 0, 24, [
    { at: 3.0, width: 5.3, bottom: 0.1, top: 2.6, glass: true },
    { at: 6.5, width: 1.4 },
    { at: 10.0, width: 5.4, bottom: 0.1, top: 2.6, glass: true },
    { at: 18.5, width: 1.2 },
  ]);
  // Stirnseiten
  wall(ctx, 'z', 0, 7, 9.5);
  wall(ctx, 'z', 24, 7, 9.5, [{ at: 8.25, width: 1.2 }]); // Durchgang zum Anbau Ost (Tür: rooms/annex.ts)
  // Innenwände
  wall(ctx, 'z', 9, 0, 7);
  wall(ctx, 'z', 17, 0, 7, [], mats.wallServer);
  wall(ctx, 'z', 13, 9.5, 16.5, [{ at: 13.0, width: 1.2 }]);

  // ---------- Türen ----------
  new SlidingDoor(ctx, { axis: 'x', at: 13.0, fixed: 7, width: 1.2, side: 1, slide: -1 });
  new SlidingDoor(ctx, { axis: 'x', at: 6.5, fixed: 9.5, width: 1.4, side: -1, slide: 1, glass: true });
  new SlidingDoor(ctx, { axis: 'x', at: 18.5, fixed: 9.5, width: 1.2, side: -1, slide: -1 });
  const serverDoor = new SlidingDoor(ctx, { axis: 'x', at: 20.5, fixed: 7, width: 1.2, side: 1, slide: -1, glass: true, locked: true });

  // ---------- Schilder ----------
  sign(ctx, ['Netzwerk-Labor', 'Raum 0.02'], 14.1, 1.55, 7.105, 0);
  sign(ctx, ['Serverraum', 'Zutritt nur mit Karte'], 21.8, 1.75, 7.105, 0);
  sign(ctx, ['Hauptbüro', 'Raum 0.04'], 7.85, 1.55, 9.395, Math.PI);
  sign(ctx, ['PC-Werkstatt', 'Raum 0.05'], 19.65, 1.55, 9.395, Math.PI);
  sign(ctx, ['Empfang'], 4.5, 2.6, 7.105, 0, 0.5, 0.12);

  // Notausgang-Schild am östlichen Ende
  box(0.36, 0.14, 0.03, mats.exitSign, 23.88, 2.55, 8.25, scene, { cast: false, ry: Math.PI / 2 });

  // ---------- Ausstattung ----------
  // neben den Durchgang zum Anbau Ost gerückt (vorher mittig vor der Stirnwand bei z 8,25)
  place(plant(mats, 'bush', 41), scene, 23.5, 9.2, 0, { w: 0.36, d: 0.36, collision });
  // westliches Flurende: Platz für die Kellertür (rooms/basement.ts)
  place(plant(mats, 'snake', 42), scene, 0.45, 9.1, 0, { w: 0.36, d: 0.36, collision });
  place(fireExtinguisher(mats), scene, 9.3, 7.2, 0, { w: 0.2, d: 0.2, collision });

  return { serverDoor };
}
