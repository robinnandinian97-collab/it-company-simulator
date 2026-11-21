import { gameStore } from '@/state/gameStore';
import type { BuildingState, LootItem, LootType, NightMission, NightObjective, NightRun, NightState } from '@/types/night';
import { BUSINESS_TIERS, LOOT, MISSION_CLIENTS } from '@/data/night';
import { rateFor, round2, seeded } from '@/systems/underground/model';
import { lootValue } from './loot';
import { SECURITY_LABEL } from './security';

/**
 * NightMissionSystem – nächtliche Aufträge aus der Szene (fiktiv).
 *
 * Ziele: bestimmtes Gerät beschaffen, Laptops sammeln, PCs transportieren (schwer, mehrere Gänge), Smartphones
 * sammeln, unentdeckt bleiben (Mindestbeute ohne Entdeckung). Täglich neue Angebote (reproduzierbar je Tag, aber
 * nie gleich): Gebäude, Ziel und Schwierigkeit hängen vom aktuellen Zustand der Gebäude ab (Ausstattung,
 * Sicherheitsstufe, Wachdienst). Ein Auftrag ist gleichzeitig aktiv; er gilt bis zum Ablauf (2 Tage).
 * Prämie in NXC (Wallet), dazu Ruf in der Szene.
 */

const st = () => gameStore.getState();

const TYPE_GROUP: Record<'laptops' | 'pcs' | 'smartphones', LootType[]> = {
  laptops: ['buero-laptop', 'gaming-laptop'],
  pcs: ['business-pc', 'gaming-pc', 'server'],
  smartphones: ['smartphone', 'tablet'],
};

export function objectiveText(o: NightObjective): string {
  switch (o.kind) {
    case 'geraet':
      return `Bestimmtes Gerät beschaffen: ${o.label}`;
    case 'laptops':
      return `${o.count} Laptop(s) sammeln`;
    case 'pcs':
      return `${o.count} PC(s)/Server abtransportieren`;
    case 'smartphones':
      return `${o.count} Smartphone(s)/Tablet(s) sammeln`;
    case 'unentdeckt':
      return `Unentdeckt hinein und hinaus, Beute ab ${o.minValue.toLocaleString('de-DE')} €`;
  }
}

/** Passt ein Gerät zum Sammelziel? */
export const countsFor = (o: NightObjective, it: Pick<LootItem, 'lootType' | 'id'>): boolean =>
  o.kind === 'geraet' ? it.id === o.deviceId : o.kind === 'unentdeckt' ? false : TYPE_GROUP[o.kind].includes(it.lootType);

function difficultyOf(b: BuildingState, weight: number): number {
  return Math.max(1, Math.min(5, Math.round(b.security * 0.8 + (b.guard ? 0.8 : 0) + weight)));
}

/** Angebote eines Tages erzeugen (reine Funktion) */
export function generateMissions(n: NightState, day: number): NightMission[] {
  const rnd = seeded(day * 7919 + 101 + n.wanted.heists * 13);
  const ids = Object.keys(n.buildings);
  if (!ids.length) return [];
  const count = 3 + (BUSINESS_TIERS[n.business.tier]?.missions ?? 0);
  const res: NightMission[] = [];
  const pick = <T>(l: T[]): T => l[Math.floor(rnd() * l.length) % l.length];
  for (let i = 0; i < count * 3 && res.length < count; i++) {
    const b = n.buildings[pick(ids)];
    const avail = b.equipment.filter((d) => !d.taken);
    if (!avail.length) continue;
    const kinds: NightObjective['kind'][] = ['geraet', 'laptops', 'pcs', 'smartphones', 'unentdeckt'];
    const kind = pick(kinds);
    let objective: NightObjective | null = null;
    let weight = 0;
    let value = 0;
    if (kind === 'geraet') {
      const best = [...avail].sort((a, c) => lootValue(c) - lootValue(a))[Math.floor(rnd() * Math.min(2, avail.length))];
      objective = { kind, deviceId: best.id, label: `${best.name} (${LOOT[best.lootType].label})` };
      weight = best.rarity === 'episch' ? 1.5 : best.rarity === 'selten' ? 1 : 0.5;
      value = lootValue(best);
    } else if (kind === 'unentdeckt') {
      const total = avail.reduce((a, d) => a + lootValue(d), 0);
      const minValue = Math.max(300, Math.round((total * (0.25 + rnd() * 0.2)) / 50) * 50);
      objective = { kind, minValue };
      weight = 1 + b.cameras * 0.3;
      value = minValue;
    } else {
      const fit = avail.filter((d) => TYPE_GROUP[kind].includes(d.lootType));
      if (!fit.length) continue;
      const c = Math.max(1, Math.min(fit.length, 1 + Math.floor(rnd() * Math.min(3, fit.length))));
      objective = { kind, count: c };
      weight = (kind === 'pcs' ? 0.6 : 0.2) * c;
      value = fit.slice(0, c).reduce((a, d) => a + lootValue(d), 0);
    }
    if (!objective || res.some((m) => m.buildingId === b.id && m.objective.kind === objective!.kind)) continue;
    const difficulty = difficultyOf(b, weight);
    const eur = 120 * difficulty * difficulty + value * 0.15;
    res.push({
      id: `nm-${day}-${res.length}`,
      title: `${b.name}: ${objectiveText(objective)}`,
      client: pick(MISSION_CLIENTS),
      buildingId: b.id,
      objective,
      difficulty,
      reward: round2(eur / rateFor(day)),
      minRep: Math.max(0, difficulty * 12 - 18),
      offeredDay: day,
      expires: day + 2,
      status: 'angebot',
      progress: 0,
      detected: false,
    });
  }
  return res;
}

/** Neue Angebote für den Tag eintragen, alte Angebote/abgelaufene Aufträge auflösen. Rückgabe: Texte */
export function refreshMissions(n: NightState, day: number): string[] {
  const msgs: string[] = [];
  for (const m of n.missions) {
    if (m.status === 'aktiv' && day > m.expires) {
      m.status = 'gescheitert';
      m.result = 'Frist verstrichen.';
      n.wanted.streetRep = Math.max(0, n.wanted.streetRep - 3);
      msgs.push(`Nachtauftrag „${m.title}“ ist abgelaufen – dein Ruf in der Szene leidet.`);
    }
    if (m.status === 'angebot' && day > m.expires) m.status = 'abgelaufen';
  }
  if (n.missionsDay < day) {
    n.missions = [...n.missions.filter((m) => m.status === 'aktiv' || (m.status !== 'angebot' && m.status !== 'abgelaufen' && day - m.offeredDay < 6)), ...generateMissions(n, day)];
    n.missionsDay = day;
  }
  return msgs;
}

export function acceptBlocked(n: NightState, id: string): string | null {
  const m = n.missions.find((x) => x.id === id);
  if (!m || m.status !== 'angebot') return 'Angebot nicht mehr verfügbar.';
  if (n.missions.some((x) => x.status === 'aktiv')) return 'Du hast bereits einen aktiven Nachtauftrag.';
  if (n.wanted.streetRep < m.minRep) return `Dafür fehlt dir der Ruf in der Szene (${Math.round(n.wanted.streetRep)}/${m.minRep}).`;
  return null;
}

/** Nachtauftrag annehmen */
export function acceptMission(id: string): string | null {
  const s = st();
  const err = acceptBlocked(s.night, id);
  if (err) return err;
  s.updateNight((n) => {
    const m = n.missions.find((x) => x.id === id)!;
    m.status = 'aktiv';
    n.log.unshift({ day: s.time.day, minute: s.time.minute, title: 'Auftrag angenommen', text: `${m.client}: ${m.title} (Schwierigkeit ${m.difficulty}/5, bis Tag ${m.expires})` });
  });
  return null;
}

/** Aktiven Nachtauftrag zurückgeben (kleiner Rufverlust) */
export function abandonMission(): string | null {
  const s = st();
  if (s.night.run) return 'Nicht während eines Einbruchs.';
  const m = s.night.missions.find((x) => x.status === 'aktiv');
  if (!m) return 'Kein aktiver Nachtauftrag.';
  s.updateNight((n) => {
    const x = n.missions.find((y) => y.id === m.id)!;
    x.status = 'gescheitert';
    x.result = 'Zurückgegeben.';
    n.wanted.streetRep = Math.max(0, n.wanted.streetRep - 2);
  });
  return null;
}

export interface MissionOutcome {
  mission: NightMission;
  done: boolean;
  failed: boolean;
  text: string;
}

/**
 * Nach dem Verlassen eines Gebäudes: Fortschritt des aktiven Auftrags auswerten (in updateNight aufrufen).
 * Die Prämie bucht der Aufrufer (Wallet), wenn done = true.
 */
export function evaluateMission(n: NightState, run: NightRun, alarmTriggered: boolean): MissionOutcome | null {
  const m = n.missions.find((x) => x.status === 'aktiv' && x.buildingId === run.buildingId);
  if (!m) return null;
  const o = m.objective;
  if (run.detections > 0 || alarmTriggered) m.detected = true;
  if (o.kind === 'unentdeckt') {
    const value = run.bag.reduce((a, i) => a + lootValue(i), 0);
    if (m.detected) {
      m.status = 'gescheitert';
      m.result = 'Du wurdest entdeckt.';
      return { mission: m, done: false, failed: true, text: `Auftrag gescheitert: ${m.result}` };
    }
    if (value >= o.minValue) {
      m.status = 'erfuellt';
      m.result = `Unentdeckt, Beute ${Math.round(value).toLocaleString('de-DE')} €.`;
      return { mission: m, done: true, failed: false, text: `Auftrag erfüllt: ${m.result}` };
    }
    return { mission: m, done: false, failed: false, text: `Noch nicht genug Beute (${Math.round(value).toLocaleString('de-DE')} von ${o.minValue.toLocaleString('de-DE')} €) – unentdeckt zurückkommen und mehr holen.` };
  }
  m.progress += run.bag.filter((i) => countsFor(o, i)).length;
  const need = o.kind === 'geraet' ? 1 : o.count;
  if (m.progress >= need) {
    m.status = 'erfuellt';
    m.result = o.kind === 'geraet' ? 'Gerät beschafft.' : `${m.progress} Gerät(e) geliefert.`;
    return { mission: m, done: true, failed: false, text: `Auftrag erfüllt: ${m.result}` };
  }
  return { mission: m, done: false, failed: false, text: `Fortschritt: ${m.progress}/${need}.` };
}

export const difficultyLabel = (d: number): string => `${'◆'.repeat(d)}${'◇'.repeat(5 - d)} (${SECURITY_LABEL[d]})`;
