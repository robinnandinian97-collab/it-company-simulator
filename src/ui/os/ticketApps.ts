import { gameStore } from '@/state/gameStore';
import { customerOf, updateRemote } from '@/systems/tickets/tickets';
import { runRemoteCommand } from '@/systems/tickets/remoteShell';
import { clear, h, icon , keepScroll } from '../dom';
import { newTicketUiState, ticketBoard } from '../tickets/ticketView';
import type { OsApp } from './apps';

/** Ticket, mit dem sich die Fernwartungs-App beim nächsten Öffnen verbinden soll */
let pendingRemote: string | null = null;
const ticketUi = newTicketUiState();

/** NexOS-App „Tickets“ – Helpdesk */
export const ticketsApp: OsApp = {
  id: 'tickets',
  title: 'Tickets',
  icon: 'target',
  width: 900,
  height: 560,
  badge: () => gameStore.getState().tickets.filter((t) => t.status === 'offen').length,
  render(root, ctx) {
    const box = h('div', { style: 'height:100%;min-height:0;display:flex' });
    root.append(box);
    const draw = () => keepScroll(box, () => {
      clear(box);
      const board = ticketBoard({
        where: 'os',
        ui: ticketUi,
        rerender: draw,
        openRemote: (id) => {
          pendingRemote = id;
          ctx.open?.('remote');
        },
      });
      board.style.flex = '1';
      box.append(board);
    });
    draw();
    let key = '';
    const unsub = gameStore.subscribe((s) => {
      const k = s.tickets.map((t) => `${t.id}${t.status}${t.solved}${t.helpUsed}${t.remote?.connected}${t.remote?.analyzed}`).join('|') + Math.floor(s.time.minute / 5);
      if (k !== key) {
        key = k;
        draw();
      }
    });
    return unsub;
  },
};

/** NexOS-App „Fernwartung“ – Terminal auf dem Kundensystem */
export const remoteApp: OsApp = {
  id: 'remote',
  title: 'Fernwartung',
  icon: 'terminal',
  width: 860,
  height: 520,
  render(root, ctx) {
    const side = h('div', { class: 'rm-side' });
    const out = h('div', { class: 'term-out' });
    const input = h('input', { class: 'term-input', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Befehl auf dem Kundensystem' });
    const prompt = h('span', { class: 'term-prompt' }, '');
    const line = h('div', { class: 'term-line' }, prompt, input);
    const term = h('div', { class: 'terminal' }, out, line);
    const status = h('div', { class: 'rm-status' });
    root.append(h('div', { class: 'rm' }, side, h('div', { class: 'rm-main' }, status, term)));

    let current: string | null = null;
    let busy = false;
    let disposed = false;
    const history: string[] = [];
    let hIdx = -1;

    const print = (text: string, cls?: string) => {
      out.append(h('div', { class: `tl ${cls ?? ''}` }, text || '\u00a0'));
      while (out.childElementCount > 400) out.firstElementChild?.remove();
      term.scrollTop = term.scrollHeight;
    };
    const ticket = () => gameStore.getState().tickets.find((t) => t.id === current);

    const drawSide = () => {
      clear(side);
      side.append(h('div', { class: 'rm-title' }, 'Aktive Fernwartungsfälle'));
      const list = gameStore.getState().tickets.filter((t) => t.kind === 'remote' && t.status === 'in_bearbeitung');
      if (!list.length) side.append(h('div', { class: 'tk-empty' }, 'Keine angenommenen Fernwartungs-Tickets. Nimm in der Ticket-App einen Auftrag an.'));
      for (const t of list) {
        side.append(
          h(
            'button',
            { class: `rm-item ${t.id === current ? 'active' : ''}`, onclick: () => connect(t.id) },
            h('b', {}, `${t.number} ${t.solved ? '✓' : ''}`),
            h('div', {}, customerOf(t).name),
            h('div', { class: 'tk-muted' }, `${t.remote?.host} · ${t.title}`),
          ),
        );
      }
    };
    const drawStatus = () => {
      clear(status);
      const t = ticket();
      if (!t) {
        status.append(h('span', { class: 'tk-muted' }, 'Nicht verbunden'));
        line.style.visibility = 'hidden';
        return;
      }
      line.style.visibility = '';
      status.append(icon('terminal', 14), h('b', {}, `${t.remote!.host}.${t.remote!.domain}`), h('span', { class: 'tk-muted' }, ` · ${customerOf(t).name} · ${t.number}`));
      if (t.solved) status.append(h('span', { class: 'tk-pill ok', style: 'margin-left:auto' }, 'Problem behoben'));
    };

    const connect = (id: string) => {
      const t = gameStore.getState().tickets.find((x) => x.id === id);
      if (!t?.remote) return;
      current = id;
      clear(out);
      const r = t.remote;
      if (!r.connected) updateRemote(id, { ...r, connected: true });
      print(`Fernwartungssitzung wird aufgebaut … verbunden mit ${r.host} (${customerOf(t).name})`, 'ok');
      print(`Angemeldet als ${r.domain.split('.')[0]}\\${r.user}. Der Kunde hat der Sitzung zugestimmt.`, 'dim');
      print('Tipp: "help" zeigt alle verfügbaren Befehle.', 'dim');
      print('');
      prompt.textContent = r.host.startsWith('DC') ? 'PS C:\\Users\\Administrator> ' : `C:\\Users\\${r.user}> `;
      drawSide();
      drawStatus();
      window.setTimeout(() => input.focus(), 30);
    };

    const sleep = (ms: number) => new Promise((res) => window.setTimeout(res, ms));
    input.addEventListener('keydown', async (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowUp' && history.length) {
        hIdx = Math.min(history.length - 1, hIdx + 1);
        input.value = history[history.length - 1 - hIdx];
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowDown') {
        hIdx = Math.max(-1, hIdx - 1);
        input.value = hIdx >= 0 ? history[history.length - 1 - hIdx] : '';
        e.preventDefault();
        return;
      }
      if (e.key !== 'Enter' || busy) return;
      const t = ticket();
      if (!t?.remote) return;
      const cmd = input.value;
      input.value = '';
      hIdx = -1;
      print(`${prompt.textContent}${cmd}`, 'cmd');
      if (cmd.trim()) history.push(cmd);
      if (cmd.trim().toLowerCase() === 'cls') {
        clear(out);
        return;
      }
      busy = true;
      line.classList.add('busy');
      const wasSolved = t.solved;
      const res = runRemoteCommand(cmd, t.remote);
      updateRemote(t.id, res.state);
      for (const l of res.lines) {
        if (l.delay) await sleep(l.delay);
        if (disposed) return;
        print(l.text, l.cls);
      }
      const after = ticket();
      if (after?.solved && !wasSolved) {
        print('');
        print('✓ Der Kunde meldet: „Jetzt funktioniert es wieder!“ – Dokumentiere die Ursache im Ticket und schließe es ab.', 'ok');
      }
      busy = false;
      line.classList.remove('busy');
      print('');
      if (res.disconnect) {
        current = null;
        drawStatus();
        drawSide();
      }
      drawStatus();
      input.focus();
    });
    term.addEventListener('mouseup', () => {
      if (!window.getSelection()?.toString()) input.focus();
    });

    drawSide();
    drawStatus();
    if (pendingRemote) {
      const id = pendingRemote;
      pendingRemote = null;
      connect(id);
    }
    // Wird die App erneut „geöffnet“ (bereits offen), Anfrage nachträglich übernehmen
    const unsub = gameStore.subscribe(() => {
      if (pendingRemote && !disposed) {
        const id = pendingRemote;
        pendingRemote = null;
        connect(id);
      }
    });
    void ctx;
    return () => {
      disposed = true;
      unsub();
    };
  },
};

/** Für den Fall, dass die Fernwartungs-App schon offen ist */
export function requestRemote(id: string): void {
  pendingRemote = id;
}
