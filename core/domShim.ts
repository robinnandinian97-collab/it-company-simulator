/**
 * G5c: Minimaler DOM-Ersatz für den Spielkern (Node). Damit laufen die vorhandenen HTML-Ansichten der Oberfläche
 * (src/ui/manage …) unverändert im Kern; core/uiBridge.ts wandelt den erzeugten Baum in Ansichtsblöcke für Godot
 * und hält die Ereignis-Handler (Klick, Auswahl, Eingabe) – die Logik bleibt so vollständig in TypeScript.
 *
 * Unterstützt genau das, was die Ansichten nutzen: Elemente/Textknoten, Klassen, Attribute, data-*, style, Ereignisse,
 * value/checked/disabled, innerHTML (als Rohtext), SVG (für Diagramme, als Markup serialisiert), querySelector(All)
 * nach Tag/Klasse. Keine Layout-Berechnung (getBoundingClientRect liefert eine feste Fläche).
 */

type Listener = (e: unknown) => void;

export class ShimNode {
  parentNode: ShimElement | null = null;
  childNodes: ShimNode[] = [];
  constructor(public nodeType: number) {}
  get parentElement(): ShimElement | null {
    return this.parentNode;
  }
  get firstChild(): ShimNode | null {
    return this.childNodes[0] ?? null;
  }
  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.childNodes = [];
    if (v !== '' && v != null) this.appendChild(new ShimText(String(v)));
  }
  appendChild<T extends ShimNode>(c: T): T {
    if (c instanceof ShimFragment) {
      for (const x of [...c.childNodes]) this.appendChild(x);
      return c;
    }
    c.parentNode?.removeChild(c);
    c.parentNode = this as unknown as ShimElement;
    this.childNodes.push(c);
    return c;
  }
  removeChild<T extends ShimNode>(c: T): T {
    const i = this.childNodes.indexOf(c);
    if (i >= 0) this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  insertBefore<T extends ShimNode>(c: T, ref: ShimNode | null): T {
    if (!ref) return this.appendChild(c);
    c.parentNode?.removeChild(c);
    const i = this.childNodes.indexOf(ref);
    c.parentNode = this as unknown as ShimElement;
    this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, c);
    return c;
  }
  append(...nodes: (ShimNode | string)[]): void {
    for (const n of nodes) this.appendChild(typeof n === 'string' ? new ShimText(n) : n);
  }
  prepend(...nodes: (ShimNode | string)[]): void {
    for (const n of nodes.reverse()) this.insertBefore(typeof n === 'string' ? new ShimText(n) : n, this.firstChild);
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }
  replaceChildren(...nodes: (ShimNode | string)[]): void {
    for (const c of [...this.childNodes]) this.removeChild(c);
    this.append(...nodes);
  }
  cloneNode(): ShimNode {
    return this;
  }
}

export class ShimText extends ShimNode {
  constructor(public data: string) {
    super(3);
  }
  override get textContent(): string {
    return this.data;
  }
  override set textContent(v: string) {
    this.data = String(v);
  }
}

export class ShimFragment extends ShimNode {
  constructor() {
    super(11);
  }
}

class ClassList {
  constructor(private el: ShimElement) {}
  private get list(): string[] {
    return this.el.className.split(/\s+/).filter(Boolean);
  }
  add(...c: string[]): void {
    this.el.className = [...new Set([...this.list, ...c])].join(' ');
  }
  remove(...c: string[]): void {
    this.el.className = this.list.filter((x) => !c.includes(x)).join(' ');
  }
  contains(c: string): boolean {
    return this.list.includes(c);
  }
  toggle(c: string, force?: boolean): boolean {
    const on = force ?? !this.contains(c);
    if (on) this.add(c);
    else this.remove(c);
    return on;
  }
  get length(): number {
    return this.list.length;
  }
  item(i: number): string | null {
    return this.list[i] ?? null;
  }
  get 0(): string | undefined {
    return this.list[0];
  }
}

export class ShimElement extends ShimNode {
  className = '';
  attrs: Record<string, string> = {};
  listeners: Record<string, Listener[]> = {};
  style: Record<string, string> & { setProperty?: (k: string, v: string) => void } = {};
  dataset: Record<string, string> = {};
  classList = new ClassList(this);
  value = '';
  checked = false;
  disabled = false;
  selected = false;
  innerHTMLRaw = '';
  scrollTop = 0;
  scrollLeft = 0;
  scrollHeight = 0;
  tabIndex = 0;
  title = '';
  constructor(
    public tagName: string,
    public ns = '',
  ) {
    super(1);
    this.style.setProperty = (k: string, v: string) => {
      this.style[k] = v;
    };
  }
  get nodeName(): string {
    return this.tagName;
  }
  get children(): ShimElement[] {
    return this.childNodes.filter((c): c is ShimElement => c instanceof ShimElement);
  }
  get childElementCount(): number {
    return this.children.length;
  }
  get firstElementChild(): ShimElement | null {
    return this.children[0] ?? null;
  }
  get lastElementChild(): ShimElement | null {
    return this.children[this.children.length - 1] ?? null;
  }
  get previousElementSibling(): ShimElement | null {
    const sib = this.parentNode?.children ?? [];
    return sib[sib.indexOf(this) - 1] ?? null;
  }
  get nextElementSibling(): ShimElement | null {
    const sib = this.parentNode?.children ?? [];
    const i = sib.indexOf(this);
    return i >= 0 ? sib[i + 1] ?? null : null;
  }
  get id(): string {
    return this.attrs.id ?? '';
  }
  set id(v: string) {
    this.attrs.id = v;
  }
  get innerHTML(): string {
    return this.innerHTMLRaw;
  }
  set innerHTML(v: string) {
    this.childNodes = [];
    this.innerHTMLRaw = '';
    const raw = String(v);
    // ein einzelnes Element (z. B. SVG-Symbol aus icon()) als Kind anlegen, Inhalt als Rohtext
    const m = /^\s*<(\w+)([^>]*)>([\s\S]*)<\/>\s*$/.exec(raw);
    if (m) {
      const el = new ShimElement(m[1] === 'svg' ? 'svg' : m[1].toUpperCase(), m[1] === 'svg' ? 'http://www.w3.org/2000/svg' : '');
      for (const a of m[2].matchAll(/([\w-]+)="([^"]*)"/g)) el.setAttribute(a[1], a[2]);
      el.innerHTMLRaw = m[3];
      this.appendChild(el);
    } else if (/</.test(raw)) this.innerHTMLRaw = raw;
    else if (raw) this.appendChild(new ShimText(raw));
  }
  get options(): ShimElement[] {
    return this.children.filter((c) => c.tagName === 'OPTION');
  }
  get selectedIndex(): number {
    return Math.max(0, this.options.findIndex((o) => o.attrs.value === this.value || o.value === this.value));
  }
  setAttribute(k: string, v: string): void {
    if (k === 'class') this.className = v;
    else if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())] = v;
    else if (k === 'value') this.value = v;
    else if (k === 'checked') this.checked = true;
    else if (k === 'disabled') this.disabled = true;
    else if (k === 'selected') this.selected = true;
    else if (k === 'style') {
      for (const part of v.split(';')) {
        const [a, b] = part.split(':');
        if (a && b) this.style[a.trim()] = b.trim();
      }
      this.attrs.style = v;
      return;
    }
    this.attrs[k] = String(v);
    if (this.tagName === 'OPTION' && k === 'value') this.value = v;
  }
  getAttribute(k: string): string | null {
    if (k === 'class') return this.className;
    return this.attrs[k] ?? null;
  }
  hasAttribute(k: string): boolean {
    return k in this.attrs;
  }
  removeAttribute(k: string): void {
    delete this.attrs[k];
    if (k === 'disabled') this.disabled = false;
  }
  setAttributeNS(_ns: string | null, k: string, v: string): void {
    this.attrs[k] = String(v);
  }
  addEventListener(type: string, fn: Listener): void {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }
  dispatch(type: string, extra: Record<string, unknown> = {}): void {
    const ev = { type, target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, key: '', ...extra };
    for (const fn of this.listeners[type] ?? []) fn(ev);
  }
  focus(): void {}
  blur(): void {}
  // SVG: Godot liefert Zeigerpositionen bereits in SVG-Koordinaten → Einheitsmatrix
  createSVGPoint() {
    return { x: 0, y: 0, matrixTransform(this: { x: number; y: number }) { return { x: this.x, y: this.y }; } };
  }
  getScreenCTM() {
    return { inverse() { return this; } };
  }
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  click(): void {
    this.dispatch('click');
  }
  scrollIntoView(): void {}
  getBoundingClientRect() {
    return { x: 0, y: 0, left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
  }
  get offsetWidth(): number {
    return 800;
  }
  get offsetHeight(): number {
    return 600;
  }
  closest(sel: string): ShimElement | null {
    for (let e: ShimElement | null = this; e; e = e.parentNode) if (matches(e, sel)) return e;
    return null;
  }
  matches(sel: string): boolean {
    return matches(this, sel);
  }
  querySelectorAll(sel: string): ShimElement[] {
    const out: ShimElement[] = [];
    const sels = sel.split(',').map((x) => x.trim());
    const walk = (e: ShimElement) => {
      for (const c of e.children) {
        if (sels.some((s) => matches(c, s))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): ShimElement | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  /** SVG/HTML-Markup (für Diagramme) */
  outer(): string {
    const all: Record<string, string> = { ...this.attrs };
    if (this.className) all.class = this.className;
    if (!this.ns) delete all.style;
    const attrs = Object.entries(all)
      .map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`)
      .join('');
    const cls = '';
    const tag = this.tagName.toLowerCase();
    const inner = this.innerHTMLRaw || this.childNodes.map((c) => (c instanceof ShimElement ? c.outer() : escapeXml(c.textContent))).join('');
    return `<${tag}${cls}${attrs}>${inner}</${tag}>`;
  }
}

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Einfache Selektoren: tag, .klasse, tag.klasse, [attr], [attr="x"] – Nachfahren-Kombinator wird ignoriert (letzter Teil zählt) */
function matches(e: ShimElement, sel: string): boolean {
  const last = sel.trim().split(/\s+/).pop() ?? '';
  const m = /^([a-zA-Z0-9*]*)((?:\.[\w-]+)*)((?:\[[^\]]+\])*)(?::.*)?$/.exec(last);
  if (!m) return false;
  const [, tag, classes, attrs] = m;
  if (tag && tag !== '*' && e.tagName !== tag.toUpperCase()) return false;
  for (const c of classes.split('.').filter(Boolean)) if (!e.classList.contains(c)) return false;
  for (const a of attrs.match(/\[[^\]]+\]/g) ?? []) {
    const [k, v] = a.slice(1, -1).split('=');
    const val = k.startsWith('data-') ? e.dataset[k.slice(5).replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())] : e.attrs[k];
    if (val === undefined) return false;
    if (v !== undefined && val !== v.replace(/^["']|["']$/g, '')) return false;
  }
  return true;
}

/** Globales document/window für Module, die beim Laden darauf zugreifen (nur im Kern, nur wenn keins da ist) */
export function installDomShim(): void {
  const g = globalThis as Record<string, unknown>;
  if (g.document) return;
  const body = new ShimElement('BODY');
  // Tasten-Listener des Dokuments (Minispiele hören auf document keydown) – Godot leitet Tasten weiter
  const docListeners: Record<string, ((e: unknown) => void)[]> = {};
  g.requestAnimationFrame ??= (fn: (t: number) => void) => setTimeout(() => fn(performance.now()), 16);
  g.cancelAnimationFrame ??= (id: ReturnType<typeof setTimeout>) => clearTimeout(id);
  g.document = {
    dispatchKey(code: string, key: string) {
      const ev = { type: 'keydown', code, key, preventDefault() {}, stopPropagation() {} };
      for (const fn of [...(docListeners.keydown ?? [])]) fn(ev);
    },
    createElement: (t: string) => new ShimElement(t.toUpperCase()),
    createElementNS: (ns: string, t: string) => new ShimElement(t, ns),
    createTextNode: (t: string) => new ShimText(String(t)),
    createDocumentFragment: () => new ShimFragment(),
    body,
    documentElement: body,
    addEventListener(type: string, fn: (e: unknown) => void) {
      (docListeners[type] ??= []).push(fn);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      docListeners[type] = (docListeners[type] ?? []).filter((f) => f !== fn);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    activeElement: null,
  };
  // Minimales window (ohne ResizeObserver, Speicher …) – Ansichten prüfen z. B. 'ResizeObserver' in window
  g.window ??= { setTimeout, clearTimeout, setInterval, clearInterval, addEventListener() {}, removeEventListener() {} };
  g.HTMLElement ??= ShimElement;
  g.Element ??= ShimElement;
  g.Node ??= ShimNode;
}
