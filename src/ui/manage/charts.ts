import { clear, h } from '../dom';

/**
 * Schlanke SVG-Diagramme für das Firmenmenü.
 * Regeln (dataviz): dünne Linien (2 px), Marker ≥ 8 px, zurückhaltendes Raster,
 * Beschriftungen in Textfarben, Hover-Tooltip, Legende ab 2 Reihen, Tabellenansicht.
 * Palette (gegen die dunkle Oberfläche #0f151e validiert): Blau #3b8cff, Orange #d9772e.
 */
export const SERIES = { blue: '#3b8cff', orange: '#d9772e' };

const PAD = { l: 64, r: 16, t: 14, b: 28 };
const NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.5; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function frame(W: number, height: number) {
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${height}`, class: 'chart-svg', role: 'img' });
  const tip = h('div', { class: 'chart-tip hidden' });
  const wrap = h('div', { class: 'chart' });
  wrap.append(svg as unknown as Node, tip);
  /** Mausposition in viewBox-Koordinaten */
  const toLocal = (e: MouseEvent) => {
    const r = svg.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * height, px: e.clientX - r.left, py: e.clientY - r.top, w: r.width };
  };
  const showTip = (html: string, px: number, py: number, w: number) => {
    tip.innerHTML = html;
    tip.classList.remove('hidden');
    const left = Math.min(Math.max(8, px + 12), w - 180);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(0, py - 40)}px`;
  };
  const hideTip = () => tip.classList.add('hidden');
  return { svg, wrap, toLocal, showTip, hideTip };
}

function yAxis(W: number, svg: SVGSVGElement, ticks: number[], y: (v: number) => number, fmt: (v: number) => string): void {
  for (const t of ticks) {
    svg.append(svgEl('line', { x1: PAD.l, x2: W - PAD.r, y1: y(t), y2: y(t), class: 'grid' }));
    const label = svgEl('text', { x: PAD.l - 8, y: y(t) + 4, class: 'axis', 'text-anchor': 'end' });
    label.textContent = fmt(t);
    svg.append(label);
  }
}

/** Wertetabelle als zugängliche Alternative zum Diagramm */
function tableView(headers: string[], rows: string[][]): HTMLElement {
  return h(
    'details',
    { class: 'chart-table' },
    h('summary', {}, 'Werte als Tabelle'),
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, ...headers.map((x) => h('th', {}, x)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, c))))),
    ),
  );
}

/**
 * Zeichnet ein Diagramm in der tatsächlichen Breite seines Containers (Schrift bleibt lesbar)
 * und zeichnet bei Größenänderung neu.
 */
function responsive(draw: (width: number) => HTMLElement, table: HTMLElement | null, legend?: HTMLElement): HTMLElement {
  const host = h('div', { class: 'chart-host' });
  const box = h('div');
  if (legend) host.append(legend);
  host.append(box);
  if (table) host.append(table);
  let last = 0;
  const render = (w: number) => {
    const width = Math.max(260, Math.round(w));
    if (Math.abs(width - last) < 4) return;
    last = width;
    clear(box);
    box.append(draw(width));
  };
  render(560);
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) render(w);
      if (!host.isConnected && last) ro.disconnect();
    });
    ro.observe(host);
  }
  return host;
}

/** Liniendiagramm mit einer Reihe (Titel benennt die Reihe, daher keine Legende) */
export function lineChart(
  points: { x: number; y: number; label: string }[],
  opts: { height?: number; format: (v: number) => string; xLabel: (x: number) => string; title: string },
): HTMLElement {
  if (points.length === 0) return h('div', { class: 'chart-empty' }, 'Noch keine Daten.');
  return responsive((W) => drawLine(W, points, opts), tableView(['Zeitpunkt', opts.title], points.map((p) => [p.label, opts.format(p.y)])));
}

function drawLine(
  W: number,
  points: { x: number; y: number; label: string }[],
  opts: { height?: number; format: (v: number) => string; xLabel: (x: number) => string; title: string },
): HTMLElement {
  const height = opts.height ?? 200;
  const { svg, wrap, toLocal, showTip, hideTip } = frame(W, height);
  svg.setAttribute('aria-label', opts.title);

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs, minX + 1);
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys));
  const minY = ticks[0];
  const maxY = ticks[ticks.length - 1];
  const x = (v: number) => PAD.l + ((v - minX) / (maxX - minX)) * (W - PAD.l - PAD.r);
  const y = (v: number) => height - PAD.b - ((v - minY) / (maxY - minY || 1)) * (height - PAD.t - PAD.b);

  yAxis(W, svg, ticks, y, opts.format);
  // X-Beschriftung: erster, letzter und ggf. mittlerer Punkt
  const xTicks = [...new Set([points[0], points[Math.floor(points.length / 2)], points[points.length - 1]])];
  for (const p of xTicks) {
    const t = svgEl('text', { x: x(p.x), y: height - 8, class: 'axis', 'text-anchor': 'middle' });
    t.textContent = opts.xLabel(p.x);
    svg.append(t);
  }

  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  // dezente Fläche unter der Linie
  svg.append(
    svgEl('path', {
      d: `${d} L${x(points[points.length - 1].x)},${y(minY)} L${x(points[0].x)},${y(minY)} Z`,
      fill: SERIES.blue,
      opacity: 0.1,
    }),
  );
  svg.append(svgEl('path', { d, fill: 'none', stroke: SERIES.blue, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  const last = points[points.length - 1];
  svg.append(svgEl('circle', { cx: x(last.x), cy: y(last.y), r: 4.5, fill: SERIES.blue, stroke: '#0f151e', 'stroke-width': 2 }));

  // Hover: Fadenkreuz + Tooltip am nächsten Punkt
  const cross = svgEl('line', { y1: PAD.t, y2: height - PAD.b, class: 'crosshair-line', visibility: 'hidden' });
  const dot = svgEl('circle', { r: 5, fill: SERIES.blue, stroke: '#0f151e', 'stroke-width': 2, visibility: 'hidden' });
  svg.append(cross, dot);
  svg.addEventListener('mousemove', (e) => {
    const m = toLocal(e);
    let best = points[0];
    for (const p of points) if (Math.abs(x(p.x) - m.x) < Math.abs(x(best.x) - m.x)) best = p;
    cross.setAttribute('x1', String(x(best.x)));
    cross.setAttribute('x2', String(x(best.x)));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', String(x(best.x)));
    dot.setAttribute('cy', String(y(best.y)));
    dot.setAttribute('visibility', 'visible');
    showTip(`<div class="tt-k">${best.label}</div><div class="tt-v">${opts.format(best.y)}</div>`, m.px, m.py, m.w);
  });
  svg.addEventListener('mouseleave', () => {
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    hideTip();
  });

  return wrap;
}

/** Gruppiertes Balkendiagramm mit zwei Reihen (Legende + Hover pro Balken) */
export function groupedBars(
  groups: { label: string; values: [number, number] }[],
  series: [{ name: string; color: string }, { name: string; color: string }],
  opts: { height?: number; format: (v: number) => string; title: string },
): HTMLElement {
  const legend = h('div', { class: 'chart-legend' }, ...series.map((s) => h('span', {}, h('i', { style: `background:${s.color}` }), s.name)));
  const table = tableView(['Tag', series[0].name, series[1].name], groups.map((g) => [g.label, opts.format(g.values[0]), opts.format(g.values[1])]));
  return responsive((W) => drawBars(W, groups, series, opts), table, legend);
}

function drawBars(
  W: number,
  groups: { label: string; values: [number, number] }[],
  series: [{ name: string; color: string }, { name: string; color: string }],
  opts: { height?: number; format: (v: number) => string; title: string },
): HTMLElement {
  const height = opts.height ?? 200;
  const { svg, wrap, toLocal, showTip, hideTip } = frame(W, height);
  svg.setAttribute('aria-label', opts.title);
  const max = Math.max(1, ...groups.flatMap((g) => g.values));
  const ticks = niceTicks(0, max);
  const top = ticks[ticks.length - 1];
  const y = (v: number) => height - PAD.b - (v / top) * (height - PAD.t - PAD.b);
  yAxis(W, svg, ticks, y, opts.format);

  const slot = (W - PAD.l - PAD.r) / Math.max(1, groups.length);
  const barW = Math.min(22, (slot - 14) / 2);
  groups.forEach((g, gi) => {
    const cx = PAD.l + slot * gi + slot / 2;
    g.values.forEach((v, si) => {
      const bx = cx + (si === 0 ? -barW - 1 : 1); // 2 px Abstand zwischen den Balken
      const by = y(v);
      const bh = Math.max(0, y(0) - by);
      if (bh > 0.5) {
        const r = Math.min(4, bh, barW / 2);
        // oben abgerundet, unten an der Grundlinie gerade
        const path = `M${bx},${y(0)} V${by + r} Q${bx},${by} ${bx + r},${by} H${bx + barW - r} Q${bx + barW},${by} ${bx + barW},${by + r} V${y(0)} Z`;
        svg.append(svgEl('path', { d: path, fill: series[si].color }));
      }
      // großzügiger Trefferbereich für den Tooltip
      const hit = svgEl('rect', { x: bx, y: PAD.t, width: barW, height: height - PAD.t - PAD.b, fill: 'transparent' });
      hit.addEventListener('mousemove', (e) => {
        const m = toLocal(e as MouseEvent);
        showTip(`<div class="tt-k">${g.label} · ${series[si].name}</div><div class="tt-v">${opts.format(v)}</div>`, m.px, m.py, m.w);
      });
      hit.addEventListener('mouseleave', hideTip);
      svg.append(hit);
    });
    const t = svgEl('text', { x: cx, y: height - 8, class: 'axis', 'text-anchor': 'middle' });
    t.textContent = g.label;
    svg.append(t);
  });
  svg.append(svgEl('line', { x1: PAD.l, x2: W - PAD.r, y1: y(0), y2: y(0), class: 'baseline' }));

  return wrap;
}
