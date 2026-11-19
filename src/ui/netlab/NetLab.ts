import './netlab.css';
import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import {
  DEVICE_INFO,
  ISP,
  connect,
  createDevice,
  emptyTopology,
  linksAt,
  peerOf,
  removeDevice,
  type Device,
  type DeviceType,
  type FwRule,
  type L3If,
  type Link,
  type Topology,
} from '@/systems/network/model';
import { TEST_PORT, buildNetwork, evaluateGoals, isIp, runTest, type Network, type TestResult, type TestType } from '@/systems/network/sim';
import { EXERCISES, taskById, type LabTask } from '@/systems/network/exercises';
import { markSolved } from '@/systems/tickets/tickets';
import { projectHere } from '@/systems/field/fieldservice';
import { clear, h, icon , keepScroll } from '../dom';

type Mode = 'exercise' | 'sandbox' | 'project';
type Tool = 'select' | 'cable' | 'delete';
type SideTab = 'task' | 'device' | 'test';

const NS = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
const W = 1200;
const H = 760;
const PALETTE: DeviceType[] = ['router', 'switch', 'mswitch', 'firewall', 'ap', 'server', 'pc', 'printer', 'nas', 'internet'];

/**
 * Netzwerk-Labor: Topologie-Editor (Geräte platzieren, verkabeln, konfigurieren),
 * Verbindungstests mit Pfadanzeige, Übungen mit Zielen und Kundenprojekte.
 */
export class NetLab {
  private readonly overlay: HTMLDivElement;
  private readonly tabs: HTMLDivElement;
  private readonly toolbar: HTMLDivElement;
  private readonly svgEl: SVGSVGElement;
  private readonly side: HTMLDivElement;
  private readonly palette: HTMLDivElement;
  private mode: Mode = 'exercise';
  private exerciseId = EXERCISES[0].id;
  private tool: Tool = 'select';
  private selected: string | null = null;
  private cableFrom: string | null = null;
  private sideTab: SideTab = 'task';
  private test: { from: string; to: string; type: TestType; result: TestResult | null } = { from: '', to: '', type: 'ping', result: null };
  private help: Record<string, number> = {};
  private message: { kind: 'error' | 'ok' | 'info'; text: string } | null = null;
  private drag: { id: string; dx: number; dy: number; moved: boolean } | null = null;

  constructor(parent: HTMLElement, private readonly onClose: () => void) {
    this.tabs = h('div', { class: 'nl-tabs' });
    this.toolbar = h('div', { class: 'nl-toolbar' });
    this.palette = h('div', { class: 'nl-palette' });
    this.svgEl = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'nl-svg', preserveAspectRatio: 'xMidYMid meet' });
    this.side = h('div', { class: 'nl-side' });
    const head = h(
      'div',
      { class: 'nl-head' },
      h('div', { class: 'nl-title' }, icon('terminal', 18), h('div', {}, h('b', {}, 'Netzwerk-Labor'), h('div', { class: 'mg-muted' }, 'Planen · Verkabeln · Konfigurieren · Testen'))),
      this.tabs,
      h('button', { class: 'icon-btn', title: 'Schließen (ESC)', 'aria-label': 'Schließen', onclick: () => this.close() }, icon('close', 18)),
    );
    const canvasWrap = h('div', { class: 'nl-canvas' }, this.toolbar);
    canvasWrap.append(this.svgEl as unknown as Node);
    const win = h('div', { class: 'nl-window', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Netzwerk-Labor' }, head, h('div', { class: 'nl-body' }, this.palette, canvasWrap, this.side));
    this.overlay = h('div', { class: 'overlay nl-overlay hidden' }, win);
    parent.append(this.overlay);
    this.bindCanvas();
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select');
      if (typing) return;
      if (e.key === 'Delete' && this.selected) this.deleteSelected();
    });
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(): void {
    const lab = gameStore.getState().lab;
    // Außendienstprojekte nur beim Kunden vor Ort
    const here = !!lab.project && projectHere(lab.project.ticketId);
    if (here) this.mode = 'project';
    else if (this.mode === 'project') this.mode = 'exercise';
    this.overlay.classList.remove('hidden');
    this.selected = null;
    this.cableFrom = null;
    this.test.result = null;
    this.render();
  }

  close(): void {
    if (!this.isOpen) return;
    this.overlay.classList.add('hidden');
    this.onClose();
  }

  // ------------------------------------------------------------------ Zustand
  private get task(): LabTask | null {
    if (this.mode === 'exercise') return taskById(this.exerciseId) ?? null;
    if (this.mode === 'project') {
      const p = gameStore.getState().lab.project;
      return p ? (taskById(p.taskId) ?? null) : null;
    }
    return null;
  }

  private get topo(): Topology {
    const lab = gameStore.getState().lab;
    if (this.mode === 'sandbox') return lab.sandbox;
    if (this.mode === 'project') return lab.project?.topology ?? emptyTopology();
    return lab.exercises[this.exerciseId] ?? taskById(this.exerciseId)!.build();
  }

  /** Änderung anwenden: Kopie bearbeiten, speichern, Ziele prüfen, neu zeichnen */
  private mutate(fn: (t: Topology) => string | void, rerender = true): void {
    const t = structuredClone(this.topo);
    const err = fn(t);
    if (typeof err === 'string') {
      this.message = { kind: 'error', text: err };
      this.render();
      return;
    }
    gameStore.getState().updateLab((lab) => {
      if (this.mode === 'sandbox') lab.sandbox = t;
      else if (this.mode === 'project' && lab.project) lab.project.topology = t;
      else lab.exercises[this.exerciseId] = t;
    });
    this.test.result = null;
    this.checkGoals();
    if (rerender) this.render();
  }

  private checkGoals(): void {
    const task = this.task;
    if (!task) return;
    const res = evaluateGoals(this.topo, task.goals);
    if (!res.every((r) => r.pass)) return;
    const s = gameStore.getState();
    if (this.mode === 'exercise' && !s.lab.done.includes(task.id)) {
      s.updateLab((lab) => lab.done.push(task.id));
      const xp = (this.help[task.id] ?? 0) >= 3 ? Math.round(task.xp / 2) : task.xp;
      s.addXp(xp);
      sound('success');
      notify(`Alle Ziele erfüllt · +${xp} XP`, 'success', `Übung geschafft: ${task.title}`);
      this.message = { kind: 'ok', text: 'Alle Ziele erfüllt – sehr gut! Wähle die nächste Übung.' };
    } else if (this.mode === 'project' && s.lab.project) {
      const t = s.tickets.find((x) => x.id === s.lab.project!.ticketId);
      if (t && !t.solved) {
        markSolved(t.id);
        this.message = { kind: 'ok', text: 'Alle Anforderungen des Kunden erfüllt. Schließe das Ticket im Firmenmenü (Aufträge) ab.' };
      }
    }
  }

  // ------------------------------------------------------------------ Zeichnen
  private render(): void {
    // Übungsstand beim ersten Öffnen anlegen, damit Änderungen (auch Verschieben) dauerhaft sind
    if (this.mode === 'exercise' && !gameStore.getState().lab.exercises[this.exerciseId]) {
      const t = taskById(this.exerciseId)!.build();
      gameStore.getState().updateLab((lab) => void (lab.exercises[this.exerciseId] = t));
    }
    this.renderTabs();
    this.renderToolbar();
    this.renderPalette();
    this.renderCanvas();
    this.renderSide();
  }

  private renderTabs(): void {
    clear(this.tabs);
    const lab = gameStore.getState().lab;
    const tab = (m: Mode, label: string, enabled = true) =>
      h('button', { class: `nl-tab ${this.mode === m ? 'active' : ''}`, disabled: !enabled, onclick: () => { this.mode = m; this.selected = null; this.test.result = null; this.message = null; this.sideTab = 'task'; this.render(); } }, label);
    this.tabs.append(
      tab('exercise', `Übungen (${lab.done.filter((d) => EXERCISES.some((e) => e.id === d)).length}/${EXERCISES.length})`),
      tab('sandbox', 'Freies Labor'),
      tab('project', lab.project ? 'Kundenprojekt ●' : 'Kundenprojekt', !!lab.project && projectHere(lab.project.ticketId)),
    );
  }

  private renderToolbar(): void {
    clear(this.toolbar);
    const tool = (t: Tool, label: string, ic: string) =>
      h('button', { class: `nl-tool ${this.tool === t ? 'active' : ''}`, onclick: () => { this.tool = t; this.cableFrom = null; this.render(); } }, icon(ic, 14), label);
    const hint =
      this.tool === 'cable' ? (this.cableFrom ? 'Jetzt das zweite Gerät anklicken …' : 'Erstes Gerät anklicken, dann das zweite. Endgeräte verbinden sich mit einem Access Point per WLAN.') : this.tool === 'delete' ? 'Gerät oder Kabel anklicken, um es zu entfernen.' : 'Gerät anklicken zum Konfigurieren, ziehen zum Verschieben.';
    this.toolbar.append(tool('select', 'Auswählen', 'target'), tool('cable', 'Kabel', 'terminal'), tool('delete', 'Löschen', 'close'), h('span', { class: 'nl-hint' }, hint));
  }

  private renderPalette(): void {
    clear(this.palette);
    this.palette.append(h('div', { class: 'nl-pal-title' }, 'Geräte'));
    const topo = this.topo;
    for (const type of PALETTE) {
      const info = DEVICE_INFO[type];
      const disabled = type === 'internet' && topo.devices.some((d) => d.type === 'internet');
      this.palette.append(
        h(
          'button',
          {
            class: 'nl-pal-item',
            disabled,
            title: disabled ? 'Es gibt bereits einen Internetanschluss' : `${info.label} hinzufügen`,
            onclick: () => {
              let newId = '';
              this.mutate((t) => {
                const n = t.devices.length;
                const d = createDevice(t, type, 180 + ((n * 137) % 840), 140 + ((n * 211) % 480));
                newId = d.id;
              }, false);
              this.selected = newId;
              this.sideTab = 'device';
              this.tool = 'select';
              this.render();
            },
          },
          h('span', { class: 'badge-dev', style: `background:${info.color}` }, info.short),
          h('span', {}, info.label),
        ),
      );
    }
  }

  private renderCanvas(): void {
    const s = this.svgEl;
    while (s.firstChild) s.removeChild(s.firstChild);
    const topo = this.topo;
    let net: Network | null = null;
    try {
      net = buildNetwork(topo);
    } catch (err) {
      console.error('[NetLab] Simulation fehlgeschlagen', err);
    }
    // Raster
    const grid = svg('g', { class: 'nl-grid' });
    for (let x = 0; x <= W; x += 40) grid.append(svg('line', { x1: x, y1: 0, x2: x, y2: H }));
    for (let y = 0; y <= H; y += 40) grid.append(svg('line', { x1: 0, y1: y, x2: W, y2: y }));
    s.append(grid);

    const path = this.test.result;
    const onPath = (id: string) => !!path?.devices.includes(id);
    const byId = (id: string) => topo.devices.find((d) => d.id === id)!;

    // Kabel
    for (const l of topo.links) {
      const a = byId(l.a.dev);
      const b = byId(l.b.dev);
      if (!a || !b) continue;
      const hl = path && onPath(a.id) && onPath(b.id);
      const g = svg('g', { class: `nl-link ${l.kind} ${this.selected === l.id ? 'sel' : ''} ${hl ? (path!.ok ? 'ok' : 'fail') : ''}` });
      g.append(svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'hit' }), svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'vis' }));
      const lab = (dev: Device, port: string, other: Device) => {
        const t = svg('text', { x: dev.x + (other.x - dev.x) * 0.27, y: dev.y + (other.y - dev.y) * 0.27 - 6, class: 'nl-port' });
        t.textContent = port;
        return t;
      };
      g.append(lab(a, l.a.port, b), lab(b, l.b.port, a));
      g.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (this.tool === 'delete') this.mutate((t) => void (t.links = t.links.filter((x) => x.id !== l.id)));
        else {
          this.selected = l.id;
          this.sideTab = 'device';
          this.render();
        }
      });
      s.append(g);
    }

    // Geräte
    for (const d of topo.devices) {
      const info = DEVICE_INFO[d.type];
      const eff = net ? this.effectiveLabel(net, d) : '';
      const g = svg('g', { class: `nl-dev ${this.selected === d.id ? 'sel' : ''} ${this.cableFrom === d.id ? 'from' : ''} ${path && onPath(d.id) ? (path.ok ? 'ok' : 'path') : ''} ${path && !path.ok && path.failure?.at === d.name ? 'fail' : ''}`, transform: `translate(${d.x},${d.y})` });
      g.append(svg('rect', { x: -62, y: -34, width: 124, height: 68, rx: 10, class: 'box', stroke: info.color }));
      g.append(svg('rect', { x: -54, y: -26, width: 34, height: 22, rx: 5, fill: info.color }));
      const sh = svg('text', { x: -37, y: -10, class: 'nl-short' });
      sh.textContent = info.short;
      const nm = svg('text', { x: -14, y: -10, class: 'nl-name' });
      nm.textContent = d.name.length > 13 ? `${d.name.slice(0, 12)}…` : d.name;
      const ip = svg('text', { x: 0, y: 18, class: 'nl-ip' });
      ip.textContent = eff;
      g.append(sh, nm, ip);
      if (d.locked) {
        const lk = svg('text', { x: 50, y: -16, class: 'nl-lock' });
        lk.textContent = '🔒';
        g.append(lk);
      }
      g.addEventListener('pointerdown', (e) => this.onDevicePointer(e, d));
      s.append(g);
    }
    if (!topo.devices.length) {
      const t = svg('text', { x: W / 2, y: H / 2, class: 'nl-empty' });
      t.textContent = 'Leere Arbeitsfläche – Geräte links aus der Palette hinzufügen';
      s.append(t);
    }
  }

  private effectiveLabel(net: Network, d: Device): string {
    if (d.type === 'internet') return ISP.gatewayIp;
    if (d.type === 'switch' || d.type === 'mswitch' || d.type === 'ap') return d.type === 'ap' ? `SSID ${d.ssid ?? ''}` : `${d.ports.filter((p) => linksAt(this.topo, d.id, p.id).length).length}/${d.ports.length} Ports`;
    if (d.ifs) {
      const ips = d.ifs.filter((i) => isIp(i.ip)).map((i) => i.ip);
      return ips.length ? `${ips[0]}${ips.length > 1 ? ` +${ips.length - 1}` : ''}` : 'nicht konfiguriert';
    }
    const e = net.ip.get(`${d.id}:host`);
    if (!e || !isIp(e.ip)) return d.host?.dhcp ? 'DHCP – keine Adresse' : 'keine IP';
    return `${e.ip}${e.source === 'DHCP' ? ' (DHCP)' : e.source === 'APIPA' ? ' (APIPA)' : ''}`;
  }

  // ------------------------------------------------------------------ Interaktion Arbeitsfläche
  private toSvg(e: PointerEvent): { x: number; y: number } {
    const pt = this.svgEl.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = this.svgEl.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = pt.matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  private onDevicePointer(e: PointerEvent, d: Device): void {
    e.stopPropagation();
    if (this.tool === 'delete') {
      if (d.locked) {
        this.message = { kind: 'error', text: `${d.name} gehört zur Aufgabe und kann nicht gelöscht werden.` };
        this.render();
        return;
      }
      this.mutate((t) => removeDevice(t, d.id));
      return;
    }
    if (this.tool === 'cable') {
      if (!this.cableFrom) {
        this.cableFrom = d.id;
        this.render();
        return;
      }
      const from = this.cableFrom;
      this.cableFrom = null;
      this.mutate((t) => {
        const a = t.devices.find((x) => x.id === from)!;
        const b = t.devices.find((x) => x.id === d.id)!;
        const err = connect(t, a, b);
        if (err) return err;
        sound('click');
      });
      return;
    }
    const p = this.toSvg(e);
    this.drag = { id: d.id, dx: p.x - d.x, dy: p.y - d.y, moved: false };
    this.svgEl.setPointerCapture(e.pointerId);
    if (this.selected !== d.id) {
      this.selected = d.id;
      this.sideTab = 'device';
      this.message = null;
      this.render();
    }
  }

  private bindCanvas(): void {
    this.svgEl.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const p = this.toSvg(e);
      const d = this.topo.devices.find((x) => x.id === this.drag!.id);
      if (!d) return;
      const nx = Math.max(70, Math.min(W - 70, Math.round(p.x - this.drag.dx)));
      const ny = Math.max(40, Math.min(H - 40, Math.round(p.y - this.drag.dy)));
      // Live-Verschieben ohne Speichern (nur Darstellung)
      d.x = nx;
      d.y = ny;
      this.drag.moved = true;
      this.pendingPos = { id: d.id, x: nx, y: ny };
      this.renderCanvas();
    });
    this.svgEl.addEventListener('pointerup', () => {
      if (this.drag?.moved && this.pendingPos) {
        const pos = this.pendingPos;
        this.mutate((t) => {
          const d = t.devices.find((x) => x.id === pos.id);
          if (d) {
            d.x = pos.x;
            d.y = pos.y;
          }
        });
      }
      this.drag = null;
      this.pendingPos = null;
    });
    this.svgEl.addEventListener('pointerdown', () => {
      if (this.tool === 'cable' && this.cableFrom) this.cableFrom = null;
      this.selected = null;
      this.render();
    });
  }
  private pendingPos: { id: string; x: number; y: number } | null = null;

  private deleteSelected(): void {
    const id = this.selected;
    if (!id) return;
    const t = this.topo;
    const d = t.devices.find((x) => x.id === id);
    if (d?.locked) {
      this.message = { kind: 'error', text: `${d.name} gehört zur Aufgabe und kann nicht gelöscht werden.` };
      this.render();
      return;
    }
    this.selected = null;
    this.mutate((x) => {
      if (d) removeDevice(x, id);
      else x.links = x.links.filter((l) => l.id !== id);
    });
  }

  // ------------------------------------------------------------------ Seitenleiste
  private renderSide(): void {
    keepScroll(this.side, () => this.drawSide());
  }

  private drawSide(): void {
    clear(this.side);
    const tabs = h(
      'div',
      { class: 'nl-sidetabs' },
      ...(['task', 'device', 'test'] as SideTab[]).map((t) => h('button', { class: `nl-sidetab ${this.sideTab === t ? 'active' : ''}`, onclick: () => { this.sideTab = t; this.render(); } }, t === 'task' ? 'Aufgabe' : t === 'device' ? 'Gerät' : 'Verbindungstest')),
    );
    this.side.append(tabs);
    if (this.message) this.side.append(h('div', { class: `nl-msg ${this.message.kind}` }, this.message.text));
    // eigener Schlüssel je Reiter und Gerät: Wechsel beginnt oben, Änderungen behalten die Position
    const body = h('div', { class: 'nl-sidebody', 'data-scroll-key': `${this.sideTab}-${this.selected ?? ''}` });
    this.side.append(body);
    if (this.sideTab === 'task') body.append(this.renderTask());
    else if (this.sideTab === 'device') body.append(this.renderDevice());
    else body.append(this.renderTest());
  }

  private renderTask(): HTMLElement {
    const box = h('div', { class: 'nl-section' });
    const lab = gameStore.getState().lab;
    if (this.mode === 'exercise') {
      const list = h('div', { class: 'nl-exlist' });
      for (const ex of EXERCISES) {
        list.append(
          h('button', { class: `nl-ex ${ex.id === this.exerciseId ? 'active' : ''}`, onclick: () => { this.exerciseId = ex.id; this.selected = null; this.test.result = null; this.message = null; this.render(); } }, h('span', {}, ex.title), h('span', { class: `nl-ex-st ${lab.done.includes(ex.id) ? 'ok' : ''}` }, lab.done.includes(ex.id) ? '✓' : ex.difficulty)),
        );
      }
      box.append(list);
    }
    if (this.mode === 'sandbox') {
      box.append(
        h('h3', {}, 'Freies Labor'),
        h('p', {}, 'Baue beliebige Netze und probiere Konfigurationen aus. Füge Geräte aus der Palette hinzu, verbinde sie mit dem Kabel-Werkzeug und teste Verbindungen im Reiter „Verbindungstest“.'),
        h('button', { class: 'btn danger mg-small', onclick: () => this.mutate((t) => { t.devices = []; t.links = []; }) }, 'Arbeitsfläche leeren'),
      );
      return box;
    }
    const task = this.task;
    if (!task) {
      box.append(h('p', { class: 'mg-muted' }, 'Kein Kundenprojekt aktiv. Netzwerkprojekte nimmst du als Ticket an (Firmenmenü → Aufträge).'));
      return box;
    }
    if (this.mode === 'project') {
      const p = lab.project!;
      const t = gameStore.getState().tickets.find((x) => x.id === p.ticketId);
      box.append(h('div', { class: 'nl-project' }, h('b', {}, `${t?.number ?? ''} · Kundenprojekt`), h('div', { class: 'mg-muted' }, t?.title ?? '')));
    }
    box.append(h('h3', {}, task.title), h('p', {}, task.intro));
    const res = evaluateGoals(this.topo, task.goals);
    box.append(h('h4', {}, 'Ziele'));
    const goals = h('div', { class: 'nl-goals' });
    for (const r of res) {
      goals.append(
        h(
          'button',
          {
            class: `nl-goal ${r.pass ? 'ok' : ''}`,
            title: 'Diesen Test im Reiter „Verbindungstest“ ansehen',
            onclick: () => {
              const from = this.topo.devices.find((d) => d.name === r.goal.from);
              this.test = { from: from?.id ?? '', to: r.goal.to, type: r.goal.type, result: r.result };
              this.sideTab = 'test';
              this.render();
            },
          },
          h('span', { class: 'chk' }, r.pass ? '✓' : '✕'),
          h('span', {}, r.goal.label),
        ),
      );
    }
    box.append(goals);
    if (this.mode === 'exercise')
      box.append(h('button', { class: 'btn mg-small', onclick: () => { gameStore.getState().updateLab((l) => void delete l.exercises[this.exerciseId]); this.selected = null; this.test.result = null; this.message = { kind: 'info', text: 'Übung auf den Ausgangszustand zurückgesetzt.' }; this.render(); } }, 'Übung zurücksetzen'));
    // Hilfe
    const level = this.help[task.id] ?? 0;
    const hb = h('div', { class: 'nl-help' });
    const btn = h('button', { class: 'btn mg-small', disabled: level >= 3 }, icon('bulb', 14), level === 0 ? 'Hilfe: Hinweis' : level === 1 ? 'Ausführliche Erklärung' : level === 2 ? (this.mode === 'exercise' ? 'Lösungsvorschlag (−50 % XP)' : 'Lösungsvorschlag') : 'Alle Hilfen genutzt');
    btn.addEventListener('click', () => {
      this.help[task.id] = Math.min(3, level + 1);
      this.render();
    });
    hb.append(btn);
    for (let i = 0; i < level; i++) hb.append(h('div', { class: `pb-help-item l${i + 1}` }, h('b', {}, ['Hinweis', 'Erklärung', 'Lösung'][i]), h('p', {}, task.hints[i])));
    hb.append(h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 15), `Wissen: ${task.learn.topic}`), h('p', {}, task.learn.text)));
    box.append(hb);
    return box;
  }

  // ---------------- Gerät konfigurieren
  private renderDevice(): HTMLElement {
    const box = h('div', { class: 'nl-section' });
    const topo = this.topo;
    const link = topo.links.find((l) => l.id === this.selected);
    if (link) return this.renderLink(link);
    const d = topo.devices.find((x) => x.id === this.selected);
    if (!d) {
      box.append(h('p', { class: 'mg-muted' }, 'Kein Gerät ausgewählt. Klicke auf der Arbeitsfläche ein Gerät an.'));
      return box;
    }
    const upd = (fn: (dev: Device) => void) => this.mutate((t) => fn(t.devices.find((x) => x.id === d.id)!));
    const info = DEVICE_INFO[d.type];
    box.append(
      h('div', { class: 'nl-devhead' }, h('span', { class: 'badge-dev', style: `background:${info.color}` }, info.short), h('div', {}, h('div', { class: 'mg-muted' }, info.label), this.text(d.name, (v) => upd((x) => void (x.name = v.trim() || x.name)), 'Name'))),
    );
    if (d.host) box.append(this.hostForm(d, upd));
    if (d.ifs) box.append(this.ifForm(d, upd));
    if (d.routes) box.append(this.routeForm(d, upd));
    if (d.rules) box.append(this.fwForm(d, upd));
    if (d.type === 'mswitch') box.append(this.switchForm(d, upd));
    if (d.type === 'ap') box.append(h('h4', {}, 'WLAN'), this.row('SSID', this.text(d.ssid ?? '', (v) => upd((x) => void (x.ssid = v)))));
    if (d.type === 'internet')
      box.append(
        h('h4', {}, 'Provider-Anschluss'),
        h('p', {}, `Gateway des Providers: ${ISP.gatewayIp} / ${ISP.mask} (/30). Deine WAN-Adresse: 203.0.113.2.`),
        h('p', { class: 'mg-muted' }, 'Öffentliche Ziele: 8.8.8.8 und 1.1.1.1 (DNS), example.com (Web, 93.184.215.14).'),
      );
    if (d.services !== undefined && d.type !== 'printer') box.append(this.serviceForm(d, upd));
    box.append(this.portList(d));
    if (!d.locked) box.append(h('button', { class: 'btn danger mg-small', onclick: () => this.deleteSelected() }, 'Gerät entfernen'));
    return box;
  }

  private renderLink(l: Link): HTMLElement {
    const t = this.topo;
    const a = t.devices.find((d) => d.id === l.a.dev)!;
    const b = t.devices.find((d) => d.id === l.b.dev)!;
    return h(
      'div',
      { class: 'nl-section' },
      h('h3', {}, l.kind === 'wifi' ? 'WLAN-Verbindung' : 'Netzwerkkabel'),
      h('p', {}, `${a.name} : ${l.a.port}  ↔  ${b.name} : ${l.b.port}`),
      h('p', { class: 'mg-muted' }, l.kind === 'wifi' ? 'Funkverbindung zum Access Point (SSID).' : 'Kupferkabel Cat 6A, 1 Gbit/s Vollduplex.'),
      h('button', { class: 'btn danger mg-small', onclick: () => this.deleteSelected() }, 'Verbindung trennen'),
    );
  }

  private text(value: string, onChange: (v: string) => void, label?: string, placeholder = ''): HTMLInputElement {
    const i = h('input', { class: 'nl-input', value, placeholder, 'aria-label': label ?? placeholder, spellcheck: 'false' });
    i.addEventListener('change', () => onChange(i.value));
    i.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') i.blur();
    });
    return i;
  }

  private row(label: string, ...ctrl: Node[]): HTMLElement {
    return h('label', { class: 'nl-row' }, h('span', {}, label), ...ctrl);
  }

  private hostForm(d: Device, upd: (fn: (x: Device) => void) => void): HTMLElement {
    const hc = d.host!;
    const box = h('div', {}, h('h4', {}, 'IP-Konfiguration'));
    const mode = h('select', { class: 'nl-input', 'aria-label': 'IP-Modus' }, h('option', { value: 'dhcp' }, 'Automatisch (DHCP)'), h('option', { value: 'static' }, 'Statisch'));
    mode.value = hc.dhcp ? 'dhcp' : 'static';
    mode.addEventListener('change', () => upd((x) => void (x.host!.dhcp = mode.value === 'dhcp')));
    box.append(this.row('Modus', mode));
    if (hc.dhcp) {
      const eff = buildNetwork(this.topo).ip.get(`${d.id}:host`);
      box.append(
        h(
          'div',
          { class: 'nl-eff' },
          h('div', {}, h('span', {}, 'IPv4-Adresse'), h('b', {}, eff?.ip || '–')),
          h('div', {}, h('span', {}, 'Subnetzmaske'), h('b', {}, eff?.mask || '–')),
          h('div', {}, h('span', {}, 'Gateway'), h('b', {}, eff?.gateway || '–')),
          h('div', {}, h('span', {}, 'DNS-Server'), h('b', {}, eff?.dns || '–')),
          h('div', {}, h('span', {}, 'Quelle'), h('b', { class: eff?.source === 'APIPA' ? 'warn' : '' }, eff?.source === 'DHCP' ? `DHCP von ${eff.dhcpServer}` : (eff?.source ?? '–'))),
        ),
      );
    } else {
      box.append(
        this.row('IP-Adresse', this.text(hc.ip, (v) => upd((x) => void (x.host!.ip = v.trim())), 'IP-Adresse', '192.168.1.10')),
        this.row('Subnetzmaske', this.text(hc.mask, (v) => upd((x) => void (x.host!.mask = v.trim())), 'Subnetzmaske', '255.255.255.0')),
        this.row('Standardgateway', this.text(hc.gateway, (v) => upd((x) => void (x.host!.gateway = v.trim())), 'Gateway', 'optional')),
        this.row('DNS-Server', this.text(hc.dns, (v) => upd((x) => void (x.host!.dns = v.trim())), 'DNS-Server', 'optional')),
      );
    }
    return box;
  }

  private ifForm(d: Device, upd: (fn: (x: Device) => void) => void): HTMLElement {
    const box = h('div', {}, h('h4', {}, d.type === 'firewall' ? 'Schnittstellen (Zonen)' : 'Schnittstellen'));
    d.ifs!.forEach((i: L3If, idx: number) => {
      const card = h('div', { class: 'nl-if' });
      const title = `${i.port}${i.vlan ? `.${i.vlan}` : ''}${i.zone ? ` (${i.zone})` : ''}`;
      const linked = linksAt(this.topo, d.id, i.port).length > 0;
      card.append(h('div', { class: 'nl-if-head' }, h('b', {}, title), i.vlan ? h('span', { class: 'tk-pill accent' }, `802.1Q-Tag ${i.vlan}`) : null, h('span', { class: `tk-pill ${linked ? 'ok' : 'muted'}` }, linked ? 'Link' : 'kein Kabel')));
      card.append(
        this.row('IP-Adresse', this.text(i.ip, (v) => upd((x) => void (x.ifs![idx].ip = v.trim())), 'IP', 'z. B. 192.168.1.1')),
        this.row('Maske', this.text(i.mask, (v) => upd((x) => void (x.ifs![idx].mask = v.trim())), 'Maske')),
      );
      if (d.type === 'router') {
        const nat = h('input', { type: 'checkbox' }) as HTMLInputElement;
        nat.checked = !!i.nat;
        nat.addEventListener('change', () => upd((x) => void (x.ifs![idx].nat = nat.checked)));
        const dh = h('input', { type: 'checkbox' }) as HTMLInputElement;
        dh.checked = !!i.dhcp;
        dh.addEventListener('change', () => upd((x) => void (x.ifs![idx].dhcp = dh.checked ? { start: '', end: '', gateway: x.ifs![idx].ip, dns: x.ifs![idx].ip } : null)));
        card.append(h('div', { class: 'nl-checks' }, h('label', {}, nat, ' NAT (WAN)'), h('label', {}, dh, ' DHCP-Server')));
        if (i.dhcp) {
          const p = i.dhcp;
          const set = (k: keyof typeof p) => (v: string) => upd((x) => void (x.ifs![idx].dhcp![k] = v.trim()));
          card.append(
            h('div', { class: 'nl-sub' }, this.row('Bereich von', this.text(p.start, set('start'), 'Start')), this.row('bis', this.text(p.end, set('end'), 'Ende')), this.row('Gateway', this.text(p.gateway, set('gateway'), 'Gateway')), this.row('DNS', this.text(p.dns, set('dns'), 'DNS'))),
          );
        }
        if (i.vlan) card.append(h('button', { class: 'btn mg-small', onclick: () => upd((x) => void x.ifs!.splice(idx, 1)) }, 'Subinterface entfernen'));
      }
      box.append(card);
    });
    if (d.type === 'router') {
      const port = h('select', { class: 'nl-input', 'aria-label': 'Port' }, ...d.ports.map((p) => h('option', { value: p.id }, p.name)));
      const vlan = h('input', { class: 'nl-input', placeholder: 'VLAN', 'aria-label': 'VLAN-ID', style: 'width:70px' }) as HTMLInputElement;
      vlan.addEventListener('keydown', (e) => e.stopPropagation());
      box.append(
        h(
          'div',
          { class: 'nl-add' },
          h('span', {}, '+ Subinterface'),
          port,
          vlan,
          h('button', { class: 'btn mg-small', onclick: () => {
            const v = Number(vlan.value);
            if (!Number.isInteger(v) || v < 2 || v > 4094) {
              this.message = { kind: 'error', text: 'VLAN-ID muss zwischen 2 und 4094 liegen.' };
              this.render();
              return;
            }
            upd((x) => {
              if (!x.ifs!.some((i) => i.port === port.value && i.vlan === v)) x.ifs!.push({ id: `${port.value}.${v}`, port: port.value, vlan: v, ip: '', mask: '255.255.255.0' });
            });
          } }, 'Anlegen'),
        ),
      );
    }
    return box;
  }

  private routeForm(d: Device, upd: (fn: (x: Device) => void) => void): HTMLElement {
    const box = h('div', {}, h('h4', {}, 'Statische Routen'));
    if (!d.routes!.length) box.append(h('p', { class: 'mg-muted' }, 'Keine Routen. Für das Internet: Default-Route 0.0.0.0 / 0.0.0.0 zum Provider-Gateway.'));
    d.routes!.forEach((r, idx) => {
      const set = (k: 'network' | 'mask' | 'nextHop') => (v: string) => upd((x) => void (x.routes![idx][k] = v.trim()));
      box.append(h('div', { class: 'nl-route' }, this.text(r.network, set('network'), 'Zielnetz', 'Zielnetz'), this.text(r.mask, set('mask'), 'Maske', 'Maske'), this.text(r.nextHop, set('nextHop'), 'Next Hop', 'Next Hop'), h('button', { class: 'icon-btn', title: 'Route löschen', onclick: () => upd((x) => void x.routes!.splice(idx, 1)) }, icon('close', 14))));
    });
    box.append(h('button', { class: 'btn mg-small', onclick: () => upd((x) => void x.routes!.push({ network: '0.0.0.0', mask: '0.0.0.0', nextHop: '' })) }, '+ Route'));
    return box;
  }

  private fwForm(d: Device, upd: (fn: (x: Device) => void) => void): HTMLElement {
    const box = h('div', {}, h('h4', {}, 'Firewall-Regeln (von oben nach unten)'));
    d.rules!.forEach((r: FwRule, idx: number) => {
      const set = <K extends keyof FwRule>(k: K, conv: (v: string) => FwRule[K]) => (v: string) => upd((x) => void (x.rules![idx][k] = conv(v)));
      const act = h('select', { class: 'nl-input' }, h('option', { value: 'allow' }, 'erlauben'), h('option', { value: 'deny' }, 'verbieten'));
      act.value = r.action;
      act.addEventListener('change', () => set('action', (v) => v as FwRule['action'])(act.value));
      const proto = h('select', { class: 'nl-input' }, ...['any', 'icmp', 'tcp', 'udp'].map((p) => h('option', { value: p }, p.toUpperCase())));
      proto.value = r.proto;
      proto.addEventListener('change', () => set('proto', (v) => v as FwRule['proto'])(proto.value));
      box.append(
        h(
          'div',
          { class: 'nl-rule' },
          h('span', { class: 'n' }, String(idx + 1)),
          act,
          this.text(r.src, set('src', (v) => v.trim() || 'any'), 'Quelle', 'Quelle (any / CIDR)'),
          this.text(r.dst, set('dst', (v) => v.trim() || 'any'), 'Ziel', 'Ziel (any / CIDR)'),
          proto,
          this.text(r.port === null ? '' : String(r.port), set('port', (v) => (v.trim() ? Number(v) : null)), 'Port', 'Port'),
          h('div', { class: 'nl-rule-btns' },
            h('button', { class: 'icon-btn', title: 'nach oben', disabled: idx === 0, onclick: () => upd((x) => { const rs = x.rules!; [rs[idx - 1], rs[idx]] = [rs[idx], rs[idx - 1]]; }) }, '↑'),
            h('button', { class: 'icon-btn', title: 'löschen', onclick: () => upd((x) => void x.rules!.splice(idx, 1)) }, icon('close', 14)),
          ),
        ),
      );
    });
    const def = h('select', { class: 'nl-input' }, h('option', { value: 'deny' }, 'verbieten'), h('option', { value: 'allow' }, 'erlauben'));
    def.value = d.fwDefault ?? 'deny';
    def.addEventListener('change', () => upd((x) => void (x.fwDefault = def.value as 'allow' | 'deny')));
    box.append(
      h('button', { class: 'btn mg-small', onclick: () => upd((x) => void x.rules!.push({ id: `r${Date.now()}`, action: 'allow', src: 'any', dst: 'any', proto: 'tcp', port: 80 })) }, '+ Regel'),
      this.row('Standardrichtlinie', def),
    );
    return box;
  }

  private switchForm(d: Device, upd: (fn: (x: Device) => void) => void): HTMLElement {
    const box = h('div', {}, h('h4', {}, 'Ports & VLANs'));
    d.ports.forEach((p, idx) => {
      const peer = linksAt(this.topo, d.id, p.id)[0];
      const other = peer ? this.topo.devices.find((x) => x.id === peerOf(peer, d.id, p.id).dev) : undefined;
      const mode = h('select', { class: 'nl-input' }, h('option', { value: 'access' }, 'Access'), h('option', { value: 'trunk' }, 'Trunk'));
      mode.value = p.mode ?? 'access';
      mode.addEventListener('change', () => upd((x) => {
        const q = x.ports[idx];
        q.mode = mode.value as 'access' | 'trunk';
        q.allowed = q.mode === 'trunk' ? [...new Set([1, q.vlan ?? 1])] : [q.vlan ?? 1];
      }));
      const vl = (p.mode ?? 'access') === 'access'
        ? this.text(String(p.vlan ?? 1), (v) => upd((x) => { const n = Math.max(1, Math.min(4094, Number(v) || 1)); x.ports[idx].vlan = n; x.ports[idx].allowed = [n]; }), 'VLAN')
        : this.text((p.allowed ?? [1]).join(','), (v) => upd((x) => void (x.ports[idx].allowed = v.split(/[,;\s]+/).map(Number).filter((n) => n >= 1 && n <= 4094))), 'Erlaubte VLANs', '1,10,20');
      box.append(h('div', { class: 'nl-swport' }, h('b', {}, p.name), h('span', { class: 'mg-muted' }, other ? `→ ${other.name}` : 'frei'), mode, vl));
    });
    box.append(h('p', { class: 'mg-muted' }, 'Access: Port gehört zu genau einem VLAN (ungetaggt). Trunk: transportiert mehrere VLANs mit 802.1Q-Tag (VLAN 1 = native, ungetaggt).'));
    return box;
  }

  private serviceForm(d: Device, upd: (fn: (x: Device) => void) => void): HTMLElement {
    const sv = d.services ?? {};
    const box = h('div', {}, h('h4', {}, 'Dienste'));
    const check = (label: string, on: boolean, fn: (x: Device, v: boolean) => void) => {
      const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
      c.checked = on;
      c.addEventListener('change', () => upd((x) => { x.services = x.services ?? {}; fn(x, c.checked); }));
      return h('label', {}, c, ` ${label}`);
    };
    box.append(
      h(
        'div',
        { class: 'nl-checks' },
        check('Webserver (80)', !!sv.web, (x, v) => void (x.services!.web = v)),
        check('Dateifreigabe (445)', !!sv.file, (x, v) => void (x.services!.file = v)),
        check('DNS-Server (53)', !!sv.dns, (x, v) => void (x.services!.dns = v ? { records: [] } : undefined)),
        d.type === 'server' ? check('DHCP-Server', !!sv.dhcp, (x, v) => void (x.services!.dhcp = v ? { start: '', end: '', gateway: '', dns: '' } : null)) : null,
      ),
    );
    if (sv.dns) {
      box.append(h('h4', {}, 'DNS-Einträge (A-Records)'));
      sv.dns.records.forEach((r, idx) => {
        box.append(h('div', { class: 'nl-route' }, this.text(r.name, (v) => upd((x) => void (x.services!.dns!.records[idx].name = v.trim())), 'Name', 'Name'), this.text(r.ip, (v) => upd((x) => void (x.services!.dns!.records[idx].ip = v.trim())), 'IP', 'IP-Adresse'), h('button', { class: 'icon-btn', title: 'Eintrag löschen', onclick: () => upd((x) => void x.services!.dns!.records.splice(idx, 1)) }, icon('close', 14))));
      });
      box.append(h('button', { class: 'btn mg-small', onclick: () => upd((x) => void x.services!.dns!.records.push({ name: '', ip: '' })) }, '+ Eintrag'));
    }
    if (sv.dhcp) {
      const p = sv.dhcp;
      const set = (k: keyof typeof p) => (v: string) => upd((x) => void (x.services!.dhcp![k] = v.trim()));
      box.append(h('h4', {}, 'DHCP-Bereich'), h('div', { class: 'nl-sub' }, this.row('von', this.text(p.start, set('start'))), this.row('bis', this.text(p.end, set('end'))), this.row('Gateway', this.text(p.gateway, set('gateway'))), this.row('DNS', this.text(p.dns, set('dns')))));
    }
    return box;
  }

  private portList(d: Device): HTMLElement {
    const box = h('div', {}, h('h4', {}, 'Anschlüsse'));
    const list = h('div', { class: 'nl-ports' });
    for (const p of d.ports) {
      const ls = linksAt(this.topo, d.id, p.id);
      if (!ls.length && (p.id === 'WLAN' && d.type !== 'ap')) continue;
      list.append(
        h(
          'div',
          { class: 'nl-portrow' },
          h('b', {}, p.name),
          h('span', {}, ls.length ? ls.map((l) => { const o = peerOf(l, d.id, p.id); return `${this.topo.devices.find((x) => x.id === o.dev)?.name}:${o.port}`; }).join(', ') : '–'),
          ls.length ? h('button', { class: 'btn mg-small', onclick: () => this.mutate((t) => void (t.links = t.links.filter((l) => !ls.some((x) => x.id === l.id)))) }, 'trennen') : null,
        ),
      );
    }
    box.append(list);
    return box;
  }

  // ---------------- Verbindungstest
  private renderTest(): HTMLElement {
    const topo = this.topo;
    const box = h('div', { class: 'nl-section' });
    const sources = topo.devices.filter((d) => d.host || d.ifs);
    if (!this.test.from || !sources.some((s) => s.id === this.test.from)) this.test.from = (sources.find((s) => s.id === this.selected) ?? sources[0])?.id ?? '';
    const from = h('select', { class: 'nl-input', 'aria-label': 'Quelle' }, ...sources.map((s) => h('option', { value: s.id }, s.name)));
    from.value = this.test.from;
    from.addEventListener('change', () => (this.test.from = from.value));
    const to = this.text(this.test.to, (v) => (this.test.to = v), 'Ziel', 'IP, Gerätename oder DNS-Name');
    to.setAttribute('list', 'nl-targets');
    const dl = h('datalist', { id: 'nl-targets' }, ...topo.devices.map((d) => h('option', { value: d.name })), h('option', { value: '8.8.8.8' }), h('option', { value: 'example.com' }));
    to.addEventListener('input', () => (this.test.to = to.value));
    const type = h('select', { class: 'nl-input', 'aria-label': 'Testart' }, ...(Object.keys(TEST_PORT) as TestType[]).map((t) => h('option', { value: t }, TEST_PORT[t].label)));
    type.value = this.test.type;
    type.addEventListener('change', () => (this.test.type = type.value as TestType));
    box.append(
      h('h3', {}, 'Verbindungstest'),
      this.row('Von', from),
      this.row('Nach', to, dl),
      this.row('Test', type),
      h('button', { class: 'btn primary', onclick: () => {
        if (!this.test.from || !this.test.to.trim()) {
          this.message = { kind: 'error', text: 'Bitte Quelle und Ziel angeben.' };
          this.render();
          return;
        }
        this.message = null;
        this.test.result = runTest(buildNetwork(this.topo), this.test.from, this.test.to, this.test.type);
        sound(this.test.result.ok ? 'beepOk' : 'beepDeny', 0.4);
        this.render();
      } }, 'Test ausführen'),
    );
    const r = this.test.result;
    if (r) {
      box.append(h('div', { class: `nl-result ${r.ok ? 'ok' : 'fail'}` }, h('b', {}, r.ok ? `✓ Erfolgreich${r.resolved ? ` (${r.resolved})` : ''}` : `✕ ${r.summary}`), r.failure ? h('p', {}, r.failure.text) : null));
      if (r.steps.length) box.append(h('ol', { class: 'nl-steps' }, ...r.steps.map((s) => h('li', {}, s))));
      if (r.failure?.learn) box.append(h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 15), 'Warum?'), h('p', {}, r.failure.learn)));
    }
    return box;
  }
}
