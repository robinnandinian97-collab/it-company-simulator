/**
 * Domänentypen für die Spielsysteme. Phase 1 nutzt einen Teil davon;
 * die übrigen definieren die Schnittstellen für spätere Phasen
 * (Aufträge, Mitarbeiter, Inventar, PC-Building, Netzwerk).
 */

export type RoomId = 'reception' | 'office' | 'workshop' | 'netlab' | 'serverroom' | 'corridor';

// ---------- Unternehmen / Finanzen ----------
export interface Transaction {
  id: string;
  day: number;
  minute: number;
  amount: number;
  label: string;
  category: TxCategory;
}

export type TxCategory = 'start' | 'income' | 'rent' | 'power' | 'hardware' | 'salary' | 'staff' | 'loan' | 'interest' | 'tax' | 'misc' | 'underground';

export type SkillId = 'hardware' | 'network' | 'server' | 'support' | 'security' | 'projectmanagement';

export type StaffRole = 'support' | 'network' | 'sysadmin' | 'hardware' | 'azubi';
export type TraitId = 'schnell' | 'sorgfaeltig' | 'kundenfreundlich' | 'lernbereit' | 'teamplayer' | 'unzuverlaessig';
/** Aufgabenbereich: Tickets bearbeiten oder IT-Betrieb (eigene Server + Wartungsverträge) */
export type Duty = 'tickets' | 'betrieb';

export interface Employee {
  id: string;
  name: string;
  /** Rollenbezeichnung (Anzeige) */
  role: string;
  roleId: StaffRole;
  /** Bruttomonatsgehalt */
  salaryPerMonth: number;
  skills: Partial<Record<SkillId, number>>; // 0..100
  traits: TraitId[];
  qualification: string;
  experience: number;
  hiredDay: number;
  /** Zufriedenheit 0..100 */
  morale: number;
  duty: Duty;
  /** übernimmt passende Tickets selbstständig */
  autoAssign: boolean;
  seat: number;
  shirt: string;
  task: { ticketId: string; start: number; end: number; chance: number } | null;
  training: { id: string; until: number } | null;
  /** Kündigung durch den Mitarbeiter wirksam am Ende dieses Tages */
  leavingDay?: number;
  lastTalkDay?: number;
  stats: { done: number; failed: number };
}

export interface Candidate {
  id: string;
  name: string;
  roleId: StaffRole;
  skills: Partial<Record<SkillId, number>>;
  traits: TraitId[];
  qualification: string;
  experience: number;
  /** Gehaltsvorstellung (brutto/Monat) */
  salary: number;
  expiresDay: number;
  interviewed: boolean;
  shirt: string;
}

export interface Loan {
  id: string;
  principal: number;
  /** Zinssatz p. a. in Prozent */
  rate: number;
  months: number;
  /** Restschuld */
  remaining: number;
  payment: number;
  paidMonths: number;
  startDay: number;
}

export interface Contract {
  customerId: string;
  fee: number;
  since: number;
}

// ---------- Aufträge / Tickets (Phase 5) ----------
export type TicketPriority = 'niedrig' | 'normal' | 'hoch' | 'kritisch';
/** offen = Angebot, in_bearbeitung = angenommen, geloest = abgeschlossen & berechnet */
export type TicketStatus = 'offen' | 'in_bearbeitung' | 'geloest' | 'fehlgeschlagen' | 'abgelehnt';
export type Difficulty = 'einfach' | 'mittel' | 'schwer' | 'experte';
export type TicketKind = 'repair' | 'remote' | 'build' | 'lab' | 'server' | 'onsite';

// ---------- Außendienst (Phase 13B) ----------
/** Woran beim Kunden gearbeitet wird – jeweils mit dem passenden bestehenden System */
export type OnsiteWork = 'lab' | 'server' | 'device';
export type OnsiteStation = 'netzschrank' | 'accesspoint' | 'server' | 'arbeitsplatz' | 'drucker';

export interface OnsiteJob {
  work: OnsiteWork;
  station: OnsiteStation;
  /** Netzwerk-Labor- bzw. Server-Manager-Aufgabe (wie bei Labor-/Serveraufträgen) */
  labTask?: string;
  srvTask?: string;
  /** Gerätefehler (Diagnose wie in der Geräteannahme) */
  deviceType?: 'desktop' | 'laptop' | 'printer';
  fault?: 'psu' | 'ram' | 'ssd' | 'overheat' | 'windows' | 'driver' | 'network' | 'offline' | 'paperjam';
  /** benötigte Werkzeuge und Ersatzteile (Komponenten-IDs); Teile werden beim Kunden verbraucht */
  tools: string[];
  parts: string[];
  /** geschätzter Zeitaufwand vor Ort (Minuten) */
  minutes: number;
  arrivedAt?: number;
  /** Kundenbesuch: geklingelt, vom Kunden empfangen, Auftrag besprochen und gestartet (Godot, Phase 8) */
  startedAt?: number;
  /**
   * Kundengerät in der mobilen Werkstatt (Godot, Phase 9): beim Kunden → vom Spieler getragen → auf der Arbeitsbank
   * im Transporter → repariert zurückgegeben. Fehlt das Feld, gilt der bisherige Ablauf (Diagnose direkt vor Ort).
   */
  deviceAt?: 'kunde' | 'spieler' | 'fahrzeug' | 'zurueck';
  /** Fahrzeug, in dessen Werkstatt das Gerät liegt */
  deviceVehicle?: string;
  solvedAt?: number;
  tests: string[];
  diagnosis?: OnsiteJob['fault'];
  failedAttempts: number;
  partsUsed: string[];
  /** Arbeitsprotokoll (durchgeführte Arbeiten) */
  log: string[];
  report?: { causeId: string; confirmedBy: string; minutes: number; at: number; notes: string };
}

export interface Vehicle {
  id: string;
  type: 'servicewagen' | 'transporter' | 'it-transporter';
  /** Kennzeichen */
  plate: string;
  /** Ladung: Komponenten-ID → Anzahl (Werkzeuge und Ersatzteile) */
  inventory: Record<string, number>;
  /** 'office' oder Kunden-ID des Standorts */
  at: string;
  /** Position und Ausrichtung auf dem Parkplatz */
  x: number;
  z: number;
  heading: number;
  km: number;
}

/** Netzwerk-Konfiguration eines (simulierten) Kunden-PCs */
export interface RemoteNic {
  dhcp: boolean;
  ip: string;
  mask: string;
  gateway: string;
  dns: string[];
  linkUp: boolean;
}

/** Zustand einer Fernwartungsumgebung beim Kunden */
export interface RemoteState {
  host: string;
  user: string;
  domain: string;
  /** Netz des Kunden, z. B. "192.168.21" (/24) */
  net: string;
  router: string;
  /** IP-Adressen, die DNS-Anfragen beantworten (inkl. interner Zone) */
  dnsServers: string[];
  hosts: { name: string; ip: string; role: string }[];
  nic: RemoteNic;
  account?: { name: string; locked: boolean; enabled: boolean; pwExpired: boolean };
  printer?: { name: string; ip: string; spoolerStuck: boolean; jobs: string[]; spoolerStopped?: boolean };
  /** Diagnose-Befehle ausgeführt (für die Checkliste) */
  analyzed: boolean;
  connected: boolean;
}

export interface BuildRequirements {
  minRamGb: number;
  ssd: boolean;
  minGrade: 'sehr gut' | 'gut' | 'befriedigend';
  needsGpu: boolean;
}

export interface Ticket {
  id: string;
  number: string;
  customerId: string;
  title: string;
  description: string;
  priority: TicketPriority;
  difficulty: Difficulty;
  status: TicketStatus;
  tasks: { id: string; text: string; done: boolean }[];
  reward: { money: number; xp: number; reputation: number };
  kind: TicketKind;
  scenario: string;
  /** Zeitpunkte in absoluten Spielminuten (Tag 1, 00:00 = 0) */
  created: number;
  deadline: number;
  offerExpires: number;
  /** Problem behoben (bereit zum Abschluss) */
  solved: boolean;
  helpUsed: number;
  remote?: RemoteState;
  requirements?: BuildRequirements;
  /** beim Reparaturauftrag aus dem Lager verbaute Teile (werden berechnet) */
  partsUsed?: string[];
  /** Physisches Kundengerät (Geräteannahme am Empfang), siehe CustomerDevice */
  deviceId?: string;
  /** abweichende Ursachenliste für die Dokumentation (z. B. je Gerätefehler) */
  causes?: { id: string; label: string }[];
  correctCause?: string;
  /** Reparatur fertig (absolute Spielminute) – maßgeblich für die Termintreue */
  repairedAt?: number;
  /** ausgelieferter PC (Bauauftrag) */
  deliveredPc?: string;
  /** beim Abschluss dokumentierte Ursache */
  causeId?: string;
  /** Hinweis auf Fristüberschreitung bereits gezeigt */
  warned?: boolean;
  /** Mitarbeiter, der das Ticket bearbeitet (Delegation) */
  assignee?: string;
  /** Außendienstauftrag: Arbeit beim Kunden vor Ort */
  onsite?: OnsiteJob;
  /** Mehrstufiges Projekt: abgeschlossene Phasen und bereits gezahlte Abschläge */
  stagesDone?: number;
  advancePaid?: number;
  /** Mitarbeiter ist gescheitert – nicht erneut automatisch vergeben */
  escalated?: boolean;
  /** von einem Mitarbeiter abgeschlossen */
  closedBy?: string;
  closed?: { day: number; minute: number; paid: number; onTime: boolean; causeCorrect: boolean | null };
}

// ---------- Empfang: Termine ----------
export type AppointmentKind = 'kunde' | 'besprechung' | 'lieferung' | 'wartung' | 'extern';

export interface Appointment {
  /** eindeutig je Tag und Reihenfolge, z. B. apt-12-0 */
  id: string;
  day: number;
  /** Beginn (Minute des Tages) */
  minute: number;
  /** Dauer in Minuten */
  duration: number;
  kind: AppointmentKind;
  title: string;
  detail?: string;
  customerId?: string;
  /** am Empfang vereinbarter Folgetermin: der Kunde kommt mit diesem Anliegen wieder (siehe Besucher) */
  concern?: VisitConcern;
  /** dafür bereits festgelegte Auftragsvorlage */
  scenarioId?: string;
  /** zugehöriges Ticket (z. B. Abholung eines reparierten Geräts) */
  ticketId?: string;
}

// ---------- Empfang: spontane Besucher ----------
export type VisitConcern = 'notfall' | 'neuer-pc' | 'netzwerk' | 'wartung' | 'angebot' | 'reparatur' | 'bestand' | 'beratung' | 'abholung';
/**
 * angekuendigt → (klingelt) wartet → empfang (an der Theke) / wartebereich → Abschluss:
 * angenommen · termin · abgewiesen · gegangen (keine Reaktion) · entfallen (Tagesende / verpasst)
 */
export type VisitStatus = 'angekuendigt' | 'wartet' | 'empfang' | 'wartebereich' | 'angenommen' | 'termin' | 'abgewiesen' | 'gegangen' | 'entfallen';

export interface Visit {
  /** eindeutig, z. B. v-12-0 bzw. v-apt-12-v3 (aus vereinbartem Termin) */
  id: string;
  day: number;
  /** geplante Ankunft (Minute des Tages) */
  minute: number;
  customerId: string;
  concern: VisitConcern;
  /** seltenes Ereignis: besonders lukrativ bzw. besonders dringend */
  special?: 'grossauftrag' | 'eilfall';
  status: VisitStatus;
  /** bei Ankunft festgelegt (Auftragsvorlage bzw. betroffenes Ticket) */
  scenarioId?: string;
  ticketId?: string;
  /** absolute Spielminuten */
  arrivedAt?: number;
  leaveAt?: number;
  /** kurze Beschreibung des Ausgangs für Empfangsrechner und Meldungen */
  outcome?: string;
  /** aus einem vereinbarten Termin entstanden */
  appointmentId?: string;
  /** mitgebrachtes Gerät (Anliegen „Reparatur“), bei Ankunft festgelegt */
  device?: DeviceSpec;
}

// ---------- Geräteannahme / Werkstatt ----------
export type DeviceType = 'desktop' | 'laptop' | 'printer';
export type DeviceFault = 'psu' | 'ram' | 'ssd' | 'overheat' | 'windows' | 'driver' | 'network' | 'offline' | 'paperjam';
/**
 * Neu angenommen → Wartet auf Diagnose (in der Werkstatt) → In Bearbeitung → (Wartet auf Ersatzteile) →
 * Reparatur abgeschlossen → Bereit zur Abholung (am Empfang, Kunde benachrichtigt) → Abgeschlossen (bezahlt)
 */
export type RepairStage = 'angenommen' | 'diagnose' | 'bearbeitung' | 'ersatzteile' | 'repariert' | 'abholbereit' | 'abgeschlossen';

/** Was der Kunde mitbringt (vor der Annahme) */
export interface DeviceSpec {
  type: DeviceType;
  manufacturer: string;
  model: string;
  serial: string;
  fault: DeviceFault;
  /** tatsächlich vorhandene sichtbare Schäden und mitgebrachtes Zubehör (IDs) */
  damages: string[];
  accessories: string[];
  /** gewünschte Fertigstellung in Tagen ab heute */
  wishDays: number;
}

export interface DeviceIntake {
  contact: string;
  description: string;
  damages: string[];
  accessories: string[];
  priority: TicketPriority;
  dueDay: number;
  /** Protokoll stimmt mit dem Gerät überein */
  damagesOk: boolean;
  accessoriesOk: boolean;
}

export interface CustomerDevice extends DeviceSpec {
  /** eindeutig (zugleich ID des Gegenstands in der Welt), z. B. dev-3 */
  id: string;
  customerId: string;
  ticketId: string;
  stage: RepairStage;
  intake: DeviceIntake;
  /** Desktop: Bestückung und Defekte (für die PC-Montage) */
  parts?: Record<string, string>;
  defects?: Record<string, boolean>;
  /** Laptop/Drucker: durchgeführte Prüfungen und gestellte Diagnose */
  tests: string[];
  diagnosis?: DeviceFault;
  /** benötigtes Ersatzteil (Komponenten-ID), falls nicht auf Lager */
  partNeeded?: string;
  failedAttempts: number;
  createdAt: number;
  repairedAt?: number;
  closedAt?: number;
}

// ---------- Großhandel ----------
/** Angebot im Bereich „Sofort lieferbar“ (wechselt regelmäßig) */
export interface WholesaleOffer {
  componentId: string;
  /** Angebotspreis je Stück */
  price: number;
  /** Restbestand beim Großhändler */
  stock: number;
  /** Sonderangebot (unter Listenpreis) */
  deal: boolean;
}

export interface WholesaleOrderLine {
  componentId: string;
  qty: number;
  unitPrice: number;
  /** voraussichtliche Lieferung (absolute Spielminute) */
  eta: number;
  /** tatsächlich ins Lager übernommen (absolute Spielminute) */
  deliveredAt?: number;
}

export interface WholesaleOrder {
  id: string;
  /** Bestellnummer, z. B. B-5001 */
  number: string;
  /** Bestellzeitpunkt (absolute Spielminute) */
  created: number;
  source: 'sofort' | 'katalog';
  lines: WholesaleOrderLine[];
  shipping: number;
  total: number;
}

export interface WholesaleState {
  offers: WholesaleOffer[];
  /** Spieltag, an dem das aktuelle Sofort-Sortiment erstellt wurde */
  offersDay: number;
  nextRefreshDay: number;
  orders: WholesaleOrder[];
  seq: number;
}

// ---------- Geheimer Keller / fiktive Untergrundwirtschaft (Phase 14) ----------
// Reine Spielmechanik: fiktive Geräte, fiktive Währung (NexCoin, NXC), fiktive Ziel-Wallets.
/** tablet, server, monitor: Beute aus Nachteinbrüchen (Nachtsystem) */
export type UgItemKind = 'desktop' | 'laptop' | 'phone' | 'component' | 'special' | 'tablet' | 'server' | 'monitor';
/** Qualitätsstufe (C = einfach … S = herausragend) */
export type UgQuality = 'C' | 'B' | 'A' | 'S';
export type UgRarity = 'gewoehnlich' | 'selten' | 'episch';
export type UgUpgradeId = 'rig' | 'monitors' | 'bench' | 'storage' | 'analysis' | 'security';

/** Gegenstand im Kellerlager (bzw. in einem Paket oder Angebot) */
export interface UgItem {
  /** eindeutig, z. B. ugi-12 */
  id: string;
  kind: UgItemKind;
  name: string;
  /** Bauteil aus dem Hardware-Katalog (kind 'component') */
  componentId?: string;
  /** fiktive Spezialhardware / Ersatzteil (kind 'special') */
  specialId?: string;
  /** Desktop: Slot → Komponenten-ID; Notebook: ram/fan/wlan → Komponenten-ID */
  parts?: Record<string, string>;
  /** tatsächlicher Zustand 0–100 */
  condition: number;
  /** an der Arbeitsbank untersucht (Zustand und Mängel bekannt) */
  examined: boolean;
  quality: UgQuality;
  rarity: UgRarity;
  /** im Spiel als gestohlen/illegal gekennzeichnet */
  stolen: boolean;
  /** Grundwert in € (ohne Zustand/Qualität; Desktop: aus den Bauteilen berechnet) */
  base: number;
  /** Einkaufspreis in NXC (0 = selbst erzeugt, z. B. ausgebaut) */
  paid: number;
  day: number;
  /** Mängel-IDs (siehe UG_DEFECTS) */
  defects: string[];
  /** Smartphone auf Werkszustand zurückgesetzt */
  wiped?: boolean;
  /** Herkunft an der Werkbank verschleiert (fiktiv): nicht mehr als gestohlen gekennzeichnet, Firmenverkauf mit Restrisiko */
  laundered?: boolean;
  /** Verschleierung fehlgeschlagen – Manipulationsspuren, kein zweiter Versuch */
  tampered?: boolean;
}

export interface UgOffer {
  id: string;
  item: UgItem;
  /** Preis je Stück in NXC */
  price: number;
  stock: number;
  seller: string;
  /** Händlerbewertung 1–5 */
  rating: number;
  /** vom Händler angegebener Zustand (ohne Analysewerkzeug evtl. geschönt) */
  shownCondition: number;
  deliveryDays: number;
  /** verdecktes Betrugsangebot */
  scam: boolean;
}

export type UgOrderStatus = 'unterwegs' | 'zugestellt' | 'abgefangen' | 'betrug';
export interface UgOrder {
  id: string;
  number: string;
  item: UgItem;
  qty: number;
  /** Summe in NXC */
  total: number;
  seller: string;
  scam: boolean;
  /** absolute Spielminuten */
  created: number;
  eta: number;
  deliveredAt?: number;
  status: UgOrderStatus;
}

/** Gelieferte Sendung – liegt als tragbares Paket im Keller, bis sie ausgepackt wird */
export interface UgParcel {
  id: string;
  orderNumber: string;
  items: UgItem[];
  /** Ablageplatz im Keller (Index in PARCEL_SPOTS) */
  spot: number;
}

/** Fiktives Ziel-Wallet für das Hacking-Minispiel */
export interface UgTarget {
  id: string;
  label: string;
  address: string;
  /** Guthaben in NXC */
  balance: number;
  security: number;
  firewall: number;
  encryption: number;
  /** Grund-Erkennungswahrscheinlichkeit in % */
  detection: number;
  status: 'offen' | 'geleert' | 'gesperrt';
}

export type UgLedgerKind = 'einzahlung' | 'auszahlung' | 'kauf' | 'verkauf' | 'firmenverkauf' | 'zugriff' | 'strafe' | 'beschlagnahme' | 'ausbau' | 'erstattung' | 'kauf-keller' | 'umbuchung' | 'hehler' | 'nachtauftrag' | 'tarnung';
/** Lückenloses Protokoll aller Geld- und Wallet-Bewegungen des Kellers */
export interface UgLedgerEntry {
  id: string;
  day: number;
  minute: number;
  kind: UgLedgerKind;
  label: string;
  /** Wallet-Änderung in NXC */
  nxc: number;
  /** Änderung des Firmenkapitals in € */
  eur: number;
  /** Wallet-Stand nach der Buchung */
  wallet: number;
}

export interface UgRisk {
  /** Ermittlungsdruck 0–100 */
  heat: number;
  /** Aktivitätszähler der letzten Tage (steigert den Zuwachs) */
  activity: number;
  investigation: { since: number; until: number } | null;
  /** Keller versiegelt bis einschließlich Tag … (0 = offen) */
  closedUntil: number;
  raids: number;
}

export interface UgEvent {
  day: number;
  minute: number;
  kind: 'info' | 'warnung' | 'razzia' | 'ereignis';
  title: string;
  text: string;
}

export interface UndergroundState {
  owned: boolean;
  boughtDay: number;
  upgrades: Record<UgUpgradeId, number>;
  /** Wallet-Guthaben in NXC */
  wallet: number;
  stock: UgItem[];
  /** im Kellerrechner verbaute Spezialhardware */
  rig: UgItem[];
  /** Gegenstand auf der Arbeitsbank (ID aus stock) */
  benchItem: string | null;
  offers: UgOffer[];
  offersDay: number;
  orders: UgOrder[];
  parcels: UgParcel[];
  targets: UgTarget[];
  targetsDay: number;
  risk: UgRisk;
  ledger: UgLedgerEntry[];
  totals: { bought: number; sold: number; hacked: number; deposited: number; withdrawn: number; fines: number; seized: number; upgrades: number };
  events: UgEvent[];
  seq: number;
  /** letzter Tag, für den Risiko und Ereignisse ausgewertet wurden */
  lastDay: number;
}

// ---------- Hardware / PC-Building (Phase 4) ----------
export type ComponentKind =
  | 'case' | 'mainboard' | 'cpu' | 'cooler' | 'paste' | 'ram' | 'gpu' | 'psu' | 'ssd' | 'hdd' | 'fan'
  // nur Lager/Großhandel (nicht im PC verbaubar)
  | 'network' | 'server' | 'accessory';

export interface HardwareComponent {
  id: string;
  kind: ComponentKind;
  name: string;
  manufacturer: string;
  price: number;
  /** Leistungsaufnahme in Watt (bei Netzteil: Nennleistung) */
  watts: number;
  specs: Record<string, string>;
  socket?: string;
  ramType?: 'DDR4' | 'DDR5';
  formFactor?: 'ATX' | 'mATX' | 'ITX';
  /** Im Großhandel bestellbar */
  shop?: boolean;
  /** Lieferzeit aus dem Großhandelskatalog in Spieltagen (Standard je Kategorie, siehe systems/wholesale) */
  leadDays?: number;

  // ---- Kompatibilitätsdaten für das PC-Building ----
  /** Gehäuse: unterstützte Mainboard-Formfaktoren */
  supportsForm?: ('ATX' | 'mATX' | 'ITX')[];
  /** Gehäuse: maximale Grafikkartenlänge in mm */
  maxGpuLength?: number;
  /** Gehäuse: maximale Kühlerhöhe in mm */
  maxCoolerHeight?: number;
  /** Gehäuse: Plätze für Gehäuselüfter */
  fanSlots?: number;
  /** Gehäuse: Einschübe für 3,5"-Festplatten */
  driveBays?: number;
  /** Mainboard: Anzahl RAM-Steckplätze, M.2-Slots, SATA-Ports */
  ramSlots?: number;
  m2Slots?: number;
  sataPorts?: number;
  /** CPU: integrierte Grafik vorhanden */
  igpu?: boolean;
  /** CPU: thermische Verlustleistung (TDP) in W; watts = Leistungsaufnahme unter Last */
  tdp?: number;
  /** Kühler: unterstützte Sockel, abführbare Wärme in W, Bauhöhe in mm */
  coolerSockets?: string[];
  coolerCapacity?: number;
  height?: number;
  /** Grafikkarte: Länge in mm */
  length?: number;
  /** RAM: Nenn-Takt (MT/s) bei aktivem XMP/EXPO und Standardtakt ohne Profil */
  speed?: number;
  baseSpeed?: number;
  /** RAM: Kapazität in GB; Laufwerke: Kapazität in GB */
  capacityGb?: number;
}

export interface InventoryItem {
  componentId: string;
  quantity: number;
}

// ---------- Netzwerk (Phase 6) ----------
export interface NetworkInterfaceConfig {
  ip: string;
  mask: string;
  gateway?: string;
  dns?: string[];
  dhcp: boolean;
  mac: string;
}

export interface NetworkHost {
  hostname: string;
  fqdn: string;
  ip: string;
  role: string;
  /** antwortet auf ICMP Echo */
  respondsToPing: boolean;
  /** simulierte Antwortzeit in ms */
  latency: number;
}
