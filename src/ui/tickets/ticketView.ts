import './tickets.css';
import { gameStore } from '@/state/gameStore';
import type { Ticket } from '@/types/domain';
import { formatMoney } from '@/core/format';
import { HARDWARE } from '@/data/hardware';
import {
  absNow,
  acceptTicket,
  checkPc,
  closeTicket,
  customerOf,
  deliverPc,
  formatAbs,
  previewInvoice,
  rejectTicket,
  remainingText,
  setHelpUsed,
  taskStates,
  ticketScenario,
} from '@/systems/tickets/tickets';
import { bus } from '@/core/events';
import { STAGE_LABEL, deviceOfTicket, deviceTitle, deviceWhere } from '@/systems/repair/devices';
import { ticketCauses } from '@/systems/tickets/tickets';
import { distanceKm, missingFor, placeName, siteOf } from '@/systems/field/fieldservice';
import { FAULTS } from '@/systems/repair/devices';
import { DELEGABLE, delegate, estimate, isAvailable } from '@/systems/staff/staff';
import { h, icon } from '../dom';

/**
 * Ticket-Board (Liste + Detail). Wird im Firmenmenü („Aufträge“) und in der
 * NexOS-Ticket-App verwendet. Die Fernwartung ist nur am Arbeitsplatz-PC möglich.
 */
export interface TicketUiState {
  selected: string | null;
  filter: 'aktiv' | 'erledigt' | 'alle';
  help: Record<string, number>;
  cause: Record<string, string>;
  message: { kind: 'error' | 'ok'; text: string } | null;
}

export const newTicketUiState = (): TicketUiState => ({ selected: null, filter: 'aktiv', help: {}, cause: {}, message: null });

export interface TicketUiCtx {
  where: 'os' | 'menu';
  ui: TicketUiState;
  rerender(): void;
  openRemote?(ticketId: string): void;
}

const STATUS_TEXT: Record<Ticket['status'], string> = {
  offen: 'Anfrage',
  in_bearbeitung: 'In Bearbeitung',
  geloest: 'Abgeschlossen',
  fehlgeschlagen: 'Fehlgeschlagen',
  abgelehnt: 'Abgelehnt',
};
const KIND_TEXT: Record<Ticket['kind'], string> = { repair: 'Werkstatt', remote: 'Fernwartung', build: 'PC-Auftrag', lab: 'Netzwerkprojekt', server: 'Serverauftrag', onsite: 'Außendienst' };
const PRIO_CLASS: Record<Ticket['priority'], string> = { kritisch: 'err', hoch: 'warn', normal: '', niedrig: 'muted' };

const pill = (text: string, cls = '') => h('span', { class: `tk-pill ${cls}` }, text);

export function ticketBoard(ctx: TicketUiCtx): HTMLElement {
  const s = gameStore.getState();
  const { ui } = ctx;
  const filtered = s.tickets
    .filter((t) => (ui.filter === 'aktiv' ? t.status === 'offen' || t.status === 'in_bearbeitung' : ui.filter === 'erledigt' ? !(t.status === 'offen' || t.status === 'in_bearbeitung') : true))
    .sort((a, b) => b.created - a.created);
  if (!ui.selected || !s.tickets.some((t) => t.id === ui.selected)) ui.selected = filtered[0]?.id ?? null;

  const tabs = h(
    'div',
    { class: 'tk-tabs' },
    ...(['aktiv', 'erledigt', 'alle'] as const).map((f) => {
      const count = s.tickets.filter((t) => (f === 'aktiv' ? t.status === 'offen' || t.status === 'in_bearbeitung' : f === 'erledigt' ? !(t.status === 'offen' || t.status === 'in_bearbeitung') : true)).length;
      return h('button', { class: `tk-tab ${ui.filter === f ? 'active' : ''}`, onclick: () => { ui.filter = f; ui.selected = null; ctx.rerender(); } }, `${f[0].toUpperCase()}${f.slice(1)} (${count})`);
    }),
  );
  const list = h('div', { class: 'tk-list' });
  if (!filtered.length) list.append(h('div', { class: 'tk-empty' }, ui.filter === 'aktiv' ? 'Keine aktiven Tickets. Neue Anfragen kommen zu Geschäftszeiten (08–18 Uhr) herein.' : 'Keine Tickets.'));
  for (const t of filtered) {
    const overdue = t.status === 'in_bearbeitung' && absNow() > t.deadline;
    list.append(
      h(
        'button',
        { class: `tk-item ${t.id === ui.selected ? 'active' : ''} ${t.status === 'offen' ? 'new' : ''}`, onclick: () => { ui.selected = t.id; ui.message = null; ctx.rerender(); } },
        h('div', { class: 'tk-item-top' }, h('b', {}, t.number), pill(STATUS_TEXT[t.status], t.status === 'offen' ? 'accent' : t.status === 'geloest' ? 'ok' : t.status === 'abgelehnt' ? 'muted' : t.solved ? 'ok' : '')),
        h('div', { class: 'tk-item-title' }, t.title),
        h('div', { class: 'tk-item-meta' }, `${customerOf(t).name} · ${KIND_TEXT[t.kind]}`, deviceOfTicket(t, s) ? ` · ${STAGE_LABEL[deviceOfTicket(t, s)!.stage]}` : '', overdue ? h('span', { class: 'tk-overdue' }, ' · überfällig') : null),
      ),
    );
  }
  const sel = s.tickets.find((t) => t.id === ui.selected);
  return h('div', { class: `tk-board ${ctx.where}` }, h('div', { class: 'tk-left' }, tabs, list), h('div', { class: 'tk-detail', 'data-scroll-key': `detail-${sel?.id ?? 'none'}` }, sel ? ticketDetail(sel, ctx) : h('div', { class: 'tk-empty' }, 'Kein Ticket ausgewählt.')));
}

function ticketDetail(t: Ticket, ctx: TicketUiCtx): HTMLElement {
  const s = gameStore.getState();
  const { ui } = ctx;
  const c = customerOf(t);
  const sc = ticketScenario(t);
  const now = absNow();
  const active = t.status === 'in_bearbeitung';
  const done = taskStates(t, s);
  const el = h('div', { class: 'tk-detail-inner' });

  el.append(
    h('div', { class: 'tk-head' }, h('div', {}, h('div', { class: 'tk-num' }, `${t.number} · ${KIND_TEXT[t.kind]}`), h('h3', {}, t.title), h('div', { class: 'tk-cust' }, `${c.name} · ${c.contact}`)), pill(STATUS_TEXT[t.status], t.status === 'geloest' ? 'ok' : t.status === 'offen' ? 'accent' : '')),
    h(
      'div',
      { class: 'tk-facts' },
      h('div', {}, h('span', {}, 'Priorität'), pill(t.priority, PRIO_CLASS[t.priority])),
      h('div', {}, h('span', {}, 'Schwierigkeit'), h('b', {}, t.difficulty)),
      h('div', {}, h('span', {}, 'Vergütung'), h('b', {}, formatMoney(t.reward.money)), h('small', {}, ` · ${t.reward.xp} XP`)),
      h('div', {}, h('span', {}, t.status === 'offen' ? 'Angebot gültig' : 'Frist'), h('b', { class: active && now > t.deadline ? 'tk-overdue' : '' }, t.status === 'offen' ? remainingText(t.offerExpires, now) : t.status === 'in_bearbeitung' ? `${formatAbs(t.deadline)} (${remainingText(t.deadline, now)})` : formatAbs(t.deadline))),
    ),
    h('blockquote', { class: 'tk-desc' }, t.description),
  );

  if (ui.message?.text) el.append(h('div', { class: `tk-msg ${ui.message.kind}` }, ui.message.text));

  // Checkliste
  el.append(h('h4', {}, 'Aufgaben'), h('ul', { class: 'tk-tasks' }, ...t.tasks.map((task, i) => h('li', { class: done[i] ? 'done' : '' }, h('span', { class: 'chk' }, done[i] ? '✓' : ''), task.text))));

  // Anforderungen (PC-Auftrag)
  if (t.requirements) {
    const r = t.requirements;
    el.append(
      h('h4', {}, 'Kundenvorgaben'),
      h('ul', { class: 'tk-req' }, h('li', {}, `mindestens ${r.minRamGb} GB Arbeitsspeicher`), r.ssd ? h('li', {}, 'SSD als Systemlaufwerk') : null, h('li', {}, r.needsGpu ? 'dedizierte Grafikkarte' : 'keine Grafikkarte nötig (integrierte Grafik genügt)'), h('li', {}, `Funktionstest mindestens „${r.minGrade}“`)),
    );
  }

  // Aktionen je Status
  const actions = h('div', { class: 'tk-actions' });
  const say = (kind: 'error' | 'ok', text: string) => {
    ui.message = { kind, text };
    ctx.rerender();
  };
  const assignee = t.assignee ? s.company.employees.find((e) => e.id === t.assignee) : undefined;
  if (assignee?.task) {
    actions.append(h('div', { class: 'tk-note tk-deleg' }, icon('building', 15), `${assignee.name} bearbeitet dieses Ticket · fertig ca. ${formatAbs(assignee.task.end)} · Erfolgschance ${Math.round(assignee.task.chance * 100)} %`));
  } else if (t.status === 'offen') {
    actions.append(
      h('button', { class: 'btn primary', onclick: () => { const err = acceptTicket(t.id); ui.message = err ? { kind: 'error', text: err } : null; ctx.rerender(); } }, 'Auftrag annehmen'),
      h('button', { class: 'btn', onclick: () => { rejectTicket(t.id); ctx.rerender(); } }, 'Ablehnen'),
    );
  } else if (active && t.kind === 'onsite' && t.onsite) {
    // Außendienst: Einsatzdaten; Arbeit und Abschluss (Bericht, Kundenbestätigung, Rechnung) beim Kunden vor Ort
    const j = t.onsite;
    const v = s.fleet.vehicles.find((x) => x.id === s.field.vehicleId) ?? s.fleet.vehicles[0];
    const miss = missingFor(v, j);
    const name = (id: string) => HARDWARE[id]?.name ?? id;
    const possible = j.work === 'device' && !j.parts.length && j.deviceType ? [...new Set(Object.values(FAULTS).map((f) => f.part?.[j.deviceType!]).filter((x): x is string => !!x))] : [];
    el.append(
      h('h4', {}, 'Einsatz beim Kunden'),
      h(
        'div',
        { class: 'tk-invoice' },
        h('div', {}, h('span', {}, 'Standort'), h('b', {}, `${c.address} · ${siteOf(t.customerId)?.label ?? ''} · ${distanceKm('office', t.customerId)} km`)),
        h('div', {}, h('span', {}, 'Zeitaufwand vor Ort (geschätzt)'), h('b', {}, `${j.minutes} Min.`)),
        h('div', {}, h('span', {}, 'Werkzeug'), h('b', {}, j.tools.map((id) => `${miss.tools.includes(id) ? '✕' : '✓'} ${name(id)}`).join(' · ') || '–')),
        h('div', {}, h('span', {}, 'Ersatzteile/Material'), h('b', {}, j.parts.map((id) => `${miss.parts.includes(id) ? '✕' : '✓'} ${name(id)}`).join(' · ') || (possible.length ? `je nach Diagnose – häufig: ${possible.map(name).join(', ')}` : 'keine'))),
        h('div', {}, h('span', {}, 'Fahrzeug'), h('b', {}, v ? `${v.plate} · steht bei: ${placeName(v.at)}` : 'kein Firmenfahrzeug')),
        h('div', {}, h('span', {}, 'Status'), h('b', {}, t.solved ? 'Problem behoben – Bestätigung beim Kunden fehlt' : j.startedAt !== undefined ? 'vor Ort in Arbeit (beim Kunden gestartet)' : j.arrivedAt !== undefined ? 'beim Kunden angekommen – klingeln' : 'noch nicht beim Kunden')),
      ),
    );
    // Im Hybrid-Spiel startet der Auftrag an der Haustür in Godot; die Arbeit selbst geht hier weiter
    if (j.startedAt !== undefined && s.field.at === t.customerId) {
      if (t.solved) actions.append(h('button', { class: 'btn primary', onclick: () => bus.emit('ui:open-onsite', { ticketId: t.id, what: 'report' }) }, 'Abschlussbericht bestätigen lassen'));
      else if (j.work === 'lab') actions.append(h('button', { class: 'btn primary', onclick: () => bus.emit('ui:open-netlab', {}) }, 'Netzwerkschrank: Netzwerk-Labor öffnen'));
      else if (j.work === 'server') actions.append(h('button', { class: 'btn primary', onclick: () => bus.emit('ui:open-server', { mode: 'project' }) }, icon('server', 15), 'Server-Manager öffnen'));
      else actions.append(h('button', { class: 'btn primary', onclick: () => bus.emit('ui:open-onsite', { ticketId: t.id, what: 'device' }) }, 'Gerätediagnose vor Ort'));
    }
    actions.append(
      h(
        'div',
        { class: 'tk-note' },
        !v
          ? 'Für Außendienstaufträge brauchst du ein Firmenfahrzeug (Firmenmenü → Firmenentwicklung → Fuhrpark).'
          : t.solved
            ? `Lass dir den Abschlussbericht vom Ansprechpartner bei ${c.name} bestätigen – danach wird die Rechnung gestellt.`
            : `Am Fahrzeug (Firmenparkplatz) Werkzeug und Material laden, einsteigen und zu ${c.name} fahren. Dort an der passenden Station arbeiten.`,
      ),
    );
  } else if (active && !t.solved) {
    if (t.kind === 'remote') {
      if (ctx.where === 'os' && ctx.openRemote) actions.append(h('button', { class: 'btn primary', onclick: () => ctx.openRemote!(t.id) }, icon('terminal', 15), 'Fernwartung starten'));
      else actions.append(h('div', { class: 'tk-note' }, 'Die Fernwartung startest du an deinem Arbeitsplatz-PC im Hauptbüro (NexOS → Fernwartung).'));
    } else if (t.kind === 'server') {
      actions.append(
        h('button', { class: 'btn primary', onclick: () => bus.emit('ui:open-server', { mode: 'project' }) }, icon('server', 15), 'Server-Manager öffnen'),
        h('div', { class: 'tk-note' }, 'Sind alle Anforderungen im Server-Manager erfüllt, ist das Ticket automatisch gelöst.'),
      );
    } else if (t.kind === 'lab') {
      actions.append(h('div', { class: 'tk-note' }, 'Das Projekt liegt im Netzwerk-Labor (Laptop auf dem Labortisch → Reiter „Kundenprojekt“). Sind alle Anforderungen erfüllt, ist das Ticket gelöst.'));
    } else if (t.kind === 'repair' && t.deviceId) {
      const d = deviceOfTicket(t, s);
      if (d) {
        const where = { hand: 'in deiner Hand', bench: 'auf dem Montageplatz', reception: 'am Empfang', workshop: 'in der Werkstatt', other: 'unterwegs im Gebäude' }[deviceWhere(s, d.id)];
        const next =
          d.stage === 'angenommen' ? 'Bring das Gerät vom Empfang in die PC-Werkstatt.'
          : d.stage === 'diagnose' || d.stage === 'bearbeitung' ? 'Stelle es auf den Montageplatz der Reparatur-Werkbank und untersuche es (F).'
          : d.stage === 'ersatzteile' ? `Es fehlt ein Ersatzteil – bestelle es im Großhandel. Danach geht es automatisch weiter.`
          : d.stage === 'repariert' ? 'Bring das Gerät zum Empfang – dann wird der Kunde benachrichtigt.'
          : 'Der Kunde kommt zur Abholung. Übergabe, Ursache und Rechnung erledigst du am Empfang.';
        el.append(
          h('h4', {}, 'Kundengerät'),
          h(
            'div',
            { class: 'tk-invoice' },
            h('div', {}, h('span', {}, 'Gerät'), h('b', {}, `${deviceTitle(d)} · SN ${d.serial}`)),
            h('div', {}, h('span', {}, 'Reparaturstatus'), h('b', {}, STAGE_LABEL[d.stage])),
            h('div', {}, h('span', {}, 'Standort'), h('b', {}, where)),
            h('div', {}, h('span', {}, 'Fehlerbeschreibung'), h('b', {}, d.intake.description)),
          ),
        );
        actions.append(h('div', { class: 'tk-note' }, next));
      }
    } else if (t.kind === 'repair') {
      actions.append(h('div', { class: 'tk-note' }, 'Das Kundengerät steht am Montageplatz in der Werkstatt (Reparatur-Werkbank). Dort einschalten, Fehler finden, reparieren und zurückgeben.'));
    } else if (t.requirements) {
      const pcs = s.builtPcs;
      if (!pcs.length) actions.append(h('div', { class: 'tk-note' }, 'Noch kein fertiger PC vorhanden. Baue ihn am Montageplatz in der Werkstatt.'));
      for (const pc of pcs) {
        const chk = checkPc(pc, t.requirements);
        actions.append(
          h(
            'div',
            { class: `tk-pc ${chk.ok ? 'ok' : ''}` },
            h('div', {}, h('b', {}, pc.name), h('div', { class: 'tk-muted' }, `${pc.summary.join(' · ')} · Note ${pc.grade}`), chk.ok ? null : h('div', { class: 'tk-bad' }, chk.issues.join(' · '))),
            h('button', { class: 'btn mg-small primary', disabled: !chk.ok, onclick: () => { const err = deliverPc(t.id, pc.id); if (err) say('error', err); else ctx.rerender(); } }, 'Ausliefern'),
          ),
        );
      }
    }
  } else if (active && t.solved) {
    const inv = previewInvoice(t);
    const doc = ticketCauses(t);
    if (doc.causes) {
      const group = h('div', { class: 'tk-causes' });
      for (const cause of doc.causes) {
        const input = h('input', { type: 'radio', name: `cause-${t.id}`, value: cause.id });
        (input as HTMLInputElement).checked = ui.cause[t.id] === cause.id;
        input.addEventListener('change', () => (ui.cause[t.id] = cause.id));
        group.append(h('label', {}, input, h('span', {}, cause.label)));
      }
      el.append(h('h4', {}, 'Ursache dokumentieren'), group);
    }
    el.append(
      h('h4', {}, 'Rechnung'),
      h(
        'div',
        { class: 'tk-invoice' },
        h('div', {}, h('span', {}, `${inv.onTime ? 'Arbeitsleistung' : 'Arbeitsleistung (−30 % wegen Fristüberschreitung)'}${t.advancePaid ? ` abzüglich Abschläge ${formatMoney(t.advancePaid)}` : ''}`), h('b', {}, formatMoney(inv.labor))),
        inv.parts ? h('div', {}, h('span', {}, `Ersatzteile: ${(t.partsUsed ?? []).map((id) => HARDWARE[id]?.name).join(', ')}`), h('b', {}, formatMoney(inv.parts))) : null,
        h('div', { class: 'sum' }, h('span', {}, 'Summe'), h('b', {}, formatMoney(inv.total))),
      ),
    );
    actions.append(
      h('button', { class: 'btn primary', onclick: () => {
        if (doc.causes && !ui.cause[t.id]) return say('error', 'Bitte zuerst die Ursache dokumentieren.');
        closeTicket(t.id, ui.cause[t.id] ?? null);
        ui.message = null;
        ctx.rerender();
      } }, 'Abschließen & Rechnung stellen'),
    );
  } else if (t.closed && t.onsite?.report) {
    // Servicebericht (Außendienst)
    const r = t.onsite.report;
    const doc = ticketCauses(t);
    el.append(
      h('h4', {}, 'Servicebericht'),
      h(
        'div',
        { class: 'tk-invoice' },
        h('div', {}, h('span', {}, 'Diagnose'), h('b', { class: t.closed.causeCorrect ? 'tk-good' : 'tk-overdue' }, `${doc.causes?.find((x) => x.id === r.causeId)?.label ?? r.causeId}${t.closed.causeCorrect ? ' ✓' : ' ✕'}`)),
        h('div', {}, h('span', {}, 'Arbeitszeit vor Ort'), h('b', {}, `${r.minutes} Min.`)),
        h('div', {}, h('span', {}, 'Material'), h('b', {}, t.onsite.partsUsed.map((id) => HARDWARE[id]?.name ?? id).join(', ') || 'keins')),
        h('div', {}, h('span', {}, 'Bestätigt von'), h('b', {}, r.confirmedBy)),
        h('div', {}, h('span', {}, 'Berechnet'), h('b', {}, formatMoney(t.closed.paid))),
      ),
      h('ul', { class: 'mg-ul' }, ...t.onsite.log.map((l) => h('li', {}, l))),
    );
  } else if (t.closed) {
    const doc = ticketCauses(t);
    const cause = doc.causes?.find((x) => x.id === t.causeId);
    el.append(
      h('h4', {}, 'Abschluss'),
      h(
        'div',
        { class: 'tk-invoice' },
        h('div', {}, h('span', {}, 'Abgeschlossen'), h('b', {}, `Tag ${t.closed.day}`)),
        h('div', {}, h('span', {}, 'Berechnet'), h('b', {}, formatMoney(t.closed.paid))),
        h('div', {}, h('span', {}, 'Frist'), h('b', {}, t.closed.onTime ? 'eingehalten' : 'überschritten')),
        cause ? h('div', {}, h('span', {}, 'Dokumentierte Ursache'), h('b', { class: t.closed.causeCorrect ? 'tk-good' : 'tk-overdue' }, `${cause.label}${t.closed.causeCorrect ? ' ✓' : ' ✕'}`)) : null,
      ),
    );
    const by = t.closedBy ? s.company.employees.find((e) => e.id === t.closedBy)?.name ?? 'ein ehemaliger Mitarbeiter' : null;
    if (by) el.append(h('div', { class: 'tk-note' }, `Bearbeitet und abgerechnet von ${by}.`));
    if (t.closed.causeCorrect === false) el.append(h('div', { class: 'tk-note' }, `Richtig wäre gewesen: ${doc.causes?.find((x) => x.id === doc.correct)?.label}.`));
  }
  // Delegation an Mitarbeiter
  if (!t.assignee && !t.solved && (t.status === 'offen' || t.status === 'in_bearbeitung') && s.company.employees.length) {
    if (t.escalated) el.append(h('div', { class: 'tk-note' }, 'Eskaliert: Ein Mitarbeiter ist an diesem Ticket gescheitert. Löse es selbst oder übergib es an jemand Erfahreneren.'));
    if (!DELEGABLE.includes(t.kind)) {
      el.append(h('div', { class: 'tk-muted' }, 'Werkstatt- und Montageaufträge erledigst du selbst vor Ort.'));
    } else {
      const avail = s.company.employees.filter(isAvailable);
      if (!avail.length) el.append(h('div', { class: 'tk-muted' }, 'Alle Mitarbeiter sind gerade beschäftigt oder auf Weiterbildung.'));
      else {
        const sel = h('select', { class: 'mg-select', 'aria-label': 'Mitarbeiter wählen' }, ...avail.map((e) => {
          const est = estimate(e, t, s);
          return h('option', { value: e.id }, `${e.name} – ca. ${(Math.round((est.minutes / 60) * 10) / 10).toLocaleString('de-DE')} Std., ${Math.round(est.chance * 100)} % Erfolg`);
        }));
        el.append(
          h('h4', {}, 'An Mitarbeiter übergeben'),
          h('div', { class: 'tk-deleg-row' }, sel, h('button', { class: 'btn', onclick: () => { const err = delegate(t.id, sel.value); ui.message = err ? { kind: 'error', text: err } : { kind: 'ok', text: 'Ticket übergeben. Der Mitarbeiter löst, dokumentiert und rechnet selbstständig ab.' }; ctx.rerender(); } }, 'Übergeben')),
        );
      }
    }
  }
  if (actions.childElementCount) el.append(actions);

  // Hilfe (3 Stufen) + Lernhinweis
  if (sc && (active || t.status === 'geloest')) {
    const level = Math.max(ui.help[t.id] ?? 0, t.helpUsed);
    const helpBox = h('div', { class: 'tk-help' });
    if (active) {
      const btn = h('button', { class: 'btn mg-small', disabled: level >= 3 }, icon('bulb', 14), level === 0 ? 'Hilfe: Hinweis' : level === 1 ? 'Ausführliche Erklärung' : level === 2 ? 'Lösungsvorschlag (−50 % XP)' : 'Alle Hilfen genutzt');
      btn.addEventListener('click', () => {
        ui.help[t.id] = Math.min(3, level + 1);
        setHelpUsed(t.id, ui.help[t.id]);
        ctx.rerender();
      });
      helpBox.append(btn);
      for (let i = 0; i < level; i++) helpBox.append(h('div', { class: `pb-help-item l${i + 1}` }, h('b', {}, ['Hinweis', 'Erklärung', 'Lösung'][i]), h('p', {}, sc.hints[i])));
    }
    if (t.status === 'geloest') helpBox.append(h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 15), `Wissen: ${sc.learn.topic}`), h('p', {}, sc.learn.text)));
    el.append(helpBox);
  }
  return el;
}
