import { DOMAIN, HOSTS, INTERNET_HOSTS, ISP_HOPS, WORKSTATION, isValidIPv4, sameSubnet } from '@/data/network';
import type { NetworkHost } from '@/types/domain';
import { gameStore } from '@/state/gameStore';
import { formatClock, weekday } from '@/core/format';

/**
 * Simuliertes Kommandozeilen-Terminal. Befehle arbeiten auf echten logischen
 * Netzwerkdaten (IP-Adressen, Subnetzmaske, DNS-Tabelle, Gateway).
 */
export interface TerminalIO {
  print(text: string, cls?: string): void;
  clear(): void;
  /** Wartet ms; liefert false, wenn der Befehl abgebrochen wurde */
  sleep(ms: number): Promise<boolean>;
  close(): void;
}

type Command = (args: string[], io: TerminalIO) => Promise<void> | void;

const nic = WORKSTATION.nic;

function resolve(name: string): { host: NetworkHost | null; ip: string | null; external: boolean } {
  const q = name.toLowerCase().replace(/\.$/, '');
  if (isValidIPv4(q)) {
    const host = HOSTS.find((h) => h.ip === q) ?? INTERNET_HOSTS.find((h) => h.ip === q) ?? null;
    return { host, ip: q, external: !q.startsWith('192.168.10.') };
  }
  const local = HOSTS.find((h) => h.hostname.toLowerCase() === q || h.fqdn === q || `${h.hostname.toLowerCase()}.${DOMAIN}` === q);
  if (local) return { host: local, ip: local.ip, external: false };
  const ext = INTERNET_HOSTS.find((h) => h.fqdn === q || h.hostname === q);
  if (ext) return { host: ext, ip: ext.ip, external: true };
  return { host: null, ip: null, external: false };
}

const jitter = (base: number) => Math.max(1, Math.round(base + (Math.random() - 0.5) * Math.max(2, base * 0.2)));

const COMMANDS: Record<string, { help: string; run: Command }> = {
  help: {
    help: 'Zeigt diese Hilfe an',
    run: (_a, io) => {
      io.print('Verfügbare Befehle:', 'hl');
      for (const [name, c] of Object.entries(COMMANDS)) io.print(`  ${name.padEnd(12)} ${c.help}`);
      io.print('');
      io.print('Beispiele: ping srv-01 · ping 8.8.8.8 -n 2 · nslookup prn-01 · tracert 8.8.8.8', 'dim');
    },
  },
  ipconfig: {
    help: 'IP-Konfiguration anzeigen (ipconfig /all für Details)',
    run: (args, io) => {
      const all = args.some((a) => a.toLowerCase() === '/all');
      io.print('NexOS-IP-Konfiguration');
      io.print('');
      if (all) {
        io.print(`   Hostname  . . . . . . . . . . . . : ${WORKSTATION.hostname}`);
        io.print(`   Primäres DNS-Suffix . . . . . . . : ${DOMAIN}`);
        io.print('');
      }
      io.print('Ethernet-Adapter Ethernet:');
      io.print('');
      io.print(`   Verbindungsspezifisches DNS-Suffix: ${DOMAIN}`);
      if (all) {
        io.print('   Beschreibung. . . . . . . . . . . : Intel(R) Ethernet Connection I219-V');
        io.print(`   Physische Adresse . . . . . . . . : ${nic.mac}`);
        io.print(`   DHCP aktiviert. . . . . . . . . . : ${nic.dhcp ? 'Ja' : 'Nein'}`);
      }
      io.print(`   IPv4-Adresse  . . . . . . . . . . : ${nic.ip}${all ? '(Bevorzugt)' : ''}`);
      io.print(`   Subnetzmaske  . . . . . . . . . . : ${nic.mask}`);
      if (all) {
        io.print('   Lease erhalten. . . . . . . . . . : heute, 07:58:12');
        io.print('   Lease läuft ab. . . . . . . . . . : in 8 Tagen');
      }
      io.print(`   Standardgateway . . . . . . . . . : ${nic.gateway}`);
      if (all) {
        io.print('   DHCP-Server . . . . . . . . . . . : 192.168.10.10');
        io.print(`   DNS-Server  . . . . . . . . . . . : ${nic.dns?.join(', ')}`);
      }
    },
  },
  ping: {
    help: 'ICMP-Echo an einen Host senden (ping <ziel> [-n anzahl])',
    run: async (args, io) => {
      const target = args.find((a) => !a.startsWith('-') && !/^\d+$/.test(a)) ?? args[0];
      if (!target) {
        io.print('Syntax: ping <Zielname oder IP-Adresse> [-n Anzahl]', 'err');
        return;
      }
      const nIdx = args.findIndex((a) => a.toLowerCase() === '-n');
      const count = nIdx >= 0 ? Math.min(20, Math.max(1, Number(args[nIdx + 1]) || 4)) : 4;
      const { host, ip, external } = resolve(target);
      if (!ip) {
        io.print(`Ping-Anforderung konnte Host "${target}" nicht finden. Überprüfen Sie den Namen, und versuchen Sie es erneut.`, 'err');
        return;
      }
      const shown = host && !isValidIPv4(target) ? `${host.fqdn} [${ip}]` : ip;
      io.print(`Ping wird ausgeführt für ${shown} mit 32 Bytes Daten:`);
      let received = 0;
      let sent = 0;
      const times: number[] = [];
      const sameNet = sameSubnet(ip, nic.ip, nic.mask);
      for (let i = 0; i < count; i++) {
        if (!(await io.sleep(i === 0 ? 300 : 800))) {
          io.print('^C', 'dim');
          break;
        }
        sent++;
        if (host?.respondsToPing) {
          const t = jitter(host.latency);
          times.push(t);
          received++;
          const ttl = external ? 117 : host.ip === nic.ip ? 128 : 64;
          io.print(`Antwort von ${ip}: Bytes=32 Zeit${t <= 1 ? '<1' : '='}${t <= 1 ? '' : t}ms TTL=${ttl}`, 'ok');
        } else if (sameNet) {
          io.print(`Antwort von ${nic.ip}: Zielhost nicht erreichbar.`, 'warn');
        } else {
          io.print('Zeitüberschreitung der Anforderung.', 'warn');
        }
      }
      if (sent === 0) return;
      io.print('');
      io.print(`Ping-Statistik für ${ip}:`);
      io.print(`    Pakete: Gesendet = ${sent}, Empfangen = ${received}, Verloren = ${sent - received} (${Math.round(((sent - received) / sent) * 100)}% Verlust),`);
      if (times.length) {
        io.print('Ca. Zeitangaben in Millisekunden:');
        io.print(`    Minimum = ${Math.min(...times)}ms, Maximum = ${Math.max(...times)}ms, Mittelwert = ${Math.round(times.reduce((a, b) => a + b, 0) / times.length)}ms`);
      }
      if (received > 0 && ip === '192.168.10.10') gameStore.getState().setFlag('ping-srv');
    },
  },
  nslookup: {
    help: 'DNS-Namen auflösen (nslookup <name>)',
    run: async (args, io) => {
      const name = args[0];
      io.print('Server:  srv-01.nexus.local');
      io.print('Address:  192.168.10.10');
      io.print('');
      if (!name) {
        io.print('Syntax: nslookup <Name>', 'err');
        return;
      }
      await io.sleep(250);
      const { host, ip, external } = resolve(name);
      if (!host || !ip) {
        io.print(`*** srv-01.nexus.local wurde ${name} nicht gefunden: Non-existent domain`, 'err');
        return;
      }
      if (isValidIPv4(name)) {
        io.print(`Name:    ${host.fqdn}`);
        io.print(`Address:  ${ip}`);
        return;
      }
      if (external) io.print('Nicht autorisierende Antwort:', 'dim');
      io.print(`Name:    ${host.fqdn}`);
      io.print(`Address:  ${ip}`);
    },
  },
  tracert: {
    help: 'Route zu einem Ziel verfolgen (tracert <ziel>)',
    run: async (args, io) => {
      const target = args[0];
      if (!target) {
        io.print('Syntax: tracert <Zielname oder IP-Adresse>', 'err');
        return;
      }
      const { host, ip, external } = resolve(target);
      if (!ip) {
        io.print(`Der Zielname "${target}" konnte nicht aufgelöst werden.`, 'err');
        return;
      }
      io.print(`Routenverfolgung zu ${host ? `${host.fqdn} [${ip}]` : ip} über maximal 30 Hops:`);
      io.print('');
      const hops: [string, number][] = [];
      if (sameSubnet(ip, nic.ip, nic.mask)) hops.push([ip, host?.latency ?? 1]);
      else {
        hops.push(['gw-01.nexus.local [192.168.10.1]', 1]);
        ISP_HOPS.forEach((h, i) => hops.push([h, 6 + i * 3]));
        hops.push([host ? `${host.fqdn} [${ip}]` : ip, host?.latency ?? 0]);
      }
      for (let i = 0; i < hops.length; i++) {
        if (!(await io.sleep(450))) {
          io.print('^C', 'dim');
          return;
        }
        const [addr, lat] = hops[i];
        const last = i === hops.length - 1;
        if (last && external && !host) {
          io.print(`  ${String(i + 1).padStart(2)}     *        *        *     Zeitüberschreitung der Anforderung.`, 'warn');
          continue;
        }
        const ms = () => {
          const t = jitter(lat);
          return (t <= 1 ? '<1 ms' : `${t} ms`).padStart(6);
        };
        io.print(`  ${String(i + 1).padStart(2)}  ${ms()}  ${ms()}  ${ms()}  ${addr}`);
      }
      io.print('');
      io.print('Ablaufverfolgung beendet.');
    },
  },
  arp: {
    help: 'ARP-Cache anzeigen (arp -a)',
    run: (_a, io) => {
      io.print(`Schnittstelle: ${nic.ip} --- 0x7`);
      io.print('  Internetadresse       Physische Adresse     Typ');
      const macs = ['00-1A-8C-42-11-01', '00-1E-49-7B-20-02', 'B4-2E-99-0C-31-10', '00-11-32-A8-55-12', '30-05-5C-7E-02-20'];
      HOSTS.filter((h) => h.ip !== nic.ip)
        .slice(0, 5)
        .forEach((h, i) => io.print(`  ${h.ip.padEnd(21)} ${macs[i].padEnd(21)} dynamisch`));
      io.print(`  ${'192.168.10.255'.padEnd(21)} ${'FF-FF-FF-FF-FF-FF'.padEnd(21)} statisch`);
    },
  },
  hostname: { help: 'Rechnernamen anzeigen', run: (_a, io) => io.print(WORKSTATION.hostname) },
  whoami: { help: 'Angemeldeten Benutzer anzeigen', run: (_a, io) => io.print(WORKSTATION.user.toLowerCase()) },
  date: {
    help: 'Spieldatum und -uhrzeit anzeigen',
    run: (_a, io) => {
      const t = gameStore.getState().time;
      io.print(`${weekday(t.day)}, Tag ${t.day} · ${formatClock(t.minute)} Uhr`);
    },
  },
  systeminfo: {
    help: 'Systeminformationen anzeigen',
    run: (_a, io) => {
      const rows = [
        ['Hostname', WORKSTATION.hostname],
        ['Betriebssystem', 'NexOS Workstation 11 Pro (Build 26100)'],
        ['Domäne', DOMAIN],
        ['Prozessor', '8 Kerne, 3,8 GHz'],
        ['Arbeitsspeicher', '32.768 MB'],
        ['Systemlaufwerk', 'NVMe-SSD 1 TB (C:)'],
        ['Netzwerkkarte', `1 GbE, ${nic.ip}`],
      ];
      for (const [k, v] of rows) io.print(`${(k + ':').padEnd(20)} ${v}`);
    },
  },
  echo: { help: 'Text ausgeben', run: (args, io) => io.print(args.join(' ')) },
  cls: { help: 'Bildschirm leeren', run: (_a, io) => io.clear() },
  exit: { help: 'Terminal schließen', run: (_a, io) => io.close() },
};

const ALIASES: Record<string, string> = { clear: 'cls', ifconfig: 'ipconfig', traceroute: 'tracert', '?': 'help' };

export async function runCommand(line: string, io: TerminalIO): Promise<void> {
  const parts = line.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return;
  const name = parts[0].toLowerCase();
  const cmd = COMMANDS[ALIASES[name] ?? name];
  if (!cmd) {
    io.print(`"${parts[0]}" ist kein bekannter Befehl. Geben Sie "help" ein, um alle Befehle anzuzeigen.`, 'err');
    if (name === 'ip' || name === 'ifconfig') io.print('Tipp: Unter NexOS heißt der Befehl "ipconfig".', 'dim');
    return;
  }
  try {
    await cmd.run(parts.slice(1), io);
  } catch (err) {
    console.error('[Terminal]', err);
    io.print('Interner Fehler bei der Ausführung des Befehls.', 'err');
  }
}

export const COMMAND_NAMES = Object.keys(COMMANDS);
