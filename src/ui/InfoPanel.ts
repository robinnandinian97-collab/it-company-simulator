import type { InfoField, InfoPanelData, InfoValues } from '@/types/ui';
import { clear, h, icon, keepScroll } from './dom';

/**
 * Seitliches Detail-Panel zum Untersuchen von Objekten (Hardware, Netzwerkgeräte …).
 * Die 3D-Welt bleibt links sichtbar.
 */
export class InfoPanel {
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private onClose: (() => void) | null = null;
  /** Leser der aktuellen Feldwerte (für Aktionen) */
  private readers: Record<string, () => string | string[]> = {};

  constructor(parent: HTMLElement) {
    this.panel = h('div', { class: 'info-panel', role: 'dialog', 'aria-modal': 'true' });
    this.overlay = h('div', { class: 'overlay info-overlay hidden' }, this.panel);
    this.overlay.addEventListener('mousedown', (e) => {
      if (e.target === this.overlay) this.close();
    });
    parent.append(this.overlay);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(data: InfoPanelData, onClose: () => void): void {
    // Dasselbe Panel wird aktualisiert (z. B. Gerätekarte nach einem Prüfschritt): Scrollposition behalten
    if (this.isOpen && data.title === this.title) keepScroll(this.panel, () => this.build(data, onClose));
    else this.build(data, onClose);
  }

  private title = '';

  private build(data: InfoPanelData, onClose: () => void): void {
    this.title = data.title;
    this.onClose = onClose;
    clear(this.panel);
    this.readers = {};

    const head = h(
      'div',
      { class: 'info-head' },
      h('div', { class: 'titles' }, h('h3', {}, data.title), data.subtitle ? h('div', { class: 'subtitle' }, data.subtitle) : null),
      data.tag ? h('span', { class: 'tag' }, data.tag) : null,
      h('button', { class: 'icon-btn', title: 'Schließen (ESC)', 'aria-label': 'Schließen', onclick: () => this.close() }, icon('close', 16)),
    );

    const body = h('div', { class: 'info-body' });
    for (const section of data.sections) {
      body.append(h('h4', {}, section.heading));
      if (section.text) body.append(h('p', {}, section.text));
      if (section.list) body.append(h('ul', {}, ...section.list.map((li) => h('li', {}, li))));
      if (section.fields) body.append(h('div', { class: 'info-form' }, ...section.fields.map((f) => this.field(f))));
      if (section.rows)
        body.append(
          h(
            'div',
            { class: 'rows' },
            ...section.rows.map((r) => h('div', { class: 'row' }, h('div', { class: 'k' }, r.label), h('div', { class: `v ${r.status ?? ''}` }, r.value))),
          ),
        );
    }
    if (data.learn) {
      body.append(
        h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 15), `Wissen: ${data.learn.topic}`), h('p', {}, data.learn.text)),
      );
    }

    const foot = h('div', { class: 'info-foot' }, h('span', { class: 'hint' }, h('kbd', {}, 'ESC'), ' oder ', h('kbd', {}, 'E'), ' schließt'));
    for (const action of data.actions ?? []) {
      foot.append(
        h('button', {
          class: `btn ${action.primary ? 'primary' : ''}`,
          onclick: () => {
            if (action.onClick(this.values())) this.close();
          },
        }, action.label),
      );
    }
    foot.append(h('button', { class: 'btn', onclick: () => this.close() }, 'Schließen'));

    this.panel.append(head, body, foot);
    this.overlay.classList.remove('hidden');
  }

  private values(): InfoValues {
    return Object.fromEntries(Object.entries(this.readers).map(([k, read]) => [k, read()]));
  }

  private field(f: InfoField): HTMLElement {
    const label = h('div', { class: 'if-label' }, f.label);
    const hint = f.hint ? h('div', { class: 'if-hint' }, f.hint) : null;
    if (f.type === 'textarea') {
      const ta = h('textarea', { class: 'if-input', rows: '3' }) as HTMLTextAreaElement;
      ta.value = typeof f.value === 'string' ? f.value : '';
      this.readers[f.id] = () => ta.value;
      return h('label', { class: 'if-field' }, label, ta, hint);
    }
    if (f.type === 'select') {
      const sel = h('select', { class: 'if-input' }, ...(f.options ?? []).map((o) => h('option', { value: o.value }, o.label))) as HTMLSelectElement;
      if (typeof f.value === 'string') sel.value = f.value;
      this.readers[f.id] = () => sel.value;
      return h('label', { class: 'if-field' }, label, sel, hint);
    }
    const checked = new Set(Array.isArray(f.value) ? f.value : []);
    const boxes = (f.options ?? []).map((o) => {
      const cb = h('input', { type: 'checkbox', value: o.value }) as HTMLInputElement;
      cb.checked = checked.has(o.value);
      return { cb, el: h('label', { class: 'if-check' }, cb, h('span', {}, o.label)) };
    });
    this.readers[f.id] = () => boxes.filter((b) => b.cb.checked).map((b) => b.cb.value);
    return h('div', { class: 'if-field' }, label, h('div', { class: 'if-checks' }, ...boxes.map((b) => b.el)), hint);
  }

  close(): void {
    if (!this.isOpen) return;
    this.overlay.classList.add('hidden');
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }
}
