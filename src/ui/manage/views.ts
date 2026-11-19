import { xpForLevel, type BuiltPc, type GameState, type ItemLocation } from '@/state/gameStore';
import type { Settings } from '@/state/settings';
import { formatClock, formatMoney, weekday } from '@/core/format';
import { CUSTOMERS, STATUS_LABEL, customerAvailable } from '@/data/customers';
import { EXPANSIONS, FURNITURE, type FurnitureType } from '@/data/expansion';
import { buyBlocked, buyFurniture, contractBonus, freeSlots, hasSecondBench, installed, inventoryCount, leaseBlocked, leaseRoom, seatIds, storageCapacity } from '@/systems/company/expansion';
import { maxStaff } from '@/systems/staff/staff';
import { VEHICLES, type VehicleType } from '@/data/fleet';
import { buyVehicle, buyVehicleBlocked, cargoUsed, placeName, vehicleDef } from '@/systems/field/fieldservice';
import { STAGE_LABEL as REPAIR_STAGE, deviceTitle } from '@/systems/repair/devices';
import { HARDWARE, KIND_LABEL, stockName } from '@/data/hardware';
import { KNOWLEDGE } from '@/data/knowledge';
import { HOSTS } from '@/data/network';
import { DIAGNOSTICS } from '@/data/diagnostics';
import { REPUTATION_TIERS, UPGRADES, DAYS_PER_MONTH, reputationTier } from '@/data/economy';
import { MISSIONS, currentMission } from '@/systems/missions/missions';
import { dailyBurn, dailyPower, dayFigures, dayOfMonth, monthOf, monthlyFixed, runwayDays } from '@/systems/economy/economy';
import { roomAt } from '@/world/layout';
import { settingsView } from '../Menus';
import { clear, h, icon } from '../dom';
import { SERIES, groupedBars, lineChart } from './charts';
import { newTicketUiState, ticketBoard } from '../tickets/ticketView';
import { SLA_HOURS } from '@/systems/tickets/tickets';
import { financeSection, staffKpiText, staffSection, type StaffUi } from './staffViews';
import { wholesaleSection, wholesaleTeaser, type ShopUi } from './wholesaleView';
import { cancelContract, contractCapacity, contractFee, offerContract, priceFactor } from '@/systems/economy/finance';
import { notify } from '@/core/events';
import { ACHIEVEMENTS, isUnlocked } from '@/systems/achievements';
import { EXERCISES } from '@/systems/network/exercises';
import { ALL_SERVER_EXERCISES } from '@/systems/server/tasks';
import { formatPlayTime } from '@/core/format';
import { BASEMENT } from '@/data/underground';
import { basementBlocked, buyBasement } from '@/systems/underground/underground';

const ticketUi = newTicketUiState();

export type Section =
  | 'dashboard'
  | 'orders'
  | 'customers'
  | 'employees'
  | 'finance'
  | 'inventory'
  | 'wholesale'
  | 'lab'
  | 'knowledge'
  | 'development'
  | 'stats'
  | 'settings';

export interface ViewCtx {
  s: GameState;
  go(section: Section): void;
  /** Bauteil aus dem Lager nehmen. Gibt eine Fehlermeldung oder null zurück. */
  takeFromStock(componentId: string): string | null;
  buyUpgrade(id: string): void;
  buyHardware(id: string): void;
  builtPcs(): BuiltPc[];
  items(): { id: string; name: string; componentId?: string; loc: ItemLocation | null; available: boolean }[];
  itemOnTestStation(): string | null;
  onSettingsChange(patch: Partial<Settings>): void;
  ui: { customer: string; finCategory: string; article: string };
  staffUi: StaffUi;
  shopUi: ShopUi;
  rerender(): void;
}

// ---------------------------------------------------------------- Bausteine
const page = (title: string, sub: string, ...children: (Node | null)[]) =>
  h('div', { class: 'mg-page' }, h('div', { class: 'mg-head' }, h('h2', {}, title), h('div', { class: 'mg-sub' }, sub)), ...children);

const card = (title: string | null, ...children: (Node | string | null)[]) =>
  h('section', { class: 'mg-card' }, title ? h('h3', {}, title) : null, ...children);

const kpi = (label: string, value: string, sub?: string, iconName?: string, tone?: 'ok' | 'warn' | 'err') =>
  h(
    'div',
    { class: `mg-kpi ${tone ?? ''}` },
    h('div', { class: 'k' }, iconName ? icon(iconName, 14) : null, label),
    h('div', { class: 'v' }, value),
    sub ? h('div', { class: 's' }, sub) : null,
  );

const table = (headers: string[], rows: (string | Node)[][], opts: { empty?: string; align?: ('l' | 'r')[] } = {}) => {
  if (!rows.length) return h('div', { class: 'mg-empty' }, opts.empty ?? 'Keine Einträge.');
  const al = (i: number) => (opts.align?.[i] === 'r' ? 'r' : '');
  return h(
    'div',
    { class: 'mg-table-wrap' },
    h(
      'table',
      { class: 'mg-table' },
      h('thead', {}, h('tr', {}, ...headers.map((x, i) => h('th', { class: al(i) }, x)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h('td', { class: al(i) }, c))))),
    ),
  );
};

const bar = (value: number, max: number, tone = '') =>
  h('div', { class: `mg-bar ${tone}` }, h('div', { style: `width:${Math.max(0, Math.min(100, (value / max) * 100))}%` }));

const pill = (text: string, tone = '') => h('span', { class: `mg-pill ${tone}` }, text);

const money = (v: number) => formatMoney(v);
const signed = (v: number) => h('span', { class: v < 0 ? 'neg' : 'pos' }, formatMoney(v));

function capitalPoints(s: GameState) {
  const hist = [...s.economy.capitalHistory].sort((a, b) => a.day - b.day);
  const pts = hist.map((c) => ({ x: c.day, y: c.money, label: c.day === 0 ? 'Gründung' : `Ende Tag ${c.day}` }));
  pts.push({ x: s.time.day - 1 + s.time.minute / 1440, y: s.company.money, label: `Jetzt (Tag ${s.time.day}, ${formatClock(s.time.minute)})` });
  return pts;
}

// ---------------------------------------------------------------- Dashboard
export function dashboard(c: ViewCtx): HTMLElement {
  const { s } = c;
  const hour = Math.floor(s.time.minute / 60);
  const greeting = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const today = dayFigures(s, s.time.day);
  const active = s.tickets.filter((t) => t.status === 'in_bearbeitung').length;
  const open = s.tickets.filter((t) => t.status === 'offen').length;
  const mission = currentMission(s);
  const toMonthEnd = DAYS_PER_MONTH - dayOfMonth(s.time.day);
  const runway = runwayDays(s);

  const kpis = h(
    'div',
    { class: 'mg-kpis' },
    kpi('Firmenkapital', money(s.company.money), `Reicht ca. ${runway === Infinity ? '∞' : runway} Tage`, 'euro', s.company.money < 0 ? 'err' : runway < 14 ? 'warn' : undefined),
    kpi('Reputation', `${s.company.reputation} / 100`, reputationTier(s.company.reputation), 'star'),
    kpi('Aktive Aufträge', String(active), active ? 'in Bearbeitung' : 'keine in Bearbeitung', 'target'),
    kpi('Offene Tickets', String(open), open ? 'warten auf dich' : 'alles erledigt', 'info'),
    kpi('Mitarbeiter', String(s.company.employees.length), staffKpiText(s), 'building'),
    kpi('Tagesumsatz', money(today.income), `Ausgaben heute ${money(today.expenses)}`, 'level'),
    kpi('Unternehmensstufe', `Stufe ${s.company.level}`, `${s.company.xp} / ${xpForLevel(s.company.level)} XP`, 'level'),
  );

  const lastTx = s.company.transactions.slice(0, 5).map((t) => [`Tag ${t.day}, ${formatClock(t.minute)}`, t.label, signed(t.amount)]);
  const deliveryDone = s.progress.flags.includes('delivery-stored');
  const agenda = [
    [s.progress.flags.includes('delivery-arrived') ? (deliveryDone ? '✓' : '!') : '09:30', 'Hardware-Lieferung (Büro-Express)', deliveryDone ? 'eingelagert' : s.progress.flags.includes('delivery-arrived') ? 'steht am Empfang' : 'erwartet'],
    ['24:00', 'Tagesabschluss & Stromabrechnung', money(-dailyPower(s).total)],
    [`in ${toMonthEnd} T.`, `Monatsabschluss Monat ${monthOf(s.time.day)}`, money(-monthlyFixed(s).reduce((a, r) => a + r.amount, 0))],
  ];

  return page(
    `${greeting}, Chef`,
    `${s.company.name} · ${weekday(s.time.day)}, Tag ${s.time.day} · ${formatClock(s.time.minute)} Uhr`,
    kpis,
    h(
      'div',
      { class: 'mg-grid2' },
      card('Kapitalverlauf', lineChart(capitalPoints(s), { title: 'Firmenkapital', format: money, xLabel: (x) => (x <= 0 ? 'Start' : `Tag ${Math.ceil(x)}`) })),
      h(
        'div',
        { class: 'mg-stack' },
        card(
          'Aktuelles Ziel',
          mission
            ? h('div', { class: 'mg-goal' }, h('b', {}, mission.title + (mission.progress ? ` (${mission.progress(s)})` : '')), h('p', {}, mission.description), h('div', { class: 'mg-muted' }, `Belohnung: ${mission.xp} XP · +${mission.reputation} Reputation`))
            : h('p', {}, 'Alle aktuellen Ziele sind erledigt.'),
        ),
        card('Heute', table(['Wann', 'Was', ''], agenda, { align: ['l', 'l', 'r'] })),
      ),
    ),
    card('Letzte Buchungen', table(['Zeitpunkt', 'Buchung', 'Betrag'], lastTx, { align: ['l', 'l', 'r'] }), h('button', { class: 'btn mg-link', onclick: () => c.go('finance') }, 'Alle Finanzen →')),
  );
}

// ---------------------------------------------------------------- Aufträge
export function orders(c: ViewCtx): HTMLElement {
  const { s } = c;
  const open = s.tickets.filter((t) => t.status === 'offen').length;
  const active = s.tickets.filter((t) => t.status === 'in_bearbeitung').length;
  const done = s.tickets.filter((t) => t.status === 'geloest').length;
  const revenue = s.tickets.reduce((a, t) => a + (t.closed?.paid ?? 0), 0);
  return page(
    'Aufträge',
    `${open} Anfragen · ${active} in Bearbeitung · ${done} abgeschlossen · Umsatz aus Tickets ${money(revenue)}`,
    ticketBoard({ where: 'menu', ui: ticketUi, rerender: c.rerender }),
    card(
      null,
      h(
        'div',
        { class: 'learn' },
        h('div', { class: 'lh' }, icon('bulb', 15), 'Wissen: Ticketsysteme & SLA'),
        h(
          'p',
          {},
          `Ein Ticket dokumentiert eine Störung vollständig: Wer meldet was, wie dringend, welche Schritte wurden unternommen und was war die Ursache. Die Priorität bestimmt die vereinbarte Lösungszeit (Service Level Agreement) – hier: kritisch ${SLA_HOURS.kritisch} h, hoch ${SLA_HOURS.hoch} h, normal ${SLA_HOURS.normal} h, niedrig ${SLA_HOURS.niedrig} h.`,
        ),
      ),
    ),
  );
}

// ---------------------------------------------------------------- Kunden
/** Geräte des Kunden aus der Geräteannahme mit Reparaturstatus */
function deviceBox(s: ViewCtx['s'], customerId: string): HTMLElement[] {
  const list = s.devices.list.filter((d) => d.customerId === customerId);
  if (!list.length) return [];
  return [
    h('h4', {}, 'Geräte in Reparatur'),
    table(
      ['Gerät', 'Ticket', 'Status'],
      list
        .slice()
        .reverse()
        .map((d) => [deviceTitle(d), s.tickets.find((t) => t.id === d.ticketId)?.number ?? '–', REPAIR_STAGE[d.stage]]),
    ),
  ];
}

export function customers(c: ViewCtx): HTMLElement {
  const { s } = c;
  const selected = CUSTOMERS.find((cu) => cu.id === c.ui.customer) ?? CUSTOMERS[0];
  const list = h(
    'div',
    { class: 'mg-list' },
    ...CUSTOMERS.map((cu) => {
      const st = s.customers[cu.id]?.status ?? 'lead';
      return h(
        'button',
        { class: `mg-list-item ${cu.id === selected.id ? 'active' : ''}`, onclick: () => { c.ui.customer = cu.id; c.rerender(); } },
        h('div', { class: 't' }, cu.name),
        h('div', { class: 'm' }, cu.branch, ' · ', customerAvailable(s.company.level, cu) ? pill(STATUS_LABEL[st], st === 'interessent' ? 'accent' : st === 'lead' ? '' : 'ok') : pill(`Großkunde ab Stufe ${cu.minLevel}`, 'warn')),
      );
    }),
  );
  const cs = s.customers[selected.id];
  const detail = card(
    selected.name,
    h('div', { class: 'mg-muted' }, selected.branch),
    table(
      ['', ''],
      [
        ['Status', STATUS_LABEL[cs?.status ?? 'lead']],
        ['Ansprechpartner', selected.contact],
        ['Adresse', selected.address],
        ['Mitarbeitende', String(selected.employees)],
        ['Im Kundenstamm seit', `Tag ${cs?.since ?? 1}`],
      ],
    ),
    h('h4', {}, 'Zufriedenheit'),
    bar(cs?.satisfaction ?? 50, 100),
    h('h4', {}, 'IT-Ausstattung (Erstgespräch)'),
    h('ul', { class: 'mg-ul' }, ...selected.infrastructure.map((i) => h('li', {}, i))),
    h('h4', {}, 'Notizen'),
    h('p', {}, selected.notes),
    ...deviceBox(s, selected.id),
    contractBox(c, selected.id),
  );
  const counts = (['lead', 'interessent', 'kunde', 'stammkunde'] as const).map((st) => `${CUSTOMERS.filter((cu) => (s.customers[cu.id]?.status ?? 'lead') === st).length} ${STATUS_LABEL[st]}`);
  return page('Kunden', `${counts.join(' · ')} · Wartungsverträge ${s.economy.contracts.length} (Kapazität ${contractCapacity(s)})`, h('div', { class: 'mg-split' }, list, detail));
}

function contractBox(c: ViewCtx, customerId: string): HTMLElement {
  const { s } = c;
  const ct = s.economy.contracts.find((x) => x.customerId === customerId);
  const box = h('div', { class: 'mg-contract' }, h('h4', {}, 'Wartungsvertrag'));
  if (ct) {
    box.append(
      h('p', {}, `Seit Tag ${ct.since} · ${money(ct.fee)} pro Monat (wird am Monatsende berechnet).`),
      h('button', { class: 'btn mg-small', onclick: () => { cancelContract(customerId); c.rerender(); } }, 'Vertrag beenden'),
    );
  } else {
    const fee = Math.round(contractFee(customerId) * priceFactor(s));
    box.append(
      h('p', { class: 'mg-muted' }, `Monatliche Pauschale für Überwachung, Updates und Support: ${money(fee)}. Voraussetzung: Kunde (abgeschlossener Auftrag) mit Zufriedenheit ab 60. Jeder Vertrag braucht Betreuung – du selbst schaffst einen, jede Person im IT-Betrieb drei weitere.`),
      h('button', { class: 'btn mg-small primary', onclick: () => { const err = offerContract(customerId); if (err) notify(err, 'warning', 'Wartungsvertrag'); c.rerender(); } }, 'Wartungsvertrag anbieten'),
    );
  }
  return box;
}

// ---------------------------------------------------------------- Mitarbeiter
function ownSkills(s: GameState): [string, number][] {
  const insp = s.progress.inspected;
  const count = (p: string) => insp.filter((i) => i.startsWith(p)).length;
  const tested = s.progress.flags.filter((f) => f.startsWith('tested:')).length;
  const clamp = (v: number) => Math.min(100, Math.round(v));
  return [
    ['Hardware', clamp(15 + count('hw:') * 6 + tested * 8)],
    ['Netzwerk', clamp(15 + count('net:') * 6 + (s.progress.flags.includes('ping-srv') ? 15 : 0))],
    ['Server & Rechenzentrum', clamp(10 + (count('rack:') + count('dc:')) * 7)],
    ['IT-Support', clamp(15 + Math.min(30, s.stats.interactions / 4))],
    ['IT-Sicherheit', clamp(10 + (s.progress.flags.includes('serverroom-unlocked') ? 10 : 0) + count('doc:') * 10 + (insp.includes('kb:dsgvo') ? 15 : 0))],
    ['Fachwissen (gelesen)', clamp((count('kb:') / KNOWLEDGE.length) * 100)],
  ];
}

export function employees(c: ViewCtx): HTMLElement {
  const { s } = c;
  const skills = ownSkills(s);
  const own = card(
    'Du – Inhaber & Techniker',
    h('div', { class: 'mg-muted' }, `Unternehmensstufe ${s.company.level} · Arbeitsplatz WS-01 im Hauptbüro`),
    h('div', { class: 'mg-skills' }, ...skills.map(([k, v]) => h('div', { class: 'mg-skill' }, h('div', { class: 'row' }, h('span', {}, k), h('span', { class: 'mg-muted' }, String(v))), bar(v, 100)))),
    h('p', { class: 'mg-muted' }, 'Deine Fähigkeiten wachsen durch praktische Arbeit: Hardware untersuchen und testen, Netzwerkdiagnose, Wissensartikel lesen.'),
  );
  return page('Mitarbeiter', `${s.company.employees.length} Angestellte · Inhaber arbeitet selbst mit`, ...staffSection({ s, rerender: c.rerender, staffUi: c.staffUi }, own));
}

// ---------------------------------------------------------------- Finanzen
const CATEGORY_LABEL: Record<string, string> = {
  all: 'Alle',
  start: 'Startkapital',
  income: 'Einnahmen',
  rent: 'Miete',
  power: 'Strom',
  hardware: 'Hardware',
  salary: 'Gehälter',
  staff: 'Personal (sonstige)',
  loan: 'Kredit',
  interest: 'Zinsen',
  tax: 'Steuern',
  misc: 'Sonstiges',
  underground: 'Keller',
};

export function finance(c: ViewCtx): HTMLElement {
  const { s } = c;
  const today = dayFigures(s, s.time.day);
  const power = dailyPower(s);
  const fixed = monthlyFixed(s);
  const fixedSum = fixed.reduce((a, r) => a + r.amount, 0);
  const burn = dailyBurn(s);
  const runway = runwayDays(s);
  const totalIncome = s.company.transactions.filter((t) => t.amount > 0 && t.category !== 'start').reduce((a, t) => a + t.amount, 0);
  const totalExpense = s.company.transactions.filter((t) => t.amount < 0).reduce((a, t) => a - t.amount, 0);

  const days: number[] = [];
  for (let d = Math.max(1, s.time.day - 6); d <= s.time.day; d++) days.push(d);
  const groups = days.map((d) => {
    const f = dayFigures(s, d);
    return { label: d === s.time.day ? 'Heute' : `Tag ${d}`, values: [f.income, f.expenses] as [number, number] };
  });

  const cat = c.ui.finCategory;
  const select = h('select', { class: 'mg-select', 'aria-label': 'Kategorie filtern' }, ...Object.entries(CATEGORY_LABEL).map(([k, v]) => h('option', { value: k }, v)));
  select.value = cat;
  select.addEventListener('change', () => {
    c.ui.finCategory = select.value;
    c.rerender();
  });
  const tx = s.company.transactions.filter((t) => cat === 'all' || t.category === cat).slice(0, 40);

  return page(
    'Finanzen',
    `Monat ${monthOf(s.time.day)}, Tag ${dayOfMonth(s.time.day)} von ${DAYS_PER_MONTH}`,
    h(
      'div',
      { class: 'mg-kpis' },
      kpi('Firmenkapital', money(s.company.money), undefined, 'euro', s.company.money < 0 ? 'err' : undefined),
      kpi('Einnahmen heute', money(today.income)),
      kpi('Ausgaben heute', money(today.expenses)),
      kpi('Kosten pro Tag (Ø)', money(burn), 'Strom + anteilige Fixkosten'),
      kpi('Reichweite', runway === Infinity ? '∞' : `${runway} Tage`, 'ohne neue Einnahmen', undefined, runway < 14 ? 'warn' : undefined),
      kpi('Gesamt', money(totalIncome - totalExpense), `${money(totalIncome)} Einnahmen · ${money(totalExpense)} Ausgaben`),
    ),
    h(
      'div',
      { class: 'mg-grid2' },
      card('Kapitalverlauf', lineChart(capitalPoints(s), { title: 'Firmenkapital', format: money, xLabel: (x) => (x <= 0 ? 'Start' : `Tag ${Math.ceil(x)}`) })),
      card(
        'Einnahmen und Ausgaben (7 Tage)',
        groupedBars(groups, [{ name: 'Einnahmen', color: SERIES.blue }, { name: 'Ausgaben', color: SERIES.orange }], { title: 'Einnahmen und Ausgaben', format: money }),
      ),
    ),
    h(
      'div',
      { class: 'mg-grid2' },
      card(
        'Fixkosten pro Monat',
        table(['Position', 'Betrag'], [...fixed.map((r) => [r.label, money(-r.amount)]), [h('b', {}, 'Summe'), h('b', {}, money(-fixedSum))]], { align: ['l', 'r'] }),
        h('div', { class: 'mg-muted' }, `Fällig am Ende von Tag ${monthOf(s.time.day) * DAYS_PER_MONTH} (in ${DAYS_PER_MONTH - dayOfMonth(s.time.day)} Tagen).`),
      ),
      card(
        'Strom pro Tag',
        table(['Bereich', 'kWh', 'Kosten'], [...power.areas.map((a) => [a.label, a.kwh.toFixed(1), money(-a.cost)]), [h('b', {}, 'Summe'), '', h('b', {}, money(-power.total))]], { align: ['l', 'r', 'r'] }),
        h('div', { class: 'mg-muted' }, `Arbeitspreis 0,32 €/kWh${s.upgrades.includes('energy-led') ? ' · Energiesparpaket aktiv (−20 %)' : ''}`),
      ),
    ),
    ...financeSection({ s, rerender: c.rerender, staffUi: c.staffUi }),
    card(
      'Buchungen',
      h('div', { class: 'mg-toolbar' }, h('label', {}, 'Kategorie '), select),
      table(['Zeitpunkt', 'Buchung', 'Kategorie', 'Betrag'], tx.map((t) => [`Tag ${t.day}, ${formatClock(t.minute)}`, t.label, CATEGORY_LABEL[t.category] ?? t.category, signed(t.amount)]), { align: ['l', 'l', 'l', 'r'], empty: 'Keine Buchungen in dieser Kategorie.' }),
    ),
  );
}

// ---------------------------------------------------------------- Inventar
function locationText(loc: ItemLocation | null): string {
  if (!loc) return 'Ursprungsort';
  if (loc.loc === 'hand') return 'In deiner Hand';
  if (loc.loc === 'gone') return 'eingelagert';
  return roomAt(loc.x, loc.z)?.name ?? 'unbekannt';
}

export function inventory(c: ViewCtx): HTMLElement {
  const { s } = c;
  const entries = Object.entries(s.inventory).filter(([, n]) => n > 0);
  const totalValue = entries.reduce((a, [id, n]) => a + (HARDWARE[id]?.price ?? 0) * n, 0);
  const rows = entries.map(([id, n]) => {
    const hw = HARDWARE[id];
    const btn = h('button', { class: 'btn mg-small', disabled: !hw, title: hw ? 'Bauteil als Karton in die Hand nehmen' : 'Verbrauchsmaterial wird automatisch verwendet' }, 'Entnehmen');
    btn.addEventListener('click', () => {
      const err = c.takeFromStock(id);
      if (err) {
        btn.textContent = err;
        btn.setAttribute('disabled', '');
      }
    });
    return [stockName(id), hw ? KIND_LABEL[hw.kind] : 'Material', String(n), hw ? money(hw.price) : '–', hw ? money(hw.price * n) : '–', btn];
  });
  const items = c.items().filter((i) => i.available && i.loc?.loc !== 'gone');
  return page(
    'Inventar',
    `Lagerwert ${money(totalValue)} · ${entries.reduce((a, [, n]) => a + n, 0)} Artikel`,
    card(
      'Ersatzteillager (Werkstatt)',
      table(['Artikel', 'Typ', 'Menge', 'Einzelpreis', 'Wert', ''], rows, { empty: 'Das Lager ist leer.', align: ['l', 'l', 'r', 'r', 'r', 'r'] }),
      h('div', { class: 'mg-muted' }, 'Entnommene Bauteile erscheinen originalverpackt in deiner Hand. Am Lagerregal kannst du sie mit E wieder einlagern oder auf dem Prüfstand testen.'),
    ),
    card(
      'Fertige PCs',
      table(
        ['PC', 'Ausstattung', 'Testnote', 'Teilewert', 'Gebaut'],
        c.builtPcs().map((p) => [p.name, p.summary.join(' · '), p.grade, money(p.value), `Tag ${p.day}`]),
        { empty: 'Noch keine PCs gebaut. Der Montageplatz steht auf der Reparatur-Werkbank in der Werkstatt.', align: ['l', 'l', 'l', 'r', 'l'] },
      ),
    ),
    wholesaleTeaser(s, () => c.go('wholesale')),
    card(
      'Werkzeuge & Gegenstände',
      table(['Gegenstand', 'Aufenthaltsort'], items.map((i) => [i.name, locationText(i.loc)])),
    ),
  );
}

// ---------------------------------------------------------------- Großhandel
export function wholesale(c: ViewCtx): HTMLElement {
  return page('Großhandel', 'Sofort lieferbar · Erweiterter Katalog · Offene Lieferungen', ...wholesaleSection({ s: c.s, rerender: c.rerender, shopUi: c.shopUi }));
}

// ---------------------------------------------------------------- IT-Labor
export function lab(c: ViewCtx): HTMLElement {
  const { s } = c;
  const onStation = c.itemOnTestStation();
  const tested = s.progress.flags.filter((f) => f.startsWith('tested:')).map((f) => f.slice(7));
  return page(
    'IT-Labor',
    'Firmennetz, Rechenzentrum und Werkstatt-Diagnose',
    card(
      'Firmennetz 192.168.10.0/24',
      table(
        ['Host', 'IP-Adresse', 'Funktion', 'Status'],
        HOSTS.map((hst) => [hst.hostname, hst.ip, hst.role, pill(hst.respondsToPing ? 'online' : 'offline', hst.respondsToPing ? 'ok' : 'err')]),
      ),
    ),
    h(
      'div',
      { class: 'mg-grid2' },
      card(
        'Prüfstand',
        table(['', ''], [['Aktuell auf dem Prüfstand', onStation ?? 'leer'], ['Testdauer', s.upgrades.includes('diag-pro') ? 'halbiert (Diagnose-Software Pro)' : 'Standard']]),
        h('h4', {}, 'Geprüfte Bauteile'),
        table(
          ['Bauteil', 'Ergebnis'],
          tested.map((id) => [stockName(id), pill(DIAGNOSTICS[id]?.ok ? 'in Ordnung' : 'defekt', DIAGNOSTICS[id]?.ok ? 'ok' : 'err')]),
          { empty: 'Noch keine Tests durchgeführt.' },
        ),
      ),
      card(
        'Netzwerk-Labor',
        table(
          ['Gerät', 'Konfiguration'],
          [
            ['Router GW-LAB', '192.168.50.1/24, DHCP .100–.199'],
            ['Switches LAB-SW1/2', 'unmanaged, 8 × GbE'],
            ['Access Point AP-LAB', 'SSID NEXUS-LAB, WPA3'],
            ['Managed Switch LAB-CORE', 'VLAN 10 Clients · VLAN 20 Drucker'],
          ],
        ),
        h('div', { class: 'mg-muted' }, 'Im Labor baust du später eigene Netzwerke auf und testest sie.'),
      ),
    ),
  );
}

// ---------------------------------------------------------------- Wissen
export function knowledge(c: ViewCtx): HTMLElement {
  const { s } = c;
  const read = new Set(s.progress.inspected.filter((i) => i.startsWith('kb:')).map((i) => i.slice(3)));
  const art = KNOWLEDGE.find((a) => a.id === c.ui.article) ?? KNOWLEDGE[0];
  read.add(art.id); // der geöffnete Artikel gilt als gelesen
  const nav = h(
    'div',
    { class: 'mg-list' },
    ...KNOWLEDGE.map((a) =>
      h(
        'button',
        { class: `mg-list-item ${a.id === art.id ? 'active' : ''}`, onclick: () => { c.ui.article = a.id; c.rerender(); } },
        h('div', { class: 't' }, a.title),
        h('div', { class: 'm' }, a.category, read.has(a.id) ? ' · ✓ gelesen' : ''),
      ),
    ),
  );
  const body = card(
    null,
    h('span', { class: 'tag' }, art.category),
    h('h3', { class: 'mg-article-title' }, art.title),
    h('p', { class: 'mg-muted' }, art.summary),
    ...art.sections.flatMap((sec) => [h('h4', {}, sec.heading), h('p', {}, sec.text)]),
  );
  return page('Wissensdatenbank', `${read.size} von ${KNOWLEDGE.length} Artikeln gelesen`, h('div', { class: 'mg-split' }, nav, body));
}

// ---------------------------------------------------------------- Firmenentwicklung
/** Gebäudeausbau: Räume anmieten, Einrichtung kaufen, Kapazitäten */
function buildingCard(c: ViewCtx): HTMLElement {
  const { s } = c;
  const act = (fn: () => string | null) => () => {
    const err = fn();
    if (err) notify(err, 'warning', 'Nicht möglich');
    c.rerender();
  };
  const cap = table(
    ['Kapazität', 'Aktuell', 'Erweiterung'],
    [
      ['Arbeitsplätze (Mitarbeiter)', `${s.company.employees.length} / ${maxStaff(s)} (${seatIds(s).length} Plätze)`, 'Mitarbeiterbüro: je Arbeitsplatz +1'],
      ['Lager (Teile)', `${inventoryCount(s)} / ${storageCapacity(s)}`, 'Hardwarelager: je Regal +60'],
      ['Montageplätze', hasSecondBench(s) ? '2' : '1', 'Werkstatt-Erweiterung: zweite Werkbank'],
      ['Zusätzliche Vertragskapazität', `+${contractBonus(s)}`, 'Serverraum 2: je Rack +2'],
    ],
  );
  const rooms = EXPANSIONS.map((def) => {
    const owned = s.expansion.rooms.includes(def.id);
    const blocked = owned ? null : leaseBlocked(s, def.id);
    const costs = `Umbau ${money(def.setup)} · Miete ${money(def.rent)}/Monat · Wartung ${money(def.maintenance)}/Monat · Strom ${def.kwhPerDay} kWh/Tag`;
    const shop: (HTMLElement | null)[] = [];
    if (owned && def.slotType) {
      const type = def.slotType as FurnitureType;
      const f = FURNITURE[type];
      const why = buyBlocked(s, type);
      shop.push(
        h('div', { class: 'mg-muted' }, `Stellplätze: ${installed(s, type)} aufgestellt, ${def.slots!.length - installed(s, type) - freeSlots(s, type)} geliefert, ${freeSlots(s, type)} frei`),
        h('button', { class: 'btn primary', disabled: !!why, title: why ?? '', onclick: act(() => buyFurniture(type)) }, `${f.name} kaufen · ${money(f.price)}`),
        why && freeSlots(s, type) > 0 ? h('div', { class: 'mg-muted' }, why) : null,
      );
    }
    return h(
      'div',
      { class: `mg-upgrade ${owned ? 'owned' : ''}` },
      h('div', { class: 'top' }, pill(def.id === 'lounge' ? 'Empfang' : 'Anbau Ost', 'accent'), !owned ? pill(`ab Stufe ${def.level} · Rep. ${def.reputation}`, s.company.level >= def.level && s.company.reputation >= def.reputation ? 'ok' : 'warn') : null),
      h('b', {}, def.name),
      h('p', {}, def.description),
      h('div', { class: 'eff' }, icon('check', 14), def.effect),
      h('div', { class: 'mg-muted' }, costs),
      owned ? h('button', { class: 'btn', disabled: true }, '✓ Angemietet') : h('button', { class: 'btn primary', disabled: !!blocked, onclick: act(() => leaseRoom(def.id)) }, `Anmieten · ${money(def.setup)}`),
      !owned && blocked ? h('div', { class: 'mg-muted' }, blocked) : null,
      ...shop,
    );
  });
  return card(
    'Gebäudeausbau',
    h('p', { class: 'mg-muted' }, 'Mehr Fläche, mehr Möglichkeiten: Räume werden angemietet (einmaliger Umbau + monatliche Kosten). Gekaufte Einrichtung kommt als Kiste in den Flur des Anbaus – trage sie zu einem Stellplatz im Raum und stelle sie dort auf.'),
    cap,
    h('div', { class: 'mg-upgrades' }, ...rooms),
  );
}

/** Geheimer Keller (Phase 14): Kauf ab Stufe 10, danach Kurzübersicht */
function basementCard(c: ViewCtx): HTMLElement | null {
  const { s } = c;
  const u = s.underground;
  if (!u.owned && s.company.level < BASEMENT.level - 2) return null; // erst kurz vor der Freischaltung zeigen
  if (u.owned) {
    return card(
      'Keller',
      h('p', { class: 'mg-muted' }, 'Zugang über die Kellertür am westlichen Ende des Flurs. Marktplatz, Arbeitsbank, Wallet und Ausbau bedienst du am Kellerrechner.'),
      table(['', ''], [
        ['Wallet', `${u.wallet.toLocaleString('de-DE', { maximumFractionDigits: 2 })} NXC`],
        ['Kellerlager', `${u.stock.length} Gegenstände, ${u.parcels.length} Paket(e)`],
        ['Ermittlungsdruck', `${Math.round(u.risk.heat)} %${u.risk.investigation ? ' · Ermittlung läuft' : ''}`],
        ['Status', u.risk.closedUntil >= s.time.day ? `versiegelt bis Tag ${u.risk.closedUntil}` : 'geöffnet'],
      ]),
    );
  }
  const why = basementBlocked(s);
  return card(
    'Keller (geheim)',
    h('p', {}, 'Unter dem Gebäude liegt ein ungenutzter Kellerraum. Ausgebaut mit eigenem Rechner, Arbeitsbank, Lager und abgeschottetem Netz eröffnet er eine fiktive Untergrundwirtschaft: Handel mit Geräten zweifelhafter Herkunft, ein Puzzle-Zugriffsprogramm und ein eigenes Wallet – mit Ermittlungsrisiko.'),
    h('div', { class: 'mg-muted' }, `Kaufpreis ${money(BASEMENT.price)} · laufend ab ${money(BASEMENT.maintenance)}/Monat · ab Unternehmensstufe ${BASEMENT.level}`),
    h('button', { class: 'btn primary', disabled: !!why, title: why ?? '', onclick: () => { const err = buyBasement(); if (err) notify(err, 'warning', 'Nicht möglich'); c.rerender(); } }, `Keller kaufen · ${money(BASEMENT.price)}`),
    why ? h('div', { class: 'mg-muted' }, why) : null,
  );
}

/** Fuhrpark: Firmenfahrzeuge für den Außendienst */
function fleetCard(c: ViewCtx): HTMLElement {
  const { s } = c;
  const own = s.fleet.vehicles.length
    ? table(
        ['Fahrzeug', 'Kennzeichen', 'Standort', 'Stauraum', 'Kilometer'],
        s.fleet.vehicles.map((v) => [vehicleDef(v).name, v.plate, placeName(v.at), `${cargoUsed(v)} / ${vehicleDef(v).capacity}`, `${v.km} km`]),
      )
    : h('p', { class: 'mg-muted' }, 'Noch kein Firmenfahrzeug. Ohne Fahrzeug gibt es keine Außendienstaufträge.');
  const offers = (Object.keys(VEHICLES) as VehicleType[]).map((type) => {
    const d = VEHICLES[type];
    const why = buyVehicleBlocked(s, type);
    return h(
      'div',
      { class: 'mg-upgrade' },
      h('div', { class: 'top' }, pill('Fahrzeug', 'accent'), pill(`ab Stufe ${d.level}`, s.company.level >= d.level ? 'ok' : 'warn')),
      h('b', {}, d.name),
      h('p', {}, d.description),
      h('div', { class: 'mg-muted' }, `Stauraum ${d.capacity} Teile · ${money(d.monthly)}/Monat · ${money(d.perKm)}/km${d.builtInTools ? ' · Werkzeug fest eingebaut' : ''}`),
      h('button', { class: 'btn primary', disabled: !!why, onclick: () => { const err = buyVehicle(type); if (err) notify(err, 'warning', 'Nicht möglich'); c.rerender(); } }, `Kaufen · ${money(d.price)}`),
      why ? h('div', { class: 'mg-muted' }, why) : null,
    );
  });
  return card(
    'Fuhrpark (Außendienst)',
    h('p', { class: 'mg-muted' }, 'Mit einem Firmenfahrzeug übernimmst du Aufträge direkt beim Kunden. Werkzeug und Ersatzteile lädst du am Fahrzeug (Firmenparkplatz östlich des Eingangs, Taste F) aus dem Firmenlager ein.'),
    own,
    h('div', { class: 'mg-upgrades' }, ...offers),
  );
}

export function development(c: ViewCtx): HTMLElement {
  const { s } = c;
  const need = xpForLevel(s.company.level);
  const ups = UPGRADES.map((u) => {
    const owned = s.upgrades.includes(u.id);
    const lvlOk = s.company.level >= u.level;
    const moneyOk = s.company.money >= u.price;
    const btn = h('button', { class: `btn ${owned ? '' : 'primary'}`, disabled: owned || !lvlOk || !moneyOk, onclick: () => c.buyUpgrade(u.id) }, owned ? '✓ Gekauft' : `Kaufen · ${money(u.price)}`);
    return h(
      'div',
      { class: `mg-upgrade ${owned ? 'owned' : ''}` },
      h('div', { class: 'top' }, pill(u.category, 'accent'), !lvlOk && !owned ? pill(`ab Stufe ${u.level}`, 'warn') : null),
      h('b', {}, u.name),
      h('p', {}, u.description),
      h('div', { class: 'eff' }, icon('check', 14), u.effect),
      btn,
      !owned && lvlOk && !moneyOk ? h('div', { class: 'mg-muted' }, 'Nicht genug Kapital.') : null,
    );
  });
  return page(
    'Firmenentwicklung',
    `Stufe ${s.company.level} · ${reputationTier(s.company.reputation)}`,
    h(
      'div',
      { class: 'mg-grid2' },
      card(
        'Unternehmensstufe',
        h('div', { class: 'mg-big' }, `Stufe ${s.company.level}`),
        bar(s.company.xp, need, 'accent'),
        h('div', { class: 'mg-muted' }, `${s.company.xp} / ${need} XP bis Stufe ${s.company.level + 1}`),
      ),
      card(
        'Reputation',
        h('div', { class: 'mg-big' }, `${s.company.reputation} / 100`),
        bar(s.company.reputation, 100, 'accent'),
        h('div', { class: 'mg-tiers' }, ...REPUTATION_TIERS.map((t) => h('span', { class: s.company.reputation >= t.min ? 'on' : '' }, `${t.min}+ ${t.label}`))),
      ),
    ),
    card('Ausbauten', h('div', { class: 'mg-upgrades' }, ...ups)),
    buildingCard(c),
    fleetCard(c),
    basementCard(c),
    card(
      'Meilensteine',
      table(
        ['Ziel', 'Belohnung', 'Status'],
        MISSIONS.map((m) => {
          const done = s.completedMissions.includes(m.id);
          return [m.title, `${m.xp} XP · +${m.reputation} Rep.`, pill(done ? 'erledigt' : m.progress ? m.progress(s) : 'offen', done ? 'ok' : '')];
        }),
        { align: ['l', 'l', 'r'] },
      ),
    ),
  );
}

// ---------------------------------------------------------------- Statistik & Erfolge
export function stats(c: ViewCtx): HTMLElement {
  const { s } = c;
  const solved = s.tickets.filter((t) => t.status === 'geloest');
  const byTeam = solved.filter((t) => t.closedBy).length;
  const onTime = solved.filter((t) => t.closed?.onTime).length;
  const unlocked = ACHIEVEMENTS.filter((a) => isUnlocked(s, a.id)).length;
  const best = [...s.economy.reports].sort((a, b) => b.profit - a.profit)[0];
  const kinds: Record<string, string> = { repair: 'Werkstatt', remote: 'Fernwartung', build: 'PC-Aufträge', lab: 'Netzwerkprojekte', server: 'Server/Sicherheit' };
  const kindRows = Object.entries(kinds).map(([k, label]) => {
    const list = solved.filter((t) => t.kind === k);
    return [label, String(list.length), money(list.reduce((a, t) => a + (t.closed?.paid ?? 0), 0))];
  });
  const cards = ACHIEVEMENTS.map((a) => {
    const done = isUnlocked(s, a.id);
    const [cur, goal] = a.progress(s);
    return h(
      'div',
      { class: `mg-ach ${done ? 'done' : ''}` },
      h('div', { class: 'mg-ach-icon' }, icon(done ? 'star' : 'target', 18)),
      h('div', { class: 'mg-ach-body' }, h('b', {}, a.title), h('div', { class: 'mg-muted' }, a.description), done ? pill('freigeschaltet', 'ok') : h('div', {}, bar(cur, goal, 'accent'), h('div', { class: 'mg-muted' }, `${cur.toLocaleString('de-DE')} / ${goal.toLocaleString('de-DE')}`))),
    );
  });
  return page(
    'Statistik & Erfolge',
    `${unlocked} von ${ACHIEVEMENTS.length} Erfolgen · Spielzeit ${formatPlayTime(s.playTimeSec)}`,
    h(
      'div',
      { class: 'mg-kpis' },
      kpi('Gesamtumsatz', money(s.stats.revenue ?? 0), 'seit Gründung', 'euro'),
      kpi('Aufträge abgeschlossen', String(solved.length), `${onTime} pünktlich · ${byTeam} durch das Team`, 'target'),
      kpi('PCs gebaut', String(s.stats.pcsBuilt ?? 0), undefined, 'terminal'),
      kpi('Übungen', `${s.lab.done.filter((d) => EXERCISES.some((e) => e.id === d)).length + s.srv.done.filter((d) => ALL_SERVER_EXERCISES.some((e) => e.id === d)).length} / ${EXERCISES.length + ALL_SERVER_EXERCISES.length}`, 'Netzwerk-Labor + Server-Manager', 'book'),
      kpi('Ziele', `${s.completedMissions.length} / ${MISSIONS.length}`, undefined, 'check'),
      kpi('Sicherheitsvorfälle', String(s.stats.incidents ?? 0), 'bewältigt', 'warn'),
      kpi('Bester Monat', best ? money(best.profit) : '–', best ? `Monat ${best.month}` : 'noch kein Monatsabschluss', 'level'),
      kpi('Spieltag', String(s.time.day), `${s.stats.coffees} Kaffee · ${s.stats.interactions} Interaktionen`, 'clock'),
    ),
    h('div', { class: 'mg-grid2' }, card('Aufträge nach Art', table(['Art', 'Anzahl', 'Umsatz'], kindRows, { align: ['l', 'r', 'r'] })), card('Erfolge', h('div', { class: 'mg-achs' }, ...cards))),
  );
}

// ---------------------------------------------------------------- Einstellungen
export function settings(c: ViewCtx): HTMLElement {
  const view = settingsView(c.onSettingsChange, () => c.go('dashboard'));
  view.classList.add('mg-settings');
  const wrap = page('Einstellungen', 'Steuerung, Grafik und Ton');
  wrap.append(view);
  return wrap;
}

export const VIEWS: Record<Section, (c: ViewCtx) => HTMLElement> = {
  dashboard,
  orders,
  customers,
  employees,
  finance,
  inventory,
  wholesale,
  lab,
  knowledge,
  development,
  stats,
  settings,
};

export { clear };
