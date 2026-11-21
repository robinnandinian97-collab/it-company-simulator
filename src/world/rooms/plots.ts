import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import type { WorldContext } from '../WorldContext';
import { CUSTOMER_PLOTS, type CustomerPlot } from '@/data/city';
import { SITE_AREA_Z, inSiteArea } from '@/data/fleet';
import { CUSTOMERS } from '@/data/customers';
import { figureForName, hashString, npcLook } from '@/data/characters';
import { gameStore } from '@/state/gameStore';
import { bus, notify, sound } from '@/core/events';
import { beginVisit, doorbell, hasWorkshop, returnOnsiteDevice, submitReport, takeOnsiteDevice, vehicleHere } from '@/systems/field/fieldservice';
import { createCharacter, type Character } from '../characters/build';
import { visitPanel } from '../visitPanel';
import { openInfo } from './interact';
import { siteEntry } from './sites';
import { isNight } from '@/systems/night/time';

/**
 * Kundengrundstücke in der Stadt (Außenwelt A3/A4, nach `customer_site.gd`):
 * Haustür mit Klingel → nach 1,5–3 s (je Kunde verschieden) gleitet die Tür auf, der Ansprechpartner tritt heraus und
 * winkt → Kundendialog (Auftrag besprechen und starten, Gerät entgegennehmen/zurückgeben, Abschlussbericht,
 * hereinkommen). Entfernt man sich (> 9 m), geht der Kunde hinein und die Tür schließt.
 * „Hereinkommen“ führt in den bestehenden Innenraum des Standorts; durch die Eingangstür hinaus steht man wieder vor
 * dem Kundengebäude in der Stadt.
 */
export interface PlotsHandle {
  /** Vor der Tür eines Kunden stehen (Blick zur Straße) – Tests */
  doorFront(customerId: string): { x: number; z: number; yaw: number } | null;
  /** Kunde steht gerade in der Tür (Tests) */
  customerAtDoor(customerId: string): boolean;
  /** Dialog an der Tür öffnen, als hätte der Kunde geöffnet (Tests/Debug) */
  openDialog(customerId: string): void;
}

const HIT = new MeshBasicMaterial({ visible: false });
const OUT: Record<string, [number, number]> = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] };
const LEAVE_DIST = 9;

interface Door {
  plot: CustomerPlot;
  out: [number, number];
  leaf: Group;
  /** 0 = zu, 1 = offen */
  open: number;
  want: number;
  /** Sekunden bis der Kunde öffnet (nach dem Klingeln), < 0 = niemand unterwegs */
  ringing: number;
  person: Character | null;
  holder: Group;
  front: { x: number; z: number; yaw: number };
}

export function buildPlots(ctx: WorldContext): PlotsHandle {
  const doors = new Map<string, Door>();
  const glass = new MeshStandardMaterial({ color: 0xa9c4d6, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.55 });
  const frame = new MeshStandardMaterial({ color: 0x3b4652, roughness: 0.4, metalness: 0.6 });
  const plate = new MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.8 });

  for (const plot of CUSTOMER_PLOTS) {
    const out = OUT[plot.building.front];
    const [ox, oz] = out;
    const e = plot.entrance;
    const yawOut = Math.atan2(-ox, -oz); // Blick vom Gebäude zur Straße
    // Türblatt (gleitet zur Seite), etwas vor der dunklen Türöffnung der Fassade
    const leaf = new Group();
    leaf.name = 'animated';
    leaf.userData.noBatch = true;
    leaf.position.set(e.x + ox * 0.07, 0, e.z + oz * 0.07);
    leaf.rotation.y = yawOut + Math.PI;
    const pane = new Mesh(new BoxGeometry(1.7, 2.2, 0.03), glass);
    pane.position.y = 1.12;
    leaf.add(pane);
    for (const [w, h, x, y] of [[1.8, 0.08, 0, 2.24], [1.8, 0.08, 0, 0.04], [0.06, 2.2, -0.87, 1.12], [0.06, 2.2, 0.87, 1.12], [0.04, 0.35, 0.72, 1.05]] as const) {
      const b = new Mesh(new BoxGeometry(w, h, 0.05), frame);
      b.position.set(x, y, 0);
      b.castShadow = true;
      leaf.add(b);
    }
    ctx.scene.add(leaf);
    // Klingel mit Namensschild rechts neben der Tür
    const side = { x: -oz, z: ox }; // rechts vom Blick zum Gebäude
    const bell = new Mesh(new BoxGeometry(0.12, 0.2, 0.03), plate);
    bell.position.set(e.x + ox * 0.03 - side.x * 1.15, 1.35, e.z + oz * 0.03 - side.z * 1.15);
    bell.rotation.y = yawOut;
    ctx.scene.add(bell);
    // Trefferfläche: Tür und Klingel
    const hit = new Mesh(new BoxGeometry(ox ? 0.4 : 2.6, 2.3, ox ? 2.6 : 0.4), HIT);
    hit.position.set(e.x + ox * 0.2 - side.x * 0.4, 1.15, e.z + oz * 0.2 - side.z * 0.4);
    hit.name = 'plotDoor';
    hit.userData.noBatch = true;
    ctx.scene.add(hit);
    const holder = new Group();
    holder.name = 'person';
    holder.position.set(e.x + ox * 0.55, 0, e.z + oz * 0.55);
    holder.rotation.y = yawOut;
    holder.visible = false;
    ctx.scene.add(holder);
    const door: Door = { plot, out, leaf, open: 0, want: 0, ringing: -1, person: null, holder, front: { x: e.x + ox * 1.6, z: e.z + oz * 1.6, yaw: yawOut } };
    doors.set(plot.customerId, door);
    const ring = () => {
      if (door.person && door.holder.visible) return openDialog(plot.customerId);
      // Tagesablauf (Nachtsystem): mitten in der Nacht öffnet niemand
      if (isNight(gameStore.getState().time.minute)) return notify('Niemand öffnet – es ist mitten in der Nacht.', 'info', plot.name);
      if (door.ringing >= 0) return;
      sound('doorbell', 0.8);
      notify('♪ Ding-Dong ♪', 'info', plot.name);
      door.ringing = 1.5 + (hashString(plot.customerId) % 16) / 10; // 1,5–3,0 s
    };
    ctx.interaction.register({
      id: `plotdoor:${plot.customerId}`,
      object: hit,
      range: 2.8,
      name: () => `${plot.name} · ${plot.street} ${plot.number}`,
      prompt: () => (door.holder.visible ? 'Mit dem Kunden sprechen' : door.ringing >= 0 ? 'Es klingelt …' : 'Klingeln'),
      onInteract: ring,
      // auch mit dem Kundengerät in der Hand (zurückgeben)
      whileHolding: () => ({ prompt: door.holder.visible ? 'Mit dem Kunden sprechen' : 'Klingeln', run: ring }),
    });
  }

  const showCustomer = (d: Door) => {
    if (!d.person) {
      const c = CUSTOMERS.find((x) => x.id === d.plot.customerId);
      const name = c?.contact ?? '';
      const fig = figureForName(name);
      const seed = hashString(d.plot.customerId);
      d.person = createCharacter(npcLook(fig === 'w' ? 'angestellte' : 'geschaeftsmann', seed, { figure: fig }), seed);
      d.holder.add(d.person.root);
    }
    d.holder.visible = true;
    d.person.anim.set('stehen', 'winken');
    d.person.anim.expression = 'gluecklich';
    window.setTimeout(() => d.person?.anim.set('stehen', 'sprechen'), 1800);
  };

  const openDialog = (customerId: string) => {
    const d = doors.get(customerId);
    const info = doorbell(customerId);
    if ('error' in info) return notify(info.error, 'warning');
    if (d) {
      d.want = 1;
      showCustomer(d);
    }
    const s = gameStore.getState();
    const again = () => openDialog(customerId);
    openInfo(
      visitPanel(info, {
        workshop: hasWorkshop(vehicleHere(s)),
        handsFree: !ctx.items.heldId,
        start: (id) => {
          const r = beginVisit(id);
          if ('error' in r) notify(r.error, 'warning', 'Noch nicht möglich');
          again();
        },
        enter: () => {
          const entry = siteEntry(customerId);
          if (!entry) return;
          sound('door', 0.7);
          bus.emit('player:teleport', entry);
        },
        takeDevice: (id) => {
          if (ctx.items.heldId) notify('Leg zuerst ab, was du in der Hand hast (Q).', 'warning');
          else {
            const err = takeOnsiteDevice(id);
            if (err) notify(err, 'warning', 'Nicht möglich');
            else sound('pickup');
          }
          again();
        },
        returnDevice: (id) => {
          const err = returnOnsiteDevice(id);
          if (err) notify(err, 'warning', 'Nicht möglich');
          else sound('place');
          again();
        },
        report: (id, cause) => {
          const r = submitReport(id, cause || null, '');
          if ('error' in r) {
            notify(r.error, 'warning', 'Bericht');
            again();
          } else {
            sound('cash');
            notify(`Bericht bestätigt und abgerechnet.`, 'success', 'Auftrag abgeschlossen');
            again();
          }
        },
      }),
    );
  };

  ctx.updaters.push((dt, _el, p) => {
    // Innenraum durch die Eingangstür verlassen → vor dem Kundengebäude in der Stadt
    if (inSiteArea(p.z) && p.z < SITE_AREA_Z - 0.7) {
      const d = doors.get(gameStore.getState().field.at);
      if (d) {
        sound('door', 0.6);
        bus.emit('player:teleport', d.front);
      }
      return;
    }
    for (const d of doors.values()) {
      const dist = Math.hypot(p.x - d.front.x, p.z - d.front.z);
      if (d.ringing >= 0) {
        d.ringing -= dt;
        if (d.ringing < 0) {
          if (dist > LEAVE_DIST) continue; // niemand mehr da
          d.want = 1;
          sound('door', 0.5);
          showCustomer(d);
          openDialog(d.plot.customerId);
        }
      }
      if (d.holder.visible && dist > LEAVE_DIST) {
        d.holder.visible = false;
        d.want = 0;
      }
      if (d.open !== d.want) {
        d.open = d.want > d.open ? Math.min(1, d.open + dt * 1.6) : Math.max(0, d.open - dt * 1.6);
        // zur Seite gleiten (entlang der Fassade)
        const s = 1.75 * d.open * d.open * (3 - 2 * d.open);
        const e = d.plot.entrance;
        d.leaf.position.set(e.x + d.out[0] * 0.07 + -d.out[1] * s, 0, e.z + d.out[1] * 0.07 + d.out[0] * s);
      }
      if (d.holder.visible && d.person) {
        // Kunde schaut zum Spieler
        const a = Math.atan2(-(p.x - d.holder.position.x), -(p.z - d.holder.position.z)) - d.holder.rotation.y;
        d.person.anim.lookYaw = Math.max(-1, Math.min(1, Math.atan2(Math.sin(a), Math.cos(a))));
        d.person.anim.update(dt);
      }
    }
  });

  return {
    doorFront: (id) => doors.get(id)?.front ?? null,
    customerAtDoor: (id) => !!doors.get(id)?.holder.visible,
    openDialog,
  };
}
