import type { WorldContext } from '../WorldContext';
import { ceiling, floor, roomLights, wall } from '../structure';
import { group, place } from '../helpers';
import { bookshelf, desk, officeChair, plant, wallClock, whiteboard } from '../props/furniture';
import { paperStack, printer, workstation } from '../props/computers';
import { openInfo } from './interact';
import { bus, notify, sound } from '@/core/events';
import { addDrawer, binder, pedestal, usbStick } from '../props/misc';
import { gameStore } from '@/state/gameStore';
import { MISSIONS } from '@/systems/missions/missions';
import { createCharacter, disposeCharacter, type Character } from '../characters/build';
import { employeeActivity } from '../characters/behaviour';
import { SEAT } from '../characters/poses';
import { employeeLook, hashString, moraleExpression } from '@/data/characters';
import { BASE_SEATS, EXPANSIONS } from '@/data/expansion';
import { maxStaff, talk, DUTY_LABEL } from '@/systems/staff/staff';
import { SKILL_LABEL, SKILLS } from '@/data/staff';
import { formatClock, formatMoney } from '@/core/format';
import type { Employee } from '@/types/domain';

/** Hauptbüro: x 0–13, z 9.5–16.5. Glaswand zum Flur, Fensterfront im Norden. */
export function buildOffice(ctx: WorldContext): void {
  const { mats, scene, collision, interaction } = ctx;

  floor(ctx, 0, 13, 9.5, 16.5, mats.floor('carpet', 13, 7));
  ceiling(ctx, 0, 13, 9.5, 16.5);
  roomLights(ctx, 0, 13, 9.5, 16.5, { cols: 4, rows: 2, intensity: 9, lights: [[3.3, 13], [9.7, 13]] });

  // Fensterfront Nord
  wall(ctx, 'x', 16.5, 0, 13, [
    { at: 2.2, width: 2.6, bottom: 0.85, top: 2.5, glass: true, outside: 1 },
    { at: 5.6, width: 2.6, bottom: 0.85, top: 2.5, glass: true, outside: 1 },
    { at: 9.0, width: 2.6, bottom: 0.85, top: 2.5, glass: true, outside: 1 },
  ]);
  wall(ctx, 'z', 0, 9.5, 16.5);

  // ---------- Dein Arbeitsplatz ----------
  const myDesk = desk(mats, 1.8, 0.85, mats.deskOak);
  place(myDesk, scene, 2.6, 15.45, Math.PI, { w: 1.8, d: 0.85, collision });
  ctx.items.addSurface(myDesk);

  // Rollcontainer mit Schublade: Notfallhandbuch + Recovery-Stick
  const ped = pedestal(mats);
  place(ped, scene, 3.15, 15.5, Math.PI);
  const pedDrawer = addDrawer(ctx, ped, { id: 'pedestal', name: 'Rollcontainer', x: 0, y: 0.47, z: 0.266, w: 0.4, h: 0.13, depth: 0.44 });
  const manual = binder(mats, 'IT-Notfallhandbuch');
  manual.position.set(-0.02, 0, 0.04);
  pedDrawer.contents.add(manual);
  const stick = usbStick(mats);
  stick.position.set(0.13, 0.062, 0.12);
  stick.rotation.y = 0.4;
  pedDrawer.contents.add(stick);
  ctx.items.register({
    id: 'emergency-manual',
    name: 'IT-Notfallhandbuch',
    object: manual,
    enabled: () => pedDrawer.isOpen,
    hold: { size: 0.17, rotation: [0.9, -0.3, 0] },
    inspect: () => {
      gameStore.getState().trackInspect('doc:emergency');
      openInfo({
        title: 'IT-Notfallhandbuch',
        subtitle: 'Nexus IT Systems · Version 1.0',
        tag: 'Dokumentation',
        sections: [
          {
            heading: 'Sofortmaßnahmen bei einem IT-Notfall',
            list: [
              'Ruhe bewahren, nichts überstürzt löschen oder neu starten',
              'Betroffene Systeme vom Netz trennen (Netzwerkkabel ziehen, WLAN aus) – nicht ausschalten',
              'Verantwortliche informieren (Notfallkontakte unten)',
              'Beobachtungen mit Uhrzeit dokumentieren',
              'Wiederherstellung erst nach Ursachenanalyse',
            ],
          },
          {
            heading: 'Notfallkontakte',
            rows: [
              { label: 'Geschäftsführung', value: 'Chef · intern 100' },
              { label: 'Internetanbieter', value: 'Störungshotline (Vertrag Nr. 4471-09)' },
              { label: 'Datenschutzvorfall', value: 'Meldung an die Aufsichtsbehörde binnen 72 Stunden' },
            ],
          },
        ],
        learn: {
          topic: 'Notfallmanagement',
          text: 'Ein Notfallhandbuch beschreibt Zuständigkeiten, Meldewege und Wiederanlaufpläne. Der BSI-Standard 200-4 (Business Continuity Management) gibt dafür einen Rahmen vor. Wichtig: Das Handbuch muss auch ohne IT verfügbar sein – deshalb liegt es ausgedruckt in der Schublade.',
        },
      });
    },
  });
  ctx.items.register({
    id: 'usb-recovery',
    name: 'USB-Recovery-Stick',
    object: stick,
    enabled: () => pedDrawer.isOpen,
    hold: { size: 0.07, rotation: [0.6, -0.8, 0] },
    inspect: () =>
      openInfo({
        title: 'USB-Recovery-Stick',
        subtitle: '32 GB, USB 3.2',
        tag: 'Werkzeug',
        sections: [
          {
            heading: 'Inhalt',
            list: ['NexOS-Installationsmedium (bootfähig)', 'Live-Linux mit Diagnose-Tools', 'Speichertest (MemTest)', 'Treiberpaket für gängige Netzwerkkarten'],
          },
        ],
        learn: {
          topic: 'Bootmedien',
          text: 'Moderne Systeme booten im UEFI-Modus mit GPT-Partitionierung. Ältere Rechner nutzen den Legacy-/BIOS-Modus mit MBR. Das Bootmedium muss zum eingestellten Modus passen, sonst wird es nicht erkannt.',
        },
      }),
  });
  const ws = workstation(mats, { screens: ['lock', 'code'] });
  place(ws.group, scene, 2.6, 15.45, Math.PI);
  place(officeChair(mats, mats.leather), scene, 2.55, 14.65, Math.PI + 0.12);
  const papers = paperStack(mats);
  papers.position.set(-0.7, 0.75, 0.15);
  ws.group.add(papers);

  interaction.register({
    id: 'main-computer',
    object: ws.group,
    name: 'Dein Arbeitsplatz (WS-01)',
    prompt: 'Computer benutzen',
    range: 2.6,
    onInteract: () => bus.emit('ui:open-computer', { computerId: 'WS-01' }),
  });

  // ---------- Arbeitsplätze der Mitarbeiter ----------
  const cluster = group('deskCluster');
  for (const [x, z, rot] of [
    [7.0, 13.2, 0],
    [8.65, 13.2, 0],
    [7.0, 12.4, Math.PI],
    [8.65, 12.4, Math.PI],
  ] as const) {
    const d = desk(mats, 1.6, 0.8);
    place(d, cluster, x, z, rot);
    const w = workstation(mats, { screens: [null] });
    place(w.group, cluster, x, z, rot);
    const cz = rot === 0 ? z + 0.75 : z - 0.75;
    place(officeChair(mats, mats.fabricGrey), cluster, x + 0.05, cz, rot + (x > 8 ? -0.1 : 0.15));
  }
  scene.add(cluster);
  ctx.items.addSurface(cluster);
  collision.addCentered(7.825, 12.8, 3.3, 1.6, 'desks');
  interaction.register({
    id: 'free-desks',
    object: cluster,
    name: 'Arbeitsplätze',
    prompt: 'Arbeitsplätze ansehen',
    range: 2.2,
    onInteract: () => {
      const s = gameStore.getState();
      openInfo({
        title: 'Freie Arbeitsplätze',
        subtitle: `${s.company.employees.length} von 4 Plätzen belegt · auf Stufe ${s.company.level} bis zu ${maxStaff(s)} Mitarbeiter`,
        tag: 'Unternehmen',
        sections: [
          {
            heading: 'Ausstattung je Platz',
            list: ['Schreibtisch 160 × 80 cm', '24"-Monitor, Tastatur, Maus', 'Desktop-PC (Windows-Client, Domäne nexus.local)', 'Bürostuhl nach DIN EN 1335'],
          },
          {
            heading: 'Personal',
            rows: [
              { label: 'Mitarbeiter', value: String(s.company.employees.length) },
              { label: 'Unternehmensstufe', value: String(s.company.level) },
            ],
          },
        ],
        learn: {
          topic: 'Arbeitsplatz-Bereitstellung',
          text: 'Beim Onboarding eines neuen Mitarbeiters gehören dazu: Benutzerkonto im Active Directory, Gruppenmitgliedschaften, Postfach, Hardware-Ausgabe mit Inventarnummer und eine dokumentierte Übergabe.',
        },
      });
    },
  });

  // ---------- Mitarbeiter an ihren Plätzen ----------
  const SEATS = [
    [7.0, 13.2, 0],
    [8.65, 13.2, 0],
    [7.0, 12.4, Math.PI],
    [8.65, 12.4, Math.PI],
  ] as const;
  const staffGroup = group('staff');
  scene.add(staffGroup);
  /** Figur je Mitarbeiter; `done` erkennt neu erledigte Tickets (→ jubeln), `talkUntil` das Gespräch mit dem Spieler */
  let people: { ch: Character; id: string; seed: number; done: number; cheerUntil: number; talkUntil: number }[] = [];
  let staffKey = '';
  let staffClock = 0;
  const statusOf = (e: Employee): string => {
    const s = gameStore.getState();
    if (e.training) return 'auf Weiterbildung';
    if (e.task) return `bearbeitet ${s.tickets.find((t) => t.id === e.task!.ticketId)?.number ?? 'ein Ticket'} (fertig ca. ${formatClock(e.task.end % 1440)})`;
    return e.duty === 'betrieb' ? 'IT-Betrieb' : 'wartet auf Tickets';
  };
  const showFile = (id: string, said?: string) => {
    const e = gameStore.getState().company.employees.find((x) => x.id === id);
    if (!e) return;
    openInfo({
      title: e.name,
      subtitle: said ?? `${e.role} · ${statusOf(e)}`,
      tag: 'Personal',
      sections: [
        {
          heading: 'Personalakte',
          rows: [
            { label: 'Rolle', value: e.role },
            { label: 'Aufgabenbereich', value: DUTY_LABEL[e.duty] },
            { label: 'Status', value: statusOf(e) },
            { label: 'Zufriedenheit', value: `${Math.round(e.morale)} / 100`, status: e.morale >= 60 ? 'ok' : e.morale >= 35 ? 'warn' : 'error' },
            { label: 'Bruttogehalt', value: formatMoney(e.salaryPerMonth) },
            { label: 'Erledigte Tickets', value: String(e.stats.done) },
          ],
        },
        { heading: 'Fähigkeiten', rows: SKILLS.map((k) => ({ label: SKILL_LABEL[k], value: String(Math.round(e.skills[k] ?? 0)) })) },
      ],
      learn: { topic: 'Führung', text: 'Regelmäßige Gespräche (einmal pro Tag möglich), faire Bezahlung und Weiterbildung halten das Team zufrieden. Verwaltung im Firmenmenü (Tab → Mitarbeiter).' },
    });
  };
  const syncStaff = () => {
    const emps = gameStore.getState().company.employees;
    // Aussehen hängt an Rolle, Name und Hemdfarbe; wer auf Weiterbildung ist, sitzt nicht am Platz
    const key = emps.map((e) => `${e.id}:${e.seat}:${e.roleId}:${e.shirt}:${e.training ? 1 : 0}`).join('|');
    if (key === staffKey) return;
    staffKey = key;
    for (const p of people) {
      interaction.unregister(`emp:${p.id}`);
      disposeCharacter(p.ch);
    }
    staffGroup.clear();
    people = [];
    for (const e of emps) {
      if (e.training) continue;
      // Plätze ab 5 liegen an den Arbeitsplätzen im Mitarbeiterbüro (Anbau Ost)
      const extra = EXPANSIONS.find((x) => x.id === 'staff-office')!.slots![e.seat - BASE_SEATS];
      const [x, z, rot] = e.seat < BASE_SEATS ? SEATS[e.seat] : extra ? [extra.x, extra.z, extra.rot] : SEATS[0];
      const cz = rot === 0 ? z + 0.75 : z - 0.75;
      const seed = hashString(e.id);
      const ch = createCharacter(employeeLook(e), seed);
      ch.anim.set('sitzen', 'tippen', { seat: SEAT.office });
      place(ch.root, staffGroup, x + 0.05, cz, rot + (x > 8 ? -0.1 : 0.15));
      const entry = { ch, id: e.id, seed: (seed % 1000) / 37, done: e.stats.done, cheerUntil: 0, talkUntil: 0 };
      people.push(entry);
      interaction.register({
        id: `emp:${e.id}`,
        object: ch.root,
        name: e.name,
        prompt: 'Gespräch führen',
        onInteract: () => {
          entry.talkUntil = staffClock + 5;
          showFile(e.id, talk(e.id));
        },
        secondary: { prompt: 'Personalakte', run: () => showFile(e.id) },
      });
    }
  };
  syncStaff();
  gameStore.subscribe(syncStaff);
  ctx.updaters.push((dt, _elapsed, playerPos) => {
    staffClock += dt;
    const clock = staffClock;
    if (!people.length) return;
    const emps = gameStore.getState().company.employees;
    for (const p of people) {
      const e = emps.find((x) => x.id === p.id);
      if (!e) continue;
      const g = p.ch.root;
      const dx = playerPos.x - g.position.x;
      const dz = playerPos.z - g.position.z;
      const d2 = dx * dx + dz * dz;
      // Weit entfernte Figuren nicht animieren (nicht sichtbar, spart Rechenzeit)
      if (d2 > 400) continue;
      if (e.stats.done > p.done) p.cheerUntil = clock + 3.5;
      p.done = e.stats.done;
      const talking = clock < p.talkUntil;
      const act = talking
        ? { action: 'sprechen' as const, expression: moraleExpression(e.morale) === 'wuetend' ? ('wuetend' as const) : ('gluecklich' as const), talking: true }
        : employeeActivity(p.seed, clock, { role: e.roleId, morale: e.morale, cheer: clock < p.cheerUntil });
      p.ch.anim.set('sitzen', act.action);
      p.ch.anim.expression = act.expression;
      p.ch.anim.talking = act.talking;
      // Kopf dreht sich zum Spieler, wenn er daneben steht oder ein Gespräch läuft
      let look = 0;
      if (d2 < 2.4 || talking) {
        const a = Math.atan2(-dx, -dz) - g.rotation.y;
        look = Math.atan2(Math.sin(a), Math.cos(a));
      }
      p.ch.anim.lookYaw = look;
      p.ch.anim.lookPitch = d2 < 2.4 || talking ? 0.12 : 0;
      p.ch.anim.update(dt);
    }
  });

  // ---------- Bücherregal, Uhr, Pflanzen ----------
  place(bookshelf(mats, 1.0, 1.9, 0.35), scene, 0.3, 11.0, Math.PI / 2, { w: 1.0, d: 0.35, collision });
  place(bookshelf(mats, 1.0, 1.9, 0.35), scene, 0.3, 12.1, Math.PI / 2, { w: 1.0, d: 0.35, collision });
  const clock = wallClock(mats);
  clock.group.position.set(0.12, 2.3, 13.8);
  clock.group.rotation.y = Math.PI / 2;
  scene.add(clock.group);
  ctx.updaters.push(() => clock.setTime(gameStore.getState().time.minute));

  place(plant(mats, 'bush', 11), scene, 0.45, 16.05, 0, { w: 0.36, d: 0.36, collision });
  place(plant(mats, 'snake', 12), scene, 12.5, 16.05, 0, { w: 0.36, d: 0.36, collision });
  place(plant(mats, 'bush', 13), scene, 4.6, 16.05, 0, { w: 0.36, d: 0.36, collision });

  // ---------- Whiteboard mit Zielen (Ostwand) ----------
  const wb = whiteboard(mats, 1.8, 1.0, (c) => {
    c.fillStyle = '#1f5fbf';
    c.font = '600 60px "Segoe Print", "Comic Sans MS", cursive';
    c.fillText('Ziele Woche 1', 50, 90);
    c.fillStyle = '#222';
    c.font = '400 40px "Segoe Print", "Comic Sans MS", cursive';
    ['Büro einrichten', 'Netzwerk prüfen', 'Werkstatt startklar', 'Erste Kunden gewinnen!'].forEach((t, i) =>
      c.fillText(`□ ${t}`, 60, 180 + i * 72),
    );
  });
  wb.position.set(12.88, 1.55, 15.2);
  wb.rotation.y = -Math.PI / 2;
  scene.add(wb);
  interaction.register({
    id: 'goals-board',
    object: wb,
    name: 'Whiteboard',
    prompt: 'Ziele ansehen',
    onInteract: () => {
      const s = gameStore.getState();
      openInfo({
        title: 'Ziele der ersten Woche',
        subtitle: `${MISSIONS.filter((m) => s.completedMissions.includes(m.id)).length} von ${MISSIONS.length} erledigt`,
        tag: 'Ziele',
        sections: [
          {
            heading: 'Einstieg',
            rows: MISSIONS.map((m) => {
              const done = s.completedMissions.includes(m.id);
              const progress = !done && m.progress ? ` (${m.progress(s)})` : '';
              return {
                label: `${done ? '✓' : '○'} ${m.title}`,
                value: done ? `erledigt · +${m.xp} XP` : `${m.description}${progress}`,
                status: done ? 'ok' : undefined,
              };
            }),
          },
        ],
      });
    },
  });

  // ---------- Drucker ----------
  const prn = printer(mats);
  place(prn, scene, 12.45, 10.2, -Math.PI / 2, { w: 0.62, d: 0.55, collision });
  interaction.register({
    id: 'printer',
    object: prn,
    name: 'Netzwerkdrucker PRN-01',
    prompt: () => (gameStore.getState().printer.toner > 0 ? 'Testseite drucken' : 'Toner wechseln'),
    onInteract: () => {
      const s = gameStore.getState();
      if (s.printer.toner <= 0) {
        if (s.company.money < 89) {
          notify('Nicht genug Geld für eine neue Tonerkartusche (89 €).', 'error', 'Drucker');
          return;
        }
        s.addTransaction(-89, 'Tonerkartusche PRN-01', 'hardware');
        s.refillToner();
        notify('Neue Tonerkartusche eingesetzt (−89,00 €).', 'info', 'Drucker');
        return;
      }
      s.printPage();
      sound('print');
      const t = gameStore.getState().printer;
      notify(`Testseite gedruckt. Tonerstand: ${t.toner} %`, t.toner <= 12 ? 'warning' : 'info', 'PRN-01 · 192.168.10.20');
    },
  });
}
