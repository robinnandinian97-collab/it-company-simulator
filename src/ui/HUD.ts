import { gameStore, xpForLevel, type GameState } from '@/state/gameStore';
import { formatClock, formatMoney, weekday } from '@/core/format';
import { bus, type NotifyKind } from '@/core/events';
import { currentMission } from '@/systems/missions/missions';
import { visitorStatus } from '@/systems/reception/visitors';
import { clear, h, icon } from './dom';

export interface PromptModel {
  name?: string;
  /** Fadenkreuz hervorheben (ein Objekt ist anvisiert) */
  focus: boolean;
  actions: { key: string; label: string; disabled?: boolean; secondary?: boolean }[];
}

/**
 * Ingame-HUD: Firmenkarte, Uhr, aktuelles Ziel, Fadenkreuz, Interaktionsanzeige,
 * Raumname, Steuerungshilfe, FPS und Benachrichtigungen.
 * Liest den Zustand aus dem Store und aktualisiert nur geänderte Werte.
 */
export class HUD {
  readonly root: HTMLDivElement;
  private readonly money = h('b');
  private readonly reputation = h('b');
  private readonly level = h('b');
  private readonly xpBar = h('div');
  private readonly companyName = h('span');
  private readonly time = h('div', { class: 'time' });
  private readonly date = h('div', { class: 'date' });
  private readonly room = h('div', { class: 'room' });
  private readonly objective: HTMLDivElement;
  private readonly objTitle = h('div', { class: 'title' });
  private readonly objDesc = h('div', { class: 'desc' });
  private readonly crosshair = h('div', { class: 'crosshair' });
  /** Besucher am Empfang (wartet / an der Theke / im Wartebereich) */
  private readonly visitor: HTMLDivElement;
  private readonly visitorText = h('div', { class: 'desc' });
  private readonly prompt: HTMLDivElement;
  private readonly promptName = h('div', { class: 'target-name' });
  private readonly promptActions = h('div', { class: 'actions' });
  private readonly held: HTMLDivElement;
  private readonly heldName = h('span', { class: 'name' });
  private lastPrompt = '';
  private lastHeld: string | null = null;
  private readonly banner: HTMLDivElement;
  private readonly bannerName = h('div', { class: 'name' });
  private readonly help: HTMLDivElement;
  private readonly fps = h('div', { class: 'fps' });
  private readonly toasts = h('div', { class: 'toasts' });
  private bannerTimer = 0;
  private fpsFrames = 0;
  private last = '';

  constructor(parent: HTMLElement) {
    const stat = (iconName: string, value: HTMLElement, title: string) =>
      h('div', { class: 'hud-stat', title }, icon(iconName, 14), value);

    const company = h(
      'div',
      { class: 'hud-card hud-company' },
      h('div', { class: 'name' }, h('div', { class: 'logo' }, 'N'), this.companyName),
      h(
        'div',
        { class: 'hud-stats' },
        stat('euro', this.money, 'Firmenkapital'),
        stat('star', this.reputation, 'Reputation'),
        stat('level', this.level, 'Unternehmensstufe'),
      ),
      h('div', { class: 'hud-xp', title: 'Erfahrung bis zur nächsten Stufe' }, this.xpBar),
    );

    const clock = h('div', { class: 'hud-card hud-clock' }, this.time, this.date, this.room);

    this.objective = h(
      'div',
      { class: 'hud-card hud-objective' },
      h('div', { class: 'label' }, icon('target', 13), 'Aktuelles Ziel'),
      this.objTitle,
      this.objDesc,
    );

    this.visitor = h('div', { class: 'hud-card hud-visitor hidden' }, h('div', { class: 'label' }, icon('bell', 13), 'Besucher am Empfang'), this.visitorText);
    this.prompt = h('div', { class: 'prompt' }, this.promptName, this.promptActions);
    this.held = h('div', { class: 'held' }, h('span', { class: 'lbl' }, 'In der Hand'), this.heldName);

    this.banner = h('div', { class: 'room-banner' }, this.bannerName, h('div', { class: 'line' }));

    const key = (k: string, label: string) => h('span', {}, h('kbd', {}, k), label);
    this.help = h(
      'div',
      { class: 'hud-card hud-help' },
      key('WASD', 'Bewegen'),
      key('Shift', 'Rennen'),
      key('Leertaste', 'Springen'),
      key('E', 'Interagieren'),
      key('F', 'Untersuchen'),
      key('Q', 'Fallen lassen'),
      key('Tab', 'Firmenmenü'),
      key('I', 'Inventar'),
      key('1–5', 'Schnellzugriff'),
      key('R', 'Benutzen'),
      key('ESC', 'Pause'),
      key('H', 'Hilfe ein/aus'),
    );

    this.root = h('div', { class: 'hud hidden' }, company, clock, this.objective, this.visitor, this.crosshair, this.prompt, this.held, this.banner, this.help, this.fps);
    parent.append(this.root, this.toasts);

    bus.on('notify', ({ text, title, kind }) => this.toast(text, kind ?? 'info', title));
    bus.on('room:changed', ({ name }) => this.showRoomBanner(name));
    gameStore.subscribe((s) => this.render(s));
    this.render(gameStore.getState());
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  toggleHelp(): void {
    this.help.classList.toggle('hidden');
  }

  /** Interaktionsanzeige setzen; null blendet sie aus. Wird nur bei Änderungen neu aufgebaut. */
  setPrompt(model: PromptModel | null): void {
    const key = model ? JSON.stringify(model) : '';
    if (key === this.lastPrompt) return;
    this.lastPrompt = key;
    this.crosshair.classList.toggle('active', !!model?.focus);
    this.prompt.classList.toggle('visible', !!model && model.actions.length > 0);
    if (!model) return;
    this.promptName.textContent = model.name ?? '';
    clear(this.promptActions);
    for (const a of model.actions) {
      this.promptActions.append(h('div', { class: `action ${a.disabled ? 'disabled' : ''} ${a.secondary ? 'secondary' : ''}` }, h('kbd', {}, a.key), h('span', {}, a.label)));
    }
  }

  /** Anzeige „In der Hand“ unten mittig */
  setHeld(name: string | null): void {
    if (name === this.lastHeld) return;
    this.lastHeld = name;
    this.held.classList.toggle('visible', !!name);
    if (name) this.heldName.textContent = name;
  }

  update(dt: number, showFps: boolean, perf?: { calls: number; triangles: number }, gfx?: { effects: string; shadowMap: number; pixelRatio: number; lights: number }): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('visible');
    }
    this.fps.style.display = showFps ? '' : 'none';
    if (showFps) {
      // echte Zeit statt des begrenzten Spiel-dt, damit auch niedrige Bildraten stimmen
      const now = performance.now();
      if (!this.fpsStart) this.fpsStart = now;
      this.fpsFrames++;
      const elapsed = (now - this.fpsStart) / 1000;
      if (elapsed >= 0.5) {
        const parts = [`${Math.round(this.fpsFrames / elapsed)} FPS (${((elapsed * 1000) / this.fpsFrames).toFixed(1)} ms)`];
        if (perf) parts.push(`${perf.calls} Draw Calls`, `${(perf.triangles / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })}k Dreiecke`);
        if (gfx) parts.push(`Effekte: ${gfx.effects}`, `Schatten ${gfx.shadowMap || 'aus'}`, `Lichter ${gfx.lights}`, `Auflösung ×${gfx.pixelRatio}`);
        this.fps.textContent = parts.join(' · ');
        this.fpsFrames = 0;
        this.fpsStart = now;
      }
    } else this.fpsStart = 0;
  }
  private fpsStart = 0;

  toast(text: string, kind: NotifyKind = 'info', title?: string): void {
    const iconName = kind === 'success' ? 'check' : kind === 'warning' || kind === 'error' ? 'warn' : 'info';
    const el = h(
      'div',
      { class: `toast ${kind}` },
      h('div', { class: 't-icon' }, icon(iconName, 16)),
      h('div', {}, title ? h('div', { class: 't-title' }, title) : null, h('div', { class: 't-text' }, text)),
    );
    this.toasts.append(el);
    while (this.toasts.children.length > 5) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 320);
    }, 4200);
  }

  private showRoomBanner(name: string): void {
    this.bannerName.textContent = name;
    this.banner.classList.add('visible');
    this.bannerTimer = 2.2;
  }

  private render(s: GameState): void {
    const mission = currentMission(s);
    const visitor = visitorStatus(s);
    const key = [
      visitor,
      s.company.name, s.company.money, s.company.reputation, s.company.level, s.company.xp,
      s.time.day, s.time.minute, s.currentRoom, mission?.id, mission?.progress?.(s),
    ].join('|');
    if (key === this.last) return;
    this.last = key;

    this.companyName.textContent = s.company.name;
    this.money.textContent = formatMoney(s.company.money);
    this.reputation.textContent = String(s.company.reputation);
    this.level.textContent = `Stufe ${s.company.level}`;
    this.xpBar.style.width = `${Math.min(100, (s.company.xp / xpForLevel(s.company.level)) * 100)}%`;
    this.time.textContent = formatClock(s.time.minute);
    this.date.textContent = `${weekday(s.time.day)} · Tag ${s.time.day}`;
    this.room.textContent = s.currentRoom;

    this.visitor.classList.toggle('hidden', !visitor);
    this.visitorText.textContent = visitor ?? '';

    if (mission) {
      this.objective.classList.remove('hidden');
      const progress = mission.progress ? ` (${mission.progress(s)})` : '';
      this.objTitle.textContent = mission.title + progress;
      this.objDesc.textContent = mission.description;
    } else {
      this.objective.classList.add('hidden');
    }
  }
}
