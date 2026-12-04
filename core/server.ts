// zuerst: Protokolldatei (ITCS_LOG_FILE, Release-Launcher)
import './logfile';
// G5c: DOM-Ersatz für die HTML-Ansichten im Kern (vor allen Oberflächenmodulen)
import './domInstall';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
// api.ts zuerst: installiert die Beobachter-Hüllen (src/net/hybrid.ts), bevor die Simulationskette sich anmeldet
import { apiNames, execute, registerCore } from './api';
import { gameStore } from '@/state/gameStore';
import { CUSTOMERS } from '@/data/customers';
import { RES_BENCHES, RES_HOUSES, RES_PLAYGROUNDS, RES_UNITS, RES_WINDOWS } from '@/data/residential';
import { entrySpot, pathBetween, personStateAt, residentsOf } from '@/systems/residents/residents';
import { ACTIVITY_LABEL, PROFILE_LABEL, hash01, musicOn, profileOf, roomLit, tvOn, unitStateAt } from '@/systems/residential/schedule';
import { skyAt } from '@/world/atmosphere';
import { INV_ITEMS } from '@/data/inventoryItems';
import { isNight, PHASE_LABEL, phaseAt } from '@/systems/night/time';
import { formatMoney } from '@/core/format';
import { DOOR_LABEL, WINDOW_LABEL, buildingLootValue, scoutBuilding } from '@/systems/night/buildings';
import { entryOptions, SECURITY_LABEL } from '@/systems/night/security';
import { breakInBlocked } from '@/systems/night/night';
import { objectiveText } from '@/systems/night/missions';
import { bagCapacity, bagUsage, carrySpeed, lootValue } from '@/systems/night/loot';
import { starText } from '@/systems/night/wanted';
import { restrictionReason } from '@/systems/night/wanted';
import { carryCapacity, isWorn, totalWeight } from '@/systems/inventory/inventory';
import { NOISE, AWARE_DECAY } from '@/systems/residential/noise';
import { homeBlocked, homeEntryOptions, windowTilted } from '@/systems/residential/burglary';
import { BASEMENT } from '@/data/underground';
import { capacity, level as ugLevel, monitorCount } from '@/systems/underground/model';
import { isClosed } from '@/systems/underground/risk';
import { employeeLook, figureForName, hashString, npcLook, visitorRole } from '@/data/characters';
import { bus, type GameEvents } from '@/core/events';
import * as osViews from './osViews';
import * as avatarView from './avatarView';
import { infoAction, officeInteract, onSpontaneousInfo, onSpontaneousOpen } from './officeInfo';
import { pcModelParts } from './pcModelView';
import { menuEvent, menuRender, panelClose, panelEvent, panelKey, panelOpen, panelPointer, panelView } from './uiBridge';
import { startSimulation } from '@/core/simulation';
import { acceptUpgrade, type WsConnection } from './ws';
import { StateTracker } from './sync';
import { clockInfo as makeClockInfo, startClock } from './clock';
import { convertSave, importFromFolder, loadSave, writeConnectionInfo, writeSave, type PlayerPose, type SaveFile } from './storage';

/**
 * SPIELKERN
 *
 * Führt den bestehenden Store und alle Spielsysteme unverändert aus und ist die einzige Datenquelle.
 * Godot und die Vite-Oberfläche verbinden sich als Clients über WebSocket (nur 127.0.0.1, mit Token).
 *
 * Nachrichten (JSON, Protokoll 1) – siehe ARCHITEKTUR_GODOT.md, Abschnitt 3:
 *   → hello {role, protocol, token}     ← welcome {protocol, rev, state, clock, player}
 *   ← patch {rev, changes, clock}       ← event {name, data}
 *   → call {id, fn, args, rand?, now?}  ← result {id, ok, value | error}   (nach einem Aufruf: erst patch, dann result)
 *   → clock {running}                   → pose {world?, position, rotation, pitch?, vehicleId}
 *   → resync                            ← snapshot {rev, state, clock, player}   (auch nach einem Spielstand-Import
 *                                                                                  und nach core.newGame)
 *   welcome/snapshot tragen zusätzlich flavor: 'dev' | 'release' (G5a: DEV-Konsole nur im DEV-Kern)
 * Schemas: shared/schemas/protocol.schema.json, Funktionsregister: core/api.ts
 */
export const PROTOCOL = 1;
/** Bestätigungswort für core.newGame */
export const NEW_GAME_CONFIRM = 'neues-spiel';
const PORT = Number(process.env.ITCS_PORT ?? 47811);
const HOST = '127.0.0.1';
const TOKEN = process.env.ITCS_TOKEN ?? randomBytes(16).toString('hex');
const AUTOSAVE_SECONDS = 120;

// ---------------------------------------------------------------- Spielstand
try {
  const imported = importFromFolder();
  if (imported) console.log(`[Kern] Spielstand übernommen aus ${imported.file}`);
} catch (err) {
  console.error(`[Kern] Import fehlgeschlagen: ${(err as Error).message}`);
}
const save = loadSave();
if (save) {
  gameStore.getState().hydrate(save.state);
  console.log(`[Kern] Spielstand geladen (Version ${save.version}, gespeichert ${new Date(save.savedAt).toLocaleString('de-DE')})`);
} else {
  gameStore.getState().newGame();
  console.log('[Kern] Kein Spielstand vorhanden – neues Spiel angelegt.');
}
let player: PlayerPose | null = save?.player ?? null;
gameStore.getState().setMode('playing');
startSimulation();

const persist = (reason: string) => {
  const p = writeSave(gameStore.getState().snapshot(), player);
  console.log(`[Kern] Gespeichert (${reason}): ${p}`);
};

// ---------------------------------------------------------------- Clients
interface Client {
  conn: WsConnection;
  role: 'godot' | 'ui' | 'test' | null;
  clockRunning: boolean;
}
const clients = new Set<Client>();
const send = (c: Client, msg: unknown) => c.conn.send(JSON.stringify(msg));
const broadcast = (msg: unknown, except: Client | null = null) => {
  const text = JSON.stringify(msg);
  for (const c of clients) if (c.role && c !== except) c.conn.send(text);
};
/** Client, dessen Aufruf gerade ausgeführt wird: Er hat die dabei entstehenden Meldungen schon selbst angezeigt */
let callingClient: Client | null = null;

// Kernfunktionen ergänzen; alle übrigen Funktionen stammen aus dem Register (core/api.ts)
registerCore('save', () => (persist('Befehl'), true));
/** Spielstand übernehmen (Version 1 aus der Web-Version oder Version 2) – Oberfläche im Client-Modus */
/** G12: Spielstand exportieren aus Godot (gleicher Inhalt wie /save/export der Oberfläche) */
registerCore('exportSave', () => ({ version: 2, savedAt: Date.now(), state: gameStore.getState().snapshot(), player }));
registerCore('importSave', (data: unknown) => {
  const d = convertSave(data);
  importSave(d);
  return { day: d.state.time.day, money: d.state.company.money };
});
/**
 * G5a: Neues Spiel aus dem Godot-Hauptmenü. Nur mit ausdrücklicher Bestätigung (Schutz vor versehentlichen Aufrufen);
 * der bisherige Stand wird vorher gespeichert und bleibt als Sicherung (slot-1.json.bak1 …) erhalten.
 */
registerCore('newGame', (confirm: unknown) => {
  if (confirm !== NEW_GAME_CONFIRM) throw new Error(`Neues Spiel nur mit Bestätigung („${NEW_GAME_CONFIRM}“)`);
  persist('vor neuem Spiel');
  gameStore.getState().newGame();
  gameStore.getState().setMode('playing');
  player = null;
  persist('Neues Spiel');
  resetAndBroadcast();
  const s = gameStore.getState();
  return { day: s.time.day, money: s.company.money };
});
/**
 * G5a: Spieltempo aus den Godot-Einstellungen. Die übrigen Einstellungen gehören (wie im Hauptspiel) nicht zum
 * Spielstand und liegen je PC beim Client; das Tempo braucht aber die Uhr des Kerns (clockInfo.timeScale).
 */
registerCore('setTimeScale', (value: unknown) => {
  if (value !== 1 && value !== 2 && value !== 4) throw new Error('Spieltempo nur 1, 2 oder 4');
  gameStore.getState().updateSettings({ timeScale: value });
  return value;
});
/**
 * G8: Aussehen der Figuren mit Spielzustand – Personal (employeeLook) und Besucher am Empfang (npcLook mit Rolle aus
 * Anliegen/Kontakt, wie src/world/rooms/visitors.ts). Godot fragt ab, sobald sich Personal oder Besucher ändern.
 */
registerCore('looks', () => {
  const s = gameStore.getState();
  const employees = Object.fromEntries(s.company.employees.map((e) => [e.id, employeeLook(e)]));
  const visitors = Object.fromEntries(
    s.visitors.list.map((v) => {
      const contact = CUSTOMERS.find((c) => c.id === v.customerId)?.contact ?? '';
      const seed = hashString(v.customerId + v.id);
      return [v.id, npcLook(visitorRole(v, contact), seed, { figure: figureForName(contact) })];
    }),
  );
  return { employees, visitors };
});
/**
 * G9: Licht der Wohnsiedlung zur aktuellen Spielminute (wie refreshLights/applyInterior in residential.ts):
 * Fenster an/aus und Fernsehlicht als Zeichenketten ('0'/'1' je Fenster in RES_WINDOWS), je Wohnung die Tätigkeit
 * (Bildschirme) und die beleuchteten Raumarten. Godot fragt einmal je Spielminute ab.
 */
registerCore('residentialLights', () => {
  const s = gameStore.getState();
  const a = (s.time.day - 1) * 1440 + s.time.minute;
  const night = skyAt(s.time.minute).night;
  const dark = night > 0.35 || s.time.minute < 7 * 60 || s.time.minute > 19 * 60 + 30;
  const units = new Map(RES_HOUSES.flatMap((h) => h.units.map((u) => [u.id, u] as const)));
  let lit = '';
  let tv = '';
  RES_WINDOWS.forEach((w, i) => {
    let on = false;
    let t = false;
    if (w.unit) {
      const u = units.get(w.unit)!;
      on = roomLit(u, w.room, a, dark);
      t = on && w.room === 'wohnen' && tvOn(u, a);
    } else on = dark && s.time.minute > 17 * 60 && hash01(Math.floor(a / 4), i) < 0.22;
    lit += on ? '1' : '0';
    tv += t ? '1' : '0';
  });
  const unitState: Record<string, { act: string; lit: string[]; music?: true }> = {};
  for (const [id, u] of units) {
    const st = unitStateAt(u, a);
    unitState[id] = { act: st.activity, lit: (['wohnen', 'kueche', 'schlafen', 'buero', 'bad', 'flur', 'abstell'] as const).filter((k) => roomLit(u, k, a, dark)) };
    // G10: Musik aus der Wohnung (Geräuschpegel in Godot)
    if (musicOn(u, a)) unitState[id].music = true;
  }
  // G9d: Einbruch planen möglich (nachts, ohne Fahndungssperre, kein laufender Einbruch) und gekippte Fenster
  const canPlan = isNight(s.time.minute) && !restrictionReason(s) && !s.homes.run && !s.night.run;
  const tilted = canPlan ? [...units.keys()].filter((id) => windowTilted(id, s.time.day, s.time.minute)) : [];
  return { minute: a, dark, night, lit, tv, units: unitState, canPlan, tilted, run: s.homes.run, arrests: s.homes.stats.arrests };
});
/** G9: Klingelschild lesen bzw. klingeln an einem Haus der Siedlung (Texte wie openPlate/ring in residential.ts) */
registerCore('residentialDoor', (houseId: unknown, action: unknown) => {
  const h = RES_HOUSES.find((x) => x.id === houseId);
  if (!h) throw new Error('Unbekanntes Haus');
  const s = gameStore.getState();
  const a = (s.time.day - 1) * 1440 + s.time.minute;
  const title = `${h.street} ${h.number}`;
  if (action === 'plate') {
    const typeLabel = h.type === 'efh' ? 'Einfamilienhaus' : h.type === 'reihenhaus' ? 'Reihenhaus' : `Mehrfamilienhaus · ${h.units.length} Wohnungen`;
    return { title, subtitle: typeLabel, names: h.units.map((u) => ({ label: u.label, name: u.name })) };
  }
  const units = h.type === 'mfh' ? [h.units[Math.floor(hash01(a, h.number) * h.units.length)]] : h.units;
  for (const u of units) {
    const st = unitStateAt(u, a);
    if (!st.home) continue;
    const late = s.time.minute >= 22 * 60 || s.time.minute < 6 * 60;
    if (st.asleep) return { title, text: late ? `Bei ${u.name} bleibt es still – alle schlafen. Kurz darauf geht im Flur das Licht an und wieder aus.` : `Bei ${u.name} öffnet niemand.` };
    const p = profileOf(u);
    return {
      title,
      text: late
        ? `„Wer klingelt denn um diese Uhrzeit?“ – ${u.name} (${PROFILE_LABEL[p.kind]}) ${ACTIVITY_LABEL[st.activity]} und ist nicht begeistert.`
        : `„Ja bitte?“ – ${u.name} (${PROFILE_LABEL[p.kind]}) ${ACTIVITY_LABEL[st.activity]}. „Nein danke, wir kaufen nichts.“`,
    };
  }
  return { title, text: 'Es öffnet niemand – anscheinend ist keiner zu Hause.' };
});
/**
 * G9b: Bewohner der geladenen Häuser (wie sync in world/rooms/residents.ts): je Person Aussehen, Zustand und Platz
 * (Haus-lokal u/v, Geschoss, Pose, Blickrichtung, Oberkörper-Aktion) oder „nicht zu Hause“; Eingangsplätze der
 * Wohnungen; Spielplätze (nachmittags Kinder aus Familien, die zu Hause sind, ein Elternteil auf der Bank).
 */
registerCore('residents', (houseIds: unknown) => {
  const s = gameStore.getState();
  const a = (s.time.day - 1) * 1440 + s.time.minute;
  const ids = Array.isArray(houseIds) ? houseIds.map(String) : [];
  const lookOf = (r: ReturnType<typeof residentsOf>[number]) => {
    const look = npcLook(r.role, r.seed, { figure: r.figure });
    if (r.kind === 'kind') look.height = Math.min(look.height, 0.72 + hash01(r.seed, 9) * 0.12);
    return look;
  };
  const people: unknown[] = [];
  const entries: Record<string, unknown> = {};
  for (const id of ids) {
    const h = RES_HOUSES.find((x) => x.id === id);
    if (!h) continue;
    for (const u of h.units) {
      entries[u.id] = entrySpot(h, u.id);
      for (const r of residentsOf(u.id)) {
        const st = personStateAt(r, a);
        people.push({ id: r.id, house: h.id, unit: u.id, kind: r.kind, name: `${r.first} ${r.last}`, seed: r.seed, look: lookOf(r), label: st.label, activity: st.activity, spot: st.spot });
      }
    }
  }
  const m = s.time.minute;
  const open = m >= 14 * 60 && m < 19 * 60 && skyAt(m).night < 0.3;
  const playgrounds = RES_PLAYGROUNDS.map((pg, bi) => {
    const families = RES_UNITS.filter((u) => u.house.includes(`b${bi + 1}_3`) && profileOf(u).kind === 'familie' && unitStateAt(u, a).home);
    const n = open ? Math.min(3, families.length) : 0;
    const kids = families.slice(0, n).map((u) => {
      const seed = (u.seed + 31) >>> 0;
      const look = npcLook('jugendlicher', seed);
      look.height = 0.7 + hash01(seed, 1) * 0.12;
      return { seed, look };
    });
    const pseed = n > 0 ? (families[0].seed + 77) >>> 0 : 0;
    return { rect: pg, kids, parent: n > 0 ? { seed: pseed, look: npcLook(hash01(pseed, 2) < 0.5 ? 'passantin' : 'passant', pseed), bench: RES_BENCHES[bi * 2] } : null };
  });
  return { minute: a, dark: skyAt(m).night > 0.35, people, entries, playgrounds };
});
/** G9b: Weg durch ein Haus (Innentüren, Treppe) – Wegpunkte ohne Startpunkt, wie pathBetween */
registerCore('residentPath', (houseId: unknown, from: unknown, to: unknown) => {
  const h = RES_HOUSES.find((x) => x.id === houseId);
  if (!h) throw new Error('Unbekanntes Haus');
  return pathBetween(h, from as { room: string; u: number; v: number }, to as { room: string; u: number; v: number });
});
/**
 * G9c: Zustand des Kellers für Godot (wie sync in world/rooms/basement.ts): Besitz, Versiegelung, Alarm, Ausbaustufen,
 * Monitore, Lagerbestand (Art, gestohlen), Gegenstand auf der Arbeitsbank, Pakete, Wallet, Zugangstexte der Tür.
 */
registerCore('keller', () => {
  const s = gameStore.getState();
  const u = s.underground;
  const closed = u.owned && isClosed(u, s.time.day);
  const onBench = u.stock.find((x) => x.id === u.benchItem);
  return {
    owned: u.owned,
    closed,
    closedUntil: u.risk.closedUntil,
    alarm: u.owned && (!!u.risk.investigation || closed),
    buyable: s.company.level >= BASEMENT.level,
    price: BASEMENT.price,
    monitors: monitorCount(u),
    rig: ugLevel(u, 'rig'),
    security: ugLevel(u, 'security'),
    bench: ugLevel(u, 'bench'),
    storage: ugLevel(u, 'storage'),
    capacity: capacity(u),
    stock: u.stock.map((x) => ({ id: x.id, kind: x.kind, stolen: !!x.stolen })),
    benchItem: onBench ? { id: onBench.id, kind: onBench.kind, display: onBench.defects.includes('display') } : null,
    parcels: u.parcels.map((p) => ({ id: p.id, orderNumber: p.orderNumber, count: p.items.length, spot: p.spot, items: p.items.map((i) => i.name), loc: s.items[p.id] ?? null })),
    wallet: u.wallet,
  };
});
/**
 * G9d: Einbruch planen (wie openPlan in world/rooms/homeBreakIn.ts) – Bewohner, Beobachtung, Ausrüstung, Notizbuch,
 * Zugänge mit Chance/Lärm/Werkzeug, Sperrgrund. `where`: vorn | hinten | fenster; `unitId` optional (Mehrfamilienhaus).
 */
registerCore('homePlan', (houseId: unknown, where: unknown, unitId: unknown) => {
  const s = gameStore.getState();
  const h = RES_HOUSES.find((x) => x.id === houseId);
  if (!h) throw new Error('Unbekanntes Haus');
  const unit = h.units.find((u) => u.id === unitId) ?? h.units[0];
  const a = (s.time.day - 1) * 1440 + s.time.minute;
  const dark = skyAt(s.time.minute).night > 0.35 || s.time.minute < 7 * 60 || s.time.minute > 19 * 60 + 30;
  const lit = h.rooms.filter((r) => r.unit === unit.id && roomLit(unit, r.kind, a, dark));
  const observation = lit.length ? `Licht: ${[...new Set(lit.map((r) => r.label))].join(', ')}${tvOn(unit, a) ? ' – der Fernseher flackert' : ''}.` : 'Alle Fenster der Wohnung sind dunkel.';
  const here = (id: string) => (where === 'fenster' ? id === 'fenster' : where === 'vorn' ? id === 'haustuer' || id === 'schluessel' : id === 'hintertuer');
  const options = homeEntryOptions(unit.id, s).map((o) => ({ ...o, toolName: o.tool ? INV_ITEMS[o.tool]?.name ?? o.tool : '', here: here(o.id), pins: o.id === 'fenster' ? 3 : o.id === 'haustuer' ? (h.type === 'mfh' ? 6 : 5) : 4 }));
  const free = Math.max(0, carryCapacity(s.playerInv) - totalWeight(s.playerInv));
  const prof = profileOf(unit);
  return {
    title: `${h.street} ${h.number}`,
    units: h.units.map((u) => ({ id: u.id, label: u.label, name: u.name })),
    unit: { id: unit.id, label: unit.label, name: unit.name, persons: residentsOf(unit.id).length, family: prof.kind === 'familie', alert: prof.alert },
    blocked: homeBlocked(s, unit.id),
    observation,
    gear: {
      gloves: isWorn('handschuhe', s.playerInv),
      quietShoes: isWorn('leise-schuhe', s.playerInv),
      lamp: s.playerInv.items.some((e) => e.def === 'taschenlampe' || e.def === 'kopflampe'),
      lampOn: !!s.playerInv.lightOn,
      freeKg: Math.round(free * 10) / 10,
    },
    notes: s.homes.notes.filter((n) => n.house === h.id).slice(0, 4).map((n) => `Tag ${n.day}, ${String(Math.floor(n.minute / 60)).padStart(2, '0')}:${String(n.minute % 60).padStart(2, '0')}: ${n.text}`),
    options,
  };
});
/** G9d: Regeln für Geräusche und Bewohner (Godot rechnet Hören/Sehen je Bild selbst, wie homeBreakIn.ts) */
registerCore('homeRules', () => ({ noise: NOISE, awareDecay: AWARE_DECAY }));
/**
 * G9e: Kundengebäude nachts bzw. tagsüber (wie openPlan in world/rooms/nightOps.ts): tagsüber wird erkundet
 * (scoutBuilding), nachts zeigt das Fenster, was man sieht und weiß, und die Einstiegswege mit Chance und Lärm.
 */
registerCore('nightPlan', (id: unknown) => {
  const bid = String(id);
  let s = gameStore.getState();
  if (!s.night.buildings[bid]) throw new Error('Unbekanntes Gebäude');
  const night = isNight(s.time.minute);
  if (!night) {
    const err = scoutBuilding(bid);
    if (err) return { error: err };
    s = gameStore.getState();
  }
  const b = s.night.buildings[bid];
  const i = b.intel;
  const rows = [
    { label: 'Gebäudetyp', value: `${b.kind === 'buero' ? 'Büro' : b.kind === 'laden' ? 'Ladengeschäft' : b.kind === 'lager' ? 'Lagerhalle' : 'Firmensitz'} · Sicherheit ${SECURITY_LABEL[b.security]} (${b.security}/5)${b.alertUntil >= s.time.day ? ' · erhöhte Wachsamkeit' : ''}`, status: b.security >= 4 ? 'error' : b.security >= 3 ? 'warn' : 'ok' },
    { label: 'Tür', value: DOOR_LABEL[b.door], status: b.door === 'offen' || b.door === 'geschlossen' ? 'ok' : 'muted' },
    ...b.windows.map((w, k) => ({ label: `Fenster ${k + 1}`, value: WINDOW_LABEL[w], status: w === 'offen' ? 'ok' : w === 'gekippt' ? 'warn' : 'muted' })),
    { label: 'Wache', value: night ? (b.guard?.onDuty ? 'Taschenlampenlicht hinter den Scheiben' : 'kein Licht zu sehen') : i.guard && b.guard ? `${b.guard.company} (nachts)` : 'unbekannt', status: night && b.guard?.onDuty ? 'error' : 'muted' },
    { label: 'Alarmanlage', value: i.alarmCode ? `Code bekannt: ${b.alarmCode}` : b.baseSecurity >= 2 || b.breakIns ? 'Bewegungsmelder am Eingang sichtbar' : 'keine erkennbar', status: i.alarmCode ? 'ok' : 'warn' },
    { label: 'Kameras', value: i.cameras ? `${b.cameras} Stück (Blickwinkel bekannt)` : b.cameras ? 'mindestens eine Kamera am Eingang' : 'keine gesehen', status: b.cameras ? 'warn' : 'ok' },
    { label: 'Ausstattung', value: i.equipment ? `${b.equipment.filter((d) => !d.taken).length} Geräte · ≈ ${formatMoney(buildingLootValue(b))}` : 'unbekannt (Auftrag dort erledigen oder tagsüber hineinschauen)', status: 'muted' },
  ];
  const mission = s.night.missions.find((m) => m.status === 'aktiv' && m.buildingId === bid);
  const blocked = night ? breakInBlocked(s, bid) : null;
  return {
    title: b.name,
    subtitle: `${PHASE_LABEL[phaseAt(s.time.minute)]} · ${String(Math.floor(s.time.minute / 60)).padStart(2, '0')}:${String(s.time.minute % 60).padStart(2, '0')}${night ? '' : ' · Erkundung notiert'}`,
    night,
    rows,
    mission: mission ? { client: mission.client, text: objectiveText(mission.objective) } : null,
    notes: i.notes.slice(0, 4),
    blocked,
    options: night && !blocked ? entryOptions(b, i.alarmCode).filter((o) => !o.blocked) : [],
  };
});
/** G9e: Tasche während eines Nachteinbruchs (Plätze, Gewicht, Wert, Tempo mit Last) und Fahndungssterne */
registerCore('nightBag', () => {
  const s = gameStore.getState();
  const r = s.night.run;
  const cap = bagCapacity(s.night.business.tier);
  const use = r ? bagUsage(r.bag) : { slots: 0, weight: 0 };
  return {
    slots: use.slots,
    weight: use.weight,
    capSlots: cap.slots,
    capWeight: cap.weight,
    value: r ? Math.round(r.bag.reduce((a, i) => a + lootValue(i), 0)) : 0,
    speed: r ? carrySpeed(r.bag, s.night.business.tier) : 1,
    stars: s.night.wanted.level > 0.05 ? starText(s.night.wanted.level) : '',
  };
});
// G5b: NexOS-Apps des Arbeitsplatz-PCs (Ansichtsmodelle, siehe core/osViews.ts)
// G12: Bedienpunkte im Büro (Info-Fenster mit Schaltflächen im Kern, siehe core/officeInfo.ts)
registerCore('officeInteract', officeInteract);
registerCore('infoAction', infoAction);
// G12: 3D-Modell des PCs im Aufbau (Montageplatz, Vorschau) – siehe core/pcModelView.ts
registerCore('pcModel', (bench: unknown) => pcModelParts(bench === 'ext' ? 'ext' : 'main'));
registerCore('osDesktop', osViews.osDesktop);
registerCore('osLogin', osViews.osLogin);
registerCore('osMail', osViews.osMail);
registerCore('osTickets', osViews.osTickets);
registerCore('osRemote', osViews.osRemote);
registerCore('osRemoteConnect', osViews.osRemoteConnect);
registerCore('osRemoteRun', osViews.osRemoteRun);
registerCore('osTerminal', osViews.osTerminal);
registerCore('osCompany', osViews.osCompany);
registerCore('osKnowledge', osViews.osKnowledge);
registerCore('osServers', osViews.osServers);
registerCore('osData', osViews.osData);
// G5c: Firmenmenü über die Brücke (HTML-Ansichten im Kern → Blöcke für Godot)
registerCore('menuRender', menuRender);
registerCore('menuEvent', menuEvent);
// G5d: Werkzeugfenster (Server-Manager …) über dieselbe Brücke
registerCore('panelOpen', panelOpen);
registerCore('panelView', panelView);
registerCore('panelEvent', panelEvent);
registerCore('panelClose', panelClose);
registerCore('panelKey', panelKey);
registerCore('panelPointer', panelPointer);
// G5e: Charakter-Editor (Optionen und Regeln aus dem Kern, Vorschau in Godot)
registerCore('avatarEditor', avatarView.avatarEditor);
registerCore('avatarSet', avatarView.avatarSet);
registerCore('avatarStep', avatarView.avatarStep);
registerCore('avatarRandom', avatarView.avatarRandom);
registerCore('avatarDefault', avatarView.avatarDefault);

/**
 * G4b: Lieferkiste (gekaufte Anbau-Einrichtung) in Godot abgestellt – Lage merken wie das Item-System des
 * Hauptspiels (items[id] = world). Nur für Kisten, die noch nicht aufgestellt sind.
 */
registerCore('placeCrate', (id: unknown, x: unknown, y: unknown, z: unknown, ry: unknown) => {
  const s = gameStore.getState();
  const f = s.expansion.furniture.find((k) => k.id === id && !k.slot);
  if (!f) throw new Error('Unbekannte oder bereits aufgestellte Kiste');
  const num = (v: unknown): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error('Ungültige Lage');
    return n;
  };
  s.setItemLocation(f.id, { loc: 'world', x: num(x), y: num(y), z: num(z), ry: num(ry) });
  return true;
});
// Entwicklerfunktionen: nur im DEV-Kern (Build) UND mit ITCS_BUILD=dev gestartet (Laufzeit) – siehe core/devapi.ts.
// Im Release-Build ist __ITCS_DEV__ false: Zweig und Modul sind im gebauten server.js nicht enthalten.
export const FLAVOR: 'dev' | 'release' = __ITCS_DEV__ && process.env.ITCS_BUILD === 'dev' ? 'dev' : 'release';
if (__ITCS_DEV__) {
  if (process.env.ITCS_BUILD === 'dev') await import('./devapi');
  else console.log('[Kern] DEV-Build ohne ITCS_BUILD=dev gestartet – Entwicklerfunktionen bleiben gesperrt.');
}
console.log(`[Kern] ${apiNames().length} Funktionen freigegeben (Variante ${FLAVOR})`);

// Zustandsänderungen gebündelt als Patch verteilen (max. 20×/s)
const tracker = new StateTracker();
tracker.reset(gameStore.getState().snapshot());
let patchTimer: ReturnType<typeof setTimeout> | null = null;
function flushPatch(): void {
  if (patchTimer) clearTimeout(patchTimer);
  patchTimer = null;
  const changes = tracker.diff(gameStore.getState().snapshot());
  const clock = clockInfo();
  const clockJson = JSON.stringify(clock);
  // G11: Patches tragen nur geänderte Teilbereiche – eine geänderte Uhr (z. B. Spieltempo) wird trotzdem gemeldet
  if (Object.keys(changes).length || clockJson !== lastClockJson) broadcast({ type: 'patch', rev: tracker.rev, changes, clock });
  lastClockJson = clockJson;
}
let lastClockJson = '';
gameStore.subscribe(() => {
  if (!patchTimer) patchTimer = setTimeout(flushPatch, 50);
});
/** Vollständigen Zustand senden (Neuabgleich, nach Import) */
const snapshotMsg = () => ({ type: 'snapshot', rev: tracker.rev, state: gameStore.getState().snapshot(), clock: clockInfo(), player, flavor: FLAVOR });

/** Nach einem Austausch des ganzen Spielstands: Patch-Verfolgung neu aufsetzen, alle Clients erhalten den Stand */
function resetAndBroadcast(): void {
  if (patchTimer) clearTimeout(patchTimer);
  patchTimer = null;
  tracker.reset(gameStore.getState().snapshot());
  broadcast(snapshotMsg());
}

/** Spielstand übernehmen (POST /save/import): ersetzt den laufenden Stand, der alte bleibt als Sicherung erhalten */
function importSave(data: SaveFile): void {
  persist('vor Import');
  gameStore.getState().hydrate(data.state);
  gameStore.getState().setMode('playing');
  player = data.player;
  persist('Import');
  resetAndBroadcast();
}
// Spielereignisse (Meldungen, Sounds …) an alle Clients
for (const name of ['notify', 'sound', 'room:changed'] as (keyof GameEvents)[]) bus.on(name, (data) => broadcast({ type: 'event', name, data }, callingClient));
// Info-Fenster, die der Kern von sich aus öffnet (nicht als Antwort auf officeInteract/infoAction)
onSpontaneousInfo((data) => broadcast({ type: 'event', name: 'info', data }, callingClient));
onSpontaneousOpen((data) => broadcast({ type: 'event', name: 'open', data }, callingClient));

function handleMessage(c: Client, text: string): void {
  let msg: { type?: string; [k: string]: unknown };
  try {
    msg = JSON.parse(text);
  } catch {
    return send(c, { type: 'error', error: 'Ungültiges JSON' });
  }
  if (!c.role) {
    if (msg.type !== 'hello' || msg.token !== TOKEN) {
      send(c, { type: 'error', error: 'Anmeldung fehlgeschlagen (Token)' });
      return c.conn.close(4001, 'token');
    }
    if (msg.protocol !== PROTOCOL) {
      send(c, { type: 'error', error: `Protokollversion ${String(msg.protocol)} wird nicht unterstützt (Kern: ${PROTOCOL})` });
      return c.conn.close(4002, 'protocol');
    }
    c.role = msg.role === 'godot' || msg.role === 'ui' ? msg.role : 'test';
    console.log(`[Kern] Client angemeldet: ${c.role}`);
    if (c.role === 'ui' || c.role === 'godot') uiConnected();
    return send(c, { type: 'welcome', protocol: PROTOCOL, rev: tracker.rev, state: gameStore.getState().snapshot(), clock: clockInfo(), player, flavor: FLAVOR });
  }
  switch (msg.type) {
    case 'call': {
      const id = msg.id;
      let result: { type: 'result'; id: unknown; ok: boolean; value?: unknown; error?: string };
      callingClient = c.role === 'ui' ? c : null;
      try {
        const value = execute({ fn: String(msg.fn), args: msg.args as unknown[], rand: msg.rand, now: msg.now });
        if (value instanceof Promise) {
          callingClient = null;
          void value.then(
            (v) => {
              flushPatch();
              send(c, { type: 'result', id, ok: true, value: v });
            },
            (err) => send(c, { type: 'result', id, ok: false, error: (err as Error).message }),
          );
          return;
        }
        result = { type: 'result', id, ok: true, value };
      } catch (err) {
        result = { type: 'result', id, ok: false, error: (err as Error).message };
      } finally {
        callingClient = null;
      }
      // Änderungen sofort verteilen – der Aufrufer erhält den Patch vor dem Ergebnis (Abgleich im Client-Modus)
      flushPatch();
      return send(c, result);
    }
    case 'resync':
      return send(c, snapshotMsg());
    case 'clock':
      c.clockRunning = msg.running === true;
      return;
    case 'pose': {
      const pos = msg.position;
      if (!Array.isArray(pos) || pos.length !== 3 || !pos.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
      const world = msg.world === 'web' ? 'web' : 'godot';
      player = { world, position: pos as [number, number, number], rotation: Number(msg.rotation ?? 0) || 0, vehicleId: (msg.vehicleId as string) ?? null };
      if (world === 'web') player.pitch = Number(msg.pitch ?? 0) || 0;
      return;
    }
  }
}

// ---------------------------------------------------------------- Spieluhr
// Läuft, solange ein Client (Godot oder die Oberfläche im Client-Modus) meldet, dass gespielt wird.
const running = () => [...clients].some((c) => c.role !== null && c.clockRunning);
const clockInfo = () => makeClockInfo(running());
startClock({ isRunning: running, autosaveSeconds: AUTOSAVE_SECONDS, onAutosave: () => persist('automatisch') });

// ---------------------------------------------------------------- HTTP + WebSocket
const authorized = (req: IncomingMessage) => {
  const url = new URL(req.url ?? '/', `http://${HOST}`);
  return url.searchParams.get('token') === TOKEN || req.headers.authorization === `Bearer ${TOKEN}`;
};
const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}`);
  if (url.pathname === '/health') return json(res, 200, { ok: true, protocol: PROTOCOL, flavor: FLAVOR, pid: process.pid, clients: clients.size, ui_clients: uiCount(), clock: clockInfo(), ui: !!UI_DIR });
  if (url.pathname === '/shutdown' && req.method === 'POST') {
    // Launcher (Phase 11): sauber beenden – speichern, dann Prozess beenden
    if (!authorized(req)) return json(res, 401, { error: 'Token fehlt' });
    json(res, 200, { ok: true });
    setTimeout(shutdown, 50);
    return;
  }
  if (url.pathname === '/save/export') {
    if (!authorized(req)) return json(res, 401, { error: 'Token fehlt' });
    return json(res, 200, { version: 2, savedAt: Date.now(), state: gameStore.getState().snapshot(), player });
  }
  if (url.pathname === '/save/import' && req.method === 'POST') {
    if (!authorized(req)) return json(res, 401, { error: 'Token fehlt' });
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (d: Buffer) => {
      size += d.length;
      if (size > 50 * 1024 * 1024) req.destroy();
      else chunks.push(d);
    });
    req.on('end', () => {
      try {
        const data = convertSave(JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')));
        importSave(data);
        console.log(`[Kern] Spielstand importiert (Tag ${data.state.time.day}, Kapital ${data.state.company.money})`);
        json(res, 200, { ok: true, day: data.state.time.day, money: data.state.company.money });
      } catch (err) {
        json(res, 400, { ok: false, error: (err as Error).message });
      }
    });
    return;
  }
  if (UI_DIR && (req.method === 'GET' || req.method === 'HEAD') && serveUi(url.pathname, req, res)) return;
  json(res, 404, { error: 'Nicht gefunden' });
});

// ---------------------------------------------------------------- Oberfläche (Release, Phase 11)
// Mit ITCS_UI_DIR liefert der Kern die gebaute Vite-Oberfläche selbst aus (nur 127.0.0.1) – kein Vite-Server nötig.
// Aufruf: http://127.0.0.1:PORT/?core=PORT#token=TOKEN (Token im Fragment, wird nie an den Server gesendet).
const UI_DIR = process.env.ITCS_UI_DIR ? resolve(process.env.ITCS_UI_DIR) : '';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8',
};
function serveUi(pathname: string, req: IncomingMessage, res: ServerResponse): boolean {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = resolve(UI_DIR, '.' + rel);
  // Pfad muss innerhalb des Oberflächen-Ordners bleiben (kein ../)
  if (file !== UI_DIR && !file.startsWith(UI_DIR + sep)) return false;
  let st;
  try {
    st = statSync(file);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  const immutable = rel.startsWith('/assets/');
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': st.size,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
  return true;
}
server.on('upgrade', (req, socket) => {
  if (new URL(req.url ?? '/', `http://${HOST}`).pathname !== '/ws') return socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
  const client: Client = { conn: null as unknown as WsConnection, role: null, clockRunning: false };
  const conn = acceptUpgrade(req, socket, {
    onMessage: (_c, text) => handleMessage(client, text),
    onClose: () => {
      clients.delete(client);
      if (client.role) console.log(`[Kern] Client getrennt: ${client.role}`);
      if (client.role === 'ui' || client.role === 'godot') uiDisconnected();
    },
  });
  if (!conn) return;
  client.conn = conn;
  clients.add(client);
});
server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `[Kern] Port ${PORT} ist belegt – läuft der Kern schon?` : err);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const info = writeConnectionInfo({ port: PORT, token: TOKEN, pid: process.pid });
  console.log(`[Kern] Bereit auf ws://${HOST}:${PORT}/ws · Verbindungsdaten: ${info}`);
  if (UI_DIR) console.log(`[Kern] Oberfläche: http://${HOST}:${PORT}/?core=${PORT}#token=${TOKEN}`);
  else console.log(`[Kern] Oberfläche im Client-Modus (npm run dev): http://localhost:5173/?core=${PORT}#token=${TOKEN}`);
});

const shutdown = () => {
  persist('Beenden');
  process.exit(0);
};

// ---------------------------------------------------------------- Eine Anwendung (Außenwelt A7)
// Im Release ist das Spielfenster (seit G12 die Godot-Welt, Rückfall: Oberfläche im Browserfenster) die einzige Anwendung. Mit ITCS_EXIT_WITH_UI=1
// (setzt der Launcher) beendet sich der Kern, sobald das Fenster geschlossen ist: Ist nach dem Trennen der letzten
// Oberfläche innerhalb von ITCS_UI_GRACE_MS (Standard 8 s – genug für „Neu laden“) keine wieder verbunden, wird
// gespeichert und beendet. Meldet sich gar keine Oberfläche an (Fenster nicht geöffnet), endet der Kern nach
// ITCS_UI_WAIT_MS (Standard 5 min), damit kein unsichtbarer Prozess zurückbleibt. Ohne die Variable (Entwicklung,
// Tests, npm run core) läuft der Kern wie bisher weiter.
const EXIT_WITH_UI = process.env.ITCS_EXIT_WITH_UI === '1';
const UI_GRACE_MS = Number(process.env.ITCS_UI_GRACE_MS ?? 8000) || 8000;
const UI_WAIT_MS = Number(process.env.ITCS_UI_WAIT_MS ?? 300000) || 300000;
let uiTimer: ReturnType<typeof setTimeout> | null = null;
// G12: Spielfenster ist die Godot-Welt (role godot) oder – als Rückfall – die Oberfläche im Browserfenster (role ui)
const uiCount = () => [...clients].filter((c) => c.role === 'ui' || c.role === 'godot').length;
function armUiTimer(ms: number, reason: string): void {
  if (uiTimer) clearTimeout(uiTimer);
  uiTimer = setTimeout(() => {
    uiTimer = null;
    if (uiCount() > 0) return;
    console.log(`[Kern] ${reason} – Spiel wird beendet.`);
    shutdown();
  }, ms);
}
function uiConnected(): void {
  if (uiTimer) clearTimeout(uiTimer);
  uiTimer = null;
}
function uiDisconnected(): void {
  if (EXIT_WITH_UI && uiCount() === 0) armUiTimer(UI_GRACE_MS, 'Spielfenster geschlossen');
}
if (EXIT_WITH_UI) armUiTimer(UI_WAIT_MS, 'Kein Spielfenster verbunden');
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
