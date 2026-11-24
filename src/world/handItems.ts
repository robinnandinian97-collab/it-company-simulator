import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, Object3D, SpotLight, Vector3 } from 'three';
import type { WorldContext } from './WorldContext';
import type { PlayerController } from '@/player/PlayerController';
import { gameStore } from '@/state/gameStore';
import { notify } from '@/core/events';
import { INV_ITEMS, RARITY_COLOR } from '@/data/inventoryItems';
import type { DroppedEntry } from '@/types/inventory';
import { findEntry, pickUpDropped } from '@/systems/inventory/inventory';

/**
 * Inventar in der Spielwelt (Erweiterung W1):
 *  - Lampe aus dem Inventar (Taschenlampe/Kopflampe): Lichtkegel aus der Blickrichtung des Spielers. Das Licht
 *    existiert immer (Intensität 0 = aus), damit beim Einschalten keine Shader neu übersetzt werden.
 *  - Abgelegte Gegenstände: kleine Pakete am Boden mit Leuchtstreifen in der Seltenheitsfarbe, E = aufheben.
 */
export interface HandItemsHandle {
  /** Lampe ist an (Test/Debug) */
  readonly lightOn: boolean;
  /** Anzahl abgelegter Gegenstände in der Welt */
  readonly droppedCount: number;
  /** Lampe unterdrücken (z. B. während der Fahrt) */
  setSuppressed(on: boolean): void;
}

const st = () => gameStore.getState();

export function buildHandItems(ctx: WorldContext, player: PlayerController): HandItemsHandle {
  // ---------------------------------------------------------------- Lampe
  const lamp = new SpotLight(0xfff1d6, 0, 26, 0.42, 0.55, 1.6);
  lamp.name = 'playerLamp';
  lamp.castShadow = false;
  lamp.position.set(0, -50, 0);
  ctx.scene.add(lamp, lamp.target);
  let suppressed = false;
  const dir = new Vector3();
  const offset = new Vector3();

  ctx.updaters.push(() => {
    const inv = st().playerInv;
    const on = !!inv.lightOn && !suppressed && st().mode !== 'menu';
    if (!on) {
      if (lamp.intensity !== 0) lamp.intensity = 0;
      return;
    }
    const def = INV_ITEMS[findEntry(inv, inv.lightOn!)?.def ?? ''];
    const head = def?.id === 'kopflampe';
    const cam = player.camera;
    cam.getWorldDirection(dir);
    // Taschenlampe in der rechten Hand, Kopflampe an der Stirn
    offset.set(head ? 0 : 0.22, head ? 0.08 : -0.22, 0).applyQuaternion(cam.quaternion);
    lamp.position.copy(cam.position).add(offset);
    lamp.target.position.copy(cam.position).addScaledVector(dir, 8);
    lamp.target.updateMatrixWorld();
    lamp.color.set(head ? 0xff6a5a : 0xfff1d6);
    lamp.intensity = head ? 12 : 28;
    lamp.angle = head ? 0.6 : 0.42;
  });

  // ---------------------------------------------------------------- Abgelegte Gegenstände
  const root = new Group();
  root.name = 'droppedItems';
  ctx.scene.add(root);
  const matBody = new MeshStandardMaterial({ color: 0x232b36, roughness: 0.7, metalness: 0.2 });
  const stripMats = new Map<string, MeshStandardMaterial>();
  const stripMat = (rarity: string) => {
    let m = stripMats.get(rarity);
    if (!m) {
      const c = new Color(RARITY_COLOR[rarity as keyof typeof RARITY_COLOR] ?? '#9aa6b5');
      m = new MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.4 });
      stripMats.set(rarity, m);
    }
    return m;
  };
  const shown = new Map<string, Object3D>();

  function model(d: DroppedEntry): Object3D {
    const def = INV_ITEMS[d.entry.def];
    // kleine Gegenstände als gut sichtbares Päckchen (mind. 24 cm), schwere größer
    const w = def ? Math.min(0.55, 0.24 + Math.cbrt(def.weight * d.entry.qty) * 0.14) : 0.26;
    const g = new Group();
    g.userData.noBatch = true;
    const box = new Mesh(new BoxGeometry(w, w * 0.45, w * 0.75), matBody);
    box.position.y = w * 0.225;
    box.castShadow = true;
    const strip = new Mesh(new BoxGeometry(w * 1.02, w * 0.06, w * 0.77), stripMat(def?.rarity ?? 'gewoehnlich'));
    strip.position.y = w * 0.33;
    g.add(box, strip);
    g.position.set(d.x, d.y, d.z);
    g.rotation.y = d.ry;
    return g;
  }

  function sync(): void {
    const list = st().playerInv.dropped;
    const keep = new Set(list.map((d) => d.entry.uid));
    for (const [uid, obj] of shown) {
      if (keep.has(uid)) continue;
      root.remove(obj);
      obj.traverse((o) => (o as Mesh).geometry?.dispose());
      ctx.interaction.unregister(`dropped:${uid}`);
      shown.delete(uid);
    }
    for (const d of list) {
      if (shown.has(d.entry.uid)) continue;
      const obj = model(d);
      root.add(obj);
      obj.updateMatrixWorld(true);
      shown.set(d.entry.uid, obj);
      const uid = d.entry.uid;
      ctx.interaction.register({
        id: `dropped:${uid}`,
        object: obj,
        range: 2.4,
        name: () => {
          const e = st().playerInv.dropped.find((x) => x.entry.uid === uid)?.entry;
          const def = e ? INV_ITEMS[e.def] : undefined;
          return def ? `${def.name}${e!.qty > 1 ? ` (${e!.def === 'bargeld' ? `${e!.qty} €` : `×${e!.qty}`})` : ''}` : 'Gegenstand';
        },
        prompt: 'Aufheben',
        whileHolding: () => 'blocked',
        onInteract: () => {
          const err = pickUpDropped(uid);
          if (err) notify(err, 'warning', 'Inventar');
        },
      });
    }
  }
  let last = st().playerInv.dropped;
  sync();
  gameStore.subscribe((s) => {
    if (s.playerInv.dropped === last) return;
    last = s.playerInv.dropped;
    sync();
  });

  return {
    get lightOn() {
      return lamp.intensity > 0;
    },
    get droppedCount() {
      return shown.size;
    },
    setSuppressed(on: boolean) {
      suppressed = on;
    },
  };
}
