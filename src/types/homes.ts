/**
 * Einbrüche in Wohnungen der Siedlung (Erweiterung W6) – gespeicherter Zustand. Rein fiktive Spielmechanik.
 */

export type HomeEntry = 'haustuer' | 'hintertuer' | 'fenster' | 'schluessel';

export interface HomeRun {
  unit: string;
  house: string;
  entry: HomeEntry;
  /** absolute Spielminute des Einstiegs */
  started: number;
  /** Polizei unterwegs – trifft zu dieser Minute ein (null = niemand hat etwas gemerkt) */
  policeAt: number | null;
  detected: boolean;
  /** lautestes Geräusch des Einbruchs (0–1) */
  noisePeak: number;
  /** in diesem Einbruch mitgenommen: Gegenstand und Wert (€) */
  taken: { def: string; qty: number; value: number }[];
  /** in diesem Einbruch durchsuchte Behälter */
  searched: string[];
}

export interface HomeNote {
  unit: string;
  house: string;
  day: number;
  minute: number;
  text: string;
}

export interface HomesState {
  run: HomeRun | null;
  /** durchsuchte Behälter: Möbel-ID → Tag (nach RESTOCK_DAYS wieder gefüllt) */
  emptied: Record<string, number>;
  /** mitgenommene Geräte (Möbel-ID) → Tag (Ersatz nach REPLACE_DAYS) */
  taken: Record<string, number>;
  /** Einbrüche je Wohnung */
  hits: Record<string, { day: number; detected: boolean }[]>;
  /** fehlgeschlagene Öffnungsversuche: Wohnung → Tag und Anzahl */
  attempts: Record<string, { day: number; n: number }>;
  /** Notizbuch: Beobachtungen */
  notes: HomeNote[];
  stats: { breakIns: number; detected: number; arrests: number; lootValue: number };
  /** bekannte Ersatzschlüssel (Datenträger-Hinweise, W7): Wohnung → Tag */
  keys: Record<string, number>;
}
