import type { Difficulty } from '@/types/domain';
import { baseEnv, linuxServer, linuxState, user, winServer, type ServerEnv } from './model';
import { access, alerts, atLeast, linuxDiskPct, resolveName, rsop, rule321, scopeInfo } from './logic';
import { SECURITY_EXERCISES, SECURITY_PROJECTS } from './secTasks';
import { ensureSec } from './security';

/**
 * Übungen und Kundenprojekte der Serververwaltung. Jede Aufgabe baut eine
 * Ausgangsumgebung (meist mit eingebautem Fehler) und prüft Ziele direkt am Zustand.
 */
export type ModuleId = 'overview' | 'ad' | 'dns' | 'dhcp' | 'shares' | 'gpo' | 'hyperv' | 'backup' | 'monitor' | 'security' | 'linux';

export interface SrvGoal {
  text: string;
  check: (env: ServerEnv) => boolean;
}

export interface ServerTask {
  id: string;
  title: string;
  difficulty: Difficulty;
  intro: string;
  /** Modul, das beim Öffnen gezeigt wird */
  focus: ModuleId;
  goals: SrvGoal[];
  hints: [string, string, string];
  learn: { topic: string; text: string };
  xp: number;
  build: (company?: string) => ServerEnv;
  /** Mehrstufiges Projekt: Phasen mit Ziel-Indizes und Anteil an der Vergütung (Abschlag) */
  stages?: { title: string; goals: number[]; pay: number }[];
}

const u = (env: ServerEnv, sam: string) => env.users.find((x) => x.sam === sam);
const lx = (env: ServerEnv, srv = 'LNX-01') => env.linux[srv];
const file = (env: ServerEnv, path: string, srv = 'LNX-01') => lx(env, srv)?.files.find((f) => f.path === path);
const svc = (env: ServerEnv, name: string, srv = 'LNX-01') => lx(env, srv)?.services.find((s) => s.name === name);
const winSvc = (env: ServerEnv, server: string, name: string) => env.servers.find((s) => s.name === server)?.services.find((x) => x.name === name);
const vm = (env: ServerEnv, name: string) => env.vms.find((v) => v.name === name);
const digit = (mode: number, i: 0 | 1 | 2) => [Math.floor(mode / 100) % 10, Math.floor(mode / 10) % 10, mode % 10][i];

/** Webserver mit vollgelaufener Platte: nginx kann nicht starten */
function webEnv(company: string, domain: string): ServerEnv {
  const env = baseEnv(company, domain);
  env.servers.push(linuxServer('LNX-01', '192.168.10.20', ['Webserver (nginx)']));
  const l = linuxState(
    [
      { path: '/var/log/app', dir: true, owner: 'www-data', group: 'www-data', mode: 755, sizeMb: 0 },
      { path: '/var/log/app/debug.log', dir: false, owner: 'www-data', group: 'www-data', mode: 644, sizeMb: 30720, content: '2026-11-17 07:57:59 DEBUG request headers dumped: {...}\n2026-11-17 07:57:59 DEBUG request headers dumped: {...}\n2026-11-17 07:58:00 DEBUG request headers dumped: {...}' },
      { path: '/var/log/app/app.log', dir: false, owner: 'www-data', group: 'www-data', mode: 644, sizeMb: 40, content: '2026-11-17 07:58:01 WARN disk almost full' },
    ],
    [
      { name: 'nginx', active: false, enabled: true, failReason: 'disk' },
      { name: 'ssh', active: true, enabled: true },
      { name: 'cron', active: true, enabled: true },
    ],
  );
  env.linux['LNX-01'] = l;
  return env;
}

// ====================================================================== Übungen
export const SERVER_EXERCISES: ServerTask[] = [
  {
    id: 'srv-user',
    title: '1 · Neue Mitarbeiterin anlegen',
    difficulty: 'einfach',
    focus: 'ad',
    intro: 'Jana Berger beginnt morgen in der Buchhaltung. Lege ihr Konto an und sorge dafür, dass sie auf die Freigabe „Buchhaltung“ schreiben kann. Das Startkennwort muss sie bei der ersten Anmeldung ändern.',
    goals: [
      { text: 'Konto j.berger existiert und ist aktiviert', check: (e) => !!u(e, 'j.berger')?.enabled },
      { text: 'Konto liegt in der OU „Buchhaltung“', check: (e) => u(e, 'j.berger')?.ou === 'Buchhaltung' },
      { text: 'Kennwort muss bei der nächsten Anmeldung geändert werden', check: (e) => !!u(e, 'j.berger')?.mustChangePw },
      { text: 'j.berger ist Mitglied der globalen Gruppe GG-Buchhaltung', check: (e) => !!u(e, 'j.berger')?.groups.includes('GG-Buchhaltung') },
      { text: 'Effektives Recht auf \\\\SRV-01\\Buchhaltung: mindestens Ändern', check: (e) => atLeast(access(e, 'Buchhaltung', 'j.berger'), 'modify') },
    ],
    hints: [
      'Öffne „Benutzer & Gruppen“ und lege ein neues Benutzerkonto an. Rechte vergibst du nie direkt an Benutzer, sondern über Gruppen.',
      'Nach dem AGDLP-Prinzip steckt der Benutzer (A) in einer globalen Gruppe (G, hier GG-Buchhaltung). Diese ist Mitglied der domänenlokalen Gruppe (DL-Buchhaltung-Ändern), die das NTFS-Recht (P) hat. Prüfe das Ergebnis unter „Freigaben & Rechte“ → Effektiver Zugriff.',
      'Lösung: Neuer Benutzer → Anmeldename j.berger, Name Jana Berger, OU Buchhaltung, Haken „Kennwort bei nächster Anmeldung ändern“ → Anlegen. Dann bei j.berger Gruppe GG-Buchhaltung hinzufügen.',
    ],
    learn: { topic: 'AGDLP', text: 'Accounts → Global Groups → Domain Local Groups → Permissions. Benutzer kommen in Rollengruppen, Rollengruppen in Ressourcengruppen, nur Ressourcengruppen erhalten Rechte. So bleibt die Rechtevergabe nachvollziehbar und ein Abteilungswechsel ist ein einziger Klick.' },
    xp: 40,
    build: (c = 'Übungsfirma GmbH') => baseEnv(c, 'uebung.local'),
  },
  {
    id: 'srv-perm',
    title: '2 · Praktikant sieht zu viel',
    difficulty: 'mittel',
    focus: 'shares',
    intro: 'Der Praktikant p.klein kann Gehaltsabrechnungen in der Freigabe „Buchhaltung“ öffnen. Nur Buchhaltung und Geschäftsführung dürfen dort hinein. Finde die Ursache – ohne den Berechtigten etwas wegzunehmen.',
    goals: [
      { text: 'p.klein hat keinen Zugriff auf „Buchhaltung“', check: (e) => access(e, 'Buchhaltung', 'p.klein') === 'none' },
      { text: 't.schulz (Vertrieb) hat keinen Zugriff auf „Buchhaltung“', check: (e) => access(e, 'Buchhaltung', 't.schulz') === 'none' },
      { text: 'm.weber (Buchhaltung) kann weiterhin ändern', check: (e) => atLeast(access(e, 'Buchhaltung', 'm.weber'), 'modify') },
      { text: 'a.koch (Geschäftsführung) kann weiterhin ändern', check: (e) => atLeast(access(e, 'Buchhaltung', 'a.koch'), 'modify') },
      { text: 'p.klein kann die allgemeine Freigabe „Daten“ weiterhin lesen', check: (e) => atLeast(access(e, 'Daten', 'p.klein'), 'read') },
    ],
    hints: [
      'Prüfe mit „Effektiver Zugriff“, über welchen Eintrag p.klein Rechte erhält.',
      'In der NTFS-Liste von „Buchhaltung“ steht „Domänen-Benutzer: Lesen“ – darüber hat jeder Mitarbeiter Zugriff. Ein Verweigern-Eintrag für Praktikanten würde t.schulz nicht aussperren und Verweigern ist schwer zu überblicken.',
      'Lösung: Freigaben & Rechte → Buchhaltung → NTFS-Eintrag „Domänen-Benutzer“ entfernen.',
    ],
    learn: { topic: 'Effektive Berechtigungen', text: 'Über das Netzwerk gilt das restriktivere Recht aus Freigabe- und NTFS-Berechtigung. Innerhalb einer Liste addieren sich Zulassen-Einträge aller Gruppen, Verweigern hat Vorrang. Best Practice: Freigabe „Jeder: Vollzugriff“, gesteuert wird ausschließlich über NTFS – und nie über „Domänen-Benutzer“ bei vertraulichen Daten.' },
    xp: 50,
    build: (c = 'Übungsfirma GmbH') => {
      const e = baseEnv(c, 'uebung.local');
      e.groups.push({ name: 'GG-Praktikanten', description: 'Globale Gruppe Praktikanten', nested: [] });
      e.users.push(user('p.klein', 'Paul Klein', 'Mitarbeiter', ['GG-Praktikanten']));
      e.shares[0].ntfs.push({ principal: 'Domänen-Benutzer', right: 'read', deny: false });
      return e;
    },
  },
  {
    id: 'srv-gpo',
    title: '3 · Gruppenrichtlinie Arbeitsplatzsicherheit',
    difficulty: 'mittel',
    focus: 'gpo',
    intro: 'Der Datenschutz fordert: Alle Mitarbeiter-PCs sperren den Bildschirm nach höchstens 10 Minuten, USB-Sticks sind gesperrt. Die IT-Admins brauchen USB weiterhin für Installationen.',
    goals: [
      { text: 't.schulz (Mitarbeiter): Bildschirmsperre ≤ 10 Minuten', check: (e) => { const v = rsop(e, 't.schulz').screenLockMin?.value; return typeof v === 'number' && v > 0 && v <= 10; } },
      { text: 'm.weber (Buchhaltung): Bildschirmsperre ≤ 10 Minuten', check: (e) => { const v = rsop(e, 'm.weber').screenLockMin?.value; return typeof v === 'number' && v > 0 && v <= 10; } },
      { text: 'Mitarbeiter, Buchhaltung und Geschäftsführung: USB gesperrt', check: (e) => ['t.schulz', 'm.weber', 'a.koch'].every((s) => rsop(e, s).usbBlocked?.value === true) },
      { text: 'administrator (IT-Admins): USB nicht gesperrt', check: (e) => rsop(e, 'administrator').usbBlocked?.value !== true },
    ],
    hints: [
      'Gruppenrichtlinien wirken auf die Objekte in der OU, mit der sie verknüpft sind – und auf alle Unter-OUs. Prüfe das Ergebnis mit dem Richtlinienergebnis (RSoP) je Benutzer.',
      'Die vorhandene GPO „Bildschirmsperre“ hat 30 Minuten. Die IT-Admins liegen ebenfalls unter der OU „Firma“. Entweder verknüpfst du die USB-Richtlinie nur mit den drei Abteilungs-OUs, oder du verknüpfst sie mit „Firma“ und überschreibst sie in der OU „IT-Admins“ mit einer eigenen GPO (später angewendet = gewinnt).',
      'Lösung: GPO „Bildschirmsperre“ auf 10 Minuten stellen. Neue GPO „USB sperren“ mit „Wechseldatenträger sperren: Aktiviert“ anlegen und mit Mitarbeiter, Buchhaltung und Geschäftsführung verknüpfen.',
    ],
    learn: { topic: 'LSDOU', text: 'GPOs werden in der Reihenfolge Lokal → Site → Domäne → OU (von oben nach unten) angewendet. Bei Konflikten gewinnt die zuletzt angewendete Einstellung, also die OU, die am nächsten am Objekt liegt. Ausnahme: Kennwort- und Kontosperrrichtlinien für Domänenkonten wirken nur auf Domänenebene.' },
    xp: 55,
    build: (c = 'Übungsfirma GmbH') => {
      const e = baseEnv(c, 'uebung.local');
      e.gpos.push({ id: 'g1', name: 'Bildschirmsperre', enabled: true, links: ['Firma'], settings: { screenLockMin: 30 } });
      return e;
    },
  },
  {
    id: 'srv-dhcp',
    title: '4 · Keine IP-Adressen mehr',
    difficulty: 'mittel',
    focus: 'dhcp',
    intro: 'Seit die neuen Laptops da sind, bekommen einige Geräte „169.254.x.x“ und der Drucker meldet manchmal einen IP-Konflikt. Repariere den DHCP-Bereich.',
    goals: [
      { text: 'Der Bereich „LAN“ ist aktiv', check: (e) => !!e.dhcp[0]?.active },
      { text: 'Mindestens 20 freie Adressen', check: (e) => !!e.dhcp[0] && scopeInfo(e.dhcp[0]).free >= 20 },
      { text: 'Keine Überschneidung mit festen Adressen (bis .40) und gültige Konfiguration', check: (e) => !!e.dhcp[0] && scopeInfo(e.dhcp[0]).problems.filter((p) => !p.startsWith('Bereich erschöpft')).length === 0 },
      { text: 'Router-Option zeigt auf 192.168.10.1', check: (e) => e.dhcp[0]?.gateway === '192.168.10.1' },
    ],
    hints: [
      'Schau dir die Auslastung und die Warnungen des Bereichs an. Feste Adressen (Server, Drucker, Router) liegen von .1 bis .40.',
      'Der Bereich beginnt bei .30 und überschneidet sich daher mit festen Adressen – daher der Druckerkonflikt. Außerdem sind nur 50 Adressen vorhanden, alle sind verliehen. Ein /24-Netz bietet Adressen bis .254.',
      'Lösung: Startadresse 192.168.10.50, Endadresse 192.168.10.199 → speichern. Alternativ Start .30 lassen und einen Ausschluss .30–.40 anlegen plus Ende erweitern.',
    ],
    learn: { topic: 'DHCP-Bereiche', text: 'Ein Bereich (Scope) verteilt Adressen aus einem Pool. Statische Geräte gehören außerhalb des Pools oder in einen Ausschluss; dauerhaft benötigte Adressen für DHCP-Clients löst man mit Reservierungen. Ist der Pool erschöpft, vergeben Windows-Clients sich selbst eine APIPA-Adresse.' },
    xp: 45,
    build: (c = 'Übungsfirma GmbH') => {
      const e = baseEnv(c, 'uebung.local');
      Object.assign(e.dhcp[0], { start: '192.168.10.30', end: '192.168.10.79', leased: 50 });
      return e;
    },
  },
  {
    id: 'srv-dns',
    title: '5 · Intranet nicht erreichbar',
    difficulty: 'einfach',
    focus: 'dns',
    intro: 'Das Intranet ist auf den neuen Server 192.168.10.15 umgezogen. Seitdem landet „intranet“ auf der alten, abgeschalteten Maschine. Außerdem soll das Wiki künftig unter „wiki“ auf dasselbe System zeigen.',
    goals: [
      { text: 'intranet.uebung.local löst auf 192.168.10.15 auf', check: (e) => resolveName(e, 'intranet').ip === '192.168.10.15' },
      { text: 'wiki ist ein Alias (CNAME) auf intranet', check: (e) => e.dns[0]?.records.some((r) => r.name === 'wiki' && r.type === 'CNAME' && r.value.replace(/\.uebung\.local\.?$/, '') === 'intranet') ?? false },
      { text: 'wiki.uebung.local löst auf 192.168.10.15 auf', check: (e) => resolveName(e, 'wiki').ip === '192.168.10.15' },
      { text: 'drucker.uebung.local funktioniert weiterhin', check: (e) => resolveName(e, 'drucker').ok },
    ],
    hints: [
      'Teste die Namensauflösung mit dem Werkzeug „Name auflösen“ (wie nslookup).',
      'Der A-Eintrag „intranet“ zeigt noch auf 192.168.10.51. Ändere ihn. Für „wiki“ ist ein CNAME sinnvoll: Zieht das Intranet erneut um, muss nur ein Eintrag geändert werden.',
      'Lösung: Eintrag intranet (A) auf 192.168.10.15 ändern. Neuer Eintrag: Name wiki, Typ CNAME, Wert intranet.',
    ],
    learn: { topic: 'DNS-Einträge', text: 'A-Einträge ordnen einem Namen eine IPv4-Adresse zu, CNAME-Einträge verweisen auf einen anderen Namen (Alias), MX-Einträge nennen den Mailserver. Clients speichern Antworten im Cache – nach Änderungen hilft „ipconfig /flushdns“.' },
    xp: 35,
    build: (c = 'Übungsfirma GmbH') => {
      const e = baseEnv(c, 'uebung.local');
      e.dns[0].records.push({ name: 'intranet', type: 'A', value: '192.168.10.51' });
      return e;
    },
  },
  {
    id: 'srv-backup',
    title: '6 · Datensicherung nach 3-2-1',
    difficulty: 'mittel',
    focus: 'backup',
    intro: 'Bei einem Audit fiel auf: Die Sicherung der Buchhaltung läuft seit Wochen nicht – das NAS ist voll und der Auftrag deaktiviert. Stelle eine funktionierende Sicherung nach der 3-2-1-Regel her und beweise, dass die Wiederherstellung klappt.',
    goals: [
      { text: 'Tägliche Sicherung der Freigabe Buchhaltung ist aktiv', check: (e) => e.backup.jobs.some((j) => j.enabled && j.source === 'Freigabe Buchhaltung' && j.schedule === 'täglich') },
      { text: 'Aufbewahrung höchstens 30 Tage (NAS-Kapazität)', check: (e) => e.backup.jobs.filter((j) => j.source === 'Freigabe Buchhaltung' && j.target === 'NAS-01').every((j) => j.retentionDays <= 30) },
      { text: 'Letzte Sicherung erfolgreich', check: (e) => e.backup.jobs.some((j) => j.enabled && j.source === 'Freigabe Buchhaltung' && j.lastResult === 'ok') },
      { text: 'Wiederherstellung getestet', check: (e) => e.backup.jobs.some((j) => j.source === 'Freigabe Buchhaltung' && j.restoreTested) },
      { text: '3-2-1: drei Kopien, zwei Medien, eine außer Haus', check: (e) => rule321(e, 'Freigabe Buchhaltung').ok },
    ],
    hints: [
      'Öffne „Datensicherung“. Der Auftrag ist deaktiviert, und das Ziel NAS-01 hat kaum freien Platz.',
      'Verkürze die Aufbewahrung auf 30 Tage und bereinige alte Sicherungen auf dem NAS. Dann Auftrag aktivieren, jetzt ausführen und eine Testwiederherstellung starten. Für „1 außer Haus“ brauchst du einen zweiten Auftrag auf das Cloud-Ziel.',
      'Lösung: Auftrag bearbeiten (aktiv, 30 Tage) → NAS-01 „Alte Sicherungen bereinigen“ → „Jetzt sichern“ → „Wiederherstellung testen“. Neuer Auftrag: Quelle Freigabe Buchhaltung, Ziel Cloud-Backup, täglich, inkrementell → „Jetzt sichern“.',
    ],
    learn: { topic: '3-2-1-Regel', text: 'Drei Kopien der Daten (Original + 2 Sicherungen), auf zwei verschiedenen Medien, davon eine außer Haus (Cloud, Bankschließfach) oder offline. Eine Sicherung gilt erst als vorhanden, wenn die Wiederherstellung getestet wurde. Gegen Ransomware hilft zusätzlich eine unveränderbare (immutable) oder offline gelagerte Kopie.' },
    xp: 60,
    build: (c = 'Übungsfirma GmbH') => {
      const e = baseEnv(c, 'uebung.local');
      e.backup.targets[0].usedGb = 3960;
      e.backup.targets.push({ name: 'Cloud-Backup', capacityGb: 2000, usedGb: 120, offsite: true });
      e.backup.jobs.push({ id: 'b1', name: 'Buchhaltung täglich', source: 'Freigabe Buchhaltung', target: 'NAS-01', schedule: 'täglich', type: 'Vollsicherung', retentionDays: 90, enabled: false, lastRun: -3 * 1440, lastResult: 'fehler', lastMessage: 'Zu wenig Speicherplatz auf NAS-01.' });
      return e;
    },
  },
  {
    id: 'srv-hyperv',
    title: '7 · Platz für den Webserver (Hyper-V)',
    difficulty: 'mittel',
    focus: 'hyperv',
    intro: 'Auf dem Hyper-V-Host HV-01 soll eine neue VM „WEB-01“ (mindestens 2 vCPU, 8 GB RAM, 120 GB Festplatte) laufen. Arbeitsspeicher und Speicherplatz reichen aber nicht. Die alte Test-VM „TEST-ALT“ wird nicht mehr gebraucht.',
    goals: [
      { text: 'TEST-ALT wurde entfernt', check: (e) => !vm(e, 'TEST-ALT') },
      { text: 'WEB-01 existiert mit mindestens 2 vCPU und 8 GB RAM', check: (e) => { const v = vm(e, 'WEB-01'); return !!v && v.vcpu >= 2 && v.ramGb >= 8; } },
      { text: 'WEB-01 läuft', check: (e) => !!vm(e, 'WEB-01')?.running },
      { text: 'DC-02 und FILE-01 laufen weiterhin', check: (e) => !!vm(e, 'DC-02')?.running && !!vm(e, 'FILE-01')?.running },
    ],
    hints: [
      'Schau dir die Ressourcenanzeige des Hosts an: Wie viel RAM ist für VMs verfügbar, wie viel belegt?',
      'Der Host hat 64 GB, 4 GB sind für das Host-Betriebssystem reserviert. TEST-ALT belegt 32 GB RAM und 900 GB Speicher. Eine laufende VM kann nicht gelöscht werden.',
      'Lösung: TEST-ALT herunterfahren → löschen. Neue VM: WEB-01, 2 vCPU, 8 GB RAM, 120 GB → anlegen → starten.',
    ],
    learn: { topic: 'Virtualisierung', text: 'Ein Hypervisor (Typ 1, z. B. Hyper-V, VMware ESXi, Proxmox) verteilt CPU, RAM und Speicher an VMs. RAM ist die knappste Ressource: Fest zugewiesener Speicher ist belegt, solange die VM läuft. Prüfpunkte (Snapshots) sind kein Backup – sie liegen auf demselben Speicher.' },
    xp: 50,
    build: (c = 'Übungsfirma GmbH') => {
      const e = baseEnv(c, 'uebung.local');
      e.servers.push(winServer('HV-01', '192.168.10.5', ['Hyper-V'], { cores: 16, ramGb: 64, ramUsedGb: 60, cpuLoad: 35, services: [{ name: 'vmms', label: 'Hyper-V-Verwaltung', running: true, critical: true }] }));
      e.hvHost = { name: 'HV-01', cores: 16, ramGb: 64, reserveGb: 4, storageGb: 2000 };
      e.vms = [
        { name: 'DC-02', os: 'Windows Server 2022', vcpu: 2, ramGb: 8, diskGb: 80, running: true, checkpoints: [] },
        { name: 'FILE-01', os: 'Windows Server 2022', vcpu: 4, ramGb: 16, diskGb: 900, running: true, checkpoints: [] },
        { name: 'TEST-ALT', os: 'Windows Server 2016', vcpu: 4, ramGb: 32, diskGb: 950, running: true, checkpoints: ['Vor Update 2023-04', 'Test 2'] },
      ];
      return e;
    },
  },
  {
    id: 'srv-linux-web',
    title: '8 · Linux: Webserver ausgefallen',
    difficulty: 'mittel',
    focus: 'linux',
    intro: 'Die Firmen-Website auf LNX-01 (Ubuntu) ist offline. Melde dich auf der Konsole an, finde heraus, warum nginx nicht startet, und behebe das Problem dauerhaft.',
    goals: [
      { text: 'nginx läuft (active)', check: (e) => !!svc(e, 'nginx')?.active },
      { text: 'nginx startet automatisch beim Booten (enabled)', check: (e) => !!svc(e, 'nginx')?.enabled },
      { text: 'Dateisystem / unter 85 % belegt', check: (e) => linuxDiskPct(lx(e)) < 85 },
      { text: 'Zugriffsprotokoll /var/log/nginx/access.log ist erhalten', check: (e) => !!file(e, '/var/log/nginx/access.log') },
    ],
    hints: [
      'Beginne mit „systemctl status nginx“ und „journalctl -u nginx“. Was sagt die Fehlermeldung?',
      '„No space left on device“: Prüfe mit „df -h“ die Belegung und suche mit „du -sh /var/log/*“ und „du -sh /var/log/app/*“ den Platzfresser. Systembefehle brauchen „sudo“.',
      'Lösung: sudo rm /var/log/app/debug.log (oder sudo truncate -s 0 …) → sudo systemctl start nginx → systemctl status nginx.',
    ],
    learn: { topic: 'Linux-Fehlersuche', text: 'Vorgehen bei ausgefallenen Diensten: systemctl status → journalctl -u <dienst> → Ursache (Platte voll, Konfiguration, Port belegt) beheben → Dienst starten → prüfen. Gegen volle Platten helfen Log-Rotation (logrotate) und Monitoring mit Schwellwerten.' },
    xp: 60,
    build: (c = 'Übungsfirma GmbH') => webEnv(c, 'uebung.local'),
  },
  {
    id: 'srv-linux-user',
    title: '9 · Linux: Deploy-Benutzer und Rechte',
    difficulty: 'schwer',
    focus: 'linux',
    intro: 'Eine Agentur soll die Website in /srv/www aktualisieren. Lege den Benutzer „deploy“ an. Er soll über die Gruppe www-data in /srv/www schreiben dürfen – aber niemand sonst. Die Startseite ist aktuell für alle beschreibbar.',
    goals: [
      { text: 'Benutzer deploy existiert', check: (e) => !!lx(e)?.users.some((x) => x.name === 'deploy') },
      { text: 'deploy ist Mitglied der Gruppe www-data', check: (e) => !!lx(e)?.users.find((x) => x.name === 'deploy')?.groups.includes('www-data') },
      { text: '/srv/www gehört der Gruppe www-data und ist für sie beschreibbar', check: (e) => { const f = file(e, '/srv/www'); return !!f && f.group === 'www-data' && (digit(f.mode, 1) & 2) !== 0; } },
      { text: '/srv/www und index.html sind nicht für alle beschreibbar', check: (e) => ['/srv/www', '/srv/www/index.html'].every((p) => { const f = file(e, p); return !!f && (digit(f.mode, 2) & 2) === 0; }) },
      { text: 'admin ist weiterhin in der Gruppe sudo', check: (e) => !!lx(e)?.users.find((x) => x.name === 'admin')?.groups.includes('sudo') },
    ],
    hints: [
      'Benutzer: useradd, Gruppen: usermod. Rechte: ls -l zeigt Besitzer, Gruppe und die Rechte (rwx für Besitzer/Gruppe/andere). Root-Befehle brauchen sudo.',
      'Mit „usermod -aG“ hängst du eine Gruppe an – ohne „-a“ werden alle anderen Zusatzgruppen entfernt! Die Gruppe des Ordners änderst du mit chgrp/chown, die Rechte mit chmod (7 = rwx, 5 = r-x, 4 = r--).',
      'Lösung: sudo useradd -m deploy → sudo usermod -aG www-data deploy → sudo chown -R root:www-data /srv/www → sudo chmod 775 /srv/www → sudo chmod 664 /srv/www/index.html',
    ],
    learn: { topic: 'Linux-Rechte', text: 'Jede Datei hat Besitzer, Gruppe und Rechte für Besitzer/Gruppe/andere (rwx = 4+2+1). 775 = rwxrwxr-x. „Für alle schreibbar“ (o+w, z. B. 777) ist auf Servern fast immer ein Sicherheitsproblem. Für gemeinsame Ordner nutzt man eine Gruppe und optional das setgid-Bit (2775), damit neue Dateien die Gruppe erben.' },
    xp: 70,
    build: (c = 'Übungsfirma GmbH') => {
      const e = webEnv(c, 'uebung.local');
      const l = lx(e)!;
      l.files = l.files.filter((f) => !f.path.startsWith('/var/log/app'));
      l.services.find((s) => s.name === 'nginx')!.active = true;
      l.services.find((s) => s.name === 'nginx')!.failReason = undefined;
      l.files.find((f) => f.path === '/srv/www/index.html')!.mode = 666;
      return e;
    },
  },
  {
    id: 'srv-monitoring',
    title: '10 · Monitoring: Alles auf Grün',
    difficulty: 'mittel',
    focus: 'monitor',
    intro: 'Montagmorgen, das Monitoring ist rot. Arbeite die Alarme ab: Systemplatte, Druckdienst und ein gesperrtes Benutzerkonto. Danach darf kein kritischer Alarm mehr offen sein.',
    goals: [
      { text: 'Keine kritischen Alarme', check: (e) => !alerts(e).some((a) => a.severity === 'kritisch') },
      { text: 'Laufwerk C: auf SRV-01 unter 90 %', check: (e) => { const d = e.servers[0].disks[0]; return d.usedGb / d.sizeGb < 0.9; } },
      { text: 'Druckwarteschlange (Spooler) läuft', check: (e) => !!winSvc(e, 'SRV-01', 'Spooler')?.running },
      { text: 'Konto s.meyer ist entsperrt', check: (e) => u(e, 's.meyer')?.locked === false },
    ],
    hints: [
      'Öffne „Monitoring“ und klicke dich durch die Alarme. Jeder Alarm nennt Server und Ursache.',
      'Volle Systemplatte: Auf der Server-Übersicht gibt es die Datenträgerbereinigung (temporäre Dateien, Update-Reste). Dienste startest du ebenfalls in der Server-Übersicht, Konten entsperrst du unter „Benutzer & Gruppen“.',
      'Lösung: Übersicht → SRV-01 → Datenträgerbereinigung, Dienst „Druckwarteschlange“ starten. Benutzer & Gruppen → s.meyer → Konto entsperren.',
    ],
    learn: { topic: 'Monitoring', text: 'Monitoring-Systeme (z. B. PRTG, Zabbix, Checkmk) überwachen Schwellwerte wie Plattenbelegung, Dienststatus, CPU und Erreichbarkeit. Wichtig sind sinnvolle Schwellen (Warnung/Kritisch), Benachrichtigungen und eine Dokumentation, was bei welchem Alarm zu tun ist.' },
    xp: 45,
    build: (c = 'Übungsfirma GmbH') => {
      const e = baseEnv(c, 'uebung.local');
      Object.assign(e.servers[0].disks[0], { usedGb: 115, tempGb: 16 });
      e.servers[0].services.find((s) => s.name === 'Spooler')!.running = false;
      e.users.push({ ...user('s.meyer', 'Sabine Meyer', 'Mitarbeiter', ['GG-Vertrieb']), locked: true });
      return e;
    },
  },
];

// ====================================================================== Kundenprojekte
export const SERVER_PROJECTS: ServerTask[] = [
  {
    id: 'sproj-steuer',
    title: 'Personalwechsel in der Kanzlei',
    difficulty: 'mittel',
    focus: 'ad',
    intro: 'Neue Mitarbeiterin Lea Hoffmann (Sachbearbeitung, Anmeldename l.hoffmann) braucht Zugriff auf die Mandantenakten. Der ausgeschiedene Kollege k.richter darf sich nicht mehr anmelden und keine Akten mehr lesen. Seine Daten müssen erhalten bleiben.',
    goals: [
      { text: 'l.hoffmann ist angelegt, aktiv, in OU Mitarbeiter', check: (e) => { const x = u(e, 'l.hoffmann'); return !!x && x.enabled && x.ou === 'Mitarbeiter'; } },
      { text: 'l.hoffmann muss das Kennwort bei der ersten Anmeldung ändern', check: (e) => !!u(e, 'l.hoffmann')?.mustChangePw },
      { text: 'l.hoffmann kann in „Mandanten“ ändern', check: (e) => atLeast(access(e, 'Mandanten', 'l.hoffmann'), 'modify') },
      { text: 'k.richter ist deaktiviert (nicht gelöscht)', check: (e) => u(e, 'k.richter')?.enabled === false },
      { text: 'k.richter hat keinen Zugriff mehr auf „Mandanten“', check: (e) => access(e, 'Mandanten', 'k.richter') === 'none' },
    ],
    hints: [
      'Anlegen wie in Übung 1: Rechte kommen über Gruppen. Welche Gruppe hat Zugriff auf „Mandanten“?',
      'Die Freigabe „Mandanten“ ist über DL-Mandanten-Ändern berechtigt, in der GG-Sachbearbeitung steckt. Ausgeschiedene Mitarbeiter werden deaktiviert statt gelöscht (Daten, Postfach, Nachvollziehbarkeit).',
      'Lösung: Neuer Benutzer l.hoffmann (OU Mitarbeiter, Kennwortänderung) + Gruppe GG-Sachbearbeitung. k.richter → Konto deaktivieren.',
    ],
    learn: { topic: 'Onboarding/Offboarding', text: 'Feste Abläufe (Checklisten) für Ein- und Austritte verhindern verwaiste Konten mit Zugriffsrechten – ein häufiger Befund in Sicherheitsaudits. Konten werden zunächst deaktiviert, Daten übergeben und erst nach einer Frist gelöscht.' },
    xp: 120,
    build: (c = 'Kunde') => {
      const e = baseEnv(c, 'kanzlei.local');
      e.groups.push({ name: 'GG-Sachbearbeitung', description: 'Globale Gruppe Sachbearbeitung', nested: [] }, { name: 'DL-Mandanten-Ändern', description: 'Domänenlokal: Ändern auf \\\\SRV-01\\Mandanten', nested: ['GG-Sachbearbeitung', 'GG-Geschäftsführung'] });
      e.users.push(user('k.richter', 'Klaus Richter', 'Mitarbeiter', ['GG-Sachbearbeitung']));
      e.shares.push({ name: 'Mandanten', server: 'SRV-01', path: 'D:\\Freigaben\\Mandanten', sizeGb: 310, sharePerms: [{ principal: 'Jeder', right: 'full', deny: false }], ntfs: [{ principal: 'Domänen-Admins', right: 'full', deny: false }, { principal: 'DL-Mandanten-Ändern', right: 'modify', deny: false }] });
      return e;
    },
  },
  {
    id: 'sproj-backup',
    title: 'Datensicherung für die Akten',
    difficulty: 'mittel',
    focus: 'backup',
    intro: 'Der Kunde hat ein neues NAS und ein Cloud-Konto, aber noch keine einzige Sicherung. Richte für die Freigabe „Akten“ eine tägliche Sicherung nach der 3-2-1-Regel ein und teste die Wiederherstellung.',
    goals: [
      { text: 'Tägliche Sicherung der Freigabe Akten auf das NAS', check: (e) => e.backup.jobs.some((j) => j.enabled && j.source === 'Freigabe Akten' && j.target === 'NAS-01' && j.schedule === 'täglich' && j.lastResult === 'ok') },
      { text: 'Sicherung außer Haus (Cloud) erfolgreich', check: (e) => e.backup.jobs.some((j) => j.enabled && j.source === 'Freigabe Akten' && j.target === 'Cloud-Backup' && j.lastResult === 'ok') },
      { text: 'Wiederherstellung getestet', check: (e) => e.backup.jobs.some((j) => j.source === 'Freigabe Akten' && j.restoreTested) },
      { text: '3-2-1-Regel erfüllt', check: (e) => rule321(e, 'Freigabe Akten').ok },
    ],
    hints: ['Lege unter „Datensicherung“ neue Aufträge an.', 'Ein Auftrag auf das NAS (lokal, schnell) und einer in die Cloud (außer Haus). Beide einmal ausführen, dann eine Testwiederherstellung.', 'Lösung: Auftrag 1: Freigabe Akten → NAS-01, täglich. Auftrag 2: Freigabe Akten → Cloud-Backup, täglich. Beide „Jetzt sichern“, dann bei einem „Wiederherstellung testen“.'],
    learn: { topic: 'Backup-Konzept', text: 'Ein Backup-Konzept legt fest: Was wird gesichert, wie oft (RPO – wie viel Datenverlust ist tragbar), wie schnell muss wiederhergestellt werden (RTO), wie lange wird aufbewahrt, und wer prüft die Sicherungen.' },
    xp: 110,
    build: (c = 'Kunde') => {
      const e = baseEnv(c, 'kanzlei.local');
      e.shares.push({ name: 'Akten', server: 'SRV-01', path: 'D:\\Freigaben\\Akten', sizeGb: 420, sharePerms: [{ principal: 'Jeder', right: 'full', deny: false }], ntfs: [{ principal: 'Domänen-Admins', right: 'full', deny: false }, { principal: 'Domänen-Benutzer', right: 'modify', deny: false }] });
      e.backup.targets = [
        { name: 'NAS-01', capacityGb: 8000, usedGb: 0, offsite: false },
        { name: 'Cloud-Backup', capacityGb: 2000, usedGb: 0, offsite: true },
      ];
      return e;
    },
  },
  {
    id: 'sproj-web',
    title: 'Website offline',
    difficulty: 'schwer',
    focus: 'linux',
    intro: 'Die Website des Kunden auf dessen Linux-Server LNX-01 ist seit heute früh nicht erreichbar. Stelle den Betrieb wieder her und sorge dafür, dass nginx auch nach einem Neustart läuft.',
    goals: [
      { text: 'nginx läuft und ist aktiviert', check: (e) => !!svc(e, 'nginx')?.active && !!svc(e, 'nginx')?.enabled },
      { text: 'Dateisystem / unter 85 % belegt', check: (e) => linuxDiskPct(lx(e)) < 85 },
      { text: 'Zugriffsprotokolle von nginx sind erhalten', check: (e) => !!file(e, '/var/log/nginx/access.log') },
    ],
    hints: ['systemctl status nginx und journalctl -u nginx zeigen die Ursache.', 'Die Platte ist voll. du -sh /var/log/* hilft beim Finden. Root-Befehle mit sudo.', 'Lösung: sudo rm /var/log/app/debug.log → sudo systemctl start nginx.'],
    learn: { topic: 'Störungsbehebung beim Kunden', text: 'Nach der Behebung gehört zur Dokumentation auch die Prävention: Hier z. B. Debug-Logging abschalten, logrotate einrichten und eine Plattenplatz-Überwachung empfehlen.' },
    xp: 130,
    build: (c = 'Kunde') => webEnv(c, 'kunde.local'),
  },
];

/** Alle Übungen im Server-Manager (Administration 1–10, Sicherheit 11–15) */
export const ALL_SERVER_EXERCISES: ServerTask[] = [...SERVER_EXERCISES, ...SECURITY_EXERCISES];

export const serverTaskById = (id: string): ServerTask | undefined => [...ALL_SERVER_EXERCISES, ...SERVER_PROJECTS, ...SECURITY_PROJECTS].find((t) => t.id === id);

/** Eigene Firmenumgebung (freier Betrieb im eigenen Serverraum) */
export function ownEnv(company: string): ServerEnv {
  const e = baseEnv(company, 'firma.local', '10.0.0');
  e.servers.push(winServer('HV-01', '10.0.0.5', ['Hyper-V'], { cores: 16, ramGb: 64, ramUsedGb: 20, cpuLoad: 22, disks: [{ name: 'C:', sizeGb: 240, usedGb: 60, tempGb: 3 }, { name: 'V:', sizeGb: 4000, usedGb: 0 }], services: [{ name: 'vmms', label: 'Hyper-V-Verwaltung', running: true, critical: true }] }));
  e.servers.push(linuxServer('LNX-01', '10.0.0.20', ['Webserver (nginx)', 'Monitoring-Agent']));
  e.linux['LNX-01'] = linuxState();
  e.hvHost = { name: 'HV-01', cores: 16, ramGb: 64, reserveGb: 4, storageGb: 4000 };
  e.vms = [{ name: 'DC-02', os: 'Windows Server 2022', vcpu: 2, ramGb: 8, diskGb: 80, running: true, checkpoints: [] }];
  e.backup.targets.push({ name: 'Cloud-Backup', capacityGb: 2000, usedGb: 0, offsite: true });
  ensureSec(e);
  return e;
}
