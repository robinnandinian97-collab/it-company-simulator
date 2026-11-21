import {
  Box3,
  BoxGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import type { InteractionSystem } from '@/interaction/InteractionSystem';
import { gameStore, type ItemLocation } from '@/state/gameStore';
import { sound } from '@/core/events';

/**
 * Bewegliche Gegenstände: aufheben (E), in der Hand tragen, auf Flächen ablegen (E),
 * fallen lassen (Q) und untersuchen (F). Positionen werden im Spielstand gespeichert.
 *
 * Der getragene Gegenstand wird in einer eigenen „View-Model“-Szene über der Welt
 * gerendert, damit er nie in Wände oder Möbel ragt.
 */
export interface ItemDef {
  id: string;
  name: string;
  /** Wurzelobjekt, Ursprung = Unterseite Mitte, Vorderseite = lokal +Z */
  object: Object3D;
  /** Untersuchen (Taste F) */
  inspect?: () => void;
  /** Bezug zum Hardware-Katalog – solche Teile können eingelagert und geprüft werden */
  componentId?: string;
  /** Darstellung in der Hand */
  hold?: { offset?: [number, number, number]; rotation?: [number, number, number]; size?: number };
  /** Aufheben nur möglich, wenn true (z. B. Schublade geöffnet) */
  enabled?: () => boolean;
  /** Gegenstand existiert in der Welt (z. B. Lieferung erst ab 09:30 Uhr) */
  available?: () => boolean;
  /** Zur Laufzeit erzeugt (Lager-Entnahme) – wird beim Verbrauchen vollständig entfernt */
  dynamic?: boolean;
}

interface Entry {
  def: ItemDef;
  homeParent: Object3D;
  homePos: Vector3;
  homeQuat: Quaternion;
  homeScale: Vector3;
  loc: ItemLocation | null; // null = Ursprungsort
  holdScale: number;
}

interface SnapPoint {
  id: string;
  pos: Vector3;
  radius: number;
}

const PLACE_RANGE = 2.6;
const DEFAULT_HOLD_OFFSET: [number, number, number] = [0.25, -0.22, -0.5];
const DEFAULT_HOLD_ROT: [number, number, number] = [0.7, -0.55, 0.1];
const CENTER = new Vector2(0, 0);
/** Mindestgröße des Trefferbereichs in Metern */
const MIN_HIT = 0.12;
/** Wird nicht gezeichnet, ist aber für Raycasts sichtbar */
const HIT_PROXY_MATERIAL = new MeshBasicMaterial({ visible: false });

export class ItemSystem {
  readonly viewScene = new Scene();
  readonly viewCamera = new PerspectiveCamera(60, 1, 0.01, 10);
  private readonly entries = new Map<string, Entry>();
  private readonly surfaces: Object3D[] = [];
  private readonly snapPoints: SnapPoint[] = [];
  /** trifft auch die Inneneinrichtung (Render-Layer INTERIOR_LAYER, siehe World) */
  private readonly raycaster = (() => {
    const r = new Raycaster();
    r.layers.enableAll();
    return r;
  })();
  private readonly marker: Mesh;
  private readonly tmpNormal = new Vector3();
  private placement: { point: Vector3; snap?: string } | null = null;
  private heldIdValue: string | null = null;
  private sway = 0;

  constructor(
    private readonly scene: Scene,
    private readonly interaction: InteractionSystem,
  ) {
    this.viewScene.add(new HemisphereLight(0xf2f5ff, 0x404040, 1.1));
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(1, 2, 1.5);
    this.viewScene.add(key, this.viewCamera);

    this.marker = new Mesh(
      new RingGeometry(0.06, 0.085, 32),
      new MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    this.marker.renderOrder = 998;
    this.marker.raycast = () => {};
    scene.add(this.marker);

    interaction.setHeldProvider(() => this.heldIdValue);
  }

  get heldId(): string | null {
    return this.heldIdValue;
  }

  get held(): ItemDef | null {
    return this.heldIdValue ? (this.entries.get(this.heldIdValue)?.def ?? null) : null;
  }

  /** true, wenn gerade eine gültige Ablagestelle anvisiert wird */
  get canPlace(): boolean {
    return !!this.heldIdValue && !!this.placement;
  }

  get placementSnap(): string | undefined {
    return this.placement?.snap;
  }

  register(def: ItemDef): void {
    const obj = def.object;
    const parent = obj.parent;
    if (!parent) throw new Error(`[Items] "${def.id}" muss vor der Registrierung in der Szene hängen.`);

    // Lokale Ausmaße bestimmen (Transformation kurz zurücksetzen)
    const pos = obj.position.clone();
    const quat = obj.quaternion.clone();
    const scl = obj.scale.clone();
    obj.removeFromParent();
    obj.position.set(0, 0, 0);
    obj.quaternion.identity();
    obj.scale.set(1, 1, 1);
    obj.updateMatrixWorld(true);
    const localBox = new Box3().setFromObject(obj);
    obj.position.copy(pos);
    obj.quaternion.copy(quat);
    obj.scale.copy(scl);
    parent.add(obj);
    const size = localBox.getSize(new Vector3());
    const radius = Math.max(0.01, size.length() / 2);

    // Unsichtbarer, großzügiger Trefferbereich – kleine Teile lassen sich so leicht anvisieren
    const proxy = new Mesh(new BoxGeometry(Math.max(size.x, MIN_HIT), Math.max(size.y, MIN_HIT), Math.max(size.z, MIN_HIT)), HIT_PROXY_MATERIAL);
    localBox.getCenter(proxy.position);
    proxy.castShadow = false;
    proxy.receiveShadow = false;
    proxy.name = 'hitProxy';
    obj.add(proxy);
    const target = def.hold?.size ?? 0.13;
    const entry: Entry = {
      def,
      homeParent: parent,
      homePos: obj.position.clone(),
      homeQuat: obj.quaternion.clone(),
      homeScale: obj.scale.clone(),
      loc: null,
      holdScale: Math.min(1.6, target / radius),
    };
    this.entries.set(def.id, entry);

    this.interaction.register({
      id: `item:${def.id}`,
      object: obj,
      name: def.name,
      prompt: 'Aufheben',
      range: 2.3,
      enabled: () => this.isPickable(def.id),
      onInteract: () => this.pickUp(def.id),
      secondary: def.inspect ? { prompt: 'Untersuchen', run: def.inspect } : undefined,
      whileHolding: () => 'blocked',
    });
  }

  /** Fläche, auf der Gegenstände abgelegt werden können (Tische, Regale, Böden) */
  /** Ablageflächen (für Raycasts – dürfen nicht zusammengefasst werden) */
  get surfaceObjects(): readonly Object3D[] {
    return this.surfaces;
  }

  addSurface(obj: Object3D): void {
    obj.traverse((o) => (o.userData.surface = true));
    this.surfaces.push(obj);
  }

  /** Einrastpunkt (z. B. Prüfstand). Gegenstände in der Nähe werden genau dort abgelegt. */
  addSnapPoint(id: string, pos: Vector3, radius: number): void {
    this.snapPoints.push({ id, pos: pos.clone(), radius });
  }

  /** Gegenstand, der aktuell auf einem Einrastpunkt liegt */
  itemAtSnap(snapId: string): ItemDef | null {
    const snap = this.snapPoints.find((s) => s.id === snapId);
    if (!snap) return null;
    for (const e of this.entries.values()) {
      if (e.loc?.loc !== 'world') continue;
      if (Math.hypot(e.loc.x - snap.pos.x, e.loc.z - snap.pos.z) < 0.05 && Math.abs(e.loc.y - snap.pos.y) < 0.05) return e.def;
    }
    return null;
  }

  location(id: string): ItemLocation | null {
    return this.entries.get(id)?.loc ?? null;
  }

  isPickable(id: string): boolean {
    const e = this.entries.get(id);
    if (!e || this.heldIdValue === id) return false;
    if (e.loc?.loc === 'gone' || e.loc?.loc === 'hand') return false;
    return (e.def.available?.() ?? true) && (e.def.enabled?.() ?? true);
  }

  pickUp(id: string, silent = false): boolean {
    const e = this.entries.get(id);
    if (!e || this.heldIdValue) return false;
    const obj = e.def.object;
    obj.removeFromParent();
    const [ox, oy, oz] = e.def.hold?.offset ?? DEFAULT_HOLD_OFFSET;
    const [rx, ry, rz] = e.def.hold?.rotation ?? DEFAULT_HOLD_ROT;
    obj.position.set(ox, oy, oz);
    obj.rotation.set(rx, ry, rz);
    obj.scale.setScalar(e.holdScale);
    obj.visible = true;
    this.viewCamera.add(obj);
    this.heldIdValue = id;
    this.setLoc(e, { loc: 'hand' });
    this.interaction.forceRefresh();
    if (!silent) sound('pickup');
    return true;
  }

  /** Getragenen Gegenstand an der anvisierten Stelle ablegen */
  placeHeld(yaw: number): boolean {
    if (!this.heldIdValue || !this.placement) return false;
    const e = this.entries.get(this.heldIdValue)!;
    const p = this.placement.point;
    this.putInWorld(e, p.x, p.y, p.z, this.placement.snap ? 0 : yaw);
    this.heldIdValue = null;
    this.placement = null;
    this.marker.visible = false;
    sound('place');
    return true;
  }

  /** Getragenen Gegenstand an einer festen Stelle ablegen (z. B. Montageplatz) */
  placeHeldAt(x: number, y: number, z: number, ry: number): boolean {
    if (!this.heldIdValue) return false;
    const e = this.entries.get(this.heldIdValue)!;
    this.putInWorld(e, x, y, z, ry);
    this.heldIdValue = null;
    this.placement = null;
    this.marker.visible = false;
    sound('place');
    return true;
  }

  /** Gegenstand vor die Füße fallen lassen */
  dropHeld(feet: Vector3, yaw: number): boolean {
    if (!this.heldIdValue) return false;
    const e = this.entries.get(this.heldIdValue)!;
    // 0,25 m vor dem Spieler – liegt sicher außerhalb von Wänden (Spielerradius 0,3 m)
    const x = feet.x - Math.sin(yaw) * 0.25;
    const z = feet.z - Math.cos(yaw) * 0.25;
    this.putInWorld(e, x, 0, z, yaw);
    this.heldIdValue = null;
    this.placement = null;
    this.marker.visible = false;
    sound('drop');
    return true;
  }

  /** Gegenstand verbrauchen (z. B. eingelagert) – verschwindet aus der Welt */
  consume(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.def.object.removeFromParent();
    e.def.object.visible = false;
    if (this.heldIdValue === id) this.heldIdValue = null;
    if (e.def.dynamic) {
      this.unregister(id);
      gameStore.getState().removeSpawnedItem(id);
    } else {
      this.setLoc(e, { loc: 'gone' });
    }
    this.interaction.forceRefresh();
  }

  /** Gegenstand vollständig entfernen (nur für dynamische Gegenstände sinnvoll) */
  unregister(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.def.object.removeFromParent();
    if (this.heldIdValue === id) this.heldIdValue = null;
    this.entries.delete(id);
    this.interaction.unregister(`item:${id}`);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** IDs aller dynamisch erzeugten Gegenstände */
  dynamicIds(): string[] {
    return [...this.entries.values()].filter((e) => e.def.dynamic).map((e) => e.def.id);
  }

  /** Alle Gegenstände mit Name und Ort (für die Inventarübersicht) */
  list(): { id: string; name: string; componentId?: string; loc: ItemLocation | null; available: boolean }[] {
    return [...this.entries.values()].map((e) => ({
      id: e.def.id,
      name: e.def.name,
      componentId: e.def.componentId,
      loc: e.loc,
      available: e.def.available?.() ?? true,
    }));
  }

  /** Spielstand anwenden (Laden / Neues Spiel). Fehlende Einträge = Ursprungsort. */
  applyStates(states: Record<string, ItemLocation>): void {
    if (this.heldIdValue) {
      const held = this.entries.get(this.heldIdValue);
      this.heldIdValue = null;
      if (held) this.restoreHome(held);
    }
    for (const e of this.entries.values()) {
      const s = states[e.def.id];
      if (!s) {
        this.restoreHome(e);
        e.loc = null;
      } else if (s.loc === 'world') {
        e.def.object.removeFromParent();
        this.putInWorld(e, s.x, s.y, s.z, s.ry, false);
      } else if (s.loc === 'gone') {
        e.def.object.removeFromParent();
        e.def.object.visible = false;
        e.loc = s;
      } else if (s.loc === 'hand') {
        this.restoreHome(e);
        e.loc = null;
        if (!this.pickUp(e.def.id, true)) this.restoreHome(e);
      }
    }
    this.placement = null;
    this.marker.visible = false;
    this.interaction.forceRefresh();
  }

  /** Pro Frame: View-Model-Kamera, Verfügbarkeit, Ablageziel */
  update(dt: number, camera: PerspectiveCamera, moving: boolean, active: boolean): void {
    if (this.viewCamera.fov !== camera.fov || this.viewCamera.aspect !== camera.aspect) {
      this.viewCamera.fov = camera.fov;
      this.viewCamera.aspect = camera.aspect;
      this.viewCamera.updateProjectionMatrix();
    }
    for (const e of this.entries.values()) {
      if (e.loc?.loc === 'hand') continue;
      e.def.object.visible = e.loc?.loc !== 'gone' && (e.def.available?.() ?? true);
    }
    // leichtes Schwingen des getragenen Gegenstands
    this.sway += dt * (moving ? 7 : 1.5);
    const held = this.heldIdValue ? this.entries.get(this.heldIdValue) : null;
    if (held) {
      const [ox, oy, oz] = held.def.hold?.offset ?? DEFAULT_HOLD_OFFSET;
      const amp = moving ? 0.012 : 0.004;
      held.def.object.position.set(ox + Math.cos(this.sway) * amp, oy + Math.abs(Math.sin(this.sway)) * amp, oz);
    }
    if (active && held) this.updatePlacement(camera);
    else {
      this.placement = null;
      this.marker.visible = false;
    }
  }

  /** Getragenen Gegenstand über die Welt zeichnen */
  render(renderer: WebGLRenderer): void {
    if (!this.heldIdValue) return;
    renderer.clearDepth();
    renderer.render(this.viewScene, this.viewCamera);
  }

  // ------------------------------------------------------------------ intern
  private updatePlacement(camera: PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(CENTER, camera);
    this.raycaster.far = PLACE_RANGE;
    const hits = this.raycaster.intersectObjects([...this.surfaces, ...this.interaction.occluderObjects], true);
    this.placement = null;
    for (const hit of hits) {
      if (!hit.object.visible) continue;
      if (!hit.object.userData.surface || !hit.face) break; // Wand o. Ä. im Weg
      this.tmpNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
      if (this.tmpNormal.y < 0.7) break; // nur waagerechte Flächen
      const point = hit.point.clone();
      const snap = this.snapPoints.find((s) => Math.hypot(s.pos.x - point.x, s.pos.z - point.z) < s.radius && Math.abs(s.pos.y - point.y) < 0.15);
      if (snap) point.copy(snap.pos);
      this.placement = { point, snap: snap?.id };
      break;
    }
    this.marker.visible = !!this.placement;
    if (this.placement) {
      this.marker.position.copy(this.placement.point);
      this.marker.position.y += 0.004;
      (this.marker.material as MeshBasicMaterial).color.set(this.placement.snap ? 0x30d158 : 0x4da3ff);
    }
  }

  private putInWorld(e: Entry, x: number, y: number, z: number, ry: number, persist = true): void {
    const obj = e.def.object;
    obj.removeFromParent();
    obj.position.set(x, y, z);
    obj.rotation.set(0, ry, 0);
    obj.scale.copy(e.homeScale);
    obj.visible = true;
    this.scene.add(obj);
    obj.updateWorldMatrix(true, true);
    const loc: ItemLocation = { loc: 'world', x, y, z, ry };
    if (persist) this.setLoc(e, loc);
    else e.loc = loc;
    this.interaction.forceRefresh();
  }

  private restoreHome(e: Entry): void {
    const obj = e.def.object;
    obj.removeFromParent();
    obj.position.copy(e.homePos);
    obj.quaternion.copy(e.homeQuat);
    obj.scale.copy(e.homeScale);
    obj.visible = true;
    e.homeParent.add(obj);
  }

  private setLoc(e: Entry, loc: ItemLocation): void {
    e.loc = loc;
    gameStore.getState().setItemLocation(e.def.id, loc);
  }
}
