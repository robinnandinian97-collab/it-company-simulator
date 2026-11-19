import { Vector3 } from 'three';
import type { WorldContext } from '../WorldContext';
import { ceiling, floor, roomLights, wall } from '../structure';
import { group, place } from '../helpers';
import { desk, metalShelf, officeChair, plant, whiteboard } from '../props/furniture';
import { laptop, workstation } from '../props/computers';
import { accessPoint, cable, desktopSwitch, router, serverRack, wallSocket } from '../props/network';
import { openInfo } from './interact';
import { bus } from '@/core/events';
import { gameStore } from '@/state/gameStore';
import { H } from '../layout';

/** Netzwerk-Labor: x 9–17, z 0–7. Tür zum Flur bei x = 13. */
export function buildNetLab(ctx: WorldContext): void {
  const { mats, scene, collision, interaction } = ctx;

  floor(ctx, 9, 17, 0, 7, mats.floor('carpetBlue', 8, 7));
  ceiling(ctx, 9, 17, 0, 7);
  roomLights(ctx, 9, 17, 0, 7, { cols: 3, rows: 2, intensity: 10, cool: true, color: 0xf2f6ff, lights: [[13, 3.5]] });

  wall(ctx, 'x', 0, 9, 17, [{ at: 12.2, width: 2.6, bottom: 0.85, top: 2.45, glass: true, outside: -1 }]);

  // ---------- Labortisch ----------
  const table = desk(mats, 2.4, 1.2, mats.deskTop);
  place(table, scene, 13, 3.2, 0, { w: 2.4, d: 1.2, collision });
  ctx.items.addSurface(table);
  const top = 0.75;
  const lab = group('labItems');
  lab.position.set(13, 0, 3.2);
  scene.add(lab);

  const rt = router(mats);
  rt.position.set(-0.75, top, -0.2);
  lab.add(rt);
  const switches = group('switchStack');
  switches.position.set(0, top, -0.25);
  lab.add(switches);
  switches.add(desktopSwitch(mats));
  const sw2 = desktopSwitch(mats);
  sw2.position.y = 0.031;
  switches.add(sw2);
  const lap = laptop(mats);
  lap.position.set(0.75, top, 0.15);
  lap.rotation.y = -0.25;
  lab.add(lap);
  const apOnTable = accessPoint(mats);
  apOnTable.position.set(-0.3, top + 0.018, 0.25);
  lab.add(apOnTable);

  // Patchkabel auf dem Tisch
  const y = top + 0.01;
  lab.add(cable([new Vector3(-0.62, y + 0.02, -0.15), new Vector3(-0.4, y, -0.05), new Vector3(-0.1, y, -0.12), new Vector3(-0.05, y + 0.015, -0.19)], mats.cableBlue));
  lab.add(cable([new Vector3(0.06, y + 0.015, -0.19), new Vector3(0.3, y, -0.05), new Vector3(0.55, y, 0.12), new Vector3(0.62, y + 0.005, 0.12)], mats.cableYellow));
  lab.add(cable([new Vector3(-0.02, y + 0.045, -0.19), new Vector3(-0.15, y, 0.05), new Vector3(-0.28, y, 0.2)], mats.cableGreen));

  interaction.register({
    id: 'lab-router',
    object: rt,
    name: 'Router GW-LAB',
    prompt: 'Router untersuchen',
    onInteract: () => {
      gameStore.getState().trackInspect('net:router');
      openInfo({
        title: 'Router GW-LAB',
        subtitle: 'SOHO-Router mit Firewall, NAT und DHCP-Server',
        tag: 'Netzwerk',
        sections: [
          {
            heading: 'Schnittstellen',
            rows: [
              { label: 'WAN', value: 'nicht verbunden', status: 'muted' },
              { label: 'LAN', value: '192.168.50.1 /24', status: 'ok' },
              { label: 'DHCP-Bereich', value: '192.168.50.100 – 192.168.50.199' },
              { label: 'DNS-Weiterleitung', value: 'aktiv' },
            ],
          },
          { heading: 'Verbundene Geräte', list: ['Port LAN1 → Switch LAB-SW1 (1 Gbit/s)', 'WLAN: aus'] },
        ],
        learn: {
          topic: 'Routing',
          text: 'Ein Router verbindet unterschiedliche IP-Netze (OSI-Schicht 3). Pakete an Ziele außerhalb des eigenen Subnetzes schickt ein Client an sein Standardgateway – meist die LAN-Adresse des Routers.',
        },
      });
    },
  });

  interaction.register({
    id: 'lab-switch',
    object: switches,
    name: 'Desktop-Switches LAB-SW1/2',
    prompt: 'Switches untersuchen',
    onInteract: () => {
      gameStore.getState().trackInspect('net:switch');
      openInfo({
        title: 'Desktop-Switches LAB-SW1 & LAB-SW2',
        subtitle: '8 × Gigabit-Ethernet, unmanaged',
        tag: 'Netzwerk',
        sections: [
          {
            heading: 'Port-Status LAB-SW1',
            rows: [
              { label: 'Port 1', value: 'Uplink Router · 1000 Mbit/s Vollduplex', status: 'ok' },
              { label: 'Port 2', value: 'Kaskade LAB-SW2 · 1000 Mbit/s', status: 'ok' },
              { label: 'Port 3', value: 'Access Point · 1000 Mbit/s', status: 'ok' },
              { label: 'Port 4–8', value: 'kein Link', status: 'muted' },
            ],
          },
        ],
        learn: {
          topic: 'Switching',
          text: 'Ein Switch arbeitet auf OSI-Schicht 2. Er lernt, an welchem Port welche MAC-Adresse hängt (MAC-Adresstabelle), und leitet Frames gezielt weiter. Unmanaged Switches können keine VLANs – dafür braucht man einen Managed Switch.',
        },
      });
    },
  });

  interaction.register({
    id: 'lab-laptop',
    object: lap,
    name: 'Labor-Laptop',
    prompt: 'Netzwerk-Labor öffnen',
    onInteract: () => bus.emit('ui:open-netlab', {}),
    secondary: { prompt: 'Topologie ansehen', run: () =>
      openInfo({
        title: 'Labor-Topologie',
        subtitle: 'Testnetz 192.168.50.0/24',
        tag: 'Netzwerk',
        sections: [
          {
            heading: 'Geräte',
            rows: [
              { label: 'Router', value: '192.168.50.1 (Gateway)' },
              { label: 'Switch', value: 'Layer 2, keine IP' },
              { label: 'Access Point', value: '192.168.50.2' },
              { label: 'Client', value: 'DHCP – noch nicht verbunden', status: 'warn' },
              { label: 'Server', value: '192.168.50.10 (geplant)', status: 'muted' },
            ],
          },
          {
            heading: 'Notiz',
            text: 'Hier entsteht das Netzwerk-Labor: Geräte platzieren, verkabeln, IP-Adressen vergeben und Verbindungen testen.',
          },
        ],
        learn: {
          topic: 'Netzwerkplanung',
          text: 'Eine Topologie dokumentiert, welche Geräte wie verbunden sind. Zusammen mit einem IP-Adressplan ist sie Pflicht in jeder Netzwerkdokumentation.',
        },
      }) },
  });

  interaction.register({
    id: 'lab-ap',
    object: apOnTable,
    name: 'Access Point',
    prompt: 'Access Point untersuchen',
    onInteract: () =>
      openInfo({
        title: 'WLAN Access Point AP-LAB',
        subtitle: 'Wi-Fi 6 (802.11ax), PoE-versorgt',
        tag: 'Netzwerk',
        sections: [
          {
            heading: 'Konfiguration',
            rows: [
              { label: 'SSID', value: 'NEXUS-LAB' },
              { label: 'Verschlüsselung', value: 'WPA3-Personal' },
              { label: 'Kanal 2,4 GHz', value: '6' },
              { label: 'Kanal 5 GHz', value: '36 (80 MHz)' },
              { label: 'Stromversorgung', value: 'PoE 802.3at über Switch-Port' },
            ],
          },
        ],
        learn: {
          topic: 'WLAN',
          text: 'Im 2,4-GHz-Band überlappen sich nur die Kanäle 1, 6 und 11 nicht. Mehrere Access Points sollten daher auf diese Kanäle verteilt werden.',
        },
      }),
  });

  place(officeChair(mats), scene, 12.6, 4.3, 0.2);
  place(officeChair(mats), scene, 13.8, 4.3, -0.3);

  // ---------- Deckenmontierter Access Point ----------
  const ap = accessPoint(mats);
  ap.position.set(13, H - 0.02, 5.6);
  scene.add(ap);

  // ---------- Kleiner Serverschrank ----------
  const rack = serverRack(mats, {
    units: 20,
    contents: [
      { at: 17, kind: 'patch' },
      { at: 15, kind: 'switch' },
      { at: 13, kind: 'blank' },
      { at: 9, kind: '1u' },
      { at: 6, kind: '2u' },
      { at: 2, kind: 'blank' },
    ],
  }, 4);
  place(rack, scene, 15.9, 0.7, 0, { w: 0.6, d: 1.0, collision });
  interaction.register({
    id: 'lab-rack',
    object: rack,
    name: 'Laborschrank',
    prompt: 'Serverschrank untersuchen',
    onInteract: () =>
      openInfo({
        title: 'Laborschrank (20 HE)',
        subtitle: '19-Zoll-Schrank, 600 × 1000 mm',
        tag: 'Netzwerk',
        sections: [
          {
            heading: 'Belegung',
            rows: [
              { label: 'HE 18', value: 'Patchfeld 24 × Cat 6A' },
              { label: 'HE 16', value: 'Managed Switch LAB-CORE, 24 Port' },
              { label: 'HE 10', value: 'Testserver LAB-SRV (1 HE)', status: 'ok' },
              { label: 'HE 7–8', value: 'Virtualisierungshost LAB-HV (2 HE)', status: 'muted' },
            ],
          },
        ],
        learn: {
          topic: 'Strukturierte Verkabelung',
          text: 'Netzwerkdosen im Raum sind fest mit dem Patchfeld verbunden (Installationskabel). Vom Patchfeld führt ein kurzes Patchkabel zum Switch-Port. So lassen sich Anschlüsse flexibel umstecken, ohne neue Kabel zu verlegen.',
        },
      }),
  });

  // ---------- Konsolen-Arbeitsplatz an der Ostwand ----------
  const consoleDesk = desk(mats, 1.6, 0.8);
  place(consoleDesk, scene, 16.45, 4.6, -Math.PI / 2, { w: 1.6, d: 0.8, collision });
  ctx.items.addSurface(consoleDesk);
  const ws = workstation(mats, { screens: ['terminal'] });
  place(ws.group, scene, 16.45, 4.6, -Math.PI / 2);
  place(officeChair(mats), scene, 15.7, 4.6, -Math.PI / 2 + 0.15);
  interaction.register({
    id: 'lab-console',
    object: ws.group,
    name: 'Switch-Konsole',
    prompt: 'Konsolenausgabe lesen',
    onInteract: () =>
      openInfo({
        title: 'Konsole LAB-CORE',
        subtitle: 'show interfaces status · show vlan brief',
        tag: 'Netzwerk',
        sections: [
          {
            heading: 'Interfaces',
            rows: [
              { label: 'Gi0/1', value: 'Router · connected · VLAN 1', status: 'ok' },
              { label: 'Gi0/2', value: 'AP-Lab · connected · VLAN 10', status: 'ok' },
              { label: 'Gi0/3', value: 'Client-01 · connected · VLAN 10', status: 'ok' },
              { label: 'Gi0/4', value: 'notconnect', status: 'muted' },
              { label: 'Gi0/5', value: 'Drucker · connected · VLAN 20', status: 'ok' },
            ],
          },
          {
            heading: 'VLANs',
            rows: [
              { label: 'VLAN 1', value: 'default' },
              { label: 'VLAN 10', value: 'Clients' },
              { label: 'VLAN 20', value: 'Drucker' },
            ],
          },
        ],
        learn: {
          topic: 'VLAN',
          text: 'VLANs teilen einen physischen Switch in logisch getrennte Netze (IEEE 802.1Q). Geräte in VLAN 10 und VLAN 20 können nur über einen Router bzw. Layer-3-Switch miteinander kommunizieren.',
        },
      }),
  });

  // ---------- Whiteboard mit Subnetting-Notizen (Westwand) ----------
  const wb = whiteboard(mats, 2.2, 1.1, (c, w) => {
    c.strokeStyle = '#1f5fbf';
    c.fillStyle = '#1f5fbf';
    c.lineWidth = 4;
    c.font = '600 44px "Segoe Print", "Comic Sans MS", cursive';
    c.fillText('Subnetting 192.168.50.0/24', 40, 70);
    c.font = '400 34px "Segoe Print", "Comic Sans MS", cursive';
    c.fillStyle = '#222';
    const lines = ['/25 → 2 Netze à 126 Hosts', '/26 → 4 Netze à 62 Hosts', '/27 → 8 Netze à 30 Hosts', 'Hosts = 2^(32−n) − 2'];
    lines.forEach((l, i) => c.fillText(l, 50, 150 + i * 60));
    c.strokeStyle = '#c0392b';
    c.strokeRect(w - 360, 120, 300, 200);
    c.fillStyle = '#c0392b';
    c.fillText('VLAN 10 / 20', w - 340, 230);
  });
  wb.position.set(9.12, 1.55, 3.6);
  wb.rotation.y = Math.PI / 2;
  scene.add(wb);

  // ---------- Netzwerkdosen ----------
  const sockets: [string, number, number, number, number, string][] = [
    ['B-01', 9.1, 0.32, 1.4, Math.PI / 2, 'Patchfeld Port 1 → LAB-CORE Gi0/3 · VLAN 10 · Link 1000 Mbit/s'],
    ['B-02', 9.1, 0.32, 5.8, Math.PI / 2, 'Patchfeld Port 2 → nicht gepatcht'],
    ['B-03', 14.4, 0.32, 0.1, 0, 'Patchfeld Port 3 → LAB-CORE Gi0/5 · VLAN 20 · Link 100 Mbit/s'],
  ];
  for (const [label, x, yy, z, ry, info] of sockets) {
    const sock = wallSocket(mats, label);
    sock.position.set(x, yy, z);
    sock.rotation.y = ry;
    scene.add(sock);
    interaction.register({
      id: `socket-${label}`,
      object: sock,
      name: `Netzwerkdose ${label}`,
      prompt: 'Anschluss prüfen',
      range: 2.0,
      onInteract: () => {
        gameStore.getState().trackInspect(`net:socket-${label}`);
        const patched = !info.includes('nicht gepatcht');
        openInfo({
          title: `Netzwerkdose ${label}`,
          subtitle: 'Doppeldose Cat 6A, Aufputz',
          tag: 'Netzwerk',
          sections: [
            {
              heading: 'Verbindung',
              rows: [
                { label: 'Status', value: patched ? 'Link aktiv' : 'kein Link', status: patched ? 'ok' : 'warn' },
                { label: 'Weg', value: info },
              ],
            },
          ],
          learn: {
            topic: 'Verkabelung',
            text: 'Cat 6A ist für 10GBASE-T bis 100 m spezifiziert. Die 100 m gelten für die gesamte Strecke: max. 90 m Installationskabel plus max. 10 m Patchkabel.',
          },
        });
      },
    });
  }

  // ---------- Regal & Pflanze ----------
  ctx.items.addSurface(place(metalShelf(mats, 1.2, 1.9, 0.5, 9), scene, 10.4, 6.6, Math.PI, { w: 1.2, d: 0.5, collision }));
  place(plant(mats, 'snake', 7), scene, 9.5, 0.5, 0, { w: 0.36, d: 0.36, collision });
}
