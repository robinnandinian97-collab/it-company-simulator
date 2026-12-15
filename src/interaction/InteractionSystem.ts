import {
  Box3,
  BufferGeometry,
  Camera,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Object3D,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from 'three';

export interface Interactable {
  id: string;
  /** Objekt, das per Raycast getroffen werden kann (inkl. Kinder) */
  object: Object3D;
  /** Text hinter "[E]", z. B. "Computer benutzen" */
  prompt: string | (() => string);
  /** Kurzer Name, der über dem Prompt angezeigt wird */
  name?: string | (() => string);
  /** maximale Interaktionsdistanz in Metern */
  range?: number;
  enabled?: () => boolean;
  onInteract: () => void;
  /** Zweitaktion auf Taste F, z. B. "Untersuchen" */
  secondary?: { prompt: string | (() => string); run: () => void };
  /**
   * Verhalten, während der Spieler einen Gegenstand trägt:
   * undefined = normale Interaktion, 'blocked' = nicht nutzbar (Hände voll),
   * Objekt = eigene Aktion (z. B. Gegenstand annehmen/einlagern).
   */
  whileHolding?: (heldId: string) => { prompt: string; run: () => void } | 'blocked' | undefined;
}

export interface InteractionTarget {
  id: string;
  name?: string;
  prompt: string;
  secondary?: string;
  /** Ziel erkannt, aber gerade nicht nutzbar (z. B. Hände voll) */
  blocked?: boolean;
}

const DEFAULT_RANGE = 2.4;

/** Eckwinkel eines Einheitswürfels (je Ecke drei kurze Linien) – dezenter als ein voller Rahmen */
function cornerBrackets(len: number): BufferGeometry {
  const pts: number[] = [];
  for (const x of [-0.5, 0.5])
    for (const y of [-0.5, 0.5])
      for (const z of [-0.5, 0.5]) {
        pts.push(x, y, z, x - Math.sign(x) * len, y, z);
        pts.push(x, y, z, x, y - Math.sign(y) * len, z);
        pts.push(x, y, z, x, y, z - Math.sign(z) * len);
      }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pts, 3));
  return g;
}
const resolve = (p: string | (() => string)): string => (typeof p === 'function' ? p() : p);
const CENTER = new Vector2(0, 0);

/**
 * Raycast vom Bildschirmmittelpunkt. Erkennt interaktive Objekte im Interaktionsradius,
 * berücksichtigt Verdeckung durch Wände (occluder) und hebt das Ziel mit einem
 * Auswahlrahmen hervor.
 */
export class InteractionSystem {
  private readonly items = new Map<string, Interactable>();
  private readonly occluders: Object3D[] = [];
  /** trifft auch die Inneneinrichtung (Render-Layer INTERIOR_LAYER, siehe World) */
  private readonly raycaster = (() => {
    const r = new Raycaster();
    r.layers.enableAll();
    return r;
  })();
  private readonly highlight: LineSegments;
  private readonly highlightMat: LineBasicMaterial;
  private readonly box = new Box3();
  private readonly size = new Vector3();
  private readonly center = new Vector3();
  private targets: Object3D[] = [];
  private dirty = true;
  private current: Interactable | null = null;
  private time = 0;
  private fade = 0;
  private heldProvider: () => string | null = () => null;

  constructor(scene: Scene) {
    this.highlightMat = new LineBasicMaterial({
      color: 0x7cc0ff,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    this.highlight = new LineSegments(cornerBrackets(0.22), this.highlightMat);
    this.highlight.visible = false;
    this.highlight.renderOrder = 999;
    this.highlight.raycast = () => {};
    scene.add(this.highlight);
  }

  register(item: Interactable): Interactable {
    if (this.items.has(item.id)) console.warn(`[Interaction] Doppelte ID: ${item.id}`);
    this.items.set(item.id, item);
    item.object.traverse((o) => (o.userData.interactableId = item.id));
    this.dirty = true;
    return item;
  }

  unregister(id: string): void {
    const item = this.items.get(id);
    if (!item) return;
    item.object.traverse((o) => delete o.userData.interactableId);
    this.items.delete(id);
    if (this.current === item) this.clearTarget();
    this.dirty = true;
  }

  /** Alle registrierten Interaktionen (Export der Einrichtung für Godot, src/dev/exportInterior.ts) */
  list(): Interactable[] {
    return [...this.items.values()];
  }

  /** Objekte aller registrierten Interaktionen */
  get registeredObjects(): Object3D[] {
    return [...this.items.values()].map((i) => i.object);
  }

  addOccluder(obj: Object3D): void {
    this.occluders.push(obj);
    this.dirty = true;
  }

  /** Wände/Türen, die Sichtlinien blockieren (auch für das Ablegen von Gegenständen) */
  get occluderObjects(): readonly Object3D[] {
    return this.occluders;
  }

  /** Liefert die ID des getragenen Gegenstands (oder null) */
  setHeldProvider(fn: () => string | null): void {
    this.heldProvider = fn;
  }

  get target(): InteractionTarget | null {
    const item = this.current;
    if (!item) return null;
    const held = this.heldProvider();
    const special = held ? item.whileHolding?.(held) : undefined;
    if (special === 'blocked') return { id: item.id, name: item.name === undefined ? undefined : resolve(item.name), prompt: 'Hände voll', blocked: true };
    if (special) return { id: item.id, name: item.name === undefined ? undefined : resolve(item.name), prompt: special.prompt };
    const secondary = item.secondary ? resolve(item.secondary.prompt) : undefined;
    return { id: item.id, name: item.name === undefined ? undefined : resolve(item.name), prompt: resolve(item.prompt), secondary };
  }

  /** Aktuelles Ziel bestimmen. Gibt true zurück, wenn sich das Ziel geändert hat. */
  update(camera: Camera, dt: number): boolean {
    if (this.dirty) {
      this.targets = [...this.occluders, ...[...this.items.values()].map((i) => i.object)];
      this.dirty = false;
    }
    this.time += dt;

    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(CENTER, camera);
    this.raycaster.far = 3.2;
    const hits = this.raycaster.intersectObjects(this.targets, true);

    let found: Interactable | null = null;
    for (const hit of hits) {
      if (!hit.object.visible) continue;
      const id = this.findId(hit.object);
      if (!id) break; // Wand/Verdeckung zuerst getroffen
      const item = this.items.get(id);
      // Deaktivierte Objekte (in der Hand, in geschlossener Schublade) sind für den Strahl unsichtbar
      if (item && !(item.enabled?.() ?? true)) continue;
      if (item && hit.distance <= (item.range ?? DEFAULT_RANGE)) found = item;
      break;
    }

    const changed = found !== this.current;
    this.current = found;

    if (found) {
      if (changed) {
        this.box.setFromObject(found.object);
        this.box.getSize(this.size);
        this.box.getCenter(this.center);
        this.highlight.position.copy(this.center);
        this.highlight.scale.set(this.size.x + 0.04, this.size.y + 0.04, this.size.z + 0.04);
      }
      this.highlight.visible = true;
      // dezentes Pulsieren; beim Wechsel des Ziels kurz einblenden
      this.fade = changed ? 0 : Math.min(1, this.fade + dt * 6);
      this.highlightMat.opacity = this.fade * (0.5 + Math.sin(this.time * 3.2) * 0.2);
    } else {
      this.highlight.visible = false;
    }
    return changed;
  }

  /** Interaktion mit dem aktuellen Ziel auslösen. */
  interact(): boolean {
    const item = this.current;
    if (!item) return false;
    const held = this.heldProvider();
    const special = held ? item.whileHolding?.(held) : undefined;
    if (special === 'blocked') return false;
    try {
      if (special) special.run();
      else item.onInteract();
    } catch (err) {
      console.error(`[Interaction] Fehler bei "${item.id}":`, err);
    }
    this.forceRefresh();
    return true;
  }

  /** Zweitaktion (Taste F) auslösen. */
  interactSecondary(): boolean {
    const item = this.current;
    if (!item?.secondary) return false;
    try {
      item.secondary.run();
    } catch (err) {
      console.error(`[Interaction] Fehler bei Zweitaktion "${item.id}":`, err);
    }
    return true;
  }

  /** Auswahlrahmen beim nächsten Update neu berechnen (Objekt hat sich bewegt) */
  forceRefresh(): void {
    this.current = null;
  }

  clearTarget(): void {
    this.current = null;
    this.highlight.visible = false;
  }

  private findId(obj: Object3D | null): string | null {
    while (obj) {
      const id = obj.userData.interactableId as string | undefined;
      if (id) return id;
      obj = obj.parent;
    }
    return null;
  }
}
