import './underground.css';
import { gameStore, type GameState } from '@/state/gameStore';
import { formatClock, formatMoney } from '@/core/format';
import { clear, h, icon, keepScroll } from '../dom';
import type { UgItem, UgItemKind, UgUpgradeId } from '@/types/domain';
import { HARDWARE } from '@/data/hardware';
import { FEES, QUALITY_LABEL, RARITY_LABEL, RIG_SLOTS, SPECIALS, UG_DEFECTS, UG_UPGRADES } from '@/data/underground';
import { KIND_LABEL, absNow, capacity, conditionLabel, itemValue, level, maxLevel, maxSecurity, rateFor, rigPower } from '@/systems/underground/model';
import { etaText, heatLabel, isClosed } from '@/systems/underground/risk';
import {
  buyUgUpgrade,
  deposit,
  firmPrice,
  launderDiscoveryChance,
  installInRig,
  marketPrice,
  operateBlocked,
  orderBlocked,
  placeOrder,
  removeFromRig,
  sellItem,
  takeFromFirm,
  transferToFirm,
  upgradeBlocked,
  upgradePrice,
  withdraw,
} from '@/systems/underground/underground';
import {
  DESKTOP_SLOT_KIND,
  DESKTOP_SLOT_LABEL,
  LAPTOP_SLOT_LABEL,
  LAPTOP_SLOT_PART,
  disassemble,
  examine,
  fitProblem,
  fixDefect,
  installPart,
  launderItem,
  launderQuote,
  placeOnBench,
  refurbish,
  removePart,
  wipePhone,
  type BenchResult,
} from '@/systems/underground/bench';
import { hackBlocked, planHack } from '@/systems/underground/hacking';
import { mountHackGame } from './hackGame';
import { renderNightView } from './nightView';
import { fenceItem, fenceQuote, stripServer } from '@/systems/night/business';
import { renderGearView, type GearUiState } from './gearView';

/**
 * „Schattenmarkt“ – Oberfläche des Kellerrechners (fiktiv). Bereiche: Marktplatz, Bestellungen, Lager,
 * Arbeitsbank, Nacht & Beute (Nachtsystem), Wallet, Zugriff (Minispiel), Ausbau, Protokoll. Alle Aktionen laufen
 * über systems/underground bzw. systems/night. Wird von Game per import() nachgeladen (Modus 'underground').
 */
export type UgTab = 'market' | 'gear' | 'orders' | 'storage' | 'bench' | 'night' | 'wallet' | 'hack' | 'upgrades' | 'log';
const TABS: { id: UgTab; label: string }[] = [
  { id: 'market', label: 'Marktplatz' },
  { id: 'gear', label: 'Ausrüstung' },
  { id: 'orders', label: 'Bestellungen' },
  { id: 'storage', label: 'Lager' },
  { id: 'bench', label: 'Arbeitsbank' },
  { id: 'night', label: 'Nacht & Beute' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'hack', label: 'Zugriff' },
  { id: 'upgrades', label: 'Ausbau' },
  { id: 'log', label: 'Protokoll' },
];
const KIND_FILTER: { id: UgItemKind | 'all'; label: string }[] = [
  { id: 'all', label: 'Alles' },
  { id: 'desktop', label: 'Desktop-PCs' },
  { id: 'laptop', label: 'Notebooks' },
  { id: 'phone', label: 'Smartphones' },
  { id: 'component', label: 'Bauteile & Netzwerk' },
  { id: 'special', label: 'Spezialhardware' },
];

const nxc = (v: number): string => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} NXC`;
const st = () => gameStore.getState();

export class UndergroundUI {
  private readonly overlay: HTMLDivElement;
  private readonly head: HTMLDivElement;
  private readonly nav: HTMLDivElement;
  private readonly main: HTMLDivElement;
  private tab: UgTab = 'market';
  private filter: UgItemKind | 'all' = 'all';
  private qty: Record<string, number> = {};
  private msg: { ok: boolean; text: string } | null = null;
  private benchLog: BenchResult[] = [];
  private depositEur = 500;
  private withdrawNxc = 10;
  private firmPick = '';
  private ledgerLimit = 60;
  private hack: { targetId: string; cleanup: () => void } | null = null;
  private unsub: (() => void) | null = null;
  private onExit: (() => void) | null = null;
  private lastKey: unknown[] = [];
  private gearUi: GearUiState = { cart: {}, express: false };

  constructor(parent: HTMLElement) {
    this.head = h('div', { class: 'ug-head' });
    this.nav = h('div', { class: 'ug-nav' });
    this.main = h('div', { class: 'ug-main' });
    const win = h('div', { class: 'ug-window', role: 'dialog', 'aria-label': 'Schattenmarkt' }, this.head, h('div', { class: 'ug-body' }, this.nav, this.main));
    this.overlay = h('div', { class: 'overlay ug-overlay hidden' }, win);
    parent.append(this.overlay);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(tab: string | undefined, onExit: () => void): void {
    this.onExit = onExit;
    if (tab && TABS.some((t) => t.id === tab)) this.tab = tab as UgTab;
    this.msg = null;
    this.overlay.classList.remove('hidden');
    this.unsub = gameStore.subscribe((s) => {
      // nur neu zeichnen, wenn sich etwas Relevantes geändert hat (Eingaben behalten ihren Fokus)
      const key = [s.underground, s.company.money, s.time.day, s.inventory, s.company.level, s.night, s.gearShop, s.time.minute >> 4];
      if (key.every((v, i) => v === this.lastKey[i])) return;
      this.render();
    });
    this.render();
  }

  close(): void {
    if (!this.isOpen) return;
    this.stopHack();
    this.overlay.classList.add('hidden');
    this.unsub?.();
    this.unsub = null;
    const cb = this.onExit;
    this.onExit = null;
    cb?.();
  }

  reset(): void {
    this.stopHack();
    this.tab = 'market';
    this.benchLog = [];
    this.msg = null;
  }

  private stopHack(): void {
    this.hack?.cleanup();
    this.hack = null;
  }

  private go(tab: UgTab): void {
    if (this.hack && tab !== 'hack') this.stopHack();
    this.tab = tab;
    this.msg = null;
    this.main.scrollTop = 0;
    this.render();
  }

  /** Aktion ausführen und Ergebnis anzeigen */
  private run(fn: () => string | null, okText?: string): void {
    const err = fn();
    this.msg = err ? { ok: false, text: err } : okText ? { ok: true, text: okText } : null;
    this.render();
  }

  // ------------------------------------------------------------------ Rahmen
  private render(): void {
    const s = st();
    this.lastKey = [s.underground, s.company.money, s.time.day, s.inventory, s.company.level, s.night, s.gearShop, s.time.minute >> 4];
    this.renderHead(s);
    this.renderNav(s);
    // Während eines laufenden Zugriffs zeichnet das Minispiel selbst
    if (this.hack && this.tab === 'hack') return;
    keepScroll(this.main, () => {
      clear(this.main);
      const blocked = operateBlocked(s);
      if (blocked && s.underground.owned) this.main.append(h('div', { class: 'ug-banner err' }, blocked, ' Marktplatz, Wallet und Zugriffe sind bis dahin gesperrt.'));
      else if (s.underground.risk.investigation) this.main.append(h('div', { class: 'ug-banner warn' }, `Es laufen Ermittlungen (bis etwa Tag ${s.underground.risk.investigation.until}). Jede Aktivität erhöht das Risiko einer Razzia.`));
      if (this.msg) this.main.append(h('div', { class: `ug-msg ${this.msg.ok ? 'ok' : 'err'}` }, this.msg.text));
      const view = { market: this.market, gear: this.gearView, orders: this.orders, storage: this.storage, bench: this.bench, night: this.nightView, wallet: this.wallet, hack: this.hackView, upgrades: this.upgrades, log: this.log }[this.tab];
      this.main.append(view.call(this, s));
    });
  }

  private renderHead(s: GameState): void {
    const u = s.underground;
    const rate = rateFor(s.time.day);
    clear(this.head);
    const heat = Math.round(u.risk.heat);
    this.head.append(
      h('div', { class: 'ug-brand' }, h('b', {}, 'SCHATTENMARKT'), h('span', {}, 'fiktiver Untergrund · Kellerrechner')),
      h('div', { class: 'ug-stat' }, h('span', { class: 'l' }, 'Wallet'), h('span', { class: 'v' }, nxc(u.wallet))),
      h('div', { class: 'ug-stat' }, h('span', { class: 'l' }, 'Kurs heute'), h('span', { class: 'v' }, `${formatMoney(rate)} / NXC`)),
      h('div', { class: 'ug-stat' }, h('span', { class: 'l' }, 'Firmenkapital'), h('span', { class: 'v' }, formatMoney(s.company.money))),
      h(
        'div',
        { class: 'ug-stat ug-heat' },
        h('span', { class: 'l' }, `Ermittlungsdruck · ${heatLabel(heat)}${u.risk.investigation ? ' · Ermittlung läuft' : ''}`),
        h('div', { class: 'ug-heatbar', title: `${heat} %` }, h('i', { style: `width:${heat}%;background-position:${-heat * 1.6}px 0` })),
      ),
      h('div', { class: 'spacer' }),
      h('div', { class: 'ug-stat' }, h('span', { class: 'l' }, `Tag ${s.time.day}`), h('span', { class: 'v' }, formatClock(s.time.minute))),
      h('button', { class: 'ug-close', title: 'Schließen (ESC)', onclick: () => this.close() }, icon('close', 16), 'Abmelden'),
    );
  }

  private renderNav(s: GameState): void {
    const u = s.underground;
    const badges: Partial<Record<UgTab, number>> = {
      orders: u.orders.filter((o) => o.status === 'unterwegs').length,
      gear: s.gearShop.orders.filter((o) => o.status === 'abholbereit').length,
      storage: u.parcels.length,
      hack: u.targets.filter((t) => t.status === 'offen' && t.security <= maxSecurity(u)).length,
      night: s.night.stash.length + s.night.missions.filter((m) => m.status === 'aktiv').length,
    };
    clear(this.nav);
    for (const t of TABS)
      this.nav.append(h('button', { class: this.tab === t.id ? 'active' : '', onclick: () => this.go(t.id) }, t.label, badges[t.id] ? h('span', { class: 'badge' }, String(badges[t.id])) : null));
    this.nav.append(h('div', { class: 'foot' }, 'Rein fiktive Spielmechanik: keine echten Netze, Wallets oder Kryptowährungen.'));
  }

  // ------------------------------------------------------------------ Hilfen
  private tags(it: UgItem, opts: { known?: boolean } = {}): HTMLElement {
    return h(
      'div',
      {},
      h('span', { class: 'ug-tag' }, KIND_LABEL[it.kind]),
      it.rarity !== 'gewoehnlich' ? h('span', { class: `ug-tag ${it.rarity}` }, RARITY_LABEL[it.rarity]) : null,
      h('span', { class: 'ug-tag' }, `Qualität ${QUALITY_LABEL[it.quality]}`),
      it.stolen ? h('span', { class: 'ug-tag hot', title: 'Im Spiel als gestohlen/illegal gekennzeichnet' }, 'heiße Ware') : null,
      opts.known && it.defects.length ? h('span', { class: 'ug-tag warn' }, `${it.defects.length} Mangel/Mängel`) : null,
      it.wiped ? h('span', { class: 'ug-tag ok' }, 'zurückgesetzt') : null,
      it.laundered ? h('span', { class: 'ug-tag warn', title: 'Herkunft verschleiert – beim Firmenverkauf kann es auffliegen' }, 'verschleiert') : null,
      it.tampered ? h('span', { class: 'ug-tag hot', title: 'Fehlgeschlagene Verschleierung – Manipulationsspuren' }, 'manipuliert') : null,
    );
  }

  /** Werkbank: „Herkunft verschleiern“ (fiktiv) mit Kosten, Chance und Grund, falls gesperrt */
  private launderButton(it: UgItem, log: (r: BenchResult) => void): HTMLElement {
    if (it.laundered) return h('span', { class: 'ug-muted' }, 'Herkunft verschleiert');
    const q = launderQuote(it.id);
    const label = `Herkunft verschleiern (${q.nxc} NXC · ${Math.round(q.chance * 100)} %)`;
    return h(
      'button',
      {
        class: 'ug-btn danger',
        disabled: !!q.blocked,
        title: q.blocked ?? `Dauert ${q.minutes} Min. Erfolg: gilt nicht mehr als gestohlen (Firmenverkauf mit Restrisiko). Fehlschlag: Kosten weg, Zustand −10 %, Manipulationsspuren, mehr Ermittlungsdruck.`,
        onclick: () => log(launderItem(it.id)),
      },
      label,
    );
  }

  private itemDetails(it: UgItem): string {
    if (it.kind === 'desktop' || it.kind === 'laptop') {
      const labels = it.kind === 'desktop' ? DESKTOP_SLOT_LABEL : LAPTOP_SLOT_LABEL;
      return Object.entries(it.parts ?? {})
        .map(([sl, id]) => `${labels[sl] ?? sl}: ${HARDWARE[id]?.name ?? id}`)
        .join(' · ');
    }
    if (it.kind === 'component') return HARDWARE[it.componentId ?? '']?.manufacturer ?? '';
    if (it.kind === 'special') return SPECIALS[it.specialId ?? '']?.description ?? '';
    return '';
  }

  private section(title: string, sub: string, ...children: (Node | null)[]): HTMLElement {
    return h('div', {}, h('h2', {}, title), h('p', { class: 'ug-sub' }, sub), ...children);
  }

  // ------------------------------------------------------------------ Marktplatz
  private market(s: GameState): HTMLElement {
    const u = s.underground;
    const rate = rateFor(s.time.day);
    const analysis = level(u, 'analysis');
    const chips = h('div', { class: 'ug-toolbar' }, ...KIND_FILTER.map((f) => h('button', { class: `ug-chip ${this.filter === f.id ? 'active' : ''}`, onclick: () => { this.filter = f.id; this.render(); } }, f.label)));
    const list = u.offers.filter((o) => this.filter === 'all' || o.item.kind === this.filter);
    const rows = list.map((o) => {
      const q = Math.min(this.qty[o.id] ?? 1, Math.max(1, o.stock));
      const qtyIn = h('input', { class: 'ug-input', type: 'number', min: 1, max: Math.max(1, o.stock), value: q, style: 'width:60px', 'aria-label': 'Menge' }) as HTMLInputElement;
      qtyIn.addEventListener('change', () => {
        this.qty[o.id] = Math.max(1, Math.min(o.stock, Number(qtyIn.value) || 1));
        this.render();
      });
      const why = orderBlocked(s, o.id, q);
      const warn = analysis >= 2 && o.scam ? h('span', { class: 'ug-tag hot' }, 'Betrugsverdacht') : null;
      return h(
        'tr',
        {},
        h('td', { class: 'ug-name' }, h('b', {}, o.item.name), h('small', {}, this.itemDetails(o.item)), this.tags(o.item), warn),
        h('td', {}, `${o.shownCondition} % · ${conditionLabel(o.shownCondition)}`, h('div', { class: 'ug-muted' }, analysis >= 1 ? 'geprüft' : 'Händlerangabe')),
        h('td', {}, h('div', { class: 'ug-mono' }, o.seller), h('div', { class: 'ug-muted' }, `${'★'.repeat(Math.round(o.rating))}${'☆'.repeat(5 - Math.round(o.rating))} ${o.rating.toLocaleString('de-DE')}`)),
        h('td', { class: 'r' }, h('b', { class: 'ug-mono' }, nxc(o.price)), h('div', { class: 'ug-muted' }, `≈ ${formatMoney(o.price * rate)}`)),
        h('td', { class: 'r' }, o.stock ? `${o.stock} Stk.` : 'ausverkauft', h('div', { class: 'ug-muted' }, `${o.deliveryDays} Tag(e)`)),
        h('td', { class: 'r' }, h('div', { class: 'ug-row', style: 'justify-content:flex-end' }, qtyIn, h('button', { class: 'ug-btn primary', disabled: !!why, title: why ?? '', onclick: () => this.run(() => placeOrder(o.id, q), `Bestellt: ${q} × ${o.item.name}. Lieferung in ${o.deliveryDays} Tag(en) an den Fuß der Kellertreppe.`) }, 'Kaufen'))),
      );
    });
    return this.section(
      'Marktplatz',
      `Tagesangebote (wechseln täglich) · ${analysis >= 1 ? 'Analysewerkzeug prüft Zustandsangaben' : 'Zustandsangaben der Händler sind ungeprüft'} · Lieferung als Paket in den Keller`,
      chips,
      h('table', { class: 'ug-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Angebot'), h('th', {}, 'Zustand'), h('th', {}, 'Händler'), h('th', { class: 'r' }, 'Preis'), h('th', { class: 'r' }, 'Bestand'), h('th', {}))), h('tbody', {}, ...rows)),
      rows.length ? null : h('p', { class: 'ug-muted' }, 'Keine Angebote in dieser Kategorie.'),
    );
  }

  // ------------------------------------------------------------------ Ausrüstung (W2)
  private gearView(s: GameState): HTMLElement {
    return renderGearView(s, this.gearUi, {
      rerender: () => this.render(),
      run: (fn, ok) => this.run(fn, ok),
      section: (t, sub, ...c) => this.section(t, sub, ...c),
    });
  }

  // ------------------------------------------------------------------ Bestellungen
  private orders(s: GameState): HTMLElement {
    const now = absNow(s);
    const label: Record<string, string> = { unterwegs: 'unterwegs', zugestellt: 'zugestellt', abgefangen: 'abgefangen', betrug: 'zugestellt (Betrug)' };
    const rows = s.underground.orders.map((o) =>
      h(
        'tr',
        {},
        h('td', { class: 'ug-mono' }, o.number),
        h('td', { class: 'ug-name' }, h('b', {}, `${o.qty} × ${o.item.name}`), h('small', {}, `bei ${o.seller}`)),
        h('td', { class: 'r ug-mono' }, nxc(o.total)),
        h('td', {}, h('span', { class: `ug-tag ${o.status === 'unterwegs' ? '' : o.status === 'zugestellt' ? 'ok' : 'hot'}` }, label[o.status])),
        h('td', {}, o.status === 'unterwegs' ? etaText(o.eta, now) : o.deliveredAt ? etaText(o.deliveredAt, now + 1e9) : '–'),
      ),
    );
    return this.section(
      'Bestellungen',
      'Gelieferte Pakete liegen am Fuß der Kellertreppe. Trage sie zur Arbeitsbank oder zum Regal und packe sie aus.',
      h('table', { class: 'ug-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Ware'), h('th', { class: 'r' }, 'Summe'), h('th', {}, 'Status'), h('th', {}, 'Lieferung'))), h('tbody', {}, ...rows)),
      rows.length ? null : h('p', { class: 'ug-muted' }, 'Noch keine Bestellungen.'),
    );
  }

  // ------------------------------------------------------------------ Lager
  private storage(s: GameState): HTMLElement {
    const u = s.underground;
    const day = s.time.day;
    const rows = u.stock.map((it) => {
      const value = itemValue(it);
      const canRig = !!it.specialId && !!SPECIALS[it.specialId]?.rig;
      return h(
        'tr',
        {},
        h('td', { class: 'ug-name' }, h('b', {}, it.name), h('small', {}, this.itemDetails(it)), this.tags(it, { known: it.examined })),
        h('td', {}, it.examined ? `${it.condition} % · ${conditionLabel(it.condition)}` : 'nicht untersucht'),
        h('td', { class: 'r' }, it.examined ? formatMoney(value) : `ca. ${formatMoney(value * 0.8)}–${formatMoney(value * 1.2)}`, h('div', { class: 'ug-muted' }, it.paid ? `bezahlt ${nxc(it.paid)}` : 'selbst gewonnen')),
        h(
          'td',
          { class: 'r' },
          h(
            'div',
            { class: 'ug-row', style: 'justify-content:flex-end' },
            h('button', { class: 'ug-btn', onclick: () => { placeOnBench(it.id); this.go('bench'); } }, u.benchItem === it.id ? 'Auf der Bank' : 'Zur Arbeitsbank'),
            canRig ? h('button', { class: 'ug-btn', disabled: u.rig.length >= RIG_SLOTS, onclick: () => this.run(() => installInRig(it.id), `${it.name} im Kellerrechner verbaut.`) }, 'In Rechner einbauen') : null,
            it.kind === 'server' ? h('button', { class: 'ug-btn', title: 'Speicher und Laufwerke ausbauen (Einzelteile verkaufen)', onclick: () => this.run(() => stripServer(it.id), 'Server ausgeschlachtet.') }, 'Ausschlachten') : null,
            it.stolen && s.night.business.tier >= 1 ? h('button', { class: 'ug-btn', title: 'Direkt an den Hehler – weniger Aufsehen als der Marktplatz', onclick: () => this.run(() => fenceItem(it.id), `An den Hehler verkauft für ${nxc(fenceQuote(it))}.`) }, `Hehler: ${nxc(fenceQuote(it))}`) : null,
            it.kind === 'component' ? h('button', { class: 'ug-btn', disabled: it.stolen, title: it.stolen ? 'Gestohlene Ware gehört nicht ins Firmenlager' : 'Ins Ersatzteillager der Firma übernehmen', onclick: () => this.run(() => transferToFirm(it.id), `${it.name} liegt jetzt im Firmenlager.`) }, 'Ins Firmenlager') : null,
            h('button', { class: 'ug-btn', disabled: it.stolen, title: it.stolen ? 'Nicht legal verkaufbar' : 'Als Gebrauchtware über die Firma verkaufen (Umsatz)', onclick: () => this.run(() => sellItem(it.id, 'firm'), `Verkauft für ${formatMoney(firmPrice(it))} (Firmenumsatz).`) }, `Firma: ${formatMoney(firmPrice(it))}`),
            h('button', { class: 'ug-btn primary', onclick: () => this.run(() => sellItem(it.id, 'market'), `Verkauft für ${nxc(marketPrice(it, day))}.`) }, `Markt: ${nxc(marketPrice(it, day))}`),
          ),
        ),
      );
    });
    // Bauteile aus dem Firmenlager holen
    const firmParts = Object.entries(s.inventory).filter(([id, n]) => n > 0 && HARDWARE[id] && HARDWARE[id].kind !== 'paste');
    const pick = h('select', { class: 'ug-select', 'aria-label': 'Bauteil aus dem Firmenlager' }, h('option', { value: '' }, '– Bauteil aus dem Firmenlager wählen –'), ...firmParts.map(([id, n]) => h('option', { value: id }, `${HARDWARE[id].name} (${n} vorrätig)`))) as HTMLSelectElement;
    pick.value = this.firmPick;
    pick.addEventListener('change', () => (this.firmPick = pick.value));
    return this.section(
      'Kellerlager',
      `${u.stock.length} / ${capacity(u)} Plätze belegt · ${u.parcels.length} ungeöffnete(s) Paket(e) am Treppenfuß`,
      u.parcels.length ? h('div', { class: 'ug-banner info' }, `Ungeöffnet: ${u.parcels.map((p) => `${p.orderNumber} (${p.items.length} Teil/e)`).join(', ')}. Trage die Pakete zur Arbeitsbank oder zum Regal und packe sie mit E aus.`) : null,
      h('table', { class: 'ug-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Gegenstand'), h('th', {}, 'Zustand'), h('th', { class: 'r' }, 'Wert'), h('th', {}))), h('tbody', {}, ...rows)),
      rows.length ? null : h('p', { class: 'ug-muted' }, 'Das Kellerlager ist leer. Kaufe auf dem Marktplatz ein.'),
      h(
        'div',
        { class: 'ug-grid2', style: 'margin-top:16px' },
        h(
          'div',
          { class: 'ug-card' },
          h('h3', {}, `Kellerrechner · Erweiterungsplätze ${u.rig.length}/${RIG_SLOTS}`),
          h('p', { class: 'ug-muted' }, `Rechenleistung ${rigPower(u)} · Ziele bis Sicherheitsstufe ${maxSecurity(u)}`),
          ...u.rig.map((it) => h('div', { class: 'ug-row', style: 'justify-content:space-between;margin-top:6px' }, h('span', {}, it.name, it.stolen ? h('span', { class: 'ug-tag hot' }, 'heiß') : null), h('button', { class: 'ug-btn', onclick: () => this.run(() => removeFromRig(it.id)) }, 'Ausbauen'))),
          u.rig.length ? null : h('p', { class: 'ug-muted' }, 'Spezialhardware (FPGA, Tarn-Netzwerkkarte …) vom Marktplatz verbessert das Zugriffsprogramm.'),
        ),
        h(
          'div',
          { class: 'ug-card' },
          h('h3', {}, 'Aus dem Firmenlager holen'),
          h('p', { class: 'ug-muted' }, 'Bauteile aus dem Ersatzteillager der Firma lassen sich an der Arbeitsbank in Kellergeräte einbauen.'),
          h('div', { class: 'ug-row' }, pick, h('button', { class: 'ug-btn', onclick: () => this.run(() => (this.firmPick ? takeFromFirm(this.firmPick) : 'Bitte ein Bauteil wählen.'), 'Bauteil in den Keller geholt.') }, 'Holen')),
        ),
      ),
    );
  }

  // ------------------------------------------------------------------ Nacht & Beute
  private nightView(s: GameState): HTMLElement {
    return renderNightView(s, { run: (fn, ok) => this.run(fn, ok), tags: (it) => this.tags(it), section: (t, sub, ...c) => this.section(t, sub, ...c) });
  }

  // ------------------------------------------------------------------ Arbeitsbank
  private bench(s: GameState): HTMLElement {
    const u = s.underground;
    const it = u.stock.find((x) => x.id === u.benchItem);
    const select = h('select', { class: 'ug-select', 'aria-label': 'Gegenstand auf die Arbeitsbank' }, h('option', { value: '' }, '– Gegenstand auf die Arbeitsbank legen –'), ...u.stock.map((x) => h('option', { value: x.id }, `${x.name} (${KIND_LABEL[x.kind]})`))) as HTMLSelectElement;
    select.value = it?.id ?? '';
    select.addEventListener('change', () => placeOnBench(select.value || null));
    const log = (r: BenchResult) => {
      this.benchLog.unshift(r);
      this.benchLog.length = Math.min(this.benchLog.length, 8);
      this.render();
    };
    const head = h('div', { class: 'ug-toolbar' }, select, h('span', { class: 'ug-muted' }, `Arbeitsbank Stufe ${level(u, 'bench')} · ${UG_UPGRADES.bench.effects[level(u, 'bench')]}`));
    const out: (Node | null)[] = [head];
    if (!it) out.push(h('p', { class: 'ug-muted' }, 'Lege einen Gegenstand aus dem Kellerlager auf die Arbeitsbank. Gelieferte Pakete packst du direkt an der Bank aus (Paket tragen, E).'));
    else {
      const actions = h(
        'div',
        { class: 'ug-row' },
        h('button', { class: 'ug-btn primary', disabled: it.examined, onclick: () => log(examine(it.id)) }, it.examined ? 'Untersucht' : 'Untersuchen'),
        h('button', { class: 'ug-btn', disabled: !it.examined || it.condition >= 95, onclick: () => log(refurbish(it.id)) }, 'Aufbereiten'),
        it.kind === 'phone' ? h('button', { class: 'ug-btn', disabled: !!it.wiped, onclick: () => log(wipePhone(it.id)) }, 'Auf Werkszustand zurücksetzen') : null,
        it.kind === 'desktop' ? h('button', { class: 'ug-btn danger', onclick: () => log(disassemble(it.id)) }, 'Komplett zerlegen') : null,
        it.stolen || it.laundered ? this.launderButton(it, log) : null,
      );
      const info = h(
        'div',
        { class: 'ug-card' },
        h('h3', {}, it.name),
        this.tags(it, { known: it.examined }),
        h(
          'table',
          { class: 'ug-table', style: 'margin-top:8px' },
          h('tbody', {},
            h('tr', {}, h('td', {}, 'Zustand'), h('td', {}, it.examined ? `${it.condition} % (${conditionLabel(it.condition)})` : 'unbekannt – untersuchen')),
            h('tr', {}, h('td', {}, 'Mängel'), h('td', {}, it.examined ? (it.defects.length ? it.defects.map((d) => UG_DEFECTS[d]?.label ?? d).join(', ') : 'keine') : 'unbekannt')),
            h('tr', {}, h('td', {}, 'Herkunft'), h('td', {}, it.stolen ? `als gestohlen gekennzeichnet (nur auf dem Marktplatz verkäuflich)${it.tampered ? ' · Manipulationsspuren' : ''}` : it.laundered ? `verschleiert – Firmenverkauf möglich, fliegt mit ${Math.round(launderDiscoveryChance(s.underground.risk.heat) * 100)} % auf` : 'unauffällig')),
            h('tr', {}, h('td', {}, 'Wert (geschätzt)'), h('td', {}, it.examined ? formatMoney(itemValue(it)) : `${formatMoney(itemValue(it) * 0.8)} – ${formatMoney(itemValue(it) * 1.2)}`)),
            h('tr', {}, h('td', {}, 'Verkauf'), h('td', {}, `Markt ${nxc(marketPrice(it, s.time.day))}${it.stolen ? '' : ` · Firma ${formatMoney(firmPrice(it))}`}`)),
          ),
        ),
        actions,
      );
      out.push(h('div', { class: 'ug-grid2' }, info, this.benchRepairs(it, log)));
      if (it.kind === 'desktop' || it.kind === 'laptop') out.push(this.benchParts(it, log));
    }
    if (this.benchLog.length) out.push(h('div', { class: 'ug-card', style: 'margin-top:14px' }, h('h3', {}, 'Arbeitsprotokoll'), ...this.benchLog.map((r) => h('div', { class: `ug-msg ${r.ok ? 'ok' : 'err'}` }, r.text))));
    return this.section('Elektronische Arbeitsbank', 'Untersuchen, zerlegen, Bauteile tauschen, reparieren und den Wert ermitteln. Jede Tätigkeit kostet Spielzeit.', ...out);
  }

  private benchRepairs(it: UgItem, log: (r: BenchResult) => void): HTMLElement {
    return h(
      'div',
      { class: 'ug-card' },
      h('h3', {}, 'Mängel beheben'),
      !it.examined ? h('p', { class: 'ug-muted' }, 'Erst nach dem Untersuchen sichtbar.') : null,
      ...(it.examined ? it.defects : []).map((d) =>
        h('div', { class: 'ug-row', style: 'justify-content:space-between;margin-bottom:6px' }, h('span', {}, UG_DEFECTS[d]?.label ?? d), h('button', { class: 'ug-btn', onclick: () => log(fixDefect(it.id, d)) }, UG_DEFECTS[d]?.fix ?? 'Beheben')),
      ),
      it.examined && !it.defects.length ? h('p', { class: 'ug-muted' }, 'Keine Mängel.') : null,
      h('p', { class: 'ug-muted' }, 'Display- und Akkutausch brauchen Ersatzteile vom Marktplatz (Spezialhardware); bei Smartphones zusätzlich die Arbeitsbank Stufe 2.'),
    );
  }

  private benchParts(it: UgItem, log: (r: BenchResult) => void): HTMLElement {
    const u = st().underground;
    const desktop = it.kind === 'desktop';
    const slots = desktop ? Object.keys(DESKTOP_SLOT_KIND) : Object.keys(LAPTOP_SLOT_PART);
    const labels = desktop ? DESKTOP_SLOT_LABEL : LAPTOP_SLOT_LABEL;
    const rows = slots.map((sl) => {
      const cur = it.parts?.[sl];
      const candidates = u.stock.filter((x) => x.kind === 'component' && x.componentId && !fitProblem(it, sl, x.componentId));
      const sel = h('select', { class: 'ug-select', 'aria-label': `Bauteil für ${labels[sl]}` }, h('option', { value: '' }, candidates.length ? '– passendes Bauteil –' : 'kein passendes Teil im Lager'), ...candidates.map((x) => h('option', { value: x.id }, `${x.name}${x.examined ? ` (${x.condition} %)` : ''}${x.stolen ? ' · heiß' : ''}`))) as HTMLSelectElement;
      return h(
        'tr',
        {},
        h('td', {}, labels[sl]),
        h('td', {}, cur ? HARDWARE[cur]?.name ?? cur : h('span', { class: 'ug-muted' }, 'leer')),
        h('td', { class: 'r' }, h('div', { class: 'ug-row', style: 'justify-content:flex-end' },
          cur ? h('button', { class: 'ug-btn', onclick: () => log(removePart(it.id, sl)) }, 'Ausbauen') : null,
          sel,
          h('button', { class: 'ug-btn', disabled: !candidates.length, onclick: () => (sel.value ? log(installPart(it.id, sl, sel.value)) : undefined) }, cur ? 'Tauschen' : 'Einbauen'),
        )),
      );
    });
    return h('div', { class: 'ug-card', style: 'margin-top:14px' }, h('h3', {}, desktop ? 'Bauteile (PC zerlegen / umbauen)' : 'Ausbaubare Teile'), h('table', { class: 'ug-table' }, h('tbody', {}, ...rows)), h('p', { class: 'ug-muted' }, 'Kompatibilität wird geprüft (Sockel, Speichertyp). Ausgebaute Teile landen als eigene Gegenstände im Kellerlager.'));
  }

  // ------------------------------------------------------------------ Wallet
  private wallet(s: GameState): HTMLElement {
    const u = s.underground;
    const rate = rateFor(s.time.day);
    const days = Array.from({ length: 10 }, (_, i) => s.time.day - 9 + i).filter((d) => d >= 1);
    const rates = days.map((d) => rateFor(d));
    const maxR = Math.max(...rates);
    const dep = h('input', { class: 'ug-input', type: 'number', min: 10, step: 50, value: this.depositEur, 'aria-label': 'Einzahlung in Euro' }) as HTMLInputElement;
    dep.addEventListener('input', () => (this.depositEur = Number(dep.value) || 0));
    const wd = h('input', { class: 'ug-input', type: 'number', min: 0.01, step: 1, value: this.withdrawNxc, 'aria-label': 'Auszahlung in NXC' }) as HTMLInputElement;
    wd.addEventListener('input', () => (this.withdrawNxc = Number(wd.value) || 0));
    const ledger = u.ledger.slice(0, this.ledgerLimit);
    return this.section(
      'Fiktives Wallet',
      'NexCoin (NXC) existiert nur im Spiel. Ein- und Auszahlungen laufen über das Firmenkonto (Buchungskategorie „Keller“).',
      h(
        'div',
        { class: 'ug-kpis' },
        h('div', { class: 'ug-kpi' }, h('div', { class: 'l' }, 'Guthaben'), h('div', { class: 'v' }, nxc(u.wallet))),
        h('div', { class: 'ug-kpi' }, h('div', { class: 'l' }, 'Gegenwert'), h('div', { class: 'v' }, formatMoney(u.wallet * rate))),
        h('div', { class: 'ug-kpi' }, h('div', { class: 'l' }, 'Kurs heute'), h('div', { class: 'v' }, `${formatMoney(rate)}`)),
      ),
      h(
        'div',
        { class: 'ug-grid2' },
        h('div', { class: 'ug-card' }, h('h3', {}, 'Einzahlen (€ → NXC)'), h('div', { class: 'ug-row' }, dep, h('span', {}, '€'), h('button', { class: 'ug-btn primary', onclick: () => this.run(() => deposit(this.depositEur), 'Eingezahlt.') }, 'Tauschen')), h('p', { class: 'ug-muted' }, `Gebühr ${FEES.deposit * 100} % · ergibt ca. ${nxc((this.depositEur * (1 - FEES.deposit)) / rate)}`)),
        h('div', { class: 'ug-card' }, h('h3', {}, 'Auszahlen (NXC → €)'), h('div', { class: 'ug-row' }, wd, h('span', {}, 'NXC'), h('button', { class: 'ug-btn', onclick: () => { this.withdrawNxc = u.wallet; this.render(); } }, 'Alles'), h('button', { class: 'ug-btn primary', onclick: () => this.run(() => withdraw(this.withdrawNxc), 'Ausgezahlt.') }, 'Auszahlen')), h('p', { class: 'ug-muted' }, `Gebühr ${FEES.withdraw * 100} % · ergibt ca. ${formatMoney(this.withdrawNxc * rate * (1 - FEES.withdraw))} · große Beträge erhöhen den Ermittlungsdruck.`)),
        h('div', { class: 'ug-card' }, h('h3', {}, 'Kursverlauf (10 Tage)'), h('div', { class: 'ug-spark' }, ...rates.map((r, i) => h('i', { class: days[i] === s.time.day ? 'today' : '', style: `height:${Math.round((r / maxR) * 100)}%`, title: `Tag ${days[i]}: ${formatMoney(r)}` })))),
      ),
      h(
        'div',
        { class: 'ug-card', style: 'margin-top:14px' },
        h('h3', {}, `Transaktionen (${u.ledger.length})`),
        h(
          'table',
          { class: 'ug-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Zeitpunkt'), h('th', {}, 'Vorgang'), h('th', { class: 'r' }, 'Wallet'), h('th', { class: 'r' }, 'Firmenkapital'), h('th', { class: 'r' }, 'Stand'))),
          h('tbody', {}, ...ledger.map((e) => h('tr', {}, h('td', {}, `Tag ${e.day}, ${formatClock(e.minute)}`), h('td', {}, e.label), h('td', { class: 'r ug-mono' }, e.nxc ? `${e.nxc > 0 ? '+' : ''}${nxc(e.nxc)}` : '–'), h('td', { class: 'r ug-mono' }, e.eur ? `${e.eur > 0 ? '+' : ''}${formatMoney(e.eur)}` : '–'), h('td', { class: 'r ug-mono' }, nxc(e.wallet))))),
        ),
        u.ledger.length > ledger.length ? h('button', { class: 'ug-btn', style: 'margin-top:8px', onclick: () => { this.ledgerLimit += 100; this.render(); } }, 'Weitere anzeigen') : null,
      ),
    );
  }

  // ------------------------------------------------------------------ Zugriff (Minispiel)
  private hackView(s: GameState): HTMLElement {
    const u = s.underground;
    const analysis = level(u, 'analysis');
    const rows = u.targets.map((t) => {
      const why = hackBlocked(u, s.time.day, t);
      const det = analysis >= 3 ? `${t.detection} %` : `${Math.max(5, t.detection - 10)}–${t.detection + 10} %`;
      return h(
        'tr',
        {},
        h('td', { class: 'ug-name' }, h('b', {}, t.label), h('small', { class: 'ug-mono' }, t.address)),
        h('td', {}, h('span', { class: `ug-tag ${t.security > maxSecurity(u) ? 'hot' : ''}` }, `Stufe ${t.security}`)),
        h('td', {}, `Firewall ${t.firewall} · Verschl. ${t.encryption}`),
        h('td', {}, det),
        h('td', { class: 'r ug-mono' }, t.status === 'offen' ? nxc(t.balance) : '–'),
        h('td', { class: 'r' }, t.status === 'offen' ? h('button', { class: 'ug-btn primary', disabled: !!why, title: why ?? '', onclick: () => this.startHack(t.id) }, 'Zugriff starten') : h('span', { class: `ug-tag ${t.status === 'geleert' ? 'ok' : 'hot'}` }, t.status)),
      );
    });
    return this.section(
      'Zugriffsprogramm',
      `Fiktive Ziel-Wallets anderer Akteure der Spielwelt (wechseln täglich). Rechenleistung ${rigPower(u)} · bis Sicherheitsstufe ${maxSecurity(u)}. Ein reines Puzzlespiel – keine echten Systeme.`,
      h('div', { class: 'ug-banner info' }, 'Jeder Zugriff besteht aus mehreren Stufen: Sicherheitsbarrieren (Ressourcen), Mustererkennung, Zeitfenster und Verschlüsselung (Logik). Die Spur steigt mit der Zeit und bei Fehlern – bei 100 % bist du entdeckt. Erfolg und Entdeckung erhöhen den Ermittlungsdruck, je nach Sicherheitsstufe.'),
      h('table', { class: 'ug-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Ziel'), h('th', {}, 'Sicherheit'), h('th', {}, 'Schutz'), h('th', {}, 'Erkennung'), h('th', { class: 'r' }, 'Guthaben'), h('th', {}))), h('tbody', {}, ...rows)),
    );
  }

  private startHack(targetId: string): void {
    const s = st();
    const u = s.underground;
    const t = u.targets.find((x) => x.id === targetId);
    const err = hackBlocked(u, s.time.day, t);
    if (err || !t) return this.run(() => err ?? 'Ziel nicht gefunden.');
    const plan = planHack(t, u);
    clear(this.main);
    const host = h('div', {});
    this.main.append(host);
    const cleanup = mountHackGame(host, t, plan, { hints: level(u, 'analysis') >= 3 || level(u, 'monitors') >= 3 }, () => {
      this.hack = null;
      this.render();
    });
    this.hack = { targetId, cleanup };
  }

  // ------------------------------------------------------------------ Ausbau
  private upgrades(s: GameState): HTMLElement {
    const u = s.underground;
    const cards = (Object.keys(UG_UPGRADES) as UgUpgradeId[]).map((id) => {
      const def = UG_UPGRADES[id];
      const lv = level(u, id);
      const max = maxLevel(id);
      const price = upgradePrice(u, id);
      const why = upgradeBlocked(s, id);
      return h(
        'div',
        { class: 'ug-up' },
        h('div', { class: 'ug-row', style: 'justify-content:space-between' }, h('b', {}, def.name), h('span', { class: 'ug-tag' }, `Stufe ${lv} / ${max}`)),
        h('div', { class: 'ug-pips' }, ...Array.from({ length: max }, (_, i) => h('i', { class: i < lv ? 'on' : '' }))),
        h('div', { class: 'ug-muted' }, `Aktuell: ${def.effects[lv] || '–'}`),
        lv < max ? h('div', {}, `Nächste Stufe: ${def.effects[lv + 1]}`) : h('div', { class: 'ug-muted' }, 'Voll ausgebaut.'),
        lv < max && price !== null ? h('button', { class: 'ug-btn primary', disabled: !!why, title: why ?? '', onclick: () => this.run(() => buyUgUpgrade(id)) }, `Ausbauen · ${formatMoney(price)}`) : null,
      );
    });
    return this.section('Keller-Ausbau', 'Bezahlt vom Firmenkapital. Jede Ausbaustufe erhöht die monatlichen Nebenkosten; Rechner und Monitore auch den Strombedarf. Neue Ausstattung erscheint direkt im Keller.', h('div', { class: 'ug-upgrades' }, ...cards));
  }

  // ------------------------------------------------------------------ Protokoll
  private log(s: GameState): HTMLElement {
    const u = s.underground;
    const t = u.totals;
    const rate = rateFor(s.time.day);
    const eurIn = u.ledger.filter((e) => e.eur > 0).reduce((a, e) => a + e.eur, 0);
    const eurOut = u.ledger.filter((e) => e.eur < 0).reduce((a, e) => a - e.eur, 0);
    const stockValue = u.stock.reduce((a, i) => a + itemValue(i), 0);
    const net = eurIn - eurOut + u.wallet * rate + stockValue;
    const kpi = (l: string, v: string, cls = '') => h('div', { class: 'ug-kpi' }, h('div', { class: 'l' }, l), h('div', { class: `v ${cls}` }, v));
    return this.section(
      'Protokoll & Bilanz',
      `Keller seit Tag ${u.boughtDay} · Razzien: ${u.risk.raids}${isClosed(u, s.time.day) ? ` · versiegelt bis Tag ${u.risk.closedUntil}` : ''}`,
      h(
        'div',
        { class: 'ug-kpis' },
        kpi('Eingekauft', nxc(t.bought)),
        kpi('Verkauft (Markt)', nxc(t.sold)),
        kpi('Erbeutet (Zugriffe)', nxc(t.hacked)),
        kpi('Eingezahlt', formatMoney(t.deposited)),
        kpi('Ausgezahlt', formatMoney(t.withdrawn)),
        kpi('Ausbau', formatMoney(t.upgrades)),
        kpi('Strafen', formatMoney(t.fines), t.fines ? 'neg' : ''),
        kpi('Beschlagnahmt', formatMoney(t.seized), t.seized ? 'neg' : ''),
        kpi('Lagerwert', formatMoney(stockValue)),
        kpi('Bilanz (inkl. Wallet & Lager)', formatMoney(net), net >= 0 ? 'pos' : 'neg'),
      ),
      h('p', { class: 'ug-muted' }, 'Bilanz = alle Geldflüsse zwischen Firma und Keller (Kauf, Ausbau, Ein-/Auszahlungen, Firmenverkäufe, Strafen) plus aktueller Wallet- und Lagerwert. Laufende Neben- und Stromkosten stehen in den Firmenfinanzen (Kategorie „Keller“).'),
      h(
        'div',
        { class: 'ug-card' },
        h('h3', {}, 'Ereignisse'),
        ...u.events.map((e) => h('div', { class: `ug-msg ${e.kind === 'razzia' || e.kind === 'warnung' ? 'err' : 'ok'}` }, h('b', {}, `Tag ${e.day}, ${formatClock(e.minute)} · ${e.title}`), h('div', {}, e.text))),
        u.events.length ? null : h('p', { class: 'ug-muted' }, 'Noch keine Ereignisse.'),
      ),
    );
  }
}
