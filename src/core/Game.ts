import { Clock } from 'three';
import { CUSTOMERS } from '@/data/customers';
import { Input } from './Input';
import { bus, notify } from './events';
import { releaseLock, requestLock } from './pointerLock';
import { World } from '@/world/World';
import { PlayerController } from '@/player/PlayerController';
import { roomAt, SPAWN } from '@/world/layout';
import { outdoorPlace } from '@/world/outdoor';
import { inSiteArea, inVanRoom, relocateLegacySitePos } from '@/data/fleet';
import { gameStore, type GameMode } from '@/state/gameStore';
import { graphicsPatch, normalizeSettings, recommendedPreset, type Settings } from '@/state/settings';
import { downloadSave, MAIN_SLOT, parseSaveFile, pickTextFile, playerFromPose, SaveSystem, type SaveGame } from '@/systems/save/SaveSystem';
import { coreFromLocation, HybridClient, type CoreConnection } from '@/net/client';
import { AudioSystem } from '@/systems/audio/AudioSystem';
import { returnDevice } from '@/systems/tickets/tickets';
import { finishDesktopRepair } from '@/systems/repair/devices';
import { openOnsiteWork } from '@/world/rooms/sites';
import { startSimulation } from './simulation';
import { ManageMenu } from '@/ui/manage/ManageMenu';
// Große Werkzeuge werden erst bei Bedarf geladen (Code-Splitting), im Leerlauf vorgeladen
import type { PcBuilder } from '@/ui/pcbuild/PcBuilder';
import type { NetLab } from '@/ui/netlab/NetLab';
import type { ServerConsole } from '@/ui/server/ServerConsole';
import type { UndergroundUI } from '@/ui/underground/UndergroundUI';
import { buildSummary, buildValue, type PcBuild } from '@/systems/pcbuild/rules';
import { uid } from './format';
import { HARDWARE } from '@/data/hardware';
import { UPGRADES } from '@/data/economy';
import { HUD } from '@/ui/HUD';
import { Hotbar } from '@/ui/Hotbar';
import { InventoryUI } from '@/ui/inventory/InventoryUI';
import { boostActive, loadSpeed, selectHotbar, selectedEntry, useItem } from '@/systems/inventory/inventory';
import { INV_ITEMS } from '@/data/inventoryItems';
import { NavHud } from '@/ui/NavHud';
import { InfoPanel } from '@/ui/InfoPanel';
import { ComputerOS } from '@/ui/os/ComputerOS';
import { ConfirmDialog, PauseMenu, ResumeOverlay, StartScreen } from '@/ui/Menus';
import { h } from '@/ui/dom';
import type { InfoPanelData } from '@/types/ui';

/** 1 Sekunde Echtzeit = 1 Minute Spielzeit */
const GAME_MINUTES_PER_SECOND = 1;
const AUTOSAVE_INTERVAL = 120;

/**
 * Zentrale Spielklasse: verbindet Welt, Spieler, Systeme und UI,
 * steuert Spielmodi (Menü, Spielen, Pause, Computer, Panel) und die Spielschleife.
 */
export class Game {
  private readonly ui: HTMLDivElement;
  private readonly world: World;
  private readonly player: PlayerController;
  private readonly input: Input;
  private readonly saves = new SaveSystem();
  private readonly audio = new AudioSystem();
  private readonly clock = new Clock();
  private hud!: HUD;
  private hotbar!: Hotbar;
  private inventory!: InventoryUI;
  private nav!: NavHud;
  private info!: InfoPanel;
  private os!: ComputerOS;
  private confirm!: ConfirmDialog;
  private startScreen!: StartScreen;
  private pause!: PauseMenu;
  private resume!: ResumeOverlay;
  private manage!: ManageMenu;
  private pcBuilder: PcBuilder | null = null;
  private serverConsole: ServerConsole | null = null;
  private netLab: NetLab | null = null;
  private underground: UndergroundUI | null = null;

  private lastRoomId = '';
  private typingTimer = 0;
  private minuteAcc = 0;
  private playAcc = 0;
  private autosaveAcc = 0;
  /** Client-Modus: Zeit seit der letzten Positionsmeldung an den Kern */
  private poseAcc = 0;
  private menuTime = 0;
  private settingsTimer = 0;
  private saving = false;
  /** Client-Modus: Verbindung zum Spielkern (null = normale Web-Version mit Browser-Speicher) */
  private hybrid: HybridClient | null = null;
  /** Nur DEV-Version: Entwicklerkonsole sperrt die Spieltasten, solange sie offen ist (src/dev/DevTools.ts) */
  private keyBlock: ((e: KeyboardEvent) => boolean) | null = null;

  constructor(root: HTMLElement) {
    this.world = new World(root);
    this.player = new PlayerController(window.innerWidth / window.innerHeight);
    this.input = new Input(this.world.renderer.domElement);
    this.ui = h('div', { class: 'ui-root' });
    root.append(this.ui);
  }

  get mode(): GameMode {
    return gameStore.getState().mode;
  }

  async start(): Promise<void> {
    this.createUI();
    this.setMode('menu');
    this.bindEvents();
    this.clock.start();
    this.loop();

    // Gespeicherte Einstellungen laden
    try {
      const settings = await this.saves.loadSettings();
      if (settings) gameStore.getState().updateSettings(normalizeSettings(settings));
      else {
        // Erster Start: Grafik-Voreinstellung passend zur erkannten Grafikkarte
        const preset = recommendedPreset(this.world.gpuName, { mobile: matchMedia('(pointer: coarse)').matches });
        gameStore.getState().updateSettings(graphicsPatch(gameStore.getState().settings, { quality: preset }));
        console.info(`[Game] Grafik-Voreinstellung für „${this.world.gpuName}“: ${preset}`);
      }
    } catch (err) {
      console.warn('[Game] Einstellungen konnten nicht geladen werden:', err);
    }
    this.applySettings(gameStore.getState().settings);

    // Welt nach dem ersten Frame aufbauen, damit der Ladebildschirm sichtbar ist
    // (setTimeout statt requestAnimationFrame: lädt auch in einem Hintergrund-Tab weiter)
    await new Promise((r) => window.setTimeout(r, 30));
    const t0 = performance.now();
    this.world.build(this.player);
    this.world.syncSpawned(gameStore.getState().spawnedItems);
    this.world.syncDevices(gameStore.getState().devices.list);
    this.world.field?.reset();
    this.world.items.applyStates(gameStore.getState().items);
    this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
    // Im Entwicklungsmodus lässt sich das Batching zum Vergleich mit ?nobatch abschalten
    if (!(import.meta.env.DEV && new URLSearchParams(location.search).has('nobatch'))) {
      const batch = this.world.optimizeStatic(this.player.position);
      console.info(`[Game] Statisches Batching: ${batch.merged} Meshes → ${batch.batches} Batches (${batch.animated} bewegliche Teile einzeln)`);
    }
    this.world.finishBuild();
    this.player.onStep = (running) => this.audio.play('step', running ? 0.9 : 0.6);
    const bt = this.world.buildTimes;
    console.info(`[Game] Welt aufgebaut in ${Math.round(performance.now() - t0)} ms (Materialien ${bt.materials}, Räume ${bt.rooms}, Texturqualität ${bt.textures})`);

    let save: SaveGame | null = null;
    const core = coreFromLocation();
    if (core) await this.connectCore(core);
    if (this.hybrid) save = this.coreSave();
    else {
      try {
        save = await this.saves.load(MAIN_SLOT);
      } catch (err) {
        console.warn('[Game] Spielstand konnte nicht gelesen werden:', err);
        notify('Der Spielstand konnte nicht gelesen werden. Du kannst ein neues Spiel beginnen.', 'warning', 'Speichersystem');
      }
    }
    this.startScreen.setSave(save);

    // Stufenaufstieg zentral melden (egal ob durch Ticket, Übung oder Ziel)
    let lastLevel = gameStore.getState().company.level;
    gameStore.subscribe((s) => {
      if (s.company.level > lastLevel && s.mode !== 'menu' && s.mode !== 'boot') {
        this.audio.play('levelup');
        notify(`Dein Unternehmen hat Stufe ${s.company.level} erreicht – neue Ausbauten, Aufträge und Mitarbeiterplätze sind verfügbar.`, 'success', 'Stufenaufstieg');
      }
      lastLevel = s.company.level;
    });
    // Kundengeräte während des Spiels (Annahme, Abschluss) mit der Welt abgleichen
    let deviceKey = '';
    gameStore.subscribe((s) => {
      const key = s.devices.list.map((d) => `${d.id}:${d.stage === 'abgeschlossen'}`).join('|');
      if (key === deviceKey) return;
      deviceKey = key;
      this.world.syncDevices(s.devices.list);
    });
    // Simulationskette (gemeinsam mit dem Spielkern, siehe src/core/simulation.ts) – im Client-Modus rechnet der Kern
    if (!this.hybrid) startSimulation();
    this.preloadTools();
    if (import.meta.env.DEV) this.exposeDebug();
    // Nur DEV-Version (ITCS_DEV.exe, Vite-Entwicklungsserver): Entwicklerkonsole F10, Entwickler-Menü, Debug-Anzeige F9,
    // Fehlerprotokoll. Im Release-Build ist __ITCS_DEV__ false – der Zweig und src/dev/DevTools.ts werden nicht gebaut.
    if (__ITCS_DEV__) {
      void import('@/dev/DevTools')
        .then(({ installDevTools }) =>
          installDevTools({
            player: this.player,
            world: this.world,
            hybrid: () => this.hybrid,
            mode: () => this.mode,
            save: () => this.save(true),
            blockKeys: (fn) => (this.keyBlock = fn),
          }),
        )
        .catch((err) => console.error('[Game] Entwicklerwerkzeuge nicht geladen:', err));
    }
    // Nur im Entwicklungsmodus: ?cheat setzt beim Spielstart Stufe 10 und (fast) unbegrenztes Kapital – zum Testen
    // später freigeschalteter Inhalte (z. B. Keller). Mit F5 speichern, dann bleibt es im Spielstand.
    // ?cheat=max zusätzlich alles auf Maximum (siehe src/dev/cheat.ts; wird im Produktions-Build nicht geladen)
    const cheat = import.meta.env.DEV ? new URLSearchParams(location.search).get('cheat') : null;
    if (cheat !== null) {
      const mode = cheat === 'max' ? 'max' : 'basic';
      let busy = false;
      gameStore.subscribe((s, prev) => {
        if (busy || s.mode !== 'playing' || prev.mode === 'playing') return;
        const done = mode === 'max' ? s.progress.flags.includes('cheat-max') && s.company.money >= 9_999_999 : s.company.level >= 10 && s.company.money >= 9_999_999;
        if (done) return;
        busy = true;
        void import('@/dev/cheat').then((m) => m.applyCheat(mode)).finally(() => (busy = false));
      });
    }
  }

  // ------------------------------------------------------------------ UI
  private createUI(): void {
    this.hud = new HUD(this.ui);
    this.hotbar = new Hotbar(this.hud.root);
    this.inventory = new InventoryUI(this.ui, {
      dropPose: () => {
        const p = this.player.position;
        const yaw = this.player.yaw;
        return { x: p.x - Math.sin(yaw) * 0.8, y: p.y, z: p.z - Math.cos(yaw) * 0.8, ry: yaw };
      },
      openMap: () => {
        this.closeInventory();
        this.useSelectedMap();
      },
      close: () => this.closeInventory(),
    });
    this.nav = new NavHud(this.ui);
    // Stadtplan: Linksklick setzt das Ziel; solange er offen ist, ist die Maus frei (kein Pausenmenü)
    this.nav.bind({
      pick: (p) => {
        const d = this.world.gps?.setTargetAt(p);
        if (d) this.hud.toast(`Ziel gesetzt: ${d.name}${d.address ? ` · ${d.address}` : ''}`, 'info');
      },
      clear: () => this.world.gps?.clearTarget(),
      reroute: () => this.world.gps?.reroute(),
      toggled: (open) => {
        if (open) {
          releaseLock();
          this.resume.visible = false;
        } else if (this.mode === 'playing' && !this.input.pointerLocked) this.lock();
      },
    });
    this.info = new InfoPanel(this.ui);
    this.os = new ComputerOS(this.ui);
    this.resume = new ResumeOverlay(this.ui, () => this.lock());
    this.pause = new PauseMenu(this.ui, {
      onResume: () => this.resumeGame(),
      onSave: () => void this.save(true),
      onExport: () => this.exportSave(),
      onMainMenu: () => void this.toMainMenu(),
      onReset: () => void this.resetSave(),
      onSettingsChange: (p) => this.changeSettings(p),
    });
    this.startScreen = new StartScreen(this.ui, {
      onNewGame: () => void this.newGame(),
      onContinue: () => void this.continueGame(),
      onSettingsChange: (p) => this.changeSettings(p),
      onExport: () => void this.exportStoredSave(),
      onImport: () => void this.importSave(),
    });
    this.confirm = new ConfirmDialog(this.ui);
    this.manage = new ManageMenu(this.ui, {
      takeFromStock: (id) => this.takeFromStock(id),
      buyUpgrade: (id) => this.buyUpgrade(id),
      items: () => this.world.items.list(),
      itemOnTestStation: () => this.world.items.itemAtSnap('teststation')?.name ?? null,
      onSettingsChange: (p) => this.changeSettings(p),
      onClose: () => this.returnToPlay(),
      buyHardware: (id) => this.buyHardware(id),
      builtPcs: () => gameStore.getState().builtPcs,
    });
  }

  // ------------------------------------------------------------------ Bei Bedarf geladene Werkzeuge
  private async loadNetLab(): Promise<NetLab> {
    if (!this.netLab) {
      const { NetLab } = await import('@/ui/netlab/NetLab');
      this.netLab ??= new NetLab(this.ui, () => this.returnToPlay());
    }
    return this.netLab;
  }

  private async loadServerConsole(): Promise<ServerConsole> {
    if (!this.serverConsole) {
      const { ServerConsole } = await import('@/ui/server/ServerConsole');
      this.serverConsole ??= new ServerConsole(this.ui);
    }
    return this.serverConsole;
  }

  private async loadPcBuilder(): Promise<PcBuilder> {
    if (!this.pcBuilder) {
      const { PcBuilder } = await import('@/ui/pcbuild/PcBuilder');
      this.pcBuilder ??= new PcBuilder(this.ui, () => this.world.materials, {
        onClose: () => this.returnToPlay(),
        openShop: () => {
          this.pcBuilder?.close(true);
          this.openManage();
          (this.manage as unknown as { go(s: string): void }).go('wholesale');
        },
        finish: (b) => this.finishPc(b),
        returnDevice: (b) => {
          const used = (Object.keys(b.parts) as (keyof typeof b.parts)[]).filter((sl) => b.owner?.[sl] === 'stock').map((sl) => b.parts[sl]!);
          gameStore.getState().setPcBuild(null);
          // Physisches Kundengerät (Geräteannahme): steht danach wieder auf dem Montageplatz
          const t = b.ticketId ? gameStore.getState().tickets.find((x) => x.id === b.ticketId) : undefined;
          if (t?.deviceId) finishDesktopRepair(b, used);
          else if (b.ticketId) returnDevice(b.ticketId, used);
        },
      });
    }
    return this.pcBuilder;
  }

  private async loadUnderground(): Promise<UndergroundUI> {
    if (!this.underground) {
      const { UndergroundUI } = await import('@/ui/underground/UndergroundUI');
      this.underground ??= new UndergroundUI(this.ui);
    }
    return this.underground;
  }

  /** Werkzeuge im Leerlauf vorladen, damit das erste Öffnen sofort reagiert */
  private preloadTools(): void {
    const idle = (fn: () => void) => ((window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1500)))(fn);
    idle(() => void import('@/ui/server/ServerConsole'));
    idle(() => void import('@/ui/netlab/NetLab'));
    idle(() => void import('@/ui/pcbuild/PcBuilder'));
    // Keller-Oberfläche nur vorladen, wenn der Keller gekauft ist
    idle(() => void (gameStore.getState().underground.owned && import('@/ui/underground/UndergroundUI')));
  }

  /** Ladefehler eines Werkzeugs: zurück ins Spiel und melden */
  private toolFailed(err: unknown): void {
    console.error('[Game] Werkzeug konnte nicht geladen werden', err);
    notify('Das Werkzeug konnte nicht geladen werden. Bitte die Seite neu laden.', 'error', 'Ladefehler');
    this.returnToPlay();
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.world.resize(window.innerWidth, window.innerHeight);
      this.player.camera.aspect = window.innerWidth / window.innerHeight;
      this.player.camera.updateProjectionMatrix();
    });

    document.addEventListener('pointerlockchange', () => {
      if (this.input.pointerLocked) {
        this.resume.visible = false;
        // Maus wieder gefangen (Klick neben den Stadtplan): Stadtplan schließen
        if (this.nav.bigOpen) this.nav.toggleBig();
      } else if (this.mode === 'playing' && !this.nav.bigOpen) {
        this.openPause();
      }
    });
    document.addEventListener('pointerlockerror', () => {
      if (this.mode === 'playing' && !this.nav.bigOpen) this.resume.visible = true;
    });

    // Klick auf die Spielfläche fängt die Maus wieder ein
    this.world.renderer.domElement.addEventListener('click', () => {
      if (this.mode === 'playing' && !this.input.pointerLocked) this.lock();
    });

    window.addEventListener('keydown', (e) => this.onKey(e), true);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.inGame()) void this.save(false);
    });

    bus.on('ui:open-computer', () => this.openComputer());
    bus.on('ui:open-info', (data) => this.openInfo(data));
    bus.on('ui:open-pcbuild', () => this.openPcBuild());
    bus.on('ui:open-netlab', () => this.openNetLab());
    bus.on('ui:open-server', ({ mode }) => this.openServer(mode));
    bus.on('ui:open-underground', ({ tab }) => this.openUnderground(tab));
    // Außendienst im Hybrid-Spiel: Firmenmenü/NexOS schließen, dann Gerätediagnose bzw. Abschlussbericht zeigen
    bus.on('ui:open-onsite', ({ ticketId, what }) => {
      if (this.mode === 'manage') this.manage.close();
      else if (this.mode === 'computer') this.os.close();
      openOnsiteWork(ticketId, what);
    });
    bus.on('player:teleport', ({ x, z, yaw }) => {
      this.player.spawn(x, z, yaw);
      this.world.snapOutdoor(this.player.position);
      this.world.interaction.clearTarget();
      this.trackRoom();
    });
    bus.on('sound', ({ name, volume }) => this.audio.play(name, volume));
    bus.on('notify', ({ kind }) => this.audio.play(kind === 'success' ? 'success' : kind === 'error' ? 'error' : 'notify', 0.8));
    // Tastenanschläge in Terminals (NexOS, Fernwartung, Linux-Konsole)
    window.addEventListener('keydown', (e) => {
      const el = e.target as HTMLElement | null;
      if (el?.classList?.contains('term-input') && e.key.length === 1) this.audio.play('typing', 0.6);
    }, true);

    // Audio darf erst nach einer Benutzeraktion starten
    const unlockAudio = () => this.audio.init();
    window.addEventListener('pointerdown', unlockAudio, true);
    window.addEventListener('keydown', unlockAudio, true);

    window.addEventListener('error', (e) => {
      // harmlose Browsermeldung bei schnellen Layoutwechseln (Diagramme)
      if (String(e.message).includes('ResizeObserver loop')) return;
      console.error('[Game] Unbehandelter Fehler:', e.error ?? e.message);
    });
    window.addEventListener('unhandledrejection', (e) => {
      console.error('[Game] Unbehandeltes Promise:', e.reason);
    });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.keyBlock?.(e)) return;
    // Offener Stadtplan (Maus frei): M/Esc schließen, N wählt ein Auftragsziel
    if (this.nav.bigOpen && this.mode === 'playing' && !this.input.pointerLocked && !e.repeat) {
      if (e.code === 'Escape' || e.code === 'KeyM') {
        e.preventDefault();
        this.nav.toggleBig();
        return;
      }
      if (e.code === 'KeyN') this.world.gps?.nextTarget();
    }
    if (e.code === 'Escape') {
      if (this.confirm.isOpen) this.confirm.cancel();
      else if (this.mode === 'computer') this.os.close();
      else if (this.mode === 'panel') this.info.close();
      else if (this.mode === 'manage') this.manage.close();
      else if (this.mode === 'pcbuild') this.pcBuilder?.isOpen ? this.pcBuilder.close() : this.returnToPlay();
      else if (this.mode === 'server') this.serverConsole?.isOpen ? this.serverConsole.close() : this.returnToPlay();
      else if (this.mode === 'netlab') this.netLab?.isOpen ? this.netLab.close() : this.returnToPlay();
      else if (this.mode === 'underground') this.underground?.isOpen ? this.underground.close() : this.returnToPlay();
      else if (this.mode === 'inventory') this.closeInventory();
      else if (this.mode === 'paused') this.resumeGame();
      return;
    }
    const typing = e.target instanceof HTMLElement && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT');
    if (e.code === 'KeyE' && this.mode === 'panel' && !e.repeat && !typing) {
      e.preventDefault();
      this.info.close();
      return;
    }
    if (e.code === 'F5') {
      e.preventDefault();
      if (this.inGame()) void this.save(true);
      return;
    }
    if (e.code === 'KeyH' && this.mode === 'playing') this.hud.toggleHelp();
    // Inventar (I) und Schnellzugriff (1–5, R benutzen)
    if (!typing && !e.repeat) {
      if (e.code === 'KeyI' && this.mode === 'playing' && !this.nav.bigOpen) {
        e.preventDefault();
        this.openInventory();
        return;
      }
      if (e.code === 'KeyI' && this.mode === 'inventory') {
        e.preventDefault();
        this.closeInventory();
        return;
      }
      const digit = /^Digit([1-5])$/.exec(e.code);
      if (digit && this.mode === 'playing') {
        selectHotbar(Number(digit[1]) - 1);
        return;
      }
      if (e.code === 'KeyR' && this.mode === 'playing' && this.input.pointerLocked) this.useSelected();
    }
    if (e.code === 'Tab') {
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select');
      if (this.mode === 'playing') {
        e.preventDefault();
        this.openManage();
      } else if (this.mode === 'manage' && !typing) {
        e.preventDefault();
        this.manage.close();
      }
    }
  }

  /** Spielereingaben für Interaktion und Gegenstände (pro Frame im Spielmodus) */
  private handleInteraction(dt: number): void {
    const { interaction, items } = this.world;
    interaction.update(this.player.camera, dt);
    items.update(dt, this.player.camera, this.player.isMoving, true);
    const held = items.held;
    const rawTarget = interaction.target;
    // Mit vollen Händen auf einen anderen Gegenstand gezielt, aber die Fläche darunter ist frei: dort ablegen
    const target = rawTarget?.blocked && held && items.canPlace ? null : rawTarget;

    if (this.input.wasPressed('KeyE')) {
      if (target && !target.blocked) {
        if (interaction.interact()) gameStore.getState().countInteraction();
      } else if (held && items.canPlace) {
        items.placeHeld(this.player.yaw);
      } else if (target?.blocked) {
        this.hud.toast('Leg zuerst ab, was du in der Hand hältst (E auf eine Fläche oder Q).', 'warning');
      }
    }
    if (this.input.wasPressed('KeyF')) {
      if (!interaction.interactSecondary() && held?.inspect) held.inspect();
    }
    if (this.input.wasPressed('KeyQ') && held) items.dropHeld(this.player.position, this.player.yaw);

    // Anzeige aufbauen
    const actions: { key: string; label: string; disabled?: boolean; secondary?: boolean }[] = [];
    if (target) {
      actions.push({ key: 'E', label: target.prompt, disabled: target.blocked });
      if (target.secondary && !target.blocked) actions.push({ key: 'F', label: target.secondary, secondary: true });
    } else if (held && items.canPlace) {
      actions.push({ key: 'E', label: items.placementSnap === 'montage' ? 'Auf den Montageplatz stellen' : items.placementSnap ? 'Auf Prüfstand legen' : 'Ablegen' });
    }
    if (held) {
      if (held.inspect && !target?.secondary) actions.push({ key: 'F', label: 'Untersuchen', secondary: true });
      actions.push({ key: 'Q', label: 'Fallen lassen', secondary: true });
    }
    this.hud.setPrompt(actions.length || target ? { name: target?.name, focus: !!target, actions } : null);
    this.hud.setHeld(held?.name ?? null);
  }

  // ------------------------------------------------------------------ Modi
  private setMode(mode: GameMode): void {
    gameStore.getState().setMode(mode);
    this.hud.setVisible(mode !== 'menu' && mode !== 'boot');
    if (mode !== 'playing') {
      this.input.clear();
      this.world.interaction.clearTarget();
      this.hud.setPrompt(null);
      this.resume.visible = false;
    }
  }

  private inGame(): boolean {
    return this.mode !== 'menu' && this.mode !== 'boot';
  }

  private lock(): void {
    void requestLock(this.world.renderer.domElement).then((ok) => {
      if (!ok && this.mode === 'playing' && !this.nav.bigOpen) this.resume.visible = true;
    });
  }

  private enterPlay(): void {
    this.startScreen.hide();
    this.pause.hide();
    this.setMode('playing');
    this.lastRoomId = '';
    this.lock();
  }

  private openPause(): void {
    this.setMode('paused');
    this.pause.show();
  }

  private resumeGame(): void {
    this.pause.hide();
    this.setMode('playing');
    this.lock();
  }

  private returnToPlay(): void {
    if (this.mode === 'menu') return;
    this.setMode('playing');
    this.lock();
  }

  private openComputer(): void {
    this.setMode('computer');
    releaseLock();
    this.os.open(() => this.returnToPlay());
  }

  private openInventory(): void {
    this.setMode('inventory');
    releaseLock();
    this.inventory.open();
  }

  private closeInventory(): void {
    if (this.inventory.isOpen) this.inventory.close();
    if (this.mode === 'inventory') this.returnToPlay();
  }

  /** Ausgewählten Schnellzugriffs-Gegenstand benutzen (Taste R) */
  private useSelected(): void {
    const e = selectedEntry();
    if (!e) {
      this.hud.toast('Kein Gegenstand ausgewählt – wähle mit 1–5 einen Platz der Schnellzugriffsleiste.', 'info');
      return;
    }
    if (INV_ITEMS[e.def]?.use === 'karte') {
      this.useSelectedMap();
      return;
    }
    const err = useItem(e.uid);
    if (err) this.hud.toast(err, 'info');
  }

  /** Firmenhandy: Stadtplan (nur mit GPS-Empfang im Freien bzw. im Fahrzeug) */
  private useSelectedMap(): void {
    if (this.world.outdoor > 0.5 || this.world.field?.driving) {
      if (!this.nav.bigOpen) this.nav.toggleBig();
    } else this.hud.toast('Im Gebäude hat das Handy keinen GPS-Empfang – geh nach draußen.', 'info');
  }

  private openManage(): void {
    this.setMode('manage');
    releaseLock();
    this.manage.open();
  }

  /** Bauteil aus dem Lager entnehmen: erscheint als Karton in der Hand */
  private takeFromStock(componentId: string): string | null {
    const s = gameStore.getState();
    const hw = HARDWARE[componentId];
    if (!hw) return 'Nicht entnehmbar';
    if ((s.inventory[componentId] ?? 0) <= 0) return 'Nicht vorrätig';
    if (this.world.items.heldId) return 'Hände voll';
    const id = uid('stock');
    s.addInventory(componentId, -1);
    s.addSpawnedItem(id, componentId);
    this.world.spawnStockItem(id, componentId);
    this.world.items.pickUp(id);
    this.manage.close();
    notify(`${hw.name} entnommen. Leg es z. B. auf den Prüfstand oder lagere es am Regal wieder ein.`, 'info', 'Lager');
    return null;
  }

  private openNetLab(): void {
    this.setMode('netlab');
    releaseLock();
    this.loadNetLab().then((nl) => this.mode === 'netlab' && nl.open(), (e) => this.toolFailed(e));
  }

  /** Server-Manager öffnen – auch über NexOS oder das Firmenmenü; beim Schließen geht es dorthin zurück */
  private openServer(mode?: 'exercise' | 'own' | 'project'): void {
    if (this.mode === 'server' || this.mode === 'menu' || this.mode === 'boot') return;
    const from = this.mode;
    this.setMode('server');
    releaseLock();
    this.loadServerConsole().then(
      (sc) =>
        this.mode === 'server' &&
        sc.open(() => {
          if (from === 'computer' && this.os.isOpen) this.setMode('computer');
          else if (from === 'manage' && this.manage.isOpen) this.setMode('manage');
          else this.returnToPlay();
        }, mode),
      (e) => this.toolFailed(e),
    );
  }

  /** Schattenmarkt (Kellerrechner, Arbeitsbank, Wallet …) öffnen */
  private openUnderground(tab?: string): void {
    if (this.mode === 'menu' || this.mode === 'boot' || this.mode === 'underground') return;
    if (!gameStore.getState().underground.owned) return;
    this.setMode('underground');
    releaseLock();
    this.loadUnderground().then((ui) => this.mode === 'underground' && ui.open(tab, () => this.returnToPlay()), (e) => this.toolFailed(e));
  }

  private openPcBuild(): void {
    this.setMode('pcbuild');
    releaseLock();
    this.loadPcBuilder().then((pb) => this.mode === 'pcbuild' && pb.open(), (e) => this.toolFailed(e));
  }

  private buyHardware(id: string): void {
    const hw = HARDWARE[id];
    const r = gameStore.getState().buyHardware(id);
    if (r === 'ok') notify(`${hw?.name} liegt im Ersatzteillager.`, 'success', 'Großhandel: geliefert');
    else if (r === 'money') notify('Dafür reicht das Kapital nicht.', 'warning', 'Großhandel');
  }

  /** Fertigen PC übernehmen: Belohnung je nach Testnote und genutzter Hilfe */
  private finishPc(b: PcBuild): void {
    gameStore.getState().bumpStat('pcsBuilt');
    const s = gameStore.getState();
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
  }

  private buyUpgrade(id: string): void {
    const def = UPGRADES.find((u) => u.id === id);
    const result = gameStore.getState().buyUpgrade(id);
    if (result === 'ok') notify(def?.effect ?? '', 'success', `Ausbau gekauft: ${def?.name}`);
    else if (result === 'money') notify('Dafür reicht das Kapital nicht.', 'warning');
    else if (result === 'level') notify(`Erst ab Unternehmensstufe ${def?.level} verfügbar.`, 'warning');
  }

  private openInfo(data: InfoPanelData): void {
    this.setMode('panel');
    releaseLock();
    this.info.open(data, () => this.returnToPlay());
  }

  // ------------------------------------------------------------------ Spielstände
  private async newGame(): Promise<void> {
    if (this.hybrid) {
      notify('Im Verbund mit dem Spielkern wird der Spielstand vom Kern verwaltet. Ein neues Spiel startest du über den Kern (Spielstand-Datei entfernen oder importieren).', 'warning', 'Spielkern');
      return;
    }
    const existing = await this.saves.load(MAIN_SLOT).catch(() => null);
    if (existing) {
      const ok = await this.confirm.ask('Neues Spiel starten?', 'Dein bisheriger Spielstand wird überschrieben. Dies kann nicht rückgängig gemacht werden.', 'Neues Spiel', true);
      if (!ok) return;
    }
    gameStore.getState().newGame();
    this.os.reset();
    this.serverConsole?.reset();
    this.underground?.reset();
    this.world.syncSpawned([]);
    this.world.syncDevices([]);
    this.world.field?.reset();
    this.world.items.applyStates({});
    this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
    this.enterPlay();
    await this.save(false);
    notify('Willkommen bei Nexus IT Systems! Deine erste Aufgabe steht oben rechts.', 'info', 'Tag 1 · 08:00 Uhr');
  }

  private async continueGame(): Promise<void> {
    if (this.hybrid) {
      // Zustand kommt bereits vom Kern; gespeicherte Position der Three.js-Welt übernehmen (Außenwelt A7),
      // eine Position der Godot-Welt (Entwicklungsreferenz) bzw. keine → Start am Eingang
      this.resetWorldFromState();
      const pose = playerFromPose(this.hybrid.player);
      if (pose) {
        this.player.restore(pose);
        const at = gameStore.getState().field.at;
        if (at !== 'office') {
          const p = relocateLegacySitePos(at, this.player.position.x, this.player.position.z);
          if (p.x !== this.player.position.x || p.z !== this.player.position.z) this.player.spawn(p.x, p.z, this.player.yaw, this.player.pitch);
        }
      } else this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
      this.enterPlay();
      notify('Spielstand des Spielkerns übernommen.', 'success', 'Spielkern');
      return;
    }
    try {
      const save = await this.saves.load(MAIN_SLOT);
      if (!save) {
        notify('Kein Spielstand gefunden.', 'warning');
        return;
      }
      gameStore.getState().hydrate(save.state);
      this.os.reset();
    this.serverConsole?.reset();
    this.underground?.reset();
      this.world.syncSpawned(gameStore.getState().spawnedItems);
      this.world.syncDevices(gameStore.getState().devices.list);
      this.world.field?.reset();
      this.world.items.applyStates(gameStore.getState().items);
      this.player.restore(save.player);
      // Alte Spielstände: Spieler am früheren Kundenstandort (heute Stadtgebiet) → verlegter Standort
      const at = gameStore.getState().field.at;
      if (at !== 'office') {
        const p = relocateLegacySitePos(at, this.player.position.x, this.player.position.z);
        if (p.x !== this.player.position.x || p.z !== this.player.position.z) this.player.spawn(p.x, p.z, this.player.yaw, this.player.pitch);
      }
      this.enterPlay();
      notify('Spielstand geladen.', 'success');
    } catch (err) {
      console.error('[Game] Laden fehlgeschlagen', err);
      notify('Der Spielstand konnte nicht geladen werden.', 'error', 'Fehler');
    }
  }

  private async save(announce: boolean): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    try {
      if (this.hybrid) {
        // Der Kern schreibt die Spielstand-Datei (mit der aktuellen Spielerposition)
        if (this.mode !== 'menu' && this.mode !== 'boot') this.hybrid.reportPose(this.player.snapshot(), true);
        const r = await this.hybrid.request('core.save');
        if (!r.ok) throw new Error(r.error);
        this.autosaveAcc = 0;
        if (announce) notify('Spielstand im Spielkern gespeichert.', 'success');
        return;
      }
      await this.saves.save(MAIN_SLOT, gameStore.getState().snapshot(), this.player.snapshot());
      this.autosaveAcc = 0;
      if (announce) notify('Spielstand gespeichert.', 'success');
    } catch (err) {
      console.error('[Game] Speichern fehlgeschlagen', err);
      notify('Speichern fehlgeschlagen. Ist der Browser-Speicher voll oder deaktiviert?', 'error', 'Speichersystem');
    } finally {
      this.saving = false;
    }
  }

  private async toMainMenu(): Promise<void> {
    await this.save(false);
    this.pause.hide();
    releaseLock();
    this.setMode('menu');
    this.startScreen.setSave(this.hybrid ? this.coreSave() : await this.saves.load(MAIN_SLOT).catch(() => null));
    this.startScreen.show();
  }

  // ------------------------------------------------------------------ Spielkern (Client-Modus) und Spielstand-Dateien
  /** Mit dem Spielkern verbinden; bei Erfolg ist der lokale Store ein Spiegel des Kerns */
  private async connectCore(conn: CoreConnection): Promise<void> {
    const client = new HybridClient(conn);
    client.onEvent = (name, data) => {
      // Meldungen/Klänge aus dem Kern (z. B. Simulation, Aufrufe von Godot); eigene Aufrufe zeigt die Vorhersage an
      if (name === 'notify' || name === 'sound') bus.emit(name, data as never);
    };
    client.onStatus = (status, text) => {
      if (status === 'offline' && this.hybrid) notify(`${text}. Änderungen werden nicht mehr gespeichert – bitte Seite neu laden, sobald der Kern läuft.`, 'error', 'Spielkern');
    };
    // 20 s: Direkt nach dem Weltaufbau ist der Haupt-Thread in einem frischen Browserprofil (kein Shader-Cache) teils
    // mehrere Sekunden belegt – das „open“-Ereignis käme sonst erst nach dem Zeitlimit an. Ein nicht laufender Kern
    // meldet sich sofort mit einem Verbindungsfehler, wartet also nicht so lange.
    if (await client.connect(20000)) {
      this.hybrid = client;
      notify(`Mit dem Spielkern verbunden (Port ${conn.port}). Spielstand und Uhr kommen vom Kern.`, 'success', 'Spielkern');
      console.info('[Game] Client-Modus aktiv – Systemaufrufe werden an den Spielkern weitergeleitet.');
    } else {
      client.close();
      notify(`Der Spielkern auf Port ${conn.port} ist nicht erreichbar oder das Token stimmt nicht. Die Web-Version läuft mit dem Browser-Spielstand weiter.`, 'warning', 'Spielkern');
    }
  }

  /** Spielstand-Ansicht des Kerns für den Startbildschirm */
  private coreSave(): SaveGame {
    const player = playerFromPose(this.hybrid?.player) ?? { x: SPAWN.x, y: 0, z: SPAWN.z, yaw: SPAWN.yaw, pitch: 0 };
    return { version: 2, savedAt: Date.now(), state: gameStore.getState().snapshot(), player };
  }

  /** Welt an den aktuellen Zustand anpassen (nach Laden/Import) */
  private resetWorldFromState(): void {
    const s = gameStore.getState();
    this.os.reset();
    this.serverConsole?.reset();
    this.underground?.reset();
    this.world.syncSpawned(s.spawnedItems);
    this.world.syncDevices(s.devices.list);
    this.world.field?.reset();
    this.world.items.applyStates(s.items);
  }

  /** Laufenden Spielstand als Datei sichern */
  private exportSave(): void {
    downloadSave({ version: 1, savedAt: Date.now(), state: gameStore.getState().snapshot(), player: this.player.snapshot() });
    notify('Spielstand exportiert (Download-Ordner).', 'success');
  }

  /** Gespeicherten Spielstand (Startbildschirm) als Datei sichern */
  private async exportStoredSave(): Promise<void> {
    const save = this.hybrid ? this.coreSave() : await this.saves.load(MAIN_SLOT).catch(() => null);
    if (!save) return notify('Kein Spielstand vorhanden.', 'warning');
    downloadSave(save);
    notify('Spielstand exportiert (Download-Ordner).', 'success');
  }

  /** Spielstand aus Datei übernehmen – in den Browser-Speicher bzw. im Client-Modus in den Spielkern */
  private async importSave(): Promise<void> {
    const text = await pickTextFile();
    if (text === null) return;
    let save: SaveGame;
    try {
      save = parseSaveFile(text, { x: SPAWN.x, y: 0, z: SPAWN.z, yaw: SPAWN.yaw, pitch: 0 });
    } catch (err) {
      notify((err as Error).message, 'error', 'Import');
      return;
    }
    const info = `Tag ${save.state.time.day}, Kapital ${Math.round(save.state.company.money).toLocaleString('de-DE')} €`;
    const ok = await this.confirm.ask('Spielstand importieren?', `Der importierte Stand (${info}) ersetzt deinen aktuellen Spielstand.${this.hybrid ? ' Der bisherige Stand des Kerns bleibt als Sicherung erhalten.' : ''}`, 'Importieren', true);
    if (!ok) return;
    try {
      if (this.hybrid) {
        const r = await this.hybrid.request('core.importSave', [save]);
        if (!r.ok) throw new Error(r.error);
        this.startScreen.setSave(this.coreSave());
      } else {
        await this.saves.save(MAIN_SLOT, save.state, save.player);
        this.startScreen.setSave(save);
      }
      notify(`Spielstand importiert (${info}). Mit „Fortsetzen“ weiterspielen.`, 'success', 'Import');
    } catch (err) {
      notify(`Import fehlgeschlagen: ${(err as Error).message}`, 'error', 'Import');
    }
  }

  private async resetSave(): Promise<void> {
    if (this.hybrid) {
      notify('Im Verbund mit dem Spielkern lässt sich der Spielstand hier nicht löschen.', 'warning', 'Spielkern');
      return;
    }
    const ok = await this.confirm.ask(
      'Spielstand zurücksetzen?',
      'Dein gesamter Fortschritt (Kapital, Ziele, Notizen) wird unwiderruflich gelöscht.',
      'Endgültig löschen',
      true,
    );
    if (!ok) return;
    try {
      await this.saves.delete(MAIN_SLOT);
      gameStore.getState().newGame();
      this.os.reset();
    this.serverConsole?.reset();
    this.underground?.reset();
      this.world.syncSpawned([]);
      this.world.syncDevices([]);
      this.world.field?.reset();
      this.world.items.applyStates({});
      this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
      this.pause.hide();
      this.setMode('menu');
      this.startScreen.setSave(null);
      this.startScreen.show();
      notify('Der Spielstand wurde gelöscht.', 'info');
    } catch (err) {
      console.error('[Game] Löschen fehlgeschlagen', err);
      notify('Der Spielstand konnte nicht gelöscht werden.', 'error');
    }
  }

  // ------------------------------------------------------------------ Einstellungen
  private changeSettings(patch: Partial<Settings>): void {
    // Voreinstellung ↔ Einzeloptionen abgleichen (Voreinstellung setzt alles, Einzeloption → „eigene“)
    gameStore.getState().updateSettings(graphicsPatch(gameStore.getState().settings, patch));
    const s = gameStore.getState().settings;
    this.applySettings(s);
    window.clearTimeout(this.settingsTimer);
    this.settingsTimer = window.setTimeout(() => {
      this.saves.saveSettings(s).catch((err) => console.warn('[Game] Einstellungen nicht gespeichert', err));
    }, 400);
  }

  private applySettings(s: Settings): void {
    this.world.applySettings(s);
    this.player.applySettings(s);
    this.audio.setVolume(s.volume);
    this.audio.setAmbienceEnabled(s.ambience);
  }

  // ------------------------------------------------------------------ Schleife
  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const mode = this.mode;
    const store = gameStore.getState();

    const active = mode === 'playing' && this.input.pointerLocked;
    if (active) {
      if (this.world.field?.driving) {
        // Im Firmenfahrzeug: Fahrsteuerung statt Laufen
        this.world.field.updateDrive(dt, this.input);
        this.hud.setPrompt(this.world.field.driving ? this.world.field.drivePrompt() : null);
      } else {
        this.player.gearFactor = loadSpeed(store.playerInv) * (boostActive(store) ? 1.12 : 1);
        this.player.update(dt, this.input, this.world.collision, store.settings);
        this.handleInteraction(dt);
      }
      this.trackRoom();
      // Navigation: M Stadtplan, N nächstes Ziel
      if (this.input.wasPressed('KeyM')) this.nav.toggleBig();
      if (this.input.wasPressed('KeyN')) this.world.gps?.nextTarget();
    } else {
      this.world.items.update(dt, this.player.camera, false, false);
      if (mode === 'menu' || mode === 'boot') this.updateMenuCamera(dt);
    }

    this.world.handItems?.setSuppressed(!!this.world.field?.driving);
    this.hotbar.setVisible(mode !== 'inventory');
    const timeRuns = active || mode === 'inventory' || mode === 'computer' || mode === 'panel' || mode === 'manage' || mode === 'pcbuild' || mode === 'netlab' || mode === 'server' || mode === 'underground';
    // Client-Modus: Die Uhr gehört dem Kern – nur melden, ob gespielt wird
    if (this.hybrid) {
      this.hybrid.reportClock(timeRuns);
      // Spielerposition 2×/s an den Kern (wird beim Schließen des Fensters mitgespeichert)
      this.poseAcc += dt;
      if (this.poseAcc >= 0.5 && mode !== 'menu' && mode !== 'boot') {
        this.poseAcc = 0;
        this.hybrid.reportPose(this.player.snapshot());
      }
    } else if (timeRuns) this.advanceTime(dt);

    this.world.update(dt, this.player.position);
    this.updateNav(dt, mode);
    this.updateAmbience(mode);
    this.hud.update(dt, store.settings.showFps, this.world.stats, store.settings.showFps ? this.world.graphicsInfo : undefined);
    this.world.setTimeOfDay(store.time.minute);
    this.input.endFrame();
    this.world.render(this.viewCamera);
  };

  /** Aktive Kamera: zu Fuß die Ich-Perspektive, im Fahrzeug die Verfolgerkamera (nur solange gefahren wird) */
  private get viewCamera() {
    return this.world.field?.driving ? this.world.field.camera : this.player.camera;
  }

  /** GPS nachführen und Minikarte/Stadtplan zeichnen (im Freien und beim Fahren) */
  private updateNav(dt: number, mode: GameMode): void {
    const gps = this.world.gps;
    if (!gps) return;
    const heading = this.world.field?.heading ?? null;
    const yaw = heading ?? this.player.yaw;
    gps.update(dt, this.player.position, { x: -Math.sin(yaw), z: -Math.cos(yaw) });
    const show = (mode === 'playing' || mode === 'paused') && (this.world.outdoor > 0.5 || !!this.world.field?.driving);
    this.nav.update(dt, gps.view, show);
  }

  /** Raumklang: Server-Brummen wird lauter, je näher man dem Serverraum kommt */
  private updateAmbience(mode: GameMode): void {
    if (!this.audio.ready) return;
    const p = this.player.position;
    let proximity = 0;
    if (mode !== 'menu' && mode !== 'boot') {
      const inServer = p.x > 17 && p.x < 24 && p.z > 0 && p.z < 7;
      const dist = Math.hypot(p.x - 20.5, p.z - 3.5);
      proximity = inServer ? 1 : Math.max(0, 0.35 * (1 - (dist - 3.5) / 6));
    }
    this.audio.updateAmbience(proximity, mode === 'playing' || mode === 'panel');
    // Wohnsiedlung (W5): Fernseher und Musik aus den Wohnungen in der Nähe
    const nb = mode === 'menu' || mode === 'boot' ? { tv: 0, music: 0 } : (this.world.residents?.soundLevels() ?? { tv: 0, music: 0 });
    this.audio.setNeighbourhood(nb.tv, nb.music, mode === 'playing' || mode === 'panel');
    // Büro-Atmosphäre: Mitarbeiter tippen hörbar, wenn man im Hauptbüro ist
    const staff = gameStore.getState().company.employees.filter((e) => !e.training).length;
    if (staff && mode === 'playing' && this.lastRoomId === 'office') {
      this.typingTimer -= 1 / 60;
      if (this.typingTimer <= 0) {
        this.audio.play('typing', 0.12 + 0.04 * staff);
        this.typingTimer = Math.random() < 0.25 ? 0.6 + Math.random() * 1.5 : 0.09 + Math.random() * 0.12;
      }
    }
  }

  private advanceTime(dt: number): void {
    this.minuteAcc += dt * GAME_MINUTES_PER_SECOND * (gameStore.getState().settings.timeScale ?? 1);
    if (this.minuteAcc >= 1) {
      const whole = Math.floor(this.minuteAcc);
      this.minuteAcc -= whole;
      gameStore.getState().advanceMinutes(whole);
    }
    this.playAcc += dt;
    if (this.playAcc >= 1) {
      const whole = Math.floor(this.playAcc);
      this.playAcc -= whole;
      gameStore.getState().addPlayTime(whole);
    }
    this.autosaveAcc += dt;
    if (this.autosaveAcc >= AUTOSAVE_INTERVAL) {
      this.autosaveAcc = 0;
      void this.save(false).then(() => notify('Automatisch gespeichert.', 'info'));
    }
  }

  private trackRoom(): void {
    // Beim Kunden (Außendienst): Name des Kunden statt Raum
    const at = gameStore.getState().field.at;
    if (inVanRoom(this.player.position.x, this.player.position.z)) {
      if (this.lastRoomId === 'van') return;
      this.lastRoomId = 'van';
      gameStore.getState().setRoom('Laderaum · mobile Werkstatt');
      bus.emit('room:changed', { roomId: 'van', name: 'Laderaum · mobile Werkstatt' });
      return;
    }
    if (at !== 'office' && inSiteArea(this.player.position.z)) {
      if (this.lastRoomId === `site:${at}`) return;
      this.lastRoomId = `site:${at}`;
      const name = CUSTOMERS.find((c) => c.id === at)?.name ?? 'Kunde';
      gameStore.getState().setRoom(name);
      bus.emit('room:changed', { roomId: `site:${at}`, name });
      return;
    }
    const room = roomAt(this.player.position.x, this.player.position.z);
    if (!room) {
      // Außenwelt: Firmengelände, Kundengrundstück oder Straße (mit Abstand-Hysterese, siehe outdoorPlace)
      const place = outdoorPlace(this.player.position.x, this.player.position.z, this.lastRoomId);
      if (place.id === this.lastRoomId) return;
      this.lastRoomId = place.id;
      gameStore.getState().setRoom(place.name);
      bus.emit('room:changed', { roomId: place.id, name: place.name });
      return;
    }
    if (room.id === this.lastRoomId) return;
    this.lastRoomId = room.id;
    const s = gameStore.getState();
    s.setRoom(room.name);
    s.trackVisit(room.id);
    bus.emit('room:changed', { roomId: room.id, name: room.name });
  }

  /** Langsamer Kameraschwenk im Hauptmenü */
  private updateMenuCamera(dt: number): void {
    this.menuTime += dt;
    const cam = this.player.camera;
    cam.position.set(11.5, 1.75, 8.3);
    cam.rotation.set(-0.06, Math.PI / 2 + Math.sin(this.menuTime * 0.12) * 0.75, 0);
  }

  // ------------------------------------------------------------------ Debug
  /** Nur im Entwicklungsmodus: Hilfsfunktionen für Tests in der Konsole */
  private exposeDebug(): void {
    (window as unknown as { __game: unknown }).__game = {
      store: gameStore,
      hybrid: () => this.hybrid,
      player: this.player,
      world: this.world,
      teleport: (x: number, z: number, yaw = 0) => this.player.spawn(x, z, yaw),
      interactTarget: () => this.world.interaction.target,
      stepPlayer: (seconds: number, keys: string[] = []) => {
        keys.forEach((k) => window.dispatchEvent(new KeyboardEvent('keydown', { code: k })));
        const steps = Math.round(seconds * 60);
        for (let i = 0; i < steps; i++) this.player.update(1 / 60, this.input, this.world.collision, gameStore.getState().settings);
        keys.forEach((k) => window.dispatchEvent(new KeyboardEvent('keyup', { code: k })));
        this.trackRoom();
        return { x: this.player.position.x, z: this.player.position.z };
      },
      /** Im Fahrzeug fahren (Tasten z. B. ['KeyW', 'KeyA']); einzelne Tastendrücke (KeyE/KeyM) über press */
      drive: (seconds: number, keys: string[] = [], press?: string) => {
        if (!this.world.field?.driving) return null;
        keys.forEach((k) => window.dispatchEvent(new KeyboardEvent('keydown', { code: k })));
        const steps = Math.round(seconds * 60);
        for (let i = 0; i < steps; i++) {
          this.world.field.updateDrive(1 / 60, this.input);
          this.input.endFrame();
          if (!this.world.field.driving) break;
        }
        keys.forEach((k) => window.dispatchEvent(new KeyboardEvent('keyup', { code: k })));
        if (press) {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: press }));
          this.world.field.updateDrive(1 / 60, this.input);
          window.dispatchEvent(new KeyboardEvent('keyup', { code: press }));
          this.input.endFrame();
        }
        this.trackRoom();
        return { x: this.player.position.x, z: this.player.position.z, driving: this.world.field.driving };
      },
      updateInteraction: () => {
        this.world.update(0.016, this.player.position);
        this.world.interaction.update(this.player.camera, 0.016);
        return this.world.interaction.target;
      },
      interact: () => this.world.interaction.interact(),
      /** Einen Spielframe der Interaktion simulieren, optional mit gedrückter Taste (z. B. 'KeyE') */
      frame: (key?: string) => {
        this.world.update(0.016, this.player.position);
        this.world.scene.updateMatrixWorld();
        if (key) window.dispatchEvent(new KeyboardEvent('keydown', { code: key }));
        this.handleInteraction(0.016);
        this.input.endFrame();
        if (key) window.dispatchEvent(new KeyboardEvent('keyup', { code: key }));
        return { target: this.world.interaction.target, held: this.world.items.heldId, canPlace: this.world.items.canPlace, snap: this.world.items.placementSnap };
      },
      render: () => this.world.render(this.viewCamera),
      vehicleCamera: () => this.world.field?.camera,
      nav: () => this.nav,
      plots: () => this.world.plots,
      workshop: () => this.world.workshop,
      items: this.world.items,
      newGame: () => this.newGame(),
      openPcBuild: () => this.openPcBuild(),
      openNetLab: () => this.openNetLab(),
      openServer: (mode?: 'exercise' | 'own' | 'project') => this.openServer(mode),
      openUnderground: (tab?: string) => this.openUnderground(tab),
      /** Pausemenü mit der Charakteranpassung öffnen */
      openAvatar: () => {
        this.setMode('paused');
        this.pause.show();
        return this.pause.openAvatar();
      },
      openManage: (section?: string) => {
        this.openManage();
        if (section) (this.manage as unknown as { go(s: string): void }).go(section);
      },
      setPlaying: () => {
        this.startScreen.hide();
        this.setMode('playing');
      },
    };
  }
}
