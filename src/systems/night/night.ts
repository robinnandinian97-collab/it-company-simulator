import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney } from '@/core/format';
import type { EntryMethod, LootItem, NightRun, NightState } from '@/types/night';
import { BUILDING_TICK, NIGHT_LAYOUTS, STASH_SLOTS, WANTED } from '@/data/night';
import { rateFor, round2, seeded } from '@/systems/underground/model';
import { bookLedger, logEvent } from '@/systems/underground/risk';
import { absMinute, isNight, isOpenAt, MINUTES_PER_DAY } from './time';
import { afterBreakIn, ensureBuildings, learnFromTicket, morningUpdate, profileFor, tickBuilding } from './buildings';
import { bypassChance, entryOptions, entryTriggersAlarm, policeMinutes, randomSecurityEvent } from './security';
import { bagUsage, carryProblem, lootValue } from './loot';
import { evaluateMission, refreshMissions } from './missions';
import { addStreetRep, addWanted, arrestFine, coverFactor, dailyWanted, restrictionReason, riskFactor, wantedRecord } from './wanted';

/**
 * Nachtsystem – Ablaufsteuerung (fiktive Spielmechanik, Freischaltung mit dem Keller ab Stufe 10).
 *
 * processNight() läuft in der Simulationskette (Kern und Web-Version):
 *  - legt Gebäude an und schreibt ihren Zustand alle 30 Spielminuten fort (BuildingStateSystem),
 *  - wertet erledigte Tagesaufträge aus (Wissen über Gebäude),
 *  - einmal je Tag: Morgenaktualisierung der Gebäude, Fahndung/Kontrollen (WantedSystem), Nachtaufträge,
 *  - während eines Einbruchs: Eingangsverzögerung der Alarmanlage, Polizei-Ankunft, Zufallsereignisse,
 *    Arbeitsbeginn am Morgen (dann ist man gefasst).
 *
 * Aktionen des Spielers (alle mit Fehlermeldung als Rückgabe, null/ok = erfolgreich): breakIn, disarmAlarm,
 * takeLoot, dropLoot, reportDetection, leaveBuilding. Die Welt (src/world/rooms/nightOps.ts) misst Sichtkontakt je
 * Bild und meldet nur Ergebnisse – Zwischenstände werden nicht gespeichert.
 */

const st = () => gameStore.getState();
const now = (s: Pick<GameState, 'time'> = st()): number => absMinute(s.time);

function logNight(n: NightState, time: { day: number; minute: number }, title: string, text: string): void {
  n.log.unshift({ day: time.day, minute: time.minute, title, text });
  if (n.log.length > 80) n.log.length = 80;
}

// ---------------------------------------------------------------- Abfragen
/** Warum ist ein Einbruch in dieses Gebäude gerade nicht möglich (oder null) */
export function breakInBlocked(s: GameState, buildingId: string): string | null {
  const b = s.night.buildings[buildingId];
  if (!b) return 'Unbekanntes Gebäude.';
  if (s.night.run) return 'Du bist bereits in einem Gebäude.';
  if (!isNight(s.time.minute)) return 'Nur nachts (22:00–05:00). Tagsüber kannst du das Gebäude erkunden.';
  const r = restrictionReason(s);
  if (r) return r;
  if (s.night.wanted.vehicleHoldUntil >= s.time.day) return `Dein Firmenwagen ist sichergestellt (bis Tag ${s.night.wanted.vehicleHoldUntil}).`;
  if (s.field.at !== buildingId || !s.field.vehicleId) return 'Fahr mit einem Firmenwagen vor – ohne Fahrzeug kannst du keine Beute abtransportieren.';
  if (isOpenAt(s.time.minute, profileFor(buildingId).open, profileFor(buildingId).close)) return 'Das Gebäude ist geöffnet.';
  return null;
}

export interface NightStatus {
  night: boolean;
  blocked: string | null;
  run: NightRun | null;
  bag: { slots: number; weight: number; value: number };
  stash: number;
  stars: number;
  policeIn: number | null;
  alarmIn: number | null;
}

/** Zustand für Anzeigen (HUD, Oberfläche) */
export function nightStatus(s: GameState = st()): NightStatus {
  const run = s.night.run;
  const t = now(s);
  const use = bagUsage(run?.bag ?? []);
  return {
    night: isNight(s.time.minute),
    blocked: restrictionReason(s),
    run,
    bag: { ...use, value: Math.round((run?.bag ?? []).reduce((a, i) => a + lootValue(i), 0)) },
    stash: s.night.stash.length,
    stars: Math.ceil(s.night.wanted.level - 0.05),
    policeIn: run?.policeAt !== null && run?.policeAt !== undefined ? Math.max(0, run.policeAt - t) : null,
    alarmIn: run?.alarmDeadline !== null && run?.alarmDeadline !== undefined ? Math.max(0, run.alarmDeadline - t) : null,
  };
}

// ---------------------------------------------------------------- Einbruch
export interface ActionResult {
  ok: boolean;
  text: string;
}
const fail = (text: string): ActionResult => ({ ok: false, text });

/** Alarm auslösen (in updateNight): Polizei wird gerufen */
function triggerAlarm(n: NightState, run: NightRun, reason: string, time: { day: number; minute: number }, rnd: () => number): void {
  const b = n.buildings[run.buildingId];
  if (run.alarm === 'ausgeloest') return;
  run.alarm = 'ausgeloest';
  run.alarmDeadline = null;
  b.alarm = 'ausgeloest';
  const eta = absMinute(time) + policeMinutes(b, riskFactor(n), rnd);
  run.policeAt = run.policeAt === null ? eta : Math.min(run.policeAt, eta);
  addWanted(n, WANTED.alarm, 5, st().company.reputation);
  wantedRecord(n, time, 'alarm', `${b.name}: Alarm ausgelöst (${reason}).`);
}

/**
 * Einbrechen. method: 'tuer' | 'fenster' | 'code'; window = Fensterindex.
 * Zufall (Erfolg) über Math.random – im Client-Modus aufgezeichnet und an den Kern übertragen.
 */
export function breakIn(buildingId: string, method: EntryMethod, window?: number): ActionResult {
  const s = st();
  const err = breakInBlocked(s, buildingId);
  if (err) return fail(err);
  const b = s.night.buildings[buildingId];
  const opt = entryOptions(b, b.intel.alarmCode).find((o) => o.method === method && (method !== 'fenster' || o.window === window));
  if (!opt) return fail('Dieser Weg ist nicht möglich.');
  if (opt.blocked) return fail(opt.blocked);
  const rnd = Math.random;
  const ok = rnd() < opt.chance;
  const time = s.time;
  let text = '';
  s.updateNight((n) => {
    const x = n.buildings[buildingId];
    if (!ok) {
      // Lärm: Nachbarn oder Wache werden aufmerksam
      const heard = rnd() < opt.noise * 0.35 + (x.guard?.onDuty ? 0.15 : 0);
      text = `Es klappt nicht (${opt.label.toLowerCase()}).`;
      if (heard) {
        addWanted(n, 0.4, 4, s.company.reputation);
        wantedRecord(n, time, 'entdeckt', `${x.name}: Ein Nachbar hat Geräusche gemeldet.`);
        text += ' Ein Licht geht an – jemand hat etwas gehört. Die Polizei könnte kommen.';
        x.alertUntil = Math.max(x.alertUntil, time.day + 2);
      }
      return;
    }
    const mission = n.missions.find((m) => m.status === 'aktiv' && m.buildingId === buildingId);
    const run: NightRun = {
      buildingId,
      missionId: mission?.id ?? null,
      started: absMinute(time),
      entry: method,
      alarm: x.alarm === 'scharf' && method !== 'code' ? 'scharf' : 'aus',
      policeAt: null,
      alarmDeadline: null,
      lastEventMinute: absMinute(time),
      detections: 0,
      seenByGuard: false,
      filmed: false,
      bag: [],
      noise: opt.noise,
    };
    if (method === 'code') x.alarm = 'aus';
    if (method === 'tuer' && x.door !== 'offen') x.door = 'geschlossen';
    if (method === 'fenster' && window !== undefined) x.windows[window] = 'offen';
    if (entryTriggersAlarm(x, time.day, method, window)) {
      // Eingangsverzögerung: 40 Spielminuten (≈ 40 s), um das Bedienteil zu erreichen
      run.alarmDeadline = absMinute(time) + 40;
      text = 'Drinnen! Die Alarmanlage piept – du hast etwa 40 Sekunden bis zum Bedienteil neben der Tür.';
    } else if (method === 'code') text = `Drinnen. Code ${x.alarmCode} eingegeben – die Alarmanlage ist aus.`;
    else text = x.alarm === 'scharf' ? 'Drinnen – leise, ohne die Kontakte auszulösen. Die Bewegungsmelder sind aber scharf.' : 'Drinnen. Keine Alarmanlage aktiv.';
    n.run = run;
    logNight(n, time, 'Einbruch', `${x.name} (${opt.label})`);
  });
  if (ok) sound('door', 0.4);
  return { ok, text };
}

/** Alarmanlage am Bedienteil abschalten (mit bekanntem Code sicher, sonst Überbrücken mit Risiko) */
export function disarmAlarm(): ActionResult {
  const s = st();
  const run = s.night.run;
  if (!run) return fail('Kein Einbruch aktiv.');
  const b = s.night.buildings[run.buildingId];
  if (run.alarm === 'ausgeloest') return fail('Zu spät – der Alarm ist bereits ausgelöst. Raus hier!');
  if (run.alarm === 'aus') return fail('Die Alarmanlage ist bereits aus.');
  const code = b.intel.alarmCode;
  const ok = code || Math.random() < bypassChance(b);
  s.updateNight((n) => {
    const r = n.run!;
    if (ok) {
      r.alarm = 'aus';
      r.alarmDeadline = null;
      n.buildings[r.buildingId].alarm = 'aus';
    } else triggerAlarm(n, r, 'Überbrücken misslungen', s.time, Math.random);
  });
  if (!ok) sound('alarm');
  return ok ? { ok: true, text: code ? `Code ${b.alarmCode} eingegeben – Anlage aus.` : 'Anlage überbrückt – sie bleibt still.' } : fail('Falsche Brücke – die Sirene heult los! Die Polizei ist alarmiert.');
}

/** Gerät einpacken */
export function takeLoot(deviceId: string): ActionResult {
  const s = st();
  const run = s.night.run;
  if (!run) return fail('Kein Einbruch aktiv.');
  const b = s.night.buildings[run.buildingId];
  const dev = b.equipment.find((d) => d.id === deviceId && !d.taken);
  if (!dev) return fail('Das Gerät ist nicht mehr da.');
  const err = carryProblem(run.bag, dev, s.night.business.tier);
  if (err) return fail(err);
  s.updateNight((n) => {
    const x = n.buildings[run.buildingId].equipment.find((d) => d.id === deviceId)!;
    x.taken = true;
    const { spot: _spot, taken: _taken, ...item } = x;
    n.run!.bag.push(structuredClone(item) as LootItem);
    n.run!.noise = Math.min(1, n.run!.noise + (dev.weight > 6 ? 0.2 : 0.05));
  });
  sound('pickup', 0.5);
  return { ok: true, text: `${dev.name} eingepackt (${dev.weight.toLocaleString('de-DE')} kg).` };
}

/** Gerät wieder ablegen (an seinen Platz) */
export function dropLoot(itemId: string): ActionResult {
  const s = st();
  const run = s.night.run;
  if (!run) return fail('Kein Einbruch aktiv.');
  const it = run.bag.find((i) => i.id === itemId);
  if (!it) return fail('Nicht in der Tasche.');
  s.updateNight((n) => {
    n.run!.bag = n.run!.bag.filter((i) => i.id !== itemId);
    const d = n.buildings[run.buildingId].equipment.find((x) => x.id === itemId);
    if (d) d.taken = false;
  });
  sound('place', 0.5);
  return { ok: true, text: `${it.name} abgelegt.` };
}

/**
 * Entdeckung melden (von der Welt, nachdem eine Kamera/Wache den Spieler eindeutig erkannt hat).
 * source: 'kamera' | 'wache' | 'gestellt' (Wache hat den Spieler erreicht).
 */
export function reportDetection(source: 'kamera' | 'wache' | 'gestellt'): ActionResult {
  const s = st();
  const run = s.night.run;
  if (!run) return fail('Kein Einbruch aktiv.');
  if (source === 'gestellt') {
    arrest('Von der Wache gestellt');
    return { ok: true, text: 'Gestellt.' };
  }
  const b = s.night.buildings[run.buildingId];
  let text = '';
  s.updateNight((n) => {
    const r = n.run!;
    const firstOfKind = source === 'kamera' ? !r.filmed : !r.seenByGuard;
    r.detections += 1;
    if (source === 'kamera') {
      r.filmed = true;
      if (firstOfKind) addWanted(n, WANTED.camera, WANTED.evidenceCamera, s.company.reputation);
      text = 'Eine Kamera hat dich erfasst.';
      // Ab Stufe 3 sind die Kameras auf die Alarmanlage/Leitstelle aufgeschaltet
      if (b.security >= 3 && (r.alarm === 'scharf' || b.alarm === 'scharf')) {
        triggerAlarm(n, r, 'Kamera mit Leitstellenaufschaltung', s.time, Math.random);
        text += ' Die Leitstelle schlägt Alarm!';
      }
    } else {
      r.seenByGuard = true;
      if (firstOfKind) addWanted(n, WANTED.guard, WANTED.evidenceGuard, s.company.reputation);
      const eta = absMinute(s.time) + Math.round(policeMinutes(b, riskFactor(n), Math.random) * 0.8);
      r.policeAt = r.policeAt === null ? eta : Math.min(r.policeAt, eta);
      text = `${b.guard?.name ?? 'Die Wache'} hat dich gesehen und ruft die Polizei!`;
    }
    wantedRecord(n, s.time, 'entdeckt', `${b.name}: ${text}`);
  });
  sound(source === 'kamera' ? 'beepDeny' : 'alarm', 0.6);
  return { ok: true, text };
}

/** Gebäude verlassen: Beute ins Fahrzeug, Auftrag auswerten, Gebäude reagiert (mehr Sicherheit, Ersatz) */
export function leaveBuilding(): ActionResult {
  const s = st();
  const run = s.night.run;
  if (!run) return fail('Kein Einbruch aktiv.');
  const time = s.time;
  const value = Math.round(run.bag.reduce((a, i) => a + lootValue(i), 0));
  let missionText = '';
  let reward = 0;
  let overflow = 0;
  s.updateNight((n) => {
    const r = n.run!;
    const b = n.buildings[r.buildingId];
    const alarmed = r.alarm === 'ausgeloest';
    const free = STASH_SLOTS - n.stash.reduce((a, i) => a + i.size, 0);
    let used = 0;
    for (const it of r.bag) {
      if (used + it.size > free) {
        overflow += 1;
        // passt nicht mehr ins Fahrzeug: bleibt im Gebäude
        const d = b.equipment.find((x) => x.id === it.id);
        if (d) d.taken = false;
        continue;
      }
      used += it.size;
      n.stash.push(it);
    }
    const noticed = r.detections > 0 || alarmed;
    afterBreakIn(b, time.day, noticed);
    if (alarmed) addWanted(n, 0.3, 4, s.company.reputation); // Flucht vor der Polizei
    if (r.bag.length) {
      n.wanted.heists += 1;
      n.wanted.lootValue = round2(n.wanted.lootValue + value);
      addStreetRep(n, Math.min(4, 0.5 + value / 1500) * (noticed ? 0.6 : 1));
    }
    // Verdacht gegen die eigene Firma, wenn du kürzlich offiziell dort warst
    if (r.bag.length && b.lastJobDay && time.day - b.lastJobDay <= 5) {
      n.wanted.evidence = round2(Math.min(100, n.wanted.evidence + 6 * coverFactor(s.company.reputation)));
      wantedRecord(n, time, 'info', `${b.name}: Die Polizei fragt bei Dienstleistern nach, die kürzlich vor Ort waren.`);
    }
    const out = evaluateMission(n, r, alarmed);
    if (out) {
      missionText = out.text;
      if (out.done) {
        reward = out.mission.reward;
        addStreetRep(n, 2 + out.mission.difficulty);
      }
      if (out.failed) addStreetRep(n, -3);
    }
    logNight(n, time, 'Gebäude verlassen', `${b.name}: ${r.bag.length} Gerät(e), ${value.toLocaleString('de-DE')} €${noticed ? ' · entdeckt' : ' · unentdeckt'}${missionText ? ` · ${missionText}` : ''}`);
    n.run = null;
  });
  if (reward > 0) {
    s.updateUnderground((u) => {
      bookLedger(u, 'nachtauftrag', 'Prämie Nachtauftrag', reward, 0);
      logEvent(u, 'info', 'Nachtauftrag erfüllt', `Prämie ${reward.toLocaleString('de-DE')} NXC (≈ ${formatMoney(reward * rateFor(time.day))}).`);
    });
    sound('cash');
  }
  const parts = [run.bag.length ? `${run.bag.length - overflow} Gerät(e) im Fahrzeug (≈ ${formatMoney(value)}).` : 'Ohne Beute zurück.'];
  if (overflow) parts.push(`${overflow} Gerät(e) passten nicht mehr ins Fahrzeug.`);
  if (missionText) parts.push(missionText);
  if (reward) parts.push(`Prämie: ${reward.toLocaleString('de-DE')} NXC.`);
  if (run.policeAt !== null) parts.push('Die Polizei ist unterwegs – nichts wie weg!');
  return { ok: true, text: parts.join(' ') };
}

/** Festnahme: Beute (Tasche und Fahrzeug) beschlagnahmt, Strafe, Ruf, Observation, Fahrzeug sichergestellt */
function arrest(reason: string): void {
  const s = st();
  const run = s.night.run;
  if (!run) return;
  const time = s.time;
  const bagValue = Math.round([...run.bag, ...s.night.stash].reduce((a, i) => a + lootValue(i), 0));
  const fine = arrestFine(s.night, bagValue, s.company.reputation);
  const b = s.night.buildings[run.buildingId];
  s.updateNight((n) => {
    const r = n.run!;
    const x = n.buildings[r.buildingId];
    for (const it of r.bag) {
      const d = x.equipment.find((e) => e.id === it.id);
      if (d) d.taken = false; // Geräte gehen an den Eigentümer zurück
    }
    afterBreakIn(x, time.day, true);
    n.stash = [];
    n.wanted.arrests += 1;
    n.wanted.fines = round2(n.wanted.fines + fine);
    n.wanted.seized = round2(n.wanted.seized + bagValue);
    n.wanted.level = round2(Math.min(5, n.wanted.level + WANTED.caught));
    n.wanted.evidence = 100;
    n.wanted.nightBanUntil = time.day + WANTED.banDays;
    n.wanted.vehicleHoldUntil = time.day + WANTED.holdDays;
    addStreetRep(n, -6);
    for (const m of n.missions) if (m.status === 'aktiv') Object.assign(m, { status: 'gescheitert', result: 'Festnahme.' });
    wantedRecord(n, time, 'gefasst', `${x.name}: ${reason}. Strafe ${fine.toLocaleString('de-DE')} €, Beute beschlagnahmt (${bagValue.toLocaleString('de-DE')} €), Observation bis Tag ${n.wanted.nightBanUntil}.`);
    logNight(n, time, 'Festnahme', `${x.name}: ${reason}`);
    n.run = null;
  });
  s.addTransaction(-fine, `Geldstrafe (Einbruch ${b.name})`, 'underground');
  s.addReputation(-WANTED.reputation);
  // Kunden, bei denen eingebrochen wurde, verlieren das Vertrauen
  if (s.customers[b.id]) s.changeSatisfaction(b.id, -25);
  if (s.underground.owned) {
    s.updateUnderground((u) => {
      u.risk.heat = Math.min(100, round2(u.risk.heat + 15));
      bookLedger(u, 'strafe', `Geldstrafe nach Festnahme (${b.name})`, 0, -fine);
      u.totals.fines = round2(u.totals.fines + fine);
      logEvent(u, 'warnung', 'Festnahme', `${reason} in ${b.name}. Die Ermittler interessieren sich jetzt auch für deinen Keller.`);
    });
  }
  s.addMail({
    id: `mail-night-arrest-${time.day}-${s.night.wanted.arrests}`,
    from: 'Polizeipräsidium (fiktiv) <poststelle@polizei.example>',
    subject: 'Strafbefehl wegen Einbruchdiebstahls',
    day: time.day,
    time: formatClock(time.minute),
    body: [
      `Sie wurden in der Nacht in den Räumen von ${b.name} festgenommen.`,
      `Festgesetzte Geldstrafe: ${formatMoney(fine)}. Sichergestellte Gegenstände werden den Eigentümern zurückgegeben.`,
      `Bis einschließlich Tag ${time.day + WANTED.banDays} stehen Sie unter Beobachtung. Ihr Firmenfahrzeug bleibt bis Tag ${time.day + WANTED.holdDays} sichergestellt.`,
    ],
  });
  sound('alarm');
  notify(`${reason}. Strafe ${formatMoney(fine)} · Beute beschlagnahmt · Reputation −${WANTED.reputation} · Observation ${WANTED.banDays + 1} Tage`, 'error', 'Festgenommen');
}

// ---------------------------------------------------------------- Simulation
let processing = false;

/** Tagesaufträge mit Folgen: erledigte Aufträge in Kundengebäuden liefern Wissen (in updateNight) */
function learnFromTickets(n: NightState, s: GameState): string[] {
  const msgs: string[] = [];
  for (const t of s.tickets) {
    if (t.status !== 'geloest') continue;
    const b = n.buildings[t.customerId];
    if (!b || b.jobsDone.includes(t.id)) continue;
    const learned = learnFromTicket(b, t, s.time.day);
    if (learned.length) msgs.push(`${b.name}: ${learned.join(', ')}`);
  }
  return msgs;
}

/** In der Simulationskette (idempotent, Wiedereintrittsschutz) */
export function processNight(): void {
  if (processing) return;
  const s0 = st();
  if (s0.mode === 'boot' || s0.mode === 'menu') return;
  processing = true;
  try {
    const s = st();
    const t = now(s);
    const day = s.time.day;
    const n0 = s.night;
    const aligned = t - (t % BUILDING_TICK);
    const needTick = n0.lastTick < aligned;
    const needDay = n0.lastDay < day;
    const newJob = s.tickets.some((x) => x.status === 'geloest' && n0.buildings[x.customerId] && !n0.buildings[x.customerId].jobsDone.includes(x.id));
    const run = n0.run;
    const runDue = !!run && ((run.alarmDeadline !== null && t >= run.alarmDeadline) || (run.policeAt !== null && t >= run.policeAt) || t > run.lastEventMinute || isOpenAt(s.time.minute, profileFor(run.buildingId).open, profileFor(run.buildingId).close));
    const needMissions = s.underground.owned && n0.missionsDay < day;
    if (!needTick && !needDay && !newJob && !runDue && !needMissions && Object.keys(n0.buildings).length) return;

    // Festnahme-Gründe vor der Zustandsänderung bestimmen (arrest schreibt selbst)
    let arrestReason: string | null = null;
    if (run && run.policeAt !== null && t >= run.policeAt) arrestReason = 'Die Polizei hat dich im Gebäude überrascht';
    else if (run && isOpenAt(s.time.minute, profileFor(run.buildingId).open, profileFor(run.buildingId).close)) arrestReason = 'Die ersten Mitarbeiter kommen – du wurdest im Gebäude entdeckt';
    if (arrestReason) arrest(arrestReason);

    const messages: { text: string; kind: 'info' | 'warning' | 'success' | 'error'; title: string }[] = [];
    let daily: ReturnType<typeof dailyWanted> | null = null;
    st().updateNight((n) => {
      const s2 = st();
      if (ensureBuildings(n, day) && n.lastTick < 0) {
        // erster Durchlauf: Zustand der aktuellen Tageszeit herstellen (Geschäftszeit, Abend, Nacht)
        for (let k = Math.max(0, aligned - MINUTES_PER_DAY); k <= aligned; k += BUILDING_TICK) for (const b of Object.values(n.buildings)) tickBuilding(b, k);
        n.lastTick = aligned;
        n.lastDay = day;
      }
      // Gebäude fortschreiben (höchstens zwei Tage nachholen)
      if (n.lastTick < aligned) {
        const from = Math.max(n.lastTick + BUILDING_TICK, aligned - 2 * MINUTES_PER_DAY);
        for (let k = from - (from % BUILDING_TICK); k <= aligned; k += BUILDING_TICK) for (const b of Object.values(n.buildings)) tickBuilding(b, k);
        n.lastTick = aligned;
      }
      // Tageswechsel
      if (n.lastDay < day) {
        for (const b of Object.values(n.buildings)) morningUpdate(b, day, () => `nl-${++n.seq}`);
        if (n.wanted.lastDay < day) {
          daily = dailyWanted(n, day, s2.company.reputation, s2.underground.owned, seeded(day * 6007 + 11 + n.wanted.arrests));
          if (daily.check !== 'keine') wantedRecord(n, s2.time, daily.check === 'beschlagnahme' ? 'beschlagnahme' : 'kontrolle', daily.text);
          n.wanted.lastDay = day;
        }
        n.lastDay = day;
      }
      if (s2.underground.owned) for (const m of refreshMissions(n, day)) messages.push({ text: m, kind: 'warning', title: 'Nachtauftrag' });
      for (const m of learnFromTickets(n, s2)) messages.push({ text: `Für später notiert – ${m}`, kind: 'info', title: 'Gebäudewissen' });
      // laufender Einbruch: Eingangsverzögerung, Zufallsereignisse
      const r = n.run;
      if (r) {
        const b = n.buildings[r.buildingId];
        if (r.alarmDeadline !== null && t >= r.alarmDeadline) {
          triggerAlarm(n, r, 'Eingangsverzögerung abgelaufen', s2.time, Math.random);
          messages.push({ text: 'Die Alarmanlage heult los! Die Polizei ist alarmiert.', kind: 'error', title: 'Alarm' });
        }
        for (let m = r.lastEventMinute + 1; m <= t && m <= r.lastEventMinute + 30; m++) {
          const ev = randomSecurityEvent(b, riskFactor(n), seeded(r.started * 31 + m));
          if (!ev) continue;
          r.noise = Math.min(1, r.noise + ev.suspicion);
          if (ev.policeSooner) {
            const eta = t + Math.max(20, policeMinutes(b, riskFactor(n), seeded(m)) - ev.policeSooner);
            r.policeAt = r.policeAt === null ? eta : Math.min(r.policeAt, eta);
          }
          messages.push({ text: ev.text, kind: ev.policeSooner ? 'error' : 'warning', title: ev.title });
        }
        r.lastEventMinute = t;
      }
    });
    const d = daily as ReturnType<typeof dailyWanted> | null;
    if (d && d.check === 'beschlagnahme') {
      st().addTransaction(-d.fine, 'Geldstrafe (Verkehrskontrolle, Hehlerware)', 'underground');
      messages.push({ text: d.text, kind: 'error', title: 'Polizeikontrolle' });
    } else if (d && d.check === 'keller') {
      const heat = d.heat;
      st().updateUnderground((u) => {
        u.risk.heat = Math.min(100, round2(u.risk.heat + heat));
        logEvent(u, 'warnung', 'Hinweise auf deine Firma', d.text);
      });
      messages.push({ text: d.text, kind: 'warning', title: 'Fahndung' });
    } else if (d && d.check === 'ohne-befund') messages.push({ text: d.text, kind: 'info', title: 'Polizeikontrolle' });
    for (const m of messages) notify(m.text, m.kind, m.title);
  } finally {
    processing = false;
  }
}

/** Grundriss des Gebäudes (für die Welt) */
export const layoutOf = (buildingId: string, s: GameState = st()) => NIGHT_LAYOUTS[s.night.buildings[buildingId]?.kind ?? 'buero'];
