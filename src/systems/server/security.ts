import type { ServerEnv } from './model';
import { rsop, rule321 } from './logic';

/**
 * IT-Sicherheit einer Umgebung: Schutzmaßnahmen, Ereignisprotokoll, Sicherheitsvorfälle
 * und ein Audit nach typischen Anforderungen (angelehnt an BSI IT-Grundschutz).
 */
export type SecLevel = 'info' | 'warn' | 'crit';

export interface SecEvent {
  /** Anzeigezeit, z. B. "Tag 3, 02:14" oder "heute 07:58" */
  time: string;
  source: string;
  /** Windows-Ereignis-ID bzw. Kategorie */
  eventId: string;
  level: SecLevel;
  text: string;
}

export interface Client {
  name: string;
  user: string;
  isolated: boolean;
  infected: boolean;
}

export type IncidentKind = 'phishing' | 'bruteforce' | 'ransomware' | 'miner';

export interface Incident {
  kind: IncidentKind;
  title: string;
  description: string;
  /** absolute Spielminute des Beginns (nur eigene Firma) */
  started: number;
  deadline: number;
  /** betroffenes Konto / Gerät / Angreifer-IP / Absenderdomain */
  account?: string;
  client?: string;
  attackerIp?: string;
  senderDomain?: string;
  share?: string;
}

export interface SecState {
  mfa: boolean;
  edr: boolean;
  mailSandbox: boolean;
  awareness: boolean;
  /** gesperrte Absenderdomains */
  mailBlock: string[];
  /** an der Perimeter-Firewall gesperrte Adressen */
  blockedIps: string[];
  /** Portweiterleitungen am Internet-Router */
  portForwards: { port: number; service: string; target: string }[];
  /** fehlende Updates je Windows-Server */
  updates: Record<string, { missing: number; critical: number }>;
  clients: Client[];
  /** Konten, deren Sitzungen/Tokens widerrufen wurden */
  revoked: string[];
  events: SecEvent[];
  incident: Incident | null;
  dsgvoReported: boolean;
  auditRun: boolean;
}

export const SSHD_WEAK = '# /etc/ssh/sshd_config\nPort 22\nPermitRootLogin yes\nPasswordAuthentication yes\nX11Forwarding yes';

export const PORT_SERVICES: Record<number, string> = { 22: 'SSH', 80: 'HTTP', 443: 'HTTPS', 445: 'SMB (Dateifreigaben)', 3389: 'RDP (Remotedesktop)', 25: 'SMTP' };

export function defaultSec(env: ServerEnv, opts: Partial<SecState> = {}): SecState {
  const updates: SecState['updates'] = {};
  for (const s of env.servers) if (s.os === 'windows') updates[s.name] = { missing: 14, critical: 3 };
  const clients: Client[] = env.users
    .filter((u) => u.sam !== 'administrator')
    .map((u, i) => ({ name: `PC-${String(i + 1).padStart(2, '0')}`, user: u.sam, isolated: false, infected: false }));
  return {
    mfa: false,
    edr: false,
    mailSandbox: false,
    awareness: false,
    mailBlock: [],
    blockedIps: [],
    portForwards: [{ port: 443, service: 'HTTPS', target: env.servers.find((s) => s.os === 'linux')?.name ?? 'SRV-01' }],
    updates,
    clients,
    revoked: [],
    events: [
      { time: 'heute 07:02', source: 'SRV-01', eventId: '4624', level: 'info', text: 'Anmeldung erfolgreich: administrator (Konsole)' },
      { time: 'heute 07:30', source: 'SRV-01', eventId: '7036', level: 'info', text: 'Dienst „Windows Update“ wurde gestartet' },
    ],
    incident: null,
    dsgvoReported: false,
    auditRun: false,
    ...opts,
  };
}

/** Sicherheitszustand anlegen, falls er fehlt (ältere Spielstände, eigene Firma) */
export function ensureSec(env: ServerEnv): SecState {
  if (!env.sec) env.sec = defaultSec(env);
  for (const l of Object.values(env.linux)) {
    if (!l.files.some((f) => f.path === '/etc/ssh/sshd_config')) {
      if (!l.files.some((f) => f.path === '/etc/ssh')) l.files.push({ path: '/etc/ssh', dir: true, owner: 'root', group: 'root', mode: 755, sizeMb: 0 });
      l.files.push({ path: '/etc/ssh/sshd_config', dir: false, owner: 'root', group: 'root', mode: 644, sizeMb: 0, content: SSHD_WEAK });
    }
    if (!l.files.some((f) => f.path === '/var/log/auth.log')) l.files.push({ path: '/var/log/auth.log', dir: false, owner: 'root', group: 'adm', mode: 640, sizeMb: 1, content: 'Nov 17 07:58:10 lnx-01 sshd[912]: Accepted publickey for admin from 10.0.0.50 port 51522 ssh2' });
    if (!l.files.some((f) => f.path === '/tmp')) l.files.push({ path: '/tmp', dir: true, owner: 'root', group: 'root', mode: 1777, sizeMb: 0 });
    l.upgrades ??= { total: 18, security: 5 };
    l.ufw ??= { enabled: false, rules: [] };
  }
  return env.sec;
}

// ---------------------------------------------------------------- Linux-Hilfen
const sshdEffective = (env: ServerEnv, srv: string): string => {
  const l = env.linux[srv];
  return l?.sshdLoaded ?? l?.files.find((f) => f.path === '/etc/ssh/sshd_config')?.content ?? '';
};
export const rootLoginOff = (env: ServerEnv, srv: string): boolean => /^\s*PermitRootLogin\s+no\b/m.test(sshdEffective(env, srv));
export const passwordAuthOff = (env: ServerEnv, srv: string): boolean => /^\s*PasswordAuthentication\s+no\b/m.test(sshdEffective(env, srv));
export const hasFail2ban = (env: ServerEnv, srv: string): boolean => !!env.linux[srv]?.services.some((s) => s.name === 'fail2ban' && s.active);
export const ufwOn = (env: ServerEnv, srv: string): boolean => !!env.linux[srv]?.ufw?.enabled;

// ---------------------------------------------------------------- Audit
export interface AuditCheck {
  id: string;
  category: 'Zugänge' | 'Perimeter & Patches' | 'Endgeräte & Mail' | 'Daten & Backup' | 'Linux';
  label: string;
  ok: boolean;
  weight: number;
  hint: string;
}

const domainSetting = (env: ServerEnv, key: 'pwMinLength' | 'lockoutThreshold'): number | undefined => {
  for (const g of [...env.gpos].reverse()) if (g.enabled && g.links.includes('@domain') && typeof g.settings[key] === 'number') return g.settings[key] as number;
  return undefined;
};

export function audit(env: ServerEnv): { checks: AuditCheck[]; score: number; grade: string } {
  const sec = env.sec ?? defaultSec(env);
  const sample = env.users.find((u) => u.ou === 'Mitarbeiter')?.sam ?? env.users[0]?.sam ?? '';
  const pw = domainSetting(env, 'pwMinLength') ?? 0;
  const lock = domainSetting(env, 'lockoutThreshold') ?? 0;
  const exposed = sec.portForwards.filter((p) => p.port === 3389 || p.port === 445 || (p.port === 22 && !(rootLoginOff(env, p.target) && hasFail2ban(env, p.target))));
  const admins = env.users.filter((u) => u.enabled && u.groups.includes('Domänen-Admins')).length;
  const openShares = env.shares.filter((sh) => ['Jeder', 'Authentifizierte Benutzer', 'Domänen-Benutzer'].some((p) => sh.ntfs.some((a) => a.principal === p && !a.deny && a.right === 'full')));
  const unprotected = env.shares.filter((sh) => {
    const src = `Freigabe ${sh.name}`;
    return !(rule321(env, src).ok && env.backup.jobs.some((j) => j.source === src && j.restoreTested));
  });
  const lx = env.servers.filter((s) => s.os === 'linux').map((s) => s.name);
  const checks: AuditCheck[] = [
    { id: 'pw', category: 'Zugänge', label: 'Kennwörter mindestens 12 Zeichen (Default Domain Policy)', ok: pw >= 12, weight: 8, hint: `aktuell ${pw || 'nicht festgelegt'} – Gruppenrichtlinien → Default Domain Policy → Minimale Kennwortlänge` },
    { id: 'lock', category: 'Zugänge', label: 'Kontosperrung nach höchstens 10 Fehlversuchen', ok: lock > 0 && lock <= 10, weight: 7, hint: `aktuell ${lock || 'aus'} – schützt vor Passwort-Raten` },
    { id: 'mfa', category: 'Zugänge', label: 'Mehr-Faktor-Authentisierung für Fernzugriff und Cloud', ok: sec.mfa, weight: 10, hint: 'Ein gestohlenes Kennwort allein reicht dann nicht mehr' },
    { id: 'admins', category: 'Zugänge', label: 'Höchstens 2 aktive Domänen-Administratoren', ok: admins <= 2, weight: 5, hint: `aktuell ${admins} – Prinzip der minimalen Rechte` },
    { id: 'perimeter', category: 'Perimeter & Patches', label: 'Kein RDP/SMB direkt aus dem Internet erreichbar', ok: exposed.length === 0, weight: 12, hint: exposed.length ? `offen: ${exposed.map((p) => `${p.port}/${PORT_SERVICES[p.port] ?? ''} → ${p.target}`).join(', ')} – Fernzugriff nur über VPN` : 'nur nötige Dienste veröffentlicht' },
    { id: 'patch', category: 'Perimeter & Patches', label: 'Keine fehlenden kritischen Sicherheitsupdates', ok: Object.values(sec.updates).every((u) => u.critical === 0) && lx.every((n) => (env.linux[n]?.upgrades?.security ?? 0) === 0), weight: 10, hint: 'Patchmanagement: Updates zeitnah, kritische sofort' },
    { id: 'fw', category: 'Perimeter & Patches', label: 'Windows-Firewall per Gruppenrichtlinie erzwungen', ok: sample ? rsop(env, sample).firewallOn?.value === true : false, weight: 4, hint: 'Gruppenrichtlinien → „Windows-Firewall erzwingen“ für die Domäne' },
    { id: 'edr', category: 'Endgeräte & Mail', label: 'Endpoint-Schutz (EDR/Virenschutz) auf allen Geräten', ok: sec.edr, weight: 8, hint: 'erkennt und stoppt Schadsoftware, meldet Auffälligkeiten' },
    { id: 'mail', category: 'Endgeräte & Mail', label: 'E-Mail-Filter mit Anhang-Sandbox', ok: sec.mailSandbox, weight: 6, hint: 'Phishing ist der häufigste Einstieg für Angreifer' },
    { id: 'awareness', category: 'Endgeräte & Mail', label: 'Mitarbeiter in Security-Awareness geschult', ok: sec.awareness, weight: 6, hint: 'Menschen erkennen Phishing nur, wenn sie es geübt haben' },
    { id: 'usb', category: 'Endgeräte & Mail', label: 'USB-Wechseldatenträger für Mitarbeiter gesperrt', ok: sample ? rsop(env, sample).usbBlocked?.value === true : false, weight: 3, hint: 'Gruppenrichtlinien → Wechseldatenträger sperren' },
    { id: 'backup', category: 'Daten & Backup', label: 'Alle Freigaben nach 3-2-1 gesichert, Wiederherstellung getestet', ok: env.shares.length > 0 && unprotected.length === 0, weight: 12, hint: unprotected.length ? `ungeschützt: ${unprotected.map((s) => s.name).join(', ')}` : 'Offline-/Offsite-Kopie schützt auch vor Ransomware' },
    { id: 'shares', category: 'Daten & Backup', label: 'Keine Freigabe mit Vollzugriff für alle', ok: openShares.length === 0, weight: 5, hint: openShares.length ? `betroffen: ${openShares.map((s) => s.name).join(', ')}` : 'Rechte nach Need-to-know' },
  ];
  if (lx.length) {
    checks.push(
      { id: 'ssh', category: 'Linux', label: 'SSH: kein Root-Login, fail2ban aktiv', ok: lx.every((n) => rootLoginOff(env, n) && hasFail2ban(env, n)), weight: 6, hint: 'PermitRootLogin no in /etc/ssh/sshd_config (danach ssh neu starten), fail2ban sperrt Angreifer' },
      { id: 'ufw', category: 'Linux', label: 'Host-Firewall (ufw) aktiv', ok: lx.every((n) => ufwOn(env, n)), weight: 4, hint: 'ufw allow 22/tcp, 80/tcp, 443/tcp → ufw enable' },
    );
  }
  const total = checks.reduce((a, c) => a + c.weight, 0);
  const score = Math.round((checks.filter((c) => c.ok).reduce((a, c) => a + c.weight, 0) / total) * 100);
  const grade = score >= 90 ? 'sehr gut' : score >= 75 ? 'gut' : score >= 55 ? 'ausreichend' : score >= 35 ? 'mangelhaft' : 'ungenügend';
  return { checks, score, grade };
}

// ---------------------------------------------------------------- Aktionen (bearbeiten eine Kopie)
export function installUpdates(env: ServerEnv, server: string): string | null {
  const sec = ensureSec(env);
  const u = sec.updates[server];
  if (!u || (u.missing === 0 && u.critical === 0)) return 'Auf diesem Server fehlen keine Updates.';
  sec.updates[server] = { missing: 0, critical: 0 };
  sec.events.unshift({ time: 'jetzt', source: server, eventId: '19', level: 'info', text: `Installation erfolgreich: ${u.missing} Updates (davon ${u.critical} kritisch), Neustart im Wartungsfenster durchgeführt` });
  return null;
}

export function setIsolated(env: ServerEnv, client: string, isolated: boolean): void {
  const c = ensureSec(env).clients.find((x) => x.name === client);
  if (c) c.isolated = isolated;
}

export function reimage(env: ServerEnv, client: string): string | null {
  const c = ensureSec(env).clients.find((x) => x.name === client);
  if (!c) return 'Gerät nicht gefunden.';
  if (!c.isolated) return 'Ein infiziertes Gerät wird erst isoliert, dann neu aufgesetzt (sonst verbreitet sich die Schadsoftware weiter).';
  c.infected = false;
  return null;
}

/** Freigabe aus der Sicherung wiederherstellen */
export function restoreShare(env: ServerEnv, shareName: string): { ok: boolean; message: string } {
  const sec = ensureSec(env);
  const share = env.shares.find((s) => s.name === shareName);
  if (!share) return { ok: false, message: 'Freigabe nicht gefunden.' };
  const infectedOnline = sec.clients.some((c) => c.infected && !c.isolated);
  if (infectedOnline) return { ok: false, message: 'Ein infiziertes Gerät ist noch im Netz – es würde die wiederhergestellten Dateien sofort erneut verschlüsseln. Zuerst isolieren!' };
  const src = `Freigabe ${shareName}`;
  const jobs = env.backup.jobs.filter((j) => j.source === src && j.lastResult === 'ok');
  if (!jobs.length) return { ok: false, message: 'Es gibt keine erfolgreiche Sicherung dieser Freigabe – die Daten sind verloren.' };
  const clean = jobs.find((j) => !j.dirty || j.retentionDays >= 2);
  if (!clean) return { ok: false, message: 'Die einzige vorhandene Sicherung enthält bereits verschlüsselte Dateien und ältere Versionen werden nicht aufbewahrt.' };
  share.encrypted = false;
  sec.events.unshift({ time: 'jetzt', source: share.server, eventId: 'Backup', level: 'info', text: `Freigabe ${shareName} aus „${clean.name}“ (Stand vor dem Angriff) wiederhergestellt` });
  return { ok: true, message: `Freigabe ${shareName} aus der Sicherung „${clean.name}“ wiederhergestellt (Version vor dem Angriff).` };
}

// ---------------------------------------------------------------- Vorfälle der eigenen Firma
/** Ist der aktuelle Vorfall eingedämmt und behoben? */
export function incidentResolved(env: ServerEnv): boolean {
  const sec = env.sec;
  const inc = sec?.incident;
  if (!sec || !inc) return true;
  const u = env.users.find((x) => x.sam === inc.account);
  switch (inc.kind) {
    case 'phishing':
      return !!u && (u.mustChangePw || !u.enabled) && sec.revoked.includes(u.sam) && !!inc.senderDomain && sec.mailBlock.includes(inc.senderDomain);
    case 'bruteforce':
      return (!!inc.attackerIp && sec.blockedIps.includes(inc.attackerIp)) || !sec.portForwards.some((p) => p.port === 3389);
    case 'ransomware': {
      const c = sec.clients.find((x) => x.name === inc.client);
      const share = env.shares.find((x) => x.name === inc.share);
      // eingedämmt und behoben: Gerät bereinigt, Daten wiederhergestellt
      return !!c && !c.infected && !share?.encrypted;
    }
    case 'miner':
      return !(env.linux['LNX-01']?.procs ?? []).some((p) => p.malicious) && !Object.values(env.linux['LNX-01']?.cron ?? {}).flat().some((l) => l.includes('.x/'));
  }
}
