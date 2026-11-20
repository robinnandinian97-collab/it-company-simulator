import { Group, MeshStandardMaterial, PlaneGeometry, type CanvasTexture, type Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import { SlidingDoor, ceiling, floor, roomLights, wall } from '../structure';
import { box, group, mesh, place } from '../helpers';
import { desk, metalShelf, officeChair, plant, receptionCounter, sofa } from '../props/furniture';
import { pcTower, printer, workstation } from '../props/computers';
import { accessPoint, patchPanel, rackSwitch, serverRack } from '../props/network';
import { createCharacter, disposeCharacter, type Character } from '../characters/build';
import { figureForName, hashString, npcLook } from '@/data/characters';
import { screenMaterial } from '../materials';
import { canvasTexture, skyline } from '../textures';
import { gameStore } from '@/state/gameStore';
import { bus, notify } from '@/core/events';
import { HARDWARE } from '@/data/hardware';
import { CUSTOMERS } from '@/data/customers';
import { SITES, SITE_ORIGIN, type SiteTemplate } from '@/data/fleet';
import type { OnsiteStation, Ticket } from '@/types/domain';
import type { InfoAction, InfoRow } from '@/types/ui';
import { FAULTS, faultsFor } from '@/systems/repair/devices';
import { ticketCauses } from '@/systems/tickets/tickets';
import { onsiteTests, onsiteTickets, performOnsiteRepair, runOnsiteTest, setOnsiteDiagnosis, startWork, submitReport, vehicleHere } from '@/systems/field/fieldservice';
import { openInfo } from './interact';

/**
 * Kundenstandorte (Außendienst): vier Gebäudetypen (Büro, Ladengeschäft, Lagerhalle, Firmensitz), weit außerhalb des
 * Firmengebäudes gebaut. Jeder Kunde nutzt einen Typ; Schild und Ansprechpartner zeigen den aktuellen Kunden.
 * Gezeichnet wird nur der Standort, an dem der Spieler gerade ist. Stationen (Arbeitsplatz, Drucker, Netzwerkschrank,
 * Server, Access Point) öffnen die bestehenden Werkzeuge bzw. die Gerätediagnose.
 */
export interface SitesHandle {
  roots: Object3D[];
  activate(): void;
}

interface TemplateDef {
  w: number;
  d: number;
  door: number;
  windows: number[];
  floor: 'wood' | 'carpet' | 'carpetBlue' | 'epoxy' | 'raised';
  /** Stationen: [x, z, Drehung] in lokalen Koordinaten (Ursprung = Gebäudeecke Südwest) */
  st: Record<OnsiteStation, [number, number, number]>;
  contact: [number, number, number];
  decor: (c: WorldContext, o: { x: number; z: number }) => void;
}

const SITE_TEMPLATES: Record<SiteTemplate, TemplateDef> = {
  buero: {
    w: 14,
    d: 10,
    door: 3,
    windows: [7, 11],
    floor: 'carpet',
    st: { arbeitsplatz: [8, 4.2, 0], drucker: [12.9, 1.0, 0], netzschrank: [13.55, 6.2, -Math.PI / 2], server: [13.4, 7.8, -Math.PI / 2], accesspoint: [7, 7, 0] },
    contact: [3.4, 3.4, Math.PI],
    decor: (c, o) => {
      place(receptionCounter(c.mats, 2.0), c.scene, o.x + 3.4, o.z + 2.4, Math.PI, { w: 2.0, d: 0.95, collision: c.collision });
      for (const [x, z] of [[10.5, 4.2], [8, 7.2], [10.5, 7.2]]) addDesk(c, o.x + x, o.z + z, 0);
      place(plant(c.mats, 'bush', 81), c.scene, o.x + 0.6, o.z + 9.4, 0, { w: 0.36, d: 0.36, collision: c.collision });
      place(sofa(c.mats, 1.8), c.scene, o.x + 0.6, o.z + 6.5, Math.PI / 2, { w: 1.8, d: 0.85, collision: c.collision });
    },
  },
  laden: {
    w: 12,
    d: 9,
    door: 3,
    windows: [7, 9.8],
    floor: 'wood',
    st: { arbeitsplatz: [6, 3.2, 0], drucker: [10.9, 7.9, Math.PI], netzschrank: [11.55, 4.8, -Math.PI / 2], server: [11.4, 6.3, -Math.PI / 2], accesspoint: [6, 6, 0] },
    contact: [6.9, 2.0, Math.PI],
    decor: (c, o) => {
      box(3.2, 0.95, 0.7, c.mats.deskOak, o.x + 6, 0.475, o.z + 2.4, c.scene);
      c.collision.add(o.x + 4.4, o.x + 7.6, o.z + 2.05, o.z + 2.75, 'site');
      for (const z of [5.6, 7.6]) {
        const sh = metalShelf(c.mats, 1.2, 1.6, 0.45, 90 + z);
        place(sh, c.scene, o.x + 1.0, o.z + z, Math.PI / 2, { w: 1.2, d: 0.45, collision: c.collision });
        const sh2 = metalShelf(c.mats, 1.2, 1.6, 0.45, 95 + z);
        place(sh2, c.scene, o.x + 3.6, o.z + z, Math.PI / 2, { w: 1.2, d: 0.45, collision: c.collision });
      }
    },
  },
  lager: {
    w: 22,
    d: 14,
    door: 3,
    windows: [9, 15],
    floor: 'epoxy',
    st: { arbeitsplatz: [4, 10.6, 0], drucker: [1.5, 12.6, Math.PI / 2], netzschrank: [20.6, 12.3, -Math.PI / 2], server: [20.6, 10.8, -Math.PI / 2], accesspoint: [11, 7, 0] },
    contact: [5.6, 9.6, -Math.PI / 2],
    decor: (c, o) => {
      for (const x of [8, 11.5, 15]) for (const z of [2.5, 4.0, 5.5]) {
        const sh = metalShelf(c.mats, 1.2, 1.9, 0.5, x * 3 + z);
        place(sh, c.scene, o.x + x, o.z + z, 0, { w: 1.2, d: 0.5, collision: c.collision });
      }
      addDesk(c, o.x + 6.6, o.z + 12.4, Math.PI);
    },
  },
  firmensitz: {
    w: 16,
    d: 12,
    door: 3,
    windows: [7, 11],
    floor: 'carpetBlue',
    st: { arbeitsplatz: [7, 5.2, 0], drucker: [9.6, 11.4, Math.PI], netzschrank: [14.8, 10.2, -Math.PI / 2], server: [14.8, 8.6, -Math.PI / 2], accesspoint: [7, 8, 0] },
    contact: [3.2, 3.4, Math.PI],
    decor: (c, o) => {
      place(receptionCounter(c.mats, 2.4), c.scene, o.x + 3.2, o.z + 2.4, Math.PI, { w: 2.4, d: 0.95, collision: c.collision });
      for (const [x, z] of [[9.4, 5.2], [7, 8.2], [9.4, 8.2]]) addDesk(c, o.x + x, o.z + z, 0);
      // Serverraum (abgetrennt, Tür)
      wall(c, 'z', o.x + 13, o.z + 6, o.z + 12, [{ at: o.z + 7.0, width: 1.0 }], c.mats.wallServer);
      wall(c, 'x', o.z + 6, o.x + 13, o.x + 16, [], c.mats.wallServer);
      place(plant(c.mats, 'snake', 85), c.scene, o.x + 0.6, o.z + 11.4, 0, { w: 0.36, d: 0.36, collision: c.collision });
    },
  },
};

function addDesk(c: WorldContext, x: number, z: number, rot: number): void {
  const g = group('siteDesk');
  g.add(desk(c.mats, 1.4, 0.7));
  const ws = workstation(c.mats, { screens: ['lock'], tower: true });
  ws.group.position.set(0, 0, -0.05);
  g.add(ws.group);
  const ch = officeChair(c.mats);
  ch.position.set(0.05, 0, 0.75);
  ch.rotation.y = Math.PI;
  g.add(ch);
  place(g, c.scene, x, z, rot, { w: 1.4, d: 0.7, collision: c.collision });
}

const STATION_NAME: Record<OnsiteStation, string> = {
  arbeitsplatz: 'Arbeitsplatz-PC',
  drucker: 'Netzwerkdrucker',
  netzschrank: 'Netzwerkschrank',
  server: 'Server',
  accesspoint: 'WLAN-Access-Point',
};

/** Innen hinter der Eingangstür des Kunden-Innenraums (Blick ins Gebäude) – Ziel beim Eintreten von der Straße */
export function siteEntry(customerId: string): { x: number; z: number; yaw: number } | null {
  const tpl = SITES[customerId]?.template;
  if (!tpl) return null;
  const o = SITE_ORIGIN[tpl];
  return { x: o.x + SITE_TEMPLATES[tpl].door, z: o.z + 1.4, yaw: Math.PI };
}

export function buildSites(ctx: WorldContext): SitesHandle {
  const groups = new Map<SiteTemplate, Group>();
  const signs = new Map<SiteTemplate, { tex: CanvasTexture; name: string }>();
  const contacts = new Map<SiteTemplate, { holder: Group; ch: Character | null; key: string }>();
  let shownContact: { holder: Group; ch: Character | null; key: string } | null = null;
  for (const [tpl, def] of Object.entries(SITE_TEMPLATES) as [SiteTemplate, TemplateDef][]) {
    const o = SITE_ORIGIN[tpl];
    const g = group(`site-${tpl}`);
    ctx.scene.add(g);
    groups.set(tpl, g);
    const c: WorldContext = { ...ctx, scene: g };
    // Parkplatz vor dem Gebäude, begrenzt durch Hecken; Ausblick auf die Stadt
    const asphalt = new MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.95 });
    floor(c, o.x - 1, o.x + Math.max(def.w, 20) + 1, o.z - 12, o.z, asphalt);
    const lotW = Math.max(def.w, 20) + 2;
    box(lotW, 0.6, 0.3, ctx.mats.leafDark, o.x + lotW / 2 - 1, 0.3, o.z - 12.1, g);
    box(0.3, 0.6, 12, ctx.mats.leafDark, o.x - 1.1, 0.3, o.z - 6, g);
    box(0.3, 0.6, 12, ctx.mats.leafDark, o.x + lotW - 0.9, 0.3, o.z - 6, g);
    ctx.collision.add(o.x - 1.3, o.x + lotW - 0.7, o.z - 12.3, o.z - 11.95, 'site');
    ctx.collision.add(o.x - 1.3, o.x - 0.95, o.z - 12.3, o.z, 'site');
    ctx.collision.add(o.x + lotW - 1.05, o.x + lotW - 0.7, o.z - 12.3, o.z, 'site');
    mesh(new PlaneGeometry(lotW + 20, 8), screenMaterial(skyline(tpl.length * 977)), o.x + lotW / 2, 1.6, o.z - 15, g, { cast: false, receive: false });
    for (const sx of [-1, 1]) mesh(new PlaneGeometry(18, 8), screenMaterial(skyline(tpl.length * 131 + sx)), sx < 0 ? o.x - 6 : o.x + lotW + 4, 1.6, o.z - 6, g, { cast: false, receive: false, ry: sx < 0 ? Math.PI / 2 : -Math.PI / 2 });
    // Gebäude
    floor(c, o.x, o.x + def.w, o.z, o.z + def.d, ctx.mats.floor(def.floor, def.w, def.d));
    ceiling(c, o.x, o.x + def.w, o.z, o.z + def.d);
    wall(c, 'x', o.z, o.x, o.x + def.w, [{ at: o.x + def.door, width: 1.4 }, ...def.windows.map((x) => ({ at: o.x + x, width: 2.2, bottom: 0.85, top: 2.45, glass: true }))]);
    wall(c, 'x', o.z + def.d, o.x, o.x + def.w);
    wall(c, 'z', o.x, o.z, o.z + def.d);
    wall(c, 'z', o.x + def.w, o.z, o.z + def.d);
    new SlidingDoor(c, { axis: 'x', at: o.x + def.door, fixed: o.z, width: 1.4, side: -1, slide: 1, glass: true, clear: true });
    roomLights(c, o.x, o.x + def.w, o.z, o.z + def.d, { cols: Math.round(def.w / 4), rows: Math.round(def.d / 4), intensity: 9, lights: [[o.x + def.w * 0.3, o.z + def.d * 0.5], [o.x + def.w * 0.75, o.z + def.d * 0.5]] });
    def.decor(c, o);
    // Firmenschild (zeigt den Kunden, der gerade besucht wird)
    const sign = { tex: null as unknown as CanvasTexture, name: '' };
    sign.tex = canvasTexture(1024, 192, (cx, w, h) => {
      cx.fillStyle = '#1d2836';
      cx.fillRect(0, 0, w, h);
      cx.fillStyle = '#f0f4fa';
      cx.font = '600 72px "Segoe UI", Arial, sans-serif';
      cx.fillText(sign.name || 'Kunde', 40, 120);
    }, false);
    mesh(new PlaneGeometry(3.2, 0.6), screenMaterial(sign.tex), o.x + def.door + 3, 2.6, o.z - 0.12, g, { cast: false, ry: Math.PI });
    signs.set(tpl, sign);

    // Stationen
    for (const [kind, [x, z, rot]] of Object.entries(def.st) as [OnsiteStation, [number, number, number]][]) {
      let obj: Group;
      if (kind === 'arbeitsplatz') {
        obj = group('stationDesk');
        obj.add(desk(ctx.mats, 1.4, 0.7));
        const ws = workstation(ctx.mats, { screens: ['lock'], tower: true });
        ws.group.position.set(0, 0, -0.05);
        obj.add(ws.group);
        const ch = officeChair(ctx.mats);
        ch.position.set(0.05, 0, 0.75);
        ch.rotation.y = Math.PI;
        obj.add(ch);
        place(obj, g, o.x + x, o.z + z, rot, { w: 1.4, d: 0.7, collision: ctx.collision });
      } else if (kind === 'drucker') {
        obj = printer(ctx.mats);
        place(obj, g, o.x + x, o.z + z, rot, { w: 0.62, d: 0.55, collision: ctx.collision });
      } else if (kind === 'accesspoint') {
        obj = accessPoint(ctx.mats);
        obj.position.set(o.x + x, 2.96, o.z + z);
        g.add(obj);
      } else if (tpl === 'lager' || tpl === 'firmensitz') {
        obj = serverRack(ctx.mats, { units: 42, contents: kind === 'netzschrank' ? [{ at: 39, kind: 'patch' }, { at: 38, kind: 'switch' }, { at: 36, kind: 'switch' }] : [{ at: 30, kind: '2u' }, { at: 26, kind: '2u' }, { at: 12, kind: 'storage' }] }, Math.round(x * 10));
        place(obj, g, o.x + x, o.z + z, rot, { w: 0.6, d: 1.0, collision: ctx.collision });
      } else if (kind === 'netzschrank') {
        // Wandverteiler mit Switch und Patchfeld
        obj = group('wallRack');
        box(0.6, 0.6, 0.45, ctx.mats.rackBlack, 0, 1.6, 0, obj);
        const sw = rackSwitch(ctx.mats, 16);
        sw.position.set(0, 1.55, 0.2);
        obj.add(sw);
        const pp = patchPanel(ctx.mats);
        pp.position.set(0, 1.72, 0.2);
        obj.add(pp);
        place(obj, g, o.x + x, o.z + z, rot);
      } else {
        obj = pcTower(ctx.mats, { glass: false, h: 0.5, color: 'black' });
        place(obj, g, o.x + x, o.z + z, rot, { w: 0.25, d: 0.5, collision: ctx.collision });
      }
      ctx.interaction.register({
        id: `site:${tpl}:${kind}`,
        object: obj,
        range: kind === 'accesspoint' ? 3.5 : 2.6,
        name: STATION_NAME[kind],
        prompt: () => (jobAt(kind) ? (jobAt(kind)!.solved ? 'Erledigt – Bericht beim Ansprechpartner' : 'Arbeiten') : 'Prüfen'),
        onInteract: () => openStation(kind),
      });
    }
    // Ansprechpartner (Kundenbestätigung)
    // Die Figur entsteht beim Besuch passend zum Kunden (Name → Statur), siehe sync()
    const [cx, cz, crot] = def.contact;
    const holder = group('person');
    holder.position.set(o.x + cx, 0, o.z + cz);
    holder.rotation.y = crot;
    g.add(holder);
    contacts.set(tpl, { holder, ch: null, key: '' });
    ctx.collision.addCentered(o.x + cx, o.z + cz, 0.45, 0.45, 'site');
    ctx.interaction.register({
      id: `site:${tpl}:contact`,
      object: holder,
      range: 2.8,
      name: () => CUSTOMERS.find((c2) => c2.id === gameStore.getState().field.at)?.contact ?? 'Ansprechpartner',
      prompt: 'Gespräch / Abschlussbericht',
      onInteract: () => openContact(),
    });
  }

  // ---------- Sichtbarkeit und Schild ----------
  let ready = false;
  let shownAt = '';
  // Ansprechpartner des sichtbaren Standorts: schaut zum Spieler, spricht während des Gesprächs
  ctx.updaters.push((dt, _elapsed, playerPos) => {
    const ch = shownContact?.ch;
    if (!ch) return;
    const p = ch.root.parent!.position;
    const dx = playerPos.x - p.x;
    const dz = playerPos.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 30) return;
    const talking = d < 3.2 && gameStore.getState().mode === 'panel';
    ch.anim.set('stehen', talking ? 'sprechen' : null);
    ch.anim.talking = talking;
    ch.anim.expression = talking ? 'gluecklich' : 'neutral';
    const a = Math.atan2(-dx, -dz) - ch.root.parent!.rotation.y;
    ch.anim.lookYaw = d < 5 ? Math.atan2(Math.sin(a), Math.cos(a)) : 0;
    ch.anim.update(dt);
  });
  const sync = () => {
    if (!ready) return;
    const at = gameStore.getState().field.at;
    if (at === shownAt) return;
    shownAt = at;
    const tpl = SITES[at]?.template;
    for (const [t, g] of groups) g.visible = t === tpl;
    shownContact = tpl ? contacts.get(tpl)! : null;
    if (tpl && shownContact && shownContact.key !== at) {
      // Ansprechpartner des besuchten Kunden (Business-Kleidung, Statur aus dem Namen)
      if (shownContact.ch) disposeCharacter(shownContact.ch);
      const name = CUSTOMERS.find((c) => c.id === at)?.contact ?? '';
      const fig = figureForName(name);
      const seed = hashString(at);
      shownContact.ch = createCharacter(npcLook(fig === 'w' ? 'angestellte' : 'geschaeftsmann', seed, { figure: fig }), seed);
      shownContact.holder.add(shownContact.ch.root);
      shownContact.key = at;
    }
    if (tpl) {
      const sign = signs.get(tpl)!;
      sign.name = CUSTOMERS.find((c) => c.id === at)?.name ?? '';
      const cv = sign.tex.image as HTMLCanvasElement;
      const cx = cv.getContext('2d')!;
      cx.fillStyle = '#1d2836';
      cx.fillRect(0, 0, cv.width, cv.height);
      cx.fillStyle = '#f0f4fa';
      cx.font = '600 72px "Segoe UI", Arial, sans-serif';
      cx.fillText(sign.name, 40, 120);
      sign.tex.needsUpdate = true;
    }
  };
  return {
    roots: [...groups.values()],
    activate: () => {
      ready = true;
      sync();
      gameStore.subscribe(() => sync());
    },
  };
}

// ---------------------------------------------------------------- Dialoge vor Ort
const here = () => gameStore.getState().field.at;
function jobAt(station: OnsiteStation): Ticket | undefined {
  const s = gameStore.getState();
  return onsiteTickets(s, here()).find((t) => t.onsite?.station === station);
}

function openStation(station: OnsiteStation): void {
  const t = jobAt(station);
  if (!t) {
    openInfo({
      title: STATION_NAME[station],
      subtitle: CUSTOMERS.find((c) => c.id === here())?.name,
      tag: 'Vor Ort',
      sections: [{ heading: 'Zustand', text: 'Hier liegt kein Auftrag vor – das Gerät arbeitet unauffällig.' }],
    });
    return;
  }
  if (t.solved) return notify('Das Problem ist behoben. Lass dir den Abschlussbericht vom Ansprechpartner bestätigen.', 'info', t.number);
  const r = startWork(t.id);
  if ('error' in r) return notify(r.error, 'warning', 'Nicht möglich');
  if (r.open === 'netlab') bus.emit('ui:open-netlab', {});
  else if (r.open === 'server') bus.emit('ui:open-server', { mode: 'project' });
  else openDevice(t.id);
}

/**
 * Für das Hybrid-Spiel (Phase 8): Arbeit an einem in Godot gestarteten Außendienstauftrag aus der Oberfläche
 * öffnen – Gerätediagnose bzw. Abschlussbericht beim Ansprechpartner (gleiche Dialoge wie in der Web-Welt).
 */
export function openOnsiteWork(ticketId: string, what: 'device' | 'report'): void {
  if (what === 'report') openContact();
  else openDevice(ticketId);
}

/** Gerätediagnose beim Kunden (Prüfschritte → Diagnose → Reparatur mit Teilen aus dem Fahrzeug) */
function openDevice(ticketId: string, last?: string): void {
  const s = gameStore.getState();
  const t = s.tickets.find((x) => x.id === ticketId);
  const j = t?.onsite;
  if (!t || !j?.deviceType) return;
  const tests = onsiteTests(j);
  const v = vehicleHere(s);
  const rows: InfoRow[] = j.tests.map((id) => ({ label: tests[id].label, value: tests[id].result[j.fault!] ?? tests[id].result.default }));
  const actions: InfoAction[] = [];
  if (!t.solved) {
    for (const [id, test] of Object.entries(tests)) {
      if (j.tests.includes(id)) continue;
      actions.push({
        label: `${test.label} (${test.minutes} Min.)`,
        onClick: () => {
          const res = runOnsiteTest(ticketId, id);
          if ('error' in res) notify(res.error, 'warning');
          openDevice(ticketId);
          return false;
        },
      });
    }
    if (j.tests.length) actions.push({ label: j.diagnosis ? 'Diagnose ändern' : 'Diagnose festlegen', onClick: () => (openDiagnosis(ticketId), false) });
    if (j.diagnosis)
      actions.push({
        label: `Reparatur durchführen (${FAULTS[j.diagnosis].minutes} Min.)`,
        primary: true,
        onClick: () => {
          const res = performOnsiteRepair(ticketId);
          if ('error' in res) {
            notify(res.error, 'warning', 'Nicht möglich');
            return false;
          }
          notify(res.text, res.ok ? 'success' : 'warning', res.ok ? 'Behoben' : 'Fehler besteht weiter');
          openDevice(ticketId, res.text);
          return false;
        },
      });
  }
  const part = j.diagnosis ? FAULTS[j.diagnosis].part?.[j.deviceType] : undefined;
  openInfo({
    title: `${t.number}: ${t.title}`,
    subtitle: `${CUSTOMERS.find((c) => c.id === t.customerId)?.name} · ${STATION_NAME[j.station]}`,
    tag: 'Vor Ort',
    sections: [
      { heading: 'Fehlerbeschreibung', text: t.description },
      { heading: 'Prüfschritte', rows: rows.length ? rows : [{ label: '–', value: 'Noch nichts geprüft.', status: 'muted' }] },
      ...(last ? [{ heading: 'Ergebnis', text: last }] : []),
      ...(j.diagnosis
        ? [{ heading: 'Diagnose', rows: [{ label: 'Ursache', value: FAULTS[j.diagnosis].label }, { label: 'Ersatzteil', value: part ? `${HARDWARE[part]?.name} (${v?.inventory[part] ?? 0} im Fahrzeug)` : 'keins nötig', status: part && !(v?.inventory[part] ?? 0) ? ('error' as const) : undefined }] }]
        : []),
      ...(t.solved ? [{ heading: 'Status', text: 'Behoben. Lass dir den Abschlussbericht vom Ansprechpartner bestätigen.' }] : []),
    ],
    learn: { topic: 'Fehlersuche vor Ort', text: 'Beim Kunden zählt jede Minute: gezielt prüfen, Ursache eingrenzen und nur mitgebrachte Teile verwenden. Fehlt ein Teil, wird ein Folgetermin vereinbart.' },
    actions,
  });
}

function openDiagnosis(ticketId: string): void {
  const t = gameStore.getState().tickets.find((x) => x.id === ticketId);
  const j = t?.onsite;
  if (!t || !j?.deviceType) return;
  openInfo({
    title: `Diagnose ${t.number}`,
    subtitle: 'Welche Ursache erklärt alle Beobachtungen?',
    tag: 'Vor Ort',
    sections: [
      {
        heading: 'Ursache',
        fields: [{ id: 'fault', label: 'Diagnose', type: 'select', options: faultsFor(j.deviceType).map((f) => ({ value: f, label: FAULTS[f].label + (FAULTS[f].part?.[j.deviceType!] ? ` – Teil: ${HARDWARE[FAULTS[f].part![j.deviceType!]!]?.name}` : '') })), value: j.diagnosis }],
      },
    ],
    actions: [
      {
        label: 'Übernehmen',
        primary: true,
        onClick: (vals) => {
          const err = setOnsiteDiagnosis(ticketId, vals.fault as NonNullable<typeof j.fault>);
          if (err) notify(err, 'warning');
          openDevice(ticketId);
          return false;
        },
      },
      { label: 'Zurück', onClick: () => (openDevice(ticketId), false) },
    ],
  });
}

/** Ansprechpartner: offene Arbeiten, Abschlussbericht und Bestätigung */
function openContact(): void {
  const s = gameStore.getState();
  const c = CUSTOMERS.find((x) => x.id === here());
  const jobs = onsiteTickets(s, here());
  const done = jobs.find((t) => t.solved);
  if (!done) {
    openInfo({
      title: c?.contact ?? 'Ansprechpartner',
      subtitle: c?.name,
      tag: 'Vor Ort',
      sections: [
        {
          heading: 'Offene Arbeiten',
          rows: jobs.length ? jobs.map((t) => ({ label: t.number, value: `${t.title} → ${STATION_NAME[t.onsite!.station]}`, status: 'warn' as const })) : [{ label: '–', value: 'Heute ist nichts zu tun.', status: 'muted' as const }],
        },
        { heading: 'Gespräch', text: jobs.length ? `„Schön, dass Sie da sind! ${jobs[0].description.replace(/^[^:]*: /, '')}“` : '„Danke, bei uns läuft alles.“' },
      ],
    });
    return;
  }
  const j = done.onsite!;
  const doc = ticketCauses(done);
  const minutes = Math.max(0, (s.time.day - 1) * 1440 + s.time.minute - (j.arrivedAt ?? 0));
  openInfo({
    title: `Abschlussbericht ${done.number}`,
    subtitle: `${c?.name} · ${done.title}`,
    tag: 'Vor Ort',
    sections: [
      {
        heading: 'Servicebericht',
        rows: [
          { label: 'Arbeitszeit vor Ort', value: `${minutes} Min. (geschätzt waren ${j.minutes} Min.)` },
          { label: 'Durchgeführte Arbeiten', value: j.log.join(' · ') || '–' },
          { label: 'Material', value: [...j.partsUsed, ...(j.work === 'device' ? [] : j.parts)].map((id) => HARDWARE[id]?.name ?? id).join(', ') || 'keins' },
        ],
      },
      {
        heading: 'Dokumentation',
        fields: [
          { id: 'cause', label: 'Diagnose (Ursache)', type: 'select', options: [{ value: '', label: '– bitte wählen –' }, ...(doc.causes ?? []).map((x) => ({ value: x.id, label: x.label }))] },
          { id: 'notes', label: 'Bemerkungen für den Kunden', type: 'textarea', value: '' },
        ],
      },
    ],
    learn: { topic: 'Servicebericht', text: 'Der Kunde bestätigt mit seiner Unterschrift Arbeitszeit, Material und Ergebnis. Der Bericht ist Grundlage der Rechnung und Nachweis bei Rückfragen oder Gewährleistung.' },
    actions: [
      {
        label: `Vom Kunden bestätigen lassen und abrechnen`,
        primary: true,
        onClick: (vals) => {
          const res = submitReport(done.id, String(vals.cause ?? '') || null, String(vals.notes ?? ''));
          if ('error' in res) {
            notify(res.error, 'warning', 'Nicht möglich');
            return false;
          }
          return true;
        },
      },
    ],
  });
}
