import type { SiteTemplate } from '@/data/fleet';
import type { UgItem } from './domain';

/**
 * Nachtsystem (illegaler Geschäftszweig, rein fiktive Spielmechanik) – Datentypen.
 * Alles hier wird im Spielstand unter `night` gespeichert (siehe gameStore / createNightState()).
 */

/** Tagesabschnitt (TimeSystem) */
export type DayPhase = 'morgen' | 'tag' | 'abend' | 'nacht';

/** Fensterzustand */
export type WindowState = 'offen' | 'gekippt' | 'geschlossen' | 'verriegelt';
/** Türzustand (Eingangstür) */
export type DoorState = 'offen' | 'geschlossen' | 'abgeschlossen' | 'verriegelt';
/** Alarmanlage */
export type AlarmStatus = 'aus' | 'scharf' | 'ausgeloest' | 'defekt';

/** Beutetypen (LootSystem) */
export type LootType = 'buero-laptop' | 'gaming-laptop' | 'business-pc' | 'gaming-pc' | 'smartphone' | 'tablet' | 'server' | 'monitor' | 'komponente';

/**
 * Ein Gerät als mögliche Beute. Erweitert den Gegenstand des Kellers (UgItem), damit es ohne Umwandlung ins
 * Kellerlager übernommen werden kann (Wert, Werkbank, Verkauf, Beschlagnahme funktionieren unverändert).
 */
export interface LootItem extends UgItem {
  lootType: LootType;
  /** Gewicht in kg */
  weight: number;
  /** Platzbedarf (Inventargröße) in Taschenplätzen */
  size: number;
  /** Herkunftsgebäude (Kunden-ID) */
  origin: string;
}

/** Ausstattung eines Gebäudes: Gerät an einem festen Platz des Grundrisses */
export interface BuildingDevice extends LootItem {
  /** Index in NIGHT_LAYOUTS[layout].spots */
  spot: number;
  taken: boolean;
}

/** Sicherheitsdienst eines Gebäudes */
export interface GuardService {
  company: string;
  name: string;
  /** Schicht in Minuten des Tages (z. B. 20:00–06:00) */
  shiftStart: number;
  shiftEnd: number;
  /** für die laufende/kommende Nacht eingeteilt */
  onDuty: boolean;
  /** Aufmerksamkeit 0,6–1,4 (wirkt auf die Erkennung) */
  vigilance: number;
}

/** Was der Spieler über ein Gebäude weiß (aus Tagesaufträgen und Erkundung) */
export interface BuildingIntel {
  equipment: boolean;
  layout: boolean;
  cameras: boolean;
  guard: boolean;
  alarmCode: boolean;
  /** zuletzt beobachtete Fenster/Tür (mit absoluter Spielminute) */
  observed: { windows: WindowState[]; door: DoorState; guardOnDuty: boolean; at: number } | null;
  notes: string[];
}

export interface BuildingState {
  /** = Kunden-ID */
  id: string;
  name: string;
  /** Gebäudetyp und Grundriss (Innenraum-Vorlage) */
  kind: SiteTemplate;
  /** aktuelle Sicherheitsstufe 1–5 (Grundwert + vorübergehende Erhöhung nach Vorfällen) */
  security: number;
  baseSecurity: number;
  /** Anzahl aktiver Kameras (aus der Grundrissvorlage) */
  cameras: number;
  equipment: BuildingDevice[];
  windows: WindowState[];
  door: DoorState;
  alarm: AlarmStatus;
  /** vierstelliger Code der Alarmanlage */
  alarmCode: string;
  guard: GuardService | null;
  /** erledigte offizielle Aufträge (Ticket-IDs) */
  jobsDone: string[];
  lastJobDay: number;
  intel: BuildingIntel;
  breakIns: number;
  lastBreakInDay: number;
  /** erhöhte Wachsamkeit bis einschließlich Tag … (nach Einbruch oder Vorfall) */
  alertUntil: number;
  /** Ersatzbeschaffung gestohlener Geräte an Tag … (0 = nichts ausstehend) */
  restockDay: number;
}

export type EntryMethod = 'tuer' | 'fenster' | 'code';

/** Laufender Einbruch */
export interface NightRun {
  buildingId: string;
  missionId: string | null;
  started: number;
  entry: EntryMethod;
  alarm: AlarmStatus;
  /** absolute Spielminute, zu der die Polizei eintrifft (null = nicht alarmiert) */
  policeAt: number | null;
  /** Eingangsverzögerung der Alarmanlage: bis zu dieser Minute muss sie am Bedienteil abgeschaltet sein */
  alarmDeadline: number | null;
  /** zuletzt auf Zufallsereignisse geprüfte Spielminute */
  lastEventMinute: number;
  /** Anzahl der Entdeckungen (Kamera, Wache) */
  detections: number;
  /** von einer Wache gesehen (beschreibbar) */
  seenByGuard: boolean;
  /** von einer Kamera aufgenommen */
  filmed: boolean;
  bag: LootItem[];
  noise: number;
}

export type NightObjective =
  | { kind: 'geraet'; deviceId: string; label: string }
  | { kind: 'laptops'; count: number }
  | { kind: 'pcs'; count: number }
  | { kind: 'smartphones'; count: number }
  | { kind: 'unentdeckt'; minValue: number };

export interface NightMission {
  id: string;
  title: string;
  client: string;
  buildingId: string;
  objective: NightObjective;
  difficulty: number;
  /** Prämie in NXC */
  reward: number;
  /** nötiger Ruf in der Szene */
  minRep: number;
  offeredDay: number;
  expires: number;
  status: 'angebot' | 'aktiv' | 'erfuellt' | 'gescheitert' | 'abgelaufen';
  /** bereits abgelieferte Geräte (Sammelziele über mehrere Gänge) */
  progress: number;
  /** in diesem Auftrag entdeckt worden */
  detected: boolean;
  /** Ergebnistext nach Abschluss */
  result?: string;
}

export interface WantedEvent {
  day: number;
  minute: number;
  kind: 'entdeckt' | 'alarm' | 'gefasst' | 'kontrolle' | 'strafe' | 'beschlagnahme' | 'einschraenkung' | 'info';
  text: string;
}

export interface WantedState {
  /** Fahndungslevel 0–5 (Sterne, mit Nachkommastellen) */
  level: number;
  /** Beweislast aus Aufnahmen/Zeugen (0–100) – sinkt langsam, steigert Kontrollen */
  evidence: number;
  /** Nachteinbrüche gesperrt bis einschließlich Tag … (Observation) */
  nightBanUntil: number;
  /** Außendienst-Fahrzeug sichergestellt bis einschließlich Tag … */
  vehicleHoldUntil: number;
  /** Ruf in der Szene 0–100 (bessere Aufträge, Hehlerpreise) */
  streetRep: number;
  /** illegaler Fortschritt: Einbrüche, Beutewert (€), Festnahmen */
  heists: number;
  lootValue: number;
  arrests: number;
  fines: number;
  seized: number;
  lastDay: number;
  record: WantedEvent[];
}

export interface NightEvent {
  day: number;
  minute: number;
  title: string;
  text: string;
}

export interface NightState {
  buildings: Record<string, BuildingState>;
  /** absolute Spielminute der letzten Gebäudeaktualisierung (BuildingStateSystem) */
  lastTick: number;
  lastDay: number;
  run: NightRun | null;
  /** Beute im Fahrzeug (noch nicht im Keller) */
  stash: LootItem[];
  missions: NightMission[];
  missionsDay: number;
  wanted: WantedState;
  /** Ausbau des illegalen Geschäftszweigs (UndergroundBusinessSystem) */
  business: { tier: number; fenced: number; fenceEarnings: number };
  log: NightEvent[];
  seq: number;
}
