import type { CustomerDef } from '@/data/customers';
import { CUSTOMERS } from '@/data/customers';
import type { BuildRequirements, Difficulty, OnsiteJob, RemoteState, TicketKind, TicketPriority } from '@/types/domain';
import type { SlotId } from '@/systems/pcbuild/rules';

/**
 * Auftragsvorlagen. Jede Vorlage beschreibt ein reales Fehlerbild mit Kundentext,
 * Ausgangszustand (Fernwartung / Gerät / Anforderungen), Lösungsbedingung,
 * möglichen Ursachen für die Dokumentation und drei Hilfestufen.
 */
export interface Scenario {
  id: string;
  kind: TicketKind;
  difficulty: Difficulty;
  priority: TicketPriority;
  /** Häufigkeit bei der Zufallsgenerierung (0 = nur gescriptet) */
  weight: number;
  minLevel: number;
  title: (c: CustomerDef) => string;
  description: (c: CustomerDef, r?: RemoteState) => string;
  reward: { money: number; xp: number; reputation: number };
  tasks: string[];
  causes?: { id: string; label: string }[];
  correctCause?: string;
  hints: [string, string, string];
  learn: { topic: string; text: string };
  setupRemote?: (c: CustomerDef, rnd: () => number) => RemoteState;
  isSolved?: (r: RemoteState) => boolean;
  device?: (rnd: () => number) => { parts: Partial<Record<SlotId, string>>; defects: Partial<Record<SlotId, boolean>> };
  requirements?: BuildRequirements;
  /** Netzwerk-Kundenprojekt (ID aus systems/network/exercises.ts) */
  labTask?: string;
  /** Server-Kundenauftrag (ID aus systems/server/tasks.ts) */
  srvTask?: string;
  /** abweichende Bearbeitungsfrist in Stunden (große Projekte) */
  slaHours?: number;
  /** Außendienstauftrag: Arbeit beim Kunden (Station, System, Werkzeug, Material, Zeitaufwand) */
  onsite?: (rnd: () => number) => Omit<OnsiteJob, 'tests' | 'failedAttempts' | 'partsUsed' | 'log'>;
}

// ---------------------------------------------------------------- Netz-Hilfen
export function customerNet(customerId: string): string {
  const idx = Math.max(0, CUSTOMERS.findIndex((c) => c.id === customerId));
  return `192.168.${20 + idx}`;
}

export function domainOf(c: CustomerDef): string {
  const part = c.id.split('-')[1] ?? c.id;
  return `${part}.local`;
}

export const ipToInt = (ip: string): number => ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
export const inSubnet = (a: string, b: string, mask: string): boolean => ((ipToInt(a) & ipToInt(mask)) >>> 0) === ((ipToInt(b) & ipToInt(mask)) >>> 0);
export const isIp = (s: string): boolean => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s) && s.split('.').every((o) => Number(o) <= 255);

function baseRemote(c: CustomerDef, rnd: () => number, opts: { server: boolean; host?: string; user?: string }): RemoteState {
  const net = customerNet(c.id);
  const short = c.name.split(' ')[0].slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X');
  const hostNo = 2 + Math.floor(rnd() * 9);
  const clientIp = `${net}.${100 + Math.floor(rnd() * 50)}`;
  const domain = domainOf(c);
  const hosts = [
    { name: 'router', ip: `${net}.1`, role: 'Router / Internet-Gateway / DHCP' },
    { name: 'drucker', ip: `${net}.30`, role: 'Netzwerkdrucker' },
  ];
  if (opts.server) hosts.push({ name: 'dc01', ip: `${net}.10`, role: 'Domain Controller, DNS, Dateiserver' });
  return {
    host: opts.host ?? `${short}-PC${String(hostNo).padStart(2, '0')}`,
    user: opts.user ?? 'mitarbeiter',
    domain,
    net,
    router: `${net}.1`,
    dnsServers: opts.server ? [`${net}.10`, `${net}.1`] : [`${net}.1`],
    hosts,
    nic: { dhcp: true, ip: clientIp, mask: '255.255.255.0', gateway: `${net}.1`, dns: [opts.server ? `${net}.10` : `${net}.1`], linkUp: true },
    analyzed: false,
    connected: false,
  };
}

const nicHealthy = (r: RemoteState): boolean =>
  r.nic.linkUp && isIp(r.nic.ip) && inSubnet(r.nic.ip, r.router, r.nic.mask) && r.nic.mask === '255.255.255.0' && r.nic.gateway === r.router && !r.hosts.some((h) => h.ip === r.nic.ip);

const REMOTE_TASKS = ['Fernwartung zum Kunden herstellen', 'Fehler eingrenzen (Diagnosebefehle)', 'Ursache beheben', 'Lösung dokumentieren und abrechnen'];
const REPAIR_TASKS = ['Gerät am Montageplatz einschalten (POST)', 'Defektes Bauteil finden', 'Bauteil ersetzen und testen', 'Gerät an den Kunden zurückgeben', 'Lösung dokumentieren und abrechnen'];
const LAB_TASKS = ['Kundenprojekt im Netzwerk-Labor öffnen', 'Netz planen und konfigurieren', 'Alle Anforderungen erfolgreich testen', 'Projekt dokumentieren und abrechnen'];
const SRV_TASKS = ['Auftrag im Server-Manager öffnen', 'Analyse und erste Änderungen', 'Alle Anforderungen erfüllt', 'Dokumentieren und abrechnen'];
const BUILD_TASKS = ['PC nach Kundenvorgabe zusammenbauen', 'Funktionstest mit geforderter Note', 'PC ausliefern', 'Auftrag abrechnen'];

export const officeDevice = (): Partial<Record<SlotId, string>> => ({
  case: 'case-midi',
  mainboard: 'mb-b760',
  cpu: 'cpu-i3-13100',
  paste: 'paste-std',
  cooler: 'cooler-tower',
  ram1: 'ram-ddr4-8',
  ram3: 'ram-ddr4-8',
  m20: 'ssd-1tb',
  psu: 'psu-450',
});

export const SCENARIOS: Scenario[] = [
  {
    // Geräteannahme am Empfang (systems/repair/devices.ts) – nie zufällig, Titel/Ursachen/Vergütung je Gerät
    id: 'device-repair',
    kind: 'repair',
    difficulty: 'mittel',
    priority: 'normal',
    weight: 0,
    minLevel: 1,
    title: (c) => `Gerätereparatur für ${c.name}`,
    description: () => 'Kundengerät aus der Geräteannahme am Empfang.',
    reward: { money: 90, xp: 45, reputation: 2 },
    tasks: ['Gerät in die Werkstatt bringen', 'Fehler diagnostizieren', 'Gerät reparieren und testen', 'Gerät am Empfang bereitstellen (Kunde wird benachrichtigt)', 'Übergabe und Bezahlung'],
    hints: [
      'Lies zuerst das Annahmeprotokoll: Was genau beschreibt der Kunde?',
      'Prüfe Schritt für Schritt – eine Beobachtung allein beweist noch keine Ursache. Schließe mögliche Ursachen nacheinander aus.',
      'Desktop-PCs reparierst du am Montageplatz (POST, BIOS, Installation, Treiber, Belastungstest). Notebooks und Drucker prüfst du dort mit den Diagnoseschritten.',
    ],
    learn: {
      topic: 'Geräteannahme',
      text: 'Ein vollständiges Annahmeprotokoll (Kunde, Gerät, Seriennummer, Fehlerbild, Vorschäden, Zubehör, Priorität, Termin) schützt beide Seiten: Es dokumentiert den Zustand bei Übergabe und ist die Grundlage für Diagnose, Kostenvoranschlag und Rückgabe.',
    },
  },
  // ================================================================ Reparatur
  {
    id: 'repair-ram',
    kind: 'repair',
    difficulty: 'einfach',
    priority: 'hoch',
    weight: 2,
    minLevel: 1,
    title: () => 'PC startet nicht – piept dreimal',
    description: (c) =>
      `${c.contact.split(' (')[0]}: „Unser Büro-PC piept beim Einschalten dreimal kurz und zeigt kein Bild. Gestern lief er noch. Wir haben das Gerät in Ihre Werkstatt gebracht.“`,
    reward: { money: 95, xp: 60, reputation: 3 },
    tasks: REPAIR_TASKS,
    causes: [
      { id: 'ram', label: 'Defektes RAM-Modul' },
      { id: 'psu', label: 'Defektes Netzteil' },
      { id: 'gpu', label: 'Fehlende Grafikkarte' },
      { id: 'os', label: 'Beschädigtes Betriebssystem' },
    ],
    correctCause: 'ram',
    hints: [
      'Drei kurze Pieptöne beim Start sind ein typischer Speicherfehler-Code.',
      'Im Gerät stecken zwei RAM-Module. Mit dem Ausschlussverfahren findest du das defekte: ein Modul ausbauen, einschalten – startet der PC, war das ausgebaute Modul defekt. Sonst tauschen.',
      'Lösung: Am Montageplatz nacheinander je ein RAM-Modul ausbauen und einschalten. Das defekte Modul durch ein DDR4-Modul aus dem Lager ersetzen (z. B. DDR4-3200 16 GB aus dem Großhandel), einschalten, Funktionstest, Gerät zurückgeben. Ursache: „Defektes RAM-Modul“.',
    ],
    learn: {
      topic: 'Piepcodes',
      text: 'Das BIOS meldet Fehler beim POST über Piepcodes, bevor eine Grafikausgabe möglich ist. Die Bedeutung hängt vom BIOS-Hersteller ab – das Mainboard-Handbuch enthält die Tabelle.',
    },
    device: (rnd) => ({ parts: officeDevice(), defects: { [rnd() < 0.5 ? 'ram1' : 'ram3']: true } }),
  },
  {
    id: 'repair-psu',
    kind: 'repair',
    difficulty: 'einfach',
    priority: 'normal',
    weight: 2,
    minLevel: 1,
    title: () => 'PC völlig tot – keine Reaktion',
    description: (c) => `${c.contact.split(' (')[0]}: „Nach einem Gewitter geht unser PC gar nicht mehr an. Kein Lüfter, kein Licht. Das Gerät steht jetzt bei Ihnen in der Werkstatt.“`,
    reward: { money: 85, xp: 50, reputation: 2 },
    tasks: REPAIR_TASKS,
    causes: [
      { id: 'psu', label: 'Netzteil defekt (Überspannung)' },
      { id: 'ram', label: 'Defektes RAM-Modul' },
      { id: 'cpu', label: 'CPU überhitzt' },
      { id: 'bios', label: 'Falsche BIOS-Einstellung' },
    ],
    correctCause: 'psu',
    hints: [
      'Wenn gar nichts passiert – kein Lüfter, keine LED – liegt das Problem meist bei der Stromversorgung.',
      'Ein Gewitter kann über das Stromnetz eine Überspannung verursachen. Netzteile schützen den Rest des PCs und gehen dabei oft selbst kaputt. Ein defektes Netzteil wird komplett ersetzt.',
      'Lösung: Netzteil ausbauen, ein Netzteil aus dem Lager einbauen (z. B. 450 W aus dem Großhandel), einschalten, Funktionstest, Gerät zurückgeben. Ursache: „Netzteil defekt“.',
    ],
    learn: {
      topic: 'Überspannungsschutz',
      text: 'Gegen Blitz- und Überspannungsschäden helfen Steckdosenleisten mit Überspannungsschutz oder eine USV. In Firmen gehört ein abgestuftes Blitzschutzkonzept (Grob-, Mittel-, Feinschutz) zur Elektroinstallation.',
    },
    device: () => ({ parts: officeDevice(), defects: { psu: true } }),
  },

  // ================================================================ Fernwartung
  {
    id: 'net-static',
    kind: 'remote',
    difficulty: 'mittel',
    priority: 'hoch',
    weight: 3,
    minLevel: 1,
    title: () => 'Kein Netzwerk am Arbeitsplatz',
    description: (c) => `${c.contact.split(' (')[0]}: „Ein Kollege hat gestern ‚etwas an den Netzwerkeinstellungen ausprobiert‘. Seitdem hat sein PC weder Internet noch Zugriff auf den Drucker. Die anderen PCs funktionieren.“`,
    reward: { money: 140, xp: 70, reputation: 3 },
    tasks: REMOTE_TASKS,
    causes: [
      { id: 'static', label: 'Falsche statische IP-Adresse (falsches Subnetz)' },
      { id: 'dns', label: 'Falscher DNS-Server' },
      { id: 'cable', label: 'Netzwerkkabel defekt' },
      { id: 'router', label: 'Router ausgefallen' },
    ],
    correctCause: 'static',
    hints: [
      'Schau dir mit „ipconfig /all“ an, welche IP-Adresse, Subnetzmaske und welches Gateway eingestellt sind.',
      'Die Adresse liegt nicht im Netz des Kunden (die anderen Geräte nutzen ein anderes Subnetz). Mit einer Adresse aus einem fremden Subnetz erreicht der PC weder Gateway noch Drucker. Im Firmennetz verteilt der Router per DHCP passende Adressen.',
      'Lösung: netsh interface ip set address name="Ethernet" source=dhcp  – danach mit „ipconfig“ und „ping <Router-IP>“ prüfen. Ursache: „Falsche statische IP-Adresse“.',
    ],
    learn: {
      topic: 'Statisch vs. DHCP',
      text: 'Arbeitsplätze erhalten ihre Adresse normalerweise per DHCP. Statische Adressen sind Servern, Druckern und Netzwerkgeräten vorbehalten – und werden in einer IP-Adressliste dokumentiert, damit es keine Konflikte gibt.',
    },
    setupRemote: (c, rnd) => {
      const r = baseRemote(c, rnd, { server: false });
      r.nic = { dhcp: false, ip: `192.168.1.${30 + Math.floor(rnd() * 40)}`, mask: '255.255.255.0', gateway: '192.168.1.1', dns: ['192.168.1.1'], linkUp: true };
      return r;
    },
    isSolved: (r) => nicHealthy(r),
  },
  {
    id: 'net-apipa',
    kind: 'remote',
    difficulty: 'einfach',
    priority: 'hoch',
    weight: 3,
    minLevel: 1,
    title: () => 'Internet weg nach Stromausfall',
    description: (c) => `${c.contact.split(' (')[0]}: „Heute Morgen war kurz der Strom weg. Seitdem meldet ein PC ‚Kein Internet‘. Der Router blinkt inzwischen wieder ganz normal.“`,
    reward: { money: 110, xp: 50, reputation: 2 },
    tasks: REMOTE_TASKS,
    causes: [
      { id: 'dhcp', label: 'Keine DHCP-Adresse bezogen (APIPA 169.254.x.x)' },
      { id: 'static', label: 'Falsche statische IP-Adresse' },
      { id: 'dns', label: 'Falscher DNS-Server' },
      { id: 'virus', label: 'Schadsoftware' },
    ],
    correctCause: 'dhcp',
    hints: [
      'Prüfe mit „ipconfig“, welche Adresse der PC gerade hat.',
      'Eine Adresse aus 169.254.0.0/16 (APIPA) vergibt sich Windows selbst, wenn kein DHCP-Server antwortet – hier, weil der Router beim Start des PCs noch nicht bereit war. Inzwischen läuft der Router wieder: Die Adresse muss nur neu angefordert werden.',
      'Lösung: ipconfig /renew  – danach mit „ping 8.8.8.8“ prüfen. Ursache: „Keine DHCP-Adresse bezogen (APIPA)“.',
    ],
    learn: {
      topic: 'APIPA',
      text: 'Automatic Private IP Addressing vergibt Adressen aus 169.254.0.0/16, wenn kein DHCP-Server erreichbar ist. Damit klappt nur Kommunikation mit anderen APIPA-Geräten – ein klarer Hinweis auf ein DHCP- oder Verbindungsproblem.',
    },
    setupRemote: (c, rnd) => {
      const r = baseRemote(c, rnd, { server: false });
      r.nic = { dhcp: true, ip: `169.254.${10 + Math.floor(rnd() * 200)}.${2 + Math.floor(rnd() * 250)}`, mask: '255.255.0.0', gateway: '', dns: [], linkUp: true };
      return r;
    },
    isSolved: (r) => nicHealthy(r),
  },
  {
    id: 'dns-wrong',
    kind: 'remote',
    difficulty: 'mittel',
    priority: 'normal',
    weight: 3,
    minLevel: 1,
    title: () => 'Laufwerk S: und Server nicht erreichbar',
    description: (c, r) =>
      r?.nic.dns[0] === '8.8.8.8'
        ? `${c.contact.split(' (')[0]}: „Bei einer Mitarbeiterin ist das Laufwerk S: auf dem Server weg und das Intranet lädt nicht. Internetseiten funktionieren seltsamerweise. Ein Bekannter hat ihr ‚schnelleres Internet‘ eingerichtet.“`
        : `${c.contact.split(' (')[0]}: „Bei einer Mitarbeiterin öffnen sich keine Internetseiten mehr und das Laufwerk S: auf dem Server ist weg. Komischerweise funktioniert die Videokonferenz-App, die eine IP-Adresse nutzt.“`,
    reward: { money: 150, xp: 80, reputation: 3 },
    tasks: REMOTE_TASKS,
    causes: [
      { id: 'dns', label: 'Falscher DNS-Server eingetragen' },
      { id: 'static', label: 'Falsche IP-Adresse' },
      { id: 'server', label: 'Dateiserver ausgefallen' },
      { id: 'firewall', label: 'Firewall blockiert den Browser' },
    ],
    correctCause: 'dns',
    hints: [
      'Vergleiche „ping“ auf eine IP-Adresse mit „ping“ auf einen Namen – und nutze „nslookup“.',
      'Wenn IP-Adressen erreichbar sind, Namen aber nicht aufgelöst werden, liegt das Problem bei DNS. Prüfe mit „ipconfig /all“, welcher DNS-Server eingetragen ist. In einer Windows-Domäne muss der Domain Controller als DNS-Server eingetragen sein, sonst sind auch interne Namen wie dc01 nicht auflösbar – ein öffentlicher DNS wie 8.8.8.8 kennt sie nicht.',
      'Lösung: netsh interface ip set dns name="Ethernet" static <IP von dc01>  – oder auf DHCP umstellen: netsh interface ip set dns name="Ethernet" source=dhcp. Danach „nslookup dc01“. Ursache: „Falscher DNS-Server“.',
    ],
    learn: {
      topic: 'DNS in der Domäne',
      text: 'Domänen-Clients müssen den Domain Controller als DNS-Server verwenden: Er kennt die interne Zone (z. B. dc01.becker.local) und die SRV-Records für die Anmeldung. Internetnamen leitet er an externe DNS-Server weiter (Forwarder).',
    },
    setupRemote: (c, rnd) => {
      const r = baseRemote(c, rnd, { server: true });
      r.nic.dns = [rnd() < 0.5 ? `${r.net}.99` : '8.8.8.8'];
      r.nic.dhcp = false;
      return r;
    },
    isSolved: (r) => nicHealthy(r) && r.nic.dns.length > 0 && r.nic.dns[0] === `${r.net}.10`,
  },
  {
    id: 'login-locked',
    kind: 'remote',
    difficulty: 'einfach',
    priority: 'hoch',
    weight: 3,
    minLevel: 1,
    title: () => 'Benutzer kann sich nicht anmelden',
    description: (c) => `${c.contact.split(' (')[0]}: „Unsere Kollegin Frau Krämer kommt nicht mehr in ihren PC. Nach dem Urlaub hat sie wohl mehrmals ein altes Kennwort probiert. Jetzt kommt die Meldung ‚Das Konto ist gesperrt‘.“`,
    reward: { money: 75, xp: 45, reputation: 2 },
    tasks: REMOTE_TASKS,
    causes: [
      { id: 'locked', label: 'Konto nach Fehlversuchen gesperrt' },
      { id: 'disabled', label: 'Konto deaktiviert' },
      { id: 'network', label: 'PC hat kein Netzwerk' },
      { id: 'expired', label: 'Kennwort abgelaufen' },
    ],
    correctCause: 'locked',
    hints: [
      'Die Fernwartung verbindet dich mit dem Domain Controller. Dort kannst du das Benutzerkonto prüfen: Get-ADUser kraemer -Properties *',
      'Nach zu vielen Fehlversuchen sperrt die Kontosperrungsrichtlinie das Konto für eine gewisse Zeit (Schutz vor Passwort-Raten). Ein Administrator kann die Sperre sofort aufheben.',
      'Lösung: Unlock-ADAccount -Identity kraemer  – danach mit Get-ADUser prüfen (LockedOut : False). Ursache: „Konto nach Fehlversuchen gesperrt“.',
    ],
    learn: {
      topic: 'Kontosperrung',
      text: 'Eine Kontosperrungsrichtlinie (z. B. 10 Fehlversuche → 15 Minuten Sperre) erschwert Brute-Force-Angriffe. Vor dem Entsperren sollte geprüft werden, ob die Fehlversuche wirklich vom Mitarbeiter stammen.',
    },
    setupRemote: (c, rnd) => {
      const r = baseRemote(c, rnd, { server: true, host: 'DC01', user: 'administrator' });
      r.account = { name: 'kraemer', locked: true, enabled: true, pwExpired: false };
      return r;
    },
    isSolved: (r) => !!r.account && !r.account.locked && r.account.enabled && !r.account.pwExpired,
  },
  {
    id: 'login-expired',
    kind: 'remote',
    difficulty: 'einfach',
    priority: 'normal',
    weight: 2,
    minLevel: 1,
    title: () => 'Anmeldung schlägt fehl: Kennwort abgelaufen',
    description: (c) => `${c.contact.split(' (')[0]}: „Herr Sommer arbeitet im Homeoffice. Er bekommt bei der Anmeldung nur ‚Ihr Kennwort ist abgelaufen‘ und kann es dort nicht ändern. Bitte setzen Sie ihm ein neues Kennwort, er ändert es dann selbst.“`,
    reward: { money: 75, xp: 45, reputation: 2 },
    tasks: REMOTE_TASKS,
    causes: [
      { id: 'expired', label: 'Kennwort abgelaufen' },
      { id: 'locked', label: 'Konto gesperrt' },
      { id: 'disabled', label: 'Konto deaktiviert' },
      { id: 'vpn', label: 'VPN-Verbindung gestört' },
    ],
    correctCause: 'expired',
    hints: [
      'Prüfe das Konto auf dem Domain Controller mit Get-ADUser sommer -Properties *',
      'Kennwörter laufen nach der in der Gruppenrichtlinie festgelegten Zeit ab. Ein Administrator kann ein neues Startkennwort setzen. Es muss die Komplexitätsregeln erfüllen (mindestens 8 Zeichen, Groß-/Kleinbuchstaben, Ziffern oder Sonderzeichen).',
      'Lösung: net user sommer Start2026! /domain  – danach Get-ADUser sommer -Properties * (PasswordExpired : False). Ursache: „Kennwort abgelaufen“.',
    ],
    learn: {
      topic: 'Kennwortrichtlinien',
      text: 'Das BSI empfiehlt heute lange Passphrasen und Mehr-Faktor-Authentisierung statt erzwungener regelmäßiger Kennwortwechsel. In vielen Firmen sind Ablaufzeiten aber noch üblich.',
    },
    setupRemote: (c, rnd) => {
      const r = baseRemote(c, rnd, { server: true, host: 'DC01', user: 'administrator' });
      r.account = { name: 'sommer', locked: false, enabled: true, pwExpired: true };
      return r;
    },
    isSolved: (r) => !!r.account && !r.account.locked && r.account.enabled && !r.account.pwExpired,
  },
  {
    id: 'printer-spooler',
    kind: 'remote',
    difficulty: 'einfach',
    priority: 'normal',
    weight: 3,
    minLevel: 1,
    title: () => 'Drucker druckt nicht mehr',
    description: (c) => `${c.contact.split(' (')[0]}: „Unser Drucker druckt nichts mehr. Neue Druckaufträge bleiben in der Warteschlange hängen. Den Drucker haben wir schon aus- und eingeschaltet – hat nichts gebracht.“`,
    reward: { money: 90, xp: 45, reputation: 2 },
    tasks: REMOTE_TASKS,
    causes: [
      { id: 'spooler', label: 'Hängender Druckauftrag / Druckwarteschlange blockiert' },
      { id: 'toner', label: 'Toner leer' },
      { id: 'ip', label: 'Drucker hat eine neue IP-Adresse' },
      { id: 'driver', label: 'Druckertreiber fehlt' },
    ],
    correctCause: 'spooler',
    hints: [
      'Ist der Drucker im Netz erreichbar? Und was steht in der Warteschlange? (Get-Printer, Get-PrintJob)',
      'Ein fehlerhafter Druckauftrag kann die gesamte Warteschlange blockieren – auch nach einem Neustart des Druckers, denn die Warteschlange liegt auf dem PC (Druckwarteschlangendienst „Spooler“). Ein Neustart des Dienstes leert hängende Aufträge.',
      'Lösung: Restart-Service Spooler  (oder net stop spooler und danach net start spooler). Danach Get-PrintJob prüfen. Ursache: „Hängender Druckauftrag“.',
    ],
    learn: {
      topic: 'Druckwarteschlange',
      text: 'Der Spooler nimmt Druckaufträge entgegen, speichert sie zwischen (C:\\Windows\\System32\\spool\\PRINTERS) und schickt sie an den Drucker. Hängt ein Auftrag, blockiert er alle folgenden.',
    },
    setupRemote: (c, rnd) => {
      const r = baseRemote(c, rnd, { server: false });
      r.printer = { name: `${c.name.split(' ')[0]}-MFP`, ip: `${r.net}.30`, spoolerStuck: true, jobs: ['Rechnung_Oktober.pdf – Fehler – Wird gedruckt', 'Angebot_Mueller.docx – Angehalten', 'Briefkopf.pdf – Angehalten'] };
      return r;
    },
    isSolved: (r) => !!r.printer && !r.printer.spoolerStuck,
  },

  // ================================================================ Netzwerkprojekte
  {
    id: 'lab-praxis',
    kind: 'lab',
    difficulty: 'schwer',
    priority: 'hoch',
    weight: 1,
    minLevel: 2,
    title: () => 'Patienten-WLAN vom Praxisnetz trennen',
    description: (c) => `${c.contact.split(' (')[0]}: „Unser Datenschutzbeauftragter sagt, das Patienten-WLAN im Wartezimmer dürfe nicht im selben Netz wie unser Röntgen-Server hängen. Können Sie das umbauen, ohne dass unsere Praxis-PCs gestört werden?“`,
    reward: { money: 420, xp: 140, reputation: 5 },
    tasks: LAB_TASKS,
    hints: ['Öffne das Projekt im Netzwerk-Labor (Laptop auf dem Labortisch).', 'Der Switch-Port des Access Points gehört in ein eigenes VLAN.', 'Lösung: Praxis-Switch, Port Gi1/0/4 → Access, VLAN 30.'],
    learn: { topic: 'Netzsegmentierung', text: 'Segmentierung begrenzt, was ein kompromittiertes Gerät erreichen kann. Gäste-, IoT- und Medizintechnik-Netze gehören in getrennte VLANs mit Firewall-Regeln dazwischen.' },
    labTask: 'proj-praxis',
  },
  {
    id: 'lab-fahrschule',
    kind: 'lab',
    difficulty: 'mittel',
    priority: 'normal',
    weight: 1,
    minLevel: 1,
    title: () => 'Neues Büronetz einrichten',
    description: (c) => `${c.contact.split(' (')[0]}: „Wir ziehen in neue Räume. Router, Switch, zwei PCs und unser Drucker stehen schon da – bitte richten Sie das Netzwerk mit Internetzugang ein. Die Zugangsdaten vom Provider liegen bei.“`,
    reward: { money: 380, xp: 120, reputation: 4 },
    tasks: LAB_TASKS,
    hints: ['Öffne das Projekt im Netzwerk-Labor und arbeite die Anforderungen der Reihe nach ab.', 'Verkabeln, LAN-Schnittstelle + DHCP, WAN-Schnittstelle + NAT, Default-Route, Drucker statisch.', 'Lösung: siehe Hilfestufe 3 im Labor.'],
    learn: { topic: 'Inbetriebnahme', text: 'Zur Inbetriebnahme gehört neben der Konfiguration ein dokumentierter Abnahmetest: Internet, Druck, interne Dienste – am besten mit Protokoll für den Kunden.' },
    labTask: 'proj-fahrschule',
  },

  // ================================================================ Serveraufträge
  {
    id: 'srv-personal',
    kind: 'server',
    difficulty: 'mittel',
    priority: 'hoch',
    weight: 2,
    minLevel: 1,
    title: () => 'Neue Mitarbeiterin, Kollege ausgeschieden',
    description: (c) => `${c.contact.split(' (')[0]}: „Frau Hoffmann fängt morgen bei uns an und braucht Zugriff auf die Mandantenakten. Herr Richter hat uns verlassen – er darf auf keinen Fall mehr an die Daten kommen. Seine Dateien brauchen wir aber noch.“`,
    reward: { money: 260, xp: 120, reputation: 4 },
    tasks: SRV_TASKS,
    hints: ['Öffne den Auftrag im Server-Manager (Reiter „Kundenauftrag“).', 'Neues Konto über die richtige Gruppe berechtigen, altes Konto deaktivieren.', 'Lösung: siehe Hilfestufe 3 im Server-Manager.'],
    learn: { topic: 'Benutzerverwaltung', text: 'Rechte gehören an Gruppen, nicht an Personen. Beim Austritt wird das Konto sofort deaktiviert – gelöscht wird erst, wenn Daten und Postfach übergeben sind.' },
    srvTask: 'sproj-steuer',
  },
  {
    id: 'srv-backup',
    kind: 'server',
    difficulty: 'mittel',
    priority: 'normal',
    weight: 2,
    minLevel: 1,
    title: () => 'Datensicherung einrichten',
    description: (c) => `${c.contact.split(' (')[0]}: „Nach dem Ransomware-Angriff beim Nachbarn sind wir nervös. Wir haben ein NAS und ein Cloud-Konto gekauft, aber noch nichts eingerichtet. Bitte sichern Sie unsere Akten richtig – und zeigen Sie uns, dass die Wiederherstellung funktioniert.“`,
    reward: { money: 340, xp: 110, reputation: 5 },
    tasks: SRV_TASKS,
    hints: ['Öffne den Auftrag im Server-Manager → Datensicherung.', 'Zwei Aufträge (NAS und Cloud), beide ausführen, dann Wiederherstellung testen.', 'Lösung: siehe Hilfestufe 3 im Server-Manager.'],
    learn: { topic: 'Datensicherung', text: 'Erst eine erfolgreich getestete Wiederherstellung beweist, dass ein Backup funktioniert. Die 3-2-1-Regel schützt vor Hardwaredefekt, Brand und Verschlüsselungstrojanern.' },
    srvTask: 'sproj-backup',
  },
  {
    id: 'srv-web',
    kind: 'server',
    difficulty: 'schwer',
    priority: 'kritisch',
    weight: 1,
    minLevel: 2,
    title: () => 'Website seit heute früh offline',
    description: (c) => `${c.contact.split(' (')[0]}: „Unsere Website ist nicht erreichbar, Kunden rufen schon an! Der Server ist ein Linux-Rechner bei uns im Keller. Bitte schnell!“`,
    reward: { money: 380, xp: 130, reputation: 5 },
    tasks: SRV_TASKS,
    hints: ['Öffne den Auftrag im Server-Manager → Linux-Konsole.', 'systemctl status nginx, journalctl -u nginx, df -h.', 'Lösung: siehe Hilfestufe 3 im Server-Manager.'],
    learn: { topic: 'Linux-Störungen', text: 'Bei Ausfällen erst Fakten sammeln (Status, Logs, Ressourcen), dann gezielt beheben. Danach Prävention: Log-Rotation, Monitoring mit Schwellwerten.' },
    srvTask: 'sproj-web',
  },

  // ================================================================ Sicherheitsprojekte (mehrstufig)
  {
    id: 'sec-praxis',
    kind: 'server',
    difficulty: 'schwer',
    priority: 'normal',
    weight: 1,
    minLevel: 3,
    slaHours: 96,
    title: () => 'IT-Sicherheitskonzept umsetzen',
    description: (c) => `${c.contact.split(' (')[0]}: „Unsere Versicherung und die Kassenärztliche Vereinigung wollen einen Nachweis über unsere IT-Sicherheit. Bitte machen Sie eine Bestandsaufnahme und setzen Sie alles Nötige um – gern in Etappen.“`,
    reward: { money: 1600, xp: 220, reputation: 6 },
    tasks: ['Bestandsaufnahme (Audit)', 'Zugänge absichern', 'Perimeter & Updates', 'Daten, Schulung & Abnahme'],
    hints: ['Öffne den Auftrag im Server-Manager (Kundenauftrag). Die Phasen werden einzeln bezahlt.', 'Arbeite im Modul „Sicherheit“ und in den Gruppenrichtlinien/Datensicherung.', 'Lösung: siehe Hilfestufe 3 im Server-Manager.'],
    learn: { topic: 'Projektgeschäft', text: 'Größere Projekte werden in Meilensteine gegliedert und mit Abschlägen abgerechnet. Das senkt das Risiko für beide Seiten und sichert die Liquidität.' },
    srvTask: 'sproj-sec-praxis',
  },
  {
    id: 'sec-ransom',
    kind: 'server',
    difficulty: 'schwer',
    priority: 'kritisch',
    weight: 1,
    minLevel: 2,
    slaHours: 8,
    title: () => 'NOTFALL: Alle Akten verschlüsselt',
    description: (c) => `${c.contact.split(' (')[0]}: „Hilfe! Auf allen Ordnern steht, wir sollen Bitcoin bezahlen, sonst sind die Daten weg. Niemand kann mehr arbeiten. Was sollen wir tun?“`,
    reward: { money: 1300, xp: 200, reputation: 7 },
    tasks: ['Eindämmen', 'Wiederherstellen', 'Nachbereiten', 'Abrechnen'],
    hints: ['Öffne den Auftrag im Server-Manager → Sicherheit.', 'Isolieren, Konto sichern, wiederherstellen, neu aufsetzen, melden, Schutz verbessern.', 'Lösung: siehe Hilfestufe 3 im Server-Manager.'],
    learn: { topic: 'Ransomware-Notfall', text: 'Kein Lösegeld zahlen, Systeme isolieren statt ausschalten (Beweise im Arbeitsspeicher), Polizei (ZAC) und Datenschutzbehörde einbinden, aus sauberen Sicherungen wiederherstellen.' },
    srvTask: 'sproj-sec-ransom',
  },
  {
    id: 'sec-web',
    kind: 'server',
    difficulty: 'schwer',
    priority: 'hoch',
    weight: 1,
    minLevel: 2,
    slaHours: 24,
    title: () => 'Server greift andere an – Abmahnung vom Hoster',
    description: (c) => `${c.contact.split(' (')[0]}: „Unser Hoster schreibt, unser Server verschicke Angriffe und schürfe Kryptowährung. Er droht, ihn abzuschalten. Können Sie das bereinigen?“`,
    reward: { money: 1100, xp: 210, reputation: 6 },
    tasks: ['Bereinigen', 'Härten', 'Patchen', 'Abrechnen'],
    hints: ['Öffne den Auftrag im Server-Manager → Linux-Konsole.', 'top, crontab, auth.log – dann härten und patchen.', 'Lösung: siehe Hilfestufe 3 im Server-Manager.'],
    learn: { topic: 'Kompromittierung', text: 'Nach einem Einbruch zuerst die Persistenz entfernen, dann die Eintrittslücke schließen. Bei Root-Zugriff des Angreifers ist eine Neuinstallation die sicherste Lösung.' },
    srvTask: 'sproj-sec-web',
  },

  // ================================================================ PC-Bau
  {
    id: 'build-office',
    kind: 'build',
    difficulty: 'mittel',
    priority: 'normal',
    weight: 2,
    minLevel: 1,
    title: () => 'Neuer Büro-PC benötigt',
    description: (c) => `${c.contact.split(' (')[0]}: „Wir brauchen einen zuverlässigen Büro-PC für eine neue Mitarbeiterin: schnell starten, genug Arbeitsspeicher für viele Tabs und Office. Eine Grafikkarte brauchen wir nicht.“`,
    reward: { money: 1150, xp: 110, reputation: 4 },
    tasks: BUILD_TASKS,
    hints: [
      'Lies die Anforderungen genau: Arbeitsspeicher, SSD als Systemlaufwerk und die Mindestnote im Funktionstest.',
      'Ohne Grafikkarte braucht die CPU eine integrierte Grafik (kein „F“-Modell). 16 GB RAM als 2 × 8 GB oder 2 × 16 GB im Dual-Channel. Für die Note „gut“ höchstens eine Warnung im Funktionstest: XMP/EXPO aktivieren, RAM in A2/B2, einen Gehäuselüfter einbauen.',
      'Lösung: z. B. Midi-Tower, B650M Pro, Vortex R5 7600, Standardkühler, 2 × DDR5-5600 16 GB, NVMe-SSD, 450-W-Netzteil, 1 Lüfter. BIOS: UEFI, TPM, Secure Boot, EXPO an. Danach im Ticket „Ausliefern“.',
    ],
    learn: {
      topic: 'Bedarfsanalyse',
      text: 'Vor jedem Hardware-Angebot steht die Bedarfsanalyse: Wofür wird das Gerät genutzt? Ein Büro-PC braucht keine teure Grafikkarte, profitiert aber stark von SSD und ausreichend RAM. Das spart dem Kunden Geld und macht dein Angebot glaubwürdig.',
    },
    requirements: { minRamGb: 16, ssd: true, minGrade: 'gut', needsGpu: false },
  },
  {
    id: 'build-cad',
    kind: 'build',
    difficulty: 'schwer',
    priority: 'normal',
    weight: 1,
    minLevel: 3,
    title: () => 'CAD-Workstation gesucht',
    description: (c) => `${c.contact.split(' (')[0]}: „Für unsere 3D-Planung brauchen wir eine Workstation mit leistungsstarker Grafikkarte und mindestens 32 GB RAM. Sie muss auch unter Dauerlast stabil laufen.“`,
    reward: { money: 2150, xp: 180, reputation: 5 },
    tasks: BUILD_TASKS,
    hints: [
      'Grafikkarte, mindestens 32 GB RAM und ein Funktionstest ohne Fehler – Kühlung und Netzteil müssen zur Leistung passen.',
      'Eine starke CPU (z. B. 142 W Abwärme) braucht einen Tower-Kühler. Grafikkarte + CPU erhöhen den Strombedarf: Das Netzteil braucht 30 % Reserve. Lange Grafikkarten passen nur in den Midi-Tower.',
      'Lösung: z. B. Midi-Tower, B650M Pro, Vortex R7 7700X, Tower-Kühler, 2 × DDR5 16 GB in A2/B2, NVMe-SSD, GX 4070, 650-W-Netzteil, 2 Lüfter, EXPO an.',
    ],
    learn: {
      topic: 'Workstations',
      text: 'Workstations für CAD/3D brauchen eine leistungsfähige GPU, viel RAM und eine gute Kühlung für Dauerlast. In professionellen Umgebungen kommen oft zertifizierte Grafikkarten und ECC-Speicher zum Einsatz.',
    },
    requirements: { minRamGb: 32, ssd: true, minGrade: 'gut', needsGpu: true },
  },
];

// ---------------------------------------------------------------- Außendienst (Phase 13B)
const pick = <T>(rnd: () => number, list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
SCENARIOS.push(
  {
    id: 'os-netzstoerung',
    kind: 'onsite',
    difficulty: 'mittel',
    priority: 'hoch',
    weight: 2,
    minLevel: 2,
    title: (c) => `Netzwerkstörung bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Mehrere Arbeitsplätze erreichen weder den Server noch das Internet. Bitte kommen Sie vorbei.“`,
    reward: { money: 280, xp: 80, reputation: 3 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    causes: [
      { id: 'config', label: 'Fehlkonfiguration im Netzwerk (Adressierung/VLAN/Dienste)' },
      { id: 'cable', label: 'Defektes Patchkabel' },
      { id: 'hardware', label: 'Netzwerkgerät defekt' },
      { id: 'user', label: 'Bedienfehler beim Kunden' },
    ],
    correctCause: 'config',
    hints: ['Am Netzwerkschrank öffnest du die Konfiguration im Netzwerk-Labor.', 'Prüfe Adressen, Subnetzmasken und Gateways aller betroffenen Geräte.', 'Ein Verbindungstest zeigt, welche Geräte sich nicht erreichen.'],
    learn: { topic: 'Vor-Ort-Einsatz', text: 'Vor dem Einsatz Material und Werkzeug prüfen (Checkliste), beim Kunden zuerst das Problem aufnehmen, dann strukturiert eingrenzen. Arbeitszeit, Material und Ergebnis werden im Servicebericht dokumentiert und vom Kunden bestätigt.' },
    onsite: () => ({ work: 'lab', station: 'netzschrank', labTask: 'ex-subnetz', tools: ['tool-cabletester', 'tool-laptop'], parts: ['net-patch'], minutes: 60 }),
  },
  {
    id: 'os-router-switch',
    kind: 'onsite',
    difficulty: 'schwer',
    priority: 'normal',
    weight: 2,
    minLevel: 2,
    title: (c) => `Router- und Switchkonfiguration bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Wir möchten Gäste- und Firmennetz trennen. Der neue Switch liegt schon bereit – bringen Sie bitte einen mit, falls unserer nicht reicht.“`,
    reward: { money: 360, xp: 100, reputation: 3 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    causes: [
      { id: 'config', label: 'Fehlkonfiguration im Netzwerk (Adressierung/VLAN/Dienste)' },
      { id: 'cable', label: 'Defektes Patchkabel' },
      { id: 'hardware', label: 'Netzwerkgerät defekt' },
      { id: 'user', label: 'Bedienfehler beim Kunden' },
    ],
    correctCause: 'config',
    hints: ['Für die Konfiguration brauchst du Konsolenkabel und Service-Notebook.', 'VLANs trennen Netze auf demselben Switch; zwischen VLANs vermittelt nur ein Router.', 'Teste nach jeder Änderung die Verbindungen.'],
    learn: { topic: 'Netzsegmentierung', text: 'VLANs (IEEE 802.1Q) trennen logische Netze auf gemeinsamer Hardware. Geräte, Ports und Adressbereiche werden vorher geplant und dokumentiert.' },
    onsite: (rnd) => ({ work: 'lab', station: 'netzschrank', labTask: pick(rnd, ['ex-vlan', 'ex-intervlan']), tools: ['tool-console', 'tool-laptop'], parts: ['net-sw8'], minutes: 90 }),
  },
  {
    id: 'os-wlan',
    kind: 'onsite',
    difficulty: 'mittel',
    priority: 'normal',
    weight: 2,
    minLevel: 2,
    title: (c) => `WLAN-Probleme bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Im hinteren Bereich gibt es kein WLAN, und neue Geräte bekommen keine Adresse.“`,
    reward: { money: 300, xp: 85, reputation: 3 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    causes: [
      { id: 'config', label: 'Fehlkonfiguration im Netzwerk (Adressierung/VLAN/Dienste)' },
      { id: 'cable', label: 'Defektes Patchkabel' },
      { id: 'hardware', label: 'Netzwerkgerät defekt' },
      { id: 'user', label: 'Bedienfehler beim Kunden' },
    ],
    correctCause: 'config',
    hints: ['Ein zusätzlicher Access Point verbessert die Abdeckung – nimm einen mit.', 'Ohne DHCP-Server bekommen neue Geräte keine Adresse.', 'Prüfe Bereich, Gateway und DNS im DHCP-Server.'],
    learn: { topic: 'WLAN-Ausleuchtung', text: 'Access Points werden so verteilt, dass sich die Funkzellen leicht überlappen. Adressen verteilt ein DHCP-Server; dessen Bereich muss zum Netz passen.' },
    onsite: () => ({ work: 'lab', station: 'accesspoint', labTask: 'ex-dhcp', tools: ['tool-laptop'], parts: ['net-ap6'], minutes: 60 }),
  },
  {
    id: 'os-server',
    kind: 'onsite',
    difficulty: 'schwer',
    priority: 'hoch',
    weight: 2,
    minLevel: 3,
    title: (c) => `Serverprobleme bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Unser Server macht seit heute Morgen Ärger. Fernzugriff klappt nicht – bitte vor Ort nachsehen.“`,
    reward: { money: 380, xp: 110, reputation: 4 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    causes: [
      { id: 'config', label: 'Fehlkonfiguration im Serverdienst' },
      { id: 'hardware', label: 'Hardwaredefekt am Server' },
      { id: 'malware', label: 'Schadsoftware' },
      { id: 'user', label: 'Bedienfehler beim Kunden' },
    ],
    correctCause: 'config',
    hints: ['Am Server öffnest du den Server-Manager mit dem Kundensystem.', 'Lies zuerst die Anforderungen in der Aufgabenleiste.', 'Prüfe Dienste und Einstellungen Schritt für Schritt.'],
    learn: { topic: 'Server vor Ort', text: 'Ist kein Fernzugriff möglich, wird vor Ort an der Konsole gearbeitet. Änderungen werden dokumentiert, damit der Kunde und Kollegen sie nachvollziehen können.' },
    onsite: (rnd) => ({ work: 'server', station: 'server', srvTask: pick(rnd, ['srv-dhcp', 'srv-dns', 'srv-backup']), tools: ['tool-laptop', 'tool-console'], parts: [], minutes: 90 }),
  },
  {
    id: 'os-drucker',
    kind: 'onsite',
    difficulty: 'einfach',
    priority: 'normal',
    weight: 2,
    minLevel: 2,
    title: (c) => `Druckerinstallation bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Unser Drucker wurde umgestellt und jetzt druckt keiner mehr. Bitte richten Sie ihn wieder ein.“`,
    reward: { money: 180, xp: 50, reputation: 2 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    hints: ['Prüfe zuerst, ob der Drucker im Netz erreichbar ist.', 'Vergleiche den eingerichteten Anschluss mit der aktuellen Adresse des Druckers.', 'Eine Testseite bestätigt die Lösung.'],
    learn: { topic: 'Netzwerkdrucker', text: 'Netzwerkdrucker werden über einen Standard-TCP/IP-Anschluss mit fester oder reservierter Adresse eingerichtet. WSD-Anschlüsse können nach Adressänderungen „offline“ melden.' },
    onsite: (rnd) => ({ work: 'device', station: 'drucker', deviceType: 'printer', fault: pick(rnd, ['offline', 'network'] as const), tools: ['tool-laptop'], parts: [], minutes: 45 }),
  },
  {
    id: 'os-arbeitsplatz',
    kind: 'onsite',
    difficulty: 'mittel',
    priority: 'normal',
    weight: 2,
    minLevel: 2,
    title: (c) => `PC-Arbeitsplatz einrichten bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Für unsere neue Mitarbeiterin brauchen wir einen fertigen Arbeitsplatz – Monitor, Tastatur und Maus bitte mitbringen. Der PC ist da, aber Ton und zweiter Monitor gehen nicht.“`,
    reward: { money: 260, xp: 70, reputation: 3 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    hints: ['Bring Monitor sowie Tastatur und Maus aus dem Lager mit.', 'Prüfe im Geräte-Manager, ob Treiber fehlen.', 'Teste danach Ton und beide Monitore.'],
    learn: { topic: 'Arbeitsplatz einrichten', text: 'Zur Einrichtung gehören Hardware aufstellen und anschließen, Treiber und Updates, Benutzerkonto, Drucker und Netzlaufwerke – und eine kurze Einweisung des Benutzers.' },
    onsite: () => ({ work: 'device', station: 'arbeitsplatz', deviceType: 'desktop', fault: 'driver', tools: ['tool-kit', 'tool-laptop'], parts: ['acc-monitor24', 'acc-kbm'], minutes: 90 }),
  },
  {
    id: 'os-hardware',
    kind: 'onsite',
    difficulty: 'mittel',
    priority: 'hoch',
    weight: 2,
    minLevel: 2,
    title: (c) => `Hardwareaustausch bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Der PC am Empfang ist ausgefallen. Wir brauchen ihn dringend – bitte bringen Sie gleich passende Ersatzteile mit.“`,
    reward: { money: 220, xp: 65, reputation: 3 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    hints: ['Typische Ursachen: Netzteil, Arbeitsspeicher, SSD. Nimm die passenden Teile mit.', 'Ein Netzteiltester zeigt schnell, ob Spannung anliegt.', 'Nur das defekte Teil tauschen – unnötige Teile werden nicht berechnet.'],
    learn: { topic: 'Ersatzteilmanagement', text: 'Für Vor-Ort-Einsätze nimmt der Techniker die wahrscheinlichsten Ersatzteile mit. Nicht benötigte Teile gehen zurück ins Lager.' },
    onsite: (rnd) => ({ work: 'device', station: 'arbeitsplatz', deviceType: 'desktop', fault: pick(rnd, ['psu', 'ram', 'ssd'] as const), tools: ['tool-kit'], parts: [], minutes: 60 }),
  },
  {
    id: 'os-diagnose',
    kind: 'onsite',
    difficulty: 'schwer',
    priority: 'normal',
    weight: 2,
    minLevel: 3,
    title: (c) => `Vor-Ort-Fehlerdiagnose bei ${c.name}`,
    description: (c) => `${c.contact.split(' (')[0]}: „Das Notebook unserer Chefin spinnt – mal stürzt es ab, mal geht das WLAN nicht. Bitte sehen Sie es sich vor Ort an.“`,
    reward: { money: 240, xp: 80, reputation: 3 },
    tasks: ['Werkzeug und Material ins Fahrzeug laden', 'Zum Kunden fahren', 'Problem vor Ort beheben', 'Abschlussbericht vom Kunden bestätigen lassen'],
    hints: ['Die Ursache ist vorher unbekannt – nimm Werkzeug und die häufigsten Notebook-Ersatzteile mit.', 'Kombiniere mehrere Prüfschritte, bevor du entscheidest.', 'Gleiche Symptome können verschiedene Ursachen haben.'],
    learn: { topic: 'Fehlerdiagnose', text: 'Bei unklaren Fehlern hilft das Ausschlussverfahren: Hypothesen bilden, gezielt testen, eine nach der anderen ausschließen.' },
    onsite: (rnd) => ({ work: 'device', station: 'arbeitsplatz', deviceType: 'laptop', fault: pick(rnd, ['ram', 'ssd', 'overheat', 'driver', 'network'] as const), tools: ['tool-kit', 'tool-laptop'], parts: [], minutes: 75 }),
  },
);

export const scenarioById = (id: string): Scenario | undefined => SCENARIOS.find((s) => s.id === id);
