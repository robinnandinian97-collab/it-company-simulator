import { gameStore, type GameState } from '@/state/gameStore';
import { sound } from '@/core/events';
import type { UgItem } from '@/types/domain';
import type { LootItem } from '@/types/night';
import { BUSINESS_TIERS } from '@/data/night';
import { HEAT } from '@/data/underground';
import { HARDWARE } from '@/data/hardware';
import { addHeat, capacity, rateFor, round2 } from '@/systems/underground/model';
import { bookLedger, logEvent } from '@/systems/underground/risk';
import { nextItemId, operateBlocked } from '@/systems/underground/underground';
import { fencePrice } from './loot';
import { addStreetRep } from './wanted';

/**
 * UndergroundBusinessSystem – der illegale Geschäftszweig im Keller (erweitert den Keller aus Phase 14).
 *
 * Bestehend und weiter genutzt: Werkbank (Untersuchen, Teile ausbauen, Zerlegen, Mängel beheben, Aufbereiten,
 * Zurücksetzen), Kellerrechner, Lagerregale, Marktplatz (Verkauf gegen NXC), Ermittlungsdruck und Razzien.
 * Neu:
 *  - Beute aus dem Fahrzeug ins Kellerlager bringen (storeStash) – nur auf dem Firmengelände
 *  - Hehler (fenceItem): kauft gestohlene Geräte direkt, Preis nach Ausbaustufe und Ruf in der Szene
 *  - Server ausschlachten (stripServer): Speicher und Laufwerke als einzelne Bauteile
 *  - Ausbau des Geschäftszweigs in drei Stufen (expandBusiness), bezahlt mit NXC aus dem Wallet – jede Stufe bringt
 *    mehr Ertrag, größere Werkzeugtasche und mehr Aufträge, aber auch mehr Aufmerksamkeit (riskFactor)
 */

const st = () => gameStore.getState();

export function businessTier(s: Pick<GameState, 'night'> = st()): (typeof BUSINESS_TIERS)[number] {
  return BUSINESS_TIERS[Math.min(BUSINESS_TIERS.length - 1, s.night.business.tier)];
}

/** Warum kann die nächste Ausbaustufe nicht gekauft werden (oder null) */
export function expandBlocked(s: GameState): string | null {
  const err = operateBlocked(s);
  if (err) return err;
  const next = BUSINESS_TIERS[s.night.business.tier + 1];
  if (!next) return 'Höchste Ausbaustufe erreicht.';
  if (s.night.wanted.streetRep < s.night.business.tier * 15) return `Dafür brauchst du mehr Ruf in der Szene (${s.night.business.tier * 15}).`;
  if (s.underground.wallet < next.price) return `Es fehlen ${round2(next.price - s.underground.wallet).toLocaleString('de-DE')} NXC im Wallet.`;
  return null;
}

/** Nächste Ausbaustufe des illegalen Geschäftszweigs kaufen */
export function expandBusiness(): string | null {
  const s = st();
  const err = expandBlocked(s);
  if (err) return err;
  const next = BUSINESS_TIERS[s.night.business.tier + 1];
  s.updateUnderground((u) => {
    bookLedger(u, 'ausbau', `Geschäftszweig ausgebaut: ${next.name}`, -next.price, 0);
    logEvent(u, 'info', next.name, next.text);
    addHeat(u, 2 + s.night.business.tier * 2);
  });
  s.updateNight((n) => {
    n.business.tier += 1;
    n.log.unshift({ day: s.time.day, minute: s.time.minute, title: `Ausbau: ${next.name}`, text: next.text });
  });
  sound('cash');
  return null;
}

/** Beute aus dem Firmenwagen ins Kellerlager bringen (soweit Platz ist). Rückgabe: Fehler oder null */
export function storeStash(): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  if (!s.night.stash.length) return 'Keine Beute im Fahrzeug.';
  if (s.field.at !== 'office') return 'Erst mit dem Fahrzeug zurück aufs Firmengelände fahren.';
  if (s.night.run) return 'Nicht während eines Einbruchs.';
  const free = capacity(s.underground) - s.underground.stock.length;
  if (free <= 0) return 'Das Kellerlager ist voll (Ausbau → Lagerbereich, oder Ware verkaufen/zerlegen).';
  const moving = s.night.stash.slice(0, free);
  s.updateUnderground((u) => {
    for (const it of moving) u.stock.push(structuredClone(it) as UgItem);
    logEvent(u, 'info', 'Beute eingelagert', `${moving.length} Gerät(e) aus dem Firmenwagen ins Kellerlager gebracht.`);
  });
  s.updateNight((n) => void (n.stash = n.stash.slice(moving.length)));
  sound('store');
  const left = s.night.stash.length - moving.length;
  return left > 0 ? `Nur ${moving.length} Gerät(e) eingelagert – das Lager ist voll (${left} bleiben im Fahrzeug).` : null;
}

/** Erlös beim Hehler in NXC (0 = kein Hehler) */
export function fenceQuote(it: UgItem, s: Pick<GameState, 'night' | 'time'> = st()): number {
  const eur = fencePrice(it as LootItem, s.night.business.tier, s.night.wanted.streetRep);
  return eur > 0 ? round2(eur / rateFor(s.time.day)) : 0;
}

/** Gegenstand aus dem Kellerlager an den Hehler verkaufen (NXC ins Wallet, weniger Aufsehen als der Marktplatz) */
export function fenceItem(id: string): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  if (s.night.business.tier < 1) return 'Du hast noch keinen Hehler-Kontakt (Ausbau des Geschäftszweigs).';
  const it = s.underground.stock.find((x) => x.id === id);
  if (!it) return 'Gegenstand nicht im Kellerlager.';
  if (!it.stolen) return 'Der Hehler nimmt nur heiße Ware – saubere Geräte über Marktplatz oder Firma verkaufen.';
  const nxc = fenceQuote(it, s);
  if (!(nxc > 0)) return 'Dafür zahlt der Hehler nichts.';
  s.updateUnderground((u) => {
    u.stock = u.stock.filter((x) => x.id !== id);
    if (u.benchItem === id) u.benchItem = null;
    bookLedger(u, 'hehler', `An Hehler verkauft: ${it.name}`, nxc, 0);
    u.totals.sold = round2(u.totals.sold + nxc);
    addHeat(u, HEAT.sellStolen * 0.6);
  });
  s.updateNight((n) => {
    n.business.fenced += 1;
    n.business.fenceEarnings = round2(n.business.fenceEarnings + nxc);
    addStreetRep(n, 0.6);
  });
  sound('cash');
  return null;
}

/** Bauteile, die beim Ausschlachten eines Servers anfallen */
export const SERVER_PARTS = ['ram-ddr5-32', 'ram-ddr5-32', 'ssd-2tb', 'hdd-8tb-nas'].filter((id) => !!HARDWARE[id]);

/** Server ausschlachten: Speicher und Laufwerke als Einzelteile ins Lager (das Gehäuse wird entsorgt) */
export function stripServer(id: string): string | null {
  const s = st();
  const err = operateBlocked(s);
  if (err) return err;
  const it = s.underground.stock.find((x) => x.id === id);
  if (!it || it.kind !== 'server') return 'Nur Server lassen sich ausschlachten.';
  const free = capacity(s.underground) - s.underground.stock.length + 1;
  if (free < SERVER_PARTS.length) return `Zum Ausschlachten werden ${SERVER_PARTS.length} freie Lagerplätze benötigt (frei: ${free}).`;
  s.updateUnderground((u) => {
    u.stock = u.stock.filter((x) => x.id !== id);
    if (u.benchItem === id) u.benchItem = null;
    for (const comp of SERVER_PARTS) {
      u.stock.push({ id: nextItemId(u), kind: 'component', name: HARDWARE[comp]?.name ?? comp, componentId: comp, condition: it.condition, examined: true, quality: it.quality, rarity: 'gewoehnlich', stolen: true, base: 0, paid: 0, day: s.time.day, defects: [] });
    }
    logEvent(u, 'info', 'Server ausgeschlachtet', `${it.name}: ${SERVER_PARTS.length} Bauteile ausgebaut.`);
  });
  s.advanceMinutes(30);
  sound('drawer');
  return null;
}
