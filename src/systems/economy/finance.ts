import { gameStore, type GameState, type MonthReport } from '@/state/gameStore';
import { DAYS_PER_MONTH, MONTHLY_COSTS } from '@/data/economy';
import { BASE_RATE, EMPLOYER_RATE } from '@/data/staff';
import { CUSTOMERS } from '@/data/customers';
import { formatMoney, uid } from '@/core/format';
import { notify } from '@/core/events';
import type { Employee, Loan } from '@/types/domain';
import { contractBonus, expansionMonthly } from '@/systems/company/expansion';
import { fleetMonthly } from '@/systems/field/fieldservice';
import { undergroundMonthly } from '@/systems/underground/underground';

/**
 * Finanzen: Personalkosten, Kredite (Annuitätendarlehen), Dispozinsen,
 * Wartungsverträge, Stundensatz und Monatsabschluss mit GuV und Steuervorauszahlung.
 */
const round = (v: number): number => Math.round(v * 100) / 100;

export const TAX_RATE = 0.3;
export const OVERDRAFT_RATE_PA = 12;
export const EARLY_REPAY_FEE = 0.01;

export const monthOfDay = (day: number): number => Math.floor((day - 1) / DAYS_PER_MONTH) + 1;
export const monthStartDay = (month: number): number => (month - 1) * DAYS_PER_MONTH + 1;

// ---------------------------------------------------------------- Personal
export const employerCost = (gross: number): number => round(gross * (1 + EMPLOYER_RATE));

/** Beschäftigungstage im Monat bis einschließlich `untilDay` */
export function daysEmployed(e: Employee, month: number, untilDay: number): number {
  const from = Math.max(e.hiredDay, monthStartDay(month));
  return Math.max(0, Math.min(DAYS_PER_MONTH, untilDay - from + 1));
}

/** Anteiliges Bruttogehalt eines Monats */
export function proRataGross(e: Employee, month: number, untilDay: number): number {
  return round((e.salaryPerMonth * daysEmployed(e, month, untilDay)) / DAYS_PER_MONTH);
}

export function monthlyGross(s: GameState): number {
  return s.company.employees.reduce((a, e) => a + e.salaryPerMonth, 0);
}

// ---------------------------------------------------------------- Preis
export const priceFactor = (s: GameState = gameStore.getState()): number => (s.economy.hourlyRate || BASE_RATE) / BASE_RATE;

export function setHourlyRate(rate: number): void {
  gameStore.getState().updateEconomy((e) => void (e.hourlyRate = rate));
}

// ---------------------------------------------------------------- Kredite
/** Monatliche Rate eines Annuitätendarlehens */
export function annuity(principal: number, ratePa: number, months: number): number {
  const r = ratePa / 100 / 12;
  if (r === 0) return round(principal / months);
  return round((principal * r) / (1 - Math.pow(1 + r, -months)));
}

/** Kreditangebot der Hausbank – abhängig von Stufe, Reputation und bestehenden Krediten */
export function loanOffer(s: GameState = gameStore.getState()): { max: number; rate: number } {
  const open = s.economy.loans.reduce((a, l) => a + l.remaining, 0);
  const limit = 5000 + s.company.level * 5000 + s.company.reputation * 100;
  const max = Math.max(0, Math.floor((limit - open) / 500) * 500);
  const rate = Math.max(4.5, Math.round((9.5 - s.company.reputation * 0.05 - s.company.level * 0.25) * 10) / 10);
  return { max, rate };
}

export function takeLoan(amount: number, months: number): string | null {
  const s = gameStore.getState();
  const offer = loanOffer(s);
  if (!Number.isFinite(amount) || amount < 1000) return 'Mindestbetrag 1.000 €.';
  if (amount > offer.max) return `Die Bank gewährt derzeit höchstens ${formatMoney(offer.max)}.`;
  if (![6, 12, 24, 36].includes(months)) return 'Laufzeit: 6, 12, 24 oder 36 Monate.';
  const loan: Loan = { id: uid('loan'), principal: amount, rate: offer.rate, months, remaining: amount, payment: annuity(amount, offer.rate, months), paidMonths: 0, startDay: s.time.day };
  s.updateEconomy((e) => void e.loans.push(loan));
  s.addTransaction(amount, `Darlehen Hausbank (${offer.rate.toLocaleString('de-DE')} % p. a., ${months} Monate)`, 'loan');
  notify(`${formatMoney(amount)} gutgeschrieben · Rate ${formatMoney(loan.payment)} pro Monat`, 'success', 'Kredit ausgezahlt');
  return null;
}

/** Sondertilgung: Restschuld + 1 % Vorfälligkeitsentschädigung */
export function repayLoan(id: string): string | null {
  const s = gameStore.getState();
  const loan = s.economy.loans.find((l) => l.id === id);
  if (!loan) return 'Kredit nicht gefunden.';
  const fee = round(loan.remaining * EARLY_REPAY_FEE);
  if (s.company.money < loan.remaining + fee) return `Für die Ablösung brauchst du ${formatMoney(loan.remaining + fee)}.`;
  s.addTransaction(-loan.remaining, 'Sondertilgung Darlehen', 'loan');
  s.addTransaction(-fee, 'Vorfälligkeitsentschädigung (1 %)', 'interest');
  s.updateEconomy((e) => void (e.loans = e.loans.filter((l) => l.id !== id)));
  s.setFlag('loan-repaid');
  notify('Der Kredit ist vollständig abgelöst.', 'success', 'Kredit');
  return null;
}

/** Tilgungsplan (Zins/Tilgung je Monat) */
export function amortization(loan: Loan): { month: number; interest: number; principal: number; rest: number }[] {
  const rows = [];
  let rest = loan.principal;
  const r = loan.rate / 100 / 12;
  for (let m = 1; m <= loan.months; m++) {
    const interest = round(rest * r);
    const principal = round(Math.min(rest, loan.payment - interest));
    rest = round(rest - principal);
    rows.push({ month: m, interest, principal, rest });
  }
  return rows;
}

// ---------------------------------------------------------------- Wartungsverträge
export const contractFee = (customerId: string): number => {
  const c = CUSTOMERS.find((x) => x.id === customerId);
  return Math.max(149, Math.round(((c?.employees ?? 5) * 14) / 5) * 5);
};

/** Wie viele Verträge kann das Team betreuen? Inhaber 1, je Mitarbeiter im IT-Betrieb 3 */
export function contractCapacity(s: GameState = gameStore.getState()): number {
  return 1 + s.company.employees.filter((e) => e.duty === 'betrieb' && !e.training).length * 3 + contractBonus(s);
}

export function offerContract(customerId: string): string | null {
  const s = gameStore.getState();
  const cs = s.customers[customerId];
  if (!cs || (cs.status !== 'kunde' && cs.status !== 'stammkunde')) return 'Verträge nur mit bestehenden Kunden (mindestens ein abgeschlossener Auftrag).';
  if (s.economy.contracts.some((c) => c.customerId === customerId)) return 'Mit diesem Kunden besteht bereits ein Wartungsvertrag.';
  if (cs.satisfaction < 60) return `Der Kunde lehnt ab – seine Zufriedenheit (${Math.round(cs.satisfaction)}) reicht nicht. Überzeuge ihn zuerst mit pünktlichen Aufträgen.`;
  const fee = Math.round(contractFee(customerId) * priceFactor(s));
  s.updateEconomy((e) => void e.contracts.push({ customerId, fee, since: s.time.day }));
  const name = CUSTOMERS.find((c) => c.id === customerId)?.name ?? customerId;
  notify(`${name} zahlt ab jetzt ${formatMoney(fee)} pro Monat.`, 'success', 'Wartungsvertrag abgeschlossen');
  gameStore.getState().setFlag('contract-signed');
  return null;
}

export function cancelContract(customerId: string): void {
  gameStore.getState().updateEconomy((e) => void (e.contracts = e.contracts.filter((c) => c.customerId !== customerId)));
}

// ---------------------------------------------------------------- Sicherheitslizenzen
export const SEC_LICENSES = { mfa: 40, edr: 120, mailSandbox: 60 } as const;
export const AWARENESS_COST = 450;

/** Monatliche Lizenzen für Schutzmaßnahmen der eigenen Firma */
export function securityLicenses(s: GameState): { label: string; amount: number }[] {
  const sec = s.srv.own?.sec;
  if (!sec) return [];
  const rows: { label: string; amount: number }[] = [];
  if (sec.mfa) rows.push({ label: 'Lizenz MFA (Authenticator, Fernzugriff)', amount: SEC_LICENSES.mfa });
  if (sec.edr) rows.push({ label: 'Lizenz Endpoint-Schutz (EDR)', amount: SEC_LICENSES.edr });
  if (sec.mailSandbox) rows.push({ label: 'Lizenz Mailfilter mit Sandbox', amount: SEC_LICENSES.mailSandbox });
  return rows;
}

// ---------------------------------------------------------------- Monatsabschluss
/** Monatliche Fixkosten (Prognose für einen vollen Monat) */
export function monthlyFixedRows(s: GameState): { label: string; amount: number }[] {
  const rows = MONTHLY_COSTS.map((c) => ({ label: c.label, amount: c.monthly }));
  rows.push(...expansionMonthly(s));
  rows.push(...fleetMonthly(s));
  rows.push(...undergroundMonthly(s));
  const gross = monthlyGross(s);
  if (gross > 0) {
    rows.push({ label: 'Bruttogehälter', amount: round(gross) });
    rows.push({ label: 'Arbeitgeberanteile Sozialversicherung (21 %)', amount: round(gross * EMPLOYER_RATE) });
  }
  for (const l of securityLicenses(s)) rows.push(l);
  const loans = s.economy.loans.reduce((a, l) => a + Math.min(l.payment, l.remaining + l.remaining * (l.rate / 1200)), 0);
  if (loans > 0) rows.push({ label: 'Kreditraten (Zins + Tilgung)', amount: round(loans) });
  return rows;
}

const OPERATING_EXCLUDED = new Set(['start', 'loan', 'tax']);

/** Umsatz und Kosten eines Monats aus den Buchungen (Kredite und Steuern sind nicht erfolgswirksam) */
export function monthFigures(s: GameState, month: number): { revenue: number; costs: Record<string, number>; profit: number } {
  let revenue = 0;
  const costs: Record<string, number> = {};
  for (const t of s.company.transactions) {
    if (monthOfDay(t.day) !== month || OPERATING_EXCLUDED.has(t.category)) continue;
    if (t.amount >= 0) revenue += t.amount;
    else costs[t.category] = round((costs[t.category] ?? 0) - t.amount);
  }
  const total = Object.values(costs).reduce((a, b) => a + b, 0);
  return { revenue: round(revenue), costs, profit: round(revenue - total) };
}

/** Buchungen am Ende eines Monats (Tag `day` ist der letzte Tag des Monats) */
export function closeMonth(day: number): void {
  const month = monthOfDay(day);
  const st = () => gameStore.getState();
  const book = (amount: number, label: string, cat: Parameters<GameState['addTransaction']>[2]) => {
    if (Math.abs(amount) >= 0.01) st().addTransaction(round(amount), label, cat, day);
  };

  // Fixkosten
  for (const c of MONTHLY_COSTS) book(-c.monthly, `${c.label} – Monat ${month}`, c.id === 'rent' ? 'rent' : 'misc');

  for (const l of securityLicenses(st())) book(-l.amount, `${l.label} – Monat ${month}`, 'misc');
  // Gebäudeausbau (Miete/Wartung) und Keller – bisher nur in der Prognose (monthlyFixedRows) enthalten
  for (const r of expansionMonthly(st())) book(-r.amount, `${r.label} – Monat ${month}`, r.label.startsWith('Miete') ? 'rent' : 'misc');
  for (const r of undergroundMonthly(st())) book(-r.amount, `${r.label} – Monat ${month}`, 'underground');

  // Gehälter anteilig
  for (const e of st().company.employees) {
    const gross = proRataGross(e, month, day);
    if (gross <= 0) continue;
    const days = daysEmployed(e, month, day);
    book(-gross, `Gehalt ${e.name} – Monat ${month}${days < DAYS_PER_MONTH ? ` (${days} Tage)` : ''}`, 'salary');
    book(-round(gross * EMPLOYER_RATE), `AG-Anteil Sozialversicherung ${e.name}`, 'staff');
  }

  // Kredite
  for (const l of st().economy.loans) {
    const interest = round(l.remaining * (l.rate / 100 / 12));
    const principal = round(Math.min(l.remaining, l.payment - interest));
    book(-interest, `Zinsen Darlehen (${l.rate.toLocaleString('de-DE')} %)`, 'interest');
    book(-principal, 'Tilgung Darlehen', 'loan');
    st().updateEconomy((eco) => {
      const x = eco.loans.find((y) => y.id === l.id)!;
      x.remaining = round(x.remaining - principal);
      x.paidMonths += 1;
      if (x.remaining <= 0.5 || x.paidMonths >= x.months) eco.loans = eco.loans.filter((y) => y.id !== l.id);
    });
    if (!st().economy.loans.some((y) => y.id === l.id)) st().setFlag('loan-repaid');
  }

  // Wartungsverträge
  const cap = contractCapacity(st());
  st().economy.contracts.forEach((c, i) => {
    const name = CUSTOMERS.find((x) => x.id === c.customerId)?.name ?? c.customerId;
    book(c.fee, `Wartungsvertrag ${name} – Monat ${month}`, 'income');
    if (i >= cap) {
      // nicht betreut: Kunde unzufrieden, ggf. Kündigung
      gameStore.setState((state) => {
        const cur = state.customers[c.customerId];
        if (!cur) return {};
        return { customers: { ...state.customers, [c.customerId]: { ...cur, satisfaction: Math.max(0, cur.satisfaction - 15) } } };
      });
      const sat = st().customers[c.customerId]?.satisfaction ?? 0;
      if (sat < 35) {
        cancelContract(c.customerId);
        notify(`${name} hat den Wartungsvertrag gekündigt – niemand hat sich gekümmert.`, 'error', 'Vertrag gekündigt');
      } else notify(`${name} wurde diesen Monat nicht betreut (zu wenig Personal im IT-Betrieb).`, 'warning', 'Wartungsvertrag');
    }
  });

  // Dispozinsen bei negativem Kontostand
  if (st().company.money < 0) book(round(st().company.money * (OVERDRAFT_RATE_PA / 100 / 12)), `Dispozinsen (${OVERDRAFT_RATE_PA} % p. a.)`, 'interest');

  // Ergebnis und Steuervorauszahlung (vereinfacht)
  const fig = monthFigures(st(), month);
  const tax = fig.profit > 0 ? round(fig.profit * TAX_RATE) : 0;
  book(-tax, `Steuervorauszahlung Monat ${month} (vereinfacht 30 % des Gewinns)`, 'tax');
  const report: MonthReport = { month, revenue: fig.revenue, costs: fig.costs, profit: fig.profit, tax };
  st().updateEconomy((e) => {
    e.reports = [...e.reports.filter((r) => r.month !== month), report].slice(-24);
  });
  if (fig.profit > 0) st().setFlag('profit-month');
  notify(
    `Umsatz ${formatMoney(fig.revenue)} · Kosten ${formatMoney(fig.revenue - fig.profit)} · Ergebnis ${formatMoney(fig.profit)}${tax ? ` · Steuern ${formatMoney(tax)}` : ''}`,
    fig.profit >= 0 ? 'success' : 'warning',
    `Monatsabschluss Monat ${month}`,
  );
}
