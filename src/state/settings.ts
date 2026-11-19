/** Grafik-Voreinstellungen; „eigene“ = Einzeloptionen weichen von jeder Voreinstellung ab */
export type GraphicsPreset = 'niedrig' | 'mittel' | 'hoch' | 'ultra';
export type ShadowQuality = 'aus' | 'niedrig' | 'mittel' | 'hoch' | 'ultra';
export type TextureQuality = 'niedrig' | 'mittel' | 'hoch' | 'ultra';
export type ViewDistance = 'kurz' | 'mittel' | 'weit' | 'maximal';
export type LightingQuality = 'einfach' | 'standard' | 'hoch';
export type EffectsQuality = 'aus' | 'mittel' | 'hoch' | 'ultra';

export interface Settings {
  mouseSensitivity: number; // 0.2 .. 3
  invertY: boolean;
  fov: number; // 60 .. 100
  /** Grafik-Voreinstellung (setzt die Einzeloptionen unten) */
  quality: GraphicsPreset | 'eigene';
  /** Schattenqualität (Auflösung, Filter, Reichweite der Schattenkarte) */
  shadowQuality: ShadowQuality;
  /** Texturqualität (Auflösung der prozeduralen Texturen, Normal-/Rauheitskarten, Anisotropie) */
  textureQuality: TextureQuality;
  /** Sichtweite (Kamera-Fernebene + Nebel) */
  viewDistance: ViewDistance;
  /** Beleuchtung (Raumlichter, Umgebungsreflexionen) */
  lighting: LightingQuality;
  /** Nachbearbeitung: Leuchten (Bloom), Umgebungsverdeckung (AO), Kantenglättung */
  effects: EffectsQuality;
  /** Render-Auflösung als Anteil der Bildschirmauflösung (0.5 .. 1) */
  renderScale: number;
  /** Spieltempo: Spielminuten pro Echtzeitsekunde */
  timeScale: 1 | 2 | 4;
  headBob: boolean;
  showFps: boolean;
  /** Gesamtlautstärke 0..1 */
  volume: number;
  /** Raumklang (Serverraum-Brummen, Lüftung) */
  ambience: boolean;
}

export type GraphicsOptions = Pick<Settings, 'shadowQuality' | 'textureQuality' | 'viewDistance' | 'lighting' | 'effects' | 'renderScale'>;

export const GRAPHICS_PRESETS: Record<GraphicsPreset, GraphicsOptions> = {
  niedrig: { shadowQuality: 'niedrig', textureQuality: 'niedrig', viewDistance: 'kurz', lighting: 'einfach', effects: 'aus', renderScale: 0.75 },
  mittel: { shadowQuality: 'mittel', textureQuality: 'mittel', viewDistance: 'mittel', lighting: 'standard', effects: 'mittel', renderScale: 1 },
  hoch: { shadowQuality: 'hoch', textureQuality: 'hoch', viewDistance: 'weit', lighting: 'standard', effects: 'hoch', renderScale: 1 },
  ultra: { shadowQuality: 'ultra', textureQuality: 'ultra', viewDistance: 'maximal', lighting: 'hoch', effects: 'ultra', renderScale: 1 },
};

const GRAPHICS_KEYS = Object.keys(GRAPHICS_PRESETS.hoch) as (keyof GraphicsOptions)[];

export const DEFAULT_SETTINGS: Settings = {
  mouseSensitivity: 1,
  invertY: false,
  fov: 75,
  quality: 'hoch',
  ...GRAPHICS_PRESETS.hoch,
  timeScale: 1,
  headBob: true,
  showFps: false,
  volume: 0.7,
  ambience: true,
};

/** Passt die Einzeloptionen zu einer Voreinstellung? Sonst „eigene“. */
export function matchPreset(o: GraphicsOptions): GraphicsPreset | 'eigene' {
  for (const [id, p] of Object.entries(GRAPHICS_PRESETS) as [GraphicsPreset, GraphicsOptions][]) {
    if (GRAPHICS_KEYS.every((k) => p[k] === o[k])) return id;
  }
  return 'eigene';
}

/**
 * Änderung der Grafikeinstellungen auflösen: Eine Voreinstellung setzt alle Einzeloptionen,
 * eine geänderte Einzeloption macht daraus „eigene“ (bzw. die passende Voreinstellung).
 */
export function graphicsPatch(current: Settings, patch: Partial<Settings>): Partial<Settings> {
  if (patch.quality && patch.quality !== 'eigene') return { ...patch, ...GRAPHICS_PRESETS[patch.quality] };
  if (GRAPHICS_KEYS.some((k) => k in patch)) {
    const next = { ...current, ...patch };
    return { ...patch, quality: matchPreset(next) };
  }
  return patch;
}

/**
 * Empfohlene Voreinstellung für den ersten Start (noch keine gespeicherten Einstellungen),
 * abgeleitet aus der gemeldeten Grafikkarte: Software-Renderer → Niedrig, integrierte GPUs → Mittel.
 */
export function recommendedPreset(gpu: string, opts: { mobile?: boolean } = {}): GraphicsPreset {
  const g = gpu.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render|microsoft basic/.test(g)) return 'niedrig';
  if (opts.mobile || /mali|adreno|powervr|apple gpu/.test(g)) return 'niedrig';
  if (/intel|uhd|iris|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics/.test(g)) return 'mittel';
  return 'hoch';
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

/**
 * Gespeicherte Einstellungen (auch ältere Fassungen) in die aktuelle Form bringen.
 * Ältere Stände kennen nur `quality` (niedrig/mittel/hoch) und `shadows` (an/aus).
 */
export function normalizeSettings(raw: Partial<Settings> & { shadows?: boolean } | null | undefined): Settings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const s: Settings = { ...DEFAULT_SETTINGS, ...(raw ?? {}) } as Settings;
  delete (s as { shadows?: boolean }).shadows;
  const preset = pick(r.quality, ['niedrig', 'mittel', 'hoch', 'ultra', 'eigene'] as const, 'hoch');
  const base = GRAPHICS_PRESETS[preset === 'eigene' ? 'hoch' : preset];
  const legacy = r.shadowQuality === undefined;
  s.shadowQuality = pick(r.shadowQuality, ['aus', 'niedrig', 'mittel', 'hoch', 'ultra'] as const, base.shadowQuality);
  if (legacy && r.shadows === false) s.shadowQuality = 'aus';
  s.textureQuality = pick(r.textureQuality, ['niedrig', 'mittel', 'hoch', 'ultra'] as const, base.textureQuality);
  s.viewDistance = pick(r.viewDistance, ['kurz', 'mittel', 'weit', 'maximal'] as const, base.viewDistance);
  s.lighting = pick(r.lighting, ['einfach', 'standard', 'hoch'] as const, base.lighting);
  s.effects = pick(r.effects, ['aus', 'mittel', 'hoch', 'ultra'] as const, base.effects);
  const scale = Number(r.renderScale);
  s.renderScale = Number.isFinite(scale) ? Math.min(1, Math.max(0.5, scale)) : base.renderScale;
  s.quality = matchPreset(s);
  return s;
}
