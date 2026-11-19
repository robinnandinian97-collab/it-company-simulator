import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  HalfFloatType,
  HemisphereLight,
  Mesh,
  type Object3D,
  PCFShadowMap,
  PCFSoftShadowMap,
  PlaneGeometry,
  type Material,
  PMREMGenerator,
  type PointLight,
  SRGBColorSpace,
  Scene,
  Vector2,
  WebGLRenderTarget,
  WebGLRenderer,
  type PerspectiveCamera,
  Vector3,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { graphicsProfile, type GraphicsProfile } from './graphicsProfile';
import { applyTextureQuality } from './textures';
import { screenMaterials } from './materials';
import { spinners } from './animation';
import { updateScreens } from './screens';
import { DEFAULT_SETTINGS } from '@/state/settings';
import { CollisionWorld } from '@/physics/CollisionWorld';
import { InteractionSystem } from '@/interaction/InteractionSystem';
import { ItemSystem } from '@/systems/items/ItemSystem';
import type { PlayerController } from '@/player/PlayerController';
import type { Settings } from '@/state/settings';
import { createMaterials, type Materials } from './materials';
import { setMaxAnisotropy } from './textures';
import type { Updater, WorldContext } from './WorldContext';
import { buildReception } from './rooms/reception';
import { buildNetLab } from './rooms/netlab';
import { buildServerRoom } from './rooms/serverroom';
import { buildOffice } from './rooms/office';
import { buildWorkshop } from './rooms/workshop';
import { buildCorridor } from './rooms/corridor';
import { inspectHardware } from './rooms/interact';
import { productBox } from './props/hardware';
import { screenMaterial } from './materials';
import { labelTexture } from './textures';
import { HARDWARE } from '@/data/hardware';
import type { ComponentKind } from '@/types/domain';
import { batchStatic, collectCandidates, relativeMatrix } from './staticBatch';
import { roomAt } from './layout';
import { outsideViews } from './structure';
import { createDeviceItems } from './rooms/devices';
import { buildAnnex, type AnnexHandle } from './rooms/annex';
import { buildField, type FieldHandle } from './rooms/field';
import { buildStreet } from './rooms/street';
import { buildSites, type SitesHandle } from './rooms/sites';
import { buildBasement, type BasementHandle } from './rooms/basement';
import type { CustomerDevice } from '@/types/domain';

/** Kartongrößen (B × H × T in Metern) je Bauteilart */
const BOX_SIZES: Partial<Record<ComponentKind, [number, number, number]>> = {
  ram: [0.16, 0.04, 0.1],
  ssd: [0.13, 0.03, 0.1],
  hdd: [0.16, 0.05, 0.12],
  psu: [0.22, 0.12, 0.2],
  gpu: [0.32, 0.08, 0.16],
  mainboard: [0.3, 0.07, 0.27],
  cpu: [0.12, 0.08, 0.12],
};

/**
 * Besitzt Renderer, Szene, Licht und alle Weltinhalte.
 */
export class World {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly collision = new CollisionWorld();
  readonly interaction: InteractionSystem;
  readonly items: ItemSystem;
  private readonly updaters: Updater[] = [];
  private readonly sun: DirectionalLight;
  private hemi!: HemisphereLight;
  private daylight = -1;
  private mats!: Materials;
  private elapsed = 0;
  private shadowAcc = 0;
  private readonly labelCache = new Map<string, Material>();
  /** aktuelle technische Grafikwerte (aus den Einstellungen) */
  private profile: GraphicsProfile = graphicsProfile(DEFAULT_SETTINGS);
  /** Nachbearbeitung (nur wenn Effekte aktiv) */
  private composer: EffectComposer | null = null;
  private composerKey = '';
  /** Raumlichter des Gebäudes (Beleuchtung „Einfach“ schaltet sie ab; Keller ausgenommen) */
  private roomLights: PointLight[] = [];
  private readonly shadowCenter = new Vector2(Number.NaN, Number.NaN);
  private readonly fogColor = new Color();

  constructor(container: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    // Die Szene ist überwiegend statisch: Schatten nur periodisch neu berechnen (siehe update)
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);
    setMaxAnisotropy(Math.min(16, this.renderer.capabilities.getMaxAnisotropy()));

    this.scene.background = new Color(0x0b0f14);
    this.scene.fog = new Fog(0x0b0f14, 30, 60);

    // Umgebungsreflexionen für realistische Materialien
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    // Himmel kühl, Boden warm: weiches Füll-Licht mit leichtem Farbverlauf
    this.hemi = new HemisphereLight(0xeef3ff, 0x4a4036, 0.32);
    this.scene.add(this.hemi);

    // Hauptlicht von oben (durch die Decke, die selbst keinen Schatten wirft) für Kontaktschatten.
    // Der Schattenbereich folgt dem Spieler (siehe update), damit die Auflösung dort ankommt, wo man hinsieht.
    this.sun = new DirectionalLight(0xfff1e2, 1.3);
    this.sun.position.set(14, 22, 6);
    this.sun.target.position.set(12, 0, 8.25);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = -12;
    cam.right = 12;
    cam.top = 12;
    cam.bottom = -12;
    cam.near = 5;
    cam.far = 45;
    // Normal-Bias gegen Schattenakne auf senkrechten Flächen, die das Licht nur streift (Laibungen)
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);

    this.interaction = new InteractionSystem(this.scene);
    this.items = new ItemSystem(this.scene, this.interaction);
    this.items.viewScene.environment = this.scene.environment;
    this.items.viewScene.environmentIntensity = 0.5;
    // Welt und getragener Gegenstand werden nacheinander in denselben Framebuffer gezeichnet
    this.renderer.autoClear = false;
    // Leistungswerte über beide Render-Durchgänge (Welt + Gegenstand in der Hand) zählen
    this.renderer.info.autoReset = false;
  }

  /** Gemeinsame Materialbibliothek (auch für die 3D-Vorschau der PC-Montage) */
  get materials(): Materials {
    return this.mats;
  }

  /** Welt + getragenen Gegenstand rendern */
  render(camera: PerspectiveCamera): void {
    const far = this.profile.view.far;
    if (camera.far !== far) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    this.renderer.info.reset();
    const composer = this.ensureComposer(camera);
    if (composer) {
      composer.render();
      this.renderer.setRenderTarget(null);
    } else {
      this.renderer.clear();
      this.renderer.render(this.scene, camera);
    }
    this.items.render(this.renderer);
  }

  /**
   * Nachbearbeitung je nach Effektstufe: Szene in ein HDR-Ziel (mit MSAA), optional Umgebungsverdeckung
   * (GTAO, auf Wunsch in halber Auflösung), Leuchten heller Flächen (Bloom), danach Tone-Mapping + sRGB.
   */
  private ensureComposer(camera: PerspectiveCamera): EffectComposer | null {
    const e = this.profile.effects;
    if (!e.composer) {
      if (this.composer) this.disposeComposer();
      return null;
    }
    const key = JSON.stringify(e);
    if (this.composer && this.composerKey === key) return this.composer;
    this.disposeComposer();
    const r = this.renderer;
    const size = r.getSize(new Vector2());
    const ratio = r.getPixelRatio();
    const target = new WebGLRenderTarget(size.x * ratio, size.y * ratio, { type: HalfFloatType, samples: e.msaa });
    const composer = new EffectComposer(r, target);
    composer.setPixelRatio(ratio);
    composer.addPass(new RenderPass(this.scene, camera));
    if (e.ao) {
      const ao = new GTAOPass(this.scene, camera, size.x * ratio, size.y * ratio);
      ao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: e.aoScale < 1 ? 12 : 16 });
      ao.blendIntensity = 0.85;
      // Halbe Auflösung: interne Puffer kleiner, das Ergebnis wird beim Mischen hochskaliert
      const setSize = ao.setSize.bind(ao);
      ao.setSize = (w: number, h: number) => setSize(Math.max(1, Math.round(w * e.aoScale)), Math.max(1, Math.round(h * e.aoScale)));
      // Glas/transparente und unbeleuchtete Flächen sowie Kleinteile erzeugen keine sichtbare
      // Verdeckung – im Normalen-Durchgang weglassen spart dort viele Draw Calls
      const hidden: Object3D[] = [];
      const internals = ao as unknown as { overrideVisibility(): void; restoreVisibility(): void };
      const over = internals.overrideVisibility.bind(ao);
      const restore = internals.restoreVisibility.bind(ao);
      internals.overrideVisibility = () => {
        over();
        this.scene.traverseVisible((o) => {
          const m = o as Mesh;
          if (!m.isMesh) return;
          const mat = m.material as Material | Material[];
          if (Array.isArray(mat) || mat.transparent || o.name === 'fan' || (mat as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) return void hidden.push(o);
          if (o.name === 'staticBatch') return;
          // nicht zusammengefasste Einzelteile (Gegenstände, Lüfter, Bildschirme …) nur ab Möbelgröße
          const geo = m.geometry;
          if (!geo.boundingSphere) geo.computeBoundingSphere();
          const s = o.scale;
          if (geo.boundingSphere!.radius * Math.max(s.x, s.y, s.z) < 0.3) hidden.push(o);
        });
        for (const o of hidden) o.visible = false;
      };
      internals.restoreVisibility = () => {
        for (const o of hidden) o.visible = true;
        hidden.length = 0;
        restore();
      };
      composer.addPass(ao);
    }
    if (e.bloom) {
      const bloom = new UnrealBloomPass(new Vector2(size.x * ratio, size.y * ratio), 0.42, 0.55, 0.95);
      if (e.bloomHalfRes) {
        const setSize = bloom.setSize.bind(bloom);
        bloom.setSize = (w: number, h: number) => setSize(Math.round(w / 2), Math.round(h / 2));
      }
      composer.addPass(bloom);
    }
    composer.addPass(new OutputPass());
    composer.setSize(size.x, size.y);
    this.composer = composer;
    this.composerKey = key;
    // Unbeleuchtete Bildschirme durchlaufen hier das Tone-Mapping mit – leicht anheben, damit sie gleich hell wirken
    for (const m of screenMaterials) m.color.setScalar(1.55);
    return composer;
  }

  private disposeComposer(): void {
    if (!this.composer) return;
    for (const p of this.composer.passes) (p as { dispose?: () => void }).dispose?.();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer = null;
    this.composerKey = '';
    for (const m of screenMaterials) m.color.setScalar(1);
  }

  /** Baut alle Räume. Gibt die Anzahl der Objekte für die Diagnose zurück. */
  build(player: PlayerController): void {
    const t0 = performance.now();
    this.mats = createMaterials();
    this.buildTimes.materials = Math.round(performance.now() - t0);
    const ctx: WorldContext = {
      scene: this.scene,
      collision: this.collision,
      interaction: this.interaction,
      items: this.items,
      mats: this.mats,
      updaters: this.updaters,
      addOccluder: (o) => this.interaction.addOccluder(o),
    };
    const { serverDoor } = buildCorridor(ctx);
    buildReception(ctx, player);
    buildNetLab(ctx);
    buildServerRoom(ctx, serverDoor);
    buildOffice(ctx);
    buildWorkshop(ctx);
    this.deviceSync = createDeviceItems(this.scene, this.items, this.mats);
    this.annex = buildAnnex(ctx);
    this.basement = buildBasement(ctx);
    this.field = buildField(ctx, player);
    buildStreet(ctx);
    this.sites = buildSites(ctx);

    // Statische Objekte: Matrizen einmalig berechnen
    this.scene.updateMatrixWorld(true);
    // Raumlichter des Gebäudes merken (der Keller behält seine drei Lichter immer)
    this.roomLights = [];
    const wp = new Vector3();
    this.scene.traverse((o) => {
      if (!(o as PointLight).isPointLight) return;
      o.getWorldPosition(wp);
      if (roomAt(wp.x, wp.z)?.id === 'basement') return;
      // etwas weniger Grundhelligkeit, dafür mehr Verlauf zwischen Leuchte und Raumecken
      (o as PointLight).intensity *= 0.85;
      this.roomLights.push(o as PointLight);
    });
    this.buildTimes.rooms = Math.round(performance.now() - t0) - this.buildTimes.materials;
    // Grafikeinstellungen auf die neu erzeugten Materialien/Lichter anwenden
    const t1 = performance.now();
    this.applyProfile(true);
    this.buildTimes.textures = Math.round(performance.now() - t1);
  }

  /** Dauer der Aufbauschritte in ms (Diagnose, siehe Konsole beim Start) */
  readonly buildTimes = { materials: 0, rooms: 0, textures: 0 };

  /**
   * Bauteil aus dem Lager als originalverpackten Karton erzeugen.
   * Ursprungsort ist das Regal neben dem Lager; meist wird er sofort in die Hand genommen.
   */
  spawnStockItem(id: string, componentId: string): void {
    const hw = HARDWARE[componentId];
    if (!hw || this.items.has(id)) return;
    const [w, h, d] = BOX_SIZES[hw.kind] ?? [0.2, 0.08, 0.15];
    const box = productBox(this.mats, w, h, d);
    let label = this.labelCache.get(componentId);
    if (!label) {
      label = screenMaterial(
        labelTexture([hw.name, `${hw.manufacturer} · ${hw.kind.toUpperCase()}`], { w: 512, h: 160, bg: '#f4f6f8', fg: '#1d2836', accent: '#3b8cff', font: 40 }),
      );
      this.labelCache.set(componentId, label);
    }
    const plate = new Mesh(new PlaneGeometry(w * 0.85, Math.min(h * 0.8, w * 0.27)), label);
    plate.position.set(0, h / 2, d / 2 + 0.002);
    box.add(plate);
    const slot = this.items.dynamicIds().length % 4;
    box.position.set(13.42, 0.696, 10.62 + slot * 0.25);
    box.rotation.y = Math.PI / 2;
    this.scene.add(box);
    this.items.register({
      id,
      name: `${hw.name} (OVP)`,
      object: box,
      componentId,
      dynamic: true,
      hold: { size: 0.17, rotation: [0.35, -0.5, 0] },
      inspect: () => inspectHardware(componentId),
    });
  }

  private deviceSync: ((list: CustomerDevice[]) => void) | null = null;
  private annex: AnnexHandle | null = null;
  private basement: BasementHandle | null = null;
  /** Außendienst: Firmenparkplatz, Fahrzeuge, Fahren (Game fragt `field.driving` ab) */
  field: FieldHandle | null = null;
  private sites: SitesHandle | null = null;

  /** Nach dem (optionalen) Batching: Ausbauten an den Spielstand anpassen und Änderungen verfolgen */
  finishBuild(): void {
    this.annex?.activate();
    this.basement?.activate();
    this.field?.activate();
    this.sites?.activate();
  }

  /** Kundengeräte (Geräteannahme) als Gegenstände an den Spielstand anpassen – vor applyStates aufrufen */
  syncDevices(list: CustomerDevice[]): void {
    this.deviceSync?.(list);
  }

  /** Dynamische Gegenstände an den Spielstand anpassen (Laden / Neues Spiel) */
  syncSpawned(list: { id: string; componentId: string }[]): void {
    const wanted = new Set(list.map((l) => l.id));
    for (const id of this.items.dynamicIds()) if (!wanted.has(id)) this.items.unregister(id);
    for (const l of list) if (!this.items.has(l.id)) this.spawnStockItem(l.id, l.componentId);
  }

  /**
   * Grafikeinstellungen umsetzen (siehe graphicsProfile.ts): Render-Auflösung, Schatten, Texturen,
   * Sichtweite, Beleuchtung und Nachbearbeitung. Jede Option wirkt messbar (Leistungsanzeige:
   * FPS, Draw Calls, Dreiecke).
   */
  applySettings(s: Settings): void {
    this.profile = graphicsProfile(s);
    this.applyProfile(false);
  }

  private applyProfile(afterBuild: boolean): void {
    const p = this.profile;
    // Auflösung
    const ratio = Math.min(window.devicePixelRatio, p.maxDpr) * p.renderScale;
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 1e-3) {
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.disposeComposer();
    }
    // Schatten
    const sh = p.shadow;
    const type = sh.soft ? PCFSoftShadowMap : PCFShadowMap;
    const shadowChanged = this.renderer.shadowMap.type !== type || this.sun.shadow.mapSize.x !== sh.mapSize;
    if (shadowChanged) {
      this.renderer.shadowMap.type = type;
      this.sun.shadow.mapSize.set(sh.mapSize, sh.mapSize);
      this.sun.shadow.map?.dispose();
      (this.sun.shadow as { map: unknown }).map = null;
    }
    this.sun.shadow.radius = sh.radius;
    const cam = this.sun.shadow.camera;
    if (cam.right !== sh.extent) {
      cam.left = cam.bottom = -sh.extent;
      cam.right = cam.top = sh.extent;
      cam.updateProjectionMatrix();
      this.shadowCenter.set(Number.NaN, Number.NaN);
    }
    if (this.renderer.shadowMap.enabled !== sh.enabled || shadowChanged) {
      this.renderer.shadowMap.enabled = sh.enabled;
      this.sun.castShadow = sh.enabled;
      this.renderer.shadowMap.needsUpdate = true;
      this.recompileMaterials();
    }
    // Texturen (Auflösung, Detailkarten, Anisotropie)
    applyTextureQuality(p.texture);
    // Beleuchtung: Raumlichter an/aus (Lichtanzahl ändert die Shader → einmalige Neukompilierung)
    let lightsChanged = false;
    for (const l of this.roomLights) {
      if (l.visible !== p.lighting.pointLights) {
        l.visible = p.lighting.pointLights;
        lightsChanged = true;
      }
    }
    if (lightsChanged && !afterBuild) this.renderer.shadowMap.needsUpdate = true;
    this.applyAmbient();
  }

  private recompileMaterials(): void {
    this.scene.traverse((o) => {
      const mat = (o as { material?: { needsUpdate: boolean } | { needsUpdate: boolean }[] }).material;
      if (Array.isArray(mat)) mat.forEach((m) => (m.needsUpdate = true));
      else if (mat) mat.needsUpdate = true;
    });
  }

  /** Name der Grafikkarte (soweit der Browser ihn meldet) */
  get gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String((ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? '');
  }

  /** Grafikkennzahlen für die Leistungsanzeige */
  get graphicsInfo(): { effects: string; shadowMap: number; pixelRatio: number; lights: number } {
    return {
      effects: [this.profile.effects.ao ? 'AO' : '', this.profile.effects.bloom ? 'Bloom' : '', this.profile.effects.msaa ? `MSAA×${this.profile.effects.msaa}` : ''].filter(Boolean).join(' + ') || 'aus',
      shadowMap: this.profile.shadow.enabled ? this.profile.shadow.mapSize : 0,
      pixelRatio: Math.round(this.renderer.getPixelRatio() * 100) / 100,
      lights: this.roomLights.filter((l) => l.visible).length,
    };
  }

  /**
   * Tageszeit: Ausblick vor den Fenstern (Tag → Dämmerung → Nacht mit beleuchteten
   * Fenstern) und Grundhelligkeit folgen der Spielzeit. Die Raumbeleuchtung bleibt an.
   */
  setTimeOfDay(minuteOfDay: number): void {
    const h = minuteOfDay / 60;
    const ramp = (a: number, b: number, x: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
    const day = h < 12 ? ramp(5.5, 7.5, h) : 1 - ramp(18.5, 20.5, h);
    const dusk = h < 12 ? Math.max(0, 1 - Math.abs(h - 6.8) / 1.2) : Math.max(0, 1 - Math.abs(h - 19.3) / 1.3);
    const key = Math.round(day * 50) * 100 + Math.round(dusk * 50);
    if (key === this.daylight) return;
    this.daylight = key;
    for (const v of outsideViews) {
      v.night.opacity = 1 - day;
      v.night.visible = day < 0.999;
      v.day.color.setRGB(1, 1 - dusk * 0.22, 1 - dusk * 0.38);
    }
    this.applyAmbient(day);
  }

  /** Grundhelligkeit; im Keller kein Tageslicht, nur schwaches Umgebungslicht (Stimmung über eigene Lichter) */
  private dayFactor = 1;
  private inCellar = false;
  private applyAmbient(day = this.dayFactor): void {
    this.dayFactor = day;
    const cellar = this.inCellar;
    const l = this.profile.lighting;
    // Umgebungsreflexion bewusst schwach: sie hellt sonst alle Flächen gleichmäßig auf (flaches Bild)
    this.hemi.intensity = cellar ? 0.3 : 0.34 * l.hemiScale * (0.65 + 0.35 * day);
    this.scene.environmentIntensity = cellar ? 0.3 : 0.16 * l.envScale * (0.75 + 0.25 * day);
    this.sun.intensity = cellar ? 0 : 1.3;
    // Nebel/Hintergrund: im Gebäude helles Grau (Sichtweite), im Keller fast schwarz
    const v = this.profile.view;
    this.fogColor.set(cellar ? 0x0b0f14 : v.far < 60 ? 0x8b939c : 0x0b0f14);
    const fog = this.scene.fog as Fog;
    fog.color.copy(this.fogColor);
    fog.near = v.fogNear;
    fog.far = v.fogFar;
    (this.scene.background as Color).copy(this.fogColor);
  }

  /** Leistungswerte des letzten Bildes */
  get stats(): { calls: number; triangles: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  update(dt: number, playerPos: Vector3): void {
    this.elapsed += dt;
    this.shadowAcc += dt;
    if (this.shadowAcc >= this.profile.shadow.interval) {
      this.shadowAcc = 0;
      this.renderer.shadowMap.needsUpdate = true;
      this.followShadow(playerPos);
    }
    for (const u of this.updaters) u(dt, this.elapsed, playerPos);
    const cellar = roomAt(playerPos.x, playerPos.z)?.id === 'basement';
    if (cellar !== this.inCellar) {
      this.inCellar = cellar;
      this.applyAmbient();
    }
    if (this.mats) {
      const t = this.elapsed;
      const m = this.mats;
      // Netzwerk-/Festplatten-LEDs: unregelmäßiges Flackern aus überlagerten Frequenzen
      m.ledBlinkA.emissiveIntensity = Math.sin(t * 23) + Math.sin(t * 7.3) * 0.6 > 0.2 ? 2.6 : 0.12;
      m.ledBlinkB.emissiveIntensity = Math.sin(t * 31 + 1.3) + Math.sin(t * 4.1) * 0.8 > -0.1 ? 2.6 : 0.12;
      m.ledBlinkC.emissiveIntensity = Math.sin(t * 9 + 0.5) > 0.5 ? 2.0 : 0.2;
      m.ledBlinkD.emissiveIntensity = Math.sin(t * 17 + 2) * Math.sin(t * 2.3) > 0.05 ? 2.4 : 0.15;
      // Herzschlag (zwei kurze Pulse pro Sekunde)
      const hb = (t * 0.8) % 1;
      m.ledBlinkE.emissiveIntensity = hb < 0.08 || (hb > 0.18 && hb < 0.26) ? 2.6 : 0.25;
      // RGB-Beleuchtung: Farbe läuft langsam durch
      m.rgbGlow.emissive.setHSL((t * 0.04) % 1, 0.85, 0.55);
    }
    // Laufende Bildschirminhalte (Monitoring, Terminal, Editor, Diagnose)
    updateScreens(this.elapsed);
    // Lüfter drehen (nur in Spielernähe; abgehängte Teile werden entfernt)
    for (const s of spinners) {
      if (!s.obj.parent) {
        spinners.delete(s);
        continue;
      }
      let root: Object3D = s.obj;
      while (root.parent) root = root.parent;
      const e = s.obj.matrixWorld.elements;
      // Modelle außerhalb der Welt (3D-Vorschau der PC-Montage) drehen immer, in der Welt nur in Spielernähe
      const near = root !== this.scene || (Math.abs(e[12] - playerPos.x) < 9 && Math.abs(e[14] - playerPos.z) < 9);
      if (near) s.obj.rotation[s.axis] += dt * s.speed * Math.PI * 2;
    }
  }

  /** Schattenbereich auf den Spieler zentrieren (auf Texel gerastert, damit Schattenkanten nicht flimmern) */
  private followShadow(playerPos: Vector3): void {
    const ext = this.profile.shadow.extent;
    const texel = (ext * 2) / this.profile.shadow.mapSize;
    const step = Math.max(texel * 8, 0.5);
    const cx = Math.round(playerPos.x / step) * step;
    const cz = Math.round(playerPos.z / step) * step;
    if (cx === this.shadowCenter.x && cz === this.shadowCenter.y) return;
    this.shadowCenter.set(cx, cz);
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx + 2, 22, cz - 2.25);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  /**
   * Statische Geometrie zusammenfassen (einmal nach dem Aufbau). Vorher werden alle
   * Animationen probehalber an vielen Spielerpositionen ausgeführt: Was sich dabei
   * bewegt (Türen usw.), bleibt einzeln.
   */
optimizeStatic(playerPos: Vector3): { merged: number; batches: number; animated: number } {
    const roots = [...this.interaction.occluderObjects, ...this.items.surfaceObjects, ...this.interaction.registeredObjects, ...(this.annex?.roots ?? []), ...(this.basement?.roots ?? []), ...(this.field?.roots ?? []), ...(this.sites?.roots ?? [])];
    this.scene.updateMatrixWorld(true);
    const candidates = collectCandidates(this.scene, roots);
    const snapshot = candidates.map((c) => relativeMatrix(c));
    const p = new Vector3();
    let el = this.elapsed;
    // Probepositionen: Gebäude inkl. Anbau sowie der Keller (eigene Fläche, siehe rooms/basement.ts)
    const probes: [number, number][] = [];
    for (let x = -1; x <= 37; x += 2) for (let z = -1; z <= 19; z += 2) probes.push([x, z]);
    for (let x = 42; x <= 52; x += 2) for (let z = 22; z <= 30; z += 2) probes.push([x, z]);
    for (const [x, z] of probes) {
      p.set(x, 0, z);
      for (let k = 0; k < 2; k++) {
        el += 0.5;
        for (const u of this.updaters) u(0.5, el, p);
      }
    }
    this.scene.updateMatrixWorld(true);
    // Was sich relativ zu seiner Wurzel bewegt hat, bleibt einzeln
    const still = candidates.filter((c, i) => relativeMatrix(c).equals(snapshot[i]));
    const animated = candidates.length - still.length;
    // Türen usw. wieder in den Ausgangszustand bringen
    for (let k = 0; k < 10; k++) {
      el += 0.5;
      for (const u of this.updaters) u(0.5, el, playerPos);
    }
    const res = batchStatic(this.scene, still, { roots, roomOf: (x, z) => roomAt(x, z)?.id ?? 'aussen' });
    this.interaction.forceRefresh();
    this.renderer.shadowMap.needsUpdate = true;
    return { ...res, animated };
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);
  }
}
