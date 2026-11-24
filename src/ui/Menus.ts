import { gameStore } from '@/state/gameStore';
import type { Settings } from '@/state/settings';
import { formatPlayTime, weekday } from '@/core/format';
import type { SaveGame } from '@/systems/save/SaveSystem';
import { clear, h } from './dom';

/** Bestätigungsdialog (ersetzt window.confirm, passend zum Interface). */
export class ConfirmDialog {
  private readonly overlay: HTMLDivElement;
  private resolve: ((ok: boolean) => void) | null = null;

  constructor(parent: HTMLElement) {
    this.overlay = h('div', { class: 'overlay confirm hidden' });
    parent.append(this.overlay);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  ask(title: string, text: string, confirmLabel = 'Bestätigen', danger = false): Promise<boolean> {
    this.resolve?.(false);
    clear(this.overlay);
    const done = (ok: boolean) => {
      this.overlay.classList.add('hidden');
      const r = this.resolve;
      this.resolve = null;
      r?.(ok);
    };
    const confirmBtn = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => done(true) }, confirmLabel);
    this.overlay.append(
      h(
        'div',
        { class: 'menu-panel', role: 'alertdialog' },
        h('h2', {}, title),
        h('div', { class: 'sub' }, text),
        h('div', { style: 'display:flex;gap:8px;justify-content:flex-end' }, h('button', { class: 'btn', onclick: () => done(false) }, 'Abbrechen'), confirmBtn),
      ),
    );
    this.overlay.classList.remove('hidden');
    confirmBtn.focus();
    return new Promise((resolve) => (this.resolve = resolve));
  }

  cancel(): void {
    if (this.isOpen) {
      this.overlay.classList.add('hidden');
      const r = this.resolve;
      this.resolve = null;
      r?.(false);
    }
  }
}

/** Einstellungsformular (für Start- und Pausemenü). */
export function settingsView(onChange: (patch: Partial<Settings>) => void, onBack: () => void, onReset?: () => void): HTMLDivElement {
  const s = gameStore.getState().settings;

  const range = (label: string, key: 'mouseSensitivity' | 'fov' | 'volume', min: number, max: number, step: number, fmt: (v: number) => string) => {
    const val = h('span', { class: 'val' }, fmt(s[key]));
    const input = h('input', { type: 'range', min, max, step, value: s[key], 'aria-label': label });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      val.textContent = fmt(v);
      onChange({ [key]: v } as Partial<Settings>);
    });
    return h('div', { class: 'setting' }, h('label', {}, label, val), input);
  };

  const toggle = (label: string, key: 'invertY' | 'headBob' | 'showFps' | 'ambience') => {
    const btn = h('button', { class: `toggle ${s[key] ? 'on' : ''}`, role: 'switch', 'aria-checked': String(s[key]), 'aria-label': label });
    btn.addEventListener('click', () => {
      const next = !btn.classList.contains('on');
      btn.classList.toggle('on', next);
      btn.setAttribute('aria-checked', String(next));
      onChange({ [key]: next } as Partial<Settings>);
    });
    return h('div', { class: 'setting' }, h('label', {}, label), btn);
  };

  // ---------- Grafik: Voreinstellung + Einzeloptionen (eine Einzeloption macht daraus „Benutzerdefiniert“)
  type GfxKey = 'quality' | 'shadowQuality' | 'textureQuality' | 'viewDistance' | 'lighting' | 'effects';
  const gfxSelects = new Map<GfxKey, HTMLSelectElement>();
  const refreshGfx = () => {
    const now = gameStore.getState().settings;
    for (const [k, el] of gfxSelects) el.value = String(now[k]);
    scaleInput.value = String(now.renderScale);
    scaleVal.textContent = `${Math.round(now.renderScale * 100)} %`;
  };
  const gfxSelect = (label: string, key: GfxKey, options: [string, string][], hint: string) => {
    const el = h('select', { 'aria-label': label, title: hint }, ...options.map(([v, t]) => h('option', { value: v }, t)));
    el.value = String(s[key]);
    el.addEventListener('change', () => {
      onChange({ [key]: el.value } as Partial<Settings>);
      refreshGfx();
    });
    gfxSelects.set(key, el);
    return h('div', { class: 'setting', title: hint }, h('label', {}, label), el);
  };
  const scaleVal = h('span', { class: 'val' }, `${Math.round(s.renderScale * 100)} %`);
  const scaleInput = h('input', { type: 'range', min: 0.5, max: 1, step: 0.05, value: s.renderScale, 'aria-label': 'Render-Auflösung' });
  scaleInput.addEventListener('input', () => {
    scaleVal.textContent = `${Math.round(Number(scaleInput.value) * 100)} %`;
  });
  scaleInput.addEventListener('change', () => {
    onChange({ renderScale: Number(scaleInput.value) });
    refreshGfx();
  });
  const graphics = h(
    'div',
    { class: 'settings-grid' },
    gfxSelect('Grafik-Voreinstellung', 'quality', [['niedrig', 'Niedrig (schwache PCs)'], ['mittel', 'Mittel'], ['hoch', 'Hoch (empfohlen)'], ['ultra', 'Ultra'], ['eigene', 'Benutzerdefiniert']], 'Setzt alle Grafikoptionen auf einmal.'),
    gfxSelect('Schattenqualität', 'shadowQuality', [['aus', 'Aus'], ['niedrig', 'Niedrig (1024, hart)'], ['mittel', 'Mittel (2048)'], ['hoch', 'Hoch (2048, weich)'], ['ultra', 'Ultra (4096, weich)']], 'Auflösung, Weichzeichnung und Reichweite der Schattenkarte.'),
    gfxSelect('Texturqualität', 'textureQuality', [['niedrig', 'Niedrig (halbe Auflösung)'], ['mittel', 'Mittel'], ['hoch', 'Hoch (Oberflächenstruktur)'], ['ultra', 'Ultra (doppelte Auflösung)']], 'Auflösung der Oberflächen; ab „Hoch“ mit Normal- und Rauheitskarten.'),
    gfxSelect('Sichtweite', 'viewDistance', [['kurz', 'Kurz (22 m · draußen 140 m)'], ['mittel', 'Mittel (40 m · draußen 220 m)'], ['weit', 'Weit (70 m · draußen 320 m)'], ['maximal', 'Maximal (120 m · draußen 480 m)']], 'Entfernung, bis zu der gezeichnet wird (Nebel davor) – im Gebäude und in der Stadt.'),
    gfxSelect('Beleuchtung', 'lighting', [['einfach', 'Einfach (ohne Raumlichter)'], ['standard', 'Standard'], ['hoch', 'Hoch (stärkere Reflexionen)']], 'Raumlichter und Umgebungsreflexionen.'),
    gfxSelect('Effekte', 'effects', [['aus', 'Aus'], ['mittel', 'Mittel (Leuchten, Kantenglättung)'], ['hoch', 'Hoch (+ Umgebungsverdeckung)'], ['ultra', 'Ultra (volle Auflösung)']], 'Nachbearbeitung: Bloom, MSAA, Umgebungsverdeckung (GTAO).'),
    h('div', { class: 'setting', title: 'Interne Auflösung; niedriger = schneller, unschärfer.' }, h('label', {}, 'Render-Auflösung', scaleVal), scaleInput),
  );

  const speed = h('select', { 'aria-label': 'Spieltempo' }, h('option', { value: '1' }, 'Normal (1 Min./Sek.)'), h('option', { value: '2' }, 'Schnell (×2)'), h('option', { value: '4' }, 'Sehr schnell (×4)'));
  speed.value = String(s.timeScale ?? 1);
  speed.addEventListener('change', () => onChange({ timeScale: Number(speed.value) as Settings['timeScale'] }));

  return h(
    'div',
    { class: 'menu-panel' },
    h('h2', {}, 'Einstellungen'),
    h('div', { class: 'sub' }, 'Änderungen werden sofort übernommen und gespeichert.'),
    h(
      'div',
      { class: 'settings-grid' },
      range('Mausempfindlichkeit', 'mouseSensitivity', 0.2, 3, 0.05, (v) => v.toFixed(2)),
      range('Sichtfeld (FOV)', 'fov', 60, 100, 1, (v) => `${v}°`),
      toggle('Maus-Y invertieren', 'invertY'),
      toggle('Kopfbewegung beim Gehen', 'headBob'),
      range('Lautstärke', 'volume', 0, 1, 0.05, (v) => `${Math.round(v * 100)} %`),
      toggle('Raumklang (Server, Lüftung)', 'ambience'),
      toggle('Leistungsanzeige (FPS, Draw Calls)', 'showFps'),
      h('div', { class: 'setting' }, h('label', {}, 'Spieltempo'), speed),
    ),
    h('h3', { class: 'settings-head' }, 'Grafik'),
    graphics,
    h(
      'div',
      { class: 'stack' },
      onReset ? h('button', { class: 'btn danger block', onclick: onReset }, 'Spielstand zurücksetzen …') : null,
      h('button', { class: 'btn block', onclick: onBack }, '← Zurück'),
    ),
  );
}

export function controlsView(onBack: () => void): HTMLDivElement {
  const row = (keys: string[], text: string) => [h('div', {}, ...keys.map((k) => h('kbd', { style: 'margin-right:4px' }, k))), h('div', {}, text)];
  return h(
    'div',
    { class: 'menu-panel' },
    h('h2', {}, 'Steuerung'),
    h('div', { class: 'sub' }, 'First-Person-Steuerung mit Tastatur und Maus.'),
    h(
      'div',
      { class: 'controls-table' },
      ...row(['W', 'A', 'S', 'D'], 'Bewegen'),
      ...row(['Maus'], 'Umsehen'),
      ...row(['Shift'], 'Rennen'),
      ...row(['Leertaste'], 'Springen'),
      ...row(['E'], 'Interagieren, aufheben, ablegen / Panel schließen'),
      ...row(['F'], 'Untersuchen (auch den Gegenstand in der Hand)'),
      ...row(['Q'], 'Gegenstand fallen lassen'),
      ...row(['Tab'], 'Firmenmenü (Dashboard, Finanzen, Lager …)'),
      ...row(['I'], 'Inventar (Gegenstände, Gewicht, Schnellzugriff)'),
      ...row(['1–5'], 'Schnellzugriff auswählen (nochmal drücken: abwählen)'),
      ...row(['R'], 'Ausgewählten Gegenstand benutzen'),
      ...row(['ESC'], 'Pausemenü / Fenster schließen'),
      ...row(['H'], 'Steuerungshilfe ein-/ausblenden'),
      ...row(['F5'], 'Schnellspeichern'),
    ),
    h('button', { class: 'btn block', onclick: onBack }, '← Zurück'),
  );
}

export interface StartScreenActions {
  onNewGame(): void;
  onContinue(): void;
  onSettingsChange(patch: Partial<Settings>): void;
  /** Spielstand als Datei sichern / aus Datei übernehmen */
  onExport(): void;
  onImport(): void;
}

/** Startbildschirm mit Neues Spiel / Fortsetzen / Einstellungen / Steuerung. */
export class StartScreen {
  readonly overlay: HTMLDivElement;
  private save: SaveGame | null = null;
  private loading = true;

  constructor(parent: HTMLElement, private readonly actions: StartScreenActions) {
    this.overlay = h('div', { class: 'overlay start' });
    parent.append(this.overlay);
    this.renderMain();
  }

  setSave(save: SaveGame | null): void {
    this.save = save;
    this.loading = false;
    this.renderMain();
  }

  show(): void {
    this.renderMain();
    this.overlay.classList.remove('hidden');
  }

  hide(): void {
    this.overlay.classList.add('hidden');
  }

  private renderMain(): void {
    clear(this.overlay);
    const save = this.save;
    const info = save
      ? `Spielstand: ${weekday(save.state.time.day)}, Tag ${save.state.time.day} · Spielzeit ${formatPlayTime(save.state.playTimeSec)} · gespeichert ${new Date(save.savedAt).toLocaleString('de-DE')}`
      : '';
    const inner = h(
      'div',
      { class: 'start-inner' },
      h(
        'div',
        { class: 'brand' },
        h('div', { class: 'mark' }, 'N'),
        h('div', {}, h('h1', {}, 'IT Company ', h('b', {}, 'Simulator')), h('p', { class: 'tagline' }, 'Gründe dein eigenes IT-Systemhaus.')),
      ),
      this.loading
        ? h('div', { class: 'loading' }, h('div', { class: 'spinner' }), 'Welt wird aufgebaut …')
        : h(
            'div',
            { class: 'stack' },
            save ? h('button', { class: 'btn primary block', onclick: () => this.actions.onContinue() }, '▶  Fortsetzen') : null,
            h('button', { class: `btn ${save ? '' : 'primary'} block`, onclick: () => this.actions.onNewGame() }, '+  Neues Spiel'),
            h('button', { class: 'btn block', onclick: () => this.renderSub(settingsView(this.actions.onSettingsChange, () => this.renderMain())) }, 'Einstellungen'),
            h('button', { class: 'btn block', onclick: () => this.renderSub(controlsView(() => this.renderMain())) }, 'Steuerung'),
            h(
              'div',
              { class: 'save-io' },
              save ? h('button', { class: 'btn small', title: 'Spielstand als Datei sichern (z. B. für den Spielkern oder einen anderen PC)', onclick: () => this.actions.onExport() }, 'Spielstand exportieren') : null,
              h('button', { class: 'btn small', title: 'Spielstand aus einer exportierten Datei übernehmen', onclick: () => this.actions.onImport() }, 'Spielstand importieren …'),
            ),
            h('div', { class: 'save-info' }, info),
          ),
    );
    this.overlay.append(inner, h('div', { class: 'version' }, 'Version 1.8'));
  }

  private renderSub(view: HTMLElement): void {
    clear(this.overlay);
    this.overlay.append(h('div', { class: 'start-inner' }, view));
  }
}

export interface PauseActions {
  onResume(): void;
  onSave(): void;
  onMainMenu(): void;
  onReset(): void;
  onSettingsChange(patch: Partial<Settings>): void;
  onExport(): void;
}

/** Pausemenü */
export class PauseMenu {
  readonly overlay: HTMLDivElement;

  constructor(parent: HTMLElement, private readonly actions: PauseActions) {
    this.overlay = h('div', { class: 'overlay hidden' });
    parent.append(this.overlay);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  show(): void {
    this.renderMain();
    this.overlay.classList.remove('hidden');
  }

  hide(): void {
    this.overlay.classList.add('hidden');
  }

  private renderMain(): void {
    clear(this.overlay);
    const s = gameStore.getState();
    this.overlay.append(
      h(
        'div',
        { class: 'menu-panel' },
        h('h2', {}, 'Pause'),
        h('div', { class: 'sub' }, `${s.company.name} · ${weekday(s.time.day)}, Tag ${s.time.day} · Spielzeit ${formatPlayTime(s.playTimeSec)}`),
        h(
          'div',
          { class: 'stack' },
          h('button', { class: 'btn primary block', onclick: () => this.actions.onResume() }, '▶  Weiterspielen'),
          h('button', { class: 'btn block', onclick: () => this.actions.onSave() }, 'Spiel speichern'),
          h('button', { class: 'btn block', onclick: () => this.actions.onExport() }, 'Spielstand exportieren'),
          h('button', { class: 'btn block', onclick: () => void this.openAvatar() }, 'Charakter anpassen'),
          h('button', { class: 'btn block', onclick: () => this.renderSub(settingsView(this.actions.onSettingsChange, () => this.renderMain(), this.actions.onReset)) }, 'Einstellungen'),
          h('button', { class: 'btn block', onclick: () => this.renderSub(controlsView(() => this.renderMain())) }, 'Steuerung'),
          h('button', { class: 'btn block', onclick: () => this.actions.onMainMenu() }, 'Speichern & zum Hauptmenü'),
        ),
      ),
    );
  }

  private renderSub(view: HTMLElement): void {
    clear(this.overlay);
    this.overlay.append(view);
  }

  /** Charakteranpassung (mit 3D-Vorschau, daher nachgeladen) */
  async openAvatar(): Promise<void> {
    const { avatarEditorView } = await import('./avatar/AvatarEditor');
    if (this.isOpen) this.renderSub(avatarEditorView(() => this.renderMain()));
  }
}

/** Hinweis „Klicken zum Fortsetzen“, wenn der Pointer-Lock neu angefordert werden muss. */
export class ResumeOverlay {
  readonly overlay: HTMLDivElement;

  constructor(parent: HTMLElement, onClick: () => void) {
    this.overlay = h('div', { class: 'overlay click-resume hidden' }, h('div', { class: 'bubble' }, 'Klicken, um weiterzuspielen'));
    this.overlay.addEventListener('click', onClick);
    parent.append(this.overlay);
  }

  set visible(v: boolean) {
    this.overlay.classList.toggle('hidden', !v);
  }
}
