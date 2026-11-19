import { ISP, linksAt, peerOf, type Device, type DhcpPool, type FwRule, type L3If, type Proto, type Topology } from './model';

/**
 * Netzwerksimulation auf logischen Zuständen.
 *
 * Schicht 2: Frames wandern über Kabel/WLAN. Switches fluten, Managed Switches filtern
 *   nach VLAN (Access-/Trunk-Ports, 802.1Q), Router-Subinterfaces terminieren getaggte Frames.
 *   Ergebnis: Broadcast-Domänen – welche L3-Schnittstellen sich gegenseitig „sehen“ (ARP).
 * Schicht 3: Host → eigenes Subnetz (ARP) oder Standardgateway → Router-Weiterleitung
 *   (direkt verbunden, statische Routen, Default-Route, TTL) → Ziel. Danach Rückweg.
 *   NAT am WAN-Interface, zustandsbehaftete Firewall, DHCP, DNS, Dienste (Ports).
 */

// ---------------------------------------------------------------- IP-Hilfen
export const isIp = (s: string): boolean => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s.trim()) && s.trim().split('.').every((o) => Number(o) <= 255);
export const ipInt = (ip: string): number => ip.trim().split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
export const intIp = (n: number): string => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
export const isMask = (m: string): boolean => {
  if (!isIp(m)) return false;
  const n = ipInt(m);
  return n !== 0 && ((~n >>> 0) & ((~n >>> 0) + 1)) === 0;
};
export const prefixLen = (m: string): number => ipInt(m).toString(2).replace(/0/g, '').length;
export const sameNet = (a: string, b: string, mask: string): boolean => ((ipInt(a) & ipInt(mask)) >>> 0) === ((ipInt(b) & ipInt(mask)) >>> 0);
export const netAddr = (ip: string, mask: string): string => intIp((ipInt(ip) & ipInt(mask)) >>> 0);
export const isPrivate = (ip: string): boolean => {
  const n = ipInt(ip);
  return (n >>> 24) === 10 || (n >>> 20) === ((172 << 4) | 1) || (n >>> 16) === ((192 << 8) | 168) || (n >>> 16) === ((169 << 8) | 254);
};
export function inCidr(ip: string, cidr: string): boolean {
  const c = cidr.trim().toLowerCase();
  if (c === 'any' || c === '') return true;
  const [net, len] = c.split('/');
  if (!isIp(net)) return false;
  const bits = len === undefined ? 32 : Math.max(0, Math.min(32, Number(len)));
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((ipInt(ip) & mask) >>> 0) === ((ipInt(net) & mask) >>> 0);
}

// ---------------------------------------------------------------- Endpunkte
/** L3-Endpunkt: Host-NIC, Router-/Firewall-Schnittstelle oder Provider-Anschluss */
export interface Endpoint {
  key: string;
  dev: Device;
  /** physischer Port */
  port: string;
  vlan: number | null;
  kind: 'host' | 'l3' | 'isp';
  ifId?: string;
}

export interface EffectiveIp {
  ip: string;
  mask: string;
  gateway: string;
  dns: string;
  source: 'statisch' | 'DHCP' | 'APIPA' | 'keine';
  dhcpServer?: string;
}

export interface Network {
  topo: Topology;
  endpoints: Map<string, Endpoint>;
  /** Endpunkt → alle Endpunkte derselben Broadcast-Domäne (inkl. sich selbst) */
  domains: Map<string, Set<string>>;
  ip: Map<string, EffectiveIp>;
}

const dev = (t: Topology, id: string) => t.devices.find((d) => d.id === id)!;
const isHost = (d: Device) => d.type === 'pc' || d.type === 'server' || d.type === 'printer' || d.type === 'nas';
const isL3 = (d: Device) => d.type === 'router' || d.type === 'firewall';

/** Aktiver Netzwerkanschluss eines Hosts (Kabel bevorzugt vor WLAN) */
function hostPort(t: Topology, d: Device): string {
  if (linksAt(t, d.id, 'eth0').length) return 'eth0';
  if (linksAt(t, d.id, 'WLAN').length) return 'WLAN';
  return 'eth0';
}

function collectEndpoints(t: Topology): Map<string, Endpoint> {
  const m = new Map<string, Endpoint>();
  for (const d of t.devices) {
    if (isHost(d)) m.set(`${d.id}:host`, { key: `${d.id}:host`, dev: d, port: hostPort(t, d), vlan: null, kind: 'host' });
    else if (isL3(d)) for (const i of d.ifs ?? []) m.set(`${d.id}:${i.id}`, { key: `${d.id}:${i.id}`, dev: d, port: i.port, vlan: i.vlan, kind: 'l3', ifId: i.id });
    else if (d.type === 'internet') m.set(`${d.id}:isp`, { key: `${d.id}:isp`, dev: d, port: 'ISP', vlan: null, kind: 'isp' });
  }
  return m;
}

/** Schicht 2: Welche Endpunkte erreicht ein Frame, der von diesem Endpunkt ausgeht? */
function floodFrom(t: Topology, endpoints: Map<string, Endpoint>, ep: Endpoint): Set<string> {
  const reached = new Set<string>([ep.key]);
  const seen = new Set<string>();
  type Arrival = { dev: string; port: string; tag: number | null };
  const queue: Arrival[] = [];
  const sendOut = (devId: string, port: string, tag: number | null) => {
    for (const l of linksAt(t, devId, port)) {
      const p = peerOf(l, devId, port);
      queue.push({ dev: p.dev, port: p.port, tag });
    }
  };
  sendOut(ep.dev.id, ep.port, ep.vlan);
  while (queue.length) {
    const a = queue.shift()!;
    const k = `${a.dev}|${a.port}|${a.tag}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const d = dev(t, a.dev);
    if (isHost(d)) {
      if (a.tag === null && hostPort(t, d) === a.port) reached.add(`${d.id}:host`);
      continue;
    }
    if (isL3(d)) {
      const i = (d.ifs ?? []).find((x) => x.port === a.port && x.vlan === a.tag);
      if (i) reached.add(`${d.id}:${i.id}`);
      continue;
    }
    if (d.type === 'internet') {
      if (a.tag === null) reached.add(`${d.id}:isp`);
      continue;
    }
    if (d.type === 'switch' || d.type === 'ap') {
      for (const p of d.ports) if (p.id !== a.port || (d.type === 'ap' && p.id === 'WLAN')) sendOut(d.id, p.id, a.tag);
      continue;
    }
    if (d.type === 'mswitch') {
      const inP = d.ports.find((p) => p.id === a.port);
      if (!inP) continue;
      let vlan: number;
      if ((inP.mode ?? 'access') === 'access') {
        if (a.tag !== null) continue; // getaggter Frame an Access-Port wird verworfen
        vlan = inP.vlan ?? 1;
      } else {
        vlan = a.tag ?? 1;
        if (!(inP.allowed ?? [1]).includes(vlan)) continue;
      }
      for (const q of d.ports) {
        if (q.id === a.port) continue;
        if ((q.mode ?? 'access') === 'access') {
          if ((q.vlan ?? 1) === vlan) sendOut(d.id, q.id, null);
        } else if ((q.allowed ?? [1]).includes(vlan)) sendOut(d.id, q.id, vlan === 1 ? null : vlan);
      }
    }
  }
  void endpoints;
  return reached;
}

// ---------------------------------------------------------------- Aufbau
export function buildNetwork(t: Topology): Network {
  const endpoints = collectEndpoints(t);
  const domains = new Map<string, Set<string>>();
  for (const ep of endpoints.values()) domains.set(ep.key, floodFrom(t, endpoints, ep));
  const net: Network = { topo: t, endpoints, domains, ip: new Map() };

  // statische Adressen zuerst
  for (const ep of endpoints.values()) {
    if (ep.kind === 'l3') {
      const i = ep.dev.ifs!.find((x) => x.id === ep.ifId)!;
      net.ip.set(ep.key, { ip: i.ip.trim(), mask: i.mask.trim(), gateway: '', dns: '', source: isIp(i.ip) ? 'statisch' : 'keine' });
    } else if (ep.kind === 'isp') {
      net.ip.set(ep.key, { ip: ISP.gatewayIp, mask: ISP.mask, gateway: '', dns: '', source: 'statisch' });
    } else if (!ep.dev.host!.dhcp) {
      const h = ep.dev.host!;
      net.ip.set(ep.key, { ip: h.ip.trim(), mask: h.mask.trim(), gateway: h.gateway.trim(), dns: h.dns.trim(), source: isIp(h.ip) ? 'statisch' : 'keine' });
    }
  }
  // DHCP: Server in der eigenen Broadcast-Domäne suchen (deterministische Vergabe)
  const leases = new Map<string, Set<string>>();
  const dhcpHosts = [...endpoints.values()].filter((e) => e.kind === 'host' && e.dev.host!.dhcp).sort((a, b) => a.dev.id.localeCompare(b.dev.id, 'en', { numeric: true }));
  for (const ep of dhcpHosts) {
    const linked = linksAt(t, ep.dev.id, ep.port).length > 0;
    const provider = linked ? findDhcp(net, ep) : null;
    if (!provider) {
      const n = Number(ep.dev.id.replace(/\D/g, '')) || 1;
      net.ip.set(ep.key, { ip: linked ? `169.254.${(n * 37) % 250 + 1}.${(n * 91) % 250 + 2}` : '', mask: '255.255.0.0', gateway: '', dns: '', source: linked ? 'APIPA' : 'keine' });
      continue;
    }
    const used = leases.get(provider.key) ?? new Set<string>();
    leases.set(provider.key, used);
    const taken = new Set([...net.ip.values()].map((x) => x.ip));
    let addr = '';
    for (let n = ipInt(provider.pool.start); n <= ipInt(provider.pool.end); n++) {
      const cand = intIp(n);
      if (!taken.has(cand) && !used.has(cand)) {
        addr = cand;
        break;
      }
    }
    if (!addr) {
      net.ip.set(ep.key, { ip: '169.254.1.1', mask: '255.255.0.0', gateway: '', dns: '', source: 'APIPA' });
      continue;
    }
    used.add(addr);
    net.ip.set(ep.key, { ip: addr, mask: provider.mask, gateway: provider.pool.gateway, dns: provider.pool.dns, source: 'DHCP', dhcpServer: provider.name });
  }
  return net;
}

function findDhcp(net: Network, ep: Endpoint): { key: string; pool: DhcpPool; mask: string; name: string } | null {
  for (const k of net.domains.get(ep.key) ?? []) {
    if (k === ep.key) continue;
    const other = net.endpoints.get(k)!;
    if (other.kind === 'l3') {
      const i = other.dev.ifs!.find((x) => x.id === other.ifId)!;
      if (i.dhcp && isIp(i.ip) && isIp(i.dhcp.start) && isIp(i.dhcp.end)) return { key: k, pool: i.dhcp, mask: i.mask, name: `${other.dev.name} (${i.id}${i.vlan ? `.${i.vlan}` : ''})` };
    } else if (other.kind === 'host' && other.dev.services?.dhcp) {
      const sip = net.ip.get(k);
      const pool = other.dev.services.dhcp;
      if (sip && isIp(sip.ip) && isIp(pool.start) && isIp(pool.end)) return { key: k, pool, mask: sip.mask, name: other.dev.name };
    }
  }
  return null;
}

// ---------------------------------------------------------------- Schicht 3
export type TestType = 'ping' | 'web' | 'dns' | 'file' | 'print';
export const TEST_PORT: Record<TestType, { proto: Proto; port: number | null; label: string; service?: 'web' | 'dns' | 'file' | 'print' }> = {
  ping: { proto: 'icmp', port: null, label: 'Ping (ICMP)' },
  web: { proto: 'tcp', port: 80, label: 'Webseite (TCP 80)', service: 'web' },
  dns: { proto: 'udp', port: 53, label: 'DNS-Abfrage (UDP 53)', service: 'dns' },
  file: { proto: 'tcp', port: 445, label: 'Dateifreigabe (SMB, TCP 445)', service: 'file' },
  print: { proto: 'tcp', port: 9100, label: 'Drucken (TCP 9100)', service: 'print' },
};

export interface Failure {
  at: string;
  text: string;
  learn?: string;
}

export interface Leg {
  ok: boolean;
  steps: string[];
  devices: string[];
  failure?: Failure;
  /** Endpunkt, der das Paket angenommen hat */
  arrived?: string;
  natIp?: string;
  natDev?: string;
}

interface Flow {
  src: string;
  dst: string;
  proto: Proto;
  port: number | null;
  /** Rückweg einer bestehenden Verbindung (Firewall ist zustandsbehaftet) */
  established: boolean;
}

const fwMatch = (r: FwRule, f: Flow) => inCidr(f.src, r.src) && inCidr(f.dst, r.dst) && (r.proto === 'any' || r.proto === f.proto) && (r.port === null || r.port === f.port || f.proto === 'icmp');

function endpointByIp(net: Network, domainOf: string, ip: string): Endpoint | null {
  for (const k of net.domains.get(domainOf) ?? []) {
    if (k === domainOf) continue;
    if (net.ip.get(k)?.ip === ip) return net.endpoints.get(k)!;
  }
  return null;
}

/** Ein Paket vom Endpunkt `fromKey` zur Ziel-IP zustellen */
export function sendPacket(net: Network, fromKey: string, flow: Flow): Leg {
  const leg: Leg = { ok: false, steps: [], devices: [] };
  const from = net.endpoints.get(fromKey)!;
  const cfg = net.ip.get(fromKey)!;
  leg.devices.push(from.dev.id);
  const fail = (at: string, text: string, learn?: string): Leg => ({ ...leg, ok: false, failure: { at, text, learn } });

  if (!cfg || !isIp(cfg.ip)) return fail(from.dev.name, `${from.dev.name} hat keine IP-Adresse.`, 'Ohne IP-Adresse kann ein Gerät nicht am IP-Netz teilnehmen. Entweder statisch eintragen oder DHCP nutzen (dafür muss ein DHCP-Server im selben Netzsegment erreichbar sein).');
  if (!isMask(cfg.mask)) return fail(from.dev.name, `${from.dev.name}: Die Subnetzmaske „${cfg.mask}“ ist ungültig.`);
  if (cfg.source === 'APIPA')
    return fail(from.dev.name, `${from.dev.name} hat nur eine APIPA-Adresse (${cfg.ip}) – es wurde kein DHCP-Server gefunden.`, 'APIPA-Adressen (169.254.x.x) vergibt sich ein Gerät selbst, wenn kein DHCP-Server antwortet. Prüfe Verkabelung, VLAN-Zuordnung und ob im Segment ein DHCP-Server (Router-Pool oder Server) aktiv ist.');
  if (linksAt(net.topo, from.dev.id, from.port).length === 0) return fail(from.dev.name, `${from.dev.name}: Kein Netzwerkkabel am Anschluss ${from.port} (kein Link).`);
  leg.steps.push(`${from.dev.name} (${cfg.ip}/${prefixLen(cfg.mask)}) sendet an ${flow.dst}`);

  if (flow.dst === cfg.ip) {
    leg.ok = true;
    leg.arrived = fromKey;
    return leg;
  }
  // Router/Firewall als Absender (z. B. NAT-Rückweg): direkt routen
  if (from.kind === 'l3') return forward(net, from.dev, flow, 16, leg);
  if (from.kind === 'isp') return internetForward(net, fromKey, flow, leg);

  if (sameNet(flow.dst, cfg.ip, cfg.mask)) {
    const target = endpointByIp(net, fromKey, flow.dst);
    if (!target)
      return fail(from.dev.name, `ARP ohne Antwort: Im Netzsegment von ${from.dev.name} gibt es kein Gerät mit ${flow.dst}.`, 'Liegt das Ziel im eigenen Subnetz, fragt der Absender per ARP-Broadcast nach der MAC-Adresse. Antwortet niemand, ist das Ziel aus, falsch adressiert, nicht verkabelt oder in einem anderen VLAN.');
    leg.steps.push(`ARP: ${flow.dst} ist ${target.dev.name} im selben Segment`);
    leg.devices.push(target.dev.id);
    leg.ok = true;
    leg.arrived = target.key;
    return leg;
  }
  if (!cfg.gateway)
    return fail(from.dev.name, `${from.dev.name} hat kein Standardgateway – das Ziel ${flow.dst} liegt außerhalb des eigenen Subnetzes (${netAddr(cfg.ip, cfg.mask)}/${prefixLen(cfg.mask)}).`, 'Pakete an fremde Netze schickt ein Host an sein Standardgateway (Router). Ohne Gateway sind nur Geräte im eigenen Subnetz erreichbar.');
  if (!isIp(cfg.gateway) || !sameNet(cfg.gateway, cfg.ip, cfg.mask))
    return fail(from.dev.name, `Das Standardgateway ${cfg.gateway} liegt nicht im Subnetz von ${from.dev.name} (${netAddr(cfg.ip, cfg.mask)}/${prefixLen(cfg.mask)}).`, 'Das Gateway muss im eigenen Subnetz liegen, sonst kann der Host es per ARP gar nicht erreichen.');
  const gw = endpointByIp(net, fromKey, cfg.gateway);
  if (!gw) return fail(from.dev.name, `Das Standardgateway ${cfg.gateway} antwortet nicht (kein Gerät mit dieser Adresse im Segment).`, 'Prüfe, ob der Router mit diesem Segment verbunden ist, die Router-Schnittstelle genau diese IP hat und – bei VLANs – das richtige Subinterface/der richtige Trunk konfiguriert ist.');
  if (gw.kind === 'host') return fail(from.dev.name, `${cfg.gateway} gehört zu ${gw.dev.name} – das ist kein Router und leitet keine Pakete weiter.`);
  leg.steps.push(`→ Standardgateway ${cfg.gateway} (${gw.dev.name})`);
  leg.devices.push(gw.dev.id);
  if (gw.kind === 'isp') return internetForward(net, gw.key, flow, leg);
  return forward(net, gw.dev, flow, 16, leg, gw.key);
}

/** Weiterleitung durch einen Router / eine Firewall */
function forward(net: Network, d: Device, flow: Flow, ttl: number, leg: Leg, inKey?: string): Leg {
  const fail = (text: string, learn?: string): Leg => ({ ...leg, ok: false, failure: { at: d.name, text, learn } });
  if (ttl <= 0) return fail('TTL abgelaufen – vermutlich eine Routing-Schleife.', 'Jedes Paket hat eine Time To Live; jeder Router zieht 1 ab. Zeigen zwei Router mit ihren Routen aufeinander, kreist das Paket, bis die TTL 0 erreicht.');
  const ifs = (d.ifs ?? []).filter((i) => isIp(i.ip) && isMask(i.mask));
  const own = ifs.find((i) => i.ip === flow.dst);
  if (own) {
    leg.ok = true;
    leg.arrived = `${d.id}:${own.id}`;
    leg.steps.push(`${d.name} ist selbst das Ziel (${own.id})`);
    return leg;
  }
  // Routing-Entscheidung: direkt verbunden vor statischen Routen (längster Präfix)
  let outIf: L3If | undefined = ifs.filter((i) => sameNet(flow.dst, i.ip, i.mask)).sort((a, b) => prefixLen(b.mask) - prefixLen(a.mask))[0];
  let nextHop = flow.dst;
  let via = 'direkt verbunden';
  if (!outIf) {
    const route = (d.routes ?? [])
      .filter((r) => isIp(r.network) && (r.mask.trim() === '0.0.0.0' || isMask(r.mask)) && isIp(r.nextHop) && sameNet(flow.dst, r.network, r.mask))
      .sort((a, b) => prefixLen(b.mask) - prefixLen(a.mask))[0];
    if (!route)
      return fail(`${d.name} hat keine Route zum Netz von ${flow.dst}.`, 'Ein Router kennt nur direkt angeschlossene Netze und eingetragene Routen. Für alle übrigen Ziele (z. B. das Internet) braucht er eine Default-Route 0.0.0.0/0 zum nächsten Router.');
    nextHop = route.nextHop;
    via = `Route ${route.network}/${prefixLen(route.mask)} über ${route.nextHop}`;
    outIf = ifs.find((i) => sameNet(nextHop, i.ip, i.mask));
    if (!outIf) return fail(`Der Next Hop ${nextHop} liegt in keinem direkt angeschlossenen Netz von ${d.name}.`);
  }
  // Firewall-Regeln (nur für neue Verbindungen; Antworten sind erlaubt – stateful)
  if (d.type === 'firewall' && !flow.established) {
    const rule = (d.rules ?? []).find((r) => fwMatch(r, flow));
    const action = rule ? rule.action : (d.fwDefault ?? 'deny');
    const desc = rule ? `Regel „${rule.action === 'allow' ? 'erlauben' : 'verbieten'} ${rule.proto}${rule.port ? `/${rule.port}` : ''} ${rule.src} → ${rule.dst}“` : `Standardrichtlinie „${action === 'allow' ? 'erlauben' : 'verbieten'}“`;
    if (action === 'deny')
      return fail(`Die Firewall blockiert ${flow.proto.toUpperCase()}${flow.port ? `/${flow.port}` : ''} von ${flow.src} nach ${flow.dst} (${desc}).`, 'Firewalls prüfen Regeln von oben nach unten – die erste passende Regel gilt. Trifft keine zu, greift die Standardrichtlinie (sicher: „verbieten“). Antworten auf erlaubte Verbindungen lässt eine zustandsbehaftete Firewall automatisch zurück.');
    leg.steps.push(`${d.name}: erlaubt durch ${desc}`);
  }
  const outKey = `${d.id}:${outIf.id}`;
  leg.steps.push(`${d.name}: ${via} → Schnittstelle ${outIf.id}${outIf.vlan && !outIf.id.includes('.') ? `.${outIf.vlan}` : ''}${outIf.vlan ? ` (VLAN ${outIf.vlan})` : ''}`);
  if (inKey === outKey && via === 'direkt verbunden') leg.steps.push('(Hinweis: Paket verlässt den Router über dieselbe Schnittstelle)');
  let natIp = leg.natIp;
  let natDev = leg.natDev;
  if (outIf.nat && isPrivate(flow.src) && !flow.established) {
    natIp = outIf.ip;
    natDev = d.id;
    leg.steps.push(`NAT: Absender ${flow.src} wird zu ${outIf.ip}`);
  }
  const next = endpointByIp(net, outKey, nextHop);
  if (!next)
    return fail(
      `ARP ohne Antwort an Schnittstelle ${outIf.id}: Kein Gerät mit ${nextHop} erreichbar.`,
      'Der Router hat zwar eine passende Route, findet den nächsten Empfänger aber nicht im angeschlossenen Segment: Kabel, VLAN oder IP-Adresse prüfen.',
    );
  leg.devices.push(next.dev.id);
  const flow2: Flow = { ...flow, src: natIp ?? flow.src };
  const leg2: Leg = { ...leg, natIp, natDev };
  if (net.ip.get(next.key)?.ip === flow.dst) {
    leg2.ok = true;
    leg2.arrived = next.key;
    leg2.steps.push(`Zugestellt an ${next.dev.name}`);
    return leg2;
  }
  if (next.kind === 'isp') return internetForward(net, next.key, flow2, leg2);
  if (next.kind !== 'l3') return { ...leg2, ok: false, failure: { at: next.dev.name, text: `${next.dev.name} ist kein Router und leitet das Paket nicht weiter.` } };
  return forward(net, next.dev, flow2, ttl - 1, leg2, next.key);
}

/** Das Internet: öffentliche Ziele zustellen, private Adressen verwerfen */
function internetForward(net: Network, ispKey: string, flow: Flow, leg: Leg): Leg {
  const host = ISP.hosts.find((h) => h.ip === flow.dst);
  if (host) {
    leg.steps.push(`Internet → ${host.name} (${host.ip})`);
    return { ...leg, ok: true, arrived: `inet:${host.ip}` };
  }
  if (flow.dst === ISP.gatewayIp) return { ...leg, ok: true, arrived: ispKey };
  if (isPrivate(flow.dst))
    return { ...leg, ok: false, failure: { at: 'Internet', text: `Private Adressen wie ${flow.dst} werden im Internet nicht geroutet.`, learn: 'Netze wie 10.0.0.0/8, 172.16.0.0/12 und 192.168.0.0/16 sind privat (RFC 1918). Damit Antworten aus dem Internet zurückfinden, muss der Router die Absenderadresse per NAT in seine öffentliche WAN-Adresse übersetzen.' } };
  // Antwort an die öffentliche WAN-Adresse eines Kunden-Routers
  const back = endpointByIp(net, ispKey, flow.dst);
  if (back && back.kind === 'l3') {
    leg.devices.push(back.dev.id);
    return forward(net, back.dev, flow, 15, leg, back.key);
  }
  return { ...leg, ok: false, failure: { at: 'Internet', text: `Das Ziel ${flow.dst} ist im (simulierten) Internet nicht erreichbar.` } };
}

// ---------------------------------------------------------------- Tests
export interface TestResult {
  ok: boolean;
  steps: string[];
  devices: string[];
  failure?: Failure;
  resolved?: string;
  summary: string;
}

/** Ziel auflösen: IP, Gerätename oder DNS-Name */
function resolveTarget(net: Network, fromKey: string, target: string, viaDns: boolean): { ip?: string; error?: Failure; steps: string[]; devices: string[] } {
  const t = target.trim();
  if (isIp(t)) return { ip: t, steps: [], devices: [] };
  if (!viaDns) {
    const d = net.topo.devices.find((x) => x.name.toLowerCase() === t.toLowerCase());
    if (d) {
      const key = [...net.endpoints.values()].find((e) => e.dev.id === d.id && (e.kind === 'host' || e.kind === 'isp'))?.key ?? [...net.endpoints.values()].find((e) => e.dev.id === d.id && isIp(net.ip.get(e.key)?.ip ?? ''))?.key;
      const ip = key ? net.ip.get(key)?.ip : undefined;
      if (ip && isIp(ip)) return { ip, steps: [`${d.name} hat die Adresse ${ip}`], devices: [] };
      return { error: { at: d.name, text: `${d.name} hat keine gültige IP-Adresse.` }, steps: [], devices: [] };
    }
  }
  // DNS-Auflösung
  const cfg = net.ip.get(fromKey);
  const from = net.endpoints.get(fromKey)!;
  if (!cfg?.dns || !isIp(cfg.dns))
    return { error: { at: from.dev.name, text: `${from.dev.name} hat keinen DNS-Server eingetragen – der Name „${t}“ kann nicht aufgelöst werden.`, learn: 'Namen wie „nas“ oder „example.com“ werden über einen DNS-Server in IP-Adressen übersetzt. Der DNS-Server wird statisch eingetragen oder per DHCP verteilt.' }, steps: [], devices: [] };
  const q = sendPacket(net, fromKey, { src: cfg.ip, dst: cfg.dns, proto: 'udp', port: 53, established: false });
  if (!q.ok) return { error: { at: q.failure?.at ?? '', text: `DNS-Server ${cfg.dns} nicht erreichbar: ${q.failure?.text}`, learn: q.failure?.learn }, steps: q.steps, devices: q.devices };
  const isp = ISP.hosts.find((h) => h.ip === cfg.dns);
  const lower = t.toLowerCase();
  if (isp) {
    if (!isp.services.includes('dns' as never)) return { error: { at: isp.name, text: `${cfg.dns} ist kein DNS-Server.` }, steps: q.steps, devices: q.devices };
    const hit = ISP.hosts.find((h) => h.name === lower);
    if (!hit) return { error: { at: 'DNS', text: `Der öffentliche DNS-Server kennt „${t}“ nicht (interne Namen sind nur dem internen DNS-Server bekannt).` }, steps: q.steps, devices: q.devices };
    return { ip: hit.ip, steps: [...q.steps, `DNS (${cfg.dns}): ${t} → ${hit.ip}`], devices: q.devices };
  }
  const server = q.arrived ? net.endpoints.get(q.arrived) : null;
  const records = server?.kind === 'host' ? server.dev.services?.dns?.records : undefined;
  if (!records) return { error: { at: server?.dev.name ?? cfg.dns, text: `Auf ${server?.dev.name ?? cfg.dns} läuft kein DNS-Dienst.` }, steps: q.steps, devices: q.devices };
  const rec = records.find((r) => r.name.trim().toLowerCase() === lower);
  if (rec && isIp(rec.ip)) return { ip: rec.ip, steps: [...q.steps, `DNS (${server!.dev.name}): ${t} → ${rec.ip}`], devices: q.devices };
  // Weiterleitung externer Namen (Forwarder): DNS-Server fragt öffentliche DNS
  const ext = ISP.hosts.find((h) => h.name === lower);
  if (ext) {
    const fwd = sendPacket(net, server!.key, { src: net.ip.get(server!.key)!.ip, dst: '8.8.8.8', proto: 'udp', port: 53, established: false });
    if (fwd.ok) return { ip: ext.ip, steps: [...q.steps, `DNS-Weiterleitung über 8.8.8.8: ${t} → ${ext.ip}`], devices: q.devices };
    return { error: { at: server!.dev.name, text: `${server!.dev.name} kennt „${t}“ nicht und erreicht keinen externen DNS-Server (Weiterleitung).` }, steps: q.steps, devices: q.devices };
  }
  return { error: { at: server!.dev.name, text: `Der DNS-Server ${server!.dev.name} hat keinen Eintrag für „${t}“ (NXDOMAIN).`, learn: 'Jeder Name braucht einen A-Record auf dem zuständigen DNS-Server. Fehlt er oder zeigt er auf eine falsche IP, schlägt der Zugriff per Name fehl, obwohl die IP-Adresse funktioniert.' }, steps: q.steps, devices: q.devices };
}

export function runTest(net: Network, fromDeviceId: string, target: string, type: TestType): TestResult {
  const fromEp = [...net.endpoints.values()].find((e) => e.dev.id === fromDeviceId && e.kind === 'host') ?? [...net.endpoints.values()].find((e) => e.dev.id === fromDeviceId && isIp(net.ip.get(e.key)?.ip ?? ''));
  const name = net.topo.devices.find((d) => d.id === fromDeviceId)?.name ?? '?';
  if (!fromEp) return { ok: false, steps: [], devices: [], failure: { at: name, text: `${name} kann keine Tests ausführen (keine IP-Schnittstelle).` }, summary: 'fehlgeschlagen' };
  const spec = TEST_PORT[type];
  const looksLikeName = !isIp(target.trim());
  const isDeviceName = net.topo.devices.some((d) => d.name.toLowerCase() === target.trim().toLowerCase());
  const res = resolveTarget(net, fromEp.key, target, looksLikeName && !isDeviceName);
  if (!res.ip) return { ok: false, steps: res.steps, devices: res.devices, failure: res.error, summary: 'Namensauflösung fehlgeschlagen' };
  const src = net.ip.get(fromEp.key)?.ip ?? '';
  const there = sendPacket(net, fromEp.key, { src, dst: res.ip, proto: spec.proto, port: spec.port, established: false });
  const steps = [...res.steps, ...there.steps];
  const devices = [...new Set([...res.devices, ...there.devices])];
  if (!there.ok) return { ok: false, steps, devices, failure: there.failure, resolved: res.ip, summary: 'Hinweg fehlgeschlagen' };
  // Dienst am Ziel?
  if (spec.service) {
    const arrived = there.arrived ?? '';
    let offers = false;
    if (arrived.startsWith('inet:')) offers = !!ISP.hosts.find((h) => h.ip === arrived.slice(5))?.services.includes(spec.service as never);
    else {
      const ep = net.endpoints.get(arrived);
      const svc = ep?.dev.services;
      offers = !!svc && (spec.service === 'dns' ? !!svc.dns : !!svc[spec.service]);
    }
    if (!offers) return { ok: false, steps, devices, resolved: res.ip, failure: { at: res.ip, text: `${res.ip} ist erreichbar, aber dort läuft kein Dienst für ${spec.label}.`, learn: 'Ein Ping zeigt nur, dass die Netzwerkverbindung funktioniert. Ob ein Dienst (Web, DNS, Datei, Druck) läuft, ist eine eigene Frage – der Port muss auf dem Ziel geöffnet sein.' }, summary: 'Dienst nicht verfügbar' };
  }
  // Rückweg
  if (there.arrived && !there.arrived.startsWith('inet:') && !net.endpoints.has(there.arrived)) return { ok: true, steps, devices, resolved: res.ip, summary: 'erfolgreich' };
  const replyTo = there.natIp ?? src;
  let back: Leg;
  if (there.arrived?.startsWith('inet:')) {
    const ispKey = [...net.endpoints.values()].find((e) => e.kind === 'isp')?.key;
    back = ispKey ? internetForward(net, ispKey, { src: res.ip, dst: replyTo, proto: spec.proto, port: spec.port, established: true }, { ok: false, steps: [], devices: [] }) : { ok: false, steps: [], devices: [], failure: { at: 'Internet', text: 'Kein Rückweg.' } };
  } else back = sendPacket(net, there.arrived!, { src: res.ip, dst: replyTo, proto: spec.proto, port: spec.port, established: true });
  if (back.ok && there.natIp && back.arrived && there.natDev && back.arrived.startsWith(`${there.natDev}:`)) {
    // NAT-Rückübersetzung und Zustellung an den ursprünglichen Absender
    const natDev = net.topo.devices.find((d) => d.id === there.natDev)!;
    const inner = forward(net, natDev, { src: res.ip, dst: src, proto: spec.proto, port: spec.port, established: true }, 16, { ok: false, steps: [`NAT: ${replyTo} → ${src}`], devices: [] });
    back = { ...inner, steps: [...back.steps, ...inner.steps], devices: [...back.devices, ...inner.devices] };
  }
  const allDevices = [...new Set([...devices, ...back.devices])];
  if (!back.ok) return { ok: false, steps: [...steps, '— Rückweg —', ...back.steps], devices: allDevices, resolved: res.ip, failure: back.failure && { ...back.failure, text: `Antwort kommt nicht zurück: ${back.failure.text}` }, summary: 'Rückweg fehlgeschlagen' };
  return { ok: true, steps: [...steps, '— Antwort zurück —', ...back.steps.slice(1)], devices: allDevices, resolved: res.ip, summary: 'erfolgreich' };
}

export interface Goal {
  from: string;
  to: string;
  type: TestType;
  expect: boolean;
  label: string;
}

export function evaluateGoals(topo: Topology, goals: Goal[]): { goal: Goal; pass: boolean; result: TestResult | null }[] {
  const net = buildNetwork(topo);
  return goals.map((goal) => {
    const d = topo.devices.find((x) => x.name === goal.from);
    if (!d) return { goal, pass: false, result: null };
    const result = runTest(net, d.id, goal.to, goal.type);
    return { goal, pass: result.ok === goal.expect, result };
  });
}
