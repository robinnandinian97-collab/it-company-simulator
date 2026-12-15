import { gameStore, xpForLevel } from '@/state/gameStore';
import { MAILS, type Mail } from '@/data/mails';
import { KNOWLEDGE } from '@/data/knowledge';
import { formatClock, formatMoney, formatPlayTime, weekday } from '@/core/format';
import { MISSIONS } from '@/systems/missions/missions';
import { clear, h, icon , keepScroll } from '../dom';
import { runCommand, type TerminalIO } from './terminal';
import { remoteApp, ticketsApp } from './ticketApps';
import { bus } from '@/core/events';
import { alerts } from '@/systems/server/logic';

/** Eine App im NexOS. render() liefert optional eine Aufräumfunktion zurück. */
export interface OsApp {
  id: string;
  title: string;
  icon: string;
  width: number;
  height: number;
  render(container: HTMLElement, ctx: { close: () => void; open?: (appId: string) => void }): void | (() => void);
  badge?(): number;
}

import { dataApp } from './dataApp';
// ---------------------------------------------------------------- Mail
/** Feste Mails (data/mails) und dynamische Mails (z. B. Lieferungen), neueste zuerst */
const allMails = (): Mail[] => {
  const order = (m: Mail) => m.day * 1440 + (Number(m.time.slice(0, 2)) * 60 + Number(m.time.slice(3, 5)));
  return [...MAILS.map((m, i) => ({ m, k: order(m) + i / 100 })), ...gameStore.getState().inbox.map((m, i) => ({ m, k: order(m) + 0.5 + i / 1000 }))].sort((a, b) => b.k - a.k).map((x) => x.m);
};

const mailApp: OsApp = {
  id: 'mail',
  title: 'Posteingang',
  icon: 'mail',
  width: 760,
  height: 470,
  badge: () => allMails().filter((m) => !gameStore.getState().readMails.includes(m.id)).length,
  render(root) {
    const list = h('div', { class: 'mail-list' });
    const view = h('div', { class: 'mail-view' }, h('div', { class: 'empty' }, icon('mail', 32), h('div', {}, 'Wähle eine Nachricht aus.')));
    root.append(h('div', { class: 'mail' }, list, view));
    let selected: string | null = null;

    const renderList = () => keepScroll(list, () => {
      clear(list);
      const read = gameStore.getState().readMails;
      for (const m of allMails()) {
        const unread = !read.includes(m.id);
        list.append(
          h(
            'button',
            { class: `mail-item ${unread ? 'unread' : ''} ${selected === m.id ? 'active' : ''}`, onclick: () => open(m.id) },
            h('div', { class: 'from' }, m.from.replace(/<.*>/, '').trim()),
            h('div', { class: 'subject' }, m.subject),
            h('div', { class: 'meta' }, `Tag ${m.day}, ${m.time}`),
          ),
        );
      }
    });
    const open = (id: string) => {
      const m = allMails().find((x) => x.id === id);
      if (!m) return;
      selected = id;
      gameStore.getState().markMailRead(id);
      clear(view);
      view.append(
        h('h3', {}, m.subject),
        h('div', { class: 'mail-meta' }, h('div', {}, h('b', {}, 'Von: '), m.from), h('div', {}, h('b', {}, 'An: '), 'chef@nexus.local'), h('div', {}, `Tag ${m.day}, ${m.time} Uhr`)),
        h('div', { class: 'mail-body' }, ...m.body.map((p) => h('p', {}, p))),
      );
      renderList();
    };
    renderList();
    // Neue Mails (z. B. Lieferbenachrichtigungen) erscheinen auch bei geöffnetem Fenster
    return gameStore.subscribe((st, prev) => {
      if (st.inbox !== prev.inbox) renderList();
    });
  },
};

// ---------------------------------------------------------------- Terminal
const terminalApp: OsApp = {
  id: 'terminal',
  title: 'Terminal',
  icon: 'terminal',
  width: 720,
  height: 440,
  render(root, ctx) {
    const out = h('div', { class: 'term-out' });
    const input = h('input', { class: 'term-input', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Befehlseingabe' });
    const promptLabel = h('span', { class: 'term-prompt' }, 'C:\\Users\\chef> ');
    const line = h('div', { class: 'term-line' }, promptLabel, input);
    const term = h('div', { class: 'terminal' }, out, line);
    root.append(term);

    let busy = false;
    let abort = false;
    let disposed = false;
    const history: string[] = [];
    let hIdx = -1;

    const io: TerminalIO = {
      print(text, cls) {
        out.append(h('div', { class: `tl ${cls ?? ''}` }, text || '\u00a0'));
        while (out.childElementCount > 400) out.firstElementChild?.remove();
        term.scrollTop = term.scrollHeight;
      },
      clear: () => clear(out),
      sleep: (ms) =>
        new Promise((resolve) => {
          window.setTimeout(() => resolve(!abort && !disposed), ms);
        }),
      close: () => ctx.close(),
    };

    io.print('NexOS Terminal [Version 11.0.26100]');
    io.print('Geben Sie "help" ein, um alle Befehle anzuzeigen.', 'dim');
    io.print('');

    input.addEventListener('keydown', async (e) => {
      e.stopPropagation();
      if (e.key === 'c' && e.ctrlKey && busy) {
        abort = true;
        return;
      }
      if (e.key === 'ArrowUp' && history.length) {
        hIdx = Math.min(history.length - 1, hIdx + 1);
        input.value = history[history.length - 1 - hIdx];
        e.preventDefault();
      } else if (e.key === 'ArrowDown') {
        hIdx = Math.max(-1, hIdx - 1);
        input.value = hIdx >= 0 ? history[history.length - 1 - hIdx] : '';
        e.preventDefault();
      } else if (e.key === 'Enter' && !busy) {
        const cmd = input.value;
        input.value = '';
        hIdx = -1;
        io.print(`C:\\Users\\chef> ${cmd}`, 'cmd');
        if (cmd.trim()) history.push(cmd);
        busy = true;
        abort = false;
        line.classList.add('busy');
        await runCommand(cmd, io);
        busy = false;
        line.classList.remove('busy');
        if (!disposed) {
          io.print('');
          input.focus();
        }
      }
    });
    term.addEventListener('mouseup', () => {
      if (!window.getSelection()?.toString()) input.focus();
    });
    window.setTimeout(() => input.focus(), 30);
    return () => {
      disposed = true;
    };
  },
};

// ---------------------------------------------------------------- Firma
const companyApp: OsApp = {
  id: 'company',
  title: 'Firmenübersicht',
  icon: 'building',
  width: 700,
  height: 480,
  render(root) {
    const body = h('div', { class: 'company' });
    root.append(body);
    const draw = () => keepScroll(body, () => {
      const s = gameStore.getState();
      const c = s.company;
      clear(body);
      const card = (label: string, value: string, sub?: string) =>
        h('div', { class: 'kpi' }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), sub ? h('div', { class: 's' }, sub) : null);
      const done = MISSIONS.filter((m) => s.completedMissions.includes(m.id)).length;
      body.append(
        h('div', { class: 'company-head' }, h('div', { class: 'logo' }, 'N'), h('div', {}, h('h3', {}, c.name), h('div', { class: 'muted' }, `Gegründet an Tag 1 · heute ${weekday(s.time.day)}, Tag ${s.time.day}, ${formatClock(s.time.minute)} Uhr`))),
        h(
          'div',
          { class: 'kpis' },
          card('Firmenkapital', formatMoney(c.money)),
          card('Reputation', `${c.reputation} / 100`),
          card('Unternehmensstufe', String(c.level), `${c.xp} / ${xpForLevel(c.level)} XP`),
          card('Mitarbeiter', String(c.employees.length), '4 Arbeitsplätze frei'),
          card('Einstiegsziele', `${done} / ${MISSIONS.length}`),
          card('Spielzeit', formatPlayTime(s.playTimeSec)),
        ),
        h('h4', {}, 'Monatliche Fixkosten (Planung)'),
        h(
          'div',
          { class: 'table' },
          ...[
            ['Miete Büro & Werkstatt', 1200],
            ['Strom (geschätzt, inkl. Serverraum)', 240],
            ['Internet & Telefonie', 69],
            ['Versicherungen', 85],
          ].map(([l, v]) => h('div', { class: 'tr' }, h('span', {}, String(l)), h('span', { class: 'neg' }, formatMoney(-Number(v))))),
          h('div', { class: 'tr total' }, h('span', {}, 'Summe'), h('span', { class: 'neg' }, formatMoney(-1594))),
        ),
        h('h4', {}, 'Letzte Buchungen'),
        h(
          'div',
          { class: 'table' },
          ...c.transactions.slice(0, 6).map((t) =>
            h('div', { class: 'tr' }, h('span', {}, `Tag ${t.day}, ${formatClock(t.minute)} · ${t.label}`), h('span', { class: t.amount < 0 ? 'neg' : 'pos' }, formatMoney(t.amount))),
          ),
        ),
      );
    });
    draw();
    let lastKey = '';
    const unsub = gameStore.subscribe((s) => {
      const key = `${s.company.money}|${s.company.xp}|${s.company.reputation}|${s.time.minute}|${s.completedMissions.length}`;
      if (key !== lastKey) {
        lastKey = key;
        draw();
      }
    });
    return unsub;
  },
};

// ---------------------------------------------------------------- Wissen
const knowledgeApp: OsApp = {
  id: 'knowledge',
  title: 'Wissensdatenbank',
  icon: 'book',
  width: 780,
  height: 500,
  render(root) {
    const nav = h('div', { class: 'kb-nav' });
    const article = h('div', { class: 'kb-article' });
    root.append(h('div', { class: 'kb' }, nav, article));
    const show = (id: string) => {
      const a = KNOWLEDGE.find((k) => k.id === id);
      if (!a) return;
      gameStore.getState().trackInspect(`kb:${id}`);
      nav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.id === id));
      clear(article);
      article.append(
        h('span', { class: 'tag' }, a.category),
        h('h3', {}, a.title),
        h('p', { class: 'muted' }, a.summary),
        ...a.sections.flatMap((s) => [h('h4', {}, s.heading), h('p', {}, s.text)]),
      );
      article.scrollTop = 0;
    };
    for (const a of KNOWLEDGE) {
      const b = h('button', { class: 'kb-link', onclick: () => show(a.id) }, h('div', { class: 't' }, a.title), h('div', { class: 'c' }, a.category));
      b.dataset.id = a.id;
      nav.append(b);
    }
    show(KNOWLEDGE[0].id);
  },
};

// ---------------------------------------------------------------- Notizen
const notesApp: OsApp = {
  id: 'notes',
  title: 'Notizen',
  icon: 'note',
  width: 520,
  height: 400,
  render(root) {
    const ta = h('textarea', { class: 'notes', placeholder: 'Notizen werden automatisch gespeichert …', spellcheck: 'false' });
    ta.value = gameStore.getState().notes;
    let timer = 0;
    ta.addEventListener('input', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => gameStore.getState().setNotes(ta.value), 300);
    });
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    root.append(ta);
    window.setTimeout(() => ta.focus(), 30);
    return () => {
      window.clearTimeout(timer);
      gameStore.getState().setNotes(ta.value);
    };
  },
};

// ---------------------------------------------------------------- Serververwaltung
const serverApp: OsApp = {
  id: 'servers',
  title: 'Serververwaltung',
  icon: 'server',
  width: 560,
  height: 400,
  badge: () => {
    const own = gameStore.getState().srv.own;
    return own ? alerts(own).filter((a) => a.severity === 'kritisch').length : 0;
  },
  render(root) {
    const box = h('div', { class: 'os-pad', style: 'padding:18px;display:flex;flex-direction:column;gap:12px;overflow:auto;height:100%' });
    root.append(box);
    const draw = () => keepScroll(box, () => {
      clear(box);
      const s = gameStore.getState();
      const own = s.srv.own;
      const al = own ? alerts(own) : [];
      const crit = al.filter((a) => a.severity === 'kritisch').length;
      const open = (mode?: 'exercise' | 'own' | 'project') => bus.emit('ui:open-server', { mode });
      box.append(
        h('div', {}, h('h3', { style: 'margin:0 0 4px' }, 'Server-Manager'), h('div', { style: 'color:var(--muted);font-size:13px' }, 'Active Directory, DNS, DHCP, Freigaben, Gruppenrichtlinien, Hyper-V, Datensicherung, Monitoring und Linux-Konsole.')),
        h('div', { style: `padding:10px 12px;border-radius:8px;background:var(--panel-3);font-size:13px;${crit ? 'color:#ff9b95' : ''}` }, own ? (al.length ? `Eigene Server: ${crit} kritische Alarme, ${al.length - crit} weitere Meldungen.` : 'Eigene Server: alle Systeme in Ordnung.') : 'Eigene Server werden beim ersten Öffnen eingerichtet.'),
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' },
          h('button', { class: 'btn primary', onclick: () => open('own') }, 'Eigene Server verwalten'),
          h('button', { class: 'btn', onclick: () => open('exercise') }, `Übungen (${s.srv.done.length}/10)`),
          s.srv.project ? h('button', { class: 'btn', onclick: () => open('project') }, 'Kundenauftrag öffnen') : null,
        ),
        h('div', { style: 'color:var(--muted);font-size:12px' }, 'Tipp: Im Serverraum öffnet die Monitoring-Konsole (E) denselben Server-Manager.'),
      );
    });
    draw();
    return gameStore.subscribe((s, prev) => {
      if (s.srv !== prev.srv) draw();
    });
  },
};

export const APPS: OsApp[] = [mailApp, ticketsApp, remoteApp, terminalApp, serverApp, companyApp, knowledgeApp, notesApp, dataApp];
