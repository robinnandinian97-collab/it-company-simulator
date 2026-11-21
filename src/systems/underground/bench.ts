import { gameStore } from '@/state/gameStore';
import { sound } from '@/core/events';
import type { UgItem, UndergroundState } from '@/types/domain';
import { HARDWARE } from '@/data/hardware';
import { LAUNDER, SPECIALS, UG_DEFECTS } from '@/data/underground';
import { addHeat, benchMinutes, capacity, itemValue, level, rateFor, refurbChance, round2 } from './model';
import { bookLedger, logEvent } from './risk';
import { nextItemId, operateBlocked } from './underground';

/**
 * Elektronische Arbeitsbank im Keller. Arbeitet auf den Gegenständen des Kellerlagers und mit dem
 * Hardware-Katalog (HARDWARE): Desktop-Bauteile sind echte Katalogteile, ausgebaute Teile werden zu
 * Lagergegenständen (kind 'component') und können ins Firmenlager übernommen oder wieder eingebaut werden.
 *
 * Jede Tätigkeit kostet Spielzeit (abhängig von der Ausbaustufe der Arbeitsbank).
 */

const st = () => gameStore.getState();
export interface BenchResult {
  ok: boolean;
  text: string;
}
const fail = (text: string): BenchResult => ({ ok: false, text });

/** Slot eines Desktops → Bauteilart im Katalog */
export const DESKTOP_SLOT_KIND: Record<string, string> = { case: 'case', mainboard: 'mainboard', cpu: 'cpu', cooler: 'cooler', ram: 'ram', gpu: 'gpu', ssd: 'ssd', psu: 'psu' };
export const DESKTOP_SLOT_LABEL: Record<string, string> = { case: 'Gehäuse', mainboard: 'Mainboard', cpu: 'Prozessor', cooler: 'Kühler', ram: 'Arbeitsspeicher', gpu: 'Grafikkarte', ssd: 'SSD', psu: 'Netzteil' };
export const LAPTOP_SLOT_PART: Record<string, string> = { ram: 'lap-ram8', fan: 'lap-fan', wlan: 'lap-wlan' };
export const LAPTOP_SLOT_LABEL: Record<string, string> = { ram: 'Arbeitsspeicher (SO-DIMM)', fan: 'Lüfter', wlan: 'WLAN-Modul' };

function work(minutes: number): void {
  st().advanceMinutes(minutes);
}

function guard(id: string): { u: UndergroundState; it: UgItem } | BenchResult {
  const s = st();
  const err = operateBlocked(s);
  if (err) return fail(err);
  const it = s.underground.stock.find((x) => x.id === id);
  if (!it) return fail('Gegenstand nicht im Kellerlager.');
  return { u: s.underground, it };
}
const isFail = (x: unknown): x is BenchResult => typeof (x as BenchResult).ok === 'boolean';

/** Gegenstand auf die Arbeitsbank legen (wird in der Welt dort angezeigt) */
export function placeOnBench(id: string | null): void {
  st().updateUnderground((u) => void (u.benchItem = id && u.stock.some((x) => x.id === id) ? id : null));
  if (id) sound('place');
}

/** Untersuchen: echter Zustand und Mängel werden sichtbar */
export function examine(id: string): BenchResult {
  const g = guard(id);
  if (isFail(g)) return g;
  if (g.it.examined) return fail('Bereits untersucht.');
  const minutes = benchMinutes(g.u);
  st().updateUnderground((u) => void (u.stock.find((x) => x.id === id)!.examined = true));
  work(minutes);
  const it = st().underground.stock.find((x) => x.id === id)!;
  return { ok: true, text: `Untersucht (${minutes} Min.): Zustand ${it.condition} %, ${it.defects.length ? `Mängel: ${it.defects.map((d) => UG_DEFECTS[d]?.label ?? d).join(', ')}` : 'keine Mängel'}${it.stolen ? ' · Seriennummer als gestohlen gemeldet' : ''}${it.laundered ? ' · Herkunft verschleiert' : ''}.` };
}

// ---------------------------------------------------------------- Aus- und Einbau
function componentFrom(u: UndergroundState, parent: UgItem, componentId: string): UgItem {
  const hw = HARDWARE[componentId];
  const cond = Math.max(10, Math.min(100, parent.condition + ((u.seq * 37) % 21) - 10));
  return {
    id: nextItemId(u),
    kind: 'component',
    name: hw?.name ?? componentId,
    componentId,
    condition: cond,
    examined: parent.examined,
    quality: parent.quality,
    rarity: 'gewoehnlich',
    stolen: parent.stolen,
    base: hw?.price ?? 0,
    paid: 0,
    day: st().time.day,
    defects: parent.defects.includes('storage') && (hw?.kind === 'ssd' || hw?.kind === 'hdd') ? ['storage'] : [],
  };
}

/** Bauteil aus einem Desktop/Notebook ausbauen → eigener Lagergegenstand */
export function removePart(id: string, slot: string): BenchResult {
  const g = guard(id);
  if (isFail(g)) return g;
  const { u, it } = g;
  if (it.kind !== 'desktop' && it.kind !== 'laptop') return fail('Nur PCs und Notebooks lassen sich zerlegen.');
  const comp = it.parts?.[slot];
  if (!comp) return fail('In diesem Steckplatz ist nichts verbaut.');
  const last = it.kind === 'desktop' && Object.keys(it.parts ?? {}).length === 1;
  if (!last && u.stock.length >= capacity(u)) return fail('Das Kellerlager ist voll.');
  if (it.kind === 'desktop' && slot === 'mainboard' && (it.parts?.cpu || it.parts?.ram)) return fail('Zuerst Prozessor und Arbeitsspeicher ausbauen.');
  if (it.kind === 'desktop' && slot === 'cpu' && it.parts?.cooler) return fail('Zuerst den Kühler abnehmen.');
  if (it.kind === 'desktop' && slot === 'case' && Object.keys(it.parts ?? {}).length > 1) return fail('Das Gehäuse kommt als Letztes – erst alle anderen Teile ausbauen.');
  st().updateUnderground((x) => {
    const dev = x.stock.find((y) => y.id === id)!;
    const part = componentFrom(x, dev, comp);
    delete dev.parts![slot];
    if (slot === 'ssd') dev.defects = dev.defects.filter((d) => d !== 'storage');
    x.stock.push(part);
    // leeres Desktop-Gehäuse: das Gerät existiert nicht mehr
    if (dev.kind === 'desktop' && !Object.keys(dev.parts!).length) {
      x.stock = x.stock.filter((y) => y.id !== id);
      if (x.benchItem === id) x.benchItem = null;
    }
  });
  work(Math.max(5, Math.round(benchMinutes(u) / 3)));
  sound('pickup');
  return { ok: true, text: `${HARDWARE[comp]?.name ?? comp} ausgebaut und eingelagert.` };
}

/** Desktop vollständig zerlegen (Reihenfolge wird beachtet) */
export function disassemble(id: string): BenchResult {
  const it = st().underground.stock.find((x) => x.id === id);
  if (!it || it.kind !== 'desktop') return fail('Nur Desktop-PCs lassen sich vollständig zerlegen.');
  const need = Object.keys(it.parts ?? {}).length - 1;
  const free = capacity(st().underground) - st().underground.stock.length;
  if (free < need) return fail(`Zum Zerlegen werden ${need} freie Lagerplätze benötigt (frei: ${free}).`);
  const order = ['gpu', 'cooler', 'cpu', 'ram', 'ssd', 'psu', 'mainboard', 'case'];
  let n = 0;
  for (const sl of order) {
    if (!st().underground.stock.find((x) => x.id === id)?.parts?.[sl]) continue;
    const r = removePart(id, sl);
    if (!r.ok) return r;
    n++;
  }
  return { ok: true, text: `PC in ${n} Bauteile zerlegt.` };
}

/** Kompatibilität eines Bauteils für einen Desktop-Slot (null = passt) */
export function fitProblem(dev: UgItem, slot: string, componentId: string): string | null {
  const hw = HARDWARE[componentId];
  if (!hw) return 'Unbekanntes Bauteil.';
  if (dev.kind === 'laptop') return LAPTOP_SLOT_PART[slot] === componentId ? null : `Hier passt nur: ${HARDWARE[LAPTOP_SLOT_PART[slot]]?.name ?? slot}.`;
  if (DESKTOP_SLOT_KIND[slot] !== hw.kind) return `${hw.name} gehört nicht in den Steckplatz „${DESKTOP_SLOT_LABEL[slot]}“.`;
  const mb = slot === 'mainboard' ? hw : dev.parts?.mainboard ? HARDWARE[dev.parts.mainboard] : undefined;
  const cpu = slot === 'cpu' ? hw : dev.parts?.cpu ? HARDWARE[dev.parts.cpu] : undefined;
  const ram = slot === 'ram' ? hw : dev.parts?.ram ? HARDWARE[dev.parts.ram] : undefined;
  if (mb && cpu && mb.socket !== cpu.socket) return `Sockel passt nicht: Mainboard ${mb.socket}, Prozessor ${cpu.socket}.`;
  if (mb && ram && mb.ramType && ram.ramType && mb.ramType !== ram.ramType) return `Speichertyp passt nicht: Mainboard ${mb.ramType}, Modul ${ram.ramType}.`;
  if ((slot === 'cpu' || slot === 'ram') && !dev.parts?.mainboard) return 'Zuerst ein Mainboard einbauen.';
  return null;
}

/** Bauteil aus dem Lager in einen Desktop/Notebook einbauen (belegter Steckplatz: altes Teil kommt ins Lager) */
export function installPart(deviceId: string, slot: string, componentItemId: string): BenchResult {
  const g = guard(deviceId);
  if (isFail(g)) return g;
  const { it: dev } = g;
  const part = g.u.stock.find((x) => x.id === componentItemId);
  if (!part || part.kind !== 'component' || !part.componentId) return fail('Bauteil nicht im Kellerlager.');
  if (dev.kind !== 'desktop' && dev.kind !== 'laptop') return fail('Nur in PCs und Notebooks lassen sich Bauteile einbauen.');
  const problem = fitProblem(dev, slot, part.componentId);
  if (problem) return fail(problem);
  const old = dev.parts?.[slot];
  st().updateUnderground((x) => {
    const d = x.stock.find((y) => y.id === deviceId)!;
    const p = x.stock.find((y) => y.id === componentItemId)!;
    x.stock = x.stock.filter((y) => y.id !== componentItemId);
    if (old) x.stock.push(componentFrom(x, d, old));
    d.parts = { ...(d.parts ?? {}), [slot]: p.componentId! };
    // gestohlenes Teil „färbt ab“; neues Laufwerk behebt Datenträgerfehler
    if (p.stolen) d.stolen = true;
    if (slot === 'ssd' && !p.defects.includes('storage')) d.defects = d.defects.filter((y) => y !== 'storage');
    // Zustand: Mittelwert, gewichtet nach Bauteilwert
    d.condition = Math.round(d.condition * 0.85 + p.condition * 0.15);
  });
  work(Math.max(5, Math.round(benchMinutes(g.u) / 2)));
  sound('place');
  return { ok: true, text: `${HARDWARE[part.componentId]?.name} eingebaut${old ? ` (${HARDWARE[old]?.name} ausgebaut)` : ''}.` };
}

// ---------------------------------------------------------------- Reparieren und Aufbereiten
function spare(u: UndergroundState, kind: 'display' | 'battery'): UgItem | undefined {
  return u.stock.find((x) => x.specialId && SPECIALS[x.specialId]?.sparePart === kind);
}

/** Mangel beheben. rnd für Tests steuerbar */
export function fixDefect(id: string, defect: string, rnd: () => number = Math.random): BenchResult {
  const g = guard(id);
  if (isFail(g)) return g;
  const { u, it } = g;
  if (!it.examined) return fail('Zuerst untersuchen.');
  if (!it.defects.includes(defect)) return fail('Dieser Mangel liegt nicht vor.');
  const minutes = benchMinutes(u);
  const apply = (fn: (d: UgItem, x: UndergroundState) => void) => st().updateUnderground((x) => fn(x.stock.find((y) => y.id === id)!, x));
  const drop = (d: UgItem) => (d.defects = d.defects.filter((y) => y !== defect));
  switch (defect) {
    case 'dust':
      apply((d) => {
        drop(d);
        d.condition = Math.min(100, d.condition + 3);
      });
      work(Math.round(minutes / 2));
      return { ok: true, text: 'Gereinigt, Lüfter entstaubt, neue Wärmeleitpaste.' };
    case 'scratches':
    case 'pins': {
      const ok = rnd() < refurbChance(u);
      apply((d) => {
        if (ok) drop(d);
        else d.condition = Math.max(5, d.condition - (defect === 'pins' ? 15 : 3));
      });
      work(minutes);
      return ok ? { ok: true, text: defect === 'pins' ? 'Kontakte unter dem Mikroskop gerichtet.' : 'Gehäuse aufpoliert, Kratzer kaum noch sichtbar.' } : fail(defect === 'pins' ? 'Ein Kontakt ist abgebrochen – der Zustand hat gelitten.' : 'Das Aufpolieren hat nicht geklappt.');
    }
    case 'display':
    case 'battery': {
      if (it.kind === 'phone' && level(u, 'bench') < 2) return fail('Smartphone-Reparaturen brauchen die Arbeitsbank Stufe 2 (Mikroskop & Lötstation).');
      const part = spare(u, defect);
      if (!part) return fail(`Kein ${defect === 'display' ? 'Ersatzdisplay' : 'Ersatzakku'} im Kellerlager (Marktplatz → Spezialhardware).`);
      apply((d, x) => {
        drop(d);
        d.condition = Math.min(100, Math.max(d.condition, defect === 'display' ? 80 : d.condition + 10));
        x.stock = x.stock.filter((y) => y.id !== part.id);
      });
      work(minutes);
      return { ok: true, text: `${defect === 'display' ? 'Display' : 'Akku'} getauscht.` };
    }
    case 'storage':
      return fail(it.kind === 'desktop' ? 'Die SSD ausbauen und eine intakte einbauen.' : 'Der Datenträger ist nicht reparierbar – als Bastlerware verkaufen.');
    default:
      return fail('Unbekannter Mangel.');
  }
}

/** Allgemein aufbereiten: Zustand verbessern (Erfolgschance je Ausbaustufe) */
export function refurbish(id: string, rnd: () => number = Math.random): BenchResult {
  const g = guard(id);
  if (isFail(g)) return g;
  const { u, it } = g;
  if (!it.examined) return fail('Zuerst untersuchen.');
  if (it.condition >= 95) return fail('Besser geht es nicht.');
  const ok = rnd() < refurbChance(u);
  const gain = 8 + Math.floor(rnd() * 8);
  st().updateUnderground((x) => {
    const d = x.stock.find((y) => y.id === id)!;
    d.condition = ok ? Math.min(95, d.condition + gain) : Math.max(5, d.condition - 5);
  });
  work(benchMinutes(u));
  return ok ? { ok: true, text: `Aufbereitet: Zustand +${gain} %.` } : fail('Beim Aufbereiten ist etwas schiefgegangen (Zustand −5 %).');
}

/** Smartphone auf Werkszustand zurücksetzen (fiktiv; steigert den Verkaufswert leicht) */
export function wipePhone(id: string): BenchResult {
  const g = guard(id);
  if (isFail(g)) return g;
  if (g.it.kind !== 'phone' && g.it.kind !== 'tablet') return fail('Nur für Smartphones und Tablets.');
  if (g.it.wiped) return fail('Bereits zurückgesetzt.');
  st().updateUnderground((x) => void (x.stock.find((y) => y.id === id)!.wiped = true));
  work(10);
  return { ok: true, text: 'Auf Werkszustand zurückgesetzt.' };
}

// ---------------------------------------------------------------- Herkunft verschleiern (fiktiv)
export interface LaunderQuote {
  /** Kosten in NXC */
  nxc: number;
  /** Erfolgschance 0–1 */
  chance: number;
  /** Arbeitszeit in Minuten */
  minutes: number;
  /** Grund, warum es (noch) nicht geht – sonst null */
  blocked: string | null;
}

/** Kosten, Chance und Voraussetzungen für „Herkunft verschleiern“ */
export function launderQuote(id: string): LaunderQuote {
  const s = st();
  const u = s.underground;
  const it = u.stock.find((x) => x.id === id);
  const nxc = it ? Math.max(LAUNDER.minCost, Math.round((itemValue(it) * LAUNDER.costShare) / rateFor(s.time.day))) : 0;
  const chance = round2(Math.min(0.95, (LAUNDER.chance[level(u, 'bench')] ?? LAUNDER.chance[0]) + (LAUNDER.repBonusMax * s.night.wanted.streetRep) / 100));
  const minutes = benchMinutes(u) * LAUNDER.timeFactor;
  let blocked: string | null = null;
  if (!it) blocked = 'Gegenstand nicht im Kellerlager.';
  else if (!it.stolen) blocked = it.laundered ? 'Herkunft ist bereits verschleiert.' : 'Die Ware ist nicht als gestohlen gemeldet.';
  else if (it.tampered) blocked = 'Manipulationsspuren vom letzten Versuch – ein zweiter Versuch fällt sofort auf.';
  else if (!it.examined) blocked = 'Zuerst untersuchen.';
  else if (s.night.business.tier < LAUNDER.minTier) blocked = 'Dafür brauchst du die Aufbereitungslinie (Geschäftszweig Stufe 2).';
  else if (u.wallet < nxc) blocked = `Zu wenig NXC im Wallet (${nxc} NXC nötig).`;
  return { nxc, chance, minutes, blocked };
}

/**
 * Herkunft verschleiern: Bei Erfolg gilt die Ware nicht mehr als gestohlen (Firmenverkauf möglich, mit Restrisiko
 * beim Verkauf). Bei Fehlschlag: Zustand sinkt, Manipulationsspuren (kein zweiter Versuch), mehr Ermittlungsdruck.
 * Kosten und Arbeitszeit fallen in beiden Fällen an. rnd für Tests steuerbar.
 */
export function launderItem(id: string, rnd: () => number = Math.random): BenchResult {
  const g = guard(id);
  if (isFail(g)) return g;
  const q = launderQuote(id);
  if (q.blocked) return fail(q.blocked);
  const ok = rnd() < q.chance;
  const name = g.it.name;
  st().updateUnderground((u) => {
    const d = u.stock.find((y) => y.id === id)!;
    bookLedger(u, 'tarnung', `Herkunft verschleiert: ${name}`, -q.nxc, 0);
    if (ok) {
      d.stolen = false;
      d.laundered = true;
      addHeat(u, LAUNDER.heatOk);
    } else {
      d.tampered = true;
      d.condition = Math.max(5, d.condition - LAUNDER.damage);
      addHeat(u, LAUNDER.heatFail);
      logEvent(u, 'warnung', 'Verschleierung fehlgeschlagen', `${name}: Spuren der Manipulation – das Gerät bleibt heiße Ware.`);
    }
  });
  work(q.minutes);
  sound(ok ? 'success' : 'error');
  return ok
    ? { ok: true, text: `Herkunft verschleiert (${q.nxc} NXC, ${q.minutes} Min.): ${name} gilt nicht mehr als gestohlen. Beim Firmenverkauf bleibt ein Restrisiko.` }
    : fail(`Verschleierung fehlgeschlagen (${q.nxc} NXC weg): Manipulationsspuren, Zustand −${LAUNDER.damage} %, mehr Ermittlungsdruck. Bleibt heiße Ware.`);
}