/**
 * Datenmodell des Netzwerk-Labors. Alles ist JSON-serialisierbar (Spielstand).
 */
export type DeviceType = 'router' | 'switch' | 'mswitch' | 'firewall' | 'ap' | 'server' | 'pc' | 'printer' | 'nas' | 'internet';

export interface Port {
  id: string;
  name: string;
  /** nur Managed Switch */
  mode?: 'access' | 'trunk';
  vlan?: number;
  allowed?: number[];
}

/** Logische L3-Schnittstelle eines Routers/einer Firewall (vlan = Subinterface mit 802.1Q-Tag) */
export interface L3If {
  id: string;
  port: string;
  vlan: number | null;
  ip: string;
  mask: string;
  nat?: boolean;
  dhcp?: DhcpPool | null;
  zone?: string;
}

export interface DhcpPool {
  start: string;
  end: string;
  gateway: string;
  dns: string;
}

export interface HostCfg {
  dhcp: boolean;
  ip: string;
  mask: string;
  gateway: string;
  dns: string;
}

export interface Route {
  network: string;
  mask: string;
  nextHop: string;
}

export type Proto = 'any' | 'icmp' | 'tcp' | 'udp';

export interface FwRule {
  id: string;
  action: 'allow' | 'deny';
  /** "any" oder CIDR, z. B. 192.168.1.0/24 */
  src: string;
  dst: string;
  proto: Proto;
  port: number | null;
}

export interface Services {
  dns?: { records: { name: string; ip: string }[] };
  dhcp?: DhcpPool | null;
  web?: boolean;
  file?: boolean;
  print?: boolean;
}

export interface Device {
  id: string;
  type: DeviceType;
  name: string;
  x: number;
  y: number;
  ports: Port[];
  host?: HostCfg;
  ifs?: L3If[];
  routes?: Route[];
  rules?: FwRule[];
  fwDefault?: 'allow' | 'deny';
  services?: Services;
  ssid?: string;
  /** vom Spieler nicht löschbar (Übungs-/Projektvorgabe) */
  locked?: boolean;
}

export interface LinkEnd {
  dev: string;
  port: string;
}

export interface Link {
  id: string;
  a: LinkEnd;
  b: LinkEnd;
  kind: 'cable' | 'wifi';
}

export interface Topology {
  devices: Device[];
  links: Link[];
  nextId: number;
}

export const DEVICE_INFO: Record<DeviceType, { label: string; short: string; color: string }> = {
  router: { label: 'Router', short: 'RTR', color: '#3b8cff' },
  switch: { label: 'Switch', short: 'SW', color: '#5aa9e6' },
  mswitch: { label: 'Managed Switch', short: 'MSW', color: '#2fb5a8' },
  firewall: { label: 'Firewall', short: 'FW', color: '#e0623a' },
  ap: { label: 'Access Point', short: 'AP', color: '#9b7bea' },
  server: { label: 'Server', short: 'SRV', color: '#c9a227' },
  pc: { label: 'Client-PC', short: 'PC', color: '#8a97a8' },
  printer: { label: 'Netzwerkdrucker', short: 'PRN', color: '#7fb069' },
  nas: { label: 'NAS', short: 'NAS', color: '#d08c60' },
  internet: { label: 'Internet (Provider)', short: 'WAN', color: '#6c7a89' },
};

/** Feste Adressen des simulierten Providers */
export const ISP = {
  gatewayIp: '203.0.113.1',
  mask: '255.255.255.252',
  /** öffentliche Ziele: IP → Dienste */
  hosts: [
    { name: 'dns.google', ip: '8.8.8.8', services: ['dns'] as const },
    { name: 'one.one.one.one', ip: '1.1.1.1', services: ['dns'] as const },
    { name: 'example.com', ip: '93.184.215.14', services: ['web'] as const },
  ],
};

export const emptyHost = (dhcp: boolean): HostCfg => ({ dhcp, ip: '', mask: '255.255.255.0', gateway: '', dns: '' });

const NAMES: Record<DeviceType, string> = {
  router: 'Router',
  switch: 'Switch',
  mswitch: 'Core-Switch',
  firewall: 'Firewall',
  ap: 'AP',
  server: 'Server',
  pc: 'PC',
  printer: 'Drucker',
  nas: 'NAS',
  internet: 'Internet',
};

/** Neues Gerät mit Standardports und -konfiguration */
export function createDevice(topo: Topology, type: DeviceType, x: number, y: number, name?: string): Device {
  const id = `d${topo.nextId++}`;
  const count = topo.devices.filter((d) => d.type === type).length + 1;
  const dev: Device = { id, type, name: name ?? `${NAMES[type]}${type === 'internet' ? '' : count}`, x, y, ports: [] };
  const ports = (prefix: string, n: number, start = 0) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + start}`, name: `${prefix}${i + start}` }));
  switch (type) {
    case 'router':
      dev.ports = ports('Gi0/', 4);
      dev.ifs = dev.ports.map((p) => ({ id: p.id, port: p.id, vlan: null, ip: '', mask: '255.255.255.0' }));
      dev.routes = [];
      break;
    case 'firewall':
      dev.ports = [
        { id: 'outside', name: 'outside' },
        { id: 'inside', name: 'inside' },
        { id: 'dmz', name: 'dmz' },
      ];
      dev.ifs = dev.ports.map((p) => ({ id: p.id, port: p.id, vlan: null, ip: '', mask: '255.255.255.0', zone: p.id }));
      dev.routes = [];
      dev.rules = [];
      dev.fwDefault = 'deny';
      break;
    case 'switch':
      dev.ports = ports('P', 8, 1);
      break;
    case 'mswitch':
      dev.ports = ports('Gi1/0/', 8, 1).map((p) => ({ ...p, mode: 'access' as const, vlan: 1, allowed: [1] }));
      break;
    case 'ap':
      dev.ports = [
        { id: 'LAN', name: 'LAN' },
        { id: 'WLAN', name: 'WLAN' },
      ];
      dev.ssid = 'NEXUS-LAB';
      break;
    case 'pc':
      dev.ports = [
        { id: 'eth0', name: 'eth0' },
        { id: 'WLAN', name: 'WLAN' },
      ];
      dev.host = emptyHost(true);
      break;
    case 'server':
    case 'printer':
    case 'nas':
      dev.ports = [{ id: 'eth0', name: 'eth0' }];
      dev.host = emptyHost(false);
      dev.services = type === 'printer' ? { print: true } : type === 'nas' ? { file: true } : {};
      break;
    case 'internet':
      dev.ports = [{ id: 'ISP', name: 'ISP' }];
      break;
  }
  topo.devices.push(dev);
  return dev;
}

/** Links an einem Port (WLAN-Port eines Access Points darf mehrere haben) */
export function linksAt(topo: Topology, dev: string, port: string): Link[] {
  return topo.links.filter((l) => (l.a.dev === dev && l.a.port === port) || (l.b.dev === dev && l.b.port === port));
}

export function peerOf(l: Link, dev: string, port: string): LinkEnd {
  return l.a.dev === dev && l.a.port === port ? l.b : l.a;
}

const isMulti = (d: Device, port: string) => d.type === 'ap' && port === 'WLAN';

/** Freien, passenden Port für eine Verbindung zwischen zwei Geräten finden */
export function pickPorts(topo: Topology, a: Device, b: Device): { a: string; b: string; kind: 'cable' | 'wifi' } | { error: string } {
  if (a.id === b.id) return { error: 'Ein Gerät kann nicht mit sich selbst verbunden werden.' };
  if (topo.links.some((l) => (l.a.dev === a.id && l.b.dev === b.id) || (l.a.dev === b.id && l.b.dev === a.id)))
    return { error: 'Die Geräte sind bereits verbunden.' };
  const wifiCapable = (d: Device) => d.ports.some((p) => p.id === 'WLAN') && d.type !== 'ap';
  // WLAN: Access Point ↔ WLAN-fähiges Endgerät
  for (const [ap, cl] of [
    [a, b],
    [b, a],
  ] as const) {
    if (ap.type === 'ap' && wifiCapable(cl) && !linksAt(topo, cl.id, 'WLAN').length && !linksAt(topo, cl.id, 'eth0').length) {
      return ap === a ? { a: 'WLAN', b: 'WLAN', kind: 'wifi' } : { a: 'WLAN', b: 'WLAN', kind: 'wifi' };
    }
  }
  const free = (d: Device) => d.ports.find((p) => p.id !== 'WLAN' && !linksAt(topo, d.id, p.id).length && !(isMulti(d, p.id)));
  const pa = free(a);
  const pb = free(b);
  if (!pa) return { error: `${a.name} hat keinen freien Netzwerkanschluss mehr.` };
  if (!pb) return { error: `${b.name} hat keinen freien Netzwerkanschluss mehr.` };
  return { a: pa.id, b: pb.id, kind: 'cable' };
}

export function connect(topo: Topology, a: Device, b: Device): string | null {
  const r = pickPorts(topo, a, b);
  if ('error' in r) return r.error;
  topo.links.push({ id: `l${topo.nextId++}`, a: { dev: a.id, port: r.a }, b: { dev: b.id, port: r.b }, kind: r.kind });
  return null;
}

export function removeDevice(topo: Topology, id: string): void {
  topo.devices = topo.devices.filter((d) => d.id !== id);
  topo.links = topo.links.filter((l) => l.a.dev !== id && l.b.dev !== id);
}

export const emptyTopology = (): Topology => ({ devices: [], links: [], nextId: 1 });
