import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatClock, formatMoney } from '@/core/format';
import type { UgItem, UgUpgradeId, UndergroundState } from '@/types/domain';
import { HARDWARE } from '@/data/hardware';
import { BASEMENT, FEES, HEAT, LAUNDER, PARCEL_SPOTS, RIG_SLOTS, SPECIALS, UG_UPGRADES } from '@/data/underground';
import { inventoryCount, storageCapacity } from '@/systems/company/expansion';
import { absNow, addHeat, capacity, generateOffers, itemValue, level, maxLevel, rateFor, round2, seeded } from './model';
import { bookLedger, dailyRisk, isClosed, logEvent } from './risk';
import { generateTargets } from './hacking';
import { accountsWatched } from '@/systems/night/wanted';

/**
 * Geheimer Keller (Phase 14) – Kernsystem der fiktiven Untergrundwirtschaft.
 *
 * - Kauf des Kellers ab Unternehmensstufe 10 (Firmenkapital, Buchungskategorie „Keller“)
 * - Fiktives Wallet in NexCoin (NXC): Ein-/Auszahlung über das Firmenkonto mit Tagesskurs und Gebühr
 * - Marktplatz: Tagesangebote, Bestellung mit Lieferzeit, Lieferung als Paket im Keller, Auspacken ins Kellerlager
 * - Verkauf (Marktplatz gegen NXC oder legal über die Firma), Umbuchung von Bauteilen ins/aus dem Firmenlager
 * - Ausbau (Rechner, Monitore, Arbeitsbank, Lager, Analyse, Abschirmung), laufende Kosten
 * - processUnderground() in der Store-Kette: Tageswechsel (Sortiment, Ziele, Risiko) und Lieferungen
 *
 * Alle Wallet- und Geldbewegungen landen im Kellerprotokoll (underground.ledger); Bewegungen des
 * Firmenkapitals zusätzlich als Buchung (company.transactions, Kategorie 'underground').
 */

const st = () => gameStore.getState();

// ---------------------------------------------------------------- Zugang
export function basementBlocked(s: GameState): string | null {
  if (s.underground.owned) return 'Der Keller gehört dir bereits.';
  if (s.company.level < BASEMENT.level) return `Ab Unternehmensstufe ${BASEMENT.level}.`;
  if (s.company.money < BASEMENT.price) return `Es fehlen ${formatMoney(BASEMENT.price - s.company.money)}.`;
  return null;
}

export function buyBasement(): string | null {
  const s = st();
  const err = basementBlocked(s);
  if (err) return err;
  s.addTransaction(-BASEMENT.price, 'Kauf Kellerräume (Ausbau, Strom, Lüftung)', 'underground');
  s.updateUnderground((u) => {
    u.owned = true;
    u.boughtDay = s.time.day;
    u.lastDay = s.time.day;
    bookLedger(u, 'kauf-keller', 'Kauf der Kellerräume', 0, -BASEMENT.price);
    logEvent(u, 'info', 'Keller übernommen', 'Die Kellertür im Flur (westliches Ende) ist jetzt offen. Unten warten Rechner, Arbeitsbank, Lager und Router.');
  });
  refreshDaily(true);
  s.setFlag('underground-owned');
  sound('cash');
  notify('Die Kellertür am westlichen Ende des Flurs ist jetzt offen.', 'success', 'Keller gekauft');
  return null;
}

/** Warum gerade nichts im Keller geht – oder null */
export function operateBlocked(s: GameState): string | null {
  const u = s.underground;
  if (!u.owned) return 'Kein Keller vorhanden.';
  if (isClosed(u, s.time.day)) return `Der Keller ist versiegelt (bis einschließlich Tag ${u.risk.closedUntil}).`;
  return null;
}

// ---------------------------------------------------------------- Wallet
export const rateToday = (): number => rateFor(st().time.day);

/** € vom Firmenkonto in NXC tauschen */
export function deposit(eur: number): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  eur = round2(eur);
  if (!(eur >= 10)) return 'Mindestens 10 € einzahlen.';
  if (s.company.money < eur) return 'Nicht genug Firmenkapital.';
  const rate = rateFor(s.time.day);
  const nxc = round2((eur * (1 - FEES.deposit)) / rate);
  s.addTransaction(-eur, `Keller: Tausch in ${nxc.toLocaleString('de-DE')} NXC`, 'underground');
  s.updateUnderground((u) => {
    bookLedger(u, 'einzahlung', `Einzahlung ${formatMoney(eur)} zum Kurs ${formatMoney(rate)}/NXC (Gebühr ${FEES.deposit * 100} %)`, nxc, -eur);
    u.totals.deposited = round2(u.totals.deposited + eur);
  });
  sound('cash');
  return null;
}

/** NXC zurück in € tauschen (große Beträge erhöhen den Ermittlungsdruck) */
export function withdraw(nxc: number): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  nxc = round2(nxc);
  if (!(nxc > 0)) return 'Betrag eingeben.';
  if (s.underground.wallet < nxc) return 'Nicht genug Guthaben im Wallet.';
  if (accountsWatched(s.night)) return 'Deine Konten werden beobachtet (Fahndung ab 4 Sternen) – Auszahlungen fallen jetzt sofort auf.';
  const rate = rateFor(s.time.day);
  const eur = round2(nxc * rate * (1 - FEES.withdraw));
  s.updateUnderground((u) => {
    bookLedger(u, 'auszahlung', `Auszahlung ${nxc.toLocaleString('de-DE')} NXC zum Kurs ${formatMoney(rate)}/NXC (Gebühr ${FEES.withdraw * 100} %)`, -nxc, eur);
    u.totals.withdrawn = round2(u.totals.withdrawn + eur);
    addHeat(u, Math.max(0, (eur - HEAT.withdrawFree) / 1000) * HEAT.withdrawPer1000);
  });
  s.addTransaction(eur, `Keller: Auszahlung aus Wallet (${nxc.toLocaleString('de-DE')} NXC)`, 'underground');
  sound('cash');
  return null;
}

// ---------------------------------------------------------------- Marktplatz
/** Neue Gegenstands-ID (im updateUnderground aufrufen) */
export function nextItemId(u: UndergroundState): string {
  u.seq += 1;
  return `ugi-${u.seq}`;
}

export function orderBlocked(s: GameState, offerId: string, qty: number): string | null {
  const err = operateBlocked(s);
  if (err) return err;
  const o = s.underground.offers.find((x) => x.id === offerId);
  if (!o) return 'Angebot nicht mehr verfügbar.';
  if (qty < 1 || qty > o.stock) return `Nur noch ${o.stock} verfügbar.`;
  if (s.underground.wallet < o.price * qty) return 'Nicht genug NXC im Wallet.';
  return null;
}

export function placeOrder(offerId: string, qty = 1): string | null {
  const s = st();
  const err = orderBlocked(s, offerId, qty);
  if (err) return err;
  const now = absNow(s);
  s.updateUnderground((u) => {
    const o = u.offers.find((x) => x.id === offerId)!;
    const total = round2(o.price * qty);
    o.stock -= qty;
    u.seq += 1;
    const number = `DN-${7000 + u.seq}`;
    // Lieferung: nach deliveryDays Tagen zwischen 10 und 22 Uhr
    const rnd = seeded(now + u.seq * 13);
    const etaDay = s.time.day + o.deliveryDays;
    const eta = (etaDay - 1) * 1440 + 600 + Math.floor(rnd() * 48) * 15;
    u.orders.unshift({ id: `ugord-${u.seq}`, number, item: structuredClone(o.item), qty, total, seller: o.seller, scam: o.scam, created: now, eta, status: 'unterwegs' });
    if (u.orders.length > 80) u.orders.length = 80;
    bookLedger(u, 'kauf', `Bestellung ${number}: ${qty} × ${o.item.name} bei ${o.seller}`, -total, 0);
    u.totals.bought = round2(u.totals.bought + total);
    addHeat(u, (o.item.stolen ? HEAT.buyStolen : HEAT.buyLegit) * qty);
  });
  sound('store');
  return null;
}

/** fällige Lieferungen als Paket in den Keller legen */
function processDeliveries(): void {
  const s = st();
  const u = s.underground;
  if (isClosed(u, s.time.day)) return; // Kurier stellt erst nach der Öffnung zu
  const now = absNow(s);
  const due = u.orders.filter((o) => o.status === 'unterwegs' && o.eta <= now);
  if (!due.length) return;
  const msgs: { text: string; kind: 'success' | 'warning' | 'error' }[] = [];
  s.updateUnderground((x) => {
    for (const ref of due) {
      const o = x.orders.find((y) => y.id === ref.id)!;
      const used = new Set(x.parcels.map((p) => p.spot));
      const spot = PARCEL_SPOTS.findIndex((_, i) => !used.has(i));
      if (spot < 0) break; // kein Platz am Treppenfuß – später erneut
      const rnd = seeded(o.eta + x.seq * 7);
      // Abgefangene Sendung (nur gestohlene Ware)
      if (o.item.stolen && rnd() < 0.05) {
        o.status = 'abgefangen';
        o.deliveredAt = now;
        addHeat(x, 4);
        logEvent(x, 'warnung', `Sendung ${o.number} abgefangen`, 'Der Zoll hat das Paket beschlagnahmt. Das Geld ist weg und der Ermittlungsdruck steigt.');
        msgs.push({ text: `Sendung ${o.number} wurde abgefangen.`, kind: 'error' });
        continue;
      }
      const items: UgItem[] = [];
      for (let i = 0; i < o.qty; i++) {
        const it: UgItem = { ...structuredClone(o.item), id: nextItemId(x), paid: round2(o.total / o.qty), day: s.time.day, examined: false };
        if (o.scam) {
          // Betrug: Ware in deutlich schlechterem Zustand als angeboten
          it.condition = Math.max(5, Math.round(it.condition * 0.35));
          if (!it.defects.includes('scratches') && it.kind !== 'special' && it.kind !== 'component') it.defects.push('scratches');
        }
        items.push(it);
      }
      o.status = o.scam ? 'betrug' : 'zugestellt';
      o.deliveredAt = now;
      x.parcels.push({ id: `ugp-${o.id}`, orderNumber: o.number, items, spot });
      if (o.scam) logEvent(x, 'warnung', `Betrug bei ${o.number}`, `${o.seller} hat Schrott geliefert – der Zustand ist deutlich schlechter als angegeben.`);
      msgs.push({ text: `Paket ${o.number} (${o.qty} × ${o.item.name}) liegt am Fuß der Kellertreppe.`, kind: o.scam ? 'warning' : 'success' });
    }
  });
  for (const m of msgs) notify(m.text, m.kind, 'Keller: Lieferung');
}

/** Paket auspacken: Inhalt ins Kellerlager (Platz nötig) */
export function unpackParcel(parcelId: string): string | null {
  const s = st();
  const p = s.underground.parcels.find((x) => x.id === parcelId);
  if (!p) return 'Paket nicht gefunden.';
  const free = capacity(s.underground) - s.underground.stock.length;
  if (free < p.items.length) return `Im Kellerlager ist zu wenig Platz (${free} frei, ${p.items.length} benötigt). Verkaufe etwas oder baue das Lager aus.`;
  s.updateUnderground((u) => {
    const x = u.parcels.find((y) => y.id === parcelId)!;
    u.stock.push(...x.items);
    u.parcels = u.parcels.filter((y) => y.id !== parcelId);
  });
  sound('place');
  notify(`${p.items.length} Gegenstand/Gegenstände eingelagert.`, 'success', `Paket ${p.orderNumber}`);
  return null;
}

// ---------------------------------------------------------------- Verkauf und Umbuchung
/** Erlös auf dem Marktplatz (NXC) */
export function marketPrice(it: UgItem, day: number): number {
  return round2((itemValue(it) * (it.stolen ? 0.6 : 0.78)) / rateFor(day));
}
/** Erlös bei legalem Verkauf über die Firma (€) – nur für nicht gekennzeichnete Ware */
export const firmPrice = (it: UgItem): number => round2(itemValue(it) * 0.85);

function removeStock(u: UndergroundState, id: string): UgItem | undefined {
  const it = u.stock.find((x) => x.id === id);
  if (!it) return undefined;
  u.stock = u.stock.filter((x) => x.id !== id);
  if (u.benchItem === id) u.benchItem = null;
  return it;
}

/** Wahrscheinlichkeit, dass verschleierte Ware (bench.launderItem) beim Firmenverkauf auffliegt */
export const launderDiscoveryChance = (heat: number): number => round2(Math.min(0.5, LAUNDER.discoveryBase + heat / 500));

/** rnd nur für verschleierte Ware beim Firmenverkauf (Entdeckung); für Tests steuerbar */
export function sellItem(id: string, channel: 'market' | 'firm', rnd: () => number = Math.random): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  const it = s.underground.stock.find((x) => x.id === id);
  if (!it) return 'Gegenstand nicht im Kellerlager.';
  if (channel === 'firm') {
    if (it.stolen) return 'Als gestohlen gekennzeichnete Ware kann nicht legal über die Firma verkauft werden.';
    if (it.laundered && rnd() < launderDiscoveryChance(s.underground.risk.heat)) {
      // aufgeflogen: Ware beschlagnahmt, kein Erlös, Strafe, Reputation, mehr Ermittlungsdruck
      const fine = round2(itemValue(it) * LAUNDER.fineShare);
      s.updateUnderground((u) => {
        removeStock(u, id);
        bookLedger(u, 'beschlagnahme', `Beim Firmenverkauf aufgeflogen: ${it.name}`, 0, -fine);
        addHeat(u, LAUNDER.heatDiscovered);
        logEvent(u, 'warnung', 'Verschleierung aufgeflogen', `${it.name}: Der Käufer hat die Herkunft geprüft. Gerät beschlagnahmt, Strafe ${formatMoney(fine)}.`);
      });
      s.addTransaction(-fine, `Bußgeld: Hehlerware verkauft (${it.name})`, 'misc');
      s.addReputation(-LAUNDER.reputation);
      sound('error');
      // Rückgabe als Meldung (rot), obwohl der Vorgang abgeschlossen ist: kein Erlös
      return `Aufgeflogen: Der Käufer hat die Herkunft von „${it.name}“ geprüft. Gerät beschlagnahmt, Strafe ${formatMoney(fine)}, Reputation −${LAUNDER.reputation}.`;
    }
    const eur = firmPrice(it);
    s.updateUnderground((u) => {
      removeStock(u, id);
      bookLedger(u, 'firmenverkauf', `Gebrauchtverkauf über die Firma: ${it.name}`, 0, eur);
      u.totals.sold = round2(u.totals.sold + eur / rateFor(s.time.day));
    });
    s.addTransaction(eur, `Gebrauchtwarenverkauf: ${it.name}`, 'income');
  } else {
    const nxc = marketPrice(it, s.time.day);
    s.updateUnderground((u) => {
      removeStock(u, id);
      bookLedger(u, 'verkauf', `Verkauf auf dem Marktplatz: ${it.name}`, nxc, 0);
      u.totals.sold = round2(u.totals.sold + nxc);
      addHeat(u, it.stolen ? HEAT.sellStolen : HEAT.sellLegit);
    });
  }
  sound('cash');
  return null;
}

/** Bauteil (nicht gestohlen) ins Ersatzteillager der Firma übernehmen */
export function transferToFirm(id: string): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  const it = s.underground.stock.find((x) => x.id === id);
  if (!it) return 'Gegenstand nicht im Kellerlager.';
  if (it.kind !== 'component' || !it.componentId || !HARDWARE[it.componentId]) return 'Nur einzelne Bauteile aus dem Hardware-Katalog passen ins Firmenlager.';
  if (it.stolen) return 'Gestohlene Ware gehört nicht ins Firmenlager – zu riskant.';
  if (it.defects.length) return 'Defekte Bauteile zuerst an der Arbeitsbank richten.';
  if (inventoryCount(s) >= storageCapacity(s)) return 'Das Firmenlager ist voll.';
  s.updateUnderground((u) => {
    removeStock(u, id);
    bookLedger(u, 'umbuchung', `Ins Firmenlager übernommen: ${it.name}`, 0, 0);
  });
  s.addInventory(it.componentId, 1);
  sound('place');
  return null;
}

/** Bauteil aus dem Firmenlager in den Keller holen (z. B. zum Aufrüsten eines PCs an der Arbeitsbank) */
export function takeFromFirm(componentId: string): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  const hw = HARDWARE[componentId];
  if (!hw) return 'Unbekanntes Bauteil.';
  if ((s.inventory[componentId] ?? 0) < 1) return 'Nicht im Firmenlager vorrätig.';
  if (s.underground.stock.length >= capacity(s.underground)) return 'Das Kellerlager ist voll.';
  s.addInventory(componentId, -1);
  s.updateUnderground((u) => {
    u.stock.push({ id: nextItemId(u), kind: 'component', name: hw.name, componentId, condition: 100, examined: true, quality: 'B', rarity: 'gewoehnlich', stolen: false, base: hw.price, paid: 0, day: s.time.day, defects: [] });
    bookLedger(u, 'umbuchung', `Aus dem Firmenlager geholt: ${hw.name}`, 0, 0);
  });
  sound('pickup');
  return null;
}

// ---------------------------------------------------------------- Kellerrechner (Spezialhardware)
export function installInRig(id: string): string | null {
  const s = st();
  const it = s.underground.stock.find((x) => x.id === id);
  if (!it?.specialId || !SPECIALS[it.specialId]?.rig) return 'Nur Spezialhardware lässt sich im Kellerrechner verbauen.';
  if (s.underground.rig.length >= RIG_SLOTS) return 'Alle Erweiterungsplätze sind belegt.';
  s.updateUnderground((u) => {
    const x = removeStock(u, id)!;
    u.rig.push(x);
  });
  sound('place');
  return null;
}

export function removeFromRig(id: string): string | null {
  const s = st();
  if (s.underground.stock.length >= capacity(s.underground)) return 'Das Kellerlager ist voll.';
  s.updateUnderground((u) => {
    const x = u.rig.find((y) => y.id === id);
    if (!x) return;
    u.rig = u.rig.filter((y) => y.id !== id);
    u.stock.push(x);
  });
  return null;
}

// ---------------------------------------------------------------- Ausbau
export function upgradePrice(u: UndergroundState, id: UgUpgradeId): number | null {
  const def = UG_UPGRADES[id];
  const idx = level(u, id) - def.start;
  return def.prices[idx] ?? null;
}

export function upgradeBlocked(s: GameState, id: UgUpgradeId): string | null {
  if (!s.underground.owned) return 'Kein Keller vorhanden.';
  const price = upgradePrice(s.underground, id);
  if (price === null || level(s.underground, id) >= maxLevel(id)) return 'Höchste Stufe erreicht.';
  if (s.company.money < price) return 'Nicht genug Firmenkapital.';
  return null;
}

export function buyUgUpgrade(id: UgUpgradeId): string | null {
  const s = st();
  const err = upgradeBlocked(s, id);
  if (err) return err;
  const price = upgradePrice(s.underground, id)!;
  const def = UG_UPGRADES[id];
  const next = level(s.underground, id) + 1;
  s.addTransaction(-price, `Keller-Ausbau: ${def.name} Stufe ${next}`, 'underground');
  s.updateUnderground((u) => {
    u.upgrades[id] = next;
    bookLedger(u, 'ausbau', `${def.name} auf Stufe ${next}: ${def.effects[next]}`, 0, -price);
    u.totals.upgrades = round2(u.totals.upgrades + price);
  });
  sound('cash');
  notify(def.effects[next], 'success', `${def.name} – Stufe ${next}`);
  return null;
}

// ---------------------------------------------------------------- Laufende Kosten (in Wirtschaft/Finanzen eingespeist)
export function undergroundMonthly(s: GameState): { label: string; amount: number }[] {
  const u = s.underground;
  if (!u.owned) return [];
  const levels = (Object.keys(u.upgrades) as UgUpgradeId[]).reduce((a, id) => a + Math.max(0, level(u, id) - UG_UPGRADES[id].start), 0);
  return [{ label: 'Keller: Wartung, Lüftung, Nebenkosten', amount: BASEMENT.maintenance + levels * BASEMENT.maintenancePerLevel }];
}

export function undergroundPower(s: GameState): { label: string; kwhPerDay: number }[] {
  const u = s.underground;
  if (!u.owned) return [];
  return [{ label: 'Keller (Rechner, Monitore, Arbeitsbank)', kwhPerDay: round2(BASEMENT.kwhBase + BASEMENT.kwhPerRig * level(u, 'rig') + BASEMENT.kwhPerMonitor * level(u, 'monitors')) }];
}

// ---------------------------------------------------------------- Tagesverarbeitung
function refreshDaily(force = false): void {
  const s = st();
  const u = s.underground;
  const day = s.time.day;
  if (force || u.offersDay !== day) {
    const offers = generateOffers(day, u);
    s.updateUnderground((x) => {
      x.offers = offers;
      x.offersDay = day;
    });
  }
  if (force || st().underground.targetsDay !== day) {
    const targets = generateTargets(day, st().underground);
    s.updateUnderground((x) => {
      x.targets = targets;
      x.targetsDay = day;
    });
  }
}

let processing = false;

/** In der Store-Kette: Tageswechsel (Risiko, Sortiment, Ziele) und Lieferungen (idempotent, Reentrancy-Schutz) */
export function processUnderground(): void {
  if (processing) return;
  const s0 = st();
  if (s0.mode === 'boot' || s0.mode === 'menu' || !s0.underground.owned) return;
  processing = true;
  try {
    const day = s0.time.day;
    const last = s0.underground.lastDay;
    if (day > last) {
      // übersprungene Tage einzeln nachholen (Meldungen nur für den letzten)
      for (let d = last + 1; d <= day; d++) dailyRisk(d, d === day);
      st().updateUnderground((u) => void (u.lastDay = day));
    }
    refreshDaily();
    processDeliveries();
  } finally {
    processing = false;
  }
}

/** Uhrzeit-Text für Protokolle */
export const clockText = (day: number, minute: number): string => `Tag ${day}, ${formatClock(minute)}`;
