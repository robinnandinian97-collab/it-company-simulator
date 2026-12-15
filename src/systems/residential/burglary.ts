import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney } from '@/core/format';
import { RES_HOUSE_BY_ID, RES_UNITS, type ResHouse } from '@/data/residential';
import { INV_ITEMS } from '@/data/inventoryItems';
import { WANTED } from '@/data/night';
import type { HomeEntry, HomeRun } from '@/types/homes';
import { isNight } from '@/systems/night/time';
import { addStreetRep, addWanted, arrestFine, restrictionReason, wantedRecord } from '@/systems/night/wanted';
import { round2 } from '@/systems/underground/model';
import { bookLedger, logEvent } from '@/systems/underground/risk';
import { giveItem, hasItem, isWorn, removeItem } from '@/systems/inventory/inventory';
import { hash01, profileOf } from './schedule';
import { interiorOf, SEARCH_LABEL, type FurnItem } from './interior';
import { deviceItem, rollLoot, type LootRoll } from './loot';
import type { NoiseKind } from './noise';

/**
 * EINBRUCH IN WOHNUNGEN (Erweiterung W6) – Regeln ohne Darstellung. Rein fiktive Spielmechanik.
 *
 * Ablauf: Wohnung auswählen (Klingelschild/Planung) → beobachten (Notizbuch) → Zugang wählen (Haustür, Terrassen-/
 * Hoftür, gekipptes Fenster – je mit Werkzeug) → Schloss öffnen (Minispiel liefert die Güte) → Wohnung durchsuchen
 * (Behälter, Zufallsfunde) und Geräte mitnehmen → durch eine Tür wieder hinaus.
 * Lärm weckt Bewohner (world/rooms/homeBreakIn), Entdeckung ruft die Polizei; wer dann noch im Haus ist, wird
 * festgenommen. Spuren ohne Handschuhe erhöhen die Fahndung.
 *
 * Voraussetzungen: nachts (22–5 Uhr), Keller (wie das Nachtsystem N1), keine Observation.
 */

const st = () => gameStore.getState();
const absNow = (s: Pick<GameState, 'time'> = st()) => (s.time.day - 1) * 1440 + s.time.minute;

/** Behälter wieder gefüllt nach … Tagen */
export const RESTOCK_DAYS = 14;
/** gestohlene Geräte ersetzt nach … Tagen */
export const REPLACE_DAYS = 10;
/** Nach einem Einbruch: neues Schloss, Bewohner wachsamer (Tage) */
export const ALERT_DAYS = 21;

export interface HomeResult {
  ok: boolean;
  text: string;
  /** Geräusch, das die Aktion verursacht hat (für die Bewohner in der Welt) */
  noise?: NoiseKind;
  found?: LootRoll[];
  left?: LootRoll[];
}

export interface EntryOption {
  id: HomeEntry;
  label: string;
  where: string;
  /** benötigtes Werkzeug (Inventar-ID) */
  tool: string;
  hasTool: boolean;
  /** Grundchance (vor dem Schloss-Minispiel) */
  chance: number;
  /** Lärm beim Öffnen 0–1 */
  noise: number;
  available: boolean;
  reason: string | null;
}

const unitOf = (id: string) => RES_UNITS.find((u) => u.id === id);
const recentHit = (s: Pick<GameState, 'homes' | 'time'>, unit: string) => (s.homes.hits[unit] ?? []).some((h) => s.time.day - h.day <= ALERT_DAYS);

/** Ist in dieser Nacht ein Fenster im Erdgeschoss gekippt? (reproduzierbar je Wohnung und Nacht) */
export function windowTilted(unitId: string, day: number, minute: number): boolean {
  const u = unitOf(unitId);
  if (!u) return false;
  const h = RES_HOUSE_BY_ID.get(u.house)!;
  if (!h.windows.some((w) => w.unit === unitId && w.floor === 0)) return false;
  const night = minute < 12 * 60 ? day - 1 : day;
  return hash01(u.seed, night, 71) < 0.28;
}

/** Warum ist ein Einbruch gerade nicht möglich? */
export function homeBlocked(s: GameState, unitId: string): string | null {
  if (!unitOf(unitId)) return 'Unbekannte Wohnung.';
  if (s.homes.run) return 'Du bist bereits in einer Wohnung.';
  if (s.night.run) return 'Du bist gerade in einem Kundengebäude.';
  if (!isNight(s.time.minute)) return 'Nur nachts (22:00–05:00). Tagsüber kannst du das Haus beobachten.';
  const r = restrictionReason(s);
  if (r) return r;
  return null;
}

/** Zugänge einer Wohnung mit Chance, Lärm und benötigtem Werkzeug */
export function homeEntryOptions(unitId: string, s: GameState = st()): EntryOption[] {
  const u = unitOf(unitId);
  if (!u) return [];
  const h = RES_HOUSE_BY_ID.get(u.house)!;
  const mfh = h.type === 'mfh';
  const floor0 = h.rooms.some((r) => r.unit === unitId && r.floor === 0);
  const att = s.homes.attempts[unitId];
  const tries = att && att.day === s.time.day ? att.n : 0;
  const penalty = (recentHit(s, unitId) ? 0.2 : 0) + tries * 0.1;
  const jammed = tries >= 3;
  const opt = (id: HomeEntry, label: string, where: string, tool: string, chance: number, noise: number, extra: string | null = null): EntryOption => {
    const has = hasItem(tool, s.playerInv);
    const reason = jammed && id !== 'fenster' ? 'Das Schloss klemmt nach mehreren Versuchen – heute nicht mehr.' : extra ?? (has ? null : `Dafür brauchst du: ${INV_ITEMS[tool].name}.`);
    return { id, label, where, tool, hasTool: has, chance: round2(Math.max(0.05, chance - penalty)), noise, available: !reason, reason };
  };
  const out: EntryOption[] = [
    opt('haustuer', mfh ? 'Haus- und Wohnungstür' : 'Haustür', 'vorn an der Haustür', 'dietrich', mfh ? 0.45 : 0.55, mfh ? 0.5 : 0.45),
    opt('hintertuer', mfh ? 'Hoftür, dann Wohnungstür' : 'Terrassentür', mfh ? 'hinten am Hof' : 'hinten im Garten', 'dietrich', mfh ? 0.5 : 0.68, mfh ? 0.45 : 0.3),
  ];
  // Ersatzschlüssel (Hinweis von einem Datenträger, W7): leise und sicher – bis zum nächsten Einbruch dort
  if (s.homes.keys[unitId] !== undefined && !(s.homes.hits[unitId] ?? []).some((h) => h.day >= s.homes.keys[unitId])) {
    out.unshift({ id: 'schluessel', label: 'Ersatzschlüssel', where: 'vorn an der Haustür', tool: '', hasTool: true, chance: 1, noise: 0.05, available: true, reason: null });
  }
  if (!mfh || floor0) {
    const tilted = windowTilted(unitId, s.time.day, s.time.minute);
    out.push(opt('fenster', 'Gekipptes Fenster', 'Erdgeschoss', 'glasschneider', 0.85, 0.2, tilted ? null : 'Heute Nacht ist kein Fenster gekippt.'));
  }
  return out;
}

/**
 * Einstieg versuchen. `quality` = Ergebnis des Schloss-Minispiels (0–1). Erfolg → Einbruch läuft; Fehlschlag →
 * Lärm, nach drei Versuchen klemmt das Schloss für diese Nacht.
 */
export function homeBreakIn(unitId: string, entry: HomeEntry, quality: number): HomeResult {
  const s = st();
  const err = homeBlocked(s, unitId);
  if (err) return { ok: false, text: err };
  const o = homeEntryOptions(unitId, s).find((x) => x.id === entry);
  if (!o) return { ok: false, text: 'Diesen Zugang gibt es hier nicht.' };
  if (!o.available) return { ok: false, text: o.reason ?? 'Nicht möglich.' };
  const q = Math.max(0, Math.min(1, Number.isFinite(quality) ? quality : 0));
  const chance = entry === 'schluessel' ? 1 : Math.max(0.03, Math.min(0.97, o.chance * (0.35 + 0.95 * q)));
  const u = unitOf(unitId)!;
  const now = absNow(s);
  if (Math.random() >= chance) {
    s.updateHomes((x) => {
      const a = x.attempts[unitId];
      x.attempts[unitId] = { day: s.time.day, n: a && a.day === s.time.day ? a.n + 1 : 1 };
    });
    return { ok: false, text: entry === 'fenster' ? 'Der Fensterflügel rutscht ab – es scheppert leise.' : 'Der Dietrich rutscht ab. Das Schloss gibt nicht nach.', noise: entry === 'fenster' ? 'fenster' : 'schloss' };
  }
  const run: HomeRun = { unit: unitId, house: u.house, entry, started: now, policeAt: null, detected: false, noisePeak: o.noise, taken: [], searched: [] };
  s.updateHomes((x) => {
    x.run = run;
    x.stats.breakIns += 1;
  });
  sound('door');
  return { ok: true, text: entry === 'fenster' ? 'Das Fenster ist offen – du steigst ein.' : entry === 'schluessel' ? 'Der Schlüssel lag tatsächlich unter dem Blumentopf. Leise geht die Tür auf.' : 'Klick. Die Tür ist offen.', noise: entry === 'fenster' ? 'fenster' : 'tuer' };
}

/** Behälter leer? (wieder gefüllt nach RESTOCK_DAYS) */
export const isEmptied = (itemId: string, s: Pick<GameState, 'homes' | 'time'> = st()): boolean => {
  const d = s.homes.emptied[itemId];
  return d !== undefined && s.time.day - d < RESTOCK_DAYS;
};
/** Gerät weg? (ersetzt nach REPLACE_DAYS) */
export const isTaken = (itemId: string, s: Pick<GameState, 'homes' | 'time'> = st()): boolean => {
  const d = s.homes.taken[itemId];
  return d !== undefined && s.time.day - d < REPLACE_DAYS;
};

function runItem(s: GameState, itemId: string): { item: FurnItem; h: ResHouse } | string {
  const run = s.homes.run;
  if (!run) return 'Du bist in keiner Wohnung.';
  const h = RES_HOUSE_BY_ID.get(run.house)!;
  const item = interiorOf(h.id).items.find((i) => i.id === itemId);
  if (!item || !item.search) return 'Hier gibt es nichts zu durchsuchen.';
  if (item.unit !== run.unit) return 'Das gehört zu einer anderen Wohnung.';
  return { item, h };
}

const lootValue = (r: LootRoll) => round2((INV_ITEMS[r.def]?.value ?? 0) * r.qty * ((r.cond ?? 100) / 100));

/** Behälter durchsuchen (nach der Suchzeit in der Welt): Funde ins Inventar, Rest bleibt liegen */
export function homeSearch(itemId: string): HomeResult {
  const s = st();
  const r = runItem(s, itemId);
  if (typeof r === 'string') return { ok: false, text: r };
  if (['laptop', 'pc', 'tv', 'konsole'].includes(r.item.search!)) return { ok: false, text: 'Geräte nimmst du mit – durchsuchen geht nicht.' };
  const label = SEARCH_LABEL[r.item.search!];
  if (isEmptied(itemId, s)) return { ok: false, text: `${label}: schon durchsucht.` };
  const unit = unitOf(r.item.unit!)!;
  const found = rollLoot(r.item.search!, profileOf(unit).wealth);
  const left: LootRoll[] = [];
  const got: LootRoll[] = [];
  for (const f of found) {
    if (giveItem(f.def, f.qty, { stolen: true, cond: f.cond, data: f.data })) left.push(f);
    else got.push(f);
  }
  s.updateHomes((x) => {
    x.emptied[itemId] = s.time.day;
    x.run!.searched.push(itemId);
    for (const g of got) x.run!.taken.push({ def: g.def, qty: g.qty, value: lootValue(g) });
  });
  const name = (f: LootRoll) => (f.def === 'bargeld' ? `${f.qty} € Bargeld` : `${f.qty > 1 ? `${f.qty} × ` : ''}${INV_ITEMS[f.def].name}`);
  const parts: string[] = [];
  if (got.length) parts.push(`Gefunden: ${got.map(name).join(', ')}.`);
  if (left.length) parts.push(`Zu schwer, liegen gelassen: ${left.map(name).join(', ')}.`);
  if (!found.length) parts.push(`${label}: nichts Brauchbares.`);
  return { ok: true, text: parts.join(' '), found: got, left, noise: r.item.search === 'kleiderschrank' || r.item.search === 'regal' ? 'schrank' : 'schublade' };
}

/** Gerät mitnehmen (Laptop, PC, Fernseher, Konsole) */
export function homeTakeDevice(itemId: string): HomeResult {
  const s = st();
  const r = runItem(s, itemId);
  if (typeof r === 'string') return { ok: false, text: r };
  if (isTaken(itemId, s)) return { ok: false, text: 'Das Gerät ist schon weg.' };
  const unit = unitOf(r.item.unit!)!;
  const seed = Math.floor(hash01(unit.seed, itemId.length, Math.round(r.item.u * 100)) * 1e9);
  const d = deviceItem(r.item.search!, profileOf(unit).wealth, seed);
  if (!d) return { ok: false, text: 'Das lässt sich nicht mitnehmen.' };
  const err = giveItem(d.def, 1, { stolen: true, cond: d.cond, data: d.data });
  if (err) return { ok: false, text: err };
  s.updateHomes((x) => {
    x.taken[itemId] = s.time.day;
    x.run!.taken.push({ def: d.def, qty: 1, value: lootValue(d) });
  });
  return { ok: true, text: `${INV_ITEMS[d.def].name} eingepackt.`, found: [d], noise: d.def === 'fernseher' || d.def === 'pc-tower' ? 'geraet' : 'aufheben' };
}

/** Ein Bewohner hat dich bemerkt: Polizei wird gerufen, Fahndung steigt */
export function homeDetected(by: string): HomeResult {
  const s = st();
  const run = s.homes.run;
  if (!run) return { ok: false, text: 'Kein Einbruch.' };
  if (run.detected) return { ok: true, text: '' };
  const now = absNow(s);
  const gloves = isWorn('handschuhe', s.playerInv);
  const u = unitOf(run.unit)!;
  s.updateHomes((x) => {
    x.run!.detected = true;
    x.run!.policeAt = now + 5 + Math.floor(Math.random() * 6);
    x.stats.detected += 1;
  });
  s.updateNight((n) => {
    addWanted(n, 1.0, gloves ? 10 : 22, s.company.reputation);
    wantedRecord(n, s.time, 'entdeckt', `Einbruch bei ${u.name} (${by}) – die Polizei ist unterwegs.`);
  });
  sound('alarm');
  notify(`${by} hat dich entdeckt und ruft die Polizei. Raus hier!`, 'error', 'Entdeckt');
  return { ok: true, text: 'Entdeckt' };
}

/** Wohnung verlassen: Einbruch endet, Spuren werden ausgewertet */
export function homeLeave(): HomeResult {
  const s = st();
  const run = s.homes.run;
  if (!run) return { ok: false, text: 'Kein Einbruch.' };
  const u = unitOf(run.unit)!;
  const h = RES_HOUSE_BY_ID.get(run.house)!;
  const gloves = isWorn('handschuhe', s.playerInv);
  const value = round2(run.taken.reduce((a, t) => a + t.value, 0));
  s.updateHomes((x) => {
    (x.hits[run.unit] ??= []).push({ day: s.time.day, detected: run.detected });
    x.stats.lootValue = round2(x.stats.lootValue + value);
    x.run = null;
  });
  // Spuren: ohne Handschuhe Fingerabdrücke; Wert der Beute macht den Fall größer
  s.updateNight((n) => {
    const add = addWanted(n, (gloves ? 0.1 : 0.35) + (value > 1500 ? 0.2 : 0), gloves ? 2 : 8, s.company.reputation);
    n.wanted.heists += 1;
    n.wanted.lootValue = round2(n.wanted.lootValue + value);
    addStreetRep(n, value > 0 ? 0.8 : 0.2);
    wantedRecord(n, s.time, run.detected ? 'entdeckt' : 'info', `Einbruch ${h.street} ${h.number} (${u.name}): Beute ≈ ${formatMoney(value)}${gloves ? '' : ', Fingerabdrücke hinterlassen'}${add > 0 ? `, Fahndung +${add.toLocaleString('de-DE')}` : ''}.`);
  });
  const what = run.taken.length ? `${run.taken.length} Fund(e), zusammen etwa ${formatMoney(value)}` : 'keine Beute';
  notify(`${run.detected ? 'Entkommen – aber erkannt. ' : ''}${what}.${gloves ? '' : ' Ohne Handschuhe bleiben Spuren.'}`, run.detected ? 'warning' : 'success', `Einbruch ${h.street} ${h.number}`);
  return { ok: true, text: what };
}

/** Beobachtung ins Notizbuch */
export function homeNote(unitId: string, text: string): HomeResult {
  const s = st();
  const u = unitOf(unitId);
  if (!u) return { ok: false, text: 'Unbekannte Wohnung.' };
  const clean = String(text).slice(0, 200);
  s.updateHomes((x) => {
    x.notes.unshift({ unit: unitId, house: u.house, day: s.time.day, minute: s.time.minute, text: clean });
    if (x.notes.length > 80) x.notes.length = 80;
  });
  return { ok: true, text: 'Notiert.' };
}

/** Festnahme in der Wohnung: gestohlene Sachen weg, Strafe, Observation */
function homeArrest(reason: string): void {
  const s = st();
  const run = s.homes.run;
  if (!run) return;
  const u = unitOf(run.unit)!;
  const h = RES_HOUSE_BY_ID.get(run.house)!;
  const stolen = s.playerInv.items.filter((e) => e.stolen);
  const value = round2(stolen.reduce((a, e) => a + (INV_ITEMS[e.def]?.value ?? 0) * e.qty * ((e.cond ?? 100) / 100), 0));
  const fine = arrestFine(s.night, value, s.company.reputation);
  for (const e of stolen) removeItem(e.uid, e.qty);
  const time = s.time;
  s.updateHomes((x) => {
    (x.hits[run.unit] ??= []).push({ day: time.day, detected: true });
    x.stats.arrests += 1;
    x.run = null;
  });
  s.updateNight((n) => {
    n.wanted.arrests += 1;
    n.wanted.fines = round2(n.wanted.fines + fine);
    n.wanted.seized = round2(n.wanted.seized + value);
    n.wanted.level = round2(Math.min(5, n.wanted.level + WANTED.caught));
    n.wanted.evidence = 100;
    n.wanted.nightBanUntil = time.day + WANTED.banDays;
    addStreetRep(n, -6);
    wantedRecord(n, time, 'gefasst', `${h.street} ${h.number} (${u.name}): ${reason}. Strafe ${fine.toLocaleString('de-DE')} €, Beute beschlagnahmt.`);
  });
  s.addTransaction(-fine, `Geldstrafe (Wohnungseinbruch ${h.street} ${h.number})`, 'underground');
  s.addReputation(-WANTED.reputation);
  if (s.underground.owned) {
    s.updateUnderground((ug) => {
      ug.risk.heat = Math.min(100, round2(ug.risk.heat + 12));
      bookLedger(ug, 'strafe', `Geldstrafe nach Festnahme (${h.street} ${h.number})`, 0, -fine);
      ug.totals.fines = round2(ug.totals.fines + fine);
      logEvent(ug, 'warnung', 'Festnahme', `${reason} – ${h.street} ${h.number}.`);
    });
  }
  s.addMail({
    id: `mail-home-arrest-${time.day}-${s.homes.stats.arrests}`,
    from: 'Polizeipräsidium (fiktiv) <poststelle@polizei.example>',
    subject: 'Strafbefehl wegen Wohnungseinbruchdiebstahls',
    day: time.day,
    time: formatClock(time.minute),
    body: [
      `Sie wurden in der Nacht in der Wohnung ${h.street} ${h.number} festgenommen.`,
      `Festgesetzte Geldstrafe: ${formatMoney(fine)}. Sichergestellte Gegenstände werden den Eigentümern zurückgegeben.`,
      `Bis einschließlich Tag ${time.day + WANTED.banDays} stehen Sie unter Beobachtung.`,
    ],
  });
  sound('alarm');
  notify(`${reason}. Strafe ${formatMoney(fine)} · Beute beschlagnahmt · Reputation −${WANTED.reputation}`, 'error', 'Festgenommen');
}

/** Simulationskette: Polizei trifft ein → wer noch in der Wohnung ist, wird festgenommen */
let busy = false;
export function processHomes(): void {
  if (busy) return;
  const s = st();
  const run = s.homes.run;
  if (!run || run.policeAt === null || absNow(s) < run.policeAt) return;
  busy = true;
  try {
    homeArrest('Die Polizei hat dich in der Wohnung gestellt');
  } finally {
    busy = false;
  }
}
