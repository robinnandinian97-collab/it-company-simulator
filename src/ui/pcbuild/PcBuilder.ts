import './pcbuild.css';
import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gameStore } from '@/state/gameStore';
import { HARDWARE, KIND_LABEL } from '@/data/hardware';
import { formatMoney, uid } from '@/core/format';
import { sound } from '@/core/events';
import type { Materials } from '@/world/materials';
import { buildPcModel } from '@/world/props/pcModel';
import {
  STAGES,
  bootsFromSystemDrive,
  canInstall,
  canRemove,
  drives,
  installMinutes,
  newBuild,
  osRequirements,
  part,
  powerDraw,
  psuWatts,
  ramChannelMode,
  ramSpeed,
  ramTotal,
  requiredDrivers,
  runPost,
  runStressTest,
  slotsFor,
  stageOf,
  type BiosSettings,
  type PcBuild,
  type SlotId,
  type Stage,
} from '@/systems/pcbuild/rules';
import { clear, h, icon , keepScroll } from '../dom';
import { helpFor } from './help';
import { scenarioById } from '@/systems/tickets/scenarios';
import { setHelpUsed } from '@/systems/tickets/tickets';

export interface PcBuilderActions {
  onClose(): void;
  openShop(): void;
  finish(build: PcBuild): void;
  /** Kundengerät zurückgeben (Reparaturauftrag) */
  returnDevice(build: PcBuild): void;
}

interface Message {
  kind: 'error' | 'ok' | 'info';
  title: string;
  text?: string;
  learn?: string;
}

/**
 * Montage-Fenster: 3D-Vorschau (eigener Renderer, mit der Maus drehbar) + Arbeitsschritte.
 */
export class PcBuilder {
  private readonly overlay: HTMLDivElement;
  /** Seitenleiste (Scrollbereich) */
  private side!: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly stepper: HTMLDivElement;
  private readonly msgBox: HTMLDivElement;
  private readonly helpBox: HTMLDivElement;
  private readonly viewer: HTMLDivElement;
  private readonly powerInfo: HTMLDivElement;
  private renderer: WebGLRenderer | null = null;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(32, 1, 0.01, 20);
  private readonly holder = new Group();
  private yaw = 0.55;
  private pitch = 0.18;
  private dist = 1.15;
  private raf = 0;
  private modelKey = '';
  private view: Stage | null = null;
  private picker: SlotId | null = null;
  private message: Message | null = null;
  private helpLevel = 0;
  private busy = false;

  constructor(
    parent: HTMLElement,
    private readonly mats: () => Materials,
    private readonly actions: PcBuilderActions,
  ) {
    this.stepper = h('div', { class: 'pb-steps' });
    this.msgBox = h('div', { class: 'pb-msg-wrap' });
    this.helpBox = h('div', { class: 'pb-help' });
    this.panel = h('div', { class: 'pb-panel' });
    this.powerInfo = h('div', { class: 'pb-power' });
    this.viewer = h('div', { class: 'pb-viewer' }, this.powerInfo, h('div', { class: 'pb-viewer-hint' }, 'Ziehen: drehen · Mausrad: zoomen'));
    const head = h(
      'div',
      { class: 'pb-head' },
      h('div', { class: 'pb-title' }, icon('building', 18), h('div', {}, h('b', {}, 'PC-Montage'), h('div', { class: 'mg-muted' }, 'Werkstatt · Montageplatz'))),
      this.stepper,
      h('button', { class: 'icon-btn', title: 'Schließen (ESC)', 'aria-label': 'Schließen', onclick: () => this.close() }, icon('close', 18)),
    );
    const side = h('div', { class: 'pb-side' }, this.msgBox, this.panel, this.helpBox);
    this.side = side;
    const win = h('div', { class: 'pb-window', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'PC-Montage' }, head, h('div', { class: 'pb-body' }, this.viewer, side));
    this.overlay = h('div', { class: 'overlay pb-overlay hidden' }, win);
    parent.append(this.overlay);

    this.scene.background = new Color(0x0d1219);
    this.scene.add(new HemisphereLight(0xf2f5ff, 0x30302c, 0.9));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 2);
    const rim = new DirectionalLight(0x9cc4ff, 0.9);
    rim.position.set(-2, 1.5, -1.5);
    this.scene.add(key, rim, this.holder);
    const floorMat = new MeshStandardMaterial({ color: 0x223a4d, roughness: 0.95 });
    const floor = new Mesh(new PlaneGeometry(0.9, 0.9), floorMat);
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    this.bindViewer();
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(): void {
    this.overlay.classList.remove('hidden');
    this.ensureRenderer();
    this.view = null;
    this.picker = null;
    this.message = null;
    this.helpLevel = 0;
    this.modelKey = '';
    this.render();
    this.loop();
  }

  /** Schließen; silent = ohne Rückkehr ins Spiel (z. B. Wechsel ins Firmenmenü) */
  close(silent = false): void {
    if (!this.isOpen) return;
    this.overlay.classList.add('hidden');
    cancelAnimationFrame(this.raf);
    if (!silent) this.actions.onClose();
  }

  // ------------------------------------------------------------------ 3D
  private ensureRenderer(): void {
    if (this.renderer) return;
    try {
      const r = new WebGLRenderer({ antialias: true });
      r.outputColorSpace = SRGBColorSpace;
      r.toneMapping = ACESFilmicToneMapping;
      r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      const pmrem = new PMREMGenerator(r);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.5;
      pmrem.dispose();
      r.domElement.className = 'pb-canvas';
      this.viewer.prepend(r.domElement);
      this.renderer = r;
    } catch (err) {
      console.warn('[PcBuilder] 3D-Vorschau nicht verfügbar', err);
      this.viewer.prepend(h('div', { class: 'mg-empty' }, '3D-Vorschau nicht verfügbar.'));
    }
  }

  private bindViewer(): void {
    let drag: { x: number; y: number } | null = null;
    this.viewer.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY };
      this.viewer.setPointerCapture(e.pointerId);
    });
    this.viewer.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.yaw -= (e.clientX - drag.x) * 0.008;
      this.pitch = Math.max(-0.2, Math.min(1.2, this.pitch + (e.clientY - drag.y) * 0.006));
      drag = { x: e.clientX, y: e.clientY };
    });
    this.viewer.addEventListener('pointerup', () => (drag = null));
    this.viewer.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.dist = Math.max(0.6, Math.min(2.4, this.dist * (e.deltaY > 0 ? 1.08 : 0.92)));
      },
      { passive: false },
    );
  }

  private syncModel(b: PcBuild | null): void {
    const key = b ? JSON.stringify(b.parts) : '';
    if (key === this.modelKey) return;
    this.modelKey = key;
    this.holder.clear();
    const model = buildPcModel(this.mats(), b);
    // offene Seite (+X) zeigt zur Startkamera
    this.holder.add(model);
  }

  private loop = (): void => {
    if (!this.isOpen || !this.renderer) return;
    this.raf = requestAnimationFrame(this.loop);
    const rect = this.viewer.getBoundingClientRect();
    const w = Math.max(10, Math.floor(rect.width));
    const hgt = Math.max(10, Math.floor(rect.height));
    const canvas = this.renderer.domElement;
    if (canvas.width !== Math.floor(w * this.renderer.getPixelRatio()) || canvas.height !== Math.floor(hgt * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, hgt, false);
      this.camera.aspect = w / hgt;
      this.camera.updateProjectionMatrix();
    }
    const box = new Box3().setFromObject(this.holder);
    const target = box.isEmpty() ? new Vector3(0, 0.2, 0) : box.getCenter(new Vector3());
    this.camera.position.set(
      target.x + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist,
      target.y + Math.sin(this.pitch) * this.dist,
      target.z + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
    );
    this.camera.lookAt(target);
    this.renderer.render(this.scene, this.camera);
  };

  // ------------------------------------------------------------------ Zustand
  private get build(): PcBuild | null {
    return gameStore.getState().pcBuild;
  }

  private save(b: PcBuild | null): void {
    gameStore.getState().setPcBuild(b);
  }

  /** Nach einer Hardware-Änderung müssen POST und Test neu laufen */
  private hardwareChanged(b: PcBuild, slot: SlotId): void {
    b.posted = false;
    b.test = null;
    if (b.osOn && !b.parts[b.osOn]) {
      b.osOn = null;
      b.drivers = [];
      b.updated = false;
    }
    if (slot === 'gpu') b.drivers = b.drivers.filter((d) => d !== 'gpu' && d !== 'igpu');
  }

  private say(m: Message | null): void {
    this.message = m;
  }

  /** Einbau aus dem Lager – oder ein ausgebautes Kundenteil (looseIndex) wieder einsetzen */
  private install(slot: SlotId, componentId: string, looseIndex?: number): void {
    const b = structuredClone(this.build!);
    const r = canInstall(b, slot, componentId);
    if (!r.ok) {
      sound('beepDeny', 0.5);
      this.say({ kind: 'error', title: 'Einbau nicht möglich', text: r.error, learn: r.learn });
      this.render();
      return;
    }
    b.parts[slot] = componentId;
    this.hardwareChanged(b, slot);
    if (looseIndex !== undefined && b.loose?.[looseIndex]) {
      const lp = b.loose.splice(looseIndex, 1)[0];
      b.defects = { ...b.defects, [slot]: lp.defect };
      b.owner = { ...b.owner, [slot]: 'customer' };
    } else {
      gameStore.getState().addInventory(componentId, -1);
      if (b.ticketId) b.owner = { ...b.owner, [slot]: 'stock' };
    }
    this.save(b);
    sound('place', 0.7);
    this.picker = null;
    this.say({ kind: 'ok', title: `${HARDWARE[componentId].name} eingebaut` });
    this.render();
  }

  private remove(slot: SlotId): void {
    const b = structuredClone(this.build!);
    const r = canRemove(b, slot);
    if (!r.ok) {
      sound('beepDeny', 0.5);
      this.say({ kind: 'error', title: 'Ausbau nicht möglich', text: r.error });
      this.render();
      return;
    }
    const id = b.parts[slot]!;
    const customerPart = !!b.ticketId && b.owner?.[slot] !== 'stock';
    const defect = !!b.defects?.[slot];
    delete b.parts[slot];
    if (b.defects) delete b.defects[slot];
    if (b.owner) delete b.owner[slot];
    let extra = '';
    if (slot === 'paste') extra = 'Die Wärmeleitpaste wurde entfernt und ist verbraucht.';
    else if (customerPart) {
      b.loose = [...(b.loose ?? []), { componentId: id, defect }];
      extra = 'Das Kundenteil liegt neben dem Gerät und kann wieder eingebaut werden.';
    } else gameStore.getState().addInventory(id, 1);
    if (slot === 'cooler' && b.parts.paste) {
      delete b.parts.paste;
      extra = 'Beim Abnehmen des Kühlers reißt die Schicht aus Wärmeleitpaste auf – sie muss neu aufgetragen werden.';
    }
    this.hardwareChanged(b, slot);
    this.save(b);
    sound('pickup', 0.7);
    this.say({ kind: 'info', title: `${HARDWARE[id].name} ausgebaut`, text: extra || 'Das Teil liegt wieder im Lager.' });
    this.render();
  }

  // ------------------------------------------------------------------ Darstellung
  /** Neu zeichnen – die Seitenleiste behält ihre Scrollposition */
  private render(): void {
    if (this.side) keepScroll(this.side, () => this.draw());
    else this.draw();
  }

  private draw(): void {
    const b = this.build;
    this.syncModel(b);
    clear(this.panel);
    clear(this.stepper);
    clear(this.helpBox);
    this.renderMessage();

    if (!b) {
      this.powerInfo.textContent = '';
      this.panel.append(this.renderStart());
      return;
    }
    const current = stageOf(b);
    const view = this.view ?? current;
    const order = STAGES.map((s) => s.id);
    STAGES.forEach((s, i) => {
      const reached = order.indexOf(current) >= i;
      const done = order.indexOf(current) > i || current === 'done';
      const btn = h('button', { class: `pb-step ${s.id === view ? 'active' : ''} ${done ? 'done' : ''}`, disabled: !reached }, h('span', { class: 'n' }, done ? '✓' : String(i + 1)), s.label);
      btn.addEventListener('click', () => {
        this.view = s.id === current ? null : s.id;
        this.picker = null;
        this.helpLevel = 0;
        this.render();
      });
      this.stepper.append(btn);
    });

    const draw = powerDraw(b);
    const psu = psuWatts(b);
    this.powerInfo.innerHTML = '';
    this.powerInfo.append(
      h('div', {}, h('span', { class: 'mg-muted' }, 'Leistungsbedarf '), h('b', {}, `${draw} W`)),
      h('div', {}, h('span', { class: 'mg-muted' }, 'Netzteil '), h('b', { class: psu && draw * 1.3 > psu ? 'warn' : '' }, psu ? `${psu} W` : '–')),
    );

    const renderers: Record<Stage, () => HTMLElement> = {
      hardware: () => this.renderHardware(b),
      bios: () => this.renderBios(b),
      os: () => this.renderOs(b),
      drivers: () => this.renderDrivers(b),
      updates: () => this.renderUpdates(b),
      test: () => this.renderTest(b),
      done: () => this.renderDone(b),
    };
    this.panel.append(renderers[view]());
    this.renderHelp(b, view);
  }

  private renderMessage(): void {
    clear(this.msgBox);
    const m = this.message;
    if (!m) return;
    this.msgBox.append(
      h(
        'div',
        { class: `pb-msg ${m.kind}` },
        h('div', { class: 'pb-msg-title' }, icon(m.kind === 'error' ? 'warn' : m.kind === 'ok' ? 'check' : 'info', 15), m.title),
        m.text ? h('p', {}, m.text) : null,
        m.learn ? h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 14), 'Warum?'), h('p', {}, m.learn)) : null,
      ),
    );
  }

  private renderHelp(b: PcBuild, stage: Stage): void {
    const sc = b.ticketId ? scenarioById(gameStore.getState().tickets.find((x) => x.id === b.ticketId)?.scenario ?? '') : undefined;
    const texts = sc && (stage === 'hardware' || stage === 'test' || stage === 'done') ? sc.hints : helpFor(stage, b);
    const btn = h(
      'button',
      { class: 'btn mg-small', disabled: this.helpLevel >= 3 },
      icon('bulb', 14),
      this.helpLevel === 0 ? 'Hilfe: Hinweis' : this.helpLevel === 1 ? 'Ausführliche Erklärung' : this.helpLevel === 2 ? 'Lösungsvorschlag (−50 % XP)' : 'Alle Hilfen genutzt',
    );
    btn.addEventListener('click', () => {
      this.helpLevel = Math.min(3, this.helpLevel + 1);
      if (b.ticketId) setHelpUsed(b.ticketId, this.helpLevel);
      if (this.helpLevel > b.helpUsed) {
        const nb = structuredClone(b);
        nb.helpUsed = this.helpLevel;
        this.save(nb);
      }
      this.render();
    });
    this.helpBox.append(btn);
    for (let i = 0; i < this.helpLevel; i++) {
      this.helpBox.append(h('div', { class: `pb-help-item l${i + 1}` }, h('b', {}, ['Hinweis', 'Erklärung', 'Lösung'][i]), h('p', {}, texts[i])));
    }
  }

  private renderStart(): HTMLElement {
    const built = gameStore.getState().builtPcs.length;
    return h(
      'div',
      { class: 'pb-section' },
      h('h3', {}, 'Neuen PC zusammenbauen'),
      h('p', { class: 'mg-muted' }, 'Bauteile werden aus dem Ersatzteillager entnommen. Fehlende Teile kannst du im Großhandel bestellen (Firmenmenü → Großhandel): sofort lieferbar oder günstiger aus dem Katalog mit Lieferzeit.'),
      h('div', { class: 'pb-actions' },
        h('button', { class: 'btn primary', onclick: () => {
          this.save(newBuild(uid('pc'), gameStore.getState().time.day));
          this.say({ kind: 'info', title: 'Neuer PC angelegt', text: 'Beginne mit dem Gehäuse.' });
          this.render();
        } }, 'PC-Bau beginnen'),
        h('button', { class: 'btn', onclick: () => this.actions.openShop() }, 'Zum Großhandel'),
      ),
      built ? h('p', { class: 'mg-muted' }, `Bereits gebaut: ${built} PC${built > 1 ? 's' : ''}.`) : null,
    );
  }

  // ---------------- Hardware
  private renderHardware(b: PcBuild): HTMLElement {
    const inv = gameStore.getState().inventory;
    const list = h('div', { class: 'pb-slots' });
    for (const slot of slotsFor(b)) {
      const id = b.parts[slot.id];
      const c = id ? HARDWARE[id] : undefined;
      const row = h(
        'div',
        { class: `pb-slot ${c ? 'filled' : ''}` },
        h('div', { class: 'l' }, slot.label),
        h('div', { class: 'v' }, c ? c.name : h('span', { class: 'mg-muted' }, 'leer')),
        c
          ? h('button', { class: 'btn mg-small', onclick: () => this.remove(slot.id) }, slot.id === 'paste' ? 'Entfernen' : 'Ausbauen')
          : h('button', { class: `btn mg-small ${this.picker === slot.id ? 'primary' : ''}`, onclick: () => { this.picker = this.picker === slot.id ? null : slot.id; this.render(); } }, slot.id === 'paste' ? 'Auftragen' : 'Einbauen'),
      );
      list.append(row);
      if (this.picker === slot.id) {
        const options = Object.values(HARDWARE).filter((x) => x.kind === slot.kind && (inv[x.id] ?? 0) > 0);
        const pick = h('div', { class: 'pb-picker' });
        (b.loose ?? []).forEach((lp, i) => {
          const c2 = HARDWARE[lp.componentId];
          if (c2?.kind !== slot.kind) return;
          pick.append(
            h(
              'div',
              { class: 'pb-option customer' },
              h('div', {}, h('b', {}, c2.name), h('div', { class: 'mg-muted' }, 'Kundenteil (ausgebaut)')),
              h('button', { class: 'btn mg-small', onclick: () => this.install(slot.id, lp.componentId, i) }, 'Wieder einbauen'),
            ),
          );
        });
        if (!options.length && !(b.loose ?? []).some((lp) => HARDWARE[lp.componentId]?.kind === slot.kind)) {
          pick.append(
            h('div', { class: 'mg-muted' }, `Kein Teil vom Typ „${KIND_LABEL[slot.kind]}“ im Lager.`),
            h('button', { class: 'btn mg-small', onclick: () => this.actions.openShop() }, 'Im Großhandel bestellen'),
          );
        }
        for (const o of options) {
          const key = [o.socket, o.ramType, o.formFactor, o.length ? `${o.length} mm` : '', o.height ? `${o.height} mm hoch` : '', o.coolerCapacity ? `${o.coolerCapacity} W` : '', o.kind === 'psu' ? `${o.watts} W` : '', o.kind === 'cpu' ? `${o.watts} W unter Last${o.igpu ? ', iGPU' : ', ohne iGPU'}` : '']
            .filter(Boolean)
            .join(' · ');
          pick.append(
            h('div', { class: 'pb-option' }, h('div', {}, h('b', {}, o.name), h('div', { class: 'mg-muted' }, `${key || o.manufacturer} · Lager: ${inv[o.id]}`)), h('button', { class: 'btn primary mg-small', onclick: () => this.install(slot.id, o.id) }, 'Einbauen')),
          );
        }
        list.append(pick);
      }
    }
    const power = h('button', { class: 'btn primary', onclick: () => this.powerOn() }, icon('power', 15), 'Einschalten (POST)');
    return h(
      'div',
      { class: 'pb-section' },
      h('h3', {}, `Hardware · ${b.name}`),
      b.ticketId ? this.customerBanner(b) : null,
      list,
      h('div', { class: 'pb-actions' }, power, h('button', { class: 'btn', onclick: () => this.actions.openShop() }, 'Großhandel'), b.ticketId ? null : h('button', { class: 'btn danger', onclick: () => this.abort() }, 'Bau abbrechen')),
    );
  }

  private powerOn(): void {
    const b = structuredClone(this.build!);
    const r = runPost(b);
    gameStore.getState().advanceMinutes(2);
    if (!r.ok) {
      sound('beepDeny', 0.6);
      this.say({ kind: 'error', title: r.beeps ? `POST fehlgeschlagen ${r.beeps}` : 'Der PC startet nicht', text: r.error, learn: r.learn });
      this.render();
      return;
    }
    b.posted = true;
    this.save(b);
    sound('beepOk');
    this.view = null;
    this.say({ kind: 'ok', title: `POST erfolgreich ${r.beeps ?? ''}`.trim(), text: r.error ?? (b.biosConfirmed ? 'Das System startet normal.' : 'Das BIOS-Setup wird geöffnet (Taste Entf beim Start).') });
    this.render();
  }

  private abort(): void {
    const b = this.build;
    if (!b) return;
    for (const [slot, id] of Object.entries(b.parts)) if (id && slot !== 'paste') gameStore.getState().addInventory(id, 1);
    this.save(null);
    this.say({ kind: 'info', title: 'PC-Bau abgebrochen', text: 'Alle Bauteile liegen wieder im Lager (Wärmeleitpaste ist verbraucht).' });
    this.render();
  }

  // ---------------- BIOS
  private renderBios(b: PcBuild): HTMLElement {
    const cpu = part(b, 'cpu');
    const bios = b.bios;
    const set = (patch: Partial<BiosSettings>) => {
      const nb = structuredClone(b);
      nb.bios = { ...nb.bios, ...patch };
      this.save(nb);
      this.render();
    };
    const sel = <K extends keyof BiosSettings>(label: string, key: K, options: [BiosSettings[K], string][]) => {
      const s = h('select', { class: 'pb-bios-select', 'aria-label': label }, ...options.map(([v, l]) => h('option', { value: String(v) }, l)));
      s.value = String(bios[key]);
      s.addEventListener('change', () => {
        const opt = options.find(([v]) => String(v) === s.value);
        if (opt) set({ [key]: opt[0] } as Partial<BiosSettings>);
      });
      return h('div', { class: 'pb-bios-row' }, h('span', {}, label), s);
    };
    const bootOptions: [BiosSettings['bootFirst'], string][] = [
      ['usb', 'USB-Stick: NexOS-Installationsmedium'],
      ...drives(b).map((d) => [d.boot, d.label] as [BiosSettings['bootFirst'], string]),
      ['net', 'Netzwerk (PXE)'],
    ];
    const temp = 34 + Math.round((cpu?.watts ?? 60) / 12);
    return h(
      'div',
      { class: 'pb-section' },
      h(
        'div',
        { class: 'pb-bios' },
        h('div', { class: 'pb-bios-head' }, 'UEFI BIOS Utility · Advanced Mode'),
        h(
          'div',
          { class: 'pb-bios-info' },
          h('div', {}, h('span', {}, 'CPU'), h('b', {}, cpu?.name ?? '–')),
          h('div', {}, h('span', {}, 'CPU-Temperatur'), h('b', {}, `${temp} °C`)),
          h('div', {}, h('span', {}, 'Arbeitsspeicher'), h('b', {}, `${ramTotal(b)} GB @ ${ramSpeed(b)} MT/s · ${ramChannelMode(b)}`)),
          h('div', {}, h('span', {}, 'Laufwerke'), h('b', {}, drives(b).map((d) => d.c.name).join(', ') || 'keine')),
        ),
        sel('Boot-Modus', 'bootMode', [['legacy', 'Legacy (CSM)'], ['uefi', 'UEFI']]),
        sel('Secure Boot', 'secureBoot', [[false, 'Deaktiviert'], [true, 'Aktiviert']]),
        sel('TPM 2.0 (fTPM)', 'tpm', [[false, 'Deaktiviert'], [true, 'Aktiviert']]),
        sel('Speicherprofil (XMP/EXPO)', 'xmp', [[false, 'Aus (Standardtakt)'], [true, 'Profil 1']]),
        sel('1. Bootgerät', 'bootFirst', bootOptions),
      ),
      h(
        'div',
        { class: 'pb-actions' },
        h('button', { class: 'btn primary', onclick: () => {
          const nb = structuredClone(b);
          nb.biosConfirmed = true;
          this.save(nb);
          gameStore.getState().advanceMinutes(1);
          this.view = null;
          sound('click');
          this.say({ kind: 'ok', title: 'BIOS-Einstellungen gespeichert', text: 'Der PC startet neu.' });
          this.render();
        } }, 'Speichern & Neustart (F10)'),
      ),
    );
  }

  // ---------------- Betriebssystem
  private target: SlotId | null = null;
  private renderOs(b: PcBuild): HTMLElement {
    const ds = drives(b);
    if (!this.target || !ds.some((d) => d.slot === this.target)) this.target = ds.find((d) => d.c.kind === 'ssd')?.slot ?? ds[0]?.slot ?? null;
    const list = h('div', { class: 'pb-radio' });
    for (const d of ds) {
      const input = h('input', { type: 'radio', name: 'os-target', value: d.slot });
      (input as HTMLInputElement).checked = d.slot === this.target;
      input.addEventListener('change', () => (this.target = d.slot));
      const gb = d.c.capacityGb ?? 0;
      const cap = gb >= 1000 ? `${(gb / 1000).toLocaleString('de-DE')} TB` : `${gb} GB`;
      list.append(h('label', {}, input, h('span', {}, `${d.label} · ${cap} · ${d.c.kind === 'ssd' ? 'SSD' : 'HDD'}`)));
    }
    const done = !!b.osOn;
    return h(
      'div',
      { class: 'pb-section' },
      h('h3', {}, 'NexOS 11 installieren'),
      h('p', { class: 'mg-muted' }, 'Installationsmedium: USB-Recovery-Stick (NexOS 11 Pro). Systemanforderungen: UEFI, Secure Boot, TPM 2.0, 64 GB Speicherplatz.'),
      done ? h('p', {}, `Installiert auf: ${ds.find((d) => d.slot === b.osOn)?.label ?? '–'}`) : null,
      ds.length ? list : h('div', { class: 'mg-empty' }, 'Kein Laufwerk gefunden. Baue eine SSD oder Festplatte ein.'),
      h('div', { class: 'pb-progress hidden' }, h('div')),
      h('div', { class: 'pb-actions' }, h('button', { class: 'btn primary', disabled: !ds.length || this.busy, onclick: (e: Event) => this.installOs(e.currentTarget as HTMLButtonElement) }, done ? 'Neu installieren' : 'Installation starten')),
    );
  }

  private installOs(btn: HTMLButtonElement): void {
    const b = this.build!;
    const r = osRequirements(b, this.target);
    if (!r.ok) {
      sound('beepDeny', 0.5);
      this.say({ kind: 'error', title: 'Installation nicht möglich', text: r.error, learn: r.learn });
      this.render();
      return;
    }
    const target = this.target!;
    const prog = btn.closest('.pb-section')?.querySelector('.pb-progress') as HTMLDivElement | null;
    this.busy = true;
    btn.disabled = true;
    prog?.classList.remove('hidden');
    let p = 0;
    const bar = prog?.firstElementChild as HTMLDivElement | null;
    const tick = window.setInterval(() => {
      p += 7;
      if (bar) bar.style.width = `${Math.min(100, p)}%`;
      if (p >= 100) {
        window.clearInterval(tick);
        this.busy = false;
        const nb = structuredClone(this.build!);
        nb.osOn = target;
        nb.drivers = [];
        nb.updated = false;
        nb.test = null;
        this.save(nb);
        const minutes = installMinutes(nb, target);
        gameStore.getState().advanceMinutes(minutes);
        sound('startup');
        this.view = null;
        this.say({ kind: 'ok', title: 'NexOS 11 installiert', text: `Dauer: ${minutes} Minuten. Partitionsschema GPT (EFI-Systempartition, MSR, System, Wiederherstellung). Der PC startet jetzt neu.` });
        this.render();
      }
    }, 70);
  }

  // ---------------- Treiber
  private renderDrivers(b: PcBuild): HTMLElement {
    const boot = bootsFromSystemDrive(b);
    if (!boot.ok) {
      return h(
        'div',
        { class: 'pb-section' },
        h('h3', {}, 'Neustart'),
        h('div', { class: 'pb-msg error' }, h('div', { class: 'pb-msg-title' }, icon('warn', 15), 'Der PC startet nicht ins neue System'), h('p', {}, boot.error ?? ''), boot.learn ? h('p', { class: 'mg-muted' }, boot.learn) : null),
        h('div', { class: 'pb-actions' }, h('button', { class: 'btn primary', onclick: () => { this.view = 'bios'; this.render(); } }, 'BIOS öffnen')),
      );
    }
    const list = h('div', { class: 'pb-devices' });
    const hasLan = b.drivers.includes('lan');
    for (const d of requiredDrivers(b)) {
      const ok = b.drivers.includes(d.id);
      list.append(
        h(
          'div',
          { class: `pb-device ${ok ? 'ok' : ''}` },
          h('span', { class: 'ico' }, ok ? '✓' : '!'),
          h('div', {}, h('b', {}, d.name), h('div', { class: 'mg-muted' }, ok ? 'Treiber installiert, Gerät funktioniert' : d.fromUsb ? 'Kein Treiber – Quelle: USB-Stick' : 'Kein Treiber – Quelle: Internet')),
          ok ? null : h('button', { class: 'btn mg-small', onclick: () => this.installDriver(d.id, d.fromUsb, hasLan) }, 'Installieren'),
        ),
      );
    }
    return h('div', { class: 'pb-section' }, h('h3', {}, 'Geräte-Manager'), h('p', { class: 'mg-muted' }, 'Das System startet vom Systemlaufwerk. Einige Geräte haben noch keinen Treiber.'), list);
  }

  private installDriver(id: string, fromUsb: boolean, hasLan: boolean): void {
    if (!fromUsb && !hasLan) {
      sound('beepDeny', 0.5);
      this.say({ kind: 'error', title: 'Download fehlgeschlagen', text: 'Keine Internetverbindung: Der Netzwerkadapter hat noch keinen Treiber.', learn: 'Klassisches Henne-Ei-Problem: Ohne Netzwerktreiber kein Internet, ohne Internet kein Download. Deshalb hat jeder Techniker die LAN-Treiber gängiger Mainboards auf seinem USB-Stick.' });
      this.render();
      return;
    }
    const nb = structuredClone(this.build!);
    if (!nb.drivers.includes(id)) nb.drivers.push(id);
    this.save(nb);
    gameStore.getState().advanceMinutes(3);
    sound('click');
    const left = requiredDrivers(nb).filter((d) => !nb.drivers.includes(d.id)).length;
    if (!left) this.view = null;
    this.say({ kind: 'ok', title: 'Treiber installiert', text: left ? `Noch ${left} Gerät(e) ohne Treiber.` : 'Alle Geräte funktionieren.' });
    this.render();
  }

  // ---------------- Updates
  private renderUpdates(b: PcBuild): HTMLElement {
    const sysDrive = b.osOn ? part(b, b.osOn) : undefined;
    const ups = ['Kumulatives Update für NexOS 11 (KB5049981)', 'Sicherheitsupdate für .NET-Laufzeit', 'Definitionsupdate für den Virenschutz', `Firmware-Update für ${sysDrive?.name ?? 'Laufwerke'}`];
    return h(
      'div',
      { class: 'pb-section' },
      h('h3', {}, 'NexOS Update'),
      h('p', { class: 'mg-muted' }, b.updated ? 'Das System ist auf dem neuesten Stand.' : '4 Updates verfügbar.'),
      h('ul', { class: 'mg-ul' }, ...ups.map((u) => h('li', {}, u))),
      h('div', { class: 'pb-actions' }, h('button', { class: 'btn primary', disabled: b.updated, onclick: () => {
        const nb = structuredClone(b);
        nb.updated = true;
        this.save(nb);
        gameStore.getState().advanceMinutes(15);
        sound('startup');
        this.view = null;
        this.say({ kind: 'ok', title: 'Updates installiert', text: 'Nach dem Neustart ist das System aktuell (Dauer 15 Minuten).' });
        this.render();
      } }, 'Updates installieren')),
    );
  }

  // ---------------- Funktionstest
  private renderTest(b: PcBuild): HTMLElement {
    const r = b.test;
    const rows = r
      ? h('div', { class: 'pb-test' }, ...r.lines.map((l) => h('div', { class: `pb-test-row ${l.status}` }, h('span', { class: 'ico' }, l.status === 'ok' ? '✓' : l.status === 'warn' ? '!' : '✕'), h('div', {}, h('b', {}, l.label), h('p', {}, l.text)))))
      : h('p', { class: 'mg-muted' }, 'Der Belastungstest lastet CPU, Grafik und Speicher 20 Minuten lang voll aus und überwacht Temperaturen und Spannungen.');
    return h(
      'div',
      { class: 'pb-section' },
      h('h3', {}, `Funktionstest${r ? ` · Ergebnis: ${r.grade}` : ''}`),
      rows,
      r && !r.passed ? h('p', { class: 'mg-muted' }, 'Behebe die Fehler (Hardware oder BIOS) und starte den Test erneut. Hardware-Änderungen erfordern einen neuen POST.') : null,
      h('div', { class: 'pb-actions' },
        h('button', { class: 'btn primary', onclick: () => {
          const nb = structuredClone(b);
          nb.test = runStressTest(nb);
          this.save(nb);
          gameStore.getState().advanceMinutes(20);
          sound(nb.test.passed ? 'beepOk' : 'beepDeny');
          this.view = nb.test.passed ? null : 'test';
          this.say(nb.test.passed ? { kind: 'ok', title: `Test bestanden – Note: ${nb.test.grade}` } : { kind: 'error', title: 'Test nicht bestanden', text: 'Details siehe Testprotokoll.' });
          this.render();
        } }, r ? 'Test wiederholen' : 'Belastungstest starten'),
        r && !r.passed ? h('button', { class: 'btn', onclick: () => { this.view = 'hardware'; this.render(); } }, 'Zur Hardware') : null,
        r && !r.passed ? h('button', { class: 'btn', onclick: () => { this.view = 'bios'; this.render(); } }, 'BIOS') : null,
      ),
    );
  }

  // ---------------- Fertig
  private customerBanner(b: PcBuild): HTMLElement {
    const t = gameStore.getState().tickets.find((x) => x.id === b.ticketId);
    const loose = b.loose ?? [];
    return h(
      'div',
      { class: 'pb-customer' },
      h('b', {}, `${t?.number ?? ''} · ${b.customerName ?? 'Kunde'}`),
      h('p', {}, t?.title ?? ''),
      loose.length ? h('div', { class: 'mg-muted' }, `Neben dem Gerät: ${loose.map((l) => HARDWARE[l.componentId]?.name).join(', ')}`) : null,
      h('div', { class: 'mg-muted' }, 'Teile aus deinem Lager werden dem Kunden zum Listenpreis berechnet.'),
    );
  }

  private renderReturn(b: PcBuild): HTMLElement {
    const used = (Object.keys(b.parts) as SlotId[]).filter((sl) => b.owner?.[sl] === 'stock').map((sl) => b.parts[sl]!);
    const defectLoose = (b.loose ?? []).filter((l) => l.defect);
    return h(
      'div',
      { class: 'pb-section' },
      h('h3', {}, 'Kundengerät repariert'),
      this.customerBanner(b),
      h('p', {}, `Funktionstest: ${b.test?.grade}.`),
      used.length ? h('p', {}, `Verbaute Ersatzteile (werden berechnet): ${used.map((id) => HARDWARE[id]?.name).join(', ')}`) : null,
      defectLoose.length ? h('p', { class: 'mg-muted' }, `Defekte Altteile gehen zur fachgerechten Entsorgung: ${defectLoose.map((l) => HARDWARE[l.componentId]?.name).join(', ')}`) : null,
      h(
        'div',
        { class: 'pb-actions' },
        h(
          'button',
          {
            class: 'btn primary',
            onclick: () => {
              if ((b.originalRamGb ?? 0) > ramTotal(b)) {
                this.say({
                  kind: 'error',
                  title: 'Rückgabe nicht möglich',
                  text: `Der Kunde hat ein Gerät mit ${b.originalRamGb} GB RAM gebracht, jetzt sind nur ${ramTotal(b)} GB eingebaut. Ersetze das defekte Modul durch ein gleichwertiges oder größeres.`,
                });
                this.render();
                return;
              }
              this.actions.returnDevice(b);
              this.view = null;
              const physical = !!gameStore.getState().tickets.find((x) => x.id === b.ticketId)?.deviceId;
              this.say(
                physical
                  ? { kind: 'ok', title: 'Reparatur abgeschlossen', text: 'Das Gerät steht wieder auf dem Montageplatz. Bring es zum Empfang – dann wird der Kunde zur Abholung benachrichtigt. Ursache und Rechnung werden bei der Übergabe erledigt.' }
                  : { kind: 'ok', title: 'Gerät zurückgegeben', text: 'Schließe jetzt das Ticket ab (Ursache dokumentieren, Rechnung stellen) – im Firmenmenü unter Aufträge oder in der Ticket-App am Arbeitsplatz.' },
              );
              this.render();
            },
          },
          'Gerät an Kunden zurückgeben',
        ),
      ),
    );
  }

  private renderDone(b: PcBuild): HTMLElement {
    if (b.ticketId) return this.renderReturn(b);
    const value = Object.values(b.parts).reduce((s, id) => s + (id ? (HARDWARE[id]?.price ?? 0) : 0), 0);
    return h(
      'div',
      { class: 'pb-section' },
      h('h3', {}, 'PC fertig'),
      h('p', {}, `Funktionstest: ${b.test?.grade}. Teilewert: ${formatMoney(value)}.`),
      b.test
        ? h('div', { class: 'pb-test' }, ...b.test.lines.map((l) => h('div', { class: `pb-test-row ${l.status}` }, h('span', { class: 'ico' }, l.status === 'ok' ? '✓' : l.status === 'warn' ? '!' : '✕'), h('div', {}, h('b', {}, l.label), h('p', {}, l.text)))))
        : null,
      b.test?.lines.some((l) => l.status === 'warn')
        ? h('p', { class: 'mg-muted' }, 'Tipp: Warnungen kannst du noch beheben (Hardware oder BIOS) und den Test wiederholen – das verbessert die Note und die Belohnung.')
        : null,
      h('p', { class: 'mg-muted' }, 'Der fertige PC wird im Lager geführt und kann künftig an Kunden ausgeliefert werden.'),
      h('div', { class: 'pb-actions' }, h('button', { class: 'btn primary', onclick: () => {
        this.actions.finish(b);
        this.view = null;
        this.say({ kind: 'ok', title: 'PC fertiggestellt', text: 'Der Montageplatz ist frei für den nächsten Auftrag.' });
        this.render();
      } }, 'PC fertigstellen')),
    );
  }
}
