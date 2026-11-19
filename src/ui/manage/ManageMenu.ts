import './manage.css';
import { gameStore } from '@/state/gameStore';
import { formatClock, formatMoney, weekday } from '@/core/format';
import { clear, h, icon , keepScroll } from '../dom';
import { VIEWS, type Section, type ViewCtx } from './views';
import { KNOWLEDGE } from '@/data/knowledge';
import { newShopUi } from './wholesaleView';

const NAV: { id: Section; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'level' },
  { id: 'orders', label: 'Aufträge', icon: 'target' },
  { id: 'customers', label: 'Kunden', icon: 'star' },
  { id: 'employees', label: 'Mitarbeiter', icon: 'building' },
  { id: 'finance', label: 'Finanzen', icon: 'euro' },
  { id: 'inventory', label: 'Inventar', icon: 'note' },
  { id: 'wholesale', label: 'Großhandel', icon: 'cart' },
  { id: 'lab', label: 'IT-Labor', icon: 'terminal' },
  { id: 'knowledge', label: 'Wissensdatenbank', icon: 'book' },
  { id: 'development', label: 'Firmenentwicklung', icon: 'bulb' },
  { id: 'stats', label: 'Statistik & Erfolge', icon: 'star' },
  { id: 'settings', label: 'Einstellungen', icon: 'info' },
];

/** Bereiche, die sich bei Zustandsänderungen automatisch aktualisieren */
const LIVE: Section[] = ['dashboard', 'finance', 'inventory', 'lab', 'development', 'employees', 'orders', 'stats', 'wholesale'];

export type ManageActions = Omit<ViewCtx, 's' | 'go' | 'ui' | 'staffUi' | 'shopUi' | 'rerender'> & { onClose(): void };

/**
 * Firmenmenü (Taste Tab): Dashboard und Unternehmensverwaltung.
 * Öffnet als großes Fenster über der Welt; die Spielzeit läuft weiter.
 */
export class ManageMenu {
  private readonly overlay: HTMLDivElement;
  private readonly content: HTMLDivElement;
  private readonly nav: HTMLElement;
  private readonly status = h('div', { class: 'mg-status' });
  private section: Section = 'dashboard';
  private readonly ui = { customer: '', finCategory: 'all', article: '' };
  private readonly staffUi = { confirm: '', loanAmount: 5000, loanMonths: 12, training: {} as Record<string, string> };
  private readonly shopUi = newShopUi();
  private unsub: (() => void) | null = null;
  private lastKey = '';
  private pending = 0;

  constructor(parent: HTMLElement, private readonly actions: ManageActions) {
    this.nav = h('nav', { class: 'mg-nav', 'aria-label': 'Firmenmenü' });
    for (const n of NAV) {
      const btn = h('button', { class: 'mg-nav-btn', onclick: () => this.go(n.id) }, icon(n.icon, 16), h('span', {}, n.label));
      btn.dataset.id = n.id;
      this.nav.append(btn);
    }
    this.content = h('div', { class: 'mg-content' });
    const side = h(
      'aside',
      { class: 'mg-side' },
      h('div', { class: 'mg-brand' }, h('div', { class: 'logo' }, 'N'), h('div', {}, h('b', {}, 'Nexus IT'), h('div', { class: 'mg-muted' }, 'Unternehmensverwaltung'))),
      this.nav,
      this.status,
    );
    const close = h('button', { class: 'icon-btn mg-close', title: 'Schließen (Tab / ESC)', 'aria-label': 'Schließen', onclick: () => this.close() }, icon('close', 18));
    const win = h('div', { class: 'mg-window', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Firmenmenü' }, side, this.content, close);
    this.overlay = h('div', { class: 'overlay mg-overlay hidden' }, win);
    this.overlay.addEventListener('mousedown', (e) => {
      if (e.target === this.overlay) this.close();
    });
    parent.append(this.overlay);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(section: Section = this.section): void {
    this.overlay.classList.remove('hidden');
    window.clearTimeout(this.pending);
    this.pending = 0;
    this.unsub?.();
    this.unsub = gameStore.subscribe(() => this.scheduleLive());
    this.go(section);
  }

  close(): void {
    if (!this.isOpen) return;
    this.overlay.classList.add('hidden');
    this.unsub?.();
    this.unsub = null;
    window.clearTimeout(this.pending);
    this.pending = 0;
    this.actions.onClose();
  }

  go(section: Section): void {
    this.section = section;
    this.nav.querySelectorAll<HTMLButtonElement>('.mg-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.id === section));
    this.render(true);
  }

  private scheduleLive(): void {
    this.renderStatus();
    if (!LIVE.includes(this.section)) return;
    const key = this.liveKey();
    if (key === this.lastKey || this.pending) return;
    this.pending = window.setTimeout(() => {
      this.pending = 0;
      if (this.isOpen) this.render(false);
    }, 250);
  }

  /** Nur bei relevanten Änderungen neu zeichnen (nicht bei jeder Spielminute) */
  private liveKey(): string {
    const s = gameStore.getState();
    const coarseTime = this.section === 'dashboard' ? Math.floor(s.time.minute / 10) : s.time.day;
    return [
      this.section, s.company.money, s.company.reputation, s.company.xp, s.company.level, s.time.day, coarseTime,
      s.company.transactions.length, s.upgrades.length, s.tickets.map((t) => t.status + t.solved + t.helpUsed).join(''), JSON.stringify(s.inventory), s.spawnedItems.length,
      s.completedMissions.length, s.progress.flags.length, s.progress.inspected.length, Object.keys(s.items).length, s.builtPcs.length,
      s.company.employees.map((e) => `${e.id}${e.task?.ticketId ?? ''}${e.training?.id ?? ''}${Math.round(e.morale)}${e.salaryPerMonth}${e.duty}${e.autoAssign}${e.leavingDay ?? ''}${e.lastTalkDay ?? ''}`).join(','),
      s.staff.candidates.map((x) => x.id + x.interviewed).join(','),
      s.wholesale.offersDay, s.wholesale.offers.map((o) => o.stock).join(''), s.wholesale.orders.map((o) => o.lines.filter((l) => l.deliveredAt !== undefined).length).join(','), s.economy.loans.map((l) => l.remaining).join(','), s.economy.contracts.length, s.economy.reports.length, s.economy.hourlyRate,
    ].join('|');
  }

  private render(resetScroll: boolean): void {
    const s = gameStore.getState();
    const ctx: ViewCtx = {
      ...this.actions,
      s,
      go: (sec) => this.go(sec),
      ui: this.ui,
      staffUi: this.staffUi,
      shopUi: this.shopUi,
      rerender: () => this.render(false),
    };
    const draw = () => {
      clear(this.content);
      try {
        this.content.append(VIEWS[this.section](ctx));
      } catch (err) {
        console.error('[ManageMenu] Fehler beim Zeichnen', err);
        this.content.append(h('div', { class: 'mg-empty' }, 'Dieser Bereich konnte nicht angezeigt werden.'));
      }
    };
    // Neuer Bereich: oben beginnen. Aktualisierung: alle Scrollpositionen (auch verschachtelte Listen) behalten
    if (resetScroll) {
      draw();
      this.content.scrollTop = 0;
    } else keepScroll(this.content, draw);
    this.lastKey = this.liveKey();
    this.renderStatus();
    if (this.section === 'knowledge') {
      const id = this.ui.article || KNOWLEDGE[0].id;
      if (!s.progress.inspected.includes(`kb:${id}`)) gameStore.getState().trackInspect(`kb:${id}`);
    }
  }

  private renderStatus(): void {
    const s = gameStore.getState();
    clear(this.status);
    this.status.append(
      h('div', { class: 'mg-status-time' }, formatClock(s.time.minute)),
      h('div', { class: 'mg-muted' }, `${weekday(s.time.day)} · Tag ${s.time.day}`),
      h('div', { class: 'mg-status-money' }, formatMoney(s.company.money)),
      h('div', { class: 'mg-muted mg-hint' }, h('kbd', {}, 'Tab'), ' schließt'),
    );
  }
}
