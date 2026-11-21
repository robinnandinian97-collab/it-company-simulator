import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatMoney } from '@/core/format';
import { absNow, absToText } from '@/systems/tickets/tickets';
import type { ServerEnv } from './model';
import { audit, ensureSec, incidentResolved, restoreShare, rootLoginOff, type Incident } from './security';

/**
 * Sicherheitsvorfälle in der eigenen Firma. Die Wahrscheinlichkeit hängt vom
 * Audit-Ergebnis ab; Schutzmaßnahmen wehren konkrete Angriffe ab. Unbehandelte
 * Vorfälle eskalieren nach 24 Spielstunden.
 */
// zur Laufzeit nachschlagen (nicht beim Laden merken) – der Spielkern spielt Zufallszahlen nach, siehe src/net/hybrid.ts
const rnd = () => Math.random();
const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
const st = (): GameState => gameStore.getState();
const PHISH_DOMAINS = ['dhl-zustellung-info.com', 'microsoft-konto-sicherheit.net', 'sparkasse-onlinebanking-de.info', 'rechnungsportal-online.biz', 'docusign-dokument.org'];
/** Buchungen erst nach der Zustandsänderung ausführen (keine verschachtelten Store-Updates) */
let effects: (() => void)[] = [];

const ATTACKER_IPS = ['185.220.101.47', '45.155.205.233', '91.243.85.17', '193.32.162.11', '141.98.10.63'];

function own(fn: (env: ServerEnv) => void): void {
  st().updateSrv((srv) => {
    if (!srv.own) return;
    ensureSec(srv.own);
    fn(srv.own);
  });
}

function log(env: ServerEnv, source: string, eventId: string, level: 'info' | 'warn' | 'crit', text: string): void {
  env.sec!.events.unshift({ time: absToText(absNow()), source, eventId, level, text });
  env.sec!.events = env.sec!.events.slice(0, 120);
}

function startIncident(env: ServerEnv, inc: Incident, report: boolean): void {
  env.sec!.incident = inc;
  if (report) {
    sound('alarm');
    notify(`${inc.title}. Server-Manager → Sicherheit (Monitoring-Konsole im Serverraum oder NexOS).`, 'error', 'Sicherheitsvorfall!');
  }
}

/** Ransomware auf dem Gerät eines Benutzers */
function ransomware(env: ServerEnv, account: string, now: number, report: boolean, why: string): void {
  const sec = env.sec!;
  const client = sec.clients.find((c) => c.user === account) ?? sec.clients[0];
  if (!client) return;
  if (sec.edr) {
    log(env, client.name, 'EDR', 'warn', `Ransomware auf ${client.name} erkannt und gestoppt, Gerät automatisch isoliert`);
    client.isolated = true;
    if (report) notify(`Der Endpoint-Schutz hat eine Verschlüsselung auf ${client.name} gestoppt (${why}). Gerät prüfen und wieder verbinden.`, 'warning', 'EDR hat zugeschlagen');
    return;
  }
  const share = env.shares.find((s) => s.name === 'Daten') ?? env.shares[0];
  client.infected = true;
  if (share) share.encrypted = true;
  log(env, 'SRV-01', '4663', 'crit', `${account} (${client.name}): tausende Dateien in \\\\SRV-01\\${share?.name} verschlüsselt (*.locked)`);
  startIncident(env, { kind: 'ransomware', title: `Ransomware: Freigabe ${share?.name} verschlüsselt`, description: `${why} Das Gerät ${client.name} (${account}) verschlüsselt Dateien. Isolieren, Konto sichern, aus der Sicherung wiederherstellen, Gerät neu aufsetzen.`, started: now, deadline: now + 1440, account, client: client.name, share: share?.name }, report);
}

function escalate(env: ServerEnv, inc: Incident, now: number, report: boolean): void {
  const sec = env.sec!;
  sec.incident = null;
  switch (inc.kind) {
    case 'phishing':
      ransomware(env, inc.account ?? '', now, report, `Der Angreifer hat das Konto ${inc.account} weiter genutzt und Schadsoftware nachgeladen.`);
      break;
    case 'bruteforce': {
      const lockout = env.gpos.some((g) => g.enabled && g.links.includes('@domain') && (g.settings.lockoutThreshold ?? 0) > 0 && (g.settings.lockoutThreshold ?? 0) <= 10);
      if (sec.mfa || lockout) {
        log(env, 'SRV-01', '4740', 'info', `Angriff von ${inc.attackerIp} lief ins Leere (${sec.mfa ? 'MFA' : 'Kontosperrung'})`);
        if (report) notify(`Der Brute-Force-Angriff ist gescheitert – dank ${sec.mfa ? 'MFA' : 'Kontosperrung'}. Der offene RDP-Zugang bleibt trotzdem ein Risiko.`, 'warning', 'Angriff abgewehrt');
      } else ransomware(env, 'administrator', now, report, 'Der Angreifer hat das Administratorkennwort erraten und sich per RDP angemeldet.');
      break;
    }
    case 'ransomware': {
      const share = inc.share;
      const client = sec.clients.find((c) => c.name === inc.client);
      if (client) {
        client.isolated = true;
        client.infected = false;
      }
      const r = share ? restoreShare(env, share) : { ok: false, message: '' };
      const cost = r.ok ? 1500 : 4500;
      const rep = r.ok ? 3 : 8;
      if (!r.ok && share) {
        const sh = env.shares.find((s) => s.name === share);
        if (sh) sh.encrypted = false; // Daten mühsam aus Mails/Papier rekonstruiert
      }
      log(env, 'Sicherheit', 'IR', 'crit', `Vorfall eskaliert: ${r.ok ? 'Betriebsausfall bis zur Wiederherstellung' : 'Datenverlust – keine brauchbare Sicherung'}`);
      effects.push(() => {
        st().addTransaction(-cost, `Schaden Ransomware (${r.ok ? 'Ausfallzeit, Notfalldienstleister' : 'Datenverlust, Rekonstruktion'})`, 'misc');
        st().addReputation(-rep);
      });
      if (report) notify(`${r.ok ? 'Ausfallzeit und Notfalleinsatz' : 'Datenverlust – es gab keine brauchbare Sicherung'}: ${formatMoney(cost)} Schaden, −${rep} Reputation.`, 'error', 'Ransomware-Schaden');
      break;
    }
    case 'miner':
      effects.push(() => {
        st().addTransaction(-300, 'Abuse-Bearbeitung Hoster, Mehrverbrauch', 'misc');
        st().addReputation(-2);
      });
      if (report) notify('Der Hoster hat LNX-01 wegen Missbrauchs gemeldet: 300 € Kosten, −2 Reputation. Der Schadprozess läuft weiter.', 'error', 'Vorfall eskaliert');
      sec.incident = inc;
      sec.incident.deadline = now + 1440;
      break;
  }
}

/** Mitarbeiter im IT-Betrieb dämmen einen Vorfall ein */
function staffResolve(env: ServerEnv, inc: Incident): void {
  const sec = env.sec!;
  switch (inc.kind) {
    case 'phishing': {
      const u = env.users.find((x) => x.sam === inc.account);
      if (u) u.mustChangePw = true;
      if (inc.account && !sec.revoked.includes(inc.account)) sec.revoked.push(inc.account);
      if (inc.senderDomain && !sec.mailBlock.includes(inc.senderDomain)) sec.mailBlock.push(inc.senderDomain);
      break;
    }
    case 'bruteforce':
      if (inc.attackerIp && !sec.blockedIps.includes(inc.attackerIp)) sec.blockedIps.push(inc.attackerIp);
      sec.portForwards = sec.portForwards.filter((p) => p.port !== 3389);
      break;
    case 'ransomware': {
      const c = sec.clients.find((x) => x.name === inc.client);
      if (c) c.isolated = true;
      if (inc.share) restoreShare(env, inc.share);
      if (c) c.infected = false;
      break;
    }
    case 'miner': {
      const l = env.linux['LNX-01'];
      if (l) {
        l.procs = (l.procs ?? []).filter((p) => !p.malicious);
        l.cron = {};
        l.files = l.files.filter((f) => !f.path.startsWith('/tmp/.x'));
      }
      break;
    }
  }
}

function maybeSpawn(env: ServerEnv, day: number, now: number, report: boolean): void {
  const sec = env.sec!;
  // Schonfrist: erst ab Tag 5 und Unternehmensstufe 2 (Balancing für den Einstieg)
  if (day < 5 || st().company.level < 2) return;
  const score = audit(env).score;
  const p = Math.max(0.015, Math.min(0.16, ((100 - score) / 100) * 0.16));
  if (rnd() >= p) return;
  const options: string[] = ['phishing'];
  if (sec.portForwards.some((x) => x.port === 3389)) options.push('bruteforce', 'bruteforce');
  if (sec.portForwards.some((x) => x.port === 22) && !rootLoginOff(env, 'LNX-01') && env.linux['LNX-01']) options.push('miner');
  const kind = pick(options);
  if (kind === 'phishing') {
    const domain = pick(PHISH_DOMAINS);
    // Schulung und Sandbox fangen viele Angriffe ab
    if ((sec.mailSandbox && rnd() < 0.6) || (sec.awareness && rnd() < 0.5)) {
      log(env, 'Mail', 'Gateway', 'info', `Phishing-Mail von ${domain} ${sec.mailSandbox ? 'in der Sandbox abgefangen' : 'von einem Mitarbeiter gemeldet'}`);
      return;
    }
    const victims = env.users.filter((u) => u.enabled && u.sam !== 'administrator');
    if (!victims.length) return;
    const v = pick(victims);
    log(env, 'Mail', 'Gateway', 'info', `Zugestellt an ${v.sam}: Mail von service@${domain} mit Login-Link`);
    if (sec.mfa) {
      log(env, 'Cloud', 'SignIn', 'warn', `Anmeldeversuch ${v.sam} aus dem Ausland – durch MFA blockiert. Kennwort wurde offenbar abgegriffen!`);
      if (report) notify(`MFA hat eine Anmeldung mit dem gestohlenen Kennwort von ${v.sam} blockiert. Kennwort zurücksetzen und ${domain} sperren!`, 'warning', 'Phishing abgewehrt');
      return;
    }
    const ip = pick(ATTACKER_IPS);
    log(env, 'Cloud', 'SignIn', 'crit', `Erfolgreiche Anmeldung ${v.sam} aus ${ip} – ungewöhnlicher Standort`);
    startIncident(env, { kind: 'phishing', title: `Phishing: Konto ${v.sam} kompromittiert`, description: `${v.name} hat auf eine Mail von ${domain} reagiert und das Kennwort eingegeben. Ein Angreifer ist mit dem Konto angemeldet. Kennwort zurücksetzen, Sitzungen widerrufen, Absender sperren.`, started: now, deadline: now + 1440, account: v.sam, senderDomain: domain, attackerIp: ip }, report);
  } else if (kind === 'bruteforce') {
    const ip = pick(ATTACKER_IPS);
    log(env, 'SRV-01', '4625', 'warn', `Anmeldung fehlgeschlagen: administrator · Quelle ${ip} · Typ 10 (RDP) · ${800 + Math.floor(rnd() * 2000)} Versuche`);
    startIncident(env, { kind: 'bruteforce', title: `Brute-Force-Angriff auf RDP von ${ip}`, description: `Seit der Nacht wird das Administratorkennwort per Remotedesktop geraten – RDP ist aus dem Internet erreichbar. Angreifer sperren, Weiterleitung entfernen, Kontosperrung/MFA.`, started: now, deadline: now + 1440, attackerIp: ip }, report);
  } else {
    const l = env.linux['LNX-01']!;
    l.files.push({ path: '/tmp/.x', dir: true, owner: 'www-data', group: 'www-data', mode: 755, sizeMb: 0 }, { path: '/tmp/.x/kworkerds', dir: false, owner: 'www-data', group: 'www-data', mode: 755, sizeMb: 3, content: '\u007fELF… (Binärdatei)' });
    l.procs = [...(l.procs ?? []), { pid: 23711, user: 'www-data', cpu: 97.3, mem: 12.4, cmd: '/tmp/.x/kworkerds -o pool.minexmr.example:3333', malicious: true }];
    l.cron = { ...(l.cron ?? {}), 'www-data': ['* * * * * /tmp/.x/kworkerds -o pool.minexmr.example:3333 >/dev/null 2>&1'] };
    startIncident(env, { kind: 'miner', title: 'Krypto-Miner auf LNX-01', description: 'LNX-01 läuft auf 100 % CPU. SSH ist aus dem Internet erreichbar und Root-Login erlaubt. Schadprozess dauerhaft entfernen und SSH härten.', started: now, deadline: now + 1440 }, report);
  }
}

/** Täglicher Sicherheitslauf der eigenen Firma (aus dem Personal-Tagesablauf) */
export function dailySecurity(day: number, report: boolean): void {
  if (!st().srv.own) return;
  const now = absNow();
  const ops = st().company.employees.filter((e) => e.duty === 'betrieb' && !e.training && !e.leavingDay);
  const best = ops.sort((a, b) => (b.skills.security ?? 0) - (a.skills.security ?? 0))[0];
  own((env) => {
    const inc = env.sec!.incident;
    if (inc) {
      if (!incidentResolved(env) && best && rnd() < 0.3 + ((best.skills.security ?? 0) / 100) * 0.8) {
        staffResolve(env, inc);
        log(env, 'Sicherheit', 'IR', 'info', `${best.name} hat den Vorfall „${inc.title}“ eingedämmt`);
        effects.push(() => st().bumpStat('incidents'));
        if (report) notify(`${best.name} hat „${inc.title}“ eingedämmt. Prüfe die Nachbereitung im Server-Manager.`, 'success', 'IT-Betrieb');
      }
      if (incidentResolved(env) && best) {
        env.sec!.incident = null;
      } else if (!incidentResolved(env) && now >= inc.deadline) escalate(env, inc, now, report);
      return;
    }
    maybeSpawn(env, day, now, report);
  });
  const run = effects;
  effects = [];
  for (const fx of run) fx();
}
