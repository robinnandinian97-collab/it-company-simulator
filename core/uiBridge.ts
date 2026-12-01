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
/** Handler und Formularelemente der letzten Darstellung (Nummer → Element) */
let handlers = new Map<number, ShimElement>();
let forms = new Map<number, ShimElement>();
let nextId = 1;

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
  handlers = new Map();
  forms = new Map();
  nextId = 1;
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
  const f = (forms_ && typeof forms_ === 'object' ? forms_ : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(f)) {
    const el = forms.get(Number(k));
    if (!el) continue;
    if (el.attrs.type === 'checkbox' || el.attrs.type === 'radio') el.checked = !!v;
    else el.value = String(v);
  }
  const el = handlers.get(Number(id));
  if (el) {
    if (value !== undefined && value !== null) {
      if (el.attrs.type === 'checkbox' || el.attrs.type === 'radio') el.checked = value === true || value === 'true';
      else el.value = String(value);
    }
    const isForm = el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
    if (isForm) {
      el.dispatch('input');
      el.dispatch('change');
    } else el.dispatch('click');
  }
  return menuRender();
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
  const id = nextId++;
  handlers.set(id, e);
  return { label: text(e) || e.title || e.attrs['aria-label'] || '…', h: id, primary: /\bprimary\b/.test(cls(e)), disabled: e.disabled, active: has(e, 'active') };
}

function form(e: ShimElement): Block {
  const id = nextId++;
  forms.set(id, e);
  if (Object.keys(e.listeners).length) handlers.set(id, e);
  const live = Object.keys(e.listeners).length > 0;
  if (e.tagName === 'SELECT') {
    return { type: 'select', name: String(id), live, options: e.options.map((o) => ({ id: o.value || o.attrs.value || text(o), label: text(o) })), value: e.value || e.options.find((o) => o.selected)?.value || e.options[0]?.value || '' };
  }
  const kind = e.tagName === 'TEXTAREA' ? 'textarea' : e.attrs.type ?? 'text';
  return { type: 'input', name: String(id), live, kind, value: kind === 'checkbox' || kind === 'radio' ? e.checked : e.value, min: e.attrs.min, max: e.attrs.max, step: e.attrs.step, placeholder: e.attrs.placeholder ?? '' };
}

/** SVG-Diagramm: Klassen der Stilvorlage (manage.css) als Attribute, damit Godot es ohne CSS zeichnet */
const SVG_STYLE: Record<string, string> = {
  grid: 'stroke="#2a3644" stroke-width="1"',
  baseline: 'stroke="#4a5a6e" stroke-width="1"',
  axis: 'fill="#8a97a8" font-size="11" font-family="sans-serif"',
  'crosshair-line': 'stroke="none"',
};
function svgMarkup(e: ShimElement): string {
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
    return [{ type: 'image', svg: svgMarkup(e) }];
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
