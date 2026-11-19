import type { WorldContext } from '../WorldContext';
import { ceiling, floor, roomLights, wall, type SlidingDoor } from '../structure';
import { place } from '../helpers';
import { desk, officeChair } from '../props/furniture';
import { workstation } from '../props/computers';
import { badgeReader, cableTray, climateUnit, fireExtinguisher, serverRack, ups, type RackConfig } from '../props/network';
import { openInfo } from './interact';
import { gameStore } from '@/state/gameStore';
import { bus, notify, sound } from '@/core/events';
import { alerts } from '@/systems/server/logic';
import { ownEnv } from '@/systems/server/tasks';
import { H } from '../layout';
import type { InfoRow } from '@/types/ui';

interface RackDef {
  id: string;
  x: number;
  cfg: RackConfig;
  devices: { name: string; detail: string; load: number }[];
}

const RACKS: RackDef[] = [
  {
    id: 'R01',
    x: 19.3,
    cfg: {
      units: 42,
      contents: [
        { at: 39, kind: 'patch' },
        { at: 38, kind: 'switch' },
        { at: 36, kind: 'patch' },
        { at: 35, kind: 'switch' },
        { at: 33, kind: 'switch' },
      ],
    },
    devices: [
      { name: 'Patchfeld PF-01', detail: '24 × Cat 6A, Erdgeschoss Büro', load: -1 },
      { name: 'SW-CORE', detail: 'Managed Switch, 24 × 1 GbE + 4 × SFP+', load: 0.22 },
      { name: 'Patchfeld PF-02', detail: '24 × Cat 6A, Werkstatt & Labor', load: -1 },
      { name: 'SW-ACCESS', detail: 'PoE-Switch für Access Points', load: 0.14 },
      { name: 'SW-DMZ', detail: 'Switch für die DMZ (noch ungenutzt)', load: 0.0 },
    ],
  },
  {
    id: 'R02',
    x: 19.9,
    cfg: {
      units: 42,
      contents: [
        { at: 38, kind: '1u' },
        { at: 34, kind: '2u' },
        { at: 31, kind: '2u' },
        { at: 24, kind: 'storage' },
        { at: 20, kind: '1u' },
      ],
    },
    devices: [
      { name: 'GW-01', detail: 'Firewall/Router, 1 HE', load: 0.08 },
      { name: 'SRV-01', detail: 'Server: DNS, DHCP, Dateidienste · 2 HE', load: 0.31 },
      { name: 'HV-01', detail: 'Virtualisierungshost · 2 HE', load: 0.0 },
      { name: 'NAS-01', detail: 'Storage 12 × 4 TB, RAID 6 · 3 HE', load: 0.12 },
      { name: 'BKP-01', detail: 'Backup-Server · 1 HE', load: 0.05 },
    ],
  },
  {
    id: 'R03',
    x: 20.5,
    cfg: { units: 42, contents: [] },
    devices: [],
  },
];

/** Serverraum: x 17–24, z 0–7. Tür mit Zugangskontrolle bei x = 20.5. */
export function buildServerRoom(ctx: WorldContext, door: SlidingDoor): void {
  const { mats, scene, collision, interaction } = ctx;

  floor(ctx, 17, 24, 0, 7, mats.floor('raised', 7, 7));
  ceiling(ctx, 17, 24, 0, 7);
  roomLights(ctx, 17, 24, 0, 7, { cols: 2, rows: 3, intensity: 5, cool: true, color: 0xcfe0ff, lights: [[20.5, 4.6], [20.5, 1.2]] });

  wall(ctx, 'x', 0, 17, 24, [], mats.wallServer);
  wall(ctx, 'z', 24, 0, 7, [{ at: 6.0, width: 1.0 }], mats.wallServer); // Tür zu Serverraum 2 (rooms/annex.ts)

  // ---------- Racks ----------
  for (const def of RACKS) {
    const rack = serverRack(mats, def.cfg, def.x * 10);
    place(rack, scene, def.x, 2.6, 0, { w: 0.6, d: 1.0, collision });
    interaction.register({
      id: `rack-${def.id}`,
      object: rack,
      name: `Rack ${def.id}`,
      prompt: 'Rack untersuchen',
      onInteract: () => {
        gameStore.getState().trackInspect(`rack:${def.id}`);
        const rows: InfoRow[] = def.devices.map((d) => ({
          label: d.name,
          value: d.load < 0 ? d.detail : d.load === 0 ? `${d.detail} · ausgeschaltet` : `${d.detail} · Last ${Math.round(d.load * 100)} %`,
          status: d.load < 0 ? undefined : d.load === 0 ? 'muted' : 'ok',
        }));
        const used = def.devices.length;
        openInfo({
          title: `Serverschrank ${def.id}`,
          subtitle: '42 HE · 600 × 1000 mm · Kaltgang vorne',
          tag: 'Rechenzentrum',
          sections: [
            used
              ? { heading: 'Installierte Geräte', rows }
              : { heading: 'Installierte Geräte', text: 'Dieser Schrank ist noch leer. Hier ist Platz für künftige Server deiner Kunden (Housing) oder eigene Systeme.' },
            {
              heading: 'Umgebung',
              rows: [
                { label: 'Zulufttemperatur', value: '21,5 °C', status: 'ok' },
                { label: 'Luftfeuchte', value: '45 % rel.', status: 'ok' },
                { label: 'Stromversorgung', value: '2 × 16 A (A/B-Einspeisung)', status: 'ok' },
              ],
            },
          ],
          learn: {
            topic: 'Rechenzentrum',
            text: 'Server saugen kalte Luft vorne an und blasen sie hinten aus. Deshalb stehen Racks Front an Front (Kaltgang) und Rücken an Rücken (Warmgang). Leere Höheneinheiten werden mit Blindblenden verschlossen, damit sich die Luftströme nicht vermischen.',
          },
        });
      },
    });
  }

  // Kabeltrasse über den Racks
  const tray = cableTray(mats, 3.2);
  tray.position.set(20.0, H - 0.35, 2.6);
  scene.add(tray);

  // ---------- USV & Klima ----------
  for (const [i, z] of [4.2, 4.85].entries()) {
    const u = ups(mats);
    place(u, scene, 23.55, z, -Math.PI / 2, { w: 0.25, d: 0.6, collision });
    if (i === 0)
      interaction.register({
        id: 'ups',
        object: u,
        name: 'USV-Anlage',
        prompt: 'USV-Status ablesen',
        onInteract: () => {
          gameStore.getState().trackInspect('dc:ups');
          openInfo({
            title: 'USV 3000 VA (Online-Doppelwandler)',
            subtitle: 'Unterbrechungsfreie Stromversorgung',
            tag: 'Rechenzentrum',
            sections: [
              {
                heading: 'Status',
                rows: [
                  { label: 'Betriebsart', value: 'Online (VFI)', status: 'ok' },
                  { label: 'Last', value: '32 % (≈ 860 W)' },
                  { label: 'Batterie', value: '100 %', status: 'ok' },
                  { label: 'Restlaufzeit', value: '≈ 24 Minuten' },
                  { label: 'Letzter Selbsttest', value: 'bestanden', status: 'ok' },
                ],
              },
            ],
            learn: {
              topic: 'USV-Klassen',
              text: 'Offline (VFD) schaltet erst bei Ausfall um, Line-Interactive (VI) regelt zusätzlich Spannungsschwankungen aus, Online/Doppelwandler (VFI) versorgt die Last dauerhaft über den Wechselrichter – ohne Umschaltzeit.',
            },
          });
        },
      });
  }
  const clima = climateUnit(mats);
  place(clima, scene, 23.6, 1.3, -Math.PI / 2, { w: 0.9, d: 0.6, collision });
  interaction.register({
    id: 'climate',
    object: clima,
    name: 'Präzisionsklimagerät',
    prompt: 'Klimadaten ablesen',
    onInteract: () =>
      openInfo({
        title: 'Präzisionsklimagerät',
        tag: 'Rechenzentrum',
        sections: [
          {
            heading: 'Messwerte',
            rows: [
              { label: 'Raumtemperatur', value: '21,5 °C (Soll 22 °C)', status: 'ok' },
              { label: 'Luftfeuchte', value: '45 %', status: 'ok' },
              { label: 'Kühlleistung', value: '3,5 kW / 7 kW' },
            ],
          },
        ],
        learn: {
          topic: 'Klimatisierung',
          text: 'Empfohlen für Serverräume sind 18–27 °C Zulufttemperatur (ASHRAE). Jede verbrauchte Kilowattstunde Strom wird in Wärme umgewandelt und muss abgeführt werden.',
        },
      }),
  });

  // ---------- Monitoring-Konsole ----------
  const d = desk(mats, 1.2, 0.7);
  place(d, scene, 17.45, 5.4, Math.PI / 2, { w: 1.2, d: 0.7, collision });
  ctx.items.addSurface(d);
  const ws = workstation(mats, { screens: ['monitoring'], tower: false });
  place(ws.group, scene, 17.45, 5.4, Math.PI / 2);
  place(officeChair(mats), scene, 18.2, 5.4, Math.PI / 2 - 0.2);
  interaction.register({
    id: 'monitoring',
    object: ws.group,
    name: 'Monitoring-Konsole',
    prompt: 'Server-Manager öffnen',
    onInteract: () => bus.emit('ui:open-server', { mode: 'own' }),
    secondary: {
      prompt: 'Monitoring-Übersicht',
      run: () => {
        const st = gameStore.getState();
        const env = st.srv.own ?? ownEnv(st.company.name);
        const al = alerts(env);
        const rows: InfoRow[] = env.servers.map((srv) => {
          const mine = al.filter((a) => a.source === srv.name);
          const crit = mine.find((a) => a.severity === 'kritisch');
          const warn = mine.find((a) => a.severity === 'warnung');
          return {
            label: srv.name,
            value: crit ? crit.text : warn ? warn.text : `online · CPU ${srv.cpuLoad} % · RAM ${Math.round((srv.ramUsedGb / srv.ramGb) * 100)} %`,
            status: crit ? 'error' : warn ? 'warn' : 'ok',
          };
        });
        const other = al.filter((a) => !env.servers.some((x) => x.name === a.source));
        for (const a of other) rows.push({ label: a.source, value: a.text, status: a.severity === 'kritisch' ? 'error' : a.severity === 'warnung' ? 'warn' : 'muted' });
        const jobs = env.backup.jobs.filter((j) => j.enabled);
        if (!jobs.length) rows.push({ label: 'Backup', value: 'keine Sicherung eingerichtet', status: 'warn' });
        openInfo({
          title: 'Monitoring · Übersicht',
          subtitle: `${al.filter((a) => a.severity === 'kritisch').length} kritisch · ${al.filter((a) => a.severity === 'warnung').length} Warnungen`,
          tag: 'Monitoring',
          sections: [{ heading: 'Systeme', rows }],
          learn: {
            topic: 'Monitoring',
            text: 'Monitoring-Systeme fragen Hosts regelmäßig ab (z. B. per ICMP, SNMP oder Agent) und alarmieren bei Schwellwertüberschreitungen – bevor der Kunde den Ausfall bemerkt. Verwalten kannst du die Server mit E (Server-Manager).',
          },
        });
      },
    },
  });

  place(fireExtinguisher(mats), scene, 19.55, 6.75, 0, { w: 0.2, d: 0.2, collision });

  // ---------- Zugangskontrolle ----------
  const reader = badgeReader(mats);
  reader.group.position.set(21.4, 1.25, 7.1);
  scene.add(reader.group);
  const isOpen = () => !door.locked;
  if (gameStore.getState().progress.flags.includes('serverroom-unlocked')) {
    door.locked = false;
    reader.setState(true);
  }
  // Zustand bei neuem Spiel / Laden synchronisieren (nur bei Änderung des Flags)
  gameStore.subscribe((s, prev) => {
    const now = s.progress.flags.includes('serverroom-unlocked');
    const before = prev.progress.flags.includes('serverroom-unlocked');
    if (now === before) return;
    door.locked = !now;
    reader.setState(now);
  });
  interaction.register({
    id: 'badge-reader',
    object: reader.group,
    name: 'Zutrittskontrolle Serverraum',
    prompt: () => (isOpen() ? 'Serverraum verriegeln' : 'Zugangskarte vorhalten'),
    range: 1.8,
    onInteract: () => {
      if (isOpen()) {
        door.locked = true;
        reader.setState(false);
        sound('beepDeny', 0.6);
        notify('Der Serverraum ist wieder verriegelt.', 'info', 'Zutrittskontrolle');
      } else {
        door.locked = false;
        reader.setState(true);
        sound('beepOk');
        gameStore.getState().setFlag('serverroom-unlocked');
        notify('Zugang gewährt – Willkommen im Serverraum.', 'success', 'Zutrittskontrolle');
      }
    },
  });
}
