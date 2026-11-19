import type { GameState } from '@/state/gameStore';
import { formatClock, formatMoney } from '@/core/format';
import { notify } from '@/core/events';
import type { Candidate, Employee, SkillId } from '@/types/domain';
import { BASE_RATE, EMPLOYER_RATE, JOB_AD_COST, ONBOARDING_COST, RATE_RANGE, ROLES, SKILLS, SKILL_LABEL, TRAININGS, marketSalary, roleDef, traitDef } from '@/data/staff';
import { DAYS_PER_MONTH } from '@/data/economy';
import { DUTY_LABEL, dismiss, hire, interview, maxStaff, moraleTarget, noticeTerms, postJobAd, raise, setAuto, setDuty, skillRange, startTraining, talk } from '@/systems/staff/staff';
import { amortization, annuity, contractCapacity, employerCost, loanOffer, monthFigures, monthOfDay, priceFactor, repayLoan, setHourlyRate, takeLoan } from '@/systems/economy/finance';
import { monthlyFixed } from '@/systems/economy/economy';
import { formatAbs } from '@/systems/tickets/tickets';
import { h, icon } from '../dom';

/**
 * Firmenmenü: Personal (Team, Bewerbermarkt) und erweiterte Finanzen
 * (Preisgestaltung, Kredite, Monatsabschlüsse).
 */
export interface StaffUi {
  confirm: string;
  loanAmount: number;
  loanMonths: number;
  training: Record<string, string>;
}

type Ctx = { s: GameState; rerender(): void; staffUi: StaffUi };

const money = (v: number) => formatMoney(v);
const pill = (text: string, tone = '', title?: string) => h('span', { class: `mg-pill ${tone}`, title }, text);
const bar = (value: number, max: number, tone = '') => h('div', { class: `mg-bar ${tone}` }, h('div', { style: `width:${Math.max(0, Math.min(100, (value / max) * 100))}%` }));
const card = (title: string | null, ...children: (Node | string | null)[]) => h('section', { class: 'mg-card' }, title ? h('h3', {}, title) : null, ...children);
const table = (headers: string[], rows: (string | Node)[][], align: ('l' | 'r')[] = [], empty = 'Keine Einträge.') =>
  rows.length
    ? h('div', { class: 'mg-table-wrap' }, h('table', { class: 'mg-table' }, h('thead', {}, h('tr', {}, ...headers.map((x, i) => h('th', { class: align[i] === 'r' ? 'r' : '' }, x)))), h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h('td', { class: align[i] === 'r' ? 'r' : '' }, c)))))))
    : h('div', { class: 'mg-empty' }, empty);
const learn = (topic: string, text: string) => h('div', { class: 'learn' }, h('div', { class: 'lh' }, icon('bulb', 15), `Wissen: ${topic}`), h('p', {}, text));

/** Aktion ausführen, Fehler als Hinweis zeigen */
const act = (c: Ctx, fn: () => string | null | void) => {
  const err = fn();
  if (typeof err === 'string' && err) notify(err, 'warning', 'Hinweis');
  c.rerender();
};

const moraleTone = (m: number) => (m >= 60 ? 'ok' : m >= 35 ? 'warn' : 'err');
const moraleText = (m: number) => (m >= 75 ? 'sehr zufrieden' : m >= 60 ? 'zufrieden' : m >= 45 ? 'neutral' : m >= 30 ? 'unzufrieden' : 'frustriert');

function skillGrid(skills: Partial<Record<SkillId, number>>, exact: boolean): HTMLElement {
  return h(
    'div',
    { class: 'mg-skills st-skills' },
    ...SKILLS.map((k) => {
      const v = skills[k] ?? 0;
      return h('div', { class: 'mg-skill' }, h('div', { class: 'row' }, h('span', {}, SKILL_LABEL[k]), h('span', { class: 'mg-muted' }, exact ? String(Math.round(v)) : skillRange(v))), exact ? bar(v, 100) : h('div', { class: 'mg-bar st-range' }, h('div', { style: `margin-left:${Math.max(0, Math.floor((v - 15) / 5) * 5)}%;width:30%` })));
    }),
  );
}

// ================================================================ Mitarbeiter
function employeeCard(c: Ctx, e: Employee): HTMLElement {
  const { s } = c;
  const market = marketSalary(e.roleId, e.skills, e.experience);
  const terms = noticeTerms(e, s.time.day);
  const t = e.task ? s.tickets.find((x) => x.id === e.task!.ticketId) : undefined;
  const status = e.training
    ? `Auf Weiterbildung bis ${formatAbs(e.training.until)}`
    : e.task
      ? `Bearbeitet ${t?.number ?? 'ein Ticket'} („${t?.title ?? ''}“) · fertig ca. ${formatClock(e.task.end % 1440)}`
      : e.duty === 'betrieb'
        ? 'Betreut die eigene IT und die Wartungsverträge'
        : e.autoAssign
          ? 'Frei – übernimmt passende neue Anfragen selbstständig'
          : 'Frei – wartet auf Zuweisung (Ticket → „Übergeben“)';
  const trainSel = h('select', { class: 'mg-select', 'aria-label': 'Weiterbildung wählen' }, ...TRAININGS.map((tr) => h('option', { value: tr.id }, `${tr.label} · ${money(tr.cost)} · ${tr.days} T. · +${tr.gain} ${SKILL_LABEL[tr.skill]}`)));
  trainSel.value = c.staffUi.training[e.id] ?? TRAININGS[0].id;
  trainSel.addEventListener('change', () => (c.staffUi.training[e.id] = trainSel.value));
  const dutySel = h('select', { class: 'mg-select', 'aria-label': 'Aufgabenbereich' }, ...(['tickets', 'betrieb'] as const).map((d) => h('option', { value: d }, DUTY_LABEL[d])));
  dutySel.value = e.duty;
  dutySel.addEventListener('change', () => act(c, () => setDuty(e.id, dutySel.value as Employee['duty'])));
  const auto = h('input', { type: 'checkbox', checked: e.autoAssign, disabled: e.duty !== 'tickets' });
  auto.addEventListener('change', () => act(c, () => setAuto(e.id, (auto as HTMLInputElement).checked)));
  const confirming = c.staffUi.confirm === e.id;
  return h(
    'div',
    { class: 'st-emp' },
    h(
      'div',
      { class: 'st-emp-head' },
      h('span', { class: 'st-avatar', style: `background:${e.shirt}` }, e.name.split(' ').map((p) => p[0]).join('')),
      h('div', { class: 'st-emp-title' }, h('b', {}, e.name), h('div', { class: 'mg-muted' }, `${e.role} · Platz ${e.seat + 1} · seit Tag ${e.hiredDay}`)),
      h(
        'div',
        { class: 'st-pills' },
        terms.probation ? pill('Probezeit', 'accent') : null,
        e.leavingDay ? pill(`kündigt zum Tag ${e.leavingDay}`, 'err') : null,
        ...e.traits.map((tr) => pill(traitDef(tr).label, tr === 'unzuverlaessig' ? 'warn' : '', traitDef(tr).effect)),
      ),
    ),
    h('div', { class: 'st-status' }, icon(e.task ? 'target' : e.training ? 'book' : 'check', 14), status),
    h(
      'div',
      { class: 'st-cols' },
      h(
        'div',
        {},
        h('div', { class: 'mg-skill' }, h('div', { class: 'row' }, h('span', {}, 'Zufriedenheit'), h('span', { class: 'mg-muted' }, `${Math.round(e.morale)} · ${moraleText(e.morale)} (Tendenz ${Math.round(moraleTarget(e, s))})`)), bar(e.morale, 100, moraleTone(e.morale))),
        skillGrid(e.skills, true),
      ),
      h(
        'div',
        { class: 'st-side' },
        table(
          ['', ''],
          [
            ['Bruttogehalt', money(e.salaryPerMonth)],
            ['Arbeitgeberkosten', money(employerCost(e.salaryPerMonth))],
            ['Marktüblich', h('span', { class: e.salaryPerMonth < market * 0.92 ? 'neg' : '' }, money(market))],
            ['Qualifikation', `${e.qualification}${e.experience ? `, ${e.experience} J. Erfahrung` : ''}`],
            ['Erledigt / gescheitert', `${e.stats.done} / ${e.stats.failed}`],
          ],
          ['l', 'r'],
        ),
      ),
    ),
    h(
      'div',
      { class: 'st-actions' },
      h('label', { class: 'st-field' }, h('span', {}, 'Aufgabenbereich'), dutySel),
      h('label', { class: 'st-check', title: 'Übernimmt passende neue Anfragen ohne Rückfrage (8–18 Uhr)' }, auto, h('span', {}, 'selbstständig Tickets annehmen')),
    ),
    h(
      'div',
      { class: 'st-actions' },
      h('button', { class: 'btn mg-small', onclick: () => { const text = talk(e.id); if (text) notify(text, 'info', 'Mitarbeitergespräch'); c.rerender(); }, disabled: e.lastTalkDay === s.time.day }, 'Gespräch führen'),
      h('button', { class: 'btn mg-small', disabled: e.roleId === 'azubi', onclick: () => act(c, () => raise(e.id, 5)) }, '+5 % Gehalt'),
      h('button', { class: 'btn mg-small', disabled: e.roleId === 'azubi', onclick: () => act(c, () => raise(e.id, 10)) }, '+10 % Gehalt'),
      trainSel,
      h('button', { class: 'btn mg-small', disabled: !!e.task || !!e.training, onclick: () => act(c, () => startTraining(e.id, trainSel.value)) }, 'Weiterbildung buchen'),
      confirming
        ? h('button', { class: 'btn mg-small danger', onclick: () => { c.staffUi.confirm = ''; act(c, () => dismiss(e.id)); } }, `Wirklich kündigen? (${terms.weeks} Wochen Frist · ${money(terms.cost)})`)
        : h('button', { class: 'btn mg-small', onclick: () => { c.staffUi.confirm = e.id; c.rerender(); } }, 'Kündigen …'),
    ),
  );
}

function candidateCard(c: Ctx, cand: Candidate, full: boolean): HTMLElement {
  const { s } = c;
  const def = roleDef(cand.roleId);
  const market = marketSalary(cand.roleId, cand.skills, cand.experience);
  return h(
    'div',
    { class: 'st-cand' },
    h(
      'div',
      { class: 'st-emp-head' },
      h('span', { class: 'st-avatar', style: `background:${cand.shirt}` }, cand.name.split(' ').map((p) => p[0]).join('')),
      h('div', { class: 'st-emp-title' }, h('b', {}, cand.name), h('div', { class: 'mg-muted' }, `${def.label} · ${cand.qualification}${cand.experience ? ` · ${cand.experience} J. Erfahrung` : ''}`)),
      h('div', { class: 'st-pills' }, ...(cand.interviewed ? cand.traits.map((tr) => pill(traitDef(tr).label, tr === 'unzuverlaessig' ? 'warn' : '', traitDef(tr).effect)) : [pill('Eigenschaften: im Gespräch erfahren', 'muted')])),
    ),
    skillGrid(cand.skills, cand.interviewed),
    h(
      'div',
      { class: 'st-actions' },
      h('span', {}, `Gehaltswunsch ${money(cand.salary)} brutto`, h('span', { class: 'mg-muted' }, ` · AG-Kosten ${money(employerCost(cand.salary))} · Markt ${money(market)} · Bewerbung gültig bis Tag ${cand.expiresDay}`)),
    ),
    h(
      'div',
      { class: 'st-actions' },
      h('button', { class: 'btn mg-small', disabled: cand.interviewed, onclick: () => act(c, () => interview(cand.id)) }, cand.interviewed ? '✓ Gespräch geführt' : 'Vorstellungsgespräch (1 Std.)'),
      h('button', { class: 'btn mg-small primary', disabled: full || s.company.money < ONBOARDING_COST, title: full ? 'Alle verfügbaren Plätze sind belegt' : '', onclick: () => act(c, () => hire(cand.id)) }, `Einstellen (Onboarding ${money(ONBOARDING_COST)})`),
    ),
  );
}

export function staffSection(c: Ctx, ownSkillsCard: HTMLElement): HTMLElement[] {
  const { s } = c;
  const emps = s.company.employees;
  const max = maxStaff(s);
  const full = emps.length >= max;
  const cost = emps.reduce((a, e) => a + employerCost(e.salaryPerMonth), 0);
  const avgMorale = emps.length ? Math.round(emps.reduce((a, e) => a + e.morale, 0) / emps.length) : 0;
  const doneByTeam = s.tickets.filter((t) => t.closedBy).length;
  const kpis = h(
    'div',
    { class: 'mg-kpis' },
    h('div', { class: 'mg-kpi' }, h('div', { class: 'k' }, 'Team'), h('div', { class: 'v' }, `${emps.length} / ${max}`), h('div', { class: 's' }, `Plätze auf Stufe ${s.company.level} (max. 4)`)),
    h('div', { class: 'mg-kpi' }, h('div', { class: 'k' }, 'Personalkosten / Monat'), h('div', { class: 'v' }, money(cost)), h('div', { class: 's' }, 'inkl. 21 % Arbeitgeberanteil')),
    h('div', { class: `mg-kpi ${emps.length && avgMorale < 40 ? 'warn' : ''}` }, h('div', { class: 'k' }, 'Ø Zufriedenheit'), h('div', { class: 'v' }, emps.length ? String(avgMorale) : '–'), h('div', { class: 's' }, emps.length ? moraleText(avgMorale) : 'noch kein Team')),
    h('div', { class: 'mg-kpi' }, h('div', { class: 'k' }, 'Vom Team gelöst'), h('div', { class: 'v' }, String(doneByTeam)), h('div', { class: 's' }, 'Tickets')),
    h('div', { class: 'mg-kpi' }, h('div', { class: 'k' }, 'Wartungsverträge'), h('div', { class: 'v' }, `${s.economy.contracts.length} / ${contractCapacity(s)}`), h('div', { class: 's' }, 'betreut / Kapazität')),
  );
  const team = card(
    'Team',
    emps.length ? h('div', { class: 'st-list' }, ...emps.map((e) => employeeCard(c, e))) : h('div', { class: 'mg-empty' }, `Noch keine Angestellten. Auf Stufe ${s.company.level} kannst du ${max} Person${max > 1 ? 'en' : ''} einstellen.`),
  );
  const ads = h('div', { class: 'st-ads' }, ...ROLES.map((r) => h('button', { class: 'btn mg-small', title: r.description, disabled: s.company.money < JOB_AD_COST, onclick: () => act(c, () => postJobAd(r.id)) }, `${r.label}`)));
  const market = card(
    'Bewerbermarkt',
    h('p', { class: 'mg-muted' }, `Stellenanzeige im Jobportal: ${money(JOB_AD_COST)} – liefert sofort drei Bewerbungen. Initiativbewerbungen kommen alle paar Tage von selbst. Fähigkeiten siehst du vor dem Gespräch nur als Spanne.`),
    ads,
    s.staff.candidates.length ? h('div', { class: 'st-list' }, ...[...s.staff.candidates].reverse().map((x) => candidateCard(c, x, full))) : h('div', { class: 'mg-empty' }, 'Keine offenen Bewerbungen.'),
    full ? h('div', { class: 'mg-muted' }, `Alle ${max} Plätze dieser Stufe sind belegt. Mit der nächsten Unternehmensstufe kommt ein Platz dazu.`) : null,
  );
  return [
    kpis,
    team,
    market,
    h(
      'div',
      { class: 'mg-grid2' },
      ownSkillsCard,
      card(
        'Personal & Arbeitsrecht',
        learn('Arbeitgeberkosten', `Zum Bruttogehalt zahlt der Arbeitgeber rund ${Math.round(EMPLOYER_RATE * 100)} % Sozialversicherungsanteile (Renten-, Kranken-, Pflege-, Arbeitslosen- und Unfallversicherung, Umlagen). 3.000 € brutto kosten also ca. ${money(employerCost(3000))}.`),
        learn('Kündigungsfristen', 'In der Probezeit (max. 6 Monate) gilt eine Frist von zwei Wochen, danach mindestens vier Wochen zum 15. oder Monatsende (§ 622 BGB). Wer freigestellt wird, erhält sein Gehalt bis zum Ende der Frist.'),
        learn('Mitarbeiterbindung', 'Zufriedenheit hängt vor allem von fairer Bezahlung, Wertschätzung (Gespräche) und Entwicklung (Weiterbildung) ab. Eine Neubesetzung kostet oft mehrere Monatsgehälter.'),
      ),
    ),
  ];
}

// ================================================================ Finanzen
export function financeSection(c: Ctx): HTMLElement[] {
  const { s } = c;
  // ---- Preisgestaltung
  const rate = s.economy.hourlyRate || BASE_RATE;
  const factor = priceFactor(s);
  const opts: number[] = [];
  for (let r = RATE_RANGE.min; r <= RATE_RANGE.max; r += RATE_RANGE.step) opts.push(r);
  const rateSel = h('select', { class: 'mg-select', 'aria-label': 'Stundensatz' }, ...opts.map((r) => h('option', { value: String(r) }, `${r} €/Std.${r === BASE_RATE ? ' (Marktdurchschnitt)' : ''}`)));
  rateSel.value = String(rate);
  rateSel.addEventListener('change', () => act(c, () => setHourlyRate(Number(rateSel.value))));
  const fixed = monthlyFixed(s).reduce((a, r) => a + r.amount, 0);
  const billable = (1 + s.company.employees.length) * 120 * 0.7;
  const breakEven = Math.ceil(fixed / billable);
  const pricing = card(
    'Preisgestaltung',
    h('div', { class: 'st-actions' }, h('span', {}, 'Stundensatz (netto) '), rateSel),
    table(
      ['Wirkung', ''],
      [
        ['Vergütung neuer Aufträge', `× ${factor.toFixed(2).replace('.', ',')}`],
        ['Häufigkeit neuer Anfragen', factor > 1 ? `ca. ${Math.round((1 - 1 / factor ** 2) * 100)} % seltener` : factor < 1 ? `ca. ${Math.round((1 / factor ** 2 - 1) * 100)} % häufiger` : 'normal'],
        ['Kundenzufriedenheit je Auftrag', `${-Math.round((factor - 1) * 15) >= 0 ? '+' : ''}${-Math.round((factor - 1) * 15)}`],
        ['Kostendeckender Satz (Schätzung)', `${breakEven} €/Std.`],
      ],
      ['l', 'r'],
    ),
    learn('Stundensatz kalkulieren', `Kostendeckend ist: monatliche Fixkosten ÷ verrechenbare Stunden. Bei ${Math.round(billable)} verrechenbaren Stunden (70 % Auslastung) und ${money(fixed)} Fixkosten sind das ${breakEven} €/Std. – plus Gewinnaufschlag und Risiko. Zu teuer kostet Aufträge, zu billig kostet Substanz.`),
  );

  // ---- Kredite
  const offer = loanOffer(s);
  const ui = c.staffUi;
  ui.loanAmount = Math.min(Math.max(1000, ui.loanAmount), Math.max(1000, offer.max));
  const amount = h('input', { class: 'mg-select', type: 'number', min: 1000, max: offer.max, step: 500, value: String(ui.loanAmount), 'aria-label': 'Kreditbetrag' });
  amount.addEventListener('change', () => { ui.loanAmount = Math.round(Number((amount as HTMLInputElement).value) / 500) * 500 || 1000; c.rerender(); });
  amount.addEventListener('keydown', (e) => e.stopPropagation());
  const months = h('select', { class: 'mg-select', 'aria-label': 'Laufzeit' }, ...[6, 12, 24, 36].map((m) => h('option', { value: String(m) }, `${m} Monate`)));
  months.value = String(ui.loanMonths);
  months.addEventListener('change', () => { ui.loanMonths = Number(months.value); c.rerender(); });
  const pay = annuity(ui.loanAmount, offer.rate, ui.loanMonths);
  const totalInterest = Math.round((pay * ui.loanMonths - ui.loanAmount) * 100) / 100;
  const loans = card(
    'Kredite (Hausbank)',
    h('p', { class: 'mg-muted' }, `Kreditrahmen ${money(offer.max)} · Zinssatz ${offer.rate.toLocaleString('de-DE')} % p. a. (besser mit höherer Stufe und Reputation)`),
    h(
      'div',
      { class: 'st-actions' },
      amount,
      months,
      h('button', { class: 'btn mg-small primary', disabled: offer.max < 1000, onclick: () => act(c, () => takeLoan(ui.loanAmount, ui.loanMonths)) }, 'Kredit aufnehmen'),
    ),
    h('div', { class: 'mg-muted' }, `Monatliche Rate ${money(pay)} · Zinsen gesamt ${money(totalInterest)} · Rückzahlung am Monatsende`),
    table(
      ['Darlehen', 'Zins', 'Rate', 'Restschuld', 'Bezahlt', ''],
      s.economy.loans.map((l) => [money(l.principal), `${l.rate.toLocaleString('de-DE')} %`, money(l.payment), money(l.remaining), `${l.paidMonths} / ${l.months}`, h('button', { class: 'btn mg-small', title: `Restschuld + 1 % Vorfälligkeitsentschädigung`, onclick: () => act(c, () => repayLoan(l.id)) }, 'Sondertilgung')]),
      ['l', 'r', 'r', 'r', 'r', 'r'],
      'Keine laufenden Kredite.',
    ),
    s.economy.loans[0]
      ? h('details', { class: 'st-details' }, h('summary', {}, 'Tilgungsplan des ersten Kredits'), table(['Monat', 'Zinsen', 'Tilgung', 'Restschuld'], amortization(s.economy.loans[0]).slice(0, 12).map((r) => [String(r.month), money(r.interest), money(r.principal), money(r.rest)]), ['l', 'r', 'r', 'r']))
      : null,
    learn('Annuitätendarlehen', 'Die Rate bleibt jeden Monat gleich. Am Anfang besteht sie vor allem aus Zinsen, später überwiegend aus Tilgung. Ein Kredit lohnt sich, wenn die Investition (z. B. ein Mitarbeiter) mehr einbringt, als Zinsen kosten. Ein negativer Kontostand kostet 12 % Dispozinsen.'),
  );

  // ---- Monatsabschlüsse
  const cur = monthOfDay(s.time.day);
  const live = monthFigures(s, cur);
  const row = (label: string, revenue: number, costs: Record<string, number>, profit: number, tax: number | null) => [
    label,
    money(revenue),
    money(-((costs.salary ?? 0) + (costs.staff ?? 0))),
    money(-((costs.rent ?? 0) + (costs.misc ?? 0) + (costs.power ?? 0))),
    money(-(costs.hardware ?? 0)),
    money(-(costs.interest ?? 0)),
    h('b', { class: profit < 0 ? 'neg' : 'pos' }, money(profit)),
    tax === null ? h('span', { class: 'mg-muted' }, 'offen') : money(-tax),
  ];
  const reports = card(
    'Monatsabschlüsse (vereinfachte GuV)',
    table(
      ['Monat', 'Umsatz', 'Personal', 'Miete, Strom & Sonstiges', 'Hardware', 'Zinsen', 'Ergebnis', 'Steuern'],
      [...[...s.economy.reports].reverse().map((r) => row(`Monat ${r.month}`, r.revenue, r.costs, r.profit, r.tax)), row(`Monat ${cur} (laufend, Tag ${((s.time.day - 1) % DAYS_PER_MONTH) + 1})`, live.revenue, live.costs, live.profit, null)],
      ['l', 'r', 'r', 'r', 'r', 'r', 'r', 'r'],
    ),
    learn('Gewinn- und Verlustrechnung', 'Die GuV stellt Erträge und Aufwendungen eines Zeitraums gegenüber. Kreditauszahlungen und Tilgungen sind keine Erträge bzw. Aufwendungen – nur die Zinsen. Auf den Gewinn fallen Gewerbe- und Körperschaftsteuer an (hier vereinfacht 30 %, monatlich vorausgezahlt).'),
  );
  return [pricing, loans, reports];
}

/** Hinweis für das Dashboard: Personal */
export const staffKpiText = (s: GameState): string => `${s.company.employees.length} / ${maxStaff(s)} Plätze (Stufe ${s.company.level})`;
export { ONBOARDING_COST };
