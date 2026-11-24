/**
 * Spielerinventar (Erweiterung W1): Gegenstände, die der Spieler bei sich trägt – Ausrüstung, Beute, Datenträger.
 * Nicht zu verwechseln mit dem Ersatzteillager der Firma (`PersistedState.inventory`) und dem Kellerlager.
 */

export type InvCategory = 'werkzeug' | 'elektronik' | 'computer' | 'datentraeger' | 'wertsache' | 'ausruestung' | 'sonstiges';
export type InvRarity = 'gewoehnlich' | 'ungewoehnlich' | 'selten' | 'episch' | 'legendaer';

/**
 * Wirkung von „Benutzen“:
 *  - licht: Lampe ein/aus (Welt)        - karte: Stadtplan öffnen (Welt)
 *  - trinken: verbrauchen               - oeffnen: Geldbörse öffnen → Bargeld
 *  - einzahlen: Bargeld aufs Konto      - tasche: als Tasche umhängen (Tragfähigkeit)
 *  - tragen: am Körper tragen (Handschuhe, Schuhe)
 *  - werkzeug: wird an Türen/Fenstern eingesetzt, nicht direkt benutzbar
 *  - analyse: am eigenen PC untersuchen (Datenträger-Analyse)
 */
export type InvUse = 'licht' | 'karte' | 'trinken' | 'oeffnen' | 'einzahlen' | 'tasche' | 'tragen' | 'werkzeug' | 'analyse';

export interface InvItemDef {
  id: string;
  name: string;
  category: InvCategory;
  rarity: InvRarity;
  /** Gewicht je Stück in kg */
  weight: number;
  /** Richtwert (€) je Stück – Grundlage für Verkaufspreise */
  value: number;
  /** maximale Stapelgröße (1 = nicht stapelbar) */
  stack: number;
  desc: string;
  /** Schlüssel des Icons (src/ui/inventory/itemIcons.ts) */
  icon: string;
  use?: InvUse;
  /** Tasche/Rucksack: zusätzliche Tragfähigkeit in kg */
  carry?: number;
  /** nicht verkaufbar (z. B. Firmenhandy, Schlüssel) */
  noSell?: boolean;
}

export interface InvEntry {
  uid: string;
  def: string;
  qty: number;
  /** Platz im Inventarraster (0 … INV_GRID-1) */
  slot: number;
  /** Zustand 0–100 (Geräte) */
  cond?: number;
  /** aus einem Einbruch (nur über den Hehler verkaufbar) */
  stolen?: boolean;
  /** Instanzdaten, z. B. Bargeld in einer Geldbörse, Inhalt eines Datenträgers */
  data?: Record<string, string | number | boolean>;
}

/** Abgelegter Gegenstand in der Welt (bleibt gespeichert, bis er wieder aufgehoben wird) */
export interface DroppedEntry {
  entry: InvEntry;
  x: number;
  y: number;
  z: number;
  ry: number;
  day: number;
}

export interface PlayerInvState {
  items: InvEntry[];
  /** Schnellzugriff 1–5: UID des Eintrags oder null */
  hotbar: (string | null)[];
  /** ausgewählter Schnellzugriffsplatz (0–4) oder -1 */
  selected: number;
  /** umgehängte Tasche (UID) */
  bag: string | null;
  /** am Körper getragene Ausrüstung (UIDs: Handschuhe, Schuhe) */
  worn: string[];
  /** eingeschaltete Lampe (UID) */
  lightOn: string | null;
  dropped: DroppedEntry[];
  /** Energydrink wirkt bis zu dieser absoluten Spielminute (etwas schneller laufen) */
  boostUntil: number;
  seq: number;
}
