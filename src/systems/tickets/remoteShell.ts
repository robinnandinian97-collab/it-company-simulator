import type { RemoteState } from '@/types/domain';
import { INTERNET_HOSTS } from '@/data/network';
import { inSubnet, isIp } from './scenarios';

/**
 * Kommandozeile einer Fernwartungssitzung beim Kunden.
 * Arbeitet auf einem logischen Netzmodell: Subnetz, Gateway, APIPA, DNS-Server
 * (Domain Controller kennt interne Namen, Router/öffentliche DNS nur externe),
 * Active-Directory-Konten und Druckwarteschlange.
 */
export interface ShellLine {
  text: string;
  cls?: 'ok' | 'warn' | 'err' | 'dim' | 'hl';
  /** Verzögerung vor der Ausgabe in ms (z. B. Ping-Antworten) */
  delay?: number;
}

export interface ShellResult {
  lines: ShellLine[];
  state: RemoteState;
  disconnect?: boolean;
}

type Reach = 'ok' | 'unreachable' | 'timeout' | 'general';

const clientInLan = (r: RemoteState) =>
  r.nic.linkUp && isIp(r.nic.ip) && isIp(r.nic.mask) && inSubnet(r.nic.ip, r.router, r.nic.mask) && inSubnet(r.router, r.nic.ip, r.nic.mask);

const lanHost = (r: RemoteState, ip: string) => r.hosts.find((h) => h.ip === ip);
const apipa = (ip: string) => ip.startsWith('169.254.');

function reach(r: RemoteState, target: string): Reach {
  if (!r.nic.linkUp) return 'general';
  if (target === r.nic.ip || target === '127.0.0.1') return 'ok';
  if (apipa(r.nic.ip)) return 'general';
  if (!isIp(r.nic.ip)) return 'general';
  if (inSubnet(target, r.nic.ip, r.nic.mask)) {
    return clientInLan(r) && lanHost(r, target) ? 'ok' : 'unreachable';
  }
  // Ziel außerhalb des eigenen Subnetzes → Standardgateway nötig
  if (!r.nic.gateway || !isIp(r.nic.gateway)) return 'general';
  if (!inSubnet(r.nic.gateway, r.nic.ip, r.nic.mask)) return 'general';
  if (r.nic.gateway !== r.router || !clientInLan(r)) return 'unreachable';
  if (INTERNET_HOSTS.some((h) => h.ip === target)) return 'ok';
  return 'timeout';
}

interface Resolution {
  ip: string | null;
  server: string | null;
  error?: 'timeout' | 'nxdomain' | 'noserver';
}

function resolve(r: RemoteState, raw: string): Resolution {
  const name = raw.toLowerCase().replace(/\.$/, '');
  if (isIp(name)) return { ip: name, server: null };
  const server = r.nic.dns[0];
  if (!server) return { ip: null, server: null, error: 'noserver' };
  if (reach(r, server) !== 'ok') return { ip: null, server, error: 'timeout' };
  const isDc = server === `${r.net}.10` && r.hosts.some((h) => h.name === 'dc01');
  const isRouter = server === r.router;
  const isPublic = INTERNET_HOSTS.some((h) => h.ip === server);
  if (!isDc && !isRouter && !isPublic) return { ip: null, server, error: 'timeout' };
  const hasDc = r.hosts.some((h) => h.name === 'dc01');
  // interne Namen: DC immer, Router nur ohne Domäne (Heimnetz-Namensauflösung)
  if (isDc || (isRouter && !hasDc)) {
    const short = name.endsWith(`.${r.domain}`) ? name.slice(0, -(r.domain.length + 1)) : name;
    const h = r.hosts.find((x) => x.name === short);
    if (h) return { ip: h.ip, server };
    if (short === r.host.toLowerCase()) return { ip: r.nic.ip, server };
  }
  const ext = INTERNET_HOSTS.find((h) => h.fqdn === name || h.hostname === name);
  if (ext) return { ip: ext.ip, server };
  if (['www.google.de', 'google.de', 'www.wikipedia.org'].includes(name)) return { ip: '142.250.185.67', server };
  return { ip: null, server, error: 'nxdomain' };
}

function ping(r: RemoteState, target: string, count: number): ShellLine[] {
  const out: ShellLine[] = [];
  const res = resolve(r, target);
  if (!res.ip) {
    return [{ text: `Ping-Anforderung konnte Host "${target}" nicht finden. Überprüfen Sie den Namen, und versuchen Sie es erneut.`, cls: 'err' }];
  }
  const ip = res.ip;
  const rs = ip === '142.250.185.67' ? (reach(r, '8.8.8.8') === 'ok' ? 'ok' : reach(r, '8.8.8.8')) : reach(r, ip);
  if (rs === 'general') return [{ text: 'PING: Fehler bei der Übertragung. Allgemeiner Fehler.', cls: 'err' }];
  out.push({ text: `Ping wird ausgeführt für ${isIp(target) ? ip : `${target} [${ip}]`} mit 32 Bytes Daten:` });
  let received = 0;
  for (let i = 0; i < count; i++) {
    if (rs === 'ok') {
      received++;
      const t = ip.startsWith(r.net) ? 1 : 12 + Math.floor(Math.random() * 6);
      out.push({ text: `Antwort von ${ip}: Bytes=32 Zeit${t <= 1 ? '<1' : '='}${t <= 1 ? '' : t}ms TTL=${ip.startsWith(r.net) ? 64 : 117}`, cls: 'ok', delay: 450 });
    } else if (rs === 'unreachable') out.push({ text: `Antwort von ${r.nic.ip}: Zielhost nicht erreichbar.`, cls: 'warn', delay: 450 });
    else out.push({ text: 'Zeitüberschreitung der Anforderung.', cls: 'warn', delay: 900 });
  }
  out.push({ text: '' });
  out.push({ text: `Ping-Statistik für ${ip}:` });
  out.push({ text: `    Pakete: Gesendet = ${count}, Empfangen = ${received}, Verloren = ${count - received} (${Math.round(((count - received) / count) * 100)}% Verlust)` });
  return out;
}

const HELP: ShellLine[] = [
  { text: 'Verfügbare Befehle in dieser Sitzung:', cls: 'hl' },
  { text: '  ipconfig [/all | /renew | /release | /flushdns]' },
  { text: '  ping <ziel> [-n anzahl]        nslookup <name>        tracert <ziel>' },
  { text: '  netsh interface ip set address name="Ethernet" source=dhcp' },
  { text: '  netsh interface ip set address name="Ethernet" static <ip> <maske> <gateway>' },
  { text: '  netsh interface ip set dns name="Ethernet" static <dns-ip> | source=dhcp' },
  { text: '  Get-ADUser <name> -Properties *     Unlock-ADAccount -Identity <name>' },
  { text: '  Enable-ADAccount -Identity <name>   net user <name> [<kennwort>] /domain' },
  { text: '  Get-Printer   Get-PrintJob -PrinterName <name>   Restart-Service Spooler' },
  { text: '  net stop spooler   net start spooler' },
  { text: '  hostname   whoami   cls   exit' },
];

/** Argument nach einem Schlüsselwort (name=, Position) aus einem netsh-Befehl lesen */
function netshArgs(tokens: string[]): { mode: 'dhcp' | 'static' | null; values: string[] } {
  const lower = tokens.map((t) => t.toLowerCase());
  const values = tokens.filter((t) => isIp(t));
  if (lower.some((t) => t === 'source=dhcp' || t === 'dhcp')) return { mode: 'dhcp', values };
  if (lower.some((t) => t === 'static' || t === 'source=static')) return { mode: 'static', values };
  return { mode: null, values };
}

function lease(r: RemoteState): void {
  const hasDc = r.hosts.some((h) => h.name === 'dc01');
  const last = 100 + (Number(r.nic.ip.split('.')[3]) % 100 || 42);
  r.nic.ip = `${r.net}.${last}`;
  r.nic.mask = '255.255.255.0';
  r.nic.gateway = r.router;
  r.nic.dns = [hasDc ? `${r.net}.10` : r.router];
}

export function runRemoteCommand(input: string, state: RemoteState): ShellResult {
  const r: RemoteState = structuredClone(state);
  const line = input.trim();
  const tokens = line.match(/"[^"]*"|\S+/g)?.map((t) => t.replace(/^"|"$/g, '')) ?? [];
  const cmd = (tokens[0] ?? '').toLowerCase();
  const lowerLine = line.toLowerCase();
  const lines: ShellLine[] = [];
  const isDc = r.host.toUpperCase().startsWith('DC');
  const done = (): ShellResult => ({ lines, state: r });
  if (!cmd) return done();

  // ---------- Netzwerk-Diagnose
  if (cmd === 'ipconfig') {
    const arg = (tokens[1] ?? '').toLowerCase();
    if (arg === '/renew') {
      if (!r.nic.dhcp) {
        lines.push({ text: 'Für den Adapter "Ethernet" ist DHCP nicht aktiviert. Der Vorgang ist fehlgeschlagen.', cls: 'err' });
        return done();
      }
      lease(r);
      lines.push({ text: 'DHCP-Lease wird erneuert …', cls: 'dim', delay: 600 });
      lines.push({ text: `Neue Adresse vom DHCP-Server ${r.router} erhalten: ${r.nic.ip}`, cls: 'ok', delay: 300 });
      return done();
    }
    if (arg === '/release') {
      if (!r.nic.dhcp) {
        lines.push({ text: 'Für den Adapter "Ethernet" ist DHCP nicht aktiviert.', cls: 'err' });
        return done();
      }
      r.nic.ip = '0.0.0.0';
      r.nic.gateway = '';
      lines.push({ text: 'Die IP-Adresse des Adapters "Ethernet" wurde freigegeben.' });
      return done();
    }
    if (arg === '/flushdns') {
      lines.push({ text: 'Der DNS-Auflösungscache wurde geleert.', cls: 'ok' });
      return done();
    }
    r.analyzed = true;
    const all = arg === '/all';
    lines.push({ text: 'Windows-IP-Konfiguration' }, { text: '' });
    if (all) lines.push({ text: `   Hostname  . . . . . . . . . . . . : ${r.host}` }, { text: `   Primäres DNS-Suffix . . . . . . . : ${r.domain}` }, { text: '' });
    lines.push({ text: 'Ethernet-Adapter Ethernet:' }, { text: '' });
    if (!r.nic.linkUp) {
      lines.push({ text: '   Medienstatus. . . . . . . . . . . : Medium getrennt', cls: 'warn' });
      return done();
    }
    if (all) lines.push({ text: `   DHCP aktiviert. . . . . . . . . . : ${r.nic.dhcp ? 'Ja' : 'Nein'}` });
    lines.push({ text: `   IPv4-Adresse  . . . . . . . . . . : ${r.nic.ip}${apipa(r.nic.ip) ? ' (Autokonfiguration)' : ''}`, cls: apipa(r.nic.ip) ? 'warn' : undefined });
    lines.push({ text: `   Subnetzmaske  . . . . . . . . . . : ${r.nic.mask}` });
    lines.push({ text: `   Standardgateway . . . . . . . . . : ${r.nic.gateway}` });
    if (all) {
      if (r.nic.dhcp && !apipa(r.nic.ip)) lines.push({ text: `   DHCP-Server . . . . . . . . . . . : ${r.router}` });
      lines.push({ text: `   DNS-Server  . . . . . . . . . . . : ${r.nic.dns.join(', ') || '–'}` });
    }
    return done();
  }

  if (cmd === 'ping') {
    r.analyzed = true;
    const target = tokens.slice(1).find((t) => !t.startsWith('-') && !/^\d+$/.test(t));
    const nIdx = tokens.findIndex((t) => t.toLowerCase() === '-n');
    const count = nIdx >= 0 ? Math.max(1, Math.min(10, Number(tokens[nIdx + 1]) || 4)) : 4;
    if (!target) lines.push({ text: 'Syntax: ping <Ziel> [-n Anzahl]', cls: 'err' });
    else lines.push(...ping(r, target, count));
    return done();
  }

  if (cmd === 'nslookup') {
    r.analyzed = true;
    const name = tokens[1];
    const server = r.nic.dns[0];
    if (!name) {
      lines.push({ text: 'Syntax: nslookup <Name>', cls: 'err' });
      return done();
    }
    if (!server) {
      lines.push({ text: '*** Standardserver sind nicht verfügbar.', cls: 'err' });
      return done();
    }
    const res = resolve(r, name);
    lines.push({ text: `Server:  ${server === `${r.net}.10` ? `dc01.${r.domain}` : 'UnKnown'}` }, { text: `Address:  ${server}` }, { text: '' });
    if (res.error === 'timeout') {
      lines.push({ text: 'DNS request timed out.', cls: 'err', delay: 900 }, { text: '    timeout was 2 seconds.', cls: 'err' }, { text: `*** Zeitüberschreitung bei Anforderung an ${server}.`, cls: 'err' });
    } else if (res.error === 'nxdomain' || !res.ip) {
      lines.push({ text: `*** ${server} wurde ${name} nicht gefunden: Non-existent domain`, cls: 'err' });
    } else {
      lines.push({ text: `Name:    ${name.includes('.') ? name : `${name}.${r.domain}`}` }, { text: `Address:  ${res.ip}`, cls: 'ok' });
    }
    return done();
  }

  if (cmd === 'tracert') {
    r.analyzed = true;
    const target = tokens[1];
    const res = target ? resolve(r, target) : null;
    if (!target || !res?.ip) {
      lines.push({ text: `Der Zielname "${target ?? ''}" konnte nicht aufgelöst werden.`, cls: 'err' });
      return done();
    }
    const rs = reach(r, res.ip);
    lines.push({ text: `Routenverfolgung zu ${res.ip} über maximal 30 Hops:` });
    if (rs === 'general') lines.push({ text: 'Allgemeiner Fehler beim Übertragen.', cls: 'err' });
    else if (rs !== 'ok') lines.push({ text: `  1     *        *        *     Zeitüberschreitung der Anforderung.`, cls: 'warn', delay: 700 });
    else {
      if (!res.ip.startsWith(r.net)) lines.push({ text: `  1    <1 ms    <1 ms    <1 ms  ${r.router}`, delay: 300 }, { text: '  2     8 ms     7 ms     8 ms  100.64.0.1', delay: 300 });
      lines.push({ text: `  ${res.ip.startsWith(r.net) ? 1 : 3}    12 ms    11 ms    12 ms  ${res.ip}`, delay: 300 });
      lines.push({ text: 'Ablaufverfolgung beendet.' });
    }
    return done();
  }

  if (cmd === 'netsh') {
    const isDns = lowerLine.includes(' set dns') || lowerLine.includes(' set dnsservers');
    const isAddr = lowerLine.includes(' set address');
    if (!isDns && !isAddr) {
      lines.push({ text: 'Unterstützt: netsh interface ip set address … / netsh interface ip set dns …', cls: 'err' });
      return done();
    }
    const { mode, values } = netshArgs(tokens);
    if (isAddr) {
      if (mode === 'dhcp') {
        r.nic.dhcp = true;
        lease(r);
        lines.push({ text: 'Ok.', cls: 'ok' }, { text: `(DHCP aktiviert – neue Adresse ${r.nic.ip} vom Router erhalten)`, cls: 'dim', delay: 500 });
      } else if (mode === 'static' && values.length >= 2) {
        const [ip, mask, gw] = values;
        if (ip === r.router || r.hosts.some((h) => h.ip === ip)) {
          lines.push({ text: `Warnung: Die Adresse ${ip} wird bereits von einem anderen Gerät verwendet (Adresskonflikt).`, cls: 'warn' });
        }
        r.nic.dhcp = false;
        r.nic.ip = ip;
        r.nic.mask = mask;
        r.nic.gateway = gw ?? '';
        lines.push({ text: 'Ok.', cls: 'ok' });
      } else lines.push({ text: 'Syntax: … set address name="Ethernet" static <IP> <Maske> <Gateway>  oder  source=dhcp', cls: 'err' });
    } else {
      if (mode === 'dhcp') {
        r.nic.dns = r.nic.dhcp || clientInLan(r) ? [r.hosts.some((h) => h.name === 'dc01') ? `${r.net}.10` : r.router] : [];
        lines.push({ text: 'Ok.', cls: 'ok' });
      } else if (values.length >= 1) {
        r.nic.dns = [values[0]];
        lines.push({ text: 'Ok.', cls: 'ok' });
      } else lines.push({ text: 'Syntax: … set dns name="Ethernet" static <DNS-IP>  oder  source=dhcp', cls: 'err' });
    }
    return done();
  }

  // ---------- Active Directory
  const adName = (): string | undefined => {
    const i = tokens.findIndex((t) => t.toLowerCase() === '-identity');
    return (i >= 0 ? tokens[i + 1] : tokens[1])?.toLowerCase();
  };
  if (['get-aduser', 'unlock-adaccount', 'enable-adaccount', 'disable-adaccount'].includes(cmd)) {
    if (!isDc) {
      lines.push({ text: `Die Benennung "${tokens[0]}" wurde nicht als Name eines Cmdlet erkannt. (Modul ActiveDirectory ist auf diesem PC nicht installiert – auf dem Domain Controller ausführen.)`, cls: 'err' });
      return done();
    }
    const name = adName();
    const acc = r.account && r.account.name === name ? r.account : null;
    if (!name) {
      lines.push({ text: 'Bitte einen Benutzernamen angeben, z. B. -Identity mueller', cls: 'err' });
      return done();
    }
    if (!acc) {
      lines.push({ text: `Get-ADUser : Ein Objekt mit der Identität "${name}" wurde unter "DC=${r.domain.replace('.', ',DC=')}" nicht gefunden.`, cls: 'err' });
      return done();
    }
    if (cmd === 'get-aduser') {
      r.analyzed = true;
      lines.push(
        { text: `DistinguishedName : CN=${name},OU=Mitarbeiter,DC=${r.domain.replace('.', ',DC=')}` },
        { text: `Enabled           : ${acc.enabled ? 'True' : 'False'}`, cls: acc.enabled ? undefined : 'warn' },
        { text: `LockedOut         : ${acc.locked ? 'True' : 'False'}`, cls: acc.locked ? 'warn' : undefined },
        { text: `PasswordExpired   : ${acc.pwExpired ? 'True' : 'False'}`, cls: acc.pwExpired ? 'warn' : undefined },
        { text: `SamAccountName    : ${name}` },
        { text: `BadLogonCount     : ${acc.locked ? 10 : 0}` },
      );
    } else if (cmd === 'unlock-adaccount') {
      acc.locked = false;
      lines.push({ text: '(Konto entsperrt)', cls: 'ok' });
    } else if (cmd === 'enable-adaccount') {
      acc.enabled = true;
      lines.push({ text: '(Konto aktiviert)', cls: 'ok' });
    } else {
      acc.enabled = false;
      lines.push({ text: '(Konto deaktiviert)', cls: 'warn' });
    }
    return done();
  }

  if (cmd === 'net' && (tokens[1] ?? '').toLowerCase() === 'user') {
    const name = tokens[2]?.toLowerCase();
    const domainFlag = tokens.some((t) => t.toLowerCase() === '/domain');
    const pw = tokens[3] && !tokens[3].startsWith('/') ? tokens[3] : undefined;
    if (!name) {
      lines.push({ text: 'Syntax: net user <Name> [<Kennwort>] /domain', cls: 'err' });
      return done();
    }
    const acc = r.account && r.account.name === name ? r.account : null;
    if (!acc || (!domainFlag && !isDc)) {
      lines.push({ text: `Der Benutzername konnte nicht gefunden werden.${domainFlag ? '' : ' (Domänenkonten mit /domain abfragen)'}`, cls: 'err' });
      return done();
    }
    if (pw) {
      const complex = pw.length >= 8 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[\d\W]/.test(pw);
      if (!complex) {
        lines.push({ text: 'Systemfehler 2245: Das Kennwort entspricht nicht den Kennwortrichtlinien (Länge mindestens 8, Groß-/Kleinbuchstaben, Ziffer oder Sonderzeichen).', cls: 'err' });
        return done();
      }
      acc.pwExpired = false;
      lines.push({ text: 'Der Befehl wurde erfolgreich ausgeführt.', cls: 'ok' });
      return done();
    }
    r.analyzed = true;
    lines.push(
      { text: `Benutzername                 ${name}` },
      { text: `Konto aktiv                  ${acc.enabled ? (acc.locked ? 'Gesperrt' : 'Ja') : 'Nein'}`, cls: acc.locked || !acc.enabled ? 'warn' : undefined },
      { text: `Kennwort abgelaufen          ${acc.pwExpired ? 'Ja' : 'Nein'}`, cls: acc.pwExpired ? 'warn' : undefined },
      { text: 'Der Befehl wurde erfolgreich ausgeführt.' },
    );
    return done();
  }

  // ---------- Drucker
  if (cmd === 'get-printer') {
    r.analyzed = true;
    if (!r.printer) {
      lines.push({ text: 'Name                     PrinterStatus  PortName' }, { text: 'Microsoft Print to PDF   Normal         PORTPROMPT:' });
      return done();
    }
    lines.push(
      { text: 'Name                     PrinterStatus  PortName' },
      { text: `${r.printer.name.padEnd(25)}${(r.printer.spoolerStuck ? 'Error' : 'Normal').padEnd(15)}IP_${r.printer.ip}`, cls: r.printer.spoolerStuck ? 'warn' : undefined },
      { text: 'Microsoft Print to PDF   Normal         PORTPROMPT:' },
    );
    return done();
  }
  if (cmd === 'get-printjob') {
    r.analyzed = true;
    if (!r.printer) return done();
    if (!r.printer.jobs.length) lines.push({ text: '(keine Druckaufträge)', cls: 'dim' });
    r.printer.jobs.forEach((j, i) => lines.push({ text: `Id ${i + 1}   ${j}`, cls: i === 0 && r.printer!.spoolerStuck ? 'warn' : undefined }));
    return done();
  }
  const spoolerRestart = () => {
    if (r.printer) {
      r.printer.spoolerStuck = false;
      r.printer.jobs = r.printer.jobs.slice(1).map((j) => j.replace('Angehalten', 'Wird gedruckt'));
    }
  };
  if (cmd === 'restart-service' && (tokens[1] ?? '').toLowerCase() === 'spooler') {
    spoolerRestart();
    lines.push({ text: 'WARNUNG: Warten auf Beenden des Diensts "Druckwarteschlange (Spooler)"...', cls: 'dim', delay: 500 }, { text: '(Dienst neu gestartet)', cls: 'ok' });
    return done();
  }
  if (cmd === 'net' && ['stop', 'start'].includes((tokens[1] ?? '').toLowerCase()) && (tokens[2] ?? '').toLowerCase() === 'spooler') {
    if (tokens[1].toLowerCase() === 'stop') {
      if (r.printer) r.printer.spoolerStopped = true;
      lines.push({ text: 'Druckwarteschlange wird beendet.', delay: 300 }, { text: 'Druckwarteschlange wurde erfolgreich beendet.', cls: 'ok' });
    } else {
      if (r.printer?.spoolerStopped) {
        r.printer.spoolerStopped = false;
        spoolerRestart();
      }
      lines.push({ text: 'Druckwarteschlange wird gestartet.', delay: 300 }, { text: 'Druckwarteschlange wurde erfolgreich gestartet.', cls: 'ok' });
    }
    return done();
  }

  // ---------- Allgemein
  if (cmd === 'help' || cmd === '?') {
    lines.push(...HELP);
    return done();
  }
  if (cmd === 'hostname') {
    lines.push({ text: r.host });
    return done();
  }
  if (cmd === 'whoami') {
    lines.push({ text: `${r.domain.split('.')[0]}\\${r.user}` });
    return done();
  }
  if (cmd === 'exit') return { lines: [{ text: 'Fernwartungssitzung beendet.', cls: 'dim' }], state: r, disconnect: true };

  lines.push({ text: `"${tokens[0]}" ist kein bekannter Befehl. "help" zeigt die verfügbaren Befehle.`, cls: 'err' });
  return done();
}
