import { createStore } from 'zustand/vanilla';
import type { Appointment, CustomerDevice, Vehicle, Visit, Candidate, Contract, Employee, Loan, RoomId, Ticket, Transaction, WholesaleState } from '@/types/domain';
import type { Mail } from '@/data/mails';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import { uid } from '@/core/format';
import type { CustomerStatus } from '@/data/customers';
import { UPGRADES } from '@/data/economy';
import { HARDWARE } from '@/data/hardware';
import type { PcBuild } from '@/systems/pcbuild/rules';
import { emptyTopology, type Topology } from '@/systems/network/model';
import type { ServerEnv } from '@/systems/server/model';
import type { ExpansionId, FurnitureType } from '@/data/expansion';
import type { UndergroundState } from '@/types/domain';
import { createUndergroundState } from '@/data/underground';
import { DEFAULT_AVATAR, lockedReason, normalizeLook, type CharacterLook } from '@/data/characters';
import type { NightState } from '@/types/night';
import { createNightState, createWantedState } from '@/data/night';
import type { GearShopState, PlayerInvState } from '@/types/inventory';
import { createGearShopState } from '@/data/gear';
import type { HomesState } from '@/types/homes';
import { createPlayerInvState } from '@/data/inventoryItems';

/** Gebäudeausbau: angemietete Räume, gekaufte Einrichtung (Kiste oder aufgestellt), zweiter Montageplatz */
export interface ExpansionState {
  rooms: ExpansionId[];
  /** slot = Stellplatz („storage:2“) oder null (Kiste im Anbauflur, Lieferplatz spot) */
  furniture: { id: string; type: FurnitureType; slot: string | null; spot: number; day: number }[];
  seq: number;
  /** Montageplatz, an dem pcBuild gerade liegt; der Bau des anderen Platzes ist geparkt */
  activeBench: 'main' | 'ext';
  parked: PcBuild | null;
}

export type GameMode = 'boot' | 'menu' | 'playing' | 'paused' | 'computer' | 'panel' | 'manage' | 'pcbuild' | 'netlab' | 'server' | 'underground' | 'inventory';

export const START_CAPITAL = 5000;
export const DAY_START_MINUTE = 8 * 60;

/** Alle Daten, die im Spielstand gespeichert werden. */
export interface PersistedState {
  company: {
    name: string;
    money: number;
    reputation: number; // 0..100
    level: number;
    xp: number;
    employees: Employee[];
    ownedRooms: RoomId[];
    transactions: Transaction[];
  };
  time: { day: number; minute: number };
  playTimeSec: number;
  notes: string;
  readMails: string[];
  printer: { toner: number; pagesPrinted: number };
  stats: { coffees: number; interactions: number; revenue?: number; pcsBuilt?: number; incidents?: number };
  completedMissions: string[];
  /** Fortschritt für Missionen: besuchte Räume, untersuchte Objekte, Ereignis-Flags */
  progress: { visitedRooms: string[]; inspected: string[]; flags: string[] };
  /** Position beweglicher Gegenstände (fehlt ein Eintrag, liegt der Gegenstand an seinem Ursprungsort) */
  items: Record<string, ItemLocation>;
  /** Lagerbestand im Ersatzteillager: Komponenten-ID → Anzahl */
  inventory: Record<string, number>;
  /** Aus dem Lager entnommene Bauteile, die als Gegenstand in der Welt existieren */
  spawnedItems: { id: string; componentId: string }[];
  /** Kundenbeziehungen (Kunden-ID → Status) */
  customers: Record<string, { status: CustomerStatus; since: number; satisfaction: number }>;
  /** Kundenaufträge/Tickets */
  tickets: Ticket[];
  /** Ticketnummern-Zähler und Zeitpunkt der nächsten zufälligen Anfrage (absolute Spielminute) */
  ticketMeta: { seq: number; nextAt: number };
  /** Aktueller PC-Bau am Montageplatz */
  pcBuild: PcBuild | null;
  /** Fertig gebaute PCs (stehen zum Verkauf/zur Auslieferung bereit) */
  builtPcs: BuiltPc[];
  /** Netzwerk-Labor: freies Labor, Übungsstände, erledigte Übungen, laufendes Kundenprojekt */
  lab: LabState;
  /** Serververwaltung: eigene Umgebung, Übungsstände, erledigte Übungen, laufendes Kundenprojekt */
  srv: SrvState;
  /** Gekaufte Firmenausbauten */
  upgrades: string[];
  economy: {
    /** Tag, bis zu dem (exklusiv) laufende Kosten abgerechnet sind */
    lastBilledDay: number;
    /** Kapital am Ende jedes Tages */
    capitalHistory: { day: number; money: number }[];
    /** Stundensatz netto in € (Preisgestaltung) */
    hourlyRate: number;
    loans: Loan[];
    contracts: Contract[];
    /** Abgeschlossene Monate (Monatsabschluss / GuV) */
    reports: MonthReport[];
  };
  /** Personal: Bewerbermarkt */
  staff: { candidates: Candidate[]; nextApplicationDay: number; lastProcessedDay: number };
  /** Großhandel: Sofort-Sortiment, Bestellungen und Lieferungen */
  wholesale: WholesaleState;
  /** Dynamische Mails im NexOS-Posteingang (zusätzlich zu den festen Mails aus data/mails) */
  inbox: Mail[];
  /** Terminkalender des Empfangs (je Tag einmal erzeugt, vergangene Tage werden entfernt) */
  appointments: { list: Appointment[]; generatedUntil: number };
  /** Spontane Besucher am Empfang (je Tag einmal erzeugt; Status wird gespeichert) */
  visitors: { list: Visit[]; generatedUntil: number };
  /** Kundengeräte aus der Geräteannahme (physisch in der Welt, je Gerät ein Reparaturticket) */
  devices: { list: CustomerDevice[]; seq: number };
  expansion: ExpansionState;
  /** Geheimer Keller und fiktive Untergrundwirtschaft (ab Stufe 10, siehe systems/underground) */
  underground: UndergroundState;
  /** Firmenfahrzeuge (Außendienst) */
  fleet: { vehicles: Vehicle[]; seq: number };
  /** Wo ist der Spieler? 'office' oder Kunden-ID; mit welchem Fahrzeug unterwegs */
  field: { at: string; vehicleId: string | null };
  /** Aussehen des Spielers (Charakteranpassung, data/characters.ts) */
  avatar: CharacterLook;
  /** Nachtsystem: Gebäudezustände, Einbrüche, Beute, Nachtaufträge, Fahndung (systems/night) */
  night: NightState;
  /** Spielerinventar mit Schnellzugriff 1–5 (Erweiterung W1, systems/inventory) – nicht das Ersatzteillager */
  playerInv: PlayerInvState;
  /** Ausrüstungsbestellungen aus dem Schattenmarkt mit Lieferung an die Paketstation (Erweiterung W2) */
  gearShop: GearShopState;
  /** Einbrüche in Wohnungen der Siedlung (Erweiterung W6, systems/residential/burglary) */
  homes: HomesState;
}

export interface MonthReport {
  month: number;
  revenue: number;
  /** Ausgaben je Kategorie (positiv) */
  costs: Record<string, number>;
  profit: number;
  tax: number;
}

export interface BuiltPc {
  id: string;
  name: string;
  parts: string[];
  summary: string[];
  value: number;
  grade: string;
  day: number;
}

export interface LabState {
  sandbox: Topology;
  exercises: Record<string, Topology>;
  done: string[];
  project: { ticketId: string; taskId: string; topology: Topology } | null;
}

export interface SrvState {
  /** Eigene Firmenserver (wird beim ersten Öffnen angelegt) */
  own: ServerEnv | null;
  exercises: Record<string, ServerEnv>;
  done: string[];
  project: { ticketId: string; taskId: string; env: ServerEnv } | null;
}

export type UpgradeResult = 'ok' | 'owned' | 'level' | 'money' | 'unknown';

export type ItemLocation =
  | { loc: 'world'; x: number; y: number; z: number; ry: number }
  | { loc: 'hand' }
  | { loc: 'gone' };

export interface GameState extends PersistedState {
  mode: GameMode;
  settings: Settings;
  currentRoom: string;

  setMode(mode: GameMode): void;
  setRoom(name: string): void;
  addTransaction(amount: number, label: string, category: Transaction['category'], bookDay?: number): void;
  updateEmployees(fn: (list: Employee[]) => Employee[] | void): void;
  updateStaff(fn: (staff: PersistedState['staff']) => void): void;
  updateEconomy(fn: (eco: PersistedState['economy']) => void): void;
  updateWholesale(fn: (w: WholesaleState) => void): void;
  addMail(mail: Mail): void;
  updateAppointments(fn: (a: PersistedState['appointments']) => void): void;
  updateVisitors(fn: (v: PersistedState['visitors']) => void): void;
  updateDevices(fn: (d: PersistedState['devices']) => void): void;
  updateExpansion(fn: (e: ExpansionState) => void): void;
  updateFleet(fn: (f: PersistedState['fleet']) => void): void;
  setField(field: PersistedState['field']): void;
  /** Spieler-Aussehen übernehmen; liefert eine Fehlermeldung, wenn eine Option noch gesperrt ist */
  setAvatar(look: CharacterLook): string | null;
  updateUnderground(fn: (u: UndergroundState) => void): void;
  updateNight(fn: (n: NightState) => void): void;
  updatePlayerInv(fn: (inv: PlayerInvState) => void): void;
  updateGearShop(fn: (g: GearShopState) => void): void;
  updateHomes(fn: (h: HomesState) => void): void;
  /** Kundenzufriedenheit ändern (0–100) */
  changeSatisfaction(id: string, delta: number): void;
  advanceMinutes(minutes: number): void;
  addPlayTime(seconds: number): void;
  updateSettings(patch: Partial<Settings>): void;
  setNotes(text: string): void;
  markMailRead(id: string): void;
  printPage(): 'ok' | 'empty';
  refillToner(): void;
  drinkCoffee(): void;
  /** Lebenszeit-Zähler erhöhen (Statistik) */
  bumpStat(key: 'pcsBuilt' | 'incidents', n?: number): void;
  countInteraction(): void;
  /** true, wenn die Mission neu abgeschlossen wurde */
  completeMission(id: string): boolean;
  addXp(amount: number): void;
  addReputation(amount: number): void;
  trackVisit(roomId: string): void;
  trackInspect(id: string): void;
  setFlag(flag: string): void;
  hasFlag(flag: string): boolean;
  setItemLocation(id: string, location: ItemLocation): void;
  addInventory(componentId: string, quantity: number): void;
  addSpawnedItem(id: string, componentId: string): void;
  removeSpawnedItem(id: string): void;
  setCustomerStatus(id: string, status: CustomerStatus): void;
  hasUpgrade(id: string): boolean;
  buyUpgrade(id: string): UpgradeResult;
  recordCapital(day: number): void;
  setPcBuild(build: PcBuild | null): void;
  updateLab(fn: (lab: LabState) => void): void;
  updateSrv(fn: (srv: SrvState) => void): void;
  addTicket(ticket: Ticket): void;
  updateTicket(id: string, fn: (t: Ticket) => void): void;
  setTicketMeta(patch: Partial<{ seq: number; nextAt: number }>): void;
  addBuiltPc(pc: BuiltPc): void;
  removeBuiltPc(id: string): void;
  /** Bauteil im Großhandel kaufen (Lieferung sofort ins Lager) */
  buyHardware(componentId: string, quantity?: number): 'ok' | 'money' | 'unknown';
  setLastBilledDay(day: number): void;
  snapshot(): PersistedState;
  hydrate(data: PersistedState): void;
  newGame(): void;
}

/** XP, die für das nächste Unternehmenslevel nötig sind. */
export const xpForLevel = (level: number): number => 100 * level * level;

export function createHomesState(): HomesState {
  return { run: null, emptied: {}, taken: {}, hits: {}, attempts: {}, notes: [], stats: { breakIns: 0, detected: 0, arrests: 0, lootValue: 0 }, keys: {} };
}

export function createInitialState(): PersistedState {
  return {
    company: {
      name: 'Nexus IT Systems',
      money: START_CAPITAL,
      reputation: 10,
      level: 1,
      xp: 0,
      employees: [],
      ownedRooms: ['reception', 'office', 'workshop', 'netlab', 'serverroom'],
      transactions: [
        {
          id: uid('tx'),
          day: 1,
          minute: DAY_START_MINUTE,
          amount: START_CAPITAL,
          label: 'Startkapital (Gründungsdarlehen)',
          category: 'start',
        },
      ],
    },
    time: { day: 1, minute: DAY_START_MINUTE },
    playTimeSec: 0,
    notes: '',
    readMails: [],
    printer: { toner: 100, pagesPrinted: 0 },
    stats: { coffees: 0, interactions: 0, revenue: 0, pcsBuilt: 0, incidents: 0 },
    completedMissions: [],
    progress: { visitedRooms: [], inspected: [], flags: [] },
    items: {},
    inventory: { 'ram-ddr5-16': 2, 'cable-cat6a': 24 },
    spawnedItems: [],
    customers: {
      'baeckerei-schmitz': { status: 'interessent', since: 1, satisfaction: 50 },
      'kanzlei-becker': { status: 'lead', since: 1, satisfaction: 50 },
      'praxis-yilmaz': { status: 'lead', since: 1, satisfaction: 50 },
    },
    tickets: [],
    ticketMeta: { seq: 1000, nextAt: 15 * 60 },
    pcBuild: null,
    builtPcs: [],
    lab: { sandbox: emptyTopology(), exercises: {}, done: [], project: null },
    srv: { own: null, exercises: {}, done: [], project: null },
    upgrades: [],
    economy: { lastBilledDay: 1, capitalHistory: [{ day: 0, money: START_CAPITAL }], hourlyRate: 65, loans: [], contracts: [], reports: [] },
    staff: { candidates: [], nextApplicationDay: 2, lastProcessedDay: 1 },
    wholesale: { offers: [], offersDay: 0, nextRefreshDay: 1, orders: [], seq: 5000 },
    inbox: [],
    appointments: { list: [], generatedUntil: 0 },
    visitors: { list: [], generatedUntil: 0 },
    devices: { list: [], seq: 0 },
    expansion: { rooms: [], furniture: [], seq: 0, activeBench: 'main', parked: null },
    underground: createUndergroundState(),
    fleet: { vehicles: [], seq: 0 },
    field: { at: 'office', vehicleId: null },
    avatar: { ...DEFAULT_AVATAR },
    night: createNightState(),
    playerInv: createPlayerInvState(),
    gearShop: createGearShopState(),
    homes: createHomesState(),
  };
}

const addUnique = (list: string[], value: string): string[] => (list.includes(value) ? list : [...list, value]);

export const gameStore = createStore<GameState>()((set, get) => ({
  ...createInitialState(),
  mode: 'boot',
  settings: { ...DEFAULT_SETTINGS },
  currentRoom: '',

  setMode: (mode) => set({ mode }),
  setRoom: (currentRoom) => set({ currentRoom }),

  addTransaction: (amount, label, category, bookDay) =>
    set((s) => ({
      stats: category === 'income' && amount > 0 ? { ...s.stats, revenue: Math.round(((s.stats.revenue ?? 0) + amount) * 100) / 100 } : s.stats,
      company: {
        ...s.company,
        money: Math.round((s.company.money + amount) * 100) / 100,
        transactions: [
          { id: uid('tx'), day: bookDay ?? s.time.day, minute: bookDay !== undefined && bookDay !== s.time.day ? 1439 : s.time.minute, amount, label, category },
          ...s.company.transactions,
        ].slice(0, 400),
      },
    })),

  advanceMinutes: (minutes) =>
    set((s) => {
      let minute = s.time.minute + minutes;
      let day = s.time.day;
      while (minute >= 1440) {
        minute -= 1440;
        day += 1;
      }
      return { time: { day, minute } };
    }),

  addPlayTime: (seconds) => set((s) => ({ playTimeSec: s.playTimeSec + seconds })),

  updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

  setNotes: (notes) => set({ notes }),

  markMailRead: (id) =>
    set((s) => (s.readMails.includes(id) ? s : { readMails: [...s.readMails, id] })),

  printPage: () => {
    const { printer } = get();
    if (printer.toner <= 0) return 'empty';
    set({ printer: { toner: Math.max(0, printer.toner - 4), pagesPrinted: printer.pagesPrinted + 1 } });
    return 'ok';
  },

  refillToner: () => set((s) => ({ printer: { ...s.printer, toner: 100 } })),

  drinkCoffee: () => set((s) => ({ stats: { ...s.stats, coffees: s.stats.coffees + 1 } })),
  bumpStat: (key, n = 1) => set((s) => ({ stats: { ...s.stats, [key]: (s.stats[key] ?? 0) + n } })),

  countInteraction: () =>
    set((s) => ({ stats: { ...s.stats, interactions: s.stats.interactions + 1 } })),

  completeMission: (id) => {
    if (get().completedMissions.includes(id)) return false;
    set((s) => ({ completedMissions: [...s.completedMissions, id] }));
    return true;
  },

  addXp: (amount) =>
    set((s) => {
      let { xp, level } = s.company;
      xp += amount;
      while (xp >= xpForLevel(level)) {
        xp -= xpForLevel(level);
        level += 1;
      }
      return { company: { ...s.company, xp, level } };
    }),

  addReputation: (amount) =>
    set((s) => ({
      company: { ...s.company, reputation: Math.max(0, Math.min(100, s.company.reputation + amount)) },
    })),

  trackVisit: (roomId) => {
    if (get().progress.visitedRooms.includes(roomId)) return;
    set((s) => ({ progress: { ...s.progress, visitedRooms: addUnique(s.progress.visitedRooms, roomId) } }));
  },

  trackInspect: (id) => {
    if (get().progress.inspected.includes(id)) return;
    set((s) => ({ progress: { ...s.progress, inspected: addUnique(s.progress.inspected, id) } }));
  },

  setFlag: (flag) => {
    if (get().progress.flags.includes(flag)) return;
    set((s) => ({ progress: { ...s.progress, flags: addUnique(s.progress.flags, flag) } }));
  },

  hasFlag: (flag) => get().progress.flags.includes(flag),

  setItemLocation: (id, location) => set((s) => ({ items: { ...s.items, [id]: location } })),

  addInventory: (componentId, quantity) =>
    set((s) => ({
      inventory: { ...s.inventory, [componentId]: Math.max(0, (s.inventory[componentId] ?? 0) + quantity) },
    })),

  addSpawnedItem: (id, componentId) => set((s) => ({ spawnedItems: [...s.spawnedItems, { id, componentId }] })),

  removeSpawnedItem: (id) =>
    set((s) => {
      const items = { ...s.items };
      delete items[id];
      return { spawnedItems: s.spawnedItems.filter((i) => i.id !== id), items };
    }),

  setCustomerStatus: (id, status) =>
    set((s) => ({
      customers: { ...s.customers, [id]: { ...(s.customers[id] ?? { since: s.time.day, satisfaction: 50 }), status } },
    })),

  hasUpgrade: (id) => get().upgrades.includes(id),

  buyUpgrade: (id) => {
    const def = UPGRADES.find((u) => u.id === id);
    const s = get();
    if (!def) return 'unknown';
    if (s.upgrades.includes(id)) return 'owned';
    if (s.company.level < def.level) return 'level';
    if (s.company.money < def.price) return 'money';
    s.addTransaction(-def.price, `Ausbau: ${def.name}`, 'misc');
    set((st) => ({ upgrades: [...st.upgrades, id] }));
    if (id === 'website') get().addReputation(5);
    return 'ok';
  },

  recordCapital: (day) =>
    set((s) => ({
      economy: {
        ...s.economy,
        capitalHistory: [...s.economy.capitalHistory.filter((c) => c.day !== day), { day, money: s.company.money }].slice(-120),
      },
    })),

  updateLab: (fn) =>
    set((s) => {
      const lab = structuredClone(s.lab);
      fn(lab);
      return { lab };
    }),

  updateEmployees: (fn) =>
    set((s) => {
      const list = structuredClone(s.company.employees);
      const res = fn(list);
      return { company: { ...s.company, employees: res ?? list } };
    }),

  updateStaff: (fn) =>
    set((s) => {
      const staff = structuredClone(s.staff);
      fn(staff);
      return { staff };
    }),

  updateAppointments: (fn) =>
    set((s) => {
      const appointments = structuredClone(s.appointments);
      fn(appointments);
      return { appointments };
    }),

  updateVisitors: (fn) =>
    set((s) => {
      const visitors = structuredClone(s.visitors);
      fn(visitors);
      return { visitors };
    }),

  updateDevices: (fn) =>
    set((s) => {
      const devices = structuredClone(s.devices);
      fn(devices);
      return { devices };
    }),

  updateExpansion: (fn) =>
    set((s) => {
      const expansion = structuredClone(s.expansion);
      fn(expansion);
      return { expansion };
    }),

  updateFleet: (fn) =>
    set((s) => {
      const fleet = structuredClone(s.fleet);
      fn(fleet);
      return { fleet };
    }),

  setField: (field) => set(() => ({ field: { ...field } })),

  setAvatar: (look) => {
    const avatar = normalizeLook(look);
    const locked = lockedReason(avatar, get().company.level);
    if (locked) return locked;
    set({ avatar });
    return null;
  },

  updateUnderground: (fn) =>
    set((s) => {
      const underground = structuredClone(s.underground);
      fn(underground);
      return { underground };
    }),

  updateNight: (fn) =>
    set((s) => {
      const night = structuredClone(s.night);
      fn(night);
      return { night };
    }),

  updatePlayerInv: (fn) =>
    set((s) => {
      const playerInv = structuredClone(s.playerInv);
      fn(playerInv);
      return { playerInv };
    }),

  updateHomes: (fn) =>
    set((s) => {
      const homes = structuredClone(s.homes);
      fn(homes);
      return { homes };
    }),

  updateGearShop: (fn) =>
    set((s) => {
      const gearShop = structuredClone(s.gearShop);
      fn(gearShop);
      return { gearShop };
    }),

  changeSatisfaction: (id, delta) =>
    set((s) => {
      const cur = s.customers[id] ?? { status: 'lead' as const, since: s.time.day, satisfaction: 50 };
      return { customers: { ...s.customers, [id]: { ...cur, satisfaction: Math.max(0, Math.min(100, cur.satisfaction + delta)) } } };
    }),

  updateWholesale: (fn) =>
    set((s) => {
      const wholesale = structuredClone(s.wholesale);
      fn(wholesale);
      return { wholesale };
    }),

  addMail: (mail) => set((s) => (s.inbox.some((m) => m.id === mail.id) ? s : { inbox: [...s.inbox, mail].slice(-60) })),

  updateEconomy: (fn) =>
    set((s) => {
      const economy = structuredClone(s.economy);
      fn(economy);
      return { economy };
    }),

  updateSrv: (fn) =>
    set((s) => {
      const srv = structuredClone(s.srv);
      fn(srv);
      return { srv };
    }),

  setPcBuild: (pcBuild) => set({ pcBuild: pcBuild ? structuredClone(pcBuild) : null }),

  addTicket: (ticket) => set((s) => ({ tickets: [...s.tickets, ticket] })),

  updateTicket: (id, fn) =>
    set((s) => ({
      tickets: s.tickets.map((t) => {
        if (t.id !== id) return t;
        const copy = structuredClone(t);
        fn(copy);
        return copy;
      }),
    })),

  setTicketMeta: (patch) => set((s) => ({ ticketMeta: { ...s.ticketMeta, ...patch } })),

  removeBuiltPc: (id) => set((s) => ({ builtPcs: s.builtPcs.filter((p) => p.id !== id) })),

  addBuiltPc: (pc) => set((s) => ({ builtPcs: [...s.builtPcs, pc] })),

  buyHardware: (componentId, quantity = 1) => {
    const hw = HARDWARE[componentId];
    if (!hw) return 'unknown';
    const total = hw.price * quantity;
    if (get().company.money < total) return 'money';
    get().addTransaction(-total, `Einkauf: ${quantity} × ${hw.name}`, 'hardware');
    get().addInventory(componentId, quantity);
    return 'ok';
  },

  setLastBilledDay: (day) => set((s) => ({ economy: { ...s.economy, lastBilledDay: day } })),

  snapshot: () => {
    const s = get();
    return structuredClone({
      company: s.company,
      time: s.time,
      playTimeSec: s.playTimeSec,
      notes: s.notes,
      readMails: s.readMails,
      printer: s.printer,
      stats: s.stats,
      completedMissions: s.completedMissions,
      progress: s.progress,
      items: s.items,
      inventory: s.inventory,
      spawnedItems: s.spawnedItems,
      customers: s.customers,
      tickets: s.tickets,
      ticketMeta: s.ticketMeta,
      pcBuild: s.pcBuild,
      builtPcs: s.builtPcs,
      lab: s.lab,
      srv: s.srv,
      upgrades: s.upgrades,
      economy: s.economy,
      staff: s.staff,
      wholesale: s.wholesale,
      inbox: s.inbox,
      appointments: s.appointments,
      visitors: s.visitors,
      devices: s.devices,
      expansion: s.expansion,
      fleet: s.fleet,
      field: s.field,
      underground: s.underground,
      avatar: s.avatar,
      night: s.night,
      playerInv: s.playerInv,
      gearShop: s.gearShop,
      homes: s.homes,
    });
  },

  hydrate: (data) => {
    const base = createInitialState();
    set({
      ...base,
      ...data,
      company: { ...base.company, ...data.company },
      time: { ...base.time, ...data.time },
      printer: { ...base.printer, ...data.printer },
      stats: { ...base.stats, ...data.stats },
      progress: { ...base.progress, ...data.progress },
      items: data.items ?? {},
      inventory: data.inventory ?? base.inventory,
      spawnedItems: data.spawnedItems ?? [],
      customers: { ...base.customers, ...data.customers },
      tickets: data.tickets ?? [],
      ticketMeta: data.ticketMeta ?? { seq: 1000, nextAt: ((data.time?.day ?? 1) - 1) * 1440 + (data.time?.minute ?? 480) + 60 },
      pcBuild: data.pcBuild ?? null,
      lab: data.lab ?? base.lab,
      srv: data.srv ?? base.srv,
      builtPcs: data.builtPcs ?? [],
      upgrades: data.upgrades ?? [],
      // Ältere Spielstände: Abrechnung ab dem aktuellen Tag beginnen (keine rückwirkenden Kosten)
      economy: { ...base.economy, ...(data.economy ?? { lastBilledDay: data.time?.day ?? 1, capitalHistory: [{ day: 0, money: data.company?.money ?? START_CAPITAL }] }) },
      staff: data.staff ?? { ...base.staff, nextApplicationDay: (data.time?.day ?? 1) + 1, lastProcessedDay: data.time?.day ?? 1 },
      // ältere Spielstände: Sortiment wird beim ersten Durchlauf erzeugt
      wholesale: { ...base.wholesale, ...(data.wholesale ?? { nextRefreshDay: data.time?.day ?? 1 }) },
      inbox: data.inbox ?? [],
      // ältere Spielstände: Termine ab dem aktuellen Tag erzeugen (vergangene Tage nicht nachholen)
      appointments: data.appointments ?? { list: [], generatedUntil: (data.time?.day ?? 1) - 1 },
      // ältere Spielstände: Besucher ab dem aktuellen Tag (bereits vergangene Ankünfte entfallen)
      visitors: data.visitors ?? { list: [], generatedUntil: (data.time?.day ?? 1) - 1 },
      devices: data.devices ?? { list: [], seq: 0 },
      expansion: { ...base.expansion, ...(data.expansion ?? {}) },
      fleet: data.fleet ?? base.fleet,
      field: data.field ?? base.field,
      // ältere Spielstände: Keller nicht gekauft; fehlende Felder mit Standardwerten ergänzen
      underground: data.underground
        ? {
            ...base.underground,
            ...data.underground,
            upgrades: { ...base.underground.upgrades, ...data.underground.upgrades },
            risk: { ...base.underground.risk, ...data.underground.risk },
            totals: { ...base.underground.totals, ...data.underground.totals },
          }
        : { ...base.underground, lastDay: data.time?.day ?? 1 },
      // ältere Spielstände: Standard-Avatar (Hoodie, Jeans, Sneaker); ungültige Werte werden ersetzt
      avatar: normalizeLook(data.avatar),
      // ältere Spielstände: Nachtsystem leer beginnen (Gebäude werden beim ersten Durchlauf angelegt)
      night: data.night
        ? { ...base.night, ...data.night, wanted: { ...createWantedState(), ...data.night.wanted }, business: { ...base.night.business, ...data.night.business } }
        : base.night,
      // ältere Spielstände: Startausrüstung (Firmenhandy, Schlüssel, Energydrinks); fehlende Felder ergänzen
      playerInv: data.playerInv
        ? { ...base.playerInv, ...data.playerInv, hotbar: [0, 1, 2, 3, 4].map((i) => data.playerInv!.hotbar?.[i] ?? null) }
        : base.playerInv,
      gearShop: data.gearShop ? { ...base.gearShop, ...data.gearShop } : base.gearShop,
      homes: data.homes ? { ...base.homes, ...data.homes, stats: { ...base.homes.stats, ...data.homes.stats } } : base.homes,
    });
  },

  newGame: () => set({ ...createInitialState() }),
}));
