import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import type { InvEntry, InvItemDef, PlayerInvState } from '@/types/inventory';
import { BASE_CARRY, HOTBAR_SIZE, INV_GRID, INV_ITEMS, RESALE_FACTOR } from '@/data/inventoryItems';
import { rateFor, round2 } from '@/systems/underground/model';
import { bookLedger } from '@/systems/underground/risk';

/**
 * Spielerinventar (Erweiterung W1) – Regeln ohne Darstellung.
 *
 * - Gewicht und Tragfähigkeit: Grundwert (Hosen-/Jackentaschen) + umgehängte Tasche bzw. Rucksack.
 * - Raster mit INV_GRID Plätzen; Gegenstände lassen sich verschieben, tauschen und zusammenlegen (Stapel).
 * - Schnellzugriff 1–5 verweist auf Inventareinträge; verschwindet ein Eintrag, wird der Platz frei.
 * - Ablegen legt den Gegenstand an eine Weltposition (bleibt gespeichert), Aufheben holt ihn zurück.
 * - Benutzen je nach Gegenstand (Lampe, Stadtplan, Getränk, Geldbörse, Bargeld, Tasche, Kleidung).
 * - Verkaufen: saubere Ware als Privatverkauf aufs Firmenkonto; Ware aus Einbrüchen nur über den Hehler (Keller).
 *
 * Alle Aktionen liefern null (ok) oder eine Fehlermeldung. Zufall nur über Math.random (Kern-Nachspielen).
 */

const st = () => gameStore.getState();
const absMinute = (s: Pick<GameState, 'time'>): number => (s.time.day - 1) * 1440 + s.time.minute;
/** Wirkdauer eines Energydrinks (Spielminuten) */
export const BOOST_MINUTES = 90;
/** Energydrink wirkt gerade */
export const boostActive = (s: Pick<GameState, 'time' | 'playerInv'> = st()): boolean => s.playerInv.boostUntil > absMinute(s);

export const itemDef = (defId: string): InvItemDef | undefined => INV_ITEMS[defId];
const defOf = (e: InvEntry): InvItemDef => INV_ITEMS[e.def];

/** Gewicht eines Eintrags (kg) */
export const entryWeight = (e: InvEntry): number => (defOf(e)?.weight ?? 0) * e.qty;
/** Gesamtgewicht (kg) */
export const totalWeight = (inv: PlayerInvState): number => round2(inv.items.reduce((sum, e) => sum + entryWeight(e), 0));
/** Tragfähigkeit (kg): Grundwert + umgehängte Tasche */
export function carryCapacity(inv: PlayerInvState): number {
  const bag = inv.bag ? inv.items.find((e) => e.uid === inv.bag) : undefined;
  return BASE_CARRY + (bag ? (defOf(bag)?.carry ?? 0) : 0);
}
/** Auslastung 0…1+ */
export const loadRatio = (inv: PlayerInvState): number => totalWeight(inv) / carryCapacity(inv);
/** Laufgeschwindigkeit nach Last (ab 75 % Auslastung etwas langsamer) */
export const loadSpeed = (inv: PlayerInvState): number => (loadRatio(inv) > 0.75 ? 0.9 : 1);

export function findEntry(inv: PlayerInvState, uid: string): InvEntry | undefined {
  return inv.items.find((e) => e.uid === uid);
}
/** Eintrag im ausgewählten Schnellzugriffsplatz */
export function selectedEntry(inv: PlayerInvState = st().playerInv): InvEntry | undefined {
  const uid = inv.selected >= 0 ? inv.hotbar[inv.selected] : null;
  return uid ? findEntry(inv, uid) : undefined;
}
/** Anzahl eines Gegenstands im Inventar */
export const countOf = (inv: PlayerInvState, defId: string): number => inv.items.filter((e) => e.def === defId).reduce((n, e) => n + e.qty, 0);
export const hasItem = (defId: string, inv: PlayerInvState = st().playerInv): boolean => countOf(inv, defId) > 0;
/** getragene Ausrüstung (Handschuhe, Schuhe) */
export const isWorn = (defId: string, inv: PlayerInvState = st().playerInv): boolean => inv.worn.some((u) => findEntry(inv, u)?.def === defId);

function freeSlot(inv: PlayerInvState): number {
  const used = new Set(inv.items.map((e) => e.slot));
  for (let i = 0; i < INV_GRID; i++) if (!used.has(i)) return i;
  return -1;
}

/** Verweise auf einen entfernten Eintrag lösen (Schnellzugriff, Tasche, Kleidung, Lampe) */
function unlink(inv: PlayerInvState, uid: string): void {
  inv.hotbar = inv.hotbar.map((h) => (h === uid ? null : h));
  if (inv.bag === uid) inv.bag = null;
  inv.worn = inv.worn.filter((u) => u !== uid);
  if (inv.lightOn === uid) inv.lightOn = null;
}

export interface AddExtra {
  stolen?: boolean;
  cond?: number;
  data?: InvEntry['data'];
}

/** Passt die Menge noch ins Inventar? (null = ja) */
export function canAdd(inv: PlayerInvState, defId: string, qty = 1, extra: AddExtra = {}): string | null {
  const def = INV_ITEMS[defId];
  if (!def) return 'Unbekannter Gegenstand.';
  if (!(qty >= 1) || !Number.isInteger(qty)) return 'Ungültige Menge.';
  const weight = def.weight * qty;
  if (totalWeight(inv) + weight > carryCapacity(inv) + 1e-6) {
    return `Zu schwer: ${def.name} wiegt ${fmtKg(weight)}, frei sind noch ${fmtKg(Math.max(0, carryCapacity(inv) - totalWeight(inv)))}.${inv.bag ? '' : ' Mit einer Tasche kannst du mehr tragen.'}`;
  }
  // Platz: vorhandene Stapel auffüllen, Rest braucht freie Rasterplätze
  let rest = qty;
  if (def.stack > 1 && !extra.data) {
    for (const e of inv.items) if (e.def === defId && !!e.stolen === !!extra.stolen && !e.data) rest -= Math.min(rest, def.stack - e.qty);
  }
  const need = rest > 0 ? Math.ceil(rest / def.stack) : 0;
  const free = INV_GRID - inv.items.length;
  if (need > free) return 'Im Inventar ist kein Platz mehr frei.';
  return null;
}

/** Gegenstand ins Inventar legen (im updatePlayerInv). Rückgabe: UID des (ersten) Eintrags */
function addTo(inv: PlayerInvState, defId: string, qty: number, extra: AddExtra = {}): string {
  const def = INV_ITEMS[defId];
  let rest = qty;
  let first = '';
  if (def.stack > 1 && !extra.data) {
    for (const e of inv.items) {
      if (rest <= 0) break;
      if (e.def !== defId || !!e.stolen !== !!extra.stolen || e.data) continue;
      const add = Math.min(rest, def.stack - e.qty);
      if (add <= 0) continue;
      e.qty += add;
      rest -= add;
      first ||= e.uid;
    }
  }
  while (rest > 0) {
    const n = Math.min(rest, def.stack);
    inv.seq += 1;
    const e: InvEntry = { uid: `inv-${inv.seq}`, def: defId, qty: n, slot: freeSlot(inv) };
    if (extra.stolen) e.stolen = true;
    if (extra.cond !== undefined) e.cond = extra.cond;
    if (extra.data) e.data = { ...extra.data };
    inv.items.push(e);
    first ||= e.uid;
    rest -= n;
  }
  return first;
}

/** Menge aus einem Eintrag entfernen (im updatePlayerInv) */
function takeFrom(inv: PlayerInvState, uid: string, qty: number): InvEntry | null {
  const e = findEntry(inv, uid);
  if (!e) return null;
  const n = Math.min(qty, e.qty);
  if (n >= e.qty) {
    inv.items = inv.items.filter((x) => x.uid !== uid);
    unlink(inv, uid);
    return e;
  }
  e.qty -= n;
  return { ...structuredClone(e), qty: n };
}

const fmtKg = (kg: number): string => `${kg.toLocaleString('de-DE', { maximumFractionDigits: kg < 1 ? 2 : 1 })} kg`;

// ---------------------------------------------------------------- Aktionen

/** Gegenstand aufnehmen (Lieferung, Beute, Entwickler) */
export function giveItem(defId: string, qty = 1, extra: AddExtra = {}): string | null {
  const s = st();
  const err = canAdd(s.playerInv, defId, qty, extra);
  if (err) return err;
  s.updatePlayerInv((inv) => {
    addTo(inv, defId, qty, extra);
  });
  return null;
}

/** Menge eines Eintrags entfernen (z. B. verbraucht, übergeben). Für andere Systeme. */
export function removeItem(uid: string, qty = 1): string | null {
  const s = st();
  if (!findEntry(s.playerInv, uid)) return 'Gegenstand nicht im Inventar.';
  s.updatePlayerInv((inv) => {
    takeFrom(inv, uid, qty);
  });
  return null;
}

/** Eintrag auf einen anderen Rasterplatz ziehen: verschieben, tauschen oder auf gleichen Stapel legen */
export function moveItem(uid: string, slot: number): string | null {
  const s = st();
  if (!Number.isInteger(slot) || slot < 0 || slot >= INV_GRID) return 'Ungültiger Platz.';
  const e = findEntry(s.playerInv, uid);
  if (!e) return 'Gegenstand nicht im Inventar.';
  if (e.slot === slot) return null;
  s.updatePlayerInv((inv) => {
    const src = findEntry(inv, uid)!;
    const other = inv.items.find((x) => x.slot === slot);
    const def = defOf(src);
    if (other && other.def === src.def && def.stack > 1 && !!other.stolen === !!src.stolen && !other.data && !src.data && other.qty < def.stack) {
      const add = Math.min(src.qty, def.stack - other.qty);
      other.qty += add;
      src.qty -= add;
      if (src.qty <= 0) {
        inv.items = inv.items.filter((x) => x.uid !== src.uid);
        // Schnellzugriff zeigt danach auf den Zielstapel
        inv.hotbar = inv.hotbar.map((h) => (h === src.uid ? other.uid : h));
        unlink(inv, src.uid);
      }
      return;
    }
    if (other) other.slot = src.slot;
    src.slot = slot;
  });
  return null;
}

/** Raster ordnen: nach Kategorie, dann Wert (absteigend), dann Name */
export function sortInventory(): string | null {
  const s = st();
  const order = ['werkzeug', 'ausruestung', 'elektronik', 'computer', 'datentraeger', 'wertsache', 'sonstiges'];
  s.updatePlayerInv((inv) => {
    const sorted = inv.items.slice().sort((a, b) => {
      const da = defOf(a);
      const db = defOf(b);
      return order.indexOf(da.category) - order.indexOf(db.category) || db.value * b.qty - da.value * a.qty || da.name.localeCompare(db.name, 'de');
    });
    sorted.forEach((e, i) => (e.slot = i));
  });
  return null;
}

/** Schnellzugriffsplatz belegen (uid) oder leeren (null) */
export function assignHotbar(index: number, uid: string | null): string | null {
  const s = st();
  if (!Number.isInteger(index) || index < 0 || index >= HOTBAR_SIZE) return 'Ungültiger Platz.';
  if (uid && !findEntry(s.playerInv, uid)) return 'Gegenstand nicht im Inventar.';
  s.updatePlayerInv((inv) => {
    // ein Gegenstand belegt höchstens einen Platz: alter Platz wird frei (bzw. getauscht)
    const prev = uid ? inv.hotbar.indexOf(uid) : -1;
    if (prev >= 0 && prev !== index) inv.hotbar[prev] = inv.hotbar[index];
    inv.hotbar[index] = uid;
    if (inv.selected === index && !uid) inv.selected = -1;
  });
  return null;
}

/** Schnellzugriffsplatz auswählen; erneutes Drücken wählt ab. Leere Plätze lassen sich nicht auswählen. */
export function selectHotbar(index: number): string | null {
  const s = st();
  if (!Number.isInteger(index) || index < -1 || index >= HOTBAR_SIZE) return 'Ungültiger Platz.';
  const inv = s.playerInv;
  const next = index === -1 || inv.selected === index ? -1 : index;
  if (next >= 0 && !inv.hotbar[next]) return null; // leer: nichts tun
  if (next === inv.selected) return null;
  s.updatePlayerInv((x) => {
    x.selected = next;
  });
  return null;
}

/** Gegenstand an einer Weltposition ablegen */
export function dropItem(uid: string, qty: number, pos: { x: number; y: number; z: number; ry: number }): string | null {
  const s = st();
  const inv = s.playerInv;
  const e = findEntry(inv, uid);
  if (!e) return 'Gegenstand nicht im Inventar.';
  if (![pos.x, pos.y, pos.z, pos.ry].every(Number.isFinite)) return 'Ungültige Position.';
  if (inv.bag === uid && totalWeight(inv) - entryWeight(e) > BASE_CARRY + 1e-6) return 'Ohne die Tasche könntest du den Rest nicht mehr tragen. Leg zuerst etwas anderes ab.';
  s.updatePlayerInv((x) => {
    const taken = takeFrom(x, uid, Math.max(1, Math.floor(qty)));
    if (taken) x.dropped.push({ entry: { ...taken, uid: taken.uid === uid && findEntry(x, uid) ? `${uid}-d${x.seq}` : taken.uid }, x: round2(pos.x), y: round2(pos.y), z: round2(pos.z), ry: round2(pos.ry), day: s.time.day });
    if (x.dropped.length > 60) x.dropped.shift();
  });
  sound('drop');
  return null;
}

/** Abgelegten Gegenstand wieder aufheben (uid des abgelegten Eintrags) */
export function pickUpDropped(uid: string): string | null {
  const s = st();
  const d = s.playerInv.dropped.find((x) => x.entry.uid === uid);
  if (!d) return 'Hier liegt nichts mehr.';
  const err = canAdd(s.playerInv, d.entry.def, d.entry.qty, { stolen: d.entry.stolen, data: d.entry.data });
  if (err) return err;
  s.updatePlayerInv((inv) => {
    inv.dropped = inv.dropped.filter((x) => x.entry.uid !== uid);
    addTo(inv, d.entry.def, d.entry.qty, { stolen: d.entry.stolen, cond: d.entry.cond, data: d.entry.data });
  });
  sound('pickup');
  return null;
}

/** Was „Benutzen“ bei diesem Eintrag tut (Beschriftung) – null = nicht direkt benutzbar */
export function useLabel(e: InvEntry, inv: PlayerInvState = st().playerInv): string | null {
  const def = defOf(e);
  switch (def?.use) {
    case 'licht':
      return inv.lightOn === e.uid ? 'Ausschalten' : 'Einschalten';
    case 'karte':
      return 'Stadtplan öffnen';
    case 'trinken':
      return 'Trinken';
    case 'oeffnen':
      return 'Öffnen';
    case 'einzahlen':
      return 'Aufs Firmenkonto einzahlen';
    case 'tasche':
      return inv.bag === e.uid ? 'Abnehmen' : 'Umhängen';
    case 'tragen':
      return inv.worn.includes(e.uid) ? 'Ausziehen' : 'Anziehen';
    default:
      return null;
  }
}

/** Hinweis für Gegenstände ohne direkte Benutzung */
export function useHint(e: InvEntry): string {
  const def = defOf(e);
  if (def?.use === 'werkzeug') return 'Wird an Türen und Fenstern eingesetzt.';
  if (def?.use === 'analyse') return 'Am eigenen PC mit der Datenträger-Analyse untersuchen.';
  return 'Kann nicht direkt benutzt werden.';
}

/**
 * Gegenstand benutzen. Lampe und Stadtplan wirken zusätzlich in der Welt (Game/handItems lesen den Zustand).
 */
export function useItem(uid: string): string | null {
  const s = st();
  const inv = s.playerInv;
  const e = findEntry(inv, uid);
  if (!e) return 'Gegenstand nicht im Inventar.';
  const def = defOf(e);
  switch (def.use) {
    case 'licht':
      s.updatePlayerInv((x) => {
        x.lightOn = x.lightOn === uid ? null : uid;
      });
      sound('click');
      return null;
    case 'karte':
      return null; // Oberfläche öffnet den Stadtplan
    case 'trinken':
      s.updatePlayerInv((x) => {
        takeFrom(x, uid, 1);
        x.boostUntil = absMinute(s) + BOOST_MINUTES;
      });
      notify(`${def.name} getrunken – ${BOOST_MINUTES / 60} Spielstunden etwas schneller unterwegs.`, 'info', 'Inventar');
      return null;
    case 'oeffnen': {
      const cash = typeof e.data?.cash === 'number' ? e.data.cash : rollWalletCash();
      if (cash > 0) {
        const extra = { stolen: e.stolen };
        // die Börse selbst wird weggeworfen – ihr Gewicht wird frei, Bargeld wiegt fast nichts
        const probe = structuredClone(inv);
        takeFrom(probe, uid, 1);
        const err = canAdd(probe, 'bargeld', cash, extra);
        if (err) return err;
        s.updatePlayerInv((x) => {
          takeFrom(x, uid, 1);
          addTo(x, 'bargeld', cash, extra);
        });
        notify(`In der Geldbörse waren ${cash.toLocaleString('de-DE')} € Bargeld.`, 'success', 'Inventar');
      } else {
        s.updatePlayerInv((x) => {
          takeFrom(x, uid, 1);
        });
        notify('Die Geldbörse war leer – nur Kassenzettel und eine abgelaufene Bonuskarte.', 'info', 'Inventar');
      }
      sound('click');
      return null;
    }
    case 'einzahlen': {
      const amount = e.qty;
      s.updatePlayerInv((x) => {
        takeFrom(x, uid, amount);
      });
      s.addTransaction(amount, e.stolen ? 'Bareinzahlung (Herkunft ungeklärt)' : 'Bareinzahlung', 'misc');
      if (e.stolen && s.underground.owned) s.updateUnderground((u) => (u.risk.heat = Math.min(100, round2(u.risk.heat + Math.min(8, amount / 250)))));
      sound('cash');
      notify(`${amount.toLocaleString('de-DE')} € eingezahlt.`, 'success', 'Inventar');
      return null;
    }
    case 'tasche': {
      if (inv.bag === uid) {
        if (totalWeight(inv) > BASE_CARRY + 1e-6) return 'Ohne Tasche ist das zu schwer. Leg zuerst etwas ab.';
        s.updatePlayerInv((x) => {
          x.bag = null;
        });
        return null;
      }
      const other = inv.bag ? findEntry(inv, inv.bag) : undefined;
      if (other && totalWeight(inv) > BASE_CARRY + (def.carry ?? 0) + 1e-6) return `Mit ${def.name} statt ${defOf(other).name} wäre die Last zu schwer.`;
      s.updatePlayerInv((x) => {
        x.bag = uid;
      });
      notify(`${def.name} umgehängt: Tragfähigkeit ${fmtKg(BASE_CARRY + (def.carry ?? 0))}.`, 'info', 'Inventar');
      return null;
    }
    case 'tragen':
      s.updatePlayerInv((x) => {
        if (x.worn.includes(uid)) x.worn = x.worn.filter((u) => u !== uid);
        else {
          // je Gegenstandsart nur eines tragen
          x.worn = x.worn.filter((u) => findEntry(x, u)?.def !== e.def);
          x.worn.push(uid);
        }
      });
      return null;
    default:
      return useHint(e);
  }
}

/** Bargeld in einer gefundenen Geldbörse: oft wenig, selten viel */
export function rollWalletCash(rnd: () => number = Math.random): number {
  const r = rnd();
  if (r < 0.22) return 0;
  if (r < 0.75) return 5 + Math.floor(rnd() * 46);
  if (r < 0.96) return 50 + Math.floor(rnd() * 151);
  return 200 + Math.floor(rnd() * 401);
}

export type SellQuote = { ok: true; currency: 'eur' | 'nxc'; amount: number; eur: number; via: string } | { ok: false; reason: string };

/** Verkaufspreis für qty Stück eines Eintrags */
export function sellQuote(e: InvEntry, qty: number, s: Pick<GameState, 'underground' | 'night' | 'time'> = st()): SellQuote {
  const def = defOf(e);
  if (!def) return { ok: false, reason: 'Unbekannter Gegenstand.' };
  if (def.noSell) return { ok: false, reason: 'Das brauchst du noch – nicht verkäuflich.' };
  if (def.id === 'bargeld') return { ok: false, reason: 'Bargeld wird eingezahlt, nicht verkauft.' };
  const n = Math.min(Math.max(1, Math.floor(qty)), e.qty);
  const cond = (e.cond ?? 100) / 100;
  if (e.stolen) {
    if (!s.underground.owned) return { ok: false, reason: 'Ware aus Einbrüchen nimmt nur ein Hehler – dafür brauchst du den Keller.' };
    if (s.night.business.tier < 1) return { ok: false, reason: 'Du hast noch keinen Hehler-Kontakt (Ausbau des Geschäftszweigs).' };
    const eur = round2(def.value * n * (0.25 + 0.75 * cond) * 0.42 * (1 + s.night.wanted.streetRep / 250));
    return { ok: true, currency: 'nxc', amount: round2(eur / rateFor(s.time.day)), eur, via: 'Hehler' };
  }
  const eur = round2(def.value * n * (0.25 + 0.75 * cond) * RESALE_FACTOR);
  if (!(eur > 0)) return { ok: false, reason: 'Dafür bekommst du nichts.' };
  return { ok: true, currency: 'eur', amount: eur, eur, via: 'Privatverkauf' };
}

/** Gegenstand verkaufen (qty Stück) */
export function sellItem(uid: string, qty = 1): string | null {
  const s = st();
  const e = findEntry(s.playerInv, uid);
  if (!e) return 'Gegenstand nicht im Inventar.';
  const q = sellQuote(e, qty, s);
  if (!q.ok) return q.reason;
  const def = defOf(e);
  const n = Math.min(Math.max(1, Math.floor(qty)), e.qty);
  if (s.playerInv.bag === uid && totalWeight(s.playerInv) - entryWeight(e) > BASE_CARRY + 1e-6) return 'Ohne die Tasche könntest du den Rest nicht mehr tragen.';
  s.updatePlayerInv((inv) => {
    takeFrom(inv, uid, n);
  });
  const label = `${n > 1 ? `${n} × ` : ''}${def.name}`;
  if (q.currency === 'eur') {
    s.addTransaction(q.amount, `Privatverkauf: ${label}`, 'income');
  } else {
    s.updateUnderground((u) => {
      // bookLedger schreibt das Wallet selbst gut
      bookLedger(u, 'hehler', `An Hehler verkauft: ${label}`, q.amount, 0);
      u.totals.sold = round2(u.totals.sold + q.amount);
    });
  }
  sound('cash');
  return null;
}
