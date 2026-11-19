import { baseEnv, linuxServer, linuxState, type ServerEnv } from './model';
import { rule321 } from './logic';
import { SSHD_WEAK, audit, defaultSec, hasFail2ban, rootLoginOff, ufwOn, type SecEvent } from './security';
import type { ServerTask } from './tasks';

/**
 * Sicherheitsübungen und mehrstufige Sicherheitsprojekte (Phase 9).
 */

/** Firmenumgebung mit Webserver und Sicherheitszustand */
export function secEnv(company: string, domain: string, opts: { rdp?: boolean; lockout?: number } = {}): ServerEnv {
  const e = baseEnv(company, domain);
  e.servers.push(linuxServer('LNX-01', '192.168.10.20', ['Webserver (nginx)']));
  const l = linuxState([
    { path: '/etc/ssh', dir: true, owner: 'root', group: 'root', mode: 755, sizeMb: 0 },
    { path: '/etc/ssh/sshd_config', dir: false, owner: 'root', group: 'root', mode: 644, sizeMb: 0, content: SSHD_WEAK },
    { path: '/var/log/auth.log', dir: false, owner: 'root', group: 'adm', mode: 640, sizeMb: 2, content: 'Nov 17 07:58:10 lnx-01 sshd[912]: Accepted publickey for admin from 192.168.10.50 port 51522 ssh2' },
    { path: '/tmp', dir: true, owner: 'root', group: 'root', mode: 1777, sizeMb: 0 },
  ]);
  l.upgrades = { total: 18, security: 5 };
  l.ufw = { enabled: false, rules: [] };
  e.linux['LNX-01'] = l;
  e.gpos[0].settings.lockoutThreshold = opts.lockout ?? 10;
  e.sec = defaultSec(e);
  if (opts.rdp) e.sec.portForwards.push({ port: 3389, service: 'RDP (Remotedesktop)', target: 'SRV-01' });
  return e;
}

const ev = (time: string, source: string, eventId: string, level: SecEvent['level'], text: string): SecEvent => ({ time, source, eventId, level, text });
const u = (e: ServerEnv, sam: string) => e.users.find((x) => x.sam === sam);
const lx = (e: ServerEnv) => e.linux['LNX-01'];
const noMalware = (e: ServerEnv) => !(lx(e)?.procs ?? []).some((p) => p.malicious);
const cronClean = (e: ServerEnv) => !Object.values(lx(e)?.cron ?? {}).flat().some((x) => x.includes('/tmp/'));
const fileGone = (e: ServerEnv, p: string) => !lx(e)?.files.some((f) => f.path === p);
const domainLockout = (e: ServerEnv) => e.gpos.find((g) => g.links.includes('@domain') && g.settings.lockoutThreshold !== undefined)?.settings.lockoutThreshold ?? 0;
const domainPw = (e: ServerEnv) => e.gpos.find((g) => g.links.includes('@domain') && g.settings.pwMinLength !== undefined)?.settings.pwMinLength ?? 0;
const noRdp = (e: ServerEnv) => !e.sec?.portForwards.some((p) => p.port === 3389);
const noCritUpdates = (e: ServerEnv) => Object.values(e.sec?.updates ?? {}).every((x) => x.critical === 0);

function ransomEnv(company: string, domain: string, shareName: string): ServerEnv {
  const e = secEnv(company, domain);
  if (!e.shares.some((s) => s.name === shareName)) e.shares.push({ name: shareName, server: 'SRV-01', path: `D:\\Freigaben\\${shareName}`, sizeGb: 260, sharePerms: [{ principal: 'Jeder', right: 'full', deny: false }], ntfs: [{ principal: 'Domänen-Admins', right: 'full', deny: false }, { principal: 'Domänen-Benutzer', right: 'modify', deny: false }] });
  const share = e.shares.find((s) => s.name === shareName)!;
  share.encrypted = true;
  e.backup.targets.push({ name: 'Cloud-Backup', capacityGb: 2000, usedGb: 300, offsite: true });
  e.backup.jobs.push({ id: 'b1', name: `${shareName} täglich`, source: `Freigabe ${shareName}`, target: 'NAS-01', schedule: 'täglich', type: 'inkrementell', retentionDays: 30, enabled: true, lastRun: -1440, lastResult: 'ok', lastMessage: 'Inkrementelle Sicherung erfolgreich (Stand gestern 22:00).', restoreTested: true });
  const c = e.sec!.clients.find((x) => x.user === 't.schulz')!;
  c.infected = true;
  e.sec!.events.unshift(
    ev('heute 08:41', 'SRV-01', '4663', 'crit', `t.schulz (${c.name}): 18.402 Dateien in \\\\SRV-01\\${shareName} umbenannt in *.lockbit`),
    ev('heute 08:40', c.name, 'Sysmon 1', 'crit', 'Prozess „Rechnung_0815.pdf.exe“ gestartet aus Outlook-Anhang (Benutzer t.schulz)'),
    ev('heute 08:39', 'Mail', 'Gateway', 'warn', 'Anhang „Rechnung_0815.pdf.exe“ von buchhaltung@rechnungsportal-online.biz zugestellt'),
    ev('heute 08:45', 'SRV-01', 'Datei', 'crit', `In jedem Ordner liegt jetzt „README-RESTORE.txt“: Zahlung von 2,5 BTC gefordert`),
  );
  return e;
}

function minerEnv(company: string, domain: string): ServerEnv {
  const e = secEnv(company, domain);
  const l = lx(e)!;
  l.files.push(
    { path: '/tmp/.x', dir: true, owner: 'www-data', group: 'www-data', mode: 755, sizeMb: 0 },
    { path: '/tmp/.x/kworkerds', dir: false, owner: 'www-data', group: 'www-data', mode: 755, sizeMb: 3, content: '\u007fELF… (Binärdatei)' },
  );
  l.procs = [{ pid: 23711, user: 'www-data', cpu: 97.3, mem: 12.4, cmd: '/tmp/.x/kworkerds -o pool.minexmr.example:3333', malicious: true }];
  l.cron = { 'www-data': ['* * * * * /tmp/.x/kworkerds -o pool.minexmr.example:3333 >/dev/null 2>&1'] };
  const auth = l.files.find((f) => f.path === '/var/log/auth.log')!;
  auth.content = [
    ...Array.from({ length: 12 }, (_, i) => `Nov 16 23:${String(10 + i).padStart(2, '0')}:4${i % 10} lnx-01 sshd[${4100 + i}]: Failed password for root from 45.155.205.233 port ${40000 + i * 7} ssh2`),
    'Nov 16 23:24:02 lnx-01 sshd[4122]: Accepted password for root from 45.155.205.233 port 40211 ssh2',
    'Nov 16 23:25:40 lnx-01 sudo: root : COMMAND=/usr/bin/crontab -u www-data /tmp/c',
    'Nov 17 07:58:10 lnx-01 sshd[912]: Accepted publickey for admin from 192.168.10.50 port 51522 ssh2',
  ].join('\n');
  l.upgrades = { total: 23, security: 7 };
  const s = e.servers.find((x) => x.name === 'LNX-01')!;
  s.cpuLoad = 100;
  return e;
}

// ====================================================================== Übungen
export const SECURITY_EXERCISES: ServerTask[] = [
  {
    id: 'srv-sec-audit',
    title: '11 · Sicherheitsaudit',
    difficulty: 'mittel',
    focus: 'security',
    intro: 'Die Cyberversicherung verlangt einen Nachweis über den Sicherheitsstand. Führe das Audit durch und bringe die Firma mindestens auf „gut“ (75 Punkte). Du entscheidest, welche Maßnahmen am meisten bringen.',
    goals: [
      { text: 'Sicherheitsaudit durchgeführt', check: (e) => !!e.sec?.auditRun },
      { text: 'Kein Remotedesktop (RDP) aus dem Internet erreichbar', check: noRdp },
      { text: 'Mehr-Faktor-Authentisierung aktiv', check: (e) => !!e.sec?.mfa },
      { text: 'Audit-Ergebnis mindestens 75 Punkte', check: (e) => audit(e).score >= 75 },
    ],
    hints: [
      'Öffne „Sicherheit“ und starte das Audit. Jeder Prüfpunkt hat ein Gewicht – beginne mit den schweren.',
      'Viele Punkte bringen: Perimeter (RDP-Weiterleitung entfernen), Datensicherung 3-2-1 mit Wiederherstellungstest, Updates, MFA und EDR. Kennwortlänge stellst du unter Gruppenrichtlinien → Default Domain Policy ein.',
      'Lösung: RDP-Weiterleitung löschen, MFA + EDR + Mail-Sandbox + Schulung aktivieren, Updates auf SRV-01 installieren, Kennwortlänge 12. Dazu Datensicherung für beide Freigaben (NAS + Cloud, ausführen, Wiederherstellung testen) – das reicht für über 75 Punkte.',
    ],
    learn: { topic: 'Risikobasierte Sicherheit', text: 'Nicht jede Maßnahme ist gleich viel wert. Die größten Hebel in kleinen Firmen: keine offenen Fernzugänge, Updates, MFA, funktionierende Offline-Backups und geschulte Mitarbeiter. Der BSI IT-Grundschutz und die „CyberRisikoCheck“-Norm DIN SPEC 27076 helfen bei der Priorisierung.' },
    xp: 70,
    build: (c = 'Übungsfirma GmbH') => secEnv(c, 'uebung.local', { rdp: true }),
  },
  {
    id: 'srv-sec-brute',
    title: '12 · Angriff auf den Remotedesktop',
    difficulty: 'mittel',
    focus: 'security',
    intro: 'Das Ereignisprotokoll zeigt seit der Nacht tausende fehlgeschlagene Anmeldungen am Administratorkonto – von außen. Finde den Zugang, sperre den Angreifer aus und härte die Anmeldung.',
    goals: [
      { text: 'Angreifer-IP an der Firewall gesperrt', check: (e) => !!e.sec?.blockedIps.includes('185.220.101.47') },
      { text: 'RDP nicht mehr aus dem Internet erreichbar', check: noRdp },
      { text: 'Kontosperrung nach höchstens 10 Fehlversuchen', check: (e) => domainLockout(e) > 0 && domainLockout(e) <= 10 },
      { text: 'Mehr-Faktor-Authentisierung aktiv', check: (e) => !!e.sec?.mfa },
    ],
    hints: [
      'Lies das Ereignisprotokoll unter „Sicherheit“: Ereignis 4625 = fehlgeschlagene Anmeldung. Woher kommen sie, worüber?',
      'Die Anmeldungen kommen von 185.220.101.47 über Port 3389. Am Router ist RDP ins Internet weitergeleitet. Außerdem gibt es keine Kontosperrung (Default Domain Policy).',
      'Lösung: IP 185.220.101.47 sperren, Portweiterleitung 3389 löschen, MFA aktivieren, Gruppenrichtlinien → Default Domain Policy → Kontosperrungsschwelle 10.',
    ],
    learn: { topic: 'Brute Force', text: 'Offene RDP-Zugänge werden innerhalb von Minuten gefunden und automatisiert angegriffen. Schutz: Fernzugriff nur per VPN mit MFA, Kontosperrung, starke Kennwörter. Eine IP-Sperre allein hilft wenig – Angreifer wechseln die Adresse.' },
    xp: 55,
    build: (c = 'Übungsfirma GmbH') => {
      const e = secEnv(c, 'uebung.local', { rdp: true, lockout: 0 });
      e.sec!.events.unshift(
        ev('heute 06:58', 'SRV-01', '4625', 'warn', 'Anmeldung fehlgeschlagen: administrator · Quelle 185.220.101.47 · Typ 10 (RemoteInteractive) · 2.317 Versuche seit 01:12'),
        ev('heute 06:58', 'SRV-01', '4625', 'warn', 'Anmeldung fehlgeschlagen: admin · Quelle 185.220.101.47 · Typ 10 · 812 Versuche'),
        ev('heute 06:59', 'Router', 'NAT', 'info', 'Portweiterleitung aktiv: TCP 3389 → SRV-01 (192.168.10.10)'),
      );
      return e;
    },
  },
  {
    id: 'srv-sec-phish',
    title: '13 · Phishing: Zugangsdaten abgegriffen',
    difficulty: 'mittel',
    focus: 'security',
    intro: 'Maria Weber (Buchhaltung) hat gestern auf einen Link in einer „DHL-Zustellbenachrichtigung“ geklickt und ihr Kennwort eingegeben. Heute Nacht gab es eine Anmeldung aus dem Ausland. Dämme den Vorfall ein.',
    goals: [
      { text: 'Kennwort von m.weber zurückgesetzt (Änderung bei Anmeldung)', check: (e) => !!u(e, 'm.weber')?.mustChangePw },
      { text: 'Alle Sitzungen/Tokens von m.weber widerrufen', check: (e) => !!e.sec?.revoked.includes('m.weber') },
      { text: 'Absenderdomain dhl-zustellung-info.com gesperrt', check: (e) => !!e.sec?.mailBlock.includes('dhl-zustellung-info.com') },
      { text: 'MFA aktiv und Mitarbeiter geschult', check: (e) => !!e.sec?.mfa && !!e.sec.awareness },
    ],
    hints: [
      'Im Ereignisprotokoll findest du den Absender und die verdächtige Anmeldung. Welche Maßnahmen beenden den Zugriff des Angreifers?',
      'Ein neues Kennwort reicht nicht: Bereits ausgestellte Sitzungs-Tokens bleiben gültig. Deshalb Kennwort zurücksetzen UND Sitzungen widerrufen. Danach die Wiederholung verhindern: Absender sperren, MFA, Schulung.',
      'Lösung: Sicherheit → Konten → m.weber: „Kennwort zurücksetzen“ und „Sitzungen widerrufen“. Mailfilter: dhl-zustellung-info.com sperren. MFA aktivieren, Awareness-Schulung durchführen.',
    ],
    learn: { topic: 'Phishing & Incident Response', text: 'Ablauf nach BSI/NIST: Erkennen → Eindämmen (Konto sperren/Kennwort, Sitzungen beenden) → Beseitigen (Weiterleitungsregeln, Schadsoftware) → Wiederherstellen → Nachbereiten (Lessons Learned, Schulung). Der Faktor Mensch ist der häufigste Einstieg.' },
    xp: 55,
    build: (c = 'Übungsfirma GmbH') => {
      const e = secEnv(c, 'uebung.local');
      e.sec!.events.unshift(
        ev('gestern 16:22', 'Mail', 'Gateway', 'info', 'Zugestellt an m.weber: „Ihr Paket konnte nicht zugestellt werden“ von service@dhl-zustellung-info.com (Link auf dhl-zustellung-info.com/login)'),
        ev('heute 03:12', 'Cloud', 'SignIn', 'crit', 'Erfolgreiche Anmeldung m.weber aus 91.243.85.17 (Land: RU) – ungewöhnlicher Standort'),
        ev('heute 03:14', 'Cloud', 'Mailbox', 'crit', 'm.weber: Posteingangsregel „.“ erstellt – Weiterleitung aller Mails an extern'),
      );
      return e;
    },
  },
  {
    id: 'srv-sec-ransom',
    title: '14 · Ransomware!',
    difficulty: 'schwer',
    focus: 'security',
    intro: 'Montag, 08:45: Die Freigabe „Daten“ mit allen Kunden- und Projektunterlagen ist verschlüsselt, auf jedem Ordner liegt eine Lösegeldforderung. Handle nach Notfallplan – in der richtigen Reihenfolge.',
    goals: [
      { text: 'Infiziertes Gerät vom Netz isoliert', check: (e) => !!e.sec?.clients.find((c) => c.user === 't.schulz')?.isolated },
      { text: 'Konto t.schulz gesichert (Kennwort zurückgesetzt oder deaktiviert)', check: (e) => { const x = u(e, 't.schulz'); return !!x && (x.mustChangePw || !x.enabled); } },
      { text: 'Freigabe Daten aus der Sicherung wiederhergestellt', check: (e) => !e.shares.find((s) => s.name === 'Daten')?.encrypted },
      { text: 'Infiziertes Gerät neu aufgesetzt', check: (e) => !e.sec?.clients.some((c) => c.infected) },
      { text: 'Datenschutzvorfall gemeldet (Art. 33 DSGVO, 72 h)', check: (e) => !!e.sec?.dsgvoReported },
      { text: 'Endpoint-Schutz (EDR) eingeführt', check: (e) => !!e.sec?.edr },
    ],
    hints: [
      'Erst eindämmen, dann wiederherstellen: Welcher Rechner hat verschlüsselt (Ereignisprotokoll)? Solange er im Netz ist, verschlüsselt er weiter.',
      'Isoliere den Rechner von t.schulz, sichere das Konto. Die Wiederherstellung startest du unter „Sicherheit“ → betroffene Freigabe. Bezahle niemals Lösegeld – es gibt keine Garantie. Personenbezogene Kundendaten sind betroffen → Meldepflicht.',
      'Lösung: PC von t.schulz isolieren → Konto t.schulz: Kennwort zurücksetzen → Freigabe Daten wiederherstellen → PC neu aufsetzen → DSGVO-Meldung → EDR aktivieren.',
    ],
    learn: { topic: 'Ransomware', text: 'Ransomware verschlüsselt Daten und fordert Lösegeld; oft werden Daten vorher gestohlen (Double Extortion). Entscheidend sind Offline-/unveränderbare Backups mit getesteter Wiederherstellung, ein Notfallplan und die Meldung an die Aufsichtsbehörde binnen 72 Stunden bei personenbezogenen Daten.' },
    xp: 80,
    build: (c = 'Übungsfirma GmbH') => ransomEnv(c, 'uebung.local', 'Daten'),
  },
  {
    id: 'srv-sec-miner',
    title: '15 · Linux: Ungebetener Gast',
    difficulty: 'schwer',
    focus: 'linux',
    intro: 'LNX-01 läuft seit gestern Abend dauerhaft auf 100 % CPU, die Website ist zäh. Finde heraus, was dort läuft, wie es hereingekommen ist, entferne es dauerhaft und schließe die Lücke.',
    goals: [
      { text: 'Schadprozess beendet und kommt nicht wieder', check: (e) => noMalware(e) && cronClean(e) },
      { text: 'Schadsoftware /tmp/.x/kworkerds gelöscht', check: (e) => fileGone(e, '/tmp/.x/kworkerds') },
      { text: 'SSH: Root-Login deaktiviert (wirksam)', check: (e) => rootLoginOff(e, 'LNX-01') },
      { text: 'fail2ban schützt SSH', check: (e) => hasFail2ban(e, 'LNX-01') },
      { text: 'Sicherheitsupdates installiert', check: (e) => (lx(e)?.upgrades?.security ?? 0) === 0 },
    ],
    hints: [
      'Werkzeuge: top / ps aux (was frisst CPU?), crontab -l -u <user>, lastb und last bzw. grep in /var/log/auth.log (wie kam der Angreifer rein?).',
      'Der Prozess kworkerds läuft als www-data aus /tmp/.x und wird jede Minute per Cron neu gestartet – nur „kill“ reicht nicht. Eingang: Passwort-Angriff auf root per SSH. sshd liest seine Konfiguration erst nach einem Neustart.',
      "Lösung: sudo crontab -r -u www-data → sudo kill <PID von kworkerds aus ps aux> → sudo rm -r /tmp/.x → sudo sed -i 's/PermitRootLogin yes/PermitRootLogin no/' /etc/ssh/sshd_config → sudo systemctl restart ssh → sudo apt install fail2ban → sudo apt upgrade",
    ],
    learn: { topic: 'Kompromittierte Server', text: 'Persistenz (Cron, Dienste, SSH-Schlüssel) sorgt dafür, dass Schadsoftware zurückkommt. Nach einer Kompromittierung mit Root-Rechten ist die einzig sichere Lösung oft eine Neuinstallation aus vertrauenswürdiger Quelle. Prävention: keine Root-Anmeldung, Schlüssel statt Passwörter, fail2ban, Updates.' },
    xp: 80,
    build: (c = 'Übungsfirma GmbH') => minerEnv(c, 'uebung.local'),
  },
];

// ====================================================================== Mehrstufige Kundenprojekte
export const SECURITY_PROJECTS: ServerTask[] = [
  {
    id: 'sproj-sec-praxis',
    title: 'IT-Sicherheitskonzept für die Praxis',
    difficulty: 'schwer',
    focus: 'security',
    intro: 'Die Praxis muss als Gesundheitseinrichtung ein angemessenes Sicherheitsniveau nachweisen (KBV-IT-Sicherheitsrichtlinie). Du setzt das Konzept in vier Phasen um – jede abgeschlossene Phase wird als Abschlag bezahlt.',
    goals: [
      { text: 'Bestandsaufnahme: Sicherheitsaudit durchgeführt', check: (e) => !!e.sec?.auditRun },
      { text: 'Kennwörter mindestens 12 Zeichen', check: (e) => domainPw(e) >= 12 },
      { text: 'Kontosperrung aktiv (≤ 10 Fehlversuche)', check: (e) => domainLockout(e) > 0 && domainLockout(e) <= 10 },
      { text: 'MFA für Fernzugriff', check: (e) => !!e.sec?.mfa },
      { text: 'Kein RDP aus dem Internet', check: noRdp },
      { text: 'Keine kritischen Updates offen', check: noCritUpdates },
      { text: 'Endpoint-Schutz aktiv', check: (e) => !!e.sec?.edr },
      { text: 'Patientendaten nach 3-2-1 gesichert, Wiederherstellung getestet', check: (e) => rule321(e, 'Freigabe Patientendaten').ok && e.backup.jobs.some((j) => j.source === 'Freigabe Patientendaten' && j.restoreTested) },
      { text: 'Praxisteam geschult', check: (e) => !!e.sec?.awareness },
      { text: 'Abnahme: Audit mindestens 75 Punkte', check: (e) => audit(e).score >= 75 },
    ],
    stages: [
      { title: 'Bestandsaufnahme', goals: [0], pay: 0.15 },
      { title: 'Zugänge absichern', goals: [1, 2, 3], pay: 0.25 },
      { title: 'Perimeter & Updates', goals: [4, 5, 6], pay: 0.25 },
      { title: 'Daten, Menschen & Abnahme', goals: [7, 8, 9], pay: 0.35 },
    ],
    hints: [
      'Arbeite die Phasen der Reihe nach ab – jede Phase wird nach Abschluss bezahlt.',
      'Phase 2: Gruppenrichtlinien (Default Domain Policy) + Sicherheit → MFA. Phase 3: Sicherheit → Portweiterleitungen, Updates, EDR. Phase 4: Datensicherung für „Patientendaten“ (NAS + Cloud, ausführen, Wiederherstellung testen), Schulung.',
      'Für die Abnahme (75 Punkte) zusätzlich z. B. Mail-Sandbox aktivieren und auf LNX-01 ufw einschalten (sudo ufw allow 22/tcp, sudo ufw allow 443/tcp, sudo ufw enable).',
    ],
    learn: { topic: 'Sicherheitskonzepte', text: 'Ein Sicherheitskonzept beschreibt Schutzbedarf, Risiken und Maßnahmen und wird in Phasen umgesetzt. Bei größeren Projekten sind Abschlagszahlungen nach Meilensteinen üblich – das sichert die Liquidität des Dienstleisters.' },
    xp: 220,
    build: (c = 'Kunde') => {
      const e = secEnv(c, 'praxis.local', { rdp: true });
      e.shares.push({ name: 'Patientendaten', server: 'SRV-01', path: 'D:\\Freigaben\\Patientendaten', sizeGb: 180, sharePerms: [{ principal: 'Jeder', right: 'full', deny: false }], ntfs: [{ principal: 'Domänen-Admins', right: 'full', deny: false }, { principal: 'GG-Geschäftsführung', right: 'modify', deny: false }] });
      e.backup.targets.push({ name: 'Cloud-Backup', capacityGb: 2000, usedGb: 0, offsite: true });
      return e;
    },
  },
  {
    id: 'sproj-sec-ransom',
    title: 'Notfall: Ransomware',
    difficulty: 'schwer',
    focus: 'security',
    intro: 'Notruf am Morgen: Die Akten sind verschlüsselt. Der Kunde braucht schnelle Hilfe – erst eindämmen, dann wiederherstellen, dann nachbereiten. Jede Phase wird abgerechnet.',
    goals: [
      { text: 'Infiziertes Gerät isoliert', check: (e) => !!e.sec?.clients.find((c) => c.user === 't.schulz')?.isolated },
      { text: 'Konto des Opfers gesichert', check: (e) => { const x = u(e, 't.schulz'); return !!x && (x.mustChangePw || !x.enabled); } },
      { text: 'Akten wiederhergestellt', check: (e) => !e.shares.find((s) => s.name === 'Akten')?.encrypted },
      { text: 'Gerät neu aufgesetzt', check: (e) => !e.sec?.clients.some((c) => c.infected) },
      { text: 'DSGVO-Meldung erstattet', check: (e) => !!e.sec?.dsgvoReported },
      { text: 'EDR und Mail-Sandbox eingeführt', check: (e) => !!e.sec?.edr && !!e.sec.mailSandbox },
    ],
    stages: [
      { title: 'Eindämmen', goals: [0, 1], pay: 0.3 },
      { title: 'Wiederherstellen', goals: [2, 3], pay: 0.4 },
      { title: 'Nachbereiten', goals: [4, 5], pay: 0.3 },
    ],
    hints: ['Wie Übung 14 – nur bei einem echten Kunden und unter Zeitdruck.', 'Isolieren → Konto sichern → Akten wiederherstellen → Gerät neu aufsetzen → Meldung → Schutzmaßnahmen.', 'Alle Schritte findest du im Modul „Sicherheit“ (Geräte, Konten, Freigaben, Schutzmaßnahmen, Vorfall).'],
    learn: { topic: 'Notfallmanagement', text: 'Ein Notfallhandbuch legt vorher fest, wer was tut, wen man informiert und wo Backups und Zugangsdaten liegen. Im Ernstfall ist dafür keine Zeit.' },
    xp: 200,
    build: (c = 'Kunde') => {
      const e = ransomEnv(c, 'kunde.local', 'Akten');
      return e;
    },
  },
  {
    id: 'sproj-sec-web',
    title: 'Webserver kompromittiert',
    difficulty: 'schwer',
    focus: 'linux',
    intro: 'Der Hoster hat den Linux-Server des Kunden gemeldet: Er greife andere Systeme an und verbrauche alle Ressourcen. Bereinige ihn, härte ihn und bringe ihn auf den aktuellen Stand.',
    goals: [
      { text: 'Schadprozess dauerhaft entfernt', check: (e) => noMalware(e) && cronClean(e) && fileGone(e, '/tmp/.x/kworkerds') },
      { text: 'Root-Login per SSH deaktiviert (wirksam)', check: (e) => rootLoginOff(e, 'LNX-01') },
      { text: 'fail2ban aktiv', check: (e) => hasFail2ban(e, 'LNX-01') },
      { text: 'Host-Firewall ufw aktiv', check: (e) => ufwOn(e, 'LNX-01') },
      { text: 'Alle Sicherheitsupdates installiert', check: (e) => (lx(e)?.upgrades?.security ?? 0) === 0 },
    ],
    stages: [
      { title: 'Bereinigen', goals: [0], pay: 0.4 },
      { title: 'Härten', goals: [1, 2, 3], pay: 0.35 },
      { title: 'Patchen', goals: [4], pay: 0.25 },
    ],
    hints: ['Wie Übung 15 – zusätzlich die Host-Firewall.', 'ufw braucht zuerst eine Regel für SSH, sonst sperrst du dich aus.', 'sudo ufw allow 22/tcp → sudo ufw allow 80/tcp → sudo ufw enable'],
    learn: { topic: 'Härtung', text: 'Härtung heißt: Angriffsfläche verkleinern – nur nötige Dienste, nur nötige Ports, minimale Rechte, aktuelle Software. Checklisten wie die CIS Benchmarks helfen dabei.' },
    xp: 210,
    build: (c = 'Kunde') => minerEnv(c, 'kunde.local'),
  },
];

