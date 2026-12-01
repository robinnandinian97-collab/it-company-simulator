import { Group, Mesh, PlaneGeometry, Vector3, type Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import type { Materials } from '../materials';
import { SlidingDoor, ceiling, floor, roomLights, sign, wall } from '../structure';
import { box, cyl, group, mesh, place } from '../helpers';
import { coffeeTable, desk, metalShelf, officeChair, pegboard, plant, sofa, toolCabinet, whiteboard, workbench } from '../props/furniture';
import { laptop, monitor, workstation } from '../props/computers';
import { cableTray, climateUnit, serverRack } from '../props/network';
import { buildPcModel } from '../props/pcModel';
import { screenMaterial } from '../materials';
import { labelTexture } from '../textures';
import { gameStore } from '@/state/gameStore';
import { bus, notify } from '@/core/events';
import { EXPANSIONS, FURNITURE, type ExpansionId, type FurnitureType, type SlotDef } from '@/data/expansion';
import { buildAt, hasRoom, installFurniture, slotId, slotTaken, useBench } from '@/systems/company/expansion';
import { BENCH2, deviceById } from '@/systems/repair/devices';
import type { Collider } from '@/physics/CollisionWorld';
import { openInfo } from './interact';
import { openDeviceCard } from './devices';

/**
 * Anbau Ost und Empfangslounge (Phase 13A).
 *
 * Der gesamte Anbau wird beim Weltaufbau erzeugt – je Raum als eigene Gruppe, die beim statischen Batching
 * als Wurzel dient (eigene Draw-Call-Bündel je Raum). Sichtbar und betretbar wird nur, was angemietet ist:
 * Gruppen werden ein-/ausgeblendet, Türen ver-/entriegelt. Eingerichtet wird über Stellplätze: gekaufte
 * Einrichtung kommt als Kiste (Item-System) in den Anbauflur und wird auf einem Stellplatz aufgestellt.
 */
export interface AnnexHandle {
  /** Wurzeln für das statische Batching */
  roots: Object3D[];
  /** nach dem Batching aufrufen: Sichtbarkeit/Türen an den Spielstand anpassen und Änderungen verfolgen */
  activate(): void;
}

const ROOM_IDS: ExpansionId[] = ['workshop-ext', 'storage', 'staff-office', 'server-ext', 'meeting', 'training'];

export function buildAnnex(ctx: WorldContext): AnnexHandle {
  const { mats, interaction, items, collision } = ctx;
  const shell = group('annexShell');
  ctx.scene.add(shell);
  const shellCtx: WorldContext = { ...ctx, scene: shell };
  const rooms = new Map<ExpansionId, Group>();
  for (const id of ROOM_IDS) {
    const g = group(`annex-${id}`);
    ctx.scene.add(g);
    rooms.set(id, g);
  }
  const roomCtx = (id: ExpansionId): WorldContext => ({ ...ctx, scene: rooms.get(id)! });

  // ---------- Rohbau: Böden, Decke, Wände ----------
  floor(shellCtx, 24, 36, 7, 9.5, mats.floor('carpet', 12, 2.5));
  floor(shellCtx, 24, 28.5, 0, 7, mats.floor('raised', 4.5, 7));
  floor(shellCtx, 28.5, 32, 0, 7, mats.floor('carpet', 3.5, 7));
  floor(shellCtx, 32, 36, 0, 7, mats.floor('carpetBlue', 4, 7));
  floor(shellCtx, 24, 29, 9.5, 16.5, mats.floor('epoxy', 5, 7));
  floor(shellCtx, 29, 32.5, 9.5, 16.5, mats.floor('epoxy', 3.5, 7));
  floor(shellCtx, 32.5, 36, 9.5, 16.5, mats.floor('carpet', 3.5, 7));
  ceiling(shellCtx, 24, 36, 0, 16.5);
  wall(shellCtx, 'x', 0, 24, 36, [
    { at: 30.25, width: 1.6, bottom: 0.85, top: 2.45, glass: true, outside: -1 },
    { at: 34.0, width: 1.8, bottom: 0.85, top: 2.45, glass: true, outside: -1 },
  ]);
  wall(shellCtx, 'x', 16.5, 24, 36, [
    { at: 26.5, width: 2.0, bottom: 0.95, top: 2.5, glass: true, outside: 1 },
    { at: 30.75, width: 1.4, bottom: 0.95, top: 2.5, glass: true, outside: 1 },
    { at: 34.25, width: 1.8, bottom: 0.95, top: 2.5, glass: true, outside: 1 },
  ]);
  wall(shellCtx, 'z', 36, 0, 16.5, [
    { at: 3.5, width: 2.2, bottom: 0.85, top: 2.45, glass: true, outside: 1 },
    { at: 13.0, width: 2.2, bottom: 0.95, top: 2.5, glass: true, outside: 1 },
  ]);
  // Flur des Anbaus mit Türen zu den Räumen
  wall(shellCtx, 'x', 7, 24, 36, [
    { at: 30.25, width: 1.2 },
    { at: 34.0, width: 1.2 },
  ]);
  wall(shellCtx, 'x', 9.5, 24, 36, [
    { at: 26.5, width: 1.2 },
    { at: 30.75, width: 1.2 },
    { at: 34.25, width: 1.2 },
  ]);
  wall(shellCtx, 'z', 28.5, 0, 7, [], mats.wallServer);
  wall(shellCtx, 'z', 32, 0, 7);
  wall(shellCtx, 'z', 29, 9.5, 16.5);
  wall(shellCtx, 'z', 32.5, 9.5, 16.5);
  roomLights(shellCtx, 24, 36, 7, 9.5, { cols: 4, rows: 1, intensity: 6, lights: [[30, 8.25]] });
  // Die Hülle ist ein fertig gebauter Gebäudeteil und immer sichtbar (vorher wurde sie ohne Anmietung ausgeblendet –
  // von außen sah man dann nur Türen und Dach über einer leeren Fläche). Nur das Flurlicht hängt an der Anmietung.
  const shellLights = group('annexShellLights');
  shell.add(shellLights);
  for (const l of shell.children.filter((o) => (o as { isPointLight?: boolean }).isPointLight)) shellLights.add(l);

  // Türschilder (Flurseite) und Hinweis auf freie Flächen
  const forRent = new Map<ExpansionId, Mesh>();
  const doorSign = (id: ExpansionId, x: number, z: number, rot: number) => {
    const def = EXPANSIONS.find((e) => e.id === id)!;
    sign(shellCtx, [def.name], x, 2.42, z, rot, 0.62, 0.12);
    const m = sign(shellCtx, ['Frei · im Firmenmenü anmieten'], x, 1.45, z, rot, 0.5, 0.1);
    m.name = `rent-${id}`;
    forRent.set(id, m);
  };
  doorSign('meeting', 30.25, 7.13, 0);
  doorSign('training', 34.0, 7.13, 0);
  doorSign('workshop-ext', 26.5, 9.37, Math.PI);
  doorSign('storage', 30.75, 9.37, Math.PI);
  doorSign('staff-office', 34.25, 9.37, Math.PI);
  // Serverraum 2: nur über den Serverraum (Schild im Serverraum)
  sign(ctx, ['Serverraum 2'], 23.88, 2.42, 6.0, -Math.PI / 2, 0.5, 0.12);
  forRent.set('server-ext', sign(ctx, ['Frei · im Firmenmenü anmieten'], 23.88, 1.45, 6.0, -Math.PI / 2, 0.5, 0.1));
  forRent.get('server-ext')!.name = 'rent-server-ext';
  sign(ctx, ['Werkstatt 2'], 23.88, 2.42, 14.6, -Math.PI / 2, 0.5, 0.12);
  forRent.set('workshop-ext', sign(ctx, ['Frei · im Firmenmenü anmieten'], 23.88, 1.45, 14.6, -Math.PI / 2, 0.5, 0.1));
  forRent.get('workshop-ext')!.name = 'rent-workshop-ext-flur';
  sign(ctx, ['Anbau Ost'], 23.88, 2.42, 8.25, -Math.PI / 2, 0.5, 0.12);
  const annexRent = sign(ctx, ['Erweiterungsfläche · Firmenmenü → Firmenentwicklung'], 23.88, 1.45, 8.25, -Math.PI / 2, 0.62, 0.1);
  annexRent.name = 'rent-annex';

  // ---------- Türen (verriegelt, bis angemietet) ----------
  const doors: { door: SlidingDoor; room: ExpansionId }[] = [
    { door: new SlidingDoor(ctx, { axis: 'z', at: 8.25, fixed: 24, width: 1.2, side: 1, slide: -1, locked: true }), room: 'annex' },
    { door: new SlidingDoor(ctx, { axis: 'z', at: 6.0, fixed: 24, width: 1.0, side: 1, slide: -1, locked: true }), room: 'server-ext' },
    { door: new SlidingDoor(ctx, { axis: 'z', at: 14.6, fixed: 24, width: 1.2, side: 1, slide: 1, locked: true }), room: 'workshop-ext' },
    { door: new SlidingDoor(ctx, { axis: 'x', at: 30.25, fixed: 7, width: 1.2, side: 1, slide: 1, locked: true }), room: 'meeting' },
    { door: new SlidingDoor(ctx, { axis: 'x', at: 34.0, fixed: 7, width: 1.2, side: 1, slide: 1, locked: true }), room: 'training' },
    { door: new SlidingDoor(ctx, { axis: 'x', at: 26.5, fixed: 9.5, width: 1.2, side: -1, slide: 1, locked: true }), room: 'workshop-ext' },
    { door: new SlidingDoor(ctx, { axis: 'x', at: 30.75, fixed: 9.5, width: 1.2, side: -1, slide: 1, locked: true }), room: 'storage' },
    { door: new SlidingDoor(ctx, { axis: 'x', at: 34.25, fixed: 9.5, width: 1.2, side: -1, slide: -1, locked: true }), room: 'staff-office' },
  ];

  // ---------- Grundausstattung je Raum ----------
  {
    const c = roomCtx('server-ext');
    roomLights(c, 24, 28.5, 0, 7, { cols: 2, rows: 3, intensity: 7, cool: true, lights: [[26.2, 3.5]] });
    place(climateUnit(mats), c.scene, 28.1, 1.0, -Math.PI / 2, { w: 0.9, d: 0.6, collision });
    const tray = cableTray(mats, 4.2);
    tray.position.set(26.6, 2.65, 3.45);
    tray.rotation.y = Math.PI / 2;
    c.scene.add(tray);
  }
  {
    const c = roomCtx('meeting');
    roomLights(c, 28.5, 32, 0, 7, { cols: 1, rows: 3, intensity: 7, lights: [[30.25, 3.5]] });
    const wb = whiteboard(mats, 1.8, 1.0);
    wb.position.set(28.62, 1.0, 3.4);
    wb.rotation.y = Math.PI / 2;
    c.scene.add(wb);
    place(plant(mats, 'bush', 61), c.scene, 31.6, 0.45, 0, { w: 0.36, d: 0.36, collision });
  }
  {
    const c = roomCtx('training');
    roomLights(c, 32, 36, 0, 7, { cols: 2, rows: 3, intensity: 7, lights: [[34, 3.5]] });
    const wb = whiteboard(mats, 2.2, 1.1);
    wb.position.set(34.0, 1.0, 0.12);
    c.scene.add(wb);
    place(plant(mats, 'snake', 62), c.scene, 35.6, 6.6, 0, { w: 0.36, d: 0.36, collision });
  }
  {
    const c = roomCtx('workshop-ext');
    roomLights(c, 24, 29, 9.5, 16.5, { cols: 2, rows: 3, intensity: 8, cool: true, lights: [[26.5, 13]] });
    const pb = pegboard(mats, 1.8, 0.9);
    pb.position.set(26.2, 1.35, 16.38);
    pb.rotation.y = Math.PI;
    c.scene.add(pb);
    place(toolCabinet(mats), c.scene, 24.6, 16.1, Math.PI, { w: 0.7, d: 0.46, collision });
  }
  {
    const c = roomCtx('storage');
    roomLights(c, 29, 32.5, 9.5, 16.5, { cols: 1, rows: 3, intensity: 6, cool: true, lights: [[30.75, 13]] });
  }
  {
    const c = roomCtx('staff-office');
    roomLights(c, 32.5, 36, 9.5, 16.5, { cols: 1, rows: 3, intensity: 7, lights: [[34.25, 13]] });
    place(plant(mats, 'bush', 63), c.scene, 35.6, 16.1, 0, { w: 0.36, d: 0.36, collision });
  }

  // ---------- Stellplätze ----------
  const FOOT = FURNITURE_FOOT;
  interface SlotState {
    id: string;
    room: ExpansionId;
    def: SlotDef;
    type: FurnitureType;
    marker: Mesh;
    holder: Group;
    collider: Collider;
    installed: boolean;
  }
  const slots: SlotState[] = [];
  for (const def of EXPANSIONS) {
    if (!def.slots || !def.slotType) continue;
    def.slots.forEach((sd, i) => {
      const id = slotId(def.id, i);
      const [w, d] = swap(sd.rot, FOOT[def.slotType!]);
      const label = screenMaterial(labelTexture(['STELLPLATZ', FURNITURE[def.slotType!].name], { w: 512, h: 128, bg: '#1d2836', fg: '#9fd0ff', accent: '#3b8cff', font: 30, align: 'center' }));
      const marker = mesh(new PlaneGeometry(w, d), label, sd.x, 0.006, sd.z, rooms.get(def.id)!, { rx: -Math.PI / 2, cast: false });
      marker.name = `marker-${def.id}-${i}`;
      const holder = group(`slot-${id}`);
      holder.name = 'staff'; // vom Batching ausgenommen (Inhalt wechselt zur Laufzeit)
      holder.position.set(sd.x, 0, sd.z);
      holder.rotation.y = sd.rot;
      rooms.get(def.id)!.add(holder);
      const collider = collision.addCentered(sd.x, sd.z, w, d, 'furniture');
      collider.enabled = false;
      const slot: SlotState = { id, room: def.id, def: sd, type: def.slotType!, marker, holder, collider, installed: false };
      slots.push(slot);
      interaction.register({
        id: `slot:${id}`,
        object: marker,
        name: `Stellplatz · ${def.name}`,
        range: 3,
        enabled: () => hasRoom(gameStore.getState(), def.id) && !slotTaken(gameStore.getState(), id),
        prompt: `Frei für: ${FURNITURE[def.slotType!].name}`,
        onInteract: () =>
          openInfo({
            title: `Stellplatz: ${FURNITURE[def.slotType!].name}`,
            subtitle: def.name,
            tag: 'Ausbau',
            sections: [
              { heading: 'So geht es', text: 'Kaufe die Einrichtung im Firmenmenü (Firmenentwicklung → Gebäudeausbau). Sie wird als Kiste in den Flur des Anbaus geliefert. Trage die Kiste hierher und stelle sie mit E auf.' },
              { heading: 'Nutzen', text: def.effect },
            ],
          }),
        whileHolding: (heldId) => {
          const f = gameStore.getState().expansion.furniture.find((x) => x.id === heldId);
          if (!f) return undefined;
          return {
            prompt: f.type === def.slotType ? `${FURNITURE[f.type].name} hier aufstellen` : `Passt nicht hierher (${FURNITURE[f.type].name})`,
            run: () => {
              const err = installFurniture(heldId, id);
              if (err) return notify(err, 'warning', 'Nicht möglich');
              items.consume(heldId);
            },
          };
        },
      });
    });
  }

  // Inhalt eines Stellplatzes (lokal: Vorderseite +Z)
  const buildFurniture = (slot: SlotState): void => {
    slot.holder.add(annexFurniture(mats, slot.type, slots.indexOf(slot)));
  };

  // ---------- Zweiter Montageplatz (Werkbank in der Werkstatt-Erweiterung) ----------
  const benchSlot = slots.find((s) => s.type === 'bench')!;
  const station = group('montage2');
  station.position.set(0.38, 0.905, 0);
  box(0.62, 0.003, 0.5, mats.esdMat, 0, 0.0015, 0, station, { cast: false });
  mesh(new PlaneGeometry(0.3, 0.045), screenMaterial(labelTexture(['MONTAGEPLATZ 2'], { w: 512, h: 76, bg: '#3d6b8a', fg: '#e8eef6', accent: '', font: 46, align: 'center' })), 0, 0.0035, 0.21, station, { rx: -Math.PI / 2, cast: false });
  const modelHolder = group('pcModelHolder');
  modelHolder.rotation.y = -Math.PI / 2;
  modelHolder.position.set(0, 0.004, -0.02);
  station.add(modelHolder);
  station.visible = false;
  benchSlot.holder.add(station);
  items.addSnapPoint('montage2', new Vector3(BENCH2.x, BENCH2.y, BENCH2.z), 0.3);
  let modelKey = '';
  const syncModel = () => {
    const b = buildAt(gameStore.getState(), 'ext');
    const key = b ? JSON.stringify(b.parts) : '';
    if (key === modelKey) return;
    modelKey = key;
    modelHolder.clear();
    modelHolder.add(buildPcModel(mats, b));
    interaction.forceRefresh();
  };
  interaction.register({
    id: 'pc-montage-2',
    object: station,
    name: 'Montageplatz 2',
    enabled: () => benchSlot.installed,
    prompt: () => {
      const s = gameStore.getState();
      if (buildAt(s, 'ext')) return 'PC-Montage fortsetzen';
      const on = items.itemAtSnap('montage2');
      return on && deviceById(on.id) ? 'Kundengerät untersuchen' : 'Neuen PC zusammenbauen';
    },
    onInteract: () => {
      useBench('ext');
      const on = items.itemAtSnap('montage2');
      if (!gameStore.getState().pcBuild && on && deviceById(on.id)) return openDeviceCard(on.id);
      bus.emit('ui:open-pcbuild', {});
    },
    whileHolding: (heldId) =>
      deviceById(heldId)
        ? {
            prompt: 'Kundengerät auf Montageplatz 2 stellen',
            run: () => {
              if (buildAt(gameStore.getState(), 'ext')) return notify('Montageplatz 2 ist belegt.', 'warning', 'Nicht möglich');
              if (items.itemAtSnap('montage2')) return notify('Auf Montageplatz 2 steht bereits ein Gerät.', 'warning', 'Nicht möglich');
              items.placeHeldAt(BENCH2.x, BENCH2.y, BENCH2.z, 0);
            },
          }
        : undefined,
  });

  // ---------- Empfangslounge (im bestehenden Empfang) ----------
  const loungeGroup = group('lounge');
  ctx.scene.add(loungeGroup);
  const loungeColliders: Collider[] = [];
  {
    const so = sofa(mats, 1.6);
    place(so, loungeGroup, 2.05, 5.55, Math.PI);
    loungeColliders.push(collision.addCentered(2.05, 5.55, 1.6, 0.85, 'lounge'));
    const table = coffeeTable(mats);
    place(table, loungeGroup, 2.05, 4.55, 0);
    loungeColliders.push(collision.addCentered(2.05, 4.55, 1.0, 0.55, 'lounge'));
    place(plant(mats, 'bush', 64), loungeGroup, 3.2, 5.6, 0);
    loungeColliders.push(collision.addCentered(3.2, 5.6, 0.36, 0.36, 'lounge'));
    const info = monitor(mats, 'monitoring', 1.0);
    info.group.position.set(0.12, 1.15, 4.6);
    info.group.rotation.y = Math.PI / 2;
    loungeGroup.add(info.group);
  }

  // ---------- Kisten mit gekaufter Einrichtung (Item-System) ----------
  const crates = new Set<string>();
  const crateModel = (type: FurnitureType): Group => annexCrate(mats, type);
  const syncCrates = () => {
    const s = gameStore.getState();
    const wanted = new Map(s.expansion.furniture.filter((f) => !f.slot).map((f) => [f.id, f]));
    for (const id of [...crates]) {
      if (!wanted.has(id)) {
        items.unregister(id);
        crates.delete(id);
      }
    }
    for (const f of wanted.values()) {
      if (crates.has(f.id) || items.has(f.id)) continue;
      const obj = crateModel(f.type);
      const loc = s.items[f.id];
      if (loc?.loc === 'world') {
        obj.position.set(loc.x, loc.y, loc.z);
        obj.rotation.y = loc.ry;
      }
      ctx.scene.add(obj);
      items.register({
        id: f.id,
        name: `Kiste: ${FURNITURE[f.type].name}`,
        object: obj,
        hold: { offset: [0, -0.42, -0.7], rotation: [0.1, 0, 0], size: 0.5 },
        inspect: () =>
          openInfo({
            title: FURNITURE[f.type].name,
            subtitle: `Lieferung für: ${EXPANSIONS.find((e) => e.id === FURNITURE[f.type].room)!.name}`,
            tag: 'Ausbau',
            sections: [{ heading: 'Inhalt', text: FURNITURE[f.type].description }, { heading: 'Aufstellen', text: 'Trage die Kiste zu einem freien Stellplatz im passenden Raum und stelle sie mit E auf.' }],
          }),
      });
      crates.add(f.id);
    }
  };

  // ---------- Sichtbarkeit (Performance) ----------
  // Rohbau (Wände, Böden, Decke) ist immer sichtbar – das Gebäude ist baulich geschlossen, auch wenn Flächen noch
  // nicht angemietet sind (sie stehen dann leer und unbeleuchtet). Die Einrichtung der Räume wird nur gezeichnet,
  // wenn der Spieler am Ostende oder im Anbau ist (es gibt kein Occlusion Culling).
  let leasedIds = new Set<ExpansionId>();
  let near = false;
  const applyVisibility = () => {
    shell.visible = true;
    shellLights.visible = leasedIds.has('annex');
    for (const [id, g] of rooms) g.visible = near && leasedIds.has(id);
  };
  ctx.updaters.push((_dt, _el, p) => {
    const n = p.x > 21.5;
    if (n !== near) {
      near = n;
      if (ready) applyVisibility();
    }
  });

  // ---------- Abgleich mit dem Spielstand ----------
  let ready = false;
  let key = '';
  const sync = (force = false) => {
    if (!ready) return;
    const s = gameStore.getState();
    const k = JSON.stringify([s.expansion.rooms, s.expansion.furniture.map((f) => `${f.id}${f.slot}`)]);
    if (k !== key || force) {
      key = k;
      const leased = (id: ExpansionId) => hasRoom(s, id);
      leasedIds = new Set(s.expansion.rooms);
      applyVisibility();
      annexRent.visible = !leased('annex');
      for (const [id] of rooms) {
        const m = forRent.get(id);
        if (m) m.visible = !leased(id) && (id === 'server-ext' || id === 'workshop-ext' || leased('annex'));
      }
      for (const { door, room } of doors) door.locked = !leased(room) || (room !== 'annex' && room !== 'server-ext' && room !== 'workshop-ext' && !leased('annex'));
      loungeGroup.visible = leased('lounge');
      for (const c of loungeColliders) c.enabled = leased('lounge');
      // Stellplätze: Einrichtung zeigen bzw. Markierung
      for (const slot of slots) {
        const has = slotTaken(s, slot.id);
        slot.marker.visible = !has;
        slot.collider.enabled = has;
        if (has !== slot.installed) {
          slot.installed = has;
          for (const child of [...slot.holder.children]) if (child !== station) slot.holder.remove(child);
          if (has) buildFurniture(slot);
        }
      }
      station.visible = benchSlot.installed;
      syncCrates();
      interaction.forceRefresh();
    }
    syncModel();
  };

  return {
    roots: [shell, ...rooms.values(), loungeGroup],
    activate: () => {
      ready = true;
      sync(true);
      gameStore.subscribe(() => sync());
    },
  };
}

/** Grundfläche der Einrichtung je Typ (Breite × Tiefe, lokal; G4b: auch für Godot exportiert) */
export const FURNITURE_FOOT: Record<FurnitureType, [number, number]> = {
  rack: [0.6, 1.0],
  'storage-rack': [1.2, 0.5],
  'desk-set': [1.4, 0.7],
  'training-desk': [1.2, 0.6],
  'meeting-table': [2.4, 1.1],
  bench: [2.4, 0.85],
};
/** Breite/Tiefe nach Drehung des Stellplatzes (90°/270° tauschen) */
export const swap = (rot: number, [w, d]: [number, number]): [number, number] => (Math.abs(Math.round(rot / (Math.PI / 2))) % 2 === 1 ? [d, w] : [w, d]);

/** Modell einer aufgestellten Einrichtung (lokal: Vorderseite +Z); `index` variiert Regale/Racks */
export function annexFurniture(mats: Materials, type: FurnitureType, index: number): Group {
  const g = group(`fur-${type}`);
  switch (type) {
    case 'storage-rack':
      g.add(metalShelf(mats, 1.2, 1.9, 0.5, 40 + index));
      break;
    case 'rack': {
      const r = serverRack(mats, { units: 42, contents: [{ at: 39, kind: 'patch' }, { at: 38, kind: 'switch' }, { at: 30, kind: '2u' }, { at: 27, kind: '2u' }, { at: 22, kind: '1u' }, { at: 10, kind: 'storage' }] }, 70 + index);
      g.add(r);
      break;
    }
    case 'desk-set': {
      g.add(desk(mats, 1.4, 0.7));
      const ws = workstation(mats, { screens: ['lock'], tower: true });
      ws.group.position.set(0, 0, -0.05);
      g.add(ws.group);
      const chair = officeChair(mats);
      chair.position.set(0.05, 0, 0.75);
      chair.rotation.y = Math.PI;
      g.add(chair);
      break;
    }
    case 'training-desk': {
      g.add(desk(mats, 1.2, 0.6));
      const lap = laptop(mats, 'code');
      lap.position.set(0, 0.75, -0.05);
      g.add(lap);
      const chair = officeChair(mats, mats.fabricGrey);
      chair.position.set(0, 0, 0.7);
      chair.rotation.y = Math.PI;
      g.add(chair);
      break;
    }
    case 'meeting-table': {
      box(2.4, 0.04, 1.1, mats.deskOak, 0, 0.74, 0, g);
      for (const sx of [-0.9, 0.9]) cyl(0.06, 0.09, 0.72, mats.aluminum, sx, 0.36, 0, g, { seg: 14 });
      for (const [x, z, r] of [[-0.75, 0.85, Math.PI], [0, 0.85, Math.PI], [0.75, 0.85, Math.PI], [-0.75, -0.85, 0], [0, -0.85, 0], [0.75, -0.85, 0]] as const) {
        const ch = officeChair(mats, mats.leather);
        ch.position.set(x, 0, z);
        ch.rotation.y = r;
        g.add(ch);
      }
      const screen = monitor(mats, 'monitoring', 1.3);
      screen.group.position.set(0, 0.85, -0.4);
      screen.group.scale.setScalar(1.1);
      g.add(screen.group);
      break;
    }
    case 'bench': {
      g.add(workbench(mats, 2.4, 0.85));
      break;
    }
  }
  return g;
}

/** Lieferkiste einer gekauften Einrichtung (Karton mit Etikett) */
export function annexCrate(mats: Materials, type: FurnitureType): Group {
  const g = group('crate');
  box(0.8, 0.55, 0.6, mats.cardboard, 0, 0.275, 0, g);
  box(0.82, 0.04, 0.05, mats.plasticBlack, 0, 0.45, 0, g, { cast: false });
  mesh(new PlaneGeometry(0.6, 0.15), screenMaterial(labelTexture([FURNITURE[type].name], { w: 512, h: 128, bg: '#f4f6f8', fg: '#1d2836', accent: '#3b8cff', font: 32 })), 0, 0.3, 0.302, g, { cast: false });
  return g;
}
