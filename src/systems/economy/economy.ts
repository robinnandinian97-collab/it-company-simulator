import { gameStore, type GameState } from '@/state/gameStore';
import { DAYS_PER_MONTH, POWER } from '@/data/economy';
import { closeMonth, monthlyFixedRows } from './finance';
import { expansionPower } from '@/systems/company/expansion';
import { undergroundPower } from '@/systems/underground/underground';
import { formatMoney } from '@/core/format';
import { notify } from '@/core/events';

/**
 * Wirtschaftssystem: bucht laufende Kosten und berechnet Kennzahlen.
 *
 * - Strom wird am Ende jedes Spieltags gebucht (Tag → Tag + 1).
 * - Miete, Internet, Versicherung und Gehälter am Ende jedes 30. Tages.
 * - Der Kapitalverlauf wird am Tagesende festgehalten.
 * Mehrere übersprungene Tage (z. B. durch lange Tests) werden nacheinander nachgebucht.
 */

/** Stromkosten pro Tag inkl. Wirkung des Energiesparpakets */
export function dailyPower(s: GameState): { total: number; areas: { label: string; kwh: number; cost: number }[] } {
  const factor = s.upgrades.includes('energy-led') ? 0.8 : 1;
  const areas = [...POWER.areas, ...expansionPower(s), ...undergroundPower(s)].map((a) => {
    const kwh = a.kwhPerDay * factor;
    return { label: a.label, kwh, cost: round(kwh * POWER.pricePerKwh) };
  });
  return { total: round(areas.reduce((sum, a) => sum + a.cost, 0)), areas };
}

/** Monatliche Fixkosten inkl. Personal (mit Arbeitgeberanteil) und Kreditraten */
export function monthlyFixed(s: GameState): { label: string; amount: number }[] {
  return monthlyFixedRows(s);
}

/** Durchschnittliche Kosten pro Tag (Strom + anteilige Monatskosten) */
export function dailyBurn(s: GameState): number {
  const monthly = monthlyFixed(s).reduce((sum, r) => sum + r.amount, 0);
  return round(dailyPower(s).total + monthly / DAYS_PER_MONTH);
}

/** Wie viele Tage reicht das Kapital ohne Einnahmen? */
export function runwayDays(s: GameState): number {
  const burn = dailyBurn(s);
  return burn > 0 ? Math.max(0, Math.floor(s.company.money / burn)) : Infinity;
}

/** Einnahmen und Ausgaben eines Tages (Startkapital zählt nicht als Umsatz) */
export function dayFigures(s: GameState, day: number): { income: number; expenses: number } {
  let income = 0;
  let expenses = 0;
  for (const t of s.company.transactions) {
    if (t.day !== day || t.category === 'start' || (t.category === 'loan' && t.amount > 0)) continue;
    if (t.amount >= 0) income += t.amount;
    else expenses += -t.amount;
  }
  return { income: round(income), expenses: round(expenses) };
}

export function dayOfMonth(day: number): number {
  return ((day - 1) % DAYS_PER_MONTH) + 1;
}

export function monthOf(day: number): number {
  return Math.floor((day - 1) / DAYS_PER_MONTH) + 1;
}

let processing = false;

/** Abrechnung für alle abgeschlossenen Tage durchführen (idempotent). */
export function processEconomy(): void {
  if (processing) return;
  const s0 = gameStore.getState();
  if (s0.mode === 'boot' || s0.mode === 'menu') return;
  if (s0.time.day <= s0.economy.lastBilledDay) return;
  processing = true;
  try {
    const first = s0.economy.lastBilledDay;
    const last = gameStore.getState().time.day - 1;
    // Beim Nachbuchen mehrerer Tage nur den letzten Tag ausführlich melden
    for (let d = first; d <= last; d++) closeDay(d, d === last, last - first + 1);
  } finally {
    processing = false;
  }
}

function closeDay(day: number, report: boolean, totalDays: number): void {
  const s = gameStore.getState();
  const power = dailyPower(s);
  s.addTransaction(-power.total, `Strom Tag ${day} (${power.areas.reduce((a, b) => a + b.kwh, 0).toFixed(1)} kWh)`, 'power', day);

  if (day % DAYS_PER_MONTH === 0) closeMonth(day);

  gameStore.getState().recordCapital(day);
  gameStore.getState().setLastBilledDay(day + 1);

  if (!report) return;
  const after = gameStore.getState();
  const fig = dayFigures(after, day);
  notify(
    totalDays > 1
      ? `${totalDays} Tage abgerechnet (bis Tag ${day}) · Kapital ${formatMoney(after.company.money)}`
      : `Einnahmen ${formatMoney(fig.income)} · Ausgaben ${formatMoney(fig.expenses)} · Kapital ${formatMoney(after.company.money)}`,
    'info',
    `Tagesabschluss Tag ${day}`,
  );
  if (after.company.money < 0) {
    notify('Dein Geschäftskonto ist im Minus! Nimm Aufträge an oder senke die Kosten.', 'error', 'Liquidität');
  } else if (runwayDays(after) < 14) {
    notify(`Das Kapital reicht ohne Einnahmen nur noch etwa ${runwayDays(after)} Tage.`, 'warning', 'Liquidität');
  }
}

const round = (v: number): number => Math.round(v * 100) / 100;
