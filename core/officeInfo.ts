import { bus, notify, sound } from '@/core/events';
import { gameStore } from '@/state/gameStore';
import { formatClock, formatMoney, weekday } from '@/core/format';
import { HARDWARE, stockName } from '@/data/hardware';
import { DIAGNOSTICS } from '@/data/diagnostics';
import { MISSIONS } from '@/systems/missions/missions';
import { maxStaff, talk, DUTY_LABEL } from '@/systems/staff/staff';
import { SKILL_LABEL, SKILLS } from '@/data/staff';
import { alerts } from '@/systems/server/logic';
import { ownEnv } from '@/systems/server/tasks';
import { agenda, timeRange, type AgendaEntry } from '@/systems/reception/appointments';
import { STATUS_LABEL as VISIT_STATUS, activeVisit, admitVisitor, contactName, customerById, visitsToday, CONCERNS } from '@/systems/reception/visitors';
import { inspectHardware, openInfo } from '@/world/rooms/interact';
import { openVisitorDialog } from '@/world/rooms/visitors';
import { openDeviceCard } from '@/world/rooms/devices';
import { INV_ITEMS } from '@/data/inventoryItems';
import { PARCEL_STATION } from '@/data/gear';
import { orderWeight, pickupGearOrder, readyOrders } from '@/systems/underground/gear';
import { carryCapacity, totalWeight } from '@/systems/inventory/inventory';
import type { Employee } from '@/types/domain';
import type { InfoAction, InfoPanelData, InfoRow, InfoValues } from '@/types/ui';

/**
 * G12 · Bedienpunkte im Büro für die Godot-Welt (Info-Fenster wie openInfo im Hauptspiel).
 *
 * Die Godot-Welt meldet „Bedienpunkt X benutzt“ (core.officeInteract) – der Kern erzeugt das Info-Fenster wie die
 * Raum-Builder des Hauptspiels (src/world/rooms/*.ts; Inhalte von dort übernommen, die Three.js-Welt bleibt nur noch
 * eine Version als Rückfall) und schickt es als Daten zurück. Schaltflächen bleiben als Funktionen im Kern und werden
 * über ihre Nummer ausgelöst (core.infoAction), Eingabefelder (Geräteannahme) liefern ihre Werte mit.
 *
 * Alles, was während eines Aufrufs über den Bus geöffnet wird (ui:open-info, ui:open-pcbuild, ui:open-netlab,
 * ui:open-server, ui:open-underground), landet im Ergebnis; Godot zeigt es an. Fenster, die der Kern ohne Aufruf
 * öffnet, meldet `onSpontaneousInfo` (Server: Ereignis „info“).
 */

export interface WireInfo {
  title: string;
  subtitle?: string;
  tag?: string;
  sections: InfoPanelData['sections'];
  learn?: InfoPanelData['learn'];
  actions: { label: string; primary?: boolean; n: number }[];
}
export interface InteractResult {
  info: WireInfo | null;
  opens: { kind: string; args: unknown[] }[];
  close?: boolean;
  [k: string]: unknown;
}

let handlers: InfoAction['onClick'][] = [];
let captured: InteractResult | null = null;
let spontaneous: ((w: WireInfo) => void) | null = null;
let spontaneousOpen: ((o: { kind: string; args: unknown[] }) => void) | null = null;

function wire(d: InfoPanelData): WireInfo {
  handlers = [];
  return {
    title: d.title,
    subtitle: d.subtitle,
    tag: d.tag,
    sections: d.sections,
    learn: d.learn,
    actions: (d.actions ?? []).map((a) => ({ label: a.label, primary: a.primary, n: handlers.push(a.onClick) - 1 })),
  };
}

bus.on('ui:open-info', (d) => {
  const w = wire(d);
  if (captured) captured.info = w;
  else spontaneous?.(w);
});
const opened = (o: { kind: string; args: unknown[] }) => (captured ? captured.opens.push(o) : spontaneousOpen?.(o));
bus.on('ui:open-pcbuild', () => opened({ kind: 'pcbuild', args: [] }));
bus.on('ui:open-netlab', () => opened({ kind: 'netlab', args: [] }));
bus.on('ui:open-server', ({ mode }) => opened({ kind: 'server', args: [mode] }));
bus.on('ui:open-underground', ({ tab }) => opened({ kind: 'keller', args: tab ? [tab] : [] }));

/** Info-Fenster, die der Kern außerhalb eines Aufrufs öffnet (z. B. aus der Simulation) */
export function onSpontaneousInfo(cb: (w: WireInfo) => void): void {
  spontaneous = cb;
}
/** Werkzeugfenster, die verzögert geöffnet werden (z. B. Gerätekarte → PC-Montage per setTimeout) */
export function onSpontaneousOpen(cb: (o: { kind: string; args: unknown[] }) => void): void {
  spontaneousOpen = cb;
}

function capture(fn: () => Record<string, unknown> | void): InteractResult {
  const prev = captured;
  captured = { info: null, opens: [] };
  try {
    const extra = fn() ?? {};
    return { ...captured, ...extra };
  } finally {
    captured = prev;
  }
}

// ---------------------------------------------------------------- feste Inhalte (aus den Raum-Buildern)
/** Inhalt der Hardware-Lieferung (Lieferschein LS-24817) – wie DELIVERY_CONTENTS in src/world/rooms/workshop.ts */
export const DELIVERY_CONTENTS: [string, number][] = [
  ['ssd-1tb', 2],
  ['psu-650', 1],
  ['ram-ddr5-16', 2],
];

const SOCKETS: Record<string, string> = {
  'B-01': 'Patchfeld Port 1 → LAB-CORE Gi0/3 · VLAN 10 · Link 1000 Mbit/s',
  'B-02': 'Patchfeld Port 2 → nicht gepatcht',
  'B-03': 'Patchfeld Port 3 → LAB-CORE Gi0/5 · VLAN 20 · Link 100 Mbit/s',
};

const RACKS: Record<string, { name: string; detail: string; load: number }[]> = {
  R01: [
    { name: 'Patchfeld PF-01', detail: '24 × Cat 6A, Erdgeschoss Büro', load: -1 },
    { name: 'SW-CORE', detail: 'Managed Switch, 24 × 1 GbE + 4 × SFP+', load: 0.22 },
    { name: 'Patchfeld PF-02', detail: '24 × Cat 6A, Werkstatt & Labor', load: -1 },
    { name: 'SW-ACCESS', detail: 'PoE-Switch für Access Points', load: 0.14 },
    { name: 'SW-DMZ', detail: 'Switch für die DMZ (noch ungenutzt)', load: 0.0 },
  ],
  R02: [
    { name: 'GW-01', detail: 'Firewall/Router, 1 HE', load: 0.08 },
    { name: 'SRV-01', detail: 'Server: DNS, DHCP, Dateidienste · 2 HE', load: 0.31 },
    { name: 'HV-01', detail: 'Virtualisierungshost · 2 HE', load: 0.0 },
    { name: 'NAS-01', detail: 'Storage 12 × 4 TB, RAID 6 · 3 HE', load: 0.12 },
    { name: 'BKP-01', detail: 'Backup-Server · 1 HE', load: 0.05 },
  ],
  R03: [],
};

/** Bewegliche Bauteile der Werkbank (im Hauptspiel einzeln aufhebbar) – in Godot über „Bauteile auf der Werkbank“ */
const BENCH_PARTS: { id: string; hw: string; learn: InfoPanelData['learn'] }[] = [
  {
    id: 'mainboard',
    hw: 'mb-b650',
    learn: { topic: 'Kompatibilität', text: 'Der CPU-Sockel (hier AM5) bestimmt, welche Prozessoren passen. AM5-Boards unterstützen ausschließlich DDR5-RAM – ein DDR4-Modul passt mechanisch nicht in den Slot.' },
  },
  {
    id: 'gpu',
    hw: 'gpu-4060',
    learn: { topic: 'Netzteil-Dimensionierung', text: 'Summe der Leistungsaufnahme aller Komponenten plus 20–30 % Reserve ergibt die sinnvolle Netzteilgröße. Außerdem müssen die passenden Stromanschlüsse (hier 8-Pin PCIe) vorhanden sein.' },
  },
  {
    id: 'ram-ddr5',
    hw: 'ram-ddr5-16',
    learn: { topic: 'RAM-Generationen', text: 'DDR5 arbeitet mit 1,1 V statt 1,2 V (DDR4) und hat einen eigenen Spannungsregler (PMIC) auf dem Modul. Die Kerbe sitzt an anderer Position als bei DDR4 – Verwechslung ist mechanisch ausgeschlossen.' },
  },
  {
    id: 'ram-ddr4',
    hw: 'ram-ddr4-8',
    learn: { topic: 'Fehlerbild Piepcodes', text: 'Viele BIOS-Hersteller melden RAM-Fehler mit Piepcodes, z. B. dreimal kurz bei AMI-BIOS. Erste Maßnahme: Module neu einsetzen und einzeln testen – zum Beispiel hier auf dem Prüfstand.' },
  },
];

/** Bauteil auf dem Prüfstand (Hardware-ID) – im Hauptspiel ein Einrastpunkt, hier eine Auswahl am Diagnose-PC */
let onPad: string | null = null;

const testMinutes = (base: number): number => (gameStore.getState().hasUpgrade('diag-pro') ? Math.ceil(base / 2) : base);

// ---------------------------------------------------------------- Empfang
function receptionPc(): void {
  const s = gameStore.getState();
  const plan = agenda(s);
  const present = activeVisit(s);
  const visits = visitsToday(s);
  const label = (e: AgendaEntry) => (e.kind === 'frist' ? `bis ${timeRange(e)}` : timeRange(e));
  const value = (e: AgendaEntry) => `${e.title}${e.detail ? ` (${e.detail})` : ''}`;
  openInfo({
    title: 'Empfang · Besucherverwaltung',
    subtitle: `${weekday(s.time.day)}, Tag ${s.time.day} · ${formatClock(s.time.minute)} Uhr`,
    tag: 'Empfang',
    sections: [
      {
        heading: `Termine heute${plan.done ? ` (${plan.done} bereits vorbei)` : ''}`,
        rows: plan.today.length
          ? plan.today.map((e) => ({ label: label(e), value: `${e.running ? 'läuft: ' : ''}${value(e)}`, status: e.running ? ('ok' as const) : e.kind === 'frist' ? ('warn' as const) : undefined }))
          : [{ label: '–', value: 'Heute stehen keine weiteren Termine an.', status: 'muted' as const }],
      },
      {
        heading: `Besucher heute${present ? ' – jemand ist da' : ''}`,
        rows: visits.length
          ? visits.map((v) => ({
              label: v.arrivedAt !== undefined ? formatClock(v.arrivedAt % 1440) : formatClock(v.minute),
              value: `${customerById(v.customerId).name}: ${CONCERNS[v.concern].label} – ${VISIT_STATUS[v.status]}${v.outcome ? ` (${v.outcome})` : ''}`,
              status: v.status === 'wartet' || v.status === 'empfang' || v.status === 'wartebereich' ? ('warn' as const) : v.status === 'gegangen' ? ('error' as const) : ('muted' as const),
            }))
          : [{ label: '–', value: 'Heute war noch kein unangemeldeter Besuch da.', status: 'muted' as const }],
      },
      ...plan.upcoming.map((d) => ({
        heading: d.label,
        rows: d.entries.length ? d.entries.map((e) => ({ label: label(e), value: value(e), status: e.kind === 'frist' ? ('warn' as const) : undefined })) : [{ label: '–', value: 'keine Termine', status: 'muted' as const }],
      })),
      {
        heading: 'Hinweis',
        text: 'Besucher melden sich am Empfang an. Externe Personen dürfen den Serverraum nur in Begleitung betreten – das ist Teil eines einfachen Zutrittskonzepts (physische IT-Sicherheit).',
      },
    ],
    learn: {
      topic: 'IT-Sicherheit',
      text: 'Zutrittskontrolle (wer betritt Räume?), Zugangskontrolle (wer nutzt Systeme?) und Zugriffskontrolle (wer darf welche Daten sehen?) sind technisch-organisatorische Maßnahmen nach DSGVO Art. 32.',
    },
    actions: present
      ? [
          present.status === 'wartet'
            ? {
                label: `Türsummer: ${contactName(customerById(present.customerId))} hereinlassen`,
                primary: true,
                onClick: () => {
                  admitVisitor(present.id);
                  notify('Die Tür öffnet sich – der Kunde kommt zur Empfangstheke.', 'info', 'Türsummer');
                  return true;
                },
              }
            : { label: 'Mit dem Kunden sprechen', primary: true, onClick: () => (openVisitorDialog(present.id), false) },
        ]
      : undefined,
  });
}

function coffee(): Record<string, unknown> {
  sound('coffee');
  const st = gameStore.getState();
  st.drinkCoffee();
  st.advanceMinutes(5);
  const premium = gameStore.getState().hasUpgrade('coffee-premium');
  const n = gameStore.getState().stats.coffees;
  notify(`Kaffee Nr. ${n}. Du bewegst dich ${premium ? 180 : 90} Sekunden lang schneller.`, 'success', 'Frisch gebrüht');
  return { boost: premium ? 180 : 90, speed: 1.15 };
}

function visitor(): void {
  const v = activeVisit(gameStore.getState());
  if (!v) return;
  if (v.status === 'wartet') admitVisitor(v.id);
  openVisitorDialog(v.id);
}

// ---------------------------------------------------------------- Netzwerk-Labor
function labRouter(): void {
  gameStore.getState().trackInspect('net:router');
  openInfo({
    title: 'Router GW-LAB',
    subtitle: 'SOHO-Router mit Firewall, NAT und DHCP-Server',
    tag: 'Netzwerk',
    sections: [
      {
        heading: 'Schnittstellen',
        rows: [
          { label: 'WAN', value: 'nicht verbunden', status: 'muted' },
          { label: 'LAN', value: '192.168.50.1 /24', status: 'ok' },
          { label: 'DHCP-Bereich', value: '192.168.50.100 – 192.168.50.199' },
          { label: 'DNS-Weiterleitung', value: 'aktiv' },
        ],
      },
      { heading: 'Verbundene Geräte', list: ['Port LAN1 → Switch LAB-SW1 (1 Gbit/s)', 'WLAN: aus'] },
    ],
    learn: {
      topic: 'Routing',
      text: 'Ein Router verbindet unterschiedliche IP-Netze (OSI-Schicht 3). Pakete an Ziele außerhalb des eigenen Subnetzes schickt ein Client an sein Standardgateway – meist die LAN-Adresse des Routers.',
    },
  });
}

function labSwitch(): void {
  gameStore.getState().trackInspect('net:switch');
  openInfo({
    title: 'Desktop-Switches LAB-SW1 & LAB-SW2',
    subtitle: '8 × Gigabit-Ethernet, unmanaged',
    tag: 'Netzwerk',
    sections: [
      {
        heading: 'Port-Status LAB-SW1',
        rows: [
          { label: 'Port 1', value: 'Uplink Router · 1000 Mbit/s Vollduplex', status: 'ok' },
          { label: 'Port 2', value: 'Kaskade LAB-SW2 · 1000 Mbit/s', status: 'ok' },
          { label: 'Port 3', value: 'Access Point · 1000 Mbit/s', status: 'ok' },
          { label: 'Port 4–8', value: 'kein Link', status: 'muted' },
        ],
      },
    ],
    learn: {
      topic: 'Switching',
      text: 'Ein Switch arbeitet auf OSI-Schicht 2. Er lernt, an welchem Port welche MAC-Adresse hängt (MAC-Adresstabelle), und leitet Frames gezielt weiter. Unmanaged Switches können keine VLANs – dafür braucht man einen Managed Switch.',
    },
  });
}

function labTopology(): void {
  openInfo({
    title: 'Labor-Topologie',
    subtitle: 'Testnetz 192.168.50.0/24',
    tag: 'Netzwerk',
    sections: [
      {
        heading: 'Geräte',
        rows: [
          { label: 'Router', value: '192.168.50.1 (Gateway)' },
          { label: 'Switch', value: 'Layer 2, keine IP' },
          { label: 'Access Point', value: '192.168.50.2' },
          { label: 'Client', value: 'DHCP – noch nicht verbunden', status: 'warn' },
          { label: 'Server', value: '192.168.50.10 (geplant)', status: 'muted' },
        ],
      },
      { heading: 'Notiz', text: 'Hier entsteht das Netzwerk-Labor: Geräte platzieren, verkabeln, IP-Adressen vergeben und Verbindungen testen.' },
    ],
    learn: {
      topic: 'Netzwerkplanung',
      text: 'Eine Topologie dokumentiert, welche Geräte wie verbunden sind. Zusammen mit einem IP-Adressplan ist sie Pflicht in jeder Netzwerkdokumentation.',
    },
  });
}

function labAp(): void {
  openInfo({
    title: 'WLAN Access Point AP-LAB',
    subtitle: 'Wi-Fi 6 (802.11ax), PoE-versorgt',
    tag: 'Netzwerk',
    sections: [
      {
        heading: 'Konfiguration',
        rows: [
          { label: 'SSID', value: 'NEXUS-LAB' },
          { label: 'Verschlüsselung', value: 'WPA3-Personal' },
          { label: 'Kanal 2,4 GHz', value: '6' },
          { label: 'Kanal 5 GHz', value: '36 (80 MHz)' },
          { label: 'Stromversorgung', value: 'PoE 802.3at über Switch-Port' },
        ],
      },
    ],
    learn: { topic: 'WLAN', text: 'Im 2,4-GHz-Band überlappen sich nur die Kanäle 1, 6 und 11 nicht. Mehrere Access Points sollten daher auf diese Kanäle verteilt werden.' },
  });
}

function labRack(): void {
  openInfo({
    title: 'Laborschrank (20 HE)',
    subtitle: '19-Zoll-Schrank, 600 × 1000 mm',
    tag: 'Netzwerk',
    sections: [
      {
        heading: 'Belegung',
        rows: [
          { label: 'HE 18', value: 'Patchfeld 24 × Cat 6A' },
          { label: 'HE 16', value: 'Managed Switch LAB-CORE, 24 Port' },
          { label: 'HE 10', value: 'Testserver LAB-SRV (1 HE)', status: 'ok' },
          { label: 'HE 7–8', value: 'Virtualisierungshost LAB-HV (2 HE)', status: 'muted' },
        ],
      },
    ],
    learn: {
      topic: 'Strukturierte Verkabelung',
      text: 'Netzwerkdosen im Raum sind fest mit dem Patchfeld verbunden (Installationskabel). Vom Patchfeld führt ein kurzes Patchkabel zum Switch-Port. So lassen sich Anschlüsse flexibel umstecken, ohne neue Kabel zu verlegen.',
    },
  });
}

function labConsole(): void {
  openInfo({
    title: 'Konsole LAB-CORE',
    subtitle: 'show interfaces status · show vlan brief',
    tag: 'Netzwerk',
    sections: [
      {
        heading: 'Interfaces',
        rows: [
          { label: 'Gi0/1', value: 'Router · connected · VLAN 1', status: 'ok' },
          { label: 'Gi0/2', value: 'AP-Lab · connected · VLAN 10', status: 'ok' },
          { label: 'Gi0/3', value: 'Client-01 · connected · VLAN 10', status: 'ok' },
          { label: 'Gi0/4', value: 'notconnect', status: 'muted' },
          { label: 'Gi0/5', value: 'Drucker · connected · VLAN 20', status: 'ok' },
        ],
      },
      {
        heading: 'VLANs',
        rows: [
          { label: 'VLAN 1', value: 'default' },
          { label: 'VLAN 10', value: 'Clients' },
          { label: 'VLAN 20', value: 'Drucker' },
        ],
      },
    ],
    learn: {
      topic: 'VLAN',
      text: 'VLANs teilen einen physischen Switch in logisch getrennte Netze (IEEE 802.1Q). Geräte in VLAN 10 und VLAN 20 können nur über einen Router bzw. Layer-3-Switch miteinander kommunizieren.',
    },
  });
}

function socket(label: string): void {
  const info = SOCKETS[label];
  if (!info) throw new Error(`Unbekannte Netzwerkdose: ${label}`);
  gameStore.getState().trackInspect(`net:socket-${label}`);
  const patched = !info.includes('nicht gepatcht');
  openInfo({
    title: `Netzwerkdose ${label}`,
    subtitle: 'Doppeldose Cat 6A, Aufputz',
    tag: 'Netzwerk',
    sections: [
      {
        heading: 'Verbindung',
        rows: [
          { label: 'Status', value: patched ? 'Link aktiv' : 'kein Link', status: patched ? 'ok' : 'warn' },
          { label: 'Weg', value: info },
        ],
      },
    ],
    learn: {
      topic: 'Verkabelung',
      text: 'Cat 6A ist für 10GBASE-T bis 100 m spezifiziert. Die 100 m gelten für die gesamte Strecke: max. 90 m Installationskabel plus max. 10 m Patchkabel.',
    },
  });
}

// ---------------------------------------------------------------- Serverraum
function rack(id: string): void {
  const devices = RACKS[id];
  if (!devices) throw new Error(`Unbekanntes Rack: ${id}`);
  gameStore.getState().trackInspect(`rack:${id}`);
  const rows: InfoRow[] = devices.map((d) => ({
    label: d.name,
    value: d.load < 0 ? d.detail : d.load === 0 ? `${d.detail} · ausgeschaltet` : `${d.detail} · Last ${Math.round(d.load * 100)} %`,
    status: d.load < 0 ? undefined : d.load === 0 ? 'muted' : 'ok',
  }));
  openInfo({
    title: `Serverschrank ${id}`,
    subtitle: '42 HE · 600 × 1000 mm · Kaltgang vorne',
    tag: 'Rechenzentrum',
    sections: [
      devices.length
        ? { heading: 'Installierte Geräte', rows }
        : { heading: 'Installierte Geräte', text: 'Dieser Schrank ist noch leer. Hier ist Platz für künftige Server deiner Kunden (Housing) oder eigene Systeme.' },
      {
        heading: 'Umgebung',
        rows: [
          { label: 'Zulufttemperatur', value: '21,5 °C', status: 'ok' },
          { label: 'Luftfeuchte', value: '45 % rel.', status: 'ok' },
          { label: 'Stromversorgung', value: '2 × 16 A (A/B-Einspeisung)', status: 'ok' },
        ],
      },
    ],
    learn: {
      topic: 'Rechenzentrum',
      text: 'Server saugen kalte Luft vorne an und blasen sie hinten aus. Deshalb stehen Racks Front an Front (Kaltgang) und Rücken an Rücken (Warmgang). Leere Höheneinheiten werden mit Blindblenden verschlossen, damit sich die Luftströme nicht vermischen.',
    },
  });
}

function upsInfo(): void {
  gameStore.getState().trackInspect('dc:ups');
  openInfo({
    title: 'USV 3000 VA (Online-Doppelwandler)',
    subtitle: 'Unterbrechungsfreie Stromversorgung',
    tag: 'Rechenzentrum',
    sections: [
      {
        heading: 'Status',
        rows: [
          { label: 'Betriebsart', value: 'Online (VFI)', status: 'ok' },
          { label: 'Last', value: '32 % (≈ 860 W)' },
          { label: 'Batterie', value: '100 %', status: 'ok' },
          { label: 'Restlaufzeit', value: '≈ 24 Minuten' },
          { label: 'Letzter Selbsttest', value: 'bestanden', status: 'ok' },
        ],
      },
    ],
    learn: {
      topic: 'USV-Klassen',
      text: 'Offline (VFD) schaltet erst bei Ausfall um, Line-Interactive (VI) regelt zusätzlich Spannungsschwankungen aus, Online/Doppelwandler (VFI) versorgt die Last dauerhaft über den Wechselrichter – ohne Umschaltzeit.',
    },
  });
}

function climate(): void {
  openInfo({
    title: 'Präzisionsklimagerät',
    tag: 'Rechenzentrum',
    sections: [
      {
        heading: 'Messwerte',
        rows: [
          { label: 'Raumtemperatur', value: '21,5 °C (Soll 22 °C)', status: 'ok' },
          { label: 'Luftfeuchte', value: '45 %', status: 'ok' },
          { label: 'Kühlleistung', value: '3,5 kW / 7 kW' },
        ],
      },
    ],
    learn: {
      topic: 'Klimatisierung',
      text: 'Empfohlen für Serverräume sind 18–27 °C Zulufttemperatur (ASHRAE). Jede verbrauchte Kilowattstunde Strom wird in Wärme umgewandelt und muss abgeführt werden.',
    },
  });
}

function monitoringOverview(): void {
  const st = gameStore.getState();
  const env = st.srv.own ?? ownEnv(st.company.name);
  const al = alerts(env);
  const rows: InfoRow[] = env.servers.map((srv) => {
    const mine = al.filter((a) => a.source === srv.name);
    const crit = mine.find((a) => a.severity === 'kritisch');
    const warn = mine.find((a) => a.severity === 'warnung');
    return {
      label: srv.name,
      value: crit ? crit.text : warn ? warn.text : `online · CPU ${srv.cpuLoad} % · RAM ${Math.round((srv.ramUsedGb / srv.ramGb) * 100)} %`,
      status: crit ? 'error' : warn ? 'warn' : 'ok',
    };
  });
  const other = al.filter((a) => !env.servers.some((x) => x.name === a.source));
  for (const a of other) rows.push({ label: a.source, value: a.text, status: a.severity === 'kritisch' ? 'error' : a.severity === 'warnung' ? 'warn' : 'muted' });
  const jobs = env.backup.jobs.filter((j) => j.enabled);
  if (!jobs.length) rows.push({ label: 'Backup', value: 'keine Sicherung eingerichtet', status: 'warn' });
  openInfo({
    title: 'Monitoring · Übersicht',
    subtitle: `${al.filter((a) => a.severity === 'kritisch').length} kritisch · ${al.filter((a) => a.severity === 'warnung').length} Warnungen`,
    tag: 'Monitoring',
    sections: [{ heading: 'Systeme', rows }],
    learn: {
      topic: 'Monitoring',
      text: 'Monitoring-Systeme fragen Hosts regelmäßig ab (z. B. per ICMP, SNMP oder Agent) und alarmieren bei Schwellwertüberschreitungen – bevor der Kunde den Ausfall bemerkt. Verwalten kannst du die Server mit E (Server-Manager).',
    },
  });
}

/** Zutrittskontrolle: die Tür selbst gehört der Welt – der Kern merkt sich die Freischaltung (Mission „Serverraum“) */
function badge(open: string | undefined): void {
  if (open === 'lock') {
    sound('beepDeny', 0.6);
    notify('Der Serverraum ist wieder verriegelt.', 'info', 'Zutrittskontrolle');
    return;
  }
  sound('beepOk');
  gameStore.getState().setFlag('serverroom-unlocked');
  notify('Zugang gewährt – Willkommen im Serverraum.', 'success', 'Zutrittskontrolle');
}

// ---------------------------------------------------------------- Hauptbüro
function freeDesks(): void {
  const s = gameStore.getState();
  openInfo({
    title: 'Freie Arbeitsplätze',
    subtitle: `${s.company.employees.length} von 4 Plätzen belegt · auf Stufe ${s.company.level} bis zu ${maxStaff(s)} Mitarbeiter`,
    tag: 'Unternehmen',
    sections: [
      { heading: 'Ausstattung je Platz', list: ['Schreibtisch 160 × 80 cm', '24"-Monitor, Tastatur, Maus', 'Desktop-PC (Windows-Client, Domäne nexus.local)', 'Bürostuhl nach DIN EN 1335'] },
      {
        heading: 'Personal',
        rows: [
          { label: 'Mitarbeiter', value: String(s.company.employees.length) },
          { label: 'Unternehmensstufe', value: String(s.company.level) },
        ],
      },
    ],
    learn: {
      topic: 'Arbeitsplatz-Bereitstellung',
      text: 'Beim Onboarding eines neuen Mitarbeiters gehören dazu: Benutzerkonto im Active Directory, Gruppenmitgliedschaften, Postfach, Hardware-Ausgabe mit Inventarnummer und eine dokumentierte Übergabe.',
    },
  });
}

const statusOf = (e: Employee): string => {
  const s = gameStore.getState();
  if (e.training) return 'auf Weiterbildung';
  if (e.task) return `bearbeitet ${s.tickets.find((t) => t.id === e.task!.ticketId)?.number ?? 'ein Ticket'} (fertig ca. ${formatClock(e.task.end % 1440)})`;
  return e.duty === 'betrieb' ? 'IT-Betrieb' : 'wartet auf Tickets';
};

function employeeFile(id: string, said?: string): void {
  const e = gameStore.getState().company.employees.find((x) => x.id === id);
  if (!e) throw new Error('Mitarbeiter nicht gefunden');
  openInfo({
    title: e.name,
    subtitle: said ?? `${e.role} · ${statusOf(e)}`,
    tag: 'Personal',
    sections: [
      {
        heading: 'Personalakte',
        rows: [
          { label: 'Rolle', value: e.role },
          { label: 'Aufgabenbereich', value: DUTY_LABEL[e.duty] },
          { label: 'Status', value: statusOf(e) },
          { label: 'Zufriedenheit', value: `${Math.round(e.morale)} / 100`, status: e.morale >= 60 ? 'ok' : e.morale >= 35 ? 'warn' : 'error' },
          { label: 'Bruttogehalt', value: formatMoney(e.salaryPerMonth) },
          { label: 'Erledigte Tickets', value: String(e.stats.done) },
        ],
      },
      { heading: 'Fähigkeiten', rows: SKILLS.map((k) => ({ label: SKILL_LABEL[k], value: String(Math.round(e.skills[k] ?? 0)) })) },
    ],
    learn: { topic: 'Führung', text: 'Regelmäßige Gespräche (einmal pro Tag möglich), faire Bezahlung und Weiterbildung halten das Team zufrieden. Verwaltung im Firmenmenü (Tab → Mitarbeiter).' },
  });
}

function goalsBoard(): void {
  const s = gameStore.getState();
  openInfo({
    title: 'Ziele der ersten Woche',
    subtitle: `${MISSIONS.filter((m) => s.completedMissions.includes(m.id)).length} von ${MISSIONS.length} erledigt`,
    tag: 'Ziele',
    sections: [
      {
        heading: 'Einstieg',
        rows: MISSIONS.map((m) => {
          const done = s.completedMissions.includes(m.id);
          const progress = !done && m.progress ? ` (${m.progress(s)})` : '';
          return { label: `${done ? '✓' : '○'} ${m.title}`, value: done ? `erledigt · +${m.xp} XP` : `${m.description}${progress}`, status: done ? 'ok' : undefined };
        }),
      },
    ],
  });
}

function printerUse(): void {
  const s = gameStore.getState();
  if (s.printer.toner <= 0) {
    if (s.company.money < 89) {
      notify('Nicht genug Geld für eine neue Tonerkartusche (89 €).', 'error', 'Drucker');
      return;
    }
    s.addTransaction(-89, 'Tonerkartusche PRN-01', 'hardware');
    s.refillToner();
    notify('Neue Tonerkartusche eingesetzt (−89,00 €).', 'info', 'Drucker');
    return;
  }
  s.printPage();
  sound('print');
  const t = gameStore.getState().printer;
  notify(`Testseite gedruckt. Tonerstand: ${t.toner} %`, t.toner <= 12 ? 'warning' : 'info', 'PRN-01 · 192.168.10.20');
}

// ---------------------------------------------------------------- Schubladen (im Hauptspiel: öffnen, Inhalt aufheben)
function emergencyManual(): void {
  gameStore.getState().trackInspect('doc:emergency');
  openInfo({
    title: 'IT-Notfallhandbuch',
    subtitle: 'Nexus IT Systems · Version 1.0',
    tag: 'Dokumentation',
    sections: [
      {
        heading: 'Sofortmaßnahmen bei einem IT-Notfall',
        list: [
          'Ruhe bewahren, nichts überstürzt löschen oder neu starten',
          'Betroffene Systeme vom Netz trennen (Netzwerkkabel ziehen, WLAN aus) – nicht ausschalten',
          'Verantwortliche informieren (Notfallkontakte unten)',
          'Beobachtungen mit Uhrzeit dokumentieren',
          'Wiederherstellung erst nach Ursachenanalyse',
        ],
      },
      {
        heading: 'Notfallkontakte',
        rows: [
          { label: 'Geschäftsführung', value: 'Chef · intern 100' },
          { label: 'Internetanbieter', value: 'Störungshotline (Vertrag Nr. 4471-09)' },
          { label: 'Datenschutzvorfall', value: 'Meldung an die Aufsichtsbehörde binnen 72 Stunden' },
        ],
      },
    ],
    learn: {
      topic: 'Notfallmanagement',
      text: 'Ein Notfallhandbuch beschreibt Zuständigkeiten, Meldewege und Wiederanlaufpläne. Der BSI-Standard 200-4 (Business Continuity Management) gibt dafür einen Rahmen vor. Wichtig: Das Handbuch muss auch ohne IT verfügbar sein – deshalb liegt es ausgedruckt in der Schublade.',
    },
  });
}

function usbStick(): void {
  openInfo({
    title: 'USB-Recovery-Stick',
    subtitle: '32 GB, USB 3.2',
    tag: 'Werkzeug',
    sections: [{ heading: 'Inhalt', list: ['NexOS-Installationsmedium (bootfähig)', 'Live-Linux mit Diagnose-Tools', 'Speichertest (MemTest)', 'Treiberpaket für gängige Netzwerkkarten'] }],
    learn: {
      topic: 'Bootmedien',
      text: 'Moderne Systeme booten im UEFI-Modus mit GPT-Partitionierung. Ältere Rechner nutzen den Legacy-/BIOS-Modus mit MBR. Das Bootmedium muss zum eingestellten Modus passen, sonst wird es nicht erkannt.',
    },
  });
}

function esdStrap(): void {
  gameStore.getState().trackInspect('hw:esd');
  openInfo({
    title: 'ESD-Armband',
    subtitle: 'mit 1-MΩ-Schutzwiderstand und Krokodilklemme',
    tag: 'Werkzeug',
    sections: [{ heading: 'Anwendung', text: 'Am Handgelenk tragen und die Klemme an die Erdung der ESD-Matte oder an das blanke Metall des (ausgeschalteten, aber geerdeten) Gehäuses anschließen.' }],
    learn: { topic: 'ESD-Schutz', text: 'Der Widerstand im Kabel sorgt dafür, dass sich eine Ladung langsam abbaut und schützt den Träger bei versehentlichem Kontakt mit Netzspannung.' },
  });
}

function screwdrivers(): void {
  openInfo({
    title: 'Schraubendreher-Set',
    tag: 'Werkzeug',
    sections: [{ heading: 'Inhalt', list: ['Kreuzschlitz PH0, PH1, PH2', 'Schlitz 3 mm', 'Torx T8'] }],
    learn: { topic: 'Schrauben im PC', text: 'Gehäuse und Netzteil nutzen meist 6-32-UNC-Schrauben, Laufwerke und Mainboard-Abstandshalter M3. M.2-SSDs werden mit einer kleinen M2-Schraube befestigt.' },
  });
}

/** Geöffnete Schublade: Inhalt als Schaltflächen (im Hauptspiel liegen die Dinge darin und werden einzeln untersucht) */
function drawer(title: string, items: [string, () => void][]): void {
  sound('drawer');
  openInfo({
    title,
    subtitle: 'Schublade geöffnet',
    tag: 'Inhalt',
    sections: [{ heading: 'Darin liegt', list: items.map(([n]) => n) }],
    actions: items.map(([label, run]) => ({ label: `${label} ansehen`, onClick: () => (run(), false) })),
  });
}

// ---------------------------------------------------------------- PC-Werkstatt
function multimeter(): void {
  gameStore.getState().trackInspect('hw:multimeter');
  openInfo({
    title: 'Digitalmultimeter',
    subtitle: 'CAT III 600 V',
    tag: 'Werkzeug',
    sections: [
      {
        heading: 'ATX-Spannungen (Sollwerte)',
        rows: [
          { label: '+12 V (gelb)', value: '11,40 – 12,60 V (±5 %)' },
          { label: '+5 V (rot)', value: '4,75 – 5,25 V (±5 %)' },
          { label: '+3,3 V (orange)', value: '3,14 – 3,47 V (±5 %)' },
          { label: '+5 V SB (lila)', value: 'Standby-Spannung, liegt immer an' },
        ],
      },
    ],
    learn: {
      topic: 'Arbeitssicherheit',
      text: 'Netzteile niemals öffnen – die Kondensatoren können auch nach dem Ausstecken lebensgefährliche Spannung führen. Messungen nur an den Ausgangssteckern durchführen.',
    },
  });
}

function thermalPaste(): void {
  openInfo({
    title: 'Wärmeleitpaste',
    subtitle: 'Spritze 4 g, Wärmeleitfähigkeit 8,5 W/(m·K)',
    tag: 'Verbrauchsmaterial',
    sections: [{ heading: 'Anwendung', text: 'Eine erbsengroße Menge in die Mitte des Heatspreaders geben. Der Anpressdruck des Kühlers verteilt die Paste gleichmäßig.' }],
    learn: { topic: 'Wärmeleitung', text: 'Wärmeleitpaste füllt mikroskopische Unebenheiten zwischen CPU und Kühler. Zu viel Paste wirkt wie eine Isolierschicht – weniger ist mehr.' },
  });
}

function toolbox(): void {
  gameStore.getState().trackInspect('hw:toolbox');
  openInfo({
    title: 'Werkzeugkoffer IT-Service',
    tag: 'Werkzeug',
    sections: [
      {
        heading: 'Inhalt',
        list: [
          'Kreuzschlitz-Schraubendreher PH0, PH1, PH2',
          'Torx-Bits T6–T10 (Notebooks)',
          'Crimpzange RJ45 + Abisolierer',
          'LSA-Anlegewerkzeug für Patchfelder',
          'Kabeltester (Durchgang, Verdrahtung, Länge)',
          'Isopropanol, Kabelbinder, Klettband',
        ],
      },
    ],
    learn: {
      topic: 'ESD-Schutz',
      text: 'Elektrostatische Entladung kann Bauteile zerstören, ohne dass man es merkt. Vor Arbeiten an offener Hardware: ESD-Armband anlegen, auf ESD-Matte arbeiten und Komponenten nur an den Kanten anfassen.',
    },
  });
}

/** Werkbank: Bauteile und Werkzeug (im Hauptspiel einzeln aufhebbar) – untersuchen oder auf den Prüfstand legen */
function benchParts(): void {
  const tools: [string, () => void][] = [
    ['Multimeter', multimeter],
    ['Wärmeleitpaste', thermalPaste],
    ['Werkzeugkoffer', toolbox],
  ];
  openInfo({
    title: 'Werkbank',
    subtitle: onPad ? `Auf dem Prüfstand: ${HARDWARE[onPad]?.name ?? onPad}` : 'Prüfstand leer',
    tag: 'Werkstatt',
    sections: [
      { heading: 'Bauteile', rows: BENCH_PARTS.map((p) => ({ label: HARDWARE[p.hw]?.name ?? p.hw, value: onPad === p.hw ? 'liegt auf dem Prüfstand' : 'auf der Werkbank', status: onPad === p.hw ? ('ok' as const) : undefined })) },
      { heading: 'Werkzeug', list: tools.map(([n]) => n) },
      { heading: 'Prüfstand', text: 'Ein Bauteil auf den gelben Prüfstand legen und am Diagnose-PC den passenden Test starten.' },
    ],
    actions: [
      ...BENCH_PARTS.map((p) => ({ label: `${HARDWARE[p.hw]?.name ?? p.hw} ansehen`, onClick: () => (inspectHardware(p.hw, p.learn), false) })),
      ...BENCH_PARTS.map((p) => ({
        label: `${HARDWARE[p.hw]?.name ?? p.hw} auf den Prüfstand`,
        onClick: () => {
          onPad = p.hw;
          sound('place');
          notify(`${HARDWARE[p.hw]?.name ?? p.hw} liegt auf dem Prüfstand.`, 'info', 'Prüfstand');
          benchParts();
          return false;
        },
      })),
      ...tools.map(([label, run]) => ({ label: `${label} ansehen`, onClick: () => (run(), false) })),
    ],
  });
}

function hwCase(): void {
  inspectHardware(
    'case-atx',
    {
      topic: 'Fehlersuche',
      text: 'Systematisch vorgehen: 1. Strom (Netzteil, Kabel), 2. POST-Signale (Piepcodes, Debug-LEDs), 3. minimale Konfiguration (CPU, ein RAM-Modul, Onboard-Grafik), dann Komponente für Komponente ergänzen.',
    },
    {
      sections: [
        {
          heading: 'Befund',
          rows: [
            { label: 'Netzteil', value: '500 W, Lüfter dreht nicht', status: 'error' },
            { label: 'Mainboard-LED', value: 'aus', status: 'warn' },
            { label: 'RAM', value: '2 × 8 GB DDR4 gesteckt' },
          ],
        },
      ],
    },
  );
}

function diagnostics(): void {
  const result = onPad ? DIAGNOSTICS[onPad] : undefined;
  if (!onPad) {
    openInfo({
      title: 'HW-Diagnose 3.2',
      subtitle: 'Werkstatt-PC',
      tag: 'Diagnose',
      sections: [
        { heading: 'Prüfstand', rows: [{ label: 'Status', value: 'leer', status: 'muted' }] },
        { heading: 'Anleitung', list: ['An der Werkbank ein Bauteil auswählen', '„Auf den Prüfstand“ wählen', 'Hier den passenden Test starten'] },
      ],
      actions: BENCH_PARTS.map((p) => ({
        label: `${HARDWARE[p.hw]?.name ?? p.hw} auf den Prüfstand`,
        onClick: () => {
          onPad = p.hw;
          sound('place');
          diagnostics();
          return false;
        },
      })),
    });
    return;
  }
  const name = HARDWARE[onPad]?.name ?? onPad;
  if (!result) {
    openInfo({ title: 'HW-Diagnose 3.2', tag: 'Diagnose', sections: [{ heading: 'Prüfstand', rows: [{ label: name, value: 'Kein prüfbares Bauteil', status: 'warn' }] }] });
    return;
  }
  const id = onPad;
  const tested = gameStore.getState().hasFlag(`tested:${id}`);
  openInfo({
    title: 'HW-Diagnose 3.2',
    subtitle: `Prüfling: ${name}`,
    tag: 'Diagnose',
    sections: [
      {
        heading: 'Bereit',
        rows: [
          { label: 'Test', value: result.test },
          { label: 'Dauer', value: `ca. ${testMinutes(result.minutes)} Minuten` },
          { label: 'Bereits geprüft', value: tested ? 'ja' : 'nein', status: tested ? 'ok' : 'muted' },
        ],
      },
    ],
    actions: [
      { label: tested ? 'Test wiederholen' : 'Test starten', primary: true, onClick: () => (runTest(id, name), false) },
      { label: 'Bauteil vom Prüfstand nehmen', onClick: () => ((onPad = null), diagnostics(), false) },
    ],
  });
}

function runTest(componentId: string, name: string): void {
  const r = DIAGNOSTICS[componentId];
  const s = gameStore.getState();
  const minutes = testMinutes(r.minutes);
  s.advanceMinutes(minutes);
  s.setFlag(`tested:${componentId}`);
  s.trackInspect(`hw:${componentId}`);
  sound(r.ok ? 'beepOk' : 'beepDeny');
  openInfo({
    title: r.ok ? 'Test bestanden' : 'Fehler gefunden',
    subtitle: `${name} · ${r.test} · ${minutes} Min.`,
    tag: r.ok ? 'OK' : 'Defekt',
    sections: [
      { heading: 'Protokoll', list: r.log },
      { heading: 'Ergebnis', rows: [{ label: 'Bewertung', value: r.summary, status: r.ok ? 'ok' : 'error' }] },
    ],
    learn: r.learn,
  });
}

function oldPcs(): void {
  gameStore.getState().trackInspect('hw:oldpcs');
  openInfo({
    title: 'Altgeräte zur Entsorgung',
    subtitle: '2 Desktop-PCs, Baujahr 2014/2016',
    tag: 'Hardware',
    sections: [
      {
        heading: 'Zustand',
        rows: [
          { label: 'PC 1', value: 'Core i5 4. Gen., 8 GB DDR3, HDD 500 GB', status: 'muted' },
          { label: 'PC 2', value: 'Core i3 6. Gen., 4 GB DDR4, HDD 1 TB', status: 'muted' },
          { label: 'Datenträger', value: 'noch nicht gelöscht', status: 'warn' },
        ],
      },
    ],
    learn: {
      topic: 'Datenschutz & Entsorgung',
      text: 'Vor der Entsorgung müssen Datenträger sicher gelöscht oder physisch vernichtet werden (DIN 66399 legt Schutzklassen und Sicherheitsstufen fest). Die Geräte selbst gehören nach ElektroG zum zertifizierten Recycling – nicht in den Hausmüll.',
    },
  });
}

function showStock(): void {
  const inv = gameStore.getState().inventory;
  const rows = Object.entries(inv)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ label: stockName(id), value: `${n} Stück${HARDWARE[id] ? ` · Wert ${formatMoney(HARDWARE[id].price * n)}` : ''}` }));
  openInfo({
    title: 'Ersatzteillager',
    subtitle: 'Aktueller Bestand',
    tag: 'Inventar',
    sections: [
      rows.length ? { heading: 'Bestand', rows } : { heading: 'Bestand', text: 'Das Lager ist leer.' },
      { heading: 'Hinweis', text: 'Getragene Bauteile und Lieferungen kannst du hier mit E einlagern. Eingelagerte Teile stehen später für Reparaturen und den PC-Bau zur Verfügung.' },
    ],
    learn: {
      topic: 'Lagerhaltung',
      text: 'Ein gepflegter Lagerbestand mit Mindestmengen verhindert Wartezeiten beim Kunden. In der Praxis werden Bauteile mit Inventarnummer, Seriennummer und Lagerort im Warenwirtschaftssystem erfasst.',
    },
  });
}

function storeDelivery(): void {
  const s = gameStore.getState();
  if (!s.hasFlag('delivery-arrived') || s.hasFlag('delivery-stored')) throw new Error('Keine Lieferung zum Einlagern');
  for (const [id, n] of DELIVERY_CONTENTS) s.addInventory(id, n);
  s.setFlag('delivery-stored');
  sound('store');
  notify(DELIVERY_CONTENTS.map(([id, n]) => `${n}× ${stockName(id)}`).join(', '), 'success', 'Lieferung eingelagert');
}

function deliveryNote(): void {
  openInfo({
    title: 'Lieferschein LS-24817',
    subtitle: 'Büro-Express · Empfänger: Nexus IT Systems, Werkstatt',
    tag: 'Lieferung',
    sections: [
      { heading: 'Positionen', rows: DELIVERY_CONTENTS.map(([id, n]) => ({ label: stockName(id), value: `${n} Stück` })) },
      { heading: 'Was tun?', text: 'Trage den Karton in die PC-Werkstatt und lagere ihn am Ersatzteillager (Regal links neben der Werkbank) ein.' },
    ],
    learn: {
      topic: 'Wareneingang',
      text: 'Beim Wareneingang wird die Lieferung mit dem Lieferschein und der Bestellung abgeglichen (Menge, Artikel, Beschädigungen). Abweichungen müssen sofort dokumentiert und beim Lieferanten reklamiert werden.',
    },
  });
}

// ---------------------------------------------------------------- Paketstation (src/world/parcelStation.ts)
const when = (m: number) => `Tag ${Math.floor(m / 1440) + 1}, ${formatClock(m % 1440)}`;

function parcelStation(): Record<string, unknown> | void {
  const s = gameStore.getState();
  const ready = readyOrders(s);
  const transit = s.gearShop.orders.filter((o) => o.status === 'bezahlt' || o.status === 'versandt');
  const free = Math.max(0, carryCapacity(s.playerInv) - totalWeight(s.playerInv));
  const rows: InfoRow[] = ready.map((o) => ({
    label: `Fach ${o.locker} · ${o.number}`,
    value: `${o.lines.map((l) => `${l.qty} × ${INV_ITEMS[l.def].name}`).join(', ')} · ${orderWeight(o).toLocaleString('de-DE')} kg · bis ${when(o.expires ?? 0)}`,
    status: 'ok',
  }));
  openInfo({
    title: PARCEL_STATION.name,
    subtitle: `${PARCEL_STATION.street} ${PARCEL_STATION.number} · Paketstation`,
    tag: 'Paketstation',
    sections: [
      ready.length ? { heading: 'Abholbereit', rows } : { heading: 'Abholbereit', text: 'Für dich liegt hier gerade keine Sendung.' },
      ...(transit.length
        ? [{ heading: 'Unterwegs', rows: transit.map((o) => ({ label: o.number, value: o.status === 'bezahlt' ? 'Zahlung bestätigt, Versand in Kürze' : `voraussichtlich ${when(o.eta)}`, status: 'muted' as const })) }]
        : []),
      { heading: 'Dein Inventar', rows: [{ label: 'Freie Tragfähigkeit', value: `${free.toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg`, status: free < 1 ? 'warn' : 'ok' }] },
    ],
    actions: ready.map((o) => ({
      label: `Code ${o.code} eingeben – Fach ${o.locker} öffnen`,
      primary: true,
      onClick: () => {
        const err = pickupGearOrder(o.id);
        if (err) {
          notify(err, 'warning', 'Paketstation');
          return false;
        }
        if (captured) captured.locker = o.locker ?? 0;
        return true;
      },
    })),
  });
}

// ---------------------------------------------------------------- Einstieg
const STATIONS: Record<string, (arg?: string) => Record<string, unknown> | void> = {
  'reception-pc': receptionPc,
  coffee,
  visitor,
  'lab-router': labRouter,
  'lab-switch': labSwitch,
  'lab-laptop:alt': labTopology,
  'lab-ap': labAp,
  'lab-rack': labRack,
  'lab-console': labConsole,
  socket: (a) => socket(String(a)),
  rack: (a) => rack(String(a)),
  ups: upsInfo,
  climate,
  'monitoring:alt': monitoringOverview,
  'badge-reader': (a) => badge(a),
  'drawer-pedestal': () => drawer('Rollcontainer', [['IT-Notfallhandbuch', emergencyManual], ['USB-Recovery-Stick', usbStick]]),
  'drawer-workbench': () => drawer('Werkbank-Schublade', [['ESD-Armband', esdStrap], ['Schraubendreher-Set', screwdrivers]]),
  'free-desks': freeDesks,
  'goals-board': goalsBoard,
  printer: printerUse,
  'diag-pc': diagnostics,
  'bench-parts': benchParts,
  'hw-case': hwCase,
  'old-pcs': oldPcs,
  'parts-shelf': showStock,
  'parts-shelf:delivery': storeDelivery,
  'delivery-box': deliveryNote,
  'parcel-station': parcelStation,
  device: (a) => openDeviceCard(String(a)),
  emp: (a) => employeeFile(String(a), talk(String(a))),
  'emp:file': (a) => employeeFile(String(a)),
};

/** Bedienpunkt benutzen; Ergebnis: geöffnetes Info-Fenster, geöffnete Werkzeuge und Zusatzwerte (z. B. Kaffee-Schub) */
export function officeInteract(id: unknown, arg?: unknown): InteractResult {
  const fn = STATIONS[String(id)];
  if (!fn) throw new Error(`Unbekannter Bedienpunkt: ${String(id)}`);
  return capture(() => fn(arg === undefined || arg === null ? undefined : String(arg)));
}

/** Schaltfläche des zuletzt geöffneten Info-Fensters auslösen (Nummer aus WireInfo.actions[].n) */
export function infoAction(n: unknown, values?: unknown): InteractResult {
  const h = handlers[Number(n)];
  if (!h) throw new Error('Diese Schaltfläche ist nicht mehr gültig.');
  return capture(() => ({ close: h((values && typeof values === 'object' ? values : {}) as InfoValues) === true }));
}

/** Test-Hilfe: Prüfstand leeren */
export function resetOfficeInfo(): void {
  onPad = null;
}
