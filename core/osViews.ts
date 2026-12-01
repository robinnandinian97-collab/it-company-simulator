import { gameStore, xpForLevel } from '@/state/gameStore';
import type { Ticket } from '@/types/domain';
import { MAILS, type Mail } from '@/data/mails';
import { KNOWLEDGE } from '@/data/knowledge';
import { HARDWARE } from '@/data/hardware';
import { INV_ITEMS, RARITY_COLOR } from '@/data/inventoryItems';
import { formatClock, formatMoney, formatPlayTime, weekday } from '@/core/format';
import { MISSIONS } from '@/systems/missions/missions';
import { alerts } from '@/systems/server/logic';
import {
  absNow,
  checkPc,
  customerOf,
  formatAbs,
  previewInvoice,
  remainingText,
  taskStates,
  ticketCauses,
  ticketScenario,
  updateRemote,
} from '@/systems/tickets/tickets';
import { runRemoteCommand } from '@/systems/tickets/remoteShell';
import { FAULTS, STAGE_LABEL, deviceOfTicket, deviceTitle, deviceWhere } from '@/systems/repair/devices';
import { distanceKm, missingFor, placeName, siteOf } from '@/systems/field/fieldservice';
import { DELEGABLE, estimate, isAvailable } from '@/systems/staff/staff';
import { rateFor } from '@/systems/underground/model';
import { analysisSeconds, CARRIERS, contentOf } from '@/systems/residential/dataCarrier';
import { runCommand } from '@/ui/os/terminal';

/**
 * G5b · NexOS für Godot: Ansichtsmodelle der Apps des Arbeitsplatz-PCs (src/ui/os). Dieselbe Logik und dieselben
 * Texte wie die HTML-Ansichten – Godot zeichnet nur (godot/scripts/ui/os/). Bausteine („Blöcke“):
 *   text (style: h3/h4/muted/quote/mono/ok/err/note) · kpis · rows · list (Häkchen) · actions · radio · select · progress
 * Eine Aktion ruft eine freigegebene Kernfunktion auf (`fn`, `args`; `with` hängt den gewählten Wert eines radio/select
 * an) oder löst eine Oberflächenaktion in Godot aus (`ui`). Rückgabe einer Systemfunktion als Text = Fehlermeldung.
 */

export interface Action {
  label: string;
  fn?: string;
  args?: unknown[];
  with?: string;
  ui?: string;
  primary?: boolean;
  disabled?: boolean;
  /** Meldung nach Erfolg (wie die HTML-Ansicht) */
  ok?: string;
  /** Pflichtauswahl fehlt → diese Meldung */
  need?: string;
}
export type Block =
  | { type: 'text'; text: string; style?: string; color?: string }
  | { type: 'kpis'; items: { label: string; value: string; sub?: string }[] }
  | { type: 'rows'; rows: { label: string; value: string; status?: string }[] }
  | { type: 'list'; items: { text: string; done?: boolean }[]; check?: boolean }
  | { type: 'actions'; items: Action[] }
  | { type: 'radio'; name: string; options: { id: string; label: string }[] }
  | { type: 'select'; name: string; options: { id: string; label: string }[] }
  | { type: 'progress'; value: number }
  | { type: 'pills'; items: { text: string; style?: string }[] }
  | { type: 'icon'; icon: string; size: number; color?: string };
export interface ListItem {
  id: string;
  title: string;
  sub?: string;
  meta?: string;
  active?: boolean;
  unread?: boolean;
  pill?: { text: string; style?: string };
  icon?: string;
  metaColor?: string;
}

// ---------------------------------------------------------------- Desktop
const allMails = (): Mail[] => {
  const order = (m: Mail) => m.day * 1440 + (Number(m.time.slice(0, 2)) * 60 + Number(m.time.slice(3, 5)));
  return [...MAILS.map((m, i) => ({ m, k: order(m) + i / 100 })), ...gameStore.getState().inbox.map((m, i) => ({ m, k: order(m) + 0.5 + i / 1000 }))].sort((a, b) => b.k - a.k).map((x) => x.m);
};
const carriersOf = () => gameStore.getState().playerInv.items.filter((e) => CARRIERS.includes(e.def));

/** Apps (Reihenfolge, Titel, Fenstergröße, Zähler) – wie APPS in src/ui/os/apps.ts */
export function osDesktop() {
  const s = gameStore.getState();
  const own = s.srv.own;
  const apps = [
    { id: 'mail', title: 'Posteingang', icon: 'mail', width: 760, height: 470, badge: allMails().filter((m) => !s.readMails.includes(m.id)).length },
    { id: 'tickets', title: 'Tickets', icon: 'target', width: 900, height: 560, badge: s.tickets.filter((t) => t.status === 'offen').length },
    { id: 'remote', title: 'Fernwartung', icon: 'terminal', width: 860, height: 520, badge: 0 },
    { id: 'terminal', title: 'Terminal', icon: 'terminal', width: 720, height: 440, badge: 0 },
    { id: 'servers', title: 'Serververwaltung', icon: 'server', width: 560, height: 400, badge: own ? alerts(own).filter((a) => a.severity === 'kritisch').length : 0 },
    { id: 'company', title: 'Firmenübersicht', icon: 'building', width: 700, height: 480, badge: 0 },
    { id: 'knowledge', title: 'Wissensdatenbank', icon: 'book', width: 780, height: 500, badge: 0 },
    { id: 'notes', title: 'Notizen', icon: 'note', width: 520, height: 400, badge: 0 },
    { id: 'datenanalyse', title: 'Datenträger-Analyse', icon: 'server', width: 820, height: 520, badge: carriersOf().filter((e) => !e.data?.analyzed).length },
  ];
  return { apps, clock: formatClock(s.time.minute), day: `Tag ${s.time.day}`, login: `${weekday(s.time.day)}, ${formatClock(s.time.minute)} Uhr`, notes: s.notes };
}

/** Anmelden (wie showLogin/doLogin): Flag setzen, Hinweis auf ungelesene Nachrichten */
export function osLogin() {
  gameStore.getState().setFlag('login');
  const s = gameStore.getState();
  const unread = allMails().filter((m) => !s.readMails.includes(m.id)).length;
  return { unread };
}

// ---------------------------------------------------------------- Posteingang
export function osMail(selected: unknown) {
  const s = gameStore.getState();
  const list: ListItem[] = allMails().map((m) => ({ id: m.id, title: m.from.replace(/<.*>/, '').trim(), sub: m.subject, meta: `Tag ${m.day}, ${m.time}`, unread: !s.readMails.includes(m.id), active: m.id === selected }));
  const m = allMails().find((x) => x.id === selected);
  const detail: Block[] = m
    ? [
        { type: 'text', text: m.subject, style: 'h3' },
        { type: 'rows', rows: [{ label: 'Von', value: m.from }, { label: 'An', value: 'chef@nexus.local' }, { label: 'Zeit', value: `Tag ${m.day}, ${m.time} Uhr` }] },
        ...m.body.map((p): Block => ({ type: 'text', text: p })),
      ]
    : [{ type: 'text', text: 'Wähle eine Nachricht aus.', style: 'muted' }];
  return { list, detail };
}

// ---------------------------------------------------------------- Tickets
const STATUS_TEXT: Record<Ticket['status'], string> = { offen: 'Anfrage', in_bearbeitung: 'In Bearbeitung', geloest: 'Abgeschlossen', fehlgeschlagen: 'Fehlgeschlagen', abgelehnt: 'Abgelehnt' };
const KIND_TEXT: Record<Ticket['kind'], string> = { repair: 'Werkstatt', remote: 'Fernwartung', build: 'PC-Auftrag', lab: 'Netzwerkprojekt', server: 'Serverauftrag', onsite: 'Außendienst' };
const PRIO_STYLE: Record<Ticket['priority'], string> = { kritisch: 'err', hoch: 'warn', normal: '', niedrig: 'muted' };
const isActive = (t: Ticket) => t.status === 'offen' || t.status === 'in_bearbeitung';
const inFilter = (t: Ticket, f: string) => (f === 'aktiv' ? isActive(t) : f === 'erledigt' ? !isActive(t) : true);

/** Ticket-Board (Liste + Detail) wie ticketBoard/ticketDetail; ui = {selected, filter, help: {id: Stufe}} */
export function osTickets(ui: unknown, where: unknown = 'os') {
  const u = (ui && typeof ui === 'object' ? ui : {}) as { selected?: string | null; filter?: string; help?: Record<string, number> };
  const filter = u.filter === 'erledigt' || u.filter === 'alle' ? u.filter : 'aktiv';
  const s = gameStore.getState();
  const filtered = s.tickets.filter((t) => inFilter(t, filter)).sort((a, b) => b.created - a.created);
  let selected = u.selected ?? null;
  if (!selected || !s.tickets.some((t) => t.id === selected)) selected = filtered[0]?.id ?? null;
  const tabs = (['aktiv', 'erledigt', 'alle'] as const).map((f) => ({ id: f, label: `${f[0].toUpperCase()}${f.slice(1)} (${s.tickets.filter((t) => inFilter(t, f)).length})`, active: f === filter }));
  const list: ListItem[] = filtered.map((t) => {
    const d = deviceOfTicket(t, s);
    const overdue = t.status === 'in_bearbeitung' && absNow() > t.deadline;
    return {
      id: t.id,
      title: t.number,
      sub: t.title,
      meta: `${customerOf(t).name} · ${KIND_TEXT[t.kind]}${d ? ` · ${STAGE_LABEL[d.stage]}` : ''}${overdue ? ' · überfällig' : ''}`,
      active: t.id === selected,
      unread: t.status === 'offen',
      pill: { text: STATUS_TEXT[t.status], style: t.status === 'offen' ? 'accent' : t.status === 'geloest' ? 'ok' : t.status === 'abgelehnt' ? 'muted' : t.solved ? 'ok' : '' },
    };
  });
  const sel = s.tickets.find((t) => t.id === selected);
  const empty = filter === 'aktiv' ? 'Keine aktiven Tickets. Neue Anfragen kommen zu Geschäftszeiten (08–18 Uhr) herein.' : 'Keine Tickets.';
  return { tabs, list, empty, selected, filter, detail: sel ? ticketDetail(sel, u.help ?? {}, where === 'menu' ? 'menu' : 'os') : [{ type: 'text', text: 'Kein Ticket ausgewählt.', style: 'muted' } as Block] };
}

function ticketDetail(t: Ticket, help: Record<string, number>, where: 'os' | 'menu'): Block[] {
  const s = gameStore.getState();
  const c = customerOf(t);
  const sc = ticketScenario(t);
  const now = absNow();
  const active = t.status === 'in_bearbeitung';
  const done = taskStates(t, s);
  const out: Block[] = [
    { type: 'text', text: `${t.number} · ${KIND_TEXT[t.kind]}`, style: 'muted' },
    { type: 'text', text: t.title, style: 'h3' },
    { type: 'text', text: `${c.name} · ${c.contact}` },
    { type: 'pills', items: [{ text: STATUS_TEXT[t.status], style: t.status === 'geloest' ? 'ok' : t.status === 'offen' ? 'accent' : '' }, { text: `Priorität ${t.priority}`, style: PRIO_STYLE[t.priority] }] },
    {
      type: 'rows',
      rows: [
        { label: 'Schwierigkeit', value: t.difficulty },
        { label: 'Vergütung', value: `${formatMoney(t.reward.money)} · ${t.reward.xp} XP` },
        {
          label: t.status === 'offen' ? 'Angebot gültig' : 'Frist',
          value: t.status === 'offen' ? remainingText(t.offerExpires, now) : t.status === 'in_bearbeitung' ? `${formatAbs(t.deadline)} (${remainingText(t.deadline, now)})` : formatAbs(t.deadline),
          status: active && now > t.deadline ? 'error' : '',
        },
      ],
    },
    { type: 'text', text: t.description, style: 'quote' },
    { type: 'text', text: 'Aufgaben', style: 'h4' },
    { type: 'list', check: true, items: t.tasks.map((task, i) => ({ text: task.text, done: !!done[i] })) },
  ];
  if (t.requirements) {
    const r = t.requirements;
    out.push({ type: 'text', text: 'Kundenvorgaben', style: 'h4' }, { type: 'list', items: [`mindestens ${r.minRamGb} GB Arbeitsspeicher`, ...(r.ssd ? ['SSD als Systemlaufwerk'] : []), r.needsGpu ? 'dedizierte Grafikkarte' : 'keine Grafikkarte nötig (integrierte Grafik genügt)', `Funktionstest mindestens „${r.minGrade}“`].map((text) => ({ text })) });
  }
  const actions: Action[] = [];
  const notes: Block[] = [];
  const note = (text: string) => notes.push({ type: 'text', text, style: 'note' });
  const assignee = t.assignee ? s.company.employees.find((e) => e.id === t.assignee) : undefined;
  if (assignee?.task) {
    note(`${assignee.name} bearbeitet dieses Ticket · fertig ca. ${formatAbs(assignee.task.end)} · Erfolgschance ${Math.round(assignee.task.chance * 100)} %`);
  } else if (t.status === 'offen') {
    actions.push({ label: 'Auftrag annehmen', fn: 'tickets/tickets.acceptTicket', args: [t.id], primary: true }, { label: 'Ablehnen', fn: 'tickets/tickets.rejectTicket', args: [t.id] });
  } else if (active && t.kind === 'onsite' && t.onsite) {
    const j = t.onsite;
    const v = s.fleet.vehicles.find((x) => x.id === s.field.vehicleId) ?? s.fleet.vehicles[0];
    const miss = missingFor(v, j);
    const name = (id: string) => HARDWARE[id]?.name ?? id;
    const possible = j.work === 'device' && !j.parts.length && j.deviceType ? [...new Set(Object.values(FAULTS).map((f) => f.part?.[j.deviceType!]).filter((x): x is string => !!x))] : [];
    out.push(
      { type: 'text', text: 'Einsatz beim Kunden', style: 'h4' },
      {
        type: 'rows',
        rows: [
          { label: 'Standort', value: `${c.address} · ${siteOf(t.customerId)?.label ?? ''} · ${distanceKm('office', t.customerId)} km` },
          { label: 'Zeitaufwand vor Ort (geschätzt)', value: `${j.minutes} Min.` },
          { label: 'Werkzeug', value: j.tools.map((id) => `${miss.tools.includes(id) ? '✕' : '✓'} ${name(id)}`).join(' · ') || '–' },
          { label: 'Ersatzteile/Material', value: j.parts.map((id) => `${miss.parts.includes(id) ? '✕' : '✓'} ${name(id)}`).join(' · ') || (possible.length ? `je nach Diagnose – häufig: ${possible.map(name).join(', ')}` : 'keine') },
          { label: 'Fahrzeug', value: v ? `${v.plate} · steht bei: ${placeName(v.at)}` : 'kein Firmenfahrzeug' },
          { label: 'Status', value: t.solved ? 'Problem behoben – Bestätigung beim Kunden fehlt' : j.startedAt !== undefined ? 'vor Ort in Arbeit (beim Kunden gestartet)' : j.arrivedAt !== undefined ? 'beim Kunden angekommen – klingeln' : 'noch nicht beim Kunden' },
        ],
      },
    );
    note(!v ? 'Für Außendienstaufträge brauchst du ein Firmenfahrzeug (Firmenmenü → Firmenentwicklung → Fuhrpark).' : t.solved ? `Lass dir den Abschlussbericht vom Ansprechpartner bei ${c.name} bestätigen – danach wird die Rechnung gestellt.` : `Am Fahrzeug (Firmenparkplatz) Werkzeug und Material laden, einsteigen und zu ${c.name} fahren. Dort an der passenden Station arbeiten.`);
  } else if (active && !t.solved) {
    if (t.kind === 'remote') {
      if (where === 'os') actions.push({ label: 'Fernwartung starten', ui: `remote:${t.id}`, primary: true });
      else note('Die Fernwartung startest du an deinem Arbeitsplatz-PC im Hauptbüro (NexOS → Fernwartung).');
    } else if (t.kind === 'server') {
      actions.push({ label: 'Server-Manager öffnen', ui: 'server:project', primary: true });
      note('Sind alle Anforderungen im Server-Manager erfüllt, ist das Ticket automatisch gelöst.');
    } else if (t.kind === 'lab') {
      note('Das Projekt liegt im Netzwerk-Labor (Laptop auf dem Labortisch → Reiter „Kundenprojekt“). Sind alle Anforderungen erfüllt, ist das Ticket gelöst.');
    } else if (t.kind === 'repair' && t.deviceId) {
      const d = deviceOfTicket(t, s);
      if (d) {
        const place = { hand: 'in deiner Hand', bench: 'auf dem Montageplatz', reception: 'am Empfang', workshop: 'in der Werkstatt', other: 'unterwegs im Gebäude' }[deviceWhere(s, d.id)];
        const next =
          d.stage === 'angenommen' ? 'Bring das Gerät vom Empfang in die PC-Werkstatt.'
          : d.stage === 'diagnose' || d.stage === 'bearbeitung' ? 'Stelle es auf den Montageplatz der Reparatur-Werkbank und untersuche es (F).'
          : d.stage === 'ersatzteile' ? 'Es fehlt ein Ersatzteil – bestelle es im Großhandel. Danach geht es automatisch weiter.'
          : d.stage === 'repariert' ? 'Bring das Gerät zum Empfang – dann wird der Kunde benachrichtigt.'
          : 'Der Kunde kommt zur Abholung. Übergabe, Ursache und Rechnung erledigst du am Empfang.';
        out.push({ type: 'text', text: 'Kundengerät', style: 'h4' }, { type: 'rows', rows: [{ label: 'Gerät', value: `${deviceTitle(d)} · SN ${d.serial}` }, { label: 'Reparaturstatus', value: STAGE_LABEL[d.stage] }, { label: 'Standort', value: place }, { label: 'Fehlerbeschreibung', value: d.intake.description }] });
        note(next);
      }
    } else if (t.kind === 'repair') {
      note('Das Kundengerät steht am Montageplatz in der Werkstatt (Reparatur-Werkbank). Dort einschalten, Fehler finden, reparieren und zurückgeben.');
    } else if (t.requirements) {
      if (!s.builtPcs.length) note('Noch kein fertiger PC vorhanden. Baue ihn am Montageplatz in der Werkstatt.');
      for (const pc of s.builtPcs) {
        const chk = checkPc(pc, t.requirements);
        out.push({ type: 'rows', rows: [{ label: pc.name, value: `${pc.summary.join(' · ')} · Note ${pc.grade}${chk.ok ? '' : `\n${chk.issues.join(' · ')}`}`, status: chk.ok ? 'ok' : 'error' }] });
        actions.push({ label: `${pc.name} ausliefern`, fn: 'tickets/tickets.deliverPc', args: [t.id, pc.id], primary: true, disabled: !chk.ok });
      }
    }
  } else if (active && t.solved) {
    const inv = previewInvoice(t);
    const doc = ticketCauses(t);
    if (doc.causes) out.push({ type: 'text', text: 'Ursache dokumentieren', style: 'h4' }, { type: 'radio', name: 'cause', options: doc.causes.map((x) => ({ id: x.id, label: x.label })) });
    out.push(
      { type: 'text', text: 'Rechnung', style: 'h4' },
      {
        type: 'rows',
        rows: [
          { label: `${inv.onTime ? 'Arbeitsleistung' : 'Arbeitsleistung (−30 % wegen Fristüberschreitung)'}${t.advancePaid ? ` abzüglich Abschläge ${formatMoney(t.advancePaid)}` : ''}`, value: formatMoney(inv.labor) },
          ...(inv.parts ? [{ label: `Ersatzteile: ${(t.partsUsed ?? []).map((id) => HARDWARE[id]?.name).join(', ')}`, value: formatMoney(inv.parts) }] : []),
          { label: 'Summe', value: formatMoney(inv.total), status: 'ok' },
        ],
      },
    );
    actions.push({ label: 'Abschließen & Rechnung stellen', fn: 'tickets/tickets.closeTicket', args: [t.id], with: doc.causes ? 'cause' : undefined, need: doc.causes ? 'Bitte zuerst die Ursache dokumentieren.' : undefined, primary: true });
  } else if (t.closed && t.onsite?.report) {
    const r = t.onsite.report;
    const doc = ticketCauses(t);
    out.push(
      { type: 'text', text: 'Servicebericht', style: 'h4' },
      {
        type: 'rows',
        rows: [
          { label: 'Diagnose', value: `${doc.causes?.find((x) => x.id === r.causeId)?.label ?? r.causeId}${t.closed.causeCorrect ? ' ✓' : ' ✕'}`, status: t.closed.causeCorrect ? 'ok' : 'error' },
          { label: 'Arbeitszeit vor Ort', value: `${r.minutes} Min.` },
          { label: 'Material', value: t.onsite.partsUsed.map((id) => HARDWARE[id]?.name ?? id).join(', ') || 'keins' },
          { label: 'Bestätigt von', value: r.confirmedBy },
          { label: 'Berechnet', value: formatMoney(t.closed.paid) },
        ],
      },
      { type: 'list', items: t.onsite.log.map((text) => ({ text })) },
    );
  } else if (t.closed) {
    const doc = ticketCauses(t);
    const cause = doc.causes?.find((x) => x.id === t.causeId);
    out.push(
      { type: 'text', text: 'Abschluss', style: 'h4' },
      {
        type: 'rows',
        rows: [
          { label: 'Abgeschlossen', value: `Tag ${t.closed.day}` },
          { label: 'Berechnet', value: formatMoney(t.closed.paid) },
          { label: 'Frist', value: t.closed.onTime ? 'eingehalten' : 'überschritten' },
          ...(cause ? [{ label: 'Dokumentierte Ursache', value: `${cause.label}${t.closed.causeCorrect ? ' ✓' : ' ✕'}`, status: t.closed.causeCorrect ? 'ok' : 'error' }] : []),
        ],
      },
    );
    const by = t.closedBy ? s.company.employees.find((e) => e.id === t.closedBy)?.name ?? 'ein ehemaliger Mitarbeiter' : null;
    if (by) note(`Bearbeitet und abgerechnet von ${by}.`);
    if (t.closed.causeCorrect === false) note(`Richtig wäre gewesen: ${doc.causes?.find((x) => x.id === doc.correct)?.label}.`);
  }
  // Delegation an Mitarbeiter
  if (!t.assignee && !t.solved && isActive(t) && s.company.employees.length) {
    if (t.escalated) note('Eskaliert: Ein Mitarbeiter ist an diesem Ticket gescheitert. Löse es selbst oder übergib es an jemand Erfahreneren.');
    if (!DELEGABLE.includes(t.kind)) notes.push({ type: 'text', text: 'Werkstatt- und Montageaufträge erledigst du selbst vor Ort.', style: 'muted' });
    else {
      const avail = s.company.employees.filter(isAvailable);
      if (!avail.length) notes.push({ type: 'text', text: 'Alle Mitarbeiter sind gerade beschäftigt oder auf Weiterbildung.', style: 'muted' });
      else {
        out.push(
          { type: 'text', text: 'An Mitarbeiter übergeben', style: 'h4' },
          {
            type: 'select',
            name: 'employee',
            options: avail.map((e) => {
              const est = estimate(e, t, s);
              return { id: e.id, label: `${e.name} – ca. ${(Math.round((est.minutes / 60) * 10) / 10).toLocaleString('de-DE')} Std., ${Math.round(est.chance * 100)} % Erfolg` };
            }),
          },
          { type: 'actions', items: [{ label: 'Übergeben', fn: 'staff/staff.delegate', args: [t.id], with: 'employee', ok: 'Ticket übergeben. Der Mitarbeiter löst, dokumentiert und rechnet selbstständig ab.' }] },
        );
      }
    }
  }
  out.push(...notes);
  if (actions.length) out.push({ type: 'actions', items: actions });
  // Hilfe (3 Stufen) + Lernhinweis
  if (sc && (active || t.status === 'geloest')) {
    const level = Math.max(help[t.id] ?? 0, t.helpUsed);
    if (active) {
      out.push({ type: 'actions', items: [{ label: level === 0 ? 'Hilfe: Hinweis' : level === 1 ? 'Ausführliche Erklärung' : level === 2 ? 'Lösungsvorschlag (−50 % XP)' : 'Alle Hilfen genutzt', fn: 'tickets/tickets.setHelpUsed', args: [t.id, Math.min(3, level + 1)], disabled: level >= 3 }] });
      for (let i = 0; i < level; i++) out.push({ type: 'text', text: ['Hinweis', 'Erklärung', 'Lösung'][i], style: 'h4' }, { type: 'text', text: sc.hints[i], style: 'note' });
    }
    if (t.status === 'geloest') out.push({ type: 'text', text: `Wissen: ${sc.learn.topic}`, style: 'h4' }, { type: 'text', text: sc.learn.text, style: 'note' });
  }
  return out;
}

// ---------------------------------------------------------------- Fernwartung
export function osRemote(current: unknown) {
  const s = gameStore.getState();
  const list: ListItem[] = s.tickets
    .filter((t) => t.kind === 'remote' && t.status === 'in_bearbeitung')
    .map((t) => ({ id: t.id, title: `${t.number} ${t.solved ? '✓' : ''}`, sub: customerOf(t).name, meta: `${t.remote?.host} · ${t.title}`, active: t.id === current }));
  const t = s.tickets.find((x) => x.id === current && x.remote);
  const status = t ? { host: `${t.remote!.host}.${t.remote!.domain}`, text: `${customerOf(t).name} · ${t.number}`, solved: !!t.solved } : null;
  return { list, empty: 'Keine angenommenen Fernwartungs-Tickets. Nimm in der Ticket-App einen Auftrag an.', status };
}

/** Sitzung aufbauen (wie connect in remoteApp) */
export function osRemoteConnect(id: unknown) {
  const t = gameStore.getState().tickets.find((x) => x.id === id);
  if (!t?.remote) throw new Error('Kein Fernwartungs-Ticket');
  const r = t.remote;
  if (!r.connected) updateRemote(t.id, { ...r, connected: true });
  return {
    prompt: r.host.startsWith('DC') ? 'PS C:\\Users\\Administrator> ' : `C:\\Users\\${r.user}> `,
    lines: [
      { text: `Fernwartungssitzung wird aufgebaut … verbunden mit ${r.host} (${customerOf(t).name})`, cls: 'ok' },
      { text: `Angemeldet als ${r.domain.split('.')[0]}\\${r.user}. Der Kunde hat der Sitzung zugestimmt.`, cls: 'dim' },
      { text: 'Tipp: "help" zeigt alle verfügbaren Befehle.', cls: 'dim' },
      { text: '' },
    ],
  };
}

/** Befehl auf dem Kundensystem (wie die Eingabe in remoteApp) */
export function osRemoteRun(id: unknown, cmd: unknown) {
  const t = gameStore.getState().tickets.find((x) => x.id === id);
  if (!t?.remote) throw new Error('Kein Fernwartungs-Ticket');
  const wasSolved = t.solved;
  const res = runRemoteCommand(String(cmd ?? ''), t.remote);
  updateRemote(t.id, res.state);
  const after = gameStore.getState().tickets.find((x) => x.id === id);
  const lines = res.lines.map((l) => ({ text: l.text, cls: l.cls ?? '', delay: l.delay ?? 0 }));
  if (after?.solved && !wasSolved) lines.push({ text: '', cls: '', delay: 0 }, { text: '✓ Der Kunde meldet: „Jetzt funktioniert es wieder!“ – Dokumentiere die Ursache im Ticket und schließe es ab.', cls: 'ok', delay: 0 });
  return { lines, disconnect: !!res.disconnect };
}

// ---------------------------------------------------------------- Terminal
/** Befehl im Terminal des Arbeitsplatzes (runCommand); Pausen werden als Verzögerung der Zeilen geliefert */
export async function osTerminal(cmd: unknown) {
  const lines: { text: string; cls: string; delay: number }[] = [];
  let wait = 0;
  let cleared = false;
  let closed = false;
  await runCommand(String(cmd ?? ''), {
    print: (text, cls) => {
      lines.push({ text, cls: cls ?? '', delay: wait });
      wait = 0;
    },
    clear: () => {
      lines.length = 0;
      cleared = true;
    },
    sleep: async (ms) => {
      wait += ms;
      return true;
    },
    close: () => {
      closed = true;
    },
  });
  return { lines, clear: cleared, close: closed };
}

// ---------------------------------------------------------------- Firmenübersicht, Wissen, Server
export function osCompany(): Block[] {
  const s = gameStore.getState();
  const c = s.company;
  const done = MISSIONS.filter((m) => s.completedMissions.includes(m.id)).length;
  return [
    { type: 'text', text: c.name, style: 'h3' },
    { type: 'text', text: `Gegründet an Tag 1 · heute ${weekday(s.time.day)}, Tag ${s.time.day}, ${formatClock(s.time.minute)} Uhr`, style: 'muted' },
    {
      type: 'kpis',
      items: [
        { label: 'Firmenkapital', value: formatMoney(c.money) },
        { label: 'Reputation', value: `${c.reputation} / 100` },
        { label: 'Unternehmensstufe', value: String(c.level), sub: `${c.xp} / ${xpForLevel(c.level)} XP` },
        { label: 'Mitarbeiter', value: String(c.employees.length), sub: '4 Arbeitsplätze frei' },
        { label: 'Einstiegsziele', value: `${done} / ${MISSIONS.length}` },
        { label: 'Spielzeit', value: formatPlayTime(s.playTimeSec) },
      ],
    },
    { type: 'text', text: 'Monatliche Fixkosten (Planung)', style: 'h4' },
    {
      type: 'rows',
      rows: [
        ...([['Miete Büro & Werkstatt', 1200], ['Strom (geschätzt, inkl. Serverraum)', 240], ['Internet & Telefonie', 69], ['Versicherungen', 85]] as const).map(([l, v]) => ({ label: l, value: formatMoney(-v), status: 'error' })),
        { label: 'Summe', value: formatMoney(-1594), status: 'error' },
      ],
    },
    { type: 'text', text: 'Letzte Buchungen', style: 'h4' },
    { type: 'rows', rows: c.transactions.slice(0, 6).map((t) => ({ label: `Tag ${t.day}, ${formatClock(t.minute)} · ${t.label}`, value: formatMoney(t.amount), status: t.amount < 0 ? 'error' : 'ok' })) },
  ];
}

export function osKnowledge(id: unknown) {
  const a = KNOWLEDGE.find((k) => k.id === id) ?? KNOWLEDGE[0];
  gameStore.getState().trackInspect(`kb:${a.id}`);
  return {
    list: KNOWLEDGE.map((k): ListItem => ({ id: k.id, title: k.title, sub: k.category, active: k.id === a.id })),
    detail: [{ type: 'pills', items: [{ text: a.category, style: 'accent' }] }, { type: 'text', text: a.title, style: 'h3' }, { type: 'text', text: a.summary, style: 'muted' }, ...a.sections.flatMap((x): Block[] => [{ type: 'text', text: x.heading, style: 'h4' }, { type: 'text', text: x.text }])] as Block[],
  };
}

export function osServers(): Block[] {
  const s = gameStore.getState();
  const own = s.srv.own;
  const al = own ? alerts(own) : [];
  const crit = al.filter((a) => a.severity === 'kritisch').length;
  return [
    { type: 'text', text: 'Server-Manager', style: 'h3' },
    { type: 'text', text: 'Active Directory, DNS, DHCP, Freigaben, Gruppenrichtlinien, Hyper-V, Datensicherung, Monitoring und Linux-Konsole.', style: 'muted' },
    { type: 'text', text: own ? (al.length ? `Eigene Server: ${crit} kritische Alarme, ${al.length - crit} weitere Meldungen.` : 'Eigene Server: alle Systeme in Ordnung.') : 'Eigene Server werden beim ersten Öffnen eingerichtet.', style: crit ? 'err' : 'note' },
    {
      type: 'actions',
      items: [
        { label: 'Eigene Server verwalten', ui: 'server:own', primary: true },
        { label: `Übungen (${s.srv.done.length}/10)`, ui: 'server:exercise' },
        ...(s.srv.project ? [{ label: 'Kundenauftrag öffnen', ui: 'server:project' }] : []),
      ],
    },
    { type: 'text', text: 'Tipp: Im Serverraum öffnet die Monitoring-Konsole (E) denselben Server-Manager.', style: 'muted' },
  ];
}

// ---------------------------------------------------------------- Datenträger-Analyse
const RESULT_COLOR: Record<string, string> = { wallet: '#ffb53b', hinweis: '#66d0ff', fotos: '#9aa6b5', dokumente: '#9aa6b5', privat: '#9aa6b5', uninteressant: '#6f7d90', leer: '#6f7d90', defekt: '#ff8a80' };

/** Liste und Details; `running` = Datenträger, deren Analyse Godot gerade zeigt ({uid: Fortschritt 0…1}) */
export function osData(selected: unknown, running: unknown) {
  const s = gameStore.getState();
  const run = (running && typeof running === 'object' ? running : {}) as Record<string, number>;
  const items = carriersOf();
  const sel = items.find((e) => e.uid === selected) ?? items[0];
  const list: ListItem[] = items.map((e) => {
    const def = INV_ITEMS[e.def];
    return {
      id: e.uid,
      title: `${def.name}${e.stolen ? ' · Fund' : ''}`,
      sub: run[e.uid] !== undefined ? 'wird analysiert …' : e.data?.analyzed ? contentOf(e.uid)?.title ?? 'analysiert' : 'nicht untersucht',
      metaColor: e.data?.analyzed ? RESULT_COLOR[String(e.data.res)] : undefined,
      icon: def.icon,
      active: e.uid === sel?.uid,
    };
  });
  const detail: Block[] = [];
  if (!sel) detail.push({ type: 'text', text: 'Wähle links einen Datenträger.', style: 'muted' });
  else {
    const def = INV_ITEMS[sel.def];
    detail.push({ type: 'icon', icon: def.icon, size: 70, color: RARITY_COLOR[def.rarity] }, { type: 'text', text: def.name, style: 'h3' }, { type: 'text', text: `${sel.cond !== undefined ? `Zustand ${sel.cond} % · ` : ''}${sel.stolen ? 'aus einem Einbruch' : 'eigener Datenträger'}`, style: 'muted' });
    if (!sel.data?.analyzed) {
      const secs = analysisSeconds(sel.def);
      if (run[sel.uid] !== undefined) detail.push({ type: 'text', text: 'Analyse läuft – Dateisystem einlesen, Dateien prüfen …' }, { type: 'progress', value: run[sel.uid] });
      else detail.push({ type: 'text', text: `Was darauf ist, zeigt erst die Analyse (≈ ${secs} s).`, style: 'muted' }, { type: 'actions', items: [{ label: 'Analysieren', ui: `analyze:${sel.uid}:${secs}`, primary: true }] });
    } else {
      const c = contentOf(sel.uid)!;
      detail.push({ type: 'text', text: c.title, style: 'h4', color: RESULT_COLOR[c.result] }, { type: 'text', text: c.text });
      if (c.files.length) detail.push({ type: 'text', text: c.files.map((f) => `📄 ${f}`).join('\n'), style: 'mono' });
      if (c.result === 'wallet') {
        const claimed = !!sel.data.claimed;
        detail.push(
          { type: 'text', text: `${c.nxc.toLocaleString('de-DE')} NXC · ≈ ${(c.nxc * rateFor(s.time.day)).toLocaleString('de-DE', { maximumFractionDigits: 0 })} € zum Tageskurs`, style: 'h4', color: '#ffd27a' },
          { type: 'actions', items: [{ label: claimed ? 'Bereits übertragen' : 'Ins eigene Wallet übertragen', fn: 'residential/dataCarrier.claimCarrierWallet', args: [sel.uid], disabled: claimed, primary: true, ok: 'Guthaben übertragen. Der Datenträger ist jetzt leer – verkaufen kannst du ihn weiterhin.' }] },
        );
      }
      if (c.result === 'hinweis' && c.hintUnit) {
        const noted = s.homes.keys[c.hintUnit] !== undefined;
        detail.push({ type: 'actions', items: [{ label: noted ? 'Bereits notiert' : 'Hinweis ins Notizbuch übernehmen', fn: 'residential/dataCarrier.takeCarrierHint', args: [sel.uid], disabled: noted, primary: true, ok: 'Ins Notizbuch übernommen. An der Haustür dieser Wohnung kannst du nachts mit dem Ersatzschlüssel öffnen.' }] });
      }
    }
    detail.push({ type: 'text', text: 'Rein fiktive Spielmechanik: keine echten Daten, Wallets oder Verfahren. Verkaufen kannst du den Datenträger im Inventar (Hehler).', style: 'muted' });
  }
  return { list, empty: 'Keine Datenträger im Inventar. USB-Sticks, Festplatten, Speicherkarten, Smartphones, Tablets, Laptops und PCs findest du z. B. bei Einbrüchen in der Wohnsiedlung.', selected: sel?.uid ?? null, detail };
}
