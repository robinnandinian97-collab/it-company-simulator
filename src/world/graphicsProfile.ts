import type { Settings } from '@/state/settings';

/**
 * Technische Werte zu den Grafikeinstellungen (rein, ohne Three.js – testbar).
 * World.applySettings setzt diese Werte um.
 */
export interface GraphicsProfile {
  /** Schatten an/aus, Kartengröße, weicher Filter, halbe Kantenlänge des Schattenbereichs um den Spieler (m) */
  shadow: { enabled: boolean; mapSize: number; soft: boolean; extent: number; radius: number; interval: number };
  /** Auflösungsfaktor der Oberflächentexturen, Normal-/Rauheitskarten, Anisotropie */
  texture: { scale: number; detailMaps: boolean; anisotropy: number };
  /** Kamera-Fernebene und Nebel (m) */
  view: { far: number; fogNear: number; fogFar: number };
  /** Raumlichter an, Stärke der Umgebungsreflexionen */
  lighting: { pointLights: boolean; envScale: number; hemiScale: number };
  /** Nachbearbeitung */
  effects: { composer: boolean; bloom: boolean; bloomHalfRes: boolean; ao: boolean; aoScale: number; msaa: number };
  /** Pixelverhältnis = min(Gerät, maxDpr) × renderScale */
  maxDpr: number;
  renderScale: number;
  /** Stadtleben: Anzahl der Passanten auf dem Gehweg (je Figur ≈ 12 Draw Calls) */
  npc: { pedestrians: number };
}

export function graphicsProfile(s: Settings): GraphicsProfile {
  const sq = s.shadowQuality;
  const shadow = {
    aus: { enabled: false, mapSize: 512, soft: false, extent: 10, radius: 1, interval: 1 },
    niedrig: { enabled: true, mapSize: 1024, soft: false, extent: 10, radius: 1, interval: 0.25 },
    mittel: { enabled: true, mapSize: 2048, soft: false, extent: 12, radius: 1, interval: 0.15 },
    hoch: { enabled: true, mapSize: 2048, soft: true, extent: 12, radius: 2, interval: 0.1 },
    ultra: { enabled: true, mapSize: 4096, soft: true, extent: 15, radius: 2, interval: 0.05 },
  }[sq];
  const texture = {
    niedrig: { scale: 0.5, detailMaps: false, anisotropy: 1 },
    mittel: { scale: 1, detailMaps: false, anisotropy: 4 },
    hoch: { scale: 1, detailMaps: true, anisotropy: 8 },
    ultra: { scale: 2, detailMaps: true, anisotropy: 16 },
  }[s.textureQuality];
  const view = {
    kurz: { far: 22, fogNear: 10, fogFar: 22 },
    mittel: { far: 40, fogNear: 22, fogFar: 40 },
    weit: { far: 70, fogNear: 30, fogFar: 70 },
    maximal: { far: 120, fogNear: 50, fogFar: 120 },
  }[s.viewDistance];
  const lighting = {
    einfach: { pointLights: false, envScale: 0.7, hemiScale: 2.1 },
    standard: { pointLights: true, envScale: 1, hemiScale: 1 },
    hoch: { pointLights: true, envScale: 1.35, hemiScale: 0.9 },
  }[s.lighting];
  const effects = {
    aus: { composer: false, bloom: false, bloomHalfRes: true, ao: false, aoScale: 0.5, msaa: 0 },
    mittel: { composer: true, bloom: true, bloomHalfRes: true, ao: false, aoScale: 0.5, msaa: 4 },
    hoch: { composer: true, bloom: true, bloomHalfRes: true, ao: true, aoScale: 0.5, msaa: 4 },
    ultra: { composer: true, bloom: true, bloomHalfRes: false, ao: true, aoScale: 1, msaa: 4 },
  }[s.effects];
  return {
    shadow,
    texture,
    view,
    lighting,
    effects,
    maxDpr: s.quality === 'ultra' || s.effects === 'ultra' ? 2 : 1.5,
    renderScale: Math.min(1, Math.max(0.5, s.renderScale)),
    npc: { pedestrians: { kurz: 3, mittel: 5, weit: 7, maximal: 9 }[s.viewDistance] },
  };
}
