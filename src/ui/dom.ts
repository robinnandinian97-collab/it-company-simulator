/** Kleine DOM-Helfer ohne Framework-Abhängigkeit. */

type Attrs = Record<string, string | number | boolean | undefined | ((e: Event) => void)>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'class') {
      el.className = String(value);
    } else if (key === 'html') {
      el.innerHTML = String(value);
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

export function append(el: HTMLElement, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/**
 * Stabiler Schlüssel eines Elements innerhalb von `root`: Pfad aus Tag + erster Klasse + Index unter
 * gleichartigen Geschwistern. Ein Element mit `data-scroll-key` beendet den Pfad mit diesem Schlüssel –
 * so lässt sich festlegen, dass z. B. die Detailansicht eines *anderen* Tickets oben beginnt.
 */
function scrollKey(el: Element, root: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e && e !== root; e = e.parentElement) {
    const own = (e as HTMLElement).dataset?.scrollKey;
    if (own) {
      parts.push(`#${own}`);
      continue;
    }
    const sig = `${e.tagName}.${e.classList[0] ?? ''}`;
    let i = 0;
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (`${s.tagName}.${s.classList[0] ?? ''}` === sig) i++;
    parts.push(`${sig}:${i}`);
  }
  return parts.reverse().join('>');
}

/**
 * Inhalt eines Bereichs neu aufbauen, ohne dass Scrollpositionen verloren gehen.
 *
 * Die Oberflächen zeichnen bei Spielaktualisierungen ihren Inhalt neu (clear + neu erzeugen). Dabei entstehen
 * auch verschachtelte Scrollbereiche (Ticketliste, Detailansicht, Seitenleisten …) neu – ein neues Element
 * beginnt immer bei scrollTop 0, die Ansicht „springt nach oben“. keepScroll merkt sich vorher die Position
 * von `root` und allen gescrollten Unterelementen und überträgt sie danach auf die neuen Elemente an derselben
 * Stelle der Struktur.
 */
export function keepScroll(root: HTMLElement, rebuild: () => void): void {
  const saved = new Map<string, [number, number]>();
  root.querySelectorAll<HTMLElement>('*').forEach((el) => {
    if (el.scrollTop || el.scrollLeft) saved.set(scrollKey(el, root), [el.scrollTop, el.scrollLeft]);
  });
  const top = root.scrollTop;
  const left = root.scrollLeft;
  rebuild();
  root.scrollTop = top;
  root.scrollLeft = left;
  if (!saved.size) return;
  root.querySelectorAll<HTMLElement>('*').forEach((el) => {
    if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) return;
    const pos = saved.get(scrollKey(el, root));
    if (pos) {
      el.scrollTop = pos[0];
      el.scrollLeft = pos[1];
    }
  });
}

/** Inline-SVG-Icons (Linienstil, 24px Raster) */
export const ICONS: Record<string, string> = {
  mail: '<path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/>',
  server: '<rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/><path d="M8 6.5h.01M8 17.5h.01M12 6.5h4M12 17.5h4"/>',
  cart: '<path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M12 15h5"/>',
  building: '<path d="M4 20V6l8-3 8 3v14"/><path d="M9 20v-4h6v4M8 9h2M14 9h2M8 13h2M14 13h2"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
  note: '<path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M8 12h8M8 16h6"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 7.3a8 8 0 1 0 11.4 0"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  euro: '<path d="M17 6.5A7 7 0 1 0 17 17.5"/><path d="M4 10h9M4 14h9"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  level: '<path d="M4 20h16M6 16l4-6 4 3 4-7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
};

export function icon(name: keyof typeof ICONS | string, size = 18): SVGSVGElement {
  const wrapper = document.createElement('span');
  wrapper.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
  return wrapper.firstElementChild as SVGSVGElement;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
