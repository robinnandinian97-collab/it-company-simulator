import { BoxGeometry, BufferGeometry, CircleGeometry, DoubleSide, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PointLight, SpotLight, Vector3 } from 'three';
import type { WorldContext } from '../WorldContext';
import type { PlayerController } from '@/player/PlayerController';
import { CUSTOMER_PLOTS } from '@/data/city';
import { SITES, SITE_ORIGIN, inSiteArea, inVanRoom, type SiteTemplate } from '@/data/fleet';
import { DETECTION, LOOT, NIGHT_LAYOUTS } from '@/data/night';
import { SPAWN } from '@/world/layout';
import { gameStore, type GameState } from '@/state/gameStore';
import { bus, notify } from '@/core/events';
import { formatClock, formatMoney } from '@/core/format';
import { hashString, npcLook } from '@/data/characters';
import type { BuildingDevice, LootType } from '@/types/night';
import type { InfoAction, InfoRow } from '@/types/ui';
import { createCharacter, disposeCharacter, type Character } from '../characters/build';
import { openInfo } from './interact';
import { siteEntry } from './sites';
import { isNight, PHASE_LABEL, phaseAt } from '@/systems/night/time';
import { DOOR_LABEL, WINDOW_LABEL, buildingLootValue, scoutBuilding } from '@/systems/night/buildings';
import { activeCameras, cameraDir, cameraStrength, entryOptions, SECURITY_LABEL } from '@/systems/night/security';
import { createGuardSim, guardActivity, stepGuard, type GuardSim } from '@/systems/night/guards';
import { bagCapacity, bagUsage, carrySpeed, lootValue } from '@/systems/night/loot';
import { breakIn, breakInBlocked, disarmAlarm, leaveBuilding, reportDetection, takeLoot } from '@/systems/night/night';
import { objectiveText } from '@/systems/night/missions';
import { starText } from '@/systems/night/wanted';

/**
 * Nachteinbrüche in der Spielwelt (Darstellung und Messung je Bild; Regeln in src/systems/night).
 *
 * - An jedem Kundengebäude der Stadt: Stelle neben der Tür „Gebäude erkunden“ (tagsüber) bzw. „Einbruch planen“
 *   (nachts). Das Panel zeigt, was man sieht (Fenster, Tür, Licht der Wache) und was man weiß (aus Tagesaufträgen),
 *   und bietet die Einstiegswege mit Chance und Lärm an.
 * - Im Innenraum während eines Einbruchs: Geräte als Beute an ihren Plätzen (E = einpacken), Bedienteil der
 *   Alarmanlage neben der Tür, aktive Kameras (schwenkend; Sichtfeld sichtbar, wenn bekannt), Wache mit
 *   Taschenlampe auf ihrer Runde, Notlicht. C = ducken (leiser, schwerer zu sehen, langsamer).
 * - Kamera/Wache erkennen den Spieler über einen Verdachtsbalken; voll → Meldung an das Nachtsystem.
 * - Durch die Eingangstür hinaus → Gebäude verlassen (Beute ins Fahrzeug). Festnahme → Polizeiwache → Firma.
 */
export interface NightOpsHandle {
  /** Testzugriff: Laufzeitzustand */
  debug(): { crouch: boolean; meter: number; loot: number; guard: { x: number; z: number; dir: number; mode: string; suspicion: number } | null; cameras: number };
  /** Testzugriff: Einbruchspanel eines Gebäudes öffnen */
  openPlan(customerId: string): void;
}

const HIT = new MeshBasicMaterial({ visible: false });
const OUT: Record<string, [number, number]> = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] };

const st = () => gameStore.getState();
const abs = (s: GameState = st()) => (s.time.day - 1) * 1440 + s.time.minute;

export function buildNightOps(ctx: WorldContext, player: PlayerController, setDark: (on: boolean) => void = () => {}): NightOpsHandle {
  // ---------------------------------------------------------------- Materialien
  const mat = {
    dark: new MeshStandardMaterial({ color: 0x1d2026, roughness: 0.5, metalness: 0.4 }),
    silver: new MeshStandardMaterial({ color: 0xb7bcc4, roughness: 0.35, metalness: 0.8 }),
    screen: new MeshStandardMaterial({ color: 0x0c1118, roughness: 0.2, metalness: 0.1, emissive: 0x0a1626, emissiveIntensity: 0.6 }),
    rgb: new MeshStandardMaterial({ color: 0x220033, emissive: 0xa040ff, emissiveIntensity: 2.2 }),
    card: new MeshStandardMaterial({ color: 0xa47c4c, roughness: 0.9 }),
    white: new MeshStandardMaterial({ color: 0xe8eaee, roughness: 0.6 }),
    ledRed: new MeshStandardMaterial({ color: 0x330000, emissive: 0xff2020, emissiveIntensity: 3 }),
    ledGreen: new MeshStandardMaterial({ color: 0x003300, emissive: 0x20ff60, emissiveIntensity: 2.5 }),
    cone: new MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.025, side: DoubleSide, depthWrite: false }),
    coneLine: new LineBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.55 }),
  };
  const box = (w: number, h: number, d: number, m: MeshStandardMaterial, x: number, y: number, z: number, parent: Object3D, ry = 0, rx = 0): Mesh => {
    const me = new Mesh(new BoxGeometry(w, h, d), m);
    me.position.set(x, y, z);
    me.rotation.set(rx, ry, 0);
    me.castShadow = true;
    parent.add(me);
    return me;
  };
  /** Modell je Beutetyp (Ursprung = Standfläche) */
  function lootModel(type: LootType): Group {
    const g = new Group();
    g.name = 'animated';
    g.userData.noBatch = true;
    switch (type) {
      case 'buero-laptop':
      case 'gaming-laptop': {
        box(0.34, 0.02, 0.24, type === 'gaming-laptop' ? mat.dark : mat.silver, 0, 0.01, 0, g);
        const lid = box(0.34, 0.22, 0.012, type === 'gaming-laptop' ? mat.dark : mat.silver, 0, 0.12, -0.13, g, 0, -0.25);
        box(0.31, 0.19, 0.002, mat.screen, 0, 0.12, -0.122, g, 0, -0.25);
        if (type === 'gaming-laptop') box(0.3, 0.004, 0.01, mat.rgb, 0, 0.022, 0.1, g);
        lid.castShadow = true;
        break;
      }
      case 'smartphone':
        box(0.075, 0.01, 0.155, mat.dark, 0, 0.005, 0, g, 0.3);
        box(0.068, 0.002, 0.145, mat.screen, 0, 0.011, 0, g, 0.3);
        break;
      case 'tablet':
        box(0.25, 0.012, 0.18, mat.dark, 0, 0.006, 0, g, -0.2);
        box(0.235, 0.002, 0.165, mat.screen, 0, 0.013, 0, g, -0.2);
        break;
      case 'monitor':
        box(0.2, 0.015, 0.16, mat.dark, 0, 0.008, 0, g);
        box(0.04, 0.22, 0.03, mat.dark, 0, 0.12, -0.03, g);
        box(0.6, 0.36, 0.03, mat.dark, 0, 0.36, -0.02, g);
        box(0.57, 0.33, 0.002, mat.screen, 0, 0.36, -0.004, g);
        break;
      case 'business-pc':
        box(0.2, 0.42, 0.42, mat.dark, 0, 0.21, 0, g);
        box(0.005, 0.02, 0.02, mat.ledGreen, 0.1, 0.38, 0.15, g);
        break;
      case 'gaming-pc':
        box(0.23, 0.48, 0.46, mat.dark, 0, 0.24, 0, g);
        box(0.005, 0.4, 0.38, mat.rgb, 0.116, 0.24, 0, g);
        break;
      case 'server':
        box(0.5, 0.75, 0.7, mat.dark, 0, 0.375, 0, g);
        for (let i = 0; i < 4; i++) box(0.44, 0.06, 0.005, mat.silver, 0, 0.12 + i * 0.16, 0.352, g);
        box(0.02, 0.02, 0.005, mat.ledGreen, 0.2, 0.68, 0.355, g);
        break;
      case 'komponente':
        box(0.36, 0.2, 0.3, mat.card, 0, 0.1, 0, g);
        break;
    }
    return g;
  }

  // ---------------------------------------------------------------- Gebäudefronten in der Stadt
  const fronts = new Map<string, { x: number; z: number; yaw: number }>();
  for (const plot of CUSTOMER_PLOTS) {
    const [ox, oz] = OUT[plot.building.front];
    const e = plot.entrance;
    const side = { x: -oz, z: ox };
    const hx = e.x + ox * 0.2 + side.x * 3.2;
    const hz = e.z + oz * 0.2 + side.z * 3.2;
    const hit = new Mesh(new BoxGeometry(ox ? 0.4 : 3, 2.4, ox ? 3 : 0.4), HIT);
    hit.position.set(hx, 1.2, hz);
    hit.name = 'nightFront';
    hit.userData.noBatch = true;
    ctx.scene.add(hit);
    fronts.set(plot.customerId, { x: e.x + ox * 1.6, z: e.z + oz * 1.6, yaw: Math.atan2(-ox, -oz) });
    ctx.interaction.register({
      id: `nightfront:${plot.customerId}`,
      object: hit,
      range: 3.2,
      name: () => `${plot.name} · Fenster und Zugänge`,
      prompt: () => (st().night.run ? '–' : isNight(st().time.minute) ? 'Einbruch planen' : 'Gebäude erkunden'),
      enabled: () => !st().night.run && !!st().night.buildings[plot.customerId],
      onInteract: () => openPlan(plot.customerId),
    });
  }

  function knownRows(id: string): InfoRow[] {
    const s = st();
    const b = s.night.buildings[id];
    const i = b.intel;
    const night = isNight(s.time.minute);
    const rows: InfoRow[] = [
      { label: 'Gebäudetyp', value: `${b.kind === 'buero' ? 'Büro' : b.kind === 'laden' ? 'Ladengeschäft' : b.kind === 'lager' ? 'Lagerhalle' : 'Firmensitz'} · Sicherheit ${SECURITY_LABEL[b.security]} (${b.security}/5)${b.alertUntil >= s.time.day ? ' · erhöhte Wachsamkeit' : ''}`, status: b.security >= 4 ? 'error' : b.security >= 3 ? 'warn' : 'ok' },
      { label: 'Tür', value: DOOR_LABEL[b.door], status: b.door === 'offen' || b.door === 'geschlossen' ? 'ok' : 'muted' },
      ...b.windows.map((w, k) => ({ label: `Fenster ${k + 1}`, value: WINDOW_LABEL[w], status: (w === 'offen' ? 'ok' : w === 'gekippt' ? 'warn' : 'muted') as InfoRow['status'] })),
      { label: 'Wache', value: night ? (b.guard?.onDuty ? 'Taschenlampenlicht hinter den Scheiben' : 'kein Licht zu sehen') : i.guard && b.guard ? `${b.guard.company} (nachts)` : 'unbekannt', status: night && b.guard?.onDuty ? 'error' : 'muted' },
      { label: 'Alarmanlage', value: i.alarmCode ? `Code bekannt: ${b.alarmCode}` : b.baseSecurity >= 2 || b.breakIns ? 'Bewegungsmelder am Eingang sichtbar' : 'keine erkennbar', status: i.alarmCode ? 'ok' : 'warn' },
      { label: 'Kameras', value: i.cameras ? `${b.cameras} Stück (Blickwinkel bekannt)` : b.cameras ? 'mindestens eine Kamera am Eingang' : 'keine gesehen', status: b.cameras ? 'warn' : 'ok' },
      { label: 'Ausstattung', value: i.equipment ? `${b.equipment.filter((d) => !d.taken).length} Geräte · ≈ ${formatMoney(buildingLootValue(b))}` : 'unbekannt (Auftrag dort erledigen oder tagsüber hineinschauen)', status: 'muted' },
    ];
    return rows;
  }

  function openPlan(id: string): void {
    const s = st();
    const b = s.night.buildings[id];
    if (!b) return;
    const night = isNight(s.time.minute);
    if (!night) {
      const err = scoutBuilding(id);
      if (err) return notify(err, 'warning');
    }
    const blocked = night ? breakInBlocked(st(), id) : null;
    const opts = entryOptions(st().night.buildings[id], b.intel.alarmCode);
    const mission = s.night.missions.find((m) => m.status === 'aktiv' && m.buildingId === id);
    const actions: InfoAction[] = [];
    if (night && !blocked) {
      for (const o of opts) {
        if (o.blocked) continue;
        actions.push({
          label: `${o.label} · ${Math.round(o.chance * 100)} % · Lärm ${o.noise >= 0.6 ? 'hoch' : o.noise >= 0.3 ? 'mittel' : 'gering'}`,
          primary: o.method === 'code' || (o.chance >= 0.9 && o.noise < 0.3),
          onClick: () => {
            const r = breakIn(id, o.method, o.window);
            notify(r.text, r.ok ? 'info' : 'warning', r.ok ? 'Einbruch' : 'Fehlgeschlagen');
            if (!r.ok) return true;
            const tpl = SITES[id].template;
            const L = NIGHT_LAYOUTS[tpl];
            const org = SITE_ORIGIN[tpl];
            const entry = o.method === 'fenster' && o.window !== undefined ? { x: org.x + L.windows[o.window], z: org.z + 0.9, yaw: Math.PI } : siteEntry(id);
            if (entry) bus.emit('player:teleport', entry);
            return true;
          },
        });
      }
    }
    openInfo({
      title: b.name,
      subtitle: `${PHASE_LABEL[phaseAt(s.time.minute)]} · ${formatClock(s.time.minute)}${night ? '' : ' · Erkundung notiert'}`,
      tag: night ? 'Nacht' : 'Erkundung',
      sections: [
        { heading: night ? 'Was du siehst und weißt' : 'Beobachtung', rows: knownRows(id) },
        ...(mission ? [{ heading: 'Aktiver Nachtauftrag', rows: [{ label: mission.client, value: objectiveText(mission.objective), status: 'warn' as const }] }] : []),
        ...(b.intel.notes.length ? [{ heading: 'Notizen aus Tagesaufträgen', rows: b.intel.notes.slice(0, 4).map((t) => ({ label: '•', value: t })) }] : []),
        ...(night && blocked ? [{ heading: 'Nicht möglich', rows: [{ label: 'Hinweis', value: blocked, status: 'error' as const }] }] : []),
      ],
      learn: night ? undefined : { topic: 'Physische Sicherheit', text: 'Offene oder gekippte Fenster, nur zugezogene Türen und vergessene Alarmanlagen sind die häufigsten Schwachstellen. In der IT gehört physische Sicherheit (Zutritt, Kameras, Serverraum) zum Grundschutz.' },
      actions,
    });
  }

  // ---------------------------------------------------------------- Innenraum während eines Einbruchs
  const runRoot = new Group();
  runRoot.name = 'nightRun';
  runRoot.userData.noBatch = true;
  ctx.scene.add(runRoot);
  const lootMeshes = new Map<string, Group>();
  let shownRun = '';
  let panel: Group | null = null;
  const cams: { head: Group; cone: Group | null; meter: number; reported: boolean; index: number }[] = [];
  let guard: { sim: GuardSim; ch: Character; holder: Group } | null = null;
  const flash = new SpotLight(0xfff2d8, 0, 14, 0.42, 0.6, 1.2);
  flash.position.set(0, -60, 0);
  flash.castShadow = false;
  ctx.scene.add(flash, flash.target);
  let crouch = false;
  let meter = 0;
  let leaving = false;
  let lastNoise = 0;
  let noisePulse = 0;
  let arrests = st().night.wanted.arrests;
  let elapsed = 0;

  const clearRun = () => {
    for (const [id] of lootMeshes) ctx.interaction.unregister(`nightloot:${id}`);
    lootMeshes.clear();
    if (panel) ctx.interaction.unregister('nightpanel');
    panel = null;
    cams.length = 0;
    if (guard) disposeCharacter(guard.ch);
    guard = null;
    flash.intensity = 0;
    flash.position.set(0, -60, 0);
    for (const c of [...runRoot.children]) runRoot.remove(c);
    shownRun = '';
    crouch = false;
    meter = 0;
    player.eyeOffset = 0;
    player.speedMultiplier = 1;
  };

  const buildRun = (id: string) => {
    clearRun();
    const s = st();
    const b = s.night.buildings[id];
    const tpl: SiteTemplate = b.kind;
    const L = NIGHT_LAYOUTS[tpl];
    const o = SITE_ORIGIN[tpl];
    shownRun = `${id}:${s.night.run!.started}`;
    // Beute
    for (const d of b.equipment) if (!d.taken) addLoot(d, o, L);
    // Bedienteil der Alarmanlage
    panel = new Group();
    panel.userData.noBatch = true;
    box(0.22, 0.3, 0.05, mat.white, 0, 0, 0, panel);
    box(0.16, 0.06, 0.006, mat.screen, 0, 0.07, 0.027, panel);
    const led = box(0.02, 0.02, 0.006, mat.ledRed, 0.07, -0.1, 0.027, panel);
    led.name = 'led';
    panel.position.set(o.x + L.panel.x, 1.45, o.z + L.panel.z + 0.04);
    runRoot.add(panel);
    ctx.interaction.register({
      id: 'nightpanel',
      object: panel,
      range: 2.2,
      name: 'Bedienteil der Alarmanlage',
      prompt: () => {
        const r = st().night.run;
        if (!r) return '–';
        if (r.alarm === 'ausgeloest') return 'ALARM – zu spät';
        if (r.alarm === 'aus') return 'Anlage ist aus';
        return st().night.buildings[r.buildingId].intel.alarmCode ? 'Code eingeben' : 'Überbrücken (Risiko)';
      },
      onInteract: () => {
        const r = disarmAlarm();
        notify(r.text, r.ok ? 'success' : 'error', 'Alarmanlage');
      },
    });
    // Kameras
    activeCameras(b).forEach((c, index) => {
      const head = new Group();
      head.userData.noBatch = true;
      head.position.set(o.x + c.x, 2.72, o.z + c.z);
      box(0.1, 0.08, 0.2, mat.white, 0, 0, 0.06, head, 0, 0.35);
      box(0.05, 0.05, 0.01, mat.dark, 0, -0.03, 0.165, head, 0, 0.35);
      box(0.015, 0.015, 0.005, mat.ledRed, 0.03, 0.02, 0.165, head, 0, 0.35);
      runRoot.add(head);
      let cone: Group | null = null;
      if (b.intel.cameras) {
        // Sichtfeld (nur wenn bekannt): schwache Fläche + Umriss, flach auf dem Boden
        const fov = (DETECTION.camFov * Math.PI) / 180;
        cone = new Group();
        cone.userData.noBatch = true;
        cone.add(new Mesh(new CircleGeometry(DETECTION.camRange, 20, -fov / 2, fov), mat.cone));
        const pts: Vector3[] = [new Vector3(0, 0, 0)];
        for (let k = 0; k <= 20; k++) {
          const a = -fov / 2 + (fov * k) / 20;
          pts.push(new Vector3(Math.cos(a) * DETECTION.camRange, Math.sin(a) * DETECTION.camRange, 0));
        }
        pts.push(new Vector3(0, 0, 0));
        cone.add(new Line(new BufferGeometry().setFromPoints(pts), mat.coneLine));
        cone.rotation.x = -Math.PI / 2;
        cone.position.set(o.x + c.x, 0.03, o.z + c.z);
        runRoot.add(cone);
      }
      cams.push({ head, cone, meter: 0, reported: false, index });
    });
    // Wache
    if (b.guard && guardActivity(b.guard, s.time.minute) !== 'frei') {
      const seed = hashString(b.guard.name + id);
      const look = { ...npcLook('polizist', seed), topColor: '#2c3138', top2: '#d4a72c', headwear: 'cap' as const, headwearColor: '#2c3138', glasses: 'keine' as const };
      const ch = createCharacter(look, seed);
      const holder = new Group();
      holder.add(ch.root);
      runRoot.add(holder);
      const sim = createGuardSim(L, Math.floor((s.time.minute / 7) % L.patrol.length));
      guard = { sim, ch, holder };
    }
  };

  function addLoot(d: BuildingDevice, o: { x: number; z: number }, L: (typeof NIGHT_LAYOUTS)[SiteTemplate]): void {
    const sp = L.spots[d.spot];
    if (!sp) return;
    const g = lootModel(d.lootType);
    g.position.set(o.x + sp.x, sp.y, o.z + sp.z);
    g.rotation.y = ((hashString(d.id) % 60) - 30) * (Math.PI / 180) * (sp.kind === 'tisch' ? 0.4 : 1);
    runRoot.add(g);
    lootMeshes.set(d.id, g);
    ctx.interaction.register({
      id: `nightloot:${d.id}`,
      object: g,
      range: 2.1,
      name: () => {
        const b = st().night.run ? st().night.buildings[st().night.run!.buildingId] : null;
        const known = b?.intel.equipment;
        return `${d.name}${known ? ` · ≈ ${formatMoney(lootValue(d))}` : ''}`;
      },
      prompt: () => `Einpacken (${LOOT[d.lootType].label}, ${d.weight.toLocaleString('de-DE')} kg, ${d.size} Pl.)`,
      onInteract: () => {
        const r = takeLoot(d.id);
        if (!r.ok) notify(r.text, 'warning', 'Tasche');
        else {
          noisePulse = Math.max(noisePulse, d.weight > 6 ? 0.5 : 0.15);
          notify(r.text, 'info', 'Eingepackt');
        }
      },
    });
  }

  // Ducken (nur während eines Einbruchs)
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyC' || e.repeat || !st().night.run || st().mode !== 'playing') return;
    crouch = !crouch;
  });

  // ---------------------------------------------------------------- HUD
  let hud: HTMLDivElement | null = null;
  const ensureHud = (): HTMLDivElement => {
    if (hud) return hud;
    hud = document.createElement('div');
    hud.className = 'night-hud hidden';
    (document.querySelector('.hud') ?? document.body).appendChild(hud);
    return hud;
  };
  let hudKey = '';
  const updateHud = (s: GameState) => {
    if (typeof document === 'undefined') return;
    const el = ensureHud();
    const r = s.night.run;
    const stars = s.night.wanted.level > 0.05 ? starText(s.night.wanted.level) : '';
    if (!r) {
      const key = `idle|${stars}|${s.mode}`;
      if (key === hudKey) return;
      hudKey = key;
      el.classList.toggle('hidden', !stars || s.mode !== 'playing');
      el.innerHTML = stars ? `<div class="nh-stars" title="Fahndungslevel">${stars}</div>` : '';
      return;
    }
    const b = s.night.buildings[r.buildingId];
    const use = bagUsage(r.bag);
    const cap = bagCapacity(s.night.business.tier);
    const t = abs(s);
    const police = r.policeAt !== null ? Math.max(0, r.policeAt - t) : null;
    const alarm = r.alarmDeadline !== null ? Math.max(0, r.alarmDeadline - t) : null;
    const mission = s.night.missions.find((m) => m.id === r.missionId && m.status === 'aktiv');
    const m = Math.round(meter * 100);
    const value = Math.round(r.bag.reduce((a, i) => a + lootValue(i), 0));
    const key = [r.buildingId, use.slots, use.weight, police, alarm, r.alarm, m, crouch, stars, mission?.progress, s.mode].join('|');
    if (key === hudKey) return;
    hudKey = key;
    el.classList.toggle('hidden', s.mode !== 'playing' && s.mode !== 'panel');
    el.innerHTML = `
      <div class="nh-title">EINBRUCH · ${b.name}${stars ? ` <span class="nh-stars">${stars}</span>` : ''}</div>
      ${alarm !== null ? `<div class="nh-warn">Alarmanlage piept – noch ${alarm} s bis zum Alarm (Bedienteil neben der Tür)</div>` : ''}
      ${police !== null ? `<div class="nh-alert">Polizei in ~${police} s – raus durch die Eingangstür!</div>` : r.alarm === 'ausgeloest' ? '<div class="nh-alert">ALARM</div>' : ''}
      <div class="nh-row"><span>Sicht</span><div class="nh-bar"><i style="width:${m}%;background:${m > 70 ? '#ff4d4d' : m > 35 ? '#ffb020' : '#5fd08a'}"></i></div></div>
      <div class="nh-row"><span>Tasche</span><b>${use.slots}/${cap.slots} Pl. · ${use.weight.toLocaleString('de-DE')}/${cap.weight} kg · ≈ ${formatMoney(value)}</b></div>
      ${mission ? `<div class="nh-row"><span>Auftrag</span><b>${objectiveText(mission.objective)}</b></div>` : ''}
      <div class="nh-help">${crouch ? '<b>geduckt</b> · ' : ''}C ducken · E einpacken · Shift rennen ist laut</div>`;
  };

  // ---------------------------------------------------------------- je Bild
  const local = { x: 0, z: 0 };
  ctx.updaters.push((dt: number, _el: number, p: Vector3) => {
    elapsed += dt;
    const s = st();
    const night = isNight(s.time.minute);
    // Tagesablauf: Innenräume der Kunden nachts dunkel (Notlicht), Ansprechpartner nicht da
    setDark(night && inSiteArea(p.z) && !inVanRoom(p.x, p.z));
    for (const tpl of Object.keys(SITE_ORIGIN) as SiteTemplate[]) {
      const g = ctx.scene.getObjectByName(`site-${tpl}`);
      if (!g || !g.visible) continue;
      const want = night ? 0.12 : 1;
      if (g.userData.nightLight !== want) {
        g.userData.nightLight = want;
        g.traverse((o) => {
          const l = o as PointLight;
          if (!l.isPointLight) return;
          if (l.userData.dayIntensity === undefined) l.userData.dayIntensity = l.intensity;
          l.intensity = l.userData.dayIntensity * want;
        });
        const person = g.getObjectByName('person');
        if (person) person.visible = !night;
      }
    }
    // Festnahme während eines Einbruchs: Polizeiwache, danach zurück zur Firma (beim Laden eines Spielstands nicht)
    if (s.night.wanted.arrests !== arrests) {
      const during = !!shownRun;
      arrests = s.night.wanted.arrests;
      if (during) {
      clearRun();
      leaving = false;
      st().setField({ at: 'office', vehicleId: s.field.vehicleId });
      bus.emit('player:teleport', { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw });
      }
    }
    const r = s.night.run;
    if (!r) {
      if (shownRun) clearRun();
      leaving = false;
      updateHud(s);
      return;
    }
    const key = `${r.buildingId}:${r.started}`;
    if (shownRun !== key) buildRun(r.buildingId);
    const b = s.night.buildings[r.buildingId];
    const L = NIGHT_LAYOUTS[b.kind];
    const o = SITE_ORIGIN[b.kind];
    local.x = p.x - o.x;
    local.z = p.z - o.z;
    // Geräte, die nicht mehr da sind (eingepackt), entfernen; abgelegte wieder zeigen
    for (const [id, g] of lootMeshes) {
      if (b.equipment.find((d) => d.id === id)?.taken) {
        ctx.interaction.unregister(`nightloot:${id}`);
        runRoot.remove(g);
        lootMeshes.delete(id);
      }
    }
    for (const d of b.equipment) if (!d.taken && !lootMeshes.has(d.id)) addLoot(d, o, L);
    // Gebäude verlassen?
    const inside = local.x > -0.6 && local.x < L.w + 0.6 && local.z > -0.4 && local.z < L.d + 0.6;
    if (!inside && !leaving) {
      leaving = true;
      const res = leaveBuilding();
      notify(res.text, 'success', 'Gebäude verlassen');
      updateHud(st());
      return;
    }
    // Bewegung: Ducken, Last
    player.eyeOffset += ((crouch ? -0.62 : 0) - player.eyeOffset) * Math.min(1, dt * 10);
    player.speedMultiplier = carrySpeed(r.bag, s.night.business.tier) * (crouch ? 0.5 : 1);
    const speed = player.horizontalSpeed;
    if (r.noise > lastNoise + 0.05) noisePulse = Math.max(noisePulse, r.noise - lastNoise);
    lastNoise = r.noise;
    const stepNoise = crouch ? 0 : speed > 4 ? 0.7 : speed > 0.5 ? 0.08 : 0;
    const noise = Math.max(stepNoise, noisePulse);
    noisePulse = Math.max(0, noisePulse - dt);
    meter = 0;
    // Kameras
    for (const c of cams) {
      const cam = L.cameras[c.index];
      const dir = cameraDir(cam, elapsed, c.index);
      c.head.rotation.y = Math.PI / 2 - (dir * Math.PI) / 180;
      if (c.cone) c.cone.rotation.z = (-dir * Math.PI) / 180;
      const str = cameraStrength(cam, elapsed, c.index, local.x, local.z, crouch);
      if (str > 0) c.meter = Math.min(1, c.meter + (str * dt) / DETECTION.fillSeconds);
      else c.meter = Math.max(0, c.meter - DETECTION.decay * dt);
      if (c.meter >= 1 && !c.reported) {
        c.reported = true;
        const res = reportDetection('kamera');
        if (res.ok) notify(res.text, 'error', 'Entdeckt');
      }
      if (!c.reported) meter = Math.max(meter, c.meter);
    }
    // Wache
    if (guard && b.guard) {
      const act = guardActivity(b.guard, s.time.minute);
      const res = stepGuard(guard.sim, L, Math.min(dt, 0.1), { x: local.x, z: local.z, crouch, noise }, b.guard.vigilance, act);
      const g = guard.sim;
      guard.holder.visible = act !== 'frei';
      guard.holder.position.set(o.x + g.x, 0, o.z + g.z);
      guard.holder.rotation.y = Math.PI / 2 - (g.dir * Math.PI) / 180;
      const moving = g.wait <= 0 && g.mode !== 'pause';
      guard.ch.anim.set(moving ? (g.mode === 'verfolgung' ? 'rennen' : 'gehen') : 'stehen', g.mode === 'verdacht' || g.wait > 0 ? 'umschauen' : null);
      guard.ch.anim.expression = g.mode === 'verfolgung' ? 'wuetend' : g.mode === 'verdacht' ? 'ueberrascht' : 'neutral';
      guard.ch.anim.update(dt);
      // Taschenlampe
      const rad = (g.dir * Math.PI) / 180;
      flash.intensity = act === 'frei' ? 0 : 18;
      flash.position.set(o.x + g.x + Math.cos(rad) * 0.3, 1.35, o.z + g.z + Math.sin(rad) * 0.3);
      flash.target.position.set(o.x + g.x + Math.cos(rad) * 5, 0.2, o.z + g.z + Math.sin(rad) * 5);
      flash.target.updateMatrixWorld();
      meter = Math.max(meter, g.suspicion);
      if (res.spotted) {
        const rr = reportDetection('wache');
        if (rr.ok) notify(rr.text, 'error', 'Entdeckt');
      }
      if (res.caught) reportDetection('gestellt');
    }
    // LED des Bedienteils blinkt bei Eingangsverzögerung
    const led = panel?.getObjectByName('led') as Mesh | undefined;
    if (led) led.visible = r.alarm === 'aus' ? false : r.alarmDeadline !== null ? Math.floor(elapsed * 4) % 2 === 0 : true;
    updateHud(st());
  });

  return {
    debug: () => ({ crouch, meter, loot: lootMeshes.size, guard: guard ? { x: guard.sim.x, z: guard.sim.z, dir: guard.sim.dir, mode: guard.sim.mode, suspicion: guard.sim.suspicion } : null, cameras: cams.length }),
    openPlan,
  };
}

