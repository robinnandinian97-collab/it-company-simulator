/**
 * Datenmodell der Server-Umgebung einer Firma (Windows-Domäne + Linux-Server).
 * Vollständig JSON-serialisierbar (Spielstand).
 */
export type Right = 'none' | 'read' | 'modify' | 'full';
export const RIGHT_LABEL: Record<Right, string> = { none: 'Kein Zugriff', read: 'Lesen', modify: 'Ändern', full: 'Vollzugriff' };
export const RIGHT_ORDER: Right[] = ['none', 'read', 'modify', 'full'];

export interface Ou {
  name: string;
  parent: string | null;
}

export interface AdUser {
  sam: string;
  name: string;
  ou: string;
  enabled: boolean;
  locked: boolean;
  mustChangePw: boolean;
  /** direkte Gruppenmitgliedschaften */
  groups: string[];
}

export interface AdGroup {
  name: string;
  description: string;
  /** Gruppen in dieser Gruppe (Verschachtelung) */
  nested: string[];
}

export interface Ace {
  principal: string;
  right: Right;
  deny: boolean;
}

export interface Share {
  name: string;
  server: string;
  path: string;
  sizeGb: number;
  sharePerms: Ace[];
  ntfs: Ace[];
  /** von Ransomware verschlüsselt */
  encrypted?: boolean;
}

export interface DnsRecord {
  name: string;
  type: 'A' | 'CNAME' | 'MX';
  value: string;
}

export interface DnsZone {
  name: string;
  records: DnsRecord[];
}

export interface DhcpScope {
  id: string;
  name: string;
  network: string;
  mask: string;
  start: string;
  end: string;
  gateway: string;
  dns: string;
  leaseHours: number;
  active: boolean;
  exclusions: { start: string; end: string }[];
  /** aktuell vergebene Leases */
  leased: number;
  /** Anzahl Geräte mit fester Adresse im Netz (außerhalb DHCP), höchste belegte Adresse */
  staticUpTo: string;
}

export interface GpoSettings {
  screenLockMin?: number;
  usbBlocked?: boolean;
  pwMinLength?: number;
  lockoutThreshold?: number;
  driveMap?: string;
  firewallOn?: boolean;
}

export const GPO_SETTINGS: { key: keyof GpoSettings; label: string; kind: 'number' | 'bool' | 'text'; hint: string }[] = [
  { key: 'screenLockMin', label: 'Bildschirmsperre nach (Minuten)', kind: 'number', hint: 'Benutzerkonfiguration › Richtlinien › Administrative Vorlagen › Systemsteuerung › Anpassung' },
  { key: 'usbBlocked', label: 'Wechseldatenträger (USB) sperren', kind: 'bool', hint: 'Computerkonfiguration › Administrative Vorlagen › System › Wechselmedienzugriff' },
  { key: 'pwMinLength', label: 'Minimale Kennwortlänge', kind: 'number', hint: 'Kennwortrichtlinien – wirken nur in der Default Domain Policy' },
  { key: 'lockoutThreshold', label: 'Kontosperrungsschwelle (Fehlversuche)', kind: 'number', hint: 'Kontosperrungsrichtlinien' },
  { key: 'driveMap', label: 'Netzlaufwerk verbinden (z. B. S:=\\\\SRV-01\\Daten)', kind: 'text', hint: 'Benutzerkonfiguration › Einstellungen › Laufwerkszuordnungen' },
  { key: 'firewallOn', label: 'Windows-Firewall erzwingen', kind: 'bool', hint: 'Computerkonfiguration › Windows-Einstellungen › Sicherheitseinstellungen' },
];

export interface Gpo {
  id: string;
  name: string;
  enabled: boolean;
  /** verknüpft mit OU-Namen oder "@domain" */
  links: string[];
  settings: GpoSettings;
}

export interface ServerService {
  name: string;
  label: string;
  running: boolean;
  /** Ausfall = kritischer Alarm */
  critical: boolean;
}

export interface Server {
  name: string;
  os: 'windows' | 'linux';
  osLabel: string;
  roles: string[];
  ip: string;
  cores: number;
  ramGb: number;
  cpuLoad: number;
  ramUsedGb: number;
  disks: { name: string; sizeGb: number; usedGb: number; tempGb?: number }[];
  services: ServerService[];
}

export interface Vm {
  name: string;
  os: string;
  vcpu: number;
  ramGb: number;
  diskGb: number;
  running: boolean;
  checkpoints: string[];
}

export interface BackupTarget {
  name: string;
  capacityGb: number;
  usedGb: number;
  offsite: boolean;
}

export interface BackupJob {
  id: string;
  name: string;
  source: string;
  target: string;
  schedule: 'täglich' | 'wöchentlich';
  type: 'Vollsicherung' | 'inkrementell';
  retentionDays: number;
  enabled: boolean;
  lastRun?: number;
  lastResult?: 'ok' | 'fehler';
  lastMessage?: string;
  restoreTested?: boolean;
  /** letzte Sicherung enthält bereits verschlüsselte Daten */
  dirty?: boolean;
}

// ---------------------------------------------------------------- Linux
export interface VNode {
  path: string;
  dir: boolean;
  owner: string;
  group: string;
  /** Oktal, z. B. 755 */
  mode: number;
  sizeMb: number;
  content?: string;
}

export interface LinuxService {
  name: string;
  active: boolean;
  enabled: boolean;
  failReason?: string;
}

export interface LinuxState {
  files: VNode[];
  services: LinuxService[];
  users: { name: string; uid: number; groups: string[] }[];
  groups: string[];
  cwd: string;
  diskGb: number;
  /** belegter Platz außerhalb der modellierten Dateien */
  baseUsedGb: number;
  /** laufende Prozesse (zusätzlich zu den Diensten) */
  procs?: LinuxProc[];
  /** Crontabs je Benutzer */
  cron?: Record<string, string[]>;
  ufw?: { enabled: boolean; rules: string[] };
  packages?: string[];
  /** ausstehende Paket-Updates (davon sicherheitsrelevant) */
  upgrades?: { total: number; security: number };
  /** Inhalt der sshd_config beim letzten Neustart von ssh (wirksame Konfiguration) */
  sshdLoaded?: string;
}

export interface LinuxProc {
  pid: number;
  user: string;
  cpu: number;
  mem: number;
  cmd: string;
  /** Schadprozess (für die Auswertung) */
  malicious?: boolean;
}

export interface ServerEnv {
  company: string;
  domain: string;
  servers: Server[];
  ous: Ou[];
  users: AdUser[];
  groups: AdGroup[];
  dns: DnsZone[];
  dhcp: DhcpScope[];
  shares: Share[];
  gpos: Gpo[];
  hvHost: { name: string; cores: number; ramGb: number; reserveGb: number; storageGb: number } | null;
  vms: Vm[];
  backup: { targets: BackupTarget[]; jobs: BackupJob[] };
  linux: Record<string, LinuxState>;
  /** Sicherheitszustand (Phase 9) – fehlt in älteren Spielständen */
  sec?: import('./security').SecState;
}

// ---------------------------------------------------------------- Bausteine
export function stdOus(): Ou[] {
  return [
    { name: 'Firma', parent: null },
    { name: 'Mitarbeiter', parent: 'Firma' },
    { name: 'Buchhaltung', parent: 'Firma' },
    { name: 'Geschäftsführung', parent: 'Firma' },
    { name: 'IT-Admins', parent: 'Firma' },
    { name: 'Server', parent: 'Firma' },
  ];
}

export const user = (sam: string, name: string, ou: string, groups: string[] = []): AdUser => ({ sam, name, ou, enabled: true, locked: false, mustChangePw: false, groups });

export function winServer(name: string, ip: string, roles: string[], extra: Partial<Server> = {}): Server {
  return {
    name,
    os: 'windows',
    osLabel: 'Windows Server 2022 Standard',
    roles,
    ip,
    cores: 8,
    ramGb: 32,
    cpuLoad: 18,
    ramUsedGb: 12,
    disks: [
      { name: 'C:', sizeGb: 120, usedGb: 48, tempGb: 2 },
      { name: 'D:', sizeGb: 2000, usedGb: 640 },
    ],
    services: [
      { name: 'NTDS', label: 'Active Directory-Domänendienste', running: true, critical: roles.includes('AD DS') },
      { name: 'DNS', label: 'DNS-Server', running: true, critical: roles.includes('DNS') },
      { name: 'DHCPServer', label: 'DHCP-Server', running: true, critical: roles.includes('DHCP') },
      { name: 'LanmanServer', label: 'Server (Dateifreigaben)', running: true, critical: roles.includes('Datei') },
      { name: 'Spooler', label: 'Druckwarteschlange', running: true, critical: roles.includes('Druck') },
    ].filter((s) => s.critical || s.name === 'Spooler'),
    ...extra,
  };
}

export function linuxServer(name: string, ip: string, roles: string[]): Server {
  return { name, os: 'linux', osLabel: 'Ubuntu Server 24.04 LTS', roles, ip, cores: 4, ramGb: 16, cpuLoad: 6, ramUsedGb: 3, disks: [], services: [] };
}

/** Standard-Linux-Dateisystem eines Webservers */
export function linuxState(extraFiles: VNode[] = [], services?: LinuxService[]): LinuxState {
  const d = (path: string, owner = 'root', group = 'root', mode = 755): VNode => ({ path, dir: true, owner, group, mode, sizeMb: 0 });
  const f = (path: string, sizeMb: number, content = '', owner = 'root', group = 'root', mode = 644): VNode => ({ path, dir: false, owner, group, mode, sizeMb, content });
  return {
    files: [
      d('/'),
      d('/etc'),
      f('/etc/hostname', 0, 'lnx-01'),
      f('/etc/hosts', 0, '127.0.0.1 localhost\n192.168.10.20 lnx-01'),
      d('/etc/nginx'),
      f('/etc/nginx/nginx.conf', 0, 'user www-data;\nworker_processes auto;\nhttp {\n  server { listen 80; root /srv/www; }\n}'),
      d('/home'),
      d('/home/admin', 'admin', 'admin', 750),
      d('/srv'),
      d('/srv/www', 'root', 'root', 755),
      f('/srv/www/index.html', 0.01, '<h1>Willkommen</h1>', 'root', 'root', 644),
      d('/var'),
      d('/var/log'),
      f('/var/log/syslog', 120, 'Nov 17 08:00:01 lnx-01 CRON[812]: (root) CMD (backup.sh)'),
      d('/var/log/nginx', 'www-data', 'adm', 755),
      f('/var/log/nginx/access.log', 80, '192.168.10.50 - - [17/Nov/2026:08:12:44] "GET / HTTP/1.1" 200 612', 'www-data', 'adm', 640),
      d('/backup', 'root', 'root', 700),
      ...extraFiles,
    ],
    services: services ?? [
      { name: 'nginx', active: true, enabled: true },
      { name: 'ssh', active: true, enabled: true },
      { name: 'cron', active: true, enabled: true },
    ],
    users: [
      { name: 'root', uid: 0, groups: ['root'] },
      { name: 'admin', uid: 1000, groups: ['admin', 'sudo'] },
      { name: 'www-data', uid: 33, groups: ['www-data'] },
    ],
    groups: ['root', 'admin', 'sudo', 'www-data', 'adm'],
    cwd: '/home/admin',
    diskGb: 40,
    baseUsedGb: 9,
  };
}

/** Grundgerüst einer Domänen-Umgebung */
export function baseEnv(company: string, domain: string, net = '192.168.10'): ServerEnv {
  return {
    company,
    domain,
    servers: [winServer('SRV-01', `${net}.10`, ['AD DS', 'DNS', 'DHCP', 'Datei', 'Druck'])],
    ous: stdOus(),
    users: [
      user('administrator', 'Administrator', 'IT-Admins', ['Domänen-Admins']),
      user('m.weber', 'Maria Weber', 'Buchhaltung', ['GG-Buchhaltung']),
      user('t.schulz', 'Thomas Schulz', 'Mitarbeiter', ['GG-Vertrieb']),
      user('a.koch', 'Anna Koch', 'Geschäftsführung', ['GG-Geschäftsführung']),
    ],
    groups: [
      { name: 'Domänen-Admins', description: 'Administratoren der Domäne', nested: [] },
      { name: 'Domänen-Benutzer', description: 'Alle Benutzer der Domäne (automatisch)', nested: [] },
      { name: 'GG-Buchhaltung', description: 'Globale Gruppe Buchhaltung', nested: [] },
      { name: 'GG-Vertrieb', description: 'Globale Gruppe Vertrieb', nested: [] },
      { name: 'GG-Geschäftsführung', description: 'Globale Gruppe Geschäftsführung', nested: [] },
      { name: 'DL-Buchhaltung-Ändern', description: 'Domänenlokal: Ändern-Recht auf \\\\SRV-01\\Buchhaltung', nested: ['GG-Buchhaltung', 'GG-Geschäftsführung'] },
    ],
    dns: [
      {
        name: domain,
        records: [
          { name: 'srv-01', type: 'A', value: `${net}.10` },
          { name: 'router', type: 'A', value: `${net}.1` },
          { name: 'drucker', type: 'A', value: `${net}.30` },
        ],
      },
    ],
    dhcp: [
      { id: 's1', name: 'LAN', network: `${net}.0`, mask: '255.255.255.0', start: `${net}.100`, end: `${net}.199`, gateway: `${net}.1`, dns: `${net}.10`, leaseHours: 192, active: true, exclusions: [], leased: 18, staticUpTo: `${net}.40` },
    ],
    shares: [
      {
        name: 'Buchhaltung',
        server: 'SRV-01',
        path: 'D:\\Freigaben\\Buchhaltung',
        sizeGb: 80,
        sharePerms: [{ principal: 'Jeder', right: 'full', deny: false }],
        ntfs: [
          { principal: 'Domänen-Admins', right: 'full', deny: false },
          { principal: 'DL-Buchhaltung-Ändern', right: 'modify', deny: false },
        ],
      },
      {
        name: 'Daten',
        server: 'SRV-01',
        path: 'D:\\Freigaben\\Daten',
        sizeGb: 220,
        sharePerms: [{ principal: 'Jeder', right: 'full', deny: false }],
        ntfs: [
          { principal: 'Domänen-Admins', right: 'full', deny: false },
          { principal: 'Domänen-Benutzer', right: 'modify', deny: false },
        ],
      },
    ],
    gpos: [{ id: 'g0', name: 'Default Domain Policy', enabled: true, links: ['@domain'], settings: { pwMinLength: 10, lockoutThreshold: 10 } }],
    hvHost: null,
    vms: [],
    backup: { targets: [{ name: 'NAS-01', capacityGb: 4000, usedGb: 900, offsite: false }], jobs: [] },
    linux: {},
  };
}
