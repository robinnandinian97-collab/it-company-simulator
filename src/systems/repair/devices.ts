import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock, weekday } from '@/core/format';
import { HARDWARE } from '@/data/hardware';
import { CUSTOMERS } from '@/data/customers';
import type { CustomerDevice, DeviceFault, DeviceIntake, DeviceSpec, DeviceType, RepairStage, Ticket, TicketPriority } from '@/types/domain';
import { absNow, closeTicket, createTicket } from '@/systems/tickets/tickets';
import { officeDevice } from '@/systems/tickets/scenarios';
import { priceFactor } from '@/systems/economy/finance';
import { newBuild, ramTotal, requiredDrivers, type PcBuild, type SlotId } from '@/systems/pcbuild/rules';
import { roomAt } from '@/world/layout';
import { bookAppointment } from '@/systems/reception/appointments';
import { useBench, type BenchId } from '@/systems/company/expansion';

/**
 * Geräteannahme und Werkstattabwicklung für Kundengeräte (Desktop-PC, Notebook, Drucker).
 *
 * - Ein Kunde bringt sein Gerät persönlich vorbei (Besuch mit Anliegen „Reparatur“). Am Empfang wird das
 *   Annahmeprotokoll ausgefüllt; daraus entstehen ein Gerät (`devices`) und ein Reparaturticket (Ticketsystem,
 *   Vorlage „device-repair“). Gerät und Ticket verweisen aufeinander (`device.ticketId`, `ticket.deviceId`).
 * - Das Gerät ist ein Gegenstand des Item-Systems (ID = Geräte-ID): tragen, abstellen, Position im Spielstand.
 * - Desktop-PCs werden am Montageplatz mit der PC-Montage repariert (POST, BIOS, Installation, Treiber,
 *   Belastungstest). Notebooks und Drucker prüft man dort mit Diagnoseschritten, deren Ergebnisse den Fehler
 *   eingrenzen, aber nicht immer sofort verraten.
 * - Reparatur fertig → Gerät zum Empfang → Kunde wird benachrichtigt und bekommt einen Abholtermin →
 *   Übergabe, Ursachendokumentation und Bezahlung über den normalen Ticketabschluss (Buchung im Wirtschaftssystem).
 */

export const TYPE_LABEL: Record<DeviceType, string> = { desktop: 'Desktop-PC', laptop: 'Notebook', printer: 'Drucker' };

export const STAGE_LABEL: Record<RepairStage, string> = {
  angenommen: 'Neu angenommen',
  diagnose: 'Wartet auf Diagnose',
  bearbeitung: 'In Bearbeitung',
  ersatzteile: 'Wartet auf Ersatzteile',
  repariert: 'Reparatur abgeschlossen',
  abholbereit: 'Bereit zur Abholung',
  abgeschlossen: 'Abgeschlossen',
};
export const STAGE_ORDER: RepairStage[] = ['angenommen', 'diagnose', 'bearbeitung', 'ersatzteile', 'repariert', 'abholbereit', 'abgeschlossen'];

const MODELS: Record<DeviceType, [string, string][]> = {
  desktop: [
    ['Dell', 'OptiPlex 7090 Tower'],
    ['HP', 'ProDesk 400 G7'],
    ['Lenovo', 'ThinkCentre M70t'],
    ['Fujitsu', 'Esprimo P7010'],
  ],
  laptop: [
    ['Lenovo', 'ThinkPad E14 Gen 4'],
    ['HP', 'ProBook 450 G9'],
    ['Dell', 'Latitude 5530'],
    ['Acer', 'TravelMate P2'],
  ],
  printer: [
    ['Brother', 'MFC-L2750DW'],
    ['HP', 'LaserJet Pro M404dn'],
    ['Kyocera', 'ECOSYS M2540dn'],
    ['Canon', 'i-SENSYS MF445dw'],
  ],
};

export const DAMAGES: Record<DeviceType, { id: string; label: string }[]> = {
  desktop: [
    { id: 'kratzer', label: 'Kratzer an der linken Seitenwand' },
    { id: 'delle', label: 'Delle in der Gehäusefront' },
    { id: 'usb', label: 'Abdeckung der Front-USB-Buchsen fehlt' },
  ],
  laptop: [
    { id: 'kratzer', label: 'Kratzer auf dem Displaydeckel' },
    { id: 'scharnier', label: 'Linkes Scharnier locker' },
    { id: 'taste', label: 'Taste „F“ fehlt' },
    { id: 'display', label: 'Haarriss im Display unten rechts' },
  ],
  printer: [
    { id: 'klappe', label: 'Abdeckung des Papierfachs gebrochen' },
    { id: 'kratzer', label: 'Kratzer an der Oberseite' },
    { id: 'fach', label: 'Papierfach 2 klemmt beim Einschieben' },
  ],
};

export const ACCESSORIES: Record<DeviceType, { id: string; label: string }[]> = {
  desktop: [
    { id: 'kabel', label: 'Netzkabel' },
    { id: 'tastatur', label: 'Tastatur' },
    { id: 'maus', label: 'Maus' },
  ],
  laptop: [
    { id: 'netzteil', label: 'Netzteil' },
    { id: 'tasche', label: 'Notebooktasche' },
    { id: 'maus', label: 'Funkmaus' },
  ],
  printer: [
    { id: 'kabel', label: 'Netzkabel' },
    { id: 'usb', label: 'USB-Kabel' },
    { id: 'toner', label: 'Tonerkartusche (eingesetzt)' },
  ],
};

interface FaultDef {
  /** Ursache (für Diagnose und Dokumentation) */
  label: string;
  types: DeviceType[];
  /** Was der Kunde erzählt – absichtlich mehrdeutig (gleiche Symptome, verschiedene Ursachen) */
  symptom: Partial<Record<DeviceType, string>>;
  /** Ersatzteil für Notebook/Drucker (Desktop: Teiletausch in der PC-Montage) */
  part?: Partial<Record<DeviceType, string>>;
  /** Arbeitslohn (vor Preisniveau) und Dauer der Reparatur am Diagnoseplatz */
  labor: number;
  minutes: number;
}

export const FAULTS: Record<DeviceFault, FaultDef> = {
  psu: { label: 'Netzteil defekt', types: ['desktop'], symptom: { desktop: 'Der PC geht gar nicht mehr an. Kein Lüfter, keine Lampe – nichts.' }, part: { desktop: 'psu-450' }, labor: 70, minutes: 30 },
  ram: {
    label: 'Arbeitsspeicher defekt',
    types: ['desktop', 'laptop'],
    symptom: { desktop: 'Beim Einschalten piept er ein paar Mal und der Bildschirm bleibt schwarz.', laptop: 'Er stürzt ständig ab – mal blauer Bildschirm, mal friert er einfach ein.' },
    part: { laptop: 'lap-ram8', desktop: 'ram-ddr4-8' },
    labor: 70,
    minutes: 20,
  },
  ssd: {
    label: 'SSD (Systemlaufwerk) defekt',
    types: ['desktop', 'laptop'],
    symptom: { desktop: 'Windows startet nicht mehr. Es kommt nur „Automatische Reparatur“ und dann passiert nichts.', laptop: 'Seit gestern startet Windows nicht mehr, er hängt in einer Reparaturschleife.' },
    part: { laptop: 'ssd-500', desktop: 'ssd-500' },
    labor: 120,
    minutes: 75,
  },
  windows: {
    label: 'Betriebssystem beschädigt (Bootkonfiguration)',
    types: ['desktop', 'laptop'],
    symptom: { desktop: 'Windows startet nicht mehr – er bleibt in der „Automatischen Reparatur“ hängen.', laptop: 'Windows startet nicht mehr, er hängt in einer Reparaturschleife.' },
    labor: 110,
    minutes: 90,
  },
  overheat: {
    label: 'Überhitzung (Lüfter/Kühler verschmutzt oder defekt)',
    types: ['desktop', 'laptop'],
    symptom: { desktop: 'Bei größeren Aufgaben geht er einfach aus, vorher wird er sehr laut.', laptop: 'Er wird extrem heiß, der Lüfter heult, und dann schaltet er sich einfach ab.' },
    part: { laptop: 'lap-fan', desktop: 'cooler-tower' },
    labor: 80,
    minutes: 45,
  },
  driver: {
    label: 'Treiberproblem nach Update',
    types: ['desktop', 'laptop'],
    symptom: { desktop: 'Seit dem letzten Update geht der Ton nicht mehr und der zweite Monitor bleibt schwarz.', laptop: 'Seit einem Update findet er kein WLAN mehr.' },
    labor: 60,
    minutes: 30,
  },
  network: {
    label: 'WLAN-Modul defekt',
    types: ['laptop'],
    symptom: { laptop: 'Das WLAN ist weg – er findet überhaupt keine Netzwerke mehr.' },
    part: { laptop: 'lap-wlan' },
    labor: 70,
    minutes: 30,
  },
  offline: {
    label: 'Druckeranschluss falsch eingerichtet (alter WSD-Port)',
    types: ['printer'],
    symptom: { printer: 'Am PC steht immer „Drucker offline“, obwohl er eingeschaltet ist.' },
    labor: 50,
    minutes: 25,
  },
  paperjam: {
    label: 'Einzugsrollen verschlissen (Papierstau)',
    types: ['printer'],
    symptom: { printer: 'Er meldet ständig Papierstau, obwohl kein Papier drin steckt – oder das Blatt kommt zerknittert raus.' },
    part: { printer: 'prn-rollers' },
    labor: 60,
    minutes: 30,
  },
};

/** Diagnoseschritte am Diagnoseplatz (Notebook/Drucker). Ergebnisse grenzen ein, verraten aber nicht alles. */
interface TestDef {
  label: string;
  minutes: number;
  result: Partial<Record<DeviceFault, string>> & { default: string };
}
/** Desktop-Prüfschritte (Außendienst; in der Werkstatt übernimmt das die PC-Montage) */
const DESKTOP_TESTS: Record<string, TestDef> = {
  power: {
    label: 'Einschalten und beobachten',
    minutes: 5,
    result: {
      psu: 'Nichts passiert – kein Lüfter, keine LED, kein Piepton.',
      ram: 'Lüfter laufen, drei kurze Pieptöne, der Bildschirm bleibt schwarz.',
      ssd: 'Herstellerlogo, dann „Automatische Reparatur wird vorbereitet“ – Neustart – wieder von vorn.',
      windows: 'Herstellerlogo, dann „Automatische Reparatur wird vorbereitet“ – Neustart – wieder von vorn.',
      overheat: 'Startet, die Lüfter werden schnell sehr laut, nach einigen Minuten schaltet der PC ab.',
      default: 'Startet normal bis zum Desktop.',
    },
  },
  psutest: {
    label: 'Netzteil mit dem Netzteiltester prüfen',
    minutes: 10,
    result: { psu: '+12 V: 0,0 V, +5 V: 0,0 V – das Netzteil liefert keine Spannung.', default: 'Alle Spannungen im Sollbereich (+12 V: 12,1 V, +5 V: 5,02 V).' },
  },
  uefi: {
    label: 'Hardwaretest im UEFI (Herstellerdiagnose)',
    minutes: 25,
    result: {
      psu: 'Nicht möglich – der PC startet nicht.',
      ram: 'Speichertest: FEHLER in Modul 2 (DIMM B1).',
      ssd: 'Laufwerkstest: S.M.A.R.T.-Status „Warnung“, Lesetest abgebrochen.',
      overheat: 'Lüftertest: CPU-Lüfter erreicht nur 600 statt 2.000 U/min.',
      default: 'Alle Hardwaretests bestanden.',
    },
  },
  boot: {
    label: 'Startreparatur und Ereignisprotokoll prüfen',
    minutes: 15,
    result: {
      psu: 'Nicht möglich – der PC startet nicht.',
      ssd: 'Startreparatur: „Das Laufwerk konnte nicht gelesen werden.“',
      windows: 'Startreparatur: Die Bootkonfigurationsdaten (BCD) sind beschädigt.',
      driver: 'Ereignisprotokoll: Treiber für Audio und Grafik konnten nach dem Update nicht geladen werden.',
      default: 'Keine Auffälligkeiten.',
    },
  },
  devmgr: {
    label: 'Geräte-Manager prüfen',
    minutes: 10,
    result: {
      psu: 'Nicht möglich – der PC startet nicht.',
      ram: 'Nicht möglich – kein Bild.',
      ssd: 'Nicht möglich – Windows startet nicht.',
      windows: 'Nicht möglich – Windows startet nicht.',
      driver: 'Audiogerät und Grafikkarte mit gelbem Warndreieck (Code 43).',
      default: 'Keine Auffälligkeiten.',
    },
  },
};

export const TESTS: Record<DeviceType, Record<string, TestDef>> = {
  desktop: DESKTOP_TESTS,
  laptop: {
    power: {
      label: 'Einschalten und beobachten',
      minutes: 5,
      result: {
        ram: 'Startet und läuft einige Minuten – dann Bluescreen bzw. Einfrieren.',
        ssd: 'Herstellerlogo, dann „Automatische Reparatur wird vorbereitet“ – Neustart – wieder von vorn.',
        windows: 'Herstellerlogo, dann „Automatische Reparatur wird vorbereitet“ – Neustart – wieder von vorn.',
        overheat: 'Startet. Der Lüfter dreht sofort laut hoch, die Unterseite wird schnell heiß.',
        default: 'Startet normal bis zum Desktop. Das WLAN-Symbol zeigt „Keine Verbindungen verfügbar“.',
      },
    },
    uefi: {
      label: 'Hardwaretest im UEFI (Herstellerdiagnose)',
      minutes: 25,
      result: {
        ram: 'Speichertest: FEHLER (Adresse 0x2A41F000).',
        ssd: 'Laufwerkstest: S.M.A.R.T.-Status „Warnung“, 1.204 neu zugewiesene Sektoren, Lesetest abgebrochen.',
        overheat: 'Lüftertest: Lüfter erreicht nur 1.100 statt 4.500 U/min.',
        network: 'WLAN: kein Gerät gefunden – Test übersprungen.',
        default: 'Alle Hardwaretests bestanden.',
      },
    },
    boot: {
      label: 'Startreparatur und Ereignisprotokoll prüfen',
      minutes: 15,
      result: {
        ssd: 'Startreparatur: „Das Laufwerk konnte nicht gelesen werden.“ Das Protokoll ist nicht verfügbar.',
        windows: 'Startreparatur: Die Bootkonfigurationsdaten (BCD) sind beschädigt – automatische Reparatur fehlgeschlagen.',
        ram: 'Ereignisprotokoll: wiederholt „WHEA-Logger“ und Bluescreen MEMORY_MANAGEMENT.',
        overheat: 'Ereignisprotokoll: „Kernel-Power 41“ – das System wurde unerwartet ausgeschaltet.',
        driver: 'Ereignisprotokoll: Dienst „WLAN AutoConfig“ – der Treiber des WLAN-Adapters konnte nicht geladen werden (Code 10).',
        default: 'Keine Auffälligkeiten im Ereignisprotokoll.',
      },
    },
    devmgr: {
      label: 'Geräte-Manager und Netzwerkadapter prüfen',
      minutes: 10,
      result: {
        ssd: 'Nicht möglich – Windows startet nicht.',
        windows: 'Nicht möglich – Windows startet nicht.',
        driver: 'WLAN-Adapter mit gelbem Warndreieck: „Das Gerät kann nicht gestartet werden (Code 10).“',
        network: 'Unter „Netzwerkadapter“ ist kein WLAN-Adapter vorhanden – auch nicht bei ausgeblendeten Geräten.',
        default: 'Keine Auffälligkeiten (bis zum nächsten Absturz).',
      },
    },
    temp: {
      label: 'Temperaturen und Lüfter messen',
      minutes: 15,
      result: { overheat: 'CPU 97 °C schon im Leerlauf. Die Lüfteröffnung ist verstaubt, der Lüfter schleift hörbar.', default: 'CPU 44 °C im Leerlauf, 78 °C unter Last – normal.' },
    },
  },
  printer: {
    display: {
      label: 'Statusanzeige und Fehlermeldungen ablesen',
      minutes: 5,
      result: { paperjam: '„Papierstau Fach 1“ – im Papierweg ist aber kein Blatt zu sehen.', default: '„Bereit“ – keine Fehlermeldung.' },
    },
    config: {
      label: 'Konfigurationsseite drucken',
      minutes: 10,
      result: {
        paperjam: 'Das Blatt wird schräg eingezogen und kommt zerknittert heraus. Beim zweiten Versuch: Papierstau.',
        offline: 'IPv4 192.168.10.57 per DHCP, Gateway 192.168.10.1 – alle Werte plausibel.',
        network: 'IPv4 192.168.0.25 (manuell eingetragen), Gateway 192.168.0.1. Laut Kunde ist sein Netz 192.168.10.0/24.',
        default: 'Konfigurationsseite gedruckt.',
      },
    },
    ping: {
      label: 'Erreichbarkeit im Testnetz prüfen (Ping)',
      minutes: 10,
      result: { network: 'Zeitüberschreitung der Anforderung – keine Antwort.', default: 'Antwort von 192.168.10.57: Zeit < 1 ms – der Drucker ist erreichbar.' },
    },
    port: {
      label: 'Drucker am Werkstatt-PC einrichten (wie beim Kunden)',
      minutes: 15,
      result: {
        offline: 'Wie beim Kunden über WSD eingerichtet, zeigt Windows „Offline“: Der WSD-Anschluss verweist noch auf die alte Adresse 192.168.10.23. Über einen Standard-TCP/IP-Anschluss druckt die Testseite.',
        network: 'Der Drucker wird im Netz nicht gefunden.',
        paperjam: 'Testseite: Papierstau.',
        default: 'Testseite gedruckt.',
      },
    },
    feed: {
      label: 'Papierweg öffnen und Einzugsrollen prüfen',
      minutes: 10,
      result: { paperjam: 'Die Einzugsrollen sind glatt und rissig, im Fach liegt Gummiabrieb – sie greifen das Papier nicht mehr sicher.', default: 'Papierweg frei, Rollen in Ordnung.' },
    },
  },
};

// ---------------------------------------------------------------- Hilfen
function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}
const hash = (s: string): number => [...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
const customerName = (id: string): string => CUSTOMERS.find((c) => c.id === id)?.name ?? id;

export const deviceById = (id: string, s: GameState = gameStore.getState()): CustomerDevice | undefined => s.devices.list.find((d) => d.id === id);
export const deviceOfTicket = (t: Ticket, s: GameState = gameStore.getState()): CustomerDevice | undefined => (t.deviceId ? deviceById(t.deviceId, s) : undefined);
export const deviceTitle = (d: Pick<DeviceSpec, 'type' | 'manufacturer' | 'model'>): string => `${TYPE_LABEL[d.type]} ${d.manufacturer} ${d.model}`;
export const faultsFor = (type: DeviceType): DeviceFault[] => (Object.keys(FAULTS) as DeviceFault[]).filter((f) => FAULTS[f].types.includes(type));
export const symptomOf = (d: Pick<DeviceSpec, 'type' | 'fault'>): string => FAULTS[d.fault].symptom[d.type] ?? '';
export const partFor = (d: Pick<DeviceSpec, 'type'>, fault: DeviceFault): string | undefined => FAULTS[fault].part?.[d.type];

/** Ablage auf der Besucherseite der Empfangstheke (Übergabe) */
export const COUNTER_SPOTS: [number, number, number][] = [
  [6.96, 1.12, 3.4],
  [6.96, 1.12, 2.8],
  [6.96, 1.12, 4.1],
];
/** Montageplatz auf der Reparatur-Werkbank (Einrastpunkt) */
export const BENCH = { x: 23.5, y: 0.908, z: 12.38 };
/** zweiter Montageplatz (Werkstatt-Erweiterung) */
export const BENCH2 = { x: 28.5, y: 0.908, z: 13.38 };
const BENCHES: [BenchId, typeof BENCH][] = [
  ['main', BENCH],
  ['ext', BENCH2],
];

/** Auf welchem Montageplatz steht das Gerät? */
export function benchOf(s: GameState, id: string): BenchId | null {
  const loc = s.items[id];
  if (loc?.loc !== 'world') return null;
  for (const [bid, b] of BENCHES) if (Math.hypot(loc.x - b.x, loc.z - b.z) < 0.35 && Math.abs(loc.y - b.y) < 0.15) return bid;
  return null;
}

/** Wo ist das Gerät? (aus dem gespeicherten Ort des Gegenstands) */
export function deviceWhere(s: GameState, id: string): 'hand' | 'bench' | 'reception' | 'workshop' | 'other' {
  const loc = s.items[id];
  if (!loc) return 'reception'; // noch nie bewegt: liegt an der Theke
  if (loc.loc === 'hand') return 'hand';
  if (loc.loc !== 'world') return 'other';
  if (benchOf(s, id)) return 'bench';
  const room = roomAt(loc.x, loc.z)?.id;
  return room === 'reception' ? 'reception' : room === 'workshop' || room === 'workshop-ext' ? 'workshop' : 'other';
}

// ---------------------------------------------------------------- Kunde bringt ein Gerät
/** Gerät für einen Besuch festlegen (reproduzierbar je Besuch) */
export function generateDeviceSpec(seed: string): DeviceSpec {
  const rnd = seeded(hash(seed) + 5);
  const r = rnd();
  const type: DeviceType = r < 0.4 ? 'desktop' : r < 0.8 ? 'laptop' : 'printer';
  const [manufacturer, model] = MODELS[type][Math.floor(rnd() * MODELS[type].length)];
  const faults = faultsFor(type);
  const fault = faults[Math.floor(rnd() * faults.length)];
  const damages = DAMAGES[type].filter(() => rnd() < 0.3).map((d) => d.id);
  const accessories = ACCESSORIES[type].filter((_a, i) => (type === 'laptop' && i === 0 ? rnd() < 0.85 : rnd() < 0.35)).map((a) => a.id);
  const serial = `${manufacturer.slice(0, 2).toUpperCase()}${Math.floor(rnd() * 9e7 + 1e7)}`;
  return { type, manufacturer, model, serial, fault, damages, accessories, wishDays: 1 + Math.floor(rnd() * 4) };
}

/** Was man bei der Übergabe sieht und hört (Grundlage für das Annahmeprotokoll) */
export function handoverText(spec: DeviceSpec, who: string): { says: string; looks: string; brings: string } {
  const dmg = spec.damages.map((id) => DAMAGES[spec.type].find((d) => d.id === id)?.label).filter(Boolean);
  const acc = spec.accessories.map((id) => ACCESSORIES[spec.type].find((a) => a.id === id)?.label).filter(Boolean);
  return {
    says: `${who}: „${symptomOf(spec)}“ ${spec.wishDays === 1 ? 'Wir brauchen das Gerät dringend – am besten schon morgen.' : `Es wäre gut, wenn es in ${spec.wishDays} Tagen fertig ist.`}`,
    looks: dmg.length ? `Beim Ansehen fällt dir auf: ${dmg.join('; ')}.` : 'Äußerlich ist das Gerät in gutem Zustand – keine sichtbaren Schäden.',
    brings: acc.length ? `${who} legt dazu: ${acc.join(', ')}.` : `${who} gibt nur das Gerät ab, ohne Zubehör.`,
  };
}

export interface IntakeForm {
  description: string;
  damages: string[];
  accessories: string[];
  priority: TicketPriority;
  dueDay: number;
}

const PRIO_FACTOR: Record<TicketPriority, number> = { niedrig: 0.9, normal: 1, hoch: 1.15, kritisch: 1.35 };

/**
 * Annahme abschließen: Gerät + Reparaturticket anlegen, Gerät liegt an der Theke.
 * Rückgabe: Fehlermeldung oder das neue Gerät.
 */
export function acceptDevice(customerId: string, spec: DeviceSpec, form: IntakeForm): { error: string } | { device: CustomerDevice; ticket: Ticket } {
  const s = gameStore.getState();
  if (form.description.trim().length < 10) return { error: 'Bitte die Fehlerbeschreibung des Kunden aufnehmen.' };
  if (form.dueDay <= s.time.day) return { error: 'Der Fertigstellungstermin muss in der Zukunft liegen.' };
  const t = createTicket('device-repair', customerId, true);
  if (!t) return { error: 'Das Ticket konnte nicht angelegt werden.' };
  const seq = s.devices.seq + 1;
  const id = `dev-${seq}`;
  const now = absNow(s);
  const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const intake: DeviceIntake = {
    contact: CUSTOMERS.find((c) => c.id === customerId)?.contact ?? '',
    description: form.description.trim(),
    damages: [...form.damages],
    accessories: [...form.accessories],
    priority: form.priority,
    dueDay: form.dueDay,
    damagesOk: sameSet(form.damages, spec.damages),
    accessoriesOk: sameSet(form.accessories, spec.accessories),
  };
  const device: CustomerDevice = { ...spec, id, customerId, ticketId: t.id, stage: 'angenommen', intake, tests: [], failedAttempts: 0, createdAt: now };
  if (spec.type === 'desktop') {
    device.parts = officeDevice() as Record<string, string>;
    const slot = spec.fault === 'psu' ? 'psu' : spec.fault === 'ram' ? 'ram1' : spec.fault === 'ssd' ? 'm20' : spec.fault === 'overheat' ? 'cooler' : null;
    device.defects = slot ? { [slot]: true } : {};
  }
  const express = form.dueDay - s.time.day <= 1 ? 1.25 : 1;
  const money = Math.round((FAULTS[spec.fault].labor * PRIO_FACTOR[form.priority] * express * priceFactor(s)) / 5) * 5;
  s.updateTicket(t.id, (x) => {
    x.title = `Reparatur ${deviceTitle(spec)}`;
    x.description = `Geräteannahme am Empfang (${intake.contact}). Fehlerbeschreibung: ${intake.description} · Seriennummer ${spec.serial}`;
    x.priority = form.priority;
    x.status = 'in_bearbeitung';
    x.deadline = (form.dueDay - 1) * 1440 + 17 * 60;
    x.reward = { ...x.reward, money };
    x.deviceId = id;
    x.causes = faultsFor(spec.type).map((f) => ({ id: f, label: FAULTS[f].label }));
    x.correctCause = spec.fault;
  });
  // Gerät an der Theke ablegen (freier Platz)
  const busy = s.devices.list.filter((d) => d.stage !== 'abgeschlossen' && deviceWhere(s, d.id) === 'reception').length;
  const [x, y, z] = COUNTER_SPOTS[busy % COUNTER_SPOTS.length];
  s.setItemLocation(id, { loc: 'world', x, y, z, ry: Math.PI / 2 });
  s.updateDevices((d) => {
    d.seq = seq;
    d.list.push(device);
  });
  // Annahme sauber protokolliert? (Grundlage für eine reibungslose Rückgabe)
  if (intake.damagesOk && intake.accessoriesOk) gameStore.getState().changeSatisfaction(customerId, 2);
  sound('success');
  notify(`${deviceTitle(spec)} liegt an der Empfangstheke. Bring es in die Werkstatt (Montageplatz).`, 'success', `Gerät angenommen – ${t.number}`);
  return { device: deviceById(id)!, ticket: gameStore.getState().tickets.find((x2) => x2.id === t.id)! };
}

// ---------------------------------------------------------------- Werkstatt
const setStage = (id: string, stage: RepairStage, patch?: (d: CustomerDevice) => void): void =>
  gameStore.getState().updateDevices((ds) => {
    const d = ds.list.find((x) => x.id === id);
    if (!d) return;
    d.stage = stage;
    patch?.(d);
  });

/** Desktop-PC am Montageplatz öffnen: Kundengerät wird zum Bau in der PC-Montage */
export function startDesktopRepair(id: string): string | null {
  const d0 = deviceById(id);
  if (!d0 || d0.type !== 'desktop' || !d0.parts) return 'Nur Desktop-PCs werden in der PC-Montage repariert.';
  // am Montageplatz arbeiten, auf dem das Gerät steht
  const bench = benchOf(gameStore.getState(), id);
  if (bench) useBench(bench);
  const s = gameStore.getState();
  const d = deviceById(id, s)!;
  if (s.pcBuild?.ticketId === d.ticketId) return null; // läuft bereits
  if (s.pcBuild) return 'Der Montageplatz ist belegt. Stelle den aktuellen PC fertig.';
  if (deviceWhere(s, id) !== 'bench') return 'Stelle das Gerät zuerst auf den Montageplatz.';
  const t = s.tickets.find((x) => x.id === d.ticketId);
  const b: PcBuild = newBuild(`pc-${id}`, s.time.day);
  b.name = `Kundengerät ${t?.number ?? ''}`;
  b.parts = { ...(d.parts as Partial<Record<SlotId, string>>) };
  b.defects = { ...(d.defects as Partial<Record<SlotId, boolean>>) };
  b.owner = Object.fromEntries(Object.keys(b.parts).map((k) => [k, 'customer'])) as PcBuild['owner'];
  b.loose = [];
  b.ticketId = d.ticketId;
  b.customerName = customerName(d.customerId);
  b.bios = { bootMode: 'uefi', secureBoot: true, tpm: true, xmp: false, bootFirst: 'm2-0' };
  b.biosConfirmed = true;
  // „Windows startet nicht“: Systemlaufwerk ohne startfähiges Betriebssystem (Software- oder Hardwareursache)
  b.osOn = d.fault === 'windows' || d.fault === 'ssd' ? null : 'm20';
  b.drivers = d.fault === 'driver' ? [] : requiredDrivers(b).map((x) => x.id);
  b.updated = d.fault !== 'driver' && b.osOn !== null;
  b.originalRamGb = ramTotal(b);
  s.setPcBuild(b);
  if (d.stage === 'angenommen' || d.stage === 'diagnose') setStage(id, 'bearbeitung');
  return null;
}

/** PC-Montage meldet „Gerät zurückgeben“: Reparatur fertig, Gerät steht wieder auf dem Montageplatz */
export function finishDesktopRepair(b: PcBuild, used: string[]): void {
  const s = gameStore.getState();
  const d = s.devices.list.find((x) => x.ticketId === b.ticketId);
  if (!d) return;
  const now = absNow(s);
  setStage(d.id, 'repariert', (x) => {
    x.parts = { ...(b.parts as Record<string, string>) };
    x.defects = {};
    x.repairedAt = now;
    x.diagnosis = x.fault;
  });
  s.updateTicket(d.ticketId, (t) => {
    t.partsUsed = used;
    t.repairedAt = now;
  });
  notify(`${deviceTitle(d)} ist repariert. Bring es zum Empfang – dann wird ${customerName(d.customerId)} zur Abholung benachrichtigt.`, 'success', 'Reparatur abgeschlossen');
}

/** Diagnoseschritt am Montageplatz (Notebook/Drucker). Rückgabe: Ergebnistext oder Fehler */
export function runDeviceTest(id: string, testId: string): { error: string } | { result: string } {
  const s = gameStore.getState();
  const d = deviceById(id, s);
  if (!d || d.type === 'desktop') return { error: 'Für Desktop-PCs gibt es die PC-Montage.' };
  if (deviceWhere(s, id) !== 'bench') return { error: 'Stelle das Gerät zuerst auf den Montageplatz.' };
  const test = TESTS[d.type][testId];
  if (!test) return { error: 'Unbekannter Prüfschritt.' };
  if (d.stage === 'repariert' || d.stage === 'abholbereit' || d.stage === 'abgeschlossen') return { error: 'Das Gerät ist bereits repariert.' };
  s.advanceMinutes(test.minutes);
  setStage(id, d.stage === 'ersatzteile' ? 'ersatzteile' : 'bearbeitung', (x) => {
    if (!x.tests.includes(testId)) x.tests.push(testId);
  });
  sound('typing', 0.5);
  return { result: test.result[d.fault] ?? test.result.default };
}

export const testResult = (d: CustomerDevice, testId: string): string => {
  const test = d.type === 'desktop' ? undefined : TESTS[d.type][testId];
  return test ? (test.result[d.fault] ?? test.result.default) : '';
};

/** Diagnose festlegen. Fehlt das nötige Ersatzteil, wartet der Auftrag auf Ersatzteile. */
export function setDiagnosis(id: string, fault: DeviceFault): string | null {
  const s = gameStore.getState();
  const d = deviceById(id, s);
  if (!d || d.type === 'desktop') return 'Nur für Notebooks und Drucker.';
  if (!FAULTS[fault].types.includes(d.type)) return 'Diese Ursache passt nicht zu diesem Gerät.';
  if (!d.tests.length) return 'Führe zuerst mindestens einen Prüfschritt durch.';
  const part = partFor(d, fault);
  const missing = !!part && (s.inventory[part] ?? 0) < 1;
  setStage(id, missing ? 'ersatzteile' : 'bearbeitung', (x) => {
    x.diagnosis = fault;
    if (part) x.partNeeded = part;
    else delete x.partNeeded;
  });
  if (missing) notify(`Für die Reparatur fehlt: ${HARDWARE[part!].name}. Bestelle es im Großhandel (Firmenmenü) – der Auftrag wartet auf Ersatzteile.`, 'warning', 'Ersatzteil fehlt');
  return null;
}

/** Reparatur nach gestellter Diagnose durchführen (verbraucht ggf. das Ersatzteil) */
export function performRepair(id: string): { error: string } | { ok: boolean; text: string } {
  const s = gameStore.getState();
  const d = deviceById(id, s);
  if (!d || d.type === 'desktop') return { error: 'Für Desktop-PCs gibt es die PC-Montage.' };
  if (!d.diagnosis) return { error: 'Lege zuerst eine Diagnose fest.' };
  if (deviceWhere(s, id) !== 'bench') return { error: 'Stelle das Gerät zuerst auf den Montageplatz.' };
  const part = partFor(d, d.diagnosis);
  if (part && (s.inventory[part] ?? 0) < 1) return { error: `${HARDWARE[part].name} ist nicht auf Lager.` };
  if (part) s.addInventory(part, -1);
  s.advanceMinutes(FAULTS[d.diagnosis].minutes);
  const now = absNow(gameStore.getState());
  if (d.diagnosis !== d.fault) {
    // Falsche Ursache: Zeit verloren, ein unnötig getauschtes Teil wird nicht berechnet
    setStage(id, 'bearbeitung', (x) => {
      x.failedAttempts += 1;
      delete x.diagnosis;
      delete x.partNeeded;
    });
    sound('error');
    return { ok: false, text: `Nach der Maßnahme „${FAULTS[d.diagnosis].label}“ besteht der Fehler weiter. ${part ? `Das eingebaute Teil (${HARDWARE[part].name}) kann dem Kunden nicht berechnet werden. ` : ''}Prüfe weiter.` };
  }
  setStage(id, 'repariert', (x) => {
    x.repairedAt = now;
    delete x.partNeeded;
  });
  gameStore.getState().updateTicket(d.ticketId, (t) => {
    t.partsUsed = part ? [...(t.partsUsed ?? []), part] : (t.partsUsed ?? []);
    t.repairedAt = now;
  });
  sound('success');
  return { ok: true, text: `Reparatur erfolgreich, der Funktionstest ist bestanden. Bring das Gerät zum Empfang – dann wird ${customerName(d.customerId)} zur Abholung benachrichtigt.` };
}

// ---------------------------------------------------------------- Abholung
/** Kunde benachrichtigen und Abholtermin im Empfangskalender eintragen */
export function notifyPickup(id: string): void {
  const s = gameStore.getState();
  const d = deviceById(id, s);
  if (!d) return;
  const t = s.tickets.find((x) => x.id === d.ticketId);
  const name = customerName(d.customerId);
  const apt = bookAppointment({ duration: 15, kind: 'kunde', title: `Abholung ${t?.number ?? ''} – ${name}`, detail: deviceTitle(d), customerId: d.customerId, concern: 'abholung', ticketId: d.ticketId });
  s.addMail({
    id: `pickup-${d.id}-${absNow(s)}`,
    from: 'Empfang (Nexus IT Systems)',
    subject: `Abholung ${t?.number ?? ''}: ${name} benachrichtigt`,
    day: s.time.day,
    time: formatClock(s.time.minute),
    body: [
      `Das Gerät ${deviceTitle(d)} (SN ${d.serial}) ist repariert und liegt am Empfang bereit.`,
      `${name} wurde telefonisch informiert${apt ? ` und kommt am ${weekday(apt.day)}, Tag ${apt.day}, um ${formatClock(apt.minute)} Uhr zur Abholung` : ' und meldet sich zur Abholung'}.`,
    ],
    kind: 'lieferung',
  });
  notify(`${name} wurde benachrichtigt${apt ? ` – Abholung ${weekday(apt.day)}, ${formatClock(apt.minute)} Uhr` : ''}.`, 'info', 'Bereit zur Abholung');
}

/** Ist das Gerät für die Übergabe am Empfang (an der Theke oder in der Hand)? */
export const readyForHandover = (s: GameState, id: string): boolean => {
  const w = deviceWhere(s, id);
  return w === 'reception' || w === 'hand';
};

/**
 * Übergabe an den Kunden: Ursache dokumentieren, Rechnung (normaler Ticketabschluss → Buchung),
 * Gerät verlässt das Unternehmen. Rückgabe: Fehlermeldung oder Zusammenfassung.
 */
export function handOverDevice(id: string, causeId: string | null): { error: string } | { text: string; paid: number } {
  const s = gameStore.getState();
  const d = deviceById(id, s);
  if (!d) return { error: 'Gerät nicht gefunden.' };
  if (d.stage !== 'abholbereit' && d.stage !== 'repariert') return { error: 'Das Gerät ist noch nicht repariert.' };
  if (!readyForHandover(s, id)) return { error: 'Das Gerät ist nicht am Empfang. Hol es aus der Werkstatt – der Kunde wartet so lange.' };
  if (!causeId) return { error: 'Bitte die Ursache dokumentieren.' };
  const notes: string[] = [];
  // Unvollständiges Annahmeprotokoll: Kunde reklamiert bei der Rückgabe → Kulanz
  if (!d.intake.damagesOk || !d.intake.accessoriesOk) {
    notes.push(!d.intake.damagesOk ? 'Der Kunde reklamiert einen Schaden, der im Annahmeprotokoll nicht (richtig) vermerkt war.' : 'Beim Zubehör gibt es Unklarheiten – das Protokoll stimmt nicht mit dem überein, was der Kunde abgegeben hat.');
    s.updateTicket(d.ticketId, (t) => void (t.reward = { ...t.reward, money: Math.round((t.reward.money * 0.85) / 5) * 5 }));
    s.changeSatisfaction(d.customerId, -8);
    notes.push('Als Kulanz werden 15 % des Arbeitslohns erlassen.');
  }
  s.updateTicket(d.ticketId, (t) => void (t.solved = true));
  const res = closeTicket(d.ticketId, causeId);
  if (!res) return { error: 'Das Ticket konnte nicht abgeschlossen werden.' };
  setStage(id, 'abgeschlossen', (x) => void (x.closedAt = absNow(gameStore.getState())));
  gameStore.getState().setItemLocation(id, { loc: 'gone' });
  return { text: notes.join(' '), paid: res.paid };
}

// ---------------------------------------------------------------- Laufender Betrieb
let processing = false;

/** Status aus dem Ort des Geräts und dem Lager ableiten (läuft in der Store-Kette) */
export function processDevices(): void {
  if (processing) return;
  const s = gameStore.getState();
  if (s.mode === 'boot' || s.mode === 'menu') return;
  processing = true;
  try {
    for (const d of s.devices.list) {
      if (d.stage === 'abgeschlossen') continue;
      const where = deviceWhere(s, d.id);
      if (d.stage === 'angenommen' && (where === 'workshop' || where === 'bench')) {
        setStage(d.id, 'diagnose');
        notify(`${deviceTitle(d)} ist in der Werkstatt und wartet auf die Diagnose.`, 'info', STAGE_LABEL.diagnose);
      } else if (d.stage === 'ersatzteile' && d.partNeeded && (s.inventory[d.partNeeded] ?? 0) > 0) {
        setStage(d.id, 'bearbeitung');
        notify(`${HARDWARE[d.partNeeded].name} ist im Lager – die Reparatur von ${deviceTitle(d)} kann weitergehen.`, 'success', 'Ersatzteil eingetroffen');
      } else if (d.stage === 'repariert' && where === 'reception') {
        setStage(d.id, 'abholbereit');
        notifyPickup(d.id);
      }
    }
  } finally {
    processing = false;
  }
}

/** Kurzstatus für Ticketliste und Kundenverwaltung */
export function repairStatus(t: Ticket, s: GameState = gameStore.getState()): string | null {
  const d = deviceOfTicket(t, s);
  return d ? STAGE_LABEL[d.stage] : null;
}
