import { Group, Vector3 } from 'three';
import type { WorldContext } from '../WorldContext';
import type { SlidingDoor } from '../structure';
import { createCharacter, disposeCharacter, type Character } from '../characters/build';
import { visitorExpression } from '../characters/behaviour';
import { SEAT, type UpperAction } from '../characters/poses';
import { figureForName, hashString, npcLook, visitorRole } from '@/data/characters';
import { gameStore } from '@/state/gameStore';
import { notify } from '@/core/events';
import { STATUS_LABEL as CUSTOMER_STATUS } from '@/data/customers';
import { formatMoney } from '@/core/format';
import { remainingText } from '@/systems/tickets/tickets';
import {
  CONCERNS,
  acceptVisit,
  activeVisit,
  admitVisitor,
  contactName,
  customerById,
  isActive,
  rejectVisit,
  scheduleVisit,
  visitRequest,
  waitVisitor,
} from '@/systems/reception/visitors';
import type { Visit, VisitStatus } from '@/types/domain';
import type { InfoAction, InfoRow } from '@/types/ui';
import { openInfo } from './interact';
import { deviceModel } from './devices';
import { ACCESSORIES, DAMAGES, STAGE_LABEL, TYPE_LABEL, deviceOfTicket, deviceTitle, handoverText, readyForHandover } from '@/systems/repair/devices';
import { intakeVisit, pickupVisit } from '@/systems/reception/visitors';
import { previewInvoice, ticketCauses } from '@/systems/tickets/tickets';
import { weekday } from '@/core/format';
import type { TicketPriority, DeviceType } from '@/types/domain';

/**
 * Besucher am Empfang als Figur in der Welt. Die Figur folgt ausschließlich dem gespeicherten Status
 * des Besuchs (systems/reception/visitors.ts) und läuft auf festen Wegpunkten, die frei von Möbeln und
 * Wänden sind: Gehweg → vor der Eingangstür → (Tür) → Empfangstheke bzw. Wartebereich → zurück.
 */
type Node = 'street' | 'gate' | 'doorOut' | 'doorIn' | 'counter' | 'waiting' | 'sofaFront' | 'sofa';

const NODES: Record<Node, { x: number; z: number; yaw: number }> = {
  street: { x: 9.3, z: -2.1, yaw: Math.PI / 2 }, // Gehweg (östlich, außerhalb der Hecke)
  gate: { x: 6.6, z: -2.05, yaw: Math.PI / 2 }, // Lücke in der Hecke
  doorOut: { x: 4.5, z: -0.8, yaw: Math.PI }, // Blick zur Tür (+Z)
  doorIn: { x: 4.5, z: 0.9, yaw: Math.PI },
  counter: { x: 6.15, z: 4.2, yaw: -Math.PI / 2 }, // Blick zur Theke (+X)
  waiting: { x: 2.55, z: 2.35, yaw: Math.PI / 4 },
  sofaFront: { x: 1.3, z: 2.85, yaw: -Math.PI / 2 },
  sofa: { x: 0.7, z: 2.85, yaw: -Math.PI / 2 }, // Sitzplatz auf dem Sofa im Wartebereich (Blick nach +X)
};
/** Verbindungen ohne Hindernisse dazwischen */
const EDGES: [Node, Node][] = [
  ['street', 'gate'],
  ['gate', 'doorOut'],
  ['doorOut', 'doorIn'],
  ['doorIn', 'counter'],
  ['doorIn', 'waiting'],
  ['counter', 'waiting'],
  ['waiting', 'sofaFront'],
  ['sofaFront', 'sofa'],
];
const DOOR = { x: 4.5, z: 0 };
const SPEED = 1.15; // m/s

function route(from: Node, to: Node): Node[] {
  const prev = new Map<Node, Node | null>([[from, null]]);
  const queue: Node[] = [from];
  while (queue.length) {
    const n = queue.shift()!;
    if (n === to) break;
    for (const [a, b] of EDGES) {
      const next = a === n ? b : b === n ? a : null;
      if (next && !prev.has(next)) {
        prev.set(next, n);
        queue.push(next);
      }
    }
  }
  const path: Node[] = [];
  for (let n: Node | null | undefined = to; n && n !== from; n = prev.get(n)) path.unshift(n);
  return path;
}

const targetOf = (status: VisitStatus): Node => (status === 'wartet' ? 'doorOut' : status === 'empfang' ? 'counter' : status === 'wartebereich' ? 'sofa' : 'street');

interface Actor {
  visitId: string;
  ch: Character;
  node: Node;
  path: Node[];
  walking: boolean;
  leaving: boolean;
  carry: Group | null;
  carryType: DeviceType | null;
  /** Gerät wird gerade abgestellt (verschwindet in der Mitte der Bewegung) bzw. aufgenommen (erscheint dann) */
  handling: 'abstellen' | 'aufheben' | null;
  lastStatus: VisitStatus | null;
  waved: boolean;
  clock: number;
}

export function buildVisitors(ctx: WorldContext, door: SlidingDoor): void {
  const holder = new Group();
  holder.name = 'person'; // vom statischen Batching ausgenommen
  ctx.scene.add(holder);

  let actor: Actor | null = null;
  const pos = new Vector3();
  const collider = ctx.collision.add(0, 0, 0, 0, 'visitor');
  collider.enabled = false;

  const spawn = (v: Visit, at: Node): void => {
    if (actor) disposeCharacter(actor.ch);
    const contact = customerById(v.customerId).contact;
    const seed = hashString(v.customerId + v.id);
    const ch = createCharacter(npcLook(visitorRole(v, contact), seed, { figure: figureForName(contact) }), seed);
    holder.clear();
    holder.add(ch.root);
    const n = NODES[at];
    ch.root.position.set(n.x, 0, n.z);
    ch.root.rotation.y = n.yaw;
    actor = { visitId: v.id, ch, node: at, path: [], walking: false, leaving: false, carry: null, carryType: null, handling: null, lastStatus: v.status, waved: false, clock: 0 };
  };
  const despawn = (): void => {
    if (actor) {
      if (actor.carry) actor.carry.removeFromParent();
      disposeCharacter(actor.ch);
    }
    holder.clear();
    actor = null;
    collider.enabled = false;
  };
  /** Gerät vor dem Körper (an der Wirbelsäule – folgt beim Abstellen der Beugung) */
  const attachCarry = (a: Actor, type: DeviceType): Group => {
    const m = deviceModel(ctx.mats, type);
    m.scale.setScalar((type === 'laptop' ? 1 : 0.8) / a.ch.scale);
    m.position.set(0, type === 'laptop' ? 0.1 : -0.06, -0.36);
    a.ch.spine.add(m);
    return m;
  };

  // Tür öffnet sich nur, wenn der Besucher hindurchgehen will (beim Warten davor bleibt sie zu)
  door.openers.push(() => {
    if (!actor || !actor.path.length) return false;
    const crossing = actor.path.some((n, i) => {
      const from = i === 0 ? actor!.node : actor!.path[i - 1];
      return (from === 'doorOut' && n === 'doorIn') || (from === 'doorIn' && n === 'doorOut');
    });
    return crossing && Math.hypot(actor.ch.root.position.x - DOOR.x, actor.ch.root.position.z - DOOR.z) < 1.9;
  });

  ctx.updaters.push((dt, _elapsed, playerPos) => {
    const s = gameStore.getState();
    const current = activeVisit(s);

    // Neuer Besucher: kommt vom Gehweg (oder steht nach dem Laden bereits am Ziel)
    if (current && (!actor || (actor.visitId !== current.id && actor.leaving === false))) {
      if (current.status === 'wartet') {
        spawn(current, 'street');
        actor!.path = route('street', 'doorOut');
      } else spawn(current, targetOf(current.status));
    }
    if (!actor) return;
    const a: Actor = actor;
    a.clock += dt;
    const anim = a.ch.anim;
    const v = s.visitors.list.find((x) => x.id === a.visitId);
    const active = !!v && isActive(v);
    // Ziel aus dem Status ableiten (Abschluss → zurück zum Gehweg)
    const goal: Node = active ? targetOf(v!.status) : 'street';
    if (!active) a.leaving = true;
    const finalNode = a.path.length ? a.path[a.path.length - 1] : a.node;
    if (finalNode !== goal) a.path = route(a.node, goal);

    const g = a.ch.root;
    a.walking = false;
    if (a.path.length) {
      const n = NODES[a.path[0]];
      const dx = n.x - g.position.x;
      const dz = n.z - g.position.z;
      const dist = Math.hypot(dx, dz);
      // vor der Tür warten, bis sie offen ist (nie durch das Glas laufen)
      const crossing = (a.node === 'doorOut' && a.path[0] === 'doorIn') || (a.node === 'doorIn' && a.path[0] === 'doorOut');
      if (crossing && !door.isOpen) {
        // wartet
      } else if (dist < 0.05) {
        a.node = a.path.shift()!;
      } else if (!a.handling) {
        const step = Math.min(dist, SPEED * dt);
        g.position.x += (dx / dist) * step;
        g.position.z += (dz / dist) * step;
        // weich in Laufrichtung drehen
        let d = Math.atan2(-dx, -dz) - g.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        g.rotation.y += d * Math.min(1, dt * 10);
        a.walking = true;
      }
    } else {
      // angekommen: in Ruhehaltung zum Ziel ausrichten
      const yaw = NODES[a.node].yaw;
      let d = yaw - g.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.rotation.y += d * Math.min(1, dt * 4);
      if (a.leaving && a.node === 'street') {
        despawn();
        return;
      }
    }

    // Reaktion auf die Entscheidung am Empfang (einmal je Statuswechsel)
    if (v && v.status !== a.lastStatus) {
      if (v.status === 'angenommen' || v.status === 'termin') anim.play('daumenHoch', 1.8, { expression: 'gluecklich' });
      else if (v.status === 'abgewiesen' || v.status === 'gegangen') anim.play('wuetend', 2.2, { expression: 'wuetend' });
      a.lastStatus = v.status;
    }

    // Mitgebrachtes Gerät tragen (vor der Annahme) bzw. nach der Abholung mitnehmen
    let carryType: DeviceType | null = null;
    if (v?.concern === 'reparatur' && v.device && isActive(v)) carryType = v.device.type;
    if (v?.concern === 'abholung' && v.status === 'angenommen' && v.ticketId) {
      const t = s.tickets.find((x) => x.id === v.ticketId);
      carryType = t ? (deviceOfTicket(t, s)?.type ?? null) : null;
    }
    if (carryType !== a.carryType && !a.handling) {
      const atCounter = !a.path.length && a.node === 'counter';
      if (a.carry && !carryType && atCounter) {
        // Gerät auf die Theke stellen: Bewegung abspielen, Modell verschwindet in der Mitte
        a.handling = 'abstellen';
        anim.play('abstellen', 1.2, { done: () => (a.handling = null) });
      } else if (!a.carry && carryType && atCounter) {
        a.carry = attachCarry(a, carryType);
        a.carry.visible = false;
        a.handling = 'aufheben';
        anim.play('aufheben', 1.2, { done: () => (a.handling = null) });
      } else {
        a.carry?.removeFromParent();
        a.carry = carryType ? attachCarry(a, carryType) : null;
      }
      a.carryType = carryType;
    }
    if (a.handling && anim.progress > 0.5 && a.carry) {
      if (a.handling === 'abstellen') {
        a.carry.removeFromParent();
        a.carry = null;
      } else a.carry.visible = true;
    }

    // Bewegung und Mimik
    pos.set(playerPos.x - g.position.x, 0, playerPos.z - g.position.z);
    const near = pos.length() < 4;
    const talking = near && pos.length() < 3.2 && s.mode === 'panel' && !a.path.length;
    const seated = !a.path.length && a.node === 'sofa';
    const now = (s.time.day - 1) * 1440 + s.time.minute;
    const expression = v ? visitorExpression(v, now) : anim.expression;
    anim.expression = expression;
    anim.talking = talking;
    anim.speed = SPEED;
    let action: UpperAction | null = null;
    if (a.carry) action = 'tragen';
    else if (talking) action = 'sprechen';
    else if (seated) action = expression === 'muede' ? 'muede' : 'handy';
    else if (!a.walking && a.node === 'doorOut' && !a.leaving) action = Math.sin(a.clock * 0.25) > 0.4 ? 'handy' : null;
    anim.set(a.walking ? 'gehen' : seated ? 'sitzen' : 'stehen', action, { seat: SEAT.sofa });
    // Winken, wenn der Spieler zur wartenden Person an die Tür kommt
    if (!a.waved && v?.status === 'wartet' && !a.path.length && pos.length() < 4.5) {
      a.waved = true;
      anim.play('winken', 1.8, { expression: 'gluecklich' });
    }
    // Kopf schaut zum Spieler, wenn er in der Nähe ist
    const look = near ? Math.atan2(-pos.x, -pos.z) - g.rotation.y : Math.sin(a.clock * 0.4 + a.ch.seed) * 0.3;
    anim.lookYaw = Math.atan2(Math.sin(look), Math.cos(look));
    anim.update(dt);
    // Kollision nur im Stand (der Spieler läuft nicht durch wartende Besucher)
    collider.enabled = !a.path.length;
    collider.minX = g.position.x - 0.22;
    collider.maxX = g.position.x + 0.22;
    collider.minZ = g.position.z - 0.22;
    collider.maxZ = g.position.z + 0.22;
  });

  ctx.interaction.register({
    id: 'visitor',
    object: holder,
    range: 3.2,
    name: () => {
      const v = activeVisit();
      return v ? `${contactName(customerById(v.customerId))} · ${customerById(v.customerId).name}` : 'Besucher';
    },
    enabled: () => !!actor && !actor.leaving && !!activeVisit(),
    prompt: () => (activeVisit()?.status === 'wartet' ? 'Kunden begrüßen und hereinbitten' : 'Gespräch führen'),
    onInteract: () => {
      const v = activeVisit();
      if (!v) return;
      if (v.status === 'wartet') admitVisitor(v.id);
      openVisitorDialog(v.id);
    },
  });
}

/** Gespräch mit dem Besucher (Anliegen, Konditionen, Entscheidung) */
export function openVisitorDialog(id: string): void {
  const s = gameStore.getState();
  const v = s.visitors.list.find((x) => x.id === id);
  if (!v || !isActive(v)) return;
  if (v.concern === 'reparatur' && v.device) return openDeviceTalk(v);
  if (v.concern === 'abholung') return openPickupDialog(v);
  const c = customerById(v.customerId);
  const req = visitRequest(v, s);
  const cs = s.customers[c.id];
  const rows: InfoRow[] = [
    { label: 'Kunde', value: `${c.name} (${c.branch})` },
    { label: 'Ansprechpartner', value: c.contact },
    { label: 'Kundenstatus', value: `${CUSTOMER_STATUS[cs?.status ?? 'lead']} · Zufriedenheit ${Math.round(cs?.satisfaction ?? 50)}` },
    { label: 'Anliegen', value: CONCERNS[v.concern].label },
  ];
  if (req.scenario) {
    rows.push({ label: 'Auftrag', value: req.title });
    rows.push({ label: 'Priorität', value: v.special === 'eilfall' ? 'kritisch (Eilfall)' : req.scenario.priority, status: v.special === 'eilfall' || req.scenario.priority === 'kritisch' ? 'warn' : undefined });
    if (req.reward) rows.push({ label: 'Vergütung (vorauss.)', value: formatMoney(req.reward), status: v.special === 'grossauftrag' ? 'ok' : undefined });
    if (req.blocked) rows.push({ label: 'Hinweis', value: `${req.blocked} Annahme nur als Anfrage im Ticketsystem.`, status: 'warn' });
  } else if (req.ticket) {
    rows.push({ label: 'Ticket', value: `${req.ticket.number}: ${req.ticket.title}` });
    rows.push({ label: 'Frist', value: remainingText(req.ticket.deadline), status: (s.time.day - 1) * 1440 + s.time.minute > req.ticket.deadline ? 'error' : undefined });
  } else rows.push({ label: 'Thema', value: req.title });
  if (v.special) rows.push({ label: 'Besonderheit', value: v.special === 'grossauftrag' ? 'Großauftrag – deutlich höhere Vergütung' : 'Eilfall – sofortige Hilfe erwartet, kurze Frist', status: 'ok' });
  const left = Math.max(0, (v.leaveAt ?? 0) - ((s.time.day - 1) * 1440 + s.time.minute));
  rows.push({ label: 'Geduld', value: `wartet noch ca. ${left} Min.`, status: left < 10 ? 'warn' : 'muted' });

  const act = (label: string, run: () => string | null | void, primary = false): InfoAction => ({
    label,
    primary,
    onClick: () => {
      const err = run();
      if (err) {
        notify(err, 'warning', 'Nicht möglich');
        return false;
      }
      return true;
    },
  });
  const acceptLabel = v.concern === 'bestand' ? 'Sachstand erklären' : v.concern === 'beratung' ? 'Beraten' : v.concern === 'wartung' ? 'Vertrag abschließen' : req.blocked ? 'Als Anfrage aufnehmen' : 'Auftrag annehmen';
  const actions: InfoAction[] = [act(acceptLabel, () => acceptVisit(id), true)];
  if (v.concern !== 'bestand') actions.push(act('Termin vereinbaren', () => scheduleVisit(id)));
  if (v.status !== 'wartebereich') actions.push(act('Warten lassen', () => waitVisitor(id)));
  actions.push(act('Abweisen', () => rejectVisit(id)));

  openInfo({
    title: `Besuch: ${contactName(c)}`,
    subtitle: `${c.name} · ${v.appointmentId ? 'vereinbarter Termin' : 'unangemeldet'}`,
    tag: 'Empfang',
    sections: [
      { heading: 'Gespräch', text: CONCERNS[v.concern].says(contactName(c)) + (req.detail ? `\n\n${req.detail}` : '') },
      { heading: 'Überblick', rows },
      {
        heading: 'Möglichkeiten',
        list: [
          'Annehmen: Der Auftrag landet als Ticket im Ticketsystem (bei belegtem Arbeitsplatz als offene Anfrage).',
          'Termin vereinbaren: Eintrag im Empfangskalender – der Kunde kommt dann mit demselben Anliegen wieder.',
          'Warten lassen: Der Kunde setzt sich in den Wartebereich (wartet länger).',
          'Abweisen: Der Kunde geht; bei dringenden Anliegen leidet der Ruf.',
        ],
      },
    ],
    learn: {
      topic: 'Kundenkommunikation',
      text: 'Beim Erstkontakt wird das Anliegen strukturiert aufgenommen (Wer? Was? Wie dringend? Welche Auswirkung?) und priorisiert. Dringlichkeit und Auswirkung bestimmen die Priorität und damit die vereinbarte Reaktions- bzw. Lösungszeit (SLA).',
    },
    actions,
  });
}

// ---------------------------------------------------------------- Geräteannahme
const PRIORITIES: TicketPriority[] = ['niedrig', 'normal', 'hoch', 'kritisch'];
/** Telefonnummer aus der Kunden-ID (fiktiv, stabil) */
const phoneOf = (id: string): string => {
  const n = [...id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return `0221 ${String(n % 900 + 100)} ${String((n >> 8) % 9000 + 1000)}`;
};

function decisions(id: string, v: Visit, primary: InfoAction): InfoAction[] {
  const act = (label: string, run: () => string | null | void): InfoAction => ({
    label,
    onClick: () => {
      const err = run();
      if (err) {
        notify(err, 'warning', 'Nicht möglich');
        return false;
      }
      return true;
    },
  });
  const list = [primary, act('Termin vereinbaren', () => scheduleVisit(id))];
  if (v.status !== 'wartebereich') list.push(act('Warten lassen', () => waitVisitor(id)));
  if (v.concern !== 'abholung') list.push(act('Abweisen', () => rejectVisit(id)));
  return list;
}

/** Gespräch: Kunde bringt ein defektes Gerät */
function openDeviceTalk(v: Visit): void {
  const spec = v.device!;
  const c = customerById(v.customerId);
  const who = contactName(c);
  const txt = handoverText(spec, who);
  openInfo({
    title: `Geräteannahme: ${who}`,
    subtitle: `${c.name} · ${v.appointmentId ? 'vereinbarter Termin' : 'unangemeldet'}`,
    tag: 'Empfang',
    sections: [
      { heading: 'Gespräch', text: `${txt.says}\n\n${txt.looks} ${txt.brings}` },
      {
        heading: 'Gerät (Typenschild)',
        rows: [
          { label: 'Gerätetyp', value: TYPE_LABEL[spec.type] },
          { label: 'Hersteller / Modell', value: `${spec.manufacturer} ${spec.model}` },
          { label: 'Seriennummer', value: spec.serial },
        ],
      },
      { heading: 'Nächster Schritt', text: 'Nimm das Gerät mit einem Annahmeprotokoll an. Halte Fehlerbild, sichtbare Vorschäden und das mitgegebene Zubehör genau fest – bei der Rückgabe wird danach abgeglichen.' },
    ],
    learn: {
      topic: 'Geräteannahme',
      text: 'Das Annahmeprotokoll dokumentiert den Zustand bei Übergabe: Vorschäden und Zubehör, die dort fehlen, führen bei der Rückgabe schnell zu Streit („Der Kratzer war vorher nicht da!“). Kunde und Annehmender bestätigen das Protokoll.',
    },
    actions: decisions(v.id, v, { label: 'Annahmeprotokoll ausfüllen', primary: true, onClick: () => (openIntakeForm(v.id), false) }),
  });
}

/** Annahmeprotokoll (Formular) – nach dem Speichern entsteht das Reparaturticket */
export function openIntakeForm(id: string): void {
  const s = gameStore.getState();
  const v = s.visitors.list.find((x) => x.id === id);
  if (!v || !isActive(v) || !v.device) return;
  const spec = v.device;
  const c = customerById(v.customerId);
  const who = contactName(c);
  const txt = handoverText(spec, who);
  const day = s.time.day;
  openInfo({
    title: 'Annahmeprotokoll',
    subtitle: `${deviceTitle(spec)} · ${c.name}`,
    tag: 'Werkstatt',
    sections: [
      {
        heading: 'Kunde',
        rows: [
          { label: 'Firma', value: c.name },
          { label: 'Ansprechpartner', value: c.contact },
          { label: 'Anschrift', value: c.address },
          { label: 'Telefon', value: phoneOf(c.id) },
        ],
      },
      {
        heading: 'Gerät',
        rows: [
          { label: 'Gerätetyp', value: TYPE_LABEL[spec.type] },
          { label: 'Hersteller / Modell', value: `${spec.manufacturer} ${spec.model}` },
          { label: 'Seriennummer', value: spec.serial },
        ],
      },
      { heading: 'Was du gesehen und gehört hast', text: `${txt.says}\n\n${txt.looks}\n${txt.brings}` },
      {
        heading: 'Protokoll',
        fields: [
          { id: 'description', label: 'Fehlerbeschreibung (Kundenangabe)', type: 'textarea', value: '', hint: 'In eigenen Worten, mindestens 10 Zeichen.' },
          { id: 'damages', label: 'Sichtbare Beschädigungen', type: 'checks', options: DAMAGES[spec.type].map((d) => ({ value: d.id, label: d.label })), value: [] },
          { id: 'accessories', label: 'Mitgegebenes Zubehör', type: 'checks', options: ACCESSORIES[spec.type].map((a) => ({ value: a.id, label: a.label })), value: [] },
          { id: 'priority', label: 'Priorität', type: 'select', options: PRIORITIES.map((p) => ({ value: p, label: p })), value: spec.wishDays === 1 ? 'hoch' : 'normal' },
          {
            id: 'due',
            label: 'Fertigstellung bis',
            type: 'select',
            options: [1, 2, 3, 4, 5].map((n) => ({ value: String(day + n), label: `${weekday(day + n)}, Tag ${day + n}, 17:00 Uhr${n === 1 ? ' (Express, +25 %)' : ''}` })),
            value: String(day + spec.wishDays),
            hint: 'Der Termin wird zur Frist des Reparaturtickets.',
          },
        ],
      },
    ],
    learn: {
      topic: 'Priorität und Termin',
      text: 'Priorität und Fertigstellungstermin richten sich nach Dringlichkeit und Auswirkung beim Kunden. Versprich nur Termine, die die Werkstatt halten kann – Ersatzteile mit Lieferzeit einplanen!',
    },
    actions: [
      {
        label: 'Gerät annehmen',
        primary: true,
        onClick: (values) => {
          const err = intakeVisit(id, {
            description: String(values.description ?? ''),
            damages: (values.damages as string[]) ?? [],
            accessories: (values.accessories as string[]) ?? [],
            priority: (values.priority as TicketPriority) ?? 'normal',
            dueDay: Number(values.due),
          });
          if (err) {
            notify(err, 'warning', 'Protokoll unvollständig');
            return false;
          }
          return true;
        },
      },
      { label: 'Zurück', onClick: () => (openVisitorDialog(id), false) },
    ],
  });
}

/** Abholung: Gerät übergeben, Ursache dokumentieren, Rechnung bezahlen */
function openPickupDialog(v: Visit): void {
  const s = gameStore.getState();
  const c = customerById(v.customerId);
  const t = s.tickets.find((x) => x.id === v.ticketId);
  const d = t ? deviceOfTicket(t, s) : undefined;
  if (!t || !d) return;
  const inv = previewInvoice(t);
  const doc = ticketCauses(t);
  const present = readyForHandover(s, d.id);
  const left = Math.max(0, (v.leaveAt ?? 0) - ((s.time.day - 1) * 1440 + s.time.minute));
  openInfo({
    title: `Abholung: ${contactName(c)}`,
    subtitle: `${c.name} · ${t.number}`,
    tag: 'Empfang',
    sections: [
      { heading: 'Gespräch', text: CONCERNS.abholung.says(contactName(c)) },
      {
        heading: 'Gerät',
        rows: [
          { label: 'Gerät', value: `${deviceTitle(d)} (SN ${d.serial})` },
          { label: 'Status', value: STAGE_LABEL[d.stage], status: 'ok' },
          { label: 'Liegt bereit', value: present ? 'ja – am Empfang' : 'nein – noch in der Werkstatt holen!', status: present ? 'ok' : 'error' },
          { label: 'Zubehör laut Protokoll', value: d.intake.accessories.map((a) => ACCESSORIES[d.type].find((x) => x.id === a)?.label ?? a).join(', ') || '–' },
          { label: 'Geduld', value: `wartet noch ca. ${left} Min.`, status: left < 10 ? 'warn' : 'muted' },
        ],
      },
      {
        heading: 'Rechnung',
        rows: [
          { label: 'Arbeitslohn', value: formatMoney(inv.labor) },
          { label: 'Ersatzteile', value: formatMoney(inv.parts) },
          { label: 'Gesamt', value: formatMoney(inv.total) },
          { label: 'Termin eingehalten', value: inv.onTime ? 'ja' : 'nein – Abschlag auf den Arbeitslohn', status: inv.onTime ? 'ok' : 'warn' },
        ],
      },
      {
        heading: 'Dokumentation',
        fields: [{ id: 'cause', label: 'Festgestellte Ursache', type: 'select', options: [{ value: '', label: '– bitte wählen –' }, ...(doc.causes ?? []).map((x) => ({ value: x.id, label: x.label }))], value: '' }],
      },
    ],
    learn: {
      topic: 'Übergabe',
      text: 'Bei der Rückgabe werden Gerät und Zubehör anhand des Annahmeprotokolls übergeben, die Arbeiten erklärt und die Rechnung gestellt. Die dokumentierte Ursache hilft bei Garantiefällen und wiederkehrenden Fehlern.',
    },
    actions: decisions(v.id, v, {
      label: 'Gerät übergeben und kassieren',
      primary: true,
      onClick: (values) => {
        const err = pickupVisit(v.id, String(values.cause ?? '') || null);
        if (err) {
          notify(err, 'warning', 'Nicht möglich');
          return false;
        }
        return true;
      },
    }),
  });
}
