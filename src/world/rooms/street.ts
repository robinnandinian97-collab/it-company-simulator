import { MeshStandardMaterial } from 'three';
import type { WorldContext } from '../WorldContext';
import { box } from '../helpers';

/**
 * Plattenstreifen hinter der Vorplatzhecke.
 *
 * Grafik-Update „NPCs“: Bis hierher liefen bis zu neun Figuren auf EINER Spur (z ≈ −3,15, x 2,8–22,6) quer über den
 * Firmenparkplatz direkt vor dem Eingang – das ergab das Gedränge vor dem Geschäft, und die Figuren streiften die
 * Hecken. Das Stadtleben (Spaziergänger, Telefonieren, Gespräche bei Begegnungen, Polizeistreife, Joggende,
 * Lieferanten, der Obdachlose mit Kaffeebecher – jetzt auf einer Bank an der Gewerbestraße) gehört jetzt zur
 * gemeinsamen Bevölkerung der Stadt auf den echten Gehwegen (`pedestrians.ts`, Navigation `crowd.ts`).
 */
export function buildStreet(ctx: WorldContext): void {
  const paving = new MeshStandardMaterial({ color: 0x9a9ca0, roughness: 0.95 });
  box(4.7, 0.05, 0.86, paving, 4.5, -0.025, -3.3, ctx.scene, { cast: false });
}
