import { Color, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three';
import type { WorldContext } from '../WorldContext';
import { SlidingDoor, ceiling, floor, roomLights, wall } from '../structure';
import { box, mesh, place } from '../helpers';
import { buildVisitors, openVisitorDialog } from './visitors';
import { STATUS_LABEL as VISIT_STATUS, activeVisit, admitVisitor, contactName, customerById, visitsToday, CONCERNS } from '@/systems/reception/visitors';
import { coffeeTable, officeChair, plant, receptionCounter, sideboard, sofa } from '../props/furniture';
import { coffeeMachine, workstation } from '../props/computers';
import { screenMaterial } from '../materials';
import { canvasTexture } from '../textures';
import { gameStore } from '@/state/gameStore';
import { agenda, timeRange, type AgendaEntry } from '@/systems/reception/appointments';
import { formatClock, weekday } from '@/core/format';
import { notify, sound } from '@/core/events';
import { openInfo } from './interact';
import { deliveryBox } from '../props/misc';
import { hedgeMesh } from '../vegetation';
import { DELIVERY_CONTENTS } from './workshop';
import { stockName } from '@/data/hardware';
import type { PlayerController } from '@/player/PlayerController';

/** Empfang: x 0–9, z 0–7. Eingang im Süden, Durchgang zum Flur im Norden. */
export function buildReception(ctx: WorldContext, player: PlayerController): void {
  const { mats, scene, collision, interaction } = ctx;

  floor(ctx, 0, 9, 0, 7, mats.floor('wood', 9, 7));
  ceiling(ctx, 0, 9, 0, 7);
  roomLights(ctx, 0, 9, 0, 7, { cols: 3, rows: 2, intensity: 10, lights: [[4.5, 3.5]] });

  // Außenwand Süd mit Glaseingang (automatische Schiebetür + Seitenteile) und Fenstern
  wall(ctx, 'x', 0, 0, 9, [
    { at: 1.7, width: 2.4, bottom: 0.85, top: 2.45, glass: true, outside: -1 },
    { at: 3.75, width: 0.3, bottom: 0, top: 2.45, glass: true },
    { at: 4.5, width: 1.2 },
    { at: 5.25, width: 0.3, bottom: 0, top: 2.45, glass: true },
    { at: 7.3, width: 2.4, bottom: 0.85, top: 2.45, glass: true, outside: -1 },
  ]);
  const entrance = new SlidingDoor(ctx, { axis: 'x', at: 4.5, fixed: 0, width: 1.2, side: -1, slide: 1, glass: true, clear: true });

  // Vorplatz vor dem Eingang: Pflaster entlang der Fassade, Hecken begrenzen den Bereich vor der Tür.
  // Besucher kommen über den Gehweg von Osten durch die Lücke in der Hecke.
  const paving = new MeshStandardMaterial({ color: 0x8d8f93, roughness: 0.95 });
  box(9.8, 0.06, 2.9, paving, 4.6, -0.03, -1.55, scene, { cast: false });
  // Hecken (Liguster, unregelmäßig gewachsen – Grafik-Update); Kollision unverändert
  scene.add(hedgeMesh(2.15, 2.45, -2.6, -0.12, 0.78, 31));
  scene.add(hedgeMesh(2.15, 6.75, -2.9, -2.6, 0.78, 32));
  scene.add(hedgeMesh(6.45, 6.75, -1.47, -0.12, 0.78, 33));
  collision.add(2.15, 2.45, -2.9, 0, 'hedge');
  collision.add(2.15, 6.75, -2.9, -2.6, 'hedge');
  collision.add(6.45, 6.75, -1.5, 0, 'hedge');
  collision.add(6.45, 6.75, -2.6, -1.5, 'gate'); // Lücke: nur für Besucher (Spieler bleibt auf dem Vorplatz)
  buildVisitors(ctx, entrance);
  // Außenwand West
  wall(ctx, 'z', 0, 0, 7);

  // Firmenlogo an der Ostwand hinter der Theke
  const logo = canvasTexture(1024, 384, (c, w, h) => {
    c.fillStyle = '#1d2836';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#3b8cff';
    c.beginPath();
    c.moveTo(80, 270);
    c.lineTo(80, 110);
    c.lineTo(130, 110);
    c.lineTo(210, 210);
    c.lineTo(210, 110);
    c.lineTo(260, 110);
    c.lineTo(260, 270);
    c.lineTo(210, 270);
    c.lineTo(130, 170);
    c.lineTo(130, 270);
    c.closePath();
    c.fill();
    c.fillStyle = '#f0f4fa';
    c.font = '600 92px "Segoe UI", Inter, Arial, sans-serif';
    c.fillText('NEXUS', 310, 200);
    c.fillStyle = '#9fb0c4';
    c.font = '400 40px "Segoe UI", Inter, Arial, sans-serif';
    c.fillText('IT SYSTEMS · Systemhaus', 314, 262);
  }, false);
  // Akzentwand: dunkle Rückwand mit Eichenlamellen und warmer LED-Leiste (Licht streift über die Lamellen)
  box(0.012, 3.0, 3.6, mats.wallAccent, 8.894, 1.5, 3.6, scene, { cast: false });
  for (let z = 1.84; z <= 5.36; z += 0.08) box(0.028, 2.9, 0.04, mats.deskOak, 8.874, 1.47, z, scene, { cast: false });
  box(0.05, 0.03, 3.56, mats.metalDark, 8.86, 2.95, 3.6, scene, { cast: false });
  box(0.02, 0.008, 3.5, new MeshBasicMaterial({ color: new Color(0xffc98a).multiplyScalar(2.2) }), 8.85, 2.932, 3.6, scene, { cast: false, receive: false });
  mesh(new PlaneGeometry(2.4, 0.9), screenMaterial(logo), 8.845, 1.95, 3.6, scene, { ry: -Math.PI / 2, cast: false });

  // Empfangstheke (Besucherseite nach Westen)
  const counter = receptionCounter(mats, 2.6);
  place(counter, scene, 7.2, 3.6, -Math.PI / 2, { w: 2.6, d: 0.95, collision });
  ctx.items.addSurface(counter);

  // Hardware-Lieferung (erscheint um 09:30 Uhr vor der Theke)
  const parcel = deliveryBox(mats);
  place(parcel, scene, 6.25, 2.7, -Math.PI / 2 + 0.15);
  ctx.items.register({
    id: 'delivery-box',
    name: 'Lieferung Büro-Express',
    object: parcel,
    available: () => gameStore.getState().progress.flags.includes('delivery-arrived'),
    hold: { offset: [0, -0.4, -0.62], rotation: [0.12, 0, 0], size: 0.34 },
    inspect: () =>
      openInfo({
        title: 'Lieferschein LS-24817',
        subtitle: 'Büro-Express · Empfänger: Nexus IT Systems, Werkstatt',
        tag: 'Lieferung',
        sections: [
          { heading: 'Positionen', rows: DELIVERY_CONTENTS.map(([id, n]) => ({ label: stockName(id), value: `${n} Stück` })) },
          { heading: 'Was tun?', text: 'Trage den Karton in die PC-Werkstatt und lagere ihn am Ersatzteillager (Regal links neben der Werkbank) ein.' },
        ],
        learn: {
          topic: 'Wareneingang',
          text: 'Beim Wareneingang wird die Lieferung mit dem Lieferschein und der Bestellung abgeglichen (Menge, Artikel, Beschädigungen). Abweichungen müssen sofort dokumentiert und beim Lieferanten reklamiert werden.',
        },
      }),
  });
  const ws = workstation(mats, { screens: ['reception'], deskHeight: 0.755, tower: false });
  // Arbeitsfläche: Oberkante 0,755 m, z −0,475…0,275. Die hohe Thekenablage (ab 1,08 m) beginnt bei z 0,03 –
  // der Monitor (bis ca. 1,32 m hoch) muss deshalb dahinter stehen: Panel bei z ≈ −0,045, Tastatur bei z −0,38.
  ws.group.position.set(0.5, 0, -0.3);
  ws.group.rotation.y = Math.PI;
  counter.add(ws.group);
  const chair = officeChair(mats);
  chair.position.set(0.5, 0, -0.8);
  chair.rotation.y = Math.PI + 0.2;
  counter.add(chair);

  interaction.register({
    id: 'reception-pc',
    object: ws.group,
    name: 'Empfangsrechner',
    prompt: 'Besucherverwaltung ansehen',
    onInteract: () => {
      const s = gameStore.getState();
      // Gespeicherte Termine + Lieferungen + Ticketfristen (wird nur gelesen, nicht neu erzeugt)
      const plan = agenda(s);
      const present = activeVisit(s);
      const visits = visitsToday(s);
      const label = (e: AgendaEntry) => (e.kind === 'frist' ? `bis ${timeRange(e)}` : timeRange(e));
      const value = (e: AgendaEntry) => `${e.title}${e.detail ? ` (${e.detail})` : ''}`;
      openInfo({
        title: 'Empfang · Besucherverwaltung',
        subtitle: `${weekday(s.time.day)}, Tag ${s.time.day} · ${formatClock(s.time.minute)} Uhr`,
        tag: 'Empfang',
        sections: [
          {
            heading: `Termine heute${plan.done ? ` (${plan.done} bereits vorbei)` : ''}`,
            rows: plan.today.length
              ? plan.today.map((e) => ({ label: label(e), value: `${e.running ? 'läuft: ' : ''}${value(e)}`, status: e.running ? ('ok' as const) : e.kind === 'frist' ? ('warn' as const) : undefined }))
              : [{ label: '–', value: 'Heute stehen keine weiteren Termine an.', status: 'muted' as const }],
          },
          {
            heading: `Besucher heute${present ? ' – jemand ist da' : ''}`,
            rows: visits.length
              ? visits.map((v) => ({
                  label: v.arrivedAt !== undefined ? formatClock(v.arrivedAt % 1440) : formatClock(v.minute),
                  value: `${customerById(v.customerId).name}: ${CONCERNS[v.concern].label} – ${VISIT_STATUS[v.status]}${v.outcome ? ` (${v.outcome})` : ''}`,
                  status: v.status === 'wartet' || v.status === 'empfang' || v.status === 'wartebereich' ? ('warn' as const) : v.status === 'gegangen' ? ('error' as const) : ('muted' as const),
                }))
              : [{ label: '–', value: 'Heute war noch kein unangemeldeter Besuch da.', status: 'muted' as const }],
          },
          ...plan.upcoming.map((d) => ({
            heading: d.label,
            rows: d.entries.length ? d.entries.map((e) => ({ label: label(e), value: value(e), status: e.kind === 'frist' ? ('warn' as const) : undefined })) : [{ label: '–', value: 'keine Termine', status: 'muted' as const }],
          })),
          {
            heading: 'Hinweis',
            text: 'Besucher melden sich am Empfang an. Externe Personen dürfen den Serverraum nur in Begleitung betreten – das ist Teil eines einfachen Zutrittskonzepts (physische IT-Sicherheit).',
          },
        ],
        learn: {
          topic: 'IT-Sicherheit',
          text: 'Zutrittskontrolle (wer betritt Räume?), Zugangskontrolle (wer nutzt Systeme?) und Zugriffskontrolle (wer darf welche Daten sehen?) sind technisch-organisatorische Maßnahmen nach DSGVO Art. 32.',
        },
        actions: present
          ? [
              present.status === 'wartet'
                ? {
                    label: `Türsummer: ${contactName(customerById(present.customerId))} hereinlassen`,
                    primary: true,
                    onClick: () => {
                      admitVisitor(present.id);
                      notify('Die Tür öffnet sich – der Kunde kommt zur Empfangstheke.', 'info', 'Türsummer');
                      return true;
                    },
                  }
                : { label: 'Mit dem Kunden sprechen', primary: true, onClick: () => (openVisitorDialog(present.id), false) },
            ]
          : undefined,
      });
    },
  });

  // Wartebereich
  place(sofa(mats, 2.0), scene, 0.55, 3.4, Math.PI / 2, { w: 2.0, d: 0.85, collision });
  ctx.items.addSurface(place(coffeeTable(mats), scene, 1.75, 3.4, Math.PI / 2, { w: 1.0, d: 0.55, collision }));
  place(plant(mats, 'snake', 1), scene, 0.45, 0.6, 0, { w: 0.36, d: 0.36, collision });
  place(plant(mats, 'bush', 2), scene, 0.45, 6.5, 0, { w: 0.36, d: 0.36, collision });
  place(plant(mats, 'snake', 3), scene, 8.5, 0.55, 0, { w: 0.36, d: 0.36, collision });
  place(plant(mats, 'bush', 4), scene, 8.5, 6.5, 0, { w: 0.36, d: 0.36, collision });

  // Kaffeebar
  const board = sideboard(mats, 1.4);
  place(board, scene, 2.1, 6.65, Math.PI, { w: 1.4, d: 0.45, collision });
  ctx.items.addSurface(board);
  const coffee = coffeeMachine(mats);
  coffee.position.set(-0.3, 0.85, 0);
  board.add(coffee);

  let boostTimer = 0;
  ctx.updaters.push((dt) => {
    if (boostTimer > 0) {
      boostTimer -= dt;
      if (boostTimer <= 0) {
        player.speedMultiplier = 1;
        notify('Die Wirkung des Kaffees lässt nach.', 'info');
      }
    }
  });
  interaction.register({
    id: 'coffee',
    object: coffee,
    name: 'Kaffeevollautomat',
    prompt: () => (boostTimer > 0 ? 'Noch einen Kaffee trinken' : 'Kaffee trinken'),
    onInteract: () => {
      sound('coffee');
      gameStore.getState().drinkCoffee();
      gameStore.getState().advanceMinutes(5);
      const premium = gameStore.getState().hasUpgrade('coffee-premium');
      boostTimer = premium ? 180 : 90;
      player.speedMultiplier = 1.15;
      const n = gameStore.getState().stats.coffees;
      notify(`Kaffee Nr. ${n}. Du bewegst dich ${premium ? 180 : 90} Sekunden lang schneller.`, 'success', 'Frisch gebrüht');
    },
  });
}
