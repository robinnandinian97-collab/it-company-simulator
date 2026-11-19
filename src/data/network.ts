import type { NetworkHost, NetworkInterfaceConfig } from '@/types/domain';

/**
 * Firmennetz 192.168.10.0/24. Wird vom Terminal am Arbeitsplatz genutzt
 * (ipconfig, ping, nslookup, tracert) und ist Grundlage der Netzwerk-
 * simulation in Phase 6.
 */
export const DOMAIN = 'nexus.local';

export const WORKSTATION: { hostname: string; user: string; nic: NetworkInterfaceConfig } = {
  hostname: 'WS-01',
  user: 'NEXUS\\chef',
  nic: {
    ip: '192.168.10.50',
    mask: '255.255.255.0',
    gateway: '192.168.10.1',
    dns: ['192.168.10.10'],
    dhcp: true,
    mac: '3C-52-82-1A-7F-04',
  },
};

export const HOSTS: NetworkHost[] = [
  { hostname: 'GW-01', fqdn: 'gw-01.nexus.local', ip: '192.168.10.1', role: 'Router / Internet-Gateway', respondsToPing: true, latency: 1 },
  { hostname: 'SW-CORE', fqdn: 'sw-core.nexus.local', ip: '192.168.10.2', role: 'Managed Switch (Serverraum)', respondsToPing: true, latency: 1 },
  { hostname: 'SRV-01', fqdn: 'srv-01.nexus.local', ip: '192.168.10.10', role: 'Server (DNS, DHCP, Dateien)', respondsToPing: true, latency: 1 },
  { hostname: 'NAS-01', fqdn: 'nas-01.nexus.local', ip: '192.168.10.12', role: 'NAS / Backup', respondsToPing: true, latency: 1 },
  { hostname: 'PRN-01', fqdn: 'prn-01.nexus.local', ip: '192.168.10.20', role: 'Netzwerkdrucker', respondsToPing: true, latency: 2 },
  { hostname: 'AP-01', fqdn: 'ap-01.nexus.local', ip: '192.168.10.30', role: 'WLAN Access Point', respondsToPing: true, latency: 2 },
  { hostname: 'WS-01', fqdn: 'ws-01.nexus.local', ip: '192.168.10.50', role: 'Dieser Arbeitsplatz', respondsToPing: true, latency: 0 },
];

/** Öffentliche Ziele, erreichbar über das Gateway */
export const INTERNET_HOSTS: NetworkHost[] = [
  { hostname: 'dns.google', fqdn: 'dns.google', ip: '8.8.8.8', role: 'Öffentlicher DNS', respondsToPing: true, latency: 14 },
  { hostname: 'one.one.one.one', fqdn: 'one.one.one.one', ip: '1.1.1.1', role: 'Öffentlicher DNS', respondsToPing: true, latency: 11 },
  { hostname: 'example.com', fqdn: 'example.com', ip: '93.184.215.14', role: 'Webserver', respondsToPing: true, latency: 92 },
];

export const ISP_HOPS = ['100.64.12.1', '62.155.244.65', '217.239.48.130'];

/** Prüft, ob zwei IPv4-Adressen im selben Subnetz liegen. */
export function sameSubnet(a: string, b: string, mask: string): boolean {
  const toInt = (ip: string) => ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
  const m = toInt(mask);
  return ((toInt(a) & m) >>> 0) === ((toInt(b) & m) >>> 0);
}

export function isValidIPv4(ip: string): boolean {
  const parts = ip.split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}
