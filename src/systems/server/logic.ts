import { GPO_SETTINGS, RIGHT_LABEL, RIGHT_ORDER, type Ace, type AdUser, type BackupJob, type DhcpScope, type GpoSettings, type LinuxState, type Right, type Server, type ServerEnv, type Vm } from './model';

/**
 * Fachlogik der Serververwaltung. Alle Funktionen sind rein (verändern nichts)
 * außer den ausdrücklich als "Aktion" gekennzeichneten, die eine Kopie bearbeiten.
 */

// ---------------------------------------------------------------- IP-Hilfen
export const ipNum = (ip: string): number => ip.split('.').reduce((a, o) => a * 256 + (Number(o) || 0), 0);
export const numIp = (n: number): string => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
export const isIpv4 = (s: string): boolean => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s.trim()) && s.trim().split('.').every((o) => Number(o) <= 255);
const sameNet = (a: string, b: string, mask: string): boolean => {
  const m = ipNum(mask);
  return (ipNum(a) & m) >>> 0 === (ipNum(b) & m) >>> 0;
};

// ---------------------------------------------------------------- Active Directory
export const AUTO_PRINCIPALS = ['Jeder', 'Authentifizierte Benutzer', 'Domänen-Benutzer'];

/** Alle Sicherheitsprinzipale eines Benutzers: Konto, automatische Gruppen, direkte und verschachtelte Gruppen */
export function principalsOf(env: ServerEnv, sam: string): Set<string> {
  const u = env.users.find((x) => x.sam === sam);
  const set = new Set<string>([sam, ...AUTO_PRINCIPALS]);
  if (!u) return set;
  for (const g of u.groups) set.add(g);
  // Verschachtelung: Gruppe G enthält Gruppe X → Mitglieder von X sind auch Mitglied von G
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of env.groups) {
      if (!set.has(g.name) && g.nested.some((n) => set.has(n))) {
        set.add(g.name);
        changed = true;
      }
    }
  }
  return set;
}

/** Gruppen, über die ein Benutzer Mitglied ist (ohne Konto selbst), mit Herkunft */
export function membershipOf(env: ServerEnv, sam: string): { group: string; via: string }[] {
  const u = env.users.find((x) => x.sam === sam);
  if (!u) return [];
  const out: { group: string; via: string }[] = u.groups.map((g) => ({ group: g, via: 'direkt' }));
  const all = principalsOf(env, sam);
  for (const g of env.groups) {
    if (all.has(g.name) && !u.groups.includes(g.name) && g.name !== 'Domänen-Benutzer') {
      const via = g.nested.find((n) => all.has(n)) ?? '';
      out.push({ group: g.name, via: `über ${via}` });
    }
  }
  out.push({ group: 'Domänen-Benutzer', via: 'automatisch' });
  return out;
}

export const rank = (r: Right): number => RIGHT_ORDER.indexOf(r);

/** Ergebnis einer Rechteliste: höchstes Zulassen, begrenzt durch Verweigern (Verweigern hat Vorrang) */
export function evalAces(aces: Ace[], principals: Set<string>): { right: Right; from: string[]; denied: string[] } {
  let allow = 0;
  const from: string[] = [];
  let cap = rank('full');
  const denied: string[] = [];
  for (const a of aces) {
    if (!principals.has(a.principal)) continue;
    if (a.deny) {
      // Verweigern "Ändern" lässt Lesen übrig, Verweigern "Lesen"/"Vollzugriff" sperrt alles
      const c = a.right === 'modify' ? rank('read') : rank('none');
      cap = Math.min(cap, c);
      denied.push(`${a.principal} (Verweigern: ${RIGHT_LABEL[a.right]})`);
    } else if (rank(a.right) > 0) {
      if (rank(a.right) > allow) allow = rank(a.right);
      from.push(`${a.principal}: ${RIGHT_LABEL[a.right]}`);
    }
  }
  return { right: RIGHT_ORDER[Math.min(allow, cap)], from, denied };
}

export interface AccessResult {
  share: Right;
  ntfs: Right;
  effective: Right;
  notes: string[];
}

/** Effektiver Zugriff über das Netzwerk = Minimum aus Freigabe- und NTFS-Berechtigung */
export function effectiveAccess(env: ServerEnv, shareName: string, sam: string): AccessResult {
  const share = env.shares.find((s) => s.name === shareName);
  const u = env.users.find((x) => x.sam === sam);
  const notes: string[] = [];
  if (!share || !u) return { share: 'none', ntfs: 'none', effective: 'none', notes: ['Freigabe oder Benutzer existiert nicht.'] };
  if (!u.enabled) return { share: 'none', ntfs: 'none', effective: 'none', notes: ['Das Konto ist deaktiviert – keine Anmeldung möglich.'] };
  if (u.locked) return { share: 'none', ntfs: 'none', effective: 'none', notes: ['Das Konto ist gesperrt (zu viele Fehlversuche).'] };
  const p = principalsOf(env, sam);
  const sh = evalAces(share.sharePerms, p);
  const nt = evalAces(share.ntfs, p);
  notes.push(`Freigabe: ${RIGHT_LABEL[sh.right]}${sh.from.length ? ` (${sh.from.join(', ')})` : ' (kein passender Eintrag)'}`);
  if (sh.denied.length) notes.push(`Freigabe verweigert: ${sh.denied.join(', ')}`);
  notes.push(`NTFS: ${RIGHT_LABEL[nt.right]}${nt.from.length ? ` (${nt.from.join(', ')})` : ' (kein passender Eintrag)'}`);
  if (nt.denied.length) notes.push(`NTFS verweigert: ${nt.denied.join(', ')}`);
  const eff = RIGHT_ORDER[Math.min(rank(sh.right), rank(nt.right))];
  notes.push(`Effektiv gilt das restriktivere Recht: ${RIGHT_LABEL[eff]}.`);
  return { share: sh.right, ntfs: nt.right, effective: eff, notes };
}

export const access = (env: ServerEnv, share: string, sam: string): Right => effectiveAccess(env, share, sam).effective;
export const atLeast = (r: Right, min: Right): boolean => rank(r) >= rank(min);

/** Kette der OUs von oben nach unten bis zur OU des Benutzers */
export function ouPath(env: ServerEnv, ou: string): string[] {
  const path: string[] = [];
  let cur: string | null = ou;
  let guard = 0;
  while (cur && guard++ < 20) {
    path.unshift(cur);
    cur = env.ous.find((o) => o.name === cur)?.parent ?? null;
  }
  return path;
}

/** Richtlinienergebnis (RSoP): Domäne → OUs von oben nach unten, die zuletzt angewendete Einstellung gewinnt */
export function rsop(env: ServerEnv, sam: string): Partial<Record<keyof GpoSettings, { value: number | boolean | string; gpo: string }>> {
  const u = env.users.find((x) => x.sam === sam);
  const out: Partial<Record<keyof GpoSettings, { value: number | boolean | string; gpo: string }>> = {};
  if (!u) return out;
  const containers = ['@domain', ...ouPath(env, u.ou)];
  for (const c of containers) {
    for (const g of env.gpos) {
      if (!g.enabled || !g.links.includes(c)) continue;
      for (const def of GPO_SETTINGS) {
        const v = g.settings[def.key];
        if (v === undefined || v === '') continue;
        // Kennwort- und Sperrrichtlinien wirken nur aus GPOs auf Domänenebene
        if ((def.key === 'pwMinLength' || def.key === 'lockoutThreshold') && c !== '@domain') continue;
        out[def.key] = { value: v, gpo: g.name };
      }
    }
  }
  return out;
}

export const userSam = (u: AdUser): string => u.sam;

/** Anmeldename gültig? (vorname.nachname oder Kürzel, keine Leerzeichen/Umlaute) */
export const validSam = (s: string): boolean => /^[a-z][a-z0-9._-]{1,19}$/.test(s);

// ---------------------------------------------------------------- DHCP
export interface ScopeInfo {
  size: number;
  excluded: number;
  free: number;
  usage: number;
  problems: string[];
}

export function scopeInfo(sc: DhcpScope): ScopeInfo {
  const problems: string[] = [];
  const valid = [sc.start, sc.end, sc.gateway, sc.dns, sc.mask].every(isIpv4);
  if (!valid) return { size: 0, excluded: 0, free: 0, usage: 100, problems: ['Ungültige IP-Adresse in der Bereichskonfiguration.'] };
  const s = ipNum(sc.start);
  const e = ipNum(sc.end);
  const net = ipNum(sc.network);
  const bcast = net + (0xffffffff - ipNum(sc.mask));
  if (e < s) problems.push('Endadresse liegt vor der Startadresse.');
  if (!sameNet(sc.start, sc.network, sc.mask) || !sameNet(sc.end, sc.network, sc.mask)) problems.push('Start- oder Endadresse liegt nicht im Netz des Bereichs.');
  if (s <= net || e >= bcast) problems.push('Netz- oder Broadcastadresse darf nicht im Bereich liegen.');
  if (!sameNet(sc.gateway, sc.network, sc.mask)) problems.push('Der Router (Option 003) liegt nicht im Netz des Bereichs.');
  const size = Math.max(0, e - s + 1);
  let excluded = 0;
  for (const x of sc.exclusions) {
    const xs = Math.max(s, ipNum(x.start));
    const xe = Math.min(e, ipNum(x.end));
    if (xe >= xs) excluded += xe - xs + 1;
  }
  // feste Adressen (Server, Drucker …) von .1 bis staticUpTo dürfen nicht verteilt werden
  if (isIpv4(sc.staticUpTo)) {
    const st = ipNum(sc.staticUpTo);
    const overlapEnd = Math.min(e, st);
    if (overlapEnd >= s) {
      let overlap = 0;
      for (let ip = s; ip <= overlapEnd; ip++) if (!sc.exclusions.some((x) => ip >= ipNum(x.start) && ip <= ipNum(x.end))) overlap++;
      if (overlap > 0) problems.push(`Der Bereich überschneidet sich mit festen Adressen bis ${sc.staticUpTo} (${overlap} Adressen) – IP-Konflikte drohen. Bereich verschieben oder Ausschluss anlegen.`);
    }
  }
  const usable = Math.max(0, size - excluded);
  const free = Math.max(0, usable - sc.leased);
  if (sc.active && free === 0) problems.push('Bereich erschöpft – neue Geräte erhalten keine Adresse (APIPA 169.254.x.x).');
  return { size, excluded, free, usage: usable ? Math.round((Math.min(sc.leased, usable) / usable) * 100) : 100, problems };
}

// ---------------------------------------------------------------- DNS
export interface DnsResult {
  ok: boolean;
  ip?: string;
  chain: string[];
  error?: string;
}

export function resolveName(env: ServerEnv, name: string): DnsResult {
  const zone = env.dns[0];
  const chain: string[] = [];
  if (!zone) return { ok: false, chain, error: 'Keine Forward-Lookupzone vorhanden.' };
  const dnsRunning = env.servers.some((s) => s.roles.includes('DNS') && s.services.some((x) => x.name === 'DNS' && x.running));
  if (!dnsRunning) return { ok: false, chain, error: 'Der DNS-Serverdienst läuft nicht.' };
  let cur = name.trim().toLowerCase().replace(/\.$/, '');
  if (cur.endsWith(`.${zone.name}`)) cur = cur.slice(0, -(zone.name.length + 1));
  for (let i = 0; i < 6; i++) {
    const recs = zone.records.filter((r) => r.name.toLowerCase() === cur);
    const a = recs.find((r) => r.type === 'A');
    const c = recs.find((r) => r.type === 'CNAME');
    if (a) {
      chain.push(`${cur}.${zone.name} → A ${a.value}`);
      return { ok: true, ip: a.value, chain };
    }
    if (c) {
      chain.push(`${cur}.${zone.name} → CNAME ${c.value}`);
      cur = c.value.toLowerCase().replace(/\.$/, '');
      if (cur.endsWith(`.${zone.name}`)) cur = cur.slice(0, -(zone.name.length + 1));
      continue;
    }
    return { ok: false, chain, error: `NXDOMAIN – „${cur}.${zone.name}“ existiert nicht.` };
  }
  return { ok: false, chain, error: 'CNAME-Schleife erkannt.' };
}

// ---------------------------------------------------------------- Hyper-V
export function hvUsage(env: ServerEnv, vms: Vm[] = env.vms): { ramUsed: number; ramAvail: number; vcpu: number; cores: number; storageUsed: number; storage: number } {
  const h = env.hvHost;
  const running = vms.filter((v) => v.running);
  return {
    ramUsed: running.reduce((a, v) => a + v.ramGb, 0),
    ramAvail: h ? h.ramGb - h.reserveGb : 0,
    vcpu: running.reduce((a, v) => a + v.vcpu, 0),
    cores: h?.cores ?? 0,
    storageUsed: vms.reduce((a, v) => a + v.diskGb, 0),
    storage: h?.storageGb ?? 0,
  };
}

/** Prüft, ob eine VM gestartet werden darf (Arbeitsspeicher wird fest zugewiesen) */
export function canStartVm(env: ServerEnv, name: string): string | null {
  const vm = env.vms.find((v) => v.name === name);
  if (!vm) return 'VM nicht gefunden.';
  const u = hvUsage(env);
  if (u.ramUsed + vm.ramGb > u.ramAvail) return `Nicht genügend Arbeitsspeicher: ${vm.ramGb} GB benötigt, frei ${u.ramAvail - u.ramUsed} GB (Host ${env.hvHost?.ramGb} GB, davon ${env.hvHost?.reserveGb} GB für den Host reserviert).`;
  if (vm.vcpu > u.cores) return `Eine VM kann nicht mehr virtuelle Prozessoren als physische Kerne haben (${u.cores}).`;
  return null;
}

export function canCreateVm(env: ServerEnv, vm: Vm): string | null {
  if (!/^[A-Za-z][A-Za-z0-9-]{1,14}$/.test(vm.name)) return 'Ungültiger VM-Name (Buchstaben, Ziffern, Bindestrich; max. 15 Zeichen).';
  if (env.vms.some((v) => v.name.toLowerCase() === vm.name.toLowerCase())) return 'Eine VM mit diesem Namen existiert bereits.';
  const u = hvUsage(env);
  if (u.storageUsed + vm.diskGb > u.storage) return `Nicht genug Speicherplatz auf dem Host: frei ${u.storage - u.storageUsed} GB.`;
  if (vm.vcpu < 1 || vm.ramGb < 1) return 'Mindestens 1 vCPU und 1 GB RAM.';
  return null;
}

// ---------------------------------------------------------------- Datensicherung
/** Größe einer Sicherungsquelle in GB (Freigabe, Server oder VM) */
export function sourceSize(env: ServerEnv, source: string): number | null {
  const share = env.shares.find((s) => `Freigabe ${s.name}` === source || s.name === source);
  if (share) return share.sizeGb;
  const vm = env.vms.find((v) => `VM ${v.name}` === source || v.name === source);
  if (vm) return vm.diskGb;
  const srv = env.servers.find((s) => `Server ${s.name}` === source || s.name === source);
  if (srv) {
    if (srv.os === 'linux') return Math.round(linuxUsedGb(env.linux[srv.name]));
    return srv.disks.reduce((a, d) => a + d.usedGb, 0);
  }
  return null;
}

export function backupSources(env: ServerEnv): string[] {
  return [...env.shares.map((s) => `Freigabe ${s.name}`), ...env.servers.map((s) => `Server ${s.name}`), ...env.vms.map((v) => `VM ${v.name}`)];
}

/** Aktion: Sicherung ausführen. Gibt Ergebnistext zurück. */
export function runBackup(env: ServerEnv, jobId: string, now: number): { ok: boolean; message: string } {
  const job = env.backup.jobs.find((j) => j.id === jobId);
  if (!job) return { ok: false, message: 'Sicherungsauftrag nicht gefunden.' };
  const target = env.backup.targets.find((t) => t.name === job.target);
  const size = sourceSize(env, job.source);
  const fail = (message: string) => {
    job.lastRun = now;
    job.lastResult = 'fehler';
    job.lastMessage = message;
    job.restoreTested = false;
    return { ok: false, message };
  };
  if (!target) return fail(`Sicherungsziel „${job.target}“ ist nicht erreichbar.`);
  if (size === null) return fail(`Quelle „${job.source}“ existiert nicht.`);
  // Vollsicherung = komplette Größe; inkrementell = geänderte Daten (ca. 8 %), erste Sicherung immer voll
  const full = job.type === 'Vollsicherung' || !job.lastResult || job.lastResult === 'fehler';
  const needed = full ? size : Math.max(1, Math.round(size * 0.08));
  const free = target.capacityGb - target.usedGb;
  if (needed > free) return fail(`Zu wenig Speicherplatz auf ${target.name}: benötigt ${needed} GB, frei ${free} GB. Aufbewahrung verkürzen oder alte Sicherungen löschen.`);
  target.usedGb += needed;
  // Wer nach einem Ransomware-Angriff sichert, sichert verschlüsselte Dateien
  job.dirty = !!env.shares.find((s) => `Freigabe ${s.name}` === job.source)?.encrypted;
  job.lastRun = now;
  job.lastResult = 'ok';
  const kind = job.type === 'Vollsicherung' ? 'Vollsicherung' : full ? 'Erstsicherung (vollständig, Basis für inkrementelle Sicherungen)' : 'Inkrementelle Sicherung';
  job.lastMessage = `${kind} erfolgreich: ${needed} GB nach ${target.name} geschrieben.`;
  job.restoreTested = false;
  return { ok: true, message: job.lastMessage };
}

/** Aktion: Testwiederherstellung */
export function restoreTest(env: ServerEnv, jobId: string): { ok: boolean; message: string } {
  const job = env.backup.jobs.find((j) => j.id === jobId);
  if (!job) return { ok: false, message: 'Sicherungsauftrag nicht gefunden.' };
  if (job.lastResult !== 'ok') return { ok: false, message: 'Es gibt keine erfolgreiche Sicherung, aus der wiederhergestellt werden kann.' };
  job.restoreTested = true;
  return { ok: true, message: `Testwiederherstellung aus „${job.name}“ in einen Prüfordner erfolgreich – Dateien sind lesbar und vollständig.` };
}

/** Aktion: Alte Sicherungen auf einem Ziel bereinigen (gibt frei gewordene GB zurück) */
export function pruneTarget(env: ServerEnv, targetName: string): number {
  const t = env.backup.targets.find((x) => x.name === targetName);
  if (!t) return 0;
  const keep = Math.round(t.usedGb * 0.35);
  const freed = t.usedGb - keep;
  t.usedGb = keep;
  return freed;
}

/** 3-2-1-Regel für eine Quelle: 3 Kopien, 2 Medien, 1 außer Haus – jeweils nur mit erfolgreicher, aktiver Sicherung */
export function rule321(env: ServerEnv, source: string): { copies: number; media: number; offsite: boolean; ok: boolean } {
  const jobs = env.backup.jobs.filter((j) => j.enabled && j.source === source && j.lastResult === 'ok');
  const targets = new Set(jobs.map((j) => j.target));
  const offsite = [...targets].some((t) => env.backup.targets.find((x) => x.name === t)?.offsite);
  const copies = 1 + targets.size;
  const media = 1 + targets.size;
  return { copies, media: Math.min(media, 3), offsite, ok: copies >= 3 && offsite };
}

export const jobOk = (j: BackupJob): boolean => j.enabled && j.lastResult === 'ok';

// ---------------------------------------------------------------- Linux-Kennzahlen
export const linuxUsedGb = (l: LinuxState | undefined): number => (l ? l.baseUsedGb + l.files.reduce((a, f) => a + (f.dir ? 0 : f.sizeMb), 0) / 1024 : 0);
export const linuxDiskPct = (l: LinuxState | undefined): number => (l ? Math.round((linuxUsedGb(l) / l.diskGb) * 100) : 0);

// ---------------------------------------------------------------- Monitoring
export type Severity = 'kritisch' | 'warnung' | 'info';
export interface Alert {
  severity: Severity;
  source: string;
  text: string;
}

export const diskPct = (d: Server['disks'][number]): number => Math.round((d.usedGb / d.sizeGb) * 100);

/** Alarme werden aus dem aktuellen Zustand abgeleitet – nichts ist fest hinterlegt */
export function alerts(env: ServerEnv): Alert[] {
  const out: Alert[] = [];
  for (const s of env.servers) {
    if (s.os === 'windows') {
      for (const d of s.disks) {
        const p = diskPct(d);
        if (p >= 90) out.push({ severity: 'kritisch', source: s.name, text: `Laufwerk ${d.name} zu ${p} % belegt` });
        else if (p >= 80) out.push({ severity: 'warnung', source: s.name, text: `Laufwerk ${d.name} zu ${p} % belegt` });
      }
      for (const x of s.services) if (!x.running) out.push({ severity: x.critical ? 'kritisch' : 'warnung', source: s.name, text: `Dienst „${x.label}“ (${x.name}) ist beendet` });
    } else {
      const l = env.linux[s.name];
      const p = linuxDiskPct(l);
      if (p >= 90) out.push({ severity: 'kritisch', source: s.name, text: `Dateisystem / zu ${p} % belegt` });
      else if (p >= 85) out.push({ severity: 'warnung', source: s.name, text: `Dateisystem / zu ${p} % belegt` });
      for (const x of l?.services ?? []) if (!x.active && x.enabled) out.push({ severity: 'kritisch', source: s.name, text: `Dienst ${x.name}.service ist ausgefallen (failed)` });
    }
    if (s.cpuLoad >= 90) out.push({ severity: 'warnung', source: s.name, text: `CPU-Last ${s.cpuLoad} %` });
    if (s.ramUsedGb / s.ramGb >= 0.9) out.push({ severity: 'warnung', source: s.name, text: `Arbeitsspeicher zu ${Math.round((s.ramUsedGb / s.ramGb) * 100)} % belegt` });
  }
  for (const sc of env.dhcp) {
    if (!sc.active) continue;
    const i = scopeInfo(sc);
    if (i.free === 0) out.push({ severity: 'kritisch', source: 'DHCP', text: `Bereich „${sc.name}“ hat keine freien Adressen` });
    else if (i.usage >= 90) out.push({ severity: 'warnung', source: 'DHCP', text: `Bereich „${sc.name}“ zu ${i.usage} % ausgelastet` });
  }
  for (const j of env.backup.jobs) {
    if (j.enabled && j.lastResult === 'fehler') out.push({ severity: 'warnung', source: 'Sicherung', text: `Auftrag „${j.name}“ fehlgeschlagen` });
  }
  if (env.backup.jobs.length && !env.backup.jobs.some((j) => j.enabled)) out.push({ severity: 'warnung', source: 'Sicherung', text: 'Keine aktive Datensicherung' });
  if (env.hvHost) {
    const u = hvUsage(env);
    if (u.ramUsed > u.ramAvail) out.push({ severity: 'kritisch', source: env.hvHost.name, text: 'Arbeitsspeicher des Hosts überbucht' });
  }
  for (const u of env.users) if (u.locked) out.push({ severity: 'info', source: 'AD', text: `Konto ${u.sam} ist gesperrt` });
  for (const sh of env.shares) if (sh.encrypted) out.push({ severity: 'kritisch', source: 'Sicherheit', text: `Freigabe ${sh.name}: Dateien verschlüsselt (Ransomware)` });
  for (const c of env.sec?.clients ?? []) if (c.infected) out.push({ severity: 'kritisch', source: 'Sicherheit', text: `${c.name} (${c.user}): Schadsoftware erkannt${c.isolated ? ' – isoliert' : ''}` });
  if (env.sec?.incident) out.push({ severity: 'kritisch', source: 'Sicherheit', text: `Sicherheitsvorfall: ${env.sec.incident.title}` });
  for (const [name, l] of Object.entries(env.linux)) {
    const bad = (l.procs ?? []).filter((p) => p.cpu >= 80);
    for (const p of bad) out.push({ severity: 'warnung', source: name, text: `Prozess ${p.cmd.split(' ')[0]} (PID ${p.pid}) verursacht ${p.cpu} % CPU-Last` });
  }
  const order: Record<Severity, number> = { kritisch: 0, warnung: 1, info: 2 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** Aktion: Datenträgerbereinigung (temporäre Dateien, Update-Reste) auf allen Laufwerken eines Servers */
export function diskCleanup(server: Server): number {
  let freed = 0;
  for (const d of server.disks) {
    if (d.tempGb && d.tempGb > 0) {
      freed += d.tempGb;
      d.usedGb = Math.max(0, d.usedGb - d.tempGb);
      d.tempGb = 0;
    }
  }
  return freed;
}
