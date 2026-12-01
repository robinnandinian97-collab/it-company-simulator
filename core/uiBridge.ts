import { gameStore } from '@/state/gameStore';
import { formatClock, formatMoney, weekday } from '@/core/format';
import { notify } from '@/core/events';
import { UPGRADES } from '@/data/economy';
import { HARDWARE } from '@/data/hardware';
import { KNOWLEDGE } from '@/data/knowledge';
import * as V from '@/ui/manage/views';
import { newShopUi } from '@/ui/manage/wholesaleView';
import { ShimElement, ShimText, type ShimNode } from './domShim';

/**
 * G5c · Brücke zwischen den HTML-Ansichten der Oberfläche und Godot: Die Ansichten (src/ui/manage/views.ts …) laufen
 * unverändert im Kern (DOM-Ersatz core/domShim.ts). Der erzeugte Baum wird in Ansichtsblöcke übersetzt (dieselben
 * Bausteine wie G5b, plus card/columns/table/image/input); Ereignis-Handler bleiben im Kern und werden über ihre
 * Nummer ausgelöst (`core.menuEvent`). Dadurch gibt es die Logik der Oberfläche nur einmal.
 */

type Block = Record<string, unknown> & { type: string };
type Section = V.Section;

const NAV: { id: Section; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'orders', label: 'Aufträge' },
  { id: 'customers', label: 'Kunden' },
  { id: 'employees', label: 'Mitarbeiter' },
  { id: 'finance', label: 'Finanzen' },
  { id: 'inventory', label: 'Inventar' },
  { id: 'wholesale', label: 'Großhandel' },
  { id: 'lab', label: 'IT-Labor' },
  { id: 'knowledge', label: 'Wissensdatenbank' },
  { id: 'development', label: 'Firmenentwicklung' },
  { id: 'stats', label: 'Statistik & Erfolge' },
  { id: 'settings', label: 'Einstellungen' },
];
const VIEWS = V.VIEWS;

// Zustand der Menü-Sitzung (wie die Felder von ManageMenu)
let section: Section = 'dashboard';
const ui = { customer: '', finCategory: 'all', article: '' };
const staffUi = { confirm: '', loanAmount: 5000, loanMonths: 12, training: {} as Record<string, string> };
const shopUi = newShopUi();
/** Handler und Formularelemente der letzten Darstellung je Oberfläche (Nummer → Element) */
interface Scope {
  handlers: Map<number, ShimElement>;
  forms: Map<number, ShimElement>;
  next: number;
}
const newScope = (): Scope => ({ handlers: new Map(), forms: new Map(), next: 1 });
const scopes = new Map<string, Scope>();
/** Bereich der gerade laufenden Übersetzung */
let scope: Scope = newScope();
function beginScope(name: string): Scope {
  scope = newScope();
  scopes.set(name, scope);
  return scope;
}

const ctxActions = {
  takeFromStock: (_id: string): string | null => 'Entnehmen geht in Godot direkt am Lagerregal in der Werkstatt.',
  buyUpgrade: (id: string): void => {
    const def = UPGRADES.find((u) => u.id === id);
    const r = gameStore.getState().buyUpgrade(id);
    if (r === 'ok') notify(def?.effect ?? '', 'success', `Ausbau gekauft: ${def?.name}`);
    else if (r === 'money') notify('Dafür reicht das Kapital nicht.', 'warning');
    else if (r === 'level') notify(`Erst ab Unternehmensstufe ${def?.level} verfügbar.`, 'warning');
  },
  buyHardware: (id: string): void => {
    const r = gameStore.getState().buyHardware(id);
    if (r === 'ok') notify(`${HARDWARE[id]?.name} liegt im Ersatzteillager.`, 'success', 'Großhandel: geliefert');
    else if (r === 'money') notify('Dafür reicht das Kapital nicht.', 'warning', 'Großhandel');
  },
  builtPcs: () => gameStore.getState().builtPcs,
  items: () => [],
  itemOnTestStation: () => null,
  onSettingsChange: () => {},
};

/** Firmenmenü zeichnen (Bereich optional wechseln) */
export function menuRender(sec?: unknown) {
  if (typeof sec === 'string' && sec in VIEWS) section = sec as Section;
  const s = gameStore.getState();
  beginScope('menu');
  let blocks: Block[];
  if (section === 'settings') {
    blocks = [{ type: 'text', text: 'Einstellungen', style: 'h2' }, { type: 'text', text: 'Maus, Sichtfeld, Lautstärke und Grafik stellst du in Godot im Pausemenü (Esc → Einstellungen) bzw. im Grafikmenü (F10) ein – je PC gespeichert. Das Spieltempo gehört zum Spielstand und steht ebenfalls im Pausemenü.', style: 'note' }];
  } else {
    let root: ShimElement;
    try {
      root = VIEWS[section]({ ...ctxActions, s, go: (x) => (section = x), ui, staffUi, shopUi, rerender: () => {} }) as unknown as ShimElement;
      blocks = convert(root);
    } catch (err) {
      console.error('[Firmenmenü] Fehler beim Zeichnen', err);
      blocks = [{ type: 'text', text: 'Dieser Bereich konnte nicht angezeigt werden.', style: 'muted' }];
    }
    if (section === 'knowledge') {
      const id = ui.article || KNOWLEDGE[0].id;
      if (!s.progress.inspected.includes(`kb:${id}`)) gameStore.getState().trackInspect(`kb:${id}`);
    }
  }
  return {
    section,
    nav: NAV.map((n) => ({ ...n, active: n.id === section })),
    status: { time: formatClock(s.time.minute), day: `${weekday(s.time.day)} · Tag ${s.time.day}`, money: formatMoney(s.company.money) },
    blocks,
  };
}

/** Ereignis eines Elements der letzten Darstellung auslösen; forms = aktuelle Werte der Formularelemente */
export function menuEvent(id: unknown, forms_: unknown, value: unknown) {
  fire(scopes.get('menu'), id, forms_, value, undefined);
  return menuRender();
}

/** Formularwerte übernehmen und das Ereignis eines Elements auslösen (Klick, Änderung oder Taste) */
function fire(sc: Scope | undefined, id: unknown, forms_: unknown, value: unknown, key: unknown): void {
  if (!sc) return;
  const f = (forms_ && typeof forms_ === 'object' ? forms_ : {}) as Record<string, unknown>;
  const target = sc.handlers.get(Number(id));
  for (const [k, v] of Object.entries(f)) {
    const el = sc.forms.get(Number(k));
    if (!el || el === target) continue;
    if (el.attrs.type === 'checkbox' || el.attrs.type === 'radio') el.checked = v === true || v === 'true';
    else el.value = String(v ?? '');
  }
  const el = target;
  if (!el) return;
  const before = el.value;
  if (value !== undefined && value !== null) {
    if (el.attrs.type === 'checkbox' || el.attrs.type === 'radio') el.checked = value === true || value === 'true';
    else el.value = String(value);
  }
  const isForm = el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
  if (typeof key === 'string' && key) {
    // Taste (z. B. Enter in einer Konsole); ohne Tastenhandler gilt sie wie das Verlassen des Feldes
    if (el.listeners.keydown?.length) el.dispatch('keydown', { key });
    if (el.listeners.change?.length && el.value !== before) el.dispatch('change');
  } else if (isForm) {
    el.dispatch('input');
    el.dispatch('change');
  } else el.dispatch('click');
}

// ---------------------------------------------------------------- Übersetzung DOM → Blöcke
const STRUCT = new Set(['DIV', 'SECTION', 'NAV', 'ASIDE', 'HEADER', 'FOOTER', 'MAIN', 'UL', 'OL', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'P', 'BLOCKQUOTE', 'BUTTON', 'SELECT', 'INPUT', 'TEXTAREA', 'LABEL', 'DETAILS', 'FORM', 'svg']);
const cls = (e: ShimElement) => e.className;
const has = (e: ShimElement, c: string) => e.classList.contains(c);
/** Text eines Knotens; Teile aus Block-/Nachbarelementen mit Leerzeichen getrennt (CSS-Layout fehlt im Kern) */
const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'A', 'CODE', 'KBD', 'SUP', 'SUB']);
function rawText(n: ShimNode): string {
  if (n instanceof ShimText) return n.data;
  if (!(n instanceof ShimElement)) return '';
  if (n.ns) return '';
  return n.childNodes.map((c) => (c instanceof ShimElement && !INLINE.has(c.tagName) ? ` ${rawText(c)} ` : rawText(c))).join('');
}
const text = (n: ShimNode) => rawText(n).replace(/\s+/g, ' ').trim();

function interactive(e: ShimElement): boolean {
  if (e.tagName === 'BUTTON' || e.tagName === 'SELECT' || e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || Object.keys(e.listeners).length) return true;
  return e.children.some(interactive);
}
function structural(e: ShimElement): boolean {
  return e.children.some((c) => STRUCT.has(c.tagName) || (c.tagName === 'SPAN' && structural(c)) || has(c, 'mg-bar') || has(c, 'mg-pill') || has(c, 'tk-pill'));
}

function textStyle(e: ShimElement): Record<string, string> {
  const c = cls(e);
  if (/\b(mg-muted|mg-sub|mg-empty|tk-muted|tk-empty|muted|s|m|k)\b/.test(c)) return { style: 'muted' };
  if (/\b(tk-note|mg-note|learn|tk-help|mg-goal)\b/.test(c)) return { style: 'note' };
  if (/\b(neg|tk-overdue|tk-bad|err)\b/.test(c)) return { style: 'err' };
  if (/\b(pos|tk-good|ok)\b/.test(c)) return { style: 'ok' };
  return {};
}

function action(e: ShimElement): Record<string, unknown> {
  const id = scope.next++;
  scope.handlers.set(id, e);
  return { label: text(e) || e.title || e.attrs['aria-label'] || '…', h: id, primary: /\bprimary\b/.test(cls(e)), disabled: e.disabled, active: has(e, 'active') };
}

function form(e: ShimElement): Block {
  const id = scope.next++;
  scope.forms.set(id, e);
  if (Object.keys(e.listeners).length) scope.handlers.set(id, e);
  const live = !!(e.listeners.change?.length || e.listeners.input?.length);
  const submit = !!e.listeners.keydown?.length;
  if (e.tagName === 'SELECT') {
    return { type: 'select', name: String(id), live, options: e.options.map((o) => ({ id: o.value || o.attrs.value || text(o), label: text(o) })), value: e.value || e.options.find((o) => o.selected)?.value || e.options[0]?.value || '' };
  }
  const kind = e.tagName === 'TEXTAREA' ? 'textarea' : e.attrs.type ?? 'text';
  return { type: 'input', name: String(id), live, submit, kind, value: kind === 'checkbox' || kind === 'radio' ? e.checked : e.value, min: e.attrs.min, max: e.attrs.max, step: e.attrs.step, placeholder: e.attrs.placeholder ?? '' };
}

/** SVG-Diagramm: Klassen der Stilvorlage (manage.css) als Attribute, damit Godot es ohne CSS zeichnet */
const SVG_STYLE: Record<string, string> = {
  grid: 'stroke="#2a3644" stroke-width="1"',
  baseline: 'stroke="#4a5a6e" stroke-width="1"',
  axis: 'fill="#8a97a8" font-size="11" font-family="sans-serif"',
  'crosshair-line': 'stroke="none"',
};
/** Stilregeln für interaktive SVG-Flächen (netlab.css): [Klasse am Element, Klasse am Elternelement, Attribute] */
const SVG_RULES: [string, string, Record<string, string>][] = [
  ['hit', '', { stroke: 'transparent', 'stroke-width': '14' }],
  ['vis', '', { stroke: '#7d8a9c', 'stroke-width': '2.5' }],
  ['vis', 'wifi', { stroke: '#9b7bea', 'stroke-dasharray': '6 5' }],
  ['vis', 'sel', { stroke: '#66a6ff', 'stroke-width': '4' }],
  ['vis', 'ok', { stroke: '#30d158', 'stroke-width': '4' }],
  ['vis', 'fail', { stroke: '#ffb020', 'stroke-width': '4' }],
  ['nl-port', '', { fill: '#8a97a8', 'font-size': '10.5', 'font-family': 'monospace', 'text-anchor': 'middle' }],
  ['box', '', { fill: '#141c27', 'stroke-width': '2' }],
  ['box', 'sel', { fill: '#1a2638', 'stroke-width': '3' }],
  ['box', 'from', { 'stroke-dasharray': '5 4', 'stroke-width': '3' }],
  ['box', 'ok', { fill: '#173a24' }],
  ['box', 'path', { fill: '#3a2f17' }],
  ['box', 'fail', { fill: '#3a1a1a', stroke: '#ff5a52' }],
  ['nl-short', '', { fill: '#ffffff', 'font-size': '11', 'font-weight': '700', 'text-anchor': 'middle' }],
  ['nl-name', '', { fill: '#e6edf5', 'font-size': '12.5', 'font-weight': '600' }],
  ['nl-ip', '', { fill: '#8fb2e0', 'font-size': '11', 'text-anchor': 'middle', 'font-family': 'monospace' }],
  ['nl-lock', '', { 'font-size': '11' }],
  ['nl-empty', '', { fill: '#8a97a8', 'text-anchor': 'middle', 'font-size': '15' }],
];
function applySvgRules(e: ShimElement): void {
  for (const c of e.children) {
    for (const [own, parent, attrs] of SVG_RULES) {
      if (!c.classList.contains(own)) continue;
      if (parent && !(e.classList.contains(parent))) continue;
      for (const [k, v] of Object.entries(attrs)) if (!(k in c.attrs) || parent) c.attrs[k] = v;
    }
    applySvgRules(c);
  }
}

/** Trefferflächen der SVG-Elemente mit Zeiger-Handlern (Bounding-Box aus rect/line, verschoben um translate) */
function svgRegions(svg: ShimElement): { h: number; x: number; y: number; w: number; hgt: number }[] {
  const out: { h: number; x: number; y: number; w: number; hgt: number }[] = [];
  const walk = (el: ShimElement) => {
    for (const c of el.children) {
      if (Object.keys(c.listeners).some((k) => k.startsWith('pointer') || k === 'click')) {
        const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(c.attrs.transform ?? '');
        const ox = m ? Number(m[1]) : 0;
        const oy = m ? Number(m[2]) : 0;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const grow = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
        for (const d of [c, ...c.querySelectorAll('*')]) {
          const a = d.attrs;
          if (d.tagName === 'rect') { grow(Number(a.x ?? 0), Number(a.y ?? 0)); grow(Number(a.x ?? 0) + Number(a.width ?? 0), Number(a.y ?? 0) + Number(a.height ?? 0)); }
          if (d.tagName === 'line') { grow(Number(a.x1) - 7, Number(a.y1) - 7); grow(Number(a.x2) + 7, Number(a.y2) + 7); grow(Number(a.x1) + 7, Number(a.y1) + 7); grow(Number(a.x2) - 7, Number(a.y2) - 7); }
        }
        if (x0 < Infinity) {
          const id = scope.next++;
          scope.handlers.set(id, c);
          out.push({ h: id, x: x0 + ox, y: y0 + oy, w: x1 - x0, hgt: y1 - y0 });
        }
      }
      walk(c);
    }
  };
  walk(svg);
  return out;
}

/**
 * Texte eines SVG (Godots SVG-Import zeichnet kein <text>): Position mit allen translate() der Vorfahren, Größe,
 * Ausrichtung, Farbe – Godot zeichnet sie über das Bild.
 */
function svgTexts(svg: ShimElement): { t: string; x: number; y: number; size: number; anchor: string; fill: string; bold: boolean }[] {
  const out: { t: string; x: number; y: number; size: number; anchor: string; fill: string; bold: boolean }[] = [];
  const walk = (el: ShimElement, ox: number, oy: number) => {
    const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(el.attrs.transform ?? '');
    const x0 = ox + (m ? Number(m[1]) : 0);
    const y0 = oy + (m ? Number(m[2]) : 0);
    for (const c of el.children) {
      if (c.tagName === 'text') {
        const t = c.textContent.replace(/\s+/g, ' ').trim();
        if (t) out.push({ t, x: x0 + Number(c.attrs.x ?? 0), y: y0 + Number(c.attrs.y ?? 0), size: parseFloat(c.attrs['font-size'] ?? '12'), anchor: c.attrs['text-anchor'] ?? 'start', fill: c.attrs.fill ?? '#c4cfdc', bold: /[67]00|bold/.test(c.attrs['font-weight'] ?? '') });
      } else walk(c, x0, y0);
    }
  };
  walk(svg, 0, 0);
  return out;
}

function svgMarkup(e: ShimElement): string {
  applySvgRules(e);
  let out = e.outer();
  out = out.replace(/class="([\w-]+)"/g, (m, c: string) => SVG_STYLE[c] ?? m);
  if (!/xmlns=/.test(out)) out = out.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  return out;
}

function inlineText(e: ShimElement): Block[] {
  const t = text(e);
  if (!t) return [];
  return [{ type: 'text', text: t, ...textStyle(e) }];
}

/** Blöcke eines Elements (rekursiv) */
export function convert(e: ShimElement): Block[] {
  const out: Block[] = [];
  const push = (b: Block[]) => {
    for (const x of b) {
      // aufeinanderfolgende Schaltflächen und Kennzahlen zusammenfassen
      const last = out[out.length - 1];
      if (x.type === 'actions' && last?.type === 'actions') (last.items as unknown[]).push(...(x.items as unknown[]));
      else if (x.type === 'kpis' && last?.type === 'kpis') (last.items as unknown[]).push(...(x.items as unknown[]));
      else if (x.type === 'pills' && last?.type === 'pills') (last.items as unknown[]).push(...(x.items as unknown[]));
      else out.push(x);
    }
  };
  for (const n of e.childNodes) {
    if (n instanceof ShimText) {
      const t = n.data.replace(/\s+/g, ' ').trim();
      if (t) push([{ type: 'text', text: t }]);
      continue;
    }
    if (n instanceof ShimElement) push(node(n));
  }
  return out;
}

function node(e: ShimElement): Block[] {
  const t = e.tagName;
  const c = cls(e);
  if (e.attrs.hidden !== undefined || has(e, 'hidden') || e.style.display === 'none') return [];
  if (t === 'svg' || e.ns) {
    const w = Number(e.attrs.width ?? 0);
    // kleine Symbole (icon()) entfallen, Diagramme als Bild
    if (w && w < 40) return [];
    // interaktive Fläche (Netzwerklabor): Bild mit Trefferflächen; Zeiger auf freier Fläche geht an das SVG selbst
    if (e.tagName === 'svg' && (Object.keys(e.listeners).length || e.querySelectorAll('*').some((x) => Object.keys(x.listeners).length))) {
      const vb = (e.attrs.viewBox ?? '0 0 800 600').split(/\s+/).map(Number);
      const rootId = scope.next++;
      scope.handlers.set(rootId, e);
      const regions = svgRegions(e);
      const svgText = svgMarkup(e);
      return [{ type: 'svgmap', svg: svgText, w: vb[2], hgt: vb[3], root: rootId, regions, texts: svgTexts(e) }];
    }
    const svgText = svgMarkup(e);
    const vb = (e.attrs.viewBox ?? '').split(/\s+/).map(Number);
    return [{ type: 'image', svg: svgText, w: vb[2] || undefined, hgt: vb[3] || undefined, texts: svgTexts(e) }];
  }
  if (t === 'SCRIPT' || t === 'STYLE' || t === 'KBD' && !text(e)) return [];
  if (t === 'BUTTON') return [{ type: 'actions', items: [action(e)] }];
  if (t === 'SELECT' || t === 'INPUT' || t === 'TEXTAREA') return [form(e)];
  if (t === 'H1' || t === 'H2') return [{ type: 'text', text: text(e), style: 'h2' }];
  if (t === 'H3') return [{ type: 'text', text: text(e), style: 'h3' }];
  if (t === 'H4' || t === 'SUMMARY') return [{ type: 'text', text: text(e), style: 'h4' }];
  if (t === 'BLOCKQUOTE') return [{ type: 'text', text: text(e), style: 'quote' }];
  if (t === 'TABLE') return [table(e)];
  if ((t === 'UL' || t === 'OL') && !interactive(e)) return [{ type: 'list', items: e.children.map((li) => ({ text: text(li), done: has(li, 'done') })), check: has(e, 'tk-tasks') }];
  if (has(e, 'mg-kpi')) {
    const q = (k: string) => e.children.find((x) => has(x, k));
    const tone = /\b(ok|warn|err)\b/.exec(c)?.[1];
    return [{ type: 'kpis', items: [{ label: q('k') ? text(q('k')!) : '', value: q('v') ? text(q('v')!) : '', sub: q('s') ? text(q('s')!) : undefined, tone }] }];
  }
  if (has(e, 'mg-bar')) {
    const inner = e.children[0];
    const w = parseFloat(inner?.style.width ?? '0');
    return [{ type: 'progress', value: w / 100, tone: /\b(ok|warn|err)\b/.exec(c)?.[1] }];
  }
  if (has(e, 'mg-pill') || has(e, 'tk-pill') || has(e, 'tag')) return [{ type: 'pills', items: [{ text: text(e), style: /\b(accent|ok|warn|err|muted)\b/.exec(c)?.[1] ?? '' }] }];
  // Kartenraster (Ausbauten, Erfolge …): jedes Kind eine Karte, zwei Spalten
  if (has(e, 'mg-upgrades') || has(e, 'mg-achievements')) return [{ type: 'grid', cols: 2, items: e.children.map((x) => [{ type: 'card', blocks: convert(x) }]) }];
  if (t === 'SECTION' || has(e, 'mg-card')) {
    const kids = convert(e);
    return [{ type: 'card', blocks: kids }];
  }
  // Minispiel Keller: Spur-Balken und Zeitfenster (Positionen aus style)
  if (has(e, 'hk-trace')) {
    const bar = e.querySelector('i');
    return [{ type: 'text', text: text(e), style: 'h4' }, { type: 'progress', value: parseFloat(bar?.style.width ?? '0') / 100, tone: 'err' }];
  }
  if (has(e, 'hk-timing')) {
    const win = e.querySelector('.win');
    const cur = e.querySelector('.cur');
    const num = (v?: string) => parseFloat(/(-?[\d.]+)%/.exec(v ?? '')?.[1] ?? '0') / 100;
    return [{ type: 'timing', from: num(win?.style.left), width: num(win?.style.width), cursor: num(cur?.style.left) }];
  }
  // PC-Montage: statt der WebGL-Vorschau die eingebauten Teile (Steckplatz → Bauteil) und die Leistungsangabe
  if (has(e, 'pb-viewer')) {
    const b = gameStore.getState().pcBuild;
    const parts = b ? (Object.entries(b.parts) as [string, string | undefined][]).filter(([, id]) => !!id).map(([slot, id]) => ({ label: slot, value: HARDWARE[id!]?.name ?? id! })) : [];
    const power = e.querySelector('.pb-power');
    return [{ type: 'card', blocks: [{ type: 'text', text: 'Montageplatz', style: 'h3' }, ...(power && text(power) ? [{ type: 'text', text: text(power), style: 'muted' }] : []), parts.length ? { type: 'rows', rows: parts } : { type: 'text', text: b ? 'Noch keine Bauteile eingebaut.' : 'Kein PC in Arbeit.', style: 'muted' }] }];
  }
  // senkrechte Navigations- und Auswahllisten (Server-Manager-Module, Übungsliste)
  if (/\b(sv-nav|nl-exlist|nl-nav|pb-steps)\b/.test(c)) return convert(e).map((b) => (b.type === 'actions' ? { ...b, vertical: true } : b));
  // dreiteilige Werkzeugfenster (Navigation | Inhalt | Aufgaben), z. B. Server-Manager
  if (has(e, 'sv-body') || has(e, 'nl-body') || has(e, 'pb-body')) return [{ type: 'columns', cols: e.children.map((x) => convert(x)), ratios: e.children.map((x) => (/nav|palette/.test(x.className) ? 0.3 : /side/.test(x.className) ? 0.55 : /viewer/.test(x.className) ? 0.6 : 1.6)) }];
  // Konsolenausgabe als ein Block (Zeilen mit Farbe aus der Klasse)
  if (has(e, 'term-out')) return [{ type: 'console', lines: e.children.slice(-300).map((l) => ({ text: text(l), cls: /\b(ok|err|warn|dim|hl|cmd)\b/.exec(l.className)?.[1] ?? '' })) }];
  if (has(e, 'mg-split') || has(e, 'tk-board') || has(e, 'mg-grid2') || has(e, 'mg-grid3')) {
    return [{ type: 'columns', cols: e.children.map((x) => (x.tagName === 'SECTION' || has(x, 'mg-card') ? node(x) : convert(x))), split: has(e, 'mg-split') || has(e, 'tk-board') }];
  }
  // klickbare Listeneinträge (z. B. Kundenliste)
  if (Object.keys(e.listeners).includes('click')) return [{ type: 'actions', items: [action(e)] }];
  if (!interactive(e) && !structural(e)) return inlineText(e);
  // Label mit Eingabe (Radio/Checkbox): Beschriftung an das Formularelement
  if (t === 'LABEL') {
    const input = e.querySelector('input');
    if (input) {
      const b = form(input);
      b.label = text(e);
      return [b];
    }
  }
  return convert(e);
}

function table(e: ShimElement): Block {
  const head = e.querySelectorAll('th').map((th) => text(th));
  const rows = e.querySelectorAll('tr').filter((tr) => tr.children.some((x) => x.tagName === 'TD'));
  return {
    type: 'table',
    headers: head,
    align: e.querySelectorAll('th').map((th) => (has(th, 'r') ? 'r' : 'l')),
    rows: rows.map((tr) =>
      tr.children.map((td) => {
        const btn = td.querySelector('button');
        if (btn) return { text: text(td), action: action(btn) };
        const sel = td.querySelector('select') ?? td.querySelector('input');
        if (sel) return { text: '', form: form(sel) };
        const inner = td.children[0];
        return { text: text(td), ...(inner ? textStyle(inner) : {}), ...textStyle(td) };
      }),
    ),
  };
}

// ---------------------------------------------------------------- Werkzeugfenster (Klassen mit eigenem DOM)
/**
 * G5d: Oberflächenklassen, die ihr DOM selbst pflegen (Server-Manager …), werden einmal im Kern erzeugt. Godot
 * öffnet sie, holt nach jedem Ereignis eine Momentaufnahme und meldet Klicks/Eingaben/Tasten zurück. Schließt die
 * Klasse sich selbst (Rückruf von open), meldet die Momentaufnahme `open: false`.
 */
interface PanelInst {
  open: (onExit: () => void, ...a: unknown[]) => void;
  close: () => void;
  readonly isOpen: boolean;
}
interface Panel {
  root: ShimElement;
  inst: PanelInst;
  open: boolean;
}
const panels = new Map<string, Panel>();
/** PC-Montage: nach dem Schließen ins Firmenmenü (z. B. „wholesale“ für Teile kaufen) */
let pcGoto = '';
const PANEL_FACTORY: Record<string, (root: ShimElement) => Promise<PanelInst>> = {
  server: async (root) => {
    const { ServerConsole } = await import('@/ui/server/ServerConsole');
    return new ServerConsole(root as unknown as HTMLElement) as unknown as PanelInst;
  },
  // G5d: Netzwerk-Labor (Topologie als SVG mit Geräten und Kabeln) – Konstruktor(parent, onClose), open()
  netlab: async (root) => {
    const { NetLab } = await import('@/ui/netlab/NetLab');
    let exit: (() => void) | null = null;
    const lab = new NetLab(root as unknown as HTMLElement, () => {
      const cb = exit;
      exit = null;
      cb?.();
    });
    return {
      open: (onExit: () => void) => {
        exit = onExit;
        lab.open();
      },
      close: () => lab.close(),
      get isOpen() {
        return lab.isOpen;
      },
    };
  },
  // G5d: PC-Montage (Arbeitsschritte, Teilewahl, Funktionstest). Die 3D-Vorschau des Hauptspiels (WebGL) gibt es im
  // Kern nicht – das Modell entsteht mit einfachen Materialien und wird nicht übertragen; Godot zeigt die Teile.
  // Aktionen wie in Game.ts (fertigstellen, Kundengerät zurückgeben, Großhandel öffnen).
  pcbuild: async (root) => {
    const { PcBuilder } = await import('@/ui/pcbuild/PcBuilder');
    const { MeshStandardMaterial } = await import('three');
    const { buildSummary, buildValue } = await import('@/systems/pcbuild/rules');
    const { finishDesktopRepair } = await import('@/systems/repair/devices');
    const { returnDevice } = await import('@/systems/tickets/tickets');
    const matCache = new Map<string | symbol, unknown>();
    const mats = new Proxy({}, { get: (_t, k) => matCache.get(k) ?? (matCache.set(k, new MeshStandardMaterial({ color: 0x888888 })), matCache.get(k)) });
    let exit: (() => void) | null = null;
    const pb = new PcBuilder(root as unknown as HTMLElement, () => mats as never, {
      onClose: () => {
        const cb = exit;
        exit = null;
        cb?.();
      },
      openShop: () => {
        pcGoto = 'wholesale';
        pb.close();
      },
      finish: (b) => {
        const s = gameStore.getState();
        s.bumpStat('pcsBuilt');
        const grade = b.test?.grade ?? 'ausreichend';
        const factor = ({ 'sehr gut': 1, gut: 0.85, befriedigend: 0.7, ausreichend: 0.55 } as Record<string, number>)[grade] ?? 0.5;
        const helpFactor = b.helpUsed >= 3 ? 0.5 : 1;
        const xp = Math.round(120 * factor * helpFactor);
        const n = s.builtPcs.length + 1;
        s.addBuiltPc({ id: b.id, name: `${b.name} #${n}`, parts: Object.values(b.parts).filter((x): x is string => !!x), summary: buildSummary(b), value: buildValue(b), grade, day: s.time.day });
        s.setPcBuild(null);
        s.setFlag('pc-built');
        s.addXp(xp);
        s.addReputation(grade === 'sehr gut' ? 3 : 1);
        notify(`Note ${grade} · +${xp} XP${helpFactor < 1 ? ' (Lösungshilfe genutzt)' : ''}`, 'success', `${b.name} #${n} fertiggestellt`);
      },
      returnDevice: (b) => {
        const used = (Object.keys(b.parts) as (keyof typeof b.parts)[]).filter((sl) => b.owner?.[sl] === 'stock').map((sl) => b.parts[sl]!);
        gameStore.getState().setPcBuild(null);
        const t = b.ticketId ? gameStore.getState().tickets.find((x) => x.id === b.ticketId) : undefined;
        if (t?.deviceId) finishDesktopRepair(b, used);
        else if (b.ticketId) returnDevice(b.ticketId, used);
      },
    });
    return {
      open: (onExit: () => void) => {
        exit = onExit;
        pcGoto = '';
        pb.open();
      },
      close: () => pb.close(),
      get isOpen() {
        return pb.isOpen;
      },
    };
  },
  // G5e: Keller (Schattenmarkt, Zugriffsprogramm, Wallet, Arbeitsbank, Lager, Nachtgeschäft) – open(tab, onExit)
  keller: async (root) => {
    const { UndergroundUI } = await import('@/ui/underground/UndergroundUI');
    const ui = new UndergroundUI(root as unknown as HTMLElement);
    return {
      open: (onExit: () => void, tab?: unknown) => ui.open(typeof tab === 'string' ? tab : undefined, onExit),
      close: () => ui.close(),
      get isOpen() {
        return ui.isOpen;
      },
    };
  },
};

async function panel(kind: string): Promise<Panel> {
  let p = panels.get(kind);
  if (!p) {
    const make = PANEL_FACTORY[kind];
    if (!make) throw new Error(`Unbekannte Oberfläche: ${kind}`);
    const root = new ShimElement('DIV');
    p = { root, inst: await make(root), open: false };
    panels.set(kind, p);
  }
  return p;
}

function snapshot(kind: string, p: Panel) {
  beginScope(`panel:${kind}`);
  let blocks: Block[];
  try {
    blocks = convert(p.root);
  } catch (err) {
    console.error(`[Oberfläche ${kind}] Fehler beim Übersetzen`, err);
    blocks = [{ type: 'text', text: 'Diese Oberfläche konnte nicht angezeigt werden.', style: 'err' }];
  }
  // laufendes Minispiel → Godot holt schneller Momentaufnahmen
  const live = !!p.root.querySelector('.hk');
  const goto = kind === 'pcbuild' && !p.inst.isOpen ? pcGoto : '';
  return { kind, open: p.open && p.inst.isOpen, blocks, live, goto };
}

/** Werkzeugfenster öffnen; weitere Argumente wie open() der Klasse (z. B. Modus des Server-Managers) */
export async function panelOpen(kind: unknown, ...args: unknown[]) {
  const k = String(kind);
  const p = await panel(k);
  p.open = true;
  p.inst.open(() => (p.open = false), ...args.filter((a) => a !== null && a !== undefined && a !== ''));
  return snapshot(k, p);
}

/** Momentaufnahme (z. B. nach Änderungen des Spielstands) */
export async function panelView(kind: unknown) {
  const k = String(kind);
  return snapshot(k, await panel(k));
}

/** Ereignis im Werkzeugfenster: Element-Nummer, Formularwerte, Wert, Taste (z. B. „Enter“) */
export async function panelEvent(kind: unknown, id: unknown, forms_: unknown, value: unknown, key: unknown) {
  const k = String(kind);
  const p = await panel(k);
  fire(scopes.get(`panel:${k}`), id, forms_, value, key);
  return snapshot(k, p);
}

/** Zeigerereignis (pointerdown/pointermove/pointerup) in SVG-Koordinaten an ein Element des Werkzeugfensters */
export async function panelPointer(kind: unknown, id: unknown, type: unknown, x: unknown, y: unknown) {
  const k = String(kind);
  const p = await panel(k);
  const el = scopes.get(`panel:${k}`)?.handlers.get(Number(id));
  const t = String(type);
  if (el && ['pointerdown', 'pointermove', 'pointerup', 'click'].includes(t)) el.dispatch(t, { clientX: Number(x), clientY: Number(y), pointerId: 1, button: 0 });
  return snapshot(k, p);
}

/** Taste an das Werkzeugfenster (Minispiele hören auf document keydown, z. B. Leertaste) */
export async function panelKey(kind: unknown, code: unknown) {
  const k = String(kind);
  const p = await panel(k);
  const c = String(code);
  (globalThis as unknown as { document: { dispatchKey(code: string, key: string): void } }).document.dispatchKey(c, c === 'Space' ? ' ' : c);
  return snapshot(k, p);
}

/** Werkzeugfenster schließen (Esc in Godot) */
export async function panelClose(kind: unknown) {
  const p = panels.get(String(kind));
  if (p?.inst.isOpen) p.inst.close();
  if (p) p.open = false;
  return true;
}
