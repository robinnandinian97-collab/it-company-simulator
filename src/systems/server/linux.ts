import type { ShellLine } from '@/systems/tickets/remoteShell';
import type { LinuxState, Server, VNode } from './model';
import { linuxDiskPct, linuxUsedGb } from './logic';

/**
 * Bash-Simulation eines Linux-Servers (Ubuntu). Arbeitet auf einem virtuellen
 * Dateisystem mit Besitzer, Gruppe und Oktal-Rechten, Benutzern/Gruppen,
 * systemd-Diensten und Plattenbelegung. Angemeldet ist "admin" (Mitglied von sudo).
 */
export interface LinuxResult {
  lines: ShellLine[];
  state: LinuxState;
}

const ME = 'admin';
const GID: Record<string, number> = { root: 0, adm: 4, sudo: 27, 'www-data': 33, admin: 1000 };
const gidOf = (l: LinuxState, g: string): number => GID[g] ?? l.users.find((u) => u.name === g)?.uid ?? 1100 + l.groups.indexOf(g);

// ---------------------------------------------------------------- Pfade
export function normPath(cwd: string, p: string): string {
  let path = p.trim();
  if (path === '~' || path.startsWith('~/')) path = `/home/${ME}${path.slice(1)}`;
  if (!path.startsWith('/')) path = `${cwd.replace(/\/$/, '')}/${path}`;
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}

const parentOf = (p: string): string => (p === '/' ? '/' : p.slice(0, p.lastIndexOf('/')) || '/');
const baseName = (p: string): string => (p === '/' ? '/' : p.slice(p.lastIndexOf('/') + 1));
const node = (l: LinuxState, p: string): VNode | undefined => l.files.find((f) => f.path === p);
const children = (l: LinuxState, p: string): VNode[] => l.files.filter((f) => f.path !== p && parentOf(f.path) === p);
const descendants = (l: LinuxState, p: string): VNode[] => l.files.filter((f) => f.path === p || f.path.startsWith(p === '/' ? '/' : `${p}/`));

export function modeString(n: VNode): string {
  const bits = (d: number) => `${d & 4 ? 'r' : '-'}${d & 2 ? 'w' : '-'}${d & 1 ? 'x' : '-'}`;
  const m = n.mode % 1000;
  return `${n.dir ? 'd' : '-'}${bits(Math.floor(m / 100))}${bits(Math.floor(m / 10) % 10)}${bits(m % 10)}`;
}

const userGroups = (l: LinuxState, user: string): string[] => l.users.find((u) => u.name === user)?.groups ?? [];

/** Darf der Benutzer schreiben? (Besitzer → Gruppe → andere, root darf alles) */
export function canWrite(l: LinuxState, n: VNode, user: string): boolean {
  if (user === 'root') return true;
  const m = n.mode % 1000;
  if (n.owner === user) return (Math.floor(m / 100) & 2) !== 0;
  if (userGroups(l, user).includes(n.group)) return (Math.floor(m / 10) % 10 & 2) !== 0;
  return (m % 10 & 2) !== 0;
}

function canRead(l: LinuxState, n: VNode, user: string): boolean {
  if (user === 'root') return true;
  const m = n.mode % 1000;
  if (n.owner === user) return (Math.floor(m / 100) & 4) !== 0;
  if (userGroups(l, user).includes(n.group)) return (Math.floor(m / 10) % 10 & 4) !== 0;
  return (m % 10 & 4) !== 0;
}

const human = (mb: number): string => (mb >= 1024 ? `${(mb / 1024).toFixed(1).replace(/\.0$/, '')}G` : mb >= 1 ? `${Math.round(mb)}M` : `${Math.max(4, Math.round(mb * 1024))}K`);
const sizeOf = (l: LinuxState, p: string): number => descendants(l, p).reduce((a, f) => a + (f.dir ? 0 : f.sizeMb), 0);

/** Symbolische oder oktale chmod-Angabe anwenden */
export function applyChmod(mode: number, spec: string): number | null {
  // Modi werden als Ziffernfolge gespeichert (755 = rwxr-xr-x), daher direkt übernehmen
  if (/^[0-7]{3,4}$/.test(spec)) return Number(spec);
  let digits = [Math.floor(mode / 100) % 10, Math.floor(mode / 10) % 10, mode % 10];
  const special = Math.floor(mode / 1000);
  for (const part of spec.split(',')) {
    const m = /^([ugoa]*)([+\-=])([rwx]*)$/.exec(part);
    if (!m) return null;
    const who = m[1] === '' || m[1].includes('a') ? 'ugo' : m[1];
    const val = (m[3].includes('r') ? 4 : 0) + (m[3].includes('w') ? 2 : 0) + (m[3].includes('x') ? 1 : 0);
    digits = digits.map((d, i) => {
      if (!who.includes('ugo'[i])) return d;
      if (m[2] === '+') return d | val;
      if (m[2] === '-') return d & ~val;
      return val;
    });
  }
  return special * 1000 + digits[0] * 100 + digits[1] * 10 + digits[2];
}

// ---------------------------------------------------------------- Dienste
function journal(svc: LinuxState['services'][number], host: string): string[] {
  const t = 'Nov 17 07:58:';
  if (svc.failReason === 'disk' && !svc.active)
    return [
      `${t}02 ${host} systemd[1]: Starting ${svc.name}.service - A high performance web server and a reverse proxy server...`,
      `${t}02 ${host} nginx[1184]: nginx: [emerg] open() "/run/nginx.pid" failed (28: No space left on device)`,
      `${t}02 ${host} systemd[1]: ${svc.name}.service: Control process exited, code=exited, status=1/FAILURE`,
      `${t}02 ${host} systemd[1]: ${svc.name}.service: Failed with result 'exit-code'.`,
      `${t}02 ${host} systemd[1]: Failed to start ${svc.name}.service.`,
    ];
  if (!svc.active) return [`${t}10 ${host} systemd[1]: Stopped ${svc.name}.service.`];
  return [`${t}02 ${host} systemd[1]: Starting ${svc.name}.service...`, `${t}03 ${host} systemd[1]: Started ${svc.name}.service.`];
}

// ---------------------------------------------------------------- Hilfe
const HELP: ShellLine[] = [
  { text: 'Verfügbare Befehle (Bash-Simulation):', cls: 'hl' },
  { text: '  Navigation:  pwd · cd <pfad> · ls [-l] [-a] [-h] [pfad] · cat <datei> · tail [-n N] <datei>' },
  { text: '  Speicher:    df -h · du -sh <pfad>[/*] · free -h · rm [-r] [-f] <pfad> · truncate -s 0 <datei>' },
  { text: '  Anlegen:     mkdir [-p] <dir> · touch <datei>' },
  { text: '  Rechte:      chmod <775|g+w|o-w> [-R] <pfad> · chown [-R] <user>[:<gruppe>] <pfad> · chgrp <gruppe> <pfad>' },
  { text: '  Benutzer:    whoami · id [user] · groups [user] · useradd [-m] [-G gruppe] <name> · usermod -aG <gruppe> <user>' },
  { text: '               groupadd <gruppe> · passwd <user>' },
  { text: '  Dienste:     systemctl status|start|stop|restart|enable|disable <dienst> · systemctl --failed' },
  { text: '               journalctl -u <dienst> [-n N] · journalctl -xe' },
  { text: '  System:      hostname · ip a · uptime · sudo <befehl> · clear' },
  { text: '  Sicherheit:  ps aux · top · kill [-9] <pid> · crontab -l|-r [-u user] · last · lastb · grep <muster> <datei>' },
  { text: "               ss -tlnp / -tnp · ufw status|enable|allow <port>|deny from <ip> · sed -i 's/alt/neu/' <datei>" },
  { text: '               apt update|upgrade · apt list --upgradable · apt install fail2ban' },
  { text: 'Systemänderungen erfordern root-Rechte: Befehl mit „sudo“ voranstellen.', cls: 'dim' },
];

// ---------------------------------------------------------------- Ausführen
export function runLinux(input: string, state: LinuxState, srv: Pick<Server, 'name' | 'ip' | 'ramGb' | 'ramUsedGb' | 'cores'>): LinuxResult {
  const l = structuredClone(state);
  const out: ShellLine[] = [];
  const say = (text: string, cls?: ShellLine['cls']) => out.push({ text, cls });
  let words = [...input.trim().matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  if (!words.length) return { lines: out, state: l };
  let user = ME;
  if (words[0] === 'sudo') {
    words = words.slice(1);
    user = 'root';
    if (!words.length) {
      say('usage: sudo <command>', 'err');
      return { lines: out, state: l };
    }
  }
  const [cmd, ...args] = words;
  const flags = new Set(args.filter((a) => a.startsWith('-')).flatMap((a) => (a.startsWith('--') ? [a] : a.slice(1).split('').map((c) => `-${c}`))));
  const pos = args.filter((a) => !a.startsWith('-'));
  const host = srv.name.toLowerCase();
  const denied = (what: string) => say(`${cmd}: ${what}: Permission denied`, 'err');
  const needRoot = (): boolean => {
    if (user === 'root') return true;
    say(`${cmd}: Zugriff verweigert – dieser Befehl benötigt root-Rechte. Versuche: sudo ${words.join(' ')}`, 'err');
    return false;
  };
  const resolve = (p: string) => normPath(l.cwd, p);

  switch (cmd) {
    case 'help':
      out.push(...HELP);
      break;
    case 'pwd':
      say(l.cwd);
      break;
    case 'whoami':
      say(user);
      break;
    case 'hostname':
      say(host);
      break;
    case 'uptime':
      say(` 09:14:22 up 41 days,  3:07,  1 user,  load average: 0.${String(12 + (srv.cores % 5)).padStart(2, '0')}, 0.10, 0.08`);
      break;
    case 'ip':
      if (pos[0] === 'a' || pos[0] === 'addr' || pos[0] === 'address') {
        say('1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN');
        say('    inet 127.0.0.1/8 scope host lo', 'dim');
        say('2: ens18: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP');
        say(`    inet ${srv.ip}/24 brd ${srv.ip.split('.').slice(0, 3).join('.')}.255 scope global ens18`, 'hl');
      } else say('Usage: ip a', 'err');
      break;
    case 'cd': {
      const p = resolve(pos[0] ?? '~');
      const n = node(l, p);
      if (!n) say(`bash: cd: ${pos[0]}: No such file or directory`, 'err');
      else if (!n.dir) say(`bash: cd: ${pos[0]}: Not a directory`, 'err');
      else if (!canRead(l, n, user)) say(`bash: cd: ${pos[0]}: Permission denied`, 'err');
      else l.cwd = p;
      break;
    }
    case 'ls': {
      const p = resolve(pos[0] ?? '.');
      const n = node(l, p);
      if (!n) {
        say(`ls: cannot access '${pos[0]}': No such file or directory`, 'err');
        break;
      }
      if (n.dir && !canRead(l, n, user)) {
        say(`ls: cannot open directory '${pos[0] ?? p}': Permission denied`, 'err');
        break;
      }
      const list = n.dir ? children(l, p).sort((a, b) => a.path.localeCompare(b.path)) : [n];
      const long = flags.has('-l');
      if (!long) {
        say(list.map((f) => baseName(f.path) + (f.dir ? '/' : '')).join('  ') || '');
        break;
      }
      say(`total ${list.length * 4}`, 'dim');
      for (const f of list) {
        const size = f.dir ? '4.0K' : flags.has('-h') ? human(f.sizeMb) : String(Math.round(f.sizeMb * 1048576) || f.content?.length || 0);
        say(`${modeString(f)} ${f.dir ? 2 : 1} ${f.owner.padEnd(8)} ${f.group.padEnd(8)} ${size.padStart(f.dir || flags.has('-h') ? 5 : 11)} Nov 17 07:58 ${baseName(f.path)}`, f.mode % 10 & 2 ? 'warn' : undefined);
      }
      break;
    }
    case 'cat':
    case 'tail':
    case 'head': {
      const file = pos.find((x) => !/^\d+$/.test(x));
      if (!file) {
        say(`${cmd}: missing file operand`, 'err');
        break;
      }
      const n = node(l, resolve(file));
      if (!n) say(`${cmd}: ${file}: No such file or directory`, 'err');
      else if (n.dir) say(`${cmd}: ${file}: Is a directory`, 'err');
      else if (!canRead(l, n, user)) denied(file);
      else {
        const lines = (n.content ?? '').split('\n');
        const big = n.sizeMb > 50 && cmd === 'cat' ? ['… (Datei ist sehr groß – Ausgabe gekürzt; nutze tail)'] : [];
        for (const x of cmd === 'cat' ? lines : lines.slice(-10)) say(x);
        for (const x of big) say(x, 'dim');
      }
      break;
    }
    case 'df': {
      const used = linuxUsedGb(l);
      const pct = linuxDiskPct(l);
      say('Filesystem      Size  Used Avail Use% Mounted on', 'dim');
      say(`/dev/sda2        ${l.diskGb}G  ${used.toFixed(1)}G ${Math.max(0, l.diskGb - used).toFixed(1)}G  ${pct}% /`, pct >= 90 ? 'err' : pct >= 85 ? 'warn' : 'ok');
      say('tmpfs           1.6G  1.2M  1.6G   1% /run', 'dim');
      break;
    }
    case 'du': {
      const arg = pos[0] ?? '.';
      if (arg.endsWith('/*')) {
        const p = resolve(arg.slice(0, -2) || '/');
        const n = node(l, p);
        if (!n || !n.dir) {
          say(`du: cannot access '${arg}': No such file or directory`, 'err');
          break;
        }
        const rows = children(l, p).map((c) => ({ c, size: sizeOf(l, c.path) })).sort((a, b) => b.size - a.size);
        for (const r of rows) say(`${human(r.size).padEnd(7)} ${r.c.path}`, r.size > 1024 ? 'warn' : undefined);
      } else {
        const p = resolve(arg);
        if (!node(l, p)) say(`du: cannot access '${arg}': No such file or directory`, 'err');
        else say(`${human(sizeOf(l, p)).padEnd(7)} ${p}`);
      }
      break;
    }
    case 'free':
      say('               total        used        free      shared  buff/cache   available', 'dim');
      say(`Mem:            ${srv.ramGb}Gi        ${srv.ramUsedGb}Gi        ${Math.max(0, srv.ramGb - srv.ramUsedGb - 2)}Gi       12Mi        2.0Gi        ${srv.ramGb - srv.ramUsedGb}Gi`);
      say('Swap:          2.0Gi          0B       2.0Gi');
      break;
    case 'rm': {
      if (!pos.length) {
        say('rm: missing operand', 'err');
        break;
      }
      for (const a of pos) {
        const p = resolve(a);
        const n = node(l, p);
        if (!n) {
          if (!flags.has('-f')) say(`rm: cannot remove '${a}': No such file or directory`, 'err');
          continue;
        }
        if (p === '/' || ['/etc', '/var', '/home', '/srv', '/usr', '/bin'].includes(p)) {
          say(`rm: Löschen von '${p}' wird verweigert – das würde das System zerstören.`, 'err');
          continue;
        }
        if (n.dir && !flags.has('-r')) {
          say(`rm: cannot remove '${a}': Is a directory`, 'err');
          continue;
        }
        const parent = node(l, parentOf(p));
        if (parent && !canWrite(l, parent, user)) {
          say(`rm: cannot remove '${a}': Permission denied`, 'err');
          continue;
        }
        const gone = new Set(descendants(l, p).map((f) => f.path));
        l.files = l.files.filter((f) => !gone.has(f.path));
      }
      break;
    }
    case 'truncate': {
      const file = pos.find((x) => x !== '0');
      const n = file ? node(l, resolve(file)) : undefined;
      if (!args.includes('-s') || !file) say('Usage: truncate -s 0 <datei>', 'err');
      else if (!n || n.dir) say(`truncate: cannot open '${file}' for writing: No such file or directory`, 'err');
      else if (!canWrite(l, n, user)) say(`truncate: cannot open '${file}' for writing: Permission denied`, 'err');
      else {
        n.sizeMb = 0;
        n.content = '';
      }
      break;
    }
    case 'mkdir':
    case 'touch': {
      for (const a of pos) {
        const p = resolve(a);
        if (node(l, p)) {
          if (cmd === 'mkdir' && !flags.has('-p')) say(`mkdir: cannot create directory '${a}': File exists`, 'err');
          continue;
        }
        const parent = node(l, parentOf(p));
        if (!parent) {
          say(`${cmd}: cannot ${cmd === 'mkdir' ? 'create directory' : 'touch'} '${a}': No such file or directory`, 'err');
          continue;
        }
        if (!canWrite(l, parent, user)) {
          say(`${cmd}: cannot ${cmd === 'mkdir' ? 'create directory' : 'touch'} '${a}': Permission denied`, 'err');
          continue;
        }
        const grp = user === 'root' ? 'root' : ME;
        l.files.push(cmd === 'mkdir' ? { path: p, dir: true, owner: user, group: grp, mode: 755, sizeMb: 0 } : { path: p, dir: false, owner: user, group: grp, mode: 644, sizeMb: 0, content: '' });
      }
      break;
    }
    case 'chmod': {
      const [spec, target] = pos;
      const n = target ? node(l, resolve(target)) : undefined;
      if (!spec || !target) {
        say('Usage: chmod <modus> <pfad>  (z. B. chmod 775 /srv/www oder chmod g+w,o-w datei)', 'err');
        break;
      }
      if (!n) {
        say(`chmod: cannot access '${target}': No such file or directory`, 'err');
        break;
      }
      if (user !== 'root' && n.owner !== user) {
        say(`chmod: changing permissions of '${target}': Operation not permitted`, 'err');
        break;
      }
      const targets = flags.has('-R') ? descendants(l, n.path) : [n];
      for (const t of targets) {
        const m = applyChmod(t.mode, spec);
        if (m === null) {
          say(`chmod: invalid mode: '${spec}'`, 'err');
          break;
        }
        t.mode = m;
      }
      break;
    }
    case 'chown':
    case 'chgrp': {
      const [spec, target] = pos;
      if (!spec || !target) {
        say(`Usage: ${cmd === 'chown' ? 'chown [-R] <user>[:<gruppe>]' : 'chgrp [-R] <gruppe>'} <pfad>`, 'err');
        break;
      }
      const n = node(l, resolve(target));
      if (!n) {
        say(`${cmd}: cannot access '${target}': No such file or directory`, 'err');
        break;
      }
      if (!needRoot()) break;
      const [own, grp] = cmd === 'chgrp' ? [undefined, spec] : spec.split(':');
      if (own && !l.users.some((u) => u.name === own)) {
        say(`chown: invalid user: '${spec}'`, 'err');
        break;
      }
      if (grp && !l.groups.includes(grp)) {
        say(`${cmd}: invalid group: '${spec}'`, 'err');
        break;
      }
      for (const t of flags.has('-R') ? descendants(l, n.path) : [n]) {
        if (own) t.owner = own;
        if (grp) t.group = grp;
      }
      break;
    }
    case 'id':
    case 'groups': {
      const name = pos[0] ?? user;
      const u = l.users.find((x) => x.name === name);
      if (!u) {
        say(`${cmd}: '${name}': no such user`, 'err');
        break;
      }
      if (cmd === 'groups') say(`${name} : ${u.groups.join(' ')}`);
      else say(`uid=${u.uid}(${u.name}) gid=${gidOf(l, u.groups[0])}(${u.groups[0]}) groups=${u.groups.map((g) => `${gidOf(l, g)}(${g})`).join(',')}`);
      break;
    }
    case 'useradd':
    case 'adduser': {
      const name = pos[pos.length - 1];
      if (!needRoot()) break;
      if (!name || !/^[a-z_][a-z0-9_-]{0,30}$/.test(name)) {
        say(`${cmd}: invalid user name '${name ?? ''}'`, 'err');
        break;
      }
      if (l.users.some((u) => u.name === name)) {
        say(`${cmd}: user '${name}' already exists`, 'err');
        break;
      }
      const gi = args.indexOf('-G');
      const extra = gi >= 0 ? (args[gi + 1] ?? '').split(',').filter(Boolean) : [];
      const missing = extra.find((g) => !l.groups.includes(g));
      if (missing) {
        say(`${cmd}: group '${missing}' does not exist`, 'err');
        break;
      }
      if (!l.groups.includes(name)) l.groups.push(name);
      l.users.push({ name, uid: Math.max(1000, ...l.users.map((u) => u.uid)) + 1, groups: [name, ...extra] });
      if (flags.has('-m') || cmd === 'adduser') l.files.push({ path: `/home/${name}`, dir: true, owner: name, group: name, mode: 750, sizeMb: 0 });
      if (cmd === 'adduser') say(`Adding user \`${name}' ...`, 'dim');
      break;
    }
    case 'groupadd': {
      const name = pos[0];
      if (!needRoot()) break;
      if (!name) say('Usage: groupadd <gruppe>', 'err');
      else if (l.groups.includes(name)) say(`groupadd: group '${name}' already exists`, 'err');
      else l.groups.push(name);
      break;
    }
    case 'usermod': {
      if (!needRoot()) break;
      const gi = args.findIndex((a) => a === '-aG' || a === '-G' || a === '-Ga');
      const name = pos[pos.length - 1];
      const u = l.users.find((x) => x.name === name);
      if (gi < 0 || !u) {
        say(gi < 0 ? 'Usage: usermod -aG <gruppe> <user>' : `usermod: user '${name}' does not exist`, 'err');
        break;
      }
      const grps = (args[gi + 1] ?? '').split(',').filter(Boolean);
      const missing = grps.find((g) => !l.groups.includes(g));
      if (missing) {
        say(`usermod: group '${missing}' does not exist`, 'err');
        break;
      }
      if (args[gi].includes('a')) u.groups = [...new Set([...u.groups, ...grps])];
      else {
        // ohne -a werden alle bisherigen Zusatzgruppen ersetzt (klassischer Admin-Fehler)
        u.groups = [u.groups[0], ...grps.filter((g) => g !== u.groups[0])];
        if (name === ME) say('Hinweis: Ohne -a wurden alle bisherigen Zusatzgruppen entfernt (auch sudo)!', 'warn');
      }
      break;
    }
    case 'passwd': {
      const name = pos[0] ?? user;
      if (name !== user && !needRoot()) break;
      if (!l.users.some((u) => u.name === name)) say(`passwd: user '${name}' does not exist`, 'err');
      else say('passwd: password updated successfully', 'ok');
      break;
    }
    case 'systemctl': {
      if (args.includes('--failed') || pos[0] === '--failed') {
        const failed = l.services.filter((s) => !s.active && s.enabled);
        say('  UNIT              LOAD   ACTIVE SUB    DESCRIPTION', 'dim');
        for (const s of failed) say(`● ${(s.name + '.service').padEnd(17)} loaded failed failed ${s.name}`, 'err');
        say(`${failed.length} loaded units listed.`);
        break;
      }
      const [action, rawName] = pos;
      const name = (rawName ?? '').replace(/\.service$/, '');
      const svc = l.services.find((s) => s.name === name);
      if (!action || !name) {
        say('Usage: systemctl status|start|stop|restart|enable|disable <dienst>', 'err');
        break;
      }
      if (!svc) {
        say(`Unit ${name}.service could not be found.`, 'err');
        break;
      }
      if (action === 'status') {
        const failed = !svc.active && svc.enabled;
        say(`● ${name}.service`, svc.active ? 'ok' : failed ? 'err' : undefined);
        say(`     Loaded: loaded (/lib/systemd/system/${name}.service; ${svc.enabled ? 'enabled' : 'disabled'}; preset: enabled)`);
        say(`     Active: ${svc.active ? 'active (running) since Mon 2026-11-17 07:58:03 CET' : failed ? 'failed (Result: exit-code) since Mon 2026-11-17 07:58:02 CET' : 'inactive (dead)'}`, svc.active ? 'ok' : failed ? 'err' : 'dim');
        for (const x of journal(svc, host).slice(-3)) say(x, 'dim');
        break;
      }
      if (!['start', 'stop', 'restart', 'enable', 'disable', 'reload'].includes(action)) {
        say(`Unknown command verb '${action}'.`, 'err');
        break;
      }
      if (user !== 'root') {
        say(`Failed to ${action} ${name}.service: Access denied`, 'err');
        say('Hinweis: Dienste verwalten erfordert root – nutze sudo.', 'dim');
        break;
      }
      if (action === 'enable') {
        svc.enabled = true;
        say(`Created symlink /etc/systemd/system/multi-user.target.wants/${name}.service → /lib/systemd/system/${name}.service.`, 'dim');
      } else if (action === 'disable') {
        svc.enabled = false;
        say(`Removed "/etc/systemd/system/multi-user.target.wants/${name}.service".`, 'dim');
      } else if (action === 'stop') svc.active = false;
      else {
        if (svc.failReason === 'disk' && linuxDiskPct(l) >= 95) {
          svc.active = false;
          say(`Job for ${name}.service failed because the control process exited with error code.`, 'err');
          say(`See "systemctl status ${name}.service" and "journalctl -xeu ${name}.service" for details.`, 'dim');
          break;
        }
        svc.active = true;
        svc.failReason = undefined;
        // sshd liest seine Konfiguration erst beim (Neu-)Start
        if (name === 'ssh') l.sshdLoaded = node(l, '/etc/ssh/sshd_config')?.content ?? '';
      }
      break;
    }
    case 'journalctl': {
      const ui = args.findIndex((a) => a === '-u' || a === '-xeu' || a === '-eu');
      const ni = args.indexOf('-n');
      const n = ni >= 0 ? Number(args[ni + 1]) || 10 : 10;
      const svcs = ui >= 0 ? l.services.filter((s) => s.name === (args[ui + 1] ?? '').replace(/\.service$/, '')) : l.services;
      if (ui >= 0 && !svcs.length) {
        say('-- No entries --', 'dim');
        break;
      }
      const lines = svcs.flatMap((s) => journal(s, host));
      for (const x of lines.slice(-n)) say(x, /failed|emerg|Failed/.test(x) ? 'err' : undefined);
      break;
    }
    case 'nginx':
      if (args.includes('-t')) {
        say('nginx: the configuration file /etc/nginx/nginx.conf syntax is ok', 'ok');
        say('nginx: configuration file /etc/nginx/nginx.conf test is successful', 'ok');
      } else say('Nutze systemctl, um nginx zu steuern.', 'dim');
      break;
    case 'apt':
    case 'apt-get': {
      const sub = pos[0];
      const up = l.upgrades ?? { total: 0, security: 0 };
      if (sub === 'list') {
        say(`${up.total} Pakete können aktualisiert werden (${up.security} Sicherheitsupdates).`, up.security ? 'warn' : 'ok');
        if (up.total) say('openssh-server/noble-security 1:9.6p1-3ubuntu13.5 amd64 [upgradable]', 'dim');
        break;
      }
      if (!needRoot()) break;
      if (sub === 'update') {
        say('Holen:1 http://security.ubuntu.com/ubuntu noble-security InRelease [126 kB]', 'dim');
        say(`Paketlisten werden gelesen… Fertig. ${up.total} Pakete können aktualisiert werden.`);
      } else if (sub === 'upgrade' || sub === 'full-upgrade') {
        if (!up.total) say('0 aktualisiert, 0 neu installiert, 0 zu entfernen.', 'ok');
        else {
          say(`${up.total} aktualisiert, 0 neu installiert, 0 zu entfernen und 0 nicht aktualisiert.`, 'ok');
          say('Dienste werden neu gestartet … (needrestart)', 'dim');
          l.upgrades = { total: 0, security: 0 };
        }
      } else if (sub === 'install') {
        const pkg = pos[1];
        if (!pkg) say('Usage: apt install <paket>', 'err');
        else if (pkg !== 'fail2ban') say(`Paket ${pkg} wird in dieser Simulation nicht benötigt.`, 'dim');
        else if ((l.packages ?? []).includes(pkg)) say('fail2ban ist schon die neueste Version.', 'ok');
        else {
          l.packages = [...(l.packages ?? []), pkg];
          l.services.push({ name: 'fail2ban', active: true, enabled: true });
          l.files.push({ path: '/etc/fail2ban', dir: true, owner: 'root', group: 'root', mode: 755, sizeMb: 0 }, { path: '/etc/fail2ban/jail.local', dir: false, owner: 'root', group: 'root', mode: 644, sizeMb: 0, content: '[sshd]\nenabled = true\nmaxretry = 5\nbantime = 1h' });
          say('fail2ban (1.0.2-3) wird eingerichtet …', 'dim');
          say('Created symlink /etc/systemd/system/multi-user.target.wants/fail2ban.service.', 'dim');
          say('fail2ban ist aktiv: SSH-Angreifer werden nach 5 Fehlversuchen für 1 Stunde gesperrt.', 'ok');
        }
      } else say('Usage: apt update | apt upgrade | apt list --upgradable | apt install <paket>', 'err');
      break;
    }
    case 'ps':
    case 'top': {
      const base = [
        { pid: 1, user: 'root', cpu: 0, mem: 0.3, cmd: '/sbin/init' },
        ...l.services.filter((x) => x.active).map((x, i) => ({ pid: 600 + i * 37, user: x.name === 'nginx' ? 'www-data' : 'root', cpu: x.name === 'nginx' ? 0.4 : 0.1, mem: 0.6, cmd: x.name === 'ssh' ? 'sshd: /usr/sbin/sshd -D' : x.name })),
        ...(l.procs ?? []),
      ];
      const list = cmd === 'top' ? [...base].sort((a, b) => b.cpu - a.cpu).slice(0, 12) : base;
      if (cmd === 'top') {
        const load = list.reduce((a, p) => a + p.cpu, 0) / 100;
        say(`top - 09:14:22 up 41 days, load average: ${load.toFixed(2)}, ${(load * 0.9).toFixed(2)}, ${(load * 0.8).toFixed(2)}`, load > 2 ? 'warn' : undefined);
      }
      say('USER       PID %CPU %MEM COMMAND', 'dim');
      for (const p of list) say(`${p.user.padEnd(9)} ${String(p.pid).padStart(5)} ${p.cpu.toFixed(1).padStart(4)} ${p.mem.toFixed(1).padStart(4)} ${p.cmd}`, p.cpu >= 80 ? 'err' : undefined);
      break;
    }
    case 'kill': {
      const pid = Number(pos[0]);
      const p = (l.procs ?? []).find((x) => x.pid === pid);
      if (!pos[0] || !Number.isFinite(pid)) say('Usage: kill [-9] <pid>', 'err');
      else if (!p) say(`bash: kill: (${pos[0]}) - No such process (Dienste stoppst du mit systemctl)`, 'err');
      else if (p.user !== user && user !== 'root') say(`bash: kill: (${pid}) - Operation not permitted`, 'err');
      else l.procs = (l.procs ?? []).filter((x) => x.pid !== pid);
      break;
    }
    case 'crontab': {
      const ui = args.indexOf('-u');
      const target = ui >= 0 ? args[ui + 1] : user;
      if (target !== user && user !== 'root') {
        say(`crontab: must be privileged to use -u`, 'err');
        break;
      }
      const tab = l.cron?.[target] ?? [];
      if (args.includes('-l')) {
        if (!tab.length) say(`no crontab for ${target}`, 'dim');
        for (const x of tab) say(x, x.includes('/tmp/') ? 'err' : undefined);
      } else if (args.includes('-r')) {
        if (!tab.length) say(`no crontab for ${target}`, 'dim');
        l.cron = { ...(l.cron ?? {}), [target]: [] };
      } else say('Usage: crontab -l | -r [-u <user>]', 'err');
      break;
    }
    case 'last':
    case 'lastb': {
      if (cmd === 'lastb' && !needRoot()) break;
      const log = (node(l, '/var/log/auth.log')?.content ?? '').split('\n');
      const hits = log.filter((x) => (cmd === 'last' ? /Accepted/.test(x) : /Failed password/.test(x)));
      if (!hits.length) say(cmd === 'last' ? 'wtmp begins Mon Nov 17 00:00' : 'btmp begins Mon Nov 17 00:00', 'dim');
      for (const x of hits.slice(-15)) {
        const m = /for (?:invalid user )?(\S+) from (\S+)/.exec(x);
        say(`${(m?.[1] ?? '?').padEnd(10)} ssh:notty    ${(m?.[2] ?? '?').padEnd(16)} ${x.slice(0, 15)}`, cmd === 'lastb' ? 'warn' : /root/.test(x) ? 'err' : undefined);
      }
      break;
    }
    case 'grep': {
      const [pattern, file] = pos;
      if (!pattern || !file) {
        say('Usage: grep [-i] <muster> <datei>', 'err');
        break;
      }
      const n = node(l, resolve(file));
      if (!n || n.dir) say(`grep: ${file}: No such file or directory`, 'err');
      else if (!canRead(l, n, user)) say(`grep: ${file}: Permission denied`, 'err');
      else {
        const ci = flags.has('-i');
        const hits = (n.content ?? '').split('\n').filter((x) => (ci ? x.toLowerCase().includes(pattern.toLowerCase()) : x.includes(pattern)));
        for (const x of hits.slice(-30)) say(x);
        if (args.includes('-c')) say(String(hits.length));
      }
      break;
    }
    case 'ss':
    case 'netstat': {
      const listen = args.some((a) => a.includes('l'));
      if (listen) {
        say('State   Local Address:Port   Process', 'dim');
        if (l.services.some((x) => x.name === 'ssh' && x.active)) say('LISTEN  0.0.0.0:22            users:(("sshd",pid=600))');
        if (l.services.some((x) => x.name === 'nginx' && x.active)) say('LISTEN  0.0.0.0:80            users:(("nginx",pid=637))');
      } else {
        say('State   Local Address:Port      Peer Address:Port     Process', 'dim');
        say(`ESTAB   ${srv.ip}:22       192.168.10.50:51522   users:(("sshd"))`);
        for (const p of (l.procs ?? []).filter((x) => x.malicious)) say(`ESTAB   ${srv.ip}:41872    185.220.101.47:3333   users:(("${p.cmd.split('/').pop()}",pid=${p.pid}))`, 'err');
      }
      break;
    }
    case 'ufw': {
      if (!needRoot()) break;
      const fw = l.ufw ?? { enabled: false, rules: [] };
      const sub = pos[0];
      if (!sub || sub === 'status') {
        say(`Status: ${fw.enabled ? 'active' : 'inactive'}`, fw.enabled ? 'ok' : 'warn');
        for (const r of fw.rules) say(`  ${r}`);
      } else if (sub === 'enable') {
        if (!fw.rules.some((r) => r.startsWith('22') || r.startsWith('OpenSSH'))) {
          say('Command may disrupt existing ssh connections. Proceed with operation (y|n)? n', 'warn');
          say('Abgebrochen: Lege zuerst eine Regel für SSH an (ufw allow 22/tcp), sonst sperrst du dich selbst aus.', 'err');
          break;
        }
        fw.enabled = true;
        say('Firewall is active and enabled on system startup', 'ok');
      } else if (sub === 'disable') {
        fw.enabled = false;
        say('Firewall stopped and disabled on system startup', 'warn');
      } else if (sub === 'allow' && pos[1]) {
        fw.rules.push(`${pos[1]} ALLOW Anywhere`);
        say('Rule added', 'ok');
      } else if (sub === 'deny' && pos[1] === 'from' && pos[2]) {
        fw.rules.unshift(`Anywhere DENY ${pos[2]}`);
        say('Rule inserted', 'ok');
      } else if (sub === 'default' && pos[1] === 'deny') {
        say("Default incoming policy changed to 'deny'", 'ok');
      } else say('Usage: ufw status | enable | disable | allow <port>[/tcp] | deny from <ip> | default deny incoming', 'err');
      l.ufw = fw;
      break;
    }
    case 'sed': {
      const expr = pos[0];
      const file = pos[1];
      const m = expr ? /^s\/((?:[^/\\]|\\.)*)\/((?:[^/\\]|\\.)*)\/(g?)$/.exec(expr) : null;
      if (!args.includes('-i') || !m || !file) {
        say("Usage: sed -i 's/alt/neu/' <datei>   (Ersetzen direkt in der Datei)", 'err');
        break;
      }
      const n = node(l, resolve(file));
      if (!n || n.dir) say(`sed: can't read ${file}: No such file or directory`, 'err');
      else if (!canWrite(l, n, user)) say(`sed: couldn't open temporary file ${file}: Permission denied`, 'err');
      else {
        const re = new RegExp(m[1], m[3] ? 'g' : '');
        n.content = (n.content ?? '').split('\n').map((line) => line.replace(re, m[2])).join('\n');
      }
      break;
    }
    case 'reboot':
    case 'shutdown':
      say('Neustart im laufenden Betrieb verweigert – Kunden arbeiten auf diesem Server.', 'warn');
      break;
    default:
      say(`${cmd}: command not found  (Liste der Befehle: help)`, 'err');
  }
  respawn(l);
  return { lines: out, state: l };
}

/** Cron startet Schadsoftware erneut, solange Eintrag und Datei vorhanden sind */
function respawn(l: LinuxState): void {
  for (const [owner, lines] of Object.entries(l.cron ?? {})) {
    for (const line of lines) {
      const path = /(\/tmp\/\S+)/.exec(line)?.[1];
      if (!path || !l.files.some((f) => f.path === path)) continue;
      if ((l.procs ?? []).some((p) => p.cmd.startsWith(path))) continue;
      const pid = 20000 + Math.floor(Math.random() * 9000);
      l.procs = [...(l.procs ?? []), { pid, user: owner, cpu: 97.3, mem: 12.4, cmd: `${path} -o pool.minexmr.example:3333`, malicious: true }];
    }
  }
}
