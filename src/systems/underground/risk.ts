import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney } from '@/core/format';
import type { UgEvent, UgLedgerKind, UndergroundState } from '@/types/domain';
import { HEAT } from '@/data/underground';
import { absNow, itemValue, level, rateFor, round2, seeded } from './model';

/**
 * Risiken des Kellers: Ermittlungsdruck („heat“, 0–100), Ermittlungen, Razzien (Beschlagnahme, Geldstrafe,
 * Schließung, Reputationsverlust) und zufällige Ereignisse. Ausgewertet einmal je Spieltag in `dailyRisk()`.
 *
 * Der Druck steigt bei jeder Aktivität (siehe HEAT und addHeat in model.ts) – umso stärker, je häufiger
 * gehandelt bzw. zugegriffen wird und je höher die Sicherheitsstufe des Ziels ist. Er sinkt täglich.
 */

const st = () => gameStore.getState();

/** Protokolleintrag (im updateUnderground aufrufen) */
export function bookLedger(u: UndergroundState, kind: UgLedgerKind, label: string, nxc: number, eur: number): void {
  const s = st();
  u.wallet = round2(Math.max(0, u.wallet + nxc));
  u.seq += 1;
  u.ledger.unshift({ id: `ugl-${u.seq}`, day: s.time.day, minute: s.time.minute, kind, label, nxc: round2(nxc), eur: round2(eur), wallet: u.wallet });
  // Das Protokoll bleibt vollständig nachvollziehbar; sehr alte Einträge werden in den Summen (totals) geführt
  if (u.ledger.length > 600) u.ledger.length = 600;
}

export function logEvent(u: UndergroundState, kind: UgEvent['kind'], title: string, text: string): void {
  const s = st();
  u.events.unshift({ day: s.time.day, minute: s.time.minute, kind, title, text });
  if (u.events.length > 60) u.events.length = 60;
}

export const isClosed = (u: UndergroundState, day: number): boolean => u.risk.closedUntil >= day;

export function heatLabel(heat: number): string {
  if (heat >= 75) return 'kritisch';
  if (heat >= 50) return 'hoch';
  if (heat >= 25) return 'erhöht';
  return 'gering';
}

/** Ermittlung beginnen (Dauer 2–4 Tage) */
export function startInvestigation(u: UndergroundState, day: number, rnd: () => number): void {
  if (u.risk.investigation) return;
  u.risk.investigation = { since: day, until: day + 2 + Math.floor(rnd() * 3) };
  logEvent(u, 'warnung', 'Ermittlungen laufen', `Ungewöhnliche Aktivitäten sind aufgefallen. Ermittler prüfen Hinweise bis voraussichtlich Tag ${u.risk.investigation.until}. Jetzt lieber die Füße still halten.`);
}

export interface RaidResult {
  seized: number;
  seizedValue: number;
  fine: number;
  walletSeized: number;
  closedDays: number;
  reputation: number;
}

/**
 * Razzia: Beschlagnahme aller als gestohlen gekennzeichneten Gegenstände (Lager, Pakete, Arbeitsbank,
 * Kellerrechner), Teilbeschlagnahme des Wallets, Geldstrafe vom Firmenkonto, vorübergehende Schließung und
 * Reputationsverlust. Danach ist der Druck zurückgesetzt.
 */
export function performRaid(rnd: () => number = Math.random): RaidResult {
  const s = st();
  const day = s.time.day;
  const res: RaidResult = { seized: 0, seizedValue: 0, fine: 0, walletSeized: 0, closedDays: 0, reputation: 0 };
  s.updateUnderground((u) => {
    const heat = u.risk.heat;
    const hot = [...u.stock, ...u.rig, ...u.parcels.flatMap((p) => p.items)].filter((i) => i.stolen);
    res.seized = hot.length;
    res.seizedValue = round2(hot.reduce((a, i) => a + itemValue(i), 0));
    u.stock = u.stock.filter((i) => !i.stolen);
    u.rig = u.rig.filter((i) => !i.stolen);
    for (const p of u.parcels) p.items = p.items.filter((i) => !i.stolen);
    if (u.benchItem && !u.stock.some((i) => i.id === u.benchItem)) u.benchItem = null;
    res.walletSeized = round2(u.wallet * (0.25 + rnd() * 0.15));
    res.fine = Math.round(1500 + heat * 60 + res.seizedValue * 0.5);
    res.closedDays = Math.max(2, 3 + Math.floor(heat / 25) - (level(u, 'security') >= 3 ? 1 : 0));
    res.reputation = 8 + u.risk.raids * 3;
    if (res.walletSeized > 0) bookLedger(u, 'beschlagnahme', 'Beschlagnahme Wallet-Guthaben (Razzia)', -res.walletSeized, 0);
    bookLedger(u, 'strafe', `Geldstrafe Ermittlungsverfahren (${res.seized} Gegenstände beschlagnahmt)`, 0, -res.fine);
    u.totals.fines = round2(u.totals.fines + res.fine);
    u.totals.seized = round2(u.totals.seized + res.seizedValue + res.walletSeized * rateFor(day));
    u.risk.raids += 1;
    u.risk.heat = 15;
    u.risk.activity = 0;
    u.risk.investigation = null;
    u.risk.closedUntil = day + res.closedDays - 1;
    logEvent(
      u,
      'razzia',
      'Razzia im Keller',
      `${res.seized} Gegenstände (Wert ${formatMoney(res.seizedValue)}) und ${res.walletSeized.toLocaleString('de-DE')} NXC beschlagnahmt, Geldstrafe ${formatMoney(res.fine)}. Der Keller ist bis einschließlich Tag ${u.risk.closedUntil} versiegelt.`,
    );
  });
  s.addTransaction(-res.fine, 'Geldstrafe aus Ermittlungsverfahren (Keller)', 'underground');
  s.addReputation(-res.reputation);
  s.addMail({
    id: `mail-ug-raid-${day}-${s.underground.risk.raids}`,
    from: 'Staatsanwaltschaft (fiktiv) <poststelle@justiz.example>',
    subject: 'Durchsuchung und Beschlagnahme – Bescheid',
    day,
    time: formatClock(s.time.minute),
    body: [
      'Im Rahmen eines Ermittlungsverfahrens wurden Ihre Kellerräume durchsucht.',
      `Beschlagnahmt: ${res.seized} Gegenstände sowie ein Teil des Wallet-Guthabens. Festgesetzte Geldstrafe: ${formatMoney(res.fine)}.`,
      `Die Räume bleiben ${res.closedDays} Tage versiegelt.`,
    ],
  });
  sound('alarm');
  notify(`Beschlagnahmt: ${res.seized} Gegenstände · Geldstrafe ${formatMoney(res.fine)} · Keller ${res.closedDays} Tage versiegelt · Reputation −${res.reputation}`, 'error', 'Razzia im Keller');
  return res;
}

/** Tägliche Auswertung für einen abgeschlossenen bzw. begonnenen Tag. `report` = Meldungen anzeigen */
export function dailyRisk(day: number, report: boolean): void {
  const rnd = seeded(day * 3313 + 17 + st().underground.risk.raids * 7);
  let raid = false;
  const messages: { text: string; kind: 'info' | 'warning' | 'success'; title: string }[] = [];
  st().updateUnderground((u) => {
    const r = u.risk;
    // Abklingen: während laufender Ermittlungen nur halb so schnell
    const decay = (HEAT.dailyDecay + HEAT.decayPerSecurity * level(u, 'security')) * (r.investigation ? 0.5 : 1);
    r.heat = round2(Math.max(0, r.heat - decay));
    r.activity = round2(r.activity * 0.6);

    if (r.investigation) {
      if (day >= r.investigation.until) {
        const chance = r.heat >= HEAT.raidFrom ? 0.35 + r.heat / 200 : 0;
        if (rnd() < chance && !isClosed(u, day)) raid = true;
        else {
          r.investigation = null;
          logEvent(u, 'info', 'Ermittlungen eingestellt', 'Die Ermittler haben nichts Verwertbares gefunden – vorerst.');
          messages.push({ text: 'Die Ermittlungen wurden eingestellt.', kind: 'success', title: 'Keller' });
        }
      }
    } else if (r.heat >= HEAT.investigationFrom && rnd() < (r.heat - 30) / 140) {
      startInvestigation(u, day, rnd);
      messages.push({ text: `Es wird gegen unbekannt ermittelt (bis etwa Tag ${r.investigation!.until}). Halte dich mit Aktivitäten zurück.`, kind: 'warning', title: 'Ermittlungen' });
    }

    // Zufällige Ereignisse
    if (!raid && rnd() < 0.14) {
      const e = rnd();
      if (e < 0.3 && r.heat > 5) {
        r.heat = round2(Math.max(0, r.heat - 8));
        logEvent(u, 'ereignis', 'Tipp aus der Szene', 'Ein Kontakt hat gewarnt, welche Händler beobachtet werden. Der Ermittlungsdruck sinkt.');
        messages.push({ text: 'Ein Tipp aus der Szene senkt den Ermittlungsdruck.', kind: 'info', title: 'Keller' });
      } else if (e < 0.55) {
        r.heat = Math.min(100, round2(r.heat + 6));
        logEvent(u, 'ereignis', 'Händler aufgeflogen', 'Ein Händler, bei dem du gekauft hast, wurde festgenommen. Der Ermittlungsdruck steigt.');
        messages.push({ text: 'Ein Händler ist aufgeflogen – der Ermittlungsdruck steigt.', kind: 'warning', title: 'Keller' });
      } else if (e < 0.8) {
        const late = u.orders.filter((o) => o.status === 'unterwegs');
        for (const o of late) o.eta += 1440;
        if (late.length) {
          logEvent(u, 'ereignis', 'Kurier verspätet', `${late.length} Sendung(en) verspäten sich um einen Tag.`);
          messages.push({ text: `${late.length} Sendung(en) verspäten sich um einen Tag.`, kind: 'info', title: 'Keller' });
        }
      } else {
        // besonders lohnendes Ziel taucht auf
        const t = u.targets.find((x) => x.status === 'offen');
        if (t) {
          t.balance = round2(t.balance * 1.8);
          logEvent(u, 'ereignis', 'Dickes Wallet', `„${t.label}“ hat frisches Guthaben erhalten (${t.balance.toLocaleString('de-DE')} NXC).`);
        }
      }
    }
  });
  if (raid) performRaid(rnd);
  else if (report) for (const m of messages) notify(m.text, m.kind, m.title);
}

/** absolute Spielminute → kurzer Text (für Lieferzeiten) */
export function etaText(eta: number, now: number): string {
  const day = Math.floor(eta / 1440) + 1;
  const left = eta - now;
  if (left <= 0) return 'fällig';
  return `Tag ${day}, ${formatClock(eta % 1440)}`;
}

export { absNow };
