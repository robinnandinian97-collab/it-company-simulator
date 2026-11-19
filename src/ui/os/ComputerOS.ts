import './os.css';
import { gameStore } from '@/state/gameStore';
import { formatClock, weekday } from '@/core/format';
import { notify, sound } from '@/core/events';
import { clear, h, icon } from '../dom';
import { APPS, type OsApp } from './apps';

interface OsWindow {
  app: OsApp;
  el: HTMLDivElement;
  cleanup?: () => void;
  taskBtn: HTMLButtonElement;
}

/**
 * „NexOS“ – das Betriebssystem des Arbeitsplatz-PCs. Fenster-Manager mit
 * verschiebbaren Fenstern, Taskleiste, Desktop-Symbolen und Anmeldebildschirm.
 */
export class ComputerOS {
  private readonly overlay: HTMLDivElement;
  private readonly screen: HTMLDivElement;
  private readonly desktop: HTMLDivElement;
  private readonly windowsLayer: HTMLDivElement;
  private readonly taskApps: HTMLDivElement;
  private readonly clock = h('div', { class: 'os-clock' });
  private readonly icons = new Map<string, HTMLSpanElement>();
  private windows = new Map<string, OsWindow>();
  private z = 10;
  private loggedIn = false;
  private onExit: (() => void) | null = null;
  private unsub: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.windowsLayer = h('div', { class: 'os-windows' });
    this.desktop = h('div', { class: 'os-desktop' });
    this.taskApps = h('div', { class: 'os-task-apps' });
    const taskbar = h(
      'div',
      { class: 'os-taskbar' },
      h('div', { class: 'os-start', title: 'NexOS' }, 'N'),
      this.taskApps,
      this.clock,
      h('button', { class: 'os-power', title: 'Abmelden (ESC)', onclick: () => this.close() }, icon('power', 16), h('span', {}, 'Abmelden')),
    );
    this.screen = h('div', { class: 'os-screen' }, this.desktop, this.windowsLayer, taskbar);
    this.overlay = h('div', { class: 'overlay os-overlay hidden' }, h('div', { class: 'os-bezel' }, this.screen, h('div', { class: 'os-brand' }, 'NEXUS')));
    parent.append(this.overlay);

    for (const app of APPS) {
      const badge = h('span', { class: 'badge hidden' });
      this.icons.set(app.id, badge);
      this.desktop.append(
        h('button', { class: 'os-icon', ondblclick: () => this.openApp(app.id), onclick: (e: Event) => this.selectIcon(e.currentTarget as HTMLElement) },
          h('div', { class: 'ic' }, icon(app.icon, 26), badge),
          h('div', { class: 'lbl' }, app.title),
        ),
      );
    }
    this.desktop.append(h('div', { class: 'os-hint' }, 'Doppelklick öffnet eine App · ESC meldet ab'));
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(onExit: () => void): void {
    this.onExit = onExit;
    this.overlay.classList.remove('hidden');
    this.unsub = gameStore.subscribe(() => this.refresh());
    this.refresh();
    if (!this.loggedIn) this.showLogin();
  }

  close(): void {
    if (!this.isOpen) return;
    // Fenster bleiben geöffnet (wie bei einer gesperrten Sitzung), Cleanup nur bei Schließen
    this.overlay.classList.add('hidden');
    this.unsub?.();
    this.unsub = null;
    const cb = this.onExit;
    this.onExit = null;
    cb?.();
  }

  /** Beim neuen Spiel / Laden alles zurücksetzen */
  reset(): void {
    for (const id of [...this.windows.keys()]) this.closeApp(id);
    this.loggedIn = false;
  }

  private showLogin(): void {
    const s = gameStore.getState();
    const login = h(
      'div',
      { class: 'os-login' },
      h('div', { class: 'avatar' }, 'C'),
      h('div', { class: 'user' }, 'Chef'),
      h('div', { class: 'domain' }, 'NEXUS\\chef · WS-01'),
      h('button', { class: 'btn primary', onclick: () => doLogin() }, 'Anmelden'),
      h('div', { class: 'small' }, `${weekday(s.time.day)}, ${formatClock(s.time.minute)} Uhr`),
    );
    const doLogin = () => {
      login.classList.add('out');
      window.setTimeout(() => login.remove(), 250);
      this.loggedIn = true;
      sound('startup');
      gameStore.getState().setFlag('login');
      const unread = APPS[0].badge?.() ?? 0;
      if (unread > 0) notify(`Sie haben ${unread} ungelesene Nachrichten.`, 'info', 'NexOS');
    };
    this.screen.append(login);
    (login.querySelector('button') as HTMLButtonElement).focus();
  }

  private selectIcon(el: HTMLElement): void {
    this.desktop.querySelectorAll('.os-icon').forEach((i) => i.classList.toggle('selected', i === el));
  }

  openApp(id: string): void {
    const existing = this.windows.get(id);
    if (existing) {
      existing.el.classList.remove('minimized');
      this.focus(existing);
      return;
    }
    const app = APPS.find((a) => a.id === id);
    if (!app) return;
    sound('click');

    const content = h('div', { class: 'os-win-content' });
    const title = h(
      'div',
      { class: 'os-win-title' },
      h('span', { class: 'ti' }, icon(app.icon, 14)),
      h('span', { class: 'tt' }, app.title),
      h('button', { class: 'os-win-btn', title: 'Minimieren', onclick: () => el.classList.add('minimized') }, '—'),
      h('button', { class: 'os-win-btn close', title: 'Schließen', onclick: () => this.closeApp(id) }, icon('close', 13)),
    );
    const el = h('div', { class: 'os-window' }, title, content);
    const bounds = this.windowsLayer.getBoundingClientRect();
    const w = Math.min(app.width, bounds.width - 40);
    const hgt = Math.min(app.height, bounds.height - 40);
    const offset = (this.windows.size % 5) * 28;
    el.style.width = `${w}px`;
    el.style.height = `${hgt}px`;
    el.style.left = `${Math.max(10, (bounds.width - w) / 2 - 60 + offset)}px`;
    el.style.top = `${Math.max(10, (bounds.height - hgt) / 2 - 30 + offset)}px`;
    this.windowsLayer.append(el);

    const taskBtn = h('button', { class: 'os-task-btn', onclick: () => {
      if (el.classList.contains('minimized')) el.classList.remove('minimized');
      this.focus(win);
    } }, icon(app.icon, 15), h('span', {}, app.title));
    this.taskApps.append(taskBtn);

    const win: OsWindow = { app, el, taskBtn };
    this.windows.set(id, win);
    el.addEventListener('mousedown', () => this.focus(win));
    this.makeDraggable(el, title);
    const cleanup = app.render(content, { close: () => this.closeApp(id), open: (appId) => this.openApp(appId) });
    if (cleanup) win.cleanup = cleanup;
    this.focus(win);
  }

  private closeApp(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    try {
      win.cleanup?.();
    } catch (err) {
      console.error('[NexOS] Fehler beim Schließen', err);
    }
    win.el.remove();
    win.taskBtn.remove();
    this.windows.delete(id);
  }

  private focus(win: OsWindow): void {
    win.el.style.zIndex = String(++this.z);
    this.windows.forEach((w) => {
      w.el.classList.toggle('focused', w === win);
      w.taskBtn.classList.toggle('active', w === win);
    });
  }

  private makeDraggable(el: HTMLElement, handle: HTMLElement): void {
    handle.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const startX = e.clientX;
      const startY = e.clientY;
      const left = el.offsetLeft;
      const top = el.offsetTop;
      const layer = this.windowsLayer.getBoundingClientRect();
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const nx = Math.min(Math.max(-el.offsetWidth + 80, left + ev.clientX - startX), layer.width - 80);
        const ny = Math.min(Math.max(0, top + ev.clientY - startY), layer.height - 30);
        el.style.left = `${nx}px`;
        el.style.top = `${ny}px`;
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  }

  private refresh(): void {
    const s = gameStore.getState();
    clear(this.clock);
    this.clock.append(h('div', {}, formatClock(s.time.minute)), h('div', { class: 'd' }, `Tag ${s.time.day}`));
    for (const app of APPS) {
      const badge = this.icons.get(app.id);
      const n = app.badge?.() ?? 0;
      if (badge) {
        badge.textContent = String(n);
        badge.classList.toggle('hidden', n === 0);
      }
    }
  }
}
