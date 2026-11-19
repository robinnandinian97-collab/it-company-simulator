import './server.css';
import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { absNow, absToText, markSolved, setHelpUsed } from '@/systems/tickets/tickets';
import { projectHere } from '@/systems/field/fieldservice';
import type { ShellLine } from '@/systems/tickets/remoteShell';
import { GPO_SETTINGS, RIGHT_LABEL, RIGHT_ORDER, type Ace, type GpoSettings, type Right, type ServerEnv, type Vm } from '@/systems/server/model';
import {
  alerts,
  backupSources,
  canCreateVm,
  canStartVm,
  diskCleanup,
  diskPct,
  effectiveAccess,
  hvUsage,
  isIpv4,
  linuxDiskPct,
  membershipOf,
  ouPath,
  pruneTarget,
  resolveName,
  restoreTest,
  rsop,
  rule321,
  runBackup,
  scopeInfo,
  validSam,
  type Alert,
} from '@/systems/server/logic';
import { runLinux } from '@/systems/server/linux';
import { ALL_SERVER_EXERCISES as SERVER_EXERCISES, ownEnv, serverTaskById, type ModuleId, type ServerTask } from '@/systems/server/tasks';
import { PORT_SERVICES, audit, ensureSec, incidentResolved, installUpdates, reimage, restoreShare, setIsolated, type SecLevel } from '@/systems/server/security';
import { payStage } from '@/systems/tickets/tickets';
import { AWARENESS_COST, SEC_LICENSES } from '@/systems/economy/finance';
import { clear, h, icon , keepScroll } from '../dom';

type EnvMode = 'exercise' | 'own' | 'project';
type Msg = { kind: 'error' | 'ok' | 'info'; text: string } | null;

const MODULES: { id: ModuleId; label: string; desc: string }[] = [
  { id: 'overview', label: 'Übersicht', desc: 'Server, Rollen, Auslastung, Datenträger und Dienste' },
  { id: 'ad', label: 'Benutzer & Gruppen', desc: 'Active Directory: Konten, Organisationseinheiten, Gruppen' },
  { id: 'shares', label: 'Freigaben & Rechte', desc: 'Freigabe- und NTFS-Berechtigungen, effektiver Zugriff' },
  { id: 'gpo', label: 'Gruppenrichtlinien', desc: 'GPOs anlegen, verknüpfen und das Richtlinienergebnis prüfen' },
  { id: 'dns', label: 'DNS', desc: 'Forward-Lookupzone, Einträge und Namensauflösung' },
  { id: 'dhcp', label: 'DHCP', desc: 'Bereiche, Ausschlüsse, Optionen und Auslastung' },
  { id: 'hyperv', label: 'Hyper-V', desc: 'Virtuelle Maschinen und Ressourcen des Hosts' },
  { id: 'backup', label: 'Datensicherung', desc: 'Sicherungsaufträge, Ziele, Wiederherstellung, 3-2-1-Regel' },
  { id: 'monitor', label: 'Monitoring', desc: 'Aus dem Zustand abgeleitete Alarme aller Systeme' },
  { id: 'security', label: 'Sicherheit', desc: 'Audit, Schutzmaßnahmen, Ereignisprotokoll und Vorfallreaktion' },
  { id: 'linux', label: 'Linux-Konsole', desc: 'SSH-Sitzung auf Linux-Servern (Bash)' },
];

const RIGHT_OPTS: [string, string][] = RIGHT_ORDER.filter((r) => r !== 'none').map((r) => [r, RIGHT_LABEL[r]]);

/**
 * Server-Manager: Verwaltung einer simulierten Firmen-IT (Windows-Domäne und Linux)
 * mit Übungen, eigener Umgebung und Kundenaufträgen.
 */
export class ServerConsole {
  private readonly overlay: HTMLDivElement;
  private readonly tabs: HTMLDivElement;
  private readonly nav: HTMLDivElement;
  private readonly main: HTMLDivElement;
  private readonly side: HTMLDivElement;
  /** zuletzt gezeigtes Modul (Wechsel → Hauptbereich beginnt oben) */
  private lastView = '';
  private mode: EnvMode = 'exercise';
  private exerciseId = SERVER_EXERCISES[0].id;
  private module: ModuleId = SERVER_EXERCISES[0].focus;
  private message: Msg = null;
  private help: Record<string, number> = {};
  private onExit: (() => void) | null = null;
  // Modul-Zustand (nur Oberfläche)
  private selUser: string | null = null;
  private ouFilter = '';
  private selShare = '';
  private accessUser = '';
  private rsopUser = '';
  private dnsQuery = '';
  private dnsResult: ReturnType<typeof resolveName> | null = null;
  private linuxSrv = '';
  private transcripts = new Map<string, ShellLine[]>();
  private history: string[] = [];
  private histPos = -1;

  constructor(parent: HTMLElement) {
    this.tabs = h('div', { class: 'nl-tabs' });
    this.nav = h('div', { class: 'sv-nav' });
    this.main = h('div', { class: 'sv-main' });
    this.side = h('div', { class: 'sv-side' });
    const head = h(
      'div',
      { class: 'nl-head' },
      h('div', { class: 'nl-title' }, icon('server', 18), h('div', {}, h('b', {}, 'Server-Manager'), h('div', { class: 'mg-muted' }, 'Windows Server · Active Directory · Linux'))),
      this.tabs,
      h('button', { class: 'icon-btn', title: 'Schließen (ESC)', 'aria-label': 'Schließen', onclick: () => this.close() }, icon('close', 18)),
    );
    const win = h('div', { class: 'nl-window sv-window', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Server-Manager' }, head, h('div', { class: 'sv-body' }, this.nav, this.main, this.side));
    this.overlay = h('div', { class: 'overlay sv-overlay hidden' }, win);
    parent.append(this.overlay);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(onExit: () => void, mode?: EnvMode): void {
    this.onExit = onExit;
    const s = gameStore.getState();
    if (!s.srv.own) s.updateSrv((srv) => void (srv.own = ownEnv(s.company.name)));
    if (mode) this.setEnvMode(mode);
    else if (s.srv.project && this.mode !== 'project') this.setEnvMode('project');
    if (this.mode === 'project' && (!s.srv.project || !projectHere(s.srv.project.ticketId))) this.setEnvMode('exercise');
    this.overlay.classList.remove('hidden');
    this.message = null;
    this.render();
  }

  close(): void {
    if (!this.isOpen) return;
    this.overlay.classList.add('hidden');
    const cb = this.onExit;
    this.onExit = null;
    cb?.();
  }

  // ------------------------------------------------------------------ Zustand
  private get task(): ServerTask | null {
    if (this.mode === 'exercise') return serverTaskById(this.exerciseId) ?? null;
    if (this.mode === 'project') {
      const p = gameStore.getState().srv.project;
      return p ? (serverTaskById(p.taskId) ?? null) : null;
    }
    return null;
  }

  private get env(): ServerEnv {
    const srv = gameStore.getState().srv;
    if (this.mode === 'own') return srv.own ?? ownEnv(gameStore.getState().company.name);
    if (this.mode === 'project' && srv.project) return srv.project.env;
    return srv.exercises[this.exerciseId] ?? serverTaskById(this.exerciseId)!.build();
  }

  private get envKey(): string {
    return this.mode === 'exercise' ? `ex:${this.exerciseId}` : this.mode;
  }

  private setEnvMode(m: EnvMode): void {
    this.mode = m;
    this.message = null;
    this.selUser = null;
    this.dnsResult = null;
    this.linuxSrv = '';
    const t = this.task;
    this.module = t ? t.focus : 'overview';
  }

  /** Änderung auf einer Kopie ausführen, speichern, Ziele prüfen, neu zeichnen */
  private mutate(fn: (e: ServerEnv) => string | void, ok?: string): void {
    const e = structuredClone(this.env);
    const err = fn(e);
    if (typeof err === 'string') {
      this.message = { kind: 'error', text: err };
      this.render();
      return;
    }
    gameStore.getState().updateSrv((srv) => {
      if (this.mode === 'own') srv.own = e;
      else if (this.mode === 'project' && srv.project) srv.project.env = e;
      else srv.exercises[this.exerciseId] = e;
    });
    this.message = ok ? { kind: 'ok', text: ok } : this.message?.kind === 'error' ? null : this.message;
    this.checkGoals();
    this.render();
  }

  private checkGoals(): void {
    const task = this.task;
    if (!task) return;
    const env = this.env;
    // Mehrstufige Projekte: jede abgeschlossene Phase (in Reihenfolge) wird als Abschlag berechnet
    const proj = gameStore.getState().srv.project;
    if (this.mode === 'project' && proj && task.stages) {
      const t = gameStore.getState().tickets.find((x) => x.id === proj.ticketId);
      if (t) {
        for (let i = t.stagesDone ?? 0; i < task.stages.length - 1; i++) {
          const st = task.stages[i];
          if (!st.goals.every((g) => task.goals[g].check(env))) break;
          payStage(t.id, i, st.title, st.pay);
          this.message = { kind: 'ok', text: `Phase ${i + 1} „${st.title}“ abgeschlossen – Abschlag wurde berechnet.` };
        }
      }
    }
    if (!task.goals.every((g) => g.check(env))) return;
    const s = gameStore.getState();
    if (this.mode === 'exercise' && !s.srv.done.includes(task.id)) {
      s.updateSrv((srv) => void srv.done.push(task.id));
      const xp = (this.help[task.id] ?? 0) >= 3 ? Math.round(task.xp / 2) : task.xp;
      s.addXp(xp);
      sound('success');
      notify(`Alle Ziele erfüllt · +${xp} XP`, 'success', `Übung geschafft: ${task.title}`);
      this.message = { kind: 'ok', text: 'Alle Ziele erfüllt – sehr gut! Wähle die nächste Übung.' };
    } else if (this.mode === 'project' && s.srv.project) {
      const t = s.tickets.find((x) => x.id === s.srv.project!.ticketId);
      if (t && !t.solved) {
        markSolved(t.id);
        this.message = { kind: 'ok', text: 'Alle Anforderungen des Kunden erfüllt. Schließe das Ticket in den Aufträgen ab (Rechnung).' };
      }
    }
  }

  // ------------------------------------------------------------------ Grundgerüst
  private render(): void {
    if (this.mode === 'exercise' && !gameStore.getState().srv.exercises[this.exerciseId]) {
      const e = serverTaskById(this.exerciseId)!.build();
      gameStore.getState().updateSrv((srv) => void (srv.exercises[this.exerciseId] = e));
    }
    // Navigation, Hauptbereich und Aufgabenleiste behalten ihre Scrollposition; ein anderes Modul beginnt oben
    const view = `${this.mode}|${this.module}`;
    keepScroll(this.overlay, () => {
      this.renderTabs();
      this.renderNav();
      this.renderMain();
      this.renderSide();
    });
    if (view !== this.lastView) this.main.scrollTop = 0;
    this.lastView = view;
    if (this.module === 'linux') {
      const term = this.main.querySelector<HTMLElement>('.sv-term');
      if (term) term.scrollTop = term.scrollHeight;
      this.main.querySelector<HTMLInputElement>('.sv-term-input')?.focus();
    }
  }

  private renderTabs(): void {
    clear(this.tabs);
    const srv = gameStore.getState().srv;
    const tab = (m: EnvMode, label: string, enabled = true) =>
      h('button', { class: `nl-tab ${this.mode === m ? 'active' : ''}`, disabled: !enabled, onclick: () => { this.setEnvMode(m); this.render(); } }, label);
    this.tabs.append(
      tab('exercise', `Übungen (${srv.done.filter((d) => SERVER_EXERCISES.some((e) => e.id === d)).length}/${SERVER_EXERCISES.length})`),
      tab('own', 'Eigene Server'),
      tab('project', srv.project ? 'Kundenauftrag ●' : 'Kundenauftrag', !!srv.project && projectHere(srv.project.ticketId)),
    );
  }

  private renderNav(): void {
    clear(this.nav);
    const env = this.env;
    const al = alerts(env);
    const hasLinux = env.servers.some((s) => s.os === 'linux');
    for (const m of MODULES) {
      if (m.id === 'linux' && !hasLinux) continue;
      if (m.id === 'hyperv' && !env.hvHost) continue;
      const badge = m.id === 'monitor' ? al.filter((a) => a.severity !== 'info').length : 0;
      const crit = al.some((a) => a.severity === 'kritisch');
      this.nav.append(
        h(
          'button',
          { class: `sv-nav-btn ${this.module === m.id ? 'active' : ''}`, onclick: () => { this.module = m.id; this.message = null; this.render(); } },
          h('span', {}, m.label),
          badge ? h('span', { class: `sv-badge ${crit ? 'crit' : 'warn'}` }, String(badge)) : null,
        ),
      );
    }
    this.nav.append(h('div', { class: 'sv-nav-foot' }, h('div', {}, env.company), h('div', { class: 'mg-muted' }, `Domäne ${env.domain}`)));
  }

  private renderMain(): void {
    clear(this.main);
    const m = MODULES.find((x) => x.id === this.module) ?? MODULES[0];
    this.main.append(h('div', { class: 'sv-mhead' }, h('h2', {}, m.label), h('span', { class: 'mg-muted' }, m.desc)));
    if (this.message) this.main.append(h('div', { class: `nl-msg sv-msg ${this.message.kind}` }, this.message.text));
    const env = this.env;
    const body = h('div', { class: 'sv-content' });
    this.main.append(body);
    const map: Record<ModuleId, () => HTMLElement> = {
      overview: () => this.viewOverview(env),
      ad: () => this.viewAd(env),
      shares: () => this.viewShares(env),
      gpo: () => this.viewGpo(env),
      dns: () => this.viewDns(env),
      dhcp: () => this.viewDhcp(env),
      hyperv: () => this.viewHyperV(env),
      backup: () => this.viewBackup(env),
      monitor: () => this.viewMonitor(env),
      linux: () => this.viewLinux(env),
      security: () => this.viewSecurity(env),
    };
    body.append(map[this.module]());
  }

  // ------------------------------------------------------------------ Bausteine
  private input(value: string | number, onChange: (v: string) => void, opts: { label: string; placeholder?: string; type?: string; cls?: string } = { label: '' }): HTMLInputElement {
    const i = h('input', { class: `nl-input ${opts.cls ?? ''}`, value: String(value), placeholder: opts.placeholder ?? '', type: opts.type ?? 'text', 'aria-label': opts.label, spellcheck: 'false' });
    i.addEventListener('change', () => onChange(i.value));
    i.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') i.blur();
    });
    return i;
  }

  private select(options: [string, string][], value: string, onChange: (v: string) => void, label: string): HTMLSelectElement {
    const s = h('select', { class: 'nl-input', 'aria-label': label }, ...options.map(([v, l]) => h('option', { value: v }, l)));
    s.value = value;
    s.addEventListener('change', () => onChange(s.value));
    return s;
  }

  private check(checked: boolean, label: string, onChange: (v: boolean) => void): HTMLLabelElement {
    const c = h('input', { type: 'checkbox', checked });
    c.addEventListener('change', () => onChange((c as HTMLInputElement).checked));
    return h('label', { class: 'sv-check' }, c, h('span', {}, label));
  }

  private btn(label: string, onclick: () => void, cls = '', disabled = false, title = ''): HTMLButtonElement {
    return h('button', { class: `btn mg-small ${cls}`, onclick, disabled, title: title || undefined }, label);
  }

  private bar(pct: number, warnAt = 80, critAt = 90): HTMLElement {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    const cls = p >= critAt ? 'crit' : p >= warnAt ? 'warn' : '';
    return h('div', { class: `sv-bar ${cls}`, role: 'meter', 'aria-valuenow': p, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('div', { style: `width:${p}%` }));
  }

  private pill(text: string, cls: '' | 'ok' | 'warn' | 'crit' | 'muted' = ''): HTMLElement {
    return h('span', { class: `sv-pill ${cls}` }, text);
  }

  private card(title: string | Node, ...children: (Node | null | false)[]): HTMLElement {
    return h('section', { class: 'sv-card' }, typeof title === 'string' ? h('h3', {}, title) : title, ...children);
  }

  private table(head: string[], rows: (Node | string)[][], cls = ''): HTMLElement {
    return h(
      'table',
      { class: `sv-table ${cls}` },
      h('thead', {}, h('tr', {}, ...head.map((x) => h('th', {}, x)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, c))))),
    );
  }

  private form(...children: (Node | null)[]): HTMLElement {
    return h('div', { class: 'sv-form' }, ...children);
  }

  private field(label: string, ctrl: Node): HTMLElement {
    return h('label', { class: 'sv-field' }, h('span', {}, label), ctrl);
  }

  private ouLabel(env: ServerEnv, ou: string): string {
    return ou === '@domain' ? `Domäne ${env.domain}` : ouPath(env, ou).join(' › ');
  }

  // ================================================================== Übersicht
  private viewOverview(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    const al = alerts(env);
    const crit = al.filter((a) => a.severity === 'kritisch').length;
    const warn = al.filter((a) => a.severity === 'warnung').length;
    box.append(
      h(
        'button',
        { class: `sv-alertbar ${crit ? 'crit' : warn ? 'warn' : 'ok'}`, onclick: () => { this.module = 'monitor'; this.render(); } },
        icon(crit || warn ? 'warn' : 'check', 16),
        crit || warn ? `${crit} kritische Alarme · ${warn} Warnungen – zum Monitoring` : 'Alle Systeme in Ordnung',
      ),
    );
    for (const s of env.servers) {
      const head = h(
        'div',
        { class: 'sv-srvhead' },
        h('div', {}, h('h3', {}, s.name), h('div', { class: 'mg-muted' }, `${s.osLabel} · ${s.ip} · ${s.cores} Kerne · ${s.ramGb} GB RAM`)),
        h('div', { class: 'sv-roles' }, ...s.roles.map((r) => this.pill(r))),
      );
      const metrics = h(
        'div',
        { class: 'sv-metrics' },
        h('div', {}, h('span', {}, `CPU ${s.cpuLoad} %`), this.bar(s.cpuLoad)),
        h('div', {}, h('span', {}, `RAM ${s.ramUsedGb} / ${s.ramGb} GB`), this.bar((s.ramUsedGb / s.ramGb) * 100)),
      );
      if (s.os === 'windows') {
        const temp = s.disks.reduce((a, d) => a + (d.tempGb ?? 0), 0);
        const disks = h('div', { class: 'sv-disks' });
        for (const d of s.disks) disks.append(h('div', { class: 'sv-disk' }, h('b', {}, d.name), this.bar(diskPct(d)), h('span', {}, `${d.usedGb} / ${d.sizeGb} GB (${diskPct(d)} %)${d.tempGb ? ` · ${d.tempGb} GB temporär` : ''}`)));
        const svcRows = s.services.map((x) => [
          h('span', {}, x.label, h('small', { class: 'mg-muted' }, ` (${x.name})`)),
          this.pill(x.running ? 'Wird ausgeführt' : 'Beendet', x.running ? 'ok' : x.critical ? 'crit' : 'warn'),
          this.btn(x.running ? 'Beenden' : 'Starten', () => this.mutate((e) => {
            const sv = e.servers.find((y) => y.name === s.name)!.services.find((y) => y.name === x.name)!;
            sv.running = !sv.running;
          }, `Dienst „${x.label}“ auf ${s.name} wurde ${x.running ? 'beendet' : 'gestartet'}.`)),
        ]);
        box.append(
          this.card(
            head,
            metrics,
            h('h4', {}, 'Datenträger'),
            disks,
            this.btn(temp ? `Datenträgerbereinigung (${temp} GB freigeben)` : 'Datenträgerbereinigung', () => this.mutate((e) => {
              const freed = diskCleanup(e.servers.find((y) => y.name === s.name)!);
              if (!freed) return 'Es gibt keine temporären Dateien mehr, die bereinigt werden können.';
            }, `Datenträgerbereinigung auf ${s.name}: ${temp} GB temporäre Dateien und Update-Reste entfernt.`), '', !temp),
            h('h4', {}, 'Dienste'),
            this.table(['Dienst', 'Status', ''], svcRows),
          ),
        );
      } else {
        const l = env.linux[s.name];
        const pct = linuxDiskPct(l);
        box.append(
          this.card(
            head,
            metrics,
            h('h4', {}, 'Dateisystem'),
            h('div', { class: 'sv-disk' }, h('b', {}, '/'), this.bar(pct, 85, 90), h('span', {}, `${pct} % von ${l?.diskGb ?? 0} GB`)),
            h('h4', {}, 'Dienste (systemd)'),
            this.table(['Dienst', 'Status', 'Autostart'], (l?.services ?? []).map((x) => [`${x.name}.service`, this.pill(x.active ? 'active (running)' : x.enabled ? 'failed' : 'inactive', x.active ? 'ok' : x.enabled ? 'crit' : 'muted'), x.enabled ? 'enabled' : 'disabled'])),
            h('p', { class: 'mg-muted' }, 'Linux-Server verwaltest du über die Konsole (SSH).'),
            this.btn('Konsole öffnen', () => { this.module = 'linux'; this.linuxSrv = s.name; this.render(); }, 'primary'),
          ),
        );
      }
    }
    return box;
  }

  // ================================================================== Active Directory
  private viewAd(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-cols' });
    const left = h('div', { class: 'sv-stack' });
    const right = h('div', { class: 'sv-stack' });
    box.append(left, right);
    const ouOpts: [string, string][] = env.ous.map((o) => [o.name, this.ouLabel(env, o.name)]);

    // Benutzerliste
    const users = env.users.filter((u) => !this.ouFilter || u.ou === this.ouFilter);
    const rows = users.map((u) => {
      const tr = [
        h('button', { class: `sv-link ${this.selUser === u.sam ? 'active' : ''}`, onclick: () => { this.selUser = u.sam; this.render(); } }, u.sam),
        u.name,
        u.ou,
        !u.enabled ? this.pill('deaktiviert', 'muted') : u.locked ? this.pill('gesperrt', 'crit') : this.pill('aktiv', 'ok'),
      ];
      return tr;
    });
    left.append(
      this.card(
        h('div', { class: 'sv-cardhead' }, h('h3', {}, 'Benutzer'), this.select([['', 'Alle OUs'], ...ouOpts], this.ouFilter, (v) => { this.ouFilter = v; this.render(); }, 'Nach OU filtern')),
        this.table(['Anmeldename', 'Name', 'OU', 'Status'], rows),
      ),
    );

    // Neuer Benutzer
    const draft = { sam: '', name: '', ou: this.ouFilter || 'Mitarbeiter', must: true };
    left.append(
      this.card(
        'Neuer Benutzer',
        this.form(
          this.field('Anmeldename', this.input('', (v) => (draft.sam = v.trim().toLowerCase()), { label: 'Anmeldename', placeholder: 'vorname.nachname' })),
          this.field('Vollständiger Name', this.input('', (v) => (draft.name = v.trim()), { label: 'Vollständiger Name', placeholder: 'Vorname Nachname' })),
          this.field('Organisationseinheit', this.select(ouOpts, draft.ou, (v) => (draft.ou = v), 'OU')),
          this.check(true, 'Benutzer muss Kennwort bei der nächsten Anmeldung ändern', (v) => (draft.must = v)),
          this.btn('Konto anlegen', () => this.mutate((e) => {
            if (!validSam(draft.sam)) return 'Ungültiger Anmeldename: Kleinbuchstaben, Ziffern, Punkt oder Bindestrich (z. B. j.berger), keine Umlaute/Leerzeichen.';
            if (e.users.some((u) => u.sam === draft.sam)) return `Das Konto „${draft.sam}“ existiert bereits.`;
            if (!draft.name) return 'Bitte den vollständigen Namen angeben.';
            e.users.push({ sam: draft.sam, name: draft.name, ou: draft.ou, enabled: true, locked: false, mustChangePw: draft.must, groups: [] });
            this.selUser = draft.sam;
          }, `Konto ${draft.sam || ''} angelegt. Ein Startkennwort wurde vergeben – Gruppen jetzt rechts zuweisen.`), 'primary'),
        ),
      ),
    );

    // Details
    const u = env.users.find((x) => x.sam === this.selUser);
    if (u) {
      const upd = (fn: (x: (typeof env.users)[number]) => void, ok?: string) => this.mutate((e) => fn(e.users.find((x) => x.sam === u.sam)!), ok);
      const addable = env.groups.filter((g) => !u.groups.includes(g.name) && g.name !== 'Domänen-Benutzer').map((g): [string, string] => [g.name, g.name]);
      let toAdd = addable[0]?.[0] ?? '';
      right.append(
        this.card(
          `Konto ${u.sam}`,
          this.form(
            this.field('Name', this.input(u.name, (v) => upd((x) => void (x.name = v.trim() || x.name)), { label: 'Name' })),
            this.field('Organisationseinheit', this.select(ouOpts, u.ou, (v) => upd((x) => void (x.ou = v), `${u.sam} wurde in die OU „${v}“ verschoben.`), 'OU')),
            this.check(u.enabled, 'Konto aktiviert', (v) => upd((x) => void (x.enabled = v), v ? 'Konto aktiviert.' : 'Konto deaktiviert – Anmeldung nicht mehr möglich.')),
            this.check(u.mustChangePw, 'Kennwort bei nächster Anmeldung ändern', (v) => upd((x) => void (x.mustChangePw = v))),
          ),
          h(
            'div',
            { class: 'sv-row' },
            u.locked ? this.btn('Konto entsperren', () => upd((x) => void (x.locked = false), `Konto ${u.sam} entsperrt.`), 'primary') : null,
            this.btn('Kennwort zurücksetzen', () => upd((x) => { x.mustChangePw = true; x.locked = false; }, `Neues Startkennwort für ${u.sam} vergeben. Der Benutzer muss es bei der Anmeldung ändern.`)),
            u.sam !== 'administrator'
              ? this.btn('Konto löschen', () => this.mutate((e) => { e.users = e.users.filter((x) => x.sam !== u.sam); this.selUser = null; }, `Konto ${u.sam} gelöscht. Tipp: Ausgeschiedene Mitarbeiter besser erst deaktivieren.`), 'danger')
              : null,
          ),
          h('h4', {}, 'Mitglied von (direkt)'),
          h('div', { class: 'sv-chips' }, ...(u.groups.length ? u.groups.map((g) => h('span', { class: 'sv-chip' }, g, h('button', { title: 'Entfernen', 'aria-label': `Aus ${g} entfernen`, onclick: () => upd((x) => void (x.groups = x.groups.filter((y) => y !== g)), `${u.sam} aus ${g} entfernt.`) }, '×'))) : [h('span', { class: 'mg-muted' }, 'keine Gruppen')])),
          addable.length
            ? h('div', { class: 'sv-row' }, this.select(addable, toAdd, (v) => (toAdd = v), 'Gruppe'), this.btn('Hinzufügen', () => upd((x) => void (toAdd && !x.groups.includes(toAdd) && x.groups.push(toAdd)), `${u.sam} ist jetzt Mitglied von ${toAdd}.`)))
            : null,
          h('h4', {}, 'Effektive Gruppenmitgliedschaften'),
          h('ul', { class: 'sv-list' }, ...membershipOf(env, u.sam).map((m) => h('li', {}, h('b', {}, m.group), h('span', { class: 'mg-muted' }, ` · ${m.via}`)))),
        ),
      );
    } else right.append(this.card('Konto', h('p', { class: 'mg-muted' }, 'Wähle links ein Konto aus, um es zu bearbeiten.')));

    // Gruppen
    const gDraft = { name: '', desc: '' };
    right.append(
      this.card(
        'Gruppen',
        this.table(
          ['Gruppe', 'Mitglieder', 'Enthält Gruppen'],
          env.groups.map((g) => {
            const members = g.name === 'Domänen-Benutzer' ? ['alle Benutzer'] : env.users.filter((x) => x.groups.includes(g.name)).map((x) => x.sam);
            const others = env.groups.filter((o) => o.name !== g.name && !g.nested.includes(o.name) && o.name !== 'Domänen-Benutzer').map((o): [string, string] => [o.name, o.name]);
            let nestSel = '';
            return [
              h('div', {}, h('b', {}, g.name), h('div', { class: 'mg-muted sv-small' }, g.description)),
              h('span', { class: 'sv-small' }, members.join(', ') || '–'),
              h(
                'div',
                { class: 'sv-chips' },
                ...g.nested.map((n) => h('span', { class: 'sv-chip' }, n, h('button', { title: 'Entfernen', 'aria-label': `${n} aus ${g.name} entfernen`, onclick: () => this.mutate((e) => { const x = e.groups.find((y) => y.name === g.name)!; x.nested = x.nested.filter((y) => y !== n); }) }, '×'))),
                g.name !== 'Domänen-Benutzer' && others.length
                  ? this.select([['', '+ Gruppe aufnehmen'], ...others], '', (v) => {
                      nestSel = v;
                      if (nestSel) this.mutate((e) => void e.groups.find((y) => y.name === g.name)!.nested.push(nestSel), `${nestSel} ist jetzt Mitglied von ${g.name}.`);
                    }, `Gruppe in ${g.name} aufnehmen`)
                  : null,
              ),
            ];
          }),
        ),
        this.form(
          this.field('Neue Gruppe', this.input('', (v) => (gDraft.name = v.trim()), { label: 'Gruppenname', placeholder: 'z. B. GG-Einkauf oder DL-Projekte-Lesen' })),
          this.field('Beschreibung', this.input('', (v) => (gDraft.desc = v.trim()), { label: 'Beschreibung' })),
          this.btn('Gruppe anlegen', () => this.mutate((e) => {
            if (!/^[\wÄÖÜäöüß-]{2,40}$/.test(gDraft.name)) return 'Ungültiger Gruppenname.';
            if (e.groups.some((g) => g.name.toLowerCase() === gDraft.name.toLowerCase())) return 'Diese Gruppe existiert bereits.';
            e.groups.push({ name: gDraft.name, description: gDraft.desc || 'Sicherheitsgruppe', nested: [] });
          }, `Gruppe ${gDraft.name} angelegt.`)),
        ),
      ),
    );
    return box;
  }

  // ================================================================== Freigaben
  private viewShares(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    if (!env.shares.length) return h('p', { class: 'mg-muted' }, 'Keine Freigaben vorhanden.');
    if (!env.shares.some((s) => s.name === this.selShare)) this.selShare = env.shares[0].name;
    const share = env.shares.find((s) => s.name === this.selShare)!;
    box.append(h('div', { class: 'sv-row' }, ...env.shares.map((s) => h('button', { class: `nl-tab ${s.name === share.name ? 'active' : ''}`, onclick: () => { this.selShare = s.name; this.render(); } }, `\\\\${s.server}\\${s.name}`))));
    const principals: [string, string][] = [
      ['Jeder', 'Jeder'],
      ['Authentifizierte Benutzer', 'Authentifizierte Benutzer'],
      ...env.groups.map((g): [string, string] => [g.name, g.name]),
      ...env.users.map((u): [string, string] => [u.sam, `${u.sam} (Benutzer)`]),
    ];
    const aclCard = (kind: 'sharePerms' | 'ntfs', title: string, note: string) => {
      const list = share[kind];
      const draft: Ace = { principal: 'Domänen-Admins', right: 'read', deny: false };
      const edit = (fn: (l: Ace[]) => void, ok?: string) => this.mutate((e) => fn(e.shares.find((s) => s.name === share.name)![kind]), ok);
      return this.card(
        title,
        h('p', { class: 'mg-muted sv-small' }, note),
        this.table(
          ['Prinzipal', 'Recht', 'Typ', ''],
          list.map((a, i) => [
            h('b', {}, a.principal),
            this.select(RIGHT_OPTS, a.right, (v) => edit((l) => void (l[i].right = v as Right)), `Recht für ${a.principal}`),
            this.select([['allow', 'Zulassen'], ['deny', 'Verweigern']], a.deny ? 'deny' : 'allow', (v) => edit((l) => void (l[i].deny = v === 'deny')), `Typ für ${a.principal}`),
            this.btn('Entfernen', () => edit((l) => void l.splice(i, 1), `Eintrag „${a.principal}“ entfernt.`), 'danger'),
          ]),
        ),
        h(
          'div',
          { class: 'sv-row' },
          this.select(principals, draft.principal, (v) => (draft.principal = v), 'Prinzipal'),
          this.select(RIGHT_OPTS, draft.right, (v) => (draft.right = v as Right), 'Recht'),
          this.select([['allow', 'Zulassen'], ['deny', 'Verweigern']], 'allow', (v) => (draft.deny = v === 'deny'), 'Typ'),
          this.btn('Eintrag hinzufügen', () => edit((l) => {
            const ex = l.find((a) => a.principal === draft.principal && a.deny === draft.deny);
            if (ex) ex.right = draft.right;
            else l.push({ ...draft });
          }, `Eintrag für ${draft.principal} gespeichert.`)),
        ),
      );
    };
    box.append(
      h('p', { class: 'mg-muted' }, `Pfad: ${share.path} · ${share.sizeGb} GB`),
      h('div', { class: 'sv-cols' }, aclCard('sharePerms', 'Freigabeberechtigungen', 'Gelten nur beim Zugriff über das Netzwerk.'), aclCard('ntfs', 'NTFS-Berechtigungen (Sicherheit)', 'Gelten lokal und über das Netzwerk. Verweigern hat Vorrang vor Zulassen.')),
    );
    // Effektiver Zugriff
    if (!env.users.some((u) => u.sam === this.accessUser)) this.accessUser = env.users[0]?.sam ?? '';
    const res = effectiveAccess(env, share.name, this.accessUser);
    box.append(
      this.card(
        'Effektiver Zugriff',
        h('div', { class: 'sv-row' }, this.select(env.users.map((u) => [u.sam, `${u.sam} – ${u.name}`]), this.accessUser, (v) => { this.accessUser = v; this.render(); }, 'Benutzer'), this.pill(RIGHT_LABEL[res.effective], res.effective === 'none' ? 'muted' : 'ok')),
        h('ul', { class: 'sv-list' }, ...res.notes.map((n) => h('li', {}, n))),
        h('h4', {}, 'Alle Benutzer'),
        this.table(
          ['Benutzer', 'Freigabe', 'NTFS', 'Effektiv'],
          env.users.map((u) => {
            const r = effectiveAccess(env, share.name, u.sam);
            return [u.sam, RIGHT_LABEL[r.share], RIGHT_LABEL[r.ntfs], this.pill(RIGHT_LABEL[r.effective], r.effective === 'none' ? 'muted' : r.effective === 'read' ? '' : 'ok')];
          }),
        ),
      ),
    );
    return box;
  }

  // ================================================================== Gruppenrichtlinien
  private viewGpo(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    const linkOpts: [string, string][] = [['@domain', `Domäne ${env.domain}`], ...env.ous.map((o): [string, string] => [o.name, this.ouLabel(env, o.name)])];
    for (const g of env.gpos) {
      const edit = (fn: (x: (typeof env.gpos)[number]) => void, ok?: string) => this.mutate((e) => fn(e.gpos.find((y) => y.id === g.id)!), ok);
      const settings = h('div', { class: 'sv-gposet' });
      for (const def of GPO_SETTINGS) {
        const v = g.settings[def.key];
        let ctrl: HTMLElement;
        if (def.kind === 'bool')
          ctrl = this.select([['', 'Nicht konfiguriert'], ['on', 'Aktiviert'], ['off', 'Deaktiviert']], v === true ? 'on' : v === false ? 'off' : '', (x) => edit((y) => {
            if (x === '') delete y.settings[def.key];
            else (y.settings as Record<string, unknown>)[def.key] = x === 'on';
          }), def.label);
        else
          ctrl = this.input(v === undefined ? '' : String(v), (x) => edit((y) => {
            const t = x.trim();
            if (!t) delete y.settings[def.key];
            else if (def.kind === 'number') {
              const n = Number(t);
              if (Number.isFinite(n) && n >= 0) (y.settings as Record<string, unknown>)[def.key] = Math.round(n);
            } else (y.settings as Record<string, unknown>)[def.key] = t;
          }), { label: def.label, placeholder: 'Nicht konfiguriert', cls: def.kind === 'number' ? 'sv-num' : '' });
        settings.append(h('div', { class: 'sv-gporow', title: def.hint }, h('span', {}, def.label), ctrl));
      }
      let linkSel = '';
      const free = linkOpts.filter(([v]) => !g.links.includes(v));
      box.append(
        this.card(
          h('div', { class: 'sv-cardhead' }, h('h3', {}, g.name), this.check(g.enabled, 'Aktiviert', (v) => edit((y) => void (y.enabled = v)))),
          h('h4', {}, 'Verknüpft mit'),
          h(
            'div',
            { class: 'sv-chips' },
            ...g.links.map((l) => h('span', { class: 'sv-chip' }, this.ouLabel(env, l), h('button', { title: 'Verknüpfung entfernen', 'aria-label': `Verknüpfung ${l} entfernen`, onclick: () => edit((y) => void (y.links = y.links.filter((z) => z !== l))) }, '×'))),
            free.length ? this.select([['', '+ Verknüpfen mit …'], ...free], '', (v) => { linkSel = v; if (linkSel) edit((y) => void y.links.push(linkSel), `„${g.name}“ ist jetzt mit ${this.ouLabel(env, linkSel)} verknüpft.`); }, 'Verknüpfen') : null,
          ),
          h('h4', {}, 'Einstellungen'),
          settings,
          g.name !== 'Default Domain Policy' ? h('div', { class: 'sv-row' }, this.btn('GPO löschen', () => this.mutate((e) => void (e.gpos = e.gpos.filter((y) => y.id !== g.id)), `GPO „${g.name}“ gelöscht.`), 'danger')) : null,
        ),
      );
    }
    let newName = '';
    box.append(
      this.card(
        'Neues Gruppenrichtlinienobjekt',
        h('div', { class: 'sv-row' }, this.input('', (v) => (newName = v.trim()), { label: 'Name der GPO', placeholder: 'z. B. USB sperren' }), this.btn('GPO anlegen', () => this.mutate((e) => {
          if (newName.length < 3) return 'Bitte einen aussagekräftigen Namen eingeben.';
          if (e.gpos.some((g) => g.name.toLowerCase() === newName.toLowerCase())) return 'Eine GPO mit diesem Namen existiert bereits.';
          e.gpos.push({ id: `g${Date.now().toString(36)}`, name: newName, enabled: true, links: [], settings: {} });
        }, `GPO „${newName}“ angelegt. Sie wirkt erst, wenn sie mit der Domäne oder einer OU verknüpft ist.`), 'primary')),
      ),
    );
    // Richtlinienergebnis
    if (!env.users.some((u) => u.sam === this.rsopUser)) this.rsopUser = env.users.find((u) => u.ou !== 'IT-Admins')?.sam ?? env.users[0]?.sam ?? '';
    const r = rsop(env, this.rsopUser);
    const usr = env.users.find((u) => u.sam === this.rsopUser);
    box.append(
      this.card(
        'Richtlinienergebnis (gpresult)',
        h('div', { class: 'sv-row' }, this.select(env.users.map((u) => [u.sam, `${u.sam} (${u.ou})`]), this.rsopUser, (v) => { this.rsopUser = v; this.render(); }, 'Benutzer')),
        usr ? h('p', { class: 'mg-muted sv-small' }, `Anwendungsreihenfolge: Domäne → ${ouPath(env, usr.ou).join(' → ')} (zuletzt angewendet gewinnt)`) : null,
        this.table(
          ['Einstellung', 'Wert', 'Gewinnende GPO'],
          GPO_SETTINGS.map((def) => {
            const x = r[def.key as keyof GpoSettings];
            return [def.label, x ? (typeof x.value === 'boolean' ? (x.value ? 'Aktiviert' : 'Deaktiviert') : String(x.value)) : h('span', { class: 'mg-muted' }, 'nicht konfiguriert'), x?.gpo ?? '–'];
          }),
        ),
      ),
    );
    return box;
  }

  // ================================================================== DNS
  private viewDns(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    const zone = env.dns[0];
    if (!zone) return h('p', { class: 'mg-muted' }, 'Keine DNS-Zone vorhanden.');
    const edit = (fn: (recs: typeof zone.records) => string | void, ok?: string) => this.mutate((e) => fn(e.dns[0].records), ok);
    const validate = (name: string, type: string, value: string, recs: typeof zone.records, self = -1): string | null => {
      if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(name) && name !== '@') return 'Ungültiger Name (Buchstaben, Ziffern, Bindestrich).';
      if (type === 'A' && !isIpv4(value)) return 'Ein A-Eintrag braucht eine gültige IPv4-Adresse.';
      if (type !== 'A' && !/^[a-z0-9.-]+$/i.test(value)) return 'Ein CNAME/MX-Eintrag verweist auf einen Namen, nicht auf eine IP-Adresse.';
      const others = recs.filter((_, i) => i !== self && recs[i].name.toLowerCase() === name.toLowerCase());
      if (type === 'CNAME' && others.length) return 'Zu einem Namen mit CNAME darf es keine weiteren Einträge geben.';
      if (others.some((o) => o.type === 'CNAME')) return 'Für diesen Namen existiert bereits ein CNAME.';
      if (type === 'CNAME' && value.replace(`.${zone.name}`, '').toLowerCase() === name.toLowerCase()) return 'Ein CNAME darf nicht auf sich selbst zeigen.';
      return null;
    };
    box.append(
      this.card(
        `Forward-Lookupzone ${zone.name}`,
        this.table(
          ['Name', 'Typ', 'Wert', ''],
          zone.records.map((r, i) => [
            h('b', {}, `${r.name}`),
            r.type,
            this.input(r.value, (v) => edit((recs) => {
              const err = validate(r.name, r.type, v.trim(), recs, i);
              if (err) return err;
              recs[i].value = v.trim();
            }, `Eintrag ${r.name} (${r.type}) geändert.`), { label: `Wert von ${r.name}` }),
            this.btn('Löschen', () => edit((recs) => void recs.splice(i, 1), `Eintrag ${r.name} gelöscht.`), 'danger'),
          ]),
        ),
      ),
    );
    const d = { name: '', type: 'A', value: '' };
    box.append(
      this.card(
        'Neuer Eintrag',
        h(
          'div',
          { class: 'sv-row' },
          this.input('', (v) => (d.name = v.trim().toLowerCase()), { label: 'Name', placeholder: 'Name (ohne Zone)' }),
          this.select([['A', 'A (Host)'], ['CNAME', 'CNAME (Alias)'], ['MX', 'MX (Mail)']], 'A', (v) => (d.type = v), 'Typ'),
          this.input('', (v) => (d.value = v.trim()), { label: 'Wert', placeholder: 'IP-Adresse bzw. Zielname' }),
          this.btn('Anlegen', () => edit((recs) => {
            const err = validate(d.name, d.type, d.value, recs);
            if (err) return err;
            recs.push({ name: d.name, type: d.type as 'A' | 'CNAME' | 'MX', value: d.value });
          }, `Eintrag ${d.name} (${d.type}) angelegt.`), 'primary'),
        ),
      ),
    );
    const out = this.dnsResult;
    box.append(
      this.card(
        'Name auflösen (nslookup)',
        h('div', { class: 'sv-row' }, this.input(this.dnsQuery, (v) => (this.dnsQuery = v), { label: 'Name', placeholder: `z. B. srv-01.${zone.name}` }), this.btn('Auflösen', () => { this.dnsResult = resolveName(this.env, this.dnsQuery); this.render(); })),
        out
          ? h(
              'pre',
              { class: 'sv-pre' },
              [`Server:  ${env.servers.find((s) => s.roles.includes('DNS'))?.name ?? '?'}`, ...out.chain, out.ok ? `Adresse: ${out.ip}` : `*** ${out.error}`].join('\n'),
            )
          : null,
      ),
    );
    return box;
  }

  // ================================================================== DHCP
  private viewDhcp(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    for (const sc of env.dhcp) {
      const info = scopeInfo(sc);
      const draft = { start: sc.start, end: sc.end, gateway: sc.gateway, dns: sc.dns, lease: String(sc.leaseHours) };
      const ex = { start: '', end: '' };
      const edit = (fn: (x: typeof sc) => string | void, ok?: string) => this.mutate((e) => fn(e.dhcp.find((y) => y.id === sc.id)!), ok);
      box.append(
        this.card(
          h('div', { class: 'sv-cardhead' }, h('h3', {}, `Bereich [${sc.network}] ${sc.name}`), this.pill(sc.active ? 'aktiv' : 'deaktiviert', sc.active ? 'ok' : 'muted')),
          h(
            'div',
            { class: 'sv-stats' },
            h('div', {}, h('b', {}, String(info.size)), h('span', {}, 'Adressen im Bereich')),
            h('div', {}, h('b', {}, String(info.excluded)), h('span', {}, 'ausgeschlossen')),
            h('div', {}, h('b', {}, String(sc.leased)), h('span', {}, 'verliehen')),
            h('div', {}, h('b', { class: info.free < 5 ? 'sv-bad' : '' }, String(info.free)), h('span', {}, 'frei')),
          ),
          this.bar(info.usage),
          info.problems.length ? h('ul', { class: 'sv-list sv-problems' }, ...info.problems.map((p) => h('li', {}, p))) : h('p', { class: 'sv-good' }, 'Konfiguration in Ordnung.'),
          h('h4', {}, 'Adresspool und Optionen'),
          this.form(
            this.field('Startadresse', this.input(sc.start, (v) => (draft.start = v.trim()), { label: 'Startadresse' })),
            this.field('Endadresse', this.input(sc.end, (v) => (draft.end = v.trim()), { label: 'Endadresse' })),
            this.field('Subnetzmaske', h('span', { class: 'sv-mono' }, sc.mask)),
            this.field('003 Router', this.input(sc.gateway, (v) => (draft.gateway = v.trim()), { label: 'Router' })),
            this.field('006 DNS-Server', this.input(sc.dns, (v) => (draft.dns = v.trim()), { label: 'DNS-Server' })),
            this.field('Leasedauer (Std.)', this.input(sc.leaseHours, (v) => (draft.lease = v), { label: 'Leasedauer', type: 'number', cls: 'sv-num' })),
          ),
          h(
            'div',
            { class: 'sv-row' },
            this.btn('Übernehmen', () => edit((x) => {
              for (const [k, v] of Object.entries({ Startadresse: draft.start, Endadresse: draft.end, Router: draft.gateway, 'DNS-Server': draft.dns })) if (!isIpv4(v)) return `${k}: „${v}“ ist keine gültige IPv4-Adresse.`;
              const lease = Number(draft.lease);
              if (!Number.isFinite(lease) || lease < 1) return 'Die Leasedauer muss mindestens 1 Stunde betragen.';
              Object.assign(x, { start: draft.start, end: draft.end, gateway: draft.gateway, dns: draft.dns, leaseHours: Math.round(lease) });
              if (scopeInfo(x).problems.some((p) => p.startsWith('Endadresse') || p.includes('nicht im Netz'))) return scopeInfo(x).problems[0];
            }, 'Bereichseinstellungen übernommen.'), 'primary'),
            this.btn(sc.active ? 'Bereich deaktivieren' : 'Bereich aktivieren', () => edit((x) => void (x.active = !x.active))),
          ),
          h('h4', {}, 'Ausschlüsse'),
          h('div', { class: 'sv-chips' }, ...(sc.exclusions.length ? sc.exclusions.map((x, i) => h('span', { class: 'sv-chip' }, `${x.start} – ${x.end}`, h('button', { title: 'Entfernen', 'aria-label': 'Ausschluss entfernen', onclick: () => edit((y) => void y.exclusions.splice(i, 1)) }, '×'))) : [h('span', { class: 'mg-muted' }, 'keine')])),
          h(
            'div',
            { class: 'sv-row' },
            this.input('', (v) => (ex.start = v.trim()), { label: 'Ausschluss Start', placeholder: 'von' }),
            this.input('', (v) => (ex.end = v.trim()), { label: 'Ausschluss Ende', placeholder: 'bis (leer = eine Adresse)' }),
            this.btn('Ausschluss hinzufügen', () => edit((y) => {
              const end = ex.end || ex.start;
              if (!isIpv4(ex.start) || !isIpv4(end)) return 'Bitte gültige IPv4-Adressen für den Ausschluss angeben.';
              y.exclusions.push({ start: ex.start, end });
            }, 'Ausschluss angelegt.')),
          ),
          h('p', { class: 'mg-muted sv-small' }, `Feste Adressen (Server, Drucker, Router) im Netz: ${sc.network.replace(/\.0$/, '.1')} bis ${sc.staticUpTo}.`),
        ),
      );
    }
    return box;
  }

  // ================================================================== Hyper-V
  private viewHyperV(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    const host = env.hvHost;
    if (!host) return h('p', { class: 'mg-muted' }, 'In dieser Umgebung gibt es keinen Hyper-V-Host.');
    const u = hvUsage(env);
    box.append(
      this.card(
        `Host ${host.name}`,
        h(
          'div',
          { class: 'sv-metrics' },
          h('div', {}, h('span', {}, `RAM für VMs: ${u.ramUsed} / ${u.ramAvail} GB (Host ${host.ramGb} GB, ${host.reserveGb} GB reserviert)`), this.bar((u.ramUsed / u.ramAvail) * 100, 85, 98)),
          h('div', {}, h('span', {}, `Speicher: ${u.storageUsed} / ${u.storage} GB`), this.bar((u.storageUsed / u.storage) * 100, 85, 95)),
          h('div', {}, h('span', {}, `vCPUs laufender VMs: ${u.vcpu} auf ${u.cores} Kernen`), this.bar((u.vcpu / (u.cores * 2)) * 100)),
        ),
      ),
    );
    const edit = (name: string, fn: (v: Vm, e: ServerEnv) => string | void, ok?: string) => this.mutate((e) => fn(e.vms.find((x) => x.name === name)!, e), ok);
    box.append(
      this.card(
        'Virtuelle Computer',
        env.vms.length
          ? this.table(
              ['Name', 'Betriebssystem', 'vCPU', 'RAM', 'Festplatte', 'Status', 'Aktionen'],
              env.vms.map((v) => [
                h('b', {}, v.name),
                v.os,
                String(v.vcpu),
                `${v.ramGb} GB`,
                `${v.diskGb} GB`,
                this.pill(v.running ? 'Wird ausgeführt' : 'Aus', v.running ? 'ok' : 'muted'),
                h(
                  'div',
                  { class: 'sv-row' },
                  v.running
                    ? this.btn('Herunterfahren', () => edit(v.name, (x) => void (x.running = false), `${v.name} wurde heruntergefahren.`))
                    : this.btn('Starten', () => edit(v.name, (x, e) => {
                        const err = canStartVm(e, x.name);
                        if (err) return err;
                        x.running = true;
                      }, `${v.name} wurde gestartet.`), 'primary'),
                  this.btn('Prüfpunkt', () => edit(v.name, (x) => void x.checkpoints.push(`Prüfpunkt ${absToText(absNow())}`), `Prüfpunkt für ${v.name} erstellt (kein Ersatz für eine Sicherung).`)),
                  this.btn('Löschen', () => this.mutate((e) => {
                    const x = e.vms.find((y) => y.name === v.name)!;
                    if (x.running) return `${v.name} läuft noch. Fahre die VM zuerst herunter.`;
                    e.vms = e.vms.filter((y) => y.name !== v.name);
                  }, `${v.name} samt virtueller Festplatte (${v.diskGb} GB) und Prüfpunkten gelöscht.`), 'danger'),
                ),
              ]),
            )
          : h('p', { class: 'mg-muted' }, 'Keine virtuellen Computer vorhanden.'),
        ...env.vms.filter((v) => v.checkpoints.length).map((v) => h('p', { class: 'mg-muted sv-small' }, `Prüfpunkte ${v.name}: ${v.checkpoints.join(' · ')}`)),
      ),
    );
    const d: Vm = { name: '', os: 'Ubuntu Server 24.04', vcpu: 2, ramGb: 4, diskGb: 60, running: false, checkpoints: [] };
    box.append(
      this.card(
        'Neuer virtueller Computer',
        this.form(
          this.field('Name', this.input('', (v) => (d.name = v.trim().toUpperCase()), { label: 'VM-Name', placeholder: 'z. B. WEB-01' })),
          this.field('Betriebssystem', this.select([['Ubuntu Server 24.04', 'Ubuntu Server 24.04'], ['Windows Server 2022', 'Windows Server 2022'], ['Debian 12', 'Debian 12']], d.os, (v) => (d.os = v), 'Betriebssystem')),
          this.field('vCPU', this.input(d.vcpu, (v) => (d.vcpu = Math.round(Number(v) || 0)), { label: 'vCPU', type: 'number', cls: 'sv-num' })),
          this.field('RAM (GB)', this.input(d.ramGb, (v) => (d.ramGb = Math.round(Number(v) || 0)), { label: 'RAM', type: 'number', cls: 'sv-num' })),
          this.field('Festplatte (GB)', this.input(d.diskGb, (v) => (d.diskGb = Math.round(Number(v) || 0)), { label: 'Festplatte', type: 'number', cls: 'sv-num' })),
        ),
        this.btn('Erstellen', () => this.mutate((e) => {
          const err = canCreateVm(e, d);
          if (err) return err;
          e.vms.push({ ...d });
        }, `VM ${d.name} erstellt (ausgeschaltet). Starte sie in der Liste.`), 'primary'),
      ),
    );
    return box;
  }

  // ================================================================== Datensicherung
  private viewBackup(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    box.append(
      h(
        'div',
        { class: 'sv-cols' },
        ...env.backup.targets.map((t) =>
          this.card(
            h('div', { class: 'sv-cardhead' }, h('h3', {}, t.name), this.pill(t.offsite ? 'außer Haus' : 'lokal', t.offsite ? 'ok' : '')),
            h('div', { class: 'sv-metrics' }, h('div', {}, h('span', {}, `${t.usedGb} / ${t.capacityGb} GB belegt · ${t.capacityGb - t.usedGb} GB frei`), this.bar((t.usedGb / t.capacityGb) * 100, 85, 95))),
            this.btn('Alte Sicherungen bereinigen', () => this.mutate((e) => {
              const maxRet = Math.max(0, ...e.backup.jobs.filter((j) => j.target === t.name).map((j) => j.retentionDays));
              if (maxRet > 30) return `Aufträge auf ${t.name} bewahren ${maxRet} Tage auf. Verkürze zuerst die Aufbewahrung (max. 30 Tage), sonst dürfen die alten Sicherungen nicht gelöscht werden.`;
              const freed = pruneTarget(e, t.name);
              if (freed <= 0) return 'Es gibt keine abgelaufenen Sicherungen.';
            }, `Abgelaufene Sicherungen auf ${t.name} gelöscht.`), '', t.usedGb === 0),
          ),
        ),
      ),
    );
    const now = absNow();
    const editJob = (id: string, fn: (j: (typeof env.backup.jobs)[number], e: ServerEnv) => string | void, ok?: string) => this.mutate((e) => fn(e.backup.jobs.find((x) => x.id === id)!, e), ok);
    box.append(
      this.card(
        'Sicherungsaufträge',
        env.backup.jobs.length
          ? this.table(
              ['Auftrag', 'Quelle → Ziel', 'Zeitplan', 'Art', 'Aufbewahrung', 'Aktiv', 'Letzter Lauf', 'Aktionen'],
              env.backup.jobs.map((j) => [
                h('b', {}, j.name),
                h('span', { class: 'sv-small' }, `${j.source} → ${j.target}`),
                this.select([['täglich', 'täglich'], ['wöchentlich', 'wöchentlich']], j.schedule, (v) => editJob(j.id, (x) => void (x.schedule = v as 'täglich')), 'Zeitplan'),
                this.select([['Vollsicherung', 'Vollsicherung'], ['inkrementell', 'inkrementell']], j.type, (v) => editJob(j.id, (x) => void (x.type = v as 'inkrementell')), 'Art'),
                this.input(j.retentionDays, (v) => editJob(j.id, (x) => {
                  const n = Math.round(Number(v));
                  if (!Number.isFinite(n) || n < 1 || n > 3650) return 'Aufbewahrung: 1 bis 3650 Tage.';
                  x.retentionDays = n;
                }, 'Aufbewahrung geändert.'), { label: 'Aufbewahrung in Tagen', type: 'number', cls: 'sv-num' }),
                this.check(j.enabled, '', (v) => editJob(j.id, (x) => void (x.enabled = v), v ? 'Auftrag aktiviert.' : 'Auftrag deaktiviert.')),
                j.lastRun !== undefined
                  ? h('div', { class: 'sv-small' }, this.pill(j.lastResult === 'ok' ? 'erfolgreich' : 'Fehler', j.lastResult === 'ok' ? 'ok' : 'crit'), h('div', { class: 'mg-muted' }, j.lastRun < 0 ? 'vor einigen Tagen' : absToText(j.lastRun)), j.restoreTested ? h('div', { class: 'sv-good' }, '✓ Wiederherstellung getestet') : null, j.lastMessage ? h('div', { class: 'mg-muted' }, j.lastMessage) : null)
                  : h('span', { class: 'mg-muted' }, 'noch nie'),
                h(
                  'div',
                  { class: 'sv-col' },
                  this.btn('Jetzt sichern', () => {
                    let msg = '';
                    let ok = false;
                    this.mutate((e) => {
                      const r = runBackup(e, j.id, now);
                      msg = r.message;
                      ok = r.ok;
                    });
                    this.message = { kind: ok ? 'ok' : 'error', text: msg };
                    this.render();
                  }, 'primary', !j.enabled, j.enabled ? '' : 'Auftrag ist deaktiviert'),
                  this.btn('Wiederherstellung testen', () => {
                    let r = { ok: false, message: '' };
                    this.mutate((e) => void (r = restoreTest(e, j.id)));
                    this.message = { kind: r.ok ? 'ok' : 'error', text: r.message };
                    this.render();
                  }),
                  this.btn('Löschen', () => this.mutate((e) => void (e.backup.jobs = e.backup.jobs.filter((x) => x.id !== j.id)), `Auftrag „${j.name}“ gelöscht.`), 'danger'),
                ),
              ]),
              'sv-wide',
            )
          : h('p', { class: 'mg-muted' }, 'Noch keine Sicherungsaufträge eingerichtet.'),
      ),
    );
    const sources = backupSources(env);
    const d = { name: '', source: sources[0] ?? '', target: env.backup.targets[0]?.name ?? '', schedule: 'täglich', type: 'inkrementell', retention: '30' };
    box.append(
      this.card(
        'Neuer Sicherungsauftrag',
        this.form(
          this.field('Name', this.input('', (v) => (d.name = v.trim()), { label: 'Auftragsname', placeholder: 'z. B. Akten täglich' })),
          this.field('Quelle', this.select(sources.map((s) => [s, s]), d.source, (v) => (d.source = v), 'Quelle')),
          this.field('Ziel', this.select(env.backup.targets.map((t) => [t.name, `${t.name}${t.offsite ? ' (außer Haus)' : ''}`]), d.target, (v) => (d.target = v), 'Ziel')),
          this.field('Zeitplan', this.select([['täglich', 'täglich'], ['wöchentlich', 'wöchentlich']], d.schedule, (v) => (d.schedule = v), 'Zeitplan')),
          this.field('Art', this.select([['inkrementell', 'inkrementell'], ['Vollsicherung', 'Vollsicherung']], d.type, (v) => (d.type = v), 'Art')),
          this.field('Aufbewahrung (Tage)', this.input(d.retention, (v) => (d.retention = v), { label: 'Aufbewahrung', type: 'number', cls: 'sv-num' })),
        ),
        this.btn('Auftrag anlegen', () => this.mutate((e) => {
          const ret = Math.round(Number(d.retention));
          if (!d.source || !d.target) return 'Quelle und Ziel auswählen.';
          if (!Number.isFinite(ret) || ret < 1) return 'Aufbewahrung: mindestens 1 Tag.';
          e.backup.jobs.push({ id: `b${Date.now().toString(36)}`, name: d.name || `${d.source.replace(/^\w+ /, '')} → ${d.target}`, source: d.source, target: d.target, schedule: d.schedule as 'täglich', type: d.type as 'inkrementell', retentionDays: ret, enabled: true });
        }, 'Auftrag angelegt. Führe ihn einmal aus („Jetzt sichern“), um die erste Sicherung zu erstellen.'), 'primary'),
      ),
    );
    const used = [...new Set(env.backup.jobs.map((j) => j.source))];
    if (used.length)
      box.append(
        this.card(
          '3-2-1-Regel',
          this.table(
            ['Quelle', 'Kopien (≥ 3)', 'Medien (≥ 2)', 'Außer Haus (≥ 1)', 'Ergebnis'],
            used.map((s) => {
              const r = rule321(env, s);
              return [s, String(r.copies), String(r.media), r.offsite ? 'ja' : 'nein', this.pill(r.ok ? 'erfüllt' : 'nicht erfüllt', r.ok ? 'ok' : 'warn')];
            }),
          ),
          h('p', { class: 'mg-muted sv-small' }, 'Gezählt werden nur aktive Aufträge mit erfolgreicher letzter Sicherung. Original + je ein Sicherungsziel = Kopien.'),
        ),
      );
    return box;
  }

  // ================================================================== Monitoring
  private moduleFor(a: Alert, env: ServerEnv): ModuleId {
    if (a.source === 'DHCP') return 'dhcp';
    if (a.source === 'Sicherung') return 'backup';
    if (a.source === 'AD') return 'ad';
    if (a.source === 'Sicherheit') return 'security';
    if (env.hvHost && a.source === env.hvHost.name && a.text.includes('überbucht')) return 'hyperv';
    if (env.servers.find((s) => s.name === a.source)?.os === 'linux') return 'linux';
    return 'overview';
  }

  private viewMonitor(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    const al = alerts(env);
    const tiles = h('div', { class: 'sv-tiles' });
    for (const s of env.servers) {
      const mine = al.filter((a) => a.source === s.name);
      const st = mine.some((a) => a.severity === 'kritisch') ? 'crit' : mine.some((a) => a.severity === 'warnung') ? 'warn' : 'ok';
      tiles.append(h('div', { class: `sv-tile ${st}` }, h('b', {}, s.name), h('span', {}, st === 'ok' ? 'OK' : st === 'warn' ? 'Warnung' : 'Kritisch'), h('small', {}, `CPU ${s.cpuLoad} % · RAM ${Math.round((s.ramUsedGb / s.ramGb) * 100)} %`)));
    }
    box.append(tiles);
    box.append(
      this.card(
        `Aktive Alarme (${al.length})`,
        al.length
          ? h(
              'div',
              { class: 'sv-alerts' },
              ...al.map((a) =>
                h(
                  'div',
                  { class: `sv-alert ${a.severity === 'kritisch' ? 'crit' : a.severity === 'warnung' ? 'warn' : 'info'}` },
                  h('span', { class: 'sv-sev' }, a.severity === 'kritisch' ? 'KRITISCH' : a.severity === 'warnung' ? 'WARNUNG' : 'INFO'),
                  h('b', {}, a.source),
                  h('span', {}, a.text),
                  this.btn('Beheben →', () => {
                    this.module = this.moduleFor(a, env);
                    if (this.module === 'linux') this.linuxSrv = a.source;
                    if (this.module === 'ad') this.selUser = a.text.split(' ')[1] ?? null;
                    this.message = null;
                    this.render();
                  }),
                ),
              ),
            )
          : h('p', { class: 'sv-good' }, 'Keine Alarme – alle Systeme arbeiten normal.'),
      ),
      h('p', { class: 'mg-muted sv-small' }, 'Schwellwerte: Datenträger Warnung ab 80 % (Linux 85 %), kritisch ab 90 % · Ausfall wichtiger Dienste kritisch · DHCP ab 90 % Auslastung · fehlgeschlagene Sicherungen.'),
    );
    return box;
  }

  // ================================================================== Sicherheit
  private viewSecurity(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack' });
    const view = structuredClone(env);
    const sec = ensureSec(view);
    const own = this.mode === 'own';
    const edit = (fn: (e: ServerEnv) => string | void, ok?: string) => this.mutate((e) => { ensureSec(e); return fn(e); }, ok);
    const S = (e: ServerEnv) => e.sec!;

    // Vorfall der eigenen Firma
    if (sec.incident) {
      const inc = sec.incident;
      const solved = incidentResolved(view);
      box.append(
        h(
          'div',
          { class: `sv-incident ${solved ? 'ok' : ''}` },
          h('b', {}, `${solved ? '✓ Eingedämmt: ' : '⚠ Sicherheitsvorfall: '}${inc.title}`),
          h('p', {}, inc.description),
          h('p', { class: 'mg-muted' }, solved ? 'Alle Sofortmaßnahmen sind umgesetzt. Schließe den Vorfall ab.' : `Reagiere bis ${absToText(inc.deadline)} – danach eskaliert der Angriff.`),
          solved
            ? this.btn('Vorfall abschließen (Nachbereitung)', () => edit((e) => { S(e).events.unshift({ time: absToText(absNow()), source: 'Sicherheit', eventId: 'IR', level: 'info', text: `Vorfall „${inc.title}“ abgeschlossen` }); S(e).incident = null; gameStore.getState().setFlag('incident-handled'); gameStore.getState().bumpStat('incidents'); gameStore.getState().addXp(60); gameStore.getState().addReputation(1); }, 'Vorfall abgeschlossen und dokumentiert (+60 XP). Lessons Learned: Welche Maßnahme hätte ihn verhindert?'), 'primary')
            : null,
        ),
      );
    }

    // Audit
    const a = audit(view);
    const auditCard = this.card(
      h('div', { class: 'sv-cardhead' }, h('h3', {}, 'Sicherheitsaudit'), this.btn(sec.auditRun ? 'Audit erneut durchführen' : 'Audit durchführen', () => edit((e) => void (S(e).auditRun = true), 'Audit durchgeführt. Arbeite die roten Punkte nach Gewicht ab.'), 'primary')),
    );
    if (!sec.auditRun) auditCard.append(h('p', { class: 'mg-muted' }, 'Noch kein Audit. Es prüft Zugänge, Perimeter, Patches, Endgeräte, Mail, Datensicherung und Linux-Server – angelehnt an BSI IT-Grundschutz und DIN SPEC 27076.'));
    else {
      auditCard.append(
        h('div', { class: 'sv-score' }, h('b', { class: a.score >= 75 ? 'sv-good' : a.score >= 55 ? '' : 'sv-bad' }, `${a.score} / 100`), h('span', {}, `Bewertung: ${a.grade}`)),
        this.bar(a.score, 101, 101),
        this.table(
          ['', 'Prüfpunkt', 'Bereich', 'Gewicht', 'Hinweis'],
          a.checks.map((c) => [this.pill(c.ok ? '✓' : '✕', c.ok ? 'ok' : 'crit'), c.label, c.category, String(c.weight), h('span', { class: 'mg-muted sv-small' }, c.hint)]),
          'sv-wide',
        ),
      );
    }
    box.append(auditCard);

    // Schutzmaßnahmen
    const toggle = (key: 'mfa' | 'edr' | 'mailSandbox', label: string, desc: string) => {
      const on = sec[key];
      const cost = own ? ` · ${SEC_LICENSES[key]} €/Monat` : '';
      return h(
        'div',
        { class: 'sv-measure' },
        h('div', {}, h('b', {}, label), h('div', { class: 'mg-muted sv-small' }, desc + cost)),
        this.btn(on ? 'Aktiv – deaktivieren' : 'Aktivieren', () => edit((e) => void (S(e)[key] = !on), on ? `${label} deaktiviert.` : `${label} aktiviert.`), on ? '' : 'primary'),
      );
    };
    box.append(
      this.card(
        'Schutzmaßnahmen',
        toggle('mfa', 'Mehr-Faktor-Authentisierung', 'Authenticator-App für VPN, Cloud und Admin-Konten'),
        toggle('edr', 'Endpoint-Schutz (EDR)', 'Verhaltensbasierte Erkennung auf allen Clients und Servern'),
        toggle('mailSandbox', 'Mailfilter mit Anhang-Sandbox', 'Anhänge werden vor der Zustellung isoliert ausgeführt'),
        h(
          'div',
          { class: 'sv-measure' },
          h('div', {}, h('b', {}, 'Security-Awareness-Schulung'), h('div', { class: 'mg-muted sv-small' }, `Phishing erkennen, sichere Kennwörter, Melden von Vorfällen${own ? ` · einmalig ${AWARENESS_COST} €` : ''}`)),
          sec.awareness
            ? this.pill('durchgeführt', 'ok')
            : this.btn('Schulung durchführen', () => {
                if (own) {
                  if (gameStore.getState().company.money < AWARENESS_COST) { this.message = { kind: 'error', text: 'Nicht genug Kapital für die Schulung.' }; this.render(); return; }
                  gameStore.getState().addTransaction(-AWARENESS_COST, 'Security-Awareness-Schulung (Team)', 'staff');
                }
                edit((e) => void (S(e).awareness = true), 'Schulung durchgeführt – das Team erkennt Phishing jetzt deutlich besser.');
              }, 'primary'),
        ),
      ),
    );

    // Perimeter
    const fwd = { port: '3389', target: env.servers[0]?.name ?? 'SRV-01' };
    let ipDraft = '';
    box.append(
      this.card(
        'Router & Perimeter-Firewall',
        h('h4', {}, 'Portweiterleitungen (aus dem Internet erreichbar)'),
        sec.portForwards.length
          ? this.table(['Port', 'Dienst', 'Ziel', ''], sec.portForwards.map((p, i) => [String(p.port), p.service, p.target, this.btn('Löschen', () => edit((e) => void S(e).portForwards.splice(i, 1), `Weiterleitung ${p.port} entfernt.`), 'danger')]))
          : h('p', { class: 'mg-muted' }, 'Keine Weiterleitungen – nichts ist direkt aus dem Internet erreichbar.'),
        h(
          'div',
          { class: 'sv-row' },
          this.select(Object.entries(PORT_SERVICES).map(([p, n]) => [p, `${p} ${n}`]), fwd.port, (v) => (fwd.port = v), 'Port'),
          this.select(env.servers.map((s) => [s.name, s.name]), fwd.target, (v) => (fwd.target = v), 'Ziel'),
          this.btn('Weiterleitung anlegen', () => edit((e) => {
            const port = Number(fwd.port);
            if (S(e).portForwards.some((p) => p.port === port)) return 'Für diesen Port existiert bereits eine Weiterleitung.';
            S(e).portForwards.push({ port, service: PORT_SERVICES[port] ?? '', target: fwd.target });
          })),
        ),
        h('h4', {}, 'Gesperrte Adressen'),
        h('div', { class: 'sv-chips' }, ...(sec.blockedIps.length ? sec.blockedIps.map((ip) => h('span', { class: 'sv-chip' }, ip, h('button', { title: 'Entfernen', 'aria-label': `Sperre ${ip} entfernen`, onclick: () => edit((e) => void (S(e).blockedIps = S(e).blockedIps.filter((x) => x !== ip))) }, '×'))) : [h('span', { class: 'mg-muted' }, 'keine')])),
        h('div', { class: 'sv-row' }, this.input('', (v) => (ipDraft = v.trim()), { label: 'IP-Adresse sperren', placeholder: 'z. B. 185.220.101.47' }), this.btn('Sperren', () => edit((e) => {
          if (!isIpv4(ipDraft)) return 'Bitte eine gültige IPv4-Adresse eingeben.';
          if (!S(e).blockedIps.includes(ipDraft)) S(e).blockedIps.push(ipDraft);
        }, `${ipDraft} wird an der Firewall verworfen.`))),
      ),
    );

    // Updates
    const lx = env.servers.filter((s) => s.os === 'linux');
    box.append(
      this.card(
        'Patchmanagement',
        this.table(
          ['Server', 'Fehlende Updates', 'Kritisch', ''],
          [
            ...Object.entries(sec.updates).map(([name, u]) => [name, String(u.missing), u.critical ? this.pill(String(u.critical), 'crit') : this.pill('0', 'ok'), this.btn('Updates installieren', () => edit((e) => installUpdates(e, name) ?? undefined, `Updates auf ${name} installiert.`), '', u.missing === 0 && u.critical === 0)]),
            ...lx.map((s) => { const up = view.linux[s.name]?.upgrades; return [s.name, String(up?.total ?? 0), (up?.security ?? 0) ? this.pill(String(up!.security), 'crit') : this.pill('0', 'ok'), h('span', { class: 'mg-muted sv-small' }, 'Konsole: sudo apt upgrade')]; }),
          ],
        ),
      ),
    );

    // Mailfilter
    let domDraft = '';
    box.append(
      this.card(
        'Mailfilter',
        h('div', { class: 'sv-chips' }, ...(sec.mailBlock.length ? sec.mailBlock.map((d) => h('span', { class: 'sv-chip' }, d, h('button', { title: 'Entfernen', 'aria-label': `${d} freigeben`, onclick: () => edit((e) => void (S(e).mailBlock = S(e).mailBlock.filter((x) => x !== d))) }, '×'))) : [h('span', { class: 'mg-muted' }, 'keine gesperrten Absender')])),
        h('div', { class: 'sv-row' }, this.input('', (v) => (domDraft = v.trim().toLowerCase()), { label: 'Absenderdomain sperren', placeholder: 'z. B. dhl-zustellung-info.com' }), this.btn('Domain sperren', () => edit((e) => {
          if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domDraft)) return 'Bitte eine Domain wie beispiel.de eingeben (ohne @ und Pfad).';
          if (!S(e).mailBlock.includes(domDraft)) S(e).mailBlock.push(domDraft);
        }, `Mails von ${domDraft} werden abgewiesen.`))),
      ),
    );

    // Geräte
    box.append(
      this.card(
        'Arbeitsplatz-Geräte',
        this.table(
          ['Gerät', 'Benutzer', 'Zustand', ''],
          sec.clients.map((c) => [
            c.name,
            c.user,
            c.infected ? this.pill(c.isolated ? 'infiziert · isoliert' : 'INFIZIERT', 'crit') : c.isolated ? this.pill('isoliert', 'warn') : this.pill('in Ordnung', 'ok'),
            h(
              'div',
              { class: 'sv-row' },
              this.btn(c.isolated ? 'Wieder verbinden' : 'Isolieren', () => edit((e) => {
                if (c.isolated && c.infected) return 'Ein infiziertes Gerät darf erst nach der Bereinigung wieder ins Netz.';
                setIsolated(e, c.name, !c.isolated);
              }, c.isolated ? `${c.name} ist wieder im Netz.` : `${c.name} ist vom Netz getrennt (EDR-Isolation / Switchport deaktiviert).`), c.infected && !c.isolated ? 'primary' : ''),
              c.infected ? this.btn('Neu aufsetzen', () => edit((e) => reimage(e, c.name) ?? undefined, `${c.name} aus dem Standard-Image neu installiert.`)) : null,
            ),
          ]),
        ),
      ),
    );

    // Konten
    let acc = this.selUser && env.users.some((x) => x.sam === this.selUser) ? this.selUser : env.users.find((x) => x.sam !== 'administrator')?.sam ?? '';
    const uAcc = env.users.find((x) => x.sam === acc);
    box.append(
      this.card(
        'Kontensicherheit',
        h(
          'div',
          { class: 'sv-row' },
          this.select(env.users.map((x) => [x.sam, `${x.sam} – ${x.name}`]), acc, (v) => { acc = v; this.selUser = v; this.render(); }, 'Konto'),
          this.btn('Kennwort zurücksetzen', () => edit((e) => { const x = e.users.find((y) => y.sam === acc)!; x.mustChangePw = true; x.locked = false; }, `Neues Startkennwort für ${acc} – Änderung bei der nächsten Anmeldung erzwungen.`)),
          this.btn('Sitzungen widerrufen', () => edit((e) => void (S(e).revoked.includes(acc) || S(e).revoked.push(acc)), `Alle Sitzungen und Tokens von ${acc} wurden ungültig gemacht.`)),
          this.btn(uAcc?.enabled === false ? 'Konto aktivieren' : 'Konto deaktivieren', () => edit((e) => { const x = e.users.find((y) => y.sam === acc)!; x.enabled = !x.enabled; }), 'danger'),
        ),
        uAcc ? h('p', { class: 'mg-muted sv-small' }, `Status: ${uAcc.enabled ? 'aktiv' : 'deaktiviert'} · Kennwortänderung ${uAcc.mustChangePw ? 'erzwungen' : 'nicht erzwungen'} · Sitzungen ${sec.revoked.includes(uAcc.sam) ? 'widerrufen' : 'aktiv'}`) : null,
      ),
    );

    // Wiederherstellung & Meldung
    const enc = env.shares.filter((s) => s.encrypted);
    box.append(
      this.card(
        'Wiederherstellung & Meldepflicht',
        enc.length
          ? h('div', { class: 'sv-stack' }, ...enc.map((s) => h('div', { class: 'sv-row' }, this.pill(`\\\\${s.server}\\${s.name} verschlüsselt`, 'crit'), this.btn('Aus Sicherung wiederherstellen', () => {
              let r = { ok: false, message: '' };
              this.mutate((e) => { ensureSec(e); r = restoreShare(e, s.name); if (!r.ok) return r.message; });
              if (r.ok) { this.message = { kind: 'ok', text: r.message }; this.render(); }
            }, 'primary'))))
          : h('p', { class: 'mg-muted' }, 'Keine verschlüsselten Freigaben.'),
        h(
          'div',
          { class: 'sv-row' },
          sec.dsgvoReported ? this.pill('Meldung an die Datenschutzaufsicht erstattet', 'ok') : this.btn('Datenschutzvorfall melden (Art. 33 DSGVO)', () => edit((e) => void (S(e).dsgvoReported = true), 'Meldung an die Landesdatenschutzbehörde übermittelt (Frist: 72 Stunden ab Kenntnis).')),
        ),
        h('p', { class: 'mg-muted sv-small' }, 'Sind personenbezogene Daten betroffen, muss der Verantwortliche den Vorfall binnen 72 Stunden der Aufsichtsbehörde melden – bei hohem Risiko auch den Betroffenen (Art. 34).'),
      ),
    );

    // Ereignisprotokoll
    const levelText: Record<SecLevel, string> = { info: 'Info', warn: 'Warnung', crit: 'Kritisch' };
    box.append(
      this.card(
        `Ereignisprotokoll (${sec.events.length})`,
        this.table(
          ['Zeit', 'Quelle', 'ID', 'Stufe', 'Ereignis'],
          sec.events.slice(0, 60).map((ev) => [ev.time, ev.source, ev.eventId, this.pill(levelText[ev.level], ev.level === 'crit' ? 'crit' : ev.level === 'warn' ? 'warn' : ''), ev.text]),
          'sv-wide',
        ),
        h('p', { class: 'mg-muted sv-small' }, 'Wichtige Windows-Ereignis-IDs: 4624 Anmeldung erfolgreich · 4625 fehlgeschlagen · 4740 Konto gesperrt · 4663 Dateizugriff · 7036 Dienststatus.'),
      ),
    );
    return box;
  }

  // ================================================================== Linux
  private viewLinux(env: ServerEnv): HTMLElement {
    const box = h('div', { class: 'sv-stack sv-linux' });
    const lxs = env.servers.filter((s) => s.os === 'linux');
    if (!lxs.length) return h('p', { class: 'mg-muted' }, 'In dieser Umgebung gibt es keinen Linux-Server.');
    if (!lxs.some((s) => s.name === this.linuxSrv)) this.linuxSrv = lxs[0].name;
    const srv = lxs.find((s) => s.name === this.linuxSrv)!;
    const state = env.linux[srv.name];
    const key = `${this.envKey}:${srv.name}`;
    if (!this.transcripts.has(key)) this.transcripts.set(key, [{ text: `Welcome to ${srv.osLabel} (GNU/Linux 6.8.0-45-generic x86_64)`, cls: 'dim' }, { text: `Angemeldet als admin@${srv.name.toLowerCase()} per SSH. Befehlsübersicht: help`, cls: 'dim' }]);
    const lines = this.transcripts.get(key)!;
    if (lxs.length > 1) box.append(h('div', { class: 'sv-row' }, ...lxs.map((s) => h('button', { class: `nl-tab ${s.name === srv.name ? 'active' : ''}`, onclick: () => { this.linuxSrv = s.name; this.render(); } }, s.name))));
    const out = h('div', { class: 'term-out sv-term' });
    for (const l of lines.slice(-400)) out.append(h('div', { class: `term-line ${l.cls ?? ''}` }, l.text));
    const promptText = () => {
      const cwd = state?.cwd ?? '~';
      return `admin@${srv.name.toLowerCase()}:${cwd.replace(/^\/home\/admin/, '~')}$`;
    };
    const input = h('input', { class: 'term-input sv-term-input', spellcheck: 'false', autocomplete: 'off', 'aria-label': `Befehl auf ${srv.name}` });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowUp' && this.history.length) {
        this.histPos = this.histPos < 0 ? this.history.length - 1 : Math.max(0, this.histPos - 1);
        input.value = this.history[this.histPos];
        e.preventDefault();
      } else if (e.key === 'ArrowDown' && this.histPos >= 0) {
        this.histPos = Math.min(this.history.length, this.histPos + 1);
        input.value = this.history[this.histPos] ?? '';
        e.preventDefault();
      } else if (e.key === 'Enter') {
        const cmd = input.value;
        input.value = '';
        this.histPos = -1;
        if (cmd.trim()) this.history.push(cmd);
        lines.push({ text: `${promptText()} ${cmd}`, cls: 'hl' });
        if (cmd.trim() === 'clear') {
          lines.length = 0;
          this.render();
          return;
        }
        if (!state) return;
        const res = runLinux(cmd, state, srv);
        lines.push(...res.lines);
        this.mutate((env2) => void (env2.linux[srv.name] = res.state));
      }
    });
    box.append(
      h('div', { class: 'sv-termwrap' }, out, h('div', { class: 'term-prompt sv-prompt' }, h('span', {}, promptText()), input)),
      h('p', { class: 'mg-muted sv-small' }, '↑/↓ blättert durch frühere Befehle · „help“ zeigt alle Befehle · Änderungen am System brauchen „sudo“.'),
    );
    return box;
  }

  // ================================================================== Seitenleiste
  private renderSide(): void {
    clear(this.side);
    const box = h('div', { class: 'nl-section sv-sidebody' });
    this.side.append(box);
    const srv = gameStore.getState().srv;
    if (this.mode === 'exercise') {
      const list = h('div', { class: 'nl-exlist' });
      for (const ex of SERVER_EXERCISES)
        list.append(
          h(
            'button',
            { class: `nl-ex ${ex.id === this.exerciseId ? 'active' : ''}`, onclick: () => { this.exerciseId = ex.id; this.setEnvMode('exercise'); this.render(); } },
            h('span', {}, ex.title),
            h('span', { class: `nl-ex-st ${srv.done.includes(ex.id) ? 'ok' : ''}` }, srv.done.includes(ex.id) ? '✓' : ex.difficulty),
          ),
        );
      box.append(list);
    }
    if (this.mode === 'own') {
      const al = alerts(this.env);
      box.append(
        h('h3', {}, 'Eigene Server'),
        h('p', {}, 'Die IT deiner eigenen Firma im Serverraum: Domain Controller SRV-01, Hyper-V-Host HV-01 und Linux-Server LNX-01. Hier kannst du alles frei ausprobieren – Benutzer für neue Mitarbeiter anlegen, Sicherungen einrichten, VMs erstellen.'),
        h('p', { class: al.some((a) => a.severity === 'kritisch') ? 'sv-bad' : 'mg-muted' }, al.length ? `${al.length} offene Meldungen im Monitoring.` : 'Keine offenen Meldungen.'),
        h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 15), 'Tipp'), h('p', {}, 'Richte für deine eigene Firma eine Datensicherung nach der 3-2-1-Regel ein: Ein Auftrag auf das NAS, einer in die Cloud – und teste die Wiederherstellung.')),
      );
      return;
    }
    const task = this.task;
    if (!task) {
      box.append(h('p', { class: 'mg-muted' }, 'Kein Serverauftrag aktiv. Serveraufträge nimmst du als Ticket an (Firmenmenü → Aufträge).'));
      return;
    }
    if (this.mode === 'project' && srv.project) {
      const t = gameStore.getState().tickets.find((x) => x.id === srv.project!.ticketId);
      box.append(h('div', { class: 'nl-project' }, h('b', {}, `${t?.number ?? ''} · Kundenauftrag`), h('div', { class: 'mg-muted' }, `${t?.title ?? ''} · ${this.env.company}`)));
    }
    box.append(h('h3', {}, task.title), h('p', {}, task.intro), h('h4', {}, 'Ziele'));
    const env = this.env;
    const goalEl = (i: number) => { const g = task.goals[i]; const ok = g.check(env); return h('div', { class: `nl-goal ${ok ? 'ok' : ''}` }, h('span', { class: 'chk' }, ok ? '✓' : '✕'), h('span', {}, g.text)); };
    if (task.stages) {
      const tk = srv.project ? gameStore.getState().tickets.find((x) => x.id === srv.project!.ticketId) : undefined;
      const done = tk?.stagesDone ?? 0;
      for (const [i, st] of task.stages.entries()) {
        const complete = st.goals.every((g) => task.goals[g].check(env));
        box.append(h('div', { class: `sv-stage ${i < done || complete ? 'done' : ''}` }, h('b', {}, `Phase ${i + 1}: ${st.title}`), h('span', { class: 'mg-muted' }, ` · ${Math.round(st.pay * 100)} % der Vergütung${i < done ? ' · bezahlt' : i === task.stages.length - 1 ? ' · mit der Schlussrechnung' : ' · Abschlag'}`)));
        box.append(h('div', { class: 'nl-goals' }, ...st.goals.map(goalEl)));
      }
    } else box.append(h('div', { class: 'nl-goals' }, ...task.goals.map((_, i) => goalEl(i))));
    if (this.mode === 'exercise')
      box.append(this.btn('Übung zurücksetzen', () => {
        gameStore.getState().updateSrv((s) => void delete s.exercises[this.exerciseId]);
        for (const k of [...this.transcripts.keys()]) if (k.startsWith(`ex:${this.exerciseId}`)) this.transcripts.delete(k);
        this.selUser = null;
        this.message = { kind: 'info', text: 'Übung auf den Ausgangszustand zurückgesetzt.' };
        this.render();
      }));
    const level = this.help[task.id] ?? 0;
    const hb = h('div', { class: 'nl-help' });
    hb.append(
      h(
        'button',
        {
          class: 'btn mg-small',
          disabled: level >= 3,
          onclick: () => {
            this.help[task.id] = Math.min(3, level + 1);
            const p = gameStore.getState().srv.project;
            if (this.mode === 'project' && p) setHelpUsed(p.ticketId, this.help[task.id]);
            this.render();
          },
        },
        icon('bulb', 14),
        level === 0 ? 'Hilfe: Hinweis' : level === 1 ? 'Ausführliche Erklärung' : level === 2 ? (this.mode === 'exercise' ? 'Lösungsvorschlag (−50 % XP)' : 'Lösungsvorschlag') : 'Alle Hilfen genutzt',
      ),
    );
    for (let i = 0; i < level; i++) hb.append(h('div', { class: `pb-help-item l${i + 1}` }, h('b', {}, ['Hinweis', 'Erklärung', 'Lösung'][i]), h('p', {}, task.hints[i])));
    hb.append(h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 15), `Wissen: ${task.learn.topic}`), h('p', {}, task.learn.text)));
    box.append(hb);
  }

  /** Beim neuen Spiel / Laden: Oberflächenzustand zurücksetzen */
  reset(): void {
    this.transcripts.clear();
    this.history = [];
    this.help = {};
    this.mode = 'exercise';
    this.exerciseId = SERVER_EXERCISES[0].id;
    this.module = SERVER_EXERCISES[0].focus;
  }
}
